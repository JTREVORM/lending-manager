import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { asServiceRole, deleteTestUsers, type TestUser } from '../helpers/auth-fixtures';
import {
  closePool,
  hasDatabase,
  query,
  queryOne,
  setTestBusinessClock,
  skipReason,
} from '../helpers/db';
import { createLoanScenario, deleteTestLoans } from '../helpers/loan-fixtures';
import {
  deleteTestPayments,
  postPayment,
  readLedger,
  reversePayment,
  tryReversePayment,
} from '../helpers/payment-fixtures';

/**
 * A carried-over opening record cannot be reversed.
 *
 * ## The defect this suite holds closed
 *
 * At cutover each loan carried in from the paper register was given one
 * `loan_payments` row flagged `is_legacy_opening`, holding what the borrower
 * had already repaid before this system existed. It is not a receipt: no cash
 * arrived, no `loan_repayment` journal was posted for it, and what settles it
 * in the books is the loan's own `legacy_loan_opening` entry, where the
 * paid-to-date was discharged against Owner Capital.
 *
 * `reverse_payment` did not know that. Forty-five of the forty-eight loans in
 * the book carry such a record and the Correction panel was offered on every
 * one of them. `post_reversal_journal` looks for a `loan_repayment` entry to
 * contra, finds none, and `release_or_assert_receipt_reversal` therefore falls
 * through to the ordinary payout path — so the contra posts
 * `Dr 1200 / Dr 4100 / Cr <branch cash>`: a refund of cash the business never
 * took and a withdrawal of income it never earned.
 *
 * The dangerous part is that it **succeeds** wherever the till holds enough
 * cash to absorb the payout. The books still balance. They are simply wrong,
 * and a trial balance cannot tell you so.
 *
 * ## What is asserted, and why in this order
 *
 * The refusal is stated at three independent layers, and each is tested
 * through the route that only that layer can stop:
 *
 *   1. `reverse_payment`, as the Owner — the path the application takes.
 *   2. a direct `update loan_payments set status = 'reversed'`, as
 *      `service_role` — which bypasses RLS and the capability check and is
 *      stopped only by the table trigger.
 *   3. `post_reversal_journal`, as the table owner — the most privileged
 *      route there is, and the one that would write the wrong journal.
 *
 * Then the two properties that make the fix worth having: the ledger does not
 * move by a single shilling across every refused attempt, and an ordinary
 * receipt on the very same loan still reverses exactly as it did before.
 */

const fixtureNow = new Date('2026-12-13T09:00:00.000Z');

const describeDb = hasDatabase ? describe : describe.skip;

if (!hasDatabase) {
  describe('legacy opening reversal suite', () => {
    it.skip(`skipped — ${skipReason}`, () => undefined);
  });
}

/** The sentence all three layers raise. Asserted, not paraphrased. */
const REFUSAL = /is the opening paid-to-date carried over for this loan at cutover/;

interface Carried {
  readonly loanId: string;
  readonly loanNumber: string;
  readonly openingPaymentId: string;
  readonly openingPaymentNumber: string;
  readonly openingAmount: number;
}

let sequence = 0;

/**
 * One loan carried over from the register, with its opening paid-to-date.
 *
 * The figures are LN260044's as the investigation found them: a principal of
 * 255,000, agreed interest of 38,500, 293,500 repayable and 30,000 already
 * paid. Using the real numbers means the arithmetic in these assertions is
 * the arithmetic the business will see.
 */
async function carriedOverLoan(): Promise<Carried> {
  sequence += 1;

  const imported = await queryOne<{ loan: string }>(
    `select out_loan_id::text as loan
       from public.import_legacy_loan(
         $1, $2, '2026-12-02'::date,
         255000, 38500, 293500, 11000, 30000, 263500)`,
    [
      `xlsx:Sheet1:row${String(900 + sequence)}`,
      `Carried Over Borrower ${String(sequence)}`,
    ],
  );

  const row = await queryOne<{
    loan_number: string;
    payment_id: string;
    payment_number: string;
    amount: string;
  }>(
    `select l.loan_number,
            p.id::text        as payment_id,
            p.payment_number  as payment_number,
            p.amount::text    as amount
       from public.loans l
       join public.loan_payments p on p.loan_id = l.id and p.is_legacy_opening
      where l.id = $1`,
    [imported.loan],
  );

  return {
    loanId: imported.loan,
    loanNumber: row.loan_number,
    openingPaymentId: row.payment_id,
    openingPaymentNumber: row.payment_number,
    openingAmount: Number(row.amount),
  };
}

/** Every ledger account that has moved, by code, as one comparable snapshot. */
async function ledgerSnapshot(): Promise<Record<string, string>> {
  const rows = await query<{ code: string; balance: string }>(
    `select code, balance::text as balance
       from public.ledger_account_balances
      where line_count > 0
      order by code`,
  );

  return Object.fromEntries(rows.map((r) => [r.code, r.balance]));
}

/** Debits minus credits across the whole book. Must always be zero. */
async function trialBalanceDifference(): Promise<number> {
  const row = await queryOne<{ difference: string }>(
    `select coalesce(sum(debit) - sum(credit), 0)::text as difference
       from public.journal_lines`,
  );
  return Number(row.difference);
}

describeDb(
  'a carried-over opening record cannot be reversed',
  { timeout: 120_000 },
  () => {
    let owner: TestUser;
    let secretary: TestUser;

    beforeAll(async () => {
      await setTestBusinessClock(fixtureNow);
      await deleteTestPayments();
      await deleteTestLoans();
      await deleteTestUsers();

      // `import_legacy_loan` resolves the actor itself, from the oldest active
      // Owner profile, and refuses when there is none. The scenario creates the
      // three staff the business has.
      const scenario = await createLoanScenario();
      owner = scenario.owner;
      secretary = scenario.secretary;
    });

    afterAll(async () => {
      await deleteTestPayments();
      await deleteTestLoans();
      await deleteTestUsers();
      await closePool();
    });

    // =========================================================================
    // What the record is
    // =========================================================================

    it('carries one opening record that no repayment journal stands behind', async () => {
      const carried = await carriedOverLoan();

      expect(carried.openingAmount).toBe(30_000);

      // The premise of the whole defect: there is nothing to contra. A reversal
      // of this record cannot be a contra of anything, so whatever it posted
      // would be invented.
      const entries = await queryOne<{ repayment: string; opening: string }>(
        `select
         (select count(*) from public.journal_entries
           where source_type = 'loan_repayment' and source_id = $1)::text as repayment,
         (select count(*) from public.journal_entries
           where source_type = 'legacy_loan_opening' and source_id = $2)::text as opening`,
        [carried.openingPaymentId, carried.loanId],
      );

      expect(Number(entries.repayment)).toBe(0);
      expect(Number(entries.opening)).toBe(1);
    });

    // =========================================================================
    // Layer 2 — the application's path
    // =========================================================================

    it('refuses the Owner, in a sentence that says what to do instead', async () => {
      const carried = await carriedOverLoan();

      const attempt = await tryReversePayment(
        carried.openingPaymentId,
        owner,
        'the register figure was mis-entered',
        fixtureNow.toISOString(),
      );

      expect(attempt.ok).toBe(false);
      expect(attempt.message).toMatch(REFUSAL);
      // The remedy, named. A refusal that only says no sends staff to the
      // workaround that produced the duplicate client records.
      expect(attempt.message).toMatch(
        /Correct the carried-over figure on the loan instead/,
      );
      // And the reason, in the terms the Owner reasons in.
      expect(attempt.message).toMatch(/refund of cash the business never took/);
    });

    it('leaves the record untouched when it refuses', async () => {
      const carried = await carriedOverLoan();

      await tryReversePayment(carried.openingPaymentId, owner, 'mis-entered figure');

      const row = await queryOne<{
        status: string;
        reversed_at: string | null;
        reversed_by: string | null;
        reversal_reason: string | null;
        reversals: string;
      }>(
        `select p.status,
              p.reversed_at::text     as reversed_at,
              p.reversed_by::text     as reversed_by,
              p.reversal_reason,
              (select count(*) from public.journal_entries
                where source_type = 'payment_reversal' and source_id = p.id)::text
                as reversals
         from public.loan_payments p
        where p.id = $1`,
        [carried.openingPaymentId],
      );

      expect(row.status).toBe('posted');
      expect(row.reversed_at).toBeNull();
      expect(row.reversed_by).toBeNull();
      expect(row.reversal_reason).toBeNull();
      expect(Number(row.reversals)).toBe(0);
    });

    it('refuses the same way twice, rather than reporting it already reversed', async () => {
      // The refusal is a property of the record, not a state it entered. A
      // second attempt that said "already reversed" would mean the first one
      // committed something.
      const carried = await carriedOverLoan();

      const first = await tryReversePayment(carried.openingPaymentId, owner, 'first try');
      const second = await tryReversePayment(
        carried.openingPaymentId,
        owner,
        'second try',
      );

      expect(first.message).toMatch(REFUSAL);
      expect(second.message).toMatch(REFUSAL);
      expect(second.message).not.toMatch(/already reversed/i);
    });

    it('still refuses a caller without payments:reverse for want of the capability', async () => {
      // The new rule must not become a way to learn about a payment. The
      // Secretary records money and cannot withdraw the record, and the
      // capability check stays ahead of the legacy check for that reason.
      const carried = await carriedOverLoan();

      const attempt = await tryReversePayment(
        carried.openingPaymentId,
        secretary,
        'should not be allowed',
      );

      expect(attempt.ok).toBe(false);
      expect(attempt.message).toMatch(/payments:reverse/);
      expect(attempt.message).not.toMatch(REFUSAL);
    });

    // =========================================================================
    // Layer 1 — the table guard, which binds the trusted path
    // =========================================================================

    it('refuses a direct update from service_role, which no capability check binds', async () => {
      const carried = await carriedOverLoan();

      const attempt = await asServiceRole(
        `update public.loan_payments
          set status = 'reversed',
              reversed_at = public.business_now(),
              reversed_by = (select id from public.profiles order by created_at limit 1),
              reversal_reason = 'bypassing the reversal function'
        where id = $1`,
        [carried.openingPaymentId],
      );

      expect(attempt.ok).toBe(false);
      expect(attempt.message ?? '').toMatch(REFUSAL);
    });

    it('refuses a direct update from the table owner, which nothing else would stop', async () => {
      const carried = await carriedOverLoan();

      // The most privileged route in the database: the owner session the
      // migrations themselves run as. `loan_payments_guard_legacy_opening` has
      // no `auth.uid() is null` exemption, which is what makes this refusal
      // possible at all.
      await expect(
        query(
          `update public.loan_payments
            set status = 'reversed',
                reversed_at = public.business_now(),
                reversed_by = (select id from public.profiles order by created_at limit 1),
                reversal_reason = 'owner-level bypass'
          where id = $1`,
          [carried.openingPaymentId],
        ),
      ).rejects.toThrow(REFUSAL);
    });

    // =========================================================================
    // Layer 3 — the journal
    // =========================================================================

    it('refuses to post a contra journal for an opening record', async () => {
      const carried = await carriedOverLoan();

      // Called directly, as the owner, with the row in whatever state it is in.
      // This is the layer that protects the books rather than the record: if it
      // ever ran, the trial balance would still balance and the figures would
      // still be wrong.
      await expect(
        query(`select public.post_reversal_journal($1)`, [carried.openingPaymentId]),
      ).rejects.toThrow(REFUSAL);
    });

    // =========================================================================
    // The property that matters: the money does not move
    // =========================================================================

    it('moves no ledger account, and no loan balance, across every refused route', async () => {
      const carried = await carriedOverLoan();

      const ledgerBefore = await ledgerSnapshot();
      const balanceBefore = await readLedger(carried.loanId);
      const differenceBefore = await trialBalanceDifference();

      await tryReversePayment(carried.openingPaymentId, owner, 'route one');
      await asServiceRole(
        `update public.loan_payments set status = 'reversed',
          reversed_at = public.business_now(),
          reversed_by = (select id from public.profiles order by created_at limit 1),
          reversal_reason = 'route two'
        where id = $1`,
        [carried.openingPaymentId],
      );
      await query(`select public.post_reversal_journal($1)`, [
        carried.openingPaymentId,
      ]).catch(() => undefined);

      expect(await ledgerSnapshot()).toStrictEqual(ledgerBefore);
      expect(await trialBalanceDifference()).toBe(differenceBefore);
      expect(await trialBalanceDifference()).toBe(0);

      const balanceAfter = await readLedger(carried.loanId);
      expect(balanceAfter.totalPaid).toBe(balanceBefore.totalPaid);
      expect(balanceAfter.totalOutstanding).toBe(balanceBefore.totalOutstanding);
      expect(balanceAfter.principalRemaining).toBe(balanceBefore.principalRemaining);
      expect(balanceAfter.status).toBe(balanceBefore.status);
    });

    it('never credits a cash account for an opening record, whatever the till holds', async () => {
      // The specific wrong posting, named. `Cr 1010` for the opening amount is
      // what the defect produced on LN260044, and it succeeded because the
      // branch held 521,000 — far more than the 30,000 it would have paid out.
      const carried = await carriedOverLoan();

      await tryReversePayment(
        carried.openingPaymentId,
        owner,
        'would have credited cash',
      );

      const lines = await queryOne<{ count: string }>(
        `select count(*)::text as count
         from public.journal_lines l
         join public.journal_entries e on e.id = l.entry_id
         join public.ledger_accounts a on a.id = l.account_id
        where e.source_id = $1
          and a.cash_kind is not null
          and l.credit > 0`,
        [carried.openingPaymentId],
      );

      expect(Number(lines.count)).toBe(0);
    });

    // =========================================================================
    // The regression the fix must not cause
    // =========================================================================

    it('still reverses an ordinary receipt on a carried-over loan, journal and all', async () => {
      // The fix is narrow or it is not a fix. A real repayment on an imported
      // loan is money that really arrived, and withdrawing the record of it must
      // behave exactly as it did before: the contra posts, the balance rises by
      // the amount, the original entry is stamped as reversed, and the
      // allocations stay attached.
      const carried = await carriedOverLoan();

      const paymentId = await postPayment(carried.loanId, secretary, {
        amount: 11_000,
        method: 'cash',
        businessNow: fixtureNow.toISOString(),
      });

      const before = await readLedger(carried.loanId);

      await reversePayment(
        paymentId,
        owner,
        'the borrower’s money was banked to the wrong loan',
        fixtureNow.toISOString(),
      );

      const after = await readLedger(carried.loanId);
      expect(after.totalOutstanding).toBe(before.totalOutstanding + 11_000);
      expect(after.reversedPaymentCount).toBe(before.reversedPaymentCount + 1);

      const journals = await queryOne<{
        contra: string;
        stamped: string;
        allocations: string;
      }>(
        `select
         (select count(*) from public.journal_entries
           where source_type = 'payment_reversal' and source_id = $1)::text as contra,
         (select count(*) from public.journal_entries
           where source_type = 'loan_repayment' and source_id = $1
             and reversed_by_entry_id is not null)::text as stamped,
         (select count(*) from public.payment_allocations
           where payment_id = $1)::text as allocations`,
        [paymentId],
      );

      expect(Number(journals.contra)).toBe(1);
      expect(Number(journals.stamped)).toBe(1);
      expect(Number(journals.allocations)).toBeGreaterThan(0);

      // And the opening record on the same loan is still where it was.
      const opening = await queryOne<{ status: string }>(
        `select status from public.loan_payments where id = $1`,
        [carried.openingPaymentId],
      );
      expect(opening.status).toBe('posted');

      expect(await trialBalanceDifference()).toBe(0);
    });
  },
);

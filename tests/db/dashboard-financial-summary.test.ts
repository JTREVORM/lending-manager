/**
 * The Owner's business summary, measured against the records it claims to
 * summarise.
 *
 * ## What this file is for
 *
 * The Owner could not see how principal disbursed, total collected and the
 * outstanding balance related to one another. The dashboard now states the
 * relationship — expected repayment between the first two, the outstanding
 * balance broken into its three parts, and a bar showing what proportion has
 * been collected. None of that is worth anything unless the figures are right
 * and stay right as money moves, so this suite does two things:
 *
 *   1. **Proves the identities the screen implies.** Expected repayment is
 *      principal plus interest. The outstanding balance is principal plus
 *      interest plus penalties. Collected and outstanding together are the
 *      whole of what was ever expected. And the principal still owed equals
 *      `1200 Loans Receivable` in the general ledger, which is the one
 *      identity in this schema that spans the loan book and the accounts.
 *
 *   2. **Walks every transaction the Owner asked about** — a repayment, an
 *      expense, a disbursement, a capital contribution, a receipt
 *      confirmation and the reversal of each — and measures what moved and
 *      what did not. The failure these guard against is not a wrong total;
 *      it is a figure that moves when it should not, which is how an expense
 *      comes to look like a reduction in what a borrower owes.
 *
 * ## Why the figures are read the way the page reads them
 *
 * `summary()` below reads `dashboard_portfolio_summary`,
 * `cash_account_availability` and `ledger_account_balances` — the same three
 * places `lib/data/dashboard.ts` reads, with the same filters. A test that
 * computed the expected figure from `loans` by hand would be asserting its own
 * arithmetic; this asserts the views the screen is wired to.
 *
 * ## Synthetic, isolated, and no production rule touched
 *
 * Everything here is created by the suite in a throwaway database rebuilt from
 * the migrations. Nothing changes an accounting rule: every movement goes
 * through the function the application calls, so a refusal is a real refusal
 * and a posting is a real posting.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { asUserCommitted, createTestUser, type TestUser } from '../helpers/auth-fixtures';
import {
  closePool,
  confirmRecordedReceipts,
  hasDatabase,
  query,
  queryOne,
  skipReason,
} from '../helpers/db';
import {
  approveLoan,
  createDraftLoan,
  createLoanScenario,
  disburseApprovedLoan,
  fundBranchTill,
} from '../helpers/loan-fixtures';
import { postPayment, reversePayment } from '../helpers/payment-fixtures';

const describeDb = hasDatabase ? describe : describe.skip;
if (!hasDatabase) {
  describe('the dashboard financial summary', () => {
    it.skip(`skipped - ${skipReason}`, () => undefined);
  });
}

/** The figures the Owner's business summary draws, as the page reads them. */
interface Summary {
  readonly principalDisbursed: number;
  readonly contractualInterest: number;
  readonly contractualExpected: number;
  readonly totalCollected: number;
  readonly totalOutstanding: number;
  readonly principalOutstanding: number;
  readonly interestOutstanding: number;
  readonly penaltyOutstanding: number;
  readonly penaltyAssessed: number;
  readonly principalCollected: number;
  readonly interestCollected: number;
  readonly penaltyCollected: number;
  /** Σ booked over the accounts a loan may be paid out of. */
  readonly ledgerBalance: number;
  readonly awaitingConfirmation: number;
  readonly availableForLending: number;
  /** Σ of the expense accounts' net balance. */
  readonly totalExpenses: number;
  /** GL 1200, for the identity that spans the book and the accounts. */
  readonly loansReceivable: number;
}

describeDb('the dashboard financial summary', () => {
  let owner: TestUser;
  let branch: string;
  let tillAccountId: string;
  let equityAccountId: string;
  let expenseAccountId: string;

  let seq = 0;
  const ref = (stem: string): string =>
    `${stem}-${String((process.pid % 100) * 1000 + ++seq).padStart(6, '0')}`;

  async function summary(): Promise<Summary> {
    const row = await queryOne<Record<string, string>>(
      `select
         s.principal_disbursed::text    as principal_disbursed,
         s.contractual_interest::text   as contractual_interest,
         s.contractual_expected::text   as contractual_expected,
         s.total_collected::text        as total_collected,
         s.total_outstanding::text      as total_outstanding,
         s.principal_outstanding::text  as principal_outstanding,
         s.interest_outstanding::text   as interest_outstanding,
         s.penalty_outstanding::text    as penalty_outstanding,
         s.penalty_assessed::text       as penalty_assessed,
         s.principal_collected::text    as principal_collected,
         s.interest_collected::text     as interest_collected,
         s.penalty_collected::text      as penalty_collected,
         -- The same filter the page applies: active accounts whose kind the
         -- register marks spendable at the counter, which is the test
         -- assert_spendable_account puts on a disbursement's funding account.
         (select coalesce(sum(av.booked), 0) from public.cash_account_availability av
            join public.cash_account_kinds k on k.code = av.cash_kind
           where av.status = 'active' and k.is_active and k.spendable_at_counter
         )::text as ledger_balance,
         (select coalesce(sum(av.pending_confirmation), 0)
            from public.cash_account_availability av
            join public.cash_account_kinds k on k.code = av.cash_kind
           where av.status = 'active' and k.is_active and k.spendable_at_counter
         )::text as awaiting_confirmation,
         (select coalesce(sum(av.available), 0) from public.cash_account_availability av
            join public.cash_account_kinds k on k.code = av.cash_kind
           where av.status = 'active' and k.is_active and k.spendable_at_counter
         )::text as available_for_lending,
         (select coalesce(sum(b.balance), 0) from public.ledger_account_balances b
           where b.account_type = 'expense')::text as total_expenses,
         (select coalesce(balance, 0) from public.ledger_account_balances
           where code = '1200')::text as loans_receivable
       from public.dashboard_portfolio_summary s`,
    );

    const n = (key: string): number => Number(row[key] ?? '0');

    return {
      principalDisbursed: n('principal_disbursed'),
      contractualInterest: n('contractual_interest'),
      contractualExpected: n('contractual_expected'),
      totalCollected: n('total_collected'),
      totalOutstanding: n('total_outstanding'),
      principalOutstanding: n('principal_outstanding'),
      interestOutstanding: n('interest_outstanding'),
      penaltyOutstanding: n('penalty_outstanding'),
      penaltyAssessed: n('penalty_assessed'),
      principalCollected: n('principal_collected'),
      interestCollected: n('interest_collected'),
      penaltyCollected: n('penalty_collected'),
      ledgerBalance: n('ledger_balance'),
      awaitingConfirmation: n('awaiting_confirmation'),
      availableForLending: n('available_for_lending'),
      totalExpenses: n('total_expenses'),
      loansReceivable: n('loans_receivable'),
    };
  }

  /** Every identity the business summary's layout asserts to a reader. */
  function expectIdentities(s: Summary): void {
    // Expected repayment is the sum of the two cards before it.
    expect(s.contractualExpected).toBe(s.principalDisbursed + s.contractualInterest);

    // The outstanding balance is the sum of the three cards that break it down.
    expect(s.totalOutstanding).toBe(
      s.principalOutstanding + s.interestOutstanding + s.penaltyOutstanding,
    );

    // Total collected is the sum of its three components.
    expect(s.totalCollected).toBe(
      s.principalCollected + s.interestCollected + s.penaltyCollected,
    );

    // Collected and still owed are the whole of what was ever expected — the
    // contractual expectation plus whatever late charges were raised on top of
    // it. This is what the repayment bar divides, which is why it can never
    // read past 100%.
    expect(s.totalCollected + s.totalOutstanding).toBe(
      s.contractualExpected + s.penaltyAssessed,
    );

    // The one identity that spans the loan book and the general ledger.
    expect(s.loansReceivable).toBe(s.principalOutstanding);

    // Available funds are the ledger's balance less the receipts nobody has
    // counted — the distinction the Owner's cards are there to make.
    expect(s.availableForLending).toBe(s.ledgerBalance - s.awaitingConfirmation);
  }

  /** A disbursed loan, with its own client, funded from the branch till. */
  async function disbursedLoan(principal: number): Promise<{
    readonly loanId: string;
    readonly principal: number;
    readonly interest: number;
    readonly expected: number;
  }> {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId, { principal });
    await approveLoan(loanId, scenario);
    await disburseApprovedLoan(loanId, scenario);

    const row = await queryOne<{
      principal: string;
      interest: string;
      expected: string;
    }>(
      `select principal_amount::text as principal, total_interest::text as interest,
              total_expected_repayment::text as expected
         from public.loans where id = $1`,
      [loanId],
    );

    return {
      loanId,
      principal: Number(row.principal),
      interest: Number(row.interest),
      expected: Number(row.expected),
    };
  }

  beforeAll(async () => {
    owner = await createTestUser('owner_admin');

    const b = await queryOne<{ id: string }>(
      `select id::text as id from public.branches order by branch_code limit 1`,
    );
    branch = b.id;

    await query(`update public.profiles set branch_id = $1 where id = $2`, [
      branch,
      owner.profileId,
    ]);

    const till = await queryOne<{ id: string }>(
      `select id::text as id from public.ledger_accounts
        where cash_kind = 'cash_at_hand' and branch_id = $1 limit 1`,
      [branch],
    );
    tillAccountId = till.id;

    const equity = await queryOne<{ id: string }>(
      `select id::text as id from public.ledger_accounts where code = '3000'`,
    );
    equityAccountId = equity.id;

    // Whichever expense account the chart offers. Named by its type rather
    // than by a code, so the suite does not pin a chart it is not testing.
    const expense = await queryOne<{ id: string }>(
      `select id::text as id from public.ledger_accounts
        where account_type = 'expense' and is_postable and status = 'active'
        order by code limit 1`,
    );
    expenseAccountId = expense.id;
  });

  afterAll(async () => {
    // Deliberately no user teardown: this suite posts journals, and a journal
    // entry names the profile that made it under ON DELETE RESTRICT. The
    // database is thrown away with the run.
    await closePool();
  });

  // =========================================================================
  // The figures agree with the records
  // =========================================================================

  describe('against the loan and accounting records', () => {
    it('holds every identity the summary layout states, on a live book', async () => {
      await disbursedLoan(400_000);
      const loan = await disbursedLoan(600_000);
      await postPayment(loan.loanId, owner, { amount: 50_000 });

      expectIdentities(await summary());
    });

    it('reads the same figures the loan records themselves carry', async () => {
      // The view against the tables, so a change to the view that drifted from
      // the records would fail here rather than on the Owner's screen.
      const direct = await queryOne<Record<string, string>>(
        `select
           (select coalesce(sum(principal_amount), 0) from public.loans
             where disbursed_at is not null)::text as principal,
           (select coalesce(sum(total_interest), 0) from public.loans
             where disbursed_at is not null)::text as interest,
           (select coalesce(sum(total_collected), 0)
              from public.loan_balances)::text as collected,
           (select coalesce(sum(total_outstanding), 0)
              from public.loan_balances)::text as outstanding`,
      );

      const s = await summary();
      expect(s.principalDisbursed).toBe(Number(direct.principal));
      expect(s.contractualInterest).toBe(Number(direct.interest));
      expect(s.totalCollected).toBe(Number(direct.collected));
      expect(s.totalOutstanding).toBe(Number(direct.outstanding));
    });

    it('counts a loan carried over from the previous register, and what was paid on it', async () => {
      // The 27 imported agreements. Their repayments to date are one posted
      // payment flagged `is_legacy_opening`, which never reached a cash
      // account — so they belong in total collected and must not appear in
      // available funds. An Owner who was told the imported loans were
      // missing from the dashboard would be right to distrust all of it.
      const before = await summary();

      const imported = await queryOne<{ loan: string; outstanding: string }>(
        `select out_loan_id::text as loan, out_principal_outstanding::text as outstanding
           from public.import_legacy_loan(
             $1, 'Carried Over Borrower', '2026-10-10'::date,
             300000, 67500, 367500, 6000, 323500, 44000)`,
        [ref('xlsx:Sheet1:row')],
      );

      const after = await summary();

      expect(after.principalDisbursed - before.principalDisbursed).toBe(300_000);
      expect(after.contractualInterest - before.contractualInterest).toBe(67_500);
      expect(after.contractualExpected - before.contractualExpected).toBe(367_500);
      expect(after.totalCollected - before.totalCollected).toBe(323_500);
      expect(after.totalOutstanding - before.totalOutstanding).toBe(44_000);

      // Not money the business can lend: the opening payment posted no receipt.
      expect(after.availableForLending).toBe(before.availableForLending);
      expect(after.awaitingConfirmation).toBe(before.awaitingConfirmation);

      // And the ledger still agrees about the principal still owed.
      expect(after.loansReceivable - before.loansReceivable).toBe(
        Number(imported.outstanding),
      );
      expectIdentities(after);
    });
  });

  // =========================================================================
  // What each transaction moves, and what it leaves alone
  // =========================================================================

  describe('after a repayment', () => {
    it('raises total collected, lowers the outstanding balance, and adds to funds', async () => {
      const loan = await disbursedLoan(500_000);
      const before = await summary();

      await postPayment(loan.loanId, owner, { amount: 120_000 });

      const after = await summary();
      expect(after.totalCollected - before.totalCollected).toBe(120_000);
      expect(before.totalOutstanding - after.totalOutstanding).toBe(120_000);

      // The cash is in the till and counted, so it is lendable again.
      expect(after.availableForLending - before.availableForLending).toBe(120_000);

      // Nothing was lent and nothing was spent.
      expect(after.principalDisbursed).toBe(before.principalDisbursed);
      expect(after.contractualExpected).toBe(before.contractualExpected);
      expect(after.totalExpenses).toBe(before.totalExpenses);
      expectIdentities(after);
    });

    it('splits itself across principal and interest, not by a ratio of its own', async () => {
      const loan = await disbursedLoan(500_000);
      const before = await summary();

      await postPayment(loan.loanId, owner, { amount: 90_000 });

      const after = await summary();
      const principal = after.principalCollected - before.principalCollected;
      const interest = after.interestCollected - before.interestCollected;

      expect(principal + interest).toBe(90_000);
      expect(before.principalOutstanding - after.principalOutstanding).toBe(principal);
      expect(before.interestOutstanding - after.interestOutstanding).toBe(interest);
    });

    it('is held out of available funds until a second officer counts it', async () => {
      // The three figures the Owner's cards keep apart. A repayment reaches
      // the ledger at once and becomes lendable only once it is confirmed, so
      // a dashboard that showed one figure called "funds" would be wrong for
      // as long as the receipt sat unconfirmed.
      const loan = await disbursedLoan(500_000);
      const before = await summary();

      const posted = await asUserCommitted(owner, [
        {
          sql: `select public.post_payment($1, 75000::bigint, 'cash', null,
                  gen_random_uuid(), null)::text as id`,
          params: [loan.loanId],
        },
      ]);
      expect(posted.ok, posted.message).toBe(true);

      const recorded = await summary();
      expect(recorded.ledgerBalance - before.ledgerBalance).toBe(75_000);
      expect(recorded.awaitingConfirmation - before.awaitingConfirmation).toBe(75_000);
      expect(recorded.availableForLending).toBe(before.availableForLending);
      // It counts for the borrower immediately, which is the asymmetry.
      expect(recorded.totalCollected - before.totalCollected).toBe(75_000);

      await confirmRecordedReceipts();

      const confirmed = await summary();
      expect(confirmed.awaitingConfirmation).toBe(before.awaitingConfirmation);
      expect(confirmed.availableForLending - before.availableForLending).toBe(75_000);
      expect(confirmed.ledgerBalance).toBe(recorded.ledgerBalance);
      expectIdentities(confirmed);
    });
  });

  describe('after an expense', () => {
    it('raises total expenses and lowers available funds, leaving loans alone', async () => {
      await fundBranchTill(branch, 400_000);
      const before = await summary();

      const recorded = await asUserCommitted(owner, [
        {
          sql: `select public.record_expense($1, $2, 150000::bigint,
                  public.business_date(), 'Fixture: office rent')::text as id`,
          params: [expenseAccountId, tillAccountId],
        },
      ]);
      expect(recorded.ok, recorded.message).toBe(true);
      const expenseId = String(recorded.rows[0]?.id);

      // An expense above the configured approval threshold is a document
      // until somebody approves it, and below it posts at once. Which of the
      // two happened is `finance_settings`' business, not this suite's, so it
      // asks rather than assumes — and asserts that an unposted expense has
      // moved nothing, which is the part that matters here.
      const status = await queryOne<{ status: string }>(
        `select status from public.expenses where id = $1`,
        [expenseId],
      );

      if (status.status === 'pending_approval') {
        const submitted = await summary();
        expect(submitted.totalExpenses).toBe(before.totalExpenses);
        expect(submitted.availableForLending).toBe(before.availableForLending);

        const approved = await asUserCommitted(owner, [
          { sql: `select public.approve_expense($1)`, params: [expenseId] },
        ]);
        expect(approved.ok, approved.message).toBe(true);
      } else {
        expect(status.status).toBe('posted');
      }

      const after = await summary();
      expect(after.totalExpenses - before.totalExpenses).toBe(150_000);
      expect(before.availableForLending - after.availableForLending).toBe(150_000);

      // The Owner's own words: an expense must not touch what borrowers owe.
      expect(after.totalOutstanding).toBe(before.totalOutstanding);
      expect(after.totalCollected).toBe(before.totalCollected);
      expect(after.principalDisbursed).toBe(before.principalDisbursed);
      expectIdentities(after);
    });

    it('gives the money back when it is reversed', async () => {
      await fundBranchTill(branch, 400_000);

      const recorded = await asUserCommitted(owner, [
        {
          sql: `select public.record_expense($1, $2, 60000::bigint,
                  public.business_date(), 'Fixture: airtime')::text as id`,
          params: [expenseAccountId, tillAccountId],
        },
      ]);
      const expenseId = String(recorded.rows[0]?.id);
      const status = await queryOne<{ status: string }>(
        `select status from public.expenses where id = $1`,
        [expenseId],
      );
      if (status.status === 'pending_approval') {
        await asUserCommitted(owner, [
          { sql: `select public.approve_expense($1)`, params: [expenseId] },
        ]);
      }

      const posted = await summary();

      const reversed = await asUserCommitted(owner, [
        {
          sql: `select public.reverse_expense($1, 'Recorded in error by the fixture')`,
          params: [expenseId],
        },
      ]);
      expect(reversed.ok, reversed.message).toBe(true);

      const after = await summary();
      expect(posted.totalExpenses - after.totalExpenses).toBe(60_000);
      expect(after.availableForLending - posted.availableForLending).toBe(60_000);
      expect(after.totalOutstanding).toBe(posted.totalOutstanding);
      expectIdentities(after);
    });
  });

  describe('after a disbursement', () => {
    it('raises what was lent and what is owed, and lowers available funds', async () => {
      const scenario = await createLoanScenario();
      const loanId = await createDraftLoan(scenario.clientId, { principal: 300_000 });
      await approveLoan(loanId, scenario);
      await fundBranchTill(branch, 1_000_000);

      const before = await summary();
      await disburseApprovedLoan(loanId, scenario, { fundTill: false });
      const after = await summary();

      const loan = await queryOne<{ interest: string; expected: string }>(
        `select total_interest::text as interest,
                total_expected_repayment::text as expected
           from public.loans where id = $1`,
        [loanId],
      );

      expect(after.principalDisbursed - before.principalDisbursed).toBe(300_000);
      expect(after.contractualInterest - before.contractualInterest).toBe(
        Number(loan.interest),
      );
      expect(after.contractualExpected - before.contractualExpected).toBe(
        Number(loan.expected),
      );
      expect(after.totalOutstanding - before.totalOutstanding).toBe(
        Number(loan.expected),
      );

      // The principal left the till. The interest did not: nobody has paid it.
      expect(before.availableForLending - after.availableForLending).toBe(300_000);
      expect(after.totalCollected).toBe(before.totalCollected);
      expectIdentities(after);
    });
  });

  describe('after a capital contribution', () => {
    it('adds nothing until it is confirmed, then adds to available funds', async () => {
      const recorder = await createTestUser('owner_admin');
      await query(`update public.profiles set branch_id = $1 where id = $2`, [
        branch,
        recorder.profileId,
      ]);

      const before = await summary();

      const recorded = await asUserCommitted(recorder, [
        {
          sql: `select public.record_capital_funding(
                  'equity', 5000000::bigint, $1, $2, 'Jane Trevor',
                  '2026-01-04'::date, 'bank_transfer', $3,
                  gen_random_uuid())::text as id`,
          params: [tillAccountId, equityAccountId, ref('EFT')],
        },
      ]);
      expect(recorded.ok, recorded.message).toBe(true);
      const fundingId = String(recorded.rows[0]?.id);

      // Recording is a document, not a posting. The dashboard must not count
      // money the business has only been promised.
      const submitted = await summary();
      expect(submitted.availableForLending).toBe(before.availableForLending);
      expect(submitted.ledgerBalance).toBe(before.ledgerBalance);

      const verified = await asUserCommitted(owner, [
        { sql: `select public.verify_capital_funding($1)`, params: [fundingId] },
      ]);
      expect(verified.ok, verified.message).toBe(true);

      const after = await summary();
      expect(after.availableForLending - before.availableForLending).toBe(5_000_000);
      expect(after.ledgerBalance - before.ledgerBalance).toBe(5_000_000);

      // Capital is not a repayment and not income from a borrower.
      expect(after.totalCollected).toBe(before.totalCollected);
      expect(after.totalOutstanding).toBe(before.totalOutstanding);
      expectIdentities(after);
    });
  });

  describe('after a reversal', () => {
    it('takes a repayment back out of collected and puts it back into owed', async () => {
      const loan = await disbursedLoan(500_000);
      const before = await summary();

      const paymentId = await postPayment(loan.loanId, owner, { amount: 100_000 });
      const paid = await summary();
      expect(paid.totalCollected - before.totalCollected).toBe(100_000);

      await reversePayment(paymentId, owner);

      const after = await summary();
      expect(after.totalCollected).toBe(before.totalCollected);
      expect(after.totalOutstanding).toBe(before.totalOutstanding);
      expect(after.principalCollected).toBe(before.principalCollected);
      expect(after.interestCollected).toBe(before.interestCollected);

      // The cash went back out of the till with it.
      expect(after.availableForLending).toBe(before.availableForLending);
      expectIdentities(after);
    });
  });

  // =========================================================================
  // The whole book, after everything above
  // =========================================================================

  describe('when all of it has happened', () => {
    it('still balances, and the summary still agrees with the ledger', async () => {
      const trial = await queryOne<{ debit: string; credit: string }>(
        `select coalesce(sum(total_debit), 0)::text as debit,
                coalesce(sum(total_credit), 0)::text as credit
           from public.trial_balance`,
      );
      expect(Number(trial.debit)).toBe(Number(trial.credit));

      expectIdentities(await summary());
    });
  });
});

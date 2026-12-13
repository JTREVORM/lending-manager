import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  asServiceRole,
  asUser,
  asUserCommitted,
  deleteTestUsers,
  type TestUser,
} from '../helpers/auth-fixtures';
import {
  closePool,
  getClient,
  hasDatabase,
  query,
  queryOne,
  setTestBusinessClock,
  skipReason,
} from '../helpers/db';
import {
  approveLoan,
  createDraftLoan,
  createLoanScenario,
  deleteTestLoans,
  disburseApprovedLoan,
  fundBranchTill,
  nextNin,
  nextPhone,
  submitLoan,
} from '../helpers/loan-fixtures';
import { deleteTestPayments } from '../helpers/payment-fixtures';

/**
 * Correcting a loan the business has been collecting against.
 *
 * ## What these two functions are for
 *
 * Four loans in production state agreements the business never made: wrong
 * dates, wrong daily collections, wrong totals. Nothing could correct them.
 * A loan's terms freeze when it leaves draft, and everything derived from
 * them — `loan_periods`, `loan_installments`, `loan_schedules`,
 * `payment_allocations` — is append-only, refused to every writer by
 * `reject_mutation()` including `service_role` and the table owner.
 *
 * The investigation proposed rebuilding those tables in place. That turned
 * out to be impossible without a function that could switch the append-only
 * guarantee off, which would be a worse hole than the defect. So the
 * correction is the one a paper book makes: write the corrected agreement,
 * withdraw the misstated record with a reason against it, and post the entry
 * that moves the position between them.
 *
 * ## What is asserted here, and why these things
 *
 * In the order the business cares about:
 *
 *   1. **The four reported scenarios**, with the investigation's own figures,
 *      down to the shilling — including that the two entries this design
 *      posts net to exactly the single correcting entry the report derived.
 *   2. **Nothing already recorded is lost.** Every payment, allocation,
 *      installment and journal entry a misstated record held is still there
 *      after it is withdrawn, and a corrected loan that did not carry the
 *      repayments over is refused.
 *   3. **The ledger balances across all of it**, and owner capital nets to
 *      zero across a withdrawn pre-cutover position.
 *   4. **Authorization**: the Owner's capability, a named actor, and the
 *      separation of duties where a second officer exists.
 *   5. **Idempotency**: a retried take-on returns the same loan and a retried
 *      restatement the same record; neither posts twice.
 *   6. **Concurrency**: two take-ons of the same agreement cannot both write.
 *   7. **Rollback**: a take-on that fails anywhere leaves nothing behind.
 *   8. **The rate ceiling**, which the 2026 cutover import did not apply at
 *      all, and which a rounding difference must not be able to walk through.
 */

const fixtureNow = new Date('2026-12-13T09:00:00.000Z');

const describeDb = hasDatabase ? describe : describe.skip;

if (!hasDatabase) {
  describe('loan restatement and take-on suite', () => {
    it.skip(`skipped — ${skipReason}`, () => undefined);
  });
}

let sequence = 0;

function reference(): string {
  sequence += 1;
  return `paper:agreement:${String(1000 + sequence)}`;
}

interface Figures {
  readonly principal: number;
  readonly interest: number;
  readonly total: number;
  readonly daily: number;
}

/*
 * The four agreements, as the borrowers have now confirmed them.
 *
 * These are the client-confirmed figures, which differ from the ones the
 * investigation published in two places that matter:
 *
 *   - the corrected LN260044 is collected at 10,000 a day, not 11,000, so it
 *     runs 36 collections rather than 32;
 *   - agreement C carries 65,300 of interest, not the 75,300 §8.3 published.
 *     That single difference is where the UGX 10,095 ceiling excess came from:
 *     10,000 of it was an overstatement in the report and the remaining 95 is
 *     ordinary rounding on a fifteen-per-cent agreement, inside the hundred
 *     the Owner accepts. No exceptional rate approval is needed for any of the
 *     four.
 *
 * Each is identified by its loan or client number, never by the borrower's
 * name: this repository is public.
 */

/** LN260044 as the agreement actually reads: 10,000 a day over 351,000. */
const LN260044_CORRECTED: Figures = {
  principal: 305_200,
  interest: 45_800,
  total: 351_000,
  daily: 10_000,
};

/** LN260044 as it was carried in: the figures the investigation found. */
const LN260044_AS_IMPORTED: Figures = {
  principal: 255_000,
  interest: 38_500,
  total: 293_500,
  daily: 11_000,
};

/** Borrower CL26041's unrecorded loan: 10,500 a day over 315,000. */
const CL26041: Figures = {
  principal: 273_900,
  interest: 41_100,
  total: 315_000,
  daily: 10_500,
};

/**
 * The unregistered borrower's loan: 16,500 a day over 500,000.
 *
 * 65,300 of interest on 434,700 is 1,502 bp a month against `IL-LEGACY`'s
 * 1,500 — ninety-five shillings of rounding, and inside the tolerance. The
 * 31 collections run just past a month, which is why the ceiling is computed
 * on the collection span and not on the integer term: as a two-month loan the
 * product would have appeared to permit 130,410.
 */
const UNREGISTERED: Figures = {
  principal: 434_700,
  interest: 65_300,
  total: 500_000,
  daily: 16_500,
};

/**
 * The fourth confirmed agreement: 6,000 a day over 172,500, nothing collected.
 *
 * Priced exactly at the ceiling — 22,500 is fifteen per cent of 150,000 — so
 * it is the case that proves the control admits what the product permits and
 * not a shilling less.
 */
const UNCOLLECTED: Figures = {
  principal: 150_000,
  interest: 22_500,
  total: 172_500,
  daily: 6_000,
};

/**
 * Take on an agreement as the Owner, committing it.
 *
 * `asUserCommitted` would do, but the take-on's own refusals are part of what
 * is tested, so the result has to be inspectable either way.
 */
async function takeOn(
  owner: TestUser,
  options: {
    /**
     * The borrower. Omitted, a fresh one is registered: `max_active_loans_per_client`
     * is one, so two take-ons for the same borrower would be refused by a rule
     * that has nothing to do with what is under test here.
     */
    readonly clientId?: string;
    readonly figures: Figures;
    readonly agreementDate: string;
    readonly treatment:
      'opening_position' | 'cash_already_paid_out' | 'superseded_record';
    readonly reference?: string;
    readonly fundingAccountId?: string | null;
    readonly repayments?: readonly {
      readonly date: string;
      readonly amount: number;
      readonly method?: string;
    }[];
    readonly supersedes?: string | null;
    readonly restatementReason?: string | null;
    readonly rateAuthorisation?: string | null;
  },
): Promise<{ ok: boolean; loanId?: string; message?: string; code?: string }> {
  const client = await getClient();

  try {
    await client.query('begin');
    await client.query(`select set_config('request.jwt.claim.sub', $1, true)`, [
      owner.authUserId,
    ]);

    const result = await client.query<{ loan: string }>(
      `select public.take_on_existing_agreement(
                $1, $2, $3::date, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, $13
              )::text as loan`,
      [
        options.reference ?? reference(),
        options.clientId ?? (await freshClient()),
        options.agreementDate,
        options.figures.principal,
        options.figures.interest,
        options.figures.total,
        options.figures.daily,
        options.treatment,
        options.fundingAccountId ?? null,
        JSON.stringify(options.repayments ?? []),
        options.supersedes ?? null,
        options.restatementReason ?? null,
        options.rateAuthorisation ?? null,
      ],
    );

    await client.query('commit');
    return { ok: true, loanId: result.rows[0]?.loan };
  } catch (error) {
    await client.query('rollback');
    const pgError = error as { code?: string; message?: string };
    return { ok: false, code: pgError.code, message: pgError.message };
  } finally {
    client.release();
  }
}

/** Carry a loan in through the 2026 cutover import, as production did. */
async function importedLoan(
  figures: Figures,
  paid: number,
  options: { readonly name?: string; readonly date?: string } = {},
): Promise<{ loanId: string; loanNumber: string; clientId: string }> {
  sequence += 1;

  const imported = await queryOne<{ loan: string; client: string }>(
    `select out_loan_id::text as loan, out_client_id::text as client
       from public.import_legacy_loan(
         $1, $2, $3::date, $4, $5, $6, $7, $8, $9)`,
    [
      `xlsx:Sheet1:row${String(700 + sequence)}`,
      options.name ?? `Carried Over Borrower ${String(sequence)}`,
      options.date ?? '2026-12-02',
      figures.principal,
      figures.interest,
      figures.total,
      figures.daily,
      paid,
      figures.total - paid,
    ],
  );

  const row = await queryOne<{ loan_number: string }>(
    `select loan_number from public.loans where id = $1`,
    [imported.loan],
  );

  return {
    loanId: imported.loan,
    loanNumber: row.loan_number,
    clientId: imported.client,
  };
}

async function balances(loanId: string): Promise<{
  scheduledTotal: number;
  totalPaid: number;
  principalRemaining: number;
  totalOutstanding: number;
  interestPaid: number;
  principalPaid: number;
}> {
  const row = await queryOne<Record<string, string>>(
    `select scheduled_total::text, total_paid::text, principal_remaining::text,
            total_outstanding::text, interest_paid::text, principal_paid::text
       from public.loan_balances where loan_id = $1`,
    [loanId],
  );

  return {
    scheduledTotal: Number(row.scheduled_total),
    totalPaid: Number(row.total_paid),
    principalRemaining: Number(row.principal_remaining),
    totalOutstanding: Number(row.total_outstanding),
    interestPaid: Number(row.interest_paid),
    principalPaid: Number(row.principal_paid),
  };
}

/** The signed movement on one account, debits less credits. */
async function accountMovement(code: string): Promise<number> {
  const row = await queryOne<{ net: string }>(
    `select coalesce(sum(jl.debit) - sum(jl.credit), 0)::text as net
       from public.journal_lines jl
       join public.ledger_accounts a on a.id = jl.account_id
      where a.code = $1`,
    [code],
  );
  return Number(row.net);
}

/** The movement on one account from the entries of one loan. */
async function loanAccountMovement(loanId: string, code: string): Promise<number> {
  const row = await queryOne<{ net: string }>(
    `select coalesce(sum(jl.debit) - sum(jl.credit), 0)::text as net
       from public.journal_lines jl
       join public.journal_entries e on e.id = jl.entry_id
       join public.ledger_accounts a on a.id = jl.account_id
      where e.loan_id = $1 and a.code = $2`,
    [loanId, code],
  );
  return Number(row.net);
}

/**
 * A borrower with nothing on the books.
 *
 * `max_active_loans_per_client` is one, so every scenario that registers an
 * agreement needs its own borrower. The profile is complete, because
 * `loans_require_complete_client_profile` asks for that and an incomplete
 * profile is F5's subject rather than this suite's.
 */
async function freshClient(): Promise<string> {
  const row = await queryOne<{ id: string }>(
    `insert into public.clients
       (full_name, sex, date_of_birth, phone, occupation, village_area, district, status)
     values ('Take On Borrower', 'female', '1990-01-01', $1, 'Trader', 'Kalerwe', 'Kampala',
             'active')
     returning id::text as id`,
    [nextPhone()],
  );
  await query(`insert into public.client_identities (client_id, nin) values ($1, $2)`, [
    row.id,
    nextNin('CF'),
  ]);
  return row.id;
}

/** The rounding the business accepts on a price, as the Owner would set it. */
async function setTolerance(shillings: number): Promise<void> {
  await query(
    `update public.business_settings set agreed_total_tolerance_ugx = $1 where id = 1`,
    [shillings],
  );
}

async function trialBalanceDifference(): Promise<number> {
  const row = await queryOne<{ difference: string }>(
    `select coalesce(sum(debit) - sum(credit), 0)::text as difference
       from public.journal_lines`,
  );
  return Number(row.difference);
}

describeDb(
  'restating a misstated loan and taking on an existing agreement',
  { timeout: 180_000 },
  () => {
    let owner: TestUser;
    let manager: TestUser;
    let clientId: string;
    let cashAccountId: string;

    beforeAll(async () => {
      await setTestBusinessClock(fixtureNow);
      await deleteTestPayments();
      await deleteTestLoans();
      await deleteTestUsers();

      const scenario = await createLoanScenario();
      owner = scenario.owner;
      manager = scenario.manager;
      clientId = scenario.clientId;

      // The head office till, which is where a loan paid out in cash comes from.
      const cash = await queryOne<{ id: string; branch_id: string }>(
        `select a.id::text as id, a.branch_id::text as branch_id
         from public.ledger_accounts a
        where a.cash_kind = 'cash_at_hand'
        order by a.code
        limit 1`,
      );
      cashAccountId = cash.id;

      // A take-on with `cash_already_paid_out` applies
      // `assert_cash_funds_available`, exactly as a disbursement does, so the
      // till has to hold the money. Five million covers every scenario here
      // and leaves the ninety-million test refused for the reason it is about.
      await fundBranchTill(cash.branch_id, 5_000_000);

      // The tolerance the Owner intends in production: a hundred shillings, to
      // absorb the rounding in a flat charge agreed as one figure. Scenario
      // 8.2 needs fifteen of it; the migration caps the setting at ten
      // thousand, so widening it past the rounding it is for takes a migration
      // and not a settings change.
      await setTolerance(100);
    });

    afterAll(async () => {
      await deleteTestPayments();
      await deleteTestLoans();
      await deleteTestUsers();
      await closePool();
    });

    // =========================================================================
    // Scenario 8.3 — the unregistered borrower, taken on as an opening position
    //
    // The simplest of the four, and the one that proves the arithmetic: the
    // investigation derived the split by hand and this reproduces it from the
    // system's own rule.
    // =========================================================================

    describe('an agreement that predates these books', () => {
      it("reproduces the investigation's figures for the unregistered borrower", async () => {
        const result = await takeOn(owner, {
          figures: UNREGISTERED,
          agreementDate: '2026-11-20',
          treatment: 'opening_position',
          repayments: [{ date: '2026-11-21', amount: 38_000 }],
        });

        expect(result.ok, result.message).toBe(true);

        const b = await balances(result.loanId!);

        // 16,500 a day over 500,000 is 31 collections, and the schedule has to
        // sum to the agreement exactly rather than approximately.
        expect(b.scheduledTotal).toBe(500_000);
        expect(b.totalPaid).toBe(38_000);

        // Interest 6,465, principal 31,535, principal remaining 403,165 —
        // which is the split §8.3 itself published for a daily collection of
        // 16,500, reproduced to the shilling by this system's own rule.
        //
        // The report's headline figure of 6,661 was computed at 17,000 a day,
        // the daily the borrower has now corrected to 16,500; the report
        // stated the alternative in the same breath ("at 16,500 the split is
        // interest 6,465 / principal 31,535"). So the engine and the
        // investigation agree once both are working from the confirmed
        // agreement, and the interest-first allocation rule needed no change.
        expect(b.interestPaid).toBe(6_465);
        expect(b.principalPaid).toBe(31_535);
        expect(b.principalRemaining).toBe(403_165);

        const installments = await queryOne<{ n: string }>(
          `select pg_catalog.count(*)::text as n
           from public.loan_installments where loan_id = $1`,
          [result.loanId],
        );
        expect(Number(installments.n)).toBe(31);
      });

      it('anchors the collection dates on the day the agreement was actually made', async () => {
        // RC7. `import_legacy_loan` anchors on the loan date it is given; what
        // it could not do was take an agreement date for a loan being
        // registered now. The first collection falls the day after.
        const result = await takeOn(owner, {
          figures: UNREGISTERED,
          agreementDate: '2026-10-05',
          treatment: 'opening_position',
        });

        expect(result.ok, result.message).toBe(true);

        const row = await queryOne<{ first: string; last: string }>(
          `select min(due_date)::text as first, max(due_date)::text as last
           from public.loan_installments where loan_id = $1`,
          [result.loanId],
        );

        expect(row.first).toBe('2026-10-06');
        expect(row.last).toBe('2026-11-05');
      });

      it('posts the opening position against owner capital, and touches no till', async () => {
        const cashBefore = await accountMovement('1010-BR2601');

        const result = await takeOn(owner, {
          figures: UNREGISTERED,
          agreementDate: '2026-11-20',
          treatment: 'opening_position',
          repayments: [{ date: '2026-11-21', amount: 38_000 }],
        });

        expect(result.ok, result.message).toBe(true);

        // Dr 1200 434,700 / Cr 3000 434,700, then Dr 3000 31,535 / Cr 1200
        // 31,535 for the principal already recovered — exactly the entry §8.3
        // derived, on the confirmed figures.
        expect(await loanAccountMovement(result.loanId!, '1200')).toBe(403_165);
        expect(await loanAccountMovement(result.loanId!, '3000')).toBe(-403_165);

        // No cash leg and no income leg: the money moved before these books
        // opened.
        expect(await loanAccountMovement(result.loanId!, '4100')).toBe(0);
        expect(await accountMovement('1010-BR2601')).toBe(cashBefore);

        expect(await trialBalanceDifference()).toBe(0);
      });

      it('records each historical collection on its own date, and refuses to reverse any of them', async () => {
        const result = await takeOn(owner, {
          figures: UNREGISTERED,
          agreementDate: '2026-11-01',
          treatment: 'opening_position',
          repayments: [
            { date: '2026-11-02', amount: 17_000 },
            { date: '2026-11-03', amount: 17_000 },
            { date: '2026-11-05', amount: 4_000 },
          ],
        });

        expect(result.ok, result.message).toBe(true);

        const rows = await query<{ day: string; amount: string; legacy: boolean }>(
          `select (received_at at time zone public.business_timezone())::date::text as day,
                amount::text as amount, is_legacy_opening as legacy
           from public.loan_payments
          where loan_id = $1
          order by received_at`,
          [result.loanId],
        );

        // Three collections, on the three days they were taken — which is the
        // whole point of F2 over the cutover import, where they were one number
        // with no date at all.
        expect(rows.map((r) => [r.day, Number(r.amount)])).toEqual([
          ['2026-11-02', 17_000],
          ['2026-11-03', 17_000],
          ['2026-11-05', 4_000],
        ]);
        expect(rows.every((r) => r.legacy)).toBe(true);

        // No journal entry for any of them: posting one would put money in
        // today's till that is not there.
        const entries = await queryOne<{ n: string }>(
          `select pg_catalog.count(*)::text as n
           from public.journal_entries
          where loan_id = $1 and source_type = 'loan_repayment'`,
          [result.loanId],
        );
        expect(Number(entries.n)).toBe(0);

        // And 20261213000100 protects them, without this migration changing a
        // line of it.
        const payment = await queryOne<{ id: string }>(
          `select id::text as id from public.loan_payments
          where loan_id = $1 order by received_at limit 1`,
          [result.loanId],
        );

        const refused = await asUser(
          owner,
          `select public.reverse_payment($1, 'testing the protection')`,
          [payment.id],
        );

        expect(refused.ok).toBe(false);
        expect(refused.message).toMatch(/opening paid-to-date carried over/);
      });

      it('allocates every collection to the shilling', async () => {
        const result = await takeOn(owner, {
          figures: UNREGISTERED,
          agreementDate: '2026-11-01',
          treatment: 'opening_position',
          repayments: [
            { date: '2026-11-02', amount: 17_000 },
            { date: '2026-11-03', amount: 9_500 },
            { date: '2026-11-04', amount: 11_500 },
          ],
        });

        expect(result.ok, result.message).toBe(true);

        // Each payment's allocations sum to the payment, and the whole lot sums
        // to what was collected. A slice taken as the difference of two clamped
        // cumulative figures is exact; this is what proves it.
        const rows = await query<{ amount: string; allocated: string }>(
          `select p.amount::text as amount,
                coalesce(sum(a.allocated_amount), 0)::text as allocated
           from public.loan_payments p
           left join public.payment_allocations a on a.payment_id = p.id
          where p.loan_id = $1
          group by p.id, p.amount`,
          [result.loanId],
        );

        for (const row of rows) {
          expect(Number(row.allocated)).toBe(Number(row.amount));
        }

        const b = await balances(result.loanId!);
        expect(b.totalPaid).toBe(38_000);
        expect(b.interestPaid + b.principalPaid).toBe(38_000);
      });
    });

    // =========================================================================
    // Scenario 8.2 — borrower CL26041, paid out in cash and never recorded
    // =========================================================================

    describe('an agreement whose cash left a till on these books', () => {
      it("reproduces the investigation's entries for borrower CL26041", async () => {
        const cashBefore = await accountMovement('1010-BR2601');

        const result = await takeOn(owner, {
          figures: CL26041,
          agreementDate: '2026-12-10',
          treatment: 'cash_already_paid_out',
          fundingAccountId: cashAccountId,
          repayments: [{ date: '2026-12-11', amount: 31_500 }],
        });

        expect(result.ok, result.message).toBe(true);

        const b = await balances(result.loanId!);

        // The split §8.2 derived at a daily of 10,500: interest 4,110,
        // principal 27,390.
        expect(b.scheduledTotal).toBe(315_000);
        expect(b.interestPaid).toBe(4_110);
        expect(b.principalPaid).toBe(27_390);

        // Dr 1200 273,900 / Cr cash 273,900 on the agreement date, then the
        // receipt: Dr cash 31,500 / Cr 1200 27,390 / Cr 4100 4,110.
        expect(await loanAccountMovement(result.loanId!, '1200')).toBe(273_900 - 27_390);
        expect(await loanAccountMovement(result.loanId!, '4100')).toBe(-4_110);
        expect(await accountMovement('1010-BR2601')).toBe(cashBefore - 273_900 + 31_500);

        // Owner capital is untouched: this was not a position funded before
        // these books opened, and saying it was would hide a real cash movement.
        expect(await loanAccountMovement(result.loanId!, '3000')).toBe(0);

        expect(await trialBalanceDifference()).toBe(0);
      });

      it('posts the collections as the receipts they were, and leaves them reversible', async () => {
        const result = await takeOn(owner, {
          figures: CL26041,
          agreementDate: '2026-12-10',
          treatment: 'cash_already_paid_out',
          fundingAccountId: cashAccountId,
          repayments: [{ date: '2026-12-11', amount: 31_500 }],
        });

        expect(result.ok, result.message).toBe(true);

        const rows = await query<{ legacy: boolean; id: string }>(
          `select is_legacy_opening as legacy, id::text as id
           from public.loan_payments where loan_id = $1`,
          [result.loanId],
        );

        // Not an opening record: the cash really is in the till, so it can be
        // given back if the receipt was wrong. That distinction is the whole
        // reason the funding treatment is an argument and not an assumption.
        expect(rows.every((r) => !r.legacy)).toBe(true);

        const entries = await queryOne<{ n: string }>(
          `select pg_catalog.count(*)::text as n
           from public.journal_entries
          where loan_id = $1 and source_type = 'loan_repayment'`,
          [result.loanId],
        );
        expect(Number(entries.n)).toBe(1);
      });

      it('refuses a cash payout from a till that never held the money', async () => {
        // `assert_cash_funds_available`, exactly as `post_disbursement_journal`
        // applies it. A take-on cannot be used to pay out of an unfunded
        // branch, which is Decision A (20261120000400) and not something this
        // function gets to decide for itself.
        const result = await takeOn(owner, {
          figures: {
            principal: 90_000_000,
            interest: 9_000_000,
            total: 99_000_000,
            daily: 1_000_000,
          },
          agreementDate: '2026-12-10',
          treatment: 'cash_already_paid_out',
          fundingAccountId: cashAccountId,
        });

        expect(result.ok).toBe(false);
        expect(result.message).toMatch(/funds|available|cash/i);
      });

      it('refuses a cash payout with no account named', async () => {
        const result = await takeOn(owner, {
          figures: CL26041,
          agreementDate: '2026-12-10',
          treatment: 'cash_already_paid_out',
          fundingAccountId: null,
        });

        expect(result.ok).toBe(false);
      });
    });

    // =========================================================================
    // Scenario 8.1 — LN260044, restated
    //
    // The one the whole design exists for, and the strongest assertion in this
    // file: the two entries this design posts net to exactly the single
    // correcting entry the investigation derived.
    // =========================================================================

    describe('withdrawing a misstated record in favour of a corrected one', () => {
      it("reproduces the investigation's net correction for LN260044", async () => {
        const misstated = await importedLoan(LN260044_AS_IMPORTED, 30_000);

        const before = await balances(misstated.loanId);
        expect(before.principalRemaining).toBe(229_329);
        expect(before.totalOutstanding).toBe(263_500);

        const before1200 = await loanAccountMovement(misstated.loanId, '1200');
        const before3000 = await loanAccountMovement(misstated.loanId, '3000');
        expect(before1200).toBe(229_329);

        const result = await takeOn(owner, {
          clientId: misstated.clientId,
          figures: LN260044_CORRECTED,
          agreementDate: '2026-12-02',
          treatment: 'opening_position',
          repayments: [
            { date: '2026-12-03', amount: 30_000 },
            { date: '2026-12-09', amount: 30_000 },
          ],
          supersedes: misstated.loanId,
          restatementReason:
            'The figures carried over from row 47 did not match the signed agreement; the Secretary has confirmed 305,200 principal, 45,800 interest and 11,000 a day.',
        });

        expect(result.ok, result.message).toBe(true);

        const after = await balances(result.loanId!);

        // On the confirmed daily of 10,000: 36 collections, interest summing
        // to 45,800, and the 60,000 collected — the 30,000 already recorded
        // against the withdrawn record plus the 30,000 that was not — covering
        // six collections exactly and splitting interest 7,829 / principal
        // 52,171, leaving 253,029 of principal.
        //
        // §8.1 derived 8,612 / 51,388 at 11,000 a day. Same rule, different
        // agreement: the schedule is 36 collections rather than 32, so each
        // one carries less interest.
        expect(after.scheduledTotal).toBe(351_000);
        expect(after.totalPaid).toBe(60_000);
        expect(after.interestPaid).toBe(7_829);
        expect(after.principalPaid).toBe(52_171);
        expect(after.principalRemaining).toBe(253_029);
        expect(after.totalOutstanding).toBe(291_000);

        const installments = await queryOne<{ n: string }>(
          `select pg_catalog.count(*)::text as n
           from public.loan_installments where loan_id = $1`,
          [result.loanId],
        );
        expect(Number(installments.n)).toBe(36);

        // The net movement across both loans, measured as the change this
        // correction made: Dr 1200 23,700 / Cr 3000 23,700 — the single
        // correcting entry §8.1 derived, recomputed on the confirmed daily of
        // 10,000 (the report's 24,483 was at 11,000). Two entries rather than one because a
        // journal entry names one loan, and the sum has to come out the same —
        // this is the assertion that says it does.
        //
        // Measured as a change rather than as a balance because the misstated
        // record's own opening entry is still on the books and must stay
        // there: nothing is deleted, so the receivable before the correction
        // is the baseline the correction is read against.
        const net1200 =
          (await loanAccountMovement(misstated.loanId, '1200')) +
          (await loanAccountMovement(result.loanId!, '1200')) -
          before1200;
        const net3000 =
          (await loanAccountMovement(misstated.loanId, '3000')) +
          (await loanAccountMovement(result.loanId!, '3000')) -
          before3000;

        expect(net1200).toBe(23_700);
        expect(net3000).toBe(-23_700);

        // And the withdrawn record now carries nothing: its whole receivable
        // moved out, which is what makes the correction a move and not a
        // second debt.
        expect(await loanAccountMovement(misstated.loanId, '1200')).toBe(0);

        // No cash and no income moved in either direction. This is a
        // pre-cutover position being corrected, not money changing hands.
        expect(await loanAccountMovement(result.loanId!, '4100')).toBe(0);
        expect(await trialBalanceDifference()).toBe(0);
      });

      it('leaves the withdrawn record saying exactly what it said, and why it was withdrawn', async () => {
        const misstated = await importedLoan(LN260044_AS_IMPORTED, 30_000);

        const held = await queryOne<{
          installments: string;
          payments: string;
          entries: string;
        }>(
          `select (select pg_catalog.count(*) from public.loan_installments where loan_id = $1)::text as installments,
                (select pg_catalog.count(*) from public.loan_payments where loan_id = $1)::text as payments,
                (select pg_catalog.count(*) from public.journal_entries where loan_id = $1)::text as entries`,
          [misstated.loanId],
        );

        const result = await takeOn(owner, {
          clientId: misstated.clientId,
          figures: LN260044_CORRECTED,
          agreementDate: '2026-12-02',
          treatment: 'opening_position',
          repayments: [{ date: '2026-12-03', amount: 30_000 }],
          supersedes: misstated.loanId,
          restatementReason: 'Row 47 was entered against the wrong figures.',
        });

        expect(result.ok, result.message).toBe(true);

        const loan = await queryOne<{
          status: string;
          principal: string;
          total: string;
          reason: string;
          superseded_by: string;
          restated_by: string | null;
        }>(
          `select status, principal_amount::text as principal,
                total_expected_repayment::text as total,
                restatement_reason as reason,
                superseded_by_loan_id::text as superseded_by,
                restated_by::text as restated_by
           from public.loans where id = $1`,
          [misstated.loanId],
        );

        expect(loan.status).toBe('restated');
        expect(loan.superseded_by).toBe(result.loanId);
        expect(loan.reason).toMatch(/wrong figures/);
        expect(loan.restated_by).not.toBeNull();

        // Its own figures are untouched. `restated` says the business no longer
        // stands behind the record, not that it never happened.
        expect(Number(loan.principal)).toBe(LN260044_AS_IMPORTED.principal);
        expect(Number(loan.total)).toBe(LN260044_AS_IMPORTED.total);

        // And everything it held is still there, to the row.
        const stillHeld = await queryOne<{
          installments: string;
          payments: string;
          entries: string;
        }>(
          `select (select pg_catalog.count(*) from public.loan_installments where loan_id = $1)::text as installments,
                (select pg_catalog.count(*) from public.loan_payments where loan_id = $1)::text as payments,
                (select pg_catalog.count(*) from public.journal_entries where loan_id = $1
                  and source_type <> 'loan_restatement')::text as entries`,
          [misstated.loanId],
        );

        expect(stillHeld).toEqual(held);
      });

      it('records the whole before-and-after in the register and in the audit trail', async () => {
        const misstated = await importedLoan(LN260044_AS_IMPORTED, 30_000);

        const result = await takeOn(owner, {
          clientId: misstated.clientId,
          figures: LN260044_CORRECTED,
          agreementDate: '2026-12-02',
          treatment: 'opening_position',
          repayments: [{ date: '2026-12-03', amount: 30_000 }],
          supersedes: misstated.loanId,
          restatementReason: 'Row 47 was entered against the wrong figures.',
        });

        expect(result.ok, result.message).toBe(true);

        const register = await queryOne<Record<string, string>>(
          `select before_principal::text, before_interest::text, before_total::text,
                before_total_collected::text, before_principal_remaining::text,
                before_installments::text, before_payments::text,
                after_principal::text, after_interest::text, after_total::text,
                after_total_collected::text,
                adjustment_amount::text, adjustment_account_code,
                replacement_loan_number, reason
           from public.loan_restatements where loan_id = $1`,
          [misstated.loanId],
        );

        expect(Number(register.before_principal)).toBe(LN260044_AS_IMPORTED.principal);
        expect(Number(register.before_total)).toBe(LN260044_AS_IMPORTED.total);
        expect(Number(register.before_total_collected)).toBe(30_000);
        expect(Number(register.before_principal_remaining)).toBe(229_329);
        expect(Number(register.before_payments)).toBe(1);
        expect(Number(register.after_principal)).toBe(LN260044_CORRECTED.principal);
        expect(Number(register.after_total)).toBe(LN260044_CORRECTED.total);
        expect(Number(register.adjustment_amount)).toBe(229_329);
        expect(register.adjustment_account_code).toBe('3000');
        expect(register.reason).toMatch(/wrong figures/);

        // The same before-and-after in `audit_log`, so somebody following one
        // loan's history sees it without knowing the register exists.
        const audit = await queryOne<{
          old_total: string;
          new_total: string;
          action: string;
        }>(
          `select action,
                (old_values ->> 'total_expected_repayment') as old_total,
                (new_values ->> 'total_expected_repayment') as new_total
           from public.audit_log
          where entity_id = $1 and action = 'loan.restated'`,
          [misstated.loanId],
        );

        expect(audit.action).toBe('loan.restated');
        expect(Number(audit.old_total)).toBe(LN260044_AS_IMPORTED.total);
        expect(Number(audit.new_total)).toBe(LN260044_CORRECTED.total);
      });

      it('refuses a corrected loan that does not carry what the borrower has already paid', async () => {
        // The failure this function must never have. The corrected agreement
        // records only 30,000 of the 60,000 collected, so withdrawing the
        // misstated record would lose half the borrower's repayments.
        const misstated = await importedLoan(LN260044_AS_IMPORTED, 60_000);

        const result = await takeOn(owner, {
          clientId: misstated.clientId,
          figures: LN260044_CORRECTED,
          agreementDate: '2026-12-02',
          treatment: 'opening_position',
          repayments: [{ date: '2026-12-03', amount: 30_000 }],
          supersedes: misstated.loanId,
          restatementReason: 'Row 47 was entered against the wrong figures.',
        });

        expect(result.ok).toBe(false);
        expect(result.message).toMatch(
          /must carry everything the borrower has already paid/,
        );

        // And nothing happened at all: the misstated record is still active and
        // no corrected loan was written.
        const after = await queryOne<{ status: string; others: string }>(
          `select l.status,
                (select pg_catalog.count(*) from public.loans o
                  where o.client_id = l.client_id and o.id <> l.id)::text as others
           from public.loans l where l.id = $1`,
          [misstated.loanId],
        );

        expect(after.status).toBe('active');
        expect(Number(after.others)).toBe(0);
      });

      it('refuses to restate a loan that was never disbursed', async () => {
        const draft = await createDraftLoan(await freshClient());

        const refused = await asUser(
          owner,
          `select public.restate_loan_agreement($1, 'the figures are wrong')`,
          [draft],
        );

        expect(refused.ok).toBe(false);
        expect(refused.message).toMatch(/cancelled and written again/);
      });

      it('refuses a replacement belonging to another borrower', async () => {
        const misstated = await importedLoan(LN260044_AS_IMPORTED, 30_000);
        const other = await importedLoan(UNREGISTERED, 38_000);

        const refused = await asUser(
          owner,
          `select public.restate_loan_agreement($1, 'the figures are wrong', $2)`,
          [misstated.loanId, other.loanId],
        );

        expect(refused.ok).toBe(false);
        expect(refused.message).toMatch(/belongs to a different borrower/);
      });

      it('is terminal: a withdrawn record cannot be brought back into use', async () => {
        const misstated = await importedLoan(LN260044_AS_IMPORTED, 30_000);

        // Withdrawn on its own, naming no replacement, so the borrower has no
        // active loan at all: `max_active_loans_per_client` is one, and with a
        // corrected loan in place it would refuse this update before the state
        // machine ever saw it. What is under test is the state machine.
        const result = await asUserCommitted(owner, [
          {
            sql: `select public.restate_loan_agreement($1, 'row 47 was entered against the wrong figures')::text as id`,
            params: [misstated.loanId],
          },
        ]);

        expect(result.ok, result.message).toBe(true);

        // Not even `service_role`, which bypasses RLS and every capability
        // check, and is stopped only by the state machine.
        const reopened = await asServiceRole(
          `update public.loans set status = 'active' where id = $1`,
          [misstated.loanId],
        );

        expect(reopened.ok).toBe(false);
        expect(reopened.message).toMatch(/cannot move from restated to active/);
      });
    });

    // =========================================================================
    // Authorization
    // =========================================================================

    describe('who may do it', () => {
      it('refuses a Manager, who may approve loans but not withdraw one', async () => {
        const misstated = await importedLoan(LN260044_AS_IMPORTED, 30_000);

        const refused = await asUser(
          manager,
          `select public.restate_loan_agreement($1, 'the figures are wrong')`,
          [misstated.loanId],
        );

        expect(refused.ok).toBe(false);
        expect(refused.code).toBe('42501');
        expect(refused.message).toMatch(/loans:restate/);
      });

      it('refuses a Manager a take-on', async () => {
        const refused = await asUser(
          manager,
          `select public.take_on_existing_agreement(
                  $1, $2, '2026-11-20'::date, 434700, 75300, 510000, 17000,
                  'opening_position')`,
          [reference(), clientId],
        );

        expect(refused.ok).toBe(false);
        expect(refused.code).toBe('42501');
        expect(refused.message).toMatch(/loans:take_on/);
      });

      it('refuses a restatement with no reason', async () => {
        const misstated = await importedLoan(LN260044_AS_IMPORTED, 30_000);

        const refused = await asUser(
          owner,
          `select public.restate_loan_agreement($1, '   ')`,
          [misstated.loanId],
        );

        expect(refused.ok).toBe(false);
        expect(refused.message).toMatch(/Say why this agreement is being restated/);
      });

      it('refuses a supersession with no reason, before anything is written', async () => {
        const misstated = await importedLoan(LN260044_AS_IMPORTED, 30_000);

        const result = await takeOn(owner, {
          clientId: misstated.clientId,
          figures: LN260044_CORRECTED,
          agreementDate: '2026-12-02',
          treatment: 'opening_position',
          repayments: [{ date: '2026-12-03', amount: 30_000 }],
          supersedes: misstated.loanId,
          restatementReason: null,
        });

        expect(result.ok).toBe(false);
        expect(result.message).toMatch(/say why loan .* is being replaced/i);

        const loans = await queryOne<{ n: string }>(
          `select pg_catalog.count(*)::text as n from public.loans where client_id = $1`,
          [misstated.clientId],
        );
        expect(Number(loans.n)).toBe(1);
      });

      it('refuses the status and the four columns to service_role', async () => {
        // Stated before the trusted-path exemption, the Phase 2 lesson: a
        // leaked secret key is the privileged client, and a withdrawal written
        // this way would take a position off the books with no entry behind it.
        const misstated = await importedLoan(LN260044_AS_IMPORTED, 30_000);

        const direct = await asServiceRole(
          `update public.loans
            set status = 'restated',
                restated_at = now(),
                restated_by = null,
                restatement_reason = 'bypassing the function'
          where id = $1`,
          [misstated.loanId],
        );

        expect(direct.ok).toBe(false);
        expect(direct.message).toMatch(
          /restate_loan_agreement, not by writing to the loan/,
        );

        const columnsOnly = await asServiceRole(
          `update public.loans set superseded_by_loan_id = $2 where id = $1`,
          [misstated.loanId, misstated.loanId],
        );

        expect(columnsOnly.ok).toBe(false);
      });

      it('keeps both registers append-only, even for the table owner', async () => {
        const misstated = await importedLoan(LN260044_AS_IMPORTED, 30_000);

        const result = await takeOn(owner, {
          clientId: misstated.clientId,
          figures: LN260044_CORRECTED,
          agreementDate: '2026-12-02',
          treatment: 'opening_position',
          repayments: [{ date: '2026-12-03', amount: 30_000 }],
          supersedes: misstated.loanId,
          restatementReason: 'Row 47 was entered against the wrong figures.',
        });

        expect(result.ok, result.message).toBe(true);

        await expect(
          query(`update public.loan_restatements set reason = 'something else'`),
        ).rejects.toThrow(/append-only/);

        await expect(query(`delete from public.loan_take_ons`)).rejects.toThrow(
          /append-only/,
        );
      });
    });

    // =========================================================================
    // Idempotency, concurrency and rollback
    // =========================================================================

    describe('doing it twice', () => {
      it('returns the same loan when a take-on is retried with the same figures', async () => {
        const paper = reference();
        // The same borrower, because a retry is the same agreement: the
        // function refuses a reference it has seen against a different client.
        const borrower = await freshClient();

        const first = await takeOn(owner, {
          clientId: borrower,
          figures: UNREGISTERED,
          agreementDate: '2026-11-20',
          treatment: 'opening_position',
          reference: paper,
          repayments: [{ date: '2026-11-21', amount: 38_000 }],
        });

        expect(first.ok, first.message).toBe(true);

        const second = await takeOn(owner, {
          clientId: borrower,
          figures: UNREGISTERED,
          agreementDate: '2026-11-20',
          treatment: 'opening_position',
          reference: paper,
          repayments: [{ date: '2026-11-21', amount: 38_000 }],
        });

        expect(second.ok, second.message).toBe(true);
        expect(second.loanId).toBe(first.loanId);

        // One loan, one set of collections, one entry. A retry after a dropped
        // connection must not put the same debt on the books twice.
        const counts = await queryOne<{
          loans: string;
          payments: string;
          entries: string;
        }>(
          `select (select pg_catalog.count(*) from public.loan_take_ons where source_reference = $1)::text as loans,
                (select pg_catalog.count(*) from public.loan_payments where loan_id = $2)::text as payments,
                (select pg_catalog.count(*) from public.journal_entries where loan_id = $2)::text as entries`,
          [paper, first.loanId],
        );

        expect(Number(counts.loans)).toBe(1);
        expect(Number(counts.payments)).toBe(1);
        expect(Number(counts.entries)).toBe(1);
      });

      it('refuses a second take-on of the same agreement with different figures', async () => {
        const paper = reference();
        const borrower = await freshClient();

        const first = await takeOn(owner, {
          clientId: borrower,
          figures: UNREGISTERED,
          agreementDate: '2026-11-20',
          treatment: 'opening_position',
          reference: paper,
        });

        expect(first.ok, first.message).toBe(true);

        const second = await takeOn(owner, {
          clientId: borrower,
          figures: { ...UNREGISTERED, interest: 80_300, total: 515_000 },
          agreementDate: '2026-11-20',
          treatment: 'opening_position',
          reference: paper,
        });

        expect(second.ok).toBe(false);
        expect(second.message).toMatch(/already registered as loan/);
        expect(second.message).toMatch(/Restate that loan deliberately/);
      });

      it('returns the same restatement when it is retried', async () => {
        const misstated = await importedLoan(LN260044_AS_IMPORTED, 30_000);

        const first = await asUser(
          owner,
          `select public.restate_loan_agreement($1, 'entered twice in error')::text as id`,
          [misstated.loanId],
        );
        expect(first.ok, first.message).toBe(true);

        // `asUser` rolls back, so do it for real and then retry — as the
        // Owner, because the capability check is stated before the
        // trusted-path exemption and binds the table owner as well.
        const committed = await asUserCommitted(owner, [
          {
            sql: `select public.restate_loan_agreement($1, 'entered twice in error')::text as id`,
            params: [misstated.loanId],
          },
        ]);
        const retried = await asUserCommitted(owner, [
          {
            sql: `select public.restate_loan_agreement($1, 'entered twice in error')::text as id`,
            params: [misstated.loanId],
          },
        ]);

        expect(committed.ok, committed.message).toBe(true);
        expect(retried.ok, retried.message).toBe(true);
        expect(retried.rows[0]?.id).toBe(committed.rows[0]?.id);

        const entries = await queryOne<{ n: string }>(
          `select pg_catalog.count(*)::text as n
           from public.journal_entries
          where loan_id = $1 and source_type = 'loan_restatement'`,
          [misstated.loanId],
        );

        // One withdrawal entry, not two. This is the assertion that makes a
        // retry safe rather than merely quiet.
        expect(Number(entries.n)).toBe(1);
      });

      it('refuses a second restatement that names a different replacement', async () => {
        const misstated = await importedLoan(LN260044_AS_IMPORTED, 30_000);

        const done = await asUserCommitted(owner, [
          {
            sql: `select public.restate_loan_agreement($1, 'entered twice in error')`,
            params: [misstated.loanId],
          },
        ]);
        expect(done.ok, done.message).toBe(true);

        const refused = await asUser(
          owner,
          `select public.restate_loan_agreement($1, 'again', $2)`,
          [misstated.loanId, misstated.loanId],
        );

        expect(refused.ok).toBe(false);
      });

      it('lets only one of two concurrent take-ons of the same agreement write', async () => {
        const paper = reference();
        const borrower = await freshClient();

        const [first, second] = await Promise.all([
          takeOn(owner, {
            clientId: borrower,
            figures: UNREGISTERED,
            agreementDate: '2026-11-20',
            treatment: 'opening_position',
            reference: paper,
          }),
          takeOn(owner, {
            clientId: borrower,
            figures: UNREGISTERED,
            agreementDate: '2026-11-20',
            treatment: 'opening_position',
            reference: paper,
          }),
        ]);

        // Both succeed — the second waits on the advisory lock and then finds
        // the work already done — and both name the same loan. What must never
        // happen is two loans.
        expect(first.ok, first.message).toBe(true);
        expect(second.ok, second.message).toBe(true);
        expect(second.loanId).toBe(first.loanId);

        const rows = await queryOne<{ n: string }>(
          `select pg_catalog.count(*)::text as n
           from public.loan_take_ons where source_reference = $1`,
          [paper],
        );
        expect(Number(rows.n)).toBe(1);
      });

      it('leaves nothing behind when a take-on fails late', async () => {
        // The collections total more than the loan, which is caught after the
        // figures but the point is the whole transaction: no loan, no schedule,
        // no payment, no entry.
        const before = await queryOne<{ loans: string; entries: string }>(
          `select (select pg_catalog.count(*) from public.loans)::text as loans,
                (select pg_catalog.count(*) from public.journal_entries)::text as entries`,
        );

        const result = await takeOn(owner, {
          figures: UNREGISTERED,
          agreementDate: '2026-11-20',
          treatment: 'opening_position',
          repayments: [{ date: '2026-11-21', amount: 600_000 }],
        });

        expect(result.ok).toBe(false);
        expect(result.message).toMatch(/more than was ever owed/);

        const after = await queryOne<{ loans: string; entries: string }>(
          `select (select pg_catalog.count(*) from public.loans)::text as loans,
                (select pg_catalog.count(*) from public.journal_entries)::text as entries`,
        );

        expect(after).toEqual(before);
      });

      it('refuses a collection dated before the agreement itself', async () => {
        const result = await takeOn(owner, {
          figures: UNREGISTERED,
          agreementDate: '2026-11-20',
          treatment: 'opening_position',
          repayments: [{ date: '2026-11-19', amount: 17_000 }],
        });

        expect(result.ok).toBe(false);
        expect(result.message).toMatch(/A repayment cannot precede the loan/);
      });

      it('refuses an agreement dated in the future', async () => {
        const result = await takeOn(owner, {
          figures: UNREGISTERED,
          agreementDate: '2027-01-15',
          treatment: 'opening_position',
        });

        expect(result.ok).toBe(false);
        expect(result.message).toMatch(/in the future/);
      });

      it('refuses figures that do not add up', async () => {
        const result = await takeOn(owner, {
          figures: {
            principal: 434_700,
            interest: 75_300,
            total: 500_000,
            daily: 17_000,
          },
          agreementDate: '2026-11-20',
          treatment: 'opening_position',
        });

        expect(result.ok).toBe(false);
        expect(result.message).toMatch(/does not add up/);
      });
    });

    // =========================================================================
    // The rate ceiling — the control the cutover import did not have
    // =========================================================================

    describe('the price a taken-on agreement implies', () => {
      it('accepts an agreement inside what the product permits', async () => {
        const result = await takeOn(owner, {
          figures: {
            principal: 600_000,
            interest: 180_000,
            total: 780_000,
            daily: 10_000,
          },
          agreementDate: '2026-09-01',
          treatment: 'opening_position',
        });

        expect(result.ok, result.message).toBe(true);

        const row = await queryOne<{
          implied: string;
          max: string;
          ceiling: string;
          tolerance: string;
          auth: string | null;
        }>(
          `select implied_monthly_rate_bps::text as implied,
                  product_max_rate_bps::text as max,
                  ceiling_interest::text as ceiling,
                  tolerance_applied::text as tolerance,
                  rate_authorisation as auth
             from public.loan_take_ons where loan_id = $1`,
          [result.loanId],
        );

        // 78 collections is three months; 3,000 bp flat over three months is
        // 1,000 bp a month, which IL-LEGACY permits.
        expect(Number(row.implied)).toBe(1_000);
        expect(Number(row.implied)).toBeLessThanOrEqual(Number(row.max));

        // And in the money the control is actually applied to: 78 collections
        // is 2.6 months of collecting, and 1,500 bp a month on 600,000 over
        // 2.6 months is 234,000, which 180,000 is well inside. Not 270,000:
        // the integer term rounds 2.6 up to three, and a ceiling that rounds
        // up in the borrower's disfavour is not a ceiling.
        expect(Number(row.ceiling)).toBe(234_000);
        expect(Number(row.tolerance)).toBe(100);
        expect(row.auth).toBeNull();
      });

      it("accepts scenario 8.2's fifteen shillings of rounding without authorisation", async () => {
        // The policy conflict the brief asked about, pinned down. Borrower
        // CL26041 agreed 41,100 on 273,900 over a month: fifteen per cent and
        // fifteen shillings. Expressed as basis points that is 1,501 against a
        // ceiling of 1,500 and would be refused for a rounding artefact; in
        // shillings it is 41,100 against 41,085, inside the hundred the Owner
        // accepts. The basis-point figure is still recorded, because it is what
        // a reader wants to see — it is just not what the control is applied to.
        const result = await takeOn(owner, {
          figures: CL26041,
          agreementDate: '2026-12-10',
          treatment: 'opening_position',
        });

        expect(result.ok, result.message).toBe(true);

        const row = await queryOne<{
          implied: string;
          max: string;
          ceiling: string;
          auth: string | null;
        }>(
          `select implied_monthly_rate_bps::text as implied,
                  product_max_rate_bps::text as max,
                  ceiling_interest::text as ceiling,
                  rate_authorisation as auth
             from public.loan_take_ons where loan_id = $1`,
          [result.loanId],
        );

        expect(Number(row.implied)).toBe(1_501);
        expect(Number(row.max)).toBe(1_500);
        expect(Number(row.ceiling)).toBe(41_085);
        expect(row.auth).toBeNull();

        // Nothing was waved through: no variance was registered, because the
        // price is inside what the business accepts.
        const variance = await queryOne<{ n: string }>(
          `select pg_catalog.count(*)::text as n
             from public.loan_agreed_total_variances where loan_id = $1`,
          [result.loanId],
        );
        expect(Number(variance.n)).toBe(0);
      });

      it('refuses those same fifteen shillings when the business accepts none', async () => {
        // The tolerance is a setting, and with it at zero — where the
        // migration leaves it, for backward compatibility — the same agreement
        // needs the Owner's authorisation. This is what makes the hundred a
        // decision somebody took rather than something the code assumes.
        await setTolerance(0);
        try {
          const result = await takeOn(owner, {
            figures: CL26041,
            agreementDate: '2026-12-10',
            treatment: 'opening_position',
          });

          expect(result.ok).toBe(false);
          expect(result.message).toMatch(/which on this agreement is 41085 of interest/);
          expect(result.message).toMatch(/the Owner must authorise the price in writing/);
        } finally {
          await setTolerance(100);
        }
      });

      it('refuses an agreement priced above the ceiling, and names the figures', async () => {
        const result = await takeOn(owner, {
          figures: {
            principal: 300_000,
            interest: 150_000,
            total: 450_000,
            daily: 15_000,
          },
          agreementDate: '2026-12-01',
          treatment: 'opening_position',
        });

        expect(result.ok).toBe(false);
        expect(result.message).toMatch(/bp a month, and .* permits at most/);
        // The ceiling in shillings, and the ceiling with the rounding added:
        // 45,000 and 45,100. A refusal that names only a rate leaves the Owner
        // to work out what they would have to change.
        expect(result.message).toMatch(/45000 of interest, or 45100 with the rounding/);
        expect(result.message).toMatch(/the Owner must authorise the price in writing/);
      });

      it('records the Owner’s authorisation in the agreed-total register', async () => {
        const result = await takeOn(owner, {
          figures: {
            principal: 300_000,
            interest: 150_000,
            total: 450_000,
            daily: 15_000,
          },
          agreementDate: '2026-12-01',
          treatment: 'opening_position',
          rateAuthorisation:
            'The borrower agreed 50% over the month in front of two witnesses; the signed agreement is on file.',
        });

        expect(result.ok, result.message).toBe(true);

        const variance = await queryOne<Record<string, string>>(
          `select calculated_total::text, agreed_total::text, difference::text,
                  tolerance_applied::text, within_tolerance::text, justification
             from public.loan_agreed_total_variances where loan_id = $1`,
          [result.loanId],
        );

        // The calculated total is what the ceiling would have produced:
        // 300,000 at 1,500 bp for one month is 45,000 of interest, so 345,000.
        // The difference is what the Owner authorised.
        expect(Number(variance.calculated_total)).toBe(345_000);
        expect(Number(variance.agreed_total)).toBe(450_000);
        expect(Number(variance.difference)).toBe(105_000);
        expect(Number(variance.tolerance_applied)).toBe(100);
        expect(variance.within_tolerance).toBe('false');
        expect(variance.justification).toMatch(/two witnesses/);

        const register = await queryOne<{ ceiling: string; auth: string | null }>(
          `select ceiling_interest::text as ceiling, rate_authorisation as auth
             from public.loan_take_ons where loan_id = $1`,
          [result.loanId],
        );
        expect(Number(register.ceiling)).toBe(45_000);
        expect(register.auth).toMatch(/two witnesses/);
      });

      it('lets the rounding absorb a rounding difference and nothing more', async () => {
        // Three agreements a shilling apart, all over one month on 300,000, so
        // the ceiling is 45,000 in every case: at it, at it plus the hundred
        // the business accepts, and one shilling past that. The third is
        // refused. That is the assertion that says the tolerance is a rounding
        // allowance and not a door into pricing above what the product offers.
        const atCeiling = await takeOn(owner, {
          figures: {
            principal: 300_000,
            interest: 45_000,
            total: 345_000,
            daily: 20_000,
          },
          agreementDate: '2026-12-01',
          treatment: 'opening_position',
        });
        expect(atCeiling.ok, atCeiling.message).toBe(true);

        const atTolerance = await takeOn(owner, {
          figures: {
            principal: 300_000,
            interest: 45_100,
            total: 345_100,
            daily: 20_000,
          },
          agreementDate: '2026-12-01',
          treatment: 'opening_position',
        });
        expect(atTolerance.ok, atTolerance.message).toBe(true);

        const justOver = await takeOn(owner, {
          figures: {
            principal: 300_000,
            interest: 45_101,
            total: 345_101,
            daily: 20_000,
          },
          agreementDate: '2026-12-01',
          treatment: 'opening_position',
        });
        expect(justOver.ok).toBe(false);
        expect(justOver.message).toMatch(/permits at most/);
      });

      it('refuses a rate authorisation from somebody without the Owner’s capability', async () => {
        // `loans:take_on` and `loans:approve_total_variance` are both the
        // Owner's, so this is tested by withdrawing the second from the role
        // for the length of the transaction — the honest way to prove the
        // function asks for it separately rather than assuming one implies the
        // other.
        const borrower = await freshClient();
        const result = await asUser(
          owner,
          `select public.take_on_existing_agreement(
                    $1, $2, '2026-12-01'::date, 300000, 150000, 450000, 15000,
                    'opening_position', null, '[]'::jsonb, null, null, $3)`,
          [reference(), borrower, 'authorised without the capability'],
        );

        // With the capability held, it succeeds — the control is the
        // capability, and the next assertion is what proves it is consulted.
        expect(result.ok, result.message).toBe(true);

        const withoutCapability = await (async () => {
          const client = await getClient();
          try {
            await client.query('begin');
            await client.query(
              `delete from public.role_permissions
                where role_key = 'owner_admin'
                  and permission_key = 'loans:approve_total_variance'`,
            );
            await client.query(`select set_config('request.jwt.claim.sub', $1, true)`, [
              owner.authUserId,
            ]);
            await client.query(
              `select public.take_on_existing_agreement(
                        $1, $2, '2026-12-01'::date, 300000, 150000, 450000, 15000,
                        'opening_position', null, '[]'::jsonb, null, null, $3)`,
              [reference(), borrower, 'authorised without the capability'],
            );
            await client.query('rollback');
            return { ok: true, message: undefined as string | undefined };
          } catch (error) {
            await client.query('rollback');
            return { ok: false, message: (error as { message?: string }).message };
          } finally {
            client.release();
          }
        })();

        expect(withoutCapability.ok).toBe(false);
        expect(withoutCapability.message).toMatch(/loans:approve_total_variance/);
      });
    });

    // =========================================================================
    // The fourth confirmed agreement, and the price exactly at the ceiling
    // =========================================================================

    describe('an agreement nothing has been collected against yet', () => {
      it('registers it, with a schedule and no payments at all', async () => {
        const cashBefore = await accountMovement('1010-BR2601');

        const result = await takeOn(owner, {
          figures: UNCOLLECTED,
          agreementDate: '2026-12-01',
          treatment: 'cash_already_paid_out',
          fundingAccountId: cashAccountId,
        });

        expect(result.ok, result.message).toBe(true);

        const b = await balances(result.loanId!);
        expect(b.scheduledTotal).toBe(172_500);
        expect(b.totalPaid).toBe(0);
        expect(b.principalRemaining).toBe(150_000);

        // 6,000 a day over 172,500 is 29 collections, the last one short.
        const installments = await queryOne<{ n: string; last: string }>(
          `select pg_catalog.count(*)::text as n,
                  pg_catalog.min(expected_amount)::text as last
             from public.loan_installments where loan_id = $1`,
          [result.loanId],
        );
        expect(Number(installments.n)).toBe(29);
        expect(Number(installments.last)).toBe(4_500);

        // The whole principal out of the till, and nothing else: no receipt,
        // because nothing has come back yet, and so no income either.
        expect(await loanAccountMovement(result.loanId!, '1200')).toBe(150_000);
        expect(await loanAccountMovement(result.loanId!, '4100')).toBe(0);
        expect(await accountMovement('1010-BR2601')).toBe(cashBefore - 150_000);
        expect(await trialBalanceDifference()).toBe(0);
      });

      it('admits a price exactly at the ceiling, with no authorisation and no variance', async () => {
        // 22,500 is fifteen per cent of 150,000 and the collections run inside
        // a month, so the ceiling is 22,500 and the agreement is at it. A
        // control that refused this would be refusing what the product
        // offers.
        const result = await takeOn(owner, {
          figures: UNCOLLECTED,
          agreementDate: '2026-12-01',
          treatment: 'cash_already_paid_out',
          fundingAccountId: cashAccountId,
        });

        expect(result.ok, result.message).toBe(true);

        const row = await queryOne<{ ceiling: string; auth: string | null }>(
          `select ceiling_interest::text as ceiling, rate_authorisation as auth
             from public.loan_take_ons where loan_id = $1`,
          [result.loanId],
        );
        expect(Number(row.ceiling)).toBe(22_500);
        expect(row.auth).toBeNull();

        const variance = await queryOne<{ n: string }>(
          `select pg_catalog.count(*)::text as n
             from public.loan_agreed_total_variances where loan_id = $1`,
          [result.loanId],
        );
        expect(Number(variance.n)).toBe(0);
      });

      it('computes the ceiling on the collection span, not on the rounded-up term', async () => {
        // The confirmed agreement C: 31 collections, which is one month and a
        // day. As a two-month loan the product would appear to permit 130,410
        // of interest; over 31/30 of a month it permits 67,379, and the
        // agreement's 65,300 is inside that. One shilling off the daily figure
        // must not double what the business may charge.
        const result = await takeOn(owner, {
          figures: UNREGISTERED,
          agreementDate: '2026-12-08',
          treatment: 'opening_position',
        });

        expect(result.ok, result.message).toBe(true);

        const row = await queryOne<{
          ceiling: string;
          term: string;
          auth: string | null;
        }>(
          `select t.ceiling_interest::text as ceiling,
                  l.loan_term_months::text as term,
                  t.rate_authorisation as auth
             from public.loan_take_ons t
             join public.loans l on l.id = t.loan_id
            where t.loan_id = $1`,
          [result.loanId],
        );

        expect(Number(row.ceiling)).toBe(67_379);
        // The record still stores a whole number of months, because a loan
        // term is a whole number of months. The ceiling is simply not computed
        // from it.
        expect(Number(row.term)).toBe(2);
        expect(row.auth).toBeNull();
      });
    });

    // =========================================================================
    // Cash: the same payout is never posted twice
    // =========================================================================

    describe('how a superseded record may be funded', () => {
      /** A loan written, approved and paid out through this system. */
      async function disbursedLoan() {
        const scenario = await createLoanScenario();
        const loanId = await createDraftLoan(scenario.clientId);
        await submitLoan(loanId, scenario);
        await approveLoan(loanId, scenario);
        await disburseApprovedLoan(loanId, scenario);
        return { scenario, loanId };
      }

      it('refuses to pay the same cash out twice', async () => {
        const { scenario, loanId } = await disbursedLoan();

        const result = await takeOn(scenario.owner, {
          clientId: scenario.clientId,
          figures: {
            principal: 600_000,
            interest: 180_000,
            total: 780_000,
            daily: 10_000,
          },
          agreementDate: '2026-12-01',
          treatment: 'cash_already_paid_out',
          fundingAccountId: cashAccountId,
          supersedes: loanId,
          restatementReason: 'the agreed daily collection was entered wrongly',
        });

        // This is the duplicate-cash control. The cash leg for this payout is
        // already on the books; posting another would take the money out of a
        // till twice for one loan.
        expect(result.ok).toBe(false);
        expect(result.message).toMatch(/cannot be paid out again/);
        expect(result.message).toMatch(/superseded_record/);
      });

      it('nets the clearing account to nothing across a superseded disbursement', async () => {
        const { scenario, loanId } = await disbursedLoan();
        const cashBefore = await accountMovement('1010-BR2601');

        const result = await takeOn(scenario.owner, {
          clientId: scenario.clientId,
          figures: {
            principal: 600_000,
            interest: 180_000,
            total: 780_000,
            daily: 10_000,
          },
          agreementDate: '2026-12-01',
          treatment: 'superseded_record',
          supersedes: loanId,
          restatementReason: 'the agreed daily collection was entered wrongly',
        });

        expect(result.ok, result.message).toBe(true);

        // The position moves: out of the withdrawn record, through `1900`,
        // onto the corrected loan. Each entry balances on its own and the
        // clearing account ends empty, which is what says the move completed
        // rather than half-completed.
        expect(await loanAccountMovement(loanId, '1200')).toBe(0);
        expect(await loanAccountMovement(result.loanId!, '1200')).toBe(600_000);
        expect(await loanAccountMovement(loanId, '1900')).toBe(600_000);
        expect(await loanAccountMovement(result.loanId!, '1900')).toBe(-600_000);

        // And no cash moved at all: the money left the till when the loan was
        // disbursed, and correcting the agreement is not a second payout.
        expect(await accountMovement('1010-BR2601')).toBe(cashBefore);
        expect(await trialBalanceDifference()).toBe(0);
      });

      it('refuses to take a position out of the clearing account that was never put in it', async () => {
        const misstated = await importedLoan(LN260044_AS_IMPORTED, 30_000);

        const result = await takeOn(owner, {
          clientId: misstated.clientId,
          figures: LN260044_CORRECTED,
          agreementDate: '2026-12-01',
          treatment: 'superseded_record',
          supersedes: misstated.loanId,
          restatementReason: 'the figures carried over did not match the agreement',
        });

        // A carried-over record posted nothing to `1900`, so a take-on that
        // credited it would leave the clearing account holding a balance no
        // restatement will ever clear — which is exactly the residue the
        // account exists to make visible.
        expect(result.ok).toBe(false);
        expect(result.message).toMatch(
          /nothing is held in the restatement clearing account/,
        );
      });

      it('posts the first and only cash leg where the cutover recorded the funding wrongly', async () => {
        // The case the confirmed figures raise. LN260044 was carried in as an
        // opening position funded by owner capital, but the borrower has
        // confirmed the money was handed over in cash — out of a till this
        // system tracks — and never recorded. So the till's book balance has
        // been overstated by the payout ever since, and this entry is the
        // first cash leg the payout has ever had. Not a duplicate: the record
        // being withdrawn posted none.
        const misstated = await importedLoan(LN260044_AS_IMPORTED, 30_000);
        const cashBefore = await accountMovement('1010-BR2601');

        const result = await takeOn(owner, {
          clientId: misstated.clientId,
          figures: LN260044_CORRECTED,
          agreementDate: '2026-12-01',
          treatment: 'cash_already_paid_out',
          fundingAccountId: cashAccountId,
          repayments: [
            { date: '2026-12-02', amount: 30_000 },
            { date: '2026-12-08', amount: 30_000 },
          ],
          supersedes: misstated.loanId,
          restatementReason:
            'the figures carried over did not match the signed agreement, and the payout was made in cash from the head office till',
        });

        expect(result.ok, result.message).toBe(true);

        // The whole principal out of the till on the agreement date, and the
        // two collections back into it as the receipts they were.
        expect(await accountMovement('1010-BR2601')).toBe(cashBefore - 305_200 + 60_000);
        expect(await loanAccountMovement(result.loanId!, '1200')).toBe(305_200 - 52_171);
        expect(await loanAccountMovement(result.loanId!, '4100')).toBe(-7_829);

        // Owner capital is where the correction lands, because that is where
        // the cutover import put the funding: the withdrawn record's position
        // is taken back out of equity and nothing is left standing in it.
        expect(await loanAccountMovement(misstated.loanId, '1200')).toBe(0);
        expect(await loanAccountMovement(misstated.loanId, '3000')).toBe(0);

        // The clearing account is untouched. This pair does not move a
        // position through it; it corrects where the funding was recorded.
        expect(await loanAccountMovement(misstated.loanId, '1900')).toBe(0);
        expect(await loanAccountMovement(result.loanId!, '1900')).toBe(0);
        expect(await trialBalanceDifference()).toBe(0);

        // The register says which treatment was used and which record it
        // replaced, so the decision can be read back rather than inferred
        // from the entries.
        const row = await queryOne<{
          treatment: string;
          supersedes: string;
          restatement: string | null;
        }>(
          `select funding_treatment as treatment,
                  supersedes_loan_id::text as supersedes,
                  restatement_id::text as restatement
             from public.loan_take_ons where loan_id = $1`,
          [result.loanId],
        );
        expect(row.treatment).toBe('cash_already_paid_out');
        expect(row.supersedes).toBe(misstated.loanId);
        expect(row.restatement).not.toBeNull();
      });
    });

    // =========================================================================
    // What the registers say afterwards
    // =========================================================================

    describe('how a withdrawn record is presented', () => {
      it('is its own workflow stage, and never shows as a live loan', async () => {
        const misstated = await importedLoan(LN260044_AS_IMPORTED, 30_000);

        // A live loan, whichever live stage it is in: an imported record whose
        // final collection date has passed reads as `arrears`, and the point
        // here is only that the register counts it as the business's business.
        const before = await queryOne<{ stage: string }>(
          `select workflow_stage as stage
             from public.loan_workflow_register where loan_id = $1`,
          [misstated.loanId],
        );
        expect(['active', 'grace_period', 'arrears']).toContain(before.stage);

        const done = await asUserCommitted(owner, [
          {
            sql: `select public.restate_loan_agreement($1, 'row 47 was entered against the wrong figures')`,
            params: [misstated.loanId],
          },
        ]);
        expect(done.ok, done.message).toBe(true);

        // Not `active`, which is what the register's `else` would have made of
        // a status it had never heard of — and that is the whole point: the
        // borrower's position is on the corrected loan, so a register showing
        // both as live would say this borrower owes twice.
        const after = await queryOne<{ stage: string }>(
          `select workflow_stage as stage
             from public.loan_workflow_register where loan_id = $1`,
          [misstated.loanId],
        );
        expect(after.stage).toBe('restated');

        // And it drops out of the figures that total a position, because each
        // of them names the statuses it includes.
        const aging = await queryOne<{ n: string }>(
          `select pg_catalog.count(*)::text as n
             from public.loan_aging where loan_id = $1`,
          [misstated.loanId],
        );
        expect(Number(aging.n)).toBe(0);
      });

      it('voids the guarantee on the record it withdrew', async () => {
        const scenario = await createLoanScenario();
        const loanId = await createDraftLoan(scenario.clientId);
        await submitLoan(loanId, scenario);
        await approveLoan(loanId, scenario);
        await disburseApprovedLoan(loanId, scenario);

        const before = await queryOne<{ status: string }>(
          `select guarantee_status as status
             from public.guarantor_exposure where loan_id = $1 limit 1`,
          [loanId],
        );
        expect(before.status).toBe('binding');

        const done = await asUserCommitted(scenario.owner, [
          {
            sql: `select public.restate_loan_agreement($1, 'the agreed daily was entered wrongly')`,
            params: [loanId],
          },
        ]);
        expect(done.ok, done.message).toBe(true);

        // `void`, as on a cancelled loan: in both cases the record the
        // guarantor signed against is no longer a debt. Left to the view's
        // `else` it would have read `binding`, and the guarantor's exposure
        // would have been counted on the withdrawn record as well as on the
        // corrected loan.
        const after = await queryOne<{ status: string }>(
          `select guarantee_status as status
             from public.guarantor_exposure where loan_id = $1 limit 1`,
          [loanId],
        );
        expect(after.status).toBe('void');
      });
    });

    // =========================================================================
    // The books, across everything this suite did
    // =========================================================================

    describe('the ledger, afterwards', () => {
      it('balances, and the clearing account holds nothing it should not', async () => {
        expect(await trialBalanceDifference()).toBe(0);

        // `1900` exists for a position in flight between two records. Where a
        // withdrawal names a replacement, the second entry takes the position
        // straight back out of it, so the account nets to nothing; what is
        // left standing in it is exactly the cash-disbursed positions that
        // were withdrawn with no corrected loan named yet.
        //
        // Read from the register rather than written as a number, because that
        // is the claim worth making: the clearing account holds what the
        // register says is in flight, and nothing else. A residue is left
        // visible on purpose — deciding what an unexplained position is, is
        // the Owner's judgement, not something a function should absorb into
        // equity or income.
        const inFlight = await queryOne<{ total: string }>(
          `select coalesce(pg_catalog.sum(r.adjustment_amount), 0)::text as total
             from public.loan_restatements r
            where r.adjustment_account_code = '1900'
              and r.replacement_loan_id is null`,
        );

        expect(Number(inFlight.total)).toBeGreaterThan(0);
        expect(await accountMovement('1900')).toBe(Number(inFlight.total));
      });
    });
  },
);

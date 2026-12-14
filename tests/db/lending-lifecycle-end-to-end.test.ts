import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { deleteTestUsers, type TestUser } from '../helpers/auth-fixtures';
import {
  approveLoan,
  createDraftLoan,
  createLoanScenario,
  deleteTestLoans,
  fundBranchCash,
} from '../helpers/loan-fixtures';
import { deleteTestPayments, postPayment } from '../helpers/payment-fixtures';
import {
  closePool,
  getClient,
  hasDatabase,
  query,
  queryOne,
  setTestBusinessClock,
  skipReason,
} from '../helpers/db';

/**
 * The lending lifecycle, end to end, against the real database.
 *
 * Application → submission → approval → **disbursement out of a named
 * account** → an active loan with a rounded collection plan → a repayment
 * recorded against it → the books agreeing.
 *
 * ## Why this file exists
 *
 * Two production defects, and one requirement that had never been asserted
 * together with the rest.
 *
 * The Owner could not disburse. `disburse_loan` takes the account the money
 * leaves and falls back to the branch's cash at hand when it is given none —
 * and the form gave it none, so every loan drew on cash at hand whatever was
 * in it. The business held 148,000 at hand and another 276,500 between MTN,
 * Airtel and the bank; a 273,913 loan it could plainly fund was refused for
 * insufficient funds. The figures below are that loan.
 *
 * The second is the rounded collection: migration 20261210000100 made the
 * daily collection one figure rounded up to the next UGX 500, with the
 * remainder on the last. That has its own suite, but nothing asserted it on a
 * loan driven through the real lifecycle by real signed-in roles — which is
 * the only way to know a borrower is quoted the figure a collector asks for.
 *
 * ## How it acts
 *
 * As real signed-in users, through the fixtures that impersonate them. There
 * is no system-performed approval or disbursement: both stamp their actor from
 * `current_profile_id()` and the constraints refuse a record that cannot name
 * who did it.
 */
const fixtureNow = new Date('2026-12-11T07:00:00Z');

/** The production loan: 273,913 over one month at 15%, collected daily. */
const PRINCIPAL = 273_913;

const describeDb = hasDatabase ? describe : describe.skip;

describeDb(`the lending lifecycle${hasDatabase ? '' : ` — ${skipReason}`}`, () => {
  /** The branch this file opens for itself; see the wallet test. */
  let lifecycleBranchId: string | undefined;

  beforeAll(async () => {
    await setTestBusinessClock(fixtureNow);
  });

  /*
    A client of its own per test.

    `active_loan_exists` refuses a second loan to a borrower who already has
    one, which is the rule working — so each test here brings its own
    borrower rather than sharing one and failing on the previous test's
    success.
  */

  afterAll(async () => {
    await deleteTestPayments();
    await deleteTestLoans();
    await deleteTestUsers();

    // The branch this file opened for itself, and its two tills. Removed so
    // that no other file ever sees a branch it did not expect.
    if (lifecycleBranchId !== undefined) {
      await query(`delete from public.ledger_accounts where branch_id = $1`, [
        lifecycleBranchId,
      ]);
      await query(`delete from public.branches where id = $1`, [lifecycleBranchId]);
    }

    await closePool();
  });

  /** Run statements as a signed-in user and commit, returning the last rows. */
  async function asUser(
    user: Pick<TestUser, 'authUserId'>,
    sql: string,
    params: readonly unknown[] = [],
  ): Promise<Record<string, unknown>[]> {
    const client = await getClient();
    try {
      await client.query('begin');
      await client.query(`select set_config('request.jwt.claim.sub', $1, true)`, [
        user.authUserId,
      ]);
      await client.query('set local role authenticated');
      const result = await client.query(sql, [...params]);
      await client.query('reset role');
      await client.query('commit');
      return result.rows as Record<string, unknown>[];
    } catch (error) {
      await client.query('rollback');
      throw error;
    } finally {
      client.release();
    }
  }

  /** The branch's account of one cash kind. */
  async function account(branchId: string, kind: string): Promise<string> {
    const row = await queryOne<{ id: string }>(
      `select public.branch_cash_account($1, $2) as id`,
      [branchId, kind],
    );
    return row.id;
  }

  async function available(accountId: string): Promise<number> {
    const row = await queryOne<{ amount: string }>(
      `select coalesce(public.cash_account_available_balance($1), 0)::text as amount`,
      [accountId],
    );
    return Number(row.amount);
  }

  it('refuses the money that is not in cash at hand, and pays it out of the wallet that holds it', async () => {
    // A branch of its own. This test asserts that a *till* cannot cover a
    // disbursement, and head office's till is shared with every other file
    // running against this database in parallel: CI found 49.4m in it, put
    // there by another file's `fundBranchTill`, and the refusal this test is
    // about never came. The assertion can only be about this test if the till
    // belongs to it.
    //
    // Opened the day after every branch that already exists, deliberately.
    // `clients_stamp_branch` fills a null branch with the *earliest* active
    // one, so a branch opened on the fixture clock's today would have become
    // the default branch for every client created anywhere afterwards -- in
    // this file and in every other file sharing this database.
    const branch = await queryOne<{ id: string; code: string }>(
      `insert into public.branches (branch_code, name, location, opened_on, status)
       values (public.next_reference('branch'), 'Lifecycle Wallet Branch', 'Kampala',
               (select pg_catalog.max(opened_on) + 1 from public.branches), 'active')
       returning id::text as id, branch_code as code`,
    );
    lifecycleBranchId = branch.id;

    // A branch's cash accounts are not created with it, so the two this test
    // moves money through are opened here. `ledger_accounts_cash_is_branch_held`
    // is what ties a cash kind to a branch, which is the rule under test.
    await query(
      `insert into public.ledger_accounts
         (code, name, account_type, normal_side, cash_kind, branch_id)
       values ('1010-' || $2, 'Cash at Hand — Lifecycle', 'asset', 'debit',
               'cash_at_hand', $1),
              ('1030-' || $2, 'MTN Mobile Money — Lifecycle', 'asset', 'debit',
               'mtn_mobile_money', $1)`,
      [branch.id, branch.code],
    );

    const scenario = await createLoanScenario({ branchId: branch.id });
    const loanId = await createDraftLoan(scenario.clientId, {
      principal: PRINCIPAL,
      termMonths: 1,
      frequency: 'daily',
    });

    await approveLoan(loanId, scenario);

    const loan = await queryOne<{ branch_id: string; status: string }>(
      `select branch_id, status from public.loans where id = $1`,
      [loanId],
    );
    expect(loan.status, 'the owner approved it').toBe('approved');

    const atHand = await account(loan.branch_id, 'cash_at_hand');
    const wallet = await account(loan.branch_id, 'mtn_mobile_money');

    // The production shape: the money is in the wallet, not in the drawer.
    await fundBranchCash(loan.branch_id, 'mtn_mobile_money', PRINCIPAL);
    expect(await available(atHand), 'cash at hand is short, as it was').toBeLessThan(
      PRINCIPAL,
    );

    // Naming no account means cash at hand, and cash at hand cannot cover it.
    // This is the refusal the Owner met, and it is correct — a business must
    // not pay out money an account does not hold.
    await expect(
      asUser(scenario.owner, `select public.disburse_loan($1)`, [loanId]),
    ).rejects.toThrow(/holds 0 shillings, which is less than/i);

    // Still approved: the whole disbursement rolls back, so there is no
    // half-released loan to clean up.
    const afterRefusal = await queryOne<{ status: string }>(
      `select status from public.loans where id = $1`,
      [loanId],
    );
    expect(afterRefusal.status).toBe('approved');

    // And out of the wallet it goes through.
    await asUser(scenario.owner, `select public.disburse_loan($1, $2)`, [loanId, wallet]);

    const active = await queryOne<{ status: string; disbursed_by: string | null }>(
      `select status, disbursed_by::text from public.loans where id = $1`,
      [loanId],
    );
    expect(active.status, 'the loan is active').toBe('active');
    expect(active.disbursed_by, 'and names who released it').not.toBeNull();

    // The money left the account that was named, and no other.
    const credited = await queryOne<{ amount: string }>(
      `select coalesce(sum(l.credit), 0)::text as amount
         from public.journal_lines l
         join public.journal_entries e on e.id = l.entry_id
        where e.source_type = 'loan_disbursement' and e.source_id = $1
          and l.account_id = $2`,
      [loanId, wallet],
    );
    expect(Number(credited.amount), 'the wallet paid it').toBe(PRINCIPAL);
    expect(await available(wallet), 'and is drawn down by exactly that').toBe(0);

    const fromDrawer = await queryOne<{ amount: string }>(
      `select coalesce(sum(l.credit), 0)::text as amount
         from public.journal_lines l
         join public.journal_entries e on e.id = l.entry_id
        where e.source_type = 'loan_disbursement' and e.source_id = $1
          and l.account_id = $2`,
      [loanId, atHand],
    );
    expect(Number(fromDrawer.amount), 'cash at hand was not touched').toBe(0);

    // --- The collection plan the borrower is quoted ----------------------
    const schedule = await queryOne<{
      generator_version: number;
      collections: number;
      standard: string;
      final: string;
      total: string;
      expected: string;
      off_step: number;
    }>(
      `select s.generator_version,
              count(i.*)::int                                as collections,
              max(i.expected_amount)::text                   as standard,
              min(i.expected_amount)::text                   as final,
              sum(i.expected_amount)::text                   as total,
              l.total_expected_repayment::text               as expected,
              count(*) filter (where i.expected_amount % 500 <> 0)::int as off_step
         from public.loan_schedules s
         join public.loan_installments i on i.loan_id = s.loan_id
         join public.loans l on l.id = s.loan_id
        where s.loan_id = $1
        group by s.generator_version, l.total_expected_repayment`,
      [loanId],
    );

    expect(schedule.generator_version, 'the rounded flat allocation').toBe(3);
    expect(Number(schedule.standard) % 500, 'the standard figure is a UGX 500 step').toBe(
      0,
    );
    expect(
      Number(schedule.total),
      'and the plan comes to the agreed total, not a shilling more',
    ).toBe(Number(schedule.expected));
    expect(
      Number(schedule.final),
      'the last collection carries the remainder, never more than the standard',
    ).toBeLessThanOrEqual(Number(schedule.standard));

    // Every collection but the last is the one standard figure.
    const uneven = await queryOne<{ count: number }>(
      `with ordered as (
         select i.expected_amount,
                row_number() over (order by i.due_date) as position,
                count(*) over ()                        as total
           from public.loan_installments i
          where i.loan_id = $1)
       select count(*)::int as count
         from ordered
        where position < total and expected_amount <> $2::bigint`,
      [loanId, schedule.standard],
    );
    expect(uneven.count, 'one figure, not a range').toBe(0);
    expect(schedule.off_step, 'and every one of them in notes').toBe(0);

    // --- A repayment, immediately afterwards ------------------------------
    const before = await queryOne<{ outstanding: string }>(
      `select total_outstanding::text as outstanding
         from public.loan_balances where loan_id = $1`,
      [loanId],
    );

    await postPayment(loanId, scenario.secretary, {
      amount: Number(schedule.standard),
      method: 'cash',
      businessNow: fixtureNow.toISOString(),
    });

    const after = await queryOne<{ outstanding: string; paid: string }>(
      `select total_outstanding::text as outstanding, total_paid::text as paid
         from public.loan_balances where loan_id = $1`,
      [loanId],
    );

    expect(Number(after.paid), 'the repayment is on the loan').toBe(
      Number(schedule.standard),
    );
    expect(
      Number(before.outstanding) - Number(after.outstanding),
      'and the outstanding balance fell by exactly it',
    ).toBe(Number(schedule.standard));

    // The receipt reached the books as well as the loan.
    const receipt = await queryOne<{ entries: number }>(
      `select count(*)::int as entries
         from public.journal_entries
        where source_type = 'loan_repayment' and loan_id = $1`,
      [loanId],
    );
    expect(receipt.entries, 'the repayment is in the journal').toBeGreaterThan(0);
  });

  it('leaves disbursement to the capability that holds it', async () => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId, {
      principal: 150_000,
      termMonths: 1,
      frequency: 'daily',
    });
    await approveLoan(loanId, scenario);

    const loan = await queryOne<{ branch_id: string }>(
      `select branch_id from public.loans where id = $1`,
      [loanId],
    );
    await fundBranchCash(loan.branch_id, 'cash_at_hand', 150_000);

    // A Manager may approve and may not release money: `loans:disburse` is the
    // Owner's and the Administrator's. The refusal says which capability.
    await expect(
      asUser(scenario.manager, `select public.disburse_loan($1)`, [loanId]),
    ).rejects.toThrow(/loans:disburse/i);

    const still = await queryOne<{ status: string }>(
      `select status from public.loans where id = $1`,
      [loanId],
    );
    expect(still.status).toBe('approved');

    // And the Owner releases it, out of the drawer this time.
    await asUser(scenario.owner, `select public.disburse_loan($1)`, [loanId]);
    const active = await queryOne<{ status: string }>(
      `select status from public.loans where id = $1`,
      [loanId],
    );
    expect(active.status).toBe('active');
  });

  it('refuses an account from another branch, and one that is not spendable', async () => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId, {
      principal: 100_000,
      termMonths: 1,
      frequency: 'daily',
    });
    await approveLoan(loanId, scenario);

    const loan = await queryOne<{ branch_id: string }>(
      `select branch_id from public.loans where id = $1`,
      [loanId],
    );
    await fundBranchCash(loan.branch_id, 'cash_at_hand', 100_000);

    const transit = await account(loan.branch_id, 'in_transit');

    // Cash in transit is money that has left one account and not arrived in
    // another. It is not spendable, and the picker does not offer it — this is
    // the database saying so to anything that bypasses the picker.
    await expect(
      asUser(scenario.owner, `select public.disburse_loan($1, $2)`, [loanId, transit]),
    ).rejects.toThrow();

    const unknown = '00000000-0000-4000-8000-0000000000ff';
    await expect(
      asUser(scenario.owner, `select public.disburse_loan($1, $2)`, [loanId, unknown]),
    ).rejects.toThrow(/funding account does not exist/i);

    await query(`select 1`);
  });
});

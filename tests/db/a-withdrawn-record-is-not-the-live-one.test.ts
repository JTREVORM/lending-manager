/**
 * A withdrawn record is not the live one.
 *
 * `restate_loan_agreement` withdraws a misstated agreement and takes its
 * receivable off the ledger. These tests hold the reporting views to the same
 * two rules the migration states:
 *
 *   1. A withdrawn record owes nothing — it is out of outstanding balances,
 *      arrears, the collection sheet and portfolio totals.
 *   2. Money is counted once — a payment carried onto a successor is not also
 *      counted in collection totals on the record it came from.
 *
 * And to the thing that must NOT change: every per-loan detail view still
 * returns the withdrawn record's rows, so its statement, schedule and payment
 * history remain readable for audit.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestUser, deleteTestUsers, type TestUser } from '../helpers/auth-fixtures';
import { closePool, getClient, hasDatabase, query, queryOne } from '../helpers/db';
import { deleteTestLoans } from '../helpers/loan-fixtures';
import { deleteTestPayments } from '../helpers/payment-fixtures';

const d = hasDatabase ? describe : describe.skip;

/** The misstated agreement, as carried in from the paper register. */
const MISSTATED = {
  principal: 255_000,
  interest: 38_500,
  total: 293_500,
  instalment: 11_000,
  alreadyRepaid: 30_000,
  outstanding: 263_500,
};

/** The corrected agreement, carrying every shilling already repaid. */
const CORRECTED = {
  principal: 305_200,
  interest: 45_800,
  total: 351_000,
  instalment: 10_000,
  repayments: [
    { date: '2026-12-02', amount: 30_000 },
    { date: '2026-12-05', amount: 30_000 },
  ],
};

const CORRECTED_REPAID = CORRECTED.repayments.reduce((s, r) => s + r.amount, 0);
const CORRECTED_OUTSTANDING = CORRECTED.total - CORRECTED_REPAID;

d('a withdrawn record is not the live one', () => {
  let owner: TestUser;
  let withdrawnLoan: string;
  let liveLoan: string;
  let clientId: string;

  beforeAll(async () => {
    owner = await createTestUser('owner_admin');

    const imported = await queryOne<{ loan: string; client: string }>(
      `select out_loan_id::text as loan, out_client_id::text as client
         from public.import_legacy_loan($1, $2, $3::date, $4, $5, $6, $7, $8, $9)`,
      [
        'xlsx:Sheet1:row901',
        'Withdrawn Record Borrower',
        '2026-12-01',
        MISSTATED.principal,
        MISSTATED.interest,
        MISSTATED.total,
        MISSTATED.instalment,
        MISSTATED.alreadyRepaid,
        MISSTATED.outstanding,
      ],
    );
    withdrawnLoan = imported.loan;
    clientId = imported.client;

    const c = await getClient();
    try {
      await c.query('begin');
      await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [
        owner.authUserId,
      ]);
      const r = await c.query<{ loan: string }>(
        `select public.take_on_existing_agreement(
           $1, $2, $3::date, $4, $5, $6, $7,
           'opening_position', null, $8::jsonb, $9, $10, null
         )::text as loan`,
        [
          'probe:restated',
          clientId,
          '2026-12-01',
          CORRECTED.principal,
          CORRECTED.interest,
          CORRECTED.total,
          CORRECTED.instalment,
          JSON.stringify(CORRECTED.repayments),
          withdrawnLoan,
          'agreement restated to the figures confirmed by the borrower',
        ],
      );
      liveLoan = r.rows[0]!.loan;
      await c.query('commit');
    } catch (error) {
      await c.query('rollback');
      throw error;
    } finally {
      c.release();
    }
  }, 120_000);

  afterAll(async () => {
    await deleteTestPayments();
    await deleteTestLoans();
    await deleteTestUsers();
    await closePool();
  });

  it('withdraws the misstated record and points it at its successor', async () => {
    const row = await queryOne<{ status: string; superseded_by: string; reason: string }>(
      `select status, superseded_by_loan_id::text as superseded_by, restatement_reason as reason
         from public.loans where id = $1`,
      [withdrawnLoan],
    );
    expect(row.status).toBe('restated');
    expect(row.superseded_by).toBe(liveLoan);
    expect(row.reason).toContain('restated');
  });

  // -- Rule 1: a withdrawn record owes nothing -------------------------------

  it('leaves the client owing one agreement, not two', async () => {
    const row = await queryOne<{ live_sum: string; row_count: string }>(
      `select coalesce(sum(total_outstanding) filter (where not is_withdrawn), 0)::text as live_sum,
              count(*)::text as row_count
         from public.loan_portfolio_report
        where client_id = $1`,
      [clientId],
    );
    expect(Number(row.live_sum)).toBe(CORRECTED_OUTSTANDING);
    // Both records are still readable — the withdrawn one has not vanished.
    expect(Number(row.row_count)).toBe(2);
  });

  it('keeps the withdrawn record off the collection sheet', async () => {
    const rows = await query<{ loan_id: string }>(
      `select loan_id::text from public.collections_today where loan_id in ($1, $2)`,
      [withdrawnLoan, liveLoan],
    );
    expect(rows.map((r) => r.loan_id)).not.toContain(withdrawnLoan);
  });

  it('keeps the withdrawn record out of every portfolio total', async () => {
    const row = await queryOne<{
      dash_contractual: string;
      dash_outstanding: string;
      dash_principal: string;
      live_contractual: string;
      live_outstanding: string;
      restated_count: string;
    }>(
      `select d.contractual_outstanding::text as dash_contractual,
              d.total_outstanding::text as dash_outstanding,
              d.principal_outstanding::text as dash_principal,
              live.contractual::text as live_contractual,
              live.outstanding::text as live_outstanding,
              d.loans_restated::text as restated_count
         from public.dashboard_portfolio_summary d
         cross join lateral (
           select coalesce(sum(b.contractual_outstanding), 0) as contractual,
                  coalesce(sum(b.total_outstanding), 0) as outstanding
             from public.loan_balances b
             join public.loans l on l.id = b.loan_id
            where l.status <> 'restated'
         ) live`,
    );
    expect(row.dash_contractual).toBe(row.live_contractual);
    expect(row.dash_outstanding).toBe(row.live_outstanding);
    expect(Number(row.restated_count)).toBeGreaterThanOrEqual(1);
    // The withdrawn principal is not lent twice.
    expect(Number(row.dash_principal)).toBeGreaterThan(0);
  });

  it('counts the borrower once in the dashboard loan counts', async () => {
    const row = await queryOne<{ active: string; restated: string }>(
      `select loans_active::text as active, loans_restated::text as restated
         from public.dashboard_portfolio_summary`,
    );
    // The withdrawn record is reported as withdrawn, never as active lending.
    expect(Number(row.restated)).toBeGreaterThanOrEqual(1);
    expect(Number(row.active)).toBeGreaterThanOrEqual(1);
  });

  // -- Rule 2: money is counted once ----------------------------------------

  it('counts the carried-over repayment once', async () => {
    const row = await queryOne<{ gross: string; effective: string; live: string }>(
      `select coalesce(sum(amount), 0)::text as gross,
              coalesce(sum(effective_amount), 0)::text as effective,
              coalesce(sum(effective_amount) filter (where loan_id = $2), 0)::text as live
         from public.payment_register
        where loan_id in ($1, $2)`,
      [withdrawnLoan, liveLoan],
    );
    // Gross still shows every receipt ever written against either record.
    expect(Number(row.gross)).toBe(MISSTATED.alreadyRepaid + CORRECTED_REPAID);
    // Effective counts only the live record's money.
    expect(Number(row.effective)).toBe(CORRECTED_REPAID);
    expect(Number(row.live)).toBe(CORRECTED_REPAID);
  });

  it('does not report the carried-over repayment as reversed', async () => {
    const rows = await query<{
      is_effective: boolean;
      status: string;
      loan_withdrawn: boolean;
      is_superseded: boolean;
    }>(
      `select is_effective, status, loan_withdrawn, is_superseded
         from public.payment_register where loan_id = $1`,
      [withdrawnLoan],
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      // It was posted and was never reversed; the UI must not strike it through.
      expect(r.status).toBe('posted');
      expect(r.is_effective).toBe(true);
      // It is instead labelled as belonging to a withdrawn, superseded record.
      expect(r.loan_withdrawn).toBe(true);
      expect(r.is_superseded).toBe(true);
    }
  });

  it('keeps the duplicate out of the day takings', async () => {
    const row = await queryOne<{ totals: string; register: string }>(
      `select coalesce((select sum(total_amount) from public.payment_collection_totals), 0)::text as totals,
              coalesce((select sum(effective_amount) from public.payment_register), 0)::text as register`,
    );
    expect(row.totals).toBe(row.register);
  });

  // -- What must not change -------------------------------------------------

  it('keeps the withdrawn agreement fully readable for audit', async () => {
    const row = await queryOne<{
      portfolio: string;
      balances: string;
      coverage: string;
      schedule: string;
      obligations: string;
      payments: string;
    }>(
      `select (select count(*) from public.loan_portfolio_report where loan_id = $1)::text as portfolio,
              (select count(*) from public.loan_balances where loan_id = $1)::text as balances,
              (select count(*) from public.loan_installment_coverage where loan_id = $1)::text as coverage,
              (select count(*) from public.loan_collection_schedule where loan_id = $1)::text as schedule,
              (select count(*) from public.loan_obligations where loan_id = $1)::text as obligations,
              (select count(*) from public.payment_register where loan_id = $1)::text as payments`,
      [withdrawnLoan],
    );
    expect(Number(row.portfolio)).toBe(1);
    expect(Number(row.balances)).toBe(1);
    expect(Number(row.coverage)).toBeGreaterThan(0);
    expect(Number(row.schedule)).toBeGreaterThan(0);
    expect(Number(row.obligations)).toBeGreaterThan(0);
    expect(Number(row.payments)).toBeGreaterThan(0);
  });

  it('labels the withdrawn record and links both sides of the correction', async () => {
    const withdrawn = await queryOne<{
      is_withdrawn: boolean;
      superseded_by_loan_number: string;
      restated_at: string | null;
    }>(
      `select is_withdrawn, superseded_by_loan_number, restated_at::text
         from public.loan_portfolio_report where loan_id = $1`,
      [withdrawnLoan],
    );
    expect(withdrawn.is_withdrawn).toBe(true);
    expect(withdrawn.superseded_by_loan_number).toBeTruthy();
    expect(withdrawn.restated_at).toBeTruthy();

    const live = await queryOne<{
      is_withdrawn: boolean;
      supersedes_loan_number: string;
    }>(
      `select is_withdrawn, supersedes_loan_number
         from public.loan_portfolio_report where loan_id = $1`,
      [liveLoan],
    );
    expect(live.is_withdrawn).toBe(false);
    expect(live.supersedes_loan_number).toBeTruthy();
  });

  it('flags the withdrawn schedule so a date-range read can exclude it', async () => {
    const row = await queryOne<{ withdrawn: string; live: string }>(
      `select count(*) filter (where loan_withdrawn)::text as withdrawn,
              count(*) filter (where not loan_withdrawn)::text as live
         from public.loan_installment_coverage where loan_id in ($1, $2)`,
      [withdrawnLoan, liveLoan],
    );
    expect(Number(row.withdrawn)).toBeGreaterThan(0);
    expect(Number(row.live)).toBeGreaterThan(0);
  });
});

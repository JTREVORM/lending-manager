import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { deleteTestUsers } from '../helpers/auth-fixtures';
import {
  createDraftLoan,
  createLoanScenario,
  deleteTestLoans,
  disburseLoan,
} from '../helpers/loan-fixtures';
import { deleteTestPayments, postPayment } from '../helpers/payment-fixtures';
import {
  closePool,
  expectError,
  hasDatabase,
  query,
  queryOne,
  setTestBusinessClock,
} from '../helpers/db';

/**
 * The business day decides what "today" and "the future" mean.
 *
 * ## Why this suite exists
 *
 * The business day is `Africa/Kampala`; the database session runs in UTC. For
 * the three hours from 21:00 UTC — midnight to 03:00 in Kampala —
 * `current_date` is still yesterday while `public.business_date()` is today.
 * Four constraints and two views asked `CURRENT_DATE`, so for those three
 * hours a recovery action dated today was refused outright, a promise that
 * fell due yesterday read `pending`, and an overdue follow-up counted as the
 * next one.
 *
 * That was found by accident, twice: a `database` gate went red on commits
 * that changed only documentation. It was invisible the rest of the day, and
 * every green gate on the release candidate had been obtained before 21:00
 * UTC. A defect that is only reachable for three hours is a defect whose
 * tests must not depend on the hour they run in.
 *
 * ## How this suite is deterministic
 *
 * `public.business_now()` honours `app.business_now`, but only on a direct
 * connection as the role owning the tables — PostgREST connects as the
 * authenticator and the privileged client as `service_role`, so no
 * application path qualifies and the override is not a way around anything.
 * `setTestBusinessClock` pins it for this file's pool.
 *
 * The pin is built from **today's** UTC date at 22:30, not from a fixed
 * calendar day. A fixed instant would drift: run it a week later and the
 * business clock would sit a day *behind* `current_date` instead of ahead,
 * which is a different skew and not the one this suite is about. Relative to
 * today, the window condition holds on every run — asserted in the first test
 * rather than assumed.
 *
 * So every assertion below runs "inside the window" whatever the wall clock
 * says, and this suite fails on a schema that reads the UTC day at any hour of
 * any day.
 *
 * ## What it checks
 *
 * Yesterday, today and tomorrow — in business-day terms — against each of the
 * dates a user supplies: a recovery action, a collateral valuation, the day
 * employment began, the day trading began. Then the two recovery views, whose
 * fault was to misreport rather than refuse. Then a catalogue sweep, so a
 * ninth straggler cannot be added quietly.
 */
const describeDb = hasDatabase ? describe : describe.skip;

/** 22:30 UTC today: 01:30 tomorrow in Kampala, so the two dates disagree. */
function insideTheWindow(): Date {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 22, 30, 0),
  );
}

const CHECK_VIOLATION = '23514';

describeDb('the business day decides what today means', () => {
  /** Disbursed: what a recovery action, a promise and a follow-up hang off. */
  let loanId = '';
  /**
   * Still an application. Collateral, salary and business details are part of
   * the case put to the committee, so a trigger refuses them once the loan has
   * moved past draft — a `P0001` that arrives before any CHECK is evaluated,
   * and would hide the thing this suite is measuring.
   */
  let draftId = '';

  beforeAll(async () => {
    await setTestBusinessClock(insideTheWindow());
    await deleteTestUsers();
    const scenario = await createLoanScenario();
    loanId = await createDraftLoan(scenario.clientId);
    await disburseLoan(loanId, scenario);
    draftId = await createDraftLoan(scenario.clientId);
  });

  afterAll(async () => {
    // Nothing is deleted by hand: `loan_recovery_actions` is append-only and
    // refuses every DELETE, which is the audit trail working. `deleteTestLoans`
    // is the path that knows how to take a test loan and its history away.
    await deleteTestPayments();
    await deleteTestLoans();
    await deleteTestUsers();
    await closePool();
  });

  // =========================================================================
  it('is running inside the window, which every assertion below depends on', async () => {
    const row = await queryOne<{
      utc: string;
      business: string;
      ahead: number;
    }>(
      `select current_date::text                              as utc,
              public.business_date()::text                    as business,
              (public.business_date() - current_date)::int     as ahead`,
    );

    // Not "they differ": the direction is the defect. The business day is
    // ahead of the database's, which is what made a date the application
    // itself had just produced look like the future.
    //
    // Ahead, not ahead by exactly one day. The fixture clock above opens the
    // window by one day on its own. A session whose own time zone has been
    // pushed back as well — `alter role ... set timezone`, the other way of
    // reproducing this at any hour — opens it by two. Either satisfies every
    // assertion below, and pinning the figure to 1 only made this suite fail
    // when both levers were used together.
    expect(
      row.ahead,
      `utc ${row.utc}, business ${row.business}`,
    ).toBeGreaterThanOrEqual(1);
  });

  // =========================================================================
  describe('the dates a user supplies', () => {
    /**
     * Offer one row carrying `date` and report what refused it, if anything.
     *
     * Rolled back, so the four cases are independent and a table that holds
     * one row per loan can be offered more than one date.
     */
    async function offer(
      what: keyof typeof probes,
      date: string,
    ): Promise<{ code?: string; constraint?: string } | null> {
      const probe = probes[what];
      return expectError(probe.sql.replace('<date>', date), [probe.loan()]);
    }

    const probes = {
      'recovery action': {
        loan: () => loanId,
        constraint: 'loan_recovery_actions_action_date_not_future',
        sql: `insert into public.loan_recovery_actions
                (loan_id, action_kind, notes, action_date)
              values ($1, 'call', 'Boundary probe', <date>)`,
      },
      collateral: {
        loan: () => draftId,
        constraint: 'loan_collateral_valued_not_future',
        sql: `insert into public.loan_collateral
                (loan_id, item_type, description, estimated_value, valued_on)
              values ($1, 'land_title', 'Boundary probe', 1000000, <date>)`,
      },
      employment: {
        loan: () => draftId,
        constraint: 'loan_salary_employment_started_past',
        sql: `insert into public.loan_salary_details
                (loan_id, employer_name, job_title, net_monthly_salary,
                 salary_pay_day, employment_started_on)
              values ($1, 'Boundary Ltd', 'Clerk', 800000, 28, <date>)`,
      },
      trading: {
        loan: () => draftId,
        constraint: 'loan_business_trading_since_past',
        sql: `insert into public.loan_business_details
                (loan_id, business_name, business_type, business_location,
                 monthly_turnover, loan_purpose, trading_since)
              values ($1, 'Boundary Traders', 'retail', 'Kampala', 900000,
                      'Stock for the season', <date>)`,
      },
    } as const;

    const cases = ['recovery action', 'collateral', 'employment', 'trading'] as const;

    it.each(cases)('accepts %s dated yesterday', async (what) => {
      expect(await offer(what, 'public.business_date() - 1')).toBeNull();
    });

    it.each(cases)('accepts %s dated today, the day the form sends', async (what) => {
      // The one that was refused. `loan_recovery_actions` is the severe case:
      // its form submits the business date in a hidden field, so between
      // midnight and 03:00 in Kampala there was no date an officer could
      // enter that the database would take.
      expect(await offer(what, 'public.business_date()')).toBeNull();
    });

    it.each(cases)('still refuses %s dated tomorrow', async (what) => {
      // The control. Moving the boundary must not open it: every one of these
      // is a "not in the future" rule, and tomorrow is still the future.
      //
      // The constraint is named rather than the SQLSTATE taken on its own. A
      // bare 23514 only says some CHECK objected, and the first draft of this
      // suite passed an item type the register does not list and was refused
      // by the wrong constraint while reading as a pass.
      const refusal = await offer(what, 'public.business_date() + 1');
      expect(refusal?.code).toBe(CHECK_VIOLATION);
      expect(refusal?.constraint).toBe(probes[what].constraint);
    });
  });

  // =========================================================================
  describe('a promise to pay, read against the business day', () => {
    /** Record a promise of 50,000 due `offset` days from the business day. */
    async function promise(offset: number): Promise<void> {
      await query(
        `insert into public.loan_recovery_actions
           (loan_id, action_kind, notes, action_date, promised_amount, promised_on)
         values ($1, 'promise', 'Boundary probe',
                 public.business_date() - 7,
                 50000,
                 public.business_date() + $2::int)`,
        [loanId, offset],
      );
    }

    async function statusOf(): Promise<string> {
      const row = await queryOne<{ status: string }>(
        `select promise_status as status
           from public.loan_recovery_register
          where loan_id = $1 and promised_amount is not null
          order by created_at desc
          limit 1`,
        [loanId],
      );
      return row.status;
    }

    it('reads a promise due tomorrow as pending', async () => {
      await promise(1);
      expect(await statusOf()).toBe('pending');
    });

    it('reads a promise due today as pending', async () => {
      await promise(0);
      expect(await statusOf()).toBe('pending');
    });

    it('reads a promise that fell due yesterday as broken', async () => {
      // The view's own defect, and the one with a reader. Against the UTC day
      // this answered `pending` for the first three hours of the Kampala
      // working day — which are the hours an officer works the overdue list,
      // so the list understated itself exactly when it was being read.
      await promise(-1);
      expect(await statusOf()).toBe('broken');
    });

    it('still reads a promise as kept when the money arrived', async () => {
      // The arm that was already right, asserted here so that correcting the
      // other one cannot quietly change what `kept` means. The payment lands
      // on the business day, inside the promise's window.
      await promise(0);
      const scenario = await createLoanScenario();
      const paid = await createDraftLoan(scenario.clientId);
      await disburseLoan(paid, scenario);
      await query(
        `insert into public.loan_recovery_actions
           (loan_id, action_kind, notes, action_date, promised_amount, promised_on)
         values ($1, 'promise', 'Boundary probe',
                 public.business_date(), 50000, public.business_date())`,
        [paid],
      );
      await postPayment(paid, scenario.secretary, { amount: 50_000 });

      const row = await queryOne<{ status: string; amount: string }>(
        `select promise_status as status, promise_paid_amount::text as amount
           from public.loan_recovery_register
          where loan_id = $1 and promised_amount is not null`,
        [paid],
      );
      expect(row.status).toBe('kept');
      expect(row.amount).toBe('50000');
    });
  });

  // =========================================================================
  describe('a follow-up, read against the business day', () => {
    it('counts a follow-up set for yesterday as overdue, not as the next one', async () => {
      await query(
        `insert into public.loan_recovery_actions
           (loan_id, action_kind, notes, action_date, follow_up_on)
         values ($1, 'call', 'Follow-up probe',
                 public.business_date() - 3, public.business_date() - 1)`,
        [loanId],
      );

      const row = await queryOne<{ next: string | null; overdue: string | null }>(
        `select next_follow_up_on::text as next, overdue_follow_up_on::text as overdue
           from public.loan_recovery_status where loan_id = $1`,
        [loanId],
      );

      expect(row.overdue).not.toBeNull();
      expect(row.next).toBeNull();
    });
  });

  // =========================================================================
  it('leaves no constraint or view judging a business date by the UTC day', async () => {
    // The sweep, so a ninth straggler cannot arrive unnoticed. The two
    // guarantor functions are named rather than counted: they read
    // `current_date` for a minimum-age test, where one day can only matter to
    // an applicant on their exact birthday. They are deliberately unchanged —
    // an earlier guarantor-eligibility run differed between two containers,
    // that is still unexplained, and the age boundary has been shown not to
    // explain it.
    const rows = await query<{ kind: string; name: string }>(
      `select 'constraint' as kind, conrelid::regclass::text || '.' || conname as name
         from pg_constraint
        where contype = 'c' and connamespace = 'public'::regnamespace
          and pg_get_constraintdef(oid) ~* '\\mcurrent_date\\M'
       union all
       select 'view', c.relname
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind in ('v', 'm')
          and pg_get_viewdef(c.oid) ~* '\\mcurrent_date\\M'
       union all
       select 'function', p.proname
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.prokind in ('f', 'p')
          and pg_get_functiondef(p.oid) ~* '\\mcurrent_date\\M'
          and p.proname not in ('guarantor_candidates',
                                'loan_guarantors_check_eligibility')
        order by 1, 2`,
    );

    expect(
      rows.map((r) => `${r.kind} ${r.name}`),
      'these read the UTC day where the business day is meant',
    ).toEqual([]);
  });
});

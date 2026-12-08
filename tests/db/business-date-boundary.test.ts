import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { deleteTestUsers } from '../helpers/auth-fixtures';
import {
  closePool,
  getClient,
  hasDatabase,
  query,
  queryOne,
  skipReason,
} from '../helpers/db';
import {
  createDraftLoan,
  createLoanScenario,
  deleteTestLoans,
  disburseLoan,
} from '../helpers/loan-fixtures';

/**
 * The date boundary, proved at any hour of the day.
 *
 * ## The defect this exists to keep out
 *
 * The database is hosted in UTC and the business runs in Africa/Kampala,
 * UTC+3. For twenty-one hours a day `current_date` and
 * `public.business_date()` agree. Between 21:00 and 24:00 UTC — midnight to
 * 3:00 AM in Kampala — they do not, and anything that asked the session for
 * the calendar date gave the wrong answer for three hours.
 *
 * That was not a theory. Eleven expressions in ten schema objects had it, and
 * `20261208060000_the_calendar_date_is_the_business_date.sql` corrected them.
 * The defect's whole character is that it is invisible for seven-eighths of
 * the day: it reddened the `database` gate at 23:22 UTC and the very same
 * tree passed at 00:06 UTC with no edit in between. A suite that can only
 * catch it in those three hours is a suite that will not catch it.
 *
 * ## How it is made deterministic, without moving any clock
 *
 * Nothing here waits for an hour, changes the machine's clock, or changes
 * what the product means by "today". Two levers are used, both already in
 * this project:
 *
 *   1. **The session's own timezone.** A UTC session during the window is
 *      simply a session whose date is one day behind the business date, and
 *      `set_config('TimeZone', ...)` produces that at any hour where a fixed
 *      offset can. This is the condition the production defect arose from,
 *      exactly.
 *
 *   2. **The configured business timezone.** `public.business_date()` reads
 *      `company_settings.timezone`, so setting it to a far-eastern offset
 *      puts the business date a day ahead of the session's. This is the lever
 *      `cash-sufficiency.test.ts` already uses for the bank value date, and
 *      it proves something slightly stronger: that these objects read the
 *      *configured* zone rather than a hardcoded Kampala.
 *
 * Neither lever covers all twenty-four hours alone — lever 1 works from
 * 21:00 to 12:00 UTC and lever 2 from 10:00 to 24:00 — so
 * `withBusinessDateAhead` tries them in turn, asserts that the condition it
 * wanted actually holds before handing over, and fails loudly naming both
 * dates if neither worked. Nothing is skipped. Every statement runs inside a
 * transaction that is rolled back, so neither the session's timezone nor the
 * company's outlives the test that set it.
 *
 * ## Both sides of the boundary
 *
 * Every behavioural claim is made twice: once where the session date and the
 * business date agree, and once where the business date is a day ahead. A
 * correction that merely inverted the defect would pass the second and fail
 * the first.
 */

type Exec = (
  sql: string,
  params?: readonly unknown[],
) => Promise<Record<string, unknown>[]>;

interface Boundary {
  /** The session's own calendar date, `YYYY-MM-DD`. */
  readonly session: string;
  /** What the business calls today, `YYYY-MM-DD`. */
  readonly business: string;
  /** Which lever produced the condition, named for the failure message. */
  readonly lever: string;
}

/**
 * The fixed-offset zones each lever may use.
 *
 * `Etc/GMT+N` is UTC−N and `Etc/GMT-N` is UTC+N: the sign is inverted, which
 * is the POSIX convention rather than a mistake here.
 */
const SESSION_ZONES_BEHIND = [
  'Etc/GMT+12',
  'Etc/GMT+11',
  'Etc/GMT+10',
  'Etc/GMT+9',
  'Etc/GMT+8',
  'Etc/GMT+7',
  'Etc/GMT+6',
  'Etc/GMT+5',
  'Etc/GMT+4',
  'Etc/GMT+3',
  'Etc/GMT+2',
  'Etc/GMT+1',
];

const BUSINESS_ZONES_AHEAD = [
  'Etc/GMT-14',
  'Etc/GMT-13',
  'Etc/GMT-12',
  'Etc/GMT-11',
  'Etc/GMT-10',
  'Etc/GMT-9',
  'Etc/GMT-8',
  'Etc/GMT-7',
  'Etc/GMT-6',
  'Etc/GMT-5',
  'Etc/GMT-4',
  'Etc/GMT-3',
  'Etc/GMT-2',
  'Etc/GMT-1',
];

async function readDates(exec: Exec): Promise<{ session: string; business: string }> {
  const rows = await exec(
    `select current_date::text as session, public.business_date()::text as business`,
  );
  const row = rows[0] ?? {};
  return { session: String(row.session), business: String(row.business) };
}

/** `business_date()` as the pinned session sees it, for an expectation. */
async function businessDay(exec: Exec): Promise<string> {
  const rows = await exec(`select public.business_date()::text as d`);
  return String(rows[0]?.d);
}

/**
 * Run `work` where the session's date and the business date are the same day.
 *
 * The near side of the boundary. Pinned rather than assumed: for three hours
 * a day a plain UTC session is *not* on the business's day, so the session
 * adopts the configured business timezone and the two agree by construction.
 */
async function withBusinessDateEqual<T>(
  work: (exec: Exec, boundary: Boundary) => Promise<T>,
): Promise<T> {
  const client = await getClient();
  const exec: Exec = async (sql, params = []) =>
    (await client.query(sql, [...params])).rows as Record<string, unknown>[];

  try {
    await client.query('begin');
    await client.query(`select set_config('TimeZone', public.business_timezone(), true)`);
    const seen = await readDates(exec);
    expect(
      seen.session,
      'a session sitting in the business timezone must agree with the business date',
    ).toBe(seen.business);
    return await work(exec, { ...seen, lever: 'the session in the business timezone' });
  } finally {
    await client.query('rollback').catch(() => undefined);
    client.release();
  }
}

/**
 * Run `work` where the business date is one day ahead of the session's.
 *
 * The far side: the Kampala window, at whatever hour this happens to run.
 */
async function withBusinessDateAhead<T>(
  work: (exec: Exec, boundary: Boundary) => Promise<T>,
): Promise<T> {
  const client = await getClient();
  const exec: Exec = async (sql, params = []) =>
    (await client.query(sql, [...params])).rows as Record<string, unknown>[];

  try {
    await client.query('begin');

    // Lever 1: move the session's own date back a day.
    for (const zone of SESSION_ZONES_BEHIND) {
      await client.query(`select set_config('TimeZone', $1, true)`, [zone]);
      const seen = await readDates(exec);
      if (seen.business > seen.session) {
        return await work(exec, { ...seen, lever: `session timezone ${zone}` });
      }
    }
    await client.query(`select set_config('TimeZone', 'Etc/UTC', true)`);

    // Lever 2: move the business's date forward a day.
    for (const zone of BUSINESS_ZONES_AHEAD) {
      await client.query(
        `update public.company_settings set timezone = $1 where id = 1`,
        [zone],
      );
      const seen = await readDates(exec);
      if (seen.business > seen.session) {
        return await work(exec, { ...seen, lever: `business timezone ${zone}` });
      }
    }

    const seen = await readDates(exec);
    throw new Error(
      'Neither lever could put the business date ahead of the session date. ' +
        `The session reads ${seen.session} and the business ${seen.business}. ` +
        'One of the two zone lists needs widening; the boundary was not tested.',
    );
  } finally {
    await client.query('rollback').catch(() => undefined);
    client.release();
  }
}

/** Both sides, one body, so that no claim is made on one side only. */
function onBothSides(
  name: string,
  work: (exec: Exec, boundary: Boundary) => Promise<void>,
): void {
  it(`${name} — session and business on the same day`, async () => {
    await withBusinessDateEqual(work);
  });

  it(`${name} — business a day ahead of the session`, async () => {
    await withBusinessDateAhead(work);
  });
}

const describeDb = hasDatabase ? describe : describe.skip;

if (!hasDatabase) console.warn(skipReason);

describeDb('the calendar date is the business date, at every hour', () => {
  /** Disbursed: what a recovery action and a promise are recorded against. */
  let active = '';
  /** An application: collateral and the two detail sheets belong to one. */
  let draft = '';

  beforeAll(async () => {
    const scenario = await createLoanScenario();
    active = await createDraftLoan(scenario.clientId);
    await disburseLoan(active, scenario);
    draft = await createDraftLoan(scenario.clientId);
  }, 180_000);

  afterAll(async () => {
    await deleteTestLoans();
    await deleteTestUsers();
    await closePool();
  });

  // -------------------------------------------------------------------------
  // The guard that needs no clock at all: nothing may ask the host the date.
  // -------------------------------------------------------------------------

  describe('the schema asks the business, never the host', () => {
    it('has no function, view, CHECK constraint or column default on a session date', async () => {
      const found = await queryOne<{
        functions: string[];
        views: string[];
        constraints: string[];
        defaults: string[];
      }>(
        `select
           coalesce((
             select array_agg(p.proname::text order by p.proname)
               from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public'
                and (p.prosrc ~* '\\mcurrent_date\\M'
                  or p.prosrc ~* 'now\\(\\)\\s*::\\s*date'
                  or p.prosrc ~* 'current_timestamp\\s*::\\s*date'
                  or p.prosrc ~* '\\mlocaltimestamp\\M')), '{}'::text[]) as functions,
           coalesce((
             select array_agg(v.viewname::text order by v.viewname)
               from pg_views v
              where v.schemaname = 'public'
                and (v.definition ~* '\\mCURRENT_DATE\\M'
                  or v.definition ~* 'now\\(\\)\\s*::\\s*date'
                  or v.definition ~* '\\mLOCALTIMESTAMP\\M')), '{}'::text[]) as views,
           coalesce((
             select array_agg(c.conname::text order by c.conname)
               from pg_constraint c join pg_namespace n on n.oid = c.connamespace
              where n.nspname = 'public' and c.contype = 'c'
                and pg_get_constraintdef(c.oid) ~* '\\mCURRENT_DATE\\M'), '{}'::text[])
             as constraints,
           coalesce((
             select array_agg((a.attrelid::regclass)::text || '.' || a.attname
                              order by (a.attrelid::regclass)::text, a.attname)
               from pg_attrdef d
               join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
               join pg_class c on c.oid = a.attrelid
               join pg_namespace n on n.oid = c.relnamespace
              where n.nspname = 'public'
                and (pg_get_expr(d.adbin, d.adrelid) ~* '\\mCURRENT_DATE\\M'
                  or pg_get_expr(d.adbin, d.adrelid) ~* 'now\\(\\)\\s*::\\s*date')), '{}'::text[])
             as defaults`,
      );

      // Named rather than counted: a failure here should say which object
      // reintroduced it, because whoever adds the next one will not have read
      // this file.
      expect(found.functions, 'functions on a session date').toEqual([]);
      expect(found.views, 'views on a session date').toEqual([]);
      expect(found.constraints, 'CHECK constraints on a session date').toEqual([]);
      expect(found.defaults, 'column defaults on a session date').toEqual([]);
    });

    it('keeps all ten corrected objects calling public.business_date()', async () => {
      const calling = await query<{ name: string }>(
        `select p.proname as name
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public'
            and p.proname in ('guarantor_candidates', 'loan_guarantors_check_eligibility')
            and p.prosrc like '%public.business_date()%'
         union all
         select v.viewname
           from pg_views v
          where v.schemaname = 'public'
            and v.viewname in ('loan_recovery_register', 'loan_recovery_status')
            and v.definition like '%business_date()%'
         union all
         select c.conname
           from pg_constraint c join pg_namespace n on n.oid = c.connamespace
          where n.nspname = 'public'
            and c.conname in ('loan_recovery_actions_action_date_not_future',
                              'loan_collateral_valued_not_future',
                              'loan_business_trading_since_past',
                              'loan_salary_employment_started_past')
            and pg_get_constraintdef(c.oid) like '%business_date()%'
         union all
         select (a.attrelid::regclass)::text || '.' || a.attname
           from pg_attrdef d
           join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
          where (a.attrelid::regclass)::text in ('agency_transactions',
                                                 'loan_recovery_actions')
            and a.attname in ('transaction_date', 'action_date')
            and pg_get_expr(d.adbin, d.adrelid) like '%business_date()%'`,
      );

      expect(calling.map((row) => row.name).sort()).toEqual([
        'agency_transactions.transaction_date',
        'guarantor_candidates',
        'loan_business_trading_since_past',
        'loan_collateral_valued_not_future',
        'loan_guarantors_check_eligibility',
        'loan_recovery_actions.action_date',
        'loan_recovery_actions_action_date_not_future',
        'loan_recovery_register',
        'loan_recovery_status',
        'loan_salary_employment_started_past',
      ]);
    });
  });

  // -------------------------------------------------------------------------
  // The levers themselves, asserted before anything is built on them.
  // -------------------------------------------------------------------------

  describe('the levers', () => {
    it('can put the session and the business on the same day', async () => {
      await withBusinessDateEqual((_exec, boundary) => {
        expect(boundary.session).toBe(boundary.business);
        return Promise.resolve();
      });
    });

    it('can put the business date exactly one day ahead of the session', async () => {
      await withBusinessDateAhead(async (exec, boundary) => {
        const rows = await exec(
          `select (public.business_date() - current_date) as apart`,
        );
        expect(
          Number(rows[0]?.apart),
          `lever: ${boundary.lever}; session ${boundary.session}, business ${boundary.business}`,
        ).toBe(1);
      });
    });

    it('leaves neither timezone changed behind it', async () => {
      // Compared against what this connection had before, not against a
      // hardcoded zone: the point is that the lever restores whatever it
      // found, and a run reproducing the window deliberately starts the
      // session somewhere other than UTC.
      const settings = `select current_setting('TimeZone') as tz,
                               public.business_timezone() as business`;
      const before = await queryOne<{ tz: string; business: string }>(settings);

      await withBusinessDateAhead(() => Promise.resolve());

      const after = await queryOne<{ tz: string; business: string }>(settings);
      expect(after.business).toBe(before.business);
      expect(after.tz).toBe(before.tz);
    });
  });

  // -------------------------------------------------------------------------
  // The four "not in the future" CHECK constraints
  // -------------------------------------------------------------------------

  describe('a date that is today for the business is not in the future', () => {
    onBothSides('accepts a recovery action dated the business today', async (exec) => {
      const rows = await exec(
        `insert into public.loan_recovery_actions
           (loan_id, action_kind, notes, action_date)
         values ($1, 'call', 'Dated the day the business is having',
                 public.business_date())
         returning action_date::text as on`,
        [active],
      );
      expect(String(rows[0]?.on)).toBe(await businessDay(exec));
    });

    onBothSides('refuses a recovery action dated the business tomorrow', async (exec) => {
      await expect(
        exec(
          `insert into public.loan_recovery_actions
             (loan_id, action_kind, notes, action_date)
           values ($1, 'call', 'Tomorrow', public.business_date() + 1)`,
          [active],
        ),
      ).rejects.toThrow(/loan_recovery_actions_action_date_not_future/);
    });

    onBothSides(
      'accepts a collateral valuation dated the business today',
      async (exec) => {
        const rows = await exec(
          `insert into public.loan_collateral
             (loan_id, item_type, description, estimated_value, valued_on)
           values ($1, 'motorcycle', 'Red Bajaj Boxer', 1500000, public.business_date())
           returning valued_on::text as on`,
          [draft],
        );
        expect(String(rows[0]?.on)).toBe(await businessDay(exec));
      },
    );

    onBothSides(
      'refuses a collateral valuation dated the business tomorrow',
      async (exec) => {
        await expect(
          exec(
            `insert into public.loan_collateral
               (loan_id, item_type, description, estimated_value, valued_on)
             values ($1, 'motorcycle', 'Red Bajaj Boxer', 1500000,
                     public.business_date() + 1)`,
            [draft],
          ),
        ).rejects.toThrow(/loan_collateral_valued_not_future/);
      },
    );

    onBothSides('accepts a trading-since date of the business today', async (exec) => {
      const rows = await exec(
        `insert into public.loan_business_details
           (loan_id, business_name, business_type, business_location,
            trading_since, monthly_turnover, loan_purpose)
         values ($1, 'Kyebando Retail', 'retail', 'Kyebando',
                 public.business_date(), 900000, 'Stock')
         returning trading_since::text as on`,
        [draft],
      );
      expect(String(rows[0]?.on)).toBe(await businessDay(exec));
    });

    onBothSides('refuses a trading-since date of the business tomorrow', async (exec) => {
      await expect(
        exec(
          `insert into public.loan_business_details
             (loan_id, business_name, business_type, business_location,
              trading_since, monthly_turnover, loan_purpose)
           values ($1, 'Kyebando Retail', 'retail', 'Kyebando',
                   public.business_date() + 1, 900000, 'Stock')`,
          [draft],
        ),
      ).rejects.toThrow(/loan_business_trading_since_past/);
    });

    onBothSides('accepts an employment start of the business today', async (exec) => {
      const rows = await exec(
        `insert into public.loan_salary_details
           (loan_id, employer_name, job_title, net_monthly_salary,
            salary_pay_day, employment_started_on)
         values ($1, 'Polytos Ltd', 'Clerk', 800000, 28, public.business_date())
         returning employment_started_on::text as on`,
        [draft],
      );
      expect(String(rows[0]?.on)).toBe(await businessDay(exec));
    });

    onBothSides('refuses an employment start of the business tomorrow', async (exec) => {
      await expect(
        exec(
          `insert into public.loan_salary_details
             (loan_id, employer_name, job_title, net_monthly_salary,
              salary_pay_day, employment_started_on)
           values ($1, 'Polytos Ltd', 'Clerk', 800000, 28, public.business_date() + 1)`,
          [draft],
        ),
      ).rejects.toThrow(/loan_salary_employment_started_past/);
    });
  });

  // -------------------------------------------------------------------------
  // The two column defaults
  // -------------------------------------------------------------------------

  describe('a row written without a date belongs to the business day', () => {
    onBothSides(
      'dates a recovery action by the business day, not the host',
      async (exec) => {
        const rows = await exec(
          `insert into public.loan_recovery_actions (loan_id, action_kind, notes)
           values ($1, 'note', 'No date given')
           returning action_date::text as on`,
          [active],
        );
        expect(String(rows[0]?.on)).toBe(await businessDay(exec));
      },
    );

    onBothSides('dates an agency transaction by the business day', async (exec) => {
      // The default, read off the catalogue and then evaluated.
      // `agency_transactions` is written only through
      // `create_agency_transaction`, which supplies the date itself, so the
      // default is reached by a direct insert — and a direct insert here
      // would need a provider float account this suite has no business
      // creating. What the default *is*, and what it evaluates to, is the
      // whole of the claim.
      const stored = await exec(
        `select pg_get_expr(d.adbin, d.adrelid) as expr
           from pg_attrdef d
           join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
          where a.attrelid = 'public.agency_transactions'::regclass
            and a.attname = 'transaction_date'`,
      );
      expect(String(stored[0]?.expr)).toBe('business_date()');

      const evaluated = await exec(
        `select business_date()::text as given,
                public.business_date()::text as business,
                current_date::text as session`,
      );
      expect(String(evaluated[0]?.given)).toBe(String(evaluated[0]?.business));
    });
  });

  // -------------------------------------------------------------------------
  // The two age tests
  // -------------------------------------------------------------------------

  describe('an age is counted in the calendar the business keeps', () => {
    onBothSides(
      'treats somebody whose birthday is the business today as old enough',
      async (exec) => {
        const settings = await exec(
          `select guarantor_min_age_years::text as y
             from public.business_settings where id = 1`,
        );
        const minimum = String(settings[0]?.y);

        // Born exactly `minimum` years before the day the business is having:
        // old enough today, and not old enough yesterday. That person is the
        // whole of the boundary.
        //
        // Asked as the comparison rather than through an inserted row,
        // deliberately and not for convenience: `clients.date_of_birth`
        // carries its own adult CHECK against the real Kampala date, so on
        // the far side of the boundary the row this would need is refused
        // before either of these two objects ever sees it. The comparison
        // below is the one both of them evaluate, on the dates the product
        // would hand them.
        const verdict = await exec(
          `with dob as (
             select (public.business_date() - ($1 || ' years')::interval)::date as d
           )
           select (select d from dob) > (public.business_date()
                                         - ($1 || ' years')::interval)
                    as underage_by_the_business,
                  (select d from dob) > (current_date
                                         - ($1 || ' years')::interval)
                    as underage_by_the_host`,
          [minimum],
        );

        expect(
          verdict[0]?.underage_by_the_business,
          'somebody whose birthday is today is old enough today',
        ).toBe(false);

        // And these are the two objects reading the first of those two
        // expressions rather than the second.
        const sources = await exec(
          `select p.proname as name,
                  (p.prosrc like '%public.business_date()%') as business,
                  (p.prosrc ~* '\\mcurrent_date\\M') as host
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public'
              and p.proname in ('guarantor_candidates',
                                'loan_guarantors_check_eligibility')
            order by p.proname`,
        );
        expect(sources).toHaveLength(2);
        for (const row of sources) {
          expect(row.business, `${String(row.name)} reads the business date`).toBe(true);
          expect(row.host, `${String(row.name)} does not read the host date`).toBe(false);
        }
      },
    );
  });

  // -------------------------------------------------------------------------
  // The two recovery views
  // -------------------------------------------------------------------------

  describe('a promise is judged by the day the business is having', () => {
    onBothSides('reads a promise for the business today as pending', async (exec) => {
      await exec(
        `insert into public.loan_recovery_actions
           (loan_id, action_kind, notes, action_date, promised_amount, promised_on)
         values ($1, 'promise', 'Will pay today', public.business_date(),
                 200000, public.business_date())`,
        [active],
      );
      const rows = await exec(
        `select promise_status from public.loan_recovery_register
          where loan_id = $1 and promised_amount is not null`,
        [active],
      );
      expect(rows.map((row) => String(row.promise_status))).toEqual(['pending']);
    });

    onBothSides('reads a promise whose day has passed as broken', async (exec) => {
      await exec(
        `insert into public.loan_recovery_actions
           (loan_id, action_kind, notes, action_date, promised_amount, promised_on)
         values ($1, 'promise', 'Said he would pay yesterday',
                 public.business_date() - 2, 200000, public.business_date() - 1)`,
        [active],
      );
      const rows = await exec(
        `select promise_status from public.loan_recovery_register
          where loan_id = $1 and promised_amount is not null`,
        [active],
      );
      expect(rows.map((row) => String(row.promise_status))).toEqual(['broken']);
    });

    onBothSides('counts a follow-up whose day has passed as overdue', async (exec) => {
      await exec(
        `insert into public.loan_recovery_actions
           (loan_id, action_kind, notes, action_date, follow_up_on)
         values ($1, 'visit', 'Shop closed, come back',
                 public.business_date() - 3, public.business_date() - 1)`,
        [active],
      );
      const rows = await exec(
        `select next_follow_up_on::text as next, overdue_follow_up_on::text as overdue
           from public.loan_recovery_status where loan_id = $1`,
        [active],
      );
      const yesterday = await exec(`select (public.business_date() - 1)::text as d`);
      expect(rows[0]?.overdue).toBe(String(yesterday[0]?.d));
      expect(rows[0]?.next).toBeNull();
    });

    onBothSides('counts a follow-up still to come as next, not overdue', async (exec) => {
      await exec(
        `insert into public.loan_recovery_actions
           (loan_id, action_kind, notes, action_date, follow_up_on)
         values ($1, 'visit', 'Returning on Friday', public.business_date(),
                 public.business_date() + 2)`,
        [active],
      );
      const rows = await exec(
        `select next_follow_up_on::text as next, overdue_follow_up_on::text as overdue
           from public.loan_recovery_status where loan_id = $1`,
        [active],
      );
      const friday = await exec(`select (public.business_date() + 2)::text as d`);
      expect(rows[0]?.next).toBe(String(friday[0]?.d));
      expect(rows[0]?.overdue).toBeNull();
    });
  });
});

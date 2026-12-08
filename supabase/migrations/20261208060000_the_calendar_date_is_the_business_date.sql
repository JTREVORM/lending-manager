-- ===========================================================================
-- Phase 10 — the calendar date is the business date, in the eleven places
-- that still asked the server where it was hosted.
--
-- ## What this corrects
--
-- `20261007000200_business_date.sql` settled this in Phase 7 and said so in
-- its own words: *"Nothing in Phase 7 calls `current_date`, `now()::date` or
-- `current_timestamp::date`. Those are the server's clock in the server's
-- zone, which is a fact about where the database happens to be hosted."*
-- `public.business_date()` is the single source of "today", derived from
-- `business_now()` through `company_settings.timezone`, so that one clock
-- answers every date question the business asks.
--
-- Ninety-four functions and fourteen views follow that rule. Eleven
-- expressions, in ten schema objects, never did — four of them written in
-- Phase 13 and 14 before the function existed, and one in Phase 7's own
-- agency work, which did not hear about it. The database is hosted in UTC
-- and the business runs in Africa/Kampala, UTC+3, so for twenty-one hours a
-- day the two agree and nothing shows. Between 21:00 and 24:00 UTC —
-- midnight to 3:00 AM in Kampala — `current_date` is yesterday and
-- `business_date()` is today, and each of these eleven expressions gives the
-- wrong answer for three hours.
--
-- ## How each was reproduced, before it was changed
--
-- Not by waiting for the hour, and not by moving a clock. A session whose
-- own date is one day behind the business date is *exactly* what a UTC
-- session is during the window, and that is a `set time zone` away at any
-- hour of the day:
--
--     set time zone 'Etc/GMT+12';
--     select current_date, public.business_date();
--      2026-12-07 | 2026-12-08
--
-- Under that session every one of the eleven expressions was evaluated both
-- ways, before and after, and each gave a different answer. The eleven are
-- below with what each one did wrong.
--
-- ## The four CHECK constraints: a form that refuses its own default
--
--   `loan_recovery_actions_action_date_not_future`   action_date <= today
--   `loan_collateral_valued_not_future`              valued_on   <= today
--   `loan_business_trading_since_past`               trading_since <= today
--   `loan_salary_employment_started_past`            employment_started_on <=
--
-- All four say "not in the future", and all four were asking UTC what the
-- future was. `components/loans/loan-recovery-panel.tsx` offers the officer
-- today's business date as the default action date, and `businessDateSchema`
-- accepts it; at 00:30 in Kampala the constraint then refused the officer's
-- own untouched default, with the CHECK-violation message
-- `lib/db-errors.ts` turns into "The recovery action does not satisfy the
-- rules configured for it." Nothing in the product could record a recovery
-- action, a collateral valuation, a trading-since date or an employment
-- start date for those three hours.
--
-- **Existing data cannot fail the new constraints.** Africa/Kampala is UTC+3
-- with no daylight saving, so `business_date()` is `current_date` or
-- `current_date + 1` and never less. Every one of these four constraints is
-- therefore *weakened* by at most one day: a row that satisfied the old one
-- satisfies the new one, for every row that exists or ever existed. The
-- `alter table ... add constraint` below validates every existing row, so
-- this is not asserted on faith either.
--
-- **The new constraints require no new privilege.** A CHECK expression is
-- evaluated as the inserting role, and EXECUTE on a function it calls is
-- checked at insert time, not at definition time — verified here, with a
-- role that lacked it and was refused. `business_date()`,
-- `business_timezone()` and `business_now()` are already granted to
-- `authenticated` and `service_role`; `anon` holds none of the three and
-- also holds no INSERT or UPDATE on any of these four tables, and every
-- INSERT and UPDATE policy on them names `authenticated` alone. So nothing
-- is granted here, which is the point: the security characteristics are
-- preserved rather than widened to accommodate a constraint.
--
-- ## The two column defaults: a transaction dated to the wrong business day
--
--   `agency_transactions.transaction_date  default current_date`
--   `loan_recovery_actions.action_date     default current_date`
--
-- A mobile-money withdrawal recorded at 01:00 in Kampala belongs to that
-- day's float reconciliation, commission run and cash-up. The default dated
-- it to the day before.
--
-- Both are **latent** in the product as it ships, and this migration says so
-- rather than claiming a fix it did not make: `create_agency_transaction`
-- already writes `coalesce(p_transaction_date, public.business_date())` and
-- is the only function that inserts into `agency_transactions`, and
-- `lib/recovery/actions.ts` always sends `action_date` explicitly. The
-- defaults are reached by a direct insert that omits the column — which is
-- what the database suites do, and what any later code would do. A default
-- is a statement about what the column means, and these two said the wrong
-- thing.
--
-- ## The two age tests: eighteen in Kampala, seventeen in UTC
--
--   `public.guarantor_candidates(uuid, text)`      — the screen's advice
--   `public.loan_guarantors_check_eligibility()`   — the rule itself
--
-- Both compare a date of birth against `today - guarantor_min_age_years`.
-- Somebody whose eighteenth birthday is today in Kampala was reported
-- underage, and the trigger refused them, for three hours each night.
--
-- The CHECK constraints already on those very columns —
-- `clients_date_of_birth_adult` and `guarantors_date_of_birth_adult` — have
-- always read `(now() at time zone 'Africa/Kampala')::date`. The schema had
-- already decided which calendar an age is counted in; these two did not
-- follow it.
--
-- ## The two views: a broken promise that reads as pending
--
--   `loan_recovery_register.promise_status`
--   `loan_recovery_status.next_follow_up_on` / `.overdue_follow_up_on`
--
-- A promise to pay by yesterday-in-Kampala read `pending` instead of
-- `broken`, and a follow-up whose day had passed was counted among those
-- still to come instead of among those missed. Both are what a Debt &
-- Security supervisor sorts the morning's work by.
--
-- `promise_status` is the clearest case of oversight in the eleven, because
-- the business date is already in the same expression: the `kept` branch
-- above it compares `public.payment_business_date(lp.received_at)` against
-- the promise window. One branch of one CASE asked the business what day it
-- was and the next branch asked the host.
--
-- ## What this migration deliberately does not touch
--
-- Two further `current_date` uses in the migration history were read and
-- left alone, because they are one-time DML in historical migrations that
-- have already run, and rewriting history is not on the table:
--
--   `20261010000200_ledger_backfill.sql:303` — the opening-balance date of
--   the one-time ledger backfill, where `current_date` is only the fallback
--   for a database with no disbursement at all, and is then reduced by a day.
--
--   `20261013000300_loan_guarantors.sql:530` — the `effective_from` of the
--   first guarantor undertaking, inserted at install. A fresh install inside
--   the window dates it one day early, which is a date already in the past
--   either way.
--
-- Four CHECK constraints spell the business date as
-- `(now() at time zone 'Africa/Kampala')::date` rather than calling
-- `business_date()`: `clients_date_of_birth_adult`,
-- `guarantors_date_of_birth_adult`, `benefit_claim_event_date_plausible`
-- and `memberships_applied_on_plausible`. They are **correct today** —
-- Africa/Kampala is what `company_settings.timezone` holds — so they are not
-- defects and are not changed here. They do hardcode what is configured in
-- one place, and would not follow a business that moved; that is recorded
-- for the per-service tariff and settings work already deferred, not
-- smuggled into a release correction.
--
-- No financial calculation, no posted journal, no existing record and no
-- historical migration is altered by anything below. Every function keeps
-- its volatility, its `search_path`, its SECURITY DEFINER or INVOKER
-- standing and its grants, because each is replaced with
-- `create or replace` and its definition is the committed one with a single
-- expression changed.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- The two age tests
--
-- Both definitions are the committed ones, with `current_date` replaced and
-- nothing else touched. `create or replace` keeps the grants, the trigger
-- binding on `loan_guarantors` and the comments already on both.
-- ---------------------------------------------------------------------------

create or replace function public.guarantor_candidates(
  p_loan_id uuid,
  p_search  text default null
)
returns table (
  client_id uuid,
  client_number text,
  full_name text,
  phone text,
  occupation text,
  location text,
  district text,
  status text,
  has_identification boolean,
  active_loan_count integer,
  arrears_amount bigint,
  guaranteeing_count integer,
  already_attached boolean,
  eligible boolean,
  reasons text[]
)
language sql
stable
set search_path = ''
as $$
  with settings as (
    select * from public.business_settings where id = 1
  ),
  loan as (
    select l.id, l.client_id from public.loans l where l.id = p_loan_id
  ),
  term as (
    select pg_catalog.btrim(coalesce(p_search, '')) as q
  ),
  candidate as (
    select
      c.id, c.client_number, c.full_name, c.phone, c.occupation,
      c.village_area, c.district, c.status, c.date_of_birth,
      exists (select 1 from public.client_identities ci where ci.client_id = c.id)
        as has_identification,
      (select pg_catalog.count(*)::integer from public.loans l2
        where l2.client_id = c.id and l2.status = 'active') as active_loan_count,
      coalesce((
        select pg_catalog.sum(dq.arrears_amount)::bigint
        from public.loan_delinquency dq
        join public.loans l3 on l3.id = dq.loan_id
        where l3.client_id = c.id and l3.status = 'active'
      ), 0) as arrears_amount,
      (select pg_catalog.count(*)::integer
        from public.loan_guarantors lg
        join public.loans l4 on l4.id = lg.loan_id
        where lg.guarantor_client_id = c.id and l4.status = 'active')
        as guaranteeing_count,
      exists (
        select 1 from public.loan_guarantors lg
        where lg.loan_id = p_loan_id and lg.guarantor_client_id = c.id
      ) as already_attached
    from public.clients c, term t
    where c.archived_at is null
      and (
        t.q = ''
        or c.full_name ilike '%' || t.q || '%'
        or c.client_number ilike '%' || t.q || '%'
        or c.phone like '%' || t.q || '%'
      )
  ),
  judged as (
    select
      cand.*,
      (
        -- The order is the order a person would say them in: who they are
        -- first, then what the business has decided about them, then what
        -- they are already carrying.
        case when (select l.client_id from loan l) = cand.id
          then array['is_borrower'] else array[]::text[] end
        || case when cand.already_attached
          then array['already_attached'] else array[]::text[] end
        || case when not (select s.allow_client_as_guarantor from settings s)
          then array['clients_not_allowed'] else array[]::text[] end
        || case when cand.status <> 'active'
          then array['not_active_' || cand.status] else array[]::text[] end
        || case when cand.date_of_birth >
                     (public.business_date()
                      - ((select s.guarantor_min_age_years from settings s) || ' years')::interval)
          then array['underage'] else array[]::text[] end
        || case when not cand.has_identification
          then array['no_identification'] else array[]::text[] end
        || case when cand.active_loan_count > 0
          then array['has_active_loan'] else array[]::text[] end
        || case when cand.arrears_amount > 0
          then array['in_arrears'] else array[]::text[] end
        || case when cand.guaranteeing_count
                     >= (select s.guarantor_max_active_loans from settings s)
          then array['guarantee_limit'] else array[]::text[] end
      ) as reasons
    from candidate cand
  )
  select
    j.id, j.client_number, j.full_name, j.phone, j.occupation,
    j.village_area, j.district, j.status,
    j.has_identification, j.active_loan_count, j.arrears_amount,
    j.guaranteeing_count, j.already_attached,
    pg_catalog.cardinality(j.reasons) = 0 as eligible,
    j.reasons
  from judged j
  order by (pg_catalog.cardinality(j.reasons) = 0) desc, j.full_name
  limit 50;
$$;

create or replace function public.loan_guarantors_check_eligibility()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_loan      public.loans;
  v_settings  public.business_settings;
  v_dob       date;
  v_name      text;
  v_backing   integer;
begin
  select * into v_loan from public.loans where id = new.loan_id;

  if v_loan.id is null then
    raise exception 'No such loan.' using errcode = 'P0001';
  end if;

  -- Guarantors are part of the application, so they are added to one.
  if v_loan.status <> 'draft' then
    raise exception
      'Guarantors cannot be changed on a % loan. They are part of the application.',
      v_loan.status using errcode = 'P0001';
  end if;

  select * into v_settings from public.business_settings where id = 1;

  -- --- Option A: an existing client -------------------------------------
  if new.guarantor_client_id is not null then
    if not v_settings.allow_client_as_guarantor then
      raise exception
        'The business does not permit a borrower to guarantee another borrower''s loan.'
        using errcode = 'P0001';
    end if;

    if new.guarantor_client_id = v_loan.client_id then
      raise exception 'A borrower cannot guarantee their own loan.'
        using errcode = 'P0001';
    end if;

    select c.date_of_birth, c.full_name into v_dob, v_name
    from public.clients c where c.id = new.guarantor_client_id;

    if v_name is null then
      raise exception 'No such client.' using errcode = 'P0001';
    end if;

    -- The guarantor's own standing matters: somebody the business has
    -- blacklisted is not somebody it will rely on.
    if not exists (
      select 1 from public.clients c
      where c.id = new.guarantor_client_id and c.status = 'active'
    ) then
      raise exception '% is not an active client and cannot guarantee a loan.', v_name
        using errcode = 'P0001';
    end if;
  else
    select g.date_of_birth, g.full_name into v_dob, v_name
    from public.guarantors g where g.id = new.guarantor_id;

    if v_name is null then
      raise exception 'No such guarantor.' using errcode = 'P0001';
    end if;

    if exists (
      select 1 from public.guarantors g
      where g.id = new.guarantor_id and g.archived_at is not null
    ) then
      raise exception '% has been archived and cannot guarantee a loan.', v_name
        using errcode = 'P0001';
    end if;
  end if;

  -- --- Age ---------------------------------------------------------------
  if v_dob is not null
     and v_dob > (public.business_date()
                 - (v_settings.guarantor_min_age_years || ' years')::interval)
  then
    raise exception
      '% is under %, the age the business requires of a guarantor.',
      v_name, v_settings.guarantor_min_age_years using errcode = 'P0001';
  end if;

  -- --- Concentration -----------------------------------------------------
  -- How many *active* loans this person already stands behind. Applications
  -- and cleared loans do not count: the first is not yet an exposure and the
  -- second no longer is.
  select pg_catalog.count(*) into v_backing
  from public.loan_guarantors lg
  join public.loans l on l.id = lg.loan_id
  where l.status = 'active'
    and lg.id is distinct from new.id
    and (
      (new.guarantor_id is not null and lg.guarantor_id = new.guarantor_id)
      or (new.guarantor_client_id is not null
          and lg.guarantor_client_id = new.guarantor_client_id)
    );

  if v_backing >= v_settings.guarantor_max_active_loans then
    raise exception
      '% already guarantees % active loans, which is the limit the business permits.',
      v_name, v_backing using errcode = 'P0001';
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- The two recovery views
--
-- Replaced in order, register first, though the shape of neither changes:
-- `loan_recovery_status` reads `loan_recovery_register` for its live promise,
-- so the register's verdict has to be the corrected one before the status
-- view is rebuilt on top of it. `security_invoker = true` is restated, and
-- re-asserted at the end of this migration, because losing it would hand a
-- borrower every other borrower's arrears.
-- ---------------------------------------------------------------------------

create or replace view public.loan_recovery_register with (security_invoker = true) as
select
  ra.id,
  ra.loan_id,
  l.loan_number,
  l.status as loan_status,
  l.branch_id,
  l.client_id,
  c.client_number,
  c.full_name as client_name,
  c.phone as client_phone,
  p.product_code,
  p.name as product_name,
  ra.action_kind,
  ra.outcome,
  ra.notes,
  ra.action_date,
  ra.follow_up_on,
  ra.promised_amount,
  ra.promised_on,
  ra.corrects_action_id,
  ra.created_by,
  ra.created_by_label,
  ra.created_at,

  -- Superseded by a later correction. Shown rather than hidden: a reader
  -- should see both what was written and that it was corrected.
  exists (
    select 1 from public.loan_recovery_actions fix
     where fix.corrects_action_id = ra.id
  ) as is_corrected,

  -- What has actually been paid against a promise: posted payments on this
  -- loan from the day the promise was made through the day it was for. Null
  -- for every row that is not a promise, so the column reads as "not
  -- applicable" rather than as zero paid.
  case when ra.promised_amount is null then null else (
    select coalesce(sum(lp.amount), 0)::bigint
      from public.loan_payments lp
     where lp.loan_id = ra.loan_id
       and lp.status = 'posted'
       and public.payment_business_date(lp.received_at)
             between ra.action_date and ra.promised_on
  ) end as promise_paid_amount,

  case
    when ra.promised_amount is null then null
    when (
      select coalesce(sum(lp.amount), 0)
        from public.loan_payments lp
       where lp.loan_id = ra.loan_id
         and lp.status = 'posted'
         and public.payment_business_date(lp.received_at)
               between ra.action_date and ra.promised_on
    ) >= ra.promised_amount then 'kept'
    when ra.promised_on >= public.business_date() then 'pending'
    else 'broken'
  end as promise_status
from public.loan_recovery_actions ra
join public.loans l on l.id = ra.loan_id
join public.clients c on c.id = l.client_id
join public.loan_products p on p.id = l.loan_product_id;

create or replace view public.loan_recovery_status with (security_invoker = true) as
select
  l.id as loan_id,
  l.loan_number,
  l.status as loan_status,
  l.branch_id,
  l.client_id,
  c.client_number,
  c.full_name as client_name,
  c.phone as client_phone,
  p.product_code,
  p.name as product_name,
  d.arrears_amount,
  d.days_past_due,
  d.delinquency_state,
  d.total_outstanding,

  agg.action_count,
  agg.last_action_date,
  agg.last_action_kind,
  agg.last_action_notes,
  agg.last_action_by,

  -- The earliest follow-up still ahead of, or on, today — plus the earliest
  -- one already missed, which is the figure a supervisor actually wants.
  agg.next_follow_up_on,
  agg.overdue_follow_up_on,

  promise.promised_amount as open_promise_amount,
  promise.promised_on as open_promise_on,
  promise.promise_status as open_promise_status
from public.loans l
join public.clients c on c.id = l.client_id
join public.loan_products p on p.id = l.loan_product_id
left join public.loan_delinquency d on d.loan_id = l.id
left join (
  select
    ra.loan_id,
    count(*)::integer as action_count,
    max(ra.action_date) as last_action_date,
    (array_agg(ra.action_kind order by ra.action_date desc, ra.created_at desc))[1]
      as last_action_kind,
    (array_agg(ra.notes order by ra.action_date desc, ra.created_at desc))[1]
      as last_action_notes,
    (array_agg(ra.created_by_label order by ra.action_date desc, ra.created_at desc))[1]
      as last_action_by,
    min(ra.follow_up_on) filter (where ra.follow_up_on >= public.business_date())
      as next_follow_up_on,
    min(ra.follow_up_on) filter (where ra.follow_up_on < public.business_date())
      as overdue_follow_up_on
  from public.loan_recovery_actions ra
  group by ra.loan_id
) agg on agg.loan_id = l.id
left join (
  -- The most recent promise on each loan, with its derived verdict. "Most
  -- recent" rather than "all": a borrower who promises Friday and then
  -- re-promises Monday has one live promise, the later one.
  select distinct on (r.loan_id)
    r.loan_id,
    r.promised_amount,
    r.promised_on,
    r.promise_status
  from public.loan_recovery_register r
  where r.promised_amount is not null
  order by r.loan_id, r.action_date desc, r.created_at desc
) promise on promise.loan_id = l.id
where l.status in ('active', 'grace_period', 'arrears', 'cleared');


-- ---------------------------------------------------------------------------
-- The four CHECK constraints
--
-- Dropped and re-added rather than altered: PostgreSQL has no
-- `alter constraint` for a CHECK expression. The `add` validates every
-- existing row, so if any row anywhere could fail the new rule this
-- migration refuses to commit rather than install a constraint that is
-- `not valid`.
-- ---------------------------------------------------------------------------

alter table public.loan_recovery_actions
  drop constraint loan_recovery_actions_action_date_not_future;
alter table public.loan_recovery_actions
  add constraint loan_recovery_actions_action_date_not_future
  check (action_date <= public.business_date());

alter table public.loan_collateral
  drop constraint loan_collateral_valued_not_future;
alter table public.loan_collateral
  add constraint loan_collateral_valued_not_future
  check (valued_on <= public.business_date());

alter table public.loan_business_details
  drop constraint loan_business_trading_since_past;
alter table public.loan_business_details
  add constraint loan_business_trading_since_past
  check (trading_since is null or trading_since <= public.business_date());

alter table public.loan_salary_details
  drop constraint loan_salary_employment_started_past;
alter table public.loan_salary_details
  add constraint loan_salary_employment_started_past
  check (employment_started_on is null
         or employment_started_on <= public.business_date());

-- ---------------------------------------------------------------------------
-- The two column defaults
--
-- Only the default changes. The column type, its NOT NULL and every value
-- already stored are untouched: a default is consulted when a row is
-- written, never afterwards.
-- ---------------------------------------------------------------------------

alter table public.agency_transactions
  alter column transaction_date set default public.business_date();

alter table public.loan_recovery_actions
  alter column action_date set default public.business_date();

-- ---------------------------------------------------------------------------
-- Prove it, in the migration, against the schema as it now stands
--
-- A sweep rather than a list: any object that reintroduces a session date in
-- one of these places fails the next migration run, and a future phase
-- cannot quietly add a twelfth.
-- ---------------------------------------------------------------------------

do $$
declare
  v_functions   text[];
  v_views       text[];
  v_constraints text[];
  v_defaults    text[];
begin
  select coalesce(pg_catalog.array_agg(p.proname order by p.proname), '{}')
    into v_functions
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and (p.prosrc ~* '\mcurrent_date\M'
       or p.prosrc ~* 'now\(\)\s*::\s*date'
       or p.prosrc ~* 'current_timestamp\s*::\s*date'
       or p.prosrc ~* '\mlocaltimestamp\M');

  select coalesce(pg_catalog.array_agg(v.viewname order by v.viewname), '{}')
    into v_views
    from pg_catalog.pg_views v
   where v.schemaname = 'public'
     and (v.definition ~* '\mCURRENT_DATE\M'
       or v.definition ~* 'now\(\)\s*::\s*date'
       or v.definition ~* '\mLOCALTIMESTAMP\M');

  select coalesce(pg_catalog.array_agg(c.conname order by c.conname), '{}')
    into v_constraints
    from pg_catalog.pg_constraint c
    join pg_catalog.pg_namespace n on n.oid = c.connamespace
   where n.nspname = 'public'
     and c.contype = 'c'
     and pg_catalog.pg_get_constraintdef(c.oid) ~* '\mCURRENT_DATE\M';

  select coalesce(
           pg_catalog.array_agg(
             (a.attrelid::regclass)::text || '.' || a.attname
             order by (a.attrelid::regclass)::text, a.attname), '{}')
    into v_defaults
    from pg_catalog.pg_attrdef d
    join pg_catalog.pg_attribute a
      on a.attrelid = d.adrelid and a.attnum = d.adnum
    join pg_catalog.pg_class c on c.oid = a.attrelid
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and (pg_catalog.pg_get_expr(d.adbin, d.adrelid) ~* '\mCURRENT_DATE\M'
       or pg_catalog.pg_get_expr(d.adbin, d.adrelid) ~* 'now\(\)\s*::\s*date');

  if pg_catalog.cardinality(v_functions) > 0
     or pg_catalog.cardinality(v_views) > 0
     or pg_catalog.cardinality(v_constraints) > 0
     or pg_catalog.cardinality(v_defaults) > 0 then
    raise exception
      'The session date is still the calendar date somewhere. functions: %; views: %; constraints: %; defaults: %',
      v_functions, v_views, v_constraints, v_defaults;
  end if;

  -- And the four objects whose security standing this migration had to
  -- preserve are asked to show it, rather than being assumed to have kept
  -- it across a `create or replace`.
  if not (
    select p.provolatile = 's' and p.prosecdef = false
      from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'guarantor_candidates'
  ) then
    raise exception 'guarantor_candidates must stay STABLE and SECURITY INVOKER.';
  end if;

  if not (
    select p.prosecdef
      from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'loan_guarantors_check_eligibility'
  ) then
    raise exception 'loan_guarantors_check_eligibility must stay SECURITY DEFINER.';
  end if;

  if (select pg_catalog.count(*) from pg_catalog.pg_class c
       join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname in ('loan_recovery_register', 'loan_recovery_status')
        and c.reloptions @> array['security_invoker=true']) <> 2 then
    raise exception
      'Both recovery views must stay security_invoker, so a borrower sees only their own.';
  end if;

  raise notice
    'Phase 10: the calendar date is public.business_date() in all eleven places that asked the host. Two age tests, two recovery views, four not-future CHECK constraints and two column defaults. No grant, no policy, no posted figure and no historical migration changed.';
end
$$;

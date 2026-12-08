-- ---------------------------------------------------------------------------
-- The business day decides what "today" and "the future" mean
-- ---------------------------------------------------------------------------
--
-- The business day is `Africa/Kampala`; the database session runs in UTC. For
-- the three hours between 21:00 and 24:00 UTC — midnight to 03:00 in Kampala —
-- `current_date` is still yesterday while `public.business_date()` is today.
--
-- Ninety-odd functions and a dozen views already ask `business_date()`. Six
-- objects were left behind asking `CURRENT_DATE`, and they are the whole of
-- this migration:
--
--   loan_recovery_actions   action_date_not_future
--   loan_collateral         valued_not_future
--   loan_salary_details     employment_started_past
--   loan_business_details   trading_since_past
--   loan_recovery_register  promise_status
--   loan_recovery_status    next_follow_up_on / overdue_follow_up_on
--
-- `loan_recovery_actions` is the severe one. Its form submits the business
-- date — a hidden field, so the officer cannot choose otherwise — and for
-- those three hours the constraint refuses it. No call, no visit, no promise
-- to pay and no correction can be recorded, and SQLSTATE 23514 reaches the
-- officer as "The loan does not satisfy the rules configured for it.", which
-- names a loan when they were recording a telephone call and offers them
-- nothing to change. That wording is why the defect went unreported for so
-- long; it is not changed here, because this migration is about the dates.
--
-- The two views misreport rather than refuse: a promise that fell due
-- yesterday reads `pending` instead of `broken`, and an overdue follow-up
-- counts as the next one. No money moves on either reading.
--
-- ## Why `public.business_date()` and not the inline timezone literal
--
-- Four constraints elsewhere in this schema compare against
-- `(now() at time zone 'Africa/Kampala')::date`, and copying them was the
-- obvious move. Measured against the application's own question, it is the
-- weaker of the two:
--
--   * `business_date()` reads `company_settings.timezone`. The literal hard-
--     codes a zone that the product presents as configurable, in six more
--     places.
--   * `business_now()` honours `app.business_now` on a direct owner session,
--     and nowhere else — PostgREST connects as the authenticator and the
--     privileged client as `service_role`, so no application path qualifies.
--     A constraint written on `business_date()` can therefore be driven to
--     either side of the boundary by a test, at any hour. One written on the
--     literal cannot be driven at all: `now()` is the real clock. Under a
--     pinned business clock the literal does not even agree with the date the
--     application sends, so the fix could not be shown to work.
--
-- Postgres accepts a `STABLE` function in a `CHECK`; it does not require
-- `IMMUTABLE`. Verified on this schema, both that the constraint is created
-- and that it enforces the boundary either side.
--
-- `business_timezone()` falls back to `'Africa/Kampala'` when the settings
-- row is absent, so a dump and restore that loads `company_settings` after
-- these tables still admits every row.
--
-- ## Safety on existing data
--
-- Kampala is ahead of UTC, so `business_date()` is `current_date` or one day
-- later, never earlier. Each new constraint is therefore weaker than or equal
-- to the one it replaces, and every row that satisfied the old one satisfies
-- the new one. The revalidation these statements perform cannot fail on
-- existing data.
--
-- ## What is deliberately left alone
--
-- `guarantor_candidates` and `loan_guarantors_check_eligibility` also read
-- `current_date`, for a minimum-age test. The error is one day on an age
-- threshold, so it can only affect an applicant on their exact birthday
-- during those three hours. It is recorded in the verification handover and
-- not changed here: an earlier run of the guarantor eligibility test was
-- inconsistent between two containers, that inconsistency is still
-- unexplained, and the age boundary has been shown not to explain it. Nobody
-- should change guarantor eligibility until the actual cause is established.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- The four constraints
-- ---------------------------------------------------------------------------

alter table public.loan_recovery_actions
  drop constraint loan_recovery_actions_action_date_not_future,
  add  constraint loan_recovery_actions_action_date_not_future
       check (action_date <= public.business_date());

alter table public.loan_collateral
  drop constraint loan_collateral_valued_not_future,
  add  constraint loan_collateral_valued_not_future
       check (valued_on <= public.business_date());

alter table public.loan_salary_details
  drop constraint loan_salary_employment_started_past,
  add  constraint loan_salary_employment_started_past
       check (employment_started_on is null
              or employment_started_on <= public.business_date());

alter table public.loan_business_details
  drop constraint loan_business_trading_since_past,
  add  constraint loan_business_trading_since_past
       check (trading_since is null
              or trading_since <= public.business_date());

-- ---------------------------------------------------------------------------
-- The two views
-- ---------------------------------------------------------------------------
--
-- Replaced rather than altered, with the same columns in the same order, so
-- `create or replace` keeps both the dependency from `loan_recovery_status`
-- and the grants each view already carries. The only change in either body is
-- the date expression; `loan_recovery_register`'s `kept` arm already compared
-- payments on the business date, so this ends a `CASE` that read two clocks.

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

  exists (
    select 1 from public.loan_recovery_actions fix
     where fix.corrects_action_id = ra.id
  ) as is_corrected,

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
    -- Was `current_date`. A promise is due on a business day, so whether it
    -- is still open is a business-day question.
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
    -- Both were `current_date`. "Still ahead of today" and "already missed"
    -- are the same business-day question, asked twice.
    min(ra.follow_up_on) filter (where ra.follow_up_on >= public.business_date())
      as next_follow_up_on,
    min(ra.follow_up_on) filter (where ra.follow_up_on < public.business_date())
      as overdue_follow_up_on
  from public.loan_recovery_actions ra
  group by ra.loan_id
) agg on agg.loan_id = l.id
left join (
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

do $$
begin
  raise notice 'The business day now decides "today" for four constraints and two recovery views.';
end;
$$;

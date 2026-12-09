-- ===========================================================================
-- `grace_period` must actually mean inside grace.
--
-- `delinquency_state` has always documented its fourth branch as *"past the
-- final due date, inside grace, still owing"*. It never tested grace. It did
-- not need to: the branch above it, `expired_unpaid`, is keyed on
-- `penalty_eligible`, and while every loan carried a penalty rate every
-- past-grace loan was caught there before the fourth branch could be reached.
--
-- The legacy import breaks that assumption. A carried-over loan is written
-- with `penalty_rate_bps_applied = 0`, because the source register records no
-- penalty and charging one for arrears that arose before this system existed
-- is the one thing the brief forbids. `penalty_eligible` requires a charge of
-- more than nothing, so it is false on those loans forever — and a carried-over
-- loan whose grace ended weeks ago fell through to `grace_period` and was
-- reported as though it were still inside its grace window.
--
-- Four of the 27 loans in the cutover read that way: LN260002 to LN260005,
-- grace ended between 23 and 30 November, reported `grace_period` on
-- 9 December. The arrears *figures* were right throughout — 1,801,500 across
-- the 27, unchanged by this migration — but the state the Secretary collects
-- from was not.
--
-- This adds the grace test the comment always claimed. A loan past grace with
-- no chargeable penalty now falls to `in_arrears`, which is what it is: a
-- collection before today is uncovered. `expired_unpaid` keeps its documented
-- meaning of *eligible for a charge and not yet charged*, so it is not
-- borrowed for loans that can never be charged.
--
-- Nothing changes for a loan that carries a penalty rate. Those are caught by
-- `expired_unpaid` on exactly the dates they were before; the branch below it
-- is only reachable once a charge is impossible or already settled. No figure,
-- no balance, no journal entry and no grant is touched — this is one CASE
-- branch in one derived view, re-created verbatim but for that branch.
-- ===========================================================================

create or replace view public.loan_delinquency
with (security_invoker = true)
as
select
  l.id                    as loan_id,
  l.loan_number,
  l.client_id,
  l.status                as loan_status,
  (select public.business_date())                   as business_date,

  b.installment_count,
  b.first_due_date,
  b.final_due_date        as scheduled_completion_date,
  cv.scheduled_total,
  cv.scheduled_due_to_date,
  cv.paid_against_schedule,

  cv.arrears_amount,
  cv.due_today_amount,
  (cv.arrears_amount + cv.due_today_amount)::bigint as current_due,

  cv.missed_installment_count,
  cv.oldest_unpaid_due_date,
  cv.oldest_past_due_date,
  case
    when cv.oldest_past_due_date is null then 0
    else ((select public.business_date()) - cv.oldest_past_due_date)
  end::integer            as days_past_due,

  l.grace_period_days_applied::integer as grace_period_days,
  (b.final_due_date + l.grace_period_days_applied::integer)      as grace_end_date,
  (b.final_due_date + l.grace_period_days_applied::integer + 1)  as penalty_effective_date,
  ((select public.business_date()) > b.final_due_date)           as past_final_due_date,
  (
    (select public.business_date()) > b.final_due_date
    and (select public.business_date()) <= b.final_due_date + l.grace_period_days_applied::integer
  )                                                              as within_grace_period,

  (cv.scheduled_total - cv.paid_total)::bigint      as contractual_outstanding,
  coalesce(pc.penalty_amount, 0)::bigint            as penalty_amount,
  coalesce(pc.allocated_amount, 0)::bigint          as penalty_paid,
  coalesce(pc.remaining_amount, 0)::bigint          as penalty_remaining,
  (
    cv.scheduled_total - cv.paid_total + coalesce(pc.remaining_amount, 0)
  )::bigint                                         as total_outstanding,

  (pc.penalty_id is not null)       as penalty_applied,
  pc.penalty_id,
  pc.effective_date                 as penalty_applied_effective_date,
  pc.basis_amount                   as penalty_basis_amount,
  l.penalty_rate_bps_applied        as penalty_rate_bps,

  basis.basis_amount::bigint        as penalty_basis_as_of_grace_end,

  pending.penalty_eligible,

  case
    when pending.penalty_eligible then pending.projected_amount
    else 0
  end::bigint                       as penalty_projected_amount,

  case
    when l.status = 'cleared' then 'cleared'
    when pc.penalty_id is not null and coalesce(pc.remaining_amount, 0) > 0
      then 'penalty_due'
    when pending.penalty_eligible then 'expired_unpaid'
    when (select public.business_date()) > b.final_due_date
         and (select public.business_date())
               <= b.final_due_date + l.grace_period_days_applied::integer
         and cv.scheduled_total - cv.paid_total + coalesce(pc.remaining_amount, 0) > 0
      then 'grace_period'
    when cv.arrears_amount > 0 then 'in_arrears'
    when cv.due_today_amount > 0 then 'due_today'
    else 'current'
  end                               as delinquency_state
from public.loans l
-- Plain subqueries rather than CTEs. A CTE referenced more than once is an
-- optimisation barrier: PostgreSQL materialises it and can no longer push
-- `loan_id = <this loan>` into it, so every reader of this view — including
-- the paginated register, which wants twenty-one loans — computed the whole
-- book, and a nested-loop join recomputed it once per loan. Grouped
-- subqueries take the qual on their grouping key, so a single-loan read is
-- now an index lookup and a whole-book read is one hash aggregate.
join (
  select
    li.loan_id,
    max(li.due_date)  as final_due_date,
    min(li.due_date)  as first_due_date,
    count(*)::integer as installment_count
  from public.loan_installments li
  group by li.loan_id
) b on b.loan_id = l.id
join (
  select
    c.loan_id,
    sum(c.expected_amount)::bigint as scheduled_total,
    sum(c.allocated_amount)::bigint as paid_total,

    sum(case when c.due_date <= (select public.business_date()) then c.expected_amount else 0 end)::bigint
      as scheduled_due_to_date,
    sum(case when c.due_date <= (select public.business_date()) then c.allocated_amount else 0 end)::bigint
      as paid_against_schedule,

    sum(case when c.due_date < (select public.business_date()) then c.remaining_amount else 0 end)::bigint
      as arrears_amount,
    sum(case when c.due_date = (select public.business_date()) then c.remaining_amount else 0 end)::bigint
      as due_today_amount,

    count(*) filter (
      where c.due_date < (select public.business_date()) and c.remaining_amount > 0
    )::integer as missed_installment_count,

    min(c.due_date) filter (where c.remaining_amount > 0) as oldest_unpaid_due_date,

    min(c.due_date) filter (
      where c.remaining_amount > 0 and c.due_date < (select public.business_date())
    ) as oldest_past_due_date
  from public.loan_installment_coverage c
  group by c.loan_id
) cv on cv.loan_id = l.id
left join public.loan_penalty_coverage pc on pc.loan_id = l.id
-- The penalty basis, computed in the open.
--
-- This used to call `public.loan_outstanding_as_of(l.id, grace_end)`, once
-- per loan. That function is `set search_path = ''`, and PostgreSQL will not
-- inline a function carrying a SET clause — so it ran as an opaque call whose
-- cost EXPLAIN cannot show, and whose own reads of `loan_installments` and
-- `payment_allocations` each paid those tables' row-level security again.
-- Measured at 1,370 disbursed loans: 4,467 ms, which was most of the view.
--
-- The arithmetic is the function's, term for term:
--
--   contractual total  -  posted allocations received on or before grace end
--
-- The first term is `cv.scheduled_total`, which is already the sum of this
-- loan's `expected_amount` over the same rows the function would have summed.
-- The second is below, as a LATERAL the planner can plan. The function itself
-- is untouched and is still what `ensure_penalty_applied` charges from;
-- `delinquency-parity.test.ts` asserts the two agree for every penalty.
left join lateral (
  select coalesce(pg_catalog.sum(pa.allocated_amount), 0)::bigint as paid_by_grace_end
  from public.payment_allocations pa
  join public.loan_payments lp on lp.id = pa.payment_id
  where pa.loan_id = l.id
    and lp.status = 'posted'
    and pa.installment_id is not null
    and public.payment_business_date(lp.received_at)
          <= b.final_due_date + l.grace_period_days_applied::integer
) asof on true
cross join lateral (
  select (cv.scheduled_total - asof.paid_by_grace_end) as basis_amount
) basis
left join lateral (
  select
    (basis.basis_amount * l.penalty_rate_bps_applied + 5000) / 10000
      as projected_amount,
    (
      l.status = 'active'
      and pc.penalty_id is null
      and (select public.business_date()) >= b.final_due_date + l.grace_period_days_applied::integer + 1
      and basis.basis_amount > 0
      and (basis.basis_amount * l.penalty_rate_bps_applied + 5000) / 10000 > 0
    ) as penalty_eligible
) pending on true;

comment on view public.loan_delinquency is
  'Derived delinquency position of every disbursed loan, as at today in the business timezone: arrears, due today, current due, lateness, expiry, grace, penalty state and one operational status. Nothing here is stored, so there is no delinquency state any role can edit. Phase 18 restructured the CTEs into grouped subqueries so a one-loan read is an index lookup rather than a whole-book computation; no figure changed. The legacy cutover added the grace test to the grace_period branch, which had relied on expired_unpaid catching every past-grace loan first — true only while every loan carried a penalty rate.';

do $$
begin
  raise notice 'grace_period now requires the business date to be inside grace. A loan past grace with no chargeable penalty reads in_arrears. No figure changed.';
end $$;

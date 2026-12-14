-- ===========================================================================
-- A withdrawn record is not the live one
--
-- ## The defect this closes
--
-- `restate_loan_agreement` withdraws a misstated agreement: it sets the old
-- loan's `status` to `restated`, records who withdrew it and why, points
-- `superseded_by_loan_id` at the corrected record, and posts a withdrawal
-- journal that takes the old receivable off the ledger (Cr 1200 against
-- Dr 3000 for an opening-position predecessor, Dr 1900 Loan Restatement
-- Clearing for a disbursed one). The general ledger is therefore correct the
-- moment the correction commits: the book carries one receivable, not two.
--
-- The reporting views never learned the new status. Every one of them was
-- written before `restated` existed, so a withdrawn record keeps appearing as
-- live lending, and — because `take_on_existing_agreement` is required to
-- carry every shilling the borrower had already repaid onto the successor —
-- each of those repayments is then counted on both records.
--
-- Measured against a real restatement (an imported agreement of 293,500 with
-- 30,000 repaid, superseded by a corrected agreement of 351,000 with 60,000
-- repaid):
--
--   * `loan_portfolio_report` returned both rows, so the client's outstanding
--     summed to 554,500 where the borrower owes 291,000.
--   * `dashboard_portfolio_summary` reported `contractual_outstanding`
--     554,500, `total_collected` 90,000 against 60,000 actually received, and
--     counted the borrower's two records as two loans.
--   * `collections_today` listed the borrower twice, once for each schedule,
--     so the collection sheet asked the field for 11,000 and 10,000 on the
--     same day from the same person.
--   * `payment_register` returned the carried-over 30,000 twice — once on the
--     withdrawn record, once on its successor — and `payment_collection_totals`
--     added both into the day's takings.
--
-- None of this touches the ledger, which was right all along; it is purely
-- what the application reads back out.
--
-- ## The two rules
--
-- These are deliberately two rules and not one flag, because they answer two
-- different questions and do not always agree.
--
--   1. **A withdrawn record owes nothing.** A loan at `status = 'restated'`
--      is excluded from outstanding balances, arrears, the collection sheet
--      and portfolio totals. This holds whether or not a successor exists:
--      the withdrawal journal took the receivable off the books either way.
--
--   2. **Money is counted once.** A payment is excluded from collection
--      *totals* when its loan has `superseded_by_loan_id is not null`, because
--      `restate_loan_agreement` asserts the successor already carries every
--      shilling of it. A record withdrawn with *no* successor keeps counting:
--      no duplicate exists, and zeroing it would retroactively change a past
--      day's recorded takings.
--
-- ## What this migration does not do
--
-- It hides nothing and recomputes nothing. Per-loan detail views keep every
-- row they returned before — `loan_portfolio_report`, `payment_register`,
-- `loan_installment_coverage`, `loan_collection_schedule`, `loan_balances`
-- and `loan_obligations` are read by loan id to render a statement, and a
-- withdrawn agreement must still have a readable statement, schedule and
-- payment history for audit. Those views gain flag columns instead, so a
-- caller can label the record. It is the aggregates that filter themselves:
-- `dashboard_portfolio_summary`, `collections_today` and
-- `payment_collection_totals`.
--
-- `is_effective` on `payment_register` is left exactly as it was. Four UI
-- surfaces render it as "Posted" / "Reversed" and strike the row through; a
-- carried-over payment on a withdrawn record was posted and was not reversed,
-- and must not be shown as though an officer had reversed it. The duplicate
-- suppression goes into `effective_amount` and the three `*_collected`
-- columns, which exist precisely so that totals need no filtering at each
-- call site, plus new `is_superseded` / `loan_withdrawn` columns for display.
--
-- No function, table, column of a table or privilege is added, so the
-- security baseline, the privilege manifests and the permission catalogue are
-- untouched. The rule is a status literal written the way `loan_aging`
-- already writes one.
--
-- Every view below restates `with (security_invoker = true)`. A
-- `create or replace view` does NOT carry the old view's reloptions forward:
-- the first draft of this migration omitted the clause and silently turned
-- all nine reporting views into definer views readable past the caller's own
-- row-level policies. `npm run check:security` caught it, naming all nine as
-- unreviewed definer views. The clause is therefore not decoration here; it
-- is the thing that keeps these views reading under the caller's policies.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- payment_register
--
-- Every existing column keeps its name, type and position. `effective_amount`
-- and the three `*_collected` columns gain rule 2; `is_effective` does not.
-- ---------------------------------------------------------------------------
create or replace view public.payment_register
with (security_invoker = true)
as
  select lp.id as payment_id,
    lp.payment_number,
    lp.loan_id,
    l.loan_number,
    lp.client_id,
    c.client_number,
    c.full_name as client_name,
    c.phone as client_phone,
    lp.client_name_at_payment,
    lp.amount,
    lp.payment_method,
    lp.status,
    lp.status = 'posted'::text as is_effective,
    case
      when lp.status = 'posted'::text and l.superseded_by_loan_id is null then lp.amount
      else 0::bigint
    end as effective_amount,
    lp.received_at,
    public.payment_business_date(lp.received_at) as business_date,
    lp.recorded_by,
    lp.recorded_by_label,
    lp.external_reference,
    lp.reversed_at,
    lp.reversed_by,
    lp.reversal_reason,
    lp.outstanding_before,
    lp.outstanding_after,
    coalesce(alloc.allocated_principal, 0)::bigint as allocated_principal,
    coalesce(alloc.allocated_interest, 0)::bigint as allocated_interest,
    coalesce(alloc.allocated_penalty, 0)::bigint as allocated_penalty,
    case
      when lp.status = 'posted'::text and l.superseded_by_loan_id is null
        then coalesce(alloc.allocated_principal, 0)
      else 0
    end::bigint as principal_collected,
    case
      when lp.status = 'posted'::text and l.superseded_by_loan_id is null
        then coalesce(alloc.allocated_interest, 0)
      else 0
    end::bigint as interest_collected,
    case
      when lp.status = 'posted'::text and l.superseded_by_loan_id is null
        then coalesce(alloc.allocated_penalty, 0)
      else 0
    end::bigint as penalty_collected,
    l.branch_id,
    br.name as branch_name,
    l.loan_product_id,
    p.product_code,
    p.name as product_name,
    -- appended
    l.status as loan_status,
    (l.status = 'restated'::text) as loan_withdrawn,
    l.superseded_by_loan_id,
    (l.superseded_by_loan_id is not null) as is_superseded
   from public.loan_payments lp
     left join public.loans l on l.id = lp.loan_id
     left join public.clients c on c.id = lp.client_id
     left join public.branches br on br.id = l.branch_id
     left join public.loan_products p on p.id = l.loan_product_id
     left join ( select pa.payment_id,
            sum(pa.allocated_principal) as allocated_principal,
            sum(pa.allocated_interest) as allocated_interest,
            sum(pa.allocated_penalty) as allocated_penalty
           from public.payment_allocations pa
          group by pa.payment_id) alloc on alloc.payment_id = lp.id;

-- ---------------------------------------------------------------------------
-- payment_collection_totals
--
-- Rule 2 only: a day's takings must not count a carried-over payment twice.
-- The calendar-date expression is left as it was.
-- ---------------------------------------------------------------------------
create or replace view public.payment_collection_totals
with (security_invoker = true)
as
  select (lp.received_at at time zone cs.timezone)::date as collection_date,
    lp.payment_method,
    count(*)::integer as payment_count,
    sum(lp.amount)::bigint as total_amount
   from public.loan_payments lp
     cross join public.company_settings cs
     left join public.loans l on l.id = lp.loan_id
  where lp.status = 'posted'::text
    and cs.id = 1
    and l.superseded_by_loan_id is null
  group by ((lp.received_at at time zone cs.timezone)::date), lp.payment_method;

-- ---------------------------------------------------------------------------
-- collections_today
--
-- Rule 1: a withdrawn record's schedule is not collected today.
-- ---------------------------------------------------------------------------
create or replace view public.collections_today
with (security_invoker = true)
as
  with today as (
         select public.business_date() as business_date
        ), covered_before as (
         select pa.installment_id,
            sum(pa.allocated_amount) as allocated
           from public.payment_allocations pa
             join public.loan_payments lp on lp.id = pa.payment_id
             cross join today t_1
          where lp.status = 'posted'::text and pa.installment_id is not null
            and public.payment_business_date(lp.received_at) < t_1.business_date
          group by pa.installment_id
        ), due as (
         select li.loan_id,
            li.id as installment_id,
            li.installment_number,
            li.due_date,
            li.expected_amount,
            coalesce(cb.allocated, 0)::bigint as covered_before_today
           from public.loan_installments li
             cross join today t_1
             left join covered_before cb on cb.installment_id = li.id
          where li.due_date = t_1.business_date
        ), paid_today as (
         select lp.loan_id,
            sum(lp.amount)::bigint as collected_today,
            count(*)::integer as payments_today
           from public.loan_payments lp
             cross join today t_1
          where lp.status = 'posted'::text
            and public.payment_business_date(lp.received_at) = t_1.business_date
          group by lp.loan_id
        )
 select d.loan_id,
    l.loan_number,
    l.status as loan_status,
    l.client_id,
    c.client_number,
    c.full_name as client_name,
    c.phone as client_phone,
    t.business_date,
    d.installment_id,
    d.installment_number,
    d.expected_amount as scheduled_amount,
    d.expected_amount - d.covered_before_today as expected_today,
    coalesce(pt.collected_today, 0::bigint) as collected_today,
    coalesce(pt.payments_today, 0) as payments_today,
    dq.due_today_amount as remaining_today,
    dq.arrears_amount,
    dq.current_due,
    dq.total_outstanding,
    dq.days_past_due,
    dq.missed_installment_count,
    dq.delinquency_state,
        case
            when dq.due_today_amount = 0 then 'paid'::text
            when coalesce(pt.collected_today, 0::bigint) > 0 then 'part_paid'::text
            else 'unpaid'::text
        end as collection_status
   from due d
     join public.loans l on l.id = d.loan_id
     join public.loan_delinquency dq on dq.loan_id = d.loan_id
     cross join today t
     left join public.clients c on c.id = l.client_id
     left join paid_today pt on pt.loan_id = d.loan_id
  where d.expected_amount > d.covered_before_today
    and l.status <> 'restated'::text;

-- ---------------------------------------------------------------------------
-- loan_installment_coverage
--
-- Every row kept; the loan's status is exposed so callers reading a date
-- range across loans can exclude withdrawn schedules.
-- ---------------------------------------------------------------------------
create or replace view public.loan_installment_coverage
with (security_invoker = true)
as
  select li.id as installment_id,
    li.loan_id,
    li.loan_period_id,
    li.loan_period_number,
    li.installment_number,
    li.due_date,
    li.expected_amount,
    li.scheduled_principal,
    li.scheduled_interest,
    coalesce(posted.allocated_amount, 0)::bigint as allocated_amount,
    coalesce(posted.allocated_principal, 0)::bigint as allocated_principal,
    coalesce(posted.allocated_interest, 0)::bigint as allocated_interest,
    (li.expected_amount - coalesce(posted.allocated_amount, 0))::bigint as remaining_amount,
    (li.scheduled_principal - coalesce(posted.allocated_principal, 0))::bigint as remaining_principal,
    (li.scheduled_interest - coalesce(posted.allocated_interest, 0))::bigint as remaining_interest,
    -- appended
    l.status as loan_status,
    (l.status = 'restated'::text) as loan_withdrawn
   from public.loan_installments li
     join public.loans l on l.id = li.loan_id
     left join lateral ( select sum(pa.allocated_amount) as allocated_amount,
            sum(pa.allocated_principal) as allocated_principal,
            sum(pa.allocated_interest) as allocated_interest
           from public.payment_allocations pa
             join public.loan_payments lp on lp.id = pa.payment_id
          where pa.installment_id = li.id and lp.status = 'posted'::text) posted on true;

-- ---------------------------------------------------------------------------
-- loan_collection_schedule
--
-- Every row kept; the withdrawn flag is carried through.
-- ---------------------------------------------------------------------------
create or replace view public.loan_collection_schedule
with (security_invoker = true)
as
  select c.loan_id,
    l.loan_number,
    l.client_id,
    l.branch_id,
    l.status as loan_status,
    c.installment_id,
    c.installment_number,
    c.due_date as original_due_date,
    c.expected_amount,
    c.scheduled_principal,
    c.scheduled_interest,
    c.allocated_amount,
    c.remaining_amount,
    c.remaining_principal,
    c.remaining_interest,
    coalesce(( select max(cf.carried_to_period) as max
           from public.loan_installment_carry_forwards cf
          where cf.installment_id = c.installment_id),
          date_trunc('month'::text, c.due_date::timestamp with time zone)::date) as collection_period,
    coalesce(( select count(*) as count
           from public.loan_installment_carry_forwards cf
          where cf.installment_id = c.installment_id), 0::bigint)::integer as carry_forward_count,
    greatest(public.business_date() - c.due_date, 0) as days_past_due,
    -- appended
    (l.status = 'restated'::text) as loan_withdrawn
   from public.loan_installment_coverage c
     join public.loans l on l.id = c.loan_id;

-- ---------------------------------------------------------------------------
-- loan_portfolio_report
--
-- Every row kept — a withdrawn agreement must still render a statement. The
-- restatement trail is exposed so a caller can label the record and link it
-- to the agreement on either side of the correction.
-- ---------------------------------------------------------------------------
create or replace view public.loan_portfolio_report
with (security_invoker = true)
as
  select l.id as loan_id,
    l.loan_number,
    l.client_id,
    c.client_number,
    c.full_name as client_name,
    c.phone as client_phone,
    c.status as client_status,
    snap.full_name as client_name_at_origination,
    snap.phone as client_phone_at_origination,
    l.status as loan_status,
    l.principal_amount,
    l.interest_rate_bps,
    l.interest_method,
    l.loan_term_months,
    l.repayment_frequency,
    l.total_interest as contractual_interest,
    l.total_expected_repayment,
    l.grace_period_days_applied,
    l.penalty_rate_bps_applied,
    l.proposed_disbursement_date,
    l.disbursed_at,
    l.cleared_at,
    l.cancelled_at,
    l.created_at,
    b.scheduled_total,
    b.total_paid,
    b.principal_paid,
    b.interest_paid,
    b.contractual_outstanding,
    b.principal_remaining,
    b.interest_remaining,
    b.penalty_assessed,
    b.penalty_paid,
    b.penalty_remaining,
    b.total_outstanding,
    b.total_collected,
    b.fully_repaid,
    b.posted_payment_total,
    b.posted_payment_count,
    b.reversed_payment_count,
    b.last_payment_at,
    dq.scheduled_completion_date,
    dq.installment_count,
    dq.first_due_date,
    dq.arrears_amount,
    dq.due_today_amount,
    dq.current_due,
    dq.missed_installment_count,
    dq.days_past_due,
    dq.oldest_unpaid_due_date,
    dq.oldest_past_due_date,
    dq.grace_end_date,
    dq.penalty_effective_date,
    dq.within_grace_period,
    dq.penalty_applied,
    dq.penalty_eligible,
    dq.penalty_projected_amount,
    dq.delinquency_state,
    -- appended
    (l.status = 'restated'::text) as is_withdrawn,
    l.restated_at,
    l.restated_by,
    l.restatement_reason,
    l.superseded_by_loan_id,
    sup.loan_number as superseded_by_loan_number,
    prior.id as supersedes_loan_id,
    prior.loan_number as supersedes_loan_number
   from public.loans l
     left join public.clients c on c.id = l.client_id
     left join public.loan_client_snapshots snap on snap.loan_id = l.id
     left join public.loan_balances b on b.loan_id = l.id
     left join public.loan_delinquency dq on dq.loan_id = l.id
     left join public.loans sup on sup.id = l.superseded_by_loan_id
     left join public.loans prior on prior.superseded_by_loan_id = l.id;

-- ---------------------------------------------------------------------------
-- dashboard_portfolio_summary
--
-- Rule 1 across every money total, plus a count of withdrawn records so the
-- figure is visible rather than silently absent.
-- ---------------------------------------------------------------------------
create or replace view public.dashboard_portfolio_summary
with (security_invoker = true)
as
  select public.business_date() as business_date,
    cl.total_clients,
    cl.active_clients,
    cl.inactive_clients,
    cl.suspended_clients,
    cl.blacklisted_clients,
    cl.archived_clients,
    cl.clients_with_active_loan,
    ln.loans_total,
    ln.loans_draft,
    ln.loans_pending_approval,
    ln.loans_approved,
    ln.loans_active,
    ln.loans_cleared,
    ln.loans_cancelled,
    ln.principal_disbursed,
    ln.contractual_interest,
    ln.contractual_expected,
    bal.total_paid as contract_collected,
    bal.principal_paid as principal_collected,
    bal.interest_paid as interest_collected,
    bal.penalty_paid as penalty_collected,
    bal.total_collected,
    bal.posted_payment_total,
    bal.contractual_outstanding,
    bal.principal_remaining as principal_outstanding,
    bal.interest_remaining as interest_outstanding,
    bal.penalty_assessed,
    bal.penalty_remaining as penalty_outstanding,
    bal.total_outstanding,
    coalesce(dq.loans_with_schedule, 0) as loans_with_schedule,
    coalesce(dq.loans_state_current, 0) as loans_state_current,
    coalesce(dq.loans_state_due_today, 0) as loans_state_due_today,
    coalesce(dq.loans_state_in_arrears, 0) as loans_state_in_arrears,
    coalesce(dq.loans_state_grace_period, 0) as loans_state_grace_period,
    coalesce(dq.loans_state_expired_unpaid, 0) as loans_state_expired_unpaid,
    coalesce(dq.loans_state_penalty_due, 0) as loans_state_penalty_due,
    coalesce(dq.loans_state_cleared, 0) as loans_state_cleared,
    coalesce(dq.loans_with_arrears, 0) as loans_with_arrears,
    coalesce(dq.loans_penalised, 0) as loans_penalised,
    coalesce(dq.loans_penalty_pending, 0) as loans_penalty_pending,
    coalesce(dq.arrears_total, 0::bigint) as arrears_total,
    coalesce(dq.due_today_total, 0::bigint) as due_today_total,
    coalesce(dq.current_due_total, 0::bigint) as current_due_total,
    -- appended
    ln.loans_restated
   from ( select count(*)::integer as total_clients,
            count(*) filter (where c.status = 'active'::text)::integer as active_clients,
            count(*) filter (where c.status = 'inactive'::text)::integer as inactive_clients,
            count(*) filter (where c.status = 'suspended'::text)::integer as suspended_clients,
            count(*) filter (where c.status = 'blacklisted'::text)::integer as blacklisted_clients,
            count(*) filter (where c.status = 'archived'::text)::integer as archived_clients,
            count(*) filter (where (exists ( select 1
                   from public.loans l
                  where l.client_id = c.id and l.status = 'active'::text)))::integer as clients_with_active_loan
           from public.clients c) cl
     cross join ( select count(*)::integer as loans_total,
            count(*) filter (where l.status = 'draft'::text)::integer as loans_draft,
            count(*) filter (where l.status = 'pending_approval'::text)::integer as loans_pending_approval,
            count(*) filter (where l.status = 'approved'::text)::integer as loans_approved,
            count(*) filter (where l.status = 'active'::text)::integer as loans_active,
            count(*) filter (where l.status = 'cleared'::text)::integer as loans_cleared,
            count(*) filter (where l.status = 'cancelled'::text)::integer as loans_cancelled,
            count(*) filter (where l.status = 'restated'::text)::integer as loans_restated,
            coalesce(sum(l.principal_amount) filter (where l.disbursed_at is not null and l.status <> 'restated'::text), 0)::bigint as principal_disbursed,
            coalesce(sum(l.total_interest) filter (where l.disbursed_at is not null and l.status <> 'restated'::text), 0)::bigint as contractual_interest,
            coalesce(sum(l.total_expected_repayment) filter (where l.disbursed_at is not null and l.status <> 'restated'::text), 0)::bigint as contractual_expected
           from public.loans l) ln
     cross join ( select coalesce(sum(b.total_paid), 0)::bigint as total_paid,
            coalesce(sum(b.principal_paid), 0)::bigint as principal_paid,
            coalesce(sum(b.interest_paid), 0)::bigint as interest_paid,
            coalesce(sum(b.penalty_paid), 0)::bigint as penalty_paid,
            coalesce(sum(b.total_collected), 0)::bigint as total_collected,
            coalesce(sum(b.posted_payment_total), 0)::bigint as posted_payment_total,
            coalesce(sum(b.contractual_outstanding), 0)::bigint as contractual_outstanding,
            coalesce(sum(b.principal_remaining), 0)::bigint as principal_remaining,
            coalesce(sum(b.interest_remaining), 0)::bigint as interest_remaining,
            coalesce(sum(b.penalty_assessed), 0)::bigint as penalty_assessed,
            coalesce(sum(b.penalty_remaining), 0)::bigint as penalty_remaining,
            coalesce(sum(b.total_outstanding), 0)::bigint as total_outstanding
           from public.loan_balances b
             join public.loans bl on bl.id = b.loan_id
          where bl.status <> 'restated'::text) bal
     left join lateral ( select count(*)::integer as loans_with_schedule,
            count(*) filter (where d.delinquency_state = 'current'::text)::integer as loans_state_current,
            count(*) filter (where d.delinquency_state = 'due_today'::text)::integer as loans_state_due_today,
            count(*) filter (where d.delinquency_state = 'in_arrears'::text)::integer as loans_state_in_arrears,
            count(*) filter (where d.delinquency_state = 'grace_period'::text)::integer as loans_state_grace_period,
            count(*) filter (where d.delinquency_state = 'expired_unpaid'::text)::integer as loans_state_expired_unpaid,
            count(*) filter (where d.delinquency_state = 'penalty_due'::text)::integer as loans_state_penalty_due,
            count(*) filter (where d.delinquency_state = 'cleared'::text)::integer as loans_state_cleared,
            count(*) filter (where d.arrears_amount > 0)::integer as loans_with_arrears,
            count(*) filter (where d.penalty_applied)::integer as loans_penalised,
            count(*) filter (where d.penalty_eligible)::integer as loans_penalty_pending,
            coalesce(sum(d.arrears_amount), 0)::bigint as arrears_total,
            coalesce(sum(d.due_today_amount), 0)::bigint as due_today_total,
            coalesce(sum(d.current_due), 0)::bigint as current_due_total
           from public.loan_delinquency d
             join public.loans dl on dl.id = d.loan_id
          where dl.status <> 'restated'::text) dq on true;

-- ---------------------------------------------------------------------------
-- Grants and view ownership semantics are unchanged by CREATE OR REPLACE;
-- re-stated here as belt and braces so a replayed migration leaves the same
-- reachable surface.
-- ---------------------------------------------------------------------------
grant select on public.payment_register to authenticated;
grant select on public.payment_collection_totals to authenticated;
grant select on public.collections_today to authenticated;
grant select on public.loan_installment_coverage to authenticated;
grant select on public.loan_collection_schedule to authenticated;
grant select on public.loan_portfolio_report to authenticated;
grant select on public.dashboard_portfolio_summary to authenticated;

-- ---------------------------------------------------------------------------
-- dashboard_collection_summary / dashboard_collection_by_method
--
-- Both already take their money from `payment_register.effective_amount` and
-- `collections_today`, so the two rules above reach them without further
-- change. Their *counts* did not: they count `is_effective`, which stays true
-- for a carried-over payment because that payment was posted and was never
-- reversed. Where an agreement is restated on the same day a payment was
-- taken, the day's amount would then be right while the count of payments
-- behind it was one too many. The counts take rule 2 as well.
-- ---------------------------------------------------------------------------
create or replace view public.dashboard_collection_summary
with (security_invoker = true)
as
  select public.business_date() as business_date,
    coalesce(sheet.expected_today, 0::bigint) as expected_today,
    coalesce(sheet.remaining_today, 0::bigint) as remaining_today,
    coalesce(sheet.loans_due_today, 0) as loans_due_today,
    coalesce(sheet.clients_due_today, 0) as clients_due_today,
    coalesce(sheet.loans_settled_today, 0) as loans_settled_today,
    coalesce(reg.collected_today, 0::bigint) as collected_today,
    coalesce(reg.payments_today, 0) as payments_today,
    coalesce(reg.clients_paying_today, 0) as clients_paying_today,
    coalesce(reg.principal_collected, 0::bigint) as principal_collected,
    coalesce(reg.interest_collected, 0::bigint) as interest_collected,
    coalesce(reg.penalty_collected, 0::bigint) as penalty_collected,
    coalesce(reg.reversed_today_amount, 0::bigint) as reversed_today_amount,
    coalesce(reg.reversed_today_count, 0) as reversed_today_count
   from ( select sum(ct.expected_today)::bigint as expected_today,
            sum(ct.remaining_today)::bigint as remaining_today,
            count(*)::integer as loans_due_today,
            count(distinct ct.client_id)::integer as clients_due_today,
            count(*) filter (where ct.collection_status = 'paid'::text)::integer as loans_settled_today
           from public.collections_today ct) sheet
     cross join ( select sum(pr.effective_amount)::bigint as collected_today,
            count(*) filter (where pr.is_effective and not pr.is_superseded)::integer as payments_today,
            count(distinct pr.client_id) filter (where pr.is_effective and not pr.is_superseded)::integer as clients_paying_today,
            sum(pr.principal_collected)::bigint as principal_collected,
            sum(pr.interest_collected)::bigint as interest_collected,
            sum(pr.penalty_collected)::bigint as penalty_collected,
            coalesce(sum(pr.amount) filter (where pr.status = 'reversed'::text and public.payment_business_date(pr.reversed_at) = public.business_date()), 0)::bigint as reversed_today_amount,
            count(*) filter (where pr.status = 'reversed'::text and public.payment_business_date(pr.reversed_at) = public.business_date())::integer as reversed_today_count
           from public.payment_register pr
          where pr.business_date = public.business_date()
             or pr.status = 'reversed'::text and public.payment_business_date(pr.reversed_at) = public.business_date()) reg;

create or replace view public.dashboard_collection_by_method
with (security_invoker = true)
as
  select public.business_date() as business_date,
    pr.payment_method,
    coalesce(c.name, pr.payment_method) as method_name,
    coalesce(c.sort_order, 1000) as sort_order,
    sum(pr.effective_amount)::bigint as amount,
    count(*) filter (where pr.is_effective and not pr.is_superseded)::integer as payments
   from public.payment_register pr
     left join public.payment_channels c on c.code = pr.payment_method
  where pr.business_date = public.business_date()
  group by pr.payment_method, c.name, c.sort_order
 having sum(pr.effective_amount) <> 0;

grant select on public.dashboard_collection_summary to authenticated;
grant select on public.dashboard_collection_by_method to authenticated;

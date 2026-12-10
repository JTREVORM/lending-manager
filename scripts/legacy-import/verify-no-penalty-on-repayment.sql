-- ===========================================================================
-- The one check the previous session could not finish: a repayment on a
-- carried-over loan must not charge the borrower.
--
-- This is the defect that was found and fixed, re-proved end to end. The
-- first test repayment on an imported loan charged 86,250 — half of a 172,500
-- loan — because IL-LEGACY carries a 50% expiry penalty and an imported loan
-- is past grace on the day it is imported. `post_payment` calls
-- `ensure_penalty_applied` before it reads any balance, so the charge landed
-- the moment a collection was recorded.
--
-- Run against a cluster with the 27 rows imported. It takes a *real* signed-in
-- session, because `post_payment` derives the actor from it and refuses
-- otherwise — so this exercises the same path the Secretary's counter does.
--
--   psql -v ON_ERROR_STOP=1 -f scripts/legacy-import/verify-no-penalty-on-repayment.sql
-- ===========================================================================
\set ON_ERROR_STOP on
\pset pager off

-- --- A signed-in Secretary ------------------------------------------------
insert into auth.users (id, email)
values ('5a7c1e22-0000-4000-8000-00000000f001', 'secretary.test@example.invalid')
on conflict (id) do nothing;

insert into public.profiles (id, full_name, phone, status, branch_id, auth_user_id,
                             must_change_password)
values ('5a7c1e22-0000-4000-8000-00000000f002', 'TEST SECRETARY', '+256700000777',
        'active', (select id from public.branches order by branch_code limit 1),
        '5a7c1e22-0000-4000-8000-00000000f001', false)
on conflict (id) do nothing;

insert into public.user_roles (profile_id, role_key)
values ('5a7c1e22-0000-4000-8000-00000000f002', 'secretary_treasurer')
on conflict do nothing;

\echo ''
\echo '=== A. Before any repayment: no penalty exists on any imported loan ==='
select count(*) as penalty_rows_before from public.loan_penalties;

\echo ''
\echo '=== B. The loan that was wrongly charged 86,250 last time ==='
-- The 172,500 loan, past its grace period, which is exactly the shape that
-- produced the defect.
select d.loan_number, d.delinquency_state, d.arrears_amount, d.grace_end_date,
       d.business_date, d.penalty_rate_bps, d.penalty_eligible,
       d.penalty_projected_amount, b.total_outstanding
from public.loan_delinquency d
join public.loan_balances b on b.loan_id = d.loan_id
where d.loan_id in (select loan_id from public.legacy_loan_imports)
  and b.total_expected_repayment = 172500
  and d.business_date > d.grace_end_date
order by d.loan_number
limit 3;

-- --- Sign in and record a collection --------------------------------------
--
-- The loan is chosen BEFORE the role changes. Under `authenticated` the
-- reporting views are behind RLS, so a subquery that picks the loan would
-- return nothing and `post_payment` would be handed a null.
select d.loan_id as target_loan
from public.loan_delinquency d
join public.loan_balances b on b.loan_id = d.loan_id
where d.loan_id in (select loan_id from public.legacy_loan_imports)
  and b.total_expected_repayment = 172500
  and d.business_date > d.grace_end_date
order by d.loan_number
limit 1
\gset

select set_config('request.jwt.claim.sub', '5a7c1e22-0000-4000-8000-00000000f001', false);
set role authenticated;

\echo ''
\echo '=== C. Record a 6,000 collection on a past-grace imported loan ==='
select current_profile_id() is not null as signed_in;

select public.post_payment(
  :'target_loan'::uuid, 6000, 'cash', null,
  '5a7c1e22-0000-4000-8000-00000000f003'::uuid,
  'Penalty regression check'
) is not null as payment_recorded;

reset role;

\echo ''
\echo '=== D. THE ASSERTION: that repayment charged nothing ==='
do $$
declare
  v_penalties bigint;
begin
  select count(*) into v_penalties from public.loan_penalties;
  if v_penalties <> 0 then
    raise exception
      'FAIL: % penalty row(s) exist after a repayment on a carried-over loan. '
      'A borrower has been charged for arrears that arose before this system existed.',
      v_penalties;
  end if;
  raise notice 'PASS: 0 penalty rows after a repayment on a past-grace carried-over loan.';
end $$;

\echo ''
\echo '=== E. The repayment itself landed correctly: balance down by exactly 6,000 ==='
select l.loan_number, b.total_paid, b.principal_paid, b.interest_paid,
       b.penalty_assessed, b.total_outstanding
from public.loans l
join public.loan_balances b on b.loan_id = l.id
where l.id = (select loan_id from public.loan_payments
              where idempotency_key = '5a7c1e22-0000-4000-8000-00000000f003');

\echo ''
\echo '=== F. And it moved cash and recorded income, as a real collection must ==='
select code, balance from public.ledger_account_balances
where code in ('1200', '4100') or code like '1010-%'
order by code;

\echo ''
\echo '=== G. Nine more collections, to be sure nothing accrues over time ==='
select set_config('request.jwt.claim.sub', '5a7c1e22-0000-4000-8000-00000000f001', false);
set role authenticated;
-- Nine separate calls, each with its own idempotency key. Written as a plain
-- select rather than a DO block because psql does not interpolate a variable
-- inside a dollar-quoted body, and the loan has to come from outside the
-- authenticated role.
select count(*) as collections_recorded
from generate_series(1, 9) as g(i),
     lateral (
       select public.post_payment(
         :'target_loan'::uuid, 6000, 'cash', null,
         ('5a7c1e22-0000-4000-8000-0000000000' || lpad(g.i::text, 2, '0'))::uuid,
         'Penalty regression check ' || g.i
       ) as payment_id
     ) p;
reset role;

do $$
declare
  v_penalties bigint;
begin
  select count(*) into v_penalties from public.loan_penalties;
  if v_penalties <> 0 then
    raise exception 'FAIL: % penalty row(s) after ten collections.', v_penalties;
  end if;
  raise notice 'PASS: 0 penalty rows after ten collections on a past-grace carried-over loan.';
end $$;

select l.loan_number, b.total_paid, b.penalty_assessed, b.total_outstanding
from public.loans l join public.loan_balances b on b.loan_id = l.id
where l.id = (select loan_id from public.loan_payments
              where idempotency_key = '5a7c1e22-0000-4000-8000-00000000f003');

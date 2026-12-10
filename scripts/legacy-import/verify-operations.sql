\set ON_ERROR_STOP off
\pset pager off

-- --- A signed-in Secretary ------------------------------------------------
--
-- `post_payment` derives the actor from the session and refuses outright
-- without one, so T9 cannot run as the cluster owner. This fixture is what
-- makes T9 exercise the same path the Secretary's counter does rather than a
-- privileged shortcut. T9 reported "A payment must be recorded by a signed-in
-- member of staff" until it was added.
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

\echo '=== T6b. A fully-detailed new client registers normally ==='
select client_number, profile_incomplete, imported_from_legacy
from clients where full_name = 'Complete New Client';

\echo ''
\echo '=== T9. An imported borrower can repay immediately, through the normal path ==='
select l.loan_number, b.total_outstanding as outstanding_before
from loans l join loan_balances b on b.loan_id = l.id
where l.loan_number = 'LN260002';

-- The loan is resolved BEFORE the role changes: under `authenticated` the
-- loan table is behind RLS and a subquery here would hand post_payment a null.
select id as t9_loan from loans where loan_number = 'LN260002'
\gset

select set_config('request.jwt.claim.sub',
                  '5a7c1e22-0000-4000-8000-00000000f001', false) is not null as signed_in;
set role authenticated;
select post_payment(
  :'t9_loan'::uuid,
  6000, 'cash', null, '5a7c1e22-0000-4000-8000-00000000f0a9'::uuid,
  'First collection on the system'
) as new_payment_id;
reset role;
select l.loan_number, b.total_outstanding as outstanding_after,
       b.principal_paid, b.interest_paid
from loans l join loan_balances b on b.loan_id = l.id
where l.loan_number = 'LN260002';
\echo '--- that repayment DID move cash and DID record income, as a real one must ---'
select code, balance from ledger_account_balances where code in ('1010-BR2601','4100','1200') order by code;

\echo ''
\echo '=== T10. A new loan is refused while the profile is incomplete ==='
insert into loans (client_id, principal_amount, interest_rate_bps, interest_method,
                   loan_term_months, repayment_frequency, min_loan_amount_applied,
                   grace_period_days_applied, penalty_rate_bps_applied,
                   proposed_disbursement_date)
select c.id, 200000, 1500, 'reducing_balance_monthly', 1, 'daily', 100000, 3, 5000, current_date
from clients c where c.legacy_source_reference = 'xlsx:Sheet1:row5';

\echo ''
\echo '=== T11. The Secretary completes the profile, and the indicator clears ==='
update clients set phone='+256772123456', sex='female', date_of_birth='1991-07-15',
       occupation='Market vendor', village_area='Kibuye', district='Kampala'
where legacy_source_reference = 'xlsx:Sheet1:row5';
select client_number, profile_incomplete, imported_from_legacy,
       client_missing_details(id) as still_missing
from clients where legacy_source_reference = 'xlsx:Sheet1:row5';

\echo ''
\echo '=== T12. With the profile complete, a new loan is accepted ==='
insert into loans (client_id, principal_amount, interest_rate_bps, interest_method,
                   loan_term_months, repayment_frequency, min_loan_amount_applied,
                   grace_period_days_applied, penalty_rate_bps_applied,
                   proposed_disbursement_date)
select c.id, 200000, 1500, 'reducing_balance_monthly', 1, 'daily', 100000, 3, 5000, current_date
from clients c where c.legacy_source_reference = 'xlsx:Sheet1:row5'
returning loan_number, status;

\echo ''
\echo '=== T13. The incomplete-profile register the Secretary works from ==='
select count(*) as still_incomplete from client_incomplete_profiles;
-- Client numbers, not names: the Secretary's own screen shows the names, and
-- a verification log does not need them.
select client_number, array_length(missing_details,1) as missing_count, has_active_loan
from client_incomplete_profiles order by client_number limit 4;

\echo ''
\echo '=== T14. A carried-over loan can never be given a disbursement journal ==='
select post_disbursement_journal((select id from loans where loan_number='LN260001'));

\echo ''
\echo '=== T15. backfill_ledger_history is now safe to run ==='
select * from backfill_ledger_history();
select code, balance from ledger_account_balances where code in ('1010-BR2601','4100','1200','3000') order by code;

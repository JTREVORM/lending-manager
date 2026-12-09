\set ON_ERROR_STOP off
-- ===========================================================================
-- Guards T1-T8 for the legacy cutover.
--
-- The names passed to `import_legacy_loan` below are placeholders, not the
-- borrowers'. T2, T3 and T4 are refused at the fingerprint and reconciliation
-- checks, both of which run before the function looks a client up, so the name
-- argument is never read and a real one would only put a borrower's name in the
-- repository. Rows are identified by their source reference throughout.
-- ===========================================================================
\echo '=== T1. Re-running the whole import changes nothing (idempotency) ==='
select count(*) as clients_before, (select count(*) from loans) as loans_before,
       (select count(*) from journal_entries) as entries_before,
       (select count(*) from loan_payments) as payments_before from clients \gset
\i scripts/legacy-import/import-27-valid-rows.sql
select case when (select count(*) from clients) = :clients_before
             and (select count(*) from loans) = :loans_before
             and (select count(*) from journal_entries) = :entries_before
             and (select count(*) from loan_payments) = :payments_before
        then 'PASS: re-import inserted nothing' else 'FAIL: re-import changed the database' end as t1;

\echo ''
\echo '=== T2. Re-importing a row with CHANGED figures is refused ==='
select * from import_legacy_loan('xlsx:Sheet1:row5','HELD ROW 5','2026-10-22'::date,150000,22500,172500,6000,120000,52500);

\echo ''
\echo '=== T3. A row whose figures do not reconcile is refused (row 2 as recorded) ==='
select * from import_legacy_loan('xlsx:Sheet1:row2','HELD ROW 2','2026-10-10'::date,300000,67500,367500,6000,323500,56000);

\echo ''
\echo '=== T4. A row whose totals do not add up is refused (row 4 as recorded) ==='
select * from import_legacy_loan('xlsx:Sheet1:row4','HELD ROW 4','2026-10-22'::date,50000,150000,650000,10500,304500,345500);

\echo ''
\echo '=== T5. Registering a NEW client with missing details is still refused ==='
insert into clients (full_name, sex, phone, occupation, village_area, district)
values ('Test Partial Person','female','+256700111222','Trader','Kibuye','Kampala');

\echo ''
\echo '=== T6. A new client with every detail still registers normally ==='
insert into clients (full_name, sex, date_of_birth, phone, occupation, village_area, district)
values ('Complete New Client','female','1995-04-04','+256700111333','Trader','Kibuye','Kampala')
returning client_number, profile_incomplete, imported_from_legacy;

\echo ''
\echo '=== T7. Nobody can mark a client as a legacy import outside the import ==='
insert into clients (full_name, imported_from_legacy, legacy_source_reference)
values ('Sneaky Legacy','true','forged:1');

\echo ''
\echo '=== T8. Nobody can write an opening paid-to-date outside the import ==='
insert into loan_payments (loan_id, client_id, amount, payment_method, idempotency_key,
                           recorded_by, outstanding_before, outstanding_after,
                           client_name_at_payment, recorded_by_label, is_legacy_opening)
select l.id, l.client_id, 1000, 'cash', gen_random_uuid(),
       '96e5812f-df40-4fd3-a403-3b7f25349fa9', 100000, 99000,
       'x', 'x', true
from loans l limit 1;

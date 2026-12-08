# POLYTOS - production preflight, ready-to-run SQL

**This is the canonical SQL companion to `PRODUCTION-PREFLIGHT.md`.** That sheet
explains each check and is written as `psql` commands for a machine holding the
production credential. This file holds the same checks as **four self-contained
blocks for the Supabase Dashboard SQL Editor**, which is the access that actually
exists. Keep both: the sheet is the reasoning, this is the thing you paste.

Every block here has been executed against a throwaway database built from the 236
baseline migrations. Future sessions should reuse these blocks rather than rewriting
them, and should re-run the verification described under "Provenance" if they change
one.


**For:** Supabase Dashboard -> SQL Editor (works on a phone).
**Target project:** `lbmgfummtfqivjrjdcbx` ("polytos-management-system").
**Status:** not yet run. Every block below is **strictly read-only** - only `SELECT`,
`WITH` and catalogue reads. No block writes, creates, drops or alters anything.

Open the editor here:

https://supabase.com/dashboard/project/lbmgfummtfqivjrjdcbx/sql/new

> **Check the project ref in the address bar before you paste anything.**
> It must read `lbmgfummtfqivjrjdcbx`. The superseded project
> `fszgwemtgyrbhngajpzm` must never be the target.

---

## How to run it on a phone

1. Open the SQL Editor link above.
2. Tap the editor, paste **one whole block**, tap **Run**.
3. Screenshot the result, or use the download arrow to export CSV.
4. Send the results back to me and I will read them against the expected values.
5. Run the blocks **in order**. Stop at the first value that disagrees with the
   expected column and send it to me before going on.

Each block returns a tall, narrow `label | value` list rather than one wide row, so
it reads on a phone without sideways scrolling.

**Blocks 1, 2 and 3 are the whole preflight.** Block 4 is only needed if Block 1's
fingerprint disagrees.

### Why these queries cannot error out halfway

Production's real state has never been read. If it is not at the 236-migration
baseline, a plain query naming a missing table would abort the whole block and tell
you nothing else. Every table read below is therefore guarded: a missing object
prints `OBJECT MISSING: <name>` on its own row and the other rows still return. A
guard firing is itself a finding - tell me which one.

---

## Block 1 - migrations, schema shape, clock, company config, storage, staff
```sql
-- ===== BLOCK 1 — production state (READ ONLY) =====
with probes(ord, section, label, guard_rel, guard_proc, sql_text) as (values
 (101,'P1 migrations','applied migration count','supabase_migrations.schema_migrations',null,$q$select count(*) as v from supabase_migrations.schema_migrations$q$),
 (102,'P1 migrations','earliest version','supabase_migrations.schema_migrations',null,$q$select coalesce(min(version),'(none)') as v from supabase_migrations.schema_migrations$q$),
 (103,'P1 migrations','latest version','supabase_migrations.schema_migrations',null,$q$select coalesce(max(version),'(none)') as v from supabase_migrations.schema_migrations$q$),
 (104,'P1 migrations','ledger fingerprint (md5)','supabase_migrations.schema_migrations',null,$q$select coalesce(md5(string_agg(version,',' order by version)),'(empty)') as v from supabase_migrations.schema_migrations$q$),
 (105,'P1 migrations','applied on/after 20261203 (must be 0)','supabase_migrations.schema_migrations',null,$q$select count(*) as v from supabase_migrations.schema_migrations where version >= '20261203000100'$q$),
 (201,'P2 schema shape','public base tables',null,null,$q$select count(*) as v from information_schema.tables where table_schema='public' and table_type='BASE TABLE'$q$),
 (202,'P2 schema shape','public views',null,null,$q$select count(*) as v from information_schema.views where table_schema='public'$q$),
 (203,'P2 schema shape','public functions',null,null,$q$select count(*) as v from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'$q$),
 (204,'P2 schema shape','RLS policies',null,null,$q$select count(*) as v from pg_policies where schemaname='public'$q$),
 (205,'P2 schema shape','tables with RLS enabled',null,null,$q$select count(*) as v from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relrowsecurity$q$),
 (301,'P3 in flight','non-idle sessions (excl. this one)',null,null,$q$select count(*) as v from pg_stat_activity where datname=current_database() and state<>'idle' and pid<>pg_backend_pid()$q$),
 (302,'P3 in flight','open transactions (excl. this one)',null,null,$q$select count(*) as v from pg_stat_activity where datname=current_database() and xact_start is not null and pid<>pg_backend_pid()$q$),
 (601,'P6 company config','company_settings rows','public.company_settings',null,$q$select count(*) as v from public.company_settings$q$),
 (602,'P6 company config','configured timezone column','public.company_settings',null,$q$select coalesce(max(timezone),'(none)') as v from public.company_settings where id=1$q$),
 (603,'P6 company config','currency / locale','public.company_settings',null,$q$select coalesce(max(currency_code||' / '||locale),'(none)') as v from public.company_settings where id=1$q$),
 (604,'P6 company config','company name is set','public.company_settings',null,$q$select case when count(*)=0 then 'no row' else 'yes ('||max(length(btrim(company_name)))::text||' chars)' end as v from public.company_settings where id=1$q$),
 (901,'P9 business clock','business_timezone() [authoritative]',null,'public.business_timezone()',$q$select public.business_timezone() as v$q$),
 (902,'P9 business clock','business_date() [authoritative]',null,'public.business_date()',$q$select public.business_date()::text as v$q$),
 (903,'P9 business clock','server now() UTC',null,null,$q$select to_char(now() at time zone 'UTC','YYYY-MM-DD HH24:MI:SS') as v$q$),
 (904,'P9 business clock','UTC date',null,null,$q$select (now() at time zone 'UTC')::date::text as v$q$),
 (905,'P9 business clock','business_date = UTC date?',null,'public.business_date()',$q$select case when public.business_date() = (now() at time zone 'UTC')::date then 'yes - outside the window' else 'NO - inside the 21:00-24:00 UTC window' end as v$q$),
 (701,'P7 storage','storage buckets','storage.buckets',null,$q$select count(*) as v from storage.buckets$q$),
 (702,'P7 storage','storage objects','storage.objects',null,$q$select count(*) as v from storage.objects$q$),
 (703,'P7 storage','objects per bucket','storage.objects',null,$q$select coalesce(string_agg(b||'='||n,', ' order by b),'(none)') as v from (select coalesce(bucket_id,'(null)') b, count(*) n from storage.objects group by 1) t$q$),
 (501,'P5 identities','auth users','auth.users',null,$q$select count(*) as v from auth.users$q$),
 (502,'P5 identities','staff profiles','public.profiles',null,$q$select count(*) as v from public.profiles$q$),
 (503,'P5 identities','profiles by status','public.profiles',null,$q$select coalesce(string_agg(s||'='||n,', ' order by s),'(none)') as v from (select status s, count(*) n from public.profiles group by 1) t$q$),
 (504,'P5 identities','role grants by role','public.user_roles',null,$q$select coalesce(string_agg(r||'='||n,', ' order by r),'(none)') as v from (select role_key r, count(*) n from public.user_roles group by 1) t$q$),
 (505,'P5 identities','profiles linked to a login','public.profiles',null,$q$select count(*) as v from public.profiles where auth_user_id is not null$q$)
)
select section, label,
  case
    when guard_rel  is not null and to_regclass(guard_rel)    is null then 'OBJECT MISSING: '||guard_rel
    when guard_proc is not null and to_regprocedure(guard_proc) is null then 'FUNCTION MISSING: '||guard_proc
    else coalesce((xpath('/row/v/text()', query_to_xml(sql_text, false, true, '')))[1]::text, '(null)')
  end as value
from probes order by ord;
```

### Expected results - Block 1

| Label | Expected | If it differs |
| --- | --- | --- |
| applied migration count | **236** | Any other number: the rehearsal was run from the wrong baseline. **Stop**, run Block 4 |
| earliest version | `20261001000100` | |
| latest version | `20261129000100` | A later version means something was applied by hand. **Stop**, run Block 4 |
| ledger fingerprint (md5) | **`a724e36fd224072ed4e918556c80d77b`** | This single value proves the applied set is *exactly* the expected 236 - no gaps, no extras. If it differs, Block 4 names the rows |
| applied on/after 20261203 (must be 0) | **0** | Above 0: part of this release is already applied. **Stop** |
| public base tables | **98** | |
| public views | **73** | |
| public functions | **442** | |
| RLS policies | **144** | |
| tables with RLS enabled | **98** | Fewer than the table count means a table is unprotected. Raise before release |
| non-idle sessions | **0** ideally | Above 0 means staff are working. Do not migrate mid-shift |
| open transactions | **0** | Above 0: wait. Migrating across an open transaction is how a half-state happens |
| company_settings rows | **1** | `0` means the business has not been set up |
| configured timezone column | `Africa/Kampala` | Anything else changes what every date below means. Confirm with the client |
| currency / locale | `UGX / en-UG` | |
| business_timezone() | `Africa/Kampala` | Must agree with the settings row above |
| business_date() | today's date in Kampala | This is the authoritative business date |
| business_date = UTC date? | `yes - outside the window` | `NO - inside the ... window` is not a blocker, but prefer a window where the two agree |
| storage buckets | **6** | |
| storage objects | any number | Document photos and logos. A count only, never a path |
| auth users / staff profiles | **1 or more** | `0` for both means nobody can log in yet |
| role grants by role | should include `owner` | No `owner` grant means nobody can approve anything after go-live |

The four figures `98 / 73 / 442 / 144` are the migration count asked a second,
independent way. I measured them on a database built from the 236 baseline in this
session, not from a document.

---

## Block 2 - people, loans, repayments, capital, savings, agency, reconciliation
```sql
-- ===== BLOCK 2 — operational records, money and reconciliation (READ ONLY) =====
with probes(ord, section, label, guard_rel, sql_text) as (values
 (401,'P4 people','clients','public.clients',$q$select count(*) as v from public.clients$q$),
 (402,'P4 people','clients by status','public.clients',$q$select coalesce(string_agg(s||'='||n,', ' order by s),'(none)') as v from (select status s,count(*) n from public.clients group by 1) t$q$),
 (403,'P4 people','memberships','public.memberships',$q$select count(*) as v from public.memberships$q$),
 (404,'P4 people','memberships by status','public.memberships',$q$select coalesce(string_agg(s||'='||n,', ' order by s),'(none)') as v from (select status s,count(*) n from public.memberships group by 1) t$q$),
 (411,'P4 loans','loans','public.loans',$q$select count(*) as v from public.loans$q$),
 (412,'P4 loans','loans by status','public.loans',$q$select coalesce(string_agg(s||'='||n,', ' order by s),'(none)') as v from (select status s,count(*) n from public.loans group by 1) t$q$),
 (413,'P4 loans','principal disbursed (UGX)','public.loans',$q$select coalesce(sum(principal_amount),0)::text as v from public.loans where disbursed_at is not null$q$),
 (414,'P4 loans','total expected repayment (UGX)','public.loans',$q$select coalesce(sum(total_expected_repayment),0)::text as v from public.loans where disbursed_at is not null$q$),
 (421,'P4 repayments','loan payments','public.loan_payments',$q$select count(*) as v from public.loan_payments$q$),
 (422,'P4 repayments','payments by status','public.loan_payments',$q$select coalesce(string_agg(s||'='||n,', ' order by s),'(none)') as v from (select status s,count(*) n from public.loan_payments group by 1) t$q$),
 (423,'P4 repayments','posted payments total (UGX)','public.loan_payments',$q$select coalesce(sum(amount),0)::text as v from public.loan_payments where status='posted'$q$),
 (424,'P4 repayments','reversed payments total (UGX)','public.loan_payments',$q$select coalesce(sum(amount),0)::text as v from public.loan_payments where status='reversed'$q$),
 (425,'P4 repayments','payment allocations','public.payment_allocations',$q$select count(*) as v from public.payment_allocations$q$),
 (431,'P5 capital','capital fundings','public.capital_fundings',$q$select count(*) as v from public.capital_fundings$q$),
 (432,'P5 capital','capital by status','public.capital_fundings',$q$select coalesce(string_agg(s||'='||n,', ' order by s),'(none)') as v from (select status s,count(*) n from public.capital_fundings group by 1) t$q$),
 (433,'P5 capital','verified capital total (UGX)','public.capital_fundings',$q$select coalesce(sum(amount),0)::text as v from public.capital_fundings where status='verified'$q$),
 (441,'P5 savings','savings accounts','public.savings_accounts',$q$select count(*) as v from public.savings_accounts$q$),
 (442,'P5 savings','savings transactions','public.savings_transactions',$q$select count(*) as v from public.savings_transactions$q$),
 (443,'P5 savings','savings tx by kind','public.savings_transactions',$q$select coalesce(string_agg(k||'='||n,', ' order by k),'(none)') as v from (select kind k,count(*) n from public.savings_transactions group by 1) t$q$),
 (444,'P5 savings','net savings balance (UGX)','public.savings_transactions',$q$select coalesce(sum(signed_amount),0)::text as v from public.savings_transactions$q$),
 (451,'P5 agency','agency transactions','public.agency_transactions',$q$select count(*) as v from public.agency_transactions$q$),
 (452,'P5 agency','agency tx by status','public.agency_transactions',$q$select coalesce(string_agg(s||'='||n,', ' order by s),'(none)') as v from (select status s,count(*) n from public.agency_transactions group by 1) t$q$),
 (453,'P5 agency','posted agency principal (UGX)','public.agency_transactions',$q$select coalesce(sum(principal_amount),0)::text as v from public.agency_transactions where status='posted'$q$),
 (454,'P5 agency','posted agency commission (UGX)','public.agency_transactions',$q$select coalesce(sum(commission_amount),0)::text as v from public.agency_transactions where status='posted'$q$),
 (461,'P6 ledger','journal entries','public.journal_entries',$q$select count(*) as v from public.journal_entries$q$),
 (462,'P6 ledger','journal lines','public.journal_lines',$q$select count(*) as v from public.journal_lines$q$),
 (463,'P6 ledger','journal total debit (UGX)','public.journal_lines',$q$select coalesce(sum(debit),0)::text as v from public.journal_lines$q$),
 (464,'P6 ledger','journal total credit (UGX)','public.journal_lines',$q$select coalesce(sum(credit),0)::text as v from public.journal_lines$q$),
 (465,'P6 ledger','JOURNAL BALANCED?','public.journal_lines',$q$select case when coalesce(sum(debit),0)=coalesce(sum(credit),0) then 'YES' else 'NO - DEBIT<>CREDIT' end as v from public.journal_lines$q$),
 (466,'P6 ledger','UNBALANCED ENTRIES (must be 0)','public.journal_lines',$q$select count(*)::text as v from (select entry_id from public.journal_lines group by entry_id having sum(debit)<>sum(credit)) t$q$),
 (467,'P6 ledger','entries with no lines (must be 0)','public.journal_entries',$q$select count(*)::text as v from public.journal_entries e where not exists (select 1 from public.journal_lines l where l.entry_id=e.id)$q$),
 (468,'P6 ledger','trial balance debit (UGX)','public.trial_balance',$q$select coalesce(sum(total_debit),0)::text as v from public.trial_balance$q$),
 (469,'P6 ledger','trial balance credit (UGX)','public.trial_balance',$q$select coalesce(sum(total_credit),0)::text as v from public.trial_balance$q$),
 (470,'P6 ledger','TRIAL BALANCE BALANCED?','public.trial_balance',$q$select case when coalesce(sum(total_debit),0)=coalesce(sum(total_credit),0) then 'YES' else 'NO - DOES NOT FOOT' end as v from public.trial_balance$q$),
 (471,'P6 ledger','ledger accounts','public.ledger_accounts',$q$select count(*) as v from public.ledger_accounts$q$),
 (472,'P6 ledger','branches','public.branches',$q$select count(*) as v from public.branches$q$),
 (473,'P6 ledger','audit log rows','public.audit_log',$q$select count(*) as v from public.audit_log$q$)
)
select section, label,
  case when guard_rel is not null and to_regclass(guard_rel) is null then 'OBJECT MISSING: '||guard_rel
       else coalesce((xpath('/row/v/text()', query_to_xml(sql_text, false, true, '')))[1]::text,'(null)') end as value
from probes order by ord;
```

### Expected results - Block 2

There is **no expected row count** here: this block exists to find out what the
business actually has. What matters is the identities, not the sizes.

| Label | Expected | If it differs |
| --- | --- | --- |
| clients / loans / payments / memberships | whatever is really there | These are the records the release must preserve. Record them; release plan §4 compares them after the apply |
| **JOURNAL BALANCED?** | **`YES`** | **`NO` is a release blocker.** The book is already inconsistent - a finding to raise *before* a migration, not after |
| **UNBALANCED ENTRIES (must be 0)** | **0** | Above 0 counts journal entries that do not foot. **Stop** |
| entries with no lines (must be 0) | **0** | Above 0 is an orphaned entry |
| **TRIAL BALANCE BALANCED?** | **`YES`** | **`NO` is a release blocker** |
| journal total debit / credit | equal to each other | They must match exactly, and both must equal the trial-balance columns |
| ledger accounts | **60** | |
| branches | **1 or more** | `0` means no branch exists and nothing can be posted |
| posted vs reversed payments | reversed not greater than posted | |

This block deliberately does **not** query `public.unbalanced_entries`, which earlier
sheets asked for. **That view does not exist in the released schema** - I searched
every migration on both branches - so that command would have failed on your phone.
The balance test above computes the same thing directly from `journal_lines`.

---

## Block 3 - P8: will the four re-added CHECK constraints validate?

**This is the check most likely to stop the release, and it must be run before any
apply.** `20261208060000_the_calendar_date_is_the_business_date.sql` **drops and
re-adds four `CHECK` constraints**. PostgreSQL validates a re-added constraint
against *every existing row*: one row with a date in the business future aborts the
migration and rolls the whole transaction back.
```sql
-- ===== BLOCK 3 — P8: will the four re-added CHECK constraints validate? (READ ONLY) =====
with probes(ord, label, guard_rel, sql_text) as (values
 (0,'business_date() used for every check below','public.company_settings',$q$select public.business_date()::text as v$q$),
 (1,'loan_recovery_actions.action_date  -> rows that WOULD FAIL','public.loan_recovery_actions',$q$select count(*)::text as v from public.loan_recovery_actions where action_date > public.business_date()$q$),
 (2,'loan_collateral.valued_on  -> rows that WOULD FAIL','public.loan_collateral',$q$select count(*)::text as v from public.loan_collateral where valued_on > public.business_date()$q$),
 (3,'loan_business_details.trading_since  -> rows that WOULD FAIL','public.loan_business_details',$q$select count(*)::text as v from public.loan_business_details where trading_since is not null and trading_since > public.business_date()$q$),
 (4,'loan_salary_details.employment_started_on  -> rows that WOULD FAIL','public.loan_salary_details',$q$select count(*)::text as v from public.loan_salary_details where employment_started_on is not null and employment_started_on > public.business_date()$q$),
 (5,'the 4 constraints exist now under their exact names (expect 4)',null,$q$select count(*)::text as v from pg_constraint where conname in ('loan_recovery_actions_action_date_not_future','loan_collateral_valued_not_future','loan_business_trading_since_past','loan_salary_employment_started_past')$q$),
 (6,'which of the 4 constraint names are present',null,$q$select coalesce(string_agg(conname,', ' order by conname),'(none)') as v from pg_constraint where conname in ('loan_recovery_actions_action_date_not_future','loan_collateral_valued_not_future','loan_business_trading_since_past','loan_salary_employment_started_past')$q$)
)
select label,
  case when guard_rel is not null and to_regclass(guard_rel) is null then 'OBJECT MISSING: '||guard_rel
       when to_regprocedure('public.business_date()') is null then 'FUNCTION MISSING: public.business_date()'
       else coalesce((xpath('/row/v/text()', query_to_xml(sql_text,false,true,'')))[1]::text,'(null)') end as value
from probes order by ord;
```

### Expected results - Block 3

| Label | Expected | If it differs |
| --- | --- | --- |
| business_date() used for every check | today in Kampala | `FUNCTION MISSING` means production is **not** at the 236 baseline. Stop |
| `loan_recovery_actions.action_date` would fail | **0** | |
| `loan_collateral.valued_on` would fail | **0** | |
| `loan_business_details.trading_since` would fail | **0** | |
| `loan_salary_details.employment_started_on` would fail | **0** | |
| the 4 constraints exist now (expect 4) | **4** | |
| which constraint names are present | all four listed | |

**Any `would_fail` above 0 prevents the migration.** Those rows are real records
carrying a date in the business future. What to do with them - correct the dates, or
add the constraint `NOT VALID` and grandfather the existing rows - is your decision,
not mine. Do not migrate until it is made.

**If row 5 is not 4, that also prevents the migration.** The migration drops those
four constraints **by name, without `IF EXISTS`**. That is deliberate: if one has
been renamed or removed by hand, the migration aborts rather than quietly skipping
the correction. Rows 5 and 6 are the check that finds this first; earlier sheets did
not ask for it.

### Why this calls `business_date()` instead of inlining a timezone expression

The constraint being added is literally
`check (action_date <= public.business_date())`. `public.business_date()`
**already exists in production**: migration `20261007000200_business_date.sql` is
inside the 236 baseline, and I confirmed that none of the 22 pending migrations
redefines it, `business_timezone()` or `business_now()`. So the authoritative
function is the one the constraint will actually evaluate, and calling it is exact.

An earlier draft inlined
`(now() at time zone (select timezone from company_settings limit 1))::date` on the
belief that the function did not exist yet. That approximation is also subtly wrong:
the real `business_timezone()` reads the row `where id = 1` and falls back to
`Africa/Kampala` when the value is blank, which a bare `limit 1` does not reproduce.

---

## Block 4 - only if Block 1's fingerprint differs

Skip this if the fingerprint was `a724e36fd224072ed4e918556c80d77b`. It names the
exact versions behind a mismatch.
```sql
-- ===== BLOCK 4 — run ONLY if Block 1's fingerprint is not a724e36fd224072ed4e918556c80d77b =====
with expected as (select unnest(string_to_array('20261001000100,20261001000200,20261001000300,20261001000400,20261001000500,20261001000600,20261001000700,20261001000800,20261002000100,20261002000200,20261002000300,20261002000400,20261002000500,20261002000600,20261002000700,20261002000800,20261003000100,20261003000200,20261003000300,20261003000400,20261003000500,20261003000600,20261003000700,20261004000100,20261004000200,20261004000300,20261004000400,20261004000500,20261004000600,20261004000700,20261005000100,20261005000200,20261005000300,20261005000400,20261005000500,20261005000600,20261006000100,20261006000200,20261006000300,20261006000400,20261006000500,20261006000600,20261006000700,20261006000800,20261007000100,20261007000200,20261007000300,20261007000400,20261007000500,20261007000600,20261007000700,20261007000800,20261007000900,20261007001000,20261008000100,20261008000200,20261009000100,20261009000200,20261010000100,20261010000200,20261010000300,20261010000400,20261011000100,20261011000200,20261011000210,20261011000220,20261011000230,20261011000240,20261012000100,20261012000200,20261012000300,20261012000400,20261012000500,20261012000600,20261012000700,20261013000100,20261013000200,20261013000300,20261013000400,20261013000500,20261013000600,20261014000100,20261014000200,20261014000300,20261014000400,20261015000100,20261015000200,20261015000300,20261016000100,20261016000200,20261017000100,20261018000100,20261018000200,20261018000300,20261018000400,20261019000100,20261019000200,20261019000300,20261019000400,20261019000500,20261019000600,20261019000700,20261019000800,20261020000100,20261020000200,20261020000300,20261020000400,20261020000500,20261020000600,20261020000700,20261020000800,20261020000900,20261020001000,20261020001100,20261020001200,20261020001300,20261020001400,20261021000100,20261021000200,20261021000300,20261021000400,20261021000500,20261021000600,20261021000700,20261021000800,20261021000900,20261021001000,20261022000100,20261022000200,20261022000300,20261022000400,20261022000500,20261022000600,20261022000700,20261022000800,20261022000900,20261022001000,20261022001100,20261022001200,20261022001300,20261022001400,20261028000050,20261028000100,20261028000150,20261028000200,20261028000250,20261028000300,20261028000400,20261028000500,20261028000600,20261028000700,20261028000750,20261028000800,20261028000900,20261028001000,20261028001100,20261028001200,20261028001300,20261030115530,20261030180224,20261103000100,20261104000100,20261104000200,20261106000100,20261106000200,20261106000300,20261106000400,20261106000500,20261106000600,20261106000700,20261106000800,20261107000100,20261107000200,20261107000300,20261107000400,20261107000500,20261107000600,20261107000700,20261107000800,20261107000900,20261107001000,20261107001100,20261108000100,20261108000200,20261108000300,20261108000400,20261109000100,20261109000200,20261110000100,20261110000200,20261110000300,20261110000400,20261110000500,20261110000600,20261111000100,20261112000100,20261112000200,20261113000100,20261113000200,20261113000300,20261114000100,20261115000100,20261115000200,20261115000300,20261115000400,20261115000500,20261115000600,20261115000700,20261115000800,20261115000900,20261115001000,20261115001100,20261115001200,20261115001300,20261115001400,20261115001500,20261115001600,20261116000100,20261116000200,20261116000300,20261117000100,20261117000200,20261117000300,20261118000100,20261119000100,20261120000100,20261120000200,20261120000300,20261120000400,20261121000100,20261121000200,20261121000300,20261121000400,20261121000500,20261122000100,20261129000100,20261203000100,20261203000200,20261203000300,20261203000400,20261203000500,20261203001000,20261203002000,20261204010000,20261204020000,20261204030000,20261204120000,20261204130000,20261204140000,20261204150000,20261204160000,20261204170000,20261204180000,20261204190000,20261204200000,20261204210000,20261204220000,20261208060000',',')) as version),
pending  as (select unnest(string_to_array('20261203000100,20261203000200,20261203000300,20261203000400,20261203000500,20261203001000,20261203002000,20261204010000,20261204020000,20261204030000,20261204120000,20261204130000,20261204140000,20261204150000,20261204160000,20261204170000,20261204180000,20261204190000,20261204200000,20261204210000,20261204220000,20261208060000',',')) as version),
prod     as (select version from supabase_migrations.schema_migrations)
select 'UNEXPECTED in production - investigate, do not apply' as finding, p.version from prod p
  where not exists (select 1 from expected e where e.version = p.version)
union all
select 'MISSING from production - baseline gap', e.version from expected e
  where not exists (select 1 from pending d where d.version = e.version)
    and not exists (select 1 from prod p where p.version = e.version)
union all
select 'ALREADY APPLIED but expected to be pending', d.version from pending d
  where exists (select 1 from prod p where p.version = d.version)
order by 1, 2;
```

### Expected results - Block 4

**0 rows.** Anything returned is labelled with what it means:

| Finding | Meaning |
| --- | --- |
| `UNEXPECTED in production` | A version applied to production that exists in no migration file. Somebody applied SQL by hand, or production is ahead of the repository. **Do not apply.** Investigate first |
| `MISSING from production - baseline gap` | A baseline migration that never reached production. The rehearsal did not start where production starts, and must be re-run from the real number |
| `ALREADY APPLIED but expected to be pending` | Part of this release is already in production |

---

## What prevents the migration - the short list

Stop and tell me if **any** of these appears:

1. Block 1 fingerprint is not `a724e36fd224072ed4e918556c80d77b`, or the count is not 236.
2. Block 1 "applied on/after 20261203" above 0.
3. Block 2 `JOURNAL BALANCED?` or `TRIAL BALANCE BALANCED?` reading `NO`, or unbalanced entries above 0.
4. **Block 3: any `would_fail` above 0, or fewer than 4 constraints present.**
5. Block 4 returning any row.
6. Block 1 showing open transactions - a timing problem, not a defect: wait for a quiet window.

### Outstanding regardless of these results

**There is no recovery point.** Backups are deferred and automated backups remain
disabled by your decision, so if a migration half-applies there is no tested restore.
That is an open deployment risk and it is **not** satisfied by anything on this sheet.
This sheet is read-only; it can confirm the ground, not create a remedy.

---

## The 22 migrations this release would apply

`20261203000100` secretary_registration_capabilities ·
`20261203000200` enrolment_completes_without_status_management ·
`20261203000300` draft_abandonment_in_the_loan_guard ·
`20261203000400` witness_candidates_without_the_staff_directory ·
`20261203000500` reading_a_benefit_figure_takes_the_read_capability ·
`20261203001000` customer_online_accounts ·
`20261203002000` customer_account_login_state ·
`20261204010000` counter_prepares_a_member_loan ·
`20261204020000` membership_settings ·
`20261204030000` terms_reach_the_members_already_enrolled ·
`20261204120000` capital_cash_vouchers ·
`20261204130000` capital_register_names_its_officers ·
`20261204140000` agency_provider_registration_capability ·
`20261204150000` agency_report_views_provider_category ·
`20261204160000` agency_provider_category_registry ·
`20261204170000` payment_channel_registry ·
`20261204180000` dynamic_cash_and_collection_views ·
`20261204190000` retired_channel_refuses_new_payments ·
`20261204200000` agency_service_registry ·
`20261204210000` agency_provider_rename ·
`20261204220000` restore_bank_transfer_label ·
`20261208060000` the_calendar_date_is_the_business_date

After a successful apply the ledger fingerprint becomes
**`a6bf50cac7ab755a25e068a9e39316f9`** at **258** migrations, latest
`20261208060000`. Re-running Block 1 is how you confirm the apply landed.

---

## Provenance

Every block above was executed in this session against a throwaway PostgreSQL
database built from the 236 baseline migrations, and again against an unmigrated
database to prove the guards degrade instead of aborting. The expected figures
(236, the md5, 98/73/442/144, 60 ledger accounts, 6 buckets, P8 = 0/0/0/0, four
constraints present) are measured, not quoted. Nothing here has contacted production.

---

# Dispatching the production migration workflow — dry run first

**Do not do this yet.** These are the exact steps, prepared and not executed. The
order of authorization still stands: the SQL preflight above runs first, you read
the results, and applying migrations is a separate decision from dry-running them.

## What to dispatch from

| | |
| --- | --- |
| Workflow | **Polytos production migrations** |
| Branch (ref) to select | **`polytos-integration`** |
| Commit it now points at | `9a85e1c` — all four required gates green |
| Mode for the first run | **`dry-run`** |
| `confirm_project_ref` | **leave empty** for dry-run |
| Migration files at that ref | 258 (236 applied + 22 to apply) |

The workflow file is identical on `main` and on `polytos-integration` — I diffed
them — so selecting the integration branch changes only *which migration files* are
read, not what the workflow does.

## Steps on a phone

1. Open the repository's **Actions** tab:
   https://github.com/JTREVORM/lending-manager/actions
2. In the left-hand workflow list, tap **Polytos production migrations**.
   (If the list is collapsed on mobile, tap the filter/menu icon first.)
3. Tap the **Run workflow** button on the right.
4. In **Use workflow from**, change the branch from `main` to
   **`polytos-integration`**. This is the step that is easy to miss, and getting it
   wrong would dry-run `main`'s 236 files instead of the certified 258.
5. Leave **mode** on its default **`dry-run`**.
6. Leave **confirm_project_ref** **empty**.
7. Tap the green **Run workflow**.

Direct link to the workflow:
https://github.com/JTREVORM/lending-manager/actions/workflows/polytos-production-migrations.yml

## What a correct dry run reports

- `Mode: dry-run. Nothing will be written.`
- `Repository migrations: 258`, first `20261001000100_…`, last `20261208060000_…`
- `Remote migrations already applied: 236`
- `Migrations the dry run would apply: 22`

If "already applied" is not 236 or "would apply" is not 22, the figures disagree with
the SQL preflight and **nothing should be applied** until that is explained.

## Why the dry run is not entirely free, and should follow the SQL

The workflow's dry run is genuinely read-only in intent — the **Apply** step is
gated on `if: inputs.mode == 'apply'` and cannot run in dry-run mode. But it is the
Supabase CLI connecting to the live financial database with the owner credential,
not a `SELECT`. The previous coordinator declined to run it before a recovery point
existed, and that reasoning has not expired: **there is still no recovery point.**
One specific edge: the CLI ensures `supabase_migrations.schema_migrations` exists
before reading it. That is moot if production is at 236 — which is exactly what
Block 1 confirms. So run the SQL blocks first; they settle it with no CLI at all.

## Secrets the workflow needs

It reads `POLYTOS_SUPABASE_ACCESS_TOKEN` and `POLYTOS_SUPABASE_DB_PASSWORD` from
repository secrets. I could not list repository secrets from this environment, so I
have not confirmed they are set. The workflow fails closed with a named error if
either is missing — no partial run. If it fails that way, set them under
**Settings → Secrets and variables → Actions** and dispatch again.

## The target cannot be the wrong project

The project ref is hardcoded in the workflow's `env`, asserted against the
superseded `fszgwemtgyrbhngajpzm`, and the session pooler routes by the tenant
encoded in the username, so a connection that authenticates at all has reached
`lbmgfummtfqivjrjdcbx` and no other. `apply` additionally refuses to run unless
`confirm_project_ref` is typed as `lbmgfummtfqivjrjdcbx` exactly.

## Not authorized, and not done

- Applying migrations (`mode: apply`).
- Merging anything to `main`.
- Any Vercel production deployment.
- Merging `claude/polytos-phase-7-withdrawal-fee-ukho72` — it carries a competing
  timezone migration and was deliberately excluded.

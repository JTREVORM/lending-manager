# POLYTOS — production preflight, read-only

**Written** 7 December 2026 · **Revised** 8 December 2026 (release coordinator) · **Status:
NOT EXECUTED. Production has not been contacted.**

> **Revision of 8 December 2026 (second).** Three commands on this sheet were corrected
> after being executed for the first time. **P4** selected from
> `public.unbalanced_entries`, a view that exists in no migration on any branch — the
> command would have failed on contact; the balance test is now derived from
> `journal_lines` directly. **P5** selected `profiles.role`; `profiles` has no such
> column (roles live in `public.user_roles`), so that command would also have failed,
> and it is now a role tally plus a fingerprint that keeps staff names inside the
> database. **P8** inlined a timezone expression on the belief that
> `public.business_date()` does not exist in production yet; it does —
> `20261007000200_business_date.sql` is inside the 236 baseline and none of the 22
> pending migrations redefines it — so P8 now calls the authoritative function, and
> gains a check that the four constraints still exist under their exact names. Every
> command on this sheet has now been executed against a database built from the 236
> baseline. Mobile-ready versions, for the Supabase SQL Editor, are in
> `PRODUCTION-PREFLIGHT-SQL.md`.

> **Revision of 8 December 2026.** Two different checks were numbered `P6` and two were
> numbered `P7`, so an operator reading the sheet in order reached a different check than the
> one the readiness checklist's condition 9 pointed at. The constraint-validation check is now
> **P8** and the clock check is now **P9**; `P1`–`P7` keep the numbers they had, so every
> reference to them elsewhere stays correct. The overwrite figures in §0 were stale — they said
> 88 functions, 28 overwritten and 11 views — and are now the figures measured on the release
> checkpoint `db35a70`: **90 written, 30 overwriting a live body, 13 views replaced**. The
> count of pending migrations in §3 said 21 and is now 22. Nothing about what the commands do
> was changed.

This is the sheet to run **before** any release decision, and every command on it is
read-only. It exists because the client's order says the production database has not been
inspected during this restructuring, and because three assumptions must not be carried into
the release. `PRODUCTION-RELEASE-PLAN.md` is the full procedure; this is the part that may be
run first, on its own, to find out what is actually there.

**Nothing here may be run until the client authorizes contact with production.** No command
below writes, and none should be edited into one.

---

## 0. The three things this sheet refuses to assume

| Assumption | Why it is refused | Which check settles it |
| --- | --- | --- |
| Production holds exactly **236** migrations | The figure comes from the programme documents. The ledger has never been read. `COMBINED-MIGRATION-PLAN.md` §10 says so in terms | **P1** |
| Production holds **no operational records** | Nobody has looked. If the business has been trading, there are loans, payments and staff whose records the release must preserve | **P4**, **P5** |
| An application rollback will **reverse** the migrations | It will not. On the release checkpoint the pending set writes **90 functions — 30 of them overwriting a body that is live in production — and replaces 13 views**. `create or replace function` discards the old body. Redeploying the old application leaves the new schema in place | **P2** (sizes the exposure), **P8** (the one exposure P2 does not size), and §7 of the release plan (the recovery point) |

If **P1** returns a number other than 236, the migration rehearsal is re-run from the real
number before anything is applied. That is not a formality: the rehearsal's value is that it
started where production starts.

---

## 1. What must be in hand before the first command

### Approval

| | Needed from the client | Why |
| --- | --- | --- |
| 1 | **Authorization to contact production at all**, read-only | This sheet is blocked without it |
| 2 | **The recovery-point method**, chosen from `PRODUCTION-RELEASE-PLAN.md` §7 | A release with no approved and tested recovery point has no remedy if a migration half-applies. §7 constrains the choice: the order forbids introducing paid services |
| 3 | **Where a `pg_dump` artefact may be stored**, if that is the method | The file contains every customer's financial and personal records. It is not an email attachment |
| 4 | **Who may restore it**, and how they are reached outside working hours | |
| 5 | **A maintenance window**, and who tells the counter staff | **P3** reads what is in flight and **P9** reads the business clock; the window should not land mid-shift. (This row named `P6` before 8 December; `P6` reads the business's chosen settings, not the trading state) |
| 6 | **Separate authorization to apply migrations and to deploy** | The client's order separates software certification from deployment authorization, and so does this |

### Access and credentials

| | What | Form | Notes |
| --- | --- | --- | --- |
| 1 | `PRODUCTION_DATABASE_URL` | Postgres connection string, **read-only role preferred** | A read-only role is enough for every command here. If only the owner credential exists, say so and keep to this sheet |
| 2 | Supabase project access | Dashboard or CLI login | To confirm the project ref matches the URL, and to see the plan's backup options for §7 |
| 3 | Vercel project access | Dashboard | To read the environment variables listed in release plan §9.1 — **names and presence, never values** |
| 4 | `psql` client 16 or later | Local binary | Already present in the build container |

**No secret value is to be printed, pasted into a chat, or written to a log.** Check that a
variable is set and correctly named, never what it contains.

---

## 2. The preflight commands

Run in order. Record every output in the release record. Stop at the first surprise.

```bash
# Set once, from the client's secret store. Do not echo it.
export PRODUCTION_DATABASE_URL='...'
```

### P1 — the migration ledger, which settles the 236 question

```bash
psql "$PRODUCTION_DATABASE_URL" -c \
  "select count(*) as applied,
          min(version) as earliest,
          max(version) as latest
     from supabase_migrations.schema_migrations"
```

```bash
psql "$PRODUCTION_DATABASE_URL" -Atc \
  "select version from supabase_migrations.schema_migrations order by version" \
  > production-versions.txt
wc -l < production-versions.txt
```

Then compare against the release commit, locally:

```bash
ls supabase/migrations/*.sql | sed 's|.*/||; s|_.*||' | sort > repo-versions.txt

# In production but NOT in the repository — production has diverged. STOP.
comm -23 production-versions.txt repo-versions.txt

# In the repository but not yet applied — this is the release, and its length
# is the number to compare against the expected 22. It was 21 until the
# business-date correction (20261208060000) was added; if a sheet elsewhere
# still says 21, this is the newer number.
comm -13 production-versions.txt repo-versions.txt | tee pending.txt | wc -l
```

| Outcome | Meaning |
| --- | --- |
| First `comm` prints **nothing** | Production is an ancestor of the release. Proceed |
| First `comm` prints **anything** | Somebody applied a migration by hand, or production is ahead. **Stop and investigate** |
| Second `comm` prints **22** lines | Matches this head's expectation |
| Second `comm` prints any other number | The baseline is not 236. Re-run the rehearsal from the real number before proceeding |

### P2 — how much of the schema the migrations will overwrite

Read-only, and it sizes the exposure the third assumption gets wrong.

```bash
psql "$PRODUCTION_DATABASE_URL" -c \
  "select
     (select count(*) from information_schema.tables
       where table_schema='public' and table_type='BASE TABLE') as tables,
     (select count(*) from information_schema.views
       where table_schema='public') as views,
     (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
       where n.nspname='public') as functions,
     (select count(*) from pg_policies where schemaname='public') as policies"
```

For reference, measured on a 236-baseline database upgraded to this head:

| | At 236 | At 257, and again at 258 |
| --- | --- | --- |
| Base tables | 98 | 105 |
| Views | 73 | 81 |
| Functions | 442 | 502 |
| Policies | 144 | 151 |

**If production's figures do not match the 236 column, production is not at 236** — which is
P1's question answered a second way.

### P3 — is anything in flight right now

```bash
psql "$PRODUCTION_DATABASE_URL" -c \
  "select count(*) as active_queries
     from pg_stat_activity
    where datname = current_database() and state <> 'idle' and pid <> pg_backend_pid()"
```

```bash
psql "$PRODUCTION_DATABASE_URL" -c \
  "select count(*) as open_transactions
     from pg_stat_activity
    where datname = current_database() and xact_start is not null and pid <> pg_backend_pid()"
```

A migration applied while a counter is mid-transaction is how a half-state happens. The window
starts when this reads clean.

### P4 — the operational records the release must preserve

This is the assumption about an empty database, settled.

```bash
psql "$PRODUCTION_DATABASE_URL" -c \
  "select
     (select count(*) from public.clients)        as clients,
     (select count(*) from public.loans)          as loans,
     (select count(*) from public.loan_payments)  as payments,
     (select count(*) from public.profiles)       as staff_and_logins,
     (select count(*) from public.journal_entries) as journal_entries"
```

```bash
psql "$PRODUCTION_DATABASE_URL" -c \
  "select coalesce(sum(amount),0) as posted_payments
     from public.loan_payments where status = 'posted'"
```

```bash
psql "$PRODUCTION_DATABASE_URL" -c "
  select
    (select count(*) from (select entry_id from public.journal_lines
        group by entry_id having sum(debit) <> sum(credit)) t) as unbalanced_entries,
    (select count(*) from public.journal_entries e
       where not exists (select 1 from public.journal_lines l
                          where l.entry_id = e.id))           as entries_without_lines,
    (select coalesce(sum(debit),0)  from public.journal_lines) as total_debit,
    (select coalesce(sum(credit),0) from public.journal_lines) as total_credit,
    (select coalesce(sum(debit),0) = coalesce(sum(credit),0)
       from public.journal_lines)                             as journal_balanced"
```

`unbalanced_entries` must be **0**, `entries_without_lines` must be **0**, and
`journal_balanced` must be **t**. If any of the three disagrees, the book is already
inconsistent and that is a finding to raise before a release, not after.

> **Corrected 8 December 2026.** This check previously read
> `select count(*) from public.unbalanced_entries`. **That view does not exist** — it
> appears in no migration on any branch — so the command would have failed the moment
> it touched production, and the check it stands for would have been skipped rather
> than performed. The query above computes the same thing from `journal_lines`.

The same money, counted on the other side of the business, is worth reading at the same
time:

```bash
psql "$PRODUCTION_DATABASE_URL" -c "
  select
    (select count(*) from public.memberships)          as memberships,
    (select count(*) from public.savings_accounts)     as savings_accounts,
    (select coalesce(sum(signed_amount),0)
       from public.savings_transactions)               as net_savings,
    (select count(*) from public.capital_fundings)     as capital_entries,
    (select coalesce(sum(amount),0) from public.capital_fundings
      where status = 'verified')                       as verified_capital,
    (select count(*) from public.agency_transactions)  as agency_transactions,
    (select coalesce(sum(principal_amount),0) from public.agency_transactions
      where status = 'posted')                         as agency_posted_principal"
```

### P5 — the identities that must survive

```bash
psql "$PRODUCTION_DATABASE_URL" -c "
  select count(*)            as staff_profiles,
         count(auth_user_id) as with_a_login,
         coalesce(md5(string_agg(id::text || '|' || coalesce(full_name,'') || '|' || status,
                                 ',' order by id)), '(none)') as staff_fingerprint
    from public.profiles"
```

```bash
psql "$PRODUCTION_DATABASE_URL" -c "
  select role_key, count(*) as holders
    from public.user_roles group by role_key order by role_key"
```

Record `staff_fingerprint`, the two counts and the role tally. Release plan §4 re-runs the
identical query after the apply: **if the fingerprint is unchanged, every profile's id, name
and status survived** — which is the thing the comparison was for. At least one `owner`
grant must appear, or nobody can approve anything after go-live.

> **Corrected 8 December 2026.** This check previously selected `profiles.role` into a
> file. `public.profiles` **has no `role` column** — role holding is a separate table,
> `public.user_roles` — so the command would have failed on contact. It also exported
> every staff member's name to a file that then had to be stored and protected. The
> fingerprint above supports the same post-apply comparison without any name leaving
> the database, so there is no longer an artefact to safeguard.

### P6 — the settings the business has chosen

```bash
psql "$PRODUCTION_DATABASE_URL" -c \
  "select count(*) as company_settings_rows from public.company_settings"
psql "$PRODUCTION_DATABASE_URL" -c \
  "select business_timezone() as timezone, business_date() as business_date"
```

The timezone must read `Africa/Kampala`. Release plan §5 is the full comparison.

### P7 — the running build, from outside

```bash
curl -fsS https://<the-production-domain>/api/health
```

Records which commit is live before the release, so "the old application" is a SHA and not a
memory.

---

### P8 — whether the four re-added CHECK constraints will validate on production's rows

**This check is new, it is the one most likely to stop the release, and no earlier sheet asked
for it.** Read-only, and it must be run before migrations are authorized.

`20261208060000_the_calendar_date_is_the_business_date.sql` does not only replace function and
view bodies. It **drops and re-adds four `CHECK` constraints**, which is a different kind of
production exposure from everything P2 sizes: PostgreSQL validates a re-added constraint against
**every existing row**, and a single row that fails it aborts the migration and rolls the
transaction back. The constraints moved from the UTC day to the business day, so the new bound is
**a day later** than the old one — a row that satisfied the old constraint satisfies the new one,
which is why this is expected to pass. "Expected to pass" on a schema built from the repository
is not the same statement as "passes on the client's data", and this is the command that turns
one into the other.

```bash
psql "$PRODUCTION_DATABASE_URL" -c "
  select 'business_date() the checks below use' as col,
         public.business_date()::text           as would_fail
  union all
  select 'loan_recovery_actions.action_date', count(*)::text
    from public.loan_recovery_actions
   where action_date > public.business_date()
  union all
  select 'loan_collateral.valued_on', count(*)::text
    from public.loan_collateral
   where valued_on > public.business_date()
  union all
  select 'loan_business_details.trading_since', count(*)::text
    from public.loan_business_details
   where trading_since is not null
     and trading_since > public.business_date()
  union all
  select 'loan_salary_details.employment_started_on', count(*)::text
    from public.loan_salary_details
   where employment_started_on is not null
     and employment_started_on > public.business_date()"
```

The migration drops those four constraints **by name, without `if exists`**, so whether
they are still named as the migration expects is the second half of this check:

```bash
psql "$PRODUCTION_DATABASE_URL" -c "
  select count(*) as constraints_present,
         string_agg(conname, ', ' order by conname) as names
    from pg_constraint
   where conname in ('loan_recovery_actions_action_date_not_future',
                     'loan_collateral_valued_not_future',
                     'loan_business_trading_since_past',
                     'loan_salary_employment_started_past')"
```

| Outcome | Meaning |
| --- | --- |
| Every `would_fail` is **0** and `constraints_present` is **4** | The four constraints will validate. Proceed |
| Any `would_fail` is **above 0** | The migration **will abort** on that table. Stop. Those rows are real records with a date in the business future, and what to do with them is a client decision — correct the dates, or the constraint has to be added `not valid` and the existing rows grandfathered. Do not decide this unilaterally |
| `constraints_present` is **below 4** | A constraint has been renamed or dropped by hand. The migration's `drop constraint` **will abort**. Stop; find out what changed it before anything is applied |
| `business_date()` errors as undefined | Production is not at the 236 baseline. Stop and re-run **P1** |

**Both commands were run against a database built from these migrations before being written
here**, which is the only part of this sheet that has been executed anywhere. P8 returned 0, 0, 0,
0 with all four constraints present — so the SQL is valid and the expected answer is known — and
P9 returned `utc_date` and `business_date` equal, outside the window. Neither has touched
production, and neither tells anyone what production's own rows will say.

**Why the constraint names are checked at all.** Dropping them without `if exists` is
deliberate: if production's schema has diverged and a constraint has been renamed or removed by
hand, the migration aborts rather than silently skipping the correction. P1 is the check that
finds such a divergence first; the second command above is the check that catches one which
slipped past it, and it costs nothing.

> **Corrected 8 December 2026.** This check previously inlined
> `(now() at time zone coalesce((select timezone from public.company_settings limit 1),
> 'Africa/Kampala'))::date`, on the stated belief that `public.business_date()` "does not
> exist on production until the migration runs". **It does exist.**
> `20261007000200_business_date.sql` is inside the 236 baseline, and none of the 22
> pending migrations redefines `business_date()`, `business_timezone()` or
> `business_now()` — each was checked file by file. The constraint being added is
> literally `check (action_date <= public.business_date())`, so calling the authoritative
> function is what the constraint will actually evaluate, and the inlined form was not
> equivalent anyway: the real `business_timezone()` reads the settings row `where id = 1`
> and falls back to `Africa/Kampala` when the value is blank or whitespace, neither of
> which a bare `limit 1` reproduces. On a database with one settings row the two agree;
> the point is that the sheet should not depend on that.

### P9 — whether the production clock is inside the vulnerable window right now

```bash
psql "$PRODUCTION_DATABASE_URL" -c \
  "select now()                      as utc_now,
          (now() at time zone 'UTC')::date as utc_date,
          public.business_timezone()  as business_tz,
          public.business_date()      as business_date,
          public.business_date() = (now() at time zone 'UTC')::date as dates_agree"
```

If `utc_date` and `business_date` differ, the release is being run **inside** the 21:00–24:00 UTC
window the corrected defect lives in. That is not a reason to stop — the migration is what fixes
it — but P8's counts and any date the operator types during the release mean the business day,
not the host's, and the window is the worst three hours of the day to be making that distinction
by hand. Prefer a maintenance window where the two agree.

> **Corrected 8 December 2026.** This command inlined the timezone expression and read
> `current_date`, the session's date, rather than the business's. It now calls
> `public.business_timezone()` and `public.business_date()` — the same authoritative
> functions the schema itself uses — for the same reason given under P8.

---

## 3. What this sheet cannot tell anyone

- **Whether the recovery point works.** Only a restore into a scratch database and a re-run of
  P4 against the restored copy shows that. Release plan §7 asks for it, and an untested backup
  is a belief rather than a recovery point.
- **Whether the 22 migrations will succeed on production's data.** They have been proven on a
  236-baseline database built from the repository, and on a seeded book from an older baseline
  with all 28 financial figures unchanged. Production's data is not that data.
- **Whether the application behaves on production.** The acceptance evidence is from local
  stacks.

---

## 4. The order of authorization

1. The client authorizes **read-only contact**. This sheet runs. Findings are reported.
2. The client approves a **recovery-point method**, and it is taken and tested.
3. The client authorizes **applying migrations** — a separate decision from (1).
4. The client authorizes **deploying the application** — a separate decision from (3).

**Steps 3 and 4 are not covered by any authorization given so far**, and neither is step 1.

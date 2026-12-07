# POLYTOS — production preflight, read-only

**Written** 7 December 2026 · **Status: NOT EXECUTED. Production has not been contacted.**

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
| An application rollback will **reverse** the migrations | It will not. On the merged head the pending set writes **88 functions — 28 of them overwriting a body that is live in production — and replaces 11 views**. `create or replace function` discards the old body. Redeploying the old application leaves the new schema in place | **P2** (sizes the exposure), and §7 of the release plan (the recovery point) |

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
| 5 | **A maintenance window**, and who tells the counter staff | P6 reads the trading state; the window should not land mid-shift |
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
# is the number to compare against the expected 21.
comm -13 production-versions.txt repo-versions.txt | tee pending.txt | wc -l
```

| Outcome | Meaning |
| --- | --- |
| First `comm` prints **nothing** | Production is an ancestor of the release. Proceed |
| First `comm` prints **anything** | Somebody applied a migration by hand, or production is ahead. **Stop and investigate** |
| Second `comm` prints **21** lines | Matches this head's expectation |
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

| | At 236 | At 257 |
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
psql "$PRODUCTION_DATABASE_URL" -c \
  "select count(*) as unbalanced_entries from public.unbalanced_entries"
```

`unbalanced_entries` must be **0**. If it is not, the book is already inconsistent and that is
a finding to raise before a release, not after.

### P5 — the identities that must survive

```bash
psql "$PRODUCTION_DATABASE_URL" -Atc \
  "select id || '|' || coalesce(full_name,'') || '|' || coalesce(role,'')
     from public.profiles order by id" \
  > production-staff-before.txt
wc -l < production-staff-before.txt
```

Keep the file. Release plan §4 compares it after the apply. **It contains staff names: store it
where the recovery artefact is stored, not in the repository.**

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

## 3. What this sheet cannot tell anyone

- **Whether the recovery point works.** Only a restore into a scratch database and a re-run of
  P4 against the restored copy shows that. Release plan §7 asks for it, and an untested backup
  is a belief rather than a recovery point.
- **Whether the 21 migrations will succeed on production's data.** They have been proven on a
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

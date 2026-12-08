# POLYTOS — Production Release Plan

The procedure for releasing the integrated application to production. **A procedure only.**

**Prepared** 7 December 2026 · **Branch** `polytos-integration` · **Latest commit at
preparation** `ea4e2d8`

> ## Nothing in this document has been executed
>
> §5 of the accelerated acceptance order is explicit: *"Prepare the procedure only. Do not
> contact production, create backups, execute migrations or deploy."* Accordingly:
>
> - **Production was not contacted.** No host, no database, no Vercel project, no domain.
> - **No backup was created**, and none may be created until the client approves the method.
> - **No migration was applied** anywhere but local throwaway PostgreSQL clusters.
> - **Nothing was deployed.**
>
> Every figure below is read from this repository or from a local database built from it.
> Where a figure can only come from production, the step says so and says to read it first.
> **Those steps are not optional and their answers are not known.**

### Which of these commands have been tested, and which have not

A runbook whose commands fail at 2 a.m. is worse than no runbook, so every query below that
*can* be run without production was run, verbatim as written, against a local PostgreSQL 16
database built from all 251 migrations (the Phase 10 installation, `lending_phase10_e2e`).

| Step | Query | Tested |
| --- | --- | --- |
| §4 | Staff identity hashes and role assignments | **Yes — returns 5 rows.** Two column names were wrong on first writing and are corrected |
| §4 | `count(*) from auth.users` | **Yes — returns 5** |
| §5 | Settings and configuration hashes, six relations | **Yes — returns 6 rows** |
| §6 | The thirteen-line financial position | **Yes.** Debit equals credit at 31,970,000; `unbalanced_entries` 0; `loans_receivable` 150,000 equal to `principal_remaining` — the §6 invariants hold on a real book |
| §2, §3 | `supabase_migrations.schema_migrations` | **No, and it cannot be.** That table is Supabase's own migration ledger. It does not exist in the local harness, which applies migrations with `psql`. This is precisely why §2 is the first production-only read, and why its answer is unknown |
| §8 | `supabase db push` | **No.** Forbidden, and the point of §7 |
| §9, §10 | Vercel, domain, `/api/health` | **No.** Forbidden. The expected `/api/health` response is read from `app/api/health/route.ts`, not guessed |

The trial-balance columns are `debit` and `credit` on `public.journal_lines`, not
`debit_amount` and `credit_amount`. That is the kind of error this exercise exists to catch.

---

## 0. The one distinction this plan exists to make

**Redeploying an older application does not reverse a database migration.** This is the
single most dangerous assumption available during a release, and §5 asks for it to be stated
plainly, so it is stated first.

The migrations in this release are **forward-only**. There are no down migrations in
`supabase/migrations/` — the two filenames containing the word "down"
(`20261018000200_delinquency_pushdown.sql`,
`20261018000400_installment_coverage_pushdown.sql`) are pushdowns of computation, not
reversals.

What the **twenty-two** pending migrations actually do to the database, counted from the
files on the merged head `8f58905` (the figure was fifteen before Phase 7 was integrated):

| Change | Count | Reversed by redeploying the old application? |
| --- | --- | --- |
| Functions created or **replaced** | **88** | **No.** `create or replace function` overwrites the old body. The old body is gone from the database. Measured on the merged head: 88 distinct functions are written, and the catalogue grows by 60, so **28 overwrite a body that is currently live in production** |
| Views **replaced** | **11** | **No.** Same reason. 19 distinct views are written and the catalogue grows by 8 |
| Triggers dropped (and re-created) | 14 | **No** |
| Policies dropped (and re-created) | 4 | **No.** These are **RLS policies** |
| Functions dropped outright | 1 — `client_portal_account_state(uuid)` | **No.** It is gone |
| Tables created | 3 — `membership_settings`, `agency_provider_categories`, `agency_provider_category_revisions` | Not reversed, but harmless: the old application does not read them |
| Tables dropped | **0** | — |
| Columns dropped | **0** | — |

**Read the first five rows again.** An application rollback leaves a database whose
functions, views, triggers and row-level security policies are the *new* ones. The old
application would then be calling new functions with old expectations. That is not a
rollback; it is an untested third configuration.

The one migration in the whole repository that drops columns —
`20261028000100_benefit_policy_cap_mode.sql`, dropping `is_benefits_enabled` and
`is_financially_enabled` — is **number 143 of 251** and is therefore already in production.
It is not part of this release.

### What this means operationally

| If the problem is | Then the remedy is | And it is |
| --- | --- | --- |
| The new application is broken, the database is fine | Redeploy the previous Vercel deployment | **Safe, fast, reversible.** §12 |
| A migration failed part-way | Nothing — the migration is in a transaction and rolled itself back. Fix forward | **Safe.** §13 |
| A migration succeeded and is wrong | **Restore the database from the recovery point.** There is no down migration to run | **Destructive and slow.** §14. Requires the client's decision because it discards every transaction recorded after the recovery point |
| Unsure which of these it is | **Stop. Do not deploy anything further.** §13.3 | — |

An application rollback and a database recovery are therefore **not two strengths of the same
remedy.** They address different faults, and one of them loses the business's money records
since the recovery point.

---

## 1. Final release commit verification

Nothing is released from a working copy, a branch name, or "the latest".

```bash
git fetch origin --tags
git log --oneline -1 origin/polytos-integration
git status --porcelain
```

| Condition | Must be |
| --- | --- |
| `git status --porcelain` | **empty.** An uncommitted file is not in the release |
| The release commit | the exact SHA named in `RELEASE-READINESS-CHECKLIST.md`, not a branch tip read at deploy time |
| The four CI gates on that SHA | all four green — Checks, Security release rehearsal, Database security gate, Browser E2E |
| Record | the SHA, in the release record, before anything else happens |

```bash
RELEASE_SHA=$(git rev-parse origin/polytos-integration)
gh api repos/JTREVORM/lending-manager/commits/${RELEASE_SHA}/check-runs \
  --jq '.check_runs[] | "\(.name): \(.conclusion)"'
```

**A gate that is "pending" is not green.** A gate that was green on a *different* SHA says
nothing about this one.

---

## 2. Production migration inventory inspection

**This is the first step that touches production, and it is read-only.**

Supabase records applied migrations in `supabase_migrations.schema_migrations`.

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
  > /tmp/production-versions.txt
```

### What must be true before going further

| Check | Why |
| --- | --- |
| The ledger is readable | If it is not, the inventory is unknown and the release stops |
| No version in production is **absent** from the repository | A version applied to production that this repository does not contain means production has diverged. **Stop and investigate.** This is the check that catches a hotfix somebody applied by hand |
| The repository's versions are a **superset** of production's | Anything else is not a forward-only upgrade |

> **The 236 figure is not verified.** `COMBINED-MIGRATION-PLAN.md` §10 says so in terms:
> *"That is a statement about the production project's migration ledger, which was not read,
> because the authorization forbids contacting it."* The rehearsal was run from 236 because
> the programme documents say 236. **If the ledger says anything else, the rehearsal must be
> re-run from the real number before the release proceeds.**

---

## 3. Comparing local and remote migration versions

```bash
ls supabase/migrations/*.sql | xargs -n1 basename | sed 's/_.*//' | sort \
  > /tmp/repository-versions.txt

echo "In production but NOT in the repository — each one is a blocker:"
comm -23 /tmp/production-versions.txt /tmp/repository-versions.txt

echo "To be applied by this release:"
comm -13 /tmp/production-versions.txt /tmp/repository-versions.txt
```

| Figure | Value |
| --- | --- |
| Migrations in the repository at preparation | **251** |
| Migrations in the repository on the merged head `8f58905` | **257** — the tree is now at **258**, and the pending count at **22**, since the business-date correction `20261208060000` |
| Expected to be pending, if production is at 236 | **21** — the fifteen of `COMBINED-MIGRATION-PLAN.md` §4 plus Phase 7's six. Enumerated in §0 above and proven to apply in order to a 236-baseline database |
| Expected to be pending now that Phase 7 has landed | **21.** Phase 7's migrations `20261204170000`–`20261204220000` are on this branch and counted above |

**The second list is the release.** Print it, attach it to the release record, and count it.
If its length is not the number the checklist expects, the release stops and the difference
is explained before anything is applied.

---

## 4. Preserving existing staff accounts and credentials

§5 requires that existing staff accounts, their credentials and their role assignments
survive. The rehearsal measured this; production must confirm it.

### Before the apply — record, do not trust

```bash
psql "$PRODUCTION_DATABASE_URL" -Atc \
  "select p.id, md5(p.*::text) as row_hash,
          (select string_agg(ur.role_key, ',' order by ur.role_key)
             from public.user_roles ur where ur.profile_id = p.id) as roles
     from public.profiles p
    where exists (select 1 from public.user_roles ur where ur.profile_id = p.id)
    order by p.id" \
  > /tmp/staff-before.txt

wc -l /tmp/staff-before.txt
```

```bash
psql "$PRODUCTION_DATABASE_URL" -Atc \
  "select count(*) from auth.users" > /tmp/auth-users-before.txt
```

### After the apply — compare

```bash
# Re-run the identical query into /tmp/staff-after.txt, then:
diff /tmp/staff-before.txt /tmp/staff-after.txt && echo "IDENTICAL"
diff /tmp/auth-users-before.txt /tmp/auth-users-after.txt && echo "IDENTICAL"
```

**Both diffs must be empty.** A whole-row `md5` is used rather than an eyeball comparison
because "looks the same" is not the same as "is the same".

| What the rehearsal established on a local 236-baseline | Reference |
| --- | --- |
| Every profile's whole-row `md5` identical before and after | `COMBINED-MIGRATION-PLAN.md` §4 |
| Role assignments unchanged — three before, the same three after | same |
| Capabilities **added only, never removed** — `owner_admin` 129→133, `secretary_treasurer` 54→63, `manager` 96→100 | same |
| `role_permissions` identical to a fresh install — 299 rows, byte for byte | same |

**No password is read, written, compared or printed by any step above.** `auth.users` is
counted, never selected from. §11 of the acceptance order forbids modifying production
identities, and nothing here modifies one — but note that the migrations *grant capabilities*
to roles, which is a change to what existing staff may do. That is the intended effect of
the release and the client has approved the capability additions; it is listed here so it is
not discovered as a surprise.

---

## 5. Preserving existing company settings

```bash
psql "$PRODUCTION_DATABASE_URL" -Atc \
  "select 'company_settings',  count(*), md5(string_agg(c.*::text, '|' order by c.id)) from public.company_settings c
   union all
   select 'business_settings', count(*), md5(string_agg(b.*::text, '|' order by b.id)) from public.business_settings b
   union all
   select 'finance_settings',  count(*), md5(string_agg(f.*::text, '|' order by f.id)) from public.finance_settings f
   union all
   select 'loan_products',     count(*), md5(string_agg(p.*::text, '|' order by p.id)) from public.loan_products p
   union all
   select 'branches',          count(*), md5(string_agg(r.*::text, '|' order by r.id)) from public.branches r
   union all
   select 'membership_policy_versions', count(*), md5(string_agg(v.*::text, '|' order by v.id)) from public.membership_policy_versions v" \
  > /tmp/settings-before.txt
```

Re-run after and `diff`.

**One expected difference, and only one.** `20261204020000_membership_settings.sql` creates
`public.membership_settings` with a single row. On a production database that has never had
it, this table appears. Everything else must be byte-identical.

If the business has already configured membership on the current production application,
**that configuration lives in `membership_policy_versions`, not in the new table**, and the
`membership_policy_versions` hash must be unchanged. A change there is a blocker.

---

## 6. Pre-release financial reconciliation

**Take the business's financial position before the release, so that "the figures still
reconcile" has something to be true against.** This is the step that makes §12's "did we
break anything" answerable at all.

```bash
psql "$PRODUCTION_DATABASE_URL" -Atc \
  "select 'trial_balance_debit',  coalesce(sum(debit), 0)::text  from public.journal_lines
   union all select 'trial_balance_credit', coalesce(sum(credit), 0)::text from public.journal_lines
   union all select 'unbalanced_entries',   count(*)::text from (
       select je.id from public.journal_entries je
         join public.journal_lines jl on jl.entry_id = je.id
        group by je.id
       having sum(jl.debit) <> sum(jl.credit)) q
   union all select 'cash_on_hand',      coalesce(sum(balance), 0)::text from public.ledger_account_balances where code like '10%'
   union all select 'loans_receivable',  coalesce(sum(balance), 0)::text from public.ledger_account_balances where code like '1200%'
   union all select 'member_savings',    coalesce(sum(balance), 0)::text from public.ledger_account_balances where code like '2100%'
   union all select 'owner_capital',     coalesce(sum(balance), 0)::text from public.ledger_account_balances where code like '30%'
   union all select 'principal_remaining', coalesce(sum(principal_remaining), 0)::text from public.loan_balances
   union all select 'interest_remaining',  coalesce(sum(interest_remaining), 0)::text  from public.loan_balances
   union all select 'loans',    count(*)::text from public.loans
   union all select 'payments', count(*)::text from public.loan_payments
   union all select 'clients',  count(*)::text from public.clients
   union all select 'journal_entries', count(*)::text from public.journal_entries" \
  > /tmp/financial-before.txt

cat /tmp/financial-before.txt
```

| Condition | Must be |
| --- | --- |
| `trial_balance_debit` = `trial_balance_credit` | **equal.** If production does not balance *before* the release, that is a pre-existing problem and the release stops until the client decides |
| `unbalanced_entries` | **0** |
| `loans_receivable` vs `principal_remaining` | equal. `1200` holds principal only — see Phase 10 G-05. Interest reaches `4100` when received, and uncollected interest is deliberately **not** an asset |

**Print this file and keep it.** §11 compares against it, and §14 needs it to tell whether a
recovery restored the right position.

---

## 7. Backup and recovery point — subject to approval

> **NOT AUTHORIZED. Nothing in this section may be performed without the client's explicit
> approval of the method.** §5 says *"backup or recovery-point requirements subject to
> approval"*, and §11 says *"Do not introduce paid services"* — which constrains the choice.

The requirement is not "a backup". It is: **a point in time this exact database can be
returned to, taken after §6's figures were recorded and before any migration is applied.**

| Option | What it gives | What it costs | Fit |
| --- | --- | --- | --- |
| **Supabase Point-in-Time Recovery** | Restore to any second in the retention window | A **paid** add-on on most plans | Only if the client already has it. **Do not enable it** — that is introducing a paid service |
| **Supabase daily backup** | The last automatic snapshot | Included on paid plans | **Not sufficient alone.** A backup taken last night loses today's trading |
| **`pg_dump` to a file the client holds** | A complete logical copy, restorable to a new database | Free. Needs somewhere safe to put it, and it is a **file containing every customer's financial records** | **The likely answer**, with the client's agreement on where it is stored |
| **Nothing** | — | — | **Not acceptable.** §0 shows the twenty-two migrations cannot be reversed by redeploying |

### What the client must decide, before the release date

1. **Which mechanism**, from the table above.
2. **Where the artefact lives**, if it is a dump. It contains personal and financial data for
   every customer. It is not an email attachment and not a laptop's Downloads folder.
3. **Who may restore it**, and how that person is reached outside working hours.
4. **How long it is kept**, and who deletes it.
5. **Whether it has been tested.** An untested backup is a belief, not a recovery point. The
   test is: restore it into a scratch database and run §6's query against the restored copy.

**A release performed without an approved and tested recovery point is a release with no
remedy for §14.** That should be said to the client in those words.

### What the business-date correction adds to this exposure, measured

`20261208060000_the_calendar_date_is_the_business_date.sql` is the twenty-second pending
migration, and it changes the figures above by exactly four objects. Counted, not estimated:

| | Objects | Checked how |
| --- | --- | --- |
| Functions it replaces | `guarantor_candidates`, `loan_guarantors_check_eligibility` | each defined by exactly one migration at or before the 236 baseline, so each body is **live in production** |
| Views it replaces | `loan_recovery_register`, `loan_recovery_status` | the same |
| Written by any other pending migration | **none of the four** | the other twenty-one were searched for `create or replace function|view public.<name>` and none writes any of them |

So the exposure goes from 88 functions / 28 overwritten / 11 views to **90 / 30 / 13**, and not
by more. It adds **no new object of any kind**: the schema counted 105 tables, 81 views, 502
functions, 373 triggers and 151 policies at 257 and the identical five figures at 258.

**It also adds a kind of exposure this section did not previously have to describe.** The other
twenty-one migrations write bodies; this one additionally **drops and re-adds four `CHECK`
constraints**, and PostgreSQL validates a re-added constraint against every existing row. That
is the one step in the release that can fail on the client's data rather than on the schema, and
it fails by aborting — which is the safe direction, but it is a failure. `PRODUCTION-PREFLIGHT.md`
**P8** is the read-only count that settles it in advance, and it must be run before §8.

---

## 8. Safe forward-only migration execution

Only after §§1–7 are complete and the recovery point exists.

### 8.1 Announce the window

The business must not be recording money while the schema changes under it. Agree a window,
tell the staff, and confirm nobody is mid-transaction.

### 8.2 Apply

```bash
supabase link --project-ref "$PRODUCTION_PROJECT_REF"
supabase db push --dry-run
```

**Read the dry run.** It must list exactly the migrations §3 identified as pending, in
version order, and no others.

```bash
supabase db push
```

| Rule | Reason |
| --- | --- |
| **One operator, one terminal, one apply.** | Two concurrent applies against one ledger is the way to get a half-applied release |
| **Do not `--include-all`.** | It applies out-of-order versions, which is precisely what §2's divergence check exists to detect rather than paper over |
| **Capture the whole output to a file.** | It is the only record of what happened, and §13 needs it |
| **Each migration is a transaction.** | A failure rolls that migration back. The ledger shows the last one that succeeded |
| **Do not retry a failed apply without reading the error.** | §13 |

### 8.3 Confirm the ledger

```bash
psql "$PRODUCTION_DATABASE_URL" -Atc \
  "select count(*) from supabase_migrations.schema_migrations"
```

The count must be the §2 count plus the §3 pending count, exactly.

### 8.4 Immediately re-run the preservation checks

§4 and §5, after-halves. **Before deploying the application.** If staff identities or company
settings changed, the application must not be deployed on top of it.

---

## 9. Vercel deployment

The application is deployed **after** the database, because the new application calls
functions only the new schema has.

`vercel.json` restricts automatic deployment to `main`:

```json
{ "regions": ["dub1"], "git": { "deploymentEnabled": { "main": true } } }
```

### 9.0 The deployment hold, and why the recommended sequence does not need one

**Added 8 December 2026 by the release coordinator.** This subsection exists because
`deploymentEnabled.main = true` is live on `main` *and* on the release candidate, which has a
consequence no earlier version of this plan stated: **merging the release into `main` is itself
the production deployment.** It is performed by the push, it is not gated by CI, and it does not
wait for anything. Meanwhile the 22 pending migrations are applied by a *separate, manual*
workflow. So a merge performed first, out of order, puts the new application in front of the old
schema — which is the one configuration this release must never reach, because the new
application calls functions only the new schema has.

**The sequence below avoids that without holding anything, and it is the recommended one.**

`.github/workflows/polytos-production-migrations.yml` is `workflow_dispatch` only and has **no
branch guard**: `actions/checkout@v4` takes the ref it is dispatched on, and the job applies
whatever is under `supabase/migrations/` on that ref. Verified by reading the workflow. So the
migrations can be applied **from the release branch, with nothing merged to `main` at all**:

| Step | What | Where it runs | Does it deploy? |
| --- | --- | --- | --- |
| 1 | Recovery point taken and **restore-tested** — §7 | `polytos-production-backup.yml`, dispatched | no |
| 2 | Read-only preflight **P1–P9** — `PRODUCTION-PREFLIGHT.md` | read-only, see §9.0a | no |
| 3 | Migration **dry-run** | `polytos-production-migrations.yml`, `mode=dry-run`, dispatched **on the release branch** | no. Writes nothing |
| 4 | Migration **apply** — the 22 | same workflow, `mode=apply`, `confirm_project_ref` typed, **on the release branch** | no. `main` is untouched |
| 5 | Verify: ledger §8.3, identities §4, settings §5, reconciliation §6 | read-only | no |
| 6 | **Merge the release into `main`** | git push | **yes — this is the deployment** |
| 7 | Health, domain and smoke tests — §10, §11, §12 | read-only | no |

**The degraded window is between step 4 and step 6, and it is the old application against the
new schema.** It is additive in structure, but 90 function bodies are written over it — 30 of
them live — and 13 views are replaced, so it is a configuration nobody has tested. Keep it
short: have the merge ready to push before step 4 begins. It is not a safe resting place, and it
is not a place to stop for the night.

### 9.0a What is still missing to run step 2 at all

`PRODUCTION-PREFLIGHT.md` assumes an operator with `psql` and a `PRODUCTION_DATABASE_URL`. A
cloud session has neither: production's hosts do not resolve from it, direct PostgreSQL on 5432
cannot traverse an HTTPS proxy, and GitHub Actions secrets are write-only — they can be *used*
inside a workflow and never read out of one. So P1–P9 can be executed in exactly two places:

1. **A GitHub Actions job**, which is where the existing secrets already work. No such workflow
   exists yet for the preflight; one is drafted at
   `.github/workflows/polytos-production-preflight.yml` and is **not dispatched**.
2. **An operator's own machine**, with the database password out of the client's secret store.

Whichever is used, two rules hold. **No secret value is printed, echoed or logged.** And **no
personal data leaves the job**: this repository is public, and so are its Actions artifacts to
anyone who can read it, so P5's staff list must be reduced to a count and a hash inside the job
and never uploaded as names.

### 9.0b The hold mechanism, if a hold is wanted anyway

The sequence above needs no hold. A hold is still worth having as a guard against an out-of-order
merge by someone who has not read this plan, and there are three ways, in order of preference:

| Mechanism | How | Caveat |
| --- | --- | --- |
| **Do not merge** | Steps 1–5 touch `main` not at all. The hold is the absence of a merge | None. This is why it is the recommended sequence |
| **`deploymentEnabled.main = false` in the merge commit** | Carry `false` in `vercel.json` on the commit that lands on `main`, then flip it to `true` in a second commit once step 5 passes. The second commit is what deploys | **Confirm before relying on it.** It depends on Vercel reading `git.deploymentEnabled` from the incoming commit rather than from the branch's previous state. That is the documented behaviour but it has **not been tested on this project**, and being wrong about it means an unintended production deployment. Test it on a throwaway branch first, or prefer the row above |
| **Vercel dashboard** | Pause the project, or set an Ignored Build Step | Changes live Vercel settings, which §8 of the current authorization withholds. Not available yet |

**Nothing in this subsection has been applied.** `vercel.json` is unchanged on every branch, and
no Vercel setting has been touched.

### 9.1 Environment variables — verify before deploying, not after

| Variable | Notes |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Production project |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | The publishable key. Public by design |
| `NEXT_PUBLIC_APP_ENV` | `production` |
| `NEXT_PUBLIC_SITE_URL` | The real domain, with `https://` |
| `NEXT_PUBLIC_APP_VERSION` | The release SHA or version. `/api/health` reports it, which is how the running build is identified |
| `SUPABASE_SECRET_KEY` | **Secret.** Server-side only. Must never appear in a `NEXT_PUBLIC_*` name |
| `DATABASE_URL` | **Secret** |
| `LOG_LEVEL` | `info` for production |

```bash
npm run check:env
```

**Do not read a secret's value onto a screen or into a log to "check" it.** Check that it is
set and that its name is right.

### 9.2 Deploy

Merging the release commit into `main` is what deploys it. **This is the step §11 forbids
without approval** — *"Do not merge into main. Do not deploy."*

### 9.3 Watch the build

A Vercel build failure is the **safe** failure: nothing is serving the new code, and the
previous deployment is still live. The database, however, has already moved. Fix forward.

---

## 10. Production environment, domain and health verification

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://<domain>/api/health
curl -s https://<domain>/api/health
```

Expected:

```json
{ "status": "ok", "dataApi": "ok", "version": "<the release>", "environment": "production" }
```

| Check | Expected | If not |
| --- | --- | --- |
| HTTP status | **200.** The route returns **503** when degraded, so a monitor can watch the status line without parsing the body | 503 means the data API did not answer. §13 |
| `version` | the release's `NEXT_PUBLIC_APP_VERSION` | A different value means the old build is still serving. Do not proceed |
| `environment` | `production` | Anything else means the deployment has the wrong environment variables |
| `dataApi` | `ok` | The application cannot reach the database |

### Domain

| Check | How |
| --- | --- |
| The domain resolves and serves this deployment | `curl -sI https://<domain>/login` → `200` |
| TLS is valid and not near expiry | `echo \| openssl s_client -connect <domain>:443 2>/dev/null \| openssl x509 -noout -dates` |
| `http://` redirects to `https://` | `curl -sI http://<domain>` → `301`/`308` |
| `NEXT_PUBLIC_SITE_URL` matches the domain exactly | Otherwise links in the application point elsewhere |

**The health endpoint deliberately reveals nothing else** — no database host, no schema
version, no row count, no failure reason — because it is reachable without a session. Do not
add fields to it to make this step easier.

---

## 11. Post-deployment operational smoke tests

Performed **by a person, in a browser, signed in**. Each is a read or a reversible act. **None
of these creates a financial record.**

| # | Act | Must |
| --- | --- | --- |
| 1 | Open the domain, sign in as the Owner | The real login form; the dashboard loads |
| 2 | Read the dashboard figures | Agree with §6's recorded figures |
| 3 | Open the client register | Lists the existing clients; the count matches §6 |
| 4 | Open one existing client | Their record, their loans, their documents |
| 5 | Open one existing loan | Its schedule and balance, unchanged |
| 6 | Open the General Ledger | Opens, and every figure is a figure |
| 7 | Open the Trial Balance | **Balances.** Debit equals credit |
| 8 | Open the audit trail | Rows in **words**, not machine identifiers. This is F9-05, and it is the quickest check that the deployed build is the reviewed one |
| 9 | Sign in as the Secretary/Treasurer | Their own navigation, no finance screens they may not reach |
| 10 | Sign in as one existing customer, if any has a portal account | Their own records only |
| 11 | Open a membership screen | Loads rather than erroring on the new `membership_settings` table |
| 12 | Open an Agency screen | Loads. The provider categories read from the new registry |
| 13 | Sign out from each | The session ends |

**Then, and only then**, a single real transaction, agreed with the client in advance and
chosen so it is reversible: one small cash repayment on a live loan, recorded, reconciled
against the ledger, and — if the client prefers — reversed through the receipt panel, which
leaves both the payment and its reversal on the record. This is scenario F-09 of Phase 10,
performed once on production.

---

## 12. Financial verification after the release

```bash
# The identical query from §6, into /tmp/financial-after.txt
diff /tmp/financial-before.txt /tmp/financial-after.txt
```

| Line | Expected change |
| --- | --- |
| Every balance, count and total | **Identical**, if the window held and no staff member recorded anything |
| `payments`, `journal_entries` | +1 each **only** if §11's agreed transaction was performed |
| `trial_balance_debit` vs `credit` | **Equal.** Always |
| `unbalanced_entries` | **0.** Always |

**A migration must not change a financial total.** None of the twenty-two writes to a financial
table; they create functions, views, policies and seven new tables. If a total moved and no
staff member moved it, **stop and treat it as §14**, not as a discrepancy to investigate
later.

---

## 13. Failure handling

### 13.1 A migration failed

| | |
| --- | --- |
| **State** | That migration rolled back. Earlier ones are applied and committed |
| **Do** | Read the error. Read the ledger (§8.3) to see exactly how far it got. Record both |
| **Do not** | Re-run `db push` hoping it passes. Do not hand-edit the ledger. Do not apply the remaining migrations individually to "catch up" |
| **Then** | Do not deploy the application. The database is at a version the old application still understands — the schema is additive to that point — so the business can keep working on the current deployment while the failure is diagnosed |
| **Resolve** | Forward: a new migration, through CI, through the gates, as a new release |

### 13.2 The application failed to build or boot

| | |
| --- | --- |
| **State** | The previous deployment is still serving. The database has moved |
| **Do** | Leave the previous deployment in place. Confirm with §10 that it is serving and healthy |
| **Note** | The old application is now running against the new schema. The twenty-two migrations are additive in structure, but **90 functions are written (30 of them overwriting a live body) and 13 views replaced**, so this is a configuration nobody has tested. Treat it as a degraded state to be left as briefly as possible, not as a safe resting place |
| **Resolve** | Fix forward and redeploy |

### 13.3 Something is wrong and it is not clear what

**Stop.** Do not deploy, do not re-run the apply, do not restore.

| Order | Action |
| --- | --- |
| 1 | Record the time, and what was observed, in the release record |
| 2 | `curl /api/health` and record it |
| 3 | Run §6's query and `diff` it against `/tmp/financial-before.txt` |
| 4 | If the financial figures are unchanged: the money is intact. There is no emergency. Diagnose properly |
| 5 | If the financial figures have moved and no staff member moved them: **this is the one case §14 is for.** Escalate to the client before doing anything |

**An unnecessary database restore destroys more than the fault did.** That is why step 4
comes before step 5.

---

## 14. Database recovery — the last resort

> **Requires the client's explicit decision at the time, not a pre-approval.** Recovery
> discards every financial record created after the recovery point. If the business has
> traded since the release, that is real money that real customers paid.

### 14.1 Before deciding

| Question | Why it decides the answer |
| --- | --- |
| How many transactions have been recorded since the recovery point? | Each one is lost and must be re-entered from paper. If the answer is "none", recovery is cheap. If it is "a day's collections", it may be worse than the fault |
| Is the fault actually in the database? | §13.2 looks alarming and needs no recovery at all |
| Can it be fixed forward? | A wrong function can be replaced by a new migration in minutes. A wrong **row** can be corrected by an authorized reversal, which keeps the history |
| Has the recovery point been tested? | §7.5. An untested recovery point may not restore |

### 14.2 The procedure

1. **Put the application beyond reach of writes.** Recovering under live traffic produces a
   database that is neither the old state nor the new one.
2. **Capture the current state first, however broken it is.** `pg_dump` it. It is the only
   copy of the transactions that are about to be discarded, and they will have to be re-entered.
3. **Restore into a new database, not over the live one**, where the mechanism allows it. Then
   verify, then switch. Restoring over the only copy removes the ability to change your mind.
4. **Run §6's query against the restored database** and compare it to `/tmp/financial-before.txt`.
   They should match. If they do not, the restore did not land where it was supposed to.
5. **Re-check staff identities and company settings** (§4, §5) against the before-files.
6. **Only then** point the application at it, and redeploy the **previous** application — which
   now matches the restored schema. This is the one circumstance in which an application
   rollback and a database recovery belong together.
7. **Re-enter the discarded transactions** from the dump in step 2 and from paper, with the
   client's staff, and reconcile to §6's figures plus those transactions.

### 14.2a One consequence of this particular release, which recovery reintroduces

Step 6 redeploys the previous application against the restored schema, and that is right — they
match. But the restored schema is the **old** one, and the old one is the one whose four `CHECK`
constraints and two recovery views judge a business date by the UTC clock. So a recovery
performed on this release puts that defect back, deliberately and unavoidably:

> **Between 21:00 and 24:00 UTC — midnight to 03:00 in Kampala — a recovered database refuses
> every loan recovery action outright**, and the officer is told *"The loan does not satisfy the
> rules configured for it."*, which names a loan when they were recording a telephone call.

Two things follow for whoever is running the recovery.

1. **Say it to the client before recovering, not after.** It is three hours a day of a module
   they can read but not write to, and it looks like a new fault appearing during a crisis.
2. **It is fixable forward in minutes, and that has been tested rather than assumed.**
   `20261208060000_the_calendar_date_is_the_business_date.sql` applies to the restored database
   **on its own**. This was run: a database built by applying migrations 1 to 236 in order, then
   that one migration and nothing else.

   | | |
   | --- | --- |
   | The 236 baseline applied | **no error** |
   | The four constraints **at the baseline** | `action_date <= CURRENT_DATE`, `valued_on <= CURRENT_DATE`, `trading_since IS NULL OR trading_since <= CURRENT_DATE`, `employment_started_on IS NULL OR employment_started_on <= CURRENT_DATE` |
   | Applying only `20261208060000` on top | **exit 0**, and its own verification block passed |
   | The four constraints afterwards | all four `<= business_date()` |
   | Session-date expressions left anywhere in `public` | **none** |
   | Applying it a **second** time, on top of itself | **exit 0**, verification block passed again |

   That last row matters here specifically: an operator working a recovery under pressure may
   not be certain whether it has already been applied. Applying it twice is safe — every
   statement in it is `create or replace`, or a `drop constraint` of a constraint that exists
   either way.

   So re-applying that one migration after a restore removes the reintroduced defect without
   re-applying the release. Run `PRODUCTION-PREFLIGHT.md` **P8** against the restored copy
   first, because the four constraints are re-added against whatever rows the restore brought
   back.

   **This run is also the first direct confirmation that the defect exists at the believed
   production baseline.** Every statement about it until now came from the merged head. These
   four constraint definitions were read out of a database built from the *released* migrations
   alone, so if production is at 236 then production carries them. It remains a statement about
   the baseline, not about production — the baseline is still believed rather than read, and
   `PRODUCTION-PREFLIGHT.md` P1 is what settles that.

### 14.3 What recovery is not

- It is not a rollback of the release. It is a restoration of a moment.
- It does not un-apply migrations. The restored database is at the **old** version because it
  is an old copy, not because anything was reversed.
- It is not quick, and it is not quiet. Customers will notice.

---

## 15. The release record

One file, written as the release happens, kept by the client:

| Field | |
| --- | --- |
| Release commit SHA | §1 |
| The four gate conclusions on that SHA | §1 |
| Production migration count before | §2 |
| Pending migrations, listed and counted | §3 |
| Divergence check result | §2 |
| Recovery point: mechanism, location, who holds it, test result | §7 |
| `/tmp/financial-before.txt`, in full | §6 |
| Staff and settings hashes before | §4, §5 |
| Apply output, in full | §8.2 |
| Migration count after | §8.3 |
| Staff and settings hashes after, and the diff results | §8.4 |
| Deployment id and `/api/health` response | §9, §10 |
| Smoke test results, 1–13, each with who performed it | §11 |
| `/tmp/financial-after.txt` and the diff | §12 |
| Anything that went wrong, and what was done | §13 |
| Who approved the release, and when | — |

---

## 16. What this plan does not establish

- **That production is at 236.** §2 exists to find out. The rehearsal was run from 236
  because the programme documents say so, and `COMBINED-MIGRATION-PLAN.md` §10 is explicit
  that the ledger was never read.
- **That the release is ready.** That is `RELEASE-READINESS-CHECKLIST.md`, and at the time of
  writing it is not satisfied: Phase 7 is not certified, the final integration has not
  happened, and Phase 10 has been run only preliminarily.
- **That a hosted apply will succeed.** The rehearsals ran on local PostgreSQL 16 with the
  harness's Supabase shim. A hosted apply additionally involves the real `auth` and `storage`
  schemas, real roles and the real ledger.
- **That an approved recovery point exists.** §7 is a decision the client has not yet made,
  and it is the single most important outstanding item in this document.

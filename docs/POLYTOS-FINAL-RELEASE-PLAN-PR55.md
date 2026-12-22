# POLYTOS — Final release plan for PR #55 at `b2110d5`

**The supporting document a product asks for, and a guarantor whose age the business does not know.**

| | |
| --- | --- |
| Pull request | [#55](https://github.com/JTREVORM/lending-manager/pull/55), open and frozen |
| Commit | **`b2110d5c2450f2ee665ba7b3be4ea04348eac3f8`** |
| CI | 23 of 23 green (11 workflows × 2 events, plus the Vercel comment check) |
| Migrations this release applies | **2** — `20261221000100`, then `20261221000200` |
| Production, read 22 December | 283 applied, latest `20261219000100`; validator emits **27** codes |
| Written | 22 December 2026, against production as it stands today |

This plan supersedes `docs/POLYTOS-INT-COMBINED-RELEASE-DEPLOYMENT.md` on one point — the order in which the two migrations are applied — and is reconciled with the workflow that actually applies them. The runbook in the repository still describes them as two separate acts. Correcting it is a one-line repository change and the branch is frozen, so the correction is here instead; say the word once the freeze lifts and it goes into the runbook.

---

## 1. The reconciliation: both migrations go in one run

`.github/workflows/polytos-production-migrations.yml` runs **one** `supabase db push` over every pending migration:

```
supabase db push --remote="$DB_URL" --skip-vault --yes
```

No `--include-all`, no file list, no per-migration mode. Consequences, each of which changes the plan:

1. **There is no supported way to apply only `20261221000100`.** One dispatch applies both. Do not try to stage them — removing a file from the branch to split the run would break the workflow's own completeness assertion.
2. **Order inside the run is guaranteed, not hoped for.** `db push` applies files in lexicographic order, which for 14-digit timestamps is chronological. `20261221000100` creates `loan_supporting_documents_satisfied`; `20261221000200` calls it. The numbering is the dependency, which is exactly why Claude 2's migration was renumbered.
3. **The run refuses to end half-done.** After the push it re-reads the remote history and fails if the applied count is not the repository's count, then runs a second dry run and fails if any migration filename is still pending. A partial push is a red job, not a quiet half-release.
4. **A dry run first costs nothing and proves the count.** `mode: dry-run` writes nothing and reports what it would apply. Expect **2**, named.

So the deployment is three acts, not four: deploy the application, dry-run, apply. The sequencing the runbook cared about — the helper function existing before the validator that calls it — is satisfied inside act three.

### What each migration does

| | `20261221000100` | `20261221000200` |
| --- | --- | --- |
| Creates | `loan_supporting_documents_satisfied(uuid)`, revoked from the public and granted narrowly | — |
| Replaces | `validate_loan_for_approval_internal`, `loans_guard_transition` | `validate_loan_for_approval_internal` **again** |
| Alters | — | drops and re-adds `business_settings_guarantor_age_sane`, narrowing 16–80 to **18–80**; two column comments |
| Touches money | no | no |

The second replacement of the validator is the whole reason the integration exists: `create or replace` is total, so `20261221000200` carries `20261221000100`'s `supporting_documents_missing` clause verbatim. If it did not, applying both in one run would silently revert the first — which is precisely what one run makes possible, and what the census in §4.4 proves did not happen.

**The one statement validated against existing rows** is the re-added CHECK constraint. Production's `business_settings.guarantor_min_age_years` is **18** on its single row, so it validates. Asked and answered — this is the check that would otherwise abort the migration.

---

## 2. Order of operations

| | Act | Who | Reversible |
| --- | --- | --- | --- |
| **0** | **Take and verify a backup.** See §5, blocker B1. | Owner | — |
| 1 | Record the "before" state: §4 queries, run now and kept | Owner / this session | n/a |
| 2 | **Merge PR #55.** The application deploys by itself — `vercel.json` sets `git.deploymentEnabled.main: true` | Owner | by promoting the previous Vercel deployment, **but see §6** |
| 3 | Confirm the deployment is the merge commit (§4.1) | Owner | — |
| 4 | Dispatch `Polytos production migrations` with `mode: dry-run`. Expect "would apply 2", named | Owner | writes nothing |
| 5 | Dispatch it again with `mode: apply` and `confirm_project_ref: lbmgfummtfqivjrjdcbx` | Owner | **no** — forward-only |
| 6 | Run the five verification families (§4) | Owner / this session | — |
| 7 | Walk one loan through the counter: draft → document → submit → approve | Owner | — |

Act 1 before act 2, because after the merge the "before" numbers can no longer be taken.

---

## 3. What the workflow guards by itself

Worth knowing so the plan does not duplicate it: the migration workflow refuses any trigger but a manual dispatch; refuses `apply` unless the project ref is typed in full; asserts the target is not the superseded testing project `fszgwemtgyrbhngajpzm`; verifies the linked project ref; composes a session-pooler URL whose username carries the tenant, so a connection that authenticates at all has reached this project and no other; masks the URL and password; never passes `--include-seed`, so `supabase/seed.sql` cannot reach production; and uploads the before-list, dry-run, apply and after-list as an artifact kept 30 days.

---

## 4. Verification

Five families. Each is a question with an expected answer, and a wrong answer means something.

Where to run them: through this session's read-only Supabase access (ask and I will run any of them and report), or at a `psql` holding `PRODUCTION_DATABASE_URL`. Every statement below is a `SELECT`.

### 4.1 The exact production deployment SHA

**This is the one check that cannot be done from a query, and the sheet's instruction for it does not work.** `PRODUCTION-PREFLIGHT.md` P7 and the preflight workflow both say to `curl /api/health` and "record the SHA it reports". That endpoint reports `version`, and `version` is `NEXT_PUBLIC_APP_VERSION`, which `next.config.ts` inlines from `package.json` — **`0.1.0`, the same string on every commit ever built.** It identifies the application, not the build.

Nor do GitHub's deployment records answer it any more. The newest record of any kind is 13 November, and the newest `Production` record is `64ea09c` of **4 November**, under the old team URL. The Vercel project now serving this repository is a different one — `prj_wSqbiBlLbuZQNq8wGtKI7ubAkki2`, team **`polytos`** — and it writes no deployment records at all.

So the SHA has exactly one authoritative source today:

> **Vercel → team `polytos` → project `lending-manager` → Deployments → the one marked Production.** It shows the commit. Compare it to `b2110d5` (or to the merge commit, if the merge creates one).

Two supporting checks, neither a substitute:

```bash
curl -fsS https://polytos-system.app/api/health
# expect: {"status":"ok","dataApi":"ok","version":"0.1.0","environment":"production"}
# `status` and `dataApi` prove the build is alive and reaching Supabase.
# `version` proves nothing about which commit. Do not read it as the SHA.
```

and a behavioural one — open any loan application screen and look for what only this release has: the guarantor form asking its five questions, the "Save draft" wording, and a refusal sentence naming a product. That distinguishes this release from its predecessor, which is the question act 3 is really asking.

*Follow-up worth one line of code, not now:* `next.config.ts` could inline `process.env.VERCEL_GIT_COMMIT_SHA` as a `build` field on `/api/health`. Then this check becomes a `curl` and the preflight sheet's P7 becomes true. The branch is frozen, so it is not in this release.

### 4.2 Migration order

```sql
select version, name
  from supabase_migrations.schema_migrations
 where version >= '20261220000000'
 order by version;
```

**Expect exactly two rows, `20261221000100` before `20261221000200`.** A single row means the push stopped between them and the workflow should already be red; stop and read the run's artifact. No rows means nothing was applied.

```sql
select count(*) as applied, max(version) as latest
  from supabase_migrations.schema_migrations;
```

**Expect 285 and `20261221000200`.** Before: 283 and `20261219000100`.

And the two bodies, which is the real proof that the second did not revert the first:

```sql
select proname, md5(prosrc) as body_md5, length(prosrc) as bytes
  from pg_proc
 where proname in ('validate_loan_for_approval_internal',
                   'loans_guard_transition',
                   'loan_supporting_documents_satisfied')
 order by proname;
```

| Function | Expected md5 | Bytes | Today |
| --- | --- | --- | --- |
| `validate_loan_for_approval_internal` | `c6b2abad9da4f70f400d764e093501c0` | 15,144 | `0c513de782405fc08064a80f8e176219` |
| `loans_guard_transition` | `778dd9a2123e51a011fcc3913227988a` | 24,651 | `1f9cadda384151a0febb7b753515490f` |
| `loan_supporting_documents_satisfied` | `1088dcf911f4270fe0aace3f5853c11b` | 619 | absent |

These three are not guesses: they are what 285 migrations produce on an empty database **and** what a replica of production's 283 produces after applying these two. Fresh install and upgrade were proved identical in INT-2 and re-confirmed today on a rebuilt cluster.

### 4.3 Permissions

```sql
select p.proname, p.prosecdef as security_definer,
       coalesce(array_to_string(p.proconfig, ', '), '(none)') as settings,
       coalesce(array_to_string(p.proacl, ' | '), '(default: PUBLIC)') as grants
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('validate_loan_for_approval',
                     'validate_loan_for_approval_internal',
                     'loan_supporting_documents_satisfied',
                     'approve_loan')
 order by p.proname;
```

**Expect:** every one `security_definer = true` with `search_path=""`. `validate_loan_for_approval` and `approve_loan` executable by `authenticated`; `validate_loan_for_approval_internal` and the new `loan_supporting_documents_satisfied` **not** — owner and `service_role` only. A `PUBLIC` grant or a missing `search_path` on any of them is a stop.

Today, production holds exactly that shape for the three that exist (`postgres=X/postgres | service_role=X/postgres | authenticated=X/postgres` on the two wrappers, no `authenticated` on the internal one). The fourth arrives already revoked: `20261221000100` revokes it from the world before granting it.

```sql
select c.relname, c.relrowsecurity as rls_enabled,
       (select count(*) from pg_policy p where p.polrelid = c.oid) as policies
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public'
   and c.relname in ('loans','loan_documents','loan_guarantors','guarantors',
                     'client_guarantors','business_settings','loan_products')
 order by c.relname;
```

**Expect every value unchanged**, because neither migration touches a table's policies:

| Table | RLS | Policies |
| --- | --- | --- |
| `business_settings` | on | 2 |
| `client_guarantors` | on | 3 |
| `guarantors` | on | 3 |
| `loan_documents` | on | 4 |
| `loan_guarantors` | on | 4 |
| `loan_products` | on | 3 |
| `loans` | on | 3 |

Production reads exactly this today, and so does a database built from the 285 migrations — the before and the after are the same table, which is the point.

```sql
select r.key, r.rank, r.is_staff,
       (select count(*) from public.role_permissions rp where rp.role_key = r.key) as permissions
  from public.roles r order by r.rank;

select permission_key, string_agg(role_key, ', ' order by role_key) as roles
  from public.role_permissions where permission_key like 'loan%'
 group by permission_key order by permission_key;
```

**Expect, unchanged:** four roles — `client` 3, `secretary_treasurer` 63, `manager` 101, `owner_admin` 139, 306 grants in total; 9 profiles and 9 role assignments. Among the loan permissions, `loans:approve` held by `manager` and `owner_admin`, `loans:disburse` and `loans:cancel` by `owner_admin` alone, `loans:documents` by all three staff roles. Production and the repository agree on every one of these counts today.

### 4.4 All thirty refusal codes

```sql
select count(*) as codes_emitted
  from (select distinct m[1] as code
          from pg_proc p,
               regexp_matches(p.prosrc,
                 'return query[[:space:]]+select[[:space:]]+''([a-z_]+)''::text', 'g') m
         where p.proname = 'validate_loan_for_approval_internal') t;
```

**Expect 30.** Production emits **27** today. 27 + 1 (`supporting_documents_missing`) + 2 (`guarantor_age_unknown`, `guarantor_underage`) = 30, and each of the three is the reason one of the two migrations exists.

Any other number says something specific, and the earlier draft of this plan read one of them wrongly:

| Codes | What it means |
| --- | --- |
| **30** | Both rules present. What this release is for. |
| **29** | `20261221000200` landed **without carrying the document clause** — 27 plus its own two age codes. **This is the reversion the integration exists to prevent.** |
| **28** | `20261221000100` applied and `20261221000200` did not — 27 plus the document code. The workflow should already be red on its completeness check; read the run's artifact. |
| **27** | Neither applied. |

A count is a hint, not the answer: the names are the answer. Check them: 

```sql
select m[1] as code
  from pg_proc p,
       regexp_matches(p.prosrc,
         'return query[[:space:]]+select[[:space:]]+''([a-z_]+)''::text', 'g') m
 where p.proname = 'validate_loan_for_approval_internal'
 group by 1 order by 1;
```

The list must contain `supporting_documents_missing`, `guarantor_age_unknown` and `guarantor_underage`, and the application names all 30 plus one of its own, `unrecognised_refusal`, which the database deliberately never emits.

```sql
select pg_get_constraintdef(oid) as definition
  from pg_constraint where conname = 'business_settings_guarantor_age_sane';
```

**Expect** `CHECK (((guarantor_min_age_years >= 18) AND (guarantor_min_age_years <= 80)))`. Today it reads `>= 16`.

### 4.5 Financial integrity

```sql
select (select count(*) from (select entry_id from public.journal_lines
          group by entry_id having sum(debit) <> sum(credit)) t) as unbalanced_entries,
       (select count(*) from public.journal_entries e
         where not exists (select 1 from public.journal_lines l
                            where l.entry_id = e.id)) as entries_without_lines,
       (select coalesce(sum(debit),0) from public.journal_lines) as total_debits,
       (select coalesce(sum(credit),0) from public.journal_lines) as total_credits;
```

**Both counts 0, and the two totals equal.** This is the same question the preflight's P4 asks, and it is a stop condition in both directions: if it fails *before* the release the book is already wrong and the release is not the thing to do next.

**Read today, 22 December:**

| | Before |
| --- | --- |
| Unbalanced entries | 0 |
| Entries with no lines | 0 |
| Total debits | **22,564,611** |
| Total credits | **22,564,611** |
| Journal entries | 181 |

```sql
select (select count(*) from public.clients) as clients,
       (select count(*) from public.loans) as loans,
       (select count(*) from public.loan_payments) as payments,
       (select coalesce(sum(principal_amount),0) from public.loans) as principal_total,
       (select coalesce(sum(amount),0) from public.loan_payments) as payments_total,
       (select count(*) from public.loan_documents) as loan_documents,
       (select count(*) from public.guarantors) as guarantors,
       (select count(*) from public.loan_guarantors) as loan_guarantor_links,
       (select count(*) from public.capital_fundings) as capital_fundings,
       (select count(*) from public.audit_log) as audit_rows;
```

**Every figure must be identical after the release.** Neither migration writes a row; both are function and constraint definitions. Any movement here means something other than this release happened.

| clients | loans | payments | principal | payments total | documents | guarantors | links | capital | audit |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 49 | 55 | 169 | 15,270,957 | 7,671,034 | 8 | 6 | 8 | 1 | 1,183 |

And the loans the new rules could touch:

```sql
select l.id::text, l.status,
       (select count(*) from public.loan_documents d where d.loan_id = l.id) as documents,
       (select string_agg(f.failure_code, ', ')
          from public.validate_loan_for_approval(l.id) f) as refusals
  from public.loans l
 where l.status in ('draft','pending_approval')
 order by l.status;
```

**Today:** one row. A single draft, holding one document and one guarantor, already refused for `active_loan_exists` — its borrower holds an active loan, which is a rule from long before this release. **Expect the same one refusal afterwards**: the draft has its document, and no `loan_guarantors` link on production lacks a date of birth, so neither new rule adds anything to it. Nothing is awaiting approval, so no loan can be caught mid-decision by a rule that arrived while it waited.

---

## 5. Blockers

### B1 — No backup, no point-in-time recovery. **A real blocker. Nothing else on this list compares.**

The hosted project is on the free plan: no managed backups, no PITR. `polytos-production-backup.yml` has its schedule commented out — deliberately, since 30 November — so there is no automated backup, and the restore test has never passed. The recovery point is whatever was last taken by hand.

The migrations are forward-only and cannot be un-applied. **Take a backup and verify it restores before act 5.** This has been the standing condition since H1 and it is unchanged.

### B2 — The live commit cannot be verified from outside. **Medium; a workaround exists.**

§4.1. `/api/health` reports a static version, GitHub's deployment records stopped in November, and the current Vercel project writes none. The Vercel dashboard is the only authoritative answer. Not a reason to hold the release; a reason not to believe the preflight sheet's P7 as written.

### B3 — Facts in `POLYTOS-INTEGRATED-RELEASE-READINESS-AUDIT.md` §5 are stale. **Verify before relying on them.**

That audit was written on 10 December and describes a different Vercel project (`prj_1qpwIN5…`, team `mwesigwatrevorjoseph-9675s-projects`) with **no custom domain** and **auto-deploy disabled**. Today the repository deploys to `prj_wSqbiBlL…` on team `polytos`, `vercel.json` enables `main`, and the preflight workflow probes `https://polytos-system.app` — a custom domain that did not exist then. Three claims in §5 therefore need re-reading before the release: that a merge deploys nothing (it does), that there is no custom domain (there is), and Blocker B2's "every URL requires Vercel team authentication" — SSO set to `all_except_custom_domains` would no longer block a custom domain, so that blocker may already be closed. **Check the SSO setting and the Production Branch in the dashboard while you are there for §4.1.**

### B4 — The preflight workflow's expected baseline is stale. **Cosmetic; it reports, it does not assert.**

`EXPECTED_BASELINE: '280'` / `EXPECTED_PENDING: '2'`. Production is at **283**, with 2 pending. A preflight run will print a disagreement on the baseline and mean nothing by it. The pending count happens to be right. Fixing it is a two-line repository change, not made while the branch is frozen. Do not read that line as a finding.

### B5 — No branch protection on any branch, including `main`. **Informational, and a standing finding.**

The eleven required checks can be bypassed by merging. They are green here, so it changes nothing about this release; it means nothing stops the next one from going out unchecked.

### Not blockers — asked, and answered

| Question | Answer |
| --- | --- |
| Will the narrowed age constraint abort on production's rows? | No. One row, `guarantor_min_age_years = 18`, validates. |
| Is a loan waiting on a decision that the new rules would catch? | No. Nothing is `pending_approval`. |
| Will the one draft be stuck? | No. It holds a document, its guarantor has a date of birth, and its only refusal is a pre-existing `active_loan_exists`. |
| Does any `loan_guarantors` link lack a date of birth? | No — 0 of 8. |
| Do the books balance before the release? | Yes. 22,564,611 both sides, 0 unbalanced, 0 empty entries. |
| Do production's permissions match the repository's? | Yes — 4 roles, 306 grants, identical RLS and policy counts. |
| Does the application work against an un-migrated database? | Yes. That is why it deploys first. |

---

## 6. If it has to be undone

**The application** can be rolled back in Vercel by promoting the previous production deployment.

**The database cannot.** `db push` is forward-only and the workflow offers no reverse. Undoing the two migrations means a new, hand-written forward migration restoring the previous bodies — `validate_loan_for_approval_internal` to `0c513de782405fc08064a80f8e176219`, `loans_guard_transition` to `1f9cadda384151a0febb7b753515490f`, the constraint to `between 16 and 80`, and `loan_supporting_documents_satisfied` dropped. Those checksums are recorded above precisely so that this is possible.

**Do not roll back the application alone.** Whatever is live today is older than the work that made unknown refusal codes fail closed — the last deployment record is `64ea09c` of 4 November. An old application against the migrated database would meet `supporting_documents_missing` and the two guarantor codes, recognise none of them, **drop them**, and tell an officer every lending rule is satisfied on a loan the database will refuse at the decision. That is the original LN260001 defect, reintroduced. Either roll back both, or neither.

---

## 7. What this plan does not do

Nothing here has been executed. PR #55 is frozen at `b2110d5`: no merge, no deployment, no migration, no production write. Production was read, read-only, eight times today. H3 is not started. Both original branches are preserved and PR #54 remains closed and unmerged.

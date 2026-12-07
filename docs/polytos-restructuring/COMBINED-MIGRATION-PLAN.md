# POLYTOS — Combined Migration Plan

**Track A** `polytos-customer-lending` at `23e084d` · **Track B** `polytos-finance-agency` at
`e12e811` · **Common ancestor** `3751574` · **Merged on** `polytos-integration`, 6 December 2026.

Every number here was **re-measured on the real merge**, on four throwaway local databases.
This document was first prepared against Track B `1c66576`, before Track B added the provider
category registry; every figure has moved by one migration and the central result has not.

**No migration in this plan has been applied to production, and this document does not
authorize applying one.** The production project and the old testing database were not
contacted, and no hosted credential was read.

Evidence: `evidence/integration/combined-migrations.log` (the merge) and
`evidence/integration-trial/combined-migrations.log` (the earlier trial, kept).

---

## 1. The inventory, counted rather than estimated

§5 of the work order asks that the expected final count be stated only after inspecting the
actual combined inventory. It was inspected:

| | Migrations |
| --- | --- |
| Released production baseline (the state production was established at) | **236** |
| Common ancestor `3751574` | **243** |
| Track A adds (`20261204010000`–`20261204030000`) | **3** |
| Track B adds (`20261204120000`–`20261204160000`) | **5** |
| **Combined total** | **251** |

**Historical migrations modified: none, on either branch.** Verified with
`git diff --name-status` against the ancestor, filtering out additions: both branches return
nothing. **Duplicate version numbers: none.** The two tracks were allocated disjoint timestamp
windows by `PARALLEL-DEVELOPMENT-PLAN.md` (Track A `20261204010000`–`20261204095959`, Track B
`20261204120000`–`20261204235959`) and both stayed inside them.

### The eight new migrations, in the order they are applied

| # | Version | File | Track |
| --- | --- | --- | --- |
| 244 | `20261204010000` | `counter_prepares_a_member_loan.sql` | A |
| 245 | `20261204020000` | `membership_settings.sql` | A |
| 246 | `20261204030000` | `terms_reach_the_members_already_enrolled.sql` | A |
| 247 | `20261204120000` | `capital_cash_vouchers.sql` | B |
| 248 | `20261204130000` | `capital_register_names_its_officers.sql` | B |
| 249 | `20261204140000` | `agency_provider_registration_capability.sql` | B |
| 250 | `20261204150000` | `agency_report_views_provider_category.sql` | B |
| 251 | `20261204160000` | `agency_provider_category_registry.sql` | B |

Filename order is chronological order is dependency order. That is not a coincidence to be
relied on, so §6 tests whether it matters.

**The eighth is the largest of them** — 1,520 lines — and the only one that changes an
existing constraint rather than adding objects: `agency_service_providers.category` stops being
a seven-value `CHECK` and becomes a `RESTRICT` foreign key to a new `agency_provider_categories`
register, with an audit history of who changed a chart-of-accounts mapping and why. Verified on
the upgraded database: **7 system categories seeded, all 9 existing providers citing one, and
the constraint is a foreign key.** Nothing had to be back-filled by hand, because the seven
values the old constraint allowed are exactly the seven rows the migration seeds.

---

## 2. Path 1 — fresh installation

**Measured: 250 of 250 applied to an empty database, `ON_ERROR_STOP=1`, no error.** Run twice:
once statement-by-statement with `psql`, and once through the project's own harness
(`scripts/pg-local.sh migrate`, which drops and recreates the database first, so the run also
re-proves that the migrations apply from zero).

This is the path a new installation takes, and it is the one `tests/db/*` is run against. All
nineteen database projects pass on it — **110 files, 2,794 tests, no failures**.

A fresh installation then needs `scripts/bootstrap-owner.ts` and nothing else; Track A's
`opening-business` browser suite walks the whole opening from that point, and
`evidence/opening-business/` is the record.

---

## 3. Path 2 — upgrade from the common development baseline (243)

The path any development or staging database sitting on `3751574` takes.

**Measured: all seven applied, chronologically, no error.** The resulting schema is identical
to a fresh installation of 250 (§6).

---

## 4. Path 3 — upgrade from the released production baseline (236)

The path that matters, and the one §5 asks about by name. Reproduced the way Phase 2
reproduced it (`PHASE-2-AUTHORIZATION-LAYER-AUDIT.md` §348), on a database called
`lending_upgrade236_test`:

1. Apply the 236 migrations that existed at the production release.
2. Seed three staff accounts the way production already holds them — an Owner, a
   Secretary/Treasurer and a Manager, each with an `auth.users` row, a `profiles` row and a
   `user_roles` assignment. **Invented people. No production identity was read or copied.**
3. Record each profile's whole-row `md5` and its role assignments.
4. Apply the remaining **14** migrations (237–250), which is the 7 that arrived between the
   release and the ancestor plus the 7 the two tracks add.
5. Compare.

### What was measured

| Question §5 asks | Measurement |
| --- | --- |
| Existing role assignments | **Unchanged.** Three assignments before, the same three after. |
| Existing staff identities | **Unchanged.** Every profile's whole-row `md5` is identical before and after. Not "looks the same" — the same hash. |
| Existing configuration records | **Intact**, and the new singletons created: `company_settings` 1, `business_settings` 1, `finance_settings` 1, `membership_settings` 1 (created by migration 245), `membership_policy_versions` 2, `loan_products` 6, `branches` 1. |
| Capabilities | **Added only, never removed.** `owner_admin` 129 → 133, `secretary_treasurer` 54 → 63, `manager` 96 → 100. |
| Capability grants vs a fresh install | **Identical.** 299 `role_permissions` rows on both, byte-for-byte. An upgraded installation is not a second-class one. |
| Dependency compatibility | All 14 applied in order with `ON_ERROR_STOP=1`. |

The Secretary/Treasurer gains nine capabilities across the fourteen, which is the sum of Phase
2's registration work, Phase 3's `clients:manage_login`, and Phase 4's `member_loans:create`
(decision D10). The Manager gains four, including Track B's new
`agency:provider_registration`.

---

## 5. Historical financial preservation

Two independent guarantees, and they are different in kind.

**At migration time.** None of the fifteen migrations executes `UPDATE`, `DELETE` or
`TRUNCATE` against `journal_entries`, `journal_lines`, `loan_payments`, `loans`,
`savings_transactions`, `savings_accounts`, `membership_fee_receipts`, `benefit_payments`,
`agency_transactions`, `memberships`, `clients`, `profiles` or `user_roles`. Checked
mechanically with dollar-quoted function bodies excluded, because a DML statement inside a
function body is that function's future behaviour and not something the migration runs. The
one apparent hit — `update public.loans` in migration 237 — is inside `cancel_loan()`'s body.

**At run time.** Phase 8 §6.1 is the authority and is unchanged by integration: an approved
loan keeps its rate, its term and every due date on its schedule; a benefit claim is assessed
under the terms it was made under; a month already saved is judged against the minimum that
was in force that month. Migration 246 (`terms_reach_the_members_already_enrolled`) separates
"are these terms complete?" from "which terms govern this member now?", and it is the second
question whose answer moves — never the first.

---

## 6. Ordering, and whether it matters

The two tracks' migrations were deliberately allocated non-overlapping windows, so the
chronological order is well defined. But a plan that *depends* on an ordering should know what
happens when the ordering is wrong, so both were run:

| Order | Result |
| --- | --- |
| 243 baseline → Track A's 3 → Track B's 5 (chronological) | all applied |
| 243 baseline → Track B's 5 → Track A's 3 (reversed) | all applied |

**The eight migrations are mutually independent.** Track A's touch member lending, membership
settings and governing-policy resolution; Track B's touch capital vouchers, the capital
register's officers, an agency permission, the agency report views and the provider category
register. Neither reads the other's objects.

### Schema equivalence

`pg_dump --schema-only`, normalised and sorted — 34,784 lines:

```
de565a79f3a58392d1685c2249b3c56f   fresh install of 251
de565a79f3a58392d1685c2249b3c56f   upgrade from 243, chronological
de565a79f3a58392d1685c2249b3c56f   upgrade from 243, reversed
de565a79f3a58392d1685c2249b3c56f   upgrade from the released 236 baseline
```

One note on the normalisation, because it caught this measurement out once. Recent `pg_dump`
emits a random `\restrict`/`\unrestrict` nonce, which differs on every dump and is not part of
the schema; the first comparison on the merge therefore produced four different hashes for four
identical schemas. The nonce is excluded, as are comments, blank lines and `SET` lines, and the
remainder is sorted. The figure above is what four identical schemas look like.

**All four paths produce the identical schema.** This is the plan's central result: where an
installation starts from, and in which order the two tracks' migrations arrive, does not change
where it ends up.

Chronological order is still the recommendation — it is what the version ledger will read, and
what any later reviewer will expect — but it is a convention here, not a dependency.

---

## 7. Duplicate-version prevention

Two mechanisms, and only one of them is exercised locally.

**The allocation.** Disjoint timestamp windows per track, already honoured. Check before
integration with a one-liner that is worth keeping in the procedure:

```bash
ls supabase/migrations/*.sql | xargs -n1 basename | cut -d_ -f1 | sort | uniq -d
```

Empty output means no two migrations share a version. It is empty on the combined set.

**The hosted ledger.** The hosted project records applied versions in
`supabase_migrations.schema_migrations`, and `supabase db push` applies only what is not there.
The local harness does **not** maintain that table — it applies the files directly — so the
local runs in this plan prove the *SQL* applies in order and say nothing about the ledger. Two
consequences:

- Before any production apply, the ledger must be read and compared against the 250 filenames,
  so that the set to be applied is known rather than assumed.
- `docs/DEPLOY-PHASE-18-STEP2.md` records a previous incident of exactly this shape — a
  migration that "would have looked unapplied, and a later `supabase db push` would have
  re-run it". That is the failure mode to guard against, and it is a deployment step, not a
  merge step.

---

## 8. Generated database types

`types/database.types.ts` is generated output that both tracks edited (Track A +236 lines,
Track B +224). A union of two generations is not a generation of the union, so on the merge it
was **verified relation by relation** against the combined schema rather than trusted:

1. The combined schema was built: **251 migrations on a clean database, 0 errors.**
2. Each relation both tracks touched was read out of the catalogue with the project's own
   `scripts/gen-db-types.mjs` and compared column by column. `agency_provider_categories` (17
   columns), `agency_provider_category_revisions` (26), `agency_service_providers`,
   `membership_settings` and `membership_policy_versions`: **all match. No drift was caused by
   the merge.**
3. `tests/db/schema.test.ts` — which compares the file against the live schema and fails on
   drift — **passes** within the `db` project on the combined schema. **That test is the
   arbiter**, not a reading of the merge diff.

Note on method: the file is spliced per relation rather than regenerated wholesale, because it
carries hand-written commentary a regenerate-everything script would discard. That is the
repository's own convention, documented in the generator's header.

Three **pre-existing** typed-surface omissions were found while checking, none of them the
merge's doing, and they are listed in `INTEGRATION-CONFLICT-MATRIX.md` §7.

---

## 9. The procedure, in order

**Steps 1 to 7 are done for the preliminary integration** and are recorded as done, with their
figures, in `INTEGRATION-HANDOVER.md`. Step 8 is not, and step 0 below is what remains.

| | Step | State |
| --- | --- | --- |
| 1 | Track A's and Track B's gates green on the merged checkpoints | **done** — runs 47643374265 and 47642711381 |
| 2 | Merge on `polytos-integration`, resolving the conflicts in `INTEGRATION-CONFLICT-MATRIX.md` §4 | **done** — 13 conflicts, both implementations kept |
| 3 | Regenerate the types (§8) and the two certification artefacts, rather than merging them | **done** — types verified relation by relation, both artefacts regenerated |
| 4 | Build the combined schema from zero and run `npm run test:db` | **done** — 251 migrations, 20 projects, **2,831 tests**, 0 failures |
| 5 | `tsc`, `eslint`, `prettier --check`, `test:run`, `audit:money`, `check:security` | **done** — all clean; 2,993 unit and integration tests |
| 6 | The full browser regression, the three isolated projects each on a stack of its own | reported in `INTEGRATION-HANDOVER.md` |
| 7 | Re-run the upgrade-from-236 rehearsal (§4) and keep its log | **done** — `evidence/integration/combined-migrations.log` |
| 8 | `FINAL-OPERATIONAL-TEST-PLAN.md` against the integrated application | **not started.** Needs final integration and Phase 9 |
| 0 | **Phase 7 completes on Track B, is certified, and is merged separately** | **outstanding.** This is what "preliminary" means |

---

## 10. What this plan does not establish

- That production is at 236 plus nothing else. That is a statement about the production
  project's migration ledger, which was not read, because the authorization forbids contacting
  it. The 236 figure comes from the programme documents; **the ledger must be read before any
  apply, and the plan's step 7 exists for that.**
- That a production apply will succeed. It establishes that the SQL applies, in any order, from
  three different starting points, to an identical result — on a local PostgreSQL 16 cluster
  with the harness's Supabase shim. A hosted apply additionally involves the real `auth` and
  `storage` schemas, real roles, and the migration ledger.
- That the application works after the upgrade. §9 steps 4–8 are how that is established, and
  none of them is marked done.

---

## 11. Phase 9 added no migration, and that was the point

§11 of the acceptance order of 7 December 2026: *"Avoid new database migrations for purely
visual or usability corrections. If an integration-specific migration is genuinely required,
report the dependency and request a coordinated migration version. Do not use Track B's
reserved migration range. Do not alter historical migrations."*

All three Phase 9 corrections were made without touching the database:

| Correction | What it needed |
| --- | --- |
| **F9-01** two `<main>` landmarks on an in-application 404 | three React files and a shared card component |
| **F9-06** the audit trail's before-and-after as raw JSON | one new module in `lib/domain/` and one component |
| **F9-04** a dead route constant | one line of `config/app.ts` |

**The count is unchanged at 251**, the newest migration is still Track B's
`20261204160000`, no historical migration was altered, and no number in Track B's reserved
range was used. `git diff 4bc1570..HEAD -- supabase/migrations` is empty.

No integration-specific migration is required, so none is requested.

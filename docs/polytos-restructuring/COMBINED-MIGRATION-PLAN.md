# POLYTOS — Combined Migration Plan

**Track A** `polytos-customer-lending` at `fcb53d7` · **Track B** `polytos-finance-agency` at
`1c66576` · **Common ancestor** `3751574` · Prepared 6 December 2026.

Every number here was measured on four throwaway local databases. **No migration in this plan
has been applied to production, and this document does not authorize applying one.** The
production project and the old testing database were not contacted.

Evidence: `evidence/integration-trial/combined-migrations.log`.

---

## 1. The inventory, counted rather than estimated

§5 of the work order asks that the expected final count be stated only after inspecting the
actual combined inventory. It was inspected:

| | Migrations |
| --- | --- |
| Released production baseline (the state production was established at) | **236** |
| Common ancestor `3751574` | **243** |
| Track A adds (`20261204010000`–`20261204030000`) | **3** |
| Track B adds (`20261204120000`–`20261204150000`) | **4** |
| **Combined total** | **250** |

**Historical migrations modified: none, on either branch.** Verified with
`git diff --name-status` against the ancestor, filtering out additions: both branches return
nothing. **Duplicate version numbers: none.** The two tracks were allocated disjoint timestamp
windows by `PARALLEL-DEVELOPMENT-PLAN.md` (Track A `20261204010000`–`20261204095959`, Track B
`20261204120000`–`20261204235959`) and both stayed inside them.

### The seven new migrations, in the order they will be applied

| # | Version | File | Track |
| --- | --- | --- | --- |
| 244 | `20261204010000` | `counter_prepares_a_member_loan.sql` | A |
| 245 | `20261204020000` | `membership_settings.sql` | A |
| 246 | `20261204030000` | `terms_reach_the_members_already_enrolled.sql` | A |
| 247 | `20261204120000` | `capital_cash_vouchers.sql` | B |
| 248 | `20261204130000` | `capital_register_names_its_officers.sql` | B |
| 249 | `20261204140000` | `agency_provider_registration_capability.sql` | B |
| 250 | `20261204150000` | `agency_report_views_provider_category.sql` | B |

Filename order is chronological order is dependency order. That is not a coincidence to be
relied on, so §6 tests whether it matters.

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

**At migration time.** None of the fourteen migrations executes `UPDATE`, `DELETE` or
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
| 243 baseline → Track A's 3 → Track B's 4 (chronological) | all applied |
| 243 baseline → Track B's 4 → Track A's 3 (reversed) | all applied |

**The seven migrations are mutually independent.** Track A's touch member lending, membership
settings and governing-policy resolution; Track B's touch capital vouchers, the capital
register's officers, an agency permission and the agency report views. Neither reads the other's
objects.

### Schema equivalence

`pg_dump --schema-only`, normalized and sorted — 33,377 lines:

```
5853c12b6c03a58f923d4c6533281f73   fresh install of 250
5853c12b6c03a58f923d4c6533281f73   upgrade from 243, chronological
5853c12b6c03a58f923d4c6533281f73   upgrade from 243, reversed
5853c12b6c03a58f923d4c6533281f73   upgrade from the released 236 baseline
```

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
Track B +8). A union of two generations is not a generation of the union, so after the merge:

1. Build the combined schema: 250 migrations on a clean database.
2. Regenerate — `npm run db:types`, or hand-maintain in the exact shape the Supabase CLI emits,
   as the file's own header documents and as Phase 1 did.
3. Run `tests/db/schema.test.ts`, which compares the file against the live schema and fails on
   drift. **That test is the arbiter**, not a reading of the merge diff.

Until step 3 passes on the integrated branch, the merged types file is unverified however clean
the merge looked.

---

## 9. The procedure, in order

Nothing below is authorized yet. §4 of the work order reserves integration for explicit
approval after Phase 7.

1. Phase 7 completes on Track B and its gates are green.
2. Merge on a new branch off Track A, resolving the ten conflicts in
   `INTEGRATION-CONFLICT-MATRIX.md` §3 as recorded there.
3. Regenerate `types/database.types.ts` (§8) and the two certification artefacts C-9 and C-10,
   which must be regenerated rather than merged.
4. Build the combined schema from zero and run `npm run test:db` — the expectation is 19
   projects green, and 2,794 tests is the figure measured on today's snapshots.
5. Run `tsc`, `eslint`, `prettier --check`, `npm run test:run`, `npm run audit:money` and
   `npm run check:security`.
6. Run the full browser regression, including Track A's three isolated projects
   (`fresh-install`, `document-storage`, `opening-business`), each on a stack of its own.
7. Re-run the upgrade-from-236 rehearsal (§4) on the integrated branch, and keep its log.
8. Only then: `FINAL-OPERATIONAL-TEST-PLAN.md`, against the integrated application.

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

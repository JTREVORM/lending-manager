# POLYTOS — Integration Conflict Matrix

**Track A** `polytos-customer-lending` at `fcb53d7` · **Track B** `polytos-finance-agency` at
`1c66576` · **Common ancestor** `3751574` · Prepared 6 December 2026.

Every figure here was measured, in a disposable local trial merge of those two commits. That
merge was never pushed, neither branch was modified, and `polytos-integration` was not
touched. Nothing in this document authorizes the integration itself.

---

## 1. How the two branches stand

| | Track A | Track B |
| --- | --- | --- |
| Head | `fcb53d7` | `1c66576` |
| Commits since `3751574` | 33 | 25 |
| New migrations | 3 | 4 |
| Historical migrations modified | **none** | **none** |
| Files changed | 196 | 128 |
| Files **both** changed | 20 | 20 |

The branches have a single common ancestor, `3751574f9206748198d7225118a867573fcf787d`, and
neither has merged the other at any point. There is no criss-cross history, so the merge is
an ordinary three-way merge with one base.

---

## 2. What the trial merge actually did

`git merge --no-commit --no-ff origin/polytos-finance-agency`, from `fcb53d7`:

- **10 files conflicted.**
- **10 files auto-merged** that both tracks had changed.
- Everything else applied without contest.

After resolving the ten (§3 and §4 below), the merged tree was measured:

| Check | Result |
| --- | --- |
| `tsc --noEmit` over the whole repository | **0 errors** |
| `vitest run --project unit --project integration` | **2,981 passed**, 6 skipped, 102 files |
| 250 combined migrations applied to an empty database | **all 250 applied**, no error |
| `npm run test:db` against the combined schema — all 19 projects | **2,794 passed**, 110 files, 0 failures |

That is the single most useful fact in this document: the two tracks' type surfaces and their
unit and integration suites are compatible, and the disagreements are confined to ten files
whose resolutions are known.

---

## 3. The ten conflicts

Severity is about the *judgment* a resolution needs, not the size of the diff.

| # | File | Hunks | Cause | Resolution | Severity |
| --- | --- | --- | --- | --- | --- |
| C-1 | `components/layout/primary-nav.tsx` | 3 | Track B removed the dynamic Agency nav data (`AgencyNavData`, `withAgencyNavData`, `EMPTY_AGENCY_NAV`) when it restructured the Agency rail into the two mandated modules; Track A added the `portalFeatures` prop in the same declarations. | Take Track B's removal and keep Track A's `portalFeatures` prop and its `visibleNavModules` call. Verified: resolved this way the tree type-checks and the navigation integration test passes. | **Medium** |
| C-2 | `tests/e2e/specs/fixtures.ts` | 1 | Both tracks solved the React hydration race, independently. Track A added `waitForHydration(page, selector)`; Track B added `awaitHydration(page)`, `visit(page, path)` **and** overrode `page.goto` for every spec via `test = base.extend({…})`. | Union. Track B's three additions are additive to Track A's file; `signIn` is untouched on both sides and Track A's `signInAs` is a new function beside it. See §5 for the behaviour this changes for Track A's specs. | **Medium** |
| C-3 | `tests/e2e/specs/evidence.ts` | 1 | Both tracks solved per-phase evidence directories, differently. Track A added one function per phase (`evidencePhase3`, `evidencePhase4`, `evidencePhase8`); Track B widened `evidence()` with a `phase` parameter defaulting to `phase-2`. | Take Track B's `evidence(page, name, phase?)` — it is a superset of Track A's two-argument signature — and keep Track A's per-phase functions. Both call the same private `saveEvidence`. | **Low** |
| C-4 | `playwright.config.ts` | 1 | Both tracks added projects. Track A added `document-storage`, `opening-business` and the `fresh-install` ordering invariant; Track B added its own. | Union of the project list, then re-assert the invariant: `fresh-install` must stay last. Track A's config now enforces that at load time rather than by comment. | **Low** |
| C-5 | `docs/…/ACCEPTANCE-TEST-MATRIX.md` | 1 | Both tracks appended their own phases' scenarios. | Union, in phase order. | **Low** |
| C-6 | `docs/…/DECISION-LOG.md` | 1 | Both tracks appended decisions; the numbering collides (Track A reached D14, Track B numbers its own). | Union with Track B's decisions renumbered, or namespaced per track. A decision's number is referenced from code comments on both sides, so renumbering must be done with a search, not by hand. | **Low** |
| C-7 | `docs/…/MASTER-ROADMAP.md` | 2 | Both tracks updated phase status. | Union. | **Low** |
| C-8 | `docs/…/PROGRESS-TRACKER.md` | 1 | Both tracks updated the defect table. | Union; F17 stays "not started" (§5). | **Low** |
| C-9 | `work/financial-reconciliation.json` | 5 | A **generated** certification output, committed by both tracks from their own runs. | Do not merge. Regenerate on the integrated branch with `scripts/certify-financial-reconciliation.mjs` and commit that. Merging two runs' JSON would produce a reconciliation report describing neither branch. | **Low** (but must not be merged) |
| C-10 | `work/policy-upgrade-financial-report.json` | 27 | The same, from `scripts/verify-policy-upgrade.mjs`. | The same: regenerate, do not merge. | **Low** (but must not be merged) |

---

## 4. The ten files that auto-merged, and whether the auto-merge can be trusted

A clean auto-merge is a statement about text, not about meaning. Each of these was checked.

| File | Track A | Track B | Verdict |
| --- | --- | --- | --- |
| `components/layout/nav-items.ts` | +251 / −2 | +15 / −503 | **Correct, and checked.** Track A's portal exports (`PortalFeatureFlags`, `NO_PORTAL_FEATURE_FLAGS`, `visiblePortalNavItems`, `canSeePortalNavItem`) all survive; Track B's agency-nav-data exports are all gone. The merged module has exactly the surface C-1's resolution needs. |
| `components/layout/app-shell.tsx` | +68 / −42 | +29 / −… | **Correct.** The merged shell no longer passes `agency=` to `PrimaryNav`, matching C-1. |
| `lib/permissions/permissions.ts` | `member_loans:create` granted to `secretary_treasurer` (D10) | new permission `agency:provider_registration` granted to `manager`, `owner_admin` | **Correct.** Disjoint edits; the merged permission set is the union, and the unit test's expectation map merges the same way. |
| `tests/unit/permissions.test.ts` | one line | one entry | **Correct**, and proven by the 2,981-test run. Neither side asserts a total count, which is what would have made this a trap. |
| `lib/supabase/proxy.ts` | +19 / −2: stops an infinite redirect when a guard refusal lands on a signed-out-only path | +25 / −0: forwards the query string to Server Components as `x-lending-search` | **Correct**, but both edit the same middleware function. Confirm after merging that the header is still set *and* the `reason=` exemption still applies. |
| `lib/auth/routing.ts` | +59 / −4 | +10 / −1 | **Correct.** Track A added `isGuardRefusalReason`; Track B added its own helpers. |
| `scripts/lib/clean-slate.mjs` | +11 / −1 | +13 / −0 | **Correct.** Each track registered its own new tables with the clean-slate classifier. |
| `tests/db/clean-slate.test.ts` | +16 / −4 | +3 / −0 | **Correct**, and the `clean-slate` vitest project passes on the combined schema (§6). |
| `tests/integration/navigation.test.tsx` | +135 / −24 | +38 / −26 | **Correct, and the one most worth re-running.** Both tracks changed the navigation tree this test asserts. It passes on the resolved merge. |
| `types/database.types.ts` | +236 / −1 | +8 / −0 | **Textually correct, but must be regenerated.** See §7. |

---

## 5. Items §4 of the work order named, assessed

**Track A's Phase 8 membership and payment configuration.** Phase 8 adds `membership_settings`,
`membership_terms_baseline()`, `policy_terms_permit()` and the redefined
`membership_governing_policy()`. Track B touches none of them, and Track A's three migrations
are confined to member lending, membership settings and the governing-policy resolution.
**No conflict.**

**Track B's upcoming F17 dynamic payment methods (Phase 7).** This is the one item that is not
a conflict today and will be one tomorrow, so it is measured here rather than left to Phase 7
to discover. Neither branch has modified `lib/domain/payment.ts`, so there is nothing to
merge — but making payment methods dynamic reaches into **Track A's** surface:

- **7 database CHECK constraints** hardcode `cash, mtn_mobile_money, airtel_money, bank`:
  `loan_payments`, `membership_fee_receipts`, `savings_transactions`, `benefit_payments`,
  `meeting_fine_payments`, plus `ledger_accounts.cash_kind` and
  `finance_settings.low_balance_mtn_mobile_money` — a **column named after a provider**.
- **23 TypeScript modules** reference `PAYMENT_METHODS` or `PaymentMethod`, including
  `lib/validation/savings.ts` and `lib/validation/benefits.ts`, which build `z.enum` from it.
- `membership_fee_receipts` and `savings_transactions` are the tables Track A's member flow
  writes. A Phase 7 change to their constraints is a change under Track A's Phase 8 work.

**Recommendation:** F17 should be planned *after* integration, against the combined schema, not
on Track B alone. A Phase 7 that migrates five constraints on a four-migration branch will not
see the two tables Track A added rows to.

**Track B's new provider-registration permission.** `agency:provider_registration`, granted to
`manager` and `owner_admin`, deliberately narrower than `agency:providers`. Auto-merges
correctly (§4). The permission count rises by one; no Track A role is affected.

**Phase 6's report-scoping changes.** Track B's `20261204150000_agency_report_views_provider_category.sql`
re-scopes the agency report views by provider category. Track A does not read those views;
Track A's only reports change is in `lib/data/reports.ts`, on loan payment allocations.
**No conflict.**

**Track B's hydration readiness fix.** C-2, and the one behavioural change Track B makes to
Track A's own tests. `test = base.extend({ page })` wraps `page.goto` so that **every**
navigation in **every** spec waits for React to hydrate. Measured consequences for Track A:

- Track A's specs make **610** `page.goto` calls. Each pays one hydration probe — 46–114 ms on
  an already-hydrated page by Track B's own measurement.
- `awaitHydration` swallows its own timeout deliberately, so a page that never hydrates cannot
  fail a test. It can cost up to **15 seconds of silent waiting**.
- Track A has **9** navigations written `{ waitUntil: 'commit' }` precisely so as *not* to wait
  for the page to settle. Those are the ones to check after merging: they will now wait anyway.
- Track A's `waitForHydration(page, selector)` becomes largely redundant but stays correct.
  Converging on one helper is a tidiness decision, not a correctness one.

**Track A's fresh-install browser project.** Track A's `playwright.config.ts` now *enforces*
that `fresh-install` is declared last, at config load time, rather than asking a reader to
preserve the order (this closes Phase 8 §16.6). Track B adds projects too, so C-4's union must
keep `fresh-install` last — and if it does not, the config now throws with the position it
found rather than producing a mysterious failure in `member-loans.spec.ts`.

Track A also adds two further projects, `document-storage` and `opening-business`, each of which
**steps aside** when the stack it needs was not brought up, exactly as `fresh-install` does. A
plain `npx playwright test` — which is what the `browser` CI gate runs — therefore stays green.
Measured on the ordinary seeded stack: **35 skipped, 6 passed, exit 0.**

**Generated database types.** §7.

**Navigation changes.** C-1 and §4. The substantive point: Track B *removed* 503 lines of
navigation that Track A still had, while Track A *added* 251. That reads like the worst conflict
in the set and is in fact one of the safest, because the two changes are in different parts of
the module and git resolves `nav-items.ts` correctly. The only hand resolution is C-1.

**Migration dependencies and ordering.** §6 of `COMBINED-MIGRATION-PLAN.md`, measured there:
the seven migrations are mutually independent and either order produces an identical schema.

---

## 6. The database suite on the combined schema

The 250 combined migrations were applied to a clean database through the project's own harness
(`scripts/pg-local.sh migrate`, which drops and recreates), and `npm run test:db` — all
nineteen vitest database projects — was run against it.

**All nineteen projects passed: 110 test files, 2,794 tests, no failures.** Including the three
that matter most here, because both tracks changed them or the schema they read:

| Project | Files | Tests |
| --- | --- | --- |
| `db` (the main schema, RLS, posting and guard suite) | 91 | 2,086 |
| `clean-slate` | 1 | 37 |
| `membership-settings` (Track A's Phase 8) | 1 | 38 |
| `capital-funding`, `agency-*` (Track B's Phases 5–6) | 14 | 509 |
| the four `seed*` projects | 3 | 124 |

The run is in `evidence/integration-trial/trial-database-suite.log`. This is the strongest
evidence available short of integration: the combined schema builds, and every database
assertion either track wrote holds on it.

---

## 7. Generated database types

`types/database.types.ts` auto-merges textually, and that is not sufficient. The file is
generated output; Track A added 236 lines for `membership_settings` and the Phase 8 functions,
Track B added 8 for its own. A union of two generations is not a generation of the union.

What protects this is already in the repository: `tests/db/schema.test.ts` compares the file
against the live schema and fails on drift. So the integration step is:

1. Build the combined schema (250 migrations, clean database).
2. Regenerate: `npm run db:types` — or, if Docker is not available, hand-maintain in the shape
   the Supabase CLI emits, as the file's own header documents.
3. Run `tests/db/schema.test.ts`. It is the arbiter, not a reviewer's reading of the diff.

Until step 3 passes, the merged file should be treated as unverified, however clean the merge
looked.

---

## 8. What this matrix does not establish

- That the integration is authorized. It is not; §4 of the work order reserves that.
- That the merged application works in a browser. No browser suite was run on the trial merge:
  the merged tree was type-checked and its unit, integration and database suites were run.
  A full browser regression on the integrated branch is in `FINAL-OPERATIONAL-TEST-PLAN.md`
  and is not marked as done anywhere.
- That Track B's Phase 7 will merge as cleanly. Phase 7 is in progress and F17 (§5) reaches
  into Track A's tables.

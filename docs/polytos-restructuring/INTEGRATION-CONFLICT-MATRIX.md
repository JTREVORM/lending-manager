# POLYTOS — Integration Conflict Matrix

**Track A** `polytos-customer-lending` at `23e084d` · **Track B** `polytos-finance-agency` at
`e12e811` · **Common ancestor** `3751574` · **Merged on** `polytos-integration`, 6 December
2026.

**This document now records a merge that was performed, not predicted.** It was first written
on 6 December 2026 against Track B `1c66576` as the analysis of a disposable trial merge. Track
B has since added the dynamic provider-category implementation (`e12e811`), the client has
authorized **preliminary** integration, and the merge has been made on `polytos-integration`.
Where the trial's prediction turned out to be wrong, the prediction is named and corrected
rather than quietly replaced — a matrix that only ever agrees with itself is not evidence.

**Preliminary is not final.** Phase 7 is still in progress on Track B, and its final changes
will be merged separately after Claude 2's certification. Nothing here is Phase 7 acceptance.

---

## 1. How the two branches stood at the merge

| | Track A | Track B |
| --- | --- | --- |
| Head merged | `23e084d4abea41e94c808b56b8b887e594a36dc4` | `e12e811b862627ac34d24571002f103f489808fd` |
| CI on that head | run 47643374265 | run 47642711381 — **all four gates green** |
| Commits since `3751574` | 35 | 26 |
| New migrations | 3 | 5 |
| Historical migrations modified | **none** | **none** |
| Files changed | 382 | 161 |
| Files **both** changed | 29 | 29 |

One common ancestor, `3751574f9206748198d7225118a867573fcf787d`, and neither branch has ever
merged the other. No criss-cross history, so this was an ordinary three-way merge with one
base.

Track A entered `polytos-integration` by **fast-forward** — the integration branch stood at the
common ancestor, so Track A's 35 commits apply with no merge commit and no rewriting. Track B
was then merged with `--no-ff`. Both histories are preserved in full and both development
branches are untouched.

---

## 2. What Track B added since the trial merge

`1c66576..e12e811` is one commit, *Make the agency provider category a row, not a constraint*,
and it is substantial: 41 files, +5,353 / −256.

| What | Where |
| --- | --- |
| Migration `20261204160000_agency_provider_category_registry.sql` | 1,520 lines. The category register, its audit history, and the replacement of the seven-value `CHECK` constraint with a `RESTRICT` foreign key |
| A new route | `/agency/categories` — register, revise and retire a category |
| A new client component | `components/agency/category-forms.tsx`, field list as data |
| A new vitest database project | `agency-provider-categories`, 729 lines of tests |
| 27 new lines in the security baseline | one reviewed entry per new SECURITY DEFINER function |
| +224 lines of generated types | the two new relations |
| `PHASE-7-ARCHITECTURE.md` | the inspection that preceded it |

**This is Phase 7's F16, not F17.** F16 was the fixed category constraint; F17 is the hardcoded
payment methods, and it is still open. §5 below is unchanged in substance and more urgent: two
of the tables F17 must migrate are Track A's.

**Its effect on the conflict set: three more conflicts.** `package.json` and
`scripts/lib/clean-slate.mjs` both auto-merged in the trial and conflict now, because the new
work touches the same lines Track A touched; `tests/integration/bundle.test.ts` conflicts
because Track B raised the same bundle budget Track A had raised.

---

## 3. What the merge actually did

`git merge --no-commit --no-ff e12e811`, from `23e084d`:

- **13 files conflicted** (10 in the trial).
- **16 files auto-merged** that both tracks had changed.
- Everything else applied without contest.

After resolving the thirteen, the merged tree was measured:

| Check | Result |
| --- | --- |
| `tsc --noEmit` over the whole repository | **0 errors, on the first run** |
| `npx eslint .` | **clean** |
| `npx prettier --check .` | **clean**, repository-wide |
| `vitest run --project unit --project integration` | **2,993 passed**, 103 files |
| `npm run test:db` — all **20** projects | **2,831 passed**, 112 files, **0 failed** |
| 251 combined migrations into an empty database | **all 251 applied**, 0 errors, no duplicate version |
| `npm run audit:money` | **299 financial files, no hazard** |
| `npm run check:security` | **no unreviewed privileged exposure** |
| `npm run build` | **clean**; 747 KB gzipped over 123 chunks, largest 72 KB |
| `npm run certify:financial` | **41 identities: 39 pass, 2 explained, 0 vacuous, 0 fail** |
| `scripts/verify-policy-upgrade.mjs` | **passed** — 110 migrations over a seeded historical book, **26 financial and identity tables byte-identical**, ledger debits = credits = 17,867,171 |

The browser regression is reported separately, in `INTEGRATION-HANDOVER.md`. Nothing about it
is claimed in this table.

---

## 4. The thirteen conflicts, and how each was resolved

Severity is about the *judgment* a resolution needed, not the size of the diff. Every one was
resolved by keeping both implementations; none was resolved by taking one side wholesale.

| # | File | Cause | Resolution as made | Severity |
| --- | --- | --- | --- | --- |
| C-1 | `components/layout/primary-nav.tsx` | Track B's Phase 6 §6.1 deliberately **removed** the Agency nav branches that were read from the database and grafted on (`AgencyNavData`, `withAgencyNavData`, `EMPTY_AGENCY_NAV`), because §6.1 names six Agency entries and those branches are not among them. Track A added the `portalFeatures` prop in the same declarations. | Track B's rail taken, then Track A's `portalFeatures` prop, its `NO_PORTAL_FEATURE_FLAGS` default and its `visiblePortalNavItems` call grafted back on. The restructured rail and the portal's conditional membership sections both survive. | **Medium** |
| C-2 | `tests/e2e/specs/fixtures.ts` | Both tracks solved the React hydration race independently. Track A added `waitForHydration(page, selector)`; Track B added `awaitHydration(page)`, `visit(page, path)` **and** an override of `page.goto` for every spec. | Union. Both gates kept, with a comment saying why neither is a substitute: Track A's names one control and **fails**, Track B's asks about the document and gives up **quietly**. See §6 for what Track B's override does to Track A's specs. | **Medium** |
| C-3 | `tests/integration/bundle.test.ts` | Both tracks raised the same gzipped total budget from 736 — Track A to 744 for Membership Settings, Track B to 742 for the category register. | **Measured, not added up.** The integrated build is 747 KB over 123 chunks, so the budget is 752, keeping the five kilobytes of headroom the convention keeps. Both tracks' five arguments are preserved, and the one that catches a dependency holds jointly: largest chunk 72 KB against an unchanged 120 KB ceiling. | **Medium** |
| C-4 | `package.json` | Both tracks added a vitest database project to `test:db`. | Union: **20 projects**, with Track B's `agency-provider-categories` and Track A's `membership-settings` both present and `clean-slate` still last. | **Low** |
| C-5 | `scripts/lib/clean-slate.mjs` | Track B registered the category register and its audit history as preserved configuration; Track A registered `membership_settings` and corrected the comment's count. | Union: both tracks' tables preserved, and the count reads "four settings singletons". | **Low** |
| C-6 | `playwright.config.ts` | Both tracks added spec names to the `tablet` project's `testMatch`. | Union of both tracks' viewport requirements — `phase3-portal`, `phase4-lending`, `phase5-capital`, `phase6-agency` — with a note that neither track's requirement is dropped. **`fresh-install` is still declared last**, which Track A's load-time invariant requires and which was re-checked after merging. | **Low** |
| C-7 | `tests/e2e/specs/evidence.ts` | Both tracks solved per-phase evidence directories differently. Track A added one function per phase; Track B widened `evidence()` with a `phase` argument. | Both kept. `evidence(page, name, phase?)` takes Track B's argument; Track A's `evidencePhase3/4/8`, `evidenceStorage` and `evidenceOpening` remain, all calling one private `saveEvidence`. | **Low** |
| C-8 | `docs/…/ACCEPTANCE-TEST-MATRIX.md` | Both tracks rewrote the header for their own branch. | Rewritten for `polytos-integration`, naming both commits — and stating plainly that **every section in it was verified on one track's branch, not on the combined build**. | **Low** |
| C-9 | `docs/…/DECISION-LOG.md` | The open-questions table: Track A had added Q7–Q10 and a four-column shape; Track B had closed Q1 in a three-column shape. | Track A's table kept, with Q1 struck through and recorded as closed by Phase 6's authorization, implemented as the narrower `agency:provider_registration`. | **Low** |
| C-10 | `docs/…/MASTER-ROADMAP.md` | Both tracks updated the header date and the Phase 6 status line. | Header names the preliminary integration and both commits; Phase 6 reads "DELIVERED (Track B), AWAITING THE CLIENT'S APPROVAL", which is both tracks' statements combined. | **Low** |
| C-11 | `docs/…/PROGRESS-TRACKER.md` | The same open-questions table as C-9. | The same resolution. | **Low** |
| C-12 | `work/financial-reconciliation.json` | A **generated** certification output, committed by both tracks from their own runs. | **Not merged. Regenerated** against the combined schema: `certified: true`, 41 identities, 39 pass, 2 explained, 0 vacuous, 0 fail. | **Low** (but must not be merged) |
| C-13 | `work/policy-upgrade-financial-report.json` | The same, from `scripts/verify-policy-upgrade.mjs`. | **Not merged. Regenerated**: `passed: true`, 110 migrations applied over a seeded historical book, 26 tables identical. | **Low** (but must not be merged) |

### Where the trial merge's predictions were wrong

| Prediction | What the real merge showed |
| --- | --- |
| C-6 of the trial: the decision log's **numbering collides** and Track B's decisions need renumbering "with a search, not by hand". | **Wrong.** No collision exists: Track A uses D1–D15 and letters A–J, Track B numbers nothing that Track A numbers. The only conflict in that file was the open-questions table. Nothing was renumbered, and no code comment referencing a decision needed touching. |
| C-5 of the trial: the acceptance matrix conflict is a **union of appended scenarios**. | **Partly wrong.** The scenario sections merged without contest; the conflict was in the header, where each track names its own branch. |
| §5 of the trial: Track B's shared-harness change is in `stack.sh` and the seed. | **Wrong, and worth correcting.** Track B changed **neither**: `tests/e2e/harness/stack.sh` and `seed.mjs` are Track A's alone (+113 and +231 lines). Track B's one shared-harness change remains I-1, in `forced-password-api.spec.ts`, which Track A has never touched. There was no harness conflict to resolve. |
| C-4 of the trial: both tracks added Playwright **projects**. | **Wrong.** Only Track A added projects (`document-storage`, `opening-business`, and the `fresh-install` ordering invariant). Track B added only spec names to an existing project's `testMatch`. |

---

## 5. The sixteen files that auto-merged, and whether the auto-merge can be trusted

A clean auto-merge is a statement about text, not about meaning. Each was checked after
merging, not before.

| File | Verdict |
| --- | --- |
| `components/layout/nav-items.ts` (A +251 / −2, B +15 / −503) | **Correct, and checked.** Track A's portal exports all survive; Track B's agency-nav-data exports are all gone. Nothing in the repository still references the removed symbols except Track B's own regression asserting their absence. The merged module has exactly the surface C-1's resolution needs. |
| `components/layout/app-shell.tsx` | **Correct.** The merged shell passes no `agency=` to `PrimaryNav`, matching C-1, and still passes `portalFeatures`. |
| `lib/permissions/permissions.ts` | **Correct.** Disjoint edits — Track A's `member_loans:create` for `secretary_treasurer` (D10), Track B's `agency:provider_registration` for `manager` and `owner_admin`. The merged set is the union. |
| `tests/unit/permissions.test.ts` | **Correct**, and proven by the 2,993-test run. Neither side asserts a total count, which is what would have made this a trap. |
| `lib/supabase/proxy.ts` | **Correct**, and both edit the same middleware function, so it was re-read: the `x-lending-search` header is still set and the `reason=` redirect exemption still applies. |
| `lib/auth/routing.ts` | **Correct.** Track A added `isGuardRefusalReason`; Track B added its own helpers. |
| `config/app.ts` | **Correct.** Additive on both sides. |
| `config/database-security-baseline.json` | **Correct, and proven by a gate rather than by reading.** Track A's 13 Phase 8 entries and Track B's 27 lines both survive: `npm run check:security` passes on the combined schema, and it fails on any SECURITY DEFINER function that no entry reviews. Had the merge dropped either side's entries, that gate would be red. |
| `tests/db/clean-slate.test.ts` | **Correct**, and the `clean-slate` project passes on the combined schema. |
| `tests/db/schema.test.ts` | **Correct**, and it passes — which is the arbiter for the generated types. §7. |
| `tests/db/security.test.ts` | **Correct**; passes within the `db` project. |
| `tests/integration/navigation.test.tsx` | **Correct, and the one most worth re-running.** Both tracks changed the navigation tree it asserts. It passes on the merge. |
| `tests/integration/migrations.test.ts` | **Correct**; passes, and it is one of the two places the combined inventory is asserted. |
| `tests/e2e/specs/performance.spec.ts` | **Correct.** Both tracks added their own route to the budgeted pages — Track A `/membership/settings`, Track B `/agency/categories`. Both survive. |
| `types/database.types.ts` (A +236 / −1, B +224 / −0) | **Textually correct, and verified relation by relation.** §7. |
| `vitest.config.mts` | **Correct.** Both tracks' new projects are declared; `package.json`'s `test:db` runs 20 of them (C-4). |

---

## 6. Items §4 of the work order named, assessed on the merge

**Global navigation.** C-1 and §5. The substantive point bears repeating because it reads
like the worst conflict in the set and is one of the safest: Track B *removed* 503 lines of
navigation that Track A still had, while Track A *added* 251, and git resolves `nav-items.ts`
correctly because the two changes are in different parts of the module. One hand resolution,
in `primary-nav.tsx`, and `tests/integration/navigation.test.tsx` is the check.

**Permissions and role grants.** Auto-merged correctly and proven by the unit suite and by
`npm run check:security`. The merged permission set is the union; no Track A role is affected
by Track B's new capability and no Track B role by Track A's.

**Database migration dependencies.** `COMBINED-MIGRATION-PLAN.md`. The eight new migrations
occupy disjoint reserved ranges (`20261204010000`–`095959` for Track A,
`20261204120000`–`235959` for Track B), are mutually independent, and 251 apply to an empty
database in one pass with no duplicate version.

**Generated database types.** §7.

**Shared validators.** Track B extended `lib/validation/agency.ts` (+124); Track A touched
none of the same validators. `lib/validation/savings.ts` and `lib/validation/benefits.ts`,
which build `z.enum` from `PAYMENT_METHODS`, are untouched by both — and are the F17 exposure
below.

**Financial reporting.** Track B re-scoped the agency report views by provider category
(`20261204150000`) and extended `lib/agency/reporting.ts`. Track A's only reports change is in
`lib/data/reports.ts`, on loan payment allocations. Disjoint. The financial certification was
**regenerated** on the combined book and certifies.

**Browser test fixtures.** C-2 and C-7. `tests/e2e/harness/fixtures.json` is generated on every
`stack.sh up`; it was **regenerated from the merged seed** rather than taken from either side,
and the merged manifest carries all 20 top-level fixture groups.

**Hydration readiness.** C-2, and the one behavioural change Track B makes to Track A's own
tests. Track B's `test = base.extend({ page })` wraps `page.goto`, so **every** navigation in
**every** spec now waits for React to hydrate. It survived the merge intact, and the
consequences for Track A are unchanged from the trial's measurement:

- Track A's specs make **610** `page.goto` calls, each paying one hydration probe — 46–114 ms
  on an already-hydrated page by Track B's own measurement.
- `awaitHydration` swallows its own timeout deliberately, so a page that never hydrates cannot
  fail a test. It can cost up to **15 seconds of silent waiting**.
- Track A has **9** navigations written `{ waitUntil: 'commit' }` precisely so as *not* to wait
  for the page to settle. They will now wait anyway.

**This is the single most likely source of a browser-only integration defect**, because it
changes the timing of every test on one side without changing a line of that side's code. It is
what the combined browser regression is for, and it is why no browser result is claimed in §3.

**Fresh-install browser testing.** C-6. `fresh-install` is still last and the invariant still
throws if it is not. Track A's `document-storage` and `opening-business` projects each step
aside when their stack is absent, so a plain `npx playwright test` — which is what the CI
`browser` gate runs — is unaffected; measured on the ordinary seeded stack before integration
at 35 skipped, 6 passed, exit 0.

**Membership settings.** Track A's three migrations are confined to member lending, membership
settings and the governing-policy resolution. Track B touches none of
`membership_settings`, `membership_terms_baseline()`, `policy_terms_permit()` or
`membership_governing_policy()`. **No conflict**, and the `membership-settings` project passes
on the combined schema.

**Dynamic provider categories.** §2. Merged whole: the migration, the route, the component, the
vitest project and the security-baseline entries. The `agency-provider-categories` project
passes on the combined schema (48 tests).

**Security certification.** Passes on the merge, which is a joint statement: §5.

**CI configuration.** `.github/workflows/` was changed by neither track since the base, so
there is nothing to merge. The four gates will run on the integration branch as they stand.

### F17, the conflict that is not here yet

Unchanged in substance from the trial, and now more urgent because Phase 7 is in progress.
Neither branch has modified `lib/domain/payment.ts`, so there is nothing to merge today — but
making payment methods dynamic reaches into **Track A's** surface:

- **7 database CHECK constraints** hardcode `cash, mtn_mobile_money, airtel_money, bank`:
  `loan_payments`, `membership_fee_receipts`, `savings_transactions`, `benefit_payments`,
  `meeting_fine_payments`, plus `ledger_accounts.cash_kind` and
  `finance_settings.low_balance_mtn_mobile_money` — a **column named after a provider**.
- **23 TypeScript modules** reference `PAYMENT_METHODS` or `PaymentMethod`, including
  `lib/validation/savings.ts` and `lib/validation/benefits.ts`, which build `z.enum` from it.
- `membership_fee_receipts` and `savings_transactions` are the tables Track A's member flow
  writes.

**Recommendation, now a live one:** F17 should be planned against the **integrated** schema,
which now exists on `polytos-integration`. A Phase 7 that migrates five constraints while
looking only at Track B's branch will not see the two tables Track A writes. Raised with the
client as **Q10**.

---

## 6b. Two harness defects the combined run uncovered, and what they cost

Neither is an application defect and neither is a merge conflict. Both are recorded here
because each one produced failures that **read exactly like integration defects**, and
because one of the two is mine, introduced on Track A earlier today.

### H-1 — `stack.sh env` ignored the database the stack was brought up on

`stack.sh up` honoured `E2E_PG_DB`, but `stack.sh env` re-resolved it from its own
environment, which in a fresh shell is empty — so it answered `lending_e2e` while the
application and PostgREST were serving `lending_int_e2e`. The specs' direct database helper
and the pages they then read were looking at **two different databases**.

- **How it presented:** twelve failures by test 104, every one an assertion about a row the
  page could not possibly have seen. A working screen, failing.
- **Diagnosis:** each `lending%` database was queried for the row the first failure wanted.
  It was in `lending_e2e`; the page was served from `lending_int_e2e`.
- **Fix:** `up` writes `stack-state.env` at readiness; only `env` reads it back, so a stale
  file can never redirect a later `up` to somebody else's database. `up` also now logs which
  database it is on.
- **Proof:** after `E2E_PG_DB=lending_proof_e2e stack.sh up`, a bare `stack.sh env` in a
  clean shell reports `lending_proof_e2e`. Re-run of the same specs: 0 failures where there
  had been 12.
- **Who it affects:** every project that runs on a database other than the default — which is
  all three isolated ones (`document-storage`, `opening-business`, `fresh-install`).

### H-2 — an empty `E2E_STORAGE_URL` killed the shim, and with it the rest of the run

**This one is mine, and it is the reason Track A's browser gate has not gone green since
`fcb53d7`.** Track A commit `017af63` added storage mode to `stack.sh`, and with it an
unconditional

```
E2E_STORAGE_URL="${storage_url}"
```

where `storage_url` is the empty string on every ordinary stack. The shim read it with `??`,
which accepts an empty string as a value, so the guard that answers 503 when there is no
object store was skipped and `new URL(path, '')` threw — out of a request handler with no
catch around it. **That ends the Node process.** The shim is the whole of Supabase for a
browser run, so from that moment every page redirected to the login screen.

- **How it presented:** ten failures in `benefits.spec.ts`, all of the form "the text that
  proves this page is not visible". The error context showed the sign-in screen under
  `main`. The first four benefit screens passed; the fifth was the one whose claim has
  documents attached, and its first signed-URL request was the fatal one.
- **Diagnosis:** `.e2e/shim.log` ended in `TypeError: Invalid URL … base: ''` with the
  benefit document's path as input, and the listening banner read `storage: ` with nothing
  after it.
- **Fix, on both sides so that neither file alone can bring it back:**
  - `shim.mjs` reads the variable with `||`, so empty means absent;
  - the request handler is wrapped, so a synchronous throw answers 500 and the run goes on;
  - `uncaughtException` and `unhandledRejection` are logged and survived, because a shim that
    is wrong about one request is worth more than one that is absent for the next thousand;
  - `stack.sh` carries the contract in a comment, next to the line that passes it.
- **Proof:** the exact request that killed it —
  `/storage/v1/object/sign/benefit-documents/…/hospital_admission-harness.pdf` — now returns
  503 with its reason, the banner reads `storage: none (uploads will be refused with 503)`,
  and `/auth/v1/health` still answers 200 afterwards. The ten benefits tests were re-run
  against the repaired harness: **20 of 20 passed in 11.3 s.**
- **What it cost:** two partial browser runs on the integration branch, and Track A's CI
  browser gate at `23e084d`. That gate has since **finished, and failed**, which settles the
  diagnosis rather than leaving it as inference:

  | Track A, run 47643374265, browser job | |
  | --- | --- |
  | Duration | **5.6 hours** |
  | Result | **635 failed, 598 passed, 128 skipped** |
  | First failure | test **266**, `benefits.spec.ts › a claim awaiting approval` |
  | The test before it | test 265, `a paid claim` — **passed**; it is the claim that has documents attached, and its signed-URL request is the one that killed the shim |

  The same test, in the same order, with the same 265-passes-266-fails boundary as locally.
  Everything after it is the login screen. Three of Track A's four gates are green at that
  commit; the fourth failed on H-2 and nothing else.
- **What it does not cost:** anything in the application. No product code is involved on
  either side of the defect.

**The consequence for §1 of the work order, and how it was resolved.** "Confirm Track A's
final CI is green before integrating it" could not be satisfied at `23e084d` without a commit
on `polytos-customer-lending`, and §3 forbade modifying either development branch. That was
flagged as a decision rather than worked around.

§1 of the acceptance order of 7 December 2026 answered it: the harness-only correction was
approved, and it is now on Track A at **`17493c2`**, certified by CI run **47752384228** with
**all four gates green** — the browser gate in **31 minutes**, against 5.6 hours of failures
at `23e084d`. Track A's final CI is green, and §1 is satisfied rather than waived.

**The correction was reconciled without duplicating it**, as §1 also requires. `17493c2`
touches exactly two files, and both are byte-identical on `polytos-integration` —
`shim.mjs` hashes `b41f4e4471277e8a7bd3b35f5bf0c60ac5cb57a8` and `stack.sh`
`f0424988c28421c4ced07124489295a2b70d717d` on each branch. It is the only Track A commit
absent from the integration branch, and its whole content is already there, so nothing was
merged, cherry-picked or force-pushed. Both histories stand as written.

**One further lesson, for whoever runs the isolated projects next.** `eval "$(stack.sh env)"`
exports `E2E_STORAGE` into the calling shell, and it persists into the next `stack.sh up`. Run
the three isolated projects back to back in one shell and the second stack comes up in storage
mode by accident: the opening bootstrap then fails and the nineteen `opening-business` tests
report **"19 skipped"**, which is not a pass and must never be recorded as one. Run each
project in `env -u E2E_STORAGE -u E2E_STORAGE_URL -u E2E_PG_DB -u E2E_OPENING_BUSINESS` or in
a shell of its own.

## 7. Generated database types — verified, not trusted

`types/database.types.ts` auto-merged textually, and a union of two generations is not a
generation of the union. The repository's own convention is that the file is spliced per
relation from `scripts/gen-db-types.mjs`, because it also carries hand-written commentary that
a regenerate-everything script would discard — so it was **verified relation by relation**
against the combined database rather than regenerated wholesale.

Method: build the 251-migration schema in an isolated database, read each relation's real
shape out of the catalogue with the project's own generator, and compare column by column.

| Relation | Why it was checked | Result |
| --- | --- | --- |
| `agency_provider_categories` | Track B's, new | **match**, 17 columns |
| `agency_provider_category_revisions` | Track B's, new | **match**, 26 columns |
| `agency_service_providers` | Track B changed its constraint to a foreign key | **match** |
| `membership_settings` | Track A's, new | see below |
| `membership_policy_versions` | Track A redefined its in-force chain | see below |

**No drift was caused by the merge.** `tests/db/schema.test.ts`, which is the arbiter, passes
within the `db` project on the combined schema.

Three **pre-existing** omissions were found while checking, none of them this merge's doing.
They are recorded rather than corrected, because each is a change to an already-accepted
track's typed surface and correcting the second and third could cascade into application code
that reads those columns:

| Omission | Whose, and since when | Effect |
| --- | --- | --- |
| `agency_service_providers.commission_source` is a real column but is typed only on the `agency_provider_readiness` view and two RPCs, not on the table | **The base's**, since `20261115000400_agency_reported_commission.sql` in November — present on `3751574`, on Track A, on Track B and on the merge alike | Code reading the column off the table has no type for it. Latent, not new |
| `membership_settings.created_at` is a real column and is not typed | **Track A's** | The same |
| Nine `membership_policy_versions.is_*_enabled` columns are typed `boolean` where the column is `boolean | null` | **Track A's** | A null read as `boolean` type-checks and is `null` at runtime. The narrower of the two risks here, and the one worth a Phase 9 item |

The declared surface also omits four whole relations — `agency_commission_reconciliations`,
`agency_commission_recoveries`, `agency_float_trades` and the view
`agency_commission_line_balances`. All four are untyped on the base, on Track B and on the
merge: they are reached through RPCs, not read directly. Pre-existing, and recorded for the
same reason.

---

## 8. What this matrix does not establish

- **That the integrated application works in a browser.** §3 is deliberately silent on it.
  `INTEGRATION-HANDOVER.md` reports the browser regression; `FINAL-OPERATIONAL-TEST-PLAN.md`
  keeps every integrated operational scenario at `NOT VERIFIED` until it is tested as a
  business workflow rather than as a suite.
- **That this is Phase 7 acceptance.** It is not. Phase 7 is in progress on Track B and its
  final changes merge separately, after Claude 2's certification.
- **That the four CI gates have passed on the integration branch.** They are reported in
  `INTEGRATION-HANDOVER.md` with their run number, or recorded there as not yet run.
- ~~That Phase 6 is approved.~~ **Superseded: Phase 6 is accepted**, by the client's order of 7
  December 2026. What this document says about Phase 6's *code* stands unchanged; only the
  approval status has moved.

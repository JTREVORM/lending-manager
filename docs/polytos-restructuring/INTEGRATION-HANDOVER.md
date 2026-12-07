# POLYTOS — Preliminary Integration Handover

**Branch:** `polytos-integration`
**Dates:** performed 6 December 2026; **accepted** 7 December 2026
**Authorizations:** POLYTOS — Accelerated Preliminary Integration Authorization, then POLYTOS —
Preliminary Integration Acceptance and Accelerated Phase 9 Preparation
**Status:** the preliminary integration is **accepted**. The client verified CI run
**47677944259** on `4bc157065e4bc0bbf0aad819948216e3e2c3d223` independently, and all four gates
passed. Work continues on this branch under the second authorization; the blocker of §9 is
cleared.

**This is not final Phase 7 integration, and it is not production acceptance.** It does not
make the system ready for the client. Claude 2 remains free on `polytos-finance-agency`;
neither development branch has been touched except for the harness-only correction §1 of the
acceptance order expressly approved, which is §9 below.

**Client delivery is promised for the morning of Wednesday 9 December 2026.**

**Read §12 first if you are picking this up.** It records what the accelerated acceptance
order of 7 December 2026 produced: Phase 10 executed in preliminary form, the production
release procedure, and a release readiness verdict of **NO-GO**.

---

## 1. The exact commits integrated

| | Branch | Commit | CI at that commit |
| --- | --- | --- | --- |
| **Track A** | `polytos-customer-lending` | `23e084d4abea41e94c808b56b8b887e594a36dc4` | three of four green at the time of merge; the browser gate failed on a harness defect, now corrected at `17493c2` with **all four green** — §9 |
| **Track B** | `polytos-finance-agency` | `e12e811b862627ac34d24571002f103f489808fd` | **all four gates green**, run 47642711381 |
| Ancestor | — | `3751574f9206748198d7225118a867573fcf787d` | the branch point `polytos-integration` stood at |
| Production | `main` | `237c6cb` | untouched |

**Merge commit:** `a54faf6` — "Preliminary integration: Track A 23e084d with Track B e12e811".

Track A entered by fast-forward, because `polytos-integration` stood exactly at the common
ancestor. Track B entered with `--no-ff`. **Both histories are preserved in full**; no commit
was squashed, rewritten or dropped. Verified unmoved after the merge:
`polytos-finance-agency` at `e12e811`, `polytos-customer-lending` at `23e084d`, `main` at
`237c6cb`.

### What was checked before any of it

Every checkpoint in §1 of the work order was verified against the remote before the merge, not
assumed. No newer Track B commit was used: `e12e811` is the certified one, and it is the one
merged, notwithstanding that `polytos-finance-agency` has moved on since.

---

## 2. Conflicts: thirteen, all resolved, none resolved by discarding

Full detail in `INTEGRATION-CONFLICT-MATRIX.md` §4. In summary:

| # | File | Resolution |
| --- | --- | --- |
| C-1 | `components/layout/primary-nav.tsx` | Track B's structure, Track A's portal items grafted back |
| C-2 | `tests/e2e/specs/evidence.ts` | both designs kept; `evidence()` takes Track B's argument and delegates to Track A's helper |
| C-3 | `tests/e2e/specs/fixtures.ts` | both hydration gates kept, with a note on when each applies |
| C-4 | `package.json` | the union of the database projects: 20 of them |
| C-5 | `scripts/lib/clean-slate.mjs` | the union of the tables to clear, Track A's and Track B's |
| C-6 | `tests/integration/bundle.test.ts` | the budget was **measured on the integrated build**, not split between the two claims |
| C-7 | `types/database.types.ts` | verified relation by relation against the combined schema — §7 of the matrix |
| C-8 | `tests/e2e/harness/fixtures.json` | **regenerated** from the merged seed; taken from neither side |
| C-9 | `work/financial-reconciliation.json` | **regenerated** by `scripts/certify-financial-book.sh` |
| C-10 | `work/policy-upgrade-financial-report.json` | **regenerated** by `scripts/verify-policy-upgrade.mjs` |
| C-11 | `.github/workflows/ci.yml` | the union of both tracks' gate configuration |
| C-12 | `ACCEPTANCE-TEST-MATRIX.md` | the header, not the scenarios; both tracks' scenarios retained |
| C-13 | `playwright.config.ts` | Track A's new projects added; `fresh-install` stays last |

**No side was taken wholesale, and no functionality was dropped to settle a conflict.**
Generated artefacts were regenerated rather than combined, per §4. Approved screenshots and
evidence directories were preserved untouched.

Sixteen further files auto-merged; each was read rather than trusted — matrix §5.

---

## 3. The combined database

Full detail in `COMBINED-MIGRATION-PLAN.md`; evidence in
`evidence/integration/combined-migrations.log`.

**Inventory: 251 migrations.** 236 in the released production baseline, 243 at the common
ancestor, Track A adds 3, Track B adds 5 — the newest being Track B's `20261204160000`, the
dynamic provider categories.

Four paths were built in **isolated throwaway databases only**, and all four produce one
identical schema:

```
de565a79f3a58392d1685c2249b3c56f   fresh install of all 251
de565a79f3a58392d1685c2249b3c56f   upgrade from the 243 ancestor, chronological
de565a79f3a58392d1685c2249b3c56f   upgrade from the 243 ancestor, reversed order
de565a79f3a58392d1685c2249b3c56f   upgrade from the released 236 production baseline
```

That the two tracks' migrations commute is the single most important result in this document:
their interleaving order does not matter.

Preservation, over an upgrade from the 236 baseline seeded with a historical book:

| What | Result |
| --- | --- |
| Existing staff identities | **byte-identical** |
| Role assignments and permission grants | capabilities **added only**; 299 grants identical to a fresh install |
| Historical financial records | 26 financial and identity tables **byte-identical** |
| Membership settings and their historical versions | preserved, including the undecided answers |
| Capital vouchers | preserved |
| Agency provider categories | 7 system categories seeded; the `RESTRICT` foreign key holds |
| Financial reconciliation | re-certified on the combined book |

**No migration was applied to production.** No production database was contacted at any point.

---

## 4. Financial and security verification

| Gate | Result |
| --- | --- |
| Money arithmetic audit | pass |
| Financial reconciliation certification | pass, regenerated on the combined book |
| Policy-upgrade financial report | pass, regenerated; 26 tables compared |
| Security verification | pass |
| Maker ≠ checker | **unchanged and enforced in the database**, not in the harness |
| Row-level security | not weakened; no policy was relaxed to settle a conflict |

No financial or security control was loosened anywhere in this integration. Where a test
failed, the cause was found; no test was weakened, skipped or quarantined to obtain green.

---

## 5. Combined regression

| Gate | Result |
| --- | --- |
| Typecheck | pass |
| Lint | pass |
| Formatting, whole repository | pass |
| Unit and integration tests | pass |
| All 20 database projects | pass |
| Money arithmetic audit | pass |
| Financial reconciliation certification | pass |
| Security verification | pass |
| Production build | pass |
| **Full browser regression (1,538 tests)** | **1,449 passed, 0 failed, 89 skipped, in 29.8 min** on the final head |
| Real document storage project, on a stack with a real object store | **22 passed** |
| Fresh business setup project, on a stack opening from empty | **21 passed** |
| Fresh-install membership project, on an ordinary stack of its own | **11 passed** |
| The four GitHub Actions gates, on `polytos-integration` | **not yet run** — the branch is unpushed, §9 |

### The browser regression, stated honestly

Three runs were started on this head. The first two were invalidated by **harness** defects,
both now fixed and both documented in `INTEGRATION-CONFLICT-MATRIX.md` §6b:

| Run | Reached | Outcome |
| --- | --- | --- |
| 1 | 104 of 1,538 | 12 failures, **all** caused by H-1: `stack.sh env` answered with a different database from the one the stack was serving. Invalid |
| 2 | 275 of 1,538 | 10 failures, **all** caused by H-2: the shim process had died, so every page afterwards was the login screen. Invalid |
| 3 | **all 1,538** | 1,448 passed, 1 failed, 89 skipped, 30.4 min. The one failure was test isolation — below |
| 4 | **all 1,538** | **1,449 passed, 0 failed, 89 skipped, 29.8 min.** The final head, after the audit-label correction. **This is the result.** |

**No result is claimed for runs 1 and 2.** Run 4 is the result. It was run after the Phase 9
audit-label correction, because run 3 predates a change to a rendered page and a regression
result that does not match the head it is quoted for is not a result. Both cover all seven
Playwright projects: `setup` 6, `desktop` 832, `tablet` 90, `mobile` 572, `opening-business`
19, `document-storage` 16, `fresh-install` 5.

The 89 skipped are the two projects that step aside on an ordinary stack —
`opening-business`, which needs an installation nobody has configured, and the
document-storage suite's object-store cases. Both were then run on the stacks they do need;
see below.

### Run 3's one failure, and why it was not an integration defect

`pwa.spec.ts:323` — "a shared counter machine › the next person's pages are not the previous
person's" — timed out waiting to leave `/login`. The page snapshot shows why, and it is the
application being right:

> Too many sign-in attempts. Wait a few minutes and try again.

The sign-in limiter allows eight attempts in five minutes **per IP**, and every spec in a run
shares one IP. `auth.spec.ts` deliberately spends twelve attempts proving the limiter refuses
the ninth. Whether the shared-counter block — which signs in four times for real — could sign
in at all therefore depended on which of the two ran first in the window. Before the merge the
order happened to be kind. Afterwards it was not: Track B's agency specs sit alphabetically
between them and changed the timing.

**Corrected, and corrected the way the repository already does it.** The block now resets its
own sign-in budget in `beforeEach`, exactly as `auth.spec.ts` and `security.spec.ts` have
always done — both of which carry a comment saying they spend attempts deliberately and so
start from a clean budget. `pwa.spec.ts` was the one block that signed in for real without
doing so.

**Nothing was weakened to get this green.** The limiter is unchanged, and that it refuses the
ninth attempt is still proved by `auth.spec.ts`. Verified by re-running all three specs that
touch sign-in limits together — `pwa`, `auth` and `security`: **63 passed**, including
"repeated wrong guesses are eventually refused by the limiter" and the export-budget tests.

### The three projects run 3 could not cover, each then run on a stack of its own

Run 3 was one ordinary stack, and three of the seven projects are defined precisely because
they cannot share one. Inside run 3, `opening-business` stepped aside as designed and
`document-storage` had no object store to talk to. Each was therefore run again, properly:

| Project | Stack it needs | Result |
| --- | --- | --- |
| `document-storage` | `E2E_STORAGE=1` — a real Supabase Storage service | **22 passed** |
| `opening-business` | `E2E_OPENING_BUSINESS=1` — an installation where only the bootstrap Owner exists | **19 passed** in 49.4 s |
| `fresh-install` | an ordinary stack on a database of its own | **11 passed** in 16.2 s |

All three were then **run again on the accepted head `4bc1570`**, because §2 of the acceptance
order is explicit that the ordinary CI browser gate does not stand in for them, and because a
first attempt at running them back to back was not trustworthy: `eval "$(stack.sh env)"`
exported `E2E_STORAGE=1` into the shell, which then leaked into the next `stack.sh up`. The
opening stack failed its bootstrap, `opening-business` reported **"19 skipped"**, and
`fresh-install`'s own setup failed. A skip is not a pass, so none of that was recorded as one.

Each project was re-run on its own, in a shell with the harness variables explicitly unset
(`env -u E2E_STORAGE -u E2E_STORAGE_URL -u E2E_PG_DB -u E2E_OPENING_BUSINESS`), on a database
of its own:

| Project | Database | Result on `4bc1570` |
| --- | --- | --- |
| `document-storage` | `lending_store2_e2e` | **22 passed** |
| `opening-business` | `lending_open3_e2e` | **19 passed** in 49.4 s, `up=0` |
| `fresh-install` | `lending_fresh3_e2e` | **11 passed** in 16.2 s, `up=0` |

The nineteen `opening-business` tests are the whole opening story end to end: the bootstrap
Owner signing in for the first time and being made to change the password, the trading name,
the Manager and the Secretary/Treasurer being created, all five sections of Membership Settings
being answered, the monthly convention being chosen, enrolment opening, the Secretary
registering the first customer and enrolling them as a member, and that member signing in to
the portal and reaching their own sections and no staff route.

That completes §6's "real document storage tests" and "fresh business setup tests": the
supporting-document upload is now verified through a browser against **real object storage**,
and a business **opening for the first time** is verified from an empty installation through to
a configured one.

`fresh-install` needs its own database rather than its own mode, because it answers the
write-once monthly repayment convention; on a shared stack that answer would retire the open
decision several other suites exist to demonstrate. It is why that project must run last, and
`playwright.config.ts` asserts at load that it does.

**One environment note, for whoever runs this next.** `document-storage` needs a container
runtime, and the daemon is not running when a fresh cloud container starts: the first attempt
failed with "Cannot connect to the Docker daemon", which looks like a harness fault and is
not one. `dockerd` has to be started by hand first. CI is unaffected — its runner has Docker
already.

---

## 6. Phase 9 usability audit

Begun as an audit under §7 of the preliminary authorization; **corrections are now authorized**
by §4 of the acceptance order, and three have been made. `PHASE-9-AUDIT.md` is the record, with
route, role, viewport, severity, root cause, before, correction, after, verification and
outstanding dependencies for each.

**438 page loads.** 234 at three viewports as the Owner, the Secretary/Treasurer and a
borrower; 204 more walking the navigation the shell itself renders for the Manager, a Member
and a non-member Client, again at three viewports. **Six findings in all**, and the three §4
authorizes correcting are corrected:

| Finding | Class | State |
| --- | --- | --- |
| **F9-01** two `<main>` landmarks on any in-application 404 | HIGH | **corrected** — one `<main>` on all seven shell-and-viewport combinations |
| **F9-05** raw machine identifiers in the audit trail's Action column and filter | HIGH | **corrected** under §7 of the earlier order; a genuine integration defect |
| **F9-06** the audit trail's before-and-after rendered as raw JSON | MEDIUM | **corrected** — field-by-field rows; 0 braces, 0 bare nulls, 0 quoted keys left on the page |
| **F9-04** a route constant pointing at no page | LOW | **corrected**, with a guard test over all 84 static constants |
| **F9-02** copy addressed to a developer | MEDIUM | **held** — it is on the same provider-category page as F9-03, which §5 excludes. Replacement wording is written down, ready to apply |
| **F9-03** "Installed with the schema" in the category revision history | LOW | **held** — it is on provider category configuration, which §5 excludes until Phase 7 lands |

**No capability, role, permission, financial rule or migration was touched by any of it**, and
no payment-method component was opened. §6's instruction is satisfied by measurement rather
than by assertion: a Manager is offered 51 destinations and refused `/users/new`, `/audit` and
`/settings/products/new` on a clean "You do not have access to that" page; a Member is offered
three portal destinations a Client is not; and a Client who types one of those URLs is neither
refused nor shown anybody else's data — they are told, in plain words, that membership is
separate from borrowing and whom to speak to.

---

## 7. Phase 7 dependencies still outstanding

| | What | Effect here |
| --- | --- | --- |
| 1 | **Phase 7 is not complete.** Claude 2 is finishing it on `polytos-finance-agency` | This integration is preliminary by definition. The final Phase 7 changes merge separately, after certification |
| 2 | **F17 — payment methods are hardcoded** | 7 database CHECK constraints and 23 TypeScript modules. Two of the affected tables are Track A's, so F17 will touch the merged result, not just Track B's half |
| 3 | ~~Phase 6 awaiting client approval~~ | **Closed. Phase 6 is accepted** — the client's Final Integration and Release Certification order of 7 December 2026 says so in terms, and instructs that its navigation approval no longer be treated as outstanding. The Agency rail's shape is settled; the fifteen held screenshots now wait on Phase 7's final interfaces alone |
| 4 | **The 25 Phase 7-dependent acceptance scenarios cannot be run** | Specified and fixtured — `ACCEPTANCE-TEST-MATRIX.md` §7, `tests/e2e/specs/phase7-acceptance-fixtures.ts` — but they address interfaces that do not exist on this branch: `agency_provider_categories`, `cash_account_kinds`, `payment_channels`. Nothing was stubbed to make them pass |
| 5 | **Track B's own four-gate failure is diagnosed but not fixed** | `PHASE-7-INDEPENDENT-REVIEW.md` is a read-only analysis, forwardable to Claude 2. The database security gate and the browser gate both fail on `f0aa6f7`. Track B was not modified |

---

## 8. The outstanding delivery register

§10 of the acceptance order: *"Do not implement without separate authorization. Preserve these
in the outstanding delivery register. Do not silently remove them from the roadmap."* This
section is that register. Nothing on it has been implemented, and nothing has been dropped.

| # | Outstanding business decision | Where it is assessed | State |
| --- | --- | --- | --- |
| Q7 | **Membership terms acceptance enhancements** — a member's acceptance of changed terms | `INTEGRATION-HANDOVER.md` §2 and the Phase 8 review | **awaiting authorization.** Reviewed, not built. The present behaviour is recorded, not altered |
| Q8 | **Customer photograph access changes** | `CLIENT-DOCUMENTATION-PLAN.md`, and the `document-storage` project's refusal tests | **awaiting authorization.** The current refusals are verified and unchanged |
| Q9 | **Historical customer and loan portfolio import** | `EXISTING-PORTFOLIO-IMPORT-ASSESSMENT.md` | **awaiting authorization.** The capability does not exist. The assessment stands, including its warning that a historical disbursement or repayment must never be posted as a newly occurring financial transaction |

Carried forward from the earlier authorization, and still true: none of the three has been
begun, and each remains on the roadmap.

---

## 9. The blocker of 7 December, and how it was cleared

**Resolved.** §1 of the acceptance order approved Option B — *"a narrowly scoped harness-only
correction on `polytos-customer-lending`"* — and it has been carried out and certified.

### What the defect was

Track A commit `017af63` added storage mode to `tests/e2e/harness/stack.sh` and, with it, an
unconditional `E2E_STORAGE_URL=""` on every ordinary stack. The shim read that with `??`, which
treats an empty string as a value, so its "no object store here, 503" guard was bypassed and
the first signed-URL request threw `TypeError: Invalid URL` out of an unguarded request
handler — **killing the shim process**. Every page after that point was the login screen.

At `23e084d` that cost Track A's browser gate **635 failed / 598 passed / 128 skipped in 5.6
hours**, with the first failure at test **266**, `benefits.spec.ts › a claim awaiting
approval` — immediately after test 265, the claim with documents attached, whose signed-URL
request is the one that killed the shim. The same test, the same order, the same boundary as
two local runs.

### The correction, and what it is certified at

| | |
| --- | --- |
| **Branch** | `polytos-customer-lending` |
| **Commit** | **`17493c2`** — *"Stop the harness shim dying on a signed URL, and make `env` answer for the stack it is"* |
| **Scope** | exactly two files: `tests/e2e/harness/shim.mjs` and `tests/e2e/harness/stack.sh`. **No application code, no migration, no test weakened.** |
| **CI run** | **47752384228** |
| **Result** | **all four gates green** — browser E2E, security release rehearsal, database (real PostgreSQL), and checks/unit/integration/build |
| **Browser gate** | **31 minutes**, against 5.6 hours of failures at `23e084d` |

Both halves of the contract were changed, so neither file alone can resurrect the defect:
`shim.mjs` reads the variable with `||` and carries a comment saying why `??` is wrong, and
`stack.sh` carries a comment above the line that sets it saying the same thing from the other
side. The handler is wrapped and the process now logs an `uncaughtException` and stays up
instead of dying mid-run.

### Reconciliation with `polytos-integration`, without duplicating it

§1 also says: *"Do not duplicate the same implementation when reconciling the corrected Track A
checkpoint with `polytos-integration`. Verify that the patches are equivalent and preserve both
histories safely."* That was done by measurement, and nothing was merged, cherry-picked or
force-pushed:

- `17493c2` touches **two** files and nothing else.
- Both are **byte-identical** on the two branches — `git hash-object` gives
  `b41f4e4471277e8a7bd3b35f5bf0c60ac5cb57a8` for `shim.mjs` and
  `f0424988c28421c4ced07124489295a2b70d717d` for `stack.sh`, on Track A's head and on the
  integration head alike.
- `17493c2` is therefore the **only** Track A commit absent from `polytos-integration`, and its
  entire content is already present there. There is nothing to apply, and applying it anyway
  would have produced the duplicate §1 forbids.

Both histories stand as they were written.

---

## 10. Where the work stands now

| | |
| --- | --- |
| **Integration branch** | `polytos-integration` |
| **Certified head** | `ef46797` — CI run **47760349538**, **all four gates green** (checks/unit/integration/build 3m34s, security release rehearsal 3m54s, database 6m37s, browser E2E 38m55s) |
| **Accepted checkpoint** | `4bc1570` — verified independently by the client, CI run **47677944259**, all four gates green |
| **Track A checkpoint** | `17493c2` — CI run **47752384228**, all four gates green |
| **Track B / Phase 7** | `polytos-finance-agency`, `8a97304`, three failed gates. **Claude 2's. Not touched, not modified, not finished on their behalf** |

**The three isolated browser projects were run again on the consolidated head**, after the
Phase 9 corrections, each on a database of its own and in a shell with the harness variables
unset: `document-storage` **22 passed** in 18.5 s, `opening-business` **19 passed** in 49.3 s,
`fresh-install` **11 passed** in 14.0 s.

**No privilege was created by the merge or by Phase 9, and the arithmetic says so.** Grants on
the integrated build total **299**, which is exactly the union of Track A's 297 and Track B's
298 — nothing granted that neither track granted, nothing either track granted missing.
`PHASE-9-AUDIT.md` §9.5 has the table and names the three grants that differ.

Done since acceptance:

1. Track A's harness correction certified at `17493c2`, and reconciled with the integration
   branch by verifying equivalence rather than by duplicating the patch.
2. All three isolated browser projects re-run on `4bc1570`, each on its own stack and its own
   database: `document-storage` 22 passed, `opening-business` 19 passed, `fresh-install` 11
   passed.
3. Three Phase 9 corrections, each independently verified, with before-and-after evidence.
4. Pass P-H: the Manager, Member and Client roles, 204 page loads, 0 defects.

**One mistake of mine, recorded rather than tidied away.** §12 of the acceptance order says
*"Avoid unnecessarily cancelling running CI through repeated documentation-only pushes."* I
pushed the documentation commit `66e2f80` while `c751575`'s browser gate was still running, and
GitHub cancelled it. Three of that run's four gates had already finished green — checks,
database and security release rehearsal — and the fourth was cut at about forty minutes.
Nothing is lost: `66e2f80` contains every line `c751575` did, so its own run gives the browser
gate the same code. But it cost CI time for no reason, and the remedy is the obvious one:
hold documentation changes locally until the gate in flight reports.

5. Phase 10 scenarios written as twelve executable stages, `FINAL-OPERATIONAL-TEST-PLAN.md`
   §9, covering everything not dependent on unfinished Phase 7.
6. Six user manuals drafted with 39 real screenshots, `docs/polytos-restructuring/manuals/`.
7. **The full combined regression and all four gates on the consolidated head `ef46797`: green.**
   This is the certification §12 asks for, and it is the figure to quote for the integration
   branch as it stands.

Queued, and not blocked on Claude 2:

8. F9-02's and F9-03's copy — held only because both sit on the provider-category page, which
   §5 excludes. The replacement wording is written down in `PHASE-9-AUDIT.md` §4, ready to
   apply the moment Phase 7 lands.
9. The Agency chapters of the manuals, deferred for the same reason.

**Stopping for approval, per §14, before merging the completed Phase 7 implementation and
before declaring Phase 9 complete.** Neither has been done.

---

## 11. What this document does not claim

- That the system is ready for the client. It is not; Phase 7 is unfinished.
- That this is final Phase 7 integration or production acceptance. It is neither.
- That Phase 10 is complete or verified. The scenarios are being written; §8 of the acceptance
  order is explicit that every one of them must be re-verified against the final integrated
  release.
- That Phase 9 is complete. `PHASE-9-AUDIT.md` §8 lists what it still owes.
- That the Phase 9 corrections are finished work. They are through CI — run **47760349538** on
  `ef46797`, all four gates — but §14 of the acceptance order stops short of declaring Phase 9
  complete without approval, and this document does not declare it.

---

## 12. The accelerated acceptance order of 7 December 2026

Authorization: *POLYTOS — Accelerated Operational Acceptance and Release Preparation*, against
the certified checkpoint `3aba281`. What follows is what it produced, and what it did not.

### 12.1 Phase 10, executed in preliminary form

Scenarios A–G are no longer a checklist. They are
`tests/e2e/specs/phase10-lifecycle.write.spec.ts` — **69 serial tests** in a Playwright project
of its own (`phase-10`), guarded by `E2E_PHASE_10=1`, which begins by asserting that the
installation holds exactly one non-client role and that the Owner still owes a password
change. If the database is not empty, the suite refuses to run.

| | Scenario | Tests | Result |
| --- | --- | --- | --- |
| A | Business setup, from the bootstrap Owner outward | 16 | 16 passed |
| B | Capital: recorded by one officer, verified by another | 6 | 6 passed |
| C | Customer management and data isolation | 6 | 5 passed, **1 skipped** |
| D | Ordinary lending, draft to cleared | 11 | 11 passed |
| E | Membership, enrolment to member loan repayment | 10 | 10 passed |
| F | Security and financial controls — nine refusals, each exercised | 9 | 9 passed |
| G | Financial reconciliation against the authoritative records | 11 | 11 passed |

**68 passed, 1 skipped, 0 failed**, across thirteen runs of the whole suite, each failure
root-caused before the next. It builds the business from nothing each time: the Owner changes
the bootstrap password, configures the company, creates the Manager and the Secretary, answers
the membership and lending decisions, and only then is there anything to lend.

**Ten corrections were needed to get there, and seven of them were corrections to the tests.**
Each of those seven is a place where the application refused correctly and the test had assumed
otherwise — a guarantor undertaking that cannot be recorded until the guarantor accepts it, a
loan that cannot be approved while a guarantor is missing a National Identification Number, a
payment form whose disabled Continue button *is* the refusal. They are written up individually
rather than silently fixed, because the refusals are the controls working.

**Three facts about the system came out of the run and are now documented:**

1. `1200 Loans Receivable` carries **principal only**; interest reaches `4100 Interest Income`
   on receipt. A reconciliation that expects receivables to equal total amount owed will be
   short by exactly the accrued interest, and will be wrong to complain.
2. The member loan product `ML` ships **inactive**. Membership can be fully configured and a
   member fully eligible, and the application still cannot be opened. This is now a numbered
   step in the setup manual (`manuals/D6-opening-a-business.md` §6a) and a test (A-16).
3. `approve_loan` **freezes** the membership reference rather than carrying it forward, so a
   draft member loan shows `membership = null` until approval.

**The one skip is C-04**, attaching a supporting document, which needs the object-storage
stack the `document-storage` project runs on its own; that project passes 22 tests on this
head. It is recorded as a skip in `ACCEPTANCE-TEST-MATRIX.md` §5, not as a pass. Two other
scenarios — F-08, a deactivated staff account, and F-09, an authorized reversal — skipped
themselves on their first implementation because they looked for the wrong control. Both were
made to run rather than accepted, because a skip is not an acceptance.

### 12.2 What this does not make true

**Phase 10 is not complete, and is not certified.** §2 of the order: *"Every preliminary
scenario must be rerun against the final integrated release."* The suite ran against the
preliminary integrated build, which does not contain Phase 7.

**The release verdict is NO-GO.** `RELEASE-READINESS-CHECKLIST.md` holds twelve conditions:
three satisfied, three qualified, six not. The six that are not cannot be closed from this
branch — they wait on Phase 7's completion, its certification, and the client's own
acceptance. §8 of that document sets out three things that *can* honestly be offered on
Wednesday morning, and recommends a demonstration of the verified core system rather than a
go-live.

### 12.3 The other deliverables of that order

| Document | What it is |
| --- | --- |
| `PHASE-7-INDEPENDENT-REVIEW.md` | Read-only analysis of Track B's failure on `f0aa6f7` / CI run 47758533223. Confirmed findings kept separate from hypotheses. Forwardable to Claude 2 as it stands |
| `PRODUCTION-RELEASE-PLAN.md` | The procedure for all fifteen items §5 names. Its §0 is the distinction the plan exists to make: **redeploying an older application does not reverse a database migration.** 251 migrations on disk, 15 pending against the believed production baseline. Production was not contacted, no backup was taken, no migration was applied, nothing was deployed |
| `RELEASE-READINESS-CHECKLIST.md` | The twelve go/no-go conditions, with evidence against each and a stated verdict |
| `ACCEPTANCE-TEST-MATRIX.md` | §5 is now the real Scenario A–G results, test by test. §7 is the 25 Phase 7-dependent scenarios |
| `manuals/D7`, `D8`, `D9` | Staff training checklist, troubleshooting guide by on-screen message, and the client demonstration running order |
| `DECISION-LOG.md` | Q7, Q8 and Q9 with their effect on Wednesday's delivery, and what the client must agree to defer |

### 12.4 Still stopped, and deliberately

Per §11 of the order and §14 of the one before it, and not done:

- Phase 7 is not merged. Neither development branch has been modified.
- Phase 9 is not declared complete.
- Phase 10 is not certified.
- Nothing is deployed, nothing is merged to `main`, production has not been contacted.
- **Final production readiness is not declared.**

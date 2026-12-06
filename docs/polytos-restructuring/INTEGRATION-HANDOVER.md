# POLYTOS — Preliminary Integration Handover

**Branch:** `polytos-integration`
**Date:** 6 December 2026
**Authorization:** POLYTOS — Accelerated Preliminary Integration Authorization
**Status:** preliminary integration performed and verified locally; **not pushed**, for the
reason in §9.

This is a **preliminary** integration, as §3 of the work order defines it. It is not Phase 7
acceptance, it is not final integration, and it does not make the system ready for the
client. Claude 2 remains free on `polytos-finance-agency`; neither development branch was
touched.

---

## 1. The exact commits integrated

| | Branch | Commit | CI at that commit |
| --- | --- | --- | --- |
| **Track A** | `polytos-customer-lending` | `23e084d4abea41e94c808b56b8b887e594a36dc4` | three of four gates green; the browser gate is **not** green — §9 |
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
| `document-storage` | `E2E_STORAGE=1` — a real Supabase Storage service | **22 passed** in 17.8 s |
| `opening-business` | `E2E_OPENING_BUSINESS=1` — an installation where only the bootstrap Owner exists | **21 passed** in 2.2 min |
| `fresh-install` | an ordinary stack on a database of its own | **11 passed** in 13.8 s |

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

Prepared, not completed. `PHASE-9-AUDIT.md` carries the findings as they are confirmed, at
desktop, tablet and mobile, classified CRITICAL / HIGH / MEDIUM / LOW with screenshots of
actual defects.

One finding is already confirmed and is worth naming here because it was found by accident
while diagnosing H-2, and it predates both tracks:

> **`app/not-found.tsx` renders its own `<main>`.** Inside the `(app)` route group the shell
> already provides `<main id="main-content">`, so any route that calls `notFound()` nests one
> inside the other and `locator('main')` resolves to two elements. It is an accessibility
> defect — two main landmarks on one page — and it is **not** caused by the merge: both tracks
> carry the file unchanged.

Per §7, no broad Phase 9 redesign was begun, and **no payment-method component was touched**;
those are Claude 2's, under restructuring.

---

## 7. Phase 7 dependencies still outstanding

| | What | Effect here |
| --- | --- | --- |
| 1 | **Phase 7 is not complete.** Claude 2 is finishing it on `polytos-finance-agency` | This integration is preliminary by definition. The final Phase 7 changes merge separately, after certification |
| 2 | **F17 — payment methods are hardcoded** | 7 database CHECK constraints and 23 TypeScript modules. Two of the affected tables are Track A's, so F17 will touch the merged result, not just Track B's half |
| 3 | Phase 6 is delivered and **not yet approved by the client** | The Agency rail's shape, and with it fifteen screenshots the manuals need — `CLIENT-DOCUMENTATION-PLAN.md` §9.2 |

---

## 8. Outside this authorization, and untouched

Per §9 of the work order, documented and **not implemented**:

- membership terms acceptance improvements (Q7);
- historical customer and loan portfolio import (Q9) — assessed in
  `EXISTING-PORTFOLIO-IMPORT-ASSESSMENT.md`; the capability does not exist;
- customer photograph access changes (Q8).

---

## 9. The one blocker, and it needs a decision

**Track A's browser gate at `23e084d` will not go green, and the reason is a harness defect I
introduced on Track A earlier today.**

Track A commit `017af63` added storage mode to `tests/e2e/harness/stack.sh` and, with it, an
unconditional `E2E_STORAGE_URL=""` on every ordinary stack. The shim read that with `??`,
which treats an empty string as a value, so its "no object store here, 503" guard was bypassed
and the first signed-URL request threw `TypeError: Invalid URL` out of an unguarded request
handler — **killing the shim process**. Every page after that point is the login screen.

- Track A's other three gates are green at `23e084d`.
- **The browser gate has now finished and failed: 635 failed, 598 passed, 128 skipped, in 5.6
  hours.** Its first failure is test **266**, `benefits.spec.ts › a claim awaiting approval`,
  immediately after test 265 — the claim that has documents attached, whose signed-URL request
  is the one that kills the shim. That is the same test, in the same order, at the same
  boundary as the two local runs. The diagnosis is no longer inference.
- The defect is **fixed on `polytos-integration`**, on both sides of the contract, and the fix
  is proved: the exact fatal request now returns 503 with its reason, the shim survives it, the
  ten tests it broke pass, and the full suite on the integration head is **1,449 passed, 0
  failed**.

**§1 of the work order says to confirm Track A's final CI is green before integrating it. §3
says not to modify either development branch.** At `23e084d` those two instructions cannot both
be satisfied, because making that gate green requires a commit on
`polytos-customer-lending`. So the merge is **committed locally and not pushed**, and the
choice is yours:

| Option | What it means |
| --- | --- |
| **A** | Authorize the push to `polytos-integration` with Track A's browser gate failed-and-explained rather than green, on the basis that three of four are green, the fourth's failure cause is identified, reproduced, fixed here and proved, and the integration branch's own four gates will then run on the repaired harness |
| **B** | Authorize a **harness-only** commit on `polytos-customer-lending` — the same `shim.mjs` and `stack.sh` change, no product code — so that Track A's gate can go green at a new Track A checkpoint, which is then the commit integrated |
| **C** | Hold everything until Phase 7 lands and integrate once, from checkpoints that are both green |

My recommendation is **B**: it leaves §1 satisfied rather than waived, it is the smallest
possible change to Track A, it touches no product code, and it repairs a gate that is
currently burning CI minutes on every push. It does mean one commit on a development branch,
which is why I have not done it.

---

## 10. Exact next steps

Blocked on §9:

1. The push of `a54faf6` and the commits above it to `polytos-integration`.
2. The four GitHub Actions gates on `polytos-integration`.

Not blocked, and in progress or queued:

3. The full browser regression on the repaired harness — **in flight**.
4. The `document-storage` project, on its own stack with a real object store.
5. The `opening-business` project, on its own stack from an empty database.
6. `PHASE-9-AUDIT.md`: the desktop, tablet and mobile passes, with screenshots.
7. Correction of integration-related usability defects only.

Stopping for approval, per §13, before **final Phase 7 integration** and before **any broad
Phase 9 implementation**. Neither has been begun.

---

## 11. What this document does not claim

- That the system is ready for the client. It is not; Phase 7 is unfinished.
- That Phase 10 is complete, started, or verifiable yet. It is none of those.
- That the browser regression has passed. It is running.
- That the `document-storage` and `opening-business` projects have been run on this head. They
  have not.
- That Track A's CI is green. It is not, and §9 is the whole story.

# POLYTOS — Integration Readiness Report

**Track A** `polytos-customer-lending` at `fcb53d7` · **Track B** `polytos-finance-agency` at
`1c66576` (inspected read-only) · Prepared 6 December 2026.

Companion documents: `INTEGRATION-CONFLICT-MATRIX.md`, `COMBINED-MIGRATION-PLAN.md`,
`FINAL-OPERATIONAL-TEST-PLAN.md`, `EXISTING-PORTFOLIO-IMPORT-ASSESSMENT.md`.

---

## 1. Verdict

**The two branches are ready to be integrated, and the integration is not authorized by this
document.** §4 of the work order reserves it for explicit approval after Phase 7.

Readiness is asserted on measurements, not on reading:

| Measured on a disposable trial merge of `fcb53d7` + `1c66576` | Result |
| --- | --- |
| Conflicting files | **10**, every resolution known and recorded |
| `tsc --noEmit`, whole repository | **0 errors** |
| `vitest --project unit --project integration` | **2,981 passed**, 0 failed |
| Combined migrations applied to an empty database | **250 of 250** |
| `npm run test:db`, all 19 database projects, combined schema | **2,794 passed**, 0 failed |
| Fresh install vs three upgrade paths | **identical schema**, `5853c12b…` |
| Existing staff identity across an upgrade from the released 236 baseline | **unchanged**, whole-row hashes identical |

The trial merge was never pushed. Neither branch was modified. `polytos-integration` was not
touched.

---

## 2. What each track brings

**Track A** — 33 commits, 3 migrations. Phase 3 (customer accounts and the portal), Phase 4
(ordinary and member lending, 28 browser scenarios), Phase 8 (Membership Settings replacing the
policy workflow: one screen, five Saves, no version numbers, no approvals, and the financial
integrity underneath untouched).

**Track B** — 25 commits, 4 migrations. Phase 5 (capital registration, cash vouchers) and
Phase 6 (the Agency rail restructured into the two mandated modules, provider registration
narrowed to its own capability, reports scoped by provider category). Phase 7 in progress.

Neither has merged the other. One common ancestor, `3751574`, so the merge is an ordinary
three-way merge.

---

## 3. The three verification gaps §2 asked to be closed

### 3.1 Supporting document upload — **CLOSED, with browser evidence**

Phase 4 recorded this as limitation L-1 and Phase 8 restated it as §16.1: *"supporting-document
upload is not verified through a browser against real object storage. The harness has no object
store."* It was named as gating production acceptance.

The premise turned out to be a property of the harness, not of the feature. The sandbox can run
a container runtime, so the **real** `supabase/storage-api:v1.28.3` now runs beside the harness
with its file backend — no paid service, nothing leaving the machine —
`tests/e2e/harness/storage.sh` starts it, and `shim.mjs` proxies `/storage/v1` to it.

| | |
| --- | --- |
| Storage schema | the service's own **44 migrations**, installed **before** the project's 250, which is the hosted order |
| Buckets | 6, **all private** |
| `storage.objects` policies | 15, RLS enabled |
| Result | **22 passed** on a stack built from nothing |
| Files actually written to the backend | 4 client documents, 1 loan document |

Verified through the real forms, not by calling SQL: authorized upload and the bytes present in
the store; metadata persisted; retrieval through a signed URL; an executable renamed `.jpg`
refused with nothing stored; the refusal explaining what to do and keeping what was typed; a
replaced photograph not destroying the one it replaced; an identity document stored privately
and opened through a one-minute signed URL; the Secretary/Treasurer not offered the controls and
refused the identity document; a customer refused the staff record, the exact object path, a
signed URL and an anonymous request; the Owner unable to delete; no in-place overwrite; a path
outside a known client folder refused.

**One correction worth recording**, because it is the kind of mistake that makes a suite lie:
four of those boundary probes first passed for the wrong reason. `page.request` resolves a
relative path against `baseURL`, which is the Next.js application — and the application has no
`/storage/v1` route, so a 404 from Next satisfied "status ≥ 400" and four authorization
boundaries "held" against a server that had never heard of them. They now go to the storage
service with a decoded session JWT, and a **positive reachability probe** (`GET
/storage/v1/bucket` → 200) runs first, so a refusal cannot be a wrong-server 404 again.

Evidence: `evidence/document-storage/` — `acceptance-run.log`, `storage-environment.log`,
`customer-self-read.log`, 9 screenshots.

### 3.2 Fresh business setup through a browser — **CLOSED, with browser evidence**

Phase 8 §16.4: *"the empty-installation path is verified at the database layer, not in a
browser."*

`stack.sh` has a new mode that applies every migration and then runs **only**
`scripts/bootstrap-owner.ts` — the real production bootstrap, the one path that creates
authority from nothing — with no seed at all. The installation is genuinely empty, asserted
rather than assumed: clients 0, loans 0, memberships 0, journal entries 0, savings accounts 0,
staff 1, and the monthly convention unanswered.

**Result: 19 of 19 passed**, on a stack built from nothing. The walk: the Owner signs in and is
forced to change the bootstrap password; the dashboard of an empty business opens; company
settings saved and the trading name in the shell; Manager and Secretary/Treasurer created;
Membership Settings opened; the five sections saved; the monthly convention chosen; membership
available and intake open per activity; the enrolment screen open rather than explaining a
refusal; the Secretary signs in, changes their temporary password, registers a customer **with**
an online account in the same act; the login linked; the customer enrolled as a member with a
witness, a fee receipt of 30,000 and a savings account; the member signs in to their own portal
and reaches their membership and savings and no staff route.

Evidence: `evidence/opening-business/` — `acceptance-run.log`, `opening-state.log`, 19
screenshots.

**What the suite found, and what it did not.** Three of its own defects, now fixed, and one
finding about the product:

- A staff name was asserted with `.first()`, which picked the phone card the desktop viewport
  hides. The screen was correct.
- Four reads went to `membership_settings` for figures that live on `membership_policy_versions`
  — because in this system a *term* lives on a policy version and a save writes a new version
  rather than editing figures loans were priced from. Repointed at
  `membership_terms_baseline()`.
- **The suite was spending the business's sign-in budget.** Fourteen sign-ins in one minute
  against a limit of eight per five minutes, counted per address *and* per identifier, so the
  eleventh was refused and the suite failed two thirds of the way through on a section that was
  "not found" — on the sign-in page. The limiter was right. Each of the three people now signs
  in once and carries their session: three sign-ins against a budget of eight, with nothing
  relaxed. `resetRateLimits()` exists in the fixtures and is deliberately not used, because a
  suite that clears the counter cannot notice the day the application starts spending somebody's
  budget for them.

The finding about the product is §4.2 below.

**What still requires integrated Track B**, as §2.2 asks be documented: nothing in the
*membership* opening path. The steps an opening business cannot yet walk are Track B's —
registering a capital contribution, configuring an agency provider, opening an agent line,
setting float thresholds — and `FINAL-OPERATIONAL-TEST-PLAN.md` §3.1 rows 1.10 and 1.11 are
where they will be verified.

### 3.3 Test harness defects — **three corrected, one documented as not correctable**

| Defect | Correction |
| --- | --- |
| Phase 8 §16.2: bare `npm test` reports five database failures that are configuration, not code | Localised exactly: 110 of 111 `tests/db/*.test.ts` carry the `hasDatabase` guard and `guarantor-concentration.test.ts` did not. Guard added. **Measured: `vitest run --project db` with no `DATABASE_URL` now exits 0 with 91 skipped, previously 5 failures.** |
| Phase 8 §16.6: the `fresh-install` project depends on being declared last | Now **enforced at config load**: the config computes the project's position and throws, naming it, if it is not last. Proven by reordering deliberately — "must be declared last; it is at position 3 of 5" — then reverting. Playwright `dependencies` cannot express this: it would drag the other projects into `--project=fresh-install`. |
| Generated fixture and screenshot churn | `.gitattributes` marks `fixtures.json` and the evidence PNG/log files as generated so diffs stay legible. |
| `fixtures.json` cannot be untracked | **Documented rather than "fixed".** The `security-release-rehearsal` CI gate runs `scripts/rehearse-security-release.mjs` *before* any seed and reads the committed file. Untracking it breaks a required gate. |

**One thing these corrections had to get right and nearly did not.** Track A's two new browser
projects first *failed* when the stack they need was absent, on the reasoning that a skip is how
§16.1 and §16.4 survived two phases. That reasoning was wrong about CI: the `browser` gate runs
`npx playwright test` with **no project filter**, so as written both projects would have turned
a required gate red on every run. They now step aside, exactly as `fresh-install` does, and what
closes the two limitations is the recorded run rather than the guard. **Measured on the ordinary
seeded stack: 35 skipped, 6 passed, exit 0.**

Where Track B has changed the same harness, the required integration is recorded in
`INTEGRATION-CONFLICT-MATRIX.md` C-2, C-3 and C-4 rather than reimplemented here. In
particular Track B's hydration fix overrides `page.goto` for every spec in the suite; the
consequences for Track A's 610 navigations are measured in §5 of that document.

---

## 4. §3 — The membership acceptance-of-changed-terms limitation

Phase 8 §16.5: *"There is no self-service screen for moving an existing book onto new terms with
signed acceptances."* §3 asks what this means for the client's actual requirements and
contractual obligations, and asks for behaviour, risks and options — **not** a new policy and
not development. What follows is measured; the decision is the client's.

### 4.1 The existing behaviour, measured

Evidence: `evidence/membership-acceptance/acceptance-gap-measurement.log`. Read-only except for
one settings save made inside a transaction that was rolled back, on the local harness.

1. **At enrolment, acceptance is mandatory and is recorded.** `pending → active` is refused
   unless `membership_fee_is_posted()` **and** `membership_terms_are_accepted()` are both true
   (ADR-050). Measured on the opening-business installation: the one acceptance recorded is
   `witnessed_in_branch`, `verified`, with a signature name and a witness who is not the
   recorder.
2. **When an Owner saves a change, the new terms govern every existing member immediately.**
   Measured: all nine members moved from version 998.2 to 998.3 on one ordinary save.
3. **Their only recorded acceptance remains of the earlier version.** 998.2 for all nine.
4. **No control notices.** `membership_terms_are_accepted()` still returns **true** for all of
   them, because it compares an acceptance against `memberships.policy_version_id` — the version
   the membership is *held to*, frozen at enrolment — and not against the version now governing
   it.
5. **No member is notified.** There is no notification on a settings save.
6. **The machinery to record a later acceptance exists in full**, and is granted:
   `accept_membership_policy_version(...)` with five consent methods — including
   `member_portal` and `one_time_code` — a witness, an evidence digest and a verification
   status; and the four transition functions, which write a dated per-member assignment that
   `membership_governing_policy()` honours **first**.
7. **No screen reaches any of it.** No component offers `record_consent`;
   `/membership/policies/transitions` is a permanent redirect to Membership Settings. The only
   path is a server action nothing renders.

### 4.2 A second finding, from the same area, surfaced by the object store

Recorded, not changed. A customer cannot read **their own** photograph or identity document.
`client_documents_read` requires `clients:view` for a photograph and `clients:view_nin` for an
identity document, with no self-clause, and no customer role holds either. Measured: a Manager
uploads into that customer's own folder → 200; the customer reads it → refused; the customer
requests a signed URL → refused. The consequence is that
`app/(portal)/portal/profile/page.tsx`'s `signedDocumentUrl('clients', client.photoPath)` can
only ever return null for a customer.

This is a client decision, not a defect to fix unasked — and if a self-read is ever wanted, the
`id` kind must stay outside it. `evidence/document-storage/customer-self-read.log`.

### 4.3 What is and is not at risk

**Not at risk — and this is the larger half.** Nothing already recorded moves. An approved loan
keeps its rate, its term and every due date. A benefit claim is assessed under the terms it was
made under. A month already saved is judged against the minimum in force that month. The gap is
about *prospective* terms, never about rewriting history.

**At risk.** Whether a member's *new* application, deposit or claim may be priced on terms they
have not accepted depends on what the Polytos membership agreement says about varying terms —
which is a document this system has not been shown. Two readings:

- If the agreement permits the company to vary terms on notice, the current behaviour is
  correct and what is missing is the **notice**.
- If it requires each member's consent to a variation, then the system currently permits a
  variation without consent, keeps no record of who agreed to what, and no control flags the
  divergence. A member could dispute a new obligation priced on terms they never accepted, and
  the system would have no evidence either way.

**This report does not decide which reading applies, and deliberately does not assume members
must accept changed terms automatically.**

### 4.4 Options, for approval

| | Option | What it costs | What it gives |
| --- | --- | --- | --- |
| **A** | Do nothing; record the position | nothing | The terms in force govern; members are told at the counter. Acceptable only if the agreement permits variation on notice. |
| **B** | Notification only | small | A portal notice and a statement line when terms change. Removes "they were never told" without claiming consent. |
| **C** | Portal self-service acceptance **(recommended)** | moderate | The member sees what changed and accepts in their own portal. `member_portal` is already a supported consent method with a verification status. Nothing is blocked by non-acceptance, so it gathers evidence without risking anyone's access. |
| **D** | Counter-recorded acceptance | small–moderate | A staff screen over the existing `accept_membership_policy_version`, mirroring enrolment (`witnessed_in_branch` or `one_time_code`). The smallest build, and it reaches members who do not use the portal. |
| **E** | Enforce: refuse new applications until accepted | large, and risky | Strongest contractually. It requires redefining `membership_terms_are_accepted()` to compare against the **governing** version — which also changes the activation gate — and it can shut a member out of the programme over paperwork. Not recommended without a clear contractual requirement. |

**Recommendation: C and D together, after integration.** They share one database function and
one validator, they are additive, and neither can lock a member out. B is a subset of C and not
worth building separately. E should be considered only if the client's own agreement requires
consent to vary — and then with a transition period, because on the day it ships every existing
member is unaccepted.

**No development has begun on any of these.**

---

## 5. Preconditions for integration

1. Phase 7 complete on Track B, its four gates green.
2. Merge on a branch off Track A; resolve the ten conflicts per
   `INTEGRATION-CONFLICT-MATRIX.md` §3.
3. Regenerate `types/database.types.ts`; `tests/db/schema.test.ts` is the arbiter.
4. Regenerate — never merge — `work/financial-reconciliation.json` and
   `work/policy-upgrade-financial-report.json`.
5. Apply the 250 migrations from zero; `npm run test:db` green.
6. The six static and unit gates green.
7. The full browser regression, plus the three isolated projects each on its own stack.
8. Re-run the upgrade-from-236 rehearsal on the integrated branch.
9. Then `FINAL-OPERATIONAL-TEST-PLAN.md`.

---

## 6. Decisions waiting on the client

| | Question | Where |
| --- | --- | --- |
| 1 | Acceptance of changed membership terms: which option? | §4.4 |
| 2 | May a customer read their own photograph in the portal? | §4.2 |
| 3 | Authorize the integration, after Phase 7? | §5 |
| 4 | Scope the portfolio import, and answer §B.6's six questions? | `EXISTING-PORTFOLIO-IMPORT-ASSESSMENT.md` |
| 5 | Should F17 be planned against the combined schema rather than Track B alone? | `INTEGRATION-CONFLICT-MATRIX.md` §5 — it touches two of Track A's tables |

---

## 7. What this report does not claim

- That the integrated application has been tested in a browser. It has not. The trial merge was
  type-checked, and its unit, integration and database suites were run. No browser suite ran on
  it, and every row of `FINAL-OPERATIONAL-TEST-PLAN.md` reads `NOT VERIFIED` or `PER-TRACK`.
- That production is at 236 plus nothing else. The production migration ledger was not read,
  because the authorization forbids contacting it.
- That Phase 7 will merge as cleanly as Phase 6 does. F17 reaches into Track A's tables.
- That any Phase 9 or Phase 10 work has been started. None has.

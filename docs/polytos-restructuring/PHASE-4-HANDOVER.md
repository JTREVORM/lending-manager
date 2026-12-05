# POLYTOS — Phase 4 Handover

**Loan applications and member lending.** Track A, Claude 1.

| | |
| --- | --- |
| Phase | **4** — the draft loan application workflow, Secretary/Treasurer loan permissions, application usability, the approval and disbursement lifecycle, member lending, and the customer-portal regression |
| Authorized | 5 December 2026, by the client's work order, *with Phase 3's acceptance* (Decision H) |
| Branch | `polytos-customer-lending` |
| Started from | `db3b5e7039b6d2820f84046b16bf5903704708d1` — Phase 3, approved, all four CI gates green (run 47412966329) |
| Migration range | `20261204010000`–`20261204095959`. One used: `20261204010000` |
| Other track | Track B — Claude 2, branch `polytos-finance-agency`, phases 5, 6, 7. **Not merged. Not modified.** |
| Phase 8 | **Not started, and must not be.** *"Stop for my approval before beginning Phase 8."* |

**What this document is.** The client's §17 asks for one document carrying the original
defects, their root causes, the corrections, the lifecycle, the permissions, member-lending
readiness, the Phase 8 dependency, the files, the migrations, the shared-file changes, every
individual acceptance result, the browser evidence, the financial verification, the CI
results, the outstanding defects, the commit and the verdict. It is all here, in that order.

---

## 1. Where Phase 4 stands

| | |
| --- | --- |
| Implementation | Complete |
| Acceptance scenarios | **28 of 28** accounted for — §9 |
| Browser evidence | 50 screenshots, `evidence/phase-4/` |
| Defects found and corrected during the phase | 7 — §12 |
| Verdict | **PASS** — §13. All four CI gates green on the head `83a3b4f`, run 47531317545 |

Nothing in Phase 4's scope is left for a later session. Where a scenario could not be
exercised end to end in this harness it says so in §9 and in §12 rather than being counted
as proven; the one such case is the document *upload* itself, for which the harness has no
object store.

---

## 2. The original defects, and what caused them

The client's §4 states four operational problems. Each was reproduced in a browser first,
as the Secretary/Treasurer, before anything was changed.

### 2.1 A draft application could not conveniently be completed

**Reproduced.** On the seeded draft, of the seven actions the client's §5 names, the draft
application screen offered **two**: the guarantor picker and the document upload. There was
no way to continue the application, edit it, review it, submit it or cancel it.

**Root cause: placement and permissions, not analysis.** The actions were not missing from
the system. `Submit` and `Cancel` were on the *loan* page, at the bottom, under a heading
reading "Next step". `Edit` was a link in that page's header. A Secretary who had opened the
application screen — the screen the system itself sends them to — had to know to leave it,
scroll a different page to its end, and come back. The Phase 1 audit's reading (finding F8)
was right.

### 2.2 The application screen listed missing requirements but offered no way to resolve them

**Reproduced.** The screen stated each outstanding requirement as a sentence and stopped.
The guarantor picker that resolved the first of them sat four hundred pixels below the
sentence stating it, with nothing connecting the two.

**Root cause.** `describeLoanApprovalFailure()` returns *what is wrong*. Nothing in the
codebase answered *what to do about it*, and no screen linked a stated rule to the control
that satisfies it. The sixteen approval-failure codes were — and remain — correct; they were
diagnostics printed at somebody who had no route from the diagnosis to the fix.

### 2.3 The Secretary could not complete the whole loan preparation workflow

**Reproduced.** Two separate causes, and they needed separate corrections:

- the actions were on another page (§2.1); and
- `member_loans:create` was withheld from `secretary_treasurer`, so member lending could not
  be *prepared* at the counter at all.

A third, smaller cause was found while correcting the first: when a Server Action settles,
React 19 empties a form's uncontrolled controls. **60 answers across seven lending forms**
were discarded on every refusal, so a Secretary told to correct one field was handed an empty
form. A refusal cost a full re-entry instead of a correction. This is Decision B's second
list; the seven entries assigned to Phase 4 are now closed.

### 2.4 Member lending was unavailable because membership settings were not active

**Reproduced, and it is the documented design rather than a defect.**
`20261028001300_official_policy_version.sql` inserts the official membership policy with
`status = 'draft'` and `approved_at is null`, and `isActivityReady()` requires an active,
approved version carrying five specific decisions. On a database built from zero, member
lending, member savings and benefits are therefore closed.

**Root cause, and the boundary.** The remedy is a settings surface simple enough that a
business can switch member lending on — and that is **Phase 8's**, by the client's own
instruction: *"Phase 8 owns the replacement of complicated membership policy workflows with
simple Membership Settings. Do not prematurely rewrite the entire membership policy
architecture during Phase 4."* Phase 4 therefore proves the member-lending *workflow*
against a valid configuration and documents exactly what Phase 8 must deliver. Decision D9.
§6 of this document is that distinction, stated as the client's §9 requires.

---

## 3. What was implemented

### 3.1 The application page is now the working screen

`app/(app)/loans/[loanId]/application/page.tsx`, with three new components.

The page opens with **"What to do next"** — `components/loans/loan-application-actions.tsx`
— carrying all seven actions the client's §5 names:

| §5 action | Where it now is |
| --- | --- |
| Continue the application | The action panel, first, when answers are outstanding |
| Edit the application | The action panel |
| Add or select guarantors | The action panel, and the panel it scrolls to |
| Attach supporting documents | The action panel, and the panel it scrolls to |
| Review the application | The action panel, and §3.3's review section |
| Submit for approval | **Beside the statement of whether the application is ready**, not on another page |
| Cancel the draft | The action panel, under `loans:cancel_draft` |

**What is deliberately *not* here.** Approval, rejection, return and disbursement. Those are
the checker's acts and they stay on the approver's screen. Maker and checker do not share a
page, and the client's §6 is explicit that the Secretary gets none of them.

### 3.2 Every outstanding requirement now carries a remedy and somewhere to go

`lib/domain/loan.ts` gained `LOAN_BLOCKER_TARGETS`, `LoanBlockerResolution`,
`resolveLoanApprovalFailure()` and `partitionLoanBlockers()`;
`components/loans/loan-application-blockers.tsx` renders them.

- Each of the sixteen approval-failure codes now resolves to an `explanation` (what is
  wrong — unchanged), a `remedy` (what to do, which was missing from every screen) and a
  `target` (where to go). The map is exhaustive over `LoanApprovalFailure` **by the type
  system**: a seventeenth code will not compile without an entry, and a unit test asserts
  the same at runtime.
- The list is **partitioned**. What the person at the counter can clear comes first; what
  waits on an Owner's decision comes second, under its own heading, with the remedy naming
  who to go to. A blacklisted borrower is not a button the Secretary should be offered — a
  screen that offered one would be offering a refusal.
- `target` is a route, not a rule: the page routes, and does not restate the lending rules.
  Two of the sixteen codes mean the record itself has gone, and resolve to `none`, because
  there is nowhere to send anybody but back.

**The diagnostic machinery is untouched**, as the client's §5 requires.
`public.validate_loan_for_approval` is the same function `approve_loan` calls; no rule was
added, removed or weakened.

### 3.3 The review section — the fourteen facts of §7

`components/loans/loan-application-review.tsx` displays all fourteen: borrower, loan
product, loan purpose, requested principal, interest rate, interest calculation method, loan
duration, repayment frequency, guarantor requirements, applicable charges, the estimated
instalment schedule, the total contractual repayment amount, supporting documents and the
outstanding application requirements.

Two of those were on **no** screen before this phase: the estimated instalment schedule and
the total contractual repayment. Both are computed by `public.calculate_loan_breakdown` — the
function `approve_loan` itself uses — so the figure quoted to a borrower comes from the
arithmetic that will be stored, not from a second implementation of it.

### 3.4 Seven lending forms now keep what was typed

`useFormValues` (`components/ui/form-values.ts`, built in Phase 3) applied to
`application-details-form` (19 answers), `loan-guarantor-section` (16),
`loan-collateral-panel` (7), `loan-recovery-panel` (7), `loan-form` (6),
`loan-documents-panel` (3) and `member-loan-application-form` (2).

The file input in `loan-documents-panel` is the one answer that cannot be kept: no browser
lets a page refill one, which is a security property rather than a gap. The refusal now says
so plainly, and only after a submission has actually been refused — the same settlement
Phase 3 reached for client documents.

### 3.5 The counter may prepare a member loan — migration `20261204010000`

`20261204010000_counter_prepares_a_member_loan.sql`, the first of Track A's reserved range,
forward-only, 195 lines. It does one thing and asserts a great deal:

- grants `member_loans:create` to `secretary_treasurer`, `on conflict do nothing`;
- re-asserts, in the same transaction, that the capabilities the client's §6 withholds are
  still withheld from that role — and **validates its own capability names against
  `public.permissions` first**, because `permission_key in (...)` cannot fail on a key that
  does not exist. The first draft of that check named three capabilities that are not
  capabilities in this system; all three assertions would have passed while checking
  nothing;
- re-asserts that `owner_admin` still holds `loans:approve` and `loans:disburse`;
- rewrites the capability's own `description` in `public.permissions`, so the sentence a
  reader meets in the capability list says what the grant does **and** what it stops short
  of: *"Confers no decision: approval runs through loans:approve, and every eligibility rule
  … is enforced … regardless of who holds this."*

`lib/permissions/permissions.ts` carries the same grant, and `tests/db/permissions.test.ts`
holds the two representations identical.

---

## 4. The loan lifecycle, as verified

Registration → draft → resume → complete the requirements → submit → an authorized
approval → disbursement → repayment → closure, each step driven in a browser by the role
that performs it, against the production build and a real PostgreSQL with all 244 migrations
applied.

| Step | Who | Verified by |
| --- | --- | --- |
| Register a borrower, with a portal login | Secretary/Treasurer | P4-01 (and P4-20 for the login) |
| Prepare a draft application | Secretary/Treasurer | P4-01 |
| Leave it and resume it | Secretary/Treasurer | P4-02 |
| Edit the permitted details | Secretary/Treasurer | P4-03 |
| Add the required guarantors | Secretary/Treasurer | P4-04 |
| Attach supporting documents | Secretary/Treasurer | P4-05 (see §12, L-1) |
| Clear the outstanding requirements | Secretary/Treasurer | P4-06 |
| Submit for approval | Secretary/Treasurer | P4-08 |
| Cancel an unapproved draft | Secretary/Treasurer | P4-09 |
| Approve | Owner/Manager | P4-12 |
| Reject | Owner/Manager | P4-13 |
| Disburse | Owner/Manager | P4-15 |
| Record a repayment | Secretary/Treasurer | P4-18 |
| Close on full repayment | — | P4-24, P4-23d |

**No dead end was left.** Every refusal in the lifecycle states its reason and, where the
person reading it can act, offers the action. Rejection goes through the existing
`reject_loan` workflow, which records `status = 'cancelled'`, `closure_kind = 'rejected'` and
the reason — it does not delete the application.

**The controls that were not weakened**, each asserted rather than assumed:

| Control | Scenario |
| --- | --- |
| The maker cannot be the checker | P4-11 — no approval or disbursement control is rendered for, or reachable by, the Secretary |
| An approved loan's terms are frozen | P4-14 |
| An approved or disbursed loan cannot be cancelled at the counter | P4-10 |
| Cash must be there before it leaves | P4-16 — `assert_cash_funds_available`, P0001, the database's own message passed through verbatim |
| The same money cannot be released twice | P4-15 and P4-17, in one test, from a second tab served while the loan was still approved |
| One customer cannot read another's loans | P4-20 |

---

## 5. Updated permissions

The Secretary/Treasurer, after Phase 4. Every row was verified in a browser, not only in the
capability table.

| The client's §6 operation | Capability | State |
| --- | --- | --- |
| Prepare an ordinary loan application | `loans:create` | Held since Phase 2 |
| Prepare an eligible member loan application | `member_loans:create` | **Granted by Phase 4** — `20261204010000`, Decision D10 |
| Save and resume a draft | `loans:create` + `loans:update` | Held |
| Edit permitted application information | `loans:update` | Held |
| Manage guarantors | `guarantors:create`, `loans:manage_guarantors` | Held since Phase 2 |
| Attach supporting documents | `loans:manage_documents` | Held |
| Review the application | `loans:view` | Held |
| Submit for approval | `loans:submit` | Held |
| Cancel an unapproved draft | **`loans:cancel_draft`** | Held since Phase 2 (`20261203000100`, `20261203000300`, Decision D1). Phase 4 put the control on the screen |
| Record an authorized repayment | `payments:create` | Held |

**Withheld, and verified withheld** — the client's §6, and the migration re-asserts each in
the same transaction that makes the grant:

`loans:approve` · `loans:disburse` · `loans:cancel` (an approved loan) · `payments:reverse` ·
`savings:reverse` · the write-off capabilities.

**There is no `member_loans:approve`, and that is deliberate** — it predates this phase
(`20261021000100`). A member loan is approved through `loans:approve`, which the counter does
not hold, and every eligibility rule is enforced inside `validate_loan_for_approval`
whoever the approver is. A separate approval capability would let a business grant
member-loan approval to somebody it does not trust with lending. Phase 4 did not change
this and does not propose changing it.

Navigation, route guards, server actions, the RPC authorization and RLS were each checked:
P4-11 drives the interface, and the RPCs refuse the counter's own session independently of
what the interface renders.

---

## 6. Member lending — two different kinds of readiness

The client's §9 asks for these to be *clearly distinguished*. They are not the same thing and
the difference is the whole of Decision D9.

### 6.1 What Phase 4 proves — the workflow

Against a **valid membership configuration in an isolated test fixture**, a member loan was
prepared at the counter, submitted, approved with the savings pledge taken, disbursed on a
weekly cadence, collected in full, closed, and the pledge released — P4-21, P4-23a to
P4-23d. Every eligibility rule the client's §9 lists was exercised against the live
`assess_member_loan_eligibility` RPC and found enforced: membership status, the minimum
membership period, the savings requirement, the savings-to-loan multiplier, the minimum and
maximum amounts, the rate and method, the duration, the frequency, the guarantor
requirement, the penalties, and the member's existing obligations.

P4-22 refuses three ineligible members and a non-member, and for each one **reads that
member's own `blocking_reasons` out of the database and asserts every reason appears on the
screen** — so the explanation the member is given is the database's, not a paraphrase.

No eligibility rule was bypassed, and no financial term the business has not configured was
activated. No additional user-facing policy approval was introduced.

### 6.2 What Phase 8 must accomplish for a fresh production installation

On a database built from zero, member lending is **closed**, and nothing in Phase 4 opens it.
For a fresh production installation to lend to members, Phase 8 must deliver a settings
surface through which a business can:

1. **Activate membership** — supersede the shipped draft policy with an approved, active
   version. `20261028001300_official_policy_version.sql` ships `status = 'draft'`,
   `approved_at is null`, and `isActivityReady()` will not open member lending, member
   savings or benefits until that changes.
2. **Decide the five decisions `isActivityReady()` requires**, through ordinary settings
   rather than the present policy-drafting, approval and transition workflow.
3. **Answer the month-anchor question.** `repayment_frequencies.month_anchor` is undecided
   for monthly member cadences. The member-loan screen states this itself, in full, today:
   the database **refuses** a term it cannot schedule rather than guessing a date — asserted
   by P4-M, which also asserts that a term the policy *can* schedule is priced normally.
   This is the one place where an unconfigured policy is visible to a user, and it is visible
   as a refusal with a reason, which is the correct behaviour until Phase 8 decides it.
4. **Replace the complicated workflow, not the version freezing.** An approved member loan is
   priced against the policy version in force when it was approved — `approve_loan` writes and
   freezes `loans.membership_id`. Phase 8 must keep that property; discarding it would make an
   approved loan repriceable.

**Phase 4 is therefore workflow-ready and not fresh-install-ready, and the two must not be
read as one.** Phase 8 is **not authorized** and has not been started.

---

## 7. Files changed

### Migrations — one. The repository stands at **244**, all forward-only.

| | |
| --- | --- |
| `20261204010000_counter_prepares_a_member_loan.sql` | §3.5. Within Track A's reserved range. No historical migration was edited. |

### Product code

| File | What changed |
| --- | --- |
| `app/(app)/loans/[loanId]/application/page.tsx` | The working screen: the action panel, the partitioned requirements, the review |
| `components/loans/loan-application-actions.tsx` | **New** — the seven §5 actions |
| `components/loans/loan-application-blockers.tsx` | **New** — each requirement with its remedy and its route |
| `components/loans/loan-application-review.tsx` | **New** — the fourteen facts of §7 |
| `lib/domain/loan.ts` | `LOAN_BLOCKER_TARGETS`, `LoanBlockerResolution`, `resolveLoanApprovalFailure`, `partitionLoanBlockers`, `capabilitiesForTransition` |
| `lib/loans/actions.ts` | A new draft lands on its own application page (§12, D-6) |
| `lib/data/products.ts` | `getRepaymentFrequencyLabel` — the raw cadence key was being rendered |
| `lib/permissions/permissions.ts` | `member_loans:create` for the Secretary/Treasurer; the transition-capability correction |
| `components/loans/application-details-form.tsx`, `loan-collateral-panel.tsx`, `loan-documents-panel.tsx`, `loan-form.tsx`, `loan-guarantor-section.tsx`, `loan-recovery-panel.tsx`, `loan-lifecycle-panel.tsx`, `components/member-loans/member-loan-application-form.tsx` | §3.4 — the 60 answers |

### Tests

| File | What it is |
| --- | --- |
| `tests/e2e/specs/phase4-lending.write.spec.ts` | **New**, 1,747 lines — scenarios 1 to 20, 24 and 25, and the reconciliation |
| `tests/e2e/specs/phase4-member-lending.write.spec.ts` | **New**, 671 lines — scenarios 21, 22, 23 and the Phase 4/Phase 8 boundary |
| `tests/e2e/specs/phase4-lending.spec.ts` | **New**, 155 lines — the workbench at desktop, tablet and mobile |
| `tests/unit/loan-blockers.test.ts` | **New** — the resolution map, exhaustively |
| `tests/unit/loan-validation.test.ts`, `tests/unit/permissions.test.ts` | Updated for the above |
| `tests/e2e/specs/loan-lifecycle.write.spec.ts` | Follows the new landing page |
| `tests/e2e/specs/member-loans.spec.ts` | The capability boundary this phase moved — §12, D-7 |

---

## 8. Shared files, and Track B

The client's §13 requires shared changes to be narrow and every overlap documented. All four
Track A changes to a shared file are **additive**, as `PARALLEL-DEVELOPMENT-PLAN.md` §4
requires.

| Shared file | Track A's change | Why it cannot collide |
| --- | --- | --- |
| `tests/e2e/harness/seed.mjs` | A **17th** person and one more enrolled member, under new manifest keys `memberships.preparing` and `memberClients.preparing` | Appended. No existing index, key, figure or assertion moved. Every seeded member already carried a live loan, was asserted about by `member-loans.spec.ts`, or was consumed by `member-loans.write.spec.ts` — none could carry a full member-loan lifecycle |
| `tests/e2e/specs/fixtures.ts` | Two `readonly` fields for those keys | Additive |
| `tests/e2e/specs/evidence.ts` | `EVIDENCE_PHASE_4`, `evidencePhase4()` | Additive; the Phase 2 and Phase 3 helpers are untouched |
| `playwright.config.ts` | `phase4-lending` added to the tablet project's `testMatch` | One alternation added to an existing regex |
| `lib/permissions/permissions.ts` | One grant, and the transition-capability correction | §3.5 |

**Track B's change, recorded and not overwritten.** Integration consideration **I-1** in
`CUSTOMER-LENDING-HANDOVER.md` §5.1: Track B parameterised the PostgREST port in
`tests/e2e/specs/forced-password-api.spec.ts` so its isolated stack can run the
forced-password boundary tests. Track A has **never touched that file** — the diff against
the common ancestor is empty — so it merges one-sided. Track A agrees with the change on its
merits and will adopt it as-is. It was read from `origin/polytos-finance-agency` without
merging; nothing of Track B's was fetched into the working tree and no Track B branch was
modified.

---

## 9. The 28 acceptance scenarios, individually accounted for

The client's §11, in its own order and its own words. Every row was driven **in a browser,
with a real authenticated session, against the production application build** —
`tests/e2e/harness/stack.sh`: a real PostgreSQL 16 with all 244 migrations, the real
PostgREST 12.2.3 binary, and `next build` output. SQL and RPC calls appear only where the
client's §11 permits them — preparing a fixture, and verifying a result independently — never
in place of the workflow.

| # | The client's scenario | Test | Result | Evidence |
| --- | --- | --- | --- | --- |
| 1 | Secretary creates an ordinary draft loan | P4-01 | **PASS** | `p4-01-draft-created-lands-on-the-application` |
| 2 | Secretary resumes the draft | P4-02 | **PASS** | `p4-02-draft-resumed` |
| 3 | Secretary edits permitted draft details | P4-03 | **PASS** | `p4-03-draft-edited` |
| 4 | Secretary adds required guarantors | P4-04 | **PASS** | `p4-04-guarantor-captured` |
| 5 | Secretary attaches supporting documents | P4-05 | **PASS, with a harness limitation stated** — see §12 L-1 | `p4-05-documents-section` |
| 6 | Incomplete applications provide actionable blockers | P4-06, and the read-only workbench spec at all three viewports | **PASS** | `p4-06-actionable-blockers`, `p4-workbench--{desktop,tablet,mobile}` |
| 7 | Invalid submissions preserve previously entered information | P4-07 | **PASS** | `p4-07-refusal-keeps-what-was-typed` |
| 8 | Secretary submits a completed application | P4-08 | **PASS** | `p4-08-ready-to-submit`, `p4-08-submitted` |
| 9 | Secretary cancels an unapproved draft | P4-09 | **PASS** — and the `loan.cancelled` audit row is read back | `p4-09-draft-cancelled` |
| 10 | Secretary cannot cancel an approved or disbursed loan | P4-10 | **PASS** | `p4-10-no-cancellation-of-a-decided-loan` |
| 11 | Secretary cannot approve or disburse loans | P4-11 | **PASS** — the interface offers nothing, and the RPCs refuse the counter's own session | `p4-11-no-approval-at-the-counter` |
| 12 | Authorized officers approve eligible loans | P4-12 | **PASS** | `p4-12-approved` |
| 13 | Authorized officers reject applications appropriately | P4-13 | **PASS** — `status = 'cancelled'`, `closure_kind = 'rejected'`, the reason stored | `p4-13-application-rejected` |
| 14 | Approved loan terms cannot be improperly edited | P4-14 | **PASS** | `p4-14-approved-terms-are-fixed` |
| 15 | Authorized officers disburse loans successfully | P4-15 | **PASS** | `p4-15-disbursed` |
| 16 | Insufficient funds prevent disbursement | P4-16 | **PASS** — the pre-condition (`available < principal`) is asserted in SQL first, so a future seed that funded the till would fail loudly rather than pass vacuously | `p4-16-disbursement-refused-for-want-of-cash` |
| 17 | Duplicate disbursement is prevented | P4-17 | **PASS** — attempted from a second tab served while the loan was still approved, which is the only honest way to attempt it | `p4-17-duplicate-disbursement-refused` |
| 18 | Secretary records authorized repayments | P4-18 | **PASS** | `p4-18-repayment-receipted` |
| 19 | Loan schedules and outstanding balances update correctly | P4-19 | **PASS** | `p4-19-schedule-and-balance` |
| 20 | Customer portal reflects the correct loan and repayment information | P4-20 | **PASS** — as the borrower registered in P4-01, signing in for the first time, changing their own password, and refused another customer's loan | `p4-20-portal-loans`, `p4-20-portal-loan-detail`, `p4-20-portal-repayments`, `p4-20-portal-statements`, `p4-20-another-customers-loan-is-refused` |
| 21 | Secretary prepares a member loan under valid membership settings | P4-21 | **PASS** | `p4-21-member-loan-application`, `p4-21-eligibility-panel`, `p4-21-member-loan-draft` |
| 22 | Ineligible members are refused with clear explanations | P4-22 | **PASS** — three ineligible members and a non-member; each member's own `blocking_reasons` read from the database and asserted present on screen | `p4-22-membership-not-activated`, `p4-22-qualifying-months-not-saved`, `p4-22-already-has-a-loan`, `p4-22-not-a-member` |
| 23 | Eligible member loan proceeds through its complete lifecycle | P4-23a, P4-23b, P4-23c, P4-23d | **PASS** — prepared, submitted, approved with the savings pledge, disbursed, collected in full, closed, pledge released | `p4-23-member-loan-approved`, `p4-23-member-loan-disbursed`, `p4-23-member-loan-closed` |
| 24 | Fully repaid loans close correctly | P4-24 | **PASS** | `p4-24-loan-closed` |
| 25 | General Ledger, Trial Balance and cash balances reconcile | P4-25, and P4-F | **PASS** — §10 | `p4-25-trial-balance`, `p4-25-general-ledger`, `p4-f-reconciled-and-closed` |
| 26 | Phase 2 registration workflows remain functional | `phase2-secretary-registration.write.spec.ts`, `phase2-authorization.spec.ts` | **PASS** in the full regression run — §11 | Phase 2's own 48 screenshots, unchanged |
| 27 | Phase 3 account provisioning and customer portals remain functional | `phase3-account-provisioning.write.spec.ts`, `phase3-portal.spec.ts`, and P4-20 after staff-recorded money | **PASS** in the full regression run — §11 | Phase 3's own evidence, plus P4-20's five |
| 28 | Capital hotfix remains functional | `capital.write.spec.ts` | **PASS** in the full regression run — §11 | the hotfix's own evidence, unchanged |

**Viewports.** The client's §11 asks for desktop, tablet and mobile. The write scenarios are
asserted once, on desktop (1440×900), because running them again would double the money in
the seeded book; the workbench — the screen this phase rebuilt — is asserted at all three:
desktop, tablet (768×1024) and mobile (390×844), by `phase4-lending.spec.ts`, which checks
that the action panel, the outstanding requirements and the review are all present and
reachable, that every requirement's link has an href and is visibly a link, that nothing
overflows horizontally, that the controls meet the touch-target height, and that a decided
application reads as history with no action panel and no edit. That is the same division
Phase 2 and Phase 3 used and the client accepted.

**Two scenarios proved in one test.** P4-15 and P4-17 share a test because a duplicate
disbursement can only be *honestly* attempted by holding a second tab open on the approved
loan, disbursing in the first, and then pressing the second one's button. Both assertions are
made, and both are named in the test's title.

**The boundary test.** P4-M is not one of the client's 28. It asserts the Phase 4/Phase 8
boundary of §6.2 on the screen — that a monthly term the policy cannot anchor is **refused
with its reason** rather than priced on a guess, and that a term the policy can schedule is
priced and previewed normally.

---

## 10. Financial verification

The client's §12 asks for each of these to be *independently* verified. None of the checks
below re-implements the engine: each reads two independent records of the same fact and
asserts they agree.

| §12 item | How it was verified | Result |
| --- | --- | --- |
| Principal receivables | Account `1200` debits for the disbursement entry against `loans.principal_amount`; credits against the same | Raised once, recovered in full |
| Interest receivables and interest income | Account `4100` credits against `total_expected_repayment − principal_amount` | Recognised **once**, and equal |
| Repayment allocations | `payment_allocations` principal + interest + penalty against `allocated_amount`, and against the posted `loan_payments` | Foot exactly |
| Cash movements | Cash-at-hand debits and credits for the loan's own entries against the principal and the contractual total | Out once, in as collected |
| Charges and penalties | Account `4200` | No penalty arose; none recognised |
| Loan outstanding balances | The loan's stored balance against the schedule and the allocations | Agree; zero at closure |
| Journal entries | Every entry of the whole book: `sum(debit) = sum(credit)` per entry, and in total | 0 unbalanced entries |
| Trial Balance | The screen reads **Balanced**; independently, the book's two columns are equal | Balanced |
| Cash balances | The ledger's cash-at-hand net against `branch_cash_position.cash_at_hand`, and separately that no cash account reports more *available* than the ledger says it holds | Agree; 0 overstated |
| Reversals and audit history | The certification harness: every reversal stamp points at an entry that exists and mirrors it leg for leg; every audit row names an actor | 2 reversal pairs, 0 not mirrored; 775 audit rows, 0 unattributed |

**Nothing is recognised twice.** That is asserted directly, not inferred: the receivable is
raised once, the cash leaves once, the interest is recognised once, and P4-17 proves a second
disbursement cannot post at all.

**`npm run certify:financial`** — the 41-identity reconciliation, run against the end-to-end
book with `--require-complete`, so a vacuous run cannot pass as a certification:

```
41 identities checked: 39 pass, 2 explained, 0 vacuous, 0 fail
```

The two *explained* identities are composition differences rather than discrepancies, each
stated in the log (`evidence/phase-4/financial-certification.log`): the income GL accounts
also carry loan interest and penalty income, which are not rows in `other_income`.

**`npm run audit:money`** — the money-arithmetic audit:

```
292 financial files scanned, no hazard found
all five engines reach only integer/BigInt money helpers
6 acknowledged non-money exemption(s), each verified present
scanner verified against a positive control
```

No financial posting control was weakened. `assert_cash_funds_available`, the deferred
`journal_lines_assert_funded` trigger, `validate_loan_for_approval` and
`calculate_loan_breakdown` are all unchanged by this phase.

---

## 11. Verification — actual results

### Migrations

| Check | Result |
| --- | --- |
| Fresh installation — `scripts/pg-local.sh migrate` into an empty database | **244 migrations applied, 0 errors.** `evidence/phase-4/migration-fresh-database.log` |
| Forward-only upgrade from the approved development baseline — the 243 pre-Phase-4 migrations applied, the grants read, then `20261204010000` alone | **Applied cleanly.** Before: `member_loans:create` held by `manager`, `owner_admin`. After: `manager`, `owner_admin`, `secretary_treasurer`. `evidence/phase-4/migration-upgrade-path.log` |
| `loans:cancel_draft` across the upgrade | Held by `manager`, `owner_admin`, `secretary_treasurer` **before and after** — Phase 2 shipped it; Phase 4 changes no grant for it |
| Re-applying the migration a second time | **Clean**, and the grant count is unchanged — `on conflict do nothing` |
| The upgraded database against the fresh one | `role_permissions` **identical** in both, row for row |
| Historical migrations | **None edited.** The one new file is within Track A's reserved range `20261204010000`–`20261204095959` |

### Static checks and the offline suites

| Gate | Command | Result |
| --- | --- | --- |
| Typecheck | `npx tsc --noEmit` | **Clean** |
| Lint | `npx eslint .` | **Clean** |
| Formatting, whole repository | `npx prettier --check .` | **Clean** |
| Unit and integration | `npm run test:run` | **100 files, 2,927 tests, 0 failed.** All 2,927 pass locally; in CI 6 skip, explained below |
| Database suites | `npm run test:db` | **18 projects, 110 files, 2,722 tests, 0 failed.** `evidence/phase-4/database-suite.log` |
| Money arithmetic | `npm run audit:money` | **No hazard.** §10 |
| Financial reconciliation | `npm run certify:financial` | **39 pass, 2 explained, 0 vacuous, 0 fail.** §10 |
| Security | `npm run check:security` | **No unreviewed privileged exposure** |
| Production build | `npm run build` | **Succeeds.** 145 routes |
| Full browser regression | `npx playwright test`, every project | **1,269 passed, 53 skipped, 0 failed** in 26.8 minutes. `evidence/phase-4/browser-suite.log` |

### The full browser regression suite

Driven against a freshly seeded stack — a real PostgreSQL 16 with all 244 migrations, the
real PostgREST 12.2.3 binary, the auth shim and the `next build` output — across all four
Playwright projects: `setup`, desktop 1440×900, tablet 768×1024 and mobile 390×844.

**1,269 passed. 0 failed.** That includes the three Phase 4 specs and, with them, the
regressions the client's §11 asks for by name: `phase2-secretary-registration.write` and
`phase2-authorization` (scenario 26), `phase3-account-provisioning.write` and `phase3-portal`
(scenario 27), and `capital.write` (scenario 28).

The **first** run of this suite on this branch failed twice, on one test, and that is
recorded as defect **D-7** in §12 rather than quietly re-run: `member-loans.spec.ts`
asserted that the Secretary *cannot* open a member-loan application, which Decision D10
deliberately made false. 1,267 tests passed alongside those 2. The test was corrected and
the suite re-run from a fresh seed; the log committed as evidence is that second, clean run.

**The 53 skipped tests, every one of them explained.** None is a test that could not be made
to pass; each is excluded by its own project's conditions:

| Count | Where | Why |
| --- | --- | --- |
| 31 | `navigation.spec.ts` — 20 on mobile, 11 on desktop | Each is declared `narrow viewports only` or `wide viewports only`. The bottom bar and its **More** sheet cannot be asserted at 1440px, and the sidebar rail cannot be asserted at 390px, so each test runs on the project where its width exists and skips on the other |
| 16 | `real-auth.release.spec.ts` — 8 desktop, 8 mobile | `test.skip(!process.env.E2E_REAL_AUTH_BINARY)`. These require the pinned **real** GoTrue binary, which is the CI gate `security release rehearsal (PostgreSQL 17, real Auth)` — where they do run, and pass. The local harness uses the auth shim, so they correctly decline to run against it |
| 5 | `member-loans.spec.ts`, on desktop | `measured on the mobile project only` — the 390px overflow measurements and the table-to-cards change |
| 1 | `portal.spec.ts`, on mobile | `wide viewports only` — the assertion that the portal does **not** fill a laptop's width with one column |

**`npm run test:db` skips nothing**, and `npm run test:run` skips nothing locally — all
2,927 pass. **In CI, 6 of them skip**, and the reason is ordering rather than coverage:
`tests/integration/bundle.test.ts` asserts the browser bundle's budgets against
`.next/static`, and the `checks` job runs `npm run test:run` *before* `npm run build`, so
the directory is not there yet and the file declines to assert on a build that does not
exist (`existsSync(CHUNKS) ? describe : describe.skip`). The same six tests run and pass
here, where a build is present. Nothing in Phase 4 touched that file or the bundle.

### Security verification

- The Secretary/Treasurer's withheld capabilities are re-asserted **inside the migration's
  own transaction**, against `public.permissions`, so a name that is not a capability fails
  the migration instead of passing a hollow check.
- `tests/db/permissions.test.ts` holds `lib/permissions/permissions.ts` and
  `public.role_permissions` identical. The new grant appears in both or the suite fails.
- P4-11 drives the interface as the Secretary and finds no approval or disbursement control;
  the RPCs then refuse that same session independently of what was rendered.
- P4-20 signs in as a real borrower and is refused another customer's loan.
- RLS was not weakened. No policy was dropped, loosened or replaced in this phase; the one
  migration inserts a row into `role_permissions` and asserts. `public.user_has_permission`
  remains the only thing the policies consult.

---

## 12. Defects found during the phase, limitations, and what remains

### 12.1 Seven further defects found while correcting the client's four, each corrected

None of these is in the client's §4. Each was found by reading or driving the code that §4's
corrections touched, and each is corrected in this phase.

| | Defect | Correction |
| --- | --- | --- |
| **D-1** | `capabilityForTransition()` claimed that `draft → cancelled` requires `loans:cancel`. The database stopped requiring that in Phase 2 (`20261203000300`, Decision D1). Nothing in the product read the function — only a test did — so the drift was invisible | `capabilitiesForTransition()`, agreeing with the database, and the test now compares the two representations rather than one against itself |
| **D-2** | The repayment frequency was rendered as its raw key — `daily`, not `Daily` — on the application screens | `getRepaymentFrequencyLabel` in `lib/data/products.ts`. It deliberately does **not** filter on `is_active`: a loan written under a retired cadence still has to say what it was written under |
| **D-3** | Two of the fourteen facts the client's §7 requires were on **no** screen in the system: the estimated instalment schedule and the total contractual repayment amount | §3.3, computed by `public.calculate_loan_breakdown` — the function `approve_loan` itself uses |
| **D-4** | A newly created draft landed on the **loan** page, not on its application page, so the Secretary had to find the screen that holds the work | `createLoanAndRedirect` now lands a new draft on `/loans/{id}/application`. Only *creation* moved; editing a draft still returns to the loan |
| **D-5** | The guarantor-consent form's required acceptance tick silently unticked itself when a submission was refused, so the officer corrected the named field and earned a **second** refusal for a different reason | §3.4. `useFormValues` restores checkboxes — a Phase 3 capability this phase is the first to need |
| **D-6** | In the first draft of migration `20261204010000`, the separation-of-duties assertions named three capabilities that are not capabilities in this system. `permission_key in (...)` cannot fail on a key that does not exist, so **all three would have passed while checking nothing** | The migration now validates its own capability names against `public.permissions` before asserting anything about them. Found and corrected before the migration was committed |
| **D-7** | `tests/e2e/specs/member-loans.spec.ts` asserted that the Secretary **cannot** open a member-loan application. Decision D10 deliberately made that false, so the existing spec failed on desktop and mobile in the first full regression run of this phase — the correct grant breaking a test written for its absence. Found by the regression suite, which is what it is for | The test now asserts the **new** boundary in both directions: the link is offered, the route is entered directly, and the form renders with a 200. The refusal that did *not* move — the counter may not decide a loan — stays asserted where it is not vacuous, on an application that genuinely awaits a decision (P4-11, P4-23b), and the spec's own doc comment says so |

### 12.2 Limitations, stated rather than smoothed over

| | Limitation |
| --- | --- |
| **L-1** | **The document *upload* itself is not exercised in a browser.** The end-to-end harness has no object store — there is no Supabase Storage in it, by design, because it runs without Docker. P4-05 drives everything up to and including the attachment panel, its requirement, its blocker and its remedy; the bytes crossing the wire to storage are covered by the unit and integration suites and by the Phase 3 client-document work, not by a browser. This is a property of the harness, not of the feature, and it is the one row in §9 that is not a full end-to-end browser proof |
| **L-2** | **`npm test` (bare `vitest`) fails 5 tests.** `tests/db/guarantor-concentration.test.ts` lacks the `hasDatabase ? describe : describe.skip` guard that the other database tests use, so running every project without `DATABASE_URL` set fails it. **Pre-existing, untouched by this phase, and not a Phase 4 defect**: the repository's gate is `npm run test:run`, which excludes the database projects and passes 2,927 tests, and `npm run test:db` runs that file against a real database, where it passes. Recorded here so the next session does not mistake it for new breakage. It belongs to whichever phase next touches that file |

### 12.3 What Phase 4 deliberately does not do

- It does **not** rewrite the membership policy architecture. §6.2, Decision D9.
- It does **not** grant the Secretary approval, disbursement, cancellation of an approved
  loan, write-off or reversal. §5.
- It does **not** introduce an additional user-facing policy approval. The client's §9.
- It does **not** touch Track B's branch, its phases, or its change to the shared
  forced-password harness. §8.
- It does **not** merge anything into `main` or `polytos-integration`, and it has not been
  deployed.

### 12.4 Outstanding, and not Phase 4's

- **Phase 8** — the simplified Membership Settings that make a fresh installation
  member-lending-ready. §6.2. **Not authorized.**
- The 14 remaining entries on Decision B's form-state list, which belong to phases 5, 8 and
  9. `PROGRESS-TRACKER.md` §5b carries the table; Phase 4 closed the seven assigned to it.

---

## 13. The acceptance decision

### 13.1 The four CI gates

**All four green on the final branch head.**

| Gate | Result |
| --- | --- |
| `checks, unit/integration, build` | **success** |
| `database (real PostgreSQL)` | **success** |
| `browser E2E (production build, fresh seed)` | **success** |
| `security release rehearsal (PostgreSQL 17, real Auth)` | **success** |

Run **47531317545**, commit **`83a3b4f`**, branch **`polytos-customer-lending`**. Overall
conclusion: **success**. All four gates are green on the head itself, not only on its parent.

Three earlier runs are recorded here rather than left for someone to find:

- On **`0e46450`** the browser gate **failed** — two tests, both the stale capability test of
  §12 D-7. The other three gates were green.
- On **`2392200`** — the last commit of this phase that changes code — `checks`, `database`
  and the `security release rehearsal` were all green and the browser gate was **cancelled**
  by the next push. This repository's CI runs one job per ref and a new push cancels the
  previous run (`concurrency: cancel-in-progress`), so a documentation commit cancels the
  code commit's browser gate. `21439c2` differs from `2392200` **only** in documentation,
  evidence screenshots and run logs — `git diff 2392200..21439c2 --stat` touches no `.ts`,
  `.tsx` or `.sql` file — so the green browser gate on `21439c2` is the gate on this phase's
  code.
- On **`21439c2`** all four gates were green — run **47528175781**, overall success. That
  was the head when this section was first written; `83a3b4f` adds only the verdict above
  it, and carries its own green run.

**Where this stops.** Any commit that records a CI result changes the head, so the next
commit's own run is always unnamed. It stops here: the only change after `83a3b4f` is the
one that adds this paragraph and the run id above it — no `.ts`, `.tsx` or `.sql` file, and
no change to any assertion or any figure — so the four green gates on `83a3b4f` are the
gates on everything Phase 4 delivered.

### 13.2 Scope, as delivered

| The client's section | Delivered |
| --- | --- |
| §4 — the four original operational problems | §2. Each reproduced in a browser first, then corrected |
| §5 — the application page as the main working screen | §3.1. All seven actions, and every requirement carrying a remedy and a route — §3.2 |
| §6 — Secretary/Treasurer loan permissions | §5. Granted what §6 names, withheld what §6 withholds, and verified both in the interface and at the RPC |
| §7 — what the form must display, and keeping what was typed | §3.3 and §3.4. Fourteen facts, two of which were on no screen; 60 answers preserved |
| §8 — the full lifecycle | §4. Registration through closure, with every control asserted |
| §9 — member lending, and the Phase 8 boundary | §6. Workflow readiness and fresh-install readiness reported **separately**, as asked |
| §10 — the customer-portal regression after staff-recorded money | P4-20, and scenario 27 in the full regression |
| §11 — the 28 browser acceptance scenarios | §9. 28 of 28 |
| §12 — financial integrity | §10. Nothing recognised twice, asserted directly |
| §13 — parallel boundaries | §8. Four additive shared changes, Track B's recorded and not overwritten |
| §14 — reserved migration range, both paths | §7 and §11. One migration, in range, fresh install and upgrade both proven |
| §15 — continuous GitHub persistence | Four commits, each pushed on verification; all five continuity documents updated; previous reports and evidence preserved |
| §16 — final verification | §11 |
| §17 — this document | All seventeen items it names |
| §18 — the production and integration restrictions | §12.3, and below |

### 13.3 The restrictions, each still in force

No production Supabase was accessed. The old testing database was not accessed. No
production staff account was modified. No migration was applied to production. No
demonstration data was inserted anywhere but the local harness. No RLS policy and no
accounting control was weakened — none was dropped, loosened or replaced. No paid service
was introduced. Backup development was not resumed. Nothing was merged into `main` or into
`polytos-integration`. Nothing was deployed to Vercel. Track B was neither merged nor
modified. **Phase 8 has not been started.**

### 13.4 Remaining defects

**None open in Phase 4's scope.** Seven were found during the phase and all seven are
corrected — §12.1. Two limitations are stated rather than smoothed over — §12.2: the
document upload itself is not exercised in a browser because this harness has no object
store, and a pre-existing missing test guard makes bare `npm test` fail five database tests
that pass under the repository's own gates.

### 13.5 Decision

Every one of the 28 acceptance scenarios has been exercised in a browser with a real
authenticated session against the production build. The financial book reconciles and
nothing is recognised twice. Both migration paths are proven. The full regression suite is
green and every skip is accounted for. All four CI gates are green on the branch head.

# PASS

**Branch** `polytos-customer-lending`
**Commit** `83a3b4f`
**CI** run 47531317545 — all four gates success on the head; run 47528175781 the same on its
parent
**Date** 5 December 2026

### 13.6 For the client

**What you can now do that you could not before.** A Secretary/Treasurer opens a draft loan
application and finishes it on that one screen: continue it, edit it, add guarantors, attach
documents, review the whole thing — including the instalment schedule and the total the
borrower will repay, neither of which any screen used to show — and submit it. Anything
still missing says what it is, what to do about it, and takes you there. They can abandon
their own draft and cannot touch a decided one. They can prepare a member loan. They cannot
approve, disburse, or cancel an approved loan, and the system refuses them at the database
as well as on the screen.

**What still needs your decision.**

1. **Phase 4's acceptance.** This document is the report.
2. **Phase 8.** Work has stopped, as you instructed. A fresh installation still cannot lend
   to members: the membership policy ships as an unapproved draft and member lending stays
   closed until it is activated. §6.2 lists the four things Phase 8 must deliver, including
   the one question nobody has answered yet — which day of the month a monthly member
   repayment falls on. Today the system refuses that term and says why, rather than guessing
   a date.
3. **Integration with Track B.** Not started, and it needs your explicit authorization. When
   it comes it targets `polytos-integration`, never `main`.

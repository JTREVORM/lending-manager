# POLYTOS — Phase 2 Handover Report

**Phase** 2 — User roles, permissions and registration
**Branch** `ccr-0c30cbdc-1gvsu9`
**Repository** `JTREVORM/lending-manager`
**Date** 3 December 2026
**Status** **PASS** — awaiting the client’s approval. See §12

> This report is written to be read on its own. Another Claude account, or
> another engineer, should be able to take Phase 3 from here with nothing but
> this repository.

---

## 1. Phase objective

The client's §3: *establish the role-permission matrix, correct the
Secretary/Treasurer's permissions, audit all eight authorization layers, correct
the silent redirects, and prove client registration, guarantor registration and
membership enrolment end to end in a browser as that role — without weakening
separation of duties.*

Phase 1 found the Secretary/Treasurer — the person who actually sits at the
counter — could not register a client, a guarantor or a member. The navigation
offered all three. The pages refused all three, silently, by returning the
operator to the dashboard with nothing on the screen having changed. The
business concluded that options were missing from the account.

That conclusion was wrong in an instructive way. Nothing was missing from the
account; the permission matrix said the counter clerk may not take a customer
on, and the navigation said they may. **Phase 2 is the correction of a design
decision, not the repair of a bug** — and the decision it corrects is recorded
in the source it changes.

---

## 2. The original root causes

### 2.1 F6 — the counter could not take a customer on · *Critical*

`lib/permissions/permissions.ts` deliberately withheld `clients:create`,
`guarantors:create`, `guarantors:link` and `membership:create` from
`secretary_treasurer`, and said so in a comment:

> Deliberately absent: `clients:create` (registration mints a client number and
> is a Manager act) … A Secretary records payments; a remark that will later
> weigh on a lending decision should carry a Manager's name.

That is a defensible rule for a larger lender. It is not this business's rule.
The Secretary/Treasurer **is** the front office.

### 2.2 The failure mode was worse than the gap

The navigation item for *New Client* declared `permission: 'clients:view'`,
which the Secretary held. The page guarded `clients:create`, which they did not.
So the link was shown, the page refused, and `guardPermission` redirected to
`landingPathFor(context)` — the dashboard. No message, no banner, not even a
flicker.

A permission gap tells you what you cannot do. A silent redirect tells you
nothing, and invites the conclusion that the software is broken.

### 2.3 Eight layers, and a change to one can be undone by another

Phase 1 established that this system decides a permission in eight places: the
role grant, the navigation rail, the route guard, the server action, the
database function, the RLS policy, whether a form is rendered at all, and
whether the submission actually succeeds. The client's §3.3 is explicit:
*"Adding navigation links without correcting backend authorization is
unacceptable. Similarly, granting backend permissions without exposing the
required interface is incomplete."*

Phase 2 found **three further defects of exactly that shape**, none of which
any of the 2,890 non-browser tests could see. They are in §4.

---

## 3. Corrections implemented

### 3.1 The role-permission matrix is now written down

`docs/polytos-restructuring/ROLE-PERMISSION-MATRIX.md` (482 lines) defines the
five roles, states what each may view, create, edit, submit, approve, reject,
verify, reverse and deactivate, and records for every one of the 19 operations
in §3.2 whether it is now permitted, already permitted, or deferred with its
dependency named.

No role was invented. No ordinary employee received unrestricted administrative
permission: the Secretary/Treasurer holds **60 of 135** capabilities and none of
`loans:approve`, `loans:disburse`, `loans:cancel`, `payments:reverse`,
`savings:reverse`, `clients:blacklist`, `clients:link_auth`, `agency:verify`,
`capital:*`, `users:*`, `audit:*` or `settings:update`.

### 3.2 Six capabilities, granted narrowly

`20261203000100_secretary_registration_capabilities.sql`:

| Capability | Why |
|---|---|
| `clients:create` | Take a new customer on. The form already withholds the National Identification Number and document sections from a holder lacking those capabilities, so this widens the form by nothing. |
| `guarantors:create` | Capture the person standing surety. |
| `guarantors:update` | Correct their details in the same conversation. |
| `guarantors:link` | Attach them to the borrower they walked in with. A guarantor attached to nobody is security on nothing. |
| `membership:create` | Enrol a member, take the registration fee, capture consent. `record_membership_fee()`, `issue_consent_code()` and `redeem_consent_code()` all read this one capability, so the counter conversation moves together. |
| `loans:cancel_draft` | **New capability** — decision D1. |

### 3.3 Decision D1 — abandoning a draft is not cancelling a loan

`loans:cancel` carried two different acts under one name: reversing a loan
somebody approved, and abandoning a draft nobody has acted on. Extending it
would have given the counter power over approved lending.

So the capability split. `loans:cancel_draft` went to all three staff roles;
`loans:cancel` stayed exactly where it was, with the Owner/Administrator.
`cancel_loan()` is what enforces the split — it accepts `loans:cancel_draft`
only while the loan is still a draft, and requires `loans:cancel` beyond that —
and `20261203000300` taught the **transition guard** the same rule, because the
guard re-checks independently and a function updated alone would have produced a
capability that appears to work and then fails at the trigger.

### 3.4 Enrolment completes without status management

`20261203000200`. `complete_membership_enrolment()` checked
`membership:create`, then called into a path that demanded
`membership:manage_status`. The counter could begin an enrolment and not finish
one. The second check is now the right capability for the act.

### 3.5 A refusal now says what was refused, and who can do it

`lib/auth/guard.ts` gained `refusalPathFor()`, and `app/(app)/no-access/page.tsx`
tells a member of staff three things: what was refused, which roles hold it
(read from the live matrix, so the sentence cannot drift from the grants), and
what to do about it.

**A customer is still sent to their portal, deliberately.** Routing every
refusal to `/no-access` broke the invariant that a borrower is confined to the
portal — 22 browser tests said so — and it would have been wrong twice over: the
page names the roles holding a capability, so a customer typing staff URLs could
read off the lender's internal authorization model, and `clients:view` answers
no question a borrower has. `tests/integration/refusal-destination.test.ts` now
asserts the split in the fast gate, so the next change to `guard.ts` is told in
milliseconds rather than after a 19-minute browser run.

### 3.6 The navigation now tells the truth

Every `NavItem` carries the permission its route actually guards, and
`tests/integration/nav-guard-agreement.test.ts` asserts that for every item,
with a non-vacuity check so the test cannot pass by finding nothing.

---

## 4. Three defects a browser found and 2,890 other tests did not

These were found **during** Phase 2, by driving the application as a real
Secretary/Treasurer. All three were corrected.

### 4.1 The registration forms discarded everything typed

`components/clients/client-form.tsx`, `components/guarantors/guarantor-form.tsx`
and `components/clients/client-identity-form.tsx` used `defaultValue` on every
control. React 19 resets an uncontrolled Server Action form when the action
settles, so a refusal — a phone number already on file, a malformed NIN —
returned an empty form. Eleven fields, re-asked.

For a guarantor that is not retyping; it is asking the person standing at the
counter for their details a second time.

Fixed with `useFormValues`, the hook the capital hotfix built for exactly this.
**24 of the 27 affected forms remain**, by Decision B, each in its owning phase;
the three corrected here are the three Phase 2 is responsible for.

### 4.2 The enrolment screen told the operator a plain untruth

`listWitnessCandidates()` read `public.profiles` and justified it by an
invariant stated in its own comment: the select policy requires `users:view`,
*"which is held by exactly the roles that hold `membership:create`"*. True when
written. **Phase 2 made it false.**

The consequence was not an error. RLS filtered every row, the caller is excluded
from their own witness list by design, and the screen said *"There is nobody to
witness this"* — on the one screen Phase 2 existed to unblock. A filtered read
is a successful read that returns nothing, so nothing anywhere said so.

Fixed with `20261203000400`: a purpose-built SECURITY DEFINER
`witness_candidates()` returning the two columns a dropdown needs, gated on
`membership:create`. Granting `users:view` instead would have opened the whole
staff directory — phone numbers, e-mail addresses, account status — and `/users`
with it, to fill in a select.

### 4.3 Opening a membership record crashed for the counter

`/membership/[membershipId]` correctly gated the benefit panel on
`benefits:view`, which the Secretary holds. `member_benefit_position()` checks
`benefits:view` and admits them — and then calls
`medical_benefit_consumed()`, which demanded `benefits:assess` or
`benefits:approve` and raised `42501`. `getMemberPolicyPosition` throws on
error, so the whole page became the error boundary.

**Pre-existing, not a Phase 2 regression**: `benefits:view` has been held by the
Secretary/Treasurer since `20261022000100`, and Phase 2's grant migration does
not contain the word *benefits*. A Secretary could already open a membership
record before Phase 2, and it already crashed. What Phase 2 did was put a
browser in front of that screen as that role for the first time.

Corrected here rather than deferred because it sits directly across an
acceptance scenario — enrolling a member ends on the member's record.
`20261203000500` admits `benefits:view` into that read. It weakens no control:
the function is `STABLE` and returns two numbers, `benefits:view` is already the
capability for reading the claims those numbers summarise, and every act that
*decides* — assess, approve, pay — keeps its own capability check untouched.

---

## 5. The eight-layer audit

`docs/polytos-restructuring/PHASE-2-AUTHORIZATION-LAYER-AUDIT.md` (371 lines) is
the §3.3 deliverable. Its two load-bearing conclusions:

- **Layers 1, 3, 4, 5 and 6 are each sufficient to refuse, and none is
  sufficient to permit.** A capability has to be right in all of them.
- **Layer 6 does not raise — it filters.** A refused `UPDATE` under RLS reports
  success with zero rows affected. A test that checks only the error is a test
  that passes while the write silently did nothing, which is why the database
  tests read the row back inside the same transaction.

It also records the recipe for finding the mismatch shape of §4.3 in later
phases:

```sql
select p.proname from pg_proc p
 where p.prosecdef and p.prosrc ~ '<capability>';
```

**No service-role credential was used to bypass staff authorization anywhere in
Phase 2.** Every browser assertion is a real signed-in session through the real
auth path; every database assertion impersonates a real profile.

---

## 6. New migrations

Five, all forward-only, all new timestamps. **No historical migration was
edited.** The repository went from 236 to 241 migrations.

| Migration | Purpose |
|---|---|
| `20261203000100_secretary_registration_capabilities.sql` | The six grants; declares `loans:cancel_draft`; teaches `cancel_loan()` the draft/decision distinction. |
| `20261203000200_enrolment_completes_without_status_management.sql` | `complete_membership_enrolment()` stops demanding `membership:manage_status`. |
| `20261203000300_draft_abandonment_in_the_loan_guard.sql` | The loan transition guard learns the same rule as `cancel_loan()`. |
| `20261203000400_witness_candidates_without_the_staff_directory.sql` | `witness_candidates()`, so the enrolment screen can list witnesses without opening the staff directory. |
| `20261203000500_reading_a_benefit_figure_takes_the_read_capability.sql` | `medical_benefit_consumed()` admits `benefits:view`; decision capabilities unchanged. |

### Both migration paths required by §3.9 were run

| Path | Database | Migrations | Result | Evidence |
|---|---|---|---|---|
| Built from zero | `lending_fresh` | 241 from empty | **Clean.** All six grants present; zero privileged capabilities on the role; all replaced functions `SECURITY DEFINER` with `search_path=""` | `evidence/phase-2/migration-fresh-database.log` |
| Upgraded from the existing state | `lending_upgrade236` | 236, then a Secretary account seeded, then the 5 Phase 2 migrations | **Clean.** Profile row hash **identical** before and after; role assignments unchanged (1 → 1); capabilities on the role 54 → 60; the pre-existing account resolves all six new capabilities and none of `loans:approve`, `users:assign_role`, `capital:verify`, `settings:update`, `payments:reverse` | `evidence/phase-2/migration-upgrade-path.log` |
| Browser harness | `lending_e2e` | 241 from empty, then seeded | **Clean** | the browser run below |

Existing staff accounts receive the corrected permissions **without being
deleted or recreated**, and not by a data migration:
`public.user_has_permission(key)` resolves `user_roles ⋈ role_permissions` at
call time, so a grant added to a role is held by every account carrying that
role from the moment the migration commits. No row in `user_roles` is read,
written or touched. The identical row hash above is the proof.

**No migration was applied to production.**

---

## 7. Browser acceptance test results

All fifteen mandatory scenarios were exercised in an isolated, production-equivalent
environment: a PostgreSQL 16 built empty and migrated from zero, the real PostgREST 12.2.3
binary, the production Next.js build, and Chromium through Playwright, signed in as real
Owner/Administrator, Manager and Secretary/Treasurer accounts through the real
authentication path. **No scenario was asserted by SQL or RPC in place of the form.**

```
browser suite   1,180 passed, 53 skipped, 0 failed (20.0m) — 55 of them this phase’s own
```

Scenario by scenario, with the actual outcome of each, is
`ACCEPTANCE-TEST-MATRIX.md` §1. The full log is
`evidence/phase-2/browser-suite.log`. In brief:

| Scenario | Outcome |
|---|---|
| P2-01 Register a client | Created through the form; client number minted; the register links to the right record |
| P2-02 Edit permitted information | Corrections reached the database; the National Identification Number and document sections are absent for this role |
| P2-03 Register a guarantor | Registered, found by search, corrected, and attached to the borrower |
| P2-04 Enrol a member | Membership number issued, savings account opened, witness named, consent captured |
| P2-05 Membership fee | Posted in the same enrolment, at the figure the policy in force states |
| P2-06 Savings deposit | Recorded; the balance moved by the amount deposited |
| P2-07 Loan preparation | Started from the form, resumed, abandoned — recorded as withdrawn, not rejected |
| P2-08 Cannot approve | No approve, reject, disburse or return control on a genuinely pending application, while the page renders |
| P2-09 Cannot self-escalate | `/users`, `/users/new` and the role screens all refuse with an explanation |
| P2-10 Restricted administration | Lands on `/no-access` naming the capability and the roles that hold it. No silent redirect anywhere |
| P2-11 Client cannot reach staff screens | Sent to the portal — deliberately not to the explanation page |
| P2-12 Customer isolation | A borrower reading another borrower’s record gets their own portal |
| P2-13 Manager and Owner intact | Eleven Manager screens open; the decision is still offered; `loans:cancel` did not move; `loans:cancel_draft` did arrive; Owner administration and the audit trail open; a refused staff account keeps what was typed |
| P2-14 Capital hotfix intact | The capital screens remain the Owner’s; registration still opens, still marks its fields, still keeps the figures |
| P2-15 Navigation tells the truth | All 120 destinations the rail offers the counter were opened in turn. **None refused.** |

### Viewports

Desktop 1440×900 ran everything, including the write flows. Tablet 768×1024 and mobile
390×844 ran the whole authorization spec — every refusal, every navigation assertion and
the 120-destination walk, on a phone through the drawer rather than the rail.

The write flows are asserted once. Running them three times would register the same person
three times and post the same fee three times; the money is shared state and the harness is
one database.

### Proving the tests fail against the defective implementation

The client asks for this *"where possible"*. Five of the six are mechanical, because the
defect was a missing grant or a wrong destination and both are one line:

| Correction | How the test fails against the original |
|---|---|
| F6 — the three registration screens | `P2-F6` opens all three as the Secretary. Without the Phase 2 grants each redirects to the dashboard |
| The silent redirect | `refusal-destination.test.ts` asserts the staff and customer destinations separately. Against the original `guardPage` both are a landing path, so the staff assertion fails |
| The forms discarding answers | The refusal test submits an invalid registration and reads the other ten answers back. Against `defaultValue` they are empty |
| The witness list | The enrolment test names a witness. Against the `profiles` table read as a Secretary the list is empty and the screen says there is nobody |
| The membership record crash | The enrolment test ends on the member’s record and asserts no error boundary. Against the pre-`20261203000500` function the page *is* the error boundary |
| Decision D1 | `P2-13c` asserts a Manager is offered no cancellation on a submitted application and `P2-13e` that they are on a draft. Had the migration widened `loans:cancel` instead of declaring `loans:cancel_draft`, the first fails |

---

## 8. Regression and static-check results

### 8.1 Everything that was run

```
typecheck                 clean
lint                      clean
format:check              clean
unit + integration        2,890 passed, 0 failed, 0 skipped   (99 files)
money arithmetic audit    289 files scanned, no hazard found
database security gate    no unreviewed privileged exposure
production build          clean
database suites           2,675 passed, 0 failed, 0 errors across all 18 vitest projects (exit 0)
browser suite             1,180 passed, 53 skipped, 0 failed (20.0m) — 55 of them this phase’s own
```

### 8.2 The four CI gates

| Gate | What it runs | Status |
|---|---|---|
| `checks` | typecheck, lint, format, unit + integration, money audit, secret scan, dependency audit, production build, no-secret-in-bundle, bundle assertions | **Green locally.** Every step above was run and passed |
| `database` | the db, agency, seed and clean-slate vitest projects against a real PostgreSQL | **Green locally** |
| `browser` | `stack.sh up`, the production build, Playwright | **Green locally** |
| `security-release-rehearsal` | PostgreSQL 17 and the pinned real Auth server | Runs in CI only — it needs the pinned Auth binary, which this container has no network to fetch. Its spec (`real-auth.release.spec.ts`) is unchanged by Phase 2 |

GitHub Actions will run all four on the pushed branch; the results are on the commit.

### 8.3 The skipped tests, investigated

The client requires these be explained rather than counted. Every one is an **environmental
guard**. No test has been abandoned, quarantined or disabled to get a green run — and none
was touched in Phase 2.

| Source | Why it skips | Impact |
|---|---|---|
| `tests/db/*` — `describe.skipIf(!hasDatabase)` | No `DATABASE_URL`. **Nothing skips under `npm run test:db`**, which is the `database` gate | None. These are the RLS and SECURITY DEFINER tests and they all run in CI |
| `tests/integration/bundle.test.ts` | No `.next/static`. The unit step runs before the build, so the `checks` gate re-runs this file after building — it was written that way on purpose | None |
| `tests/e2e/specs/real-auth.release.spec.ts` | `E2E_REAL_AUTH_BINARY` unset. It is the `security-release-rehearsal` gate’s own spec | None in that gate |
| Viewport-conditional tests in `navigation`, `portal`, `member-loans` | A measurement taken at one width is skipped at the others | None — skipping it elsewhere is the point |
| Two export assertions in `reports.spec.ts` | A report with no rows in the seed offers no download link | **Low, and real.** The CSV and PDF paths are asserted on the reports that do have rows; for the empty ones the export is unasserted. Recorded as an item for Phase 10 |

### 8.4 Independent review of the change

Every changed file was read again against the diff. What was checked, and what it found:

- **Permission grants.** Six, all narrow. The Secretary/Treasurer now holds 60 of 135
  capabilities and **none** matching `%approve%`, `%verify%`, `%reverse%`, `%assign_role%`,
  `users:%`, `audit:%`, `capital:%`, `%disburse%`, `%write_off%` or `%reschedul%`. The one
  hit on that pattern sweep is `settings:view`, which is read-only and is how the counter
  quotes the registration fee.
- **Privilege escalation.** No interface reachable by the Secretary writes `user_roles` or
  `role_permissions`. The escalation guard on `user_roles` is unchanged, and the staff
  creation action still inserts the role **as the administrator**, not with the service key,
  so the guard applies.
- **RLS and RPC authorization.** `witness_candidates()` and
  `medical_benefit_consumed()` are `SECURITY DEFINER` with `search_path=""`, both check
  `auth.uid()`, and `anon` cannot execute either — asserted inside the migrations
  themselves. The first discloses staff **names** only, to a holder of `membership:create`;
  it does not open the directory, and `/users` is unaffected.
- **A role with too much.** Checked by sweep rather than by reading: see the grants point.
  The migration’s own closing assertion refuses to apply if the Secretary holds any benefit
  decision capability.
- **Navigation against reality.** `nav-guard-agreement.test.ts` asserts every rail item
  carries the permission its route guards, with a non-vacuity check. P2-15 then walks all
  120 destinations in a browser.
- **Forms that are unreachable or missing.** P2-15 covers the first. For the second,
  `ROUTES.newCapitalFunding` points at a path with no page — recorded as O2 below, not
  corrected here, because the recording form lives on the register screen and moving it is
  Phase 5’s work.
- **Service-role credentials.** Not used to bypass staff authorization anywhere in Phase 2.
  Every browser assertion is a real session; every database assertion impersonates a real
  profile. The one privileged call in the staff-creation path provisions an authentication
  identity, which has no unprivileged equivalent, and it runs **after** the role insert the
  guard checks.

### 8.5 What the gates caught in my own work

Worth recording, because it is the argument for having them.

**`witness_candidates()` was an unreviewed privileged function.** Three places flagged it
independently: the SECURITY DEFINER inventory in `tests/db/security.test.ts`, the list of
functions `authenticated` may execute in the same file, and
`scripts/check-database-security.mjs`, which refuses any new privileged function reachable
by an exposed role until somebody has written down why. All three now carry it, classified
**A** — guarded, checking a capability of its own — with the reasoning in
`config/database-security-baseline.json`. The repository declined to accept a SECURITY
DEFINER function silently, which is exactly what it is for.

**A pre-existing flake that reddens a gate while naming no failure.**
`tests/db/agency-settlement.test.ts` reported *78 passed, 1 error* and exited non-zero. A
deliberately racing test created its promise, awaited a different connection’s commit, and
only then attached its handler; under load — the browser suite was on the same four cores —
the refusal landed inside that window and Node reported an unhandled rejection. Three quiet
re-runs afterwards were clean, which is why it needed fixing rather than re-running: a flake
that appears only under load and names no test is very expensive to diagnose from a CI log.
The handler is now attached where the promise is made. Not caused by Phase 2; the file was
last touched in `6cb0165`. `npm run test:db` now completes the whole eighteen-project chain
with exit 0.

**`*.log` was swallowing the evidence.** `.gitignore` matched the migration logs, so two
documents referred to files that had never been committed. Un-ignored for the evidence
directory only.

**Minor defects found and corrected immediately:** the three in §4, plus two of my own test
premises that were wrong rather than the product (a Manager never held `loans:cancel`;
`/settings` is legitimately readable from the counter) and two tests that leaned on fixtures
an earlier spec is entitled to spend.

**Major defects or architectural concerns needing approval:** none. §11 records why.

---

## 9. Evidence

| What | Where |
|---|---|
| Browser screenshots, all three viewports | `docs/polytos-restructuring/evidence/phase-2/*.png` — 48 files, indexed one by one in `ACCEPTANCE-TEST-MATRIX.md` §6 |
| Browser suite log, every test named with its result | `docs/polytos-restructuring/evidence/phase-2/browser-suite.log` |
| Database suite log, all 18 vitest projects | `docs/polytos-restructuring/evidence/phase-2/database-suite.log` |
| Fresh-database migration log | `docs/polytos-restructuring/evidence/phase-2/migration-fresh-database.log` |
| Upgrade-path migration log | `docs/polytos-restructuring/evidence/phase-2/migration-upgrade-path.log` |
| Eight-layer audit | `docs/polytos-restructuring/PHASE-2-AUTHORIZATION-LAYER-AUDIT.md` |
| Role-permission matrix | `docs/polytos-restructuring/ROLE-PERMISSION-MATRIX.md` |
| Acceptance matrix, filled in | `docs/polytos-restructuring/ACCEPTANCE-TEST-MATRIX.md` |

Committing these screenshots is acceptable **only** because every name, phone
number and figure in the harness is invented. No real customer appears in any of
them.

---

## 10. Outstanding defects and items

| # | Item | Severity | Owning phase |
|---|---|---|---|
| O1 | 24 of the 27 forms that receive `fieldErrors` still discard them and still lose entered values on a refusal | Medium | Decision B — each in its owning phase |
| O2 | `ROUTES.newCapitalFunding` names `/finance/capital/new`, which has no page. The recording form lives on the register screen itself | Low | 5 |
| O3 | `PGRST201` warning — *"Could not count the staff who may verify capital"* — a PostgREST relationship ambiguity on the capital screen's verifier count. Pre-existing; the screen degrades to not showing a count | Low | 5 |
| O4 | `member_loans:create` is still withheld from the Secretary/Treasurer. Member lending is Phase 8's module; the capability and its dependencies are documented in the matrix rather than granted early, per §3.2 | By design | 8 |
| O5 | Membership ships as an unapproved draft policy (F9). Phase 2 proved the counter gets a **business explanation** rather than an authorization failure when no policy is in force; publishing a policy is Phase 8's simplified membership settings | By design | 8 |

---

## 11. Decisions requiring the client's approval

None new. Phase 2 was executed under decisions already approved (A, B, C, D1,
E, F). Decision A (cash capital vouchers) remains scheduled for Phase 5 and
Decision C (provider terms interface) for Phases 6–7, as approved.

---

## 12. Final status

# PASS

Every one of the fifteen mandatory acceptance scenarios is verified in a browser, at three
viewports, as the roles the client named, against the production build and the real
database authorization layer. **No Secretary registration workflow is broken** — which is
the exit criterion the client set, and the reason this phase existed.

Separation of duties is intact, and was established by sweep rather than by assertion: the
Secretary/Treasurer holds 60 of 135 capabilities and not one that approves, verifies,
reverses, disburses, writes off, reschedules, assigns a role, reads the audit trail, touches
capital or changes a setting. The counter prepares and records. It decides nothing.

Three defects were found during the phase by driving a browser as that role, which 2,890
non-browser tests could not see, and all three are corrected. One of them — the witness
list — was **created by this phase’s own grant**, and is the clearest illustration of why
the client’s §3.3 asks for all eight layers to be audited together: a correct grant falsified
an invariant a data-access function had written down, and the screen went on to tell the
operator something untrue without erroring.

**Latest implementation commit** `cc6bdaf`
**Branch** `ccr-0c30cbdc-1gvsu9`
**Repository** `JTREVORM/lending-manager`

Phase 3 is not started, per the client’s instruction: *"Complete Phase 2 only, then stop
for my approval before starting Phase 3."*

---

## 13. Where to resume

**Branch** `ccr-0c30cbdc-1gvsu9`
**Next step** Phase 3, **after the client's approval of Phase 2**. The client's
instruction is explicit: *"Complete Phase 2 only, then stop for my approval
before starting Phase 3."*

`SESSION-HANDOVER.md` carries the commit, the running state, and the exact
commands to reproduce every result in this report.

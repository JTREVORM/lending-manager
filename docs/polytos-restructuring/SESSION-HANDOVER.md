# POLYTOS — Session Handover

**Read this first.** It is written so that a Claude account with no conversation history can
pick the project up from here.

**Last updated** 8 December 2026 by the release coordinator
**Updated at commit** `db35a70` on **`claude/pensive-heisenberg-rqm0mc`** (the release line)

> # ⚠ THE BLOCK BELOW THIS ONE IS SUPERSEDED. READ THIS FIRST.
>
> **Everything the next block says is outstanding has happened.** The integration was performed,
> Phase 7 was merged, all four CI gates are green on the release candidate — twice — and
> **Phase 7 is formally certified as of 8 December 2026**. Where that block says *"Phase 7 is not
> certified"* and *"Nothing has been merged"*, both statements are now false. It is kept because
> this project's documents keep their history rather than tidying it, and a reader who finds a
> contradiction should know which side of it is current.
>
> **Start here instead, in this order:**
>
> 1. **`RELEASE-COORDINATOR-HANDOVER.md`** — the current state, what was verified rather than
>    accepted, and the eight remaining blockers with an owner against each.
> 2. **`RELEASE-READINESS-CHECKLIST.md`** — the twelve conditions. **9 satisfied / 1 qualified /
>    2 not satisfied.**
> 3. **`PHASE-7-CERTIFICATION.md`** — the formal declaration, and whose authority it rests on.
> 4. **`P7X-INDEPENDENT-ACCEPTANCE-CERTIFICATION.md`** — Claude 3's independent run: **GO**.
> 5. **`PRODUCTION-RELEASE-PLAN.md` §9.0** — the controlled deployment sequence.
>
> | | |
> |---|---|
> | Release line | `claude/pensive-heisenberg-rqm0mc` at `db35a70` |
> | Certified application commit | `7db8b2d` — identical software; the 82 files between them are all docs and work reports |
> | Shared integration branch | `polytos-integration`, fast-forwarded to `db35a70` |
> | `main` | `237c6cb`, **not merged into** |
> | Green CI | `47996216171` on `7db8b2d`, `48003368219` on `db35a70` — four of four each |
> | **Verdict** | **SOFTWARE GO · DEPLOYMENT NO-GO** |
> | What blocks the deployment | no recovery point, production never read, condition 11 measured at the release. **All three are the client's** |

> **The current authorization is *Final Integration and Release Certification* (7 December
> 2026), and its trigger has not fired.** All fifteen of its steps are conditioned on the
> client first confirming that Phase 7 is certified and authorizing its integration. That
> confirmation has not been given, and Phase 7 is not certified. **Nothing has been merged.**
> The prepared procedure is **`FINAL-INTEGRATION-RUNBOOK.md`** — read its §0, then §14, before
> anything else: §0 is the trigger, §14 is what the work actually costs against a Wednesday
> morning deadline.

## The state of things, in six lines

| | |
| --- | --- |
| **Accepted by the client** | Phases 1, 2, 3, 4, **6**, 8, and the preliminary integration (CI run 47677944259 on `4bc1570`, verified by the client on 7 December). The preliminary Phase 10 work, the independent Phase 7 review, the release preparation and the manual drafts are accepted as preliminary deliverables |
| **Track B** | Phase 5 passed, **Phase 6 accepted** (client, 7 Dec), **Phase 7 not certified but close** — `polytos-finance-agency` at **`3907cd1`**, run 47817023239: three gates green, browser red with **3 failures of 1,427** (was 14). All three are transient screenshot captures in `evidence.ts`, after the assertions passed — `PHASE-7-INDEPENDENT-REVIEW.md` §13 |
| **Phase 9** | Four findings corrected and re-verified. Two held **by the client's own instruction** until Phase 7 integrates |
| **Phase 10** | **Implemented and run, preliminarily.** 69 browser scenarios, 68 passed, 1 skipped, 0 failed, on an installation that began empty. **Not certified** |
| **Release readiness** | **NO-GO.** `RELEASE-READINESS-CHECKLIST.md`: three of twelve conditions satisfied, three qualified, six not |
| **Client delivery** | Promised for the morning of **Wednesday 9 December 2026** |

**The honest position on Wednesday** is in `RELEASE-READINESS-CHECKLIST.md` §8: demonstrate
the preliminary integration rather than release it, and say plainly that the Agency
provider-registration work is not in it. `manuals/D9-demonstration-checklist.md` is the running
order for doing that.

**Two standing stops, from the acceptance order.** Stop for approval before the final Phase 7
integration, before final Phase 10 certification, and before production deployment. **None has
been done.**

### Where to pick it up

**First: `FINAL-INTEGRATION-RUNBOOK.md`.** It is the fifteen steps, in order, with the commands,
the ten measured merge conflicts and the rule for each, and an honest cost against the deadline.

Then these four, in this order. They are written to be read without any conversation history.

1. **`RELEASE-READINESS-CHECKLIST.md`** — one page. The twelve conditions, which are satisfied,
   and **§7's ordered list of what has to happen next**. Start here: it tells you what matters
   and what does not.
2. **`PHASE-7-INDEPENDENT-REVIEW.md`** — why Track B's two gates are red, root-caused, with
   §11's recommended order of work. **Forwardable to Claude 2 as it stands.** The database gate
   is bookkeeping, not a security defect; twelve of the fourteen browser failures are
   explained, ten of them order-dependence rather than anything about Phase 7.
3. **`ACCEPTANCE-TEST-MATRIX.md` §5 and §7** — §5 is the 69 Phase 10 scenarios with their
   actual outcomes, including the seven places the application refused something and the test
   was wrong. §7 is the 25 Phase 7-dependent scenarios, prepared with compiling fixtures and
   not executed.
4. **`PRODUCTION-RELEASE-PLAN.md` §0** — the one distinction the release turns on: an
   application rollback does not reverse a migration, and §0 counts why.

Then `INTEGRATION-HANDOVER.md` for the merge itself, `PHASE-9-AUDIT.md` for the usability
work, `FINAL-OPERATIONAL-TEST-PLAN.md` §10 for the stage-by-stage mapping, `DECISION-LOG.md`
for the three business decisions the client owes an answer on, and `manuals/` for the nine
client documents.

**Two standing stops, from §14 of the acceptance order.** Stop for approval before merging the
completed Phase 7 implementation, and before declaring Phase 9 complete. Neither has been done.

Then
`INTEGRATION-CONFLICT-MATRIX.md`, `COMBINED-MIGRATION-PLAN.md`,
`FINAL-OPERATIONAL-TEST-PLAN.md`, `CLIENT-DOCUMENTATION-PLAN.md` and `PHASE-9-AUDIT.md`.

**The five integration-preparation deliverables, written before the merge and still
accurate as history:** `INTEGRATION-READINESS-REPORT.md`, `INTEGRATION-CONFLICT-MATRIX.md`,
`COMBINED-MIGRATION-PLAN.md`, `FINAL-OPERATIONAL-TEST-PLAN.md`,
`EXISTING-PORTFOLIO-IMPORT-ASSESSMENT.md`. The second, third and fourth have since been
rewritten for the performed merge.

**The project is now in parallel development on two branches.** Read
`PARALLEL-DEVELOPMENT-PLAN.md` to learn which track owns what, then the handover for the
track you are resuming:

| Track | Branch | Phases | Handover |
| --- | --- | --- | --- |
| **A** — Claude 1 | `polytos-customer-lending` | 3, 4, 8 | `CUSTOMER-LENDING-HANDOVER.md` |
| **B** — Claude 2 | `polytos-finance-agency` | 5, 6, 7 | Claude 2's own |
| Integration | `polytos-integration` | after authorization | `PARALLEL-DEVELOPMENT-PLAN.md` §8 |

**If you are resuming Track A, read `PHASE-8-HANDOVER.md` next** — it is the last phase
delivered, and §6.2 of it is the part worth reading twice: the defect that would have made
the whole programme worthless the first time an Owner changed a figure.
`PHASE-4-HANDOVER.md` and `PHASE-3-HANDOVER.md` are the approved sign-offs behind it. Every
Phase 3 and Phase 4 feature is approved and must keep working.

---

## 0. If you are a new session, do this in order

1. Read this file to the end.
2. Read `MASTER-ROADMAP.md` for what the programme is and what each phase requires.
3. Read `DECISION-LOG.md` for what has been approved — **and for the five open questions
   only the client can answer.**
4. Read `PROGRESS-TRACKER.md` for the live status of every task, defect and migration, and
   for **both** Decision B checklists — §5, the 15 field-marking actions, and §5b, the 23
   components that still discard what was typed.
5. Read `ACCEPTANCE-TEST-MATRIX.md` for what must pass before the system is accepted.
6. Read `PHASE-1-AUDIT.md` for the root causes. It is long and it is worth it — it explains
   why 2,584 passing tests coexisted with a system nobody could use.
7. Read `PHASE-2-HANDOVER.md`. It is the report the client is currently reading, and §4 of
   it is the part worth reading twice: three defects a browser found that 2,890 other tests
   could not, one of which this phase’s own correct grant created.
8. Read `PHASE-8-HANDOVER.md` — the phase just delivered: what it did, what it did not,
   its eleven defects and its seven limitations. `PHASE-4-HANDOVER.md` and
   `PHASE-3-HANDOVER.md` are the approved sign-offs behind it.
9. Only then start work, and only on the phase the client has authorized. **Nothing is
   authorized for Track A right now.** Phase 8 is complete and waiting on the client.

**Do not start a new implementation from `main`. Do not discard previously completed work.**

---

## 1. Current branch

| | |
| --- | --- |
| **Working branch** | `polytos-customer-lending` (Track A). Created from `3751574f9206748198d7225118a867573fcf787d` on `ccr-128be40c-1h8ogb`, which is where Phases 1–3's earlier work was done |
| **Continues** | `ccr-0c30cbdc-1gvsu9`, which continues `ccr-ee7bf0a8-jume7z` |
| **Latest implementation commit** | `f6695fe` on `polytos-customer-lending`. The last commit with all four CI gates recorded green is `3751574`, the common starting point of both tracks |
| **Phase 2 commits** | `fb31a81`, `12fe7f9`, `f53b3af`, `2d26b9d`, `9df75ba`, `cd00e67`, `61a13e8`, `cc6bdaf`, `e8b8f0a` |
| **Phase 3 commits** | on `ccr-128be40c-1h8ogb`: `565b621`, `8a2f330`, `08ee6b9`, `e580e8c`, `7b84b16`, `faadc84`. On `polytos-customer-lending`: `74df1d3`, `fc82f65`, `1381639`, `f6695fe` |
| **`main`** | Untouched. Nothing merged. Nothing deployed. |

### The branch transition, recorded as the client requires

`ccr-128be40c-1h8ogb` was created from `e8b8f0a`, the approved head of
`ccr-0c30cbdc-1gvsu9`, by **fast-forward**. Nothing was rewritten and nothing was lost;
the two branches share one history, and every previously approved commit is an ancestor of
the current head. Confirm it before starting:

```
git fetch origin ccr-128be40c-1h8ogb ccr-0c30cbdc-1gvsu9
git merge-base --is-ancestor origin/ccr-0c30cbdc-1gvsu9 origin/ccr-128be40c-1h8ogb  # true
git log --oneline -8 origin/ccr-128be40c-1h8ogb
```

### ⚠️ Note on the branch name, for continuity

The client's authorization names `ccr-ee7bf0a8-jume7z` as the development branch. That
branch is the prior session's and remains intact on the remote at `efb9a8c`.

The current session is constrained by its harness to push only to
`ccr-0c30cbdc-1gvsu9`. That branch was **fast-forwarded onto `efb9a8c`**, so it contains
every prior commit with nothing rewritten and nothing lost:

```
$ git merge-base --is-ancestor <old-head> <ccr-ee7bf0a8-jume7z head>  # true
$ git merge --ff-only FETCH_HEAD                                      # clean fast-forward
```

Both branches therefore share one history. A future session should continue from
**whichever branch its own harness permits**, taking the newer head, and should record the
name here. Confirm the head before starting:

```
git fetch origin ccr-0c30cbdc-1gvsu9 ccr-ee7bf0a8-jume7z
git log --oneline -5 origin/ccr-0c30cbdc-1gvsu9
```

---

## 2. Completed work

| What | Where | Status |
| --- | --- | --- |
| Phase 1 operational audit — 18 findings, reproduced in a real browser | `PHASE-1-AUDIT.md`, commit `238cb59` | **Approved** by the client |
| Capital and form-validation hotfix — F1, F2, F3, F7, F18 and the generic banner | `CAPITAL-AND-FORM-VALIDATION-HOTFIX.md`, commit `3501f0c` | **Approved** by the client |
| Browser regression evidence for the hotfix | commit `efb9a8c`, `evidence/hotfix/` | **Approved** |
| Continuity documentation (five documents) | this folder, commit `579d5b2` | Done |
| Full role-permission matrix, all five roles, every verb | `ROLE-PERMISSION-MATRIX.md` | Done |
| **Phase 2 — user roles, permissions and registration** | `PHASE-2-HANDOVER.md`, commits `fb31a81` … `e8b8f0a` | **Approved** by the client |
| Phase 3 audit — the four-layer refusal behind F5, decisions D5–D8 | `PHASE-3-AUDIT.md`, commit `565b621` | Done |
| **Phase 3 — client and member login accounts** | `PHASE-3-HANDOVER.md` §1–§10, commits `8a2f330` … `7b84b16` | The provisioning layer, the counter's screens and §5 |
| **Phase 3 — the customer and membership portal, and its acceptance suite** | `PHASE-3-HANDOVER.md` §11–§15, `CUSTOMER-LENDING-HANDOVER.md`, commits `fc82f65` … `f6695fe` | **Approved** by the client, 5 Dec 2026 |
| **Phase 4 — loan applications and member lending** | `PHASE-4-HANDOVER.md`, commits `21439c2` … `9f6bd92` | **Accepted** by the client, 5 Dec 2026, conditional on the CI certification, which passed. Three limitations preserved — §16 of the Phase 8 handover restates them |
| **Phase 8 — Membership Settings replaces the policy workflow** | `PHASE-8-HANDOVER.md`, commits `6016f38` … `fcb53d7` | **Accepted** by the client, 6 Dec 2026, on run 47623610062 |
| The contract between the two parallel tracks | `PARALLEL-DEVELOPMENT-PLAN.md`, commit `74df1d3` | In force |
| **The closure of the outstanding verification gaps** — document upload against real object storage, fresh business setup through a browser, the harness defects | `PHASE-8-HANDOVER.md` §16.8, `evidence/document-storage/`, `evidence/opening-business/` | **Done.** 22 + 19 browser tests on stacks built from nothing |
| **Integration preparation** — assessment, conflict matrix, combined migration plan, operational test plan, portfolio-import assessment | the five documents named at the top of this file | **Done. Integration itself is NOT authorized** |

---

## 3. Current task

**Nothing is in progress. Track A waits for the client on two things:** the authorization to
integrate with Track B, which cannot be given until Track B completes Phase 7, and the five
decisions listed in §10 and §11.

**What was done after Phase 8's acceptance** (the work this file was last updated for) was
the client's integration-preparation order of 6 December 2026. In brief:

- **The limitation that gated production acceptance is closed.** Supporting-document upload
  is verified through a browser against the real `supabase/storage-api` with a file backend
  — authorized upload, storage, metadata, retrieval, validation, refusal of unauthorized
  access, cross-customer isolation, a private bucket, failure recovery and refusal of
  replacement or deletion. 22 tests on a stack built from nothing.
  `tests/e2e/specs/document-storage.write.spec.ts`, `tests/e2e/harness/storage.sh`,
  `evidence/document-storage/`.
- **A genuine opening-business scenario is verified through a browser.** From a newly
  migrated installation holding nothing but the bootstrapped Owner: the Owner signs in and
  is forced to change the bootstrap password, configures the company, creates the Manager
  and the Secretary/Treasurer, answers all ten membership decisions and the write-once
  monthly convention, membership becomes available, the Secretary registers the first
  member and creates their login, enrols them, and the member reaches their own portal.
  19 tests, `tests/e2e/specs/opening-business.write.spec.ts`, `evidence/opening-business/`.
- **Three harness defects corrected narrowly** — §9 below.
- **The membership acceptance limitation was measured, not guessed**, and is put to the
  client as five options with two recommended. It is a contractual question, not a defect,
  and nothing was decided. `INTEGRATION-READINESS-REPORT.md` §4.4.
- **The integration was measured on a disposable local trial merge** that was never pushed:
  10 conflicts with known resolutions, `tsc` clean, 2,981 unit and integration tests
  passing, 250 migrations applying, all 19 database projects passing. The trial worktrees
  and databases were removed afterwards and all three branch heads confirmed unmoved.

Phase 8 itself delivered, on `polytos-customer-lending`:

- **one Membership Settings screen** at `/membership/settings`, in the five sections the
  client's §4 names — general membership, savings, member lending, membership benefits,
  profit sharing — each saving on its own, with the readiness and effects panels on the same
  screen as the controls, above the Save;
- the **seven policy-workflow concepts** the client's §2 names, gone from the interface:
  version numbers, drafting, approval, publication, putting a policy in force, transition
  management, and choosing when a version takes effect. One Save mints the next version,
  already approved and attributed to the officer who pressed it, and closes the previous
  interval in the same transaction;
- the **five required decisions** of §5, each asked as a question in business language with
  no pre-selected answer, and no database field name or basis-point suffix anywhere on the
  page — asserted as a property of the whole page;
- the **monthly repayment date convention** of §6, answered as a business decision with
  worked examples for both answers across February, a leap year and a month-end date, every
  figure recomputed against the database's own arithmetic; write-once, enforced twice;
- **two migrations**, `20261204020000` and `20261204030000`, both inside Track A's range,
  both applying to an empty database and both applying twice with the same result;
- all **30** acceptance scenarios exercised in a browser, 16 screenshots and 3 run logs;
- **ten** defects found and corrected — §15 of the handover — one of which was not in the
  brief and would have shipped.

**The defect to know about.** A settings save closed the whole programme to every member
already enrolled: the gate every posting function consults conflated *are these terms
complete* with *is this the current version*, so the first change to a figure shut savings,
member lending, benefit assessment and three sections of the customer's own portal — and the
only way back was the manual transition batch Phase 8 exists to remove. Migration
`20261204030000` separates the two questions; `PHASE-8-HANDOVER.md` §6.2 and Decision
**D11**.

**What Phase 8 did not do, deliberately:** restructure the membership policy tables. The
chain is still append-only, the freeze points are where they were, an approved loan still
carries its own copy of its terms, and a decided claim is still assessed against the version
it froze. §17 of the handover lists everything the phase deliberately left alone.

Phase 4, now accepted, delivered on `polytos-customer-lending`:

- the draft loan application page as the **working screen**, carrying all seven actions the
  client's §5 names, with approval and disbursement deliberately left on the approver's
  screen;
- a remedy and a route for every one of the sixteen approval-failure codes;
- the fourteen facts the client's §7 requires, two of which were on no screen in the system;
- `member_loans:create` for the Secretary/Treasurer, in migration `20261204010000`
  (Decision D10), with the withheld capabilities re-asserted in the same transaction;
- all **28** acceptance scenarios exercised in a browser, 50 screenshots and 5 run logs.

**Three Phase 4 limitations are preserved as limitations, not as verified work** — the
client's §1 is explicit: *"Do not misrepresent these limitations as completed verification."*
Supporting-document upload is not verified through a browser against real object storage and
must be before final production acceptance; the bare `npm test` database guard defect
stands; and member lending was proven against a valid configuration, with fresh-install
readiness left to Phase 8, which has now delivered it.

Phase 3, approved, delivered on `polytos-customer-lending`:

- the nine navigable portal sections of the customer's own portal and the member's, with
  every figure read from the authoritative records;
- the nine-entry portal navigation, with the three membership entries shown only when the
  data says the customer is a member, at desktop, tablet and phone widths;
- all thirteen account-provisioning checks and all **24** acceptance scenarios exercised
  through real forms and real sessions in a real browser — `ACCEPTANCE-TEST-MATRIX.md` §1A
  accounts for each one individually;
- four product defects found by those scenarios and corrected (`CUSTOMER-LENDING-HANDOVER.md` §8);
- **no new migration.** None was needed.

Decision **D7** (portal notifications) was answered by the client and is built — derived
from the customer's own authorized records, with no staff capability granted to borrowers.

### The earlier half of Phase 3, for context

What was already done when the phase was PARTIAL:

- the two narrow capabilities and the four database functions behind a customer login
  (migrations `20261203001000` and `20261203002000`);
- the application layer that provisions, resets and suspends one, with every partial
  failure given a meaning;
- the optional *"Create online account for this customer"* box at the foot of client
  registration and of membership enrolment, and the "they already have one" case;
- the Online Account section on a customer's own record;
- the three form-state defects `PROGRESS-TRACKER.md` §5/§5b assigned to this phase.

**Do not begin Phase 8.** The client's instruction is explicit:

> Complete Phase 4 only. Stop for my approval before beginning Phase 8.

Phase 8 owns the replacement of the membership policy workflows with simple Membership
Settings. Phase 4 must not pre-empt it — Decision D9 records the boundary, and why member
lending can be proven now without it.

**Do not merge Track B.** Integration needs the client's explicit authorization, and when
it comes it targets `polytos-integration`, never `main`.

---

## 4. Files changed

Phase 8's list is in `PHASE-8-HANDOVER.md` §12, Phase 4's in `PHASE-4-HANDOVER.md` §10 and
Phase 3's in `PHASE-3-HANDOVER.md` §7, each kept with its own phase's report rather than
copied here. For the shared surfaces specifically — the list Track B needs —
`CUSTOMER-LENDING-HANDOVER.md` §5 and §5.0. What follows is Phase 2's, unchanged.

### Phase 2

### Product code

```
lib/auth/guard.ts                            refusalPathFor(): staff get an
                                             explanation, a customer gets their portal
app/(app)/no-access/page.tsx                 says what was refused and who holds it;
                                             withholds the authorization model from a
                                             non-staff reader
lib/data/savings.ts                          listWitnessCandidates() now calls an RPC
                                             instead of reading the staff directory
types/database.types.ts                      witness_candidates() added by hand — there
                                             is no Supabase CLI in this container
components/clients/client-form.tsx           hold every answer through a refusal
components/clients/client-identity-form.tsx  "
components/guarantors/guarantor-form.tsx     "
components/users/create-staff-form.tsx       "
components/users/user-admin-panel.tsx        "
```

### Tests

```
tests/e2e/specs/phase2-secretary-registration.write.spec.ts   new — P2-01 to P2-07
tests/e2e/specs/phase2-authorization.spec.ts                  new — P2-08 to P2-15, P2-F6
tests/e2e/specs/evidence.ts                                   new — the screenshot helper
tests/integration/refusal-destination.test.ts                 new — 4 tests, the fast gate
tests/db/membership-enrolment.test.ts                         + the inactive-policy case
tests/e2e/specs/membership.spec.ts                            the enrolment premise inverted
playwright.config.ts                                          authorization spec at 768px too
```

### Documentation

```
docs/polytos-restructuring/PHASE-2-HANDOVER.md                 new — the §6 report
docs/polytos-restructuring/PHASE-2-AUTHORIZATION-LAYER-AUDIT.md  new — the §3.3 audit
docs/polytos-restructuring/ROLE-PERMISSION-MATRIX.md           the §3.1 matrix
docs/polytos-restructuring/PROGRESS-TRACKER.md                 §5b is a new checklist
docs/polytos-restructuring/ACCEPTANCE-TEST-MATRIX.md           §1 filled in
docs/polytos-restructuring/DECISION-LOG.md                     decision B’s second list
docs/polytos-restructuring/evidence/phase-2/                   48 screenshots + 4 logs
```

---

## 5. Exact next steps

**Phase 8 is accepted, integration is prepared, and nothing further is authorized for
Track A.** Track A's own brief is `CUSTOMER-LENDING-HANDOVER.md` §10. In short:

1. Read the five integration-preparation documents, starting with
   `INTEGRATION-READINESS-REPORT.md`. §1 of it is the verdict with the measurement table;
   §6 is the five decisions the client owes.
2. **Wait for the client.** The integration-preparation order ends: *"Actual integration
   will be authorized after Claude 2 completes Phase 7."* Phase 9 is not authorized.
3. Do not rebuild a Phase 3, 4 or 8 feature. All three are accepted; they must stay
   working, and the regression on this head is the evidence that they do.
4. **Do not merge Track B.** The trial merge was disposable, local and never pushed.
   `polytos-integration` still stands at `3751574` and must not be moved without the
   client's authorization. `INTEGRATION-CONFLICT-MATRIX.md` holds the ten conflicts and the
   resolution each one takes; `COMBINED-MIGRATION-PLAN.md` holds the nine-step procedure.
5. **Three browser projects each need a stack of their own**, because each one spends
   something that cannot be spent twice. `document-storage` needs the object store
   (`E2E_STORAGE=1 E2E_PG_DB=lending_storage_e2e`); `opening-business` needs an installation
   nobody has touched (`E2E_OPENING_BUSINESS=1 E2E_PG_DB=lending_opening_e2e`);
   `fresh-install` needs one whose monthly convention is unanswered
   (`E2E_PG_DB=lending_fresh_e2e`). Each skips itself with its remedy when its stack is
   absent, so the ordinary CI run is unaffected — verified: 35 skipped, 6 passed, exit 0.
6. The in-force chain refuses UPDATE and DELETE for every caller including the table owner,
   so a test restores state by saving the business content back, never by deleting a row.
7. Push every verified milestone as its own commit. Do not accumulate a phase.

---

## 6. New migrations

The repository stands at **246 migrations**, all forward-only. **No historical migration has
been edited.**

Track B has four of its own, outside Track A's reserved range. **The combined inventory is
250**, measured on the trial merge, not estimated — and the two ranges are independent, so
either ordering produces the same schema. `COMBINED-MIGRATION-PLAN.md` has the four upgrade
paths and the nine-step procedure. Note that the local harness does **not** maintain
`supabase_migrations.schema_migrations`; the hosted project does, and duplicate-version
prevention depends on it.

Phase 8 added two, and Phase 4 one, all inside Track A's reserved range
`20261204010000`–`20261204095959`:

| Migration | Purpose |
| --- | --- |
| `20261204010000_counter_prepares_a_member_loan.sql` | `member_loans:create` for the Secretary/Treasurer (Decision D10), with the withheld capabilities re-asserted in the same transaction |
| `20261204020000_membership_settings.sql` | The Membership Settings backend: the settings singleton with availability and withholding reasons, the five save functions, `publish_membership_terms`, the gapless in-force chain and its write-once guard, the five availability guard triggers, `membership_intake_open`, the readiness and effects readers, `set_monthly_repayment_convention` |
| `20261204030000_terms_reach_the_members_already_enrolled.sql` | Separates *are these terms complete* (`policy_terms_permit`) from *which terms govern this member now* (`membership_governing_policy`), so a settings save no longer closes the programme to existing members; also the member's own RLS read of the governing version and the two views that read a member's terms |

Both paths the client requires were run for Phase 8, and the logs are committed:

| Path | Result | Log |
| --- | --- | --- |
| Built from zero | **246 migrations into an empty database, 0 errors.** Nothing in force and the monthly convention unanswered, which is what a fresh installation is supposed to show | `evidence/phase-8/migration-fresh-database.log` |
| Upgraded from the Phase 4 baseline | **Passed.** 244, then the two Phase 8 migrations alone, then both again — every piece of their DDL carries `if not exists`, each new constraint is added only when absent, and the settings row is seeded only when there is none. The result is identical to the fresh install on functions (472), function grants (1,171), RLS policies (145), tables (99), views (73), triggers (345), the check constraints on `membership_policy_versions` (39) and the Secretary's capabilities (63) | `evidence/phase-8/migration-upgrade-path.log` |

Phase 3 added two:

| Migration | Purpose |
| --- | --- |
| `20261203001000_customer_online_accounts.sql` | `clients:create_login` and `clients:manage_login`; `is_customer_login_profile()`; the four functions that provision, suspend, reset and report a customer's online account |
| `20261203002000_customer_account_login_state.sql` | Widens `client_portal_account_state()` with `has_login`, so a provisioning that stopped half way is visible and retryable. Forward-only: the file above was already in the development history |

Both were applied to a database built from zero — 243 migrations, clean. The
upgrade-from-current-state path has since been covered: Phase 4's and Phase 8's upgrade runs
both start from an empty database and apply every earlier migration in order, including
these two, before the phase's own.

Phase 2 added five:

| Migration | Purpose |
| --- | --- |
| `20261203000100_secretary_registration_capabilities.sql` | Six grants; declares `loans:cancel_draft`; teaches `cancel_loan()` the draft/decision distinction (decision D1) |
| `20261203000200_enrolment_completes_without_status_management.sql` | `complete_membership_enrolment()` stops demanding `membership:manage_status` |
| `20261203000300_draft_abandonment_in_the_loan_guard.sql` | The loan transition guard learns the same rule as `cancel_loan()` |
| `20261203000400_witness_candidates_without_the_staff_directory.sql` | `witness_candidates()`, so enrolment can offer a witness without opening the staff directory |
| `20261203000500_reading_a_benefit_figure_takes_the_read_capability.sql` | `medical_benefit_consumed()` admits `benefits:view`; the decision capabilities are untouched |

Both paths the client requires were run, and the logs are committed:

| Path | Database | Result | Log |
| --- | --- | --- | --- |
| Built from zero | `lending_fresh` | 241 migrations into an empty database, clean | `evidence/phase-2/migration-fresh-database.log` |
| Upgraded from the pre-Phase-2 state | `lending_upgrade236` | 236, then a Secretary account seeded as it would already exist, then the five on top. The account’s **whole row hash is identical** before and after; roles unchanged; capabilities on the role 54 → 60; that pre-existing `auth.uid()` resolves all six new capabilities and none of the five privileged ones | `evidence/phase-2/migration-upgrade-path.log` |

**No migration was applied to production.**

---

## 7. Tests executed, and the actual results

### Gap closure and integration preparation — 6 December 2026

On `polytos-customer-lending`, after Phase 8's acceptance:

```
typecheck                      clean
lint                           clean
format:check                   clean (repository-wide)
unit + integration             2,936 passed                   (101 files)
database, all 19 projects      2,762 passed, 111 files, 0 failed
money arithmetic audit         no hazard
security certification         "No unreviewed privileged exposure"
document-storage project       22 passed, real supabase/storage-api v1.28.3, file backend
opening-business project       19 passed, installation built from nothing
new projects on an ordinary    35 skipped, 6 passed, exit 0 — neither can redden CI
  stack (the CI condition)
production build               clean
full browser regression        STARTED, NOT COMPLETED — see below
```

**The full browser regression on this head was not carried to completion.** It was started
on a fresh ordinary stack and stopped by hand at test 247 of 1,391 when the session ended.
**No result is claimed for it.** What is known:

- the plan grew from 1,355 tests to 1,391, which is exactly the 36 declared-skip tests of
  the two new projects appearing in the plan without being executed — the ordinary stack
  cannot run them, and they say so rather than fail;
- the 247 tests that did run were passing when it was stopped;
- this commit changes **no application and no database code** — only test specs, the
  harness, `playwright.config.ts`, `scripts/pg-local.sh`, `.gitattributes` and
  documentation;
- the last completed full regression is Phase 8's, on `dc808df`: **1,302 passed, 53
  skipped**, with all four CI gates green on that head (run 47620220518) and on the
  documentation head `fcb53d7` (run 47623610062).

**The CI `browser E2E` gate on this commit is therefore the regression of record.** A
resuming session should read it before treating this head as regressed, and should re-run
the suite locally if the gate is not green.

On the **disposable local trial merge** of Track A `fcb53d7` and Track B `1c66576`, which
was never pushed and whose worktree and databases were removed afterwards:

```
merge conflicts                10, every one with a known resolution
typecheck after resolution     0 errors
unit + integration             2,981 passed
migrations, from zero          250 into an empty database, 0 errors
database, all 19 projects      2,794 passed, 0 failed
four migration paths           one identical schema, md5 5853c12b6c03a58f923d4c6533281f73
upgrade from 236               staff identity row unchanged; capabilities added only;
                               299 grants identical to a fresh install
```

`INTEGRATION-CONFLICT-MATRIX.md` and `COMBINED-MIGRATION-PLAN.md` carry the detail. **None
of this makes the integrated application verified** — `FINAL-OPERATIONAL-TEST-PLAN.md`
marks every integrated scenario `NOT VERIFIED` and must stay that way until the branches
are actually combined with the client's authorization and tested.

### Phase 8 — 6 December 2026, branch head `dc808df`

```
typecheck                      clean
lint                           clean
format:check                   clean (repository-wide)
unit + integration             2,936 passed                   (101 files)
database, all 19 projects      2,762 passed, 111 files, 0 failed
money arithmetic audit         no hazard, 294 financial files
financial certification        41 identities: 39 pass, 2 explained, 0 fail
security certification         "No unreviewed privileged exposure"
production build               clean — 739 KB / 118 chunks, budget 744 KB
migrations, from zero          246 into an empty database, 0 errors
migrations, upgrade + repeat   244 baseline, the two Phase 8 files, then both again
browser acceptance             30 / 30 Phase 8 scenarios
fresh-install project          11 passed, on an installation of its own
full browser regression        1,302 passed, 53 skipped, 1 failed (a test race, fixed)
```

CI on `dc808df`: **All four green** — run 47620220518 on `dc808df`: `checks, unit/integration, build`, `database (real PostgreSQL)`, `security release rehearsal (PostgreSQL 17, real Auth)` and `browser E2E (production build, fresh seed)`.

The 53 skips in the regression are all declared conditionals, counted per project and
adding to 53 exactly: 16 real-Auth rehearsal tests that belong to the security gate, 31
viewport conditionals in `navigation.spec.ts`, the 5 phone-only measurements in
`member-loans.spec.ts`, and the portal's 1 laptop-width test. Nothing is switched off.

`test:db` is now **19** projects rather than 18: Phase 8 added `membership-settings`.
The security certification needed 13 new entries in
`config/database-security-baseline.json`, one for each SECURITY DEFINER function Phase 8
exposes, each with a classification and a reason — the gate refuses to pass on a widened
surface that nothing has reviewed.

### Phase 3, so far — 3–4 December 2026, branch head `faadc84`

```
typecheck                 clean
lint                      clean
format:check              clean
unit + integration        2,911 passed, 6 skipped        (99 files)
database (project `db`)   2,084 passed, 0 failed         (91 files)
security certification    exit 0 — "No unreviewed privileged exposure"
production build          clean
migrations, from zero     243 into an empty database, clean
```

CI on `faadc84`: **all four gates pass** — `database (real PostgreSQL)`,
`security release rehearsal (PostgreSQL 17, real Auth)`,
`browser E2E (production build, fresh seed)` and `checks, unit/integration, build`.

On the earlier head `7b84b16` the fourth gate failed on the gzipped first-load budget —
734 KB against 718 — which only CI can see, because that assertion runs after
`npm run build`. `faadc84` trimmed two kilobytes (734 → 731) and raised the budget to 736
with the argument the test file requires.

The money audit, the 24 acceptance scenarios and the upgrade-from-current-state migration
path have **not** been run.

### Phase 2 verification run — 3 December 2026, commit `cc6bdaf`

```
typecheck                 clean
lint                      clean
format:check              clean
unit + integration        2,890 passed, 0 failed, 0 skipped   (99 files)
money arithmetic audit    289 files scanned, no hazard
database suites           2,675 passed, 0 failed, 0 errors (18 projects, exit 0)
browser suite             1,180 passed, 53 skipped, 0 failed (20.0m)
```

Full browser log: `evidence/phase-2/browser-suite.log`. Screenshots:
`evidence/phase-2/*.png`, 48 of them, across desktop, tablet and mobile.
Database log: `evidence/phase-2/database-suite.log`.

### The skipped tests, investigated

The client requires these be explained rather than counted. Every one is an environmental
guard, and none is a product assertion that has been abandoned:

| Source | Why it skips | Impact |
| --- | --- | --- |
| `tests/db/*` — `describe.skipIf(!hasDatabase)` | No `DATABASE_URL`. **Nothing skips when `npm run test:db` runs**, which is the `database` CI gate | None. These are the RLS and function tests and they all run in CI |
| `tests/integration/bundle.test.ts` | No `.next/static`. The suite runs before the build, so in CI the gate re-runs this file after building | None — the gate was already written to re-run it |
| `tests/e2e/specs/real-auth.release.spec.ts` | `E2E_REAL_AUTH_BINARY` unset. It runs in the `security-release-rehearsal` gate against the pinned real Auth server | None in that gate |
| Viewport-conditional tests in `navigation`, `portal`, `member-loans` | A test measured on one width is run on that width and skipped on the others | None. Skipping it elsewhere is the point |
| Two export assertions in `reports.spec.ts` | A report with no rows in the seed offers no download link | **Low.** The CSV and PDF paths are asserted on the reports that do have rows; for the empty ones the export is unasserted. Recorded as an item for Phase 10 |

### How to run them

```bash
npm run typecheck && npm run lint && npm run format:check
npm run test:run          # unit + integration
npm run audit:money
npm run build

# database suites need a local cluster
bash scripts/pg-local.sh setup
npm run test:db

# browser suite needs the full stack
export E2E_POSTGREST="$PWD/.e2e/postgrest"   # PostgREST 12.2.3, already downloaded
bash tests/e2e/harness/stack.sh up
source <(bash tests/e2e/harness/stack.sh env)
npx playwright test --trace off
bash tests/e2e/harness/stack.sh down
```

`source <(... env)` before Playwright is not optional. And after adding a database
function, `notify pgrst, 'reload schema'` — PostgREST caches the schema and will answer
`PGRST202` for a function that exists.

---

## 8. Running or unfinished tests

**None running.** Every suite named in §7 was run to completion, and no run was abandoned
part way.

**Phase 3's outstanding runs were completed in Track A.** The money audit, the 24 acceptance
scenarios at their viewports, the full browser regression suite and the upgrade migration
path are all reported in `PHASE-3-HANDOVER.md` §14 and §15, with their actual figures.

Two things worth knowing before the next browser run:

- **A full-suite re-run needs a fresh seed.** The write specs spend seeded fixtures by
  design — `loan-lifecycle.write.spec.ts` withdraws the pending application, for instance.
  Run `stack.sh down && stack.sh up` between full runs.
- **`tests/e2e/harness/fixtures.json` is generated** by `stack.sh up` and its UUIDs change
  every time. A diff on that file is not a change anybody made. It **cannot** simply be
  untracked: the `security release rehearsal` gate reads the committed file before anything
  seeds. `.gitattributes` marks it so a diff is at least quiet about it.
- **The full browser regression on `017af63` was started and stopped at 247 of 1,391**, by
  hand, when the session ended. It is **unfinished, not failed**, and §7 says what is and is
  not known about it. The CI `browser E2E` gate on that commit is the regression of record.
- **Three projects need a stack of their own** and step aside when they do not have one —
  §5 item 5 names the three command lines. `fresh-install` must stay last in
  `playwright.config.ts`; the config now throws at load time if it is not.

---

## 9. Known defects

The authoritative lists are `PROGRESS-TRACKER.md` §2 (findings F1–F18), §5 and §5b (the two
decision B checklists) and §6 (unscheduled). The ones that still block a business
operation:

| Finding | Blocks | Phase |
| --- | --- | --- |
| ~~**F6**~~ | ~~The Secretary cannot register clients, guarantors or members~~ | **Corrected in Phase 2** |
| **F4** | No provider can ever go live with a single Owner | 6 — blocked on Q1 |
| ~~**F5**~~ | ~~No customer login can be created or linked~~ | **Corrected in Phase 3.** The counter can now create one, finish a half-created one, reset its password and suspend it |
| ~~**F8**~~ | ~~A draft application has no way forward~~ | **Corrected in Phase 4.** The application page carries all seven actions §5 names |
| ~~**F9**~~ | ~~Member lending, savings, benefits and profit sharing are closed on a fresh database~~ | **Corrected in Phase 4 and Phase 8.** Phase 4 proved the workflows against a valid configuration; Phase 8 made a fresh installation reach one from a single settings screen |
| **F13** | A cash capital contribution is asked for a bank reference that does not exist | 5 — Decision A approved |

Phase 2 also recorded three smaller items in `PHASE-2-HANDOVER.md` §10: `ROUTES.newCapitalFunding`
points at a path with no page; a `PGRST201` relationship ambiguity leaves the capital
screen unable to count its verifiers; and 23 components still discard what was typed when a
submission is refused. **Three of those 23 are now fixed** — the client remarks panel (both
forms), the client status panel and, as far as a browser permits, the document upload. The
remaining 20 belong to the phases that own their screens.

Phase 3 also recorded one residual of its own, in `PHASE-3-HANDOVER.md` §4: a double
failure during provisioning can leave an orphaned authentication identity that only the
Owner can clear, and a retry is then refused with the remedy named rather than creating a
second identity.

### Corrected on 6 December 2026, under the integration-preparation order

| Defect | Correction |
| --- | --- |
| A bare `npm test` ran the database suites against whatever `DATABASE_URL` happened to hold | `tests/db/guarantor-concentration.test.ts` carried the last unguarded path; the guard now covers it. The suites refuse to run unless the database name ends `_test` or `_e2e` and equals `PGLOCAL_DB` |
| `fresh-install` had to be declared last in `playwright.config.ts`, by convention only | `playwright.config.ts` now throws at load time if it is not, so the ordering cannot be broken silently |
| `fixtures.json` churn looked like a change somebody made | `.gitattributes` marks it. It cannot be untracked — §8 says why |
| Two new browser projects would have reddened the CI `browser` gate, which runs with no project filter | Both now `test.skip` on their environment precondition and name the remedy, while still failing hard on a *spent* installation. Verified empirically: 35 skipped, 6 passed, exit 0 |

**Two findings worth knowing, neither a defect in the product:**

- `/users` renders every staff name twice — a phone card marked `md:hidden` and a table
  marked `hidden md:block`. `getByText(name).first()` therefore resolves to a hidden node at
  desktop width. Filter on visibility instead.
- `auth.sign-in` is limited to **8 attempts per 300 seconds, per address *and* per
  identifier**, consumed before the password is even checked. A browser suite that signs in
  more than eight times in five minutes locks itself out. Carry `storageState` instead of
  signing in repeatedly; do not reach for `resetRateLimits()`.

---

## 10. Outstanding blockers

| Blocker | Blocks | Who can clear it |
| --- | --- | --- |
| ~~The client's approval of Phase 2~~ | ~~Phase 3~~ | **Given** |
| ~~The client's approval of Phase 3~~ | ~~Phase 4~~ | **Given**, 5 Dec 2026 |
| ~~The client's acceptance of Phase 4~~ | ~~Phase 8~~ | **Given**, 5 Dec 2026, conditional on the CI certification, which passed |
| ~~The client's acceptance of Phase 8~~ | ~~integration preparation~~ | **Given**, 6 Dec 2026, on the four green gates of run 47623610062 |
| **Authorization to integrate Track A and Track B** | the integrated build, and everything after it | The client, after Claude 2 completes Phase 7. Preparation is done: `INTEGRATION-READINESS-REPORT.md` |
| **Five client decisions** | see the table | The client — `INTEGRATION-READINESS-REPORT.md` §6 |
| Open question **Q1** — confirm Decision D4 (Manager may register providers) | Phase 6 | The client. **Track B's**, with Phase 6 |
| Open question **Q2** — do capital or agency transactions exist in production? | Phases 5–7 | The client. **Track B's** |
| Open question **Q3** — the original specification is not in the repository | Fidelity of Phases 3–10 | The client |
| Open question **Q4** — Scenarios A–G are not defined anywhere | Phase 10 | The client |
| ~~Open question **Q5** — Phase 8 policy architecture design approval~~ | ~~Phase 8~~ | **Answered** 5 Dec 2026 by the work order, which authorized Phase 8 directly and specified the interface. Decision I |

Track A is now blocked only by the authorization to integrate, which waits on Phase 7. Q3 still
affects how faithfully the remaining phases can be built and is worth raising again.

**The limitation that gated production acceptance is closed.** Supporting-document upload is
verified through a browser against real object storage — the real `supabase/storage-api` with a
file backend, 22 tests passing on a stack built from nothing, files written to the backend.
`PHASE-8-HANDOVER.md` §16.8 and `evidence/document-storage/`. Phase 8's §16.2, §16.4 and §16.6
are closed there too; §16.5 is reviewed and put to the client as five options
(`INTEGRATION-READINESS-REPORT.md` §4.4).

---

## 11. Approved decisions

Full text in `DECISION-LOG.md`. In brief:

| # | Decision | Status |
| --- | --- | --- |
| D1 | `loans:cancel_draft` becomes its own capability | ✅ In force, implemented (Phase 2) |
| D2 | Agency becomes two sections; utilities fold into Agent Banking | Approved, not started |
| D3 | The capital hotfix is taken before Phase 2 | ✅ Done and approved |
| D4 | Manager may register providers; Owner alone approves | **Recommended, NOT yet approved.** Track B's, with Phase 6 |
| A | Cash capital may be evidenced by an internal voucher | Approved. **Delivered by Track B in Phase 5** — PASS on `6039b97`, run 47511207385 |
| B | The 15 field-marking actions are corrected phase by phase | Approved, 0 of 15 done |
| C | Provider terms must be configurable through the interface | Approved, not started |
| E | GitHub is the single source of truth | ✅ In force |
| F | Phase 2 authorized; stop before Phase 3 | Superseded by G |
| G | Phase 2 approved; Phase 3 authorized; Phase 4 waits | Superseded by H |
| H | Phase 3 approved; Phase 4 authorized; Phase 8 waits | Superseded by I |
| I | Phase 4 accepted; Phase 8 authorized directly; stop after it | ✅ In force |
| D9 | Phase 4 proves the member-lending workflow; Phase 8 owns fresh-install readiness | ✅ In force |
| D10 | The Secretary/Treasurer may prepare a member loan application | ✅ In force, implemented |
| D11 | The terms in force govern the live book; what is recorded stays frozen | ✅ In force, implemented (Phase 8) |
| D12 | Whether an activity is open today is current state, not a policy version | ✅ In force, implemented (Phase 8) |
| D13 | The five required decisions ship undecided, in the business's own words | ✅ In force, implemented (Phase 8) |
| D14 | The monthly repayment date convention is a write-once business answer | ✅ In force, implemented (Phase 8) |
| D15 | The policy register survives as read-only configuration history | ✅ In force, implemented (Phase 8) |
| D5 | Password recovery for a customer is staff-assisted | ✅ In force, implemented |
| D6 | The counter gets two narrow capabilities, not staff administration | ✅ In force, implemented |
| D7 | Portal notifications are derived from the customer's own records | ✅ **Answered by the client 4 Dec 2026.** Built and verified |
| D8 | `clients:manage_login` goes to the counter, not only to the Owner | ✅ In force, implemented |
| J | Phase 8 accepted; integration prepared; integration itself waits for Phase 7 | ✅ In force (6 Dec 2026) |
| — | Acceptance of changed membership terms: options A–E | **Awaiting the client.** `INTEGRATION-READINESS-REPORT.md` §4.4; C and D recommended |
| — | Whether a customer may read their own photograph in the portal | **Awaiting the client.** §4.2; currently refused by design |
| — | Whether F17 is planned against the combined schema rather than Track B alone | **Awaiting the client.** It touches two of Track A's tables |
| — | Scope of the existing-portfolio import | **Awaiting the client.** `EXISTING-PORTFOLIO-IMPORT-ASSESSMENT.md` §B.6 |

---

## 12. Standing rules a new session must not break

- **Production:** do not reset, modify, seed or deploy. Do not contact
  `lbmgfummtfqivjrjdcbx`. Do not open `https://www.polytos-system.app`. Preserve all
  existing staff accounts. Production holds staff accounts and no operational financial
  records.
- **`main`:** do not merge, do not push. Automatic production deployment is enabled on it.
- **Migrations:** forward-only. Never edit a historical migration.
- **RLS:** never bypass. It is the real boundary; the application layer is not.
- **Financial controls:** never weaken. Maker ≠ checker everywhere it exists today.
- **Testing:** never use service-role credentials to bypass staff authorization, and never
  bypass a browser form with direct SQL or RPC calls when the workflow is what is under test.
- **Testing, operationally:** run nothing that seeds while the browser suite is live.
  `tests/e2e/harness/seed.mjs` writes the shared manifest `tests/e2e/harness/fixtures.json`
  that every spec imports for its record IDs, and scripts such as
  `npm run certify:financial` call it — into a database of their own, but over the same
  file. Playwright re-imports it per worker, so a seed landing mid-run changes the IDs under
  the suite and the failures that follow are an artefact, not a defect.
  `CUSTOMER-LENDING-HANDOVER.md` §7 has the detail; Phase 8 lost a full regression to it.
- **Integration:** `polytos-integration` is at `3751574` and must not be moved. Do not merge
  Track A into Track B or Track B into Track A, and do not push a trial merge. A trial merge
  for analysis is allowed only in a disposable local worktree, and must be removed.
  Integration needs the client's explicit authorization, after Track B completes Phase 7.
- **Track B's branch is read-only** to Track A. Where both tracks have changed the same
  harness, document the required integration rather than build a competing implementation.
- **Historical finance:** an existing portfolio's past disbursements and repayments must
  never be posted as newly occurring financial transactions. They enter as opening balances.
  `EXISTING-PORTFOLIO-IMPORT-ASSESSMENT.md`.
- **Do not** access the old testing database, resume backup development, or introduce paid
  services.
- **Commit discipline:** push continuity docs before a phase; push each verified milestone
  immediately; never push unfinished work to `main`; document anything unverified as
  unverified; commit no secrets or customer information.

---

## 13. Instructions for another Claude account resuming this project

1. **Confirm the branch head.** `git fetch origin` then compare
   `origin/ccr-0c30cbdc-1gvsu9` and `origin/ccr-ee7bf0a8-jume7z`; take the newer. If your
   harness assigns you a different branch name, fast-forward it onto that head — do not
   start from `main`, and do not rewrite history.
2. **Read the six documents listed in §0.** They are the whole context. There is no hidden
   state in a conversation you cannot see.
3. **Check §3 for the current task and §5 for the exact next step.** Work from those, not
   from your own reading of what seems most urgent.
4. **Ask the client only the open questions in §10 and the pending decisions in §11**, and
   only if they block you. Four of them were raised on 6 December 2026 and are unanswered.
5. **Keep this file current.** Update it before you end a task or a session — branch, commit,
   completed work, current task, files changed, migrations, tests and their *actual* results,
   defects, blockers, next steps. A handover that says "tests pass" without a count is not a
   handover.
6. **Do not classify a phase as PASS if a critical workflow it owns remains broken.**

---

# Session of 7 December 2026 — accelerated operational acceptance

**Branch** `polytos-integration` · **From** `3aba281` · **To** `e7af5bd` · **Seven commits**

What the accelerated acceptance order asked for, and what happened. Written for a session with
no conversation history.

## The commits

| | What |
| --- | --- |
| `a56fb33` | `PHASE-7-INDEPENDENT-REVIEW.md` — read-only investigation of Track B's two red gates |
| `55561a5` | The Phase 10 lifecycle suite: 69 browser tests, a new `phase-10` Playwright project, 55 screenshots |
| `56a8926` | `ACCEPTANCE-TEST-MATRIX.md` §5 rewritten with the real A–G results; §7 added with 25 Phase 7-dependent scenarios; `tests/e2e/specs/phase7-acceptance-fixtures.ts` |
| `ea4e2d8` | Phase 9 review: F9-05 re-verified, the 404 tab title measured |
| `1a3ba05` | `PRODUCTION-RELEASE-PLAN.md` |
| `dfb636d` | `RELEASE-READINESS-CHECKLIST.md` — the NO-GO |
| `78a478f` | `manuals/D7`, `D8`, `D9`, plus three corrections to existing documents |
| `e7af5bd` | `DECISION-LOG.md` — the three business decisions, and Q4 closed |

## Everything that was executed, with its actual result

**120 browser scenarios, none against a mock, none using a service-role shortcut.** Every one
signs in through the real login form.

| What | How | Result |
| --- | --- | --- |
| Phase 10 lifecycle, empty installation | `E2E_PHASE_10=1 npx playwright test --project=phase-10` | **68 passed, 1 skipped, 0 failed** |
| Real document upload, real object store | `E2E_STORAGE=1 … --project=document-storage` | **22 passed** |
| Opening a business from nothing | `E2E_OPENING_BUSINESS=1 … --project=opening-business` | **19 passed** |
| Fresh installation, membership | `--project=fresh-install` | **11 passed** |
| Financial book | `npm run certify:financial` | **41 identities: 39 pass, 2 explained, 0 vacuous, 0 fail** |
| Audit action labels (F9-05) | `npx vitest run tests/unit/audit-action-labels.test.ts` | **7 passed** |
| Typecheck, lint, format | `tsc --noEmit`, `eslint`, `prettier --check` | clean |
| CI | run 47812616081 on `1a3ba05` | **all four green** — checks 4m53s ✅ · security release rehearsal 4m34s ✅ · database 5m06s ✅ · browser E2E 48m42s ✅. Every commit after `1a3ba05` is documentation only, so this run certifies the code at the head |

## How to run the Phase 10 suite

The three lines before the fourth are **not optional**. The guard refuses a populated database,
which is it working.

```bash
bash tests/e2e/harness/stack.sh down
rm -f .e2e/state/phase10-*.json
E2E_OPENING_BUSINESS=1 E2E_PG_DB=lending_phase10_e2e bash tests/e2e/harness/stack.sh up
source <(E2E_OPENING_BUSINESS=1 E2E_PG_DB=lending_phase10_e2e bash tests/e2e/harness/stack.sh env)
E2E_PHASE_10=1 npx playwright test --project=phase-10
```

## Three things about this container, found the hard way

| | |
| --- | --- |
| **Docker is installed but not running.** `document-storage` needs it | Start `dockerd` by hand, wait about fifteen seconds, then `docker info` answers. The handover already said this and it is worth repeating |
| **A test database name must end `_test` or `_e2e`.** | `tests/helpers/test-targets.ts` refuses anything else, and the refusal looks like a harness fault. `lending_ob_check` was rejected; `lending_ob_e2e` was fine |
| **`stack.sh up` type-checks the whole repository** | So an unused constant in a half-written spec stops the stack coming up. Write the spec completely, then run it |

## What was deliberately not done, and why

| | |
| --- | --- |
| **Track B not touched.** | §11. The Phase 7 investigation was read-only. `polytos-finance-agency` is unmoved and Claude 2 is free on it |
| **Phase 7 not implemented, and not merged.** | §2 and §11. The 25 dependent scenarios are prepared as fixtures and requirements only |
| **F9-02 and F9-03 not corrected.** | §4 instructs that they stay deferred. Both strings are still at their recorded lines |
| **P7X-25 not corrected** — the agency money page's category-code literals | A confirmed latent defect on this head, on F16's excluded surface. Recorded in `PHASE-7-INDEPENDENT-REVIEW.md` §6 and as checklist condition 10, and it **must** be fixed before Phase 10 is rerun |
| **Production not contacted. No backup, no migration, no deployment.** | §5 and §11. `PRODUCTION-RELEASE-PLAN.md` is a procedure and nothing in it has been run |
| **No PDF generated.** | A printed manual naming payment methods Phase 7 is about to change would put wrong instructions on a desk permanently |
| **Phase 10 not certified. Production readiness not declared.** | §11 forbids both, and neither is claimed anywhere |

## The findings worth carrying forward

1. **`1200 Loans Receivable` holds principal only.** Interest reaches `4100` when received.
   G-05 first ran 3,750 short and the books were right. Any future reconciliation must assert
   both halves — the control account against the principal, **and** that uncollected interest
   is not on the balance sheet.
2. **`ML` ships `inactive`, by design.** Its price comes from the membership policy. This is a
   setup step, now A-16 and §6a of the setup manual. It was found by execution, not review.
3. **A draft member loan carries no `membership_id`.** `approve_loan` freezes it, so an
   application cannot assert whose savings it is lent against.
4. **The terminal loan status is `cleared`, not `closed`.**
5. **The screenshot register had a numbering collision** — K-47 to K-53 were both held and
   delivered. The held captures are now K-70 to K-84. Capturing against the old numbers would
   have overwritten approved screenshots and the manuals would have shown wrong pictures.
6. **A `metadata` export in a route group's `not-found.tsx` does nothing** in Next 16.4.6.
   Measured, with a clean rebuild, and the probe reverted. Do not spend that build again.
7. **Measure the DOM at `load`, not `domcontentloaded`.** The in-application 404 reports zero
   landmarks before hydration, which looks like a serious accessibility regression and is not.

## Exact next steps

In this order. The first is not this session's to do.

1. **Claude 2 finishes Phase 7.** Forward `PHASE-7-INDEPENDENT-REVIEW.md`; §11 has the order
   of work. The database gate needs `node scripts/check-database-security.mjs --update` after
   review, not a security fix.
2. **Ask the client Q9** — does the business already have customers and live loans? It decides
   whether the system can go live at all before an import exists. `DECISION-LOG.md`, the
   section on the three decisions.
3. **Ask the client to choose a recovery mechanism** — `PRODUCTION-RELEASE-PLAN.md` §7. There
   is **no recovery point today**, and this does not wait for Phase 7.
4. **Wednesday: demonstrate, do not release.** `manuals/D9-demonstration-checklist.md`, and
   §10 of it for the questions that will be asked.
5. **After Phase 7 certifies:** integrate properly, correct **P7X-25**, rerun all 69 Phase 10
   scenarios plus the 25 P7X ones, name a release commit, confirm four gates on that SHA, and
   re-assess `RELEASE-READINESS-CHECKLIST.md` against it.
6. **Then** the release, by `PRODUCTION-RELEASE-PLAN.md` start to finish, with its §15 record.

**Stop for approval before the final Phase 7 integration, before final Phase 10 certification,
and before production deployment.**

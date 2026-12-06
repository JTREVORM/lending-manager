# POLYTOS — Master Restructuring Roadmap

**Repository** JTREVORM/lending-manager
**Current development branches** `polytos-customer-lending` (Track A) and
`polytos-finance-agency` (Track B). Neither is merged into the integration branch, which
still stands at `3751574`; merging needs the client's explicit authorization, after Track B
completes Phase 7. **Integration has been prepared and measured** — see the five documents
listed under the phase status summary — **but not performed.** Branch history is in
`SESSION-HANDOVER.md`.
**Document owner** The client (business owner). Claude maintains it; the client approves it.
**Last updated** 6 December 2026 (preliminary integration of Track A `23e084d` and Track B `e12e811`)

---

## 0. What this document is, and the one gap in it

This is the single source of truth for the POLYTOS restructuring programme. It exists so
that **any Claude account, starting cold, can continue this project by reading the
repository alone** — no conversation history required.

### Provenance of the requirements below

| Phase | Source of the text here | Fidelity |
| --- | --- | --- |
| Phase 1 | `PHASE-1-AUDIT.md` in this folder, written from the delivered audit | Complete |
| Hotfix | `CAPITAL-AND-FORM-VALIDATION-HOTFIX.md` in this folder | Complete |
| **Phase 2** | **The client's authorization message of 3 December 2026, quoted verbatim** | **Verbatim** |
| Phases 3–10 | Reconstructed from the Phase 1 audit's direct citations of the client's original specification (the audit quotes §3.1, §3.2, §3.3, §4.1, §5.2, §6, §7, §8.2 and Scenarios A–G), plus the audit's §10 implementation plan, which the client approved | **Reconstructed, not verbatim** |

> **⚠️ OUTSTANDING: the original specification document is not stored in this repository.**
> The restructuring specification was supplied in conversation and was never committed. The
> phases below preserve every requirement the Phase 1 audit cites from it, but the audit
> cites the spec selectively — it quotes what it was auditing against.
>
> **Action required from the client:** paste the original restructuring specification once
> more so it can be committed verbatim as `ORIGINAL-SPECIFICATION.md` beside this file.
> Until that happens, Phases 3–10 below are the best faithful reconstruction available, and
> the detailed acceptance criteria for Scenarios A–G (referenced by the audit, enumerated
> nowhere in the repository) are **missing**. This is the single largest continuity risk in
> the programme and it cannot be closed from the repository.

### Sequencing principle, as approved

Each phase must leave the system more usable than it found it, and blockers are cleared
first. Phases are not merged into `main` and nothing is deployed until the client approves
the phase.

---

## Phase 1 — Operational audit  ·  ✅ COMPLETE, APPROVED

**Objective.** Establish, from the current source and a real browser rather than from
previous certification reports, why the client demonstration failed.

**Requirements as delivered**

- Read previous certification reports but do not rely on them.
- Build an isolated production-equivalent environment: real PostgreSQL 16 with all 236
  migrations applied from zero, real PostgREST 12.2.3, the repository's GoTrue-compatible
  auth shim, the **production** Next.js build (not the dev server), Chromium via Playwright
  signed in as real Owner, Manager and Secretary accounts.
- Never contact production (`lbmgfummtfqivjrjdcbx`). Never read, write or delete a
  production record. Never touch the old testing database.
- Change nothing. Report only.

**Acceptance criteria** — all met.

- 18 findings (F1–F18) established by reproduction, each with root cause at file and line,
  affected roles, frontend/backend/database layer, migration requirement, correction and
  risk assessment.
- Screenshot evidence for every reproduced defect.
- Full 130-capability role-permission matrix published.
- An explanation of why 539 existing tests passed while the system was unusable.
- An ordered implementation plan.

**Outcome.** `docs/polytos-restructuring/PHASE-1-AUDIT.md`. Headline finding: owner's
capital could not be recorded by anybody, in any version of the system, because of a
`null`/`undefined` mismatch at the HTML form boundary.

---

## Standalone hotfix — Capital and form validation  ·  ✅ COMPLETE, APPROVED

**Objective.** Clear the four validation blockers and the error-presentation defect that
prevented the business from opening its books, before any phase work began.

**Requirements as delivered**

- Fix F1 (equity contribution rejected because `null !== undefined`).
- Fix F2 (`basisPointsSchema` is `z.number()`, HTML forms submit strings).
- Fix F3 (the same defect on the agency provider commission rate and fixed fee).
- Fix F4 wiring in validation (member-loan schema).
- Fix F5: replace the generic "Please check the highlighted fields." banner with a
  specific sentence naming what is wrong, across 11 action modules.
- Fix F6/F7: the capital form must render field-level errors (`aria-invalid`, `role="alert"`,
  `aria-describedby`) and must preserve every entered value after a failed submission.
- Fix F8: the same treatment for the agency provisioning forms.
- Correct the capital screen's self-contradictory wording about who verifies.

**Acceptance criteria** — all met.

- Defect reproduction proving each failure against the original implementation.
- Regression tests proving the correction: 7 browser tests, 25 unit tests written in what
  `formData.get()` actually returns, and a permanent integration sweep.
- Full browser regression suite: **539 passed, 24 skipped, 0 failed.**

**Outcome.** `docs/polytos-restructuring/CAPITAL-AND-FORM-VALIDATION-HOTFIX.md`, commit
`efb9a8c`. Three items were deliberately deferred and are now covered by approved
Decisions A, B and C — see `DECISION-LOG.md`.

---

## Phase 2 — User roles, permissions and registration  ·  ✅ COMPLETE, AWAITING APPROVAL

**Objective.** The Secretary/Treasurer was unable to register clients, guarantors or
members during the client demonstration, despite the relevant navigation links being
visible. Phase 1 confirmed the Secretary is silently redirected to the dashboard from
`/clients/new`, `/guarantors/new` and `/membership/enrol`. This must be permanently
corrected.

### 2.1 Establish the role-permission matrix

Inspect the actual permissions, role assignments and authorization model. Define the
responsibilities of **Owner/Administrator**, **Manager**, **Secretary/Treasurer**,
**ordinary client** and **registered member**.

Document which roles can **view, create, edit, submit, approve, reject, verify, reverse
and deactivate** relevant records.

- The Secretary is responsible for normal customer registration and daily operational data
  entry.
- The Manager supervises operations and performs authorized management duties.
- The Owner manages business configurations, privileged approvals and financial oversight.

Do not invent unnecessary roles or give ordinary employees unrestricted administrative
permissions.

### 2.2 Correct Secretary/Treasurer permissions

The Secretary/Treasurer must be able to perform these legitimate business operations:

1. Register ordinary clients.
2. View registered clients.
3. Edit permitted customer information.
4. Register guarantors.
5. Associate guarantors with borrowers where appropriate.
6. Enrol members.
7. View membership records.
8. Record membership registration fees.
9. Record authorized savings deposits.
10. Prepare loan applications.
11. Resume and edit draft applications.
12. Submit completed applications for approval.
13. Cancel draft applications.
14. Record authorized repayments.
15. Generate customer receipts.
16. View relevant operational records.
17. Record authorized Mobile Money transactions.
18. Record authorized agency banking transactions.
19. Access appropriate operational reports.

Where a capability belongs to a later phase, document its required permissions and
dependencies rather than prematurely implementing the entire module.

Membership enrolment must retain its existing valid business prerequisites until the
simplified membership settings are implemented in Phase 8. **Do not confuse an inactive
membership configuration with insufficient user permissions.**

### 2.3 Audit all authorization layers

For every corrected permission, verify all eight layers:

1. Role-permission assignments.
2. Navigation visibility.
3. Route-level permission guards.
4. Server action authorization.
5. Database RPC authorization.
6. RLS policies.
7. Form availability.
8. Actual successful browser submission.

Adding navigation links without correcting backend authorization is unacceptable.
Granting backend permissions without exposing the required interface is incomplete.
**Do not use elevated service-role credentials to bypass legitimate staff authorization.**

### 2.4 Correct silent redirects

Users should not be shown navigation links to operations they cannot access. Where access
is legitimately restricted, provide an appropriate explanation rather than silently
redirecting the user to the dashboard. Verify consistent permission handling across the
entire application.

### 2.5 Client registration

Test the complete workflow using a real Secretary/Treasurer test account: open the client
registration page; enter all required information; submit the actual browser form; verify
successful registration; locate the new customer in the client register; open the customer
profile; edit permitted information; confirm the changes persist; verify duplicate customer
records are prevented appropriately; test invalid input and field-level error messages.

**Do not bypass the browser form using direct SQL or RPC calls.**

### 2.6 Guarantor registration

Verify the Secretary can access guarantor registration; register a valid guarantor; search
existing guarantors; view permitted guarantor information; update permitted details;
associate guarantors where authorized. Preserve existing consent and identity-verification
requirements.

### 2.7 Membership enrolment

Verify the Secretary can access the membership enrolment screen; select an eligible
customer; record the required registration information; record applicable membership fees;
capture consent; complete enrolment under a valid membership configuration; verify the
membership number and related savings account are created correctly.

Test both active and inactive membership configurations. An inactive configuration must
produce a **clear business explanation, not an authorization failure.**

### 2.8 Manager and Owner regression checks

Verify that correcting Secretary permissions does not interfere with existing Manager and
Owner capabilities. Specifically test staff management; capital recording and verification;
loan preparation and approval; customer management; financial oversight; existing
maker-checker controls.

Ensure the Secretary **cannot** independently approve privileged financial transactions,
assign administrative roles, alter security settings or bypass approval requirements.

### 2.9 Database changes

If role-permission assignments or database authorization functions require changes, create
new **forward-only** migrations. Do not edit any historical migration.

Test both a completely fresh database and an existing database upgraded from the current
236-migration state. Verify that existing staff accounts automatically receive the intended
corrected role permissions **without being deleted or recreated**. Do not apply migrations
to production.

### Phase 2 mandatory browser acceptance tests

Isolated production-equivalent environment, real authentication, the actual Next.js
application, the actual database authorization layer, realistic Owner, Manager and
Secretary accounts. Required scenarios:

1. Secretary registers a client successfully.
2. Secretary edits permitted customer information.
3. Secretary registers a guarantor successfully.
4. Secretary enrols an eligible member successfully.
5. Secretary records applicable membership fees.
6. Secretary records an authorized savings deposit.
7. Secretary accesses permitted loan preparation workflows.
8. Secretary cannot approve restricted financial transactions.
9. Secretary cannot grant themselves additional permissions.
10. Secretary cannot access restricted administration screens.
11. Ordinary clients cannot access staff registration screens.
12. Customers cannot access another customer's information.
13. Manager and Owner functionality remains intact.
14. Capital registration hotfix remains functional.
15. Navigation accurately reflects actual capabilities.

Test desktop, tablet and mobile viewports. Capture actual browser screenshots demonstrating
successful operations. Where possible, prove the new regression tests fail against the
original defective implementation and pass against the corrected implementation.

### Phase 2 exit criteria

Phase 2 **must not** be classified as PASS if a critical Secretary registration workflow
remains broken. Independent review of every changed file, all permission grants, RLS and
RPC authorization, privilege-escalation checks, full regression suite, typecheck, lint,
formatting, build, unit and integration tests, and all four GitHub Actions CI gates.

**Met.** Every one of the fifteen mandatory acceptance scenarios was exercised in a browser
at three viewports, as real Owner, Manager and Secretary/Treasurer accounts, against the
production build and the real database authorization layer. No registration workflow is
broken. The report is `PHASE-2-HANDOVER.md`; the scenario-by-scenario record is
`ACCEPTANCE-TEST-MATRIX.md` §1.

---

## Phase 3 — Client and member login accounts  ·  ✅ APPROVED

*The requirement text below was reconstructed from the Phase 1 audit's citations of
specification §3.1–3.3 (F5, F10). The client's own authorization of 3 December 2026
superseded it with fifteen numbered sections; where the two differ, the authorization
governs, and `PHASE-3-HANDOVER.md` quotes it.*

### Where Phase 3 stands — 5 December 2026

**Complete, signed off PASS, and accepted by the client on 5 December 2026.** All fifteen of
the client's sections are delivered. The partial state recorded here on 4 December was
closed by Track A on `polytos-customer-lending`.

| | |
| --- | --- |
| Portal sections | Nine, navigable, at desktop, tablet and mobile widths |
| Account provisioning | Thirteen checks, through real forms in a real browser |
| Acceptance scenarios | **24 of 24** verified in a browser |
| Defects found and corrected | **6** — F-P3-1 … F-P3-6 |
| Browser regression | 1,228 passed, 53 skipped, 0 failed |
| Unit and integration | 2,919 passed |
| Migrations added | **none.** The repository stands at 243 |
| Upgrade path | verified, 28 of 28 financial figures identical |
| CI | all four gates green on `db3b5e7`, run 47412966329 |

The full sign-off report, the file-by-file record and the evidence are in
**`PHASE-3-HANDOVER.md`** §11–§15; Track A's resumable state is in
`CUSTOMER-LENDING-HANDOVER.md`.

The requirement text in §3.1–§3.3 below is kept as history, because it is what the phase was
scoped against. It is no longer a statement of what is missing.

### 3.1 Customer login creation and linkage

- An optional **"Create online account for this customer"** step at the end of client
  registration and of membership enrolment.
- Temporary passwords, with the existing forced-password-change gate.
- Activation status visible to staff.
- **Identity reuse** when a client later becomes a member — one login, not two.
- A **later-creation path**: a customer who first declined must be able to get a login
  afterwards.
- Wire up `linkClientProfileAction` (`lib/clients/actions.ts:500`), which exists, is sound,
  and is referenced by no component anywhere in the codebase.

### 3.2 Customer portal coverage

All clients must see: personal information; active loans; original amounts; interest and
charges; amounts repaid; outstanding balances; repayment schedules; upcoming dates; overdue
instalments; repayment history; **receipts** (currently partial — receipt numbers appear in
history, no retrievable receipt document); loan statements; **notifications** (currently
absent from the portal).

Members must additionally see: savings balances **and transactions** (currently a summary
panel only, no transaction list or statement); **membership information and registration
status** (absent); member loans (currently shown only if they appear as ordinary loans);
membership benefits and benefit claims (claims panel present; benefits and eligibility
absent); **other membership obligations** (absent).

The portal needs its own navigation — it currently has two items, *My loans* and
*My account*.

### 3.3 Customer data isolation — preserve, do not weaken

The existing isolation model is sound and must be preserved unchanged: an identity clause on
the RLS policy (`profile_id = current_profile_id()`) returning exactly one row; the portal
deliberately omits National ID, staff remarks, guarantor details and staff attribution, with
regression tests asserting the omissions; the forced-password-change gate blocks every route
including the portal; no plaintext password exists in any table, log or workflow.

**Nothing in 3.3 needs weakening; it needs extending to cover the accounts F5 makes it
impossible to create.**

---

## Phase 4 — Loan applications and member lending  ·  ✅ COMPLETE, ACCEPTED

*Reconstructed from the Phase 1 audit's citations of specification §4.1 (F8, F9).*

> **Superseded in scope by the client's work order of 5 December 2026.** That order has
> twelve numbered requirement sections (§4–§12 of the authorization, plus the
> restrictions). Where it differs from the reconstruction below, **the order governs**, and
> `PHASE-4-HANDOVER.md` quotes it. The reconstruction is kept because it is what the
> Phase 1 audit actually found, and because F8's table below is the defect inventory the
> order asks to be corrected.

### What the client asked for, in their own order

| § | Requirement |
| --- | --- |
| §5 | Complete the draft application workflow — the draft page becomes the main working screen, and every blocker carries an action |
| §6 | Secretary/Treasurer loan permissions, including the separate `loans:cancel_draft`, with approval, disbursement, write-off and reversal still withheld |
| §7 | Loan application usability — fourteen named facts on the screen, three viewports, value retention, field-level errors |
| §8 | The approval and disbursement lifecycle, end to end, with no dead-end state |
| §9 | Member lending against legitimate membership settings, **without** rewriting the policy architecture — that is Phase 8 |
| §10 | The Phase 3 customer portal must stay correct once loans and repayments are recorded |
| §11 | 28 mandatory browser acceptance scenarios |
| §12 | Independent financial integrity verification |

### 4.1 The application screen must carry the actions

The draft application screen `/loans/{id}/application` is a genuine dead end. It lists
blockers and offers no way to resolve them. Required actions, with current status:

| Required action | Present today |
| --- | --- |
| Continue application | No |
| Edit application | No — only inline forms, no entry point from the loan page |
| Add guarantor | No — and refused to the Secretary by permission |
| Attach supporting documents | **Yes** |
| Review application | No |
| Submit for approval | No — lives on the loan page, under a heading reading "Next step", at the bottom of a 922-line page |
| Cancel draft | No — `loans:cancel` is Owner-only, so a Secretary cannot cancel a draft they created |

Put the lifecycle actions where the work happens. Make every blocker actionable by whoever
is looking at it. The diagnostic machinery (15 approval-failure codes in `lib/domain/loan.ts`)
is good and should be kept — the problem is placement and permissions, not analysis.

### 4.2 Member lending

Member lending follows from Phase 8's settings work rather than new approval steps. On a
fresh production database member lending, member savings, benefits and profit sharing are
all **closed**, because migration `20261028001300_official_policy_version.sql` inserts the
official policy with `status = 'draft'` and `approved_at is null`, and `isActivityReady()`
requires `status === 'active'`, `approvedAt !== null` and five specific decisions
(`qualifyingMonthsConsecutive`, `savingsWithdrawalWithActiveLoan`, `interestBasis`,
`interestMethod`, `savingsToLoanMultiplierBps`).

This is the documented design, not a defect and not a permission failure. There is no
approval deadlock — a single Owner *can* complete the sequence; it is simply far too
technical to expect them to.

---

## Phase 5 — Capital and opening financial setup  ·  ✅ COMPLETE, PASS (Track B)

*Reconstructed from the Phase 1 audit's citations of specification §5.2 (F1, F2, F7, F13, F18).*

> **Delivered by Track B on `polytos-finance-agency`, and independently verified: PASS.**
> Commit `6039b97`, CI run 47511207385. Track B is authorized for Phase 6 on that branch.
> Track B owns `PHASE-5-*` and its own handover; this entry records the status only.
> **Track B is not merged into the integration branch** — that needs the client's explicit
> authorization (Track A's work order of 5 December 2026, §15 and §19).

**Already delivered by the hotfix:** F1, F2, F7 and F18.

**Remaining, and approved as Decision A:**

- **Cash evidence requirements (F13).** Legitimate cash capital contributions must not
  require nonexistent bank transaction references. Support internally generated or manually
  recorded **capital vouchers**, with appropriate evidence, independent verification and
  audit history. Implement through a **forward-only migration** — `evidenceReference` is
  currently mandatory for every evidence kind because of a database `CHECK` constraint
  requiring it non-empty.
- **Do not weaken evidence requirements for transactions that genuinely require external
  references.**

Opening financial setup: the business must be able to open its books — record owner's
equity, borrowed capital with and without interest, destination and equity accounts,
evidence, and have a second person verify, with the general ledger and trial balance moving
correctly on verification.

---

## Phase 6 — Agency restructuring  ·  🟢 DELIVERED (Track B), AWAITING THE CLIENT'S APPROVAL

*Reconstructed from the Phase 1 audit's citations of specification §6 (F3, F4, F11, F12, F14).*

**Delivered on `polytos-finance-agency` (Track B), 6 December 2026.** The architecture
inspection that preceded implementation is
[`PHASE-6-ARCHITECTURE.md`](./PHASE-6-ARCHITECTURE.md); the implementation record,
including the three defects found during the phase and the regressions that now cover
them, is [`PHASE-6-HANDOVER.md`](./PHASE-6-HANDOVER.md). The forty-four browser scenarios
and their outcomes are in [`ACCEPTANCE-TEST-MATRIX.md`](./ACCEPTANCE-TEST-MATRIX.md) §1B.

Two migrations, both inside Track B's reserved range:
`20261204140000_agency_provider_registration_capability.sql` (decision D4) and
`20261204150000_agency_report_views_provider_category.sql` (the module boundary in the
reports). No historical migration was modified. Nothing was merged into
`polytos-integration` or `main`, and nothing was deployed.

One correction to the approved text below: the deadlock was **not** broken by granting the
Manager `agency:providers`. §4 of the authorization required that capability to be audited
first, and the audit found twelve functions behind it — including
`set_agency_service_limit`, the unbounded single-transaction ceiling, which a Manager
holding `agency:verify_high_value` must not also hold. Phase 6 therefore adds
`agency:provider_registration`, which is exactly registration and the revision of
unapproved terms. `agency:providers` remains the Owner's. See `PHASE-6-HANDOVER.md` §4.

### 6.1 Navigation structure — exactly two groups

Requested:

```
Agency
├── Agent Banking
│   ├── Record Transaction
│   ├── Register Bank
│   └── Reports
└── Mobile Money
    ├── Record Transaction
    ├── Register Line
    └── Reports
```

Current: three top-level groups, with Agent Banking carrying 12 direct items, Mobile Money
carrying 2, and a forbidden third group "Consolidated Agency Reports" with 9 entries that
are all query-string variants of one screen.

- The third top-level group must go; its entries fold into each module's own *Reports*.
- Float, commission, settlement and reconciliation screens must be **preserved as tabs or
  sections, not deleted**.
- Mobile Money must gain *Record Transaction* and *Register Line* (F12) — the screens exist
  at `/agency/record` and `/agency/lines` but are unreachable from the group.
- "Register an agent account" must point at a screen that has a form (F14) — it currently
  points at `/agency/banking/accounts`, which renders zero buttons.

### 6.2 Provider registration and the approval deadlock

- **F4, the deadlock.** `agency:providers` and `agency:provider_approval` are both granted
  to `owner_admin` alone, and the approval functions refuse the registrant (SQLSTATE SD001).
  In a company with one Owner there is **no sequence of actions by any combination of
  existing staff that results in a live provider.** Approved correction: grant the Manager
  `agency:providers` (registration and commercial-terms proposal), leaving
  `agency:provider_approval` with the Owner. This mirrors the capital control exactly.
  Requires one forward-only grant migration.
- **Decision C.** `reviseAgencyProviderTermsAction` must be integrated into the redesigned
  agency provider management workflow. Authorized users must be able to configure and revise
  provider terms **without developer intervention**. Preserve historical transaction terms
  and financial integrity.

---

## Phase 7 — Dynamic providers and services  ·  🟢 IN PROGRESS (Track B)

*Reconstructed from the Phase 1 audit's citations of specification §7 (F16, F17) and §5.*

The schema is genuinely data-driven and this is **not** a rewrite. Providers, services,
transaction types, commission terms, limits and accounting mappings are database rows.
Multiple agent accounts and multiple lines per provider are supported, each with its own
float position, transaction history and commission tracking. Views already split Agent
Banking from Mobile Money by `provider_category`.

Real gaps:

- **F16.** `category` is a `CHECK` constraint with 7 fixed values. A new *provider* needs no
  migration; a new *category* does. An `other` escape hatch exists.
- **F17.** Payment methods hardcode `mtn_mobile_money` and `airtel_money` in
  `lib/domain/payment.ts`, in the low-balance settings, and as fixed columns in the
  collection report. **Measured for integration, 6 December 2026:** the hardcoding reaches
  **7 database CHECK constraints and 23 TypeScript modules**, and two of the affected tables
  belong to Track A. Planning F17 against Track B's branch alone will produce a conflict at
  integration — **Q10** in `DECISION-LOG.md`.
- The nine seeded providers (MTN, Airtel, Stanbic, DStv, GOtv, NWSC, UEDCL/Yaka, School Fees,
  Lycamobile) are all `is_provisional = true` and `is_active = false`, so none is usable out
  of the box.
- **Decision C** also lands here: the provider terms interface.

**Utilities and bill payments — approved recommendation.** No third navigation group. Yaka,
water, GOtv, DStv and school fees are all `cash_payable` providers — structurally identical
to an Agent Banking deposit, already using the same tables, posting engine and reports. They
belong **inside Agent Banking** as additional registered providers, with the module's
*Record Transaction* screen offering them in the provider list.

---

## Phase 8 — Simplified membership settings  ·  ✅ COMPLETE, ACCEPTED

*Reconstructed from the Phase 1 audit's citations of specification §8.2 (F9), and governed
by the client's work order of 5 December 2026 (§2–§19 of that order).*

**This was the only genuinely architectural change in the programme.** The rest is
corrective.

To open membership activities before Phase 8, the Owner had to create a policy *version*,
fill nine rule decisions, approve the version, set an effective date, activate it, and
manage transitions from the previous version. Those concepts are now gone from what a
business user does.

**Delivered — Track A, `polytos-customer-lending`. See `PHASE-8-HANDOVER.md`.**

- One **Membership Settings** screen at `/membership/settings`, in the five sections §4 of
  the order names: general membership, savings, member lending, membership benefits, profit
  sharing. Each section saves on its own.
- Versioning kept in the backend and minted automatically on save, already approved and
  attributed to the officer who pressed Save. The underlying tables are **not**
  restructured: the append-only chain is what protects existing members' contractual terms.
- The seven removed concepts, and where each capability went instead, are tabulated in
  `PHASE-8-HANDOVER.md` §2. `/membership/policies` survives as the read-only configuration
  history, so historical terms, effective dates and audit attribution are preserved
  exactly — §12 of the order forbids deleting financial history.
- **§8.2 of the specification — explaining the consequences of a change affecting existing
  members — is built:** `membership_settings_effects()` states what is in use before the
  Save, and withdrawing an activity that is in use requires an explicit confirmation naming
  what it affects.
- The five required decisions (§5 of the order) are each asked as a question in the
  business's own words, with no pre-selected answer and no database field name on screen.
- The monthly repayment convention (§6) is now a business question with worked examples for
  both answers, recomputed against the database's own date arithmetic.
- Two migrations, both inside Track A's authorized range: `20261204020000` (the settings
  backend) and `20261204030000` (the repair described below).
- **One defect found that was not in the brief and would have shipped:** a settings save
  closed the whole programme to every member already enrolled, because the gate every
  posting function consults conflated *are these terms complete* with *is this the current
  version*. `PHASE-8-HANDOVER.md` §6.2 and DECISION-LOG D11.

**The design approval the specification required (Q5)** was answered by the client's work
order of 5 December 2026, which authorized Phase 8 directly and specified the interface:
*"Replace them with a straightforward Membership Settings interface."*

---

## Phase 9 — Professional usability and navigation  ·  ⚪ NOT STARTED

*Reconstructed from the Phase 1 audit (F15, F18) and §10.*

- **F15.** The generic "check the highlighted fields" message is used in 43 places.
  (The hotfix replaced the banner text in 11 action modules with specific sentences; the
  remaining generic presentation and the 15 outstanding field-marking actions of Decision B
  belong here and to the owning phases.)
- Systematic simplification of the interface.
- Navigation must accurately reflect actual capabilities everywhere, consistently.
- Correct contradictory or self-defeating screen wording.

---

## Phase 10 — Real-world operational acceptance testing  ·  ⚪ NOT STARTED

*Reconstructed from the Phase 1 audit §8 and §10.*

Browser-driven acceptance testing of **Scenarios A–G** against a database seeded **from
migrations only**, with no fixture shortcuts.

> **⚠️ Scenarios A–G are referenced by the Phase 1 audit but enumerated nowhere in this
> repository.** The audit records only that Scenario A stops at step 6 until capital can be
> recorded, and that Scenario E step 1 is *"Register a new, previously unknown banking
> provider"*. **The client must re-supply the scenario definitions.** See
> `ACCEPTANCE-TEST-MATRIX.md`.

**Why the existing suite passed while the system was unusable** — the correction for Phase
10 is not more tests of the same kind:

- Database tests call RPCs directly and never cross the form boundary.
- Schema unit tests construct TypeScript objects, where an omitted optional property is
  `undefined`; only an HTML form produces `null`.
- Numbers are numbers in tests and strings in forms.
- Route tests assert HTTP 200; every failing screen rendered perfectly and failed on
  *submission*.
- The existing Playwright specs largely exercise the seeded happy path, where the policy is
  already approved, providers are already non-provisional, and capital is never recorded
  through the form.

---

## Permanent requirements for all remaining phases

These were made permanent by the client's authorization of 3 December 2026.

### GitHub persistence and session continuity

GitHub is the single source of truth. The client's Claude account may reach its weekly usage
limit at any time and development may continue under another account.

- Commit and push the continuity documentation before beginning a phase.
- Commit and push each meaningful implementation milestone immediately after verification.
- Do not wait until an entire phase is complete before pushing.
- Push safe, coherent intermediate checkpoints where appropriate.
- Clearly document unfinished or unverified functionality.
- Preserve testing evidence and screenshots.
- Do not commit secrets, confidential customer information or temporary credentials.
- Never push unfinished work to `main`.
- Update the handover documents before ending any task or session.

### Production restrictions

- Preserve all existing staff accounts.
- Production currently contains staff accounts but no operational financial records.
- Do not reset or modify production.
- Do not insert demo data into production.
- Do not weaken financial controls.
- Do not bypass RLS.
- Do not modify historical migrations.
- Do not access the old testing database.
- Do not resume backup development.
- Do not introduce paid services.
- Do not merge into `main`.
- Do not deploy to Vercel.

**Automatic production deployment remains enabled on `main`.** This is why nothing merges.

### Quality bar for every correction (Decision B)

Every component correction must include field-level validation messages; preservation of
entered information after failed submissions; clear instructions for resolving validation
errors; and browser-based regression tests.

---

## Phase status summary

| Phase | Status |
| --- | --- |
| 1 — Operational audit | ✅ Complete, approved |
| Hotfix — Capital and form validation | ✅ Complete, approved |
| 2 — User roles, permissions and registration | ✅ Complete, verified — awaiting the client’s approval |
| 3 — Client and member login accounts | ✅ Complete, **accepted** 5 Dec 2026 (Track A) |
| 4 — Loan applications and member lending | ✅ Complete, **accepted** 5 Dec 2026 (Track A), conditional on the CI certification that passed |
| 5 — Capital and opening financial setup | ✅ Complete, **PASS** — Track B, commit `6039b97`, run 47511207385 |
| 6 — Agency restructuring | ✅ Delivered — Track B, commit `1c66576` |
| 7 — Dynamic providers and services | 🟢 In progress — Track B |
| 8 — Simplified membership settings | ✅ Complete, **accepted** 6 Dec 2026 (Track A), on run 47623610062 |
| — Integration of Track A and Track B | 🟡 **Prepared, not authorized.** Measured on a disposable local trial merge that was never pushed. Needs the client's approval after Phase 7 |
| 9 — Professional usability and navigation | ⚪ Not started |
| 10 — Real-world operational acceptance testing | ⚪ Not started (scenario definitions missing) |

Live detail for every task, defect and migration is in `PROGRESS-TRACKER.md`.

### Integration, and what has to happen before Phase 9

Phase 9 and Phase 10 both act on the **integrated** application, so integration comes first,
and it is not Track A's to perform unasked. Five documents prepare it, all measured rather
than estimated:

| Document | What it settles |
| --- | --- |
| `INTEGRATION-READINESS-REPORT.md` | The verdict, what each track brings, the closed verification gaps, the reviewed membership limitation, and the five decisions the client owes |
| `INTEGRATION-CONFLICT-MATRIX.md` | Ten conflicts, each with its cause and the resolution it takes, and the ten merges that can be trusted |
| `COMBINED-MIGRATION-PLAN.md` | 250 migrations, four upgrade paths producing one identical schema, and the nine-step procedure |
| `FINAL-OPERATIONAL-TEST-PLAN.md` | What must be tested on the combined build across all 18 areas. **Every integrated row is `NOT VERIFIED`** |
| `EXISTING-PORTFOLIO-IMPORT-ASSESSMENT.md` | Whether an existing book can be brought in — it cannot today — and what a safe import would require |

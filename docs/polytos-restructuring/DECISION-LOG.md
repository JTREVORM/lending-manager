# POLYTOS — Decision Log

Every approved architectural, operational, accounting and security decision in the
restructuring programme, in the order it was approved.

**Rule of this log.** A decision is recorded here only once the client has approved it.
Recommendations awaiting approval live in the "Open questions" section at the end, and are
moved up when answered. Nothing is implemented on the strength of a recommendation.

**Last updated** 3 December 2026.

---

## D1 — Draft cancellation becomes its own capability

**Approved** before the hotfix, with Phase 1's findings. **Phase** 2 (capability) / 4 (screen).
**Status** **In force and implemented.** The capability, its three role grants and the
`cancel_loan()` / transition-guard split shipped in Phase 2 (`20261203000100`,
`20261203000300`). Phase 4 put the control on the screen the draft's author is actually
looking at — see `PHASE-4-HANDOVER.md`.

A Secretary/Treasurer who prepares a draft loan application cannot cancel it, because
`loans:cancel` is Owner-only. That is correct for cancelling an *approved* loan and wrong for
abandoning a draft nobody has acted on.

**Decision.** Introduce a new capability `loans:cancel_draft`, granted to the
Secretary/Treasurer, Manager and Owner. `loans:cancel` — cancelling a loan that has been
approved — remains the Owner's alone.

**Rationale.** Splitting the capability keeps the financial control intact while letting the
person who made a mistake correct it. Extending `loans:cancel` to the Secretary would have
given them power over approved lending.

**Accounting and security impact.** None. A draft has no journal entries and no disbursement.
The capability is checked at the server action, and the RLS policy on `loans` consumes
`user_has_permission()`, so the data layer follows the grant automatically.

**Implementation note.** Requires a forward-only migration inserting the permission and its
three role grants, and a matching entry in `lib/permissions/permissions.ts`. The screen that
exposes it is Phase 4 work (F8).

---

## D2 — The Agency module becomes two sections, and utilities fold into Agent Banking

**Approved** before the hotfix, with Phase 1's findings. **Phase** 6 and 7.
**Status** Approved; not started.

**Decision, part one — structure.** The Agency module becomes exactly two top-level groups,
*Agent Banking* and *Mobile Money*, each with *Record Transaction*, *Register …* and
*Reports*. The third top-level group, "Consolidated Agency Reports", is removed and its nine
entries fold into each module's own *Reports*. The float, commission, settlement and
reconciliation screens are **preserved as tabs or sections, not deleted**.

**Decision, part two — utilities and bill payments.** No third navigation group. Yaka, water,
GOtv, DStv and school fees are registered **inside Agent Banking** as additional providers.

**Rationale.** All of them are `cash_payable` providers: the business takes the customer's
cash and owes it onward. That is structurally identical to an Agent Banking deposit and
already uses the same tables, the same posting engine and the same reports. A third group
would have been a second name for one code path.

**Accounting impact.** None. No accounting accuracy is lost — the settlement and payable
machinery is the same code path. The only visible change is that "Agent Banking" is a
slightly broader name than "banks".

---

## D3 — The capital and form-validation hotfix is taken before Phase 2

**Approved** before the hotfix. **Phase** standalone, ahead of Phase 2.
**Status** ✅ Implemented, verified and approved on 3 December 2026.

**Decision.** F1, F2, F3, F7 and the generic-banner defect are corrected as a standalone
hotfix, ahead of all phase work, because owner's capital could not be recorded at all and the
business could not open its books.

**Scope limit, deliberately held.** The hotfix writes **no SQL**. Anything requiring a
migration was excluded and became Decision A.

**Outcome.** Commit `efb9a8c`. Browser regression suite: 539 passed, 24 skipped, 0 failed.
Defect reproduction and regression evidence delivered.

---

## D4 — The Manager may register agency providers; the Owner alone may approve them

**Recommended** by the Phase 1 audit (F4). **Phase** 6.
**Status** ⚠️ **Recommended, not yet explicitly approved.** See Open questions, Q1.

The audit's recommendation is recorded here because Phase 6 cannot proceed without a
resolution, and because it is the correction the audit argues for. It has **not** been
confirmed by the client in writing, so it is **not** authorized for implementation.

**Recommendation.** Grant the Manager `agency:providers` — registration and commercial-terms
proposal — leaving `agency:provider_approval` with the Owner.

**Why it is needed.** `agency:providers` and `agency:provider_approval` are both granted to
`owner_admin` alone, and both approval functions refuse the registrant (SQLSTATE SD001). In a
company with one Owner and one Manager there is **no sequence of actions by any combination
of existing staff that results in a live provider.** The application already tells the Owner
so, before any action is taken.

**Why this shape.** It mirrors the capital control exactly, where the Manager holds
`capital:record` and the Owner holds `capital:verify`. It preserves genuine independent
verification and needs no second Owner. It widens who may *propose* and never who may
*approve*.

---

## Decision A — Cash capital contributions may be evidenced by an internal voucher

**Approved** 3 December 2026. **Phase** 5. **Status** Approved; not started.

**The problem.** `evidenceReference` is mandatory for every evidence kind, cash included,
enforced by a database `CHECK` requiring it non-empty. A legitimate cash capital contribution
has no bank transaction reference to give, so the business is asked for a number that does not
exist.

**Decision.** Legitimate cash capital contributions must not require nonexistent bank
transaction references. Support **internally generated or manually recorded capital
vouchers**, with:

- appropriate evidence,
- independent verification,
- audit history.

Implement through a **forward-only migration** where necessary.

**Explicit limit on the decision.** *"Do not weaken evidence requirements for transactions
that genuinely require external references."* The relaxation is scoped to cash. A bank
transfer, mobile money receipt or cheque must still carry its external reference.

**Accounting and control impact.** The maker-checker control is unchanged: a voucher is
recorded by one person and verified by another, exactly as a bank-referenced contribution is.
The voucher becomes the audit artefact in place of the bank reference, so the audit trail is
preserved rather than reduced.

---

## Decision B — The remaining 15 field-marking actions are corrected phase by phase

**Approved** 3 December 2026. **Phase** each component's owning phase. **Status** Approved;
two checklists open — 0 of 15 field-marking actions complete, and 5 of 28 value-retention
components complete (the five Phase 2 owns).

**The problem.** Fifteen actions across eight components receive `fieldErrors` from their
server action and discard it. After the hotfix their banners state the reason, so none of them
can repeat the capital screen's "check the highlighted fields, nothing highlighted" — but they
still lack the marker beside the control and value retention after a refusal.

**Decision.** Correct each component **during the phase responsible for its functionality**,
rather than all at once now. Four of the eight are agency and finance screens that Phases 5–7
restructure anyway, and correcting them now would be correcting a screen twice.

**Mandatory content of each correction.**

1. Field-level validation messages.
2. Preservation of entered information after failed submissions.
3. Clear instructions for resolving validation errors.
4. Browser-based regression tests.

**A checklist of all 15 is maintained so that none is forgotten.** It lives in
`PROGRESS-TRACKER.md` §5 and must be carried forward in every handover.

### A second list, found in Phase 2

Driving a registration in a browser turned up a defect the fifteen do not cover: 28
components hold their controls with `defaultValue`, and React 19 empties an uncontrolled
Server Action form when the action settles. So those forms did not merely fail to mark a
field — they discarded every answer. Eleven fields on client registration, ten on
guarantor registration.

This is requirement 2 of this decision — *preservation of entered information after failed
submissions* — and it is a larger problem than requirement 1. The same rule applies: each
component is corrected in the phase that owns its functionality. Phase 2 corrected the five
it owns, which includes the two staff-account screens, because creating an account and
assigning its role is user roles and permissions.

The second checklist lives in `PROGRESS-TRACKER.md` §5b and must be carried forward in
every handover until it is empty.

---

## Decision C — Provider terms must be configurable through the interface

**Approved** 3 December 2026. **Phase** 6 and 7. **Status** Approved; not started.

**The problem.** `reviseAgencyProviderTermsAction` and its schema exist and are correct — the
hotfix fixed the rate-parsing defect in the schema — but **no form anywhere in the application
calls it.** A provider's commission terms cannot be revised through the interface at all.

**Decision.** `reviseAgencyProviderTermsAction` must be integrated into the redesigned agency
provider management workflow. Authorized users must be able to configure and revise provider
terms **without developer intervention**.

**Constraint.** Preserve historical transaction terms and financial integrity. A revision
must not retroactively alter the commission already earned on a posted transaction.

---

## Decision E — GitHub is the single source of truth for the programme

**Approved** 3 December 2026. **Phase** all. **Status** ✅ In force from this commit.

**Why.** The client's Claude account may reach its weekly usage limit at any time, and
development may need to continue under a different account. Conversation context cannot be
relied upon to survive.

**Decision.** Five continuity documents are maintained in `docs/polytos-restructuring/` and
pushed to GitHub: `MASTER-ROADMAP.md`, `PROGRESS-TRACKER.md`, `SESSION-HANDOVER.md`,
`DECISION-LOG.md`, `ACCEPTANCE-TEST-MATRIX.md`.

**The standard they must meet.** *"Another Claude account must be able to continue this
project by reading the repository documentation alone."*

**Commit and push discipline, now permanent.**

- Continuity documentation is pushed **before** a phase begins.
- Each meaningful implementation milestone is pushed **immediately after verification**.
- Do not wait for a whole phase to complete.
- Push safe, coherent intermediate checkpoints.
- Unfinished or unverified functionality is clearly documented as such.
- Testing evidence and screenshots are preserved in the repository.
- No secrets, no confidential customer information, no temporary credentials.
- Never push unfinished work to `main`.
- Handover documents are updated before any task or session ends.

---

## Decision F — Phase 2 is authorized; Phase 3 waits for approval

**Approved** 3 December 2026. **Phase** 2. **Status** In force.

Phase 2 is authorized in full, as specified in `MASTER-ROADMAP.md`. On completion, work
**stops** for the client's approval before Phase 3 begins.

**The exit bar, as stated by the client.** *"Do not classify Phase 2 as PASS if a critical
Secretary registration workflow remains broken."*

---

## Decision G — Phase 2 is approved; Phase 3 is authorized, Phase 4 waits

**Approved** 3 December 2026. **Phase** 3. **Status** In force.

Phase 2 was accepted on its implementation report and its browser evidence. Phase 3 —
client and member login accounts — is authorized in full, with the gate that all four CI
gates be confirmed green on `e8b8f0a` first. On completion, work **stops** for the
client's approval before Phase 4 begins.

**The exit bar, as stated by the client.** *"Phase 3 must not pass if any critical account
provisioning, customer login or customer isolation workflow remains broken."*

---

## Decision H — Phase 3 is approved; Phase 4 is authorized, Phase 8 waits

**Approved** 5 December 2026. **Phase** 4. **Status** In force.

Phase 3 was accepted on its implementation report, its 24 browser scenarios and its CI
evidence — all four gates green on `db3b5e7`, run 47412966329. Phase 4 — loan applications
and member lending — is authorized **in full and alone**. On completion, work **stops** for
the client's approval before Phase 8 begins.

**What the order adds to the reconstruction in `MASTER-ROADMAP.md`:**

- The draft application page is to become *the main working screen*, not a report about one.
- Every missing requirement must explain itself **and carry a resolving action**. The
  client's words: *"Do not force the Secretary to search unrelated pages for essential
  actions."*
- The existing loan diagnostic machinery — the sixteen approval-failure codes — is to be
  **kept**. The problem is placement and permissions, not analysis.
- Phase 4 proves the member-lending *workflow* against a valid configuration in an isolated
  fixture. **Fresh-install readiness through ordinary settings remains Phase 8's**, and the
  two must be reported separately. See D9.

**The exit bar, as stated by the client.** *"Do not classify a phase as PASS while its
critical workflows remain unverified."*

**Outcome.** Phase 4 was completed on 5 December 2026 and signed off **PASS** —
`PHASE-4-HANDOVER.md` §13, commit `83a3b4f`, all four CI gates green on run 47531317545.
Work has **stopped** for the client's approval before Phase 8, as this decision requires.

---

## D9 — Phase 4 proves the member-lending workflow; Phase 8 owns fresh-install readiness

**Decided** 5 December 2026, by the client's work order §9. **Phase** 4 / 8.
**Status** In force.

Member lending is closed on a database built from zero, because
`20261028001300_official_policy_version.sql` inserts the official policy with
`status = 'draft'` and `approved_at is null`, and `isActivityReady()` requires an active,
approved version plus five specific decisions. That is the documented design, not a defect.

**Decision.** Phase 4 does **not** rewrite the membership policy architecture. It verifies
that member loan preparation, submission, approval, disbursement and repayment are correct
*when a legitimate configuration is in force*, using a valid configuration in an isolated
test fixture, and it documents precisely what Phase 8 must deliver so that a fresh
production installation can open member lending through ordinary settings.

**Rationale.** The client's order is explicit on both halves: *"Do not prematurely rewrite
the entire membership policy architecture during Phase 4"* and *"Clearly distinguish Phase 4
workflow readiness from final fresh-install member lending readiness, which depends on
Phase 8."* Rewriting the architecture now would also discard the version-freezing that makes
an approved member loan priceable against the policy it was written under.

**What this explicitly does not do.** It does not bypass an eligibility rule, and it does
not activate any financial term the business has not configured. No additional user-facing
policy approval is introduced.

---

## D10 — The Secretary/Treasurer may prepare a member loan application

**Decided** 5 December 2026, by the client's work order §6. **Phase** 4.
**Status** In force.

Phase 2 deliberately withheld `member_loans:create` from the counter, and said so: *"Member
lending is Phase 4's module and is closed on any database until Phase 8 activates a
membership policy, so granting it now would hand the counter a capability with nothing
behind it and no way to test that it is correctly bounded."* Phase 4 is that phase, and the
harness now carries a configuration the bound can be tested against.

**Decision.** Grant `member_loans:create` to `secretary_treasurer`. The client's §6 names
*"Prepare an eligible member loan application"* among the operations the Secretary must be
able to perform.

**What stays withheld.** `loans:approve`, `loans:disburse`, `loans:cancel`,
`payments:reverse`, `savings:reverse` and the write-off capabilities. Preparing an
application decides nothing.

**There is no `member_loans:approve` to withhold alongside it.** A member loan is approved
through `loans:approve`, by `20261021000100`'s own decision: the eligibility rules live in
`validate_loan_for_approval`, so an approver holding `loans:approve` still cannot approve an
unqualified member, and a separate capability would let a business grant member-loan
approval to somebody it does not trust with lending. Earlier records in this programme —
`PROGRESS-TRACKER.md` §Phase 2 among them — name a `member_loans:approve`; no such
capability exists, and the correction is recorded here.

**Accounting and security impact.** None at the point of the grant. A member loan
application posts no journal entry; `assess_member_loan_eligibility()` and
`approve_member_loan()` are unchanged, so every eligibility rule — membership status, the
qualifying period, the savings multiple, the active-loan limit — is enforced exactly as
before, against the caller's own policies.

---

## D5 — Password recovery for a customer is staff-assisted

**Decided** 3 December 2026 by the implementation. **Phase** 3. **Status** In force.

A customer's authentication address is derived from their phone number under `.invalid`
(RFC 2606), which can never resolve or receive mail. There is therefore nothing to send a
reset link to, and no self-service recovery is possible without changing the identity
model — which would put a privileged credential on the login path or create an account
enumeration oracle, the two things that model exists to avoid.

So an officer holding `clients:manage_login` issues a temporary password in person, and
the account is forced to change it at next sign-in. The forcing is a **database**
boundary, not a redirect: `current_profile_id()` refuses a profile that still owes a
change, so such a session resolves to no identity anywhere in the system.

**What this costs.** A customer who cannot reach a branch cannot recover their password.
Accepted, because the business is a counter business and the alternative weakens the
login path for everybody.

---

## D6 — The counter gets two narrow capabilities, not staff administration

**Decided** 3 December 2026 by the implementation. **Phase** 3. **Status** In force.

The client's §3 is explicit: the Secretary/Treasurer, Manager and Owner must be able to
create customer logins, and *"must not gain permission to create privileged staff accounts
or assign administrative roles through this functionality."*

The obvious route — granting `users:create` and `users:assign_role` — is exactly what that
forbids. So `clients:create_login` and `clients:manage_login` were declared instead, and
the work runs through `security definer` functions whose role insert is the **literal**
`'client'`. A single predicate, `is_customer_login_profile()`, is consulted in three places
so that no staff profile can ever be the target of either capability.

`users:create`, `users:assign_role`, `users:reset_password`, `users:disable` and
`clients:link_auth` are unchanged and remain the Owner's. A database test asserts that
exhaustively.

**Why the functions run as the officer rather than as `service_role`.** It costs a little
convenience and buys the thing §6 asks for: the capability check is real, and
`audit_profile_change()` names the person who acted rather than the application.

---

## D7 — Portal notifications are derived from the customer's own records

**Proposed** 3 December 2026. **Answered by the client** 4 December 2026. **Phase** 3.
**Status** In force — the derived reading was authorized and is built.

The client's §7 asks the customer dashboard to show *"relevant notifications"*, and §9
lists a Notifications entry in the portal menu. The repository has a notifications system,
but every notification in it is addressed to staff, and `notifications:view` is a staff
capability: granting it to the `client` role would open the staff `/notifications` route to
borrowers, which is the opposite of what Phase 3 is for.

**Proposed instead:** derive the customer's notices from records they are already
authorized to read — an overdue instalment, a repayment falling due, a receipt newly
recorded against their loan, a temporary password still in force. No new table, no
staff-addressed notification reaching a borrower, and nothing fabricated.

**The alternative, if the client prefers it:** a borrower-addressed notification table,
written by the existing posting paths. That is more faithful to "notifications" as a
feature and is a larger piece of work than the rest of §7 combined.

**How it was answered.** The client's Track A work order, §4.1, lists *"notifications"*
among the things an ordinary customer's portal must show, and §4.3 lists **Notifications**
as the eighth of the nine required menu entries — while §10 continues to forbid weakening
RLS and §5 forbids widening shared permissions definitions. Taken together that is the
proposed answer and not the alternative: build the entry, derive it from the customer's own
authorized records, and leave the staff notifications system and `notifications:view`
untouched.

**What was therefore built.** `/portal/notifications`, reading only rows the borrower's own
RLS self-clauses already return: overdue instalments, the next instalment falling due,
payments newly recorded against their loans, and a temporary password still in force. No
new table, no new migration, no new capability, and no staff-addressed notification
reachable by a borrower. Verified in a browser as scenario **P3-13** at all three
viewports.

**The alternative remains available.** If the client later wants a borrower-addressed
notification table written by the posting paths, nothing built here stands in its way: the
derived view would become one source among two rather than being replaced.

---

## D8 — `clients:manage_login` goes to the counter, not only to the Owner

**Decided** 3 December 2026 by the implementation. **Phase** 3. **Status** In force.

Creating a customer login and *maintaining* one were considered separately. Withholding
the maintenance half from the Secretary/Treasurer would reproduce finding **F6** in a new
place: a customer who has forgotten their password is standing at the counter, and the
person in front of them would have to fetch the Owner.

So both capabilities go to the Secretary/Treasurer, the Manager and the Owner alike. The
narrowing that makes this safe is not the role list; it is that neither capability can
reach a profile which is not a customer login.

---

## Standing production and safety decisions

**In force since Phase 1. Reaffirmed 3 December 2026.** These are not negotiable per-phase
choices; they are the operating conditions of the whole programme.

| Rule | Note |
| --- | --- |
| Preserve all existing staff accounts | Production holds staff accounts and **no** operational financial records |
| Do not reset or modify production | Production project `lbmgfummtfqivjrjdcbx` |
| Do not insert demo data into production | — |
| Do not weaken financial controls | Maker-checker, separation of duties, verification |
| Do not bypass RLS | RLS is the real security boundary, not the application layer |
| Do not modify historical migrations | All changes are forward-only |
| Do not access the old testing database | — |
| Do not resume backup development | — |
| Do not introduce paid services | — |
| Do not merge into `main` | **Automatic production deployment is enabled on `main`** |
| Do not deploy to Vercel | — |
| Do not use service-role credentials to bypass staff authorization | Stated explicitly for Phase 2 §3.3 |
| Do not bypass browser forms with direct SQL or RPC calls when testing a workflow | Stated explicitly for Phase 2 §3.5 |

---

## Open questions — awaiting the client

| # | Question | Blocks | Raised |
| --- | --- | --- | --- |
| Q1 | **Confirm D4:** may the Manager hold `agency:providers`, leaving approval with the Owner? Without this, no provider can ever go live with one Owner. | Phase 6 | Phase 1 audit §11.5 |
| Q2 | **Do any capital or agency transactions exist in production?** The audit never contacted production, so the migration and back-fill plan for Decision A cannot be finalised. | Phase 5 | Phase 1 audit §11.2 |
| Q3 | **Please re-supply the original restructuring specification** so it can be committed verbatim. Phases 3–10 in `MASTER-ROADMAP.md` are reconstructed from the audit's citations, not quoted. | Phases 3–10 | This commit |
| Q4 | **Please re-supply the definitions of acceptance Scenarios A–G.** They are referenced by the audit and enumerated nowhere in the repository. | Phase 10 | This commit |
| Q5 | **Phase 8 policy architecture design** must be brought for approval before implementation, as the specification requires. Not yet drafted. | Phase 8 | Phase 1 audit §10 |
| ~~Q6~~ | ~~**Confirm D7:** should portal notifications be derived from the customer's own records, or should a borrower-addressed notification table be built?~~ **Answered 4 December 2026** by the Track A work order §4.1 and §4.3: derived from the customer's own records. See D7. | — | Phase 3 audit |

---

## Decisions explicitly *not* taken

Recorded so that a later session does not mistake silence for permission.

- **No new roles.** *"Do not invent unnecessary roles or give ordinary employees
  unrestricted administrative permissions."* The five roles are Owner/Administrator,
  Manager, Secretary/Treasurer, ordinary client and registered member.
- **No change to the Manager or Owner levels beyond D4.** The Phase 1 audit assessed both as
  well judged and recommended leaving them almost untouched.
- **No weakening of approval, disbursement, reversal or verification.** These stay exactly
  where they are.
- **No restructuring of the membership policy tables.** The versioning protects existing
  members' contractual terms (Phase 8).
- **No weakening of the customer portal's isolation model.** It is sound. Phase 3's audit
  found it needs **no** extending either: the `profile_id = current_profile_id()`
  self-clauses are already complete across twenty migrations, and Phase 3 added nothing to
  them and relaxed nothing in them.
- **No second identity for a member.** One person has one online account covering their
  customer and membership activity. What a member sees comes from their membership record,
  not from a second role or a second login (Phase 3 §4).

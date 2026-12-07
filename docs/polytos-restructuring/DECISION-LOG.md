# POLYTOS — Decision Log

Every approved architectural, operational, accounting and security decision in the
restructuring programme, in the order it was approved.

**Rule of this log.** A decision is recorded here only once the client has approved it.
Recommendations awaiting approval live in the "Open questions" section at the end, and are
moved up when answered. Nothing is implemented on the strength of a recommendation.

**Last updated** 6 December 2026.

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

**Recommended** by the Phase 1 audit (F4). **Approved** 5 December 2026, in the Phase 6
authorization: "The Manager must be able to prepare provider registration and propose
provider terms. The Owner retains independent approval. Decision D4 is approved."
**Phase** 6. **Status** ✅ **Approved and implemented** —
`20261204140000_agency_provider_registration_capability.sql`.

**Decision as approved.** The Manager may prepare a provider registration and propose its
commercial terms. The Owner retains independent approval.

**What was implemented, and why it is narrower than the recommendation.** The authorization
also instructed: "Audit all operations covered by `agency:providers` before granting it to
the Manager. Use a narrower capability if necessary to prevent unintended privileges."

That audit found twelve functions behind `agency:providers`, of which only two are the
decision — `register_agency_provider` and `revise_agency_provider_terms`. The deciding case
is `set_agency_service_limit`, which sets `max_single_transaction`, the ceiling the posting
engine refuses past. The Manager already holds `agency:write`, `agency:verify` and
`agency:verify_high_value`, so granting `agency:providers` wholesale would have let one
person raise the ceiling and then record and verify a transaction under it. That is a
privilege the decision does not ask for and nobody would have noticed being granted.

So a new capability of exactly the decision's width was created,
`agency:provider_registration`, granted to the Manager and to the Owner. The other ten
functions still require `agency:providers`, which remains the Owner's alone, and the
migration asserts all of that about itself: that the Manager holds none of
`agency:providers`, `agency:provider_approval`, `agency:commission_exception`,
`agency:variance_adjustment` or `agency:reverse_cross_day`; that the nine un-widened
functions still name `agency:providers` and do not name the new capability; and that
`approve_agency_provider_terms` still raises `SD001` on a registrant approving their own
work.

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

**Approved** 3 December 2026. **Phase** 6 and 7. **Status** ✅ Implemented in Phase 6 —
`ReviseTermsForm` in `components/agency/provisioning-forms.tsx`, on the Register screen of
each module, calling `reviseAgencyProviderTermsAction`.

Two constraints shaped the form. Both commission selects offer **"Leave as it is"** first,
because a select that defaulted to its first option would silently rewrite the commission
model every time somebody corrected a rate. And only **provisional** providers are offered:
once the Owner has approved terms, the agreed rate is the agreement, and changing it is a
new approval rather than an edit. Historical terms are protected by the schema rather than
by the form — `agency_transactions` snapshots `commission_rate_bps_applied` and
`commission_fixed_applied` at posting — which is asserted in `[P6-W9]`.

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

## Decision I — Phase 4 is accepted; Phase 8 is authorized

**Approved** 5 December 2026, by the client's work order *"Track A Phase 4 Acceptance and
Phase 8 Authorization"*. **Phase** 8. **Status** In force.

Phase 4 is accepted, conditional on the CI certification — which passed. Phase 8 is
authorized to proceed **directly**: *"Once all four gates pass, proceed directly to Phase 8
without requesting another approval."* This also answers Q5, which had held Phase 8 on a
design approval: the order both authorizes the phase and specifies the interface.

**Three Phase 4 limitations are accepted as limitations, not as verified work**, and the
client's instruction is explicit — *"Do not misrepresent these limitations as completed
verification"*:

1. supporting-document upload is not verified through a browser connected to real object
   storage, and **must be before final production acceptance**;
2. the pre-existing bare `npm test` database guard defect stands, documented;
3. member lending works under a valid membership configuration; fresh-install readiness
   depended on Phase 8.

**The primary Phase 8 requirement, in the client's words.** *"The client does not want
complicated membership policy workflows."* Policy versions, drafts, approvals, publication,
putting a policy in force and transition management are to be removed from what an ordinary
business user must do, and replaced by *"a straightforward Membership Settings interface"*.
*"Internal versioning may remain where necessary for historical integrity, but the business
user must not be required to manage it manually."*

**What it does not remove.** Approval requirements for individual loans, financial
transactions, benefit claims and withdrawals are untouched: §7 of the order limits the
simplification to *business configuration*.

**Outcome.** Phase 8 was completed on 6 December 2026 and signed off **PASS** with seven
stated limitations — `PHASE-8-HANDOVER.md` §16, §18. Work **stopped** for the client's
approval, per §19, and the client gave it the same day. See Decision J.

---

## Decision J — Phase 8 is accepted; integration is prepared but not performed

**Approved** 6 December 2026, by the client's work order *"Track A Phase 8 Acceptance and
Integration Preparation"*. **Phase** integration. **Status** In force.

Phase 8's implementation is accepted. The client independently confirmed the four GitHub
Actions gates green on `dc808df` (run 47620220518), and the documentation-only head
`fcb53d7` carries the same four green on run 47623610062.

**What the order authorizes.** Closing the outstanding verification gaps; reviewing the
remaining membership limitation; preparing the integration; preparing the combined migration
strategy; consolidating the final acceptance matrix; a read-only assessment of importing an
existing portfolio.

**What it does not authorize, in the client's own words.** *"You may perform a disposable
local trial merge of the existing verified snapshots for conflict analysis. Do not push that
trial merge or update polytos-integration. Do not merge either implementation into the other
developer's branch. Actual integration requires my explicit approval after Phase 7."* Also:
*"Do not begin additional membership feature development without authorization"*, *"Do not
implement the import module during this assignment"*, *"Do not begin Phase 9"*, *"Do not
claim Phase 10 completion"*, *"Do not deploy."*

**Two conditions carried from Phase 4 and Phase 8, and how they stand.** The client's
instruction on the document-upload gap was *"If the environment cannot support this
verification, report the precise blocker. Do not claim the upload is verified."* The
environment did support it: a real `supabase/storage-api` under Docker with a file backend
and no paid service, synthetic documents only, 22 browser tests on a stack built from
nothing. The gap is **closed**, with evidence. The fresh-business gap is closed the same way
— *"Do not substitute an already configured financial book for a genuine opening-business
scenario"* — by an installation holding nothing but the bootstrapped Owner, 19 browser
tests. `PHASE-8-HANDOVER.md` §16.8.

**Outcome.** Preparation is complete; the five deliverables are named at the top of
`SESSION-HANDOVER.md`. Nothing about the integrated application is claimed as verified, and
`FINAL-OPERATIONAL-TEST-PLAN.md` marks every integrated scenario `NOT VERIFIED` until the
branches are actually combined and tested under the client's authorization.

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

## D11 — The terms in force govern the live book; what is recorded stays frozen

**Decided** 6 December 2026, under the client's work order §8. **Phase** 8.
**Status** In force.

Phase 8 had to answer a question the policy workflow had never been made to answer: when the
Owner changes a figure, whose terms change? The first implementation left every existing
member frozen to the version they enrolled under, and three facts made that a trap — the
eight `is_*_enabled` columns begin `status = 'active'`; a membership, a savings account and
a claim each freeze the version they were created under; and
`membership_policy_allows()`, which every posting function consults, read those columns. The
first settings save therefore closed savings, member lending, benefit assessment and three
sections of the customer portal to the business's own members, and the only way back was the
manual transition batch Phase 8 exists to remove.

**Decision.** Two questions, kept apart:

- **Are these terms complete?** `policy_terms_permit(version, activity)` — the same
  conjunctions, without the status term. `membership_policy_allows()` is rebuilt on it, so a
  member on frozen terms keeps operating under them and a claim recorded in November is
  still assessable in December. A draft is still refused, and terms whose effective date has
  not arrived are still refused.
- **Which terms govern this member now?** `membership_governing_policy()` answers the present
  tense with the terms in force. A past date still answers with the terms the member was
  enrolled under; an ended membership keeps the terms it ended under; and an assignment the
  retired transition workflow recorded is still honoured, and still answered first.

**What this explicitly does not do.** It does not reprice an approved loan, move a written
schedule, recompute a recorded transaction, or re-open a decided claim. Those facts are
copied or frozen at the moment they are made, and §8 of the order forbids disturbing them:
*"Do not retrospectively reprice approved loans. Do not recalculate previously recorded
transactions using new settings."* A **new** application, deposit or claim by an existing
member runs on the terms in force, because a new application is a future application.

Migration `20261204030000_terms_reach_the_members_already_enrolled.sql`.
`PHASE-8-HANDOVER.md` §6.2.

---

## D12 — Whether an activity is open today is current state, not a policy version

**Decided** 6 December 2026, under the client's work order §4 and §9. **Phase** 8.
**Status** In force.

An Owner may withhold an activity — *"we are not taking savings this month"* — with a reason
in their own words, so that a feature the business has intentionally disabled explains itself
rather than appearing broken.

**Decision.** That switch is **not** a policy version. It is a singleton row,
`membership_settings`, and the gates are two:

| Gate | Asked when |
| --- | --- |
| `membership_policy_allows(version, activity)` — the terms alone | money the business already owes moves: a withdrawal, a repayment, the payment of a decided claim |
| `membership_intake_open(version, activity)` — the terms **and** the opening hours | the business takes on something new: a member, an account, a deposit, an application, a claim |

**Rationale.** A switch recorded on the newest version would never reach a member governed
by an older one, and it would turn *"are we open today"* into a question about history.
Withholding savings must stop new deposits without confiscating a balance, blocking an
approved claim's payment or making every member read as unqualified.

---

## D13 — The five required decisions ship undecided, in the business's own words

**Decided** 6 December 2026, by the client's work order §5. **Phase** 8.
**Status** In force.

The order names five decisions that must be resolvable: whether qualifying months run
consecutively, whether savings may be withdrawn while a member loan is outstanding, how
often the rate is charged, what the rate is charged on, and how much a member may borrow
against their savings.

**Decision.** Each is asked as a question in business language, with its consequence beside
it and **no pre-selected answer**. A dropdown that opens on an answer would be this system
deciding the client's policy, and §5 forbids it: *"Do not invent financial terms on behalf of
the company."* Where a required decision is unanswered, the readiness panel names the
setting that is missing, in the same words the question uses.

No raw database field name and no basis-point suffix appears on the screen — asserted as a
property of the whole page, not control by control.

---

## D14 — The monthly repayment date convention is a write-once business answer

**Decided** 6 December 2026, by the client's work order §6. **Phase** 8.
**Status** In force.

`repayment_frequencies.month_anchor` was NULL and the monthly cadence inactive, because what
a monthly collection does in a month with no 31st is a business decision nobody had made.
§6 forbids guessing it: *"Do not silently guess due dates."*

**Decision.** It is a question on the settings screen, with the two answers named in business
language and a comparison table of worked examples for both — 31 January, a leap-year 29
February, a 30th — every figure recomputed against the database's own date arithmetic, so the
examples a reader is shown are what will actually happen.

The answer is **write-once**, enforced in the function and in a table guard, and once loans
can be scheduled against it the control is disabled with the reason beside it, so an Owner is
never invited to make a change that would be refused. Schedules already written do not move.

---

## D15 — The policy register survives as read-only configuration history

**Decided** 6 December 2026, under the client's work order §12. **Phase** 8.
**Status** In force.

§12 asks that user-facing policy navigation be replaced, obsolete workflow controls removed
and old routes handled deliberately — and in the same breath: *"Preserve historical
configuration records and authorized audit access. Do not delete financial history."*

**Decision.** `/membership/policies` is kept, with its drafting, approval, activation and
transition controls removed: it is now the register of every set of terms the business has
had, the interval each governed, and the officer who approved it. It takes
`membership_policy:manage`, because that register is management and audit material rather
than counter work; the figures a clerk needs are on the settings screen, which every holder
of `membership:view` reads.

`/membership/policies/new` and `/membership/policies/transitions` are permanent redirects to
the settings screen, guarded at `membership:view` — guarding a redirect with the capability
of the screen that was removed turned *"this moved, here it is"* into *"no access"* for a
Secretary with an old bookmark.

The four transition functions are kept and still audited. They are no longer needed for new
terms to reach existing members (D11), but a business that wants each member's recorded
acceptance of a change still reaches them through an authorized officer.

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

## D9 — `branch_cash_position` is replaced, not supplemented

**Decided** 6 December 2026 by the implementation. **Phase** 7. **Status** In force.

`PHASE-7-ARCHITECTURE.md` first planned a second view, `branch_cash_position_by_kind`,
with the existing `branch_cash_position` keeping its fixed `cash_at_hand` /
`mtn_mobile_money` / `airtel_money` / `cash_at_bank` / `agency_float` / `in_transit`
columns "for the historical compatibility §8 requires", and nothing reading it. On
implementing §10 that reasoning did not survive examination, so `20261204180000` replaces
the view instead.

§8's requirement is about **data**: a rename, a revision or a deactivation must not rewrite
history, and a kind with financial history must keep reporting. The long view meets that
on its own terms — it admits an inactive kind at any branch still holding a balance under
it, so a retired kind keeps reporting and the components keep summing to the total. No
historical row is touched either way, so freezing a view's column list buys nothing.

And §10 says *eliminate*. A view whose named components stop summing to its own
`total_liquidity` the moment a seventh kind is registered is the defect, not a
compatibility surface; leaving it in place for a later reader to pick up would be leaving
F17 in the database and merely declining to look at it.

The per-branch total moves to `branch_liquidity` rather than repeating on every row of the
long view, because a total repeated per row is the ordinary way to double-count — which
§10 names in terms. The side effect is a better certificate: the two views are independent
arithmetic over the same ledger, so comparing them proves something, and
`scripts/certify-financial-reconciliation.mjs` now walks an identity per cash kind rather
than only for the two that happened to have columns.

The same judgement applies to `dashboard_collection_summary`, whose four `*_received`
columns are removed in favour of `dashboard_collection_by_method`.

What is **not** changed by this decision: the `cash_at_hand` → `bank` rule in
`assert_cash_banking_accounts`. Banking physical cash *is* the movement of notes and coin
to the bank; that is an accounting rule about what the operation means, which §5 protects,
not a provider name.

---

## D10 — A provider may be renamed, and only renamed

**Decided** 7 December 2026 by the implementation. **Phase** 7. **Status** In force.

§11.20 asks that renaming a provider not break historical references. Phase 7 browser
acceptance found there was nothing to test: a provider's name is written once by
`register_agency_provider` and `revise_agency_provider_terms` does not take it, so in the
whole system — screen, action, RPC — the Owner could not correct a misspelt bank.

The obvious fix, adding `p_name` to the terms revision, was rejected. A terms revision is
approved by a second officer under SD001 because it changes money; a spelling correction
is not that, and routing it through the terms workflow would either make a typo wait for
an approval or make the approval mean less than it does.

So `rename_agency_provider` (`20261204210000`) writes the name and nothing else. It is
guarded by `agency:providers`, refuses a no-op, and records the old name, the new name,
the unchanged code and the reason to the audit log. The migration ends in an assertion
block that fails it if the function's body is ever edited to assign `code`, `category`,
`float_model`, `commission_rate_bps` or `is_active` — because what makes a rename safe for
history is precisely that the provider's *identity* is the code, which no caller can
touch. Every posted transaction continues to resolve to the same row; what changes is the
word a reader sees.

The screen says so in the words the Owner reads: *"Provider renamed. Every transaction
already posted still resolves to it."*

---

## D11 — Module membership is read from the registry at every point of use

**Decided** 7 December 2026 by the implementation. **Phase** 7. **Status** In force.

F16 made the provider categories rows, each carrying its own `agency_module`. §3 is
explicit that module membership must then be an assignment rather than a rule. Phase 7
found five places that had kept the rule in a smaller form — two pages filtering on
`['agency_banking']` or `['agency_banking', 'mobile_money']`, two report columns reading
`providerCategory === 'agency_banking' ? 'Agent Banking' : 'Mobile Money'`, and one form
defaulting to `'agency_banking'` — and in each the else-branch swallowed every category
the Owner had created.

Two consequences, both in force:

1. **One function answers "which module is this category in", for a reader.**
   `agencyModuleLabel(code, registry)` in `lib/agency/modules.ts`, used by the hub's
   commission section and by the commission export, so the screen and the printout cannot
   disagree. An unassigned or unreadable category prints its own code: a code in a cell is
   visibly a fallback, where the wrong module name is not.
2. **A category filter in the data layer has three cases, and a screen must state
   which.** Omitted or `null` narrows nothing; an empty list narrows to nothing; a list
   narrows to it. Both `getAgencyProvidersByCategory` and `getAgencyAgentAccounts` apply
   them identically. The distinction is not pedantry: "the registry could not be read" and
   "this module has no category" are different facts, and collapsing them shows a reader
   either the other module's accounts under their own heading or an empty screen that
   looks like an unconfigured business.

`tests/integration/hardcoding-audit.test.ts` now scans for the six seeded category codes
as well as the provider names and the payment-method codes, so the next instance is a
failing gate rather than a defect found in a browser.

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
| ~~Q1~~ | ~~**Confirm D4:** may the Manager hold `agency:providers`, leaving approval with the Owner?~~ **Closed 5 December 2026** by Track B: D4 was approved in the Phase 6 authorization and implemented as the narrower `agency:provider_registration`, for the reason recorded under D4. | — | Phase 1 audit §11.5 |
| Q2 | **Do any capital or agency transactions exist in production?** The audit never contacted production, so the migration and back-fill plan for Decision A cannot be finalised. Now **Track B's**, with Phases 5–7. | Phases 5–7 | Phase 1 audit §11.2 |
| Q3 | **Please re-supply the original restructuring specification** so it can be committed verbatim. Phases 3–10 in `MASTER-ROADMAP.md` are reconstructed from the audit's citations, not quoted. | Phases 3–10 | This commit |
| Q4 | **Please re-supply the definitions of acceptance Scenarios A–G.** They are referenced by the audit and enumerated nowhere in the repository. | Phase 10 | **CLOSED 7 December 2026.** Supplied in §1 of the accelerated acceptance order, implemented as 69 browser scenarios and recorded in `ACCEPTANCE-TEST-MATRIX.md` §5. Note that the audit's one fragment — *"Scenario E step 1: register a new, previously unknown banking provider"* — belongs to the Phase 7-dependent set (§7 of that matrix), not to A–G |
| ~~Q5~~ | ~~**Phase 8 policy architecture design** must be brought for approval before implementation.~~ **Answered 5 December 2026** by the client's work order, which authorized Phase 8 directly and specified the interface: *"Replace them with a straightforward Membership Settings interface."* See Decision I. | — | Phase 1 audit §10 |
| ~~Q6~~ | ~~**Confirm D7:** should portal notifications be derived from the customer's own records, or should a borrower-addressed notification table be built?~~ **Answered 4 December 2026** by the Track A work order §4.1 and §4.3: derived from the customer's own records. See D7. | — | Phase 3 audit |
| Q7 | **Must a member record their acceptance of changed membership terms, and on what footing?** The machinery exists, is granted and is audited; no screen reaches it, so after an ordinary settings save every existing member is governed by terms they have not accepted while `membership_terms_are_accepted()` still reports true, because it compares against the version frozen at enrolment. Measured, not inferred — `evidence/membership-acceptance/`. **Five options, A–E; C and D recommended.** This is a contractual question about the client's own obligations to their members, so no business policy was invented and nothing was decided. | Production acceptance of the membership programme; possibly a new phase | 6 Dec 2026, `INTEGRATION-READINESS-REPORT.md` §4.4 |
| Q8 | **May a customer read their own photograph in the portal?** It is currently refused by design — the storage policies admit staff only, and the portal shows no photograph. Closing it would be a deliberate widening of a customer's read surface, so it is brought for approval rather than taken. | Nothing today | 6 Dec 2026, `INTEGRATION-READINESS-REPORT.md` §4.2 |
| Q9 | **What is the scope of the existing-portfolio import?** No import capability of any kind exists. Six questions must be answered before an implementation can be specified — chiefly whether historical interest already accrued is restated or carried as an opening balance. **Historical disbursements and repayments must never be posted as newly occurring transactions**, which the assessment holds to throughout. | Going live for a business that already has clients, members, loans and savings | 6 Dec 2026, `EXISTING-PORTFOLIO-IMPORT-ASSESSMENT.md` §B.6 |
| Q10 | **Should F17 (dynamic payment methods) be planned against the combined schema rather than Track B's branch alone?** It touches 7 database CHECK constraints and 23 TypeScript modules, and two of the affected tables are Track A's. Planning it on one branch alone will produce a conflict at integration. | Phase 7 | 6 Dec 2026, `INTEGRATION-CONFLICT-MATRIX.md` |

---

## Closed questions

| # | Question | Resolution |
| --- | --- | --- |
| Q1 | **Confirm D4:** may the Manager hold `agency:providers`, leaving approval with the Owner? | **Closed 5 December 2026.** D4 approved in the Phase 6 authorization. Implemented as the narrower `agency:provider_registration`, for the reason recorded under D4 — the authorization's own instruction to audit the capability first and narrow it if necessary. |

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
  members' contractual terms, and Phase 8 honoured this: it changed what the business is
  *asked*, not how the terms are *stored*. The chain is still append-only, the freeze points
  are still where they were, and the only change to the gates separates two questions that
  had been conflated (D11).
- **No weakening of the customer portal's isolation model.** It is sound. Phase 3's audit
  found it needs **no** extending either: the `profile_id = current_profile_id()`
  self-clauses are already complete across twenty migrations, and Phase 3 added nothing to
  them and relaxed nothing in them.
- **No policy on members accepting changed terms.** Q7 is open and deliberately
  undecided. No screen was built, no notification was sent, no member was recorded as having
  accepted anything, and nothing in the system was changed to imply that members accept
  changed terms automatically. The historical terms of existing loans and obligations stay
  as they are.
- **No portfolio import.** `EXISTING-PORTFOLIO-IMPORT-ASSESSMENT.md` is an assessment and a
  proposal. No import code, no staging tables, no migration and no capability were created.
- **No integration.** The trial merge of 6 December 2026 was local, disposable and never
  pushed; its worktree and databases were removed. `polytos-integration` stands at
  `3751574`, `polytos-finance-agency` at `1c66576`, both unmoved.
- **No second identity for a member.** One person has one online account covering their
  customer and membership activity. What a member sees comes from their membership record,
  not from a second role or a second login (Phase 3 §4).

---

# The three decisions standing between now and Wednesday

**Added 7 December 2026**, under §8 of the accelerated acceptance order: *"Do not implement
without separate approval: historical customer portfolio import; membership terms acceptance
enhancements; customer photograph access changes. Document whether each affects Wednesday's
core-system delivery, and what the client must agree to defer if it cannot be completed
safely."*

**None of the three has been implemented.** No code, no migration, no capability, no screen.

## The short answer

| | Decision | Affects the core system delivery? | Blocks it? |
| --- | --- | --- | --- |
| **Q9** | Historical customer portfolio import | **Yes — but only for a business that already has customers** | **Yes, for going live. No, for the delivery itself** |
| **Q7** | Membership terms acceptance | **No** | **No** |
| **Q8** | Customer photograph in the portal | **No** | **No** |

**Only one of the three can stop the business using the system, and it is Q9.** The other two
are improvements to things that already work correctly. That distinction is the whole of this
section, and it is worth making plainly, because all three have been carried together in the
open-questions list and they are not the same kind of problem.

---

## Q9 — Historical customer portfolio import

### What it is

The business has customers, loans, savings and members **today**, in whatever it uses now. The
system has no way to load them. `EXISTING-PORTFOLIO-IMPORT-ASSESSMENT.md` is an assessment, not
an implementation: there is no import capability of any kind, no staging table, no migration.

### Does it affect Wednesday's delivery?

**It does not affect the delivery. It decides what the delivery is for.**

| If the business | Then |
| --- | --- |
| Is starting lending from nothing | **Q9 is irrelevant.** Register the first customer on day one. This path is verified end to end — Phase 10 Scenario A opens a business from an empty installation, and `opening-business` and `fresh-install` both pass |
| Already has customers and live loans | **Q9 blocks going live, completely.** Staff would have to re-enter every customer, every loan, every balance and every schedule by hand, or run two systems in parallel |

**This is the question to put to the client first, because the answer changes everything
else.** Nothing in the programme documents records which of the two the business is, and it has
not been assumed either way.

### Why it cannot be done safely in two days

Not for lack of effort. Because of what the assessment found:

1. **The client's own data has never been seen.** §B.6 asks for one real workbook with the
   client's own column names. Every estimate is guesswork until then, and an import built
   against guessed columns is an import that silently loads the wrong figures.
2. **The scale is unknown.** How many clients, loans and historical repayments is the
   difference between a day's work and a month's.
3. **The largest scoping question is unanswered:** whether per-repayment history is needed, or
   whether opening balances and remaining schedules are enough. Per-repayment history is most
   of the work.
4. **Interest treatment at the opening date is undecided** — restated, or carried as an opening
   balance. Get this wrong and every historical loan's figures are wrong.
5. **The hardest constraint:** a historical disbursement or repayment must **never** be posted
   as a newly occurring financial transaction. Doing so would put last year's lending into this
   year's income, overstate the surplus, and — if the business pays a profit share — pay money
   out against it. An import written in a hurry is exactly how that happens.

### What the client must agree to defer

> **That the system goes live for new business first, with the existing portfolio loaded
> later.**

In practice:

| | |
| --- | --- |
| New customers and new loans are recorded in this system from the go-live date | |
| Existing loans continue to be serviced **wherever they are serviced now**, until the import is built | |
| The two are not mixed. A customer with an old loan and a new one has the old one in the old place until the import runs | |
| The import is scoped properly, against the client's real data, as its own piece of work with its own acceptance | |
| **Nothing is hand-entered as a shortcut.** Twenty loans typed in by hand with approximate balances is an import, performed badly, with no audit trail and no reconciliation | |

**If the client cannot accept that**, the system cannot go live until the import is built, and
no date can honestly be given for that until §B.6's six questions are answered.

---

## Q7 — Membership terms acceptance

### What it is

When the Owner changes the membership terms, a new policy version is created and governs from
then on. Existing members are not asked to accept it. The machinery to record an acceptance
exists, is granted and is audited — **no screen reaches it.**

There is a subtlety, measured rather than inferred (`evidence/membership-acceptance/`):
`membership_terms_are_accepted()` compares against the version frozen **at enrolment**, so after
an ordinary settings save it still reports true for every existing member. They are governed by
terms they have not accepted, and nothing reports that.

### Does it affect Wednesday's delivery?

**No.** Membership works. Enrolment records an acceptance of the terms in force at the time,
witnessed, versioned and audited — Phase 10 Scenario E proves it. Every loan and obligation
keeps the terms it was made under; `20261204030000_terms_reach_the_members_already_enrolled.sql`
is on the branch and the policy history is append-only and not editable.

**It is a contractual question, not a defect.** Whether a member must accept varied terms
depends on what the client's own membership agreement says — which is the client's document and
their obligation. **No business policy was invented and nothing was decided.**

### What the client must agree to defer

> **That for now, changed terms govern on notice, and members are told at the counter.**

That is Option A in `INTEGRATION-READINESS-REPORT.md` §4.4, and it is **acceptable only if the
client's own agreement permits variation on notice.** The client has to check their agreement;
nobody else can.

| | |
| --- | --- |
| **If it does permit variation on notice** | Nothing is needed before go-live. Build C and D afterwards, to gather evidence rather than to fix a problem |
| **If it does not** | This becomes a real obligation and must be built before the business changes its terms — not before it goes live. The terms in force today were accepted at enrolment |

**The recommendation stands: C and D together, after integration.** They share one database
function and one validator, both are additive, and **neither can lock a member out of the
programme.** Option E can, and is not recommended without a clear contractual requirement.

### One thing to say to the client plainly

**Do not change the membership terms between go-live and this being built**, unless the
agreement clearly permits variation on notice. Today every member's acceptance matches the
terms they are under. The first settings save is what creates the gap.

---

## Q8 — Customer photograph in the portal

### What it is

A customer cannot see their own photograph in their portal. The storage policies admit staff
only, and the portal shows no photograph.

**This is a deliberate refusal, not an omission.** Closing it would widen what a customer's
session can read from object storage, so it is brought for approval rather than taken.

### Does it affect Wednesday's delivery?

**No**, on any reading. The customer portal is complete and verified: their loans, payments,
statements, notifications, profile and — for a member — savings, membership and benefits.
Phase 10 Scenario C and D prove a customer signing in, seeing their own records and being
refused another customer's. §9 of the acceptance order puts financial verification and
authorization above everything, and this is neither.

**Nobody has asked for it.** It is on the list because the audit noticed the asymmetry — the
business holds a photograph of the customer and the customer cannot see it — not because it was
reported as a problem.

### What the client must agree to defer

> **That a customer who wants to see their photograph asks at the counter.**

Nothing is lost. If the client does want it, two things must be decided first, and they are the
reason it is a decision rather than a task:

| | |
| --- | --- |
| 1 | **Whether a customer's own photograph should be readable by their session at all.** It is the most identifying thing the business holds about them, and a readable object is a shareable URL |
| 2 | **If yes, by what mechanism** — a short-lived signed URL rather than a broadened storage policy, so the widening cannot outlive the request |

**The recommendation is to defer it**, and if the client asks for it, to build it as a
time-limited signed read rather than by relaxing a policy that currently admits staff only.

---

## What this section does not do

- It does **not** approve any of the three. §8 says *"Do not implement without separate
  approval"*, and nothing was implemented.
- It does **not** decide Q7 on the client's behalf. It is a question about their obligations
  to their own members, under their own agreement.
- It does **not** assert which kind of business this is. **Q9's answer is unknown**, and it is
  the single most consequential unanswered question about going live.

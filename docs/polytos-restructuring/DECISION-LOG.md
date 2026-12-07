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
**Status** Capability approved; not yet implemented.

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

**Proposed** 3 December 2026. **Phase** 3. **Status** **OPEN — awaiting the client.**
Nothing has been built on it.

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

**Until this is answered, the Notifications entry should not be built.**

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
| Q2 | **Do any capital or agency transactions exist in production?** The audit never contacted production, so the migration and back-fill plan for Decision A cannot be finalised. | Phase 5 | Phase 1 audit §11.2 |
| Q3 | **Please re-supply the original restructuring specification** so it can be committed verbatim. Phases 3–10 in `MASTER-ROADMAP.md` are reconstructed from the audit's citations, not quoted. | Phases 3–10 | This commit |
| Q4 | **Please re-supply the definitions of acceptance Scenarios A–G.** They are referenced by the audit and enumerated nowhere in the repository. | Phase 10 | This commit |
| Q5 | **Phase 8 policy architecture design** must be brought for approval before implementation, as the specification requires. Not yet drafted. | Phase 8 | Phase 1 audit §10 |
| Q6 | **Confirm D7:** should portal notifications be derived from the customer's own records, or should a borrower-addressed notification table be built? | Phase 3 §7's notifications section | Phase 3 audit |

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
  members' contractual terms (Phase 8).
- **No weakening of the customer portal's isolation model.** It is sound. Phase 3's audit
  found it needs **no** extending either: the `profile_id = current_profile_id()`
  self-clauses are already complete across twenty migrations, and Phase 3 added nothing to
  them and relaxed nothing in them.
- **No second identity for a member.** One person has one online account covering their
  customer and membership activity. What a member sees comes from their membership record,
  not from a second role or a second login (Phase 3 §4).

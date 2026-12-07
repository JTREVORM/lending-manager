# POLYTOS — Acceptance Test Matrix

Every business workflow that must pass before the system is accepted.

**Last updated** 6 December 2026 · **Branch** `polytos-finance-agency` (Track B), for
§1B below. Sections 1 to 1A were recorded on 4 December 2026 on `ccr-128be40c-1h8ogb`
(which contains every commit of `ccr-0c30cbdc-1gvsu9`; the transition is recorded in
`SESSION-HANDOVER.md`)

## Columns

| Column | Meaning |
| --- | --- |
| **Role** | The account the workflow is performed as. |
| **Workflow** | The business operation, as a person would describe it. |
| **Expected outcome** | What must happen. |
| **Actual outcome** | What did happen, on the last run. `—` means not yet exercised. |
| **Test reference** | The spec file and test name, or the evidence file. |
| **Status** | Not started · In progress · Blocked · Implemented, not verified · Verified · Approved |

## Rules this matrix enforces

1. **A workflow is only Verified by a real browser submission** against the production
   Next.js build, real authentication and the real database authorization layer. A passing
   unit or database test is never sufficient — that is the lesson of Phase 1.
2. **Negative workflows count.** A control that cannot be proven to refuse is not a control.
3. **No fixture shortcuts.** The database is seeded from migrations, not from a fixture that
   pre-approves the policy or pre-activates a provider.
4. **No service-role credentials.** Staff authorization is exercised as staff.

---

## The test environment

| Component | What is used |
| --- | --- |
| Database | PostgreSQL 16, created empty, all migrations applied from zero |
| API | PostgREST 12.2.3 — the same server Supabase runs |
| Auth | The repository's own GoTrue-compatible shim (the only substitution) |
| Application | The production Next.js build, **not** the dev server |
| Browser | Chromium via Playwright, signed in as real Owner, Manager and Secretary accounts |
| Harness | `tests/e2e/harness/stack.sh up` |

Production (`lbmgfummtfqivjrjdcbx`) is never contacted. The old testing database is never
accessed.

---

## 1. Phase 2 — mandatory acceptance scenarios

The fifteen scenarios the client requires for Phase 2, verbatim from the authorization of
3 December 2026. Every one was exercised in a browser against the production Next.js build,
the real PostgREST and the real database authorization layer, signed in as a real
Owner/Administrator, Manager and Secretary/Treasurer account. **No scenario was asserted by
SQL or RPC in place of the form.**

Run of 3 December 2026 — `1,180 passed · 53 skipped · 0 failed (20.0m) — 55 of them Phase 2's own, across three viewports`. Full log:
`evidence/phase-2/browser-suite.log`.

| # | Role | Workflow | Expected outcome | Actual outcome | Test reference | Status |
| --- | --- | --- | --- | --- | --- | --- |
| P2-01 | Secretary | Registers a client | Client created, client number minted, visible in the register | Client created through the form; client number minted and the register links to the right record | `tests/e2e/specs/phase2-secretary-registration.write.spec.ts` › *registers a client, finds them, edits them, and the change sticks* | **Verified** |
| P2-02 | Secretary | Edits permitted customer information | Change persists; forbidden fields unavailable | Occupation and address corrections reached the database; the National Identification Number and document sections are absent from the form for this role | same test, plus *marks the field and keeps every answer when the form is refused* | **Verified** |
| P2-03 | Secretary | Registers a guarantor | Guarantor created with consent and identity verification intact | Guarantor registered from the directory, found by search, corrected, and attached to the borrower. Consent and identity requirements unchanged | `tests/e2e/specs/phase2-secretary-registration.write.spec.ts` › *registers a guarantor…* and *attaches a guarantor to the borrower they came in with* | **Verified** |
| P2-04 | Secretary | Enrols an eligible member | Membership number and savings account created correctly | Membership number issued, savings account opened, witness named, consent captured — after `20261203000200`, `20261203000400` and `20261203000500` | `tests/e2e/specs/phase2-secretary-registration.write.spec.ts` › *enrols an eligible client, takes the fee, and opens the savings account* | **Verified** |
| P2-05 | Secretary | Records applicable membership fees | Fee recorded and posted correctly | Registration fee posted as part of the same enrolment; the figure is the one the policy in force states | same test | **Verified** |
| P2-06 | Secretary | Records an authorized savings deposit | Deposit recorded; balance moves | Deposit recorded and the balance moved by the amount deposited | same test | **Verified** |
| P2-07 | Secretary | Accesses permitted loan preparation workflows | Draft created, edited, resumed, submitted | Application started from the form, resumed on the edit screen, and abandoned — recorded as `cancelled`/`withdrawn`, not as a credit rejection (decision D1) | `tests/e2e/specs/phase2-secretary-registration.write.spec.ts` › *starts a draft from the form, resumes it, and abandons it* | **Verified** |
| P2-08 | Secretary | **Cannot** approve restricted financial transactions | Refused at the data layer, with an explanation | On a genuinely pending application: no approve, reject, disburse or return-for-correction control, and no approval section at all — while the page itself renders | `tests/e2e/specs/phase2-authorization.spec.ts` › *P2-08* | **Verified** |
| P2-09 | Secretary | **Cannot** grant themselves additional permissions | Refused; no privilege escalation path | `/users`, `/users/new` and the role-assignment screens all refuse with an explanation. No interface reachable by this role writes `user_roles` or `role_permissions` | `tests/e2e/specs/phase2-authorization.spec.ts` › *P2-09* | **Verified** |
| P2-10 | Secretary | **Cannot** access restricted administration screens | Refused with an explanation, not a silent redirect | Each restricted screen lands on `/no-access`, naming the capability and the roles that hold it. No silent return to the dashboard anywhere | `tests/e2e/specs/phase2-authorization.spec.ts` › *P2-10* | **Verified** |
| P2-11 | Ordinary client | **Cannot** access staff registration screens | Refused | Every staff registration screen sends the borrower to `/portal` — deliberately not to `/no-access`, which would disclose the authorization model. The portal itself works | `tests/e2e/specs/phase2-authorization.spec.ts` › *P2-11*, *P2-11b* | **Verified** |
| P2-12 | Customer | **Cannot** access another customer's information | RLS identity clause returns exactly one row | A borrower reading another borrower's record gets their own portal; the identity clause returns exactly one row | `tests/e2e/specs/phase2-authorization.spec.ts` › *P2-12* | **Verified** |
| P2-13 | Manager, Owner | Existing functionality remains intact | No regression in staff management, capital, loans, customers, oversight, maker-checker | Eleven Manager screens open; the Manager is still offered the loan decision; still may **not** withdraw a submitted application (`loans:cancel` did not move); may abandon a draft (`loans:cancel_draft` did arrive); Owner administration and the audit trail open | `tests/e2e/specs/phase2-authorization.spec.ts` › *P2-13a*–*P2-13e* | **Verified** |
| P2-14 | Manager, Owner | Capital registration hotfix remains functional | Equity and borrowed capital still record and verify | The capital screens remain the Owner's; registration still opens, still marks its fields and still keeps the figures entered | `tests/e2e/specs/phase2-authorization.spec.ts` › *P2-14a*, *P2-14b*, and `tests/e2e/specs/capital.write.spec.ts` unchanged and passing | **Verified** |
| P2-15 | All staff roles | Navigation accurately reflects actual capabilities | No link leads to a refusal; no capability is unreachable | All 120 destinations the rail offers a Secretary/Treasurer were opened in turn. **None** refused. Before Phase 2 that list included `/clients/new`, `/guarantors/new` and `/membership/enrol` | `tests/e2e/specs/phase2-authorization.spec.ts` › *P2-15* | **Verified** |

### Viewport coverage

| Viewport | What ran there | Status |
| --- | --- | --- |
| Desktop 1440×900 | every scenario, including the write flows | **Verified** |
| Tablet 768×1024 | `phase2-authorization.spec.ts` in full — P2-08 to P2-15 | **Verified** |
| Mobile 390×844 | `phase2-authorization.spec.ts` in full, with the navigation drawer rather than the rail | **Verified** |

The write flows are asserted once, on desktop. Running them three times would register
the same person three times and post the same fee three times; the money is shared state.
What the three viewports do carry is every refusal, every navigation assertion and every
reachability walk — which is where a layout decision can hide a control.

### Defect-reproduction requirement

| Finding | Reproduction against the defect | Status |
| --- | --- | --- |
| F6 — Secretary bounced from `/clients/new`, `/guarantors/new`, `/membership/enrol` | `P2-F6` opens all three as that role. Against the pre-Phase-2 grants each redirected to the dashboard, so the test fails on the original implementation and passes on the corrected one | **Verified** |
| F6's failure mode — the silent redirect | `tests/integration/refusal-destination.test.ts` asserts the destination of a refusal for staff and for a customer separately. Against the original `guardPage` both returned a landing path, so the staff assertion fails | **Verified** |
| The forms discarding entered answers | *marks the field and keeps every answer when the form is refused* submits an invalid registration and reads the other ten answers back off the form. Against `defaultValue` they are empty | **Verified** |
| The enrolment screen with no witness to offer | The enrolment test names a witness. Against the `profiles` table read as a Secretary the list is empty and the screen says there is nobody | **Verified** |
| The membership record crashing for the counter | The enrolment test ends on the member's record and asserts no error boundary. Against the pre-`20261203000500` `medical_benefit_consumed()` the page is the error boundary | **Verified** |

---

## 1A. Phase 3 — mandatory acceptance scenarios

The twenty-four scenarios the client requires for Phase 3, verbatim from the authorization
of 3 December 2026 (§13). **None has been exercised in a browser.** No Phase 3 Playwright
spec exists; the work stopped at the counter's screens. The statuses below say exactly what
each scenario rests on today, and nothing stronger.

Read `PHASE-3-HANDOVER.md` §2 first: §7, §8, §9 and §13 of the authorization are not done,
so the portal half of this table is *Not started* by construction, not by oversight.

Where a row says **Implemented, not verified**, the code path exists and is covered by unit,
integration or database tests, and it has never been submitted through a real form in a real
browser. Under this matrix's own Rule 1 that is not acceptance.

| # | Scenario (verbatim) | What it rests on today | Test reference | Status |
| --- | --- | --- | --- | --- |
| P3-01 | Secretary registers a client without creating a login | The option is optional and defaults to off; registration is unchanged when it is left off. `P2-01` ran against the new form in the `browser E2E` gate on `faadc84` and passed, which proves registration still works — not that this scenario was asserted | `tests/unit/client-validation.test.ts`; `tests/integration/client-ui.test.tsx` | **Implemented, not verified** |
| P3-02 | Secretary registers a client and creates a login | `createClientAction` step 0 and step 4 | `tests/integration/client-ui.test.tsx`; `tests/db/customer-online-accounts.test.ts` | **Implemented, not verified** |
| P3-03 | Secretary creates a login for an existing client | The Online Account section on the customer's record, `createClientLoginAction` | `tests/integration/client-ui.test.tsx` | **Implemented, not verified** |
| P3-04 | Manager and Owner can perform authorized account provisioning | `clients:create_login` is granted to secretary_treasurer, manager and owner_admin | `tests/unit/permissions.test.ts`; `tests/db/customer-online-accounts.test.ts` | **Implemented, not verified** |
| P3-05 | Customer signs in successfully using the configured credentials | Phase 1/2 sign-in, unchanged. Never exercised against an account provisioned by this phase | — | **Not started** |
| P3-06 | Temporary-password change is enforced | `must_change_password` is set at provisioning and `current_profile_id()` excludes a profile that still carries it | `tests/db/customer-online-accounts.test.ts` | **Implemented, not verified** |
| P3-07 | Customer accesses their own dashboard | §7 is not built. `/portal` exists as one long page | — | **Not started** |
| P3-08 | Customer views an actual loan and repayment schedule | §7 is not built | — | **Not started** |
| P3-09 | Staff records a repayment and the updated balance appears in the customer portal | §7 is not built; the staff half is Phase 2 behaviour | — | **Not started** |
| P3-10 | Customer can access authorized receipts and statements | §7 is not built | — | **Not started** |
| P3-11 | Existing client becomes a member without receiving a duplicate account | `enrolMemberAction` reuses the existing identity; `provisionPortalAccount` refuses when `hasAccount && hasLogin` | `tests/integration/membership-ui.test.tsx`; `tests/db/customer-online-accounts.test.ts` | **Implemented, not verified** |
| P3-12 | Member signs in using the existing credentials | Follows from P3-11; never exercised | — | **Not started** |
| P3-13 | Member accesses membership information and savings | §8 is not built. Savings and benefit claims already render on `/portal`; membership information does not | — | **Not started** |
| P3-14 | Customer without membership cannot access restricted membership information | §8 is not built, so there is no restricted membership section to refuse yet | — | **Not started** |
| P3-15 | Customer A cannot access Customer B's records | The RLS identity clause, proven in Phase 2 as `P2-12`. Phase 3 added no policy that widens it; the security certification passes | `tests/e2e/specs/phase2-authorization.spec.ts` › *P2-12*; `tests/db/security.test.ts` | **Verified for Phase 2; not re-run for an account this phase provisioned** |
| P3-16 | Customer cannot access administrative routes or APIs | Proven in Phase 2 as `P2-11`. Phase 3 granted the `client` role no new capability | `tests/e2e/specs/phase2-authorization.spec.ts` › *P2-11* | **Verified for Phase 2; not re-run** |
| P3-17 | Secretary cannot create an administrative account through customer provisioning | `provision_client_portal_account` writes a `client`-role profile only and cannot reach `user_roles` or `role_permissions`; the counter still holds no `users:*` capability | `tests/db/customer-online-accounts.test.ts`; `tests/unit/permissions.test.ts` | **Implemented, not verified** |
| P3-18 | Duplicate account creation is prevented | `pg_advisory_xact_lock` on the phone, the unique profile phone, the `hasAccount && hasLogin` refusal, and `alreadyRegistered()` on the Auth side | `tests/db/customer-online-accounts.test.ts` | **Implemented, not verified** |
| P3-19 | Failed provisioning is recoverable without duplicating customer records | `client_portal_account_state.has_login` makes the half-provisioned state visible, and provisioning resumes from it. A link failure deletes the Auth user it just created | `tests/db/customer-online-accounts.test.ts` | **Implemented, not verified** |
| P3-20 | Authorized password recovery works | `resetPortalPassword` — the officer's own `require_client_portal_password_change` first, then the privileged password write for that one profile | `tests/integration/client-ui.test.tsx` | **Implemented, not verified** |
| P3-21 | Deactivated customers cannot access restricted portal functionality | `set_client_portal_access` sets `profiles.status`; `current_profile_id()` requires `status = 'active'` | `tests/db/customer-online-accounts.test.ts` | **Implemented, not verified** |
| P3-22 | Existing staff authentication and authorization remain functional | The `browser E2E` gate passed on `faadc84`, which is the whole Phase 2 suite against the Phase 3 code | the `browser E2E (production build, fresh seed)` gate on `faadc84` — all four gates green | **Verified** |
| P3-23 | Phase 2 registration workflows remain functional | Same gate — `P2-01` to `P2-07` ran against the amended registration and enrolment forms | same gate | **Verified** |
| P3-24 | The capital hotfix remains functional | Same gate — `P2-14a`, `P2-14b` and `capital.write.spec.ts` | same gate | **Verified** |

### Viewport coverage — Phase 3

| Viewport | What ran there | Status |
| --- | --- | --- |
| Desktop 1440×900 | nothing of Phase 3's own | **Not started** |
| Tablet 768×1024 | nothing of Phase 3's own | **Not started** |
| Mobile 390×844 | nothing of Phase 3's own | **Not started** |

The Phase 2 suite ran across all three on `faadc84` and passed, which is what rows P3-22 to
P3-24 rest on. The new counter screens — the registration checkbox block, the enrolment
block and the Online Account section — have never been looked at on a narrow viewport.

### Credential handling in this suite, when it is written

The authorization forbids exposing passwords, tokens or confidential information in logs,
workflows, screenshots or evidence. The Phase 3 spec must therefore generate its temporary
passwords in the test process, never print them, and mask the password fields before any
screenshot. Phase 2's evidence convention — `evidence/phase-3/<scenario>--<viewport>.png` —
carries over unchanged.

---

## 1B. Phase 6 — mandatory acceptance scenarios

The thirty-five Phase 6 scenarios, plus the nine write workflows behind decisions D4 and
C. The authorization asks for "all 35 Phase 6 browser acceptance scenarios specified in
the project roadmap and original authorization"; the roadmap states Phase 6 as
requirements (§6.1, §6.2, F4, F11, F12, F14, Decision C) rather than as a numbered list,
so each scenario below names the obligation it answers.

Every one is a browser workflow against the production Next.js build, the real PostgREST
and the real database authorization layer, signed in as the seeded Owner/Administrator,
Manager and Secretary/Treasurer accounts. **No scenario claims a pass from SQL or an
RPC**: SQL appears only to read back what a form did.

Read-only scenarios: `tests/e2e/specs/phase6-agency.spec.ts`, run at all three viewports.
Write scenarios: `tests/e2e/specs/phase6-agency.write.spec.ts`, desktop only — they
register providers and approve terms, which is state the readiness gate and the posting
engine read.

| # | Role | Workflow | Expected outcome | Actual outcome | §  | Status |
| --- | --- | --- | --- | --- | --- | --- |
| P6-01 | Owner | Opens Agency in the rail | Two groups, Agent Banking and Mobile Money; no "Consolidated Agency Reports" | Two groups; the third group absent | §6.1 | **Verified** |
| P6-02 | Owner | Reads each group's entries | Exactly three: Record Transaction, Register, Reports | Exactly three in each, no buttons inside a group | §6.1 | **Verified** |
| P6-03 | Owner | Reaches the Mobile Money counter from the rail | The counter opens | Opens on `/agency/record?module=mobile_money` | F12 | **Verified** |
| P6-04 | Owner | Opens both counters | Each offers only its own module's providers | Each counter offers its own module and names none of the other's providers | §6.1 | **Verified** |
| P6-05 | Owner | Opens both Register screens | A form, not an empty screen | Registration form present and complete in both modules | F14 | **Verified** |
| P6-06 | Owner | Opens both Reports entries | Each headed with its module | Headed "Agent Banking" and "Mobile Money" respectively | §6.1 | **Verified** |
| P6-07 | Owner | Looks for every pre-Phase-6 destination | All preserved as sections, none deleted | All twenty-one offered inside a module | §6.1 | **Verified** |
| P6-08 | Owner | Follows every section the rail offers | Each opens; none refuses | Every section opened; no refusal, no error boundary | F11 | **Verified** |
| P6-09 | Owner | Clicks into a float screen | The section list survives the trip | `?module=` is carried, so the sections remain | §6.1 | **Verified** |
| P6-10 | Owner | Looks for the four protected groups | Float, commission, settlement, reconciliation offered in both modules | All four present in both | §6.1 | **Verified** |
| P6-11 | Owner | Reads a section | The list marks the screen being read | `aria-current="page"` on exactly one chip | §6.1 | **Verified** |
| P6-12 | Owner | Reads every module link | No link names a provider | No provider name in any href or label | §3 | **Verified** |
| P6-13 | Owner | Reads an Agent Banking report | Names no Mobile Money provider | None named | §9 | **Verified** |
| P6-14 | Owner | Reads a Mobile Money report | Names no Agent Banking provider | None named | §9 | **Verified** |
| P6-15 | Owner | Transaction report, both modules | Each excludes the other | Excluded in both directions, by a database predicate | §9 | **Verified** |
| P6-16 | Owner | Commission report, both modules | Each excludes the other | Excluded in both directions — this was unscoped at the baseline | §9 | **Verified** |
| P6-17 | Owner | Settlement report, both modules | Each excludes the other | Excluded in both directions — also unscoped at the baseline | §9 | **Verified** |
| P6-18 | Owner | Reads the cash and reconciliation sections | They say they are cross-module | The scope line says a cash count is a branch's and a till's, not a provider's | §9 | **Verified** |
| P6-19 | Owner | Compares the two modules against the registry | Every provider belongs to exactly one module | All seven categories partitioned; no provider in neither | §6.1 | **Verified** |
| P6-20 | Owner | Opens the pending queue and the history | Each is its module's | Scoped by `provider_category`, titled by module | §6.1 | **Verified** |
| P6-21 | Owner | Opens the account register in each module | Lines in one, banks in the other | Wording and rows follow the module | F14 | **Verified** |
| P6-22 | Manager | Opens the registration screen | Reaches it — the deadlock refused this | Opens, headed "Register Bank" | F4 / D4 | **Verified** |
| P6-23 | Manager | Reads the registration screen | Proposal controls offered; configuration controls not | Register and revise cards present; no money-model, facility, limit or activation card | D4 | **Verified** |
| P6-24 | Manager | Tries the screen that opens an agent account | Refused | Refused with an explanation | D4 | **Verified** |
| P6-25 | Manager | Follows every section offered them | None refuses | No refusal | F12 | **Verified** |
| P6-26 | Secretary | Reads the rail | Counter in both modules, registration in neither | Counter offered in both; no Register entry | §6.2 | **Verified** |
| P6-27 | Secretary | Follows every section offered them | None refuses | No refusal | F12 | **Verified** |
| P6-28 | Secretary | Looks for the reconciliation sections | Not offered at all | Absent — they need `agency:reconcile` | F12 | **Verified** |
| P6-29 | All | Reads the section list at this width | Fits the viewport, hit-testable | No sideways spill; every chip hit-testable at 1440, 768 and 390 | §6 | **Verified** |
| P6-30 | All | Uses the counter at this width | Usable | Usable at all three widths | §6 | **Verified** |
| P6-31 | All | Uses the registration screen at this width | Every field reachable | All fields and the submit button on screen at all three widths | §6 / F14 | **Verified** |
| P6-32 | All | Reads the module reports at this width | Fits the viewport | No sideways spill at any width | §6 | **Verified** |
| P6-33 | All | Goes from registration to the account register | Reachable | Reachable in both modules | F14 | **Verified** |
| P6-34 | All | Follows a section link | The module is still named | Module heading and sections preserved | §6.1 | **Verified** |
| P6-35 | All | Visits `/agency` with no module | Behaves as it did before Phase 6 | Unscoped visit still works; no module nav rendered | §6.1 | **Verified** |
| P6-W1 | Manager | Registers a provider through the form | Row created, provisional and inactive, registrant recorded | Created through the form; `is_provisional`, not `is_active`, registrant is the Manager | D4 | **Verified** |
| P6-W2 | Manager | Revises the terms they proposed | Rate and reference change, no developer involved | Rate 300 → 30 bps and the reference updated, read back from the register on screen | Decision C | **Verified** |
| P6-W3 | Owner | Approves what the Manager registered | Provider leaves provisional; approver ≠ registrant | Confirmed; `registered_by <> terms_approved_by`; approver is the Owner | D4 | **Verified** |
| P6-W4 | Manager | Looks for the approval control | Not offered; the row stays provisional | No approval or activation card; row untouched | D4 | **Verified** |
| P6-W5 | Owner | Tries to approve their own registration | Refused on screen, SD001 preserved | Refused with the separation-of-duties sentence; the row stays provisional | §4 / SD001 | **Verified** |
| P6-W6 | Manager | Tries to revise a confirmed provider's terms | Not offered | Confirmed providers absent from the revision picker | Decision C | **Verified** |
| P6-W7 | Manager | Revises only the rate | The commission model and source are unchanged | Both left as they were; "Leave as it is" is the first option on each | Decision C | **Verified** |
| P6-W8 | Manager | Submits a rate the database refuses | Refusal names the field; nothing is lost or changed | The typed value survives; the stored rate is unchanged | F15 | **Verified** |
| P6-W9 | Manager | Revises terms after transactions have posted | Commission already earned is untouched | Every posted transaction still carries the rate it posted at | §5 | **Verified** |

### Viewport coverage

| Viewport | What ran there | Status |
| --- | --- | --- |
| Desktop 1440×900 | P6-01 … P6-35 and P6-W1 … P6-W9 | **Verified** |
| Tablet 768×1024 | P6-01 … P6-35 | **Verified** |
| Mobile 390×844 | P6-01 … P6-35, with the navigation drawer rather than the rail | **Verified** |

### Defect-reproduction requirement

| Finding | Reproduction against the defect | Status |
| --- | --- | --- |
| F4 — the provider activation deadlock | P6-W1 → P6-W3 are the sequence that was impossible before `20261204140000`: a Manager proposes, the Owner approves, neither is the other. Against the pre-D4 grants P6-22 and P6-W1 fail at the screen | **Verified** |
| The six unscoped report views | P6-16 and P6-17 read a module's commission and settlement reports and require the other module absent. Against the pre-`20261204150000` views both fail | **Verified** |
| `categoriesForScope` leaving five categories in neither module | P6-19 compares both modules against the live registry; the unit partition test asserts disjoint and total | **Verified** |
| The terms revision form submitting nothing | P6-W2 reads the revised rate back off the register. Against the uncontrolled provider picker the form never submits, so it fails. `tests/integration/form-select-restore.test.ts` is the static sweep, checked to fail on the commit before the fix | **Verified** |
| F14 — "Register an agent account" with no form | P6-05 and P6-31 open both Register screens and require the fields and the submit button | **Verified** |
| F12 — Mobile Money unreachable | P6-03 reaches the Mobile Money counter from the rail itself, not by URL | **Verified** |
| A 30px filter chip on a phone | P6-29 measures every chip's rendered height at 390×844, 768×1024 and 1440×900 against the 44px touch floor and the 32px pointer floor. Against `text-xs`/`py-1.5` it fails at the phone width and passes at the other two, which is the defect exactly | **Verified** |
| The section list prefetching every section | `performance.spec.ts › /agency/reports` measures requests in the browser. §6.1 turned the chip row into the module's navigation, so a default `<Link>` had the browser fetch around twenty report payloads on arrival: 56 requests against a 55 budget, growing by one with every provider registered. `RowLink` is the fix; the budget is the reproduction, and it was not raised | **Verified** |

---

## 1C. Phase 7 — mandatory acceptance scenarios

The thirty-two §11 scenarios are recorded one row at a time in
`PHASE-7-HANDOVER.md` §8, with the spec that proves each and the widths it was observed
at, because that document also carries the three provider lifecycles they are built from
and the defects they found. They are not copied here: two tables of the same thirty-two
rows drift, and the one beside its own evidence is the one that stays true.

What belongs here is the shape of the suite, which is the same as Phase 6's and under the
same four rules above:

| | Where | Viewports |
| --- | --- | --- |
| Registers, and a configured method taking a real loan repayment and a real savings deposit | `tests/e2e/specs/phase7-registries.write.spec.ts` | Desktop 1440×900 |
| Categories, providers, services, accounts and lines | `tests/e2e/specs/phase7-providers.write.spec.ts` | Desktop 1440×900 |
| Three complete partner lifecycles, configuration through posting to retirement | `tests/e2e/specs/phase7-counter.write.spec.ts` | Desktop 1440×900 |
| The registers, the cash position, the collection summary, the export centre, the trial balance, and twelve working screens measured for spill | `tests/e2e/specs/phase7-registries.spec.ts` | 1440×900, 768×1024, 390×844 |
| §11.29–§11.31 regression | Phase 5's and Phase 6's own suites, unchanged | As those suites run |

The write chains run once, on desktop, and `PHASE-7-HANDOVER.md` §8 says why: a
configuration chain executed three times would register three providers and post three
sets of journals, and the second and third would be judging a book the first wrote. What
is asked at every width is whether the screens those chains drive are usable at them.

---

## 2. Role-permission acceptance

Which roles may perform which class of act. Proven positively for the holder and negatively
for the non-holder — both halves, because a matrix proved only positively is a matrix that
has not been tested at all.

| Act class | Owner/Admin | Manager | Secretary | Client | Member | How it was proven | Status |
| --- | :-: | :-: | :-: | :-: | :-: | --- | --- |
| View operational records | ✔ | ✔ | ✔ | own only | own only | P2-13a opens eleven Manager screens; P2-15 opens all 120 the counter is offered; P2-12 confirms a borrower reads only their own | **Verified** |
| Create customer records | ✔ | ✔ | ✔ *(Phase 2)* | ✘ | ✘ | P2-01 and P2-03 create both through the form as the counter; P2-11 refuses an ordinary client every registration screen | **Verified** |
| Edit permitted customer information | ✔ | ✔ | ✔ | own account | own account | P2-02 corrects a client and reads the change back out of the database; the restricted fields are absent from the form, not merely disabled | **Verified** |
| Submit for approval | ✔ | ✔ | ✔ | ✘ | ✘ | P2-07 prepares a draft; `aPendingApplication` submits one through the button | **Verified** |
| Approve | ✔ | ✔ *(loans)* | ✘ | ✘ | ✘ | P2-13b finds the decision on the screen for a Manager; P2-08 finds none of it for the counter, on an application that genuinely awaits one | **Verified** |
| Reject | ✔ | ✔ | ✘ | ✘ | ✘ | P2-13b asserts *reject* and *return for correction* are offered; P2-08 asserts neither is | **Verified** |
| Verify | ✔ | ✔ *(not capital)* | ✘ | ✘ | ✘ | P2-14a refuses the counter the capital screens; the role holds no capability matching `%verify%` | **Verified** |
| Reverse | ✔ | ✔ *(agency only)* | ✘ | ✘ | ✘ | the role holds no capability matching `%reverse%`; P2-13c proves `loans:cancel` did not move to the Manager either | **Verified** |
| Deactivate / change status | ✔ | ✔ *(clients)* | ✘ | ✘ | ✘ | the counter holds neither `clients:status` nor `clients:archive`; the membership spec proves it can neither suspend nor terminate a membership | **Verified** |
| Configure the business | ✔ | ✘ | ✘ | ✘ | ✘ | the counter holds `settings:view` and not `settings:update`; P2-10 refuses the screens that write | **Verified** |
| Administer users and roles | ✔ | ✘ | ✘ | ✘ | ✘ | P2-09 refuses `/users`, `/users/new` and the role screens. No interface this role can reach writes `user_roles` or `role_permissions` | **Verified** |

### Decision D1 — the one capability this phase created

| Act | Owner/Admin | Manager | Secretary | How it was proven | Status |
| --- | :-: | :-: | :-: | --- | --- |
| Abandon a **draft** application (`loans:cancel_draft`) | ✔ | ✔ | ✔ | P2-07 abandons one as the counter and reads back `cancelled`/`withdrawn`; P2-13e finds the control for a Manager | **Verified** |
| Withdraw a **submitted** application (`loans:cancel`) | ✔ | ✘ | ✘ | P2-13c finds no such control for a Manager on an application that really is pending. Had the migration widened the existing capability instead of declaring a new one, this fails | **Verified** |

The separation that matters is in `cancel_loan()` and in the loan transition guard, not in
the grant list: the function accepts `loans:cancel_draft` **only while the loan is a draft**
and requires `loans:cancel` beyond that, and `20261203000300` taught the guard the same
rule, because the guard re-checks independently and a function corrected alone yields a
capability that appears to work and then fails at the trigger.

The authoritative per-capability matrix is `ROLE-PERMISSION-MATRIX.md`. The sweep behind the
`✘` columns is in `PHASE-2-HANDOVER.md` §8.4: the Secretary/Treasurer holds 60 of 135
capabilities and none matching `%approve%`, `%verify%`, `%reverse%`, `%assign_role%`,
`users:%`, `audit:%`, `capital:%`, `%disburse%`, `%write_off%` or `%reschedul%`. The only
hit is `settings:view`, which is read-only.

---

## 3. Financial control acceptance

Controls that must hold in every phase. A regression here fails the programme regardless of
feature completeness.

| # | Control | Expected outcome | Status |
| --- | --- | --- | --- |
| FC-01 | Maker ≠ checker on capital | The recorder cannot verify their own contribution | **Verified** (hotfix run) |
| FC-02 | Maker ≠ checker on agency transactions | Enforced at the data layer, not by hiding a button | **Verified** (existing suite) |
| FC-03 | Maker ≠ checker on agency provider approval | The registrant cannot approve — SQLSTATE SD001 | **Verified** (existing suite) |
| FC-04 | Maker ≠ checker on float trades | Recording moves no money; posting needs a second holder | **Verified** (existing suite) |
| FC-05 | Double-entry integrity | The general ledger and trial balance move correctly on verification | **Verified** (hotfix evidence) |
| FC-06 | RLS is the real boundary | A direct API caller bypassing the application is still refused | **Verified** (existing suite) |
| FC-07 | No privilege escalation | No role can widen its own grants | **Verified** (Phase 2 — P2-09; and no interface the counter can reach writes `user_roles` or `role_permissions`. The staff-creation action still inserts the role **as the administrator**, so the escalation guard applies rather than being bypassed by the service key) |
| FC-08 | Forced password change gate | Blocks every route including the portal | **Verified** (existing suite) |
| FC-09 | Customer data isolation | Identity clause returns exactly one row | **Verified** (Phase 2 — P2-12, and P2-11 proves the refusal does not leak the authorization model to a customer) |
| FC-10 | Pending transactions do not affect balances | Unverified records move nothing | **Verified** (existing suite) |

---

## 4. Business workflows — full programme

The workflows the business must be able to complete end to end before the system is
accepted. Phase-scoped, and mostly not yet exercised.

| # | Role | Workflow | Phase | Status |
| --- | --- | --- | --- | --- |
| W-01 | Owner | Open the books: record owner's equity capital | 5 | **Verified** (hotfix) |
| W-02 | Manager → Owner | Record borrowed capital with interest, and verify it | 5 | **Verified** (hotfix) |
| W-03 | Secretary | Record a cash capital contribution with an internal voucher | 5 | **Not started** — Decision A |
| W-04 | Secretary | Register a client, then find and edit them | 2 | **Verified** (Phase 2 — P2-01, P2-02) |
| W-05 | Secretary | Register a guarantor and attach them to a borrower | 2 | **Verified** (Phase 2 — P2-03) |
| W-06 | Secretary | Enrol a member, take the fee, open the savings account | 2 | **Verified** (Phase 2 — P2-04, P2-05, P2-06) |
| W-07 | Secretary | Prepare, resume, submit and cancel a loan application | 2, 4 | **Verified** for the Phase 2 half (P2-07: prepare, resume, abandon — decision D1). Approval and disbursement are Phase 4 |
| W-08 | Manager | Approve a submitted loan | 4 | **Not started** |
| W-09 | Owner | Disburse an approved loan | 4 | **Not started** |
| W-10 | Secretary | Record a repayment and give the customer a receipt | 2 | **Not started.** The counter holds `payments:create` and `receipts:view` and held both before this phase, so nothing in §3.2 required a change. The workflow itself has not been driven end to end as that role — recorded for Phase 4 |
| W-11 | Staff | Create an online account for a customer at registration | 3 | **Blocked** — F5 |
| W-12 | Staff | Create an online account later for a customer who declined | 3 | **Blocked** — F5 |
| W-13 | Customer | Sign in and see loans, schedule, history, receipts, statements, notifications | 3 | **Not started** |
| W-14 | Member | Sign in and see savings transactions, membership status, benefits, obligations | 3 | **Not started** |
| W-15 | Owner | Register a new, previously unknown banking provider *(Scenario E step 1)* | 6, 7 | **Blocked** — F4 / Q1 |
| W-16 | Manager → Owner | Propose provider terms and have them approved | 6 | **Blocked** — Q1 |
| W-17 | Owner | Revise a live provider's commission terms through the interface | 6, 7 | **Not started** — Decision C |
| W-18 | Secretary | Record an agent banking transaction | 6 | **Not started** |
| W-19 | Secretary | Record a Mobile Money transaction from the Mobile Money module | 6 | **Not started** — F12 |
| W-20 | Secretary | Take a utility or bill payment (Yaka, water, GOtv, DStv, school fees) | 7 | **Not started** — Decision D2 |
| W-21 | Owner | Open the membership programme from a single settings form | 8 | **Not started** |
| W-22 | Owner | Change a membership rule and be told what it means for existing members | 8 | **Not started** — no implementation today |
| W-23 | Member | Take a member loan against savings | 4, 8 | **Blocked** — F9 |
| W-24 | Secretary | Record a member savings deposit and a withdrawal request | 2, 4 | **Not started** |
| W-25 | Manager | Approve and post a savings withdrawal | 4 | **Not started** |
| W-26 | Secretary → Manager → Owner | Open, assess and pay a benefit claim | 4 | **Not started** |

---

## 5. Scenarios A–G — MISSING

> **⚠️ The acceptance scenarios the client defined as A–G are not stored in this repository.**
>
> The Phase 1 audit refers to them as the measure of Phase 10 and records only two fragments:
>
> - **Scenario A** stops at step 6 until capital can be recorded. *(Step 6 is therefore the
>   capital step; steps 1–5 and 7+ are unknown.)*
> - **Scenario E step 1** is *"Register a new, previously unknown banking provider"*.
>
> Phase 10 cannot be scoped, and the system cannot be declared accepted, until the client
> re-supplies these definitions. This is tracked as open question **Q4** in
> `DECISION-LOG.md`.

| Scenario | Definition | Status |
| --- | --- | --- |
| A | Unknown beyond "step 6 records capital" | **Blocked — definition missing** |
| B | Unknown | **Blocked — definition missing** |
| C | Unknown | **Blocked — definition missing** |
| D | Unknown | **Blocked — definition missing** |
| E | Step 1: register a new, previously unknown banking provider. Remainder unknown | **Blocked — definition missing** |
| F | Unknown | **Blocked — definition missing** |
| G | Unknown | **Blocked — definition missing** |

---

## 6. Evidence

Screenshots and run artefacts are committed under
`docs/polytos-restructuring/evidence/`.

| Set | Contents |
| --- | --- |
| Phase 1 audit | Capital rejection, blank-form failure, provider rejection, Owner self-approval refusal, draft application dead end |
| Hotfix | Owner's contribution recorded by a Manager, borrowed capital with and without interest, register awaiting an independent verifier, general ledger and trial balance before and after verification, field-level refusal keeping every answer, verified entry offering no second posting |
| Phase 2 | 48 screenshots across desktop, tablet and mobile, plus four run logs — listed below |

### Phase 2, screenshot by screenshot

| File stem | What it shows | Viewports |
| --- | --- | --- |
| `p2-07-business-precondition-not-a-refusal` | A business precondition stated as business state, not as an authorization failure | desktop |
| `p2-07-draft-abandoned` | The same draft abandoned, recorded as withdrawn rather than rejected | desktop |
| `p2-07-draft-prepared` | A draft application the counter started from the form | desktop |
| `p2-08-no-approval-controls` | A pending application with no decision offered | desktop, tablet, mobile |
| `p2-09-user-administration-refused` | User administration refused, with the reason | desktop, tablet, mobile |
| `p2-10-audit-refused-with-reason` | The audit trail refused, naming the capability and who holds it | desktop, tablet, mobile |
| `p2-10-settings-readable-not-writable` | Settings readable from the counter — the registration fee is quoted from it — and not writable | desktop, tablet, mobile |
| `p2-11-customer-refused-staff-screens` | A borrower returned to their own account, not to the explanation page | desktop, tablet, mobile |
| `p2-11b-customer-portal` | The portal a borrower gets instead, working | desktop, tablet, mobile |
| `p2-12-customer-cannot-read-another-record` | A borrower reading another borrower’s record | desktop, tablet, mobile |
| `p2-13a-manager-unaffected` | The Manager’s own screens, untouched | desktop, tablet, mobile |
| `p2-13b-manager-still-decides` | The Manager still offered the loan decision | desktop, tablet, mobile |
| `p2-13d-owner-administration-intact` | Owner administration and the staff directory, intact | desktop, tablet, mobile |
| `p2-13f-staff-form-keeps-its-answers` | A refused staff account with every other answer still on the screen | desktop, tablet, mobile |
| `p2-14b-capital-registration-opens` | Capital registration still opening after this phase | desktop, tablet, mobile |
| `p2-14b-capital-validation-keeps-answers` | The hotfix’s field marking still marking, and still keeping the figures | desktop, tablet, mobile |
| `p2-15-navigation-reflects-capability` | The rail as the counter sees it, every entry of which opens | desktop, tablet, mobile |
| `p2-f6-client-registration-opens` | The registration screen the counter was bounced from, open | desktop, tablet, mobile |

Each file is `<stem>--<viewport>.png`, full page.

| Log | What it is |
| --- | --- |
| `evidence/phase-2/browser-suite.log` | the whole browser suite, every test named, with its result |
| `evidence/phase-2/database-suite.log` | the whole database suite, all eighteen vitest projects |
| `evidence/phase-2/migration-fresh-database.log` | 241 migrations replayed into an empty database, then the grants and function properties read back |
| `evidence/phase-2/migration-upgrade-path.log` | 236 migrations, a Secretary account seeded, the five Phase 2 migrations applied, and the account’s row hash compared before and after |

Committing these is acceptable **only** because every name, phone number and figure in the
harness is invented. No real customer appears in any of them. The harness’s own
`+25677210xxxx` range is reserved for exactly this.

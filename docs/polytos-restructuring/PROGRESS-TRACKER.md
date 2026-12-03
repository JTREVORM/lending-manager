# POLYTOS — Progress Tracker

Status of every phase, task, defect, migration and outstanding requirement.

**Last updated** 3 December 2026 · **Branch** `ccr-0c30cbdc-1gvsu9` · **Commit at last update** see `SESSION-HANDOVER.md`

## Status vocabulary

| Status | Meaning |
| --- | --- |
| **Not started** | No work done. |
| **In progress** | Work begun, not finished. |
| **Blocked** | Cannot proceed; the blocker is named. |
| **Implemented, not verified** | Code written; no passing test or browser evidence yet. |
| **Verified** | Implemented and proven by test or browser evidence. |
| **Approved** | Verified **and** accepted by the client. |

A phase is never recorded as Verified on the strength of a unit test alone. Phase 1 exists
because 2,584 passing tests coexisted with a system nobody could use.

---

## 1. Phases

| Phase | Status | Note |
| --- | --- | --- |
| 1 — Operational audit | **Approved** | 18 findings, F1–F18. Client acknowledged 3 Dec 2026. |
| Hotfix — Capital and form validation | **Approved** | Commit `efb9a8c`. 539 passed / 24 skipped / 0 failed. Client accepted 3 Dec 2026. |
| 2 — User roles, permissions and registration | **In progress** | Authorized 3 Dec 2026. See §3. |
| 3 — Client and member login accounts | **Not started** | Blocked on Phase 2 approval. |
| 4 — Loan applications and member lending | **Not started** | — |
| 5 — Capital and opening financial setup | **In progress** | F1/F2/F7/F18 delivered by hotfix. Decision A outstanding. |
| 6 — Agency restructuring | **Not started** | Blocked on open question Q1 (Decision D4). |
| 7 — Dynamic providers and services | **Not started** | — |
| 8 — Simplified membership settings | **Blocked** | Design must be approved by the client before implementation. |
| 9 — Professional usability and navigation | **Not started** | — |
| 10 — Real-world operational acceptance testing | **Blocked** | Scenario A–G definitions missing from the repository (Q4). |

---

## 2. Findings from the Phase 1 audit

| # | Finding | Severity | Phase | Status |
| --- | --- | --- | --- | --- |
| F1 | Owner's equity capital can never be recorded — `null !== undefined` | Blocker | 5 | **Verified** (hotfix) |
| F2 | Borrowed capital with an interest rate can never be recorded — `z.number()` vs form string | Blocker | 5 | **Verified** (hotfix) |
| F3 | A provider/bank with a commission rate can never be registered | Blocker | 6, 7 | **Verified** (hotfix) |
| F4 | One Owner cannot activate any provider — approval deadlock | Blocker | 6 | **Blocked** — needs Q1 |
| F5 | No interface exists to create or link a customer login | Blocker | 3 | **Not started** |
| F6 | Secretary/Treasurer cannot register clients, guarantors or members | Critical | 2 | **In progress** |
| F7 | Capital form never shows field errors and wipes valid input | Critical | 5 | **Verified** (hotfix) |
| F8 | Draft application screen has no way to submit, continue or cancel | Critical | 4 | **Not started** |
| F9 | Membership ships as an unapproved draft — lending/savings/benefits closed | Critical | 4, 8 | **Not started** |
| F10 | Customer portal covers a fraction of the required information | High | 3 | **Not started** |
| F11 | Agency navigation: 3 top-level groups, 12 items where 3 are wanted | High | 6 | **Not started** |
| F12 | Mobile Money has no "Record Transaction" or "Register Line" entry | High | 6 | **Not started** |
| F13 | Cash contributions require a bank reference that does not exist | Medium | 5 | **Not started** — Decision A approved |
| F14 | "Register an agent account" navigates to a screen with no form | Medium | 6 | **Not started** |
| F15 | Generic "check the highlighted fields" message used in 43 places | Medium | 9 | **In progress** — banners corrected in 11 action modules by the hotfix; field marking is Decision B |
| F16 | Provider category is a fixed CHECK constraint | Medium | 7 | **Not started** |
| F17 | Payment methods hardcode MTN and Airtel | Medium | 7 | **Not started** |
| F18 | Capital screen contradicts itself about who verifies | Low | 5, 9 | **Verified** (hotfix) |

---

## 3. Phase 2 task breakdown

| § | Task | Status |
| --- | --- | --- |
| — | Continuity documentation created and pushed | **In progress** |
| 2.1 | Role-permission matrix established and documented, with view/create/edit/submit/approve/reject/verify/reverse/deactivate per role | **Not started** |
| 2.2 | Secretary/Treasurer permissions corrected (19 required operations) | **Not started** |
| 2.3 | All eight authorization layers audited per corrected permission | **Not started** |
| 2.4 | Silent redirects replaced with an explanatory refusal | **Not started** |
| 2.5 | Client registration workflow proven in a real browser | **Not started** |
| 2.6 | Guarantor registration workflow proven in a real browser | **Not started** |
| 2.7 | Membership enrolment proven, active **and** inactive configuration | **Not started** |
| 2.8 | Manager and Owner regression checks | **Not started** |
| 2.9 | Forward-only migration; fresh DB **and** upgrade from 236 migrations | **Not started** |
| — | 15 mandatory browser acceptance scenarios, 3 viewports, screenshots | **Not started** |
| — | Independent review, 4 CI gates, skipped-test investigation | **Not started** |
| — | Handover report | **Not started** |

### Phase 2 required Secretary capabilities — gap analysis

From the Phase 1 audit §7. `Y` = already held before Phase 2.

| Required operation (§2.2) | Capability | Held before Phase 2 | Action |
| --- | --- | :-: | --- |
| 1. Register ordinary clients | `clients:create` | · | **Grant** |
| 2. View registered clients | `clients:view` | Y | — |
| 3. Edit permitted customer information | `clients:update` | Y | — |
| 4. Register guarantors | `guarantors:create` | · | **Grant** |
| 5. Associate guarantors with borrowers | `guarantors:link` | · | **Grant** |
| 6. Enrol members | `membership:create` | · | **Grant** |
| 7. View membership records | `membership:view` | Y | — |
| 8. Record membership registration fees | *(to establish in 2.1)* | ? | **Verify** |
| 9. Record authorized savings deposits | `savings:deposit` | Y | — |
| 10. Prepare loan applications | `loans:create`, `loans:update_draft` | Y | — |
| 11. Resume and edit draft applications | `loans:update_draft` | Y | — |
| 12. Submit completed applications | `loans:submit` | Y | — |
| 13. Cancel draft applications | `loans:cancel_draft` | · | **Grant** (new capability, Decision D1) |
| 14. Record authorized repayments | `payments:create` | Y | — |
| 15. Generate customer receipts | `receipts:view` | Y | **Verify** generation path |
| 16. View relevant operational records | `reports:view_operational` | Y | — |
| 17. Record authorized Mobile Money transactions | `agency:write` | Y | — |
| 18. Record authorized agency banking transactions | `agency:write` | Y | — |
| 19. Access appropriate operational reports | `agency:reports`, `reports:view_operational` | Y | — |
| — | Update permitted guarantor details | `guarantors:update` | · | **Grant** |
| — | Prepare member loans | `member_loans:create` | · | **Grant** — *see note* |

> **Note on `member_loans:create`.** The audit lists it among the capabilities the
> specification requires. The client's Phase 2 §2.2 list does **not** name member-loan
> preparation, and §2.2 says *"where a capability belongs to a later implementation phase,
> document its required permissions and dependencies rather than prematurely implementing
> the entire module."* Member lending is Phase 4 and is closed anyway until Phase 8 activates
> the membership policy. **Resolution to be recorded in the Phase 2 handover.**

### Capabilities deliberately withheld from the Secretary

Must remain withheld after Phase 2, and must be proven withheld by negative browser tests:
`loans:approve`, `loans:disburse`, `loans:cancel`, `payments:reverse`, `savings:reverse`,
`savings:approve_withdrawal`, `savings:post_withdrawal`, `clients:blacklist`,
`clients:archive`, `clients:status`, `clients:link_auth`, `clients:view_nin`,
`clients:remarks_create`, `agency:verify`, `agency:reverse`, `agency:settlements`,
`agency:reconcile`, `capital:*`, `users:*`, `audit:view`, `settings:update`,
`membership:manage_policies`, `membership:manage_status`, `membership_policy:manage`,
`guarantors:release`, `beneficiaries:verify`, `benefits:approve`, `benefits:assess`,
`benefits:pay`, `transfers:approve`, `expenses:approve`, `reconciliation:approve`,
`receipts:confirm`.

---

## 4. Migrations

**Current count: 236.** All forward-only. No historical migration has been edited.

| Migration | Purpose | Phase | Status |
| --- | --- | --- | --- |
| *(none yet)* | Secretary registration capabilities + `loans:cancel_draft` | 2 | **Not started** |
| *(none yet)* | Cash capital voucher evidence (Decision A) | 5 | **Not started** |
| *(none yet)* | Manager `agency:providers` grant (Decision D4) | 6 | **Blocked** on Q1 |
| *(none yet)* | Settings-shaped read path over versioned policy tables | 8 | **Not started** |

Every new migration must be tested against **both** a database built from zero and a
database upgraded from the 236-migration state, and must leave existing staff accounts in
place with their corrected permissions.

---

## 5. Decision B checklist — the 15 outstanding field-marking actions

**Approved 3 December 2026. 0 of 15 complete.** Each must gain: field-level validation
messages, value retention after a failed submission, clear resolution instructions, and a
browser regression test. **This checklist must be carried forward in every handover until it
is empty.**

| # | Component | Action | Owning phase | Status |
| --- | --- | --- | --- | --- |
| 1 | `components/finance/bank-deposit-register.tsx` | `recordBankDepositAction` | 5 | **Not started** |
| 2 | `components/finance/bank-deposit-register.tsx` | `verifyBankDepositAction` | 5 | **Not started** |
| 3 | `components/finance/bank-deposit-register.tsx` | `reverseBankClearanceAction` | 5 | **Not started** |
| 4 | `components/finance/bank-deposit-register.tsx` | `confirmCashReturnAction` | 5 | **Not started** |
| 5 | `components/finance/bank-deposit-register.tsx` | `openDepositInvestigationAction` | 5 | **Not started** |
| 6 | `components/finance/receipt-confirmation.tsx` | `confirmCashReceiptsAction` | 5 | **Not started** |
| 7 | `components/agency/staffing-forms.tsx` | `assignAgencyAccountStaffAction` | 6 | **Not started** |
| 8 | `components/agency/staffing-forms.tsx` | `revokeAgencyAccountStaffAction` | 6 | **Not started** |
| 9 | `components/agency/float-model-form.tsx` | `setAgencyProviderFloatModelAction` | 6 | **Not started** |
| 10 | `components/settings/product-controls.tsx` | `setDefaultLoanProductAction` | 9 | **Not started** |
| 11 | `components/settings/product-controls.tsx` | `setLoanProductStatusAction` | 9 | **Not started** |
| 12 | `components/notifications/notification-list.tsx` | `markNotificationsReadAction` | 9 | **Not started** |
| 13 | `components/notifications/notification-list.tsx` | second action on the same list | 9 | **Not started** |
| 14 | `components/clients/document-panel.tsx` | `replaceClientDocumentAction` | 3 | **Not started** |
| 15 | `components/membership/membership-card-panel.tsx` | `issueMembershipCardAction` | 8 | **Not started** |

The shared tools these corrections use already exist and were built by the hotfix:
`useFormValues` in `components/ui/form-values.ts`, the `error` prop on `Field`/`SelectField`,
and `describeFieldErrors()` in `lib/validation/validate.ts`.

---

## 6. Known defects not yet scheduled

| Defect | Where | Note |
| --- | --- | --- |
| Receipt document is not retrievable | Portal | Receipt numbers appear in payment history; no document. Phase 3.2. |
| Notifications absent from the portal | Portal | Phase 3.2. |
| Membership information absent from the portal | Portal | Phase 3.2. |
| Savings transaction list absent from the portal | Portal | Summary panel only. Phase 3.2. |
| Nine seeded providers are all provisional and inactive | Agency | Not a defect by itself; means the module is unusable out of the box. Phase 7. |

---

## 7. Outstanding requirements that cannot be met from the repository

| # | Requirement | Why it is blocked |
| --- | --- | --- |
| Q3 | The original restructuring specification, verbatim | Supplied in conversation; never committed. Phases 3–10 of `MASTER-ROADMAP.md` are reconstructed from the Phase 1 audit's citations. |
| Q4 | Acceptance Scenarios A–G | Referenced by the audit, enumerated nowhere. Phase 10 cannot be scoped without them. |
| Q2 | Whether capital or agency transactions exist in production | Production was never contacted, by instruction. Changes the Decision A migration and back-fill plan. |
| Q1 | Confirmation of Decision D4 | Phase 6 cannot produce a live provider without it. |
| Q5 | Phase 8 policy architecture design approval | Must be brought to the client before implementation. |

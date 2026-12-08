# POLYTOS — Progress Tracker

Status of every phase, task, defect, migration and outstanding requirement.

**Last updated** 8 December 2026 by the release coordinator · **Branch**
`claude/pensive-heisenberg-rqm0mc` · **Commit at last update** `db35a70`

> **Superseding note, 8 December 2026.** The paragraph below belongs to the *preliminary*
> integration and is kept as history. Since it was written: the **final** integration was
> performed, Phase 7 was merged and is now **formally certified**
> (`PHASE-7-CERTIFICATION.md`), all four gates are green on the release candidate in runs
> `47996216171` (`7db8b2d`) and `48003368219` (`db35a70`), and Claude 3 independently certified
> the software with a **GO**. The migration count is **258**, with **22 pending** against the
> believed production baseline of 236 — all three re-measured from the release tree on
> 8 December. The verdict is **SOFTWARE GO · DEPLOYMENT NO-GO**, and the three things holding
> the deployment are the client's: a recovery point, a read of production, and condition 11.
> For the current state read **`RELEASE-COORDINATOR-HANDOVER.md`** first.

**Phase 8 is accepted. The preliminary integration is accepted.** The client verified CI run
**47677944259** on `4bc1570` independently on 7 December 2026 and all four gates passed. It is
*preliminary*, and the acceptance order says so in terms: **this is not final Phase 7
integration or production acceptance.** Phase 7 is still being completed by Claude 2 on
`polytos-finance-agency` and merges separately after certification.

**Client delivery is promised for the morning of Wednesday 9 December 2026.**

**A second authorization is in hand and its trigger has not fired.** The client's *Final
Integration and Release Certification* order of 7 December 2026 sets out fifteen steps, from
merging Track B to the final GO/NO-GO, and conditions all fifteen on the client first
confirming that **Phase 7 is fully certified** and authorizing its integration. That
confirmation has not been given, and as a matter of fact Phase 7 is not yet certified: Track B's
latest run is red on one gate. Nothing in those fifteen steps has been started.
`FINAL-INTEGRATION-RUNBOOK.md` is the prepared procedure, so that execution begins on
confirmation rather than after a day of planning.

**The integration head is certified.** `ed8b21d` carries four green gates of its own — CI run
**47821038349**. `1a3ba05` before it is green too (run 47812616081).

**Phase 10 has been executed in preliminary form, and it is not certified.** The accelerated
acceptance order of 7 December 2026 authorized Scenarios A–G against the certified preliminary
build. They are now an executable suite — `tests/e2e/specs/phase10-lifecycle.write.spec.ts`,
**69 tests**, built from nothing on a freshly migrated database holding only the bootstrap
Owner — and the suite stands at **68 passed, 1 skipped, 0 failed**. That is a *preliminary*
result by the order's own terms: every scenario must be rerun against the final integrated
release, and §11 of the order forbids declaring final production readiness. The release
readiness checklist is **NO-GO** — `RELEASE-READINESS-CHECKLIST.md`.

**The consolidated head is certified.** `ef46797` carries the preliminary integration plus the Phase 9 corrections, and CI run **47760349538** returned **all four gates green** on it — checks/unit/integration/build 3m34s, security release rehearsal 3m54s, database 6m37s, browser E2E 38m55s. That is the figure to quote for the integration branch as it stands. It does not make Phase 9 complete, and §14 of the acceptance order says not to declare it so without approval.

**The blocker is cleared.** §1 of the acceptance order approved the harness-only correction on
`polytos-customer-lending`; it is committed at **`17493c2`** and certified by CI run
**47752384228** with **all four gates green** — the browser gate in 31 minutes, against 5.6
hours of failures at `23e084d`. It touches two files, both byte-identical on
`polytos-integration` already, so it was reconciled by verifying equivalence rather than by
duplicating the patch, and both histories stand as written.

**Phase 9 is authorized and under way, and is not complete.** Three corrections made, three
findings held. `PHASE-9-AUDIT.md` is the record.

The integration's own documents are `INTEGRATION-HANDOVER.md` (start here),
`INTEGRATION-CONFLICT-MATRIX.md`, `COMBINED-MIGRATION-PLAN.md`,
`FINAL-OPERATIONAL-TEST-PLAN.md` (whose §9 is now the executable Phase 10 scenarios),
`CLIENT-DOCUMENTATION-PLAN.md`, `PHASE-9-AUDIT.md`, and the six first-draft user manuals in
`manuals/`. The five earlier preparation documents are named at the top of
`SESSION-HANDOVER.md`.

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
| 2 — User roles, permissions and registration | **Approved** | Authorized 3 Dec 2026, accepted 3 Dec 2026. All 15 acceptance scenarios verified in a browser at three viewports; 5 forward-only migrations; both migration paths proven. See `PHASE-2-HANDOVER.md`. |
| 3 — Client and member login accounts | **Approved** | Authorized 3 Dec 2026. Completed in Track A on `polytos-customer-lending`. Nine portal sections, the member sections, the nine-entry navigation, thirteen provisioning checks and all **24** acceptance scenarios verified in a browser at the viewports each requires. Four product defects found and corrected. No new migration was needed. All four CI gates green on `db3b5e7` (run 47412966329). **Accepted by the client 5 December 2026.** See `PHASE-3-HANDOVER.md` §11–§15 and `CUSTOMER-LENDING-HANDOVER.md`. |
| 4 — Loan applications and member lending | **Approved** | Track A. Authorized by the client 5 Dec 2026 with Phase 3's acceptance; completed the same day on `polytos-customer-lending`. All **28** acceptance scenarios exercised in a browser; the draft application page rebuilt as the working screen with all seven §5 actions; every one of the sixteen approval-failure codes given a remedy and a route; the fourteen §7 facts displayed, two of which were on no screen before; 60 answers across seven forms preserved on refusal; one forward-only migration (`20261204010000`); seven further defects found and corrected. Full regression **1,269 passed / 53 skipped / 0 failed**; all four CI gates green on the head `83a3b4f` (run 47531317545). **PASS** — see `PHASE-4-HANDOVER.md` §13. **Accepted by the client 5 December 2026**, conditional on the CI certification, which passed. Three limitations preserved rather than closed: supporting-document upload is not verified through a browser against real object storage and must be before final production acceptance; the bare `npm test` database guard defect stands; member lending works under a valid configuration, and fresh-install readiness was Phase 8's. |
| 5 — Capital and opening financial setup | **Verified** | **Track B**, `polytos-finance-agency`. Independently verified **PASS** on commit `6039b97`, CI run 47511207385. F1/F2/F7/F18 came from the hotfix; Decision A (cash capital vouchers, F13) was Track B's to deliver and its handover reports it. Not merged into the integration branch. |
| 6 — Agency restructuring | **Accepted** | **Track B**, `polytos-finance-agency`. **Accepted by the client 7 December 2026**, in the Final Integration and Release Certification order, which instructs that its navigation approval no longer be treated as outstanding. Implementation certified on `a3c4260` and `8b6323b`; inspected read-only by Track A for integration preparation. Q1 (Decision D4) is closed. Its code arrives on the integration branch with Phase 7's merge, not separately. |
| 7 — Dynamic providers and services | **In progress (Track B); close** | `polytos-finance-agency` at **`3907cd1`**. CI run **47817023239**: checks ✅, security release rehearsal ✅, **database ✅ (was red — the eleven unreviewed baseline entries are resolved)**, browser E2E ❌ with **3 failed of 1,427 — 1,424 passed, 54 skipped**. All three failures are the same line of evidence-capture code, after the assertions they follow had passed. `PHASE-7-INDEPENDENT-REVIEW.md` §12. **Not certified**, and its integration is not yet authorized. |
| 8 — Simplified membership settings | **Accepted** | Track A. Authorized by the client 5 Dec 2026 with Phase 4's acceptance; completed 6 Dec 2026 on `polytos-customer-lending`. One Membership Settings screen in five sections; the seven policy-workflow concepts §2 of the order names are gone from the interface; the five required decisions asked as business questions with no pre-selected answer; the monthly repayment convention answered as a business decision with worked examples; two migrations (`20261204020000`, `20261204030000`); all **30** acceptance scenarios accounted for in a browser; **ten** defects found and corrected, one of which — a settings save closing the programme to every existing member — was not in the brief and would have shipped. **PASS** with seven stated limitations — see `PHASE-8-HANDOVER.md` §16, §18. **Accepted by the client 6 December 2026** on the four green gates of run 47623610062. Four of the seven limitations are since closed and one is reviewed — §16.8 of that handover. |
| — Integration preparation | **Done; integration not authorized** | Track A, 6 Dec 2026. The two outstanding verification gaps closed through a browser (document upload against a real object store, 22 tests; a genuine opening-business scenario, 19 tests); three harness defects corrected; the membership-acceptance limitation measured and put to the client as five options; the integration measured on a disposable local trial merge that was never pushed — 10 conflicts with known resolutions, 250 migrations, 2,981 unit and integration tests and all 19 database projects passing. Five deliverables under `docs/polytos-restructuring/`. **Nothing about the integrated application is verified**, and `FINAL-OPERATIONAL-TEST-PLAN.md` keeps it that way. |
| 9 — Professional usability and navigation | **In progress; not complete** | Authorized 7 Dec 2026. F9-01 and F9-04 corrected and re-verified; **F9-05 re-verified as already corrected**; F9-02 and F9-03 **deliberately deferred** to the final Phase 7 integration because both sit on the provider-category interface, which the order excludes. `PHASE-9-AUDIT.md` §§4, 7.5–7.7, 8. Not declared complete — §11 of the accelerated order withholds that. |
| 10 — Real-world operational acceptance testing | **In progress — preliminary execution passed; not certified** | Q4 is closed: §1 of the accelerated order of 7 Dec 2026 supplied the scope and named `FINAL-OPERATIONAL-TEST-PLAN.md` as the requirement source. Scenarios A–G implemented as **69 executable browser tests** on an empty installation — **68 passed, 1 skipped, 0 failed**. Ten corrections were needed to reach that, **seven of them corrections to the tests**, where the application had refused correctly. 25 further Phase 7-dependent scenarios are specified and fixtured but not runnable. `ACCEPTANCE-TEST-MATRIX.md` §§5, 7; `FINAL-OPERATIONAL-TEST-PLAN.md` §10. |

---

## 2. Findings from the Phase 1 audit

| # | Finding | Severity | Phase | Status |
| --- | --- | --- | --- | --- |
| F1 | Owner's equity capital can never be recorded — `null !== undefined` | Blocker | 5 | **Verified** (hotfix) |
| F2 | Borrowed capital with an interest rate can never be recorded — `z.number()` vs form string | Blocker | 5 | **Verified** (hotfix) |
| F3 | A provider/bank with a commission rate can never be registered | Blocker | 6, 7 | **Verified** (hotfix) |
| F4 | One Owner cannot activate any provider — approval deadlock | Blocker | 6 | **Blocked** — needs Q1 |
| F5 | No interface exists to create or link a customer login | Blocker | 3 | **Verified** (Phase 3). Two narrow capabilities, four database functions, the optional block on registration and enrolment, and the Online Account panel on a customer's record |
| F6 | Secretary/Treasurer cannot register clients, guarantors or members | Critical | 2 | **Verified** (Phase 2) |
| F7 | Capital form never shows field errors and wipes valid input | Critical | 5 | **Verified** (hotfix) |
| F8 | Draft application screen has no way to submit, continue or cancel | Critical | 4 | **Verified** (Phase 4). Reproduced in a browser first — the screen offered two of the seven actions §5 names — then corrected: the application page carries continue, edit, guarantors, documents, review, submit and cancel-draft, and the submission sits beside the statement of whether the application is ready. `PHASE-4-HANDOVER.md` §2.1, §3.1 |
| F9 | Membership ships as an unapproved draft — lending/savings/benefits closed | Critical | 4, 8 | **Verified** (Phase 4 and Phase 8). Phase 4 proved the member-lending workflow end to end against a valid configuration (P4-21, P4-23a–d) and proved the refusals explain themselves (P4-22). Phase 8 closed the other half: a fresh installation is configured from one Membership Settings screen, the first Save adopts the shipped terms rather than minting a third draft, and saving opens enrolment and savings in that one act. Every item of `PHASE-4-HANDOVER.md` §6.2 is answered in `PHASE-8-HANDOVER.md` §7. Decisions D9 and D11 |
| F10 | Customer portal covers a fraction of the required information | High | 3 | **Verified** (Phase 3, Track A). Nine navigable sections covering §4.1 and §4.2 of the Track A work order in full, every figure read from the authoritative records. See `PHASE-3-HANDOVER.md` §12 |
| F11 | Agency navigation: 3 top-level groups, 12 items where 3 are wanted | High | 6 | **Not started** |
| F12 | Mobile Money has no "Record Transaction" or "Register Line" entry | High | 6 | **Not started** |
| F13 | Cash contributions require a bank reference that does not exist | Medium | 5 | **Not started** — Decision A approved |
| F14 | "Register an agent account" navigates to a screen with no form | Medium | 6 | **Not started** |
| F15 | Generic "check the highlighted fields" message used in 43 places | Medium | 9 | **In progress** — banners corrected in 11 action modules by the hotfix; field marking is Decision B |
| F16 | Provider category is a fixed CHECK constraint | Medium | 7 | **Not started** |
| F17 | Payment methods hardcode MTN and Airtel | Medium | 7 | **Not started.** Measured for integration: 7 database CHECK constraints and 23 TypeScript modules, two of the affected tables being Track A's. Plan it against the combined schema |
| F18 | Capital screen contradicts itself about who verifies | Low | 5, 9 | **Verified** (hotfix) |

---

## 3. Phase 2 task breakdown

| § | Task | Status | Evidence |
| --- | --- | --- | --- |
| — | Continuity documentation created and pushed | **Verified** | commit `579d5b2`, and this file |
| 2.1 | Role-permission matrix established and documented, with view/create/edit/submit/approve/reject/verify/reverse/deactivate per role | **Verified** | `ROLE-PERMISSION-MATRIX.md` (482 lines); `tests/db/permissions.test.ts` asserts the TypeScript and SQL matrices identical |
| 2.2 | Secretary/Treasurer permissions corrected (19 required operations) | **Verified** | `20261203000100`; 6 grants; `member_loans:create` documented and deferred to Phase 8 per §2.2 |
| 2.3 | All eight authorization layers audited per corrected permission | **Verified** | `PHASE-2-AUTHORIZATION-LAYER-AUDIT.md`; layers 7 and 8 proven by the browser run |
| 2.4 | Silent redirects replaced with an explanatory refusal | **Verified** | `lib/auth/guard.ts` `refusalPathFor()`; `tests/integration/refusal-destination.test.ts`; P2-10 in the browser |
| 2.5 | Client registration workflow proven in a real browser | **Verified** | P2-01, P2-02 — the form, not SQL |
| 2.6 | Guarantor registration workflow proven in a real browser | **Verified** | P2-03, and the attachment to a borrower |
| 2.7 | Membership enrolment proven, active **and** inactive configuration | **Verified** | P2-04/05/06 for the active case; the inactive case as a business explanation in the browser, and in `tests/db/membership-enrolment.test.ts` where it can be rolled back |
| 2.8 | Manager and Owner regression checks | **Verified** | P2-13a–e, P2-14a, P2-14b |
| 2.9 | Forward-only migration; fresh DB **and** upgrade from 236 migrations | **Verified** | `evidence/phase-2/migration-fresh-database.log`, `evidence/phase-2/migration-upgrade-path.log` |
| — | 15 mandatory browser acceptance scenarios, 3 viewports, screenshots | **Verified** | `ACCEPTANCE-TEST-MATRIX.md` §1; `evidence/phase-2/*.png` |
| — | Independent review, 4 CI gates, skipped-test investigation | **Verified** | `PHASE-2-HANDOVER.md` §8 |
| — | Handover report | **Verified** | `PHASE-2-HANDOVER.md` |

### Three defects found *during* Phase 2, by a browser

None of these was in the Phase 1 audit, and none of the 2,890 non-browser tests could see
any of them. All three are corrected.

| Defect | Where | Pre-existing? | Correction |
| --- | --- | --- | --- |
| The client, guarantor and identity forms discarded every answer when a submission was refused | three components, `defaultValue` on 22 controls | Yes — the same defect class as F7, which the hotfix fixed on the capital screen | `useFormValues`; 24 of the 27 affected forms remain, by Decision B |
| The enrolment screen said *"There is nobody to witness this"*, which was untrue | `lib/data/savings.ts` relied on an invariant Phase 2 falsified | No — **created by Phase 2’s own grant** | `20261203000400`, a purpose-built `witness_candidates()` RPC |
| Opening a membership record as a Secretary rendered the error boundary | `medical_benefit_consumed()` demanded a decision capability for a read | Yes — since `20261022000100`; Phase 2 is simply the first thing to open that screen as that role | `20261203000500` |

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
| 8. Record membership registration fees | `membership:create` | · | **Resolved by the §2.1 matrix.** `record_membership_fee()` reads `membership:create`, the same capability as the enrolment it belongs to — so the grant in §1 of the migration covers it and no separate fee capability exists or was invented. Verified by P2-05 |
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
> specification requires. The client’s Phase 2 §2.2 list does **not** name member-loan
> preparation, and §2.2 says *"where a capability belongs to a later implementation phase,
> document its required permissions and dependencies rather than prematurely implementing
> the entire module."* **Resolved: not granted in Phase 2.** Member lending is Phase 4’s
> module and is closed on any database until Phase 8 activates a membership policy, so
> granting it now would hand the counter a capability with nothing behind it and no way to
> test that it is correctly bounded. Its dependencies are recorded in
> `ROLE-PERMISSION-MATRIX.md`: an approved policy version in force, an enrolled member with
> a verified acceptance, a savings balance meeting the multiple, and the approval remaining
> with the Manager. *(Correction, Phase 4: that approval is `loans:approve`. There is no
> `member_loans:approve` capability and never was — `20261021000100` decided against one, so
> that approval rests on `loans:approve`, which the counter does not hold. Decision D10.)* The counter does hold `member_loans:view_eligibility`, so it
> can already answer *"could this member borrow?"* at the counter.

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

**Current count: 246.** All forward-only. No historical migration has been edited.

| Migration | Purpose | Phase | Status |
| --- | --- | --- | --- |
| `20261203000100_secretary_registration_capabilities.sql` | The six grants; declares `loans:cancel_draft`; teaches `cancel_loan()` the draft/decision distinction | 2 | **Verified** |
| `20261203000200_enrolment_completes_without_status_management.sql` | `complete_membership_enrolment()` stops demanding `membership:manage_status` | 2 | **Verified** |
| `20261203000300_draft_abandonment_in_the_loan_guard.sql` | The loan transition guard learns the same rule as `cancel_loan()` | 2 | **Verified** |
| `20261203000400_witness_candidates_without_the_staff_directory.sql` | `witness_candidates()`, so enrolment can list witnesses without opening the staff directory | 2 | **Verified** |
| `20261203000500_reading_a_benefit_figure_takes_the_read_capability.sql` | `medical_benefit_consumed()` admits `benefits:view`; decision capabilities unchanged | 2 | **Verified** |
| `20261203001000_customer_online_accounts.sql` | `clients:create_login` and `clients:manage_login`; `is_customer_login_profile()`; the four functions behind a customer's online account | 3 | **Verified** |
| `20261203002000_customer_account_login_state.sql` | `client_portal_account_state()` gains `has_login`, so a half-finished provisioning is visible and retryable | 3 | **Verified** on the fresh path; the upgrade path is **not yet run** |
| `20261204010000_counter_prepares_a_member_loan.sql` | `member_loans:create` for the Secretary/Treasurer, and the preparation path behind it; the Secretary gains **no** approval capability | 4 | **Verified** |
| `20261204020000_membership_settings.sql` | The Membership Settings backend: the settings singleton, availability with reasons, the five save functions, `publish_membership_terms`, the gapless in-force chain and its guard, the five availability guard triggers, `membership_intake_open`, the readiness and effects readers, `set_monthly_repayment_convention` | 8 | **Verified** |
| `20261204030000_terms_reach_the_members_already_enrolled.sql` | Separates *are these terms complete* (`policy_terms_permit`) from *which terms govern this member now* (`membership_governing_policy`), so a settings save no longer closes the programme to existing members; also the member's own RLS read of the governing version, and the two views that read a member's terms | 8 | **Verified** |
| *(Track B's)* | Cash capital voucher evidence (Decision A) | 5 | **Delivered by Track B** on `polytos-finance-agency` — see Track B's handover |
| *(none yet)* | Manager `agency:providers` grant (Decision D4) | 6 | **Track B's**, with Q1 |

Every new migration must be tested against **both** a database built from zero and a
database upgraded from the then-current state, and must leave existing staff accounts in
place with their corrected permissions. For the five above:

| Path | Database | Result |
| --- | --- | --- |
| Built from zero | `lending_fresh` | 241 migrations into an empty database, clean. Phase 3's two were later applied to a database built from zero as well: 243, clean. Track A's Phase 3 work added **no** migration. Phase 4 added one and Phase 8 two: **246**, applied from empty, clean, and applied twice with the same result |
| Upgraded | `lending_upgrade236` | 236, then a Secretary account seeded, then the 5 on top. The account’s whole row hash is **identical** before and after; capabilities on the role 54 → 60 |

Logs: `evidence/phase-2/migration-fresh-database.log`,
`evidence/phase-2/migration-upgrade-path.log`.

**No migration was applied to production.**

---

## 5. Decision B checklist — the 15 outstanding field-marking actions

**Approved 3 December 2026. 0 of 15 complete.** (See also §5b, a second list found in
Phase 2.) Each must gain: field-level validation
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
| 14 | `components/clients/document-panel.tsx` | `replaceClientDocumentAction` | 3 | **Done** (Phase 3). The one case where the answer cannot be kept — no browser lets a page refill a file input — so the refusal now says the file must be chosen again |
| 15 | `components/membership/membership-card-panel.tsx` | `issueMembershipCardAction` | 8 | **Not started** |

The shared tools these corrections use already exist and were built by the hotfix:
`useFormValues` in `components/ui/form-values.ts`, the `error` prop on `Field`/`SelectField`,
and `describeFieldErrors()` in `lib/validation/validate.ts`.

---

## 5b. Decision B, second list — the components that still discard what was typed

Found **during** Phase 2, by submitting a registration in a browser and watching the other
ten answers vanish. This is not the same list as §5: those fifteen actions receive
`fieldErrors` and never mark a field. These twenty-three hold their controls with
`defaultValue`, which React 19 empties when a Server Action settles — so a refusal costs a
re-entry rather than a correction.

**14 remaining. 14 complete.** Phase 4 corrected the seven assigned to it — the six loan
components and the member loan application form; see the table below and §5c for what each
was losing. Phase 3 corrected the two assigned to it —
`components/clients/client-remarks.tsx` (both the remark form and the retraction form) and
`components/clients/client-status-panel.tsx` — and taught `useFormValues` to restore
**checkboxes** as well as selects, which every later correction on this list now inherits.

Corrected in Phase 2 because the phase owns their
functionality: `components/clients/client-form.tsx`,
`components/guarantors/guarantor-form.tsx`,
`components/clients/client-identity-form.tsx`,
`components/users/create-staff-form.tsx` and
`components/users/user-admin-panel.tsx` — the last two because creating a staff account
and assigning its role *is* user roles and permissions.

Each of the twenty-three must gain value retention after a failed submission and a browser
regression test, in the phase named. **This checklist must be carried forward in every
handover until it is empty.**

| # | Component | Owning phase | Why that phase | Status |
| --- | --- | --- | --- | --- |
| 1 | `components/agency/agent-line-forms.tsx` | 6 | Mobile Money line registration — F12 names this screen | **Not started** |
| 2 | `components/agency/lifecycle-controls.tsx` | 6 | provider and account lifecycle | **Not started** |
| 3 | `components/auth/own-details-form.tsx` | 9 | a member of staff correcting their own contact details | **Not started** |
| 4 | `components/clients/client-remarks.tsx` | 3 | client records | **Done** (Phase 3) — both forms |
| 5 | `components/clients/client-status-panel.tsx` | 3 | client records | **Done** (Phase 3) |
| 6 | `components/finance/expense-form.tsx` | 5 | opening financial setup | **Not started** |
| 7 | `components/finance/income-form.tsx` | 5 | opening financial setup | **Not started** |
| 8 | `components/finance/reconciliation-form.tsx` | 5 | cash and bank reconciliation | **Not started** |
| 9 | `components/finance/transfer-form.tsx` | 5 | inter-account transfers | **Not started** |
| 10 | `components/loans/application-details-form.tsx` | 4 | loan applications | **Done** (Phase 4) — 19 answers across the salary and business halves, `loanPurpose` among them |
| 11 | `components/loans/loan-collateral-panel.tsx` | 4 | loan applications | **Done** (Phase 4) — 7 answers |
| 12 | `components/loans/loan-documents-panel.tsx` | 4 | loan applications | **Done** (Phase 4) — 3 answers. The file itself cannot be restored by any browser; the refusal now says so, as entry 14 of §5 settled for client documents |
| 13 | `components/loans/loan-form.tsx` | 4 | loan applications | **Done** (Phase 4) — 6 answers: the product, the borrower, the period, the cadence, the date and the notes. The amount and the rate already survived, because the preview holds them |
| 14 | `components/loans/loan-guarantor-section.tsx` | 4 | loan applications | **Done** (Phase 4) — 16 answers across the consent form (5, including the required acceptance tick) and the external-guarantor capture form (11) |
| 15 | `components/loans/loan-recovery-panel.tsx` | 4 | recovery and write-off | **Done** (Phase 4) — 7 answers. `notes` is append-only once recorded, so a refusal lost the borrower's own words with no draft to return to |
| 16 | `components/meetings/meeting-actions-panel.tsx` | 8 | member meetings | **Not started** |
| 17 | `components/meetings/meeting-minutes-panel.tsx` | 8 | member meetings | **Not started** |
| 18 | `components/meetings/schedule-meeting-form.tsx` | 8 | member meetings | **Not started** |
| 19 | `components/member-loans/member-loan-application-form.tsx` | 4 | member lending | **Done** (Phase 4) — 2 answers: the proposed date and the purpose. The amount and the term already survived |
| 20 | `components/membership/policy-draft-form.tsx` | 8 | simplified membership settings | **Not started** |
| 21 | `components/settings/company-form.tsx` | 9 | settings and usability | **Not started** |
| 22 | `components/settings/product-form.tsx` | 9 | loan products | **Not started** |
| 23 | `components/settings/rules-forms.tsx` | 9 | lending rules | **Not started** |

The remedy is the same four lines each time: `useFormValues(blank, state)`, the ref on the
form, `value`/`onChange` on each `Field`, and `onValueChange` on each select. The hook
writes a `<select>` back through the ref after React’s post-action commit, because the
reconciler does not see that reset as a prop change.

Not every one of the twenty-three loses something a person would mind — a few hold a single
hidden default behind one button. Each must be read before it is ticked off, and the ones
that lose nothing recorded as such rather than quietly dropped.

---

## 6. Known defects not yet scheduled

| Defect | Where | Note |
| --- | --- | --- |
| ~~Receipt document is not retrievable~~ | Portal | **Fixed** (Phase 3, Track A). `/portal/statements` carries statements and per-payment receipts. |
| ~~Notifications absent from the portal~~ | Portal | **Fixed** (Phase 3, Track A). `/portal/notifications`, derived from the customer's own records — D7. |
| ~~Membership information absent from the portal~~ | Portal | **Fixed** (Phase 3, Track A). `/portal/membership`. |
| ~~Savings transaction list absent from the portal~~ | Portal | **Fixed** (Phase 3, Track A). `/portal/savings` carries the full movement history and a statement. |
| ~~A settings save strands every member already enrolled~~ | Membership | **Fixed** (Phase 8). The gate every posting function consults conflated *are these terms complete* with *is this the current version*, so the first change to a figure closed savings, member lending, benefit assessment and three sections of the customer portal to the business's own members. Migration `20261204030000`; `PHASE-8-HANDOVER.md` §6.2; D11. |
| ~~A member with no savings account is quoted a borrowing ceiling of nought~~ | Membership | **Fixed** (Phase 8). Pre-existing, and only reachable once a settings save made every live membership resolve to one version: the register stated a ceiling where the truth is that there is nothing to work one out from. |
| Nine seeded providers are all provisional and inactive | Agency | Not a defect by itself; means the module is unusable out of the box. Phase 7. |
| ~~A bare `npm test` could run the database suites against any `DATABASE_URL`~~ | Harness | **Fixed** 6 Dec 2026. `tests/db/guarantor-concentration.test.ts` held the last unguarded path. The suites now refuse unless the database name ends `_test` or `_e2e` and equals `PGLOCAL_DB`. |
| ~~`fresh-install` had to be declared last in `playwright.config.ts` by convention alone~~ | Harness | **Fixed** 6 Dec 2026. The config throws at load time if it is not last. |
| **No member of staff can record an individual member's acceptance of changed terms** | Membership | **Not a defect — a reviewed limitation awaiting the client's decision.** The machinery exists, is granted and is audited; no screen reaches it. Measured: after one ordinary save all nine members are governed by terms they have not accepted, `membership_terms_are_accepted()` still returns true because it compares against the version frozen at enrolment, and no notification is sent. Five options, two recommended: `INTEGRATION-READINESS-REPORT.md` §4.4. |
| **No way to import an existing customer portfolio** | Data migration | No import capability of any kind exists — not a defect in delivered scope, but it blocks going live for a business that already has clients, members, loans and savings. `disburse_loan(p_loan_id)` takes no date, so history cannot be posted as history. Proposal and accounting risks in `EXISTING-PORTFOLIO-IMPORT-ASSESSMENT.md`; **not implemented, awaiting approval.** |

---

## 7. Outstanding requirements that cannot be met from the repository

| # | Requirement | Why it is blocked |
| --- | --- | --- |
| Q3 | The original restructuring specification, verbatim | Supplied in conversation; never committed. Phases 3–10 of `MASTER-ROADMAP.md` are reconstructed from the Phase 1 audit's citations. |
| ~~Q4~~ | ~~Acceptance Scenarios A–G~~ | **Closed 7 December 2026.** §1 of the accelerated acceptance order enumerated all seven scenarios and named `FINAL-OPERATIONAL-TEST-PLAN.md` as the source of requirements. Implemented and executed — see Phase 10 in §1. |
| Q2 | Whether capital or agency transactions exist in production | Production was never contacted, by instruction. Changes the Decision A migration and back-fill plan. |
| ~~Q1~~ | Confirmation of Decision D4 | **Closed.** The client approved D4 in the Phase 6 authorization of 5 December 2026 and it is implemented by `20261204140000` — narrower than its wording, as §4 of that authorization required: the Manager holds `agency:provider_registration`, not `agency:providers`. See `PHASE-6-HANDOVER.md` §4. |
| Q7 | Whether members must record acceptance of changed terms, and on what footing | A contractual question, not a technical one. Options A–E in `INTEGRATION-READINESS-REPORT.md` §4.4; C and D recommended. Raised 6 Dec 2026. |
| Q8 | Whether a customer may read their own photograph in the portal | Currently refused by design. Raised 6 Dec 2026. `INTEGRATION-READINESS-REPORT.md` §4.2. |
| Q9 | The scope of the existing-portfolio import, and the six questions it depends on | `EXISTING-PORTFOLIO-IMPORT-ASSESSMENT.md` §B.6. Raised 6 Dec 2026. |
| Q10 | Whether F17 is planned against the combined schema rather than Track B's branch alone | 7 CHECK constraints and 23 TypeScript modules, two of the affected tables Track A's. Raised 6 Dec 2026. |
| ~~Q5~~ | ~~Phase 8 policy architecture design approval~~ | **Answered.** The client's work order of 5 December 2026 authorized Phase 8 directly and specified the interface — *"Replace them with a straightforward Membership Settings interface"* — and named the five sections, the five required decisions and the thirty acceptance scenarios. |

---

## 8. The accelerated acceptance order of 7 December 2026, section by section

What was asked, and what state each part is actually in. Nothing here is recorded as finished
on the strength of having been written; where something was run, the run is named.

| § | What it asked for | State |
| --- | --- | --- |
| 1 | Implement and execute Phase 10 Scenarios A–G against the certified preliminary build, from an empty installation | **Executed, preliminary.** 69 tests; 68 passed, 1 skipped, 0 failed. `tests/e2e/specs/phase10-lifecycle.write.spec.ts`, Playwright project `phase-10` |
| 2 | Prepare — not implement — the Phase 7-dependent acceptance tests | **Prepared.** 25 scenarios P7X-01…P7X-25 in `ACCEPTANCE-TEST-MATRIX.md` §7, with data-only fixtures in `tests/e2e/specs/phase7-acceptance-fixtures.ts`. No Phase 7 functionality implemented |
| 3 | Independent read-only investigation of Track B's four-gate failure | **Delivered.** `PHASE-7-INDEPENDENT-REVIEW.md`, confirmed findings separated from hypotheses. Track B not modified |
| 4 | Resolve F9-05 if it can be done safely; review the outstanding Phase 9 findings | **Done.** F9-05 was already corrected and is re-verified; F9-02 and F9-03 remain deferred by instruction. `PHASE-9-AUDIT.md` §§7.6, 8 |
| 5 | A production release procedure, prepared only | **Delivered.** `PRODUCTION-RELEASE-PLAN.md`, 15 items, with the application-rollback versus migration-recovery distinction as its §0. Production not contacted; no migration applied; nothing deployed |
| 6 | A go/no-go checklist of twelve conditions | **Delivered, and the verdict is NO-GO.** 3 satisfied, 3 qualified, 6 not. `RELEASE-READINESS-CHECKLIST.md` |
| 7 | Nine client documents | **Delivered as drafts.** Six continued, three new (D7 training, D8 troubleshooting, D9 demonstration). PDF generation deliberately held. `manuals/README.md` |
| 8 | Record the delivery impact of the three outstanding business decisions | **Delivered.** `DECISION-LOG.md`, and §6/§7 of this tracker. None implemented |
| 9 | Verification strategy; do not trade financial or authorization coverage for the deadline | **Observed.** Every executed test and its actual result is recorded in `ACCEPTANCE-TEST-MATRIX.md` and `SESSION-HANDOVER.md`, including the one skip |
| 10 | Maintain nine continuity documents so another session can resume without the conversation | **Done.** All nine are current as of this commit |
| 11 | Restrictions | **Observed.** Neither development branch touched; no merge to `main`; no deployment; no production contact; no migration applied; no control or RLS weakened; final production readiness **not** declared |
| 12 | Handover report | Delivered to the client in the session reply, and recorded in `SESSION-HANDOVER.md` |

### What is still owed before Phase 10 can be certified

1. Phase 7 completes on `polytos-finance-agency` and is certified; then it is merged **with
   approval**, which §11 withholds.
2. All 69 preliminary scenarios are rerun against that final integrated release.
3. The 25 Phase 7-dependent scenarios are implemented against the real interfaces and run.
4. F9-02 and F9-03 are corrected on the merged provider-category screens.

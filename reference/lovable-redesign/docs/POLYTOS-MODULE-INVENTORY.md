# Polytos — module inventory

## Final Phase 0 navigation hierarchy

Authoritative names: unchanged `src/components/layout/nav-items.ts` and `src/lib/agency/modules.ts`. There are **16 staff main modules**: 14 expandable groups, plus the standalone Dashboard and Notifications. The groups contain **152 submodule navigation entries**; Agency contributes 25 operations under Agent Banking and 25 under Mobile Money. The client portal has nine standalone entries. A group is not itself a page; genuine overview pages remain children.

Dashboard — `/`

### Clients

- Client Register — `/clients` (requires `clients:view`)
- New Client — `/clients/new` (requires `clients:view`; also `clients:create`)
- Active Clients — `/clients/active` (requires `clients:view`)
- Inactive Clients — `/clients/inactive` (requires `clients:view`)
- Suspended Clients — `/clients/suspended` (requires `clients:view`)
- Blacklisted Clients — `/clients/blacklisted` (requires `clients:view`)
- Client History — `/audit/clients-history` (requires `audit:view`)

### Membership

- Membership Register — `/membership` (requires `membership:view`)
- Enrol a Member — `/membership/enrol` (requires `membership:view`; also `membership:create`)
- Active Members — `/membership/active` (requires `membership:view`)
- Pending Applications — `/membership/pending` (requires `membership:view`)
- Suspended Members — `/membership/suspended` (requires `membership:view`)
- Former Members — `/membership/withdrawn` (requires `membership:view`)
- Membership Settings — `/membership/settings` (requires `membership:view`)
- Configuration History — `/membership/policies` (requires `membership_policy:manage`)
- Membership History — `/audit/membership-history` (requires `audit:view`)

### Member Savings

- Savings Register — `/savings` (requires `savings:view`)
- Active Accounts — `/savings/active` (requires `savings:view`)
- Dormant Accounts — `/savings/dormant` (requires `savings:view`)
- Withdrawal Requests — `/savings/withdrawals` (requires `savings:approve_withdrawal`)
- Savings History — `/audit/savings-history` (requires `audit:view`)

### Member Lending

- Who Can Borrow — `/member-loans/eligible-members` (requires `member_loans:view_eligibility`)
- Member Loans — `/member-loans/loans` (requires `member_loans:view_eligibility`)
- Qualified Members — `/member-loans/qualified-members` (requires `member_loans:view_eligibility`)
- New Application — `/member-loans/new` (requires `member_loans:create`)

### Member Benefits

- Benefits Dashboard — `/benefits` (requires `benefits:view`)
- Claims Register — `/benefits/claims` (requires `benefits:view`)
- New Claim — `/benefits/claims/new` (requires `benefits:view`; also `benefits:claim`)
- Awaiting Verification — `/benefits/claims/submitted` (requires `benefits:view`; also `benefits:assess`)
- Approval Queue — `/benefits/approvals` (requires `benefits:approve`)
- Benefit Payments — `/benefits/payments` (requires `benefits:pay`)
- Benefits Reports — `/benefits/reports` (requires `benefits:view`)
- Beneficiary Register — `/beneficiaries` (requires `beneficiaries:view`)
- Benefits History — `/audit/benefits-history` (requires `audit:view`)

### Meetings

- Meetings Calendar — `/meetings` (requires `meetings:view`)
- Upcoming Meetings — `/meetings/upcoming` (requires `meetings:view`)
- Past Meetings — `/meetings/held` (requires `meetings:view`)
- Schedule Meeting — `/meetings/new` (requires `meetings:view`; also `meetings:manage`)

### Loan Management

- Loan Register — `/loans` (requires `loans:view`)
- New Loan Application — `/loans/new` (requires `loans:view`; also `loans:create`)
- Draft Applications — `/loans/draft` (requires `loans:view`)
- Pending Approval — `/loans/pending-approval` (requires `loans:view`)
- Approved Loans — `/loans/approved` (requires `loans:view`)
- Awaiting Disbursement — `/loans/awaiting-disbursement` (requires `loans:view`)
- Active Loans — `/loans/active` (requires `loans:view`)
- Grace Period — `/loans/grace-period` (requires `loans:view`)
- Arrears — `/loans/arrears` (requires `loans:view`)
- Cleared Loans — `/loans/cleared` (requires `loans:view`)
- Rejected — `/loans/rejected` (requires `loans:view`)
- Cancelled — `/loans/withdrawn` (requires `loans:view`)
- Loans by Product — `/loans/by-product` (requires `loans:view`)
- Loan History — `/audit/loans-history` (requires `audit:view`)

### Collections

- Collect Payment — `/payments/new` (requires `payments:view`; also `payments:create`)
- Payment History — `/payments` (requires `payments:view`)
- Today's Collections — `/reports/collections/today` (requires `reports:view_operational`; also `payments:view`)
- Reversals — `/payments/reversed` (requires `payments:view`)
- Collection Summary — `/payments/summary` (requires `payments:view`)
- Collections by Payment Method — `/payments/summary/by-method` (requires `payments:view`)
- Collections by Staff — `/payments/summary/by-staff` (requires `payments:view`)
- Collections by Loan Product — `/payments/summary/by-product` (requires `payments:view`)

### Debt & Security

- Overdue Loans — `/overdue` (requires `delinquency:view`)
- Aging Buckets — `/recovery` (requires `recovery:view`)
- Risk Monitoring — `/recovery/risk` (requires `recovery:view`)
- Follow-Ups — `/recovery/follow-ups` (requires `recovery:view`)
- Promise to Pay — `/recovery/promises` (requires `recovery:view`)
- Collateral / Security — `/recovery/security` (requires `recovery:view`)
- Guarantors — `/guarantors/register` (requires `guarantors:view`)
- Guarantor Directory — `/guarantors` (requires `guarantors:view`)
- Register a Guarantor — `/guarantors/new` (requires `guarantors:view`; also `guarantors:create`)
- Guarantor Exposure — `/reports/guarantors` (requires `reports:view_operational`; also `reports:view_financial`, `guarantors:view`)
- Arrears Report — `/reports/arrears` (requires `reports:view_operational`; also `delinquency:view`)
- Penalties — `/reports/penalties` (requires `reports:view_operational`; also `reports:view_financial`, `penalties:view`)
- Recovery Notes — `/reports/recovery` (requires `reports:view_operational`; also `recovery:view`)

### Finance

- Cash Position — `/finance` (requires `ledger:view`)
- Transfers — `/finance/transfers` (requires `transfers:view`)
- Expenses — `/finance/expenses` (requires `expenses:view`)
- Other Income — `/finance/income` (requires `income:view`)
- Cash Received — `/finance/receipts` (requires `receipts:view`)
- Bank Deposits — `/finance/deposits` (requires `deposits:view`)
- Reconciliation — `/finance/reconciliation` (requires `reconciliation:view`)
- Capital — `/finance/capital` (requires `capital:view`)
- General Ledger — `/finance/ledger` (requires `ledger:view`)
- Trial Balance — `/finance/trial-balance` (requires `ledger:view`)

### Agency

- Agent Banking → Record transaction — `/agency/workspaces/banking/record` (requires `agency:write`)
- Agent Banking → Cash banking — `/agency/workspaces/banking/cash-banking` (requires `agency:write`)
- Agent Banking → Pending verification — `/agency/workspaces/banking/pending` (requires `agency:reports`)
- Agent Banking → Transaction history — `/agency/workspaces/banking/history` (requires `agency:reports`)
- Agent Banking → Float top-ups — `/agency/workspaces/banking/float/replenish` (requires `agency:settlements`)
- Agent Banking → Account transfers — `/agency/workspaces/banking/transfers` (requires `agency:float_trade`)
- Agent Banking → Cash reconciliation — `/agency/workspaces/banking/reconciliation/cash` (requires `agency:reconcile`)
- Agent Banking → Float reconciliation — `/agency/workspaces/banking/reconciliation/float` (requires `agency:reconcile`)
- Agent Banking → Commissions — `/agency/workspaces/banking/commission` (requires `agency:reports`)
- Agent Banking → Settlements — `/agency/workspaces/banking/payables` (requires `agency:reports`)
- Agent Banking → Register Bank — `/agency/workspaces/banking/providers` (requires `agency:provider_registration`)
- Agent Banking → Banks & agent accounts — `/agency/workspaces/banking/banking/accounts` (requires `agency:reports`)
- Agent Banking → Open an agent account — `/agency/workspaces/banking/lines` (requires `agency:providers`)
- Agent Banking → Provider categories — `/agency/workspaces/banking/categories` (requires `agency:providers`)
- Agent Banking → Account authorisations — `/agency/workspaces/banking/staffing` (requires `agency:settlements`)
- Agent Banking → Agent Banking overview — `/agency/workspaces/banking/banking` (requires `agency:reports`)
- Agent Banking → Reports — `/agency/workspaces/banking/reports` (requires `agency:reports`)
- Agent Banking → Transaction reports — `/agency/workspaces/banking/reports/transactions` (requires `agency:reports`)
- Agent Banking → Cash & float reports — `/agency/workspaces/banking/reports/cash-float` (requires `agency:reports`)
- Agent Banking → Commission reports — `/agency/workspaces/banking/reports/commission` (requires `agency:reports`)
- Agent Banking → Settlement reports — `/agency/workspaces/banking/reports/settlements` (requires `agency:reports`)
- Agent Banking → Reconciliation reports — `/agency/workspaces/banking/reports/reconciliation` (requires `agency:reports`)
- Agent Banking → Agent performance — `/agency/workspaces/banking/reports/performance` (requires `agency:reports`)
- Agent Banking → Audit & exception reports — `/agency/workspaces/banking/exceptions` (requires `agency:reports`)
- Agent Banking → Export centre — `/agency/workspaces/banking/reports/export` (requires `agency:reports`)
- Mobile Money → Record transaction — `/agency/workspaces/mobile-money/record` (requires `agency:write`)
- Mobile Money → Cash banking — `/agency/workspaces/mobile-money/cash-banking` (requires `agency:write`)
- Mobile Money → Pending verification — `/agency/workspaces/mobile-money/pending` (requires `agency:reports`)
- Mobile Money → Transaction history — `/agency/workspaces/mobile-money/history` (requires `agency:reports`)
- Mobile Money → Float top-ups — `/agency/workspaces/mobile-money/float/replenish` (requires `agency:settlements`)
- Mobile Money → Account transfers — `/agency/workspaces/mobile-money/transfers` (requires `agency:float_trade`)
- Mobile Money → Cash reconciliation — `/agency/workspaces/mobile-money/reconciliation/cash` (requires `agency:reconcile`)
- Mobile Money → Float reconciliation — `/agency/workspaces/mobile-money/reconciliation/float` (requires `agency:reconcile`)
- Mobile Money → Commissions — `/agency/workspaces/mobile-money/commission` (requires `agency:reports`)
- Mobile Money → Settlements — `/agency/workspaces/mobile-money/payables` (requires `agency:reports`)
- Mobile Money → Register Line — `/agency/workspaces/mobile-money/providers` (requires `agency:provider_registration`)
- Mobile Money → Registered lines — `/agency/workspaces/mobile-money/banking/accounts` (requires `agency:reports`)
- Mobile Money → Open a line — `/agency/workspaces/mobile-money/lines` (requires `agency:providers`)
- Mobile Money → Provider categories — `/agency/workspaces/mobile-money/categories` (requires `agency:providers`)
- Mobile Money → Line authorisations — `/agency/workspaces/mobile-money/staffing` (requires `agency:settlements`)
- Mobile Money → Mobile Money overview — `/agency/workspaces/mobile-money/money` (requires `agency:reports`)
- Mobile Money → Reports — `/agency/workspaces/mobile-money/reports` (requires `agency:reports`)
- Mobile Money → Transaction reports — `/agency/workspaces/mobile-money/reports/transactions` (requires `agency:reports`)
- Mobile Money → Cash & float reports — `/agency/workspaces/mobile-money/reports/cash-float` (requires `agency:reports`)
- Mobile Money → Commission reports — `/agency/workspaces/mobile-money/reports/commission` (requires `agency:reports`)
- Mobile Money → Settlement reports — `/agency/workspaces/mobile-money/reports/settlements` (requires `agency:reports`)
- Mobile Money → Reconciliation reports — `/agency/workspaces/mobile-money/reports/reconciliation` (requires `agency:reports`)
- Mobile Money → Agent performance — `/agency/workspaces/mobile-money/reports/performance` (requires `agency:reports`)
- Mobile Money → Audit & exception reports — `/agency/workspaces/mobile-money/exceptions` (requires `agency:reports`)
- Mobile Money → Export centre — `/agency/workspaces/mobile-money/reports/export` (requires `agency:reports`)

### Reports

- Reports Centre — `/reports` (requires `reports:view_operational`)
- Collections Reports — `/reports/money-in` (requires `reports:view_operational`; also `payments:view`)
- Arrears & Risk Reports — `/reports/behind` (requires `reports:view_operational`; also `delinquency:view`)
- Loan & Client Reports — `/reports/book` (requires `reports:view_operational`; also `clients:view`)
- Security & Guarantee Reports — `/reports/security` (requires `reports:view_operational`; also `reports:view_financial`, `guarantors:view`)

### Branch Network

- Branches — `/settings/branches` (requires `settings:view`)
- Branch Cash Position — `/finance/branch-cash-position` (requires `ledger:view`)
- Branch Performance — `/payments/summary/by-branch` (requires `payments:view`)
- Branch Portfolio — `/reports/aging` (requires `reports:view_operational`; also `reports:view_financial`, `delinquency:view`)

### Administration

- Users — `/users` (requires `users:view`)
- Loan Products — `/settings/products` (requires `products:view`)
- Company Settings — `/settings` (requires `settings:view`)
- Lending Rules — `/settings/lending` (requires `settings:view`)
- Guarantor Rules — `/settings/guarantors` (requires `settings:view`)
- Finance Settings — `/settings/finance` (requires `settings:view`)
- Reference Numbers — `/settings/references` (requires `settings:view`)
- Payment Methods — `/settings/payments` (requires `finance:settings`)
- Audit Trail — `/audit` (requires `audit:view`)
- My Account — `/account` (requires `account:view`)

Notifications — `/notifications`

### Client portal

- Dashboard — `/portal`
- My Loans — `/portal/loans`
- Repayments — `/portal/repayments`
- Statements and Receipts — `/portal/statements`
- My Savings — `/portal/savings`
- Membership — `/portal/membership`
- Benefits — `/portal/benefits`
- Notifications — `/portal/notifications`
- My Profile — `/portal/profile`

## Route identities and legacy links

133 original page identities are retained; 101 source-derived independent submodule identities were added. This gives 234 page URL identities, plus 12 export handlers (246 mapped destinations). Three page identities are legacy aliases: `/member-loans` forwards to Who Can Borrow, and two retired membership-policy paths forward to Membership Settings. Thus 231 identities render operational pages. No source page was missing from the original matrix.

The old `?status=`, `?stage=`, `?view=`, `?group=`, `?section=` and scoped Agency destinations canonicalise to dedicated paths. Search, dates and pagination remain in the URL. Client/loan/profile detail tabs remain permitted within their original detail pages.

Branch configuration remains the original read-only branch register; no new branch-registration workflow was invented. Loan Products stays where the original sidebar places it, under Administration; Loans by Product remains the original Loan Management operation.

## Component folders (233 files: 231 .tsx, 2 .ts)

| Folder | Files | Client (`use client`) | Server-rendered |
| --- | --- | --- | --- |
| agency | 24 | 15 | 9 |
| audit | 1 | 0 | 1 |
| auth | 3 | 3 | 0 |
| benefits | 21 | 12 | 9 |
| brand | 2 | 0 | 2 |
| charts | 1 | 0 | 1 |
| clients | 13 | 9 | 4 |
| dashboard | 11 | 0 | 11 |
| delinquency | 9 | 3 | 6 |
| finance | 14 | 8 | 6 |
| guarantors | 4 | 4 | 0 |
| layout | 9 | 4 | 5 |
| loans | 16 | 10 | 6 |
| meetings | 7 | 6 | 1 |
| member-loans | 8 | 3 | 5 |
| membership | 15 | 9 | 6 |
| notifications | 2 | 1 | 1 |
| payments | 9 | 4 | 5 |
| policy-update | 6 | 1 | 5 |
| portal | 4 | 0 | 4 |
| pwa | 2 | 2 | 0 |
| reports | 12 | 3 | 9 |
| savings | 10 | 5 | 5 |
| settings | 4 | 4 | 0 |
| ui | 22 | 9 | 13 |
| users | 4 | 3 | 1 |
| **total** | **233** | | |

All 233 files in the original `components/` folder are imported unchanged; none were replaced. (The package manifest states 226; the ZIP actually contains 233.)

---


# Module inventory — write actions, read modules, components

## Server Actions (196 across 21 modules)

Each file is a `'use server'` module. An action validates its input with Zod, re-checks the capability, calls one database function, then revalidates the affected paths. These are the mutation entry points the UI binds to.


### `lib/agency/actions.ts`  ·  2478 lines

Actions: `recordAgencyTransactionAction`, `submitAgencyTransactionAction`, `verifyAgencyTransactionAction`, `returnAgencyTransactionAction`, `cancelAgencyTransactionAction`, `reverseAgencyTransactionAction`, `correctAgencyReferenceAction`, `authoriseCommissionExceptionAction`, `recordCommissionSettlementAction`, `reverseCommissionSettlementAction`, `postPayableSettlementAction`, `reversePayableSettlementAction`, `postFloatReplenishmentAction`, `submitCashCountAction`, `approveCashCountAction`, `submitFloatStatementAction`, `approveFloatStatementAction`, `recordFloatTradeAction`, `verifyFloatTradeAction`, `rejectFloatTradeAction`, `reverseFloatTradeAction`, `recordCommissionPayoutAction`, `recordCommissionRecoveryAction`, `submitCommissionReconciliationAction`, `certifyCommissionReconciliationAction`, `registerAgentLineAction`, `updateAgentLineAction`, `setAgentLineSuspendedAction`, `closeAgentLineAction`, `registerServiceAction`, `reviseServiceAction`, `setServiceActiveAction`, `renameAgencyProviderAction`, `setServiceLimitAction`, `setCommissionSourceAction`, `recordCashBankingAction`, `verifyCashBankingAction`, `rejectCashBankingAction`, `reverseCashBankingAction`, `assignAgencyAccountStaffAction`, `revokeAgencyAccountStaffAction`, `setAgencyProviderFloatModelAction`, `registerAgencyProviderAction`, `reviseAgencyProviderTermsAction`, `approveAgencyProviderTermsAction`, `setAgencyFloatFacilityAction`, `setServiceThresholdAction`, `registerAgencyAgentAccountAction`, `activateAgencyProviderAction`, `deactivateAgencyProviderAction`, `registerAgencyProviderCategoryAction`, `reviseAgencyProviderCategoryAction`, `setAgencyProviderCategoryActiveAction`

Calls: `activate_agency_provider`, `approve_agency_cash_reconciliation`, `approve_agency_float_reconciliation`, `approve_agency_provider_terms`, `assign_agency_account_staff`, `authorise_agency_commission_exception`, `cancel_agency_transaction`, `certify_agency_commission_reconciliation`, `close_agency_agent_line`, `create_agency_transaction`, `deactivate_agency_provider`, `post_agency_payable_settlement`, `post_float_replenishment`, `record_agency_cash_banking`, `record_agency_commission_payout`, `record_agency_commission_recovery`, `record_agency_float_trade`, `record_commission_settlement`, `register_agency_agent_line`, `register_agency_provider`, `register_agency_provider_category`, `register_agency_transaction_type`, `reject_agency_cash_banking`, `reject_agency_float_trade`, `rename_agency_provider`, `return_agency_transaction`, `reverse_agency_cash_banking`, `reverse_agency_float_trade`, `reverse_agency_payable_settlement`, `reverse_agency_transaction`, `reverse_commission_settlement`, `revise_agency_provider_category`, `revise_agency_provider_terms`, `revise_agency_transaction_type`, `revoke_agency_account_staff`, `set_agency_agent_line_suspended`, `set_agency_float_facility`, `set_agency_provider_category_active`, `set_agency_provider_commission_source`, `set_agency_provider_float_model`, `set_agency_service_limit`, `set_agency_service_threshold`, `set_agency_transaction_type_active`, `submit_agency_cash_reconciliation`, `submit_agency_commission_reconciliation`, `submit_agency_float_reconciliation`, `submit_agency_transaction`, `update_agency_agent_line`, `update_agency_transaction_reference`, `verify_agency_cash_banking`, `verify_agency_float_trade`, `verify_agency_transaction`


### `lib/auth/actions.ts`  ·  414 lines

Actions: `signInAction`, `signOutAction`, `changePasswordAction`, `updateOwnDetailsAction`

Calls: `confirm_password_change`, `record_security_event`, `record_sign_in`


### `lib/auth/admin-actions.ts`  ·  504 lines

Actions: `createStaffUserAction`, `updateUserDetailsAction`, `setUserStatusAction`, `assignRoleAction`, `revokeRoleAction`, `resetUserPasswordAction`


### `lib/benefits/actions.ts`  ·  1381 lines

Actions: `mintBenefitKey`, `registerBeneficiaryAction`, `verifyBeneficiaryAction`, `revokeBeneficiaryAction`, `openMedicalClaimAction`, `openCondolenceClaimAction`, `openBereavementClaimAction`, `submitBenefitClaimAction`, `beginVerificationAction`, `requestInformationAction`, `assessBenefitClaimAction`, `approveBenefitClaimAction`, `rejectBenefitClaimAction`, `cancelBenefitClaimAction`, `attachBenefitDocumentAction`, `uploadBenefitDocumentAction`, `verifyBenefitDocumentAction`, `removeBenefitDocumentAction`, `payBenefitAction`, `reverseBenefitPaymentAction`

Calls: `approve_benefit_claim`, `assess_benefit_claim`, `attach_benefit_document`, `begin_benefit_verification`, `cancel_benefit_claim`, `open_benefit_claim`, `post_benefit_payment`, `register_member_beneficiary`, `reject_benefit_claim`, `request_benefit_information`, `reverse_benefit_payment`, `revoke_member_beneficiary`, `submit_benefit_claim`, `verify_benefit_document`, `verify_member_beneficiary`


### `lib/clients/actions.ts`  ·  821 lines

Actions: `createClientAction`, `updateClientAction`, `updateClientIdentityAction`, `changeClientStatusAction`, `replaceClientDocumentAction`, `linkClientProfileAction`, `createRemarkAction`, `retractRemarkAction`, `createClientAndRedirect`

Calls: `link_client_profile`


### `lib/clients/portal-account-actions.ts`  ·  174 lines

Actions: `createClientLoginAction`, `resetClientLoginPasswordAction`, `setClientPortalAccessAction`


### `lib/finance/actions.ts`  ·  1581 lines

Actions: `recordTransferAction`, `approveTransferAction`, `rejectTransferAction`, `reverseTransferAction`, `recordExpenseAction`, `approveExpenseAction`, `rejectExpenseAction`, `reverseExpenseAction`, `recordIncomeAction`, `reverseIncomeAction`, `submitReconciliationAction`, `approveReconciliationAction`, `rejectReconciliationAction`, `confirmCashReceiptsAction`, `recordBankDepositAction`, `verifyBankDepositAction`, `openDepositInvestigationAction`, `confirmCashReturnAction`, `reverseBankClearanceAction`, `recordCapitalFundingAction`, `verifyCapitalFundingAction`, `rejectCapitalFundingAction`, `reverseCapitalFundingAction`, `registerCashAccountKindAction`, `reviseCashAccountKindAction`, `setCashAccountKindActiveAction`, `registerPaymentChannelAction`, `revisePaymentChannelAction`, `setPaymentChannelActiveAction`, `setLowBalanceThresholdAction`

Calls: `approve_expense`, `approve_reconciliation`, `approve_transfer`, `confirm_cash_receipts`, `confirm_physical_cash_return`, `open_deposit_investigation`, `record_bank_deposit`, `record_capital_funding`, `record_expense`, `record_other_income`, `record_transfer`, `register_cash_account_kind`, `register_payment_channel`, `reject_capital_funding`, `reject_expense`, `reject_reconciliation`, `reject_transfer`, `reverse_bank_clearance`, `reverse_capital_funding`, `reverse_expense`, `reverse_other_income`, `reverse_transfer`, `revise_cash_account_kind`, `revise_payment_channel`, `set_cash_account_kind_active`, `set_low_balance_threshold`, `set_payment_channel_active`, `submit_reconciliation`, `verify_bank_deposit`, `verify_capital_funding`


### `lib/guarantors/actions.ts`  ·  385 lines

Actions: `createGuarantorAction`, `updateGuarantorAction`, `linkGuarantorAction`, `detachGuarantorAction`


### `lib/loans/actions.ts`  ·  621 lines

Actions: `createLoanAction`, `createLoanAndRedirect`, `updateLoanDraftAction`, `submitLoanAction`, `approveLoanAction`, `returnLoanToDraftAction`, `disburseLoanAction`, `rejectLoanAction`, `cancelLoanAction`

Calls: `approve_loan`, `cancel_loan`, `disburse_loan`, `reject_loan`


### `lib/loans/application-actions.ts`  ·  658 lines

Actions: `saveSalaryDetailsAction`, `saveBusinessDetailsAction`, `attachClientGuarantorAction`, `attachExternalGuarantorAction`, `removeLoanGuarantorAction`, `recordGuarantorConsentAction`, `uploadLoanDocumentAction`, `removeLoanDocumentAction`


### `lib/meetings/actions.ts`  ·  582 lines

Actions: `scheduleMeetingAction`, `rescheduleMeetingAction`, `cancelMeetingAction`, `markAttendanceAction`, `recordMinutesAction`, `finaliseMinutesAction`, `addActionItemAction`, `updateActionItemAction`

Calls: `add_meeting_action_item`, `cancel_membership_meeting`, `finalise_meeting_minutes`, `mark_meeting_attendance`, `record_meeting_minutes`, `reschedule_membership_meeting`, `schedule_membership_meeting`, `update_meeting_action_item`


### `lib/member-loans/actions.ts`  ·  223 lines

Actions: `createMemberLoanApplicationAction`

Calls: `assess_member_loan_eligibility`


### `lib/membership/actions.ts`  ·  741 lines

Actions: `mintEnrolmentKey`, `enrolMemberAction`, `recordMembershipFeeAction`, `reverseMembershipFeeAction`, `recordConsentAction`, `issueConsentCodeAction`, `redeemConsentCodeAction`, `issueMembershipCardAction`

Calls: `accept_membership_policy_version`, `enrol_member`, `issue_membership_card`, `issue_membership_consent_code`, `record_membership_fee`, `redeem_membership_consent_code`, `reverse_membership_fee`


### `lib/membership/settings-actions.ts`  ·  498 lines

Actions: `saveGeneralMembershipSettingsAction`, `saveSavingsSettingsAction`, `saveMemberLendingSettingsAction`, `saveBenefitSettingsAction`, `saveProfitSharingSettingsAction`

Calls: `save_member_lending_settings`, `save_membership_availability`, `save_membership_benefit_settings`, `save_membership_general_settings`, `save_membership_savings_settings`, `save_profit_sharing_settings`, `set_monthly_repayment_convention`


### `lib/notifications/actions.ts`  ·  91 lines

Actions: `markNotificationsReadAction`

Calls: `mark_notifications_read`


### `lib/payments/actions.ts`  ·  233 lines

Actions: `mintIdempotencyKey`, `recordPaymentAction`, `reversePaymentAction`

Calls: `post_payment`, `reverse_payment`


### `lib/policy-update/actions.ts`  ·  191 lines

Actions: `policyUpdateAction`

Calls: `accept_membership_policy_version`, `assess_meeting_fines`, `begin_membership_policy_transition`, `cancel_meeting_fine`, `carry_forward_unpaid_installments`, `complete_membership_policy_transition`, `post_meeting_fine_payment`, `record_death_confirmation`, `record_draft_policy_timing`, `record_meeting_absence_notice`, `reverse_meeting_fine_payment`, `review_meeting_absence_notice`, `transition_membership_to_policy`


### `lib/products/actions.ts`  ·  480 lines

Actions: `createLoanProductAction`, `updateLoanProductAction`, `setLoanProductStatusAction`, `setDefaultLoanProductAction`


### `lib/recovery/actions.ts`  ·  548 lines

Actions: `recordCollateralAction`, `updateCollateralAction`, `removeCollateralAction`, `releaseCollateralAction`, `realiseCollateralAction`, `releaseGuarantorAction`, `recordRecoveryActionAction`, `correctRecoveryActionAction`

Calls: `release_loan_guarantor`


### `lib/savings/actions.ts`  ·  597 lines

Actions: `mintSavingsKey`, `openSavingsAccountAction`, `recordSavingsDepositAction`, `requestWithdrawalAction`, `decideWithdrawalAction`, `postWithdrawalAction`, `cancelWithdrawalAction`, `reverseSavingsTransactionAction`

Calls: `cancel_savings_withdrawal`, `decide_savings_withdrawal`, `open_savings_account`, `post_savings_deposit`, `post_savings_withdrawal`, `request_savings_withdrawal`, `reverse_savings_transaction`


### `lib/settings/actions.ts`  ·  300 lines

Actions: `updateCompanyIdentityAction`, `updateLendingRulesAction`, `updateFinanceSettingsAction`


## Read modules (229 query functions across 28 modules)

`lib/data/*` holds every read. Server-only, typed against `Database`, and subject to Row Level Security like any other caller.


### `lib/data/agency.ts`  ·  2325 lines, 41 queries

Reads: `agency_account_operators`, `agency_agent_account_register`, `agency_cash_banking_register`, `agency_cash_reconciliation_register`, `agency_commission_by_line`, `agency_commission_daily`, `agency_commission_monthly`, `agency_commission_reconciliation_register`, `agency_commission_settlement_register`, `agency_commission_summary`, `agency_daily_cash_movement`, `agency_end_of_day_exceptions`, `agency_float_balances`, `agency_float_reconciliation_register`, `agency_float_trade_register`, `agency_mobile_money_consolidated`, `agency_mobile_money_dashboard`, `agency_payable_settlement_register`, `agency_payable_summary`, `agency_provider_categories`, `agency_provider_category_history`, `agency_provider_category_register`, `agency_provider_float_accounts`, `agency_provider_readiness`, `agency_service_providers`, `agency_transaction_history`, `agency_transaction_types`, `agency_variance_report`, `branches`, `ledger_accounts`, `profiles`

Calls: `agency_agent_line_obligations`


### `lib/data/audit.ts`  ·  163 lines, 2 queries

Reads: `audit_log`


### `lib/data/benefits.ts`  ·  1411 lines, 18 queries

Reads: `beneficiary_relationships`, `benefit_assessment_snapshots`, `benefit_claim_documents`, `benefit_claim_portal_view`, `benefit_claim_register`, `benefit_document_kinds`, `benefit_payment_register`, `member_beneficiary_identities`, `member_beneficiary_register`

Calls: `benefit_claim_eligibility`, `benefit_expense_by_type`, `benefit_summary`


### `lib/data/clients.ts`  ·  388 lines, 5 queries

Reads: `client_identities`, `client_remarks`, `clients`


### `lib/data/collections.ts`  ·  301 lines, 1 queries

Reads: `payment_register`


### `lib/data/company.ts`  ·  364 lines, 0 queries

Reads: `company_identity`, `company_settings`


### `lib/data/dashboard.ts`  ·  1140 lines, 11 queries

Reads: `collections_today`, `dashboard_collection_by_method`, `dashboard_collection_summary`, `dashboard_portfolio_summary`, `loan_installment_coverage`, `loan_penalties`, `loan_portfolio_report`, `loan_recovery_status`, `loans`, `payment_register`


### `lib/data/delinquency.ts`  ·  428 lines, 5 queries

Reads: `clients`, `loan_delinquency`, `loan_penalty_coverage`


### `lib/data/finance.ts`  ·  1563 lines, 25 queries

Reads: `bank_deposits`, `branch_cash_position`, `branch_liquidity`, `capital_funding_register`, `cash_account_availability`, `cash_account_kind_register`, `cash_account_kinds`, `cash_receipt_confirmations`, `expense_register`, `finance_low_balance_thresholds`, `finance_settings`, `general_ledger`, `income_register`, `ledger_account_balances`, `ledger_accounts`, `payment_channel_register`, `payment_registry_history`, `reconciliation_register`, `role_permissions`, `transfer_register`, `trial_balance`, `user_roles`


### `lib/data/guarantors.ts`  ·  338 lines, 5 queries

Reads: `client_guarantors`, `guarantor_identities`, `guarantors`


### `lib/data/loan-application.ts`  ·  546 lines, 7 queries

Reads: `guarantor_consent_terms`, `loan_application_profile`, `loan_documents`, `loan_guarantor_evidence`, `loan_guarantor_register`, `loan_workflow_register`

Calls: `guarantor_candidates`


### `lib/data/loan-form.ts`  ·  167 lines, 1 queries

Reads: `business_settings`, `clients`, `loan_product_catalogue`, `loans`, `repayment_frequencies`


### `lib/data/loans.ts`  ·  574 lines, 9 queries

Reads: `loan_client_snapshots`, `loan_guarantor_snapshots`, `loan_identity_snapshots`, `loan_periods`, `loan_workflow_register`, `loans`

Calls: `calculate_loan_breakdown`, `validate_loan_for_approval`


### `lib/data/meetings.ts`  ·  644 lines, 9 queries

Reads: `meeting_action_items`, `meeting_attendance_corrections`, `meeting_attendance_register`, `membership_meeting_register`, `membership_register`, `profiles`


### `lib/data/member-loans.ts`  ·  752 lines, 10 queries

Reads: `loan_products`, `member_loan_eligibility`, `member_loan_register`, `membership_policy_versions`, `repayment_frequencies`

Calls: `assess_member_loan_eligibility`, `business_date`, `member_loan_interest`, `member_loan_summary`


### `lib/data/membership-settings.ts`  ·  238 lines, 5 queries

Reads: `repayment_frequencies`

Calls: `membership_activity_readiness`, `membership_settings_effects`


### `lib/data/membership.ts`  ·  696 lines, 8 queries

Reads: `membership_policy_versions`, `membership_register`, `membership_status_history`

Calls: `membership_terms_baseline`


### `lib/data/notifications.ts`  ·  254 lines, 2 queries

Reads: `notification_feed`, `notification_summary`


### `lib/data/payments.ts`  ·  590 lines, 8 queries

Reads: `loan_balances`, `loan_obligations`, `loan_payments`, `payment_allocations`, `payment_collection_totals`


### `lib/data/policy-update.ts`  ·  63 lines, 4 queries

Reads: `loan_collection_schedule`, `meeting_absence_notice_register`, `meeting_fine_register`

Calls: `business_now`, `member_benefit_position`, `member_savings_position`


### `lib/data/portal.ts`  ·  175 lines, 0 queries

Reads: `clients`, `membership_register`, `savings_accounts`


### `lib/data/products.ts`  ·  236 lines, 5 queries

Reads: `branches`, `loan_product_catalogue`, `repayment_frequencies`


### `lib/data/reports.ts`  ·  1402 lines, 9 queries

Reads: `client_remarks`, `clients`, `loan_installment_coverage`, `loan_penalty_coverage`, `loan_portfolio_report`, `payment_register`


### `lib/data/savings.ts`  ·  1033 lines, 17 queries

Reads: `member_savings_contributions`, `membership_cards`, `membership_fee_receipts`, `membership_terms_acceptances`, `savings_account_register`, `savings_withdrawal_requests`

Calls: `client_has_live_loan`, `member_savings_qualification`, `savings_statement`, `savings_summary`, `witness_candidates`


### `lib/data/schedules.ts`  ·  276 lines, 4 queries

Reads: `loan_installments`, `loan_schedules`


### `lib/data/security.ts`  ·  1304 lines, 14 queries

Reads: `guarantor_exposure`, `loan_aging`, `loan_collateral_register`, `loan_recovery_register`, `loan_recovery_status`, `portfolio_at_risk`


### `lib/data/settings.ts`  ·  251 lines, 1 queries

Reads: `branches`, `business_settings`, `company_settings`, `reference_sequences`, `repayment_frequencies`

Calls: `settings_reference_sequences`


### `lib/data/users.ts`  ·  182 lines, 3 queries

Reads: `profiles`, `roles`

Calls: `current_user_max_rank`


## Components (226 files in 26 folders; 112 are `'use client'`, 114 render on the server)

| Folder | Files | Client components |
| --- | --- | --- |
| `components/agency` | 24 | 15 |
| `components/audit` | 1 | 0 |
| `components/auth` | 3 | 3 |
| `components/benefits` | 21 | 12 |
| `components/brand` | 2 | 0 |
| `components/charts` | 1 | 0 |
| `components/clients` | 13 | 9 |
| `components/dashboard` | 11 | 0 |
| `components/delinquency` | 9 | 3 |
| `components/finance` | 14 | 8 |
| `components/guarantors` | 4 | 4 |
| `components/layout` | 9 | 4 |
| `components/loans` | 16 | 10 |
| `components/meetings` | 7 | 6 |
| `components/member-loans` | 8 | 3 |
| `components/membership` | 8 | 3 |
| `components/notifications` | 2 | 1 |
| `components/payments` | 9 | 4 |
| `components/policy-update` | 6 | 1 |
| `components/portal` | 4 | 0 |
| `components/pwa` | 2 | 2 |
| `components/reports` | 12 | 3 |
| `components/savings` | 10 | 5 |
| `components/settings` | 4 | 4 |
| `components/ui` | 22 | 9 |
| `components/users` | 4 | 3 |

### Shared primitives — `components/ui`

`alert.tsx`, `badge.tsx`, `button.tsx`, `card.tsx`, `data-table.tsx`, `data-value.tsx`, `field.tsx`, `focus-on-appear.tsx`, `form-values.ts`, `info-hint.tsx`, `input.tsx`, `label.tsx`, `link-pending.tsx`, `money.tsx`, `page-header.tsx`, `password-input.tsx`, `register.tsx`, `retry-button.tsx`, `row-link.tsx`, `section-tabs.tsx`, `spinner.tsx`, `states.tsx`


## Domain and validation layers


### `lib/domain` (30 modules)

`agency.ts`, `audit-changes.ts`, `audit.ts`, `benefits.ts`, `client.ts`, `datetime.ts`, `debt-views.ts`, `delinquency.ts`, `finance.ts`, `guarantor.ts`, `loan-product.ts`, `loan.ts`, `meetings.ts`, `member-loan.ts`, `membership-settings.ts`, `membership.ts`, `money.ts`, `notification.ts`, `payment.ts`, `phone.ts`, `portal-notices.ts`, `rate.ts`, `reference.ts`, `repayment-schedule.ts`, `reporting.ts`, `risk.ts`, `savings.ts`, `security.ts`, `status.ts`, `trial-balance.ts`


### `lib/validation` (24 modules)

`agency.ts`, `auth.ts`, `benefits.ts`, `client.ts`, `common.ts`, `finance.ts`, `index.ts`, `loan-application.ts`, `loan-product.ts`, `loan.ts`, `meetings.ts`, `member-loan.ts`, `membership-policy.ts`, `membership-settings.ts`, `membership.ts`, `notification.ts`, `payment-registry.ts`, `payment.ts`, `policy-update.ts`, `profile.ts`, `savings.ts`, `security.ts`, `settings.ts`, `validate.ts`


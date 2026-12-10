# Polytos — final route matrix

234 page URL identities (133 original + 101 dedicated submodules), plus 12 original export handlers. Every generated route names an existing original page; dynamic parameter names and source layouts are retained. Original permissions are resolved through the original base path; page-level additional checks remain unchanged.

The inventory is not proof of completed transactions. Browser states below reflect only supplied evidence; `not checked` means no result, not a pass. Three original identities are compatibility aliases.

| Route | Kind | Module/title | Original page | Original destination | Permission | Desktop | Mobile |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `/account` | page | account | `src/app/(app)/account/page.tsx` | `/account` | `original source guard` | ok | ok |
| `/account/password` | page | account | `src/app/(app)/account/password/page.tsx` | `/account/password` | `original source guard` | ok | ok |
| `/agency/accounts/:accountId` | page | agency | `src/app/(app)/agency/accounts/[accountId]/page.tsx` | `/agency/accounts/:accountId` | `original source guard` | not checked | missing-record handled |
| `/agency/banking/accounts` | page | agency | `src/app/(app)/agency/banking/accounts/page.tsx` | `/agency/banking/accounts` | `original source guard` | ok | ok |
| `/agency/banking` | page | agency | `src/app/(app)/agency/banking/page.tsx` | `/agency/banking` | `original source guard` | ok | ok |
| `/agency/cash-banking` | page | agency | `src/app/(app)/agency/cash-banking/page.tsx` | `/agency/cash-banking` | `original source guard` | ok | ok |
| `/agency/categories` | page | agency | `src/app/(app)/agency/categories/page.tsx` | `/agency/categories` | `original source guard` | ok | ok |
| `/agency/commission` | page | agency | `src/app/(app)/agency/commission/page.tsx` | `/agency/commission` | `original source guard` | ok | ok |
| `/agency/exceptions` | page | agency | `src/app/(app)/agency/exceptions/page.tsx` | `/agency/exceptions` | `original source guard` | ok | ok |
| `/agency/float` | page | agency | `src/app/(app)/agency/float/page.tsx` | `/agency/float` | `original source guard` | ok | ok |
| `/agency/float/replenish` | page | agency | `src/app/(app)/agency/float/replenish/page.tsx` | `/agency/float/replenish` | `original source guard` | ok | ok |
| `/agency/history/:transactionId` | page | agency | `src/app/(app)/agency/history/[transactionId]/page.tsx` | `/agency/history/:transactionId` | `original source guard` | not checked | missing-record handled |
| `/agency/history` | page | agency | `src/app/(app)/agency/history/page.tsx` | `/agency/history` | `original source guard` | ok | ok |
| `/agency/lines` | page | agency | `src/app/(app)/agency/lines/page.tsx` | `/agency/lines` | `original source guard` | ok | ok |
| `/agency/money/:providerCode/commission` | page | agency | `src/app/(app)/agency/money/[providerCode]/commission/page.tsx` | `/agency/money/:providerCode/commission` | `original source guard` | not checked | missing-record handled |
| `/agency/money/:providerCode` | page | agency | `src/app/(app)/agency/money/[providerCode]/page.tsx` | `/agency/money/:providerCode` | `original source guard` | not checked | missing-record handled |
| `/agency/money/:providerCode/statements` | page | agency | `src/app/(app)/agency/money/[providerCode]/statements/page.tsx` | `/agency/money/:providerCode/statements` | `original source guard` | not checked | missing-record handled |
| `/agency/money` | page | agency | `src/app/(app)/agency/money/page.tsx` | `/agency/money` | `original source guard` | ok | ok |
| `/agency` | page | agency | `src/app/(app)/agency/page.tsx` | `/agency` | `original source guard` | ok | ok |
| `/agency/payables` | page | agency | `src/app/(app)/agency/payables/page.tsx` | `/agency/payables` | `original source guard` | ok | ok |
| `/agency/pending` | page | agency | `src/app/(app)/agency/pending/page.tsx` | `/agency/pending` | `original source guard` | ok | ok |
| `/agency/providers` | page | agency | `src/app/(app)/agency/providers/page.tsx` | `/agency/providers` | `original source guard` | ok | ok |
| `/agency/reconciliation/cash` | page | agency | `src/app/(app)/agency/reconciliation/cash/page.tsx` | `/agency/reconciliation/cash` | `original source guard` | ok | ok |
| `/agency/reconciliation/float` | page | agency | `src/app/(app)/agency/reconciliation/float/page.tsx` | `/agency/reconciliation/float` | `original source guard` | ok | ok |
| `/agency/record` | page | agency | `src/app/(app)/agency/record/page.tsx` | `/agency/record` | `original source guard` | ok | ok |
| `/agency/reports` | page | agency | `src/app/(app)/agency/reports/page.tsx` | `/agency/reports` | `original source guard` | ok | ok |
| `/agency/staffing` | page | agency | `src/app/(app)/agency/staffing/page.tsx` | `/agency/staffing` | `original source guard` | ok | ok |
| `/agency/transfers` | page | agency | `src/app/(app)/agency/transfers/page.tsx` | `/agency/transfers` | `original source guard` | ok | ok |
| `/audit` | page | audit | `src/app/(app)/audit/page.tsx` | `/audit` | `original source guard` | ok | ok |
| `/beneficiaries/:beneficiaryId` | page | beneficiaries | `src/app/(app)/beneficiaries/[beneficiaryId]/page.tsx` | `/beneficiaries/:beneficiaryId` | `original source guard` | not checked | missing-record handled |
| `/beneficiaries/new` | page | beneficiaries | `src/app/(app)/beneficiaries/new/page.tsx` | `/beneficiaries/new` | `original source guard` | ok | ok |
| `/beneficiaries` | page | beneficiaries | `src/app/(app)/beneficiaries/page.tsx` | `/beneficiaries` | `original source guard` | ok | ok |
| `/benefits/approvals` | page | benefits | `src/app/(app)/benefits/approvals/page.tsx` | `/benefits/approvals` | `original source guard` | ok | ok |
| `/benefits/claims/:claimId` | page | benefits | `src/app/(app)/benefits/claims/[claimId]/page.tsx` | `/benefits/claims/:claimId` | `original source guard` | not checked | missing-record handled |
| `/benefits/claims/new` | page | benefits | `src/app/(app)/benefits/claims/new/page.tsx` | `/benefits/claims/new` | `original source guard` | ok | ok |
| `/benefits/claims` | page | benefits | `src/app/(app)/benefits/claims/page.tsx` | `/benefits/claims` | `original source guard` | ok | ok |
| `/benefits` | page | benefits | `src/app/(app)/benefits/page.tsx` | `/benefits` | `original source guard` | ok | ok |
| `/benefits/payments` | page | benefits | `src/app/(app)/benefits/payments/page.tsx` | `/benefits/payments` | `original source guard` | ok | ok |
| `/benefits/reports` | page | benefits | `src/app/(app)/benefits/reports/page.tsx` | `/benefits/reports` | `original source guard` | ok | ok |
| `/clients/:clientId/edit` | page | clients | `src/app/(app)/clients/[clientId]/edit/page.tsx` | `/clients/:clientId/edit` | `original source guard` | not checked | missing-record handled |
| `/clients/:clientId` | page | clients | `src/app/(app)/clients/[clientId]/page.tsx` | `/clients/:clientId` | `original source guard` | not checked | missing-record handled |
| `/clients/new` | page | clients | `src/app/(app)/clients/new/page.tsx` | `/clients/new` | `original source guard` | ok | ok |
| `/clients` | page | clients | `src/app/(app)/clients/page.tsx` | `/clients` | `original source guard` | ok | ok |
| `/finance/capital` | page | finance | `src/app/(app)/finance/capital/page.tsx` | `/finance/capital` | `original source guard` | ok | ok |
| `/finance/deposits` | page | finance | `src/app/(app)/finance/deposits/page.tsx` | `/finance/deposits` | `original source guard` | ok | ok |
| `/finance/expenses/new` | page | finance | `src/app/(app)/finance/expenses/new/page.tsx` | `/finance/expenses/new` | `original source guard` | ok | ok |
| `/finance/expenses` | page | finance | `src/app/(app)/finance/expenses/page.tsx` | `/finance/expenses` | `original source guard` | ok | ok |
| `/finance/income/new` | page | finance | `src/app/(app)/finance/income/new/page.tsx` | `/finance/income/new` | `original source guard` | ok | ok |
| `/finance/income` | page | finance | `src/app/(app)/finance/income/page.tsx` | `/finance/income` | `original source guard` | ok | ok |
| `/finance/ledger` | page | finance | `src/app/(app)/finance/ledger/page.tsx` | `/finance/ledger` | `original source guard` | ok | ok |
| `/finance` | page | finance | `src/app/(app)/finance/page.tsx` | `/finance` | `original source guard` | ok | ok |
| `/finance/receipts` | page | finance | `src/app/(app)/finance/receipts/page.tsx` | `/finance/receipts` | `original source guard` | ok | ok |
| `/finance/reconciliation/new` | page | finance | `src/app/(app)/finance/reconciliation/new/page.tsx` | `/finance/reconciliation/new` | `original source guard` | ok | ok |
| `/finance/reconciliation` | page | finance | `src/app/(app)/finance/reconciliation/page.tsx` | `/finance/reconciliation` | `original source guard` | ok | ok |
| `/finance/transfers/new` | page | finance | `src/app/(app)/finance/transfers/new/page.tsx` | `/finance/transfers/new` | `original source guard` | ok | ok |
| `/finance/transfers` | page | finance | `src/app/(app)/finance/transfers/page.tsx` | `/finance/transfers` | `original source guard` | ok | ok |
| `/finance/trial-balance` | page | finance | `src/app/(app)/finance/trial-balance/page.tsx` | `/finance/trial-balance` | `original source guard` | ok | ok |
| `/guarantors/:guarantorId/edit` | page | guarantors | `src/app/(app)/guarantors/[guarantorId]/edit/page.tsx` | `/guarantors/:guarantorId/edit` | `original source guard` | not checked | missing-record handled |
| `/guarantors/:guarantorId` | page | guarantors | `src/app/(app)/guarantors/[guarantorId]/page.tsx` | `/guarantors/:guarantorId` | `original source guard` | not checked | missing-record handled |
| `/guarantors/new` | page | guarantors | `src/app/(app)/guarantors/new/page.tsx` | `/guarantors/new` | `original source guard` | ok | ok |
| `/guarantors` | page | guarantors | `src/app/(app)/guarantors/page.tsx` | `/guarantors` | `original source guard` | ok | ok |
| `/guarantors/register` | page | guarantors | `src/app/(app)/guarantors/register/page.tsx` | `/guarantors/register` | `original source guard` | ok | ok |
| `/loans/:loanId/application` | page | loans | `src/app/(app)/loans/[loanId]/application/page.tsx` | `/loans/:loanId/application` | `original source guard` | not checked | missing-record handled |
| `/loans/:loanId/edit` | page | loans | `src/app/(app)/loans/[loanId]/edit/page.tsx` | `/loans/:loanId/edit` | `original source guard` | not checked | missing-record handled |
| `/loans/:loanId` | page | loans | `src/app/(app)/loans/[loanId]/page.tsx` | `/loans/:loanId` | `original source guard` | not checked | missing-record handled |
| `/loans/:loanId/statement` | page | loans | `src/app/(app)/loans/[loanId]/statement/page.tsx` | `/loans/:loanId/statement` | `original source guard` | not checked | missing-record handled |
| `/loans/by-product` | page | loans | `src/app/(app)/loans/by-product/page.tsx` | `/loans/by-product` | `original source guard` | ok | ok |
| `/loans/new` | page | loans | `src/app/(app)/loans/new/page.tsx` | `/loans/new` | `original source guard` | ok | ok |
| `/loans` | page | loans | `src/app/(app)/loans/page.tsx` | `/loans` | `original source guard` | ok | ok |
| `/meetings/:meetingId` | page | meetings | `src/app/(app)/meetings/[meetingId]/page.tsx` | `/meetings/:meetingId` | `original source guard` | not checked | missing-record handled |
| `/meetings/actions/:recordId` | page | meetings | `src/app/(app)/meetings/actions/[recordId]/page.tsx` | `/meetings/actions/:recordId` | `original source guard` | not checked | missing-record handled |
| `/meetings/fines/:fineId` | page | meetings | `src/app/(app)/meetings/fines/[fineId]/page.tsx` | `/meetings/fines/:fineId` | `original source guard` | not checked | missing-record handled |
| `/meetings/fines` | page | meetings | `src/app/(app)/meetings/fines/page.tsx` | `/meetings/fines` | `original source guard` | ok | ok |
| `/meetings/new` | page | meetings | `src/app/(app)/meetings/new/page.tsx` | `/meetings/new` | `original source guard` | ok | ok |
| `/meetings/notices/:recordId` | page | meetings | `src/app/(app)/meetings/notices/[recordId]/page.tsx` | `/meetings/notices/:recordId` | `original source guard` | not checked | missing-record handled |
| `/meetings` | page | meetings | `src/app/(app)/meetings/page.tsx` | `/meetings` | `original source guard` | ok | ok |
| `/member-loans/new` | page | member-loans | `src/app/(app)/member-loans/new/page.tsx` | `/member-loans/new` | `original source guard` | ok | ok |
| `/member-loans` | page | member-loans | `src/app/(app)/member-loans/page.tsx` | `/member-loans` | `original source guard` | ok | ok |
| `/membership/:membershipId` | page | membership | `src/app/(app)/membership/[membershipId]/page.tsx` | `/membership/:membershipId` | `original source guard` | not checked | missing-record handled |
| `/membership/enrol` | page | membership | `src/app/(app)/membership/enrol/page.tsx` | `/membership/enrol` | `original source guard` | ok | ok |
| `/membership` | page | membership | `src/app/(app)/membership/page.tsx` | `/membership` | `original source guard` | ok | ok |
| `/membership/policies/:policyId` | page | membership | `src/app/(app)/membership/policies/[policyId]/page.tsx` | `/membership/policies/:policyId` | `original source guard` | not checked | missing-record handled |
| `/membership/policies/new` | page | membership | `src/app/(app)/membership/policies/new/page.tsx` | `/membership/policies/new` | `original source guard` | ok | ok |
| `/membership/policies` | page | membership | `src/app/(app)/membership/policies/page.tsx` | `/membership/policies` | `original source guard` | ok | ok |
| `/membership/policies/transitions` | page | membership | `src/app/(app)/membership/policies/transitions/page.tsx` | `/membership/policies/transitions` | `original source guard` | ok | ok |
| `/membership/settings` | page | membership | `src/app/(app)/membership/settings/page.tsx` | `/membership/settings` | `original source guard` | ok | ok |
| `/no-access` | page | no-access | `src/app/(app)/no-access/page.tsx` | `/no-access` | `original source guard` | ok | ok |
| `/notifications` | page | notifications | `src/app/(app)/notifications/page.tsx` | `/notifications` | `original source guard` | ok | ok |
| `/overdue` | page | overdue | `src/app/(app)/overdue/page.tsx` | `/overdue` | `original source guard` | ok | ok |
| `/` | page | Dashboard | `src/app/(app)/page.tsx` | `/` | `original source guard` | ok | ok |
| `/payments/:paymentId` | page | payments | `src/app/(app)/payments/[paymentId]/page.tsx` | `/payments/:paymentId` | `original source guard` | not checked | missing-record handled |
| `/payments/new` | page | payments | `src/app/(app)/payments/new/page.tsx` | `/payments/new` | `original source guard` | ok | ok |
| `/payments` | page | payments | `src/app/(app)/payments/page.tsx` | `/payments` | `original source guard` | ok | ok |
| `/payments/summary` | page | payments | `src/app/(app)/payments/summary/page.tsx` | `/payments/summary` | `original source guard` | ok | ok |
| `/recovery` | page | recovery | `src/app/(app)/recovery/page.tsx` | `/recovery` | `original source guard` | ok | ok |
| `/reports/aging` | page | reports | `src/app/(app)/reports/aging/page.tsx` | `/reports/aging` | `original source guard` | ok | ok |
| `/reports/arrears` | page | reports | `src/app/(app)/reports/arrears/page.tsx` | `/reports/arrears` | `original source guard` | ok | ok |
| `/reports/clients` | page | reports | `src/app/(app)/reports/clients/page.tsx` | `/reports/clients` | `original source guard` | ok | ok |
| `/reports/collateral` | page | reports | `src/app/(app)/reports/collateral/page.tsx` | `/reports/collateral` | `original source guard` | ok | ok |
| `/reports/collections` | page | reports | `src/app/(app)/reports/collections/page.tsx` | `/reports/collections` | `original source guard` | ok | ok |
| `/reports/grace` | page | reports | `src/app/(app)/reports/grace/page.tsx` | `/reports/grace` | `original source guard` | ok | ok |
| `/reports/guarantors` | page | reports | `src/app/(app)/reports/guarantors/page.tsx` | `/reports/guarantors` | `original source guard` | ok | ok |
| `/reports/loans` | page | reports | `src/app/(app)/reports/loans/page.tsx` | `/reports/loans` | `original source guard` | ok | ok |
| `/reports` | page | reports | `src/app/(app)/reports/page.tsx` | `/reports` | `original source guard` | ok | ok |
| `/reports/penalties` | page | reports | `src/app/(app)/reports/penalties/page.tsx` | `/reports/penalties` | `original source guard` | ok | ok |
| `/reports/recovery` | page | reports | `src/app/(app)/reports/recovery/page.tsx` | `/reports/recovery` | `original source guard` | ok | ok |
| `/savings/:savingsAccountId/deposit` | page | savings | `src/app/(app)/savings/[savingsAccountId]/deposit/page.tsx` | `/savings/:savingsAccountId/deposit` | `original source guard` | not checked | missing-record handled |
| `/savings/:savingsAccountId` | page | savings | `src/app/(app)/savings/[savingsAccountId]/page.tsx` | `/savings/:savingsAccountId` | `original source guard` | not checked | missing-record handled |
| `/savings/:savingsAccountId/statement` | page | savings | `src/app/(app)/savings/[savingsAccountId]/statement/page.tsx` | `/savings/:savingsAccountId/statement` | `original source guard` | not checked | missing-record handled |
| `/savings/:savingsAccountId/withdraw` | page | savings | `src/app/(app)/savings/[savingsAccountId]/withdraw/page.tsx` | `/savings/:savingsAccountId/withdraw` | `original source guard` | not checked | missing-record handled |
| `/savings` | page | savings | `src/app/(app)/savings/page.tsx` | `/savings` | `original source guard` | ok | ok |
| `/savings/withdrawals/:requestId` | page | savings | `src/app/(app)/savings/withdrawals/[requestId]/page.tsx` | `/savings/withdrawals/:requestId` | `original source guard` | not checked | missing-record handled |
| `/savings/withdrawals` | page | savings | `src/app/(app)/savings/withdrawals/page.tsx` | `/savings/withdrawals` | `original source guard` | ok | ok |
| `/settings` | page | settings | `src/app/(app)/settings/page.tsx` | `/settings` | `original source guard` | ok | ok |
| `/settings/payments` | page | settings | `src/app/(app)/settings/payments/page.tsx` | `/settings/payments` | `original source guard` | ok | ok |
| `/settings/products/:productId` | page | settings | `src/app/(app)/settings/products/[productId]/page.tsx` | `/settings/products/:productId` | `original source guard` | not checked | missing-record handled |
| `/settings/products/new` | page | settings | `src/app/(app)/settings/products/new/page.tsx` | `/settings/products/new` | `original source guard` | ok | ok |
| `/settings/products` | page | settings | `src/app/(app)/settings/products/page.tsx` | `/settings/products` | `original source guard` | ok | ok |
| `/users/:profileId` | page | users | `src/app/(app)/users/[profileId]/page.tsx` | `/users/:profileId` | `original source guard` | not checked | missing-record handled |
| `/users/new` | page | users | `src/app/(app)/users/new/page.tsx` | `/users/new` | `original source guard` | ok | ok |
| `/users` | page | users | `src/app/(app)/users/page.tsx` | `/users` | `original source guard` | ok | ok |
| `/login` | page | login | `src/app/(auth)/login/page.tsx` | `/login` | `original source guard` | ok | ok |
| `/portal/benefits` | page | portal | `src/app/(portal)/portal/benefits/page.tsx` | `/portal/benefits` | `original source guard` | ok | ok |
| `/portal/loans/:loanId` | page | portal | `src/app/(portal)/portal/loans/[loanId]/page.tsx` | `/portal/loans/:loanId` | `original source guard` | not checked | missing-record handled |
| `/portal/loans` | page | portal | `src/app/(portal)/portal/loans/page.tsx` | `/portal/loans` | `original source guard` | ok | ok |
| `/portal/membership` | page | portal | `src/app/(portal)/portal/membership/page.tsx` | `/portal/membership` | `original source guard` | ok | ok |
| `/portal/notifications` | page | portal | `src/app/(portal)/portal/notifications/page.tsx` | `/portal/notifications` | `original source guard` | ok | ok |
| `/portal` | page | portal | `src/app/(portal)/portal/page.tsx` | `/portal` | `original source guard` | ok | ok |
| `/portal/profile` | page | portal | `src/app/(portal)/portal/profile/page.tsx` | `/portal/profile` | `original source guard` | ok | ok |
| `/portal/repayments` | page | portal | `src/app/(portal)/portal/repayments/page.tsx` | `/portal/repayments` | `original source guard` | ok | ok |
| `/portal/savings` | page | portal | `src/app/(portal)/portal/savings/page.tsx` | `/portal/savings` | `original source guard` | ok | ok |
| `/portal/statements` | page | portal | `src/app/(portal)/portal/statements/page.tsx` | `/portal/statements` | `original source guard` | ok | ok |
| `/offline` | page | offline | `src/app/offline/page.tsx` | `/offline` | `original source guard` | ok | ok |
| `/clients/active` | submodule | Clients / Active Clients | `src/app/(app)/clients/page.tsx` | `/clients?status=active` | `clients:view` | ok | ok |
| `/clients/inactive` | submodule | Clients / Inactive Clients | `src/app/(app)/clients/page.tsx` | `/clients?status=inactive` | `clients:view` | ok | ok |
| `/clients/suspended` | submodule | Clients / Suspended Clients | `src/app/(app)/clients/page.tsx` | `/clients?status=suspended` | `clients:view` | ok | ok |
| `/clients/blacklisted` | submodule | Clients / Blacklisted Clients | `src/app/(app)/clients/page.tsx` | `/clients?status=blacklisted` | `clients:view` | ok | ok |
| `/audit/clients-history` | submodule | Clients / Client History | `src/app/(app)/audit/page.tsx` | `/audit?entity=client` | `audit:view` | ok | ok |
| `/membership/active` | submodule | Membership / Active Members | `src/app/(app)/membership/page.tsx` | `/membership?status=active` | `membership:view` | ok | ok |
| `/membership/pending` | submodule | Membership / Pending Applications | `src/app/(app)/membership/page.tsx` | `/membership?status=pending` | `membership:view` | ok | ok |
| `/membership/suspended` | submodule | Membership / Suspended Members | `src/app/(app)/membership/page.tsx` | `/membership?status=suspended` | `membership:view` | ok | ok |
| `/membership/withdrawn` | submodule | Membership / Former Members | `src/app/(app)/membership/page.tsx` | `/membership?status=withdrawn` | `membership:view` | ok | ok |
| `/audit/membership-history` | submodule | Membership / Membership History | `src/app/(app)/audit/page.tsx` | `/audit?entity=membership` | `audit:view` | ok | ok |
| `/savings/active` | submodule | Member Savings / Active Accounts | `src/app/(app)/savings/page.tsx` | `/savings?status=active` | `savings:view` | ok | ok |
| `/savings/dormant` | submodule | Member Savings / Dormant Accounts | `src/app/(app)/savings/page.tsx` | `/savings?status=dormant` | `savings:view` | ok | ok |
| `/audit/savings-history` | submodule | Member Savings / Savings History | `src/app/(app)/audit/page.tsx` | `/audit?entity=savings` | `audit:view` | ok | ok |
| `/member-loans/eligible-members` | submodule | Member Lending / Who Can Borrow | `src/app/(app)/member-loans/page.tsx` | `/member-loans?tab=members` | `member_loans:view_eligibility` | ok | ok |
| `/member-loans/loans` | submodule | Member Lending / Member Loans | `src/app/(app)/member-loans/page.tsx` | `/member-loans?tab=loans` | `member_loans:view_eligibility` | ok | ok |
| `/member-loans/qualified-members` | submodule | Member Lending / Qualified Members | `src/app/(app)/member-loans/page.tsx` | `/member-loans?tab=members&qualified=qualified` | `member_loans:view_eligibility` | ok | ok |
| `/benefits/claims/submitted` | submodule | Member Benefits / Awaiting Verification | `src/app/(app)/benefits/claims/page.tsx` | `/benefits/claims?status=submitted` | `benefits:view` | ok | ok |
| `/audit/benefits-history` | submodule | Member Benefits / Benefits History | `src/app/(app)/audit/page.tsx` | `/audit?entity=benefit_claim` | `audit:view` | ok | ok |
| `/meetings/upcoming` | submodule | Meetings / Upcoming Meetings | `src/app/(app)/meetings/page.tsx` | `/meetings?status=upcoming` | `meetings:view` | ok | ok |
| `/meetings/held` | submodule | Meetings / Past Meetings | `src/app/(app)/meetings/page.tsx` | `/meetings?status=held` | `meetings:view` | ok | ok |
| `/loans/draft` | submodule | Loan Management / Draft Applications | `src/app/(app)/loans/page.tsx` | `/loans?stage=draft` | `loans:view` | ok | ok |
| `/loans/pending-approval` | submodule | Loan Management / Pending Approval | `src/app/(app)/loans/page.tsx` | `/loans?stage=pending_approval` | `loans:view` | ok | ok |
| `/loans/approved` | submodule | Loan Management / Approved Loans | `src/app/(app)/loans/page.tsx` | `/loans?stage=approved` | `loans:view` | ok | ok |
| `/loans/awaiting-disbursement` | submodule | Loan Management / Awaiting Disbursement | `src/app/(app)/loans/page.tsx` | `/loans?stage=awaiting_disbursement` | `loans:view` | ok | ok |
| `/loans/active` | submodule | Loan Management / Active Loans | `src/app/(app)/loans/page.tsx` | `/loans?stage=active` | `loans:view` | ok | ok |
| `/loans/grace-period` | submodule | Loan Management / Grace Period | `src/app/(app)/loans/page.tsx` | `/loans?stage=grace_period` | `loans:view` | ok | ok |
| `/loans/arrears` | submodule | Loan Management / Arrears | `src/app/(app)/loans/page.tsx` | `/loans?stage=arrears` | `loans:view` | ok | ok |
| `/loans/cleared` | submodule | Loan Management / Cleared Loans | `src/app/(app)/loans/page.tsx` | `/loans?stage=cleared` | `loans:view` | ok | ok |
| `/loans/rejected` | submodule | Loan Management / Rejected | `src/app/(app)/loans/page.tsx` | `/loans?stage=rejected` | `loans:view` | ok | ok |
| `/loans/withdrawn` | submodule | Loan Management / Cancelled | `src/app/(app)/loans/page.tsx` | `/loans?stage=withdrawn` | `loans:view` | ok | ok |
| `/audit/loans-history` | submodule | Loan Management / Loan History | `src/app/(app)/audit/page.tsx` | `/audit?entity=loan` | `audit:view` | ok | ok |
| `/reports/collections/today` | submodule | Collections / Today's Collections | `src/app/(app)/reports/collections/page.tsx` | `/reports/collections?period=today` | `reports:view_operational` | ok | ok |
| `/payments/reversed` | submodule | Collections / Reversals | `src/app/(app)/payments/page.tsx` | `/payments?status=reversed` | `payments:view` | ok | ok |
| `/payments/summary/by-method` | submodule | Collections / Collections by Payment Method | `src/app/(app)/payments/summary/page.tsx` | `/payments/summary?section=method#by-method` | `payments:view` | ok | ok |
| `/payments/summary/by-staff` | submodule | Collections / Collections by Staff | `src/app/(app)/payments/summary/page.tsx` | `/payments/summary?section=staff#by-staff` | `payments:view` | ok | ok |
| `/payments/summary/by-product` | submodule | Collections / Collections by Loan Product | `src/app/(app)/payments/summary/page.tsx` | `/payments/summary?section=product#by-product` | `payments:view` | ok | ok |
| `/recovery/risk` | submodule | Debt & Security / Risk Monitoring | `src/app/(app)/recovery/page.tsx` | `/recovery?view=risk` | `recovery:view` | ok | ok |
| `/recovery/follow-ups` | submodule | Debt & Security / Follow-Ups | `src/app/(app)/recovery/page.tsx` | `/recovery?view=follow-ups` | `recovery:view` | ok | ok |
| `/recovery/promises` | submodule | Debt & Security / Promise to Pay | `src/app/(app)/recovery/page.tsx` | `/recovery?view=promises` | `recovery:view` | ok | ok |
| `/recovery/security` | submodule | Debt & Security / Collateral / Security | `src/app/(app)/recovery/page.tsx` | `/recovery?view=security` | `recovery:view` | ok | ok |
| `/agency/workspaces/banking/record` | submodule | Agency / Record Transaction | `src/app/(app)/agency/record/page.tsx` | `/agency/record?module=banking` | `agency:write` | ok | ok |
| `/agency/workspaces/banking/providers` | submodule | Agency / Register Bank | `src/app/(app)/agency/providers/page.tsx` | `/agency/providers?module=banking` | `agency:provider_registration` | ok | ok |
| `/agency/workspaces/banking/reports` | submodule | Agency / Reports | `src/app/(app)/agency/reports/page.tsx` | `/agency/reports?module=banking&scope=banking` | `agency:reports` | ok | ok |
| `/agency/workspaces/mobile-money/record` | submodule | Agency / Record Transaction | `src/app/(app)/agency/record/page.tsx` | `/agency/record?module=mobile_money` | `agency:write` | ok | ok |
| `/agency/workspaces/mobile-money/providers` | submodule | Agency / Register Line | `src/app/(app)/agency/providers/page.tsx` | `/agency/providers?module=mobile_money` | `agency:provider_registration` | ok | ok |
| `/agency/workspaces/mobile-money/reports` | submodule | Agency / Reports | `src/app/(app)/agency/reports/page.tsx` | `/agency/reports?module=mobile_money&scope=mobile_money` | `agency:reports` | ok | ok |
| `/reports/money-in` | submodule | Reports / Collections Reports | `src/app/(app)/reports/page.tsx` | `/reports?group=money-in` | `reports:view_operational` | ok | ok |
| `/reports/behind` | submodule | Reports / Arrears & Risk Reports | `src/app/(app)/reports/page.tsx` | `/reports?group=behind` | `reports:view_operational` | ok | ok |
| `/reports/book` | submodule | Reports / Loan & Client Reports | `src/app/(app)/reports/page.tsx` | `/reports?group=book` | `reports:view_operational` | ok | ok |
| `/reports/security` | submodule | Reports / Security & Guarantee Reports | `src/app/(app)/reports/page.tsx` | `/reports?group=security` | `reports:view_operational` | ok | ok |
| `/settings/branches` | submodule | Branch Network / Branches | `src/app/(app)/settings/page.tsx` | `/settings?section=branches#branches-heading` | `settings:view` | ok | ok |
| `/finance/branch-cash-position` | submodule | Branch Network / Branch Cash Position | `src/app/(app)/finance/page.tsx` | `/finance?section=cash#cash-position-heading` | `ledger:view` | ok | ok |
| `/payments/summary/by-branch` | submodule | Branch Network / Branch Performance | `src/app/(app)/payments/summary/page.tsx` | `/payments/summary?section=branch#by-branch` | `payments:view` | ok | ok |
| `/settings/lending` | submodule | Administration / Lending Rules | `src/app/(app)/settings/page.tsx` | `/settings?section=lending#rules-heading` | `settings:view` | ok | ok |
| `/settings/guarantors` | submodule | Administration / Guarantor Rules | `src/app/(app)/settings/page.tsx` | `/settings?section=guarantors#guarantors-heading` | `settings:view` | ok | ok |
| `/settings/finance` | submodule | Administration / Finance Settings | `src/app/(app)/settings/page.tsx` | `/settings?section=finance#finance-heading` | `settings:view` | ok | ok |
| `/settings/references` | submodule | Administration / Reference Numbers | `src/app/(app)/settings/page.tsx` | `/settings?section=references#references-heading` | `settings:view` | ok | ok |
| `/agency/workspaces/banking/cash-banking` | submodule | Agency / Cash banking | `src/app/(app)/agency/cash-banking/page.tsx` | `/agency/cash-banking?module=banking` | `agency:write` | ok | ok |
| `/agency/workspaces/banking/pending` | submodule | Agency / Pending verification | `src/app/(app)/agency/pending/page.tsx` | `/agency/pending?module=banking` | `agency:reports` | ok | ok |
| `/agency/workspaces/banking/history` | submodule | Agency / Transaction history | `src/app/(app)/agency/history/page.tsx` | `/agency/history?module=banking` | `agency:reports` | ok | ok |
| `/agency/workspaces/banking/float/replenish` | submodule | Agency / Float top-ups | `src/app/(app)/agency/float/replenish/page.tsx` | `/agency/float/replenish?module=banking` | `agency:settlements` | ok | ok |
| `/agency/workspaces/banking/transfers` | submodule | Agency / Account transfers | `src/app/(app)/agency/transfers/page.tsx` | `/agency/transfers?module=banking` | `agency:float_trade` | ok | ok |
| `/agency/workspaces/banking/reconciliation/cash` | submodule | Agency / Cash reconciliation | `src/app/(app)/agency/reconciliation/cash/page.tsx` | `/agency/reconciliation/cash?module=banking` | `agency:reconcile` | ok | ok |
| `/agency/workspaces/banking/reconciliation/float` | submodule | Agency / Float reconciliation | `src/app/(app)/agency/reconciliation/float/page.tsx` | `/agency/reconciliation/float?module=banking` | `agency:reconcile` | ok | ok |
| `/agency/workspaces/banking/commission` | submodule | Agency / Commissions | `src/app/(app)/agency/commission/page.tsx` | `/agency/commission?module=banking` | `agency:reports` | ok | ok |
| `/agency/workspaces/banking/payables` | submodule | Agency / Settlements | `src/app/(app)/agency/payables/page.tsx` | `/agency/payables?module=banking` | `agency:reports` | ok | ok |
| `/agency/workspaces/banking/banking/accounts` | submodule | Agency / Banks & agent accounts | `src/app/(app)/agency/banking/accounts/page.tsx` | `/agency/banking/accounts?module=banking` | `agency:reports` | ok | ok |
| `/agency/workspaces/banking/lines` | submodule | Agency / Open an agent account | `src/app/(app)/agency/lines/page.tsx` | `/agency/lines?module=banking` | `agency:providers` | ok | ok |
| `/agency/workspaces/banking/categories` | submodule | Agency / Provider categories | `src/app/(app)/agency/categories/page.tsx` | `/agency/categories?module=banking` | `agency:providers` | ok | ok |
| `/agency/workspaces/banking/staffing` | submodule | Agency / Account authorisations | `src/app/(app)/agency/staffing/page.tsx` | `/agency/staffing?module=banking` | `agency:settlements` | ok | ok |
| `/agency/workspaces/banking/banking` | submodule | Agency / Agent Banking overview | `src/app/(app)/agency/banking/page.tsx` | `/agency/banking?module=banking` | `agency:reports` | ok | ok |
| `/agency/workspaces/banking/reports/transactions` | submodule | Agency / Transaction reports | `src/app/(app)/agency/reports/page.tsx` | `/agency/reports?module=banking&scope=banking&section=transactions` | `agency:reports` | ok | ok |
| `/agency/workspaces/banking/reports/cash-float` | submodule | Agency / Cash & float reports | `src/app/(app)/agency/reports/page.tsx` | `/agency/reports?module=banking&scope=banking&section=cash-float` | `agency:reports` | ok | ok |
| `/agency/workspaces/banking/reports/commission` | submodule | Agency / Commission reports | `src/app/(app)/agency/reports/page.tsx` | `/agency/reports?module=banking&scope=banking&section=commission` | `agency:reports` | ok | ok |
| `/agency/workspaces/banking/reports/settlements` | submodule | Agency / Settlement reports | `src/app/(app)/agency/reports/page.tsx` | `/agency/reports?module=banking&scope=banking&section=settlements` | `agency:reports` | ok | ok |
| `/agency/workspaces/banking/reports/reconciliation` | submodule | Agency / Reconciliation reports | `src/app/(app)/agency/reports/page.tsx` | `/agency/reports?module=banking&scope=banking&section=reconciliation` | `agency:reports` | ok | ok |
| `/agency/workspaces/banking/reports/performance` | submodule | Agency / Agent performance | `src/app/(app)/agency/reports/page.tsx` | `/agency/reports?module=banking&scope=banking&section=performance` | `agency:reports` | ok | ok |
| `/agency/workspaces/banking/exceptions` | submodule | Agency / Audit & exception reports | `src/app/(app)/agency/exceptions/page.tsx` | `/agency/exceptions?module=banking` | `agency:reports` | ok | ok |
| `/agency/workspaces/banking/reports/export` | submodule | Agency / Export centre | `src/app/(app)/agency/reports/page.tsx` | `/agency/reports?module=banking&scope=banking&section=export` | `agency:reports` | ok | ok |
| `/agency/workspaces/mobile-money/cash-banking` | submodule | Agency / Cash banking | `src/app/(app)/agency/cash-banking/page.tsx` | `/agency/cash-banking?module=mobile_money` | `agency:write` | ok | ok |
| `/agency/workspaces/mobile-money/pending` | submodule | Agency / Pending verification | `src/app/(app)/agency/pending/page.tsx` | `/agency/pending?module=mobile_money` | `agency:reports` | ok | ok |
| `/agency/workspaces/mobile-money/history` | submodule | Agency / Transaction history | `src/app/(app)/agency/history/page.tsx` | `/agency/history?module=mobile_money` | `agency:reports` | ok | ok |
| `/agency/workspaces/mobile-money/float/replenish` | submodule | Agency / Float top-ups | `src/app/(app)/agency/float/replenish/page.tsx` | `/agency/float/replenish?module=mobile_money` | `agency:settlements` | ok | ok |
| `/agency/workspaces/mobile-money/transfers` | submodule | Agency / Account transfers | `src/app/(app)/agency/transfers/page.tsx` | `/agency/transfers?module=mobile_money` | `agency:float_trade` | ok | ok |
| `/agency/workspaces/mobile-money/reconciliation/cash` | submodule | Agency / Cash reconciliation | `src/app/(app)/agency/reconciliation/cash/page.tsx` | `/agency/reconciliation/cash?module=mobile_money` | `agency:reconcile` | ok | ok |
| `/agency/workspaces/mobile-money/reconciliation/float` | submodule | Agency / Float reconciliation | `src/app/(app)/agency/reconciliation/float/page.tsx` | `/agency/reconciliation/float?module=mobile_money` | `agency:reconcile` | ok | ok |
| `/agency/workspaces/mobile-money/commission` | submodule | Agency / Commissions | `src/app/(app)/agency/commission/page.tsx` | `/agency/commission?module=mobile_money` | `agency:reports` | ok | ok |
| `/agency/workspaces/mobile-money/payables` | submodule | Agency / Settlements | `src/app/(app)/agency/payables/page.tsx` | `/agency/payables?module=mobile_money` | `agency:reports` | ok | ok |
| `/agency/workspaces/mobile-money/banking/accounts` | submodule | Agency / Registered lines | `src/app/(app)/agency/banking/accounts/page.tsx` | `/agency/banking/accounts?module=mobile_money` | `agency:reports` | ok | ok |
| `/agency/workspaces/mobile-money/lines` | submodule | Agency / Open a line | `src/app/(app)/agency/lines/page.tsx` | `/agency/lines?module=mobile_money` | `agency:providers` | ok | ok |
| `/agency/workspaces/mobile-money/categories` | submodule | Agency / Provider categories | `src/app/(app)/agency/categories/page.tsx` | `/agency/categories?module=mobile_money` | `agency:providers` | ok | ok |
| `/agency/workspaces/mobile-money/staffing` | submodule | Agency / Line authorisations | `src/app/(app)/agency/staffing/page.tsx` | `/agency/staffing?module=mobile_money` | `agency:settlements` | ok | ok |
| `/agency/workspaces/mobile-money/money` | submodule | Agency / Mobile Money overview | `src/app/(app)/agency/money/page.tsx` | `/agency/money?module=mobile_money` | `agency:reports` | ok | ok |
| `/agency/workspaces/mobile-money/reports/transactions` | submodule | Agency / Transaction reports | `src/app/(app)/agency/reports/page.tsx` | `/agency/reports?module=mobile_money&scope=mobile_money&section=transactions` | `agency:reports` | ok | ok |
| `/agency/workspaces/mobile-money/reports/cash-float` | submodule | Agency / Cash & float reports | `src/app/(app)/agency/reports/page.tsx` | `/agency/reports?module=mobile_money&scope=mobile_money&section=cash-float` | `agency:reports` | ok | ok |
| `/agency/workspaces/mobile-money/reports/commission` | submodule | Agency / Commission reports | `src/app/(app)/agency/reports/page.tsx` | `/agency/reports?module=mobile_money&scope=mobile_money&section=commission` | `agency:reports` | ok | ok |
| `/agency/workspaces/mobile-money/reports/settlements` | submodule | Agency / Settlement reports | `src/app/(app)/agency/reports/page.tsx` | `/agency/reports?module=mobile_money&scope=mobile_money&section=settlements` | `agency:reports` | ok | ok |
| `/agency/workspaces/mobile-money/reports/reconciliation` | submodule | Agency / Reconciliation reports | `src/app/(app)/agency/reports/page.tsx` | `/agency/reports?module=mobile_money&scope=mobile_money&section=reconciliation` | `agency:reports` | ok | ok |
| `/agency/workspaces/mobile-money/reports/performance` | submodule | Agency / Agent performance | `src/app/(app)/agency/reports/page.tsx` | `/agency/reports?module=mobile_money&scope=mobile_money&section=performance` | `agency:reports` | ok | ok |
| `/agency/workspaces/mobile-money/exceptions` | submodule | Agency / Audit & exception reports | `src/app/(app)/agency/exceptions/page.tsx` | `/agency/exceptions?module=mobile_money` | `agency:reports` | ok | ok |
| `/agency/workspaces/mobile-money/reports/export` | submodule | Agency / Export centre | `src/app/(app)/agency/reports/page.tsx` | `/agency/reports?module=mobile_money&scope=mobile_money&section=export` | `agency:reports` | ok | ok |
| `/agency/reports/export` | export | agency | `src/app/(app)/agency/reports/export/route.ts` | `/agency/reports/export` | `original source guard` | not checked | not checked |
| `/finance/trial-balance/export` | export | finance | `src/app/(app)/finance/trial-balance/export/route.ts` | `/finance/trial-balance/export` | `original source guard` | not checked | not checked |
| `/reports/aging/export` | export | reports | `src/app/(app)/reports/aging/export/route.ts` | `/reports/aging/export` | `original source guard` | not checked | not checked |
| `/reports/arrears/export` | export | reports | `src/app/(app)/reports/arrears/export/route.ts` | `/reports/arrears/export` | `original source guard` | not checked | not checked |
| `/reports/clients/export` | export | reports | `src/app/(app)/reports/clients/export/route.ts` | `/reports/clients/export` | `original source guard` | not checked | not checked |
| `/reports/collateral/export` | export | reports | `src/app/(app)/reports/collateral/export/route.ts` | `/reports/collateral/export` | `original source guard` | not checked | not checked |
| `/reports/collections/export` | export | reports | `src/app/(app)/reports/collections/export/route.ts` | `/reports/collections/export` | `original source guard` | not checked | not checked |
| `/reports/grace/export` | export | reports | `src/app/(app)/reports/grace/export/route.ts` | `/reports/grace/export` | `original source guard` | not checked | not checked |
| `/reports/guarantors/export` | export | reports | `src/app/(app)/reports/guarantors/export/route.ts` | `/reports/guarantors/export` | `original source guard` | not checked | not checked |
| `/reports/loans/export` | export | reports | `src/app/(app)/reports/loans/export/route.ts` | `/reports/loans/export` | `original source guard` | not checked | not checked |
| `/reports/penalties/export` | export | reports | `src/app/(app)/reports/penalties/export/route.ts` | `/reports/penalties/export` | `original source guard` | not checked | not checked |
| `/reports/recovery/export` | export | reports | `src/app/(app)/reports/recovery/export/route.ts` | `/reports/recovery/export` | `original source guard` | not checked | not checked |

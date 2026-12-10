# Polytos — business workflows and money rules

Do not change any of these for a design. They are enforced in the database; the TypeScript in `src/lib/domain` mirrors them for display and validation. Sources: `reference/lovable/03-BUSINESS-RULES.md`, `reference/docs/` (LOANS, LEDGER, DECISIONS and per-module specs).


The rules below are enforced in the database, not merely implemented in the
frontend. Changing any of them means a migration. They are summarised here so
that nobody rediscovers them by breaking one; the full reasoning is in
`docs/LOANS.md`, `docs/LEDGER.md` and the ADR log in `docs/DECISIONS.md`.

## Money

- A monetary value is **a whole number of Ugandan shillings**. `100000` means
  UGX 100,000 exactly. There is no minor unit, because the business does not
  transact in fractions of a shilling.
- In PostgreSQL: `bigint`, with `CHECK (col >= 0)` wherever the column cannot
  be negative. Never `float`, `real`, `double precision` or `money`.
- In TypeScript: the branded type `UgxAmount` in `lib/domain/money.ts` — a
  `number` constrained to safe, finite integers. The brand means a raw `number`
  cannot reach a calculation without passing through `toUgx()`, so an
  unvalidated or fractional value cannot leak in.
- Where an intermediate product could exceed `Number.MAX_SAFE_INTEGER`, the
  arithmetic is done in `BigInt` and only the exact integer result comes back.
- `npm run audit:money` enforces this across the codebase and fails the build
  on floating-point arithmetic in a money path.

## Rates

Integer **basis points**. 1 bp = 0.01%, so 15% is `1500` and 50% is `5000`.
There is no `0.15` or `0.50` anywhere in the system. Half-up rounding to the
whole shilling is integer division:

```
amount = (basis × rate_bps + 5000) / 10000
```

## Interest

**Reducing balance on the opening principal of each period:**

```
interest(n) = round_half_up( openingPrincipal(n) × rateBps / 10000 )
```

Not flat on the original principal, and not compounded. A loan's rate,
duration, cadence, grace period, penalty rate and security requirements come
from its **product**, and are snapshotted onto the loan at approval — so a
later change to the product cannot restate an existing agreement. The one rule
that is still global is `max_active_loans_per_client`.

## The schedule is immutable

Generated at **disbursement**, from `disbursed_at` — the day the borrower
actually received the money, never the proposed disbursement date. Once
written, the schedule allocates the contract; it never restates it. There is no
rescheduling path and no capability to edit an installment.

## Payment allocation

**Oldest collection first; interest before principal within each collection.**

```
for each collection, by due date then installment number:
    take      = min(what the collection still needs, what is unallocated)
    interest  = min(the collection's uncovered interest, take)
    principal = take - interest
```

Every component is a `min()` of two integers, so `principal + interest = take`
exactly — no division, no rounding, no remainder to place anywhere.

**The minimum payment** is the remaining amount of the earliest uncovered
collection. A smaller payment is refused with a message naming the figure, so
part-payments cannot accumulate into a state where no collection is ever
settled. It is also the figure the payment form prefills.

A payment is `posted` or `reversed`. There is no `pending` state and no
capability to edit or delete a payment or an allocation — a mistake is
reversed, and both rows stay.

## Arrears and the penalty

- No arrears figure is stored anywhere. Delinquency is **derived on read** by
  `loan_delinquency` against today's business date.
- During the grace period a loan is not in default — it is late, with the
  business's own allowance still running, and the screens say exactly that.
- **One penalty, one rule:** a loan still unpaid at the end of its grace period
  is charged 50% of what it owed *when the grace period ran out*. Not 50% a
  day, not 50% a month, and never a penalty on a penalty. A unique index on
  `(loan_id, penalty_type)` makes that a property of the database.
- The basis is reconstructed by `loan_outstanding_as_of(loan, date)`, counting
  only still-posted payments whose **business date** falls on or before the
  grace end. A borrower who paid most of the debt on day six is charged on what
  was owed at grace end, not on the remainder — otherwise the later you paid,
  the less you would owe.
- `loan_penalties` refuses `UPDATE` and `DELETE` for every caller including
  `service_role`, and `penalty_amount` is re-derived from the stored basis and
  rate by a `CHECK` constraint. A forged penalty amount is impossible, not
  merely unauthorised. There is no capability to create, edit, delete or waive
  a penalty.

## The ledger

- **Double entry, cash basis.** Income is recognised when it is collected, not
  when it is charged.
- One `ledger_accounts` table holds the whole chart of accounts. The four cash
  kinds additionally carry a `branch_id`, because cash is the only thing that
  is physically somewhere; income and expense are company-wide and sliced by
  branch through the journal entry.
- `journal_entries` is the balanced header, `journal_lines` the sides, debit and
  credit in separate columns. Both are **append-only**.
- Every operational act — a disbursement, a receipt, a transfer to the bank, a
  float trade, a commission payout, a benefit payment — writes its own balanced
  journal inside the same transaction as the act. Hand-posting a journal is a
  separate capability (`ledger:post`) and exists for corrections only.
- A trial balance that does not balance is a defect, not a report.
  `npm run certify:financial` and `npm run audit:gate` exist to prove it does.

## Separation of duties

The control that matters most in a small business where one person can
otherwise do everything.

- Recording and approving are different capabilities, held by different roles:
  the treasurer records a transfer, an expense, a receipt or a cash count; a
  second person approves, confirms or verifies it.
- The database enforces it, not the UI. The system defines its own SQLSTATE
  **`SD001`**, raised when the same officer attempts both halves. `lib/errors.ts`
  has a dedicated `SeparationOfDutiesError` so the refusal can be explained
  rather than reported as a generic failure.
- **The sole-officer rule.** A business may genuinely have one person holding a
  capability. Where the actor is the *only* active holder, the second step is
  permitted — and the row records that it happened that way, in columns such as
  `sole_officer_checked`, `sole_officer_terms_approval` and
  `sole_officer_activation`. A guard function refuses any attempt to set those
  flags from a payload: they are set by the function that observed the
  condition, so the book shows where a dual control was genuinely unavailable
  instead of hiding it. See migrations `20261209000100` and `20261209000200`.

## Idempotency

Operations that money depends on take `p_idempotency_key uuid`. The key is
minted when the **form renders**, not when it submits, and re-presented on
every retry — so a double tap, a lost response or a retried request returns the
first result instead of posting twice. This, not the rate limiter, is the
protection against duplicate postings.

## Dates

- `timestamptz` throughout, never a bare `timestamp`. A bare timestamp means
  "whatever zone the reader assumes", which is how a repayment ends up filed
  against the wrong day.
- Calendar dates that are genuinely dates use `date`, interpreted in the
  business timezone.
- The **business date** is its own concept, from `business_date()` /
  `business_now()` in the database. As of migration
  `20261208060000_the_calendar_date_is_the_business_date`, the calendar date
  *is* the business date. Postings are dated by it — a capital entry is dated
  today, never the date on the evidence.

## Append-only and immutability

A financial record is not editable by anyone. The schema makes this structural
rather than procedural:

- statement-level `BEFORE` triggers that refuse mutation outright, so an
  attempt fails loudly instead of succeeding vacuously against zero rows;
- guard functions that freeze an item's identity at the moment it becomes
  evidence (loan collateral freezes at disbursement; its *status* stays mutable
  forward-only, because status is the only thing security is for);
- stamped-from-session columns — `released_at`, `released_by`, `recorded_by` —
  where a payload that supplies one is refused, because a release dated to a
  day it did not happen is worse than no record;
- revocation as a **state**, never a delete, so a roster can be read as it
  stood on the day a transaction was posted.

## Audit

Every state-changing function writes an audit row in the same transaction as
the change. The audit trail is append-only and readable only with
`audit:view`. Each row carries enough provenance to reconstruct the
arithmetic — a penalty row, for example, carries the final due date, the grace
days, the basis, the rate, the effective date, the trigger rule and when it
was applied.

## What the frontend must never do

1. Write to a financial table directly. Call the function.
2. Recompute a figure the database derives (a balance, an arrears total, a
   delinquency band) for display. Read the view.
3. Use the secret key to work around a refusal. There is exactly one legitimate
   caller of `SUPABASE_SECRET_KEY` — the pre-authentication rate limiter — and
   `.env.example` documents why.
4. Treat a guard in a page as the security boundary. It is the third layer; Row
   Level Security is the boundary.

---

## System overview (from the original package)

Polytos is the management system for a Ugandan money lending business that has
grown past lending. It runs four businesses out of one book:

1. **Commercial lending** to walk-in borrowers, against guarantors and collateral.
2. **A membership programme** — members pay a registration fee and monthly
   contributions, save, borrow against their savings at member rates, attend
   monthly meetings, and are covered by welfare benefits.
3. **Agency banking and mobile money** — acting as an agent for MTN, Airtel and
   bank partners, holding float, earning commission, and reconciling both daily.
4. **The company's own finances** — cash, wallets, bank accounts, capital,
   expenses, income, transfers and a cash-basis general ledger that every one of
   the above posts into.

Everything is denominated in whole Ugandan shillings. There is one ledger, and
every module posts to it.

## The modules

Route counts are pages and handlers under each top-level path; see
`generated/01-route-inventory.md` for the full table.

| Module | Routes | What it does |
| --- | --- | --- |
| **Dashboard** | 1 | Portfolio, liquidity and arrears at a glance, assembled from 40 KB of purpose-built aggregate queries |
| **Clients** | 4 | Borrower registration, the directory, KYC details, portal account provisioning |
| **Guarantors** | 5 | Guarantor register, candidate search, attachment to a loan, release |
| **Loans** | 7 | The loan engine: application, product terms, approval, disbursement, immutable schedule, statement, by-product register |
| **Payments** | 4 | Receipting, allocation across interest/principal/penalty, receipts, reversals |
| **Overdue / Recovery** | 2 | The arrears worklist and the recovery hub above it: aging, risk bands, promises to pay, security held |
| **Savings** | 7 | Member savings accounts, deposits, the withdrawal request → decision → posting flow, statements |
| **Membership** | 8 | Enrolment, membership cards, consent codes, policy versions and transitions, the settings that govern fees, minimums and benefit entitlements |
| **Member loans** | 2 | Lending to members against their savings, at member terms, with an eligibility assessment that runs before the form opens |
| **Meetings** | 7 | Monthly meeting scheduling, attendance, minutes, absence notices and excuse review, fines — assessment, collection and reversal |
| **Benefits** | 7 | Welfare claims: open, verify, assess, approve, pay, reverse; documents, beneficiaries, death confirmation, benefit reporting |
| **Beneficiaries** | 3 | Member beneficiary nomination, verification and revocation |
| **Finance** | 15 | Capital funding, deposits and bank clearance, expenses, other income, transfers, daily reconciliation, the general ledger and the trial balance |
| **Agency** | 27 | Providers and provider categories, agent lines, float accounts and replenishment, transaction recording and verification, commission, settlements, payables, cash banking, exceptions, staffing, two reconciliation families |
| **Reports** | 21 | Ten report families under `/reports` — loans, clients, arrears, aging, collections, penalties, grace, guarantors, collateral, recovery — each with its own CSV export route handler; agency and trial-balance exports live under their own modules |
| **Audit** | 1 | The append-only audit trail |
| **Notifications** | 1 | In-app notification centre |
| **Settings** | 5 | Company and business settings, loan products, payment channels and cash account registries |
| **Users** | 3 | Staff directory, account creation, role assignment, suspension, password reset |
| **Account** | 2 | Own profile, forced and voluntary password change |
| **Portal** | 10 | The borrower/member self-service surface: loans, repayments, savings, membership, benefits, statements, notifications, profile |

## The shape of the thing

- **147 routes**, in four route groups: `(app)` the staff shell, `(portal)` the
  customer surface, `(auth)` sign-in, and a handful at the root for errors,
  offline and the PWA manifest.
- **196 Server Actions** in 21 modules — every write the UI can initiate.
- **229 query functions** in 28 read modules — every read.
- **226 components** in 26 feature folders, 112 of them client components.
- **102 tables, 80 views**, built by **260 migrations**.
- **505 database functions**, of which **180** are the application's callable
  contract and the rest are triggers, RLS predicates and helpers.
- **134 capabilities** across **4 roles**.

## Per-module specifications

The documents in `docs/` are the written design, and they are unusually
complete — each one states the rule, the alternatives weighed, and what the
system refuses.

| Document | Covers |
| --- | --- |
| `docs/ARCHITECTURE.md` | Layering, request lifecycle, where each concern lives |
| `docs/DATABASE.md` | Schema conventions, naming, money and date handling |
| `docs/DECISIONS.md` | The ADR log — 164 KB of decisions with their reasoning |
| `docs/LOANS.md`, `docs/LOAN-PRODUCTS.md` | The loan engine and product terms |
| `docs/LEDGER.md` | The cash-basis double-entry model and the chart of accounts |
| `docs/POLYTOS-SAVINGS.md` | Savings accounts, deposits, withdrawals |
| `docs/POLYTOS-MEMBER-LOANS.md` | Member lending and eligibility |
| `docs/POLYTOS-MEMBERSHIP-*.md` | Membership requirements, schema, policy decisions |
| `docs/POLYTOS-BENEFITS.md` | Welfare benefits end to end |
| `docs/POLYTOS-MEETINGS.md` | Meetings, attendance, fines |
| `docs/AGENCY-BANKING-ARCHITECTURE.md` | Agency banking: data model, journal matrix, state machine |
| `docs/POLYTOS-AGENCY-BANK-ADVANCE-MODEL.md` | Bank advance and float funding |
| `docs/REPORTING.md` | The report families and their definitions |
| `docs/SECURITY.md`, `docs/AUTHENTICATION.md` | The security model, 92 KB |
| `docs/NAVIGATION-MAP.md` | The menu tree as the user meets it |
| `docs/TABLE-DESIGN-SYSTEM.md`, `docs/TABLE-INVENTORY.md` | The data-table conventions |
| `docs/polytos-restructuring/manuals/D1`–`D10` | Role-by-role user manuals: owner, manager, counter, customer, member, agency |

Two notes on reading them. The agency specification carries a v3.0 header
saying *"AWAITING APPROVAL — do not implement"*; that header is stale, the
module shipped, and the 27 agency routes, 50 agency functions the application calls and 101 agency
functions in the schema are the implementation. And `README.md` describes the system as
"Phases 1 to 8 complete", which predates the membership, benefits, meetings,
agency and capital work — the migration series is the current account of what
exists.

## Write entry points (Server Actions → database functions)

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



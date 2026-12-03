# POLYTOS — Role-Permission Matrix (current state, Phase 1 audit)

Generated from `lib/permissions/permissions.ts` on 3 December 2026, before any change.

`Y` = capability held, `·` = not held. The `client` role holds only `portal:view`, `account:view` and `account:update` and is omitted from the columns.

**Totals:** client 3 · Secretary/Treasurer 54 · Manager 96 · Owner/Administrator 129 · of 130 capabilities.

| Capability | Secretary/Treasurer | Manager | Owner/Admin |
| --- | :-: | :-: | :-: |
| **account** | | | |
| account:update | Y | Y | Y |
| account:view | Y | Y | Y |
| **agency** | | | |
| agency:commission_exception | · | · | Y |
| agency:correct | · | Y | Y |
| agency:float_trade | Y | Y | Y |
| agency:provider_approval | · | · | Y |
| agency:providers | · | · | Y |
| agency:reconcile | · | Y | Y |
| agency:reports | Y | Y | Y |
| agency:reverse | · | Y | Y |
| agency:reverse_cross_day | · | · | Y |
| agency:settlements | · | Y | Y |
| agency:variance_adjustment | · | · | Y |
| agency:verify | · | Y | Y |
| agency:verify_high_value | · | Y | Y |
| agency:write | Y | Y | Y |
| **audit** | | | |
| audit:view | · | · | Y |
| **beneficiaries** | | | |
| beneficiaries:manage | Y | Y | Y |
| beneficiaries:verify | · | Y | Y |
| beneficiaries:view | Y | Y | Y |
| **benefits** | | | |
| benefits:approve | · | · | Y |
| benefits:assess | · | Y | Y |
| benefits:claim | Y | Y | Y |
| benefits:pay | · | Y | Y |
| benefits:view | Y | Y | Y |
| **branches** | | | |
| branches:create | · | · | Y |
| branches:update | · | Y | Y |
| branches:view | Y | Y | Y |
| **capital** | | | |
| capital:record | · | Y | Y |
| capital:reverse | · | · | Y |
| capital:verify | · | · | Y |
| capital:view | · | Y | Y |
| **clients** | | | |
| clients:archive | · | · | Y |
| clients:blacklist | · | · | Y |
| clients:create | · | Y | Y |
| clients:documents | · | Y | Y |
| clients:link_auth | · | · | Y |
| clients:remarks_create | · | Y | Y |
| clients:remarks_view | Y | Y | Y |
| clients:status | · | Y | Y |
| clients:update | Y | Y | Y |
| clients:view | Y | Y | Y |
| clients:view_nin | · | Y | Y |
| **collateral** | | | |
| collateral:manage | Y | Y | Y |
| collateral:view | Y | Y | Y |
| **dashboard** | | | |
| dashboard:view | Y | Y | Y |
| **delinquency** | | | |
| delinquency:view | Y | Y | Y |
| **deposits** | | | |
| deposits:create | Y | Y | Y |
| deposits:reverse | · | · | Y |
| deposits:verify | · | Y | Y |
| deposits:view | Y | Y | Y |
| **expenses** | | | |
| expenses:approve | · | Y | Y |
| expenses:create | Y | Y | Y |
| expenses:view | Y | Y | Y |
| **finance** | | | |
| finance:accounts | · | · | Y |
| finance:settings | · | · | Y |
| **fines** | | | |
| fines:assess | · | Y | Y |
| fines:collect | Y | Y | Y |
| fines:reverse | · | · | Y |
| fines:view | Y | Y | Y |
| **guarantor_terms** | | | |
| guarantor_terms:manage | · | · | Y |
| **guarantors** | | | |
| guarantors:create | · | Y | Y |
| guarantors:documents | · | Y | Y |
| guarantors:link | · | Y | Y |
| guarantors:release | · | Y | Y |
| guarantors:update | · | Y | Y |
| guarantors:view | Y | Y | Y |
| guarantors:view_nin | · | Y | Y |
| **income** | | | |
| income:create | Y | Y | Y |
| income:view | Y | Y | Y |
| **ledger** | | | |
| ledger:post | · | · | Y |
| ledger:view | Y | Y | Y |
| **loans** | | | |
| loans:approve | · | Y | Y |
| loans:cancel | · | · | Y |
| loans:create | Y | Y | Y |
| loans:disburse | · | · | Y |
| loans:documents | Y | Y | Y |
| loans:submit | Y | Y | Y |
| loans:update_draft | Y | Y | Y |
| loans:view | Y | Y | Y |
| loans:view_sensitive | · | Y | Y |
| **meetings** | | | |
| meetings:excuse_review | · | Y | Y |
| meetings:manage | Y | Y | Y |
| meetings:view | Y | Y | Y |
| **member_loans** | | | |
| member_loans:create | · | Y | Y |
| member_loans:view_eligibility | Y | Y | Y |
| **membership** | | | |
| membership:create | · | Y | Y |
| membership:manage_policies | · | · | Y |
| membership:manage_status | · | Y | Y |
| membership:update | · | Y | Y |
| membership:view | Y | Y | Y |
| membership:view_sensitive | · | Y | Y |
| **membership_policy** | | | |
| membership_policy:manage | · | · | Y |
| **notifications** | | | |
| notifications:view | Y | Y | Y |
| **payments** | | | |
| payments:create | Y | Y | Y |
| payments:reverse | · | · | Y |
| payments:view | Y | Y | Y |
| **penalties** | | | |
| penalties:view | Y | Y | Y |
| **portal** | | | |
| portal:view | · | · | · |
| **products** | | | |
| products:manage | · | · | Y |
| products:view | Y | Y | Y |
| **receipts** | | | |
| receipts:confirm | · | Y | Y |
| receipts:view | Y | Y | Y |
| **reconciliation** | | | |
| reconciliation:approve | · | Y | Y |
| reconciliation:perform | Y | Y | Y |
| reconciliation:view | Y | Y | Y |
| **recovery** | | | |
| recovery:record | Y | Y | Y |
| recovery:view | Y | Y | Y |
| **reports** | | | |
| reports:view_financial | · | Y | Y |
| reports:view_operational | Y | Y | Y |
| reports:view_sensitive | · | · | Y |
| **savings** | | | |
| savings:approve_withdrawal | · | Y | Y |
| savings:deposit | Y | Y | Y |
| savings:post_withdrawal | · | Y | Y |
| savings:request_withdrawal | Y | Y | Y |
| savings:reverse | · | · | Y |
| savings:view | Y | Y | Y |
| savings:view_reports | · | Y | Y |
| **schedules** | | | |
| schedules:view | Y | Y | Y |
| **settings** | | | |
| settings:update | · | · | Y |
| settings:view | Y | Y | Y |
| **transfers** | | | |
| transfers:approve | · | Y | Y |
| transfers:create | Y | Y | Y |
| transfers:view | Y | Y | Y |
| **users** | | | |
| users:assign_role | · | · | Y |
| users:create | · | · | Y |
| users:disable | · | · | Y |
| users:reset_password | · | · | Y |
| users:update | · | · | Y |
| users:view | · | Y | Y |

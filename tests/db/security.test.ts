import { afterAll, describe, expect, it } from 'vitest';

import { closePool, hasDatabase, query, skipReason } from '../helpers/db';

/**
 * Security posture verification.
 *
 * Row Level Security is the only real boundary in this system — application
 * checks are a usability layer that a caller holding a token can bypass by
 * talking to the REST API directly. So the posture is asserted against the
 * catalogue, not against the SQL text or against intent.
 *
 * Phase 1 is default-deny: RLS enabled everywhere, no policies except on two
 * non-sensitive lookup tables, and no table privileges for `anon` at all.
 */
const describeDb = hasDatabase ? describe : describe.skip;

afterAll(async () => {
  await closePool();
});

if (!hasDatabase) {
  describe('security suite', () => {
    it.skip(`skipped — ${skipReason}`, () => undefined);
  });
}

describeDb('row level security', () => {
  it('is enabled on every table in the public schema', async () => {
    const rows = await query<{ relname: string }>(
      `select c.relname
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and c.relkind = 'r'
          and c.relrowsecurity = false
        order by c.relname`,
    );

    // A table without RLS is readable over the REST API by any signed-in
    // user, whatever the application does.
    expect(rows.map((row) => row.relname)).toEqual([]);
  });

  it('grants anon no privilege on any table', async () => {
    const rows = await query<{ table_name: string; privilege_type: string }>(
      `select table_name, privilege_type
         from information_schema.role_table_grants
        where table_schema = 'public' and grantee = 'anon'
        order by table_name, privilege_type`,
    );

    // Supabase grants these by default; the migrations revoke them. An
    // anonymous visitor must reach nothing, even with RLS misconfigured.
    expect(rows).toEqual([]);
  });

  it('grants authenticated exactly the privileges Phase 2 intends', async () => {
    const rows = await query<{ table_name: string; privilege_type: string }>(
      `select table_name, privilege_type
         from information_schema.role_table_grants
        where table_schema = 'public' and grantee = 'authenticated'
        order by table_name, privilege_type`,
    );

    // Stated exhaustively rather than as spot checks: a privilege appearing
    // on a table that should not have one is the kind of change that reads as
    // harmless in a diff. DELETE appears nowhere — nothing is deleted in this
    // system, and `user_roles` is the single exception because revoking a role
    // is a removal rather than an edit.
    expect(rows.map((row) => `${row.table_name}:${row.privilege_type}`)).toEqual([
      // Phase 11. The money-movement documents and their registers: SELECT
      // only, for the same reason the ledger is. Every one of them is
      // written by a definer function that posts the journal in the same
      // transaction, so a session with INSERT could create a document with
      // no posting behind it.
      'account_reconciliations:SELECT',
      'account_transfers:SELECT',
      // Phase 4A. The agency banking tables: SELECT only, every one of them,
      // for exactly the reason the money-movement documents above are. Each is
      // written by a definer function that posts its journal in the same
      // transaction, so a session holding INSERT could register a provider
      // whose income account was the wrong type, or a float till with no
      // ledger account behind it.
      // The Agency redesign, client Rule 6. The roster and the view over it.
      // SELECT-only for the same reason: the two staffing RPCs are the only
      // writers, and a session holding INSERT could put itself on an account.
      'agency_account_operators:SELECT',
      'agency_account_staff:SELECT',
      // Operational task 2. The agent-account register, on either float
      // model. SELECT-only like every other agency view: it reads the
      // register and writes nothing.
      'agency_agent_account_register:SELECT',
      // The Agency redesign. Client Rule 5's table and its register, both
      // SELECT-only for the same reason as every other agency table: the four
      // RPCs are the only writers, and a session holding INSERT could record a
      // banking with no journal behind it.
      'agency_cash_banking_register:SELECT',
      'agency_cash_bankings:SELECT',
      'agency_cash_reconciliation_register:SELECT',
      'agency_cash_reconciliations:SELECT',
      'agency_commission_by_line:SELECT',
      // The Owner's decision 3. SELECT only, like every other agency view:
      // it reads the posted transactions and GL 1310 and writes nothing.
      'agency_commission_daily:SELECT',
      'agency_commission_line_balances:SELECT',
      'agency_commission_monthly:SELECT',
      'agency_commission_reconciliation_register:SELECT',
      // Phase 4E. SELECT only on the three new registers and the six new
      // views. Every write goes through a function; no screen in this
      // phase reaches a table directly.
      'agency_commission_reconciliations:SELECT',
      'agency_commission_recoveries:SELECT',
      'agency_commission_settlement_register:SELECT',
      'agency_commission_settlements:SELECT',
      'agency_commission_summary:SELECT',
      'agency_daily_cash_movement:SELECT',
      'agency_end_of_day_exceptions:SELECT',
      'agency_float_balances:SELECT',
      'agency_float_reconciliation_register:SELECT',
      'agency_float_reconciliations:SELECT',
      'agency_float_replenishments:SELECT',
      'agency_float_trade_register:SELECT',
      'agency_float_trades:SELECT',
      'agency_mobile_money_consolidated:SELECT',
      'agency_mobile_money_dashboard:SELECT',
      'agency_payable_settlement_register:SELECT',
      'agency_payable_settlements:SELECT',
      'agency_payable_summary:SELECT',
      // Phase 7, F16. SELECT and nothing else, on the register, its audit
      // history and the two reading views. Every write to the register goes
      // through one of three SECURITY DEFINER functions requiring
      // agency:providers, so the Data API is given no insert, update or
      // delete to reach.
      'agency_provider_categories:SELECT',
      'agency_provider_category_history:SELECT',
      'agency_provider_category_register:SELECT',
      'agency_provider_category_revisions:SELECT',
      'agency_provider_float_accounts:SELECT',
      // Operational task 5. Each activation precondition answered, so a
      // screen can list what is outstanding rather than offer a button that
      // fails. SELECT-only: it decides nothing.
      'agency_provider_readiness:SELECT',
      'agency_service_providers:SELECT',
      // Phase 7 §5. The service register, read-only like every other view:
      // it decides nothing, and `security_invoker` leaves the decision to
      // `agency_services`' own policy.
      'agency_service_register:SELECT',
      'agency_transaction_audit_log:SELECT',
      'agency_transaction_history:SELECT',
      'agency_transaction_types:SELECT',
      'agency_transactions:SELECT',
      'agency_variance_report:SELECT',
      'audit_log:SELECT',
      // Phase 10. The branch network and the ledger: SELECT only. Nothing writes to a journal through a session; every posting is made by a definer function.
      // Polytos Phase 4. SELECT only almost everywhere: a beneficiary is
      // registered by `register_member_beneficiary`, a claim is moved by the
      // lifecycle functions, a payment is posted by `post_benefit_payment`
      // and a register is marked by `mark_meeting_attendance` — every one a
      // definer function that applies the capability check, the separation of
      // duties and, where money moves, the journal in the same transaction. A
      // session with INSERT could create a claim nobody assessed or a payment
      // with no posting behind it.
      //
      // Two exceptions, both deliberate:
      //
      //   `benefit_claim_documents:DELETE` — an unchecked document on an open
      //   claim is a thing people need to undo, and the delete guard refuses
      //   anything else with a message that says why.
      //
      //   `membership_meetings:UPDATE` — the scheduling functions run as the
      //   table owner, and the policy narrows the grant to `meetings:manage`
      //   within branch so that even a bare UPDATE from a session cannot move
      //   another branch's meeting.
      //
      // DELETE appears on nothing else in this phase. `member_beneficiaries`,
      // `benefit_claims` and `benefit_payments` all refuse it by trigger as
      // well, because each is evidence of a decision about money.
      'bank_deposits:SELECT',
      'beneficiary_relationships:SELECT',
      'benefit_assessment_snapshots:SELECT',
      'benefit_claim_documents:DELETE',
      'benefit_claim_documents:SELECT',
      'benefit_claim_portal_view:SELECT',
      'benefit_claim_register:SELECT',
      'benefit_claims:SELECT',
      'benefit_death_confirmations:SELECT',
      'benefit_document_kinds:SELECT',
      'benefit_payment_register:SELECT',
      'benefit_payments:SELECT',
      'branch_cash_position:SELECT',
      'branch_liquidity:SELECT',
      'branches:SELECT',
      'business_settings:SELECT',
      'business_settings:UPDATE',
      // Operational task 3. The capital register and the view over it,
      // SELECT-only: the four capital RPCs are the only writers, and a
      // session holding INSERT could record an equity credit with no
      // journal behind it and nobody's verification on it.
      'capital_funding_register:SELECT',
      'capital_fundings:SELECT',
      // Phase 3. Every table gets SELECT, INSERT and UPDATE except
      // `client_remarks`, which gets no UPDATE because it is append-only.
      // DELETE still appears nowhere but `user_roles`: a client is archived,
      // never deleted, and the privilege simply is not there to be misused.
      'cash_account_availability:SELECT',
      'cash_account_kind_register:SELECT',
      'cash_account_kinds:SELECT',
      'cash_receipt_confirmations:SELECT',
      'client_guarantors:INSERT',
      'client_guarantors:SELECT',
      'client_guarantors:UPDATE',
      'client_identities:INSERT',
      'client_identities:SELECT',
      'client_identities:UPDATE',
      // The legacy cutover. The Secretary's worklist of clients still missing a
      // required personal detail. SELECT only, like every other view.
      'client_incomplete_profiles:SELECT',
      // F6. The client merge register. SELECT only: it is written by
      // `merge_client_records` and append-only to everyone afterwards.
      'client_merges:SELECT',
      'client_remarks:INSERT',
      'client_remarks:SELECT',
      'clients:INSERT',
      'clients:SELECT',
      'clients:UPDATE',
      // Phase 8. The reporting views, SELECT only like every other view. Each
      // aggregates or joins the authoritative views; none recomputes a figure,
      // and none is writable by any session.
      'collections_today:SELECT',
      // Phase 9. The company's own name and locale, readable by every
      // signed-in user including borrowers — SELECT only, through the one
      // definer view, so the registration and tax numbers on
      // `company_settings` stay behind `settings:view`.
      'company_identity:SELECT',
      'company_settings:SELECT',
      'company_settings:UPDATE',
      'dashboard_collection_by_method:SELECT',
      'dashboard_collection_summary:SELECT',
      'dashboard_portfolio_summary:SELECT',
      'expense_register:SELECT',
      'expenses:SELECT',
      'finance_low_balance_thresholds:SELECT',
      'finance_settings:SELECT',
      'finance_settings:UPDATE',
      'general_ledger:SELECT',
      'guarantor_consent_terms:INSERT',
      'guarantor_consent_terms:SELECT',
      'guarantor_consent_terms:UPDATE',
      // Phase 14. The guarantor register, SELECT only.
      'guarantor_exposure:SELECT',
      'guarantor_identities:INSERT',
      'guarantor_identities:SELECT',
      'guarantor_identities:UPDATE',
      // The guarantor merge register, SELECT only: written by
      // merge_guarantor_records and never by a role.
      'guarantor_merges:SELECT',
      'guarantors:INSERT',
      'guarantors:SELECT',
      'guarantors:UPDATE',
      'income_register:SELECT',
      'journal_entries:SELECT',
      'journal_lines:SELECT',
      'ledger_account_balances:SELECT',
      'ledger_accounts:SELECT',
      // The cutover provenance table. SELECT only: the rows are written by
      // `import_legacy_loan`, which runs as the table owner, and UPDATE and
      // DELETE are refused by trigger as well as left ungranted.
      'legacy_loan_imports:SELECT',
      // Phase 14. Aging, SELECT only like every other derived view.
      'loan_aging:SELECT',
      // F3. The register of agreed contractual totals. SELECT only: the rows
      // are written by `approve_loan`, which runs as the table owner, and
      // UPDATE and DELETE are refused by trigger as well as left ungranted.
      'loan_agreed_total_variances:SELECT',
      'loan_application_profile:SELECT',
      // Phase 4. The snapshots and the contractual breakdown are read-only to
      // every session: they are written exclusively by `approve_loan`, which
      // runs as the table owner. So nobody can write a snapshot by hand, and
      // a stored snapshot is always one the database captured.
      // Phase 6. The derived balance views: SELECT only, and only to
      // `authenticated`. Every privilege is named in the REVOKE because
      // Supabase's ALTER DEFAULT PRIVILEGES grants them all on a new view.
      'loan_balances:SELECT',
      'loan_business_details:INSERT',
      'loan_business_details:SELECT',
      'loan_business_details:UPDATE',
      'loan_client_snapshots:SELECT',
      // Phase 14. The security a loan is written against. Four privileges,
      // because an item on an application being assembled is genuinely
      // editable and genuinely removable — the guard narrows both once the
      // money has moved, which is a rule a privilege cannot express.
      'loan_collateral:DELETE',
      'loan_collateral:INSERT',
      'loan_collateral:SELECT',
      'loan_collateral:UPDATE',
      'loan_collateral_register:SELECT',
      // Phase 7. Three derived views, SELECT only, each `security_invoker` so
      // it is read under the caller's own policies.
      'loan_collection_schedule:SELECT',
      'loan_delinquency:SELECT',
      // Phase 13. The evidence filed with an application: read with
      // `loans:view`, written and removed with `loans:documents`.
      'loan_documents:DELETE',
      'loan_documents:INSERT',
      'loan_documents:SELECT',
      'loan_documents:UPDATE',
      'loan_guarantor_evidence:SELECT',
      'loan_guarantor_register:SELECT',
      'loan_guarantor_snapshots:SELECT',
      'loan_guarantors:DELETE',
      'loan_guarantors:INSERT',
      'loan_guarantors:SELECT',
      'loan_guarantors:UPDATE',
      'loan_identity_snapshots:SELECT',
      'loan_installment_carry_forwards:SELECT',
      'loan_installment_coverage:SELECT',
      // Phase 5. SELECT and nothing else: the collection schedule is written
      // only by generate_loan_schedule, which runs as the table owner, so no
      // write privilege exists for a session to misuse.
      'loan_installments:SELECT',
      'loan_obligations:SELECT',
      // Phase 6. The payment ledger, likewise: post_payment and
      // reverse_payment are the only writers.
      'loan_payments:SELECT',
      // Phase 7. A charge against a borrower, SELECT only for every role
      // including the Owner: `ensure_penalty_applied` is the only writer, and
      // a penalty amount a person could type would not be a penalty.
      'loan_penalties:SELECT',
      'loan_penalty_coverage:SELECT',
      'loan_periods:SELECT',
      // Phase 8. Reporting views, SELECT only like every other view.
      'loan_portfolio_report:SELECT',
      // Phase 12. The catalogue, where each product is sold, and the terms a
      // loan was approved under. The Owner writes a product and where it is
      // sold — `products:manage`, nobody else — and a snapshot is written
      // only by `capture_loan_product_snapshot` inside `approve_loan`, so it
      // is SELECT and nothing more. No DELETE on `loan_products`: a product
      // with loans against it is referenced by all of their snapshots, and
      // retiring is what `status = 'inactive'` is for.
      'loan_product_branches:DELETE',
      'loan_product_branches:INSERT',
      'loan_product_branches:SELECT',
      'loan_product_catalogue:SELECT',
      'loan_product_snapshots:SELECT',
      'loan_products:INSERT',
      'loan_products:SELECT',
      'loan_products:UPDATE',
      // Phase 14. SELECT and INSERT, and deliberately no UPDATE or DELETE:
      // the table refuses both with statement-level triggers, and a privilege
      // that only ever leads to a refusal is a promise the schema does not
      // keep. A mistake is corrected by appending a correction.
      'loan_recovery_actions:INSERT',
      'loan_recovery_actions:SELECT',
      'loan_recovery_register:SELECT',
      'loan_recovery_status:SELECT',
      // F1 and F2. The two correction registers: SELECT only, written by
      // `restate_loan_agreement` and `take_on_existing_agreement` as the table
      // owner, with UPDATE and DELETE refused by trigger as well as left
      // ungranted. A correction to a borrower's record is history, not a draft.
      'loan_restatements:SELECT',
      'loan_salary_details:INSERT',
      'loan_salary_details:SELECT',
      'loan_salary_details:UPDATE',
      'loan_schedules:SELECT',
      'loan_take_ons:SELECT',
      // Phase 13. The loan module's register. `security_invoker` and SELECT
      // only, like every other register here.
      'loan_workflow_register:SELECT',
      'loans:INSERT',
      'loans:SELECT',
      'loans:UPDATE',
      // Polytos Phase 3. SELECT and nothing else, on the two tables and the
      // two views. Both tables are written by `approve_loan` and the release
      // trigger, both SECURITY DEFINER, so the privilege a session would need
      // to forge a snapshot or a pledge simply does not exist.
      'meeting_absence_notice_register:SELECT',
      'meeting_absence_notices:SELECT',
      'meeting_action_items:SELECT',
      'meeting_attendance:SELECT',
      'meeting_attendance_corrections:SELECT',
      'meeting_attendance_register:SELECT',
      'meeting_fine_payments:SELECT',
      'meeting_fine_register:SELECT',
      'meeting_fines:SELECT',
      'member_beneficiaries:SELECT',
      'member_beneficiary_identities:SELECT',
      'member_beneficiary_register:SELECT',
      'member_loan_eligibility:SELECT',
      'member_loan_eligibility_snapshots:SELECT',
      'member_loan_register:SELECT',
      'member_loan_savings_pledges:SELECT',
      // Polytos Phase 1. The membership foundation.
      //
      // `membership_policy_versions` takes INSERT and UPDATE because
      // publishing and approving a version are session acts gated on
      // `membership:manage_policies`; `memberships` takes them because
      // enrolling a member and moving a membership are session acts too.
      // Neither writes money, so neither needs the definer-only treatment
      // the money-movement documents get.
      //
      // `membership_status_history` has SELECT and nothing else: it is
      // written by a trigger, so a session holding INSERT could compose a
      // history that never happened. `membership_terms_acceptances` has no
      // UPDATE: what a member signed is evidence, and a correction is a
      // fresh acceptance against a new version.
      //
      // DELETE appears on none of them, as it appears on nothing in this
      // system but `user_roles`.
      'member_savings_balances:SELECT',
      'member_savings_contributions:SELECT',
      // Polytos Phase 2. Every one of these is SELECT and nothing more, with
      // one exception: `savings_accounts` takes UPDATE so a supervisor can
      // restrict an account. The subledger, the receipts, the withdrawal
      // requests and the cards are written by SECURITY DEFINER functions
      // that post a journal in the same transaction — a row inserted
      // directly would be money the ledger does not know about, so no
      // session may insert one.
      //
      // The first draft of 20261020001100 granted SELECT without revoking
      // first, and `CREATE TABLE` had already handed `authenticated`
      // everything including DELETE and TRUNCATE. This assertion found it.
      'membership_cards:SELECT',
      // Direct membership registration. SELECT and nothing else: what a
      // member brought from the previous register is written only by
      // `record_carried_over_membership_fee`, which is SECURITY DEFINER, so
      // no session needs — or gets — INSERT.
      'membership_fee_carryovers:SELECT',
      'membership_fee_receipts:SELECT',
      'membership_meeting_register:SELECT',
      'membership_meetings:SELECT',
      'membership_meetings:UPDATE',
      'membership_policy_assignments:SELECT',
      'membership_policy_transitions:SELECT',
      'membership_policy_versions:INSERT',
      'membership_policy_versions:SELECT',
      'membership_policy_versions:UPDATE',
      'membership_register:SELECT',
      // Polytos Phase 8. SELECT only, and nothing else. Availability is
      // written exclusively through `save_membership_availability`, which
      // checks `membership_policy:manage`; the table has no UPDATE policy and
      // `reject_mutation` refuses an insert or a delete outright.
      'membership_settings:SELECT',
      'membership_status_history:SELECT',
      'membership_terms_acceptances:INSERT',
      'membership_terms_acceptances:SELECT',
      'memberships:INSERT',
      'memberships:SELECT',
      'memberships:UPDATE',
      // Phase 15. The stream, the receipts and the two views over them.
      // SELECT only on all four: `raise_notification` and
      // `mark_notifications_read` are the only writers and both run as the
      // table owner, so no session has a write privilege to misuse.
      'notification_feed:SELECT',
      'notification_reads:SELECT',
      'notification_summary:SELECT',
      'notifications:SELECT',
      // Phase 6. The payment ledger: SELECT only. post_payment and
      // reverse_payment are the only writers, and they run as the table owner.
      'other_income:SELECT',
      'payment_allocations:SELECT',
      'payment_channel_register:SELECT',
      'payment_channels:SELECT',
      'payment_collection_totals:SELECT',
      'payment_register:SELECT',
      'payment_registry_history:SELECT',
      'payment_registry_revisions:SELECT',
      'permissions:SELECT',
      // Phase 14. The PAR aggregate, SELECT only.
      'portfolio_at_risk:SELECT',
      'profiles:INSERT',
      'profiles:SELECT',
      'profiles:UPDATE',
      'reconciliation_register:SELECT',
      'repayment_frequencies:INSERT',
      'repayment_frequencies:SELECT',
      'repayment_frequencies:UPDATE',
      'role_permissions:SELECT',
      'roles:SELECT',
      'savings_account_register:SELECT',
      'savings_accounts:SELECT',
      'savings_accounts:UPDATE',
      'savings_transactions:SELECT',
      'savings_withdrawal_requests:SELECT',
      'transfer_register:SELECT',
      'trial_balance:SELECT',
      'user_roles:DELETE',
      'user_roles:INSERT',
      'user_roles:SELECT',
    ]);
  });

  it('grants nobody the ability to delete a profile or an audit record', async () => {
    const rows = await query<{ table_name: string; grantee: string }>(
      `select table_name, grantee
         from information_schema.role_table_grants
        where table_schema = 'public'
          and privilege_type = 'DELETE'
          and grantee in ('anon', 'authenticated')
          and table_name in ('profiles', 'audit_log')`,
    );

    // Records are archived or reversed, never deleted (ADR-006).
    expect(rows).toEqual([]);
  });

  it('defines a policy for every table that any role may reach', async () => {
    const rows = await query<{ tablename: string; policyname: string; cmd: string }>(
      `select tablename, policyname, cmd
         from pg_policies
        where schemaname = 'public'
        order by tablename, cmd, policyname`,
    );

    expect(rows.map((row) => `${row.tablename}:${row.cmd}`)).toEqual([
      // Phase 11. Read policies only, for the same reason the ledger has
      // none that write: every money-movement document is written by a
      // definer function that posts its journal in the same transaction.
      'account_reconciliations:SELECT',
      'account_transfers:SELECT',
      // Phase 4A. Read policies only, for the same reason. Each is gated on
      // `agency:reports` and branch-isolated; the borrower role holds no
      // `agency:*` capability at all, so the predicate is false for them and
      // every one of these tables returns nothing.
      // The Agency redesign, client Rule 6. A read policy only, gated on
      // `agency:reports` and scoped to the branch of the account the
      // assignment is for.
      'agency_account_staff:SELECT',
      // The Agency redesign. A read policy only, gated on `agency:reports`
      // and branch-isolated in the hoisted form, like every other agency
      // table. A borrower holds no agency capability, so the predicate is
      // false for them and the table returns nothing.
      'agency_cash_bankings:SELECT',
      'agency_cash_reconciliations:SELECT',
      // Phase 4E. SELECT only, gated on agency:reports and the branch,
      // with the branch rule restated inline so PostgreSQL can hoist it.
      'agency_commission_reconciliations:SELECT',
      'agency_commission_recoveries:SELECT',
      'agency_commission_settlements:SELECT',
      'agency_float_reconciliations:SELECT',
      'agency_float_replenishments:SELECT',
      'agency_float_trades:SELECT',
      'agency_payable_settlements:SELECT',
      // Phase 7, F16. Read policies only, on agency:reports. A category is
      // configuration every commission figure is computed from, so the
      // register is readable by anybody who may read an agency report and
      // writable through nothing but its three functions.
      'agency_provider_categories:SELECT',
      'agency_provider_category_revisions:SELECT',
      'agency_provider_float_accounts:SELECT',
      'agency_service_providers:SELECT',
      'agency_transaction_audit_log:SELECT',
      'agency_transaction_types:SELECT',
      'agency_transactions:SELECT',
      'audit_log:SELECT',
      // Phase 10. Read policies only: no session role writes a journal,
      // a ledger account or a branch — every one of those is a definer
      // function's job.
      // Polytos Phase 4. Read policies throughout, for the reason the Phase 2
      // and Phase 3 tables have none that write: every benefit and meeting
      // write is a definer function's. The two exceptions are the ones the
      // grant list above explains.
      'bank_deposits:SELECT',
      'beneficiary_relationships:SELECT',
      'benefit_assessment_snapshots:SELECT',
      'benefit_claim_documents:DELETE',
      'benefit_claim_documents:SELECT',
      'benefit_claims:SELECT',
      'benefit_death_confirmations:SELECT',
      'benefit_document_kinds:SELECT',
      'benefit_payments:SELECT',
      'branches:SELECT',
      'business_settings:SELECT',
      'business_settings:UPDATE',
      // Operational task 3. A read policy only, gated on capital:view and the
      // branch, with the branch rule restated inline so PostgreSQL can hoist
      // it — the form `rls-hoisting.test.ts` enforces.
      'capital_fundings:SELECT',
      'cash_account_kinds:SELECT',
      'cash_receipt_confirmations:SELECT',
      'client_guarantors:INSERT',
      'client_guarantors:SELECT',
      'client_guarantors:UPDATE',
      'client_identities:INSERT',
      'client_identities:SELECT',
      'client_identities:UPDATE',
      'client_merges:SELECT',
      'client_remarks:INSERT',
      'client_remarks:SELECT',
      'clients:INSERT',
      'clients:SELECT',
      'clients:UPDATE',
      'company_settings:SELECT',
      'company_settings:UPDATE',
      'expenses:SELECT',
      'finance_low_balance_thresholds:SELECT',
      'finance_settings:SELECT',
      'finance_settings:UPDATE',
      'guarantor_consent_terms:INSERT',
      'guarantor_consent_terms:SELECT',
      'guarantor_consent_terms:UPDATE',
      'guarantor_identities:INSERT',
      'guarantor_identities:SELECT',
      'guarantor_identities:UPDATE',
      // The guarantor merge register, SELECT only: written by
      // merge_guarantor_records and never by a role.
      'guarantor_merges:SELECT',
      'guarantors:INSERT',
      'guarantors:SELECT',
      'guarantors:UPDATE',
      'journal_entries:SELECT',
      'journal_lines:SELECT',
      'ledger_accounts:SELECT',
      // The legacy cutover. A read policy only, for the reason the ledger's are:
      // the rows are written by a definer function, and UPDATE and DELETE are
      // refused by trigger.
      'legacy_loan_imports:SELECT',
      // F3, for the same reason. A read policy on `loans:view`, and nothing
      // else: the rows are written by `approve_loan` as the table owner.
      'loan_agreed_total_variances:SELECT',
      'loan_business_details:INSERT',
      'loan_business_details:SELECT',
      'loan_business_details:UPDATE',
      // Phase 4. SELECT only on the breakdown and the snapshots: they are
      // written exclusively by `approve_loan`, which runs as the table owner.
      // No DELETE policy anywhere — a loan is cancelled, never deleted.
      //
      // The Phase 6 balance views are deliberately absent: a view cannot
      // carry a policy, which is exactly why `security_invoker = true`
      // matters. Their access comes from the base tables' policies, and the
      // `views` block below asserts every one of them sets it.
      'loan_client_snapshots:SELECT',
      // Phase 14. Read with `collateral:view`, written with
      // `collateral:manage`. Four policies, matching the four privileges: the
      // guard, not the policy, is what narrows editing and removal once the
      // money has moved.
      'loan_collateral:DELETE',
      'loan_collateral:INSERT',
      'loan_collateral:SELECT',
      'loan_collateral:UPDATE',
      // Phase 13. Read with `loans:view`, written with `loans:documents`.
      'loan_documents:DELETE',
      'loan_documents:INSERT',
      'loan_documents:SELECT',
      'loan_documents:UPDATE',
      'loan_guarantor_snapshots:SELECT',
      'loan_guarantors:DELETE',
      'loan_guarantors:INSERT',
      'loan_guarantors:SELECT',
      'loan_guarantors:UPDATE',
      'loan_identity_snapshots:SELECT',
      // Phase 5. SELECT and nothing else: the collection schedule is written
      // only by generate_loan_schedule, which runs as the table owner, so no
      // write privilege exists for a session to misuse.
      'loan_installment_carry_forwards:SELECT',
      'loan_installments:SELECT',
      // Phase 6. The payment ledger, likewise: post_payment and
      // reverse_payment are the only writers.
      'loan_payments:SELECT',
      // Phase 7. One policy, SELECT, delegating to the loan — and no write
      // policy, because no write grant exists to need one.
      'loan_penalties:SELECT',
      'loan_periods:SELECT',
      'loan_product_branches:DELETE',
      'loan_product_branches:INSERT',
      'loan_product_branches:SELECT',
      'loan_product_snapshots:SELECT',
      'loan_products:INSERT',
      'loan_products:SELECT',
      'loan_products:UPDATE',
      // Phase 14. SELECT with `recovery:view`, INSERT with
      // `recovery:record`, and nothing else — the table refuses UPDATE and
      // DELETE outright, so there is no write grant for a policy to gate.
      'loan_recovery_actions:INSERT',
      'loan_recovery_actions:SELECT',
      // F1 and F2. A read policy on `loans:view` and nothing else: both
      // registers are written by their own function, as the table owner.
      'loan_restatements:SELECT',
      'loan_salary_details:INSERT',
      'loan_salary_details:SELECT',
      'loan_salary_details:UPDATE',
      'loan_schedules:SELECT',
      'loan_take_ons:SELECT',
      'loans:INSERT',
      'loans:SELECT',
      'loans:UPDATE',
      // Polytos Phase 3. One SELECT policy each, and no write policy
      // anywhere: nothing a session does writes either table.
      'meeting_absence_notices:SELECT',
      'meeting_action_items:SELECT',
      'meeting_attendance:SELECT',
      'meeting_attendance_corrections:SELECT',
      'meeting_fine_payments:SELECT',
      'meeting_fines:SELECT',
      'member_beneficiaries:SELECT',
      'member_beneficiary_identities:SELECT',
      'member_loan_eligibility_snapshots:SELECT',
      'member_loan_savings_pledges:SELECT',
      // Polytos Phase 1. A policy for every operation `authenticated` was
      // granted, and no operation granted without one.
      // Polytos Phase 2. One policy per granted operation and no more: five
      // SELECTs and the single UPDATE on `savings_accounts`. There is no
      // INSERT policy anywhere in this phase, because nothing a session does
      // writes these tables directly — the posting functions do, and each
      // writes a journal in the same transaction.
      'membership_cards:SELECT',
      // One SELECT policy, shaped like the fee receipt's: staff within branch
      // scope, or the member reading their own.
      'membership_fee_carryovers:SELECT',
      'membership_fee_receipts:SELECT',
      'membership_meetings:SELECT',
      'membership_meetings:UPDATE',
      'membership_policy_assignments:SELECT',
      'membership_policy_transitions:SELECT',
      'membership_policy_versions:INSERT',
      'membership_policy_versions:SELECT',
      'membership_policy_versions:UPDATE',
      // Polytos Phase 8. A read policy and no more: the settings screen
      // shows what the business is offering to anybody with
      // `membership:view`, and every write goes through
      // `save_membership_availability`.
      'membership_settings:SELECT',
      'membership_status_history:SELECT',
      'membership_terms_acceptances:INSERT',
      'membership_terms_acceptances:SELECT',
      'memberships:INSERT',
      'memberships:SELECT',
      'memberships:UPDATE',
      // Phase 15. SELECT only on both, matching the only privileges granted.
      // The notification policy is three independent narrowings — the
      // capability of the thing it is about, an optional person, an optional
      // branch; the receipt policy is "mine and nobody else's".
      'notification_reads:SELECT',
      'notifications:SELECT',
      'other_income:SELECT',
      'payment_allocations:SELECT',
      'payment_channels:SELECT',
      'payment_registry_revisions:SELECT',
      'permissions:SELECT',
      'profiles:INSERT',
      'profiles:SELECT',
      'profiles:UPDATE',
      'repayment_frequencies:INSERT',
      'repayment_frequencies:SELECT',
      'repayment_frequencies:UPDATE',
      'role_permissions:SELECT',
      'roles:SELECT',
      'savings_accounts:SELECT',
      'savings_accounts:UPDATE',
      'savings_transactions:SELECT',
      'savings_withdrawal_requests:SELECT',
      'user_roles:DELETE',
      'user_roles:INSERT',
      'user_roles:SELECT',
    ]);
  });

  it('scopes every policy to authenticated, never to anon or to everyone', async () => {
    const rows = await query<{ policyname: string; roles: string }>(
      `select policyname, roles::text as roles
         from pg_policies
        where schemaname = 'public'
          and roles::text <> '{authenticated}'`,
    );

    expect(rows).toEqual([]);
  });

  it('leaves the reference tables with no policy at all', async () => {
    // Nothing reads them from a session. Opening them would disclose how many
    // clients and loans the business has.
    const rows = await query<{ tablename: string }>(
      `select distinct tablename from pg_policies
        where schemaname = 'public'
          and tablename in ('reference_formats', 'reference_sequences')`,
    );

    expect(rows).toEqual([]);
  });

  it('restricts every unconditional policy to non-sensitive vocabulary', async () => {
    const rows = await query<{ tablename: string; qual: string | null }>(
      `select tablename, qual from pg_policies where schemaname = 'public'`,
    );

    // The tables a signed-in user may read without qualification: the three
    // vocabularies — role names, capability names, and the mapping between
    // them — and, as of Phase 13, the guarantor undertaking. None names a
    // person or an amount.
    //
    // The undertaking belongs in this set for the same reason the
    // vocabularies do: it is the business's own published document, with no
    // personal data in it, and the people most entitled to re-read it are
    // the guarantors who signed it — who hold a borrower's portal login and
    // nothing more. Gating it on a capability would hide a contract from the
    // person bound by it.
    const unconditional = rows
      .filter((row) => row.qual === 'true')
      .map((row) => row.tablename)
      .sort();

    expect([...new Set(unconditional)]).toEqual([
      // Polytos Phase 4. Two more vocabularies, and they belong here for
      // exactly the reason the other four do: one is a list of words for
      // family relationships, the other a list of document names. Neither
      // names a person or an amount, and every beneficiary and claim form has
      // to render both.
      //
      // `beneficiary_relationships.condolence_eligible` is the only column on
      // either that carries a *rule*, and it is NULL on every row — the
      // client has not defined an eligible family member — so reading the
      // table discloses no entitlement either.
      'beneficiary_relationships',
      'benefit_document_kinds',
      // Polytos Phase 7, F17. The two payment registers, and they belong
      // here for the reason the vocabularies do. `payment_channels` *is* the
      // payment-method dropdown and `cash_account_kinds` *is* the word on
      // the face of every cash account, so a capability on either would hide
      // a channel's name from a cashier entitled to take money through it —
      // and from the member reading their own receipt in the portal, who
      // holds a borrower's login and nothing more.
      //
      // What they carry is a code, a display name, a description, which cash
      // kind the money lands in, and booleans about how an account of that
      // kind is opened. The figures that *are* sensitive were deliberately
      // kept out: the floors live in `finance_low_balance_thresholds` behind
      // `settings:view`, and the change history in
      // `payment_registry_revisions` behind `finance:settings`. Splitting
      // them is what lets these two be open.
      'cash_account_kinds',
      'guarantor_consent_terms',
      'payment_channels',
      'permissions',
      'role_permissions',
      'roles',
    ]);

    // And the claim that it carries nothing personal, asserted rather than
    // assumed: a column named after a person or a sum would make the policy
    // above wrong.
    const columns = await query<{ table_name: string; column_name: string }>(
      `select table_name, column_name from information_schema.columns
        where table_schema = 'public'
          and table_name in (
            'guarantor_consent_terms',
            'beneficiary_relationships',
            'benefit_document_kinds',
            'cash_account_kinds',
            'payment_channels')`,
    );

    /**
     * Where the published wording lives in a column called `name`.
     *
     * Phase 7, F17. On the four vocabularies it is `label`, which the pattern
     * below does not match, so nothing had to be excepted. The two payment
     * registers call it `name`, because that is what it is: the Owner's word
     * for a channel or a cash kind, as a dropdown shows it. Excepted by table
     * *and* column rather than by loosening the pattern, so a `client_name`
     * appearing on either of these tables later would still fail.
     */
    const PUBLISHED_NAME = new Set(['cash_account_kinds.name', 'payment_channels.name']);

    for (const { table_name, column_name } of columns) {
      if (PUBLISHED_NAME.has(`${table_name}.${column_name}`)) continue;

      // `label` is permitted: on all three it is the published wording, not
      // anybody's name. The pattern below matches `name$`, which `label`
      // is not, so nothing has to be excepted.
      expect(column_name, `${table_name} column`).not.toMatch(
        /name$|phone|nin|amount|salary|balance/i,
      );
    }
  });

  it('gates every other read policy on a capability or on the caller themselves', async () => {
    const rows = await query<{
      tablename: string;
      policyname: string;
      qual: string | null;
    }>(
      `select tablename, policyname, qual
         from pg_policies
        where schemaname = 'public'
          and cmd = 'SELECT'
          and tablename not in
              ('permissions', 'role_permissions', 'roles', 'guarantor_consent_terms',
               -- Polytos Phase 4. Two more published vocabularies, read
               -- without qualification for the reason the other four are.
               'beneficiary_relationships', 'benefit_document_kinds',
               -- Polytos Phase 7, F17. The two payment registers, read
               -- without qualification for the same reason: each *is* the
               -- wording a screen shows, and neither carries a figure. The
               -- test above states the whole argument.
               'cash_account_kinds', 'payment_channels')`,
    );

    expect(rows.length).toBeGreaterThan(0);

    /**
     * Policies that delegate instead of restating.
     *
     * `loan_periods` is visible exactly when its loan is, and it says so by
     * testing `exists (select 1 from public.loans ...)`. That sub-select is
     * itself subject to the SELECT policy on `loans`, so the row is gated by
     * that policy rather than by a capability named here.
     *
     * Delegating is the stronger choice: the alternative is a second copy of
     * the loans rule — including its borrower self-clause — which could drift
     * from the original and quietly widen or narrow access. So the assertion
     * for these tables is that the delegation is actually present, which is a
     * more specific check than the regex below rather than an exemption from
     * it.
     */
    // PostgreSQL normalises `public.loans` to `loans` when it stores the
    // expression, so the needle is the normalised form.
    const DELEGATES_TO: Readonly<Record<string, RegExp>> = {
      loan_periods: /FROM loans\b/,
      // Phase 5. Both delegate the same way, and both additionally require
      // `schedules:view` of a staff caller — so for these two the assertion
      // below checks the delegation *and* the capability, which is stronger
      // than either branch alone.
      loan_installments: /FROM \(?loans l\b/,
      loan_schedules: /FROM \(?loans l\b/,
      // Phase 6. The payment ledger delegates to the loan; allocations
      // delegate to the payment.
      loan_payments: /FROM \(?loans l\b/,
      // This one delegates *entirely*, with no capability of its own, and
      // that is load-bearing rather than lax: the balance views aggregate
      // allocations, so a role that could read a payment but not its
      // allocations would see a silently under-reported balance. Making the
      // two visibilities one visibility is the point.
      payment_allocations: /FROM loan_payments lp\b/,
    };

    /** Policies that must also name a capability, on top of delegating. */
    const ALSO_REQUIRES_CAPABILITY = new Set([
      'loan_installments',
      'loan_schedules',
      'loan_payments',
    ]);

    for (const row of rows) {
      const delegate = DELEGATES_TO[row.tablename];

      if (delegate !== undefined) {
        expect(row.qual ?? '', `${row.tablename}.${row.policyname}`).toMatch(delegate);

        if (ALSO_REQUIRES_CAPABILITY.has(row.tablename)) {
          expect(
            row.qual ?? '',
            `${row.tablename}.${row.policyname} must also gate on a capability`,
          ).toContain('user_has_permission');
        }

        continue;
      }

      expect(
        /user_has_permission|current_profile_id|is_active/.test(row.qual ?? ''),
        `${row.tablename}.${row.policyname}`,
      ).toBe(true);
    }
  });

  it('gates every write policy on a capability', async () => {
    const rows = await query<{
      tablename: string;
      policyname: string;
      cmd: string;
      qual: string | null;
      with_check: string | null;
    }>(
      `select tablename, policyname, cmd, qual, with_check
         from pg_policies
        where schemaname = 'public' and cmd <> 'SELECT'`,
    );

    expect(rows.length).toBeGreaterThan(0);

    for (const row of rows) {
      const expression = `${row.qual ?? ''} ${row.with_check ?? ''}`;
      expect(
        /user_has_permission|current_profile_id/.test(expression),
        `${row.tablename}.${row.policyname} (${row.cmd})`,
      ).toBe(true);
    }
  });
});

/**
 * Views, which are a Row Level Security bypass unless told otherwise.
 *
 * A PostgreSQL view runs as its **owner** by default, so a view over a
 * policy-protected table hands every row to anybody who can select from the
 * view. `security_invoker = true` makes the caller's policies apply instead.
 *
 * Phase 6 introduced the first views in this schema — the derived balance
 * views — and these assertions exist so a later one cannot quietly
 * reintroduce the bypass.
 */
describeDb('views', () => {
  it('sets security_invoker on every view, so policies still apply', async () => {
    const rows = await query<{ relname: string; invoker: string | null }>(
      `select c.relname,
              (select option_value from pg_options_to_table(c.reloptions)
                where option_name = 'security_invoker') as invoker
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'v'
        order by c.relname`,
    );

    // There are views, so this is a real check rather than a vacuous one.
    expect(rows.length).toBeGreaterThan(0);

    /**
     * The one documented exception, Phase 9.
     *
     * `company_identity` exposes the company's own name, locale, timezone,
     * logo and brand colour to every signed-in user, borrowers included —
     * because a borrower seeing the name of the software instead of the name
     * of the lender they owe money to is what the pre-Phase-9 portal did.
     *
     * RLS decides rows, not columns, and there is one row here, so no policy
     * can say "the name but not the tax number". The view is safe because of
     * what it selects: five public-facing columns, no parameter, no row
     * choice, and nothing of anyone's money in it. Everything sensitive stays
     * on `company_settings` behind `settings:view`.
     *
     * Listed by name rather than skipped by a pattern, so a second definer
     * view cannot arrive without this test being edited and the reason
     * written down. The column list is asserted below.
     */
    const DEFINER_BY_DESIGN = new Set(['company_identity']);

    for (const row of rows) {
      if (DEFINER_BY_DESIGN.has(row.relname)) {
        expect(row.invoker, `${row.relname} is definer by design`).not.toBe('true');
        continue;
      }

      expect(row.invoker, `${row.relname} must set security_invoker`).toBe('true');
    }
  });

  it('exposes nothing sensitive through the one definer view', async () => {
    // The protection on `company_identity` is its column list, so the column
    // list is the thing to assert. A later migration adding `phone` or
    // `tax_identification_number` to it would hand the business's
    // registration details to every borrower.
    const rows = await query<{ column_name: string }>(
      `select column_name
         from information_schema.columns
        where table_schema = 'public' and table_name = 'company_identity'
        order by column_name`,
    );

    // Phase 12 widened this, and the reason is worth keeping next to the
    // list. The registration and tax numbers are still absent and still
    // behind `settings:view`. What was added is the set of details the
    // company publishes on its own flyer — the tagline, the two phone
    // numbers, the postal and physical address — because a receipt that
    // cannot print the lender's phone number is not a receipt anybody can
    // act on, and a borrower has to be able to read one.
    expect(rows.map((row) => row.column_name)).toEqual([
      'address_line1',
      'address_line2',
      'brand_primary_color',
      'city',
      'company_name',
      'country',
      'currency_code',
      'locale',
      'logo_path',
      'phone',
      'phone_secondary',
      'postal_address',
      'tagline',
      'timezone',
    ]);
  });

  it('creates exactly the expected views, and no more', () => {
    return query<{ relname: string }>(
      `select c.relname
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'v'
        order by c.relname`,
    ).then((rows) => {
      expect(rows.map((row) => row.relname)).toEqual([
        // Phase 8. The reporting views: the collection sheet, the two
        // dashboard summaries, the loan register and the payment register.
        // Every one aggregates or joins the views below rather than
        // recomputing anything, and every one is `security_invoker` — a
        // reporting view that ran as its owner would be the most valuable
        // single object in the schema to an attacker.
        //
        // None is materialised, deliberately. A materialised view is owned
        // data with no caller to be read on behalf of, so Row Level Security
        // cannot apply to it at all. Phase 7 noted one might help a larger
        // portfolio; Phase 8 declines it for that reason.
        // Phase 10. The three ledger views.
        // Phase 11. Five more: one register per money-movement document, and
        // the general ledger every financial drill-down reads.
        // Polytos Phase 4. Five registers and the portal's read. Every one is
        // `security_invoker`, so the policies beneath decide what a caller sees —
        // and `benefit_claim_portal_view` carries the member's disclosure policy
        // as its column list, so a portal screen cannot render an assessor's note
        // by accident and a future `select *` cannot reintroduce one.
        // Phase 4D. Four operational registers: the records an officer has to
        // act on - a count waiting for a second signature, a settlement
        // recorded by mistake - which the Phase 4C reporting views do not
        // list. Each is `security_invoker` over a table whose policies
        // already decide what a branch may see.
        // The Agency redesign, client Rule 6. The roster: who may operate
        // which agent account, with who assigned them and when.
        // `security_invoker`, so the table's own branch-scoped policy
        // decides the rows.
        'agency_account_operators',
        // Operational task 2. Every registered agent account on either
        // float model, with the partner's own account number and agent
        // identifier. `security_invoker`, so the register's own
        // branch-scoped policy decides the rows.
        'agency_agent_account_register',
        // The Agency redesign. Cash bankings with their branch, both
        // accounts and the people who banked, recorded, verified and
        // reversed them. `security_invoker`, so the table's own
        // branch-scoped policy decides the rows.
        'agency_cash_banking_register',
        'agency_cash_reconciliation_register',
        // Phase 4E. Commission per agent line and per calendar month, the
        // statement-period and float-trade registers, and the two Mobile
        // Money reports.
        'agency_commission_by_line',
        // The Owner's decision 3: commission earned and settled per day per
        // agent account, with no daily outstanding column because
        // outstanding is a position and lives in the balances view below.
        'agency_commission_daily',
        'agency_commission_line_balances',
        'agency_commission_monthly',
        'agency_commission_reconciliation_register',
        'agency_commission_settlement_register',
        'agency_commission_summary',
        'agency_daily_cash_movement',
        'agency_end_of_day_exceptions',
        'agency_float_balances',
        'agency_float_reconciliation_register',
        'agency_float_trade_register',
        'agency_mobile_money_consolidated',
        'agency_mobile_money_dashboard',
        'agency_payable_settlement_register',
        'agency_payable_summary',
        // Phase 7, F16. The category register as the Owner's configuration
        // screen reads it, and the audit history with the actor named. Both
        // security_invoker, so the register table's own select policy —
        // agency:reports — decides what comes back.
        'agency_provider_category_history',
        'agency_provider_category_register',
        // Operational task 5. Each activation precondition answered
        // separately. `security_invoker` over the provider registry.
        'agency_provider_readiness',
        // Phase 7 §5. The service register: what each provider actually
        // offers, with its own ceiling and its commission. `security_invoker`,
        // so `agency_services`' own select policy decides the rows rather
        // than the view's owner.
        'agency_service_register',
        'agency_transaction_history',
        'agency_variance_report',
        'benefit_claim_portal_view',
        'benefit_claim_register',
        'benefit_payment_register',
        'branch_cash_position',
        // Phase 7 §10. The per-branch total, split out of branch_cash_position
        // when that view went long so it cannot be double-counted.
        'branch_liquidity',
        // Operational task 3. Capital introduced, with its kind, its
        // evidence, both ledger accounts and the whole maker-checker
        // trail. `security_invoker` over `capital_fundings`, whose own
        // branch-scoped policy decides the rows.
        'capital_funding_register',
        // Decision A. Booked, pending confirmation and available, per cash
        // account. One row per account and no aggregate column, because a
        // branch total is never a funding source.
        'cash_account_availability',
        'cash_account_kind_register',
        // The legacy cutover. The Secretary's worklist: clients still missing a
        // required personal detail, which details are missing, and whether they
        // are currently repaying.
        'client_incomplete_profiles',
        'collections_today',
        // Phase 9. The company's own identity, readable by every signed-in
        // user including borrowers. The only SECURITY DEFINER view in the
        // schema, and the test above says why.
        'company_identity',
        // Phase 7 §10. Today's receipts, a row per payment channel. The four
        // columns it replaces named four channels.
        'dashboard_collection_by_method',
        'dashboard_collection_summary',
        'dashboard_portfolio_summary',
        'expense_register',
        'general_ledger',
        // Phase 14. The guarantor register: every guarantee with its
        // exposure, and whether the undertaking still binds.
        'guarantor_exposure',
        'income_register',
        'ledger_account_balances',
        // Phase 14. Aging is a presentation of `days_past_due`, bucketed in
        // one `case` so a screen and a report cannot disagree about which
        // bucket a loan is in.
        'loan_aging',
        'loan_application_profile',
        // Phase 6. Balances are derived rather than stored, so a reversal
        // changes every figure the instant it commits.
        'loan_balances',
        'loan_collateral_register',
        // Phase 7. Delinquency is derived too — arrears, lateness, grace and
        // penalty eligibility are computed on every read from the schedule,
        // the ledger and the business date, so no process has to run and no
        // column can go stale.
        'loan_collection_schedule',
        'loan_delinquency',
        'loan_guarantor_evidence',
        'loan_guarantor_register',
        'loan_installment_coverage',
        'loan_obligations',
        'loan_penalty_coverage',
        'loan_portfolio_report',
        // Phase 12. The product catalogue.
        'loan_product_catalogue',
        // Phase 14. The chase, per action and per loan. Whether a promise was
        // kept is derived from posted payments, so a reversal un-keeps one
        // without anybody remembering to.
        'loan_recovery_register',
        'loan_recovery_status',
        // Phase 13. The loan module's register: the loan, its product, its
        // collection state and its guarantor count.
        'loan_workflow_register',
        // Polytos Phase 1. A membership with its member's name and the policy
        // version governing it, as one read rather than a membership query
        // followed by a client lookup per row.
        // Polytos Phase 2. A savings balance is a sum over the subledger and
        // never a stored column, so it is a view — and the register and the
        // contribution months are built on it rather than re-deriving it.
        // Polytos Phase 3. One row per live membership with the ceiling their
        // savings support, and member loans with their frozen eligibility
        // evidence beside them — each the one read a dashboard or a panel
        // makes, rather than a function call per member.
        'meeting_absence_notice_register',
        'meeting_attendance_register',
        'meeting_fine_register',
        'member_beneficiary_register',
        'member_loan_eligibility',
        'member_loan_register',
        'member_savings_balances',
        'member_savings_contributions',
        'membership_meeting_register',
        'membership_register',
        // Phase 15. The caller's notifications, each with whether that caller
        // has read it, and the one-row count the bell shows.
        'notification_feed',
        'notification_summary',
        'payment_channel_register',
        'payment_collection_totals',
        'payment_register',
        // Phase 14. PAR1/7/30/60/90 and the aging buckets, for the whole
        // active book and sliced by branch and by product.
        'payment_registry_history',
        'portfolio_at_risk',
        'reconciliation_register',
        'savings_account_register',
        'transfer_register',
        'trial_balance',
      ]);
    });
  });

  it('grants a view nothing but SELECT, and nothing at all to anon', async () => {
    // Supabase's ALTER DEFAULT PRIVILEGES grants every privilege on a new
    // object in `public` to both `anon` and `authenticated`, and
    // `revoke all from public` does not remove them because they were granted
    // to the roles by name. Each role has to be named in the REVOKE.
    //
    // This assertion is here because the first draft of migration
    // 20261006000400 omitted it, and a financial view arrived with INSERT,
    // UPDATE, DELETE and TRUNCATE granted to anonymous visitors.
    const rows = await query<{
      grantee: string;
      table_name: string;
      privilege_type: string;
    }>(
      `select g.grantee, g.table_name, g.privilege_type
         from information_schema.role_table_grants g
         join pg_class c on c.relname = g.table_name
         join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
        where c.relkind = 'v'
          and g.table_schema = 'public'
          and g.grantee in ('anon', 'authenticated')
        order by g.grantee, g.table_name, g.privilege_type`,
    );

    for (const row of rows) {
      expect(
        `${row.grantee}:${row.privilege_type}`,
        `${row.table_name} grants ${row.privilege_type} to ${row.grantee}`,
      ).toBe('authenticated:SELECT');
    }

    // And every view is readable by a signed-in caller, so the revoke did not
    // go too far.
    // One row per view: three from Phase 6, three from Phase 7, five from
    // Phase 8's reporting layer, one from Phase 9, three from Phase 10 and
    // five from Phase 11 — four document registers and the general ledger —
    // one from Phase 12, the product catalogue, three from Phase 13 — the
    // application profile, a loan's guarantor register and the frozen
    // guarantor evidence — and six from Phase 14: aging, the PAR aggregate,
    // the security register, the recovery register and its per-loan rollup,
    // and the guarantor exposure register, one from Polytos Phase 1 — the
    // membership register — and three from Polytos Phase 2: the savings
    // balance, the savings register built on it and the contribution months.
    // Counted here because the names are already enumerated above; what this
    // assertion is for is the *privilege*, and the count catches a view that
    // arrived with more than SELECT — which is exactly what the Phase 10
    // views did in their first draft, and what the Polytos Phase 2 tables did
    // in theirs, until these assertions said so.
    // Two more from Polytos Phase 3: the member-loan eligibility register
    // and the member-loan register. And six from Polytos Phase 4: the claim
    // register and the portal's read of it, the beneficiary register, the
    // payment register, the meeting register and the attendance register.
    // Eleven from agency banking: the seven Phase 4C reporting views — float
    // balances, transaction history, the commission and payable summaries,
    // the variance report, the daily cash movement and the end-of-day
    // exceptions — and the four Phase 4D operational registers, which list
    // the records an officer has to act on rather than reporting a total.
    // Seven more from Phase 4E: commission per agent line and per calendar
    // month, the statement-period and float-trade registers, the two Mobile
    // Money reports, and the per-line commission balances the first and last
    // of those are built from — a view rather than a DEFINER function call,
    // so the reader's own ledger permission and branch rule apply.
    // And one from the Agency redesign, the Owner's decision 3: commission
    // earned and settled per day per agent account. Also a view rather than a
    // function, for the same reason — it reads the posted transactions and
    // GL 1310, so the reader's own `ledger:view` and branch rule decide what
    // it returns.
    // And one from Decision A: `cash_account_availability`, the per-account
    // booked / pending / available figures. A view rather than a function for
    // the same reason again — the reader's own `ledger:view` decides.
    // And three from the operational tasks: the agent-account register
    // (task 2), the capital register (task 3) and the provider readiness
    // view (task 5). Views rather than functions for the same reason — each
    // reads tables whose own policies decide what the reader may see.
    // And two from Phase 7 F16: the category register and its audit history,
    // both security_invoker, so the register table's own select policy
    // decides what either returns.
    // And three from Phase 7 F17: the cash-kind register, the payment-channel
    // register and the payment registries' shared audit history. All three
    // security_invoker, which is what lets the first two be read by every
    // signed-in caller while the floors each carries come back NULL for a
    // reader without `settings:view`, and the history not at all for one
    // without `finance:settings`.
    // And one from Phase 7 §5: `agency_service_register`, also
    // security_invoker, over the services an Owner has configured.
    // And one from the legacy cutover: `client_incomplete_profiles`, the
    // Secretary's worklist of clients still missing a personal detail. Also
    // security_invoker, so the clients table's own policy decides what it
    // returns. Its first draft granted select without revoking first and
    // arrived with DELETE granted to anonymous visitors — the second time
    // this assertion has caught exactly that, and why it counts.
    expect(rows.filter((row) => row.grantee === 'authenticated')).toHaveLength(82);
  });
});

describeDb('privileged functions', () => {
  it('marks exactly the intended functions SECURITY DEFINER', async () => {
    const rows = await query<{ proname: string }>(
      `select p.proname
         from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.prosecdef = true
        order by p.proname`,
    );

    // Stated exhaustively. SECURITY DEFINER means "runs as the table owner",
    // so a function gaining it by accident gains the ability to ignore every
    // policy in the system.
    expect(rows.map((row) => row.proname)).toEqual([
      // Polytos Phase 1. The re-acceptance route: it records the member's
      // acceptance of a newly published policy version and moves them onto
      // it in one transaction, and it is the only route by which
      // `memberships.policy_version_id` changes. DEFINER because it writes
      // two tables a session may not write between, and it checks
      // `membership:manage_policies` on the session itself.
      'accept_membership_policy_version',
      // Polytos Phase 1. Which version is in force. DEFINER so that the rule
      // the enrolment trigger enforces and the answer a screen reads are one
      // rule; it returns an id, and the row behind it stays behind the
      // select policy.
      // Operational task 5. Makes a provider live once every precondition holds, records who authorized it and under what instrument, and refuses the registrant.
      'activate_agency_provider',
      'active_membership_policy_id',
      // Polytos Phase 4. Every write path in the benefit and meeting modules
      // is a definer function, because every one of them enforces something a
      // session must not be able to skip: the capability, the separation of
      // duties, the policy gate, the evidence check, the journal. The
      // guards and the number-minting triggers are definer for the reason
      // every earlier phase's are — they read `profiles` and the reference
      // counter, neither of which a caller may reach.
      //
      // `benefit_claim_eligibility`, `medical_benefit_consumed`,
      // `benefit_summary` and `benefit_expense_by_type` are definer *reads*,
      // each with an explicit capability check: a cap computed from a partial
      // view of a member's history is a cap that over-approves, and a
      // business-wide aggregate has no row for a policy to filter. ADR-057's
      // rule, and the registers that report per-member rows are
      // `security_invoker` views instead.
      'add_meeting_action_item',
      // Phase 4B: the transaction engine. DEFINER because each writes the ledger
      'agency_actor',
      // Phase 4E. The Mobile Money engine: the float-trade lifecycle, the
      // commission payout, its recovery, the statement reconciliation, the
      // agent-line administration and the guards and readers they use.
      // Every one pins search_path and checks a capability before it reads
      // an argument, except the readers, which are revoked from every role.
      'agency_agent_line_obligations',
      // The Agency redesign. Client Rule 5's guard: DEFINER for the reason
      // every other agency guard is, because it reads `ledger_accounts` to
      // check that a banking moves cash at hand to bank, both at the
      // recording branch — an invariant spanning two tables, which a CHECK
      // cannot express. Not reachable by a signed-in user: a trigger fires as
      // the table owner, so the default EXECUTE grant is revoked.
      //
      // `agency_cash_banking_revision_guard` is deliberately absent: it reads
      // nothing but the row being updated, so it needs no privilege of its
      // own and is a plain `plpgsql` trigger with a pinned search_path. The
      // four RPCs are below, in their alphabetical places.
      'agency_cash_banking_guard',
      // The Agency redesign, client Rule 6. The roster's functions.
      // `agency_may_operate_account` and `assert_agency_account_operator` are
      // DEFINER because they read the roster for *another* profile — a
      // checker asking whether the recorder was assigned — and that table's
      // policy is scoped to the reader. The two guards and
      // `agency_staffing_actor` fire or resolve as the table owner and are
      // revoked from every exposed role.
      'agency_commission_earned_by_line',
      'agency_commission_for',
      'agency_commission_outstanding',
      'agency_commission_outstanding_by_line',
      'agency_commission_reconcile',
      'agency_commission_recovery_outstanding_by_line',
      'agency_commission_settlement_destination_guard',
      // Phase 4A. Three trigger guards and two assertion helpers. The guards
      // are DEFINER because each reads a second table to check an invariant a
      // CHECK constraint cannot reach; none of them is reachable by a signed-in
      // user, because a trigger fires as the table owner and needs no EXECUTE
      // grant, so the default one is revoked.
      'agency_float_account_guard',
      'agency_float_account_immutable_identity',
      // Operational task 5. Refuses float that would take a provider above the facility it approved. A trigger, so it holds however the row arrives.
      'agency_float_facility_guard',
      'agency_float_reconciliation_guard',
      'agency_float_replenishment_guard',
      'agency_float_trade_operator_guard',
      'agency_float_trade_revision_guard',
      // Operational task 5. Refuses a posting above its service's approval threshold unless the recorded verifier holds agency:verify_high_value.
      'agency_high_value_authority_guard',
      'agency_locked_commission_settlement',
      'agency_locked_payable_settlement',
      // Phase 4B-S: branch authorization and per-account balance serialization
      'agency_locked_transaction',
      // Phase 4B-S. What is still held on one provider's behalf, used by the
      // payable floor. DEFINER so it can read the ledger a counter officer
      // cannot join across; revoked from authenticated, called only from
      // post_agency_transaction().
      'agency_may_operate_account',
      'agency_payable_outstanding',
      'agency_provider_accounts_guard',
      // Operational task 5. Governs the is_active transition, so going live is not something a bare UPDATE can do.
      'agency_provider_activation_guard',
      // Operational task 2. Refuses a float replenishment, reconciliation or trade against an agent account that owns no float.
      // Operational task 1. Governs the transition out of provisional, so a
      // provider's terms cannot be confirmed without naming who approved
      // them and the agreement they were checked against — nor by the person
      // who registered it.
      'agency_provider_terms_approval_guard',
      'agency_requires_float_account',
      // Refuses an agency provider's sole-officer marker that the staffing
      // does not support. A trigger, so unreachable by a signed-in user, and
      // DEFINER because the question it asks is about every member of staff's
      // roles. 20261209000200.
      'agency_sole_officer_flags_guard',
      'agency_staffing_actor',
      'agency_transaction_guard',
      // Phase 4A readiness gate: refuses any transaction past draft whose
      // provider is still provisional or inactive, or whose type states no
      // maximum. Also a trigger, also unreachable by a signed-in user.
      'agency_transaction_live_readiness_guard',
      // Phase 4D. A trigger that counts changes to the figures, so a verifier
      // can be made to quote the version they reviewed. Revoked from every
      // exposed role: nothing but the trigger calls it.
      'agency_transaction_operator_guard',
      'agency_transaction_revision_guard',
      // Phase 4D. Records the version the second officer was handed, so a
      // verification that quotes nothing is refused once the money moves
      // after submission. Also a trigger, also unreachable by a user.
      'agency_transaction_submitted_revision',
      'apply_eligible_penalties',
      'approve_agency_cash_reconciliation',
      'approve_agency_float_reconciliation',
      // Operational task 1. A second person confirms a partner's commission terms against the signed agreement.
      'approve_agency_provider_terms',
      'approve_benefit_claim',
      'approve_expense',
      'approve_loan',
      // F3. The Owner's acceptance of an agreed total beyond the configured
      // tolerance. DEFINER because it writes the five approval columns on the
      // loan, which `loans_guard_transition` refuses to anybody writing them
      // directly, and because it writes the audit row itself. It checks
      // `loans:approve_total_variance` — owner_admin alone — before it reads
      // its arguments.
      'approve_loan_total_variance',
      'approve_reconciliation',
      'approve_transfer',
      'assert_agency_account_operator',
      'assert_agency_float_available',
      // Phase 7 §11.21. A row trigger on `agency_transactions`: it refuses a
      // new transaction through a retired service and lets a reversal of an
      // old one through. DEFINER so the trigger can read `agency_services`
      // whatever the posting session may select, and granted to nobody —
      // revoked from public, anon and authenticated alike, because a trigger
      // function has no caller to check.
      'assert_agency_service_offered',
      'assert_agency_settlement_account',
      'assert_cash_account',
      'assert_cash_available',
      'assert_cash_funds_available',
      'assert_owner_admin_remains',
      // Phase 7 §11.21. The same rule for a retired payment channel, on each
      // table that records a payment method. Historical rows are never
      // revalidated, so retiring a channel cannot invalidate what is already
      // posted. DEFINER and granted to nobody, for the same reason.
      'assert_payment_channel_offered',
      'assert_postable_account',
      // Polytos Phase 3. The member-loan eligibility assessment a screen
      // reads. DEFINER because it checks `member_loans:view_eligibility` on
      // the session itself and then reads tables a caller may not join
      // across; it restates the branch rule the policy on `memberships`
      // states, because the policies do not run for a definer function and
      // that is the whole privilege-escalation risk one carries.
      'assert_spendable_account',
      'assess_benefit_claim',
      'assess_meeting_fine',
      'assess_meeting_fines',
      'assess_member_loan_eligibility',
      'assign_agency_account_staff',
      'attach_benefit_document',
      'audit_actor_label',
      'audit_agency_configuration_change',
      'audit_attendance_corrected',
      'audit_beneficiary_decided',
      'audit_beneficiary_registered',
      'audit_benefit_claim_decided',
      'audit_benefit_claim_opened',
      'audit_benefit_document_checked',
      'audit_benefit_payment',
      'audit_client_change',
      'audit_client_guarantor_change',
      'audit_client_identity_change',
      'audit_client_remark_added',
      'audit_guarantor_change',
      'audit_guarantor_identity_change',
      'audit_loan_change',
      // Phase 13. Records that a loan's guarantor evidence was frozen at
      // approval — the kind and the row count, never the contents.
      'audit_loan_guarantors_frozen',
      // Phase 12. A product holds the rate the business lends at, so a
      // change to one is audited the way a change to business_settings is.
      'audit_loan_product_change',
      'audit_loan_schedule_generated',
      'audit_loan_snapshot_created',
      'audit_loan_terms_locked',
      // Polytos Phase 1. The three membership audit triggers.
      // Polytos Phase 2. The audit triggers, the number minters, the guards
      // and the posting functions. Every posting function is DEFINER
      // because it writes a journal, and no session may write one; every
      // guard is DEFINER because it reads `user_has_permission` and
      // `current_profile_id`. EXECUTE is revoked from anon and
      // authenticated on all of them but the ones listed in the next
      // assertion.
      // Polytos Phase 3. Two statement-level audit triggers: one records that
      // an eligibility assessment was frozen onto a loan, the other that
      // savings capacity was pledged to it and returned when it closed.
      // Neither carries a name, a phone number or a savings balance — the
      // trail is read by `audit:view`, which is broader than
      // `loans:view_sensitive`.
      'audit_meeting_event',
      'audit_member_loan_assessed',
      'audit_member_loan_pledge',
      'audit_membership_card_change',
      'audit_membership_change',
      'audit_membership_fee_carryover',
      'audit_membership_fee_change',
      'audit_membership_policy_change',
      'audit_membership_terms_accepted',
      'audit_payment_allocated',
      'audit_payment_change',
      'audit_penalty_applied',
      'audit_policy_update_event',
      'audit_profile_change',
      'audit_savings_account_change',
      'audit_savings_transaction',
      'audit_savings_withdrawal_change',
      'audit_settings_change',
      'audit_user_role_change',
      // Phase 4B-S. Authorises a commission figure that differs from the
      // provider's configured terms. owner_admin only; its refusals are
      // asserted in tests/db/agency-transaction-engine.test.ts.
      'authorise_agency_commission_exception',
      'backfill_ledger_history',
      'bank_deposit_actor',
      'bank_deposits_assign_number',
      'begin_benefit_verification',
      'begin_membership_policy_transition',
      'benefit_blocked_reason',
      'benefit_claim_documents_delete_guard',
      'benefit_claim_documents_guard',
      'benefit_claim_eligibility',
      'benefit_claims_assign_number',
      'benefit_claims_guard',
      'benefit_claims_guard_availability',
      'benefit_death_confirmations_guard',
      'benefit_expense_account',
      'benefit_expense_by_type',
      'benefit_payment_blocked_reason',
      'benefit_payments_assign_number',
      'benefit_payments_guard',
      'benefit_summary',
      'benefits_blocked_reason',
      'branch_cash_account',
      'business_now',
      // Phase 12. The other half of the guard rail: a change to
      // business_settings that would strand an active product is refused.
      'business_settings_keep_products_valid',
      'business_timezone',
      'cancel_agency_transaction',
      'cancel_benefit_claim',
      'cancel_loan',
      // Phase 12. Freezing the product terms writes an append-only table no
      // session may write, and the two trigger functions enforce the
      // product's own bounds and supply a default. None is granted to
      // `authenticated`.
      'cancel_meeting_fine',
      'cancel_membership_meeting',
      'cancel_savings_withdrawal',
      // Operational task 3. Holds a capital funding to its kind: equity credits the 3000 series, a borrowing credits a 2300-series liability.
      'capital_funding_accounts_guard',
      // Operational task 3. The shared preamble: identity, then the capability.
      'capital_funding_actor',
      // Operational task 3. Mints the document number from the reference counter, which a caller may not reach.
      'capital_fundings_assign_number',
      'capture_loan_product_snapshot',
      'carry_forward_unpaid_installments',
      'cash_account_available_balance',
      'cash_account_pending_amount',
      'certify_agency_commission_reconciliation',
      'client_duplicate_candidates',
      'client_guarantors_guard_detach',
      'client_has_live_loan',
      // Polytos Phase 3. Customer online accounts. The three RPCs each check
      // a capability on the session before they read an argument, and
      // `client_portal_account_state` is a definer *read* with an explicit
      // check, under ADR-057's rule: the select policy on `profiles` admits a
      // profile's own holder and holders of `users:view`, and the
      // Secretary/Treasurer holds neither for a customer, so there is no
      // policy-shaped way to answer "can this customer sign in".
      //
      // `is_customer_login_profile` is the predicate that narrows both new
      // capabilities to customer logins. Definer because it reads `clients`,
      // `user_roles` and `roles` for *another* profile; revoked from every
      // exposed role, because each of its callers runs as the owner already.
      // Its alphabetical place is further down.
      'client_portal_account_state',
      'client_remarks_stamp_author',
      'clients_assign_client_number',
      // The cutover's guards. Each fires as the table owner, which is what a
      // trigger does, and each refuses a write no route should make: forging
      // the legacy mark, taking a new loan on an incomplete profile,
      // writing an opening paid-to-date by hand, disbursing a carried-over
      // loan, or opening one loan twice on the ledger.
      'clients_guard_legacy_provenance',
      'clients_guard_privileged_columns',
      'clients_stamp_branch',
      'clients_stamp_provenance',
      'close_agency_agent_line',
      'complete_membership_policy_transition',
      'condolence_next_of_kin_status',
      'confirm_cash_receipt',
      'confirm_cash_receipts',
      'confirm_password_change',
      'confirm_physical_cash_return',
      'consume_rate_limit',
      'create_agency_transaction',
      'current_profile_id',
      'current_session_context',
      'current_user_branch_id',
      'current_user_max_rank',
      'current_user_permissions',
      'current_user_role_keys',
      // Operational task 5. Takes a live provider out of service and clears its activation trail.
      'deactivate_agency_provider',
      'death_confirmation_count',
      'decide_savings_withdrawal',
      'disburse_loan',
      'disburse_loan_legacy_guard',
      'enrol_member',
      'ensure_agency_float_account',
      'ensure_branch_cash_account',
      'ensure_branch_transit_account',
      'ensure_penalty_applied',
      'finalise_meeting_minutes',
      // The guarantor counterpart of find_possible_duplicate_clients, added
      // after the 17 December duplicate. DEFINER for one reason: it reads
      // `guarantor_identities` so that a Secretary/Treasurer, who may not see a
      // National Identification Number, is still warned off registering its
      // owner a second time. It returns the record and never the number, and
      // both functions answer nothing without `guarantors:view`.
      'find_possible_duplicate_clients',
      'find_possible_duplicate_guarantors',
      'generate_loan_schedule',
      'guarantor_consent_terms_guard',
      'guarantor_duplicate_candidates',
      // Whether a number is on file, answered without disclosing it, for the
      // officer who may record one and may not read one.
      'guarantor_has_identification',
      'guarantors_guard_privileged_columns',
      'guarantors_stamp_provenance',
      // The cutover's one write function: one source row, one loan, one
      // transaction. DEFINER because it writes the client, the loan, the
      // schedule, the opening paid-to-date and the journal entry together,
      // every one of which is owner-written everywhere else here.
      'import_legacy_loan',
      // Polytos Phase 3. The predicate that narrows `clients:create_login` and
      // `clients:manage_login` to customer logins: a profile linked to a
      // client record, holding the client role, holding no staff role.
      // Revoked from every exposed role — each of its callers is already a
      // definer function or trigger running as the owner, and a session grant
      // would be a disclosure oracle for nothing.
      'is_customer_login_profile',
      'issue_membership_card',
      'issue_membership_consent_code',
      'journal_assert_balanced',
      'journal_entries_assert_balanced',
      'journal_entries_assert_one_opening',
      'journal_entries_guard_update',
      'journal_lines_assert_balanced',
      'journal_lines_assert_funded',
      'ledger_account_balance',
      'ledger_account_balance_as_of',
      'ledger_account_by_code',
      'ledger_account_one_per_kind',
      'link_client_profile',
      'loan_application_details_guard',
      'loan_application_details_stamp_actor',
      // Phase 14. Freezes a pledged item's identity once the loan is live,
      // stamps who released or realised it, and refuses a status that moves
      // backwards.
      // F3. Advisory: what the calculation says this loan's total would be as
      // it stands, resolved the way `approve_loan` resolves the rate. DEFINER
      // so that the figure a screen shows and the figure approval computes
      // come from one implementation. It writes nothing, and it answers only
      // for a loan the caller may already read.
      'loan_calculated_total_repayment',
      'loan_collateral_guard',
      // Phase 13. Confines a document write to a draft, stamps the uploader,
      // and keeps a stored document pointing where it was filed.
      'loan_documents_guard',
      'loan_guarantors_check_eligibility',
      'loan_guarantors_guard_removal',
      'loan_guarantors_guard_snapshot',
      'loan_guarantors_stamp_actor',
      // Reads the provenance table to answer one question, asked by the
      // disbursement guard and by the ledger backfill.
      'loan_is_legacy_import',
      // F2. Holds the invariant the one-opening-per-loan unique index used to
      // approximate: a loan's carried-over records cannot total more than the
      // loan. DEFINER so it reads `loans` whatever the writer may see.
      'loan_payments_assert_carried_over_total',
      'loan_payments_assign_number',
      'loan_payments_guard_legacy_opening',
      'loan_payments_guard_mutation',
      'loan_products_stamp_actor',
      'loan_products_within_business_rules',
      // Phase 14. Derives the author from the session, refuses recovery
      // activity on a loan that was never disbursed, and keeps a correction
      // on its own loan.
      'loan_recovery_actions_stamp_author',
      // 20261221000100. Answers whether the evidence a product asks for is on
      // an application. DEFINER because the one answer is needed in two
      // places that see different things — the submission trigger, which runs
      // on a row the session is mid-update of, and the approval validator,
      // which an officer calls about an application whose documents their own
      // policy may not return — and a rule that answered differently
      // depending on who asked would be two rules. It takes a loan id and
      // returns a boolean: it exposes no row and writes nothing. Revoked
      // from anon and authenticated, so nothing reaches it but the two
      // privileged callers.
      'loan_supporting_documents_satisfied',
      'loans_assign_loan_number',
      'loans_enforce_active_limit',
      // 20261119000100. The guarantor concentration ceiling
      // (`guarantor_max_active_loans`) was previously asked only when a
      // guarantor was attached to a draft, where the count of their active
      // loans was almost always zero, so the ceiling bound nothing. This
      // fires on the transition to `active` and holds an advisory lock per
      // guarantor, so concurrent disbursements serialise. SECURITY DEFINER
      // for the same reason as the rule above it: it reads
      // `business_settings` and every loan the guarantor backs, which the
      // session's own role is not entitled to.
      'loans_enforce_guarantor_concentration',
      'loans_guard_member_lending_availability',
      // Polytos Phase 3. Makes `membership_id` and `interest_basis` on a loan
      // write-once at approval, for every caller including service_role. A
      // second trigger rather than an edit to `loans_guard_transition`, so the
      // Phase 4 state machine and the Phase 3 member terms can be reviewed and
      // reverted separately.
      'loans_guard_member_terms',
      'loans_guard_transition',
      'loans_require_complete_client_profile',
      'loans_stamp_branch',
      'loans_stamp_product',
      'lock_agency_provider_balance',
      'lock_ledger_balances',
      // Phase 15. The one writer of the stream, and the ten triggers that
      // call it. Every one is a trigger function or definer-only: none is
      // granted to `authenticated`, which the next assertion checks.
      // Polytos Phase 3. The advisory lock that serialises a member loan
      // approval against a savings withdrawal. DEFINER and revoked from every
      // application role: a caller able to take it at will could hold a
      // member's savings capacity shut. One function rather than the key
      // written out at two call sites, because an advisory lock written twice
      // drifts onto two keys and then fails silently by never blocking.
      'lock_savings_capacity',
      'low_balance_threshold_guard',
      'mark_meeting_attendance',
      'mark_notifications_read',
      // Polytos Phase 3. The member-loan machinery.
      //
      // `member_loan_eligibility_of` is the authoritative assessment, DEFINER
      // and unreachable from a session — the arrangement
      // `generate_loan_schedule` has, and for the same reason: its only
      // legitimate callers are other privileged functions that have already
      // decided who may act. `assess_member_loan_eligibility`, above, is the
      // one a screen reaches, and it checks the capability.
      //
      // `member_lending_blocked_reason` is DEFINER and granted, because it is
      // what a configuration screen names the missing decision from and must
      // answer the same way for every caller. It discloses which of the
      // client's own policy questions are open, about a version the caller
      // has already named.
      //
      // The two guards are triggers, like every other guard here.
      //
      // `member_loan_interest` and `member_loan_cadence_for_term` are
      // deliberately **absent**: both are pure functions of their arguments,
      // so neither needs to run as the owner — which is the same reason
      // `calculate_loan_breakdown` is not here.
      'medical_benefit_consumed',
      'meeting_absence_notices_guard',
      'meeting_fine_candidates',
      'meeting_fine_payments_assign_number',
      'meeting_fine_payments_guard',
      'meeting_fine_summary',
      'meeting_fines_assign_number',
      'meeting_fines_guard',
      'member_beneficiaries_assign_number',
      'member_beneficiaries_guard',
      'member_benefit_position',
      'member_lending_blocked_reason',
      'member_loan_eligibility_of',
      'member_loan_pledges_guard',
      'member_loan_release_pledge',
      // Polytos Phase 3. The dashboard in one round trip. DEFINER and granted,
      // because it reports business-wide aggregates: there is no *row* for a
      // policy to filter, so it asks for `loans:view` in so many words — the
      // same arrangement `savings_summary` has, and for the same reason.
      'member_loan_summary',
      // Polytos Phase 1. The membership guards and the number minter.
      // SECURITY DEFINER for the reason every guard here is: they read
      // `user_has_permission` and `current_profile_id`, and they write
      // `membership_status_history`, which no session may write. EXECUTE is
      // revoked from `anon` and `authenticated` on every one, which the
      // assertion below enforces.
      //
      // The three that are *not* triggers are DEFINER for a different
      // reason, and each is granted to `authenticated` below:
      //
      //   `accept_membership_policy_version` writes the member's acceptance
      //   and moves them onto the new version in one transaction. It is the
      //   only route by which `memberships.policy_version_id` changes, and
      //   it checks `membership:manage_policies` itself.
      //
      //   `active_membership_policy_id` and `membership_policy_allows` are
      //   what the enrolment rule is written against, so they must give the
      //   same answer to every caller. Each returns an opaque id or a
      //   boolean; the rows behind them stay governed by the select policy.
      //
      // Two Polytos Phase 2 functions are deliberately **absent** from this
      // list: `savings_statement` and `member_savings_qualification` are
      // SECURITY INVOKER, because each reads a member's savings and the
      // policies on `savings_transactions` are what decide who may. They
      // were definer in the first draft, and `rls-savings.test.ts` caught
      // what that meant: any signed-in caller could read any member's full
      // statement by passing an account id. `savings_summary` stays definer
      // beside them because it reports the business as a whole, where there
      // is no row for a policy to filter, so it asks for
      // `savings:view_reports` in so many words.
      'member_savings_position',
      'membership_activity_offered',
      'membership_activity_readiness',
      'membership_cards_assign_number',
      'membership_cards_guard',
      'membership_fee_carryovers_stamp',
      'membership_fee_is_carried_over',
      'membership_fee_is_posted',
      'membership_fee_is_settled',
      'membership_fee_receipts_assign_number',
      'membership_fee_receipts_guard',
      'membership_fee_receipts_refuse_after_carryover',
      'membership_governing_policy',
      'membership_intake_open',
      'membership_meetings_assign_number',
      'membership_meetings_guard',
      'membership_policy_allows',
      'membership_policy_chain_guard',
      'membership_policy_terms_guard',
      'membership_policy_transitions_assign_number',
      'membership_policy_versions_guard',
      // Polytos Phase 4. The tenth undecided rule — whether the medical
      // benefit year runs from January or from the member's own anniversary —
      // is frozen once anybody is enrolled under the version, exactly as the
      // other nine are. A trigger of its own rather than 140 lines copied into
      // the Phase 4 migration, where the copy would be the one that drifted.
      'membership_policy_year_basis_guard',
      'membership_settings_effects',
      'membership_terms_acceptances_guard',
      'membership_terms_are_accepted',
      'membership_terms_baseline',
      'membership_terms_in_force',
      'membership_withheld_reason',
      'memberships_assign_number',
      'memberships_guard_availability',
      'memberships_guard_transition',
      'memberships_record_status',
      'memberships_stamp_provenance',
      'merge_client_records',
      'merge_guarantor_records',
      'mirror_low_balance_settings',
      'next_membership_policy_version',
      'next_reference',
      'nin_conflicts',
      'notify_absence_notice_pending',
      'notify_beneficiary_awaiting_verification',
      'notify_benefit_claim_transition',
      'notify_client_blacklisted',
      'notify_collateral_realised',
      'notify_expense_pending',
      'notify_loan_transition',
      'notify_low_float',
      'notify_meeting_action_assigned',
      'notify_meeting_fine_assessed',
      'notify_meeting_moved',
      'notify_meeting_scheduled',
      'notify_payment_reversed',
      'notify_penalty_applied',
      'notify_promise_recorded',
      'notify_reconciliation_variance',
      'notify_transfer_pending',
      'open_benefit_claim',
      'open_deposit_investigation',
      'open_member_savings_balance',
      'open_savings_account',
      'payment_channel_cash_kind_guard',
      'payment_reference_matches_channel',
      'payment_registry_code_is_stable',
      'payment_registry_is_never_deleted',
      'payment_registry_revisions_append_only',
      // Polytos Phase 8. Whether a policy version's terms are complete
      // enough to permit an activity; see the note in the grant list below.
      'policy_terms_permit',
      'post_agency_payable_settlement',
      'post_agency_transaction',
      'post_benefit_payment',
      'post_disbursement_journal',
      'post_expense_journal',
      'post_float_replenishment',
      'post_journal',
      'post_meeting_fine_payment',
      'post_payment',
      'post_repayment_journal',
      'post_reversal_journal',
      'post_savings_deposit',
      'post_savings_withdrawal',
      'post_transfer_journal',
      'preview_membership_policy_transition',
      // Operational task 5. Whether a named profile holds a capability, as opposed to the current session. Reads user_roles, which a caller may not join freely.
      'profile_has_permission',
      'profiles_assert_owner_remains',
      'profiles_guard_privileged_columns',
      'profiles_stamp_password_set_at',
      // Polytos Phase 3. Creates a customer's portal profile, pins it to the
      // `client` role and links the client record, under one advisory lock.
      // Definer because it writes three tables a counter session may not write
      // between; it checks `clients:create_login` on the session before it
      // reads an argument, and the role it inserts is a literal, so it cannot
      // create a staff account or assign any other role.
      'provision_client_portal_account',
      'publish_membership_terms',
      'purge_expired_rate_limits',
      // Phase 15. The only writer of the notification stream. Definer-only
      // and granted to nobody: a session that could raise a notification
      // could address one to any capability it liked.
      'raise_notification',
      'record_agency_cash_banking',
      'record_agency_commission_payout',
      'record_agency_commission_recovery',
      'record_agency_float_trade',
      'record_audit_event',
      'record_bank_deposit',
      // Operational task 3. Records capital with its evidence. Posts nothing.
      'record_capital_funding',
      'record_carried_over_membership_fee',
      'record_commission_settlement',
      'record_death_confirmation',
      'record_draft_policy_timing',
      'record_expense',
      'record_guarantor_identification',
      'record_meeting_absence_notice',
      'record_meeting_minutes',
      'record_membership_fee',
      'record_other_income',
      'record_security_event',
      'record_sign_in',
      'record_transfer',
      'redeem_membership_consent_code',
      'register_agency_agent_line',
      // Operational task 1. Registers a partner as provisional and inactive, with its ledger accounts derived from its category.
      'register_agency_provider',
      // Phase 7, F16. The three category-register RPCs. DEFINER only so that
      // they may write a table the Data API is granted select on and nothing
      // more; each refuses a caller without agency:providers first.
      'register_agency_provider_category',
      // Direct membership registration. Registers a person who was never a
      // borrower and enrols them in one transaction, which needs to write
      // `clients` and `memberships` in the same breath; it checks
      // `clients:create` and `membership:create` itself before either.
      // Phase 7 §5. The three service-registry RPCs. A service is a provider,
      // a direction its category permits, a ceiling and a commission — never
      // a journal formula and never an account mapping, which is what keeps
      // the ledger out of a configuration screen's reach. DEFINER for the
      // same narrow reason as the category RPCs, each refusing a caller
      // without agency:providers first.
      'register_agency_transaction_type',
      'register_cash_account_kind',
      'register_member_beneficiary',
      'register_member_directly',
      'register_payment_channel',
      'register_receipt_restrictions',
      'reject_agency_cash_banking',
      'reject_agency_float_trade',
      'reject_benefit_claim',
      // Operational task 3.
      'reject_capital_funding',
      'reject_expense',
      'reject_loan',
      'reject_reconciliation',
      'reject_transfer',
      // Phase 14. Lets a guarantor out of a live loan, with a reason, provided
      // the loan keeps the number of guarantors its product requires.
      'release_loan_guarantor',
      'release_or_assert_receipt_reversal',
      // Phase 7 §8 and §11.20. Changes a provider's display name only. The
      // code every posting and report resolves it by is unique, immutable by
      // CHECK and untouched, so no history is rewritten. DEFINER to write a
      // table the Data API may only select from; needs agency:providers.
      'rename_agency_provider',
      'repayment_frequencies_guard_identity',
      'request_benefit_information',
      'request_savings_withdrawal',
      'require_business_identity',
      // Polytos Phase 3. The database half of an assisted password recovery
      // for a customer: it raises `must_change_password`, so the account
      // resolves to no identity until its holder replaces the temporary
      // password. Checks `clients:manage_login` and
      // `is_customer_login_profile()`, so it cannot be aimed at staff. It can
      // only raise the flag — lowering it stays `confirm_password_change`'s
      // alone, under a rule stated before the trusted-path exemption.
      'require_client_portal_password_change',
      // 20261106000500. The single answer to who may read a savings account's
      // amounts, shared by the two wrappers below. Internal: no grant to
      // `authenticated`.
      'require_savings_account_access',
      'reschedule_membership_meeting',
      // F1. Withdraws a misstated loan record in favour of a corrected one,
      // moving the receivable between them by balanced journals. Owner only,
      // and refused to the officer who wrote the record where another holder
      // of `loans:restate` exists.
      'restate_loan_agreement',
      'return_agency_transaction',
      'reverse_agency_cash_banking',
      'reverse_agency_float_trade',
      'reverse_agency_payable_settlement',
      'reverse_agency_transaction',
      'reverse_bank_clearance',
      'reverse_benefit_payment',
      // Operational task 3. Owner only, never the verifier, and only while the money is still there.
      'reverse_capital_funding',
      'reverse_commission_settlement',
      'reverse_expense',
      'reverse_meeting_fine_payment',
      'reverse_membership_fee',
      'reverse_other_income',
      'reverse_payment',
      'reverse_savings_transaction',
      'reverse_transfer',
      // Phase 18. The Settings screen's read-only view of reference
      // numbering. SECURITY DEFINER so it can read `reference_sequences`,
      // which stays default-deny to every session; it re-checks
      // `settings:view` inside, because the grant alone decides nothing.
      'review_meeting_absence_notice',
      // Operational task 1. Corrects proposed terms nobody has approved yet.
      'revise_agency_provider_category',
      'revise_agency_provider_terms',
      'revise_agency_transaction_type',
      'revise_cash_account_kind',
      'revise_payment_channel',
      'revoke_agency_account_staff',
      'revoke_member_beneficiary',
      'save_member_lending_settings',
      'save_membership_availability',
      'save_membership_benefit_settings',
      'save_membership_general_settings',
      'save_membership_savings_settings',
      'save_profit_sharing_settings',
      'savings_account_governing_policy',
      'savings_accounts_assign_number',
      'savings_accounts_guard',
      'savings_accounts_guard_availability',
      'savings_accounts_stamp_provenance',
      // Polytos Phase 3, re-guarded in 20261106000500. Each answers one figure
      // about an account the caller has already named, and both are what the
      // policy's live-loan rule is written against — so for any caller allowed
      // to see the account at all, they must give the same answer.
      //
      // They no longer answer *every* caller. Until 20261106000500 they held
      // only `require_business_identity`, which refuses a forced-password or
      // inactive session and says nothing about capability, so an unrelated
      // borrower who knew an account's UUID read that member's true
      // withdrawable balance. Each is now a thin wrapper over an internal
      // function that keeps the arithmetic, in front of
      // `require_savings_account_access`.
      'savings_pledged_amount',
      'savings_pledged_amount_internal',
      'savings_summary',
      'savings_transactions_assign_number',
      'savings_transactions_guard_availability',
      'savings_transactions_guard_opening',
      'savings_withdrawable_amount',
      'savings_withdrawable_amount_internal',
      'savings_withdrawal_requests_assign_number',
      'savings_withdrawal_requests_guard',
      'schedule_membership_meeting',
      'set_agency_agent_line_suspended',
      // Operational task 5. Approves the most float a partner has agreed to advance.
      'set_agency_float_facility',
      'set_agency_provider_category_active',
      'set_agency_provider_commission_source',
      'set_agency_provider_float_model',
      'set_agency_service_limit',
      // Operational task 5. Sets the amount above which only the Owner may verify a service’s transactions.
      'set_agency_service_threshold',
      'set_agency_transaction_type_active',
      // Polytos Phase 3. Moves a customer's portal profile between `active`
      // and `inactive`. Definer because it writes `profiles`, which a counter
      // session may not; it checks `clients:manage_login` and
      // `is_customer_login_profile()`, and only those two statuses are
      // writable, so it is no route to a staff suspension. Its only statement
      // is an UPDATE on `profiles`, so it touches no financial record.
      'set_cash_account_kind_active',
      'set_client_portal_access',
      'set_low_balance_threshold',
      'set_monthly_repayment_convention',
      'set_payment_channel_active',
      'settings_reference_sequences',
      // Is this officer the only active holder of this capability? DEFINER
      // because it reads every member of staff's roles, which no session may
      // do, and the answer decides whether a self-approval is a breach of the
      // separation of duties or the only way a business with one Owner can
      // act at all. Not granted to `authenticated`: every caller is one of
      // the capital or agency approval functions, or one of the two flag
      // triggers. 20261209000200.
      'sole_authorized_officer',
      // Refuses a capital funding's sole-officer marker that the staffing
      // does not support, so the flag that permits the separation-of-duties
      // constraints re-proves itself at the data layer. 20261209000200.
      'sole_officer_flags_guard',
      'submit_agency_cash_reconciliation',
      'submit_agency_commission_reconciliation',
      'submit_agency_float_reconciliation',
      'submit_agency_transaction',
      'submit_benefit_claim',
      'submit_reconciliation',
      // F2. Registers a loan the business is already collecting against, with
      // its real agreement date and its historical collections. Owner only.
      'take_on_existing_agreement',
      'transition_membership_to_policy',
      'update_agency_agent_line',
      'update_agency_transaction',
      'update_agency_transaction_reference',
      'update_meeting_action_item',
      'user_can_see_branch',
      'user_has_at_least_role',
      'user_has_permission',
      'user_has_role',
      'user_roles_assert_owner_remains',
      'user_roles_guard_assignment',
      'user_roles_set_granted_by',
      'validate_loan_for_approval',
      // 20261106000100. The approval rules themselves, moved behind an
      // internal name with no `authenticated` grant, so the Data API cannot
      // reach them. The public name above is now a thin authorized wrapper.
      'validate_loan_for_approval_internal',
      'verify_agency_cash_banking',
      'verify_agency_float_trade',
      'verify_agency_transaction',
      'verify_bank_deposit',
      'verify_benefit_document',
      // Operational task 3. This is what posts the capital journal.
      'verify_capital_funding',
      'verify_member_beneficiary',
      'void_pending_cash_receipt',
      // Polytos Phase 2. The staff who could witness an acceptance, by name
      // and nothing else. It is privileged because the alternative was
      // granting the counter `users:view`, which would have opened the whole
      // staff directory — phone numbers, e-mail addresses, account status —
      // and the `/users` screen with it, to fill in a select. It is gated on
      // `membership:create`, which is the capability for the act the witness
      // is named for.
      'witness_candidates',
    ]);
  });

  it('locks search_path on every function, privileged or not', async () => {
    // Without this a caller can prepend their own schema and make the function
    // resolve `profiles` to a table they control — a privilege-escalation
    // route in any SECURITY DEFINER function.
    const rows = await query<{ proname: string; proconfig: string[] | null }>(
      `select p.proname, p.proconfig
         from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.prokind = 'f'
        order by p.proname`,
    );

    expect(rows.length).toBeGreaterThan(0);

    for (const row of rows) {
      expect(row.proconfig, `${row.proname} has no search_path setting`).not.toBeNull();
      // PostgreSQL records `SET search_path = ''` as the string `search_path=""`.
      expect(
        row.proconfig?.some((setting) => /^search_path=(""|)$/.test(setting)),
        `${row.proname} does not pin search_path to the empty string`,
      ).toBe(true);
    }
  });

  it('allows anonymous execution only of readiness and the no-result request gate', async () => {
    // Both are invoker functions; the gate returns before any lookup for anon.
    const rows = await query<{ proname: string }>(
      `select p.proname
         from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and p.prokind = 'f'
          and has_function_privilege('anon', p.oid, 'execute')
        order by p.proname`,
    );

    expect(rows.map((row) => row.proname)).toEqual([
      'enforce_password_change',
      'polytos_readiness',
    ]);
  });

  it('grants authenticated only the session-scoped helpers', async () => {
    const rows = await query<{ proname: string }>(
      `select p.proname
         from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and p.prokind = 'f'
          and has_function_privilege('authenticated', p.oid, 'execute')
        order by p.proname`,
    );

    // Each acts on the calling user alone and takes either no argument or one
    // that cannot identify another person, so there is nothing to forge.
    //
    // `accept_membership_policy_version` is the exception that proves it: it
    // names a membership and a policy version, and it is granted because it
    // checks `membership:manage_policies` on the session before it writes
    // anything, refuses a version that is not approved and in force, and
    // records the member's signature as the evidence of the move. Its
    // refusals are asserted in tests/db/membership-hardening.test.ts.
    //
    // Polytos Phase 8 adds twelve. Five `save_*_settings` functions and
    // `save_membership_availability` are the Membership Settings screen's
    // Save buttons, and `set_monthly_repayment_convention` is the monthly
    // cadence decision; each checks `membership_policy:manage` on the session
    // before it writes and names no actor a caller could forge.
    // `membership_terms_in_force`, `membership_terms_baseline`,
    // `membership_activity_readiness` and `membership_settings_effects` are
    // what the screen reads, and the first three check `membership:view`.
    // `membership_intake_open` is the authoritative "may the business take on
    // a new one of these" answer, granted because a screen is held to it.
    //
    // `publish_membership_terms` — the transaction behind every Save — is
    // deliberately absent, and so are `membership_activity_offered`,
    // `membership_withheld_reason`, `assert_membership_terms_coherent`,
    // `next_membership_policy_version` and the five availability guards. A
    // grant on any of them would be a second route to a decision that has one.
    //
    // `next_reference` and `record_audit_event` are deliberately absent:
    // nothing in this phase issues a reference, and audit rows are written by
    // triggers precisely so the actor cannot be supplied by a caller.
    //
    // `confirm_password_change` is absent for a stronger reason, and that
    // absence is load-bearing. Its predecessor was on this list, and being on
    // this list was the bypass: a user issued a temporary password could clear
    // the forced-change requirement over PostgREST without changing anything.
    // Clearing that flag is only safe once Supabase Auth has accepted a new
    // password, which the database cannot observe — so the function is
    // reachable only through the server, by `service_role`. See migration
    // 20261002000800 and tests/db/password-change.test.ts.
    //
    // Seven names left this list in 20261106000400 — `benefit_blocked_reason`,
    // `benefits_blocked_reason`, `member_lending_blocked_reason`,
    // `benefit_expense_account`, `membership_fee_is_posted`,
    // `membership_terms_are_accepted` and `savings_account_governing_policy`.
    // Each was a SECURITY DEFINER function with no authorization check of its
    // own that nothing in the application ever called over the Data API, so
    // the grant was withdrawn rather than a guard invented for it. Their
    // internal callers are definer functions, which execute as the owner. The
    // list is meant to shrink; `scripts/check-database-security.mjs` holds the
    // reviewed baseline for what remains.
    //
    // Polytos Phase 3 adds four names, and each names a *customer* rather than
    // the calling user — so each is an exception of the same kind as
    // `accept_membership_policy_version`, and earns its grant the same way.
    // `provision_client_portal_account`, `set_client_portal_access` and
    // `require_client_portal_password_change` check `clients:create_login` or
    // `clients:manage_login` on the session before they read an argument, and
    // the last two also consult `is_customer_login_profile()`, so none of them
    // can be aimed at a member of staff. `client_portal_account_state` is a
    // read behind `clients:view` whose column list carries no credential.
    //
    // They are granted rather than held to `service_role` for one reason:
    // running as the calling officer is what makes `audit_profile_change()`
    // name the person who created or reset a customer's account. A trail that
    // says `system` would not satisfy §6 of the authorization, and that is a
    // worse outcome than the narrower grant. `is_customer_login_profile` is
    // deliberately **not** on this list — every caller runs as the owner
    // already, so the grant was withheld rather than a check invented for it.
    expect(rows.map((row) => row.proname)).toEqual([
      // Polytos Phase 1. The re-acceptance route. See the note above.
      'accept_membership_policy_version',
      // Polytos Phase 1. Which membership policy version is in force —
      // active, approved and started. SECURITY DEFINER, so that the rule the
      // enrolment trigger enforces and the answer a screen reads are the
      // same rule. It returns an id and nothing else; the row behind it is
      // still governed by `membership_policy_versions_select`.
      // Operational tasks 1 and 5. The registration, terms-approval, facility, activation and deactivation RPCs an Owner's screen calls. Each refuses a caller without its capability with SQLSTATE 42501 before it reads its arguments, and each refuses the profile that registered the provider with SD001.
      'activate_agency_provider',
      'active_membership_policy_id',
      // Polytos Phase 4. The lifecycle functions a screen calls, the two
      // reporting functions the dashboards read, and the pure helpers a
      // caller may evaluate — `benefit_amount_for_claim`,
      // `benefit_policy_year_bounds` and `benefit_claim_transition_allowed`
      // disclose nothing: they are the arithmetic and the edge list, and a
      // caller who runs them learns what the published policy already says.
      //
      // The guards, the audit triggers, the notification triggers and the
      // number minters are **absent**, as they are in every earlier phase:
      // nothing calls them but PostgreSQL.
      'add_meeting_action_item',
      // Phase 4E. The RPCs a screen calls, each refusing without its
      // capability before it reads an argument, plus
      // agency_agent_line_obligations, which is advisory and tells the
      // Owner what stands in the way of closing a line.
      'agency_agent_line_obligations',
      'agency_category_income_code',
      // Phase 7, F16. Which of the two Agency modules a category belongs to.
      // Granted for the same reason the two account helpers are: it answers
      // one fact about a category the caller has already named, and the
      // register it reads is itself readable on agency:reports.
      'agency_category_module',
      'agency_category_payable_code',
      'approve_agency_cash_reconciliation',
      'approve_agency_float_reconciliation',
      // Phase 4B: the lifecycle RPCs, each gated on an agency capability
      'approve_agency_provider_terms',
      'approve_benefit_claim',
      'approve_expense',
      'approve_loan',
      // F3. The Owner's acceptance of an agreed total beyond the configured
      // tolerance. DEFINER because it writes the five approval columns on the
      // loan, which `loans_guard_transition` refuses to anybody writing them
      // directly, and because it writes the audit row itself. It checks
      // `loans:approve_total_variance` — owner_admin alone — before it reads
      // its arguments.
      'approve_loan_total_variance',
      'approve_reconciliation',
      'approve_transfer',
      // Polytos Phase 3. Granted because a screen reads it, and safe to grant
      // for the reason this list is about: it checks
      // `member_loans:view_eligibility` on the session and restates the
      // branch rule before it reads anything, and an invisible client and a
      // nonexistent one give it the same answer.
      'assess_benefit_claim',
      'assess_meeting_fine',
      'assess_meeting_fines',
      'assess_member_loan_eligibility',
      // Phase 7. The business clock and the timezone it is read in. Granted
      // because every screen needs to know what "today" means to the
      // business, and because a date is not sensitive. Neither accepts a
      // date from a caller: `business_now` honours an override only on a
      // direct owner connection, which no application path has.
      'assign_agency_account_staff',
      'attach_benefit_document',
      // Phase 4B-S. Like `accept_membership_policy_version`, this one names a
      // record rather than acting on the caller alone, and it is granted for
      // the same reason: it checks `agency:commission_exception` on the
      // session before it reads anything, and that capability belongs to
      // owner_admin alone. A counter officer calling it is refused with
      // SQLSTATE 42501, and a transaction in another branch is refused by
      // `agency_locked_transaction` without disclosing that it exists. Both
      // refusals are asserted in tests/db/agency-transaction-engine.test.ts
      // and tests/db/agency-security-closure.test.ts.
      'authorise_agency_commission_exception',
      'begin_benefit_verification',
      'begin_membership_policy_transition',
      'benefit_amount_for_claim',
      'benefit_claim_eligibility',
      'benefit_claim_transition_allowed',
      'benefit_expense_by_type',
      'benefit_payment_blocked_reason',
      'benefit_policy_year_bounds',
      'benefit_summary',
      'business_date',
      'business_now',
      'business_timezone',
      // Pure arithmetic: a function of its arguments that discloses nothing.
      // The preview screen calls it so staff see the authoritative figures
      // rather than the browser's.
      'calculate_loan_breakdown',
      'cancel_agency_transaction',
      'cancel_benefit_claim',
      'cancel_loan',
      // Phase 9. The rate limiter. Granted to `authenticated` so a signed-in
      // caller's own budget is consumed on the path they are using; **not**
      // granted to `anon`, because an anonymous caller who could consume a
      // bucket could exhaust a chosen account's sign-in budget and lock that
      // person out. The pre-authentication path goes through the server.
      // Polytos Phase 2. The membership and savings workflow functions.
      // Each names a record rather than a person, and each checks its own
      // capability on the session before it writes anything — which is why
      // they are reachable from a session at all. Their refusals are
      // asserted in tests/db/savings.test.ts and rls-savings.test.ts.
      'cancel_meeting_fine',
      'cancel_membership_meeting',
      'cancel_savings_withdrawal',
      'carry_forward_unpaid_installments',
      'cash_account_available_balance',
      'certify_agency_commission_reconciliation',
      'client_duplicate_candidates',
      'client_has_live_loan',
      'client_has_outstanding_loan',
      // The legacy cutover. The profile-completion form asks which of the six
      // personal details a carried-over client is still missing. Granted
      // because the form calls it directly; security invoker, so the caller's
      // own policy on `clients` still decides, and the answer is column names
      // rather than any value.
      'client_missing_details',
      'client_name_similarity_threshold',
      'client_outstanding_loans',
      'client_portal_account_state',
      'close_agency_agent_line',
      'complete_membership_policy_transition',
      'condolence_next_of_kin_status',
      'confirm_cash_receipt',
      'confirm_cash_receipts',
      'confirm_physical_cash_return',
      'consume_rate_limit',
      'create_agency_transaction',
      'current_profile_id',
      // Phase 18. The whole session in one round trip: the caller's active
      // profile, their role keys, and why not when there is none. Granted
      // because it is the read every authenticated request already made as
      // three — `getClaims()`, a `profiles` select and a `user_roles` select
      // — and it discloses strictly less than those three did. It resolves
      // the profile through `current_profile_id()`, so it can only ever
      // return the caller's own row, and only while that account is active.
      'current_session_context',
      // Phase 18. The caller's own branch, hoisted out of the per-row branch
      // check so a policy resolves it once per statement instead of once per
      // candidate row. Granted for the same reason `current_profile_id` is:
      // it answers a question about the caller and nobody else, and it
      // discloses nothing a caller does not already know about themselves.
      // It reads `profiles` through `current_profile_id()`, so a suspended
      // account resolves no branch at all.
      'current_user_branch_id',
      'current_user_max_rank',
      'current_user_permissions',
      'current_user_role_keys',
      'deactivate_agency_provider',
      'death_confirmation_count',
      'decide_savings_withdrawal',
      'disburse_loan',
      // Phase 13. The existing clients who could back an application, each
      // with the reasons they may not. SECURITY INVOKER, so a caller sees
      // exactly the clients their own policies admit. Advice only: the
      // trigger and the approval validator are the enforcement.
      'enforce_password_change',
      'enrol_member',
      'ensure_agency_float_account',
      'ensure_branch_cash_account',
      'finalise_meeting_minutes',
      'find_possible_duplicate_clients',
      'find_possible_duplicate_guarantors',
      'guarantor_candidates',
      'guarantor_duplicate_candidates',
      // Whether a number is on file, answered without disclosing it, for the
      // officer who may record one and may not read one.
      'guarantor_has_identification',
      // Phase 6. SECURITY INVOKER, so a session reading a balance sees only
      // what Row Level Security allows it to.
      // Phase 11. One account's balance, for the finance screens. A read
      // of a figure the ledger already publishes through
      // `ledger_account_balances`, so the grant adds no reach.
      'issue_membership_card',
      'issue_membership_consent_code',
      'ledger_account_balance',
      // F3. Advisory: what the calculation says this loan's total would be as
      // it stands, resolved the way `approve_loan` resolves the rate. DEFINER
      // so that the figure a screen shows and the figure approval computes
      // come from one implementation. It writes nothing, and it answers only
      // for a loan the caller may already read.
      'loan_calculated_total_repayment',
      'loan_collection_period_total',
      // Whether a loan was carried over, which the loan screen asks so it can
      // hide a disbursement action that would be refused anyway.
      'loan_is_legacy_import',
      'loan_outstanding',
      // Phase 7, all three SECURITY INVOKER for the same reason. The as-of
      // balance is a read-only historical figure: no mutation accepts a date,
      // so nothing a caller passes here can change what is posted.
      'loan_outstanding_as_of',
      'loan_penalty_outstanding',
      'loan_total_outstanding',
      // Phase 15. Acts on the calling user alone: the profile whose read
      // receipts it writes is derived from the session, never passed, so the
      // array of ids a caller supplies can only narrow what *they* can
      // already see. Nothing to forge.
      'mark_meeting_attendance',
      'mark_notifications_read',
      'mask_msisdn',
      'mask_nin',
      // Polytos Phase 1. The gate every later phase posts behind: whether one
      // named activity is open on this version today. Granted for the same
      // reason `active_membership_policy_id` is — a gate that answers
      // differently depending on who asks is not a gate. It discloses one
      // boolean about a version the caller has already named.
      // Polytos Phase 3. Three reads and the price of a member loan.
      //
      // `member_lending_blocked_reason` names which of the client's own
      // undecided policy questions is holding member lending up, about a
      // version the caller has already named. It is what the configuration
      // screen and the eligibility panel say instead of only refusing.
      //
      // `member_loan_interest` and `member_loan_cadence_for_term` are granted
      // for the reason `calculate_loan_breakdown` is: each is a pure function
      // of its arguments that discloses nothing, and the application preview
      // calls it so that staff see the authoritative figures rather than the
      // browser's.
      'medical_benefit_consumed',
      'meeting_absence_excused',
      'meeting_fine_candidates',
      'meeting_fine_summary',
      'member_benefit_position',
      'member_loan_cadence_for_term',
      'member_loan_interest',
      // Polytos Phase 3. Granted because the dashboard reads it, and safe to
      // grant for the reason this list is about: it re-checks `loans:view` on
      // the session before it reads anything.
      'member_loan_summary',
      'member_primary_beneficiary',
      'member_savings_position',
      'member_savings_qualification',
      'membership_activity_readiness',
      // `membership_fee_is_carried_over` and `membership_fee_is_settled` are
      // deliberately absent, as `membership_fee_is_posted` is: the activation
      // guard calls them as the table owner, and a screen reads the carry-over
      // record through its own policy instead.
      'membership_governing_policy',
      'membership_intake_open',
      'membership_policy_allows',
      'membership_savings_qualified',
      'membership_settings_effects',
      'membership_terms_baseline',
      'membership_terms_in_force',
      // Polytos Phase 3. The calendar-monthly collection date rule, granted
      // for the same reason: pure, immutable, and the one place the rule is
      // stated, so the preview and the generator cannot disagree about it.
      'merge_client_records',
      'merge_guarantor_records',
      'monthly_collection_date',
      'nin_conflicts',
      'open_benefit_claim',
      'open_deposit_investigation',
      'open_member_savings_balance',
      'open_savings_account',
      'payment_business_date',
      // Phase 10. Pure mapping from a payment method to the account it lands in. Immutable, takes no identity and reads nothing, so a signed-in caller may resolve it.
      'payment_method_cash_kind',
      // Polytos Phase 8. Whether one policy version's terms are complete
      // enough to permit an activity — the question the generated
      // `is_*_enabled` columns answer together with "is this row the current
      // one", pulled apart so that a member frozen to superseded terms keeps
      // operating under them. SECURITY DEFINER for the reason
      // `active_membership_policy_id` is: the rule a posting function
      // enforces and the answer a screen reads have to be the same rule. It
      // takes a version id and an activity name and returns one boolean; the
      // row behind it is still governed by `membership_policy_versions_select`.
      'policy_terms_permit',
      // Phase 6. The two trusted ledger paths. Each re-checks the caller's
      // capability inside, because SECURITY DEFINER means the grant alone
      // decides nothing.
      // Constant no-data readiness, also callable by anon; no session data.
      'polytos_readiness',
      'post_agency_payable_settlement',
      'post_benefit_payment',
      'post_float_replenishment',
      'post_meeting_fine_payment',
      'post_payment',
      // Phase 11. The four money-movement writers and their decisions.
      // Granted for the same reason `post_payment` is: the application
      // calls them as the signed-in person, and each re-checks the
      // capability inside, because SECURITY DEFINER means the grant alone
      // decides nothing. The *_journal helpers are deliberately absent —
      // they post without writing a document, and nothing but their own
      // callers should reach them.
      'post_savings_deposit',
      'post_savings_withdrawal',
      'preview_membership_policy_transition',
      'provision_client_portal_account',
      'record_agency_cash_banking',
      'record_agency_commission_payout',
      'record_agency_commission_recovery',
      'record_agency_float_trade',
      'record_bank_deposit',
      // Operational task 3. The four capital RPCs. Recording posts nothing; verifying is what writes the journal, and the Owner who recorded it may not be the one who verifies.
      'record_capital_funding',
      'record_carried_over_membership_fee',
      'record_commission_settlement',
      'record_death_confirmation',
      'record_draft_policy_timing',
      'record_expense',
      'record_guarantor_identification',
      'record_meeting_absence_notice',
      'record_meeting_minutes',
      'record_membership_fee',
      'record_other_income',
      'record_security_event',
      'record_sign_in',
      'record_transfer',
      'redeem_membership_consent_code',
      'register_agency_agent_line',
      'register_agency_provider',
      // Phase 7, F16. The three category-register RPCs, each refusing a
      // caller without agency:providers before it reads an argument.
      'register_agency_provider_category',
      // Phase 7 §5. The three service-registry RPCs, granted for the same
      // reason as the category ones: the capability check is inside, and the
      // grant alone decides nothing.
      'register_agency_transaction_type',
      'register_cash_account_kind',
      'register_member_beneficiary',
      'register_member_directly',
      'register_payment_channel',
      // The borrower's own registered guarantors, each with the reasons they
      // may not stand for a loan. SECURITY INVOKER, like `guarantor_candidates`
      // beside it, so a caller sees exactly the associations their own
      // policies admit — `guarantors:view` or nothing. Advice only: the
      // trigger and the approval validator remain the enforcement.
      'registered_guarantor_candidates',
      'reject_agency_cash_banking',
      'reject_agency_float_trade',
      'reject_benefit_claim',
      'reject_capital_funding',
      'reject_expense',
      'reject_loan',
      'reject_reconciliation',
      'reject_transfer',
      'release_loan_guarantor',
      // Phase 7 §8. Renaming a partner: granted to `authenticated`, refused
      // inside without agency:providers, and it moves no figure.
      'rename_agency_provider',
      'request_benefit_information',
      'request_savings_withdrawal',
      'require_client_portal_password_change',
      'reschedule_membership_meeting',
      'restate_loan_agreement',
      'return_agency_transaction',
      'reverse_agency_cash_banking',
      'reverse_agency_float_trade',
      'reverse_agency_payable_settlement',
      'reverse_agency_transaction',
      'reverse_bank_clearance',
      'reverse_benefit_payment',
      'reverse_capital_funding',
      'reverse_commission_settlement',
      'reverse_expense',
      'reverse_meeting_fine_payment',
      'reverse_membership_fee',
      'reverse_other_income',
      'reverse_payment',
      'reverse_savings_transaction',
      'reverse_transfer',
      // Phase 18. Granted to `authenticated` so the Settings screen reads the
      // reference counters as the signed-in Owner. It re-checks
      // `settings:view` inside and reads a table no session may touch
      // directly, so the grant hands a caller nothing the page does not.
      // Polytos Phase 3. Each answers one figure about an account the caller
      // has already named, and both are what the policy's live-loan rule is
      // written against — so they must give the same answer to every caller.
      'review_meeting_absence_notice',
      'revise_agency_provider_category',
      'revise_agency_provider_terms',
      'revise_agency_transaction_type',
      'revise_cash_account_kind',
      'revise_payment_channel',
      'revoke_agency_account_staff',
      'revoke_member_beneficiary',
      'save_member_lending_settings',
      'save_membership_availability',
      'save_membership_benefit_settings',
      'save_membership_general_settings',
      'save_membership_savings_settings',
      'save_profit_sharing_settings',
      // Restored in 20261106000600 after 20261106000400 took it away. It is
      // granted for a reason that is easy to miss and that broke 31 browser
      // tests: `savings_qualification_under_policy` and
      // `member_savings_qualification` below are SECURITY INVOKER and call it,
      // so the session needs EXECUTE in its own right even though nothing in
      // the application names it. The invoker-chain check in
      // scripts/check-database-security.mjs now derives that dependency.
      'savings_account_governing_policy',
      'savings_pledged_amount',
      'savings_qualification_under_policy',
      'savings_statement',
      'savings_summary',
      'savings_withdrawable_amount',
      'schedule_membership_meeting',
      'set_agency_agent_line_suspended',
      'set_agency_float_facility',
      'set_agency_provider_category_active',
      'set_agency_provider_commission_source',
      'set_agency_provider_float_model',
      'set_agency_service_limit',
      'set_agency_service_threshold',
      'set_agency_transaction_type_active',
      'set_cash_account_kind_active',
      'set_client_portal_access',
      'set_low_balance_threshold',
      'set_monthly_repayment_convention',
      'set_payment_channel_active',
      'settings_reference_sequences',
      'storage_path_claim_id',
      'storage_path_client_id',
      'storage_path_guarantor_id',
      'storage_path_is_beneficiary',
      'storage_path_kind',
      // Phase 13. Reads the path of a loan-documents object, for the three
      // storage policies that gate the bucket.
      'storage_path_loan_id',
      'storage_path_membership_id',
      'submit_agency_cash_reconciliation',
      'submit_agency_commission_reconciliation',
      'submit_agency_float_reconciliation',
      'submit_agency_transaction',
      'submit_benefit_claim',
      'submit_reconciliation',
      'take_on_existing_agreement',
      'transition_membership_to_policy',
      'update_agency_agent_line',
      'update_agency_transaction',
      'update_agency_transaction_reference',
      'update_meeting_action_item',
      'user_can_see_branch',
      'user_has_at_least_role',
      'user_has_permission',
      'user_has_role',
      'validate_loan_for_approval',
      'verify_agency_cash_banking',
      'verify_agency_float_trade',
      'verify_agency_transaction',
      'verify_bank_deposit',
      'verify_benefit_document',
      'verify_capital_funding',
      'verify_member_beneficiary',
      // Polytos Phase 2. See the note on the SECURITY DEFINER list above. It
      // is reachable by `authenticated` because the enrolment screen calls it
      // as the signed-in member of staff; `anon` cannot, which the migration
      // asserts at the point of installing it.
      'witness_candidates',
    ]);
  });

  it('revokes EXECUTE from PUBLIC on every privileged function', async () => {
    // PostgreSQL grants EXECUTE to PUBLIC by default, which would make a
    // SECURITY DEFINER function callable by anyone at all.
    const rows = await query<{ proname: string }>(
      `select p.proname
         from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and p.prosecdef = true
          and has_function_privilege('public', p.oid, 'execute')
        order by p.proname`,
    );

    expect(rows.map((row) => row.proname)).toEqual([]);
  });

  it('withholds the reference generator and the raw audit writer from every session', async () => {
    for (const functionName of ['next_reference', 'record_audit_event']) {
      for (const role of ['anon', 'authenticated']) {
        const rows = await query<{ can_execute: boolean }>(
          `select coalesce(bool_or(has_function_privilege($2, p.oid, 'execute')), false) as can_execute
             from pg_proc p
             join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = $1`,
          [functionName, role],
        );

        expect(rows[0]?.can_execute, `${role} can execute ${functionName}`).toBe(false);
      }
    }
  });
});

describeDb('storage buckets', () => {
  it('creates the six buckets, all private', async () => {
    const rows = await query<{
      id: string;
      public: boolean;
      file_size_limit: string | null;
      allowed_mime_types: string[] | null;
    }>(`select id, public, file_size_limit, allowed_mime_types
          from storage.buckets order by id`);

    expect(rows.map((row) => row.id)).toEqual([
      // Polytos Phase 4. Benefit evidence: hospital admissions, invoices,
      // death certificates and relationship documents. Private, like the
      // other five, and this is the one where it matters most — these are the
      // most sensitive documents this system will ever hold, and a public
      // bucket would make a leak a matter of guessing a UUID.
      'benefit-documents',
      'client-documents',
      'company-assets',
      'guarantor-documents',
      // Phase 13. The evidence filed with a loan application. Private, like
      // the other three, and for the same reason.
      'loan-documents',
      // Polytos Phase 2. Signature documents, which are the strongest form of
      // consent evidence the counter can take. Private like every other
      // bucket here, and read only by staff holding membership:view or by the
      // member whose own path it is.
      'membership-consent',
    ]);

    // A public bucket holding a National ID photograph is a data breach
    // waiting for a crawler.
    for (const row of rows) {
      expect(row.public, `${row.id} is public`).toBe(false);
      expect(row.file_size_limit, `${row.id} has no size limit`).not.toBeNull();
      expect(row.allowed_mime_types, `${row.id} has no MIME allow-list`).not.toBeNull();
    }
  });

  it('excludes SVG from every bucket, because an SVG is executable XML', async () => {
    const rows = await query<{ id: string; allowed_mime_types: string[] }>(
      `select id, allowed_mime_types from storage.buckets`,
    );

    for (const row of rows) {
      expect(row.allowed_mime_types, `${row.id} permits SVG`).not.toContain(
        'image/svg+xml',
      );
    }
  });

  it('bounds identity-document uploads at 10 MiB and company assets at 2 MiB', async () => {
    const rows = await query<{ id: string; file_size_limit: string }>(
      `select id, file_size_limit from storage.buckets order by id`,
    );

    const limits = Object.fromEntries(
      rows.map((row) => [row.id, Number(row.file_size_limit)]),
    );

    expect(limits['client-documents']).toBe(10 * 1024 * 1024);
    expect(limits['guarantor-documents']).toBe(10 * 1024 * 1024);
    expect(limits['company-assets']).toBe(2 * 1024 * 1024);
  });
});

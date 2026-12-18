import { afterAll, describe, expect, inject, it } from 'vitest';

import { REFERENCE_FORMAT_DEFAULTS, REFERENCE_SCOPES } from '@/lib/domain/reference';
import { PROFILE_STATUSES } from '@/lib/domain/status';
import { ROLES, ROLE_KEYS } from '@/lib/permissions/roles';
import { BUSINESS_DEFAULTS, REPAYMENT_FREQUENCY_DEFAULTS } from '@/config/defaults';
import { closePool, hasDatabase, query, queryOne, skipReason } from '../helpers/db';

/**
 * Schema verification against a real PostgreSQL database with every migration
 * applied from scratch.
 *
 * `tests/integration/migrations.test.ts` reads the SQL text; this suite reads
 * the catalogue, which is what actually governs behaviour.
 */
const describeDb = hasDatabase ? describe : describe.skip;

afterAll(async () => {
  await closePool();
});

if (!hasDatabase) {
  describe('database suite', () => {
    it.skip(`skipped — ${skipReason}`, () => undefined);
  });
}

describeDb('tables', () => {
  const EXPECTED_TABLES = [
    // Phase 11: the four ways money moves that are not a loan. Each is a
    // document that points at the journal it wrote; none of them can exist
    // without one.
    'account_reconciliations',
    'account_transfers',
    // Phase 4A: agency banking and digital payments. The provider registry and
    // what it can be asked to do, the per-branch per-till float accounts, the
    // manually entered transaction, the two settlement kinds and the two
    // reconciliation kinds, and the transaction's own append-only trail.
    //
    // The two settlements are separate because they move money in opposite
    // directions and clear different accounts (correction C2), and the two
    // reconciliations are separate because physical cash and electronic float
    // have different counterparties, different evidence and different
    // write-off accounts (correction C9).
    //
    // There is no agency commission *receivable* table: the receivable is GL
    // 1310 and is cleared in aggregate, because providers remit in batches
    // covering many transactions (correction C7).
    // The Agency redesign, client Rule 6. Which staff may operate which agent
    // account. SELECT-only for authenticated, like every other agency table.
    'agency_account_staff',
    'agency_cash_bankings',
    'agency_cash_reconciliations',
    'agency_commission_reconciliations',
    'agency_commission_recoveries',
    'agency_commission_settlements',
    'agency_float_reconciliations',
    'agency_float_replenishments',
    'agency_float_trades',
    'agency_payable_settlements',
    // Phase 7, F16. The provider category register and its append-only
    // audit history, which replaced a seven-value CHECK constraint and two
    // CASE statements mapping a category to its ledger accounts.
    'agency_provider_categories',
    'agency_provider_category_revisions',
    'agency_provider_float_accounts',
    'agency_service_providers',
    'agency_transaction_audit_log',
    'agency_transaction_types',
    'agency_transactions',
    'audit_log',
    // Polytos Phase 4: the relationship vocabulary a beneficiary or a
    // deceased family member may stand in. `condolence_eligible` is NULL on
    // every row, because the client has not defined an eligible family
    // member and a default would be an invented eligibility rule.
    'bank_deposits',
    'beneficiary_relationships',
    // Polytos Phase 4: the benefit workflow. The assessment a claim was
    // decided on (append-only), the claim itself, its evidence, the document
    // vocabulary, and the payment with its journal behind it.
    //
    // There is no benefits *payable* table and no accrual: the documented
    // pattern recognises and settles in one event, and modelling a liability
    // the business has not said it carries would be inventing an accrual
    // policy. See 20261022000200.
    'benefit_assessment_snapshots',
    'benefit_claim_documents',
    'benefit_claims',
    'benefit_death_confirmations',
    'benefit_document_kinds',
    'benefit_payments',
    // Phase 10: the branch network and the double-entry ledger.
    'branches',
    'business_settings',
    // Operational task 3: the money the business was started and funded with
    // — the owner's own contributions, and what it has borrowed.
    'capital_fundings',
    // Phase 3: the lending-business customer record, its sensitive half, the
    // guarantors who vouch for them, the association between the two, and the
    // append-only staff commentary.
    'cash_account_kinds',
    'cash_receipt_confirmations',
    'client_guarantors',
    'client_identities',
    'client_merges',
    'client_remarks',
    'clients',
    'company_settings',
    'expenses',
    // Phase 11: approval thresholds, the overdraft rule and the low-float
    // levels. Separate from `business_settings`, which is about lending.
    'finance_low_balance_thresholds',
    'finance_settings',
    // Phase 13: the versioned undertaking a guarantor signs. A new version is
    // appended; one in force is never reworded, because a signature points
    // at words.
    'guarantor_consent_terms',
    'guarantor_identities',
    'guarantor_merges',
    'guarantors',
    // Phase 10: the double-entry ledger. The header carries the branch, the
    // date and what caused the posting; the lines carry the two sides.
    'journal_entries',
    'journal_lines',
    'ledger_accounts',
    // The legacy cutover: the provenance of every loan carried off the paper
    // register, and the fingerprint of the figures it was carried over with.
    // Append-only: a repeat import with the same figures is a no-op, and one
    // with different figures is refused rather than restating a loan a
    // borrower has been repaying against.
    'legacy_loan_imports',
    // F3: the register of agreed contractual totals. One row per approval
    // that applied a figure agreed with the borrower, carrying what the
    // calculation said, what was agreed, the difference, the tolerance that
    // applied and — beyond it — who authorised it and why. Append-only: it is
    // the evidence of a pricing decision.
    'loan_agreed_total_variances',
    // Phase 13: the product-specific answers an application gives, and the
    // guarantors of a particular loan with the undertaking each one signed.
    'loan_business_details',
    // Phase 4: the loan agreement, its contractual monthly breakdown, and the
    // three snapshots that make it evidence rather than a view over today's
    // records.
    'loan_client_snapshots',
    // Phase 14: the security a loan is written against, and the recovery
    // effort recorded when it goes bad.
    'loan_collateral',
    // Phase 13: the evidence filed with an application — payslips, employment
    // letters, trading licences, a guarantor's identification or signature.
    'loan_documents',
    'loan_guarantor_snapshots',
    'loan_guarantors',
    'loan_identity_snapshots',
    // Phase 5: the collection plan — one generation record per loan, and the
    // scheduled collections that allocate the contractual breakdown.
    'loan_installment_carry_forwards',
    'loan_installments',
    'loan_payments',
    // Phase 7: the one-time expiry penalty. Arrears are *not* here — they are
    // derived from the schedule, the ledger and the date, so there is no
    // delinquency table for anybody to edit a borrower into or out of.
    'loan_penalties',
    'loan_periods',
    // Phase 12: what the business sells, where it sells it, and the terms a
    // loan was actually agreed under.
    'loan_product_branches',
    'loan_product_snapshots',
    'loan_products',
    'loan_recovery_actions',
    // F1 and F2. The two correction registers: what a loan record said before
    // it was withdrawn, and what an existing agreement was taken on as. Both
    // append-only.
    'loan_restatements',
    'loan_salary_details',
    'loan_schedules',
    'loan_take_ons',
    'loans',
    // Polytos Phase 1: the membership foundation — the effective-dated
    // policy, the membership itself, its lifecycle history and the terms a
    // member signed. No savings, fee or benefit table, because nothing posts
    // them yet; they arrive with the workflows that do.
    // Polytos Phase 2: the workflows Phase 1 deliberately left out. The
    // card a member carries, the one-time codes that make consent
    // checkable, the registration fee and its receipt, the savings account
    // and its subledger, and the withdrawal a supervisor decides.
    //
    // Polytos Phase 4 added the benefit and meeting tables above and below,
    // under the same rule: each arrived with the workflow that writes it.
    // There is still no distribution table — that is Phase 5, and the
    // year-end formula is undecided.
    // Polytos Phase 3: the evidence a member loan was approved on, and how
    // much of the member's savings capacity it consumed. Both are written
    // only by `approve_loan`, both append-only, and neither posts a journal:
    // a pledge is a restriction on a liability, not a movement of one.
    // Polytos Phase 4: who came to a meeting, and what an entry said before
    // it was corrected. Nothing anywhere reads either to decide anything —
    // the client's documents do not make attendance a condition of savings,
    // a loan, a benefit or a profit share, so the schema does not either.
    'meeting_absence_notices',
    'meeting_action_items',
    'meeting_attendance',
    'meeting_attendance_corrections',
    'meeting_fine_payments',
    'meeting_fines',
    'member_beneficiaries',
    // Polytos Phase 4: the payment instruction itself, split off because Row
    // Level Security is row-level — a single table could only grant or deny
    // the whole row, so the clerk who must see that a member has a verified
    // next of kin would thereby see that person's name and number. The same
    // split `client_identities` already makes for a National Identification
    // Number.
    'member_beneficiary_identities',
    'member_loan_eligibility_snapshots',
    'member_loan_savings_pledges',
    'membership_cards',
    'membership_consent_challenges',
    'membership_fee_carryovers',
    'membership_fee_receipts',
    // Polytos Phase 4: monthly membership meetings.
    'membership_meetings',
    'membership_policy_assignments',
    'membership_policy_transitions',
    'membership_policy_versions',
    // Polytos Phase 8. The availability singleton: whether the business is
    // currently offering enrolment, savings, member lending, benefits and
    // profit sharing, and its own reason for withholding each. Current-state
    // rather than versioned, because a member is governed by the version they
    // joined under, so a versioned switch would leave existing members
    // transacting under the version that still had the activity on.
    'membership_settings',
    'membership_status_history',
    'membership_terms_acceptances',
    'memberships',
    // Phase 15: one row per noteworthy event, addressed to the capability
    // that may read it, and who has read which. Both append-only.
    'notification_reads',
    'notifications',
    // Phase 11: fees and income that is not interest or a penalty. Those two
    // are written by the lending functions and refused here.
    'other_income',
    // Phase 6: the payment ledger. Balances are derived in views rather than
    // stored, so there is no balance table here.
    'payment_allocations',
    // Phase 2: the capability vocabulary and the role-to-capability map.
    'payment_channels',
    'payment_registry_revisions',
    'permissions',
    'profiles',
    // Phase 9: fixed-window rate limit counters. Readable by nobody and
    // reached only through `consume_rate_limit`; the key is a hash, so the
    // table carries no identity.
    'rate_limit_counters',
    'reference_formats',
    'reference_sequences',
    'repayment_frequencies',
    'role_permissions',
    'roles',
    'savings_accounts',
    'savings_transactions',
    'savings_withdrawal_requests',
    'user_roles',
  ];

  it('creates exactly the expected tables, and no more', () => {
    return query<{ relname: string }>(
      `select c.relname
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r'
        order by c.relname`,
    ).then((rows) => {
      expect(rows.map((row) => row.relname)).toEqual(EXPECTED_TABLES);
    });
  });

  it('gives every table a primary key', async () => {
    const rows = await query<{ relname: string }>(
      `select c.relname
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and c.relkind = 'r'
          and not exists (
            select 1 from pg_constraint k
             where k.conrelid = c.oid and k.contype = 'p'
          )`,
    );

    expect(rows.map((row) => row.relname)).toEqual([]);
  });

  it('stores every timestamp as timestamptz', async () => {
    // A bare `timestamp` carries no zone, which is how a repayment gets filed
    // against the wrong business day.
    const rows = await query<{ table_name: string; column_name: string }>(
      `select table_name, column_name
         from information_schema.columns
        where table_schema = 'public'
          and data_type = 'timestamp without time zone'`,
    );

    expect(rows).toEqual([]);
  });

  it('stores every money column as bigint', async () => {
    const rows = await query<{ column_name: string; data_type: string }>(
      `select column_name, data_type
         from information_schema.columns
        where table_schema = 'public'
          and column_name like '%amount%'`,
    );

    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.data_type, row.column_name).toBe('bigint');
    }
  });

  it('stores every rate column as an integer of basis points', async () => {
    const rows = await query<{ column_name: string; data_type: string }>(
      `select column_name, data_type
         from information_schema.columns
        where table_schema = 'public'
          and column_name like '%\\_bps'`,
    );

    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.data_type, row.column_name).toBe('integer');
    }
  });

  it('uses no floating-point or money type anywhere', async () => {
    const rows = await query<{
      table_name: string;
      column_name: string;
      data_type: string;
    }>(
      `select table_name, column_name, data_type
         from information_schema.columns
        where table_schema = 'public'
          and data_type in ('real', 'double precision', 'money', 'numeric')`,
    );

    expect(rows).toEqual([]);
  });
});

describeDb('foreign keys', () => {
  it('declares every expected relationship with the intended delete action', async () => {
    const rows = await query<{
      table_name: string;
      column_name: string;
      foreign_table: string;
      delete_action: string;
    }>(
      `select
           src.relname  as table_name,
           srcatt.attname as column_name,
           tgt.relname  as foreign_table,
           k.confdeltype as delete_action
         from pg_constraint k
         join pg_class src on src.oid = k.conrelid
         join pg_class tgt on tgt.oid = k.confrelid
         join pg_namespace n on n.oid = src.relnamespace
         join unnest(k.conkey) as col(attnum) on true
         join pg_attribute srcatt
              on srcatt.attrelid = src.oid and srcatt.attnum = col.attnum
        where k.contype = 'f' and n.nspname = 'public'
        order by src.relname, srcatt.attname`,
    );

    const describe_ = (row: (typeof rows)[number]) =>
      `${row.table_name}.${row.column_name} -> ${row.foreign_table} (${row.delete_action})`;

    const actual = rows.map(describe_);

    // 'r' = RESTRICT, 'a' = NO ACTION, 'c' = CASCADE, 'n' = SET NULL.
    //
    // RESTRICT throughout, because this is a financial system: a person's
    // record is referenced by loans and payments, and deleting it would
    // corrupt the books. Archiving replaces deletion.
    expect(actual).toEqual([
      // Phase 11. The four money-movement documents. RESTRICT on everything
      // a posting or a balance depends on — a branch, an account, a journal
      // entry, a client or a loan a fee was charged against cannot be
      // removed while a document names it. `n` on provenance, as everywhere
      // else: an account that no longer exists is less useful than NULL, and
      // the label column keeps the name the document was recorded under.
      'account_reconciliations.account_id -> ledger_accounts (r)',
      'account_reconciliations.adjustment_entry_id -> journal_entries (r)',
      'account_reconciliations.branch_id -> branches (r)',
      'account_reconciliations.performed_by -> profiles (n)',
      'account_reconciliations.reviewed_by -> profiles (n)',
      'account_transfers.approved_by -> profiles (n)',
      'account_transfers.branch_id -> branches (r)',
      'account_transfers.from_account_id -> ledger_accounts (r)',
      'account_transfers.initiated_by -> profiles (n)',
      'account_transfers.journal_entry_id -> journal_entries (r)',
      'account_transfers.reversal_entry_id -> journal_entries (r)',
      'account_transfers.reversed_by -> profiles (n)',
      'account_transfers.to_account_id -> ledger_accounts (r)',
      // Phase 4A. The agency banking module. RESTRICT throughout, the nullable
      // profile references included: these tables carry no label column to keep
      // the name a posting was recorded under, so SET NULL would erase who
      // verified or reversed it. Profiles are archived, not deleted.
      // The Agency redesign. Nine references, every one `restrict`: a cash
      // banking is evidence of a movement between two named accounts, and a
      // branch, a profile or a journal entry that could be deleted out from
      // under one would leave a posting nobody could re-check.
      // The Agency redesign, client Rule 6. Four references, every one
      // `restrict`: a roster entry names an account and up to three people,
      // and a profile deleted out from under one would leave a posted
      // transaction whose authorisation could no longer be read.
      'agency_account_staff.assigned_by -> profiles (r)',
      'agency_account_staff.float_account_id -> agency_provider_float_accounts (r)',
      'agency_account_staff.profile_id -> profiles (r)',
      'agency_account_staff.revoked_by -> profiles (r)',
      'agency_cash_bankings.bank_account_id -> ledger_accounts (r)',
      'agency_cash_bankings.banked_by -> profiles (r)',
      'agency_cash_bankings.branch_id -> branches (r)',
      'agency_cash_bankings.cash_account_id -> ledger_accounts (r)',
      'agency_cash_bankings.created_by -> profiles (r)',
      'agency_cash_bankings.journal_entry_id -> journal_entries (r)',
      'agency_cash_bankings.reversal_entry_id -> journal_entries (r)',
      'agency_cash_bankings.reversed_by -> profiles (r)',
      'agency_cash_bankings.verified_by -> profiles (r)',
      'agency_cash_reconciliations.branch_id -> branches (r)',
      'agency_cash_reconciliations.cash_account_id -> ledger_accounts (r)',
      'agency_cash_reconciliations.created_by -> profiles (r)',
      'agency_cash_reconciliations.reconciled_by -> profiles (r)',
      'agency_cash_reconciliations.variance_journal_entry_id -> journal_entries (r)',
      // Phase 4E. The provider statement periods reconciled against the
      // books. RESTRICT throughout, the two profile references included:
      // who read the statement and who certified it are the control, and a
      // NULL there would erase it.
      'agency_commission_reconciliations.branch_id -> branches (r)',
      'agency_commission_reconciliations.created_by -> profiles (r)',
      'agency_commission_reconciliations.float_account_id -> agency_provider_float_accounts (r)',
      'agency_commission_reconciliations.provider_id -> agency_service_providers (r)',
      'agency_commission_reconciliations.reconciled_by -> profiles (r)',
      // Phase 4E. Commission received and given back. RESTRICT on the
      // journal entry too: the recovery is what the entry explains.
      'agency_commission_recoveries.branch_id -> branches (r)',
      'agency_commission_recoveries.created_by -> profiles (r)',
      'agency_commission_recoveries.float_account_id -> agency_provider_float_accounts (r)',
      'agency_commission_recoveries.journal_entry_id -> journal_entries (r)',
      'agency_commission_recoveries.provider_id -> agency_service_providers (r)',
      'agency_commission_settlements.branch_id -> branches (r)',
      'agency_commission_settlements.created_by -> profiles (r)',
      'agency_commission_settlements.float_account_id -> agency_provider_float_accounts (r)',
      'agency_commission_settlements.journal_entry_id -> journal_entries (r)',
      'agency_commission_settlements.provider_id -> agency_service_providers (r)',
      'agency_commission_settlements.reversal_entry_id -> journal_entries (r)',
      'agency_commission_settlements.reversed_by -> profiles (r)',
      'agency_commission_settlements.settlement_account_id -> ledger_accounts (r)',
      'agency_float_reconciliations.branch_id -> branches (r)',
      'agency_float_reconciliations.created_by -> profiles (r)',
      'agency_float_reconciliations.float_account_id -> agency_provider_float_accounts (r)',
      'agency_float_reconciliations.provider_id -> agency_service_providers (r)',
      'agency_float_reconciliations.reconciled_by -> profiles (r)',
      'agency_float_reconciliations.variance_journal_entry_id -> journal_entries (r)',
      'agency_float_replenishments.branch_id -> branches (r)',
      'agency_float_replenishments.created_by -> profiles (r)',
      'agency_float_replenishments.float_account_id -> agency_provider_float_accounts (r)',
      'agency_float_replenishments.funding_account_id -> ledger_accounts (r)',
      'agency_float_replenishments.journal_entry_id -> journal_entries (r)',
      'agency_float_replenishments.provider_id -> agency_service_providers (r)',
      // Phase 4E. Float bought, sold and moved between lines. Both ends of
      // a cross-branch transfer are RESTRICT, and so is the settlement
      // account, because a posted trade names the account the money came
      // from or went to.
      'agency_float_trades.branch_id -> branches (r)',
      'agency_float_trades.counter_branch_id -> branches (r)',
      'agency_float_trades.counter_float_account_id -> agency_provider_float_accounts (r)',
      'agency_float_trades.created_by -> profiles (r)',
      'agency_float_trades.float_account_id -> agency_provider_float_accounts (r)',
      'agency_float_trades.journal_entry_id -> journal_entries (r)',
      'agency_float_trades.provider_id -> agency_service_providers (r)',
      'agency_float_trades.reversal_entry_id -> journal_entries (r)',
      'agency_float_trades.reversed_by -> profiles (r)',
      'agency_float_trades.settlement_account_id -> ledger_accounts (r)',
      'agency_float_trades.verified_by -> profiles (r)',
      'agency_payable_settlements.branch_id -> branches (r)',
      'agency_payable_settlements.cash_account_id -> ledger_accounts (r)',
      'agency_payable_settlements.created_by -> profiles (r)',
      'agency_payable_settlements.journal_entry_id -> journal_entries (r)',
      'agency_payable_settlements.payable_account_id -> ledger_accounts (r)',
      'agency_payable_settlements.provider_id -> agency_service_providers (r)',
      'agency_payable_settlements.reversal_entry_id -> journal_entries (r)',
      'agency_payable_settlements.reversed_by -> profiles (r)',
      // Phase 7, F16. The register's own authorship, and the audit
      // history's link to the category it describes — RESTRICT on both,
      // because a category with a history is a configuration record and
      // deleting either end would take the audit trail with it.
      'agency_provider_categories.created_by -> profiles (r)',
      'agency_provider_categories.updated_by -> profiles (r)',
      'agency_provider_category_revisions.category_id -> agency_provider_categories (r)',
      'agency_provider_category_revisions.changed_by -> profiles (r)',
      'agency_provider_float_accounts.branch_id -> branches (r)',
      'agency_provider_float_accounts.ledger_account_id -> ledger_accounts (r)',
      'agency_provider_float_accounts.provider_id -> agency_service_providers (r)',
      'agency_provider_float_accounts.status_changed_by -> profiles (n)',
      'agency_provider_float_accounts.updated_by -> profiles (n)',
      // Operational tasks 1 and 5. The approval, facility and activation
      // trail. `n` on every one, as on provenance everywhere else here: an
      // archived officer's row is worth less than NULL, and the audit log
      // keeps the name and the instrument the decision was taken under.
      'agency_service_providers.activated_by -> profiles (n)',
      // Phase 7, F16. What used to be a seven-value CHECK constraint.
      // RESTRICT, so a category holding providers cannot be deleted and
      // no historical provider row can be orphaned by one going away.
      'agency_service_providers.category -> agency_provider_categories (r)',
      'agency_service_providers.deactivated_by -> profiles (n)',
      'agency_service_providers.facility_approved_by -> profiles (n)',
      'agency_service_providers.income_account_id -> ledger_accounts (r)',
      'agency_service_providers.payable_account_id -> ledger_accounts (r)',
      'agency_service_providers.registered_by -> profiles (n)',
      'agency_service_providers.terms_approved_by -> profiles (n)',
      'agency_transaction_audit_log.actor_id -> profiles (r)',
      'agency_transaction_audit_log.transaction_id -> agency_transactions (r)',
      'agency_transaction_types.provider_id -> agency_service_providers (r)',
      'agency_transactions.branch_id -> branches (r)',
      'agency_transactions.commission_exception_by -> profiles (r)',
      'agency_transactions.float_account_id -> agency_provider_float_accounts (r)',
      // Phase 4B: the income account a posting credited, snapshotted
      'agency_transactions.income_account_id -> ledger_accounts (r)',
      'agency_transactions.journal_entry_id -> journal_entries (r)',
      'agency_transactions.original_id -> agency_transactions (r)',
      'agency_transactions.payable_account_id -> ledger_accounts (r)',
      'agency_transactions.provider_id -> agency_service_providers (r)',
      'agency_transactions.reversal_entry_id -> journal_entries (r)',
      'agency_transactions.reversal_id -> agency_transactions (r)',
      'agency_transactions.reversed_by -> profiles (r)',
      'agency_transactions.submitted_by -> profiles (r)',
      'agency_transactions.transaction_type_id -> agency_transaction_types (r)',
      'agency_transactions.verified_by -> profiles (r)',
      // Phase 4A. The agency banking module. RESTRICT throughout, the nullable
      // profile references included: these tables carry no label column to
      // keep the name a posting was recorded under, so SET NULL would erase
      // who verified or reversed it. Profiles are archived, not deleted.
      'audit_log.actor_profile_id -> profiles (r)',
      // Polytos Phase 4. `r` on every fact a benefit decision depends on —
      // the claim, the membership, the client, the branch, the policy
      // version, the beneficiary the business authorised, the expense and
      // cash accounts and the journal entries — and `n` only on attribution.
      // The reason is the Phase 2 and Phase 3 reason, sharpened: the record
      // of who the business paid and why must not be able to vanish because
      // somebody removed a row somewhere else.
      //
      // `meeting_action_items.assigned_to` is `r` rather than `n`, which is
      // the one departure. An action item whose assignee had been nulled
      // would be an action assigned to nobody, which is the thing the
      // profile reference exists to prevent; staff accounts are archived
      // rather than deleted, so `r` costs nothing.
      'bank_deposits.bank_account_id -> ledger_accounts (r)',
      'bank_deposits.branch_id -> branches (r)',
      'bank_deposits.clearance_journal_entry_id -> journal_entries (c)',
      'bank_deposits.deposit_journal_entry_id -> journal_entries (c)',
      'bank_deposits.from_account_id -> ledger_accounts (r)',
      'bank_deposits.investigation_opened_by -> profiles (r)',
      'bank_deposits.recorded_by -> profiles (r)',
      'bank_deposits.return_confirmed_by -> profiles (r)',
      'bank_deposits.return_journal_entry_id -> journal_entries (c)',
      'bank_deposits.reversal_entry_id -> journal_entries (c)',
      'bank_deposits.reversed_by -> profiles (r)',
      'bank_deposits.transit_account_id -> ledger_accounts (r)',
      'bank_deposits.verified_by -> profiles (r)',
      'benefit_assessment_snapshots.assessed_by -> profiles (n)',
      'benefit_assessment_snapshots.beneficiary_id -> member_beneficiaries (r)',
      'benefit_assessment_snapshots.claim_id -> benefit_claims (r)',
      'benefit_assessment_snapshots.client_id -> clients (r)',
      'benefit_assessment_snapshots.deceased_beneficiary_id -> member_beneficiaries (r)',
      'benefit_assessment_snapshots.membership_id -> memberships (r)',
      'benefit_assessment_snapshots.policy_version_id -> membership_policy_versions (r)',
      'benefit_claim_documents.beneficiary_id -> member_beneficiaries (r)',
      'benefit_claim_documents.claim_id -> benefit_claims (r)',
      'benefit_claim_documents.client_id -> clients (r)',
      'benefit_claim_documents.kind -> benefit_document_kinds (r)',
      'benefit_claim_documents.membership_id -> memberships (r)',
      'benefit_claim_documents.uploaded_by -> profiles (n)',
      'benefit_claim_documents.verified_by -> profiles (n)',
      'benefit_claims.assessed_by -> profiles (n)',
      'benefit_claims.beneficiary_id -> member_beneficiaries (r)',
      'benefit_claims.branch_id -> branches (r)',
      'benefit_claims.client_id -> clients (r)',
      'benefit_claims.created_by -> profiles (n)',
      'benefit_claims.deceased_beneficiary_id -> member_beneficiaries (r)',
      'benefit_claims.deceased_relationship -> beneficiary_relationships (r)',
      'benefit_claims.decided_by -> profiles (n)',
      'benefit_claims.membership_id -> memberships (r)',
      'benefit_claims.policy_version_id -> membership_policy_versions (r)',
      'benefit_claims.submitted_by -> profiles (n)',
      'benefit_claims.verified_by -> profiles (n)',
      'benefit_death_confirmations.claim_id -> benefit_claims (r)',
      'benefit_death_confirmations.confirming_membership_id -> memberships (r)',
      'benefit_death_confirmations.recorded_by -> profiles (n)',
      'benefit_death_confirmations.subject_membership_id -> memberships (r)',
      'benefit_payments.branch_id -> branches (r)',
      'benefit_payments.cash_account_id -> ledger_accounts (r)',
      'benefit_payments.claim_id -> benefit_claims (r)',
      'benefit_payments.client_id -> clients (r)',
      'benefit_payments.expense_account_id -> ledger_accounts (r)',
      'benefit_payments.journal_entry_id -> journal_entries (r)',
      'benefit_payments.membership_id -> memberships (r)',
      'benefit_payments.paid_by -> profiles (n)',
      'benefit_payments.payment_method -> payment_channels (r)',
      'benefit_payments.recipient_beneficiary_id -> member_beneficiaries (r)',
      'benefit_payments.reversal_journal_entry_id -> journal_entries (r)',
      'benefit_payments.reversed_by -> profiles (n)',
      // Phase 10. The branch network and the ledger. RESTRICT throughout on
      // anything a posting points at — a branch, an account, a loan or a
      // client that has been posted against cannot be removed, because the
      // journal referring to it is evidence. `c` on a journal line, because
      // a line is part of its entry and has no meaning without it; `n` on
      // provenance, as everywhere else.
      'branches.created_by -> profiles (n)',
      'branches.manager_profile_id -> profiles (n)',
      'business_settings.default_repayment_frequency -> repayment_frequencies (r)',
      'business_settings.updated_by -> profiles (r)',
      // Operational task 3. RESTRICT on the branch, both ledger accounts and
      // both journal entries: a posted capital entry is the opening of the
      // books, and nothing it names may be deleted out from under it. `n` on
      // the four officers, as on provenance everywhere else.
      'capital_fundings.branch_id -> branches (r)',
      'capital_fundings.capital_account_id -> ledger_accounts (r)',
      'capital_fundings.destination_account_id -> ledger_accounts (r)',
      'capital_fundings.journal_entry_id -> journal_entries (r)',
      'capital_fundings.recorded_by -> profiles (n)',
      'capital_fundings.rejected_by -> profiles (n)',
      'capital_fundings.reversal_entry_id -> journal_entries (r)',
      'capital_fundings.reversed_by -> profiles (n)',
      'capital_fundings.verified_by -> profiles (n)',
      // Phase 3. `c` cascades: a client's identity row, remarks and guarantor
      // associations are parts of that client, not independent records.
      // `r` restricts: a guarantor with an association cannot be removed, and
      // neither can the profile that authored a remark — attribution is
      // evidence. `n` nulls: provenance degrades gracefully, because `created_by`
      // naming a deleted account is less useful than NULL and the audit trail
      // holds the authoritative record either way.
      'cash_account_kinds.created_by -> profiles (r)',
      'cash_account_kinds.updated_by -> profiles (r)',
      'cash_receipt_confirmations.account_id -> ledger_accounts (r)',
      'cash_receipt_confirmations.branch_id -> branches (r)',
      'cash_receipt_confirmations.confirmed_by -> profiles (r)',
      'cash_receipt_confirmations.journal_entry_id -> journal_entries (c)',
      'cash_receipt_confirmations.recorded_by -> profiles (r)',
      'client_guarantors.client_id -> clients (c)',
      'client_guarantors.created_by -> profiles (n)',
      'client_guarantors.detached_by -> profiles (n)',
      'client_guarantors.guarantor_id -> guarantors (r)',
      'client_identities.client_id -> clients (c)',
      'client_merges.kept_client_id -> clients (r)',
      'client_merges.merged_by -> profiles (n)',
      'client_merges.merged_client_id -> clients (r)',
      'client_merges.released_profile_id -> profiles (n)',
      'client_remarks.client_id -> clients (c)',
      'client_remarks.created_by -> profiles (r)',
      'client_remarks.retracts_remark_id -> client_remarks (r)',
      // Phase 10. A branch that has clients or loans cannot be removed.
      'clients.branch_id -> branches (r)',
      'clients.created_by -> profiles (n)',
      'clients.merged_by -> profiles (n)',
      'clients.merged_into_client_id -> clients (r)',
      'clients.profile_id -> profiles (r)',
      'clients.status_changed_by -> profiles (n)',
      'company_settings.updated_by -> profiles (r)',
      'expenses.approved_by -> profiles (n)',
      'expenses.branch_id -> branches (r)',
      'expenses.expense_account_id -> ledger_accounts (r)',
      'expenses.journal_entry_id -> journal_entries (r)',
      'expenses.payment_account_id -> ledger_accounts (r)',
      'expenses.recorded_by -> profiles (n)',
      'expenses.reversal_entry_id -> journal_entries (r)',
      'expenses.reversed_by -> profiles (n)',
      'finance_low_balance_thresholds.account_id -> ledger_accounts (r)',
      'finance_low_balance_thresholds.cash_kind -> cash_account_kinds (r)',
      'finance_low_balance_thresholds.created_by -> profiles (r)',
      'finance_low_balance_thresholds.updated_by -> profiles (r)',
      'finance_settings.updated_by -> profiles (n)',
      'guarantor_consent_terms.created_by -> profiles (n)',
      'guarantor_identities.guarantor_id -> guarantors (c)',
      'guarantor_merges.kept_guarantor_id -> guarantors (r)',
      'guarantor_merges.merged_by -> profiles (n)',
      'guarantor_merges.merged_guarantor_id -> guarantors (r)',
      'guarantors.created_by -> profiles (n)',
      'guarantors.merged_by -> profiles (n)',
      'guarantors.merged_into_guarantor_id -> guarantors (r)',
      'journal_entries.branch_id -> branches (r)',
      'journal_entries.client_id -> clients (r)',
      'journal_entries.created_by -> profiles (n)',
      'journal_entries.loan_id -> loans (r)',
      'journal_entries.reversed_by_entry_id -> journal_entries (r)',
      'journal_lines.account_id -> ledger_accounts (r)',
      'journal_lines.entry_id -> journal_entries (c)',
      'ledger_accounts.branch_id -> branches (r)',
      'ledger_accounts.cash_kind -> cash_account_kinds (r)',
      'ledger_accounts.parent_id -> ledger_accounts (r)',
      // The legacy cutover. `r` on the three that make the row mean anything,
      // for the reason the payment rows carry it: this is the evidence of what
      // was carried over, so nothing it references may be deleted out from
      // under it. `n` on the importer alone, which is attribution rather than
      // substance.
      'legacy_loan_imports.client_id -> clients (r)',
      'legacy_loan_imports.imported_by -> profiles (n)',
      'legacy_loan_imports.loan_id -> loans (r)',
      'legacy_loan_imports.opening_payment_id -> loan_payments (r)',
      // F3. `r` on the loan: the register is the evidence of how a live loan
      // was priced, so the loan cannot be deleted from under it. `n` on both
      // people, which is attribution rather than substance — a departed
      // Owner's approval is still a fact about the loan.
      'loan_agreed_total_variances.approved_by -> profiles (n)',
      'loan_agreed_total_variances.loan_id -> loans (r)',
      'loan_agreed_total_variances.recorded_by -> profiles (n)',
      // Phase 13. The application's own answers and its own guarantors, all
      // `r` on the loan and on the people they name: an application is the
      // evidence a decision was made on, so nothing it points at may be
      // deleted from under it. `n` only on `created_by`, which is
      // attribution rather than substance.
      'loan_business_details.created_by -> profiles (n)',
      'loan_business_details.loan_id -> loans (r)',
      // Phase 4. `c` cascades: a loan's breakdown and snapshots are parts of
      // that loan. `r` restricts: the client and the guarantors a loan was
      // issued against cannot be removed while it references them, because
      // the snapshot holds the details and the reference is what lets somebody
      // follow it back. `n` nulls: lifecycle attribution degrades gracefully,
      // and the audit trail holds the authoritative record either way.
      'loan_client_snapshots.client_id -> clients (r)',
      'loan_client_snapshots.loan_id -> loans (c)',
      // Phase 14. `r` on the loan: a pledged item is evidence of what the
      // business agreed to lend against, so the loan cannot be deleted out
      // from under it. `n` on the three actors, because provenance that has
      // been archived should degrade to "unknown" rather than make an account
      // undeletable — the item's own history is in the status and the dates.
      'loan_collateral.created_by -> profiles (n)',
      'loan_collateral.loan_id -> loans (r)',
      'loan_collateral.realised_by -> profiles (n)',
      'loan_collateral.released_by -> profiles (n)',
      // Phase 13. `r` on both: a document is evidence, so the loan it was
      // filed against and the guarantor it belongs to cannot be deleted out
      // from under it.
      'loan_documents.created_by -> profiles (n)',
      'loan_documents.loan_guarantor_id -> loan_guarantors (r)',
      'loan_documents.loan_id -> loans (r)',
      // Phase 13. `r`, never `n`: SET NULL on an append-only table is
      // implemented as an UPDATE, and the guard here is statement-level, so
      // a SET NULL reference would make deleting any client fail.
      'loan_guarantor_snapshots.consent_terms_id -> guarantor_consent_terms (r)',
      'loan_guarantor_snapshots.guarantor_id -> guarantors (r)',
      'loan_guarantor_snapshots.loan_id -> loans (c)',
      'loan_guarantor_snapshots.subject_client_id -> clients (r)',
      'loan_guarantors.consent_terms_id -> guarantor_consent_terms (r)',
      'loan_guarantors.created_by -> profiles (n)',
      'loan_guarantors.guarantor_client_id -> clients (r)',
      'loan_guarantors.guarantor_id -> guarantors (r)',
      'loan_guarantors.loan_id -> loans (r)',
      // Phase 14. `n`, like the other actor columns on this table: a release
      // keeps its reason and its date whatever becomes of the account that
      // made it.
      'loan_guarantors.released_by -> profiles (n)',
      'loan_identity_snapshots.loan_id -> loans (c)',
      // Phase 5. `c` cascades for the same reason: a collection schedule is
      // part of its loan, and an installment is part of the contractual month
      // it collects. `r` restricts on the frequency, so a cadence cannot be
      // deleted out from under a schedule that names it — and migration
      // 20261005000200 refuses the delete outright, referenced or not.
      // `r` on `generated_by`, not `n`: the schedule names who released the
      // money, and that attribution is evidence rather than provenance.
      'loan_installment_carry_forwards.carried_by -> profiles (n)',
      'loan_installment_carry_forwards.installment_id -> loan_installments (r)',
      'loan_installment_carry_forwards.loan_id -> loans (r)',
      'loan_installments.loan_id -> loans (c)',
      'loan_installments.loan_period_id -> loan_periods (c)',
      // Phase 6. `r` restricts everywhere on the ledger, with no `c` and no
      // `n`: a payment is financial evidence, so nothing it references may be
      // deleted out from under it and no attribution may be degraded to NULL.
      'loan_payments.client_id -> clients (r)',
      'loan_payments.loan_id -> loans (r)',
      'loan_payments.payment_method -> payment_channels (r)',
      'loan_payments.recorded_by -> profiles (r)',
      'loan_payments.reversed_by -> profiles (r)',
      // Phase 7. A penalty cascades with its loan, because a loan deleted
      // outright takes its whole financial history with it; its client is
      // RESTRICT, as the payment's is, because a charge must keep naming the
      // person it was charged to.
      'loan_penalties.client_id -> clients (r)',
      'loan_penalties.loan_id -> loans (c)',
      'loan_periods.loan_id -> loans (c)',
      // Phase 12. `c` on the branch join table, because a row there is part
      // of the product rather than a record of its own; `r` everywhere else,
      // including the snapshot's loan — a loan whose terms were frozen is
      // evidence of an agreement.
      'loan_product_branches.branch_id -> branches (r)',
      'loan_product_branches.product_id -> loan_products (c)',
      'loan_product_snapshots.loan_id -> loans (r)',
      'loan_product_snapshots.overridden_by -> profiles (n)',
      'loan_product_snapshots.product_id -> loan_products (r)',
      'loan_products.created_by -> profiles (n)',
      'loan_products.default_repayment_frequency -> repayment_frequencies (r)',
      'loan_products.updated_by -> profiles (n)',
      // Phase 14. `r` throughout, and `r` on `created_by` specifically — the
      // same reasoning `client_remarks` records: SET NULL is implemented as an
      // UPDATE, which this append-only table refuses outright, so a `n`
      // reference would make deleting any profile fail with a confusing
      // error. `created_by_label` keeps the author readable after the account
      // is archived.
      'loan_recovery_actions.corrects_action_id -> loan_recovery_actions (r)',
      'loan_recovery_actions.created_by -> profiles (r)',
      'loan_recovery_actions.loan_id -> loans (r)',
      // F1. The withdrawn record, the borrower, the corrected loan standing in
      // its place and the journal entry that moved the position: all
      // restricted, because a register of what was corrected cannot lose the
      // things it names. The officer is nulled, as attribution is everywhere.
      'loan_restatements.adjustment_entry_id -> journal_entries (r)',
      'loan_restatements.client_id -> clients (r)',
      'loan_restatements.loan_id -> loans (r)',
      'loan_restatements.replacement_loan_id -> loans (r)',
      'loan_restatements.restated_by -> profiles (n)',
      'loan_salary_details.created_by -> profiles (n)',
      'loan_salary_details.loan_id -> loans (r)',
      'loan_schedules.generated_by -> profiles (r)',
      'loan_schedules.loan_id -> loans (c)',
      'loan_schedules.repayment_frequency -> repayment_frequencies (r)',
      // F2. The same shape for the take-on register, with the funding account
      // and the restatement it carried out, where it superseded a record.
      'loan_take_ons.client_id -> clients (r)',
      'loan_take_ons.funding_account_id -> ledger_accounts (r)',
      'loan_take_ons.journal_entry_id -> journal_entries (r)',
      'loan_take_ons.loan_id -> loans (r)',
      'loan_take_ons.rate_authorised_by -> profiles (n)',
      'loan_take_ons.restatement_id -> loan_restatements (r)',
      'loan_take_ons.supersedes_loan_id -> loans (r)',
      'loan_take_ons.taken_on_by -> profiles (n)',
      // F3. Attribution for the Owner's acceptance of an agreed total beyond
      // the tolerance, `n` for the same reason as the approver above.
      'loans.agreed_total_variance_approved_by -> profiles (n)',
      'loans.approved_by -> profiles (n)',
      'loans.branch_id -> branches (r)',
      'loans.cancelled_by -> profiles (n)',
      // Phase 6. `r`, not `n`: the loan says who settled it, and that
      // attribution is evidence rather than provenance.
      'loans.cleared_by -> profiles (r)',
      'loans.client_id -> clients (r)',
      'loans.created_by -> profiles (n)',
      'loans.disbursed_by -> profiles (n)',
      'loans.loan_product_id -> loan_products (r)',
      // Polytos Phase 3. RESTRICT, because a membership withdrawn or a
      // membership row removed must not be able to detach a loan from the
      // relationship it was lent against — which is the record of why its
      // terms are what they are.
      'loans.membership_id -> memberships (r)',
      'loans.repayment_frequency -> repayment_frequencies (r)',
      'loans.restated_by -> profiles (n)',
      'loans.submitted_by -> profiles (n)',
      // F1. The corrected loan standing in this record's place. Restricted:
      // the loan it points at is the one carrying the borrower's position, and
      // a withdrawn record must not be left pointing at nothing.
      'loans.superseded_by_loan_id -> loans (r)',
      // Polytos Phase 1. RESTRICT on everything a membership's identity or
      // its history depends on — the client it belongs to, the branch it is
      // held at, the policy version governing it — because none of those may
      // vanish from under a live relationship. SET NULL only on the
      // *attribution* columns of the mutable tables, which is how provenance
      // degrades everywhere else here.
      //
      // `membership_status_history.changed_by` is RESTRICT rather than SET
      // NULL, and that one is not merely conventional: the table refuses
      // every UPDATE, and an ON DELETE SET NULL *is* an UPDATE, so the
      // cascade would be refused by the append-only trigger instead of by
      // the key — the same confusing failure the Phase 15 note below
      // describes. `changed_by_label` is what makes RESTRICT affordable.
      // Polytos Phase 2. The same division Phase 1 drew: `r` on everything a
      // financial document depends on — the membership, the client, the
      // branch, the policy version, the ledger account the money moved
      // through and the journal entry it wrote — and `n` only on the
      // attribution columns of tables that accept an UPDATE.
      // Polytos Phase 3. `r` on every fact a member loan's evidence depends
      // on, and `n` only on the attribution columns — the same discipline the
      // Phase 2 documents follow, and for the same reason: the record of what
      // the business lent against must not be able to vanish because somebody
      // removed a row somewhere else.
      'meeting_absence_notices.branch_id -> branches (r)',
      'meeting_absence_notices.client_id -> clients (r)',
      'meeting_absence_notices.meeting_id -> membership_meetings (r)',
      'meeting_absence_notices.membership_id -> memberships (r)',
      'meeting_absence_notices.reported_by -> profiles (n)',
      'meeting_absence_notices.reviewed_by -> profiles (n)',
      'meeting_action_items.assigned_to -> profiles (r)',
      'meeting_action_items.completed_by -> profiles (n)',
      'meeting_action_items.created_by -> profiles (n)',
      'meeting_action_items.meeting_id -> membership_meetings (r)',
      'meeting_attendance.client_id -> clients (r)',
      'meeting_attendance.marked_by -> profiles (n)',
      'meeting_attendance.meeting_id -> membership_meetings (r)',
      'meeting_attendance.membership_id -> memberships (r)',
      'meeting_attendance_corrections.attendance_id -> meeting_attendance (r)',
      'meeting_attendance_corrections.corrected_by -> profiles (n)',
      'meeting_attendance_corrections.meeting_id -> membership_meetings (r)',
      'meeting_attendance_corrections.membership_id -> memberships (r)',
      'meeting_fine_payments.branch_id -> branches (r)',
      'meeting_fine_payments.cash_account_id -> ledger_accounts (r)',
      'meeting_fine_payments.client_id -> clients (r)',
      'meeting_fine_payments.fine_id -> meeting_fines (r)',
      'meeting_fine_payments.income_account_id -> ledger_accounts (r)',
      'meeting_fine_payments.journal_entry_id -> journal_entries (r)',
      'meeting_fine_payments.membership_id -> memberships (r)',
      'meeting_fine_payments.payment_method -> payment_channels (r)',
      'meeting_fine_payments.received_by -> profiles (n)',
      'meeting_fine_payments.reversal_entry_id -> journal_entries (r)',
      'meeting_fine_payments.reversed_by -> profiles (n)',
      'meeting_fines.assessed_by -> profiles (n)',
      'meeting_fines.branch_id -> branches (r)',
      'meeting_fines.cancelled_by -> profiles (n)',
      'meeting_fines.client_id -> clients (r)',
      'meeting_fines.meeting_id -> membership_meetings (r)',
      'meeting_fines.membership_id -> memberships (r)',
      'meeting_fines.notice_id -> meeting_absence_notices (r)',
      'meeting_fines.policy_version_id -> membership_policy_versions (r)',
      'member_beneficiaries.branch_id -> branches (r)',
      'member_beneficiaries.client_id -> clients (r)',
      'member_beneficiaries.membership_id -> memberships (r)',
      'member_beneficiaries.recorded_by -> profiles (n)',
      'member_beneficiaries.relationship -> beneficiary_relationships (r)',
      // Self-referential, and `r`: the record a change replaced is what makes
      // a historic payment explicable, so it cannot be removed while the
      // replacement points at it.
      'member_beneficiaries.supersedes_id -> member_beneficiaries (r)',
      'member_beneficiaries.verified_by -> profiles (n)',
      'member_beneficiary_identities.beneficiary_id -> member_beneficiaries (r)',
      'member_loan_eligibility_snapshots.captured_by -> profiles (n)',
      'member_loan_eligibility_snapshots.client_id -> clients (r)',
      'member_loan_eligibility_snapshots.loan_id -> loans (r)',
      'member_loan_eligibility_snapshots.membership_id -> memberships (r)',
      'member_loan_eligibility_snapshots.policy_version_id -> membership_policy_versions (r)',
      'member_loan_eligibility_snapshots.savings_account_id -> savings_accounts (r)',
      'member_loan_savings_pledges.client_id -> clients (r)',
      'member_loan_savings_pledges.loan_id -> loans (r)',
      'member_loan_savings_pledges.membership_id -> memberships (r)',
      'member_loan_savings_pledges.pledged_by -> profiles (n)',
      'member_loan_savings_pledges.policy_version_id -> membership_policy_versions (r)',
      'member_loan_savings_pledges.savings_account_id -> savings_accounts (r)',
      'membership_cards.branch_id -> branches (r)',
      'membership_cards.client_id -> clients (r)',
      'membership_cards.issued_by -> profiles (n)',
      'membership_cards.membership_id -> memberships (r)',
      'membership_cards.superseded_by -> membership_cards (r)',
      'membership_consent_challenges.issued_by -> profiles (n)',
      'membership_consent_challenges.membership_id -> memberships (r)',
      'membership_consent_challenges.policy_version_id -> membership_policy_versions (r)',
      'membership_fee_carryovers.branch_id -> branches (r)',
      'membership_fee_carryovers.client_id -> clients (r)',
      'membership_fee_carryovers.membership_id -> memberships (r)',
      'membership_fee_carryovers.policy_version_id -> membership_policy_versions (r)',
      'membership_fee_carryovers.recorded_by -> profiles (r)',
      'membership_fee_receipts.branch_id -> branches (r)',
      'membership_fee_receipts.client_id -> clients (r)',
      'membership_fee_receipts.journal_entry_id -> journal_entries (r)',
      'membership_fee_receipts.membership_id -> memberships (r)',
      'membership_fee_receipts.payment_method -> payment_channels (r)',
      'membership_fee_receipts.policy_version_id -> membership_policy_versions (r)',
      'membership_fee_receipts.receiving_account_id -> ledger_accounts (r)',
      'membership_fee_receipts.recorded_by -> profiles (n)',
      'membership_fee_receipts.reversal_entry_id -> journal_entries (r)',
      'membership_fee_receipts.reversed_by -> profiles (n)',
      'membership_meetings.branch_id -> branches (r)',
      'membership_meetings.created_by -> profiles (n)',
      'membership_meetings.minutes_finalised_by -> profiles (n)',
      'membership_policy_assignments.acceptance_id -> membership_terms_acceptances (r)',
      'membership_policy_assignments.assigned_by -> profiles (n)',
      'membership_policy_assignments.membership_id -> memberships (r)',
      'membership_policy_assignments.policy_version_id -> membership_policy_versions (r)',
      'membership_policy_assignments.previous_version_id -> membership_policy_versions (r)',
      'membership_policy_assignments.transition_id -> membership_policy_transitions (r)',
      'membership_policy_transitions.from_version_id -> membership_policy_versions (r)',
      'membership_policy_transitions.requested_by -> profiles (n)',
      'membership_policy_transitions.to_version_id -> membership_policy_versions (r)',
      'membership_policy_versions.approved_by -> profiles (n)',
      'membership_policy_versions.created_by -> profiles (n)',
      // Polytos Phase 8. The in-force chain. `restrict` rather than `set null`:
      // a version that another version replaced cannot be deleted without
      // breaking the chain that answers "which terms governed this enrolment",
      // and the table takes no deletes anyway.
      'membership_policy_versions.supersedes_id -> membership_policy_versions (r)',
      'membership_settings.updated_by -> profiles (n)',
      'membership_status_history.changed_by -> profiles (r)',
      'membership_status_history.membership_id -> memberships (r)',
      // The acceptance keeps `n` on its four attribution columns — the
      // recorder, the verifier, the member and the witness — because the
      // *evidence* survives a deleted profile: `evidence_reference` holds the
      // witness's name and `evidence_digest` is what stops the evidence being
      // reused. Making a staff profile undeletable once they had witnessed
      // one signature would be a different policy than the one intended.
      'membership_terms_acceptances.challenge_id -> membership_consent_challenges (r)',
      'membership_terms_acceptances.member_profile_id -> profiles (n)',
      'membership_terms_acceptances.membership_id -> memberships (r)',
      'membership_terms_acceptances.policy_version_id -> membership_policy_versions (r)',
      'membership_terms_acceptances.recorded_by -> profiles (n)',
      'membership_terms_acceptances.verified_by -> profiles (n)',
      'membership_terms_acceptances.witness_profile_id -> profiles (n)',
      'memberships.branch_id -> branches (r)',
      'memberships.client_id -> clients (r)',
      'memberships.created_by -> profiles (n)',
      'memberships.policy_version_id -> membership_policy_versions (r)',
      'memberships.status_changed_by -> profiles (n)',
      // Phase 15. `r` on every reference both tables hold, and that is the
      // whole point: they refuse UPDATE and DELETE, and SET NULL and CASCADE
      // are both mutations. A nulling reference would make deleting a profile
      // fail with a confusing error about append-only tables rather than a
      // clear one about the reference.
      'notification_reads.notification_id -> notifications (r)',
      'notification_reads.profile_id -> profiles (r)',
      'notifications.actor_profile_id -> profiles (r)',
      'notifications.audience_branch_id -> branches (r)',
      'notifications.audience_permission -> permissions (r)',
      'notifications.audience_profile_id -> profiles (r)',
      // Phase 6. `r` restricts everywhere, with no `c` and no `n`: a payment
      // is financial evidence, so nothing it references may be deleted out
      // from under it and no attribution may be degraded to NULL. That is
      // stricter than the loan's own lifecycle columns, which null gracefully
      // because the audit trail holds the authoritative record — a payment's
      // actor is on the receipt a borrower is holding.
      'other_income.branch_id -> branches (r)',
      'other_income.client_id -> clients (r)',
      'other_income.income_account_id -> ledger_accounts (r)',
      'other_income.journal_entry_id -> journal_entries (r)',
      'other_income.loan_id -> loans (r)',
      'other_income.receiving_account_id -> ledger_accounts (r)',
      'other_income.recorded_by -> profiles (n)',
      'other_income.reversal_entry_id -> journal_entries (r)',
      'other_income.reversed_by -> profiles (n)',
      'payment_allocations.installment_id -> loan_installments (r)',
      'payment_allocations.loan_id -> loans (r)',
      'payment_allocations.payment_id -> loan_payments (r)',
      'payment_allocations.penalty_id -> loan_penalties (r)',
      'payment_channels.cash_kind -> cash_account_kinds (r)',
      'payment_channels.created_by -> profiles (r)',
      'payment_channels.updated_by -> profiles (r)',
      'payment_registry_revisions.changed_by -> profiles (r)',
      'profiles.auth_user_id -> users (r)',
      // Phase 11. RESTRICT: a branch with staff assigned to it cannot be
      // removed while they are. NULL on the column means unrestricted
      // rather than unassigned — an Owner belongs to the company.
      'profiles.branch_id -> branches (r)',
      'reference_sequences.scope -> reference_formats (r)',
      // Phase 2. RESTRICT here too: a capability cannot be deleted out from
      // under a role that grants it, and a role cannot vanish while granting
      // capabilities.
      'role_permissions.permission_key -> permissions (r)',
      'role_permissions.role_key -> roles (r)',
      'savings_accounts.branch_id -> branches (r)',
      'savings_accounts.client_id -> clients (r)',
      'savings_accounts.created_by -> profiles (n)',
      'savings_accounts.membership_id -> memberships (r)',
      'savings_accounts.policy_version_id -> membership_policy_versions (r)',
      // `savings_transactions.recorded_by` is `r`, and that one is not merely
      // conventional: this table refuses every UPDATE, and an ON DELETE SET
      // NULL *is* an UPDATE, so a nulling reference would make deleting a
      // staff profile fail with a confusing error about an append-only table
      // rather than a clear one about the reference. The Phase 1 lesson from
      // `membership_status_history`, repeated because the same mistake was
      // available again; `recorded_by_label` is what makes RESTRICT work.
      'savings_transactions.branch_id -> branches (r)',
      'savings_transactions.cash_account_id -> ledger_accounts (r)',
      'savings_transactions.client_id -> clients (r)',
      'savings_transactions.journal_entry_id -> journal_entries (r)',
      'savings_transactions.membership_id -> memberships (r)',
      'savings_transactions.payment_method -> payment_channels (r)',
      'savings_transactions.recorded_by -> profiles (r)',
      'savings_transactions.reverses_transaction_id -> savings_transactions (r)',
      'savings_transactions.savings_account_id -> savings_accounts (r)',
      'savings_transactions.withdrawal_request_id -> savings_withdrawal_requests (r)',
      'savings_withdrawal_requests.branch_id -> branches (r)',
      'savings_withdrawal_requests.client_id -> clients (r)',
      'savings_withdrawal_requests.decided_by -> profiles (n)',
      'savings_withdrawal_requests.membership_id -> memberships (r)',
      'savings_withdrawal_requests.paid_transaction_id -> savings_transactions (r)',
      'savings_withdrawal_requests.policy_version_id -> membership_policy_versions (r)',
      'savings_withdrawal_requests.requested_by -> profiles (n)',
      'savings_withdrawal_requests.savings_account_id -> savings_accounts (r)',
      'user_roles.granted_by -> profiles (r)',
      'user_roles.profile_id -> profiles (r)',
      'user_roles.role_key -> roles (r)',
    ]);
  });

  it('links profiles to auth.users, not to a duplicated user table', async () => {
    // Named by constraint rather than by "the only foreign key on profiles":
    // Phase 11 added `branch_id`, and the claim being made here was never
    // about how many relationships the table has. It is that the *identity*
    // link points at Supabase Auth.
    const row = await queryOne<{ foreign_schema: string; foreign_table: string }>(
      `select n.nspname as foreign_schema, tgt.relname as foreign_table
         from pg_constraint k
         join pg_class src on src.oid = k.conrelid
         join pg_class tgt on tgt.oid = k.confrelid
         join pg_namespace n on n.oid = tgt.relnamespace
        where k.contype = 'f'
          and src.relname = 'profiles'
          and k.conname = 'profiles_auth_user_id_fkey'`,
    );

    expect(row.foreign_schema).toBe('auth');
    expect(row.foreign_table).toBe('users');

    // And there is still no second person table anywhere for a profile to
    // point at, which is the half of the claim the column name does not
    // carry on its own.
    const duplicates = await query<{ relname: string }>(
      `select c.relname
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r'
          and c.relname in ('users', 'accounts', 'auth_users')`,
    );
    expect(duplicates).toEqual([]);
  });

  it('stores no credential value, since Supabase Auth owns them', async () => {
    // Phase 2 adds `must_change_password` (boolean) and `password_set_at`
    // (timestamptz), which are account metadata rather than credentials.
    // Matching on the type as well as the name keeps the check sharp: a
    // credential would have to be stored as text or bytea, so anything of
    // that shape with a credential-like name is a real finding.
    const rows = await query<{
      table_name: string;
      column_name: string;
      data_type: string;
    }>(
      `select table_name, column_name, data_type
         from information_schema.columns
        where table_schema = 'public'
          and data_type in ('text', 'character varying', 'character', 'bytea')
          and (
            column_name like '%password%'
            or column_name like '%secret%'
            or column_name like '%token%'
            or column_name like '%credential%'
            or column_name like '%hash%'
          )`,
    );

    expect(rows).toEqual([]);
  });

  it('stores the password-related columns only as metadata, never as values', async () => {
    const rows = await query<{ column_name: string; data_type: string }>(
      `select column_name, data_type
         from information_schema.columns
        where table_schema = 'public'
          and column_name like '%password%'
        order by column_name`,
    );

    expect(rows).toEqual([
      { column_name: 'must_change_password', data_type: 'boolean' },
      { column_name: 'password_set_at', data_type: 'timestamp with time zone' },
    ]);
  });
});

describeDb('profiles constraints', () => {
  it('makes auth_user_id optional but unique', async () => {
    const column = await queryOne<{ is_nullable: string }>(
      `select is_nullable
         from information_schema.columns
        where table_schema = 'public'
          and table_name = 'profiles'
          and column_name = 'auth_user_id'`,
    );

    // Nullable, because staff register clients who have no portal login.
    expect(column.is_nullable).toBe('YES');

    const unique = await query(
      `select 1
         from pg_constraint k
         join pg_class c on c.oid = k.conrelid
        where c.relname = 'profiles'
          and k.contype = 'u'
          and pg_get_constraintdef(k.oid) like '%auth_user_id%'`,
    );

    expect(unique.length).toBe(1);
  });

  it('permits several profiles with no auth account', async () => {
    // A unique constraint treats NULLs as distinct, which is exactly what is
    // needed here — otherwise only one unlinked client could ever exist.
    const rows = await query<{ count: string }>(
      `with inserted as (
         insert into public.profiles (full_name, phone)
         values ('Test One', '+256700000001'), ('Test Two', '+256700000002')
         returning id
       )
       select count(*)::text as count from inserted`,
    );

    expect(rows[0]?.count).toBe('2');

    await query(`delete from public.profiles where phone in ($1, $2)`, [
      '+256700000001',
      '+256700000002',
    ]);
  });

  it('enforces the same phone format the application validates', async () => {
    const constraint = await queryOne<{ definition: string }>(
      `select pg_get_constraintdef(k.oid) as definition
         from pg_constraint k
         join pg_class c on c.oid = k.conrelid
        where c.relname = 'profiles' and k.conname = 'profiles_phone_e164'`,
    );

    expect(constraint.definition).toContain('+256');
  });

  it('constrains status to exactly the application vocabulary', async () => {
    const constraint = await queryOne<{ definition: string }>(
      `select pg_get_constraintdef(k.oid) as definition
         from pg_constraint k
         join pg_class c on c.oid = k.conrelid
        where c.relname = 'profiles' and k.conname = 'profiles_status_valid'`,
    );

    for (const status of PROFILE_STATUSES) {
      expect(constraint.definition, status).toContain(status);
    }
  });

  it('requires full_name and phone', async () => {
    const rows = await query<{ column_name: string }>(
      `select column_name
         from information_schema.columns
        where table_schema = 'public'
          and table_name = 'profiles'
          and is_nullable = 'NO'
        order by column_name`,
    );

    const required = rows.map((row) => row.column_name);
    expect(required).toContain('full_name');
    expect(required).toContain('phone');
    expect(required).toContain('status');
    expect(required).toContain('created_at');
    expect(required).toContain('updated_at');
  });
});

describeDb('seeded reference data matches the application constants', () => {
  it('seeds exactly the roles the application knows about', async () => {
    const rows = await query<{
      key: string;
      rank: number;
      is_staff: boolean;
      label: string;
    }>(`select key, rank, is_staff, label from public.roles order by rank`);

    // A role added in SQL without updating lib/permissions/roles.ts — or the
    // reverse — fails here rather than at runtime.
    expect(rows.map((row) => row.key)).toEqual([...ROLE_KEYS]);

    for (const row of rows) {
      const definition = ROLES[row.key as keyof typeof ROLES];
      expect(definition, row.key).toBeDefined();
      expect(row.rank, `${row.key} rank`).toBe(definition.rank);
      expect(row.is_staff, `${row.key} is_staff`).toBe(definition.isStaff);
      expect(row.label, `${row.key} label`).toBe(definition.label);
    }
  });

  it('seeds the repayment cadences the application constants name', async () => {
    const rows = await query<{
      key: string;
      interval_days: number | null;
      cadence_kind: string;
      month_anchor: string | null;
      is_active: boolean;
    }>(
      `select key, interval_days, cadence_kind, month_anchor, is_active
         from public.repayment_frequencies
        order by sort_order`,
    );

    expect(rows.map((row) => row.key)).toEqual(
      REPAYMENT_FREQUENCY_DEFAULTS.map((entry) => entry.key),
    );
    expect(rows.map((row) => row.interval_days)).toEqual(
      REPAYMENT_FREQUENCY_DEFAULTS.map((entry) => entry.intervalDays),
    );
    // Polytos Phase 3. A calendar cadence carries no interval and a fixed-day
    // one carries no anchor, which is the pairing the two CHECK constraints
    // state — asserted here against the seeded rows as well, because the
    // constraint permits a shape the seed could still get wrong.
    expect(rows.map((row) => row.cadence_kind)).toEqual(
      REPAYMENT_FREQUENCY_DEFAULTS.map((entry) => entry.cadenceKind),
    );
    expect(rows.map((row) => row.is_active)).toEqual(
      REPAYMENT_FREQUENCY_DEFAULTS.map((entry) => entry.isActive),
    );

    // The monthly anchor is undecided, and seeded so. A value here would be a
    // collection convention this system chose on the client's behalf.
    expect(rows.filter((row) => row.cadence_kind === 'calendar_month')).not.toHaveLength(
      0,
    );

    for (const row of rows) {
      if (row.cadence_kind === 'calendar_month') {
        expect(row.interval_days).toBeNull();
        expect(row.month_anchor).toBeNull();
      } else {
        expect(row.interval_days).not.toBeNull();
        expect(row.month_anchor).toBeNull();
      }
    }
  });

  it('seeds reference formats matching the application defaults', async () => {
    const rows = await query<{ scope: string; prefix: string; padding: number }>(
      `select scope, prefix, padding from public.reference_formats order by scope`,
    );

    expect(rows.map((row) => row.scope).sort()).toEqual([...REFERENCE_SCOPES].sort());

    for (const row of rows) {
      const expected =
        REFERENCE_FORMAT_DEFAULTS[row.scope as keyof typeof REFERENCE_FORMAT_DEFAULTS];
      expect(row.prefix, `${row.scope} prefix`).toBe(expected.prefix);
      expect(row.padding, `${row.scope} padding`).toBe(expected.padding);
    }
  });

  it('seeds the business rules the business confirmed', async () => {
    const row = await queryOne<{
      min_loan_amount: string;
      max_loan_amount: string;
      default_monthly_interest_rate_bps: number;
      min_loan_term_months: number;
      max_loan_term_months: number;
      grace_period_days: number;
      penalty_rate_bps: number;
      max_active_loans_per_client: number;
      default_repayment_frequency: string;
    }>(`select * from public.business_settings where id = 1`);

    // bigint arrives as a string from the pg driver.
    expect(Number(row.min_loan_amount)).toBe(BUSINESS_DEFAULTS.minLoanAmount);
    expect(Number(row.max_loan_amount)).toBe(BUSINESS_DEFAULTS.maxLoanAmount);
    expect(row.default_monthly_interest_rate_bps).toBe(
      BUSINESS_DEFAULTS.defaultMonthlyInterestRateBps,
    );
    expect(row.min_loan_term_months).toBe(BUSINESS_DEFAULTS.minLoanTermMonths);
    expect(row.max_loan_term_months).toBe(BUSINESS_DEFAULTS.maxLoanTermMonths);
    expect(row.grace_period_days).toBe(BUSINESS_DEFAULTS.gracePeriodDays);
    expect(row.penalty_rate_bps).toBe(BUSINESS_DEFAULTS.penaltyRateBps);
    expect(row.max_active_loans_per_client).toBe(
      BUSINESS_DEFAULTS.maxActiveLoansPerClient,
    );
    expect(row.default_repayment_frequency).toBe(
      BUSINESS_DEFAULTS.defaultRepaymentFrequency,
    );
  });

  it('seeds the temporary company name and leaves registration fields empty', async () => {
    const row = await queryOne<{
      company_name: string;
      legal_name: string | null;
      registration_number: string | null;
      tax_identification_number: string | null;
      currency_code: string;
      timezone: string;
      locale: string;
    }>(`select * from public.company_settings where id = 1`);

    // Phase 12. The placeholder is gone: the client's registration completed
    // and migration 20261012000100 wrote the real identity.
    expect(row.company_name).toBe('Polytos Financial Services Ltd');
    expect(row.legal_name).toBe('Polytos Financial Services Limited');
    // Registration and tax numbers are still not held. They are not needed
    // to lend, and they are the two fields the public identity view most
    // carefully leaves out, so an empty value is the honest one.
    expect(row.registration_number).toBeNull();
    expect(row.tax_identification_number).toBeNull();

    expect(row.currency_code).toBe('UGX');
    expect(row.timezone).toBe('Africa/Kampala');
    expect(row.locale).toBe('en-UG');
  });

  it('seeds no people and no financial history', async () => {
    // Nothing that could be mistaken for production data.
    //
    // The audit trail is deliberately not counted here. It is append-only by
    // design, so entries other test files generate cannot be cleared between
    // them — asserting it were empty would make this test depend on execution
    // order rather than on the seed. That the seed writes no audit records is
    // asserted instead from the migration SQL, in
    // tests/integration/migrations.test.ts.
    // Fixtures from other files in this suite are excluded by their reserved
    // +2567000 phone prefix, so this asserts what the SEED does rather than
    // depending on which test ran last.
    const row = await queryOne<{ profiles: string; assignments: string }>(
      `select
         (select count(*) from public.profiles
           where phone not like '+2567000%')::text as profiles,
         (select count(*) from public.user_roles ur
           join public.profiles p on p.id = ur.profile_id
          where p.phone not like '+2567000%')::text as assignments`,
    );

    expect(row.profiles).toBe('0');
    expect(row.assignments).toBe('0');
  });

  it('seeds no audit record of its own', async () => {
    // Every audit row written before any test ran came from the migrations
    // and the seed, because nothing else had run yet. `seedAuditBoundary` is
    // the highest audit id at that moment, published by the global setup
    // immediately after it rebuilds the database.
    //
    // The bound is what makes this assertion mean what it says. Counting the
    // whole table instead made the result depend on file order:
    // `createTestUser` grants a role, which writes `user.role_granted`, so
    // whether this passed came down to whether another file's fixtures had
    // been torn down yet. The claim was never about those rows.
    const boundary = inject('seedAuditBoundary');

    const rows = await query<{
      action: string;
      entity_type: string;
      actor_label: string;
    }>(
      `select action, entity_type, actor_label from public.audit_log
        where id <= $1 and action in ('settings.updated', 'user.role_granted')
        order by id`,
      [boundary],
    );

    // No role was granted to anybody by the seed. That half is absolute: a
    // migration that quietly granted a role would be a migration that
    // quietly created an administrator.
    expect(rows.filter((row) => row.action === 'user.role_granted')).toEqual([]);

    // Exactly one settings change, and it is the one Phase 12 made on
    // purpose: migration 20261012000100 replaced the placeholder company
    // name with the client's real identity. That row *belongs* in the trail
    // — the company's own name changing is precisely what an audit log is
    // for — and suppressing it to keep this assertion at zero would have
    // been hiding a real change to make a test easier.
    expect(
      rows
        .filter((row) => row.action === 'settings.updated')
        .map((row) => `${row.entity_type}:${row.actor_label}`),
    ).toEqual(['company_settings:system']);
  });
});

describeDb('embedded relationships PostgREST has to resolve', () => {
  /**
   * PostgREST resolves an embed like `profiles -> user_roles(role_key)` from
   * the foreign keys between the two tables. Where there is more than one it
   * refuses the request (PGRST201) instead of choosing, so the application has
   * to name the key it means.
   *
   * This asserts the ambiguity is real. `lib/data/users.ts` carries the hint
   * `user_roles!user_roles_profile_id_fkey`, and a test that the hint is
   * present proves nothing unless the thing it disambiguates exists — if a
   * later migration dropped `granted_by`, this would fail and the hint could
   * be reconsidered rather than silently kept as cargo.
   */
  it('user_roles reaches profiles twice, so the directory must name its key', async () => {
    const rows = await query<{ constraint_name: string }>(
      `select c.conname as constraint_name
         from pg_catalog.pg_constraint c
         join pg_catalog.pg_class child on child.oid = c.conrelid
         join pg_catalog.pg_class parent on parent.oid = c.confrelid
        where c.contype = 'f'
          and child.relname = 'user_roles'
          and parent.relname = 'profiles'
        order by c.conname`,
    );

    expect(rows.map((row) => row.constraint_name)).toEqual([
      'user_roles_granted_by_fkey',
      'user_roles_profile_id_fkey',
    ]);
  });
});

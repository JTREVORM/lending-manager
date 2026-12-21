import type { PoolClient } from 'pg';
import { inject } from 'vitest';

import {
  deleteLegacyLoanImports,
  deleteLoanAgreedTotalVariances,
  deleteLoanCorrectionRegisters,
  query,
  queryOne,
} from './db';

/**
 * Database-level role impersonation for the authorization tests.
 *
 * ## Why this has to run as the `authenticated` role
 *
 * Row Level Security does not apply to a table's owner. A test that connects
 * as the migration user and checks a policy proves nothing — every query
 * succeeds regardless of what the policy says.
 *
 * So each helper does what PostgREST does on a real request: sets the JWT
 * `sub` claim, then switches to the `authenticated` (or `anon`) role. From
 * that point the session is subject to exactly the grants and policies a real
 * signed-in user would meet.
 *
 * Everything runs inside a transaction that is always rolled back, so one test
 * cannot leave state for the next.
 */

export interface TestUser {
  readonly profileId: string;
  readonly authUserId: string;
  readonly fullName: string;
  readonly phone: string;
  readonly role: string;
}

let sequence = 0;

/**
 * A phone prefix no real Ugandan subscriber holds, so a fixture can never
 * collide with seeded or production-shaped data.
 */
const TEST_PHONE_PREFIX = '+2567000';

/**
 * Create a profile with a login and a role, as a trusted server path.
 *
 * Committed rather than rolled back, because the impersonation helpers open
 * their own transactions and need the fixture visible from them.
 */
/**
 * Where this process starts numbering its fixtures.
 *
 * The suffix used to be `(process.pid % 100) * 1000 + sequence`, and vitest
 * gives each test file its own fork even when `fileParallelism` is false. Two
 * forked pids congruent modulo 100 — 18500 and 18600, say, which is what
 * sequential forks actually look like — produced the same phone number at the
 * same sequence position, and `profiles_phone_key` refused the second. It
 * failed one suite in one run and passed in the next, which is the worst kind
 * of failure to read: the suite that reports it has nothing wrong with it.
 *
 * `profiles.phone` must match `^\+256[0-9]{9}$` and the prefix spends four of
 * those nine digits, so there are a hundred thousand numbers to take and a
 * run uses a few hundred. A random start plus a retry on the unique violation
 * is therefore certain rather than probable, and it needs no coordination
 * between the forks.
 */
const PHONE_BASE = Math.floor(Math.random() * 100_000);

/** How many numbers to try before giving up. Far beyond any real collision. */
const PHONE_ATTEMPTS = 500;

export async function createTestUser(role: string, status = 'active'): Promise<TestUser> {
  let lastError: unknown;

  for (let attempt = 0; attempt < PHONE_ATTEMPTS; attempt += 1) {
    sequence += 1;
    const suffix = String((PHONE_BASE + sequence) % 100_000).padStart(5, '0');
    const phone = `${TEST_PHONE_PREFIX}${suffix}`;
    const fullName = `Test ${role} ${suffix}`;

    let authUserId: string;
    try {
      const authUser = await queryOne<{ id: string }>(
        `insert into auth.users (email) values ($1) returning id`,
        [`${role}.${suffix}@test.invalid`],
      );
      authUserId = authUser.id;
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      lastError = error;
      continue;
    }

    try {
      const profile = await queryOne<{ id: string }>(
        `insert into public.profiles (full_name, phone, auth_user_id, status)
         values ($1, $2, $3, $4) returning id`,
        [fullName, phone, authUserId, status],
      );

      await query(
        `insert into public.user_roles (profile_id, role_key) values ($1, $2)`,
        [profile.id, role],
      );

      return { profileId: profile.id, authUserId, fullName, phone, role };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // The login was taken but the profile was not: leave nothing behind for
      // `deleteTestUsers` to find, since it matches profiles by phone and
      // would never reach this one.
      await query(`delete from auth.users where id = $1`, [authUserId]);
      lastError = error;
    }
  }

  throw new Error(
    `createTestUser could not find a free test phone number after ${PHONE_ATTEMPTS} attempts: ${String(lastError)}`,
  );
}

/** PostgreSQL's `unique_violation`. */
function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === '23505'
  );
}

/**
 * The highest `audit_log` id that existed when the database was rebuilt.
 *
 * Zero when the value was never published — the global setup skips the
 * rebuild when `DATABASE_URL` is not the local throwaway cluster — which
 * makes the delete below unbounded, exactly as it was before.
 */
function seedAuditBoundary(): number {
  try {
    return inject('seedAuditBoundary') ?? 0;
  } catch {
    return 0;
  }
}

/**
 * Remove every fixture this suite created.
 *
 * ## Why this has to disable triggers
 *
 * The schema is doing its job and refuses all three steps:
 *
 *   - `audit_log` is append-only, so the rows the fixtures generated cannot be
 *     deleted;
 *   - `audit_log.actor_profile_id` references `profiles` with ON DELETE
 *     RESTRICT, so the profiles cannot be removed while those rows exist;
 *   - the last-owner guard refuses to revoke the final `owner_admin`.
 *
 * Those are exactly the protections the tests elsewhere in this directory
 * assert, so working around them here is not a weakening — it is the
 * documented caveat in docs/SECURITY.md made concrete: a role with ownership
 * of the tables can disable a trigger, and no in-database design prevents
 * that. It is safe here only because this runs against a throwaway database,
 * as the owner, with no application code involved.
 *
 * It must never be reachable from the application. It is not: `authenticated`
 * has no privilege to alter a table, which `rls-identity.test.ts` asserts.
 */
export async function deleteTestUsers(): Promise<void> {
  const GUARDS: readonly { readonly table: string; readonly trigger: string }[] = [
    { table: 'audit_log', trigger: 'audit_log_reject_delete' },
    { table: 'user_roles', trigger: 'user_roles_assert_owner_remains' },
    { table: 'user_roles', trigger: 'audit_user_role_change' },
    { table: 'user_roles', trigger: 'user_roles_guard_assignment' },
    { table: 'profiles', trigger: 'audit_profile_change' },
    { table: 'profiles', trigger: 'profiles_assert_owner_remains' },
    { table: 'profiles', trigger: 'profiles_guard_privileged_columns' },
    // Phase 3. `client_remarks` is append-only in the same way `audit_log`
    // is, so clearing it needs the same documented owner-level exemption.
    { table: 'client_remarks', trigger: 'client_remarks_no_delete' },
    // The Agency redesign, client Rule 6. The agent-account roster is
    // append-only for the reason the others are — who could operate an
    // account last March is a question an auditor asks about a transaction
    // posted last March — and it references `profiles` three times with
    // `on delete restrict`, so a fixture that opened a till and staffed it
    // could no longer delete its own people.
    { table: 'agency_account_staff', trigger: 'agency_account_staff_no_delete' },
    { table: 'clients', trigger: 'clients_guard_privileged_columns' },
    { table: 'clients', trigger: 'audit_client_change' },
    // Phase 5. The collection schedule is append-only in the same way, and
    // the installments reference `loan_periods`, so they are cleared first.
    // Phase 6. The payment ledger is append-only, and its allocations
    // reference `loan_installments` with `on delete restrict` — financial
    // history must not cascade away — so the ledger goes before the schedule.
    { table: 'payment_allocations', trigger: 'payment_allocations_no_delete' },
    { table: 'loan_payments', trigger: 'loan_payments_no_delete' },
    // Phase 7. A penalty is append-only too, and `payment_allocations`
    // references it with `on delete restrict` — a charge's payment history
    // must not cascade away — so the ledger goes before the penalties.
    { table: 'loan_penalties', trigger: 'loan_penalties_no_delete' },
    // Phase 10. The journals reference loans and clients with
    // `on delete restrict`, on purpose: in production nothing deletes a loan
    // that has been posted against. A test database still has to come apart,
    // so they are cleared here through the same owner-level exemption the
    // rest of this list uses.
    // Phase 11. The money-movement documents hold the journals they wrote
    // with `on delete restrict`, so they go before the journals do.
    { table: 'account_transfers', trigger: 'account_transfers_no_delete' },
    { table: 'expenses', trigger: 'expenses_no_delete' },
    { table: 'other_income', trigger: 'other_income_no_delete' },
    { table: 'account_reconciliations', trigger: 'account_reconciliations_no_delete' },
    // Decision A. Both reference `journal_entries` with `on delete cascade`,
    // and a cascade is still a DELETE, so their append-only guards are
    // suspended here exactly as `journal_lines`' is.
    {
      table: 'cash_receipt_confirmations',
      trigger: 'cash_receipt_confirmations_no_delete',
    },
    { table: 'bank_deposits', trigger: 'bank_deposits_no_delete' },
    { table: 'bank_deposits', trigger: 'bank_deposits_guard' },
    { table: 'journal_lines', trigger: 'journal_lines_no_delete' },
    { table: 'journal_entries', trigger: 'journal_entries_no_delete' },
    { table: 'journal_entries', trigger: 'journal_entries_guard_update' },
    { table: 'loan_installments', trigger: 'loan_installments_no_delete' },
    { table: 'loan_schedules', trigger: 'loan_schedules_no_delete' },
    // Phase 4. The loan snapshots and the contractual breakdown are
    // append-only in the same way, so clearing them needs the same exemption.
    { table: 'loan_periods', trigger: 'loan_periods_no_delete' },
    { table: 'loan_client_snapshots', trigger: 'loan_client_snapshots_no_delete' },
    { table: 'loan_guarantor_snapshots', trigger: 'loan_guarantor_snapshots_no_delete' },
    { table: 'loan_identity_snapshots', trigger: 'loan_identity_snapshots_no_delete' },
    // Phase 12. The product terms a loan was approved under, append-only for
    // the same reason the other snapshots are.
    { table: 'loan_product_snapshots', trigger: 'loan_product_snapshots_no_delete' },
    // Phase 13. A loan's own guarantors and the product-specific answers,
    // both of which reference the loan and the people behind it with
    // `on delete restrict`, and both of which refuse a write once the
    // application has been submitted.
    { table: 'loan_guarantors', trigger: 'loan_guarantors_guard_removal' },
    // And the documents filed with it, which hold the loan and the guarantor
    // rows with `on delete restrict` and which `loan_documents_guard` refuses
    // to touch at all once the application has left draft. Every suite's
    // applications now carry one, because migration `20261221000100` made the
    // product's document requirement real and an application without one
    // cannot be submitted.
    { table: 'loan_documents', trigger: 'loan_documents_guard' },
    { table: 'loan_salary_details', trigger: 'loan_salary_details_guard' },
    { table: 'loan_business_details', trigger: 'loan_business_details_guard' },
    { table: 'loans', trigger: 'loans_guard_transition' },
    { table: 'loans', trigger: 'audit_loan_change' },
    // Phase 15. Notifications and their read receipts are append-only in the
    // same way, and they hold every reference with `on delete restrict` for
    // exactly that reason — SET NULL and CASCADE are both mutations such a
    // table refuses. So they are cleared explicitly, receipts first, through
    // the same owner-level exemption, and the generation triggers are
    // suspended so tearing down does not raise new notifications about the
    // teardown.
    { table: 'notification_reads', trigger: 'notification_reads_no_delete' },
    { table: 'notifications', trigger: 'notifications_no_delete' },
    { table: 'loans', trigger: 'notify_loan_transition' },
    { table: 'loan_payments', trigger: 'notify_payment_reversed' },
    { table: 'clients', trigger: 'notify_client_blacklisted' },
    // Polytos Phase 1. The membership tables, in the same documented
    // owner-level exemption as everything above. `membership_status_history`
    // and `membership_terms_acceptances` are append-only and hold their
    // references with RESTRICT for exactly the reason `notifications` does,
    // so they are cleared explicitly and before the memberships, clients and
    // profiles they name.
    {
      table: 'membership_status_history',
      trigger: 'membership_status_history_no_delete',
    },
    {
      table: 'membership_terms_acceptances',
      trigger: 'membership_terms_acceptances_no_delete',
    },
    // Direct membership registration. The carried-over fee record is
    // append-only and holds its membership, client and branch with RESTRICT,
    // for the reason the legacy register does: it is evidence. The same
    // owner-level exemption clears it for a teardown.
    {
      table: 'membership_fee_carryovers',
      trigger: 'membership_fee_carryovers_no_delete',
    },
    {
      table: 'membership_fee_carryovers',
      trigger: 'audit_membership_fee_carryover',
    },
    { table: 'memberships', trigger: 'memberships_no_delete' },
    { table: 'memberships', trigger: 'memberships_guard_transition' },
    { table: 'memberships', trigger: 'audit_membership_change' },
    // Polytos Phase 2. The savings subledger refuses UPDATE as well as
    // DELETE, and the documents around it refuse DELETE, so both triggers
    // come off for the teardown under the same owner-level exemption. Every
    // one of these tables holds its references with RESTRICT — a cascade
    // into an append-only table is an UPDATE it would refuse — so they are
    // cleared explicitly, innermost first.
    { table: 'savings_transactions', trigger: 'savings_transactions_no_update' },
    { table: 'savings_transactions', trigger: 'savings_transactions_no_delete' },
    {
      table: 'savings_withdrawal_requests',
      trigger: 'savings_withdrawal_requests_no_delete',
    },
    {
      table: 'savings_withdrawal_requests',
      trigger: 'savings_withdrawal_requests_guard',
    },
    {
      table: 'savings_withdrawal_requests',
      trigger: 'audit_savings_withdrawal_change',
    },
    { table: 'savings_accounts', trigger: 'savings_accounts_no_delete' },
    { table: 'savings_accounts', trigger: 'savings_accounts_guard' },
    { table: 'savings_accounts', trigger: 'audit_savings_account_change' },
    {
      table: 'membership_fee_receipts',
      trigger: 'membership_fee_receipts_no_delete',
    },
    { table: 'membership_fee_receipts', trigger: 'membership_fee_receipts_guard' },
    { table: 'membership_fee_receipts', trigger: 'audit_membership_fee_change' },
    { table: 'membership_cards', trigger: 'membership_cards_no_delete' },
    { table: 'membership_cards', trigger: 'membership_cards_guard' },
    { table: 'membership_cards', trigger: 'audit_membership_card_change' },
    {
      table: 'membership_consent_challenges',
      trigger: 'membership_consent_challenges_no_delete',
    },
    // Polytos Phase 3. Both tables refuse DELETE and the pledge refuses an
    // ordinary UPDATE, so both triggers come off for the teardown under the
    // same owner-level exemption. Each holds every reference with RESTRICT,
    // for the reason the Phase 2 documents do, so they are cleared explicitly
    // and before the savings accounts, loans and memberships they name.
    {
      table: 'member_loan_eligibility_snapshots',
      trigger: 'member_loan_snapshots_no_delete',
    },
    { table: 'member_loan_savings_pledges', trigger: 'member_loan_pledges_guard' },
    { table: 'member_loan_savings_pledges', trigger: 'member_loan_pledges_no_delete' },
    // The release trigger fires on a loan's status change, and the teardown
    // changes none — but a loan deleted while it holds a pledge would fire it
    // on nothing. Off, so the teardown does not depend on the order within a
    // statement.
    { table: 'loans', trigger: 'member_loan_release_pledge' },
    // Polytos Phase 4. Every benefit and meeting table is append-only in
    // substance: the snapshots, the payments, the corrections and the claims
    // all refuse DELETE, and most refuse an ordinary UPDATE as well. Each
    // holds every reference with RESTRICT, for the reason the Phase 2 and
    // Phase 3 documents do, so all of them are cleared explicitly and before
    // the memberships, clients, journals and profiles they name.
    { table: 'member_beneficiaries', trigger: 'member_beneficiaries_no_delete' },
    { table: 'member_beneficiaries', trigger: 'member_beneficiaries_guard' },
    { table: 'member_beneficiaries', trigger: 'audit_beneficiary_decided' },
    {
      table: 'member_beneficiary_identities',
      trigger: 'member_beneficiary_identities_no_delete',
    },
    { table: 'benefit_claims', trigger: 'benefit_claims_no_delete' },
    { table: 'benefit_claims', trigger: 'benefit_claims_guard' },
    { table: 'benefit_claims', trigger: 'audit_benefit_claim_decided' },
    { table: 'benefit_claims', trigger: 'notify_benefit_claim_transition' },
    {
      table: 'benefit_claim_documents',
      trigger: 'benefit_claim_documents_delete_guard',
    },
    { table: 'benefit_claim_documents', trigger: 'audit_benefit_document_checked' },
    { table: 'benefit_assessment_snapshots', trigger: 'benefit_snapshots_no_delete' },
    { table: 'benefit_payments', trigger: 'benefit_payments_no_delete' },
    { table: 'benefit_payments', trigger: 'benefit_payments_guard' },
    { table: 'benefit_payments', trigger: 'audit_benefit_payment' },
    { table: 'membership_meetings', trigger: 'membership_meetings_no_delete' },
    { table: 'membership_meetings', trigger: 'membership_meetings_guard' },
    { table: 'membership_meetings', trigger: 'audit_meeting_event' },
    { table: 'membership_meetings', trigger: 'notify_meeting_moved' },
    {
      table: 'meeting_attendance_corrections',
      trigger: 'attendance_corrections_no_delete',
    },
    // Polytos policy update. Four append-only tables and two with a
    // collection guard, all refusing DELETE the way the Phase 4 ones do.
    {
      table: 'membership_policy_assignments',
      trigger: 'membership_policy_assignments_no_delete',
    },
    {
      table: 'loan_installment_carry_forwards',
      trigger: 'loan_installment_carry_forwards_no_delete',
    },
    {
      table: 'benefit_death_confirmations',
      trigger: 'benefit_death_confirmations_no_delete',
    },
    { table: 'meeting_absence_notices', trigger: 'meeting_absence_notices_no_delete' },
    { table: 'meeting_absence_notices', trigger: 'meeting_absence_notices_guard' },
    { table: 'meeting_absence_notices', trigger: 'notify_absence_notice_pending' },
    { table: 'meeting_fines', trigger: 'meeting_fines_no_delete' },
    { table: 'meeting_fines', trigger: 'meeting_fines_guard' },
    { table: 'meeting_fines', trigger: 'notify_meeting_fine_assessed' },
    { table: 'meeting_fine_payments', trigger: 'meeting_fine_payments_no_delete' },
    { table: 'meeting_fine_payments', trigger: 'meeting_fine_payments_guard' },
  ];

  for (const { table, trigger } of GUARDS) {
    await query(`alter table public.${table} disable trigger ${trigger}`);
  }

  try {
    // Only the rows the tests wrote. The migrations write one audit row of
    // their own — Phase 12 replaced the placeholder company name with the
    // client's real identity, and the trail records it — and `schema.test.ts`
    // asserts it is there. Clearing the table outright deleted the seed's own
    // history, so whether that assertion passed came down to which file had
    // torn down first. `seedAuditBoundary` is the highest id that existed
    // immediately after the rebuild, published by the database project's
    // global setup, so everything above it is a fixture's and nothing at or
    // below it is.
    await query(`delete from public.audit_log where id > $1`, [seedAuditBoundary()]);

    // Phase 15. Before the profiles and branches they name with
    // `on delete restrict`, and receipts before the notifications they point
    // at.
    await query(`delete from public.notification_reads`);
    await query(`delete from public.notifications`);

    // Polytos Phase 2, before the journals they wrote: every savings
    // document references its journal entry with RESTRICT, so the subledger
    // and the receipts have to go first. The membership tables they point at
    // are cleared further down, with the Phase 1 block.
    // A paid withdrawal and the transaction that paid it reference each other,
    // both with RESTRICT, so neither table can go first. Unlinking the request
    // side is the way through — the same move the journal's reversal pointer
    // needs below, and possible only on the request, because the subledger
    // refuses UPDATE as well as DELETE.
    await query(
      `update public.savings_withdrawal_requests
          set status = 'approved', paid_transaction_id = null, paid_at = null
        where status = 'paid'`,
    );
    await query(`delete from public.savings_transactions`);
    await query(`delete from public.savings_withdrawal_requests`);

    // Polytos Phase 4, innermost first and all of it before the journals
    // below: a benefit payment names its journal entry with RESTRICT, and the
    // claim names the payment, and the snapshot and the documents name the
    // claim. The beneficiary identity goes before the record it hangs off,
    // and both go before the memberships further down.
    // Polytos policy update, and before everything Phase 4 clears: a meeting
    // fine names the meeting, the membership and the absence notice, a fine
    // payment names the fine and its journal entry, and a death confirmation
    // names the claim — each with RESTRICT. The fine payments go before the
    // journals further down for the same reason a benefit payment does.
    await query(
      `update public.meeting_fines
          set status = 'outstanding', amount_paid = 0
        where amount_paid > 0`,
    );
    await query(`delete from public.meeting_fine_payments`);
    await query(`delete from public.meeting_fines`);
    await query(`delete from public.meeting_absence_notices`);
    await query(`delete from public.benefit_death_confirmations`);
    await query(`delete from public.loan_installment_carry_forwards`);
    await query(`delete from public.membership_policy_assignments`);
    await query(`delete from public.membership_policy_transitions`);

    await query(`delete from public.meeting_attendance_corrections`);
    await query(`delete from public.meeting_attendance`);
    await query(`delete from public.meeting_action_items`);
    await query(`delete from public.membership_meetings`);
    await query(`delete from public.benefit_claim_documents`);
    await query(`delete from public.benefit_assessment_snapshots`);
    // The claim and its payment reference each other, both with RESTRICT, so
    // neither table can go first. Unlinking the claim side is the way
    // through — the same move the paid withdrawal above needs, and possible
    // only on the claim, because the payment refuses UPDATE as well.
    await query(
      `update public.benefit_claims
          set status = 'approved', payment_id = null
        where payment_id is not null`,
    );
    await query(`delete from public.benefit_payments`);
    await query(`delete from public.benefit_claims`);
    await query(`delete from public.member_beneficiary_identities`);
    await query(`delete from public.member_beneficiaries`);

    // Polytos Phase 3, before the savings accounts and the loans they name
    // with RESTRICT.
    await query(`delete from public.member_loan_savings_pledges`);
    await query(`delete from public.member_loan_eligibility_snapshots`);

    await query(`delete from public.savings_accounts`);
    await query(`delete from public.membership_fee_receipts`);
    await query(`delete from public.membership_cards`);

    // The reversal pointer self-references with `on delete restrict`, so an
    // entry and its contra cannot both go in one statement. Unstamping first
    // is why the update guard is suspended above.
    await query(`update public.journal_entries set reversed_by_entry_id = null`);
    await query(`delete from public.account_transfers`);
    await query(`delete from public.expenses`);
    await query(`delete from public.other_income`);
    await query(`delete from public.account_reconciliations`);
    await query(`delete from public.bank_deposits`);
    await query(`delete from public.cash_receipt_confirmations`);
    await query(`delete from public.journal_entries`);

    // Phase 4 rows first: `loans.client_id` is `on delete restrict`, so loans
    // go before the clients they belong to, and the snapshots before the
    // loans they hang off.
    await query(`delete from public.payment_allocations`);
    await query(`delete from public.loan_payments`);
    await query(`delete from public.loan_penalties`);
    await query(`delete from public.loan_installments`);
    await query(`delete from public.loan_schedules`);
    await query(`delete from public.loan_periods`);
    // The documents go before the loan and the guarantor rows they point at.
    await query(`delete from public.loan_documents`);
    await query(`delete from public.loan_guarantors`);
    await query(`delete from public.loan_salary_details`);
    await query(`delete from public.loan_business_details`);
    await query(`delete from public.loan_client_snapshots`);
    await query(`delete from public.loan_guarantor_snapshots`);
    await query(`delete from public.loan_identity_snapshots`);
    await query(`delete from public.loan_product_snapshots`);
    // The legacy cutover register holds its loan, client and opening payment
    // with `on delete restrict`. See `deleteLegacyLoanImports`.
    await deleteLegacyLoanImports();
    await deleteLoanCorrectionRegisters();
    await deleteLoanAgreedTotalVariances();
    await query(`delete from public.loans`);

    // Polytos Phase 1. Before the clients and profiles they reference:
    // `memberships.client_id` is `on delete restrict`, and both append-only
    // membership tables hold their references the same way.
    await query(`delete from public.membership_status_history`);
    await query(`delete from public.membership_terms_acceptances`);
    // Polytos Phase 2. A verified acceptance names the challenge that proved
    // it, so the challenge outlives the acceptance and goes after it.
    await query(`delete from public.membership_consent_challenges`);
    await query(`delete from public.membership_fee_carryovers`);
    await query(`delete from public.memberships`);

    // Phase 3 rows, innermost first. `client_remarks.created_by` is
    // `on delete restrict`, so remarks go before the profiles that wrote
    // them; clients reference profiles too, through `created_by`.
    await query(`delete from public.client_remarks`);
    await query(`delete from public.client_guarantors`);
    await query(`delete from public.guarantor_identities`);
    await query(`delete from public.guarantors`);
    await query(`delete from public.client_identities`);
    await query(`delete from public.clients`);

    // The Agency redesign. Before the profiles it names: `assigned_by`,
    // `profile_id` and `revoked_by` are all `on delete restrict`, because a
    // roster row whose people had vanished could not answer the question it
    // exists for.
    await query(`delete from public.agency_account_staff`);

    await query(
      `delete from public.user_roles where profile_id in (
         select id from public.profiles where phone like $1)`,
      [`${TEST_PHONE_PREFIX}%`],
    );
    await query(`delete from public.profiles where phone like $1`, [
      `${TEST_PHONE_PREFIX}%`,
    ]);
    await query(`delete from auth.users where email like '%@test.invalid'`);
  } finally {
    for (const { table, trigger } of GUARDS) {
      await query(`alter table public.${table} enable trigger ${trigger}`);
    }
  }
}

/** The outcome of a statement run as an impersonated user. */
export interface AttemptResult {
  readonly ok: boolean;
  readonly code?: string;
  readonly message?: string;
  /**
   * The refusal's `DETAIL`, where the function that raised it set one.
   *
   * Polytos Phase 8 made this part of a contract rather than a diagnostic:
   * `assert_membership_terms_coherent()` raises a sentence written for the
   * Owner and puts the settings screen's own field name in `DETAIL`, and
   * `settingsRefusal()` in `lib/membership/settings-actions.ts` passes a
   * message through to the screen **only** when `DETAIL` names a field the
   * application defined. That discriminator is what keeps a constraint
   * violation's text off the screen, so it is worth asserting directly.
   */
  readonly detail?: string;
  readonly rows: readonly Record<string, unknown>[];
  /** Rows the statement reported affecting. Zero means RLS filtered it out. */
  readonly rowCount: number;
}

/**
 * Run SQL as a signed-in user, inside a transaction that is rolled back.
 *
 * A zero `rowCount` on a write is a denial too — RLS filters rows out rather
 * than raising — so tests must assert on it rather than only on errors.
 */
export async function asUser(
  user: Pick<TestUser, 'authUserId'>,
  sql: string,
  params: readonly unknown[] = [],
): Promise<AttemptResult> {
  return runImpersonated('authenticated', user.authUserId, sql, params);
}

/**
 * Run several statements as one signed-in user, in a single transaction.
 *
 * Needed where a test must observe the effect of a function call: `asUser`
 * rolls back after each call, so a separate read would never see the write.
 * Returns the result of the last statement.
 */
export async function asUserScript(
  user: Pick<TestUser, 'authUserId'>,
  statements: readonly { readonly sql: string; readonly params?: readonly unknown[] }[],
): Promise<AttemptResult> {
  const { getClient } = await import('./db');
  const client = await getClient();

  try {
    await client.query('begin');
    await client.query(`select set_config('request.jwt.claim.sub', $1, true)`, [
      user.authUserId,
    ]);
    await client.query('set local role authenticated');

    let last: AttemptResult = { ok: true, rows: [], rowCount: 0 };

    for (const statement of statements) {
      const result = await client.query(statement.sql, [...(statement.params ?? [])]);
      last = {
        ok: true,
        rows: result.rows as Record<string, unknown>[],
        rowCount: result.rowCount ?? 0,
      };
    }

    return last;
  } catch (error) {
    const pgError = error as { code?: string; message?: string; detail?: string };
    return {
      ok: false,
      code: pgError.code,
      message: pgError.message,
      detail: pgError.detail,
      rows: [],
      rowCount: 0,
    };
  } finally {
    try {
      await client.query('rollback');
    } finally {
      client.release();
    }
  }
}

/**
 * Run several statements attributed to one user, and **commit** them.
 *
 * ## Why this exists, and why it does not switch role
 *
 * `asUserScript` rolls back, which is right for an assertion and useless for
 * a fixture. Polytos Phase 4 is the first phase whose fixtures need committed
 * state that is *attributed to a particular person*: a verified beneficiary
 * cannot be produced by one actor, because `verify_member_beneficiary`
 * refuses a verification from whoever recorded the record. A fixture built
 * through `query()` runs as the table owner, where `current_profile_id()` is
 * NULL and `audit_actor_label()` is `system` for both halves — so the
 * refusal fires and no test can ever hold a verified anything.
 *
 * So this sets the JWT subject, which is what `current_profile_id()` and
 * `audit_actor_label()` read, and deliberately does **not** `set role
 * authenticated`. The consequence is exactly what a fixture wants and nothing
 * more:
 *
 *   * the session resolves to a named profile, so every capability check and
 *     every separation-of-duties refusal in the function applies — a fixture
 *     cannot reach a state the product refuses;
 *   * Row Level Security does not apply, because the owner is exempt — so a
 *     fixture is not also a test of the policies.
 *
 * Tests of the policies use `asUser`, `asUserScript`, `asAnon` and
 * `asServiceRole`, all of which do switch role. Using this one to assert an
 * authorization outcome would prove nothing, which is why its name says
 * `Committed` rather than `AsUser`.
 */
export async function asUserCommitted(
  user: Pick<TestUser, 'authUserId'>,
  statements: readonly { readonly sql: string; readonly params?: readonly unknown[] }[],
): Promise<AttemptResult> {
  const { getClient } = await import('./db');
  const client = await getClient();

  try {
    await client.query('begin');
    await client.query(`select set_config('request.jwt.claim.sub', $1, true)`, [
      user.authUserId,
    ]);

    let last: AttemptResult = { ok: true, rows: [], rowCount: 0 };

    for (const statement of statements) {
      const result = await client.query(statement.sql, [...(statement.params ?? [])]);
      last = {
        ok: true,
        rows: result.rows as Record<string, unknown>[],
        rowCount: result.rowCount ?? 0,
      };
    }

    await client.query('commit');
    return last;
  } catch (error) {
    await client.query('rollback');
    const pgError = error as { code?: string; message?: string };
    return {
      ok: false,
      code: pgError.code,
      message: pgError.message,
      rows: [],
      rowCount: 0,
    };
  } finally {
    client.release();
  }
}

/** Run SQL as an anonymous visitor. */
export async function asAnon(
  sql: string,
  params: readonly unknown[] = [],
): Promise<AttemptResult> {
  return runImpersonated('anon', null, sql, params);
}

/** Run SQL as `service_role`, which bypasses RLS. */
export async function asServiceRole(
  sql: string,
  params: readonly unknown[] = [],
): Promise<AttemptResult> {
  return runImpersonated('service_role', null, sql, params);
}

async function runImpersonated(
  role: 'authenticated' | 'anon' | 'service_role',
  authUserId: string | null,
  sql: string,
  params: readonly unknown[],
): Promise<AttemptResult> {
  const { getClient } = await import('./db');
  const client: PoolClient = await getClient();

  try {
    await client.query('begin');

    if (authUserId !== null) {
      await client.query(`select set_config('request.jwt.claim.sub', $1, true)`, [
        authUserId,
      ]);
    }

    // After this, the session is subject to the same grants and policies as a
    // real request. Nothing below runs with owner privileges.
    await client.query(`set local role ${role}`);

    const result = await client.query(sql, [...params]);

    return {
      ok: true,
      rows: result.rows as Record<string, unknown>[],
      rowCount: result.rowCount ?? 0,
    };
  } catch (error) {
    const pgError = error as { code?: string; message?: string; detail?: string };
    return {
      ok: false,
      code: pgError.code,
      message: pgError.message,
      detail: pgError.detail,
      rows: [],
      rowCount: 0,
    };
  } finally {
    try {
      await client.query('rollback');
    } finally {
      client.release();
    }
  }
}

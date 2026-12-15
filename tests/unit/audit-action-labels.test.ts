/**
 * The wording the audit trail shows an Owner for each action.
 *
 * ## Why this file exists
 *
 * The audit trail is the one screen whose whole purpose is that a person can
 * read it. Phase 9's sweep of the integrated application found it showing
 * `agency.cash_count_approved` in a column whose neighbouring rows said
 * "Signed in" — and that was not a slip in one label. Thirty-eight of the
 * sixty-four actions the seeded book holds had no wording at all, because
 * Track A owns this map and Track B's Agency rail emits actions it never
 * knew about. Neither branch on its own could show the gap.
 *
 * Two things are therefore asserted here, and the second matters more than
 * the first:
 *
 *   1. Every action the application emits has wording a person would use.
 *   2. An action that has none still reads as words. The vocabulary is
 *      open-ended by construction — `savings_audit_triggers` builds its
 *      action as `'savings.' || new.kind`, so a new transaction kind invents
 *      a new action with no code change — and a map alone can never keep up
 *      with that. The fallback is what stops the next one reaching the Owner
 *      as a machine identifier.
 */
import { describe, expect, it } from 'vitest';

import { AUDIT_ACTION_LABELS, auditActionLabel } from '@/lib/domain/audit';

describe('the curated labels', () => {
  it('reads as something a person would say, never as an identifier', () => {
    for (const [action, label] of Object.entries(AUDIT_ACTION_LABELS)) {
      expect(label, `${action} has an empty label`).not.toBe('');
      expect(label, `${action}'s label still looks like an identifier`).not.toMatch(
        /[._]|^[a-z]/,
      );
    }
  });

  it('covers the Agency rail, which is the half the merge exposed', () => {
    // Not an exhaustive list — a list of the ones that were missing, so that
    // removing any of them fails here rather than on the Owner's screen.
    for (const action of [
      'agency_provider.created',
      'agency_agent_line.created',
      'agency_service_type.created',
      'agency.float_replenished',
      'agency.float_statement_submitted',
      'agency.cash_count_submitted',
      'agency.cash_count_approved',
      'agency.commission_settled',
      'agency.payable_settled',
    ]) {
      expect(AUDIT_ACTION_LABELS[action], `${action} has no label`).toBeDefined();
    }
  });

  it('covers membership, savings, benefits and meetings too', () => {
    for (const action of [
      'membership.enrolled',
      'membership.terms_accepted',
      'membership_card.issued',
      'savings_account.opened',
      'savings.deposit',
      'savings.withdrawal',
      'savings_withdrawal.approved',
      'member_loan.pledged',
      'beneficiary.verified',
      'benefit_claim.decided',
      'benefit_payment.posted',
      'meeting.minutes_finalised',
    ]) {
      expect(AUDIT_ACTION_LABELS[action], `${action} has no label`).toBeDefined();
    }
  });
});

describe('an action nobody has written wording for', () => {
  it('prefers the curated label whenever there is one', () => {
    expect(auditActionLabel('auth.signed_in')).toBe('Signed in');
    expect(auditActionLabel('agency.cash_count_approved')).toBe(
      'Approved a till cash count',
    );
  });

  it('still reads as words, not as a key', () => {
    // The shape a dynamically built action takes: a subject, a dot, and what
    // happened to it. `savings.interest_posted` does not exist today; the
    // point is that the day it does, it does not reach a person raw.
    expect(auditActionLabel('savings.interest_posted')).toBe('Savings — interest posted');
    expect(auditActionLabel('agency_till.closed')).toBe('Agency till — closed');
  });

  it('handles an action with no dot in it at all', () => {
    expect(auditActionLabel('reconciled')).toBe('Reconciled');
    expect(auditActionLabel('cash_count')).toBe('Cash count');
  });

  it('never returns the raw action for anything the book holds', () => {
    // Every action in the seeded harness book, as `select distinct action
    // from audit_log` returned it at integration.
    const seeded = [
      'agency.cash_count_approved',
      'agency.cash_count_submitted',
      'agency.commission_settled',
      'agency.float_replenished',
      'agency.float_statement_submitted',
      'agency.payable_settled',
      'agency_agent_line.created',
      'agency_provider.created',
      'agency_service_type.created',
      'beneficiary.registered',
      'beneficiary.verified',
      'benefit_claim.decided',
      'benefit_claim.opened',
      'benefit_document.checked',
      'benefit_payment.posted',
      'meeting.attendance_corrected',
      'meeting.minutes_finalised',
      'meeting.scheduled',
      'meeting.status_changed',
      'member_loan.assessed',
      'member_loan.pledged',
      'membership.enrolled',
      'membership.status_changed',
      'membership.terms_accepted',
      'membership.updated',
      'membership_card.issued',
      'membership_fee.recorded',
      'membership_fee.carried_over',
      'membership_policy.published',
      'membership_policy.updated',
      'product.created',
      'product.updated',
      'savings.deposit',
      'savings.opening_balance',
      'savings.deposit_reversal',
      'savings.withdrawal',
      'savings_account.opened',
      'savings_withdrawal.approved',
      'savings_withdrawal.paid',
      'savings_withdrawal.requested',
    ];

    for (const action of seeded) {
      expect(auditActionLabel(action), `${action} reached the screen raw`).not.toBe(
        action,
      );
      expect(AUDIT_ACTION_LABELS[action], `${action} has no curated label`).toBeDefined();
    }
  });
});

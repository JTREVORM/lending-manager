/**
 * The audit vocabulary and the shape of one recorded event.
 *
 * Separated from `lib/data/audit.ts` in Phase 9 because the audit *screen* is
 * a Client Component and the data module carries `import 'server-only'` — a
 * component that wanted the action labels was dragging the Supabase client
 * into the browser bundle to get them.
 *
 * Nothing here reaches a database. It is the words, the entity names and the
 * row shape: a dictionary, which both sides of the boundary may read.
 */

export interface AuditEntry {
  readonly id: number;
  readonly occurredAt: string;
  readonly actorLabel: string;
  readonly action: string;
  readonly entityType: string;
  readonly entityId: string | null;
  readonly oldValues: unknown;
  readonly newValues: unknown;
  readonly metadata: unknown;
}

/**
 * Every action the triggers record, as a filter vocabulary.
 *
 * Generated from the labels below rather than maintained twice: an action with
 * no label would be invisible in the filter, and one in the filter with no
 * label would read as a raw identifier.
 */
export function auditActions(): readonly string[] {
  return Object.keys(AUDIT_ACTION_LABELS).sort();
}

/** The entity types the trail records, for the entity filter. */
export const AUDIT_ENTITY_TYPES = [
  'membership_policy_version',
  'membership_policy_transitions',
  'membership_policy_assignments',
  'loan_installment_carry_forwards',
  'benefit_death_confirmations',
  'meeting_absence_notices',
  'meeting_fines',
  'meeting_fine_payments',
  'profile',
  'user_role',
  'business_settings',
  'company_settings',
  'client',
  'client_identity',
  'client_guarantor',
  'client_remark',
  'guarantor',
  'guarantor_identity',
  'loan',
  'loan_schedule',
  'loan_payment',
  'payment_allocation',
  'loan_penalty',
  'auth',
] as const;

/** Human wording for the action vocabulary, so the trail reads as sentences. */
export const AUDIT_ACTION_LABELS: Readonly<Record<string, string>> = {
  'membership_policy.timing_recorded': 'Recorded authorized draft policy timing',
  'membership_policy_transitions.recorded': 'Opened a policy transition batch',
  'membership_policy_transitions.changed': 'Changed a policy transition batch',
  'membership_policy_assignments.recorded': 'Assigned dated membership terms',
  'loan_installment_carry_forwards.recorded': 'Carried unpaid collection amounts',
  'benefit_death_confirmations.recorded': 'Recorded a group death confirmation',
  'meeting_absence_notices.recorded': 'Recorded an advance absence notice',
  'meeting_absence_notices.changed': 'Reviewed an advance absence notice',
  'meeting_fines.recorded': 'Assessed a meeting absence fine',
  'meeting_fines.changed': 'Changed meeting fine collection or cancellation',
  'meeting_fine_payments.recorded': 'Received a meeting fine payment',
  'meeting_fine_payments.changed': 'Changed a meeting fine receipt status',
  'user.created': 'Created a user',
  'user.updated': 'Updated a user',
  'user.status_changed': 'Changed an account status',
  'user.password_reset': 'Issued a temporary password',
  'user.role_granted': 'Granted a role',
  'user.role_revoked': 'Revoked a role',
  'settings.updated': 'Changed settings',
  'auth.signed_in': 'Signed in',
  'auth.signed_out': 'Signed out',
  'auth.password_changed': 'Changed their password',
  'auth.sign_in_denied': 'Was refused sign-in',

  // Phase 3 onwards. The trail grew with every phase; the labels did not, so
  // until Phase 8 the viewer showed raw identifiers for most of what it holds.
  'client.created': 'Registered a client',
  'client.updated': 'Updated a client',
  'client.status_changed': "Changed a client's status",
  'client.identity_recorded': "Recorded a client's identification",
  'client.identity_updated': "Updated a client's identification",
  'client.photo_changed': "Changed a client's photograph",
  'client.document_changed': "Changed a client's document",
  'client.auth_linked': 'Linked a client to a login',
  'client.auth_unlinked': 'Unlinked a client from a login',
  'client.remark_added': 'Added an internal note',
  'guarantor.created': 'Registered a guarantor',
  'guarantor.updated': 'Updated a guarantor',
  'guarantor.identity_recorded': "Recorded a guarantor's identification",
  'guarantor.identity_updated': "Updated a guarantor's identification",
  'guarantor.photo_changed': "Changed a guarantor's photograph",
  'guarantor.linked': 'Attached a guarantor to a client',
  'guarantor.link_updated': 'Changed a guarantor attachment',
  'guarantor.unlinked': 'Detached a guarantor from a client',
  'loan.created': 'Started a loan',
  'loan.updated': 'Updated a loan draft',
  'loan.submitted': 'Submitted a loan for approval',
  'loan.approved': 'Approved a loan',
  'loan.returned_to_draft': 'Returned a loan for correction',
  'loan.terms_locked': "Locked a loan's terms",
  'loan.snapshot_created': 'Captured a loan snapshot',
  'loan.disbursed': 'Paid out a loan',
  'loan.schedule_generated': 'Generated a repayment schedule',
  'loan.cancelled': 'Cancelled a loan',
  'loan.cleared': 'Settled a loan',
  'loan.reopened': 'Reopened a settled loan',
  'loan.penalty_applied': 'Applied a late-payment charge',
  // The Owner's corrections. Emitted by the F1-F3 functions, which landed
  // before this map did and so reached the audit trail as raw identifiers.
  'loan.restated': 'Withdrew a misstated agreement',
  'loan.taken_on': 'Registered an existing running loan',
  'loan.agreed_total_applied': 'Applied the total agreed with the borrower',
  'loan.agreed_total_variance_approved': 'Approved a difference in the agreed total',
  'client.merged': 'Merged two records of one borrower',
  'payment.posted': 'Recorded a payment',
  'payment.allocated': 'Applied a payment to a loan',
  'payment.reversed': 'Reversed a payment',
  'product.created': 'Created a loan product',
  'product.updated': 'Updated a loan product',

  // Membership, savings, member lending, benefits and meetings. Written at
  // integration: the trail held all of these and the map held none of them,
  // so an Owner reading the audit saw `membership_card.issued` where every
  // neighbouring row said "Signed in".
  'membership.enrolled': 'Enrolled a member',
  'membership.updated': "Updated a member's record",
  'membership.status_changed': "Changed a member's status",
  'membership.terms_accepted': 'Recorded a member accepting the terms',
  'membership_card.issued': 'Issued a membership card',
  'membership_fee.recorded': 'Received a membership fee',
  // Polytos Phase 22. A fee that was paid before this system existed, and a
  // savings balance that was already held. Neither is a payment taken today,
  // and both say so in the trail: an Owner reading the log should be able to
  // tell a shilling that crossed the counter from a figure carried over.
  'membership_fee.carried_over': 'Carried over a membership fee paid before',
  'membership_policy.published': 'Published membership terms',
  'membership_policy.approved': 'Approved membership terms',
  'membership_policy.status_changed': 'Changed the status of membership terms',
  'membership_policy.updated': 'Changed a draft of the membership terms',
  'savings_account.opened': 'Opened a savings account',
  'savings.deposit': 'Received a savings deposit',
  'savings.opening_balance': 'Carried over a savings balance already held',
  'savings.deposit_reversal': 'Reversed a savings deposit',
  'savings.withdrawal': 'Paid out savings',
  'savings.withdrawal_reversal': 'Reversed a savings withdrawal',
  'savings_withdrawal.requested': 'Requested a savings withdrawal',
  'savings_withdrawal.approved': 'Approved a savings withdrawal',
  'savings_withdrawal.paid': 'Paid an approved savings withdrawal',
  'member_loan.assessed': 'Froze an eligibility assessment onto a member loan',
  'member_loan.pledged': 'Committed savings to a member loan',
  'beneficiary.registered': 'Registered next of kin',
  'beneficiary.verified': 'Checked next of kin',
  'benefit_claim.opened': 'Opened a benefit claim',
  'benefit_claim.decided': 'Decided a benefit claim',
  'benefit_document.checked': 'Accepted or refused claim evidence',
  'benefit_payment.posted': 'Paid a benefit',
  'meeting.scheduled': 'Scheduled a meeting',
  'meeting.status_changed': "Changed a meeting's status",
  'meeting.minutes_finalised': 'Finalised meeting minutes',
  'meeting.attendance_corrected': 'Corrected a meeting register entry',

  // The Agency rail. These are the ones the merge exposed: Track B emits
  // them, Track A owns this map, and neither branch on its own could show
  // that the labels were missing.
  'agency_provider.created': 'Registered an agency provider',
  'agency_agent_line.created': 'Registered an agent line',
  'agency_service_type.created': 'Added an agency service type',
  'agency_service_type.limit_set': 'Set a limit on an agency service type',
  'agency_service_type.threshold_set': 'Set a threshold on an agency service type',
  'agency.float_replenished': 'Replenished agency float',
  'agency.float_statement_submitted': "Reconciled float against the provider's statement",
  'agency.cash_count_submitted': 'Submitted a till cash count',
  'agency.cash_count_approved': 'Approved a till cash count',
  'agency.commission_settled': 'Settled agency commission',
  'agency.payable_settled': 'Settled an amount owed to a provider',
};

/**
 * The wording for one action, and a readable fallback when there is none.
 *
 * ## Why a fallback exists at all
 *
 * A map cannot be complete here, and that is not an oversight in the map.
 * `20261020001200_savings_audit_triggers.sql` builds its action as
 * `'savings.' || new.kind`, and `20261115000200_agency_agent_line_identity`
 * derives an entity name from the table it fired on — so the vocabulary is
 * open-ended by construction. Before this, anything the map missed reached
 * the Owner as a machine identifier: the audit trail showed
 * `agency.cash_count_approved` in a column whose other rows read "Signed in".
 *
 * So an unlabelled action is rendered as its subject and what happened to it,
 * which is wrong in tone at worst rather than unreadable. The curated label
 * is always preferred; this only catches what the map has not reached yet.
 */
export function auditActionLabel(action: string): string {
  const known = AUDIT_ACTION_LABELS[action];
  if (known !== undefined) return known;

  const dot = action.indexOf('.');
  const words = (part: string) => part.replaceAll('_', ' ').trim();
  if (dot === -1) {
    const one = words(action);
    return one.charAt(0).toUpperCase() + one.slice(1);
  }
  const subject = words(action.slice(0, dot));
  const happened = words(action.slice(dot + 1));
  return `${subject.charAt(0).toUpperCase()}${subject.slice(1)} — ${happened}`;
}

import { z } from 'zod';

import { type PaymentMethodLabels, type ReferenceRule } from '@/lib/domain/payment';
import { MEMBERSHIP_CARD_REASONS } from '@/lib/domain/savings';
import { businessDateSchema, optionalString, uuidSchema } from './common';
import {
  consentMethodSchema,
  optionalReference,
  referenceRefiner,
  refineConsentEvidence,
  savingsAmountSchema,
  savingsIdempotencyKeySchema,
  savingsMethodSchema,
  signatureNameSchema,
  signaturePathSchema,
} from './savings-enrolment';

export {
  consentMethodSchema,
  enrolMemberSchema,
  enrolMemberSchemaFor,
  referenceRefiner,
  savingsAmountSchema,
  savingsIdempotencyKeySchema,
  savingsMethodSchema,
  savingsReferenceSchema,
  signatureNameSchema,
  signaturePathSchema,
  type EnrolMemberInput,
} from './savings-enrolment';

/**
 * The one-time code a member reads back.
 *
 * Six digits. The entropy that matters is not in the code but in the single
 * live challenge, the ten-minute window, the one-use rule and the five-attempt
 * limit — all of which are in the database, because a limit enforced only here
 * is no limit at all.
 */
export const consentCodeSchema = z
  .string({ error: 'Enter the code the member read back to you.' })
  .trim()
  .regex(/^\d{6}$/, 'The code is six digits.');

/**
 * Collecting the registration fee on its own.
 *
 * For a membership taken as an application first and paid for afterwards. The
 * amount *is* here, unlike in enrolment, because this is the screen where a
 * counter confirms the figure they took — and `record_membership_fee` checks it
 * against the policy and refuses a mismatch rather than accepting whatever
 * arrives.
 */
export function recordMembershipFeeSchemaFor(
  rule?: ReferenceRule,
  labels?: PaymentMethodLabels,
) {
  return z
    .object({
      membershipId: uuidSchema,
      amount: savingsAmountSchema,
      paymentMethod: savingsMethodSchema,
      externalReference: optionalReference,
      idempotencyKey: savingsIdempotencyKeySchema,
      notes: optionalString(1_000),
    })
    .superRefine(referenceRefiner(rule, labels));
}

/** The shape alone, for a caller with no register to hand. */
export const recordMembershipFeeSchema = recordMembershipFeeSchemaFor();

export type RecordMembershipFeeInput = z.infer<typeof recordMembershipFeeSchema>;

/** Recording a verified acceptance against an existing membership. */
export const recordConsentSchema = z
  .object({
    membershipId: uuidSchema,
    policyVersionId: uuidSchema,
    consentMethod: consentMethodSchema,
    signatureName: signatureNameSchema,
    signaturePath: z
      .union([signaturePathSchema, z.literal('')])
      .transform((value) => (value === '' ? null : value))
      .nullable()
      .optional(),
    witnessProfileId: z
      .union([uuidSchema, z.literal('')])
      .transform((value) => (value === '' ? null : value))
      .nullable()
      .optional(),
    challengeId: z
      .union([uuidSchema, z.literal('')])
      .transform((value) => (value === '' ? null : value))
      .nullable()
      .optional(),
    acceptedPlace: optionalString(160),
  })
  .superRefine(refineConsentEvidence);

export type RecordConsentInput = z.infer<typeof recordConsentSchema>;

/** Sending a member a one-time consent code. */
export const issueConsentCodeSchema = z.object({
  membershipId: uuidSchema,
  policyVersionId: uuidSchema,
});

/** Checking the code the member read back. */
export const redeemConsentCodeSchema = z.object({
  challengeId: uuidSchema,
  code: consentCodeSchema,
});

// ---------------------------------------------------------------------------
// Savings
// ---------------------------------------------------------------------------

/** Opening a savings account for a membership that has none. */
export const openSavingsAccountSchema = z.object({ membershipId: uuidSchema });

/** Recording a deposit at the counter. */
export function recordSavingsDepositSchemaFor(
  rule?: ReferenceRule,
  labels?: PaymentMethodLabels,
) {
  return z
    .object({
      savingsAccountId: uuidSchema,
      amount: savingsAmountSchema,
      paymentMethod: savingsMethodSchema,
      externalReference: optionalReference,
      idempotencyKey: savingsIdempotencyKeySchema,
      notes: optionalString(1_000),
    })
    .superRefine(referenceRefiner(rule, labels));
}

/** The shape alone, for a caller with no register to hand. */
export const recordSavingsDepositSchema = recordSavingsDepositSchemaFor();

export type RecordSavingsDepositInput = z.infer<typeof recordSavingsDepositSchema>;

/**
 * Preparing a withdrawal for review.
 *
 * The reason has a floor on its length, because this is the record of why money
 * left a member's savings and "cash" tells a future reader nothing.
 */
export const requestWithdrawalSchema = z.object({
  savingsAccountId: uuidSchema,
  amount: savingsAmountSchema,
  reason: z
    .string({ error: 'Say what the withdrawal is for.' })
    .trim()
    .min(4, 'Say what the withdrawal is for, in at least 4 characters.')
    .max(500, 'Keep it to 500 characters or fewer.'),
});

export type RequestWithdrawalInput = z.infer<typeof requestWithdrawalSchema>;

/**
 * Deciding a prepared withdrawal.
 *
 * A rejection must say why; an approval need not. The asymmetry is deliberate
 * — a refusal is the thing a member will ask about, and an approval's
 * justification is the request itself.
 *
 * Who may decide is not here: `decide_savings_withdrawal` refuses a decision
 * from whoever prepared it, which this layer cannot check because it does not
 * know who prepared it without a read that would be stale anyway.
 */
export const decideWithdrawalSchema = z
  .object({
    requestId: uuidSchema,
    approve: z.coerce.boolean(),
    notes: optionalString(500),
  })
  .superRefine((value, ctx) => {
    if (!value.approve && (value.notes ?? null) === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['notes'],
        message: 'Say why it was rejected. The member will be told.',
      });
    }
  });

export type DecideWithdrawalInput = z.infer<typeof decideWithdrawalSchema>;

/** Paying an approved withdrawal. */
export function postWithdrawalSchemaFor(
  rule?: ReferenceRule,
  labels?: PaymentMethodLabels,
) {
  return z
    .object({
      requestId: uuidSchema,
      paymentMethod: savingsMethodSchema,
      externalReference: optionalReference,
      idempotencyKey: savingsIdempotencyKeySchema,
    })
    .superRefine(referenceRefiner(rule, labels));
}

/** The shape alone, for a caller with no register to hand. */
export const postWithdrawalSchema = postWithdrawalSchemaFor();

export type PostWithdrawalInput = z.infer<typeof postWithdrawalSchema>;

export const cancelWithdrawalSchema = z.object({
  requestId: uuidSchema,
  reason: z
    .string({ error: 'Say why it is being cancelled.' })
    .trim()
    .min(4, 'Say why it is being cancelled, in at least 4 characters.')
    .max(500, 'Keep it to 500 characters or fewer.'),
});

/**
 * Reversing a posted deposit or withdrawal.
 *
 * Ten characters, matching `reversePaymentSchema`: this is the only record of
 * why a member's savings balance changed without the member doing anything, and
 * "error" is not an explanation. The database floor is four, which is the
 * weaker guarantee that holds when this layer is bypassed.
 */
export const reverseSavingsSchema = z.object({
  transactionId: uuidSchema,
  reason: z
    .string({ error: 'Give the reason for this reversal.' })
    .trim()
    .min(
      10,
      'Explain the reason in at least 10 characters — this is the only record of it.',
    )
    .max(500, 'Keep the reason to 500 characters or fewer.'),
});

export const reverseMembershipFeeSchema = z.object({
  receiptId: uuidSchema,
  reason: z
    .string({ error: 'Give the reason for this reversal.' })
    .trim()
    .min(
      10,
      'Explain the reason in at least 10 characters — this is the only record of it.',
    )
    .max(500, 'Keep the reason to 500 characters or fewer.'),
});

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------

export const issueMembershipCardSchema = z.object({
  membershipId: uuidSchema,
  reason: z.enum(MEMBERSHIP_CARD_REASONS, {
    error: 'Choose why the card is being issued.',
  }),
});

// ---------------------------------------------------------------------------
// Register filters
// ---------------------------------------------------------------------------

/**
 * The savings register's filter.
 *
 * Nothing here fails closed: a malformed filter renders the default view rather
 * than an error, because a filter is a convenience and not a control.
 */
export const savingsSearchSchema = z.object({
  /** Free text: an account number, a membership number, a client name or number. */
  query: z
    .string()
    .trim()
    .max(100, 'Search text is too long.')
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional(),
  status: z
    .union([z.enum(['active', 'dormant', 'closed']), z.literal('all')])
    .default('all')
    .optional(),
  /** `below` finds the members who have not met this month's minimum. */
  compliance: z
    .union([z.enum(['met', 'below']), z.literal('all')])
    .default('all')
    .optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1).optional(),
});

export type SavingsSearchInput = z.infer<typeof savingsSearchSchema>;

/** The statement's period. */
export const savingsStatementSchema = z
  .object({
    savingsAccountId: uuidSchema,
    from: z.union([businessDateSchema, z.literal('')]).optional(),
    to: z.union([businessDateSchema, z.literal('')]).optional(),
  })
  .superRefine((value, ctx) => {
    const from = value.from ?? '';
    const to = value.to ?? '';
    if (from !== '' && to !== '' && from > to) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: 'The end of the period comes before its start.',
      });
    }
  });

export type SavingsStatementInput = z.infer<typeof savingsStatementSchema>;

/** The withdrawal queue's filter. */
export const withdrawalSearchSchema = z.object({
  status: z
    .union([
      z.enum(['pending', 'approved', 'rejected', 'paid', 'cancelled']),
      z.literal('all'),
    ])
    .default('pending')
    .optional(),
  query: z
    .string()
    .trim()
    .max(100, 'Search text is too long.')
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1).optional(),
});

export type WithdrawalSearchInput = z.infer<typeof withdrawalSearchSchema>;

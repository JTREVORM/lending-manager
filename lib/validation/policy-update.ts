import { z } from 'zod';

import {
  paymentMethodLabel,
  PAYMENT_METHOD_CODE,
  type PaymentMethodLabels,
  type ReferenceRule,
} from '@/lib/domain/payment';

const id = z.uuid();
const date = z.iso.date();
const note = z.string().trim().min(3).max(1000);
const optionalText = z.string().trim().max(1000).optional().default('');
/**
 * Receiving a meeting fine.
 *
 * ## The method is a code, not one of four
 *
 * Phase 7, F17. This was `z.enum(['cash', 'mtn_mobile_money', 'airtel_money',
 * 'bank'])`, which made a fine the one payment in the system that could not
 * be taken through a channel the Owner registered. The shape is checked here
 * — a lowercase code, which is what a channel's `code` column allows — and
 * whether the code names a live channel is `post_meeting_fine_payment`'s
 * answer, under the foreign key that replaced the CHECK constraint.
 *
 * ## Why the reference rule is a parameter
 *
 * `requires_external_reference` is a column on `payment_channels`, so a
 * schema built at module load cannot know it. `rule` carries it from the
 * register when the caller has read one, and an empty rule leaves the
 * question to the posting function, which refuses the payment and names the
 * channels in use. No reading of this file decides it.
 */
function fineCollection(rule: ReferenceRule, labels: PaymentMethodLabels) {
  return z
    .object({
      operation: z.literal('collect_fine'),
      fineId: id,
      amount: z
        .string()
        .regex(/^[1-9][0-9]*$/)
        .transform(Number)
        .pipe(z.number().int().max(10000000)),
      method: z.string().trim().regex(PAYMENT_METHOD_CODE, 'Choose a payment method.'),
      reference: z.string().trim().max(200).optional().default(''),
      key: id,
    })
    .superRefine((input, ctx) => {
      const requires = rule[input.method];

      // A code the caller gave no rule for. Not an error here: the posting
      // function names the channels in use, which is a better message than
      // anything this layer could invent.
      if (requires === undefined) return;

      if (requires && input.reference.length < 4) {
        ctx.addIssue({
          code: 'custom',
          path: ['reference'],
          message: 'Enter the network or bank reference.',
        });
      }

      if (!requires && input.reference !== '') {
        ctx.addIssue({
          code: 'custom',
          path: ['reference'],
          message: `${paymentMethodLabel(input.method, labels)} carries no network reference.`,
        });
      }
    });
}

/**
 * The policy-update operations, with the fine-collection rule supplied.
 *
 * A factory rather than a constant because one member of the union needs the
 * channel register. Every other member is unaffected by it, which is why the
 * default below is the schema most callers use.
 */
export function policyUpdateSchemaFor(
  rule: ReferenceRule = {},
  labels: PaymentMethodLabels = {},
) {
  return z.discriminatedUnion('operation', [
    z.object({
      operation: z.literal('record_timing'),
      policyId: id,
      effectiveDate: date,
      reference: z.string().trim().min(3).max(200),
    }),
    z.object({
      operation: z.literal('begin_transition'),
      policyId: id,
      effectiveDate: date,
      note,
    }),
    z.object({
      operation: z.literal('transition_member'),
      transitionId: id,
      membershipId: id,
    }),
    z.object({ operation: z.literal('complete_transition'), transitionId: id }),
    z.object({
      operation: z.literal('record_consent'),
      policyId: id,
      membershipId: id,
      signatureName: z.string().trim().min(2).max(200),
      witnessId: id,
      place: optionalText,
    }),
    z.object({ operation: z.literal('carry_forward'), loanId: id, asOf: date, note }),
    z.object({
      operation: z.literal('record_notice'),
      meetingId: id,
      membershipId: id,
      reasonKind: z.enum([
        'illness',
        'travel',
        'work',
        'bereavement',
        'family',
        'not_stated',
        'other',
      ]),
      reason: note,
      via: z.enum(['in_person', 'telephone', 'sms', 'through_another_member', 'written']),
    }),
    z.object({
      operation: z.literal('review_notice'),
      noticeId: id,
      decision: z.enum(['approved', 'rejected']),
      note,
    }),
    z.object({ operation: z.literal('assess_fines'), meetingId: id }),
    fineCollection(rule, labels),
    z.object({ operation: z.literal('cancel_fine'), fineId: id, note }),
    z.object({ operation: z.literal('reverse_fine_payment'), paymentId: id, note }),
    z.object({
      operation: z.literal('confirm_death'),
      claimId: id,
      membershipId: id,
      statement: note,
      relationship: optionalText,
    }),
  ]);
}

/** The shape alone, for a caller with no register to hand. */
export const policyUpdateSchema = policyUpdateSchemaFor();

export type PolicyOperation = z.infer<typeof policyUpdateSchema>;

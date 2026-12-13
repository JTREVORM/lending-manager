/**
 * Validation shared by enrolment, consent and savings input.
 *
 * ## What this layer decides, and what it must not
 *
 * Shape: that an amount is a positive whole number of shillings, that a method
 * is one the business accepts, that a consent method arrives with the evidence
 * that method requires, that a reason is long enough to mean something.
 *
 * Not policy. The registration fee is checked against the membership's own
 * effective-dated policy version inside `record_membership_fee`; the balance is
 * checked inside `request_savings_withdrawal` and again inside
 * `post_savings_withdrawal` under a row lock. A check here would be stale by
 * the time the money moved — another deposit, another withdrawal, a reversal —
 * and a stale check that passes is worse than none.
 *
 * So: shape here, policy there, and the policy re-evaluated at the moment the
 * money moves rather than carried forward from when the form was filled in.
 *
 * ## Nothing below accepts a verdict, a balance or a number
 *
 * There is no field for `verification_status`, for a balance, for a
 * `signed_amount`, for a transaction number, for a value date or for an actor.
 * A caller that could send `verification_status: 'verified'` could activate a
 * membership on a typed name — which is the exact defect Phase 1 left for this
 * phase to close — and one that could send a balance could print any statement
 * it liked. Each of those is derived by the database from evidence or from the
 * business clock.
 *
 * Every schema here runs on the server. The browser's copy of any of it can be
 * skipped by anyone posting directly, so none of it is the control: Row Level
 * Security, the column guards and the posting functions are.
 */

import { z } from 'zod';

import {
  CONSENT_METHOD_REQUIREMENTS,
  OFFERABLE_CONSENT_METHODS,
  type ConsentMethod,
} from '@/lib/domain/savings';
import {
  PAYMENT_METHOD_CODE,
  paymentMethodLabel,
  type PaymentMethodLabels,
  type ReferenceRule,
} from '@/lib/domain/payment';
import { optionalString, ugxAmountFromText, uuidSchema } from './common';

/**
 * Reuses the payment vocabulary: savings arrive at the same counter.
 *
 * A shape, not an enum. Phase 7, F17: `public.payment_channels` is the
 * vocabulary, and a channel the Owner registered must reach this schema. The
 * `RESTRICT` foreign key on `savings_transactions.payment_method` is what
 * refuses one that does not exist.
 */
export const savingsMethodSchema = z
  .string({ error: 'Choose how the money was received.' })
  .trim()
  .min(2, 'Choose how the money was received.')
  .max(32, 'Choose how the money was received.')
  .regex(PAYMENT_METHOD_CODE, 'Choose how the money was received.');

/**
 * A savings amount, in whole shillings.
 *
 * The same hardened parser a loan principal and a payment use, so `50000,00`
 * is refused rather than becoming UGX 5,000,000.
 */
export const savingsAmountSchema = ugxAmountFromText({
  empty: 'Enter the amount.',
  malformed:
    'Enter a whole number of shillings, for example 50000 or 50,000. Ugandan shillings have no smaller unit.',
  nonPositive: 'Enter an amount greater than zero.',
});

/**
 * A network or bank reference, normalised exactly as a payment's is.
 *
 * Trimmed and upper-cased and nothing else stripped: an internal character the
 * network put there is part of the reference. The same normalisation is applied
 * again in the database, so a caller that skipped this layer cannot store a
 * variant that defeats the uniqueness rule by case or whitespace alone.
 */
export const savingsReferenceSchema = z
  .string()
  .trim()
  .toUpperCase()
  .min(4, 'A transaction reference is at least 4 characters.')
  .max(64, 'That transaction reference is too long.')
  .regex(
    /^[A-Z0-9][A-Z0-9.\-_]*$/,
    'A transaction reference may contain only letters, numbers, dots, hyphens and underscores.',
  );

/**
 * The idempotency key for one submission.
 *
 * Minted server-side when the form renders and carried as a hidden field, so a
 * double tap, a lost response and a replayed form all arrive with the same key.
 * Required rather than optional: an optional key would make the protection
 * depend on the caller remembering to send one, and the caller that forgets is
 * exactly the one that double-submits. See ADR-030.
 */
export const savingsIdempotencyKeySchema = uuidSchema;

/**
 * The cross-field reference rule, shared by every money-moving schema here.
 *
 * Cash has no network reference and sending one is *refused* rather than
 * ignored, because silently dropping something a staff member typed loses
 * information they believed they had recorded.
 */
function refineReference(
  value: { readonly paymentMethod: string; readonly externalReference?: string | null },
  ctx: z.RefinementCtx,
  rule: ReferenceRule = {},
  labels: PaymentMethodLabels = {},
): void {
  // Phase 7, F17. Was `value.paymentMethod === 'cash'`. A code the caller
  // gave no rule for is left alone: the posting function refuses it, naming
  // the channels in use, which is a better message than a guess here.
  const requires = rule[value.paymentMethod];
  if (requires === undefined) return;

  const isCash = !requires;
  const reference = value.externalReference ?? null;

  if (!isCash && reference === null) {
    ctx.addIssue({
      code: 'custom',
      path: ['externalReference'],
      message:
        'Enter the reference from the network or the bank. It is what makes the line findable when the account is reconciled.',
    });
  }

  if (isCash && reference !== null) {
    ctx.addIssue({
      code: 'custom',
      path: ['externalReference'],
      message: `${paymentMethodLabel(value.paymentMethod, labels)} deposits carry no external reference. The transaction number is the reference.`,
    });
  }
}

/**
 * The reference refiner, bound to the register's answer.
 *
 * Phase 7, F17. Each money-moving schema below is a factory taking this, with
 * a module-level constant for a caller that has no register: the shape is
 * still checked, the cross-field rule is skipped, and the database still
 * refuses a reference that does not belong. The actions use the factories, so
 * a staff member is told before they confirm.
 */
export function referenceRefiner(
  rule: ReferenceRule = {},
  labels: PaymentMethodLabels = {},
): (
  value: { readonly paymentMethod: string; readonly externalReference?: string | null },
  ctx: z.RefinementCtx,
) => void {
  return (value, ctx) => {
    refineReference(value, ctx, rule, labels);
  };
}

export const optionalReference = z
  .union([savingsReferenceSchema, z.literal('')])
  .transform((value) => (value === '' ? null : value))
  .nullable()
  .optional();

// ---------------------------------------------------------------------------
// Consent
// ---------------------------------------------------------------------------

/**
 * How consent was taken.
 *
 * Only the four offerable methods. `legacy_typed_name` is deliberately absent
 * from the enum rather than merely discouraged: it exists so the Phase 1 rows
 * that carry a typed name can be labelled honestly as `unverified`, and
 * offering it as an input would be offering a way to record a new acceptance
 * that can never satisfy activation.
 */
export const consentMethodSchema = z.enum(
  OFFERABLE_CONSENT_METHODS as [ConsentMethod, ...ConsentMethod[]],
  { error: 'Choose how the member’s acceptance was taken.' },
);

/**
 * The storage path of an uploaded signature.
 *
 * `memberships/<membership id>/signature/<file>`, which is the shape
 * `storage_path_membership_id()` reads the membership out of — and that
 * function is what makes "this member's own signature" expressible as a
 * storage policy predicate. A path of any other shape denies every policy, so
 * it is refused here rather than uploaded somewhere nothing can ever read.
 */
export const signaturePathSchema = z
  .string()
  .trim()
  .max(400, 'That path is too long.')
  .regex(
    /^memberships\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/signature\/[A-Za-z0-9._-]+$/,
    'A signature has to be stored under its own membership, as memberships/<id>/signature/<file>.',
  );

/**
 * The name the member signed as.
 *
 * Kept, and still required, even though it is no longer the evidence. It is how
 * a person reading the record later knows which name was used — a member who
 * signs "Nakato S." where the client record says "Sarah Nakato" is a question
 * worth being able to ask. What changed in Phase 2 is that this no longer
 * *proves* anything on its own.
 */
export const signatureNameSchema = z
  .string({ error: 'Enter the name the member signed as.' })
  .trim()
  .min(2, 'Enter the name the member signed as.')
  .max(160, 'That name is too long.');

/**
 * The evidence rule, shared by enrolment and by re-acceptance.
 *
 * Each method requires exactly one piece of evidence, or none, and
 * `CONSENT_METHOD_REQUIREMENTS` is the single statement of which — so this
 * function and the four branches inside
 * `membership_terms_acceptances_guard` cannot drift into disagreeing about
 * what `one_time_code` needs.
 */
export function refineConsentEvidence(
  value: {
    readonly consentMethod: ConsentMethod;
    readonly signaturePath?: string | null;
    readonly witnessProfileId?: string | null;
    readonly challengeId?: string | null;
  },
  ctx: z.RefinementCtx,
): void {
  const required = CONSENT_METHOD_REQUIREMENTS[value.consentMethod];

  const MESSAGES = {
    signaturePath: 'Upload the signed document before recording the acceptance.',
    witnessProfileId: 'Choose the member of staff who witnessed this.',
    challengeId:
      'Send the member a code and have them read it back before recording the acceptance.',
  } as const;

  for (const field of required) {
    if ((value[field] ?? null) === null) {
      ctx.addIssue({ code: 'custom', path: [field], message: MESSAGES[field] });
    }
  }

  // Evidence that belongs to a different method is refused rather than
  // ignored, for the same reason a cash reference is: it means the person
  // filling the form believes something is recorded that is not.
  const EVIDENCE = ['signaturePath', 'witnessProfileId', 'challengeId'] as const;
  for (const field of EVIDENCE) {
    if (!required.includes(field) && (value[field] ?? null) !== null) {
      ctx.addIssue({
        code: 'custom',
        path: [field],
        message:
          'That is not the evidence this method takes. Clear it or change the method.',
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Enrolment
// ---------------------------------------------------------------------------

/**
 * Enrolling a client as a member.
 *
 * One form, one transaction: `enrol_member` takes the fee, posts its journal,
 * records the verified acceptance, activates the membership, opens the savings
 * account and takes an optional first deposit — or rolls every one of them
 * back. There is deliberately no half-enrolled state to clean up, because the
 * two most expensive states this system could hold are a member who paid and is
 * not active, and a member who is active and did not pay.
 *
 * The fee **amount** is absent. It comes from the membership's policy version
 * inside the function, so a caller cannot enrol somebody for a shilling.
 */
export function enrolMemberSchemaFor(
  rule: ReferenceRule = {},
  labels: PaymentMethodLabels = {},
) {
  return z
    .object({
      clientId: uuidSchema,
      paymentMethod: savingsMethodSchema,
      externalReference: optionalReference,
      idempotencyKey: savingsIdempotencyKeySchema,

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

      /** A first deposit taken at the counter, at the same time. Optional. */
      initialDeposit: z
        .union([savingsAmountSchema, z.literal('')])
        .transform((value) => (value === '' ? null : value))
        .nullable()
        .optional(),
      depositReference: optionalReference,
      notes: optionalString(1_000),
    })
    .superRefine((value, ctx) => {
      refineReference(value, ctx, rule, labels);
      refineConsentEvidence(value, ctx);

      // The deposit rides on the same payment channel as the fee, because it is
      // the same money arriving at the same counter in the same act. So its
      // reference follows the same rule — read from the channel's own row, not
      // from a comparison against the literal 'cash'.
      const requires = rule[value.paymentMethod];
      const isCash = requires === false;
      const depositReference = value.depositReference ?? null;

      if ((value.initialDeposit ?? null) === null && depositReference !== null) {
        ctx.addIssue({
          code: 'custom',
          path: ['depositReference'],
          message: 'There is no deposit for this reference to belong to.',
        });
      }

      if ((value.initialDeposit ?? null) !== null && requires !== undefined) {
        if (!isCash && depositReference === null) {
          ctx.addIssue({
            code: 'custom',
            path: ['depositReference'],
            message: 'Enter the reference for the deposit as well as for the fee.',
          });
        }
        if (depositReference !== null && depositReference === value.externalReference) {
          ctx.addIssue({
            code: 'custom',
            path: ['depositReference'],
            message: 'Use a different transaction reference for the savings deposit.',
          });
        }
        if (isCash && depositReference !== null) {
          ctx.addIssue({
            code: 'custom',
            path: ['depositReference'],
            message: `${paymentMethodLabel(value.paymentMethod, labels)} deposits carry no external reference.`,
          });
        }
      }
    });
}

/** The shape alone, for a caller with no register to hand. */
export const enrolMemberSchema = enrolMemberSchemaFor();

export type EnrolMemberInput = z.infer<typeof enrolMemberSchema>;

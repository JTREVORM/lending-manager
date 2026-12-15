/**
 * Validation for direct membership registration, and for what a member
 * brought with them from the previous register.
 *
 * ## Why this is its own module and not an extension of two others
 *
 * A direct registration is a client registration and an enrolment at once, so
 * the obvious move is to intersect `createClientSchema` with
 * `enrolMemberSchema`. It is the wrong move twice over. `createClientSchema`
 * carries fields this form does not take, `enrolMemberSchema` requires a
 * `clientId` this form is creating rather than choosing, and — the reason that
 * matters — the registration fee becomes *optional* here, which is a rule
 * neither of those schemas can express without weakening what it says for its
 * own callers.
 *
 * Each field still comes from the same primitive the other forms use, so the
 * shape of a phone number, a name, an amount and a consent signature is
 * stated in exactly one place however the person reaches the register.
 *
 * ## None of this is the control
 *
 * Every schema here runs on the server, and the browser's copy of any of it
 * can be skipped by anybody posting directly. What refuses a carried-over fee
 * without the capability, a second one on the same membership, an opening
 * balance written by hand or an activation with neither route settled is the
 * database. This is the layer that puts a readable sentence under the right
 * field; it is not the layer that keeps the books honest.
 */

import { z } from 'zod';

import { type PaymentMethodLabels, type ReferenceRule } from '@/lib/domain/payment';
import {
  dateOfBirthSchema,
  optionalNinSchema,
  optionalUgandanPhoneSchema,
  sexSchema,
} from './client';
import {
  businessDateSchema,
  fullNameSchema,
  optionalString,
  ugandanPhoneSchema,
  uuidSchema,
} from './common';
import {
  consentMethodSchema,
  optionalReference,
  refineConsentEvidence,
  savingsAmountSchema,
  savingsIdempotencyKeySchema,
  savingsMethodSchema,
  signatureNameSchema,
  signaturePathSchema,
} from './savings-enrolment';

/**
 * An optional free-text field: blank becomes null rather than an empty string.
 *
 * The same two helpers `lib/validation/client.ts` keeps private, restated
 * rather than exported from there: exporting them would make a pair of local
 * conveniences part of that module's contract, and they are four lines.
 */
const optionalText = (label: string, max: number) =>
  z
    .union([
      z
        .string()
        .trim()
        .max(max, `${label} cannot be longer than ${String(max)} characters.`),
      z.literal(''),
    ])
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional()
    .transform((value) => value ?? null);

/** A required free-text field, trimmed. */
const requiredText = (label: string, max: number, min = 2) =>
  z
    .string({ error: `${label} is required.` })
    .trim()
    .min(min, `${label} is required.`)
    .max(max, `${label} cannot be longer than ${String(max)} characters.`);

/** How the registration fee is being settled. */
export const FEE_MODES = ['collect', 'carried_over'] as const;
export type FeeMode = (typeof FEE_MODES)[number];

export const feeModeSchema = z.enum(FEE_MODES, {
  error: 'Say whether the fee is being paid now or was paid before.',
});

/**
 * Where a carried-over figure came from in the previous register.
 *
 * Required wherever a carry-over is, and that is the point: a membership
 * activated on a fee nobody can trace is a member the business cannot show
 * paid. Two characters is a low bar deliberately — "p14" is a real answer from
 * a real book — but blank is not an answer.
 */
export const evidenceReferenceSchema = z
  .string()
  .trim()
  .min(2, 'Say where this came from in the previous register.')
  .max(200, 'That reference is too long.');

/**
 * A date in the past that a previous register gives.
 *
 * Deliberately not `dateOfBirthSchema` (which demands an adult) and not
 * `businessDateSchema` alone (which admits tomorrow). A fee paid tomorrow is a
 * fee that has not been paid.
 */
export const carriedDateSchema = businessDateSchema.refine(
  (value) =>
    value <= new Date(Date.now() + 36 * 60 * 60 * 1000).toISOString().slice(0, 10),
  { message: 'That date is in the future.' },
);

const optionalAmount = z
  .union([savingsAmountSchema, z.literal('')])
  .transform((value) => (value === '' ? null : value))
  .nullable()
  .optional();

const optionalCarriedDate = z
  .union([carriedDateSchema, z.literal('')])
  .transform((value) => (value === '' ? null : value))
  .nullable()
  .optional();

const optionalEvidence = z
  .union([evidenceReferenceSchema, z.literal('')])
  .transform((value) => (value === '' ? null : value))
  .nullable()
  .optional();

/**
 * Registering somebody who was never a borrower, and enrolling them.
 *
 * `rule` and `labels` come from the payment-channel register, so a channel the
 * business configures later states its own answer about whether it carries
 * somebody else's reference — the same arrangement `enrolMemberSchemaFor` is
 * built on.
 */
export function registerMemberDirectlySchemaFor(
  rule: ReferenceRule = {},
  labels: PaymentMethodLabels = {},
) {
  return z
    .object({
      // --- the person ----------------------------------------------------
      fullName: fullNameSchema,
      sex: sexSchema,
      dateOfBirth: dateOfBirthSchema,
      phone: ugandanPhoneSchema,
      alternativePhone: optionalUgandanPhoneSchema,
      occupation: requiredText('Occupation', 80),
      businessType: optionalText('Business type', 80),
      villageArea: requiredText('Village or area', 80),
      district: requiredText('District', 60),
      nin: optionalNinSchema,
      clientNotes: optionalText('Notes', 2_000),

      // --- the enrolment --------------------------------------------------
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

      // --- the fee ---------------------------------------------------------
      feeMode: feeModeSchema,
      // Optional at this layer because a carried-over fee takes no channel. The
      // refinement below requires it when the fee is being handed over.
      paymentMethod: z
        .union([savingsMethodSchema, z.literal('')])
        .transform((value) => (value === '' ? null : value))
        .nullable()
        .optional(),
      externalReference: optionalReference,
      carriedFeeAmount: optionalAmount,
      carriedFeePaidOn: optionalCarriedDate,
      carriedFeeEvidence: optionalEvidence,

      // --- savings ----------------------------------------------------------
      initialDeposit: optionalAmount,
      depositReference: optionalReference,
      openingBalance: optionalAmount,
      openingHeldSince: optionalCarriedDate,
      openingEvidence: optionalEvidence,

      notes: optionalString(1_000),
      existingClientId: z
        .union([uuidSchema, z.literal('')])
        .transform((value) => (value === '' ? null : value))
        .nullable()
        .optional(),
      confirmNotDuplicate: z
        .union([z.literal('yes'), z.literal('')])
        .transform((value) => value === 'yes')
        .optional(),
    })
    .superRefine((value, ctx) => {
      if (value.alternativePhone !== null && value.alternativePhone === value.phone) {
        ctx.addIssue({
          code: 'custom',
          path: ['alternativePhone'],
          message: 'The alternative number is the same as the main number.',
        });
      }

      refineConsentEvidence(value, ctx);

      const deposit = value.initialDeposit ?? null;
      const carried = value.feeMode === 'carried_over';
      const needsChannel = !carried || deposit !== null;

      if (needsChannel && (value.paymentMethod ?? null) === null) {
        ctx.addIssue({
          code: 'custom',
          path: ['paymentMethod'],
          message: carried
            ? 'Say how the first deposit arrived.'
            : 'Say how the registration fee arrived.',
        });
      }

      // --- the fee that is being handed over now ---------------------------
      const method = value.paymentMethod ?? null;
      const requires = method === null ? undefined : rule[method];
      const label = (method === null ? undefined : labels[method]) ?? 'These';
      const reference = value.externalReference ?? null;

      if (!carried && method !== null && requires !== undefined) {
        if (requires && reference === null) {
          ctx.addIssue({
            code: 'custom',
            path: ['externalReference'],
            message: `${label} payments need the reference from the network or the bank.`,
          });
        }
        if (!requires && reference !== null) {
          ctx.addIssue({
            code: 'custom',
            path: ['externalReference'],
            message: `${label} payments carry no external reference.`,
          });
        }
      }

      if (carried && reference !== null) {
        ctx.addIssue({
          code: 'custom',
          path: ['externalReference'],
          message: 'A fee paid before this system has no payment reference here.',
        });
      }

      // --- the fee that was paid before ------------------------------------
      if (carried) {
        if ((value.carriedFeeAmount ?? null) === null) {
          ctx.addIssue({
            code: 'custom',
            path: ['carriedFeeAmount'],
            message: 'Enter what the previous register says was paid.',
          });
        }
        if ((value.carriedFeePaidOn ?? null) === null) {
          ctx.addIssue({
            code: 'custom',
            path: ['carriedFeePaidOn'],
            message: 'Enter the date the previous register gives.',
          });
        }
        if ((value.carriedFeeEvidence ?? null) === null) {
          ctx.addIssue({
            code: 'custom',
            path: ['carriedFeeEvidence'],
            message: 'Say where this came from in the previous register.',
          });
        }
      } else {
        for (const field of [
          'carriedFeeAmount',
          'carriedFeePaidOn',
          'carriedFeeEvidence',
        ] as const) {
          if ((value[field] ?? null) !== null) {
            ctx.addIssue({
              code: 'custom',
              path: [field],
              message: 'The fee is being paid now, so there is nothing to carry over.',
            });
          }
        }
      }

      // --- the deposit -------------------------------------------------------
      const depositReference = value.depositReference ?? null;

      if (deposit === null && depositReference !== null) {
        ctx.addIssue({
          code: 'custom',
          path: ['depositReference'],
          message: 'There is no deposit for this reference to belong to.',
        });
      }

      if (deposit !== null && requires !== undefined) {
        if (requires && depositReference === null) {
          ctx.addIssue({
            code: 'custom',
            path: ['depositReference'],
            message: 'Enter the reference for the deposit as well.',
          });
        }
        if (!requires && depositReference !== null) {
          ctx.addIssue({
            code: 'custom',
            path: ['depositReference'],
            message: `${label} deposits carry no external reference.`,
          });
        }
        if (depositReference !== null && depositReference === reference) {
          ctx.addIssue({
            code: 'custom',
            path: ['depositReference'],
            message: 'Use a different transaction reference for the savings deposit.',
          });
        }
      }

      // --- the balance they already hold --------------------------------------
      const opening = value.openingBalance ?? null;

      if (opening !== null) {
        if ((value.openingHeldSince ?? null) === null) {
          ctx.addIssue({
            code: 'custom',
            path: ['openingHeldSince'],
            message: 'Enter the date the member has been saving since.',
          });
        }
        if ((value.openingEvidence ?? null) === null) {
          ctx.addIssue({
            code: 'custom',
            path: ['openingEvidence'],
            message: 'Say where the balance came from in the previous register.',
          });
        }
      } else {
        for (const field of ['openingHeldSince', 'openingEvidence'] as const) {
          if ((value[field] ?? null) !== null) {
            ctx.addIssue({
              code: 'custom',
              path: [field],
              message: 'There is no carried-over balance for this to describe.',
            });
          }
        }
      }
    });
}

export const registerMemberDirectlySchema = registerMemberDirectlySchemaFor();

export type RegisterMemberDirectlyInput = z.infer<typeof registerMemberDirectlySchema>;

/**
 * Carrying a fee over onto a membership that already exists.
 *
 * The separate path for a member enrolled a moment ago, or at some point
 * before this feature existed, whose fee turns out to have been paid in the
 * previous register. It settles nothing by itself — the membership still has
 * to be activated, and the guard still has to agree.
 */
export const carriedOverFeeSchema = z.object({
  membershipId: uuidSchema,
  amount: savingsAmountSchema,
  paidOn: carriedDateSchema,
  evidenceReference: evidenceReferenceSchema,
  idempotencyKey: savingsIdempotencyKeySchema,
  notes: optionalString(1_000),
});

export type CarriedOverFeeInput = z.infer<typeof carriedOverFeeSchema>;

/** Carrying a savings balance onto a membership that already exists. */
export const openingSavingsBalanceSchema = z.object({
  membershipId: uuidSchema,
  amount: savingsAmountSchema,
  heldSince: carriedDateSchema,
  evidenceReference: evidenceReferenceSchema,
  idempotencyKey: savingsIdempotencyKeySchema,
  notes: optionalString(1_000),
});

export type OpeningSavingsBalanceInput = z.infer<typeof openingSavingsBalanceSchema>;

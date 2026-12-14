/**
 * Validation for loan input.
 *
 * ## What this layer does and does not decide
 *
 * These schemas check *shape*: that an amount is a positive whole number of
 * shillings, that a term is an integer, that a client identifier looks like
 * one. They deliberately do **not** check the commercial rules — the minimum
 * amount, the permitted terms, the multi-month threshold, the guarantor
 * count.
 *
 * Those live in `public.validate_loan_for_approval`, in the database, for two
 * reasons. They depend on settings that can change between a draft being
 * entered and it being approved, so a check at entry time would be stale. And
 * they must hold against a caller who bypasses this layer entirely, which
 * anybody with a token can do.
 *
 * So: shape here, policy there, and the policy is re-evaluated at the moment
 * of approval rather than carried forward from when the form was filled in.
 *
 * ## No totals are ever accepted from the browser
 *
 * There is no field for `totalInterest` or `totalExpectedRepayment` in any
 * schema below. The figures shown while entering a loan are a preview; the
 * ones that count are computed by the database at approval. A schema that
 * accepted a total would imply the browser's arithmetic mattered.
 */

import { z } from 'zod';

import { MAX_SUPPORTED_TERM_MONTHS } from '@/lib/domain/loan';
import { MAX_BPS } from '@/lib/domain/rate';
import { ugxAmountFromText, uuidSchema } from './common';

/**
 * A loan principal, in whole shillings.
 *
 * Fractional input is **rejected rather than rounded**. Someone typing
 * `100000.50` has either mistyped or is thinking in a currency that is not
 * UGX, and quietly turning it into `100001` would hide which.
 */
export const loanPrincipalSchema = ugxAmountFromText({
  empty: 'Enter the loan amount.',
  malformed:
    'Enter a whole number of shillings, for example 600000 or 600,000. Ugandan shillings have no smaller unit.',
  nonPositive: 'Enter an amount greater than zero.',
});

/**
 * A loan term in whole months.
 *
 * Bounded here only by what the engine can compute. Whether a *particular*
 * term is commercially permitted for a *particular* amount is a settings
 * question, answered at approval.
 */
export const loanTermSchema = z.coerce
  .number({ error: 'Choose a loan period.' })
  .int('A loan period is a whole number of months.')
  .min(1, 'A loan runs for at least one month.')
  .max(
    MAX_SUPPORTED_TERM_MONTHS,
    `A loan period cannot exceed ${String(MAX_SUPPORTED_TERM_MONTHS)} months.`,
  );

/**
 * The repayment rhythm.
 *
 * Validated as a non-empty key rather than against a fixed list: the
 * permitted frequencies are rows in `repayment_frequencies`, which the
 * business can change, and the database checks membership at approval. A
 * hard-coded enum here would silently stop accepting a frequency the business
 * had just added.
 */
export const repaymentFrequencySchema = z
  .string({ error: 'Choose how often the borrower will pay.' })
  .trim()
  .min(1, 'Choose how often the borrower will pay.')
  .max(40);

/**
 * The date the business intends to hand over the money.
 *
 * Not the date Phase 5 will schedule from — that is the actual
 * `disbursed_at`. This is a plan, so a future date is normal and a past one
 * is permitted: a loan entered on Monday for money handed over on Friday, and
 * a loan recorded late, are both ordinary.
 */
export const proposedDisbursementDateSchema = z
  .string({ error: 'Enter the intended disbursement date.' })
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the date as YYYY-MM-DD.')
  .refine(
    (value) => {
      const parsed = new Date(`${value}T00:00:00Z`);

      if (Number.isNaN(parsed.getTime())) return false;

      // Read back, because `Date.parse` rolls an impossible day over rather
      // than rejecting it — 2026-02-30 would silently become 2 March.
      const [year, month, day] = value.split('-').map(Number);

      return (
        parsed.getUTCFullYear() === year &&
        parsed.getUTCMonth() + 1 === month &&
        parsed.getUTCDate() === day
      );
    },
    { message: 'That is not a real date. Check the day and month.' },
  )
  .refine((value) => value >= '2020-01-01', {
    message: 'Check the year.',
  });

const optionalNote = (label: string, max: number) =>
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

/**
 * The rate a loan officer proposes, where the product permits one.
 *
 * Optional, and null means "the product's standard rate". The agreed rate is
 * still set by `approve_loan`, which refuses a proposal outside what the
 * product allows and refuses any proposal at all on a product that does not
 * permit an override — so this is a request, not a price.
 */
export const proposedInterestRateSchema = z
  // The empty branch comes first, deliberately. `z.coerce.number()` turns `''`
  // into `0`, which passes every numeric rule below it — so an empty field
  // would silently become a zero-per-cent proposal rather than "the product's
  // own rate". Found by a test that asserts blank means null.
  .union([
    z.literal(''),
    z.coerce
      .number()
      .int('Enter the rate in basis points, as a whole number.')
      .min(0, 'A rate cannot be negative.')
      .max(MAX_BPS, 'That rate is implausibly high.'),
  ])
  .transform((value) => (value === '' ? null : value))
  .nullable()
  .optional()
  .transform((value) => value ?? null);

/**
 * The total repayment the business agreed with the borrower.
 *
 * Optional, and blank is the normal answer: most loans are written at the
 * figure the engine computes and have nothing separate to record. Where the
 * business agreed a round total at the counter — which is what the paper
 * register carried — this is where that figure goes, and the loan is approved
 * against it rather than against the computed one.
 *
 * Bounded by the database rather than here: it may not be below the
 * principal, it may differ from the calculated total only within the
 * business's tolerance or with the Owner's recorded approval, and the
 * interest it implies may never exceed the product's rate ceiling. Those are
 * rules about money and they are enforced where the money is, in
 * `approve_loan`. What this schema does is refuse anything that is not a
 * whole number of shillings, so a mistyped decimal is not quietly rounded
 * into the price of a loan.
 */
export const agreedTotalRepaymentSchema = z
  .union([
    z.literal(''),
    ugxAmountFromText({
      empty: 'Enter the total agreed with the borrower, or leave it blank.',
      malformed:
        'Enter a whole number of shillings, for example 293500 or 293,500. Ugandan shillings have no smaller unit.',
      nonPositive: 'Enter a total greater than zero, or leave it blank.',
    }),
  ])
  .transform((value) => (value === '' ? null : value))
  .nullable()
  .optional()
  .transform((value) => value ?? null);

/**
 * Starting a loan draft.
 *
 * Phase 13 puts the product first. It is required rather than defaulted,
 * because which product a loan is written under decides the rate, the
 * permitted amounts, the cadences, the guarantor count and which questions
 * the application asks — and a loan that silently landed on whichever product
 * happened to be the default would be a loan nobody chose the terms of.
 *
 * `loans_stamp_product` still supplies the default for a row written by some
 * other route, which is a backstop rather than a path this form uses.
 */
export const createLoanSchema = z.object({
  // Not the bare `uuidSchema`: a `select` with nothing selected submits no
  // entry at all, so `formData.get('clientId')` is null rather than '', and
  // `z.string()` then answers "Invalid input: expected string, received
  // null" — a sentence that names no field and tells a loan officer nothing.
  // A draft whose borrower had since been blacklisted hit exactly that and
  // could not be saved. The picker now always carries the loan's own
  // borrower (`LoanFormDataOptions`), and this says something a person can
  // act on if a control ever goes missing again.
  clientId: z
    .string({ error: 'Choose the borrower.' })
    .uuid('Must be a valid identifier.'),
  loanProductId: z
    .string({ error: 'Choose the loan product.' })
    .uuid('Must be a valid identifier.'),
  principalAmount: loanPrincipalSchema,
  loanTermMonths: loanTermSchema,
  repaymentFrequency: repaymentFrequencySchema,
  proposedInterestRateBps: proposedInterestRateSchema,
  proposedDisbursementDate: proposedDisbursementDateSchema,
  agreedTotalRepayment: agreedTotalRepaymentSchema,
  notes: optionalNote('Notes', 2000),
});

export type CreateLoanInput = z.infer<typeof createLoanSchema>;

/**
 * Editing a draft.
 *
 * The same fields, because a draft is editable in full. Note the absence of
 * `status`, every attribution column, and both totals: the status moves
 * through its own operations and the figures are the database's.
 */
export const updateLoanDraftSchema = createLoanSchema.safeExtend({
  loanId: uuidSchema,
});

export type UpdateLoanDraftInput = z.infer<typeof updateLoanDraftSchema>;

/** Submitting for a decision. Carries nothing but the loan. */
export const submitLoanSchema = z.object({ loanId: uuidSchema });

/** Approving. Nothing to supply: every figure is computed server-side. */
export const approveLoanSchema = z.object({ loanId: uuidSchema });

/**
 * The Owner accepting a difference between the agreed and the calculated total.
 *
 * The justification is required and its lower bound is deliberate, for the
 * same reason a cancellation reason has one: "ok" is not a record of a
 * decision about the price of a loan, and this is the sentence an auditor will
 * read years later.
 */
export const approveLoanTotalVarianceSchema = z.object({
  loanId: uuidSchema,
  justification: z
    .string({ error: 'Say why the business is accepting this total.' })
    .trim()
    .min(10, 'Say why in a sentence, so the record explains itself later.')
    .max(2000, 'A justification cannot be longer than 2000 characters.'),
});

/** Returning a draft for correction, with a note saying what to change. */
export const returnLoanSchema = z.object({
  loanId: uuidSchema,
  reviewNote: z
    .string({ error: 'Say what needs changing.' })
    .trim()
    .min(3, 'Say what needs changing, so it can be corrected.')
    .max(500, 'A review note cannot be longer than 500 characters.'),
});

/**
 * Disbursing.
 *
 * One entered field: which account the money is actually leaving.
 *
 * It used to carry none, and `disburse_loan`'s `p_funding_account_id`
 * defaulted to null, which the journal reads as "the branch's cash at hand".
 * That is where the money often is not. In production the business held
 * 148,000 at hand and another 276,500 between MTN, Airtel and the bank, so a
 * 273,913 loan the business could plainly fund was refused for want of funds
 * in an account nobody had chosen. The account is now chosen, by whoever is
 * handing the money over.
 *
 * Still optional, and null still means cash at hand: a caller that names no
 * account (the import rehearsals, and any older form still posting) behaves
 * exactly as before. The database decides whether the chosen account is
 * spendable, belongs to this branch and holds enough.
 */
export const disburseLoanSchema = z.object({
  loanId: uuidSchema,
  fundingAccountId: z
    .union([z.literal(''), uuidSchema])
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional()
    .transform((value) => value ?? null),
});

/**
 * Cancelling.
 *
 * The reason is required, and the lower bound is deliberate: "no" is not a
 * reason, and this is a permanent record of a decision not to lend.
 */
export const cancelLoanSchema = z.object({
  loanId: uuidSchema,
  reason: z
    .string({ error: 'Say why this loan is being cancelled.' })
    .trim()
    .min(3, 'Say why. This is recorded against the loan permanently.')
    .max(500, 'A reason cannot be longer than 500 characters.'),
});

/**
 * Filtering the loan register.
 *
 * Phase 13 adds two axes the loan module navigates by: the workflow stage —
 * the thirteen views the brief names — and the product. `status` stays,
 * because a link built before this phase should keep working and because
 * "every cancelled loan" is a question somebody still asks.
 */
export const loanSearchSchema = z.object({
  stage: z
    .union([z.string().trim().max(40), z.literal('')])
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional()
    .transform((value) => value ?? null),
  productId: z
    .union([uuidSchema, z.literal('')])
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional()
    .transform((value) => value ?? null),
  query: z
    .union([z.string().trim().max(120), z.literal('')])
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional()
    .transform((value) => value ?? null),
  status: z
    .union([z.string().trim().max(40), z.literal('')])
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional()
    .transform((value) => value ?? null),
  clientId: z
    .union([uuidSchema, z.literal('')])
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional()
    .transform((value) => value ?? null),
  page: z.coerce.number().int().min(1).max(10_000).optional().default(1),
});

export type LoanSearchInput = z.infer<typeof loanSearchSchema>;

/** The preview request: enough to compute a breakdown, and nothing more. */
export const loanPreviewSchema = z.object({
  principalAmount: loanPrincipalSchema,
  loanTermMonths: loanTermSchema,
});

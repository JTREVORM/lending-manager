import { z } from 'zod';

/**
 * What an Owner may type into a membership policy version.
 *
 * ## Why this is a module of its own
 *
 * `policy-update.ts` carries the *operations* on a policy that is already
 * settled — its timing, its transitions, a member's consent to it. This file
 * carries the figures themselves, and there are forty of them across five
 * sections. Folding them into the discriminated union there would bury the
 * operations in field definitions.
 *
 * ## Blank is not zero, and it is not false
 *
 * Fifteen of these columns are nullable, and `NULL` on them means *nobody has
 * decided yet* — the database's readiness columns are generated from exactly
 * that distinction, and approving a version freezes whatever they hold. So
 * every optional decision here maps an empty form field to `null` and keeps
 * `0`, `false` and `'no_separate_cap'` as the answers they are. A client who
 * says "no separate yearly ceiling" has decided something; a client who has
 * not reached the question has not. Collapsing the two would quietly approve a
 * policy with its benefits switched off for good.
 *
 * The ranges below are the table's own CHECK constraints, restated so the
 * person gets a sentence rather than a constraint name. The database remains
 * the authority; this is the courtesy layer in front of it.
 */

const id = z.uuid();

/**
 * A whole number a person typed, within the column's range.
 *
 * Exported for `membership-settings.ts`, which asks the same questions in the
 * Owner's words rather than the policy screen's. Two parsers for one column
 * would be two chances to accept a figure the other would refuse.
 */
export const wholeNumber = (options: {
  readonly label: string;
  readonly min: number;
  readonly max: number;
}) =>
  z.union([z.string(), z.number()]).transform((value, ctx) => {
    const text = typeof value === 'number' ? String(value) : value.trim();

    if (text === '') {
      ctx.addIssue({ code: 'custom', message: `${options.label} is required.` });
      return z.NEVER;
    }

    // Spaces and thousands separators are formatting; anything else is not a
    // number. A decimal point is refused rather than rounded, for the reason
    // `ugxAmountFromText` refuses one: somebody typing 4000.50 is either
    // mistyping or thinking in another currency.
    const spaceless = text.replace(/\s/g, '');
    const grouped = /^\d{1,3}(,\d{3})+$/.test(spaceless);
    const plain = /^\d+$/.test(spaceless);

    if (!grouped && !plain) {
      ctx.addIssue({
        code: 'custom',
        message: `${options.label} must be a whole number.`,
      });
      return z.NEVER;
    }

    const parsed = Number(spaceless.replace(/,/g, ''));

    if (!Number.isSafeInteger(parsed) || parsed < options.min || parsed > options.max) {
      ctx.addIssue({
        code: 'custom',
        message: `${options.label} must be between ${options.min.toLocaleString('en-UG')} and ${options.max.toLocaleString('en-UG')}.`,
      });
      return z.NEVER;
    }

    return parsed;
  });

/** The same, where leaving it blank means the decision has not been taken. */
export const undecidedNumber = (options: {
  readonly label: string;
  readonly min: number;
  readonly max: number;
}) =>
  z
    .union([z.string(), z.number()])
    .optional()
    .transform((value, ctx) => {
      const text =
        value === undefined
          ? ''
          : typeof value === 'number'
            ? String(value)
            : value.trim();
      if (text === '') return null;

      const result = wholeNumber(options).safeParse(text);
      if (!result.success) {
        ctx.addIssue({
          code: 'custom',
          message: result.error.issues[0]?.message ?? `${options.label} is not valid.`,
        });
        return z.NEVER;
      }
      return result.data;
    });

/** One of a fixed set, or `null` where the question is still open. */
export const undecidedChoice = <const Values extends readonly [string, ...string[]]>(
  values: Values,
) =>
  z
    .union([z.enum(values), z.literal('')])
    .optional()
    .transform((value) => (value === undefined || value === '' ? null : value));

/** A yes/no decision, where blank is neither. */
export const undecidedBoolean = z
  .union([z.enum(['yes', 'no']), z.literal('')])
  .optional()
  .transform((value) => (value === undefined || value === '' ? null : value === 'yes'));

// ---------------------------------------------------------------------------
// The figures every version must carry
//
// These columns are NOT NULL, so a draft always has a number in them. They are
// still editable until the version is approved.
// ---------------------------------------------------------------------------

const settledFigures = {
  registrationFee: wholeNumber({
    label: 'The registration fee',
    min: 0,
    max: 100_000_000,
  }),
  monthlySavingsMinimum: wholeNumber({
    label: 'The monthly savings minimum',
    min: 1,
    max: 1_000_000_000,
  }),
  savingsQualifyingMonths: wholeNumber({
    label: 'The number of qualifying months',
    min: 1,
    max: 60,
  }),

  memberLoanInterestRateBps: wholeNumber({
    label: 'The member loan rate',
    min: 0,
    max: 100_000,
  }),
  memberLoanMaxTermMonths: wholeNumber({
    label: 'The longest member loan term',
    min: 1,
    max: 120,
  }),
  memberLoanWeeklyCadenceMaxMonths: wholeNumber({
    label: 'The longest weekly-repayment term',
    min: 0,
    max: 120,
  }),
  nonMemberLoanMaxTermMonths: wholeNumber({
    label: 'The longest non-member loan term',
    min: 1,
    max: 120,
  }),

  medicalBenefitRateBps: wholeNumber({
    label: 'The medical benefit rate',
    min: 0,
    max: 10_000,
  }),
  medicalBenefitMinAdmissionDays: wholeNumber({
    label: 'The minimum admission',
    min: 0,
    max: 365,
  }),
  familyCondolenceBenefit: wholeNumber({
    label: 'The family condolence benefit',
    min: 0,
    max: 1_000_000_000,
  }),
  memberBereavementBenefit: wholeNumber({
    label: 'The member bereavement benefit',
    min: 0,
    max: 1_000_000_000,
  }),
} as const;

// ---------------------------------------------------------------------------
// The decisions that may still be open
// ---------------------------------------------------------------------------

const openDecisions = {
  interestBasis: undecidedChoice(['per_month', 'per_loan']),
  interestMethod: undecidedChoice(['flat', 'reducing_balance_monthly']),
  savingsToLoanMultiplierBps: undecidedNumber({
    label: 'The savings multiplier',
    min: 0,
    max: 1_000_000,
  }),
  qualifyingMonthsConsecutive: undecidedBoolean,
  savingsWithdrawalWithActiveLoan: undecidedChoice([
    'allowed',
    'blocked',
    'above_pledged',
  ]),
  profitDistributionBasis: undecidedChoice([
    'pro_rata_savings',
    'pro_rata_savings_months',
    'equal_shares',
  ]),

  medicalBenefitCapMode: undecidedChoice(['amount', 'no_separate_cap']),
  medicalBenefitAnnualCap: undecidedNumber({
    label: 'The yearly medical ceiling',
    min: 0,
    max: 1_000_000_000,
  }),
  medicalBenefitClaimsPerYear: undecidedNumber({
    label: 'The number of medical claims a year',
    min: 0,
    max: 52,
  }),
  medicalBenefitYearBasis: undecidedChoice(['calendar_year', 'enrolment_anniversary']),
  benefitQualificationBasis: undecidedChoice([
    'waiting_period_days',
    'savings_qualifying_months',
  ]),
  benefitWaitingPeriodDays: undecidedNumber({
    label: 'The waiting period',
    min: 0,
    max: 3_650,
  }),
  deathConfirmationsRequired: undecidedNumber({
    label: 'The number of death confirmations',
    min: 0,
    max: 20,
  }),

  meetingAbsenceFine: undecidedNumber({
    label: 'The meeting absence fine',
    min: 0,
    max: 10_000_000,
  }),
} as const;

/**
 * The cross-field rules, which are the table's own and are restated here so
 * the person is told which field to fix rather than which constraint failed.
 */
function checkCoherence(
  input: {
    readonly memberLoanMaxTermMonths: number;
    readonly memberLoanWeeklyCadenceMaxMonths: number;
    readonly medicalBenefitCapMode: 'amount' | 'no_separate_cap' | null;
    readonly medicalBenefitAnnualCap: number | null;
    readonly benefitQualificationBasis:
      'waiting_period_days' | 'savings_qualifying_months' | null;
    readonly benefitWaitingPeriodDays: number | null;
  },
  ctx: z.RefinementCtx,
): void {
  if (input.memberLoanWeeklyCadenceMaxMonths > input.memberLoanMaxTermMonths) {
    ctx.addIssue({
      code: 'custom',
      path: ['memberLoanWeeklyCadenceMaxMonths'],
      message: 'Weekly repayment cannot run longer than the longest member loan term.',
    });
  }

  if (
    input.medicalBenefitCapMode === 'amount' &&
    input.medicalBenefitAnnualCap === null
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['medicalBenefitAnnualCap'],
      message: 'Enter the yearly ceiling, or choose no separate ceiling instead.',
    });
  }

  if (
    input.medicalBenefitCapMode !== 'amount' &&
    input.medicalBenefitAnnualCap !== null
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['medicalBenefitCapMode'],
      message: 'A yearly ceiling was entered, so choose "A yearly ceiling" above.',
    });
  }

  if (
    input.benefitQualificationBasis === 'waiting_period_days' &&
    input.benefitWaitingPeriodDays === null
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['benefitWaitingPeriodDays'],
      message: 'Enter how many days after joining a benefit may first be claimed.',
    });
  }
}

/** A new draft version. */
export const policyDraftCreateSchema = z
  .object({
    version: z
      .string()
      .trim()
      .regex(
        /^[0-9]+\.[0-9]+$/,
        'A version is two numbers separated by a dot, e.g. 3.0.',
      ),
    title: z.string().trim().min(3, 'Give the version a title.').max(200),
    ...settledFigures,
    ...openDecisions,
    notes: z.string().trim().max(4000).optional().default(''),
  })
  .superRefine(checkCoherence);

export type PolicyDraftCreateInput = z.infer<typeof policyDraftCreateSchema>;

/** Changes to a draft that has not been approved. */
export const policyDraftUpdateSchema = z
  .object({
    policyId: id,
    title: z.string().trim().min(3, 'Give the version a title.').max(200),
    ...settledFigures,
    ...openDecisions,
    notes: z.string().trim().max(4000).optional().default(''),
  })
  .superRefine(checkCoherence);

export type PolicyDraftUpdateInput = z.infer<typeof policyDraftUpdateSchema>;

/**
 * Approval.
 *
 * `acknowledgedIncomplete` is the deliberate friction. Approving freezes the
 * figures for good, so a version approved with decisions still open has those
 * activities closed on it permanently — a new version is the only way back.
 * The action refuses unless the person has been shown exactly which ones and
 * has said to go ahead anyway. It is not a second capability and it weakens
 * nothing: the capability check and the database's own rules are unchanged.
 */
export const policyApprovalSchema = z.object({
  policyId: id,
  reference: z
    .string()
    .trim()
    .min(3, 'Record the authorising minute or resolution.')
    .max(200),
  acknowledgedIncomplete: z
    .union([z.literal('yes'), z.literal('')])
    .optional()
    .transform((value) => value === 'yes'),
});

export type PolicyApprovalInput = z.infer<typeof policyApprovalSchema>;

/** Putting an approved version into force. */
export const policyActivationSchema = z.object({ policyId: id });

export type PolicyActivationInput = z.infer<typeof policyActivationSchema>;

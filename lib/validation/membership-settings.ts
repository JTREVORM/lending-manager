import { z } from 'zod';

import {
  undecidedBoolean,
  undecidedChoice,
  undecidedNumber,
  wholeNumber,
} from '@/lib/validation/membership-policy';

/**
 * What an Owner may type into Membership Settings.
 *
 * ## Why this is not `membership-policy.ts`
 *
 * That module validates the *policy drafting screen* — a surface Phase 8
 * removes from ordinary use. Its messages are written in that screen's
 * vocabulary: "The savings multiplier must be between 0 and 1,000,000", which
 * is a correct statement about a basis-point column and a useless one to an
 * Owner who was asked *how many times their savings may a member borrow*.
 *
 * So the parsers are shared — imported above, because two parsers for one
 * column would be two chances to accept a figure the other refuses — and the
 * **sentences** are rewritten here, in the words the settings screen puts
 * beside each control. A message naming the wrong screen's vocabulary is a
 * message the person has to translate, and §5 of the brief forbids exactly
 * that.
 *
 * ## One schema per section
 *
 * Because that is how a person works. An Owner who came to change the
 * registration fee submits the general section; nothing else is sent, nothing
 * else is parsed, and nothing else can fail validation and block them. The
 * sections that carry an undecided rule accept it as still undecided — a
 * blank is `null`, and `null` keeps the activity closed with the missing
 * setting named rather than opening it on a guess.
 *
 * ## Blank, zero and false are three different answers
 *
 * The same distinction `membership-policy.ts` makes, and for the same reason:
 * `qualifyingMonthsConsecutive: false` is a decision that the months need not
 * run consecutively, and treating it as undecided would hold up a programme
 * that is ready to run. Only an empty field is undecided.
 */

/** The multiple a member may borrow against their savings, as a multiple. */
const savingsMultiple = z
  .union([z.string(), z.number()])
  .optional()
  .transform((value, ctx) => {
    const text =
      value === undefined ? '' : typeof value === 'number' ? String(value) : value.trim();

    if (text === '') return null;

    const spaceless = text.replace(/\s/g, '').replace(/,/g, '');

    // A multiple is the one figure on this screen a business states as a
    // decimal — "one and a half times savings" is a real policy — so unlike
    // every amount here it accepts up to two decimal places, and refuses
    // anything finer because basis points cannot carry it.
    if (!/^\d+(\.\d{1,2})?$/.test(spaceless)) {
      ctx.addIssue({
        code: 'custom',
        message:
          'Enter how many times their savings a member may borrow, such as 2 or 1.5.',
      });
      return z.NEVER;
    }

    const times = Number(spaceless);

    if (times <= 0 || times > 100) {
      ctx.addIssue({
        code: 'custom',
        message: 'A member may borrow between 0.01 and 100 times their savings.',
      });
      return z.NEVER;
    }

    // Rounded rather than truncated, and exact for two decimal places:
    // 1.5 is 15000 basis points, and floating point must not make it 14999.
    return Math.round(times * 10000);
  });

/** A rate a person typed as a percentage, kept in basis points. */
const percentageRate = (options: {
  readonly message: string;
  readonly maxPercent: number;
}) =>
  z.union([z.string(), z.number()]).transform((value, ctx) => {
    const text = typeof value === 'number' ? String(value) : value.trim();

    if (text === '') {
      ctx.addIssue({ code: 'custom', message: options.message });
      return z.NEVER;
    }

    const spaceless = text.replace(/\s/g, '').replace(/,/g, '').replace(/%$/, '');

    // Two decimal places, because a basis point is one hundredth of a
    // percent and anything finer cannot be stored. 5.25% is 525 bps.
    if (!/^\d+(\.\d{1,2})?$/.test(spaceless)) {
      ctx.addIssue({ code: 'custom', message: options.message });
      return z.NEVER;
    }

    const percent = Number(spaceless);

    if (percent < 0 || percent > options.maxPercent) {
      ctx.addIssue({
        code: 'custom',
        message: `Enter a rate between 0% and ${String(options.maxPercent)}%.`,
      });
      return z.NEVER;
    }

    return Math.round(percent * 100);
  });

/** A withheld activity's reason, which the business owes whoever is turned away. */
const withheldReason = z
  .string()
  .optional()
  .transform((value) => {
    const text = (value ?? '').trim();
    return text === '' ? null : text;
  })
  .refine((value) => value === null || value.length <= 500, {
    message: 'Keep the explanation under 500 characters.',
  });

/** A checkbox, which is absent from the form data when it is not ticked. */
const checkbox = z
  .union([z.literal('on'), z.literal('true'), z.literal('')])
  .optional()
  .transform((value) => value === 'on' || value === 'true');

// ---------------------------------------------------------------------------
// General membership — §4
// ---------------------------------------------------------------------------

export const generalMembershipSettingsSchema = z.object({
  programmeName: z
    .string()
    .transform((value) => value.trim())
    .refine((value) => value.length >= 3, {
      message: 'Give the membership programme a name of at least 3 characters.',
    })
    .refine((value) => value.length <= 200, {
      message: 'Keep the programme name under 200 characters.',
    }),

  enrolmentOffered: checkbox,
  enrolmentWithheldReason: withheldReason,

  registrationFee: wholeNumber({
    label: 'The registration fee',
    min: 0,
    max: 100_000_000,
  }),

  savingsQualifyingMonths: wholeNumber({
    label: 'The number of qualifying months of savings',
    min: 1,
    max: 60,
  }),

  meetingAbsenceFine: undecidedNumber({
    label: 'The meeting absence charge',
    min: 0,
    max: 10_000_000,
  }),

  /** Set when the Owner has read what withdrawing an activity in use does. */
  confirmAffectsExistingMembers: checkbox,
});

export type GeneralMembershipSettingsInput = z.infer<
  typeof generalMembershipSettingsSchema
>;

// ---------------------------------------------------------------------------
// Savings — §4, and two of the five §5 decisions
// ---------------------------------------------------------------------------

export const savingsSettingsSchema = z.object({
  savingsOffered: checkbox,
  savingsWithheldReason: withheldReason,

  monthlySavingsMinimum: wholeNumber({
    label: 'The minimum monthly contribution',
    min: 1,
    max: 1_000_000_000,
  }),

  /** §5. Blank stays undecided and keeps savings closed, with this named. */
  qualifyingMonthsConsecutive: undecidedBoolean,

  /** §5. Likewise. */
  savingsWithdrawalWithActiveLoan: undecidedChoice([
    'allowed',
    'blocked',
    'above_pledged',
  ]),

  confirmAffectsExistingMembers: checkbox,
});

export type SavingsSettingsInput = z.infer<typeof savingsSettingsSchema>;

// ---------------------------------------------------------------------------
// Member lending — §4, three of the five §5 decisions, and §6
// ---------------------------------------------------------------------------

export const memberLendingSettingsSchema = z
  .object({
    memberLendingOffered: checkbox,
    memberLendingWithheldReason: withheldReason,

    memberLoanInterestRate: percentageRate({
      message: 'Enter the member loan interest rate, such as 5 or 5.5.',
      maxPercent: 1000,
    }),

    /** §5. */
    interestBasis: undecidedChoice(['per_month', 'per_loan']),
    /** §5. */
    interestMethod: undecidedChoice(['flat', 'reducing_balance_monthly']),
    /** §5, asked as a multiple and stored in basis points. */
    savingsToLoanMultiplier: savingsMultiple,

    memberLoanMaxTermMonths: wholeNumber({
      label: 'The longest member loan',
      min: 1,
      max: 120,
    }),
    memberLoanWeeklyCadenceMaxMonths: wholeNumber({
      label: 'The length up to which repayments are collected weekly',
      min: 0,
      max: 120,
    }),
    nonMemberLoanMaxTermMonths: wholeNumber({
      label: 'The longest loan for someone who is not a member',
      min: 1,
      max: 120,
    }),

    /** §6. Blank leaves it undecided, and monthly member loans stay refused. */
    monthAnchor: undecidedChoice(['clamp_to_month_end', 'roll_forward_to_next_month']),

    confirmAffectsExistingMembers: checkbox,
  })
  .superRefine((input, ctx) => {
    // The table states this as `weekly_cadence_within_term`. Said here as a
    // sentence about the two controls, beside the one that is wrong.
    if (input.memberLoanWeeklyCadenceMaxMonths > input.memberLoanMaxTermMonths) {
      ctx.addIssue({
        code: 'custom',
        path: ['memberLoanWeeklyCadenceMaxMonths'],
        message: `Weekly collection cannot run longer than the longest member loan, which is ${String(input.memberLoanMaxTermMonths)} months.`,
      });
    }
  });

export type MemberLendingSettingsInput = z.infer<typeof memberLendingSettingsSchema>;

// ---------------------------------------------------------------------------
// Benefits — §4
// ---------------------------------------------------------------------------

export const benefitSettingsSchema = z
  .object({
    benefitsOffered: checkbox,
    benefitsWithheldReason: withheldReason,

    medicalBenefitRate: percentageRate({
      message: 'Enter the share of the bill the business pays, such as 5.',
      maxPercent: 100,
    }),
    medicalBenefitMinAdmissionDays: wholeNumber({
      label: 'The qualifying admission length',
      min: 0,
      max: 365,
    }),

    medicalBenefitCapMode: undecidedChoice(['amount', 'no_separate_cap']),
    medicalBenefitAnnualCap: undecidedNumber({
      label: 'The yearly ceiling',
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

    familyCondolenceBenefit: wholeNumber({
      label: 'The family condolence payment',
      min: 0,
      max: 1_000_000_000,
    }),
    memberBereavementBenefit: wholeNumber({
      label: 'The member bereavement payment',
      min: 0,
      max: 1_000_000_000,
    }),
    deathConfirmationsRequired: undecidedNumber({
      label: 'The number of people who must confirm a death',
      min: 1,
      max: 10,
    }),

    confirmAffectsExistingMembers: checkbox,
  })
  .superRefine((input, ctx) => {
    if (
      input.medicalBenefitCapMode === 'amount' &&
      input.medicalBenefitAnnualCap === null
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['medicalBenefitAnnualCap'],
        message:
          'You chose a yearly ceiling, so enter the amount of it — or choose "No yearly ceiling" instead.',
      });
    }

    if (
      input.medicalBenefitCapMode !== 'amount' &&
      input.medicalBenefitAnnualCap !== null
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['medicalBenefitCapMode'],
        message: 'You entered a yearly ceiling, so choose "A yearly ceiling" above.',
      });
    }

    if (
      input.benefitQualificationBasis === 'waiting_period_days' &&
      input.benefitWaitingPeriodDays === null
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['benefitWaitingPeriodDays'],
        message:
          'You chose to qualify members by a waiting period, so enter how many days it is.',
      });
    }

    if (
      input.benefitQualificationBasis !== 'waiting_period_days' &&
      input.benefitWaitingPeriodDays !== null
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['benefitQualificationBasis'],
        message:
          'You entered a waiting period, so choose "After a waiting period" above.',
      });
    }
  });

export type BenefitSettingsInput = z.infer<typeof benefitSettingsSchema>;

// ---------------------------------------------------------------------------
// Profit sharing — §4
// ---------------------------------------------------------------------------

/**
 * The one section that refuses to be switched on without its rule.
 *
 * §4: *"Do not silently enable profit sharing without defined business
 * rules."* The refusal is in the database as well — a screen is not a control
 * — and it is here too so the Owner is told beside the control they ticked
 * rather than by a message at the top of the page.
 */
export const profitSharingSettingsSchema = z
  .object({
    profitSharingOffered: checkbox,
    profitSharingWithheldReason: withheldReason,
    profitDistributionBasis: undecidedChoice([
      'pro_rata_savings',
      'pro_rata_savings_months',
      'equal_shares',
    ]),
  })
  .superRefine((input, ctx) => {
    if (input.profitSharingOffered && input.profitDistributionBasis === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['profitDistributionBasis'],
        message:
          'Choose how the year’s profit is divided before offering profit sharing. There is no default: a dividend formula is the company’s to decide.',
      });
    }
  });

export type ProfitSharingSettingsInput = z.infer<typeof profitSharingSettingsSchema>;

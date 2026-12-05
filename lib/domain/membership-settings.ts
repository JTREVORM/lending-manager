/**
 * Membership Settings — the business's words for every rule it configures.
 *
 * ## Why this module exists
 *
 * Phase 8's brief is one requirement with two halves. The first: *"Remove the
 * need for ordinary business users to interact with Membership Policy Version
 * 1, Membership Policy Version 2, draft policy, approve policy, publish
 * policy, put policy in force, policy transition management."* The second,
 * and the one this file carries: *"Do not display raw database field names to
 * ordinary users. Do not invent financial terms on behalf of the company."*
 *
 * Those two instructions pull in opposite directions unless something
 * translates. The database holds `savings_to_loan_multiplier_bps` and the
 * readiness function names `savingsToLoanMultiplier`, because a stable key is
 * what two systems can agree on. An Owner holds a question: *how many times
 * their savings may a member borrow?* This module is the one place those meet,
 * so that a screen never has to invent the sentence and two screens can never
 * invent different ones.
 *
 * ## It asks questions; it does not answer them
 *
 * Every entry is a **question** and, where the choice has a consequence the
 * business should understand before choosing, a plain statement of that
 * consequence. Not one entry carries a default, a recommendation or a
 * suggested figure. The brief forbids inventing financial terms, and a
 * "typical" interest basis pre-selected in a dropdown is exactly that — it is
 * how a company ends up contractually committed to a rule nobody decided.
 *
 * ## The keys are the contract with the database
 *
 * `membership_activity_readiness()` returns these keys in `missing_settings`
 * and `limited_by_settings`, and `assert_membership_terms_coherent()` returns
 * one in `DETAIL` when it refuses a value. `tests/unit/membership-settings.
 * test.ts` and `tests/db/membership-settings.test.ts` hold the two lists to
 * the same set, so a key added on one side and forgotten on the other fails a
 * test rather than rendering as a blank sentence.
 */

// ---------------------------------------------------------------------------
// The sections of the screen
// ---------------------------------------------------------------------------

/**
 * The five sections, in the order a business configures them.
 *
 * It is the order of dependency as well as the order of the brief's §4:
 * members join, they save, they borrow against the savings, they claim, and
 * at the end of a year they are paid a share. A section cannot sensibly be
 * filled in before the one above it, and the screen shows them in this order
 * for that reason rather than alphabetically.
 */
export const MEMBERSHIP_SETTINGS_SECTIONS = [
  'general',
  'savings',
  'lending',
  'benefits',
  'profit_sharing',
] as const;

export type MembershipSettingsSection = (typeof MEMBERSHIP_SETTINGS_SECTIONS)[number];

export const MEMBERSHIP_SETTINGS_SECTION_LABELS: Readonly<
  Record<MembershipSettingsSection, string>
> = {
  general: 'General membership',
  savings: 'Savings',
  lending: 'Member lending',
  benefits: 'Membership benefits',
  profit_sharing: 'Profit sharing',
} as const;

export const MEMBERSHIP_SETTINGS_SECTION_DESCRIPTIONS: Readonly<
  Record<MembershipSettingsSection, string>
> = {
  general:
    'Whether the business is taking members, what joining costs, and what a member has to do to qualify.',
  savings:
    'What members are asked to save, how often, and when they may take savings back.',
  lending: 'What a member may borrow, what it costs them, and how it is paid back.',
  benefits: 'What the business pays a member on a hospital admission or a death.',
  profit_sharing:
    'Whether members receive a share of the year’s surplus, and on what basis.',
} as const;

// ---------------------------------------------------------------------------
// Every setting, as a question
// ---------------------------------------------------------------------------

export interface MembershipSettingDescriptor {
  /** The section of the settings screen this belongs to. */
  readonly section: MembershipSettingsSection;
  /** The label beside the control. Short, and not a database column name. */
  readonly label: string;
  /**
   * What the business is being asked, in full. Shown as help text, and as the
   * sentence that names a missing setting.
   */
  readonly question: string;
  /**
   * What follows from the choice, where that is not obvious. Omitted where
   * the label says everything — padding every field with a paragraph is how
   * a settings screen stops being read.
   */
  readonly consequence?: string;
}

/**
 * The five decisions `isActivityReady()` waits on, and every other setting
 * the screen writes.
 *
 * The five the brief's §5 names are marked in the comments, because they are
 * the ones a reader will come here to check.
 */
export const MEMBERSHIP_SETTINGS: Readonly<Record<string, MembershipSettingDescriptor>> =
  {
    // --- General -----------------------------------------------------------
    programmeName: {
      section: 'general',
      label: 'Programme name',
      question: 'What is the membership programme called?',
      consequence:
        'It appears on membership forms, receipts and the member’s own portal.',
    },
    enrolmentOffered: {
      section: 'general',
      label: 'Taking new members',
      question: 'Is the business accepting membership applications at the moment?',
      consequence:
        'Turning this off stops new applications being taken. Existing members keep their membership, their savings and their loans.',
    },
    registrationFee: {
      section: 'general',
      label: 'Registration fee',
      question: 'What does a new member pay to join?',
      consequence:
        'Charged once, when a membership is activated. It is income to the business and never part of the member’s savings.',
    },
    savingsQualifyingMonths: {
      section: 'general',
      label: 'Qualifying months of savings',
      question:
        'How many qualifying monthly savings must a member have before they may borrow on member terms?',
    },
    meetingAbsenceFine: {
      section: 'general',
      label: 'Meeting absence charge',
      question: 'What is a member charged for missing a meeting without notice?',
      consequence:
        'Leave this empty if the business does not charge for absence. A charge is assessed by a Manager and never by the person who marked the register.',
    },

    // --- Savings -----------------------------------------------------------
    savingsOffered: {
      section: 'savings',
      label: 'Taking member savings',
      question: 'Is the business taking member savings at the moment?',
      consequence:
        'Turning this off closes deposits and withdrawals for every member until it is turned back on. Balances and history are untouched.',
    },
    monthlySavingsMinimum: {
      section: 'savings',
      label: 'Minimum monthly contribution',
      question: 'What is the least a member must save in a month for it to count?',
      consequence:
        'A month in which a member saves less than this does not count towards qualifying. A member may always save more.',
    },
    /** One of the five §5 decisions. */
    qualifyingMonthsConsecutive: {
      section: 'savings',
      label: 'Must qualifying months run consecutively?',
      question:
        'Must the qualifying months of savings follow one after another, or do months count whenever they happen?',
      consequence:
        'If they must run consecutively, a member who misses one month starts the count again. If not, every qualifying month counts whenever it was saved.',
    },
    /** One of the five §5 decisions. */
    savingsWithdrawalWithActiveLoan: {
      section: 'savings',
      label: 'Withdrawing savings while a member loan is outstanding',
      question:
        'May a member take out savings while they still owe money on a member loan?',
      consequence:
        'A member loan is secured against the member’s savings. Allowing withdrawals in full removes that security; allowing only the amount above what secures the loan keeps it.',
    },

    // --- Member lending ----------------------------------------------------
    memberLendingOffered: {
      section: 'lending',
      label: 'Offering member loans',
      question: 'Is the business lending to members at the moment?',
      consequence:
        'Turning this off stops new member loans being prepared. Loans already approved keep their agreed terms and are still collected.',
    },
    memberLoanInterestRate: {
      section: 'lending',
      label: 'Member loan interest rate',
      question: 'What interest rate does a member pay on a member loan?',
    },
    /** One of the five §5 decisions. */
    interestBasis: {
      section: 'lending',
      label: 'How often the rate is charged',
      question:
        'Is the member loan interest rate charged for each month of the loan, or once for the whole loan?',
      consequence:
        'The difference is large. On a five-month loan, a rate charged monthly costs five times a rate charged once.',
    },
    /** One of the five §5 decisions. */
    interestMethod: {
      section: 'lending',
      label: 'What the rate is charged on',
      question:
        'Is interest worked out on the full amount borrowed for the whole term, or only on what is still owed?',
      consequence:
        'Charging on the full amount costs the member more than charging on what is still owed, because the balance falls as they repay.',
    },
    /** One of the five §5 decisions. */
    savingsToLoanMultiplier: {
      section: 'lending',
      label: 'How much a member may borrow against their savings',
      question: 'How many times their savings balance may a member borrow?',
      consequence:
        'This is the ceiling on a member loan. A member with UGX 300,000 saved and a limit of two times may borrow up to UGX 600,000.',
    },
    memberLoanMaxTermMonths: {
      section: 'lending',
      label: 'Longest member loan',
      question: 'What is the longest a member loan may run for, in months?',
    },
    memberLoanWeeklyCadenceMaxMonths: {
      section: 'lending',
      label: 'Weekly collection up to',
      question:
        'Up to what loan length are repayments collected weekly rather than monthly?',
      consequence:
        'A loan of this length or shorter is collected weekly. Anything longer is collected monthly.',
    },
    nonMemberLoanMaxTermMonths: {
      section: 'lending',
      label: 'Longest loan for someone who is not a member',
      question:
        'What is the longest loan the business offers a customer who is not a member?',
    },
    /**
     * Not a membership policy value at all — it lives on the repayment cadence
     * — and it belongs on this screen because it is the one remaining answer a
     * monthly member loan cannot be scheduled without. §6 of the brief.
     */
    monthAnchor: {
      section: 'lending',
      label: 'Monthly repayment date convention',
      question:
        'When a monthly repayment falls due on a day the month does not have — the 31st in February, for instance — which day is it collected on?',
      consequence:
        'This is written once and cannot be changed afterwards, because loans are scheduled against it and changing it would move collection dates on agreements already made.',
    },
    guarantorRequirement: {
      section: 'lending',
      label: 'Guarantors',
      question:
        'How many guarantors must a member loan have, and what must each provide?',
      consequence:
        'Guarantor requirements are set under Settings → Guarantor rules and apply to every loan, member and non-member alike.',
    },
    penaltyRule: {
      section: 'lending',
      label: 'Late payment charge',
      question: 'What is charged when a repayment is late?',
      consequence:
        'The late payment charge and the grace period are set under Settings → Lending rules and apply to every loan. A loan keeps the charge captured when it was approved.',
    },

    // --- Benefits ----------------------------------------------------------
    benefitsOffered: {
      section: 'benefits',
      label: 'Offering membership benefits',
      question: 'Is the business paying membership benefits at the moment?',
      consequence:
        'Turning this off stops new claims being assessed. Claims already decided and amounts already paid are untouched.',
    },
    medicalBenefitRate: {
      section: 'benefits',
      label: 'Medical benefit share of the bill',
      question: 'What share of an eligible hospital bill does the business pay?',
    },
    medicalBenefitMinAdmissionDays: {
      section: 'benefits',
      label: 'Qualifying admission length',
      question: 'An admission must be longer than how many days to qualify?',
    },
    medicalBenefitCapMode: {
      section: 'benefits',
      label: 'Yearly ceiling on the medical benefit',
      question:
        'Is there a shilling ceiling on what the medical benefit pays one member in a year, or none?',
      consequence:
        'A share of an uncapped bill is an uncapped liability. Until this is answered the medical benefit stays closed — the condolence and bereavement payments do not, because they do not depend on it.',
    },
    medicalBenefitAnnualCap: {
      section: 'benefits',
      label: 'The yearly ceiling',
      question: 'What is the most the medical benefit pays one member in a year?',
    },
    medicalBenefitClaimsPerYear: {
      section: 'benefits',
      label: 'Medical claims a year',
      question: 'How many medical claims may a member make in a year?',
    },
    medicalBenefitYearBasis: {
      section: 'benefits',
      label: 'Which year the ceiling is measured over',
      question:
        'Is the medical benefit year the calendar year, or the year from the member’s own joining date?',
      consequence:
        'A member admitted in December and again in January has either one year’s allowance or two, depending on this answer.',
    },
    benefitQualificationBasis: {
      section: 'benefits',
      label: 'How a member qualifies for benefits',
      question:
        'Does a member qualify for benefits after a waiting period, or once they have the qualifying months of savings?',
    },
    benefitWaitingPeriodDays: {
      section: 'benefits',
      label: 'Waiting period',
      question: 'How many days after joining may a member first claim a benefit?',
    },
    familyCondolenceBenefit: {
      section: 'benefits',
      label: 'Family condolence payment',
      question: 'What does the business pay a member on the death of a family member?',
    },
    memberBereavementBenefit: {
      section: 'benefits',
      label: 'Member bereavement payment',
      question: 'What does the business pay on the death of a member?',
      consequence: 'Paid to the next of kin the member registered.',
    },
    deathConfirmationsRequired: {
      section: 'benefits',
      label: 'Confirmations of a death',
      question: 'How many people must confirm a death before a payment is made?',
    },

    // --- Profit sharing ----------------------------------------------------
    profitSharingOffered: {
      section: 'profit_sharing',
      label: 'Sharing profit with members',
      question: 'Does the business pay members a share of the year’s surplus?',
      consequence:
        'This cannot be turned on until the basis below is recorded. There is no default: how a surplus is divided is the company’s decision and this system will not make it.',
    },
    profitDistributionBasis: {
      section: 'profit_sharing',
      label: 'How the share is worked out',
      question: 'How is the year’s distributable surplus divided between members?',
      consequence:
        'In proportion to savings held rewards the largest balances; weighting by months held rewards those who saved for longest; equal shares treat every member alike.',
    },
  } as const;

/** Every settings key, for the tests that hold this list to the database's. */
export const MEMBERSHIP_SETTING_KEYS = Object.keys(
  MEMBERSHIP_SETTINGS,
) as readonly string[];

/**
 * The five decisions the brief's §5 names, by their settings keys.
 *
 * Kept as its own list because the brief asks about these five specifically,
 * and a reader checking that each has a business-language home should not
 * have to infer it from a comment.
 */
export const REQUIRED_MEMBERSHIP_DECISIONS = [
  'qualifyingMonthsConsecutive',
  'savingsWithdrawalWithActiveLoan',
  'interestBasis',
  'interestMethod',
  'savingsToLoanMultiplier',
] as const;

/** The label for a settings key, or the key itself if it is unknown. */
export function settingLabel(key: string): string {
  return MEMBERSHIP_SETTINGS[key]?.label ?? key;
}

/** The question a settings key asks, or null when the key is unknown. */
export function settingQuestion(key: string): string | null {
  return MEMBERSHIP_SETTINGS[key]?.question ?? null;
}

/** The section a settings key belongs to, so a screen can link to it. */
export function settingSection(key: string): MembershipSettingsSection | null {
  return MEMBERSHIP_SETTINGS[key]?.section ?? null;
}

/**
 * The settings that are missing, as one sentence naming each of them.
 *
 * §5: *"Where the Owner has not configured a required decision, explain
 * exactly which setting is missing."* Exactly which, by the label on its own
 * control, and never by the column behind it.
 */
export function describeMissingSettings(keys: readonly string[]): string | null {
  if (keys.length === 0) {
    return null;
  }

  const labels = keys.map((key) => settingLabel(key));

  if (labels.length === 1) {
    return `One setting has not been chosen: ${labels[0]}.`;
  }

  const last = labels[labels.length - 1];
  const rest = labels.slice(0, -1).join(', ');

  return `${String(labels.length)} settings have not been chosen: ${rest} and ${String(last)}.`;
}

// ---------------------------------------------------------------------------
// The monthly repayment convention — §6
// ---------------------------------------------------------------------------

/**
 * What a monthly collection does in a month that has no such day.
 *
 * Both are implemented in `public.monthly_collection_date()`; neither is a
 * default; and the database refuses to schedule a monthly loan until one is
 * chosen, rather than guessing a due date. Mirrors
 * `repayment_frequencies_month_anchor_valid`.
 */
export const MONTH_ANCHORS = [
  'clamp_to_month_end',
  'roll_forward_to_next_month',
] as const;

export type MonthAnchor = (typeof MONTH_ANCHORS)[number];

export function isMonthAnchor(value: unknown): value is MonthAnchor {
  return (
    typeof value === 'string' && (MONTH_ANCHORS as readonly string[]).includes(value)
  );
}

export const MONTH_ANCHOR_LABELS: Readonly<Record<MonthAnchor, string>> = {
  clamp_to_month_end: 'Collect on the last day of that month',
  roll_forward_to_next_month: 'Collect on the first day of the next month',
} as const;

/**
 * What each convention means, with the example that actually distinguishes
 * them.
 *
 * A loan whose collection day is the 31st is the case where the two answers
 * differ, so that is the example given. Both sentences are statements of
 * arithmetic the database performs, not advice about which to choose.
 */
export const MONTH_ANCHOR_CONSEQUENCES: Readonly<Record<MonthAnchor, string>> = {
  clamp_to_month_end:
    'A repayment due on the 31st is collected on 28 February — 29 February in a leap year — and on the 30th in April, June, September and November. A collection never moves into a later month, so the member always pays within the month it was due.',
  roll_forward_to_next_month:
    'A repayment due on the 31st is collected on 1 March instead of 28 February, and on the 1st of the following month in April, June, September and November. A collection is never taken earlier than the agreed day of the month, so the member always has the full month before paying.',
} as const;

/**
 * Worked examples, so the Owner sees the two conventions side by side before
 * choosing rather than after a borrower queries a date.
 *
 * Each row is a real result of `monthly_collection_date()`, and
 * `tests/unit/membership-settings.test.ts` recomputes every one of them
 * against the same rule the database uses — including February, a leap year
 * and a run of short months — so this table cannot drift into being a
 * plausible-looking fiction.
 */
export const MONTH_ANCHOR_EXAMPLES: readonly {
  readonly situation: string;
  readonly anchorDate: string;
  readonly months: number;
  readonly clampToMonthEnd: string;
  readonly rollForwardToNextMonth: string;
}[] = [
  {
    situation: 'Agreed on 31 January, first collection a month later',
    anchorDate: '2027-01-31',
    months: 1,
    clampToMonthEnd: '2027-02-28',
    rollForwardToNextMonth: '2027-03-01',
  },
  {
    situation: 'Agreed on 31 January in a leap year, first collection a month later',
    anchorDate: '2028-01-31',
    months: 1,
    clampToMonthEnd: '2028-02-29',
    rollForwardToNextMonth: '2028-03-01',
  },
  {
    situation: 'Agreed on 31 January, second collection',
    anchorDate: '2027-01-31',
    months: 2,
    clampToMonthEnd: '2027-03-31',
    rollForwardToNextMonth: '2027-03-31',
  },
  {
    situation: 'Agreed on 31 March, collection in a 30-day month',
    anchorDate: '2027-03-31',
    months: 1,
    clampToMonthEnd: '2027-04-30',
    rollForwardToNextMonth: '2027-05-01',
  },
  {
    situation: 'Agreed on 30 January, first collection a month later',
    anchorDate: '2027-01-30',
    months: 1,
    clampToMonthEnd: '2027-02-28',
    rollForwardToNextMonth: '2027-03-01',
  },
  {
    situation: 'Agreed on the 15th — every month has a 15th',
    anchorDate: '2027-01-15',
    months: 1,
    clampToMonthEnd: '2027-02-15',
    rollForwardToNextMonth: '2027-02-15',
  },
] as const;

// ---------------------------------------------------------------------------
// Interest, savings-multiple and withdrawal vocabularies, as questions
// ---------------------------------------------------------------------------

/**
 * How a basis-point multiplier reads to a person.
 *
 * `savings_to_loan_multiplier_bps` is stored in basis points because every
 * rate in this schema is, and 20000 is not a sentence. This is the one place
 * that turns it into "two times their savings", so that the settings screen,
 * the eligibility explanation and the member's portal all say the same thing.
 */
export function describeSavingsMultiple(bps: number | null): string | null {
  if (bps === null) {
    return null;
  }

  const times = bps / 10000;

  // A whole multiple is the ordinary case and reads best plainly. A fraction
  // is shown to two places, because 1.25 times is a figure a business may
  // genuinely choose and "1 times" would be a lie about it.
  const formatted = Number.isInteger(times)
    ? String(times)
    : times.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');

  return `${formatted} ${times === 1 ? 'time' : 'times'} their savings`;
}

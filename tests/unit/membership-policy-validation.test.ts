import { describe, expect, it } from 'vitest';

import {
  policyApprovalSchema,
  policyDraftCreateSchema,
  policyDraftUpdateSchema,
} from '../../lib/validation/membership-policy';

/**
 * What a membership policy form is allowed to say.
 *
 * ## The distinction every test here is about
 *
 * Fifteen of these columns are nullable, and `NULL` on them means *nobody has
 * decided*. The database's readiness columns are generated from exactly that,
 * and approving a version freezes whatever they hold — so a schema that
 * collapsed "decided it is false" into "has not decided" would quietly close a
 * programme the client had finished configuring, with no way back but a new
 * version.
 *
 * So: `false`, `0` and `no_separate_cap` are answers and must survive. Only an
 * empty field becomes `null`.
 */

/** The eleven NOT NULL figures, as a form would submit them. */
const FIGURES = {
  registrationFee: '5000',
  monthlySavingsMinimum: '50000',
  savingsQualifyingMonths: '6',
  memberLoanInterestRateBps: '500',
  memberLoanMaxTermMonths: '5',
  memberLoanWeeklyCadenceMaxMonths: '3',
  nonMemberLoanMaxTermMonths: '3',
  medicalBenefitRateBps: '500',
  medicalBenefitMinAdmissionDays: '2',
  familyCondolenceBenefit: '100000',
  memberBereavementBenefit: '200000',
} as const;

const NEW_DRAFT = { version: '3.0', title: 'Programme terms', ...FIGURES } as const;

describe('a new policy version', () => {
  it('accepts the required figures with every decision left open', () => {
    const result = policyDraftCreateSchema.safeParse(NEW_DRAFT);

    expect(result.success).toBe(true);
    if (!result.success) return;

    // Each unanswered question is null, not a default somebody did not choose.
    expect(result.data.interestBasis).toBeNull();
    expect(result.data.interestMethod).toBeNull();
    expect(result.data.savingsToLoanMultiplierBps).toBeNull();
    expect(result.data.qualifyingMonthsConsecutive).toBeNull();
    expect(result.data.savingsWithdrawalWithActiveLoan).toBeNull();
    expect(result.data.profitDistributionBasis).toBeNull();
    expect(result.data.medicalBenefitCapMode).toBeNull();
    expect(result.data.medicalBenefitAnnualCap).toBeNull();
    expect(result.data.medicalBenefitClaimsPerYear).toBeNull();
    expect(result.data.medicalBenefitYearBasis).toBeNull();
    expect(result.data.benefitQualificationBasis).toBeNull();
    expect(result.data.benefitWaitingPeriodDays).toBeNull();
    expect(result.data.deathConfirmationsRequired).toBeNull();
    expect(result.data.meetingAbsenceFine).toBeNull();
  });

  it('reads the figures as whole numbers', () => {
    const result = policyDraftCreateSchema.safeParse(NEW_DRAFT);

    expect(result.success).toBe(true);
    if (!result.success) return;

    expect(result.data.registrationFee).toBe(5000);
    expect(result.data.savingsQualifyingMonths).toBe(6);
  });

  it('accepts thousands separators, because people type them', () => {
    const result = policyDraftCreateSchema.safeParse({
      ...NEW_DRAFT,
      registrationFee: '1,500,000',
    });

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.registrationFee).toBe(1_500_000);
  });

  it('refuses a fractional amount rather than rounding it', () => {
    const result = policyDraftCreateSchema.safeParse({
      ...NEW_DRAFT,
      registrationFee: '5000.50',
    });

    expect(result.success).toBe(false);
  });

  it('refuses a version number that is not two numbers and a dot', () => {
    for (const version of ['3', 'v3.0', '3.0.1', 'three.nil']) {
      expect(policyDraftCreateSchema.safeParse({ ...NEW_DRAFT, version }).success).toBe(
        false,
      );
    }
  });

  it('refuses a figure outside the column’s own range', () => {
    // monthly_savings_minimum is `> 0` in the table, not `>= 0`.
    expect(
      policyDraftCreateSchema.safeParse({ ...NEW_DRAFT, monthlySavingsMinimum: '0' })
        .success,
    ).toBe(false);

    // savings_qualifying_months is 1..60.
    expect(
      policyDraftCreateSchema.safeParse({ ...NEW_DRAFT, savingsQualifyingMonths: '61' })
        .success,
    ).toBe(false);
  });
});

describe('a decision of “no” is a decision', () => {
  it('keeps false rather than turning it into null', () => {
    const result = policyDraftCreateSchema.safeParse({
      ...NEW_DRAFT,
      qualifyingMonthsConsecutive: 'no',
    });

    expect(result.success).toBe(true);
    // The whole point: `false` must not become `null`. A client who decided
    // the months need not be consecutive has answered the question.
    if (result.success) expect(result.data.qualifyingMonthsConsecutive).toBe(false);
  });

  it('keeps zero rather than treating it as unanswered', () => {
    const result = policyDraftCreateSchema.safeParse({
      ...NEW_DRAFT,
      deathConfirmationsRequired: '0',
      medicalBenefitClaimsPerYear: '0',
      meetingAbsenceFine: '0',
    });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.deathConfirmationsRequired).toBe(0);
    expect(result.data.medicalBenefitClaimsPerYear).toBe(0);
    expect(result.data.meetingAbsenceFine).toBe(0);
  });

  it('treats “no separate yearly ceiling” as an answer with no amount', () => {
    const result = policyDraftCreateSchema.safeParse({
      ...NEW_DRAFT,
      medicalBenefitCapMode: 'no_separate_cap',
    });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.medicalBenefitCapMode).toBe('no_separate_cap');
    expect(result.data.medicalBenefitAnnualCap).toBeNull();
  });
});

describe('the cross-field rules the table also enforces', () => {
  it('requires a ceiling when the mode says there is one', () => {
    const result = policyDraftCreateSchema.safeParse({
      ...NEW_DRAFT,
      medicalBenefitCapMode: 'amount',
    });

    expect(result.success).toBe(false);
    if (result.success) return;
    expect(
      result.error.issues.some((issue) => issue.path.includes('medicalBenefitAnnualCap')),
    ).toBe(true);
  });

  it('refuses a ceiling when the mode says there is none', () => {
    const result = policyDraftCreateSchema.safeParse({
      ...NEW_DRAFT,
      medicalBenefitCapMode: 'no_separate_cap',
      medicalBenefitAnnualCap: '400000',
    });

    expect(result.success).toBe(false);
  });

  it('accepts a ceiling with the matching mode', () => {
    const result = policyDraftCreateSchema.safeParse({
      ...NEW_DRAFT,
      medicalBenefitCapMode: 'amount',
      medicalBenefitAnnualCap: '400000',
    });

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.medicalBenefitAnnualCap).toBe(400_000);
  });

  it('requires a waiting period when qualification is measured in days', () => {
    const result = policyDraftCreateSchema.safeParse({
      ...NEW_DRAFT,
      benefitQualificationBasis: 'waiting_period_days',
    });

    expect(result.success).toBe(false);
    if (result.success) return;
    expect(
      result.error.issues.some((issue) =>
        issue.path.includes('benefitWaitingPeriodDays'),
      ),
    ).toBe(true);
  });

  it('needs no waiting period when qualification is measured in savings months', () => {
    const result = policyDraftCreateSchema.safeParse({
      ...NEW_DRAFT,
      benefitQualificationBasis: 'savings_qualifying_months',
    });

    expect(result.success).toBe(true);
  });

  it('refuses weekly repayment running past the longest member loan term', () => {
    const result = policyDraftCreateSchema.safeParse({
      ...NEW_DRAFT,
      memberLoanMaxTermMonths: '3',
      memberLoanWeeklyCadenceMaxMonths: '4',
    });

    expect(result.success).toBe(false);
    if (result.success) return;
    expect(
      result.error.issues.some((issue) =>
        issue.path.includes('memberLoanWeeklyCadenceMaxMonths'),
      ),
    ).toBe(true);
  });
});

describe('editing a draft', () => {
  it('needs the version it is editing, and does not take a new version number', () => {
    const withoutId = policyDraftUpdateSchema.safeParse({
      title: 'Programme terms',
      ...FIGURES,
    });
    expect(withoutId.success).toBe(false);

    const withId = policyDraftUpdateSchema.safeParse({
      policyId: '11111111-2222-4333-8444-555555555555',
      title: 'Programme terms',
      ...FIGURES,
    });
    expect(withId.success).toBe(true);
    // A version number identifies the terms somebody was enrolled under, so
    // it is not among the fields an edit can change.
    if (withId.success) expect('version' in withId.data).toBe(false);
  });
});

describe('approval', () => {
  const policyId = '11111111-2222-4333-8444-555555555555';

  it('requires the authorising reference', () => {
    expect(policyApprovalSchema.safeParse({ policyId, reference: '' }).success).toBe(
      false,
    );
    expect(policyApprovalSchema.safeParse({ policyId, reference: 'ok' }).success).toBe(
      false,
    );
    expect(
      policyApprovalSchema.safeParse({ policyId, reference: 'BOARD-MIN-2026-10' })
        .success,
    ).toBe(true);
  });

  it('defaults the acknowledgement to false, so silence never approves an incomplete version', () => {
    const result = policyApprovalSchema.safeParse({
      policyId,
      reference: 'BOARD-MIN-2026-10',
    });

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.acknowledgedIncomplete).toBe(false);
  });

  it('reads an explicit acknowledgement', () => {
    const result = policyApprovalSchema.safeParse({
      policyId,
      reference: 'BOARD-MIN-2026-10',
      acknowledgedIncomplete: 'yes',
    });

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.acknowledgedIncomplete).toBe(true);
  });
});

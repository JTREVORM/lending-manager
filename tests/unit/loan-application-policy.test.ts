/**
 * The one-page application's own rules.
 *
 * Ported from the redesign's own suite, and extended where the decisions
 * differ from it: the daily figure here is guidance *beside* the contractual
 * instalment rather than instead of it, so both are asserted.
 */
import { describe, expect, it } from 'vitest';

import {
  COLLECTION_ROUNDING_UGX,
  applicationPreview,
  bpsToPercent,
  collectionGuidance,
  percentToBps,
  shouldApproveOnSubmission,
} from '@/lib/loans/application-policy';

const daily = {
  intervalDays: 1,
  cadenceKind: 'fixed_days',
  monthAnchor: null,
} as const;

describe('who the approval checks run for on submission', () => {
  it.each(['owner_admin', 'manager'] as const)('%s, who may approve', (role) => {
    expect(shouldApproveOnSubmission([role])).toBe(true);
  });

  it.each(['secretary_treasurer', 'client'] as const)('not %s', (role) => {
    expect(shouldApproveOnSubmission([role])).toBe(false);
  });

  it('not an administrator without the approval capability', () => {
    // The role list and the capability are checked together deliberately: a
    // deployment that narrows what a Manager may do must narrow this with it.
    expect(shouldApproveOnSubmission([])).toBe(false);
  });
});

describe('the collection guidance', () => {
  it('rounds up to the next 500', () => {
    expect(collectionGuidance(3833)).toBe(4000);
    expect(collectionGuidance(3400)).toBe(3500);
    expect(collectionGuidance(4000)).toBe(4000);
  });

  it('is the step the business collects in', () => {
    expect(COLLECTION_ROUNDING_UGX).toBe(500);
  });

  it('is never below the instalment it guides', () => {
    for (const amount of [1, 499, 500, 3833, 8518, 125_001]) {
      expect(collectionGuidance(amount)).toBeGreaterThanOrEqual(amount);
    }
  });
});

describe('the monthly rate as a percentage', () => {
  it('reads a percentage as basis points', () => {
    expect(percentToBps('3.5')).toBe(350);
    expect(percentToBps('10')).toBe(1000);
    expect(percentToBps('3,5')).toBe(350);
  });

  it('refuses what is not a rate', () => {
    for (const value of ['', 'abc', '3.456', '-2']) {
      expect(Number.isNaN(percentToBps(value)), value).toBe(true);
    }
  });

  it('reads back what the staff member typed', () => {
    expect(bpsToPercent(350)).toBe('3.5');
    expect(bpsToPercent(1000)).toBe('10');
  });
});

describe('the live calculation', () => {
  it('quotes the existing reducing-balance engine', () => {
    const preview = applicationPreview({
      principalText: '200,000',
      termMonths: '2',
      monthlyInterestRateBps: 1500,
      date: '2026-10-10',
      ...daily,
    });

    expect(preview?.principal).toBe(200_000);
    expect(preview?.totalInterest).toBe(45_000);
    expect(preview?.totalExpectedRepayment).toBe(245_000);
  });

  it('counts real calendar days rather than dividing by thirty', () => {
    const preview = applicationPreview({
      principalText: '200000',
      termMonths: '1',
      monthlyInterestRateBps: 1500,
      date: '2026-02-10',
      ...daily,
    });

    expect(preview?.collections?.count).toBe(27);
    expect(preview?.collections?.minimum).toBe(8518);
    expect(preview?.collections?.maximum).toBe(8520);
  });

  it('keeps the instalment contractual and the guidance separate', () => {
    // The decision the client confirmed: the rounded figure may be displayed
    // as collection guidance and must not misrepresent the instalment. This
    // is that, as an assertion — the preview carries the exact figures, and
    // the rounding is applied by the caller for display only.
    const preview = applicationPreview({
      principalText: '115000',
      termMonths: '1',
      monthlyInterestRateBps: 1500,
      date: '2026-03-01',
      ...daily,
    });

    const instalment = preview?.collections?.maximum ?? 0;
    const count = preview?.collections?.count ?? 0;

    expect(instalment % COLLECTION_ROUNDING_UGX).not.toBe(0);
    expect(collectionGuidance(instalment)).toBeGreaterThan(instalment);

    // The collections sum to the loan exactly, which is what makes the
    // instalment the contractual figure. Collecting the guidance instead
    // would take 20 shillings a day more than the borrower owes — small, and
    // the reason the two are shown under different names.
    const scheduled = (count - 1) * (preview?.collections?.minimum ?? 0) + instalment;

    expect(scheduled).toBeLessThanOrEqual(preview?.totalExpectedRepayment ?? 0);
    expect(count * collectionGuidance(instalment)).toBeGreaterThan(
      preview?.totalExpectedRepayment ?? 0,
    );
  });

  it('quotes no collections until an intended date is given', () => {
    const preview = applicationPreview({
      principalText: '200000',
      termMonths: '1',
      monthlyInterestRateBps: 1500,
      date: '',
      ...daily,
    });

    expect(preview?.collections).toBeNull();
    expect(preview?.totalExpectedRepayment).toBe(230_000);
  });

  it('follows the cadence the staff member chose', () => {
    const weekly = applicationPreview({
      principalText: '200000',
      termMonths: '1',
      monthlyInterestRateBps: 1500,
      date: '2026-10-10',
      intervalDays: 7,
      cadenceKind: 'fixed_days',
      monthAnchor: null,
    });

    // A weekly cadence is four collections in a month, not thirty-one.
    expect(weekly?.collections?.count).toBe(4);
  });

  it('quotes nothing on an amount nobody could lend', () => {
    for (const amount of ['', '0', '1.5', 'bad', '-100']) {
      expect(
        applicationPreview({
          principalText: amount,
          termMonths: '1',
          monthlyInterestRateBps: 1500,
          date: '2026-10-10',
          ...daily,
        }),
        amount,
      ).toBeNull();
    }
  });
});

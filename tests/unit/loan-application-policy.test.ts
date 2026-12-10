/**
 * The one-page application's own rules.
 *
 * Ported from the redesign's own suite, and extended where the decisions
 * differ from it: the rounded daily figure *is* the repayment now rather than
 * guidance beside a contractual instalment, so the preview quotes one figure
 * and it is asserted against the engine that writes the schedule.
 */
import { describe, expect, it } from 'vitest';

import {
  COLLECTION_ROUNDING_UGX,
  applicationPreview,
  bpsToPercent,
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

describe('the collection step', () => {
  it('is the note the business collects in', () => {
    expect(COLLECTION_ROUNDING_UGX).toBe(500);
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

    // 10 Feb to 10 March is 28 days, so the cadence offers 27 collections
    // rather than the 30 that "daily means 30 a month" would predict.
    // 230,000 over 27 is 8,518.52, which rounds up to 9,000 — and 9,000
    // gathers the whole 230,000 in 26 collections, the last carrying 5,000.
    expect(preview?.collections?.count).toBe(26);
    expect(preview?.collections?.amount).toBe(9_000);
  });

  it('quotes one rounded repayment that still comes to the total exactly', () => {
    /*
      The decision the client confirmed: one standard daily repayment, rounded
      up to the next 500, and no second figure beside it. What makes that safe
      is the final collection — the plan stops when the agreed total is
      gathered, so the rounded figure is collected a few times fewer rather
      than a few hundred shillings too often.
    */
    const preview = applicationPreview({
      principalText: '115000',
      termMonths: '1',
      monthlyInterestRateBps: 1500,
      date: '2026-03-01',
      ...daily,
    });

    const repayment = preview?.collections?.amount ?? 0;
    const final = preview?.collections?.finalAmount ?? 0;
    const count = preview?.collections?.count ?? 0;
    const total = preview?.totalExpectedRepayment ?? 0;

    expect(repayment % COLLECTION_ROUNDING_UGX).toBe(0);
    expect(final).toBeLessThanOrEqual(repayment);
    expect(final).toBeGreaterThan(0);

    // To the shilling, which is the whole point: the borrower pays the agreed
    // total and not one shilling more.
    expect((count - 1) * repayment + final).toBe(total);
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

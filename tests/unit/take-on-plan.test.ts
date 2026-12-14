/**
 * The take-on preview's arithmetic.
 *
 * `planTakeOn` mirrors `take_on_existing_agreement`'s schedule generation so
 * that an Owner can see the plan before approving the figures. These hold the
 * mirror to its own rules; `tests/db/loan-correction-workflows.test.ts` holds
 * it to the database, against a real take-on, which is the check that matters.
 */
import { describe, expect, it } from 'vitest';

import { toBusinessDate } from '@/lib/domain/datetime';
import { carriedPosition, planTakeOn } from '@/lib/domain/take-on';

const DAY = toBusinessDate('2026-12-01');

describe('planTakeOn', () => {
  it('sizes the plan from the agreed daily figure, rounding up', () => {
    // 351,000 at 10,000 a day is 35 whole days and 1,000 left over.
    const plan = planTakeOn({
      agreementDate: DAY,
      principal: 305_200,
      agreedInterest: 45_800,
      totalRepayment: 351_000,
      dailyRepayment: 10_000,
    });

    expect(plan.collectionCount).toBe(36);
    expect(plan.finalCollection).toBe(1_000);
    expect(plan.collections.at(-1)?.expectedAmount).toBe(1_000);
    expect(plan.collections[0]?.expectedAmount).toBe(10_000);
  });

  it('reconciles to the agreed figures to the shilling', () => {
    const plan = planTakeOn({
      agreementDate: DAY,
      principal: 305_200,
      agreedInterest: 45_800,
      totalRepayment: 351_000,
      dailyRepayment: 10_000,
    });

    expect(plan.scheduledPrincipal).toBe(305_200);
    expect(plan.scheduledInterest).toBe(45_800);
    expect(plan.scheduledTotal).toBe(351_000);
    expect(plan.reconciles).toBe(true);
  });

  it('starts the day after the agreement and runs every calendar day', () => {
    const plan = planTakeOn({
      agreementDate: DAY,
      principal: 150_000,
      agreedInterest: 22_500,
      totalRepayment: 172_500,
      dailyRepayment: 6_000,
    });

    // 172,500 at 6,000 a day is 28 whole days and 4,500 left over.
    expect(plan.collectionCount).toBe(29);
    expect(plan.firstDueDate).toBe('2026-12-02');
    // 2 December plus twenty-eight more days, Sundays and Christmas included.
    expect(plan.finalDueDate).toBe('2026-12-30');
    expect(plan.finalCollection).toBe(4_500);
  });

  it('never produces a negative component', () => {
    // A low daily figure against a high interest share is where a per-row
    // rounding scheme would go negative.
    const plan = planTakeOn({
      agreementDate: DAY,
      principal: 10_000,
      agreedInterest: 90_000,
      totalRepayment: 100_000,
      dailyRepayment: 1,
    });

    expect(plan.reconciles).toBe(true);
    expect(plan.collections.every((row) => row.scheduledPrincipal >= 0)).toBe(true);
    expect(plan.collections.every((row) => row.scheduledInterest >= 0)).toBe(true);
  });

  it('draws nothing for figures the database would refuse', () => {
    const wrongTotal = planTakeOn({
      agreementDate: DAY,
      principal: 100_000,
      agreedInterest: 10_000,
      totalRepayment: 120_000,
      dailyRepayment: 5_000,
    });
    expect(wrongTotal.reconciles).toBe(false);
    expect(wrongTotal.collections).toHaveLength(0);

    const noDaily = planTakeOn({
      agreementDate: DAY,
      principal: 100_000,
      agreedInterest: 10_000,
      totalRepayment: 110_000,
      dailyRepayment: 0,
    });
    expect(noDaily.collections).toHaveLength(0);

    const dailyOverTotal = planTakeOn({
      agreementDate: DAY,
      principal: 100_000,
      agreedInterest: 10_000,
      totalRepayment: 110_000,
      dailyRepayment: 200_000,
    });
    expect(dailyOverTotal.collections).toHaveLength(0);
  });

  it('handles a single collection that settles the whole loan', () => {
    const plan = planTakeOn({
      agreementDate: DAY,
      principal: 90_000,
      agreedInterest: 10_000,
      totalRepayment: 100_000,
      dailyRepayment: 100_000,
    });

    expect(plan.collectionCount).toBe(1);
    expect(plan.finalCollection).toBe(100_000);
    expect(plan.scheduledInterest).toBe(10_000);
    expect(plan.reconciles).toBe(true);
  });

  it('carries no interest where none was agreed', () => {
    const plan = planTakeOn({
      agreementDate: DAY,
      principal: 50_000,
      agreedInterest: 0,
      totalRepayment: 50_000,
      dailyRepayment: 10_000,
    });

    expect(plan.scheduledInterest).toBe(0);
    expect(plan.collections.every((row) => row.scheduledInterest === 0)).toBe(true);
    expect(plan.reconciles).toBe(true);
  });
});

describe('carriedPosition', () => {
  it('adds the collections and leaves the rest outstanding', () => {
    const position = carriedPosition({ totalRepayment: 351_000 }, [
      { date: toBusinessDate('2026-12-02'), amount: 30_000 },
      { date: toBusinessDate('2026-12-05'), amount: 30_000 },
    ]);

    expect(position.collected).toBe(60_000);
    expect(position.outstanding).toBe(291_000);
    expect(position.collectionCount).toBe(2);
    expect(position.overCollected).toBe(false);
  });

  it('reports more collected than was ever owed, which the database refuses', () => {
    const position = carriedPosition({ totalRepayment: 100_000 }, [
      { date: toBusinessDate('2026-12-02'), amount: 120_000 },
    ]);

    expect(position.overCollected).toBe(true);
    // Never negative: the figure shown is zero, and the refusal says the rest.
    expect(position.outstanding).toBe(0);
  });

  it('is zero against an empty list', () => {
    const position = carriedPosition({ totalRepayment: 100_000 }, []);
    expect(position.collected).toBe(0);
    expect(position.outstanding).toBe(100_000);
  });
});

/**
 * The collection plan of an agreement taken on from paper.
 *
 * ## Why this file exists, and what it is not allowed to become
 *
 * `take_on_existing_agreement` writes the schedule. It is the only thing that
 * does, it asserts its own arithmetic before it commits — negative components
 * refused, the three columns reconciled to the agreed figures to the shilling
 * — and nothing here can change what it writes.
 *
 * This is the preview. An Owner about to register an existing running loan,
 * or to withdraw a misstated one in favour of a corrected agreement, is being
 * asked to approve figures; showing them the agreement and not the plan it
 * produces would be asking them to approve something they cannot see. So the
 * plan is computed here, in the same arithmetic, and shown before the act.
 *
 * It is therefore a **mirror, not a second opinion**. Every line below exists
 * because the function has the same line. Where the two could ever disagree
 * the function wins, and `tests/db` holds them to each other against a real
 * take-on rather than taking this file's word for it.
 *
 * ## The arithmetic, as the database states it
 *
 *   * The number of collections is the agreed total divided by the agreed
 *     daily figure, rounded up: `(total + daily - 1) / daily` in integer
 *     arithmetic.
 *   * Every collection but the last is the agreed daily figure. The last one
 *     carries whatever is left, which is `total - (count - 1) * daily` and is
 *     never larger than the daily figure.
 *   * The interest in each collection is a difference of cumulative,
 *     half-up-rounded shares: `(interest * cumulative + total / 2) / total`,
 *     all in integer arithmetic. Taking it as a difference of running totals
 *     — rather than rounding each collection separately — is what makes the
 *     columns sum to the agreed principal and the agreed interest exactly,
 *     with no rounding crumb left over on the last line.
 *   * The first collection falls the day after the agreement, and they run one
 *     calendar day apart from there. Every day, Sundays and public holidays
 *     included: this business has no working-day calendar, and inventing one
 *     here would put a date on a borrower's schedule that the database would
 *     then contradict.
 */

import { addBusinessDays, type BusinessDate } from '@/lib/domain/datetime';
import { toUgx, type UgxAmount } from '@/lib/domain/money';

/**
 * PostgreSQL integer division, which truncates toward zero.
 *
 * Every operand below is non-negative, so this is a floor — but it is written
 * as a truncation because that is what the database does, and a reader
 * checking this file against the function should not have to hold "and the
 * signs happen to work out" in their head.
 */
function intDiv(numerator: number, denominator: number): number {
  return Math.trunc(numerator / denominator);
}

export interface TakeOnAgreement {
  /** The date on the paper agreement. */
  readonly agreementDate: BusinessDate;
  readonly principal: number;
  readonly agreedInterest: number;
  readonly totalRepayment: number;
  readonly dailyRepayment: number;
}

export interface PlannedCollection {
  readonly installmentNumber: number;
  readonly dueDate: BusinessDate;
  readonly expectedAmount: UgxAmount;
  readonly scheduledPrincipal: UgxAmount;
  readonly scheduledInterest: UgxAmount;
}

export interface TakeOnPlan {
  readonly collections: readonly PlannedCollection[];
  readonly collectionCount: number;
  readonly firstDueDate: BusinessDate | null;
  readonly finalDueDate: BusinessDate | null;
  /** The last collection, which carries the remainder. */
  readonly finalCollection: UgxAmount;
  readonly scheduledPrincipal: UgxAmount;
  readonly scheduledInterest: UgxAmount;
  readonly scheduledTotal: UgxAmount;
  /**
   * Whether the plan reconciles with the agreement.
   *
   * The database asserts this and refuses the take-on if it fails. It is
   * surfaced rather than assumed so that a preview which somehow did not add
   * up says so, instead of showing a confident schedule the act would then
   * reject.
   */
  readonly reconciles: boolean;
}

/**
 * The agreement a take-on would write, before it writes it.
 *
 * Returns an empty plan for figures the database would refuse outright — a
 * non-positive daily collection, a total that does not equal principal plus
 * interest. Refusing to draw a schedule for figures that cannot produce one
 * is the honest preview; the refusal itself comes from the function, phrased
 * in its own words.
 */
export function planTakeOn(agreement: TakeOnAgreement): TakeOnPlan {
  const { principal, agreedInterest, totalRepayment, dailyRepayment } = agreement;

  const usable =
    Number.isSafeInteger(principal) &&
    Number.isSafeInteger(agreedInterest) &&
    Number.isSafeInteger(totalRepayment) &&
    Number.isSafeInteger(dailyRepayment) &&
    principal > 0 &&
    agreedInterest >= 0 &&
    totalRepayment === principal + agreedInterest &&
    dailyRepayment > 0 &&
    dailyRepayment <= totalRepayment;

  if (!usable) {
    return {
      collections: [],
      collectionCount: 0,
      firstDueDate: null,
      finalDueDate: null,
      finalCollection: toUgx(0),
      scheduledPrincipal: toUgx(0),
      scheduledInterest: toUgx(0),
      scheduledTotal: toUgx(0),
      reconciles: false,
    };
  }

  const count = intDiv(totalRepayment + dailyRepayment - 1, dailyRepayment);

  const collections: PlannedCollection[] = [];
  let previousCumulativeInterest = 0;

  for (let i = 1; i <= count; i += 1) {
    const amount =
      i < count ? dailyRepayment : totalRepayment - (count - 1) * dailyRepayment;
    const cumulative = i < count ? i * dailyRepayment : totalRepayment;

    const cumulativeInterest = intDiv(
      agreedInterest * cumulative + intDiv(totalRepayment, 2),
      totalRepayment,
    );
    const scheduledInterest = cumulativeInterest - previousCumulativeInterest;
    previousCumulativeInterest = cumulativeInterest;

    collections.push({
      installmentNumber: i,
      dueDate: addBusinessDays(agreement.agreementDate, i),
      expectedAmount: toUgx(amount),
      scheduledPrincipal: toUgx(amount - scheduledInterest),
      scheduledInterest: toUgx(scheduledInterest),
    });
  }

  const sum = (pick: (row: PlannedCollection) => UgxAmount): number =>
    collections.reduce((running, row) => running + pick(row), 0);

  const scheduledPrincipal = sum((row) => row.scheduledPrincipal);
  const scheduledInterest = sum((row) => row.scheduledInterest);
  const scheduledTotal = sum((row) => row.expectedAmount);

  const last = collections.at(-1) ?? null;

  return {
    collections,
    collectionCount: count,
    firstDueDate: collections[0]?.dueDate ?? null,
    finalDueDate: last?.dueDate ?? null,
    finalCollection: toUgx(last?.expectedAmount ?? 0),
    scheduledPrincipal: toUgx(scheduledPrincipal),
    scheduledInterest: toUgx(scheduledInterest),
    scheduledTotal: toUgx(scheduledTotal),
    reconciles:
      scheduledPrincipal === principal &&
      scheduledInterest === agreedInterest &&
      scheduledTotal === totalRepayment &&
      collections.every(
        (row) => row.scheduledPrincipal >= 0 && row.scheduledInterest >= 0,
      ),
  };
}

export interface CarriedCollection {
  readonly date: BusinessDate;
  readonly amount: number;
}

/**
 * What the borrower's position becomes once the carried collections are on.
 *
 * Only subtraction: the database allocates each carried collection across the
 * plan and posts it, and the split it arrives at is its own. What an Owner
 * needs before approving is the pair of figures the whole correction is
 * about — how much of the agreement has been collected, and how much is left.
 */
export function carriedPosition(
  agreement: Pick<TakeOnAgreement, 'totalRepayment'>,
  collections: readonly CarriedCollection[],
): {
  readonly collected: UgxAmount;
  readonly outstanding: UgxAmount;
  readonly collectionCount: number;
  /** More collected than was ever owed, which the database refuses. */
  readonly overCollected: boolean;
} {
  const collected = collections.reduce((running, row) => running + row.amount, 0);

  return {
    collected: toUgx(collected),
    outstanding: toUgx(Math.max(0, agreement.totalRepayment - collected)),
    collectionCount: collections.length,
    overCollected: collected > agreement.totalRepayment,
  };
}

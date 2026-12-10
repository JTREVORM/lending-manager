/**
 * The one-page loan application's own rules.
 *
 * Pure functions, no database and no session: everything here is either
 * arithmetic for the live figures on the form or a reading of the actor's
 * roles. Nothing computed here is submitted — the figures are an estimate
 * shown while somebody types, and `approve_loan` recomputes the contractual
 * breakdown from the product at the moment of the decision. See
 * `lib/loans/application-submission.ts` for what is actually written.
 */
import { calculateLoan, type LoanCalculation } from '@/lib/domain/loan';
import { toBusinessDate } from '@/lib/domain/datetime';
import {
  generateRepaymentSchedule,
  isMonthAnchor,
} from '@/lib/domain/repayment-schedule';
import { toUgx } from '@/lib/domain/money';
import { can, type RoleKey } from '@/lib/permissions';

/**
 * Whether submission should go straight on to ask for approval.
 *
 * The client's simplification: an Owner or a Manager taking an application
 * should not have to submit it and then find it again to approve it. This is
 * not a bypass of anything. The submission still runs `approveLoanAction`,
 * which still calls `public.approve_loan`, which still re-checks every
 * product bound, the guarantor requirement, the collateral requirement and
 * the separation-of-duties rules, and still refuses where they are not met —
 * in which case the loan stays awaiting approval and the form says so.
 *
 * No role reaches disbursement from here. Releasing money is a separate
 * decision on a separate screen, and this module never calls it.
 */
export function shouldApproveOnSubmission(roles: readonly RoleKey[]): boolean {
  return (
    roles.some((role) => role === 'owner_admin' || role === 'manager') &&
    can(roles, 'loans:approve')
  );
}

/**
 * The rounding step the business collects daily payments in.
 *
 * Re-exported from the schedule engine, which is where it now belongs: the
 * rounded figure is the instalment rather than guidance printed beside one, so
 * the step is a rule of the schedule and not of this form.
 */
export { COLLECTION_ROUNDING_UGX } from '@/lib/domain/repayment-schedule';

/**
 * A monthly rate typed as a percentage, in basis points.
 *
 * The staff member types 3.5, the database stores 350. Two decimal places,
 * which is the precision basis points can hold exactly; a comma is accepted
 * because a keyboard set to a European locale produces one.
 */
export function percentToBps(value: string): number {
  const text = value.trim().replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return Number.NaN;
  return Math.round(Number(text) * 100);
}

/** Basis points as a percentage, for a hint that reads back what was typed. */
export function bpsToPercent(bps: number): string {
  return String(Math.round(bps) / 100);
}

export interface ApplicationCollections {
  /**
   * The one standard collection: the total repayable spread over the
   * collection dates and rounded **up** to the next UGX 500.
   *
   * One figure, not a range. Every collection is exactly this except the last,
   * which carries whatever is left of the agreed total — so the borrower is
   * quoted the figure a collector will actually ask for, and the schedule
   * still comes to the agreed total and no more.
   */
  readonly amount: number;
  /** What the final collection carries, which is never more than `amount`. */
  readonly finalAmount: number;
  /** How many collections the loan actually takes. */
  readonly count: number;
}

export interface ApplicationPreview extends LoanCalculation {
  /** Null until an intended date is entered, or where the cadence refuses it. */
  readonly collections: ApplicationCollections | null;
}

export interface PreviewInput {
  readonly principalText: string;
  readonly termMonths: string;
  readonly monthlyInterestRateBps: number;
  /** The intended disbursement date, or '' while it is unanswered. */
  readonly date: string;
  readonly intervalDays: number | null;
  readonly cadenceKind: string;
  readonly monthAnchor: string | null;
}

/**
 * The live figures, or null while the answers are still incomplete.
 *
 * `calculateLoan` and `generateRepaymentSchedule` both throw rather than
 * return a partial result, which is right for a financial engine and means
 * this has to catch: a half-typed amount is not an error, it is somebody
 * still typing.
 */
export function applicationPreview(input: PreviewInput): ApplicationPreview | null {
  const amount = input.principalText.replace(/[\s,]/g, '');

  if (!/^\d+$/.test(amount)) return null;

  const principal = Number(amount);
  const months = Number(input.termMonths);

  if (!Number.isSafeInteger(principal) || principal <= 0) return null;
  if (!Number.isInteger(months) || months < 1) return null;
  if (!Number.isInteger(input.monthlyInterestRateBps)) return null;

  let calculation: LoanCalculation;

  try {
    calculation = calculateLoan({
      principal: toUgx(principal),
      termMonths: months,
      monthlyInterestRateBps: input.monthlyInterestRateBps,
    });
  } catch {
    return null;
  }

  if (input.date === '') return { ...calculation, collections: null };

  try {
    const schedule = generateRepaymentSchedule({
      disbursementDate: toBusinessDate(input.date),
      periods: calculation.periods,
      ...(input.cadenceKind === 'calendar_month'
        ? {
            cadenceKind: 'calendar_month' as const,
            // The anchor the business decided, or none — the engine refuses
            // the schedule rather than guessing, and the catch below leaves
            // the monthly figures standing.
            monthAnchor: isMonthAnchor(input.monthAnchor) ? input.monthAnchor : null,
          }
        : { cadenceKind: 'fixed_days' as const, intervalDays: input.intervalDays ?? 1 }),
    });

    const amounts = schedule.installments.map((row) => row.expectedAmount);
    const standard = schedule.standardInstallment;

    /* c8 ignore next 3 -- unreachable: a fixed-day preview always has one. */
    if (standard === null) return { ...calculation, collections: null };

    return {
      ...calculation,
      collections: {
        amount: standard,
        finalAmount: amounts.at(-1) ?? standard,
        count: amounts.length,
      },
    };
  } catch {
    // A cadence the engine refuses for this date — a calendar anchor the
    // business has not decided yet, for instance. The monthly figures are
    // still true, so they are still shown.
    return { ...calculation, collections: null };
  }
}

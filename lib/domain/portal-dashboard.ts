/**
 * What the customer dashboard states, worked out from authoritative figures.
 *
 * ## Pure, and that is the point
 *
 * No database client, no `server-only`, no React. It takes the positions,
 * contracts and installments the database already decided and arranges them
 * into the sections the dashboard draws — so every rule below is asserted
 * directly by `tests/unit/portal-dashboard.test.ts` rather than through a
 * rendered page. `lib/domain/portal-notices.ts` is the precedent and the same
 * reasoning applies.
 *
 * ## It arranges; it does not derive money
 *
 * Not one amount here is computed from a rate, a term or a contract. Every
 * figure is either copied from a row the database produced or added to its
 * siblings through `sumUgx`, the project's checked-integer helper. There is no
 * `+` or `-` on an amount in this file and there must not be: the moment this
 * module starts deriving a balance, the dashboard and the ledger can disagree,
 * and a borrower holding two different numbers for what they owe will believe
 * the smaller one.
 *
 * The two subtractions a reader might expect are deliberately absent.
 * Outstanding principal and outstanding interest are **read** from
 * `loan_balances`, not obtained by taking what was paid away from what was
 * agreed, because a payment allocated to a penalty is not allocated to
 * principal and the two readings differ by exactly that. And the amount
 * remaining on an installment is `remaining_amount` from
 * `loan_installment_coverage`, not `expected − allocated`.
 *
 * ## The percentages are integers, computed in BigInt
 *
 * A progress ring needs a number between 0 and 100, which is the one quantity
 * on this page that is not money and cannot be read from a row. It is computed
 * by `percentOf` in exact integer arithmetic and truncated downwards, so a
 * loan that is 99.8% repaid reads 99 and only a fully repaid one reads 100.
 * Rounding up would let a dashboard say "100% repaid" over an outstanding
 * balance, which is the single most alarming thing this screen could do.
 *
 * ## Money progress and installment progress are not the same number
 *
 * They are computed separately and reported separately. A borrower who has
 * met nine of twelve collections has paid 75% of their collections and some
 * other fraction of their money, because the collections are not equal — a
 * rounded daily plan has a different final installment, and an early
 * overpayment moves one and not the other. Showing one figure for both would
 * be wrong on most loans and alarming on the rest.
 */

import { sumUgx, UGX_ZERO, type UgxAmount } from '@/lib/domain/money';
import type { BusinessDate } from '@/lib/domain/datetime';

// ---------------------------------------------------------------------------
// The inputs
// ---------------------------------------------------------------------------

/**
 * The fields of a delinquency position this module reads.
 *
 * A structural subset rather than `LoanDelinquency` itself, so the pure module
 * does not import the data layer and the tests do not have to build a
 * forty-field row to assert one rule. The real reader satisfies it.
 */
export interface DashboardPositionInput {
  readonly loanId: string;
  readonly loanNumber: string;
  readonly businessDate: BusinessDate;
  readonly arrearsAmount: UgxAmount;
  readonly dueToday: UgxAmount;
  readonly currentDue: UgxAmount;
  readonly penaltyRemaining: UgxAmount;
  readonly totalOutstanding: UgxAmount;
  readonly missedInstallmentCount: number;
  readonly oldestUnpaidDueDate: BusinessDate | null;
  readonly scheduledCompletionDate: BusinessDate | null;
  readonly state: string;
}

/** The fields of a loan's contract and balance this module reads. */
export interface DashboardContractInput {
  readonly loanId: string;
  readonly principalAmount: UgxAmount;
  readonly contractualInterest: UgxAmount;
  readonly totalExpectedRepayment: UgxAmount;
  readonly totalPaid: UgxAmount;
  readonly principalRemaining: UgxAmount;
  readonly interestRemaining: UgxAmount;
  readonly penaltyRemaining: UgxAmount;
  readonly totalOutstanding: UgxAmount;
}

/** One stored collection, with what has been allocated against it. */
export interface DashboardInstallmentInput {
  readonly loanId: string;
  readonly installmentNumber: number;
  readonly dueDate: BusinessDate;
  readonly expectedAmount: UgxAmount;
  readonly allocatedAmount: UgxAmount;
  readonly remainingAmount: UgxAmount;
}

// ---------------------------------------------------------------------------
// Installments
// ---------------------------------------------------------------------------

/**
 * How one collection stands.
 *
 * Five states, which are the five the dashboard's tracker colours. They are
 * mutually exclusive and ordered by what a borrower most needs to know, so a
 * collection that is both past due and partly paid reads `overdue` — the
 * urgent fact — while `partiallyPaid` beside it carries the other one.
 */
export type InstallmentStatus =
  /** Nothing left on it. */
  | 'paid'
  /** Falls due today and nothing has been allocated to it. */
  | 'due_today'
  /** Falls due today and part of it has been met. */
  | 'partially_paid'
  /** Its due date has passed with something still on it. */
  | 'overdue'
  /** Still ahead. */
  | 'upcoming';

export interface DashboardInstallment {
  readonly loanId: string;
  readonly loanNumber: string;
  readonly installmentNumber: number;
  readonly dueDate: BusinessDate;
  /** What was agreed for this collection. */
  readonly scheduledAmount: UgxAmount;
  /** What posted payments have put against it. */
  readonly paidAmount: UgxAmount;
  /** What is left on it, as the database derives it. */
  readonly remainingAmount: UgxAmount;
  readonly status: InstallmentStatus;
  /**
   * Something has been paid towards it and something is still owing.
   *
   * Reported alongside `status` rather than folded into it, because a
   * part-paid collection that is also overdue has to show as overdue *and*
   * carry the partial marker. One enum cannot say both.
   */
  readonly partiallyPaid: boolean;
}

/**
 * Classify a collection against the business date.
 *
 * "Today" and "passed" are measured against the *business* date the position
 * was read at, never the browser's clock: a phone with the wrong date would
 * otherwise tell a borrower they had missed a payment that is not yet due, or
 * reassure them about one they have. Both operands are `BusinessDate`, an ISO
 * `YYYY-MM-DD` string, which orders correctly as text — so there is no date
 * arithmetic here either.
 */
export function classifyInstallment(
  installment: DashboardInstallmentInput,
  businessDate: BusinessDate,
): InstallmentStatus {
  if (installment.remainingAmount <= 0) return 'paid';
  if (installment.dueDate < businessDate) return 'overdue';

  if (installment.dueDate === businessDate) {
    return installment.allocatedAmount > 0 ? 'partially_paid' : 'due_today';
  }

  // Ahead of today. A future collection somebody has paid part of early is
  // genuinely partly paid, and saying "upcoming" would hide money they have
  // already handed over.
  return installment.allocatedAmount > 0 ? 'partially_paid' : 'upcoming';
}

/** Every collection across the given loans, classified, in due-date order. */
export function dashboardInstallments(
  installments: readonly DashboardInstallmentInput[],
  positions: readonly DashboardPositionInput[],
): readonly DashboardInstallment[] {
  const loans = new Map(positions.map((position) => [position.loanId, position]));

  return installments
    .filter((installment) => loans.has(installment.loanId))
    .map((installment) => {
      // Present: the filter above established it. The assertion is on the
      // Map lookup, not on the data — a collection whose loan is not in the
      // set was removed a line earlier.
      const position = loans.get(installment.loanId)!;

      return {
        loanId: installment.loanId,
        loanNumber: position.loanNumber,
        installmentNumber: installment.installmentNumber,
        dueDate: installment.dueDate,
        scheduledAmount: installment.expectedAmount,
        paidAmount: installment.allocatedAmount,
        remainingAmount: installment.remainingAmount,
        status: classifyInstallment(installment, position.businessDate),
        partiallyPaid: installment.allocatedAmount > 0 && installment.remainingAmount > 0,
      };
    })
    .toSorted(compareInstallments);
}

/**
 * Due date, then loan, then collection number.
 *
 * The loan is in the middle of the ordering deliberately. Two loans can have
 * a collection on the same date, and comparing only the date and the number
 * would leave those two rows in whatever order they arrived in — which is
 * stable within one render and not stable across a change to the query's own
 * ordering. The tracker groups by loan, so a reader never sees this ordering
 * directly; what depends on it is that the same data always produces the same
 * grid, which is also what makes it assertable.
 */
function compareInstallments(
  left: DashboardInstallment,
  right: DashboardInstallment,
): number {
  if (left.dueDate !== right.dueDate) return left.dueDate < right.dueDate ? -1 : 1;
  if (left.loanNumber !== right.loanNumber) {
    return left.loanNumber < right.loanNumber ? -1 : 1;
  }
  return left.installmentNumber - right.installmentNumber;
}

// ---------------------------------------------------------------------------
// The financial summary
// ---------------------------------------------------------------------------

export interface DashboardSummary {
  readonly totalOutstanding: UgxAmount;
  readonly principalBorrowed: UgxAmount;
  readonly agreedInterest: UgxAmount;
  readonly totalRepayable: UgxAmount;
  readonly totalRepaid: UgxAmount;
  readonly outstandingPrincipal: UgxAmount;
  readonly outstandingInterest: UgxAmount;
  readonly outstandingPenalties: UgxAmount;
  readonly activeLoanCount: number;
}

/**
 * The totals across the loans a borrower is still repaying.
 *
 * ## Scoped to running loans, and labelled as such on the screen
 *
 * A finished loan contributes nothing to what is owed, and including its
 * principal in "total borrowed" while excluding it from "total outstanding"
 * would produce a pair of figures that cannot be reconciled with each other.
 * So the summary is one coherent statement about the loans in progress, the
 * count of those loans is stated beside it, and loans already repaid are
 * reported separately where they cannot be mistaken for debt.
 *
 * ## Penalties come from the position, not the contract
 *
 * `penaltyRemaining` appears on both inputs and they are the same figure; the
 * position is used because a loan with no schedule has no position and
 * therefore no penalty either, which keeps the two sources from disagreeing
 * on a loan only one of them knows about.
 */
export function dashboardSummary(
  positions: readonly DashboardPositionInput[],
  contracts: readonly DashboardContractInput[],
): DashboardSummary {
  const byLoan = new Map(contracts.map((contract) => [contract.loanId, contract]));
  const running = positions.filter((position) => position.state !== 'cleared');
  const matched = running
    .map((position) => byLoan.get(position.loanId))
    .filter((contract): contract is DashboardContractInput => contract !== undefined);

  return {
    totalOutstanding: sumUgx(running.map((position) => position.totalOutstanding)),
    principalBorrowed: sumUgx(matched.map((contract) => contract.principalAmount)),
    agreedInterest: sumUgx(matched.map((contract) => contract.contractualInterest)),
    totalRepayable: sumUgx(matched.map((contract) => contract.totalExpectedRepayment)),
    totalRepaid: sumUgx(matched.map((contract) => contract.totalPaid)),
    outstandingPrincipal: sumUgx(matched.map((contract) => contract.principalRemaining)),
    outstandingInterest: sumUgx(matched.map((contract) => contract.interestRemaining)),
    outstandingPenalties: sumUgx(running.map((position) => position.penaltyRemaining)),
    activeLoanCount: running.length,
  };
}

// ---------------------------------------------------------------------------
// Today
// ---------------------------------------------------------------------------

/**
 * What the dashboard says about today, as a status the colour follows.
 *
 * `overdue` outranks everything: a borrower with arrears needs to see that
 * before they see that today's collection is met. `paid` means today had a
 * collection and nothing is left on it — not "nothing is owed", which is what
 * `clear` says for a day with no collection due and no arrears.
 */
export type TodayStatus =
  /** Arrears from earlier collections. Red. */
  | 'overdue'
  /** Falls due today, part of it met. Amber. */
  | 'partially_paid'
  /** Falls due today, nothing met yet. Amber. */
  | 'due'
  /** Today's collection is fully met. Green. */
  | 'paid'
  /** Nothing falls due today and nothing is behind. Grey. */
  | 'clear';

export interface TodayPosition {
  /** What today's collections were scheduled at, across every running loan. */
  readonly dueToday: UgxAmount;
  /** What has been allocated to those collections. */
  readonly paidToday: UgxAmount;
  /** What is left on them, as the delinquency view derives it. */
  readonly remainingToday: UgxAmount;
  /** Arrears from collections before today. Kept separate, always. */
  readonly overdue: UgxAmount;
  /** Arrears plus what remains of today. The one figure to pay now. */
  readonly totalDue: UgxAmount;
  /** The earliest collection still unpaid across every running loan. */
  readonly nextDueDate: BusinessDate | null;
  /** How many collections fall due today. Zero on a day between dates. */
  readonly installmentsDueToday: number;
  readonly status: TodayStatus;
}

/**
 * Today's position across every running loan.
 *
 * ## Arrears and today are never added together silently
 *
 * `overdue` and `remainingToday` are separate fields and the screen shows them
 * on separate lines. `totalDue` is their sum and is labelled as such. That
 * separation is the requirement and it is also the honest reading: a borrower
 * who sees one larger figure cannot tell whether they are behind, and a
 * borrower who is behind needs to know it in those words.
 *
 * `totalDue` is read from the positions' own `currentDue` — the database's
 * `arrears_amount + due_today_amount` — rather than added up here from the two
 * fields beside it. Same figure, one source.
 *
 * ## What "paid today" means, exactly
 *
 * The amount allocated to the collections that fall due **today**, which is
 * what makes `dueToday − paidToday` equal `remainingToday`. It is not "money
 * received today": a payment taken this morning against last week's missed
 * collection reduces arrears, not today's bill, and reporting it under today
 * would make the three figures on the card fail to reconcile with each other.
 */
export function todayPosition(
  positions: readonly DashboardPositionInput[],
  installments: readonly DashboardInstallment[],
): TodayPosition {
  const running = positions.filter((position) => position.state !== 'cleared');
  const businessDate = running[0]?.businessDate;

  const today = installments.filter(
    (installment) =>
      businessDate !== undefined &&
      installment.dueDate === businessDate &&
      running.some((position) => position.loanId === installment.loanId),
  );

  const dueToday = sumUgx(today.map((installment) => installment.scheduledAmount));
  const paidToday = sumUgx(today.map((installment) => installment.paidAmount));
  const remainingToday = sumUgx(running.map((position) => position.dueToday));
  const overdue = sumUgx(running.map((position) => position.arrearsAmount));
  const totalDue = sumUgx(running.map((position) => position.currentDue));

  const nextDueDate =
    running
      .map((position) => position.oldestUnpaidDueDate)
      .filter((date): date is BusinessDate => date !== null)
      .toSorted()[0] ?? null;

  return {
    dueToday,
    paidToday,
    remainingToday,
    overdue,
    totalDue,
    nextDueDate,
    installmentsDueToday: today.length,
    status: todayStatus({ dueToday, paidToday, remainingToday, overdue }),
  };
}

function todayStatus(figures: {
  readonly dueToday: UgxAmount;
  readonly paidToday: UgxAmount;
  readonly remainingToday: UgxAmount;
  readonly overdue: UgxAmount;
}): TodayStatus {
  if (figures.overdue > 0) return 'overdue';
  if (figures.remainingToday > 0) {
    return figures.paidToday > 0 ? 'partially_paid' : 'due';
  }
  // Nothing left on today. Whether that is an achievement or simply a quiet
  // day depends on whether anything was due at all.
  return figures.dueToday > 0 ? 'paid' : 'clear';
}

// ---------------------------------------------------------------------------
// Progress
// ---------------------------------------------------------------------------

export interface RepaymentProgress {
  /** Of the money: what has been repaid as a percentage of what is repayable. */
  readonly amountPercent: number;
  /** Of the plan: collections fully met as a percentage of collections. */
  readonly installmentPercent: number;
  readonly totalRepaid: UgxAmount;
  readonly outstanding: UgxAmount;
  readonly totalRepayable: UgxAmount;
  readonly totalInstallments: number;
  readonly paidInstallments: number;
  readonly partiallyPaidInstallments: number;
  readonly remainingInstallments: number;
  readonly overdueInstallments: number;
}

/**
 * How far through the plan a borrower is, counted two ways.
 *
 * `remainingInstallments` is every collection not fully met — the part-paid
 * and the overdue ones included, because a collection with anything left on it
 * is a collection still to pay. It therefore complements `paidInstallments`
 * exactly, and the two sum to the total; the part-paid and overdue counts
 * beside them describe the same remainder from a different angle rather than
 * adding to it. A screen that treated all four as a partition of the total
 * would double-count, which is why each is named for what it counts.
 */
export function repaymentProgress(
  summary: DashboardSummary,
  installments: readonly DashboardInstallment[],
): RepaymentProgress {
  const paid = installments.filter((installment) => installment.status === 'paid').length;

  return {
    amountPercent: percentOf(summary.totalRepaid, summary.totalRepayable),
    installmentPercent: percentOf(paid, installments.length),
    totalRepaid: summary.totalRepaid,
    outstanding: summary.totalOutstanding,
    totalRepayable: summary.totalRepayable,
    totalInstallments: installments.length,
    paidInstallments: paid,
    partiallyPaidInstallments: installments.filter(
      (installment) => installment.partiallyPaid,
    ).length,
    remainingInstallments: installments.length - paid,
    overdueInstallments: installments.filter(
      (installment) => installment.status === 'overdue',
    ).length,
  };
}

/**
 * `part` as a whole-number percentage of `whole`, clamped to 0–100.
 *
 * Exact integer arithmetic through `BigInt`, truncating downwards. No float
 * multiplication, no `Math.round`, no division by a decimal literal — the
 * three things `scripts/audit-financial-arithmetic.mjs` refuses in a file that
 * carries money, and this file carries money.
 *
 * Truncation is the deliberate direction. Rounding to nearest would let 99.5%
 * read as 100, and "100% repaid" printed over an outstanding balance is the
 * most damaging sentence this screen could produce. A borrower one shilling
 * short reads 99, which is true.
 *
 * A zero or negative `whole` is 0% rather than an error: a loan with nothing
 * repayable has no progress to report, and a dashboard is not the place to
 * raise that.
 */
export function percentOf(part: number, whole: number): number {
  if (whole <= 0 || part <= 0) return 0;
  if (part >= whole) return 100;

  return Number((BigInt(Math.trunc(part)) * 100n) / BigInt(Math.trunc(whole)));
}

/**
 * One loan's own repayment progress, for its card.
 *
 * Deliberately the same `percentOf`, over that one loan's figures, so a
 * borrower with a single loan reads the identical percentage on the loan card
 * and on the dashboard ring. Two near-identical progress calculations is how
 * those two numbers come to differ by one.
 */
export function loanProgressPercent(contract: DashboardContractInput): number {
  return percentOf(contract.totalPaid, contract.totalExpectedRepayment);
}

/** No loans at all: the shape every section can render without special-casing. */
export const EMPTY_DASHBOARD_SUMMARY: DashboardSummary = {
  totalOutstanding: UGX_ZERO,
  principalBorrowed: UGX_ZERO,
  agreedInterest: UGX_ZERO,
  totalRepayable: UGX_ZERO,
  totalRepaid: UGX_ZERO,
  outstandingPrincipal: UGX_ZERO,
  outstandingInterest: UGX_ZERO,
  outstandingPenalties: UGX_ZERO,
  activeLoanCount: 0,
};

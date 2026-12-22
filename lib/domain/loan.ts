/**
 * The loan calculation engine.
 *
 * Pure. No React, no Supabase, no database, no clock, no browser state — it
 * takes explicit inputs and returns explicit outputs, so every figure it
 * produces can be driven directly by a test. That matters more here than
 * anywhere else in the system: a wrong balance is not a cosmetic bug, it is a
 * false claim about what a borrower owes.
 *
 * ## Which implementation is authoritative
 *
 * There are two implementations of this arithmetic: this one, and
 * `public.calculate_loan_breakdown` in migration `20261004000500`.
 *
 * **The database is authoritative.** This module computes the *preview* shown
 * while staff enter a loan, and the database computes the figures that are
 * actually stored when a loan is approved. That split exists because the
 * approval function must not accept numbers from its caller: an approver who
 * could supply the breakdown could approve a loan at zero interest.
 *
 * Two implementations that must agree is a risk, so it is tested as one:
 * `tests/db/loan-engine-parity.test.ts` runs several hundred cases through both
 * and asserts identical output, period by period. If they ever diverge, that
 * test fails rather than a borrower being quoted one figure and charged
 * another.
 *
 * ## Why there is no floating point anywhere
 *
 * `0.15 * 200_000` is 30000.000000000004 in IEEE 754. Across a three-period
 * loan that is invisible; across a year of posted payments it is a ledger that
 * does not balance. So:
 *
 *   - interest is `amount × basisPoints / 10_000`, multiplied in `BigInt` and
 *     divided once with explicit half-up rounding (`applyRateBps`);
 *   - principal is split with `divideEvenly`, which is `BigInt` division plus
 *     an exact remainder distribution;
 *   - nothing in this file contains a decimal literal, `parseFloat`, or a
 *     division by a non-integer.
 *
 * ## The interest model
 *
 * Reducing balance on the **opening principal of each period**, which is the
 * business's confirmed rule:
 *
 *     interest(n) = round_half_up(openingPrincipal(n) × rateBps / 10_000)
 *
 * Note what this is *not*. It is not a flat rate on the original principal
 * (which would charge the same interest every month), and it is not an
 * amortising annuity (which would hold the monthly payment constant and solve
 * for the principal split). The monthly obligation here declines, because the
 * principal portion is level and the interest shrinks with the balance.
 */

import {
  applyRateBps,
  divideEvenly,
  sumUgx,
  toUgx,
  type UgxAmount,
} from '@/lib/domain/money';
import { MAX_BPS } from '@/lib/domain/rate';

/** Interest methods this engine knows. One, for now, and it is named. */
export const INTEREST_METHODS = ['reducing_balance_monthly'] as const;
export type InterestMethod = (typeof INTEREST_METHODS)[number];

export function isInterestMethod(value: unknown): value is InterestMethod {
  return (
    typeof value === 'string' && (INTEREST_METHODS as readonly string[]).includes(value)
  );
}

/**
 * The upper bound on a term this engine will compute.
 *
 * Not a commercial limit — that lives in business settings, which currently
 * allows three months. This is a sanity bound so that a corrupted input cannot
 * ask for a million periods and exhaust memory.
 */
export const MAX_SUPPORTED_TERM_MONTHS = 120;

export class LoanCalculationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LoanCalculationError';
  }
}

export interface LoanCalculationInput {
  /** Whole shillings. Must be positive. */
  readonly principal: UgxAmount;
  /** Monthly rate in basis points. 15% is 1500. Zero is permitted. */
  readonly monthlyInterestRateBps: number;
  /** Number of monthly periods. Must be a positive integer. */
  readonly termMonths: number;
}

/** One contractual month. Every figure is whole shillings. */
export interface LoanPeriod {
  /** 1-based. */
  readonly periodNumber: number;
  /** Principal outstanding at the start of the period. */
  readonly openingPrincipal: UgxAmount;
  /** Principal repaid in this period. */
  readonly principalPortion: UgxAmount;
  /** Interest charged on the opening principal. */
  readonly interest: UgxAmount;
  /** What the borrower owes for the period: principal + interest. */
  readonly totalObligation: UgxAmount;
  /** Principal outstanding after this period. Zero in the final period. */
  readonly closingPrincipal: UgxAmount;
}

export interface LoanCalculation {
  readonly periods: readonly LoanPeriod[];
  readonly principal: UgxAmount;
  readonly totalInterest: UgxAmount;
  /** `principal + totalInterest`. What the loan is contractually worth. */
  readonly totalExpectedRepayment: UgxAmount;
  readonly interestMethod: InterestMethod;
  readonly monthlyInterestRateBps: number;
  readonly termMonths: number;
}

/**
 * Compute a loan's contractual monthly breakdown.
 *
 * The principal is divided into level portions with any remainder placed in
 * the **final** period, so the portions sum to the principal exactly. Interest
 * is then charged on each period's opening balance.
 *
 * Worked example — UGX 200,000 over two months at 15%:
 *
 * | Period | Opening | Principal | Interest | Obligation | Closing |
 * | --- | --- | --- | --- | --- | --- |
 * | 1 | 200,000 | 100,000 | 30,000 | 130,000 | 100,000 |
 * | 2 | 100,000 | 100,000 | 15,000 | 115,000 | 0 |
 *
 * Total interest 45,000; total expected 245,000.
 *
 * @throws LoanCalculationError on a non-positive principal, a negative or
 *   non-integer rate, or a term outside `1..MAX_SUPPORTED_TERM_MONTHS`.
 */
export function calculateLoan(input: LoanCalculationInput): LoanCalculation {
  const { principal, monthlyInterestRateBps, termMonths } = input;

  // --- Input validation ----------------------------------------------------
  // Refused rather than coerced. A loan of zero, or over a term of zero, is a
  // caller that has gone wrong, and quietly returning an empty breakdown would
  // hide it until somebody read the figures.
  if (!Number.isInteger(principal) || principal <= 0) {
    throw new LoanCalculationError(
      `A loan principal must be a positive whole number of shillings, received ${String(principal)}.`,
    );
  }

  if (!Number.isInteger(monthlyInterestRateBps) || monthlyInterestRateBps < 0) {
    throw new LoanCalculationError(
      `An interest rate must be a non-negative whole number of basis points, received ${String(monthlyInterestRateBps)}.`,
    );
  }

  if (monthlyInterestRateBps > MAX_BPS) {
    throw new LoanCalculationError(
      `An interest rate of ${String(monthlyInterestRateBps)} basis points is beyond the supported range.`,
    );
  }

  if (!Number.isInteger(termMonths) || termMonths < 1) {
    throw new LoanCalculationError(
      `A loan term must be a positive whole number of months, received ${String(termMonths)}.`,
    );
  }

  if (termMonths > MAX_SUPPORTED_TERM_MONTHS) {
    throw new LoanCalculationError(
      `A term of ${String(termMonths)} months is beyond the supported range of ${String(MAX_SUPPORTED_TERM_MONTHS)}.`,
    );
  }

  // --- The breakdown -------------------------------------------------------
  // `divideEvenly` splits in BigInt and places the remainder in the last
  // period, so `UGX 200,001` over two months is 100,000 then 100,001 — never
  // two portions of 100,000 with a shilling lost.
  const principalPortions = divideEvenly(principal, termMonths, {
    remainder: 'last',
  });

  const periods: LoanPeriod[] = [];
  let openingPrincipal = principal;

  for (let index = 0; index < termMonths; index += 1) {
    const principalPortion = principalPortions[index] ?? toUgx(0);

    // Charged on what is outstanding at the start of the period. This single
    // line is the reducing-balance rule.
    const interest = applyRateBps(openingPrincipal, monthlyInterestRateBps, 'half-up');

    const closingPrincipal = toUgx(openingPrincipal - principalPortion);

    periods.push({
      periodNumber: index + 1,
      openingPrincipal,
      principalPortion,
      interest,
      totalObligation: toUgx(principalPortion + interest),
      closingPrincipal,
    });

    openingPrincipal = closingPrincipal;
  }

  const totalInterest = sumUgx(periods.map((period) => period.interest));

  const calculation: LoanCalculation = {
    periods,
    principal,
    totalInterest,
    totalExpectedRepayment: toUgx(principal + totalInterest),
    interestMethod: 'reducing_balance_monthly',
    monthlyInterestRateBps,
    termMonths,
  };

  // Checked on every call rather than only in tests. The cost is a few
  // additions; the alternative is a corrupt contractual figure reaching a
  // borrower because some future change broke an invariant nobody re-ran.
  assertLoanInvariants(calculation);

  return calculation;
}

/**
 * The invariants every breakdown must satisfy.
 *
 * Exported so the database parity test and the property-based audit can apply
 * exactly the same checks to figures that did not come from `calculateLoan` —
 * including rows read back out of PostgreSQL.
 *
 * @throws LoanCalculationError naming the first invariant that fails.
 */
export function assertLoanInvariants(calculation: LoanCalculation): void {
  const { periods, principal, totalInterest, totalExpectedRepayment, termMonths } =
    calculation;

  const fail = (message: string): never => {
    throw new LoanCalculationError(`Loan invariant violated: ${message}`);
  };

  if (periods.length !== termMonths) {
    fail(`expected ${String(termMonths)} periods, found ${String(periods.length)}.`);
  }

  if (principal <= 0) fail('principal is not positive.');

  // --- Money conservation, checked first -----------------------------------
  //
  // These come before the per-period walk deliberately. Walking the chain
  // (each period opening where the last closed, and the final period closing
  // at zero) mathematically implies that the portions sum to the principal —
  // so if the walk ran first, the conservation checks below could never fire
  // and would be protection in name only.
  //
  // Checking them first makes them reachable, and makes the error the useful
  // one: "the portions sum to 199,999, not 200,000" names a lost shilling
  // directly, where "period 2 closes at 1" leaves the reader to work out why.
  const allocatedPrincipal = periods.reduce(
    (total, period) => total + period.principalPortion,
    0,
  );

  if (allocatedPrincipal !== principal) {
    fail(
      `principal portions sum to ${String(allocatedPrincipal)}, not ${String(principal)}.`,
    );
  }

  const summedInterest = periods.reduce((total, period) => total + period.interest, 0);

  if (summedInterest !== totalInterest) {
    fail(
      `total interest is ${String(totalInterest)} but the periods sum to ${String(summedInterest)}.`,
    );
  }

  if (totalExpectedRepayment !== principal + totalInterest) {
    fail('total expected repayment is not principal plus total interest.');
  }

  const summedObligations = periods.reduce(
    (total, period) => total + period.totalObligation,
    0,
  );

  if (summedObligations !== totalExpectedRepayment) {
    fail(
      `monthly obligations sum to ${String(summedObligations)}, not the total expected ${String(totalExpectedRepayment)}.`,
    );
  }

  // --- Then the period-by-period chain -------------------------------------
  // Every period, in order, with its arithmetic internally consistent.
  let expectedOpening = principal;

  for (const [index, period] of periods.entries()) {
    const label = `period ${String(period.periodNumber)}`;

    if (period.periodNumber !== index + 1) {
      fail(`${label} is out of sequence.`);
    }

    if (period.openingPrincipal !== expectedOpening) {
      fail(
        `${label} opens at ${String(period.openingPrincipal)} but the previous period closed at ${String(expectedOpening)}.`,
      );
    }

    if (period.openingPrincipal < 0) fail(`${label} opens negative.`);
    if (period.closingPrincipal < 0) fail(`${label} closes negative.`);
    if (period.interest < 0) fail(`${label} charges negative interest.`);
    if (period.principalPortion < 0) fail(`${label} repays negative principal.`);

    if (period.closingPrincipal !== period.openingPrincipal - period.principalPortion) {
      fail(`${label} closing balance does not follow from its principal portion.`);
    }

    if (period.totalObligation !== period.principalPortion + period.interest) {
      fail(`${label} obligation is not principal plus interest.`);
    }

    expectedOpening = period.closingPrincipal;
  }

  // The loan is fully repaid by the end. Without this, a remainder could be
  // left outstanding with nothing to collect it.
  const finalPeriod = periods.at(-1);

  if (finalPeriod === undefined) fail('the breakdown has no periods.');
  else if (finalPeriod.closingPrincipal !== 0) {
    fail(`the final period leaves ${String(finalPeriod.closingPrincipal)} outstanding.`);
  }
}

/**
 * A breakdown rebuilt from stored rows, for invariant checking.
 *
 * Phase 5 and the loan detail screen both read periods from the database
 * rather than recomputing them. This lets either hand those rows back through
 * `assertLoanInvariants`, so a corrupted stored breakdown is caught at the
 * point it is read rather than believed.
 */
export function calculationFromPeriods(
  periods: readonly LoanPeriod[],
  monthlyInterestRateBps: number,
  interestMethod: InterestMethod = 'reducing_balance_monthly',
): LoanCalculation {
  const first = periods[0];

  if (first === undefined) {
    throw new LoanCalculationError('Cannot rebuild a calculation from no periods.');
  }

  const principal = first.openingPrincipal;
  const totalInterest = sumUgx(periods.map((period) => period.interest));

  return {
    periods,
    principal,
    totalInterest,
    totalExpectedRepayment: toUgx(principal + totalInterest),
    interestMethod,
    monthlyInterestRateBps,
    termMonths: periods.length,
  };
}

// ---------------------------------------------------------------------------
// The loan lifecycle
// ---------------------------------------------------------------------------

/**
 * A loan's status.
 *
 *   - `draft` — being entered. A working document, freely editable by whoever
 *     holds `loans:update_draft`. Nothing is agreed and no figures exist yet.
 *   - `pending_approval` — submitted, awaiting a decision. The shape of the
 *     loan is now fixed; only the decision is outstanding.
 *   - `approved` — a decision has been made, the terms are computed and
 *     frozen, and every snapshot is captured. The money has not moved.
 *   - `active` — disbursed. The borrower has the money and owes the
 *     contractual total.
 *   - `cleared` — fully repaid. **Reserved for a later phase**: nothing in
 *     Phase 4 performs this transition, because it becomes possible only once
 *     payments can be posted and a loan can be shown to be settled.
 *   - `cancelled` — abandoned before the money moved. Terminal, and retained:
 *     a cancelled loan stays in the register as history.
 *
 * Statuses a later phase will need and which are deliberately **absent** —
 * `in_arrears`, `grace_period`, `overdue` — are not declared here. A status
 * nothing can set and nothing can read is a false promise about what the
 * system knows.
 */
export const LOAN_STATUSES = [
  'draft',
  'pending_approval',
  'approved',
  'active',
  'cleared',
  'cancelled',
  // F1. A record whose agreement was misstated and which has been withdrawn in
  // favour of a corrected one. Terminal, and retained in full: the record, its
  // collections and its journal entries stay exactly as they were, because
  // what the business did is history and the register has to go on saying it.
  'restated',
] as const;

export type LoanStatus = (typeof LOAN_STATUSES)[number];

export function isLoanStatus(value: unknown): value is LoanStatus {
  return (
    typeof value === 'string' && (LOAN_STATUSES as readonly string[]).includes(value)
  );
}

export const LOAN_STATUS_LABELS: Readonly<Record<LoanStatus, string>> = {
  draft: 'Draft',
  pending_approval: 'Awaiting approval',
  approved: 'Approved',
  active: 'Active',
  cleared: 'Cleared',
  cancelled: 'Cancelled',
  restated: 'Withdrawn and corrected',
};

export const LOAN_STATUS_DESCRIPTIONS: Readonly<Record<LoanStatus, string>> = {
  draft: 'Being entered. Not yet submitted for a decision.',
  pending_approval: 'Submitted and waiting for a decision.',
  approved: 'Approved. The money has not been released yet.',
  active: 'Disbursed. The borrower owes the contractual total.',
  cleared: 'Fully repaid.',
  cancelled: 'Abandoned before any money was released.',
  restated:
    'The agreement on this record was misstated. It has been withdrawn, and a corrected loan carries the borrower’s position.',
};

/**
 * The permitted transitions, mirroring `loans_guard_transition` in migration
 * `20261004000300`.
 *
 * The database is the enforcement; this exists so the interface can offer only
 * the moves that will actually succeed, and so the machine can be read in one
 * place. A test compares the two representations.
 *
 * `cancelled` and `cleared` have no outgoing edges. Both are terminal: a
 * cancelled loan was never agreed, and reviving one would make a loan nobody
 * approved become active.
 */
export const LOAN_TRANSITIONS: Readonly<Record<LoanStatus, readonly LoanStatus[]>> = {
  draft: ['pending_approval', 'cancelled'],
  // Back to draft is a return for correction, which is the approver's act.
  pending_approval: ['draft', 'approved', 'cancelled'],
  approved: ['active', 'cancelled'],
  // Reserved for a later phase; nothing in Phase 4 performs it.
  // F1. A loan being collected against, or one already repaid, can be
  // withdrawn in favour of a corrected agreement — but only through
  // `restate_loan_agreement`, never by writing a status. `restated` has no
  // outgoing edges: a withdrawn record is never brought back into use.
  active: ['cleared', 'restated'],
  cleared: ['restated'],
  cancelled: [],
  restated: [],
};

export function canTransition(from: LoanStatus, to: LoanStatus): boolean {
  return LOAN_TRANSITIONS[from].includes(to);
}

/**
 * The capabilities that admit a transition. Mirrors `loans_guard_transition`.
 *
 * A list rather than one string, because one of the six moves admits two.
 * Polytos Phase 2's decision D1 split draft cancellation out of
 * `loans:cancel`, and `20261203000300` taught the guard that a *draft*
 * reaching `cancelled` accepts either capability while a submitted or approved
 * loan still accepts only `loans:cancel`.
 *
 * This mirror was not updated at the time and claimed draft cancellation took
 * `loans:cancel`, which the database had already stopped requiring. Nothing in
 * the product read it — only a unit test did — so the drift was invisible,
 * which is precisely the argument for the test that compares the two
 * representations. Corrected in Phase 4, which is the phase that puts the
 * draft cancellation on the screen.
 *
 * The database is the enforcement. This exists so the interface can offer only
 * moves that will actually succeed, and so the machine can be read in one
 * place.
 */
export function capabilitiesForTransition(
  from: LoanStatus,
  to: LoanStatus,
): readonly string[] {
  if (!canTransition(from, to)) return [];

  if (to === 'pending_approval') return ['loans:submit'];
  if (to === 'approved') return ['loans:approve'];
  // Returning a submitted application for correction is the approver's act,
  // not the author's.
  if (to === 'draft') return ['loans:approve'];
  if (to === 'active') return ['loans:disburse'];
  if (to === 'restated') return ['loans:restate'];

  if (to === 'cancelled') {
    // Order matters to `capabilityForTransition` below: the narrower
    // capability comes first, because it is the one that suffices.
    return from === 'draft' ? ['loans:cancel_draft', 'loans:cancel'] : ['loans:cancel'];
  }

  return [];
}

/**
 * The least capability that admits a transition, or `null`.
 *
 * "Least" is the useful answer for an interface deciding whether to offer a
 * control: a holder of `loans:cancel` can abandon a draft too, but requiring
 * it would hide the control from the Secretary who created the draft — which
 * is the defect D1 exists to correct.
 */
export function capabilityForTransition(from: LoanStatus, to: LoanStatus): string | null {
  return capabilitiesForTransition(from, to)[0] ?? null;
}

/** Can the loan's commercial terms still be changed? */
export function termsAreEditable(status: LoanStatus): boolean {
  return status === 'draft';
}

/** Is this loan one the business is currently owed money on? */
export function isOutstanding(status: LoanStatus): boolean {
  return status === 'active';
}

// ---------------------------------------------------------------------------
// Eligibility failures
// ---------------------------------------------------------------------------

/**
 * The failure codes `public.validate_loan_for_approval` can return.
 *
 * Machine-readable rather than prose, so the database states the rule and the
 * interface decides how to say it — and so a test can assert which rule fired
 * rather than matching on a sentence somebody may later reword.
 */
export const LOAN_APPROVAL_FAILURES = [
  'loan_not_found',
  'settings_unavailable',
  'client_not_found',
  'client_not_active',
  'active_loan_exists',
  'below_minimum',
  'above_maximum',
  'term_not_permitted',
  'term_requires_higher_amount',
  'frequency_not_permitted',
  'insufficient_guarantors',
  'guarantor_incomplete',
  // Phase 13. Approval reads the application it was given: the product's own
  // questions have to have been answered, and the people who agreed to stand
  // behind the loan have to have signed and still be eligible.
  'salary_details_missing',
  'business_details_missing',
  'guarantor_consent_missing',
  'guarantor_ineligible',
  // F08, 20261221000200. Two codes rather than one, because "we do not know
  // how old this person is" and "this person is too young" are two different
  // sentences to say and two different things to do about them. Note that a
  // code absent from this list is dropped by `getLoanApprovalBlockers` and
  // never reaches the screen, so adding a rule to the database without adding
  // it here is how an approver comes to be shown "nothing wrong" about a loan
  // the database will refuse.
  'guarantor_age_unknown',
  'guarantor_underage',
  // The evidence the product asks for. `requires_supporting_documents` was a
  // product promise nothing kept: it was tested on the one-screen submit path
  // and nowhere else, so a draft submitted through the staged path reached
  // approval — and was approved — with nothing attached. Migration
  // `20261221000100` adds the rule to the validator and to the submission
  // guard; this is the code it returns.
  'supporting_documents_missing',
  // --- The eleven the interface could not name ---------------------------
  //
  // Every one of these was already live in the database and absent from this
  // list, and `loanApprovalFailures` discarded what it could not name — so a
  // loan refused for one of them came back with an empty list, the screen said
  // every lending rule was satisfied, the Approve control came up enabled, and
  // `approve_loan` refused it at the decision. The mechanism was made to fail
  // closed with `20261221000100`; naming them is what makes the screen useful
  // rather than merely safe.
  //
  // A guarantor already standing behind as many active loans as the business
  // permits. 20261119000100.
  'guarantor_concentration',
  // A calendar-month cadence whose monthly convention nobody has set, which
  // `generate_loan_schedule` would refuse at the disbursement counter.
  'cadence_anchor_undecided',
  // Polytos Phase 3, member lending. Reached only by a product that requires
  // membership; every ordinary loan takes the path it always took. The order
  // here is the order `validate_loan_for_approval_internal` asks them in, which
  // is also the order a person would: is there a membership, is it live, does
  // its policy permit lending, are there savings, do they qualify, and only
  // then the three questions about the loan itself.
  'member_product_not_member',
  'member_not_active',
  'member_policy_not_open',
  'member_savings_missing',
  'member_savings_suspended',
  'member_not_qualified',
  'member_amount_above_ceiling',
  'member_term_above_maximum',
  'member_cadence_not_permitted',
  // --- The one the database does not emit --------------------------------
  //
  // Every code above is a rule in `validate_loan_for_approval_internal`. This
  // one is not: it is what this build says about a refusal it meets and
  // cannot name, so that such a refusal can be *shown* alongside the ones it
  // does name instead of replacing them.
  //
  // It was `settings_unavailable` before, and that was wrong twice over. It
  // said "Business settings could not be read", which is a different thing
  // that had not happened; and `loanApprovalFailures` returned it *instead of*
  // the recognised refusals, so an officer who had three nameable things to
  // fix was shown none of them. The approval was correctly blocked and the
  // screen was useless.
  //
  // `tests/db/supporting-documents.test.ts` asserts the agreement between
  // this list and the validator's own codes in both directions, and names
  // this one as the single deliberate exception.
  'unrecognised_refusal',
] as const;

export type LoanApprovalFailure = (typeof LOAN_APPROVAL_FAILURES)[number];

export function isLoanApprovalFailure(value: unknown): value is LoanApprovalFailure {
  return (
    typeof value === 'string' &&
    (LOAN_APPROVAL_FAILURES as readonly string[]).includes(value)
  );
}

/**
 * What to tell the person looking at the screen.
 *
 * `detail` carries the figure the rule was checked against — the minimum, the
 * threshold, the count — so the message can say what is needed rather than
 * only that something is wrong. A staff member told "below the minimum" has to
 * go and look it up; one told "the minimum is UGX 100,000" does not.
 */
export function describeLoanApprovalFailure(
  code: LoanApprovalFailure,
  detail: string | null,
): string {
  const amount = (value: string | null): string =>
    value === null
      ? 'the configured amount'
      : `UGX ${Number(value).toLocaleString('en-UG')}`;

  /*
    A detail that is meant to be a number, as a number — or null where it is
    not one.

    Several of these rules send a figure and one of them sends either a figure
    or a sentence, so "is this a number" is a question the wording has to ask
    rather than assume. `Number('')` is 0 and `Number('abc')` is NaN, and both
    would otherwise read as a quantity.
  */
  const count = (value: string | null): number | null => {
    if (value === null || value.trim() === '') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  };

  /*
    A repayment frequency, in the words a person uses.

    The database sends the key — `weekly`, `monthly` — because a key is what a
    rule compares. The reference table carries the label, which this module
    cannot read, so the four keys the business actually offers are spelled
    here and anything else falls back to the key itself rather than to a blank.
  */
  const frequency = (value: string | null): string => {
    switch (value) {
      case 'daily':
        return 'daily';
      case 'every_2_days':
        return 'every two days';
      case 'every_3_days':
        return 'every three days';
      case 'weekly':
        return 'weekly';
      case 'monthly':
        return 'monthly';
      default:
        return value ?? 'this';
    }
  };

  switch (code) {
    case 'loan_not_found':
      return 'That loan no longer exists.';
    case 'settings_unavailable':
      return 'Business settings could not be read. Contact your administrator.';
    case 'client_not_found':
      return 'The client on this loan no longer exists.';
    case 'client_not_active':
      return `This client is ${detail ?? 'not active'} and cannot receive a loan.`;
    case 'active_loan_exists':
      return 'This client already has an active loan. It must be cleared first.';
    case 'below_minimum':
      return `The amount is below the current minimum of ${amount(detail)}.`;
    case 'above_maximum':
      return `The amount is above the current maximum of ${amount(detail)}.`;
    case 'term_not_permitted':
      return `A term of ${detail ?? 'that length'} months is not currently permitted.`;
    case 'term_requires_higher_amount':
      return `A loan of more than one month requires at least ${amount(detail)}.`;
    case 'frequency_not_permitted':
      return 'The selected repayment frequency is not currently offered.';
    case 'insufficient_guarantors':
      return `This client needs at least ${detail ?? 'one'} active guarantor before a loan can be approved.`;
    case 'guarantor_incomplete':
      return 'A guarantor is missing required information — a phone number, location, relationship or identification number.';
    case 'salary_details_missing':
      return `${detail ?? 'This product'} is a salary loan, and the employment details have not been entered.`;
    case 'business_details_missing':
      return `${detail ?? 'This product'} is a business loan, and the business details have not been entered.`;
    case 'guarantor_consent_missing':
      return detail === '1'
        ? 'One guarantor has not signed the undertaking.'
        : `${detail ?? 'Some'} guarantors have not signed the undertaking.`;
    case 'guarantor_ineligible':
      return 'A guarantor on this application is no longer eligible — archived, suspended or blacklisted since it was drafted.';
    case 'guarantor_age_unknown':
      return detail === '1'
        ? 'One guarantor has no date of birth on record, so the business cannot confirm they are old enough to stand behind a loan.'
        : `${detail ?? 'Some'} guarantors have no date of birth on record, so the business cannot confirm they are old enough to stand behind a loan.`;
    case 'guarantor_underage':
      return `A guarantor on this application is under ${detail ?? 'the minimum'}, the age the business requires of a guarantor.`;

    case 'supporting_documents_missing':
      return `${detail ?? 'This product'} requires a supporting document, and none is filed with this application.`;

    // --- The eleven --------------------------------------------------------

    case 'guarantor_concentration':
      return count(detail) === 1
        ? 'A guarantor on this application already stands behind as many active loans as the business allows.'
        : `${count(detail) ?? 'Some'} of the guarantors on this application already stand behind as many active loans as the business allows.`;

    case 'cadence_anchor_undecided':
      return `Collections on a ${frequency(detail)} schedule have no agreed day of the month, so no repayment dates can be worked out.`;

    case 'member_product_not_member':
      return `${detail ?? 'This product'} is for members of the savings programme, and this borrower has no membership.`;

    case 'member_not_active':
      return membershipStatusSentence(detail);

    case 'member_policy_not_open':
      // The detail is already a whole sentence — `member_lending_blocked_reason`
      // composes it from whatever the policy version is missing, and it names
      // each one. Rewording it here would say less.
      return detail ?? 'Member lending is not open under this member’s terms.';

    case 'member_savings_missing':
      return `Membership ${detail ?? 'this'} has no savings account, and a member loan is lent against savings.`;

    case 'member_savings_suspended':
      return savingsStatusSentence(detail);

    case 'member_not_qualified':
      return detail === null
        ? 'This member has not saved for long enough to qualify for a loan.'
        : `This member has ${detail} qualifying months of savings, which is short of what their terms require.`;

    case 'member_amount_above_ceiling':
      // Two shapes, because the rule has two ways of refusing: a ceiling the
      // amount exceeds, and no ceiling at all because the policy's
      // savings-to-loan multiplier is undecided. The database sends the figure
      // in the first case and a sentence in the second.
      return count(detail) === null
        ? `This member’s borrowing ceiling cannot be worked out: ${detail ?? 'the savings-to-loan multiplier has not been decided'}.`
        : `This amount is above what the member’s savings support. Their ceiling is ${amount(detail)}.`;

    case 'member_term_above_maximum':
      return detail === null
        ? 'This loan runs longer than the member’s terms allow.'
        : `This loan runs longer than the member’s terms allow, which is ${detail} ${count(detail) === 1 ? 'month' : 'months'}.`;

    case 'member_cadence_not_permitted':
      return `A member loan of this length is collected ${frequency(detail)}, and this application says otherwise.`;

    case 'unrecognised_refusal':
      // The detail is the code or codes themselves. They mean nothing to the
      // person reading, but they are the only handle anybody has on it, and
      // the person who can act on this will ask for exactly that word.
      return detail === null
        ? 'The lending rules refused this application for a reason this version of the system cannot put into words.'
        : `The lending rules refused this application for a reason this version of the system cannot put into words (${detail}).`;
  }
}

/**
 * Why a membership that exists still cannot borrow.
 *
 * Four statuses, four different answers, and they are not interchangeable: a
 * registration somebody has not finished paying for is a morning's work, and a
 * death is not. The detail is the status itself, so this is a translation and
 * not a judgement.
 */
function membershipStatusSentence(detail: string | null): string {
  switch (detail) {
    case 'pending':
      return 'This borrower’s membership application has been taken but not completed, so they are not yet a member.';
    case 'suspended':
      return 'This borrower’s membership is suspended by a decision of the business.';
    case 'withdrawn':
      return 'This borrower’s membership has ended.';
    case 'deceased':
      return 'This membership is closed: the member has died.';
    default:
      return `This borrower’s membership is ${detail ?? 'not active'}, so they cannot take a member loan.`;
  }
}

/**
 * Why the savings account behind a member loan cannot carry it.
 *
 * The database code says "suspended" and no such status exists: an account is
 * `active`, `dormant` or `closed`. The sentence says which, because "suspended"
 * would send somebody looking for a restriction nobody applied.
 */
function savingsStatusSentence(detail: string | null): string {
  switch (detail) {
    case 'dormant':
      return 'This member’s savings account is dormant — nothing has moved on it for a long time — and a member loan is lent against a live account.';
    case 'closed':
      return 'This member’s savings account is closed, and a member loan is lent against savings.';
    default:
      return `This member’s savings account is ${detail ?? 'not active'}, and a member loan is lent against a live account.`;
  }
}

// ---------------------------------------------------------------------------
// Turning a blocker into something a person can do
// ---------------------------------------------------------------------------

/**
 * Where the answer to a blocker lives.
 *
 * ## Why this is a target rather than a URL
 *
 * This module is pure and knows no routes. A failure code knows *what kind of
 * thing* is missing — a term, an answer to a product's question, a guarantor,
 * a fact about the borrower, a business setting — and the screen knows where
 * those live. Returning a descriptor keeps both halves testable: a unit test
 * can assert that `below_minimum` sends somebody to the terms without a
 * router, and the page can route without restating the lending rules.
 *
 * `none` is deliberate and is not a gap. Two codes mean the record has gone,
 * and one is a refusal this build cannot name — in both cases there is
 * nowhere to send anybody but back.
 */
export const LOAN_BLOCKER_TARGETS = [
  /** The loan's own commercial terms: amount, period, cadence, rate. */
  'application_terms',
  /** The product's own further questions — employment, or the business. */
  'application_questions',
  /** Who stands behind the loan, and what they signed. */
  'application_guarantors',
  /** The evidence filed with the application. */
  'application_documents',
  /** The borrower's own record: their status, or a loan they already hold. */
  'borrower_record',
  /** The business's lending settings, or the product's. */
  'lending_settings',
  /** The borrower's membership of the savings programme, and their savings. */
  'borrower_membership',
  /** Nowhere: the loan or the client no longer exists. */
  'none',
] as const;

export type LoanBlockerTarget = (typeof LOAN_BLOCKER_TARGETS)[number];

/**
 * A blocker, with the thing to do about it.
 *
 * `explanation` is `describeLoanApprovalFailure` — what is wrong. `remedy` is
 * the sentence that was missing from every one of these screens: what the
 * person reading it should now do. `target` says where.
 *
 * `selfService` answers a different question, and the difference matters at
 * the counter: *can the person looking at this fix it themselves?* A missing
 * guarantor, yes. A blacklisted borrower, no — that is an Owner's decision,
 * and a screen that offered the Secretary a button for it would be offering a
 * refusal. Where it is false the remedy names who to go to instead, which is
 * still an action; it is just not this person's.
 */
export interface LoanBlockerResolution {
  readonly code: LoanApprovalFailure;
  readonly explanation: string;
  readonly remedy: string;
  readonly target: LoanBlockerTarget;
  readonly selfService: boolean;
}

/**
 * What to do about each failure code.
 *
 * The map is exhaustive over `LoanApprovalFailure` by the type system — a
 * thirty-second code added to the list above will not compile until it has an
 * entry here — and a unit test asserts the same thing at runtime, because the
 * whole defect this corrects was a screen that stated a rule and stopped.
 */
export function resolveLoanApprovalFailure(
  code: LoanApprovalFailure,
  detail: string | null,
): LoanBlockerResolution {
  const explanation = describeLoanApprovalFailure(code, detail);

  const of = (
    target: LoanBlockerTarget,
    selfService: boolean,
    remedy: string,
  ): LoanBlockerResolution => ({ code, explanation, remedy, target, selfService });

  switch (code) {
    case 'loan_not_found':
      return of('none', false, 'Go back to the loan register and open the loan again.');

    case 'settings_unavailable':
      return of(
        'lending_settings',
        false,
        'Nothing on this application is at fault. An Owner or Administrator needs to check the lending settings before any loan can be approved.',
      );

    case 'client_not_found':
      return of(
        'none',
        false,
        'Go back to the loan register. This application cannot be completed against a client record that is gone.',
      );

    case 'client_not_active':
      return of(
        'borrower_record',
        false,
        "Open the borrower's record to see why. Changing a client's status, or lifting a blacklisting, is an Owner's decision — so this application cannot go further until that is settled, and nothing here will change it.",
      );

    case 'active_loan_exists':
      return of(
        'borrower_record',
        false,
        "Open the borrower's record to see the loan they already hold. It has to be cleared before a new one can be approved; until then this draft can be saved but not approved.",
      );

    case 'below_minimum':
      return of(
        'application_terms',
        true,
        'Edit the application and raise the amount, or choose a product whose minimum is lower.',
      );

    case 'above_maximum':
      return of(
        'application_terms',
        true,
        'Edit the application and lower the amount, or choose a product whose maximum is higher.',
      );

    case 'term_not_permitted':
      return of(
        'application_terms',
        true,
        'Edit the application and choose one of the periods this product offers.',
      );

    case 'term_requires_higher_amount':
      return of(
        'application_terms',
        true,
        'Edit the application and either raise the amount to that threshold or shorten the loan to one month.',
      );

    case 'frequency_not_permitted':
      return of(
        'application_terms',
        true,
        'Edit the application and choose a repayment frequency the business currently offers.',
      );

    case 'insufficient_guarantors':
      return of(
        'application_guarantors',
        true,
        'Add a guarantor below. Somebody already on the client register can be attached, and somebody new can be captured here without being registered first.',
      );

    case 'guarantor_incomplete':
      return of(
        'application_guarantors',
        true,
        "The guarantor's card below names exactly what is missing — a telephone number, a location, the relationship, or a National Identification Number — and carries the form that supplies it. Their own record can be corrected from there whether or not the application has been submitted, because it describes the person rather than the agreement.",
      );

    case 'salary_details_missing':
      return of(
        'application_questions',
        true,
        "Fill in the employment details below — the employer, the job, the net salary and the day it is paid. They are on this page, under the product's own questions.",
      );

    case 'business_details_missing':
      return of(
        'application_questions',
        true,
        "Fill in the business details below — the business, what it turns over and what the money is for. They are on this page, under the product's own questions.",
      );

    case 'guarantor_consent_missing':
      return of(
        'application_guarantors',
        true,
        'Record the undertaking for each guarantor below, with the guarantor present. A guarantor who has not signed cannot be counted, and a signature may still be taken while the application is awaiting a decision — waiting on one is the ordinary reason an application sits here.',
      );

    case 'guarantor_ineligible':
      return of(
        'application_guarantors',
        true,
        'Remove the guarantor below and attach somebody else. The picker shows why each candidate is or is not eligible.',
      );

    case 'guarantor_age_unknown':
      return of(
        'application_guarantors',
        true,
        "Record the guarantor's date of birth on their card below. Registration does not ask for one — it asks five questions and this is not among them — so a record written by that form arrives without it, and the business needs it before it will let somebody stand behind a loan. For a guarantor who is also a client, it is on their client file.",
      );

    case 'guarantor_underage':
      return of(
        'application_guarantors',
        true,
        'Remove the guarantor below and attach somebody else. This is not a missing fact to be supplied: the date of birth on record says this person is below the age the business requires, and the answer is a different guarantor, never a different date.',
      );

    // --- The eleven --------------------------------------------------------

    case 'guarantor_concentration':
      return of(
        'application_guarantors',
        true,
        'Attach a different guarantor below. A candidate who is already at the ceiling is listed there as ineligible, with the number of active loans they stand behind, so they can be told apart from one who is free to take this on.',
      );

    case 'cadence_anchor_undecided':
      return of(
        'application_terms',
        true,
        'Edit the application and choose one of the day-counted frequencies — unless the borrower’s own terms require this one, in which case an Owner has to answer "Monthly repayment date convention" in Membership settings, under Member lending, before any loan can collect on it. It is written once and cannot be changed afterwards.',
      );

    case 'member_product_not_member':
      return of(
        'application_terms',
        true,
        'Either edit the application and choose a product that does not require membership, or enrol the borrower in the savings programme first — a membership is registered from their own record, and it is not something this screen can do.',
      );

    case 'member_not_active':
      return of('borrower_membership', false, membershipStatusRemedy(detail));

    case 'member_policy_not_open':
      return of(
        'lending_settings',
        false,
        'The reason above names exactly what is undecided or unapproved. Each of those is an Owner’s decision, answered in Membership settings and published as a policy version; where the member is on superseded terms, a recorded re-acceptance moves them onto the current ones. Nothing on this application is at fault.',
      );

    case 'member_savings_missing':
      return of(
        'borrower_membership',
        false,
        'Open a savings account for the member from their own record and record their deposits. Until the qualifying months are on it there is nothing for a member loan to be lent against, and no amount of editing this application will change that.',
      );

    case 'member_savings_suspended':
      return of(
        'borrower_membership',
        false,
        'A dormant account is brought back into use from the savings register by recording activity on it; a closed one cannot be, and the member needs a new account. Either way this is done on the savings record, not here.',
      );

    case 'member_not_qualified':
      return of(
        'borrower_membership',
        false,
        'Nothing can be done on this application: the member has to go on saving until the months their terms require are behind them. The Membership and savings panel on this loan shows how many they have and how many are needed.',
      );

    case 'member_amount_above_ceiling':
      return of(
        'application_terms',
        true,
        'Edit the application and bring the amount down to the ceiling above, or leave it and tell the member what their savings currently support. A ceiling that could not be worked out at all is a settings matter, not an amount matter.',
      );

    case 'member_term_above_maximum':
      return of(
        'application_terms',
        true,
        'Edit the application and shorten the loan to that many months or fewer. A member’s ceiling on the term comes from their own policy version, so it is not raised by changing the product.',
      );

    case 'member_cadence_not_permitted':
      return of(
        'application_terms',
        true,
        'Edit the application and set the repayment frequency to the one named above. It follows from the length of the loan, so shortening the loan can change which one applies.',
      );

    case 'supporting_documents_missing':
      return of(
        'application_documents',
        true,
        "Attach one on the Documents tab — the borrower's National ID is the usual one. Do it while the application is still a draft: the documents on a submitted application are frozen, so one that has already been submitted has to be returned to draft before another can be taken. Submission is itself refused without the document, so in practice this is cleared long before an application reaches a decision.",
      );

    case 'unrecognised_refusal':
      return of(
        'none',
        false,
        'Nothing on this screen clears this one, and nothing here is known to be at fault: a rule exists in the database that this version of the application cannot explain. Anything listed with it is real and can be cleared meanwhile, but the approval stays blocked until somebody who maintains the system has looked at the code above — it is recorded in the application log under the same words.',
      );
  }
}

/**
 * What to do about a membership that is not active.
 *
 * Paired with `membershipStatusSentence`, and split the same four ways,
 * because the answers are not variations on one another: a registration can be
 * completed this morning, a suspension is somebody else's decision, a
 * withdrawal needs a fresh application, and a death needs none of those.
 */
function membershipStatusRemedy(detail: string | null): string {
  switch (detail) {
    case 'pending':
      return 'Complete the registration on the borrower’s own record — the fee and the signed terms are what finish it — and the membership becomes active. The application can wait as a draft until it does.';
    case 'suspended':
      return 'Lifting a suspension is an Owner’s decision and the reason it was applied is recorded on the membership. Until that is settled this application cannot go further, and nothing here will change it.';
    case 'withdrawn':
      return 'A withdrawn membership is not reopened; a new application starts a new one, and the qualifying months start again with it. Choose a product that does not require membership if the borrower needs money now.';
    case 'deceased':
      return 'No further lending is possible on this membership. If money is owed, the bereavement benefit and the next-of-kin record are on the membership; this application should be cancelled.';
    default:
      return 'Open the borrower’s membership record to see why. A membership that is not active cannot take a member loan, and that is not a decision this screen makes.';
  }
}

/**
 * Is this blocker one the person at the screen can clear themselves?
 *
 * Used to sort the list: what somebody can act on now goes first, and what
 * waits on another person goes second, under its own heading. A list that
 * mixed the two read as five impossible things.
 */
export function partitionLoanBlockers(
  failures: readonly {
    readonly code: LoanApprovalFailure;
    readonly detail: string | null;
  }[],
): {
  readonly actionable: readonly LoanBlockerResolution[];
  readonly referred: readonly LoanBlockerResolution[];
} {
  const resolved = failures.map((failure) =>
    resolveLoanApprovalFailure(failure.code, failure.detail),
  );

  return {
    actionable: resolved.filter((entry) => entry.selfService),
    referred: resolved.filter((entry) => !entry.selfService),
  };
}

// ---------------------------------------------------------------------------
// How a cancelled loan ended
// ---------------------------------------------------------------------------

/**
 * Why a cancelled loan was cancelled.
 *
 * `status` answers the question the whole system branches on — did this loan
 * ever become debt — and both of these answer no. What separates them is
 * whose decision it was: a refusal is a credit decision and belongs in a
 * report about lending standards; a withdrawal is a change of mind and does
 * not.
 */
export const LOAN_CLOSURE_KINDS = ['rejected', 'withdrawn'] as const;

export type LoanClosureKind = (typeof LOAN_CLOSURE_KINDS)[number];

export function isLoanClosureKind(value: unknown): value is LoanClosureKind {
  return (
    typeof value === 'string' && (LOAN_CLOSURE_KINDS as readonly string[]).includes(value)
  );
}

export const LOAN_CLOSURE_LABELS: Readonly<Record<LoanClosureKind, string>> = {
  rejected: 'Rejected',
  withdrawn: 'Cancelled',
};

export const LOAN_CLOSURE_DESCRIPTIONS: Readonly<Record<LoanClosureKind, string>> = {
  rejected: 'The business refused this application.',
  withdrawn: 'Taken back before any money was released.',
};

// ---------------------------------------------------------------------------
// The loan workflow
// ---------------------------------------------------------------------------

/**
 * The stage of the loan workflow a loan sits at.
 *
 * Derived in `public.loan_workflow_register` from the lifecycle status, the
 * intended disbursement date and the collection position — never stored, so
 * the passage of midnight moves a loan from `active` to `arrears` without any
 * process having to run.
 *
 * Mirrored here so the register's tabs can be declared once and so an
 * unrecognised value is caught rather than rendered. A test compares the two
 * representations.
 */
export const LOAN_WORKFLOW_STAGES = [
  'draft',
  'pending_approval',
  'approved',
  'awaiting_disbursement',
  'active',
  'grace_period',
  'arrears',
  'cleared',
  'rejected',
  'withdrawn',
  // F1. Withdrawn in favour of a corrected agreement. Its own stage rather
  // than folded into `withdrawn`, which means an application taken back before
  // any money moved: this is a loan the business did collect against.
  'restated',
] as const;

export type LoanWorkflowStage = (typeof LOAN_WORKFLOW_STAGES)[number];

export function isLoanWorkflowStage(value: unknown): value is LoanWorkflowStage {
  return (
    typeof value === 'string' &&
    (LOAN_WORKFLOW_STAGES as readonly string[]).includes(value)
  );
}

export const LOAN_WORKFLOW_LABELS: Readonly<Record<LoanWorkflowStage, string>> = {
  draft: 'Draft applications',
  pending_approval: 'Pending approval',
  approved: 'Approved',
  awaiting_disbursement: 'Awaiting disbursement',
  active: 'Active loans',
  grace_period: 'Grace period',
  arrears: 'Arrears',
  cleared: 'Cleared loans',
  rejected: 'Rejected',
  withdrawn: 'Cancelled',
  restated: 'Withdrawn and corrected',
};

/**
 * The name this module's register carries in the sidebar, and so on the page.
 *
 * One string, used for the heading, the document title and the way back from a
 * stage view, so the entry a person clicked and the heading they land on cannot
 * drift apart.
 */
export const LOAN_REGISTER_TITLE = 'Loan Register';

/**
 * The heading over the register.
 *
 * The whole register when nothing narrows it, and the stage's own name when a
 * sidebar entry does. Phase 21 removed the horizontal strip of workflow tabs
 * this screen used to carry: the sidebar already lists every stage, and the
 * heading is how the screen now says which of them is open. Keeping that choice
 * in one function — beside the labels it reads — is what the page and its test
 * both call, so the two cannot disagree.
 */
export function loanRegisterTitle(stage: LoanWorkflowStage | null): string {
  return stage === null ? LOAN_REGISTER_TITLE : LOAN_WORKFLOW_LABELS[stage];
}

export const LOAN_WORKFLOW_DESCRIPTIONS: Readonly<Record<LoanWorkflowStage, string>> = {
  draft: 'Being entered. Not yet submitted for a decision.',
  pending_approval: 'Submitted and waiting for a decision.',
  approved: 'Agreed, and the money has not been released yet.',
  // Not a duplicate of Approved. This is the subset whose intended date has
  // arrived — the queue somebody works through this morning.
  awaiting_disbursement: 'Approved, and due to be paid out today or earlier.',
  active: 'Disbursed and being collected, with nothing overdue.',
  grace_period: 'Past the final collection date and inside the grace period.',
  arrears: 'A collection before today is uncovered.',
  cleared: 'Fully repaid, penalties included.',
  rejected: 'The business refused the application.',
  withdrawn: 'Taken back before any money was released.',
  restated:
    'The agreement was misstated. The record has been withdrawn and a corrected loan carries the borrower’s position.',
};

/**
 * Is a multi-month term available at this amount?
 *
 * The confirmed rule: at or above the threshold a loan *may* run longer, it
 * does not automatically do so. Takes the threshold explicitly rather than
 * reading settings, because this module is pure.
 */
export function permittedTermMonths(
  principal: UgxAmount,
  settings: {
    readonly minTermMonths: number;
    readonly maxTermMonths: number;
    readonly multiMonthMinAmount: number;
  },
): readonly number[] {
  const ceiling = principal >= settings.multiMonthMinAmount ? settings.maxTermMonths : 1;

  const terms: number[] = [];

  for (let months = Math.max(1, settings.minTermMonths); months <= ceiling; months += 1) {
    terms.push(months);
  }

  // A threshold above the maximum term, or a minimum term above the ceiling,
  // would otherwise yield nothing. One month is always available.
  return terms.length > 0 ? terms : [1];
}

/**
 * How an agreed contractual total compares with the calculated one.
 *
 * The business sometimes writes a round figure on the agreement — "pay back
 * 780,000" — and the reducing-balance calculation lands a few hundred
 * shillings either side of it. `approve_loan` accepts a difference up to
 * `business_settings.agreed_total_tolerance_ugx` on its own, and beyond that
 * requires the Owner's recorded approval.
 *
 * Pure, and exported, because four places need the same answer and must not
 * each have their own: both loan forms, the loan page, and the tests. It
 * describes the difference; it decides nothing. `approve_loan` applies the
 * same comparison inside the transaction that stores the figures, and it is
 * the one that counts.
 */
export interface AgreedTotalDifference {
  /** Agreed minus calculated. Positive means the borrower was told more. */
  readonly difference: number;
  /** Whether the tolerance covers it, so no Owner approval is needed. */
  readonly withinTolerance: boolean;
}

export function agreedTotalDifference({
  calculatedTotal,
  agreedTotal,
  toleranceUgx,
}: {
  readonly calculatedTotal: number | null;
  readonly agreedTotal: number | null;
  readonly toleranceUgx: number;
}): AgreedTotalDifference | null {
  if (calculatedTotal === null || agreedTotal === null) return null;

  const difference = agreedTotal - calculatedTotal;

  return { difference, withinTolerance: Math.abs(difference) <= toleranceUgx };
}

/**
 * How a loan's interest is charged, in words.
 *
 * ## Why this is read off the loan rather than stated
 *
 * Every product the business offers charges on a monthly reducing balance, so
 * the loan page stated exactly that, as a constant, on every loan. The loans
 * carried over at cutover disagree: they record `flat` with a basis of
 * `per_loan` — a rate applied once to the original principal — which is what
 * the paper agreements behind them say. Those are the only rows where the
 * screen and the record differed, and they are the rows most likely to be read
 * against the paper.
 *
 * Unknown combinations are returned as they are stored rather than guessed at.
 * A method this function does not recognise is a method whose arithmetic it
 * cannot describe, and inventing a sentence for it would be the same mistake
 * one level down.
 */
export function describeLoanInterestMethod(method: string, basis: string | null): string {
  if (method === 'reducing_balance_monthly') {
    return basis === 'per_loan'
      ? 'Reducing balance, charged once over the loan'
      : 'Reducing balance, monthly';
  }

  if (method === 'flat') {
    return basis === 'per_loan'
      ? 'Flat, charged once on the original principal'
      : 'Flat, charged monthly on the original principal';
  }

  return basis === null ? method : `${method}, ${basis}`;
}

// ---------------------------------------------------------------------------
// Approval readiness
// ---------------------------------------------------------------------------

/**
 * The questions an approver actually asks, in the order they ask them.
 *
 * `validate_loan_for_approval` answers in thirty codes, which is the right
 * shape for a rule engine and the wrong shape for a decision: an approver
 * reading a list of thirty possible refusals has to reconstruct the four
 * things they care about. These are those four, plus security — which is not
 * a refusal at all and belongs on the screen for exactly that reason.
 *
 * Nothing here adds a rule or removes one. Every item is decided from the
 * codes the database returned, and an item is ready precisely when no code
 * that belongs to it came back.
 */
export const LOAN_READINESS_ITEMS = [
  'application',
  // The borrower's standing in the savings programme, for the products that
  // are lent against savings. Second, because it is the question that decides
  // whether the rest of the application is worth reading at all: a borrower
  // who is not a member cannot have a member loan however complete the form
  // is. Reads as "not applicable" on every other product, which is most of
  // them, so it is never a blank line somebody has to interpret.
  'membership',
  'guarantors',
  'consent',
  // The evidence the product asks for. Added with migration `20261221000100`:
  // before it, a product requiring a supporting document had no entry here at
  // all, so the approver of an application with nothing attached was not told
  // — which is weaker than the security line below, where at least the words
  // appeared. Unlike that line this one is a real failure code, so it reaches
  // `approvalFailures` and the Approve control blocks on it.
  'documents',
  'security',
] as const;

export type LoanReadinessItem = (typeof LOAN_READINESS_ITEMS)[number];

/** Which readiness item each refusal code belongs to. */
const READINESS_OF: Readonly<Record<LoanApprovalFailure, LoanReadinessItem>> = {
  loan_not_found: 'application',
  settings_unavailable: 'application',
  client_not_found: 'application',
  client_not_active: 'application',
  active_loan_exists: 'application',
  below_minimum: 'application',
  above_maximum: 'application',
  term_not_permitted: 'application',
  term_requires_higher_amount: 'application',
  frequency_not_permitted: 'application',
  salary_details_missing: 'application',
  business_details_missing: 'application',
  insufficient_guarantors: 'guarantors',
  guarantor_incomplete: 'guarantors',
  guarantor_ineligible: 'guarantors',
  guarantor_age_unknown: 'guarantors',
  guarantor_underage: 'guarantors',
  guarantor_consent_missing: 'consent',
  supporting_documents_missing: 'documents',
  // A guarantor who is already at the business's ceiling is a question about
  // who stands behind the loan, so it sits with the other guarantor rules.
  guarantor_concentration: 'guarantors',
  // A cadence with no agreed day of the month is a term of the loan: the
  // remedy is on the application, even when the deeper fix is in settings.
  cadence_anchor_undecided: 'application',
  // Membership and savings. The three that are fixed by editing the loan —
  // the amount, the term, the cadence — are deliberately *not* here: they are
  // member rules, but the thing to change is the application, and an approver
  // sent to the membership record for an amount that is simply too high would
  // be sent to the wrong place.
  member_product_not_member: 'membership',
  member_not_active: 'membership',
  member_policy_not_open: 'membership',
  member_savings_missing: 'membership',
  member_savings_suspended: 'membership',
  member_not_qualified: 'membership',
  member_amount_above_ceiling: 'application',
  member_term_above_maximum: 'application',
  member_cadence_not_permitted: 'application',
  // Not a rule of the database's, so not about any one part of the
  // application: it stands against the application as a whole, which is what
  // `application` means here and is enough to keep the approval blocked.
  unrecognised_refusal: 'application',
};

export interface LoanReadinessCheck {
  readonly item: LoanReadinessItem;
  readonly label: string;
  /**
   * `satisfied` — nothing stands in the way.
   * `outstanding` — one or more rules refuse it, each named in `reasons`.
   * `optional` — not a rule at all; stated so the approver is not left
   * wondering whether a blank line is a blank rule.
   */
  readonly state: 'satisfied' | 'outstanding' | 'optional';
  readonly summary: string;
  readonly reasons: readonly LoanBlockerResolution[];
  /** The tab that resolves it, relative to the loan's own address. */
  readonly segment: string;
}

/**
 * Read the approval rules back as a readiness checklist.
 *
 * `securityProvided` and `securityRequired` come from the loan's own
 * collateral, not from the validator: collateral is a product decision the
 * approval does not test, and saying "optional" where it is optional is the
 * difference between an approver pausing and an approver proceeding.
 *
 * The documents item is **half** of each kind, which is why it takes a
 * `required` flag of its own and still reads its state from the rules. Where
 * the product asks for no document it reads "not required", the same courtesy
 * security gets, rather than claiming a document was found — on two of the six
 * products that claim would be false every time. Where the product does ask,
 * the requirement is a real failure code: it arrives in `failures` like any
 * other rule, it reaches `approvalFailures`, and the Approve control blocks on
 * it. A refusal therefore outranks the flag: if the validator says a document
 * is missing, the item is outstanding whatever the flag says, because the
 * validator is the rule and the flag is only what the screen was told.
 */
export function loanApprovalReadiness(
  failures: readonly {
    readonly code: LoanApprovalFailure;
    readonly detail: string | null;
  }[],
  product: {
    readonly security: { readonly required: boolean; readonly provided: boolean };
    readonly documents: { readonly required: boolean };
  },
): readonly LoanReadinessCheck[] {
  const reasonsFor = (item: LoanReadinessItem): readonly LoanBlockerResolution[] =>
    failures
      .filter((failure) => READINESS_OF[failure.code] === item)
      .map((failure) => resolveLoanApprovalFailure(failure.code, failure.detail));

  const check = (
    item: LoanReadinessItem,
    label: string,
    segment: string,
    satisfiedSummary: string,
  ): LoanReadinessCheck => {
    const reasons = reasonsFor(item);
    return {
      item,
      label,
      segment,
      state: reasons.length === 0 ? 'satisfied' : 'outstanding',
      summary: reasons.length === 0 ? satisfiedSummary : (reasons[0]?.explanation ?? ''),
      reasons,
    };
  };

  /*
    The one item whose "nothing to report" has two different meanings.

    A satisfied check says the rule was met. Here that is true only where the
    product asked for something: on Quick Loans and the legacy product it asked
    for nothing, and "the evidence this product asks for is filed" would be a
    sentence about a document that does not exist. So the flag chooses the
    wording and the rules choose the state, in that order of authority.
  */
  const documentsCheck = (): LoanReadinessCheck => {
    const reasons = reasonsFor('documents');

    if (reasons.length > 0) {
      return {
        item: 'documents',
        label: 'Supporting document',
        segment: 'documents',
        state: 'outstanding',
        summary: reasons[0]?.explanation ?? '',
        reasons,
      };
    }

    return {
      item: 'documents',
      label: 'Supporting document',
      segment: 'documents',
      state: product.documents.required ? 'satisfied' : 'optional',
      summary: product.documents.required
        ? 'The evidence this product asks for is filed with the application.'
        : 'Not required for this product.',
      reasons: [],
    };
  };

  /*
    Membership, which never reads as satisfied.

    Deliberately not given a `required` flag of its own, unlike documents and
    security, and the reason is worth stating because it looks like an
    omission. `loan_products.requires_membership` is not exposed by
    `loan_product_catalogue`, so this module cannot be told whether the product
    is lent against savings without a migration restating that view — and it
    does not need to be. A green tick here would be claiming an active
    membership with qualifying savings was found, which on five of the six
    products would be false every time; so when nothing is outstanding the line
    says what it actually knows, in grey, and makes no claim at all.

    When something IS outstanding it turns red and names it, which is the whole
    reason the line exists. Five of the six refusals on it are somebody else's
    work — an enrolment, a savings deposit, an Owner's decision on a policy —
    and render as plain text rather than as a link, the way `client_not_active`
    does. The sixth, `member_product_not_member`, has a route the counter can
    take on its own: choose a product that is not lent against savings. So the
    segment is the loan's own page, which is where that is changed from.
  */
  const membershipCheck = (): LoanReadinessCheck => {
    const reasons = reasonsFor('membership');

    return {
      item: 'membership',
      label: 'Membership and savings',
      segment: '',
      state: reasons.length === 0 ? 'optional' : 'outstanding',
      summary:
        reasons.length === 0
          ? 'Asked only of a product lent against savings. Nothing on this application is held up by membership.'
          : (reasons[0]?.explanation ?? ''),
      reasons,
    };
  };

  return [
    check(
      'application',
      'Application complete',
      '',
      'The terms, the borrower and the product’s own questions are all in order.',
    ),
    membershipCheck(),
    check(
      'guarantors',
      'Guarantor verified',
      'guarantors',
      'Every guarantor is registered, identified and eligible.',
    ),
    check(
      'consent',
      'Consent recorded',
      'guarantors',
      'Each guarantor has signed the undertaking.',
    ),
    documentsCheck(),
    {
      item: 'security',
      label: 'Security',
      segment: 'security',
      state:
        product.security.required && !product.security.provided
          ? 'outstanding'
          : 'optional',
      summary: product.security.provided
        ? 'Recorded against this loan.'
        : product.security.required
          ? 'This product asks for security and none is recorded.'
          : 'Not provided (optional).',
      reasons: [],
    },
  ];
}

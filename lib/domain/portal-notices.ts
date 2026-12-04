import type { UgxAmount } from './money';
import { toBusinessDate, type BusinessDate } from './datetime';
import type { LoanDelinquency } from '@/lib/data/delinquency';
import type { PortalClaim } from '@/lib/data/benefits';
import type { WithdrawalRequestSummary } from '@/lib/data/savings';
import type { MembershipStatus } from './membership';

/**
 * The customer portal's notifications — Polytos Phase 3, §7, decision **D7**.
 *
 * ## Why these are derived rather than stored
 *
 * The system already has a notifications table, and it is the wrong source for
 * this screen. Its policy is
 *
 *     notifications:view  AND  user_has_permission(audience_permission)
 *
 * and every notification raised anywhere in this system is addressed to a
 * **staff** capability — `loans:approve`, `benefits:pay`, `ledger:view` and
 * sixteen others. No borrower-addressed notification exists. So a customer
 * granted `notifications:view` would see an empty feed today, and would
 * silently begin seeing staff notifications the first time anybody raised one
 * against a capability a customer happens to hold. That is a leak waiting for
 * an unrelated change, and it is the whole reason D7 was raised rather than
 * answered with a grant.
 *
 * So a customer's notices are **derived, at read time, from the records they
 * are already entitled to read** — their own loan positions, their own
 * withdrawal requests, their own benefit claims, their own membership. Nothing
 * is stored, so nothing can go stale, and no new grant exists to be widened.
 *
 * ## It derives, it does not calculate
 *
 * Every figure and every date on a notice is passed through from an
 * authoritative record. This module contains no arithmetic on money and no
 * date arithmetic: "overdue" is the database's own `missed_installment_count`,
 * "penalty applies" is its own `penalty_eligible`, and the business date comes
 * with the position. A notice that computed its own opinion of lateness would
 * be a second answer to a question the database already answers.
 *
 * ## Pure, and that is the point
 *
 * No database client, no `server-only`, no React. It takes records and returns
 * notices, so every rule below is asserted directly by a unit test instead of
 * through a rendered page.
 */
export type PortalNoticeTone = 'info' | 'success' | 'warning' | 'danger';

export interface PortalNotice {
  /**
   * Stable within one render, and built from the record it came from — so the
   * list has React keys that do not shift when an unrelated notice appears.
   */
  readonly id: string;
  readonly tone: PortalNoticeTone;
  readonly title: string;
  readonly body: string;
  /** The amount the notice is about, when it is about one. */
  readonly amount?: UgxAmount;
  /** The date the notice turns on, when it has one. */
  readonly date?: BusinessDate | null;
  /** Where the customer goes to act on it. A portal path, always. */
  readonly href?: string;
  /** Lowest first. Only used to order the list. */
  readonly rank: number;
}

/** Severity order: what a customer must not scroll past. */
const RANK = {
  penaltyCharged: 0,
  penaltyPending: 1,
  missedPayment: 2,
  graceEnding: 3,
  dueToday: 4,
  claimDecided: 5,
  withdrawalDecided: 6,
  membership: 7,
  loanSettled: 8,
} as const;

/**
 * What a borrower needs to be told about one loan.
 *
 * Mirrors the wording of `PortalLoanPosition` deliberately: a customer who
 * reads "a late-payment charge applies" on their notices and then something
 * different on the loan itself has been told two things, and will believe the
 * worse one.
 */
export function loanNotices(position: LoanDelinquency): readonly PortalNotice[] {
  const notices: PortalNotice[] = [];
  const href = '/portal/repayments';

  if (position.state === 'cleared') {
    return [
      {
        id: `loan-cleared-${position.loanId}`,
        tone: 'success',
        title: `Loan ${position.loanNumber} is fully paid`,
        body: 'There is nothing more to pay on this loan. Thank you.',
        date: position.scheduledCompletionDate,
        href: `/portal/loans/${position.loanId}`,
        rank: RANK.loanSettled,
      },
    ];
  }

  if (position.penaltyApplied && position.penaltyRemaining > 0) {
    notices.push({
      id: `penalty-charged-${position.loanId}`,
      tone: 'danger',
      title: `A late-payment charge was added to loan ${position.loanNumber}`,
      body: 'It is a charge for settling late, not interest. Please speak to our staff.',
      amount: position.penaltyRemaining,
      date: position.penaltyAppliedEffectiveDate,
      href,
      rank: RANK.penaltyCharged,
    });
  }

  if (position.penaltyEligible) {
    notices.push({
      id: `penalty-pending-${position.loanId}`,
      tone: 'danger',
      title: `A late-payment charge applies to loan ${position.loanNumber}`,
      body: 'Your grace period has passed and this loan is still unpaid. The charge will be added to your balance when you next pay. Please speak to our staff.',
      amount: position.penaltyProjectedAmount,
      href,
      rank: RANK.penaltyPending,
    });
  }

  if (position.missedInstallmentCount > 0) {
    notices.push({
      id: `missed-${position.loanId}`,
      tone: 'warning',
      title:
        position.missedInstallmentCount === 1
          ? `1 payment missed on loan ${position.loanNumber}`
          : `${String(position.missedInstallmentCount)} payments missed on loan ${position.loanNumber}`,
      body: 'Missed payments are added to what you owe now. They do not add extra interest. Please speak to our staff if you cannot pay on time.',
      amount: position.arrearsAmount,
      date: position.oldestPastDueDate,
      href,
      rank: RANK.missedPayment,
    });
  }

  if (position.withinGracePeriod) {
    notices.push({
      id: `grace-${position.loanId}`,
      tone: 'warning',
      title: `Loan ${position.loanNumber} is past its final payment date`,
      body: 'You can still pay the balance in full with no extra charge until the date shown. After that a late-payment charge applies.',
      amount: position.totalOutstanding,
      date: position.graceEndDate,
      href,
      rank: RANK.graceEnding,
    });
  }

  // Only when nothing worse is true. A borrower in arrears does not need to be
  // told separately that today's collection is also due: the arrears notice
  // already carries the figure that includes it, and two notices about one
  // payment is how a customer comes to the counter with the wrong amount.
  if (notices.length === 0 && position.dueToday > 0) {
    notices.push({
      id: `due-today-${position.loanId}`,
      tone: 'info',
      title: `A payment on loan ${position.loanNumber} is due today`,
      body: 'This is the amount to bring to the counter today.',
      amount: position.dueToday,
      date: position.businessDate,
      href,
      rank: RANK.dueToday,
    });
  }

  return notices;
}

/** What a member needs to be told about a withdrawal they asked for. */
export function withdrawalNotices(
  withdrawals: readonly WithdrawalRequestSummary[],
): readonly PortalNotice[] {
  return withdrawals.flatMap((request): readonly PortalNotice[] => {
    const base = {
      id: `withdrawal-${request.id}`,
      amount: request.amount,
      href: '/portal/savings',
      rank: RANK.withdrawalDecided,
    } as const;

    // Staff attribution is deliberately absent from every branch. Who decided
    // a withdrawal is internal information about the business's own people;
    // `WithdrawalRequestSummary` carries `decidedByLabel` and this module does
    // not read it.
    switch (request.status) {
      case 'pending':
        return [
          {
            ...base,
            tone: 'info',
            title: `Your withdrawal request ${request.requestNumber} is being considered`,
            body: 'We will let you know once a decision has been made.',
            // The date the request was taken. A calendar-date column, carried
            // as a plain string on the summary, so it is branded here through
            // the one function that brands one.
            date: toBusinessDate(request.businessDate),
          },
        ];
      case 'approved':
        return [
          {
            ...base,
            tone: 'success',
            title: `Your withdrawal request ${request.requestNumber} was approved`,
            body: 'Please come to the counter to collect it.',
          },
        ];
      case 'paid':
        return [
          {
            ...base,
            tone: 'success',
            title: `Your withdrawal ${request.requestNumber} has been paid`,
            body: 'It has been taken off your savings balance.',
          },
        ];
      case 'rejected':
        return [
          {
            ...base,
            tone: 'warning',
            title: `Your withdrawal request ${request.requestNumber} was not approved`,
            body: 'Please speak to our staff, who will explain and can help you apply again.',
          },
        ];
      default:
        return [];
    }
  });
}

/** What a member needs to be told about a benefit claim they made. */
export function claimNotices(claims: readonly PortalClaim[]): readonly PortalNotice[] {
  return claims.flatMap((claim): readonly PortalNotice[] => {
    const base = {
      id: `claim-${claim.id}`,
      href: '/portal/benefits',
      rank: RANK.claimDecided,
    } as const;

    switch (claim.status) {
      case 'paid':
        return [
          {
            ...base,
            tone: 'success',
            title: `Your claim ${claim.claimNumber} has been paid`,
            body: 'The payment reference is on the claim itself.',
            amount: claim.paidAmount ?? undefined,
            // `paid_on` is a calendar date column, so this is already an ISO
            // `YYYY-MM-DD`. It is carried as a plain string on `PortalClaim`
            // rather than branded, and `toBusinessDate` is the one place that
            // brands one — so it is passed through the branding function
            // rather than asserted into the brand.
            date: claim.paidOn === null ? null : toBusinessDate(claim.paidOn),
          },
        ];
      case 'approved':
        return [
          {
            ...base,
            tone: 'success',
            title: `Your claim ${claim.claimNumber} was approved`,
            body: 'It is waiting to be paid. Please speak to our staff about collecting it.',
            amount: claim.approvedAmount ?? undefined,
          },
        ];
      case 'rejected':
        return [
          {
            ...base,
            tone: 'warning',
            title: `Your claim ${claim.claimNumber} was not approved`,
            // The reason is shown on the claim itself rather than repeated
            // here: a rejection reason is written for the member and belongs
            // with the record it explains, not in a one-line summary that
            // might truncate it.
            body: 'The reason is shown on the claim. Please speak to our staff if anything is unclear.',
          },
        ];
      case 'information_required':
        return [
          {
            ...base,
            tone: 'warning',
            title: `Your claim ${claim.claimNumber} needs more information`,
            body: 'We cannot go further until we have it. Please see the claim for what is needed.',
          },
        ];
      default:
        return [];
    }
  });
}

/** What a member needs to be told about their membership itself. */
export function membershipNotices(
  membershipNumber: string | null,
  status: MembershipStatus | null,
): readonly PortalNotice[] {
  if (membershipNumber === null || status === null) return [];

  const base = {
    id: `membership-${membershipNumber}`,
    href: '/portal/membership',
    rank: RANK.membership,
  } as const;

  switch (status) {
    case 'pending':
      return [
        {
          ...base,
          tone: 'info',
          title: 'Your membership is still being completed',
          body: `Membership ${membershipNumber} has been applied for. Our staff will tell you what is still needed.`,
        },
      ];
    case 'suspended':
      return [
        {
          ...base,
          tone: 'warning',
          title: 'Your membership is suspended',
          body: `Membership ${membershipNumber} is suspended, so member services are not available to you at the moment. Please speak to our staff.`,
        },
      ];
    case 'withdrawn':
      return [
        {
          ...base,
          tone: 'info',
          title: 'Your membership has ended',
          body: `Membership ${membershipNumber} has ended. Your records are kept and our staff can explain what that means for you.`,
        },
      ];
    default:
      return [];
  }
}

/**
 * Every notice, most pressing first.
 *
 * Sorted by rank and then by id, so the order is stable across renders: two
 * notices of one rank would otherwise swap places between page loads
 * depending on the order their records came back in.
 */
export function orderNotices(notices: readonly PortalNotice[]): readonly PortalNotice[] {
  return [...notices].toSorted(
    (left, right) => left.rank - right.rank || left.id.localeCompare(right.id),
  );
}

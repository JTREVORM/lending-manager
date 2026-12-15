import { describe, expect, it } from 'vitest';

import { toBusinessDate } from '@/lib/domain/datetime';
import { toUgx } from '@/lib/domain/money';
import {
  classifyInstallment,
  dashboardInstallments,
  dashboardSummary,
  loanProgressPercent,
  percentOf,
  repaymentProgress,
  todayPosition,
  type DashboardContractInput,
  type DashboardInstallmentInput,
  type DashboardPositionInput,
} from '@/lib/domain/portal-dashboard';

/**
 * What the client dashboard states, asserted against the module that decides
 * it rather than against a rendered page.
 *
 * Every rule here is one a borrower would notice being wrong: which squares
 * are red, whether arrears are folded into today's figure, and whether a
 * percentage can round up to 100 over an outstanding balance.
 */

const TODAY = toBusinessDate('2026-12-12');

function position(
  overrides: Partial<DashboardPositionInput> & { readonly loanId: string },
): DashboardPositionInput {
  return {
    loanNumber: `LN-${overrides.loanId}`,
    businessDate: TODAY,
    arrearsAmount: toUgx(0),
    dueToday: toUgx(0),
    currentDue: toUgx(0),
    penaltyRemaining: toUgx(0),
    totalOutstanding: toUgx(0),
    missedInstallmentCount: 0,
    oldestUnpaidDueDate: null,
    oldestPastDueDate: null,
    scheduledCompletionDate: null,
    state: 'current',
    ...overrides,
  } as DashboardPositionInput;
}

function contract(
  overrides: Partial<DashboardContractInput> & { readonly loanId: string },
): DashboardContractInput {
  return {
    principalAmount: toUgx(0),
    contractualInterest: toUgx(0),
    totalExpectedRepayment: toUgx(0),
    totalPaid: toUgx(0),
    principalRemaining: toUgx(0),
    interestRemaining: toUgx(0),
    penaltyRemaining: toUgx(0),
    totalOutstanding: toUgx(0),
    ...overrides,
  };
}

function installment(
  loanId: string,
  number: number,
  dueDate: string,
  expected: number,
  allocated: number,
): DashboardInstallmentInput {
  return {
    loanId,
    installmentNumber: number,
    dueDate: toBusinessDate(dueDate),
    expectedAmount: toUgx(expected),
    allocatedAmount: toUgx(allocated),
    // Read from the view in production, so the fixture states it rather than
    // deriving it — the same discipline the module itself keeps.
    remainingAmount: toUgx(expected - allocated),
  };
}

describe('percentOf', () => {
  it('truncates rather than rounding, so an unpaid shilling cannot read 100%', () => {
    // 99.99% — the case that matters. Rounding to nearest would print "100%
    // repaid" above an outstanding balance.
    expect(percentOf(999_999, 1_000_000)).toBe(99);
  });

  it('reaches 100 only when nothing is left', () => {
    expect(percentOf(1_000_000, 1_000_000)).toBe(100);
  });

  it('never exceeds 100, even on an overpayment', () => {
    expect(percentOf(1_200_000, 1_000_000)).toBe(100);
  });

  it('reports 0 rather than failing when there is nothing repayable', () => {
    expect(percentOf(0, 0)).toBe(0);
    expect(percentOf(500, 0)).toBe(0);
  });

  it('reports 0 for a negative part', () => {
    expect(percentOf(-50, 1000)).toBe(0);
  });
});

describe('classifyInstallment', () => {
  it('is paid when nothing remains, whatever the date', () => {
    expect(classifyInstallment(installment('a', 1, '2026-01-01', 500, 500), TODAY)).toBe(
      'paid',
    );
    expect(classifyInstallment(installment('a', 9, '2027-06-01', 500, 500), TODAY)).toBe(
      'paid',
    );
  });

  it('is overdue once the due date has passed with something owing', () => {
    expect(classifyInstallment(installment('a', 2, '2026-12-11', 500, 0), TODAY)).toBe(
      'overdue',
    );
  });

  it('stays overdue when a past collection was only partly met', () => {
    // Overdue outranks part-paid: a borrower who is behind needs that fact
    // first, and `partiallyPaid` carries the other one alongside.
    expect(classifyInstallment(installment('a', 2, '2026-12-11', 500, 200), TODAY)).toBe(
      'overdue',
    );
  });

  it("separates today's untouched collection from today's part-paid one", () => {
    expect(classifyInstallment(installment('a', 3, '2026-12-12', 500, 0), TODAY)).toBe(
      'due_today',
    );
    expect(classifyInstallment(installment('a', 3, '2026-12-12', 500, 200), TODAY)).toBe(
      'partially_paid',
    );
  });

  it('is upcoming ahead of today, unless something has been paid early', () => {
    expect(classifyInstallment(installment('a', 4, '2026-12-13', 500, 0), TODAY)).toBe(
      'upcoming',
    );
    expect(classifyInstallment(installment('a', 4, '2026-12-13', 500, 100), TODAY)).toBe(
      'partially_paid',
    );
  });

  it('measures against the business date it is given, not the clock', () => {
    const earlier = toBusinessDate('2026-12-01');
    // The same row reads overdue on one business date and upcoming on an
    // earlier one. Nothing here consults `Date.now()`.
    expect(classifyInstallment(installment('a', 2, '2026-12-11', 500, 0), TODAY)).toBe(
      'overdue',
    );
    expect(classifyInstallment(installment('a', 2, '2026-12-11', 500, 0), earlier)).toBe(
      'upcoming',
    );
  });
});

describe('dashboardInstallments', () => {
  it('drops collections whose loan is not in the given set', () => {
    const rows = dashboardInstallments(
      [
        installment('a', 1, '2026-12-01', 500, 500),
        installment('b', 1, '2026-12-01', 500, 0),
      ],
      [position({ loanId: 'a' })],
    );

    expect(rows.map((row) => row.loanId)).toEqual(['a']);
  });

  it('orders by due date across loans, then by collection number', () => {
    const rows = dashboardInstallments(
      [
        installment('a', 2, '2026-12-20', 500, 0),
        installment('b', 1, '2026-12-05', 500, 0),
        installment('a', 1, '2026-12-05', 500, 0),
      ],
      [position({ loanId: 'a' }), position({ loanId: 'b' })],
    );

    expect(rows.map((row) => `${row.loanId}${String(row.installmentNumber)}`)).toEqual([
      'a1',
      'b1',
      'a2',
    ]);
  });

  it('marks part payment separately from the status', () => {
    const [row] = dashboardInstallments(
      [installment('a', 1, '2026-12-11', 500, 300)],
      [position({ loanId: 'a' })],
    );

    expect(row?.status).toBe('overdue');
    expect(row?.partiallyPaid).toBe(true);
  });

  it('does not call a fully paid collection partly paid', () => {
    const [row] = dashboardInstallments(
      [installment('a', 1, '2026-12-11', 500, 500)],
      [position({ loanId: 'a' })],
    );

    expect(row?.partiallyPaid).toBe(false);
  });
});

describe('dashboardSummary', () => {
  it('totals only the loans still being repaid', () => {
    const summary = dashboardSummary(
      [
        position({ loanId: 'a', state: 'in_arrears', totalOutstanding: toUgx(400_000) }),
        position({ loanId: 'b', state: 'cleared', totalOutstanding: toUgx(0) }),
      ],
      [
        contract({ loanId: 'a', principalAmount: toUgx(1_000_000) }),
        contract({ loanId: 'b', principalAmount: toUgx(5_000_000) }),
      ],
    );

    // The cleared loan's five million is absent from "principal borrowed",
    // because it is absent from the outstanding balance beside it. Including
    // one and not the other is the pair of figures nobody can reconcile.
    expect(summary.principalBorrowed).toBe(1_000_000);
    expect(summary.totalOutstanding).toBe(400_000);
    expect(summary.activeLoanCount).toBe(1);
  });

  it('adds across several running loans', () => {
    const summary = dashboardSummary(
      [
        position({ loanId: 'a', state: 'current', totalOutstanding: toUgx(300_000) }),
        position({ loanId: 'b', state: 'due_today', totalOutstanding: toUgx(150_000) }),
      ],
      [
        contract({
          loanId: 'a',
          principalAmount: toUgx(1_000_000),
          contractualInterest: toUgx(150_000),
          totalExpectedRepayment: toUgx(1_150_000),
          totalPaid: toUgx(850_000),
          principalRemaining: toUgx(260_000),
          interestRemaining: toUgx(40_000),
        }),
        contract({
          loanId: 'b',
          principalAmount: toUgx(500_000),
          contractualInterest: toUgx(75_000),
          totalExpectedRepayment: toUgx(575_000),
          totalPaid: toUgx(425_000),
          principalRemaining: toUgx(130_000),
          interestRemaining: toUgx(20_000),
        }),
      ],
    );

    expect(summary.totalOutstanding).toBe(450_000);
    expect(summary.principalBorrowed).toBe(1_500_000);
    expect(summary.agreedInterest).toBe(225_000);
    expect(summary.totalRepayable).toBe(1_725_000);
    expect(summary.totalRepaid).toBe(1_275_000);
    expect(summary.outstandingPrincipal).toBe(390_000);
    expect(summary.outstandingInterest).toBe(60_000);
    expect(summary.activeLoanCount).toBe(2);
  });

  it('reports outstanding principal and interest as read, not as a subtraction', () => {
    // A payment allocated to a penalty reduces neither. So the remaining
    // figures do NOT equal the contract less what was paid, and the summary
    // must report the database's own figures rather than recomputing them.
    const summary = dashboardSummary(
      [position({ loanId: 'a', state: 'current', penaltyRemaining: toUgx(10_000) })],
      [
        contract({
          loanId: 'a',
          principalAmount: toUgx(1_000_000),
          contractualInterest: toUgx(100_000),
          totalExpectedRepayment: toUgx(1_100_000),
          totalPaid: toUgx(600_000),
          principalRemaining: toUgx(450_000),
          interestRemaining: toUgx(70_000),
        }),
      ],
    );

    // 450,000 + 70,000 is 520,000, while 1,100,000 − 600,000 is 500,000. The
    // difference is the 20,000 that went to a charge. Both figures are the
    // database's; neither is derived here.
    expect(summary.outstandingPrincipal).toBe(450_000);
    expect(summary.outstandingInterest).toBe(70_000);
    expect(summary.outstandingPenalties).toBe(10_000);
  });

  it('survives a position whose contract is missing', () => {
    const summary = dashboardSummary(
      [position({ loanId: 'a', state: 'current', totalOutstanding: toUgx(100_000) })],
      [],
    );

    expect(summary.totalOutstanding).toBe(100_000);
    expect(summary.principalBorrowed).toBe(0);
  });

  it('reports zeros for a borrower with no loans', () => {
    const summary = dashboardSummary([], []);
    expect(summary.activeLoanCount).toBe(0);
    expect(summary.totalOutstanding).toBe(0);
  });
});

describe('todayPosition', () => {
  const positions = [
    position({
      loanId: 'a',
      state: 'in_arrears',
      arrearsAmount: toUgx(60_000),
      dueToday: toUgx(20_000),
      currentDue: toUgx(80_000),
      oldestUnpaidDueDate: toBusinessDate('2026-12-09'),
    }),
  ];

  const installments = dashboardInstallments(
    [
      installment('a', 1, '2026-12-09', 30_000, 0),
      installment('a', 2, '2026-12-10', 30_000, 0),
      installment('a', 3, '2026-12-12', 30_000, 10_000),
      installment('a', 4, '2026-12-13', 30_000, 0),
    ],
    positions,
  );

  it('keeps arrears and today apart, and states the total as their sum', () => {
    const today = todayPosition(positions, installments);

    expect(today.dueToday).toBe(30_000);
    expect(today.paidToday).toBe(10_000);
    expect(today.remainingToday).toBe(20_000);
    expect(today.overdue).toBe(60_000);
    expect(today.totalDue).toBe(80_000);

    // The three today figures reconcile with each other, which is the whole
    // reason "paid today" means "allocated to today's collection" rather than
    // "received today".
    expect(today.dueToday - today.paidToday).toBe(today.remainingToday);
  });

  it('counts the collections that fall due today', () => {
    expect(todayPosition(positions, installments).installmentsDueToday).toBe(1);
  });

  it('reports the earliest unpaid collection as the next date', () => {
    expect(todayPosition(positions, installments).nextDueDate).toBe('2026-12-09');
  });

  it('is overdue whenever there are arrears, even if today is met', () => {
    const met = [
      position({
        loanId: 'a',
        state: 'in_arrears',
        arrearsAmount: toUgx(60_000),
        dueToday: toUgx(0),
        currentDue: toUgx(60_000),
      }),
    ];

    expect(
      todayPosition(
        met,
        dashboardInstallments([installment('a', 1, '2026-12-12', 30_000, 30_000)], met),
      ).status,
    ).toBe('overdue');
  });

  it('is part paid when today has been partly met and nothing is behind', () => {
    const partly = [
      position({
        loanId: 'a',
        state: 'due_today',
        dueToday: toUgx(20_000),
        currentDue: toUgx(20_000),
      }),
    ];

    expect(
      todayPosition(
        partly,
        dashboardInstallments(
          [installment('a', 1, '2026-12-12', 30_000, 10_000)],
          partly,
        ),
      ).status,
    ).toBe('partially_paid');
  });

  it('is due when today has been met by nothing at all', () => {
    const due = [
      position({
        loanId: 'a',
        state: 'due_today',
        dueToday: toUgx(30_000),
        currentDue: toUgx(30_000),
      }),
    ];

    expect(
      todayPosition(
        due,
        dashboardInstallments([installment('a', 1, '2026-12-12', 30_000, 0)], due),
      ).status,
    ).toBe('due');
  });

  it("distinguishes today's collection being settled from no collection at all", () => {
    const settled = [position({ loanId: 'a', state: 'current' })];

    expect(
      todayPosition(
        settled,
        dashboardInstallments(
          [installment('a', 1, '2026-12-12', 30_000, 30_000)],
          settled,
        ),
      ).status,
    ).toBe('paid');

    expect(
      todayPosition(
        settled,
        dashboardInstallments([installment('a', 1, '2026-12-20', 30_000, 0)], settled),
      ).status,
    ).toBe('clear');
  });

  it('ignores a cleared loan entirely', () => {
    const cleared = [
      position({
        loanId: 'a',
        state: 'cleared',
        arrearsAmount: toUgx(99_000),
        currentDue: toUgx(99_000),
      }),
    ];

    const today = todayPosition(cleared, []);
    expect(today.totalDue).toBe(0);
    expect(today.status).toBe('clear');
  });
});

describe('repaymentProgress', () => {
  it('counts money and collections separately, and they differ', () => {
    const positions = [
      position({ loanId: 'a', state: 'current', totalOutstanding: toUgx(300_000) }),
    ];
    const contracts = [
      contract({
        loanId: 'a',
        totalExpectedRepayment: toUgx(1_000_000),
        totalPaid: toUgx(700_000),
      }),
    ];

    // Four collections, two of them met: half the plan. But the money is 70%
    // repaid, because the collections are not equal. A single "progress"
    // figure would be wrong whichever of the two it chose.
    const installments = dashboardInstallments(
      [
        installment('a', 1, '2026-12-01', 400_000, 400_000),
        installment('a', 2, '2026-12-05', 300_000, 300_000),
        installment('a', 3, '2026-12-12', 200_000, 0),
        installment('a', 4, '2026-12-20', 100_000, 0),
      ],
      positions,
    );

    const progress = repaymentProgress(
      dashboardSummary(positions, contracts),
      installments,
    );

    expect(progress.amountPercent).toBe(70);
    expect(progress.installmentPercent).toBe(50);
    expect(progress.amountPercent).not.toBe(progress.installmentPercent);
  });

  it('complements paid with remaining, and describes the rest separately', () => {
    const positions = [position({ loanId: 'a', state: 'in_arrears' })];
    const installments = dashboardInstallments(
      [
        installment('a', 1, '2026-12-01', 100, 100),
        installment('a', 2, '2026-12-05', 100, 40),
        installment('a', 3, '2026-12-11', 100, 0),
        installment('a', 4, '2026-12-12', 100, 0),
        installment('a', 5, '2026-12-20', 100, 0),
      ],
      positions,
    );

    const progress = repaymentProgress(
      dashboardSummary(positions, [contract({ loanId: 'a' })]),
      installments,
    );

    expect(progress.totalInstallments).toBe(5);
    expect(progress.paidInstallments).toBe(1);
    // Paid and remaining partition the total exactly.
    expect(progress.paidInstallments + progress.remainingInstallments).toBe(5);
    // The other two counts describe that remainder, and overlap it.
    expect(progress.partiallyPaidInstallments).toBe(1);
    expect(progress.overdueInstallments).toBe(2);
  });

  it('handles a borrower with no plan at all', () => {
    const progress = repaymentProgress(dashboardSummary([], []), []);

    expect(progress.amountPercent).toBe(0);
    expect(progress.installmentPercent).toBe(0);
    expect(progress.totalInstallments).toBe(0);
    expect(progress.remainingInstallments).toBe(0);
  });
});

describe('loanProgressPercent', () => {
  it('uses the same calculation as the dashboard headline', () => {
    const one = contract({
      loanId: 'a',
      totalExpectedRepayment: toUgx(1_150_000),
      totalPaid: toUgx(850_000),
    });

    // A borrower with a single loan must read the identical figure on the loan
    // card and on the dashboard ring. Two calculations is how they come to
    // differ by one and make a customer doubt both.
    expect(loanProgressPercent(one)).toBe(
      percentOf(one.totalPaid, one.totalExpectedRepayment),
    );
  });

  it('is 0 for a loan with nothing repayable yet', () => {
    expect(loanProgressPercent(contract({ loanId: 'a' }))).toBe(0);
  });
});

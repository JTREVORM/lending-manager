import { Card } from '@/components/ui/card';
import { Money } from '@/components/ui/money';
import type { DashboardSummary } from '@/lib/domain/portal-dashboard';

/**
 * The nine figures the client dashboard leads with.
 *
 * ## It formats and never computes
 *
 * Every amount arrives decided — from `loan_balances` and `loan_delinquency`
 * through `dashboardSummary`, which only adds siblings with `sumUgx`. There is
 * no arithmetic in this file, which is why it is in the financial-arithmetic
 * audit's list: a `toFixed` or a subtraction here would show a borrower a
 * figure that looks authoritative and disagrees with the ledger it claims to
 * report.
 *
 * ## The headline is separated from the breakdown
 *
 * What is still owed is the question a borrower came with, so it is the one
 * figure set at display size on its own tinted row. The other eight explain
 * it and are set smaller beneath. A grid of nine equal cards is the layout
 * this screen had before, and it made the one figure that matters as loud as
 * the eight that qualify it.
 *
 * ## Why these are described as "across your running loans"
 *
 * `dashboardSummary` scopes every figure to loans still being repaid, because
 * a total borrowed that counted finished loans beside an outstanding balance
 * that did not would be a pair of numbers nobody can reconcile. The note
 * states that scope rather than leaving a reader to infer it, and names the
 * count — which is also the authorization's "number of active loans".
 *
 * ## Penalties appear only when there are any
 *
 * "Outstanding penalties: UGX 0" on the dashboard of a borrower who has never
 * been charged one is an accusation they then have to rule out. A zero is
 * nothing to report, so nothing is reported.
 */
export function SummaryGrid({ summary }: { readonly summary: DashboardSummary }) {
  const figures: readonly {
    readonly label: string;
    readonly amount: number;
    readonly note: string;
  }[] = [
    {
      label: 'Principal borrowed',
      amount: summary.principalBorrowed,
      note: 'The money you were given',
    },
    {
      label: 'Interest agreed',
      amount: summary.agreedInterest,
      note: 'Fixed when the loan was written',
    },
    {
      label: 'Total to repay',
      amount: summary.totalRepayable,
      note: 'Principal and interest together',
    },
    {
      label: 'Total repaid',
      amount: summary.totalRepaid,
      note: 'Every payment posted to date',
    },
    {
      label: 'Outstanding principal',
      amount: summary.outstandingPrincipal,
      note: 'Of the money you were given',
    },
    {
      label: 'Outstanding interest',
      amount: summary.outstandingInterest,
      note: 'Of the interest agreed',
    },
    ...(summary.outstandingPenalties > 0
      ? [
          {
            label: 'Outstanding charges',
            amount: summary.outstandingPenalties,
            note: 'Late-payment charges still owing',
          },
        ]
      : []),
  ];

  return (
    <Card className="min-w-0">
      <h2 className="t-card-title text-text">What you owe</h2>

      <div className="bg-accent-surface border-accent/20 mt-3 min-w-0 rounded-lg border p-3 sm:p-4">
        <p className="text-text-muted text-xs font-semibold tracking-wide uppercase">
          Total outstanding balance
        </p>
        <Money
          amount={summary.totalOutstanding}
          className="t-metric text-accent mt-1 block"
        />
        <p className="text-text-muted mt-1 text-xs">
          {summary.activeLoanCount === 1
            ? 'Across 1 running loan. This is the whole remaining balance, not a settlement offer'
            : `Across ${String(summary.activeLoanCount)} running loans. This is the whole remaining balance, not a settlement offer`}
        </p>
      </div>

      {/* A grid of figures, not a description list. `<dl>` is used where the
          markup carries real `<dt>`/`<dd>` pairs, as it does here. */}
      <dl className="mt-4 grid min-w-0 grid-cols-2 gap-x-4 gap-y-3 lg:grid-cols-3">
        {figures.map((figure) => (
          <div key={figure.label} className="min-w-0">
            <dt className="text-text-muted text-xs leading-snug">{figure.label}</dt>
            <dd className="t-metric-sm text-text mt-0.5">
              <Money amount={figure.amount} />
            </dd>
            <dd className="text-text-muted mt-0.5 text-[11px] leading-snug">
              {figure.note}
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

import { Card } from '@/components/ui/card';
import { Money } from '@/components/ui/money';
import { ProgressRing } from '@/components/portal/dashboard/progress-ring';
import type { RepaymentProgress } from '@/lib/domain/portal-dashboard';

/**
 * How far through the plan the borrower is — the authorization's §D.
 *
 * ## Two percentages, because they are two different facts
 *
 * The ring shows the money: what has been repaid of what is repayable. The bar
 * beneath shows the plan: collections fully met of collections scheduled. They
 * are computed separately in `lib/domain/portal-dashboard.ts` and they are
 * usually different numbers — the collections in a rounded daily plan are not
 * all equal, and an early overpayment moves one and not the other. A single
 * figure labelled "progress" would be wrong on most loans, and a borrower who
 * noticed would stop believing the rest of the page.
 *
 * So both are drawn, both are labelled for what they count, and neither is
 * presented as the other's confirmation.
 *
 * ## The counts complement rather than partition
 *
 * `paid` and `remaining` sum to the total. `part paid` and `overdue` describe
 * that same remainder from another angle and are shown as such — a reader who
 * added all four would double-count, so the labels say "of which" where that
 * is what they mean.
 *
 * ## No arithmetic in this file
 *
 * Every number arrives decided. It is in the financial-arithmetic audit's list
 * for the usual reason: this is a screen that states what a borrower has paid,
 * and a percentage computed here would be a second opinion on it.
 */
export function ProgressCard({ progress }: { readonly progress: RepaymentProgress }) {
  return (
    <Card className="min-w-0">
      <h2 className="t-card-title text-text">Your repayment progress</h2>

      <div className="mt-3 flex min-w-0 flex-col gap-4 sm:flex-row sm:items-center">
        <ProgressRing
          percent={progress.amountPercent}
          label="Repaid"
          caption={`You have repaid ${String(progress.amountPercent)} per cent of the money due on your running loans.`}
          tone={progress.amountPercent >= 100 ? 'success' : 'brand'}
          className="self-center sm:self-auto"
        />

        <div className="min-w-0 flex-1">
          <dl className="grid min-w-0 grid-cols-2 gap-x-4 gap-y-3">
            <div className="min-w-0">
              <dt className="text-text-muted text-xs">Total repaid</dt>
              <dd className="t-metric-sm text-success mt-0.5">
                <Money amount={progress.totalRepaid} />
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-text-muted text-xs">Still outstanding</dt>
              <dd className="t-metric-sm text-text mt-0.5">
                <Money amount={progress.outstanding} />
              </dd>
            </div>
          </dl>

          {/* The plan's own progress, as a bar. A separate figure from the
              ring above it, and labelled so nobody reads it as the same one
              drawn twice. */}
          <div className="mt-4 min-w-0">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-text-muted text-xs">Collections completed</p>
              <p className="text-text tabular text-xs font-bold">
                {progress.paidInstallments} of {progress.totalInstallments} (
                {progress.installmentPercent}%)
              </p>
            </div>
            <div
              // `role="img"` with a label, rather than a progressbar: this is
              // a picture of a count that is already stated in words beside
              // it, and announcing a second "progress bar, 42%" after the
              // ring's own caption is noise.
              role="img"
              aria-label={`${String(progress.paidInstallments)} of ${String(progress.totalInstallments)} collections fully paid.`}
              className="bg-border mt-1.5 h-2 w-full overflow-hidden rounded-full"
            >
              <div
                className="bg-accent h-full rounded-full"
                style={{ width: `${String(progress.installmentPercent)}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      <dl className="border-border/70 mt-4 grid min-w-0 grid-cols-2 gap-x-4 gap-y-3 border-t pt-3 sm:grid-cols-4">
        <Count label="Collections in plan" value={progress.totalInstallments} />
        <Count label="Fully paid" value={progress.paidInstallments} tone="success" />
        <Count
          label="Of which part paid"
          value={progress.partiallyPaidInstallments}
          tone={progress.partiallyPaidInstallments > 0 ? 'warning' : 'default'}
        />
        <Count
          label="Of which overdue"
          value={progress.overdueInstallments}
          tone={progress.overdueInstallments > 0 ? 'danger' : 'default'}
        />
      </dl>

      <p className="text-text-muted mt-3 text-[11px] leading-snug">
        {progress.remainingInstallments === 0
          ? 'Every collection on your plan has been paid in full.'
          : progress.remainingInstallments === 1
            ? '1 collection still has something owing on it.'
            : `${String(progress.remainingInstallments)} collections still have something owing on them.`}{' '}
        The percentage of money repaid and the percentage of collections completed are
        counted separately, so they will not always match.
      </p>
    </Card>
  );
}

function Count({
  label,
  value,
  tone = 'default',
}: {
  readonly label: string;
  readonly value: number;
  readonly tone?: 'default' | 'success' | 'warning' | 'danger';
}) {
  const TONES = {
    default: 'text-text',
    success: 'text-success',
    warning: 'text-warning',
    danger: 'text-danger',
  } as const;

  return (
    <div className="min-w-0">
      <dt className="text-text-muted text-xs leading-snug">{label}</dt>
      <dd className={`t-metric-sm mt-0.5 ${TONES[tone]}`}>{value}</dd>
    </div>
  );
}

import { ArrowRight } from 'lucide-react';
import Link from 'next/link';

import { Card } from '@/components/ui/card';
import { Money } from '@/components/ui/money';
import { DateValue } from '@/components/ui/data-value';
import { DelinquencyBadge } from '@/components/delinquency/delinquency-badge';
import { ProgressRing } from '@/components/portal/dashboard/progress-ring';
import { ROUTES } from '@/config/app';
import { LOAN_STATUS_LABELS, isLoanStatus } from '@/lib/domain/loan';
import type { BusinessDate } from '@/lib/domain/datetime';
import type { UgxAmount } from '@/lib/domain/money';
import type { DelinquencyState } from '@/lib/domain/delinquency';

/**
 * One running loan, as the authorization's §G lists it.
 *
 * Twelve facts, every one of them read from a row the database produced: the
 * reference, the product, what was borrowed, the rate, the cadence, the
 * repayment amount, when it was paid out, when it matures, what is left, its
 * status, and its own repayment progress — with the way through to its full
 * statement.
 *
 * ## A borrower may have several, and each gets its own card
 *
 * The dashboard renders one of these per running loan. Nothing here assumes
 * there is only one, and nothing is summed across them: the totals live in the
 * summary above, computed once, from the same rows.
 *
 * ## The progress ring is the same calculation as the dashboard's
 *
 * `loanProgressPercent` over this loan's own figures, through the same
 * `percentOf` the headline ring uses. A borrower with one loan therefore reads
 * the identical percentage in both places — two near-identical progress
 * calculations is exactly how those two numbers come to differ by one and
 * make a customer doubt both.
 *
 * ## No arithmetic in this file
 *
 * It formats. It is in the financial-arithmetic audit's list for the reason
 * every borrower-facing panel is: a figure derived here would look
 * authoritative and could disagree with the statement it links to.
 */
export function ActiveLoanCard({
  loanId,
  loanNumber,
  productName,
  principalAmount,
  interestRateText,
  frequencyLabel,
  repaymentAmount,
  disbursedAt,
  maturityDate,
  totalOutstanding,
  loanStatus,
  state,
  progressPercent,
}: {
  readonly loanId: string;
  readonly loanNumber: string;
  readonly productName: string | null;
  readonly principalAmount: UgxAmount;
  /** Already rendered as a percentage by `bpsToPercent`. Never a rate here. */
  readonly interestRateText: string;
  readonly frequencyLabel: string;
  /** What one collection comes to, from the stored schedule. */
  readonly repaymentAmount: UgxAmount | null;
  readonly disbursedAt: string | null;
  readonly maturityDate: BusinessDate | null;
  readonly totalOutstanding: UgxAmount;
  readonly loanStatus: string;
  readonly state: DelinquencyState | null;
  readonly progressPercent: number;
}) {
  return (
    <Card className="min-w-0">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-text text-sm font-bold">
            Loan <span className="font-mono">{loanNumber}</span>
          </p>
          <p className="text-text-muted text-xs">
            {productName ?? 'Loan'} ·{' '}
            {isLoanStatus(loanStatus) ? LOAN_STATUS_LABELS[loanStatus] : loanStatus}
          </p>
        </div>
        {state === null ? null : <DelinquencyBadge state={state} />}
      </div>

      <div className="mt-3 flex min-w-0 flex-col gap-4 sm:flex-row sm:items-center">
        <ProgressRing
          percent={progressPercent}
          label="Repaid"
          caption={`Loan ${loanNumber} is ${String(progressPercent)} per cent repaid.`}
          size="sm"
          tone={progressPercent >= 100 ? 'success' : 'brand'}
          className="self-center sm:self-auto"
        />

        <dl className="grid min-w-0 flex-1 grid-cols-2 gap-x-4 gap-y-3">
          <Figure label="Still to pay">
            <Money amount={totalOutstanding} />
          </Figure>
          <Figure label="Original principal">
            <Money amount={principalAmount} />
          </Figure>
          <Figure label="Interest rate">{interestRateText}</Figure>
          <Figure label="Repayment cadence">{frequencyLabel}</Figure>
          <Figure label="Each repayment">
            <Money amount={repaymentAmount} />
          </Figure>
          <Figure label="Paid out on">
            <DateValue value={disbursedAt} />
          </Figure>
          <Figure label="Final collection">
            <DateValue value={maturityDate} />
          </Figure>
        </dl>
      </div>

      <Link
        href={`${ROUTES.portalLoans}/${loanId}`}
        className="text-brand-700 mt-3 inline-flex items-center gap-1 text-xs font-semibold hover:underline"
      >
        View loan details
        <ArrowRight aria-hidden="true" className="size-3.5" />
      </Link>
    </Card>
  );
}

function Figure({
  label,
  children,
}: {
  readonly label: string;
  readonly children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-text-muted text-xs leading-snug">{label}</dt>
      <dd className="text-text text-sm font-semibold tabular-nums">{children}</dd>
    </div>
  );
}

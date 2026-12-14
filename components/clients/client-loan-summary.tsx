import type { ReactNode } from 'react';

import { ClientMetrics } from '@/components/clients/client-metrics';
import { DelinquencyBadge } from '@/components/delinquency/delinquency-badge';
import { ReportEmpty } from '@/components/reports/report-empty';
import { ReportFilters } from '@/components/reports/report-filters';
import { ReportPagination } from '@/components/reports/report-pagination';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { DataTable, TableCell, TableHead, TableRow } from '@/components/ui/data-table';
import { DateValue } from '@/components/ui/data-value';
import { Money } from '@/components/ui/money';
import { ActionLink } from '@/components/ui/page-header';
import { RowLink } from '@/components/ui/row-link';
import { ROUTES } from '@/config/app';
import { getLoan, getNextUnpaidInstallment } from '@/lib/data/loans';
import type { PortfolioRow } from '@/lib/data/reports';
import { repaymentProgress } from '@/lib/domain/funds';
import { isLoanStatus, LOAN_STATUSES, LOAN_STATUS_LABELS } from '@/lib/domain/loan';
import { sumUgx, toUgx } from '@/lib/domain/money';
import { formatBps, toBps } from '@/lib/domain/rate';
import { pageWindow, resolvePageRequest, takePage } from '@/lib/domain/reporting';
import { singleParam, type ParamRecord } from '@/lib/reports/filters';

export function ClientLoanSummary({
  loans,
  filters,
  canSeeSchedule,
}: {
  readonly loans: readonly PortfolioRow[];
  readonly filters: ParamRecord;
  readonly canSeeSchedule: boolean;
}) {
  /**
   * The live book for this borrower.
   *
   * An agreement withdrawn by a restatement stays in the history table below,
   * because the client file is where an audit looks for what was corrected.
   * It is kept out of every figure above it: its receivable was released on
   * the ledger and every shilling repaid against it was carried onto the
   * corrected record, so adding it would state this borrower's position
   * twice.
   */
  const live = loans.filter((loan) => !loan.isWithdrawn);
  const withdrawn = loans.filter((loan) => loan.isWithdrawn);
  const active = live.filter((loan) => loan.loanStatus === 'active');
  const completed = live.filter((loan) => loan.loanStatus === 'cleared');
  const request = resolvePageRequest({ page: singleParam(filters, 'page') });
  const term = singleParam(filters, 'query')?.trim().toLowerCase() ?? '';
  const status = singleParam(filters, 'status');
  const matches = loans.filter(
    (loan) =>
      loan.loanNumber.toLowerCase().includes(term) &&
      (!isLoanStatus(status) || loan.loanStatus === status),
  );
  const window = pageWindow(request);
  const page = takePage(matches.slice(window.from, window.to + 1), request);

  return (
    <section aria-labelledby="client-loans-heading" className="min-w-0 space-y-4">
      <h2 id="client-loans-heading" className="text-xl font-bold">
        Loan Portfolio
      </h2>
      <ClientMetrics
        items={[
          { label: 'Total loans', value: live.length },
          { label: 'Active loans', value: active.length },
          { label: 'Completed loans', value: completed.length },
          ...(withdrawn.length > 0
            ? [{ label: 'Withdrawn and corrected', value: withdrawn.length }]
            : []),
          {
            label: 'Principal borrowed',
            value: (
              <Money
                amount={sumUgx(
                  live
                    .filter((loan) => loan.disbursedAt !== null)
                    .map((loan) => loan.principalAmount),
                )}
              />
            ),
          },
          {
            label: 'Outstanding principal',
            value: <Money amount={sumUgx(live.map((loan) => loan.principalRemaining))} />,
          },
          {
            label: 'Outstanding interest',
            value: <Money amount={sumUgx(live.map((loan) => loan.interestRemaining))} />,
          },
          {
            label: 'Total outstanding balance',
            value: <Money amount={sumUgx(live.map((loan) => loan.totalOutstanding))} />,
          },
          {
            label: 'Amount due today',
            value: <Money amount={sumUgx(active.map((loan) => loan.dueTodayAmount))} />,
          },
          {
            label: 'Overdue instalments',
            value: <Money amount={sumUgx(active.map((loan) => loan.arrearsAmount))} />,
          },
        ]}
      />

      <section aria-labelledby="client-active-loans" className="min-w-0 space-y-3">
        <h3 id="client-active-loans" className="text-lg font-semibold">
          Active Loans
        </h3>
        {active.length > 0 ? (
          active.map((loan) => (
            <ActiveLoan key={loan.loanId} loan={loan} canSeeSchedule={canSeeSchedule} />
          ))
        ) : (
          <ReportEmpty
            title="No active loans"
            description="There are no active loans for this client."
          />
        )}
      </section>
      <section aria-labelledby="client-loan-history" className="min-w-0 space-y-3">
        <h3 id="client-loan-history" className="text-lg font-semibold">
          Loan History
        </h3>
        <ReportFilters
          key={JSON.stringify(filters)}
          filters={[
            { kind: 'search', name: 'query', label: 'Loan number' },
            {
              kind: 'select',
              name: 'status',
              label: 'Loan status',
              options: LOAN_STATUSES.map((value) => ({
                value,
                label: LOAN_STATUS_LABELS[value],
              })),
            },
          ]}
          resultSummary={`${matches.length} matching loans`}
        />
        {page.rows.length ? (
          <DataTable caption="Client loan history">
            <thead>
              <TableRow>
                <TableHead width="ref">Loan number</TableHead>
                <TableHead width="date">Disbursed</TableHead>
                <TableHead align="numeric" width="money">
                  Original principal
                </TableHead>
                <TableHead align="numeric" width="money">
                  Total repaid
                </TableHead>
                <TableHead align="numeric" width="money">
                  Outstanding
                </TableHead>
                <TableHead width="status">Status</TableHead>
                <TableHead width="actions">Action</TableHead>
              </TableRow>
            </thead>
            <tbody>
              {page.rows.map((loan) => (
                <TableRow key={loan.loanId}>
                  <TableCell className="font-mono">{loan.loanNumber}</TableCell>
                  <TableCell>
                    <DateValue value={loan.disbursedAt} />
                  </TableCell>
                  <TableCell align="numeric">
                    <Money amount={loan.principalAmount} />
                  </TableCell>
                  <TableCell align="numeric">
                    <Money amount={loan.totalCollected} />
                  </TableCell>
                  <TableCell align="numeric">
                    <Money amount={loan.totalOutstanding} />
                  </TableCell>
                  <TableCell>
                    <LoanStatus loan={loan} />
                  </TableCell>
                  <TableCell>
                    <RowLink href={`${ROUTES.loans}/${loan.loanId}`}>View</RowLink>
                  </TableCell>
                </TableRow>
              ))}
            </tbody>
          </DataTable>
        ) : (
          <ReportEmpty
            title="No loans found"
            description="There are no loans matching these filters."
          />
        )}
        <ReportPagination
          page={page.page}
          hasMore={page.hasMore}
          rowsShown={page.rows.length}
        />
      </section>
    </section>
  );
}

function LoanStatus({ loan }: { readonly loan: PortfolioRow }) {
  return (
    <Badge
      tone={
        loan.loanStatus === 'active'
          ? 'info'
          : loan.loanStatus === 'cleared'
            ? 'success'
            : loan.isWithdrawn
              ? 'warning'
              : 'neutral'
      }
    >
      {isLoanStatus(loan.loanStatus)
        ? LOAN_STATUS_LABELS[loan.loanStatus]
        : loan.loanStatus}
    </Badge>
  );
}

async function ActiveLoan({
  loan,
  canSeeSchedule,
}: {
  readonly loan: PortfolioRow;
  readonly canSeeSchedule: boolean;
}) {
  const [details, next] = await Promise.all([
    getLoan(loan.loanId),
    canSeeSchedule ? getNextUnpaidInstallment(loan.loanId) : null,
  ]);
  const href = `${ROUTES.loans}/${loan.loanId}`;
  const progress = repaymentProgress(
    loan.totalPaid,
    loan.contractualOutstanding,
  ).collectedPercent;
  const fields: [label: string, value: ReactNode][] = [
    ['Original principal', <Money key="principal" amount={loan.principalAmount} />],
    ['Contracted interest rate', formatBps(toBps(loan.interestRateBps))],
    ['Agreed interest', <Money key="interest" amount={loan.contractualInterest} />],
    [
      'Contractual repayment',
      <Money key="repayment" amount={loan.totalExpectedRepayment} />,
    ],
    ['Total repayments', <Money key="repaid" amount={loan.totalCollected} />],
    ['Remaining balance', <Money key="balance" amount={loan.totalOutstanding} />],
    ['Disbursed', <DateValue key="disbursed" value={loan.disbursedAt} />],
    ['Maturity date', <DateValue key="maturity" value={loan.scheduledCompletionDate} />],
  ];
  if (canSeeSchedule) {
    fields.push(
      [
        'First unpaid instalment date',
        <DateValue key="next-date" value={next?.due_date} />,
      ],
      [
        'Amount still due on that instalment',
        next ? <Money key="next-amount" amount={toUgx(next.remaining_amount)} /> : '—',
      ],
    );
  }

  return (
    <Card className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="font-mono font-semibold">{loan.loanNumber}</h4>
          {details?.productName ? (
            <p className="text-text-muted text-sm">{details.productName}</p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2 [&_a]:min-h-11 sm:[&_a]:min-h-10">
          <LoanStatus loan={loan} />
          {loan.state ? <DelinquencyBadge state={loan.state} /> : null}
        </div>
      </div>
      <dl className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
        {fields.map(([label, value]) => (
          <div key={label} className="min-w-0 text-sm">
            <dt className="text-text-muted">{label}</dt>
            <dd className="font-medium [&_span]:whitespace-normal">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="space-y-1">
        <div className="flex justify-between gap-2 text-sm">
          <span>Contractual repayment progress</span>
          <strong>{progress}%</strong>
        </div>
        <progress
          aria-label="Contractual repayment progress"
          max={100}
          value={progress}
          className="accent-accent h-2 w-full"
        />
      </div>
      <div className="flex flex-wrap gap-2 [&_a]:min-h-11 sm:[&_a]:min-h-10">
        <ActionLink href={href}>View Loan Details</ActionLink>
        {canSeeSchedule ? (
          <ActionLink href={`${href}#schedule-heading`} variant="secondary">
            View Repayment Schedule
          </ActionLink>
        ) : null}
      </div>
    </Card>
  );
}

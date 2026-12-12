import { ClientMetrics } from '@/components/clients/client-metrics';
import { ExportActions } from '@/components/reports/export-actions';
import { ReportEmpty } from '@/components/reports/report-empty';
import { ReportFilters } from '@/components/reports/report-filters';
import { ReportPagination } from '@/components/reports/report-pagination';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { DataTable, TableCell, TableHead, TableRow } from '@/components/ui/data-table';
import { DateValue } from '@/components/ui/data-value';
import { Money } from '@/components/ui/money';
import { RowLink } from '@/components/ui/row-link';
import { ROUTES } from '@/config/app';
import { contextCan } from '@/lib/auth/context';
import { RateLimitedError } from '@/lib/auth/guard';
import { guardClientDetail } from '@/lib/clients/detail-context';
import type { ClientDetailParams } from '@/lib/clients/detail-routes';
import { getCompanyBranding } from '@/lib/data/company';
import { getCollectionReport } from '@/lib/data/reports';
import { formatBusinessDate } from '@/lib/domain/datetime';
import {
  paymentMethodLabel,
  PAYMENT_STATUSES,
  PAYMENT_STATUS_LABELS,
} from '@/lib/domain/payment';
import { describeRange } from '@/lib/domain/reporting';
import {
  exportQuery,
  parsePaymentMethod,
  parsePaymentStatus,
  parseUuid,
  resolveReportRange,
  singleParam,
  type ParamRecord,
} from '@/lib/reports/filters';
import { REPORTS } from '@/lib/reports/registry';
import { checkActorRateLimit } from '@/lib/security/rate-limit';

export const metadata = { title: 'Client Payments' };

export default async function PaymentsPage({
  params,
  searchParams,
}: {
  readonly params: ClientDetailParams;
  readonly searchParams: Promise<ParamRecord>;
}) {
  const { clientId } = await params;
  const { context } = await guardClientDetail(clientId, 'payments');
  const limit = await checkActorRateLimit('reports.read', context.profileId);
  if (!limit.allowed) throw new RateLimitedError(limit.message, limit.retryAfterSeconds);
  const [filters, { branding }] = await Promise.all([searchParams, getCompanyBranding()]);
  const { range, period, error } = resolveReportRange(filters, branding.timezone, 'year');
  const base = { range, timeZone: branding.timezone, clientId, strict: true };
  const method = parsePaymentMethod(filters);
  const status = parsePaymentStatus(filters);
  const loanId = parseUuid(filters, 'loanId');
  const search = singleParam(filters, 'query');

  const [report, unfiltered] = await Promise.all([
    getCollectionReport({
      ...base,
      method,
      status,
      loanId,
      query: search,
      page: singleParam(filters, 'page'),
    }),
    method || status || loanId || search
      ? getCollectionReport({ ...base, pageSize: 1 })
      : null,
  ]);
  const options = unfiltered ?? report;
  const methodLabels = Object.fromEntries(
    options.methods.map((channel) => [channel.code, channel.name]),
  );
  const loanOptions = new Map(
    options.exportRows.map((row) => [row.loanId, row.loanNumber ?? row.loanId]),
  );
  const lastPayment = report.exportRows.find((row) => row.isEffective);
  const canExport = REPORTS.collections.needs.every((permission) =>
    contextCan(context, permission),
  );
  const filterQuery = exportQuery(
    {
      ...filters,
      period,
      clientId,
      ...(error ? { period: 'custom', from: range.from, to: range.to } : {}),
    },
    REPORTS.collections.filterKeys,
  );
  const rangeLabel = describeRange(range, formatBusinessDate);

  return (
    <section aria-labelledby="client-payments-heading" className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="client-payments-heading" className="text-xl font-bold">
            Payment History
          </h2>
          <p className="text-text-muted text-sm">
            {rangeLabel}. Repayment totals exclude reversals.
          </p>
        </div>
        {canExport && !report.truncated ? (
          <div className="flex flex-wrap gap-2 [&_a]:min-h-11 sm:[&_a]:min-h-10">
            <ExportActions report="collections" filterQuery={filterQuery} />
          </div>
        ) : null}
      </div>

      {error ? (
        <Alert tone="warning">
          {error} Showing {rangeLabel}.
        </Alert>
      ) : null}
      {report.truncated ? (
        <Alert tone="warning">
          Narrow the date range or filters to see complete totals and export the results.
        </Alert>
      ) : (
        <ClientMetrics
          items={[
            {
              label: 'Total repayments',
              value: <Money amount={report.totals.collected} />,
            },
            {
              label: 'Principal repaid',
              value: <Money amount={report.totals.principalCollected} />,
            },
            {
              label: 'Interest repaid',
              value: <Money amount={report.totals.interestCollected} />,
            },
            {
              label: 'Penalties repaid',
              value: <Money amount={report.totals.penaltyCollected} />,
            },
            { label: 'Recorded payments', value: report.matchedRows },
            {
              label: 'Last repayment in results',
              value: (
                <DateValue
                  value={lastPayment?.businessDate}
                  placeholder="No posted repayments"
                />
              ),
            },
          ]}
        />
      )}

      <ReportFilters
        key={JSON.stringify(filters)}
        defaultPeriod="year"
        filters={[
          { kind: 'period' },
          {
            kind: 'search',
            name: 'query',
            label: 'Search payments',
            placeholder: 'Receipt or reference',
          },
          {
            kind: 'select',
            name: 'loanId',
            label: 'Loan',
            options: Array.from(loanOptions, ([value, label]) => ({ value, label })),
          },
          {
            kind: 'select',
            name: 'method',
            label: 'Payment method',
            options: options.methods.map(({ code, name }) => ({
              value: code,
              label: name,
            })),
          },
          {
            kind: 'select',
            name: 'paymentStatus',
            label: 'Payment status',
            options: PAYMENT_STATUSES.map((value) => ({
              value,
              label: PAYMENT_STATUS_LABELS[value],
            })),
          },
        ]}
        resultSummary={`${report.matchedRows} matching payments`}
      />

      {report.page.rows.length ? (
        <DataTable caption="Client payment register">
          <thead>
            <TableRow>
              <TableHead width="ref">Receipt number</TableHead>
              <TableHead width="date">Payment date</TableHead>
              <TableHead width="ref">Loan</TableHead>
              <TableHead width="status">Method</TableHead>
              <TableHead width="ref">Transaction reference</TableHead>
              <TableHead align="numeric" width="money">
                Principal
              </TableHead>
              <TableHead align="numeric" width="money">
                Interest
              </TableHead>
              <TableHead align="numeric" width="money">
                Total amount
              </TableHead>
              <TableHead width="name">Recorded by</TableHead>
              <TableHead width="status">Status</TableHead>
              <TableHead width="actions">Actions</TableHead>
            </TableRow>
          </thead>
          <tbody>
            {report.page.rows.map((row) => {
              const href = `${ROUTES.payments}/${row.paymentId}`;
              return (
                <TableRow key={row.paymentId}>
                  <TableCell className="font-mono">{row.paymentNumber}</TableCell>
                  <TableCell>
                    <DateValue value={row.businessDate} />
                  </TableCell>
                  <TableCell>{row.loanNumber ?? '—'}</TableCell>
                  <TableCell>
                    {paymentMethodLabel(row.paymentMethod, methodLabels)}
                  </TableCell>
                  <TableCell>{row.externalReference ?? '—'}</TableCell>
                  <TableCell align="numeric">
                    <Money amount={row.principalCollected} />
                  </TableCell>
                  <TableCell align="numeric">
                    <Money amount={row.interestCollected} />
                  </TableCell>
                  <TableCell align="numeric">
                    <Money amount={row.amount} />
                  </TableCell>
                  <TableCell>{row.recordedByLabel}</TableCell>
                  <TableCell>
                    <Badge tone={row.isEffective ? 'success' : 'warning'}>
                      {row.isEffective ? 'Posted' : 'Reversed'}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-3">
                      <RowLink
                        href={href}
                        aria-label={`View payment ${row.paymentNumber}`}
                      >
                        View
                      </RowLink>
                      <RowLink
                        href={`${href}#receipt`}
                        aria-label={`View receipt ${row.paymentNumber}`}
                      >
                        Receipt
                      </RowLink>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </tbody>
        </DataTable>
      ) : (
        <ReportEmpty
          title="No payments found"
          description="No payments match this client and the selected filters."
        />
      )}
      <ReportPagination
        page={report.page.page}
        hasMore={report.page.hasMore}
        rowsShown={report.page.rows.length}
      />
    </section>
  );
}

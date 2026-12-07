import Link from 'next/link';

import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { ReportEmpty } from '@/components/reports/report-empty';
import { ReportTable, type ReportColumn } from '@/components/reports/report-table';
import { StatCard, StatGrid } from '@/components/reports/stat-card';
import { Money } from '@/components/ui/money';
import { ROUTES } from '@/config/app';
import { formatBusinessDate, formatInstant, toBusinessDate } from '@/lib/domain/datetime';
import { formatUgx, toUgx } from '@/lib/domain/money';
import { paymentMethodLabel, type PaymentMethodLabels } from '@/lib/domain/payment';
import { MAX_EXPORT_ROWS } from '@/lib/domain/reporting';
import type { CollectionReport, DayTotals } from '@/lib/data/reports';
import { DateValue } from '@/components/ui/data-value';
import { MagnitudeChart } from '@/components/charts/magnitude-chart';
import type { ReactNode } from 'react';

/**
 * The collection report: the payments, the totals and the breakdowns.
 *
 * ## Why the totals and the table cannot disagree
 *
 * They are derived from the same array. The data layer runs one query for the
 * whole filtered set, sums it, groups it by day, week and month, and slices the
 * page out of it — so the summary cards, the three breakdown tables, the row
 * list and the CSV are four renderings of one result rather than four queries
 * that happen to share a filter. Parity is structural, not something a test
 * has to keep catching.
 *
 * ## Reversed payments: listed, never counted
 *
 * Every reversal stays in the table with its amount struck through and a
 * reason. The totals sum `effectiveAmount`, which the database sets to zero
 * once a payment is withdrawn, so no total includes money the business gave
 * back. Hiding the row would make a reversal look like a payment that never
 * happened; counting it would make withdrawn money look collected.
 *
 * ## The gross figure is labelled as what it is
 *
 * `grossAmount` appears only when something in the range was reversed, and it
 * is named "recorded, including reversed" rather than anything that could be
 * mistaken for takings.
 */
export function CollectionReportView({
  report,
  timeZone,
  methodLabels,
}: {
  readonly report: CollectionReport;
  readonly timeZone: string;
  /**
   * Display names for the payment channels, from the register. Phase 7, F17:
   * a method is a code whose name is data, so a screen that named it from a
   * map compiled into this file would show a code for a channel registered
   * after the release. Optional, because `paymentMethodLabel` falls back to
   * the four historical names and then to the code made readable.
   */
  readonly methodLabels?: PaymentMethodLabels;
}) {
  const { totals } = report;

  const columns: readonly ReportColumn<CollectionReport['page']['rows'][number]>[] = [
    {
      key: 'payment',
      header: 'Payment',
      primary: true,
      cell: (row) => (
        <Link
          href={`${ROUTES.payments}/${row.paymentId}`}
          className="text-brand-700 font-mono hover:underline"
        >
          {row.paymentNumber}
        </Link>
      ),
    },
    {
      key: 'when',
      header: 'Received',
      cell: (row) => formatInstant(row.receivedAt, { timeZone }),
    },
    {
      key: 'client',
      header: 'Client',
      cell: (row) => (
        <Link
          href={`${ROUTES.clients}/${row.clientId}`}
          className="text-brand-700 hover:underline"
        >
          {/* The name recorded on the receipt, so the report and the receipt
              cannot disagree about who paid. */}
          {row.clientNameAtPayment}
        </Link>
      ),
    },
    {
      key: 'loan',
      header: 'Loan',
      cell: (row) =>
        row.loanNumber === null ? (
          '—'
        ) : (
          <Link
            href={`${ROUTES.loans}/${row.loanId}`}
            className="text-brand-700 font-mono hover:underline"
          >
            {row.loanNumber}
          </Link>
        ),
    },
    {
      key: 'amount',
      header: 'Amount',
      numeric: true,
      cell: (row) => (
        <Money amount={row.amount} variant="bare" struck={!row.isEffective} />
      ),
    },
    {
      key: 'method',
      header: 'Method',
      cell: (row) => paymentMethodLabel(row.paymentMethod, methodLabels),
    },
    {
      key: 'by',
      header: 'Recorded by',
      hideOnMobile: true,
      cell: (row) => row.recordedByLabel,
    },
    {
      key: 'status',
      header: 'Status',
      cell: (row) =>
        row.isEffective ? (
          <Badge tone="success">Posted</Badge>
        ) : (
          <span className="flex min-w-0 flex-col gap-1">
            <Badge tone="danger">Reversed</Badge>
            {row.reversalReason === null ? null : (
              <span className="text-text-muted text-xs break-words">
                {row.reversalReason}
              </span>
            )}
          </span>
        ),
    },
  ];

  return (
    <div className="min-w-0 space-y-5">
      {report.truncated ? (
        <Alert tone="warning" title="Too many payments for one report">
          This range matches more than {String(MAX_EXPORT_ROWS)} payments, so the totals
          below would describe only part of it. Narrow the dates or add a filter, and the
          figures will be complete again.
        </Alert>
      ) : null}

      <StatGrid>
        <StatCard
          label="Collected"
          value={<Money amount={totals.collected} />}
          secondary={`${String(totals.paymentCount)} ${totals.paymentCount === 1 ? 'payment' : 'payments'}`}
          metric="total_collected"
          tone="success"
        />
        {/* One tile per channel the report covers, from `report.methods` —
            the register's active channels, plus any retired channel the range
            still contains. Phase 7, F17: four tiles named Cash, MTN, Airtel
            and Bank were four decisions taken at compile time, so a fifth
            channel collected money that no figure on this screen admitted to.

            `definition` rather than `metric`: the shared metric table is keyed
            by a fixed union, and a channel registered after this release has
            no key in it. The sentence is built from the channel's own name and
            still says the one thing that matters — this is money received,
            not a balance. */}
        {report.methods.map((method) => (
          <StatCard
            key={method.code}
            label={`${method.name} received`}
            value={<Money amount={totals.byMethod[method.code] ?? toUgx(0)} />}
            secondary={`${String(totals.countByMethod[method.code] ?? 0)} payments`}
            definition={`Payments in this range received by ${method.name}. Money that came in by that channel — not what the drawer, the line or the account now holds, which the cash position answers.`}
          />
        ))}
      </StatGrid>

      <StatGrid>
        <StatCard
          label="Principal collected"
          value={<Money amount={totals.principalCollected} />}
          metric="principal_collected"
        />
        <StatCard
          label="Interest collected"
          value={<Money amount={totals.interestCollected} />}
          metric="interest_collected"
        />
        <StatCard
          label="Penalty collected"
          value={<Money amount={totals.penaltyCollected} />}
          metric="penalty_collected"
        />
        {totals.reversedCount > 0 ? (
          <StatCard
            label="Reversed"
            value={<Money amount={totals.reversedAmount} />}
            secondary={`${String(totals.reversedCount)} withdrawn · ${formatUgx(totals.grossAmount)} recorded, including reversed`}
            definition="Payments recorded in this range and since withdrawn. Excluded from every collection total above."
            tone="danger"
          />
        ) : null}
      </StatGrid>

      <p className="text-text-muted text-sm">
        {methodList(report.methods)} add up to the collected total, because every payment
        has exactly one method. Principal, interest and penalty collected also add up to
        it, because every shilling received is applied to one of the three.
      </p>

      {report.byDay.length > 1 ? (
        <section className="border-border bg-surface min-w-0 rounded-lg border p-4 sm:p-5">
          {/* The same `report.byDay` rows the table below renders, drawn to
              scale. Nothing is summed here: a chart that computed its own
              totals could disagree with the table beside it, and the table is
              the authority. */}
          <MagnitudeChart
            title="Collected, by day"
            caption="Money received each day over the selected range, as recorded. Reversed payments are excluded."
            valueHeading="Collected"
            format="money"
            rows={report.byDay.map((row) => ({
              label: formatBusinessDate(toBusinessDate(row.key)),
              value: row.collected,
              note: `${String(row.paymentCount)} ${row.paymentCount === 1 ? 'payment' : 'payments'}`,
            }))}
          />
        </section>
      ) : null}

      {report.byDay.length > 1 ? (
        <Breakdown
          title="By day"
          rows={report.byDay}
          methods={report.methods}
          label={(key) => <DateValue value={key} />}
        />
      ) : null}

      {report.byWeek.length > 1 ? (
        <Breakdown
          title="By week"
          rows={report.byWeek}
          methods={report.methods}
          label={(key) =>
            `Week of ${formatBusinessDate(key as Parameters<typeof formatBusinessDate>[0])}`
          }
        />
      ) : null}

      {report.byMonth.length > 1 ? (
        <Breakdown
          title="By month"
          rows={report.byMonth}
          methods={report.methods}
          label={(key) => monthLabel(key)}
        />
      ) : null}

      <section aria-labelledby="payments-heading" className="min-w-0 space-y-3">
        <h2 id="payments-heading" className="text-base">
          Payments
        </h2>

        {report.page.rows.length === 0 ? (
          <ReportEmpty
            title="No payments in this range"
            description="Nothing was recorded between these dates with the filters you chose. Try a wider range."
          />
        ) : (
          <ReportTable
            columns={columns}
            rows={report.page.rows}
            rowKey={(row) => row.paymentId}
            caption="Payments received, with the client, loan, amount, method, who recorded it and its status"
            rowTone={(row) => (row.isEffective ? undefined : 'muted')}
          />
        )}
      </section>
    </div>
  );
}

/**
 * "Cash, MTN Mobile Money and Bank transfer", from the register's own names.
 *
 * Phase 7, F17: the sentence under the summary tiles used to name three
 * channels because three were compiled in. It now names whichever the report
 * covers, so it cannot promise a parity it is not showing.
 */
function methodList(methods: readonly { readonly name: string }[]): string {
  const names = methods.map((method) => method.name);
  const last = names.pop();

  if (last === undefined) return 'The method figures';
  if (names.length === 0) return last;

  return `${names.join(', ')} and ${last}`;
}

function monthLabel(key: string): string {
  const [year, month] = key.split('-');
  const date = new Date(Date.UTC(Number(year ?? '1970'), Number(month ?? '1') - 1, 1));
  return new Intl.DateTimeFormat('en-UG', {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

/**
 * A day, week or month breakdown.
 *
 * Shown only when there is more than one bucket: a single-day report whose
 * "by day" table repeats the summary card is noise, and noise on a financial
 * screen makes the real figures harder to find.
 */
function Breakdown({
  title,
  rows,
  methods,
  label,
}: {
  readonly title: string;
  readonly rows: readonly DayTotals[];
  /**
   * The channels this report covers, in the register's order. Phase 7, F17:
   * the method split is as wide as the business's own list of channels, so
   * these columns are generated rather than written out.
   */
  readonly methods: readonly { readonly code: string; readonly name: string }[];
  readonly label: (key: string) => ReactNode;
}) {
  const columns: readonly ReportColumn<DayTotals>[] = [
    { key: 'when', header: title, primary: true, cell: (row) => label(row.key) },
    {
      key: 'collected',
      header: 'Collected',
      numeric: true,
      cell: (row) => formatUgx(row.collected, { withCurrency: false }),
    },
    {
      key: 'count',
      header: 'Payments',
      numeric: true,
      cell: (row) => String(row.paymentCount),
    },
    // One column per channel, in the register's order. A bucket with no
    // payment on a channel reads zero rather than being absent, so the method
    // columns of a row add up to its `collected` by construction.
    ...methods.map((method, index) => ({
      key: `method:${method.code}`,
      header: method.name,
      numeric: true,
      // Two method columns beside the date, the total and the count is what a
      // phone holds. A business with six channels would otherwise push the
      // figures that matter off the card; the wider layouts carry all of
      // them, and the register below breaks every payment down.
      hideOnMobile: index >= 2,
      cell: (row: DayTotals) =>
        formatUgx(row.byMethod[method.code] ?? toUgx(0), { withCurrency: false }),
    })),
    {
      key: 'reversed',
      header: 'Reversed',
      numeric: true,
      hideOnMobile: true,
      cell: (row) =>
        row.reversedCount === 0
          ? '—'
          : formatUgx(row.reversedAmount, { withCurrency: false }),
    },
  ];

  return (
    <section className="min-w-0 space-y-3">
      <h2 className="text-base">{title}</h2>
      <ReportTable
        columns={columns}
        rows={rows}
        rowKey={(row) => row.key}
        caption={`Collections ${title.toLowerCase()}, with the method split`}
      />
    </section>
  );
}

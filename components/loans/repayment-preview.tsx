'use client';

import { useMemo, useState } from 'react';

import { DataTable, TableCell, TableHead, TableRow } from '@/components/ui/data-table';
import { Money } from '@/components/ui/money';
import { formatCalendarDate } from '@/lib/domain/client';
import { toUgx } from '@/lib/domain/money';

/**
 * One projected collection, as this component needs it.
 *
 * Deliberately a structural subset of both `ScheduledInstallment` (the
 * projection) and `LoanInstallment` (the stored schedule), so the same table
 * shows what a borrower *will* be asked for and what they *are* being asked
 * for, without two implementations that could disagree about how a collection
 * is displayed.
 */
export interface PreviewInstallment {
  readonly installmentNumber: number;
  readonly dueDate: string;
  readonly expectedAmount: number;
}

/**
 * The collections, a month at a time.
 *
 * ## Why a month at a time
 *
 * A daily loan over three months is ninety rows. Printed whole, the only
 * thing a reader can tell from it is that it is long; the questions they
 * actually have — *how much a day, from when, and how much falls in January*
 * — are answered by a month, and the month is the unit the borrower thinks in
 * because it is the unit the contract is written in.
 *
 * So: one month at a time, with the standard collection and the month's own
 * total stated above the rows, and a control to move between them. Every
 * installment stays in the document for the month on screen; nothing is
 * paginated away inside a month, because a reader checking a date needs to
 * find it.
 *
 * ## Projection or contract
 *
 * `provisional` is the difference between "this is what we will collect" and
 * "this is what we are collecting", and it is not cosmetic: before
 * disbursement the dates are anchored on a *proposed* date that frequently
 * moves. The component says so rather than letting a reader quote a date to a
 * borrower that the schedule will not honour.
 */
export function RepaymentPreview({
  installments,
  standardInstallment,
  provisional,
  frequencyLabel,
  today,
}: {
  readonly installments: readonly PreviewInstallment[];
  /** The one figure a collector asks for, where the schedule has one. */
  readonly standardInstallment: number | null;
  readonly provisional: boolean;
  readonly frequencyLabel: string;
  /** The business day, so an elapsed collection can be marked. Optional. */
  readonly today?: string;
}) {
  const months = useMemo(() => groupByMonth(installments), [installments]);
  const [index, setIndex] = useState(0);

  if (installments.length === 0) return null;

  const current = months[Math.min(index, months.length - 1)];

  if (current === undefined) return null;

  return (
    <section
      aria-labelledby="repayment-preview-heading"
      className="border-border bg-surface min-w-0 space-y-3 rounded-xl border p-4 shadow-xs sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2
            id="repayment-preview-heading"
            className="text-text text-base font-semibold"
          >
            {provisional ? 'Repayment schedule preview' : 'Collection schedule'}
          </h2>
          <p className="text-text-muted mt-0.5 text-sm">
            {installments.length} {frequencyLabel.toLowerCase()}{' '}
            {installments.length === 1 ? 'installment' : 'installments'}
            {standardInstallment === null ? (
              ''
            ) : (
              <>
                {' of '}
                <span className="text-text font-semibold">
                  <Money amount={toUgx(standardInstallment)} />
                </span>
              </>
            )}
          </p>
        </div>

        {months.length > 1 ? (
          <label className="min-w-0 shrink-0 text-sm">
            <span className="sr-only">Month</span>
            <select
              value={String(index)}
              onChange={(event) => {
                setIndex(Number(event.target.value));
              }}
              className="border-border bg-surface text-text focus-visible:outline-accent min-h-11 rounded-lg border px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              {months.map((month, position) => (
                <option key={month.key} value={String(position)}>
                  {month.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      {/* Phones: one card per collection. Three columns at 320px is a table
          read by dragging sideways, which is how a date gets misread. */}
      <ul className="min-w-0 space-y-2 sm:hidden">
        {current.installments.map((installment) => (
          <li
            key={installment.installmentNumber}
            className="border-border bg-surface flex min-w-0 items-baseline justify-between gap-2 rounded-lg border p-3"
          >
            <span className="text-text min-w-0 text-sm">
              <span className="text-text-muted">{installment.installmentNumber}. </span>
              {formatCalendarDate(installment.dueDate)}
            </span>
            <span className="text-text shrink-0 font-semibold">
              <Money amount={toUgx(installment.expectedAmount)} />
            </span>
          </li>
        ))}
        <li className="border-border bg-surface-sunken flex min-w-0 items-baseline justify-between gap-2 rounded-lg border p-3">
          <span className="text-text text-sm font-medium">{current.label} total</span>
          <span className="text-text shrink-0 font-semibold">
            <Money amount={toUgx(current.total)} />
          </span>
        </li>
      </ul>

      <div className="hidden min-w-0 sm:block">
        <DataTable
          caption={`${
            provisional ? 'Projected collections' : 'Scheduled collections'
          } for ${current.label}`}
          density="compact"
          stickyHeader
          maxHeight="26rem"
        >
          <thead>
            <tr>
              <TableHead width="count">Installment</TableHead>
              <TableHead width="date">
                {provisional ? 'Projected due date' : 'Due date'}
              </TableHead>
              <TableHead width="money" align="numeric">
                Amount
              </TableHead>
            </tr>
          </thead>
          <tbody>
            {current.installments.map((installment) => {
              const elapsed = today !== undefined && installment.dueDate < today;

              return (
                <TableRow key={installment.installmentNumber}>
                  <TableCell header width="count" className="text-text-muted font-normal">
                    {installment.installmentNumber}
                  </TableCell>
                  <TableCell
                    width="date"
                    className={elapsed ? 'text-text-muted' : 'text-text'}
                  >
                    {formatCalendarDate(installment.dueDate)}
                  </TableCell>
                  <TableCell
                    width="money"
                    align="numeric"
                    className={elapsed ? 'text-text-muted' : 'text-text'}
                  >
                    <Money amount={toUgx(installment.expectedAmount)} />
                  </TableCell>
                </TableRow>
              );
            })}
            <TableRow>
              <TableCell header width="count" className="text-text">
                <span className="sr-only">Total for </span>
              </TableCell>
              <TableCell width="date" className="text-text font-medium">
                {current.label} total
              </TableCell>
              <TableCell
                width="money"
                align="numeric"
                className="text-text font-semibold"
              >
                <Money amount={toUgx(current.total)} />
              </TableCell>
            </TableRow>
          </tbody>
        </DataTable>
      </div>

      {provisional ? (
        <p className="text-text-muted bg-surface-sunken rounded-lg px-3 py-2 text-xs">
          Final installment dates are confirmed on disbursement, from the day the money
          reaches the borrower.
        </p>
      ) : null}
    </section>
  );
}

interface PreviewMonth {
  readonly key: string;
  readonly label: string;
  readonly total: number;
  readonly installments: readonly PreviewInstallment[];
}

/**
 * Group by calendar month, in date order.
 *
 * The key is the ISO prefix rather than the formatted label: two months in
 * different years can format identically under a short locale format, and
 * collapsing December 2026 into December 2027 would be a silent, plausible
 * wrong answer.
 */
function groupByMonth(
  installments: readonly PreviewInstallment[],
): readonly PreviewMonth[] {
  const order: string[] = [];
  const buckets = new Map<string, PreviewInstallment[]>();

  for (const installment of installments) {
    const key = installment.dueDate.slice(0, 7);
    const bucket = buckets.get(key);

    if (bucket === undefined) {
      order.push(key);
      buckets.set(key, [installment]);
    } else {
      bucket.push(installment);
    }
  }

  return order.map((key) => {
    const rows = buckets.get(key) ?? [];
    return {
      key,
      label: monthLabel(key),
      total: rows.reduce((sum, row) => sum + row.expectedAmount, 0),
      installments: rows,
    };
  });
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

/**
 * `2026-12` as `December 2026`.
 *
 * Formatted from the parts rather than through `Date`, which would read the
 * string as UTC midnight and, in a timezone behind UTC, name the month
 * before.
 */
function monthLabel(key: string): string {
  const [year, month] = key.split('-');
  const name = MONTH_NAMES[Number(month) - 1];

  return name === undefined || year === undefined ? key : `${name} ${year}`;
}

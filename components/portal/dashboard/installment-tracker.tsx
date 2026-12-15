'use client';

import { useState } from 'react';
import { Check } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Money } from '@/components/ui/money';
import { DateValue } from '@/components/ui/data-value';
import type {
  DashboardInstallment,
  InstallmentStatus,
} from '@/lib/domain/portal-dashboard';
import { cn } from '@/lib/utils/cn';

/**
 * The visual repayment tracker — the authorization's §E.
 *
 * ## It is the real schedule, however long that is
 *
 * One cell per stored collection, read from `loan_installment_coverage`. A
 * daily loan over two months has sixty cells and a weekly one over a year has
 * fifty-two; neither number is written down anywhere in this component, and
 * there is no assumption that a plan has thirty collections or that every loan
 * has the same count. The grid wraps.
 *
 * ## Five states, each stated three ways
 *
 * Colour, shape and words. A paid cell is green *and* carries a tick; a
 * part-paid one is amber *and* carries a half-filled corner; an overdue one is
 * red *and* the panel beneath names it. Colour alone would fail a colour-blind
 * borrower and every printout, and this is the screen where "which of these
 * have I missed" is the whole question.
 *
 * ## Why this is a client component when the rest of the dashboard is not
 *
 * §E requires each collection to be inspectable — its date, what was
 * scheduled, what was paid, what is left and its state. Doing that with a
 * `title` attribute would exclude touch, which is most of this portal's
 * traffic; doing it with a link per cell would be sixty navigations. So a cell
 * is a button and the detail opens in a panel below the grid, which is
 * reachable by thumb, by keyboard and by screen reader.
 *
 * The figures are already decided before they reach the browser. No amount is
 * computed here, and the selection holds an index rather than a copy of the
 * row, so what the panel shows is always the row the server sent.
 *
 * ## Grouped by loan
 *
 * A borrower with two loans has two plans, not one longer one. Merging them
 * would put two different collections on the same cell position and make the
 * tracker unreadable for exactly the people most likely to be behind.
 */
export function InstallmentTracker({
  installments,
}: {
  readonly installments: readonly DashboardInstallment[];
}) {
  const [selected, setSelected] = useState<string | null>(null);

  if (installments.length === 0) return null;

  // Grouped in one pass, preserving the due-date order the server sorted into.
  const byLoan = new Map<string, DashboardInstallment[]>();
  for (const installment of installments) {
    const bucket = byLoan.get(installment.loanNumber);
    if (bucket === undefined) byLoan.set(installment.loanNumber, [installment]);
    else bucket.push(installment);
  }

  const chosen =
    selected === null
      ? null
      : (installments.find((installment) => keyOf(installment) === selected) ?? null);

  return (
    <Card className="min-w-0">
      <h2 className="t-card-title text-text">Your collections, one square each</h2>
      <p className="text-text-muted mt-1 text-xs">
        Tap a square to see that collection&rsquo;s date, what was due on it, what you
        paid and what is left.
      </p>

      <div className="mt-3 space-y-4">
        {[...byLoan.entries()].map(([loanNumber, rows]) => (
          <div key={loanNumber} className="min-w-0">
            {byLoan.size > 1 ? (
              <p className="text-text-muted mb-1.5 text-xs font-semibold">
                Loan <span className="font-mono">{loanNumber}</span>
              </p>
            ) : null}
            {/* `flex-wrap` rather than a fixed-column grid: the number of
                collections is whatever the plan says, and a grid with a
                column count would either clip a long plan or leave a short
                one stranded in one corner. */}
            <ul className="flex min-w-0 flex-wrap gap-1.5">
              {rows.map((installment) => (
                <li key={keyOf(installment)}>
                  <TrackerCell
                    installment={installment}
                    selected={selected === keyOf(installment)}
                    onSelect={() => {
                      setSelected(
                        selected === keyOf(installment) ? null : keyOf(installment),
                      );
                    }}
                  />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {/* The detail panel. `aria-live` so a screen-reader user who activates a
          cell hears what it says without hunting for where it appeared. */}
      <div aria-live="polite" className="min-w-0">
        {chosen === null ? null : (
          <div className="border-border bg-surface-sunken mt-3 min-w-0 rounded-lg border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-text min-w-0 text-sm font-bold">
                Collection {chosen.installmentNumber}
                {byLoan.size > 1 ? (
                  <span className="text-text-muted font-normal">
                    {' '}
                    on loan <span className="font-mono">{chosen.loanNumber}</span>
                  </span>
                ) : null}
              </p>
              <StatusBadge status={chosen.status} partiallyPaid={chosen.partiallyPaid} />
            </div>
            <dl className="mt-2 grid min-w-0 grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
              <div className="min-w-0">
                <dt className="text-text-muted text-[11px]">Date due</dt>
                <dd className="text-text text-sm font-semibold">
                  <DateValue value={chosen.dueDate} />
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-text-muted text-[11px]">Scheduled</dt>
                <dd className="text-text text-sm font-semibold">
                  <Money amount={chosen.scheduledAmount} />
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-text-muted text-[11px]">Paid</dt>
                <dd className="text-success text-sm font-semibold">
                  <Money amount={chosen.paidAmount} />
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-text-muted text-[11px]">Still to pay</dt>
                <dd className="text-text text-sm font-semibold">
                  <Money amount={chosen.remainingAmount} />
                </dd>
              </div>
            </dl>
          </div>
        )}
      </div>

      <Legend />
    </Card>
  );
}

/** A stable key: a collection is identified by its loan and its number. */
function keyOf(installment: DashboardInstallment): string {
  return `${installment.loanId}:${String(installment.installmentNumber)}`;
}

const CELL: Readonly<Record<InstallmentStatus, string>> = {
  paid: 'bg-success-surface border-success/45 text-success',
  due_today: 'bg-warning-surface border-warning/55 text-warning',
  partially_paid: 'bg-warning-surface border-warning/45 text-warning',
  overdue: 'bg-danger-surface border-danger/50 text-danger',
  upcoming: 'bg-surface-sunken border-border text-text-muted',
};

const WORDS: Readonly<Record<InstallmentStatus, string>> = {
  paid: 'paid in full',
  due_today: 'due today',
  partially_paid: 'partly paid',
  overdue: 'overdue',
  upcoming: 'not yet due',
};

function TrackerCell({
  installment,
  selected,
  onSelect,
}: {
  readonly installment: DashboardInstallment;
  readonly selected: boolean;
  readonly onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      data-installment-status={installment.status}
      className={cn(
        // 36px, which is a comfortable thumb target at this density and still
        // lets a sixty-collection plan fit on a 360px phone in eight rows.
        'relative flex size-9 items-center justify-center rounded-md border text-[11px] font-bold tabular-nums transition-[outline,transform]',
        'focus-visible:ring-accent focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:outline-none',
        CELL[installment.status],
        selected ? 'ring-accent ring-2 ring-offset-1' : undefined,
      )}
    >
      {installment.status === 'paid' ? (
        <Check aria-hidden="true" className="size-4" strokeWidth={3} />
      ) : (
        <span aria-hidden="true">{installment.installmentNumber}</span>
      )}

      {/* The partial marker: a filled corner, so "some of this was paid" is
          legible without colour and survives a black-and-white printout. */}
      {installment.partiallyPaid ? (
        <span
          aria-hidden="true"
          className="bg-warning absolute right-0.5 bottom-0.5 size-1.5 rounded-full"
        />
      ) : null}

      <span className="sr-only">
        Collection {installment.installmentNumber}, {WORDS[installment.status]}
        {installment.partiallyPaid && installment.status !== 'partially_paid'
          ? ', part paid'
          : ''}
        . Show details.
      </span>
    </button>
  );
}

function StatusBadge({
  status,
  partiallyPaid,
}: {
  readonly status: InstallmentStatus;
  readonly partiallyPaid: boolean;
}) {
  const tone =
    status === 'paid'
      ? 'success'
      : status === 'overdue'
        ? 'danger'
        : status === 'upcoming'
          ? 'neutral'
          : 'warning';

  return (
    <Badge tone={tone}>
      {WORDS[status]}
      {partiallyPaid && status !== 'partially_paid' ? ' · part paid' : ''}
    </Badge>
  );
}

/**
 * What the colours mean, spelled out.
 *
 * Not optional. A legend is the only thing that makes a colour-coded grid
 * readable to somebody who has not been told the scheme, and this grid is the
 * first thing a new customer meets.
 */
function Legend() {
  const entries: readonly {
    readonly status: InstallmentStatus;
    readonly text: string;
  }[] = [
    { status: 'paid', text: 'Paid in full' },
    { status: 'due_today', text: 'Due today' },
    { status: 'partially_paid', text: 'Part paid' },
    { status: 'overdue', text: 'Overdue' },
    { status: 'upcoming', text: 'Not yet due' },
  ];

  return (
    <ul className="border-border/70 mt-3 flex min-w-0 flex-wrap gap-x-4 gap-y-1.5 border-t pt-3">
      {entries.map((entry) => (
        <li
          key={entry.status}
          className="text-text-muted flex items-center gap-1.5 text-[11px]"
        >
          <span
            aria-hidden="true"
            className={cn('size-3 shrink-0 rounded border', CELL[entry.status])}
          />
          {entry.text}
        </li>
      ))}
    </ul>
  );
}

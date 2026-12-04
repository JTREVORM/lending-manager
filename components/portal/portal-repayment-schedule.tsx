import Link from 'next/link';

import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { DataTable, TableCell, TableHead, TableRow } from '@/components/ui/data-table';
import { Money } from '@/components/ui/money';
import { DateValue } from '@/components/ui/data-value';
import { ROUTES } from '@/config/app';
import type { BusinessDate } from '@/lib/domain/datetime';
import type { StatementScheduleRow } from '@/lib/data/reports';

/**
 * One loan's collection plan, as the borrower reads it — Polytos Phase 3, §7.
 *
 * ## Every row says three things, because the question has three parts
 *
 * What was due, what has been paid towards it, and what is left on it. A plan
 * showing only the agreed amounts cannot tell a borrower which collections
 * they have met, and a plan showing only balances cannot tell them what was
 * agreed. All three come from `loan_installment_coverage`, which joins the
 * stored installment to the payments actually allocated against it — so no
 * figure here is computed while rendering.
 *
 * ## Which rows are marked, and against what date
 *
 * A row is marked **missed** when its due date has passed and something is
 * still outstanding on it, and **paid** when nothing is. "Passed" is measured
 * against the *business* date the position was read at, not against the
 * browser's clock: a phone with the wrong date would otherwise tell a borrower
 * they had missed a payment that is not yet due, or reassure them about one
 * they have. The business date arrives with the position, from the database.
 *
 * Both comparisons are on `BusinessDate`, which is an ISO `YYYY-MM-DD` string
 * and so orders correctly as text. No date arithmetic happens here.
 *
 * ## Cards on a phone, the shared table above it
 *
 * A twenty-five-row plan with five columns is a table on a desktop and
 * unreadable on a 390px phone. The desktop half goes through `DataTable`
 * rather than a hand-rolled markup table, which is what gives it a focusable
 * scroller, column floors and a caption — the three things every hand-rolled
 * table in this codebase had lost.
 *
 * Both layouts render the same rows from the same data; neither hides a row
 * the other shows. That is the property that matters: a collection a borrower
 * cannot see on their phone is a collection they will not pay.
 */
export function PortalRepaymentSchedule({
  loanNumber,
  loanId,
  schedule,
  businessDate,
}: {
  readonly loanNumber: string;
  readonly loanId: string;
  readonly schedule: readonly StatementScheduleRow[];
  /** The business date the loan's position was read at. From the database. */
  readonly businessDate: BusinessDate;
}) {
  if (schedule.length === 0) return null;

  const rows = schedule.map((row) => {
    const settled = row.remainingAmount <= 0;
    const overdue = !settled && row.dueDate < businessDate;
    return { row, settled, overdue };
  });

  const paidCount = rows.filter((entry) => entry.settled).length;

  return (
    <section
      aria-labelledby={`schedule-${loanId}`}
      className="min-w-0 space-y-3"
      data-loan-schedule={loanNumber}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={`schedule-${loanId}`} className="text-base">
          Payment plan for loan <span className="font-mono">{loanNumber}</span>
        </h2>
        <p className="text-text-muted text-sm">
          {paidCount} of {schedule.length} payments made
        </p>
      </div>

      {/* The phone layout. One card per collection, so no column is cut off
          and nothing has to be scrolled sideways to be read. */}
      <ul className="min-w-0 space-y-2 md:hidden">
        {rows.map(({ row, settled, overdue }) => (
          <li key={row.installmentNumber}>
            <Card className="min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-text text-sm font-semibold">
                  Payment {row.installmentNumber} — <DateValue value={row.dueDate} />
                </span>
                <ScheduleRowBadge settled={settled} overdue={overdue} />
              </div>
              <dl className="mt-2 grid min-w-0 grid-cols-2 gap-2">
                <div className="min-w-0">
                  <dt className="text-text-muted text-xs">Amount due</dt>
                  <dd className="text-text text-sm tabular-nums">
                    <Money amount={row.expectedAmount} />
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-text-muted text-xs">Still to pay on it</dt>
                  <dd className="text-text text-sm tabular-nums">
                    <Money amount={row.remainingAmount} />
                  </dd>
                </div>
              </dl>
            </Card>
          </li>
        ))}
      </ul>

      <div className="hidden md:block">
        <DataTable
          caption={`Every collection date on loan ${loanNumber}, what is due on each, what has been paid towards it and what is left`}
          density="compact"
          // A long plan loses its headings as a reader scrolls, and
          // `maxHeight` is what gives `stickyHeader` a box to stick inside.
          stickyHeader={true}
          maxHeight="60vh"
        >
          <thead>
            <tr>
              <TableHead width="count" align="numeric">
                Payment
              </TableHead>
              <TableHead width="date">Date due</TableHead>
              <TableHead width="money" align="numeric">
                Amount due
              </TableHead>
              <TableHead width="money" align="numeric" hideBelow="lg">
                Paid towards it
              </TableHead>
              <TableHead width="money" align="numeric">
                Still to pay
              </TableHead>
              <TableHead width="status">State</TableHead>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ row, settled, overdue }) => (
              <TableRow key={row.installmentNumber}>
                <TableCell align="numeric">{row.installmentNumber}</TableCell>
                <TableCell>
                  <DateValue value={row.dueDate} />
                </TableCell>
                <TableCell align="numeric">
                  <Money amount={row.expectedAmount} />
                </TableCell>
                <TableCell align="numeric" hideBelow="lg">
                  <Money amount={row.allocatedAmount} />
                </TableCell>
                <TableCell align="numeric">
                  <Money amount={row.remainingAmount} />
                </TableCell>
                <TableCell>
                  <ScheduleRowBadge settled={settled} overdue={overdue} />
                </TableCell>
              </TableRow>
            ))}
          </tbody>
        </DataTable>
      </div>

      <p className="text-text-muted text-sm">
        <Link
          href={`${ROUTES.portalLoans}/${loanId}`}
          className="text-brand-700 hover:underline"
        >
          See the full statement for this loan
        </Link>
      </p>
    </section>
  );
}

function ScheduleRowBadge({
  settled,
  overdue,
}: {
  readonly settled: boolean;
  readonly overdue: boolean;
}) {
  if (settled) return <Badge tone="success">Paid</Badge>;
  if (overdue) return <Badge tone="danger">Missed</Badge>;
  return <Badge tone="neutral">Not yet due</Badge>;
}

import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { DataTable, TableCell, TableHead, TableRow } from '@/components/ui/data-table';
import { DateValue } from '@/components/ui/data-value';
import { EmptyState } from '@/components/ui/states';
import { auditChangeRows, auditChangeSummary } from '@/lib/domain/audit-changes';
import { auditActionLabel, type AuditEntry } from '@/lib/domain/audit';
import { cn } from '@/lib/utils/cn';

/**
 * The audit trail.
 *
 * ## Why this is a table on a desktop
 *
 * It used to be one bordered card per entry. Twenty-five entries — most of
 * them a single line reading "Signed in — by Namirembe Grace Atim" — came to
 * nearly 7,000px of page, and finding the one payment reversal in a morning's
 * sign-ins meant scrolling past two screens of identical boxes.
 *
 * An audit trail is a log. Logs are read by scanning down a column, which is
 * what a table is for and what a stack of cards actively prevents. Five
 * columns, sticky header, and the metadata behind a disclosure on the row
 * that has any — so the page is as long as the information in it rather than
 * as long as the number of rows.
 *
 * The phone keeps cards, because five columns do not fit in 390px and a
 * horizontally scrolling log is worse than a tall one.
 *
 * ## Nothing here mutates
 *
 * There is no action on a row and no control that writes. The audit log is
 * append-only in the database — no UPDATE or DELETE privilege exists for any
 * session role — and this component is a reader.
 */
export function AuditLog({
  entries,
  timeZone,
}: {
  readonly entries: readonly AuditEntry[];
  readonly timeZone: string;
}) {
  if (entries.length === 0) {
    return (
      <EmptyState
        title="No audit records match"
        description="Nothing was recorded with these filters. Try clearing the action or widening the dates."
      />
    );
  }

  return (
    <>
      {/* Phones: one compact card per entry. Three lines, not a bordered
          block with a heading. */}
      <ul className="divide-border border-border bg-surface min-w-0 divide-y rounded-lg border md:hidden">
        {entries.map((entry) => (
          <li key={entry.id} className="min-w-0 p-3">
            <div className="flex items-start justify-between gap-2">
              <p className="text-text min-w-0 text-sm font-medium break-words">
                {auditActionLabel(entry.action)}
              </p>
              <Badge className="shrink-0">{entry.entityType.replace(/_/g, ' ')}</Badge>
            </div>
            <p className="text-text-muted mt-0.5 text-xs break-words">
              {entry.actorLabel} ·{' '}
              <DateValue
                value={entry.occurredAt}
                variant="datetime"
                timeZone={timeZone}
              />
            </p>
            <Changes entry={entry} />
          </li>
        ))}
      </ul>

      {/* Tablet and up: the log as a log. */}
      <div className="hidden md:block">
        {/* Capped and scrolled, which is what makes the sticky header work:
            a header can only stick inside a box that scrolls, and a table
            whose wrapper scrolls horizontally has no vertical scroll of its
            own unless its height is bounded. An audit page is the one screen
            long enough to be read with the column names out of sight. */}
        <DataTable
          caption="Audit records: when, what was done, which record it touched, who did it, and what changed"
          stickyHeader
          maxHeight="75vh"
        >
          <thead>
            <tr>
              <TableHead width="datetime">When</TableHead>
              <TableHead width="status-wide">Action</TableHead>
              <TableHead width="status">Record</TableHead>
              <TableHead width="name-wide">Done by</TableHead>
              <TableHead width="prose">Detail</TableHead>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <TableRow key={entry.id}>
                <TableCell width="datetime" className="text-text-muted">
                  <DateValue
                    value={entry.occurredAt}
                    variant="datetime"
                    timeZone={timeZone}
                  />
                </TableCell>
                <TableCell header width="status-wide">
                  {auditActionLabel(entry.action)}
                </TableCell>
                <TableCell width="status">
                  <Badge>{entry.entityType.replace(/_/g, ' ')}</Badge>
                </TableCell>
                <TableCell width="name-wide" wrap="wrap" className="text-text-muted">
                  {entry.actorLabel}
                </TableCell>
                <TableCell width="prose" wrap="wrap">
                  <Changes entry={entry} />
                </TableCell>
              </TableRow>
            ))}
          </tbody>
        </DataTable>
      </div>
    </>
  );
}

/**
 * The before-and-after, where there is one.
 *
 * Collapsed by default and absent entirely on a row with no metadata — which
 * is most of them. The old page rendered a "What changed" disclosure on every
 * card including the ones with nothing behind it, so the control taught
 * people it was never worth opening.
 *
 * ## Phase 9, F9-06
 *
 * What was behind the disclosure until now was `JSON.stringify` of the two
 * records: braces, `null`, raw column names and bare identifiers, shown to an
 * Owner whose job on this screen is to read what somebody did. It is now a
 * three-column list — the field in words, what it was, what it became — with
 * the fields that actually changed first, because those are what the
 * disclosure was opened for. Nothing is dropped: an unchanged field is still
 * listed, and an identifier is still shown, marked as a reference rather than
 * left to look like a fact.
 *
 * No value is reformatted as money. See `lib/domain/audit-changes.ts` for
 * why.
 */
function Changes({ entry }: { readonly entry: AuditEntry }) {
  if (entry.newValues === null && entry.oldValues === null) {
    return <span className="text-text-muted text-xs">—</span>;
  }

  const rows = auditChangeRows(entry.oldValues, entry.newValues);
  if (rows.length === 0) {
    return <span className="text-text-muted text-xs">—</span>;
  }

  return (
    <details className="min-w-0">
      <summary className="text-accent min-h-8 cursor-pointer text-xs">
        {auditChangeSummary(entry.oldValues, entry.newValues)}
      </summary>
      <dl className="bg-surface-raised mt-2 min-w-0 space-y-2 rounded-lg p-3 text-xs">
        {rows.map((row, index) => (
          // The field is unique within one entry — `auditChangeRows` keeps two
          // columns apart even when their labels would collide — but the index
          // is paired with it so that a future change to that rule cannot
          // produce a duplicate key here.
          <div key={`${row.field}-${String(index)}`} className="min-w-0">
            <dt className="text-text-muted flex min-w-0 items-baseline gap-1.5">
              <span className="break-words">{row.field}</span>
              {row.reference ? (
                <span className="text-text-muted/70 shrink-0 text-[0.625rem] uppercase">
                  reference
                </span>
              ) : null}
            </dt>
            <dd
              className={cn(
                'min-w-0 break-words',
                row.changed ? 'text-text font-medium' : 'text-text-muted',
              )}
            >
              {row.before === null ? (
                <span>{row.after}</span>
              ) : row.after === null ? (
                <span>{row.before}</span>
              ) : row.changed ? (
                <>
                  <span className="text-text-muted line-through">{row.before}</span>
                  <span aria-hidden="true"> → </span>
                  <span className="sr-only"> became </span>
                  <span>{row.after}</span>
                </>
              ) : (
                <span>{row.after}</span>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

/** A labelled count, for the summary row above the log. */
export function AuditSummary({
  shown,
  page,
}: {
  readonly shown: number;
  readonly page: number;
}) {
  return (
    <Card className="flex flex-wrap items-baseline justify-between gap-2 py-3">
      <p className="text-text-muted text-sm">
        {shown} {shown === 1 ? 'record' : 'records'} shown
      </p>
      <p className="text-text-muted text-xs">Page {page}</p>
    </Card>
  );
}

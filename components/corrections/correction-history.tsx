/**
 * What has been corrected, and what each correction moved.
 *
 * ## Why this reads a register and not the audit trail
 *
 * §78 keeps the two apart: the audit trail records who did what, and these
 * registers record what the money did. `restate_loan_agreement` writes a row
 * holding the agreement, the collections, the schedule and the balance **as
 * they stood before it ran**, beside the replacement's figures and the journal
 * entry that moved the receivable. Nothing else in the system holds a
 * before-and-after of a correction, and reconstructing one from the audit
 * trail would be reconstructing it from a record kept for a different purpose.
 *
 * Both panels are read-only and carry no control. A correction is undone by a
 * further correction, never by editing this.
 */

import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { DateValue } from '@/components/ui/data-value';
import { DataTable, TableCell, TableHead, TableRow } from '@/components/ui/data-table';
import { Money } from '@/components/ui/money';
import { ReportEmpty } from '@/components/reports/report-empty';
import { RowLink } from '@/components/ui/row-link';
import { ROUTES } from '@/config/app';
import type { ClientMergeRecord, LoanRestatementRecord } from '@/lib/data/corrections';

export function RestatementHistory({
  restatements,
  timeZone,
  emptyDescription = 'Agreement corrections appear here, with the figures on either side of each one.',
}: {
  readonly restatements: readonly LoanRestatementRecord[];
  readonly timeZone: string;
  readonly emptyDescription?: string;
}) {
  if (restatements.length === 0) {
    return (
      <ReportEmpty title="No agreement corrections" description={emptyDescription} />
    );
  }

  return (
    <ul className="min-w-0 space-y-3">
      {restatements.map((record) => (
        <li key={record.id}>
          <Card className="space-y-3">
            <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <div className="min-w-0">
                <RowLink
                  href={`${ROUTES.loans}/${record.loanId}`}
                  className="text-brand-700 font-mono text-sm hover:underline"
                >
                  {record.loanNumber}
                </RowLink>
                <p className="text-text-muted text-xs">
                  Withdrawn{' '}
                  <DateValue
                    value={record.restatedAt}
                    variant="datetime"
                    timeZone={timeZone}
                  />{' '}
                  by {record.restatedByLabel}
                </p>
              </div>
              {record.replacementLoanNumber === null ? (
                <Badge tone="warning">Nothing replaced it</Badge>
              ) : (
                <Badge tone="info">Replaced by {record.replacementLoanNumber}</Badge>
              )}
            </div>

            <DataTable
              caption={`${record.loanNumber} before the correction, and the agreement that replaced it`}
            >
              <thead>
                <TableRow>
                  <TableHead width="name">Figure</TableHead>
                  <TableHead width="money" align="numeric">
                    Before
                  </TableHead>
                  <TableHead width="money" align="numeric">
                    After
                  </TableHead>
                </TableRow>
              </thead>
              <tbody>
                <Row
                  label="Principal"
                  before={record.beforePrincipal}
                  after={record.afterPrincipal}
                />
                <Row
                  label="Interest"
                  before={record.beforeInterest}
                  after={record.afterInterest}
                />
                <Row
                  label="Total repayable"
                  before={record.beforeTotal}
                  after={record.afterTotal}
                />
                <Row
                  label="Repaid"
                  before={record.beforeCollected}
                  after={record.afterCollected}
                />
                <TableRow>
                  <TableCell header width="name" className="font-normal">
                    Outstanding withdrawn
                  </TableCell>
                  <TableCell width="money" align="numeric">
                    <Money amount={record.beforeOutstanding} />
                  </TableCell>
                  <TableCell width="money" align="numeric" className="text-text-muted">
                    {record.adjustmentAccountCode === null
                      ? 'no journal entry'
                      : `released to ${record.adjustmentAccountCode}`}
                  </TableCell>
                </TableRow>
              </tbody>
            </DataTable>

            <p className="text-text text-sm italic">{record.reason}</p>

            <p className="text-text-muted text-xs">
              The withdrawn record keeps its {String(record.beforeInstallments)}{' '}
              {record.beforeInstallments === 1 ? 'collection' : 'collections'} and{' '}
              {String(record.beforePayments)}{' '}
              {record.beforePayments === 1 ? 'receipt' : 'receipts'}. Nothing was deleted.
            </p>
          </Card>
        </li>
      ))}
    </ul>
  );
}

export function MergeHistory({
  merges,
  timeZone,
}: {
  readonly merges: readonly ClientMergeRecord[];
  readonly timeZone: string;
}) {
  if (merges.length === 0) {
    return (
      <ReportEmpty
        title="No records have been merged"
        description="When two records of one borrower are merged, what moved and what it was worth appears here."
      />
    );
  }

  return (
    <ul className="min-w-0 space-y-3">
      {merges.map((record) => (
        <li key={record.id}>
          <Card className="space-y-2">
            <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <p className="text-text min-w-0 text-sm">
                <RowLink
                  href={`${ROUTES.clients}/${record.mergedClientId}`}
                  className="text-brand-700 font-mono hover:underline"
                >
                  {record.mergedClientNumber}
                </RowLink>{' '}
                merged into{' '}
                <RowLink
                  href={`${ROUTES.clients}/${record.keptClientId}`}
                  className="text-brand-700 font-mono hover:underline"
                >
                  {record.keptClientNumber}
                </RowLink>
              </p>
              <p className="text-text-muted text-xs">
                <DateValue
                  value={record.mergedAt}
                  variant="datetime"
                  timeZone={timeZone}
                />{' '}
                · {record.mergedByLabel}
              </p>
            </div>

            <p className="text-text-muted text-sm">
              {String(record.keptLoansBefore)} + {String(record.mergedLoansBefore)} loans
              became {String(record.keptLoansAfter)}. {String(record.loansMoved)}{' '}
              {record.loansMoved === 1 ? 'loan' : 'loans'},{' '}
              {String(record.identitiesMoved)}{' '}
              {record.identitiesMoved === 1 ? 'identity record' : 'identity records'} and{' '}
              {String(record.guarantorLinksMoved)} guarantor{' '}
              {record.guarantorLinksMoved === 1 ? 'link' : 'links'} moved. Collected:{' '}
              <Money amount={record.keptCollectedBefore} /> +{' '}
              <Money amount={record.mergedCollectedBefore} /> ={' '}
              <Money amount={record.keptCollectedAfter} />.
            </p>

            <p className="text-text text-sm italic">{record.reason}</p>
          </Card>
        </li>
      ))}
    </ul>
  );
}

function Row({
  label,
  before,
  after,
}: {
  readonly label: string;
  readonly before: number;
  readonly after: number | null;
}) {
  const changed = after !== null && after !== before;

  return (
    <TableRow>
      <TableCell header width="name" className="font-normal">
        {label}
      </TableCell>
      <TableCell width="money" align="numeric">
        <Money amount={before} />
      </TableCell>
      <TableCell
        width="money"
        align="numeric"
        className={changed ? 'text-text font-semibold' : 'text-text-muted'}
      >
        {after === null ? '—' : <Money amount={after} />}
      </TableCell>
    </TableRow>
  );
}

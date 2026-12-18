/**
 * What has been merged, and what each merge moved.
 *
 * Read-only, and read from `guarantor_merges` rather than from the audit
 * trail, for the reason §78 keeps the two apart: the audit trail records who
 * did what, and this register records what moved. It holds how many loans
 * each record stood behind before, what the survivor stands behind after, and
 * whether the identification and the photograph moved — the three things
 * somebody checking a merge afterwards needs and cannot reconstruct.
 *
 * A merge is corrected by a further correction on the surviving record, never
 * by editing this.
 */

import { Card } from '@/components/ui/card';
import { DateValue } from '@/components/ui/data-value';
import { ReportEmpty } from '@/components/reports/report-empty';
import { RowLink } from '@/components/ui/row-link';
import { ROUTES } from '@/config/app';
import type { GuarantorMergeRecord } from '@/lib/data/corrections';

export function GuarantorMergeHistory({
  merges,
  timeZone,
}: {
  readonly merges: readonly GuarantorMergeRecord[];
  readonly timeZone: string;
}) {
  if (merges.length === 0) {
    return (
      <ReportEmpty
        title="No guarantor records have been merged"
        description="When two records of one guarantor are merged, what each stood behind and exactly what moved appears here."
      />
    );
  }

  return (
    <ul className="min-w-0 space-y-3">
      {merges.map((record) => (
        <li key={record.id}>
          <Card className="space-y-2">
            <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <p className="text-text min-w-0 text-sm break-words">
                <RowLink
                  href={`${ROUTES.guarantors}/${record.mergedGuarantorId}`}
                  className="text-brand-700 hover:underline"
                >
                  {record.mergedFullName}
                </RowLink>{' '}
                merged into{' '}
                <RowLink
                  href={`${ROUTES.guarantors}/${record.keptGuarantorId}`}
                  className="text-brand-700 hover:underline"
                >
                  {record.keptFullName}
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
              became {String(record.keptLoansAfter)}. {String(record.loanLinksMoved)} loan{' '}
              {record.loanLinksMoved === 1 ? 'undertaking' : 'undertakings'} and{' '}
              {String(record.clientLinksMoved)} client{' '}
              {record.clientLinksMoved === 1 ? 'association' : 'associations'} moved.
              Identification{' '}
              {record.identityMoved
                ? 'moved'
                : 'already on the record kept, or on neither'}
              ; photograph{' '}
              {record.photographMoved
                ? 'moved'
                : 'already on the record kept, or on neither'}
              .
            </p>

            <p className="text-text text-sm italic">{record.reason}</p>
          </Card>
        </li>
      ))}
    </ul>
  );
}

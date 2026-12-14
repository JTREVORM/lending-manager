/**
 * Agreements registered from outside this system.
 *
 * Read from `loan_take_ons`, the register the function writes: the source
 * reference it was registered under, the figures as agreed, how many
 * collections and repayments were written, and the funding treatment chosen.
 *
 * The source reference is the part worth showing. It is what makes the act
 * idempotent — the same reference with the same figures returns the loan
 * already written, and with different figures is refused outright — so a
 * reader checking whether an agreement is already on the books looks for its
 * reference here rather than hunting for a loan that may be under any number.
 */

import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { DateValue } from '@/components/ui/data-value';
import { Money } from '@/components/ui/money';
import { ReportEmpty } from '@/components/reports/report-empty';
import { RowLink } from '@/components/ui/row-link';
import { ROUTES } from '@/config/app';
import type { LoanTakeOnRecord } from '@/lib/data/corrections';

const TREATMENTS: Readonly<Record<string, string>> = {
  opening_position: 'Opening position',
  cash_already_paid_out: 'Cash already paid out',
  superseded_record: 'Taken over from the record replaced',
};

export function RegisteredAgreements({
  agreements,
  timeZone,
}: {
  readonly agreements: readonly LoanTakeOnRecord[];
  readonly timeZone: string;
}) {
  if (agreements.length === 0) {
    return (
      <ReportEmpty
        title="No agreements registered yet"
        description="An agreement registered here appears in this list with the source reference it was registered under."
      />
    );
  }

  return (
    <ul className="min-w-0 space-y-2">
      {agreements.map((record) => (
        <li key={record.id}>
          <Card className="min-w-0 space-y-1">
            <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <RowLink
                href={`${ROUTES.loans}/${record.loanId}`}
                className="text-brand-700 font-mono text-sm hover:underline"
              >
                {record.sourceReference}
              </RowLink>
              <Badge tone="neutral">
                {TREATMENTS[record.fundingTreatment] ?? record.fundingTreatment}
              </Badge>
            </div>

            <p className="text-text text-sm">
              <Money amount={record.principal} /> principal plus{' '}
              <Money amount={record.interest} /> interest ={' '}
              <Money amount={record.total} />, at <Money amount={record.daily} /> a day
              over {String(record.installmentsWritten)} collections.
            </p>

            <p className="text-text-muted text-xs">
              Agreed <DateValue value={record.agreementDate} /> ·{' '}
              {String(record.repaymentsWritten)} historical{' '}
              {record.repaymentsWritten === 1 ? 'repayment' : 'repayments'} carried,{' '}
              <Money amount={record.collected} /> in all · registered{' '}
              <DateValue
                value={record.takenOnAt}
                variant="datetime"
                timeZone={timeZone}
              />{' '}
              by {record.takenOnByLabel}
            </p>
          </Card>
        </li>
      ))}
    </ul>
  );
}

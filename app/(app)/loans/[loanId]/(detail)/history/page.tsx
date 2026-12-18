import { notFound } from 'next/navigation';

import { RestatementHistory } from '@/components/corrections/correction-history';
import { WithdrawRecordPanel } from '@/components/corrections/withdraw-record-panel';
import { Card } from '@/components/ui/card';
import { ActionLink } from '@/components/ui/page-header';
import { ROUTES } from '@/config/app';
import { contextCan } from '@/lib/auth/context';
import { guardPermission } from '@/lib/auth/guard';
import { listLoanAuditTrail } from '@/lib/data/audit';
import { getCompanyBranding } from '@/lib/data/company';
import { listLoanRestatements } from '@/lib/data/corrections';
import { getLoan } from '@/lib/data/loans';
import { getLoanPosition } from '@/lib/data/payments';
import { auditActionLabel } from '@/lib/domain/audit';
import { formatRecordedDate } from '@/lib/domain/client';
import { businessToday } from '@/lib/domain/datetime';

export const metadata = { title: 'Loan history' };

/**
 * What has happened to this loan, and what may still be done about it.
 *
 * ## Two different records, deliberately kept apart
 *
 * The milestones are the loan's own columns — submitted, approved, disbursed,
 * cancelled — and every reader of the loan sees them, because they are the
 * loan. The audit trail is the record of *who did what*, it is behind
 * `audit:view`, and a reader without that capability is told the trail exists
 * and is not theirs rather than being shown an empty list that reads as
 * "nothing has happened".
 *
 * Corrections sit here rather than with the terms for the same reason the
 * database separates them: correcting an agreement writes a new one and
 * withdraws this record. It is an act on the loan's history, not an edit of
 * its terms, and nothing on this page edits anything.
 */
export default async function LoanHistoryPage({
  params,
}: {
  readonly params: Promise<{ readonly loanId: string }>;
}) {
  const { loanId } = await params;
  const context = await guardPermission(
    `${ROUTES.loans}/${loanId}/history`,
    'loans:view',
  );

  const loan = await getLoan(loanId);

  if (loan === null) notFound();

  const canCorrectAgreement = contextCan(context, 'loans:take_on');
  const canWithdrawRecord = contextCan(context, 'loans:restate');
  const correctable = !['draft', 'restated', 'cancelled'].includes(loan.status);

  const [restatements, branding, trail, position] = await Promise.all([
    listLoanRestatements({ loanId, limit: 5 }),
    getCompanyBranding(),
    contextCan(context, 'audit:view') ? listLoanAuditTrail(loanId) : Promise.resolve([]),
    contextCan(context, 'payments:view')
      ? getLoanPosition(loanId, businessToday())
      : Promise.resolve(null),
  ]);

  const milestones = [
    { label: 'Application started', at: loan.createdAt },
    { label: 'Submitted for approval', at: loan.submittedAt },
    { label: 'Approved', at: loan.approvedAt },
    { label: 'Disbursed', at: loan.disbursedAt },
    { label: 'Closed', at: loan.cancelledAt },
  ].filter((entry): entry is { label: string; at: string } => entry.at !== null);

  return (
    <div className="min-w-0 space-y-5">
      <section aria-labelledby="milestones-heading" className="min-w-0 space-y-3">
        <h2 id="milestones-heading" className="text-text text-base font-semibold">
          Milestones
        </h2>

        <Card>
          <ol className="min-w-0 space-y-3">
            {milestones.map((milestone) => (
              <li key={milestone.label} className="flex min-w-0 gap-3">
                <span
                  aria-hidden
                  className="bg-accent mt-1.5 size-2 shrink-0 rounded-full"
                />
                <div className="min-w-0">
                  <p className="text-text text-sm font-medium">{milestone.label}</p>
                  <p className="text-text-muted text-sm">
                    {formatRecordedDate(milestone.at)}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </Card>
      </section>

      {restatements.length > 0 ||
      (correctable && (canCorrectAgreement || canWithdrawRecord)) ? (
        <section aria-labelledby="correction-heading" className="min-w-0 space-y-3">
          <h2 id="correction-heading" className="text-text text-base font-semibold">
            Corrections
          </h2>

          {loan.status === 'restated' ? null : correctable && canCorrectAgreement ? (
            <Card className="space-y-2">
              <h3 className="text-text font-medium">Correct this agreement</h3>
              <p className="text-text-muted text-sm">
                For a loan whose recorded figures do not match what was agreed with the
                borrower. The corrected agreement is written and this record withdrawn in
                one act, carrying every repayment already taken.
              </p>
              <ActionLink href={`${ROUTES.loans}/${loanId}/correct`}>
                Correct the agreement
              </ActionLink>
            </Card>
          ) : null}

          {correctable && canWithdrawRecord ? (
            <WithdrawRecordPanel
              loanId={loan.id}
              loanNumber={loan.loanNumber}
              outstanding={position?.totalOutstanding ?? 0}
              collected={position?.totalCollected ?? 0}
              correctHref={`${ROUTES.loans}/${loanId}/correct`}
            />
          ) : null}

          {restatements.length > 0 ? (
            <RestatementHistory
              restatements={restatements}
              timeZone={branding.branding.timezone}
            />
          ) : null}
        </section>
      ) : null}

      <section aria-labelledby="trail-heading" className="min-w-0 space-y-3">
        <h2 id="trail-heading" className="text-text text-base font-semibold">
          Audit trail
        </h2>

        {!contextCan(context, 'audit:view') ? (
          <Card>
            <p className="text-text-muted text-sm">
              The record of who acted on this loan is kept and is not yours to read. An
              Owner or Administrator can produce it.
            </p>
          </Card>
        ) : trail.length === 0 ? (
          <Card>
            <p className="text-text-muted text-sm">
              Nothing has been recorded against this loan yet.
            </p>
          </Card>
        ) : (
          <Card>
            <ul className="min-w-0 divide-y divide-[color:var(--color-border)]">
              {trail.map((entry) => (
                <li key={entry.id} className="min-w-0 py-2.5 first:pt-0 last:pb-0">
                  <p className="text-text text-sm font-medium break-words">
                    {auditActionLabel(entry.action)}
                  </p>
                  <p className="text-text-muted text-sm break-words">
                    {entry.actorLabel} · {formatRecordedDate(entry.occurredAt)}
                  </p>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>
    </div>
  );
}

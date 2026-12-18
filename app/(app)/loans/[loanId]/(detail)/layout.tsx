import { Banknote } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { LoanStatusBadge } from '@/components/loans/loan-status-badge';
import { LoanTabs, type LoanTab } from '@/components/loans/loan-tabs';
import { Alert } from '@/components/ui/alert';
import { ActionLink, PageHeader } from '@/components/ui/page-header';
import { ROUTES } from '@/config/app';
import { contextCan } from '@/lib/auth/context';
import { guardPermission } from '@/lib/auth/guard';
import { listLoanRestatements } from '@/lib/data/corrections';
import { getLoanDocuments, getLoanGuarantors } from '@/lib/data/loan-application';
import { getLoan } from '@/lib/data/loans';
import { formatRecordedDate } from '@/lib/domain/client';
import {
  LOAN_CLOSURE_DESCRIPTIONS,
  LOAN_CLOSURE_LABELS,
  LOAN_STATUS_DESCRIPTIONS,
  termsAreEditable,
} from '@/lib/domain/loan';

/**
 * The shell every loan tab is drawn inside.
 *
 * ## What belongs here and what does not
 *
 * Only the three things that are true of the loan wherever the reader is
 * standing: who it is and what state it is in, the warnings that make every
 * figure on every tab mean something different, and the way between the tabs.
 *
 * Everything else belongs to one tab. That line is what the split is for: the
 * loan screen was one route carrying eleven sections, so an approver reading
 * an application's terms waited on the collections history, the collateral
 * register and the recovery log — all empty, on a loan whose money has not
 * moved.
 *
 * ## The banners are not decoration
 *
 * A withdrawn agreement owes nothing, and a cancelled one was refused or
 * abandoned. Both change what the balance, the schedule and the payments on
 * the other tabs *mean*, so both are stated on all of them rather than on the
 * one tab that happens to carry the history.
 */
export default async function LoanDetailLayout({
  params,
  children,
}: {
  readonly params: Promise<{ readonly loanId: string }>;
  readonly children: React.ReactNode;
}) {
  const { loanId } = await params;
  const context = await guardPermission(`${ROUTES.loans}/${loanId}`, 'loans:view');

  const loan = await getLoan(loanId);

  if (loan === null) notFound();

  const base = `${ROUTES.loans}/${loan.id}`;

  const [guarantors, documents, restatements] = await Promise.all([
    getLoanGuarantors(loanId),
    getLoanDocuments(loanId),
    listLoanRestatements({ loanId, limit: 5 }),
  ]);

  /** This record's own withdrawal, where it is the record that was withdrawn. */
  const withdrawal = restatements.find((record) => record.loanId === loanId);

  const canSeePayments = contextCan(context, 'payments:view');
  const canSeeSecurity =
    contextCan(context, 'collateral:view') || contextCan(context, 'recovery:view');

  const tabs: readonly LoanTab[] = [
    { segment: '', label: 'Overview' },
    ...(canSeePayments ? [{ segment: 'payments', label: 'Payments' }] : []),
    { segment: 'guarantors', label: 'Guarantors', count: guarantors.length },
    { segment: 'documents', label: 'Documents', count: documents.length },
    ...(canSeeSecurity ? [{ segment: 'security', label: 'Security' }] : []),
    { segment: 'history', label: 'History' },
  ];

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader
        eyebrow="Loan Management"
        icon={Banknote}
        back={{ href: ROUTES.loans, label: 'Loans' }}
        title={
          loan.status === 'pending_approval' ? 'Review loan application' : loan.clientName
        }
        status={<LoanStatusBadge status={loan.status} />}
        description={
          <>
            {loan.status === 'pending_approval' ? `${loan.clientName} · ` : ''}
            <span className="font-mono">{loan.loanNumber}</span>
            {' · '}
            {loan.productName}
            {/*
              What the status *means*, in the sentence a member of staff can
              act on. "Approved" is a word; "Approved. The money has not been
              released yet." is the state of the loan, and it is what tells a
              counter whether the borrower is owed cash.
            */}
            <span className="mt-1.5 block">{LOAN_STATUS_DESCRIPTIONS[loan.status]}</span>
          </>
        }
        secondaryActions={
          <>
            {loan.status === 'active' || loan.status === 'cleared' ? (
              <ActionLink href={`${base}/statement`} variant="secondary">
                Statement
              </ActionLink>
            ) : null}
            {termsAreEditable(loan.status) &&
            contextCan(context, 'loans:update_draft') ? (
              <ActionLink href={`${base}/edit`} variant="secondary">
                Edit terms
              </ActionLink>
            ) : null}
          </>
        }
      />

      {withdrawal !== undefined ? (
        <Alert tone="warning" title="This agreement has been withdrawn and corrected">
          <p>
            Withdrawn on {formatRecordedDate(withdrawal.restatedAt)} by{' '}
            {withdrawal.restatedByLabel}. It owes nothing and is not collected on.
            {withdrawal.replacementLoanId !== null ? (
              <>
                {' '}
                It was replaced by{' '}
                <Link
                  href={`${ROUTES.loans}/${withdrawal.replacementLoanId}`}
                  className="underline underline-offset-2"
                >
                  {withdrawal.replacementLoanNumber ?? 'the corrected loan'}
                </Link>
                .
              </>
            ) : (
              ' Nothing replaced it.'
            )}
          </p>
        </Alert>
      ) : null}

      {loan.status === 'cancelled' ? (
        <Alert tone="danger">
          <span className="font-medium">
            {loan.closureKind === null
              ? 'Cancelled.'
              : `${LOAN_CLOSURE_LABELS[loan.closureKind]}.`}
          </span>{' '}
          {loan.closureKind === null
            ? ''
            : `${LOAN_CLOSURE_DESCRIPTIONS[loan.closureKind]} `}
          {loan.cancellationReason ?? 'No reason was recorded.'}
          {loan.cancelledAt !== null ? ` (${formatRecordedDate(loan.cancelledAt)})` : ''}
        </Alert>
      ) : null}

      {loan.status === 'draft' && loan.reviewNote !== null ? (
        <Alert tone="warning">
          <span className="font-medium">Returned for correction:</span> {loan.reviewNote}
        </Alert>
      ) : null}

      <LoanTabs base={base} tabs={tabs} />

      {children}
    </div>
  );
}

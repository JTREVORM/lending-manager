import { PencilRuler } from 'lucide-react';

import { notFound, redirect } from 'next/navigation';

import { AgreementForm } from '@/components/corrections/agreement-form';
import { RestatementHistory } from '@/components/corrections/correction-history';
import { Alert } from '@/components/ui/alert';
import { PageHeader } from '@/components/ui/page-header';
import { ROUTES } from '@/config/app';
import { contextCan } from '@/lib/auth/context';
import { guardPermission } from '@/lib/auth/guard';
import { businessToday } from '@/lib/domain/datetime';
import { getCompanyBranding } from '@/lib/data/company';
import {
  getLoanCorrectionContext,
  listLoanRestatements,
  loadTakeOnFormData,
} from '@/lib/data/corrections';
import { getLoan } from '@/lib/data/loans';
import { getLoanPosition } from '@/lib/data/payments';

export const metadata = { title: 'Correct a loan agreement' };

/**
 * Correcting one misstated agreement.
 *
 * ## Why this is a route on the loan and not a section somewhere
 *
 * It is a thing done to one loan, and a reader must arrive at it from the loan
 * they are correcting — which is also what makes the before-and-after possible,
 * because "before" is the record this page is about. A corrections section
 * listing every loan in the book would invite somebody to pick one, and a
 * correction is never something you go looking for a candidate for.
 *
 * It sits beside `/loans/{id}/edit` for the same reason that page exists: both
 * change an agreement, and which of the two applies is decided by how far the
 * loan has got. A draft is edited. A loan the field is already collecting on
 * cannot be, and this is what it gets instead.
 *
 * ## What the page refuses to offer
 *
 * A record already withdrawn, and a draft. The first is corrected by
 * correcting its successor, and the second by editing it — offering a
 * correction for either would be offering a form whose every submission the
 * database refuses.
 */
export default async function CorrectLoanAgreementPage({
  params,
}: {
  readonly params: Promise<{ readonly loanId: string }>;
}) {
  const { loanId } = await params;

  /*
    Guarded on `loans:take_on`, which is what the act needs, rather than on the
    `loans:view` the `/loans` prefix carries. The correction also withdraws a
    record, so the action re-checks `loans:restate` as well; the door asks for
    the one that writes the agreement, because that is the part a holder of
    neither would be most surprised to be offered.
  */
  const context = await guardPermission(
    `${ROUTES.loans}/${loanId}/correct`,
    'loans:take_on',
  );

  const loan = await getLoan(loanId);

  if (loan === null) notFound();

  // A draft is edited, not corrected. A withdrawn record has already been
  // corrected. Either way the form would be refused, so the reader goes back
  // to the loan rather than filling one in.
  if (loan.status === 'draft' || loan.status === 'restated') {
    redirect(`${ROUTES.loans}/${loanId}`);
  }

  const today = businessToday();

  const [data, branding, correction, position, restatements] = await Promise.all([
    loadTakeOnFormData(),
    getCompanyBranding(),
    getLoanCorrectionContext(loanId),
    getLoanPosition(loanId, today),
    listLoanRestatements({ loanId, limit: 10 }),
  ]);

  const canRestate = contextCan(context, 'loans:restate');

  const collected = position?.totalCollected ?? correction.collected;
  const outstanding = position?.totalOutstanding ?? 0;

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader
        eyebrow="Lending Portfolio"
        icon={PencilRuler}
        back={{ href: `${ROUTES.loans}/${loanId}`, label: loan.loanNumber }}
        title={`Correct ${loan.loanNumber}`}
        description="Enter the agreement as it was actually made. The corrected loan is written and this record is withdrawn in a single act: either both happen or neither does, so the borrower is never left without a live agreement."
      />

      {canRestate ? null : (
        <Alert tone="warning">
          Correcting an agreement also withdraws the record it replaces, which needs the
          capability to withdraw one. You hold the capability to register an agreement but
          not that one, so this will be refused. Ask the Owner.
        </Alert>
      )}

      <Alert tone="info" title="What a correction does, and does not">
        <ul className="list-inside list-disc space-y-1">
          <li>
            Nothing is edited and nothing is deleted. {loan.loanNumber} keeps its number,
            its schedule and every receipt, and stays readable for audit.
          </li>
          <li>
            Every shilling already collected must be carried onto the corrected agreement.
            The repayments below are this record&rsquo;s own, offered back so that none is
            dropped.
          </li>
          <li>
            The same payout is never put on the books twice. How this record was funded
            decides which funding treatments the correction may use, and that is read from
            its own journal entry rather than from what anybody believes.
          </li>
        </ul>
      </Alert>

      <AgreementForm
        clients={data.clients}
        fundingAccounts={data.fundingAccounts}
        businessDate={today}
        superseded={{
          loanId: loan.id,
          loanNumber: loan.loanNumber,
          clientId: loan.clientId,
          clientLabel: `${loan.clientName} (${loan.clientNumber ?? '—'})`,
          status: loan.status,
          principal: loan.principalAmount,
          interest: loan.totalInterest ?? 0,
          total: loan.totalExpectedRepayment ?? 0,
          collected,
          outstanding,
          installmentCount: correction.installmentCount,
          fundingSource: correction.fundingSource,
        }}
        recordedCollections={correction.collections.map((row) => ({
          date: row.date,
          amount: row.amount,
        }))}
      />

      <section aria-labelledby="correction-history" className="min-w-0 space-y-3">
        <h2 id="correction-history" className="text-text text-lg font-semibold">
          Corrections on this loan
        </h2>
        <RestatementHistory
          restatements={restatements}
          timeZone={branding.branding.timezone}
          emptyDescription="This loan has not been corrected, and has not replaced a record that was."
        />
      </section>
    </div>
  );
}

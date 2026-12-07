import { FileText } from 'lucide-react';

import { notFound } from 'next/navigation';

import { LoanStatementView } from '@/components/reports/loan-statement';
import { PrintButton } from '@/components/reports/print-button';
import { PageHeader } from '@/components/ui/page-header';
import { ROUTES } from '@/config/app';
import { guardPermission } from '@/lib/auth/guard';
import { getOwnClientRecord } from '@/lib/data/clients';
import { getDocumentBranding } from '@/lib/data/company';
import { getPaymentChannels } from '@/lib/data/finance';
import { paymentMethodLabels } from '@/lib/domain/payment';
import { getLoanStatement } from '@/lib/data/reports';
import { businessToday } from '@/lib/domain/datetime';

export const metadata = { title: 'My loan' };

/**
 * A borrower's own loan statement.
 *
 * ## Two checks, and the second is the one that matters
 *
 * `portal:view` gets them into the portal. Whether *this* loan is theirs is
 * decided by Row Level Security: the policy on `loans` admits a borrower's own
 * loans through the ownership clause, so a borrower who edits the loan id in
 * the URL gets nothing back and the page answers `notFound`. The explicit
 * client check below is a second, cheaper layer that makes the intent obvious
 * in the code — it is not what stops the attack, and it is written here so
 * nobody later mistakes it for the whole control.
 *
 * ## No staff attribution, no internal notes
 *
 * `audience="client"` removes who recorded each payment and the links into the
 * staff register. Internal remarks are not on this page for anybody. A
 * borrower sees their agreement, their plan, their payments and their balance.
 */
export default async function PortalLoanPage({
  params,
}: {
  readonly params: Promise<{ readonly loanId: string }>;
}) {
  const { loanId } = await params;
  const context = await guardPermission(
    `${ROUTES.portal}/loans/${loanId}`,
    'portal:view',
  );

  const [statement, branding, client, channels] = await Promise.all([
    getLoanStatement(loanId),
    // The document letterhead, which a borrower may read: it comes from
    // `company_identity`, not from `company_settings`, so the registration
    // and tax numbers stay behind `settings:view`.
    getDocumentBranding(),
    getOwnClientRecord(context.profileId),
    // Phase 7, F17. Readable by any signed-in reader, this member included:
    // the channel names are on the face of their own statement, and the row
    // says nothing confidential.
    getPaymentChannels(),
  ]);

  if (statement === null) notFound();
  if (statement.loan.clientId !== client?.id) notFound();

  return (
    <div className="min-w-0 space-y-4">
      <PageHeader
        eyebrow="My Loan"
        icon={FileText}
        back={{ href: ROUTES.portalLoans, label: 'My loans' }}
        title="Loan statement"
        description="Where this loan stands today, and every payment recorded against it."
        secondaryActions={<PrintButton label="Print statement" />}
      />

      <LoanStatementView
        statement={statement}
        audience="client"
        branding={branding}
        /* The register's names for the payment channels. Phase 7, F17:
             a method is a code whose name is data. */
        methodLabels={paymentMethodLabels(channels)}
        businessDate={businessToday(new Date(), branding.timezone)}
        timeZone={branding.timezone}
      />
    </div>
  );
}

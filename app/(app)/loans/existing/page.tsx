import { FileInput } from 'lucide-react';

import { AgreementForm } from '@/components/corrections/agreement-form';
import { Alert } from '@/components/ui/alert';
import { PageHeader } from '@/components/ui/page-header';
import { ROUTES } from '@/config/app';
import { guardPermission } from '@/lib/auth/guard';
import { businessToday } from '@/lib/domain/datetime';
import { getCompanyBranding } from '@/lib/data/company';
import { listLoanTakeOns, loadTakeOnFormData } from '@/lib/data/corrections';
import { RegisteredAgreements } from '@/components/corrections/registered-agreements';

export const metadata = { title: 'Register an existing loan' };

/**
 * An agreement made outside this system that the business is already
 * collecting on.
 *
 * ## Why this screen exists rather than "just enter it as a new loan"
 *
 * A new loan application is priced by the product, approved against the
 * business's rules, and disbursed today. An agreement from the paper register
 * is none of those things: it was priced by whatever was agreed at the
 * counter, it was paid out weeks ago, and the borrower has been repaying it
 * since. Entering one as a new application would date it today, generate a
 * schedule from the wrong day, and pay the principal out of a till that has
 * already paid it.
 *
 * So this takes the agreement as it was — its real date, its real daily
 * collection, every repayment already taken, and an explicit answer about
 * whose cash paid the principal — and `take_on_existing_agreement` writes it
 * with the product's rate ceiling applied, which the original 2026 cutover
 * import did not.
 */
export default async function RegisterExistingLoanPage() {
  await guardPermission(ROUTES.registerExistingLoan, 'loans:take_on');

  const [data, branding, takeOns] = await Promise.all([
    loadTakeOnFormData(),
    getCompanyBranding(),
    listLoanTakeOns({ limit: 10 }),
  ]);

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader
        eyebrow="Lending Portfolio"
        icon={FileInput}
        back={{ href: ROUTES.loans, label: 'Loans' }}
        title="Register an existing running loan"
        description="An agreement made outside this system, with its real date, its real daily collection and every repayment already taken. The schedule and the journal entry are written by the database from the figures you enter; nothing is recalculated and nothing is paid out twice."
      />

      {data.degraded ? (
        <Alert tone="warning">
          Part of this screen could not be read — the borrower list or the cash accounts.
          Reload before registering anything: a choice that is missing here is a choice
          you cannot make, not one that does not exist.
        </Alert>
      ) : null}

      {data.clients.length === 0 ? (
        <Alert tone="warning">
          There is no borrower this agreement can be registered against. A borrower must
          be on the register and either active or inactive; resolve the client&rsquo;s
          standing first.
        </Alert>
      ) : (
        <AgreementForm
          clients={data.clients}
          fundingAccounts={data.fundingAccounts}
          businessDate={businessToday()}
        />
      )}

      <section aria-labelledby="registered-heading" className="min-w-0 space-y-3">
        <h2 id="registered-heading" className="text-text text-lg font-semibold">
          Recently registered
        </h2>
        <RegisteredAgreements
          agreements={takeOns}
          timeZone={branding.branding.timezone}
        />
      </section>
    </div>
  );
}

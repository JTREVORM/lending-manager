import { notFound } from 'next/navigation';

import { LoanCollateralPanel } from '@/components/loans/loan-collateral-panel';
import { LoanGuaranteePanel } from '@/components/loans/loan-guarantee-panel';
import { LoanRecoveryPanel } from '@/components/loans/loan-recovery-panel';
import { Card } from '@/components/ui/card';
import { ROUTES } from '@/config/app';
import { contextCan } from '@/lib/auth/context';
import { guardPermission } from '@/lib/auth/guard';
import { getLoanApplicationProfile } from '@/lib/data/loan-application';
import { getLoan } from '@/lib/data/loans';
import {
  getLoanRecoveryStatus,
  listLoanCollateral,
  listLoanGuaranteeExposure,
  listLoanRecoveryActions,
} from '@/lib/data/security';
import { businessToday } from '@/lib/domain/datetime';

export const metadata = { title: 'Loan security' };

/**
 * What stands behind this loan if the borrower does not pay.
 *
 * ## Security is optional, and the screen says so
 *
 * Most products ask for none. A screen that simply omitted the section left
 * approvers wondering whether they had missed a step, so the page states the
 * product's rule either way and offers the controls where there are any.
 *
 * ## Each part behind its own capability
 *
 * Somebody who may read a loan is not automatically somebody who may read
 * what a collections officer wrote about its borrower. Collateral, the
 * guarantees' exposure and the chase are three capabilities, and a business
 * that wants the third restricted should get that from the capability rather
 * than from a screen remembering to hide a section.
 *
 * Recovery appears only once money has gone out: a draft has nothing to
 * recover by definition, and the insert trigger refuses one.
 */
export default async function LoanSecurityPage({
  params,
}: {
  readonly params: Promise<{ readonly loanId: string }>;
}) {
  const { loanId } = await params;
  const context = await guardPermission(
    `${ROUTES.loans}/${loanId}/security`,
    'loans:view',
  );

  const loan = await getLoan(loanId);

  if (loan === null) notFound();

  const canSeeCollateral = contextCan(context, 'collateral:view');
  const canSeeRecovery = contextCan(context, 'recovery:view');
  const isDisbursed = !['draft', 'pending_approval', 'approved', 'cancelled'].includes(
    loan.status,
  );

  const [collateral, guarantees, recoveryStatus, recoveryActions, profile] =
    await Promise.all([
      canSeeCollateral ? listLoanCollateral(loanId) : Promise.resolve([]),
      contextCan(context, 'guarantors:view')
        ? listLoanGuaranteeExposure(loanId)
        : Promise.resolve([]),
      canSeeRecovery && isDisbursed
        ? getLoanRecoveryStatus(loanId)
        : Promise.resolve(null),
      canSeeRecovery && isDisbursed
        ? listLoanRecoveryActions(loanId)
        : Promise.resolve([]),
      getLoanApplicationProfile(loanId),
    ]);

  const required = profile?.collateralRequired === true;

  return (
    <div className="min-w-0 space-y-5">
      <section aria-labelledby="security-heading" className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="security-heading" className="text-text text-base font-semibold">
            Security
          </h2>
          <p className="text-text-muted text-sm">
            {required
              ? `${loan.productName} requires security.`
              : `${loan.productName} does not require security. Anything recorded here is optional.`}
          </p>
        </div>

        {canSeeCollateral ? (
          <LoanCollateralPanel
            loanId={loan.id}
            items={collateral}
            // Editable while the file is still being assembled. Afterwards the
            // identity of an item is evidence and the database refuses a
            // change — releasing and realising stay available, because those
            // are the only things security is for.
            editable={
              loan.status === 'draft' ||
              loan.status === 'pending_approval' ||
              loan.status === 'approved'
            }
            canManage={contextCan(context, 'collateral:manage')}
            collateralRequired={required}
          />
        ) : (
          <Card>
            <p className="text-text-muted text-sm">
              Security held against this loan is not yours to read.
            </p>
          </Card>
        )}
      </section>

      {guarantees.length > 0 ? (
        <section aria-labelledby="guarantees-heading" className="min-w-0 space-y-3">
          <h2 id="guarantees-heading" className="text-text text-base font-semibold">
            Who stands for it
          </h2>
          <LoanGuaranteePanel
            loanId={loan.id}
            guarantees={guarantees}
            // Only on a live loan: a draft's guarantors are removed from the
            // application, and a finished loan's guarantee ended with it.
            canRelease={contextCan(context, 'guarantors:release') && isDisbursed}
          />
        </section>
      ) : null}

      {canSeeRecovery && isDisbursed ? (
        <section aria-labelledby="recovery-heading" className="min-w-0 space-y-3">
          <h2 id="recovery-heading" className="text-text text-base font-semibold">
            Recovery
          </h2>
          <LoanRecoveryPanel
            loanId={loan.id}
            status={recoveryStatus}
            actions={recoveryActions}
            canRecord={contextCan(context, 'recovery:record')}
            today={businessToday()}
          />
        </section>
      ) : null}
    </div>
  );
}

import { Banknote } from 'lucide-react';

import Link from 'next/link';

import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/states';
import { PageHeader } from '@/components/ui/page-header';
import { PortalLoanFigures } from '@/components/portal/portal-loan-figures';
import { PortalLoanPosition } from '@/components/delinquency/portal-loan-position';
import { ROUTES } from '@/config/app';
import { guardPermission } from '@/lib/auth/guard';
import { listClientDelinquency } from '@/lib/data/delinquency';
import { getPortalFeatures } from '@/lib/data/portal';
import { listClientLoans } from '@/lib/data/reports';

export const metadata = { title: 'My loans' };

/**
 * Every loan the customer has, running and finished — Polytos Phase 3, §7.
 *
 * ## Active and completed, separated rather than mixed or hidden
 *
 * A settled loan shown among the running ones invites a borrower to think they
 * still owe something on it. Removed entirely, it looks as though the business
 * has forgotten they ever paid. So both are here, under their own headings,
 * and a finished loan states what it came to rather than what is owed on it.
 *
 * ## Position and contract on one card, matched by loan id
 *
 * Two authoritative readers answer two different questions.
 * `listClientDelinquency` gives the position — what is due, what was missed,
 * what remains. `listClientLoans` gives the contract and the balance split —
 * what was borrowed, what interest was agreed, how much of each is still
 * outstanding. They are matched by loan id through a `Map` built in one pass,
 * so a position and a contract shown together are always the same loan.
 *
 * A loan present in one reader and absent from the other is survivable rather
 * than expected: a loan with no schedule is absent from the delinquency view,
 * which is the honest answer, because a loan that has not been paid out owes
 * nothing and that is a different thing from being up to date.
 */
export default async function PortalLoansPage() {
  await guardPermission(ROUTES.portalLoans, 'portal:view');
  const features = await getPortalFeatures();

  const [positions, loans] = await Promise.all([
    features.clientId === null
      ? Promise.resolve([])
      : listClientDelinquency(features.clientId),
    features.clientId === null ? Promise.resolve([]) : listClientLoans(features.clientId),
  ]);

  const contracts = new Map(loans.map((loan) => [loan.loanId, loan]));

  const current = positions.filter((position) => position.state !== 'cleared');
  const finished = positions.filter((position) => position.state === 'cleared');

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader
        eyebrow="My Loans"
        icon={Banknote}
        back={{ href: ROUTES.portal, label: 'Dashboard' }}
        title="My loans"
        description="Every loan you have taken with us, what you agreed to, and where each one stands."
      />

      {positions.length === 0 ? (
        <EmptyState
          title="You have no loans with us yet"
          description="When a loan is approved and paid out to you, it will appear here with the amount you borrowed, the interest agreed, and what is still to pay."
        />
      ) : null}

      {current.length > 0 ? (
        <section aria-labelledby="active-loans-heading" className="min-w-0 space-y-4">
          <h2 id="active-loans-heading" className="text-base">
            Loans you are still repaying
          </h2>

          {current.map((position) => {
            const loan = contracts.get(position.loanId);

            return (
              <div key={position.loanId} className="min-w-0 space-y-3">
                <PortalLoanPosition position={position} />
                {loan === undefined ? null : (
                  <PortalLoanFigures loan={loan} settled={false} />
                )}
                <p className="text-sm">
                  <Link
                    href={`${ROUTES.portalLoans}/${position.loanId}`}
                    className="text-brand-700 hover:underline"
                  >
                    See the full statement, payment plan and receipts for loan{' '}
                    {position.loanNumber}
                  </Link>
                </p>
              </div>
            );
          })}

          <Card className="min-w-0">
            <p className="text-text-muted text-sm">
              These figures are what our records show today. If anything looks wrong,
              please speak to our staff — bring your receipts and we will check it with
              you.
            </p>
          </Card>
        </section>
      ) : null}

      {finished.length > 0 ? (
        <section aria-labelledby="completed-loans-heading" className="min-w-0 space-y-4">
          <h2 id="completed-loans-heading" className="text-base">
            Loans you have finished paying
          </h2>

          {finished.map((position) => {
            const loan = contracts.get(position.loanId);

            return (
              <div key={position.loanId} className="min-w-0 space-y-3">
                <PortalLoanPosition position={position} />
                {loan === undefined ? null : (
                  <PortalLoanFigures loan={loan} settled={true} />
                )}
                <p className="text-sm">
                  <Link
                    href={`${ROUTES.portalLoans}/${position.loanId}`}
                    className="text-brand-700 hover:underline"
                  >
                    See the full statement and receipts for loan {position.loanNumber}
                  </Link>
                </p>
              </div>
            );
          })}
        </section>
      ) : null}
    </div>
  );
}

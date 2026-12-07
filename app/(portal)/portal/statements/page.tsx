import { Receipt } from 'lucide-react';

import Link from 'next/link';

import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/states';
import { PageHeader } from '@/components/ui/page-header';
import { PortalPaymentHistory } from '@/components/payments/portal-payment-history';
import { ROUTES } from '@/config/app';
import { guardPermission } from '@/lib/auth/guard';
import { getPortalBranding } from '@/lib/data/company';
import { listClientPayments } from '@/lib/data/payments';
import { getPortalFeatures } from '@/lib/data/portal';
import { listClientLoans } from '@/lib/data/reports';
import { getPaymentChannels } from '@/lib/data/finance';
import { paymentMethodLabels } from '@/lib/domain/payment';
import { DateValue } from '@/components/ui/data-value';
import { Money } from '@/components/ui/money';

export const metadata = { title: 'Statements and receipts' };

/**
 * Where a customer finds the paper — Polytos Phase 3, §7.
 *
 * ## It is an index, not a document
 *
 * Each loan already has a complete printable statement at
 * `/portal/loans/[loanId]`: the agreement, the plan, every payment and the
 * balance, rendered with `audience="client"` so no staff attribution and no
 * internal note reaches it. This page is the list of those statements plus
 * every receipt number, which is what a customer coming here actually wants —
 * the document for *this* loan, or the receipt for *that* payment.
 *
 * Rebuilding a second statement renderer here would have meant two documents
 * for one loan, free to disagree. §7's "receipts and statements" is a place to
 * find them, not a new format.
 *
 * ## A member's savings statement is a separate document
 *
 * It is linked rather than embedded, and only for a member, because a savings
 * statement is an account history and a loan statement is a contract: putting
 * both under one heading would invite a reader to total them.
 *
 * ## Why there is no download button
 *
 * The statement pages carry a print control, which produces a PDF through the
 * browser on any device. A server-rendered download would be a second
 * rendering path to keep in step with the first, for a document a customer can
 * already save.
 */
export default async function PortalStatementsPage() {
  await guardPermission(ROUTES.portalStatements, 'portal:view');
  const features = await getPortalFeatures();

  const [loans, payments, branding, channels] = await Promise.all([
    features.clientId === null ? Promise.resolve([]) : listClientLoans(features.clientId),
    features.clientId === null
      ? Promise.resolve([])
      : listClientPayments(features.clientId),
    getPortalBranding(),
    // Phase 7, F17. The channel register, so a payment reads as the name
    // the business registered rather than a readable code. Any signed-in
    // reader may select it (payment_channels_select_signed_in), this
    // member included, and the row says nothing confidential.
    getPaymentChannels(),
  ]);

  // Statements exist for loans that were paid out. A draft or a cancelled
  // application has no agreement to state and no payments against it, so
  // offering a statement for one would open a document with nothing in it.
  const statementLoans = loans.filter((loan) => loan.disbursedAt !== null);

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader
        eyebrow="Statements and Receipts"
        icon={Receipt}
        back={{ href: ROUTES.portal, label: 'Dashboard' }}
        title="Statements and receipts"
        description="Your loan statements, and the receipt number for every payment you have made."
      />

      <section aria-labelledby="statements-heading" className="min-w-0 space-y-3">
        <h2 id="statements-heading" className="text-base">
          Loan statements
        </h2>

        {statementLoans.length === 0 ? (
          <EmptyState
            title="You have no loan statements yet"
            description="A statement is available for each loan once it has been paid out to you. It shows the agreement, the payment plan, every payment and the balance."
          />
        ) : (
          <ul className="min-w-0 space-y-2">
            {statementLoans.map((loan) => (
              <li key={loan.loanId}>
                <Card className="min-w-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="text-text text-sm font-semibold">
                      Loan <span className="font-mono">{loan.loanNumber}</span>
                    </h3>
                    <span className="text-text-muted text-xs">
                      {loan.clearedAt === null ? 'Still being repaid' : 'Fully repaid'}
                    </span>
                  </div>
                  <dl className="mt-2 grid min-w-0 gap-2 sm:grid-cols-3">
                    <div className="min-w-0">
                      <dt className="text-text-muted text-xs">Amount borrowed</dt>
                      <dd className="text-text text-sm tabular-nums">
                        <Money amount={loan.principalAmount} />
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-text-muted text-xs">Paid out on</dt>
                      <dd className="text-text text-sm">
                        <DateValue value={loan.disbursedAt} />
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-text-muted text-xs">Payments recorded</dt>
                      <dd className="text-text text-sm tabular-nums">
                        {loan.postedPaymentCount}
                      </dd>
                    </div>
                  </dl>
                  <Link
                    href={`${ROUTES.portalLoans}/${loan.loanId}`}
                    className="text-brand-700 mt-3 inline-block text-sm hover:underline"
                  >
                    Open and print this statement
                  </Link>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="receipts-heading" className="min-w-0 space-y-3">
        <h2 id="receipts-heading" className="text-base">
          Your receipts
        </h2>

        {payments.length === 0 ? (
          <EmptyState
            title="No receipts yet"
            description="Every payment you make is recorded with a receipt number. They will all appear here."
          />
        ) : (
          <>
            <PortalPaymentHistory
              payments={payments}
              timeZone={branding.timezone}
              methodLabels={paymentMethodLabels(channels)}
            />
            <p className="text-text-muted text-sm">
              Quote the receipt number whenever you ask us about a payment. If you hold a
              paper receipt that is not listed here, please bring it in and we will check
              it with you.
            </p>
          </>
        )}
      </section>

      {features.savings ? (
        <Card className="min-w-0">
          <h2 className="text-text text-base font-semibold">Your savings statement</h2>
          <p className="text-text-muted mt-1 text-sm">
            Your savings account has its own statement — every deposit and withdrawal with
            its date and reference.{' '}
            <Link href={ROUTES.portalSavings} className="text-brand-700 hover:underline">
              Open it under My Savings
            </Link>
            .
          </p>
        </Card>
      ) : null}
    </div>
  );
}

import { CalendarDays } from 'lucide-react';

import Link from 'next/link';

import { Alert } from '@/components/ui/alert';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/states';
import { Money } from '@/components/ui/money';
import { PageHeader } from '@/components/ui/page-header';
import { DateValue } from '@/components/ui/data-value';
import { PortalPaymentHistory } from '@/components/payments/portal-payment-history';
import { PortalRepaymentSchedule } from '@/components/portal/portal-repayment-schedule';
import { ROUTES } from '@/config/app';
import { guardPermission } from '@/lib/auth/guard';
import { getPortalBranding } from '@/lib/data/company';
import { listClientDelinquency } from '@/lib/data/delinquency';
import { listClientPayments } from '@/lib/data/payments';
import { getPortalFeatures } from '@/lib/data/portal';
import { getLoanStatement } from '@/lib/data/reports';
import { getPaymentChannels } from '@/lib/data/finance';
import { paymentMethodLabels } from '@/lib/domain/payment';

export const metadata = { title: 'Repayments' };

/**
 * The customer's repayment plan and what they have paid — Polytos Phase 3, §7.
 *
 * Four of §7's required sections live here, because a customer asking about
 * repayment is asking one question with four parts: what is the plan, which
 * parts of it have I missed, when is the next one, and what have I already
 * paid. Splitting those across four destinations would make a borrower who is
 * behind navigate to assemble their own position.
 *
 * ## The schedule comes from the stored plan, never from a recalculation
 *
 * `getLoanStatement` reads `loan_installment_coverage`, which joins each
 * stored installment to what has actually been allocated against it. So every
 * row says what was agreed, what has been paid towards it and what is left,
 * and no due date or amount on this page was computed while rendering it.
 *
 * Installments are written only by `generate_loan_schedule`, which runs as the
 * table owner, and both schedule tables refuse every UPDATE and DELETE — so
 * the plan a customer reads here is the plan the database computed from their
 * contract and nobody has since edited.
 *
 * ## Why the statement reader, once per running loan
 *
 * A borrower has one or two running loans, so this is one or two reads rather
 * than a join this application would have to write and keep correct. Settled
 * loans are deliberately not expanded: their plan is complete, and a finished
 * schedule belongs on the loan's own statement rather than on the page a
 * customer opens to find out what to pay next.
 */
export default async function PortalRepaymentsPage() {
  await guardPermission(ROUTES.portalRepayments, 'portal:view');
  const features = await getPortalFeatures();

  const [positions, payments, branding, channels] = await Promise.all([
    features.clientId === null
      ? Promise.resolve([])
      : listClientDelinquency(features.clientId),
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

  const current = positions.filter((position) => position.state !== 'cleared');

  // One statement per running loan, for the stored installments. Sequential
  // inside `Promise.all` rather than one at a time: a borrower with two loans
  // should not wait for the first before the second starts.
  const schedules = await Promise.all(
    current.map(async (position) => ({
      position,
      statement: await getLoanStatement(position.loanId),
    })),
  );

  const nextDue = current
    .map((position) => position.oldestUnpaidDueDate)
    .filter((date): date is NonNullable<typeof date> => date !== null)
    .toSorted()[0];

  const overdue = current.filter((position) => position.missedInstallmentCount > 0);

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader
        eyebrow="Repayments"
        icon={CalendarDays}
        back={{ href: ROUTES.portal, label: 'Dashboard' }}
        title="Repayments"
        description="Your payment plan, what falls due next, and every payment you have made."
      />

      {positions.length === 0 ? (
        <EmptyState
          title="You have no repayment plan yet"
          description="A payment plan is created when a loan is paid out to you. It will show every collection date and what is due on each."
        />
      ) : null}

      {current.length > 0 ? (
        <Card className="min-w-0">
          <h2 className="text-text text-base font-semibold">Your next payment</h2>
          {nextDue === undefined ? (
            <p className="text-text-muted mt-1 text-sm">
              Nothing is outstanding on your running loans today.
            </p>
          ) : (
            <p className="text-text mt-1">
              <span className="text-lg font-semibold">
                <DateValue value={nextDue} />
              </span>
              <span className="text-text-muted block text-sm">
                The earliest collection date still unpaid across your loans. Each
                loan&rsquo;s own dates are in its plan below.
              </span>
            </p>
          )}
        </Card>
      ) : null}

      {overdue.length > 0 ? (
        <section aria-labelledby="overdue-heading" className="min-w-0 space-y-3">
          <h2 id="overdue-heading" className="text-base">
            Payments you have missed
          </h2>

          {overdue.map((position) => (
            <Alert key={position.loanId} tone="warning">
              <span className="font-medium">
                Loan <span className="font-mono">{position.loanNumber}</span> —{' '}
                {position.missedInstallmentCount === 1
                  ? '1 missed payment'
                  : `${String(position.missedInstallmentCount)} missed payments`}
                , <Money amount={position.arrearsAmount} /> in all
                {position.daysPastDue > 0
                  ? `, the oldest ${
                      position.daysPastDue === 1
                        ? '1 day'
                        : `${String(position.daysPastDue)} days`
                    } ago`
                  : ''}
                .
              </span>{' '}
              Missed payments are added to what you owe now. They do not add extra
              interest. The rows marked below show which collections they are.
            </Alert>
          ))}
        </section>
      ) : null}

      {/*
        One anchor over all the per-loan plans. The dashboard's "Payment
        Schedule" tile and the "See your full schedule" link both point here,
        so they land on the plan rather than at the top of a page whose first
        section is something else. Each loan keeps its own heading inside.
      */}
      <div id="payment-schedule" className="min-w-0 scroll-mt-24 space-y-3">
        {schedules.map(({ position, statement }) =>
          statement === null ? null : (
            <PortalRepaymentSchedule
              key={position.loanId}
              loanNumber={position.loanNumber}
              loanId={position.loanId}
              schedule={statement.schedule}
              businessDate={position.businessDate}
            />
          ),
        )}
      </div>

      <section
        aria-labelledby="repayment-history-heading"
        className="min-w-0 scroll-mt-24 space-y-3"
      >
        <h2 id="repayment-history-heading" className="text-base">
          Payments you have made
        </h2>

        {payments.length === 0 ? (
          <EmptyState
            title="No payments recorded yet"
            description="Once you make a payment it will appear here with its receipt number and the date it was received."
          />
        ) : (
          <>
            <PortalPaymentHistory
              payments={payments}
              timeZone={branding.timezone}
              methodLabels={paymentMethodLabels(channels)}
            />
            <p className="text-text-muted text-sm">
              Quote the receipt number if you ever need to ask about a payment. Every
              receipt is also under{' '}
              <Link
                href={ROUTES.portalStatements}
                className="text-brand-700 hover:underline"
              >
                Statements and Receipts
              </Link>
              .
            </p>
          </>
        )}
      </section>
    </div>
  );
}

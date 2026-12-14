import { Receipt } from 'lucide-react';

import Link from 'next/link';
import { notFound } from 'next/navigation';

import { PaymentRecorded } from '@/components/payments/payment-recorded';
import { PaymentReceipt } from '@/components/payments/payment-receipt';
import { PaymentCorrection } from '@/components/payments/payment-correction';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { DataTable, TableCell, TableHead, TableRow } from '@/components/ui/data-table';
import { Money } from '@/components/ui/money';
import { ROUTES } from '@/config/app';
import { contextCan } from '@/lib/auth/context';
import { guardPermission } from '@/lib/auth/guard';
import { getDocumentBranding } from '@/lib/data/company';
import { getPaymentChannels } from '@/lib/data/finance';
import { getPayment, getPaymentAllocations } from '@/lib/data/payments';
import { getLoan } from '@/lib/data/loans';
import { formatInstant } from '@/lib/domain/datetime';
import {
  paymentMethodLabel,
  paymentMethodLabels,
  PAYMENT_STATUS_LABELS,
} from '@/lib/domain/payment';
import { DateValue } from '@/components/ui/data-value';
import { PageHeader } from '@/components/ui/page-header';

export const metadata = { title: 'Payment' };

/**
 * One payment, its receipt and how it was applied.
 *
 * A missing payment and an unauthorised one both render the same not-found
 * page: distinguishing them would confirm a payment exists to somebody who
 * may not see it.
 */
export default async function PaymentDetailPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly paymentId: string }>;
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { paymentId } = await params;
  const query = await searchParams;

  // The *only* thing the query string decides is whether the confirmation
  // panel appears. Every figure in it is read from the payment record below.
  // A confirmation assembled from query parameters is one anybody can forge
  // by editing the address bar, and a borrower photographing that screen
  // would have a receipt for a payment nobody took.
  const justRecorded = query.recorded === '1';
  const context = await guardPermission(
    `${ROUTES.payments}/${paymentId}`,
    'payments:view',
  );

  const payment = await getPayment(paymentId);

  if (payment === null) notFound();

  const [allocations, branding, loan, channels] = await Promise.all([
    getPaymentAllocations(paymentId),
    getDocumentBranding(),
    getLoan(payment.loanId),
    // Phase 7, F17: the channel register names the method. On a receipt this
    // matters more than anywhere else — a borrower's proof of payment should
    // not read `sacco_counter`.
    getPaymentChannels(),
  ]);

  const methodLabels = paymentMethodLabels(channels);

  const isReversed = payment.status === 'reversed';

  return (
    <div className="min-w-0 space-y-6">
      {justRecorded && !isReversed ? (
        <PaymentRecorded
          paymentNumber={payment.paymentNumber}
          amount={payment.amount}
          clientName={payment.clientName}
          clientId={payment.clientId}
          loanNumber={payment.loanNumber}
          loanId={payment.loanId}
          paymentMethod={payment.paymentMethod}
          receivedAt={payment.receivedAt}
          outstandingAfter={payment.outstandingAfter}
          timeZone={branding.timezone}
          methodLabels={methodLabels}
        />
      ) : null}

      <PageHeader
        eyebrow="Collections"
        icon={Receipt}
        back={{ href: ROUTES.payments, label: 'Payments' }}
        title={
          /* Struck through when the payment has been reversed, the way the
             register and the borrower's own history show it. This page is
             where a staff member comes to look at a reversal, so it is the
             worst place for the figure to read as though the money were still
             received. */
          <Money amount={payment.amount} struck={isReversed} />
        }
        status={
          <Badge tone={isReversed ? 'danger' : 'success'}>
            {PAYMENT_STATUS_LABELS[payment.status]}
          </Badge>
        }
        description={<span className="font-mono">{payment.paymentNumber}</span>}
      />

      {/* --- The record ------------------------------------------------- */}
      <section aria-labelledby="record-heading" className="min-w-0 space-y-3">
        <h2 id="record-heading" className="text-text text-lg font-semibold">
          Record
        </h2>

        <Card>
          <dl className="grid min-w-0 gap-4 sm:grid-cols-2">
            <Detail label="Borrower">
              <Link
                href={`${ROUTES.clients}/${payment.clientId}`}
                className="text-accent underline-offset-2 hover:underline"
              >
                {payment.clientName}
              </Link>{' '}
              <span className="text-text-muted font-mono text-sm">
                {payment.clientNumber}
              </span>
            </Detail>
            <Detail label="Loan">
              <Link
                href={`${ROUTES.loans}/${payment.loanId}`}
                className="text-accent font-mono underline-offset-2 hover:underline"
              >
                {payment.loanNumber}
              </Link>
            </Detail>
            <Detail label="Amount">
              <span className="font-semibold tabular-nums">
                <Money amount={payment.amount} struck={isReversed} />
              </span>
            </Detail>
            <Detail label="Method">
              {paymentMethodLabel(payment.paymentMethod, methodLabels)}
            </Detail>
            {payment.externalReference === null ? null : (
              <Detail label="Transaction reference">
                <span className="font-mono break-all">{payment.externalReference}</span>
              </Detail>
            )}
            <Detail label="Received">
              <DateValue
                value={payment.receivedAt}
                variant="datetime"
                timeZone={branding.timezone}
              />
            </Detail>
            <Detail label="Recorded by">{payment.recordedByLabel}</Detail>
            {payment.isLegacyOpening ? (
              /* Said on the record, not only in the Correction section,
                 because the figures above read exactly like a receipt and
                 this one is not one. A staff member reconciling the day's
                 cash needs to know that none of this money passed through a
                 drawer. */
              <Detail label="Origin">
                Carried over from the previous register at cutover. Not money received at
                a counter; no cash account was credited.
              </Detail>
            ) : null}
            <Detail label="Borrower name on the receipt">
              {payment.clientNameAtPayment}
            </Detail>

            {payment.notes === null ? null : (
              <div className="min-w-0 sm:col-span-2">
                <dt className="text-text-muted text-sm">Note</dt>
                <dd className="text-text mt-1 break-words whitespace-pre-wrap">
                  {payment.notes}
                </dd>
              </div>
            )}

            {isReversed ? (
              <>
                <Detail label="Reversed">
                  {payment.reversedAt === null
                    ? '—'
                    : formatInstant(payment.reversedAt, {
                        timeZone: branding.timezone,
                      })}
                </Detail>
                <Detail label="Reversed by">{payment.reversedByLabel ?? '—'}</Detail>
                <div className="min-w-0 sm:col-span-2">
                  <dt className="text-text-muted text-sm">Reason</dt>
                  <dd className="text-text mt-1 break-words whitespace-pre-wrap">
                    {payment.reversalReason ?? '—'}
                  </dd>
                </div>
              </>
            ) : null}
          </dl>
        </Card>
      </section>

      {/* --- How it was applied ----------------------------------------- */}
      <section aria-labelledby="allocation-heading" className="min-w-0 space-y-3">
        <h2 id="allocation-heading" className="text-text text-lg font-semibold">
          How it was applied
        </h2>

        {allocations.length === 0 ? (
          <Card>
            <p className="text-text-muted text-sm">No allocations are recorded.</p>
          </Card>
        ) : (
          <DataTable caption="Allocations: collection number, principal, interest and total applied">
            <thead>
              <tr>
                <TableHead width="count">Collection</TableHead>
                <TableHead width="money" align="numeric">
                  Principal
                </TableHead>
                <TableHead width="money" align="numeric">
                  Interest
                </TableHead>
                <TableHead width="money" align="numeric">
                  Applied
                </TableHead>
              </tr>
            </thead>
            <tbody>
              {allocations.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell header width="count" className="font-normal">
                    {entry.installmentNumber}
                  </TableCell>
                  <TableCell width="money" align="numeric">
                    <Money amount={entry.allocatedPrincipal} />
                  </TableCell>
                  <TableCell width="money" align="numeric">
                    <Money amount={entry.allocatedInterest} />
                  </TableCell>
                  <TableCell width="money" align="numeric" className="font-medium">
                    <Money amount={entry.allocatedAmount} />
                  </TableCell>
                </TableRow>
              ))}
            </tbody>
          </DataTable>
        )}

        <p className="text-text-muted text-sm">
          Oldest collection first, and each collection&rsquo;s interest before its
          principal.
          {isReversed
            ? ' These allocations are kept as history; because the payment is reversed, they no longer count toward the balance.'
            : ''}
        </p>
      </section>

      {/* --- The receipt ------------------------------------------------ */}
      <section
        id="receipt"
        aria-labelledby="receipt-heading"
        className="min-w-0 space-y-3"
      >
        <h2 id="receipt-heading" className="text-text text-lg font-semibold">
          Receipt
        </h2>

        <PaymentReceipt
          branding={branding}
          paymentNumber={payment.paymentNumber}
          receivedAt={payment.receivedAt}
          clientName={payment.clientNameAtPayment}
          clientNumber={payment.clientNumber}
          loanNumber={payment.loanNumber}
          amount={payment.amount}
          paymentMethod={payment.paymentMethod}
          externalReference={payment.externalReference}
          outstandingBefore={payment.outstandingBefore}
          outstandingAfter={payment.outstandingAfter}
          recordedByLabel={payment.recordedByLabel}
          timeZone={branding.timezone}
          reversedAt={payment.reversedAt}
          reversalReason={payment.reversalReason}
          allocations={allocations}
          methodLabels={methodLabels}
        />
      </section>

      {/* --- Reversal --------------------------------------------------- */}
      {contextCan(context, 'payments:reverse') ? (
        <section aria-labelledby="reversal-heading" className="min-w-0 space-y-3">
          <h2 id="reversal-heading" className="text-text text-lg font-semibold">
            Correction
          </h2>

          {/* Which control the Owner gets is a decision about what kind of
              record this is, so it lives with the components and is tested
              there. A carried-over opening paid-to-date is not a receipt and
              cannot be reversed; see `PaymentCorrection`. */}
          <PaymentCorrection
            paymentId={payment.id}
            paymentNumber={payment.paymentNumber}
            amount={payment.amount}
            loanNumber={payment.loanNumber}
            willReopenLoan={loan?.status === 'cleared'}
            alreadyReversed={isReversed}
            isLegacyOpening={payment.isLegacyOpening}
          />
        </section>
      ) : null}
    </div>
  );
}

function Detail({
  label,
  children,
}: {
  readonly label: string;
  readonly children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-text-muted text-sm">{label}</dt>
      <dd className="text-text mt-0.5 break-words">{children}</dd>
    </div>
  );
}

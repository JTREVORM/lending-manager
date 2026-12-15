import { ArrowRight, FileText } from 'lucide-react';
import Link from 'next/link';

import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/states';
import { Money } from '@/components/ui/money';
import { DateValue } from '@/components/ui/data-value';
import { ROUTES } from '@/config/app';
import type { PaymentSummary } from '@/lib/data/payments';
import type { PaymentMethod } from '@/lib/domain/payment';

/**
 * The payments most recently recorded against this borrower — §H.
 *
 * ## Each line carries its receipt number, because that is what a dispute
 * turns on
 *
 * A customer who believes a payment is missing comes to the counter with a
 * paper receipt. The number on that paper is the only thing that ties it to a
 * row, so it is on every line here, in a monospace face, and it is what the
 * *View receipt* link opens.
 *
 * ## A reversed payment is shown, struck through, and labelled
 *
 * Removing it would be worse than showing it: a customer who saw a payment
 * yesterday and cannot find it today has lost confidence in the whole page,
 * and a reversal is a thing they are entitled to know happened. `Money`'s
 * `struck` carries a title as well as a line through the figure, because a
 * line through a number is easy to miss and impossible to hear.
 *
 * ## Payment method as the business named it
 *
 * `methodLabels` comes from the channel register, so a payment reads as the
 * name the lender registered rather than as a code. An unknown key falls back
 * to the key, which is what the screens showed before the register existed.
 *
 * ## Nothing here records anything
 *
 * This is a list of what staff have already posted. There is no control to
 * add, amend or reverse a payment, and there must not be: every transaction in
 * this system is recorded by an authorised member of staff against a receipt.
 */
export function RecentRepayments({
  payments,
  methodLabels,
}: {
  readonly payments: readonly PaymentSummary[];
  readonly methodLabels: Readonly<Record<PaymentMethod, string>>;
}) {
  return (
    <Card className="min-w-0">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="t-card-title text-text">Recent payments</h2>
        <Link
          href={`${ROUTES.portalRepayments}#repayment-history-heading`}
          className="text-brand-700 text-xs font-semibold hover:underline"
        >
          View payment history
        </Link>
      </div>

      {payments.length === 0 ? (
        <EmptyState
          className="mt-3"
          title="No payments recorded yet"
          description="When our staff record a payment from you, it will appear here with its receipt number and the date it was received."
        />
      ) : (
        <ul className="divide-border mt-2 min-w-0 divide-y">
          {payments.map((payment) => {
            const reversed = payment.status === 'reversed';

            return (
              <li
                key={payment.id}
                className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2.5"
              >
                <div className="min-w-0">
                  <p className="text-text min-w-0 text-sm font-semibold">
                    <Money amount={payment.amount} struck={reversed} />
                    {reversed ? (
                      <Badge tone="danger" className="ml-2 align-middle">
                        Reversed
                      </Badge>
                    ) : null}
                  </p>
                  <p className="text-text-muted text-[11px] leading-snug">
                    <DateValue value={payment.receivedAt} />
                    {' · '}
                    {methodLabels[payment.paymentMethod] ?? payment.paymentMethod}
                    {' · receipt '}
                    <span className="font-mono">{payment.paymentNumber}</span>
                  </p>
                </div>

                <Link
                  href={`${ROUTES.portalLoans}/${payment.loanId}`}
                  className="text-brand-700 inline-flex shrink-0 items-center gap-1 text-xs font-semibold hover:underline"
                >
                  <FileText aria-hidden="true" className="size-3.5" />
                  View receipt
                  <span className="sr-only"> for payment {payment.paymentNumber}</span>
                  <ArrowRight aria-hidden="true" className="size-3" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

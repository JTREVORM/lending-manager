import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Money } from '@/components/ui/money';
import { toUgx } from '@/lib/domain/money';
import {
  paymentMethodLabel,
  type PaymentMethodLabels,
  type PaymentMethod,
  type PaymentStatus,
} from '@/lib/domain/payment';
import { DateValue } from '@/components/ui/data-value';

/**
 * A borrower's own payment history, in the portal.
 *
 * ## What a borrower sees, and what they do not
 *
 * They see what they handed over: the date, the amount, how it was paid, the
 * receipt number to quote, and whether it still stands.
 *
 * They do **not** see who took the money, any internal note, the loan's
 * review history, or any staff attribution. Those are operational records
 * about the business's own handling, not facts about the borrower's payment,
 * and the policy on `loan_payments` would return them — so leaving them out is
 * this component's job rather than the database's.
 *
 * ## A reversed payment is shown, not hidden
 *
 * If a borrower holds a receipt the business has since withdrawn, the worst
 * possible outcome is a portal that shows no trace of it. So the row stays,
 * struck through and labelled, and the explanatory line tells them to ask.
 *
 * ## Cards, not a table
 *
 * This is the one screen in the system most likely to be read on a cheap phone
 * held one-handed, so there is no table rendering at all — the card layout is
 * the layout at every width.
 */
export function PortalPaymentHistory({
  payments,
  timeZone,
  methodLabels,
}: {
  readonly payments: readonly {
    readonly id: string;
    readonly paymentNumber: string;
    readonly loanNumber: string;
    readonly amount: number;
    readonly paymentMethod: PaymentMethod;
    readonly status: PaymentStatus;
    readonly receivedAt: string;
  }[];
  readonly timeZone: string;
  /**
   * Display names for the payment channels, from the register. Phase 7, F17:
   * a method is a code whose name is data, so a screen that named it from a
   * map compiled into this file would show a code for a channel registered
   * after the release. Optional, because `paymentMethodLabel` falls back to
   * the four historical names and then to the code made readable.
   */
  readonly methodLabels?: PaymentMethodLabels;
}) {
  const totalPosted = payments
    .filter((payment) => payment.status === 'posted')
    .reduce((sum, payment) => sum + payment.amount, 0);

  return (
    <div className="min-w-0 space-y-3">
      <Card>
        <dl className="min-w-0">
          <dt className="text-text-muted text-sm">Total you have paid</dt>
          <dd className="text-text text-2xl font-semibold tabular-nums">
            <Money amount={toUgx(totalPosted)} />
          </dd>
          <dd className="text-text-muted text-xs">
            Across {payments.filter((p) => p.status === 'posted').length} payment
            {payments.filter((p) => p.status === 'posted').length === 1 ? '' : 's'}
          </dd>
        </dl>
      </Card>

      <ul className="min-w-0 space-y-2">
        {payments.map((payment) => {
          const isReversed = payment.status === 'reversed';

          return (
            <li
              key={payment.id}
              className="border-border bg-surface min-w-0 rounded-lg border p-3"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-text font-medium">
                  <DateValue value={payment.receivedAt} timeZone={timeZone} />
                </span>
                <Money
                  amount={toUgx(payment.amount)}
                  struck={isReversed}
                  tone={isReversed ? 'muted' : 'default'}
                  weight={isReversed ? 'medium' : 'semibold'}
                />
              </div>

              <div className="text-text-muted mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                <span>
                  Receipt <span className="font-mono">{payment.paymentNumber}</span>
                </span>
                <span>{paymentMethodLabel(payment.paymentMethod, methodLabels)}</span>
                <span className="font-mono">{payment.loanNumber}</span>
                {isReversed ? <Badge tone="danger">Reversed</Badge> : null}
              </div>

              {isReversed ? (
                <p className="text-text-muted mt-2 text-xs">
                  This payment was withdrawn and does not count toward your loan. Please
                  ask our staff if you were not expecting this.
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

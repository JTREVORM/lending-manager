import { RowLink } from '@/components/ui/row-link';

import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { ReportEmpty } from '@/components/reports/report-empty';
import { Money } from '@/components/ui/money';
import { ROUTES } from '@/config/app';
import { paymentMethodLabel, type PaymentMethodLabels } from '@/lib/domain/payment';
import type { RecentPayment } from '@/lib/data/dashboard';
import { DateValue } from '@/components/ui/data-value';

/**
 * The last few payments taken.
 *
 * Reversed payments are listed and marked, never hidden. Somebody glancing at
 * this panel needs to know that this morning's payment has since been
 * withdrawn — that is the single most useful thing the panel can tell them —
 * and the amount is struck through so it is not read as money in hand.
 *
 * A receipt on an agreement a restatement withdrew is marked differently. It
 * was posted and was never reversed, so it is not struck through: the money
 * did arrive. What it is not is money this panel may add up, because the same
 * receipt has been carried onto the corrected agreement and counted there. It
 * is labelled "Carried forward" and muted, which is the honest description of
 * a receipt that is real, is not reversed, and belongs to another record.
 */
export function RecentPayments({
  payments,
  timeZone,
  methodLabels,
}: {
  readonly payments: readonly RecentPayment[];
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
  if (payments.length === 0) {
    return (
      <ReportEmpty
        title="No payments recorded yet"
        description="Payments appear here as soon as they are recorded at the counter."
      />
    );
  }

  return (
    <Card className="min-w-0">
      <ul className="divide-border min-w-0 divide-y">
        {payments.map((payment) => (
          <li
            key={payment.paymentId}
            className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2 first:pt-0 last:pb-0"
          >
            <div className="min-w-0">
              <RowLink
                href={`${ROUTES.payments}/${payment.paymentId}`}
                className="text-brand-700 font-mono text-sm hover:underline"
              >
                {payment.paymentNumber}
              </RowLink>
              <p className="text-text min-w-0 text-sm break-words">
                {payment.clientName === '' ? 'Client' : payment.clientName} ·{' '}
                <span className="font-mono">{payment.loanNumber}</span>
              </p>
              <p className="text-text-muted text-xs">
                <DateValue
                  value={payment.receivedAt}
                  variant="datetime"
                  timeZone={timeZone}
                />{' '}
                · {paymentMethodLabel(payment.paymentMethod, methodLabels)} ·{' '}
                {payment.recordedByLabel}
              </p>
            </div>

            <div className="shrink-0 text-right">
              <p>
                {/* The strike lives on `Money` rather than on this paragraph,
                    so it travels with the figure. A line through a wrapper is
                    a line through whatever the wrapper happens to contain. */}
                <Money
                  amount={payment.amount}
                  struck={!payment.isEffective}
                  tone={
                    payment.isEffective && !payment.isSuperseded ? 'default' : 'muted'
                  }
                />
              </p>
              {payment.isEffective ? null : <Badge tone="danger">Reversed</Badge>}
              {payment.isEffective && payment.isSuperseded ? (
                <Badge tone="neutral">Carried forward</Badge>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

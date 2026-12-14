import { Alert } from '@/components/ui/alert';
import { PaymentReversalPanel } from '@/components/payments/payment-reversal-panel';

/**
 * The Correction section of a payment's page.
 *
 * ## Why this is a component and not three lines in the page
 *
 * Because it makes a decision, and the decision is worth a test. Two kinds of
 * row live in `loan_payments` and only one of them is a receipt:
 *
 *   * a **payment**, which somebody received at a counter. It can be reversed:
 *     the record stays, its allocations stay, and a contra journal gives the
 *     money back.
 *   * an **opening paid-to-date**, written once per loan by the legacy import
 *     to carry what a borrower had already repaid before this system existed.
 *     No cash arrived, no `loan_repayment` journal was posted for it, and what
 *     settles it in the books is the loan's own `legacy_loan_opening` entry,
 *     against Owner Capital.
 *
 * Reversing the second would post `Dr 1200 / Dr 4100 / Cr <branch cash>`: a
 * refund of cash the business never took and a withdrawal of income it never
 * earned. It would also *succeed*, wherever the till held enough to absorb the
 * payout, leaving a book that balances and is wrong.
 *
 * ## Hiding the control is not the protection
 *
 * The database refuses the operation at three independent layers —
 * `reverse_payment`, the `loan_payments` table guard, and
 * `post_reversal_journal` — and would refuse it to a caller that never saw
 * this page. What this component decides is only what the Owner is shown.
 *
 * It shows the explanation rather than a disabled button for the same reason
 * the refusals are written in sentences: a control that fails teaches nothing,
 * and a staff member who cannot see *why* reaches for a workaround. The
 * workaround, in this business, was registering a second client record.
 */
export function PaymentCorrection({
  paymentId,
  paymentNumber,
  amount,
  loanNumber,
  willReopenLoan,
  alreadyReversed,
  isLegacyOpening,
}: {
  readonly paymentId: string;
  readonly paymentNumber: string;
  readonly amount: number;
  readonly loanNumber: string;
  /** Is the loan currently cleared, so that reversing would reopen it? */
  readonly willReopenLoan: boolean;
  readonly alreadyReversed: boolean;
  /** Is this the paid-to-date carried over for the loan at cutover? */
  readonly isLegacyOpening: boolean;
}) {
  if (isLegacyOpening) {
    return (
      <Alert tone="info" title="This record cannot be reversed">
        <p>
          {paymentNumber} is the opening paid-to-date carried over for {loanNumber} when
          this system took over the paper register. It is not a receipt: no cash was
          received at a counter, and no cash account was credited.
        </p>
        <p className="mt-2">
          Reversing it would record a refund of money the business never took, and
          withdraw interest it never earned. If the figure carried over is wrong, the
          loan&rsquo;s opening position is corrected instead — ask the Owner, who can
          restate it with a reason and an adjustment that balances.
        </p>
      </Alert>
    );
  }

  return (
    <PaymentReversalPanel
      paymentId={paymentId}
      paymentNumber={paymentNumber}
      amount={amount}
      loanNumber={loanNumber}
      willReopenLoan={willReopenLoan}
      alreadyReversed={alreadyReversed}
    />
  );
}

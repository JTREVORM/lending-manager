import { Info } from 'lucide-react';

/**
 * How payments actually get recorded — the authorization's §J.
 *
 * ## Why a standing notice rather than nothing
 *
 * The portal is financially read-only: a customer can read every figure and
 * change none of them, and there is no *Pay now*, *Deposit* or *Withdraw*
 * control anywhere in it. That is the correct design — every transaction is
 * recorded by authorised staff against a receipt — but an interface that shows
 * a balance and offers no way to settle it invites one of two wrong
 * conclusions: that the page is broken, or that a payment made at the counter
 * this morning has been ignored.
 *
 * So the page says plainly who records payments and when the figures move. It
 * is one short paragraph, in the page's own voice, placed under the figures it
 * explains rather than above them — a customer who came to read a balance
 * should reach the balance first.
 *
 * ## It is also the honest answer to "when will this update"
 *
 * A payment appears here once it has been *posted*, which is after a receipt
 * has been confirmed. Saying "immediately" would be a promise about a counter
 * process this application does not control; saying nothing leaves a borrower
 * refreshing the page.
 */
export function ReadOnlyNotice() {
  return (
    <div className="border-border bg-surface-sunken min-w-0 rounded-lg border p-3 sm:p-4">
      <div className="flex min-w-0 gap-2.5">
        <Info aria-hidden="true" className="text-text-muted mt-0.5 size-4 shrink-0" />
        <div className="min-w-0">
          <p className="text-text text-[13px] font-semibold">
            Payments are recorded by our staff
          </p>
          <p className="text-text-muted mt-0.5 text-xs leading-relaxed">
            You cannot make or record a payment here. Pay at our offices or through the
            arrangement agreed with you, and keep your receipt. Your balance on this page
            updates once the payment has been posted against your loan. If a payment you
            have made is not showing, bring your receipt and we will check it with you.
          </p>
        </div>
      </div>
    </div>
  );
}

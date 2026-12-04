import { Card } from '@/components/ui/card';
import { Money } from '@/components/ui/money';
import { DateValue } from '@/components/ui/data-value';
import type { PortfolioRow } from '@/lib/data/reports';

/**
 * One loan's figures, in the customer's own language — Polytos Phase 3, §7.
 *
 * The authorization names nine figures a customer must be able to see for
 * every loan, and this panel is where all nine are stated together: the
 * original amount borrowed, the interest agreed, the outstanding principal and
 * the outstanding interest **separately**, any late-payment charge, the total
 * still owed, what has been paid, when the next payment falls and when the
 * loan ends.
 *
 * ## Every figure comes from the database, none from arithmetic here
 *
 * `principalRemaining` and `interestRemaining` are read from `loan_balances`,
 * which derives each from the stored schedule and the payment allocations the
 * money was actually posted to. Subtracting `principalPaid` from
 * `principalAmount` in this component would have produced a number that looks
 * the same and is not the same: a payment allocated to a penalty is not
 * allocated to principal, and the difference between the two readings is
 * exactly the kind of discrepancy a customer brings to the counter with a
 * handful of receipts.
 *
 * So this file contains no money arithmetic at all. Not one `+` or `-` on an
 * amount. That is deliberate and `scripts/audit-financial-arithmetic.mjs` is
 * the check that keeps it true.
 *
 * ## Why principal and interest are split
 *
 * §7 asks for both, and a single "balance" cannot answer the question a
 * borrower actually asks, which is how much of what remains is the money they
 * were given and how much is the cost of having it. Showing only the total
 * invites the suspicion that interest is being added as they go.
 *
 * ## What is not here
 *
 * No staff attribution, no internal remarks, no basis points, no
 * "obligation", "allocation" or "amortisation". §11 is explicit that a
 * customer reads business language. The one internal token kept is the loan
 * number, because that is what they are asked for at the counter.
 */
export function PortalLoanFigures({
  loan,
  /** Settled loans state what was paid rather than what is owed. */
  settled,
}: {
  readonly loan: PortfolioRow;
  readonly settled: boolean;
}) {
  return (
    <Card className="min-w-0">
      <h4 className="text-text text-sm font-semibold">
        {settled ? 'What this loan came to' : 'What you agreed, and where it stands'}
      </h4>

      <dl className="mt-3 grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="min-w-0">
          <dt className="text-text-muted text-sm">Amount borrowed</dt>
          <dd className="text-text tabular-nums">
            <Money amount={loan.principalAmount} />
          </dd>
          <dd className="text-text-muted text-xs">The original loan</dd>
        </div>

        <div className="min-w-0">
          <dt className="text-text-muted text-sm">Interest agreed</dt>
          <dd className="text-text tabular-nums">
            <Money amount={loan.contractualInterest} />
          </dd>
          <dd className="text-text-muted text-xs">
            Fixed when the loan was written. It does not grow
          </dd>
        </div>

        <div className="min-w-0">
          <dt className="text-text-muted text-sm">Total to repay</dt>
          <dd className="text-text tabular-nums">
            <Money amount={loan.totalExpectedRepayment} />
          </dd>
          <dd className="text-text-muted text-xs">The loan and its interest together</dd>
        </div>

        <div className="min-w-0">
          <dt className="text-text-muted text-sm">Paid so far</dt>
          <dd className="text-text tabular-nums">
            <Money amount={loan.totalCollected} />
          </dd>
          <dd className="text-text-muted text-xs">
            {loan.postedPaymentCount === 1
              ? '1 payment recorded'
              : `${String(loan.postedPaymentCount)} payments recorded`}
          </dd>
        </div>

        {settled ? null : (
          <>
            <div className="min-w-0">
              <dt className="text-text-muted text-sm">Loan still to pay</dt>
              <dd className="text-text tabular-nums">
                <Money amount={loan.principalRemaining} />
              </dd>
              <dd className="text-text-muted text-xs">
                Of the money you borrowed, the part not yet repaid
              </dd>
            </div>

            <div className="min-w-0">
              <dt className="text-text-muted text-sm">Interest still to pay</dt>
              <dd className="text-text tabular-nums">
                <Money amount={loan.interestRemaining} />
              </dd>
              <dd className="text-text-muted text-xs">
                Of the interest agreed, the part not yet paid
              </dd>
            </div>
          </>
        )}

        {loan.penaltyAssessed > 0 ? (
          <div className="min-w-0">
            <dt className="text-text-muted text-sm">Late-payment charge</dt>
            <dd className="text-text tabular-nums">
              <Money amount={loan.penaltyAssessed} />
            </dd>
            <dd className="text-text-muted text-xs">
              {loan.penaltyRemaining > 0 ? (
                <>
                  <Money amount={loan.penaltyRemaining} /> of it still to pay. A charge
                  for settling late, not interest
                </>
              ) : (
                'Paid in full'
              )}
            </dd>
          </div>
        ) : null}

        <div className="min-w-0">
          <dt className="text-text-muted text-sm">
            {settled ? 'Was fully paid by' : 'Total still owed'}
          </dt>
          <dd className="text-text tabular-nums">
            {settled ? (
              loan.clearedAt === null ? (
                '—'
              ) : (
                <DateValue value={loan.clearedAt} />
              )
            ) : (
              <Money amount={loan.totalOutstanding} />
            )}
          </dd>
          {settled ? null : (
            <dd className="text-text-muted text-xs">
              The whole remaining balance, not a settlement offer
            </dd>
          )}
        </div>

        {settled ? null : (
          <>
            <div className="min-w-0">
              <dt className="text-text-muted text-sm">Next payment date</dt>
              <dd className="text-text">
                {loan.oldestUnpaidDueDate === null ? (
                  'Nothing outstanding'
                ) : (
                  <DateValue value={loan.oldestUnpaidDueDate} />
                )}
              </dd>
            </div>

            <div className="min-w-0">
              <dt className="text-text-muted text-sm">Last payment date</dt>
              <dd className="text-text">
                {loan.scheduledCompletionDate === null ? (
                  '—'
                ) : (
                  <DateValue value={loan.scheduledCompletionDate} />
                )}
              </dd>
              <dd className="text-text-muted text-xs">When the loan is due to end</dd>
            </div>
          </>
        )}
      </dl>
    </Card>
  );
}

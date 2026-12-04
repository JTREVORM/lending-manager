import { LayoutDashboard } from 'lucide-react';

import Link from 'next/link';

import { Alert } from '@/components/ui/alert';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/states';
import { Money, MoneyStat } from '@/components/ui/money';
import { PageHeader } from '@/components/ui/page-header';
import { DateValue } from '@/components/ui/data-value';
import { DelinquencyBadge } from '@/components/delinquency/delinquency-badge';
import { ROUTES } from '@/config/app';
import { guardPermission } from '@/lib/auth/guard';
import { listClientDelinquency } from '@/lib/data/delinquency';
import { getPortalFeatures } from '@/lib/data/portal';
import { getSavingsAccountForClient } from '@/lib/data/savings';
import { sumUgx } from '@/lib/domain/money';

export const metadata = { title: 'Dashboard' };

/**
 * The customer portal's dashboard — Polytos Phase 3, §7.
 *
 * ## What it leads with, and why that changed
 *
 * Before this phase `/portal` was one long page that opened with a profile
 * card: the customer's own name, phone and address, which they already know.
 * The authorization's §7 asks for a dashboard, and a dashboard's job is to
 * answer the question the person came with. For a borrower that question is
 * *what do I owe and when*, so the page now opens with the next payment due
 * and the total owed across every loan, and the profile card has moved to My
 * Profile where somebody looking for it would go.
 *
 * ## It summarises; it does not duplicate
 *
 * Each figure here is a headline with a link to the section that explains it.
 * The alternative — repeating each section's content on the dashboard — is
 * what the old single page was, and it is why a customer could not find
 * anything: nine subjects on one page is not navigation.
 *
 * ## The totals across loans go through the money helpers
 *
 * `listClientDelinquency` returns one authoritative position per loan, each
 * figure derived in the database. The dashboard needs one figure across all of
 * them, so the only arithmetic on this page is `sumUgx` over those positions —
 * the project's own helper, which adds in a checked integer domain and returns
 * the branded `UgxAmount` rather than a bare number.
 *
 * Nothing is *derived* here: no rate is applied, nothing is multiplied, and no
 * balance is recomputed from a contract. A customer with one loan sees that
 * loan's own figure, unchanged, which is the property that matters — a
 * dashboard total that disagreed with the loan it came from would be worse
 * than no total.
 *
 * ## What a borrower is never shown
 *
 * No staff attribution, no internal remarks, no National Identification
 * Number, no other customer's anything. Those exclusions are the portal's
 * standing rules and are asserted by the regression suite rather than assumed.
 */
export default async function PortalDashboardPage() {
  const context = await guardPermission(ROUTES.portal, 'portal:view');
  const features = await getPortalFeatures();
  const firstName = context.fullName.split(' ')[0] ?? context.fullName;

  const [positions, savingsAccount] = await Promise.all([
    features.clientId === null
      ? Promise.resolve([])
      : listClientDelinquency(features.clientId),
    features.clientId === null || !features.savings
      ? Promise.resolve(null)
      : getSavingsAccountForClient(features.clientId),
  ]);

  const current = positions.filter((position) => position.state !== 'cleared');
  const finished = positions.filter((position) => position.state === 'cleared');

  // The aggregate across loans, through the money helper rather than by hand.
  const totalOwed = sumUgx(current.map((position) => position.totalOutstanding));
  const dueNow = sumUgx(current.map((position) => position.currentDue));

  // A count of installments, not an amount — plain integer addition is right
  // here and `sumUgx` would be wrong, because it brands its result as money.
  const missedCount = current.reduce(
    (running, position) => running + position.missedInstallmentCount,
    0,
  );

  // The earliest unpaid due date across every running loan — "when is my next
  // payment". A plain lexicographic minimum, because a business date is an
  // ISO `YYYY-MM-DD` string and sorts correctly as text.
  const nextDue = current
    .map((position) => position.oldestUnpaidDueDate)
    .filter((date): date is NonNullable<typeof date> => date !== null)
    .toSorted()[0];

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader
        eyebrow="Dashboard"
        icon={LayoutDashboard}
        title={`Welcome, ${firstName}`}
        description="Where your account stands today."
      />

      {!features.hasClientRecord ? (
        <EmptyState
          title="Your account is not linked yet"
          description="You can sign in, but your customer record has not been attached to this login. Please speak to our staff and they will connect it."
        />
      ) : null}

      {features.hasClientRecord && current.length === 0 && finished.length === 0 ? (
        <EmptyState
          title="You have no loans with us yet"
          description="When a loan is approved and paid out to you, it will appear here with everything you owe on it and when each payment falls due."
        />
      ) : null}

      {current.length > 0 ? (
        <Card className="min-w-0">
          <h2 className="text-text text-base font-semibold">What you owe</h2>
          {/* A grid of figures, not a description list. `MoneyStat` renders its
              label and amount as paragraphs, and a `<dl>` whose children are
              paragraphs is a WCAG failure — axe's `definition-list` rule, which
              the borrower-portal accessibility test runs. Where the markup does
              carry real `<dt>`/`<dd>` pairs, as the per-loan figures below do,
              the `<dl>` stays. */}
          <div className="mt-3 grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <MoneyStat
              label="Please pay now"
              amount={dueNow}
              note={
                missedCount > 0
                  ? 'Includes payments already missed'
                  : 'Your payment due today'
              }
            />
            <MoneyStat
              label="Total still owed"
              amount={totalOwed}
              note={
                current.length === 1
                  ? 'The whole remaining balance, not a settlement offer'
                  : `Across ${String(current.length)} loans. Not a settlement offer`
              }
            />
            <div className="min-w-0">
              <p className="text-text-muted text-sm">Next payment date</p>
              <p className="text-text text-lg font-semibold">
                {nextDue === undefined ? (
                  'Nothing outstanding'
                ) : (
                  <DateValue value={nextDue} />
                )}
              </p>
              <p className="text-text-muted mt-0.5 text-xs">
                <Link
                  href={ROUTES.portalRepayments}
                  className="text-brand-700 hover:underline"
                >
                  See your repayment schedule
                </Link>
              </p>
            </div>
          </div>

          {missedCount > 0 ? (
            <Alert tone="warning" className="mt-4">
              <span className="font-medium">
                {missedCount === 1
                  ? '1 payment has been missed'
                  : `${String(missedCount)} payments have been missed`}
                .
              </span>{' '}
              Missed payments are added to what you owe now. They do not add extra
              interest. Please speak to our staff if you cannot pay on time.
            </Alert>
          ) : null}
        </Card>
      ) : null}

      {current.length > 0 ? (
        <section aria-labelledby="dashboard-loans-heading" className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="dashboard-loans-heading" className="text-base">
              Your loans
            </h2>
            <Link
              href={ROUTES.portalLoans}
              className="text-brand-700 text-sm hover:underline"
            >
              See all your loans
            </Link>
          </div>

          <ul className="min-w-0 space-y-2">
            {current.map((position) => (
              <li key={position.loanId}>
                <Card className="min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-text min-w-0 text-sm font-semibold">
                      Loan <span className="font-mono">{position.loanNumber}</span>
                    </span>
                    <DelinquencyBadge state={position.state} />
                  </div>
                  <dl className="mt-3 grid min-w-0 gap-3 sm:grid-cols-3">
                    <div className="min-w-0">
                      <dt className="text-text-muted text-sm">Still to pay</dt>
                      <dd className="text-text tabular-nums">
                        <Money amount={position.totalOutstanding} />
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-text-muted text-sm">Due now</dt>
                      <dd className="text-text tabular-nums">
                        <Money amount={position.currentDue} />
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-text-muted text-sm">Next payment</dt>
                      <dd className="text-text">
                        {position.oldestUnpaidDueDate === null ? (
                          '—'
                        ) : (
                          <DateValue value={position.oldestUnpaidDueDate} />
                        )}
                      </dd>
                    </div>
                  </dl>
                  <Link
                    href={`${ROUTES.portalLoans}/${position.loanId}`}
                    className="text-brand-700 mt-3 inline-block text-sm hover:underline"
                  >
                    See this loan&rsquo;s statement and payment plan
                  </Link>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {finished.length > 0 ? (
        <Card className="min-w-0">
          <h2 className="text-text text-base font-semibold">Loans you have finished</h2>
          <p className="text-text-muted mt-1 text-sm">
            {finished.length === 1
              ? 'You have fully repaid 1 loan with us. Thank you.'
              : `You have fully repaid ${String(finished.length)} loans with us. Thank you.`}{' '}
            <Link href={ROUTES.portalLoans} className="text-brand-700 underline">
              See them under My Loans
            </Link>
            .
          </p>
        </Card>
      ) : null}

      {/* The member's own summary, present only for a member — §8's rule that
          unavailable functionality is not displayed. An ordinary borrower sees
          nothing here rather than an empty savings card. */}
      {savingsAccount !== null ? (
        <Card className="min-w-0">
          <h2 className="text-text text-base font-semibold">Your savings</h2>
          <div className="mt-3 grid min-w-0 gap-4 sm:grid-cols-2">
            <MoneyStat
              label="Savings balance"
              amount={savingsAccount.balance}
              note="What you have saved with us"
            />
            <div className="min-w-0">
              <p className="text-text-muted text-sm">Savings account</p>
              <p className="text-text font-mono text-sm">
                {savingsAccount.accountNumber}
              </p>
              <p className="text-text-muted mt-0.5 text-xs">
                <Link
                  href={ROUTES.portalSavings}
                  className="text-brand-700 hover:underline"
                >
                  See your deposits and withdrawals
                </Link>
              </p>
            </div>
          </div>
        </Card>
      ) : null}

      <Card className="min-w-0">
        <h2 className="text-text text-base font-semibold">If something looks wrong</h2>
        <p className="text-text-muted mt-1 text-sm">
          These figures are what our records show today. If anything does not look right,
          please speak to our staff — bring your receipts and we will check it with you.
          You can find every receipt under{' '}
          <Link href={ROUTES.portalStatements} className="text-brand-700 underline">
            Statements and Receipts
          </Link>
          .
        </p>
      </Card>
    </div>
  );
}

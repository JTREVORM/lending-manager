import Link from 'next/link';

import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/states';
import { ActiveLoanCard } from '@/components/portal/dashboard/active-loan-card';
import { DashboardNotices } from '@/components/portal/dashboard/dashboard-notices';
import { InstallmentTracker } from '@/components/portal/dashboard/installment-tracker';
import { ProgressCard } from '@/components/portal/dashboard/progress-card';
import { QuickNav } from '@/components/portal/dashboard/quick-nav';
import { ReadOnlyNotice } from '@/components/portal/dashboard/read-only-notice';
import { RecentRepayments } from '@/components/portal/dashboard/recent-repayments';
import { SummaryGrid } from '@/components/portal/dashboard/summary-grid';
import { TodayCard } from '@/components/portal/dashboard/today-card';
import { Money } from '@/components/ui/money';
import { WelcomeBanner } from '@/components/portal/dashboard/welcome-banner';
import { ROUTES } from '@/config/app';
import { guardPermission } from '@/lib/auth/guard';
import { getOwnClientRecord } from '@/lib/data/clients';
import { listClientDelinquency } from '@/lib/data/delinquency';
import { getPaymentChannels } from '@/lib/data/finance';
import { listClientPayments } from '@/lib/data/payments';
import { getPortalFeatures } from '@/lib/data/portal';
import {
  getLoanProductNames,
  getRepaymentFrequencyLabels,
  listClientInstallments,
} from '@/lib/data/portal-dashboard';
import { listClientLoans } from '@/lib/data/reports';
import { getSavingsAccountForClient } from '@/lib/data/savings';
import { UGX_ZERO } from '@/lib/domain/money';
import { paymentMethodLabels } from '@/lib/domain/payment';
import {
  dashboardInstallments,
  dashboardSummary,
  loanProgressPercent,
  repaymentProgress,
  todayPosition,
} from '@/lib/domain/portal-dashboard';
import { loanNotices, orderNotices } from '@/lib/domain/portal-notices';
import { formatBps } from '@/lib/domain/rate';
import { toBps } from '@/lib/domain/rate';

export const metadata = { title: 'Dashboard' };

/** How many reminders the dashboard shows before deferring to Notifications. */
const NOTICES_SHOWN = 3;

/** How many payments the dashboard lists before deferring to the history. */
const PAYMENTS_SHOWN = 5;

/**
 * The customer portal's dashboard.
 *
 * ## What it answers, and in what order
 *
 * A borrower opens this page with one question — *what do I owe, and when* —
 * and the sections answer it outwards from there: who they are, what is owed
 * in total, what is owed **today**, how far through the plan they are, which
 * collections those are, where else to go, each loan on its own terms, what
 * has recently been paid. Reminders sit above the figures only when there are
 * any, because a warning that arrives after the balance has been read is a
 * warning that arrives late.
 *
 * The previous version of this page opened with the same question and answered
 * it with three figures. Everything added here is a figure the authorization
 * names and a borrower was previously having to assemble by navigating — most
 * of all the separation of *today* from *arrears*, which is the difference
 * between "pay this at the counter" and "come and talk to us".
 *
 * ## Every figure is authoritative, and none of them is computed here
 *
 * Five readers, all of them existing, all of them bounded by Row Level
 * Security to this customer's own records:
 *
 *   - `listClientDelinquency` — one position per loan, each figure derived in
 *     the database from the immutable schedule, the allocations of posted
 *     payments and the business date.
 *   - `listClientLoans` — the contract and the balance split, from
 *     `loan_balances`.
 *   - `listClientInstallments` — the stored collections with what has been
 *     allocated against each, from the same view the statement reads.
 *   - `listClientPayments` — the receipts.
 *   - `getPortalFeatures` / `getSavingsAccountForClient` — what this customer
 *     is eligible for.
 *
 * The arranging between them is in `lib/domain/portal-dashboard.ts`, which is
 * pure, unit-tested, and adds amounts only through `sumUgx`. This page itself
 * contains no arithmetic on money at all: the one derived quantity on it, the
 * repayment percentage, is computed in that module in exact integer
 * arithmetic. A dashboard total that disagreed with the loan it came from
 * would be worse than no total.
 *
 * ## It is financially read-only, by construction
 *
 * There is no action on this page, no form, and no control that writes
 * anything. Every transaction in this system is recorded by authorised staff
 * against a receipt, and `ReadOnlyNotice` says so in the customer's own
 * language rather than leaving them to infer it from the absence of a button.
 *
 * ## What a borrower is never shown
 *
 * No staff attribution, no internal remarks, no National Identification
 * Number, no company report, no other customer's anything. Those exclusions
 * are the portal's standing rules and are asserted by the regression suite
 * rather than assumed.
 */
export default async function PortalDashboardPage() {
  const context = await guardPermission(ROUTES.portal, 'portal:view');
  const features = await getPortalFeatures();

  const [client, positions, loans, payments, channels, savingsAccount] =
    await Promise.all([
      getOwnClientRecord(context.profileId),
      features.clientId === null
        ? Promise.resolve([])
        : listClientDelinquency(features.clientId),
      features.clientId === null
        ? Promise.resolve([])
        : listClientLoans(features.clientId),
      features.clientId === null
        ? Promise.resolve([])
        : listClientPayments(features.clientId),
      // The channel register, so a payment reads as the name the business
      // registered rather than a code. Any signed-in reader may select it.
      getPaymentChannels(),
      features.clientId === null || !features.savings
        ? Promise.resolve(null)
        : getSavingsAccountForClient(features.clientId),
    ]);

  const running = positions.filter((position) => position.state !== 'cleared');
  const finished = positions.filter((position) => position.state === 'cleared');

  // The collections, for the running loans only. A finished plan belongs on
  // the loan's own statement: a tracker full of green squares for a loan that
  // is over would crowd out the plan a borrower is actually paying.
  const runningLoanIds = running.map((position) => position.loanId);

  const [installmentRows, frequencyLabels, productNames] = await Promise.all([
    listClientInstallments(runningLoanIds),
    running.length === 0
      ? Promise.resolve(new Map<string, string>())
      : getRepaymentFrequencyLabels(),
    getLoanProductNames(runningLoanIds),
  ]);

  const contracts = new Map(loans.map((loan) => [loan.loanId, loan]));
  const summary = dashboardSummary(positions, loans);
  const installments = dashboardInstallments(installmentRows, running);
  const today = todayPosition(positions, installments);
  const progress = repaymentProgress(summary, installments);

  // The same notices as the Notifications page, from the same pure function,
  // ordered by severity. The dashboard shows the top few and links on.
  const notices = orderNotices(running.flatMap((position) => loanNotices(position)));

  // What one collection comes to on each loan, taken from the stored schedule
  // rather than derived from the contract: the first collection is the regular
  // one, and a rounded plan's final collection deliberately differs from it.
  const firstCollection = new Map<string, (typeof installments)[number]>();
  for (const installment of installments) {
    if (!firstCollection.has(installment.loanId)) {
      firstCollection.set(installment.loanId, installment);
    }
  }

  return (
    <div className="min-w-0 space-y-4">
      <WelcomeBanner
        fullName={client?.fullName ?? context.fullName}
        clientNumber={client?.clientNumber ?? null}
        noticeCount={notices.length}
      />

      {!features.hasClientRecord ? (
        <EmptyState
          title="Your account is not linked yet"
          description="You can sign in, but your customer record has not been attached to this login. Please speak to our staff and they will connect it."
        />
      ) : null}

      {features.hasClientRecord && positions.length === 0 ? (
        <EmptyState
          title="You have no loans with us yet"
          description="When a loan is approved and paid out to you, it will appear here with everything you owe on it and when each payment falls due."
        />
      ) : null}

      {running.length > 0 ? (
        <>
          <DashboardNotices
            notices={notices.slice(0, NOTICES_SHOWN)}
            total={notices.length}
          />

          <TodayCard today={today} />

          <SummaryGrid summary={summary} />

          <ProgressCard progress={progress} />

          <InstallmentTracker installments={installments} />
        </>
      ) : null}

      <QuickNav features={features} />

      {running.length > 0 ? (
        <section aria-labelledby="dashboard-loans-heading" className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="dashboard-loans-heading" className="t-card-title text-text">
              {running.length === 1
                ? 'Your loan'
                : `Your ${String(running.length)} loans`}
            </h2>
            <Link
              href={ROUTES.portalLoans}
              className="text-brand-700 text-xs font-semibold hover:underline"
            >
              See all your loans
            </Link>
          </div>

          {running.map((position) => {
            const contract = contracts.get(position.loanId);
            const collection = firstCollection.get(position.loanId);

            return (
              <ActiveLoanCard
                key={position.loanId}
                loanId={position.loanId}
                loanNumber={position.loanNumber}
                productName={productNames.get(position.loanId) ?? null}
                principalAmount={contract?.principalAmount ?? UGX_ZERO}
                interestRateText={
                  contract === undefined
                    ? '—'
                    : formatBps(toBps(contract.interestRateBps))
                }
                frequencyLabel={
                  contract === undefined
                    ? '—'
                    : (frequencyLabels.get(contract.repaymentFrequency) ??
                      contract.repaymentFrequency)
                }
                repaymentAmount={collection?.scheduledAmount ?? null}
                disbursedAt={contract?.disbursedAt ?? null}
                maturityDate={position.scheduledCompletionDate}
                totalOutstanding={position.totalOutstanding}
                loanStatus={position.loanStatus}
                state={position.state}
                progressPercent={
                  contract === undefined ? 0 : loanProgressPercent(contract)
                }
              />
            );
          })}
        </section>
      ) : null}

      {positions.length > 0 ? (
        <RecentRepayments
          payments={payments.slice(0, PAYMENTS_SHOWN)}
          methodLabels={paymentMethodLabels(channels)}
        />
      ) : null}

      {finished.length > 0 ? (
        <Card className="min-w-0">
          <h2 className="t-card-title text-text">Loans you have finished</h2>
          <p className="text-text-muted mt-1 text-xs leading-relaxed">
            {finished.length === 1
              ? 'You have fully repaid 1 loan with us. Thank you.'
              : `You have fully repaid ${String(finished.length)} loans with us. Thank you.`}{' '}
            They are not counted in the balances above.{' '}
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
          <h2 className="t-card-title text-text">Your savings</h2>
          <dl className="mt-3 grid min-w-0 grid-cols-2 gap-x-4 gap-y-3">
            <div className="min-w-0">
              <dt className="text-text-muted text-xs">Savings balance</dt>
              <dd className="t-metric-sm text-text mt-0.5">
                <Money amount={savingsAccount.balance} />
              </dd>
              <dd className="text-text-muted mt-0.5 text-[11px]">
                What you have saved with us. Kept separate from what you owe
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-text-muted text-xs">Savings account</dt>
              <dd className="text-text mt-0.5 font-mono text-sm font-semibold">
                {savingsAccount.accountNumber}
              </dd>
              <dd className="mt-0.5 text-[11px]">
                <Link
                  href={ROUTES.portalSavings}
                  className="text-brand-700 hover:underline"
                >
                  See your deposits and withdrawals
                </Link>
              </dd>
            </div>
          </dl>
        </Card>
      ) : null}

      {features.hasClientRecord ? <ReadOnlyNotice /> : null}

      {positions.length > 0 ? (
        <Card className="min-w-0">
          <h2 className="t-card-title text-text">If something looks wrong</h2>
          <p className="text-text-muted mt-1 text-xs leading-relaxed">
            These figures are what our records show today. If anything does not look
            right, please speak to our staff — bring your receipts and we will check it
            with you. You can find every receipt under{' '}
            <Link href={ROUTES.portalStatements} className="text-brand-700 underline">
              Statements and Receipts
            </Link>
            .
          </p>
        </Card>
      ) : null}
    </div>
  );
}

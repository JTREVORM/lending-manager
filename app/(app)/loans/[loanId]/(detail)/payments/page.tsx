import { notFound } from 'next/navigation';
import Link from 'next/link';

import { LoanCollections } from '@/components/policy-update/loan-collections';
import { RepaymentScheduleTable } from '@/components/loans/repayment-schedule-table';
import { ScheduleSummary } from '@/components/loans/schedule-summary';
import { DelinquencyPanel } from '@/components/delinquency/delinquency-panel';
import { PenaltyCard } from '@/components/delinquency/penalty-card';
import { LoanBalanceSummary } from '@/components/payments/loan-balance-summary';
import { PaymentRegister } from '@/components/payments/payment-register';
import { Alert } from '@/components/ui/alert';
import { Card } from '@/components/ui/card';
import { ROUTES } from '@/config/app';
import { contextCan } from '@/lib/auth/context';
import { guardPermission } from '@/lib/auth/guard';
import { getCompanyBranding } from '@/lib/data/company';
import { getLoanDelinquency, getLoanPenalty } from '@/lib/data/delinquency';
import { getLoan } from '@/lib/data/loans';
import { getLoanPosition, listLoanPayments } from '@/lib/data/payments';
import { getLoanSchedule, verifyStoredSchedule } from '@/lib/data/schedules';
import { businessToday } from '@/lib/domain/datetime';

export const metadata = { title: 'Loan payments' };

/**
 * What this loan owes, what it has paid, and when the rest falls due.
 *
 * ## Why these four belong together
 *
 * They are one question asked at four levels of detail: the balance is the
 * answer, the collection position is the answer with time in it, the schedule
 * is what is still to come, and the register is what has already happened.
 * Somebody who opens this tab is reconciling, and reconciling means moving
 * between all four.
 *
 * Nothing here exists before disbursement — a draft has no balance, no
 * schedule and no payments — so the page says that plainly rather than
 * rendering four empty cards, which is what the single-page version did.
 */
export default async function LoanPaymentsPage({
  params,
}: {
  readonly params: Promise<{ readonly loanId: string }>;
}) {
  const { loanId } = await params;
  const context = await guardPermission(
    `${ROUTES.loans}/${loanId}/payments`,
    'payments:view',
  );

  const loan = await getLoan(loanId);

  if (loan === null) notFound();

  const today = businessToday();
  const canSeeSchedule = contextCan(context, 'schedules:view');
  const awaitingDecision = loan.status === 'draft' || loan.status === 'pending_approval';

  const [position, payments, branding, delinquency, penalty, schedule] =
    await Promise.all([
      getLoanPosition(loanId, today),
      listLoanPayments(loanId),
      getCompanyBranding(),
      contextCan(context, 'delinquency:view')
        ? getLoanDelinquency(loanId)
        : Promise.resolve(null),
      contextCan(context, 'penalties:view')
        ? getLoanPenalty(loanId)
        : Promise.resolve(null),
      canSeeSchedule && !awaitingDecision
        ? getLoanSchedule(loanId, loan.totalExpectedRepayment)
        : Promise.resolve(null),
    ]);

  const scheduleProblem = schedule === null ? null : await verifyStoredSchedule(loanId);

  if (awaitingDecision) {
    return (
      <Card>
        <p className="text-text-muted text-sm">
          Nothing is collected against an application. A balance, a collection schedule
          and a payment register exist from the day the money is disbursed; the
          collections this loan would be asked for are projected on the{' '}
          <Link
            href={`${ROUTES.loans}/${loan.id}`}
            className="text-accent font-medium underline-offset-2 hover:underline"
          >
            Overview
          </Link>
          .
        </p>
      </Card>
    );
  }

  return (
    <div className="min-w-0 space-y-5">
      <LoanCollections
        loanId={loan.id}
        canCarry={contextCan(context, 'payments:create') && loan.status === 'active'}
      />

      {position !== null ? (
        <section aria-labelledby="balance-heading" className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="balance-heading" className="text-text text-base font-semibold">
              Balance
            </h2>

            {contextCan(context, 'payments:create') &&
            loan.status === 'active' &&
            position.totalOutstanding > 0 ? (
              <Link
                href={`${ROUTES.payments}/new?loanId=${loan.id}`}
                className="bg-accent text-accent-contrast focus-visible:outline-accent inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                Record a payment
              </Link>
            ) : null}
          </div>

          <LoanBalanceSummary
            totalExpectedRepayment={position.totalExpectedRepayment}
            totalPaid={position.totalPaid}
            outstanding={position.contractualOutstanding}
            principalPaid={position.principalPaid}
            principalRemaining={position.principalRemaining}
            interestPaid={position.interestPaid}
            interestRemaining={position.interestRemaining}
            unpaidScheduledDue={position.unpaidScheduledDue}
            penaltyAssessed={position.penaltyAssessed}
            penaltyPaid={position.penaltyPaid}
            penaltyRemaining={position.penaltyRemaining}
            totalOutstanding={position.totalOutstanding}
            postedPaymentCount={position.postedPaymentCount}
            reversedPaymentCount={position.reversedPaymentCount}
            fullyRepaid={position.fullyRepaid}
            reconciles={position.reconciles}
            reconciliationProblem={position.reconciliationProblem}
          />
        </section>
      ) : null}

      {delinquency !== null ? (
        <section aria-labelledby="delinquency-heading" className="min-w-0 space-y-3">
          <h2 id="delinquency-heading" className="text-text text-base font-semibold">
            Collection position
          </h2>

          <DelinquencyPanel position={delinquency} />

          {penalty !== null ? (
            <PenaltyCard penalty={penalty} timeZone={branding.branding.timezone} />
          ) : null}
        </section>
      ) : null}

      {canSeeSchedule && schedule !== null ? (
        <section aria-labelledby="schedule-heading" className="min-w-0 space-y-3">
          <h2 id="schedule-heading" className="text-text text-base font-semibold">
            Collection schedule
          </h2>

          {scheduleProblem !== null ? (
            <Alert tone="danger">
              <span className="font-medium">
                This loan&rsquo;s collection schedule is inconsistent and must not be
                collected against.
              </span>{' '}
              {scheduleProblem} Report this to your administrator.
            </Alert>
          ) : null}

          <ScheduleSummary
            installmentCount={schedule.installmentCount}
            standardInstallment={schedule.standardInstallment}
            firstDueDate={schedule.firstDueDate}
            finalDueDate={schedule.finalDueDate}
            totalScheduledPrincipal={schedule.totalScheduledPrincipal}
            totalScheduledInterest={schedule.totalScheduledInterest}
            totalScheduledAmount={schedule.totalScheduledAmount}
            frequencyLabel={schedule.header.frequencyLabel}
            intervalDays={schedule.header.intervalDays}
            monthAnchor={schedule.header.monthAnchor}
            disbursementDate={schedule.header.disbursementDate}
            reconciles={schedule.reconciles}
          />

          <RepaymentScheduleTable installments={schedule.installments} today={today} />
        </section>
      ) : canSeeSchedule && loan.status === 'approved' ? (
        <Card>
          <p className="text-text-muted text-sm">
            No collection schedule yet — it is generated at disbursement, from the day the
            money reaches the borrower.
          </p>
        </Card>
      ) : null}

      <section aria-labelledby="payments-heading" className="min-w-0 space-y-3">
        <h2 id="payments-heading" className="text-text text-base font-semibold">
          Payments received
        </h2>

        {payments.length === 0 ? (
          <Card>
            <p className="text-text-muted text-sm">
              Nothing has been collected against this loan yet.
            </p>
          </Card>
        ) : (
          <>
            <PaymentRegister
              payments={payments}
              page={1}
              hasMore={false}
              timeZone={branding.branding.timezone}
              showFilters={false}
            />
            <p className="text-text-muted text-xs">
              A reversed payment stays listed, struck through, and no longer counts
              toward the balance.
            </p>
          </>
        )}
      </section>
    </div>
  );
}

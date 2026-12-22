import Link from 'next/link';
import { notFound } from 'next/navigation';

import {
  BusinessDetailsForm,
  SalaryDetailsForm,
} from '@/components/loans/application-details-form';
import { AgreedTotalPanel } from '@/components/loans/agreed-total-panel';
import { ApprovalReadiness } from '@/components/loans/approval-readiness';
import { LoanBreakdownTable } from '@/components/loans/loan-breakdown-table';
import { LoanLifecyclePanel } from '@/components/loans/loan-lifecycle-panel';
import { LoanTermsCard } from '@/components/loans/loan-terms-card';
import { RepaymentPreview } from '@/components/loans/repayment-preview';
import { MemberLoanPanel } from '@/components/member-loans/member-loan-panel';
import { Alert } from '@/components/ui/alert';
import { Card } from '@/components/ui/card';
import { Money } from '@/components/ui/money';
import { ROUTES } from '@/config/app';
import { contextCan } from '@/lib/auth/context';
import { guardPermission } from '@/lib/auth/guard';
import { getLedgerAccounts } from '@/lib/data/finance';
import { getLoanApplicationProfile } from '@/lib/data/loan-application';
import {
  getLoan,
  getLoanAgreedTotal,
  getLoanPeriods,
  loanApprovalFailures,
  previewLoanBreakdown,
} from '@/lib/data/loans';
import { getMemberLoan } from '@/lib/data/member-loans';
import { getLoanPosition } from '@/lib/data/payments';
import { getLoanProduct, getRepaymentFrequencyLabel } from '@/lib/data/products';
import { getRepaymentCadence, previewRepaymentSchedule } from '@/lib/data/schedules';
import { listLoanCollateral } from '@/lib/data/security';
import { businessToday } from '@/lib/domain/datetime';
import { formatCalendarDate } from '@/lib/domain/client';
import {
  assertLoanInvariants,
  calculationFromPeriods,
  describeLoanInterestMethod,
  loanApprovalReadiness,
  termsAreEditable,
} from '@/lib/domain/loan';
import { sumUgx, toUgx } from '@/lib/domain/money';
import { formatBps, toBps } from '@/lib/domain/rate';

export const metadata = { title: 'Loan' };

/**
 * The loan, read as a decision.
 *
 * ## What this page is for
 *
 * One question, asked in three different states of the same loan: *should
 * this be approved*, *what did we agree*, and *where does it stand now*. The
 * answer is the terms, the collections they imply, and the controls for
 * whatever the next act is. Everything else — who stands behind it, what was
 * filed with it, what has been collected, what has happened to it — is a tab
 * of its own, because none of it is needed to answer the question and all of
 * it was previously in the way.
 *
 * ## The figures before approval
 *
 * A loan that has not been approved carries `total_interest` and
 * `total_expected_repayment` of **zero**: `approve_loan` is what computes
 * them. This page used to print those columns verbatim, so the approver
 * deciding LN260050 was shown "Total repayable UGX 0" above a principal of
 * 434,790 — not a cautious blank but a wrong number, and one somebody could
 * have read out to the borrower.
 *
 * So while a decision is outstanding the figures come from
 * `public.calculate_loan_breakdown`, the same function `approve_loan` will
 * use, and the collections from the same generator `generate_loan_schedule`
 * mirrors. Both are labelled as the calculation rather than as the contract.
 * From approval the stored figures take over and neither is consulted again.
 */
export default async function LoanOverviewPage({
  params,
}: {
  readonly params: Promise<{ readonly loanId: string }>;
}) {
  const { loanId } = await params;
  const context = await guardPermission(`${ROUTES.loans}/${loanId}`, 'loans:view');

  const loan = await getLoan(loanId);

  if (loan === null) notFound();

  const base = `${ROUTES.loans}/${loan.id}`;
  const today = businessToday();
  const awaitingDecision = loan.status === 'draft' || loan.status === 'pending_approval';

  // The product's questions are answerable for as long as the terms are, and
  // only by somebody who may work on a draft. Anyone else reads them back.
  const detailsEditable =
    termsAreEditable(loan.status) && contextCan(context, 'loans:update_draft');

  const [storedPeriods, failures, profile, product, memberLoan, cadence] =
    await Promise.all([
      getLoanPeriods(loanId),
      awaitingDecision ? loanApprovalFailures(loanId) : Promise.resolve([]),
      getLoanApplicationProfile(loanId),
      getLoanProduct(loan.productId),
      getMemberLoan(loanId),
      getRepaymentCadence(loan.repaymentFrequency),
    ]);

  /*
    The rate the loan will actually be priced at.

    A draft carries `proposedInterestRateBps` only where the product permits an
    override; `interestRateBps` is what both the preview and the approval read.
  */
  const estimateRateBps = loan.proposedInterestRateBps ?? loan.interestRateBps;

  const periods =
    storedPeriods.length > 0
      ? storedPeriods
      : awaitingDecision
        ? await previewLoanBreakdown(
            loan.principalAmount,
            loan.loanTermMonths,
            estimateRateBps,
          )
        : [];

  const calculatedInterest = sumUgx(periods.map((period) => period.interest));

  const [position, collateral] = await Promise.all([
    contextCan(context, 'payments:view')
      ? getLoanPosition(loanId, today)
      : Promise.resolve(null),
    contextCan(context, 'collateral:view')
      ? listLoanCollateral(loanId)
      : Promise.resolve([]),
  ]);

  /*
    The collections, before the money has moved.

    Anchored on the *proposed* disbursement date, which is why the table says
    so: a schedule generated at disbursement starts from the day the borrower
    actually took the money. Null where the cadence or the date is unknown —
    a plausible wrong schedule is worse than none.
  */
  const projected =
    awaitingDecision && periods.length > 0
      ? previewRepaymentSchedule({
          proposedDisbursementDate: loan.proposedDisbursementDate,
          periods,
          cadence,
        })
      : null;

  const frequencyLabel = await getRepaymentFrequencyLabel(loan.repaymentFrequency);

  // Null on every loan written the ordinary way: the reader returns nothing
  // unless somebody entered a figure agreed with the borrower.
  const agreedTotal = await getLoanAgreedTotal(loan);

  // The stored figures, verified before they are shown: a corrupt breakdown
  // should announce itself rather than render as a plausible table of wrong
  // figures.
  let breakdownProblem: string | null = null;

  if (storedPeriods.length > 0) {
    try {
      assertLoanInvariants(calculationFromPeriods(storedPeriods, loan.interestRateBps));
    } catch (error) {
      breakdownProblem =
        error instanceof Error ? error.message : 'The stored breakdown is inconsistent.';
    }
  }

  const readiness = loanApprovalReadiness(failures, {
    security: {
      required: product?.collateralRequired === true,
      provided: collateral.length > 0,
    },
    // From the live product, as security is: it decides the wording of an item
    // with nothing outstanding, and not whether the rule applies. The rule is
    // `validate_loan_for_approval`'s, and a refusal from it outranks this.
    documents: { required: product?.requiresSupportingDocuments === true },
  });

  const fundingAccounts =
    loan.status === 'approved' && contextCan(context, 'loans:disburse')
      ? (await getLedgerAccounts({ cashOnly: true, activeOnly: true }))
          .filter(
            (account) => loan.branchId === null || account.branchId === loan.branchId,
          )
          .map((account) => ({
            accountId: account.accountId,
            code: account.code,
            name: account.name,
            balance: account.balance,
          }))
      : [];

  const totalRepayable = awaitingDecision
    ? periods.length > 0
      ? toUgx(loan.principalAmount) + calculatedInterest
      : null
    : toUgx(loan.totalExpectedRepayment);

  /*
    Three slots, not two columns.

    On a wide screen this reads as the reference: the terms, the decision rail
    beside them, the collections beneath. On a phone it has to read as an
    order of work, and a decision rail placed after the whole of the main
    column would put "Approve" below ninety rows of collections. So the terms
    come first, the decision second — the approver has the figures and the
    checklist before any scrolling — and the detail after both.
  */
  return (
    <div className="grid min-w-0 gap-5 lg:grid-cols-3">
      {/* --- 1. The terms ---------------------------------------------- */}
      <div className="min-w-0 space-y-5 lg:col-span-2 lg:col-start-1 lg:row-start-1">
        {breakdownProblem !== null ? (
          <Alert tone="danger">
            <span className="font-medium">
              This loan&rsquo;s stored calculation is inconsistent and should not be
              relied on.
            </span>{' '}
            {breakdownProblem} Report this to your administrator before collecting
            anything against it.
          </Alert>
        ) : null}

        <LoanTermsCard
          principal={loan.principalAmount}
          interest={
            awaitingDecision
              ? periods.length > 0
                ? calculatedInterest
                : null
              : toUgx(loan.totalInterest)
          }
          totalRepayable={totalRepayable}
          rateLabel={`${formatBps(toBps(estimateRateBps))} ${describeLoanInterestMethod(
            loan.interestMethod,
            loan.interestBasis,
          ).toLowerCase()}`}
          termLabel={`${String(loan.loanTermMonths)} ${
            loan.loanTermMonths === 1 ? 'month' : 'months'
          }`}
          frequencyLabel={frequencyLabel}
          provisional={awaitingDecision}
        />

        {/*
          The total somebody wrote on the agreement, where it differs from the
          calculated one.

          It belongs with the terms rather than in the history: a difference
          beyond the business's tolerance refuses the approval, and the
          approver deciding the loan is the person who has to see it. Null on
          every loan written the ordinary way, so the panel appears exactly
          where there is a figure to explain.
        */}
        {agreedTotal !== null ? (
          <section aria-labelledby="agreed-total-heading" className="min-w-0 space-y-2">
            <h2 id="agreed-total-heading" className="text-text text-base font-semibold">
              Agreed total
            </h2>
            <AgreedTotalPanel
              loanId={loan.id}
              status={loan.status}
              agreed={agreedTotal}
              canApproveVariance={contextCan(context, 'loans:approve_total_variance')}
            />
          </section>
        ) : null}
      </div>

      {/* --- 2. The decision -------------------------------------------- */}
      <div className="min-w-0 space-y-4 lg:col-start-3 lg:row-span-2 lg:row-start-1">
        {awaitingDecision ? <ApprovalReadiness checks={readiness} base={base} /> : null}

        {/*
          The headline, not the panel.

          The whole balance — principal, interest, penalties, what reconciles
          against what — is the Payments tab, and repeating it here is how the
          loan screen came to carry two of everything. What belongs beside the
          decision controls is the one figure somebody asks for at the counter,
          and the way to the rest.
        */}
        {position !== null && !awaitingDecision ? (
          <Card className="space-y-3">
            <h2 className="text-text text-base font-semibold">Outstanding</h2>
            <p className="text-text text-2xl font-bold">
              <Money amount={toUgx(position.totalOutstanding)} />
            </p>
            <dl className="text-text-muted grid grid-cols-2 gap-2 text-sm">
              <div className="min-w-0">
                <dt>Total repayable</dt>
                <dd className="text-text mt-0.5">
                  <Money amount={toUgx(position.totalExpectedRepayment)} />
                </dd>
              </div>
              <div className="min-w-0">
                <dt>Collected</dt>
                <dd className="text-text mt-0.5">
                  <Money amount={toUgx(position.totalPaid)} />
                </dd>
              </div>
            </dl>

            {contextCan(context, 'payments:create') &&
            loan.status === 'active' &&
            position.totalOutstanding > 0 ? (
              <Link
                href={`${ROUTES.payments}/new?loanId=${loan.id}`}
                className="bg-accent text-accent-contrast focus-visible:outline-accent inline-flex min-h-11 w-full items-center justify-center rounded-lg px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                Record a payment
              </Link>
            ) : null}

            <Link
              href={`${base}/payments`}
              className="text-accent inline-flex min-h-11 items-center text-sm font-medium underline-offset-2 hover:underline"
            >
              The balance in full
            </Link>
          </Card>
        ) : null}

        {/*
          Both of a draft's controls in one place.

          "Save draft" is the terms form, which is where a draft is changed and
          saved; "Submit for approval" is below it. They were a header link and
          a panel four sections apart, and the Secretary's complaint was
          exactly that: the two things you do with a draft were not next to
          each other.
        */}
        {loan.status === 'draft' && contextCan(context, 'loans:update_draft') ? (
          <Card className="space-y-2">
            <h2 className="text-text text-base font-semibold">Work on this draft</h2>
            <Link
              href={`${base}/edit`}
              className="border-border text-text focus-visible:outline-accent inline-flex min-h-11 w-full items-center justify-center rounded-lg border px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              Edit and save draft
            </Link>
          </Card>
        ) : null}

        <LoanLifecyclePanel
          loanId={loan.id}
          loanNumber={loan.loanNumber}
          status={loan.status}
          clientName={loan.clientName}
          principal={loan.principalAmount}
          totalExpected={loan.totalExpectedRepayment}
          proposedDate={formatCalendarDate(loan.proposedDisbursementDate)}
          approvalFailures={failures}
          fundingAccounts={fundingAccounts}
          capabilities={{
            canSubmit: contextCan(context, 'loans:submit'),
            canApprove: contextCan(context, 'loans:approve'),
            canDisburse: contextCan(context, 'loans:disburse'),
            canCancel: contextCan(context, 'loans:cancel'),
            canCancelDraft: contextCan(context, 'loans:cancel_draft'),
            canWithdrawSubmission:
              contextCan(context, 'loans:submit') &&
              loan.submittedById !== null &&
              loan.submittedById === context.profileId,
          }}
        />
      </div>

      {/* --- 3. The collections and the rest ---------------------------- */}
      <div className="min-w-0 space-y-5 lg:col-span-2 lg:col-start-1 lg:row-start-2">
        {projected !== null ? (
          <RepaymentPreview
            installments={projected.installments.map((installment) => ({
              installmentNumber: installment.installmentNumber,
              dueDate: installment.dueDate,
              expectedAmount: installment.expectedAmount,
            }))}
            standardInstallment={projected.standardInstallment}
            provisional
            frequencyLabel={frequencyLabel}
          />
        ) : awaitingDecision ? (
          <Card>
            <p className="text-text-muted text-sm">
              The collections cannot be projected yet:{' '}
              {loan.proposedDisbursementDate === null
                ? 'no intended disbursement date has been set.'
                : 'this loan’s repayment frequency is not configured.'}{' '}
              The monthly breakdown below still applies.
            </p>
          </Card>
        ) : null}

        {periods.length > 0 ? (
          <section aria-labelledby="breakdown-heading" className="min-w-0 space-y-2">
            <h2 id="breakdown-heading" className="text-text text-base font-semibold">
              Monthly breakdown
            </h2>
            <LoanBreakdownTable
              periods={periods}
              principal={loan.principalAmount}
              totalInterest={
                awaitingDecision ? calculatedInterest : toUgx(loan.totalInterest)
              }
              totalExpected={totalRepayable ?? toUgx(loan.principalAmount)}
              provisional={awaitingDecision}
            />
          </section>
        ) : null}

        {memberLoan !== null ? (
          <section aria-labelledby="membership-heading" className="min-w-0 space-y-2">
            <h2 id="membership-heading" className="text-text text-base font-semibold">
              Membership and savings
            </h2>
            <MemberLoanPanel
              loan={memberLoan}
              canSeeMembership={contextCan(context, 'membership:view')}
            />
          </section>
        ) : null}

        {profile !== null &&
        (profile.applicationProfile === 'salary' ||
          profile.applicationProfile === 'business') ? (
          <section aria-labelledby="profile-heading" className="min-w-0 space-y-2">
            <h2 id="profile-heading" className="text-text text-base font-semibold">
              {profile.applicationProfile === 'salary' ? 'Employment' : 'The business'}
            </h2>
            {/*
              The product's own questions, answered where the loan is worked
              on. The form renders itself read-only once the terms have
              frozen, so a submitted loan reads back the answers and a draft
              still takes them — which is what lets an application that was
              started without them be completed rather than re-registered.
            */}
            <Card>
              {profile.applicationProfile === 'salary' ? (
                <SalaryDetailsForm
                  loanId={loan.id}
                  profile={profile}
                  editable={detailsEditable}
                />
              ) : (
                <BusinessDetailsForm
                  loanId={loan.id}
                  profile={profile}
                  editable={detailsEditable}
                />
              )}
            </Card>
          </section>
        ) : null}

        <Card className="space-y-2">
          <dl className="grid min-w-0 gap-3 text-sm sm:grid-cols-3">
            <div className="min-w-0">
              <dt className="text-text-muted">Intended disbursement</dt>
              <dd className="text-text mt-0.5">
                {formatCalendarDate(loan.proposedDisbursementDate)}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-text-muted">Grace period</dt>
              <dd className="text-text mt-0.5">
                {String(loan.gracePeriodDaysApplied)} days
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-text-muted">Penalty rate</dt>
              <dd className="text-text mt-0.5">
                {formatBps(toBps(loan.penaltyRateBpsApplied))}
              </dd>
            </div>
          </dl>

          {loan.notes !== null ? (
            <div className="border-border min-w-0 border-t pt-2">
              <dt className="text-text-muted text-sm">Notes</dt>
              <dd className="text-text mt-0.5 text-sm break-words whitespace-pre-wrap">
                {loan.notes}
              </dd>
            </div>
          ) : null}
        </Card>
      </div>
    </div>
  );
}

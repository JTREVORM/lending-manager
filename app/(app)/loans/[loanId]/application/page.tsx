import { ClipboardList } from 'lucide-react';
import { notFound } from 'next/navigation';

import {
  BusinessDetailsForm,
  SalaryDetailsForm,
} from '@/components/loans/application-details-form';
import {
  LoanApplicationActions,
  type ContinueTarget,
} from '@/components/loans/loan-application-actions';
import {
  LoanApplicationBlockers,
  type BlockerDestinations,
} from '@/components/loans/loan-application-blockers';
import { LoanApplicationReview } from '@/components/loans/loan-application-review';
import { LoanDocumentsPanel } from '@/components/loans/loan-documents-panel';
import { LoanGuarantorSection } from '@/components/loans/loan-guarantor-section';
import { LoanStatusBadge } from '@/components/loans/loan-status-badge';
import { Card } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { SectionTabs } from '@/components/ui/section-tabs';
import { Alert } from '@/components/ui/alert';
import { ROUTES } from '@/config/app';
import { contextCan } from '@/lib/auth/context';
import { guardPermission } from '@/lib/auth/guard';
import {
  getCurrentConsentTerms,
  getLoanApplicationProfile,
  getLoanDocuments,
  getLoanGuarantors,
  listRegisteredGuarantorCandidates,
  searchGuarantorCandidates,
} from '@/lib/data/loan-application';
import {
  getLoan,
  getLoanPeriods,
  loanApprovalFailures,
  previewLoanBreakdown,
} from '@/lib/data/loans';
import { getLoanProduct, getRepaymentFrequencyLabel } from '@/lib/data/products';
import {
  partitionLoanBlockers,
  termsAreEditable,
  type LoanBlockerResolution,
} from '@/lib/domain/loan';
import { sumUgx } from '@/lib/domain/money';

export const metadata = { title: 'Loan application' };

/**
 * The application behind a loan — and, since Polytos Phase 4, the screen the
 * application is actually worked on.
 *
 * ## Why this is a second page rather than more of the loan page
 *
 * The loan page answers "where does this loan stand" — terms, balance,
 * schedule, payments, history. This page answers "what are we collecting, and
 * what is still missing". Those are different jobs done at different times by
 * different people, and putting both on one route produced a screen a staff
 * member scrolled past rather than read.
 *
 * The brief is explicit about it: no one giant overwhelming form.
 *
 * ## What Phase 4 changed, and why
 *
 * This page used to be a report. It listed the blockers the database returned
 * and offered no way to resolve any of them: not a submission, not an edit,
 * not a cancellation, and no indication that the guarantor picker resolving
 * the first blocker was four hundred pixels below the sentence stating it.
 * The actions existed — on the loan page, at the bottom, under a heading
 * reading "Next step". The client found this in a demonstration and the Phase
 * 1 audit recorded it as **F8**.
 *
 * So the page now carries, in this order:
 *
 *   1. **What to do next** — the lifecycle actions, at the top, because they
 *      are what the person came for.
 *   2. **Outstanding requirements** — the same sixteen diagnostic codes,
 *      unchanged, each with the thing to do about it and a link to where it is
 *      done.
 *   3. The product's own questions, the guarantors and the documents, as
 *      before.
 *   4. **Review** — the application read back as one thing, carrying the
 *      fourteen facts the client's §7 names, so there is a point at which a
 *      person can see what they are about to submit.
 *
 * The diagnostic machinery is deliberately untouched. It was never the
 * problem: `validate_loan_for_approval` is correct, it is the same function
 * `approve_loan` calls, and Phase 4 adds no rule to it and removes none.
 *
 * ## Everything here is editable only in draft
 *
 * The guards in the database say so — `loan_application_details_guard`,
 * `loan_documents_guard`, `loan_guarantors_check_eligibility` — and this page
 * renders a read-only view once the loan has left draft rather than a form
 * that submits into a refusal. The rule is not duplicated as a check; it is
 * read off the loan's own status, which is the same thing the guards read.
 */
export default async function LoanApplicationPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly loanId: string }>;
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { loanId } = await params;
  const context = await guardPermission(
    `${ROUTES.loans}/${loanId}/application`,
    'loans:view',
  );

  const loan = await getLoan(loanId);

  if (loan === null) notFound();

  const search = await searchParams;
  const guarantorSearch = typeof search.g === 'string' ? search.g.trim() : '';

  const editable = termsAreEditable(loan.status);

  /*
    No decision has been taken yet.

    Broader than `editable`, deliberately. The terms and *which people* stand
    behind an application freeze at submission — that is what the approver
    decides on. A guarantor's own file and an undertaking nobody has signed
    yet do not, in the schema or in the business, and treating them as frozen
    is what left LN260050 refused for `guarantor_incomplete` with no control on
    the screen that could clear it.
  */
  const awaitingDecision = loan.status === 'draft' || loan.status === 'pending_approval';
  const canLink = contextCan(context, 'guarantors:link');
  const canCreateGuarantor = contextCan(context, 'guarantors:create');
  const canUpload = contextCan(context, 'loans:documents');
  const canEditDraft = contextCan(context, 'loans:update_draft');

  const [profile, guarantors, documents, terms, product, failures, storedPeriods] =
    await Promise.all([
      getLoanApplicationProfile(loanId),
      getLoanGuarantors(loanId),
      getLoanDocuments(loanId),
      getCurrentConsentTerms(),
      getLoanProduct(loan.productId),
      awaitingDecision ? loanApprovalFailures(loanId) : Promise.resolve([]),
      getLoanPeriods(loanId),
    ]);

  // Only asked for when the picker could actually be used. The function runs
  // under the caller's own policies, so a reader without `clients:view` gets
  // nothing — but not asking at all keeps the intent visible here too.
  const candidates =
    editable && canLink
      ? await searchGuarantorCandidates(
          loanId,
          guarantorSearch === '' ? null : guarantorSearch,
        )
      : [];

  /*
    The borrower's own registered guarantors.

    The choice this screen never offered. `searchGuarantorCandidates` above
    searches the *client* register — another borrower standing for this one —
    and the capture form registers somebody new. The people in
    `client_guarantors`, which is what the borrower's profile shows under
    Guarantors, were reachable from neither. So a staff member who had
    registered a guarantor on the profile had no way to put them on the loan,
    and the application went to approval with none.

    Read whether or not the application is still editable: on a submitted one
    it is what tells the reader that the borrower *has* a guarantor who is not
    on this loan, which is the sentence the recovery notice needs.
  */
  const registeredGuarantors = canLink
    ? await listRegisteredGuarantorCandidates(loan.clientId, loanId)
    : [];

  // The stricter of the two, which is the rule `validate_loan_for_approval`
  // applies: the business's floor is what every product sits above, and a
  // product may ask for more.
  const requiredGuarantors = Math.max(
    product?.minGuarantors ?? 0,
    // A product asking for none still inherits the business's floor, which the
    // validator reports through `insufficient_guarantors`. Reading it off the
    // failure list rather than re-querying settings keeps one source.
    Number(
      failures.find((failure) => failure.code === 'insufficient_guarantors')?.detail ?? 0,
    ),
  );

  const profileKind = profile?.applicationProfile ?? 'individual';
  const hasProductQuestions = profileKind === 'salary' || profileKind === 'business';

  /**
   * The figures for the review.
   *
   * The loan's own stored breakdown wherever it has one — read, never
   * recomputed, so a later change to the engine cannot restate an existing
   * loan. Otherwise `public.calculate_loan_breakdown`, which is the function
   * `approve_loan` itself uses: the estimate a borrower is quoted is produced
   * by the same arithmetic that will be stored, rather than by a second
   * implementation that might not agree with it.
   *
   * The rate matters here. A draft carries `proposedInterestRateBps` only
   * where the product permits an override; `interestRateBps` is what the loan
   * will actually be priced at, and it is what both the preview and the
   * approval read.
   */
  const estimateRateBps = loan.proposedInterestRateBps ?? loan.interestRateBps;

  const periods =
    storedPeriods.length > 0
      ? storedPeriods
      : await previewLoanBreakdown(
          loan.principalAmount,
          loan.loanTermMonths,
          estimateRateBps,
        );

  const totalInterest = sumUgx(periods.map((period) => period.interest));
  const totalExpected =
    storedPeriods.length > 0
      ? loan.totalExpectedRepayment
      : loan.principalAmount + totalInterest;

  const frequencyLabel = await getRepaymentFrequencyLabel(loan.repaymentFrequency);

  const { actionable, referred } = partitionLoanBlockers(failures);

  const destinations: BlockerDestinations = {
    editHref: `${ROUTES.loans}/${loan.id}/edit`,
    // Only offered to somebody who may actually open it. A link that bounces
    // the Secretary back to the dashboard would be worse than no link.
    borrowerHref: contextCan(context, 'clients:view')
      ? `${ROUTES.clients}/${loan.clientId}`
      : null,
    registerHref: ROUTES.loans,
    hasProductQuestions,
  };

  const consented = guarantors.filter((guarantor) => guarantor.consentSigned);

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader
        eyebrow="Lending Portfolio"
        icon={ClipboardList}
        back={{ href: `${ROUTES.loans}/${loan.id}`, label: loan.loanNumber }}
        title="Application"
        status={<LoanStatusBadge status={loan.status} />}
        description={
          <>
            {loan.clientName} · {loan.productName}
            <span className="mt-1.5 block">
              {editable
                ? 'Everything here can be changed while the application is a draft. From submission it is evidence of what the decision was made on.'
                : 'This application has been submitted. What is recorded here is what the decision was made on and cannot be changed.'}
            </span>
          </>
        }
      />

      {/* --- 1. What to do next ------------------------------------------- */}
      <LoanApplicationActions
        loanId={loan.id}
        loanNumber={loan.loanNumber}
        status={loan.status}
        capabilities={{
          canEditDraft,
          canSubmit: contextCan(context, 'loans:submit'),
          canCancel: contextCan(context, 'loans:cancel'),
          canCancelDraft: contextCan(context, 'loans:cancel_draft'),
          canLinkGuarantor: canLink,
          canUploadDocuments: canUpload,
        }}
        editHref={`${ROUTES.loans}/${loan.id}/edit`}
        reviewHref="#review-heading"
        continueTarget={continueTargetFor(actionable, destinations)}
        blockerCount={failures.length}
        actionableBlockerCount={actionable.length}
      />

      {/* --- 2. What is outstanding, with the action for each -------------- */}
      {awaitingDecision ? (
        <LoanApplicationBlockers
          failures={failures}
          destinations={destinations}
          decided={false}
        />
      ) : null}

      <SectionTabs
        label="Application sections"
        tabs={[
          ...(hasProductQuestions
            ? [{ id: 'product-questions-heading', label: 'Product details' }]
            : []),
          { id: 'guarantors-heading', label: 'Guarantors' },
          { id: 'documents-heading', label: 'Documents' },
          { id: 'review-heading', label: 'Review' },
        ]}
      />

      {/* --- The product's own questions ---------------------------------- */}
      {profile !== null && hasProductQuestions ? (
        <section
          aria-labelledby="product-questions-heading"
          className="min-w-0 space-y-3"
        >
          <h2 id="product-questions-heading" className="text-text text-lg font-semibold">
            {profileKind === 'salary' ? 'Employment' : 'The business'}
          </h2>
          <p className="text-text-muted text-sm">
            {profile.productName} asks these questions of every application. The approval
            is refused without them.
          </p>

          <Card>
            {profileKind === 'salary' ? (
              <SalaryDetailsForm
                loanId={loan.id}
                profile={profile}
                editable={editable && canEditDraft}
              />
            ) : (
              <BusinessDetailsForm
                loanId={loan.id}
                profile={profile}
                editable={editable && canEditDraft}
              />
            )}
          </Card>
        </section>
      ) : profileKind === 'quick' ? (
        <section
          aria-labelledby="product-questions-heading"
          className="min-w-0 space-y-3"
        >
          <h2 id="product-questions-heading" className="text-text text-lg font-semibold">
            Product details
          </h2>
          <Card>
            <p className="text-text-muted">
              {loan.productName} is a quick product and asks no further questions. The
              guarantor and approval rules below still apply in full.
            </p>
          </Card>
        </section>
      ) : null}

      {/* --- Guarantors --------------------------------------------------- */}
      <section aria-labelledby="guarantors-heading" className="min-w-0 space-y-3">
        <h2 id="guarantors-heading" className="text-text text-lg font-semibold">
          Guarantors and security
        </h2>
        <p className="text-text-muted text-sm">
          Who agreed to stand behind this loan, and the undertaking each one signed. A
          guarantor captured here appears in the guarantor register immediately.
        </p>

        {/*
          Recovery, for the applications the defect already produced.

          A submitted application cannot have a guarantor added to it —
          `loan_guarantors_check_eligibility` refuses the write — so an
          application that left draft short of its guarantors is stuck:
          approval refuses it for `insufficient_guarantors` and nothing on this
          screen could change that. The way out already existed and was only
          offered on the loan page under "Return for correction instead", which
          is not where somebody looking at the gap is standing.

          So the gap is named here, with what to do about it and who can do it.
          Nothing is attached and no consent is implied: putting a named person
          on the hook for somebody else's debt is a decision a member of staff
          makes with that person, not something a screen does on their behalf.

          Since the submission guard, a *new* application cannot reach this
          state at all — `loans_guard_transition` refuses the submission. This
          alert is for the ones already in it, and it now names the route the
          reader actually has: whoever submitted it can take it back
          themselves, and everybody else still asks an approver.
        */}
        {!editable && awaitingDecision && guarantors.length < requiredGuarantors ? (
          <Alert tone="danger">
            This application has{' '}
            {guarantors.length === 0
              ? 'no guarantor'
              : guarantors.length === 1
                ? 'one guarantor'
                : `${String(guarantors.length)} guarantors`}{' '}
            and needs {requiredGuarantors === 1 ? 'one' : String(requiredGuarantors)}, so
            approval will refuse it. Guarantors are part of the application and cannot be
            changed once it has been submitted.
            {registeredGuarantors.length > 0
              ? ` The borrower has ${
                  registeredGuarantors.length === 1
                    ? 'a guarantor'
                    : `${String(registeredGuarantors.length)} guarantors`
                } registered on their profile — ${registeredGuarantors
                  .map((candidate) => candidate.fullName)
                  .join(', ')} — who can be added once it is back in draft.`
              : ''}{' '}
            {contextCan(context, 'loans:submit') &&
            loan.submittedById !== null &&
            loan.submittedById === context.profileId ? (
              <>
                {' '}
                You submitted this application, so you can put it back into draft
                yourself: use <strong>Take this submission back</strong> on the loan page.
                The guarantors already on it stay, and the application is not cancelled.
              </>
            ) : (
              <>
                {' '}
                An Owner or Manager should use <strong>Return for correction</strong> on
                the loan page, which puts it back into draft with the guarantors intact
                and without cancelling it or starting another application.
              </>
            )}
          </Alert>
        ) : null}

        <LoanGuarantorSection
          loanId={loan.id}
          guarantors={guarantors}
          candidates={candidates}
          registered={registeredGuarantors}
          searchTerm={guarantorSearch}
          terms={terms}
          editable={editable}
          awaitingDecision={awaitingDecision}
          canLink={canLink}
          canCreate={canCreateGuarantor && canLink}
          canUpdateGuarantor={contextCan(context, 'guarantors:update')}
          requiredCount={requiredGuarantors}
        />

        {product?.collateralRequired === true ? (
          <Alert tone="info">
            {loan.productName} requires collateral. Note the item and its value in the
            loan&rsquo;s notes, and file any paperwork as a supporting document below.
          </Alert>
        ) : null}
      </section>

      {/* --- Documents ---------------------------------------------------- */}
      <section aria-labelledby="documents-heading" className="min-w-0 space-y-3">
        <h2 id="documents-heading" className="text-text text-lg font-semibold">
          Supporting documents
        </h2>
        <p className="text-text-muted text-sm">
          Held in a private bucket. Nothing here is served from a permanent address.
        </p>

        <LoanDocumentsPanel
          loanId={loan.id}
          documents={documents}
          guarantors={guarantors}
          applicationProfile={profileKind}
          editable={editable}
          canUpload={canUpload}
          requiresSupportingDocuments={profile?.requiresSupportingDocuments ?? false}
        />
      </section>

      {/* --- Review ------------------------------------------------------- */}
      <section aria-labelledby="review-heading" className="min-w-0 space-y-3">
        <h2 id="review-heading" className="text-text text-lg font-semibold">
          Review
        </h2>
        <p className="text-text-muted text-sm">
          The application as it stands, in the terms the borrower will be told. Read it
          through before submitting it.
        </p>

        <LoanApplicationReview
          borrowerName={loan.clientName}
          borrowerNumber={loan.clientNumber}
          productName={loan.productName}
          productCode={loan.productCode}
          purpose={profile?.business?.loanPurpose ?? loan.notes}
          purposeSource={
            profileKind === 'business'
              ? 'business_details'
              : loan.notes === null
                ? null
                : 'notes'
          }
          principal={loan.principalAmount}
          interestRateBps={estimateRateBps}
          rateIsProposed={loan.status === 'draft'}
          interestMethodLabel="Reducing balance, monthly"
          termMonths={loan.loanTermMonths}
          repaymentFrequencyLabel={frequencyLabel}
          proposedDisbursementDate={loan.proposedDisbursementDate}
          requiredGuarantors={requiredGuarantors}
          guarantorsAttached={guarantors.length}
          guarantorsConsented={consented.length}
          collateralRequired={product?.collateralRequired === true}
          gracePeriodDays={loan.gracePeriodDaysApplied}
          penaltyRateBps={loan.penaltyRateBpsApplied}
          documentCount={documents.length}
          requiresSupportingDocuments={profile?.requiresSupportingDocuments ?? false}
          periods={periods}
          totalInterest={totalInterest}
          totalExpected={totalExpected}
          provisional={storedPeriods.length === 0}
        />
      </section>

      {referred.length > 0 && loan.status === 'draft' ? (
        <Alert tone="info">
          This application can be saved and left as a draft. It cannot be approved while
          anything above is unresolved, and the entries under &ldquo;waiting on somebody
          else&rdquo; are not yours to clear.
        </Alert>
      ) : null}
    </div>
  );
}

/**
 * Where "continue" goes.
 *
 * The first blocker the person at the screen can actually do something about,
 * which is the question *"what now?"* answered as a destination rather than as
 * a list. Nothing actionable means nothing to continue to — the panel then
 * offers the review and the submission instead, which is the honest answer.
 *
 * Deliberately the *first* and not a summary: an application with four
 * outstanding requirements is finished one at a time, and the page is reloaded
 * between each, so the target moves down the list on its own.
 */
function continueTargetFor(
  actionable: readonly LoanBlockerResolution[],
  destinations: BlockerDestinations,
): ContinueTarget | null {
  const first = actionable[0];

  if (first === undefined) return null;

  switch (first.target) {
    case 'application_terms':
      return {
        href: destinations.editHref,
        label: 'Continue application',
        why: `Next: ${first.explanation}`,
      };
    case 'application_questions':
      return {
        href: '#product-questions-heading',
        label: 'Continue application',
        why: `Next: ${first.explanation}`,
      };
    case 'application_guarantors':
      return {
        href: '#guarantors-heading',
        label: 'Continue application',
        why: `Next: ${first.explanation}`,
      };
    case 'application_documents':
      return {
        href: '#documents-heading',
        label: 'Continue application',
        why: `Next: ${first.explanation}`,
      };
    // The three remaining targets are never self-service, so they cannot be
    // the first *actionable* blocker. Handled rather than asserted: a
    // mis-classified code should not take the page down.
    case 'borrower_record':
    case 'lending_settings':
    case 'none':
      return null;
  }
}

'use client';

import Link from 'next/link';

import { Alert } from '@/components/ui/alert';
import { Card } from '@/components/ui/card';
import { LoanCancelForm, LoanSubmitForm } from '@/components/loans/loan-lifecycle-panel';
import { LOAN_STATUS_DESCRIPTIONS, type LoanStatus } from '@/lib/domain/loan';

export interface ApplicationCapabilities {
  readonly canEditDraft: boolean;
  readonly canSubmit: boolean;
  readonly canCancel: boolean;
  /** Decision D1. Abandoning a draft, which is not cancelling a loan. */
  readonly canCancelDraft: boolean;
  readonly canLinkGuarantor: boolean;
  readonly canUploadDocuments: boolean;
}

/**
 * Where to continue from, computed on the server from the blockers.
 *
 * `null` when there is nothing outstanding, which is itself the useful
 * answer: the panel then offers the review and the submission instead of
 * sending somebody to look for work that is finished.
 */
export interface ContinueTarget {
  readonly href: string;
  readonly label: string;
  readonly why: string;
}

/**
 * What to do next on a loan application, on the screen where the application
 * is worked on.
 *
 * ## The defect this corrects
 *
 * The client saw it in a demonstration, and the Phase 1 audit recorded it as
 * **F8**: of the seven actions a Secretary needs on a draft application, one
 * was present. *Submit for approval* existed — at the bottom of the 922-line
 * loan page, under a heading reading "Next step". *Edit* existed as a link in
 * that page's header. *Cancel* was refused outright, because `loans:cancel` is
 * the Owner's.
 *
 * None of that was an analysis failure. The sixteen approval-failure codes
 * were already correct and are untouched by Phase 4. It was placement: the
 * actions were not where the work is.
 *
 * ## Why this panel is at the top and not the bottom
 *
 * Because it is what the person came for. A panel of lifecycle actions below
 * four sections of forms is a panel nobody scrolls to — which is empirically
 * what happened — and the submission in particular has to sit next to the
 * statement of whether the application is ready, or the two have to be held in
 * somebody's head.
 *
 * ## What it deliberately does not offer
 *
 * Approval, rejection, return-for-correction and disbursement. Those are the
 * approver's acts and they live on the loan page, which is the approver's
 * screen; putting them here would put the maker and the checker on one page,
 * and the separation of duties is not a layout decision. A Secretary sees no
 * approval control here for the same reason they see none there.
 */
export function LoanApplicationActions({
  loanId,
  loanNumber,
  status,
  capabilities,
  editHref,
  reviewHref,
  continueTarget,
  blockerCount,
  actionableBlockerCount,
}: {
  readonly loanId: string;
  readonly loanNumber: string;
  readonly status: LoanStatus;
  readonly capabilities: ApplicationCapabilities;
  readonly editHref: string;
  readonly reviewHref: string;
  readonly continueTarget: ContinueTarget | null;
  readonly blockerCount: number;
  readonly actionableBlockerCount: number;
}) {
  const isDraft = status === 'draft';
  const ready = blockerCount === 0;

  // Everything after pending_approval is somebody else's screen. Say where the
  // application stands and stop, rather than render an empty action panel.
  if (status !== 'draft' && status !== 'pending_approval') {
    return (
      <Card className="min-w-0 space-y-2">
        <h2 className="text-text text-lg font-semibold">
          This application has been decided
        </h2>
        <p className="text-text-muted text-sm">
          {LOAN_STATUS_DESCRIPTIONS[status]} What is recorded on this page is what the
          decision was made on. The loan itself, and anything still to be done to it, is
          on{' '}
          <Link
            href={reviewHref.split('#')[0] ?? reviewHref}
            className="text-accent underline underline-offset-2"
          >
            {loanNumber}
          </Link>
          .
        </p>
      </Card>
    );
  }

  return (
    <Card className="min-w-0 space-y-4">
      <div className="min-w-0">
        <h2 className="text-text text-lg font-semibold">What to do next</h2>
        <p className="text-text-muted mt-1 text-sm">
          {isDraft
            ? ready
              ? 'This application is complete. Read it through and submit it for a decision.'
              : actionableBlockerCount > 0
                ? 'Everything this application still needs is listed below, each with the action that resolves it.'
                : 'What this application is waiting on is not yours to settle. The reasons are listed below.'
            : 'Submitted and waiting for a decision. The approver works from the loan page; nothing here can be changed while it waits.'}
        </p>
      </div>

      {isDraft ? (
        <>
          {/* --- Continue, the one action that knows where to go --------- */}
          {continueTarget !== null ? (
            <div className="min-w-0">
              <Link
                href={continueTarget.href}
                className="bg-accent text-accent-contrast hover:bg-accent-hover focus-visible:outline-accent inline-flex min-h-11 items-center rounded-lg px-4 text-sm font-medium shadow-xs focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                {continueTarget.label}
              </Link>
              <p className="text-text-muted mt-1.5 text-sm">{continueTarget.why}</p>
            </div>
          ) : null}

          {/* --- The rest of the workflow, as plain destinations --------- */}
          <nav aria-label="Application actions" className="min-w-0">
            <ul className="flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap">
              {capabilities.canEditDraft ? (
                <ActionLink href={editHref} label="Edit application" />
              ) : null}
              {capabilities.canLinkGuarantor ? (
                <ActionLink href="#guarantors-heading" label="Add or select guarantors" />
              ) : null}
              {capabilities.canUploadDocuments ? (
                <ActionLink
                  href="#documents-heading"
                  label="Attach supporting documents"
                />
              ) : null}
              <ActionLink href={reviewHref} label="Review application" />
            </ul>
          </nav>

          {/* --- Submit --------------------------------------------------- */}
          {capabilities.canSubmit ? (
            ready ? (
              <LoanSubmitForm loanId={loanId} />
            ) : (
              // Not a disabled button. A control that cannot work is a control
              // somebody presses and then has to work out why nothing
              // happened; the sentence it would have needed is the sentence
              // offered instead. The database refuses the submission anyway —
              // `validate_loan_for_approval` is what both of these read.
              <Alert tone="warning" title="Not ready to submit">
                {blockerCount === 1
                  ? 'One requirement is outstanding. Resolve it and the submission appears here.'
                  : `${String(blockerCount)} requirements are outstanding. Resolve them and the submission appears here.`}
              </Alert>
            )
          ) : (
            <Alert tone="info">
              Submitting an application for a decision is done by somebody holding the
              submission capability. Everything else on this page is available to you.
            </Alert>
          )}

          {/* --- Abandon the draft ---------------------------------------- */}
          {capabilities.canCancel || capabilities.canCancelDraft ? (
            <div className="border-border min-w-0 border-t pt-3">
              <LoanCancelForm
                loanId={loanId}
                status={status}
                label="Cancel this draft application"
              />
              <p className="text-text-muted mt-1 text-sm">
                Abandons the application. It stays in the register as history, and no
                money has moved, so nothing is reversed.
              </p>
            </div>
          ) : null}
        </>
      ) : (
        <>
          <nav aria-label="Application actions" className="min-w-0">
            <ul className="flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap">
              <ActionLink href={reviewHref} label="Review application" />
            </ul>
          </nav>

          {capabilities.canCancel ? (
            <div className="border-border min-w-0 border-t pt-3">
              <LoanCancelForm
                loanId={loanId}
                status={status}
                label="Withdraw this application"
              />
              <p className="text-text-muted mt-1 text-sm">
                Takes the application back before a decision is made. Somebody is waiting
                on it, so this needs the full cancellation capability rather than the
                draft one.
              </p>
            </div>
          ) : null}
        </>
      )}
    </Card>
  );
}

function ActionLink({ href, label }: { readonly href: string; readonly label: string }) {
  return (
    <li className="min-w-0">
      <Link
        href={href}
        className="border-border-strong bg-surface text-text hover:bg-surface-hover focus-visible:outline-accent inline-flex min-h-11 w-full items-center justify-center rounded-lg border px-4 text-sm font-medium shadow-xs focus-visible:outline-2 focus-visible:outline-offset-2 sm:w-auto"
      >
        {label}
      </Link>
    </li>
  );
}

'use client';

import { useActionState, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useFocusWhen } from '@/components/ui/focus-on-appear';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Money } from '@/components/ui/money';
import {
  approveLoanAction,
  cancelLoanAction,
  disburseLoanAction,
  rejectLoanAction,
  returnLoanToDraftAction,
  submitLoanAction,
} from '@/lib/loans/actions';
import {
  describeLoanApprovalFailure,
  type LoanApprovalFailure,
  type LoanStatus,
} from '@/lib/domain/loan';
import { toUgx } from '@/lib/domain/money';
import type { ActionResult } from '@/lib/auth/actions';

/**
 * An account the money could be handed out of, as the disbursement form needs
 * it.
 *
 * Read server-side from `ledger_account_balances`, narrowed to the accounts a
 * counter may spend from — cash at hand, the bank, each mobile money wallet —
 * and to this loan's own branch. `balance` is what that account holds now, so
 * the person releasing the money can see where it actually is before choosing.
 */
export interface FundingAccountOption {
  readonly accountId: string;
  readonly code: string;
  readonly name: string;
  readonly balance: number;
}

export interface LoanCapabilities {
  readonly canSubmit: boolean;
  readonly canApprove: boolean;
  readonly canDisburse: boolean;
  readonly canCancel: boolean;
  /** Decision D1: abandoning a draft, which is not the same act as cancelling. */
  readonly canCancelDraft: boolean;
  /**
   * May this viewer take **their own** submission back?
   *
   * True for the person who submitted the application, while it is still
   * awaiting a decision. Not a review decision and not a second approval
   * capability: somebody undoing their own act, the same reasoning D1 applied
   * to abandoning a draft. `loans_guard_transition` checks the same condition
   * against `submitted_by`, which it stamps from the session itself.
   *
   * Before this, a Secretary/Treasurer who submitted an application with the
   * wrong borrower on it had to find an Owner. On LN260001 nobody found one
   * and a duplicate client record was registered instead.
   */
  readonly canWithdrawSubmission: boolean;
}

/**
 * The lifecycle controls for one loan.
 *
 * ## Double submission
 *
 * Every button disables itself while its action is in flight, via
 * `useActionState`'s pending flag. That handles the impatient double tap.
 *
 * It is not the protection, though — a slow network, a reload at the wrong
 * moment or a crafted request all get past it. The real guard is that each
 * lifecycle function locks the loan row and refuses a loan that is not in the
 * expected state, so a second approval finds the loan already approved and
 * says so. The disabled button is a courtesy; the state machine is the
 * guarantee.
 *
 * ## Nothing optimistic
 *
 * No control shows its result before the server confirms it. For a status or a
 * disbursement that would be actively misleading — a staff member who saw
 * "Active" and handed over cash on the strength of it would have no way to
 * know the write had failed.
 */
export function LoanLifecyclePanel({
  loanId,
  loanNumber,
  status,
  clientName,
  principal,
  totalExpected,
  proposedDate,
  approvalFailures,
  capabilities,
  fundingAccounts,
}: {
  readonly loanId: string;
  readonly loanNumber: string;
  readonly status: LoanStatus;
  readonly clientName: string;
  readonly principal: number;
  readonly totalExpected: number;
  readonly proposedDate: string;
  readonly approvalFailures: readonly {
    readonly code: LoanApprovalFailure;
    readonly detail: string | null;
  }[];
  readonly capabilities: LoanCapabilities;
  readonly fundingAccounts: readonly FundingAccountOption[];
}) {
  const blocked = approvalFailures.length > 0;

  return (
    <div className="min-w-0 space-y-4">
      {/* --- Eligibility, shown wherever a decision is pending ----------- */}
      {(status === 'pending_approval' || status === 'draft') && blocked ? (
        <Alert tone="warning">
          <p className="font-medium">This loan cannot be approved as it stands:</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {approvalFailures.map((failure) => (
              <li key={failure.code}>
                {describeLoanApprovalFailure(failure.code, failure.detail)}
              </li>
            ))}
          </ul>
        </Alert>
      ) : null}

      {status === 'pending_approval' && !blocked ? (
        <Alert tone="success">
          Every lending rule is satisfied. The figures below are the ones that will be
          recorded.
        </Alert>
      ) : null}

      {status === 'draft' && capabilities.canSubmit ? (
        <LoanSubmitForm loanId={loanId} />
      ) : null}

      {status === 'pending_approval' && capabilities.canApprove ? (
        <ApproveForm loanId={loanId} blocked={blocked} />
      ) : null}

      {/*
        Returning a submitted application to draft, by whichever of the two
        people in front of it has a reason to. An approver asks for a
        correction; the author takes their own submission back. One form, two
        sentences, because the act is the same and the reason is not.
      */}
      {status === 'pending_approval' && capabilities.canApprove ? (
        <ReturnForm loanId={loanId} kind="review" />
      ) : null}

      {status === 'pending_approval' &&
      !capabilities.canApprove &&
      capabilities.canWithdrawSubmission ? (
        <ReturnForm loanId={loanId} kind="withdraw" />
      ) : null}

      {/*
        Phase 13. Refusing is not cancelling, and the two sit apart on the
        screen for the same reason they are two functions: returning an
        application for correction asks for something, refusing it ends it.
        Whoever may approve may refuse — a business that could grant the power
        to say yes without the power to say no is not one anybody wants.
      */}
      {status === 'pending_approval' && capabilities.canApprove ? (
        <RejectForm loanId={loanId} />
      ) : null}

      {status === 'approved' && capabilities.canDisburse ? (
        <DisburseForm
          loanId={loanId}
          loanNumber={loanNumber}
          clientName={clientName}
          principal={principal}
          totalExpected={totalExpected}
          proposedDate={proposedDate}
          fundingAccounts={fundingAccounts}
        />
      ) : null}

      {status === 'approved' && !capabilities.canDisburse ? (
        <Alert tone="info">
          This loan is approved and waiting for disbursement. Releasing the money is done
          by an Owner or Administrator.
        </Alert>
      ) : null}

      {/*
        Polytos Phase 2, decision D1. A draft admits two capabilities, because
        abandoning a draft nobody has acted on is not the same act as taking
        back an approved loan. `cancel_loan()` enforces the split; this decides
        only whether to offer the control.

        Offering it to a draft's author matters more than it sounds: before
        this, a Secretary/Treasurer who mistyped an application had no way to
        abandon it and had to ask an Owner to remove it.
      */}
      {status === 'draft' && (capabilities.canCancel || capabilities.canCancelDraft) ? (
        <LoanCancelForm loanId={loanId} status={status} />
      ) : null}

      {(status === 'pending_approval' || status === 'approved') &&
      capabilities.canCancel ? (
        <LoanCancelForm loanId={loanId} status={status} />
      ) : null}
    </div>
  );
}

/**
 * Submit for approval.
 *
 * Exported because Polytos Phase 4 puts this control on the application
 * screen as well — the client's §5 is explicit that the draft page must be
 * the main working screen and that the Secretary must not have to search
 * another page for an essential action. It is exported rather than copied so
 * that there is still exactly one implementation of the submission: two would
 * drift, and the one on the quieter page would drift unnoticed.
 */
export function LoanSubmitForm({ loanId }: { readonly loanId: string }) {
  const [state, formAction, pending] = useActionState<ActionResult | undefined, FormData>(
    submitLoanAction,
    undefined,
  );

  return (
    <Card className="space-y-3">
      <form action={formAction} className="space-y-3">
        <input type="hidden" name="loanId" value={loanId} />

        {state?.message !== undefined ? (
          <Alert tone={state.ok ? 'success' : 'danger'}>{state.message}</Alert>
        ) : null}

        <div>
          <h3 className="text-text font-medium">Submit for approval</h3>
          <p className="text-text-muted mt-1 text-sm">
            The loan can no longer be edited once submitted. A reviewer can return it if
            something needs changing.
          </p>
        </div>

        <Button type="submit" disabled={pending}>
          {pending ? 'Submitting…' : 'Submit for approval'}
        </Button>
      </form>
    </Card>
  );
}

function ApproveForm({
  loanId,
  blocked,
}: {
  readonly loanId: string;
  readonly blocked: boolean;
}) {
  const [state, formAction, pending] = useActionState<ActionResult | undefined, FormData>(
    approveLoanAction,
    undefined,
  );

  const [confirming, setConfirming] = useState(false);
  const confirmRef = useFocusWhen<HTMLFormElement>(confirming);

  return (
    <Card className="space-y-3">
      <div>
        <h3 className="text-text font-medium">Approve this loan</h3>
        <p className="text-text-muted mt-1 text-sm">
          Approving records the terms permanently and captures the client and guarantor
          details as they are now. The amounts are recalculated by the system at this
          point.
        </p>
      </div>

      {state?.message !== undefined ? (
        <Alert tone={state.ok ? 'success' : 'danger'}>{state.message}</Alert>
      ) : null}

      {blocked ? (
        <p className="text-text-muted text-sm">
          Resolve the points above before approving.
        </p>
      ) : !confirming ? (
        <Button
          type="button"
          onClick={() => {
            setConfirming(true);
          }}
        >
          Approve…
        </Button>
      ) : (
        // Takes focus when it appears: the "Approve…" button is unmounted by
        // now, so the browser would drop focus to `<body>`. See
        // `useFocusWhen`.
        <form action={formAction} className="space-y-3" ref={confirmRef} tabIndex={-1}>
          <input type="hidden" name="loanId" value={loanId} />

          <Alert tone="info">
            Confirm that you have checked the client, the guarantors and the figures
            below.
          </Alert>

          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={pending}>
              {pending ? 'Approving…' : 'Yes, approve this loan'}
            </Button>
            <button
              type="button"
              onClick={() => {
                setConfirming(false);
              }}
              className="border-border text-text focus-visible:outline-accent min-h-11 rounded-lg border px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              Not yet
            </button>
          </div>
        </form>
      )}
    </Card>
  );
}

/**
 * Returning a submitted application to draft.
 *
 * `kind` changes only the words. An approver is asking the author to change
 * something, so the question is "What needs changing?" and the note is read by
 * somebody else. The author is withdrawing their own submission, so the
 * question is why, and the note is the record of it — a submission taken back
 * without a reason is a gap in the history of an application somebody was
 * waiting on.
 */
function ReturnForm({
  loanId,
  kind,
}: {
  readonly loanId: string;
  readonly kind: 'review' | 'withdraw';
}) {
  const [state, formAction, pending] = useActionState<ActionResult | undefined, FormData>(
    returnLoanToDraftAction,
    undefined,
  );

  const [open, setOpen] = useState(false);

  const words =
    kind === 'review'
      ? {
          open: 'Return for correction instead',
          prompt: 'What needs changing?',
          hint: 'Shown to whoever corrects the draft.',
          submit: 'Return to draft',
          pending: 'Returning…',
        }
      : {
          open: 'Take this submission back',
          prompt: 'Why are you taking it back?',
          hint: 'Kept on the application, so the history says why it went back to draft.',
          submit: 'Return it to draft',
          pending: 'Returning…',
        };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          setOpen(true);
        }}
        className="text-accent focus-visible:outline-accent min-h-11 text-sm font-medium underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        {words.open}
      </button>
    );
  }

  return (
    <Card className="space-y-3">
      <form action={formAction} className="space-y-3" noValidate>
        <input type="hidden" name="loanId" value={loanId} />

        {state?.message !== undefined ? (
          <Alert tone={state.ok ? 'success' : 'danger'}>{state.message}</Alert>
        ) : null}

        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="review-note">{words.prompt}</Label>
          <textarea
            id="review-note"
            name="reviewNote"
            rows={3}
            maxLength={500}
            required
            aria-invalid={state?.fieldErrors?.reviewNote !== undefined}
            className="border-border bg-surface text-text focus-visible:outline-accent aria-invalid:border-danger w-full rounded-lg border p-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2"
          />
          <p className="text-text-muted text-sm">{words.hint}</p>
          {state?.fieldErrors?.reviewNote?.[0] !== undefined ? (
            <p role="alert" className="text-danger text-sm">
              {state.fieldErrors.reviewNote[0]}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending}>
            {pending ? words.pending : words.submit}
          </Button>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
            }}
            className="border-border text-text focus-visible:outline-accent min-h-11 rounded-lg border px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            Cancel
          </button>
        </div>
      </form>
    </Card>
  );
}

/**
 * Disbursement confirmation.
 *
 * Restates the loan number, the borrower, the amount being handed over and the
 * contractual total before asking. This is the moment real money leaves the
 * business, and it is the one screen where repeating facts the user has
 * already seen is the right thing to do.
 */
function DisburseForm({
  loanId,
  loanNumber,
  clientName,
  principal,
  totalExpected,
  proposedDate,
  fundingAccounts,
}: {
  readonly loanId: string;
  readonly loanNumber: string;
  readonly clientName: string;
  readonly principal: number;
  readonly totalExpected: number;
  readonly proposedDate: string;
  readonly fundingAccounts: readonly FundingAccountOption[];
}) {
  const [state, formAction, pending] = useActionState<ActionResult | undefined, FormData>(
    disburseLoanAction,
    undefined,
  );

  const [confirming, setConfirming] = useState(false);
  const confirmRef = useFocusWhen<HTMLFormElement>(confirming);

  /*
    Which account the money leaves.

    The first one that can cover the loan is selected, rather than the first in
    the list, because the list is in account-code order and that puts cash at
    hand first whether or not it holds enough. The business keeps money in four
    or five places; the default used to be cash at hand with no way to say
    otherwise, which refused loans the business could plainly fund.

    Nothing here decides anything: `post_disbursement_journal` checks the
    account is spendable, belongs to this branch and holds the principal, and
    the whole disbursement rolls back if it does not.
  */
  const [fundingAccountId, setFundingAccountId] = useState(
    () =>
      (
        fundingAccounts.find((account) => account.balance >= principal) ??
        fundingAccounts[0]
      )?.accountId ?? '',
  );

  const chosen = fundingAccounts.find(
    (account) => account.accountId === fundingAccountId,
  );
  const short = chosen !== undefined && chosen.balance < principal;

  return (
    <Card className="space-y-3">
      <div>
        <h3 className="text-text font-medium">Release the money</h3>
        <p className="text-text-muted mt-1 text-sm">
          This marks the loan as active and records who released it. It cannot be undone —
          an active loan cannot be cancelled.
        </p>
      </div>

      {state?.message !== undefined ? (
        <Alert tone={state.ok ? 'success' : 'danger'}>{state.message}</Alert>
      ) : null}

      {!confirming ? (
        <Button
          type="button"
          onClick={() => {
            setConfirming(true);
          }}
        >
          Disburse…
        </Button>
      ) : (
        // Takes focus when it appears, for the same reason the approval
        // confirmation does — and with more at stake, because the next press
        // hands cash over.
        <form action={formAction} className="space-y-3" ref={confirmRef} tabIndex={-1}>
          <input type="hidden" name="loanId" value={loanId} />

          {fundingAccounts.length > 0 ? (
            <div className="min-w-0 space-y-1">
              <Label htmlFor={`disburse-${loanId}-funding`}>Paid out of</Label>
              <select
                id={`disburse-${loanId}-funding`}
                name="fundingAccountId"
                required
                value={fundingAccountId}
                onChange={(event) => {
                  setFundingAccountId(event.target.value);
                }}
                className="border-border bg-surface text-text focus-visible:outline-accent min-h-11 w-full rounded-lg border px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                {fundingAccounts.map((account) => (
                  <option key={account.accountId} value={account.accountId}>
                    {account.name} — holds UGX {account.balance.toLocaleString('en-UG')}
                  </option>
                ))}
              </select>
              <p className="text-text-muted text-xs">
                Cash at hand, the bank account or a mobile money wallet. The money has to
                be in the account it is paid out of.
              </p>
            </div>
          ) : null}

          {short && chosen !== undefined ? (
            <Alert tone="warning">
              {chosen.name} holds UGX {chosen.balance.toLocaleString('en-UG')}, which is
              less than the UGX {principal.toLocaleString('en-UG')} being handed over.
              Choose an account with the money in it, or move money into this one first.
            </Alert>
          ) : null}

          <dl className="border-border bg-surface-raised min-w-0 space-y-2 rounded-lg border p-3 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-text-muted">Loan</dt>
              <dd className="text-text font-mono">{loanNumber}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-text-muted">Borrower</dt>
              <dd className="text-text min-w-0 text-right break-words">{clientName}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-text-muted">Handing over</dt>
              <dd className="text-text font-semibold tabular-nums">
                <Money amount={toUgx(principal)} />
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-text-muted">Total repayable</dt>
              <dd className="text-text tabular-nums">
                <Money amount={toUgx(totalExpected)} />
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-text-muted">Intended date</dt>
              <dd className="text-text">{proposedDate}</dd>
            </div>
          </dl>

          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={pending}>
              {pending ? 'Releasing…' : 'Yes, the money has been handed over'}
            </Button>
            <button
              type="button"
              onClick={() => {
                setConfirming(false);
              }}
              className="border-border text-text focus-visible:outline-accent min-h-11 rounded-lg border px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              Not yet
            </button>
          </div>
        </form>
      )}
    </Card>
  );
}

/**
 * Cancel before the money moves.
 *
 * Exported for the same reason as `LoanSubmitForm`, and it carries `label`
 * for one reason worth stating: on a draft this act is *abandoning your own
 * typing*, and calling that "Cancel this loan" overstates it badly — decision
 * D1 split the capability precisely because the two acts are not the same.
 * The default keeps the loan page's existing wording unchanged.
 */
export function LoanCancelForm({
  loanId,
  status,
  label,
}: {
  readonly loanId: string;
  readonly status: LoanStatus;
  readonly label?: string;
}) {
  const [state, formAction, pending] = useActionState<ActionResult | undefined, FormData>(
    cancelLoanAction,
    undefined,
  );

  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          setOpen(true);
        }}
        className="text-danger focus-visible:outline-accent min-h-11 text-sm font-medium underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        {label ?? 'Cancel this loan'}
      </button>
    );
  }

  return (
    <Card className="space-y-3">
      <form action={formAction} className="space-y-3" noValidate>
        <input type="hidden" name="loanId" value={loanId} />

        {state?.message !== undefined ? (
          <Alert tone={state.ok ? 'success' : 'danger'}>{state.message}</Alert>
        ) : null}

        <Alert tone="warning">
          A cancelled loan stays in the register as history and cannot be reopened.
          {status === 'approved'
            ? ' This loan has already been approved; cancelling reverses that decision.'
            : ''}
        </Alert>

        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="cancel-reason">
            Reason
            <span aria-hidden="true" className="text-danger ml-0.5">
              *
            </span>
            <span className="sr-only"> (required)</span>
          </Label>
          <textarea
            id="cancel-reason"
            name="reason"
            rows={2}
            maxLength={500}
            required
            aria-invalid={state?.fieldErrors?.reason !== undefined}
            className="border-border bg-surface text-text focus-visible:outline-accent aria-invalid:border-danger w-full rounded-lg border p-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2"
          />
          {state?.fieldErrors?.reason?.[0] !== undefined ? (
            <p role="alert" className="text-danger text-sm">
              {state.fieldErrors.reason[0]}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending}>
            {pending ? 'Cancelling…' : 'Confirm cancellation'}
          </Button>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
            }}
            className="border-border text-text focus-visible:outline-accent min-h-11 rounded-lg border px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            Keep the loan
          </button>
        </div>
      </form>
    </Card>
  );
}

/**
 * Refusing an application.
 *
 * A credit decision, and recorded as one: the reason is required, it is
 * permanent, and `closure_kind` separates it from a borrower who changed
 * their mind. A report about lending standards counts refusals; it must not
 * count withdrawals, and before Phase 13 it could not tell them apart.
 */
function RejectForm({ loanId }: { readonly loanId: string }) {
  const [state, formAction, pending] = useActionState<ActionResult | undefined, FormData>(
    rejectLoanAction,
    undefined,
  );

  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          setOpen(true);
        }}
        className="text-danger focus-visible:outline-accent min-h-11 text-sm font-medium underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        Reject this application
      </button>
    );
  }

  return (
    <Card className="space-y-3">
      <form action={formAction} className="space-y-3" noValidate>
        <input type="hidden" name="loanId" value={loanId} />

        {state?.message !== undefined ? (
          <Alert tone={state.ok ? 'success' : 'danger'}>{state.message}</Alert>
        ) : null}

        <Alert tone="warning">
          A rejected application is final and stays in the register as a record of the
          decision. If the borrower only needs to correct something, return it for
          correction instead.
        </Alert>

        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="reject-reason">
            Reason for refusing
            <span aria-hidden="true" className="text-danger ml-0.5">
              *
            </span>
            <span className="sr-only"> (required)</span>
          </Label>
          <textarea
            id="reject-reason"
            name="reason"
            rows={2}
            maxLength={500}
            required
            aria-invalid={state?.fieldErrors?.reason !== undefined}
            className="border-border bg-surface text-text focus-visible:outline-accent aria-invalid:border-danger w-full rounded-lg border p-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2"
          />
          <p className="text-text-muted text-sm">
            Recorded against the application permanently, and visible to anyone who opens
            it.
          </p>
          {state?.fieldErrors?.reason?.[0] !== undefined ? (
            <p role="alert" className="text-danger text-sm">
              {state.fieldErrors.reason[0]}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending}>
            {pending ? 'Rejecting…' : 'Confirm rejection'}
          </Button>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
            }}
            className="border-border text-text focus-visible:outline-accent min-h-11 rounded-lg border px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            Keep it open
          </button>
        </div>
      </form>
    </Card>
  );
}

'use client';

/**
 * The agreed contractual total, against what the calculation produces.
 *
 * ## Why this panel exists
 *
 * Four of the loans carried over from the paper register had been agreed as
 * round figures — "pay back 780,000" — and the reducing-balance calculation
 * lands a few hundred shillings either side of such a figure. Until now the
 * system had no way to record that, so the agreed figure was either lost or
 * entered as a rate, which is how a loan ends up priced outside what its
 * product permits.
 *
 * ## What it decides
 *
 * Nothing. It shows three figures and offers the Owner a form. Every rule is
 * applied by the database:
 *
 *   - `approve_loan` compares the agreed total with the one it computes
 *     itself, accepts a difference up to
 *     `business_settings.agreed_total_tolerance_ugx`, and otherwise requires
 *     an Owner approval whose recorded figures still match.
 *   - It refuses any agreed total that would price the loan above what the
 *     product permits — with no tolerance slack at all on the approved route.
 *     So this panel cannot be used to buy a higher rate.
 *   - `approve_loan_total_variance` requires
 *     `loans:approve_total_variance`, which is the Owner's alone, and
 *     `loans_guard_transition` refuses a write to the approval columns that
 *     did not come from that function.
 *
 * The panel showing an approval form to somebody who should not have one
 * would therefore be a cosmetic defect rather than a hole; it is still
 * gated here, because a control that refuses everybody who presses it is its
 * own kind of lie.
 */

import { useActionState, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { useFocusWhen } from '@/components/ui/focus-on-appear';
import { Money } from '@/components/ui/money';
import { agreedTotalDifference } from '@/lib/domain/loan';
import { DateValue } from '@/components/ui/data-value';
import { toUgx } from '@/lib/domain/money';
import { approveLoanTotalVarianceAction } from '@/lib/loans/actions';
import type { LoanAgreedTotal } from '@/lib/data/loans';
import type { ActionResult } from '@/lib/auth/actions';

/**
 * Whether the Owner still has something to approve.
 *
 * Exported because the heading, the form and the tests must agree on it. Three
 * conditions, and all three are the database's own: the difference exceeds the
 * tolerance, the loan is still an application (`approve_loan_total_variance`
 * refuses anything further on), and no approval already covers *these*
 * figures. The last is the one that matters after an edit — an approval of
 * 780,000 against 779,400 does not cover 790,000, and `approve_loan` refuses
 * it, so the screen must ask again rather than show a green tick.
 */
export function needsVarianceApproval({
  agreed,
  status,
}: {
  readonly agreed: LoanAgreedTotal;
  readonly status: string;
}): boolean {
  if (status !== 'draft' && status !== 'pending_approval') return false;

  const difference = agreedTotalDifference({
    calculatedTotal: agreed.calculatedTotal,
    agreedTotal: agreed.agreedTotal,
    toleranceUgx: agreed.toleranceUgx,
  });

  if (difference === null || difference.withinTolerance) return false;

  if (agreed.approval === null) return true;

  return (
    agreed.approval.agreedTotal !== agreed.agreedTotal ||
    agreed.approval.calculatedTotal !== agreed.calculatedTotal
  );
}

export function AgreedTotalPanel({
  loanId,
  status,
  agreed,
  canApproveVariance,
}: {
  readonly loanId: string;
  readonly status: string;
  readonly agreed: LoanAgreedTotal;
  readonly canApproveVariance: boolean;
}) {
  const difference = agreedTotalDifference({
    calculatedTotal: agreed.calculatedTotal,
    agreedTotal: agreed.agreedTotal,
    toleranceUgx: agreed.toleranceUgx,
  });

  const outstanding = needsVarianceApproval({ agreed, status });

  return (
    <Card className="space-y-3">
      <div>
        <h3 className="text-text font-medium">Total agreed with the borrower</h3>
        <p className="text-text-muted mt-1 text-sm">
          The figure written on the agreement, against what the calculation produces. The
          difference is carried on the final month&rsquo;s interest; the loan&rsquo;s rate
          is unchanged.
        </p>
      </div>

      <dl className="grid min-w-0 grid-cols-2 gap-3 text-sm">
        <div className="min-w-0">
          <dt className="text-text-muted">Calculated total</dt>
          <dd className="text-text mt-1 font-semibold tabular-nums">
            {agreed.calculatedTotal === null ? (
              '—'
            ) : (
              <Money amount={toUgx(agreed.calculatedTotal)} />
            )}
          </dd>
        </div>

        <div className="min-w-0">
          <dt className="text-text-muted">Agreed total</dt>
          <dd className="text-text mt-1 font-semibold tabular-nums">
            <Money amount={toUgx(agreed.agreedTotal)} />
          </dd>
        </div>

        <div className="min-w-0">
          <dt className="text-text-muted">Difference</dt>
          <dd className="text-text mt-1 font-semibold tabular-nums">
            {difference === null ? (
              '—'
            ) : difference.difference === 0 ? (
              'None'
            ) : (
              <>
                <Money amount={toUgx(Math.abs(difference.difference))} />{' '}
                {difference.difference > 0 ? 'more' : 'less'}
              </>
            )}
          </dd>
        </div>

        <div className="min-w-0">
          <dt className="text-text-muted">Accepted without approval up to</dt>
          <dd className="text-text mt-1 font-semibold tabular-nums">
            <Money amount={toUgx(agreed.toleranceUgx)} />
          </dd>
        </div>
      </dl>

      {/*
        The calculation could not be priced as the application stands — no
        rate resolved yet, most often. Saying so is the whole point: an empty
        difference beside a filled-in agreed total would read as "they match".
      */}
      {agreed.calculatedTotal === null ? (
        <Alert tone="info">
          The calculation cannot be priced for this loan as it stands, so the difference
          is not shown. Approval computes it again and will refuse the agreed total if it
          falls outside what the business accepts.
        </Alert>
      ) : null}

      {difference !== null &&
      difference.difference !== 0 &&
      difference.withinTolerance ? (
        <Alert tone="info">
          The difference is inside the <Money amount={toUgx(agreed.toleranceUgx)} /> the
          business accepts. No approval is needed.
        </Alert>
      ) : null}

      {/*
        An approval is shown whenever one exists, even where the figures have
        since moved, because it is part of the record. Whether it still
        *covers* the loan is the separate question `needsVarianceApproval`
        answers, and the form below appears when the answer is no.
      */}
      {agreed.approval !== null ? (
        <Alert tone={outstanding ? 'warning' : 'success'}>
          <p className="font-medium">
            {outstanding
              ? 'The recorded approval no longer matches these figures.'
              : 'The Owner has approved this difference.'}
          </p>
          <p className="mt-1">
            Approved on <DateValue value={agreed.approval.at} variant="datetime" /> for an
            agreed total of <Money amount={toUgx(agreed.approval.agreedTotal)} /> against
            a calculated <Money amount={toUgx(agreed.approval.calculatedTotal)} />.
          </p>
          <p className="mt-1 italic">{agreed.approval.justification}</p>
          {outstanding ? (
            <p className="mt-1">
              The application has changed since. Approval will refuse the loan until the
              difference is approved again.
            </p>
          ) : null}
        </Alert>
      ) : null}

      {outstanding && canApproveVariance ? (
        <VarianceApprovalForm
          loanId={loanId}
          agreedTotal={agreed.agreedTotal}
          calculatedTotal={agreed.calculatedTotal}
          difference={difference?.difference ?? null}
        />
      ) : outstanding ? (
        <Alert tone="warning">
          This difference is beyond what the business accepts without approval. An Owner
          must accept it and say why before the loan can be approved.
        </Alert>
      ) : null}
    </Card>
  );
}

/**
 * The approval itself, in two steps.
 *
 * ## Why the consequence is spelled out before the button appears
 *
 * An approval here is not a tick on a form. It names the two figures it was
 * shown, it is written to `loan_agreed_total_variances` and to the audit log
 * with the rate it was given, and the difference becomes *interest* on the
 * loan — because the schema requires the total to be principal plus interest,
 * so a higher agreed total is a higher effective rate. The product's own
 * ceiling bounds it and `approve_loan` refuses a shilling over, but what the
 * Owner is agreeing to is still a change to what the borrower pays.
 *
 * So the figures are restated, the consequence is said in money, and only then
 * is there a button. The same two-step a payment reversal uses, for the same
 * reason: the person pressing it should know what it does.
 */
function VarianceApprovalForm({
  loanId,
  agreedTotal,
  calculatedTotal,
  difference,
}: {
  readonly loanId: string;
  readonly agreedTotal: number;
  readonly calculatedTotal: number | null;
  readonly difference: number | null;
}) {
  const [state, formAction, pending] = useActionState<ActionResult | undefined, FormData>(
    approveLoanTotalVarianceAction,
    undefined,
  );

  const [confirming, setConfirming] = useState(false);
  const confirmRef = useFocusWhen<HTMLFormElement>(confirming);

  if (!confirming) {
    return (
      <div className="min-w-0 space-y-2">
        {state?.message !== undefined ? (
          <Alert tone={state.ok ? 'success' : 'danger'}>{state.message}</Alert>
        ) : null}
        <p className="text-text-muted text-sm">
          This difference is beyond what the business accepts without approval. Approving
          it records both figures and your justification against the loan, permanently.
        </p>
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            setConfirming(true);
          }}
        >
          Approve this difference&hellip;
        </Button>
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-3" ref={confirmRef} tabIndex={-1}>
      <input type="hidden" name="loanId" value={loanId} />

      {state?.message !== undefined ? (
        <Alert tone={state.ok ? 'success' : 'danger'}>{state.message}</Alert>
      ) : null}

      <Alert tone="warning" title="This changes what the borrower repays">
        <ul className="list-inside list-disc space-y-1">
          <li>
            The loan is approved against <Money amount={toUgx(agreedTotal)} />, not the{' '}
            {calculatedTotal === null ? (
              'figure the calculation produces'
            ) : (
              <Money amount={toUgx(calculatedTotal)} />
            )}{' '}
            the calculation produces.
          </li>
          {difference === null || difference === 0 ? null : (
            <li>
              The difference of <Money amount={toUgx(Math.abs(difference))} /> becomes{' '}
              {difference > 0 ? 'more' : 'less'} interest, carried on the final
              month&rsquo;s. The loan&rsquo;s recorded rate does not change, and the
              product&rsquo;s own ceiling still applies — approval refuses a shilling over
              it.
            </li>
          )}
          <li>
            The approval names these two figures. If either moves — the application is
            edited, or the rate resolves differently — approval will refuse the loan until
            the difference is approved again.
          </li>
          <li>
            It is recorded permanently against the loan, with your name and the reason
            below. It cannot be withdrawn.
          </li>
        </ul>
      </Alert>

      <div className="min-w-0 space-y-1.5">
        <Label htmlFor="variance-justification">
          Why the business accepts this total
        </Label>
        <textarea
          id="variance-justification"
          name="justification"
          rows={3}
          required
          maxLength={2000}
          className="border-border bg-surface text-text focus-visible:outline-accent w-full rounded-lg border p-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2"
        />
        <p className="text-text-muted text-sm">
          Recorded permanently against the loan, with both figures and the rate. Say what
          was agreed and with whom.
        </p>
        {state?.fieldErrors?.justification?.[0] !== undefined ? (
          <p className="text-danger text-sm">{state.fieldErrors.justification[0]}</p>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="danger" disabled={pending}>
          {pending ? 'Recording…' : 'Approve this difference'}
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={pending}
          onClick={() => {
            setConfirming(false);
          }}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}

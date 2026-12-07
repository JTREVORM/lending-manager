'use client';

import { useActionState, useState } from 'react';
import { useRouter } from 'next/navigation';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useFocusWhen } from '@/components/ui/focus-on-appear';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import {
  DataTable,
  NotRecorded,
  TableCell,
  TableHead,
  TableRow,
} from '@/components/ui/data-table';
import { Money } from '@/components/ui/money';
import { ROUTES } from '@/config/app';
import { recordPaymentAction } from '@/lib/payments/actions';
import {
  allocatePayment,
  channelLabel,
  describePaymentFailure,
  EXTERNAL_REFERENCE_LABEL,
  externalReferenceHint,
  findPaymentChannel,
  offeredChannels,
  requiresExternalReference,
  validatePaymentAmount,
  type PaymentChannel,
  type PaymentObligation,
  type PaymentMethod,
} from '@/lib/domain/payment';
import { formatUgx, toUgx } from '@/lib/domain/money';
import {
  DELINQUENCY_STATE_LABELS,
  type DelinquencyState,
} from '@/lib/domain/delinquency';
import type { PaymentActionResult } from '@/lib/payments/actions';
import { DateValue } from '@/components/ui/data-value';

/**
 * Recording a payment at the counter.
 *
 * ## The confirmation step is not decoration
 *
 * A staff member taking cash cannot un-take it. So the flow is deliberately
 * two steps: enter, then confirm against the figures — client, loan, amount,
 * method, balance before, balance after. The specification asks for exactly
 * that, and the reason is that a mistyped amount is far cheaper to catch
 * before posting than to reverse afterwards, which needs the Owner.
 *
 * ## Every figure shown here is recomputed by the server
 *
 * The preview below runs `allocatePayment` in the browser, which is the same
 * rule `post_payment` applies — but it is a **preview**. The server
 * re-derives the balance, re-checks the minimum and the outstanding cap
 * against a locked row, and allocates from its own figures. If the ledger
 * moved between this form rendering and the staff member confirming — another
 * payment, a reversal — the server's answer wins and the posting is refused
 * with a message saying why.
 *
 * So nothing here is trusted. It exists so the person at the counter is told
 * the consequence before they commit, not so the browser decides it.
 *
 * ## The idempotency key
 *
 * Minted server-side when this form is rendered and carried as a hidden
 * field. A double tap, a lost response or a back-button resubmission all send
 * the same key, and the database returns the payment that already exists
 * rather than recording the money twice. The disabled button below is a
 * courtesy; the key is the guarantee. See ADR-030.
 */
export function PaymentForm({
  loanId,
  loanNumber,
  clientName,
  clientNumber,
  obligations,
  outstanding,
  unpaidDue,
  minimumPayment,
  idempotencyKey,
  delinquency,
  onPosted,
  channels,
}: {
  readonly loanId: string;
  readonly loanNumber: string;
  readonly clientName: string;
  readonly clientNumber: string;
  readonly obligations: readonly PaymentObligation[];
  readonly outstanding: number;
  readonly unpaidDue: number;
  readonly minimumPayment: number | null;
  readonly idempotencyKey: string;
  /**
   * Phase 7. The itemised demand, so the amount the staff member asks for is
   * the one the screen can justify. Absent when the caller cannot read the
   * delinquency position, in which case the form falls back to Phase 6's
   * single "due now" figure.
   */
  readonly delinquency?: {
    readonly arrears: number;
    readonly dueToday: number;
    readonly currentDue: number;
    readonly contractualOutstanding: number;
    readonly penaltyRemaining: number;
    readonly penaltyEligible: boolean;
    readonly penaltyProjectedAmount: number;
    readonly state: DelinquencyState;
  };
  /**
   * The payment channels in use, from the register. Phase 7, F17: the
   * business's own list, not four literals compiled into this file, so a
   * channel the Owner registers appears here without a release.
   */
  readonly channels: readonly PaymentChannel[];
  readonly onPosted?: (paymentId: string) => void;
}) {
  const router = useRouter();

  const [result, submit, pending] = useActionState<
    PaymentActionResult | undefined,
    FormData
  >(async (previous, formData) => {
    const next = await recordPaymentAction(previous, formData);

    if (next.ok && next.paymentId !== undefined) {
      onPosted?.(next.paymentId);

      // Leave the form behind on success.
      //
      // `replace`, not `push`: the form's URL must not stay in history, or
      // the browser's back button offers to re-submit a payment that has
      // already been recorded. The destination reads the payment from the
      // ledger and shows the receipt number, the amount and the new balance
      // — none of which this form is in a position to state authoritatively,
      // because the amount the database accepted may differ from the one
      // typed here if a penalty was applied in the same transaction.
      router.replace(`${ROUTES.payments}/${next.paymentId}?recorded=1`);
    }

    return next;
  }, undefined);

  // Prefilled with what is due now, falling back to the minimum — the figure
  // the borrower has most likely come to pay. Editable, because they may pay
  // more.
  const suggested = unpaidDue > 0 ? unpaidDue : (minimumPayment ?? 0);

  const [amountText, setAmountText] = useState(suggested > 0 ? String(suggested) : '');
  // The first channel the register offers, which is Cash while Cash sorts
  // first. Not the literal `'cash'`: a business that has retired Cash would
  // otherwise open this form on a channel the database refuses.
  const [method, setMethod] = useState<PaymentMethod>(channels[0]?.code ?? '');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [confirming, setConfirming] = useState(false);
  const confirmRef = useFocusWhen<HTMLDivElement>(confirming);

  // The preview. Deliberately tolerant of input that is not yet a number —
  // somebody mid-type should not see an error on every keystroke.
  const parsedAmount = /^\d+$/.test(amountText.replace(/[\s,]/g, ''))
    ? Number(amountText.replace(/[\s,]/g, ''))
    : null;

  const failure =
    parsedAmount === null ? null : validatePaymentAmount(parsedAmount, obligations);

  const plan =
    parsedAmount !== null && failure === null
      ? (() => {
          try {
            return allocatePayment({
              amount: toUgx(parsedAmount),
              obligations,
            });
          } catch {
            return null;
          }
        })()
      : null;

  const channel = findPaymentChannel(channels, method);

  // A channel that carries somebody else's reference is incomplete without
  // it.
  //
  // The field is `required` and `post_payment` refuses without it, but
  // `Continue` is a `type="button"`, so the browser's own validation never
  // runs — which meant a cashier could reach the confirmation screen, read
  // the whole allocation, press "Record UGX …" and only then be told the
  // reference was missing. The reference is also what stops the same transfer
  // being recorded twice, so it is not a detail to collect late.
  const referenceMissing = requiresExternalReference(channel) && reference.trim() === '';

  const canContinue =
    parsedAmount !== null && failure === null && plan !== null && !referenceMissing;

  if (result?.ok === true) {
    // Shown for the moment between the action returning and the navigation
    // completing. The real confirmation is the page it is going to.
    return (
      <Alert tone="success">
        <span className="font-medium">{result.message}</span> Opening the receipt…
      </Alert>
    );
  }

  return (
    <form action={submit} className="min-w-0 space-y-4">
      <input type="hidden" name="loanId" value={loanId} />
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />

      {result?.ok === false ? <Alert tone="danger">{result.message}</Alert> : null}

      {/* --- Step one: the figures ------------------------------------- */}
      {confirming ? null : (
        <Card>
          <dl className="mb-4 grid min-w-0 gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="text-text-muted text-sm">Borrower</dt>
              <dd className="text-text font-medium break-words">
                {clientName}{' '}
                <span className="text-text-muted font-mono text-sm">{clientNumber}</span>
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-text-muted text-sm">Loan</dt>
              <dd className="text-text font-mono">{loanNumber}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-text-muted text-sm">Due now</dt>
              <dd className="text-text font-semibold tabular-nums">
                <Money amount={toUgx(delinquency?.currentDue ?? unpaidDue)} />
              </dd>
              {/* Itemised rather than summarised. "Payment doubled" would be
                  wrong the moment two collections are missed or one is partly
                  covered; the parts stay correct however many there are. */}
              {delinquency !== undefined && delinquency.arrears > 0 ? (
                <dd className="text-text-muted text-xs">
                  <Money amount={toUgx(delinquency.arrears)} /> previously unpaid plus{' '}
                  <Money amount={toUgx(delinquency.dueToday)} /> due today
                </dd>
              ) : null}
            </div>
            <div className="min-w-0">
              <dt className="text-text-muted text-sm">Total outstanding</dt>
              <dd className="text-text font-semibold tabular-nums">
                <Money amount={toUgx(outstanding)} />
              </dd>
              {delinquency !== undefined && delinquency.penaltyRemaining > 0 ? (
                <dd className="text-text-muted text-xs">
                  Includes <Money amount={toUgx(delinquency.penaltyRemaining)} /> penalty
                </dd>
              ) : null}
            </div>
          </dl>

          {delinquency?.penaltyEligible === true ? (
            <Alert
              tone="danger"
              title="A penalty will be added before this payment"
              className="mb-4"
            >
              This loan passed its grace period still owing money, so a charge of{' '}
              <span className="font-semibold">
                <Money amount={toUgx(delinquency.penaltyProjectedAmount)} />
              </span>{' '}
              applies. It is added to the loan the moment this payment is recorded, so the
              balance on the receipt will be higher than the figure above. Tell the
              borrower before taking their money.
            </Alert>
          ) : null}

          {delinquency !== undefined &&
          ['in_arrears', 'grace_period', 'penalty_due'].includes(delinquency.state) ? (
            <p className="text-text-muted mb-4 text-sm">
              This loan is {DELINQUENCY_STATE_LABELS[delinquency.state].toLowerCase()}.
            </p>
          ) : null}

          <div className="space-y-4">
            {/* `type="text"` with a numeric keypad, not `type="number"`: a
                number input accepts exponent and decimal forms that the
                shilling parser then has to reject, and on a phone it offers a
                keyboard that invites `4000.50`. */}
            <Field
              label="Amount received"
              name="amount"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              required
              value={amountText}
              onChange={(event) => {
                setAmountText(event.target.value);
              }}
              error={result?.fieldErrors?.amount?.[0]}
              hint={
                minimumPayment === null
                  ? undefined
                  : `At least ${formatUgx(toUgx(minimumPayment))}, at most ${formatUgx(toUgx(outstanding))}.`
              }
            />

            <fieldset className="min-w-0">
              <legend className="text-text mb-2 text-sm font-medium">
                How was it received?
              </legend>
              <div className="flex min-w-0 flex-wrap gap-2">
                {offeredChannels(channels).map((candidate) => (
                  <label
                    key={candidate.code}
                    className={`focus-within:outline-accent inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm focus-within:outline-2 focus-within:outline-offset-2 ${
                      method === candidate.code
                        ? 'border-accent bg-accent-surface text-accent'
                        : 'border-border text-text'
                    }`}
                  >
                    <input
                      type="radio"
                      name="paymentMethod"
                      value={candidate.code}
                      checked={method === candidate.code}
                      onChange={() => {
                        setMethod(candidate.code);
                      }}
                      className="sr-only"
                    />
                    {candidate.name}
                  </label>
                ))}
              </div>
            </fieldset>

            {requiresExternalReference(channel) ? (
              <Field
                label={EXTERNAL_REFERENCE_LABEL}
                name="externalReference"
                type="text"
                autoComplete="off"
                autoCapitalize="characters"
                required
                value={reference}
                onChange={(event) => {
                  setReference(event.target.value);
                }}
                error={result?.fieldErrors?.externalReference?.[0]}
                hint={externalReferenceHint(channel)}
              />
            ) : (
              // Not rendered at all for a channel that carries no reference,
              // rather than rendered and ignored: the database refuses a
              // reference on one, so offering the field would invite a
              // refusal.
              <p className="text-text-muted text-sm">
                {channelLabel(channels, method)} payments carry no external reference. The
                payment number is the reference.
              </p>
            )}

            <Field
              label="Note (optional)"
              name="notes"
              type="text"
              autoComplete="off"
              value={notes}
              onChange={(event) => {
                setNotes(event.target.value);
              }}
              error={result?.fieldErrors?.notes?.[0]}
            />
          </div>

          {failure !== null ? (
            <Alert tone="warning" className="mt-4">
              {describePaymentFailure(failure.code, failure.detail)}
            </Alert>
          ) : null}

          {plan !== null ? (
            <div className="border-border mt-4 min-w-0 rounded-lg border p-3">
              <p className="text-text text-sm font-medium">
                This payment would cover{' '}
                {plan.allocations.length === 1
                  ? '1 collection'
                  : `${String(plan.allocations.length)} collections`}
                .
              </p>
              <p className="text-text-muted mt-1 text-sm tabular-nums">
                <Money amount={plan.totalPrincipal} /> principal and{' '}
                <Money amount={plan.totalInterest} /> interest. Balance afterwards{' '}
                <Money amount={plan.outstandingAfter} />.
              </p>
              {plan.clearsLoan ? (
                <p className="text-success mt-1 text-sm font-medium">
                  This settles the loan in full.
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="mt-4">
            <Button
              type="button"
              disabled={!canContinue}
              onClick={() => {
                setConfirming(true);
              }}
            >
              Continue
            </Button>
          </div>
        </Card>
      )}

      {/* --- Step two: confirm ----------------------------------------- */}
      {confirming && plan !== null ? (
        // Takes focus when it appears: step one is unmounted by now, so the
        // button that was focused no longer exists and the browser would drop
        // focus to `<body>`. See `useFocusWhen`.
        <Card ref={confirmRef} tabIndex={-1} aria-labelledby="confirm-payment-heading">
          {/* Step one is unmounted while this step is shown, and an unmounted
              input is not submitted — so the amount, the method, the reference
              and the note are carried here as hidden fields. Without them the
              submission arrives with `loanId` and the idempotency key alone,
              and the action rejects it for fields the staff member can no
              longer see. The values are the same state step one edits, so the
              two steps cannot disagree. */}
          <input type="hidden" name="amount" value={amountText} />
          <input type="hidden" name="paymentMethod" value={method} />
          {requiresExternalReference(channel) ? (
            <input type="hidden" name="externalReference" value={reference} />
          ) : null}
          <input type="hidden" name="notes" value={notes} />

          <h3 id="confirm-payment-heading" className="text-text text-lg font-semibold">
            Confirm this payment
          </h3>
          <p className="text-text-muted mt-1 text-sm">
            Check every figure against what the borrower handed over. Once recorded, a
            payment can only be withdrawn by the Owner, as a reversal.
          </p>

          <dl className="mt-4 grid min-w-0 gap-3 sm:grid-cols-2">
            <Confirm label="Borrower">
              {clientName} <span className="font-mono">{clientNumber}</span>
            </Confirm>
            <Confirm label="Loan">
              <span className="font-mono">{loanNumber}</span>
            </Confirm>
            <Confirm label="Amount">
              <span className="text-lg font-semibold tabular-nums">
                <Money amount={plan.amount} />
              </span>
            </Confirm>
            <Confirm label="Method">{channelLabel(channels, method)}</Confirm>
            <Confirm label="Balance before">
              <span className="tabular-nums">
                <Money amount={plan.outstandingBefore} />
              </span>
            </Confirm>
            <Confirm label="Balance after">
              <span className="font-semibold tabular-nums">
                <Money amount={plan.outstandingAfter} />
              </span>
            </Confirm>
          </dl>

          <div className="mt-4">
            <DataTable caption="How this payment would be applied" density="compact">
              <thead>
                <tr>
                  <TableHead width="count">Collection</TableHead>
                  <TableHead width="date">Due</TableHead>
                  <TableHead width="money" align="numeric">
                    Principal
                  </TableHead>
                  <TableHead width="money" align="numeric">
                    Interest
                  </TableHead>
                  <TableHead width="money" align="numeric">
                    Penalty
                  </TableHead>
                  <TableHead width="money" align="numeric">
                    Applied
                  </TableHead>
                </tr>
              </thead>
              <tbody>
                {plan.allocations.map((entry) => {
                  const target = obligations.find(
                    (row) => row.obligationId === entry.obligationId,
                  );

                  return (
                    <TableRow key={entry.obligationId}>
                      <TableCell header width="count" className="text-text font-normal">
                        {/* A penalty is named, not numbered: "1" in a column
                            of collection numbers would read as the first
                            collection. */}
                        {entry.kind === 'penalty' ? 'Penalty' : entry.sequenceNumber}
                      </TableCell>
                      <TableCell width="date" className="text-text-muted">
                        {target === undefined ? (
                          <NotRecorded />
                        ) : (
                          <DateValue value={target.effectiveDate} />
                        )}
                      </TableCell>
                      <TableCell width="money" align="numeric" className="text-text">
                        <Money amount={entry.allocatedPrincipal} />
                      </TableCell>
                      <TableCell width="money" align="numeric" className="text-text">
                        <Money amount={entry.allocatedInterest} />
                      </TableCell>
                      <TableCell width="money" align="numeric" className="text-text">
                        <Money amount={entry.allocatedPenalty} />
                      </TableCell>
                      <TableCell
                        width="money"
                        align="numeric"
                        className="text-text font-medium"
                      >
                        <Money amount={entry.allocatedAmount} />
                      </TableCell>
                    </TableRow>
                  );
                })}
              </tbody>
            </DataTable>
          </div>

          <p className="text-text-muted mt-3 text-sm">
            Interest on each collection is covered before its principal. The schedule
            itself does not change — these collections keep their dates and amounts.
          </p>

          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="submit" disabled={pending}>
              {pending ? 'Recording…' : `Record ${formatUgx(plan.amount)}`}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={pending}
              onClick={() => {
                setConfirming(false);
              }}
            >
              Back
            </Button>
          </div>
        </Card>
      ) : null}
    </form>
  );
}

function Confirm({
  label,
  children,
}: {
  readonly label: string;
  readonly children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-text-muted text-sm">{label}</dt>
      <dd className="text-text mt-0.5 break-words">{children}</dd>
    </div>
  );
}

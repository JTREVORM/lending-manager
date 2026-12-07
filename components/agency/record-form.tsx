'use client';

import { useActionState, useEffect, useId, useMemo, useRef, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Label } from '@/components/ui/label';
import { Money } from '@/components/ui/money';
import {
  recordAgencyTransactionAction,
  type AgencyActionResult,
} from '@/lib/agency/actions';
import { toUgx } from '@/lib/domain/money';
import {
  AGENCY_CUSTOMER_FEE_MODE_LABELS,
  AGENCY_CUSTOMER_FEE_MODES,
  agencyDirectionPaysOut,
  type AgencyCustomerFeeMode,
} from '@/lib/domain/agency';
import type {
  AgencyFloatRow,
  AgencyServiceTypeRow,
  OperatingBranchOption,
} from '@/lib/domain/agency';

export interface RecordFormProps {
  /** Services the officer may post against: live providers only. */
  readonly services: readonly AgencyServiceTypeRow[];
  /** Tills available for a float-model provider. */
  readonly tills: readonly AgencyFloatRow[];
  /**
   * The branches this officer may record at.
   *
   * One entry, their own, for a branch-assigned officer. Every open branch
   * for one with no branch of their own, who has to choose.
   */
  readonly branches: readonly OperatingBranchOption[];
  /** Their own branch, or null for a Head Office account. */
  readonly ownBranch: OperatingBranchOption | null;
  /**
   * Confirmed commission terms per provider, as basis points or a fixed
   * amount — whichever the provider actually has. Absent when a provider's
   * terms are not approved, in which case no figure is shown at all rather
   * than a guess.
   */
  readonly terms: Readonly<
    Record<string, { readonly rateBps: number | null; readonly fixed: number | null }>
  >;
}

/**
 * Recording one agency transaction.
 *
 * ## There is no commission field
 *
 * Deliberate, and it is the Phase 4B-S decision carried into the interface: an
 * operator-typed commission is how recognised income becomes whatever somebody
 * entered. The posting engine computes it from the provider's configured terms,
 * and a difference from those terms needs an Owner's authorisation with a
 * reason and external evidence — which is its own screen, not a field here.
 *
 * What this form does show, read-only, is what those terms *will* produce, so
 * the officer can tell the customer before confirming. It is an estimate
 * rendered from the same integer arithmetic the engine uses (half-up on basis
 * points), and the engine recomputes it under lock at posting. When a
 * provider's terms are not confirmed, nothing is shown.
 *
 * ## The fee, and how it crossed the counter
 *
 * Decision OD-5: a deposit's fee is always paid over and above the amount
 * deposited, and a withdrawal's fee is either taken out of the cash handed
 * over or collected as a second movement of cash. The database has carried
 * both since Phase 4E — the column, the two check constraints, the posting
 * engine's second cash line and the `p_customer_fee_mode` argument — and this
 * form was the one thing never passing it. So every fee a counter recorded was
 * booked as a deduction, including the ones physically collected, and a day of
 * those understates the cash paid out and the cash received by the same amount.
 * The drawer still reconciled, which is why it was not obvious: the net is
 * identical and only the gross is wrong.
 *
 * The control is therefore the fee's *first* question rather than a modifier
 * hung off the amount, and it has the three answers a counter actually has:
 * no fee, deducted, collected. The amount box appears only once one of the
 * latter two is chosen, so "a mode with no fee" — which the database refuses
 * twice — is not a state this form can be left in. Choosing "no fee" returns
 * the amount to zero rather than hiding a figure the officer last typed.
 *
 * On a deposit or a payment the select is absent entirely, and the amount box
 * keeps its own wording. That is not the form deciding the rule: the database
 * refuses a mode on those directions in the direction's own words, and this
 * only declines to offer a control that would be refused.
 *
 * ## Double submission, and the thing that is not one
 *
 * The idempotency key answers one question: "did the submission I just made
 * arrive?" So it has to survive a retry of *that* submission and must not
 * survive past it.
 *
 * Phase 4D built only the first half. The key was minted once per mounted
 * form, which is right for a double tap and wrong for everything after a
 * success: a secretary who recorded one customer and then typed the next
 * without reloading sent the second transaction under the first one's key,
 * and the database - correctly idempotent - handed back the first
 * transaction while this form reported success. The second customer's money
 * was never recorded.
 *
 * So the key is `mount nonce + attempt`, and the attempt advances on a
 * confirmed success and on nothing else:
 *
 *   - **pending** - the button is disabled, so a double tap cannot submit
 *     twice from here at all;
 *   - **failed, or never answered** - the key is unchanged, so the officer's
 *     retry is the same submission asked again and the database returns the
 *     first transaction rather than writing a second;
 *   - **succeeded** - a new key, and the customer's fields are cleared, so
 *     the next customer is a new transaction.
 *
 * None of that is a guarantee on its own, which is why the database makes
 * the same distinction itself: `create_agency_transaction` refuses a key
 * already recorded against materially different details instead of returning
 * the earlier transaction. This form is the convenience; that is the control.
 */
export function RecordForm({
  services,
  tills,
  terms,
  branches,
  ownBranch,
}: RecordFormProps) {
  const [result, submit, pending] = useActionState<
    AgencyActionResult | undefined,
    FormData
  >(recordAgencyTransactionAction, undefined);

  const formId = useId();

  /**
   * One nonce per mounted form, and one attempt number per recorded
   * transaction. Together they are the submission's identity.
   */
  const [mountNonce] = useState(
    () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
  );
  const [attempt, setAttempt] = useState(0);
  const idempotencyKey = `ui-${mountNonce}-${String(attempt)}`;

  const [serviceId, setServiceId] = useState(services[0]?.id ?? '');

  /**
   * Every field the officer types is controlled, and that is not a style
   * preference.
   *
   * React resets an uncontrolled form after a form action completes -
   * whatever the action returned. So a submission that failed, or that the
   * counter's connection never answered, used to leave the officer staring
   * at a blank form with the customer in front of them and no idea whether
   * the money had moved. Holding the values in state keeps them through a
   * failure, and lets a success clear them deliberately rather than as a
   * side effect of the framework.
   */
  const [principal, setPrincipal] = useState('');
  const [fee, setFee] = useState('0');
  /**
   * Empty is "no fee", which is the answer at most counters most of the day.
   * It is also what a deposit carries, and what every transaction recorded
   * before this correction carried.
   */
  const [feeMode, setFeeMode] = useState<AgencyCustomerFeeMode | ''>('');
  const [customerIdentifier, setCustomerIdentifier] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [providerReference, setProviderReference] = useState('');
  const [description, setDescription] = useState('');

  /**
   * A recorded transaction ends this submission.
   *
   * The attempt advances, which retires the key, and the fields that
   * describe a customer are cleared so the next one starts empty. The
   * service and the till stay as they are: a counter works one provider at
   * a time, and re-choosing it for every customer in the queue is how an
   * officer ends up recording against the wrong till.
   *
   * Adjusted during render against the last result this form has seen,
   * rather than in an effect. `result` keeps its identity until the next
   * submission resolves, so the comparison fires exactly once per
   * resolution - and React re-renders with the new state before anything
   * reaches the screen, so the officer never sees the old customer's
   * details beside a success message.
   */
  const [handled, setHandled] = useState(result);
  if (result !== handled) {
    setHandled(result);
    if (result?.ok === true) {
      setAttempt((n) => n + 1);
      setPrincipal('');
      setFee('0');
      setFeeMode('');
      setCustomerIdentifier('');
      setCustomerName('');
      setProviderReference('');
      setDescription('');
    }
  }

  /**
   * Every select on this form is paired with a hidden input, and its displayed
   * value is re-applied once a submission resolves. Both halves are needed,
   * and neither is decorative.
   *
   * React resets the form when a form action completes. It restores a
   * controlled **input**'s value afterwards; it does not restore a controlled
   * **select**, because it compares the `value` prop against the one it last
   * rendered, finds it unchanged, and skips the DOM update. So after any
   * resolved submission the select shows its *first option* while the state —
   * and every piece of this screen's logic — still holds what the officer
   * chose. The same is true of a radio group's `checked`, which is why the
   * mode is a select and not three buttons.
   *
   * `formData.get()` reads the DOM, so that was not cosmetic. An officer who
   * chose the third service, was refused for something else and pressed Record
   * again sent the **first** service in the list: another provider, possibly
   * another direction, and a journal for a transaction nobody performed. The
   * refusal that sent them round the loop could be anything — a till at
   * another branch, a duplicate reference, a connection that never answered.
   * The same applied to the branch and the till, and would have applied to the
   * fee mode, where the reverted option reads "No fee on this transaction" and
   * a collected fee would have been recorded as a deducted one.
   *
   * **The hidden input** is what the action reads, so the submitted value is
   * the state rather than whatever the DOM was last left showing. It is an
   * input, so React restores it, and it is what makes the payload correct
   * whatever the screen ends up displaying.
   *
   * **The effect** is what the officer sees. It has to run *after* React's own
   * reset rather than in the render that observed the result — a remount
   * triggered from that render was reset again in the same commit — so this
   * puts the value back imperatively, which is the one operation React has
   * declined to perform. It is not derived state and it holds no state of its
   * own: it re-applies what state already says.
   */
  const branchSelect = useRef<HTMLSelectElement | null>(null);
  const serviceSelect = useRef<HTMLSelectElement | null>(null);
  const tillSelect = useRef<HTMLSelectElement | null>(null);
  const feeModeSelect = useRef<HTMLSelectElement | null>(null);

  const service = services.find((s) => s.id === serviceId) ?? null;
  const providerTerms = service === null ? undefined : terms[service.providerId];

  /**
   * Whether cash leaves the till on this service, and so whether the fee has a
   * mode to choose. Asked of the domain helper, which phrases it as the posting
   * engine does, so the form offers the control on exactly the directions
   * `create_agency_transaction()` accepts one on.
   */
  const paysOut = service !== null && agencyDirectionPaysOut(service.direction);

  /**
   * What this service asks the cashier for — §11.9.
   *
   * The Owner decides it when the service is registered or revised, and the
   * database refuses a transaction that omits any of it. So the form says
   * which thing is wanted, by the name the cashier will recognise, rather
   * than offering one field called "Customer identifier" for a meter number,
   * an account number and a phone number alike and letting a refusal explain
   * the difference. A service that asks for nothing in particular keeps the
   * general wording: that is not a default, it is what no configuration
   * means.
   */
  const asks =
    service === null
      ? null
      : {
          identifier: service.requiresMeterNumber
            ? { label: 'Meter number', hint: 'The meter the customer is paying for.' }
            : service.requiresAccountNumber
              ? {
                  label: 'Account number',
                  hint: 'The account at the provider this is for.',
                }
              : {
                  label: 'Customer identifier',
                  hint: 'The phone number, meter number or account the customer gave.',
                },
          name: service.requiresCustomerName,
        };

  /**
   * The operating branch.
   *
   * An officer with a branch of their own records at it and is told so
   * rather than asked. One with none starts on no branch at all: a
   * pre-selected first option would be the silent default this correction
   * exists to remove, and the officer would never see the choice they were
   * making.
   */
  const [branchId, setBranchId] = useState(ownBranch?.id ?? '');

  /**
   * The chosen till, and the first available one until the officer chooses.
   *
   * Held in state rather than read off an uncontrolled select so that a
   * refusal does not move it: the officer who picked the second till and was
   * refused for an unrelated reason used to find the first one selected, and
   * a till is a float account, so posting against the wrong one takes value
   * out of the wrong balance.
   *
   * Derived rather than stored outright because the list changes with the
   * service and the branch. A stored id that is no longer on offer would be
   * submitted anyway and refused by the database as a till belonging to
   * somebody else, so it falls back to the first available — which is what the
   * uncontrolled select showed, and the behaviour every existing scenario was
   * written against.
   */
  const [tillId, setTillId] = useState('');

  const providerTills = useMemo(
    () =>
      service === null
        ? []
        : tills.filter(
            (t) => t.providerId === service.providerId && t.branchId === branchId,
          ),
    [service, tills, branchId],
  );

  const effectiveTill = providerTills.some((t) => t.floatAccountId === tillId)
    ? tillId
    : (providerTills[0]?.floatAccountId ?? '');

  useEffect(() => {
    // Keyed on `result`: a submission resolved, so the form was reset. The
    // state values are in the dependency list too, which only ever makes this
    // write what React has already written.
    for (const [element, value] of [
      [branchSelect.current, branchId],
      [serviceSelect.current, serviceId],
      [tillSelect.current, effectiveTill],
      [feeModeSelect.current, feeMode],
    ] as const) {
      if (element !== null && element.value !== value) element.value = value;
    }
  }, [result, branchId, serviceId, effectiveTill, feeMode]);

  /**
   * What the configured terms produce, for display only.
   *
   * Half-up in integer arithmetic, matching `agency_commission_for`:
   * `(principal * bps + 5000) / 10000`. A provider configuring both a rate and
   * a fixed amount is refused by the database rather than resolved, so this
   * shows nothing in that case instead of choosing one.
   */
  const estimate = useMemo(() => {
    if (providerTerms === undefined) return null;
    const amount = Number.parseInt(principal.replace(/[^0-9]/g, ''), 10);
    if (!Number.isFinite(amount) || amount <= 0) return null;
    const { rateBps, fixed } = providerTerms;
    if (rateBps !== null && fixed !== null) return null;
    if (rateBps !== null) return Math.trunc((amount * rateBps + 5000) / 10000);
    if (fixed !== null) return fixed;
    return null;
  }, [providerTerms, principal]);

  /**
   * What will actually cross the counter, for the officer to say out loud
   * before confirming.
   *
   * Derived display only, like the commission panel above it: the posting
   * engine decides the legs. It exists because the two modes are the same net
   * figure and a different pair of movements, and the moment to notice that
   * the wrong one is selected is while the customer is still standing there.
   */
  const crossing = useMemo(() => {
    if (!paysOut || feeMode === '') return null;
    const amount = Number.parseInt(principal.replace(/[^0-9]/g, ''), 10);
    const charged = Number.parseInt(fee.replace(/[^0-9]/g, ''), 10);
    if (!Number.isFinite(amount) || amount <= 0) return null;
    if (!Number.isFinite(charged) || charged <= 0) return null;
    // The engine refuses a fee that leaves nothing to pay out; showing a
    // negative figure here would be inventing an arithmetic it rejects.
    if (feeMode === 'deduct_from_payout' && charged >= amount) return null;
    return {
      received: feeMode === 'deduct_from_payout' ? amount - charged : amount,
      collected: feeMode === 'collect_separately' ? charged : 0,
    };
  }, [paysOut, feeMode, principal, fee]);

  if (services.length === 0) {
    return (
      <Alert tone="info">
        No service is available to post against. Every provider is still provisional or
        inactive, which is deliberate until its commercial terms are approved.
      </Alert>
    );
  }

  return (
    <Card>
      <form action={submit} className="min-w-0 space-y-4">
        <input type="hidden" name="idempotencyKey" value={idempotencyKey} />

        {ownBranch !== null ? (
          <>
            <input type="hidden" name="branchId" value={ownBranch.id} />
            <p className="text-text-muted text-sm">
              Recording at <span className="font-semibold">{ownBranch.branchCode}</span> —{' '}
              {ownBranch.name}, the branch your account is assigned to. Transactions
              cannot be recorded at another branch from this account.
            </p>
          </>
        ) : branches.length === 0 ? (
          <Alert tone="warning">
            Your account is not assigned to a branch, and no open branch could be read, so
            there is nowhere to record this transaction. This is not a statement that the
            business has no branches.
          </Alert>
        ) : (
          <div className="min-w-0 space-y-1">
            <Label htmlFor={`${formId}-branch`}>Branch</Label>
            <input type="hidden" name="branchId" value={branchId} />
            <select
              ref={branchSelect}
              id={`${formId}-branch`}
              required
              value={branchId}
              onChange={(event) => setBranchId(event.target.value)}
              className="border-border bg-surface focus-visible:ring-brand h-11 w-full min-w-0 rounded-lg border px-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
            >
              <option value="">Choose the branch</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.branchCode} — {b.name}
                </option>
              ))}
            </select>
            <p className="text-text-muted text-xs">
              Your account is not assigned to a branch, so the branch has to be said. It
              decides which drawer the cash moves through and which tills are available
              below; it is never assumed.
            </p>
            {result?.fieldErrors?.branchId?.[0] === undefined ? null : (
              <p className="text-danger text-xs">{result.fieldErrors.branchId[0]}</p>
            )}
          </div>
        )}

        <div className="min-w-0 space-y-1">
          <Label htmlFor={`${formId}-service`}>Service</Label>
          <input type="hidden" name="transactionTypeId" value={serviceId} />
          <select
            ref={serviceSelect}
            id={`${formId}-service`}
            required
            value={serviceId}
            onChange={(event) => {
              /*
                A fee belongs to the service that charged it, and the mode is
                only answerable for some directions. Carrying either across a
                deliberate change of service is how a deposit's fee ends up
                on a withdrawal with no mode said, which the database would
                book as a deduction. Clearing is not the same as losing: a
                refusal preserves everything, and this is not a refusal.
              */
              setServiceId(event.target.value);
              setFee('0');
              setFeeMode('');
            }}
            className="border-border bg-surface focus-visible:ring-brand h-11 w-full min-w-0 rounded-lg border px-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
          >
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.providerName} — {s.name} ({s.direction})
              </option>
            ))}
          </select>
          {result?.fieldErrors?.transactionTypeId?.[0] === undefined ? null : (
            <p className="text-danger text-xs">
              {result.fieldErrors.transactionTypeId[0]}
            </p>
          )}
        </div>

        {service !== null && branchId !== '' && providerTills.length === 0 ? (
          <Alert tone="info">
            {service.providerName} has no active till at the branch you have chosen. A
            transaction settled from electronic float needs one, and the database refuses
            a till belonging to another branch.
          </Alert>
        ) : null}

        {providerTills.length === 0 ? null : (
          <div className="min-w-0 space-y-1">
            <Label htmlFor={`${formId}-till`}>Float till</Label>
            <input type="hidden" name="floatAccountId" value={effectiveTill} />
            <select
              ref={tillSelect}
              id={`${formId}-till`}
              required
              value={effectiveTill}
              onChange={(event) => setTillId(event.target.value)}
              className="border-border bg-surface focus-visible:ring-brand h-11 w-full min-w-0 rounded-lg border px-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
            >
              {providerTills.map((t) => (
                <option key={t.floatAccountId} value={t.floatAccountId}>
                  {t.tillName} — {t.branchCode} (holds {t.balance.toLocaleString('en-UG')}
                  )
                </option>
              ))}
            </select>
          </div>
        )}

        <Field
          label="Amount (UGX)"
          name="principalAmount"
          inputMode="numeric"
          required
          value={principal}
          onChange={(event) => setPrincipal(event.target.value)}
          hint="A whole number of shillings."
          error={result?.fieldErrors?.principalAmount?.[0]}
        />

        {/*
          Decision OD-5. The fee's first question, and absent on a deposit or a
          payment — where the answer is always "on top of the amount" and a
          control offering anything else would be refused by the database.
        */}
        {paysOut ? (
          <div className="min-w-0 space-y-1">
            <Label htmlFor={`${formId}-fee-mode`}>Customer fee</Label>
            <input type="hidden" name="customerFeeMode" value={feeMode} />
            <select
              ref={feeModeSelect}
              id={`${formId}-fee-mode`}
              value={feeMode}
              onChange={(event) => {
                const next = event.target.value as AgencyCustomerFeeMode | '';
                setFeeMode(next);
                // No fee means no figure. Leaving the last one typed but
                // hidden is how a counter records a fee it meant to waive.
                if (next === '') setFee('0');
              }}
              className="border-border bg-surface focus-visible:ring-brand h-11 w-full min-w-0 rounded-lg border px-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
            >
              <option value="">No fee on this transaction</option>
              {AGENCY_CUSTOMER_FEE_MODES.map((mode) => (
                <option key={mode} value={mode}>
                  {AGENCY_CUSTOMER_FEE_MODE_LABELS[mode]}
                </option>
              ))}
            </select>
            <p className="text-text-muted text-xs">
              Cash leaves the till on this service, so a fee is either taken out of what
              the customer receives or handed over as its own payment. Both leave the
              drawer at the same figure, and they are different movements of cash — the
              day&rsquo;s count reconciles against the movements, not the net.
            </p>
            {result?.fieldErrors?.customerFeeMode?.[0] === undefined ? null : (
              <p className="text-danger text-xs">
                {result.fieldErrors.customerFeeMode[0]}
              </p>
            )}
          </div>
        ) : null}

        {paysOut && feeMode === '' ? (
          /*
            Explicitly zero rather than absent. The action reads a missing
            control as zero anyway, but a form that says what it means does not
            depend on that reading staying true.
          */
          <input type="hidden" name="customerFee" value="0" />
        ) : (
          <Field
            label={paysOut ? 'Fee amount (UGX)' : 'Customer fee (UGX)'}
            name="customerFee"
            inputMode="numeric"
            value={fee}
            onChange={(event) => setFee(event.target.value)}
            hint={
              feeMode === 'deduct_from_payout'
                ? 'Taken out of the cash handed over, so the customer receives the amount less this.'
                : feeMode === 'collect_separately'
                  ? 'The customer receives the whole amount and hands this over on top of it.'
                  : 'What the customer paid us on top of the amount, if anything.'
            }
            error={result?.fieldErrors?.customerFee?.[0]}
          />
        )}

        {/* Read-only, and absent until both figures are a workable pair. */}
        {crossing === null ? null : (
          <div
            className="border-border bg-surface-sunken min-w-0 rounded-lg border p-3"
            aria-live="polite"
          >
            <p className="text-text-muted text-xs font-medium">
              What crosses the counter
            </p>
            <p className="mt-1 text-sm">
              The customer receives{' '}
              <span className="font-semibold">
                <Money amount={toUgx(crossing.received)} />
              </span>
              {crossing.collected === 0 ? (
                ', with the fee already taken out of it.'
              ) : (
                <>
                  {' '}
                  and hands over{' '}
                  <span className="font-semibold">
                    <Money amount={toUgx(crossing.collected)} />
                  </span>{' '}
                  for the fee.
                </>
              )}
            </p>
            <p className="text-text-muted mt-1 text-[10px]">
              Derived from the figures above, to say to the customer before confirming.
              The journal records each movement of cash on its own line.
            </p>
          </div>
        )}

        {/* Read-only, and absent when the terms are not confirmed. */}
        <div
          className="border-border bg-surface-sunken min-w-0 rounded-lg border p-3"
          aria-live="polite"
        >
          <p className="text-text-muted text-xs font-medium">
            Commission these terms produce
          </p>
          {estimate === null ? (
            <p className="text-text-muted mt-1 text-sm">
              {providerTerms === undefined
                ? 'This provider has no confirmed commission terms, so no figure is shown.'
                : 'Enter an amount to see it.'}
            </p>
          ) : (
            <p className="mt-1 text-sm font-semibold">
              <Money amount={toUgx(estimate)} />
            </p>
          )}
          <p className="text-text-muted mt-1 text-[10px]">
            Calculated by the posting engine, not entered here. A difference from the
            provider&rsquo;s terms needs the Owner&rsquo;s authorisation.
          </p>
        </div>

        {/*
          Cleared on a recorded transaction and kept through a failure. The
          next customer's reference must not be the last customer's, and a
          form that still reads "Nakato" after Nakato's transaction was
          recorded is a form that invites recording it twice.
        */}
        <Field
          label={asks?.identifier.label ?? 'Customer identifier'}
          name="customerIdentifier"
          required
          autoComplete="off"
          value={customerIdentifier}
          onChange={(event) => setCustomerIdentifier(event.target.value)}
          hint={
            asks?.identifier.hint ??
            'The phone number, meter number or account the customer gave.'
          }
          error={result?.fieldErrors?.customerIdentifier?.[0]}
        />

        <Field
          label="Customer name"
          name="customerName"
          required={asks?.name === true}
          autoComplete="off"
          value={customerName}
          onChange={(event) => setCustomerName(event.target.value)}
          hint={
            asks?.name === true
              ? 'This service asks for it, and a transaction without it is refused.'
              : 'Optional.'
          }
          error={result?.fieldErrors?.customerName?.[0]}
        />

        <Field
          label="Provider reference"
          name="providerReference"
          required
          autoComplete="off"
          value={providerReference}
          onChange={(event) => setProviderReference(event.target.value)}
          hint="What the provider's own system called it. Checked for duplicates."
          error={result?.fieldErrors?.providerReference?.[0]}
        />

        <Field
          label="Note"
          name="description"
          autoComplete="off"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          hint="Optional."
          error={result?.fieldErrors?.description?.[0]}
        />

        <div className="min-w-0">
          <Button type="submit" loading={pending} className="w-full sm:w-auto">
            Record transaction
          </Button>
          <p className="text-text-muted mt-2 text-xs">
            Recording does not post anything. A second officer verifies it, and
            verification is what writes the journal.
          </p>
        </div>

        {result === undefined ? null : (
          <Alert tone={result.ok ? 'success' : 'danger'}>{result.message}</Alert>
        )}
      </form>
    </Card>
  );
}

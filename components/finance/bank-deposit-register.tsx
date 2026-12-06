'use client';

import { useActionState, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field, SelectField } from '@/components/ui/field';
import { useFormValues } from '@/components/ui/form-values';
import { Money } from '@/components/ui/money';
import {
  confirmCashReturnAction,
  openDepositInvestigationAction,
  recordBankDepositAction,
  reverseBankClearanceAction,
  verifyBankDepositAction,
  type FinanceActionResult,
} from '@/lib/finance/actions';
import {
  DEPOSIT_STATUS_LABELS,
  type BankDepositRow,
  type CashAccountAvailability,
  type LedgerAccountSummary,
} from '@/lib/domain/finance';
import { cn } from '@/lib/utils/cn';

export interface BankDepositRegisterProps {
  readonly deposits: readonly BankDepositRow[];
  readonly accounts: readonly LedgerAccountSummary[];
  readonly availability: readonly CashAccountAvailability[];
  readonly canRecord: boolean;
  readonly canVerify: boolean;
  readonly canReverse: boolean;
  readonly className?: string;
}

/**
 * A key the browser mints, so a double submission records one deposit.
 *
 * `globalThis.crypto`, not `node:crypto`. This is a client component, and
 * importing the Node module pulled its browser polyfill into this route's
 * first load — 133 KB gzipped in one chunk, which took `/finance/deposits` to
 * 1,009 KB uncompressed, 245 KB more than any other route in the
 * application and 450 KB more than its own sibling. `tests/integration/bundle.test.ts`
 * is the test that caught it. The Web Crypto API has `randomUUID` in every
 * browser the application supports and in the Node that renders it, so the
 * fallback it was there for does not exist.
 */
function newKey(): string {
  return globalThis.crypto.randomUUID();
}

/** Everything the deposit form collects, as the controls hold it. */
interface DepositFormValues {
  fromAccountId: string;
  bankAccountId: string;
  amount: string;
  description: string;
}

const BLANK_DEPOSIT_FORM: DepositFormValues = {
  fromAccountId: '',
  bankAccountId: '',
  amount: '',
  description: '',
};

export function BankDepositRegister({
  deposits,
  accounts,
  availability,
  canRecord,
  canVerify,
  canReverse,
  className,
}: BankDepositRegisterProps) {
  const [key, setKey] = useState<string>(() => newKey());

  const [recordResult, record, recording] = useActionState<
    FinanceActionResult | undefined,
    FormData
  >(recordBankDepositAction, undefined);
  // Decision B, items 1-5. Every answer held outside the DOM, so a refusal
  // costs a correction rather than a re-entry. Before this the form marked no
  // field and React 19 emptied it when the action settled, so an operator who
  // mistyped an amount retyped the whole deposit without ever learning which
  // answer was wrong. `useFormValues` sets out why a `<select>` needs the ref
  // as well as the value.
  const { values, set, formRef } = useFormValues(BLANK_DEPOSIT_FORM, recordResult);

  const recordErrors = recordResult?.fieldErrors ?? {};
  const recordErrorFor = (name: keyof DepositFormValues): string | undefined =>
    recordErrors[name]?.[0];

  const tills = accounts.filter(
    (a) => a.cashKind !== null && a.cashKind !== 'bank' && a.isPostable,
  );
  const banks = accounts.filter((a) => a.cashKind === 'bank' && a.isPostable);
  const availableOf = (accountId: string) =>
    availability.find((a) => a.accountId === accountId)?.available ?? 0;

  return (
    <div className={cn('min-w-0 space-y-8', className)}>
      {canRecord && tills.length > 0 && banks.length > 0 ? (
        <section aria-labelledby="record-deposit-heading">
          <h2 id="record-deposit-heading" className="text-text text-sm font-semibold">
            Take cash to the bank
          </h2>
          <p className="text-text-muted mt-1 text-xs">
            The money leaves the till now and reaches the bank when somebody else verifies
            the bank&rsquo;s own record of it.
          </p>

          {recordResult !== undefined ? (
            <Alert tone={recordResult.ok ? 'success' : 'danger'} className="mt-3">
              {recordResult.message}
            </Alert>
          ) : null}

          <form
            ref={formRef}
            action={(formData) => {
              record(formData);
              // A new key for the next deposit, so the one just submitted
              // cannot be replayed by a second click.
              setKey(newKey());
            }}
            className="mt-3"
          >
            <input type="hidden" name="idempotencyKey" value={key} />
            <Card className="grid min-w-0 gap-4 p-4 sm:grid-cols-2">
              {/* `SelectField` rather than a bare `<select>`: it carries the
                  label, the hint and the error with the accessibility
                  plumbing done once, which a hand-rolled label cannot. */}
              <SelectField
                label="Taken from"
                name="fromAccountId"
                required
                placeholder="Choose a till"
                value={values.fromAccountId}
                error={recordErrorFor('fromAccountId')}
                onChange={(event) => set('fromAccountId', event.target.value)}
                options={tills.map((account) => ({
                  value: account.accountId,
                  label: `${account.name} — ${String(availableOf(account.accountId))} available`,
                }))}
              />

              <SelectField
                label="Paid in to"
                name="bankAccountId"
                required
                placeholder="Choose a bank account"
                value={values.bankAccountId}
                error={recordErrorFor('bankAccountId')}
                onChange={(event) => set('bankAccountId', event.target.value)}
                options={banks.map((account) => ({
                  value: account.accountId,
                  label: account.name,
                }))}
              />

              <Field
                label="Amount"
                name="amount"
                inputMode="numeric"
                required
                hint="Whole shillings."
                value={values.amount}
                error={recordErrorFor('amount')}
                onChange={(event) => set('amount', event.target.value)}
              />

              <Field
                label="Description"
                name="description"
                value={values.description}
                error={recordErrorFor('description')}
                onChange={(event) => set('description', event.target.value)}
              />

              <div className="sm:col-span-2">
                <Button type="submit" disabled={recording}>
                  {recording ? 'Recording…' : 'Record deposit'}
                </Button>
              </div>
            </Card>
          </form>
        </section>
      ) : null}

      <section aria-labelledby="deposit-register-heading">
        <h2 id="deposit-register-heading" className="text-text text-sm font-semibold">
          Deposit register
        </h2>

        {deposits.length === 0 ? (
          <Card className="mt-3 p-4">
            <p className="text-text-muted text-sm">
              No cash has been taken to the bank yet.
            </p>
          </Card>
        ) : (
          <div className="divide-border border-border mt-3 min-w-0 divide-y rounded-md border">
            {deposits.map((deposit) => (
              <article key={deposit.id} className="min-w-0 p-4">
                <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
                  <p className="text-text text-sm font-medium tabular-nums">
                    <Money amount={deposit.amount} />{' '}
                    <span className="text-text-muted font-normal">
                      · {deposit.depositNumber}
                    </span>
                  </p>
                  <p
                    className={cn(
                      'text-xs font-medium',
                      deposit.status === 'cleared'
                        ? 'text-success'
                        : deposit.status === 'under_investigation'
                          ? 'text-danger'
                          : 'text-warning',
                    )}
                  >
                    {DEPOSIT_STATUS_LABELS[deposit.status]}
                  </p>
                </div>

                <p className="text-text-muted mt-1 text-xs">
                  {deposit.depositDate} · recorded by {deposit.recordedByLabel}
                  {deposit.verifiedByLabel === null
                    ? ''
                    : ` · verified by ${deposit.verifiedByLabel}`}
                  {deposit.bankReference === null
                    ? ''
                    : ` · bank reference ${deposit.bankReference}`}
                </p>

                {deposit.investigationReason === null ? null : (
                  <p className="text-danger mt-1 text-xs">
                    Under investigation: {deposit.investigationReason}
                  </p>
                )}

                {canVerify && deposit.status === 'submitted' ? (
                  <ClearanceForm depositId={deposit.id} />
                ) : null}

                {canVerify && deposit.status === 'submitted' ? (
                  <InvestigationForm depositId={deposit.id} />
                ) : null}

                {canVerify && deposit.status === 'under_investigation' ? (
                  <ReturnForm depositId={deposit.id} />
                ) : null}

                {canReverse && deposit.status === 'cleared' ? (
                  <ReversalForm depositId={deposit.id} />
                ) : null}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

/**
 * The bank's own record that the money arrived, which is what posts it.
 *
 * Decision B, item 2. Its own `useActionState` rather than the register's,
 * because the register lists every deposit awaiting a decision and a shared
 * result marked the wrong row: a refusal on the third deposit appeared
 * against all of them, and the field errors it carried were discarded
 * entirely.
 */
function ClearanceForm({ depositId }: { readonly depositId: string }) {
  const [result, submit, pending] = useActionState<
    FinanceActionResult | undefined,
    FormData
  >(verifyBankDepositAction, undefined);

  const { values, set, formRef } = useFormValues(
    { bankReference: '', bankValueDate: '' },
    result,
  );
  const errors = result?.fieldErrors ?? {};

  return (
    <form ref={formRef} action={submit} className="mt-3 min-w-0">
      {result?.message === undefined ? null : (
        <Alert tone={result.ok ? 'success' : 'danger'} className="mb-2">
          {result.message}
        </Alert>
      )}
      <input type="hidden" name="depositId" value={depositId} />
      <div className="flex flex-wrap items-end gap-2">
        <Field
          label="Bank reference"
          name="bankReference"
          required
          hint="From the bank's own statement or credit advice."
          value={values.bankReference}
          error={errors.bankReference?.[0]}
          onChange={(event) => set('bankReference', event.target.value)}
        />
        <Field
          label="Value date"
          name="bankValueDate"
          type="date"
          required
          hint="The date the bank credited it, which may be earlier than today."
          value={values.bankValueDate}
          error={errors.bankValueDate?.[0]}
          onChange={(event) => set('bankValueDate', event.target.value)}
        />
        <Button type="submit" disabled={pending}>
          {pending ? 'Verifying…' : 'Verify clearance'}
        </Button>
      </div>
    </form>
  );
}

/**
 * One of the three acts that need a reason and nothing else.
 *
 * Decision B, items 3-5. They differed only in which action they called and
 * what the field was called, and each had the same three defects: the field
 * was not marked `required` although the schema requires it, so an empty
 * submission made a round trip for a refusal the form could have explained
 * itself; the `fieldErrors` the action returned were discarded; and what was
 * typed was lost on refusal, so a two-sentence reason had to be written
 * twice.
 */
function DepositReasonForm({
  depositId,
  action,
  label,
  fieldLabel,
  fieldName,
  hint,
  working,
}: {
  readonly depositId: string;
  readonly action: typeof openDepositInvestigationAction;
  readonly label: string;
  readonly fieldLabel: string;
  readonly fieldName: 'reason' | 'evidenceNote';
  readonly hint: string;
  readonly working: string;
}) {
  const [result, submit, pending] = useActionState<
    FinanceActionResult | undefined,
    FormData
  >(action, undefined);

  const { values, set, formRef } = useFormValues({ [fieldName]: '' }, result);
  const errors = result?.fieldErrors ?? {};

  return (
    <form ref={formRef} action={submit} className="mt-2 min-w-0">
      {result?.message === undefined ? null : (
        <Alert tone={result.ok ? 'success' : 'danger'} className="mb-2">
          {result.message}
        </Alert>
      )}
      <input type="hidden" name="depositId" value={depositId} />
      <div className="flex flex-wrap items-end gap-2">
        <Field
          label={fieldLabel}
          name={fieldName}
          required
          hint={hint}
          value={values[fieldName] ?? ''}
          error={errors[fieldName]?.[0]}
          onChange={(event) => set(fieldName, event.target.value)}
        />
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? working : label}
        </Button>
      </div>
    </form>
  );
}

/** The bank has no record of it. Posts nothing; the money stays in transit. */
function InvestigationForm({ depositId }: { readonly depositId: string }) {
  return (
    <DepositReasonForm
      depositId={depositId}
      action={openDepositInvestigationAction}
      fieldLabel="Open an investigation"
      fieldName="reason"
      hint="Why the bank has not credited it."
      label="Investigate"
      working="Opening…"
    />
  );
}

/** The cash physically came back, and a second person saw it. */
function ReturnForm({ depositId }: { readonly depositId: string }) {
  return (
    <DepositReasonForm
      depositId={depositId}
      action={confirmCashReturnAction}
      fieldLabel="Confirm the cash came back"
      fieldName="evidenceNote"
      hint="Who handed it back, when, and what was counted."
      label="Confirm return"
      working="Confirming…"
    />
  );
}

/** The Owner's act, and never the officer who verified it. */
function ReversalForm({ depositId }: { readonly depositId: string }) {
  return (
    <DepositReasonForm
      depositId={depositId}
      action={reverseBankClearanceAction}
      fieldLabel="Reverse the clearance"
      fieldName="reason"
      hint="Why the clearance was wrong. It posts the contra."
      label="Reverse clearance"
      working="Reversing…"
    />
  );
}

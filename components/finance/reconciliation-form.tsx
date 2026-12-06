'use client';

import { useActionState, useMemo } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field, SelectField } from '@/components/ui/field';
import { useFormValues } from '@/components/ui/form-values';
import { Money } from '@/components/ui/money';
import {
  submitReconciliationAction,
  type FinanceActionResult,
} from '@/lib/finance/actions';
import { toUgx } from '@/lib/domain/money';
import type { BusinessDate } from '@/lib/domain/datetime';
import type { LedgerAccountSummary } from '@/lib/domain/finance';

export interface ReconciliationFormProps {
  readonly cashAccounts: readonly LedgerAccountSummary[];
  readonly today: BusinessDate;
  readonly requiresReview: boolean;
}

/** Everything the form collects, as the controls hold it. */
interface ReconciliationFormValues {
  accountId: string;
  businessDate: string;
  countedBalance: string;
  explanation: string;
}

/**
 * Counting an account against what the ledger says.
 *
 * ## The expected figure is shown, and that is a deliberate risk
 *
 * There is an argument for hiding it: a cashier who can see the answer may
 * type the answer. The argument against is stronger here. This is a two-
 * person business, the count is physically in the drawer in front of them,
 * and the figure is on the dashboard they just came from — hiding it would
 * deter nobody while making an honest count harder to enter.
 *
 * What makes the control real is not secrecy. It is that a difference cannot
 * be resolved by the person who found it unless the business has said a
 * second review is not required, that resolving it writes an explicit journal
 * naming the amount, and that the whole thing is on the audit trail.
 */
export function ReconciliationForm({
  cashAccounts,
  today,
  requiresReview,
}: ReconciliationFormProps) {
  const [result, submit, pending] = useActionState<
    FinanceActionResult | undefined,
    FormData
  >(submitReconciliationAction, undefined);

  // Decision B §5b, item 8. The account and the count were already React
  // state, because the variance panel is derived from them live. The date and
  // the explanation were not, and React 19 empties an uncontrolled Server
  // Action form when the action settles — so the explanation of a difference,
  // which is the one answer on this form that takes thought to write, was the
  // one a refusal discarded.
  const { values, set, formRef } = useFormValues<ReconciliationFormValues>(
    {
      accountId: cashAccounts[0]?.accountId ?? '',
      businessDate: today,
      countedBalance: '',
      explanation: '',
    },
    result,
  );

  const account = useMemo(
    () => cashAccounts.find((a) => a.accountId === values.accountId),
    [cashAccounts, values.accountId],
  );

  const counted = Number(values.countedBalance.replace(/[,\s]/g, ''));
  const validCount =
    Number.isSafeInteger(counted) && counted >= 0 && values.countedBalance !== '';
  const variance = validCount && account !== undefined ? counted - account.balance : null;

  if (result?.ok === true) {
    return (
      <Alert tone="success">
        <span className="font-medium">{result.message}</span> It appears in the register
        below.
      </Alert>
    );
  }

  return (
    <form ref={formRef} action={submit} className="min-w-0 space-y-4">
      {result?.ok === false ? <Alert tone="danger">{result.message}</Alert> : null}

      <Card>
        <div className="grid min-w-0 gap-4 sm:grid-cols-2">
          <div className="min-w-0">
            <SelectField
              label="Account"
              name="accountId"
              required
              value={values.accountId}
              error={result?.fieldErrors?.accountId?.[0]}
              onChange={(event) => set('accountId', event.target.value)}
              options={cashAccounts.map((cash) => ({
                value: cash.accountId,
                label: cash.name,
              }))}
            />
            {account !== undefined ? (
              <p className="text-text-muted mt-1 text-xs">
                The ledger says <Money amount={account.balance} />
              </p>
            ) : null}
          </div>

          <Field
            label="Date"
            name="businessDate"
            type="date"
            required
            value={values.businessDate}
            onChange={(event) => set('businessDate', event.target.value)}
            max={today}
            error={result?.fieldErrors?.businessDate?.[0]}
          />

          <Field
            label="Counted"
            name="countedBalance"
            inputMode="numeric"
            autoComplete="off"
            required
            value={values.countedBalance}
            onChange={(event) => set('countedBalance', event.target.value)}
            error={result?.fieldErrors?.countedBalance?.[0]}
            hint="What is actually there. Zero is a valid answer."
          />

          <Field
            label="Explanation (optional)"
            name="explanation"
            autoComplete="off"
            value={values.explanation}
            onChange={(event) => set('explanation', event.target.value)}
            error={result?.fieldErrors?.explanation?.[0]}
            hint="Needed if the count differs."
          />
        </div>

        {variance !== null ? (
          <div className="border-border bg-surface-sunken mt-4 min-w-0 rounded-lg border p-3">
            {variance === 0 ? (
              <p className="text-success text-sm font-medium">
                Agrees with the ledger. Nothing will be posted.
              </p>
            ) : (
              <>
                <p className="text-text text-sm">
                  <span className="font-medium">
                    {variance > 0 ? 'Over' : 'Short'} by{' '}
                    <Money amount={toUgx(Math.abs(variance))} />
                  </span>
                </p>
                <p className="text-text-muted mt-1 text-xs">
                  {requiresReview
                    ? 'The difference will be recorded and stay visible until somebody with the approving capability writes it off. The ledger is not changed in the meantime.'
                    : 'The difference will be written off to Cash Over and Short by an explicit journal.'}
                </p>
              </>
            )}
          </div>
        ) : null}

        <div className="mt-4">
          <Button type="submit" loading={pending}>
            Record count
          </Button>
        </div>
      </Card>
    </form>
  );
}

'use client';

import { useActionState, useMemo } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field, SelectField } from '@/components/ui/field';
import { useFormValues } from '@/components/ui/form-values';
import { Money } from '@/components/ui/money';
import { recordExpenseAction, type FinanceActionResult } from '@/lib/finance/actions';
import type { UgxAmount } from '@/lib/domain/money';
import type { BusinessDate } from '@/lib/domain/datetime';
import type { LedgerAccountSummary } from '@/lib/domain/finance';

export interface ExpenseFormProps {
  /** Expense accounts from the chart. The category list *is* the chart. */
  readonly categories: readonly LedgerAccountSummary[];
  readonly cashAccounts: readonly LedgerAccountSummary[];
  readonly today: BusinessDate;
  readonly approvalThreshold: UgxAmount | null;
  readonly allowNegativeCash: boolean;
}

/** Everything the form collects, as the controls hold it. */
interface ExpenseFormValues {
  expenseAccountId: string;
  paymentAccountId: string;
  amount: string;
  expenseDate: string;
  payee: string;
  externalReference: string;
  description: string;
}

/**
 * Recording what the business spent.
 *
 * The category list is the expense side of the chart of accounts, so adding a
 * category and adding an account are the same act — see the head of
 * `20261011000100_finance_foundations.sql`. The practical effect here is that
 * a new category appears in this picker, in the trial balance and in the
 * general ledger at the same moment, with nothing to wire up.
 */
export function ExpenseForm({
  categories,
  cashAccounts,
  today,
  approvalThreshold,
  allowNegativeCash,
}: ExpenseFormProps) {
  const [result, submit, pending] = useActionState<
    FinanceActionResult | undefined,
    FormData
  >(recordExpenseAction, undefined);

  // Decision B §5b, item 6. Two of this form's answers were already held in
  // React state, because the overdraft and approval warnings below are derived
  // from them live. The other five were not, and React 19 empties an
  // uncontrolled Server Action form when the action settles — so a refusal
  // kept the amount and the account and discarded the category, the date, the
  // payee, the reference and the description.
  const { values, set, formRef } = useFormValues<ExpenseFormValues>(
    {
      expenseAccountId: categories[0]?.accountId ?? '',
      paymentAccountId: cashAccounts[0]?.accountId ?? '',
      amount: '',
      expenseDate: today,
      payee: '',
      externalReference: '',
      description: '',
    },
    result,
  );

  const payment = useMemo(
    () => cashAccounts.find((a) => a.accountId === values.paymentAccountId),
    [cashAccounts, values.paymentAccountId],
  );

  const amount = Number(values.amount.replace(/[,\s]/g, ''));
  const validAmount = Number.isSafeInteger(amount) && amount > 0;
  const wouldOverdraw =
    !allowNegativeCash &&
    payment !== undefined &&
    validAmount &&
    amount > payment.balance;
  const needsApproval =
    approvalThreshold !== null && validAmount && amount > approvalThreshold;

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
          <SelectField
            label="Category"
            name="expenseAccountId"
            required
            value={values.expenseAccountId}
            error={result?.fieldErrors?.expenseAccountId?.[0]}
            onChange={(event) => set('expenseAccountId', event.target.value)}
            options={categories.map((category) => ({
              value: category.accountId,
              label: category.name,
            }))}
          />

          <div className="min-w-0">
            <SelectField
              label="Paid from"
              name="paymentAccountId"
              required
              value={values.paymentAccountId}
              error={result?.fieldErrors?.paymentAccountId?.[0]}
              onChange={(event) => set('paymentAccountId', event.target.value)}
              options={cashAccounts.map((account) => ({
                value: account.accountId,
                label: account.name,
              }))}
            />
            {payment !== undefined ? (
              <p className="text-text-muted mt-1 text-xs">
                Holds <Money amount={payment.balance} />
              </p>
            ) : null}
          </div>

          <Field
            label="Amount"
            name="amount"
            inputMode="numeric"
            autoComplete="off"
            required
            value={values.amount}
            onChange={(event) => set('amount', event.target.value)}
            error={result?.fieldErrors?.amount?.[0]}
            hint="Whole shillings."
          />

          <Field
            label="Date"
            name="expenseDate"
            type="date"
            required
            value={values.expenseDate}
            onChange={(event) => set('expenseDate', event.target.value)}
            max={today}
            error={result?.fieldErrors?.expenseDate?.[0]}
          />

          <Field
            label="Paid to (optional)"
            name="payee"
            autoComplete="off"
            value={values.payee}
            onChange={(event) => set('payee', event.target.value)}
            error={result?.fieldErrors?.payee?.[0]}
            hint="The supplier or person who received the money."
          />

          <Field
            label="Reference (optional)"
            name="externalReference"
            autoComplete="off"
            value={values.externalReference}
            onChange={(event) => set('externalReference', event.target.value)}
            error={result?.fieldErrors?.externalReference?.[0]}
          />

          <div className="sm:col-span-2">
            <Field
              label="Description"
              name="description"
              required
              value={values.description}
              onChange={(event) => set('description', event.target.value)}
              error={result?.fieldErrors?.description?.[0]}
              hint="What it was for."
            />
          </div>
        </div>

        {wouldOverdraw ? (
          <Alert tone="warning" className="mt-4">
            {payment?.name} holds less than this. The posting will be refused unless money
            arrives first.
          </Alert>
        ) : null}

        {needsApproval ? (
          <Alert tone="info" className="mt-4">
            Above <Money amount={approvalThreshold} />, so this will wait for approval.
            Nothing is posted until somebody agrees.
          </Alert>
        ) : null}

        <div className="mt-4">
          <Button type="submit" loading={pending}>
            Record expense
          </Button>
        </div>
      </Card>
    </form>
  );
}

'use client';

import { useActionState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field, SelectField } from '@/components/ui/field';
import { useFormValues } from '@/components/ui/form-values';
import { recordIncomeAction, type FinanceActionResult } from '@/lib/finance/actions';
import type { BusinessDate } from '@/lib/domain/datetime';
import type { LedgerAccountSummary } from '@/lib/domain/finance';

export interface IncomeFormProps {
  /**
   * Fee and other-income accounts.
   *
   * Interest Income and Penalty Income are deliberately absent: those are
   * written by the lending functions from a payment's own allocation
   * components, and the database refuses them here. Offering them in the
   * picker would be offering a refusal.
   */
  readonly categories: readonly LedgerAccountSummary[];
  readonly cashAccounts: readonly LedgerAccountSummary[];
  readonly today: BusinessDate;
}

/** Everything the form collects, as the controls hold it. */
interface IncomeFormValues {
  incomeAccountId: string;
  receivingAccountId: string;
  amount: string;
  incomeDate: string;
  payer: string;
  externalReference: string;
  description: string;
}

/** Recording a fee or other non-loan income. */
export function IncomeForm({ categories, cashAccounts, today }: IncomeFormProps) {
  const [result, submit, pending] = useActionState<
    FinanceActionResult | undefined,
    FormData
  >(recordIncomeAction, undefined);

  // Decision B §5b, item 7. This form already marked its fields; what it did
  // not do was keep them. Every control held its answer with `defaultValue`
  // or not at all, and React 19 empties an uncontrolled Server Action form
  // when the action settles — so an operator who mistyped the amount was
  // shown which field was wrong on a form that had just discarded the other
  // six answers.
  const { values, set, formRef } = useFormValues<IncomeFormValues>(
    {
      incomeAccountId: categories[0]?.accountId ?? '',
      receivingAccountId: cashAccounts[0]?.accountId ?? '',
      amount: '',
      incomeDate: today,
      payer: '',
      externalReference: '',
      description: '',
    },
    result,
  );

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
            name="incomeAccountId"
            required
            value={values.incomeAccountId}
            error={result?.fieldErrors?.incomeAccountId?.[0]}
            onChange={(event) => set('incomeAccountId', event.target.value)}
            options={categories.map((category) => ({
              value: category.accountId,
              label: category.name,
            }))}
          />

          <SelectField
            label="Received into"
            name="receivingAccountId"
            required
            value={values.receivingAccountId}
            error={result?.fieldErrors?.receivingAccountId?.[0]}
            onChange={(event) => set('receivingAccountId', event.target.value)}
            options={cashAccounts.map((account) => ({
              value: account.accountId,
              label: account.name,
            }))}
          />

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
            name="incomeDate"
            type="date"
            required
            value={values.incomeDate}
            onChange={(event) => set('incomeDate', event.target.value)}
            max={today}
            error={result?.fieldErrors?.incomeDate?.[0]}
          />

          <Field
            label="Received from (optional)"
            name="payer"
            autoComplete="off"
            value={values.payer}
            onChange={(event) => set('payer', event.target.value)}
            error={result?.fieldErrors?.payer?.[0]}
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
              hint="What the money was for."
            />
          </div>
        </div>

        <p className="text-text-muted mt-3 text-xs">
          Income is recorded, never approved — the money has already arrived, and holding
          it in a pending state would leave cash the books do not know about.
        </p>

        <div className="mt-4">
          <Button type="submit" loading={pending}>
            Record income
          </Button>
        </div>
      </Card>
    </form>
  );
}

'use client';

/**
 * Withdrawing a loan record that nothing replaces.
 *
 * ## Why this is separate from correcting an agreement
 *
 * They are different decisions. A correction says "these figures were wrong,
 * here are the right ones"; this says "this record should never have been
 * written, and nothing takes its place". The ledger entry is the same either
 * way — the receivable comes off — which is why the act exists at all rather
 * than being something only a correction can reach.
 *
 * ## Why it does not look like a delete, and must not
 *
 * Nothing is removed. The loan keeps its number, its schedule, its payments
 * and its journal entries; its status becomes withdrawn, the reason is written
 * onto it, and a journal entry releases what it was owed. Every report that
 * counts live lending leaves it out from that moment; every report that reads
 * one loan still shows it in full.
 *
 * So the confirmation says what happens in money and what stays, and the
 * reason has a length floor: it is the only account of why a borrower's debt
 * left the books.
 */

import { useActionState, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Money } from '@/components/ui/money';
import { useFocusWhen } from '@/components/ui/focus-on-appear';
import { toUgx } from '@/lib/domain/money';
import {
  withdrawLoanRecordAction,
  type CorrectionActionResult,
} from '@/lib/corrections/actions';

export function WithdrawRecordPanel({
  loanId,
  loanNumber,
  outstanding,
  collected,
  correctHref,
}: {
  readonly loanId: string;
  readonly loanNumber: string;
  readonly outstanding: number;
  readonly collected: number;
  /** Where the Owner goes instead if a corrected agreement should replace this. */
  readonly correctHref: string;
}) {
  const [state, submit, pending] = useActionState<
    CorrectionActionResult | undefined,
    FormData
  >(withdrawLoanRecordAction, undefined);

  const [confirming, setConfirming] = useState(false);
  const confirmRef = useFocusWhen<HTMLDivElement>(confirming);

  if (state?.ok === true) {
    return <Alert tone="success">{state.message}</Alert>;
  }

  return (
    <Card className="space-y-3">
      {state?.ok === false ? <Alert tone="danger">{state.message}</Alert> : null}

      <div className="min-w-0">
        <h3 className="text-text font-medium">Withdraw this record</h3>
        <p className="text-text-muted mt-1 text-sm">
          For an agreement that should never have been recorded, where no corrected
          version replaces it. The record is kept in full and marked withdrawn; what it
          was owed comes off the books.
        </p>
        <p className="text-text-muted mt-2 text-sm">
          If the figures are wrong but the loan is real,{' '}
          <a href={correctHref} className="text-brand-700 hover:underline">
            correct the agreement
          </a>{' '}
          instead. That writes the right figures and withdraws this record in one act, so
          the borrower is never left without a live agreement.
        </p>
      </div>

      {confirming ? (
        <form action={submit} className="min-w-0 space-y-3">
          <input type="hidden" name="loanId" value={loanId} />

          <div ref={confirmRef} tabIndex={-1}>
            <Alert tone="warning" title="This takes a debt off the books">
              <ul className="list-inside list-disc space-y-1">
                <li>
                  {loanNumber} stops being owed. The <Money amount={toUgx(outstanding)} />{' '}
                  outstanding on it comes off the ledger with a journal entry.
                </li>
                <li>
                  The <Money amount={toUgx(collected)} /> already collected stays exactly
                  where it is. No payment is reversed and no money is returned.
                </li>
                <li>
                  The record, its schedule and its receipts stay readable. It leaves
                  outstanding balances, the collection sheet and the portfolio totals from
                  now on.
                </li>
                <li>Nothing replaces it. The borrower will have no live agreement.</li>
              </ul>
            </Alert>
          </div>

          <Field
            label="Why this record is being withdrawn"
            name="reason"
            type="text"
            required
            autoComplete="off"
            error={state?.fieldErrors?.reason?.[0]}
            hint="The only account of why this debt left the books. Be specific enough for somebody reading it in a year."
          />

          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="danger" disabled={pending}>
              {pending ? 'Withdrawing…' : `Withdraw ${loanNumber}`}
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
      ) : (
        <Button
          variant="secondary"
          onClick={() => {
            setConfirming(true);
          }}
        >
          Withdraw…
        </Button>
      )}
    </Card>
  );
}

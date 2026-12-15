'use client';

import { useActionState, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Money } from '@/components/ui/money';
import { DateValue } from '@/components/ui/data-value';
import { toUgx } from '@/lib/domain/money';
import type { FeeCarryOverSummary } from '@/lib/data/savings';
import {
  openSavingsOpeningBalanceAction,
  recordCarriedOverFeeAction,
  type DirectRegistrationResult,
} from '@/lib/membership/direct-actions';

/**
 * What a member brought with them from the register that came before.
 *
 * Two things, which look alike and are not alike at all:
 *
 *   * A **registration fee** paid before this system existed. It posts no
 *     journal. The money was income in a closed period and the cash it
 *     produced is already inside the opening position, so posting it now
 *     would recognise the same revenue twice. The record is evidence, and the
 *     activation guard accepts evidence in place of a receipt.
 *   * A **savings balance** the member already held. It *must* post, because
 *     the money is still owed to them — but with no cash leg, because no
 *     shilling crossed the counter today.
 *
 * Both are the Owner's alone (`membership:carry_over`), and both are
 * irreversible by design: a contra entry on either would pay somebody out of
 * a till that never received the money. A figure typed wrongly is corrected
 * by withdrawing the membership, and both records stay in the trail.
 */
export function MembershipCarryOverPanel({
  membershipId,
  membershipStatus,
  carryOver,
  feeIsPosted,
  savingsAccountId,
  savingsAccountNumber,
  canCarryOver,
  feeKey,
  balanceKey,
}: {
  readonly membershipId: string;
  readonly membershipStatus: string;
  readonly carryOver: FeeCarryOverSummary | null;
  readonly feeIsPosted: boolean;
  readonly savingsAccountId: string | null;
  readonly savingsAccountNumber: string | null;
  readonly canCarryOver: boolean;
  /** Minted on the server when the page rendered. See ADR-030. */
  readonly feeKey: string;
  readonly balanceKey: string;
}) {
  const ended = membershipStatus === 'withdrawn' || membershipStatus === 'terminated';

  // Nothing to say: no record, and nobody here who could make one.
  if (carryOver === null && (!canCarryOver || ended)) return null;

  return (
    <div className="min-w-0 space-y-3">
      {carryOver === null ? null : (
        <Card className="space-y-2">
          <h3 className="text-text text-sm font-semibold">
            Registration fee carried over
          </h3>
          <dl className="grid min-w-0 gap-3 sm:grid-cols-2">
            <Line label="Amount">
              <Money amount={toUgx(Number(carryOver.amount))} />
            </Line>
            <Line label="Paid on">
              <DateValue value={carryOver.paidOn} />
            </Line>
            <Line label="Record">{carryOver.carryoverNumber}</Line>
            <Line label="Recorded by">{carryOver.recordedByLabel}</Line>
            <div className="min-w-0 sm:col-span-2">
              <Line label="Where it came from">{carryOver.evidenceReference}</Line>
            </div>
          </dl>
          <p className="text-text-muted text-[13px]">
            Nothing was posted to the ledger for this. The fee was income in a period that
            closed before this system began, and the cash it produced is already inside
            the opening position — posting it again would count the same revenue twice.
          </p>
        </Card>
      )}

      {canCarryOver && !ended && carryOver === null && !feeIsPosted ? (
        <CarryOverFeeForm membershipId={membershipId} idempotencyKey={feeKey} />
      ) : null}

      {canCarryOver && !ended && savingsAccountId !== null ? (
        <OpeningBalanceForm
          membershipId={membershipId}
          accountNumber={savingsAccountNumber}
          idempotencyKey={balanceKey}
        />
      ) : null}
    </div>
  );
}

function Line({
  label,
  children,
}: {
  readonly label: string;
  readonly children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-text-muted text-xs font-medium">{label}</dt>
      <dd className="text-text text-sm font-semibold wrap-anywhere">{children}</dd>
    </div>
  );
}

/** Settling a fee that was paid before, against a membership that exists. */
function CarryOverFeeForm({
  membershipId,
  idempotencyKey,
}: {
  readonly membershipId: string;
  readonly idempotencyKey: string;
}) {
  const [open, setOpen] = useState(false);
  const [result, submit, pending] = useActionState<
    DirectRegistrationResult | undefined,
    FormData
  >(
    async (previous, formData) => recordCarriedOverFeeAction(previous, formData),
    undefined,
  );

  const fieldError = (name: string) => result?.fieldErrors?.[name]?.[0];

  if (result?.ok === true) {
    return (
      <Card>
        <Alert tone="success">{result.message}</Alert>
      </Card>
    );
  }

  return (
    <Card className="space-y-3">
      <div>
        <h3 className="text-text text-sm font-semibold">
          The fee was paid in the previous register
        </h3>
        <p className="text-text-muted text-[13px]">
          For a member who paid before this system existed. Recording it lets the
          membership be activated without posting the same revenue a second time.
        </p>
      </div>

      {open ? (
        <form action={submit} className="space-y-3">
          <input type="hidden" name="membershipId" value={membershipId} />
          <input type="hidden" name="idempotencyKey" value={idempotencyKey} />

          {result?.ok === false ? <Alert tone="danger">{result.message}</Alert> : null}

          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <Field
              label="Amount the previous register shows"
              name="amount"
              inputMode="numeric"
              required
              error={fieldError('amount')}
              hint="Whole shillings, as written in the book."
            />
            <Field
              label="Date it was paid"
              name="paidOn"
              type="date"
              required
              error={fieldError('paidOn')}
            />
            <div className="min-w-0 sm:col-span-2">
              <Field
                label="Where this came from"
                name="evidenceReference"
                required
                error={fieldError('evidenceReference')}
                hint="The page, receipt book or register entry an auditor would be shown."
              />
            </div>
            <div className="min-w-0 sm:col-span-2">
              <Field label="Note" name="notes" error={fieldError('notes')} />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={pending}>
              {pending ? 'Recording…' : 'Record the carried-over fee'}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => {
                setOpen(false);
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setOpen(true);
          }}
        >
          Record a fee paid before
        </Button>
      )}
    </Card>
  );
}

/** Carrying a savings balance the member already held onto their account. */
function OpeningBalanceForm({
  membershipId,
  accountNumber,
  idempotencyKey,
}: {
  readonly membershipId: string;
  readonly accountNumber: string | null;
  readonly idempotencyKey: string;
}) {
  const [open, setOpen] = useState(false);
  const [result, submit, pending] = useActionState<
    DirectRegistrationResult | undefined,
    FormData
  >(
    async (previous, formData) => openSavingsOpeningBalanceAction(previous, formData),
    undefined,
  );

  const fieldError = (name: string) => result?.fieldErrors?.[name]?.[0];

  if (result?.ok === true) {
    return (
      <Card>
        <Alert tone="success">{result.message}</Alert>
      </Card>
    );
  }

  return (
    <Card className="space-y-3">
      <div>
        <h3 className="text-text text-sm font-semibold">
          A savings balance the member already held
        </h3>
        <p className="text-text-muted text-[13px]">
          Carried onto {accountNumber ?? 'their savings account'} as money owed to the
          member. No cash is taken, and the deposit is not treated as a month&rsquo;s
          contribution. One balance per account, and it cannot be reversed.
        </p>
      </div>

      {open ? (
        <form action={submit} className="space-y-3">
          <input type="hidden" name="membershipId" value={membershipId} />
          <input type="hidden" name="idempotencyKey" value={idempotencyKey} />

          {result?.ok === false ? <Alert tone="danger">{result.message}</Alert> : null}

          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <Field
              label="Balance already held"
              name="amount"
              inputMode="numeric"
              required
              error={fieldError('amount')}
              hint="Whole shillings, as the previous savings register says."
            />
            <Field
              label="Saving since"
              name="heldSince"
              type="date"
              required
              error={fieldError('heldSince')}
            />
            <div className="min-w-0 sm:col-span-2">
              <Field
                label="Where the balance came from"
                name="evidenceReference"
                required
                error={fieldError('evidenceReference')}
                hint="The savings book, page or statement an auditor would be shown."
              />
            </div>
            <div className="min-w-0 sm:col-span-2">
              <Field label="Note" name="notes" error={fieldError('notes')} />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={pending}>
              {pending ? 'Recording…' : 'Carry the balance over'}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => {
                setOpen(false);
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setOpen(true);
          }}
        >
          Carry over a savings balance
        </Button>
      )}
    </Card>
  );
}

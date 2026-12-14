'use client';

/**
 * Registering an agreement this system did not write — and correcting one it
 * did.
 *
 * ## One form for two acts, because the database has one function
 *
 * `take_on_existing_agreement` writes a corrected agreement and, when it is
 * given the record it replaces, withdraws that record as the last thing it
 * does inside the same transaction. Registering an agreement and correcting
 * one are therefore the same act with one argument different, and two forms
 * would be two places for the figures to be assembled differently.
 *
 * What the correction mode adds is the part a correction needs and a
 * registration does not: the record being replaced, shown beside the corrected
 * figures so the Owner approves a change rather than a form; the repayments
 * already taken, offered back rather than retyped; and a reason, which is
 * written onto both loans and outlives everybody who was in the room.
 *
 * ## The preview is a mirror, not a calculation
 *
 * The schedule shown before the act is computed by `planTakeOn`, which repeats
 * the function's arithmetic line for line and is held to it by a database
 * test. Nothing here is sent as a figure: the form posts the agreement — the
 * principal, the interest, the total, the daily collection — and the database
 * writes the schedule itself. If the two ever disagreed, the database's
 * schedule is the one the borrower is collected on, and the act would refuse
 * itself rather than write a plan that did not reconcile.
 *
 * ## Why it will not submit until the Owner has read the consequence
 *
 * The same two-step the payment reversal uses, for a stronger reason. A
 * reversal changes one receipt; this puts a receivable and a journal entry on
 * the books from figures somebody typed, and in correction mode it withdraws
 * a record the field is already collecting on. So the figures are entered,
 * then the consequence is spelled out in money, and only then is there a
 * button that does it.
 */

import { useActionState, useMemo, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Label } from '@/components/ui/label';
import { Money } from '@/components/ui/money';
import { DataTable, TableCell, TableHead, TableRow } from '@/components/ui/data-table';
import { SelectField } from '@/components/clients/select-field';
import { useFocusWhen } from '@/components/ui/focus-on-appear';
import {
  carriedPosition,
  planTakeOn,
  type CarriedCollection,
} from '@/lib/domain/take-on';
import { toUgx } from '@/lib/domain/money';
import { isBusinessDate, toBusinessDate } from '@/lib/domain/datetime';
import {
  correctLoanAgreementAction,
  registerExistingLoanAction,
  type CorrectionActionResult,
} from '@/lib/corrections/actions';
import type {
  CorrectionClientOption,
  CorrectionFundingAccount,
} from '@/lib/data/corrections';

/** The record a correction replaces, as it stands now. */
export interface SupersededRecord {
  readonly loanId: string;
  readonly loanNumber: string;
  readonly clientId: string;
  readonly clientLabel: string;
  readonly status: string;
  readonly principal: number;
  readonly interest: number;
  readonly total: number;
  readonly collected: number;
  readonly outstanding: number;
  readonly installmentCount: number;
  /**
   * How the record came onto the books, from its own journal entry. Decides
   * which funding treatments the correction may use.
   */
  readonly fundingSource: 'legacy_loan_opening' | 'loan_disbursement' | null;
}

export interface AgreementFormProps {
  readonly clients: readonly CorrectionClientOption[];
  readonly fundingAccounts: readonly CorrectionFundingAccount[];
  /** Today, in the business timezone, as the ceiling on every date entered. */
  readonly businessDate: string;
  /** Present in correction mode; absent when registering a new agreement. */
  readonly superseded?: SupersededRecord;
  /** Repayments already recorded, offered back so none is dropped. */
  readonly recordedCollections?: readonly {
    readonly date: string;
    readonly amount: number;
  }[];
}

/** Shillings as typed, or null when it is not yet a whole number of them. */
function parseShillings(value: string): number | null {
  const spaceless = value.replace(/\s/g, '');
  if (spaceless === '') return null;
  if (!/^\d{1,3}(,\d{3})+$/.test(spaceless) && !/^\d+$/.test(spaceless)) return null;
  const amount = Number(spaceless.replace(/,/g, ''));
  return Number.isSafeInteger(amount) ? amount : null;
}

interface CollectionRow {
  readonly key: string;
  readonly date: string;
  readonly amount: string;
}

let rowCounter = 0;
function newRow(date = '', amount = ''): CollectionRow {
  rowCounter += 1;
  return { key: `row-${String(rowCounter)}`, date, amount };
}

const FUNDING_LABELS: Readonly<Record<string, string>> = {
  opening_position: 'The money left before these books opened',
  cash_already_paid_out: 'The money came out of a company account on these books',
  superseded_record: 'Taken over from the record this replaces',
};

const FUNDING_EXPLANATIONS: Readonly<Record<string, string>> = {
  opening_position:
    'The principal is brought on against Owner Capital. No cash moves, because none moved on these books — the payout happened before the system did.',
  cash_already_paid_out:
    'The principal is paid out of the account chosen below, which must hold it. Choose this only if the cash genuinely left that account and has not been recorded leaving it already.',
  superseded_record:
    'The position comes over from the record being replaced, through the restatement clearing account. The cash is not paid out again.',
};

export function AgreementForm({
  clients,
  fundingAccounts,
  businessDate,
  superseded,
  recordedCollections,
}: AgreementFormProps) {
  const correcting = superseded !== undefined;

  const [state, submit, pending] = useActionState<
    CorrectionActionResult | undefined,
    FormData
  >(correcting ? correctLoanAgreementAction : registerExistingLoanAction, undefined);

  const [clientId, setClientId] = useState(superseded?.clientId ?? '');
  const [agreementDate, setAgreementDate] = useState('');
  const [principal, setPrincipal] = useState('');
  const [interest, setInterest] = useState('');
  const [total, setTotal] = useState('');
  const [daily, setDaily] = useState('');
  const [treatment, setTreatment] = useState(
    superseded?.fundingSource === 'loan_disbursement'
      ? 'superseded_record'
      : 'opening_position',
  );
  const [fundingAccountId, setFundingAccountId] = useState('');
  const [rows, setRows] = useState<readonly CollectionRow[]>(() =>
    (recordedCollections ?? []).map((row) => newRow(row.date, String(row.amount))),
  );
  const [confirming, setConfirming] = useState(false);
  const confirmRef = useFocusWhen<HTMLDivElement>(confirming);

  const figures = {
    principal: parseShillings(principal),
    interest: parseShillings(interest),
    total: parseShillings(total),
    daily: parseShillings(daily),
  };

  const collections: readonly CarriedCollection[] = useMemo(
    () =>
      rows
        .map((row) => ({ date: row.date, amount: parseShillings(row.amount) }))
        .filter(
          (row): row is { date: string; amount: number } =>
            row.amount !== null && isBusinessDate(row.date),
        )
        .map((row) => ({ date: toBusinessDate(row.date), amount: row.amount })),
    [rows],
  );

  const incompleteRows = rows.filter(
    (row) => parseShillings(row.amount) === null || !isBusinessDate(row.date),
  ).length;

  const plan = useMemo(
    () =>
      planTakeOn({
        agreementDate: isBusinessDate(agreementDate)
          ? toBusinessDate(agreementDate)
          : toBusinessDate(businessDate),
        principal: figures.principal ?? 0,
        agreedInterest: figures.interest ?? 0,
        totalRepayment: figures.total ?? 0,
        dailyRepayment: figures.daily ?? 0,
      }),
    [
      agreementDate,
      businessDate,
      figures.principal,
      figures.interest,
      figures.total,
      figures.daily,
    ],
  );

  const position = carriedPosition({ totalRepayment: figures.total ?? 0 }, collections);

  const addsUp =
    figures.principal !== null &&
    figures.interest !== null &&
    figures.total !== null &&
    figures.total === figures.principal + figures.interest;

  const ready =
    clientId !== '' &&
    isBusinessDate(agreementDate) &&
    addsUp &&
    plan.reconciles &&
    !position.overCollected &&
    incompleteRows === 0 &&
    (treatment !== 'cash_already_paid_out' || fundingAccountId !== '');

  if (state?.ok === true) {
    return (
      <Alert tone="success" title="Done">
        <p>{state.message}</p>
      </Alert>
    );
  }

  const repaymentsJson = JSON.stringify(
    collections.map((row) => ({ date: row.date, amount: row.amount })),
  );

  return (
    <form action={submit} className="min-w-0 space-y-4">
      {correcting ? (
        <input type="hidden" name="supersedesLoanId" value={superseded.loanId} />
      ) : null}
      <input type="hidden" name="clientId" value={clientId} />
      <input type="hidden" name="repayments" value={repaymentsJson} />
      <input type="hidden" name="fundingTreatment" value={treatment} />
      <input
        type="hidden"
        name="fundingAccountId"
        value={treatment === 'cash_already_paid_out' ? fundingAccountId : ''}
      />

      {state?.ok === false ? <Alert tone="danger">{state.message}</Alert> : null}

      {/* --- The agreement ------------------------------------------------ */}
      <Card className="space-y-4">
        <div>
          <h3 className="text-text font-medium">The agreement as it was made</h3>
          <p className="text-text-muted mt-1 text-sm">
            Exactly what is written on the paper, to the shilling. Nothing here is
            recalculated — the business agreed these figures with the borrower, and this
            is the record of them.
          </p>
        </div>

        <div className="grid min-w-0 gap-4 sm:grid-cols-2">
          <Field
            label="Source reference"
            name="sourceReference"
            type="text"
            required
            autoComplete="off"
            error={state?.fieldErrors?.sourceReference?.[0]}
            hint="Where this agreement is recorded on paper, so the same loan cannot be registered twice. For example a register page and row."
          />

          <Field
            label="Date of the agreement"
            name="agreementDate"
            type="date"
            required
            max={businessDate}
            value={agreementDate}
            onChange={(event) => {
              setAgreementDate(event.target.value);
            }}
            error={state?.fieldErrors?.agreementDate?.[0]}
            hint="The day the loan was actually made, not the day it is being entered."
          />

          {correcting ? (
            <div className="min-w-0 space-y-1.5">
              <p className="text-text-muted text-sm font-medium">Borrower</p>
              <p className="text-text text-sm">{superseded.clientLabel}</p>
              <p className="text-text-muted text-sm">
                The corrected agreement stays with the borrower whose record is being
                replaced. A correction cannot move a loan to somebody else.
              </p>
            </div>
          ) : (
            <SelectField
              label="Borrower"
              name="clientChoice"
              required
              options={[
                { value: '', label: 'Choose the borrower' },
                ...clients.map((client) => ({ value: client.id, label: client.label })),
              ]}
              defaultValue=""
              onValueChange={setClientId}
              error={state?.fieldErrors?.clientId?.[0]}
              hint="Named, never matched on a name. If the borrower has two records, merge them before registering the agreement."
            />
          )}

          <Field
            label="Principal"
            name="principal"
            type="text"
            inputMode="numeric"
            required
            autoComplete="off"
            value={principal}
            onChange={(event) => {
              setPrincipal(event.target.value);
            }}
            error={state?.fieldErrors?.principal?.[0]}
            hint="The amount the borrower received."
          />

          <Field
            label="Agreed interest"
            name="agreedInterest"
            type="text"
            inputMode="numeric"
            required
            autoComplete="off"
            value={interest}
            onChange={(event) => {
              setInterest(event.target.value);
            }}
            error={state?.fieldErrors?.agreedInterest?.[0]}
            hint="The interest on the agreement, as agreed. Enter 0 if there is none."
          />

          <Field
            label="Total repayable"
            name="totalRepayment"
            type="text"
            inputMode="numeric"
            required
            autoComplete="off"
            value={total}
            onChange={(event) => {
              setTotal(event.target.value);
            }}
            error={state?.fieldErrors?.totalRepayment?.[0]}
            hint="Principal plus interest. Checked here and again by the database."
          />

          <Field
            label="Daily collection"
            name="dailyRepayment"
            type="text"
            inputMode="numeric"
            required
            autoComplete="off"
            value={daily}
            onChange={(event) => {
              setDaily(event.target.value);
            }}
            error={state?.fieldErrors?.dailyRepayment?.[0]}
            hint="What the borrower pays each day. The schedule runs every calendar day, Sundays included, until the total is covered."
          />
        </div>

        {figures.principal !== null && figures.interest !== null && !addsUp ? (
          <Alert tone="warning">
            The figures do not add up. {String(figures.principal)} plus{' '}
            {String(figures.interest)} is {String(figures.principal + figures.interest)}.
          </Alert>
        ) : null}
      </Card>

      {/* --- The repayments already taken --------------------------------- */}
      <Card className="space-y-3">
        <div>
          <h3 className="text-text font-medium">Repayments already taken</h3>
          <p className="text-text-muted mt-1 text-sm">
            Every collection the business has taken on this agreement, in the order it was
            taken.{' '}
            {correcting
              ? 'These are the repayments on the record being replaced, offered back so that none is dropped. Every shilling of them must be carried onto the corrected agreement — that is what stops the borrower being asked for money they have already paid.'
              : 'Leave the list empty if nothing has been collected yet.'}
          </p>
        </div>

        <ul className="min-w-0 space-y-2">
          {rows.map((row, index) => (
            <li key={row.key} className="flex min-w-0 flex-wrap items-end gap-2">
              <div className="min-w-0 grow">
                <Field
                  label={`Collection ${String(index + 1)} — date`}
                  name={`collection-date-${String(index + 1)}`}
                  type="date"
                  max={businessDate}
                  value={row.date}
                  onChange={(event) => {
                    const next = event.target.value;
                    setRows((current) =>
                      current.map((item) =>
                        item.key === row.key ? { ...item, date: next } : item,
                      ),
                    );
                  }}
                />
              </div>
              <div className="min-w-0 grow">
                <Field
                  label="Amount"
                  name={`collection-amount-${String(index + 1)}`}
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={row.amount}
                  onChange={(event) => {
                    const next = event.target.value;
                    setRows((current) =>
                      current.map((item) =>
                        item.key === row.key ? { ...item, amount: next } : item,
                      ),
                    );
                  }}
                />
              </div>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setRows((current) => current.filter((item) => item.key !== row.key));
                }}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>

        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            setRows((current) => [...current, newRow()]);
          }}
        >
          Add a collection
        </Button>

        {incompleteRows > 0 ? (
          <Alert tone="warning">
            {incompleteRows === 1
              ? 'One collection is missing its date or its amount.'
              : `${String(incompleteRows)} collections are missing a date or an amount.`}{' '}
            A collection needs both.
          </Alert>
        ) : null}

        {position.overCollected ? (
          <Alert tone="danger">
            The collections total more than the whole agreement. Check the figures: the
            database refuses a position where more was collected than was ever owed.
          </Alert>
        ) : null}

        {state?.fieldErrors?.repayments?.[0] !== undefined ? (
          <Alert tone="danger">{state.fieldErrors.repayments[0]}</Alert>
        ) : null}
      </Card>

      {/* --- Funding ------------------------------------------------------ */}
      <Card className="space-y-3">
        <div>
          <h3 className="text-text font-medium">Whose cash paid out the principal</h3>
          <p className="text-text-muted mt-1 text-sm">
            This decides the journal entry, and it is the one answer on this form that
            cannot be guessed from the paper.
          </p>
        </div>

        {superseded?.fundingSource === 'loan_disbursement' ? (
          <Alert tone="info">
            <p>
              {superseded.loanNumber} was paid out in cash by this system, so that cash
              cannot be paid out again. The position comes over through the restatement
              clearing account, and no other treatment is offered.
            </p>
          </Alert>
        ) : (
          <SelectField
            label="Funding treatment"
            name="fundingTreatmentChoice"
            required
            options={(correcting
              ? (['superseded_record', 'opening_position'] as const)
              : (['opening_position', 'cash_already_paid_out'] as const)
            ).map((value) => ({ value, label: FUNDING_LABELS[value] ?? value }))}
            defaultValue={treatment}
            onValueChange={setTreatment}
            error={state?.fieldErrors?.fundingTreatment?.[0]}
          />
        )}

        <p className="text-text-muted text-sm">{FUNDING_EXPLANATIONS[treatment]}</p>

        {treatment === 'cash_already_paid_out' ? (
          <SelectField
            label="The account the money came out of"
            name="fundingAccountChoice"
            required
            options={[
              { value: '', label: 'Choose the account' },
              ...fundingAccounts.map((account) => ({
                value: account.accountId,
                label: `${account.code} — ${account.name}`,
              })),
            ]}
            defaultValue=""
            onValueChange={setFundingAccountId}
            error={state?.fieldErrors?.fundingAccountId?.[0]}
            hint="It must hold the principal now. The database refuses a payout the account cannot fund."
          />
        ) : null}

        <Field
          label="Rate authorisation (only if the rate needs one)"
          name="rateAuthorisation"
          type="text"
          autoComplete="off"
          error={state?.fieldErrors?.rateAuthorisation?.[0]}
          hint="Leave blank unless the interest on this agreement is above the product's standard rate. The database refuses anything above the product's ceiling whatever is written here."
        />
      </Card>

      {/* --- The reason, in correction mode ------------------------------- */}
      {correcting ? (
        <Card className="space-y-3">
          <div>
            <h3 className="text-text font-medium">
              Why {superseded.loanNumber} is being replaced
            </h3>
            <p className="text-text-muted mt-1 text-sm">
              Recorded against both records and in the audit trail. It is the whole value
              of the correction: somebody reading this file in a year needs to know what
              was wrong, not merely that something was.
            </p>
          </div>

          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="restatement-reason">
              Reason for the correction
              <span aria-hidden="true" className="text-danger ml-0.5">
                *
              </span>
              <span className="sr-only"> (required)</span>
            </Label>
            <textarea
              id="restatement-reason"
              name="restatementReason"
              rows={3}
              required
              minLength={10}
              maxLength={2000}
              className="border-border bg-surface text-text focus-visible:outline-accent w-full rounded-lg border p-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2"
            />
          </div>

          {state?.fieldErrors?.restatementReason?.[0] !== undefined ? (
            <p className="text-danger text-sm">
              {state.fieldErrors.restatementReason[0]}
            </p>
          ) : null}
        </Card>
      ) : null}

      {/* --- What this will write ----------------------------------------- */}
      <AgreementPreview
        correcting={correcting}
        superseded={superseded}
        plan={plan}
        collected={position.collected}
        outstanding={position.outstanding}
        collectionCount={position.collectionCount}
        total={figures.total}
        principal={figures.principal}
        interest={figures.interest}
      />

      {/* --- The act ------------------------------------------------------ */}
      {confirming ? (
        <div ref={confirmRef} tabIndex={-1} className="min-w-0 space-y-3">
          <Alert
            tone="warning"
            title={
              correcting
                ? 'This withdraws a record and writes another, together'
                : 'This puts a debt on the books'
            }
          >
            <ul className="list-inside list-disc space-y-1">
              {correcting ? (
                <li>
                  {superseded.loanNumber} is withdrawn. It stays readable with its
                  schedule and its payments, it owes nothing, and its receivable comes off
                  the ledger. Nothing is deleted.
                </li>
              ) : null}
              <li>
                A loan of <Money amount={toUgx(figures.total ?? 0)} /> is written, with{' '}
                {String(plan.collectionCount)} collections and a journal entry bringing
                the receivable on.
              </li>
              <li>
                <Money amount={position.collected} /> of repayments{' '}
                {correcting ? 'is carried onto it' : 'is recorded against it'}, leaving{' '}
                <Money amount={position.outstanding} /> outstanding.
              </li>
              <li>
                None of it can be undone by editing. A further mistake is corrected by a
                further correction, and both stay on the record.
              </li>
            </ul>
          </Alert>

          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="danger" disabled={pending || !ready}>
              {pending
                ? 'Recording…'
                : correcting
                  ? `Withdraw ${superseded.loanNumber} and write the corrected agreement`
                  : 'Register this agreement'}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={pending}
              onClick={() => {
                setConfirming(false);
              }}
            >
              Back to the figures
            </Button>
          </div>
        </div>
      ) : (
        <div className="min-w-0 space-y-2">
          <Button
            type="button"
            disabled={!ready}
            onClick={() => {
              setConfirming(true);
            }}
          >
            Review and confirm…
          </Button>
          {ready ? null : (
            <p className="text-text-muted text-sm">
              Complete the agreement, the borrower and the collections first. The figures
              must add up and the schedule must reconcile before this can be confirmed.
            </p>
          )}
        </div>
      )}
    </form>
  );
}

function AgreementPreview({
  correcting,
  superseded,
  plan,
  collected,
  outstanding,
  collectionCount,
  total,
  principal,
  interest,
}: {
  readonly correcting: boolean;
  readonly superseded?: SupersededRecord;
  readonly plan: ReturnType<typeof planTakeOn>;
  readonly collected: number;
  readonly outstanding: number;
  readonly collectionCount: number;
  readonly total: number | null;
  readonly principal: number | null;
  readonly interest: number | null;
}) {
  if (!plan.reconciles) {
    return (
      <Card>
        <h3 className="text-text font-medium">What this will write</h3>
        <p className="text-text-muted mt-1 text-sm">
          The schedule appears here once the agreement is complete and its figures add up.
        </p>
      </Card>
    );
  }

  return (
    <Card className="space-y-4">
      <div>
        <h3 className="text-text font-medium">What this will write</h3>
        <p className="text-text-muted mt-1 text-sm">
          The collection plan the database will produce from these figures. It is shown
          before the act, not calculated by it: the database writes the schedule and
          refuses the whole thing if it does not reconcile with the agreement.
        </p>
      </div>

      {correcting && superseded !== undefined ? (
        <DataTable
          caption="The record being replaced against the corrected agreement"
          density="comfortable"
        >
          <thead>
            <TableRow>
              <TableHead width="name">Figure</TableHead>
              <TableHead width="money" align="numeric">
                {superseded.loanNumber} now
              </TableHead>
              <TableHead width="money" align="numeric">
                Corrected
              </TableHead>
            </TableRow>
          </thead>
          <tbody>
            <ComparisonRow
              label="Principal"
              before={superseded.principal}
              after={principal}
            />
            <ComparisonRow
              label="Interest"
              before={superseded.interest}
              after={interest}
            />
            <ComparisonRow
              label="Total repayable"
              before={superseded.total}
              after={total}
            />
            <ComparisonRow
              label="Repaid"
              before={superseded.collected}
              after={collected}
            />
            <ComparisonRow
              label="Outstanding"
              before={superseded.outstanding}
              after={outstanding}
            />
            <TableRow>
              <TableCell header width="name" className="font-normal">
                Collections
              </TableCell>
              <TableCell width="money" align="numeric">
                {String(superseded.installmentCount)}
              </TableCell>
              <TableCell width="money" align="numeric">
                {String(plan.collectionCount)}
              </TableCell>
            </TableRow>
          </tbody>
        </DataTable>
      ) : null}

      <dl className="grid min-w-0 gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <Figure label="Collections">{String(plan.collectionCount)}</Figure>
        <Figure label="First collection due">{plan.firstDueDate ?? '—'}</Figure>
        <Figure label="Last collection due">{plan.finalDueDate ?? '—'}</Figure>
        <Figure label="Final collection">
          <Money amount={plan.finalCollection} />
        </Figure>
        <Figure label="Scheduled principal">
          <Money amount={plan.scheduledPrincipal} />
        </Figure>
        <Figure label="Scheduled interest">
          <Money amount={plan.scheduledInterest} />
        </Figure>
        <Figure label="Already repaid">
          <Money amount={toUgx(collected)} />
          <span className="text-text-muted">
            {' '}
            ({String(collectionCount)}{' '}
            {collectionCount === 1 ? 'collection' : 'collections'})
          </span>
        </Figure>
        <Figure label="Outstanding after this">
          <strong>
            <Money amount={toUgx(outstanding)} />
          </strong>
        </Figure>
      </dl>

      <p className="text-text-muted text-xs">
        The schedule runs every calendar day from the day after the agreement. This
        business keeps no working-day calendar, so Sundays and public holidays carry a
        collection like any other day.
      </p>
    </Card>
  );
}

function ComparisonRow({
  label,
  before,
  after,
}: {
  readonly label: string;
  readonly before: number;
  readonly after: number | null;
}) {
  const changed = after !== null && after !== before;

  return (
    <TableRow>
      <TableCell header width="name" className="font-normal">
        {label}
      </TableCell>
      <TableCell width="money" align="numeric">
        <Money amount={toUgx(before)} />
      </TableCell>
      <TableCell
        width="money"
        align="numeric"
        className={changed ? 'text-text font-semibold' : 'text-text-muted'}
      >
        {after === null ? '—' : <Money amount={toUgx(after)} />}
      </TableCell>
    </TableRow>
  );
}

function Figure({
  label,
  children,
}: {
  readonly label: string;
  readonly children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-text-muted">{label}</dt>
      <dd className="text-text mt-1 font-semibold tabular-nums">{children}</dd>
    </div>
  );
}

'use client';

import { useActionState, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field, SelectField } from '@/components/ui/field';
import { useFormValues } from '@/components/ui/form-values';
import {
  recordCapitalFundingAction,
  rejectCapitalFundingAction,
  reverseCapitalFundingAction,
  verifyCapitalFundingAction,
  type FinanceActionResult,
} from '@/lib/finance/actions';
import {
  CAPITAL_EVIDENCE_KIND_LABELS,
  type CapitalEvidenceKind,
  isExternalCapitalEvidence,
  type LedgerAccountOption,
} from '@/lib/domain/finance';

/**
 * The parts of the capital register that have to run in the browser.
 *
 * Everything else — the position, the register's rows, every heading and
 * every explanatory paragraph — is a Server Component in
 * `capital-register.tsx` and ships no JavaScript. The split is not
 * cosmetic: `tests/integration/bundle.test.ts` caps the total of every chunk
 * the application has, and the first version of this screen put its whole
 * 467 lines behind `'use client'`, long prose included.
 *
 * What genuinely needs the client is state: the record form's kind selector
 * changes which fields exist, and every form needs `useActionState` to show
 * its own result. That is what is left here.
 */

/**
 * A key the browser mints, so a double submission records one funding.
 *
 * `globalThis.crypto`, not `node:crypto`, for the reason the bank deposit
 * register gives at length: importing the Node module pulls its browser
 * polyfill into the route's first load.
 */
function newKey(): string {
  return globalThis.crypto.randomUUID();
}

/** Everything the record form collects, as the controls hold it. */
interface CapitalFormValues {
  fundingKind: 'equity' | 'borrowing';
  amount: string;
  funderName: string;
  destinationAccountId: string;
  capitalAccountId: string;
  fundedOn: string;
  evidenceKind: string;
  evidenceReference: string;
  interestRateBps: string;
  repaymentDueOn: string;
  description: string;
}

const BLANK_CAPITAL_FORM: CapitalFormValues = {
  fundingKind: 'equity',
  amount: '',
  funderName: '',
  destinationAccountId: '',
  capitalAccountId: '',
  fundedOn: '',
  evidenceKind: 'bank_transfer',
  evidenceReference: '',
  interestRateBps: '',
  repaymentDueOn: '',
  description: '',
};

/** The accounts a picker offers, in the shape `SelectField` wants. */
function accountOptions(
  accounts: readonly LedgerAccountOption[],
): readonly { readonly value: string; readonly label: string }[] {
  return accounts.map((account) => ({
    value: account.id,
    label: `${account.code} — ${account.name}`,
  }));
}

/**
 * Recording capital.
 *
 * The kind is asked first because the rest of the form depends on it: a
 * borrowing names a lender, may carry a rate and may have a due date, and
 * credits a 2300-series liability. Asking for the account first and the kind
 * afterwards is how somebody credits a bank loan to the owner's capital.
 */
export function RecordCapitalForm({
  destinations,
  equityAccounts,
  borrowingAccounts,
  otherVerifierCount,
  viewerCanVerify,
}: {
  readonly destinations: readonly LedgerAccountOption[];
  readonly equityAccounts: readonly LedgerAccountOption[];
  readonly borrowingAccounts: readonly LedgerAccountOption[];
  /**
   * Active staff other than the viewer who hold capital:verify, or null when
   * the count could not be read. Zero means whatever is recorded here can be
   * neither verified nor rejected by anybody who currently exists; see
   * countOtherCapitalVerifiers.
   */
  readonly otherVerifierCount: number | null;
  readonly viewerCanVerify: boolean;
}) {
  const [key, setKey] = useState<string>(() => newKey());
  const [acknowledged, setAcknowledged] = useState(false);

  const [result, record, recording] = useActionState<
    FinanceActionResult | undefined,
    FormData
  >(recordCapitalFundingAction, undefined);

  // Every answer, held outside the DOM so a refusal costs a correction rather
  // than a re-entry, and written back into the account pickers after React
  // empties the form. `useFormValues` sets out both halves; the second is the
  // one that made this screen refuse a correction it had itself asked for.
  const { values, set, merge, formRef } = useFormValues(BLANK_CAPITAL_FORM, result);

  const kind = values.fundingKind;

  // Phase 5, Decision A. Cash handed over in person has no slip, transfer or
  // cheque, so it is evidenced by an internal voucher instead — and the form
  // asks a different question for each case.
  const externalEvidence = isExternalCapitalEvidence(
    values.evidenceKind as CapitalEvidenceKind,
  );

  // Said before the form is filled in rather than after it is submitted. A
  // null count is "could not tell", which is not a reason to warn anybody.
  const noOneCanVerify = otherVerifierCount === 0;

  const capitalAccounts = kind === 'equity' ? equityAccounts : borrowingAccounts;

  // Phase 5, Decision A. An internal voucher evidences cash handed over in
  // person, so the money is in the till; `capital_funding_accounts_guard()`
  // refuses a bank destination for one. The picker is narrowed to match,
  // because offering an account the entry cannot use is offering a refusal —
  // and a picker whose only option disappears is worse than one that explains
  // itself, so the warning below covers the case where no till is configured.
  const allowedDestinations = externalEvidence
    ? destinations
    : destinations.filter((account) => account.cashKind !== 'bank');

  // What the server said about each field, if anything. Until this hotfix the
  // form threw this away and showed only the banner, so "check the
  // highlighted fields" named fields it never marked.
  const errors = result?.fieldErrors ?? {};
  const errorFor = (name: keyof CapitalFormValues): string | undefined =>
    errors[name]?.[0];

  // A picker with nothing in it is not a form the operator can complete, and
  // an empty `<select>` submits an empty value that fails validation for a
  // reason the screen cannot explain. Say what is missing instead.
  const missingAccounts =
    destinations.length === 0
      ? 'No cash or bank account is configured yet, so there is nowhere for capital to land. An Owner or Administrator sets these up under Finance settings.'
      : allowedDestinations.length === 0
        ? 'No cash account is configured yet, so there is nowhere for cash received in person to land. An Owner or Administrator sets one up under Finance settings — or, if this money was banked, choose the bank’s own transfer or deposit slip above instead.'
        : capitalAccounts.length === 0
          ? kind === 'equity'
            ? 'No equity account is configured yet, so an owner’s contribution has nothing to credit. An Owner or Administrator sets these up under Finance settings.'
            : 'No borrowing account is configured yet, so a loan to the business has nothing to credit. An Owner or Administrator sets these up under Finance settings.'
          : null;

  return (
    <>
      {result?.message === undefined ? null : (
        <Alert tone={result.ok ? 'success' : 'danger'} className="mt-3">
          {result.message}
        </Alert>
      )}

      {noOneCanVerify ? (
        <Alert tone="warning" title="Nobody could verify this entry yet" className="mt-3">
          <p>
            Capital is recorded by one person and checked by another, and the same rule
            covers rejecting it.{' '}
            {viewerCanVerify
              ? 'You are currently the only person who can verify capital, so an entry you record here could not be verified or rejected by you — or by anyone else — until a second Owner or Administrator exists.'
              : 'No active Owner or Administrator holds the capability to verify capital, so an entry recorded here could not be verified or rejected by anybody until one does.'}
          </p>
          <p className="mt-2">
            It would sit awaiting verification, having moved no money.{' '}
            {viewerCanVerify
              ? 'The usual way round this is for a Manager to record the capital and for you to verify it.'
              : 'Ask an Owner or Administrator to verify it once one is available.'}
          </p>
        </Alert>
      ) : null}

      {missingAccounts === null ? null : (
        <Alert tone="warning" title="This cannot be recorded yet" className="mt-3">
          {missingAccounts}
        </Alert>
      )}

      <form
        ref={formRef}
        action={(formData) => {
          record(formData);
          // A new key for the next funding, so the one just submitted cannot
          // be replayed by a second click.
          setKey(newKey());
        }}
        className="mt-3"
      >
        <input type="hidden" name="idempotencyKey" value={key} />
        <Card className="grid min-w-0 gap-4 p-4 sm:grid-cols-2">
          <div className="min-w-0 sm:col-span-2">
            <SelectField
              label="What kind of money is this"
              name="fundingKind"
              required
              value={values.fundingKind}
              error={errorFor('fundingKind')}
              onChange={(event) => {
                // The credit account belongs to the kind, so a kind change
                // invalidates whatever was chosen for the old one.
                merge({
                  fundingKind:
                    event.target.value === 'borrowing' ? 'borrowing' : 'equity',
                  capitalAccountId: '',
                });
              }}
              hint="The owner’s own money covers both the money the business was opened with and every contribution made since. Borrowed money is somebody else’s and has to be repaid, so it is recorded differently."
              options={[
                {
                  value: 'equity',
                  label:
                    'The owner’s own money — opening or additional, not repayable, no interest',
                },
                {
                  value: 'borrowing',
                  label:
                    'Borrowed by the business — repayable, and it may carry interest',
                },
              ]}
            />
          </div>

          <Field
            label="Amount"
            name="amount"
            inputMode="numeric"
            required
            hint="Whole shillings."
            value={values.amount}
            error={errorFor('amount')}
            onChange={(event) => set('amount', event.target.value)}
          />

          <Field
            label={kind === 'equity' ? 'Contributed by' : 'Lent by'}
            name="funderName"
            required
            value={values.funderName}
            error={errorFor('funderName')}
            onChange={(event) => set('funderName', event.target.value)}
          />

          <SelectField
            label="The money landed in"
            name="destinationAccountId"
            required
            placeholder="Choose an account"
            hint={
              externalEvidence
                ? undefined
                : 'Cash received in person goes into a cash account, not a bank account. If it was banked, record the bank’s own reference instead.'
            }
            value={values.destinationAccountId}
            error={errorFor('destinationAccountId')}
            onChange={(event) => set('destinationAccountId', event.target.value)}
            options={accountOptions(allowedDestinations)}
          />

          <SelectField
            label={kind === 'equity' ? 'Credited to equity' : 'Credited to the borrowing'}
            name="capitalAccountId"
            required
            placeholder="Choose an account"
            value={values.capitalAccountId}
            error={errorFor('capitalAccountId')}
            onChange={(event) => set('capitalAccountId', event.target.value)}
            options={accountOptions(capitalAccounts)}
          />

          <Field
            label="Evidence date"
            name="fundedOn"
            type="date"
            required
            hint="What the slip says. It may be years ago — that is how an opening balance is recorded. The journal entry is dated the day it is verified."
            value={values.fundedOn}
            error={errorFor('fundedOn')}
            onChange={(event) => set('fundedOn', event.target.value)}
          />

          <SelectField
            label="What is the evidence"
            name="evidenceKind"
            required
            value={values.evidenceKind}
            error={errorFor('evidenceKind')}
            onChange={(event) => {
              const next = event.target.value;
              // Switching to a voucher narrows the destination picker to the
              // till, so a bank account already chosen is no longer an option
              // the form offers. Leaving it selected would submit a value the
              // picker does not show and meet a refusal the operator cannot
              // see the cause of.
              const banked = destinations.some(
                (account) =>
                  account.id === values.destinationAccountId &&
                  account.cashKind === 'bank',
              );
              merge({
                evidenceKind: next,
                ...(next === 'internal_voucher' && banked
                  ? { destinationAccountId: '' }
                  : {}),
              });
            }}
            options={Object.entries(CAPITAL_EVIDENCE_KIND_LABELS).map(
              ([value, label]) => ({ value, label }),
            )}
          />

          {/* Phase 5, Decision A. Which field is asked for, and whether it is
              required, follows the kind of evidence — because the two cases
              are genuinely different questions. An external document has a
              number printed on it and only the operator can read it off. A
              voucher has whatever number POLYTOS issues, so asking for it as
              a required field was asking for a number that does not exist,
              and the only way to answer was to invent one. */}
          {externalEvidence ? (
            <Field
              label="Reference on the document"
              name="evidenceReference"
              required
              hint="The number printed on the slip, transfer, cheque or receipt. It is what the verifying Owner checks against."
              value={values.evidenceReference}
              error={errorFor('evidenceReference')}
              onChange={(event) => set('evidenceReference', event.target.value)}
            />
          ) : (
            <Field
              label="Voucher number"
              name="evidenceReference"
              hint="Leave blank and POLYTOS will issue one. Type a number only if you are using a voucher from a paper book."
              value={values.evidenceReference}
              error={errorFor('evidenceReference')}
              onChange={(event) => set('evidenceReference', event.target.value)}
            />
          )}

          {kind === 'borrowing' ? (
            <>
              {/* A percentage, as the agreement with the lender is written.
                  This field used to ask for basis points — "1200 is 12%" —
                  which is trade jargon, and a Manager who had agreed 12%
                  would type 12 and record 0.12%. */}
              <Field
                label="Interest rate (% a year)"
                name="interestRateBps"
                inputMode="decimal"
                hint="For example 12, or 12.5. Leave blank if no interest was agreed."
                value={values.interestRateBps}
                error={errorFor('interestRateBps')}
                onChange={(event) => set('interestRateBps', event.target.value)}
              />
              <Field
                label="Repayable by"
                name="repaymentDueOn"
                type="date"
                hint="Leave blank if no date was agreed."
                value={values.repaymentDueOn}
                error={errorFor('repaymentDueOn')}
                onChange={(event) => set('repaymentDueOn', event.target.value)}
              />
            </>
          ) : null}

          <div className="sm:col-span-2">
            {/* Required for a voucher, and only for a voucher. For every
                other kind there is a document to check the entry against, so
                a note is helpful; for a voucher the note *is* the evidence,
                which is a stricter demand than any external kind faces. The
                database says the same thing
                (`capital_fundings_voucher_has_description`). */}
            <Field
              label={externalEvidence ? 'Note (optional)' : 'How the cash was received'}
              name="description"
              required={!externalEvidence}
              hint={
                externalEvidence
                  ? undefined
                  : 'Who handed the cash over, where, and who witnessed it. This is the evidence for a cash voucher, so it is kept permanently.'
              }
              value={values.description}
              error={errorFor('description')}
              onChange={(event) => set('description', event.target.value)}
            />
          </div>

          {noOneCanVerify ? (
            <div className="sm:col-span-2">
              <label className="border-border bg-surface-sunken flex min-w-0 items-start gap-3 rounded-md border p-3">
                <input
                  type="checkbox"
                  checked={acknowledged}
                  onChange={(event) => setAcknowledged(event.target.checked)}
                  className="accent-accent mt-0.5 size-4 shrink-0"
                />
                <span className="text-text text-sm">
                  I understand this entry will wait, unable to be verified or rejected,
                  until a second Owner or Administrator exists.
                </span>
              </label>
            </div>
          ) : null}

          <div className="sm:col-span-2">
            <Button
              type="submit"
              disabled={
                recording || missingAccounts !== null || (noOneCanVerify && !acknowledged)
              }
            >
              {recording ? 'Recording…' : 'Record capital'}
            </Button>
          </div>
        </Card>
      </form>
    </>
  );
}

/** Verifying one funding, which is what posts it. */
export function VerifyCapitalForm({ fundingId }: { readonly fundingId: string }) {
  const [result, verify, verifying] = useActionState<
    FinanceActionResult | undefined,
    FormData
  >(verifyCapitalFundingAction, undefined);

  return (
    <form action={verify} className="mt-3 min-w-0">
      {result?.message === undefined ? null : (
        <Alert tone={result.ok ? 'success' : 'danger'} className="mb-2">
          {result.message}
        </Alert>
      )}
      <input type="hidden" name="fundingId" value={fundingId} />
      <div className="flex flex-wrap items-end gap-2">
        <Field label="What you checked" name="note" />
        <Button type="submit" disabled={verifying}>
          {verifying ? 'Verifying…' : 'Verify and post'}
        </Button>
      </div>
    </form>
  );
}

/**
 * The two destructive acts, which differ only in which action they call.
 *
 * Both need a reason and the database requires one, so the field is required
 * here too — a form that submitted an empty reason would meet a refusal it
 * could have explained itself.
 */
export function CapitalReasonForm({
  fundingId,
  label,
  hint,
  action,
}: {
  readonly fundingId: string;
  readonly label: string;
  readonly hint: string;
  readonly action: 'reject' | 'reverse';
}) {
  const [result, submit, pending] = useActionState<
    FinanceActionResult | undefined,
    FormData
  >(
    action === 'reject' ? rejectCapitalFundingAction : reverseCapitalFundingAction,
    undefined,
  );

  return (
    <form action={submit} className="mt-3 min-w-0">
      {result?.message === undefined ? null : (
        <Alert tone={result.ok ? 'success' : 'danger'} className="mb-2">
          {result.message}
        </Alert>
      )}
      <input type="hidden" name="fundingId" value={fundingId} />
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Because" name="reason" required hint={hint} />
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? 'Working…' : label}
        </Button>
      </div>
    </form>
  );
}

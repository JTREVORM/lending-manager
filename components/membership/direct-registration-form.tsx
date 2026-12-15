'use client';

import { useActionState, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Banknote, CreditCard } from 'lucide-react';

import { FormSection, FullWidth } from '@/components/clients/form-section';
import { OnlineAccountFields } from '@/components/clients/online-account-fields';
import { SelectField } from '@/components/clients/select-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Money } from '@/components/ui/money';
import { RowLink } from '@/components/ui/row-link';
import { ROUTES } from '@/config/app';
import { SEXES, SEX_LABELS } from '@/lib/domain/client';
import { formatUgx, toUgx } from '@/lib/domain/money';
import type { WitnessCandidate } from '@/lib/data/savings';
import {
  registerMemberDirectlyAction,
  type DirectRegistrationResult,
} from '@/lib/membership/direct-actions';

/**
 * Registering somebody who was never a borrower.
 *
 * ## Why this is not the enrolment form with extra fields
 *
 * The enrolment form starts from a client the register already holds: it
 * knows the name, the number, the phone and whether there is an online
 * account, and every one of those is a fact it displays rather than asks. This
 * form is asking all of them, and it has a question the other one cannot have
 * — whether the registration fee is being handed over now or was paid in the
 * register that came before. Folding the two together would mean a form whose
 * top half is sometimes a summary and sometimes a questionnaire.
 *
 * ## Why no copy of the schema runs in the browser
 *
 * `/clients/new` validates nothing in the browser either, and for the reason
 * that applies here: the Server Action returns `fieldErrors` keyed by field,
 * which is what puts a sentence under the control that caused it, so a second
 * copy of the rules would buy one saved round trip and cost every visitor the
 * weight of the schema and its three dependency modules. The enrolment form
 * does carry one, because it has a review step that must not advance on bad
 * input; this form submits straight through.
 *
 * ## Why the channels arrive as plain data
 *
 * The page resolves the payment-channel register on the server and hands this
 * component `{ code, name, requiresReference }` — so the whole of
 * `lib/domain/payment`, thirteen hundred lines of it with the money and
 * date-time modules behind it, stays out of the browser. The register's rule
 * about which channel carries somebody else's reference is still the
 * business's own and still read from the register (Phase 7, F17); it is just
 * read where the register already is. `/membership/register` measured 223 KB
 * of JavaScript against the 220 KB per-page ceiling before this, and
 * `/clients/new` is already sitting exactly on it, so there was no headroom
 * to borrow.
 *
 * Nothing here is the control in any case. The capability, the branch scope,
 * the duplicate question, the activation precondition and every rule about
 * what may reach the ledger are the database's. A carried-over fee typed here
 * by somebody without `membership:carry_over` is refused three times over,
 * and only the last of those refusals matters.
 */
const CONSENT_METHOD = 'witnessed_in_branch';

/** One payment channel, as the server resolved it from the register. */
export interface RegistrationChannel {
  readonly code: string;
  readonly name: string;
  readonly requiresReference: boolean;
}

const SEX_OPTIONS = [
  { value: '', label: 'Select…' },
  ...SEXES.map((sex) => ({ value: sex, label: SEX_LABELS[sex] })),
];

interface Values {
  fullName: string;
  sex: string;
  dateOfBirth: string;
  phone: string;
  alternativePhone: string;
  occupation: string;
  businessType: string;
  villageArea: string;
  district: string;
  nin: string;
  clientNotes: string;
  signatureName: string;
  witnessProfileId: string;
  feeMode: 'collect' | 'carried_over';
  paymentMethod: string;
  externalReference: string;
  carriedFeeAmount: string;
  carriedFeePaidOn: string;
  carriedFeeEvidence: string;
  initialDeposit: string;
  depositReference: string;
  openingBalance: string;
  openingHeldSince: string;
  openingEvidence: string;
  notes: string;
  createLogin: boolean;
  loginPhone: string;
  temporaryPassword: string;
  confirmNotDuplicate: boolean;
}

export function DirectRegistrationForm({
  policyId,
  registrationFee,
  witnesses,
  feeChannels,
  referenceLabel,
  idempotencyKey,
  canCarryOver = false,
  canCreateLogin = false,
  canRecordNin = false,
  savingsBlockedReason = null,
}: {
  readonly policyId: string;
  readonly registrationFee: number;
  readonly witnesses: readonly WitnessCandidate[];
  /**
   * The channels the business offers, already filtered and already carrying
   * the register's answer about whether each takes an external reference.
   */
  readonly feeChannels: readonly RegistrationChannel[];
  /** What the business calls an external reference, from the same register. */
  readonly referenceLabel: string;
  readonly idempotencyKey: string;
  /** `membership:carry_over`. Without it, the carried-over answers are absent. */
  readonly canCarryOver?: boolean;
  readonly canCreateLogin?: boolean;
  readonly canRecordNin?: boolean;
  /** Why savings are closed, if they are. Both savings blocks wait on it. */
  readonly savingsBlockedReason?: string | null;
}) {
  const router = useRouter();
  const [key] = useState(idempotencyKey);
  const [values, setValues] = useState<Values>({
    fullName: '',
    sex: '',
    dateOfBirth: '',
    phone: '',
    alternativePhone: '',
    occupation: '',
    businessType: '',
    villageArea: '',
    district: '',
    nin: '',
    clientNotes: '',
    signatureName: '',
    witnessProfileId: '',
    feeMode: 'collect',
    paymentMethod: feeChannels[0]?.code ?? '',
    externalReference: '',
    carriedFeeAmount: '',
    carriedFeePaidOn: '',
    carriedFeeEvidence: '',
    initialDeposit: '',
    depositReference: '',
    openingBalance: '',
    openingHeldSince: '',
    openingEvidence: '',
    notes: '',
    createLogin: false,
    loginPhone: '',
    temporaryPassword: '',
    confirmNotDuplicate: false,
  });
  const set = <K extends keyof Values>(name: K, value: Values[K]) => {
    setValues((current) => ({ ...current, [name]: value }));
  };
  const merge = (changes: Partial<Values>) => {
    setValues((current) => ({ ...current, ...changes }));
  };

  // A sentence may interpolate a figure: this is a button label and a hint,
  // and a string cannot be told not to break because it is not an element.
  // What may not come back is the formatter called bare in JSX, as a child or
  // a prop, because that is what put a stray `UGX` on its own line across the
  // payments register. The one standalone figure below goes through `Money`.
  // `tests/integration/display-primitives.test.tsx` asserts the difference —
  // by regular expression, so this comment may not spell the bad shape out.
  const feeText = formatUgx(toUgx(registrationFee));
  const carried = values.feeMode === 'carried_over';
  const channel = feeChannels.find((c) => c.code === values.paymentMethod);
  const hasReference = channel?.requiresReference === true;
  const savingsOpen = savingsBlockedReason === null;

  // What the action is sent, and what the browser's copy of the schema is
  // given. One object, so the two cannot drift: a field the form collects and
  // forgets to submit is a field the officer answered for nothing.
  const submission = {
    fullName: values.fullName,
    sex: values.sex,
    dateOfBirth: values.dateOfBirth,
    phone: values.phone,
    alternativePhone: values.alternativePhone,
    occupation: values.occupation,
    businessType: values.businessType,
    villageArea: values.villageArea,
    district: values.district,
    nin: canRecordNin ? values.nin : '',
    clientNotes: values.clientNotes,
    idempotencyKey: key,
    consentMethod: CONSENT_METHOD,
    signatureName: values.signatureName,
    witnessProfileId: values.witnessProfileId,
    feeMode: values.feeMode,
    paymentMethod: carried && !savingsOpen ? '' : values.paymentMethod,
    externalReference: !carried && hasReference ? values.externalReference : '',
    carriedFeeAmount: carried ? values.carriedFeeAmount : '',
    carriedFeePaidOn: carried ? values.carriedFeePaidOn : '',
    carriedFeeEvidence: carried ? values.carriedFeeEvidence : '',
    initialDeposit: savingsOpen ? values.initialDeposit : '',
    depositReference:
      savingsOpen && hasReference && values.initialDeposit.trim() !== ''
        ? values.depositReference
        : '',
    openingBalance: savingsOpen && canCarryOver ? values.openingBalance : '',
    openingHeldSince: savingsOpen && canCarryOver ? values.openingHeldSince : '',
    openingEvidence: savingsOpen && canCarryOver ? values.openingEvidence : '',
    notes: values.notes,
    confirmNotDuplicate: values.confirmNotDuplicate ? 'yes' : '',
  };

  const [result, submit, pending] = useActionState<
    DirectRegistrationResult | undefined,
    FormData
  >(async (previous, formData) => {
    const next = await registerMemberDirectlyAction(previous, formData);
    if (next.ok) merge({ temporaryPassword: '' });
    if (next.ok && next.membershipId !== undefined && next.loginWarning === undefined) {
      router.replace(`${ROUTES.membership}/${next.membershipId}?enrolled=1`);
    }
    return next;
  }, undefined);

  const fieldError = (name: string): string | undefined =>
    result?.fieldErrors?.[name]?.[0];
  const duplicates = result?.possibleDuplicates;

  if (result?.ok === true) {
    return (
      <Card className="space-y-3">
        <Alert tone="success">{result.message}</Alert>
        {result.loginWarning === undefined ? null : (
          <Alert tone="warning" title="Online account setup needs attention">
            {result.loginWarning} The registration itself stands.
          </Alert>
        )}
        {result.membershipId === undefined ? null : (
          <RowLink
            href={`${ROUTES.membership}/${result.membershipId}?enrolled=1`}
            className="text-accent block text-sm underline underline-offset-2"
          >
            Open the membership
          </RowLink>
        )}
      </Card>
    );
  }

  return (
    <form action={submit} noValidate className="min-w-0 space-y-4">
      {/*
        Every answer travels as a hidden field as well as a control, because
        the controls are filtered: a carried-over fee reference, a deposit
        reference on a channel that carries none and a savings figure while
        savings are closed are all deliberately *not* submitted, and the
        `submission` object above is the one statement of which. The controls
        below carry no `name` for that reason.
      */}
      {Object.entries(submission).map(([name, value]) =>
        value === '' ? null : (
          <input key={name} type="hidden" name={name} value={value} />
        ),
      )}
      <input type="hidden" name="reviewedPolicyId" value={policyId} />
      <input
        type="hidden"
        name="reviewedRegistrationFee"
        value={String(registrationFee)}
      />

      {result?.ok === false && duplicates === undefined ? (
        <Alert tone="danger">{result.message}</Alert>
      ) : null}

      {result?.reviewRequired === true ? (
        <Alert tone="warning" title="The membership policy has moved">
          {result.message}
        </Alert>
      ) : null}

      {duplicates === undefined ? null : (
        <Alert
          tone="warning"
          title={
            duplicates.length === 1
              ? 'One record in the register may already be this person'
              : `${String(duplicates.length)} records in the register may already be this person`
          }
        >
          <ul className="mt-1 space-y-1 text-sm">
            {duplicates.map((match) => (
              <li key={match.clientNumber}>
                <span className="font-semibold">{match.clientNumber}</span>{' '}
                {match.fullName} — {match.status}
                <span className="text-text-muted">
                  {' '}
                  (matched on{' '}
                  {match.matchReason === 'nin'
                    ? 'the identification number'
                    : match.matchReason === 'phone'
                      ? 'the telephone number'
                      : 'the name'}
                  )
                </span>
              </li>
            ))}
          </ul>
          <label className="mt-2 flex min-h-11 cursor-pointer items-start gap-2">
            <input
              type="checkbox"
              checked={values.confirmNotDuplicate}
              onChange={(event) => {
                set('confirmNotDuplicate', event.target.checked);
              }}
              className="accent-accent mt-0.5 size-5 shrink-0"
            />
            <span className="text-sm">
              I have checked these, and this is a different person.
            </span>
          </label>
        </Alert>
      )}

      <FormSection
        title="Personal information"
        description="As written on the person's identification. They do not need a loan, and need never have had one."
      >
        <FullWidth>
          <Field
            label="Full name"
            autoComplete="name"
            required
            value={values.fullName}
            onChange={(event) => {
              set('fullName', event.target.value);
              if (values.signatureName === '') set('signatureName', event.target.value);
            }}
            error={fieldError('fullName')}
          />
        </FullWidth>

        <SelectField
          label="Sex"
          name="sexChoice"
          required
          options={SEX_OPTIONS}
          defaultValue={values.sex}
          onValueChange={(value) => {
            set('sex', value);
          }}
          error={fieldError('sex')}
        />

        <Field
          label="Date of birth"
          type="date"
          required
          value={values.dateOfBirth}
          onChange={(event) => {
            set('dateOfBirth', event.target.value);
          }}
          hint="A member must be at least 18."
          error={fieldError('dateOfBirth')}
        />

        <Field
          label="Phone number"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          required
          value={values.phone}
          onChange={(event) => {
            set('phone', event.target.value);
          }}
          hint="07xx xxx xxx, or +256…"
          error={fieldError('phone')}
        />

        <Field
          label="Alternative phone"
          type="tel"
          inputMode="tel"
          value={values.alternativePhone}
          onChange={(event) => {
            set('alternativePhone', event.target.value);
          }}
          hint="Optional. A relative or neighbour."
          error={fieldError('alternativePhone')}
        />

        {canRecordNin ? (
          <FullWidth>
            <Field
              label="National Identification Number"
              autoCapitalize="characters"
              spellCheck={false}
              value={values.nin}
              onChange={(event) => {
                set('nin', event.target.value);
              }}
              hint="Optional. 14 characters, beginning CM or CF. A number already held by somebody else refuses the whole registration."
              error={fieldError('nin')}
            />
          </FullWidth>
        ) : null}
      </FormSection>

      <FormSection title="Location and work">
        <Field
          label="Village or area"
          required
          value={values.villageArea}
          onChange={(event) => {
            set('villageArea', event.target.value);
          }}
          error={fieldError('villageArea')}
        />
        <Field
          label="District"
          required
          value={values.district}
          onChange={(event) => {
            set('district', event.target.value);
          }}
          error={fieldError('district')}
        />
        <Field
          label="Occupation"
          required
          value={values.occupation}
          onChange={(event) => {
            set('occupation', event.target.value);
          }}
          hint="What they do, e.g. Trader, Boda rider, Teacher."
          error={fieldError('occupation')}
        />
        <Field
          label="Business type"
          value={values.businessType}
          onChange={(event) => {
            set('businessType', event.target.value);
          }}
          hint="Optional. For a trader: produce, clothing, hardware…"
          error={fieldError('businessType')}
        />
      </FormSection>

      <FormSection
        title="Acceptance of the membership terms"
        description="The member accepts the terms in the branch, in front of a second member of staff. Nothing here activates the membership by itself — the database decides that from evidence it can check."
      >
        <Field
          label="Name signed as member"
          autoComplete="off"
          required
          value={values.signatureName}
          onChange={(event) => {
            set('signatureName', event.target.value);
          }}
          error={fieldError('signatureName')}
          hint="Use the name the member signed with."
        />
        <SelectField
          label="Who witnessed it?"
          name="witnessChoice"
          required
          options={[
            { value: '', label: 'Choose a member of staff…' },
            ...witnesses.map((witness) => ({
              value: witness.profileId,
              label: witness.fullName,
            })),
          ]}
          defaultValue={values.witnessProfileId}
          onValueChange={(value) => {
            set('witnessProfileId', value);
          }}
          error={fieldError('witnessProfileId')}
          hint="Another active member of staff who saw the member accept the terms."
        />
      </FormSection>

      <FormSection
        title="The registration fee"
        description={`The policy's fee is ${feeText}. The amount is read from the policy inside the transaction; what is chosen here is only whether it is being handed over now.`}
      >
        <FullWidth>
          <fieldset className="min-w-0">
            <legend className="text-text mb-1.5 text-sm font-semibold">
              How is the fee settled?
            </legend>
            <div className="grid gap-1.5 sm:grid-cols-2">
              <FeeModeChoice
                label="Paid now, at the counter"
                description="A receipt is written and the fee is posted to the ledger as income today."
                selected={!carried}
                onSelect={() => {
                  set('feeMode', 'collect');
                }}
              />
              {canCarryOver ? (
                <FeeModeChoice
                  label="Already paid, before this system"
                  description="Recorded as evidence. Nothing is posted: the money was income in a period that is closed, and posting it again would count the same revenue twice."
                  selected={carried}
                  onSelect={() => {
                    set('feeMode', 'carried_over');
                  }}
                />
              ) : null}
            </div>
            {fieldError('feeMode') === undefined ? null : (
              <p className="text-danger mt-1 text-xs" role="alert">
                {fieldError('feeMode')}
              </p>
            )}
          </fieldset>
        </FullWidth>

        {carried ? (
          <>
            <Field
              label="Amount the previous register shows"
              inputMode="numeric"
              required
              value={values.carriedFeeAmount}
              onChange={(event) => {
                set('carriedFeeAmount', event.target.value);
              }}
              hint="Whole shillings, as written in the book."
              error={fieldError('carriedFeeAmount')}
            />
            <Field
              label="Date it was paid"
              type="date"
              required
              value={values.carriedFeePaidOn}
              onChange={(event) => {
                set('carriedFeePaidOn', event.target.value);
              }}
              error={fieldError('carriedFeePaidOn')}
            />
            <FullWidth>
              <Field
                label="Where this came from"
                required
                value={values.carriedFeeEvidence}
                onChange={(event) => {
                  set('carriedFeeEvidence', event.target.value);
                }}
                hint="The page, receipt book or register entry an auditor would be shown. A membership activated on a fee nobody can trace is a member the business cannot show paid."
                error={fieldError('carriedFeeEvidence')}
              />
            </FullWidth>
          </>
        ) : null}

        {carried && !savingsOpen ? null : (
          <FullWidth>
            <fieldset className="min-w-0">
              <legend className="text-text mb-1.5 text-sm font-semibold">
                {carried
                  ? 'How did the first deposit arrive?'
                  : 'How did the fee arrive?'}
              </legend>
              {feeChannels.length === 0 ? (
                <Alert tone="warning">There are no active payment methods.</Alert>
              ) : (
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {feeChannels.map((candidate) => {
                    const Icon = candidate.requiresReference ? CreditCard : Banknote;
                    const selected = values.paymentMethod === candidate.code;
                    return (
                      <label
                        key={candidate.code}
                        className={`focus-within:outline-accent flex min-h-11 min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-md border px-1.5 py-1 text-xs leading-tight font-semibold focus-within:outline-2 focus-within:outline-offset-2 ${selected ? 'border-accent bg-accent-surface text-accent' : 'border-border bg-surface'}`}
                      >
                        <input
                          className="sr-only"
                          type="radio"
                          name="paymentMethodChoice"
                          value={candidate.code}
                          checked={selected}
                          onChange={() => {
                            merge({
                              paymentMethod: candidate.code,
                              externalReference: '',
                              depositReference: '',
                            });
                          }}
                        />
                        <Icon aria-hidden="true" className="size-4 shrink-0" />
                        <span className="wrap-anywhere">{candidate.name}</span>
                      </label>
                    );
                  })}
                </div>
              )}
              {fieldError('paymentMethod') === undefined ? null : (
                <p className="text-danger mt-1 text-xs" role="alert">
                  {fieldError('paymentMethod')}
                </p>
              )}
            </fieldset>
          </FullWidth>
        )}

        {!carried && hasReference ? (
          <FullWidth>
            <Field
              label={`${referenceLabel} for the fee`}
              autoComplete="off"
              autoCapitalize="characters"
              required
              value={values.externalReference}
              onChange={(event) => {
                set('externalReference', event.target.value);
              }}
              hint={`From the ${channel?.name ?? 'payment'} message or slip.`}
              error={fieldError('externalReference')}
            />
          </FullWidth>
        ) : null}
      </FormSection>

      {savingsOpen ? (
        <FormSection
          title="Savings"
          description="Both figures are optional, and they are not the same thing. A deposit is money taken at the counter today. A carried-over balance is money the member already holds, which reaches the books as a liability without any cash moving."
        >
          <Field
            label="First deposit taken today"
            inputMode="numeric"
            value={values.initialDeposit}
            onChange={(event) => {
              set('initialDeposit', event.target.value);
            }}
            hint="Optional. Whole shillings."
            error={fieldError('initialDeposit')}
          />
          {hasReference && values.initialDeposit.trim() !== '' ? (
            <Field
              label={`${referenceLabel} for the deposit`}
              autoComplete="off"
              autoCapitalize="characters"
              required
              value={values.depositReference}
              onChange={(event) => {
                set('depositReference', event.target.value);
              }}
              hint="A different transaction from the fee."
              error={fieldError('depositReference')}
            />
          ) : null}

          {canCarryOver ? (
            <>
              <Field
                label="Balance already held"
                inputMode="numeric"
                value={values.openingBalance}
                onChange={(event) => {
                  set('openingBalance', event.target.value);
                }}
                hint="Optional. What the previous savings register says is theirs. No cash is taken for it."
                error={fieldError('openingBalance')}
              />
              <Field
                label="Saving since"
                type="date"
                value={values.openingHeldSince}
                onChange={(event) => {
                  set('openingHeldSince', event.target.value);
                }}
                hint="The date the previous register starts from."
                error={fieldError('openingHeldSince')}
              />
              <FullWidth>
                <Field
                  label="Where the balance came from"
                  value={values.openingEvidence}
                  onChange={(event) => {
                    set('openingEvidence', event.target.value);
                  }}
                  hint="The savings book, page or statement an auditor would be shown."
                  error={fieldError('openingEvidence')}
                />
              </FullWidth>
            </>
          ) : null}
        </FormSection>
      ) : (
        <Alert tone="info" title="Savings are not open">
          {savingsBlockedReason} The member can be registered now, and a savings account
          opened once savings are available.
        </Alert>
      )}

      {canCreateLogin ? (
        <OnlineAccountFields
          values={{
            createLogin: values.createLogin,
            loginPhone: values.loginPhone,
            temporaryPassword: values.temporaryPassword,
          }}
          onChange={merge}
          fieldError={fieldError}
          disabled={pending}
          fallbackPhone={values.phone}
          description="Optional. An online account lets the member check their own savings and membership. You can also create one later from their page."
        />
      ) : null}

      <FormSection title="Note">
        <FullWidth>
          <Field
            label="Note on this registration"
            value={values.notes}
            onChange={(event) => {
              set('notes', event.target.value);
            }}
            hint="Optional. Kept with the record."
            error={fieldError('notes')}
          />
        </FullWidth>
      </FormSection>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" loading={pending}>
          {pending
            ? 'Registering…'
            : carried
              ? 'Register member'
              : `Register and collect ${feeText}`}
        </Button>
        {carried ? (
          <p className="text-text-muted text-sm">
            Nothing will be posted as income: <Money amount={toUgx(registrationFee)} />{' '}
            was received in the previous register.
          </p>
        ) : null}
      </div>

      <p className="text-text-muted text-xs">
        Acceptance is recorded as witnessed in the branch.
      </p>
    </form>
  );
}

/** One of the two answers about the registration fee. */
function FeeModeChoice({
  label,
  description,
  selected,
  onSelect,
}: {
  readonly label: string;
  readonly description: string;
  readonly selected: boolean;
  readonly onSelect: () => void;
}) {
  return (
    <label
      className={`focus-within:outline-accent flex min-h-11 cursor-pointer items-start gap-2 rounded-md border p-2.5 focus-within:outline-2 focus-within:outline-offset-2 ${selected ? 'border-accent bg-accent-surface' : 'border-border bg-surface'}`}
    >
      <input
        className="sr-only"
        type="radio"
        name="feeModeChoice"
        checked={selected}
        onChange={onSelect}
      />
      <span className="min-w-0">
        <span
          className={`block text-sm font-semibold ${selected ? 'text-accent' : 'text-text'}`}
        >
          {label}
        </span>
        <span className="text-text-muted block text-[13px]">{description}</span>
      </span>
    </label>
  );
}

'use client';

import { useActionState, useState, type SubmitEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Banknote,
  Check,
  Coins,
  CreditCard,
  IdCard,
  Info,
  Laptop,
  UserRound,
  UsersRound,
  X,
  type LucideIcon,
} from 'lucide-react';

import { OnlineAccountFields } from '@/components/clients/online-account-fields';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field, SelectField } from '@/components/ui/field';
import { useFocusWhen } from '@/components/ui/focus-on-appear';
import { Money } from '@/components/ui/money';
import { RowLink } from '@/components/ui/row-link';
import { ROUTES } from '@/config/app';
import type { WitnessCandidate } from '@/lib/data/savings';
import { formatUgx, isUgxAmount, toUgx } from '@/lib/domain/money';
import {
  channelLabel,
  EXTERNAL_REFERENCE_LABEL,
  externalReferenceHint,
  findPaymentChannel,
  offeredChannels,
  paymentMethodLabels,
  referenceRule,
  requiresExternalReference,
  type PaymentChannel,
} from '@/lib/domain/payment';
import { CONSENT_METHOD_DESCRIPTIONS, CONSENT_METHOD_LABELS } from '@/lib/domain/savings';
import type { FieldErrors } from '@/lib/errors';
import { enrolMemberAction, type MembershipActionResult } from '@/lib/membership/actions';
import { clientLoginBlockSchema } from '@/lib/validation/client';
import { enrolMemberSchemaFor, savingsAmountSchema } from '@/lib/validation/savings';
import { parseSafely } from '@/lib/validation/validate';

const CONSENT_METHOD = 'witnessed_in_branch';
const STEPS = ['Enrolment Details', 'Review & Confirm', 'Complete'];

export function EnrolmentForm({
  clientId,
  clientName,
  clientNumber,
  clientPhone,
  registrationFee,
  policyId,
  monthlySavingsMinimum,
  savingsBlockedReason = null,
  witnesses,
  idempotencyKey,
  selectionHref = ROUTES.enrolMember,
  canCreateLogin = false,
  existingAccount = null,
  channels,
}: {
  readonly clientId: string;
  readonly clientName: string;
  readonly clientNumber: string;
  readonly clientPhone: string | null;
  readonly registrationFee: number;
  readonly policyId: string;
  readonly monthlySavingsMinimum: number;
  readonly savingsBlockedReason?: string | null;
  readonly witnesses: readonly WitnessCandidate[];
  readonly idempotencyKey: string;
  readonly selectionHref?: string;
  readonly canCreateLogin?: boolean;
  readonly existingAccount?: {
    readonly hasAccount: boolean;
    readonly hasLogin: boolean;
    readonly phone: string | null;
  } | null;
  readonly channels: readonly PaymentChannel[];
}) {
  const router = useRouter();
  const activeChannels = offeredChannels(channels);
  const [feeKey] = useState(idempotencyKey);
  const [signatureName, setSignatureName] = useState(clientName);
  const [witnessProfileId, setWitnessProfileId] = useState('');
  const [method, setMethod] = useState(activeChannels[0]?.code ?? '');
  const [reference, setReference] = useState('');
  const [depositText, setDepositText] = useState('');
  const [depositReference, setDepositReference] = useState('');
  const [notes, setNotes] = useState('');
  const [account, setAccount] = useState({
    createLogin: false,
    loginPhone: clientPhone ?? '',
    temporaryPassword: '',
  });
  const [confirming, setConfirming] = useState(false);
  const [validation, setValidation] = useState<FieldErrors>({});
  const confirmRef = useFocusWhen<HTMLDivElement>(confirming);
  const channel = findPaymentChannel(activeChannels, method);
  const hasReference = requiresExternalReference(channel);
  const deposit = savingsAmountSchema.safeParse(depositText);
  const parsedDeposit =
    savingsBlockedReason === null && deposit.success ? deposit.data : null;
  const total = registrationFee + (parsedDeposit ?? 0);
  const totalSupported = isUgxAmount(total);

  const [result, submit, pending] = useActionState<
    MembershipActionResult | undefined,
    FormData
  >(async (previous, formData) => {
    // Only confirmation calls the atomic posting action. The same fee key
    // survives editing and retries so repeated submissions cannot post again.
    if (account.createLogin) formData.set('temporaryPassword', account.temporaryPassword);
    const next = await enrolMemberAction(previous, formData);
    if (next.ok) setAccount((current) => ({ ...current, temporaryPassword: '' }));
    if (next.ok && next.membershipId !== undefined && next.loginWarning === undefined) {
      router.replace(`${ROUTES.membership}/${next.membershipId}?enrolled=1`);
    } else if (next.reviewRequired === true) {
      setConfirming(false);
    } else if (!next.ok && next.fieldErrors !== undefined) {
      setValidation(next.fieldErrors);
      setConfirming(false);
    }
    return next;
  }, undefined);

  const enrolment = {
    clientId,
    reviewedPolicyId: policyId,
    reviewedRegistrationFee: registrationFee,
    idempotencyKey: feeKey,
    consentMethod: CONSENT_METHOD,
    signatureName,
    witnessProfileId,
    paymentMethod: method,
    externalReference: hasReference ? reference : null,
    initialDeposit: savingsBlockedReason === null ? depositText : null,
    depositReference: hasReference && parsedDeposit !== null ? depositReference : null,
    notes,
  };

  function review(event: SubmitEvent<HTMLFormElement>) {
    if (confirming) return;
    event.preventDefault();
    if (result?.reviewRequired === true) return;

    const validated = parseSafely(
      enrolMemberSchemaFor(
        referenceRule(activeChannels),
        paymentMethodLabels(activeChannels),
      ),
      enrolment,
    );
    const errors: Record<string, readonly string[]> = validated.success
      ? {}
      : { ...validated.error.fieldErrors };
    if (channel === undefined)
      errors.paymentMethod = ['Select an available payment method.'];
    if (!totalSupported) errors.initialDeposit = ['The combined amount is too large.'];

    if (account.createLogin) {
      const login = parseSafely(clientLoginBlockSchema, account);
      if (!login.success) Object.assign(errors, login.error.fieldErrors);
    }

    setValidation(errors);
    if (Object.keys(errors).length === 0) setConfirming(true);
  }

  const fieldError = (name: string) => validation[name]?.[0];
  const accountStatus =
    existingAccount?.hasLogin === true
      ? 'Already Exists'
      : existingAccount?.hasAccount === true
        ? 'Setup incomplete'
        : account.createLogin
          ? 'Create on enrolment'
          : existingAccount === null
            ? 'Status unavailable'
            : 'No online account';

  return (
    <div className="@container min-w-0 space-y-3">
      <div className="grid gap-2 @min-[720px]:grid-cols-[1.2fr_1fr_1fr] @min-[720px]:gap-3">
        <Summary icon={UserRound} label="Selected Client">
          <span className="wrap-anywhere">{clientName}</span>
          <span className="bg-accent-surface text-accent rounded-md px-2 py-0.5 text-xs font-semibold">
            {clientNumber}
          </span>
        </Summary>
        <Summary icon={Coins} label="Registration Fee" tone="amber">
          <Money amount={toUgx(registrationFee)} />
        </Summary>
        <Summary
          icon={Laptop}
          label="Online Account"
          tone={existingAccount?.hasLogin === true ? 'green' : 'blue'}
        >
          <span
            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold ${existingAccount?.hasLogin === true ? 'bg-success-surface text-success' : 'bg-surface-sunken text-text-muted'}`}
          >
            {existingAccount?.hasLogin === true ? (
              <Check aria-hidden="true" className="size-3.5" />
            ) : null}
            {accountStatus}
          </span>
        </Summary>
      </div>

      <ol
        aria-label="Enrolment progress"
        className="mx-auto grid max-w-4xl grid-cols-3 gap-2 py-1 @min-[720px]:gap-5"
      >
        {STEPS.map((label, index) => {
          const current = result?.ok ? 2 : confirming ? 1 : 0;
          return (
            <li
              key={label}
              aria-current={current === index ? 'step' : undefined}
              className={`flex min-w-0 flex-col items-center gap-1.5 text-center text-xs @min-[720px]:flex-row @min-[720px]:text-left ${current === index ? 'text-accent font-bold' : 'text-text-muted'}`}
            >
              <span
                className={`flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold @min-[720px]:size-8 ${current >= index ? 'border-accent bg-accent text-accent-contrast' : 'border-border-strong bg-surface'}`}
              >
                {current > index ? (
                  <Check aria-hidden="true" className="size-4" />
                ) : (
                  index + 1
                )}
              </span>
              <span>{label}</span>
              {index === STEPS.length - 1 ? null : (
                <span
                  aria-hidden="true"
                  className="bg-border-strong ml-1 hidden h-px flex-1 @min-[720px]:block"
                />
              )}
            </li>
          );
        })}
      </ol>

      {result?.ok ? (
        <Card className="space-y-3">
          <Alert tone="success">{result.message}</Alert>
          {result.loginWarning === undefined ? null : (
            <>
              <Alert tone="warning" title="Online account setup needs attention">
                {result.loginWarning} The registration fee has been posted and the
                membership is active.
              </Alert>
              <RowLink
                href={`${ROUTES.clients}/${clientId}`}
                className="text-accent block text-sm underline underline-offset-2"
              >
                Open the client profile to finish account setup
              </RowLink>
            </>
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
      ) : (
        <form action={submit} onSubmit={review} noValidate className="space-y-3">
          {result?.ok === false ? (
            <Alert tone="danger">{result.message}</Alert>
          ) : Object.keys(validation).length === 0 ? null : (
            <Alert tone="danger">Check the highlighted fields before continuing.</Alert>
          )}

          {confirming ? (
            <Card
              ref={confirmRef}
              tabIndex={-1}
              aria-labelledby="confirm-enrol-heading"
              className="space-y-4"
            >
              {Object.entries(enrolment).map(([name, value]) =>
                value === null ? null : (
                  <input key={name} type="hidden" name={name} value={value} />
                ),
              )}
              {account.createLogin ? (
                <>
                  <input type="hidden" name="createLogin" value="on" />
                  <input type="hidden" name="loginPhone" value={account.loginPhone} />
                </>
              ) : null}

              <div>
                <h2 id="confirm-enrol-heading" className="text-lg font-bold">
                  Confirm this enrolment
                </h2>
                <p className="text-text-muted text-sm">
                  Review the acceptance and collection details before recording the
                  membership and payment.
                </p>
              </div>
              <dl className="border-border grid min-w-0 gap-3 rounded-lg border p-3 sm:grid-cols-2">
                <Confirm label="Acceptance">
                  {CONSENT_METHOD_LABELS[CONSENT_METHOD]}
                  <span className="text-text-muted block text-xs">
                    Witnessed by{' '}
                    {
                      witnesses.find((witness) => witness.profileId === witnessProfileId)
                        ?.fullName
                    }
                  </span>
                </Confirm>
                <Confirm label="Name signed as member">{signatureName}</Confirm>
                <Confirm label="Payment method">
                  {channelLabel(activeChannels, method)}
                  {hasReference ? (
                    <span className="text-text-muted block text-xs">
                      Fee reference {reference.trim().toUpperCase()}
                    </span>
                  ) : null}
                </Confirm>
                <Confirm label="Registration fee">
                  <Money amount={toUgx(registrationFee)} />
                </Confirm>
                <Confirm label="First savings deposit">
                  {parsedDeposit === null ? (
                    'No deposit today'
                  ) : (
                    <Money amount={toUgx(parsedDeposit)} />
                  )}
                  {hasReference && parsedDeposit !== null ? (
                    <span className="text-text-muted block text-xs">
                      Deposit reference {depositReference.trim().toUpperCase()}
                    </span>
                  ) : null}
                </Confirm>
                <Confirm label="Online account">
                  {account.createLogin ? (
                    <>
                      Sign-in phone {account.loginPhone.trim()}
                      <span className="text-text-muted block text-xs">
                        The member changes the temporary password at first sign-in.
                      </span>
                    </>
                  ) : (
                    accountStatus
                  )}
                </Confirm>
                {notes.trim() === '' ? null : (
                  <Confirm label="Note">{notes.trim()}</Confirm>
                )}
              </dl>
              <CollectionTotal
                registrationFee={registrationFee}
                deposit={parsedDeposit}
              />
              <div className="flex flex-wrap gap-2">
                <Button type="submit" loading={pending}>
                  {pending
                    ? 'Enrolling…'
                    : `Enrol and collect ${formatUgx(toUgx(total))}`}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={pending}
                  onClick={() => setConfirming(false)}
                >
                  Edit details
                </Button>
                {pending ? null : <CancelLink href={selectionHref} />}
              </div>
            </Card>
          ) : (
            <Card className="space-y-3 p-3 sm:p-4">
              <SectionHeading
                id="enrolment-details"
                icon={IdCard}
                title="Membership Enrolment Details"
                description="Record how the member accepted the terms and how they paid."
                main
              />
              <div className="grid min-w-0 gap-3 @min-[720px]:grid-cols-2">
                <section
                  aria-labelledby="enrolment-witness"
                  className="border-border bg-surface-sunken/35 min-w-0 space-y-3 rounded-lg border p-3"
                >
                  <SectionHeading
                    id="enrolment-witness"
                    icon={UsersRound}
                    title="Witness Information"
                    description={CONSENT_METHOD_DESCRIPTIONS[CONSENT_METHOD]}
                  />
                  <div className="border-info/25 bg-info-surface text-info flex items-start gap-2 rounded-md border p-2.5 text-xs leading-snug">
                    <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                    <p>
                      To use a one-time code, signed document or portal confirmation, take
                      the application first and record the evidence against the pending
                      membership.
                    </p>
                  </div>
                  <Field
                    label="Name signed as member"
                    name="signatureName"
                    autoComplete="off"
                    required
                    value={signatureName}
                    onChange={(event) => setSignatureName(event.target.value)}
                    error={fieldError('signatureName')}
                    hint="Use the name the member signed with. This starts with the name on their client record."
                  />
                  <SelectField
                    label="Who witnessed it?"
                    name="witnessProfileId"
                    required
                    value={witnessProfileId}
                    onChange={(event) => setWitnessProfileId(event.target.value)}
                    options={witnesses.map((witness) => ({
                      value: witness.profileId,
                      label: witness.fullName,
                    }))}
                    placeholder="Choose a member of staff…"
                    error={fieldError('witnessProfileId')}
                    hint="Choose another active staff member who saw the member accept the terms."
                  />
                </section>
                <section
                  aria-labelledby="enrolment-payment"
                  className="border-border bg-surface-sunken/35 min-w-0 space-y-3 rounded-lg border p-3"
                >
                  <SectionHeading
                    id="enrolment-payment"
                    icon={CreditCard}
                    title="Payment Method"
                    description="How was the registration fee paid?"
                  />
                  <fieldset className="min-w-0">
                    <legend className="sr-only">Payment method</legend>
                    {activeChannels.length === 0 ? (
                      <Alert tone="warning">There are no active payment methods.</Alert>
                    ) : (
                      <div className="grid grid-cols-2 gap-1.5 @min-[880px]:grid-cols-4">
                        {activeChannels.map((candidate) => {
                          const Icon = requiresExternalReference(candidate)
                            ? CreditCard
                            : Banknote;
                          const selected = method === candidate.code;
                          return (
                            <label
                              key={candidate.code}
                              className={`focus-within:outline-accent flex min-h-11 min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-md border px-1.5 py-1 text-xs leading-tight font-semibold focus-within:outline-2 focus-within:outline-offset-2 @min-[880px]:text-[11px] ${selected ? 'border-accent bg-accent-surface text-accent' : 'border-border bg-surface'}`}
                            >
                              <input
                                className="sr-only"
                                type="radio"
                                name="paymentMethod"
                                value={candidate.code}
                                checked={selected}
                                onChange={() => {
                                  setMethod(candidate.code);
                                  setReference('');
                                  setDepositReference('');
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
                  {hasReference ? (
                    <Field
                      label={`${EXTERNAL_REFERENCE_LABEL} for the fee`}
                      name="externalReference"
                      autoComplete="off"
                      autoCapitalize="characters"
                      required
                      value={reference}
                      onChange={(event) => setReference(event.target.value)}
                      error={fieldError('externalReference')}
                      hint={externalReferenceHint(channel)}
                    />
                  ) : channel === undefined ? null : (
                    <p className="text-text-muted text-xs">
                      Use the receipt number to reference this payment.
                    </p>
                  )}

                  {savingsBlockedReason !== null ? (
                    <p className="text-text-muted text-xs">
                      First savings deposit unavailable. {savingsBlockedReason}
                    </p>
                  ) : (
                    <Field
                      label="First savings deposit (optional)"
                      name="initialDeposit"
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder="Enter amount (UGX)"
                      value={depositText}
                      onChange={(event) => setDepositText(event.target.value)}
                      error={fieldError('initialDeposit')}
                      hint={`Monthly savings minimum under the current policy: ${formatUgx(toUgx(monthlySavingsMinimum))}.`}
                    />
                  )}
                  {parsedDeposit !== null && hasReference ? (
                    <Field
                      label="Transaction reference for the deposit"
                      name="depositReference"
                      autoComplete="off"
                      autoCapitalize="characters"
                      required
                      value={depositReference}
                      onChange={(event) => setDepositReference(event.target.value)}
                      error={fieldError('depositReference')}
                      hint="Enter the reference for the separate savings payment."
                    />
                  ) : null}
                  <Field
                    label="Note (optional)"
                    name="notes"
                    autoComplete="off"
                    placeholder="Add a note about this enrolment"
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                    error={fieldError('notes')}
                  />
                  <CollectionTotal
                    registrationFee={registrationFee}
                    deposit={parsedDeposit}
                  />
                </section>
              </div>

              {existingAccount?.hasLogin === true ? (
                <Alert className="py-2.5 sm:py-3">
                  <div className="flex items-start gap-2.5">
                    <Info
                      aria-hidden="true"
                      className="text-info mt-0.5 size-5 shrink-0"
                    />
                    <div>
                      <p className="font-bold">
                        This customer already has an online account
                      </p>
                      <p className="mt-0.5">
                        They sign in with{' '}
                        {existingAccount.phone ?? 'their registered phone number'} and
                        their existing password. Their membership and savings will appear
                        in that same account.
                      </p>
                    </div>
                  </div>
                </Alert>
              ) : existingAccount?.hasAccount === true ? (
                <Alert tone="warning" title="Online account setup is incomplete">
                  The customer has no password yet. Finish setting up their account from
                  their client profile.
                </Alert>
              ) : canCreateLogin ? (
                <OnlineAccountFields
                  values={account}
                  onChange={(changes) =>
                    setAccount((current) => ({ ...current, ...changes }))
                  }
                  fieldError={fieldError}
                  disabled={pending}
                  fallbackPhone={clientPhone ?? undefined}
                  description="Optional. An online account lets the member check their savings, loan repayments and membership details."
                />
              ) : null}
              <div className="flex flex-wrap gap-2">
                {result?.reviewRequired === true ? (
                  <Button onClick={() => window.location.reload()}>
                    Reload current policy
                  </Button>
                ) : (
                  <Button type="submit" disabled={channel === undefined}>
                    <ArrowRight aria-hidden="true" /> Continue
                  </Button>
                )}
                <CancelLink href={selectionHref} />
              </div>
            </Card>
          )}
        </form>
      )}
    </div>
  );
}

function Summary({
  icon: Icon,
  label,
  tone = 'blue',
  children,
}: {
  readonly icon: LucideIcon;
  readonly label: string;
  readonly tone?: 'blue' | 'amber' | 'green';
  readonly children: ReactNode;
}) {
  const iconTone = {
    blue: 'bg-accent-surface text-accent',
    amber: 'bg-warning-surface text-warning',
    green: 'bg-success-surface text-success',
  }[tone];
  return (
    <div className="border-border bg-surface flex min-w-0 items-center gap-3 rounded-lg border px-3 py-2.5 shadow-xs">
      <span
        className={`flex size-10 shrink-0 items-center justify-center rounded-lg ${iconTone}`}
      >
        <Icon aria-hidden="true" className="size-6" />
      </span>
      <dl className="min-w-0">
        <dt className="text-text-muted text-xs font-medium">{label}</dt>
        <dd className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-base leading-tight font-bold">
          {children}
        </dd>
      </dl>
    </div>
  );
}

function SectionHeading({
  id,
  icon: Icon,
  title,
  description,
  main = false,
}: {
  readonly id: string;
  readonly icon: LucideIcon;
  readonly title: string;
  readonly description: string;
  readonly main?: boolean;
}) {
  const Heading = main ? 'h2' : 'h3';
  return (
    <div className="flex min-w-0 items-start gap-2.5">
      <span className="bg-accent-surface text-accent flex size-9 shrink-0 items-center justify-center rounded-lg">
        <Icon aria-hidden="true" className="size-5" />
      </span>
      <div className="min-w-0">
        <Heading
          id={id}
          className={`leading-tight font-bold ${main ? 'text-lg' : 'text-sm'}`}
        >
          {title}
        </Heading>
        <p className="text-text-muted mt-0.5 text-xs leading-snug">{description}</p>
      </div>
    </div>
  );
}

function CollectionTotal({
  registrationFee,
  deposit,
}: {
  readonly registrationFee: number;
  readonly deposit: number | null;
}) {
  const total = registrationFee + (deposit ?? 0);
  return (
    <div className="border-warning/20 bg-warning-surface text-warning flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-3 py-2.5">
      <Coins aria-hidden="true" className="size-5 shrink-0" />
      <div className="min-w-0 grow">
        <p className="text-text text-sm font-bold">Total to Collect</p>
        <p className="text-text text-xs">
          <Money amount={toUgx(registrationFee)} /> registration fee
          {deposit === null ? null : (
            <>
              {' '}
              + <Money amount={toUgx(deposit)} /> savings
            </>
          )}
        </p>
      </div>
      <output aria-label="Total to collect" className="text-base font-bold tabular-nums">
        {isUgxAmount(total) ? <Money amount={total} /> : 'Amount out of range'}
      </output>
    </div>
  );
}

function CancelLink({ href }: { readonly href: string }) {
  return (
    <RowLink
      href={href}
      className="border-border-strong bg-surface hover:bg-surface-hover inline-flex min-h-11 items-center justify-center gap-2 rounded-md border px-4 text-sm font-medium md:min-h-9"
    >
      <X aria-hidden="true" className="size-4" /> Cancel
    </RowLink>
  );
}

function Confirm({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-text-muted text-xs">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium wrap-anywhere">{children}</dd>
    </div>
  );
}

'use client';

import { useActionState, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field, SelectField } from '@/components/ui/field';
import { useFormValues } from '@/components/ui/form-values';
import { Label } from '@/components/ui/label';
import {
  activateAgencyProviderAction,
  approveAgencyProviderTermsAction,
  deactivateAgencyProviderAction,
  registerAgencyAgentAccountAction,
  registerAgencyProviderAction,
  reviseAgencyProviderTermsAction,
  setAgencyFloatFacilityAction,
  setServiceThresholdAction,
  type AgencyActionResult,
} from '@/lib/agency/actions';

/**
 * The parts of the provisioning workflow that have to run in the browser.
 *
 * ## Why this file is only forms
 *
 * Every heading, every explanatory panel, the readiness table and the list of
 * registered agent accounts are Server Components in
 * `provider-provisioning.tsx` and ship no JavaScript.
 * `tests/integration/bundle.test.ts` caps the total of every chunk the
 * application has, and the first version of this screen put all 942 lines
 * behind `'use client'` — prose, tables and all — for 10 KB gzipped.
 *
 * ## Why the options arrive as strings
 *
 * Each select used to describe its own choices: the terms-approval form
 * computed "1.50% of the amount" or "reports its own commission" per
 * provider, in the browser. That describing is now done on the server and
 * arrives as `{ id, label }`, which takes the unique sentences out of this
 * chunk and leaves the forms as forms. It also means the words a reader sees
 * are rendered in the same place as every other word on the screen.
 */

const SELECT =
  'border-border bg-surface focus-visible:ring-brand mt-1 h-11 w-full min-w-0 rounded-lg border px-3 text-sm focus-visible:ring-2 focus-visible:outline-none';

/** One choice in a select: what to submit, and what to read. */
export interface FormOption {
  readonly id: string;
  readonly label: string;
}

/** A category to register against, and the account its commission lands in. */
export interface CategoryOption extends FormOption {
  readonly income: string;
}

function Result({ result }: { readonly result: AgencyActionResult | undefined }) {
  if (result?.message === undefined) return null;
  return (
    <Alert tone={result.ok ? 'success' : 'danger'} className="mb-3">
      {result.message}
    </Alert>
  );
}

function Chooser({
  id,
  name,
  label,
  placeholder,
  options,
}: {
  readonly id: string;
  readonly name: string;
  readonly label: string;
  readonly placeholder: string;
  readonly options: readonly FormOption[];
}) {
  return (
    <div className="min-w-0 sm:col-span-2">
      <Label htmlFor={id}>{label}</Label>
      <select id={id} name={name} required className={SELECT} defaultValue="">
        <option value="">{placeholder}</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 1. Registration
// ---------------------------------------------------------------------------

/** Everything the registration form collects, as the controls hold it. */
interface ProviderFormValues {
  code: string;
  name: string;
  category: string;
  floatModel: 'provider_float' | 'cash_payable';
  commissionModel: string;
  commissionSource: 'configured' | 'reported';
  commissionRateBps: string;
  commissionFixed: string;
  termsReference: string;
}

export function RegisterProviderForm({
  categories,
  floatModels,
  commissionModels,
  commissionSources,
}: {
  readonly categories: readonly CategoryOption[];
  readonly floatModels: readonly FormOption[];
  readonly commissionModels: readonly FormOption[];
  readonly commissionSources: readonly FormOption[];
}) {
  const [result, submit, pending] = useActionState<
    AgencyActionResult | undefined,
    FormData
  >(registerAgencyProviderAction, undefined);

  // Held outside the DOM, and the selects restored after React empties the
  // form, for the reasons `useFormValues` sets out. A provider registration
  // carries a signed agreement's reference and its commission terms; losing
  // those to a typo in the short code is the same insult the capital screen
  // was delivering.
  const { values, set, formRef } = useFormValues<ProviderFormValues>(
    {
      code: '',
      name: '',
      // No fallback code. The select is populated from the registry, so with
      // no category on it there is nothing to default to — and naming one
      // here would have the form submit a code the register may not hold.
      category: categories[0]?.id ?? '',
      floatModel: 'provider_float',
      commissionModel: 'deferred',
      commissionSource: 'configured',
      commissionRateBps: '',
      commissionFixed: '',
      termsReference: '',
    },
    result,
  );

  // What the server said about each field. The form used to discard this and
  // show only the banner, so a refusal over a commission rate named no field
  // and marked none — on a screen whose rate control is not even rendered
  // when the provider reports its own commission.
  const errors = result?.fieldErrors ?? {};
  const errorFor = (name: keyof ProviderFormValues): string | undefined =>
    errors[name]?.[0];

  const income = categories.find((c) => c.id === values.category)?.income ?? '4590';

  return (
    <>
      <Result result={result} />

      <form ref={formRef} action={submit} className="grid min-w-0 gap-4 sm:grid-cols-2">
        <Field
          label="Short code"
          name="code"
          required
          hint="2 to 32 letters, digits or underscores — EQUITY, CENTENARY. Cannot be changed later."
          value={values.code}
          error={errorFor('code')}
          onChange={(event) => {
            set('code', event.target.value);
          }}
        />
        <Field
          label="Name"
          name="name"
          required
          value={values.name}
          error={errorFor('name')}
          onChange={(event) => {
            set('name', event.target.value);
          }}
        />

        <SelectField
          label="Category"
          name="category"
          required
          hint={
            <>
              The category decides the ledger accounts: commission will be recognised in{' '}
              <span className="font-mono">{income}</span>.
            </>
          }
          value={values.category}
          error={errorFor('category')}
          onChange={(event) => {
            set('category', event.target.value);
          }}
          options={categories.map((option) => ({
            value: option.id,
            label: option.label,
          }))}
        />

        <SelectField
          label="Where the money sits"
          name="floatModel"
          required
          value={values.floatModel}
          error={errorFor('floatModel')}
          onChange={(event) => {
            set(
              'floatModel',
              event.target.value === 'cash_payable' ? 'cash_payable' : 'provider_float',
            );
          }}
          options={floatModels.map((option) => ({
            value: option.id,
            label: option.label,
          }))}
        />

        <SelectField
          label="Commission is recognised"
          name="commissionModel"
          required
          value={values.commissionModel}
          error={errorFor('commissionModel')}
          onChange={(event) => {
            set('commissionModel', event.target.value);
          }}
          options={commissionModels.map((option) => ({
            value: option.id,
            label: option.label,
          }))}
        />

        <SelectField
          label="And it is computed"
          name="commissionSource"
          required
          value={values.commissionSource}
          error={errorFor('commissionSource')}
          onChange={(event) => {
            set(
              'commissionSource',
              event.target.value === 'reported' ? 'reported' : 'configured',
            );
          }}
          options={commissionSources.map((option) => ({
            value: option.id,
            label: option.label,
          }))}
        />

        {values.commissionSource === 'configured' ? (
          <>
            <Field
              label="Rate"
              name="commissionRateBps"
              inputMode="numeric"
              hint="In basis points: 150 is 1.5%. Leave blank for a flat fee instead."
              value={values.commissionRateBps}
              error={errorFor('commissionRateBps')}
              onChange={(event) => {
                set('commissionRateBps', event.target.value);
              }}
            />
            <Field
              label="Or a flat amount a transaction"
              name="commissionFixed"
              inputMode="numeric"
              value={values.commissionFixed}
              error={errorFor('commissionFixed')}
              onChange={(event) => {
                set('commissionFixed', event.target.value);
              }}
            />
          </>
        ) : null}

        <div className="sm:col-span-2">
          <Field
            label="Agreement reference"
            name="termsReference"
            hint="How to find the signed agreement. Required before the terms can be approved."
            value={values.termsReference}
            error={errorFor('termsReference')}
            onChange={(event) => {
              set('termsReference', event.target.value);
            }}
          />
        </div>

        <div className="sm:col-span-2">
          <Button type="submit" disabled={pending}>
            {pending ? 'Registering…' : 'Register provider'}
          </Button>
        </div>
      </form>
    </>
  );
}

// ---------------------------------------------------------------------------
// 1b. Correcting the proposed terms, before anybody approves them
//
// Decision C: "Authorized users must be able to configure and revise provider
// terms without developer intervention." `reviseAgencyProviderTermsAction`
// has existed, parsed correctly and authorized correctly since the operational
// tasks, and until Phase 6 nothing in the application called it. A commission
// rate typed wrongly could only be corrected by a hand-written migration.
//
// ## Why this is a separate form from registration
//
// Because it is a different act on a different row. Registration mints a
// provider; this one amends a proposal nobody has acted on. The database draws
// the same line and enforces it: `revise_agency_provider_terms()` refuses a
// provider whose terms are approved, outright, with a sentence saying that
// amending a live partner's commission is a re-negotiation rather than an
// edit. So this form offers provisional providers only, and the server offers
// them — the list arrives as labels already describing each provider's current
// terms.
//
// ## Why clearing a rate is a checkbox and not an empty field
//
// The RPC reads NULL as "leave this alone", which is what lets a revision
// change the model without restating the rate. An empty text input is
// therefore indistinguishable from an untouched one, and "set the flat fee and
// clear the percentage" has to be sayable. `p_clear_rate` and `p_clear_fixed`
// are that sentence, and these two checkboxes are them.
//
// ## What it cannot do
//
// Nothing here reaches a posted transaction. `agency_transactions` carries
// `commission_rate_bps_applied` and `commission_fixed_applied` — the terms in
// force are snapshotted onto the transaction when it posts — so a revision
// cannot alter commission already earned. That is the constraint Decision C
// attaches, and it is structural rather than something this form has to
// remember.
// ---------------------------------------------------------------------------

interface TermsRevisionValues {
  providerId: string;
  commissionModel: string;
  commissionSource: string;
  commissionRateBps: string;
  commissionFixed: string;
  termsReference: string;
  clearRate: boolean;
  clearFixed: boolean;
}

export function ReviseTermsForm({
  options,
  commissionModels,
  commissionSources,
}: {
  readonly options: readonly FormOption[];
  readonly commissionModels: readonly FormOption[];
  readonly commissionSources: readonly FormOption[];
}) {
  const [result, submit, pending] = useActionState<
    AgencyActionResult | undefined,
    FormData
  >(reviseAgencyProviderTermsAction, undefined);

  const { values, set, formRef } = useFormValues<TermsRevisionValues>(
    {
      providerId: '',
      commissionModel: '',
      commissionSource: '',
      commissionRateBps: '',
      commissionFixed: '',
      termsReference: '',
      clearRate: false,
      clearFixed: false,
    },
    result,
  );

  const errors = result?.fieldErrors ?? {};
  const errorFor = (name: keyof TermsRevisionValues): string | undefined =>
    errors[name]?.[0];

  // "Leave as it is" is a real choice here and the first one, because a
  // partial revision is the normal case: correcting a rate should not make
  // somebody restate when commission is recognised.
  const keep = { value: '', label: 'Leave as it is' };

  return (
    <>
      <Result result={result} />

      <form ref={formRef} action={submit} className="grid min-w-0 gap-4 sm:grid-cols-2">
        {/*
          Controlled, and not the uncontrolled `Chooser` the other panels use,
          because this form keeps its answers in `useFormValues` — and that
          hook writes every value it holds back into the form's selects after
          each render, so that a refusal does not silently empty the pickers.

          An uncontrolled picker here is therefore worse than useless: its
          name is a key of the state, the state's value for it is never set by
          choosing an option, and the first keystroke in any other field
          re-runs the write-back and puts the picker back on "Choose a
          provider". The form then fails its own `required` check on submit,
          which a browser reports as a tooltip on a control nobody touched —
          so the button appears to do nothing at all.
        */}
        <div className="min-w-0 sm:col-span-2">
          <SelectField
            label="Provider whose terms to revise"
            name="providerId"
            required
            placeholder="Choose a provider awaiting approval"
            value={values.providerId}
            error={errorFor('providerId')}
            onChange={(event) => {
              set('providerId', event.target.value);
            }}
            options={options.map((option) => ({ value: option.id, label: option.label }))}
          />
        </div>

        <SelectField
          label="Commission is recognised"
          name="commissionModel"
          value={values.commissionModel}
          error={errorFor('commissionModel')}
          onChange={(event) => {
            set('commissionModel', event.target.value);
          }}
          options={[
            keep,
            ...commissionModels.map((o) => ({ value: o.id, label: o.label })),
          ]}
        />

        <SelectField
          label="And it is computed"
          name="commissionSource"
          value={values.commissionSource}
          error={errorFor('commissionSource')}
          onChange={(event) => {
            set('commissionSource', event.target.value);
          }}
          options={[
            keep,
            ...commissionSources.map((o) => ({ value: o.id, label: o.label })),
          ]}
        />

        <Field
          label="Rate"
          name="commissionRateBps"
          inputMode="numeric"
          hint="In basis points: 150 is 1.5%. Leave blank to keep the rate it has."
          value={values.commissionRateBps}
          error={errorFor('commissionRateBps')}
          onChange={(event) => {
            set('commissionRateBps', event.target.value);
          }}
        />

        <Field
          label="Or a flat amount a transaction"
          name="commissionFixed"
          inputMode="numeric"
          hint="Leave blank to keep the fee it has."
          value={values.commissionFixed}
          error={errorFor('commissionFixed')}
          onChange={(event) => {
            set('commissionFixed', event.target.value);
          }}
        />

        <div className="sm:col-span-2">
          <Field
            label="Agreement reference"
            name="termsReference"
            hint="Where the signed agreement is. Leave blank to keep the reference it has."
            value={values.termsReference}
            error={errorFor('termsReference')}
            onChange={(event) => {
              set('termsReference', event.target.value);
            }}
          />
        </div>

        {/*
          Submitted as the literal strings the schema accepts, because an
          unchecked checkbox submits nothing at all and `p_clear_rate` has to
          be able to say false as well as true.
        */}
        <input
          type="hidden"
          name="clearRate"
          value={values.clearRate ? 'true' : 'false'}
        />
        <input
          type="hidden"
          name="clearFixed"
          value={values.clearFixed ? 'true' : 'false'}
        />

        <div className="min-w-0 space-y-2 sm:col-span-2">
          <div className="flex items-start gap-2">
            <input
              id="revise-terms-clear-rate"
              type="checkbox"
              className="border-border text-brand focus-visible:ring-brand mt-0.5 size-4 rounded border focus-visible:ring-2"
              checked={values.clearRate}
              onChange={(event) => {
                set('clearRate', event.target.checked);
              }}
            />
            <Label htmlFor="revise-terms-clear-rate" className="text-xs font-normal">
              Clear the percentage rate. Needed when the partner moves to a flat fee, or
              to reporting its own commission.
            </Label>
          </div>
          <div className="flex items-start gap-2">
            <input
              id="revise-terms-clear-fixed"
              type="checkbox"
              className="border-border text-brand focus-visible:ring-brand mt-0.5 size-4 rounded border focus-visible:ring-2"
              checked={values.clearFixed}
              onChange={(event) => {
                set('clearFixed', event.target.checked);
              }}
            />
            <Label htmlFor="revise-terms-clear-fixed" className="text-xs font-normal">
              Clear the flat fee.
            </Label>
          </div>
        </div>

        <div className="sm:col-span-2">
          <Button type="submit" disabled={pending}>
            {pending ? 'Revising…' : 'Revise proposed terms'}
          </Button>
        </div>
      </form>
    </>
  );
}

// ---------------------------------------------------------------------------
// 2. Approving the commercial terms
// ---------------------------------------------------------------------------

export function ApproveTermsForm({
  options,
}: {
  readonly options: readonly FormOption[];
}) {
  const [result, submit, pending] = useActionState<
    AgencyActionResult | undefined,
    FormData
  >(approveAgencyProviderTermsAction, undefined);

  return (
    <>
      <Result result={result} />
      <form action={submit} className="grid min-w-0 gap-4 sm:grid-cols-2">
        <Chooser
          id="approve-provider"
          name="providerId"
          label="Provider whose terms to approve"
          placeholder="Choose a provider awaiting approval…"
          options={options}
        />
        <Field
          label="Agreement reference"
          name="termsReference"
          required
          hint="The contract or agreement number you checked the terms against."
        />
        <Field
          label="What you checked"
          name="note"
          hint="Kept on the record, for whoever reads this in a year."
        />
        <div className="sm:col-span-2">
          <Button type="submit" disabled={pending}>
            {pending ? 'Approving…' : 'Approve terms'}
          </Button>
        </div>
      </form>
    </>
  );
}

// ---------------------------------------------------------------------------
// 3. The float facility
// ---------------------------------------------------------------------------

export function FacilityForm({ options }: { readonly options: readonly FormOption[] }) {
  const [result, submit, pending] = useActionState<
    AgencyActionResult | undefined,
    FormData
  >(setAgencyFloatFacilityAction, undefined);

  return (
    <>
      <Result result={result} />
      <form action={submit} className="grid min-w-0 gap-4 sm:grid-cols-2">
        <Chooser
          id="facility-provider"
          name="providerId"
          label="Provider to approve a facility for"
          placeholder="Choose a provider…"
          options={options}
        />
        <Field
          label="Facility"
          name="limit"
          inputMode="numeric"
          required
          hint="Whole shillings. It cannot be set below the float already held."
        />
        <Field
          label="Granted under"
          name="reference"
          required
          hint="The facility letter or agreement. POLYTOS does not hold it, so the record has to say where it is."
        />
        <div className="sm:col-span-2">
          <Field label="Note" name="note" />
        </div>
        <div className="sm:col-span-2">
          <Button type="submit" disabled={pending}>
            {pending ? 'Approving…' : 'Approve facility'}
          </Button>
        </div>
      </form>
    </>
  );
}

// ---------------------------------------------------------------------------
// 4. Agent accounts
// ---------------------------------------------------------------------------

export function AgentAccountForm({
  providers,
  branches,
}: {
  readonly providers: readonly (FormOption & { readonly holdsFloat: boolean })[];
  readonly branches: readonly FormOption[];
}) {
  const [result, submit, pending] = useActionState<
    AgencyActionResult | undefined,
    FormData
  >(registerAgencyAgentAccountAction, undefined);

  const [providerId, setProviderId] = useState('');
  const chosen = providers.find((p) => p.id === providerId) ?? null;
  const holdsFloat = chosen === null || chosen.holdsFloat;

  return (
    <>
      <Result result={result} />
      <form action={submit} className="grid min-w-0 gap-4 sm:grid-cols-2">
        <div className="min-w-0">
          <Label htmlFor="agent-provider">Provider for this agent account</Label>
          <select
            id="agent-provider"
            name="providerId"
            required
            className={SELECT}
            value={providerId}
            onChange={(event) => {
              setProviderId(event.target.value);
            }}
          >
            <option value="">Choose a provider…</option>
            {providers.map((provider) => (
              <option key={provider.id} value={provider.id}>
                {provider.label}
              </option>
            ))}
          </select>
        </div>

        <div className="min-w-0">
          <Label htmlFor="agent-branch">Location</Label>
          <select
            id="agent-branch"
            name="branchId"
            required
            className={SELECT}
            defaultValue={branches[0]?.id ?? ''}
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>
        </div>

        <Field
          label="Account name"
          name="tillName"
          required
          hint="Lower case letters, digits, hyphens or underscores: main, gate1. Cannot be renamed."
        />
        <Field label="Label" name="label" hint="What staff call it." />

        <Field
          label="Agent identifier"
          name="agentCode"
          hint="The identifier the partner issued for this outlet."
        />
        <Field
          label="The partner’s account number"
          name="bankAccountNumber"
          required={!holdsFloat}
          hint={
            holdsFloat
              ? 'Optional where the account holds float: it already has a float account of its own.'
              : 'Required: this partner advances no float, so the account number is the only record of where the money is owed.'
          }
        />

        <Field
          label="Line number"
          name="lineMsisdn"
          hint="A mobile money line, as +256XXXXXXXXX. Leave blank for a bank counter."
        />
        <Field label="Opened on" name="openedOn" type="date" />

        <div className="sm:col-span-2">
          <Field label="Notes" name="notes" />
        </div>

        <div className="sm:col-span-2">
          <Button type="submit" disabled={pending}>
            {pending ? 'Registering…' : 'Register agent account'}
          </Button>
        </div>
      </form>
    </>
  );
}

// ---------------------------------------------------------------------------
// 5. The approval threshold
// ---------------------------------------------------------------------------

export function ThresholdForm({ options }: { readonly options: readonly FormOption[] }) {
  const [result, submit, pending] = useActionState<
    AgencyActionResult | undefined,
    FormData
  >(setServiceThresholdAction, undefined);

  return (
    <>
      <Result result={result} />
      <form action={submit} className="grid min-w-0 gap-4 sm:grid-cols-2">
        <Chooser
          id="threshold-type"
          name="transactionTypeId"
          label="Service"
          placeholder="Choose a service…"
          options={options}
        />
        <Field
          label="Second approval above"
          name="requiresApprovalAbove"
          inputMode="numeric"
          required
          hint="Whole shillings, below the service’s own ceiling."
        />
        <Field label="Because" name="reason" />
        <div className="sm:col-span-2">
          <Button type="submit" disabled={pending}>
            {pending ? 'Setting…' : 'Set threshold'}
          </Button>
        </div>
      </form>
    </>
  );
}

// ---------------------------------------------------------------------------
// 6. Going live, and coming back out
// ---------------------------------------------------------------------------

export function ActivateForm({ options }: { readonly options: readonly FormOption[] }) {
  const [result, submit, pending] = useActionState<
    AgencyActionResult | undefined,
    FormData
  >(activateAgencyProviderAction, undefined);

  return (
    <>
      <Result result={result} />
      <form action={submit} className="grid min-w-0 gap-4 sm:grid-cols-2">
        <Chooser
          id="activate-provider"
          name="providerId"
          label="Provider to make live"
          placeholder="Choose a provider…"
          options={options}
        />
        <Field
          label="Authorized under"
          name="authorizationReference"
          required
          hint="A board minute, a signed authority, a dated instruction. “Somebody switched it on” is not an authorization."
        />
        <Field label="Note" name="note" />
        <div className="sm:col-span-2">
          <Button type="submit" disabled={pending}>
            {pending ? 'Authorizing…' : 'Make live'}
          </Button>
        </div>
      </form>
    </>
  );
}

export function DeactivateForm({ options }: { readonly options: readonly FormOption[] }) {
  const [result, submit, pending] = useActionState<
    AgencyActionResult | undefined,
    FormData
  >(deactivateAgencyProviderAction, undefined);

  return (
    <>
      <Result result={result} />
      <form action={submit} className="grid min-w-0 gap-4 sm:grid-cols-2">
        <Chooser
          id="deactivate-provider"
          name="providerId"
          label="Take out of service"
          placeholder="Choose a live provider…"
          options={options}
        />
        <div className="sm:col-span-2">
          <Field label="Because" name="reason" required />
        </div>
        <div className="sm:col-span-2">
          <Button type="submit" variant="secondary" disabled={pending}>
            {pending ? 'Working…' : 'Take out of service'}
          </Button>
        </div>
      </form>
    </>
  );
}

'use client';

import { useActionState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { useFormValues } from '@/components/ui/form-values';
import { Label } from '@/components/ui/label';
import { FormSection, FullWidth } from './form-section';
import { OnlineAccountFields } from './online-account-fields';
import { passwordFeedback, passwordRequirementsMet } from '@/lib/auth/password-feedback';
import { SelectField } from './select-field';
import { createClientAndRedirect } from '@/lib/clients/actions';
import { updateClientAction } from '@/lib/clients/actions';
import { SEXES, SEX_LABELS, describeMissingDetails } from '@/lib/domain/client';
import {
  ALLOWED_DOCUMENT_MIME_TYPES,
  ALLOWED_PHOTO_MIME_TYPES,
} from '@/lib/validation/client';
import type { ClientDetail } from '@/lib/data/clients';
import type { PossibleDuplicate } from '@/lib/clients/actions';
import type { ActionResult } from '@/lib/auth/actions';
import type { ClientActionResult } from '@/lib/clients/actions';

const SEX_OPTIONS = [
  { value: '', label: 'Select…' },
  ...SEXES.map((sex) => ({ value: sex, label: SEX_LABELS[sex] })),
];

/** Every answer the form collects, as the controls hold it. */
interface ClientFormValues {
  fullName: string;
  sex: string;
  dateOfBirth: string;
  phone: string;
  alternativePhone: string;
  nin: string;
  villageArea: string;
  district: string;
  occupation: string;
  businessType: string;
  notes: string;
  /** Phase 3 §3. The optional online account, on registration only. */
  createLogin: boolean;
  loginPhone: string;
  temporaryPassword: string;
  /**
   * F6. The officer's statement that the records the register already holds
   * are a different person. Not a field of the client: a judgement recorded on
   * the submission that overrides the duplicate question.
   */
  confirmNotDuplicate: boolean;
}

/**
 * Register or edit a client.
 *
 * One component for both, because the fields and their validation are the
 * same and keeping two copies in step by hand is how they drift. The
 * differences are explicit: an edit has no file inputs (documents are replaced
 * from the client's page, under a different capability) and no NIN field
 * unless the viewer may read one.
 *
 * `noValidate` is deliberate. The browser's own validation bubbles cannot be
 * styled, are not announced consistently by screen readers, and would show a
 * message that disagrees with the server's. The server's messages are the
 * only ones shown.
 *
 * ## Why every control is held in state
 *
 * Polytos Phase 2. These were uncontrolled inputs with `defaultValue`, and a
 * Server Action form empties its DOM controls the moment the action answers —
 * so a refusal returned an empty form. The screen marked the field it was
 * unhappy with, correctly, and then threw away the other ten answers, which
 * meant the operator was told to correct one field and handed nothing to
 * correct. On a twelve-field registration form taken from paper, that is the
 * difference between a correction and a re-entry.
 *
 * Found by a browser test, not by reading this file: there is nothing visibly
 * wrong with `defaultValue`, and the behaviour only appears when a real
 * submission is really refused. `tests/e2e/specs/phase2-secretary-registration.write.spec.ts`
 * is what fails if it comes back.
 *
 * `useFormValues` is the hook the capital register already used for this, and
 * its own documentation sets out the second half of the problem — that a
 * `<select>` needs writing back through `formRef` because React's reset moves
 * it to its first option without changing the prop the reconciler compares.
 *
 * Grouped into sections because a single twelve-field column on a phone is a
 * scroll with no landmarks. The groups match how the business's paper form is
 * laid out, so somebody copying from paper reads down the page in order.
 */
/** F6. Why a record came back, in the words an officer reads. */
const DUPLICATE_REASONS: Readonly<Record<PossibleDuplicate['matchReason'], string>> = {
  nin: 'Holds the same National Identification Number.',
  phone: 'Holds the same telephone number.',
  name: 'Has a very similar name.',
};

export function ClientForm({
  client,
  canRecordNin,
  canUploadDocuments,
  canCreateLogin = false,
}: {
  /** Absent when registering. */
  readonly client?: ClientDetail;
  readonly canRecordNin: boolean;
  readonly canUploadDocuments: boolean;
  /**
   * Phase 3 §3. Whether to offer the optional online account. Resolved from
   * `clients:create_login` on the server; the action checks it again, so this
   * decides what is offered rather than what is permitted.
   */
  readonly canCreateLogin?: boolean;
}) {
  const editing = client !== undefined;

  const [state, formAction, pending] = useActionState<
    ClientActionResult | ActionResult | undefined,
    FormData
  >(editing ? updateClientAction : createClientAndRedirect, undefined);

  const fieldError = (name: string): string | undefined =>
    state?.fieldErrors?.[name]?.[0];

  // An edit opens on the client's current details; a registration opens empty.
  // Either way this is also what a *successful* submission resets to, which is
  // right for both: a registration clears for the next person, and an edit is
  // re-read from the server on the revalidation that follows.
  //
  // The NIN is the one exception. It is deliberately never pre-filled, even on
  // an edit — see the Identification section.
  const initial: ClientFormValues = {
    fullName: client?.fullName ?? '',
    sex: client?.sex ?? '',
    dateOfBirth: client?.dateOfBirth ?? '',
    phone: client?.phone ?? '',
    alternativePhone: client?.alternativePhone ?? '',
    nin: '',
    villageArea: client?.villageArea ?? '',
    district: client?.district ?? '',
    occupation: client?.occupation ?? '',
    businessType: client?.businessType ?? '',
    notes: client?.notes ?? '',
    // Unticked, and empty. §3: an officer who does not want to give this
    // customer a login must be able to ignore the block entirely, and a
    // successful registration must leave nothing behind for the next person.
    createLogin: false,
    loginPhone: '',
    temporaryPassword: '',
    // F6. Ticked by the officer to say the records the register already holds
    // are a different person. Cleared on every success, so the next
    // registration is asked the question again.
    confirmNotDuplicate: false,
  };

  const { values, set, merge, formRef } = useFormValues(initial, state);

  /*
    F6. Records the register may already hold for this person.

    The registration was refused once and will go through on the next
    submission, with or without the tick — the tick is what the officer signs
    their judgement with, and the server asks the question only when it is
    absent. So this is a question at the counter, not a wall: twins, and a
    mother and daughter of the same name, are both real.
  */
  const possibleDuplicates: readonly PossibleDuplicate[] | undefined =
    state !== undefined && 'possibleDuplicates' in state
      ? state.possibleDuplicates
      : undefined;

  /*
    A profile carried in from the paper register, still missing details.

    `loans_require_complete_client_profile` refuses this borrower a new loan
    until all six are present, and there are forty-one such records. The six
    are not marked required here, and `updateClientAction` holds the submission
    to a schema that permits blanks — because a staff member who has found the
    phone number but not the date of birth has something worth saving, and a
    form that demands all six in one submission means they save nothing.

    Only for a profile that is already incomplete. On a complete one every
    field stays required, and the action refuses emptying one on the lenient
    path in any case: this adds what is known, it never removes what is
    recorded.
  */
  const completingProfile = editing && client.profileIncomplete;
  const stillMissing = completingProfile ? client.missingDetails : [];

  return (
    <form
      ref={formRef}
      action={formAction}
      className="space-y-4"
      noValidate
      encType="multipart/form-data"
    >
      {/*
        The duplicate block below says the same thing and then shows the
        records, so the plain message would be the sentence above its own
        evidence. One or the other.
      */}
      {state?.message !== undefined && possibleDuplicates === undefined ? (
        <Alert tone={state.ok ? 'success' : 'danger'}>{state.message}</Alert>
      ) : null}

      {possibleDuplicates !== undefined ? (
        <Alert
          tone="warning"
          title={
            possibleDuplicates.length === 1
              ? 'One record in the register may already be this person'
              : `${String(possibleDuplicates.length)} records in the register may already be this person`
          }
        >
          <ul className="space-y-2">
            {possibleDuplicates.map((match) => (
              <li key={match.clientNumber} className="text-sm">
                <strong>{match.fullName}</strong>{' '}
                <span className="text-text-muted">({match.clientNumber})</span>
                {match.status !== 'active' ? (
                  <span className="text-text-muted"> — {match.status}</span>
                ) : null}
                <span className="block">{DUPLICATE_REASONS[match.matchReason]}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3">
            Open the record and check before registering a second one. A borrower with two
            files has their loans, arrears and repayment history counted twice, and the
            limit of one loan at a time stops working for them.
          </p>
          <label className="border-border bg-surface-raised min-h-touch mt-3 flex cursor-pointer items-start gap-3 rounded-lg border p-3">
            <input
              type="checkbox"
              name="confirmNotDuplicate"
              value="yes"
              checked={values.confirmNotDuplicate}
              onChange={(event) => {
                set('confirmNotDuplicate', event.target.checked);
              }}
              className="accent-accent mt-0.5 size-5 shrink-0"
            />
            <span className="text-text block text-sm font-semibold">
              I have checked. This is a different person.
            </span>
          </label>
        </Alert>
      ) : null}

      {editing ? <input type="hidden" name="clientId" value={client.id} /> : null}

      {completingProfile ? (
        <Alert tone="warning" title="This profile is incomplete">
          <p>
            {stillMissing.length === 1
              ? 'One detail is still missing:'
              : `${String(stillMissing.length)} details are still missing:`}{' '}
            <strong>{describeMissingDetails(stillMissing)}</strong>. Until all six are
            recorded, this borrower cannot be given a new loan. Repayments on their
            existing loans are unaffected.
          </p>
          <p className="mt-2">
            Fill in what is known and save. The rest can be added later; nothing here has
            to be answered in one go.
          </p>
        </Alert>
      ) : null}

      <FormSection
        title="Personal information"
        description="As written on the client's identification."
      >
        <FullWidth>
          <Field
            label="Full name"
            name="fullName"
            autoComplete="name"
            required
            value={values.fullName}
            onChange={(event) => set('fullName', event.target.value)}
            error={fieldError('fullName')}
          />
        </FullWidth>

        <SelectField
          label="Sex"
          name="sex"
          required={!completingProfile}
          options={SEX_OPTIONS}
          // Uncontrolled, and recorded into state on every change: this is the
          // `<select>` case `useFormValues` exists for. React's post-action
          // reset moves the element to its first option without changing any
          // prop, so the hook writes the remembered answer back through
          // `formRef` after that commit.
          defaultValue={initial.sex}
          onValueChange={(value) => set('sex', value)}
          error={fieldError('sex')}
        />

        <Field
          label="Date of birth"
          name="dateOfBirth"
          type="date"
          required={!completingProfile}
          value={values.dateOfBirth}
          onChange={(event) => set('dateOfBirth', event.target.value)}
          hint="A client must be at least 18."
          error={fieldError('dateOfBirth')}
        />

        <Field
          label="Phone number"
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          required={!completingProfile}
          value={values.phone}
          onChange={(event) => set('phone', event.target.value)}
          hint="07xx xxx xxx, or +256…"
          error={fieldError('phone')}
        />

        <Field
          label="Alternative phone"
          name="alternativePhone"
          type="tel"
          inputMode="tel"
          value={values.alternativePhone}
          onChange={(event) => set('alternativePhone', event.target.value)}
          hint="Optional. A relative or neighbour."
          error={fieldError('alternativePhone')}
        />
      </FormSection>

      {canRecordNin ? (
        <FormSection
          title="Identification"
          description="The National Identification Number is stored separately and is visible only to staff authorised to see it."
        >
          <FullWidth>
            <Field
              label="National Identification Number"
              name="nin"
              autoCapitalize="characters"
              spellCheck={false}
              value={values.nin}
              onChange={(event) => set('nin', event.target.value)}
              hint="Optional. 14 characters, beginning CM or CF. Leave blank if the card is not present."
              error={fieldError('nin')}
            />
          </FullWidth>
        </FormSection>
      ) : null}

      <FormSection title="Location">
        <Field
          label="Village or area"
          name="villageArea"
          required={!completingProfile}
          value={values.villageArea}
          onChange={(event) => set('villageArea', event.target.value)}
          error={fieldError('villageArea')}
        />

        <Field
          label="District"
          name="district"
          required={!completingProfile}
          value={values.district}
          onChange={(event) => set('district', event.target.value)}
          error={fieldError('district')}
        />
      </FormSection>

      <FormSection title="Work">
        <Field
          label="Occupation"
          name="occupation"
          required={!completingProfile}
          value={values.occupation}
          onChange={(event) => set('occupation', event.target.value)}
          hint="What they do, e.g. Trader, Boda rider, Teacher."
          error={fieldError('occupation')}
        />

        <Field
          label="Business type"
          name="businessType"
          value={values.businessType}
          onChange={(event) => set('businessType', event.target.value)}
          hint="Optional. For a trader: produce, clothing, hardware…"
          error={fieldError('businessType')}
        />
      </FormSection>

      {!editing && canUploadDocuments ? (
        <FormSection
          title="Photograph and documents"
          description="Stored in a private bucket. Never published, and never served from a permanent address."
        >
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="client-photo">Photograph</Label>
            <input
              id="client-photo"
              name="photo"
              type="file"
              accept={ALLOWED_PHOTO_MIME_TYPES.join(',')}
              capture="environment"
              className="border-border bg-surface text-text file:bg-surface-raised file:text-text focus-visible:outline-accent block w-full rounded-lg border p-2 text-sm file:mr-3 file:rounded-md file:border-0 file:px-3 file:py-2 file:text-sm focus-visible:outline-2 focus-visible:outline-offset-2"
            />
            <p className="text-text-muted text-sm">Optional. Up to 5 MB.</p>
          </div>

          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="client-id-document">Identification document</Label>
            <input
              id="client-id-document"
              name="idDocument"
              type="file"
              accept={ALLOWED_DOCUMENT_MIME_TYPES.join(',')}
              className="border-border bg-surface text-text file:bg-surface-raised file:text-text focus-visible:outline-accent block w-full rounded-lg border p-2 text-sm file:mr-3 file:rounded-md file:border-0 file:px-3 file:py-2 file:text-sm focus-visible:outline-2 focus-visible:outline-offset-2"
            />
            <p className="text-text-muted text-sm">
              Optional. A photograph of the card, or a PDF scan.
            </p>
          </div>
        </FormSection>
      ) : null}

      <FormSection title="Notes">
        <FullWidth>
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="client-notes">Notes</Label>
            <textarea
              id="client-notes"
              name="notes"
              rows={3}
              maxLength={2000}
              value={values.notes}
              onChange={(event) => set('notes', event.target.value)}
              className="border-border bg-surface text-text focus-visible:outline-accent w-full rounded-lg border p-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2"
            />
            <p className="text-text-muted text-sm">
              Optional. Anything useful about finding or identifying the client. Follow-up
              concerns belong in remarks, which are attributed and cannot be edited.
            </p>
          </div>
        </FullWidth>
      </FormSection>

      {!editing && canCreateLogin ? (
        <OnlineAccountFields
          values={values}
          onChange={merge}
          fieldError={fieldError}
          disabled={pending}
          fallbackPhone={values.phone}
        />
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row-reverse">
        <Button
          type="submit"
          disabled={
            pending ||
            (values.createLogin &&
              !passwordRequirementsMet(passwordFeedback(values.temporaryPassword, '')))
          }
          className="sm:w-auto"
        >
          {pending
            ? editing
              ? 'Saving…'
              : 'Registering…'
            : editing
              ? 'Save changes'
              : 'Register client'}
        </Button>
      </div>
    </form>
  );
}

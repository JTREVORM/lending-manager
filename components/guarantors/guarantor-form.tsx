'use client';

import Link from 'next/link';
import { useActionState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Label } from '@/components/ui/label';
import { FormSection, FullWidth } from '@/components/clients/form-section';
import { SelectField } from '@/components/clients/select-field';
import { useFormValues } from '@/components/ui/form-values';
import { ROUTES } from '@/config/app';
import { createGuarantorAction, updateGuarantorAction } from '@/lib/guarantors/actions';
import { SEXES, SEX_LABELS } from '@/lib/domain/client';
import { ALLOWED_PHOTO_MIME_TYPES } from '@/lib/validation/client';
import type { GuarantorDetail } from '@/lib/data/guarantors';
import type { ActionResult } from '@/lib/auth/actions';
import type {
  GuarantorActionResult,
  PossibleDuplicateGuarantor,
} from '@/lib/guarantors/actions';

/** Why the register thinks it may already hold this person. */
const DUPLICATE_REASONS: Readonly<
  Record<PossibleDuplicateGuarantor['matchReason'], string>
> = {
  nin: 'Holds the same National Identification Number.',
  phone: 'Holds the same telephone number.',
  name: 'Has a very similar name.',
};

const SEX_OPTIONS = [
  { value: '', label: 'Select…' },
  ...SEXES.map((sex) => ({ value: sex, label: SEX_LABELS[sex] })),
];

/** Every answer the form collects, as the controls hold it. */
interface GuarantorFormValues {
  fullName: string;
  sex: string;
  dateOfBirth: string;
  phone: string;
  alternativePhone: string;
  nin: string;
  location: string;
  district: string;
  occupation: string;
  relationshipToClient: string;
  confirmNotDuplicate: boolean;
}

/**
 * Register or edit a guarantor.
 *
 * `clientId` is carried through when the flow started from a client's page, so
 * registering and attaching happen in one submission. The relationship field
 * appears only in that case, because a relationship without a client to relate
 * to would be meaningless.
 *
 * ## Why every control is held in state
 *
 * The same correction as `components/clients/client-form.tsx`, for the same
 * reason and found the same way. A Server Action form empties its DOM controls
 * when the action answers, so a refused registration returned an empty form:
 * the screen named the field it objected to and discarded the other nine
 * answers. `useFormValues` keeps them, and clears them on success only.
 *
 * This matters more here than it looks. A guarantor is usually registered with
 * the person standing at the counter, from their card — so a re-entry is not
 * just retyping, it is asking somebody for their details a second time.
 */
export function GuarantorForm({
  guarantor,
  nin,
  canRecordNin,
  ninOnFile = false,
  canUploadPhoto = false,
  attachToClientId,
}: {
  readonly guarantor?: GuarantorDetail;
  /** The existing number, shown only when the viewer may read it. */
  readonly nin?: string | null;
  /**
   * Whether this caller may *record* a National Identification Number.
   *
   * Recording one and reading one back are different capabilities, and
   * conflating them is what left LN260050 unapprovable. `guarantors:view_nin`
   * is a Manager capability; the counter holds `guarantors:create` and
   * `guarantors:update` and takes the applications. Gating the field on the
   * reading capability meant the officer at the counter was never shown it —
   * on registration or on edit — while every approval they took was refused
   * for `guarantor_incomplete`, which is the absence of exactly this number.
   * The policies on `guarantor_identities` say the same thing as of
   * 20261218000200: written with create or update, read with view_nin.
   */
  readonly canRecordNin: boolean;
  /**
   * Whether a number is already on file, for a caller who may not read it.
   *
   * "There is one, and you cannot see it" and "there is none" are different
   * sentences, and the second is the one that gets a person registered twice.
   */
  readonly ninOnFile?: boolean;
  /**
   * Whether this caller holds `guarantors:documents`.
   *
   * Offering the file input to somebody who does not is what produced
   * "… is registered, but: That file could not be saved." in production: the
   * storage policy and the column guard on `guarantors.photo_path` both refuse
   * the upload, so the person was recorded and their photograph was dropped,
   * and the only visible way to try again registered them a second time.
   */
  readonly canUploadPhoto?: boolean;
  readonly attachToClientId?: string;
}) {
  const editing = guarantor !== undefined;

  const [state, formAction, pending] = useActionState<
    GuarantorActionResult | ActionResult | undefined,
    FormData
  >(editing ? updateGuarantorAction : createGuarantorAction, undefined);

  const fieldError = (name: string): string | undefined =>
    state?.fieldErrors?.[name]?.[0];

  /*
    Guarantors the register may already hold for this person.

    Present only on a refusal. The registration was refused once and will go
    through on the next submission, with or without the tick — the tick is what
    the operator signs their name to, and it is the sentence a photograph
    failure made them doubt: being told the file could not be saved does not
    mean the person was not registered.
  */
  const possibleDuplicates: readonly PossibleDuplicateGuarantor[] | undefined =
    state !== undefined && 'possibleDuplicates' in state
      ? state.possibleDuplicates
      : undefined;

  const initial: GuarantorFormValues = {
    fullName: guarantor?.fullName ?? '',
    sex: guarantor?.sex ?? '',
    dateOfBirth: guarantor?.dateOfBirth ?? '',
    phone: guarantor?.phone ?? '',
    alternativePhone: guarantor?.alternativePhone ?? '',
    // Unlike the client form, an edit *does* pre-fill this — but only when the
    // viewer may read it, which is what `nin` being passed at all means.
    nin: nin ?? '',
    location: guarantor?.location ?? '',
    district: guarantor?.district ?? '',
    occupation: guarantor?.occupation ?? '',
    relationshipToClient: '',
    // Ticked by the operator to say the records the register already holds are
    // a different person. Cleared on every success, so the next registration is
    // asked the question again.
    confirmNotDuplicate: false,
  };

  const { values, set, formRef } = useFormValues(initial, state);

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
              ? 'One guarantor already on record may be this person'
              : `${String(possibleDuplicates.length)} guarantors already on record may be this person`
          }
        >
          <ul className="space-y-2">
            {possibleDuplicates.map((match) => (
              <li key={match.guarantorId} className="text-sm">
                <strong>{match.fullName}</strong>{' '}
                <span className="text-text-muted">({match.phone})</span>
                <span className="block">{DUPLICATE_REASONS[match.matchReason]}</span>
                <Link
                  href={`${ROUTES.guarantors}/${match.guarantorId}`}
                  className="text-accent underline-offset-2 hover:underline"
                >
                  Open this record
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-3">
            Check the record before registering a second one. If your last attempt said a
            photograph could not be saved, the person was still registered — the
            photograph is added from their own page, not by registering them again. One
            person entered twice carries their obligations under two names, which is
            exactly the exposure this register exists to show.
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

      {editing ? <input type="hidden" name="guarantorId" value={guarantor.id} /> : null}

      {attachToClientId !== undefined ? (
        <input type="hidden" name="clientId" value={attachToClientId} />
      ) : null}

      <FormSection
        title="Personal information"
        description="As written on the guarantor's identification."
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
          required
          options={SEX_OPTIONS}
          // Uncontrolled, recorded on change: `useFormValues` writes the
          // remembered answer back through `formRef` after React's reset.
          defaultValue={initial.sex}
          onValueChange={(value) => set('sex', value)}
          error={fieldError('sex')}
        />

        <Field
          label="Date of birth"
          name="dateOfBirth"
          type="date"
          required
          value={values.dateOfBirth}
          onChange={(event) => set('dateOfBirth', event.target.value)}
          hint="A guarantor must be at least 18."
          error={fieldError('dateOfBirth')}
        />

        <Field
          label="Phone number"
          name="phone"
          type="tel"
          inputMode="tel"
          required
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
          hint="Optional."
          error={fieldError('alternativePhone')}
        />
      </FormSection>

      {canRecordNin ? (
        <FormSection
          title="Identification"
          description="Stored separately from the rest of the record and visible only to authorised staff. A loan this person guarantees cannot be approved until a number is on file."
        >
          <FullWidth>
            <Field
              label="National Identification Number"
              name="nin"
              autoCapitalize="characters"
              spellCheck={false}
              value={values.nin}
              onChange={(event) => set('nin', event.target.value)}
              hint={
                nin === undefined || nin === null
                  ? editing && ninOnFile
                    ? 'A number is already on file. Your role may record one but not read one back, so this field is blank — leave it blank to keep what is there, or type a number to replace it. 14 characters, beginning CM or CF.'
                    : 'Copy it from the card. 14 characters, beginning CM or CF. Without it, approval of any loan this person guarantees is refused.'
                  : '14 characters, beginning CM or CF. Without it, approval of any loan this person guarantees is refused.'
              }
              error={fieldError('nin')}
            />
          </FullWidth>
        </FormSection>
      ) : null}

      <FormSection title="Location and work">
        <Field
          label="Location"
          name="location"
          required
          value={values.location}
          onChange={(event) => set('location', event.target.value)}
          hint="Village, area or trading centre."
          error={fieldError('location')}
        />

        <Field
          label="District"
          name="district"
          value={values.district}
          onChange={(event) => set('district', event.target.value)}
          hint="Optional."
          error={fieldError('district')}
        />

        <FullWidth>
          <Field
            label="Occupation"
            name="occupation"
            required
            value={values.occupation}
            onChange={(event) => set('occupation', event.target.value)}
            error={fieldError('occupation')}
          />
        </FullWidth>
      </FormSection>

      {attachToClientId !== undefined ? (
        <FormSection
          title="Relationship"
          description="How this guarantor knows the client. Recorded against this attachment, not against the person — the same guarantor may be a brother to one client and a business partner to another."
        >
          <FullWidth>
            <Field
              label="Relationship to the client"
              name="relationshipToClient"
              required
              value={values.relationshipToClient}
              onChange={(event) => set('relationshipToClient', event.target.value)}
              hint="For example: Brother, Business partner, Neighbour."
              error={fieldError('relationshipToClient')}
            />
          </FullWidth>
        </FormSection>
      ) : null}

      {!editing && canUploadPhoto ? (
        <FormSection
          title="Photograph"
          description="Stored in a private bucket, readable only by staff who may view guarantors."
        >
          <FullWidth>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="guarantor-photo">Photograph</Label>
              <input
                id="guarantor-photo"
                name="photo"
                type="file"
                accept={ALLOWED_PHOTO_MIME_TYPES.join(',')}
                capture="environment"
                className="border-border bg-surface text-text file:bg-surface-raised file:text-text focus-visible:outline-accent block w-full rounded-lg border p-2 text-sm file:mr-3 file:rounded-md file:border-0 file:px-3 file:py-2 file:text-sm focus-visible:outline-2 focus-visible:outline-offset-2"
              />
              <p className="text-text-muted text-sm">Optional. Up to 5 MB.</p>
            </div>
          </FullWidth>
        </FormSection>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row-reverse">
        <Button type="submit" disabled={pending} className="sm:w-auto">
          {pending
            ? editing
              ? 'Saving…'
              : 'Registering…'
            : editing
              ? 'Save changes'
              : 'Register guarantor'}
        </Button>
      </div>
    </form>
  );
}

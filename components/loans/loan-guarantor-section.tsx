'use client';

import Link from 'next/link';
import { useActionState, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { useFormValues } from '@/components/ui/form-values';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PhoneValue } from '@/components/ui/data-value';
import { FormSection, FullWidth } from '@/components/clients/form-section';
import { ROUTES } from '@/config/app';
import { updateGuarantorAction } from '@/lib/guarantors/actions';
import {
  attachClientGuarantorAction,
  attachExternalGuarantorAction,
  attachRegisteredGuarantorAction,
  recordGuarantorConsentAction,
  removeLoanGuarantorAction,
} from '@/lib/loans/application-actions';
import {
  COMMON_GUARANTOR_RELATIONSHIPS,
  describeGuarantorIneligibility,
  describeGuarantorRequirement,
  guarantorRequirementLivesOn,
  missingGuarantorRequirements,
} from '@/lib/domain/guarantor';
import type { GuarantorRequirement } from '@/lib/domain/guarantor';
import { formatCalendarDate, formatRecordedDate } from '@/lib/domain/client';
import type {
  GuarantorCandidate,
  GuarantorConsentTerms,
  LoanGuarantor,
  RegisteredGuarantorCandidate,
} from '@/lib/data/loan-application';
import type { ActionResult } from '@/lib/auth/actions';
import type { ExternalGuarantorResult } from '@/lib/loans/application-actions';
import type { PossibleDuplicateGuarantor } from '@/lib/guarantors/actions';

/** Why the register thinks it may already hold this person. See ADR-076. */
const GUARANTOR_DUPLICATE_REASONS: Readonly<
  Record<PossibleDuplicateGuarantor['matchReason'], string>
> = {
  nin: 'Holds the same National Identification Number.',
  phone: 'Holds the same telephone number.',
  name: 'Has a very similar name.',
};

/**
 * Guarantors, captured on the application they guarantee.
 *
 * ## Why this is not a link to the guarantor register
 *
 * The business's paper process is one sitting: the borrower brings somebody,
 * that person's details are written down, they read the undertaking and they
 * sign it. A system that required the guarantor to be pre-registered on a
 * different screen first would be a system staff worked around by registering
 * a placeholder and fixing it later — which is how a register comes to hold
 * three people called "Guarantor".
 *
 * So both routes live here. An existing client is searched and referenced,
 * never copied. Somebody new is captured in full and appears in the Guarantors
 * Register from the moment they are saved.
 *
 * ## Eligibility is shown, not enforced
 *
 * The candidate list shows ineligible people with the reason, because "cannot
 * be chosen" is useful and "mysteriously absent" sends a staff member looking
 * for somebody standing in front of them. The enforcement is the database's:
 * `loan_guarantors_check_eligibility` refuses the write and
 * `validate_loan_for_approval` refuses the approval, both re-evaluated at the
 * moment that matters.
 */
export function LoanGuarantorSection({
  loanId,
  guarantors,
  candidates,
  registered,
  searchTerm,
  terms,
  editable,
  awaitingDecision,
  canLink,
  canCreate,
  canUpdateGuarantor,
  requiredCount,
}: {
  readonly loanId: string;
  readonly guarantors: readonly LoanGuarantor[];
  readonly candidates: readonly GuarantorCandidate[];
  /** The borrower's own registered guarantors, offered before the rest. */
  readonly registered: readonly RegisteredGuarantorCandidate[];
  readonly searchTerm: string;
  readonly terms: GuarantorConsentTerms | null;
  /** Still a draft: the people on the application can be changed. */
  readonly editable: boolean;
  /**
   * No decision has been taken yet — a draft, or awaiting approval.
   *
   * The distinction `editable` could not make, and the one LN260050 turned on.
   * *Which people* stand behind an application freezes at submission, and so
   * it should: that is what the approver decides on. What does not freeze, in
   * the schema or in the business, is a guarantor's own file and an
   * undertaking nobody has signed yet — `loan_guarantors_check_eligibility`
   * fires only on the three columns naming the person, and
   * `loan_guarantors_guard_snapshot` protects a signature only once there is
   * one. The screen refused both anyway, so an application refused for
   * `guarantor_incomplete` had no route back short of an Owner returning it to
   * draft, and the route staff took instead was to register the guarantor a
   * second time.
   */
  readonly awaitingDecision: boolean;
  readonly canLink: boolean;
  readonly canCreate: boolean;
  /** Whether this caller may correct a guarantor's own record. */
  readonly canUpdateGuarantor: boolean;
  readonly requiredCount: number;
}) {
  const signed = guarantors.filter((guarantor) => guarantor.consentSigned).length;
  const shortfall = Math.max(0, requiredCount - guarantors.length);

  return (
    <div className="min-w-0 space-y-4">
      {shortfall > 0 ? (
        <Alert tone="warning">
          This application needs{' '}
          {requiredCount === 1 ? 'one guarantor' : `${String(requiredCount)} guarantors`}{' '}
          and has {guarantors.length === 0 ? 'none' : String(guarantors.length)}. An
          approval will be refused until that is met.
        </Alert>
      ) : null}

      {shortfall === 0 && guarantors.length > signed ? (
        <Alert tone="warning">
          {guarantors.length - signed === 1
            ? 'One guarantor has not signed the undertaking.'
            : `${String(guarantors.length - signed)} guarantors have not signed the undertaking.`}{' '}
          An unsigned undertaking is not something the business can hold anybody to, so
          approval will be refused until each has signed.
        </Alert>
      ) : null}

      {guarantors.length === 0 ? (
        <Card>
          <p className="text-text-muted">
            No guarantor has been recorded on this application yet.
          </p>
        </Card>
      ) : (
        <ul className="min-w-0 space-y-3">
          {guarantors.map((guarantor) => (
            <li key={guarantor.id}>
              <GuarantorCard
                loanId={loanId}
                guarantor={guarantor}
                terms={terms}
                editable={editable}
                awaitingDecision={awaitingDecision}
                canLink={canLink}
                canUpdateGuarantor={canUpdateGuarantor}
              />
            </li>
          ))}
        </ul>
      )}

      {editable && (canLink || canCreate) ? (
        <AddGuarantor
          loanId={loanId}
          candidates={candidates}
          registered={registered}
          searchTerm={searchTerm}
          canLink={canLink}
          canCreate={canCreate}
        />
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// One guarantor
// ---------------------------------------------------------------------------

function GuarantorCard({
  loanId,
  guarantor,
  terms,
  editable,
  awaitingDecision,
  canLink,
  canUpdateGuarantor,
}: {
  readonly loanId: string;
  readonly guarantor: LoanGuarantor;
  readonly terms: GuarantorConsentTerms | null;
  readonly editable: boolean;
  readonly awaitingDecision: boolean;
  readonly canLink: boolean;
  readonly canUpdateGuarantor: boolean;
}) {
  /*
    Exactly what `validate_loan_for_approval` will refuse this guarantor for.

    The validator answers with a count — `guarantor_incomplete: 1` — and a
    count is not something anybody can act on. On LN260050 it sent an officer
    looking at a record that reads as complete on this very card for a defect
    nobody had named, and what they did next was register the guarantor again.
  */
  const missing = missingGuarantorRequirements(guarantor);
  const onTheirRecord = missing.filter(
    (requirement) => guarantorRequirementLivesOn(requirement) === 'record',
  );

  /*
    What the eleven-question registration collected and this one does not.

    Blank and whitespace are treated as absent, because a record written
    through the old form with an empty answer is not a record of anything.
  */
  const kept = (value: string | null): string | null =>
    value === null || value.trim() === '' ? null : value;

  const historical = {
    occupation: kept(guarantor.occupation),
    employerName: kept(guarantor.employerName),
  };

  return (
    <Card className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-text font-medium break-words">{guarantor.fullName}</p>
          <p className="text-text-muted text-sm">
            {guarantor.relationshipToClient}
            {guarantor.clientNumber === null ? null : (
              <>
                {' · '}
                <span className="font-mono">{guarantor.clientNumber}</span>
              </>
            )}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap gap-2">
          <Badge tone={guarantor.subjectKind === 'client' ? 'info' : 'neutral'}>
            {guarantor.subjectKind === 'client' ? 'Existing client' : 'External'}
          </Badge>
          <Badge tone={guarantor.consentSigned ? 'success' : 'warning'}>
            {guarantor.consentSigned ? 'Undertaking signed' : 'Not signed'}
          </Badge>
        </div>
      </div>

      {/*
        What an approval reads, then whatever history the record carries.

        Occupation and employer are shown only where a record holds them.
        Neither is asked for since `20261219000100` and no rule reads either,
        so rendering an em-dash for a record that never had one stated a gap
        where there is none — on the very card that names what an approval
        will refuse. Every answer already recorded is still shown, labelled
        for what it is.

        The date of birth is the other way about, and says so plainly when it
        is absent: since `20261221000100` an approval is refused without one,
        so a blank here *is* a gap and the officer should read it as one.
      */}
      <dl className="grid min-w-0 gap-3 text-sm sm:grid-cols-2">
        <Detail label="Phone">
          <PhoneValue value={guarantor.phone} />
        </Detail>
        <Detail label="Location">
          {guarantor.location ?? '—'}
          {guarantor.district === null ? '' : `, ${guarantor.district}`}
        </Detail>
        <Detail label="Identification on file">
          {guarantor.hasIdentification ? 'Yes' : 'No — approval will be refused'}
        </Detail>
        <Detail label="Date of birth">
          {guarantor.dateOfBirth === null
            ? 'Not recorded — approval will be refused'
            : formatCalendarDate(guarantor.dateOfBirth)}
        </Detail>
        <Detail label="Documents filed">{String(guarantor.documentCount)}</Detail>
        {historical.occupation === null ? null : (
          <Detail label="Occupation (on file)">{historical.occupation}</Detail>
        )}
        {historical.employerName === null ? null : (
          <Detail label="Employer or business (on file)">
            {historical.employerName}
          </Detail>
        )}
      </dl>

      {missing.length > 0 && awaitingDecision ? (
        <Alert
          tone="warning"
          title={`An approval will be refused while ${guarantor.fullName} is missing ${missing.length === 1 ? 'this' : 'these'}`}
        >
          <ul className="list-disc space-y-0.5 pl-5 text-sm">
            {missing.map((requirement) => (
              <li key={requirement}>{describeGuarantorRequirement(requirement)}</li>
            ))}
          </ul>
        </Alert>
      ) : null}

      {/*
        The guarantor's own file, correctable from here.

        Their telephone number, location and identification describe the
        person, not the agreement — so unlike *which* people
        stand behind the application, they are not evidence of what was
        decided and they do not freeze at submission. The database never froze
        them; only this screen did, and the cost was an application nobody
        could finish. A borrower standing as guarantor keeps their details on
        their own client record, which is why that case is a link rather than a
        form.
      */}
      {awaitingDecision && canUpdateGuarantor ? (
        guarantor.subjectKind === 'external' && guarantor.guarantorId !== null ? (
          /*
            Rendered whether or not anything is still missing, which is the
            whole of the fix for A1.

            The confirmation of a save lives inside this component, and this
            component used to be rendered only while `onTheirRecord` was
            non-empty — so supplying the *last* missing fact unmounted the
            component and took its own confirmation with it. The officer who
            had just completed a record was told nothing at all, in the one
            case where being told matters most. Mounting it unconditionally
            keeps the message; the component itself decides whether there is
            still a form to offer underneath it.
          */
          <CompleteGuarantorRecordForm
            loanId={loanId}
            guarantor={guarantor}
            missingOnRecord={onTheirRecord}
          />
        ) : onTheirRecord.length === 0 || guarantor.guarantorClientId === null ? null : (
          <p className="text-text-muted text-sm">
            This guarantor is a borrower in their own right, so these details live on
            their client record.{' '}
            <Link
              href={`${ROUTES.clients}/${guarantor.guarantorClientId}`}
              className="text-accent underline underline-offset-2"
            >
              Open {guarantor.fullName}&rsquo;s record
            </Link>{' '}
            to complete them.
          </p>
        )
      ) : null}

      {guarantor.consentSigned ? (
        <div className="border-border bg-surface-sunken min-w-0 rounded-lg border p-3">
          <p className="text-text text-sm font-medium">
            Undertaking version {guarantor.consentVersion}
          </p>
          <dl className="mt-2 grid min-w-0 gap-3 text-sm sm:grid-cols-2">
            <Detail label="Signed by">{guarantor.signatureName ?? '—'}</Detail>
            <Detail label="Witnessed by">
              {guarantor.witnessName ?? '—'}
              {guarantor.witnessPhone === null ? '' : ` (${guarantor.witnessPhone})`}
            </Detail>
            <Detail label="Signed on">
              {guarantor.consentedAt === null
                ? '—'
                : formatRecordedDate(guarantor.consentedAt)}
            </Detail>
            <Detail label="Place">{guarantor.consentPlace ?? '—'}</Detail>
          </dl>
          <p className="text-text-muted mt-2 text-sm">
            Recorded against the exact wording in force when it was signed. Publishing a
            new version does not change what this guarantor agreed to.
          </p>
        </div>
      ) : awaitingDecision && canLink ? (
        /*
          Taken while the application is still awaiting a decision, not only
          while it is a draft. An undertaking is signed by a person who has to
          be present; waiting on a signature is the ordinary reason an
          application sits unapproved, and the database has always allowed one
          to be recorded — `loan_guarantors_guard_snapshot` protects a
          signature once it exists and says nothing about taking the first.
        */
        <ConsentForm loanId={loanId} guarantor={guarantor} terms={terms} />
      ) : (
        <Alert tone="warning">
          This guarantor has not signed the undertaking.
          {awaitingDecision
            ? ''
            : ' The application has been decided, so it can no longer be taken here.'}
        </Alert>
      )}

      {/*
        Removable while the application is a draft, signed undertaking or not.

        `loan_guarantors_guard_removal` has always allowed exactly this and the
        screen hid the control once a consent was recorded, so the wrong person
        — a duplicate record of the right person, in December — could be
        captured, signed for, and then neither completed nor taken off.
        Removing the row removes the undertaking recorded on it, which is why
        it says so.
      */}
      {editable && canLink ? (
        <RemoveGuarantorForm loanId={loanId} guarantor={guarantor} />
      ) : null}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// The undertaking
// ---------------------------------------------------------------------------

function ConsentForm({
  loanId,
  guarantor,
  terms,
}: {
  readonly loanId: string;
  readonly guarantor: LoanGuarantor;
  readonly terms: GuarantorConsentTerms | null;
}) {
  const [state, formAction, pending] = useActionState<ActionResult | undefined, FormData>(
    recordGuarantorConsentAction,
    undefined,
  );

  const [open, setOpen] = useState(false);

  /**
   * Polytos Phase 4, Decision B's second list, entry 14.
   *
   * Five answers about a signing that has already happened: who signed, who
   * witnessed it, their phone, where it was, and the acceptance tick. A
   * refusal discarded all five — and the tick is the one that matters, because
   * `accepted` is required and silently unticking it means the next submission
   * is refused for a second reason while the officer is still correcting the
   * first.
   *
   * `useFormValues` restores checkboxes as well as selects; Phase 3 taught it
   * to, for exactly this class of control.
   */
  const { values, set, formRef } = useFormValues(
    {
      accepted: false,
      signatureName: guarantor.fullName,
      witnessName: '',
      witnessPhone: '',
      consentPlace: '',
    },
    state,
  );

  if (terms === null) {
    return (
      <Alert tone="danger">
        No guarantor undertaking is currently published, so a consent cannot be recorded.
        Contact your administrator.
      </Alert>
    );
  }

  if (!open) {
    return (
      <Button
        type="button"
        variant="secondary"
        onClick={() => {
          setOpen(true);
        }}
        className="sm:w-auto"
      >
        Take the undertaking
      </Button>
    );
  }

  return (
    <form ref={formRef} action={formAction} className="min-w-0 space-y-3" noValidate>
      <input type="hidden" name="loanId" value={loanId} />
      <input type="hidden" name="loanGuarantorId" value={guarantor.id} />

      {state?.message !== undefined ? (
        <Alert tone={state.ok ? 'success' : 'danger'}>{state.message}</Alert>
      ) : null}

      {/*
        The terms are shown in full, not summarised and not behind a link. A
        guarantor is agreeing to pay somebody else's debt; what makes that
        enforceable is that they were shown the words.
      */}
      <div className="border-border bg-surface-sunken min-w-0 rounded-lg border p-3">
        <h4 className="text-text font-medium">
          {terms.title}{' '}
          <span className="text-text-muted font-normal">(version {terms.version})</span>
        </h4>
        <div className="text-text mt-2 max-h-72 overflow-y-auto text-sm whitespace-pre-wrap">
          {terms.body}
        </div>
      </div>

      <div className="flex items-start gap-3">
        <input
          id={`accepted-${guarantor.id}`}
          type="checkbox"
          name="accepted"
          required
          checked={values.accepted}
          onChange={(event) => {
            set('accepted', event.target.checked);
          }}
          className="accent-accent mt-1 h-5 w-5 shrink-0"
        />
        <Label htmlFor={`accepted-${guarantor.id}`} className="text-sm font-normal">
          {guarantor.fullName} has read the undertaking above, confirms the details given
          are true, and voluntarily agrees to guarantee this loan.
        </Label>
      </div>

      {state?.fieldErrors?.accepted?.[0] !== undefined ? (
        <p role="alert" className="text-danger text-sm">
          {state.fieldErrors.accepted[0]}
        </p>
      ) : null}

      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        <Field
          label="Signed as"
          name="signatureName"
          required
          hint="The name the guarantor wrote. Not a lookup — the point of a signature is that it is what the person signed."
          error={state?.fieldErrors?.signatureName?.[0]}
          value={values.signatureName}
          onChange={(event) => {
            set('signatureName', event.target.value);
          }}
        />
        <Field
          label="Witness name"
          name="witnessName"
          required
          hint="The member of staff who saw it signed."
          error={state?.fieldErrors?.witnessName?.[0]}
          value={values.witnessName}
          onChange={(event) => {
            set('witnessName', event.target.value);
          }}
        />
        <Field
          label="Witness phone"
          name="witnessPhone"
          inputMode="tel"
          error={state?.fieldErrors?.witnessPhone?.[0]}
          value={values.witnessPhone}
          onChange={(event) => {
            set('witnessPhone', event.target.value);
          }}
        />
        <Field
          label="Place"
          name="consentPlace"
          hint="Where it was signed."
          error={state?.fieldErrors?.consentPlace?.[0]}
          value={values.consentPlace}
          onChange={(event) => {
            set('consentPlace', event.target.value);
          }}
        />
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? 'Recording…' : 'Record the undertaking'}
        </Button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
          }}
          className="border-border text-text focus-visible:outline-accent min-h-11 rounded-lg border px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          Not now
        </button>
      </div>

      <p className="text-text-muted text-sm">
        Once recorded, a signed undertaking cannot be edited. A correction is a fresh
        consent, taken after this guarantor is removed and re-added — which is what
        happens on paper.
      </p>
    </form>
  );
}

function RemoveGuarantorForm({
  loanId,
  guarantor,
}: {
  readonly loanId: string;
  readonly guarantor: LoanGuarantor;
}) {
  const [state, formAction, pending] = useActionState<ActionResult | undefined, FormData>(
    removeLoanGuarantorAction,
    undefined,
  );

  return (
    <form action={formAction} noValidate>
      <input type="hidden" name="loanId" value={loanId} />
      <input type="hidden" name="loanGuarantorId" value={guarantor.id} />

      {state?.message !== undefined ? (
        <Alert tone={state.ok ? 'success' : 'danger'}>{state.message}</Alert>
      ) : null}

      <button
        type="submit"
        disabled={pending}
        className="text-danger focus-visible:outline-accent min-h-11 text-sm font-medium underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50"
      >
        {pending ? 'Removing…' : `Remove ${guarantor.fullName} from this application`}
      </button>

      {guarantor.consentSigned ? (
        <p className="text-text-muted mt-1 text-sm">
          The undertaking recorded against {guarantor.fullName} is removed with them. It
          stays in the audit trail, and a fresh one is taken from whoever stands in their
          place.
        </p>
      ) : null}
    </form>
  );
}

// ---------------------------------------------------------------------------
// Completing a guarantor's own record, from the application
// ---------------------------------------------------------------------------

/**
 * The facts an approval refuses a guarantor for, supplied where the officer
 * already is.
 *
 * ## Why this form exists
 *
 * `guarantor_incomplete` was, until this, a sentence with no control under it.
 * The remedy the blocker panel printed — "Open the guarantor below and fill in
 * what is missing. The guarantor's own record is editable from there." — was
 * describing something that did not exist: the card displayed the fields and
 * offered no way to change any of them, and the guarantor register's own edit
 * form hid the identification field from the Secretary/Treasurer who takes the
 * applications. So the sentence was true about where the problem was and false
 * about there being an answer, and the answer staff found was a second
 * registration.
 *
 * It posts `updateGuarantorAction`, which is the register's own action with
 * the register's own capability — nothing here is a second way to write a
 * guarantor. Every field is pre-filled from the record so that supplying one
 * missing fact does not mean retyping the others, and the identification
 * number is write-only for a caller who may not read one: left blank, it
 * leaves what is on file alone.
 *
 * ## The date of birth
 *
 * The fourth field, added for F08. The five questions a guarantor is asked do
 * not include one, so a record written by that form arrives without it, and
 * since `20261221000100` an approval is refused for a guarantor whose age the
 * business cannot confirm. This is the form that answers that refusal, and it
 * is this form rather than the registration precisely so that the five stay
 * five: the date is wanted for the guarantors who go on to stand behind a
 * loan, not for everybody a counter ever writes down.
 *
 * It is pre-filled where the record holds one, so the field reads as the
 * record's current state rather than as a blank that might erase it, and blank
 * leaves what is on file alone.
 *
 * ## Why the confirmation is this component's and not the form's
 *
 * `useActionState` holds the result of the last save, and a component's state
 * dies with the component. This used to be mounted only while something was
 * missing, so the save that completed a record unmounted the very thing
 * holding the news of it: the form vanished, no message was shown, and the
 * only evidence the save had worked was one cell of the detail grid above
 * changing. An officer who looked away for a second could not tell a
 * successful save from a silent failure, and the remedy staff reach for when
 * they cannot tell is to do it again — which, for a guarantor, means a second
 * record of the same person.
 *
 * So the card mounts this whether or not anything is missing, and
 * `missingOnRecord` decides what goes *under* the confirmation: the form while
 * there is something to fix, and nothing once there is not. The message
 * persists until the officer leaves the screen.
 */
function CompleteGuarantorRecordForm({
  loanId,
  guarantor,
  missingOnRecord,
}: {
  readonly loanId: string;
  readonly guarantor: LoanGuarantor;
  /**
   * What an approval still refuses this guarantor for, of the facts that live
   * on their own record.
   *
   * Empty means there is nothing left to offer a form for — but this
   * component is mounted all the same, so that a confirmation of the save
   * that emptied it survives to be read.
   */
  readonly missingOnRecord: readonly GuarantorRequirement[];
}) {
  const [state, formAction, pending] = useActionState<ActionResult | undefined, FormData>(
    updateGuarantorAction,
    undefined,
  );

  const [open, setOpen] = useState(false);

  const { values, set, formRef } = useFormValues(
    {
      phone: guarantor.phone,
      location: guarantor.location ?? '',
      nin: '',
      dateOfBirth: guarantor.dateOfBirth ?? '',
    },
    state,
  );

  const nothingMissing = missingOnRecord.length === 0;

  /*
    Nothing to say and nothing to offer: the ordinary state of a complete
    record, and the one case where this component draws nothing at all.
  */
  if (nothingMissing && state?.message === undefined) return null;

  if (!open || nothingMissing) {
    return (
      <div className="min-w-0 space-y-2">
        {state?.message !== undefined ? (
          <Alert tone={state.ok ? 'success' : 'danger'}>{state.message}</Alert>
        ) : null}
        {nothingMissing ? null : (
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setOpen(true);
            }}
            className="sm:w-auto"
          >
            Complete {guarantor.fullName}&rsquo;s record
          </Button>
        )}
      </div>
    );
  }

  return (
    <form ref={formRef} action={formAction} className="min-w-0 space-y-3" noValidate>
      <input type="hidden" name="guarantorId" value={guarantor.guarantorId ?? ''} />
      <input type="hidden" name="loanId" value={loanId} />
      {/* Unchanged, and sent because the action writes the whole record. */}
      <input type="hidden" name="fullName" value={guarantor.fullName} />

      {state?.message !== undefined ? (
        <Alert tone={state.ok ? 'success' : 'danger'}>{state.message}</Alert>
      ) : null}

      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        <Field
          label="Phone number"
          name="phone"
          inputMode="tel"
          required
          hint="07xx xxx xxx, or +256…"
          error={state?.fieldErrors?.phone?.[0]}
          value={values.phone}
          onChange={(event) => {
            set('phone', event.target.value);
          }}
        />
        <Field
          label="Location"
          name="location"
          required
          hint="Village, area or trading centre."
          error={state?.fieldErrors?.location?.[0]}
          value={values.location}
          onChange={(event) => {
            set('location', event.target.value);
          }}
        />
        <Field
          label="National Identification Number"
          name="nin"
          autoCapitalize="characters"
          spellCheck={false}
          hint="14 characters, beginning CM or CF. Leave it blank to keep whatever is on file."
          error={state?.fieldErrors?.nin?.[0]}
          value={values.nin}
          onChange={(event) => {
            set('nin', event.target.value);
          }}
        />
        <Field
          label="Date of birth"
          name="dateOfBirth"
          type="date"
          hint="Registration does not ask for this. Approval is refused without it."
          error={state?.fieldErrors?.dateOfBirth?.[0]}
          value={values.dateOfBirth}
          onChange={(event) => {
            set('dateOfBirth', event.target.value);
          }}
        />
      </div>

      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={pending} className="sm:w-auto">
          {pending ? 'Saving…' : 'Save these details'}
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            setOpen(false);
          }}
          className="sm:w-auto"
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Adding one
// ---------------------------------------------------------------------------

function AddGuarantor({
  loanId,
  candidates,
  registered,
  searchTerm,
  canLink,
  canCreate,
}: {
  readonly loanId: string;
  readonly candidates: readonly GuarantorCandidate[];
  readonly registered: readonly RegisteredGuarantorCandidate[];
  readonly searchTerm: string;
  readonly canLink: boolean;
  readonly canCreate: boolean;
}) {
  /**
   * The panel opens itself when a search is in the URL.
   *
   * Searching the client register is a GET form, which navigates — and a
   * panel whose openness lived only in component state closed itself on the
   * way back with the results in it. Reading the term makes the state
   * survive the round trip, which is the same reason the filter lives in the
   * URL in the first place. Found by a browser test searching for a client.
   */
  const attachable = registered.filter((candidate) => !candidate.alreadyAttached);

  const [mode, setMode] = useState<'none' | 'registered' | 'client' | 'external'>(
    searchTerm === '' ? 'none' : 'client',
  );

  if (mode === 'none') {
    return (
      <Card className="min-w-0 space-y-3">
        <h3 className="text-text font-medium">Add a guarantor</h3>
        <p className="text-text-muted text-sm">
          Somebody already registered against this borrower, another client standing for
          them, or somebody new. A new guarantor is registered here and appears in the
          guarantor register straight away.
        </p>

        {canLink && attachable.length > 0 ? (
          <Alert tone="info">
            {attachable.length === 1
              ? `${attachable[0]?.fullName ?? 'One guarantor'} is registered against this borrower and is not yet on this loan.`
              : `${String(attachable.length)} guarantors registered against this borrower are not yet on this loan.`}
          </Alert>
        ) : null}

        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          {canLink && registered.length > 0 ? (
            <Button
              type="button"
              onClick={() => {
                setMode('registered');
              }}
              className="sm:w-auto"
            >
              From this borrower&rsquo;s register
            </Button>
          ) : null}
          {canLink ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setMode('client');
              }}
              className="sm:w-auto"
            >
              Search existing clients
            </Button>
          ) : null}
          {canCreate ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setMode('external');
              }}
              className="sm:w-auto"
            >
              Capture a new guarantor
            </Button>
          ) : null}
        </div>
      </Card>
    );
  }

  return (
    <Card className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-text font-medium">
          {mode === 'registered'
            ? "The borrower's registered guarantors"
            : mode === 'client'
              ? 'Existing client guarantor'
              : 'New guarantor'}
        </h3>
        <button
          type="button"
          onClick={() => {
            setMode('none');
          }}
          className="text-text-muted focus-visible:outline-accent min-h-11 text-sm underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          Close
        </button>
      </div>

      {mode === 'registered' ? (
        <RegisteredGuarantorPicker loanId={loanId} candidates={registered} />
      ) : mode === 'client' ? (
        <ClientGuarantorPicker
          loanId={loanId}
          candidates={candidates}
          searchTerm={searchTerm}
        />
      ) : (
        <ExternalGuarantorForm loanId={loanId} />
      )}
    </Card>
  );
}

/**
 * The borrower's own registered guarantors.
 *
 * ## Why this picker exists
 *
 * A guarantor in this business is a person in `public.guarantors` associated
 * with a borrower through `public.client_guarantors`. That association is what
 * the client's profile shows under Guarantors, and it is what staff create
 * when a borrower brings somebody who vouches for them.
 *
 * Until this existed the application offered two other things and called them
 * both the register: `ClientGuarantorPicker` below searches *clients*, and
 * `ExternalGuarantorForm` captures somebody new. So the person a staff member
 * was looking at on the profile could not be attached to the loan at all —
 * they searched for her, did not find her, and submitted the application
 * without a guarantor. On LN260001 that application is now stuck at
 * `pending_approval` with `insufficient_guarantors` and a guarantor on the
 * borrower's profile who was never asked.
 *
 * No search box: a borrower's register is a handful of people, and the whole
 * of it fits on the screen. The ineligible are shown with the reason rather
 * than hidden, for the same reason the client picker does it.
 */
function RegisteredGuarantorPicker({
  loanId,
  candidates,
}: {
  readonly loanId: string;
  readonly candidates: readonly RegisteredGuarantorCandidate[];
}) {
  const [state, formAction, pending] = useActionState<ActionResult | undefined, FormData>(
    attachRegisteredGuarantorAction,
    undefined,
  );

  const [selected, setSelected] = useState<string>('');

  /*
    The relationship, seeded from the register and still editable.

    The association already records how this person knows the borrower, so
    retyping it is work the screen can do. Editable because the same person is
    a wife on one loan and a business partner on another — and because the
    relationship this field posts is the one that goes onto *this* loan, where
    it is evidence of what the decision was made on.
  */
  const [relationship, setRelationship] = useState<string>('');

  const choose = (candidate: RegisteredGuarantorCandidate): void => {
    setSelected(candidate.guarantorId);
    setRelationship(candidate.relationshipToClient);
  };

  if (candidates.length === 0) {
    return (
      <p className="text-text-muted text-sm">
        This borrower has no guarantor registered on their profile. Capture the person
        they have brought instead — they are added to the borrower&rsquo;s register at the
        same time.
      </p>
    );
  }

  return (
    <div className="min-w-0 space-y-4">
      {state?.message !== undefined ? (
        <Alert tone={state.ok ? 'success' : 'danger'}>{state.message}</Alert>
      ) : null}

      <form action={formAction} className="min-w-0 space-y-3" noValidate>
        <input type="hidden" name="loanId" value={loanId} />

        <fieldset className="min-w-0 space-y-2">
          <legend className="text-text mb-2 text-sm font-medium">
            Registered against this borrower
          </legend>

          {candidates.map((candidate) => (
            <label
              key={candidate.guarantorId}
              className={`border-border flex min-w-0 cursor-pointer items-start gap-3 rounded-lg border p-3 ${
                candidate.eligible ? 'bg-surface' : 'bg-surface-sunken opacity-80'
              }`}
            >
              <input
                type="radio"
                name="guarantorId"
                value={candidate.guarantorId}
                disabled={!candidate.eligible}
                checked={selected === candidate.guarantorId}
                onChange={() => {
                  choose(candidate);
                }}
                className="accent-accent mt-1 h-5 w-5 shrink-0"
              />
              <span className="min-w-0 flex-1">
                <span className="text-text block font-medium break-words">
                  {candidate.fullName}
                </span>
                <span className="text-text-muted block text-sm">
                  {candidate.relationshipToClient}
                  {' · '}
                  {candidate.phone}
                  {' · '}
                  {candidate.occupation}
                  {' · '}
                  {candidate.location}
                </span>

                {candidate.eligible ? (
                  <span className="text-success mt-1 block text-sm">
                    Eligible to guarantee this loan.
                  </span>
                ) : (
                  <ul className="text-danger mt-1 list-disc space-y-0.5 pl-5 text-sm">
                    {candidate.reasons.map((reason) => (
                      <li key={reason}>
                        {describeGuarantorIneligibility(reason, {
                          guaranteeingCount: candidate.guaranteeingCount,
                        })}
                      </li>
                    ))}
                  </ul>
                )}
              </span>
            </label>
          ))}
        </fieldset>

        <RelationshipField
          error={state?.fieldErrors?.relationshipToClient?.[0]}
          value={relationship}
          onChange={(event) => {
            setRelationship(event.target.value);
          }}
        />

        <Button type="submit" disabled={pending || selected === ''} className="sm:w-auto">
          {pending ? 'Adding…' : 'Add this guarantor'}
        </Button>
      </form>
    </div>
  );
}

function ClientGuarantorPicker({
  loanId,
  candidates,
  searchTerm,
}: {
  readonly loanId: string;
  readonly candidates: readonly GuarantorCandidate[];
  readonly searchTerm: string;
}) {
  const [state, formAction, pending] = useActionState<ActionResult | undefined, FormData>(
    attachClientGuarantorAction,
    undefined,
  );

  const [selected, setSelected] = useState<string>('');

  return (
    <div className="min-w-0 space-y-4">
      {/*
        A plain GET form rather than a fetch. The search runs server-side under
        the caller's own policies, the result is bookmarkable, and there is no
        state to keep in step — the page simply re-renders with a different
        candidate list.
      */}
      <form method="get" className="min-w-0 space-y-1.5">
        <Label htmlFor="guarantor-search">Search the client register</Label>
        <div className="flex min-w-0 gap-2">
          <Input
            id="guarantor-search"
            name="g"
            type="search"
            inputMode="search"
            defaultValue={searchTerm}
            placeholder="Client number, name or phone"
          />
          <Button type="submit" variant="secondary" className="shrink-0 sm:w-auto">
            Search
          </Button>
        </div>
        <p className="text-text-muted text-sm">
          Clients who cannot guarantee this loan are listed with the reason, rather than
          hidden.
        </p>
      </form>

      {state?.message !== undefined ? (
        <Alert tone={state.ok ? 'success' : 'danger'}>{state.message}</Alert>
      ) : null}

      {candidates.length === 0 ? (
        <p className="text-text-muted text-sm">
          {searchTerm === ''
            ? 'Search for a client by number, name or phone.'
            : 'No client matches that search.'}
        </p>
      ) : (
        <form action={formAction} className="min-w-0 space-y-3" noValidate>
          <input type="hidden" name="loanId" value={loanId} />

          <fieldset className="min-w-0 space-y-2">
            <legend className="text-text mb-2 text-sm font-medium">
              Choose a guarantor
            </legend>

            {candidates.map((candidate) => (
              <label
                key={candidate.clientId}
                className={`border-border flex min-w-0 cursor-pointer items-start gap-3 rounded-lg border p-3 ${
                  candidate.eligible ? 'bg-surface' : 'bg-surface-sunken opacity-80'
                }`}
              >
                <input
                  type="radio"
                  name="guarantorClientId"
                  value={candidate.clientId}
                  disabled={!candidate.eligible}
                  checked={selected === candidate.clientId}
                  onChange={() => {
                    setSelected(candidate.clientId);
                  }}
                  className="accent-accent mt-1 h-5 w-5 shrink-0"
                />
                <span className="min-w-0 flex-1">
                  <span className="text-text block font-medium break-words">
                    {candidate.fullName}
                  </span>
                  <span className="text-text-muted block text-sm">
                    <span className="font-mono">{candidate.clientNumber}</span>
                    {' · '}
                    {candidate.phone}
                    {' · '}
                    {candidate.occupation}
                  </span>

                  {candidate.eligible ? (
                    <span className="text-success mt-1 block text-sm">
                      Eligible to guarantee this loan.
                    </span>
                  ) : (
                    <ul className="text-danger mt-1 list-disc space-y-0.5 pl-5 text-sm">
                      {candidate.reasons.map((reason) => (
                        <li key={reason}>
                          {describeGuarantorIneligibility(reason, {
                            guaranteeingCount: candidate.guaranteeingCount,
                            activeLoanCount: candidate.activeLoanCount,
                          })}
                        </li>
                      ))}
                    </ul>
                  )}
                </span>
              </label>
            ))}
          </fieldset>

          <RelationshipField error={state?.fieldErrors?.relationshipToClient?.[0]} />

          <Button
            type="submit"
            disabled={pending || selected === ''}
            className="sm:w-auto"
          >
            {pending ? 'Adding…' : 'Add this guarantor'}
          </Button>
        </form>
      )}
    </div>
  );
}

function ExternalGuarantorForm({ loanId }: { readonly loanId: string }) {
  const [state, formAction, pending] = useActionState<
    ExternalGuarantorResult | undefined,
    FormData
  >(attachExternalGuarantorAction, undefined);

  /*
    Guarantors the register may already hold for the person being captured.

    This form exists for somebody who is *not* in the register, and the picker
    above shows the ones who are — so reaching here with a match usually means
    the register holds them under a borrower this officer was not looking at.
    Shown rather than refused: namesakes are real, and so are households that
    share a handset. See ADR-076.
  */
  const possibleDuplicates = state?.possibleDuplicates;

  /**
   * Polytos Phase 4, Decision B's second list, entry 14, for the capture half.
   *
   * Eleven answers about a person standing at the counter — their name, sex,
   * date of birth, NIN, two phone numbers, where they live, what they do, who
   * pays them and how they know the borrower. This is the longest form in the
   * lending module, and `guarantors:create` was only granted to the counter in
   * Phase 2, so Phase 4 is the first time the person who re-types all of it is
   * also the person the client watched fail.
   */
  const { values, set, formRef } = useFormValues(
    {
      fullName: '',
      sex: '',
      dateOfBirth: '',
      nin: '',
      phone: '',
      alternativePhone: '',
      location: '',
      district: '',
      occupation: '',
      employerName: '',
      relationshipToClient: '',
      // Cleared on every success, so the next capture is asked again.
      confirmNotDuplicate: false,
    },
    state,
  );

  const fieldError = (name: string): string | undefined =>
    state?.fieldErrors?.[name]?.[0];

  /**
   * The text answers only. `confirmNotDuplicate` is a checkbox, so it is bound
   * by hand below; letting it through here would hand `<Field>` a boolean.
   */
  type TextField = {
    [Name in keyof typeof values]: (typeof values)[Name] extends string ? Name : never;
  }[keyof typeof values];

  const text = (name: TextField) => ({
    value: values[name],
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
      set(name, event.target.value);
    },
  });

  return (
    <form ref={formRef} action={formAction} className="min-w-0 space-y-4" noValidate>
      <input type="hidden" name="loanId" value={loanId} />

      {/* The duplicate block below carries the same sentence and the records
          with it, so showing both would be the sentence above its own
          evidence. */}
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
                <span className="block">
                  {GUARANTOR_DUPLICATE_REASONS[match.matchReason]}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-3">
            If this is the same person, attach them from the register above rather than
            capturing them a second time — one person entered twice carries their
            obligations under two names, and the concentration this register exists to
            show stops being visible.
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

      {/*
        Five questions, and the register's own registration asks the same
        five. Sex, date of birth, a second number, district, occupation and
        employer were asked here until December 2026 and read by nothing; the
        columns and every answer already in them remain.
      */}
      <FormSection title="Who they are">
        <Field
          label="Full name"
          name="fullName"
          required
          error={fieldError('fullName')}
          {...text('fullName')}
        />
        <Field
          label="Phone number"
          name="phone"
          inputMode="tel"
          required
          hint="07xx xxx xxx, or +256…"
          error={fieldError('phone')}
          {...text('phone')}
        />
        <Field
          label="National Identification Number"
          name="nin"
          hint="Copy it from the card. 14 characters, beginning CM or CF. Without it, approval of any loan this person guarantees is refused."
          error={fieldError('nin')}
          {...text('nin')}
        />
        <Field
          label="Location"
          name="location"
          required
          hint="Village, area or trading centre."
          error={fieldError('location')}
          {...text('location')}
        />
        <FullWidth>
          <RelationshipField
            error={fieldError('relationshipToClient')}
            value={values.relationshipToClient}
            onChange={(event) => {
              set('relationshipToClient', event.target.value);
            }}
          />
        </FullWidth>
      </FormSection>

      <Button type="submit" disabled={pending} className="sm:w-auto">
        {pending ? 'Saving…' : 'Add this guarantor'}
      </Button>

      <p className="text-text-muted text-sm">
        A photograph and the signed undertaking are attached once this guarantor is saved.
      </p>
    </form>
  );
}

/**
 * The relationship to the borrower.
 *
 * A datalist rather than a select: the common relationships are offered and
 * anything may be typed, because a lending business meets relationships no
 * list anticipates. The column is free text with a not-blank constraint, and
 * this is that rule in the layer a person sees.
 */
function RelationshipField({
  error,
  value,
  onChange,
}: {
  readonly error?: string;
  /**
   * Optional, and used by one of the two callers. The client picker below
   * posts a relationship for a guarantor it did not capture, and that form
   * holds nothing else worth keeping; the capture form holds the five and
   * passes the pair. An always-controlled input would have forced the
   * picker to carry state it has no use for.
   */
  readonly value?: string;
  readonly onChange?: (event: React.ChangeEvent<HTMLInputElement>) => void;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor="relationship" required>
        Relationship to the borrower
      </Label>
      <Input
        id="relationship"
        name="relationshipToClient"
        list="guarantor-relationships"
        required
        invalid={error !== undefined}
        placeholder="Brother, neighbour, business partner…"
        {...(value === undefined ? {} : { value, onChange })}
      />
      <datalist id="guarantor-relationships">
        {COMMON_GUARANTOR_RELATIONSHIPS.map((relationship) => (
          <option key={relationship} value={relationship} />
        ))}
      </datalist>
      {error !== undefined ? (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function Detail({
  label,
  children,
}: {
  readonly label: string;
  readonly children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-text-muted">{label}</dt>
      <dd className="text-text mt-0.5 break-words">{children}</dd>
    </div>
  );
}

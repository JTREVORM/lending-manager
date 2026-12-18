'use client';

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
import { SelectField } from '@/components/clients/select-field';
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
} from '@/lib/domain/guarantor';
import { formatRecordedDate } from '@/lib/domain/client';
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
  canLink,
  canCreate,
  requiredCount,
}: {
  readonly loanId: string;
  readonly guarantors: readonly LoanGuarantor[];
  readonly candidates: readonly GuarantorCandidate[];
  /** The borrower's own registered guarantors, offered before the rest. */
  readonly registered: readonly RegisteredGuarantorCandidate[];
  readonly searchTerm: string;
  readonly terms: GuarantorConsentTerms | null;
  readonly editable: boolean;
  readonly canLink: boolean;
  readonly canCreate: boolean;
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
                canLink={canLink}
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
  canLink,
}: {
  readonly loanId: string;
  readonly guarantor: LoanGuarantor;
  readonly terms: GuarantorConsentTerms | null;
  readonly editable: boolean;
  readonly canLink: boolean;
}) {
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

      <dl className="grid min-w-0 gap-3 text-sm sm:grid-cols-2">
        <Detail label="Phone">
          <PhoneValue value={guarantor.phone} />
        </Detail>
        <Detail label="Occupation">{guarantor.occupation ?? '—'}</Detail>
        <Detail label="Employer or business">{guarantor.employerName ?? '—'}</Detail>
        <Detail label="Location">
          {guarantor.location ?? '—'}
          {guarantor.district === null ? '' : `, ${guarantor.district}`}
        </Detail>
        <Detail label="Identification on file">
          {guarantor.hasIdentification ? 'Yes' : 'No — approval will be refused'}
        </Detail>
        <Detail label="Documents filed">{String(guarantor.documentCount)}</Detail>
      </dl>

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
      ) : editable && canLink ? (
        <ConsentForm loanId={loanId} guarantor={guarantor} terms={terms} />
      ) : (
        <Alert tone="warning">
          This guarantor has not signed the undertaking.
          {editable
            ? ''
            : ' The application has left draft, so it can no longer be taken here.'}
        </Alert>
      )}

      {editable && canLink && !guarantor.consentSigned ? (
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
          them, or somebody new. A new guarantor is captured here and appears in the
          guarantor register and on the borrower&rsquo;s profile straight away — there is
          no need to register them first.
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

      <FormSection
        title="Who they are"
        description="Captured here and added to the guarantor register at the same time."
      >
        <Field
          label="Full name"
          name="fullName"
          required
          error={fieldError('fullName')}
          {...text('fullName')}
        />
        <SelectField
          label="Sex"
          name="sex"
          required
          options={[
            { value: '', label: 'Select…' },
            { value: 'female', label: 'Female' },
            { value: 'male', label: 'Male' },
          ]}
          error={fieldError('sex')}
          onValueChange={(value) => {
            set('sex', value);
          }}
        />
        <Field
          label="Date of birth"
          name="dateOfBirth"
          type="date"
          required
          error={fieldError('dateOfBirth')}
          {...text('dateOfBirth')}
        />
        <Field
          label="National Identification Number"
          name="nin"
          hint="14 letters and digits. Approval is refused without one on file."
          error={fieldError('nin')}
          {...text('nin')}
        />
      </FormSection>

      <FormSection title="How to reach them">
        <Field
          label="Phone"
          name="phone"
          inputMode="tel"
          required
          error={fieldError('phone')}
          {...text('phone')}
        />
        <Field
          label="Alternative phone"
          name="alternativePhone"
          inputMode="tel"
          error={fieldError('alternativePhone')}
          {...text('alternativePhone')}
        />
        <Field
          label="Location"
          name="location"
          required
          hint="Village or area."
          error={fieldError('location')}
          {...text('location')}
        />
        <Field
          label="District"
          name="district"
          error={fieldError('district')}
          {...text('district')}
        />
      </FormSection>

      <FormSection title="What they do">
        <Field
          label="Occupation"
          name="occupation"
          required
          error={fieldError('occupation')}
          {...text('occupation')}
        />
        <Field
          label="Employer or business"
          name="employerName"
          hint="Who pays them, or the business they trade as."
          error={fieldError('employerName')}
          {...text('employerName')}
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
        A photograph, their identification and the signed undertaking are attached once
        this guarantor is saved.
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
   * holds nothing else worth keeping; the capture form holds eleven answers
   * and passes the pair. An always-controlled input would have forced the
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

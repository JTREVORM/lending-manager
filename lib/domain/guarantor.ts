/**
 * Guaranteeing a loan: who may, what they sign, and how to say why not.
 *
 * Pure. The rules themselves live in the database —
 * `loan_guarantors_check_eligibility` refuses the write and
 * `validate_loan_for_approval` refuses the approval, both re-evaluated at the
 * moment that matters. What is here is the vocabulary the screens use to
 * explain those rules to the person filling in the form.
 *
 * ## Why the reasons are codes rather than sentences
 *
 * `public.guarantor_candidates` returns `reasons` as an array of codes, which
 * means the database says *what* is wrong and this module says *how to put
 * it*. A sentence crossing that boundary would be a user-facing string stored
 * in a migration, changeable only by a schema change, and untranslatable.
 */

/** How a guarantor is identified: an existing borrower, or somebody new. */
export const GUARANTOR_SUBJECT_KINDS = ['client', 'external'] as const;

export type GuarantorSubjectKind = (typeof GUARANTOR_SUBJECT_KINDS)[number];

export function isGuarantorSubjectKind(value: unknown): value is GuarantorSubjectKind {
  return (
    typeof value === 'string' &&
    (GUARANTOR_SUBJECT_KINDS as readonly string[]).includes(value)
  );
}

export const GUARANTOR_SUBJECT_LABELS: Readonly<Record<GuarantorSubjectKind, string>> = {
  client: 'Existing client',
  external: 'External guarantor',
};

/**
 * Why a client may not back a particular application.
 *
 * `not_active_*` is a family rather than a value: the database appends the
 * client's own status, so a suspended client and a blacklisted one are
 * distinguishable without this list having to track the client status enum.
 */
export const GUARANTOR_INELIGIBILITY_REASONS = [
  'is_borrower',
  'already_attached',
  'clients_not_allowed',
  'underage',
  'no_identification',
  'has_active_loan',
  'in_arrears',
  'guarantee_limit',
  // `registered_guarantor_candidates` returns this one and
  // `guarantor_candidates` does not: a client cannot be archived out of the
  // candidate set, because the query excludes archived clients already.
  'guarantor_archived',
] as const;

export type GuarantorIneligibilityReason =
  (typeof GUARANTOR_INELIGIBILITY_REASONS)[number];

/**
 * What to tell the person looking at the screen.
 *
 * Written so that a staff member can act on it. "Not eligible" sends somebody
 * to look up a rule; "already guarantees 2 active loans, which is the limit"
 * lets them pick somebody else and get on with their morning.
 */
export function describeGuarantorIneligibility(
  reason: string,
  context?: {
    readonly guaranteeingCount?: number;
    readonly activeLoanCount?: number;
    readonly minAgeYears?: number;
  },
): string {
  if (reason.startsWith('not_active_')) {
    const status = reason.slice('not_active_'.length);
    return `This client is ${status} and cannot guarantee a loan.`;
  }

  switch (reason) {
    case 'is_borrower':
      return 'This is the borrower. Nobody can guarantee their own loan.';
    case 'already_attached':
      return 'Already a guarantor on this application.';
    case 'clients_not_allowed':
      return 'The business does not currently permit a borrower to guarantee another borrower’s loan.';
    case 'underage':
      return context?.minAgeYears === undefined
        ? 'Below the age the business requires of a guarantor.'
        : `Under ${String(context.minAgeYears)}, the age the business requires of a guarantor.`;
    case 'guarantor_archived':
      return 'This guarantor has been archived and cannot stand for a loan.';
    case 'no_identification':
      return 'No identification on file. A guarantor needs a recorded NIN.';
    case 'has_active_loan':
      return context?.activeLoanCount === undefined || context.activeLoanCount <= 1
        ? 'Has an outstanding loan of their own.'
        : `Has ${String(context.activeLoanCount)} outstanding loans of their own.`;
    case 'in_arrears':
      return 'Behind on their own repayments.';
    case 'guarantee_limit':
      return context?.guaranteeingCount === undefined
        ? 'Already guarantees as many active loans as the business permits.'
        : `Already guarantees ${String(context.guaranteeingCount)} active loans, which is the limit the business permits.`;
    default:
      // An unrecognised code is still worth showing: it is a rule somebody
      // added, and silently dropping it would present an ineligible candidate
      // as eligible.
      return 'Not eligible to guarantee this loan.';
  }
}

/**
 * The relationships a guarantor commonly has to a borrower.
 *
 * Offered as suggestions, not enforced: the column is free text with a
 * not-blank constraint, because a lending business meets relationships no
 * list anticipates. The screen offers these and accepts anything.
 */
export const COMMON_GUARANTOR_RELATIONSHIPS = [
  'Spouse',
  'Parent',
  'Child',
  'Brother',
  'Sister',
  'Relative',
  'Friend',
  'Neighbour',
  'Business partner',
  'Employer',
  'Colleague',
] as const;

/**
 * Is this consent complete enough to be relied on?
 *
 * The same rule as the `loan_guarantors_consent_complete` constraint, stated
 * here so the form can say what is missing before the database refuses it.
 * A consent is all of its parts or none of them: a date with no signatory, or
 * a signatory with no witness, is not something anybody could enforce.
 */
export function consentIsComplete(input: {
  readonly signatureName: string | null;
  readonly witnessName: string | null;
  readonly consentedAt: string | null;
  readonly termsVersion: string | null;
}): boolean {
  return (
    input.consentedAt !== null &&
    input.termsVersion !== null &&
    input.signatureName !== null &&
    input.signatureName.trim() !== '' &&
    input.witnessName !== null &&
    input.witnessName.trim() !== ''
  );
}

// ---------------------------------------------------------------------------
// What an approval will refuse a guarantor for
// ---------------------------------------------------------------------------

/**
 * The facts `validate_loan_for_approval` requires of every guarantor on an
 * application.
 *
 * One entry per clause of the `guarantor_incomplete` test in
 * `validate_loan_for_approval_internal`, plus two the same function reports
 * under codes of their own: the undertaking, as `guarantor_consent_missing`,
 * and the date of birth, as `guarantor_age_unknown`.
 *
 * ## Why `date_of_birth` is here, when registration does not ask for it
 *
 * `20261219000100` relaxed the NOT NULL so the five-question form could write
 * a legal record. That left `guarantor_min_age_years` unenforceable: the three
 * functions that compared a date against it were each written so that an
 * absent date passes, and the approval rule did not read one at all. So from
 * 19 December nobody registered as a guarantor had an age rule applied to
 * them — F08. `20261221000200` makes the approval refuse an unknown age.
 *
 * It belongs on this list and not on the registration form for the same reason
 * the identification number does: it is a condition of *approval*, asked for
 * on the loan workbench by the form that exists to supply what an approval is
 * waiting for. Five questions is still five questions.
 *
 * ## Why `occupation` is not here
 *
 * It was the fifth clause until `20261219000100` removed it: a credit
 * decision does not turn on whether anybody wrote down what a guarantor does
 * for a living, and the five-question registration stopped asking. This list
 * went on naming it, so every guarantor registered by the new form was
 * reported on the loan screen as missing a field no form offered and no rule
 * read — and the one form offered to supply it has no occupation input, so
 * the warning could not be cleared. That is the shape of the defect LN260050
 * is a record of: an unnamed, unfixable blocker, answered by registering the
 * person a second time.
 *
 * The column and every answer already in it remain, and the loan screen still
 * shows one where a record holds it. Nothing requires one.
 */
export const GUARANTOR_REQUIREMENTS = [
  'phone',
  'location',
  'relationship',
  'identification',
  'date_of_birth',
  'undertaking',
] as const;

export type GuarantorRequirement = (typeof GUARANTOR_REQUIREMENTS)[number];

/**
 * What this guarantor is still missing, in the order the screen reads best.
 *
 * ## Why a list rather than a count
 *
 * The database answers `guarantor_incomplete: 1` — one guarantor on this
 * application is incomplete. That is the right answer for a validator and the
 * wrong one for a person: on LN260050 it sent a Secretary/Treasurer looking
 * at a complete-looking record for an unnamed defect, and what they did next
 * was register the guarantor a second time. The clauses are reproduced here so
 * the screen can say *which* person and *which* fact, and offer the form that
 * supplies it.
 *
 * Kept deliberately in step with the SQL: the four `btrim(coalesce(…, ''))
 * = ''` clauses there are `trim() === ''` here, identification is the
 * existence of a row in
 * `guarantor_identities` or `client_identities`, which the read already
 * resolves into `hasIdentification`, and the date of birth is the
 * `coalesce(c.date_of_birth, g.date_of_birth) is null` of
 * `guarantor_age_unknown`. `tests/unit/guarantor-requirements.test.ts`
 * asserts the pairing clause by clause; `tests/db/loan-lifecycle.test.ts`
 * asserts that the database agrees.
 *
 * Being under the minimum age is deliberately *not* here. It is not a missing
 * fact and no form supplies it: the answer is a different guarantor, which is
 * why the approval reports it as `guarantor_underage` rather than folding it
 * in with what is absent.
 */
export function missingGuarantorRequirements(guarantor: {
  readonly phone: string | null;
  readonly location: string | null;
  readonly relationshipToClient: string | null;
  readonly hasIdentification: boolean;
  readonly dateOfBirth: string | null;
  readonly consentSigned: boolean;
}): readonly GuarantorRequirement[] {
  const blank = (value: string | null): boolean => (value ?? '').trim() === '';

  return GUARANTOR_REQUIREMENTS.filter((requirement) => {
    switch (requirement) {
      case 'phone':
        return blank(guarantor.phone);
      case 'location':
        return blank(guarantor.location);
      case 'relationship':
        return blank(guarantor.relationshipToClient);
      case 'identification':
        return !guarantor.hasIdentification;
      case 'date_of_birth':
        return blank(guarantor.dateOfBirth);
      case 'undertaking':
        return !guarantor.consentSigned;
    }
  });
}

/** What to call the missing thing, where a person is reading. */
export function describeGuarantorRequirement(requirement: GuarantorRequirement): string {
  switch (requirement) {
    case 'phone':
      return 'a telephone number';
    case 'location':
      return 'a home or business location';
    case 'relationship':
      return 'how they are related to the borrower';
    case 'identification':
      return 'a National Identification Number on file';
    case 'date_of_birth':
      return 'a date of birth, so their age can be confirmed';
    case 'undertaking':
      return 'a signed undertaking';
  }
}

/**
 * Where the missing thing is supplied.
 *
 * `record` is the guarantor's own file — the same fields whoever registered
 * them typed, editable from the application page whatever the loan's status,
 * because it describes the person rather than the agreement. `application` is
 * the loan's own row: the relationship this guarantor stands in on *this*
 * loan, and the undertaking signed for it.
 */
export function guarantorRequirementLivesOn(
  requirement: GuarantorRequirement,
): 'record' | 'application' {
  switch (requirement) {
    case 'phone':
    case 'location':
    case 'identification':
    case 'date_of_birth':
      return 'record';
    case 'relationship':
    case 'undertaking':
      return 'application';
  }
}

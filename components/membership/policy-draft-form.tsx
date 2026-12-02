'use client';

import { useActionState, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Field, SelectField } from '@/components/ui/field';
import {
  createPolicyDraftAction,
  updatePolicyDraftAction,
  type PolicyWriteResult,
} from '@/lib/membership/policy-actions';
import type { MembershipPolicy } from '@/lib/data/membership';

/**
 * The membership programme's own terms, as a form.
 *
 * ## Blank means "not decided", and the form says so
 *
 * Fifteen of these answers may be left open, and the database records an open
 * question as NULL. So every one of them offers an explicit
 * *"Not decided yet"* choice rather than defaulting to the first option in the
 * list. A select that quietly pre-picked "Flat" would be this screen deciding
 * the business's lending terms on its behalf, and nothing here is entitled to
 * do that.
 *
 * The distinction matters twice over. `Blocked`, `No separate yearly ceiling`
 * and `0` are **answers** — a client who picks one has decided something, and
 * the programme is ready to run on it. Only an empty field is an absence. The
 * database's readiness columns are generated from exactly that difference, and
 * approval freezes whichever it finds.
 *
 * ## Why one long form rather than a wizard
 *
 * Because approval freezes the lot. A wizard that let somebody approve after
 * step two would be the trap this screen exists to remove; a single page shows
 * the whole of what is about to be frozen, with the review panel beside it
 * counting what is still open.
 *
 * Every figure below starts empty on a new version and pre-filled from the
 * stored row on an existing one. No amount is suggested.
 */

/** The unanswered option every open decision carries. */
const UNDECIDED = { value: '', label: 'Not decided yet' } as const;

export interface PolicyChoice {
  readonly value: string;
  readonly label: string;
}

/**
 * The vocabularies the selects offer.
 *
 * Passed in rather than imported, so this client component pulls no part of
 * lib/domain/membership into the browser bundle. The server page reads them
 * from the domain, which stays the one place each vocabulary is spelled.
 */
export interface PolicyVocabularies {
  readonly interestBasis: readonly PolicyChoice[];
  readonly interestMethod: readonly PolicyChoice[];
  readonly savingsWithdrawal: readonly PolicyChoice[];
  readonly profitDistribution: readonly PolicyChoice[];
}

function withUndecided(choices: readonly PolicyChoice[]): readonly PolicyChoice[] {
  return [UNDECIDED, ...choices];
}

/** A stored value as a form default: `null` becomes an empty field. */
function text(value: number | string | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  return String(value);
}

export function PolicyDraftForm({
  policy,
  vocabularies,
}: {
  readonly policy?: MembershipPolicy;
  readonly vocabularies: PolicyVocabularies;
}) {
  const editing = policy !== undefined;

  const [result, submit, pending] = useActionState<
    PolicyWriteResult | undefined,
    FormData
  >(editing ? updatePolicyDraftAction : createPolicyDraftAction, undefined);

  const error = (name: string): string | undefined => result?.fieldErrors?.[name]?.[0];

  // The yearly medical ceiling is only a number when the mode says it is, and
  // the table's own CHECK says the same. Held in state so the field appears
  // and disappears as the choice is made rather than after a round trip.
  const [capMode, setCapMode] = useState<string>(text(policy?.medicalBenefitCapMode));
  const [qualificationBasis, setQualificationBasis] = useState<string>(
    text(policy?.benefitQualificationBasis),
  );

  return (
    <form action={submit} className="min-w-0 space-y-6">
      {editing ? <input type="hidden" name="policyId" value={policy.id} /> : null}

      <Card className="p-4">
        <CardHeader
          as="h2"
          title="The version"
          description="A version number and a title, so the terms somebody was enrolled under can be named."
        />
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          {editing ? (
            <Field
              label="Version"
              name="versionDisplay"
              defaultValue={policy.version}
              disabled
              hint="A version number cannot be changed once the draft exists."
            />
          ) : (
            <Field
              label="Version"
              name="version"
              required
              placeholder="3.0"
              hint="Two numbers separated by a dot, e.g. 3.0."
              error={error('version')}
            />
          )}
          <Field
            label="Title"
            name="title"
            required
            defaultValue={policy?.title ?? ''}
            placeholder="Membership programme terms"
            error={error('title')}
          />
        </div>
      </Card>

      <Card className="p-4">
        <CardHeader
          as="h2"
          title="Joining and savings"
          description="What it costs to join, and what a member is expected to save."
        />
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <Field
            label="Registration fee (UGX)"
            name="registrationFee"
            required
            inputMode="numeric"
            defaultValue={text(policy?.registrationFee)}
            hint="Taken once, when the member is enrolled."
            error={error('registrationFee')}
          />
          <Field
            label="Monthly savings minimum (UGX)"
            name="monthlySavingsMinimum"
            required
            inputMode="numeric"
            defaultValue={text(policy?.monthlySavingsMinimum)}
            error={error('monthlySavingsMinimum')}
          />
          <Field
            label="Qualifying months of savings"
            name="savingsQualifyingMonths"
            required
            inputMode="numeric"
            defaultValue={text(policy?.savingsQualifyingMonths)}
            hint="How many months a member must save before they qualify to borrow."
            error={error('savingsQualifyingMonths')}
          />
          <SelectField
            label="Must the qualifying months be consecutive?"
            name="qualifyingMonthsConsecutive"
            defaultValue={text(policy?.qualifyingMonthsConsecutive)}
            options={[
              UNDECIDED,
              { value: 'yes', label: 'Yes — an unbroken run' },
              { value: 'no', label: 'No — any months count' },
            ]}
            hint="Member savings stay closed until this is answered."
            error={error('qualifyingMonthsConsecutive')}
          />
          <SelectField
            label="May savings be withdrawn while a member loan is running?"
            name="savingsWithdrawalWithActiveLoan"
            defaultValue={text(policy?.savingsWithdrawalWithActiveLoan)}
            options={withUndecided(vocabularies.savingsWithdrawal)}
            hint="Member savings stay closed until this is answered."
            error={error('savingsWithdrawalWithActiveLoan')}
          />
        </div>
      </Card>

      <Card className="p-4">
        <CardHeader
          as="h2"
          title="Member lending"
          description="The terms on which a member may borrow against their savings."
        />
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <Field
            label="Member loan rate (basis points)"
            name="memberLoanInterestRateBps"
            required
            inputMode="numeric"
            defaultValue={text(policy?.memberLoanInterestRateBps)}
            hint="500 is 5%."
            error={error('memberLoanInterestRateBps')}
          />
          <SelectField
            label="Is that rate charged per month or once per loan?"
            name="interestBasis"
            defaultValue={text(policy?.interestBasis)}
            options={withUndecided(vocabularies.interestBasis)}
            hint="Member lending stays closed until this is answered."
            error={error('interestBasis')}
          />
          <SelectField
            label="How is member loan interest calculated?"
            name="interestMethod"
            defaultValue={text(policy?.interestMethod)}
            options={withUndecided(vocabularies.interestMethod)}
            hint="Member lending stays closed until this is answered."
            error={error('interestMethod')}
          />
          <Field
            label="Borrowing limit against savings (basis points)"
            name="savingsToLoanMultiplierBps"
            inputMode="numeric"
            defaultValue={text(policy?.savingsToLoanMultiplierBps)}
            hint="20000 lets a member borrow twice their savings. Leave empty if undecided."
            error={error('savingsToLoanMultiplierBps')}
          />
          <Field
            label="Longest member loan term (months)"
            name="memberLoanMaxTermMonths"
            required
            inputMode="numeric"
            defaultValue={text(policy?.memberLoanMaxTermMonths)}
            error={error('memberLoanMaxTermMonths')}
          />
          <Field
            label="Longest weekly-repayment term (months)"
            name="memberLoanWeeklyCadenceMaxMonths"
            required
            inputMode="numeric"
            defaultValue={text(policy?.memberLoanWeeklyCadenceMaxMonths)}
            hint="Cannot exceed the longest member loan term."
            error={error('memberLoanWeeklyCadenceMaxMonths')}
          />
          <Field
            label="Longest non-member loan term (months)"
            name="nonMemberLoanMaxTermMonths"
            required
            inputMode="numeric"
            defaultValue={text(policy?.nonMemberLoanMaxTermMonths)}
            error={error('nonMemberLoanMaxTermMonths')}
          />
        </div>
      </Card>

      <Card className="p-4">
        <CardHeader
          as="h2"
          title="Benefits"
          description="Medical, condolence and bereavement support, and the limits on them."
        />
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <Field
            label="Medical benefit rate (basis points)"
            name="medicalBenefitRateBps"
            required
            inputMode="numeric"
            defaultValue={text(policy?.medicalBenefitRateBps)}
            hint="500 pays 5% of the hospital bill."
            error={error('medicalBenefitRateBps')}
          />
          <Field
            label="Minimum admission (days)"
            name="medicalBenefitMinAdmissionDays"
            required
            inputMode="numeric"
            defaultValue={text(policy?.medicalBenefitMinAdmissionDays)}
            hint="A shorter stay does not qualify. 0 means any admission qualifies."
            error={error('medicalBenefitMinAdmissionDays')}
          />
          <Field
            label="Family condolence benefit (UGX)"
            name="familyCondolenceBenefit"
            required
            inputMode="numeric"
            defaultValue={text(policy?.familyCondolenceBenefit)}
            hint="Paid on the death of a member's family member. 0 means the business pays none."
            error={error('familyCondolenceBenefit')}
          />
          <Field
            label="Member bereavement benefit (UGX)"
            name="memberBereavementBenefit"
            required
            inputMode="numeric"
            defaultValue={text(policy?.memberBereavementBenefit)}
            hint="Paid on the death of the member. 0 means the business pays none."
            error={error('memberBereavementBenefit')}
          />

          <SelectField
            label="Is there a yearly ceiling on the medical benefit?"
            name="medicalBenefitCapMode"
            value={capMode}
            onChange={(event) => setCapMode(event.target.value)}
            options={[
              UNDECIDED,
              { value: 'amount', label: 'Yes — a yearly ceiling' },
              { value: 'no_separate_cap', label: 'No separate yearly ceiling' },
            ]}
            hint="Choosing “no separate ceiling” is a decision and opens benefits. Leaving this empty keeps them closed."
            error={error('medicalBenefitCapMode')}
          />
          {capMode === 'amount' ? (
            <Field
              label="Yearly medical ceiling (UGX)"
              name="medicalBenefitAnnualCap"
              required
              inputMode="numeric"
              defaultValue={text(policy?.medicalBenefitAnnualCap)}
              hint="The most the medical benefit pays one member in a year."
              error={error('medicalBenefitAnnualCap')}
            />
          ) : (
            <input type="hidden" name="medicalBenefitAnnualCap" value="" />
          )}

          <Field
            label="Medical claims a member may make in a year"
            name="medicalBenefitClaimsPerYear"
            inputMode="numeric"
            defaultValue={text(policy?.medicalBenefitClaimsPerYear)}
            hint="Benefits stay closed until this is answered. Leave empty if undecided."
            error={error('medicalBenefitClaimsPerYear')}
          />
          <SelectField
            label="How is the benefit year measured?"
            name="medicalBenefitYearBasis"
            defaultValue={text(policy?.medicalBenefitYearBasis)}
            options={[
              UNDECIDED,
              { value: 'calendar_year', label: 'The calendar year' },
              {
                value: 'enrolment_anniversary',
                label: "The member's joining anniversary",
              },
            ]}
            hint="Benefits stay closed until this is answered."
            error={error('medicalBenefitYearBasis')}
          />

          <SelectField
            label="When may a member first claim a benefit?"
            name="benefitQualificationBasis"
            value={qualificationBasis}
            onChange={(event) => setQualificationBasis(event.target.value)}
            options={[
              UNDECIDED,
              { value: 'waiting_period_days', label: 'After a waiting period' },
              {
                value: 'savings_qualifying_months',
                label: 'Once they have saved for the qualifying months',
              },
            ]}
            hint="Benefits stay closed until this is answered."
            error={error('benefitQualificationBasis')}
          />
          {qualificationBasis === 'waiting_period_days' ? (
            <Field
              label="Waiting period (days)"
              name="benefitWaitingPeriodDays"
              required
              inputMode="numeric"
              defaultValue={text(policy?.benefitWaitingPeriodDays)}
              error={error('benefitWaitingPeriodDays')}
            />
          ) : (
            <Field
              label="Waiting period (days)"
              name="benefitWaitingPeriodDays"
              inputMode="numeric"
              defaultValue={text(policy?.benefitWaitingPeriodDays)}
              hint="Only used when the answer above is a waiting period."
              error={error('benefitWaitingPeriodDays')}
            />
          )}

          <Field
            label="Death confirmations required"
            name="deathConfirmationsRequired"
            inputMode="numeric"
            defaultValue={text(policy?.deathConfirmationsRequired)}
            hint="How many members must confirm a death before a condolence or bereavement benefit is paid. Benefits stay closed until this is answered."
            error={error('deathConfirmationsRequired')}
          />
        </div>
      </Card>

      <Card className="p-4">
        <CardHeader
          as="h2"
          title="Profit sharing and meetings"
          description="The year-end share, and the fine for missing a meeting."
        />
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <SelectField
            label="How is the year-end profit share calculated?"
            name="profitDistributionBasis"
            defaultValue={text(policy?.profitDistributionBasis)}
            options={withUndecided(vocabularies.profitDistribution)}
            hint="Profit sharing stays closed until this is answered."
            error={error('profitDistributionBasis')}
          />
          <Field
            label="Meeting absence fine (UGX)"
            name="meetingAbsenceFine"
            inputMode="numeric"
            defaultValue={text(policy?.meetingAbsenceFine)}
            hint="0 means no fine is charged. This is frozen on approval too, so set it now if it will ever be used."
            error={error('meetingAbsenceFine')}
          />
        </div>
      </Card>

      <Card className="p-4">
        <CardHeader
          as="h2"
          title="Notes"
          description="Optional, and kept with the version."
        />
        <div className="mt-3">
          <Field
            label="Notes"
            name="notes"
            defaultValue={policy?.notes ?? ''}
            error={error('notes')}
          />
        </div>
      </Card>

      {result ? (
        <Alert tone={result.ok ? 'success' : 'danger'}>{result.message}</Alert>
      ) : null}

      <Button type="submit" disabled={pending}>
        {pending ? 'Saving…' : editing ? 'Save the draft' : 'Create the draft'}
      </Button>
    </form>
  );
}

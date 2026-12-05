'use client';

import { useActionState } from 'react';

import { Field, SelectField } from '@/components/ui/field';
import { FormSection } from '@/components/clients/form-section';
import { useSettingsFormValues } from '@/components/ui/form-values';
import {
  AvailabilitySwitch,
  RetrospectiveConfirmation,
  SettingsEffects,
  SettingsFooter,
} from '@/components/membership/settings/settings-shell';
import type { ActionResult } from '@/lib/auth/actions';
import { MEMBERSHIP_SETTINGS } from '@/lib/domain/membership-settings';
import { saveBenefitSettingsAction } from '@/lib/membership/settings-actions';

/**
 * Benefit settings — §4's fourth list.
 *
 * ## Three benefits, and they do not fail together
 *
 * The business pays three things: a share of a hospital bill, a payment on
 * the death of a member's family member, and a payment on the death of a
 * member. The medical one needs a yearly ceiling, a claim count and a year
 * basis; the two death benefits need neither. The database split that gate
 * into three for exactly this reason, and the section is laid out to match —
 * so an Owner who has not settled the medical ceiling can still see that
 * condolence and bereavement are open.
 *
 * ## The ceiling is a question with two answers, and "none" is one of them
 *
 * *"5% of the bill"* with no ceiling is an uncapped liability, and silence is
 * not an approval of one. So the control asks whether there is a ceiling at
 * all, and "No yearly ceiling" is a decision the business can record — it is
 * not the same as leaving the question open, and the database keeps the two
 * apart (`medical_benefit_cap_mode` null versus `'no_separate_cap'`).
 */
export function BenefitSettingsForm({
  stored,
  decidedClaims,
}: {
  readonly stored: {
    readonly benefitsOffered: boolean;
    readonly benefitsWithheldReason: string;
    readonly medicalBenefitRate: string;
    readonly medicalBenefitMinAdmissionDays: string;
    readonly medicalBenefitCapMode: string;
    readonly medicalBenefitAnnualCap: string;
    readonly medicalBenefitClaimsPerYear: string;
    readonly medicalBenefitYearBasis: string;
    readonly benefitQualificationBasis: string;
    readonly benefitWaitingPeriodDays: string;
    readonly familyCondolenceBenefit: string;
    readonly memberBereavementBenefit: string;
    readonly deathConfirmationsRequired: string;
  };
  readonly decidedClaims: number;
}) {
  const [result, submit, pending] = useActionState<ActionResult | undefined, FormData>(
    saveBenefitSettingsAction,
    undefined,
  );

  const { values, set, formRef } = useSettingsFormValues(
    { ...stored, confirmAffectsExistingMembers: false },
    result,
  );

  const errors = result?.fieldErrors ?? {};
  const errorFor = (field: string): string | undefined => errors[field]?.[0];

  const withdrawing = stored.benefitsOffered && !values.benefitsOffered;
  const needsConfirmation = withdrawing && decidedClaims > 0;

  return (
    <form ref={formRef} action={submit} className="min-w-0 space-y-4">
      <FormSection
        title="Benefits availability"
        description="Whether the business is paying membership benefits at the moment."
      >
        <AvailabilitySwitch
          settingKey="benefitsOffered"
          name="benefitsOffered"
          reasonName="benefitsWithheldReason"
          offered={values.benefitsOffered}
          onOfferedChange={(value) => set('benefitsOffered', value)}
          reason={values.benefitsWithheldReason}
          onReasonChange={(value) => set('benefitsWithheldReason', value)}
          error={errorFor('benefitsOffered')}
          reasonError={errorFor('benefitsWithheldReason')}
          inUse={
            needsConfirmation
              ? `${String(decidedClaims)} benefit claim${decidedClaims === 1 ? '' : 's'} ${decidedClaims === 1 ? 'has' : 'have'} been decided. Closing benefits stops new claims being assessed; decisions already taken and amounts already paid stand.`
              : undefined
          }
        />

        {needsConfirmation ? (
          <RetrospectiveConfirmation
            checked={values.confirmAffectsExistingMembers}
            onChange={(value) => set('confirmAffectsExistingMembers', value)}
            what="I understand that closing benefits stops new claims being assessed. Decisions already taken and amounts already paid are unaffected."
          />
        ) : null}
      </FormSection>

      <FormSection
        title="Hospital admission — the medical benefit"
        description="What the business pays towards an eligible hospital bill, and the limits on it."
      >
        <Field
          label={`${MEMBERSHIP_SETTINGS.medicalBenefitRate?.label ?? 'Share of the bill'} (%)`}
          name="medicalBenefitRate"
          required
          inputMode="decimal"
          value={values.medicalBenefitRate}
          error={errorFor('medicalBenefitRate')}
          onChange={(event) => set('medicalBenefitRate', event.target.value)}
        />
        <Field
          label={`${MEMBERSHIP_SETTINGS.medicalBenefitMinAdmissionDays?.label ?? 'Qualifying admission length'} (days)`}
          name="medicalBenefitMinAdmissionDays"
          required
          inputMode="numeric"
          value={values.medicalBenefitMinAdmissionDays}
          hint="The admission must be longer than this."
          error={errorFor('medicalBenefitMinAdmissionDays')}
          onChange={(event) => set('medicalBenefitMinAdmissionDays', event.target.value)}
        />
        <SelectField
          label={
            MEMBERSHIP_SETTINGS.medicalBenefitCapMode?.label ??
            'Yearly ceiling on the medical benefit'
          }
          name="medicalBenefitCapMode"
          placeholder="Not chosen yet"
          value={values.medicalBenefitCapMode}
          hint={MEMBERSHIP_SETTINGS.medicalBenefitCapMode?.consequence}
          error={errorFor('medicalBenefitCapMode')}
          onChange={(event) => set('medicalBenefitCapMode', event.target.value)}
          options={[
            { value: 'amount', label: 'A yearly ceiling, of the amount below' },
            { value: 'no_separate_cap', label: 'No yearly ceiling' },
          ]}
        />
        {values.medicalBenefitCapMode === 'amount' ? (
          <Field
            label={`${MEMBERSHIP_SETTINGS.medicalBenefitAnnualCap?.label ?? 'The yearly ceiling'} (UGX)`}
            name="medicalBenefitAnnualCap"
            required
            inputMode="numeric"
            value={values.medicalBenefitAnnualCap}
            error={errorFor('medicalBenefitAnnualCap')}
            onChange={(event) => set('medicalBenefitAnnualCap', event.target.value)}
          />
        ) : (
          <input type="hidden" name="medicalBenefitAnnualCap" value="" />
        )}
        <Field
          label={
            MEMBERSHIP_SETTINGS.medicalBenefitClaimsPerYear?.label ??
            'Medical claims a year'
          }
          name="medicalBenefitClaimsPerYear"
          inputMode="numeric"
          placeholder="Not chosen yet"
          value={values.medicalBenefitClaimsPerYear}
          error={errorFor('medicalBenefitClaimsPerYear')}
          onChange={(event) => set('medicalBenefitClaimsPerYear', event.target.value)}
        />
        <SelectField
          label={
            MEMBERSHIP_SETTINGS.medicalBenefitYearBasis?.label ??
            'Which year the ceiling is measured over'
          }
          name="medicalBenefitYearBasis"
          placeholder="Not chosen yet"
          value={values.medicalBenefitYearBasis}
          hint={MEMBERSHIP_SETTINGS.medicalBenefitYearBasis?.consequence}
          error={errorFor('medicalBenefitYearBasis')}
          onChange={(event) => set('medicalBenefitYearBasis', event.target.value)}
          options={[
            { value: 'calendar_year', label: 'The calendar year, January to December' },
            {
              value: 'enrolment_anniversary',
              label: 'The year from the member’s own joining date',
            },
          ]}
        />
      </FormSection>

      <FormSection
        title="Bereavement — the condolence and death benefits"
        description="What the business pays on a death, and who must confirm it."
      >
        <Field
          label={`${MEMBERSHIP_SETTINGS.familyCondolenceBenefit?.label ?? 'Family condolence payment'} (UGX)`}
          name="familyCondolenceBenefit"
          required
          inputMode="numeric"
          value={values.familyCondolenceBenefit}
          error={errorFor('familyCondolenceBenefit')}
          onChange={(event) => set('familyCondolenceBenefit', event.target.value)}
        />
        <Field
          label={`${MEMBERSHIP_SETTINGS.memberBereavementBenefit?.label ?? 'Member bereavement payment'} (UGX)`}
          name="memberBereavementBenefit"
          required
          inputMode="numeric"
          value={values.memberBereavementBenefit}
          hint={MEMBERSHIP_SETTINGS.memberBereavementBenefit?.consequence}
          error={errorFor('memberBereavementBenefit')}
          onChange={(event) => set('memberBereavementBenefit', event.target.value)}
        />
        <Field
          label={
            MEMBERSHIP_SETTINGS.deathConfirmationsRequired?.label ??
            'Confirmations of a death'
          }
          name="deathConfirmationsRequired"
          inputMode="numeric"
          placeholder="Not chosen yet"
          value={values.deathConfirmationsRequired}
          hint={MEMBERSHIP_SETTINGS.deathConfirmationsRequired?.question}
          error={errorFor('deathConfirmationsRequired')}
          onChange={(event) => set('deathConfirmationsRequired', event.target.value)}
        />
      </FormSection>

      <FormSection
        title="Eligibility and claim requirements"
        description="How a member becomes entitled to a benefit, and what a claim has to carry."
      >
        <SelectField
          label={
            MEMBERSHIP_SETTINGS.benefitQualificationBasis?.label ??
            'How a member qualifies'
          }
          name="benefitQualificationBasis"
          placeholder="Not chosen yet"
          value={values.benefitQualificationBasis}
          error={errorFor('benefitQualificationBasis')}
          onChange={(event) => set('benefitQualificationBasis', event.target.value)}
          options={[
            { value: 'waiting_period_days', label: 'After a waiting period' },
            {
              value: 'savings_qualifying_months',
              label: 'Once they have the qualifying months of savings',
            },
          ]}
        />
        {values.benefitQualificationBasis === 'waiting_period_days' ? (
          <Field
            label={`${MEMBERSHIP_SETTINGS.benefitWaitingPeriodDays?.label ?? 'Waiting period'} (days)`}
            name="benefitWaitingPeriodDays"
            required
            inputMode="numeric"
            value={values.benefitWaitingPeriodDays}
            error={errorFor('benefitWaitingPeriodDays')}
            onChange={(event) => set('benefitWaitingPeriodDays', event.target.value)}
          />
        ) : (
          <input type="hidden" name="benefitWaitingPeriodDays" value="" />
        )}

        <div className="text-text-muted min-w-0 text-xs sm:col-span-2">
          <p>
            <strong className="text-text">What a claim must carry</strong> is fixed by the
            benefit: a medical claim needs the admission dates and the hospital bill; a
            condolence or bereavement claim needs the death confirmed by the number of
            people set above. Every claim is assessed by one officer, approved by another
            and paid by a third — that separation is not a setting.
          </p>
        </div>
      </FormSection>

      <SettingsEffects>
        <p className="mt-2">
          A claim is assessed against the rules that applied when it was made, so a
          decision already taken is not reopened and an amount already paid is not
          recalculated.
        </p>
      </SettingsEffects>

      <SettingsFooter pending={pending} result={result} label="Save benefit settings" />
    </form>
  );
}

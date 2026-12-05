'use client';

import { useActionState } from 'react';

import { Field } from '@/components/ui/field';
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
import { saveGeneralMembershipSettingsAction } from '@/lib/membership/settings-actions';

/**
 * General membership settings — §4's first list.
 *
 * Membership availability, the registration fee, what a member must do to
 * qualify, and the meeting absence charge. The consent requirements and the
 * registration information the brief also names are not settings: they are
 * the enrolment form's own fields and its signed acceptance, which Phase 1
 * built and Phase 8 does not move. The section says where they are rather
 * than offering a second place to configure them, because two places to set
 * one rule is how the two disagree.
 */
export function GeneralMembershipSettingsForm({
  stored,
  pendingApplications,
}: {
  readonly stored: {
    readonly programmeName: string;
    readonly enrolmentOffered: boolean;
    readonly enrolmentWithheldReason: string;
    readonly registrationFee: string;
    readonly savingsQualifyingMonths: string;
    readonly meetingAbsenceFine: string;
  };
  /** How many applications are waiting, for the withdrawal warning. */
  readonly pendingApplications: number;
}) {
  const [result, submit, pending] = useActionState<ActionResult | undefined, FormData>(
    saveGeneralMembershipSettingsAction,
    undefined,
  );

  const { values, set, formRef } = useSettingsFormValues(
    { ...stored, confirmAffectsExistingMembers: false },
    result,
  );

  const errors = result?.fieldErrors ?? {};
  const errorFor = (field: string): string | undefined => errors[field]?.[0];

  const withdrawing = stored.enrolmentOffered && !values.enrolmentOffered;
  const needsConfirmation = withdrawing && pendingApplications > 0;

  return (
    <form ref={formRef} action={submit} className="min-w-0 space-y-4">
      <FormSection
        title="Membership availability"
        description="Whether the business is taking new members at the moment."
      >
        <AvailabilitySwitch
          settingKey="enrolmentOffered"
          name="enrolmentOffered"
          reasonName="enrolmentWithheldReason"
          offered={values.enrolmentOffered}
          onOfferedChange={(value) => set('enrolmentOffered', value)}
          reason={values.enrolmentWithheldReason}
          onReasonChange={(value) => set('enrolmentWithheldReason', value)}
          error={errorFor('enrolmentOffered')}
          reasonError={errorFor('enrolmentWithheldReason')}
          inUse={
            needsConfirmation
              ? `${String(pendingApplications)} membership application${pendingApplications === 1 ? '' : 's'} ${pendingApplications === 1 ? 'is' : 'are'} waiting. Closing enrolment stops a new application being taken; ${pendingApplications === 1 ? 'the one' : 'the ones'} already waiting can still be completed.`
              : undefined
          }
        />

        {needsConfirmation ? (
          <RetrospectiveConfirmation
            checked={values.confirmAffectsExistingMembers}
            onChange={(value) => set('confirmAffectsExistingMembers', value)}
            what={`I understand that closing enrolment stops a new application being taken until it is reopened, and that the ${String(pendingApplications)} already waiting can still be completed.`}
          />
        ) : null}
      </FormSection>

      <FormSection
        title="The programme"
        description="What the membership programme is called and what it costs to join."
      >
        <Field
          label={MEMBERSHIP_SETTINGS.programmeName?.label ?? 'Programme name'}
          name="programmeName"
          required
          value={values.programmeName}
          hint={MEMBERSHIP_SETTINGS.programmeName?.consequence}
          error={errorFor('programmeName')}
          onChange={(event) => set('programmeName', event.target.value)}
        />
        <Field
          label={`${MEMBERSHIP_SETTINGS.registrationFee?.label ?? 'Registration fee'} (UGX)`}
          name="registrationFee"
          required
          inputMode="numeric"
          value={values.registrationFee}
          hint={MEMBERSHIP_SETTINGS.registrationFee?.consequence}
          error={errorFor('registrationFee')}
          onChange={(event) => set('registrationFee', event.target.value)}
        />
      </FormSection>

      <FormSection
        title="Membership eligibility"
        description="What a member has to do before they may borrow on member terms."
      >
        <Field
          label={`${MEMBERSHIP_SETTINGS.savingsQualifyingMonths?.label ?? 'Qualifying months'} (months)`}
          name="savingsQualifyingMonths"
          required
          inputMode="numeric"
          value={values.savingsQualifyingMonths}
          hint={MEMBERSHIP_SETTINGS.savingsQualifyingMonths?.question}
          error={errorFor('savingsQualifyingMonths')}
          onChange={(event) => set('savingsQualifyingMonths', event.target.value)}
        />
        <Field
          label={`${MEMBERSHIP_SETTINGS.meetingAbsenceFine?.label ?? 'Meeting absence charge'} (UGX)`}
          name="meetingAbsenceFine"
          inputMode="numeric"
          value={values.meetingAbsenceFine}
          hint={MEMBERSHIP_SETTINGS.meetingAbsenceFine?.consequence}
          error={errorFor('meetingAbsenceFine')}
          onChange={(event) => set('meetingAbsenceFine', event.target.value)}
        />
      </FormSection>

      <SettingsEffects />

      <SettingsFooter
        pending={pending}
        result={result}
        label="Save general membership settings"
      />
    </form>
  );
}

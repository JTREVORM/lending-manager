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
import { SAVINGS_WITHDRAWAL_RULE_LABELS } from '@/lib/domain/membership';
import { MEMBERSHIP_SETTINGS } from '@/lib/domain/membership-settings';
import { saveSavingsSettingsAction } from '@/lib/membership/settings-actions';

/**
 * Savings settings — §4's second list, and two of the five §5 decisions.
 *
 * ## The two decisions, asked as questions
 *
 * `qualifyingMonthsConsecutive` and `savingsWithdrawalWithActiveLoan` are two
 * of the five `isActivityReady()` waits on, and both are asked here in the
 * words of `MEMBERSHIP_SETTINGS` rather than by column name. Neither has a
 * pre-selected option: a dropdown that opens on "Blocked" is this system
 * deciding the business's withdrawal rule, which §5 forbids. They open
 * unanswered, and the section says plainly that savings stay closed until
 * they are answered.
 *
 * ## Contribution frequency is not a setting here, and the section says so
 *
 * §4 lists it. The monthly minimum *is* the frequency — a qualifying month is
 * a calendar month in which the member saved at least the minimum, which is
 * what `savings_qualification_under_policy()` computes and what every
 * qualifying-month figure in the system means. A separate "frequency" control
 * would either do nothing or contradict that engine, so the section states
 * the rule instead of offering a second way to set it.
 */
export function SavingsSettingsForm({
  stored,
  openAccounts,
}: {
  readonly stored: {
    readonly savingsOffered: boolean;
    readonly savingsWithheldReason: string;
    readonly monthlySavingsMinimum: string;
    readonly qualifyingMonthsConsecutive: string;
    readonly savingsWithdrawalWithActiveLoan: string;
  };
  readonly openAccounts: number;
}) {
  const [result, submit, pending] = useActionState<ActionResult | undefined, FormData>(
    saveSavingsSettingsAction,
    undefined,
  );

  const { values, set, formRef } = useSettingsFormValues(
    { ...stored, confirmAffectsExistingMembers: false },
    result,
  );

  const errors = result?.fieldErrors ?? {};
  const errorFor = (field: string): string | undefined => errors[field]?.[0];

  const withdrawing = stored.savingsOffered && !values.savingsOffered;
  const needsConfirmation = withdrawing && openAccounts > 0;

  return (
    <form ref={formRef} action={submit} className="min-w-0 space-y-4">
      <FormSection
        title="Savings availability"
        description="Whether the business is taking member savings at the moment."
      >
        <AvailabilitySwitch
          settingKey="savingsOffered"
          name="savingsOffered"
          reasonName="savingsWithheldReason"
          offered={values.savingsOffered}
          onOfferedChange={(value) => set('savingsOffered', value)}
          reason={values.savingsWithheldReason}
          onReasonChange={(value) => set('savingsWithheldReason', value)}
          error={errorFor('savingsOffered')}
          reasonError={errorFor('savingsWithheldReason')}
          inUse={
            needsConfirmation
              ? `${String(openAccounts)} member savings account${openAccounts === 1 ? '' : 's'} ${openAccounts === 1 ? 'is' : 'are'} open. Closing savings stops further deposits and stops a new account being opened. The balances stay owed to the members, a member can still ask for theirs, and the history is untouched.`
              : undefined
          }
        />

        {needsConfirmation ? (
          <RetrospectiveConfirmation
            checked={values.confirmAffectsExistingMembers}
            onChange={(value) => set('confirmAffectsExistingMembers', value)}
            what={`I understand that closing savings stops further deposits on ${String(openAccounts)} open account${openAccounts === 1 ? '' : 's'} until it is reopened, and that the balances stay owed to the members.`}
          />
        ) : null}
      </FormSection>

      <FormSection
        title="Minimum savings contributions"
        description="What a member must save in a month for that month to count towards qualifying."
      >
        <Field
          label={`${MEMBERSHIP_SETTINGS.monthlySavingsMinimum?.label ?? 'Minimum monthly contribution'} (UGX)`}
          name="monthlySavingsMinimum"
          required
          inputMode="numeric"
          value={values.monthlySavingsMinimum}
          hint={MEMBERSHIP_SETTINGS.monthlySavingsMinimum?.consequence}
          error={errorFor('monthlySavingsMinimum')}
          onChange={(event) => set('monthlySavingsMinimum', event.target.value)}
        />

        <div className="text-text-muted self-end text-xs sm:col-span-1">
          <p>
            <strong className="text-text">Contribution frequency is monthly.</strong> A
            qualifying month is a calendar month in which the member saved at least this
            amount. A member may save more, and may save in instalments within the month.
          </p>
        </div>
      </FormSection>

      <FormSection
        title="Qualifying savings requirements"
        description="How the months a member has saved are counted towards their eligibility to borrow."
      >
        <SelectField
          label={
            MEMBERSHIP_SETTINGS.qualifyingMonthsConsecutive?.label ??
            'Must qualifying months run consecutively?'
          }
          name="qualifyingMonthsConsecutive"
          placeholder="Not chosen yet"
          value={values.qualifyingMonthsConsecutive}
          hint={MEMBERSHIP_SETTINGS.qualifyingMonthsConsecutive?.consequence}
          error={errorFor('qualifyingMonthsConsecutive')}
          onChange={(event) => set('qualifyingMonthsConsecutive', event.target.value)}
          options={[
            { value: 'yes', label: 'Yes — they must run one after another' },
            { value: 'no', label: 'No — every qualifying month counts, whenever it was' },
          ]}
        />
      </FormSection>

      <FormSection
        title="Withdrawal rules"
        description="When a member may take savings back, and what happens while they owe on a member loan."
      >
        <SelectField
          label={
            MEMBERSHIP_SETTINGS.savingsWithdrawalWithActiveLoan?.label ??
            'Withdrawing savings while a member loan is outstanding'
          }
          name="savingsWithdrawalWithActiveLoan"
          placeholder="Not chosen yet"
          value={values.savingsWithdrawalWithActiveLoan}
          hint={MEMBERSHIP_SETTINGS.savingsWithdrawalWithActiveLoan?.consequence}
          error={errorFor('savingsWithdrawalWithActiveLoan')}
          onChange={(event) => set('savingsWithdrawalWithActiveLoan', event.target.value)}
          options={[
            { value: 'allowed', label: SAVINGS_WITHDRAWAL_RULE_LABELS.allowed },
            { value: 'blocked', label: SAVINGS_WITHDRAWAL_RULE_LABELS.blocked },
            {
              value: 'above_pledged',
              label: SAVINGS_WITHDRAWAL_RULE_LABELS.above_pledged,
            },
          ]}
        />

        <div className="text-text-muted self-end text-xs sm:col-span-1">
          <p>
            Every withdrawal is approved by a Manager before it is paid, whichever rule is
            chosen. That is not a setting — it is the separation between the person who
            takes the request and the person who releases the money.
          </p>
        </div>
      </FormSection>

      <SettingsEffects>
        <p className="mt-2">
          A month already judged keeps its answer. Changing the minimum does not reach
          back over months a member has already saved — each month is judged against the
          rules that applied when it happened.
        </p>
      </SettingsEffects>

      <SettingsFooter pending={pending} result={result} label="Save savings settings" />
    </form>
  );
}

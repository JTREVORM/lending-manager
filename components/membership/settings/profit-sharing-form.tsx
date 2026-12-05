'use client';

import { useActionState } from 'react';

import { Alert } from '@/components/ui/alert';
import { SelectField } from '@/components/ui/field';
import { FormSection } from '@/components/clients/form-section';
import { useSettingsFormValues } from '@/components/ui/form-values';
import {
  AvailabilitySwitch,
  SettingsEffects,
  SettingsFooter,
} from '@/components/membership/settings/settings-shell';
import type { ActionResult } from '@/lib/auth/actions';
import { PROFIT_DISTRIBUTION_BASIS_LABELS } from '@/lib/domain/membership';
import { MEMBERSHIP_SETTINGS } from '@/lib/domain/membership-settings';
import { saveProfitSharingSettingsAction } from '@/lib/membership/settings-actions';

/**
 * Profit sharing — §4's fifth list, and the one section that refuses.
 *
 * §4: *"Where the existing system supports profit sharing, expose its
 * legitimate business configuration in an appropriate settings section. Do
 * not silently enable profit sharing without defined business rules."*
 *
 * The system does support it: `profit_distribution_basis` has been a column
 * since Phase 1 and `is_profit_sharing_enabled` gates on it. What has never
 * existed is an answer — the client has not said how a surplus is divided,
 * and three reasonable formulas give three different members three different
 * amounts. So the basis is offered, unanswered, with what each one means; and
 * the availability switch cannot be turned on until one is chosen. The
 * database refuses it too, which is what actually enforces it.
 *
 * Declaring and paying a distribution is a separate, approved financial
 * operation. This section configures the rule; it does not pay anybody.
 */
export function ProfitSharingSettingsForm({
  stored,
}: {
  readonly stored: {
    readonly profitSharingOffered: boolean;
    readonly profitSharingWithheldReason: string;
    readonly profitDistributionBasis: string;
  };
}) {
  const [result, submit, pending] = useActionState<ActionResult | undefined, FormData>(
    saveProfitSharingSettingsAction,
    undefined,
  );

  const { values, set, formRef } = useSettingsFormValues(stored, result);

  const errors = result?.fieldErrors ?? {};
  const errorFor = (field: string): string | undefined => errors[field]?.[0];

  return (
    <form ref={formRef} action={submit} className="min-w-0 space-y-4">
      <Alert tone="info" title="Nothing here pays anybody">
        This section records <strong>how</strong> a surplus would be divided. Declaring a
        distribution and paying it are separate operations, each with their own approval.
      </Alert>

      <FormSection
        title="How the share is worked out"
        description="The rule a distribution would follow. There is no default: this is the company’s decision."
      >
        <SelectField
          label={
            MEMBERSHIP_SETTINGS.profitDistributionBasis?.label ??
            'How the share is worked out'
          }
          name="profitDistributionBasis"
          placeholder="Not chosen yet"
          value={values.profitDistributionBasis}
          hint={MEMBERSHIP_SETTINGS.profitDistributionBasis?.consequence}
          error={errorFor('profitDistributionBasis')}
          onChange={(event) => set('profitDistributionBasis', event.target.value)}
          options={[
            {
              value: 'pro_rata_savings',
              label: PROFIT_DISTRIBUTION_BASIS_LABELS.pro_rata_savings,
            },
            {
              value: 'pro_rata_savings_months',
              label: PROFIT_DISTRIBUTION_BASIS_LABELS.pro_rata_savings_months,
            },
            {
              value: 'equal_shares',
              label: PROFIT_DISTRIBUTION_BASIS_LABELS.equal_shares,
            },
          ]}
        />
      </FormSection>

      <FormSection
        title="Profit sharing availability"
        description="Whether members receive a share of the year’s surplus."
      >
        <AvailabilitySwitch
          settingKey="profitSharingOffered"
          name="profitSharingOffered"
          reasonName="profitSharingWithheldReason"
          offered={values.profitSharingOffered}
          onOfferedChange={(value) => set('profitSharingOffered', value)}
          reason={values.profitSharingWithheldReason}
          onReasonChange={(value) => set('profitSharingWithheldReason', value)}
          error={errorFor('profitSharingOffered')}
          reasonError={errorFor('profitSharingWithheldReason')}
        />
      </FormSection>

      <SettingsEffects>
        <p className="mt-2">
          A distribution already declared and paid is not recalculated. Changing the basis
          governs the next one.
        </p>
      </SettingsEffects>

      <SettingsFooter
        pending={pending}
        result={result}
        label="Save profit sharing settings"
      />
    </form>
  );
}

'use client';

import { useActionState } from 'react';

import { Alert } from '@/components/ui/alert';
import { DataTable, TableCell, TableHead, TableRow } from '@/components/ui/data-table';
import { DateValue } from '@/components/ui/data-value';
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
import { ROUTES } from '@/config/app';
import {
  MEMBER_INTEREST_BASIS_LABELS,
  MEMBER_INTEREST_METHOD_LABELS,
} from '@/lib/domain/membership';
import {
  MEMBERSHIP_SETTINGS,
  MONTH_ANCHOR_CONSEQUENCES,
  MONTH_ANCHOR_EXAMPLES,
  MONTH_ANCHOR_LABELS,
  type MonthAnchor,
} from '@/lib/domain/membership-settings';
import { saveMemberLendingSettingsAction } from '@/lib/membership/settings-actions';

/**
 * Member lending settings — §4's third list, three of the five §5 decisions,
 * and §6's monthly scheduling question.
 *
 * ## The monthly convention is shown with its arithmetic, not just its name
 *
 * §6: *"Explain the consequences of the chosen convention clearly. Do not
 * silently guess due dates."* Naming the two options would not meet that —
 * "clamp to month end" explains nothing to somebody deciding when a borrower
 * pays. So the section renders the worked examples from
 * `MONTH_ANCHOR_EXAMPLES`, which a unit test recomputes against the same rule
 * the database uses, including February and a leap year.
 *
 * It also says, before the Owner chooses, that the choice is written once and
 * cannot be changed — because loans are scheduled against it and moving it
 * would move collection dates on agreements already made.
 *
 * ## Guarantors and penalties are named and not duplicated
 *
 * §4 lists both under member lending. Both are already configured, for every
 * loan the business makes, under Settings — guarantor rules and lending
 * rules. A member loan is a loan: it goes through the same approval
 * validation and the same late-payment charge. Offering a second, member-only
 * copy of either would create two numbers for one rule, and the member-only
 * one would be the one nobody maintained. So the section links to them.
 */
export function MemberLendingSettingsForm({
  stored,
  outstandingLoans,
  monthAnchorDecided,
}: {
  readonly stored: {
    readonly memberLendingOffered: boolean;
    readonly memberLendingWithheldReason: string;
    readonly memberLoanInterestRate: string;
    readonly interestBasis: string;
    readonly interestMethod: string;
    readonly savingsToLoanMultiplier: string;
    readonly memberLoanMaxTermMonths: string;
    readonly memberLoanWeeklyCadenceMaxMonths: string;
    readonly nonMemberLoanMaxTermMonths: string;
    readonly monthAnchor: string;
  };
  readonly outstandingLoans: number;
  /** Already written once, so the control is shown settled rather than open. */
  readonly monthAnchorDecided: boolean;
}) {
  const [result, submit, pending] = useActionState<ActionResult | undefined, FormData>(
    saveMemberLendingSettingsAction,
    undefined,
  );

  const { values, set, formRef } = useSettingsFormValues(
    { ...stored, confirmAffectsExistingMembers: false },
    result,
  );

  const errors = result?.fieldErrors ?? {};
  const errorFor = (field: string): string | undefined => errors[field]?.[0];

  const withdrawing = stored.memberLendingOffered && !values.memberLendingOffered;
  const needsConfirmation = withdrawing && outstandingLoans > 0;

  const chosenAnchor =
    values.monthAnchor === '' ? null : (values.monthAnchor as MonthAnchor);

  return (
    <form ref={formRef} action={submit} className="min-w-0 space-y-4">
      <FormSection
        title="Member lending availability"
        description="Whether the business is lending to members at the moment."
      >
        <AvailabilitySwitch
          settingKey="memberLendingOffered"
          name="memberLendingOffered"
          reasonName="memberLendingWithheldReason"
          offered={values.memberLendingOffered}
          onOfferedChange={(value) => set('memberLendingOffered', value)}
          reason={values.memberLendingWithheldReason}
          onReasonChange={(value) => set('memberLendingWithheldReason', value)}
          error={errorFor('memberLendingOffered')}
          reasonError={errorFor('memberLendingWithheldReason')}
          inUse={
            needsConfirmation
              ? `${String(outstandingLoans)} member loan${outstandingLoans === 1 ? '' : 's'} ${outstandingLoans === 1 ? 'is' : 'are'} outstanding. Closing member lending stops new ones; the outstanding ${outstandingLoans === 1 ? 'loan keeps its' : 'loans keep their'} agreed terms and ${outstandingLoans === 1 ? 'is' : 'are'} still collected.`
              : undefined
          }
        />

        {needsConfirmation ? (
          <RetrospectiveConfirmation
            checked={values.confirmAffectsExistingMembers}
            onChange={(value) => set('confirmAffectsExistingMembers', value)}
            what={`I understand that closing member lending stops new member loans. The ${String(outstandingLoans)} outstanding ${outstandingLoans === 1 ? 'loan is' : 'loans are'} unaffected and still collected.`}
          />
        ) : null}
      </FormSection>

      <FormSection
        title="What a member may borrow"
        description="The ceiling on a member loan, and the loan lengths the business offers."
      >
        <Field
          label={`${MEMBERSHIP_SETTINGS.savingsToLoanMultiplier?.label ?? 'Savings multiple'} (times)`}
          name="savingsToLoanMultiplier"
          inputMode="decimal"
          placeholder="Not chosen yet"
          value={values.savingsToLoanMultiplier}
          hint={MEMBERSHIP_SETTINGS.savingsToLoanMultiplier?.consequence}
          error={errorFor('savingsToLoanMultiplier')}
          onChange={(event) => set('savingsToLoanMultiplier', event.target.value)}
        />
        <Field
          label={`${MEMBERSHIP_SETTINGS.memberLoanMaxTermMonths?.label ?? 'Longest member loan'} (months)`}
          name="memberLoanMaxTermMonths"
          required
          inputMode="numeric"
          value={values.memberLoanMaxTermMonths}
          error={errorFor('memberLoanMaxTermMonths')}
          onChange={(event) => set('memberLoanMaxTermMonths', event.target.value)}
        />
        <Field
          label={`${MEMBERSHIP_SETTINGS.nonMemberLoanMaxTermMonths?.label ?? 'Longest non-member loan'} (months)`}
          name="nonMemberLoanMaxTermMonths"
          required
          inputMode="numeric"
          value={values.nonMemberLoanMaxTermMonths}
          hint={MEMBERSHIP_SETTINGS.nonMemberLoanMaxTermMonths?.question}
          error={errorFor('nonMemberLoanMaxTermMonths')}
          onChange={(event) => set('nonMemberLoanMaxTermMonths', event.target.value)}
        />
        <div className="text-text-muted self-end text-xs">
          <p>
            The smallest and largest loan the business will make, member or not, are set
            under{' '}
            <a className="underline" href={`${ROUTES.settings}?section=lending`}>
              Settings → Lending rules
            </a>
            . A member loan has to stay inside them.
          </p>
        </div>
      </FormSection>

      <FormSection
        title="Interest"
        description="What a member loan costs, how often the rate is charged, and what it is charged on."
      >
        <Field
          label={`${MEMBERSHIP_SETTINGS.memberLoanInterestRate?.label ?? 'Interest rate'} (%)`}
          name="memberLoanInterestRate"
          required
          inputMode="decimal"
          value={values.memberLoanInterestRate}
          error={errorFor('memberLoanInterestRate')}
          onChange={(event) => set('memberLoanInterestRate', event.target.value)}
        />
        <SelectField
          label={
            MEMBERSHIP_SETTINGS.interestBasis?.label ?? 'How often the rate is charged'
          }
          name="interestBasis"
          placeholder="Not chosen yet"
          value={values.interestBasis}
          hint={MEMBERSHIP_SETTINGS.interestBasis?.consequence}
          error={errorFor('interestBasis')}
          onChange={(event) => set('interestBasis', event.target.value)}
          options={[
            { value: 'per_month', label: MEMBER_INTEREST_BASIS_LABELS.per_month },
            { value: 'per_loan', label: MEMBER_INTEREST_BASIS_LABELS.per_loan },
          ]}
        />
        <SelectField
          label={
            MEMBERSHIP_SETTINGS.interestMethod?.label ?? 'What the rate is charged on'
          }
          name="interestMethod"
          placeholder="Not chosen yet"
          value={values.interestMethod}
          hint={MEMBERSHIP_SETTINGS.interestMethod?.consequence}
          error={errorFor('interestMethod')}
          onChange={(event) => set('interestMethod', event.target.value)}
          options={[
            { value: 'flat', label: MEMBER_INTEREST_METHOD_LABELS.flat },
            {
              value: 'reducing_balance_monthly',
              label: MEMBER_INTEREST_METHOD_LABELS.reducing_balance_monthly,
            },
          ]}
        />
      </FormSection>

      <FormSection
        title="Repayment"
        description="How often a member loan is collected, and what happens when a monthly date does not exist."
      >
        <Field
          label={`${MEMBERSHIP_SETTINGS.memberLoanWeeklyCadenceMaxMonths?.label ?? 'Weekly collection up to'} (months)`}
          name="memberLoanWeeklyCadenceMaxMonths"
          required
          inputMode="numeric"
          value={values.memberLoanWeeklyCadenceMaxMonths}
          hint={MEMBERSHIP_SETTINGS.memberLoanWeeklyCadenceMaxMonths?.consequence}
          error={errorFor('memberLoanWeeklyCadenceMaxMonths')}
          onChange={(event) =>
            set('memberLoanWeeklyCadenceMaxMonths', event.target.value)
          }
        />

        <SelectField
          label={
            MEMBERSHIP_SETTINGS.monthAnchor?.label ?? 'Monthly repayment date convention'
          }
          name="monthAnchor"
          placeholder="Not chosen yet"
          disabled={monthAnchorDecided}
          value={values.monthAnchor}
          hint={
            monthAnchorDecided
              ? 'Already chosen. It cannot be changed, because loans have been scheduled against it.'
              : MEMBERSHIP_SETTINGS.monthAnchor?.question
          }
          error={errorFor('monthAnchor')}
          onChange={(event) => set('monthAnchor', event.target.value)}
          options={[
            {
              value: 'clamp_to_month_end',
              label: MONTH_ANCHOR_LABELS.clamp_to_month_end,
            },
            {
              value: 'roll_forward_to_next_month',
              label: MONTH_ANCHOR_LABELS.roll_forward_to_next_month,
            },
          ]}
        />

        <div className="min-w-0 sm:col-span-2">
          {monthAnchorDecided ? null : (
            <Alert tone="warning" title="This one is chosen once">
              {MEMBERSHIP_SETTINGS.monthAnchor?.consequence}
            </Alert>
          )}

          {chosenAnchor === null ? (
            <p className="text-text-muted mt-2 text-xs">
              Until this is chosen, a member loan collected monthly cannot be scheduled
              and the system refuses it rather than guessing a date. Loans collected
              weekly are unaffected.
            </p>
          ) : (
            <p className="text-text mt-2 text-sm">
              {MONTH_ANCHOR_CONSEQUENCES[chosenAnchor]}
            </p>
          )}

          <div className="mt-3 min-w-0">
            <DataTable
              caption="The two monthly conventions, side by side, on the dates where they differ"
              density="compact"
            >
              <thead>
                <tr>
                  <TableHead width="prose">If the loan was agreed</TableHead>
                  <TableHead width="date">
                    {MONTH_ANCHOR_LABELS.clamp_to_month_end}
                  </TableHead>
                  <TableHead width="date">
                    {MONTH_ANCHOR_LABELS.roll_forward_to_next_month}
                  </TableHead>
                </tr>
              </thead>
              <tbody>
                {MONTH_ANCHOR_EXAMPLES.map((example) => (
                  <TableRow key={`${example.anchorDate}-${String(example.months)}`}>
                    <TableCell header width="prose" wrap="wrap">
                      {example.situation}
                    </TableCell>
                    {/* `DateValue`, not the stored string. The examples are
                        held as ISO dates because that is what the database
                        function takes and what the test recomputes them
                        against; an Owner reading "2027-02-28" off a settings
                        screen is being shown a column value, and §5 asks for
                        the business's own words throughout. */}
                    <TableCell
                      width="date"
                      className={
                        chosenAnchor === 'clamp_to_month_end'
                          ? 'text-text font-semibold'
                          : undefined
                      }
                    >
                      <DateValue value={example.clampToMonthEnd} />
                    </TableCell>
                    <TableCell
                      width="date"
                      className={
                        chosenAnchor === 'roll_forward_to_next_month'
                          ? 'text-text font-semibold'
                          : undefined
                      }
                    >
                      <DateValue value={example.rollForwardToNextMonth} />
                    </TableCell>
                  </TableRow>
                ))}
              </tbody>
            </DataTable>
          </div>
        </div>
      </FormSection>

      <FormSection
        title="Guarantors and penalties"
        description="Both apply to every loan the business makes, member or not, and are set in one place."
      >
        <div className="text-text-muted min-w-0 text-sm sm:col-span-2">
          <p>
            <strong className="text-text">Guarantor requirements</strong> —{' '}
            {MEMBERSHIP_SETTINGS.guarantorRequirement?.question} Set under{' '}
            <a className="underline" href={`${ROUTES.settings}?section=guarantors`}>
              Settings → Guarantor rules
            </a>
            , and enforced on a member loan by the same approval validation as any other.
          </p>
          <p className="mt-2">
            <strong className="text-text">Late payment charge</strong> —{' '}
            {MEMBERSHIP_SETTINGS.penaltyRule?.question} Set under{' '}
            <a className="underline" href={`${ROUTES.settings}?section=lending`}>
              Settings → Lending rules
            </a>
            . A loan keeps the charge and the grace period captured when it was approved.
          </p>
        </div>
      </FormSection>

      <SettingsEffects>
        <p className="mt-2">
          <strong>No approved loan is repriced.</strong> A member loan takes its rate, its
          method, its term and its collection dates at approval and keeps them to closure.
          These settings price the applications prepared after they are saved.
        </p>
      </SettingsEffects>

      <SettingsFooter
        pending={pending}
        result={result}
        label="Save member lending settings"
      />
    </form>
  );
}

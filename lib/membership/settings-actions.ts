'use server';

/**
 * Saving Membership Settings.
 *
 * ## What these replace
 *
 * `lib/membership/policy-actions.ts` — four actions an Owner had to run in
 * sequence: create a draft, record its timing, approve it, put it in force.
 * Then, to replace a version that was already in force, policy transition
 * management on top. Phase 8's brief calls those *"internal implementation
 * concepts, not appropriate daily business workflows"*, and it is right:
 * nothing about raising a registration fee by 2,500 shillings should require
 * an Owner to know what a draft is.
 *
 * Each action here is one submission of one section of one screen, and the
 * database does the five steps in one transaction behind it.
 *
 * Those four actions, and the three client components that were the only
 * things that called them, are deleted rather than left in place. Not for
 * tidiness: a Server Action is a route, and a complete set of unreferenced
 * actions that can draft, approve and activate a set of membership terms is a
 * second way to change the configuration that no screen exercises and no
 * acceptance test covers. §7 of the brief asks for one workflow, and the
 * honest way to have one is to have one. Nothing is lost that the business
 * needs: the versions those actions wrote are intact, the configuration
 * history screen reads them, and the database functions underneath
 * — `approve_membership_policy`, `activate_membership_policy` and the
 * transition machinery — are untouched, so an authorized operator and the
 * audit trail both still have everything they had. Only the user-facing
 * workflow is gone, which is what §12 asked for.
 *
 * ## Why the database's refusal is shown verbatim, which is unusual here
 *
 * `mapDatabaseError` turns a `P0001` into *"That action is not permitted on
 * this record"*, and it is right to: a trigger's message is written for a
 * developer and routinely names a table, a column or a constraint.
 *
 * The settings functions are the exception, deliberately built as one.
 * `assert_membership_terms_coherent()` raises sentences written for the Owner
 * — *"Member loans collect weekly up to a length that cannot exceed the
 * longest member loan, which is 5 months"* — and carries the settings
 * screen's own field name in `DETAIL`. Replacing that with a generic sentence
 * would throw away the only thing that tells the person which control to fix.
 *
 * So `settingsRefusal` passes a message through **only** when `DETAIL` is one
 * of the settings keys this application defined. A refusal from anywhere else
 * — a policy guard, a constraint, an unrelated trigger — has no such detail
 * and falls through to `mapDatabaseError` as everything else does.
 *
 * ## Nothing here chooses a figure
 *
 * The rule the old policy actions stated, and it still holds: no default,
 * no fallback, no suggested amount. A blank optional field is sent as `null`,
 * which the readiness columns read as *not decided*, and the screen then says
 * which setting is missing. The business's policy is the business's to set.
 */

import { revalidatePath } from 'next/cache';

import type { ActionResult } from '@/lib/auth/actions';
import { requirePermission } from '@/lib/auth/context';
import { ROUTES } from '@/config/app';
import { mapDatabaseError, type PostgresErrorLike } from '@/lib/db-errors';
import { MEMBERSHIP_SETTINGS } from '@/lib/domain/membership-settings';
import { toPublicError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { checkActorRateLimit } from '@/lib/security/rate-limit';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import {
  benefitSettingsSchema,
  generalMembershipSettingsSchema,
  memberLendingSettingsSchema,
  profitSharingSettingsSchema,
  savingsSettingsSchema,
} from '@/lib/validation/membership-settings';

/**
 * Every screen that a membership setting can open or close.
 *
 * Revalidated together, because one save can change what four unrelated
 * screens are allowed to show — a saved lending rule opens the member-loan
 * counter, and a withheld savings switch closes the deposit form. A screen
 * that kept a cached "not available yet" after the Owner had made it
 * available would read as the system ignoring them.
 */
function revalidateMembershipScreens(): void {
  revalidatePath(ROUTES.membershipSettings);
  revalidatePath(ROUTES.membership);
  revalidatePath(ROUTES.membershipPolicies);
  revalidatePath(ROUTES.enrolMember);
  revalidatePath(ROUTES.savings);
  revalidatePath(ROUTES.memberLoans);
  revalidatePath(ROUTES.newMemberLoan);
  revalidatePath(ROUTES.benefitClaims);
  revalidatePath(ROUTES.portalMembership);
}

/**
 * A refusal the Owner can act on, or `null` when this is not one of ours.
 *
 * See the header. The discriminator is `details` naming a settings field that
 * `MEMBERSHIP_SETTINGS` defines — which a constraint violation or an
 * unrelated trigger cannot produce.
 */
function settingsRefusal(error: PostgresErrorLike): ActionResult | null {
  if (error.code !== 'P0001') {
    return null;
  }

  const field = (error.details ?? '').trim();

  if (field === '' || !Object.hasOwn(MEMBERSHIP_SETTINGS, field)) {
    return null;
  }

  const message = (error.message ?? '').trim();

  if (message === '') {
    return null;
  }

  return { ok: false, message, fieldErrors: { [field]: [message] } };
}

/** The shared tail of every section save: map the failure, or revalidate. */
function finish(
  error: PostgresErrorLike | null,
  section: string,
  success: string,
  actorId: string,
): ActionResult {
  if (error !== null) {
    const refusal = settingsRefusal(error);

    if (refusal !== null) {
      return refusal;
    }

    logger.warn('Could not save membership settings.', {
      code: error.code,
      section,
    });

    return {
      ok: false,
      message: toPublicError(mapDatabaseError(error, 'membership setting')).message,
    };
  }

  logger.info('Membership settings saved.', { actorId, section });

  revalidateMembershipScreens();

  return { ok: true, message: success };
}

/**
 * The guard every section save runs first.
 *
 * `membership_policy:manage` is held by the Owner/Administrator alone, which
 * is the capability the database's own functions check as well. Checked here
 * too so that a Secretary who reaches the URL is told plainly rather than
 * meeting a database refusal — and the database check is what actually stops
 * them, which `tests/db/membership-settings.test.ts` asserts directly.
 */
async function authorize(): Promise<
  | { readonly ok: true; readonly actorId: string }
  | { readonly ok: false; readonly result: ActionResult }
> {
  try {
    const actor = await requirePermission('membership_policy:manage');

    const limit = await checkActorRateLimit('settings.update', actor.profileId);

    if (!limit.allowed) {
      return { ok: false, result: { ok: false, message: limit.message } };
    }

    return { ok: true, actorId: actor.profileId };
  } catch (error) {
    return { ok: false, result: { ok: false, message: toPublicError(error).message } };
  }
}

// ---------------------------------------------------------------------------
// General membership
// ---------------------------------------------------------------------------

export async function saveGeneralMembershipSettingsAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  const parsed = generalMembershipSettingsSchema.safeParse(Object.fromEntries(formData));

  if (!parsed.success) {
    return {
      ok: false,
      message: 'Please check the highlighted settings.',
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const input = parsed.data;

  const auth = await authorize();
  if (!auth.ok) return auth.result;

  const db = await createSupabaseServerClient();

  const { error: availabilityError } = await db.rpc('save_membership_availability', {
    p_enrolment_offered: input.enrolmentOffered,
    p_enrolment_withheld_reason: input.enrolmentWithheldReason,
    p_confirm_affects_existing_members: input.confirmAffectsExistingMembers,
  });

  if (availabilityError !== null) {
    return finish(availabilityError, 'general', '', auth.actorId);
  }

  const { error } = await db.rpc('save_membership_general_settings', {
    p_programme_name: input.programmeName,
    p_registration_fee: input.registrationFee,
    p_savings_qualifying_months: input.savingsQualifyingMonths,
    p_meeting_absence_fine: input.meetingAbsenceFine,
  });

  return finish(
    error,
    'general',
    input.enrolmentOffered
      ? 'General membership settings saved. Members can be registered under them from today.'
      : 'General membership settings saved. Enrolment is closed, as you asked.',
    auth.actorId,
  );
}

// ---------------------------------------------------------------------------
// Savings
// ---------------------------------------------------------------------------

export async function saveSavingsSettingsAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  const parsed = savingsSettingsSchema.safeParse(Object.fromEntries(formData));

  if (!parsed.success) {
    return {
      ok: false,
      message: 'Please check the highlighted settings.',
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const input = parsed.data;

  const auth = await authorize();
  if (!auth.ok) return auth.result;

  const db = await createSupabaseServerClient();

  const { error: availabilityError } = await db.rpc('save_membership_availability', {
    p_savings_offered: input.savingsOffered,
    p_savings_withheld_reason: input.savingsWithheldReason,
    p_confirm_affects_existing_members: input.confirmAffectsExistingMembers,
  });

  if (availabilityError !== null) {
    return finish(availabilityError, 'savings', '', auth.actorId);
  }

  const { error } = await db.rpc('save_membership_savings_settings', {
    p_monthly_savings_minimum: input.monthlySavingsMinimum,
    p_qualifying_months_consecutive: input.qualifyingMonthsConsecutive,
    p_savings_withdrawal_with_active_loan: input.savingsWithdrawalWithActiveLoan,
  });

  // The two §5 decisions this section carries. Named in the success message
  // when either is still open, because "saved" on its own would read as
  // "savings are now running" and they would not be.
  const outstanding =
    (input.qualifyingMonthsConsecutive === null ? 1 : 0) +
    (input.savingsWithdrawalWithActiveLoan === null ? 1 : 0);

  return finish(
    error,
    'savings',
    outstanding === 0
      ? input.savingsOffered
        ? 'Savings settings saved. Member savings can be recorded from today.'
        : 'Savings settings saved. Savings are closed, as you asked.'
      : `Savings settings saved. ${String(outstanding)} setting${outstanding === 1 ? '' : 's'} on this page ${outstanding === 1 ? 'is' : 'are'} still to be chosen, and member savings stay closed until ${outstanding === 1 ? 'it is' : 'they are'}.`,
    auth.actorId,
  );
}

// ---------------------------------------------------------------------------
// Member lending
// ---------------------------------------------------------------------------

export async function saveMemberLendingSettingsAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  const parsed = memberLendingSettingsSchema.safeParse(Object.fromEntries(formData));

  if (!parsed.success) {
    return {
      ok: false,
      message: 'Please check the highlighted settings.',
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const input = parsed.data;

  const auth = await authorize();
  if (!auth.ok) return auth.result;

  const db = await createSupabaseServerClient();

  const { error: availabilityError } = await db.rpc('save_membership_availability', {
    p_member_lending_offered: input.memberLendingOffered,
    p_member_lending_withheld_reason: input.memberLendingWithheldReason,
    p_confirm_affects_existing_members: input.confirmAffectsExistingMembers,
  });

  if (availabilityError !== null) {
    return finish(availabilityError, 'member lending', '', auth.actorId);
  }

  const { error } = await db.rpc('save_member_lending_settings', {
    p_member_loan_interest_rate_bps: input.memberLoanInterestRate,
    p_interest_basis: input.interestBasis,
    p_interest_method: input.interestMethod,
    p_savings_to_loan_multiplier_bps: input.savingsToLoanMultiplier,
    p_member_loan_max_term_months: input.memberLoanMaxTermMonths,
    p_member_loan_weekly_cadence_max_months: input.memberLoanWeeklyCadenceMaxMonths,
    p_non_member_loan_max_term_months: input.nonMemberLoanMaxTermMonths,
  });

  if (error !== null) {
    return finish(error, 'member lending', '', auth.actorId);
  }

  // The monthly convention is a separate, write-once decision on the
  // repayment cadence rather than a policy figure, so it is a separate call —
  // and it is made after the terms, because a cadence activated against terms
  // that then failed to save would be a cadence a borrower could choose for a
  // loan the business has not priced.
  if (input.monthAnchor !== null) {
    const { error: anchorError } = await db.rpc('set_monthly_repayment_convention', {
      p_month_anchor: input.monthAnchor,
    });

    if (anchorError !== null) {
      return finish(anchorError, 'member lending', '', auth.actorId);
    }
  }

  const outstanding =
    (input.interestBasis === null ? 1 : 0) +
    (input.interestMethod === null ? 1 : 0) +
    (input.savingsToLoanMultiplier === null ? 1 : 0);

  const monthly =
    input.monthAnchor === null
      ? ' Monthly repayment dates are still to be chosen, so member loans longer than the weekly collection length cannot yet be scheduled.'
      : '';

  return finish(
    null,
    'member lending',
    outstanding === 0
      ? input.memberLendingOffered
        ? `Member lending settings saved. Member loans can be prepared from today.${monthly}`
        : 'Member lending settings saved. Member lending is closed, as you asked. Loans already approved keep their agreed terms.'
      : `Member lending settings saved. ${String(outstanding)} setting${outstanding === 1 ? '' : 's'} on this page ${outstanding === 1 ? 'is' : 'are'} still to be chosen, and member lending stays closed until ${outstanding === 1 ? 'it is' : 'they are'}.${monthly}`,
    auth.actorId,
  );
}

// ---------------------------------------------------------------------------
// Benefits
// ---------------------------------------------------------------------------

export async function saveBenefitSettingsAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  const parsed = benefitSettingsSchema.safeParse(Object.fromEntries(formData));

  if (!parsed.success) {
    return {
      ok: false,
      message: 'Please check the highlighted settings.',
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const input = parsed.data;

  const auth = await authorize();
  if (!auth.ok) return auth.result;

  const db = await createSupabaseServerClient();

  const { error: availabilityError } = await db.rpc('save_membership_availability', {
    p_benefits_offered: input.benefitsOffered,
    p_benefits_withheld_reason: input.benefitsWithheldReason,
    p_confirm_affects_existing_members: input.confirmAffectsExistingMembers,
  });

  if (availabilityError !== null) {
    return finish(availabilityError, 'benefits', '', auth.actorId);
  }

  const { error } = await db.rpc('save_membership_benefit_settings', {
    p_medical_benefit_rate_bps: input.medicalBenefitRate,
    p_medical_benefit_min_admission_days: input.medicalBenefitMinAdmissionDays,
    p_medical_benefit_cap_mode: input.medicalBenefitCapMode,
    p_medical_benefit_annual_cap: input.medicalBenefitAnnualCap,
    p_medical_benefit_claims_per_year: input.medicalBenefitClaimsPerYear,
    p_medical_benefit_year_basis: input.medicalBenefitYearBasis,
    p_benefit_qualification_basis: input.benefitQualificationBasis,
    p_benefit_waiting_period_days: input.benefitWaitingPeriodDays,
    p_family_condolence_benefit: input.familyCondolenceBenefit,
    p_member_bereavement_benefit: input.memberBereavementBenefit,
    p_death_confirmations_required: input.deathConfirmationsRequired,
  });

  // The medical benefit has three gates of its own and the two death benefits
  // share a fourth, which is why the message is specific: a business that has
  // not settled the yearly ceiling can still pay condolence and bereavement,
  // and telling them "benefits are closed" would be false.
  const medicalOpen =
    input.medicalBenefitCapMode !== null &&
    input.medicalBenefitClaimsPerYear !== null &&
    input.medicalBenefitYearBasis !== null &&
    input.benefitQualificationBasis !== null;

  const deathOpen =
    input.benefitQualificationBasis !== null && input.deathConfirmationsRequired !== null;

  const success = !input.benefitsOffered
    ? 'Benefit settings saved. Benefits are closed, as you asked. Claims already decided are unchanged.'
    : medicalOpen && deathOpen
      ? 'Benefit settings saved. Medical, condolence and bereavement claims can be taken from today.'
      : medicalOpen
        ? 'Benefit settings saved. Medical claims can be taken. The condolence and bereavement payments wait on the settings still to be chosen.'
        : deathOpen
          ? 'Benefit settings saved. Condolence and bereavement claims can be taken. The medical benefit waits on the settings still to be chosen.'
          : 'Benefit settings saved. Benefits stay closed until the settings still to be chosen have been.';

  return finish(error, 'benefits', success, auth.actorId);
}

// ---------------------------------------------------------------------------
// Profit sharing
// ---------------------------------------------------------------------------

export async function saveProfitSharingSettingsAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  const parsed = profitSharingSettingsSchema.safeParse(Object.fromEntries(formData));

  if (!parsed.success) {
    return {
      ok: false,
      message: 'Please check the highlighted settings.',
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const input = parsed.data;

  const auth = await authorize();
  if (!auth.ok) return auth.result;

  const db = await createSupabaseServerClient();

  const { error } = await db.rpc('save_profit_sharing_settings', {
    p_offered: input.profitSharingOffered,
    p_profit_distribution_basis: input.profitDistributionBasis,
    p_withheld_reason: input.profitSharingWithheldReason,
  });

  return finish(
    error,
    'profit sharing',
    input.profitSharingOffered
      ? 'Profit sharing settings saved. Members receive a share of the year’s surplus on the basis you chose.'
      : 'Profit sharing settings saved. Profit sharing is not being offered.',
    auth.actorId,
  );
}

'use server';

/**
 * Writing a membership policy version: drafting it, approving it, putting it
 * in force.
 *
 * ## The gap this closes
 *
 * The screens could read a policy and record its timing, and nothing could
 * approve or activate one. A fresh database ships two unapproved drafts, so
 * `active_membership_policy_id()` returned NULL and every enrolment was
 * refused with *"No membership policy version is in force."* There was no way
 * out of that from inside the application — the business could not start its
 * own membership programme.
 *
 * ## Why these are table writes and not new database functions
 *
 * Because the rules are already in the table, and they are better there.
 * `membership_policy_versions_guard` decides which columns may change and
 * when, stamps approval attribution from the session rather than trusting the
 * caller, and allows `draft -> active` and `active -> superseded` and nothing
 * else. Row Level Security gates every write on `membership:manage_policies`.
 * A new `security definer` function would have to restate all of it, and a
 * restatement is a second opinion waiting to drift.
 *
 * So these actions run as the caller, send the columns the person edited, and
 * let the database refuse what it already refuses. What they add is the thing
 * the database cannot: a sentence that says which field to fix, and — on
 * approval — a refusal to proceed silently.
 *
 * ## Approval is deliberately hard to do by accident
 *
 * Approving freezes every figure. A version approved with decisions still open
 * has those activities closed on it for good, and publishing a new version is
 * the only way back. The database is right to freeze it — a member enrolled
 * under open terms did not agree to the answer somebody writes in afterwards —
 * but a screen that let an Owner walk into it with one button was not.
 *
 * `approvePolicyAction` therefore re-reads the version, works out what is
 * still open, and refuses unless the caller has confirmed they have seen the
 * list. The confirmation is not a capability and it bypasses nothing: the
 * capability check and every database rule are untouched.
 *
 * ## Nothing here chooses a figure
 *
 * No default, no fallback, no suggested amount. Every value posted is one a
 * person typed, and a field left blank is written as NULL — which is what the
 * readiness columns read as "not decided". The business's policy is the
 * business's to set.
 */

import { revalidatePath } from 'next/cache';

import type { ActionResult } from '@/lib/auth/actions';
import { requirePermission } from '@/lib/auth/context';
import { ROUTES } from '@/config/app';
import { mapDatabaseError } from '@/lib/db-errors';
import { businessToday } from '@/lib/domain/datetime';
import {
  type BenefitQualificationBasis,
  type MedicalCapMode,
  type MemberInterestBasis,
  type MemberInterestMethod,
  outstandingPolicyDecisions,
  type ProfitDistributionBasis,
  type SavingsWithdrawalRule,
  UNDECIDED_POLICY_RULE_LABELS,
} from '@/lib/domain/membership';
import { toPublicError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { checkActorRateLimit } from '@/lib/security/rate-limit';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import {
  policyActivationSchema,
  policyApprovalSchema,
  policyDraftCreateSchema,
  policyDraftUpdateSchema,
} from '@/lib/validation/membership-policy';

/** The policy screens all live under one route, so one revalidation serves. */
function revalidatePolicyScreens(): void {
  revalidatePath(ROUTES.membershipPolicies);
  revalidatePath(ROUTES.membership);
}

/**
 * The columns a draft form owns, in database spelling.
 *
 * Shared by create and update so the two cannot drift. `null` is sent
 * explicitly — Supabase omits `undefined`, and an omitted column on an update
 * would silently keep a stale decision the person had just cleared.
 */
function draftColumns(input: {
  readonly title: string;
  readonly registrationFee: number;
  readonly monthlySavingsMinimum: number;
  readonly savingsQualifyingMonths: number;
  readonly memberLoanInterestRateBps: number;
  readonly memberLoanMaxTermMonths: number;
  readonly memberLoanWeeklyCadenceMaxMonths: number;
  readonly nonMemberLoanMaxTermMonths: number;
  readonly medicalBenefitRateBps: number;
  readonly medicalBenefitMinAdmissionDays: number;
  readonly familyCondolenceBenefit: number;
  readonly memberBereavementBenefit: number;
  readonly interestBasis: string | null;
  readonly interestMethod: string | null;
  readonly savingsToLoanMultiplierBps: number | null;
  readonly qualifyingMonthsConsecutive: boolean | null;
  readonly savingsWithdrawalWithActiveLoan: string | null;
  readonly profitDistributionBasis: string | null;
  readonly medicalBenefitCapMode: string | null;
  readonly medicalBenefitAnnualCap: number | null;
  readonly medicalBenefitClaimsPerYear: number | null;
  readonly medicalBenefitYearBasis: string | null;
  readonly benefitQualificationBasis: string | null;
  readonly benefitWaitingPeriodDays: number | null;
  readonly deathConfirmationsRequired: number | null;
  readonly meetingAbsenceFine: number | null;
  readonly notes: string;
}) {
  return {
    title: input.title,
    registration_fee: input.registrationFee,
    monthly_savings_minimum: input.monthlySavingsMinimum,
    savings_qualifying_months: input.savingsQualifyingMonths,
    member_loan_interest_rate_bps: input.memberLoanInterestRateBps,
    member_loan_max_term_months: input.memberLoanMaxTermMonths,
    member_loan_weekly_cadence_max_months: input.memberLoanWeeklyCadenceMaxMonths,
    non_member_loan_max_term_months: input.nonMemberLoanMaxTermMonths,
    medical_benefit_rate_bps: input.medicalBenefitRateBps,
    medical_benefit_min_admission_days: input.medicalBenefitMinAdmissionDays,
    family_condolence_benefit: input.familyCondolenceBenefit,
    member_bereavement_benefit: input.memberBereavementBenefit,
    interest_basis: input.interestBasis,
    interest_method: input.interestMethod,
    savings_to_loan_multiplier_bps: input.savingsToLoanMultiplierBps,
    qualifying_months_consecutive: input.qualifyingMonthsConsecutive,
    savings_withdrawal_with_active_loan: input.savingsWithdrawalWithActiveLoan,
    profit_distribution_basis: input.profitDistributionBasis,
    medical_benefit_cap_mode: input.medicalBenefitCapMode,
    medical_benefit_annual_cap: input.medicalBenefitAnnualCap,
    medical_benefit_claims_per_year: input.medicalBenefitClaimsPerYear,
    medical_benefit_year_basis: input.medicalBenefitYearBasis,
    benefit_qualification_basis: input.benefitQualificationBasis,
    benefit_waiting_period_days: input.benefitWaitingPeriodDays,
    death_confirmations_required: input.deathConfirmationsRequired,
    meeting_absence_fine: input.meetingAbsenceFine,
    notes: input.notes === '' ? null : input.notes,
  };
}

export interface PolicyWriteResult extends ActionResult {
  /** The version that was created, so the caller can open it. */
  readonly policyId?: string;
}

/** Start a new draft version. */
export async function createPolicyDraftAction(
  _previous: PolicyWriteResult | undefined,
  formData: FormData,
): Promise<PolicyWriteResult> {
  const parsed = policyDraftCreateSchema.safeParse(Object.fromEntries(formData));

  if (!parsed.success) {
    return {
      ok: false,
      message: 'Please check the highlighted fields.',
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const input = parsed.data;

  try {
    const actor = await requirePermission('membership_policy:manage');

    const limit = await checkActorRateLimit('settings.update', actor.profileId);
    if (!limit.allowed) return { ok: false, message: limit.message };

    const db = await createSupabaseServerClient();

    const { data, error } = await db
      .from('membership_policy_versions')
      .insert({
        version: input.version,
        status: 'draft',
        ...draftColumns(input),
      })
      .select('id')
      .single();

    if (error !== null) {
      // The version number is unique, and it is the one collision a person
      // will actually hit: they reach for 2.0 because the policy they are
      // replacing is 2.0.
      if (error.code === '23505') {
        return {
          ok: false,
          message: `Version ${input.version} already exists. Choose a version number that is not in use.`,
          fieldErrors: { version: ['This version number is already taken.'] },
        };
      }

      logger.warn('Could not create a membership policy draft.', { code: error.code });
      return {
        ok: false,
        message: toPublicError(mapDatabaseError(error, 'policy')).message,
      };
    }

    logger.info('Membership policy draft created.', {
      actorId: actor.profileId,
      version: input.version,
    });

    revalidatePolicyScreens();

    return {
      ok: true,
      message: `Version ${input.version} saved as a draft. Nothing is in force until it is approved and activated.`,
      policyId: data.id,
    };
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }
}

/** Change a draft that has not been approved. */
export async function updatePolicyDraftAction(
  _previous: PolicyWriteResult | undefined,
  formData: FormData,
): Promise<PolicyWriteResult> {
  const parsed = policyDraftUpdateSchema.safeParse(Object.fromEntries(formData));

  if (!parsed.success) {
    return {
      ok: false,
      message: 'Please check the highlighted fields.',
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const input = parsed.data;

  try {
    const actor = await requirePermission('membership_policy:manage');

    const limit = await checkActorRateLimit('settings.update', actor.profileId);
    if (!limit.allowed) return { ok: false, message: limit.message };

    const db = await createSupabaseServerClient();

    const { error } = await db
      .from('membership_policy_versions')
      .update(draftColumns(input))
      .eq('id', input.policyId);

    if (error !== null) {
      logger.warn('Could not update a membership policy draft.', { code: error.code });
      return {
        ok: false,
        message: toPublicError(mapDatabaseError(error, 'policy')).message,
      };
    }

    logger.info('Membership policy draft updated.', {
      actorId: actor.profileId,
      policyId: input.policyId,
    });

    revalidatePolicyScreens();
    revalidatePath(`${ROUTES.membershipPolicies}/${input.policyId}`);

    return { ok: true, message: 'The draft has been saved.' };
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }
}

/**
 * Approve a draft, which freezes it.
 *
 * Refuses an incomplete version unless the caller has confirmed they have seen
 * what will be closed on it. The outstanding decisions are recomputed here
 * from the stored row rather than taken from the form, so a stale screen
 * cannot smuggle an acknowledgement past a decision that has since been
 * cleared.
 */
export async function approvePolicyAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  const parsed = policyApprovalSchema.safeParse(Object.fromEntries(formData));

  if (!parsed.success) {
    return {
      ok: false,
      message: 'Please check the highlighted fields.',
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const input = parsed.data;

  try {
    const actor = await requirePermission('membership_policy:manage');

    const limit = await checkActorRateLimit('settings.update', actor.profileId);
    if (!limit.allowed) return { ok: false, message: limit.message };

    const db = await createSupabaseServerClient();

    const { data: policy, error: readError } = await db
      .from('membership_policy_versions')
      // One literal rather than a concatenation: the typed client reads the
      // column list to infer the row, and a built-up string infers nothing.
      .select(
        'id, version, status, approved_at, effective_from, interest_basis, interest_method, savings_to_loan_multiplier_bps, qualifying_months_consecutive, savings_withdrawal_with_active_loan, profit_distribution_basis, medical_benefit_annual_cap, medical_benefit_claims_per_year, benefit_waiting_period_days, medical_benefit_cap_mode, benefit_qualification_basis, medical_benefit_year_basis, death_confirmations_required',
      )
      .eq('id', input.policyId)
      .maybeSingle();

    if (readError !== null) {
      logger.warn('Could not read a policy version for approval.', {
        code: readError.code,
      });
      return {
        ok: false,
        message: toPublicError(mapDatabaseError(readError, 'policy')).message,
      };
    }

    if (policy === null) {
      return { ok: false, message: 'That policy version could not be found.' };
    }

    if (policy.approved_at !== null) {
      return {
        ok: false,
        message: `Version ${policy.version} has already been approved.`,
      };
    }

    if (policy.status !== 'draft') {
      return {
        ok: false,
        message: `Only a draft can be approved. Version ${policy.version} is ${policy.status}.`,
      };
    }

    // The database refuses an active version without an effective date, and
    // the timing is recorded by its own action. Said here so the person is
    // told before approval freezes the version rather than after.
    if (policy.effective_from === null) {
      return {
        ok: false,
        message:
          'Record the date this version takes effect before approving it. Approval freezes the version, and the date cannot be set afterwards.',
      };
    }

    // An effective date is unique among versions that are not drafts —
    // `membership_policy_versions_effective_from_unique`. Checked here
    // because approval freezes the date: a version approved onto a date
    // another non-draft version already holds can never be put in force, and
    // the only way out is to publish a new one. Said now, while the date can
    // still be changed, rather than as a unique-violation later.
    const { data: dateClash, error: clashError } = await db
      .from('membership_policy_versions')
      .select('version')
      .neq('status', 'draft')
      .eq('effective_from', policy.effective_from)
      .limit(1);

    if (clashError !== null) {
      logger.warn('Could not check a policy version effective date.', {
        code: clashError.code,
      });
      return {
        ok: false,
        message: toPublicError(mapDatabaseError(clashError, 'policy')).message,
      };
    }

    const clashingVersion = (dateClash ?? [])[0]?.version;

    if (clashingVersion !== undefined) {
      return {
        ok: false,
        message:
          `Version ${clashingVersion} already takes effect on ${policy.effective_from}, and no two versions may share an effective date once they leave draft. ` +
          `Record a different date for version ${policy.version} before approving it — after approval the date is frozen and the version could never be put in force.`,
      };
    }

    const outstanding = outstandingPolicyDecisions({
      status: 'draft',
      approvedAt: null,
      // Cast rather than re-validated, for the reason `toPolicy` casts the
      // same columns: each one's CHECK constraint *is* the vocabulary, so a
      // value outside it cannot be in the table. NULL is carried through as
      // NULL, because NULL is the thing being counted here.
      interestBasis: policy.interest_basis as MemberInterestBasis | null,
      interestMethod: policy.interest_method as MemberInterestMethod | null,
      savingsToLoanMultiplierBps: policy.savings_to_loan_multiplier_bps,
      qualifyingMonthsConsecutive: policy.qualifying_months_consecutive,
      savingsWithdrawalWithActiveLoan:
        policy.savings_withdrawal_with_active_loan as SavingsWithdrawalRule | null,
      profitDistributionBasis:
        policy.profit_distribution_basis as ProfitDistributionBasis | null,
      medicalBenefitAnnualCap: policy.medical_benefit_annual_cap,
      medicalBenefitClaimsPerYear: policy.medical_benefit_claims_per_year,
      benefitWaitingPeriodDays: policy.benefit_waiting_period_days,
      medicalBenefitCapMode: policy.medical_benefit_cap_mode as MedicalCapMode | null,
      benefitQualificationBasis:
        policy.benefit_qualification_basis as BenefitQualificationBasis | null,
      medicalBenefitYearBasis: policy.medical_benefit_year_basis as
        'calendar_year' | 'enrolment_anniversary' | null,
      deathConfirmationsRequired: policy.death_confirmations_required,
    });

    if (outstanding.length > 0 && !input.acknowledgedIncomplete) {
      return {
        ok: false,
        message:
          `${String(outstanding.length)} decision${outstanding.length === 1 ? '' : 's'} on version ${policy.version} ` +
          'have not been taken. Approving freezes the version, so whatever they hold now is what it holds for ever, ' +
          'and the parts of the programme that depend on them stay closed until a new version is published. ' +
          'Go back and complete them, or confirm that you want to approve the version as it stands.',
        fieldErrors: {
          acknowledgedIncomplete: outstanding.map(
            (rule) => UNDECIDED_POLICY_RULE_LABELS[rule],
          ),
        },
      };
    }

    // `approved_at` is sent only to signal the intent. The table's guard
    // overwrites it with `now()` and stamps `approved_by` and
    // `approved_by_label` from the session, because approval attribution is
    // the database's to assert and not a caller's to claim.
    const { error } = await db
      .from('membership_policy_versions')
      .update({
        approved_at: new Date().toISOString(),
        approval_reference: input.reference,
      })
      .eq('id', input.policyId);

    if (error !== null) {
      logger.warn('Could not approve a membership policy version.', {
        code: error.code,
      });
      return {
        ok: false,
        message: toPublicError(mapDatabaseError(error, 'policy')).message,
      };
    }

    logger.info('Membership policy version approved.', {
      actorId: actor.profileId,
      policyId: input.policyId,
      outstanding: outstanding.length,
    });

    revalidatePolicyScreens();
    revalidatePath(`${ROUTES.membershipPolicies}/${input.policyId}`);

    return {
      ok: true,
      message:
        outstanding.length === 0
          ? `Version ${policy.version} is approved. Activate it to put it in force.`
          : `Version ${policy.version} is approved, with ${String(outstanding.length)} decision${outstanding.length === 1 ? '' : 's'} left open. Activate it to put it in force.`,
    };
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }
}

/** Put an approved version in force. */
export async function activatePolicyAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  const parsed = policyActivationSchema.safeParse(Object.fromEntries(formData));

  if (!parsed.success) {
    return { ok: false, message: 'That policy version could not be identified.' };
  }

  const input = parsed.data;

  try {
    const actor = await requirePermission('membership_policy:manage');

    const limit = await checkActorRateLimit('settings.update', actor.profileId);
    if (!limit.allowed) return { ok: false, message: limit.message };

    const db = await createSupabaseServerClient();

    const { data: policy, error: readError } = await db
      .from('membership_policy_versions')
      .select('id, version, status, approved_at, effective_from')
      .eq('id', input.policyId)
      .maybeSingle();

    if (readError !== null) {
      return {
        ok: false,
        message: toPublicError(mapDatabaseError(readError, 'policy')).message,
      };
    }

    if (policy === null) {
      return { ok: false, message: 'That policy version could not be found.' };
    }

    if (policy.status === 'active') {
      return { ok: false, message: `Version ${policy.version} is already in force.` };
    }

    if (policy.status !== 'draft') {
      return {
        ok: false,
        message: `Version ${policy.version} is ${policy.status} and cannot be put in force.`,
      };
    }

    if (policy.approved_at === null) {
      return {
        ok: false,
        message: `Approve version ${policy.version} before putting it in force.`,
      };
    }

    // Only one version is in force at a time — a partial unique index says so.
    // Replacing one is a different operation with its own machinery: members
    // have to be carried across, and `begin_membership_policy_transition`
    // exists to do it. Caught here so the person is sent there rather than
    // meeting a unique-violation.
    const { data: inForce, error: inForceError } = await db
      .from('membership_policy_versions')
      .select('version')
      .eq('status', 'active')
      .maybeSingle();

    if (inForceError !== null) {
      return {
        ok: false,
        message: toPublicError(mapDatabaseError(inForceError, 'policy')).message,
      };
    }

    if (inForce !== null) {
      return {
        ok: false,
        message: `Version ${inForce.version} is already in force. Replacing it moves every member across, so use policy transition management rather than activating this version directly.`,
      };
    }

    const { error } = await db
      .from('membership_policy_versions')
      .update({ status: 'active' })
      .eq('id', input.policyId);

    if (error !== null) {
      logger.warn('Could not activate a membership policy version.', {
        code: error.code,
      });

      // The effective date is unique among versions that are not drafts.
      // Approval has already frozen this one's date, so there is nothing to
      // fix here — the honest answer is a new version, and saying so beats a
      // generic failure. `approvePolicyAction` refuses this case before the
      // freeze, so reaching it means a version left draft in between.
      if (error.code === '23505') {
        return {
          ok: false,
          message:
            `Another version that is in force or superseded already takes effect on ${policy.effective_from ?? 'that date'}, and no two may share an effective date. ` +
            `Version ${policy.version} was approved onto that date, so its date can no longer be changed — publish a new version with a different effective date.`,
        };
      }

      return {
        ok: false,
        message: toPublicError(mapDatabaseError(error, 'policy')).message,
      };
    }

    logger.info('Membership policy version activated.', {
      actorId: actor.profileId,
      policyId: input.policyId,
    });

    revalidatePolicyScreens();
    revalidatePath(`${ROUTES.membershipPolicies}/${input.policyId}`);
    revalidatePath(ROUTES.enrolMember);

    return {
      ok: true,
      message:
        policy.effective_from !== null &&
        // Asked in Kampala, not in UTC. Near midnight the two disagree, and
        // the sentence that comes out would be wrong for three hours a day.
        policy.effective_from > businessToday()
          ? `Version ${policy.version} is in force from ${policy.effective_from}. Members can be enrolled from that date.`
          : `Version ${policy.version} is now in force. Members can be enrolled.`,
    };
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }
}

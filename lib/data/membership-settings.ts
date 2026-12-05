import 'server-only';

import { unstable_rethrow } from 'next/navigation';

import { logger } from '@/lib/logger';
import {
  type MembershipActivity,
  type MembershipAvailability,
  MEMBERSHIP_ACTIVITIES,
} from '@/lib/domain/membership';
import { type MonthAnchor, isMonthAnchor } from '@/lib/domain/membership-settings';
import { createSupabaseServerClient } from '@/lib/supabase/server';

/**
 * Reading the Membership Settings screen's state.
 *
 * ## Why the readiness comes from the database and not from the policy row
 *
 * The settings screen has to answer two different questions, and only one of
 * them can be answered from a row it is holding:
 *
 *   * *What are the terms?* — the policy version in force, or on a fresh
 *     installation the shipped draft the screen is editing. A row.
 *   * *What is open, and what is holding the rest up?* — a question about the
 *     terms, the availability switches, the business date **and** the
 *     repayment cadence table. Four sources, and the authoritative answer is
 *     `membership_activity_readiness()`, which asks all of them in one call.
 *
 * Computing the second in TypeScript from the first would be a second
 * implementation of the gate, and `lib/domain/membership.ts` already explains
 * at length why there is exactly one. So this module reads the database's
 * answer and the interface renders it.
 */

export interface MembershipActivityState {
  readonly activity: MembershipActivity;
  /** Is the business offering this at the moment? */
  readonly offered: boolean;
  /** Why not, in the business's own words. Null while it is offered. */
  readonly withheldReason: string | null;
  /** Have the terms this activity needs been decided? */
  readonly termsReady: boolean;
  /** Has the version in force started? */
  readonly started: boolean;
  /** Offered, decided and started — so a counter may act on it. */
  readonly open: boolean;
  /**
   * Settings-screen field names of what is stopping this activity. Business
   * labels come from `MEMBERSHIP_SETTINGS`; these are the stable keys.
   */
  readonly missingSettings: readonly string[];
  /**
   * Settings that limit the activity without closing it — today, only the
   * monthly repayment convention, which closes monthly member loans and
   * leaves weekly ones open.
   */
  readonly limitedBySettings: readonly string[];
}

/** What a settings save leaves untouched, with today's counts. */
export interface MembershipSettingsEffects {
  readonly versionInForce: string | null;
  readonly membersEnrolled: number;
  readonly membershipApplicationsPending: number;
  readonly savingsAccountsOpen: number;
  readonly memberLoansOutstanding: number;
  readonly memberLoansClosed: number;
  readonly benefitClaimsDecided: number;
  readonly preservedByASettingsSave: readonly string[];
}

function isActivityName(value: string): value is MembershipActivity {
  return (MEMBERSHIP_ACTIVITIES as readonly string[]).includes(value);
}

/**
 * Every membership activity's state, from the database's own gate.
 *
 * Returns the empty list when it cannot be read, and the callers treat that
 * as "nothing is open" — the safe direction, and the one a fresh installation
 * is already in.
 */
export async function getMembershipActivityStates(): Promise<
  readonly MembershipActivityState[]
> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc('membership_activity_readiness');

  if (error !== null) {
    unstable_rethrow(error);
    logger.warn('Could not read membership activity readiness.', { code: error.code });
    return [];
  }

  return (data ?? [])
    .filter((row) => isActivityName(row.activity))
    .map((row) => ({
      activity: row.activity as MembershipActivity,
      offered: row.offered,
      withheldReason: row.withheld_reason,
      termsReady: row.terms_ready,
      started: row.started,
      open: row.open,
      missingSettings: row.missing_settings ?? [],
      limitedBySettings: row.limited_by_settings ?? [],
    }));
}

/**
 * The availability half of the gate, in the shape `isActivityReady()` takes.
 *
 * Derived from the same readiness call rather than read separately, so a
 * screen cannot show one source's availability beside another's readiness.
 * An activity the call did not mention reads as not offered: a gate that
 * fails shut is the right one.
 */
export function toAvailability(
  states: readonly MembershipActivityState[],
): MembershipAvailability {
  const offered = (activity: MembershipActivity): boolean =>
    states.find((state) => state.activity === activity)?.offered ?? false;

  const reasons: Partial<Record<MembershipActivity, string>> = {};

  for (const state of states) {
    if (!state.offered && state.withheldReason !== null) {
      reasons[state.activity] = state.withheldReason;
    }
  }

  return {
    enrolment: offered('enrolment'),
    savings: offered('savings'),
    lending: offered('lending'),
    benefits: offered('benefits'),
    profitSharing: offered('profit_sharing'),
    withheldReasons: reasons,
  };
}

/** Availability on its own, for the screens that gate a counter action. */
export async function getMembershipAvailability(): Promise<MembershipAvailability> {
  return toAvailability(await getMembershipActivityStates());
}

/**
 * The monthly repayment convention, and whether it has been chosen.
 *
 * Read from the cadence table rather than from a policy version, because that
 * is where it lives: a repayment convention is a property of the cadence that
 * loans are scheduled against, and `loan_schedules` snapshots it so an
 * existing schedule stays explicable.
 */
export async function getMonthlyRepaymentConvention(): Promise<{
  readonly anchor: MonthAnchor | null;
  readonly cadenceActive: boolean;
}> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('repayment_frequencies')
    .select('month_anchor, is_active')
    .eq('cadence_kind', 'calendar_month')
    .order('sort_order', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (error !== null) {
    unstable_rethrow(error);
    logger.warn('Could not read the monthly repayment convention.', {
      code: error.code,
    });
    return { anchor: null, cadenceActive: false };
  }

  if (data === null) {
    return { anchor: null, cadenceActive: false };
  }

  return {
    // A value outside the vocabulary is treated as undecided rather than
    // rendered. The CHECK constraint makes it impossible; failing shut costs
    // nothing if it ever becomes possible.
    anchor: isMonthAnchor(data.month_anchor) ? data.month_anchor : null,
    cadenceActive: data.is_active,
  };
}

/**
 * What a settings save does not change, with the numbers behind it.
 *
 * The brief's ordinary workflow is *configure → review effects → save*, and
 * this is the review. Stating "no existing loan is repriced" over a count of
 * fourteen outstanding member loans is a different sentence from stating it
 * over nothing at all.
 */
export async function getMembershipSettingsEffects(): Promise<MembershipSettingsEffects | null> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc('membership_settings_effects');

  if (error !== null) {
    unstable_rethrow(error);
    logger.warn('Could not read the membership settings effects.', {
      code: error.code,
    });
    return null;
  }

  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    return null;
  }

  const row = data as Record<string, unknown>;

  const count = (key: string): number => {
    const value = row[key];
    const parsed = typeof value === 'string' ? Number(value) : value;
    return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : 0;
  };

  return {
    versionInForce:
      typeof row.version_in_force === 'string' ? row.version_in_force : null,
    membersEnrolled: count('members_enrolled'),
    membershipApplicationsPending: count('membership_applications_pending'),
    savingsAccountsOpen: count('savings_accounts_open'),
    memberLoansOutstanding: count('member_loans_outstanding'),
    memberLoansClosed: count('member_loans_closed'),
    benefitClaimsDecided: count('benefit_claims_decided'),
    preservedByASettingsSave: Array.isArray(row.preserved_by_a_settings_save)
      ? row.preserved_by_a_settings_save.filter(
          (entry): entry is string => typeof entry === 'string',
        )
      : [],
  };
}

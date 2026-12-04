import 'server-only';

import { cache } from 'react';

import { logger } from '@/lib/logger';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { isLiveMembershipStatus } from '@/lib/domain/membership';
import type { MembershipStatus } from '@/lib/domain/membership';

/**
 * What the signed-in customer's own records say their portal contains.
 *
 * ## Why this exists at all
 *
 * The portal's nine sections are not all available to every customer. An
 * ordinary borrower has no savings account, no membership and no benefit
 * entitlement, and the authorization's §8 is explicit that unavailable
 * functionality must not be displayed. A menu that offered *My Savings* to a
 * borrower who is not a member would lead them to an empty page and invite
 * the question of whether the business has lost their money.
 *
 * ## Why capabilities cannot decide it
 *
 * Membership is **data, not a role**. There is no `member` role and there
 * should not be one: a client who enrols keeps the single authentication
 * identity they already had, which is the whole of §4's "one person, one
 * account". So every member and every non-member holds exactly the same three
 * capabilities — `portal:view`, `account:view`, `account:update` — and
 * `canReachNavItem` cannot tell them apart. The data has to.
 *
 * ## This is not a security boundary, and must not be read as one
 *
 * These flags decide what the *menu* offers. What a customer may *read* is
 * decided by Row Level Security: every table behind these sections carries a
 * `profile_id = current_profile_id()` self-clause, so an ordinary borrower who
 * types `/portal/savings` into the address bar reaches a page whose queries
 * return nothing, and the page says so. Hiding the entry is a courtesy to the
 * reader; the policies are what refuse the data. The acceptance scenario
 * P3-14 exercises exactly that URL as a non-member, for that reason.
 *
 * ## Request-scoped, through `cache()`
 *
 * The shell needs these flags to build the menu and each page needs them
 * again to decide what to render, which without memoisation is two or three
 * identical reads of the customer's own record per navigation.
 * `lib/data/company.ts` is the precedent and its note applies here too: this
 * is React's per-render memoisation, never shared between requests or between
 * users, and the read still goes through the caller's own client so the
 * policies decide what comes back.
 */
export interface PortalFeatures {
  /**
   * Their own client record's id, or null when this login has none linked.
   *
   * Carried here rather than read again by every page. It is not a secret and
   * not a capability: the self-clause on `clients` returns exactly one row —
   * theirs — so this is the id of the record the policies have already decided
   * belongs to this login, and every reader it is passed to re-applies those
   * same policies.
   */
  readonly clientId: string | null;
  /** Their own client record exists and is linked to this login. */
  readonly hasClientRecord: boolean;
  /** They hold, or have held, a membership. */
  readonly membership: boolean;
  /** The membership is live — `pending` or `active`, not ended. */
  readonly membershipLive: boolean;
  /** Their live membership's id, for the sections keyed on one. */
  readonly membershipId: string | null;
  /** Their membership number, as issued. */
  readonly membershipNumber: string | null;
  /** A savings account has been opened for them. */
  readonly savings: boolean;
  /** The policy governing their membership has benefits switched on. */
  readonly benefits: boolean;
}

export const NO_PORTAL_FEATURES: PortalFeatures = {
  clientId: null,
  hasClientRecord: false,
  membership: false,
  membershipLive: false,
  membershipId: null,
  membershipNumber: null,
  savings: false,
  benefits: false,
};

/**
 * One read of the three facts the portal menu turns on.
 *
 * Deliberately **not** assembled from `getOwnClientRecord`,
 * `listClientMemberships` and `getSavingsAccountForClient`. Those three are
 * the right readers for a page that needs the whole record; here the shell
 * needs five booleans on every single navigation, and the detail readers
 * between them issue six queries and return the customer's full identity,
 * every membership they have ever held and their whole savings position.
 *
 * So this asks three narrow questions instead, each one column wide, each
 * through the caller's own client and therefore each subject to the
 * self-clause that makes the answer theirs.
 */
export const getPortalFeatures = cache(async (): Promise<PortalFeatures> => {
  const supabase = await createSupabaseServerClient();

  // The self-clause on `clients` returns exactly one row — their own — so no
  // profile id is passed and none is needed. `maybeSingle` rather than
  // `single`: a login whose client record staff have not linked yet is a
  // normal state, not an error.
  const { data: client, error: clientError } = await supabase
    .from('clients')
    .select('id')
    .maybeSingle();

  if (clientError !== null) {
    logger.warn('Could not resolve the portal features of the signed-in customer.', {
      code: clientError.code,
    });
    return NO_PORTAL_FEATURES;
  }

  if (client === null) return NO_PORTAL_FEATURES;

  const clientId = String(client.id);

  const [membershipResult, savingsResult] = await Promise.all([
    // `membership_register` rather than `memberships`, because the policy
    // gates a benefits entry depends on live on the version governing this
    // member and the register already joins it. Newest first, because a
    // customer who withdrew and rejoined has two rows and the current one
    // decides what their portal offers.
    supabase
      .from('membership_register')
      .select('id, membership_number, status, policy_benefits_enabled')
      .eq('client_id', clientId)
      .order('applied_on', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('savings_accounts')
      .select('id')
      .eq('client_id', clientId)
      .limit(1)
      .maybeSingle(),
  ]);

  if (membershipResult.error !== null) {
    logger.warn('Could not read the membership of the signed-in customer.', {
      code: membershipResult.error.code,
    });
  }

  const membershipRow = membershipResult.data;
  const membership = membershipRow !== null && membershipRow !== undefined;
  const status = membership ? (String(membershipRow.status) as MembershipStatus) : null;
  const membershipLive = status !== null && isLiveMembershipStatus(status);

  return {
    clientId,
    hasClientRecord: true,
    membership,
    membershipLive,
    membershipId: membership ? String(membershipRow.id) : null,
    membershipNumber: membership ? String(membershipRow.membership_number) : null,
    savings:
      savingsResult.error === null &&
      savingsResult.data !== null &&
      savingsResult.data !== undefined,
    // Benefits are offered only while the membership is live *and* the policy
    // version governing it has them switched on. A member whose membership
    // ended keeps their claim history, and reaches it through Membership
    // rather than through a section that invites a new claim they cannot make.
    benefits: membershipLive && membershipRow?.policy_benefits_enabled === true,
  };
});

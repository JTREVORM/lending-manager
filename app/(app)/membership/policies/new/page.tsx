import { permanentRedirect } from 'next/navigation';

import { ROUTES } from '@/config/app';

/**
 * The old "new policy version" screen, now a redirect.
 *
 * ## Why a redirect rather than a deletion
 *
 * §12 of the Phase 8 brief: *"Handle old routes safely and deliberately."*
 * This path was linked from the policy register, from the Phase 2–4 handover
 * documents and from at least one acceptance test, and it is the sort of URL
 * an Owner bookmarks the first time somebody walks them through the system.
 * A 404 would read as the feature having been removed; it has been replaced.
 *
 * `permanentRedirect` rather than `redirect`, because the move is permanent:
 * there is no circumstance in which drafting a version by hand becomes the
 * ordinary way to change a setting again. A browser and a crawler may both
 * remember it.
 *
 * ## What the person loses, and what they gain
 *
 * They lose nothing they could do. Everything this form wrote — the fee, the
 * savings minimum, the rate, the benefit amounts, all forty figures — is on
 * Membership Settings, in the business's own words and without the four
 * further steps this screen's output then needed. The audit trail and the
 * version history are unchanged and are read at `/membership/policies`.
 *
 * No permission is checked before redirecting: the destination guards itself
 * with `membership:view`, and its forms with `membership_policy:manage`. A
 * guard here would only decide *which* screen refuses somebody.
 */
export default function NewMembershipPolicyPage() {
  permanentRedirect(ROUTES.membershipSettings);
}

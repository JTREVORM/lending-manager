import { permanentRedirect } from 'next/navigation';

import { ROUTES } from '@/config/app';

/**
 * Policy transition management, now a redirect to Membership Settings.
 *
 * ## What was here
 *
 * A screen that previewed each member's qualification before and after a
 * proposed policy version, recorded an authorized activation date on a
 * draft, opened a transition batch, and applied a verified transition per
 * member. It was careful work and the machinery behind it is untouched —
 * `preview_membership_policy_transition`, `begin_membership_policy_transition`,
 * `transition_membership_to_policy` and `complete_membership_policy_transition`
 * are all still in the database, still audited, and still refuse to move a
 * member without that member's recorded acceptance.
 *
 * ## Why the screen is gone anyway
 *
 * §2 of the brief names *"policy transition management"* as one of the seven
 * things an ordinary business user must no longer have to interact with, and
 * it is right. Reading that screen required knowing what a policy version
 * was, that two of them could be in play at once, and that a member could be
 * on either.
 *
 * What replaced it is not a simpler version of the same screen — it is the
 * distinction the brief asks for in §8. Saving Membership Settings governs
 * **applications taken from now on**. Members already enrolled keep the terms
 * they accepted, which is what makes saving settings safe enough to be a
 * single button. Moving existing members onto new terms is a different act,
 * with each member's consent on the record, and it is not part of configuring
 * the business.
 *
 * ## So how does a business move its existing members?
 *
 * Deliberately, and not from a settings screen. The database functions are
 * the authorized route and they are reached by somebody holding
 * `membership_policy:manage` acting on a named member with that member's
 * acceptance recorded. That is a narrower surface than this screen was, on
 * purpose: §8 asks that a change with material retrospective implications
 * require explicit authorized confirmation, and a per-member acceptance is
 * the strongest form of that this system has.
 *
 * It is recorded as an outstanding limitation in `PHASE-8-HANDOVER.md` rather
 * than presented as complete: a business with an existing book that wants to
 * move it onto new terms has no self-service screen for that today.
 */
export default function PolicyTransitionsPage() {
  permanentRedirect(ROUTES.membershipSettings);
}

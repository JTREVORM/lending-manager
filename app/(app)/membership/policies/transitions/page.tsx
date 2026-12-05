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
 * What replaced it is not a simpler version of the same screen. It is the
 * distinction the brief draws in §8, moved out of the user's hands and into
 * the resolution itself:
 *
 *   - **What is already recorded does not move.** An approved loan keeps its
 *     rate, its term and every due date on its schedule. A benefit claim is
 *     assessed under the terms it was made under. A month already saved is
 *     judged against the minimum that was in force that month. None of that
 *     is re-read when an Owner saves a figure.
 *   - **What happens next runs on the terms in force.** A new application, a
 *     new deposit, a new claim — by a member enrolled last year as much as by
 *     one enrolled this morning. §8 asks that a change affecting future
 *     applications be distinguished from one reaching existing members, and a
 *     new application by an existing member is a future application.
 *
 * That is `membership_governing_policy()`, redefined in
 * `20261204030000_terms_reach_the_members_already_enrolled.sql`. The first cut
 * of this phase left existing members frozen to the version they enrolled
 * under, which read well in a handover and was a serious defect in a browser:
 * the gates on a superseded version are false, so the first time an Owner
 * changed the registration fee the programme closed to every member already
 * in it — no deposit, no application, no claim, and a portal with its
 * Benefits section gone.
 *
 * ## So what is a transition for now?
 *
 * Recording consent, where a business wants it on the record. The functions
 * still write a dated assignment per member against that member's verified
 * acceptance, and that assignment still wins over the terms in force — so a
 * business that pins its book deliberately keeps what it pinned. Nothing in
 * the interface asks an ordinary user to do it, and nothing needs it done.
 */
export default function PolicyTransitionsPage() {
  permanentRedirect(ROUTES.membershipSettings);
}

import 'server-only';

import { logger } from '@/lib/logger';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { AuthContext } from '@/lib/auth/context';
import type { PasswordChangeMode } from '@/lib/auth/password-change';

/**
 * Which password-change workflow a caller is entitled to, decided by the
 * server.
 *
 * ## The question this answers
 *
 * A newly provisioned user signs in with the temporary password their
 * administrator issued, is sent to the change-password screen, and is asked
 * for their current password again. That second ask is the defect: the
 * sign-in that put them on the screen was a successful authentication with
 * that very password, moments earlier. Re-typing it proves nothing the server
 * does not already know, and it is the step people were failing on — the
 * temporary password is long, was read off a message, and the box that wants
 * it looks exactly like the one that does not.
 *
 * So the current-password box is dropped for that case and only that case.
 * Everything about whether the case applies is decided here, server-side,
 * from two facts the browser cannot influence:
 *
 *   1. **The database says a change is forced.** `must_change_password` is
 *      maintained entirely by the database — raised when an administrator
 *      issues a temporary password, clearable only through
 *      `confirm_password_change`, which is `service_role`-only (migration
 *      20261002000800). It arrives here through `current_session_context()`
 *      on the same request as every other authorization fact.
 *
 *   2. **The last real sign-in is recent.** `profiles.last_sign_in_at` is
 *      stamped by `public.record_sign_in()` and refused from every other
 *      writer by a guard trigger — so it marks an actual password sign-in and
 *      nothing else. In particular a token refresh does not move it, which is
 *      exactly the property wanted: a session kept alive for eight hours is
 *      not evidence that the person at the keyboard typed a password.
 *
 * ## Why not read it from the token, or from the Auth service
 *
 * The access token's `iat` moves on every refresh, so a stale session would
 * look freshly authenticated for as long as it was left open — the opposite of
 * what this measures. GoTrue's own `last_sign_in_at` would do, but reaching
 * it means an extra HTTP round trip to the Auth service on a screen that
 * already has the profile in hand, and the harness that drives the browser
 * suite reports it as "now" unconditionally, which would make the stale case
 * untestable. The column the application itself stamps is the honest source
 * and is already under a database guarantee.
 *
 * ## Read with the privileged client, and why that is not a shortcut
 *
 * An account under a forced change holds no `current_profile_id()` — that is
 * the authorization boundary Phase 18 put in place — so it cannot select its
 * own profile row, `last_sign_in_at` included. The privileged client is used
 * for exactly one narrow read, keyed on the auth identity the verified token
 * already established, returning exactly one timestamp about the caller
 * themselves. It is the same client, and the same trust, the confirmation step
 * at the end of this workflow already requires; no new secret and no new
 * reachability is introduced.
 *
 * ## The three answers, and which way each fails
 *
 * `'mandatory'` is the only one that skips the current-password proof, and it
 * is returned only when both facts hold. Every uncertainty — the read failed,
 * the column is null, the secret key is not configured, the stamp is old —
 * resolves to a mode that *asks for the password*. That is the safe direction:
 * the worst outcome of being wrong is that somebody types a password they
 * already know, and the worst outcome of the other direction is an account
 * takeover from an unattended browser.
 */

/**
 * How recently the account must have signed in for that sign-in to stand as
 * the proof of identity.
 *
 * Thirty minutes. The window has to cover a real person's path through this
 * screen — read the message with the temporary password, sign in, choose
 * something they will remember, type it twice — on a phone, possibly
 * interrupted. Five minutes would fail honest users, who would then be shown
 * a current-password box they were not expecting; a day would make an
 * unattended browser a takeover route, which is the whole risk this bounds.
 *
 * Exported so the test suite names the same number the implementation uses,
 * rather than restating it.
 */
export const RECENT_SIGN_IN_SECONDS = 30 * 60;

export type PasswordChangeWorkflow =
  /** Replacing an issued temporary password. No current password asked for. */
  | { readonly kind: 'mandatory' }
  /** An ordinary voluntary change. The current password is required. */
  | { readonly kind: 'voluntary' }
  /**
   * A forced change whose sign-in is no longer recent enough to stand as
   * proof. The current password is required — which, for this account, is the
   * temporary password itself, so asking for it *is* the reauthentication.
   */
  | { readonly kind: 'reauthenticate' };

/** The mode `performPasswordChange` runs under, for a resolved workflow. */
export function modeFor(workflow: PasswordChangeWorkflow): PasswordChangeMode {
  return workflow.kind === 'mandatory' ? 'mandatory' : 'voluntary';
}

/** Does this workflow ask the caller for their current password? */
export function requiresCurrentPassword(workflow: PasswordChangeWorkflow): boolean {
  return workflow.kind !== 'mandatory';
}

/**
 * Resolve the workflow for the caller.
 *
 * Takes the already-resolved `AuthContext` rather than resolving one itself,
 * so the page that renders the form and the action that accepts it both decide
 * from the same per-request authorization read — and so this module has one
 * reason to exist rather than two.
 */
export async function resolvePasswordChangeWorkflow(
  context: AuthContext,
  now: Date = new Date(),
): Promise<PasswordChangeWorkflow> {
  // Not under a forced change at all: this is somebody visiting their own
  // account settings, and nothing about that is urgent or pre-proved.
  if (!context.mustChangePassword) return { kind: 'voluntary' };

  const signedInAt = await lastSignInAt(context.authUserId, context.profileId);

  if (signedInAt === null) return { kind: 'reauthenticate' };

  // Integer seconds, from two instants. No money and no rounding decision:
  // a sign-in in the future (clock skew between the application server and
  // the database) reads as a negative age and is treated as fresh, which is
  // the same answer either side of zero would give.
  const ageSeconds = (now.getTime() - signedInAt.getTime()) / 1000;

  if (!Number.isFinite(ageSeconds) || ageSeconds > RECENT_SIGN_IN_SECONDS) {
    return { kind: 'reauthenticate' };
  }

  return { kind: 'mandatory' };
}

/**
 * The caller's own last sign-in instant, or `null` when it cannot be
 * established.
 *
 * `null` is not an error path to recover from — it is the answer "no proof",
 * and the caller turns it into a workflow that asks for the password.
 */
async function lastSignInAt(authUserId: string, profileId: string): Promise<Date | null> {
  try {
    const admin = createSupabaseAdminClient(
      'read the caller own last sign-in for password-change freshness',
    );

    const { data, error } = await admin
      .from('profiles')
      .select('last_sign_in_at')
      .eq('auth_user_id', authUserId)
      .eq('status', 'active')
      .maybeSingle();

    if (error !== null) {
      logger.warn('Could not read the last sign-in for a forced password change.', {
        code: error.code,
        profileId,
      });
      return null;
    }

    const stamp = data?.last_sign_in_at;
    if (typeof stamp !== 'string' || stamp === '') return null;

    const parsed = new Date(stamp);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  } catch (error) {
    // Most likely SUPABASE_SECRET_KEY is not configured — the same
    // configuration the confirmation step at the end of this workflow needs,
    // so an installation that cannot do this could not complete the change
    // either. Reported, and resolved towards asking for the password.
    logger.error('The password-change freshness check is unavailable.', {
      error,
      profileId,
    });
    return null;
  }
}

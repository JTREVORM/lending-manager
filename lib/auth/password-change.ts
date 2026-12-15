/**
 * The password-change workflow, as orchestration separated from its plumbing.
 *
 * ## Why this is its own module
 *
 * The security property that matters here is an **ordering** one: the forced
 * password-change flag may be cleared only after Supabase Auth has actually
 * accepted a new password, and — in the voluntary workflow — only after the
 * caller has proved they know the current one. The database cannot check that
 * — it has no visibility into Supabase Auth — so it enforces the next best
 * thing (only a trusted server path may clear the flag at all, see migration
 * 20261002000800) and leaves the ordering to this function.
 *
 * Ordering enforced in application code is only as good as its tests. Keeping
 * the steps behind an injected interface means every path can be driven
 * directly — wrong current password, Supabase refusing the new one, the
 * confirmation failing — and the assertion "the flag was not cleared" is made
 * against a recorded call list rather than inferred.
 *
 * ## Two workflows, one ordering
 *
 * There are two reasons somebody changes a password, and they are not the same
 * operation:
 *
 *   - **`'voluntary'`** — an existing user, signed in for who knows how long,
 *     changing a password they chose. The current password is the proof that
 *     the person at the keyboard is the account holder rather than whoever
 *     found the laptop, so it is required and verified by re-authentication.
 *
 *   - **`'mandatory'`** — a newly provisioned user replacing a temporary
 *     password an administrator issued. Here the current password is *already
 *     known to somebody else*, which is the entire reason the change is being
 *     forced; and the sign-in that put them on this screen, minutes ago, was
 *     itself a successful authentication with it. Asking for it again proves
 *     nothing new and is the step users were getting stuck on.
 *
 * The mode is **not** a request parameter. It is decided server-side from the
 * database's `must_change_password` flag and the recency of the account's last
 * real sign-in (`lib/auth/password-change-mode.ts`), so a crafted form cannot
 * ask for the weaker path. What is weakened is nothing: in `'mandatory'` mode
 * the proof of identity is a freshly verified password sign-in, which is a
 * stronger and more recent assertion than a current-password box on a page
 * that may have been open for an hour.
 *
 * Everything after the proof is identical in both modes, and deliberately so:
 * validate, update, confirm, audit, in that order, stopping at the first
 * failure.
 *
 * The real wiring lives in `lib/auth/actions.ts`. Nothing in here imports
 * Next.js or Supabase.
 */

import type { FieldErrors } from '@/lib/errors';
import {
  changePasswordSchema,
  replaceTemporaryPasswordSchema,
} from '@/lib/validation/auth';
import { parseSafely } from '@/lib/validation/validate';

/**
 * Which of the two workflows is running.
 *
 * Resolved by the server from session state, never read off the request. See
 * `lib/auth/password-change-mode.ts`.
 */
export type PasswordChangeMode = 'voluntary' | 'mandatory';

export interface PasswordChangeInput {
  /**
   * Absent in `'mandatory'` mode, where the form does not ask for it and the
   * schema does not accept it.
   */
  readonly currentPassword?: unknown;
  readonly newPassword: unknown;
  readonly confirmPassword: unknown;
}

export interface PasswordChangeOutcome {
  readonly ok: boolean;
  readonly message: string;
  readonly fieldErrors?: FieldErrors;
  /**
   * The change succeeded but the security event could not be recorded.
   *
   * Surfaced rather than swallowed so the caller can log it. It deliberately
   * does not make the outcome a failure: the password really did change, and
   * reporting otherwise would send the user back to an old password that no
   * longer works.
   */
  readonly auditFailed?: boolean;
}

/**
 * The four effects a password change has, in the order they must happen.
 *
 * Each returns rather than throws, so a failure is a decision this function
 * makes rather than an exception that might skip past the ordering.
 */
export interface PasswordChangeSteps {
  /**
   * Prove the caller knows the current password, by re-authenticating with it.
   *
   * `updateUser` alone does not require the current password, so without this
   * anyone reaching an unlocked browser could take the account over
   * permanently.
   *
   * Called in `'voluntary'` mode only. In `'mandatory'` mode the equivalent
   * proof was the password sign-in the server has just confirmed is recent,
   * and this step is never reached — which the unit suite asserts against the
   * recorded call list rather than taking on trust.
   */
  verifyCurrentPassword(password: string): Promise<boolean>;

  /** Ask Supabase Auth to set the new password. */
  updatePassword(password: string): Promise<{ readonly ok: boolean }>;

  /**
   * Clear the forced-change flag and stamp `password_set_at`.
   *
   * Reaches `public.confirm_password_change`, which is callable only by
   * `service_role` — so this step is impossible from a browser however the
   * request is crafted.
   */
  confirmChange(): Promise<{ readonly ok: boolean }>;

  /** Record the security event. Never receives the password. */
  recordChange(): Promise<void>;
}

/**
 * Run a password change.
 *
 * Returns at the first failure, so a later step cannot run on the strength of
 * an earlier one having failed. In particular `confirmChange` is unreachable
 * unless `updatePassword` succeeded — and, in `'voluntary'` mode, unless
 * `verifyCurrentPassword` returned true as well.
 */
export async function performPasswordChange(
  input: PasswordChangeInput,
  steps: PasswordChangeSteps,
  mode: PasswordChangeMode = 'voluntary',
): Promise<PasswordChangeOutcome> {
  // 1 — Validate, against the schema this workflow is entitled to. A new
  //     password that fails the policy must never reach Supabase, and must
  //     certainly never reach the confirmation step.
  //
  //     The two schemas share `passwordSchema`, so the policy itself cannot
  //     differ between the workflows; what differs is only whether a current
  //     password is part of the payload at all.
  if (mode === 'mandatory') {
    const parsed = parseSafely(replaceTemporaryPasswordSchema, {
      newPassword: input.newPassword,
      confirmPassword: input.confirmPassword,
    });

    if (!parsed.success) {
      return {
        ok: false,
        message: 'Please check the highlighted fields.',
        fieldErrors: parsed.error.fieldErrors,
      };
    }

    // 2 — No current-password proof. The server established, before calling
    //     this, that the account is under a forced change *and* that its last
    //     real sign-in is recent enough to stand as the proof. A session that
    //     is no longer fresh is not given this mode; it is sent back through
    //     the voluntary shape, which asks for the password again.
    return await completeChange(parsed.data.newPassword, steps);
  }

  const parsed = parseSafely(changePasswordSchema, input);

  if (!parsed.success) {
    return {
      ok: false,
      message: 'Please check the highlighted fields.',
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const { currentPassword, newPassword } = parsed.data;

  // 2 — Prove they know the current password.
  if (!(await steps.verifyCurrentPassword(currentPassword))) {
    return {
      ok: false,
      message: 'Your current password is not correct.',
      fieldErrors: { currentPassword: ['That is not your current password.'] },
    };
  }

  return await completeChange(newPassword, steps);
}

/**
 * Everything after the proof: update, confirm, audit.
 *
 * Shared by both workflows on purpose. The difference between them is which
 * proof of identity was accepted, and it ends at the point this function
 * begins — so there is exactly one implementation of the ordering that the
 * database cannot enforce, and both paths are held to it.
 */
async function completeChange(
  newPassword: string,
  steps: PasswordChangeSteps,
): Promise<PasswordChangeOutcome> {
  // 3 — Change it. Until this succeeds, nothing has changed anywhere.
  const updated = await steps.updatePassword(newPassword);

  if (!updated.ok) {
    return {
      ok: false,
      // Supabase's own message can name its policy, which is useful, but it is
      // not echoed verbatim in case it carries anything else.
      message: 'That password was not accepted. Try a longer one.',
      fieldErrors: { newPassword: ['That password was not accepted.'] },
    };
  }

  // 4 — Only now may the requirement be cleared.
  const confirmed = await steps.confirmChange();

  if (!confirmed.ok) {
    // The password HAS changed; the flag has not cleared. Saying "that didn't
    // work" would be a lie that leaves the user signing in with a password the
    // interface told them was never set.
    //
    // It is also why this returns a failure rather than redirecting: the
    // account is still under a forced change, so a redirect to the dashboard
    // would bounce straight back to this screen — a loop whose cause is
    // invisible. The user is told exactly what happened instead.
    return {
      ok: false,
      message:
        'Your password was changed, but the system could not record that you had done so. Please sign in with your new password and tell your administrator.',
    };
  }

  // 5 — Audit. A failure here must not fail the change, which has already
  //     happened. The real `recordChange` logs and swallows its own errors, so
  //     reaching this catch means a programming fault rather than an audit
  //     outage — and even then, a 500 after a successful change is the worst
  //     available outcome: it would tell the user their new password was never
  //     set. Reported through the outcome instead, for the caller to log.
  try {
    await steps.recordChange();
  } catch {
    return {
      ok: true,
      message: 'Your password has been changed.',
      auditFailed: true,
    };
  }

  return { ok: true, message: 'Your password has been changed.' };
}

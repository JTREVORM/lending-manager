'use server';

/**
 * Authentication Server Actions: signing in, signing out, changing a password.
 *
 * None of these needs the privileged Supabase client. Signing in is done with
 * the publishable key, and changing a password uses the caller's own session —
 * which is correct, because Supabase then requires the session to be valid and
 * the operation is bounded to that one account.
 */

import { RedirectType, redirect } from 'next/navigation';
import { headers } from 'next/headers';

import { ROUTES } from '@/config/app';
import { getAuthContext } from '@/lib/auth/context';
import { landingPathFor } from '@/lib/auth/routing';
import { permissionsFor } from '@/lib/permissions';
import { IdentityError, authEmailForIdentifier } from '@/lib/auth/identity';
import { performPasswordChange } from '@/lib/auth/password-change';
import {
  modeFor,
  requiresCurrentPassword,
  resolvePasswordChangeWorkflow,
} from '@/lib/auth/password-change-mode';
import { passwordChangedPath } from '@/lib/auth/password-changed';
import { safeNextPath } from '@/lib/auth/routing';
import { logger, maskPhone } from '@/lib/logger';
import {
  checkActorRateLimit,
  checkRateLimit,
  clientAddress,
} from '@/lib/security/rate-limit';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { signInSchema, updateOwnDetailsSchema } from '@/lib/validation/auth';
import { describeFieldErrors, parseSafely } from '@/lib/validation/validate';
import type { FieldErrors } from '@/lib/errors';

/** What a form gets back. Never carries a cause or a stack. */
export interface ActionResult {
  readonly ok: boolean;
  readonly message?: string;
  readonly fieldErrors?: FieldErrors;
}

/**
 * The single message every failed sign-in returns, whatever went wrong.
 *
 * Distinguishing "no such number" from "wrong password" would let anyone with
 * the login page enumerate which phone numbers belong to the business's staff
 * and clients — a list worth having if you intend to target them. It would
 * also reveal, by elimination, who banks here.
 *
 * The cost is a slightly less helpful message for someone who mistyped their
 * number. That is the right trade for a financial system.
 */
const GENERIC_SIGN_IN_FAILURE =
  'Those login details are not correct. Please check and try again.';

/**
 * Sign in with a phone number and password.
 *
 * On success this **redirects** rather than returning, so the browser lands on
 * the role-appropriate page with the session cookie already set. The redirect
 * is thrown by Next.js, which is why it sits outside the try block.
 */
export async function signInAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  const parsed = parseSafely(signInSchema, {
    identifier: formData.get('identifier'),
    password: formData.get('password'),
  });

  if (!parsed.success) {
    return {
      ok: false,
      message: 'Please complete both fields.',
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const { identifier, password } = parsed.data;

  // Two buckets, both consumed before the password is ever checked.
  //
  // By address, because a script guessing passwords comes from somewhere; and
  // by the identifier being tried, because an attacker who forges
  // `X-Forwarded-For` escapes the first bucket and not the second. Neither
  // bucket is reported differently from a wrong password — a message that
  // said "too many attempts for this number" would confirm the number exists.
  const address = await clientAddress();

  for (const subject of [`ip:${address}`, `id:${identifier}`]) {
    const verdict = await checkRateLimit('auth.sign-in', subject, {
      preAuthenticated: true,
    });

    if (!verdict.allowed) {
      // Not written to the audit ledger. `record_security_event` is granted
      // to `authenticated` only, and a caller being refused at sign-in has no
      // session — but more to the point, a refused attempt is an operational
      // event, not a financial one, and a script hammering the form would
      // write thousands of rows into the ledger that records what actually
      // happened to people's money. The limiter logs it instead.
      return { ok: false, message: verdict.message };
    }
  }

  let authEmail: string;
  try {
    authEmail = authEmailForIdentifier(identifier);
  } catch (error) {
    if (error instanceof IdentityError) {
      // A malformed number cannot match any account, so this is reported the
      // same way as a wrong password. Saying "that is not a valid number"
      // would confirm the format of identifiers that do exist.
      return { ok: false, message: GENERIC_SIGN_IN_FAILURE };
    }
    throw error;
  }

  const supabase = await createSupabaseServerClient();

  const { error: signInError } = await supabase.auth.signInWithPassword({
    email: authEmail,
    password,
  });

  if (signInError !== null) {
    // Masked, so the log helps a support call without becoming a list of the
    // business's phone numbers if it is ever shipped off-site.
    logger.info('Sign-in failed.', {
      identifier: maskPhone(identifier),
      reason: signInError.code ?? 'unknown',
    });
    return { ok: false, message: GENERIC_SIGN_IN_FAILURE };
  }

  // Authentication succeeded. Authorization is a separate question: the
  // account may be suspended, unlinked, or hold no role. Leaving a user
  // authenticated-but-unauthorized is exactly the partially-authorized state
  // to avoid, so the session is torn down before returning.
  const result = await getAuthContext();

  if (!result.ok) {
    await supabase.auth.signOut();

    logger.warn('Sign-in refused after authentication.', {
      reason: result.reason,
      identifier: maskPhone(identifier),
    });

    // The reason is recorded for an administrator, not shown to the browser.
    await recordSecurityEvent('auth.sign_in_denied', { reason: result.reason });

    return {
      ok: false,
      message:
        result.reason === 'no_roles'
          ? 'Your account has not been given a role yet. Please contact your administrator.'
          : 'Your account is not active. Please contact your administrator.',
    };
  }

  await stampSignIn();
  await recordSecurityEvent('auth.signed_in');

  // Return them to where they were heading, if that was a real in-site path
  // and nothing more urgent is owed. A forced password change always wins:
  // until it is done, somebody other than the account holder knows the
  // password, so nothing else may be reached.
  //
  // Sanitised again here rather than trusting the hidden field, because it is
  // client-supplied input and this is the point at which it becomes a
  // redirect. If the destination turns out to be one this user may not open,
  // the route guard sends them on to a page they can.
  // `FormData.get` can return a File, whose stringification is useless. Only
  // a genuine string is considered.
  const rawNext = formData.get('next');
  const requested = safeNextPath(typeof rawNext === 'string' ? rawNext : null);
  const landing = landingPathFor(result.context);

  redirect(
    requested !== null && !result.context.mustChangePassword ? requested : landing,
  );
}

/**
 * Sign out.
 *
 * The audit record is written before the session is destroyed, because after
 * `signOut()` there is no session for the database to attribute the event to.
 */
export async function signOutAction(): Promise<never> {
  await recordSecurityEvent('auth.signed_out');

  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();

  redirect(ROUTES.login);
}

/**
 * Change one's own password.
 *
 * ## Two workflows, chosen here and not by the caller
 *
 * `resolvePasswordChangeWorkflow` decides, from the database's
 * `must_change_password` flag and the recency of the account's last real
 * sign-in, whether this is a mandatory replacement of an issued temporary
 * password or an ordinary voluntary change. Its module carries the reasoning.
 *
 * What matters at this seam is that the decision is made from session state
 * on the server. The form is rendered from the same resolution, so the two
 * agree — but nothing in the request is consulted, so a posted form that
 * omits the current password does not thereby get the weaker path, and one
 * that supplies a `mode` field is not asked for a mode at all.
 *
 * In the voluntary workflow the current password is still verified by
 * re-authenticating with it, because `updateUser` alone does not require it —
 * without that check, anyone who reached an unlocked browser could change the
 * password and take the account over permanently.
 *
 * ## It redirects on success, and only on success
 *
 * A completed change ends on the dashboard the account is authorised for,
 * with a confirmation banner, by a **replacing** navigation — so the browser's
 * back button cannot reopen a form whose work is done, and the fields with the
 * new password in them are gone from the document rather than merely cleared.
 *
 * Every failure, including the narrow one where Supabase accepted the password
 * but the forced-change flag would not clear, returns a message instead. That
 * asymmetry is the point: the account is still under a forced change in that
 * case, so redirecting to a dashboard would bounce straight back here and the
 * user would watch a loop with no explanation. `performPasswordChange` says
 * what happened; this function does not paper over it.
 */
export async function changePasswordAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  const result = await getAuthContext();

  if (!result.ok) {
    return { ok: false, message: 'Please sign in again.' };
  }

  const context = result.context;

  // The voluntary form asks for the current password, which makes it a
  // guessing oracle for anyone who reaches an unlocked browser. Five attempts
  // in fifteen minutes is more than a person who mistyped needs and far fewer
  // than a script wants. The mandatory form asks for no password to guess,
  // and is budgeted the same way regardless: a user replacing a temporary
  // password needs one submission, and a script posting new passwords at an
  // account it has somehow authenticated to gains nothing from the fifth.
  const limit = await checkActorRateLimit('auth.password-change', context.profileId);
  if (!limit.allowed) return { ok: false, message: limit.message };

  const workflow = await resolvePasswordChangeWorkflow(context);
  const supabase = await createSupabaseServerClient();

  // The ordering lives in performPasswordChange, which is driven directly by
  // tests/unit/password-change.test.ts. This function supplies the plumbing.
  const outcome = await performPasswordChange(
    {
      // Sent only when this workflow requires it. Reading the field anyway
      // would be harmless and misleading: the mandatory schema does not
      // accept it, and a payload shaped as though it might would invite the
      // next reader to think the mode came from the form.
      ...(requiresCurrentPassword(workflow)
        ? { currentPassword: formData.get('currentPassword') }
        : {}),
      newPassword: formData.get('newPassword'),
      confirmPassword: formData.get('confirmPassword'),
    },
    {
      async verifyCurrentPassword(password) {
        // Re-authenticating is the proof. `updateUser` does not require the
        // current password, so without this anyone reaching an unlocked
        // browser could take the account over permanently.
        const { error } = await supabase.auth.signInWithPassword({
          email: authEmailForIdentifier(context.phone),
          password,
        });
        return error === null;
      },

      async updatePassword(password) {
        const { error } = await supabase.auth.updateUser({ password });

        if (error !== null) {
          logger.warn('Password update refused by Supabase Auth.', {
            code: error.code ?? 'unknown',
          });
        }

        return { ok: error === null };
      },

      async confirmChange() {
        // The privileged client, because `confirm_password_change` is callable
        // only by `service_role`. That is the whole point: a browser session
        // has no way to clear the forced-change flag, so this step cannot be
        // reached without the server having first done everything above it.
        try {
          const admin = createSupabaseAdminClient('confirm a completed password change');

          const { error } = await admin.rpc('confirm_password_change', {
            p_auth_user_id: context.authUserId,
          });

          if (error !== null) {
            logger.error('Could not clear the password-change requirement.', {
              code: error.code,
              profileId: context.profileId,
            });
            return { ok: false };
          }

          return { ok: true };
        } catch (error) {
          // Most likely SUPABASE_SECRET_KEY is not configured. The password
          // has already changed, so this is reported rather than swallowed —
          // see the message in performPasswordChange.
          logger.error('The password-change confirmation path is unavailable.', {
            error,
            profileId: context.profileId,
          });
          return { ok: false };
        }
      },

      async recordChange() {
        await recordSecurityEvent('auth.password_changed');
      },
    },
    modeFor(workflow),
  );

  if (outcome.auditFailed === true) {
    logger.error('A password change completed but was not recorded in the audit log.', {
      profileId: context.profileId,
    });
  }

  if (!outcome.ok) {
    return {
      ok: false,
      message: outcome.message,
      ...(outcome.fieldErrors === undefined ? {} : { fieldErrors: outcome.fieldErrors }),
    };
  }

  // Where they belong now.
  //
  // Derived from `context.roles` with the flag taken as cleared, rather than
  // from `context.permissions`: for a forced account that array is **empty**,
  // deliberately — `resolveAuthContext` publishes no capability while a
  // temporary password is in force — so passing the context through as it
  // stands would land every such user on `/account`, and a customer on a
  // staff page with no navigation in it.
  //
  // The roles themselves are the one fact the flag does not suppress, and
  // clearing it neither grants nor removes one. So this is the same answer the
  // next request will reach on its own: the portal for a customer, their own
  // dashboard for staff, by role.
  const landing = landingPathFor({
    mustChangePassword: false,
    permissions: permissionsFor(context.roles),
  });

  // `RedirectType.replace`, so the completed form leaves no history entry
  // behind it. Pressing Back from the dashboard goes to wherever they were
  // before the form, not to a password screen holding a password that is no
  // longer current.
  //
  // Thrown by Next.js, which is why it is the last statement and why nothing
  // is returned: the fields, and the component state holding them, go away
  // with the document. The destination resolves its own authorization from a
  // fresh session read, as every guarded page does.
  redirect(passwordChangedPath(landing), RedirectType.replace);
}

/** Update one's own name and contact email. Never role or status. */
export async function updateOwnDetailsAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  const result = await getAuthContext();

  if (!result.ok) {
    return { ok: false, message: 'Please sign in again.' };
  }

  if (result.context.mustChangePassword) {
    return {
      ok: false,
      message: 'Please change your password before editing your details.',
    };
  }

  const parsed = parseSafely(updateOwnDetailsSchema, {
    fullName: formData.get('fullName'),
    email: formData.get('email'),
  });

  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const supabase = await createSupabaseServerClient();

  // Written as the user, so Row Level Security and the column guard both
  // apply. Even if this action were called with a crafted payload, the
  // database would refuse anything beyond these two columns on this one row.
  const { error } = await supabase
    .from('profiles')
    .update({ full_name: parsed.data.fullName, email: parsed.data.email ?? null })
    .eq('id', result.context.profileId);

  if (error !== null) {
    logger.warn('Self-service profile update failed.', { code: error.code });
    return { ok: false, message: 'Your details could not be saved. Please try again.' };
  }

  return { ok: true, message: 'Your details have been saved.' };
}

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

/**
 * Record a security event.
 *
 * Failures are logged and swallowed deliberately: a sign-in must not fail
 * because the audit insert did. The row-change audit triggers are the
 * guarantee-carrying path; these session events are supplementary, and the
 * database refuses any action name outside a closed vocabulary.
 */
async function recordSecurityEvent(
  action:
    | 'auth.signed_in'
    | 'auth.signed_out'
    | 'auth.password_changed'
    | 'auth.sign_in_denied',
  metadata?: Record<string, string>,
): Promise<void> {
  try {
    const supabase = await createSupabaseServerClient();
    const requestHeaders = await headers();

    const { error } = await supabase.rpc('record_security_event', {
      p_action: action,
      // No token, no password, no identifier — only the user agent, which an
      // administrator needs to recognise an unfamiliar device.
      p_metadata: {
        ...(metadata ?? {}),
        user_agent: requestHeaders.get('user-agent')?.slice(0, 200) ?? 'unknown',
      },
    });

    if (error !== null) {
      logger.warn('Could not record a security event.', { action, code: error.code });
    }
  } catch (error) {
    logger.warn('Could not record a security event.', { action, error });
  }
}

/** Stamp `last_sign_in_at`. Best-effort, for the same reason. */
async function stampSignIn(): Promise<void> {
  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.rpc('record_sign_in');
    if (error !== null) {
      logger.warn('Could not stamp the sign-in time.', { code: error.code });
    }
  } catch (error) {
    logger.warn('Could not stamp the sign-in time.', { error });
  }
}

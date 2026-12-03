import 'server-only';

/**
 * Giving a customer their own online account.
 *
 * ## Why this is a module and not a Server Action
 *
 * Three surfaces need it: the foot of the client registration form (§3), the
 * foot of membership enrolment (§4), and the Online Account panel on an
 * existing customer's page (§5). Registration and enrolment call it in the
 * middle of their own work, after the customer record exists, so it cannot be
 * an action they redirect to. The actions in `portal-account-actions.ts` are
 * thin wrappers around what is here.
 *
 * ## The order of operations, and why it cannot be a transaction
 *
 * Provisioning spans two systems. `public.profiles` and `public.user_roles`
 * live in the database; the credential lives in Supabase Auth, reachable only
 * through its Admin API. Nothing can make those two atomic, so the order is
 * chosen for what each failure leaves behind:
 *
 *   1. **The profile, the `client` role and the link to the customer record**
 *      — one call to `provision_client_portal_account`, which does all three
 *      under an advisory lock, as the acting officer. As the officer, because
 *      that is what makes the capability check real and what makes
 *      `audit_profile_change` name the person who did it (§6). The role it
 *      inserts is the literal `'client'`, so this path cannot mint staff.
 *
 *   2. **The Supabase Auth identity** — privileged, because provisioning
 *      somebody else's credential has no unprivileged equivalent.
 *
 *   3. **The link from the profile to that identity** — privileged, because
 *      `auth_user_id` is refused on every session path by the column guard:
 *      being able to re-point it would let one profile adopt another
 *      person's login.
 *
 * A failure at step 2 leaves a profile with no `auth_user_id`. That is inert,
 * not dangerous: `current_profile_id()` matches `auth_user_id` against
 * `auth.uid()`, and NULL matches nothing, so the profile resolves to no
 * identity anywhere in the system. It is also *visible*, through
 * `client_portal_account_state().has_login`, which is what makes the retry in
 * §6 possible: calling this again resumes from step 2 instead of starting
 * over, so the customer is never registered twice and no second
 * authentication identity is created.
 *
 * A failure at step 3 is compensated: the identity created moments earlier is
 * deleted, because an `auth.users` row linked to nothing is the orphan §6
 * forbids. If that delete also fails it is logged as an error, and the next
 * retry is refused with a message naming the remedy rather than silently
 * creating a second identity.
 *
 * ## Where privilege is used, and where it is deliberately not
 *
 * The privileged client appears twice, both times *after* the database has
 * authorised the act through a function running as the officer. It is never
 * used to decide whether the officer may act, never used to read a customer's
 * records, and the one field it reads — `auth_user_id`, for a profile whose
 * management the database has just authorised — is the handle the Admin API
 * needs and nothing more. `clients:create_login` and `clients:manage_login`
 * grant no staff administration; `users:create`, `users:assign_role`,
 * `users:reset_password` and `users:disable` remain the Owner's alone.
 *
 * ## Credentials
 *
 * A temporary password passes through this module and is never stored by it,
 * never logged, and never returned in a result. The account is created with
 * `must_change_password` already true, so the first sign-in cannot reach
 * anything until it is changed — enforced in the database, not by a redirect:
 * `current_profile_id()` refuses a profile that still owes a password change.
 */

import { authEmailForPhone } from '@/lib/auth/identity';
import { logger, maskPhone } from '@/lib/logger';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';

/** What happened, in terms the officer at the counter can act on. */
export interface PortalAccountOutcome {
  readonly ok: boolean;
  readonly message: string;
  /**
   * True when the customer record is intact and calling again is the right
   * next step. §6: a failed provisioning must never require registering the
   * customer again.
   */
  readonly retryable: boolean;
}

export interface ProvisionPortalAccountInput {
  readonly clientId: string;
  readonly loginPhone: string;
  readonly temporaryPassword: string;
  /** The customer's name, so the profile reads sensibly in an audit trail. */
  readonly fullName?: string | null;
}

/** The shape `client_portal_account_state` returns, as the application sees it. */
export interface PortalAccountState {
  readonly hasAccount: boolean;
  readonly hasLogin: boolean;
  readonly profileId: string | null;
  readonly phone: string | null;
  readonly fullName: string | null;
  readonly status: string | null;
  readonly mustChangePassword: boolean;
  readonly passwordSetAt: string | null;
  readonly lastSignInAt: string | null;
  readonly createdAt: string | null;
}

/**
 * Create, or finish creating, a customer's online account.
 *
 * Idempotent in the way that matters: a customer who already has a working
 * account is refused rather than given a second one, and a customer whose
 * provisioning failed half way is resumed rather than restarted.
 */
export async function provisionPortalAccount(
  input: ProvisionPortalAccountInput,
): Promise<PortalAccountOutcome> {
  const supabase = await createSupabaseServerClient();

  // --- Where are we starting from? ----------------------------------------
  const state = await readPortalAccountState(input.clientId);

  if (state === null) {
    return {
      ok: false,
      message: 'That customer record could not be read, so no account was created.',
      retryable: true,
    };
  }

  if (state.hasAccount && state.hasLogin) {
    // §6 and §13 #18. The database refuses this too, under a lock; refusing it
    // here as well is what turns a raised exception into a sentence.
    return {
      ok: false,
      message: 'That customer already has an online account.',
      retryable: false,
    };
  }

  // On a resume, the phone number on the profile wins over the one submitted.
  // The profile is the account's identity and the officer cannot change it
  // from here, so honouring a different number would promise a login that
  // does not exist.
  const resuming = state.hasAccount && !state.hasLogin;
  const phone = resuming ? (state.phone ?? input.loginPhone) : input.loginPhone;

  let profileId: string;

  if (resuming) {
    if (state.profileId === null) {
      return {
        ok: false,
        message: 'That customer account is in a state that needs an administrator.',
        retryable: false,
      };
    }
    profileId = state.profileId;
  } else {
    // --- 1. The profile, the role and the link, as the officer -------------
    const { data, error } = await supabase.rpc('provision_client_portal_account', {
      p_client_id: input.clientId,
      p_phone: phone,
      p_full_name: input.fullName ?? null,
    });

    if (error !== null || data === null) {
      logger.info('Customer account provisioning refused.', {
        code: error?.code ?? 'no-profile',
        phone: maskPhone(phone),
      });

      return {
        ok: false,
        // The function's own invariant messages are written for the counter —
        // "that customer already has an online account", "that phone number
        // already belongs to another account" — and name a state the officer
        // can act on. Anything else is reported generically.
        message:
          error?.code === 'P0001' && typeof error.message === 'string'
            ? error.message
            : 'The online account could not be created. The customer record is unchanged.',
        retryable: error?.code !== 'P0001',
      };
    }

    profileId = data;
  }

  // --- 2. The Supabase Auth identity --------------------------------------
  const admin = createSupabaseAdminClient('create a customer portal login');
  const authEmail = authEmailForPhone(phone);

  const { data: created, error: authError } = await admin.auth.admin.createUser({
    email: authEmail,
    // No mail can reach an unroutable `.invalid` address, and the account is
    // being created by an officer with the customer in front of them.
    email_confirm: true,
    password: input.temporaryPassword,
  });

  if (authError !== null || created.user === null) {
    // Deliberately not rolled back. The customer record is valid and must be
    // preserved (§6), `clients.profile_id` cannot be unlinked by design, and
    // the profile left behind resolves to no identity. The officer is told
    // what is missing and can retry, which resumes from here.
    logger.warn('Customer portal login creation failed.', {
      code: authError?.code ?? 'unknown',
      profileId,
    });

    return {
      ok: false,
      message: alreadyRegistered(authError)
        ? 'A login already exists for that phone number but is not attached to this customer. An administrator needs to clear it before this account can be completed.'
        : 'The customer is registered, but their login could not be created. Nothing else was lost — try creating the online account again from their page.',
      retryable: !alreadyRegistered(authError),
    };
  }

  // --- 3. Link the two ----------------------------------------------------
  const { error: linkError } = await admin
    .from('profiles')
    .update({ auth_user_id: created.user.id })
    .eq('id', profileId);

  if (linkError !== null) {
    // An identity linked to nothing is the orphan §6 forbids, and this is the
    // only moment its id is known, so it is removed now.
    const { error: cleanupError } = await admin.auth.admin.deleteUser(created.user.id);

    if (cleanupError !== null) {
      logger.error('A customer login was left unattached after a failed link.', {
        profileId,
        code: cleanupError.code ?? 'unknown',
      });
    }

    logger.warn('Linking a customer profile to its login failed.', {
      code: linkError.code,
      profileId,
    });

    return {
      ok: false,
      message:
        'The customer is registered, but their login could not be completed. Try creating the online account again from their page.',
      retryable: true,
    };
  }

  logger.info('Customer portal account provisioned.', {
    profileId,
    resumed: resuming,
    phone: maskPhone(phone),
  });

  return {
    ok: true,
    message: resuming
      ? 'The online account has been completed. The customer signs in with their phone number and the temporary password, and will be asked to change it.'
      : 'The online account is ready. The customer signs in with their phone number and the temporary password, and will be asked to change it.',
    retryable: false,
  };
}

/**
 * Issue a temporary password for a customer's account.
 *
 * Staff-assisted by necessity, not by choice. A customer's authentication
 * address is derived from their phone number under `.invalid`, which can
 * never receive mail, so there is nothing to send a reset link to. The
 * officer hands the password over in person; the account is forced to change
 * it at next sign-in, and the database — not a redirect — is what stops it
 * being used for anything else first.
 *
 * The order is the authorisation: `require_client_portal_password_change`
 * runs as the officer, so the capability is checked and the reset is audited
 * against them, and only then is the privileged client used to set the
 * credential it returned a profile for.
 */
export async function resetPortalPassword(
  clientId: string,
  temporaryPassword: string,
): Promise<PortalAccountOutcome> {
  const supabase = await createSupabaseServerClient();

  const { data: profileId, error } = await supabase.rpc(
    'require_client_portal_password_change',
    { p_client_id: clientId },
  );

  if (error !== null || profileId === null) {
    logger.info('Customer password reset refused.', {
      code: error?.code ?? 'no-profile',
    });

    return {
      ok: false,
      message:
        error?.code === 'P0001' && typeof error.message === 'string'
          ? error.message
          : 'That password could not be reset.',
      retryable: false,
    };
  }

  const admin = createSupabaseAdminClient('reset a customer portal password');

  // The one privileged read in this module, and only after the database has
  // authorised the reset for this exact profile. `auth_user_id` is the handle
  // the Admin API needs; it is never shown to staff and never returned by
  // `client_portal_account_state`.
  const { data: profile, error: readError } = await admin
    .from('profiles')
    .select('auth_user_id')
    .eq('id', profileId)
    .maybeSingle();

  const authUserId = profile?.auth_user_id ?? null;

  if (readError !== null || authUserId === null) {
    return {
      ok: false,
      message:
        'That account has no login to reset. Create the online account from this page first.',
      retryable: false,
    };
  }

  const { error: authError } = await admin.auth.admin.updateUserById(authUserId, {
    password: temporaryPassword,
  });

  if (authError !== null) {
    logger.warn('Customer password reset refused by Supabase Auth.', {
      code: authError.code ?? 'unknown',
    });

    return {
      ok: false,
      message: 'That password was not accepted. Try a longer one.',
      retryable: true,
    };
  }

  logger.info('A customer portal password was reset.', { profileId });

  return {
    ok: true,
    message:
      'The customer must now sign in with the temporary password and choose a new one. Give it to them in person — it is not shown again.',
    retryable: false,
  };
}

/**
 * Turn a customer's portal access off, or on again.
 *
 * Runs as the officer, so the column guard checks `clients:manage_login` and
 * confirms the target is a customer login rather than a staff account, and the
 * audit trigger records who made the change. Nothing is deleted: the customer's
 * loans, repayments, savings and membership are untouched, and switching access
 * back on restores exactly what was there (§5).
 */
export async function setPortalAccess(
  clientId: string,
  active: boolean,
): Promise<PortalAccountOutcome> {
  const supabase = await createSupabaseServerClient();

  const { error } = await supabase.rpc('set_client_portal_access', {
    p_client_id: clientId,
    p_active: active,
  });

  if (error !== null) {
    logger.info('Customer portal access change refused.', { code: error.code });

    return {
      ok: false,
      message:
        error.code === 'P0001' && typeof error.message === 'string'
          ? error.message
          : 'That change could not be made.',
      retryable: false,
    };
  }

  logger.info('Customer portal access changed.', { clientId, active });

  return {
    ok: true,
    message: active
      ? 'Online access is on again. The customer can sign in with their existing password.'
      : 'Online access is off. The customer cannot sign in, including from a session already open. Their loans, savings and history are unchanged.',
    retryable: false,
  };
}

/**
 * Whether a customer has an online account, and what state it is in.
 *
 * Returns null when the read fails, which includes a caller without
 * `clients:view` — "you cannot see this" is a normal state for a page to
 * render, not an exceptional one, and the same convention as
 * `getClientIdentity`.
 */
export async function readPortalAccountState(
  clientId: string,
): Promise<PortalAccountState | null> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc('client_portal_account_state', {
    p_client_id: clientId,
  });

  if (error !== null) {
    logger.info('Could not read a customer account state.', { code: error.code });
    return null;
  }

  const row = Array.isArray(data) ? data[0] : null;

  if (row === undefined || row === null) return null;

  return {
    hasAccount: row.has_account,
    hasLogin: row.has_login,
    profileId: row.profile_id,
    phone: row.phone,
    fullName: row.full_name,
    status: row.status,
    mustChangePassword: row.must_change_password ?? false,
    passwordSetAt: row.password_set_at,
    lastSignInAt: row.last_sign_in_at,
    createdAt: row.created_at,
  };
}

/**
 * Did Supabase Auth refuse because the derived address is already taken?
 *
 * Matched on the message as well as the code because GoTrue has reported this
 * as both `email_exists` and a plain 422 over the versions this project has
 * run against, and treating it as an ordinary failure would invite a retry
 * loop that can never succeed.
 */
function alreadyRegistered(error: { code?: string; message?: string } | null): boolean {
  if (error === null) return false;
  if (error.code === 'email_exists') return true;

  return /already (been )?registered|already exists/i.test(error.message ?? '');
}

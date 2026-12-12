'use server';

/**
 * The customer online account operations, as form actions.
 *
 * Thin by design: each one establishes a session, a capability, a budget and
 * validated input, then hands the work to `portal-accounts.ts`, which is where
 * the order of operations and its failure handling are documented. Keeping the
 * logic out of here is what lets client registration and membership enrolment
 * provision an account in the middle of their own work without duplicating any
 * of it.
 *
 * Capabilities, deliberately narrow (§3):
 *
 *   - `clients:create_login` — give a customer an online account. Held by the
 *     Secretary/Treasurer, the Manager and the Owner, because all three
 *     register customers. It mints a profile pinned to the `client` role and
 *     nothing else.
 *   - `clients:manage_login` — reset a customer's password, and turn their
 *     access off and on. Held by the same three, because a customer who has
 *     forgotten their password is standing at the counter, not waiting for the
 *     Owner.
 *
 * Neither grants any staff administration. `users:create`,
 * `users:assign_role`, `users:reset_password`, `users:disable` and
 * `clients:link_auth` are unchanged and remain the Owner's.
 *
 * A temporary password arrives in `FormData`, is passed through, and is never
 * logged, stored or echoed back — not in a result, not in an audit row, and
 * not in the field values a refused form retains.
 */

import { revalidatePath } from 'next/cache';

import { ROUTES } from '@/config/app';
import { requirePermission } from '@/lib/auth/context';
import {
  provisionPortalAccount,
  resetPortalPassword,
  setPortalAccess,
} from '@/lib/clients/portal-accounts';
import { toPublicError } from '@/lib/errors';
import { checkActorRateLimit } from '@/lib/security/rate-limit';
import {
  createClientLoginSchema,
  resetClientLoginPasswordSchema,
  setClientPortalAccessSchema,
} from '@/lib/validation/client';
import { describeFieldErrors, parseSafely } from '@/lib/validation/validate';
import type { ActionResult } from '@/lib/auth/actions';

/** Give an already-registered customer an online account, or finish one. §5. */
export async function createClientLoginAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  let actorId: string;

  try {
    const actor = await requirePermission('clients:create_login');
    actorId = actor.profileId;
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  const limit = await checkActorRateLimit('clients.create-login', actorId);
  if (!limit.allowed) return { ok: false, message: limit.message };

  const parsed = parseSafely(createClientLoginSchema, {
    clientId: formData.get('clientId'),
    loginPhone: formData.get('loginPhone'),
    temporaryPassword: formData.get('temporaryPassword'),
  });

  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const outcome = await provisionPortalAccount({
    clientId: parsed.data.clientId,
    loginPhone: parsed.data.loginPhone,
    temporaryPassword: parsed.data.temporaryPassword,
  });

  revalidatePath(`${ROUTES.clients}/${parsed.data.clientId}`, 'layout');

  return { ok: outcome.ok, message: outcome.message };
}

/** Issue a temporary password. Assisted recovery is the only kind there is. §5. */
export async function resetClientLoginPasswordAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  let actorId: string;

  try {
    const actor = await requirePermission('clients:manage_login');
    actorId = actor.profileId;
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  const limit = await checkActorRateLimit('clients.reset-login-password', actorId);
  if (!limit.allowed) return { ok: false, message: limit.message };

  const parsed = parseSafely(resetClientLoginPasswordSchema, {
    clientId: formData.get('clientId'),
    temporaryPassword: formData.get('temporaryPassword'),
  });

  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const outcome = await resetPortalPassword(
    parsed.data.clientId,
    parsed.data.temporaryPassword,
  );

  revalidatePath(`${ROUTES.clients}/${parsed.data.clientId}`, 'layout');

  return { ok: outcome.ok, message: outcome.message };
}

/**
 * Turn a customer's online access off, or on again. §5.
 *
 * Never a delete. The customer's loans, repayments, savings, membership and
 * history are untouched either way; this controls one thing, which is whether
 * they can sign in.
 */
export async function setClientPortalAccessAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  let actorId: string;

  try {
    const actor = await requirePermission('clients:manage_login');
    actorId = actor.profileId;
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  const limit = await checkActorRateLimit('clients.portal-access', actorId);
  if (!limit.allowed) return { ok: false, message: limit.message };

  const parsed = parseSafely(setClientPortalAccessSchema, {
    clientId: formData.get('clientId'),
    access: formData.get('access'),
  });

  if (!parsed.success) {
    return { ok: false, message: 'Choose whether to enable or disable online access.' };
  }

  const outcome = await setPortalAccess(
    parsed.data.clientId,
    parsed.data.access === 'enable',
  );

  revalidatePath(`${ROUTES.clients}/${parsed.data.clientId}`, 'layout');

  return { ok: outcome.ok, message: outcome.message };
}

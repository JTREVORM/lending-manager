import { createServerFn } from '@tanstack/react-start';
import { getRequestHeader } from '@tanstack/react-start/server';
import { createHash } from 'node:crypto';

import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { can, isRoleKey } from '@/lib/permissions';
import { passwordSchema } from '@/cloud/password-policy';
import { REASON_PERMISSIONS, SIGN_IN_RATE_LIMIT } from '@/cloud/privileged-policy';

interface RemoteError {
  readonly message: string;
  readonly code?: string;
  readonly details?: string;
  readonly hint?: string;
}

interface PrivilegedResult {
  // Supabase returns several operation-specific DTOs; all are plain JSON.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly data: any;
  readonly error: RemoteError | null;
}

interface PrivilegedRequest {
  readonly operation: 'rpc' | 'select' | 'update' | 'delete' | 'createUser' | 'updateUser' | 'deleteUser';
  readonly reason: string;
  readonly name?: string;
  readonly args?: Record<string, unknown>;
  readonly values?: Record<string, unknown>;
  readonly column?: string;
  readonly value?: unknown;
  readonly columns?: string;
}

function errorDto(error: unknown): RemoteError {
  if (typeof error === 'object' && error !== null) {
    const candidate = error as { message?: unknown; code?: unknown; details?: unknown; hint?: unknown };
    return {
      message: typeof candidate.message === 'string' ? candidate.message : 'The operation was refused.',
      ...(typeof candidate.code === 'string' ? { code: candidate.code } : {}),
      ...(typeof candidate.details === 'string' ? { details: candidate.details } : {}),
      ...(typeof candidate.hint === 'string' ? { hint: candidate.hint } : {}),
    };
  }
  return { message: 'The operation was refused.' };
}

function uuid(value: unknown, field: string): string {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error(`${field} must be a valid account identifier.`);
  }
  return value;
}

async function authorize(
  // The generated middleware supplies this client; its RPC result is narrowed below.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  userId: string,
  request: PrivilegedRequest,
): Promise<void> {
  const { data, error } = await supabase.rpc('current_session_context');
  if (error) throw new Error('Your session could not be verified.');
  const row = (Array.isArray(data) ? data[0] : data) as {
    outcome?: string;
    auth_user_id?: string;
    role_keys?: string[];
    must_change_password?: boolean;
  } | null;
  if (!row || row.outcome !== 'ok' || row.auth_user_id !== userId) {
    throw new Error('Your account is not authorised for this operation.');
  }

  if (request.reason === 'confirm a completed password change') {
    throw new Error('Use the authenticated password-update operation to unlock access.');
  }

  if (row.must_change_password === true) throw new Error('Change your password before continuing.');
  const permission = REASON_PERMISSIONS[request.reason];
  if (!permission) throw new Error('Unsupported privileged operation.');
  const roles = (row.role_keys ?? []).filter(isRoleKey);
  if (!can(roles, permission)) throw new Error('Your role does not allow this operation.');
}

/** Pre-sign-in limiting only. It returns no business data and accepts no other action. */
export const consumeSignInRateLimit = createServerFn({ method: 'POST' })
  .inputValidator((data: { bucketKey: string; useRequestAddress?: boolean }) => {
    if (!/^[0-9a-f]{64}$/.test(data.bucketKey)) throw new Error('Invalid rate-limit bucket.');
    return data;
  })
  .handler(async ({ data }): Promise<PrivilegedResult> => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const forwarded = getRequestHeader('x-forwarded-for')?.split(',')[0]?.trim();
    const address = forwarded || getRequestHeader('x-real-ip')?.trim() || 'unknown';
    const bucketKey = data.useRequestAddress === true
      ? createHash('sha256').update(`auth.sign-in\0ip:${address}`).digest('hex')
      : data.bucketKey;
    const result = await supabaseAdmin.rpc('consume_rate_limit', {
      p_bucket_key: bucketKey,
      p_action: 'auth.sign-in',
      p_limit: SIGN_IN_RATE_LIMIT.limit,
      p_window_seconds: SIGN_IN_RATE_LIMIT.windowSeconds,
    });
    return { data: result.data, error: result.error ? errorDto(result.error) : null };
  });

/**
 * Narrow server boundary for the original modules that need Supabase Admin.
 * The caller's reason selects a fixed capability; it never grants privilege by
 * itself. Table, function, columns, and Auth operations are all allow-listed.
 */
export const runPrivilegedOperation = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: PrivilegedRequest) => data)
  .handler(async ({ data: request, context }): Promise<PrivilegedResult> => {
    await authorize(context.supabase, context.userId, request);
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const admin = supabaseAdmin as any;

    if (request.operation === 'rpc') {
      const args = request.args ?? {};
      if (request.reason === 'confirm a completed password change') {
        if (request.name !== 'confirm_password_change' || uuid(args['p_auth_user_id'], 'Account') !== context.userId) {
          throw new Error('You may only confirm your own password change.');
        }
      } else if (request.reason === 'link a client record to a portal login') {
        if (request.name !== 'link_client_profile') throw new Error('Unsupported account-linking function.');
        uuid(args['p_client_id'], 'Client');
        uuid(args['p_profile_id'], 'Profile');
      } else {
        throw new Error('Unsupported privileged function.');
      }
      const result = await admin.rpc(request.name, args);
      return { data: result.data, error: result.error ? errorDto(result.error) : null };
    }

    if (request.operation === 'createUser') {
      if (!['create a staff authentication identity', 'create a customer portal login'].includes(request.reason)) {
        throw new Error('This operation cannot create an account.');
      }
      const values = request.values ?? {};
      if (typeof values['email'] !== 'string' || typeof values['password'] !== 'string' || values['email_confirm'] !== true) {
        throw new Error('Incomplete account credentials.');
      }
      const result = await admin.auth.admin.createUser({
        email: values['email'],
        password: passwordSchema.parse(values['password']),
        email_confirm: true,
      });
      return {
        data: { user: result.data.user ? { id: result.data.user.id, email: result.data.user.email } : null },
        error: result.error ? errorDto(result.error) : null,
      };
    }

    if (request.operation === 'updateUser') {
      if (!['reset a staff password', 'reset a customer portal password'].includes(request.reason)) {
        throw new Error('This operation cannot reset a password.');
      }
      const userId = uuid(request.value, 'Account');
      const password = request.values?.['password'];
      if (typeof password !== 'string') throw new Error('A temporary password is required.');
      const result = await admin.auth.admin.updateUserById(userId, { password: passwordSchema.parse(password) });
      return {
        data: { user: result.data.user ? { id: result.data.user.id, email: result.data.user.email } : null },
        error: result.error ? errorDto(result.error) : null,
      };
    }

    if (request.operation === 'deleteUser') {
      if (!['create a staff authentication identity', 'create a customer portal login'].includes(request.reason)) {
        throw new Error('This operation cannot remove an incomplete login.');
      }
      const result = await admin.auth.admin.deleteUser(uuid(request.value, 'Account'));
      return { data: result.data, error: result.error ? errorDto(result.error) : null };
    }

    if (request.column !== 'id') throw new Error('Privileged profile operations must target one profile by id.');
    const profileId = uuid(request.value, 'Profile');

    if (request.operation === 'select') {
      if (request.reason !== 'reset a customer portal password' || request.columns !== 'auth_user_id') {
        throw new Error('Unsupported privileged profile read.');
      }
      const result = await admin.from('profiles').select('auth_user_id').eq('id', profileId).maybeSingle();
      return { data: result.data, error: result.error ? errorDto(result.error) : null };
    }

    if (request.operation === 'update') {
      if (!['create a staff authentication identity', 'create a customer portal login'].includes(request.reason)) {
        throw new Error('This operation cannot link an account.');
      }
      const values = request.values ?? {};
      if (Object.keys(values).length !== 1 || typeof values['auth_user_id'] !== 'string') {
        throw new Error('Only the authentication link may be written.');
      }
      const result = await admin.from('profiles').update({ auth_user_id: uuid(values['auth_user_id'], 'Account') }).eq('id', profileId);
      return { data: result.data, error: result.error ? errorDto(result.error) : null };
    }

    if (request.operation === 'delete') {
      if (request.reason !== 'roll back an incomplete staff account') throw new Error('Unsupported profile deletion.');
      const result = await admin.from('profiles').delete().eq('id', profileId);
      return { data: result.data, error: result.error ? errorDto(result.error) : null };
    }

    throw new Error('Unsupported privileged operation.');
  });

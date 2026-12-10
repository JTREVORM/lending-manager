import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { completePasswordChange, passwordChangeInputSchema } from '@/cloud/password-policy';

/** Update and unlock in one authenticated server operation; the browser cannot clear the flag separately. */
export const changeOwnPassword = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => passwordChangeInputSchema.parse(input))
  .handler(async ({ data, context }) => {
    const client = context.supabase as any;
    const { data: rows, error } = await client.rpc('current_session_context');
    const row = Array.isArray(rows) ? rows[0] : rows;
    if (error || !row || row.outcome !== 'ok' || row.auth_user_id !== context.userId) {
      return { ok: false, message: 'Please sign in again.' };
    }
    const forced = row.must_change_password === true;
    const roles = (row.role_keys ?? []) as string[];
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const admin = supabaseAdmin as any;
    return completePasswordChange(data, forced, roles, {
      async update(password, currentPassword) {
        // Only the verified temporary-password state permits an admin update.
        // Ordinary changes prove the current password through Cloud Auth.
        const updated = forced
          ? await admin.auth.admin.updateUserById(context.userId, { password })
          : await client.auth.updateUser({ password, current_password: currentPassword });
        if (updated.error) console.warn('Password update refused.', { code: updated.error.code, reasons: updated.error.reasons });
        if (updated.error?.reasons?.includes?.('pwned')) return 'pwned';
        return !updated.error;
      },
      async confirm() {
        const confirmed = await admin.rpc('confirm_password_change', { p_auth_user_id: context.userId });
        if (confirmed.error) console.error('Password access unlock failed.', { code: confirmed.error.code });
        if (!confirmed.error) {
          try {
            const audited = await client.rpc('record_security_event', { p_action: 'auth.password_changed', p_metadata: {} });
            if (audited.error) console.warn('Password change audit failed.', { code: audited.error.code });
          } catch { console.warn('Password change audit unavailable.'); }
        }
        return !confirmed.error;
      },
    });
  });

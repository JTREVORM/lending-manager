import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Which password-change workflow a caller gets, and the one way it must fail.
 *
 * The property under test is not "does it return the right string". It is that
 * **every** uncertainty resolves towards asking for the password. The
 * mandatory workflow skips the current-password proof, so a mistaken
 * `'mandatory'` is an account-takeover route from an unattended browser, while
 * a mistaken `'reauthenticate'` costs somebody one extra field. The tests
 * below enumerate the ways the check can go wrong and assert the safe
 * direction for each.
 */

const { maybeSingle, createSupabaseAdminClient } = vi.hoisted(() => {
  const maybeSingle = vi.fn();
  const from = vi.fn(() => ({
    select: () => ({
      eq: () => ({ eq: () => ({ maybeSingle }) }),
    }),
  }));
  return {
    maybeSingle,
    from,
    createSupabaseAdminClient: vi.fn(() => ({ from })),
  };
});

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient }));

const { logger } = vi.hoisted(() => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock('@/lib/logger', () => ({ logger, maskPhone: (value: string) => value }));

import {
  RECENT_SIGN_IN_SECONDS,
  modeFor,
  requiresCurrentPassword,
  resolvePasswordChangeWorkflow,
} from '@/lib/auth/password-change-mode';
import type { AuthContext } from '@/lib/auth/context';

const NOW = new Date('2026-12-12T10:00:00.000Z');

function context(overrides: Partial<AuthContext> = {}): AuthContext {
  return {
    authUserId: 'auth-1',
    profileId: 'profile-1',
    fullName: 'Namusoke Grace',
    phone: '+256772110008',
    email: null,
    status: 'active',
    roles: ['client'],
    permissions: [],
    mustChangePassword: true,
    ...overrides,
  };
}

/** `last_sign_in_at` this many seconds before `NOW`. */
function signedInSecondsAgo(seconds: number): string {
  return new Date(NOW.getTime() - seconds * 1000).toISOString();
}

describe('resolvePasswordChangeWorkflow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    maybeSingle.mockResolvedValue({
      data: { last_sign_in_at: signedInSecondsAgo(60) },
      error: null,
    });
  });

  it('is voluntary for an account not under a forced change', async () => {
    const workflow = await resolvePasswordChangeWorkflow(
      context({ mustChangePassword: false }),
      NOW,
    );

    expect(workflow.kind).toBe('voluntary');
    // Not even looked up: the question does not arise, and a round trip to
    // answer a question nobody asked is a round trip on every visit to
    // account settings.
    expect(createSupabaseAdminClient).not.toHaveBeenCalled();
  });

  it('is mandatory for a forced change with a recent sign-in', async () => {
    const workflow = await resolvePasswordChangeWorkflow(context(), NOW);
    expect(workflow.kind).toBe('mandatory');
  });

  it('accepts a sign-in at the edge of the window', async () => {
    maybeSingle.mockResolvedValue({
      data: { last_sign_in_at: signedInSecondsAgo(RECENT_SIGN_IN_SECONDS) },
      error: null,
    });

    expect((await resolvePasswordChangeWorkflow(context(), NOW)).kind).toBe('mandatory');
  });

  it('requires reauthentication once the window has passed', async () => {
    maybeSingle.mockResolvedValue({
      data: { last_sign_in_at: signedInSecondsAgo(RECENT_SIGN_IN_SECONDS + 1) },
      error: null,
    });

    expect((await resolvePasswordChangeWorkflow(context(), NOW)).kind).toBe(
      'reauthenticate',
    );
  });

  it('treats a sign-in stamped in the future as fresh rather than failing', async () => {
    // Clock skew between the application server and the database. A negative
    // age is the same answer either side of zero would give, and refusing it
    // would lock a user out of a screen they cannot leave.
    maybeSingle.mockResolvedValue({
      data: { last_sign_in_at: signedInSecondsAgo(-30) },
      error: null,
    });

    expect((await resolvePasswordChangeWorkflow(context(), NOW)).kind).toBe('mandatory');
  });

  describe('every uncertainty asks for the password', () => {
    it('when the row has no sign-in stamp', async () => {
      maybeSingle.mockResolvedValue({ data: { last_sign_in_at: null }, error: null });

      expect((await resolvePasswordChangeWorkflow(context(), NOW)).kind).toBe(
        'reauthenticate',
      );
    });

    it('when there is no row at all', async () => {
      maybeSingle.mockResolvedValue({ data: null, error: null });

      expect((await resolvePasswordChangeWorkflow(context(), NOW)).kind).toBe(
        'reauthenticate',
      );
    });

    it('when the stamp cannot be read as a date', async () => {
      maybeSingle.mockResolvedValue({
        data: { last_sign_in_at: 'not a timestamp' },
        error: null,
      });

      expect((await resolvePasswordChangeWorkflow(context(), NOW)).kind).toBe(
        'reauthenticate',
      );
    });

    it('when the read fails', async () => {
      maybeSingle.mockResolvedValue({ data: null, error: { code: '42501' } });

      expect((await resolvePasswordChangeWorkflow(context(), NOW)).kind).toBe(
        'reauthenticate',
      );
      expect(logger.warn).toHaveBeenCalled();
    });

    it('when the privileged client is unavailable', async () => {
      // Most likely SUPABASE_SECRET_KEY is unset — the same configuration the
      // confirmation step needs, so such an installation could not complete
      // the change either.
      createSupabaseAdminClient.mockImplementationOnce(() => {
        throw new Error('SUPABASE_SECRET_KEY is not configured');
      });

      expect((await resolvePasswordChangeWorkflow(context(), NOW)).kind).toBe(
        'reauthenticate',
      );
      expect(logger.error).toHaveBeenCalled();
    });
  });
});

describe('modeFor and requiresCurrentPassword', () => {
  it('runs only the mandatory workflow without a current password', () => {
    expect(modeFor({ kind: 'mandatory' })).toBe('mandatory');
    expect(requiresCurrentPassword({ kind: 'mandatory' })).toBe(false);
  });

  it('keeps the current password on both other workflows', () => {
    for (const kind of ['voluntary', 'reauthenticate'] as const) {
      expect(modeFor({ kind })).toBe('voluntary');
      expect(requiresCurrentPassword({ kind })).toBe(true);
    }
  });
});

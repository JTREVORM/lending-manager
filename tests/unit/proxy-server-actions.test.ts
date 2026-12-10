import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * What the proxy does with a Server Action whose session has gone.
 *
 * ## The failure this file exists for
 *
 * 10 December 2026, production. A guarantor read the undertaking, signed it,
 * and the officer pressed "Record the undertaking". The access token had
 * expired while it was being read and the refresh was refused, so the proxy
 * answered the action's POST with a redirect to the sign-in page. React's
 * client was waiting for an action's reply on that request; what arrived was
 * an HTML document it could not read, so it threw, the root error boundary
 * replaced the whole screen with "Something went wrong", and the five answers
 * on the form were lost. Nothing was written.
 *
 * A redirect is right for a page and wrong for an action. The action is let
 * through instead and refuses itself, with a sentence, on the form.
 */

const getClaims = vi.fn();

vi.mock('@supabase/ssr', () => ({
  createServerClient: () => ({ auth: { getClaims } }),
}));

const { NextRequest } = await import('next/server');
const { updateSession } = await import('@/lib/supabase/proxy');

const SIGNED_OUT = { data: null };
const SIGNED_IN = { data: { claims: { sub: 'b7c2f0a6-0000-4000-8000-000000000001' } } };

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://demo.supabase.co';
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test';
  getClaims.mockReset();
});

const APPLICATION = 'https://lending.example/loans/b19f21ef/application';

describe('a request with no session', () => {
  it('is redirected to sign in when it is a page', async () => {
    getClaims.mockResolvedValue(SIGNED_OUT);

    const response = await updateSession(new NextRequest(APPLICATION));

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toContain('/login');
  });

  it('is let through when it is a Server Action, so the form can be answered', async () => {
    getClaims.mockResolvedValue(SIGNED_OUT);

    const response = await updateSession(
      new NextRequest(APPLICATION, {
        method: 'POST',
        headers: { 'next-action': '7f3c1a9e4b' },
      }),
    );

    expect(response.status).not.toBe(307);
    expect(response.headers.get('location')).toBeNull();
  });

  it('is still redirected when it is a POST that is not an action', async () => {
    getClaims.mockResolvedValue(SIGNED_OUT);

    const response = await updateSession(
      new NextRequest(APPLICATION, { method: 'POST' }),
    );

    expect(response.status).toBe(307);
  });
});

describe('a request with a session', () => {
  it('passes through to the application', async () => {
    getClaims.mockResolvedValue(SIGNED_IN);

    const response = await updateSession(new NextRequest(APPLICATION));

    expect(response.status).toBe(200);
    expect(response.headers.get('location')).toBeNull();
  });
});

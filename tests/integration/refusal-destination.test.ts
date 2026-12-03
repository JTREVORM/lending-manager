import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuthResult } from '@/lib/auth/context';
import { ROLE_PERMISSIONS, type RoleKey } from '@/lib/permissions';

/**
 * Where a refused page sends the person who was refused.
 *
 * ## Why this is tested, and tested here
 *
 * Polytos Phase 2 §2.4 asked for an explanation in place of a silent redirect
 * to the dashboard. The first implementation gave one to *everybody*, and
 * broke a security property in the process: a borrower who typed `/clients`
 * had always landed on their own portal, and now landed on a page naming the
 * capability they lacked and the staff roles that hold it. Twenty-two browser
 * tests caught it — `auth.spec.ts`, 'a borrower is confined to the portal' —
 * which is the right outcome, but those tests need a database, a PostgREST and
 * a Chromium, so they run in a separate CI gate and take nineteen minutes.
 *
 * This asserts the same property in the `checks` gate, in milliseconds, so the
 * next change to `guard.ts` is told immediately rather than at the end of a
 * browser run. The property is worth two tests:
 *
 *   - a member of staff is told what was refused, and by which capability;
 *   - a customer is not told anything about the authorization model, and goes
 *     to their own place instead.
 *
 * `guard.ts` is `server-only` and calls `redirect()`, which throws, so both
 * are stubbed. What is being tested is the decision, not Next's routing.
 */

vi.mock('server-only', () => ({}));

const redirect = vi.fn((path: string) => {
  throw new RedirectSignal(path);
});

/** What `next/navigation`'s `redirect` does, made catchable. */
class RedirectSignal extends Error {
  constructor(readonly path: string) {
    super(`redirect:${path}`);
  }
}

vi.mock('next/navigation', () => ({ redirect: (path: string) => redirect(path) }));

// Typed, because an untyped `vi.fn()` returns `any` and the guard would then
// be reading an unchecked value — which is the one thing this file is for.
const getAuthContext = vi.fn<() => Promise<AuthResult>>();
vi.mock('@/lib/auth/context', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/auth/context')>();
  return { ...actual, getAuthContext: (): Promise<AuthResult> => getAuthContext() };
});

// Always allowed. The limiter has its own tests; here it is a dependency the
// guard calls on the way through, and a real one would make the fourth
// assertion in this file depend on the first three.
vi.mock('@/lib/security/rate-limit', () => ({
  checkActorRateLimit: vi.fn(() => Promise.resolve({ allowed: true })),
  LIMITS: {},
}));

function contextFor(role: RoleKey) {
  return {
    ok: true as const,
    context: {
      authUserId: '00000000-0000-0000-0000-00000000000a',
      profileId: '00000000-0000-0000-0000-00000000000b',
      fullName: 'Test Person',
      phone: '+256770000000',
      email: null,
      status: 'active' as const,
      roles: [role] as readonly RoleKey[],
      permissions: ROLE_PERMISSIONS[role],
      mustChangePassword: false,
    },
  };
}

/** Run a guard and return where it sent the caller. */
async function destinationOf(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (error) {
    if (error instanceof RedirectSignal) return error.path;
    throw error;
  }

  throw new Error('the guard admitted the caller instead of refusing');
}

describe('a refused member of staff is told what was refused', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getAuthContext.mockResolvedValue(contextFor('secretary_treasurer'));
  });

  it('sends them to /no-access, carrying the screen and the capability', async () => {
    const { guardPermission } = await import('@/lib/auth/guard');

    const landed = await destinationOf(() =>
      guardPermission('/users', 'users:assign_role'),
    );

    expect(landed).toContain('/no-access');
    expect(landed).toContain('from=%2Fusers');

    // `users:view`, not `users:manage`, and that is right: `guardPermission`
    // runs `guardPage` first, so the route's own floor refuses before the
    // page's narrower requirement is ever reached. The capability named is
    // therefore the one that actually refused, which is what support needs.
    expect(landed).toContain('need=users%3Aview');
  });

  it('does not send them to the dashboard, which is the defect', async () => {
    const { guardPermission } = await import('@/lib/auth/guard');

    const landed = await destinationOf(() =>
      guardPermission('/settings', 'settings:update'),
    );

    // The whole of §2.4 in one assertion. A bare '/' is what the client
    // watched happen three times in a demonstration.
    expect(landed).not.toBe('/');
  });
});

describe('a refused customer goes to their own portal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getAuthContext.mockResolvedValue(contextFor('client'));
  });

  it('is not shown the capability it lacked, or who holds it', async () => {
    const { guardPermission } = await import('@/lib/auth/guard');

    const landed = await destinationOf(() => guardPermission('/clients', 'clients:view'));

    // The portal, exactly as before Phase 2. `/no-access` would name
    // `clients:view` and the staff roles holding it — a readable map of the
    // lender's internal authorization model, handed to somebody outside it.
    expect(landed).toBe('/portal');
    expect(landed).not.toContain('/no-access');
    expect(landed).not.toContain('clients');
  });

  it('is confined the same way by the route guard as by the page guard', async () => {
    const { guardPage } = await import('@/lib/auth/guard');

    // `/clients` has a floor in ROUTE_PERMISSIONS, so this is the other of the
    // two guards. Both have to agree, or the confinement depends on which
    // guard a given page happens to run.
    const landed = await destinationOf(() => guardPage('/clients'));

    expect(landed).toBe('/portal');
  });
});

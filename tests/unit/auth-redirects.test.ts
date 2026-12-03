import { describe, expect, it } from 'vitest';

import { ROUTES } from '@/config/app';
import { noAccessPath, safeNextPath, signInRedirectPath } from '@/lib/auth/routing';
import { rolesHolding } from '@/lib/permissions';

/**
 * The redirect helpers.
 *
 * Both exist to stop one specific abuse: an attacker crafting a link to the
 * lender's own sign-in page that bounces the visitor somewhere else after they
 * authenticate. A URL beginning with the real domain is exactly what makes a
 * phishing link persuasive, so the `next` parameter has to be a plain in-site
 * path and nothing else.
 */
describe('safeNextPath', () => {
  it('accepts an in-site path', () => {
    expect(safeNextPath('/users')).toBe('/users');
    expect(safeNextPath('/users/0f8fad5b')).toBe('/users/0f8fad5b');
  });

  it('refuses an absolute URL', () => {
    for (const value of [
      'https://evil.example/steal',
      'http://evil.example',
      '//evil.example',
      'javascript:alert(1)',
    ]) {
      expect(safeNextPath(value), value).toBeNull();
    }
  });

  it('refuses a backslash, which some browsers normalise to a slash', () => {
    expect(safeNextPath('/\\evil.example')).toBeNull();
    expect(safeNextPath('\\\\evil.example')).toBeNull();
  });

  it('refuses a missing or absurdly long value', () => {
    expect(safeNextPath(null)).toBeNull();
    expect(safeNextPath(undefined)).toBeNull();
    expect(safeNextPath('')).toBeNull();
    expect(safeNextPath(`/${'a'.repeat(600)}`)).toBeNull();
  });
});

describe('signInRedirectPath', () => {
  it('returns the bare sign-in page with nothing to carry', () => {
    expect(signInRedirectPath()).toBe(ROUTES.login);
    expect(signInRedirectPath(ROUTES.dashboard)).toBe(ROUTES.login);
  });

  it('carries an in-site destination', () => {
    expect(signInRedirectPath(ROUTES.users)).toBe(`${ROUTES.login}?next=%2Fusers`);
  });

  it('never carries an off-site destination', () => {
    for (const value of ['https://evil.example', '//evil.example', 'evil.example']) {
      expect(signInRedirectPath(value), value).toBe(ROUTES.login);
    }
  });

  it('does not point back at the sign-in page itself', () => {
    expect(signInRedirectPath(ROUTES.login)).toBe(ROUTES.login);
  });

  it('carries a reason when there is one to explain', () => {
    expect(signInRedirectPath(undefined, 'no_roles')).toBe(
      `${ROUTES.login}?reason=no_roles`,
    );
  });

  it('carries both when both apply', () => {
    const result = signInRedirectPath(ROUTES.users, 'no_active_profile');
    expect(result).toContain('next=%2Fusers');
    expect(result).toContain('reason=no_active_profile');
  });
});

/**
 * Polytos Phase 2. Where a refused request goes.
 *
 * Before this phase a refused page redirected to the caller's landing page —
 * the dashboard, for staff. So a Secretary/Treasurer clicked a visible rail
 * entry, the page refused them, and they arrived back on the dashboard with
 * nothing on screen having changed. Three screens behaved that way during the
 * client's demonstration.
 *
 * The URL has to carry two things for the page to be able to say anything
 * useful: what was refused, and which capability was missing.
 */
describe('noAccessPath', () => {
  it('returns the bare page when there is nothing to explain', () => {
    expect(noAccessPath()).toBe(ROUTES.noAccess);
    expect(noAccessPath(undefined, undefined)).toBe(ROUTES.noAccess);
  });

  it('carries the refused path and the missing capability', () => {
    const url = noAccessPath('/clients/new', 'clients:create');
    const params = new URLSearchParams(url.slice(url.indexOf('?')));

    expect(url.startsWith(`${ROUTES.noAccess}?`)).toBe(true);
    expect(params.get('from')).toBe('/clients/new');
    expect(params.get('need')).toBe('clients:create');
  });

  it('never carries an off-site path, which the page renders', () => {
    // `from` is printed on the page, so an unchecked value would let a crafted
    // link put arbitrary text in front of a signed-in user. It is sanitised by
    // the same function that sanitises `next`, and for a related reason.
    for (const hostile of [
      'https://evil.example/steal',
      '//evil.example',
      '/\\evil.example',
      'javascript:alert(1)',
    ]) {
      const url = noAccessPath(hostile, 'clients:create');
      expect(url, hostile).not.toContain('evil.example');
      expect(url, hostile).not.toContain('javascript');
    }
  });

  it('omits an unexplained capability rather than inventing one', () => {
    const url = noAccessPath('/clients/new');
    const params = new URLSearchParams(url.slice(url.indexOf('?')));

    expect(params.get('from')).toBe('/clients/new');
    expect(params.has('need')).toBe(false);
  });
});

/**
 * Polytos Phase 2. Who the refusal page can name.
 *
 * The page says "this is done by a Manager or an Owner/Administrator", and it
 * derives that from the live matrix rather than from a hand-written sentence —
 * so the explanation cannot drift away from the grants. Which is exactly what
 * happened to the Secretary/Treasurer's own role description, which claimed it
 * "registers clients and guarantors" for as long as it could not.
 */
describe('rolesHolding', () => {
  it('names the roles that hold a capability, in ascending authority', () => {
    expect(rolesHolding('clients:create')).toEqual([
      'secretary_treasurer',
      'manager',
      'owner_admin',
    ]);
  });

  it('names one role for an Owner-only capability', () => {
    expect(rolesHolding('users:create')).toEqual(['owner_admin']);
    expect(rolesHolding('capital:verify')).toEqual(['owner_admin']);
  });

  it('agrees with the capability the refusal page would be told about', () => {
    // The three routes from the demonstration. Each is now held by the counter,
    // so a refusal page for them would name all three staff roles — and if a
    // later change narrowed the grant, this is where that shows up.
    for (const capability of [
      'clients:create',
      'guarantors:create',
      'membership:create',
    ] as const) {
      expect(rolesHolding(capability), capability).toContain('secretary_treasurer');
    }
  });

  it('returns the holders of a capability no staff role has', () => {
    expect(rolesHolding('portal:view')).toEqual(['client']);
  });
});

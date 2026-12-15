import { describe, expect, it } from 'vitest';

import {
  PASSWORD_CHANGED_PARAM,
  PASSWORD_CHANGED_VALUE,
  passwordChangedPath,
} from '@/lib/auth/password-changed';

/**
 * The redirect target a completed password change lands on.
 *
 * Small, and worth asserting because the two things it must not do are both
 * easy to do with string concatenation: produce a second `?`, and leave the
 * path open to anywhere but this site.
 */
describe('passwordChangedPath', () => {
  it('attaches the marker to a plain path', () => {
    expect(passwordChangedPath('/portal')).toBe(
      `/portal?${PASSWORD_CHANGED_PARAM}=${PASSWORD_CHANGED_VALUE}`,
    );
  });

  it('adds to an existing query rather than starting a second one', () => {
    expect(passwordChangedPath('/dashboard?tab=today')).toBe(
      `/dashboard?tab=today&${PASSWORD_CHANGED_PARAM}=${PASSWORD_CHANGED_VALUE}`,
    );
  });

  it('replaces an existing marker rather than repeating it', () => {
    expect(passwordChangedPath(`/portal?${PASSWORD_CHANGED_PARAM}=stale`)).toBe(
      `/portal?${PASSWORD_CHANGED_PARAM}=${PASSWORD_CHANGED_VALUE}`,
    );
  });

  it('returns a path, never an absolute URL', () => {
    // The placeholder origin is discarded. Even handed something absolute,
    // the result is a path on this site — so this helper can never become the
    // open redirect that `safeNextPath` exists to prevent.
    const result = passwordChangedPath('https://evil.example/steal');
    expect(result.startsWith('/')).toBe(true);
    expect(result).not.toContain('evil.example');
  });

  it('keeps a fragment out of the query', () => {
    // A landing path with a fragment is not something the action produces
    // today, but a `#` concatenated ahead of a `?` would send the parameter
    // to the browser instead of the server, and the symptom would be a
    // banner that never appears.
    expect(passwordChangedPath('/portal#main')).toBe(
      `/portal?${PASSWORD_CHANGED_PARAM}=${PASSWORD_CHANGED_VALUE}`,
    );
  });
});

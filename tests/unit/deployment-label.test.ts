import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * Which screens may show the deployment label, and which may not.
 *
 * ## The defect this asserts against
 *
 * The dashboard banner carried a pill that rendered `NEXT_PUBLIC_APP_ENV`
 * whenever it was not `production`. It was written as a developer's safety
 * rail — do not mistake staging for the real book — and it behaved as one
 * right up to the point where a deployment was built without the variable.
 * Then it told every member of staff, on the first screen they open, that the
 * system holding the business's money was "development".
 *
 * The pill could not have done better: an absent variable and a genuine
 * non-production deployment are the same value by the time the label is read,
 * because `getAppEnvironment()` falls back to `development` for both. A
 * screen that says which deployment this is therefore has to be a screen
 * somebody goes looking for, not one that greets them.
 *
 * ## So the label lives in exactly two places
 *
 * `/api/health`, for whatever is watching the deployment, and the Settings
 * page, beside the build version and behind `settings:view`. Both are listed
 * below with the reason. A third caller in `app/` or `components/` fails this
 * test, which is the whole point: the next person to want an environment
 * badge should have to read the paragraph above first.
 *
 * The security controls the label actually drives — HSTS,
 * `upgrade-insecure-requests` and `Secure` on the session cookie — are read
 * in `lib/`, are covered by `tests/unit/security-headers.test.ts` and
 * `tests/unit/session-cookie.test.ts`, and are deliberately out of scope
 * here. This is about what a person is shown.
 */

/** The user-facing modules permitted to read the deployment label. */
const PERMITTED: ReadonlyMap<string, string> = new Map([
  ['app/api/health/route.ts', 'the deployment monitor asks this endpoint for it'],
  ['app/(app)/settings/page.tsx', 'shown beside the build version, behind settings:view'],
]);

/**
 * The ways a module can get at it. Call syntax rather than bare identifiers,
 * so that prose explaining why a screen does *not* show the label — including
 * the paragraphs above — is not mistaken for a screen that does.
 */
const ACCESSORS = [
  'getAppEnvironment(',
  'isProduction(',
  'process.env.NEXT_PUBLIC_APP_ENV',
] as const;

describe('the deployment label is not shown on a staff screen', () => {
  it('is read only by the health endpoint and the Settings page', () => {
    const files = globSync('{app,components}/**/*.{ts,tsx}', { cwd: process.cwd() });

    // A glob that matched nothing would pass every assertion below.
    expect(files.length).toBeGreaterThan(100);

    for (const file of files) {
      const source = readFileSync(join(process.cwd(), file), 'utf8');
      const read = ACCESSORS.filter((accessor) => source.includes(accessor));

      if (read.length === 0) continue;

      expect(
        PERMITTED.has(file),
        `${file} reads the deployment label (${read.map((accessor) => accessor.replace('(', '')).join(', ')}). A screen that shows it must be one a person goes looking for; see the header of this file.`,
      ).toBe(true);
    }
  });

  it('names only modules that still exist', () => {
    // Otherwise a rename quietly turns an entry into a permission for nothing,
    // and the screen it used to cover is no longer checked.
    for (const [file, reason] of PERMITTED) {
      expect(reason.length).toBeGreaterThan(0);
      expect(() => readFileSync(join(process.cwd(), file), 'utf8')).not.toThrow();
    }
  });

  it('is absent from the dashboard every role opens first', () => {
    // Named explicitly rather than left to the glob: this is the screen the
    // badge was on, and the one it must not come back to.
    const source = readFileSync(join(process.cwd(), 'app/(app)/page.tsx'), 'utf8');

    for (const accessor of ACCESSORS) {
      expect(source, `the dashboard reads ${accessor}`).not.toContain(accessor);
    }
  });
});

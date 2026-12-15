/**
 * Every page guards itself with the capability its route declares.
 *
 * ## The drift this exists to catch
 *
 * A capability for one screen is restated in up to four places: the route map
 * in `lib/auth/routing.ts`, the page's own `guardPermission`, the server
 * action's `authorize`, and the navigation entry. `navigation.test.tsx`
 * already compares the rail against the route map, and
 * `report-routes.test.ts` compares pages against the registry for `/reports`.
 * Nothing compared a page's own guard against its route.
 *
 * It cost exactly what you would expect. `/agency/staffing` was moved from
 * `agency:providers` to `agency:settlements` so a Manager could reach the
 * screen the database admits them to — the route map, both actions and both
 * rail entries were changed, and the page's own `guardPermission` was not.
 * Three layers agreed, the fourth refused, and the Manager stayed locked out.
 * Every test passed: the page guard is a string argument nothing compares.
 *
 * ## Why source-level
 *
 * The guard runs inside a server component against a live session. Rendering
 * every Agency page as every role would be a browser suite, and the thing
 * worth asserting is narrower: the two strings agree. So this reads the files,
 * as the migrations and report-route tests do.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { ROUTES } from '@/config/app';
import { permissionForPath } from '@/lib/auth/routing';

/**
 * Every page under the signed-in application, not only the Agency module.
 *
 * Widened in Phase 7. The gap this file's header describes — "nothing
 * compared a page's own guard against its route" — was never specific to
 * Agency; it was found there. `/settings/payments` is the case that prompted
 * the widening: a child route guarded more narrowly than its parent, where
 * getting the route map and the page guard to disagree would have given the
 * Owner a screen whose every form refused them, or a Manager a screen they
 * may not configure.
 */
const APP = join(process.cwd(), 'app', '(app)');

/** Every page file under a module. */
function pages(dir: string): readonly string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      out.push(...pages(path));
    } else if (entry === 'page.tsx') {
      out.push(path);
    }
  }
  return out;
}

/** Comments stripped, so a note quoting a guard is not read as one. */
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

/** The ROUTES key → path map, so a guard's first argument can be resolved. */
const ROUTE_PATHS = new Map<string, string>(
  Object.entries(ROUTES).map(([key, value]) => [key, String(value)]),
);

/**
 * Pages that guard a *narrower* capability than their route declares, on
 * purpose.
 *
 * Every one of these is a creation screen sitting under a route whose
 * capability is the matching `:view`. The route map answers "may this person
 * open anything under here", and the page then answers "may they do the thing
 * this screen does" — a Secretary/Treasurer may read the transfer register
 * and may not start a transfer, and the narrowing is what says so.
 *
 * This is an allowlist rather than a rule because a rule cannot tell the two
 * cases apart. The defect this file was written for was a page guarding
 * something *stricter than intended*, which locked a Manager out of a screen
 * the database admitted them to — and a "the page may be stricter" rule would
 * have permitted exactly that. So equality is the assertion everywhere, and
 * each deliberate exception is written down with the capability it narrows
 * to. A new disagreement anywhere still fails.
 */
const DELIBERATE_NARROWING: Readonly<Record<string, string>> = {
  'benefits/claims/new': 'benefits:claim',
  'finance/expenses/new': 'expenses:create',
  'finance/income/new': 'income:create',
  'finance/reconciliation/new': 'reconciliation:perform',
  'finance/transfers/new': 'transfers:create',
  'meetings/new': 'meetings:manage',
  'membership/enrol': 'membership:create',
  'membership/register': 'membership:create',
  'membership/policies/new': 'membership_policy:manage',
  'settings/products/new': 'products:manage',
  'users/new': 'users:create',
};

/** `/home/.../app/(app)/users/new/page.tsx` → `users/new`. */
function screen(file: string): string {
  return file
    .replace(join(process.cwd(), 'app', '(app)'), '')
    .replace(/\/page\.tsx$/, '')
    .replace(/^\//, '');
}

describe('page guards', () => {
  const files = pages(APP);

  it('finds the pages, so a passing run is not vacuous', () => {
    expect(files.length).toBeGreaterThanOrEqual(40);
  });

  it('guards each page with exactly the capability its route declares', () => {
    const mismatches: string[] = [];
    let compared = 0;

    for (const file of files) {
      const text = code(readFileSync(file, 'utf8'));
      // `guardPermission(ROUTES.someKey, 'some:capability')`
      const pattern =
        /guardPermission\(\s*ROUTES\.([A-Za-z0-9_]+)\s*,\s*'([a-z_]+:[a-z_]+)'/g;
      for (const match of text.matchAll(pattern)) {
        const [, key, declared] = match;
        if (key === undefined || declared === undefined) continue;
        const path = ROUTE_PATHS.get(key);
        if (path === undefined) {
          mismatches.push(`${file}: ROUTES.${key} is not a route`);
          continue;
        }
        const expected = permissionForPath(path);
        compared += 1;
        const narrowed = DELIBERATE_NARROWING[screen(file)];
        if (narrowed !== undefined) {
          // Allowed, but still asserted: the exception names one capability,
          // so a page that later guarded a *different* narrower one is drift
          // and is reported here rather than silently permitted.
          if (narrowed !== declared) {
            mismatches.push(
              `${file.replace(process.cwd(), '.')}: guards '${declared}', but its deliberate narrowing is recorded as '${narrowed}'`,
            );
          }
          continue;
        }
        if (expected !== declared) {
          mismatches.push(
            `${file.replace(process.cwd(), '.')}: guards '${declared}' but ${path} declares '${String(expected)}'`,
          );
        }
      }
    }

    expect(compared, 'no page guard was compared at all').toBeGreaterThanOrEqual(30);
    expect(mismatches, mismatches.join('\n')).toEqual([]);
  });
});

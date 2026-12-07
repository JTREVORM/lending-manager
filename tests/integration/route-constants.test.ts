import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

import { ROUTES } from '@/config/app';

/**
 * Every route constant names something that exists.
 *
 * ## Why this test exists
 *
 * Phase 9 (F9-04) found `ROUTES.newCapitalFunding: '/finance/capital/new'` in
 * `config/app.ts`. There is no such page, and nothing referenced the constant
 * — but it sat in the same map as the eighty-three constants that are real, so
 * reading the map was no way to tell. The next person to want a "register
 * capital" link would have found a constant that looked official and shipped a
 * dead link to the Owner.
 *
 * This is cheap to check mechanically, so it is checked mechanically rather
 * than by eye once a phase.
 *
 * ## What counts as existing
 *
 * Two shapes are legitimate:
 *
 *   1. **A page of its own.** `/savings` → `app/(app)/savings/page.tsx`. Route
 *      groups — `(app)`, `(portal)`, `(public)` — are not part of the URL, so
 *      they are stripped before comparing.
 *   2. **A prefix that is only ever used with an identifier appended.**
 *      `ROUTES.agencyAccounts` is `/agency/accounts`, which has no index page
 *      on purpose: a float account is always opened by id, and the constant
 *      exists so that the permission table in `lib/auth/routing.ts` and the
 *      two links that build the href all spell the prefix once. That is a real
 *      constant with a real page behind it — `accounts/[accountId]/page.tsx` —
 *      so a dynamic child counts.
 *
 * Anything else is a dead constant, and this test is the place that says so.
 */

const APP = 'app';

/** Every `page.tsx` / `route.ts` under `app/`, as the URL it serves. */
function servedPaths(): { exact: Set<string>; withDynamicChild: Set<string> } {
  const files: string[] = [];
  (function walk(dir: string): void {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/^(page|route)\.tsx?$/.test(name)) files.push(relative(APP, path));
    }
  })(APP);

  const exact = new Set<string>();
  const withDynamicChild = new Set<string>();

  for (const file of files) {
    const segments = file
      .split('/')
      .slice(0, -1)
      .filter((segment) => !/^\(.*\)$/.test(segment));
    exact.add(`/${segments.join('/')}`);

    // A dynamic leaf also vouches for its parent, which is the prefix case.
    const dynamic = segments.findIndex((segment) => segment.startsWith('['));
    if (dynamic > 0) {
      withDynamicChild.add(`/${segments.slice(0, dynamic).join('/')}`);
    }
  }

  return { exact, withDynamicChild };
}

/** The constants as written, so the failure message can name one. */
function declaredRoutes(): readonly [string, string][] {
  const source = readFileSync(join(process.cwd(), 'config/app.ts'), 'utf8');
  const map = source.slice(source.indexOf('export const ROUTES'));
  const body = map.slice(0, map.indexOf('\n} as const'));
  return [...body.matchAll(/^ {2}([a-zA-Z0-9_]+): '([^']+)'/gm)].map(
    (match) => [match[1] ?? '', match[2] ?? ''] as [string, string],
  );
}

describe('the route constants', () => {
  const { exact, withDynamicChild } = servedPaths();
  const declared = declaredRoutes();

  it('are read correctly out of the configuration', () => {
    // If this ever breaks, the two tests below would pass by testing nothing.
    expect(declared.length).toBeGreaterThan(60);
    for (const [name, path] of declared) {
      expect(ROUTES[name as keyof typeof ROUTES], name).toBe(path);
    }
  });

  it('each name a page, a handler, or a prefix with a page under it', () => {
    const dead = declared.filter(
      ([, path]) => !exact.has(path) && !withDynamicChild.has(path),
    );

    expect(
      dead.map(([name, path]) => `${name} → ${path}`),
      'route constants with nothing behind them',
    ).toEqual([]);
  });

  it('are spelled the same way everywhere, with no trailing slash', () => {
    for (const [name, path] of declared) {
      expect(path.startsWith('/'), `${name} must be absolute`).toBe(true);
      expect(path === '/' || !path.endsWith('/'), `${name} must not end in /`).toBe(true);
      expect(path, `${name} must not contain a template hole`).not.toMatch(/[${}]/);
    }
  });
});

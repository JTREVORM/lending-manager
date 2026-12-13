import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { canonicalDestination, submodules } from '@/lib/architecture/navigation';

/**
 * The route map is the sidebar, and it has to stay that way.
 *
 * ## The defects this closes
 *
 * `lib/architecture/submodule-map.json` says which dedicated URL stands for
 * which filtered view of which screen. A hundred and two routes are generated
 * from it, and `permissionForPath` guards each one by the screen behind it. It
 * is written by `scripts/build-submodule-map.ts` from `NAV_MODULES` — and in
 * one round of work both halves of that arrangement failed.
 *
 *   1. F1 added the rail entry for withdrawn and corrected loans and the map
 *      knew about it, but the generator was never re-run, so `/loans/restated`
 *      had no page and **answered 500 in production code**.
 *   2. The builder could only be run once. The rail wraps its filtered hrefs
 *      in `canonicalDestination()`, which has already rewritten them — so a
 *      second run found no query strings, derived nothing, and wrote a map
 *      with half the destinations missing. The map had to be restored from the
 *      last commit.
 *
 * Both are silent. A missing route is a 500 on a page nobody opens in a unit
 * test; a halved map still type-checks, still builds, and quietly unguards
 * fifty routes.
 *
 * ## What this asserts
 *
 * That the builder, run now, writes exactly the map that is committed — which
 * is one assertion covering both. A rail entry added without re-running it
 * fails here; a builder that has stopped seeing the rail fails here; and
 * because the comparison is against the committed file rather than against a
 * second run, it also pins the generated pages, which are written from the
 * same table.
 *
 * It runs the real script in a child process, writing somewhere else, so a
 * failing run cannot leave the committed map rewritten.
 */
describe('the dedicated route map', () => {
  it('is what the builder writes from the sidebar, now', () => {
    const out = join(mkdtempSync(join(tmpdir(), 'submodule-map-')), 'map.json');

    execFileSync('npx', ['tsx', 'scripts/build-submodule-map.ts'], {
      cwd: process.cwd(),
      env: { ...process.env, SUBMODULE_MAP_OUT: out },
      stdio: 'pipe',
    });

    const generated: unknown = JSON.parse(readFileSync(out, 'utf8'));
    const committed: unknown = JSON.parse(
      readFileSync(join(process.cwd(), 'lib/architecture/submodule-map.json'), 'utf8'),
    );

    expect(generated).toEqual(committed);
  }, 120_000);

  it('rewrites every entry to its own path', () => {
    // The invariant the rail depends on: a link to the filtered href lands on
    // the dedicated page. An entry whose `href` no longer canonicalises to its
    // own `path` is one the sidebar can no longer reach.
    for (const entry of submodules) {
      if (entry.href === undefined) continue;
      expect(canonicalDestination(entry.href), entry.path).toBe(entry.path);
    }
  });

  it('has a generated page for every destination', () => {
    // What `/loans/restated` was missing. The page files are written by
    // `scripts/generate-dedicated-pages.ts` from the same table, so a map
    // entry without one is a route that answers 500.
    const missing = submodules.filter(
      (entry) =>
        !existsSync(join(process.cwd(), 'app/(app)', entry.path.slice(1), 'page.tsx')),
    );

    expect(
      missing.map((entry) => entry.path),
      'run: npx tsx scripts/generate-dedicated-pages.ts',
    ).toEqual([]);
  });
});

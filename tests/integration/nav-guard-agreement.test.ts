/**
 * A navigation entry never offers what its destination refuses.
 *
 * ## The defect this exists to catch
 *
 * Polytos Phase 1 found the Secretary/Treasurer being bounced to the dashboard
 * from `/clients/new`, `/guarantors/new` and `/membership/enrol`. The rail
 * showed the entry; the page refused the click; nothing on screen said so. The
 * client watched it happen and concluded, reasonably, that options were missing
 * from the account.
 *
 * `agency-page-guards.test.ts` asserts a narrower and different thing for one
 * module: that a page's guard equals its route's declared capability. That is
 * right for Agency, where the two should be identical, and wrong as a
 * general rule — `/clients/new` legitimately guards `clients:create` while the
 * `/clients` prefix declares `clients:view`, because a route prefix is the
 * floor for a whole module and a page may want more.
 *
 * The invariant that holds everywhere is this one: **whatever a page actually
 * demands must be covered by what its rail entry declares.** `permission` is
 * the route's floor and `requires` is the rest, and `canReachNavItem()` filters
 * on both. So an entry is either absent or usable, and never a dead end.
 *
 * ## Why source-level
 *
 * The guard runs in a server component against a live session. Rendering every
 * page as every role is the browser suite's job, and it does it. The thing
 * worth asserting here is cheaper and sharper: two declarations agree. This
 * reads the files, as the migration, report-route and Agency guard tests do.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import { describe, expect, it } from 'vitest';

import { NAV_MODULES, type NavGroup, type NavItem } from '@/components/layout/nav-items';
import { ROUTES } from '@/config/app';
import { permissionForPath } from '@/lib/auth/routing';
import { PERMISSIONS, type Permission } from '@/lib/permissions';

const APP_DIR = join(process.cwd(), 'app', '(app)');

/** Every `page.tsx` under the authenticated application. */
function pageFiles(dir: string): readonly string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      out.push(...pageFiles(path));
    } else if (entry === 'page.tsx') {
      out.push(path);
    }
  }
  return out;
}

/**
 * The URL path a page file serves.
 *
 * Route groups — a directory in parentheses — are organisational and do not
 * appear in the URL, which is the whole reason `app/(app)` exists.
 */
function urlPathFor(file: string): string {
  const parts = relative(APP_DIR, file).split(sep).slice(0, -1);
  const visible = parts.filter((part) => !part.startsWith('('));
  return visible.length === 0 ? '/' : `/${visible.join('/')}`;
}

/** Comments stripped, so a note quoting a guard is not read as one. */
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

const KNOWN = new Set<string>(PERMISSIONS);

/**
 * Every capability a page guards on, from its own source.
 *
 * Covers `guardPermission(path, 'x:y')` and `guardReportPage(path, ['x:y'])`.
 * `guardPage` adds nothing beyond the route's own declaration, so it is not
 * read here — `permissionForPath` already accounts for it.
 */
function guardedCapabilities(file: string): readonly Permission[] {
  const text = code(readFileSync(file, 'utf8'));
  const found = new Set<Permission>();

  for (const match of text.matchAll(/guardPermission\([^,]+,\s*'([a-z_]+:[a-z_]+)'/g)) {
    const key = match[1];
    if (key !== undefined && KNOWN.has(key)) found.add(key as Permission);
  }

  for (const match of text.matchAll(/guardReportPage\([^,]+,\s*\[([^\]]*)\]/g)) {
    const list = match[1] ?? '';
    for (const inner of list.matchAll(/'([a-z_]+:[a-z_]+)'/g)) {
      const key = inner[1];
      if (key !== undefined && KNOWN.has(key)) found.add(key as Permission);
    }
  }

  return [...found];
}

/**
 * Every nav entry anywhere in the rail.
 *
 * The rail is four levels deep: a module holds items and collapsible groups,
 * and a group holds items and its own nested groups. Every level is walked,
 * because an entry buried three levels down is exactly as clickable as one at
 * the top — and before Phase 2, `/clients/new` was one of the shallow ones and
 * still refused the person who clicked it.
 */
function allNavItems(): readonly NavItem[] {
  const out: NavItem[] = [];

  function walk(group: {
    readonly items: readonly NavItem[];
    readonly groups?: readonly NavGroup[];
  }): void {
    out.push(...group.items);
    for (const nested of group.groups ?? []) walk(nested);
  }

  for (const navModule of NAV_MODULES) walk(navModule);

  return out;
}

const PAGES = new Map<string, string>(
  pageFiles(APP_DIR).map((file) => [urlPathFor(file), file]),
);

describe('navigation entries and the pages they open', () => {
  it('finds the pages and the entries, so a passing run is not vacuous', () => {
    expect(PAGES.size).toBeGreaterThanOrEqual(40);
    expect(allNavItems().length).toBeGreaterThanOrEqual(80);
  });

  it('declares on every entry whatever its destination actually demands', () => {
    const dead: string[] = [];
    let compared = 0;

    for (const item of allNavItems()) {
      // A query string selects a view of a page, not a different page, and a
      // fragment is a position on one.
      const path = (item.href.split('?')[0] ?? '').split('#')[0] ?? '';
      const file = PAGES.get(path);

      // Not every entry points at a page in this tree — some are API routes or
      // dynamic segments. Those are out of scope rather than failures.
      if (file === undefined) continue;

      const declared = new Set<Permission>([item.permission, ...(item.requires ?? [])]);

      const routeFloor = permissionForPath(path);
      const demanded: Permission[] = [
        ...(routeFloor === null ? [] : [routeFloor]),
        ...guardedCapabilities(file),
      ];

      compared += 1;

      for (const capability of demanded) {
        if (!declared.has(capability)) {
          dead.push(
            `${item.label} -> ${item.href} needs '${capability}', ` +
              `but the entry declares only [${[...declared].join(', ')}]`,
          );
        }
      }
    }

    expect(
      compared,
      'no entry was compared against a page at all',
    ).toBeGreaterThanOrEqual(40);
    expect(dead, dead.join('\n')).toEqual([]);
  });

  it('keeps the refusal page reachable by everybody who can sign in', () => {
    // The one route that must never be refused. `guardPage` redirects a refused
    // caller here, so if this page could itself refuse, the redirect would
    // loop. `account:view` is held by every role in the matrix, `client`
    // included.
    expect(permissionForPath(ROUTES.noAccess)).toBe('account:view');
  });
});

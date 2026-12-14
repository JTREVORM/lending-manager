/**
 * Derives the dedicated operational pages from the sidebar itself.
 *
 * Every rail entry whose href carries a query string is a filtered view of
 * one screen reached through a tab strip or a select. The redesign gives each
 * of them a URL of its own. Deriving them here, from `NAV_MODULES` and
 * `agencyModuleSections`, rather than listing them by hand, is what stops the
 * rail and the routes disagreeing: add an entry to the rail and re-run this,
 * and the page exists.
 *
 * Writes lib/architecture/submodule-map.json. Run with:
 *   npx tsx scripts/build-submodule-map.ts
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  NAV_MODULES,
  type NavGroup,
  type NavItem,
  type NavModule,
} from '../components/layout/nav-items';
import { agencyModuleSections } from '../lib/agency/modules';
import { submoduleForPath } from '../lib/architecture/navigation';

interface Candidate {
  readonly href: string;
  readonly label: string;
  readonly permission: string;
  readonly requires?: readonly string[];
  readonly module: string;
  readonly moduleId: string;
}

const candidates: Candidate[] = [];

function walk(
  module: NavModule,
  node: { items: readonly NavItem[]; groups?: readonly NavGroup[] },
) {
  for (const item of node.items) {
    candidates.push({
      href: item.href,
      label: item.label,
      permission: item.permission,
      ...(item.requires === undefined ? {} : { requires: item.requires }),
      module: module.label,
      moduleId: module.id,
    });
  }
  for (const group of node.groups ?? []) walk(module, group);
}

for (const navModule of NAV_MODULES) walk(navModule, navModule);

for (const agencyModule of ['banking', 'mobile_money'] as const) {
  for (const section of agencyModuleSections(agencyModule)) {
    candidates.push({
      href: section.href,
      label: section.label,
      permission: section.permission,
      ...(section.requires === undefined ? {} : { requires: section.requires }),
      module: 'Agency',
      moduleId: 'agency',
    });
  }
}

const AUDIT_ENTITY: Record<string, string> = {
  client: 'clients',
  membership: 'membership',
  savings: 'savings',
  benefit_claim: 'benefits',
  loan: 'loans',
};

/** The path a filtered destination gets, derived from the filter it fixes. */
function pathFor(base: string, fixed: Record<string, string>): string | null {
  const dashed = (value: string) => value.replace(/_/g, '-');

  if (base === '/audit') {
    const entity = fixed.entity;
    if (entity === undefined) return null;
    return `/audit/${AUDIT_ENTITY[entity] ?? dashed(entity)}-history`;
  }
  if (base === '/finance') return '/finance/branch-cash-position';
  if (base === '/settings') {
    const section = fixed.section;
    return section === undefined ? null : `/settings/${dashed(section)}`;
  }
  if (base === '/payments/summary') {
    const section = fixed.section;
    return section === undefined ? null : `/payments/summary/by-${dashed(section)}`;
  }
  if (base === '/member-loans') {
    if ('qualified' in fixed) return '/member-loans/qualified-members';
    return fixed.tab === 'loans'
      ? '/member-loans/loans'
      : '/member-loans/eligible-members';
  }
  if (base.startsWith('/agency')) {
    const branch = fixed.module === 'banking' ? 'banking' : 'mobile-money';
    const rest = base.replace(/^\/agency\/?/, '').replace(/\/$/, '');
    const section = fixed.section;
    return (
      `/agency/workspaces/${branch}` +
      (rest ? `/${rest}` : '') +
      (section === undefined ? '' : `/${dashed(section)}`)
    );
  }
  if (base === '/reports') {
    const group = fixed.group;
    return group === undefined ? null : `/reports/${dashed(group)}`;
  }

  const suffix =
    fixed.stage ??
    fixed.status ??
    fixed.view ??
    (fixed.period === 'today' ? 'today' : undefined);
  return suffix === undefined ? null : `${base}/${dashed(suffix)}`;
}

const seen = new Map<string, unknown>();

/**
 * The query-string href a rail entry stands for.
 *
 * The rail wraps its filtered destinations in `canonicalDestination()`, which
 * has already rewritten them by the time this script reads them: the entry for
 * withdrawn and corrected loans reads `/loans/restated`, not
 * `/loans?stage=restated`. So this script could only ever be run once. Run a
 * second time it found no query strings at all, derived nothing from them, and
 * wrote a map with half the destinations missing — which is what happened, and
 * is why the map had to be restored from the last commit.
 *
 * The map it writes records each entry's original `href`, so the rewrite is
 * reversible: a candidate that is already a dedicated path is turned back into
 * the href it came from. A destination the rail has just gained is not in the
 * map yet and has not been rewritten either, so it arrives with its query
 * string and needs nothing.
 *
 * Which makes this script idempotent, and that is the property it must have:
 * anyone adding a rail entry runs it, and running it must not cost them the
 * hundred entries they did not touch.
 */
function filterHref(href: string): string {
  if (!href.startsWith('/')) return href;

  const url = new URL(href, 'http://polytos.invalid');
  const known = submoduleForPath(url.pathname);
  if (known?.href === undefined) return href;

  // Any extra params on the link — a search term, a page number — are the
  // reader's own narrowing and are not part of the destination's identity, so
  // the stored href is the whole answer.
  return known.href;
}

for (const candidate of candidates) {
  const url = new URL(filterHref(candidate.href), 'http://polytos.invalid');
  const fixed: Record<string, string> = {};
  url.searchParams.forEach((value, key) => {
    fixed[key] = value;
  });
  if (Object.keys(fixed).length === 0) continue;

  const base = url.pathname;
  const key =
    base +
    '?' +
    Object.keys(fixed)
      .sort()
      .map((name) => `${name}=${String(fixed[name])}`)
      .join('&');
  if (seen.has(key)) continue;

  const path = pathFor(base, fixed);
  if (path === null) throw new Error(`No dedicated path derived for ${candidate.href}`);

  seen.set(key, {
    path,
    base,
    label: candidate.label,
    module: candidate.module,
    moduleId: candidate.moduleId,
    fixed,
    permission: candidate.permission,
    ...(candidate.requires === undefined ? {} : { requires: candidate.requires }),
    href: filterHref(candidate.href),
  });
}

const entries = [...seen.values()];

// Somewhere else on request, so a test can generate the map and compare it
// without writing over the committed one. Unset, it writes where it always
// has.
const out =
  process.env.SUBMODULE_MAP_OUT ??
  join(process.cwd(), 'lib/architecture/submodule-map.json');
writeFileSync(out, JSON.stringify(entries, null, 2) + '\n');
process.stdout.write(`${String(entries.length)} dedicated pages\n`);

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

for (const candidate of candidates) {
  const url = new URL(candidate.href, 'http://polytos.invalid');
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
    href: candidate.href,
  });
}

const entries = [...seen.values()];
const out = join(process.cwd(), 'lib/architecture/submodule-map.json');
writeFileSync(out, JSON.stringify(entries, null, 2) + '\n');
process.stdout.write(`${String(entries.length)} dedicated pages\n`);

import { FilterChips, type FilterChip } from '@/components/agency/filter-chips';
import {
  canonicalDestination,
  originalPath,
  pageSearch,
} from '@/lib/architecture/navigation';
import {
  AGENCY_MODULE_META,
  AGENCY_SECTION_GROUPS,
  agencyModuleSections,
  moduleFromParams,
} from '@/lib/agency/modules';
import { navPath, navQuery } from '@/components/layout/nav-items';
import { can, type Permission } from '@/lib/permissions';
import type { RoleKey } from '@/lib/permissions';

/**
 * A module's own sections, inside the module.
 *
 * ## Why this exists
 *
 * §6.1 asks the rail for six entries and forbids deleting anything to get
 * there: "Float, commission, settlement and reconciliation screens must be
 * **preserved as tabs or sections, not deleted**." This is the sections. The
 * rail offers Record Transaction, Register and Reports; every other
 * destination the module used to list — twenty-one of them, including all nine
 * of the forbidden "Consolidated Agency Reports" group — is offered here,
 * on every screen in the module.
 *
 * It renders no JavaScript: it is a Server Component, and the path and query
 * it needs reach it from the proxy's own headers rather than from browser
 * hooks — see `SEARCH_HEADER`. The chips are links, like every other filter in
 * this module, for the reason `filter-chips.tsx` gives: these screens are read
 * at a counter on a phone, and twenty-four links are not worth a kilobyte of
 * JavaScript on every authenticated page.
 *
 * ## Why it filters by capability, and why that is not the protection
 *
 * A Secretary/Treasurer holds `agency:write`, `agency:float_trade` and
 * `agency:reports` and not `agency:reconcile` or `agency:providers`, so four
 * of these chips are not theirs. Offering them would be offering a refusal,
 * which is F12 and F15 in one — and Phase 2's acceptance scenario P2-15
 * walked every destination the rail offered a Secretary and required that
 * none refuse.
 *
 * The pages still guard themselves and Row Level Security still refuses the
 * rows. This only stops somebody clicking into a wall.
 *
 * ## Why the current page is marked rather than omitted
 *
 * `aria-current="page"` on the chip for the screen being read. A section list
 * that did not say where you are is a list of links; saying so is what makes
 * it navigation. The match is on path *and* query, because seven of the
 * Reports chips are `?section=` views of one screen — on path alone they would
 * all light up at once.
 */
export function AgencyModuleNav({
  roles,
  pathname,
  search,
  className,
}: {
  /** The reader's roles, resolved by the layout. */
  readonly roles: readonly RoleKey[];
  /** The path being read, without its query. */
  readonly pathname: string;
  /** That request's query string, forwarded by the proxy. */
  readonly search: string;
  readonly className?: string;
}) {
  // On a dedicated address the module and the section are part of the page's
  // identity rather than of the request's query, so they are put back before
  // anything is read from it: `/agency/workspaces/banking/reports/commission`
  // is the same screen as `/agency/reports?module=banking&section=commission`,
  // and both have to mark the same chip.
  const base = originalPath(pathname);
  const current = pageSearch(pathname, new URLSearchParams(search));
  const agencyModule = moduleFromParams({
    module: current.get('module') ?? undefined,
    scope: current.get('scope') ?? undefined,
  });
  if (agencyModule === null) return null;

  const held = (permission: Permission, requires?: readonly Permission[]): boolean =>
    can(roles, permission) && (requires ?? []).every((extra) => can(roles, extra));

  const sections = agencyModuleSections(agencyModule).filter((section) =>
    held(section.permission, section.requires),
  );

  // The two parts of "is this the page I am on". `section` and `scope` are
  // what distinguish the Reports chips from each other; `module` is carried on
  // most links and is the same on all of them, so it is not compared.
  const matches = (href: string): boolean => {
    if (navPath(href) !== base) return false;
    const want = new Map(navQuery(href));
    for (const key of ['section', 'scope', 'category'] as const) {
      if ((want.get(key) ?? '') !== (current.get(key) ?? '')) return false;
    }
    return true;
  };

  const rows = AGENCY_SECTION_GROUPS.map((group) => ({
    group,
    chips: sections
      .filter((section) => section.group === group)
      .map((section): FilterChip => ({
        // The chip points at the section's own address; whether it is the
        // current one is still decided by the query the request carried, which
        // is what distinguishes the seven `?section=` views of one screen.
        href: canonicalDestination(section.href),
        label: section.label,
        active: matches(section.href),
      })),
  })).filter((row) => row.chips.length > 0);

  if (rows.length === 0) return null;

  return (
    <nav
      aria-label={`${AGENCY_MODULE_META[agencyModule].label} sections`}
      className={className ?? 'min-w-0 space-y-3'}
    >
      {rows.map((row) => (
        <FilterChips key={row.group} label={row.group} options={row.chips} />
      ))}
    </nav>
  );
}

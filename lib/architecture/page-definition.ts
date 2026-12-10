/**
 * What a path is called, and which module it belongs to.
 *
 * A dedicated page carries its own name in the generated table. Every other
 * page takes its name from the sidebar entry that points at it, so the
 * breadcrumb and the banner say what the rail said and a reader is never told
 * two names for one screen.
 */
import {
  DASHBOARD_ITEM,
  NAV_MODULES,
  NOTIFICATIONS_ITEM,
  type NavGroup,
  type NavItem,
} from '@/components/layout/nav-items';

import {
  canonicalDestination,
  submoduleForPath,
  type SubmoduleDefinition,
} from './navigation';

function itemsOf(node: {
  readonly items: readonly NavItem[];
  readonly groups?: readonly NavGroup[];
}): readonly NavItem[] {
  return [...node.items, ...(node.groups ?? []).flatMap((group) => itemsOf(group))];
}

/*
 * A note on the screens that have sections.
 *
 * Lovable fixes `?section=company` on the bare `/settings` address and
 * `?section=cash` on `/finance`, which gives each of them a focused page — and
 * takes the Products, Editing and Build sections of the settings screen, and
 * the Money Movement and Controls sections of the finance screen, off the only
 * address that still rendered them. Two of those have a destination elsewhere;
 * three do not, and would have become unreachable.
 *
 * So the bare address keeps every section, exactly as it does today, and the
 * dedicated pages below it are the focused views. Nothing is lost and every
 * rail entry still has an address of its own.
 */

export function definitionForPage(pathname: string): SubmoduleDefinition | undefined {
  const dedicated = submoduleForPath(pathname);
  if (dedicated) return dedicated;

  for (const navModule of NAV_MODULES) {
    const item = itemsOf(navModule).find(
      (entry) => canonicalDestination(entry.href) === pathname,
    );
    if (item) {
      return {
        path: pathname,
        base: pathname,
        label: item.label,
        module: navModule.label,
        moduleId: navModule.id,
        fixed: {},
        permission: item.permission,
      };
    }
  }

  for (const item of [DASHBOARD_ITEM, NOTIFICATIONS_ITEM]) {
    if (item.href === pathname) {
      return {
        path: pathname,
        base: pathname,
        label: item.label,
        module: item.label,
        moduleId: '',
        fixed: {},
        permission: item.permission,
      };
    }
  }

  return undefined;
}

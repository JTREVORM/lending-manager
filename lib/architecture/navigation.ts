/**
 * Dedicated operational destinations.
 *
 * Every sidebar entry that used to be a query string on a shared screen —
 * `/clients?status=active`, `/loans?stage=arrears`, `/settings?section=lending`
 * — now has a URL of its own. This module is the single table of which path
 * stands for which filtered view of which original screen, and the four
 * functions that keep the rest of the application honest about it:
 *
 *   `submoduleForPath`   what a dedicated URL means
 *   `originalPath`       the screen it is a view of, for permission lookups
 *   `canonicalDestination`  rewrites a link to the dedicated URL
 *   `pageSearch`         puts the fixed filters back, so the original page
 *                        receives exactly the search params it always did
 *
 * The table is generated from the sidebar by `scripts/build-submodule-map.ts`;
 * it is not maintained by hand. Nothing here changes a capability: a dedicated
 * page is the same screen, the same query and the same guard, at its own
 * address.
 */
import entries from './submodule-map.json';

export interface SubmoduleDefinition {
  /** The dedicated URL, e.g. `/clients/active`. */
  readonly path: string;
  /** The original screen it is a view of, e.g. `/clients`. */
  readonly base: string;
  readonly label: string;
  readonly module: string;
  readonly moduleId: string;
  /** The search params this page fixes, e.g. `{ status: 'active' }`. */
  readonly fixed: Readonly<Record<string, string>>;
  readonly permission: string;
  readonly requires?: readonly string[];
  /** The original query-string href the rail used to carry. */
  readonly href?: string;
}

/**
 * The generated table.
 *
 * `fixed` is cast rather than inferred: TypeScript reads the JSON literal as a
 * union of twelve differently-shaped objects, each declaring the other eleven
 * keys as `undefined`, which is true of the literal and useless as a type. The
 * shape is enforced where it is written, by `scripts/build-submodule-map.ts`.
 */
export const submodules: readonly SubmoduleDefinition[] = entries.map((entry) => ({
  ...entry,
  fixed: Object.fromEntries(
    Object.entries(entry.fixed as Record<string, string | undefined>).filter(
      (pair): pair is [string, string] => typeof pair[1] === 'string',
    ),
  ),
}));

const byPath = new Map(submodules.map((entry) => [entry.path, entry]));

/** The dedicated page at this path, if the path is one. */
export function submoduleForPath(pathname: string): SubmoduleDefinition | undefined {
  return byPath.get(pathname.replace(/\/+$/, '') || '/');
}

/**
 * The original screen behind a path.
 *
 * `permissionForPath` reads this first, so a dedicated page is guarded by the
 * same capability as the screen it shows and the two cannot drift apart.
 */
export function originalPath(pathname: string): string {
  return submoduleForPath(pathname)?.base ?? pathname;
}

/**
 * Rewrite a link to its dedicated destination.
 *
 * `/clients?status=active` becomes `/clients/active`. A link carrying filters
 * that no dedicated page fixes is left exactly as it is, and any *extra*
 * params — a search term, a page number — survive the rewrite, because they
 * are the reader's own narrowing of the page and not part of its identity.
 *
 * The most specific match wins: `/member-loans?tab=members&qualified=qualified`
 * is the qualified-members page, not the eligible-members one.
 */
export function canonicalDestination(href: string): string {
  if (!href.startsWith('/')) return href;

  const url = new URL(href, 'http://polytos.invalid');

  // The member register's two tabs are a genuine pair, and the bare path means
  // the members tab. Naming it makes that destination a page like any other.
  if (url.pathname === '/member-loans' && !url.searchParams.has('tab')) {
    url.searchParams.set('tab', 'members');
  }

  const match = submodules
    .filter(
      (entry) =>
        entry.base === url.pathname &&
        Object.entries(entry.fixed).every(([key, value]) => {
          if (url.searchParams.get(key) === value) return true;
          // An Agency screen reached without `?module=` but with a matching
          // `?scope=` is the same destination; the scope implies the module.
          return (
            key === 'module' &&
            url.searchParams.get('module') === null &&
            url.searchParams.get('scope') === entry.fixed.scope
          );
        }),
    )
    .sort((a, b) => Object.keys(b.fixed).length - Object.keys(a.fixed).length)[0];

  if (!match) return href;

  for (const key of Object.keys(match.fixed)) url.searchParams.delete(key);
  const search = url.searchParams.toString();

  /*
    The fragment goes with the filter.

    `/settings?section=lending#rules-heading` carried the heading twice: as a
    parameter the chip row read, and as a fragment that moved the browser with
    no JavaScript. On `/settings/lending` there is one section on the page, so
    there is nothing to jump to — and a fragment left on the end would make
    the rail's own href stop matching the page it opens, because the entry is
    compared on its path.
  */
  return match.path + (search ? `?${search}` : '');
}

/**
 * The search params the original screen should receive at this path.
 *
 * The reader's own params, with the page's fixed filters put back on top. This
 * is what lets the original page component stay exactly as it was: it still
 * reads `searchParams.status`, and still gets `active`.
 */
export function pageSearch(
  pathname: string,
  search: URLSearchParams | Record<string, string | string[] | undefined>,
): URLSearchParams {
  const params =
    search instanceof URLSearchParams
      ? new URLSearchParams(search)
      : new URLSearchParams();

  if (!(search instanceof URLSearchParams)) {
    for (const [key, value] of Object.entries(search)) {
      if (value === undefined) continue;
      if (Array.isArray(value)) for (const one of value) params.append(key, one);
      else params.set(key, value);
    }
  }

  for (const [key, value] of Object.entries(submoduleForPath(pathname)?.fixed ?? {})) {
    params.set(key, value);
  }

  return params;
}

/** The same, as the plain object a Next.js page receives. */
export function pageSearchParams(
  pathname: string,
  search: Record<string, string | string[] | undefined>,
): Record<string, string | string[]> {
  const params = pageSearch(pathname, search);
  const out: Record<string, string | string[]> = {};
  for (const key of new Set(params.keys())) {
    const all = params.getAll(key);
    out[key] = all.length > 1 ? all : (all[0] ?? '');
  }
  return out;
}

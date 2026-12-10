import entries from '../../tools/submodule-map.json';

export interface SubmoduleDefinition {
  readonly path: string;
  readonly base: string;
  readonly label: string;
  readonly module: string;
  readonly moduleId: string;
  readonly fixed: Readonly<Record<string, string>>;
  readonly permission: string;
  readonly requires?: readonly string[];
}
export const submodules: readonly SubmoduleDefinition[] = entries.map((entry) => ({ ...entry, fixed: Object.fromEntries(Object.entries(entry.fixed).filter((pair): pair is [string, string] => typeof pair[1] === "string")) }));
export function submoduleForPath(pathname: string): SubmoduleDefinition | undefined {
  return submodules.find((entry) => entry.path === pathname.replace(/\/$/, ''));
}
export function originalPath(pathname: string): string {
  return submoduleForPath(pathname)?.base ?? pathname;
}
/** Most-specific original selector wins; ordinary search/pagination survive. */
export function canonicalDestination(href: string): string {
  if (!href.startsWith('/')) return href;
  const url = new URL(href, 'http://polytos.invalid');
  if (url.pathname === '/member-loans' && !url.searchParams.has('tab')) url.searchParams.set('tab', 'members');
  const match = submodules.filter((entry) => entry.base === url.pathname &&
    Object.entries(entry.fixed).every(([key, value]) => (url.searchParams.get(key) === value || (key === 'module' && url.searchParams.get('module') === null && url.searchParams.get('scope') === entry.fixed['scope']))))
    .sort((a, b) => Object.keys(b.fixed).length - Object.keys(a.fixed).length)[0];
  if (!match) return href;
  for (const key of Object.keys(match.fixed)) url.searchParams.delete(key);
  const search = url.searchParams.toString();
  return match.path + (search ? `?${search}` : '');
}
export function pageSearch(pathname: string, search: string): URLSearchParams {
  const params = new URLSearchParams(search);
  for (const [key, value] of Object.entries(submoduleForPath(pathname)?.fixed ?? {})) params.set(key, value);
  return params;
}

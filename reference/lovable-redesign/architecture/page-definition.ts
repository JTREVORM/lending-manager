import navigation from '../../tools/original-navigation.json';
import { canonicalDestination, submoduleForPath, type SubmoduleDefinition } from './navigation';

/** Original static destinations supply names; derived destinations supply fixed scopes. */
export function definitionForPage(pathname: string): SubmoduleDefinition | undefined {
  const independent = submoduleForPath(pathname);
  if (independent) return independent;
  for (const module of navigation.modules) {
    const items = [...module.items, ...('groups' in module ? (module.groups ?? []).flatMap((group) => group.items) : [])];
    const item = items.find((entry) => canonicalDestination(entry.href) === pathname);
    if (item) return { path: pathname, base: pathname, label: item.label, module: module.label, moduleId: module.id, fixed: pathname === '/settings' ? { section: 'company' } : {}, permission: item.permission };
  }
  for (const item of [navigation.dashboard, navigation.notifications]) {
    if (item.href === pathname) return { path: pathname, base: pathname, label: item.label, module: item.label, moduleId: '', fixed: {}, permission: item.permission };
  }
  return undefined;
}

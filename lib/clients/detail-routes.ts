import { ROUTES } from '@/config/app';
import type { Permission } from '@/lib/permissions';

export const CLIENT_DETAIL_TABS = [
  { segment: 'profile', label: 'Profile', permission: 'clients:view' },
  { segment: 'online-account', label: 'Online Account', permission: 'clients:view' },
  { segment: 'loans', label: 'Loans', permission: 'loans:view' },
  { segment: 'payments', label: 'Payments', permission: 'payments:view' },
  { segment: 'remarks', label: 'Remarks', permission: 'clients:remarks_view' },
  { segment: 'membership', label: 'Membership', permission: 'membership:view' },
] as const satisfies readonly {
  segment: string;
  label: string;
  permission: Permission;
}[];

export type ClientDetailSegment = (typeof CLIENT_DETAIL_TABS)[number]['segment'];
export type ClientDetailParams = Promise<{ readonly clientId: string }>;

export function clientDetailHref(
  clientId: string,
  segment?: ClientDetailSegment,
): string {
  const base = `${ROUTES.clients}/${encodeURIComponent(clientId)}`;
  return segment === undefined ? base : `${base}/${segment}`;
}

export function isClientDetailPath(pathname: string): boolean {
  const segments = pathname.split('/');
  return (
    segments.length === 4 &&
    segments[1] === 'clients' &&
    CLIENT_DETAIL_TABS.some(({ segment }) => segment === segments[3])
  );
}

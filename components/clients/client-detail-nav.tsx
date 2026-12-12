'use client';

import { useEffect, useRef } from 'react';
import {
  CreditCard,
  Laptop,
  Layers,
  MessageCircle,
  UserRound,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';

import {
  CLIENT_DETAIL_TABS,
  clientDetailHref,
  type ClientDetailSegment,
} from '@/lib/clients/detail-routes';
import { cn } from '@/lib/utils/cn';

const icons = {
  profile: UserRound,
  'online-account': Laptop,
  loans: Layers,
  payments: CreditCard,
  remarks: MessageCircle,
  membership: Users,
};

const legacySections: Readonly<Record<string, ClientDetailSegment>> = {
  '#online-account-heading': 'online-account',
  '#client-loans-heading': 'loans',
  '#client-payments-heading': 'payments',
  '#remarks': 'remarks',
  '#remarks-heading': 'remarks',
  '#client-membership-heading': 'membership',
};

export function ClientDetailNav({
  clientId,
  visible,
}: {
  readonly clientId: string;
  readonly visible: readonly ClientDetailSegment[];
}) {
  const pathname = usePathname();
  const router = useRouter();
  const current = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    const link = current.current;
    const rail = link?.parentElement;
    if (link && rail) {
      const tab = link.getBoundingClientRect();
      const bounds = rail.getBoundingClientRect();
      if (tab.left < bounds.left) rail.scrollLeft += tab.left - bounds.left - 6;
      else if (tab.right > bounds.right) rail.scrollLeft += tab.right - bounds.right + 6;
    }
    const legacy = legacySections[window.location.hash];
    if (
      pathname === clientDetailHref(clientId, 'profile') &&
      legacy &&
      visible.includes(legacy)
    ) {
      router.replace(clientDetailHref(clientId, legacy));
    }
  }, [clientId, pathname, router, visible]);

  return (
    <nav
      aria-label="Client details"
      className="border-border bg-surface flex min-w-0 gap-1 overflow-x-auto rounded-xl border p-1.5 shadow-xs"
    >
      {CLIENT_DETAIL_TABS.filter(({ segment }) => visible.includes(segment)).map(
        ({ segment, label }) => {
          const href = clientDetailHref(clientId, segment);
          const active = pathname === href;
          const Icon = icons[segment];
          return (
            <Link
              key={segment}
              ref={active ? current : undefined}
              href={href}
              prefetch={false}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'inline-flex min-h-11 shrink-0 grow items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold whitespace-nowrap',
                active
                  ? 'bg-accent text-accent-contrast'
                  : 'text-text hover:bg-surface-hover',
              )}
            >
              <Icon aria-hidden="true" className="size-[18px]" /> {label}
            </Link>
          );
        },
      )}
    </nav>
  );
}

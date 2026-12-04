'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { Banknote } from 'lucide-react';

import { cn } from '@/lib/utils/cn';
import type { Permission } from '@/lib/permissions';
import {
  NO_PORTAL_FEATURE_FLAGS,
  PORTAL_NAV_ITEMS,
  isNavItemActive,
  visiblePortalNavItems,
  type PortalFeatureFlags,
} from './nav-items';

/**
 * The borrower's navigation on a screen wide enough for it.
 *
 * Horizontal, on its own row in the header — so the desktop portal has real
 * navigation rather than a phone bar floating over its content. The same
 * entries, the same two filters, the same active rule as the bottom bar; only
 * the shape differs.
 *
 * ## Nine entries, and the row they sit on
 *
 * Polytos Phase 3 took this from two entries to nine, and nine do not fit
 * beside the brand block at any width the portal supports. `PortalShell` gives
 * this navigation a full-width row of its own beneath the brand; sharing the
 * brand's row collapsed the company name to nothing, because the name is the
 * flexible cell and nine entries leave it no room.
 *
 * On its own row the list still wraps rather than overflowing or scrolling
 * sideways: `flex-wrap`, left-aligned, which gives a tablet two tidy rows of
 * navigation and a desktop one. A horizontal scroller was the alternative and
 * is worse — a destination you have to discover by dragging is a destination
 * most people never find.
 *
 * Client-side for the same reason `PrimaryNav` is: `usePathname` decides which
 * entry is current, and the Lucide icons cannot cross the server boundary.
 */
export function PortalTopNav({
  permissions,
  features,
}: {
  readonly permissions: readonly Permission[];
  /**
   * Polytos Phase 3. The customer's own records, for the three membership
   * entries. Omitted means none of them is offered — see
   * `NO_PORTAL_FEATURE_FLAGS`.
   */
  readonly features?: PortalFeatureFlags;
}) {
  const pathname = usePathname();
  const items = visiblePortalNavItems(
    PORTAL_NAV_ITEMS,
    permissions,
    features ?? NO_PORTAL_FEATURE_FLAGS,
  );

  if (items.length === 0) return null;

  return (
    <nav aria-label="Main navigation">
      <ul className="flex flex-wrap items-center gap-1">
        {items.map((item) => {
          const Icon = item.icon ?? Banknote;
          const isActive = isNavItemActive(item.href, pathname);

          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-label={item.label}
                aria-current={isActive ? 'page' : undefined}
                // The reference's active tab: the navy fill, not a tint. With
                // nine entries the current one matters more rather than less —
                // it is the only thing telling a customer which of nine
                // sections they are reading.
                className={cn(
                  'min-h-touch flex items-center gap-2 rounded-md px-3 text-[13px] font-semibold transition-colors duration-150',
                  isActive
                    ? 'bg-accent text-accent-contrast shadow-xs'
                    : 'text-text-muted hover:bg-surface-hover hover:text-text',
                )}
              >
                <Icon aria-hidden="true" className="size-4 shrink-0" />
                {/* The short label below `lg`, the full one above it. Nine
                    full labels do not fit on one row at tablet width, and
                    "Statements and Receipts" alone is wider than three of its
                    neighbours; the alternative — wrapping the row three deep —
                    turns the header into a third of the page. The accessible
                    name stays the full label either way, through
                    `aria-label`, so a screen reader and the navigation parity
                    test both read the destination's real name. */}
                <span className="lg:hidden">{item.shortLabel ?? item.label}</span>
                <span className="hidden lg:inline">{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

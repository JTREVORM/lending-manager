'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { cn } from '@/lib/utils/cn';

/**
 * The loan screen's tab bar.
 *
 * ## Why these are links to real pages
 *
 * The loan screen used to be one route with eleven stacked sections and a
 * jump-nav over them, which meant every reader paid for the collections
 * history, the collateral register and the recovery log in order to read the
 * terms — and an approver looking at an application scrolled past four
 * sections that are empty until the money moves.
 *
 * Each tab is now its own address. A tab fetches only what it shows, the
 * browser's back button steps between them, and a link to a loan's payments
 * can be sent to somebody. The active tab is decided by the address rather
 * than by an intersection observer, so it is never briefly wrong.
 *
 * `prefetch` is left at its default: these are the six places a reader goes
 * next, and the shell is already rendered.
 */
export interface LoanTab {
  /** Appended to the loan's own address. Empty string for Overview. */
  readonly segment: string;
  readonly label: string;
  /** Shown as a small count beside the label, where there is one worth saying. */
  readonly count?: number | null;
}

export function LoanTabs({
  base,
  tabs,
}: {
  readonly base: string;
  readonly tabs: readonly LoanTab[];
}) {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Loan sections"
      // One horizontal line that scrolls rather than wrapping: "Guarantors"
      // broken onto two lines at 320px is how a tab bar stops reading as one.
      className="chip-row border-border bg-surface sticky top-18 z-10 -mx-1 rounded-lg border px-1.5 shadow-xs print:hidden"
    >
      {tabs.map((tab) => {
        const href = tab.segment === '' ? base : `${base}/${tab.segment}`;
        const active = tab.segment === '' ? pathname === base : pathname === href;

        return (
          <Link
            key={tab.segment === '' ? 'overview' : tab.segment}
            href={href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'relative inline-flex min-h-11 shrink-0 items-center gap-1.5 px-3 text-sm font-semibold whitespace-nowrap',
              'focus-visible:outline-accent focus-visible:rounded-md focus-visible:outline-2 focus-visible:outline-offset-2',
              active
                ? 'text-text after:bg-accent-2 after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full'
                : 'text-text-muted hover:text-text',
            )}
          >
            {tab.label}
            {typeof tab.count === 'number' && tab.count > 0 ? (
              <span
                className={cn(
                  'rounded-full px-1.5 py-0.5 text-xs font-semibold tabular-nums',
                  active ? 'bg-accent-surface text-accent' : 'bg-surface-sunken',
                )}
              >
                {tab.count}
              </span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}

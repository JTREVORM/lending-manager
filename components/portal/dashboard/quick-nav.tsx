import {
  BadgeCheck,
  Banknote,
  Bell,
  CalendarDays,
  HeartHandshake,
  History,
  PiggyBank,
  Receipt,
  UserCircle,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';

import { ROUTES } from '@/config/app';

/**
 * The dashboard's quick-access tiles — the authorization's §F.
 *
 * ## Every tile is a real destination
 *
 * Each one is a route that exists, is guarded, and renders something. There
 * are no placeholders and nothing that opens a "coming soon" page: a control
 * that does nothing teaches a customer not to trust the controls that do.
 *
 * ## Savings, Membership and Benefits appear only for the customers they
 * belong to
 *
 * Decided by `PortalFeatures`, read from the customer's own records — and not
 * by a capability, because membership is data rather than a role (see
 * `lib/data/portal.ts` for why that is deliberate). An ordinary borrower
 * offered *My Savings* would reach an empty page and reasonably wonder what
 * happened to money they never deposited.
 *
 * This is a courtesy to the reader and not a boundary. What a customer may
 * *read* is decided by Row Level Security: the self-clause on every table
 * behind these sections means a borrower who types the URL reaches a page
 * whose queries return nothing, and the page says so.
 *
 * ## "Schedule", never "Repay"
 *
 * The portal is financially read-only, so a label that reads as an instruction
 * to pay is a promise the system does not keep. These tiles name what the
 * destination *shows*.
 */

interface Tile {
  readonly href: string;
  readonly label: string;
  readonly icon: LucideIcon;
  readonly hint: string;
}

export function QuickNav({
  features,
}: {
  readonly features: {
    readonly savings: boolean;
    readonly membership: boolean;
    readonly benefits: boolean;
  };
}) {
  const tiles: readonly Tile[] = [
    {
      href: ROUTES.portalLoans,
      label: 'My Loans',
      icon: Banknote,
      hint: 'Terms and balances',
    },
    {
      href: `${ROUTES.portalRepayments}#payment-schedule`,
      label: 'Payment Schedule',
      icon: CalendarDays,
      hint: 'Every collection date',
    },
    {
      // The same page, at its payment-history section. Two tiles for one
      // route is deliberate: §F names both destinations, a customer looking
      // for "what have I paid" should not have to know it lives under
      // Repayments, and the fragment lands them on the right heading rather
      // than at the top of the schedule they were not asking about.
      href: `${ROUTES.portalRepayments}#repayment-history-heading`,
      label: 'Payment History',
      icon: History,
      hint: 'What you have paid',
    },
    {
      href: ROUTES.portalStatements,
      label: 'Statements & Receipts',
      icon: Receipt,
      hint: 'Documents to keep',
    },
    {
      href: ROUTES.portalNotifications,
      label: 'Notifications',
      icon: Bell,
      hint: 'Reminders for you',
    },
    {
      href: ROUTES.portalProfile,
      label: 'My Profile',
      icon: UserCircle,
      hint: 'Your details',
    },
    ...(features.savings
      ? [
          {
            href: ROUTES.portalSavings,
            label: 'My Savings',
            icon: PiggyBank,
            hint: 'Deposits and balance',
          },
        ]
      : []),
    ...(features.membership
      ? [
          {
            href: ROUTES.portalMembership,
            label: 'Membership',
            icon: BadgeCheck,
            hint: 'Your standing',
          },
        ]
      : []),
    ...(features.benefits
      ? [
          {
            href: ROUTES.portalBenefits,
            label: 'Benefits',
            icon: HeartHandshake,
            hint: 'What you may claim',
          },
        ]
      : []),
  ];

  return (
    // `print:hidden` because a printed portal page is a statement, not a
    // menu: `tests/e2e/specs/portal.spec.ts` holds every nav on this page to
    // that rule, and a grid of links across a printed statement is noise the
    // customer cannot follow.
    <nav aria-label="Quick access" className="min-w-0 print:hidden">
      <h2 className="t-card-title text-text mb-2">Go to</h2>
      {/* Two across on the narrowest phone, three from `sm`, four on a
          desktop. Never one across: a single column of tiles is a list, and a
          list of six destinations is the navigation the shell already has. */}
      <ul className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {tiles.map((tile) => (
          <li key={tile.label} className="min-w-0">
            <Link
              href={tile.href}
              className="border-border bg-surface hover:border-accent/40 hover:bg-accent-surface focus-visible:ring-accent flex min-h-20 min-w-0 flex-col justify-between gap-1.5 rounded-lg border p-3 shadow-xs transition-colors focus-visible:ring-2 focus-visible:outline-none"
            >
              <tile.icon aria-hidden="true" className="text-accent size-5 shrink-0" />
              <span className="min-w-0">
                <span className="text-text block text-[13px] leading-tight font-bold break-words">
                  {tile.label}
                </span>
                <span className="text-text-muted block text-[11px] leading-snug">
                  {tile.hint}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

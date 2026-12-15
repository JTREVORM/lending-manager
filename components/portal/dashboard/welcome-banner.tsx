import { Bell, UserCircle } from 'lucide-react';
import Link from 'next/link';

import { ROUTES } from '@/config/app';

/**
 * Who the customer is, and the two controls a banking app puts at the top.
 *
 * ## Why this is a banner and not a page heading
 *
 * The rest of the application opens with `PageHeader` — an eyebrow, an icon
 * and a title on the page's own background. A customer's first screen is the
 * one place where the lender's identity is doing work rather than decorating:
 * it is opened on a phone, often on a borrowed one, by somebody who needs to
 * be sure it is their account and the right business. So it takes the navy
 * gradient the sign-in screen uses (`.page-banner`, the brand's own stops),
 * states the name and the registration number together, and keeps the two
 * controls — notifications and profile — in the top-right where a phone user
 * reaches for them.
 *
 * ## The registration number is shown, not hidden
 *
 * It is what a customer is asked for at the counter and on the phone, so it
 * belongs where they can read it out without navigating. It identifies, and
 * on its own it authorises nothing: every read in the portal is bounded by
 * Row Level Security to the signed-in profile's own records, not by anybody
 * quoting a number.
 *
 * ## No greeting that pretends to know the time of day
 *
 * "Good morning" would be computed from the browser's clock, which this
 * application does not trust for anything else on this page — the business
 * date decides what is due. A greeting that said "good morning" at ten at
 * night would undermine the figures beneath it for no gain.
 */
export function WelcomeBanner({
  fullName,
  clientNumber,
  noticeCount,
}: {
  readonly fullName: string;
  /** Their registration number, or null when no client record is linked yet. */
  readonly clientNumber: string | null;
  /** How many reminders are waiting, so the bell can say rather than hint. */
  readonly noticeCount: number;
}) {
  return (
    <section className="page-banner min-w-0 px-4 py-4 sm:px-6 sm:py-5">
      <div className="relative z-10 flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-bold tracking-wider text-white/75 uppercase">
            Welcome back
          </p>
          {/* `break-words` rather than `truncate`: a customer's own name is
              the one string on this page that must never be cut off, and two
              lines on a narrow phone is the better trade. */}
          <h1 className="mt-0.5 text-xl font-black break-words text-white sm:text-2xl">
            {fullName}
          </h1>
          {clientNumber === null ? null : (
            <p className="mt-1 text-xs text-white/80">
              Customer number{' '}
              <span className="font-mono font-semibold text-white">{clientNumber}</span>
            </p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <Link
            href={ROUTES.portalNotifications}
            // 44px of touch target, which is the smallest a thumb reliably
            // hits. The icon is 20px; the padding is what makes it reachable.
            className="relative inline-flex size-11 items-center justify-center rounded-full text-white/90 transition-colors hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
          >
            <Bell aria-hidden="true" className="size-5" />
            {noticeCount > 0 ? (
              <span
                aria-hidden="true"
                className="bg-amber-active text-navy-deep absolute top-1 right-1 inline-flex min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-black"
              >
                {noticeCount > 9 ? '9+' : noticeCount}
              </span>
            ) : null}
            {/* The count in words for a screen reader, because the badge is a
                decoration that reads as a bare digit next to "Notifications". */}
            <span className="sr-only">
              {noticeCount === 0
                ? 'Notifications'
                : noticeCount === 1
                  ? 'Notifications, 1 reminder'
                  : `Notifications, ${String(noticeCount)} reminders`}
            </span>
          </Link>

          <Link
            href={ROUTES.portalProfile}
            className="inline-flex size-11 items-center justify-center rounded-full text-white/90 transition-colors hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
          >
            <UserCircle aria-hidden="true" className="size-5" />
            <span className="sr-only">My profile</span>
          </Link>
        </div>
      </div>
    </section>
  );
}

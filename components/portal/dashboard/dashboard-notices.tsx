import Link from 'next/link';

import { Alert } from '@/components/ui/alert';
import { Money } from '@/components/ui/money';
import { DateValue } from '@/components/ui/data-value';
import { ROUTES } from '@/config/app';
import type { PortalNotice } from '@/lib/domain/portal-notices';

/**
 * The reminders the dashboard surfaces — the authorization's §I.
 *
 * ## The same notices as the Notifications page, and the same wording
 *
 * Both come from `lib/domain/portal-notices.ts`, derived at read time from the
 * customer's own loan positions. A dashboard that paraphrased them would be a
 * second voice on the same facts, and a customer who read "you have missed two
 * payments" here and something slightly different there would believe the
 * worse one.
 *
 * ## Only the most pressing few
 *
 * `orderNotices` sorts by severity, and the dashboard takes the top of that
 * list rather than all of it; the rest are a click away and the link says so.
 * A dashboard is a summary, and a page that opened with eleven warnings would
 * bury the figures it exists to show.
 *
 * ## Derived, so it cannot go stale
 *
 * A stored notice saying "you are behind" is a sentence that was true when it
 * was written. These are read from `loan_delinquency` on every visit, so a
 * customer who paid at the counter finds the warning gone on their next load
 * rather than being chased by a record of their own history.
 */
export function DashboardNotices({
  notices,
  total,
}: {
  /** Already ordered and already trimmed to what the dashboard shows. */
  readonly notices: readonly PortalNotice[];
  /** How many there are in all, so the link can be honest about the rest. */
  readonly total: number;
}) {
  if (notices.length === 0) return null;

  return (
    <section aria-labelledby="dashboard-notices-heading" className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="dashboard-notices-heading" className="t-card-title text-text">
          Reminders for you
        </h2>
        {total > notices.length ? (
          <Link
            href={ROUTES.portalNotifications}
            className="text-brand-700 text-xs font-semibold hover:underline"
          >
            See all {total} reminders
          </Link>
        ) : null}
      </div>

      <ul className="min-w-0 space-y-2">
        {notices.map((notice) => (
          <li key={notice.id}>
            <Alert tone={notice.tone} title={notice.title}>
              <p className="text-xs leading-relaxed">
                {notice.body}
                {notice.amount === undefined ? null : (
                  <>
                    {' '}
                    <Money amount={notice.amount} weight="semibold" />
                  </>
                )}
                {notice.date === undefined || notice.date === null ? null : (
                  <>
                    {' '}
                    <DateValue value={notice.date} />
                  </>
                )}
              </p>
              {notice.href === undefined ? null : (
                <p className="mt-1">
                  <Link
                    href={notice.href}
                    className="text-brand-700 text-xs font-semibold hover:underline"
                  >
                    See the details
                  </Link>
                </p>
              )}
            </Alert>
          </li>
        ))}
      </ul>
    </section>
  );
}

import { Bell } from 'lucide-react';

import Link from 'next/link';

import { Alert } from '@/components/ui/alert';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/states';
import { Money } from '@/components/ui/money';
import { PageHeader } from '@/components/ui/page-header';
import { DateValue } from '@/components/ui/data-value';
import { ROUTES } from '@/config/app';
import { guardPermission } from '@/lib/auth/guard';
import { listPortalClaims } from '@/lib/data/benefits';
import { listClientDelinquency } from '@/lib/data/delinquency';
import { getPortalFeatures } from '@/lib/data/portal';
import { getSavingsAccountForClient, listAccountWithdrawals } from '@/lib/data/savings';
import {
  claimNotices,
  loanNotices,
  membershipNotices,
  orderNotices,
  withdrawalNotices,
} from '@/lib/domain/portal-notices';
import { getMembership } from '@/lib/data/membership';

export const metadata = { title: 'Notifications' };

/**
 * What the customer needs to be told — Polytos Phase 3, §7, decision **D7**.
 *
 * Every notice on this page is **derived at read time from records this
 * customer is already entitled to read**: their own loan positions, their own
 * withdrawal requests, their own benefit claims, their own membership. Nothing
 * is stored and no new capability was granted.
 *
 * `lib/domain/portal-notices.ts` carries the reasoning in full, and the short
 * version is worth repeating here because it is the kind of decision a later
 * change undoes by accident: the `notifications` table requires
 * `notifications:view` *and* the capability each row is addressed to, and
 * every notification this system raises is addressed to a staff capability.
 * Granting a customer `notifications:view` would show them an empty feed today
 * and staff notifications the first time one was raised against a capability
 * customers hold.
 *
 * ## Derived means it cannot go stale
 *
 * A stored notice saying "you have missed two payments" is a sentence that was
 * true when it was written. This page's equivalent is read from
 * `loan_delinquency` on each visit, so a customer who pays at the counter sees
 * the notice gone on their next load rather than being chased by a record of
 * their own history.
 */
export default async function PortalNotificationsPage() {
  await guardPermission(ROUTES.portalNotifications, 'portal:view');
  const features = await getPortalFeatures();

  const [positions, claims, savingsAccount, membership] = await Promise.all([
    features.clientId === null
      ? Promise.resolve([])
      : listClientDelinquency(features.clientId),
    features.benefits ? listPortalClaims() : Promise.resolve([]),
    features.clientId === null || !features.savings
      ? Promise.resolve(null)
      : getSavingsAccountForClient(features.clientId),
    features.membershipId === null
      ? Promise.resolve(null)
      : getMembership(features.membershipId),
  ]);

  const withdrawals =
    savingsAccount === null ? [] : await listAccountWithdrawals(savingsAccount.id);

  const notices = orderNotices([
    ...positions.flatMap((position) => loanNotices(position)),
    ...withdrawalNotices(withdrawals),
    ...claimNotices(claims),
    ...membershipNotices(features.membershipNumber, membership?.status ?? null),
  ]);

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader
        eyebrow="Notifications"
        icon={Bell}
        back={{ href: ROUTES.portal, label: 'Dashboard' }}
        title="Notifications"
        description="What needs your attention, taken from your own records each time you open this page."
      />

      {notices.length === 0 ? (
        <EmptyState
          icon={Bell}
          title="Nothing needs your attention"
          description="When a payment falls due, a payment is missed, or a request or claim of yours is decided, it will appear here."
        />
      ) : (
        <ul className="min-w-0 space-y-3" data-portal-notices={String(notices.length)}>
          {notices.map((notice) => (
            <li key={notice.id}>
              <Alert tone={notice.tone} title={notice.title}>
                <p>{notice.body}</p>

                {notice.amount === undefined && notice.date === undefined ? null : (
                  <p className="mt-2 text-sm">
                    {notice.amount === undefined ? null : (
                      <span className="font-semibold tabular-nums">
                        <Money amount={notice.amount} />
                      </span>
                    )}
                    {notice.amount !== undefined &&
                    notice.date !== undefined &&
                    notice.date !== null
                      ? ' · '
                      : null}
                    {notice.date === undefined || notice.date === null ? null : (
                      <DateValue value={notice.date} />
                    )}
                  </p>
                )}

                {notice.href === undefined ? null : (
                  <p className="mt-2 text-sm">
                    <Link href={notice.href} className="underline">
                      Go to the details
                    </Link>
                  </p>
                )}
              </Alert>
            </li>
          ))}
        </ul>
      )}

      <Card className="min-w-0">
        <h2 className="text-text text-base font-semibold">How this list works</h2>
        <p className="text-text-muted mt-1 text-sm">
          These notices are worked out from your own records each time you open this page,
          so they are always current. Nothing here is a demand for payment — for anything
          to do with money, please speak to our staff.
        </p>
      </Card>
    </div>
  );
}

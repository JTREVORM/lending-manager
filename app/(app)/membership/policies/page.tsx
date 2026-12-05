import { History } from 'lucide-react';
import Link from 'next/link';

import { MembershipPolicyPanel } from '@/components/membership/membership-policy-panel';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardHeader } from '@/components/ui/card';
import { DateValue } from '@/components/ui/data-value';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/states';
import { ROUTES } from '@/config/app';
import { contextCan } from '@/lib/auth/context';
import { guardPermission } from '@/lib/auth/guard';
import { listMembershipPolicies, type MembershipPolicy } from '@/lib/data/membership';
import { MEMBERSHIP_POLICY_STATUS_LABELS } from '@/lib/domain/membership';

export const metadata = { title: 'Configuration history' };

/**
 * Every set of membership terms the business has ever had — read-only.
 *
 * ## What this page was, and what Phase 8 left of it
 *
 * It was the policy register: a list of versions with a "New version" button,
 * each row leading to a page with Record-date, Approve and Activate controls,
 * and a banner pointing at policy transition management. All of that is gone,
 * because §12 of the brief asks that the user-facing policy navigation be
 * replaced by Membership Settings and that obsolete policy workflow buttons
 * be removed from ordinary operational screens.
 *
 * What is left is the part that was never obsolete. §12 in the same sentence:
 * *"Preserve historical configuration records and authorized audit access
 * where necessary. Do not delete financial history."*
 *
 * ## Why the history matters operationally, not only to an auditor
 *
 * A member is held to the terms they were enrolled under. A superseded set of
 * terms is therefore not a historical curiosity — it is somebody's current
 * agreement, and the figures in it are what the business owes them. A page
 * that hid superseded versions would be hiding live obligations.
 *
 * Phase 8 added the exact interval each set of terms governed — `in_force_from`
 * to `in_force_until` — which is what makes "which terms applied when this
 * happened" answerable to the moment rather than to the day. That chain is
 * what replaced the old rule that no two versions could share a calendar
 * date, and this page is where a person reads it.
 *
 * ## No control here changes anything
 *
 * Deliberately. Changing the terms is Membership Settings, and there is one
 * place for it.
 */
export default async function MembershipConfigurationHistoryPage() {
  const context = await guardPermission(
    ROUTES.membershipPolicies,
    'membership_policy:manage',
  );

  const policies = await listMembershipPolicies();

  const inForce = policies.find((policy) => policy.status === 'active');
  const others = policies.filter((policy) => policy.id !== inForce?.id);

  const canManage = contextCan(context, 'membership_policy:manage');

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader
        eyebrow="Membership Programme"
        icon={History}
        back={{ href: ROUTES.membershipSettings, label: 'Membership settings' }}
        title="Configuration history"
        description="Every set of membership terms the business has had, the period each governed, and who saved it. Read-only."
        status={<Badge tone="neutral">Read-only</Badge>}
      />

      <Alert tone="info" title="Changing the terms is done in Membership Settings">
        <p>
          This page is the record. To change what the business offers its members, open{' '}
          <Link className="underline" href={ROUTES.membershipSettings}>
            Membership settings
          </Link>
          — one section, one Save. The version, its approval and its effective date are
          recorded for you.
        </p>
        <p className="mt-2">
          Nothing here is deleted. A member is held to the terms they joined under, so a
          superseded set of terms is still somebody&rsquo;s agreement.
        </p>
      </Alert>

      {inForce === undefined ? (
        <Alert tone="warning" title="No membership terms are in force">
          <p>
            Until a set of terms is saved, no member can be enrolled and no membership
            money can be recorded.
            {canManage
              ? ' Open Membership settings and save a section.'
              : ' An Owner or Administrator saves them.'}
          </p>
        </Alert>
      ) : null}

      {policies.length === 0 ? (
        <EmptyState
          title="The business has no membership terms on record"
          description="This installation is incomplete. Tell your administrator."
        />
      ) : (
        <>
          {inForce === undefined ? null : (
            <section aria-labelledby="in-force-heading" className="min-w-0 space-y-3">
              <h2 id="in-force-heading" className="text-text text-lg font-semibold">
                In force
              </h2>
              <MembershipPolicyPanel policy={inForce} />
            </section>
          )}

          {others.length === 0 ? null : (
            <section aria-labelledby="superseded-heading" className="min-w-0 space-y-3">
              <h2 id="superseded-heading" className="text-text text-lg font-semibold">
                Previous terms
              </h2>
              <p className="text-text-muted text-sm">
                Members enrolled under a previous set of terms are still held to it.
              </p>

              <div className="space-y-3">
                {others.map((policy) => (
                  <Card key={policy.id}>
                    <PolicySummary policy={policy} />
                  </Card>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

/** One set of terms: what it was, when it governed, and who approved it. */
function PolicySummary({ policy }: { readonly policy: MembershipPolicy }) {
  return (
    <CardHeader
      as="h3"
      title={policy.title}
      description={
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Badge tone="neutral">{MEMBERSHIP_POLICY_STATUS_LABELS[policy.status]}</Badge>
          <span>
            {policy.effectiveFrom === null ? (
              'Never put in force'
            ) : (
              <>
                From <DateValue value={policy.effectiveFrom} />
              </>
            )}
          </span>
          {policy.approvedByLabel === null ? null : (
            <span>Saved by {policy.approvedByLabel}</span>
          )}
        </span>
      }
    />
  );
}

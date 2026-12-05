import { History } from 'lucide-react';
import { notFound } from 'next/navigation';
import Link from 'next/link';

import { MembershipPolicyPanel } from '@/components/membership/membership-policy-panel';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardHeader } from '@/components/ui/card';
import { DateValue } from '@/components/ui/data-value';
import { PageHeader } from '@/components/ui/page-header';
import { ROUTES } from '@/config/app';
import { guardPermission } from '@/lib/auth/guard';
import { getMembershipPolicy } from '@/lib/data/membership';
import { MEMBERSHIP_POLICY_STATUS_LABELS } from '@/lib/domain/membership';
import { mapDatabaseError } from '@/lib/db-errors';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const metadata = { title: 'Membership terms' };

/**
 * One set of membership terms, exactly as it was recorded — read-only.
 *
 * ## What this page was before Phase 8
 *
 * The four-step workflow in one screen: a draft form, a Record-the-date card,
 * and a review panel with Approve and Put-in-force buttons, each appearing
 * only once the step before it had been done. It was a careful rendering of a
 * sequence the brief's §2 says a business user should never have met.
 *
 * All four steps now happen in one transaction behind the Save button on
 * Membership Settings, so none of those controls has anything left to do. §12
 * asks that obsolete policy workflow buttons be removed, and this is where
 * most of them were.
 *
 * ## What is left, and why it is worth a page
 *
 * The terms themselves, who approved them, under what authority, and — new in
 * Phase 8 — the exact interval they governed. A member enrolled under these
 * terms is still held to them, so this is the page that answers *what exactly
 * did we promise this member*. That is a question with a real reader: the
 * member, their next of kin, an auditor, and the officer assessing their
 * claim.
 *
 * It also still says how many members are held to it, because that is the
 * number which makes the figures above consequential rather than historical.
 */
export default async function MembershipTermsVersionPage({
  params,
}: {
  readonly params: Promise<{ readonly policyId: string }>;
}) {
  const { policyId } = await params;

  await guardPermission(
    `${ROUTES.membershipPolicies}/${policyId}`,
    'membership_policy:manage',
  );

  const policy = await getMembershipPolicy(policyId);
  if (policy === null) notFound();

  const db = await createSupabaseServerClient();

  const [enrolled, chain] = await Promise.all([
    db
      .from('memberships')
      .select('id', { count: 'exact', head: true })
      .eq('policy_version_id', policyId),
    db
      .from('membership_policy_versions')
      .select('in_force_from, in_force_until, supersedes_id')
      .eq('id', policyId)
      .maybeSingle(),
  ]);

  if (enrolled.error !== null) throw mapDatabaseError(enrolled.error);
  if (chain.error !== null) throw mapDatabaseError(chain.error);

  const memberCount = enrolled.count ?? 0;
  const inForceFrom = chain.data?.in_force_from ?? null;
  const inForceUntil = chain.data?.in_force_until ?? null;

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader
        eyebrow="Configuration History"
        icon={History}
        back={{ href: ROUTES.membershipPolicies, label: 'Configuration history' }}
        title={policy.title}
        description={`Recorded as version ${policy.version}. These are the terms as they stand; nothing on this page can change them.`}
        status={
          <Badge tone={policy.status === 'active' ? 'success' : 'neutral'}>
            {MEMBERSHIP_POLICY_STATUS_LABELS[policy.status]}
          </Badge>
        }
      />

      <Alert tone="info" title="Changing the terms is done in Membership Settings">
        <Link className="underline" href={ROUTES.membershipSettings}>
          Open Membership settings
        </Link>{' '}
        to change what the business offers its members. Saving a section there records a
        new set of terms, approves it, puts it in force and supersedes this one — in one
        step, with the audit trail written for you.
      </Alert>

      {memberCount > 0 ? (
        <Alert tone="info" title="Members are held to these terms">
          {memberCount === 1
            ? 'One member was enrolled'
            : `${String(memberCount)} members were enrolled`}{' '}
          under them. The figures below are what the business promised{' '}
          {memberCount === 1 ? 'that member' : 'those members'}, and they are frozen for
          that reason.
        </Alert>
      ) : null}

      <section aria-labelledby="period-heading" className="min-w-0 space-y-3">
        <h2 id="period-heading" className="text-text text-lg font-semibold">
          When these terms governed
        </h2>

        <Card>
          <CardHeader
            as="h3"
            title={
              inForceFrom === null
                ? 'Never put in force'
                : inForceUntil === null
                  ? 'In force now'
                  : 'No longer in force'
            }
            description={
              inForceFrom === null
                ? 'These terms were recorded and never governed anybody.'
                : 'The exact period is recorded, so which terms applied to an event is answerable to the moment rather than to the day.'
            }
          />

          <dl className="mt-3 grid min-w-0 gap-4 sm:grid-cols-2">
            <Entry
              label="Effective from"
              value={
                policy.effectiveFrom === null ? (
                  'Not recorded'
                ) : (
                  <DateValue value={policy.effectiveFrom} />
                )
              }
            />
            <Entry
              label="Put in force at"
              value={inForceFrom === null ? 'Never' : <DateValue value={inForceFrom} />}
            />
            <Entry
              label="Superseded at"
              value={
                inForceUntil === null ? (
                  inForceFrom === null ? (
                    '—'
                  ) : (
                    'Still in force'
                  )
                ) : (
                  <DateValue value={inForceUntil} />
                )
              }
            />
            <Entry label="Approved by" value={policy.approvedByLabel ?? 'Not approved'} />
            <Entry
              label="Approved at"
              value={
                policy.approvedAt === null ? '—' : <DateValue value={policy.approvedAt} />
              }
            />
            <Entry label="Authority" value={policy.approvalReference ?? 'Not recorded'} />
            <Entry
              label="Members enrolled under these terms"
              value={String(memberCount)}
            />
          </dl>
        </Card>
      </section>

      <section aria-labelledby="terms-heading" className="min-w-0 space-y-3">
        <h2 id="terms-heading" className="text-text text-lg font-semibold">
          The terms
        </h2>
        <MembershipPolicyPanel policy={policy} />
      </section>
    </div>
  );
}

function Entry({
  label,
  value,
}: {
  readonly label: string;
  readonly value: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-text-muted text-xs">{label}</dt>
      <dd className="text-text mt-0.5 text-sm break-words">{value}</dd>
    </div>
  );
}

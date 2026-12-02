import { BadgeCheck } from 'lucide-react';
import { notFound } from 'next/navigation';

import { PolicyReview } from '@/components/membership/policy-review';
import { PolicyDraftForm } from '@/components/membership/policy-draft-form';
import { MembershipPolicyPanel } from '@/components/membership/membership-policy-panel';
import { OperationForm } from '@/components/policy-update/operation-form';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardHeader } from '@/components/ui/card';
import { DateValue } from '@/components/ui/data-value';
import { PageHeader } from '@/components/ui/page-header';
import { ROUTES } from '@/config/app';
import { guardPermission } from '@/lib/auth/guard';
import { getMembershipPolicy } from '@/lib/data/membership';
import { policyVocabularies } from '@/lib/membership/policy-vocabularies';
import { MEMBERSHIP_POLICY_STATUS_LABELS } from '@/lib/domain/membership';
import { mapDatabaseError } from '@/lib/db-errors';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const metadata = { title: 'Membership policy version' };

/**
 * One policy version, and everything that can still be done to it.
 *
 * ## The order the page is in is the order the work happens in
 *
 * Configure the figures, record the date it takes effect, approve it, put it in
 * force. That is not a presentational choice: `record_draft_policy_timing`
 * refuses an approved version, approval refuses a version with no effective
 * date, and the table refuses an active version that is either unapproved or
 * undated. Each step is only offered once the one before it is possible.
 *
 * ## Why editing disappears
 *
 * `membership_policy_versions_guard` freezes a version as soon as it is
 * approved *or* as soon as a member is enrolled under it. The form is
 * therefore shown only while neither is true, and the read-only panel takes
 * its place afterwards. A form that posted into a frozen row would collect a
 * careful set of figures and then throw them away.
 */
export default async function MembershipPolicyVersionPage({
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

  // Two facts the row itself does not carry: whether anybody is held to this
  // version, and whether some other version holds the single active slot.
  const [enrolled, inForce] = await Promise.all([
    db
      .from('memberships')
      .select('id', { count: 'exact', head: true })
      .eq('policy_version_id', policyId),
    db.from('membership_policy_versions').select('id, version').eq('status', 'active'),
  ]);

  if (enrolled.error !== null) throw mapDatabaseError(enrolled.error);
  if (inForce.error !== null) throw mapDatabaseError(inForce.error);

  const memberCount = enrolled.count ?? 0;
  const anotherVersionInForce = (inForce.data ?? []).some((row) => row.id !== policyId);

  const approved = policy.approvedAt !== null;
  const editable = policy.status === 'draft' && !approved && memberCount === 0;

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader
        eyebrow="Membership Policy"
        icon={BadgeCheck}
        back={{ href: ROUTES.membershipPolicies, label: 'Membership policy' }}
        title={`Version ${policy.version}`}
        description={policy.title}
        status={
          <Badge tone={policy.status === 'active' ? 'success' : 'neutral'}>
            {MEMBERSHIP_POLICY_STATUS_LABELS[policy.status]}
          </Badge>
        }
      />

      {memberCount > 0 && policy.status !== 'active' ? (
        <Alert tone="info" title="Members are held to this version">
          {memberCount === 1
            ? 'One member was enrolled'
            : `${String(memberCount)} members were enrolled`}{' '}
          under these terms, so the figures cannot be changed. Publish a new version
          instead.
        </Alert>
      ) : null}

      {/* --- Step 1: the figures ------------------------------------------ */}
      {editable ? (
        <section aria-labelledby="configure-heading" className="min-w-0 space-y-3">
          <h2 id="configure-heading" className="text-text text-lg font-semibold">
            Configure the terms
          </h2>
          <p className="text-text-muted text-sm">
            Complete as much as the business has decided. A question left blank is
            recorded as undecided, and whatever is still undecided when the version is
            approved stays that way on it.
          </p>

          <PolicyDraftForm policy={policy} vocabularies={policyVocabularies()} />
        </section>
      ) : (
        <section aria-labelledby="terms-heading" className="min-w-0 space-y-3">
          <h2 id="terms-heading" className="text-text text-lg font-semibold">
            The terms
          </h2>
          <MembershipPolicyPanel policy={policy} />
        </section>
      )}

      {/* --- Step 2: when it takes effect --------------------------------- */}
      {policy.status === 'draft' && !approved ? (
        <section aria-labelledby="timing-heading" className="min-w-0 space-y-3">
          <h2 id="timing-heading" className="text-text text-lg font-semibold">
            When it takes effect
          </h2>

          <Card className="p-4">
            <CardHeader
              as="h3"
              title={
                policy.effectiveFrom === null
                  ? 'Record the effective date'
                  : 'Change the effective date'
              }
              description="Today or later. Record it before approving, because approval freezes it."
            />

            {policy.effectiveFrom === null ? null : (
              <p className="text-text-muted mt-2 text-sm">
                Currently <DateValue value={policy.effectiveFrom} />.
              </p>
            )}

            <div className="mt-3">
              <OperationForm
                operation="record_timing"
                values={{ policyId: policy.id }}
                label="Record the date"
                fields={[
                  {
                    name: 'effectiveDate',
                    label: 'Takes effect on',
                    type: 'date',
                    required: true,
                  },
                  {
                    name: 'reference',
                    label: 'Minute authorising this date',
                    required: true,
                    hint: 'Where the business recorded the decision to adopt these terms from this date.',
                  },
                ]}
              />
            </div>
          </Card>
        </section>
      ) : null}

      {/* --- Steps 3 and 4: review, approve, put in force ----------------- */}
      <section aria-labelledby="approval-heading" className="min-w-0 space-y-3">
        <h2 id="approval-heading" className="text-text text-lg font-semibold">
          Review and approval
        </h2>

        <PolicyReview policy={policy} anotherVersionInForce={anotherVersionInForce} />
      </section>
    </div>
  );
}

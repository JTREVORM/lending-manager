import { BadgeCheck } from 'lucide-react';

import { PolicyDraftForm } from '@/components/membership/policy-draft-form';
import { Alert } from '@/components/ui/alert';
import { PageHeader } from '@/components/ui/page-header';
import { ROUTES } from '@/config/app';
import { guardPermission } from '@/lib/auth/guard';
import { policyVocabularies } from '@/lib/membership/policy-vocabularies';

export const metadata = { title: 'New membership policy version' };

/**
 * Drafting a new version of the membership terms.
 *
 * Behind `membership_policy:manage`, which is the Owner's. A draft commits the
 * business to nothing: it holds no members, governs nobody, and posts nothing
 * until it has been approved and put in force.
 *
 * Every field starts empty. The business's own figures are the business's to
 * supply, and a screen that pre-filled them with something plausible would be
 * making policy on the client's behalf.
 */
export default async function NewMembershipPolicyPage() {
  await guardPermission(ROUTES.newMembershipPolicy, 'membership_policy:manage');

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader
        eyebrow="Membership Policy"
        icon={BadgeCheck}
        back={{ href: ROUTES.membershipPolicies, label: 'Membership policy' }}
        title="New policy version"
        description="The terms of the membership programme: what it costs to join, what members save, what they may borrow, and what the business pays out."
      />

      <Alert tone="info" title="A draft binds nobody">
        Nothing here takes effect until the version is approved and put in force. Save it,
        come back to it, change it as often as you need — and complete it before approving
        it, because approval freezes every figure.
      </Alert>

      <PolicyDraftForm vocabularies={policyVocabularies()} />
    </div>
  );
}

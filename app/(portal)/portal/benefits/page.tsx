import { HeartHandshake } from 'lucide-react';

import Link from 'next/link';

import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/states';
import { PageHeader } from '@/components/ui/page-header';
import { PortalClaimsPanel } from '@/components/benefits/portal-claims-panel';
import { ROUTES } from '@/config/app';
import { guardPermission } from '@/lib/auth/guard';
import { listPortalClaims } from '@/lib/data/benefits';
import { getMembership } from '@/lib/data/membership';
import { getPortalFeatures } from '@/lib/data/portal';
import { getPaymentChannels } from '@/lib/data/finance';
import { paymentMethodLabels } from '@/lib/domain/payment';

export const metadata = { title: 'Benefits' };

/**
 * A member's benefits and their claims — Polytos Phase 3, §8.
 *
 * ## Three gates, not one
 *
 * The policy update split the single benefits switch into one per benefit, and
 * this page reads all three. `policyBenefitsEnabled` is true when *any* of the
 * three is open, so a page built on it would have told a member whose policy
 * has condolence benefits open and medical ones closed that both were
 * available — and the first they would hear otherwise is when a claim was
 * refused.
 *
 * ## Claims are the member's own, through the view that is the disclosure policy
 *
 * `benefit_claim_portal_view`'s **column list** is what a member may read, and
 * `assessment_note` is not in it: an officer's reasoning about whether a
 * member's documents looked genuine would tell them what the business
 * suspected rather than what it decided. The refusal reason *is* in it,
 * because a member is entitled to know why a claim was refused.
 *
 * `PortalClaimsPanel` is reused unchanged — it was written against that view
 * for the single long page this phase replaced, and the careful part of it is
 * the sentence under each status. Rewriting it would have meant re-earning
 * that wording.
 *
 * ## No claim form here
 *
 * A claim is opened at the counter with the evidence in hand, assessed by one
 * officer, approved by another and then paid. The portal cannot be any of
 * those four, and §11 keeps it to monitoring. This page has no form on it.
 */
export default async function PortalBenefitsPage() {
  await guardPermission(ROUTES.portalBenefits, 'portal:view');
  const features = await getPortalFeatures();

  if (features.membershipId === null) {
    return (
      <div className="min-w-0 space-y-5">
        <PageHeader
          eyebrow="Benefits"
          icon={HeartHandshake}
          back={{ href: ROUTES.portal, label: 'Dashboard' }}
          title="Benefits"
        />
        <EmptyState
          icon={HeartHandshake}
          title="Benefits are for members"
          description="Member benefits come with membership. If you would like to join, please speak to our staff."
        />
      </div>
    );
  }

  const [membership, claims, channels] = await Promise.all([
    getMembership(features.membershipId),
    listPortalClaims(),
    // Phase 7, F17. The channel register, so a payment reads as the name
    // the business registered rather than a readable code. Any signed-in
    // reader may select it (payment_channels_select_signed_in), this
    // member included, and the row says nothing confidential.
    getPaymentChannels(),
  ]);

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader
        eyebrow="Benefits"
        icon={HeartHandshake}
        back={{ href: ROUTES.portal, label: 'Dashboard' }}
        title="Benefits"
        description="What your membership entitles you to claim, and where any claim of yours stands."
      />

      <Card className="min-w-0">
        <h2 className="text-text text-base font-semibold">What you can claim for</h2>

        {membership === null ? (
          <p className="text-text-muted mt-1 text-sm">
            We cannot show your benefits right now. Please speak to our staff.
          </p>
        ) : (
          <>
            <ul className="mt-3 min-w-0 space-y-2">
              <BenefitRow
                label="Help with a medical bill"
                detail="When you or a dependant has been admitted to hospital."
                enabled={membership.policyMedicalBenefitEnabled}
              />
              <BenefitRow
                label="A condolence payment"
                detail="When you lose a close relative."
                enabled={membership.policyCondolenceBenefitEnabled}
              />
              <BenefitRow
                label="A bereavement benefit"
                detail="Paid to the next of kin you have named with us."
                enabled={membership.policyBereavementBenefitEnabled}
              />
            </ul>

            <p className="text-text-muted mt-3 text-sm">
              These are the terms of version {membership.policyVersion} — the rules in
              force when you joined. Anything shown as not yet available is something the
              business has not opened yet. To make a claim, come in and bring the
              paperwork; our staff will open it with you. Your membership itself is under{' '}
              <Link
                href={ROUTES.portalMembership}
                className="text-brand-700 hover:underline"
              >
                Membership
              </Link>
              .
            </p>
          </>
        )}
      </Card>

      {claims.length === 0 ? (
        <section aria-labelledby="no-claims-heading" className="min-w-0 space-y-3">
          <h2 id="no-claims-heading" className="text-base">
            Your claims
          </h2>
          <EmptyState
            icon={HeartHandshake}
            title="You have not made a claim"
            description="If you make one, it will appear here with what stage it has reached and what, if anything, is still needed from you."
          />
        </section>
      ) : (
        <PortalClaimsPanel claims={claims} methodLabels={paymentMethodLabels(channels)} />
      )}
    </div>
  );
}

function BenefitRow({
  label,
  detail,
  enabled,
}: {
  readonly label: string;
  readonly detail: string;
  readonly enabled: boolean;
}) {
  return (
    <li className="flex min-w-0 flex-wrap items-start justify-between gap-2">
      <span className="min-w-0">
        <span className="text-text block text-sm">{label}</span>
        <span className="text-text-muted block text-xs">{detail}</span>
      </span>
      <Badge tone={enabled ? 'success' : 'neutral'}>
        {enabled ? 'You can claim' : 'Not yet available'}
      </Badge>
    </li>
  );
}

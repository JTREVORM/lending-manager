import { UserRoundPlus } from 'lucide-react';

import { DirectRegistrationForm } from '@/components/membership/direct-registration-form';
import { Alert } from '@/components/ui/alert';
import { PageHeader } from '@/components/ui/page-header';
import { ROUTES } from '@/config/app';
import { contextCan } from '@/lib/auth/context';
import { guardPermission } from '@/lib/auth/guard';
import { getPaymentChannels } from '@/lib/data/finance';
import { getActiveMembershipPolicy } from '@/lib/data/membership';
import { getMembershipAvailability } from '@/lib/data/membership-settings';
import { listWitnessCandidates } from '@/lib/data/savings';
import { activityBlockedReason } from '@/lib/domain/membership';
import {
  EXTERNAL_REFERENCE_LABEL,
  offeredChannels,
  requiresExternalReference,
} from '@/lib/domain/payment';
import { mintRegistrationKey } from '@/lib/membership/direct-actions';

export const metadata = { title: 'Register a Member' };

/**
 * Registering somebody who was never a borrower.
 *
 * The screen enrolment could not be. Enrolment begins with a register of
 * clients to choose from, and the people this page exists for are not in it:
 * a saver who has never taken a loan, a shopkeeper joining for the benefits,
 * a member of the group that founded the business. Phase 2 required a client
 * record first, so in practice they were registered as borrowers who never
 * borrowed — which is a lie the loan book then had to carry.
 *
 * The capability is `membership:create` *and* `clients:create`, because two
 * things happen; the page guard names the first and the action checks both.
 * Carrying anything over from the previous register needs
 * `membership:carry_over` on top, which belongs to the Owner alone, and the
 * form simply does not offer those answers to anybody else. The database
 * checks all three again.
 *
 * The payment-channel register is resolved here and handed down as plain
 * data, so `lib/domain/payment` stays out of the browser. See the form's own
 * note: `/clients/new` already sits exactly on the 220 KB per-page JavaScript
 * ceiling, so a second registration-shaped screen has no headroom to borrow.
 */
export default async function RegisterMemberPage() {
  const context = await guardPermission(ROUTES.registerMember, 'membership:create');

  const [policy, availability] = await Promise.all([
    getActiveMembershipPolicy(),
    getMembershipAvailability(),
  ]);

  const header = (
    <PageHeader
      eyebrow="Member Register"
      icon={UserRoundPlus}
      title="Register a Member"
      description="For somebody who is not in the client register: a saver, a founder, anybody who joins without borrowing."
      back={{ href: ROUTES.membership, label: 'Membership Register' }}
    />
  );

  const blocked =
    policy === null
      ? 'Membership settings have not been saved yet. Registration waits on them.'
      : activityBlockedReason(policy, 'enrolment', availability);

  if (blocked !== null || policy === null) {
    return (
      <div className="min-w-0 space-y-3">
        {header}
        <Alert
          tone={availability.enrolment ? 'warning' : 'info'}
          title={
            availability.enrolment
              ? 'Registration is not open yet'
              : 'The business is not enrolling members at the moment'
          }
        >
          {blocked}
        </Alert>
      </div>
    );
  }

  if (!contextCan(context, 'clients:create')) {
    return (
      <div className="min-w-0 space-y-3">
        {header}
        <Alert tone="warning" title="You cannot register a new person">
          Registering a member this way creates their record in the client register as
          well, which needs permission to register clients. You can still enrol somebody
          the register already holds.
        </Alert>
      </div>
    );
  }

  const [witnesses, channels, idempotencyKey] = await Promise.all([
    listWitnessCandidates(context.profileId),
    getPaymentChannels(),
    mintRegistrationKey(),
  ]);

  if (witnesses.length === 0) {
    return (
      <div className="min-w-0 space-y-3">
        {header}
        <Alert tone="warning" title="There is nobody to witness this">
          Another active member of staff must witness acceptance of the terms. A
          registration cannot be completed without one.
        </Alert>
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-3">
      {header}
      <DirectRegistrationForm
        policyId={policy.id}
        registrationFee={policy.registrationFee}
        witnesses={witnesses}
        feeChannels={offeredChannels(channels).map((channel) => ({
          code: channel.code,
          name: channel.name,
          requiresReference: requiresExternalReference(channel),
        }))}
        referenceLabel={EXTERNAL_REFERENCE_LABEL}
        idempotencyKey={idempotencyKey}
        canCarryOver={contextCan(context, 'membership:carry_over')}
        canCreateLogin={contextCan(context, 'clients:create_login')}
        canRecordNin={contextCan(context, 'clients:view_nin')}
        savingsBlockedReason={activityBlockedReason(policy, 'savings', availability)}
      />
    </div>
  );
}

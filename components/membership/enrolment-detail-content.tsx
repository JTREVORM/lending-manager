import type { ReactNode } from 'react';
import { CreditCard, IdCard, Info, UsersRound, type LucideIcon } from 'lucide-react';

import { Alert } from '@/components/ui/alert';
import type { PortalAccountState } from '@/lib/clients/portal-account-state';
import { CONSENT_METHOD_DESCRIPTIONS } from '@/lib/domain/savings';

export interface EnrolmentDetailContent {
  readonly details: ReactNode;
  readonly witness: ReactNode;
  readonly payment: ReactNode;
  readonly accountNotice: ReactNode;
}

export function getEnrolmentDetailContent(
  account: Pick<PortalAccountState, 'hasLogin' | 'hasAccount' | 'phone'> | null,
): EnrolmentDetailContent {
  return {
    details: (
      <SectionHeading
        id="enrolment-details"
        icon={IdCard}
        title="Membership Enrolment Details"
        description="Record how the member accepted the terms and how they paid."
        main
      />
    ),
    witness: (
      <>
        <SectionHeading
          id="enrolment-witness"
          icon={UsersRound}
          title="Witness Information"
          description={CONSENT_METHOD_DESCRIPTIONS.witnessed_in_branch}
        />
        <div className="border-info/25 bg-info-surface text-info flex items-start gap-2 rounded-md border p-2.5 text-xs leading-snug">
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <p>
            To use a one-time code, signed document or portal confirmation, take the
            application first and record the evidence against the pending membership.
          </p>
        </div>
      </>
    ),
    payment: (
      <SectionHeading
        id="enrolment-payment"
        icon={CreditCard}
        title="Payment Method"
        description="How was the registration fee paid?"
      />
    ),
    accountNotice:
      account?.hasLogin === true ? (
        <Alert className="py-2.5 sm:py-3">
          <div className="flex items-start gap-2.5">
            <Info aria-hidden="true" className="text-info mt-0.5 size-5 shrink-0" />
            <div>
              <p className="font-bold">This customer already has an online account</p>
              <p className="mt-0.5">
                They sign in with {account.phone ?? 'their registered phone number'} and
                their existing password. Their membership and savings will appear in that
                same account.
              </p>
            </div>
          </div>
        </Alert>
      ) : account?.hasAccount === true ? (
        <Alert tone="warning" title="Online account setup is incomplete">
          The customer has no password yet. Finish setting up their account from their
          client profile.
        </Alert>
      ) : null,
  };
}

function SectionHeading({
  id,
  icon: Icon,
  title,
  description,
  main = false,
}: {
  readonly id: string;
  readonly icon: LucideIcon;
  readonly title: string;
  readonly description: string;
  readonly main?: boolean;
}) {
  const Heading = main ? 'h2' : 'h3';
  return (
    <div className="flex min-w-0 items-start gap-2.5">
      <span className="bg-accent-surface text-accent flex size-9 shrink-0 items-center justify-center rounded-lg">
        <Icon aria-hidden="true" className="size-5" />
      </span>
      <div className="min-w-0">
        <Heading
          id={id}
          className={`leading-tight font-bold ${main ? 'text-lg' : 'text-sm'}`}
        >
          {title}
        </Heading>
        <p className="text-text-muted mt-0.5 text-xs leading-snug">{description}</p>
      </div>
    </div>
  );
}

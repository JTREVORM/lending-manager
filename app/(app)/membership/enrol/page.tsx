import { redirect } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';

import { getEnrolmentDetailContent } from '@/components/membership/enrolment-detail-content';
import { EnrolmentForm } from '@/components/membership/enrolment-form';
import { EnrolmentHeader } from '@/components/membership/enrolment-header';
import {
  EnrolmentSelection,
  enrolmentSelectionHref,
} from '@/components/membership/enrolment-selection';
import { Alert } from '@/components/ui/alert';
import { RowLink } from '@/components/ui/row-link';
import { ROUTES } from '@/config/app';
import { contextCan } from '@/lib/auth/context';
import { guardPermission } from '@/lib/auth/guard';
import { readPortalAccountState } from '@/lib/clients/portal-accounts';
import { getClient } from '@/lib/data/clients';
import {
  ENROLMENT_PAGE_SIZES,
  ENROLMENT_SORTS,
  ENROLMENT_STATUSES,
  getEnrolmentBranchScope,
  getEnrolmentMembershipCounts,
  listEnrolmentBranches,
  listEnrolmentCandidates,
  type EnrolmentFilter,
} from '@/lib/data/enrolment';
import { getPaymentChannels } from '@/lib/data/finance';
import { getActiveMembershipPolicy, listClientMemberships } from '@/lib/data/membership';
import { getMembershipAvailability } from '@/lib/data/membership-settings';
import { listWitnessCandidates } from '@/lib/data/savings';
import { activityBlockedReason, isLiveMembershipStatus } from '@/lib/domain/membership';
import { mintEnrolmentKey } from '@/lib/membership/actions';
import { uuidSchema } from '@/lib/validation/common';

export const metadata = { title: 'Enrol a Member' };

export default async function EnrolMemberPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const context = await guardPermission(ROUTES.enrolMember, 'membership:create');
  const params = await searchParams;
  const filter = parseFilter(params);
  const clientId = typeof params.clientId === 'string' ? params.clientId : '';
  const [policy, availability, scope] = await Promise.all([
    getActiveMembershipPolicy(),
    getMembershipAvailability(),
    getEnrolmentBranchScope(),
  ]);

  const enrolmentBlocked =
    policy === null
      ? 'Membership settings have not been saved yet. Enrolment waits on them.'
      : activityBlockedReason(policy, 'enrolment', availability);
  const blockedNotice =
    enrolmentBlocked === null ? null : (
      <Alert
        tone={availability.enrolment ? 'warning' : 'info'}
        title={
          availability.enrolment
            ? 'Enrolment is not open yet'
            : 'The business is not enrolling members at the moment'
        }
      >
        {enrolmentBlocked}
      </Alert>
    );

  if (clientId === '') {
    const branches = await listEnrolmentBranches(scope);
    const selectedFilter = branches.some((branch) => branch.id === filter.branch)
      ? filter
      : { ...filter, branch: '' };
    const [clients, counts] = await Promise.all([
      listEnrolmentCandidates(selectedFilter, scope, contextCan(context, 'clients:view')),
      getEnrolmentMembershipCounts(scope ?? selectedFilter.branch),
    ]);
    const lastPage = Math.max(1, Math.ceil(clients.total / selectedFilter.size));
    if (selectedFilter.page > lastPage) {
      redirect(enrolmentSelectionHref({ ...selectedFilter, page: lastPage }));
    }

    return (
      <div className="min-w-0 space-y-3">
        <EnrolmentHeader selecting />
        {blockedNotice}
        <EnrolmentSelection
          filter={selectedFilter}
          branches={branches}
          enrolmentOpen={enrolmentBlocked === null}
          {...clients}
          {...counts}
        />
      </div>
    );
  }

  const selectionHref = enrolmentSelectionHref(filter);
  const returnToSelection = (
    <RowLink
      href={selectionHref}
      className="text-accent inline-flex min-h-11 items-center gap-1.5 text-sm font-medium hover:underline"
    >
      <ArrowLeft aria-hidden="true" className="size-4" />
      Choose a different client
    </RowLink>
  );

  let refusal;
  if (blockedNotice !== null || policy === null) {
    refusal = blockedNotice;
  } else if (!uuidSchema.safeParse(clientId).success) {
    refusal = <Alert tone="danger">That is not a client reference.</Alert>;
  } else {
    const [client, memberships] = await Promise.all([
      getClient(clientId, scope),
      listClientMemberships(clientId),
    ]);

    const live = memberships.find((membership) =>
      isLiveMembershipStatus(membership.status),
    );
    if (client === null) {
      refusal = (
        <Alert tone="danger">
          That client cannot be found in your enrolment register.
        </Alert>
      );
    } else if (live !== undefined) {
      refusal = (
        <Alert tone="info" title={`${client.fullName} already has a membership`}>
          Membership {live.membershipNumber} is {live.status}.{' '}
          <RowLink
            href={`${ROUTES.membership}/${live.id}`}
            className="underline underline-offset-2"
          >
            Open the membership
          </RowLink>
          .
        </Alert>
      );
    } else if (client.status !== 'active') {
      refusal = (
        <Alert tone="warning">Only active clients can be selected for enrolment.</Alert>
      );
    } else {
      const [witnesses, channels, account, idempotencyKey] = await Promise.all([
        listWitnessCandidates(context.profileId),
        getPaymentChannels(),
        readPortalAccountState(client.id),
        mintEnrolmentKey(),
      ]);
      if (witnesses.length === 0) {
        refusal = (
          <Alert tone="warning" title="There is nobody to witness this">
            Another active member of staff must witness acceptance. You can take the
            member&rsquo;s application and record acceptance later if a witness is
            unavailable.
          </Alert>
        );
      } else {
        return (
          <div className="min-w-0 space-y-3">
            <EnrolmentHeader />
            <EnrolmentForm
              key={client.id}
              clientId={client.id}
              clientName={client.fullName}
              clientNumber={client.clientNumber}
              clientPhone={client.phone}
              registrationFee={policy.registrationFee}
              policyId={policy.id}
              monthlySavingsMinimum={policy.monthlySavingsMinimum}
              savingsBlockedReason={activityBlockedReason(
                policy,
                'savings',
                availability,
              )}
              witnesses={witnesses}
              channels={channels}
              idempotencyKey={idempotencyKey}
              selectionHref={selectionHref}
              detailContent={getEnrolmentDetailContent(account)}
              canCreateLogin={
                account !== null && contextCan(context, 'clients:create_login')
              }
              existingAccount={
                account === null
                  ? null
                  : {
                      hasAccount: account.hasAccount,
                      hasLogin: account.hasLogin,
                    }
              }
            />
          </div>
        );
      }
    }
  }

  return (
    <div className="min-w-0 space-y-3">
      <EnrolmentHeader />
      {refusal}
      {returnToSelection}
    </div>
  );
}

function parseFilter(
  params: Record<string, string | string[] | undefined>,
): EnrolmentFilter {
  const value = (name: string) => (typeof params[name] === 'string' ? params[name] : '');
  const status = value('status');
  const sort = value('sort');
  const branch = uuidSchema.safeParse(value('branch'));
  const page = Number(value('page'));
  return {
    query: value('query')
      .trim()
      .slice(0, 120)
      .replace(/[\u0000-\u001f\u007f]/g, ''),
    status: Object.hasOwn(ENROLMENT_STATUSES, status)
      ? (status as EnrolmentFilter['status'])
      : 'eligible',
    branch: branch.success ? branch.data : '',
    sort: Object.hasOwn(ENROLMENT_SORTS, sort)
      ? (sort as EnrolmentFilter['sort'])
      : 'name',
    size: ENROLMENT_PAGE_SIZES.find((size) => size === Number(value('size'))) ?? 10,
    page: Number.isSafeInteger(page) && page > 0 && page <= 10_000 ? page : 1,
  };
}

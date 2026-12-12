import { ClientMetrics } from '@/components/clients/client-metrics';
import { ClientMembershipPanel } from '@/components/membership/client-membership-panel';
import { MembershipStatusBadge } from '@/components/membership/membership-status-badge';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { DateValue } from '@/components/ui/data-value';
import { Money } from '@/components/ui/money';
import { ActionLink } from '@/components/ui/page-header';
import { RowLink } from '@/components/ui/row-link';
import { ROUTES } from '@/config/app';
import { contextCan } from '@/lib/auth/context';
import { guardClientDetail } from '@/lib/clients/detail-context';
import type { ClientDetailParams } from '@/lib/clients/detail-routes';
import { listClientMemberLoans } from '@/lib/data/member-loans';
import { getMembership, listClientMemberships } from '@/lib/data/membership';
import {
  getMembershipFeeReceipt,
  getSavingsAccountForMembership,
} from '@/lib/data/savings';
import { isLoanStatus, LOAN_STATUS_LABELS } from '@/lib/domain/loan';
import { isLiveMembershipStatus } from '@/lib/domain/membership';
import { MEMBERSHIP_FEE_STATUS_LABELS } from '@/lib/domain/savings';

export const metadata = { title: 'Client Membership' };

export default async function MembershipPage({
  params,
}: {
  readonly params: ClientDetailParams;
}) {
  const { clientId } = await params;
  const { context } = await guardClientDetail(clientId, 'membership');
  const memberships = await listClientMemberships(clientId, { strict: true });
  const current = memberships.find((membership) =>
    isLiveMembershipStatus(membership.status),
  );
  const canSeeSavings = contextCan(context, 'savings:view');
  const canSeeMemberLoans =
    contextCan(context, 'member_loans:view_eligibility') &&
    contextCan(context, 'loans:view');
  const canSeeBenefits = contextCan(context, 'benefits:view');
  const [fee, savings, memberLoans, membershipDetail] = await Promise.all([
    current ? getMembershipFeeReceipt(current.id) : null,
    current && canSeeSavings ? getSavingsAccountForMembership(current.id) : null,
    memberships.length && canSeeMemberLoans ? listClientMemberLoans(clientId) : [],
    current && canSeeBenefits ? getMembership(current.id) : null,
  ]);
  const currentHref = current ? `${ROUTES.membership}/${current.id}` : null;
  const benefitPolicies = membershipDetail
    ? [
        [membershipDetail.policyMedicalBenefitEnabled, 'Medical'],
        [membershipDetail.policyCondolenceBenefitEnabled, 'Condolence'],
        [membershipDetail.policyBereavementBenefitEnabled, 'Bereavement'],
      ]
        .filter(([enabled]) => enabled)
        .map(([, label]) => label)
        .join(', ')
    : null;

  return (
    <section aria-labelledby="client-membership-heading" className="min-w-0 space-y-4">
      <h2 id="client-membership-heading" className="text-xl font-bold">
        Membership
      </h2>
      {current && currentHref ? (
        <Card className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-lg font-semibold">{current.membershipNumber}</h3>
            <MembershipStatusBadge status={current.status} />
          </div>
          <ClientMetrics
            items={[
              { label: 'Applied on', value: <DateValue value={current.appliedOn} /> },
              {
                label: 'Registered on',
                value: (
                  <DateValue
                    value={current.activatedOn}
                    placeholder="Pending activation"
                  />
                ),
              },
              {
                label: 'Membership fee',
                value: fee
                  ? MEMBERSHIP_FEE_STATUS_LABELS[fee.status]
                  : 'No receipt available',
              },
              ...(canSeeSavings
                ? [
                    {
                      label: 'Savings balance',
                      value: savings ? (
                        <Money amount={savings.balance} />
                      ) : (
                        'No account available'
                      ),
                    },
                  ]
                : []),
              ...(benefitPolicies
                ? [{ label: 'Benefits under member terms', value: benefitPolicies }]
                : []),
            ]}
          />
          <div className="flex flex-wrap gap-2 [&_a]:min-h-11 sm:[&_a]:min-h-10">
            <ActionLink href={currentHref}>View Membership</ActionLink>
            {savings ? (
              <ActionLink href={`${ROUTES.savings}/${savings.id}`} variant="secondary">
                View Savings
              </ActionLink>
            ) : null}
            {canSeeBenefits ? (
              <ActionLink
                href={`${currentHref}#membership-benefits-heading`}
                variant="secondary"
              >
                View Benefits
              </ActionLink>
            ) : null}
          </div>
        </Card>
      ) : (
        <Card className="space-y-3">
          <Badge tone="neutral">Not a Member</Badge>
          <p className="text-text-muted text-sm">
            {memberships.length === 0
              ? 'This client has never joined the membership programme.'
              : 'This client has no current membership. Previous memberships appear below.'}
          </p>
          {contextCan(context, 'membership:create') ? (
            <ActionLink
              href={`${ROUTES.enrolMember}?clientId=${clientId}`}
              className="min-h-11 sm:min-h-10"
            >
              Register as Member
            </ActionLink>
          ) : null}
        </Card>
      )}

      {memberLoans.length > 0 ? (
        <Card className="space-y-3">
          <h3 className="text-lg font-semibold">Member Loans</h3>
          <ul className="divide-border divide-y">
            {memberLoans.map((loan) => (
              <li
                key={loan.loanId}
                className="flex flex-wrap items-baseline justify-between gap-2 py-2 text-sm"
              >
                <RowLink href={`${ROUTES.loans}/${loan.loanId}`}>
                  {loan.loanNumber}
                </RowLink>
                <span>
                  {isLoanStatus(loan.status)
                    ? LOAN_STATUS_LABELS[loan.status]
                    : loan.status}
                </span>
                <span className="text-text-muted">
                  Outstanding{' '}
                  {loan.totalOutstanding === null ? (
                    '—'
                  ) : (
                    <Money amount={loan.totalOutstanding} />
                  )}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
      {memberships.length > 0 ? (
        <div className="space-y-3">
          <h3 className="text-lg font-semibold">Membership History</h3>
          <ClientMembershipPanel memberships={memberships} />
        </div>
      ) : null}
    </section>
  );
}

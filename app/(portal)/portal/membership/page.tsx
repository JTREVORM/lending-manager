import { BadgeCheck } from 'lucide-react';

import Link from 'next/link';

import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/states';
import { Money } from '@/components/ui/money';
import { PageHeader } from '@/components/ui/page-header';
import { DateValue } from '@/components/ui/data-value';
import { PortalMembershipPanel } from '@/components/portal/portal-membership-panel';
import { ROUTES } from '@/config/app';
import { guardPermission } from '@/lib/auth/guard';
import { getMembership } from '@/lib/data/membership';
import {
  assessMemberLoanEligibility,
  listClientMemberLoans,
} from '@/lib/data/member-loans';
import { getPortalFeatures } from '@/lib/data/portal';
import { getMembershipFeeReceipt } from '@/lib/data/savings';
import { getPaymentChannels } from '@/lib/data/finance';
import { paymentMethodLabels } from '@/lib/domain/payment';

export const metadata = { title: 'Membership' };

/**
 * The member's own membership — Polytos Phase 3, §8.
 *
 * ## The staff panel was not reusable, and that is the point
 *
 * `ClientMembershipPanel` is the counter's view of a membership: it carries
 * status-management controls, the internal notes field, who changed the status
 * and when. None of that belongs to the member, and three of the four are
 * things §7 forbids showing them. So this phase wrote a borrower-facing panel
 * rather than passing an `audience` prop into the staff one — a shared
 * component with a flag that decides whether internal notes are rendered is a
 * component one careless edit away from rendering them.
 *
 * ## Five of §8's requirements
 *
 * Membership information, the membership number and status, the registration
 * fee, member lending eligibility, and the member's own member loans.
 * Membership benefits and claims are their own section, because a claim is a
 * process with its own states and burying it under Membership is how a member
 * comes to believe nothing is happening.
 *
 * ## Eligibility is the database's assessment, quoted
 *
 * `assess_member_loan_eligibility` is the same function the counter's
 * application screen consults, and it returns the blocking reasons in words.
 * Those words are shown to the member unchanged. The alternative — this page
 * forming its own opinion from the savings balance and the multiplier — would
 * produce a second answer, and a member told here that they may borrow and
 * told otherwise at the counter has been misled by whichever of the two is
 * wrong.
 *
 * It is quoted as information, not as an offer: a member cannot apply from
 * here. §11 keeps the portal to monitoring, and the page carries no form.
 */
export default async function PortalMembershipPage() {
  await guardPermission(ROUTES.portalMembership, 'portal:view');
  const features = await getPortalFeatures();

  if (features.membershipId === null) {
    return (
      <div className="min-w-0 space-y-5">
        <PageHeader
          eyebrow="Membership"
          icon={BadgeCheck}
          back={{ href: ROUTES.portal, label: 'Dashboard' }}
          title="Membership"
        />
        <EmptyState
          icon={BadgeCheck}
          title="You are not a member"
          description="Membership is separate from borrowing. If you would like to join, open a savings account and take up the member benefits, please speak to our staff."
        />
      </div>
    );
  }

  const [membership, feeReceipt, memberLoans, eligibility, channels] = await Promise.all([
    getMembership(features.membershipId),
    getMembershipFeeReceipt(features.membershipId),
    features.clientId === null
      ? Promise.resolve([])
      : listClientMemberLoans(features.clientId),
    features.clientId === null
      ? Promise.resolve(null)
      : assessMemberLoanEligibility(features.clientId),
    // Phase 7, F17. The channel register, so a payment reads as the name
    // the business registered rather than a readable code. Any signed-in
    // reader may select it (payment_channels_select_signed_in), this
    // member included, and the row says nothing confidential.
    getPaymentChannels(),
  ]);

  if (membership === null) {
    return (
      <div className="min-w-0 space-y-5">
        <PageHeader
          eyebrow="Membership"
          icon={BadgeCheck}
          back={{ href: ROUTES.portal, label: 'Dashboard' }}
          title="Membership"
        />
        <EmptyState
          icon={BadgeCheck}
          title="We cannot show your membership right now"
          description="Please speak to our staff and they will check it with you."
        />
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader
        eyebrow="Membership"
        icon={BadgeCheck}
        back={{ href: ROUTES.portal, label: 'Dashboard' }}
        title="Membership"
        description="Your membership number and standing, the fee you paid, and what your membership entitles you to."
      />

      <PortalMembershipPanel
        membership={membership}
        feeReceipt={feeReceipt}
        methodLabels={paymentMethodLabels(channels)}
      />

      <section aria-labelledby="member-lending-heading" className="min-w-0 space-y-3">
        <h2 id="member-lending-heading" className="text-base">
          Borrowing against your savings
        </h2>

        {eligibility === null ? (
          <Card className="min-w-0">
            <p className="text-text-muted text-sm">
              We cannot work out what you could borrow at the moment. Please speak to our
              staff.
            </p>
          </Card>
        ) : (
          <Card className="min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-text text-sm font-semibold">
                What you could borrow as a member
              </h3>
              <Badge tone={eligibility.isEligible ? 'success' : 'neutral'}>
                {eligibility.isEligible ? 'You may borrow' : 'Not available yet'}
              </Badge>
            </div>

            <dl className="mt-3 grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div className="min-w-0">
                <dt className="text-text-muted text-sm">Savings that count</dt>
                <dd className="text-text tabular-nums">
                  {eligibility.eligibleSavings === null ? (
                    'Not yet worked out'
                  ) : (
                    <Money amount={eligibility.eligibleSavings} />
                  )}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-text-muted text-sm">Most you could borrow</dt>
                <dd className="text-text tabular-nums">
                  {eligibility.maxEligibleLoan === null ? (
                    'Not yet worked out'
                  ) : (
                    <Money amount={eligibility.maxEligibleLoan} />
                  )}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-text-muted text-sm">Months of saving counted</dt>
                <dd className="text-text tabular-nums">
                  {eligibility.qualifyingMonths === null
                    ? '—'
                    : `${String(eligibility.qualifyingMonths)}${
                        eligibility.monthsRequired === null
                          ? ''
                          : ` of ${String(eligibility.monthsRequired)} needed`
                      }`}
                </dd>
              </div>
              {eligibility.availableSavings === null ? null : (
                <div className="min-w-0">
                  <dt className="text-text-muted text-sm">
                    Savings not already committed
                  </dt>
                  <dd className="text-text tabular-nums">
                    <Money amount={eligibility.availableSavings} />
                  </dd>
                  <dd className="text-text-muted text-xs">
                    Your balance, less anything held against a loan or awaiting a
                    withdrawal
                  </dd>
                </div>
              )}
            </dl>

            {/* The database's own words, unchanged. A member told one thing
                here and another at the counter has been misled by whichever
                of the two this page made up. */}
            {eligibility.blockingReasons.length > 0 ? (
              <Alert tone="info" className="mt-4" title="What stands in the way">
                <ul className="list-disc space-y-1 pl-5">
                  {eligibility.blockingReasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              </Alert>
            ) : null}

            <p className="text-text-muted mt-3 text-sm">
              These figures are what our records show today and are not an offer of a
              loan. To apply, please speak to our staff.
            </p>
          </Card>
        )}
      </section>

      <section aria-labelledby="member-loans-heading" className="min-w-0 space-y-3">
        <h2 id="member-loans-heading" className="text-base">
          Your member loans
        </h2>

        {memberLoans.length === 0 ? (
          <Card className="min-w-0">
            <p className="text-text-muted text-sm">
              You have not taken a loan against your savings. If you do, it will appear
              here and under{' '}
              <Link href={ROUTES.portalLoans} className="text-brand-700 hover:underline">
                My Loans
              </Link>{' '}
              with the rest of your borrowing.
            </p>
          </Card>
        ) : (
          <ul className="min-w-0 space-y-2">
            {memberLoans.map((loan) => (
              <li key={loan.loanId}>
                <Card className="min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-text text-sm font-semibold">
                      Loan <span className="font-mono">{loan.loanNumber}</span>
                    </span>
                    <Badge tone={loan.pledgeReleasedAt === null ? 'info' : 'success'}>
                      {loan.pledgeReleasedAt === null
                        ? 'Savings held against it'
                        : 'Savings released'}
                    </Badge>
                  </div>

                  <dl className="mt-2 grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="min-w-0">
                      <dt className="text-text-muted text-xs">Amount borrowed</dt>
                      <dd className="text-text text-sm tabular-nums">
                        <Money amount={loan.principalAmount} />
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-text-muted text-xs">Still to pay</dt>
                      <dd className="text-text text-sm tabular-nums">
                        {loan.totalOutstanding === null ? (
                          '—'
                        ) : (
                          <Money amount={loan.totalOutstanding} />
                        )}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-text-muted text-xs">Savings held against it</dt>
                      <dd className="text-text text-sm tabular-nums">
                        {loan.pledgedAmount === null ? (
                          'None'
                        ) : (
                          <Money amount={loan.pledgedAmount} />
                        )}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-text-muted text-xs">Paid out on</dt>
                      <dd className="text-text text-sm">
                        {loan.disbursedAt === null ? (
                          'Not yet paid out'
                        ) : (
                          <DateValue value={loan.disbursedAt} />
                        )}
                      </dd>
                    </div>
                  </dl>

                  <Link
                    href={`${ROUTES.portalLoans}/${loan.loanId}`}
                    className="text-brand-700 mt-3 inline-block text-sm hover:underline"
                  >
                    See this loan&rsquo;s statement and payment plan
                  </Link>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>

      {features.benefits ? (
        <Card className="min-w-0">
          <h2 className="text-text text-base font-semibold">Your member benefits</h2>
          <p className="text-text-muted mt-1 text-sm">
            What your membership entitles you to, and any claim you have made, are under{' '}
            <Link href={ROUTES.portalBenefits} className="text-brand-700 hover:underline">
              Benefits
            </Link>
            .
          </p>
        </Card>
      ) : null}
    </div>
  );
}

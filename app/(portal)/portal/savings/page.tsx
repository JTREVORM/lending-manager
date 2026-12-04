import { PiggyBank } from 'lucide-react';

import Link from 'next/link';

import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/states';
import { Money } from '@/components/ui/money';
import { PageHeader } from '@/components/ui/page-header';
import { DateValue } from '@/components/ui/data-value';
import { PortalSavingsPanel } from '@/components/savings/portal-savings-panel';
import { SavingsStatementTable } from '@/components/savings/savings-statement';
import { ROUTES } from '@/config/app';
import { guardPermission } from '@/lib/auth/guard';
import { getPortalFeatures } from '@/lib/data/portal';
import {
  getSavingsAccountForClient,
  getSavingsQualification,
  getSavingsStatement,
  listAccountWithdrawals,
  listContributionMonths,
} from '@/lib/data/savings';
import { WITHDRAWAL_STATUS_LABELS, type WithdrawalStatus } from '@/lib/domain/savings';

export const metadata = { title: 'My savings' };

/**
 * A member's own savings — Polytos Phase 3, §8.
 *
 * ## Four of §8's requirements, in one place
 *
 * Savings account balances, deposits and withdrawals, the transaction history,
 * and the statement. They belong together because they are one account seen
 * four ways, and a member who had to visit four destinations to reconcile
 * their own savings would reasonably conclude the figures disagreed.
 *
 * ## A non-member reaching this URL
 *
 * The menu does not offer this section to a customer who has no savings
 * account, but the address bar is always available and §8's scenario P3-14
 * requires that it refuse. It refuses at the **database**: the policy on
 * `savings_accounts` admits a row only to `savings:view` or to the linked
 * borrower themselves, so `getSavingsAccountForClient` returns nothing for a
 * customer who has no account and nothing at all for one asking about
 * somebody else's. The page then says there is no savings account rather than
 * erroring — and that message carries no information about whether any other
 * customer has one.
 *
 * This is the shape every membership section in this phase takes, and it is
 * the reason none of them contains a check about members.
 *
 * ## No deposit and no withdrawal control
 *
 * A member cannot pay into or draw from their own account here. Money has to
 * arrive at a counter before a record of it should exist, and a withdrawal is
 * prepared by staff, decided by somebody else and then paid — the portal
 * cannot be any of those three. §11's "the portal is for monitoring" is the
 * rule, and this page keeps it: it has no form on it at all.
 */
export default async function PortalSavingsPage() {
  await guardPermission(ROUTES.portalSavings, 'portal:view');
  const features = await getPortalFeatures();

  const account =
    features.clientId === null
      ? null
      : await getSavingsAccountForClient(features.clientId);

  if (account === null) {
    return (
      <div className="min-w-0 space-y-5">
        <PageHeader
          eyebrow="My Savings"
          icon={PiggyBank}
          back={{ href: ROUTES.portal, label: 'Dashboard' }}
          title="My savings"
        />
        <EmptyState
          icon={PiggyBank}
          title="You do not have a savings account with us"
          description="A savings account is opened when you become a member. If you would like to join, please speak to our staff."
        />
      </div>
    );
  }

  const [qualification, months, statement, withdrawals] = await Promise.all([
    getSavingsQualification(account.id),
    listContributionMonths(account.id),
    getSavingsStatement({ savingsAccountId: account.id }),
    listAccountWithdrawals(account.id),
  ]);

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader
        eyebrow="My Savings"
        icon={PiggyBank}
        back={{ href: ROUTES.portal, label: 'Dashboard' }}
        title="My savings"
        description="What you have saved with us, every deposit and withdrawal, and where you stand against the saving rule."
      />

      {/* Lifted wholesale from the single long page this phase replaced. The
          panel was already written for the member rather than for the counter,
          and re-earning its wording — particularly what it says when the
          consecutive-months rule is undecided — would have risked getting one
          sentence of it wrong. */}
      <PortalSavingsPanel
        account={account}
        qualification={qualification}
        months={months}
        /* The ten most recent movements, newest first. `savings_statement`
           returns the account in date order, so the tail is the recent end. */
        recent={[...statement].reverse().slice(0, 10)}
      />

      <section aria-labelledby="withdrawals-heading" className="min-w-0 space-y-3">
        <h2 id="withdrawals-heading" className="text-base">
          Your withdrawal requests
        </h2>

        {withdrawals.length === 0 ? (
          <Card className="min-w-0">
            <p className="text-text-muted text-sm">
              You have not asked to withdraw any savings. A withdrawal is arranged at the
              counter — please speak to our staff.
            </p>
          </Card>
        ) : (
          <ul className="min-w-0 space-y-2">
            {withdrawals.map((request) => (
              <li key={request.id}>
                <Card className="min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-text text-sm font-semibold">
                      Request <span className="font-mono">{request.requestNumber}</span>
                    </span>
                    <Badge tone={withdrawalTone(request.status)}>
                      {WITHDRAWAL_STATUS_LABELS[request.status]}
                    </Badge>
                  </div>
                  <dl className="mt-2 grid min-w-0 gap-2 sm:grid-cols-3">
                    <div className="min-w-0">
                      <dt className="text-text-muted text-xs">Amount asked for</dt>
                      <dd className="text-text text-sm tabular-nums">
                        <Money amount={request.amount} />
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-text-muted text-xs">Asked on</dt>
                      <dd className="text-text text-sm">
                        <DateValue value={request.businessDate} />
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-text-muted text-xs">
                        {request.paidAt === null ? 'Reason you gave' : 'Paid on'}
                      </dt>
                      <dd className="text-text text-sm break-words">
                        {request.paidAt === null ? (
                          request.reason
                        ) : (
                          <DateValue value={request.paidAt} />
                        )}
                      </dd>
                    </div>
                  </dl>
                  {/* Who decided the request is deliberately absent, as it is
                      everywhere else in the portal. `decidedByLabel` and
                      `requestedByLabel` are on the record this page reads and
                      neither is rendered: who handled a request is internal
                      information about the business's own people. */}
                  {request.status === 'rejected' ? (
                    <p className="text-text-muted mt-2 text-sm">
                      Please speak to our staff, who will explain and can help you apply
                      again.
                    </p>
                  ) : null}
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="savings-statement-heading" className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="savings-statement-heading" className="text-base">
            Your savings statement
          </h2>
          <p className="text-text-muted text-sm">
            Account <span className="font-mono">{account.accountNumber}</span>
          </p>
        </div>

        {/* `SavingsStatementTable`, not a portal copy of it. The staff
            statement already renders no staff attribution — it reads
            `StatementLine` and never touches `recordedByLabel` — so it is
            already a member-safe document, and the running balance on every
            row is the database's own from `savings_statement` rather than a
            sum taken here. A second renderer for the member would have been a
            second set of figures free to disagree with the first, and the one
            that drifts is the one somebody hands over the counter. */}
        <SavingsStatementTable lines={statement} accountNumber={account.accountNumber} />

        <p className="text-text-muted text-sm">
          Every deposit and withdrawal on your account, oldest first, with the balance
          after each one. The balance shown on the last row is your balance today:{' '}
          <span className="font-semibold tabular-nums">
            <Money amount={account.balance} />
          </span>
          .
        </p>
      </section>

      <Card className="min-w-0">
        <h2 className="text-text text-base font-semibold">Paying in and taking out</h2>
        <p className="text-text-muted mt-1 text-sm">
          Deposits and withdrawals are both arranged at the counter — this page shows you
          what has happened, and cannot itself move money. If a deposit you have made is
          not listed, please bring your receipt and we will check it with you. Your
          membership, and what your savings entitle you to, are under{' '}
          <Link href={ROUTES.portalMembership} className="text-brand-700 hover:underline">
            Membership
          </Link>
          .
        </p>
      </Card>
    </div>
  );
}

function withdrawalTone(
  status: WithdrawalStatus,
): 'neutral' | 'success' | 'warning' | 'info' {
  switch (status) {
    case 'paid':
    case 'approved':
      return 'success';
    case 'rejected':
      return 'warning';
    case 'pending':
      return 'info';
    default:
      return 'neutral';
  }
}

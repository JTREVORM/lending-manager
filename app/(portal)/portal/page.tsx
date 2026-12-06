import { Construction, UserCircle } from 'lucide-react';

import { Card } from '@/components/ui/card';
import { ClientStatusBadge } from '@/components/clients/client-status-badge';
import { PortalPaymentHistory } from '@/components/payments/portal-payment-history';
import { PortalLoanCard } from '@/components/portal/portal-loan-card';
import { PortalClaimsPanel } from '@/components/benefits/portal-claims-panel';
import { PortalSavingsPanel } from '@/components/savings/portal-savings-panel';
import { listPortalClaims } from '@/lib/data/benefits';
import { listClientDelinquency } from '@/lib/data/delinquency';
import { ROUTES } from '@/config/app';
import { guardPermission } from '@/lib/auth/guard';
import { getOwnClientRecord } from '@/lib/data/clients';
import { getPortalBranding } from '@/lib/data/company';
import { getPaymentChannels } from '@/lib/data/finance';
import { paymentMethodLabels } from '@/lib/domain/payment';
import { listClientPayments } from '@/lib/data/payments';
import {
  getSavingsAccountForClient,
  getSavingsQualification,
  getSavingsStatement,
  listContributionMonths,
} from '@/lib/data/savings';
import { listClientLoans } from '@/lib/data/reports';
import { signedDocumentUrl } from '@/lib/storage/documents';
import { formatRecordedDate } from '@/lib/domain/client';
import { PhoneValue } from '@/components/ui/data-value';
import { PageHeader } from '@/components/ui/page-header';

export const metadata = { title: 'My account' };

/**
 * The client portal landing page.
 *
 * As of Phase 3 a borrower whose login is linked to a client record sees that
 * record's basic details. Resolved through the identity clause in the policy on
 * `public.clients` — `profile_id = current_profile_id()` — so it returns
 * exactly one row and the row is theirs. No capability is involved, and none
 * could be: `clients:view` means "read the directory" everywhere else.
 *
 * ## What Phase 8 adds
 *
 * The agreement beside the position — amount borrowed, total interest, total to
 * repay, amount paid — and a link to a printable statement with the full
 * payment plan and every receipt. Phase 7 gave a borrower their position
 * (what is due, what was missed, what remains); what it could not tell them
 * was what they had agreed to in the first place, which is the question
 * somebody asks before they ask anything else.
 *
 * Loans still being repaid and loans finished are separated. A settled loan
 * shown among current ones invites a borrower to think they still owe
 * something on it; removed entirely, it looks as though the business has
 * forgotten they ever paid. §74.
 *
 * ## What is deliberately absent
 *
 * No National Identification Number, and that is not an oversight. The
 * policy on `client_identities` has no self-clause: the borrower already knows
 * their own number, the portal gains nothing by reproducing it, and a page that
 * never displays one cannot leak one.
 *
 * No remarks. Those are the notes staff write *about* the borrower, and the
 * policy keeps them out of reach here — asserted by a regression test rather
 * than assumed, because a note written for internal use appearing in a
 * borrower's own account would be the single worst leak this system could
 * have.
 *
 * No guarantor details either, beyond what Phase 3 already approved. A
 * guarantor's phone number and identity belong to the guarantor.
 *
 * No staff attribution anywhere: who recorded a payment is internal
 * information about the business's own people.
 *
 * A signed-in borrower with no linked client record is a normal state — staff
 * created their login before attaching it, or they are staff with no client
 * record of their own. The page handles it without an error.
 */
export default async function PortalPage() {
  const context = await guardPermission(ROUTES.portal, 'portal:view');
  const client = await getOwnClientRecord(context.profileId);

  const photoUrl = await signedDocumentUrl('clients', client?.photoPath ?? null);
  const firstName = context.fullName.split(' ')[0] ?? context.fullName;

  // Phase 6. A borrower's own payments, through the ownership clause in the
  // policy on `loan_payments` — no capability is involved and none could be:
  // `payments:view` means "read the register" everywhere else.
  //
  // Phase 7 adds the position. Phase 6 deliberately withheld a balance here,
  // because a single figure in a self-service portal reads as a settlement
  // quote. That worry is answered by showing the *position* rather than a
  // number — what was missed, what is due today, what remains, and when the
  // loan ends — which is information a borrower who is behind needs and
  // should not have to learn from a phone call.
  // `getPortalBranding`, not `getCompanyBranding`. The two differ in which
  // relation they read, and for a borrower that decides whether they read
  // anything at all: `company_settings` is behind `settings:view`, which a
  // borrower does not hold, so the staff version's query was filtered to
  // nothing on every portal load — a round trip that could only fail, a
  // spurious "row 1 is missing" warning in the log, and a timezone that came
  // from `config/defaults.ts` rather than from the business's own settings.
  //
  // `company_identity` is the view Phase 12 published for exactly this: the
  // name, locale, timezone and logo, with the registration and tax numbers
  // left out. The portal shell above already reads it, so with the
  // request-scoped memoisation on that function this costs nothing here.
  const [payments, branding, positions, loans, savingsAccount, benefitClaims, channels] =
    await Promise.all([
      client === null ? Promise.resolve([]) : listClientPayments(client.id),
      getPortalBranding(),
      client === null ? Promise.resolve([]) : listClientDelinquency(client.id),
      client === null ? Promise.resolve([]) : listClientLoans(client.id),
      // Polytos Phase 2. Through the identity clause on `clients.profile_id`,
      // so a member reads their own and nothing else — the panel contains no
      // check about members, because the policy already is one.
      client === null ? Promise.resolve(null) : getSavingsAccountForClient(client.id),
      // Polytos Phase 4. Through the same identity clause, and through the view
      // whose column list is the disclosure policy — so an assessor's note
      // cannot reach this page even if a later edit asked for every column.
      client === null ? Promise.resolve([]) : listPortalClaims(),
      // Phase 7, F17. Readable by any signed-in reader, this member included:
      // the channel names are on the face of their own payment history, and
      // the row says nothing confidential.
      getPaymentChannels(),
    ]);

  // The second round of savings reads, which need the account id from the
  // first. Sequential by necessity rather than by choice, and skipped
  // entirely for a client with no savings account — which is every borrower
  // who is not also a member.
  const [savingsQualification, savingsMonths, savingsRecent] =
    savingsAccount === null
      ? [null, [], []]
      : await Promise.all([
          getSavingsQualification(savingsAccount.id),
          listContributionMonths(savingsAccount.id),
          getSavingsStatement({ savingsAccountId: savingsAccount.id }),
        ]);

  // Matched by loan id, so a position and a contract on the same card are
  // always the same loan. One pass, not a find() per row.
  const contracts = new Map(loans.map((loan) => [loan.loanId, loan]));

  const current = positions.filter((position) => position.state !== 'cleared');
  const finished = positions.filter((position) => position.state === 'cleared');

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader
        eyebrow="My Account"
        icon={UserCircle}
        title={`Welcome, ${firstName}`}
        description="Your loans with us, and what you owe on each."
      />

      {client !== null ? (
        <Card className="min-w-0">
          <div className="flex flex-col gap-4 sm:flex-row">
            {photoUrl !== null ? (
              /* eslint-disable-next-line @next/next/no-img-element --
                 A one-minute signed URL; see components/clients/document-panel.tsx. */
              <img
                src={photoUrl}
                alt="Your photograph"
                className="border-border size-24 shrink-0 rounded-lg border object-cover"
              />
            ) : null}

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="min-w-0 text-base break-words">{client.fullName}</h2>
                <ClientStatusBadge status={client.status} />
              </div>

              <dl className="mt-3 grid min-w-0 gap-3 sm:grid-cols-2">
                <div className="min-w-0">
                  <dt className="text-text-muted text-sm">Client number</dt>
                  <dd className="font-mono break-words">{client.clientNumber}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-text-muted text-sm">Phone</dt>
                  <dd className="break-words">
                    <PhoneValue value={client.phone} />
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-text-muted text-sm">Occupation</dt>
                  <dd className="break-words">{client.occupation}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-text-muted text-sm">Location</dt>
                  <dd className="break-words">
                    {client.villageArea}, {client.district}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-text-muted text-sm">Registered</dt>
                  <dd className="break-words">
                    {formatRecordedDate(client.registeredAt)}
                  </dd>
                </div>
              </dl>

              <p className="text-text-muted mt-4 text-sm">
                If any of this is wrong, please tell our staff and they will correct it.
              </p>
            </div>
          </div>
        </Card>
      ) : null}

      {/* Savings above the loans, deliberately. A member's savings are theirs
          and are the thing they came to check; a loan is a debt and reads
          better second. A borrower who is not a member has no savings
          account, so this is absent for them rather than empty. */}
      {savingsAccount === null ? null : (
        <PortalSavingsPanel
          account={savingsAccount}
          qualification={savingsQualification}
          months={savingsMonths}
          /* The ten most recent movements, newest first. The statement
             function returns the account in date order, so the tail is the
             recent end of it. */
          recent={[...savingsRecent].reverse().slice(0, 10)}
        />
      )}

      {/* Benefit claims after savings and before loans, for the same reason
          savings come first: a claim is money the business owes the member,
          and a loan is money they owe it. Absent rather than empty for
          somebody who has never claimed. */}
      <PortalClaimsPanel
        claims={benefitClaims}
        methodLabels={paymentMethodLabels(channels)}
      />

      {client !== null && current.length > 0 ? (
        <section aria-labelledby="my-loans-heading" className="min-w-0 space-y-4">
          <h2 id="my-loans-heading" className="text-base">
            Your loans
          </h2>

          {current.map((position) => (
            <PortalLoanCard
              key={position.loanId}
              position={position}
              loan={contracts.get(position.loanId)}
            />
          ))}

          <p className="text-text-muted text-sm">
            These figures are what our records show today. If anything looks wrong, please
            speak to our staff — bring your receipts and we will check it with you.
          </p>
        </section>
      ) : null}

      {client !== null && finished.length > 0 ? (
        <section aria-labelledby="finished-loans-heading" className="min-w-0 space-y-4">
          <h2 id="finished-loans-heading" className="text-base">
            Loans you have finished paying
          </h2>

          {finished.map((position) => (
            <PortalLoanCard
              key={position.loanId}
              position={position}
              loan={contracts.get(position.loanId)}
            />
          ))}
        </section>
      ) : null}

      {client !== null && payments.length > 0 ? (
        <section aria-labelledby="my-payments-heading" className="min-w-0 space-y-3">
          <h2 id="my-payments-heading" className="text-base">
            Payments you have made
          </h2>

          <PortalPaymentHistory
            payments={payments}
            timeZone={branding.timezone}
            methodLabels={paymentMethodLabels(channels)}
          />

          <p className="text-text-muted text-sm">
            Quote the receipt number if you ever need to ask about a payment. For your
            current balance or what is due next, please speak to our staff.
          </p>
        </section>
      ) : (
        <Card>
          <div className="flex gap-3">
            <span className="bg-info-surface flex size-10 shrink-0 items-center justify-center rounded-lg">
              <Construction aria-hidden="true" className="text-info size-5" />
            </span>
            <div className="min-w-0 space-y-3">
              <div>
                <h2 className="text-base">
                  {client === null
                    ? 'Your account is not linked yet'
                    : 'No payments recorded yet'}
                </h2>
                <p className="text-text-muted mt-1 text-sm">
                  {client === null
                    ? 'Your account is set up and you can sign in. Your client record is not linked to this login yet — please speak to our staff.'
                    : 'Once you make a payment it will appear here with its receipt number. Please speak to our staff about your balance and what is due next.'}
                </p>
              </div>

              <div>
                <h3 className="text-sm font-semibold">What you will see here</h3>
                <ul className="text-text-muted mt-1.5 list-disc space-y-1 pl-5 text-sm">
                  <li>Every payment you have made, with its receipt number</li>
                  <li>How much of each payment went to interest and to principal</li>
                </ul>
              </div>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}

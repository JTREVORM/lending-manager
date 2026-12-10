import { UserCircle } from 'lucide-react';

import { ClientStatusBadge } from '@/components/clients/client-status-badge';
import { OwnDetailsForm } from '@/components/auth/own-details-form';
import { InstallCard } from '@/components/pwa/install-card';
import { Card, CardHeader } from '@/components/ui/card';
import { ActionLink, PageHeader } from '@/components/ui/page-header';
import { PhoneValue } from '@/components/ui/data-value';
import { ROUTES } from '@/config/app';
import { guardPermission } from '@/lib/auth/guard';
import { getOwnClientRecord } from '@/lib/data/clients';
import { formatClientLocation, formatRecordedDate } from '@/lib/domain/client';
import { signedDocumentUrl } from '@/lib/storage/documents';

export const metadata = { title: 'My profile' };

/**
 * The customer's own profile — Polytos Phase 3, §7 and §9.
 *
 * ## Why this is not `/account`
 *
 * `/account` lives in the `(app)` route group and so renders inside
 * `AppShell`, the **staff** frame, with `menu="staff"`. A customer opening it
 * gets a staff shell whose rail filters down to nothing: no portal menu, no
 * way back to their loans except the browser's own back button. §9 lists My
 * Profile as one of the nine portal sections and §9 also requires that
 * customer navigation stay separate from staff navigation, and one page that
 * silently swaps one shell for the other satisfies neither.
 *
 * So the portal has its own profile page, inside its own route group, under
 * the `/portal` prefix the guard already protects. `/account` is untouched and
 * still works — for staff, who are who it was written for.
 *
 * ## What it adds over `/account`, and what it drops
 *
 * It drops Role: a customer has one role, it is `client`, and naming it tells
 * them about an authorization model §2 is explicit they should not be shown.
 *
 * It adds their customer record — the client number they are asked for at the
 * counter, their address and occupation as the business holds them, and when
 * they were registered. That is the profile card that used to sit at the top
 * of `/portal`, moved to where somebody looking for it would go.
 *
 * ## No National Identification Number, and that is not an oversight
 *
 * The policy on `client_identities` has no self-clause. The customer already
 * knows their own number, the portal gains nothing by reproducing it, and a
 * page that never displays one cannot leak one.
 *
 * ## The two things a customer may change, and the two they may not
 *
 * Their name and email, through `OwnDetailsForm` and `account:update`. Their
 * phone number is how they sign in and only an administrator may move it;
 * everything on the customer record is corrected at the counter, which the
 * page says rather than offering a form that would refuse.
 */
export default async function PortalProfilePage() {
  const context = await guardPermission(`${ROUTES.portal}/profile`, 'portal:view');
  const client = await getOwnClientRecord(context.profileId);
  const photoUrl = await signedDocumentUrl('clients', client?.photoPath ?? null);

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader
        eyebrow="My Profile"
        icon={UserCircle}
        back={{ href: ROUTES.portal, label: 'Dashboard' }}
        title="My profile"
        description="Your details as we hold them, and your password."
      />

      {/* Renders nothing unless the browser has offered to install. */}
      <InstallCard />

      {client === null ? (
        <Card className="min-w-0">
          <CardHeader
            title="Your customer record"
            description="Not linked to this login yet."
          />
          <p className="text-text-muted text-sm">
            You can sign in, but your customer record has not been attached to this login.
            Please speak to our staff and they will connect it.
          </p>
        </Card>
      ) : (
        <Card className="min-w-0">
          <div className="flex flex-col gap-4 sm:flex-row">
            {photoUrl === null ? null : (
              /* eslint-disable-next-line @next/next/no-img-element --
                 A one-minute signed URL; see components/clients/document-panel.tsx. */
              <img
                src={photoUrl}
                alt="Your photograph"
                className="border-border size-24 shrink-0 rounded-lg border object-cover"
              />
            )}

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="min-w-0 text-base break-words">{client.fullName}</h2>
                <ClientStatusBadge status={client.status} />
              </div>

              <dl className="mt-3 grid min-w-0 gap-3 sm:grid-cols-2">
                <div className="min-w-0">
                  <dt className="text-text-muted text-sm">Customer number</dt>
                  <dd className="font-mono break-words">{client.clientNumber}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-text-muted text-sm">Phone (used to sign in)</dt>
                  <dd className="break-words">
                    <PhoneValue value={client.phone} />
                  </dd>
                </div>
                {/*
                  A customer carried over from the paper register may have none
                  of this on file yet. "Not on file" is the honest reading, and
                  the note below already tells them to ask staff to correct it.
                */}
                <div className="min-w-0">
                  <dt className="text-text-muted text-sm">Occupation</dt>
                  <dd className="break-words">
                    {client.occupation ?? (
                      <span className="text-text-muted">Not on file</span>
                    )}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-text-muted text-sm">Where you live</dt>
                  <dd className="break-words">
                    {formatClientLocation(client.villageArea, client.district) ?? (
                      <span className="text-text-muted">Not on file</span>
                    )}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-text-muted text-sm">Registered with us</dt>
                  <dd className="break-words">
                    {formatRecordedDate(client.registeredAt)}
                  </dd>
                </div>
              </dl>

              <p className="text-text-muted mt-4 text-sm">
                If any of this is wrong, please tell our staff and they will correct it.
                Your phone number is how you sign in, so only our staff can change it.
              </p>
            </div>
          </div>
        </Card>
      )}

      <Card className="min-w-0">
        <CardHeader title="Your details" description="You can change these yourself." />
        <OwnDetailsForm fullName={context.fullName} email={context.email} />
      </Card>

      <Card className="min-w-0">
        <CardHeader title="Password" />
        <p className="text-text-muted text-sm">
          Choose a new password at any time. Nobody at this business can see your
          password, so if you forget it our staff will issue you a temporary one and you
          will choose your own again.
        </p>
        <ActionLink href={ROUTES.changePassword} className="mt-3">
          Change password
        </ActionLink>
      </Card>
    </div>
  );
}

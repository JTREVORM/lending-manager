import { UserRound } from 'lucide-react';
import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';

import { ClientStatusPanel } from '@/components/clients/client-status-panel';
import { DocumentPanel } from '@/components/clients/document-panel';
import { NinDisclosure } from '@/components/clients/nin-disclosure';
import { ClientGuarantorPanel } from '@/components/guarantors/client-guarantor-panel';
import { Card } from '@/components/ui/card';
import { DateValue, PhoneValue } from '@/components/ui/data-value';
import { contextCan } from '@/lib/auth/context';
import {
  canManageClientStatus,
  guardClientDetail,
  readClientIdentity,
  readClientPhoto,
} from '@/lib/clients/detail-context';
import type { ClientDetailParams } from '@/lib/clients/detail-routes';
import { getClient } from '@/lib/data/clients';
import { listClientGuarantors } from '@/lib/data/guarantors';
import { SEX_LABELS } from '@/lib/domain/client';
import { getClientDocumentInfo } from '@/lib/storage/documents';

export const metadata = { title: 'Client Profile' };
const missing = 'Not provided';

function optionalDetail(value: string | null) {
  return value === null || value === '' ? missing : value;
}

export default async function ProfilePage({
  params,
}: {
  readonly params: ClientDetailParams;
}) {
  const { clientId } = await params;
  const { context, client: summary } = await guardClientDetail(clientId, 'profile');
  const canSeeNin = contextCan(context, 'clients:view_nin');
  const canSeeGuarantors = contextCan(context, 'guarantors:view');
  const [client, identity, photoUrl, guarantors] = await Promise.all([
    getClient(clientId),
    canSeeNin ? readClientIdentity(clientId) : null,
    readClientPhoto(summary.photoPath),
    canSeeGuarantors ? listClientGuarantors(clientId) : [],
  ]);
  if (!client) notFound();
  const documentPath = identity?.idDocumentPath ?? null;
  const document =
    documentPath === null ? null : await getClientDocumentInfo(documentPath);

  return (
    <div className="min-w-0 space-y-4">
      <Card className="min-w-0 space-y-4">
        <h2 className="border-border text-text flex items-center gap-2 border-b pb-3 text-xl font-bold">
          <UserRound aria-hidden="true" className="size-6" /> Personal Information
        </h2>
        <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <dl className="border-border divide-border min-w-0 divide-y rounded-xl border">
            <Detail label="Full name">{client.fullName}</Detail>
            <Detail label="Client number">{client.clientNumber}</Detail>
            <Detail label="Primary phone number">
              <PhoneValue
                value={client.phone}
                placeholder={missing}
                className="whitespace-normal"
              />
            </Detail>
            <Detail label="Alternative phone number">
              <PhoneValue
                value={client.alternativePhone}
                placeholder={missing}
                className="whitespace-normal"
              />
            </Detail>
            <Detail label="Sex">
              {client.sex === null ? missing : SEX_LABELS[client.sex]}
            </Detail>
            <Detail label="Date of birth">
              <DateValue value={client.dateOfBirth} placeholder={missing} />
            </Detail>
            <Detail label="Occupation">{optionalDetail(client.occupation)}</Detail>
            <Detail label="Business type">{optionalDetail(client.businessType)}</Detail>
            <Detail label="Village or area">{optionalDetail(client.villageArea)}</Detail>
            <Detail label="District">{optionalDetail(client.district)}</Detail>
            <Detail label="National Identification Number">
              {!canSeeNin ? (
                'Restricted'
              ) : identity?.nin ? (
                <NinDisclosure value={identity.nin} />
              ) : (
                missing
              )}
            </Detail>
            <Detail label="Registration date">
              <DateValue value={client.registeredAt} placeholder={missing} />
            </Detail>
            <Detail label="Notes">{optionalDetail(client.notes)}</Detail>
          </dl>
          <DocumentPanel
            clientId={client.id}
            clientName={client.fullName}
            photoUrl={photoUrl}
            photoPath={client.photoPath}
            documentPath={documentPath}
            document={document}
            canSeeDocument={canSeeNin}
            canReplace={contextCan(context, 'clients:documents')}
          />
        </div>
      </Card>

      {canSeeGuarantors ? (
        <section aria-labelledby="guarantors-heading" className="space-y-3">
          <h2 id="guarantors-heading" className="text-lg font-semibold">
            Guarantors
          </h2>
          <ClientGuarantorPanel
            clientId={client.id}
            links={guarantors}
            canLink={contextCan(context, 'guarantors:link')}
          />
        </section>
      ) : null}
      {canManageClientStatus(context) ? (
        <section
          id="client-status"
          aria-labelledby="status-heading"
          className="scroll-mt-4 space-y-3"
        >
          <h2 id="status-heading" className="text-lg font-semibold">
            Client status
          </h2>
          <Card>
            <ClientStatusPanel
              clientId={client.id}
              currentStatus={client.status}
              currentReason={client.statusReason}
              canBlacklist={contextCan(context, 'clients:blacklist')}
              canArchive={contextCan(context, 'clients:archive')}
            />
          </Card>
        </section>
      ) : null}
    </div>
  );
}

function Detail({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] items-baseline gap-3 px-3 py-2.5 text-sm">
      <dt className="text-text-muted">{label}</dt>
      <dd className="text-text min-w-0 font-medium [overflow-wrap:anywhere] whitespace-pre-wrap">
        {children}
      </dd>
    </div>
  );
}

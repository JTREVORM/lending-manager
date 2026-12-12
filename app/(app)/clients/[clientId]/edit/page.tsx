import { Users } from 'lucide-react';

import { notFound } from 'next/navigation';

import { ClientForm } from '@/components/clients/client-form';
import { PhotographCard } from '@/components/clients/document-panel';
import { ClientIdentityForm } from '@/components/clients/client-identity-form';
import { Card } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { ROUTES } from '@/config/app';
import { contextCan } from '@/lib/auth/context';
import { guardPermission } from '@/lib/auth/guard';
import { readClientPhoto } from '@/lib/clients/detail-context';
import { getClient, getClientIdentity } from '@/lib/data/clients';

export const metadata = { title: 'Edit client' };

/**
 * Edit a client's ordinary details.
 *
 * The identity number has its own form below, because changing it needs two
 * capabilities rather than one — `clients:view_nin` as well as
 * `clients:update`. A Secretary/Treasurer may use the form above and not the
 * one below, which is the practical shape of the rule.
 *
 * The optional photograph uses its own document permission and form.
 */
export default async function EditClientPage({
  params,
}: {
  readonly params: Promise<{ readonly clientId: string }>;
}) {
  const { clientId } = await params;
  const context = await guardPermission(
    `${ROUTES.clients}/${clientId}/edit`,
    'clients:update',
  );

  const client = await getClient(clientId);

  if (client === null) notFound();

  const canSeeNin = contextCan(context, 'clients:view_nin');
  const canEditPhoto = contextCan(context, 'clients:documents');
  const [identity, photoUrl] = await Promise.all([
    canSeeNin ? getClientIdentity(clientId) : null,
    canEditPhoto ? readClientPhoto(client.photoPath) : null,
  ]);

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader
        eyebrow="Borrower Register"
        icon={Users}
        back={{ href: `${ROUTES.clients}/${client.id}`, label: client.clientNumber }}
        title={`Edit ${client.fullName}`}
      />

      <ClientForm
        client={client}
        // The registration form's NIN field is for a new record. Here the
        // number is edited separately below, so it is omitted from the main
        // form rather than offered twice.
        canRecordNin={false}
        canUploadDocuments={false}
      />

      {canEditPhoto ? (
        <PhotographCard
          clientId={clientId}
          clientName={client.fullName}
          photoPath={client.photoPath}
          photoUrl={photoUrl}
          canReplace
        />
      ) : null}

      {canSeeNin ? (
        <section aria-labelledby="identity-heading" className="min-w-0 space-y-3">
          <h2 id="identity-heading" className="text-text text-lg font-semibold">
            Identification
          </h2>
          <Card>
            <ClientIdentityForm clientId={client.id} currentNin={identity?.nin ?? null} />
          </Card>
        </section>
      ) : null}
    </div>
  );
}

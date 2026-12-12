import 'server-only';

import { cache } from 'react';
import { notFound } from 'next/navigation';

import { guardPermission } from '@/lib/auth/guard';
import { contextCan } from '@/lib/auth/context';
import { getClientBanner, getClientIdentity } from '@/lib/data/clients';
import { uuidSchema } from '@/lib/validation/common';
import { signedDocumentUrl } from '@/lib/storage/documents';
import {
  CLIENT_DETAIL_TABS,
  clientDetailHref,
  type ClientDetailSegment,
} from './detail-routes';

const readClient = cache(async (clientId: string) => {
  if (!uuidSchema.safeParse(clientId).success) notFound();
  const client = await getClientBanner(clientId);
  if (client === null) notFound();
  return client;
});

export async function guardClientDetail(clientId: string, segment?: ClientDetailSegment) {
  const permission =
    CLIENT_DETAIL_TABS.find((tab) => tab.segment === segment)?.permission ??
    'clients:view';
  // guardPermission checks the /clients route floor and the submodule permission.
  const context = await guardPermission(clientDetailHref(clientId, segment), permission);
  const client = await readClient(clientId);
  return { context, client };
}

export const readClientIdentity = cache(getClientIdentity);

export const readClientPhoto = cache(async (path: string | null) =>
  signedDocumentUrl('clients', path),
);

export function canManageClientStatus(
  context: Awaited<ReturnType<typeof guardPermission>>,
) {
  return (
    contextCan(context, 'clients:status') ||
    contextCan(context, 'clients:blacklist') ||
    contextCan(context, 'clients:archive')
  );
}

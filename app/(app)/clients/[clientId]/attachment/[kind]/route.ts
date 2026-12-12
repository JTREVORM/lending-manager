import { NextResponse } from 'next/server';

import { contextCan } from '@/lib/auth/context';
import { guardClientDetail, readClientIdentity } from '@/lib/clients/detail-context';
import { clientDocumentName, signedDocumentUrl } from '@/lib/storage/documents';

const privateHeaders = {
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
};

export async function GET(
  request: Request,
  {
    params,
  }: {
    readonly params: Promise<{ readonly clientId: string; readonly kind: string }>;
  },
) {
  const { clientId, kind } = await params;
  const { context, client } = await guardClientDetail(clientId, 'profile');
  const unavailable = () =>
    new NextResponse('Attachment unavailable.', { status: 404, headers: privateHeaders });

  let path: string | null = null;
  if (kind === 'photo') {
    path = client.photoPath;
  } else if (kind === 'id' && contextCan(context, 'clients:view_nin')) {
    path = (await readClientIdentity(clientId))?.idDocumentPath ?? null;
  }
  if (!path) return unavailable();

  const download =
    kind === 'id' && new URL(request.url).searchParams.get('download') === '1';
  const url = await signedDocumentUrl(
    'clients',
    path,
    download ? clientDocumentName(path) : undefined,
  );
  if (!url) return unavailable();
  return NextResponse.redirect(url, { headers: privateHeaders });
}

import { NextResponse } from 'next/server';

import { ROUTES } from '@/config/app';
import { guardPermission } from '@/lib/auth/guard';
import { getLoanDocuments } from '@/lib/data/loan-application';
import { signedLoanDocumentUrl } from '@/lib/storage/loan-documents';

/**
 * Open one document filed with a loan.
 *
 * ## Why a route and not a link on the page
 *
 * A signed storage URL is a credential. Rendered into the page it would sit in
 * the HTML, in the browser's history and in anything the page is copied into,
 * and it would keep working for whoever received it. So the page carries an
 * ordinary application address, and the credential is minted here, per
 * request, for sixty seconds, and handed straight to the browser as a
 * redirect.
 *
 * ## What authorises it
 *
 * `loans:view`, and then the row itself: `getLoanDocuments` runs as the
 * caller, so a document belonging to a loan this caller may not read is not in
 * the list and the answer is the same 404 a document that does not exist gets.
 * The storage policy is asked a second time when the URL is signed. Nothing
 * here decides access; it only refuses to mint a credential for something the
 * database already refused.
 *
 * `no-store` and `no-referrer`: the redirect carries the signed URL, and
 * neither a shared cache nor the next page's `Referer` header should keep it.
 */
const privateHeaders = {
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
};

export async function GET(
  _request: Request,
  {
    params,
  }: {
    readonly params: Promise<{ readonly loanId: string; readonly documentId: string }>;
  },
) {
  const { loanId, documentId } = await params;

  await guardPermission(`${ROUTES.loans}/${loanId}`, 'loans:view');

  const unavailable = () =>
    new NextResponse('Document unavailable.', { status: 404, headers: privateHeaders });

  const document = (await getLoanDocuments(loanId)).find(
    (candidate) => candidate.id === documentId,
  );

  if (document === undefined) return unavailable();

  const url = await signedLoanDocumentUrl(document.storagePath);

  if (url === null) return unavailable();

  return NextResponse.redirect(url, { headers: privateHeaders });
}

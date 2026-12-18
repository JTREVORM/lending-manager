import { ExternalLink, ImageOff } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { LoanDocumentsPanel } from '@/components/loans/loan-documents-panel';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { ROUTES } from '@/config/app';
import { contextCan } from '@/lib/auth/context';
import { guardPermission } from '@/lib/auth/guard';
import { getClient } from '@/lib/data/clients';
import { getGuarantor } from '@/lib/data/guarantors';
import {
  getLoanApplicationProfile,
  getLoanDocuments,
  getLoanGuarantors,
} from '@/lib/data/loan-application';
import { getLoan } from '@/lib/data/loans';
import { termsAreEditable } from '@/lib/domain/loan';
import { signedDocumentUrl } from '@/lib/storage/documents';

export const metadata = { title: 'Loan documents' };

/**
 * Everything on file for this loan, in one place.
 *
 * ## Why identity sits beside the attachments
 *
 * An approver checking a file asks one question — *do we know who these
 * people are?* — and the answer was split across three screens: the
 * photograph on the client's own page, the guarantor's photograph on the
 * guarantor's page, and the payslips and licences here. So the file was never
 * reviewed as a file, and whether a guarantor had a photograph on record was
 * something a person found out by navigating away from the decision.
 *
 * ## Nothing here is a durable address
 *
 * Every photograph is rendered from a signed URL minted for this render and
 * valid for sixty seconds, and every attachment is opened through
 * `/loans/<id>/attachment/<documentId>`, which mints one per request. A
 * permanent URL is a credential: once it exists, anyone it is forwarded to can
 * read the document indefinitely, with no record and no way to revoke it.
 *
 * ## Absence is a database decision
 *
 * A reader without `clients:view_nin` is not shown the borrower's
 * identification document, and a reader the guarantor policies refuse gets no
 * guarantor card at all. Both are the policies answering, not a conditional
 * written here — which is why each absence says what it is rather than
 * rendering an empty frame.
 */
export default async function LoanDocumentsPage({
  params,
}: {
  readonly params: Promise<{ readonly loanId: string }>;
}) {
  const { loanId } = await params;
  const context = await guardPermission(
    `${ROUTES.loans}/${loanId}/documents`,
    'loans:view',
  );

  const loan = await getLoan(loanId);

  if (loan === null) notFound();

  const [documents, guarantors, profile, borrower] = await Promise.all([
    getLoanDocuments(loanId),
    getLoanGuarantors(loanId),
    getLoanApplicationProfile(loanId),
    getClient(loan.clientId),
  ]);

  const borrowerPhotoUrl = await signedDocumentUrl(
    'clients',
    borrower?.photoPath ?? null,
  );

  /*
    Each guarantor's own file.

    Read one at a time rather than joined: a guarantor is either an external
    person or an existing client, the two live in different tables with
    different policies, and a join would have to decide on this reader's behalf
    which of the two a given row is. At one to three guarantors a loan the cost
    is not worth the ambiguity.
  */
  const parties = await Promise.all(
    guarantors.map(async (guarantor) => {
      if (guarantor.guarantorId !== null) {
        const record = await getGuarantor(guarantor.guarantorId);
        return {
          key: guarantor.id,
          name: guarantor.fullName,
          role: guarantor.relationshipToClient,
          kind: 'External guarantor' as const,
          photoUrl: await signedDocumentUrl('guarantors', record?.photoPath ?? null),
          identityHref: null,
          hasIdentification: guarantor.hasIdentification,
          href:
            contextCan(context, 'guarantors:view') && guarantor.guarantorId !== null
              ? `${ROUTES.guarantors}/${guarantor.guarantorId}`
              : null,
        };
      }

      const record =
        guarantor.guarantorClientId === null
          ? null
          : await getClient(guarantor.guarantorClientId);

      return {
        key: guarantor.id,
        name: guarantor.fullName,
        role: guarantor.relationshipToClient,
        kind: 'Existing client' as const,
        photoUrl: await signedDocumentUrl('clients', record?.photoPath ?? null),
        identityHref:
          contextCan(context, 'clients:view_nin') && guarantor.guarantorClientId !== null
            ? `${ROUTES.clients}/${guarantor.guarantorClientId}/attachment/id`
            : null,
        hasIdentification: guarantor.hasIdentification,
        href:
          contextCan(context, 'clients:view') && guarantor.guarantorClientId !== null
            ? `${ROUTES.clients}/${guarantor.guarantorClientId}`
            : null,
      };
    }),
  );

  return (
    <div className="min-w-0 space-y-5">
      {/* --- Who the parties are ----------------------------------------- */}
      <section aria-labelledby="identity-heading" className="min-w-0 space-y-3">
        <h2 id="identity-heading" className="text-text text-base font-semibold">
          Identity on file
        </h2>

        <ul className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <li>
            <PartyCard
              name={borrower?.fullName ?? loan.clientName}
              role={`Borrower · ${loan.clientNumber}`}
              kind="Borrower"
              photoUrl={borrowerPhotoUrl}
              identityHref={
                contextCan(context, 'clients:view_nin')
                  ? `${ROUTES.clients}/${loan.clientId}/attachment/id`
                  : null
              }
              hasIdentification={null}
              href={
                contextCan(context, 'clients:view')
                  ? `${ROUTES.clients}/${loan.clientId}`
                  : null
              }
            />
          </li>

          {parties.map((party) => (
            <li key={party.key}>
              <PartyCard
                name={party.name}
                role={party.role}
                kind={party.kind}
                photoUrl={party.photoUrl}
                identityHref={party.identityHref}
                hasIdentification={party.hasIdentification}
                href={party.href}
              />
            </li>
          ))}
        </ul>

        {guarantors.length === 0 ? (
          <p className="text-text-muted text-sm">
            No guarantor has been recorded on this loan, so only the borrower is listed.
          </p>
        ) : null}
      </section>

      {/* --- What was filed with it -------------------------------------- */}
      <section aria-labelledby="attachments-heading" className="min-w-0 space-y-3">
        <h2 id="attachments-heading" className="text-text text-base font-semibold">
          Filed with this application
        </h2>

        <LoanDocumentsPanel
          loanId={loan.id}
          documents={documents}
          guarantors={guarantors}
          applicationProfile={profile?.applicationProfile ?? 'individual'}
          editable={termsAreEditable(loan.status)}
          canUpload={contextCan(context, 'loans:documents')}
          requiresSupportingDocuments={profile?.requiresSupportingDocuments ?? false}
        />
      </section>
    </div>
  );
}

/** One party to the loan, with whatever of their file this reader may see. */
function PartyCard({
  name,
  role,
  kind,
  photoUrl,
  identityHref,
  hasIdentification,
  href,
}: {
  readonly name: string;
  readonly role: string;
  readonly kind: string;
  readonly photoUrl: string | null;
  readonly identityHref: string | null;
  /** Null where the question does not apply, as it does not to the borrower. */
  readonly hasIdentification: boolean | null;
  readonly href: string | null;
}) {
  return (
    <Card className="flex min-w-0 gap-3">
      {photoUrl === null ? (
        <span
          aria-hidden
          className="bg-surface-sunken text-text-muted flex size-16 shrink-0 items-center justify-center rounded-lg"
        >
          <ImageOff className="size-5" />
        </span>
      ) : (
        // A signed URL valid for sixty seconds cannot be run through the
        // image optimiser, whose cache would outlive it.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={photoUrl}
          alt={`Photograph of ${name}`}
          width={64}
          height={64}
          className="border-border size-16 shrink-0 rounded-lg border object-cover"
        />
      )}

      <div className="min-w-0 space-y-1">
        <p className="text-text font-medium break-words">
          {href === null ? (
            name
          ) : (
            <Link
              href={href}
              className="underline-offset-2 hover:underline focus-visible:underline"
            >
              {name}
            </Link>
          )}
        </p>
        <p className="text-text-muted text-sm break-words">
          {kind}
          {role === '' ? '' : ` · ${role}`}
        </p>

        <div className="flex flex-wrap items-center gap-2">
          {photoUrl === null ? (
            <Badge tone="neutral">No photograph</Badge>
          ) : (
            <Badge tone="success">Photograph</Badge>
          )}

          {hasIdentification === null ? null : hasIdentification ? (
            <Badge tone="success">Identified</Badge>
          ) : (
            <Badge tone="warning">No identification</Badge>
          )}

          {identityHref === null ? null : (
            <a
              href={identityHref}
              target="_blank"
              rel="noopener noreferrer"
              className="text-accent inline-flex min-h-11 items-center gap-1 text-sm font-medium underline-offset-2 hover:underline"
            >
              <ExternalLink className="size-3.5" aria-hidden />
              ID document
              <span className="sr-only">for {name}, in a new tab</span>
            </a>
          )}
        </div>
      </div>
    </Card>
  );
}

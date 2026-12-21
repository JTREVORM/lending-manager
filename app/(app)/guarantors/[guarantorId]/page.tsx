import { HeartHandshake } from 'lucide-react';

import Link from 'next/link';
import { notFound } from 'next/navigation';

import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { GuarantorPhotoPanel } from '@/components/guarantors/guarantor-photo-panel';
import { ROUTES } from '@/config/app';
import { contextCan } from '@/lib/auth/context';
import { guardPermission } from '@/lib/auth/guard';
import {
  getGuarantor,
  getGuarantorNin,
  listGuarantorClients,
} from '@/lib/data/guarantors';
import { signedDocumentUrl } from '@/lib/storage/documents';
import {
  SEX_LABELS,
  formatCalendarDate,
  formatRecordedDate,
  maskNin,
} from '@/lib/domain/client';
import { PhoneValue } from '@/components/ui/data-value';
import { ActionLink, PageHeader } from '@/components/ui/page-header';

export const metadata = { title: 'Guarantor' };

/**
 * One guarantor's record, and the clients they stand for.
 *
 * The client list is the point of this page: it answers "how much is this
 * person already on the hook for", which is invisible if the same individual
 * has been entered three times under three client records.
 *
 * The photograph panel is the retry path for an upload that failed during
 * registration, and it is here rather than on the edit form because this is
 * where somebody looks after being told a photograph could not be saved. It is
 * rendered only for a holder of `guarantors:documents`, which is the capability
 * the storage policy and the `photo_path` column guard both enforce.
 *
 * No loan-related exposure is shown, because loans do not exist yet. When they
 * do, Phase 4 must snapshot the guarantor details it relied on rather than
 * reading through to this record — otherwise a guarantor changing their phone
 * number in 2027 would rewrite what the business will claim it was told in
 * 2026.
 */
export default async function GuarantorDetailPage({
  params,
}: {
  readonly params: Promise<{ readonly guarantorId: string }>;
}) {
  const { guarantorId } = await params;
  const context = await guardPermission(
    `${ROUTES.guarantors}/${guarantorId}`,
    'guarantors:view',
  );

  const guarantor = await getGuarantor(guarantorId);

  if (guarantor === null) notFound();

  const canSeeNin = contextCan(context, 'guarantors:view_nin');

  const [nin, clients, photoUrl] = await Promise.all([
    canSeeNin ? getGuarantorNin(guarantorId) : Promise.resolve(null),
    listGuarantorClients(guarantorId),
    signedDocumentUrl('guarantors', guarantor.photoPath),
  ]);

  const active = clients.filter((link) => link.active);
  const previous = clients.filter((link) => !link.active);

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader
        eyebrow="Loan Security"
        icon={HeartHandshake}
        back={{ href: ROUTES.guarantors, label: 'Guarantors' }}
        title={guarantor.fullName}
        secondaryActions={
          contextCan(context, 'guarantors:update') ? (
            <ActionLink
              href={`${ROUTES.guarantors}/${guarantor.id}/edit`}
              variant="secondary"
            >
              Edit
            </ActionLink>
          ) : null
        }
      />

      <section aria-labelledby="guarantor-profile" className="min-w-0 space-y-3">
        <h2 id="guarantor-profile" className="text-text text-lg font-semibold">
          Profile
        </h2>

        <Card>
          <div className="flex flex-col gap-4 sm:flex-row">
            {photoUrl !== null ? (
              /* eslint-disable-next-line @next/next/no-img-element --
                 A one-minute signed URL; see components/clients/document-panel.tsx. */
              <img
                src={photoUrl}
                alt="Guarantor photograph"
                className="border-border h-32 w-32 shrink-0 rounded-lg border object-cover"
              />
            ) : null}

            <dl className="grid min-w-0 flex-1 gap-4 sm:grid-cols-2">
              <Detail label="Phone">
                <PhoneValue value={guarantor.phone} />
              </Detail>
              {/*
                The date of birth is stated whether or not there is one, which
                is what sets it apart from the five below.

                Those were retired by `20261219000100` and no rule reads any of
                them, so a blank is nothing and is left out. A blank date of
                birth is not nothing: since `20261221000100` an approval is
                refused for a guarantor whose age the business cannot confirm,
                so the register has to say so on the record itself, in the same
                words the loan workbench uses. A Manager reading the register
                should not have to open a loan to find out.
              */}
              <Detail label="Date of birth">
                {guarantor.dateOfBirth === null
                  ? 'Not recorded — approval will be refused'
                  : formatCalendarDate(guarantor.dateOfBirth)}
              </Detail>
              {/*
                Registration asks five questions. The rest are shown where an
                older record answered them and left out where it did not,
                rather than printed as a row of dashes.
              */}
              {guarantor.alternativePhone === null ? null : (
                <Detail label="Alternative phone">
                  <PhoneValue value={guarantor.alternativePhone} />
                </Detail>
              )}
              {guarantor.sex === null ? null : (
                <Detail label="Sex">{SEX_LABELS[guarantor.sex]}</Detail>
              )}
              {guarantor.occupation === null ? null : (
                <Detail label="Occupation">{guarantor.occupation}</Detail>
              )}
              <Detail label="Location">
                {guarantor.location}
                {guarantor.district === null ? '' : `, ${guarantor.district}`}
              </Detail>
              <Detail label="Registered">
                {formatRecordedDate(guarantor.createdAt)}
              </Detail>
              <Detail label="National Identification Number">
                {!canSeeNin ? (
                  <span className="text-text-muted">Restricted.</span>
                ) : nin === null ? (
                  '—'
                ) : (
                  <details className="min-w-0">
                    <summary className="text-text min-h-11 cursor-pointer font-mono">
                      {maskNin(nin)}
                      <span className="text-accent ml-2 font-sans text-sm">Show</span>
                    </summary>
                    <span className="text-text font-mono break-all">{nin}</span>
                  </details>
                )}
              </Detail>
            </dl>
          </div>
        </Card>
      </section>

      {contextCan(context, 'guarantors:documents') ? (
        <section aria-labelledby="guarantor-photograph" className="min-w-0 space-y-3">
          <h2 id="guarantor-photograph" className="text-text text-lg font-semibold">
            Photograph
          </h2>

          <GuarantorPhotoPanel
            guarantorId={guarantor.id}
            guarantorName={guarantor.fullName}
            hasPhoto={guarantor.photoPath !== null}
          />
        </section>
      ) : null}

      <section aria-labelledby="guarantor-clients" className="min-w-0 space-y-3">
        <h2 id="guarantor-clients" className="text-text text-lg font-semibold">
          Clients guaranteed
        </h2>

        {active.length === 0 ? (
          <Card>
            <p className="text-text-muted">
              This guarantor does not currently stand for any client.
            </p>
          </Card>
        ) : (
          <ul className="space-y-3">
            {active.map((link) => (
              <li
                key={link.linkId}
                className="border-border bg-surface min-w-0 rounded-lg border p-4"
              >
                <Link
                  href={`${ROUTES.clients}/${link.clientId}`}
                  className="text-accent focus-visible:outline-accent font-medium break-words underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
                >
                  {link.fullName}
                </Link>
                <p className="text-text-muted font-mono text-sm">{link.clientNumber}</p>
                <p className="text-text-muted text-sm break-words">
                  {link.relationshipToClient} · attached{' '}
                  {formatRecordedDate(link.createdAt)}
                </p>
              </li>
            ))}
          </ul>
        )}

        {previous.length > 0 ? (
          <details className="border-border bg-surface rounded-lg border p-4">
            <summary className="text-text min-h-11 cursor-pointer text-sm font-medium">
              Previously guaranteed ({String(previous.length)})
            </summary>
            <ul className="mt-3 space-y-2">
              {previous.map((link) => (
                <li key={link.linkId} className="min-w-0 text-sm">
                  <span className="text-text-muted break-words">
                    {link.fullName} ({link.clientNumber})
                  </span>{' '}
                  <Badge tone="neutral">Detached</Badge>
                  {link.detachedReason !== null ? (
                    <p className="text-text-muted break-words">
                      Reason: {link.detachedReason}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>
    </div>
  );
}

function Detail({
  label,
  children,
}: {
  readonly label: string;
  readonly children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-text-muted text-sm">{label}</dt>
      <dd className="text-text mt-0.5 break-words">{children}</dd>
    </div>
  );
}

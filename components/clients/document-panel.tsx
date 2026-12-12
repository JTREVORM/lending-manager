import { Camera, Download, Eye, FileText } from 'lucide-react';

import { AttachmentActions } from '@/components/clients/attachment-actions';
import { ClientPortrait } from '@/components/clients/client-portrait';
import { Card } from '@/components/ui/card';
import { clientDetailHref } from '@/lib/clients/detail-routes';

interface DocumentInfo {
  readonly name: string;
  readonly size: number | null;
}

const linkClass =
  'text-accent hover:bg-surface-hover inline-flex min-h-11 min-w-11 items-center justify-center rounded-md';

export function DocumentPanel({
  clientId,
  clientName,
  photoUrl,
  photoPath,
  documentPath,
  document,
  canSeeDocument,
  canReplace,
}: {
  readonly clientId: string;
  readonly clientName: string;
  readonly photoUrl: string | null;
  readonly photoPath: string | null;
  readonly documentPath: string | null;
  readonly document: DocumentInfo | null;
  readonly canSeeDocument: boolean;
  readonly canReplace: boolean;
}) {
  const documentHref = `${clientDetailHref(clientId)}/attachment/id`;
  return (
    <div className="grid min-w-0 gap-4">
      <PhotographCard
        clientId={clientId}
        clientName={clientName}
        photoUrl={photoUrl}
        photoPath={photoPath}
        canReplace={canReplace}
      />
      <Card className="min-w-0 space-y-3">
        <h3 className="flex items-center gap-2 font-semibold">
          <FileText aria-hidden="true" className="size-5 shrink-0" /> Identification
          Document
        </h3>
        {!canSeeDocument ? (
          <p className="text-text-muted text-sm">
            Identification document access is restricted.
          </p>
        ) : (
          <>
            {documentPath ? (
              <div className="border-border flex min-w-0 flex-wrap items-center gap-x-1 rounded-lg border px-2 py-1">
                <div className="min-w-0 flex-1 px-1 text-sm [overflow-wrap:anywhere]">
                  <p className="font-semibold">
                    {document?.name ?? 'Identification document'}
                  </p>
                  {typeof document?.size === 'number' ? (
                    <p className="text-text-muted text-xs">{formatSize(document.size)}</p>
                  ) : null}
                </div>
                <a
                  href={documentHref}
                  className={linkClass}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="View identification document (opens in a new tab)"
                >
                  <Eye aria-hidden="true" className="size-4" />
                </a>
                <a
                  href={`${documentHref}?download=1`}
                  className={linkClass}
                  aria-label="Download identification document"
                >
                  <Download aria-hidden="true" className="size-4" />
                </a>
              </div>
            ) : (
              <p className="text-text-muted text-sm">No document on record.</p>
            )}
            {canReplace ? (
              <AttachmentActions clientId={clientId} kind="id" path={documentPath} />
            ) : null}
          </>
        )}
      </Card>
    </div>
  );
}

export function PhotographCard({
  clientId,
  clientName,
  photoUrl,
  photoPath,
  canReplace,
}: {
  readonly clientId: string;
  readonly clientName: string;
  readonly photoUrl: string | null;
  readonly photoPath: string | null;
  readonly canReplace: boolean;
}) {
  return (
    <Card className="min-w-0 space-y-3">
      <h3 className="flex items-center gap-2 font-semibold">
        <Camera aria-hidden="true" className="size-5 shrink-0" /> Photograph
      </h3>
      {photoPath ? (
        <a
          href={`${clientDetailHref(clientId)}/attachment/photo`}
          target="_blank"
          rel="noreferrer"
          aria-label="View enlarged photograph (opens in a new tab)"
          className="mx-auto block w-fit rounded-xl"
        >
          <ClientPortrait
            name={clientName}
            url={photoUrl}
            className="border-border size-40 overflow-hidden rounded-xl border"
          />
        </a>
      ) : (
        <>
          <ClientPortrait
            name={clientName}
            url={null}
            className="mx-auto size-32 overflow-hidden rounded-xl"
          />
          <p className="text-text-muted text-center text-sm">No photograph on record.</p>
        </>
      )}
      {canReplace ? (
        <AttachmentActions clientId={clientId} kind="photo" path={photoPath} />
      ) : null}
    </Card>
  );
}

function formatSize(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : bytes >= 1024
      ? `${Math.ceil(bytes / 1024)} KB`
      : `${bytes} bytes`;
}

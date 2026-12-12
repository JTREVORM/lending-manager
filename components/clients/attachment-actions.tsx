'use client';

import { Trash2, Upload } from 'lucide-react';
import { useActionState, useRef, useState, type FormEvent } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
  detachClientDocumentAction,
  replaceClientDocumentAction,
} from '@/lib/clients/actions';
import {
  ALLOWED_DOCUMENT_MIME_TYPES,
  ALLOWED_PHOTO_MIME_TYPES,
  MAX_UPLOAD_BYTES,
} from '@/lib/storage/file-limits';
import type { ActionResult } from '@/lib/auth/actions';

export function AttachmentActions({
  clientId,
  kind,
  path,
}: {
  readonly clientId: string;
  readonly kind: 'photo' | 'id';
  readonly path: string | null;
}) {
  const [active, setActive] = useState<'upload' | 'remove' | null>(null);
  const [uploadState, upload, uploading] = useActionState<
    ActionResult | undefined,
    FormData
  >(async (previous, data) => {
    const result = await replaceClientDocumentAction(previous, data);
    if (result.ok) setActive(null);
    return result;
  }, undefined);
  const [removeState, remove, removing] = useActionState<
    ActionResult | undefined,
    FormData
  >(async (previous, data) => {
    const result = await detachClientDocumentAction(previous, data);
    if (result.ok) setActive(null);
    return result;
  }, undefined);
  const [validation, setValidation] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const photo = kind === 'photo';
  const accept: readonly string[] = photo
    ? ALLOWED_PHOTO_MIME_TYPES
    : ALLOWED_DOCUMENT_MIME_TYPES;
  const label = photo
    ? path
      ? 'Change Photo'
      : 'Upload Photo'
    : path
      ? 'Replace Document'
      : 'Add Document';
  const removeLabel = photo ? 'Remove Photo' : 'Remove Document';

  function validateUpload(event: FormEvent<HTMLFormElement>) {
    const file = input.current?.files?.[0];
    if (
      file &&
      file.size > 0 &&
      file.size <= MAX_UPLOAD_BYTES &&
      accept.includes(file.type)
    ) {
      setValidation('');
      return;
    }
    event.preventDefault();
    const typeError = photo ? 'Upload a photograph.' : 'Upload a photograph or a PDF.';
    setValidation(
      file && !accept.includes(file.type)
        ? `${typeError} Choose the file again.`
        : 'Choose the file again. The upload limit is 5 MB.',
    );
    if (input.current) input.current.value = '';
  }

  return (
    <div className="space-y-2">
      {uploadState?.ok && uploadState.message ? (
        <Alert tone="success">{uploadState.message}</Alert>
      ) : null}
      {removeState?.ok && removeState.message ? (
        <Alert tone="success">{removeState.message}</Alert>
      ) : null}
      <div className="flex flex-wrap justify-center gap-2">
        <Button
          onClick={() => {
            setValidation('');
            setActive('upload');
          }}
        >
          <Upload aria-hidden="true" /> {label}
        </Button>
        {path ? (
          <Button variant="secondary" onClick={() => setActive('remove')}>
            <Trash2 aria-hidden="true" /> {removeLabel}
          </Button>
        ) : null}
      </div>
      {active === 'upload' ? (
        <Dialog
          title={label}
          onClose={() => {
            if (!uploading) setActive(null);
          }}
        >
          <form action={upload} onSubmit={validateUpload} className="space-y-3">
            <input type="hidden" name="clientId" value={clientId} />
            <input type="hidden" name="kind" value={kind} />
            <Label htmlFor={`client-${kind}-file`}>Choose file</Label>
            <input
              ref={input}
              id={`client-${kind}-file`}
              type="file"
              name="file"
              accept={accept.join(',')}
              required
              className="border-border bg-surface block w-full min-w-0 rounded-md border p-2 text-sm"
            />
            <p className="text-text-muted text-sm">
              {photo ? 'JPEG, PNG, WebP or HEIC' : 'PDF, JPEG, PNG, WebP or HEIC'} · Max 5
              MB
            </p>
            {validation ? (
              <Alert tone="danger">{validation}</Alert>
            ) : uploadState && !uploadState.ok ? (
              <Alert tone="danger">{uploadState.message} Choose the file again.</Alert>
            ) : null}
            <Button type="submit" loading={uploading}>
              {uploading ? 'Uploading…' : 'Upload'}
            </Button>
          </form>
        </Dialog>
      ) : null}
      {active === 'remove' && path ? (
        <Dialog
          title={removeLabel}
          onClose={() => {
            if (!removing) setActive(null);
          }}
        >
          <form action={remove} className="space-y-3">
            <input type="hidden" name="clientId" value={clientId} />
            <input type="hidden" name="kind" value={kind} />
            <input type="hidden" name="path" value={path} />
            <p className="text-text-muted text-sm">
              Remove this attachment from the client record? The stored file is retained
              for audit purposes.
            </p>
            {removeState && !removeState.ok ? (
              <Alert tone="danger">{removeState.message}</Alert>
            ) : null}
            <Button type="submit" variant="danger" loading={removing}>
              {removing ? 'Removing…' : removeLabel}
            </Button>
          </form>
        </Dialog>
      ) : null}
    </div>
  );
}

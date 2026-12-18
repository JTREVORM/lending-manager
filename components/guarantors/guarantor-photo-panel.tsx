'use client';

import { Camera, Upload } from 'lucide-react';
import { useActionState, useRef, useState, type FormEvent } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { replaceGuarantorPhotoAction } from '@/lib/guarantors/actions';
import { ALLOWED_PHOTO_MIME_TYPES, MAX_UPLOAD_BYTES } from '@/lib/storage/file-limits';
import type { ActionResult } from '@/lib/auth/actions';

/**
 * Add or replace a guarantor's photograph, on a record that already exists.
 *
 * ## Why this is on the guarantor's own page
 *
 * Because that is where somebody looks after being told a photograph did not
 * save. Before this existed the only control in the whole application that
 * mentioned a guarantor photograph was the registration form, so "try again"
 * meant "register them again" — and in production, on 17 December, it did.
 *
 * Shown only to a holder of `guarantors:documents`. That is the same capability
 * the storage policy and the column guard on `guarantors.photo_path` enforce,
 * so what is on screen and what the database will accept are the same thing.
 * A Secretary/Treasurer sees the photograph and no upload control, which is the
 * truth of what they may do.
 */
export function GuarantorPhotoPanel({
  guarantorId,
  guarantorName,
  hasPhoto,
}: {
  readonly guarantorId: string;
  readonly guarantorName: string;
  readonly hasPhoto: boolean;
}) {
  // `validation` is what this component refused locally; `state.message` is
  // what the server said. Only one of the two is ever shown, and a fresh
  // submission clears the local one before the action runs.
  const [validation, setValidation] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const [state, submit, pending] = useActionState<ActionResult | undefined, FormData>(
    replaceGuarantorPhotoAction,
    undefined,
  );

  // Checked here as well as on the server, so an obviously wrong file is
  // refused before it is carried across the network. The server check is the
  // one that counts: this one is a courtesy on a phone connection.
  function validateUpload(event: FormEvent<HTMLFormElement>) {
    const file = input.current?.files?.[0];

    if (
      file &&
      file.size > 0 &&
      file.size <= MAX_UPLOAD_BYTES &&
      (ALLOWED_PHOTO_MIME_TYPES as readonly string[]).includes(file.type)
    ) {
      setValidation('');
      return;
    }

    event.preventDefault();
    setValidation(
      file && !(ALLOWED_PHOTO_MIME_TYPES as readonly string[]).includes(file.type)
        ? 'Upload a photograph. JPEG, PNG, WebP and HEIC are accepted. Choose the file again.'
        : 'Choose the file again. The upload limit is 5 MB.',
    );

    if (input.current) input.current.value = '';
  }

  return (
    <Card className="min-w-0 space-y-3">
      <h3 className="flex items-center gap-2 font-semibold">
        <Camera aria-hidden="true" className="size-5 shrink-0" /> Photograph
      </h3>

      <p className="text-text-muted text-sm">
        {hasPhoto
          ? `A photograph is on file for ${guarantorName}. Uploading another replaces it on the record; the previous file is retained for audit purposes.`
          : `No photograph is on file for ${guarantorName}. One can be added at any time — a guarantor registered without one is a complete record, not a failed one.`}
      </p>

      <form action={submit} onSubmit={validateUpload} className="space-y-3">
        <input type="hidden" name="guarantorId" value={guarantorId} />

        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="guarantor-photo-upload">Choose file</Label>
          <input
            ref={input}
            id="guarantor-photo-upload"
            name="photo"
            type="file"
            accept={ALLOWED_PHOTO_MIME_TYPES.join(',')}
            capture="environment"
            required
            className="border-border bg-surface text-text file:bg-surface-raised file:text-text focus-visible:outline-accent block w-full min-w-0 rounded-lg border p-2 text-sm file:mr-3 file:rounded-md file:border-0 file:px-3 file:py-2 file:text-sm focus-visible:outline-2 focus-visible:outline-offset-2"
          />
          <p className="text-text-muted text-sm">JPEG, PNG, WebP or HEIC · up to 5 MB.</p>
        </div>

        {validation ? (
          <Alert tone="danger">{validation}</Alert>
        ) : state?.message !== undefined ? (
          <Alert tone={state.ok ? 'success' : 'danger'}>{state.message}</Alert>
        ) : null}

        <Button type="submit" loading={pending} className="sm:w-auto">
          <Upload aria-hidden="true" />
          {pending ? 'Uploading…' : hasPhoto ? 'Replace photograph' : 'Upload photograph'}
        </Button>
      </form>
    </Card>
  );
}

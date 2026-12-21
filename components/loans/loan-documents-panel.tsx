'use client';

import { ExternalLink } from 'lucide-react';
import { useActionState, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { ROUTES } from '@/config/app';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { useFormValues } from '@/components/ui/form-values';
import { Label } from '@/components/ui/label';
import { SelectField } from '@/components/clients/select-field';
import {
  removeLoanDocumentAction,
  uploadLoanDocumentAction,
} from '@/lib/loans/application-actions';
import {
  GUARANTOR_DOCUMENT_KINDS,
  LOAN_DOCUMENT_LABELS,
  isGuarantorDocumentKind,
  type LoanDocumentKind,
} from '@/lib/validation/loan-application';
import { formatRecordedDate } from '@/lib/domain/client';
import type { LoanDocument, LoanGuarantor } from '@/lib/data/loan-application';
import type { ActionResult } from '@/lib/auth/actions';

/**
 * The evidence filed with an application.
 *
 * ## No preview, and no link that outlives the page
 *
 * Each document is listed by kind, label and size. Opening one is a separate
 * act that mints a sixty-second signed URL server-side, because a permanent
 * URL is a credential: once it exists, anyone it is forwarded to can read the
 * document indefinitely, with no record and no way to revoke it.
 *
 * ## Which kinds are offered depends on the product
 *
 * A salary product offers a payslip and an employment letter; a business
 * product a trading licence, a bank statement and photographs. Offering all
 * nine everywhere would be a select somebody has to read to the end of to
 * find the two that apply.
 */
export function LoanDocumentsPanel({
  loanId,
  documents,
  guarantors,
  applicationProfile,
  editable,
  canUpload,
  requiresSupportingDocuments,
}: {
  readonly loanId: string;
  readonly documents: readonly LoanDocument[];
  readonly guarantors: readonly LoanGuarantor[];
  readonly applicationProfile: string;
  /**
   * May the documents on this application still be changed? Draft only, which
   * is what `loan_documents_guard` enforces: once an application has been
   * submitted its documents are what the approver is being asked to decide
   * on, the same discipline that freezes its guarantors and its terms.
   */
  readonly editable: boolean;
  readonly canUpload: boolean;
  readonly requiresSupportingDocuments: boolean;
}) {
  const offered = kindsFor(applicationProfile, guarantors.length > 0);

  /*
    What the rule actually counts.

    This panel used to test `documents.length`, which counts a guarantor's
    photograph as though it answered a requirement made of the borrower — so a
    loan carrying nothing but guarantor paperwork showed no warning here and
    was then refused at submission and at approval. The database counts
    documents belonging to the **application**, and so does this: one screen
    and one rule, which is the whole point of migration `20261221000100`.

    `loan_documents_guarantor_kinds` makes the column and the kind exactly
    equivalent in the database, so testing the column agrees with it by
    construction rather than by resemblance.
  */
  const applicationDocuments = documents.filter(
    (document) => document.loanGuarantorId === null,
  );

  return (
    <div className="min-w-0 space-y-4">
      {requiresSupportingDocuments && applicationDocuments.length === 0 ? (
        <Alert tone="warning">
          <p className="font-medium">
            This product requires a supporting document and none is filed.
          </p>
          <p className="mt-1">
            {editable
              ? 'Attach one before submitting — the borrower’s National ID is the usual one. Submission is refused without it, so this is the moment to do it.'
              : 'A submitted application’s documents cannot be changed. Return it to draft, attach one — the borrower’s National ID is the usual one — and submit it again; nothing entered on it is lost.'}
            {documents.length > 0
              ? ' The documents below belong to a guarantor, which is asked for separately and does not answer this.'
              : ''}
          </p>
        </Alert>
      ) : null}

      {documents.length === 0 ? (
        <Card>
          <p className="text-text-muted">No documents have been filed yet.</p>
        </Card>
      ) : (
        <ul className="min-w-0 space-y-2">
          {documents.map((document) => (
            <li key={document.id}>
              <DocumentRow
                loanId={loanId}
                doc={document}
                guarantors={guarantors}
                editable={editable && canUpload}
              />
            </li>
          ))}
        </ul>
      )}

      {editable && canUpload ? (
        <UploadForm loanId={loanId} kinds={offered} guarantors={guarantors} />
      ) : null}
    </div>
  );
}

/** Which kinds make sense for this product, in the order a person would file them. */
function kindsFor(
  applicationProfile: string,
  hasGuarantors: boolean,
): readonly LoanDocumentKind[] {
  const base: LoanDocumentKind[] = [];

  if (applicationProfile === 'salary') {
    base.push('payslip', 'employment_letter');
  }

  if (applicationProfile === 'business') {
    base.push('trading_licence', 'bank_statement', 'business_photo');
  }

  base.push('supporting');

  if (hasGuarantors) {
    base.push(...GUARANTOR_DOCUMENT_KINDS);
  }

  // Deduplicated in declaration order, so a product that somehow names two
  // profiles does not offer the same kind twice.
  return [...new Set(base)];
}

/**
 * One filed document.
 *
 * The prop is `doc` rather than `document`, which would shadow the DOM global
 * inside a client component — legal, and exactly the kind of shadowing that
 * makes a later `document.getElementById` read as a type error nobody
 * expects.
 */
function DocumentRow({
  loanId,
  doc,
  guarantors,
  editable,
}: {
  readonly loanId: string;
  readonly doc: LoanDocument;
  readonly guarantors: readonly LoanGuarantor[];
  readonly editable: boolean;
}) {
  const [state, formAction, pending] = useActionState<ActionResult | undefined, FormData>(
    removeLoanDocumentAction,
    undefined,
  );

  const owner =
    doc.loanGuarantorId === null
      ? null
      : (guarantors.find((guarantor) => guarantor.id === doc.loanGuarantorId) ?? null);

  return (
    <div className="border-border bg-surface min-w-0 rounded-lg border p-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-text font-medium break-words">
            {LOAN_DOCUMENT_LABELS[doc.kind]}
          </p>
          <p className="text-text-muted text-sm break-words">
            {doc.label ?? 'No description'}
            {owner === null ? '' : ` · ${owner.fullName}`}
          </p>
          <p className="text-text-muted text-sm">
            {formatBytes(doc.byteSize)} · filed {formatRecordedDate(doc.createdAt)}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Badge tone="neutral">
            {doc.contentType === 'application/pdf' ? 'PDF' : 'Image'}
          </Badge>
          {/*
            An ordinary application address, not the signed storage URL. The
            route mints a sixty-second credential per request and redirects to
            it, so nothing durable is ever written into this page. `noopener`
            and `noreferrer` keep the opened tab from reaching back into this
            one and from carrying this address with it.
          */}
          <a
            href={`${ROUTES.loans}/${loanId}/attachment/${doc.id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="border-border text-text focus-visible:outline-accent inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <ExternalLink className="size-4" aria-hidden />
            Open
            {/* Names the kind so a list of "Open" links is distinguishable,
                without repeating the description beside it — which would read
                twice to a screen reader and once to everybody else. */}
            <span className="sr-only">
              {LOAN_DOCUMENT_LABELS[doc.kind]}, in a new tab
            </span>
          </a>
        </div>
      </div>

      {state?.message !== undefined ? (
        <Alert tone={state.ok ? 'success' : 'danger'} className="mt-2">
          {state.message}
        </Alert>
      ) : null}

      {editable ? (
        <form action={formAction} className="mt-2">
          <input type="hidden" name="loanId" value={loanId} />
          <input type="hidden" name="documentId" value={doc.id} />
          <button
            type="submit"
            disabled={pending}
            className="text-danger focus-visible:outline-accent min-h-11 text-sm font-medium underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50"
          >
            {pending ? 'Removing…' : 'Remove'}
          </button>
        </form>
      ) : null}
    </div>
  );
}

function UploadForm({
  loanId,
  kinds,
  guarantors,
}: {
  readonly loanId: string;
  readonly kinds: readonly LoanDocumentKind[];
  readonly guarantors: readonly LoanGuarantor[];
}) {
  const [state, formAction, pending] = useActionState<ActionResult | undefined, FormData>(
    uploadLoanDocumentAction,
    undefined,
  );

  const [kind, setKind] = useState<string>(kinds[0] ?? 'supporting');

  /**
   * Polytos Phase 4, Decision B's second list, entry 12.
   *
   * What it is, whose it is and what it is called were all discarded on a
   * refusal — so an officer told the file was too large re-chose the kind, the
   * guarantor and the description as well as the file.
   *
   * **The file itself cannot be restored, and nothing here pretends
   * otherwise.** No browser lets a page refill a file input; that is a
   * security property, not a gap. Phase 3 met the same wall on
   * `client-document-panel.tsx` and settled it the same way — entry 14 of this
   * list — by keeping everything that *can* be kept and saying plainly that
   * the file must be chosen again. The note below the input says so only when
   * a submission has actually been refused, because saying it unprompted would
   * be noise on the common path.
   */
  const { values, set, formRef } = useFormValues(
    {
      // `string`, not the document-kind union: the hook stores what the
      // select posts, and a `<select>` posts a string.
      kind: String(kinds[0] ?? 'supporting'),
      loanGuarantorId: '',
      label: '',
    },
    state,
  );

  const needsGuarantor = isGuarantorDocumentKind(kind as LoanDocumentKind);
  const refused = state !== undefined && !state.ok;

  return (
    <Card className="min-w-0 space-y-3">
      <h3 className="text-text font-medium">File a document</h3>

      <form ref={formRef} action={formAction} className="min-w-0 space-y-4" noValidate>
        <input type="hidden" name="loanId" value={loanId} />

        {state?.message !== undefined ? (
          <Alert tone={state.ok ? 'success' : 'danger'}>{state.message}</Alert>
        ) : null}

        <div className="grid min-w-0 gap-4 sm:grid-cols-2">
          <SelectField
            label="What is it"
            name="kind"
            required
            defaultValue={kind}
            options={kinds.map((value) => ({
              value,
              label: LOAN_DOCUMENT_LABELS[value],
            }))}
            error={state?.fieldErrors?.kind?.[0]}
            onValueChange={(value) => {
              set('kind', value);
              setKind(value);
            }}
          />

          {needsGuarantor ? (
            <SelectField
              label="Whose"
              name="loanGuarantorId"
              required
              options={[
                { value: '', label: 'Select a guarantor…' },
                ...guarantors.map((guarantor) => ({
                  value: guarantor.id,
                  label: guarantor.fullName,
                })),
              ]}
              error={state?.fieldErrors?.loanGuarantorId?.[0]}
              onValueChange={(value) => {
                set('loanGuarantorId', value);
              }}
            />
          ) : null}

          <Field
            label="Description"
            name="label"
            hint="Optional. What this is, in a few words."
            error={state?.fieldErrors?.label?.[0]}
            value={values.label}
            onChange={(event) => {
              set('label', event.target.value);
            }}
          />

          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="loan-document-file" required>
              File
            </Label>
            <input
              id="loan-document-file"
              type="file"
              name="file"
              required
              accept="image/jpeg,image/png,image/webp,image/heic,application/pdf"
              className="border-border bg-surface text-text focus-visible:outline-accent file:bg-surface-sunken w-full rounded-lg border p-2.5 text-base file:mr-3 file:rounded file:border-0 file:px-3 file:py-1.5 file:text-sm focus-visible:outline-2 focus-visible:outline-offset-2"
            />
            <p className="text-text-muted text-sm">
              A photograph or a PDF, up to 5 MB. The file is checked against its declared
              type.
              {refused ? (
                <>
                  {' '}
                  <strong className="text-text">
                    The file has to be chosen again — a browser will not let a page refill
                    a file input. Everything else you entered has been kept.
                  </strong>
                </>
              ) : null}
            </p>
          </div>
        </div>

        <Button type="submit" disabled={pending} className="sm:w-auto">
          {pending ? 'Uploading…' : 'File this document'}
        </Button>
      </form>
    </Card>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} B`;
  if (bytes < 1024 * 1024) return `${String(Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

'use client';

/**
 * Two records, one borrower.
 *
 * ## What the screen is for
 *
 * A borrower entered twice has their loans, their payments and their history
 * split across two files. Every figure about them is then wrong in both
 * directions: neither file shows what they owe, the duplicate-check that
 * should have caught it at the counter reports nothing, and a second loan can
 * be written to somebody who already has one.
 *
 * `merge_client_records` puts them back together: every loan, payment,
 * identity record, document, remark and guarantor link moves onto the record
 * that is kept, and the other is archived — kept, readable, and marked as
 * merged, because a client number that vanished would orphan every piece of
 * paper that quotes it.
 *
 * ## Why the Owner chooses which record survives
 *
 * The surviving client number is what the borrower is known by from then on,
 * and what every future receipt carries. A screen that chose for them — the
 * older record, say, or the one with more loans — would make that a matter of
 * luck. So both are shown with what each holds, and the choice is explicit.
 *
 * ## What this screen cannot fix, and says so
 *
 * The merge refuses two records that carry *different* national
 * identification numbers, and a merged record cannot be edited afterwards. So
 * where the two files disagree about who this is, the identity has to be put
 * right first, on the records themselves. Telling somebody that here beats
 * letting them meet it as a refusal.
 */

import { useActionState, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { ReportEmpty } from '@/components/reports/report-empty';
import { RowLink } from '@/components/ui/row-link';
import { ROUTES } from '@/config/app';
import {
  mergeClientRecordsAction,
  type CorrectionActionResult,
} from '@/lib/corrections/actions';
import type { DuplicateCandidate } from '@/lib/data/corrections';

export function MergeWorklist({
  candidates,
}: {
  readonly candidates: readonly DuplicateCandidate[];
}) {
  if (candidates.length === 0) {
    return (
      <ReportEmpty
        title="No possible duplicates"
        description="Nothing in the client register looks like two records of one borrower: no shared identification number, no shared telephone, and no two names close enough to be the same person."
      />
    );
  }

  return (
    <ul className="min-w-0 space-y-4">
      {candidates.map((candidate) => (
        <li key={`${candidate.leftClientId}:${candidate.rightClientId}`}>
          <MergeCandidate candidate={candidate} />
        </li>
      ))}
    </ul>
  );
}

function MergeCandidate({ candidate }: { readonly candidate: DuplicateCandidate }) {
  const [state, submit, pending] = useActionState<
    CorrectionActionResult | undefined,
    FormData
  >(mergeClientRecordsAction, undefined);

  const [keep, setKeep] = useState<'left' | 'right' | null>(null);
  const [confirming, setConfirming] = useState(false);

  if (state?.ok === true) {
    return <Alert tone="success">{state.message}</Alert>;
  }

  const kept = keep === 'left' ? candidate.leftClientId : candidate.rightClientId;
  const merged = keep === 'left' ? candidate.rightClientId : candidate.leftClientId;
  const keptNumber =
    keep === 'left' ? candidate.leftClientNumber : candidate.rightClientNumber;
  const mergedNumber =
    keep === 'left' ? candidate.rightClientNumber : candidate.leftClientNumber;

  return (
    <Card className="space-y-3">
      {state?.ok === false ? <Alert tone="danger">{state.message}</Alert> : null}

      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {candidate.sharesNin ? (
          <Badge tone="danger">Same identification number</Badge>
        ) : null}
        {candidate.sharesPhone ? <Badge tone="warning">Same telephone</Badge> : null}
        <Badge tone="neutral">
          Names {Math.round(candidate.nameSimilarity * 100)}% alike
        </Badge>
      </div>

      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <RecordChoice
          clientId={candidate.leftClientId}
          clientNumber={candidate.leftClientNumber}
          fullName={candidate.leftFullName}
          chosen={keep === 'left'}
          onChoose={() => {
            setKeep('left');
            setConfirming(false);
          }}
        />
        <RecordChoice
          clientId={candidate.rightClientId}
          clientNumber={candidate.rightClientNumber}
          fullName={candidate.rightFullName}
          chosen={keep === 'right'}
          onChoose={() => {
            setKeep('right');
            setConfirming(false);
          }}
        />
      </div>

      {!candidate.sharesNin ? (
        <Alert tone="info">
          These records do not share an identification number. If both carry one and they
          differ, the merge will refuse them — put the identification right on the records
          first, because a merged record cannot be edited afterwards.
        </Alert>
      ) : null}

      {keep === null ? (
        <p className="text-text-muted text-sm">
          Choose which record is kept. Its client number is what the borrower will be
          known by from then on.
        </p>
      ) : confirming ? (
        <form action={submit} className="min-w-0 space-y-3">
          <input type="hidden" name="keepClientId" value={kept} />
          <input type="hidden" name="mergeClientId" value={merged} />

          <Alert tone="warning" title="This makes two records one">
            <ul className="list-inside list-disc space-y-1">
              <li>
                Every loan, payment, identity record, document, remark and guarantor link
                on {mergedNumber} moves onto {keptNumber}.
              </li>
              <li>
                {mergedNumber} is archived. It stays readable and marked as merged;
                nothing is deleted, so paperwork quoting it still finds it.
              </li>
              <li>
                The borrower&rsquo;s balances become the two added together. Figures on
                both records change.
              </li>
              <li>
                A merged record cannot be edited afterwards, and the merge cannot be
                undone.
              </li>
            </ul>
          </Alert>

          <Field
            label="Why these are one borrower"
            name="reason"
            type="text"
            required
            autoComplete="off"
            error={state?.fieldErrors?.reason?.[0]}
            hint="What establishes that this is one person — the identification document, the telephone, what the borrower said. Recorded permanently against both records."
          />

          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="danger" disabled={pending}>
              {pending ? 'Merging…' : `Merge ${mergedNumber} into ${keptNumber}`}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={pending}
              onClick={() => {
                setConfirming(false);
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <div className="min-w-0 space-y-2">
          <p className="text-text text-sm">
            Keeping <span className="font-mono">{keptNumber}</span>, merging{' '}
            <span className="font-mono">{mergedNumber}</span> into it.
          </p>
          <Button
            variant="secondary"
            onClick={() => {
              setConfirming(true);
            }}
          >
            Review and confirm…
          </Button>
        </div>
      )}
    </Card>
  );
}

function RecordChoice({
  clientId,
  clientNumber,
  fullName,
  chosen,
  onChoose,
}: {
  readonly clientId: string;
  readonly clientNumber: string;
  readonly fullName: string;
  readonly chosen: boolean;
  readonly onChoose: () => void;
}) {
  return (
    <div
      className={`min-w-0 rounded-lg border p-3 ${
        chosen ? 'border-accent bg-surface-sunken' : 'border-border'
      }`}
    >
      <RowLink
        href={`${ROUTES.clients}/${clientId}`}
        className="text-brand-700 font-mono text-sm hover:underline"
      >
        {clientNumber}
      </RowLink>
      <p className="text-text mt-1 text-sm break-words">{fullName}</p>
      <Button
        type="button"
        variant={chosen ? 'primary' : 'secondary'}
        className="mt-2"
        onClick={onChoose}
      >
        {chosen ? 'Keeping this record' : 'Keep this record'}
      </Button>
    </div>
  );
}

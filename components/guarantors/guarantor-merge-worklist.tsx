'use client';

/**
 * Two records, one guarantor.
 *
 * ## What the screen is for
 *
 * A guarantor entered twice has their undertakings split across two records,
 * and neither record is the whole truth about them. One holds the
 * identification and the photograph; the other is the one a loan names. The
 * loan is then refused approval for a fact the business is holding — on the
 * other record — and the only lever the counter can see is to register the
 * person a third time.
 *
 * That is not hypothetical. It is what happened to the application this work
 * started from: a guarantor registered at the counter, a detail that could
 * not be recorded on that record, a second record made instead, and the loan
 * still pointing at the first.
 *
 * `merge_guarantor_records` puts them back together: every loan undertaking,
 * client association, identification number and photograph moves onto the
 * record that is kept, and the other is archived — kept, readable, and marked
 * as merged, because a record that vanished would orphan every signed
 * undertaking that names it.
 *
 * ## Why the officer chooses which record survives
 *
 * The surviving record is what every loan this person stands behind names
 * from then on, and the record the approval rule is read against. A screen
 * that chose for them — the older one, say, or the one with the photograph —
 * would make that a matter of luck. So both are shown with when each was
 * registered and what each matched on, and the choice is explicit.
 *
 * ## What the merge will refuse, said here rather than met there
 *
 * Two records carrying *different* identification numbers are refused: they
 * are evidence of two people, whatever the names say. Two records standing
 * behind the *same* loan are refused as well, because merging them would
 * silently halve that loan's guarantor count — the loan has to be put right
 * first, by detaching one of them.
 */

import { useActionState, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DateValue } from '@/components/ui/data-value';
import { Field } from '@/components/ui/field';
import { ReportEmpty } from '@/components/reports/report-empty';
import { RowLink } from '@/components/ui/row-link';
import { ROUTES } from '@/config/app';
import {
  mergeGuarantorRecordsAction,
  type CorrectionActionResult,
} from '@/lib/corrections/actions';
import type { GuarantorDuplicateCandidate } from '@/lib/data/corrections';

export function GuarantorMergeWorklist({
  candidates,
  timeZone,
}: {
  readonly candidates: readonly GuarantorDuplicateCandidate[];
  readonly timeZone: string;
}) {
  if (candidates.length === 0) {
    return (
      <ReportEmpty
        title="No possible duplicates"
        description="Nothing in the guarantor directory looks like two records of one person: no shared identification number, no shared telephone, and no two names close enough to be the same person."
      />
    );
  }

  return (
    <ul className="min-w-0 space-y-4">
      {candidates.map((candidate) => (
        <li key={`${candidate.leftGuarantorId}:${candidate.rightGuarantorId}`}>
          <GuarantorMergeCandidate candidate={candidate} timeZone={timeZone} />
        </li>
      ))}
    </ul>
  );
}

function GuarantorMergeCandidate({
  candidate,
  timeZone,
}: {
  readonly candidate: GuarantorDuplicateCandidate;
  readonly timeZone: string;
}) {
  const [state, submit, pending] = useActionState<
    CorrectionActionResult | undefined,
    FormData
  >(mergeGuarantorRecordsAction, undefined);

  const [keep, setKeep] = useState<'left' | 'right' | null>(null);
  const [confirming, setConfirming] = useState(false);

  if (state?.ok === true) {
    return <Alert tone="success">{state.message}</Alert>;
  }

  const kept = keep === 'left' ? candidate.leftGuarantorId : candidate.rightGuarantorId;
  const merged = keep === 'left' ? candidate.rightGuarantorId : candidate.leftGuarantorId;
  const keptName = keep === 'left' ? candidate.leftFullName : candidate.rightFullName;
  const mergedName = keep === 'left' ? candidate.rightFullName : candidate.leftFullName;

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
        <GuarantorChoice
          guarantorId={candidate.leftGuarantorId}
          fullName={candidate.leftFullName}
          phone={candidate.leftPhone}
          registeredAt={candidate.leftRegisteredAt}
          timeZone={timeZone}
          chosen={keep === 'left'}
          onChoose={() => {
            setKeep('left');
            setConfirming(false);
          }}
        />
        <GuarantorChoice
          guarantorId={candidate.rightGuarantorId}
          fullName={candidate.rightFullName}
          phone={candidate.rightPhone}
          registeredAt={candidate.rightRegisteredAt}
          timeZone={timeZone}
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
          differ, the merge will refuse them — two different numbers are evidence of two
          people. Put the identification right on the records first.
        </Alert>
      ) : null}

      {keep === null ? (
        <p className="text-text-muted text-sm">
          Open both records and satisfy yourself that this is one person. Then choose
          which record is kept: it is the one every loan they stand behind will name from
          then on.
        </p>
      ) : confirming ? (
        <form action={submit} className="min-w-0 space-y-3">
          <input type="hidden" name="keepGuarantorId" value={kept} />
          <input type="hidden" name="mergeGuarantorId" value={merged} />

          <Alert tone="warning" title="This makes two records one">
            <ul className="list-inside list-disc space-y-1">
              <li>
                Every loan undertaking, client association, identification number and
                photograph on the other record moves onto {keptName}.
              </li>
              <li>
                The other record is archived. It stays readable and marked as merged;
                nothing is deleted, so a signed undertaking that names it still finds it.
              </li>
              <li>
                What each record stood behind, and what moved, is written to the merge
                register permanently, against your name and this reason.
              </li>
              <li>
                A loan already approved keeps the guarantor it was approved against: the
                evidence frozen at approval is not rewritten.
              </li>
              <li>The merge cannot be undone.</li>
            </ul>
          </Alert>

          <Field
            label="Why these are one person"
            name="reason"
            type="text"
            required
            autoComplete="off"
            error={state?.fieldErrors?.reason?.[0]}
            hint="What establishes that this is one person — the identification document, the telephone, what the borrower or the guarantor said. Recorded permanently against both records."
          />

          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="danger" disabled={pending}>
              {pending ? 'Merging…' : `Merge into ${keptName}`}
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
            Keeping {keptName}, merging {mergedName} into it.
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

function GuarantorChoice({
  guarantorId,
  fullName,
  phone,
  registeredAt,
  timeZone,
  chosen,
  onChoose,
}: {
  readonly guarantorId: string;
  readonly fullName: string;
  readonly phone: string;
  readonly registeredAt: string;
  readonly timeZone: string;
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
        href={`${ROUTES.guarantors}/${guarantorId}`}
        className="text-brand-700 text-sm font-medium hover:underline"
      >
        {fullName}
      </RowLink>
      <p className="text-text-muted mt-1 text-sm break-words">{phone}</p>
      <p className="text-text-muted text-xs">
        Registered{' '}
        <DateValue value={registeredAt} variant="datetime" timeZone={timeZone} />
      </p>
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

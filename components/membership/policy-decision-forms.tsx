'use client';

import { useActionState, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import type { ActionResult } from '@/lib/auth/actions';
import {
  activatePolicyAction,
  approvePolicyAction,
} from '@/lib/membership/policy-actions';

/**
 * The two buttons that change a policy version's standing, and nothing else.
 *
 * ## Why these are split from the review beside them
 *
 * The review is a list computed from a row — no state, no handlers — so it
 * belongs on the server, and `policy-review.tsx` renders it there. Only these
 * two forms need the browser: one holds a checkbox, both hold a server
 * action's result.
 *
 * Keeping them apart matters for what reaches a phone. The review needs the
 * activity labels, the decision labels and the readiness helpers out of
 * `lib/domain/membership`; shipping them to the browser to render a static
 * list would put a module nobody clicks into the bundle a field officer pays
 * for. So everything these components need arrives as primitives, and this
 * file imports nothing from the domain at all.
 *
 * ## The acknowledgement
 *
 * Approval freezes every figure on the version, so approving one with
 * decisions still open closes those parts of the programme for good. The
 * button stays disabled until the person has ticked a box sitting under the
 * list of what they are closing. The server recomputes that list from the
 * stored row, so a stale page cannot carry a tick past a decision that has
 * since changed — this is the courtesy, not the control.
 */

export function PolicyApprovalForm({
  policyId,
  version,
  hasEffectiveDate,
  outstandingCount,
}: {
  readonly policyId: string;
  readonly version: string;
  readonly hasEffectiveDate: boolean;
  /** How many of the version's decisions are still open. */
  readonly outstandingCount: number;
}) {
  const [result, submit, pending] = useActionState<ActionResult | undefined, FormData>(
    approvePolicyAction,
    undefined,
  );
  const [acknowledged, setAcknowledged] = useState(false);

  const incomplete = outstandingCount > 0;

  return (
    <Card className="p-4">
      <CardHeader
        as="h2"
        title="Approve this version"
        description="Approval records who signed the terms off, and freezes every figure on them."
      />

      {hasEffectiveDate ? (
        <form action={submit} className="mt-3 min-w-0 space-y-3">
          <input type="hidden" name="policyId" value={policyId} />

          <Alert tone="warning" title="Approval cannot be undone">
            Once approved, no figure on version {version} can be changed. Changing the
            terms later means publishing a new version and moving every member across to
            it.
          </Alert>

          {incomplete ? (
            <Alert
              tone="danger"
              title={`${String(outstandingCount)} decision${outstandingCount === 1 ? '' : 's'} not yet taken`}
            >
              <p>
                The parts of the programme listed above as <strong>will be closed</strong>{' '}
                stay closed on this version for good. You can go back and complete them
                now, which costs nothing, or approve the version as it stands.
              </p>
            </Alert>
          ) : null}

          <Field
            label="Authorising minute or resolution"
            name="reference"
            required
            placeholder="BOARD-MIN-2026-10"
            hint="Where the decision to adopt these terms is recorded. Polytos does not hold the document, so the record has to say where it is."
            error={result?.fieldErrors?.reference?.[0]}
          />

          {incomplete ? (
            <label className="border-border bg-surface-sunken flex min-w-0 items-start gap-3 rounded-md border p-3">
              <input
                type="checkbox"
                name="acknowledgedIncomplete"
                value="yes"
                checked={acknowledged}
                onChange={(event) => setAcknowledged(event.target.checked)}
                className="accent-accent mt-0.5 size-4 shrink-0"
              />
              <span className="text-text text-sm">
                I have read what will be closed, and I want to approve version {version}{' '}
                with{' '}
                {outstandingCount === 1
                  ? 'that decision'
                  : `those ${String(outstandingCount)} decisions`}{' '}
                left open.
              </span>
            </label>
          ) : null}

          {result ? (
            <Alert tone={result.ok ? 'success' : 'danger'}>
              {result.message}
              {result.fieldErrors?.acknowledgedIncomplete === undefined ? null : (
                <ul className="mt-2 list-disc space-y-0.5 pl-5">
                  {result.fieldErrors.acknowledgedIncomplete.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              )}
            </Alert>
          ) : null}

          <Button type="submit" disabled={pending || (incomplete && !acknowledged)}>
            {pending ? 'Approving…' : `Approve version ${version}`}
          </Button>
        </form>
      ) : (
        <Alert tone="warning" title="Record the effective date first">
          The date this version takes effect has to be recorded before it is approved,
          because approval freezes it and the date cannot be set afterwards.
        </Alert>
      )}
    </Card>
  );
}

export function PolicyActivationForm({
  policyId,
  version,
  effectiveFrom,
}: {
  readonly policyId: string;
  readonly version: string;
  readonly effectiveFrom: string | null;
}) {
  const [result, submit, pending] = useActionState<ActionResult | undefined, FormData>(
    activatePolicyAction,
    undefined,
  );

  return (
    <form action={submit} className="mt-3 min-w-0 space-y-3">
      <input type="hidden" name="policyId" value={policyId} />

      <p className="text-text-muted text-sm">
        Version {version} is approved and takes effect on{' '}
        {effectiveFrom ?? 'its recorded date'}. Putting it in force opens enrolment, and
        whichever other parts of the programme the review above shows as open.
      </p>

      {result ? (
        <Alert tone={result.ok ? 'success' : 'danger'}>{result.message}</Alert>
      ) : null}

      <Button type="submit" disabled={pending}>
        {pending ? 'Putting in force…' : `Put version ${version} in force`}
      </Button>
    </form>
  );
}

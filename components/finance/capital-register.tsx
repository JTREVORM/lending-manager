import { Alert } from '@/components/ui/alert';
import { Card } from '@/components/ui/card';
import {
  CapitalReasonForm,
  RecordCapitalForm,
  VerifyCapitalForm,
} from '@/components/finance/capital-forms';
import { Money } from '@/components/ui/money';
import {
  CAPITAL_FUNDING_KIND_LABELS,
  CAPITAL_FUNDING_STATUS_LABELS,
  type CapitalFundingRow,
  type CapitalPosition,
  type LedgerAccountOption,
} from '@/lib/domain/finance';
import { cn } from '@/lib/utils/cn';

export interface CapitalRegisterProps {
  readonly fundings: readonly CapitalFundingRow[];
  readonly position: CapitalPosition;
  readonly destinations: readonly LedgerAccountOption[];
  readonly equityAccounts: readonly LedgerAccountOption[];
  readonly borrowingAccounts: readonly LedgerAccountOption[];
  readonly canRecord: boolean;
  /**
   * Active staff other than the viewer who may verify capital, or null when
   * the count could not be read. Zero is a dead end the form warns about.
   */
  readonly otherVerifierCount: number | null;
  readonly canVerify: boolean;
  readonly canReverse: boolean;
  /**
   * The signed-in officer's profile id, so a row can tell whether this is
   * their own entry. Phase 5: see "Why an action is sometimes withheld".
   */
  readonly viewerProfileId: string;
  readonly className?: string;
}

/**
 * The money the business was started and funded with.
 *
 * ## A Server Component, and why that is not an afterthought
 *
 * This file ships **no JavaScript**. The position, the register's rows, every
 * heading and every explanatory paragraph are rendered on the server; the
 * three things that genuinely need the browser — the record form's dependent
 * fields and each form's own result message — live in `capital-forms.tsx`
 * behind `'use client'`.
 *
 * The first version of this screen was one 467-line client component, long
 * prose included, and it cost 6 KB gzipped. `tests/integration/bundle.test.ts`
 * caps the total of every chunk the application has, and that total is what
 * caught it. The rule the codebase already follows is in the budget's own
 * notes: the daily commission report "is the largest piece of work in this
 * round by line count and it ships no JavaScript". Prose belongs on the
 * server.
 *
 * ## Why "Posted" is not the first state
 *
 * Recording writes a document and no journal. A different Owner or
 * Administrator checks it
 * against the evidence, and *that* posts. The register says so on every row,
 * because an Owner who believes the balance sheet already carries a figure
 * will reconcile against something that is not there.
 *
 * ## Why the evidence date and the entry date are both shown
 *
 * They are different dates and conflating them is how a prior-year balance
 * sheet stops reconciling. The evidence date is what the slip says and may be
 * years old — that is how an opening balance is recorded here. The entry date
 * is the accounting date, which is always the day the funding was verified,
 * because this system has no backdated posting.
 *
 * ## Why an action is sometimes withheld, with the reason written out
 *
 * The separation of duties is enforced in the database: the officer who
 * recorded an entry may neither verify nor reject it, and the officer who
 * verified one may not reverse it. Both rules are CHECK constraints as well
 * as function raises, and Phase 5 does not touch either.
 *
 * What Phase 5 changes is that the register now knows who those officers
 * were. It previously had their names and not their ids, so it could not
 * tell whose entry a row was, and offered every officer every control:
 * pressing one produced a refusal that was correct and looked like a fault.
 *
 * The worst case was reversal. `capital:reverse` is the Owner's, and in a
 * business with one Owner every posted entry was verified by the only person
 * who could reverse it — so the "Reverse" button on a posted entry could
 * never succeed. That is a dead-end action, and a dead-end action in a
 * financial screen teaches staff that refusals are noise.
 *
 * So each row compares the viewer against the officer and, where the answer
 * is already known, says what it is instead of offering the control. No
 * permission is widened and no constraint is relaxed: the database would
 * refuse exactly as before if anything reached it.
 */
export function CapitalRegister({
  fundings,
  position,
  destinations,
  equityAccounts,
  borrowingAccounts,
  canRecord,
  canVerify,
  canReverse,
  viewerProfileId,
  otherVerifierCount,
  className,
}: CapitalRegisterProps) {
  const canOfferForm =
    canRecord &&
    destinations.length > 0 &&
    (equityAccounts.length > 0 || borrowingAccounts.length > 0);

  return (
    <div className={cn('min-w-0 space-y-8', className)}>
      <section aria-labelledby="capital-position-heading">
        <h2 id="capital-position-heading" className="text-text text-sm font-semibold">
          What the business is funded with
        </h2>
        <p className="text-text-muted mt-1 text-xs">
          Posted entries only. A funding awaiting verification has moved nothing.
        </p>

        <Card className="mt-3 grid min-w-0 gap-4 p-4 sm:grid-cols-3">
          <div className="min-w-0">
            <p className="text-text-muted text-xs">Owner&rsquo;s capital</p>
            <p className="text-text mt-1 text-lg font-semibold tabular-nums">
              <Money amount={position.equity} />
            </p>
            <p className="text-text-muted mt-1 text-xs">
              Not repayable. Raises the business&rsquo;s net worth.
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-text-muted text-xs">Borrowed</p>
            <p className="text-text mt-1 text-lg font-semibold tabular-nums">
              <Money amount={position.borrowings} />
            </p>
            <p className="text-text-muted mt-1 text-xs">
              Repayable. Net worth is unchanged: an asset and a liability arrived
              together.
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-text-muted text-xs">Introduced in total</p>
            <p className="text-text mt-1 text-lg font-semibold tabular-nums">
              <Money amount={position.total} />
            </p>
            {position.awaitingVerification === 0 ? null : (
              <p className="text-warning mt-1 text-xs">
                {position.awaitingVerification} awaiting verification, and not in these
                figures.
              </p>
            )}
          </div>
        </Card>
      </section>

      {canOfferForm ? (
        <section aria-labelledby="record-capital-heading">
          <h2 id="record-capital-heading" className="text-text text-sm font-semibold">
            Record capital introduced
          </h2>
          <p className="text-text-muted mt-1 text-xs">
            Recorded by a Manager, verified by an Owner or Administrator — and it has to
            be two different people, because the same person may neither verify nor reject
            their own entry. This form posts nothing: the verification writes the journal
            entry.
          </p>

          <RecordCapitalForm
            destinations={destinations}
            equityAccounts={equityAccounts}
            borrowingAccounts={borrowingAccounts}
            otherVerifierCount={otherVerifierCount}
            viewerCanVerify={canVerify}
          />
        </section>
      ) : null}

      <section aria-labelledby="capital-register-heading">
        <h2 id="capital-register-heading" className="text-text text-sm font-semibold">
          Register
        </h2>

        {fundings.length === 0 ? (
          <Card className="mt-3 p-4">
            <p className="text-text-muted text-sm">
              No capital has been recorded yet. Record the owner&rsquo;s contributions and
              any money the business has borrowed, and they will be listed here.
            </p>
          </Card>
        ) : (
          <div className="divide-border border-border mt-3 min-w-0 divide-y rounded-md border">
            {fundings.map((funding) => (
              <article key={funding.fundingId} className="min-w-0 p-4">
                <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
                  <p className="text-text text-sm font-medium tabular-nums">
                    <Money amount={funding.amount} />{' '}
                    <span className="text-text-muted font-normal">
                      · {funding.fundingNumber} ·{' '}
                      {CAPITAL_FUNDING_KIND_LABELS[funding.fundingKind]}
                    </span>
                  </p>
                  <p
                    className={cn(
                      'text-xs font-medium',
                      funding.status === 'verified'
                        ? 'text-success'
                        : funding.status === 'submitted'
                          ? 'text-warning'
                          : 'text-danger',
                    )}
                  >
                    {CAPITAL_FUNDING_STATUS_LABELS[funding.status]}
                  </p>
                </div>

                <p className="text-text-muted mt-1 text-xs">
                  {funding.fundingKind === 'equity' ? 'From' : 'Lent by'}{' '}
                  {funding.funderName} · {funding.capitalAccountCode}{' '}
                  {funding.capitalAccountName} ← {funding.destinationAccountCode}{' '}
                  {funding.destinationAccountName}
                </p>

                <p className="text-text-muted mt-1 text-xs">
                  Evidence {funding.evidenceReference} dated {funding.fundedOn} · recorded
                  by {funding.recordedByLabel}
                  {funding.verifiedByLabel === null
                    ? ''
                    : ` · verified by ${funding.verifiedByLabel}`}
                  {funding.journalEntryNumber === null
                    ? ''
                    : ` · posted as ${funding.journalEntryNumber} on ${String(funding.journalEntryDate)}`}
                </p>

                {funding.interestRateBps === null ? null : (
                  <p className="text-text-muted mt-1 text-xs">
                    Interest {(funding.interestRateBps / 100).toFixed(2)}%
                    {funding.repaymentDueOn === null
                      ? ''
                      : ` · repayable by ${funding.repaymentDueOn}`}
                  </p>
                )}

                {funding.rejectionReason === null ? null : (
                  <p className="text-danger mt-1 text-xs">
                    Rejected: {funding.rejectionReason}
                  </p>
                )}
                {funding.reversalReason === null ? null : (
                  <p className="text-danger mt-1 text-xs">
                    Reversed: {funding.reversalReason}
                  </p>
                )}

                {canVerify && funding.status === 'submitted' ? (
                  funding.recordedBy === viewerProfileId ? (
                    <p className="text-text-muted mt-2 text-xs">
                      You recorded this entry, so you cannot verify or reject it. Ask
                      another Owner or Administrator to check it against the evidence and
                      post it.
                    </p>
                  ) : (
                    <div className="min-w-0 space-y-2">
                      <p className="text-text-muted text-xs">
                        Recorded by {funding.recordedByLabel}. Check the amount and the
                        evidence before posting it.
                      </p>
                      <VerifyCapitalForm fundingId={funding.fundingId} />
                      <CapitalReasonForm
                        fundingId={funding.fundingId}
                        label="Reject"
                        hint="Posts nothing, and cannot be undone: record it again if the evidence turns up."
                        action="reject"
                      />
                    </div>
                  )
                ) : null}

                {canReverse && funding.status === 'verified' ? (
                  funding.verifiedBy === viewerProfileId ? (
                    <p className="text-text-muted mt-2 text-xs">
                      You verified this entry, so you cannot reverse it. A reversal
                      changes the balance sheet, so it is checked by somebody other than
                      whoever posted it: another Owner or Administrator has to do it.
                      {canRecord
                        ? ' If the figure is wrong and nobody else can reverse it, record the correction as a separate entry for another officer to verify.'
                        : ''}
                    </p>
                  ) : (
                    <CapitalReasonForm
                      fundingId={funding.fundingId}
                      label="Reverse"
                      hint="Posts the contra. Refused if the money has already been lent out."
                      action="reverse"
                    />
                  )
                ) : null}
              </article>
            ))}
          </div>
        )}
      </section>

      {canRecord && !canOfferForm ? (
        <Alert tone="info">
          Capital arrives as money, so it lands in a cash or bank account and credits
          either the 3000 series or a 2300-series borrowing. The chart of accounts is
          missing one of those, so there is nothing to record against yet.
        </Alert>
      ) : null}
    </div>
  );
}

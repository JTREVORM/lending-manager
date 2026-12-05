import Link from 'next/link';

import { Alert } from '@/components/ui/alert';
import { Card } from '@/components/ui/card';
import {
  type LoanBlockerResolution,
  type LoanBlockerTarget,
  partitionLoanBlockers,
  type LoanApprovalFailure,
} from '@/lib/domain/loan';

/**
 * Where each kind of blocker is answered, as an address on this installation.
 *
 * The domain says *what sort of thing* is missing; this says where that sort
 * of thing lives. Keeping the two apart is what lets a unit test assert the
 * lending rules without a router, and it is why `lib/domain/loan.ts` imports
 * no routes.
 *
 * A section target is an in-page anchor, because the thing is on this very
 * page — which is the whole correction. Before Phase 4 a staff member reading
 * "this client needs at least one active guarantor" had no indication that the
 * guarantor picker was four hundred pixels below the sentence.
 */
export interface BlockerDestinations {
  /** `/loans/{id}/edit` — the loan's own terms. */
  readonly editHref: string;
  /** `/clients/{id}` — the borrower's record. `null` for a reader who may not open it. */
  readonly borrowerHref: string | null;
  /** Back to the register, for the two codes that mean the record has gone. */
  readonly registerHref: string;
  /** Whether the product's own questions are on this page at all. */
  readonly hasProductQuestions: boolean;
}

interface BlockerAction {
  readonly href: string;
  readonly label: string;
}

function actionFor(
  target: LoanBlockerTarget,
  destinations: BlockerDestinations,
): BlockerAction | null {
  switch (target) {
    case 'application_terms':
      return { href: destinations.editHref, label: 'Edit the application' };
    case 'application_questions':
      return destinations.hasProductQuestions
        ? { href: '#product-questions-heading', label: 'Go to the product’s questions' }
        : null;
    case 'application_guarantors':
      return { href: '#guarantors-heading', label: 'Go to guarantors' };
    case 'application_documents':
      return { href: '#documents-heading', label: 'Go to supporting documents' };
    case 'borrower_record':
      return destinations.borrowerHref === null
        ? null
        : { href: destinations.borrowerHref, label: 'Open the borrower’s record' };
    case 'lending_settings':
      // Deliberately no link. The Secretary cannot open lending settings, and
      // an Owner reading this does not need to be told where they are.
      return null;
    case 'none':
      return { href: destinations.registerHref, label: 'Back to the loan register' };
  }
}

/**
 * The outstanding requirements on an application, each with the thing to do
 * about it.
 *
 * ## Why this replaced a bulleted list
 *
 * The list was accurate and useless. The client's demonstration hit exactly
 * this: *"The application screen listed missing requirements but offered no
 * practical way to resolve them."* Every sentence was true, none was
 * actionable, and the actions that would have resolved them were on a
 * different route.
 *
 * ## Why the two groups
 *
 * What the person at the counter can clear themselves comes first. What waits
 * on somebody else's decision — a blacklisting, a loan the borrower already
 * holds, a missing business setting — comes second, under its own heading,
 * because a list that mixed them read as a wall of impossible things and
 * invited the staff member to stop reading. The split is
 * `partitionLoanBlockers`, and the rule behind it is in the domain beside the
 * codes rather than here.
 *
 * Nothing is hidden by the grouping: the count in the heading is the total,
 * and a referred blocker still says what is wrong and who settles it.
 */
export function LoanApplicationBlockers({
  failures,
  destinations,
  decided,
}: {
  readonly failures: readonly {
    readonly code: LoanApprovalFailure;
    readonly detail: string | null;
  }[];
  readonly destinations: BlockerDestinations;
  /**
   * True once the loan has left draft and pending_approval. The requirements
   * are then history — what the decision was made on — and are not presented
   * as work.
   */
  readonly decided: boolean;
}) {
  if (failures.length === 0) {
    return (
      <Alert tone="success" title="Nothing is outstanding">
        Every lending rule this application has to satisfy is satisfied. It can be
        submitted for a decision.
      </Alert>
    );
  }

  const { actionable, referred } = partitionLoanBlockers(failures);
  const total = actionable.length + referred.length;

  return (
    <section aria-labelledby="requirements-heading" className="min-w-0 space-y-3">
      <h2 id="requirements-heading" className="text-text text-lg font-semibold">
        Outstanding requirements
      </h2>

      <p className="text-text-muted text-sm">
        {decided
          ? `${countPhrase(total)} recorded against this application. It has already been decided, so these are history rather than work.`
          : `${countPhrase(total)} outstanding before this application can be approved. Each one says what to do about it.`}
      </p>

      {actionable.length > 0 ? (
        <ul className="min-w-0 space-y-3">
          {actionable.map((entry) => (
            <li key={entry.code}>
              <BlockerCard entry={entry} destinations={destinations} />
            </li>
          ))}
        </ul>
      ) : null}

      {referred.length > 0 ? (
        <div className="min-w-0 space-y-3">
          <h3 className="text-text text-base font-semibold">
            {actionable.length > 0
              ? 'And waiting on somebody else'
              : 'Waiting on somebody else'}
          </h3>
          <p className="text-text-muted text-sm">
            Nothing on this application will clear these. They are recorded here so the
            reason is on the screen rather than discovered at approval.
          </p>
          <ul className="min-w-0 space-y-3">
            {referred.map((entry) => (
              <li key={entry.code}>
                <BlockerCard entry={entry} destinations={destinations} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function countPhrase(total: number): string {
  return total === 1 ? 'One requirement is' : `${String(total)} requirements are`;
}

function BlockerCard({
  entry,
  destinations,
}: {
  readonly entry: LoanBlockerResolution;
  readonly destinations: BlockerDestinations;
}) {
  const action = actionFor(entry.target, destinations);

  return (
    <Card className="min-w-0 space-y-2">
      <p className="text-text font-medium break-words">{entry.explanation}</p>
      <p className="text-text-muted text-sm break-words">{entry.remedy}</p>

      {action !== null ? (
        // A real anchor, underlined rather than coloured: F-P3-5 in Phase 3
        // was two in-sentence links distinguished by colour alone, and the
        // correction applies here before anybody has to find it twice.
        <Link
          href={action.href}
          className="text-accent focus-visible:outline-accent inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2"
          data-blocker={entry.code}
        >
          {action.label}
        </Link>
      ) : null}
    </Card>
  );
}

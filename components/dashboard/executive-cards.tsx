import { formatUgx } from '@/lib/domain/money';
import { StatCard, StatGrid } from '@/components/reports/stat-card';
import type { LendingFundsPosition } from '@/lib/domain/funds';
import { repaymentProgress } from '@/lib/domain/funds';
import type { PortfolioSummary } from '@/lib/data/dashboard';
import type { UgxAmount } from '@/lib/domain/money';
import { Money } from '@/components/ui/money';

/**
 * The business summary: what was lent, what was agreed, what came in, what is
 * still owed, what there is to lend, and what has been spent.
 *
 * ## The order is the Owner's question, in sequence
 *
 * The complaint this card answers was not a missing figure. It was that
 * principal disbursed, total collected and the outstanding balance stood side
 * by side with no stated relationship, so three true figures read as three
 * answers to one question. They are now in the order the money actually
 * moves:
 *
 *   principal disbursed → interest charged → expected repayment
 *   → collected → still outstanding
 *
 * which makes the relationship legible without a word of explanation:
 * expected is the first two added, and collected plus outstanding is expected
 * plus whatever late-payment charges were raised on top of it. The two cards
 * after them — available lending funds and total expenses — are deliberately
 * last, because they are the business's own money rather than the borrowers',
 * and mixing them into the sequence is what made "collected" and "funds" look
 * like the same figure.
 *
 * ## Three claims it still does not make
 *
 * **Profit.** No staff costs, no bad debt, no cost of capital, no tax are
 * modelled. Total expenses is now on the page, and it is still not enough for
 * a profit figure: it is what the ledger has recorded, not the whole cost of
 * running the business.
 *
 * **Penalties charged as income.** Charged and collected are separate cards.
 * Booking an assessed penalty as revenue would recognise money that may never
 * arrive.
 *
 * **Cash at hand.** Available lending funds is not a cash count. It is the
 * ledger's balance on the spendable accounts less the receipts nobody has
 * confirmed, which is what a disbursement may draw on — and a disbursement is
 * still measured against the single account the money leaves, which the card
 * says.
 *
 * Interest charged and interest collected sit side by side because they are
 * rarely equal and the difference is meaningful, so neither stands in for the
 * other.
 *
 * ## Nothing here computes a sum of money
 *
 * Every amount is a column the database decided. The one derived figure is the
 * repayment percentage, which is a ratio of two of them, lives in
 * `lib/domain/funds.ts` where it is tested, and is never shown as money.
 */
export function ExecutiveCards({
  summary,
  funds,
  totalExpenses,
}: {
  readonly summary: PortfolioSummary;
  /** Null when the caller may not read the ledger, or the read failed. */
  readonly funds?: LendingFundsPosition | null;
  readonly totalExpenses?: UgxAmount | null;
}) {
  const progress = repaymentProgress(summary.totalCollected, summary.totalOutstanding);

  return (
    <section aria-labelledby="executive-heading" className="min-w-0 space-y-3">
      <h2 id="executive-heading" className="text-base">
        Business summary
      </h2>

      <StatGrid>
        <StatCard
          label="Principal disbursed"
          value={<Money amount={summary.principalDisbursed} />}
          secondary={`${String(summary.loansActive + summary.loansCleared)} ${summary.loansActive + summary.loansCleared === 1 ? 'loan' : 'loans'} paid out`}
          metric="principal_disbursed"
        />
        <StatCard
          label="Total interest charged"
          value={<Money amount={summary.contractualInterest} />}
          secondary="Contractual, not received"
          metric="contractual_interest"
        />
        <StatCard
          label="Total expected repayment"
          value={<Money amount={summary.contractualExpected} />}
          secondary="Principal plus interest"
          metric="contractual_expected"
        />
        <StatCard
          label="Total collected"
          value={<Money amount={summary.totalCollected} />}
          secondary="Reversed payments excluded"
          metric="total_collected"
          tone="success"
        />
        <StatCard
          label="Total outstanding balance"
          value={<Money amount={summary.totalOutstanding} />}
          secondary={`${formatUgx(summary.contractualOutstanding)} contract · ${formatUgx(summary.penaltyOutstanding)} charges`}
          metric="total_outstanding"
        />

        {/*
          Withheld rather than zeroed when it could not be read. An Owner with
          nothing to lend and an Owner whose ledger would not answer need very
          different reactions, and a nought here cannot tell them apart.
        */}
        {funds === null || funds === undefined ? null : (
          <StatCard
            label="Available lending funds"
            value={<Money amount={funds.availableForLending} />}
            secondary={
              funds.awaitingConfirmation > 0
                ? `${formatUgx(funds.awaitingConfirmation)} held back awaiting confirmation`
                : 'Confirmed and ready to lend'
            }
            metric="available_lending_funds"
            tone={funds.availableForLending > 0 ? 'info' : 'warning'}
          />
        )}

        {totalExpenses === null || totalExpenses === undefined ? null : (
          <StatCard
            label="Total expenses"
            value={<Money amount={totalExpenses} />}
            secondary="Business costs, not a borrower's debt"
            metric="total_expenses"
          />
        )}

        <StatCard
          label="Clients"
          value={String(summary.totalClients)}
          secondary={`${String(summary.activeClients)} active`}
          metric="total_clients"
        />
      </StatGrid>

      {/* ---- What borrowers still owe, and how far through they are -------
          The total is stated in the heading rather than given a fourth card.
          It is already a card in the summary above, and the same label twice
          on one screen is how a reader comes to believe there are two
          figures. Here it is the heading the three parts belong to, which is
          also what says they add up to it. */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 pt-1">
        <h3 className="text-text text-sm font-semibold">
          Total outstanding balance, broken down
        </h3>
        <p className="text-text-muted text-xs">
          Principal, interest and penalties come to{' '}
          <Money amount={summary.totalOutstanding} weight="semibold" tone="default" />
        </p>
      </div>
      <StatGrid>
        <StatCard
          label="Outstanding principal"
          value={<Money amount={summary.principalOutstanding} />}
          secondary="Lent and not yet repaid"
          metric="principal_outstanding"
        />
        <StatCard
          label="Outstanding interest"
          value={<Money amount={summary.interestOutstanding} />}
          secondary="Charged and not yet received"
          metric="interest_outstanding"
        />
        <StatCard
          label="Outstanding penalties"
          value={<Money amount={summary.penaltyOutstanding} />}
          secondary="Late-payment charges still unpaid"
          metric="penalty_outstanding"
          tone={summary.penaltyOutstanding > 0 ? 'warning' : 'neutral'}
        />
      </StatGrid>

      {/*
        The one bar on this page.

        It shows the same two figures the cards above already carry, as a
        proportion, because "collected" and "outstanding" being 92% and 8% of
        the same whole is the relationship the Owner was asking about and it is
        not visible in two money figures of different magnitudes.

        No bar at all when there is nothing lent and nothing owed: nought
        collected of nought is a question that does not apply, and a full or an
        empty bar would both be answers to it.
      */}
      {progress.basis <= 0 ? null : (
        <div className="bg-surface border-border min-w-0 rounded-2xl border p-4 shadow-xs">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h3 className="text-text text-sm font-semibold">Repayment progress</h3>
            <p className="text-text-muted text-xs">
              Of <Money amount={progress.basis} /> collected and still owed together
            </p>
          </div>

          <div
            role="img"
            aria-label={`${String(progress.collectedPercent)}% collected — ${formatUgx(summary.totalCollected)} of ${formatUgx(progress.basis)}. ${String(progress.remainingPercent)}% remaining — ${formatUgx(summary.totalOutstanding)} still owed.`}
            className="bg-surface-sunken mt-3 h-2.5 w-full overflow-hidden rounded-full"
          >
            <div
              className="bg-success h-full"
              style={{ width: `${String(progress.collectedPercent)}%` }}
            />
          </div>

          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="text-text text-xs font-medium">
              <span className="text-success">{progress.collectedPercent}% collected</span>{' '}
              <span className="text-text-muted">
                (<Money amount={summary.totalCollected} />)
              </span>
            </p>
            <p className="text-text text-xs font-medium">
              <span className="text-text-muted">
                {progress.remainingPercent}% remaining (
                <Money amount={summary.totalOutstanding} />)
              </span>
            </p>
          </div>
        </div>
      )}

      {/* ---- Where the business's own money stands ------------------------ */}
      {funds === null || funds === undefined ? null : (
        <>
          <h3 className="text-text pt-1 text-sm font-semibold">
            The business&rsquo;s own money: ledger, unconfirmed, available
          </h3>
          <StatGrid>
            <StatCard
              label="Ledger balance"
              value={<Money amount={funds.ledgerBalance} />}
              secondary={`Across ${String(funds.accountsCounted)} ${funds.accountsCounted === 1 ? 'account' : 'accounts'}`}
              metric="funds_ledger_balance"
            />
            <StatCard
              label="Awaiting confirmation"
              value={<Money amount={funds.awaitingConfirmation} />}
              secondary={
                funds.receiptsAwaitingConfirmation === 1
                  ? '1 receipt not yet counted'
                  : `${String(funds.receiptsAwaitingConfirmation)} receipts not yet counted`
              }
              metric="funds_awaiting_confirmation"
              tone={funds.awaitingConfirmation > 0 ? 'warning' : 'neutral'}
            />
          </StatGrid>
          <p className="text-text-muted text-xs">
            Available lending funds —{' '}
            <Money amount={funds.availableForLending} weight="semibold" tone="default" />{' '}
            in the summary above — is the ledger balance less the receipts nobody has
            confirmed yet. It is a business-wide position, not a funding source: a loan is
            still paid out of one account, and that account has to hold the money on its
            own.
          </p>
        </>
      )}

      {/* Interest charged is not repeated here: it is a headline card above,
          and the same amount under two labels on one screen is how a reader
          comes to believe there are two figures. Each card below states what
          is still owed beside what came in, which is the contrast this group
          exists for. */}
      <h3 className="text-text pt-1 text-sm font-semibold">Charged against collected</h3>
      <StatGrid>
        <StatCard
          label="Principal collected"
          value={<Money amount={summary.principalCollected} />}
          secondary={`${formatUgx(summary.principalOutstanding)} still owed`}
          metric="principal_collected"
        />
        <StatCard
          label="Interest collected"
          value={<Money amount={summary.interestCollected} />}
          secondary={`${formatUgx(summary.interestOutstanding)} still owed`}
          metric="interest_collected"
        />
        <StatCard
          label="Penalty collected"
          value={<Money amount={summary.penaltyCollected} />}
          secondary={`${formatUgx(summary.penaltyAssessed)} charged`}
          metric="penalty_collected"
          tone="success"
        />
      </StatGrid>

      {/*
        Kept, and shortened to one line.

        Everything else explanatory on this screen moved behind an info
        control, but not this: "interest collected" invites the reading
        "profit", and a figure a reader silently converts into profit is worse
        than no figure. The claim has to be denied where the figures are, not
        one click away.
      */}
      <p className="text-text-muted text-xs">
        Neither is profit — this system records no costs beyond the expenses above.
      </p>
    </section>
  );
}

import { StatCard, StatGrid } from '@/components/reports/stat-card';
import type { CollectionSummary } from '@/lib/data/dashboard';
import { Money } from '@/components/ui/money';

/**
 * Today's collection figures.
 *
 * ## Three numbers that are not a subtraction
 *
 * Expected, collected and still-due sit side by side, and the line under them
 * says so: money taken today may settle a collection from last month or run
 * ahead into next week. Presenting them as a tidy sum would invent a
 * relationship the ledger does not have, and the first person to notice they
 * do not add up would stop trusting all three.
 *
 * ## The method split is not a cash position
 *
 * "Cash received" is cash that came in today, not cash at hand — that balance
 * belongs to the Finance module and is read from the ledger. Every label here
 * says *received* for that reason, and each one's definition says it again.
 */
export function TodayCards({
  summary,
  canSeeMethods,
}: {
  readonly summary: CollectionSummary;
  /** The method split is a cash-handling figure; not every role needs it. */
  readonly canSeeMethods: boolean;
}) {
  return (
    <section aria-labelledby="today-heading" className="min-w-0 space-y-3">
      <h2 id="today-heading" className="text-base">
        Today
      </h2>

      <StatGrid>
        <StatCard
          label="Expected today"
          value={<Money amount={summary.expectedToday} />}
          secondary={`${String(summary.loansDueToday)} ${summary.loansDueToday === 1 ? 'loan' : 'loans'} · ${String(summary.clientsDueToday)} ${summary.clientsDueToday === 1 ? 'client' : 'clients'}`}
          metric="expected_today"
        />
        <StatCard
          label="Collected today"
          value={<Money amount={summary.collectedToday} />}
          secondary={`${String(summary.paymentsToday)} ${summary.paymentsToday === 1 ? 'payment' : 'payments'}`}
          metric="collected_today"
          tone={summary.collectedToday > 0 ? 'success' : 'neutral'}
        />
        <StatCard
          label="Still due today"
          value={<Money amount={summary.remainingToday} />}
          secondary={`${String(summary.loansSettledToday)} of ${String(summary.loansDueToday)} settled`}
          metric="remaining_today"
          tone={summary.remainingToday > 0 ? 'warning' : 'success'}
        />
        {summary.reversedTodayCount > 0 ? (
          <StatCard
            label="Reversed today"
            value={<Money amount={summary.reversedTodayAmount} />}
            secondary={`${String(summary.reversedTodayCount)} withdrawn`}
            metric="reversed_today_amount"
            tone="danger"
          />
        ) : null}
      </StatGrid>

      {/* One line, kept: 120,000 - 95,000 is not 40,000, and a reader who
          does that subtraction stops trusting all three figures. */}
      <p className="text-text-muted text-xs">
        <strong>Expected minus collected is not the same as still due today</strong> — a
        payment may settle an older collection or run ahead.
      </p>

      {canSeeMethods && summary.byMethod.length > 0 ? (
        <>
          <h3 className="text-text pt-1 text-sm font-semibold">
            Payments received today, by method
          </h3>
          <StatGrid>
            {summary.byMethod.map((method) => (
              <StatCard
                key={method.code}
                label={`${method.name} received`}
                value={<Money amount={method.amount} />}
                secondary={`${String(method.payments)} ${method.payments === 1 ? 'payment' : 'payments'}`}
                /*
                  A generated definition, not a `metric` key. Phase 7 §10: the
                  channels are rows, so there is no closed set of keys to look
                  a definition up under — and the definition that matters is
                  the same sentence for every channel, with its own name in it.
                  The warning the fixed keys carried is kept verbatim.
                */
                definition={`Money received today by ${method.name}. A receipt figure, not a balance: what the business now holds is the cash position in Finance, read from the ledger.`}
              />
            ))}
          </StatGrid>
          {/*
            The split is exhaustive by construction — the rows come from one
            `group by` over today's payments — so saying so is safe and spares
            a reader checking it by hand.
          */}
          <p className="text-text-muted text-xs">
            These add up to collected today. A method nobody used today is not shown.
          </p>
        </>
      ) : null}
    </section>
  );
}

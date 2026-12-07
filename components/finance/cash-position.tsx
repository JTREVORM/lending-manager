import { Banknote, Landmark, Radio, Smartphone, Truck, Wallet } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import { Card } from '@/components/ui/card';
import { Money } from '@/components/ui/money';
import { cn } from '@/lib/utils/cn';
import {
  cashKindLabel,
  type BranchCashPosition,
  type CashKindLabels,
} from '@/lib/domain/finance';
import { addUgx, sumUgx, toUgx, type UgxAmount } from '@/lib/domain/money';

/**
 * A glyph per kind, where there is an apt one.
 *
 * Phase 7, F17: keyed by `string` with a fallback rather than by a closed
 * union, because a kind the Owner registers later has a name and a floor but
 * no icon anybody chose for it. A wallet is the honest default — it says
 * "money" without claiming to know where.
 */
const ICONS: Readonly<Record<string, LucideIcon>> = {
  cash_at_hand: Banknote,
  mtn_mobile_money: Smartphone,
  airtel_money: Smartphone,
  bank: Landmark,
  in_transit: Truck,
  agency_float: Radio,
};

export interface CashPositionProps {
  readonly positions: readonly BranchCashPosition[];
  /**
   * What counts as low, per kind. A float below its threshold is flagged —
   * amber, and in words, because a cashier who cannot see the colour still
   * has to know before they set out for the day.
   */
  readonly lowBalances?: Readonly<Record<string, UgxAmount>>;
  /**
   * Display names for the cash kinds. Phase 7, F17: optional and rarely
   * needed, because each holding now carries the register's own `name`; it
   * stays for a caller that has newer labels than the rows it is rendering.
   */
  readonly kindLabels?: CashKindLabels;
  readonly className?: string;
}

/** One kind, totalled across the branches on screen. */
interface KindTotal {
  readonly cashKind: string;
  readonly name: string;
  readonly spendableAtCounter: boolean;
  readonly amount: UgxAmount;
}

/**
 * The kinds on screen, in the register's order, totalled across branches.
 *
 * Built from the rows rather than from a list of codes this file knows, so a
 * kind registered on the settings screen appears here with no code change.
 * Ordered by the register's `sort_order` and then by name, so two kinds that
 * were given the same order still land in a stable place instead of whichever
 * one the database returned first.
 */
function kindTotals(positions: readonly BranchCashPosition[]): readonly KindTotal[] {
  const byKind = new Map<string, { row: KindTotal; sortOrder: number }>();

  for (const position of positions) {
    for (const holding of position.holdings) {
      const seen = byKind.get(holding.cashKind);
      byKind.set(holding.cashKind, {
        sortOrder: holding.sortOrder,
        row: {
          cashKind: holding.cashKind,
          name: holding.name,
          spendableAtCounter: holding.spendableAtCounter,
          amount: addUgx(seen?.row.amount ?? toUgx(0), holding.balance),
        },
      });
    }
  }

  return [...byKind.values()]
    .sort((a, b) => a.sortOrder - b.sortOrder || a.row.name.localeCompare(b.row.name))
    .map((entry) => entry.row);
}

/**
 * Where the company's money is.
 *
 * Reads `branch_cash_position`, which reads the ledger. No figure on this
 * component is added up from payment rows: the whole point of Phase 10 was
 * that a cash balance is an accounting fact rather than a sum over
 * operational records, and a card that re-derived it would be a second
 * answer to a question that already has one.
 *
 * Phase 7 §10: a card per registered cash kind, not a card per kind this file
 * names. Kinds that are not spendable at the counter — agency float, cash in
 * transit — are shown only once there is a balance to show, and are grouped
 * after the spendable ones under a heading that says so. They are real assets
 * and real components of total liquidity, but a business that read them as
 * till cash would lend money it does not have.
 */
export function CashPosition({
  positions,
  lowBalances,
  kindLabels,
  className,
}: CashPositionProps) {
  if (positions.length === 0) return null;

  // One branch today. The per-branch row is rendered only when there is more
  // than one, because a breakdown of one thing repeats the cards above it.
  const multi = positions.length > 1;

  /**
   * The row's own name wins over `cashKindLabel`'s fallbacks, because it came
   * from the register in the same read as the balance. `kindLabels` still
   * overrides both, for a caller holding fresher labels than its rows.
   */
  const label = (code: string, name: string): string =>
    kindLabels?.[code] ?? (name === '' ? cashKindLabel(code) : name);

  const kinds = kindTotals(positions);
  const spendable = kinds.filter((k) => k.spendableAtCounter);
  // A kind that cannot be spent at the counter and holds nothing is left out
  // entirely: a business running no agency services sees the card it always
  // saw, with no empty "Agency float" beside it.
  const held = kinds.filter((k) => !k.spendableAtCounter && k.amount > 0);

  const total = sumUgx(positions.map((p) => p.totalLiquidity));

  return (
    <div className={cn('min-w-0 space-y-3', className)}>
      {/*
        An auto-fitting track rather than a column count: the number of cards
        is whatever is registered, and `xl:grid-cols-7` for a seventh kind
        would need a code change — exactly what §10 removes.
      */}
      <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]">
        {[...spendable, ...held].map(({ cashKind, name, spendableAtCounter, amount }) => {
          const Icon = ICONS[cashKind] ?? Wallet;
          const threshold = lowBalances?.[cashKind];
          // Only a spendable kind can be "running low": a float that is low is
          // a reason to buy more float, not a shortfall at the till, and
          // `notify_low_float` is where that lives.
          const low = spendableAtCounter && threshold !== undefined && amount < threshold;

          return (
            <Card key={cashKind} className="min-w-0 p-4">
              <div className="flex min-w-0 items-start justify-between gap-2">
                <p className="text-text-muted text-xs font-medium">
                  {label(cashKind, name)}
                </p>
                <Icon
                  aria-hidden="true"
                  className={cn(
                    'size-4 shrink-0',
                    low ? 'text-warning' : 'text-text-muted',
                  )}
                />
              </div>
              <p className="text-text mt-1 text-lg font-semibold tabular-nums">
                <Money amount={amount} />
              </p>
              {low ? (
                // Said in words as well as colour. A printed cash sheet is
                // black and white, and so is a colour-blind reader's screen.
                <p className="text-warning mt-1 text-[11px] font-medium">Running low</p>
              ) : !spendableAtCounter ? (
                <p className="text-text-muted mt-1 text-[11px]">
                  Not spendable at the counter
                </p>
              ) : null}
            </Card>
          );
        })}

        <Card className="bg-surface-sunken min-w-0 p-4">
          <div className="flex min-w-0 items-start justify-between gap-2">
            <p className="text-text-muted text-xs font-medium">Total liquidity</p>
            <Wallet aria-hidden="true" className="text-accent size-4 shrink-0" />
          </div>
          <p className="text-text mt-1 text-lg font-semibold tabular-nums">
            <Money amount={total} />
          </p>
          <p className="text-text-muted mt-1 text-[11px]">
            {multi
              ? `Across ${String(positions.length)} branches`
              : positions[0]?.branchName}
          </p>
        </Card>
      </div>

      {multi ? (
        <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {positions.map((position) => (
            <Card key={position.branchId} className="min-w-0 p-4">
              <p className="text-text text-sm font-semibold">{position.branchName}</p>
              <dl className="mt-2 space-y-1">
                {position.holdings
                  // A branch's own breakdown drops a kind it does not hold and
                  // cannot spend, for the reason above; a spendable kind keeps
                  // its zero, so the lines read the same at every branch.
                  .filter((h) => h.spendableAtCounter || h.balance > 0)
                  .map((holding) => (
                    <div
                      key={holding.cashKind}
                      className="flex min-w-0 justify-between gap-2 text-xs"
                    >
                      <dt className="text-text-muted truncate">
                        {label(holding.cashKind, holding.name)}
                      </dt>
                      <dd className="text-text shrink-0 tabular-nums">
                        <Money amount={holding.balance} />
                      </dd>
                    </div>
                  ))}
              </dl>
            </Card>
          ))}
        </div>
      ) : null}
    </div>
  );
}

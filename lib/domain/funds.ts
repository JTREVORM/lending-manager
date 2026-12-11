/**
 * What the business can actually lend, as a reading of
 * `cash_account_availability`.
 *
 * ## Three figures, never one
 *
 * Decision A gave every cash account three: `booked` is what the ledger says,
 * `pendingConfirmation` is money recorded as received that no second officer
 * has counted yet, and `available` is the difference — the only one a payout
 * is measured against. The Owner's dashboard shows all three, because the
 * complaint this module answers is that one figure called "funds" is read as
 * all three at once.
 *
 * ## Why there is a total here when `CashAvailability` refuses one
 *
 * `components/finance/cash-availability.tsx` deliberately shows no total: on
 * the Finance screen the question is "can this account pay this out", and a
 * branch-wide figure is exactly what somebody would wrongly reason from.
 *
 * The dashboard asks a different question — "how much is there to lend at
 * all" — and the Owner has to be able to answer it without adding up a grid
 * of accounts by hand. So the total exists, it is labelled as the business's
 * position rather than a funding source, and the card that shows it says in
 * words that a disbursement is still measured against the one account the
 * money leaves. The arithmetic is here, pure and tested, and nothing in it
 * decides what may be paid out; `assert_cash_funds_available` does that, per
 * account, in the database.
 *
 * ## Which accounts count
 *
 * Only accounts whose cash kind is `spendable_at_counter`, read from the kind
 * register rather than named here. That is the same test
 * `assert_spendable_account` applies to a disbursement's funding account, so
 * the total counts exactly the money a loan could come out of: agency float
 * is a provider's money and cash in transit is not spendable until the bank
 * clears it, and neither is lending funds.
 *
 * An empty list of spendable kinds yields a zero total, which is why the
 * caller treats a failed register read as "could not be read" rather than
 * passing an empty list in.
 */

import { sumUgx, toUgx, type UgxAmount } from '@/lib/domain/money';
import type { CashAccountAvailability } from '@/lib/domain/finance';

export interface LendingFundsPosition {
  /** What the ledger says those accounts hold. */
  readonly ledgerBalance: UgxAmount;
  /** Received and recorded, not yet confirmed by a second officer. */
  readonly awaitingConfirmation: UgxAmount;
  /** Ledger balance less the unconfirmed receipts. What may be lent out. */
  readonly availableForLending: UgxAmount;
  /** How many receipts are waiting for a confirmation. */
  readonly receiptsAwaitingConfirmation: number;
  /** How many cash accounts were counted, so a reader can tell zero from none. */
  readonly accountsCounted: number;
}

/**
 * Add up the accounts a loan could be disbursed from.
 *
 * Nothing is recomputed: each account's three figures are the view's own, and
 * this adds them. `availableForLending` is summed from the accounts' own
 * `available` rather than taken as the difference of the two totals, so the
 * figure on screen is the sum of the figures the database decided.
 */
export function summariseLendingFunds(
  accounts: readonly CashAccountAvailability[],
  spendableKinds: readonly string[],
): LendingFundsPosition {
  const counted = accounts.filter((account) => spendableKinds.includes(account.cashKind));

  return {
    ledgerBalance: sumUgx(counted.map((account) => account.booked)),
    awaitingConfirmation: sumUgx(counted.map((account) => account.pendingConfirmation)),
    availableForLending: sumUgx(counted.map((account) => account.available)),
    receiptsAwaitingConfirmation: counted.reduce(
      (total, account) => total + account.pendingReceipts,
      0,
    ),
    accountsCounted: counted.length,
  };
}

/**
 * How much of what borrowers owe has been repaid, for a progress bar.
 *
 * ## Why the denominator is collected plus outstanding
 *
 * Not the contractual expectation. `contractual_expected` is the sum of
 * `loans.total_expected_repayment` and excludes late-payment charges, so a
 * book with penalties on it would show more collected than was ever expected
 * — a bar past 100%, which reads as a mistake. Collected plus outstanding is
 * the whole of what has been and remains to be paid, penalties included, and
 * both halves come from `loan_balances`, so the two percentages always sum to
 * 100 and neither can exceed it.
 *
 * ## Why they are whole numbers that add to 100
 *
 * `remaining` is 100 less `collected`, not its own rounding of the ratio.
 * Rounding each independently produces pairs reading "67% collected, 34%
 * remaining", and a reader who notices is right to distrust the whole card.
 *
 * A book with nothing lent and nothing owed has no percentage to report:
 * `basis` is zero and the caller shows no bar rather than a full or an empty
 * one. Nought collected of nought is not "none repaid" — it is a question
 * that does not apply.
 */
export interface RepaymentProgress {
  readonly collectedPercent: number;
  readonly remainingPercent: number;
  /** Collected plus outstanding — what the percentages are of. */
  readonly basis: UgxAmount;
}

export function repaymentProgress(
  collected: UgxAmount,
  outstanding: UgxAmount,
): RepaymentProgress {
  const basis = toUgx(collected + outstanding);

  if (basis <= 0) {
    return { collectedPercent: 0, remainingPercent: 0, basis };
  }

  const collectedPercent = Math.min(
    100,
    Math.max(0, Math.round((collected / basis) * 100)),
  );

  return {
    collectedPercent,
    remainingPercent: 100 - collectedPercent,
    basis,
  };
}

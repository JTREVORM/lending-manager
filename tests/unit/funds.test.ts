import { describe, expect, it } from 'vitest';

import { repaymentProgress, summariseLendingFunds } from '@/lib/domain/funds';
import { toUgx } from '@/lib/domain/money';
import type { CashAccountAvailability } from '@/lib/domain/finance';

/**
 * The two derived figures the Owner's dashboard adds, and the only two it has.
 *
 * Everything else on that screen is a database column rendered as it arrived.
 * These are arithmetic over such columns, so they are here, pure, with the
 * cases that would otherwise be wrong on screen: an account the business may
 * not lend from counted in, a bar past 100%, and two percentages that do not
 * add up.
 */

function account(
  overrides: Partial<CashAccountAvailability> = {},
): CashAccountAvailability {
  return {
    accountId: 'acc-1',
    code: '1010-BR01',
    name: 'Cash at Hand — Main',
    cashKind: 'cash_at_hand',
    branchId: 'branch-1',
    booked: toUgx(0),
    pendingConfirmation: toUgx(0),
    available: toUgx(0),
    pendingReceipts: 0,
    ...overrides,
  };
}

describe('summariseLendingFunds', () => {
  const spendable = ['cash_at_hand', 'mtn_mobile_money', 'bank'];

  it('adds up the three figures of every spendable account', () => {
    const position = summariseLendingFunds(
      [
        account({
          booked: toUgx(500_000),
          pendingConfirmation: toUgx(120_000),
          available: toUgx(380_000),
          pendingReceipts: 2,
        }),
        account({
          accountId: 'acc-2',
          cashKind: 'bank',
          booked: toUgx(2_000_000),
          available: toUgx(2_000_000),
        }),
      ],
      spendable,
    );

    expect(position.ledgerBalance).toBe(2_500_000);
    expect(position.awaitingConfirmation).toBe(120_000);
    expect(position.availableForLending).toBe(2_380_000);
    expect(position.receiptsAwaitingConfirmation).toBe(2);
    expect(position.accountsCounted).toBe(2);
  });

  it('leaves out an account a loan could not be paid out of', () => {
    // Agency float is the provider's money and cash in transit is not
    // spendable until the bank clears it. Counting either would tell the Owner
    // they can lend money that is not theirs to lend.
    const position = summariseLendingFunds(
      [
        account({ booked: toUgx(100_000), available: toUgx(100_000) }),
        account({
          accountId: 'acc-float',
          cashKind: 'agency_float',
          booked: toUgx(9_000_000),
          available: toUgx(9_000_000),
        }),
        account({
          accountId: 'acc-transit',
          cashKind: 'in_transit',
          booked: toUgx(4_000_000),
          available: toUgx(4_000_000),
        }),
      ],
      spendable,
    );

    expect(position.availableForLending).toBe(100_000);
    expect(position.ledgerBalance).toBe(100_000);
    expect(position.accountsCounted).toBe(1);
  });

  it('counts nothing when the register names no spendable kind', () => {
    // Which is why the caller treats a failed register read as "could not be
    // read" rather than handing an empty list in: the arithmetic is right and
    // the answer would still be a lie.
    const position = summariseLendingFunds(
      [account({ booked: toUgx(500_000), available: toUgx(500_000) })],
      [],
    );

    expect(position.availableForLending).toBe(0);
    expect(position.accountsCounted).toBe(0);
  });

  it('takes available from the accounts rather than from the two totals', () => {
    // Deliberately inconsistent input: a view row whose available is not its
    // booked less its pending. The sum follows the rows, because the rows are
    // what the database decided.
    const position = summariseLendingFunds(
      [
        account({
          booked: toUgx(1_000_000),
          pendingConfirmation: toUgx(250_000),
          available: toUgx(600_000),
        }),
      ],
      ['cash_at_hand'],
    );

    expect(position.availableForLending).toBe(600_000);
  });

  it('reports a real zero with its account count, so none is not nothing', () => {
    const position = summariseLendingFunds([account()], ['cash_at_hand']);

    expect(position.availableForLending).toBe(0);
    expect(position.accountsCounted).toBe(1);
  });
});

describe('repaymentProgress', () => {
  it('splits collected and remaining over both of them together', () => {
    const progress = repaymentProgress(toUgx(151_500_000), toUgx(77_500_000));

    expect(progress.basis).toBe(229_000_000);
    expect(progress.collectedPercent).toBe(66);
    expect(progress.remainingPercent).toBe(34);
  });

  it('always has the two percentages summing to exactly 100', () => {
    // Rounding each half independently produces "67% collected, 34%
    // remaining", and a reader who notices is right to distrust the card.
    for (const [collected, outstanding] of [
      [1, 2],
      [1, 199],
      [333, 667],
      [7, 13],
      [999_999, 1],
      [50, 50],
    ] as const) {
      const progress = repaymentProgress(toUgx(collected), toUgx(outstanding));
      expect(
        progress.collectedPercent + progress.remainingPercent,
        `${String(collected)} of ${String(collected + outstanding)}`,
      ).toBe(100);
    }
  });

  it('is 100% collected when nothing is owed, and 0% when nothing is paid', () => {
    expect(repaymentProgress(toUgx(5_000_000), toUgx(0)).collectedPercent).toBe(100);
    expect(repaymentProgress(toUgx(0), toUgx(5_000_000)).collectedPercent).toBe(0);
    expect(repaymentProgress(toUgx(0), toUgx(5_000_000)).remainingPercent).toBe(100);
  });

  it('reports no basis at all for a book with nothing lent and nothing owed', () => {
    // Nought collected of nought is not "none repaid" — it is a question that
    // does not apply, and the card shows no bar for it.
    const progress = repaymentProgress(toUgx(0), toUgx(0));

    expect(progress.basis).toBe(0);
    expect(progress.collectedPercent).toBe(0);
    expect(progress.remainingPercent).toBe(0);
  });

  it('never exceeds 100%, even where the two figures disagree', () => {
    // Penalties raised and settled in the same book make collected exceed the
    // contractual expectation; the bar is still a proportion of the whole.
    const progress = repaymentProgress(toUgx(10_000_000), toUgx(1));

    expect(progress.collectedPercent).toBeLessThanOrEqual(100);
    expect(progress.remainingPercent).toBeGreaterThanOrEqual(0);
  });
});

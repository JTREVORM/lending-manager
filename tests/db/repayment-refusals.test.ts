import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { deleteTestUsers } from '../helpers/auth-fixtures';
import {
  createDraftLoan,
  createLoanScenario,
  deleteTestLoans,
  disburseLoan,
  type LoanScenario,
} from '../helpers/loan-fixtures';
import {
  deleteTestPayments,
  newIdempotencyKey,
  postPayment,
  readAllocations,
  readLedger,
  tryPostPayment,
} from '../helpers/payment-fixtures';
import {
  closePool,
  hasDatabase,
  query,
  queryOne,
  setTestBusinessClock,
  skipReason,
} from '../helpers/db';

/**
 * Recording a repayment through each channel the business offers, and being
 * told why when one is refused.
 *
 * ## Why this suite exists
 *
 * On 9 December 2026 an Owner tried five times in seven minutes to record an
 * Airtel Money repayment of UGX 44,000 and was told, each time, "That action
 * is not permitted on this record." The refusal was correct — the transaction
 * reference typed in had already been recorded against an earlier Airtel
 * payment that evening, and one network transaction is one payment. What was
 * wrong is that the sentence `post_payment` raises, which names the reference
 * and would have ended the incident in ten seconds, never reached the screen:
 * `mapDatabaseError` collapsed every `P0001` into one generic line.
 *
 * So the assertions below are about two things at once. That a repayment
 * posts correctly through all four channels — allocation, ledger, balance,
 * receipt — and that when one is refused the refusal *says what to change*.
 * The second half is the regression: a future change that silences the
 * database's own sentence fails here rather than at a counter.
 *
 * ## The loan used throughout
 *
 * UGX 100,000 over one month at 15%, collected every three days: ten
 * collections of UGX 11,500 (principal 10,000, interest 1,500), totalling
 * UGX 115,000. The same round figures `payment-posting.test.ts` uses, so a
 * wrong allocation is obvious on sight.
 */
const fixtureNow = new Date('2026-10-01T07:00:00Z');
const describeDb = hasDatabase ? describe : describe.skip;

if (!hasDatabase) {
  describe('repayment refusal suite', () => {
    it.skip(`skipped — ${skipReason}`, () => undefined);
  });
}

async function tenCollectionLoan(): Promise<{
  readonly scenario: LoanScenario;
  readonly loanId: string;
}> {
  const scenario = await createLoanScenario();
  const loanId = await createDraftLoan(scenario.clientId, {
    principal: 100_000,
    termMonths: 1,
    frequency: 'every_3_days',
  });
  await disburseLoan(loanId, scenario, fixtureNow);
  return { scenario, loanId };
}

/** The cash account a posted repayment debited, by its ledger code. */
async function receivingAccountCode(paymentId: string): Promise<string> {
  const row = await queryOne<{ code: string }>(
    `select a.code
       from public.journal_entries e
       join public.journal_lines l on l.entry_id = e.id
       join public.ledger_accounts a on a.id = l.account_id
      where e.source_type = 'loan_repayment'
        and e.source_id = $1
        and l.debit > l.credit`,
    [paymentId],
  );

  return row.code;
}

describeDb('recording a repayment through each channel', () => {
  beforeAll(async () => {
    await setTestBusinessClock(fixtureNow);
    await deleteTestPayments();
    await deleteTestLoans();
    await deleteTestUsers();
  });

  afterAll(async () => {
    await deleteTestPayments();
    await deleteTestLoans();
    await deleteTestUsers();
    await closePool();
  });

  it('posts, allocates and banks one collection through all four channels', async () => {
    const { scenario, loanId } = await tenCollectionLoan();

    // One collection each, in channel order. The reference is the network's
    // on the three channels that have one, and must not be present on Cash.
    const channels = [
      { method: 'cash', reference: null, account: '1010' },
      { method: 'mtn_mobile_money', reference: 'MTN-RP-0001', account: '1020' },
      { method: 'airtel_money', reference: 'AIRTEL-RP-0001', account: '1030' },
      { method: 'bank', reference: 'BANKSLIP-RP-0001', account: '1040' },
    ] as const;

    let paid = 0;

    for (const channel of channels) {
      const paymentId = await postPayment(loanId, scenario.secretary, {
        amount: 11_500,
        method: channel.method,
        externalReference: channel.reference,
        businessNow: fixtureNow.toISOString(),
      });

      paid += 11_500;

      // The allocation: one whole collection, interest before principal.
      const allocations = await readAllocations(paymentId);
      expect(allocations, channel.method).toHaveLength(1);
      expect(allocations[0]?.allocatedAmount, channel.method).toBe(11_500);
      expect(allocations[0]?.allocatedInterest, channel.method).toBe(1_500);
      expect(allocations[0]?.allocatedPrincipal, channel.method).toBe(10_000);

      // The ledger: the money landed in the account that channel belongs to,
      // not in the till for all four.
      expect(await receivingAccountCode(paymentId), channel.method).toMatch(
        new RegExp(`^${channel.account}-`),
      );

      // The receipt: the balances frozen on the payment are the balances the
      // loan actually moved between.
      const receipt = await queryOne<{ before: string; after: string; number: string }>(
        `select outstanding_before::text as before,
                outstanding_after::text  as after,
                payment_number           as number
           from public.loan_payments where id = $1`,
        [paymentId],
      );

      expect(Number(receipt.before) - Number(receipt.after), channel.method).toBe(11_500);
      expect(receipt.number, channel.method).toMatch(/^PAY\d{6}$/);
    }

    const ledger = await readLedger(loanId);
    expect(ledger.totalPaid).toBe(paid);
    expect(ledger.outstanding).toBe(115_000 - paid);
    expect(ledger.postedPaymentCount).toBe(4);
    expect(ledger.status).toBe('active');
  });

  it('refuses a reference already recorded, and names it', async () => {
    // The 9 December 2026 incident. A counter that types the date as the
    // Airtel reference reuses it on the next borrower; one network
    // transaction is one payment, so the second is refused.
    const first = await tenCollectionLoan();
    const second = await tenCollectionLoan();

    await postPayment(first.loanId, first.scenario.secretary, {
      amount: 11_500,
      method: 'airtel_money',
      externalReference: '09122026',
      businessNow: fixtureNow.toISOString(),
    });

    const refused = await tryPostPayment(second.loanId, second.scenario.secretary, {
      amount: 11_500,
      method: 'airtel_money',
      externalReference: '09122026',
      businessNow: fixtureNow.toISOString(),
    });

    expect(refused.ok).toBe(false);
    // The sentence has to carry the reference. "That action is not permitted"
    // is what the counter was shown for seven minutes, and it named nothing
    // they could change.
    expect(refused.message).toContain('09122026');
    expect(refused.message).toContain('already been recorded');

    // And nothing was written: the second loan is untouched.
    const ledger = await readLedger(second.loanId);
    expect(ledger.postedPaymentCount).toBe(0);
    expect(ledger.outstanding).toBe(115_000);
  });

  it('scopes that rule to one channel, so an Airtel and an MTN reference may match', async () => {
    const { scenario, loanId } = await tenCollectionLoan();

    await postPayment(loanId, scenario.secretary, {
      amount: 11_500,
      method: 'airtel_money',
      externalReference: 'SHARED-SHAPE-7781',
      businessNow: fixtureNow.toISOString(),
    });

    const other = await tryPostPayment(loanId, scenario.secretary, {
      amount: 11_500,
      method: 'mtn_mobile_money',
      externalReference: 'SHARED-SHAPE-7781',
      businessNow: fixtureNow.toISOString(),
    });

    expect(other.ok, other.message).toBe(true);
    expect((await readLedger(loanId)).postedPaymentCount).toBe(2);
  });

  it('refuses a mobile money payment with no reference, and says which channel', async () => {
    const { scenario, loanId } = await tenCollectionLoan();

    const refused = await tryPostPayment(loanId, scenario.secretary, {
      amount: 11_500,
      method: 'airtel_money',
      externalReference: null,
      businessNow: fixtureNow.toISOString(),
    });

    expect(refused.ok).toBe(false);
    expect(refused.message).toContain('Airtel Money');
    expect(refused.message).toContain('external reference');
  });

  it('records one payment, not two, when the same submission arrives twice', async () => {
    const { scenario, loanId } = await tenCollectionLoan();
    const key = newIdempotencyKey();

    const first = await postPayment(loanId, scenario.secretary, {
      amount: 11_500,
      method: 'cash',
      idempotencyKey: key,
      businessNow: fixtureNow.toISOString(),
    });

    const second = await postPayment(loanId, scenario.secretary, {
      amount: 11_500,
      method: 'cash',
      idempotencyKey: key,
      businessNow: fixtureNow.toISOString(),
    });

    expect(second).toBe(first);

    const ledger = await readLedger(loanId);
    expect(ledger.postedPaymentCount).toBe(1);
    expect(ledger.totalPaid).toBe(11_500);

    // One journal entry too: a second would double the day's banking.
    const entries = await query(
      `select 1 from public.journal_entries
        where source_type = 'loan_repayment' and source_id = $1`,
      [first],
    );
    expect(entries).toHaveLength(1);
  });

  it('lets the Owner, the Manager and the Secretary each record one', async () => {
    // Their existing capability, re-proved against the database rather than
    // against the permission table: `post_payment` checks
    // `payments:create` itself.
    const { scenario, loanId } = await tenCollectionLoan();

    for (const actor of [scenario.owner, scenario.manager, scenario.secretary]) {
      const outcome = await tryPostPayment(loanId, actor, {
        amount: 11_500,
        method: 'cash',
        businessNow: fixtureNow.toISOString(),
      });

      expect(outcome.ok, outcome.message).toBe(true);
    }

    expect((await readLedger(loanId)).postedPaymentCount).toBe(3);
  });
});

import type { Browser, Page } from '@playwright/test';

import {
  expect,
  expectNoErrorBoundary,
  queryHarness,
  queryHarnessOne,
  resetRateLimits,
  test,
  visit,
} from './fixtures';
import { evidence } from './evidence';
import { choose, formWithButton, signedIn, suffix } from './phase7-agency';

/**
 * Decision OD-5, through the counter — the two ways a withdrawal fee crosses
 * it, and what the books say afterwards.
 *
 * ## What this file is for
 *
 * The database has carried this since Phase 4E: the `customer_fee_mode`
 * column, both check constraints, the second cash line in
 * `post_agency_transaction()` and the `p_customer_fee_mode` argument on
 * `create_agency_transaction()`. `tests/db/agency-money-foundation` asserts
 * every one of them. The counter form was the single caller that never passed
 * the argument, so every fee a cashier recorded arrived as NULL — and NULL
 * means `deduct_from_payout`.
 *
 * A fee physically collected was therefore booked as deducted. Nothing
 * complained, because the net effect on the drawer is identical: the till
 * still reconciled, the entry still balanced, the trial balance still tied.
 * What was wrong was the **gross** — a day of separately collected fees
 * understates both the cash paid out and the cash received by the same amount,
 * and a physical count reconciles against movements, not against the net.
 *
 * So the database tests could not have caught this and did not: they call the
 * function directly, with the argument the form was failing to send. Only a
 * browser recording an actual transaction answers the question, which is what
 * this file does.
 *
 * ## Why the figures are not round
 *
 * A fee of 500 against 50,000 produces a payout of 49,500 — and 49,500 is also
 * what a hard-coded 1%, a mis-signed commission or several arithmetic slips
 * would produce. Every amount here is therefore chosen so no two legs of the
 * journal are the same number, and the assertions name each leg. A total that
 * balances is not evidence that the money went where it should.
 *
 * ## What it reconciles, and why each one is asked separately
 *
 * The customer's payout, the cash movements, the electronic float, the fee
 * income, the general ledger, the trial balance and a reversal. Taken
 * together they are the only way to tell the two modes apart: every single
 * one of them except the *cash movements* and the *journal lines* reads
 * identically whichever mode was used.
 */

/** 150bp on the seeded Mobile Money partner, computed as the engine does. */
const commissionOn = (principal: number): number =>
  Math.trunc((principal * 150 + 5000) / 10000);

/** The deducted case: the customer receives the amount less the fee. */
const DEDUCTED = { principal: 47_300, fee: 1_900 } as const;
/** The collected case: the customer receives all of it and hands the fee back. */
const COLLECTED = { principal: 52_700, fee: 2_300 } as const;
/** A withdrawal with no fee at all, which must keep its single cash line. */
const FREE = { principal: 31_100, fee: 0 } as const;
/** A deposit, whose fee is always on top and carries no mode. */
const DEPOSIT = { principal: 18_700, fee: 1_300 } as const;

const WITHDRAWAL_SERVICE = /MTN Mobile Money \(demonstration\) — Cash out of a wallet/i;
const DEPOSIT_SERVICE = /MTN Mobile Money \(demonstration\) — Cash in to a wallet/i;
const BRANCH = /BR2601/;

/**
 * The seeded till, named rather than taken as the select's first option.
 *
 * Every figure below is asserted against one ledger account,
 * `1320.DEMO_MTN.BR2601`, which is the float account of the till the seed
 * calls `main`. Taking `option:first-child` instead tied this spec to the
 * order the till list happens to arrive in, and that order is not this
 * spec's to control: a scenario running earlier in the same worker opens a
 * second DEMO_MTN till at this branch, which then sorts first, and [FM-2]
 * failed in CI reporting `1320.DEMO_MTN.BR2601.T2` for a posting that was
 * otherwise exactly right. Naming the till asserts the account the figures
 * belong to.
 */
const TILL = /^main —/;

const reference = (tag: string): string => `${tag}-${suffix().toUpperCase()}`;

test.describe.configure({ timeout: 180_000 });

test.beforeEach(async () => {
  await resetRateLimits();
});

interface Leg {
  readonly code: string;
  readonly debit: number;
  readonly credit: number;
  readonly memo: string;
}

/** Every leg of an entry, in the order the engine wrote them. */
async function legsOf(entryId: string): Promise<readonly Leg[]> {
  const rows = await queryHarness<{
    code: string;
    debit: string;
    credit: string;
    memo: string | null;
  }>(
    `select la.code, jl.debit::text as debit, jl.credit::text as credit, jl.memo
       from public.journal_lines jl
       join public.ledger_accounts la on la.id = jl.account_id
      where jl.entry_id = $1
      order by jl.line_number`,
    [entryId],
  );
  return rows.map((r) => ({
    code: r.code,
    debit: Number(r.debit),
    credit: Number(r.credit),
    memo: r.memo ?? '',
  }));
}

/** The balance of one ledger account, as the ledger itself computes it. */
async function balanceOf(code: string): Promise<number> {
  const row = await queryHarnessOne<{ amount: string }>(
    `select coalesce(sum(jl.debit - jl.credit), 0)::text as amount
       from public.ledger_accounts la
       join public.journal_lines jl on jl.account_id = la.id
      where la.code = $1`,
    [code],
  );
  return Number(row.amount);
}

/** Debits and credits across the whole book — the trial balance. */
async function trialBalance(): Promise<{ debits: number; credits: number }> {
  const row = await queryHarnessOne<{ debits: string; credits: string }>(
    `select coalesce(sum(debit), 0)::text  as debits,
            coalesce(sum(credit), 0)::text as credits
       from public.journal_lines`,
  );
  return { debits: Number(row.debits), credits: Number(row.credits) };
}

/** The accounts this scenario moves: cash, the MTN float, fee income, both commission legs. */
const WATCHED = ['1010-BR2601', '1320.DEMO_MTN.BR2601', '4570', '1310', '4510'] as const;

async function snapshot(): Promise<Record<string, number>> {
  const entries = await Promise.all(
    WATCHED.map(async (code) => [code, await balanceOf(code)] as const),
  );
  return Object.fromEntries(entries);
}

/**
 * Record one withdrawal at the counter, choosing how the fee crossed it.
 *
 * `feeMode` is the thing under test, so it is chosen through the select rather
 * than posted as a value: an option the form does not render is a mode the
 * counter cannot choose, however well the database supports it.
 */
async function recordWithdrawal(
  page: Page,
  options: {
    readonly service: RegExp;
    readonly principal: number;
    readonly fee: number;
    readonly feeMode?: 'deduct_from_payout' | 'collect_separately';
    readonly providerReference: string;
  },
): Promise<void> {
  await visit(page, '/agency/record');
  await expectNoErrorBoundary(page);

  const form = formWithButton(page, /^record transaction$/i);
  const branch = form.getByLabel(/^Branch$/i);
  if ((await branch.count()) > 0) await choose(form, /^Branch$/i, BRANCH);
  await choose(form, /^Service$/i, options.service);

  const till = form.getByLabel(/^Float till$/i);
  if ((await till.count()) > 0) await choose(form, /^Float till$/i, TILL);

  await form.getByLabel(/^Amount \(UGX\)/i).fill(String(options.principal));

  if (options.feeMode !== undefined) {
    // The control the correction adds. It is the fee's first question, so the
    // amount box does not exist until one of the charging answers is given.
    await form.getByLabel(/^Customer fee$/i).selectOption(options.feeMode);
    await form.getByLabel(/^Fee amount \(UGX\)/i).fill(String(options.fee));
  }

  await form.getByLabel(/^Customer identifier/i).fill(`+25677${suffix()}`.slice(0, 13));
  await form.getByLabel(/^Provider reference/i).fill(options.providerReference);

  await form.getByRole('button', { name: /^record transaction$/i }).click();
  await expect(page.getByText(/recorded/i).first()).toBeVisible({ timeout: 20_000 });
}

/** Open a transaction by its provider reference, from the register. */
async function openByReference(page: Page, ref: string): Promise<string> {
  const row = await queryHarnessOne<{ id: string }>(
    `select id::text as id from public.agency_transactions where provider_reference = $1`,
    [ref],
  );
  await visit(page, `/agency/history/${row.id}`);
  await expectNoErrorBoundary(page);
  return row.id;
}

/** Send a draft for verification, as the officer who recorded it. */
async function sendForVerification(page: Page, ref: string): Promise<void> {
  await openByReference(page, ref);
  await page.getByRole('button', { name: /^send for verification$/i }).click();
  await expect(page.getByText(/verification|sent/i).first()).toBeVisible({
    timeout: 20_000,
  });
}

/** Verify it as a second officer, which is what writes the journal. */
async function verifyAndPost(page: Page, ref: string): Promise<void> {
  await visit(page, '/agency/pending');
  await expectNoErrorBoundary(page);
  await openByReference(page, ref);
  await page.getByRole('button', { name: /^verify and post$/i }).click();

  // Asserted on the outcome rather than on a message, for two reasons found
  // here.
  //
  // A bare /posted/i is what the neighbouring specs use, and it matches this
  // page's own "Journal entry — Not posted". It is therefore true before the
  // button is pressed: a refusal reads as a success, and this file first
  // reported a posting that had not happened.
  //
  // The action's own sentence does not work either. Verification is
  // status-gated, so a successful post revalidates the page, the form
  // unmounts, and the success alert goes with it — there is nothing left to
  // read. What is left is the journal entry the posting created, and its
  // absence is the only thing that distinguishes the two outcomes.
  await expect(page.getByText(/Not posted/i)).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByRole('button', { name: /^verify and post$/i })).toHaveCount(0);
}

/**
 * Release the day's takings, so the till has cash available to pay out.
 *
 * Phase 5's cash control: money taken at the counter is booked but
 * unavailable until a drawer has been counted and confirmed, and a withdrawal
 * is a payout. Without this the seeded branch holds 187,351 booked and nothing
 * available, and `assert_cash_available()` correctly refuses every withdrawal
 * here — which is the control working, not a defect, and is how this file
 * first failed.
 *
 * Every receipt but the last two, which is how `phase7-counter.write` does it:
 * `cash-sufficiency.write.spec.ts` opens on the seed having takings left to
 * count, and leaning on file order is how one scenario's housekeeping becomes
 * another's failure.
 */
async function releaseCash(page: Page): Promise<void> {
  await visit(page, '/finance/receipts');
  await expectNoErrorBoundary(page);
  const boxes = page.getByRole('group', { name: /awaiting confirmation/i });
  if ((await boxes.count()) === 0) return;
  const all = boxes.getByRole('checkbox');
  const count = await all.count();
  const take = Math.max(1, count - 2);
  for (let index = 0; index < take; index += 1) await all.nth(index).check();
  await page.getByRole('button', { name: /^confirm \d+ receipts?$/i }).click();
  await expect(page.getByText(/confirmed|released/i).first()).toBeVisible({
    timeout: 20_000,
  });
}

/**
 * Put enough in the drawer to pay these withdrawals out, and no more.
 *
 * `assert_cash_available` refuses a payout the drawer cannot cover, which is
 * the rule working rather than a fault to route around. But what this spec
 * needs is cash it has itself arranged: `releaseCash` only confirms receipts
 * that are already sitting there, so on a fresh seed with none it frees
 * nothing, and this spec then passed or failed on how much cash *other*
 * scenarios happened to leave in the till. In CI, where the whole suite runs
 * first, there was plenty; run alone against a new stack there was 40,000
 * against the 131,100 these six scenarios pay out.
 *
 * So the shortfall is funded the way the business funds a new branch, and the
 * way `fundTillForLoan` already does it for a disbursement: opening capital,
 * Dr the branch till / Cr 3000 Owner Capital, for the shortfall only, through
 * the harness connection because there is no capital-injection screen and
 * inventing one for a test would be inventing a product.
 */
async function fundTheDrawer(needed: number): Promise<void> {
  await queryHarness(
    `select public.post_journal(
              b.id, public.business_date(), 'Opening capital for the branch',
              'opening_balance', null, null, null,
              jsonb_build_array(
                jsonb_build_object('account_id', g.till, 'debit', g.shortfall, 'credit', 0),
                jsonb_build_object('account_id', public.ledger_account_by_code('3000'),
                                   'debit', 0, 'credit', g.shortfall)
              ))
       from public.branches b
       cross join lateral (
         select public.branch_cash_account(b.id, 'cash_at_hand') as till
       ) t
       cross join lateral (
         select t.till as till,
                greatest($1::bigint
                           - public.cash_account_available_balance(t.till), 0)::bigint
                  as shortfall
       ) g
      where b.branch_code = 'BR2601' and g.shortfall > 0`,
    [needed],
  );
}

/** Take one transaction from the counter all the way to a posted journal. */
async function throughTheCounter(
  browser: Browser,
  options: {
    readonly service: RegExp;
    readonly principal: number;
    readonly fee: number;
    readonly feeMode?: 'deduct_from_payout' | 'collect_separately';
    readonly providerReference: string;
    readonly shot?: string;
  },
): Promise<void> {
  await signedIn(browser, 'secretary', async (page) => {
    await recordWithdrawal(page, options);
    if (options.shot !== undefined) await evidence(page, options.shot, 'phase-7');
    await sendForVerification(page, options.providerReference);
  });
  await signedIn(browser, 'manager', async (page) => {
    await verifyAndPost(page, options.providerReference);
  });
}

/** The posted row and its journal entry. */
async function postedRow(ref: string): Promise<{
  readonly id: string;
  readonly status: string;
  readonly principal: number;
  readonly fee: number;
  readonly mode: string | null;
  readonly entry: string;
}> {
  const row = await queryHarnessOne<{
    id: string;
    status: string;
    principal: string;
    fee: string;
    mode: string | null;
    entry: string;
  }>(
    `select id::text as id, status, principal_amount::text as principal,
            customer_fee::text as fee, customer_fee_mode as mode,
            journal_entry_id::text as entry
       from public.agency_transactions where provider_reference = $1`,
    [ref],
  );
  return {
    id: row.id,
    status: row.status,
    principal: Number(row.principal),
    fee: Number(row.fee),
    mode: row.mode,
    entry: row.entry,
  };
}

test.describe.serial('OD-5 — a withdrawal fee, deducted and collected', () => {
  const deducted = reference('FMDED');
  const collected = reference('FMCOL');
  const free = reference('FMFREE');
  const deposited = reference('FMDEP');

  let before: Record<string, number> = {};
  let afterDeducted: Record<string, number> = {};
  let afterCollected: Record<string, number> = {};

  test('[FM-1] the counter offers no fee mode where the database refuses one', async ({
    browser,
  }) => {
    await signedIn(browser, 'secretary', async (page) => {
      await visit(page, '/agency/record');
      await expectNoErrorBoundary(page);
      const form = formWithButton(page, /^record transaction$/i);
      await choose(form, /^Branch$/i, BRANCH);

      // A deposit's fee is always paid over and above the amount deposited, so
      // `create_agency_transaction()` refuses a mode on it. The form does not
      // offer one — not disabled, absent — and the fee box keeps its own
      // wording.
      await choose(form, /^Service$/i, DEPOSIT_SERVICE);
      await expect(form.getByLabel(/^Customer fee$/i)).toHaveCount(0);
      await expect(form.getByLabel(/^Customer fee \(UGX\)/i)).toBeVisible();

      // A withdrawal pays cash out, so the question has an answer and the
      // counter is asked it. "No fee" is where it starts.
      await choose(form, /^Service$/i, WITHDRAWAL_SERVICE);
      const mode = form.getByLabel(/^Customer fee$/i);
      await expect(mode).toBeVisible();
      await expect(mode).toHaveValue('');
      // And with no fee there is no figure to leave inconsistent with it: the
      // pair the two check constraints refuse is not a state the form can be
      // left in.
      await expect(form.getByLabel(/^Fee amount \(UGX\)/i)).toHaveCount(0);

      await mode.selectOption('collect_separately');
      await expect(form.getByLabel(/^Fee amount \(UGX\)/i)).toBeVisible();
      await form.getByLabel(/^Amount \(UGX\)/i).fill('50000');
      await form.getByLabel(/^Fee amount \(UGX\)/i).fill('500');

      // What the officer says to the customer before confirming.
      await expect(form.getByText(/what crosses the counter/i)).toBeVisible();
      await expect(form.getByText(/hands over/i)).toBeVisible();
      await evidence(page, 'od5-counter-fee-collected-separately', 'phase-7');

      await mode.selectOption('deduct_from_payout');
      await form.getByLabel(/^Fee amount \(UGX\)/i).fill('500');
      await expect(form.getByText(/already taken out/i)).toBeVisible();
      await evidence(page, 'od5-counter-fee-deducted', 'phase-7');
    });

    await signedIn(browser, 'manager', releaseCash);
    await fundTheDrawer(
      DEDUCTED.principal + COLLECTED.principal + FREE.principal + DEPOSIT.principal,
    );

    const available = await queryHarnessOne<{ amount: string }>(
      `select public.cash_account_available_balance(
                public.ledger_account_by_code('1010-BR2601'))::text as amount`,
    );
    expect(
      Number(available.amount),
      'the branch has too little cash to pay these withdrawals out',
    ).toBeGreaterThan(DEDUCTED.principal + COLLECTED.principal + FREE.principal);

    before = await snapshot();
  });

  test('[FM-2] a fee deducted from the payout posts one cash movement', async ({
    browser,
  }) => {
    await throughTheCounter(browser, {
      service: WITHDRAWAL_SERVICE,
      principal: DEDUCTED.principal,
      fee: DEDUCTED.fee,
      feeMode: 'deduct_from_payout',
      providerReference: deducted,
      shot: 'od5-recorded-deducted',
    });

    const row = await postedRow(deducted);
    expect(row.status).toBe('posted');
    expect(row.principal).toBe(DEDUCTED.principal);
    expect(row.fee).toBe(DEDUCTED.fee);
    // The whole point: the mode the officer chose reached the row. Before the
    // correction this was NULL for every transaction a browser could record.
    expect(row.mode).toBe('deduct_from_payout');

    const payout = DEDUCTED.principal - DEDUCTED.fee;
    const commission = commissionOn(DEDUCTED.principal);

    // One cash line, for the net. That is what physically crossed the counter.
    expect(await legsOf(row.entry)).toEqual([
      {
        code: '1320.DEMO_MTN.BR2601',
        debit: DEDUCTED.principal,
        credit: 0,
        memo: 'Received into float',
      },
      { code: '1010-BR2601', debit: 0, credit: payout, memo: 'Paid out at the counter' },
      { code: '4570', debit: 0, credit: DEDUCTED.fee, memo: 'Customer service fee' },
      {
        code: '1310',
        debit: commission,
        credit: 0,
        memo: 'Commission receivable from MTN Mobile Money (demonstration)',
      },
      { code: '4510', debit: 0, credit: commission, memo: 'Commission accrued' },
    ]);

    afterDeducted = await snapshot();

    // The customer's payout, reconciled against the drawer rather than
    // against the figure the form displayed.
    expect(before['1010-BR2601']! - afterDeducted['1010-BR2601']!).toBe(payout);
    // The float the provider advanced comes back in full: the fee is ours, not
    // theirs, and it never touches their balance.
    expect(afterDeducted['1320.DEMO_MTN.BR2601']! - before['1320.DEMO_MTN.BR2601']!).toBe(
      DEDUCTED.principal,
    );
    // Fee income is a credit balance, so it falls as it is earned.
    expect(before['4570']! - afterDeducted['4570']!).toBe(DEDUCTED.fee);
    expect(afterDeducted['1310']! - before['1310']!).toBe(commission);
    expect(before['4510']! - afterDeducted['4510']!).toBe(commission);
  });

  test('[FM-3] a fee collected separately posts two, in opposite directions', async ({
    browser,
  }) => {
    await throughTheCounter(browser, {
      service: WITHDRAWAL_SERVICE,
      principal: COLLECTED.principal,
      fee: COLLECTED.fee,
      feeMode: 'collect_separately',
      providerReference: collected,
      shot: 'od5-recorded-collected',
    });

    const row = await postedRow(collected);
    expect(row.status).toBe('posted');
    expect(row.mode).toBe('collect_separately');

    const commission = commissionOn(COLLECTED.principal);

    // Two lines on the same cash account, in opposite directions. The customer
    // received the whole amount and handed the fee back, and the entry says
    // both things happened rather than netting them into one.
    expect(await legsOf(row.entry)).toEqual([
      {
        code: '1320.DEMO_MTN.BR2601',
        debit: COLLECTED.principal,
        credit: 0,
        memo: 'Received into float',
      },
      {
        code: '1010-BR2601',
        debit: 0,
        credit: COLLECTED.principal,
        memo: 'Paid out at the counter',
      },
      {
        code: '1010-BR2601',
        debit: COLLECTED.fee,
        credit: 0,
        memo: 'Service fee collected at the counter',
      },
      { code: '4570', debit: 0, credit: COLLECTED.fee, memo: 'Customer service fee' },
      {
        code: '1310',
        debit: commission,
        credit: 0,
        memo: 'Commission receivable from MTN Mobile Money (demonstration)',
      },
      { code: '4510', debit: 0, credit: commission, memo: 'Commission accrued' },
    ]);

    afterCollected = await snapshot();

    // The customer received the full amount, and the drawer still ends at the
    // net — which is exactly why this defect was invisible. The *movements*
    // are what differ, and they are asserted above.
    expect(
      afterCollected['1320.DEMO_MTN.BR2601']! - afterDeducted['1320.DEMO_MTN.BR2601']!,
    ).toBe(COLLECTED.principal);
    expect(afterDeducted['1010-BR2601']! - afterCollected['1010-BR2601']!).toBe(
      COLLECTED.principal - COLLECTED.fee,
    );
    // The same fee income either way. Recognition does not depend on how the
    // cash arrived.
    expect(afterDeducted['4570']! - afterCollected['4570']!).toBe(COLLECTED.fee);

    // Gross cash paid out and gross cash received, which is what a physical
    // count reconciles against and what the old behaviour understated. Across
    // the two transactions: two payouts and one fee collection.
    const gross = await queryHarnessOne<{ out: string; in: string }>(
      `select coalesce(sum(jl.credit), 0)::text as out,
              coalesce(sum(jl.debit), 0)::text  as in
         from public.journal_lines jl
         join public.ledger_accounts la on la.id = jl.account_id
         join public.agency_transactions t on t.journal_entry_id = jl.entry_id
        where la.code = '1010-BR2601' and t.provider_reference = any($1)`,
      [[deducted, collected]],
    );
    expect(Number(gross.out)).toBe(
      DEDUCTED.principal - DEDUCTED.fee + COLLECTED.principal,
    );
    // Non-zero only because one of the two was collected separately. Booked as
    // a deduction it would have been nothing, and the day's cash received would
    // have been short by exactly this.
    expect(Number(gross.in)).toBe(COLLECTED.fee);
  });

  test('[FM-4] the general ledger and the trial balance tie after both', async () => {
    // Each entry balances on its own — `post_agency_transaction()` asserts
    // that itself and refuses to post otherwise — so the question here is the
    // book as a whole, including the extra cash line the collected fee added.
    const { debits, credits } = await trialBalance();
    expect(debits).toBe(credits);

    for (const ref of [deducted, collected]) {
      const row = await postedRow(ref);
      const entry = await queryHarnessOne<{ debits: string; credits: string }>(
        `select coalesce(sum(debit), 0)::text as debits,
                coalesce(sum(credit), 0)::text as credits
           from public.journal_lines where entry_id = $1`,
        [row.entry],
      );
      expect(Number(entry.debits)).toBe(Number(entry.credits));
    }

    // The general ledger's own view of the accounts this moved, against the
    // journal. A sub-ledger that drifts from the GL is the failure this asks
    // about, and it is asked of the cash account the collected fee touched
    // twice.
    const cash = await balanceOf('1010-BR2601');
    const fromJournal = await queryHarnessOne<{ amount: string }>(
      `select coalesce(sum(jl.debit - jl.credit), 0)::text as amount
         from public.journal_lines jl
         join public.ledger_accounts la on la.id = jl.account_id
        where la.code = '1010-BR2601'`,
    );
    expect(cash).toBe(Number(fromJournal.amount));
  });

  test('[FM-5] a reversal mirrors both cash movements, not the net', async ({
    browser,
  }) => {
    const beforeReversal = await snapshot();
    const row = await postedRow(collected);

    await signedIn(browser, 'manager', async (page) => {
      await visit(page, `/agency/history/${row.id}`);
      await expectNoErrorBoundary(page);
      const form = formWithButton(page, /^reverse$/i);
      await form.getByLabel(/^Reason\*/i).fill('the customer brought the cash back');
      await form.getByRole('button', { name: /^reverse$/i }).click();
      await expect(page.getByText(/Reversed by contra entry/i).first()).toBeVisible({
        timeout: 20_000,
      });
      await evidence(page, 'od5-reversed-collected', 'phase-7');
    });

    const pair = await queryHarnessOne<{ status: string; reversal: string }>(
      `select t.status,
              (select je.reversed_by_entry_id::text
                 from public.journal_entries je where je.id = t.journal_entry_id)
                as reversal
         from public.agency_transactions t where t.id = $1`,
      [row.id],
    );
    expect(pair.status).toBe('reversed');
    expect(pair.reversal).not.toBeNull();

    // The contra mirrors the original leg for leg, so the fee the customer
    // handed over is given back as its own movement. A reversal that mirrored
    // the net would hand back 50,400 in one line and leave the day's gross
    // wrong in the opposite direction.
    const legs = await legsOf(pair.reversal);
    const cashLegs = legs.filter((l) => l.code === '1010-BR2601');
    expect(cashLegs).toHaveLength(2);
    expect(cashLegs).toEqual([
      expect.objectContaining({ debit: COLLECTED.principal, credit: 0 }),
      expect.objectContaining({ debit: 0, credit: COLLECTED.fee }),
    ]);

    const afterReversal = await snapshot();
    // Back where it started on every account the transaction touched. The
    // commission is the one exception by design — Phase 4E reclassifies an
    // accrual the provider has already paid — and this one has not been
    // settled, so it returns too.
    expect(afterReversal['1010-BR2601']).toBe(
      beforeReversal['1010-BR2601']! + COLLECTED.principal - COLLECTED.fee,
    );
    expect(afterReversal['1320.DEMO_MTN.BR2601']).toBe(
      beforeReversal['1320.DEMO_MTN.BR2601']! - COLLECTED.principal,
    );
    expect(afterReversal['4570']).toBe(beforeReversal['4570']! + COLLECTED.fee);

    const { debits, credits } = await trialBalance();
    expect(debits).toBe(credits);
  });

  test('[FM-6] a zero-fee withdrawal and a deposit are untouched', async ({
    browser,
  }) => {
    // The regression half. Every transaction recorded before this correction
    // carried no mode, and nothing about those may move.
    const beforeFree = await snapshot();

    await throughTheCounter(browser, {
      service: WITHDRAWAL_SERVICE,
      principal: FREE.principal,
      fee: FREE.fee,
      // No mode chosen at all, which is what "no fee" is.
      providerReference: free,
    });

    const freeRow = await postedRow(free);
    expect(freeRow.fee).toBe(0);
    // Not 'deduct_from_payout'. A mode with no fee is refused by the
    // constraint, and the form sends none.
    expect(freeRow.mode).toBeNull();

    const freeCommission = commissionOn(FREE.principal);
    expect(await legsOf(freeRow.entry)).toEqual([
      {
        code: '1320.DEMO_MTN.BR2601',
        debit: FREE.principal,
        credit: 0,
        memo: 'Received into float',
      },
      {
        code: '1010-BR2601',
        debit: 0,
        credit: FREE.principal,
        memo: 'Paid out at the counter',
      },
      {
        code: '1310',
        debit: freeCommission,
        credit: 0,
        memo: 'Commission receivable from MTN Mobile Money (demonstration)',
      },
      { code: '4510', debit: 0, credit: freeCommission, memo: 'Commission accrued' },
    ]);

    const afterFree = await snapshot();
    expect(beforeFree['1010-BR2601']! - afterFree['1010-BR2601']!).toBe(FREE.principal);
    // No fee, so no fee income and no second cash line.
    expect(afterFree['4570']).toBe(beforeFree['4570']);

    // And the deposit, whose fee has always been on top and still is.
    await signedIn(browser, 'secretary', async (page) => {
      await visit(page, '/agency/record');
      await expectNoErrorBoundary(page);
      const form = formWithButton(page, /^record transaction$/i);
      await choose(form, /^Branch$/i, BRANCH);
      await choose(form, /^Service$/i, DEPOSIT_SERVICE);
      const till = form.getByLabel(/^Float till$/i);
      if ((await till.count()) > 0) await choose(form, /^Float till$/i, TILL);
      await form.getByLabel(/^Amount \(UGX\)/i).fill(String(DEPOSIT.principal));
      await form.getByLabel(/^Customer fee \(UGX\)/i).fill(String(DEPOSIT.fee));
      await form.getByLabel(/^Customer identifier/i).fill('+256770004321');
      await form.getByLabel(/^Provider reference/i).fill(deposited);
      await form.getByRole('button', { name: /^record transaction$/i }).click();
      await expect(page.getByText(/recorded/i).first()).toBeVisible({ timeout: 20_000 });
      await sendForVerification(page, deposited);
    });
    await signedIn(browser, 'manager', async (page) => {
      await verifyAndPost(page, deposited);
    });

    const depositRow = await postedRow(deposited);
    expect(depositRow.mode).toBeNull();

    const depositCommission = commissionOn(DEPOSIT.principal);
    // The cash leg is principal **plus** fee: the depositor handed both over,
    // which is the one convention Phase 4B had right and OD-5 preserves.
    expect(await legsOf(depositRow.entry)).toEqual([
      {
        code: '1010-BR2601',
        debit: DEPOSIT.principal + DEPOSIT.fee,
        credit: 0,
        memo: 'Received at the counter',
      },
      {
        code: '1320.DEMO_MTN.BR2601',
        debit: 0,
        credit: DEPOSIT.principal,
        memo: 'Sent from float',
      },
      { code: '4570', debit: 0, credit: DEPOSIT.fee, memo: 'Customer service fee' },
      {
        code: '1310',
        debit: depositCommission,
        credit: 0,
        memo: 'Commission receivable from MTN Mobile Money (demonstration)',
      },
      { code: '4510', debit: 0, credit: depositCommission, memo: 'Commission accrued' },
    ]);

    const { debits, credits } = await trialBalance();
    expect(debits).toBe(credits);
  });

  test('[FM-7] hands the seeded float reading back the account it describes', async ({
    browser,
  }) => {
    /*
      Housekeeping, and an assertion that it happened.

      The seed leaves an open float reconciliation on this very account: a
      provider statement 4,000 below the books, recorded by the Owner so that a
      Manager is the second officer who may certify it. A reading may not be
      certified once its account has moved — `balance_moved` in
      `agency_float_reconciliation_register` is
      `coalesce(bal.balance, 0) <> r.system_closing_balance` — and the screen
      then says so instead of offering the write-off.

      This file posts four transactions on that account and FM-5 reverses one,
      so it used to walk away leaving the account three postings from its
      reading. Nothing here noticed, because the desktop project runs
      `agency.spec` before this file: alphabetically `agency` precedes
      `withdrawal`. The mobile project runs it afterwards and ignores every
      `*.write.spec.ts`, so `agency.spec`'s "writing a difference off is the
      Owner's" lost its subject and failed there alone — this file's
      housekeeping becoming another scenario's failure, which is the very
      thing `releaseCash` above is careful about.

      So the postings still standing are reversed, and the invariant is
      asserted here rather than left for the mobile project to discover.
    */

    // The deposit first, and with the drawer topped up: reversing a deposit
    // pays the customer back in cash, and the withdrawals above have spent
    // what FM-1 funded.
    await fundTheDrawer(DEPOSIT.principal + DEPOSIT.fee);

    for (const ref of [deposited, deducted, free]) {
      const row = await postedRow(ref);
      await signedIn(browser, 'manager', async (page) => {
        await visit(page, `/agency/history/${row.id}`);
        await expectNoErrorBoundary(page);
        const form = formWithButton(page, /^reverse$/i);
        await form
          .getByLabel(/^Reason\*/i)
          .fill('housekeeping: this spec leaves the seeded float reading intact');
        await form.getByRole('button', { name: /^reverse$/i }).click();
        await expect(page.getByText(/Reversed by contra entry/i).first()).toBeVisible({
          timeout: 20_000,
        });
      });
    }

    // The float account is back where FM-1 found it ...
    const restored = await snapshot();
    expect(restored['1320.DEMO_MTN.BR2601']).toBe(before['1320.DEMO_MTN.BR2601']);

    // ... so the seeded reading still describes it, and the screen that offers
    // its certification still has a difference to offer.
    const reading = await queryHarnessOne<{ moved: string; status: string }>(
      `select r.balance_moved::text as moved, r.status
         from public.agency_float_reconciliation_register r
        where r.account_code = $1 and r.status = 'open'`,
      ['1320.DEMO_MTN.BR2601'],
    );
    expect(reading.status).toBe('open');
    expect(
      reading.moved,
      'the seeded float reading no longer describes its account, so the float ' +
        'reconciliation screen has nothing for a second officer to certify',
    ).toBe('false');
  });
});

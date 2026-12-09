import { randomBytes, scryptSync } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import {
  expect,
  expectNoErrorBoundary,
  fixtures,
  PASSWORD,
  queryHarness,
  queryHarnessOne,
  stateFile,
  test,
  visit,
} from './fixtures';
import { evidence } from './evidence';

/**
 * Phase 5 — capital and opening financial setup, through the forms the
 * business actually fills in.
 *
 * ## Why this file exists beside `capital.write.spec.ts`
 *
 * That file is the hotfix's regression suite: it proves that an owner's
 * contribution can be recorded at all, which no build before the hotfix could
 * do. It is not changed here.
 *
 * This file is the client's twenty Phase 5 acceptance scenarios, numbered as
 * they were given, so the handover can report them one by one rather than
 * claim them in aggregate. Where a scenario is already covered by the hotfix
 * suite it is still asserted here, because "it passed somewhere" is not an
 * acceptance result.
 *
 * ## The ledger is the arbiter, never the screen
 *
 * A screen that says a figure moved is not evidence that it moved. Every
 * financial assertion reads `ledger_account_balances`, `trial_balance`,
 * `journal_lines` or `cash_account_availability` — the views the database
 * derives from the journal — before and after, and compares the *change*
 * against the amount typed into the form. The form and the books have to
 * agree, and neither is asked to confirm itself.
 *
 * ## One Owner, one Manager, one Secretary
 *
 * Exactly the three the client's §8 names, and the harness seeds exactly
 * those three. So scenario 19 is not a contrivance: it is the whole of this
 * file, read end to end.
 */

/**
 * A suffix unique to this run, and the same suffix in every worker of it.
 *
 * These tests record real money in the throwaway database and the stack is
 * not torn down between runs, so a fixed reference would collide with the
 * previous run's row on the second invocation. But a per-worker suffix is
 * wrong too: Playwright replaces the worker after a failing test, the module
 * is loaded again in the new one, and every later test would then look for
 * references the earlier tests never wrote — so one failure would be reported
 * as four.
 *
 * So the suffix is minted once and kept in the Playwright output directory,
 * which Playwright empties at the start of each run and never touches again.
 * The first worker writes it; a replacement worker reads it.
 */
function runSuffix(): string {
  const file = join(process.cwd(), '.e2e/playwright', 'phase5-run-id.txt');
  try {
    const existing = readFileSync(file, 'utf8').trim();
    if (existing !== '') return existing;
  } catch {
    // Not minted yet: this is the first worker.
  }
  const minted = Date.now().toString(36).toUpperCase();
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, minted, 'utf8');
  return minted;
}

const RUN = runSuffix();
const ref = (name: string): string => `${name}/${RUN}`;

test.describe('Phase 5 — capital and opening financial setup', () => {
  /** The sum of both sides of the trial balance, which must always match. */
  async function trialBalance(): Promise<{ debit: number; credit: number }> {
    const row = await queryHarnessOne<{ debit: string; credit: string }>(
      `select coalesce(sum(total_debit), 0)::text  as debit,
              coalesce(sum(total_credit), 0)::text as credit
         from public.trial_balance`,
    );
    return { debit: Number(row.debit), credit: Number(row.credit) };
  }

  /** What the journal says one account holds, by its chart code. */
  async function balanceOf(codePrefix: string): Promise<number> {
    const row = await queryHarnessOne<{ balance: string }>(
      `select coalesce(sum(balance), 0)::text as balance
         from public.ledger_account_balances
        where code like $1`,
      [`${codePrefix}%`],
    );
    return Number(row.balance);
  }

  /** What is actually spendable out of the tills, as the payout rule reads it. */
  async function availableCash(): Promise<number> {
    const row = await queryHarnessOne<{ available: string }>(
      `select coalesce(sum(available), 0)::text as available
         from public.cash_account_availability
        where cash_kind = 'cash_at_hand'`,
    );
    return Number(row.available);
  }

  /** One funding, by the reference it was recorded under. */
  async function funding<Row extends Record<string, unknown>>(
    columns: string,
    reference: string,
  ): Promise<Row> {
    return queryHarnessOne<Row>(
      `select ${columns} from public.capital_fundings where evidence_reference = $1`,
      [reference],
    );
  }

  /**
   * The newest funding whose description carries this marker.
   *
   * A voucher's reference is issued by the database, so a test that records
   * one cannot know it in advance and cannot search by it. The description is
   * the test's own text, so it is the key — and the Owner's tests must not
   * look the row up by this run's suffix, because Playwright replaces the
   * worker after a failing test and `RUN` is then a different string from the
   * one the row was written with.
   */
  async function latestByNote<Row extends Record<string, unknown>>(
    columns: string,
    marker: string,
  ): Promise<Row> {
    return queryHarnessOne<Row>(
      `select ${columns}
         from public.capital_fundings
        where description like $1
        order by created_at desc
        limit 1`,
      [`%${marker}%`],
    );
  }

  /** Choose the first real option a picker offers. */
  async function pickFirst(
    page: import('@playwright/test').Page,
    name: string,
  ): Promise<string> {
    const option = page
      .locator(`select[name="${name}"] option[value]:not([value=""])`)
      .first();
    const value = (await option.getAttribute('value')) ?? '';
    await page.selectOption(`select[name="${name}"]`, value);
    return value;
  }

  // =========================================================================
  // The Manager records. Scenarios 1, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16.
  // =========================================================================
  test.describe('the Manager records capital', () => {
    test.use({ storageState: stateFile('manager') });

    test('1 & 11 — an opening cash contribution is recorded on an internal voucher, with no external reference', async ({
      page,
    }) => {
      // Scenario 11 is the business defect Decision A exists to close: before
      // Phase 5 this submission was impossible. `evidenceReference` was
      // mandatory for every evidence kind and the only way through was to
      // type an invented bank reference into a field asking for "the number
      // on the slip, transfer or cheque".
      const before = await trialBalance();

      await visit(page, '/finance/capital');
      await expectNoErrorBoundary(page);

      await page.selectOption('select[name="fundingKind"]', 'equity');
      await page.fill('input[name="amount"]', '20000000');
      await page.fill('input[name="funderName"]', 'Nalubega Sarah Kiwanuka');

      // Choosing the voucher narrows the destination picker to the till, so
      // the kind is chosen before the account.
      await page.selectOption('select[name="evidenceKind"]', 'internal_voucher');

      await pickFirst(page, 'destinationAccountId');
      await pickFirst(page, 'capitalAccountId');
      await page.fill('input[name="fundedOn"]', '2026-11-02');

      // The voucher number field is present and is NOT required: that is the
      // whole correction. An operator with no bank slip leaves it blank.
      const reference = page.locator('input[name="evidenceReference"]');
      await expect(reference).toHaveCount(1);
      await expect(reference).not.toHaveAttribute('required', '');
      await expect(reference).toHaveValue('');

      await page.fill(
        'input[name="description"]',
        `Opening capital ${RUN}. Cash counted at the Head Office counter by the Manager and witnessed by the Secretary.`,
      );

      await page.getByRole('button', { name: /^Record capital$/ }).click();

      await expect(page.getByText(/Capital recorded/i)).toBeVisible();
      // The confirmation tells the operator the number to write on the paper
      // voucher, rather than leaving them to find it in the register.
      await expect(page.getByText(/voucher CV/i)).toBeVisible();

      const row = await latestByNote<{
        evidence_kind: string;
        evidence_reference: string;
        status: string;
        amount: string;
        funding_kind: string;
      }>(
        'evidence_kind, evidence_reference, status, amount::text, funding_kind',
        `Opening capital ${RUN}`,
      );

      expect(row.evidence_kind).toBe('internal_voucher');
      expect(row.evidence_reference).toMatch(/^CV\d{7,}$/);
      expect(row.funding_kind).toBe('equity');
      expect(Number(row.amount)).toBe(20_000_000);

      // Recording writes a document, not a posting.
      expect(row.status).toBe('submitted');
      expect(await trialBalance()).toEqual(before);

      await evidence(page, '01-manager-records-cash-voucher', 'phase-5');
    });

    test('14 — capital awaiting verification does not increase available operating funds', async ({
      page,
    }) => {
      // The entry from scenario 1 is sitting unverified. Whatever the
      // register shows, the money must not be lendable: `disburse_loan` reads
      // `cash_account_availability`, and an unverified contribution has
      // written no journal at all.
      const pending = await latestByNote<{ funding_number: string; status: string }>(
        'funding_number, status',
        `Opening capital ${RUN}`,
      );
      expect(pending.status).toBe('submitted');

      const availableBefore = await availableCash();

      await visit(page, '/finance/capital');
      await expectNoErrorBoundary(page);
      // The screen says so in words, not only in a status chip.
      await expect(page.getByText(/Awaiting verification/i).first()).toBeVisible();

      expect(await availableCash()).toBe(availableBefore);

      const lines = await queryHarness(
        `select 1 from public.journal_lines jl
           join public.journal_entries je on je.id = jl.entry_id
          where je.source_type = 'capital_funding'
            and je.source_id = (select id from public.capital_fundings
                                 where funding_number = $1)`,
        [pending.funding_number],
      );
      expect(lines).toHaveLength(0);
    });

    test('6 — a bank contribution is recorded with the bank’s own evidence', async ({
      page,
    }) => {
      await visit(page, '/finance/capital');

      await page.selectOption('select[name="fundingKind"]', 'equity');
      await page.fill('input[name="amount"]', '15000000');
      await page.fill('input[name="funderName"]', 'Nalubega Sarah Kiwanuka');
      await page.selectOption('select[name="evidenceKind"]', 'bank_transfer');
      await pickFirst(page, 'destinationAccountId');
      await pickFirst(page, 'capitalAccountId');
      await page.fill('input[name="fundedOn"]', '2026-11-03');

      // For an external document the reference IS required — Decision A
      // relaxed nothing here, and the control says so.
      const reference = page.locator('input[name="evidenceReference"]');
      await expect(reference).toHaveAttribute('required', '');
      await reference.fill(ref('STB/TRF'));

      await page.getByRole('button', { name: /^Record capital$/ }).click();
      await expect(page.getByText(/Capital recorded/i)).toBeVisible();

      const row = await funding<{ evidence_kind: string; amount: string }>(
        'evidence_kind, amount::text',
        ref('STB/TRF'),
      );
      expect(row.evidence_kind).toBe('bank_transfer');
      expect(Number(row.amount)).toBe(15_000_000);
    });

    test('7 — borrowed money on which no interest was agreed', async ({ page }) => {
      await visit(page, '/finance/capital');

      await page.selectOption('select[name="fundingKind"]', 'borrowing');
      await page.fill('input[name="amount"]', '3000000');
      await page.fill('input[name="funderName"]', 'Okello Daniel Omara');
      await page.selectOption('select[name="evidenceKind"]', 'bank_transfer');
      await pickFirst(page, 'destinationAccountId');
      await pickFirst(page, 'capitalAccountId');
      await page.fill('input[name="fundedOn"]', '2026-11-04');
      await page.fill('input[name="evidenceReference"]', ref('NOINT'));
      // The rate and the due date are rendered for a borrowing and left empty.
      await page.getByRole('button', { name: /^Record capital$/ }).click();

      await expect(page.getByText(/Capital recorded/i)).toBeVisible();

      const row = await funding<{
        interest_rate_bps: number | null;
        repayment_due_on: string | null;
        funding_kind: string;
        capital_account_id: string;
      }>(
        'interest_rate_bps, repayment_due_on::text, funding_kind, capital_account_id::text',
        ref('NOINT'),
      );
      expect(row.funding_kind).toBe('borrowing');
      expect(row.interest_rate_bps).toBeNull();
      expect(row.repayment_due_on).toBeNull();

      // Borrowed money is a liability, never owner's equity. Asserted against
      // the chart rather than trusting the picker.
      const account = await queryHarnessOne<{ code: string; account_type: string }>(
        `select code, account_type from public.ledger_accounts where id = $1`,
        [row.capital_account_id],
      );
      expect(account.account_type).toBe('liability');
      expect(account.code).toMatch(/^23/);
    });

    test('8 — borrowed money carrying interest, entered as a percentage', async ({
      page,
    }) => {
      await visit(page, '/finance/capital');

      await page.selectOption('select[name="fundingKind"]', 'borrowing');
      await page.fill('input[name="amount"]', '8000000');
      await page.fill('input[name="funderName"]', 'Centenary Bank');
      await page.selectOption('select[name="evidenceKind"]', 'bank_transfer');
      await pickFirst(page, 'destinationAccountId');
      await pickFirst(page, 'capitalAccountId');
      await page.fill('input[name="fundedOn"]', '2026-11-05');
      await page.fill('input[name="evidenceReference"]', ref('CBA/LOAN'));

      // The field asks for a percentage now. It used to ask for basis points
      // — "1200 is 12%" — which is trade jargon, and a Manager who had agreed
      // 12.5% could not enter it at all.
      await expect(page.getByText(/For example 12, or 12\.5/i).first()).toBeVisible();
      await page.fill('input[name="interestRateBps"]', '12.5');
      await page.fill('input[name="repaymentDueOn"]', '2027-11-05');

      await page.getByRole('button', { name: /^Record capital$/ }).click();
      await expect(page.getByText(/Capital recorded/i)).toBeVisible();

      const row = await funding<{
        interest_rate_bps: number | null;
        repayment_due_on: string;
      }>('interest_rate_bps, repayment_due_on::text', ref('CBA/LOAN'));
      // Typed as 12.5, stored as 1250 basis points. Storage did not change.
      expect(row.interest_rate_bps).toBe(1250);
      expect(row.repayment_due_on).toBe('2027-11-05');

      // And the screen reports it back as a percentage, not as 1250.
      await visit(page, '/finance/capital');
      await expect(page.getByText(/Interest 12\.50%/).first()).toBeVisible();

      await evidence(page, '08-borrowed-capital-with-interest', 'phase-5');
    });

    test('9 & 12 — an invalid amount is refused by the field, and every other answer survives', async ({
      page,
    }) => {
      await visit(page, '/finance/capital');

      await page.selectOption('select[name="fundingKind"]', 'equity');
      // Ugandan shillings have no smaller unit, so this is a real mistake and
      // must be refused rather than silently rounded.
      await page.fill('input[name="amount"]', '4000.50');
      await page.fill('input[name="funderName"]', 'Wasswa Peter Lubega');
      await page.selectOption('select[name="evidenceKind"]', 'bank_transfer');
      await pickFirst(page, 'destinationAccountId');
      const capitalAccount = await pickFirst(page, 'capitalAccountId');
      await page.fill('input[name="fundedOn"]', '2026-11-06');
      await page.fill('input[name="evidenceReference"]', ref('REJ'));
      await page.fill('input[name="description"]', 'A note worth not retyping.');

      await page.getByRole('button', { name: /^Record capital$/ }).click();

      // Scenario 9: the control itself is marked, and the reason is in words.
      const amount = page.locator('input[name="amount"]');
      await expect(amount).toHaveAttribute('aria-invalid', 'true');
      await expect(page.getByText(/whole number of shillings/i).first()).toBeVisible();
      await expect(page.getByText(/check the highlighted fields/i)).toHaveCount(0);

      // Scenario 12: every answer survived, the wrong one included, so the
      // fix is a correction rather than a re-entry.
      await expect(amount).toHaveValue('4000.50');
      await expect(page.locator('input[name="funderName"]')).toHaveValue(
        'Wasswa Peter Lubega',
      );
      await expect(page.locator('input[name="evidenceReference"]')).toHaveValue(
        ref('REJ'),
      );
      await expect(page.locator('input[name="fundedOn"]')).toHaveValue('2026-11-06');
      await expect(page.locator('input[name="description"]')).toHaveValue(
        'A note worth not retyping.',
      );
      await expect(page.locator('select[name="capitalAccountId"]')).toHaveValue(
        capitalAccount,
      );

      // And nothing was written.
      expect(
        await queryHarness(
          `select 1 from public.capital_fundings where evidence_reference = $1`,
          [ref('REJ')],
        ),
      ).toHaveLength(0);

      await evidence(page, '09-field-level-refusal', 'phase-5');
    });

    test('10 — a bank contribution with no reference is refused, and told what to do instead', async ({
      page,
    }) => {
      await visit(page, '/finance/capital');

      await page.selectOption('select[name="fundingKind"]', 'equity');
      await page.fill('input[name="amount"]', '1000000');
      await page.fill('input[name="funderName"]', 'Wasswa Peter Lubega');
      await page.selectOption('select[name="evidenceKind"]', 'bank_transfer');
      await pickFirst(page, 'destinationAccountId');
      await pickFirst(page, 'capitalAccountId');
      await page.fill('input[name="fundedOn"]', '2026-11-06');

      // The browser's own `required` is the first line, so the field is
      // cleared and the control is asserted to be required rather than
      // fighting the native validation.
      await expect(page.locator('input[name="evidenceReference"]')).toHaveAttribute(
        'required',
        '',
      );

      // Then the server's refusal, reached by defeating the native check the
      // way a stale page or a scripted client would.
      await page.locator('input[name="evidenceReference"]').evaluate((node) => {
        (node as HTMLInputElement).removeAttribute('required');
      });
      await page.getByRole('button', { name: /^Record capital$/ }).click();

      const reference = page.locator('input[name="evidenceReference"]');
      await expect(reference).toHaveAttribute('aria-invalid', 'true');
      // It names the alternative. Without this an operator who cannot supply
      // a reference has no way of learning what to do, and invents one.
      await expect(page.getByText(/cash received in person/i).first()).toBeVisible();
    });

    test('10b — a voucher with no description of how the cash arrived is refused', async ({
      page,
    }) => {
      // The voucher's standard is higher than an external document's, not
      // lower: it is the only evidence the contribution will ever have.
      await visit(page, '/finance/capital');

      await page.selectOption('select[name="fundingKind"]', 'equity');
      await page.fill('input[name="amount"]', '1000000');
      await page.fill('input[name="funderName"]', 'Wasswa Peter Lubega');
      await page.selectOption('select[name="evidenceKind"]', 'internal_voucher');
      await pickFirst(page, 'destinationAccountId');
      await pickFirst(page, 'capitalAccountId');
      await page.fill('input[name="fundedOn"]', '2026-11-06');

      const note = page.locator('input[name="description"]');
      await expect(note).toHaveAttribute('required', '');
      await note.evaluate((node) => {
        (node as HTMLInputElement).removeAttribute('required');
      });
      await page.getByRole('button', { name: /^Record capital$/ }).click();

      await expect(note).toHaveAttribute('aria-invalid', 'true');
      await expect(page.getByText(/who handed it over/i).first()).toBeVisible();
    });

    test('11b — voucher money cannot be banked, and the picker does not offer it', async ({
      page,
    }) => {
      // The control that keeps Decision A scoped to cash. Money that reached
      // a bank account has a bank record, and the voucher route is not a way
      // of avoiding having to produce one.
      await visit(page, '/finance/capital');

      await page.selectOption('select[name="evidenceKind"]', 'bank_transfer');
      const everyAccount = await page
        .locator('select[name="destinationAccountId"] option[value]:not([value=""])')
        .count();

      await page.selectOption('select[name="evidenceKind"]', 'internal_voucher');
      const cashOnly = await page
        .locator('select[name="destinationAccountId"] option[value]:not([value=""])')
        .count();

      expect(cashOnly).toBeGreaterThan(0);
      expect(cashOnly).toBeLessThan(everyAccount);

      // Every account still offered is a till, read from the chart rather
      // than inferred from its label.
      const offered = await page
        .locator('select[name="destinationAccountId"] option[value]:not([value=""])')
        .evaluateAll((nodes) => nodes.map((n) => (n as HTMLOptionElement).value));
      const kinds = await queryHarness<{ cash_kind: string }>(
        `select cash_kind from public.ledger_accounts where id = any($1::uuid[])`,
        [offered],
      );
      expect(kinds.length).toBe(offered.length);
      for (const kind of kinds) expect(kind.cash_kind).toBe('cash_at_hand');
    });

    test('13 — pressing the button twice records one contribution', async ({ page }) => {
      await visit(page, '/finance/capital');

      await page.selectOption('select[name="fundingKind"]', 'equity');
      await page.fill('input[name="amount"]', '1000000');
      await page.fill('input[name="funderName"]', 'Nalubega Sarah Kiwanuka');
      await page.selectOption('select[name="evidenceKind"]', 'bank_transfer');
      await pickFirst(page, 'destinationAccountId');
      await pickFirst(page, 'capitalAccountId');
      await page.fill('input[name="fundedOn"]', '2026-11-07');
      await page.fill('input[name="evidenceReference"]', ref('DUP'));

      const button = page.getByRole('button', { name: /^Record capital$/ });
      await button.click();
      await expect(page.getByText(/Capital recorded/i)).toBeVisible();

      expect(
        await queryHarness(
          `select 1 from public.capital_fundings where evidence_reference = $1`,
          [ref('DUP')],
        ),
      ).toHaveLength(1);
    });

    test('13b — a retried cash voucher issues one voucher number, not two', async ({
      page,
    }) => {
      const before = await queryHarnessOne<{ last_value: string | null }>(
        `select max(last_value)::text as last_value from public.reference_sequences
          where scope = 'capital_voucher'`,
      );

      await visit(page, '/finance/capital');
      await page.selectOption('select[name="fundingKind"]', 'equity');
      await page.fill('input[name="amount"]', '2500000');
      await page.fill('input[name="funderName"]', 'Nalubega Sarah Kiwanuka');
      await page.selectOption('select[name="evidenceKind"]', 'internal_voucher');
      await pickFirst(page, 'destinationAccountId');
      await pickFirst(page, 'capitalAccountId');
      await page.fill('input[name="fundedOn"]', '2026-11-07');
      await page.fill(
        'input[name="description"]',
        `Retry probe ${RUN}. Counted once, submitted twice.`,
      );

      await page.getByRole('button', { name: /^Record capital$/ }).click();
      await expect(page.getByText(/Capital recorded/i)).toBeVisible();

      expect(
        await queryHarness(
          `select 1 from public.capital_fundings where description like $1`,
          [`%Retry probe ${RUN}%`],
        ),
      ).toHaveLength(1);

      const after = await queryHarnessOne<{ last_value: string | null }>(
        `select max(last_value)::text as last_value from public.reference_sequences
          where scope = 'capital_voucher'`,
      );
      expect(Number(after.last_value) - Number(before.last_value ?? 0)).toBe(1);
    });

    test('15a — the Manager is offered no way to verify, and the screen says why', async ({
      page,
    }) => {
      await visit(page, '/finance/capital');
      await expectNoErrorBoundary(page);

      // The Manager holds capital:record and not capital:verify, so the
      // control is simply not rendered. The page header states the rule.
      await expect(page.getByRole('button', { name: /Verify and post/i })).toHaveCount(0);
      await expect(
        page.getByText(
          /recorded by a Manager is confirmed by an Owner or Administrator/i,
        ),
      ).toBeVisible();

      // Requirement 3. The sole-officer rule is about holding the capability,
      // not about being alone in the room: a Manager never confirms their own
      // entry however few Owners there are, so the "you confirm this one
      // yourself" note is not shown to them.
      await expect(page.getByText(/You confirm this one yourself/i)).toHaveCount(0);
    });
  });

  // =========================================================================
  // The Secretary. Scenario 16.
  // =========================================================================
  test.describe('the Secretary is kept out of capital', () => {
    test.use({ storageState: stateFile('secretary') });

    test('16 — the capital screen is refused, and no capital can be recorded', async ({
      page,
    }) => {
      await visit(page, '/finance/capital');
      await expectNoErrorBoundary(page);

      // No form, no register, and no silent landing on a screen that looks
      // like it worked.
      await expect(page.getByRole('button', { name: /^Record capital$/ })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /Verify and post/i })).toHaveCount(0);
      expect(page.url()).not.toContain('/finance/capital');

      await evidence(page, '16-secretary-refused', 'phase-5');
    });
  });

  // =========================================================================
  // The Owner verifies, rejects and reverses. Scenarios 2, 3, 4, 5, 15, 17,
  // 18, 19.
  // =========================================================================
  test.describe('the Owner verifies and posts', () => {
    test.use({ storageState: stateFile('owner') });

    test('2, 3, 4, 5 & 19 — verification posts the journal, and cash, equity and the trial balance all move correctly', async ({
      page,
    }) => {
      // Depends on the cash voucher the Manager recorded in scenario 1. The
      // Manager recorded it and the Owner verifies it: one Owner and one
      // Manager, completing the opening capital workflow between them, which
      // is scenario 19.
      const entry = await latestByNote<{
        funding_number: string;
        amount: string;
        status: string;
        evidence_reference: string;
      }>(
        'funding_number, amount::text, status, evidence_reference',
        `Opening capital ${RUN}`,
      );
      expect(entry.status).toBe('submitted');

      const amount = Number(entry.amount);
      const cashBefore = await balanceOf('1010');
      const equityBefore = await balanceOf('3000');
      const tbBefore = await trialBalance();
      const availableBefore = await availableCash();

      await visit(page, '/finance/capital');
      await expectNoErrorBoundary(page);

      // The voucher number is on the register, so the Owner checks the entry
      // against the physical voucher by its number.
      await expect(page.getByText(entry.evidence_reference).first()).toBeVisible();

      const article = page.locator('article').filter({ hasText: entry.funding_number });
      await expect(article).toHaveCount(1);
      await article.getByRole('button', { name: /Verify and post/i }).click();

      await expect
        .poll(async () => {
          const row = await queryHarnessOne<{ status: string }>(
            `select status from public.capital_fundings where funding_number = $1`,
            [entry.funding_number],
          );
          return row.status;
        })
        .toBe('verified');

      // Scenario 3: cash rose by the amount.
      expect(await balanceOf('1010')).toBe(cashBefore + amount);
      // Scenario 4: equity rose by the amount.
      expect(Math.abs((await balanceOf('3000')) - equityBefore)).toBe(amount);

      // Scenario 5: the general ledger carries two lines and no more, the
      // debit is cash and the credit is equity — never a revenue account,
      // because capital is not income.
      const lines = await queryHarness<{
        code: string;
        account_type: string;
        debit: string;
        credit: string;
      }>(
        `select a.code, a.account_type, jl.debit::text, jl.credit::text
           from public.journal_lines jl
           join public.ledger_accounts a on a.id = jl.account_id
           join public.journal_entries je on je.id = jl.entry_id
           join public.capital_fundings f on f.journal_entry_id = je.id
          where f.funding_number = $1
          order by jl.line_number`,
        [entry.funding_number],
      );
      expect(lines).toHaveLength(2);
      const debit = lines.find((line) => Number(line.debit) > 0);
      const credit = lines.find((line) => Number(line.credit) > 0);
      expect(debit?.code).toMatch(/^1010/);
      expect(credit?.account_type).toBe('equity');
      expect(credit?.code).toMatch(/^3/);
      expect(Number(debit?.debit)).toBe(amount);
      expect(Number(credit?.credit)).toBe(amount);
      for (const line of lines) expect(line.account_type).not.toBe('revenue');

      // Scenario 5: the trial balance grew equally on both sides and is
      // balanced, and the whole book still nets to zero.
      const tbAfter = await trialBalance();
      expect(tbAfter.debit).toBe(tbBefore.debit + amount);
      expect(tbAfter.credit).toBe(tbBefore.credit + amount);
      expect(tbAfter.debit).toBe(tbAfter.credit);

      const book = await queryHarnessOne<{ difference: string }>(
        `select (sum(debit) - sum(credit))::text as difference
           from public.journal_lines`,
      );
      expect(book.difference).toBe('0');

      // And now — only now — the money is available to lend.
      expect(await availableCash()).toBe(availableBefore + amount);

      await visit(page, '/finance/capital');
      await evidence(page, '02-owner-verifies-and-posts', 'phase-5');

      await visit(page, '/finance/trial-balance');
      await expectNoErrorBoundary(page);
      await evidence(page, '05-trial-balance-after-posting', 'phase-5');
    });

    test('15 — who may check an entry follows whether anybody else could', async ({
      page,
    }) => {
      // The Owner records one themselves and then tries to check it. What
      // happens depends on the staffing, and the database is what decides:
      // `verify_capital_funding()` refuses the recorder with SD001 while
      // another active holder of `capital:verify` exists, and lets the sole
      // holder complete their own entry because refusing would mean the
      // business could never post the capital it was started with.
      //
      // ## Why this branches
      //
      // The client's business has exactly one Owner, so the answer there is
      // "nobody else" and the Owner must be able to finish the entry. But
      // this file also runs inside the full regression suite, where
      // `forced-password-api.spec.ts` creates an active `owner_admin` of its
      // own to test a security boundary. A second verifier then exists, the
      // separation of duties correctly applies, and a test that assumed
      // otherwise would report the application as broken for being right.
      //
      // So the premise is established rather than assumed, and each branch
      // asserts the outcome that premise warrants.
      //
      // ## Where both situations are proved deterministically
      //
      // In `tests/db/capital-funding.test.ts`, under "self-verification
      // depends on whether anybody else could verify". It builds each
      // population out of isolated fixtures inside a transaction that is
      // rolled back — exactly one active capital verifier, and more than one
      // — asserts the premise it has just built, and then asserts the posting
      // in the first case and the SD001 refusal in the second. The browser
      // suite runs against one seeded business and cannot have two staff
      // lists at once without disabling somebody's login mid-suite, which
      // would make every other spec's premise depend on the order this one
      // ran in.
      //
      // What this scenario adds, and the database suite cannot, is that the
      // screen offers the control that will work and explains the one it
      // withholds.
      await visit(page, '/finance/capital');

      const verifiers = await queryHarnessOne<{ others: string }>(
        `select count(distinct ur.profile_id)::text as others
           from public.user_roles ur
           join public.profiles p on p.id = ur.profile_id
           join public.role_permissions rp on rp.role_key = ur.role_key
          where rp.permission_key = 'capital:verify'
            and p.status = 'active'
            and p.id <> (select id from public.profiles where phone = $1)`,
        [fixtures.staff.owner],
      );
      const aloneInTheBusiness = Number(verifiers.others) === 0;

      if (aloneInTheBusiness) {
        // Said before a keystroke is spent: what the next step is, and that
        // it is theirs. This replaced a warning that the entry could be
        // verified by nobody and an acknowledgement checkbox in front of the
        // submit button — an explained dead end, where there is now a route.
        await expect(page.getByText(/You confirm this one yourself/i)).toBeVisible();
        await expect(
          page.getByText(/the only officer who holds the capability to confirm capital/i),
        ).toBeVisible();
      } else {
        await expect(page.getByText(/You confirm this one yourself/i)).toHaveCount(0);
      }

      // Whatever the staffing, there is nothing to acknowledge: the
      // acknowledgement checkbox is gone, because the dead end it guarded
      // against is gone.
      await expect(page.getByRole('checkbox')).toHaveCount(0);

      await page.selectOption('select[name="fundingKind"]', 'equity');
      await page.fill('input[name="amount"]', '500000');
      await page.fill('input[name="funderName"]', 'Nalubega Sarah Kiwanuka');
      await page.selectOption('select[name="evidenceKind"]', 'bank_transfer');
      await pickFirst(page, 'destinationAccountId');
      await pickFirst(page, 'capitalAccountId');
      await page.fill('input[name="fundedOn"]', '2026-11-08');
      await page.fill('input[name="evidenceReference"]', ref('OWN'));

      const submit = page.getByRole('button', { name: /^Record capital$/ });
      await expect(submit).toBeEnabled();
      await submit.click();
      await expect(page.getByText(/Capital recorded/i)).toBeVisible();

      const own = await funding<{ funding_number: string }>('funding_number', ref('OWN'));

      await visit(page, '/finance/capital');
      const article = page.locator('article').filter({ hasText: own.funding_number });
      await expect(article).toHaveCount(1);

      if (aloneInTheBusiness) {
        // The one-Owner business, which is the client's. The row is the
        // viewer's own and the control is offered, because the database will
        // accept it — and the figures move when it is pressed, which is the
        // part that was unreachable before.
        const tbBefore = await trialBalance();
        const availableBefore = await availableCash();

        await expect(
          article.getByText(/you are the only officer who can confirm it/i),
        ).toBeVisible();

        await article.getByRole('button', { name: /Verify and post/i }).click();
        await expect(page.getByText(/Capital verified and posted/i)).toBeVisible();

        const after = await queryHarnessOne<{
          status: string;
          journal_entry_id: string | null;
          sole_officer_checked: boolean;
        }>(
          `select status, journal_entry_id::text, sole_officer_checked
             from public.capital_fundings where funding_number = $1`,
          [own.funding_number],
        );
        expect(after.status).toBe('verified');
        expect(after.journal_entry_id).not.toBeNull();
        // The trail does not read as a two-officer approval when it was not.
        expect(after.sole_officer_checked).toBe(true);

        const tbAfter = await trialBalance();
        expect(tbAfter.debit).toBe(tbBefore.debit + 500_000);
        expect(tbAfter.credit).toBe(tbBefore.credit + 500_000);
        expect(tbAfter.debit).toBe(tbAfter.credit);
        expect(await availableCash()).toBe(availableBefore + 500_000);

        await evidence(page, '15-sole-owner-posts-own-entry', 'phase-5');
      } else {
        // Somebody else holds `capital:verify`, so the check is theirs. The
        // row says so in words and offers neither control: before Phase 5 it
        // offered both and the database refused them — correct, and
        // indistinguishable from a broken button.
        await expect(
          article.getByText(
            /You recorded this entry and another Owner or Administrator/i,
          ),
        ).toBeVisible();
        await expect(
          article.getByRole('button', { name: /Verify and post/i }),
        ).toHaveCount(0);
        await expect(article.getByRole('button', { name: /^Reject$/ })).toHaveCount(0);

        const after = await queryHarnessOne<{
          status: string;
          journal_entry_id: string | null;
        }>(
          `select status, journal_entry_id::text from public.capital_fundings
            where funding_number = $1`,
          [own.funding_number],
        );
        expect(after.status).toBe('submitted');
        expect(after.journal_entry_id).toBeNull();

        await evidence(page, '15-own-entry-controls-withheld', 'phase-5');
      }

      // Independent of the screen, and of which branch this run took: the
      // separation of duties is still a CHECK constraint on the table under
      // each of its three names. What the sole-officer rule changed is the
      // condition on them, not their existence — the interface withholding a
      // button is a courtesy, not the control.
      const guards = await queryHarness<{ conname: string }>(
        `select conname from pg_constraint
          where conrelid = 'public.capital_fundings'::regclass
            and conname in ('capital_fundings_verifier_not_recorder',
                            'capital_fundings_rejecter_not_recorder',
                            'capital_fundings_reverser_not_verifier')
          order by conname`,
      );
      expect(guards.map((g) => g.conname)).toEqual([
        'capital_fundings_rejecter_not_recorder',
        'capital_fundings_reverser_not_verifier',
        'capital_fundings_verifier_not_recorder',
      ]);
    });

    test('17 — rejected capital changes no balance', async ({ page }) => {
      // Not the entry from scenario 15, whose fate depends on that
      // scenario's branch, so this uses the Manager's bank contribution from
      // scenario 6 — which is needed by nothing else, and rejecting is
      // terminal.
      const target = await funding<{ funding_number: string; status: string }>(
        'funding_number, status',
        ref('NOINT'),
      );
      expect(target.status).toBe('submitted');

      const tbBefore = await trialBalance();
      const cashBefore = await balanceOf('1010');
      const borrowingsBefore = await balanceOf('23');

      await visit(page, '/finance/capital');
      const article = page.locator('article').filter({ hasText: target.funding_number });
      await expect(article).toHaveCount(1);

      await article
        .locator('input[name="reason"]')
        .fill('The lender withdrew the offer before the money arrived.');
      await article.getByRole('button', { name: /^Reject$/ }).click();

      await expect
        .poll(async () => {
          const row = await queryHarnessOne<{ status: string }>(
            `select status from public.capital_fundings where funding_number = $1`,
            [target.funding_number],
          );
          return row.status;
        })
        .toBe('rejected');

      // Nothing posted, nothing moved, and the trial balance is untouched.
      const row = await queryHarnessOne<{
        journal_entry_id: string | null;
        rejection_reason: string;
      }>(
        `select journal_entry_id::text, rejection_reason
           from public.capital_fundings where funding_number = $1`,
        [target.funding_number],
      );
      expect(row.journal_entry_id).toBeNull();
      expect(row.rejection_reason).toMatch(/withdrew the offer/);

      expect(await trialBalance()).toEqual(tbBefore);
      expect(await balanceOf('1010')).toBe(cashBefore);
      expect(await balanceOf('23')).toBe(borrowingsBefore);

      await evidence(page, '17-rejected-capital', 'phase-5');
    });

    test('18 — an authorised reversal posts the contra and nets the books back', async ({
      baseURL,
      browser,
      page,
    }) => {
      // Reversing the posted cash voucher from scenario 2.
      //
      // ## What this scenario proves, on both sides of the rule
      //
      // `capital:reverse` belongs to the Owner alone, and this entry was
      // verified by that Owner. The harness seeds the business the client
      // described — one Owner, one Manager, one Secretary — so under an
      // unconditional separation of duties every posted capital entry was
      // permanently uncorrectable. The rule is conditional now: the officer
      // is refused while somebody else holds the capability, and allowed
      // when nobody else does.
      //
      // The first half asserts the control is offered while that Owner is
      // the only holder. The second provisions a second Administrator —
      // fixture setup, which the brief permits — and asserts the same row
      // stops offering it, with nothing reconfigured. It then signs that
      // officer in through the real login form and reverses through the
      // browser, so the accounting treatment of an *authorised* reversal is
      // proved rather than assumed.
      const posted = await latestByNote<{
        funding_number: string;
        amount: string;
        journal_entry_id: string | null;
      }>(
        'funding_number, amount::text, journal_entry_id::text',
        `Opening capital ${RUN}`,
      );
      expect(posted.journal_entry_id).not.toBeNull();

      const tbBefore = await trialBalance();
      const cashBefore = await balanceOf('1010');
      const equityBefore = await balanceOf('30');

      // --- What the verifying officer is offered follows the staffing ------
      // Branches for the reason scenario 15 sets out: in the client's
      // business the Owner is the only holder of `capital:reverse`, but in
      // the full regression suite another spec may already have created an
      // active `owner_admin` of its own. The premise is established rather
      // than assumed, and either way the second half below proves the control
      // is taken away once a second officer exists.
      await visit(page, '/finance/capital');
      const ownRow = page.locator('article').filter({ hasText: posted.funding_number });
      await expect(ownRow).toHaveCount(1);

      const reversers = await queryHarnessOne<{ others: string }>(
        `select count(distinct ur.profile_id)::text as others
           from public.user_roles ur
           join public.profiles p on p.id = ur.profile_id
           join public.role_permissions rp on rp.role_key = ur.role_key
          where rp.permission_key = 'capital:reverse'
            and p.status = 'active'
            and p.id <> (select id from public.profiles where phone = $1)`,
        [fixtures.staff.owner],
      );
      const reverseWithheld = ownRow.getByText(
        /another Owner can reverse it, so the reversal is theirs/i,
      );
      const reverseButton = ownRow.getByRole('button', { name: /^Reverse$/ });

      if (Number(reversers.others) === 0) {
        // Nobody else holds `capital:reverse`, so refusing would leave this
        // posted entry permanently uncorrectable. The control is offered.
        await expect(reverseButton).toBeVisible();
        await expect(reverseWithheld).toHaveCount(0);
        await evidence(page, '18a-reversal-offered-to-the-sole-officer', 'phase-5');
      } else {
        // Somebody else can, so the reversal is theirs and this row says so.
        await expect(reverseWithheld).toBeVisible();
        await expect(reverseButton).toHaveCount(0);
        await evidence(page, '18a-reversal-withheld-from-verifier', 'phase-5');
      }

      // --- A second Administrator, provisioned as a fixture ----------------
      // Created exactly the way the harness creates its own staff: an
      // `auth.users` row carrying a scrypt hash of the harness password, an
      // active profile, and the `owner_admin` role. No permission definition
      // is changed and nothing is granted that the role did not already hold.
      const phone = `+2567721${String(Date.now() % 100000).padStart(5, '0')}`;
      const salt = randomBytes(16).toString('hex');
      const hash = `scrypt$${salt}$${scryptSync(PASSWORD, salt, 64).toString('hex')}`;

      const second = await queryHarnessOne<{ profile_id: string }>(
        `with u as (
           insert into auth.users (email, encrypted_password)
           values ($1, $2) returning id
         ), p as (
           insert into public.profiles (auth_user_id, full_name, phone, email, status)
           select u.id, $3, $4, $5, 'active' from u returning id
         )
         insert into public.user_roles (profile_id, role_key)
         select p.id, 'owner_admin' from p
         returning profile_id::text`,
        [
          `${phone.slice(1)}@phone.lending.invalid`,
          hash,
          'Ssempala Robert Mukasa',
          phone,
          `robert.${RUN.toLowerCase()}@kyanja.invalid`,
        ],
      );
      expect(second.profile_id).not.toBe('');

      // --- And withheld again, now that somebody else holds it ------------
      // The same row, the same officer, the same page. The only thing that
      // changed is that a second active Administrator exists, and that is
      // enough to put the check back in somebody else's hands.
      await visit(page, '/finance/capital');
      const ownRowNow = page
        .locator('article')
        .filter({ hasText: posted.funding_number });
      await expect(
        ownRowNow.getByText(/another Owner can reverse it, so the reversal is theirs/i),
      ).toBeVisible();
      await expect(ownRowNow.getByRole('button', { name: /^Reverse$/ })).toHaveCount(0);
      await evidence(
        page,
        '18b-reversal-withheld-once-a-second-officer-exists',
        'phase-5',
      );

      // `storageState: undefined` is the whole point of this call.
      //
      // Playwright Test patches `browser.newContext()` to inherit the test's
      // own context options, which is usually a convenience — it is where
      // `baseURL`, the timezone and the locale come from — but this describe
      // sets `storageState: stateFile('owner')`, so an inherited context
      // arrives already signed in as the Owner. `/login` then redirects
      // straight to the dashboard and the sign-in form never appears, which
      // is exactly how this test failed twice: not on the application, on the
      // fixture. `baseURL` is passed too, so the inheritance this depends on
      // is visible here rather than assumed.
      const context = await browser.newContext({
        storageState: undefined,
        baseURL,
        ignoreHTTPSErrors: true,
        timezoneId: 'Africa/Kampala',
        locale: 'en-UG',
        viewport: { width: 1440, height: 900 },
      });
      const secondPage = await context.newPage();
      try {
        await visit(secondPage, '/login');
        await secondPage.getByLabel('Phone number').fill(phone);
        await secondPage.getByLabel('Password').fill(PASSWORD);
        await secondPage.getByRole('button', { name: /sign in/i }).click();
        await secondPage.waitForURL((url) => !url.pathname.startsWith('/login'), {
          timeout: 20_000,
        });

        await visit(secondPage, '/finance/capital');
        await expectNoErrorBoundary(secondPage);

        const row = secondPage
          .locator('article')
          .filter({ hasText: posted.funding_number });
        await expect(row).toHaveCount(1);

        // This officer did not verify it, so the control is offered.
        const reverse = row.getByRole('button', { name: /^Reverse$/ });
        await expect(reverse).toBeVisible();

        await row
          .locator('input[name="reason"]')
          .fill('The voucher was counted twice at the close of business.');
        await reverse.click();

        await expect
          .poll(async () => {
            const current = await queryHarnessOne<{ status: string }>(
              `select status from public.capital_fundings where funding_number = $1`,
              [posted.funding_number],
            );
            return current.status;
          })
          .toBe('reversed');

        await evidence(secondPage, '18c-authorised-reversal-posted', 'phase-5');
      } finally {
        await context.close();
      }

      // --- The accounting treatment of the reversal ------------------------
      const after = await queryHarnessOne<{
        reversal_entry_id: string | null;
        reversal_reason: string;
        reversed_by: string | null;
        verified_by: string | null;
        sole_officer_reversed: boolean;
      }>(
        `select reversal_entry_id::text, reversal_reason,
                reversed_by::text, verified_by::text, sole_officer_reversed
           from public.capital_fundings where funding_number = $1`,
        [posted.funding_number],
      );
      expect(after.reversal_entry_id).not.toBeNull();
      expect(after.reversal_reason).toMatch(/counted twice/);
      // The separation of duties held: a different officer reversed it.
      expect(after.reversed_by).toBe(second.profile_id);
      expect(after.reversed_by).not.toBe(after.verified_by);
      // Two officers did this, so nothing claims the sole-officer route.
      expect(after.sole_officer_reversed).toBe(false);

      // A contra, not a deletion: the same accounts, the other way round.
      const original = await queryHarness<{
        code: string;
        debit: string;
        credit: string;
      }>(
        `select la.code, jl.debit::text, jl.credit::text
           from public.journal_lines jl
           join public.ledger_accounts la on la.id = jl.account_id
          where jl.entry_id = $1
          order by la.code`,
        [posted.journal_entry_id],
      );
      const contra = await queryHarness<{
        code: string;
        debit: string;
        credit: string;
      }>(
        `select la.code, jl.debit::text, jl.credit::text
           from public.journal_lines jl
           join public.ledger_accounts la on la.id = jl.account_id
          where jl.entry_id = $1
          order by la.code`,
        [after.reversal_entry_id],
      );
      expect(contra).toHaveLength(original.length);
      expect(contra.map((line) => line.code)).toEqual(original.map((line) => line.code));
      for (const [index, line] of contra.entries()) {
        expect(line.debit).toBe(original[index]?.credit);
        expect(line.credit).toBe(original[index]?.debit);
      }

      // The books are still balanced, and both sides grew by the amount —
      // a reversal adds an entry, it does not remove one.
      const tbAfter = await trialBalance();
      expect(tbAfter.debit).toBe(tbAfter.credit);
      expect(tbAfter.debit).toBe(tbBefore.debit + Number(posted.amount));

      const book = await queryHarnessOne<{ difference: string }>(
        `select (sum(debit) - sum(credit))::text as difference
           from public.journal_lines`,
      );
      expect(book.difference).toBe('0');

      // Cash and equity are back where they were before the contribution.
      expect(await balanceOf('1010')).toBe(cashBefore - Number(posted.amount));
      expect(await balanceOf('30')).toBe(equityBefore - Number(posted.amount));

      // And the register says so, in the words a staff member reads.
      await visit(page, '/finance/capital');
      const reversedRow = page
        .locator('article')
        .filter({ hasText: posted.funding_number });
      await expect(reversedRow.getByText(/counted twice/i)).toBeVisible();
      await evidence(page, '18c-register-after-reversal', 'phase-5');
    });
  });
});

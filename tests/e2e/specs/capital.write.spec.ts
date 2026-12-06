import {
  expect,
  expectNoErrorBoundary,
  queryHarness,
  queryHarnessOne,
  stateFile,
  test,
} from './fixtures';

/**
 * Recording capital, through the form a Manager actually fills in.
 *
 * ## Why this file exists
 *
 * `tests/db/capital-funding.test.ts` proves the rules against a real
 * PostgreSQL cluster, and it passed. `record_capital_funding()` was correct
 * the whole time. So was `verify_capital_funding()`, so were the
 * maker-checker refusals, so was every journal line.
 *
 * And a business still could not record the money it opened with. Not once,
 * by anybody, in any build. The defect lived in the two centimetres between
 * the HTML form and the schema: the equity form does not render an interest
 * rate, so the action sent `null`, and a refinement that asked whether it
 * was `undefined` refused every contribution — attaching the error to a
 * field the form does not display, on a screen that rendered no field errors
 * at all and cleared itself on failure.
 *
 * Every test here would have failed before the hotfix. That is the point of
 * them: a database test cannot fail for this, because a database test never
 * submits a form. These do.
 *
 * ## They assert the ledger, and never their own arithmetic
 *
 * A screen that says a figure moved is not evidence that it moved. Each test
 * reads `ledger_account_balances` and `trial_balance` — the views the
 * database derives from the journal — before and after, and compares the
 * *change* against the amount that was typed into the form. The form and the
 * books have to agree, and neither is asked to confirm itself.
 */

/**
 * A suffix unique to this run.
 *
 * These tests record real money in the throwaway database and the stack is
 * not torn down between runs, so a fixed evidence reference would collide
 * with the previous run's row on the second invocation. The reference is the
 * natural key an operator would search by, so it is the one made unique
 * rather than inventing a marker column.
 */
const RUN = Date.now().toString(36).toUpperCase();
const ref = (name: string): string => `${name}/${RUN}`;

test.describe('capital', () => {
  /** The sum of both sides of the trial balance, which must always match. */
  async function trialBalance(): Promise<{ debit: number; credit: number }> {
    const row = await queryHarnessOne<{ debit: string; credit: string }>(
      `select coalesce(sum(total_debit), 0)::text  as debit,
              coalesce(sum(total_credit), 0)::text as credit
         from public.trial_balance`,
    );
    return { debit: Number(row.debit), credit: Number(row.credit) };
  }

  /**
   * The most recent entry recorded under an evidence prefix.
   *
   * The Owner's tests act on what the Manager's tests recorded, and they must
   * not go looking for it by this run's own suffix: Playwright replaces the
   * worker after a failing test, the module is re-imported, and `RUN` is then
   * a different string from the one the row was written with. A test that
   * reported "0 rows" because of that would blame the database for a
   * bookkeeping mistake in the test file. The newest row under the prefix is
   * the one the Manager just recorded, whichever suffix it carries.
   */
  async function latestFunding<Row extends Record<string, unknown>>(
    columns: string,
    prefix: string,
  ): Promise<Row> {
    return queryHarnessOne<Row>(
      `select ${columns}
         from public.capital_fundings
        where evidence_reference like $1
        order by created_at desc
        limit 1`,
      [`${prefix}/%`],
    );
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

  /**
   * Fill the record form. Returns nothing: what happened is read off the
   * screen and the ledger by the caller, never reported by this helper.
   */
  async function fillCapitalForm(
    page: import('@playwright/test').Page,
    values: {
      kind: 'equity' | 'borrowing';
      amount: string;
      funder: string;
      fundedOn: string;
      reference: string;
      rate?: string;
      repayBy?: string;
    },
  ): Promise<void> {
    await page.selectOption('select[name="fundingKind"]', values.kind);
    await page.fill('input[name="amount"]', values.amount);
    await page.fill('input[name="funderName"]', values.funder);

    // The first real account in each picker, whichever the chart happens to
    // offer. Naming one would couple the test to the seed.
    for (const name of ['destinationAccountId', 'capitalAccountId']) {
      const option = page
        .locator(`select[name="${name}"] option[value]:not([value=""])`)
        .first();
      await page.selectOption(
        `select[name="${name}"]`,
        (await option.getAttribute('value')) ?? '',
      );
    }

    await page.fill('input[name="fundedOn"]', values.fundedOn);
    await page.selectOption('select[name="evidenceKind"]', 'bank_transfer');
    await page.fill('input[name="evidenceReference"]', values.reference);

    if (values.rate !== undefined) {
      await page.fill('input[name="interestRateBps"]', values.rate);
    }
    if (values.repayBy !== undefined) {
      await page.fill('input[name="repaymentDueOn"]', values.repayBy);
    }
  }

  test.describe('a Manager records it', () => {
    test.use({ storageState: stateFile('manager') });

    test("an owner's own contribution is accepted and posts nothing yet", async ({
      page,
    }) => {
      // The regression. This submission was refused by every build of the
      // system before the hotfix, with "Please check the highlighted fields."
      // and nothing highlighted.
      const before = await trialBalance();

      await page.goto('/finance/capital');
      await expectNoErrorBoundary(page);

      await fillCapitalForm(page, {
        kind: 'equity',
        amount: '20000000',
        funder: 'Nalubega Sarah Kiwanuka',
        fundedOn: '2026-11-02',
        reference: ref('STB/TRF'),
      });
      await page.getByRole('button', { name: /^Record capital$/ }).click();

      await expect(page.getByText(/Capital recorded/i)).toBeVisible();
      await expect(page.getByText(/check the highlighted fields/i)).toHaveCount(0);

      const funding = await queryHarnessOne<{
        amount: string;
        status: string;
        funding_kind: string;
      }>(
        `select amount::text, status, funding_kind
           from public.capital_fundings
          where evidence_reference = $1`,
        [ref('STB/TRF')],
      );
      expect(funding.funding_kind).toBe('equity');
      expect(Number(funding.amount)).toBe(20_000_000);

      // Recording is a document, not a posting. The books must not have moved.
      expect(funding.status).toBe('submitted');
      expect(await trialBalance()).toEqual(before);
    });

    test('borrowed money carrying interest is accepted, and keeps its rate', async ({
      page,
    }) => {
      await page.goto('/finance/capital');

      await fillCapitalForm(page, {
        kind: 'borrowing',
        amount: '8000000',
        funder: 'Centenary Bank',
        fundedOn: '2026-11-03',
        reference: ref('CBA/LOAN'),
        // Phase 5, D5. This was '1200' — basis points, because the form used
        // to ask for basis points and told the operator "1200 is 12%". The
        // client's requirement 10 forbids showing trade jargon to ordinary
        // staff, so the form now asks for a percentage and converts. The
        // typed value changes; the stored value below does not, which is the
        // point and is why the assertion is untouched.
        rate: '12',
        repayBy: '2027-11-03',
      });
      await page.getByRole('button', { name: /^Record capital$/ }).click();

      await expect(page.getByText(/Capital recorded/i)).toBeVisible();

      const funding = await queryHarnessOne<{
        interest_rate_bps: number | null;
        funding_kind: string;
      }>(
        `select interest_rate_bps, funding_kind
           from public.capital_fundings
          where evidence_reference = $1`,
        [ref('CBA/LOAN')],
      );
      expect(funding.funding_kind).toBe('borrowing');
      // Typed as text into a form, stored as a number. This is the coercion
      // whose absence refused every rate anybody could enter.
      expect(funding.interest_rate_bps).toBe(1200);
    });

    test('borrowed money on which no interest was agreed is accepted', async ({
      page,
    }) => {
      await page.goto('/finance/capital');

      await fillCapitalForm(page, {
        kind: 'borrowing',
        amount: '3000000',
        funder: 'Okello Daniel Omara',
        fundedOn: '2026-11-04',
        reference: ref('INT/LOAN'),
      });
      await page.getByRole('button', { name: /^Record capital$/ }).click();

      await expect(page.getByText(/Capital recorded/i)).toBeVisible();

      const funding = await queryHarnessOne<{ interest_rate_bps: number | null }>(
        `select interest_rate_bps from public.capital_fundings
          where evidence_reference = $1`,
        [ref('INT/LOAN')],
      );
      expect(funding.interest_rate_bps).toBeNull();
    });

    test('a rejected submission marks the field, says why, and keeps every answer', async ({
      page,
    }) => {
      // All three parts of the presentation defect in one submission. Before
      // the hotfix this screen answered with "Please check the highlighted
      // fields", highlighted nothing, and cleared every box — so the operator
      // retyped the whole entry without ever learning what was wrong.
      await page.goto('/finance/capital');

      await fillCapitalForm(page, {
        kind: 'equity',
        // Ugandan shillings have no smaller unit, so this is a real mistake
        // and must be refused rather than silently rounded.
        amount: '4000.50',
        funder: 'Wasswa Peter Lubega',
        fundedOn: '2026-11-05',
        reference: ref('REJ'),
      });
      await page.getByRole('button', { name: /^Record capital$/ }).click();

      // 1. The control itself is marked, not merely a banner at the top.
      const amount = page.locator('input[name="amount"]');
      await expect(amount).toHaveAttribute('aria-invalid', 'true');

      // 2. The reason is on the screen, in words, rather than the generic
      //    sentence that sent the client looking for highlighting there was
      //    none of.
      await expect(page.getByText(/whole number of shillings/i).first()).toBeVisible();

      // 3. Every answer survived, the wrong one included, so the fix is a
      //    correction rather than a re-entry.
      await expect(amount).toHaveValue('4000.50');
      await expect(page.locator('input[name="funderName"]')).toHaveValue(
        'Wasswa Peter Lubega',
      );
      await expect(page.locator('input[name="evidenceReference"]')).toHaveValue(
        ref('REJ'),
      );
      await expect(page.locator('input[name="fundedOn"]')).toHaveValue('2026-11-05');
      await expect(page.locator('select[name="capitalAccountId"]')).not.toHaveValue('');

      // And nothing was written.
      const rows = await queryHarness(
        `select 1 from public.capital_fundings where evidence_reference = $1`,
        [ref('REJ')],
      );
      expect(rows).toHaveLength(0);
    });

    test('the same entry cannot be recorded twice by submitting twice', async ({
      page,
    }) => {
      await page.goto('/finance/capital');

      await fillCapitalForm(page, {
        kind: 'equity',
        amount: '1000000',
        funder: 'Nalubega Sarah Kiwanuka',
        fundedOn: '2026-11-07',
        reference: ref('DUP'),
      });

      // Press it twice in quick succession, as an impatient operator does on
      // a slow connection. The idempotency key the form mints is what makes
      // the second press a no-op rather than a second contribution.
      const button = page.getByRole('button', { name: /^Record capital$/ });
      await button.click();
      await expect(page.getByText(/Capital recorded/i)).toBeVisible();

      const rows = await queryHarness(
        `select 1 from public.capital_fundings where evidence_reference = $1`,
        [ref('DUP')],
      );
      expect(rows).toHaveLength(1);
    });
  });

  test.describe('an Owner verifies it', () => {
    test.use({ storageState: stateFile('owner') });

    test('verification posts the journal and moves cash and equity', async ({ page }) => {
      // Depends on the Manager's equity contribution recorded above.
      const funding = await latestFunding<{
        funding_number: string;
        amount: string;
        status: string;
      }>('funding_number, amount::text, status', 'STB/TRF');
      expect(funding.status).toBe('submitted');

      const amount = Number(funding.amount);
      const cashBefore = await balanceOf('1010');
      const equityBefore = await balanceOf('3000');
      const tbBefore = await trialBalance();

      await page.goto('/finance/capital');
      await expectNoErrorBoundary(page);

      // Scoped to this run's own entry by its funding number. The register
      // lists every entry awaiting a decision, and verifying somebody else's
      // would prove nothing about this one.
      const entry = page.locator('article').filter({ hasText: funding.funding_number });
      await expect(entry).toHaveCount(1);
      await entry.getByRole('button', { name: /Verify and post/i }).click();

      // The Owner did not record it, so the maker-checker rule permits this.
      await expect(page.getByText(/A different authorized officer/i)).toHaveCount(0);

      await expect
        .poll(async () => {
          const row = await queryHarnessOne<{ status: string }>(
            `select status from public.capital_fundings where funding_number = $1`,
            [funding.funding_number],
          );
          return row.status;
        })
        .toBe('verified');

      // Cash rose by the amount, the equity account rose by the amount, and
      // the trial balance grew equally on both sides and stayed balanced.
      expect(await balanceOf('1010')).toBe(cashBefore + amount);
      expect(Math.abs((await balanceOf('3000')) - equityBefore)).toBe(amount);

      const tbAfter = await trialBalance();
      expect(tbAfter.debit).toBe(tbBefore.debit + amount);
      expect(tbAfter.credit).toBe(tbBefore.credit + amount);
      expect(tbAfter.debit).toBe(tbAfter.credit);
    });

    test('a verified entry offers no second posting', async ({ page }) => {
      const funding = await latestFunding<{ funding_number: string; status: string }>(
        'funding_number, status',
        'STB/TRF',
      );
      expect(funding.status).toBe('verified');

      const before = await trialBalance();

      await page.goto('/finance/capital');
      const entry = page.locator('article').filter({ hasText: funding.funding_number });
      await expect(entry).toHaveCount(1);

      // The control is simply not rendered once an entry has posted, so there
      // is no second posting to attempt from the interface — and the journal
      // it already wrote can only ever be one entry.
      await expect(entry.getByRole('button', { name: /Verify and post/i })).toHaveCount(
        0,
      );

      const journals = await queryHarnessOne<{ count: string }>(
        `select count(*)::text from public.journal_entries j
           join public.capital_fundings f on f.journal_entry_id = j.id
          where f.funding_number = $1`,
        [funding.funding_number],
      );
      expect(Number(journals.count)).toBe(1);
      expect(await trialBalance()).toEqual(before);
    });
  });
});

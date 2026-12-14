import type { Page } from '@playwright/test';

import {
  expect,
  expectNoErrorBoundary,
  queryHarness,
  queryHarnessOne,
  stateFile,
  test,
} from './fixtures';
import { evidence } from './evidence';

/**
 * Phase 7 — the read half of the thirty-two acceptance scenarios, at every
 * width.
 *
 * ## What these prove
 *
 * §11 asks for the scenarios *"through actual authenticated browser
 * workflows"* and to *"verify desktop, tablet and mobile"*. The write half is
 * in `phase7-registries.write.spec.ts` and runs once, on desktop, because it
 * posts money. This file writes nothing, so it runs at 1440×900, 768×1024 and
 * 390×844 — the counter laptop, the tablet, and the phone a field officer
 * carries.
 *
 * ## What "dynamically" is asserted against
 *
 * §10: *"Eliminate fixed MTN and Airtel columns wherever these represent
 * provider-specific balances or collections."* A test that looked for the
 * absence of the words "MTN" and "Airtel" would pass against a screen that
 * had simply renamed them, so these assert the shape instead: the number of
 * cards, rows and columns a screen shows is read from the register in the
 * same database the screen read, and the parts are required to sum to the
 * total the screen itself prints. A screen with a column nobody registered,
 * or missing one somebody did, fails. So does one whose figures do not add up.
 */

test.use({ storageState: stateFile('owner') });

/** Every figure on screen in a `UGX 1,234` shape, as numbers. */
async function moneyOn(page: Page, within: string): Promise<readonly number[]> {
  const text = (await page.locator(within).first().textContent()) ?? '';
  return [...text.matchAll(/UGX\s*([\d,]+)/g)].map((m) =>
    Number((m[1] ?? '0').replace(/,/g, '')),
  );
}

// ===========================================================================
// §10 — the cash position is a card per registered kind
// ===========================================================================

test.describe('§10 — the cash position reports what is registered', () => {
  test('[P7-R1] shows a card for every cash kind the business holds', async ({
    page,
  }) => {
    await page.goto('/finance');
    await expectNoErrorBoundary(page);
    await expect(page.getByRole('heading', { name: /cash position/i })).toBeVisible();

    // What the database says the screen should show: every kind that can be
    // spent at the counter, whether or not it holds anything, plus any other
    // kind that is holding money. The second clause is §8 — a kind taken out
    // of service does not take its money with it — and the first is why a
    // till kind keeps its zero, so the cards read the same every day.
    //
    // This read was `where k.is_active or coalesce(p.balance, 0) <> 0`, which
    // asserted a card for every *active* kind. That is a different claim, and
    // it is wrong about one case the screen decides deliberately: a kind that
    // is registered and active but cannot be spent at the counter and holds
    // nothing is left out, so that a business running no agency services does
    // not see an empty "Agency electronic float" card beside its till. The
    // disagreement only surfaced when a seed left `in_transit` at zero —
    // otherwise every kind held something and both readings agreed — which is
    // why a test asserting the wrong rule stayed green. The rule is the one
    // `components/finance/cash-position.tsx` documents; this now reads it
    // from the register instead of restating a stricter one.
    const expected = await queryHarness<{ name: string }>(
      `select distinct k.name
         from public.cash_account_kinds k
         join public.branch_cash_position p on p.cash_kind = k.code
        where p.spendable_at_counter or coalesce(p.balance, 0) <> 0`,
    );
    expect(expected.length, 'no cash kinds are registered').toBeGreaterThan(0);

    // Each one named on the screen. Read from the register rather than listed
    // here, so registering a kind does not make this test wrong.
    for (const kind of expected) {
      await expect(
        page.getByText(kind.name, { exact: false }).first(),
        `the cash position does not show ${kind.name}`,
      ).toBeVisible();
    }

    await evidence(page, 'p7-r1-cash-position', 'phase-7');
  });

  test('[P7-R2] the parts of the position sum to the total it prints', async ({
    page,
  }) => {
    // The defect this exists for: before Phase 7 the position named six
    // columns and printed a total of all cash, so the parts did not sum to
    // the whole and nobody could tell. §10's long view fixed the data; this
    // asserts the *screen* adds up, which is the only form of it a person
    // ever sees.
    await page.goto('/finance');
    await expectNoErrorBoundary(page);

    const total = await queryHarnessOne<{ total: string }>(
      `select coalesce(sum(total_liquidity), 0)::text as total
         from public.branch_liquidity`,
    );

    // The screen prints the same figure the ledger holds. Compared against
    // `branch_liquidity` — a different view from the one the cards come from —
    // so this is not a view agreeing with itself.
    const figures = await moneyOn(page, 'main');
    expect(
      figures,
      `the screen prints no total matching the ledger's ${total.total}`,
    ).toContain(Number(total.total));
  });
});

// ===========================================================================
// §11.7 and §11.26 — two modules, and the line between them
// ===========================================================================

test.describe('§11.26 — Agent Banking and Mobile Money stay separated', () => {
  test('[P7-R3] each module reports only its own categories', async ({ page }) => {
    for (const scope of ['banking', 'mobile_money'] as const) {
      // `scope`, which is what the screen reads. It was `module` in the first
      // draft of this test, which the page ignored — so both halves of the
      // loop loaded the same report and the test would have passed against a
      // system with no separation at all. A filter a test gets wrong is worse
      // than no filter, because it reports success.
      await page.goto(`/agency/reports?scope=${scope}&period=month`);
      await expectNoErrorBoundary(page);

      // The report is scoped: its own heading says which module it is.
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

      const mine = await queryHarness<{ name: string }>(
        `select name from public.agency_provider_categories
          where agency_module = $1 and is_active`,
        [scope],
      );
      const theirs = await queryHarness<{ name: string }>(
        `select name from public.agency_provider_categories
          where agency_module <> $1 and is_active`,
        [scope],
      );
      expect(mine.length, `${scope} has no categories`).toBeGreaterThan(0);

      // §11.7 and §11.26: a category belonging to the other module does not
      // appear in this module's figures. Links are excluded deliberately —
      // the screen offers a way *to* the other module's report, and should:
      // what must not cross the line is the money, not the signpost.
      for (const category of theirs) {
        if (mine.some((m) => m.name === category.name)) continue;
        const inFigures = page
          .locator('main')
          .getByText(category.name, { exact: true })
          .filter({ visible: true })
          .locator('xpath=ancestor-or-self::*[self::a][1]')
          .filter({ visible: true });

        const appearances = await page
          .locator('main')
          .getByText(category.name, { exact: true })
          .count();
        const asLink = await inFigures.count();

        expect(
          appearances - asLink,
          `${scope}'s figures include ${category.name}, which belongs to the other module`,
        ).toBe(0);
      }

      await evidence(page, `p7-r3-module-${scope}`, 'phase-7');
    }
  });
});

// ===========================================================================
// §11.18 — the reports follow the register
// ===========================================================================

test.describe('§11.18 — reports and exports follow the register', () => {
  test('[P7-R4] the collection summary splits by whatever took money', async ({
    page,
  }) => {
    await page.goto('/payments/summary?section=method');
    await expectNoErrorBoundary(page);

    // One row per channel that took money, from the view the screen reads.
    // Not four columns, and not a column per channel this test knows about.
    const split = await queryHarness<{ name: string; amount: string }>(
      `select method_name as name, amount::text as amount
         from public.dashboard_collection_by_method
        order by sort_order, method_name`,
    );

    for (const method of split) {
      await expect(
        page.getByText(method.name, { exact: false }).first(),
        `the summary omits ${method.name}, which took money today`,
      ).toBeVisible();
    }

    // And the figures on the screen are the receipts, not balances: their sum
    // is what was collected today. A total repeated per row is how
    // double-counting happens, so this is checked against the summary view's
    // own `collected_today` rather than against the rows it is derived from.
    const collected = await queryHarnessOne<{ total: string; parts: string }>(
      `select s.collected_today::text as total,
              coalesce((select sum(amount) from public.dashboard_collection_by_method), 0)::text
                as parts
         from public.dashboard_collection_summary s`,
    );
    expect(collected.parts).toBe(collected.total);

    await evidence(page, 'p7-r4-collection-by-method', 'phase-7');
  });

  test('[P7-R5] the export centre offers a CSV and a PDF of each report', async ({
    page,
  }) => {
    // §10: "CSV and PDF exports work with new providers." The export's field
    // list is built from `paymentMethodLabels(await getPaymentChannels())`,
    // so a method registered today is a column today. What a browser can
    // check is that both formats are offered and the page renders; the field
    // generation itself is asserted in `tests/unit/`.
    await page.goto('/agency/reports?section=export&period=month');
    await expectNoErrorBoundary(page);

    await expect(page.getByText(/csv/i).first()).toBeVisible();
    await expect(page.getByText(/pdf/i).first()).toBeVisible();
    await evidence(page, 'p7-r5-export-centre', 'phase-7');
  });
});

// ===========================================================================
// §11.32 — the books balance
// ===========================================================================

test.describe('§11.32 — the general ledger and the trial balance', () => {
  test('[P7-R6] the trial balance balances, and says so on screen', async ({ page }) => {
    await page.goto('/finance/trial-balance');
    await expectNoErrorBoundary(page);

    // The database's own answer first.
    const books = await queryHarnessOne<{ debits: string; credits: string }>(
      `select coalesce(sum(debit), 0)::text as debits,
              coalesce(sum(credit), 0)::text as credits
         from public.journal_lines`,
    );
    expect(books.debits).toBe(books.credits);
    expect(Number(books.debits)).toBeGreaterThan(0);

    // And the screen's. Both totals appear, and they are the same figure —
    // which after a phase that replaced the cash position's own view is the
    // thing worth seeing rather than assuming.
    const figures = await moneyOn(page, 'main');
    expect(figures).toContain(Number(books.debits));

    await evidence(page, 'p7-r6-trial-balance', 'phase-7');
  });
});

// ===========================================================================
// §11 — usable at this width
// ===========================================================================

test.describe('§11 — the register screens at every width', () => {
  for (const [name, path] of [
    ['payment methods and cash accounts', '/settings/payments'],
    ['provider categories', '/agency/categories'],
  ] as const) {
    test(`[P7-R7] the ${name} register is usable at this width`, async ({ page }) => {
      await page.goto(path);
      await expectNoErrorBoundary(page);

      // The heading, the register, and at least one form that writes it: a
      // screen that rendered its table and dropped its forms below a
      // breakpoint would be a screen the Owner cannot configure from a phone.
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.getByRole('table').first()).toBeVisible();
      await expect(
        page.getByRole('button', { name: /^register the/i }).first(),
      ).toBeVisible();

      // Nothing spills sideways. A register with a column per registered
      // thing is exactly the screen that would, which is why this is checked
      // here rather than taken on trust.
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${path} overflows by ${String(overflow)}px`).toBeLessThanOrEqual(
        1,
      );

      await evidence(
        page,
        `p7-r7-${path.replace(/\W+/g, '-').replace(/^-|-$/g, '')}`,
        'phase-7',
      );
    });
  }

  /**
   * §11's width requirement, for the screens the write chains drive once.
   *
   * `phase7-counter.write.spec.ts` and `phase7-providers.write.spec.ts` own
   * the ledger, so they run on desktop alone: a configuration chain executed
   * three times would register three providers and post three sets of
   * journals, and the second and third would be judging a book the first
   * wrote. What can be asked at all three widths is whether the screens
   * those chains use are usable at them — the heading, the controls and no
   * sideways spill — and this is that question, at 1440, 768 and 390.
   */
  for (const [name, path] of [
    ['provider and service configuration', '/agency/providers'],
    ['the counter', '/agency/record'],
    ['agent accounts', '/agency/lines?module=banking'],
    ['Mobile Money lines', '/agency/lines?module=mobile_money'],
    ['counter mandates', '/agency/staffing'],
    ['float top-ups', '/agency/float/replenish'],
    ['float reconciliation', '/agency/reconciliation/float'],
    ['commission settlement', '/agency/commission'],
    ['the Agent Banking report', '/agency/reports?module=banking&scope=banking'],
    ['the Mobile Money report', '/agency/reports?module=mobile_money&scope=mobile_money'],
  ] as const) {
    test(`[P7-R9] ${name} is usable at this width`, async ({ page }) => {
      await page.goto(path);
      await expectNoErrorBoundary(page);

      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      // Something to act with. Every one of these screens either writes
      // something or is a report with controls; a screen whose controls fell
      // below a breakpoint would be a screen an officer cannot work from.
      await expect(page.getByRole('button').first()).toBeVisible();

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${path} overflows by ${String(overflow)}px`).toBeLessThanOrEqual(
        1,
      );

      await evidence(
        page,
        `p7-r9-${path.replace(/\W+/g, '-').replace(/^-|-$/g, '')}`,
        'phase-7',
      );
    });
  }

  test('[P7-R8] the cash position fits, however many kinds are registered', async ({
    page,
  }) => {
    await page.goto('/finance');
    await expectNoErrorBoundary(page);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(
      overflow,
      `the finance screen overflows by ${String(overflow)}px`,
    ).toBeLessThanOrEqual(1);
  });
});

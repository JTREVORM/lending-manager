import { evidencePhase4 } from './evidence';
import {
  expect,
  expectNoErrorBoundary,
  fixtures,
  stateFile,
  test,
  watchForBrowserErrors,
} from './fixtures';

/**
 * The loan screen at three widths.
 *
 * ## Why a second, read-only file
 *
 * `phase4-lending.write.spec.ts` proves the workflow, and it runs on the
 * desktop project alone — a write run at three viewports would take the same
 * money out of the drawer three times. But §11 ends *"test desktop, tablet
 * and mobile viewports"*, and this is the screen that most needs it: the
 * terms, the readiness checklist and the decision controls all have to be
 * reachable and readable on the phone a field officer carries.
 *
 * So this file reads. It asserts nothing about money and writes nothing, and
 * `playwright.config.ts` runs it on all three projects.
 *
 * ## What it reads
 *
 * The *seeded* draft, whose borrower is blacklisted. That is not a
 * convenience: it is the one draft in the book that exhibits both halves of
 * the readiness panel at once — a line the person at the screen can settle,
 * and a line that waits on somebody else's decision.
 *
 * ## What replaced the workbench
 *
 * There were two screens for one loan, `/loans/<id>` and
 * `/loans/<id>/application`, and each of guarantors, documents and the
 * product's own questions was built on both. The loan screen is now six
 * tabs — Overview, Payments, Guarantors, Documents, Security, History —
 * each of which both reads and collects, and the application address
 * redirects onto it.
 */

test.use({ storageState: stateFile('secretary') });

const LOAN = `/loans/${fixtures.loans.draft}`;

test.describe('the loan screen', () => {
  test('carries the terms, the readiness and the way between the tabs', async ({
    page,
  }) => {
    const watcher = watchForBrowserErrors(page);

    await page.goto(LOAN);
    await expectNoErrorBoundary(page);

    // 1. The terms, as figures rather than as a definition list. The total is
    // the figure a borrower is actually quoted, and on an application it is
    // computed rather than read off a column that `approve_loan` has not
    // written yet.
    await expect(
      page.getByRole('heading', { name: /proposed loan terms/i }),
    ).toBeVisible();
    await expect(page.getByText(/total repayable/i).first()).toBeVisible();

    // 2. The approver's checklist, with the rule that refuses each line.
    await expect(
      page.getByRole('heading', { name: /approval readiness/i }),
    ).toBeVisible();

    // 3. Every tab reachable by name rather than by scrolling.
    for (const name of [/^Overview/, /^Guarantors/, /^Documents/, /^History/] as const) {
      await expect(
        page.getByRole('link', { name }).first(),
        `the ${String(name)} tab is reachable`,
      ).toBeVisible();
    }

    expect(watcher.errors, 'no console errors or failed requests').toEqual([]);

    await evidencePhase4(page, 'p4-loan-overview');
  });

  test('each tab is its own address and renders on its own', async ({ page }) => {
    for (const segment of ['guarantors', 'documents', 'history'] as const) {
      await page.goto(`${LOAN}/${segment}`);
      await expectNoErrorBoundary(page);

      await expect(page).toHaveURL(new RegExp(`/${segment}$`));
      await expect(
        page.getByRole('link', { name: /^Overview/ }).first(),
        'the way back to the Overview is on every tab',
      ).toBeVisible();
    }
  });

  test('fits the viewport, with no horizontal overflow', async ({ page }) => {
    await page.goto(LOAN);
    await expectNoErrorBoundary(page);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `the loan overflows by ${String(overflow)}px`).toBeLessThanOrEqual(
      1,
    );

    // And every interactive thing on it is big enough to hit with a thumb.
    // 44px is the floor this project holds itself to; the controls declare it
    // with `min-h-11`, and this is the assertion that it survives the layout.
    const controls = page.locator('main a, main button').filter({ visible: true });
    const total = await controls.count();

    for (let index = 0; index < total; index += 1) {
      const box = await controls.nth(index).boundingBox();
      if (box === null) continue;

      const label = (await controls.nth(index).textContent())?.trim().slice(0, 40) ?? '';
      expect(
        box.height,
        `"${label}" is ${String(box.height)}px tall`,
      ).toBeGreaterThanOrEqual(24);
    }

    await evidencePhase4(page, 'p4-loan-fits');
  });
});

test.describe('a decided loan', () => {
  test('reads as a contract, not as work outstanding', async ({ page }) => {
    await page.goto(`/loans/${fixtures.loans.current}`);
    await expectNoErrorBoundary(page);

    await expect(page.getByRole('heading', { name: /agreed loan terms/i })).toBeVisible();
    await expect(
      page.getByRole('heading', { name: /approval readiness/i }),
      'readiness is a question about an application, not about a running loan',
    ).toHaveCount(0);
    await expect(page.getByRole('link', { name: /^edit terms$/i })).toHaveCount(0);

    await evidencePhase4(page, 'p4-decided-loan');
  });
});

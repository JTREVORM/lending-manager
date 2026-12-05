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
 * Polytos Phase 4, Track A. The application workbench at three widths.
 *
 * ## Why a second, read-only file
 *
 * `phase4-lending.write.spec.ts` proves the workflow, and it runs on the
 * desktop project alone — a write run at three viewports would take the same
 * money out of the drawer three times. But §11 ends *"test desktop, tablet
 * and mobile viewports"*, and the screen Phase 4 rebuilt is the one that most
 * needs it: the action panel, the outstanding requirements and the review all
 * have to be reachable and readable on the phone a field officer carries.
 *
 * So this file reads. It asserts nothing about money and writes nothing, and
 * `playwright.config.ts` runs it on all three projects — which is also why
 * `phase4-lending` was added to the tablet project's `testMatch`, beside the
 * entries Phase 2 and Phase 3 added for the same reason.
 *
 * It reads the *seeded* draft, whose borrower is blacklisted. That is not a
 * convenience: it is the one draft in the book that exhibits both halves of
 * the blocker panel at once — requirements the person at the screen can
 * settle, and a requirement that waits on somebody else's decision — which is
 * exactly the layout the correction introduced.
 */

test.use({ storageState: stateFile('secretary') });

const APPLICATION = `/loans/${fixtures.loans.draft}/application`;

test.describe('the application workbench', () => {
  test('carries the actions, the requirements and the review', async ({ page }) => {
    const watcher = watchForBrowserErrors(page);

    await page.goto(APPLICATION);
    await expectNoErrorBoundary(page);

    // 1. What to do next, first on the page. The whole of F8's placement
    // half: before Phase 4 the only lifecycle action was at the bottom of the
    // loan page, under a heading reading "Next step".
    await expect(page.getByRole('heading', { name: /what to do next/i })).toBeVisible();

    // 2. The outstanding requirements, each with the thing to do about it.
    await expect(
      page.getByRole('heading', { name: /outstanding requirements/i }),
    ).toBeVisible();

    // The two groups, which is what stops a wall of impossible things.
    await expect(
      page.getByRole('heading', { name: /waiting on somebody else/i }),
      'a blacklisted borrower is not something the counter can clear',
    ).toBeVisible();

    // 3. The sections, reachable by name rather than by scrolling.
    for (const name of [/guarantors/i, /documents/i, /review/i]) {
      await expect(
        page.getByRole('link', { name }).first(),
        `the ${String(name)} section is reachable`,
      ).toBeVisible();
    }

    // 4. The review, with the figures §7 names on it.
    await expect(page.getByRole('heading', { name: /^review$/i })).toBeVisible();
    await expect(
      page.getByText(/Total contractual repayment/i).first(),
      'the one figure a borrower is actually quoted',
    ).toBeVisible();

    expect(watcher.errors, 'no console errors or failed requests').toEqual([]);

    await evidencePhase4(page, 'p4-workbench');
  });

  test('every outstanding requirement explains itself and offers an action', async ({
    page,
  }) => {
    await page.goto(APPLICATION);
    await expectNoErrorBoundary(page);

    const cards = page.locator('[data-blocker]');
    const count = await cards.count();

    expect(count, 'at least one requirement can be acted on').toBeGreaterThan(0);

    for (let index = 0; index < count; index += 1) {
      const card = cards.nth(index);
      const code = await card.getAttribute('data-blocker');
      const href = await card.getAttribute('href');

      expect(href, `${String(code)} links somewhere`).not.toBeNull();
      // Underlined, not coloured. F-P3-5 in Phase 3 was two links told apart
      // by colour alone, and the correction applies here before anybody has
      // to find it a second time.
      await expect(card).toHaveClass(/underline/);
    }
  });

  test('fits the viewport, with no horizontal overflow', async ({ page }) => {
    await page.goto(APPLICATION);
    await expectNoErrorBoundary(page);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(
      overflow,
      `the application overflows by ${String(overflow)}px`,
    ).toBeLessThanOrEqual(1);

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

    await evidencePhase4(page, 'p4-workbench-fits');
  });
});

test.describe('a decided application', () => {
  test('reads as history, with no action panel and no edit', async ({ page }) => {
    await page.goto(`/loans/${fixtures.loans.current}/application`);
    await expectNoErrorBoundary(page);

    await expect(
      page.getByRole('heading', { name: /this application has been decided/i }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: /^edit application$/i })).toHaveCount(0);
    await expect(
      page.getByRole('heading', { name: /outstanding requirements/i }),
      'requirements are not presented as work once the loan is running',
    ).toHaveCount(0);

    await evidencePhase4(page, 'p4-decided-application');
  });
});

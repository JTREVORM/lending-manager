import {
  expect,
  expectNoErrorBoundary,
  fixtures,
  resetRateLimits,
  signInAs,
  test,
} from './fixtures';

/**
 * The redesigned customer dashboard.
 *
 * These specs sign in rather than reuse a stored state, because each one is
 * about a *different* customer: one with nothing borrowed, one whose
 * collection today is half met, one with two loans and arrears, one who has
 * paid a loan off. The states are what is being checked, so the account
 * cannot be shared.
 *
 * The figures are not re-derived here. `tests/unit/portal-dashboard.test.ts`
 * proves the arithmetic against worked examples; what a browser adds is that
 * the authoritative views, the page and the layout agree — the page renders,
 * it keeps today apart from what was missed earlier, it sizes the tracker to
 * the real plan, it offers no way to move money, and it fits a phone.
 */

test.describe.configure({ mode: 'serial' });

test.describe('the customer dashboard', () => {
  // Each test signs in as a different customer, and the sign-in limiter
  // allows eight attempts from one address in five minutes — right for a
  // login page, and wrong for a file that signs in nine times in a minute.
  // Clearing the counter is the passage of five minutes, without the wait.
  test.beforeEach(async () => {
    await resetRateLimits();
  });

  test('shows a customer with no loans an empty state and one set of links', async ({
    page,
  }) => {
    const landed = await signInAs(page, fixtures.dashboard.noLoansPhone);
    expect(landed).toBe('/portal');
    await expectNoErrorBoundary(page);

    await expect(page.getByText(/no loans with us yet/i)).toBeVisible();
    await expect(page.getByText(fixtures.dashboard.noLoansClientNumber)).toBeVisible();

    // One quick-access block, not two: the empty state used to carry its own
    // copy of the links as well as the one every other state renders.
    expect(await page.getByRole('heading', { name: /^Go to$/ }).count()).toBe(1);

    // Nothing is owed, so there is no "Today" card to mislead them.
    expect(await page.getByText(/total you owe right now/i).count()).toBe(0);
  });

  test('keeps today’s collection apart from what was missed earlier', async ({
    page,
  }) => {
    await signInAs(page, fixtures.dashboard.twoLoansPhone);
    await expectNoErrorBoundary(page);

    // Four distinct positions, never one merged figure. Matched as definition
    // terms, because the tracker's legend further down names some of the same
    // states as list items and a plain text match would find both.
    for (const label of [
      /^Due today$/,
      /^Already paid today$/,
      /^Still due today$/,
      /^Missed earlier$/,
    ]) {
      await expect(page.getByRole('term').filter({ hasText: label })).toBeVisible();
    }

    await expect(page.getByText(/total you owe right now/i)).toBeVisible();
    await expect(page.getByText(/next collection date/i)).toBeVisible();
  });

  test('reports money repaid and collections completed as two figures', async ({
    page,
  }) => {
    await signInAs(page, fixtures.dashboard.twoLoansPhone);

    await expect(page.getByText(/your repayment progress/i)).toBeVisible();
    await expect(page.getByText('Collections completed', { exact: true })).toBeVisible();
    await expect(page.getByText(/counted separately/i)).toBeVisible();

    for (const label of [
      /^Collections in plan$/,
      /^Fully paid$/,
      /^Of which part paid$/,
      /^Of which overdue$/,
    ]) {
      await expect(page.getByText(label)).toBeVisible();
    }
  });

  test('sizes the installment tracker to the real plan, not to thirty', async ({
    page,
  }) => {
    await signInAs(page, fixtures.dashboard.twoLoansPhone);

    const cells = page.locator('[data-installment-status]');
    const total = await cells.count();

    // Two loans on different cadences, so neither plan is thirty long and the
    // total is not a round number either.
    expect(total).toBeGreaterThan(30);
    expect(await cells.filter({ hasText: '' }).count()).toBe(total);

    // Every state the legend promises is a state a cell can actually carry.
    const states = new Set(
      await cells.evaluateAll((nodes) =>
        nodes.map((n) => n.getAttribute('data-installment-status') ?? ''),
      ),
    );
    expect(states.has('paid')).toBe(true);
    expect(states.has('overdue')).toBe(true);
    expect(states.has('upcoming')).toBe(true);

    // Opening one tells the customer its date, what was due, what was paid
    // and what is left.
    await cells.first().click();
    // Scoped to the tracker's own live region: the loan cards further down
    // the page use some of the same labels for the loan as a whole.
    const detail = page.locator('[aria-live="polite"]').first();
    for (const label of [/^Date due$/, /^Scheduled$/, /^Paid$/, /^Still to pay$/]) {
      await expect(detail.getByText(label)).toBeVisible();
    }
  });

  test('shows a settled loan without pretending something is due', async ({ page }) => {
    await signInAs(page, fixtures.dashboard.settledPhone);
    await expectNoErrorBoundary(page);

    await expect(page.getByText(fixtures.dashboard.settledClientNumber)).toBeVisible();
    expect(await page.getByText(/missed earlier/i).count()).toBe(0);
  });

  test('offers no way to move money and says who records payments', async ({ page }) => {
    await signInAs(page, fixtures.dashboard.twoLoansPhone);

    const control = /pay now|repay now|make payment|^deposit$|^withdraw$/i;
    expect(await page.getByRole('button', { name: control }).count()).toBe(0);
    expect(await page.getByRole('link', { name: control }).count()).toBe(0);

    await expect(page.getByText(/payments are recorded by our staff/i)).toBeVisible();
    await expect(page.getByText(/cannot make or record a payment here/i)).toBeVisible();
  });

  test('sends each quick-access tile to its own destination', async ({ page }) => {
    await signInAs(page, fixtures.dashboard.twoLoansPhone);

    const tiles: readonly (readonly [string, string])[] = [
      ['My Loans', '/portal/loans'],
      ['Payment Schedule', '/portal/repayments#payment-schedule'],
      ['Payment History', '/portal/repayments#repayment-history-heading'],
      ['Statements & Receipts', '/portal/statements'],
      ['Notifications', '/portal/notifications'],
      ['My Profile', '/portal/profile'],
    ];

    for (const [name, href] of tiles) {
      const tile = page.getByRole('link', { name: new RegExp(`^${name}`, 'i') }).last();
      expect(await tile.getAttribute('href')).toBe(href);
    }

    // The two anchors exist on the page they point at, so neither tile lands
    // at the top of a page whose first section is something else.
    await page.goto('/portal/repayments');
    expect(await page.locator('#payment-schedule').count()).toBe(1);
    expect(await page.locator('#repayment-history-heading').count()).toBe(1);
  });

  test('shows one customer nothing belonging to another', async ({ page }) => {
    // The dashboard added a reader of its own over `loan_installment_coverage`,
    // and a reader is where a leak would appear. The boundary is Row Level
    // Security rather than this page, so what is asserted is the outcome: a
    // customer's dashboard carries their own numbers and none of anybody
    // else's.
    await signInAs(page, fixtures.dashboard.twoLoansPhone);
    const body = (await page.locator('body').textContent()) ?? '';

    expect(body).toContain(fixtures.dashboard.twoLoansClientNumber);
    expect(body).toContain(fixtures.dashboard.twoLoansFirstNumber);

    for (const theirs of [
      fixtures.dashboard.partPaidClientNumber,
      fixtures.dashboard.partPaidLoanNumber,
      fixtures.dashboard.settledClientNumber,
      fixtures.dashboard.settledLoanNumber,
      fixtures.dashboard.noLoansClientNumber,
    ]) {
      expect(body, `${theirs} belongs to another customer`).not.toContain(theirs);
    }
  });

  test('fits a phone without sideways scrolling', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signInAs(page, fixtures.dashboard.twoLoansPhone);
    await expectNoErrorBoundary(page);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    await expect(page.locator('[data-nav="bottom-bar"]')).toBeVisible();
  });
});

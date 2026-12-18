import {
  expect,
  expectNoErrorBoundary,
  fixtures,
  stateFile,
  test,
  watchForBrowserErrors,
} from './fixtures';

test.describe('the retired policy workflow routes', () => {
  test.use({ storageState: stateFile('owner') });

  test('sends the old transition screen to Membership Settings', async ({ page }) => {
    const browser = watchForBrowserErrors(page);

    // Polytos Phase 8 removed policy transition management from the
    // interface: §2 lists it among the things an ordinary business user must
    // not have to interact with. §12 then asks that the old routes be handled
    // *safely and deliberately* rather than left to 404 — somebody has this
    // URL bookmarked, and an Owner who opens it should land where the
    // decision is now made rather than on an error page.
    await page.goto('/membership/policies/transitions');
    await expectNoErrorBoundary(page);

    await expect(page).toHaveURL(/\/membership\/settings/);
    await expect(
      page.getByRole('heading', { name: 'Membership settings', exact: true }),
    ).toBeVisible();

    // And the workflow itself is gone, not hidden.
    await expect(page.getByRole('button', { name: 'Preview transition' })).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Record authorized date' }),
    ).toHaveCount(0);

    expect(browser.errors).toEqual([]);
  });

  test('sends the old New-version screen to Membership Settings', async ({ page }) => {
    await page.goto('/membership/policies/new');
    await expectNoErrorBoundary(page);

    await expect(page).toHaveURL(/\/membership\/settings/);
    await expect(page.getByRole('button', { name: 'Approve policy' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Activate' })).toHaveCount(0);
  });
});

test.describe('policy implementation screens', () => {
  test.use({ storageState: stateFile('owner') });

  test('shows live savings, loan restrictions and separate benefit gates', async ({
    page,
  }) => {
    await page.goto('/membership/' + fixtures.memberships.borrowing);
    await expectNoErrorBoundary(page);
    await expect(
      page.getByRole('heading', { name: 'Savings and borrowing position' }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Benefit eligibility and verification' }),
    ).toBeVisible();
    await expect(page.getByText('Outstanding loans', { exact: true })).toBeVisible();
    await expect(
      page.getByText(/Death confirmations required: 3 distinct other members/),
    ).toBeVisible();
  });

  test('keeps contractual dates visible beside collection periods', async ({ page }) => {
    // The carry-forward report sits with the collections, which are the
    // Payments tab since the loan screen became six pages.
    await page.goto('/loans/' + fixtures.memberLoans.active + '/payments');
    await expectNoErrorBoundary(page);
    await expect(
      page.getByRole('heading', { name: 'Installment carry-forward report' }),
    ).toBeVisible();
    await expect(
      page.getByRole('columnheader', { name: 'Contractual due date', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('columnheader', { name: 'Collection month', exact: true }),
    ).toBeVisible();
  });

  test('renders fine reporting and advance notices without viewport overflow', async ({
    page,
  }) => {
    await page.goto('/meetings/fines');
    await expectNoErrorBoundary(page);
    await expect(
      page.getByRole('heading', { name: /meeting fines/i }).first(),
    ).toBeVisible();
    await page.goto('/meetings/' + fixtures.meetings.upcoming);
    await expectNoErrorBoundary(page);
    await expect(
      page.getByRole('heading', { name: 'Advance absence notifications' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Record advance absence notice' }),
    ).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });
});

test.describe('policy management authorization', () => {
  test.use({ storageState: stateFile('secretary') });

  test('gives a Secretary no way to change the membership terms', async ({ page }) => {
    // The transition screen is gone for everybody, so what matters now is
    // where its redirect lands a Secretary: on the settings screen they may
    // *read* — answering "what is the registration fee" is their job — with
    // no control on it that writes. §10: "The Secretary prepares and records.
    // The Secretary must not gain loans:approve or other privileged financial
    // capabilities."
    await page.goto('/membership/policies/transitions');
    await expectNoErrorBoundary(page);

    await expect(page).toHaveURL(/\/membership\/settings/);
    await expect(
      page.getByRole('heading', { name: 'Membership settings', exact: true }),
    ).toBeVisible();

    await expect(page.getByRole('button', { name: /^Save/ })).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Record authorized date' }),
    ).toHaveCount(0);
  });

  test('refuses the configuration history outright', async ({ page }) => {
    // Not a redirect, a refusal: the register of every version the business
    // has had, with the officer who approved each, is management and audit
    // material and `/membership/policies` now takes
    // `membership_policy:manage`.
    await page.goto('/membership/policies');
    await expectNoErrorBoundary(page);

    await expect(
      page.getByRole('heading', { name: 'Configuration history', exact: true }),
    ).toHaveCount(0);
  });
});

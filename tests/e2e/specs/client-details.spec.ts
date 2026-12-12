import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import {
  expect,
  expectNoErrorBoundary,
  fixtures,
  queryHarnessOne,
  stateFile,
  test,
} from './fixtures';

const pages = [
  ['profile', 'Profile', 'Personal Information'],
  ['online-account', 'Online Account', 'Online Account'],
  ['loans', 'Loans', 'Loan Portfolio'],
  ['payments', 'Payments', 'Payment History'],
  ['remarks', 'Remarks', 'Client Remarks'],
  ['membership', 'Membership', 'Membership'],
] as const;

test.describe('staff client details', () => {
  test.use({ storageState: stateFile('owner') });

  for (const [segment, tab, title] of pages) {
    test(`${tab} opens directly and reloads independently`, async ({ page }, info) => {
      const href = `/clients/${fixtures.clients.arrears}/${segment}`;
      await page.goto(href);
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
      await page.reload();
      await expectNoErrorBoundary(page);
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
      const rail = page.getByRole('navigation', { name: 'Client details' });
      await expect(rail.getByRole('link', { name: tab, exact: true })).toHaveAttribute(
        'aria-current',
        'page',
      );
      await expect(rail.locator('[aria-current="page"]')).toHaveCount(1);
      await expect(page.getByRole('region', { name: 'Client summary' })).toBeVisible();
      for (const [other, , heading] of pages) {
        if (other !== segment)
          await expect(
            page.getByRole('heading', { name: heading, exact: true }),
          ).toHaveCount(0);
      }
      await expect
        .poll(async () =>
          rail.locator('[aria-current="page"]').evaluate((link) => {
            const item = link.getBoundingClientRect();
            const frame = link.parentElement!.getBoundingClientRect();
            return item.left + 1 >= frame.left && item.right <= frame.right + 1;
          }),
        )
        .toBe(true);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(
        await page.evaluate(() => document.documentElement.clientWidth),
      );

      if (process.env.CLIENT_DETAILS_EVIDENCE && info.project.name !== 'tablet') {
        const folder = process.env.CLIENT_DETAILS_EVIDENCE;
        mkdirSync(folder, { recursive: true });
        await page.screenshot({
          path: join(folder, `${segment}-${info.project.name}.png`),
          fullPage: true,
        });
      }
    });
  }

  test('legacy links, browser history and an unknown client', async ({ page }) => {
    const base = `/clients/${fixtures.clients.arrears}`;
    await page.goto(base);
    await expect(page).toHaveURL(`${base}/profile`);
    const rail = page.getByRole('navigation', { name: 'Client details' });
    await rail.getByRole('link', { name: 'Loans', exact: true }).click();
    await expect(page).toHaveURL(`${base}/loans`);
    await page.goBack();
    await expect(page).toHaveURL(`${base}/profile`);
    await page.goForward();
    await expect(page).toHaveURL(`${base}/loans`);
    await page.goto(`${base}#remarks`);
    await expect(page).toHaveURL(`${base}/remarks`);
    await expect(page.getByRole('heading', { name: 'Client Remarks' })).toBeVisible();
    await page.goto('/clients/unknown/profile');
    await expect(page.getByRole('region', { name: 'Client summary' })).toHaveCount(0);
    await expect(page.getByText(/not found/i).first()).toBeVisible();
  });

  test('portfolio amounts and receipt links match the seeded ledger', async ({
    page,
  }) => {
    const id = fixtures.clients.arrears;
    const expected = await queryHarnessOne<{
      due: number;
      overdue: number;
      balance: number;
      progress: number;
    }>(
      `select coalesce(sum(due_today_amount), 0)::int as due,
              coalesce(sum(arrears_amount), 0)::int as overdue,
              coalesce(sum(total_outstanding), 0)::int as balance,
              max(round(100.0 * total_paid / nullif(total_paid + contractual_outstanding, 0)))::int as progress
       from public.loan_portfolio_report where client_id = $1 and loan_status = 'active'`,
      [id],
    );
    await page.goto(`/clients/${id}/loans`);
    for (const [label, value] of [
      ['Amount due today', expected.due],
      ['Overdue instalments', expected.overdue],
      ['Total outstanding balance', expected.balance],
    ] as const) {
      await expect(page.getByText(label, { exact: true }).locator('+ dd')).toContainText(
        Number(value).toLocaleString('en-UG'),
      );
    }
    await expect(
      page.getByRole('progressbar', { name: 'Contractual repayment progress' }).first(),
    ).toHaveAttribute('value', String(expected.progress));
    await page.getByRole('link', { name: 'View Repayment Schedule' }).first().click();
    await expect(
      page.getByRole('heading', { name: 'Collection schedule' }),
    ).toBeVisible();

    await page.goto(`/clients/${id}/payments`);
    await page
      .getByRole('link', { name: /View receipt/ })
      .first()
      .click();
    await expect(
      page.getByRole('heading', { name: 'Receipt', exact: true }),
    ).toBeVisible();
  });
});

test.describe('customer isolation', () => {
  test.use({ storageState: stateFile('borrower') });

  test('a borrower is denied every staff client submodule for another borrower', async ({
    page,
  }) => {
    for (const [segment] of pages) {
      await page.goto(`/clients/${fixtures.clients.current}/${segment}`);
      expect(new URL(page.url()).pathname).toMatch(/^\/portal(?:\/|$)/);
      await expect(page.getByRole('region', { name: 'Client summary' })).toHaveCount(0);
    }
  });
});

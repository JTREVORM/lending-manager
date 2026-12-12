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

  test('masks identification until requested and restores the mask', async ({ page }) => {
    await page.goto(`/clients/${fixtures.clients.arrears}/profile`);
    const show = page.getByRole('button', {
      name: 'Show National Identification Number',
    });
    const field = page
      .getByText('National Identification Number', { exact: true })
      .filter({ visible: true })
      .locator('+ dd');
    await expect(field).toContainText(/\*{3}/);
    await show.click();
    await expect(field).not.toContainText(/\*{3}/);
    await page
      .getByRole('button', { name: 'Hide National Identification Number' })
      .click();
    await expect(field).toContainText(/\*{3}/);
  });

  test('lists completed loans and applies payment filters to the register and export', async ({
    page,
  }) => {
    const completed = await queryHarnessOne<{ client_id: string; loan_number: string }>(
      "select client_id, loan_number from public.loan_portfolio_report where loan_status = 'cleared' limit 1",
    );
    await page.goto(`/clients/${completed.client_id}/loans`);
    await page.getByLabel('Loan status', { exact: true }).selectOption('cleared');
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    const loanRow = page.getByRole('row').filter({ hasText: completed.loan_number });
    await expect(loanRow).toContainText('Cleared');

    const id = fixtures.clients.arrears;
    const payment = await queryHarnessOne<{
      payment_number: string;
      loan_id: string;
      payment_method: string;
      business_date: string;
    }>(
      "select payment_number, loan_id, payment_method, business_date::text from public.payment_register where client_id = $1 and status = 'posted' order by received_at desc limit 1",
      [id],
    );
    await page.goto(`/clients/${id}/payments`);
    await page.getByLabel('Period').selectOption('custom');
    await page.getByLabel('From', { exact: true }).fill(payment.business_date);
    await page.getByLabel('To', { exact: true }).fill(payment.business_date);
    await page.getByLabel('Loan', { exact: true }).selectOption(payment.loan_id);
    await page.getByLabel('Payment method').selectOption(payment.payment_method);
    await page.getByLabel('Payment status').selectOption('posted');
    await page.getByLabel('Search payments').fill(payment.payment_number);
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    const register = page.getByRole('table', { name: 'Client payment register' });
    await expect(register.getByRole('row')).toHaveCount(2);
    await expect(register.getByRole('row').last()).toContainText(payment.payment_number);
    const csv = await page
      .getByRole('link', { name: 'Download CSV' })
      .getAttribute('href');
    expect(csv).toBeTruthy();
    const exported = await page.request.get(csv ?? '');
    expect(exported.ok()).toBe(true);
    expect(await exported.text()).toContain(payment.payment_number);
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

import { expect, test } from './fixtures';

test.use({ storageState: { cookies: [], origins: [] }, serviceWorkers: 'block' });

test('login keeps required fields, keyboard controls and validation without asterisks', async ({
  page,
}) => {
  await page.goto('/login?next=/payments');
  const form = page.locator('main form');
  const phone = form.getByLabel('Phone number', { exact: true });
  const password = form.getByLabel('Password', { exact: true });
  const submit = form.getByRole('button', { name: 'Sign In' });

  await expect(form.locator('label')).toHaveText(['Phone number', 'Password']);
  await expect(phone).toHaveAttribute('required', '');
  await expect(phone).toHaveAttribute('type', 'tel');
  await expect(password).toHaveAttribute('required', '');
  await expect(password).toHaveAttribute('type', 'password');
  await expect(form.locator('input[name=next]')).toHaveValue('/payments');

  await form.getByRole('button', { name: 'Show password' }).press('Enter');
  await expect(password).toHaveAttribute('type', 'text');
  await form.getByRole('button', { name: 'Hide password' }).press('Space');
  await expect(password).toHaveAttribute('type', 'password');

  // Hold the request until the pending UI has been checked, even on a fast local stack.
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    (url) => url.pathname === '/login',
    async (route) => {
      if (route.request().method() === 'POST') await pending;
      await route.continue();
    },
  );
  await submit.click();
  try {
    const busy = form.getByRole('button', { name: /signing in/i });
    await expect(busy).toBeDisabled();
    await expect(busy).toHaveAttribute('aria-busy', 'true');
    await expect(phone).toBeDisabled();
    await expect(password).toBeDisabled();
  } finally {
    release();
  }

  await expect(phone).toHaveAccessibleDescription('Enter your phone number.');
  await expect(password).toHaveAccessibleDescription('Enter your password.');
  await expect(submit).toBeEnabled();
});

test('login shows only known status messages and local destinations', async ({
  page,
}) => {
  await page.goto('/login?reason=no_roles&next=https://example.com/');
  await expect(page.locator('main').getByRole('alert')).toContainText(
    'not been given a role',
  );
  await expect(page.locator('input[name=next]')).toHaveCount(0);
  await page.goto('/login?reason=constructor');
  await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
});

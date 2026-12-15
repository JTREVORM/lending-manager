import { randomBytes, scryptSync } from 'node:crypto';

import {
  expect,
  expectNoErrorBoundary,
  fixtures,
  queryHarness,
  resetRateLimits,
  signInAs,
  test,
} from './fixtures';

/**
 * Replacing an administrator-issued temporary password, in a browser.
 *
 * `tests/e2e/specs/forced-password-api.spec.ts` already proves that the
 * server refuses a forced-change account at the API. What is checked here is
 * the workflow a person actually walks:
 *
 *   - signing in with a temporary password lands on the password screen, and
 *     that screen does **not** ask for the password the administrator chose
 *     and therefore already knows;
 *   - no protected page can be reached until it has been replaced;
 *   - the policy — six characters, a number, a special character, matching
 *     confirmation — still gates the button;
 *   - a successful replacement clears the flag, redirects to the right
 *     dashboard for the role, says so on arrival, and replaces the history
 *     entry so Back does not reopen the completed form;
 *   - the old password stops working and the new one works;
 *   - a voluntary change still proves the current password;
 *   - a session that is no longer recent falls back to asking for it.
 *
 * ## The two clock manipulations
 *
 * `resetRateLimits` is the passage of five minutes, and `backdateSignIn` is
 * the passage of two hours. Neither makes the application do something it
 * cannot do; they remove the waiting. `backdateSignIn` writes inside
 * `app.recording_sign_in = 'on'` because the guard trigger refuses every
 * other writer — exactly as it does in production, which is the point of it.
 *
 * `resetToTemporary` is what `reset_user_password` does: it puts the stored
 * hash back to the temporary one and raises `must_change_password`, so this
 * file can be run more than once against one seeded stack.
 */

const TEMPORARY = process.env.HARNESS_PASSWORD ?? 'Screenshot#Demo2026';
const CHOSEN = 'Chosen#Pass2026';
const SECOND = 'Second#Pass2026';

async function resetToTemporary(phone: string): Promise<void> {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(TEMPORARY, salt, 64).toString('hex');
  await queryHarness(
    `update auth.users set encrypted_password = $1
      where id = (select auth_user_id from public.profiles where phone = $2)`,
    [`scrypt$${salt}$${hash}`, phone],
  );
  await queryHarness(
    `update public.profiles set must_change_password = true where phone = $1`,
    [phone],
  );
}

const HARNESS_ROLE = process.env.E2E_PG_USER ?? 'lending';

async function backdateSignIn(phone: string): Promise<void> {
  // `queryHarness` opens a connection per call, so a transaction-local
  // setting cannot carry across the three statements. The escape hatch is
  // armed on the role for exactly one statement and withdrawn immediately,
  // which is the narrowest way to say "two hours have passed" to a trigger
  // whose whole purpose is to refuse anyone but the sign-in path.
  await queryHarness(`alter role ${HARNESS_ROLE} set app.recording_sign_in = 'on'`);
  try {
    await queryHarness(
      `update public.profiles
          set last_sign_in_at = now() - interval '2 hours'
        where phone = $1`,
      [phone],
    );
  } finally {
    await queryHarness(`alter role ${HARNESS_ROLE} reset app.recording_sign_in`);
  }
}

async function mustChangePassword(phone: string): Promise<boolean> {
  const rows = await queryHarness<{ must_change_password: boolean }>(
    `select must_change_password from public.profiles where phone = $1`,
    [phone],
  );
  return rows[0]?.must_change_password === true;
}

test.describe.configure({ mode: 'serial' });

test.describe('replacing a temporary password', () => {
  test.beforeEach(async () => {
    await resetRateLimits();
  });

  // Both accounts go back to the state the seed left them in, so a spec that
  // runs after this file still finds a temporary password to sign in with and
  // this file can be re-run against the same stack.
  test.afterAll(async () => {
    await resetToTemporary(fixtures.dashboard.temporaryPasswordPhone);
    await resetToTemporary(fixtures.staff.temporaryPassword);
  });

  test('a customer is sent to the password screen and is not asked for the old one', async ({
    page,
    context,
  }) => {
    const phone = fixtures.dashboard.temporaryPasswordPhone;
    await resetToTemporary(phone);

    expect(await signInAs(page, phone, TEMPORARY)).toBe('/account/password');
    await expectNoErrorBoundary(page);

    // The administrator chose the password they just typed, so asking for it
    // again proves nothing and teaches the customer to re-enter a secret the
    // lender already knows.
    expect(await page.getByLabel(/^Current password/).count()).toBe(0);
    await expect(page.getByLabel(/^New password/)).toBeVisible();
    await expect(page.getByLabel(/^Confirm new password/)).toBeVisible();

    // Nothing protected opens until it has been replaced. Checked on another
    // tab so the history of this one stays clean for the Back assertion.
    const other = await context.newPage();
    for (const target of ['/portal', '/', '/portal/loans']) {
      await other.goto(target);
      expect(new URL(other.url()).pathname).toBe('/account/password');
    }
    await other.close();

    const submit = page.getByRole('button', { name: /set password and continue/i });
    expect(await submit.isDisabled()).toBe(true);

    // The policy is unchanged: length, a number, a special character — and no
    // mandatory upper or lower case.
    await page.getByLabel(/^New password/).fill('abcdef');
    await page.getByLabel(/^Confirm new password/).fill('abcdef');
    expect(await submit.isDisabled()).toBe(true);

    await page.getByLabel(/^New password/).fill(CHOSEN);
    await page.getByLabel(/^Confirm new password/).fill(`${CHOSEN}x`);
    expect(await submit.isDisabled()).toBe(true);

    await page.getByLabel(/^Confirm new password/).fill(CHOSEN);
    expect(await submit.isEnabled()).toBe(true);

    await submit.click();
    await page
      .waitForURL((u) => !u.pathname.startsWith('/account/password'), { timeout: 25_000 })
      .catch(() => undefined);

    expect(new URL(page.url()).pathname).toBe('/portal');
    expect(await mustChangePassword(phone)).toBe(false);
    await expect(page.getByText(/your new password is set/i)).toBeVisible();

    // The marker that carried the notice is cleaned out of the address, so a
    // reload or a shared link does not reopen it.
    await page
      .waitForFunction(() => !window.location.search.includes('password=changed'), {
        timeout: 15_000,
      })
      .catch(() => undefined);
    expect(page.url()).not.toContain('password=changed');

    // The redirect replaced the history entry, so Back cannot reopen the
    // form that has already been completed.
    await page.goBack().catch(() => undefined);
    expect(new URL(page.url()).pathname).not.toBe('/account/password');
  });

  test('the temporary password stops working and the chosen one works', async ({
    page,
  }) => {
    const phone = fixtures.dashboard.temporaryPasswordPhone;

    expect(await signInAs(page, phone, TEMPORARY)).toBe('/login');
    await resetRateLimits();
    expect(await signInAs(page, phone, CHOSEN)).toBe('/portal');
  });

  test('a voluntary change still proves the current password', async ({ page }) => {
    const phone = fixtures.dashboard.temporaryPasswordPhone;
    await signInAs(page, phone, CHOSEN);

    await page.goto('/account/password');
    await expect(page.getByLabel(/^Current password/)).toBeVisible();

    const submit = page
      .getByRole('button', { name: /change password|update password|set password/i })
      .first();

    await page.getByLabel(/^Current password/).fill('Wrong#Pass2026');
    await page.getByLabel(/^New password/).fill(SECOND);
    await page.getByLabel(/^Confirm new password/).fill(SECOND);
    await submit.click();
    await page.waitForLoadState('networkidle').catch(() => undefined);
    expect(new URL(page.url()).pathname).toBe('/account/password');

    await page.getByLabel(/^Current password/).fill(CHOSEN);
    await page.getByLabel(/^New password/).fill(SECOND);
    await page.getByLabel(/^Confirm new password/).fill(SECOND);
    await submit.click();
    await page
      .waitForURL((u) => !u.pathname.startsWith('/account/password'), { timeout: 25_000 })
      .catch(() => undefined);

    // A voluntary change redirects too, rather than leaving the form filled in.
    expect(new URL(page.url()).pathname).toBe('/portal');
  });

  test('a session that is no longer recent asks for the password again', async ({
    page,
  }) => {
    const phone = fixtures.staff.temporaryPassword;
    await resetToTemporary(phone);
    await signInAs(page, phone, TEMPORARY);

    await backdateSignIn(phone);
    await page.goto('/account/password');

    // Freshness is decided on the server from `profiles.last_sign_in_at`,
    // which only the sign-in path may write. A stale session falls back to
    // the workflow that asks for a password rather than trusting the session.
    await expect(page.getByLabel(/^Current password/)).toBeVisible();
  });

  test('staff land on the staff dashboard, not the customer portal', async ({ page }) => {
    const phone = fixtures.staff.temporaryPassword;
    await resetToTemporary(phone);

    expect(await signInAs(page, phone, TEMPORARY)).toBe('/account/password');
    expect(await page.getByLabel(/^Current password/).count()).toBe(0);

    await page.getByLabel(/^New password/).fill(CHOSEN);
    await page.getByLabel(/^Confirm new password/).fill(CHOSEN);
    await page.getByRole('button', { name: /set password and continue/i }).click();
    await page
      .waitForURL((u) => !u.pathname.startsWith('/account/password'), { timeout: 25_000 })
      .catch(() => undefined);

    // ROUTES.dashboard is '/': the staff dashboard is the application root.
    expect(new URL(page.url()).pathname).toBe('/');
    expect(await mustChangePassword(phone)).toBe(false);
  });
});

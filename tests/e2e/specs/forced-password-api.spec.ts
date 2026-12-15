import { randomInt, randomUUID, createHmac, scryptSync } from 'node:crypto';
import { Client } from 'pg';
import { test, expect } from '@playwright/test';
import { z } from 'zod';

import { assertTestDatabaseUrl } from '../../helpers/test-targets';
import { expectNoErrorBoundary, signOut } from './fixtures';

const password = 'Isolated-Gate-Only-43!';
/**
 * PostgREST, wherever this stack put it.
 *
 * This was hardcoded to the default port, which meant the spec could only run
 * against the default stack: on an isolated one — which the Polytos parallel
 * tracks each require, so that two developers' databases cannot touch — all
 * six of these tests failed with ECONNREFUSED and reported a security
 * boundary as broken when it was simply somewhere else. The default is
 * unchanged, so CI behaves exactly as before.
 */
const api = `http://127.0.0.1:${process.env.E2E_POSTGREST_PORT ?? '3001'}`;
const bootstrapSchema = z.array(
  z.object({
    outcome: z.string(),
    profile_id: z.string().nullable(),
    must_change_password: z.boolean().nullable(),
    role_keys: z.array(z.string()),
  }),
);

async function database() {
  const url = process.env.E2E_DATABASE_URL;
  if (!url) throw new Error('E2E_DATABASE_URL is required');
  assertTestDatabaseUrl(url, 'browser');
  const db = new Client({ connectionString: url });
  await db.connect();
  return db;
}

// These accounts exist ONLY in the disposable harness; never hosted Auth proof.
async function account(role: string, status = 'active') {
  const db = await database();
  try {
    const phone = '+2567000' + randomInt(10000, 100000);
    const salt = randomUUID();
    const hash = 'scrypt$' + salt + '$' + scryptSync(password, salt, 64).toString('hex');
    const auth = await db.query<{ id: string }>(
      'insert into auth.users(email, encrypted_password) values ($1, $2) returning id',
      [phone.slice(1) + '@phone.lending.invalid', hash],
    );
    const authId = auth.rows[0]!.id;
    const profile = await db.query<{ id: string }>(
      'insert into public.profiles(auth_user_id, full_name, phone, status) values ($1,$2,$3,$4) returning id',
      [authId, 'Isolated boundary ' + role, phone, status],
    );
    const profileId = profile.rows[0]!.id;
    await db.query('insert into public.user_roles(profile_id,role_key) values ($1,$2)', [
      profileId,
      role,
    ]);
    const encode = (value: unknown) =>
      Buffer.from(JSON.stringify(value)).toString('base64url');
    const unsigned =
      encode({ alg: 'HS256', typ: 'JWT' }) +
      '.' +
      encode({
        sub: authId,
        role: 'authenticated',
        exp: Math.floor(Date.now() / 1000) + 3600,
      });
    const signature = createHmac('sha256', 'harness-only-jwt-secret-not-a-real-key-32+')
      .update(unsigned)
      .digest('base64url');
    return { authId, profileId, phone, token: unsigned + '.' + signature };
  } finally {
    await db.end();
  }
}

async function force(profileId: string) {
  const db = await database();
  try {
    await db.query(
      'update public.profiles set must_change_password = true where id = $1',
      [profileId],
    );
  } finally {
    await db.end();
  }
}

for (const role of ['owner_admin', 'manager', 'secretary_treasurer']) {
  test(
    role + ': existing JWT immediately loses direct financial API access',
    async ({ request }) => {
      const user = await account(role);
      const headers = { Authorization: 'Bearer ' + user.token };
      const before = await request.get(api + '/loans?select=id', { headers });
      expect(before.status()).toBe(200);
      expect(
        z.array(z.object({ id: z.string() })).parse(await before.json()).length,
      ).toBeGreaterThan(0);
      await force(user.profileId);
      for (const path of [
        '/loans?select=id',
        '/loan_payments?select=id',
        '/journal_lines?select=id',
        '/savings_accounts?select=id',
        '/profiles?select=*,user_roles!user_roles_profile_id_fkey(*)',
        '/rpc/savings_pledged_amount?p_savings_account_id=00000000-0000-4000-8000-000000000001',
      ]) {
        const denied = await request.get(api + path, { headers });
        expect(denied.status(), path).toBe(403);
        expect(z.object({ code: z.string() }).parse(await denied.json()).code).toBe(
          '42501',
        );
      }
      const bootstrap = await request.post(api + '/rpc/current_session_context', {
        headers,
        data: {},
      });
      expect(bootstrap.status()).toBe(200);
      const context = bootstrapSchema.parse(await bootstrap.json())[0]!;
      expect(context).toMatchObject({
        outcome: 'ok',
        profile_id: user.profileId,
        must_change_password: true,
      });
      expect(context.role_keys).toContain(role);
      const forged = await request.post(api + '/rpc/confirm_password_change', {
        headers,
        data: { p_auth_user_id: user.authId },
      });
      expect(forged.status()).toBe(403);
      const patch = await request.patch(api + '/profiles?id=eq.' + user.profileId, {
        headers,
        data: { must_change_password: false },
      });
      expect(patch.status()).toBe(403);
      const write = await request.post(api + '/rpc/approve_loan', {
        headers,
        data: { p_loan_id: '00000000-0000-4000-8000-000000000001' },
      });
      expect(write.status()).toBe(403);
      const db = await database();
      try {
        const result = await db.query<{ must_change_password: boolean }>(
          'select must_change_password from public.profiles where id=$1',
          [user.profileId],
        );
        expect(result.rows[0]!.must_change_password).toBe(true);
      } finally {
        await db.end();
      }
    },
  );
}

for (const status of ['inactive', 'suspended']) {
  test(
    status + ': a valid JWT cannot read financial data or regain business identity',
    async ({ request }) => {
      const user = await account('manager', status);
      const headers = { Authorization: 'Bearer ' + user.token };
      expect((await request.get(api + '/loans?select=id', { headers })).status()).toBe(
        403,
      );
      const bootstrap = await request.post(api + '/rpc/current_session_context', {
        headers,
        data: {},
      });
      expect(bootstrap.status()).toBe(200);
      const context = bootstrapSchema.parse(await bootstrap.json())[0]!;
      expect(context).toMatchObject({
        outcome: 'no_active_profile',
        profile_id: null,
        role_keys: [],
      });
    },
  );
}

test('forced account can change its password, regain business access and log out', async ({
  page,
  request,
}) => {
  const user = await account('manager');
  await force(user.profileId);
  await page.goto('/login');
  await page.getByLabel('Phone number').fill(user.phone);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: /sign in/i }).click();
  await expect(page).toHaveURL(/account\/password/);
  await expectNoErrorBoundary(page);
  await page.reload();
  await expect(page).toHaveURL(/account\/password/);
  await page.goto('/loans');
  await expect(page).toHaveURL(/account\/password/);
  // A mandatory replacement does not ask for the password again: the account
  // signed in with it moments ago, and an administrator chose it, so the
  // field would prove nothing. The freshness of that sign-in is checked on
  // the server, not inferred from the address or from anything the browser
  // holds. See `lib/auth/password-change-mode.ts`.
  expect(await page.locator('input[name="currentPassword"]').count()).toBe(0);
  await page.locator('input[name="newPassword"]').fill('Changed-Only-In-Harness-76!');
  await page.locator('input[name="confirmPassword"]').fill('Changed-Only-In-Harness-76!');
  await page.getByRole('button', { name: /set password and continue/i }).click();

  // The change redirects to the dashboard the account is entitled to rather
  // than leaving the completed form on screen, and says so on arrival.
  await page
    .waitForURL((u) => !u.pathname.startsWith('/account/password'), { timeout: 25_000 })
    .catch(() => undefined);
  await expect(page.getByText(/your new password is set/i)).toBeVisible();

  await page.goto('/loans');
  await expect(page).toHaveURL(/\/loans$/);
  await expectNoErrorBoundary(page);
  expect(
    (
      await request.get(api + '/loans?select=id', {
        headers: { Authorization: 'Bearer ' + user.token },
      })
    ).status(),
  ).toBe(200);
  await signOut(page);
  await page.goto('/loans');
  await expect(page).toHaveURL(/login/);
});

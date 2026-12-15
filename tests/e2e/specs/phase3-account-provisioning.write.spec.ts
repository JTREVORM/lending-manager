import type { Browser, Page } from '@playwright/test';

import {
  expect,
  expectNoErrorBoundary,
  fixtures,
  queryHarness,
  queryHarnessOne,
  resetRateLimits,
  signInAs,
  stateFile,
  test,
  submitClientRegistration,
} from './fixtures';
import { evidencePhase3 } from './evidence';

/**
 * Customer online accounts, provisioned and used in a browser.
 *
 * ## Why this file exists
 *
 * Polytos Phase 3 §13 names fourteen scenarios about account provisioning,
 * credentials and the states a half-finished account can be left in. Before
 * this file every one of them was **Implemented, not verified**: the Server
 * Actions existed, `tests/db/customer-online-accounts.test.ts` covered the
 * database functions, and not one of them had ever been submitted through the
 * actual form. The authorization of 4 December 2026 §4.4 asks for exactly
 * that — *"Verify that online account provisioning works correctly through
 * actual browser interfaces"* — and §4.5 forbids the shortcut: *"Do not
 * substitute SQL or direct RPC calls for browser workflows."*
 *
 * So every act under test here is a form submitted by a signed-in member of
 * staff, or a sign-in performed by a customer. SQL appears only to read back
 * what the form claimed, which is the difference between testing an interface
 * and testing a financial system through one.
 *
 * ## Credentials
 *
 * The authorization forbids a password reaching a log, a workflow or a
 * screenshot. Every temporary password here is generated in this process,
 * typed into a `type="password"` field — so it is never rendered — and never
 * printed, never written to the manifest and never asserted on. The constants
 * below are composed in code rather than written out for the same reason.
 *
 * ## Why these are write tests, and only on desktop
 *
 * Each one provisions a real account, enrols a real member or posts real
 * money. Running them at three viewports would do all of it three times. The
 * reads and the refusals — which are what a viewport can change — are in
 * `phase3-portal.spec.ts` and run at all three.
 */

test.describe.configure({ mode: 'serial' });

/**
 * A stamp unique to this run, in letters.
 *
 * The stack is not torn down between runs and these tests write real rows, so
 * a fixed name would collide with the previous run's. Letters, because the
 * application only accepts letters, spaces, hyphens, apostrophes and full
 * stops in a person's name — a fixture that broke that rule would be testing
 * the validator instead of the registration.
 */
const DIGITS_AS_LETTERS = 'abcdefghij';
const STAMP = String(Date.now())
  .slice(-6)
  .split('')
  .map((digit) => DIGITS_AS_LETTERS[Number(digit)] ?? 'x')
  .join('');

/**
 * Phone numbers in the harness's own range, and clear of the seed's.
 *
 * The seeded customers are `+2567721100xx` upwards; these take the `9` block
 * so a run can never provision an account onto a seeded customer's number.
 */
const base = Number(String(Date.now()).slice(-4));
const phone = (offset: number): string =>
  `+2567721${String(9000 + ((base + offset) % 1000)).padStart(5, '0')}`;

/** Never printed, never screenshotted, never stored. */
const temporaryPassword = (salt: string): string => `Counter#${STAMP}${salt}7`;

const noLoginCustomer = { name: `Nabaggala Nolog ${STAMP}`, phone: phone(1) };
const withLoginCustomer = { name: `Ssekitoleko Portal ${STAMP}`, phone: phone(2) };
const recoveredCustomer = { name: `Namaganda Retry ${STAMP}`, phone: phone(3) };
const managerCustomer = { name: `Kirabo Manager ${STAMP}`, phone: phone(4) };

/**
 * What the provisioned customer's password is *now*.
 *
 * It starts as the temporary one the counter typed, becomes the customer's own
 * when P3-06 changes it, and becomes a second temporary one if a scenario
 * resets it. Held here rather than recomputed, because the scenarios that
 * follow sign in with whatever the previous one left in force — which is also
 * what a real customer does.
 */
let currentPassword = temporaryPassword('a');
const chosenPassword = `Mine-Only-${STAMP}-42`;

/**
 * Fill the registration form. Leaves the online-account box alone unless a
 * login is asked for.
 */
async function registerClient(
  page: Page,
  person: { readonly name: string; readonly phone: string },
  login: { readonly loginPhone: string; readonly password: string } | null,
): Promise<void> {
  await page.goto('/clients/new');
  await expect(page).toHaveURL(/\/clients\/new$/);
  await expectNoErrorBoundary(page);

  await page.getByLabel('Full name').fill(person.name);
  await page.getByLabel('Sex').selectOption('female');
  await page.getByLabel('Date of birth').fill('1990-05-14');
  await page.getByLabel(/^Phone number/).fill(person.phone);
  await page.getByLabel('Village or area').fill('Kyanja');
  await page.getByLabel('District').fill('Kampala');
  await page.getByLabel('Occupation').fill('Produce vendor');

  if (login !== null) {
    // By control name rather than by label. The checkbox's accessible name
    // includes the sentence "...a temporary password you give them...", so
    // `getByLabel('Temporary password')` matches the box as well as the field
    // — which is a reasonable thing for that explanation to say, and a reason
    // for a test to address the input it means.
    await page.locator('input[name="createLogin"]').check();
    await page.locator('input[name="loginPhone"]').fill(login.loginPhone);
    await page.locator('input[name="temporaryPassword"]').fill(login.password);
  }

  await submitClientRegistration(page);
}

/** The account state the panel reads, straight from the database. */
async function accountState(clientName: string): Promise<{
  readonly logins: string;
  readonly status: string;
  readonly must_change: string;
  readonly roles: string;
  readonly clients: string;
}> {
  // One row whatever the state is, including "nobody of that name": the
  // counts come from scalar subqueries rather than from aggregating the join,
  // so a refused registration reads as zeros instead of as no row at all.
  return queryHarnessOne(
    `select (select pg_catalog.count(*)::text from public.clients
              where full_name = $1) as clients,
            (select pg_catalog.count(profile_id)::text from public.clients
              where full_name = $1) as logins,
            coalesce((select p.status from public.clients c
                        join public.profiles p on p.id = c.profile_id
                       where c.full_name = $1 limit 1), '(none)') as status,
            coalesce((select p.must_change_password::text from public.clients c
                        join public.profiles p on p.id = c.profile_id
                       where c.full_name = $1 limit 1), '(none)') as must_change,
            coalesce((select pg_catalog.string_agg(r.role_key, ',' order by r.role_key)
                        from public.user_roles r
                        join public.clients c on c.profile_id = r.profile_id
                       where c.full_name = $1), '(none)') as roles`,
    [clientName],
  );
}

// ===========================================================================
test.describe('the counter provisions accounts', () => {
  test.use({ storageState: stateFile('secretary') });

  /** §13 P3-01. The option is optional, and leaving it alone changes nothing. */
  test('P3-01 — registers a customer without creating a login', async ({ page }) => {
    await registerClient(page, noLoginCustomer, null);

    await page.waitForURL(/\/clients\/[0-9a-f-]{36}/, { timeout: 30_000 });
    await expectNoErrorBoundary(page);

    const state = await accountState(noLoginCustomer.name);
    expect(state.clients, 'one customer, registered once').toBe('1');
    expect(state.logins, 'no login was created').toBe('0');

    await page
      .getByRole('navigation', { name: 'Client details' })
      .getByRole('link', { name: 'Online Account', exact: true })
      .click();

    // And the record says so, in words an officer can act on.
    await expect(page.locator('main').getByText(/has no online account/i)).toBeVisible();
    await expect(
      page.locator('main').getByRole('button', { name: /create online account/i }),
    ).toBeVisible();

    await evidencePhase3(page, 'p3-01-registered-without-a-login');
  });

  /** §13 P3-02, and §4.4's first four checks in one submission. */
  test('P3-02 — registers a customer and creates a login', async ({ page }) => {
    await registerClient(page, withLoginCustomer, {
      loginPhone: withLoginCustomer.phone,
      password: currentPassword,
    });

    await page.waitForURL(/\/clients\/[0-9a-f-]{36}/, { timeout: 30_000 });
    await expectNoErrorBoundary(page);

    const state = await accountState(withLoginCustomer.name);
    expect(state.clients).toBe('1');
    expect(state.logins, 'exactly one login').toBe('1');
    expect(state.status, 'the account is usable').toBe('active');
    expect(
      state.must_change,
      'an administrator-issued password must be owed a change',
    ).toBe('true');

    // §4.4: *"no escalation into staff permissions."* The account holds the
    // customer role and nothing else — not asserted from the form, which
    // never offered a role, but from the grant the database actually made.
    expect(state.roles, 'provisioning grants the customer role alone').toBe('client');

    await page
      .getByRole('navigation', { name: 'Client details' })
      .getByRole('link', { name: 'Online Account', exact: true })
      .click();

    // The panel states the account's condition without stating a credential.
    const main = page.locator('main');
    await expect(main.getByText(/online access/i).first()).toBeVisible();
    await expect(main.getByText(/temporary password is in force/i)).toBeVisible();

    // And nothing on the screen is the password. A panel that echoed it back
    // would put it in this screenshot and in the browser's history.
    expect(
      (await main.textContent()) ?? '',
      'the password must not be rendered anywhere',
    ).not.toContain(currentPassword);

    await evidencePhase3(page, 'p3-02-registered-with-a-login');
  });

  /**
   * §13 P3-17. The counter cannot make an administrator this way.
   *
   * Two halves: the form offers no role, capability or staff choice at all,
   * and the account it produced holds only `client` — which P3-02 asserted
   * from the grant. What is added here is the absence of the controls, because
   * a form that offered the choice and relied on the action to refuse it would
   * be one edit away from granting it.
   */
  test('P3-17 — customer provisioning cannot create a staff account', async ({
    page,
  }) => {
    await page.goto('/clients/new');
    const main = page.locator('main');

    for (const label of [/role/i, /capabilit/i, /permission/i, /staff/i, /owner/i]) {
      await expect(main.getByLabel(label), String(label)).toHaveCount(0);
    }

    // Nor can the counter reach the screen where roles are granted.
    await page.goto('/users', { waitUntil: 'commit' });
    expect(new URL(page.url()).pathname, 'user administration is not theirs').toBe(
      '/no-access',
    );

    // And the account provisioned above still holds one role, after all of it.
    const roles = await queryHarness<{ role_key: string }>(
      `select r.role_key
         from public.user_roles r
         join public.clients c on c.profile_id = r.profile_id
        where c.full_name = $1`,
      [withLoginCustomer.name],
    );
    expect(roles.map((row) => row.role_key)).toEqual(['client']);

    await evidencePhase3(page, 'p3-17-no-staff-account-from-provisioning');
  });

  /**
   * §13 P3-18. The same sign-in number cannot become a second account.
   *
   * What the business does on a refused provisioning is deliberate and is
   * asserted here rather than assumed: the customer **is** registered — §6
   * requires the record and the client number to stand, so that the officer
   * never has to register anybody twice — and the login is not created. The
   * failure this phase's browser run found was the third part: the officer
   * was told none of it, and landed on a record that said "has no online
   * account" having just typed a password for one.
   */
  test('P3-18 — duplicate account creation is prevented', async ({ page }) => {
    // The customer provisioned in P3-02 is offered no second creation form —
    // the panel has moved on to managing the account that exists.
    const client = await queryHarnessOne<{ id: string }>(
      `select id from public.clients where full_name = $1`,
      [withLoginCustomer.name],
    );
    await page.goto(`/clients/${client.id}/online-account`);
    await expectNoErrorBoundary(page);
    await expect(
      page.locator('main').getByRole('button', { name: /create online account/i }),
      'an account that exists offers no second creation',
    ).toHaveCount(0);

    // And registering somebody else onto the same sign-in number creates no
    // second account on it.
    const duplicateName = `Kigozi Duplicate ${STAMP}`;
    await registerClient(
      page,
      { name: duplicateName, phone: phone(5) },
      { loginPhone: withLoginCustomer.phone, password: temporaryPassword('b') },
    );

    await page.waitForURL(/\/clients\/[0-9a-f-]{36}/, { timeout: 30_000 });
    await expectNoErrorBoundary(page);

    const state = await accountState(duplicateName);
    expect(state.clients, 'the customer is registered once').toBe('1');
    expect(state.logins, 'and holds no login').toBe('0');

    const accounts = await queryHarnessOne<{ logins: string }>(
      `select pg_catalog.count(*)::text as logins from public.profiles where phone = $1`,
      [withLoginCustomer.phone],
    );
    expect(accounts.logins, 'the number still has exactly one account').toBe('1');

    // The officer is told, on the record they were sent to, and told what to
    // do next. This is the assertion that failed before the fix: the warning
    // `createClientAction` composed was returned to a form the redirect had
    // already left, so the screen said nothing at all.
    const main = page.locator('main');
    await expect(
      main.getByText(/the online account was not created/i),
      'a refused provisioning must say so on the record',
    ).toBeVisible();
    await expect(main.getByText(/already in use/i)).toBeVisible();
    await expect(
      main.getByRole('button', { name: /create online account/i }),
      'and the way to finish the job must be on the same screen',
    ).toBeVisible();

    await evidencePhase3(page, 'p3-18-duplicate-refused');
  });

  /**
   * §13 P3-19. A refused provisioning is finished from the customer's own
   * page, and nobody is registered twice.
   */
  test('P3-19 — failed provisioning is recoverable without duplication', async ({
    page,
  }) => {
    // First attempt: a sign-in number already in use. The customer is
    // registered; the account is not.
    await registerClient(page, recoveredCustomer, {
      loginPhone: withLoginCustomer.phone,
      password: temporaryPassword('c'),
    });
    await page.waitForURL(/\/clients\/[0-9a-f-]{36}/, { timeout: 30_000 });

    const afterFailure = await accountState(recoveredCustomer.name);
    expect(afterFailure.clients, 'registered once').toBe('1');
    expect(afterFailure.logins, 'with no account').toBe('0');
    await expect(
      page.locator('main').getByText(/the online account was not created/i),
    ).toBeVisible();

    // Second attempt, from the customer's own page, on a free number. The
    // officer does not touch the registration form again — which is the whole
    // of §6's requirement — and the customer is not registered twice.
    const main = page.locator('main');
    await main.locator('input[name="loginPhone"]').fill(recoveredCustomer.phone);
    await main.locator('input[name="temporaryPassword"]').fill(temporaryPassword('d'));
    await main.getByRole('button', { name: /create online account/i }).click();

    await expect
      .poll(async () => (await accountState(recoveredCustomer.name)).logins, {
        timeout: 20_000,
        message: 'the account was never finished',
      })
      .toBe('1');

    const recovered = await accountState(recoveredCustomer.name);
    expect(recovered.clients, 'registered once, not twice').toBe('1');
    expect(recovered.must_change, 'and owing a password change').toBe('true');
    expect(recovered.roles, 'holding the customer role alone').toBe('client');

    await evidencePhase3(page, 'p3-19-provisioning-recovered');
  });

  /**
   * §13 P3-03. A login for a customer who was registered without one.
   *
   * The customer is the one P3-01 registered minutes ago, not the seeded
   * `portalCustomers.noLogin` fixture. Provisioning is a once-only act on any
   * given customer, so a scenario that consumed a seeded fixture would pass
   * on a fresh database and fail on the second run against the same one —
   * which is a test reporting the suite's history rather than the software.
   */
  test('P3-03 — creates a login for an existing customer', async ({ page }) => {
    const found = await queryHarnessOne<{ id: string }>(
      `select id from public.clients where full_name = $1`,
      [noLoginCustomer.name],
    );
    const clientId = found.id;

    await page.goto(`/clients/${clientId}/online-account`);
    await expectNoErrorBoundary(page);

    const before = await queryHarnessOne<{ logins: string }>(
      `select count(profile_id)::text as logins from public.clients where id = $1`,
      [clientId],
    );
    expect(before.logins, 'the fixture must start without a login').toBe('0');

    const main = page.locator('main');
    await main.locator('input[name="loginPhone"]').fill(noLoginCustomer.phone);
    await main.locator('input[name="temporaryPassword"]').fill(temporaryPassword('e'));
    await main.getByRole('button', { name: /create online account/i }).click();

    await expect
      .poll(
        async () => {
          const row = await queryHarnessOne<{ logins: string }>(
            `select count(profile_id)::text as logins
               from public.clients where id = $1`,
            [clientId],
          );
          return row.logins;
        },
        { timeout: 20_000, message: 'the login never reached the database' },
      )
      .toBe('1');

    // The customer record was not touched: this is provisioning, not a
    // re-registration. §13 P3-19's sibling requirement.
    const client = await queryHarnessOne<{ clients: string; full_name: string }>(
      `select (select pg_catalog.count(*)::text from public.clients
                where full_name = $2) as clients,
              c.full_name
         from public.clients c where c.id = $1`,
      [clientId, noLoginCustomer.name],
    );
    expect(client.full_name).toBe(noLoginCustomer.name);
    expect(client.clients, 'nobody was registered a second time').toBe('1');

    await page.reload();
    await expect(
      page
        .locator('main')
        .getByText(/online access/i)
        .first(),
    ).toBeVisible();
    await evidencePhase3(page, 'p3-03-login-for-an-existing-customer');
  });

  /**
   * §13 P3-20. Authorized password recovery.
   *
   * There is no reset link to send — a customer's authentication address is
   * derived from their phone number under `.invalid` and can never receive
   * mail — so recovery is an officer issuing a new temporary password in
   * person. What must hold afterwards is that the account owes a change
   * again, which is what stops the officer's password from becoming the
   * customer's.
   */
  test('P3-20 — authorized password recovery issues a temporary password', async ({
    page,
  }) => {
    const found = await queryHarnessOne<{ id: string }>(
      `select id from public.clients where full_name = $1`,
      [noLoginCustomer.name],
    );
    await page.goto(`/clients/${found.id}/online-account`);

    const main = page.locator('main');
    const reset = main.locator('form').filter({
      has: page.getByRole('button', { name: /issue a temporary password/i }),
    });
    await reset.locator('input[name="temporaryPassword"]').fill(temporaryPassword('f'));
    page.once('dialog', (dialog) => dialog.accept());
    await reset.getByRole('button', { name: /issue a temporary password/i }).click();

    // `Alert` renders a success as `role="status"` and a refusal as
    // `role="alert"`, so the outcome is read by what it says.
    await expect(
      main.getByText(/must now sign in with the temporary password/i),
      'the officer must be told what to hand over',
    ).toBeVisible();

    const state = await queryHarnessOne<{ must_change: string }>(
      `select p.must_change_password::text as must_change
         from public.clients c join public.profiles p on p.id = c.profile_id
        where c.id = $1`,
      [found.id],
    );
    expect(state.must_change, 'a reset password is owed a change').toBe('true');

    // Nothing on the screen is the credential.
    expect((await main.textContent()) ?? '').not.toContain(temporaryPassword('f'));

    await evidencePhase3(page, 'p3-20-password-recovery');
  });
});

// ===========================================================================
test.describe('P3-04 — a Manager may provision too', () => {
  test.use({ storageState: stateFile('manager') });

  test('a Manager registers a customer with an online account', async ({ page }) => {
    await registerClient(page, managerCustomer, {
      loginPhone: managerCustomer.phone,
      password: temporaryPassword('g'),
    });

    await page.waitForURL(/\/clients\/[0-9a-f-]{36}/, { timeout: 30_000 });
    await expectNoErrorBoundary(page);

    const state = await accountState(managerCustomer.name);
    expect(state.logins).toBe('1');
    expect(state.roles).toBe('client');

    // §4.4: the audit trail names who did it, and it is the Manager.
    const attribution = await queryHarnessOne<{ created_by: string; role_keys: string }>(
      `select coalesce(p.full_name, '(none)') as created_by,
              coalesce((select pg_catalog.string_agg(r.role_key, ',' order by r.role_key)
                          from public.user_roles r where r.profile_id = p.id),
                       '(none)') as role_keys
         from public.clients c
         left join public.profiles p on p.id = c.created_by
        where c.full_name = $1`,
      [managerCustomer.name],
    );
    expect(attribution.created_by).not.toBe('(none)');
    expect(
      attribution.role_keys,
      'the provisioning was attributed to the Manager who did it',
    ).toContain('manager');

    await evidencePhase3(page, 'p3-04-manager-provisions');
  });
});

// ===========================================================================
test.describe('P3-04 — an Owner may provision too', () => {
  test.use({ storageState: stateFile('owner') });

  test('the Owner is offered the same controls', async ({ page }) => {
    const client = await queryHarnessOne<{ id: string }>(
      `select id from public.clients where full_name = $1`,
      [withLoginCustomer.name],
    );
    await page.goto(`/clients/${client.id}/online-account`);
    await expectNoErrorBoundary(page);

    const main = page.locator('main');
    await expect(
      main.getByRole('button', { name: /issue a temporary password/i }),
    ).toBeVisible();
    await expect(
      main.getByRole('button', { name: /turn online access off/i }),
    ).toBeVisible();

    await evidencePhase3(page, 'p3-04-owner-provisions');
  });
});

// ===========================================================================
test.describe('P3-05 and P3-06 — the customer signs in on what they were given', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeAll(async () => {
    // The sign-in budget is shared with the rest of the run; clearing it
    // between spec files does not weaken the limiter, whose own spec asserts
    // that it trips.
    await resetRateLimits();
  });

  /** §13 P3-05. */
  test('P3-05 — the configured credentials work', async ({ page }) => {
    const landed = await signInAs(page, withLoginCustomer.phone, currentPassword);

    // Not the portal, and that is the correct answer: a password somebody else
    // chose is owed a change before anything else can be reached.
    expect(landed, 'a temporary password lands on the change screen').toBe(
      '/account/password',
    );
    await expectNoErrorBoundary(page);
    await expect(
      page
        .locator('main')
        .getByRole('heading', { name: /choose your password|change password/i }),
    ).toBeVisible();

    await evidencePhase3(page, 'p3-05-customer-signs-in');
  });

  /** §13 P3-06, and the back-link defect this phase fixed. */
  test('P3-06 — the temporary password must be changed before anything else', async ({
    page,
  }) => {
    await signInAs(page, withLoginCustomer.phone, currentPassword);

    // Everything else is refused, including their own portal, and the refusal
    // is the change screen rather than a dead end.
    for (const path of ['/portal', '/portal/loans', '/portal/profile']) {
      await page.goto(path, { waitUntil: 'commit' });
      expect(
        new URL(page.url()).pathname,
        `${path} must wait for the password change`,
      ).toBe('/account/password');
    }

    // There is no way back out of this screen while the change is mandatory,
    // and that is the point: `resolveAuthContext` suppresses every capability
    // while a temporary password is in force, so the profile link this screen
    // used to offer was refused by the route guard and bounced the customer
    // straight back here. A link that cannot be followed is worse than none.
    // The voluntary form, where the capabilities are real, still offers it.
    await page.goto('/account/password');
    await expect(
      page.locator('main').getByRole('link', { name: /my profile/i }),
      'no onward link is offered while the change is mandatory',
    ).toHaveCount(0);

    // Nor is this screen a way into the staff shell. It lives in the staff
    // route group, so before this phase its header offered a customer a
    // search of the borrower register and the arrears list — two destinations
    // the route guard refuses them. §4.3 asks for the two navigations kept
    // apart, and an icon that bounces the person who follows it is the §2.4
    // defect over again.
    for (const href of ['/clients', '/overdue', '/loans', '/payments', '/users']) {
      await expect(
        page.locator(`a[href="${href}"]`),
        `${href} must not be offered to a customer`,
      ).toHaveCount(0);
    }

    // --- Change it ---------------------------------------------------------
    // Not the current password: this is the replacement of a credential an
    // administrator issued and therefore already knows, and the server has
    // just seen the customer sign in with it. Asking again would prove
    // nothing and teach them to re-enter a secret the lender holds. A
    // *voluntary* change is a different workflow and does still ask — see
    // `tests/e2e/specs/forced-password-change.write.spec.ts`.
    expect(await page.getByLabel(/^current password/i).count()).toBe(0);
    await page.getByLabel(/^new password/i).fill(chosenPassword);
    await page.getByLabel(/^confirm new password/i).fill(chosenPassword);
    await page
      .getByRole('button', { name: /set password and continue/i })
      .filter({ visible: true })
      .first()
      .click();

    await expect
      .poll(
        async () => {
          const row = await queryHarnessOne<{ must_change: string }>(
            `select p.must_change_password::text as must_change
               from public.profiles p where p.phone = $1`,
            [withLoginCustomer.phone],
          );
          return row.must_change;
        },
        { timeout: 20_000, message: 'the password change never took effect' },
      )
      .toBe('false');

    currentPassword = chosenPassword;

    // Completing the forced change takes the customer to their dashboard.
    await expect(page).toHaveURL(/\/portal$/, { timeout: 20_000 });
    expect(new URL(page.url()).pathname).toBe('/portal');
    await expectNoErrorBoundary(page);
    await expect(
      // The dashboard heads the page with the customer's own name under a
      // "Welcome back" eyebrow.
      page.locator('main').getByText(/^Welcome back$/i),
    ).toBeVisible();

    await evidencePhase3(page, 'p3-06-temporary-password-enforced');
  });
});

// ===========================================================================
test.describe('P3-11 — an existing customer becomes a member', () => {
  test.use({ storageState: stateFile('secretary') });

  /**
   * §4.2: *"A client who becomes a member must retain the same
   * authentication identity."*
   *
   * The customer provisioned above already has a login and has chosen their
   * own password. Enrolling them must not create a second account, must not
   * reset what they chose, and must not change the number they sign in with.
   */
  test('enrolment adds a membership and not a second login', async ({ page }) => {
    const client = await queryHarnessOne<{ id: string; full_name: string }>(
      `select id, full_name from public.clients where full_name = $1`,
      [withLoginCustomer.name],
    );

    const before = await queryHarnessOne<{ profile_id: string; set_at: string }>(
      `select c.profile_id::text as profile_id,
              coalesce(p.password_set_at::text, '(none)') as set_at
         from public.clients c join public.profiles p on p.id = c.profile_id
        where c.id = $1`,
      [client.id],
    );

    await page.goto(`/membership/enrol?clientId=${client.id}`);
    await expect(page).toHaveURL(/\/membership\/enrol/);
    await expectNoErrorBoundary(page);

    // The online-account block is on this form too, and it is left alone:
    // this customer already has an account, which is the whole point.
    await page.getByLabel(/name signed as member/i).fill(client.full_name);
    await page.getByLabel('Who witnessed it?').selectOption({ index: 1 });
    const method = page.locator('select[name="paymentMethod"]').first();
    if ((await method.count()) > 0) await method.selectOption('cash');

    await page.getByRole('button', { name: /^continue$/i }).click();
    await expect(page.locator('main').getByText(/confirm this enrolment/i)).toBeVisible();
    await page.getByRole('button', { name: /enrol and collect/i }).click();

    await page.waitForURL(/\/membership\/[0-9a-f-]{36}/, { timeout: 30_000 });
    await expectNoErrorBoundary(page);

    const after = await queryHarnessOne<{
      profile_id: string;
      set_at: string;
      must_change: string;
      logins: string;
      memberships: string;
      savings: string;
    }>(
      `select c.profile_id::text as profile_id,
              coalesce(p.password_set_at::text, '(none)') as set_at,
              p.must_change_password::text as must_change,
              (select pg_catalog.count(*)::text from public.profiles p2
                where p2.phone = p.phone) as logins,
              (select pg_catalog.count(*)::text from public.memberships m
                where m.client_id = c.id) as memberships,
              (select pg_catalog.count(*)::text from public.savings_accounts s
                join public.memberships m on m.id = s.membership_id
               where m.client_id = c.id) as savings
         from public.clients c join public.profiles p on p.id = c.profile_id
        where c.id = $1`,
      [client.id],
    );

    expect(after.memberships, 'they are a member now').toBe('1');
    expect(after.savings, 'with the savings account membership comes with').toBe('1');
    expect(after.logins, 'and still exactly one login').toBe('1');
    expect(after.profile_id, 'the same authentication identity').toBe(before.profile_id);
    expect(after.set_at, 'their own password was not reset by enrolment').toBe(
      before.set_at,
    );
    expect(after.must_change, 'nor were they put back on a temporary one').toBe('false');

    await evidencePhase3(page, 'p3-11-enrolled-without-a-second-account');
  });
});

// ===========================================================================
test.describe('P3-12 — the new member signs in on the same credentials', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('the password they chose still works, and membership has appeared', async ({
    page,
  }) => {
    const landed = await signInAs(page, withLoginCustomer.phone, currentPassword);
    expect(landed, 'the same credentials, after enrolment').toMatch(/^\/portal/);
    await expectNoErrorBoundary(page);

    await page.goto('/portal/membership');
    const main = page.locator('main');
    await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(main.getByText(/you are not a member/i)).toHaveCount(0);

    // Their own membership number, as the register minted it.
    const membership = await queryHarnessOne<{ membership_number: string }>(
      `select m.membership_number
         from public.memberships m
         join public.clients c on c.id = m.client_id
        where c.full_name = $1`,
      [withLoginCustomer.name],
    );
    await expect(main.getByText(membership.membership_number).first()).toBeVisible();

    await evidencePhase3(page, 'p3-12-member-signs-in-unchanged');
  });
});

// ===========================================================================
test.describe('P3-09 and P3-21 — what staff do, the customer sees', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  /** Sign a member of staff in, in their own context. */
  async function staffPage(browser: Browser, who: 'owner' | 'secretary'): Promise<Page> {
    const context = await browser.newContext({ storageState: stateFile(who) });
    return context.newPage();
  }

  /**
   * §13 P3-09. A repayment recorded at the counter changes what the customer
   * is shown.
   *
   * Two browsers, because that is the scenario: the officer's and the
   * customer's. The figure is not computed here — the customer's screen is
   * read before and after, and the only assertion is that it moved by what
   * the counter took.
   */
  test('P3-09 — a repayment recorded at the counter appears in the portal', async ({
    page,
    browser,
  }) => {
    const loanId = fixtures.portalCustomers.secondLoanId;

    await signInAs(page, fixtures.portalCustomers.secondPhone);
    await page.goto('/portal/repayments');
    await expectNoErrorBoundary(page);

    const owedBefore = await queryHarnessOne<{ owed: string }>(
      `select total_outstanding::text as owed
         from public.loan_delinquency where loan_id = $1`,
      [loanId],
    );
    const bodyBefore = (await page.locator('main').textContent()) ?? '';

    // --- The counter takes a payment ---------------------------------------
    const counter = await staffPage(browser, 'owner');
    await counter.goto(`/payments/new?loanId=${loanId}`);
    await expectNoErrorBoundary(counter);
    await counter.getByText('Cash', { exact: true }).click();

    const hint = counter.getByText(/At least UGX/);
    await expect(hint).toBeVisible();
    const minimum = /At least UGX\s*([\d,]+)/
      .exec((await hint.textContent()) ?? '')?.[1]
      ?.replace(/,/g, '');
    expect(minimum, 'the form must state the smallest payment it accepts').toBeDefined();

    await counter.getByLabel('Amount received').fill(minimum ?? '');
    await counter.getByRole('button', { name: /^continue$/i }).click();
    await expect(counter.getByText('Confirm this payment')).toBeVisible();
    await counter.getByRole('button', { name: /^record /i }).click();
    await counter.waitForURL(/\/payments\/[0-9a-f-]{36}/, { timeout: 30_000 });
    await expectNoErrorBoundary(counter);

    const receipt = await queryHarnessOne<{ payment_number: string }>(
      `select payment_number from public.loan_payments
        where loan_id = $1 and reversed_at is null
        order by created_at desc limit 1`,
      [loanId],
    );
    await counter.close();

    // --- And the customer's own screens have moved -------------------------
    const owedAfter = await queryHarnessOne<{ owed: string }>(
      `select total_outstanding::text as owed
         from public.loan_delinquency where loan_id = $1`,
      [loanId],
    );
    expect(
      Number(owedAfter.owed),
      'the payment must have reduced what is owed',
    ).toBeLessThan(Number(owedBefore.owed));

    await page.goto('/portal/repayments');
    await expectNoErrorBoundary(page);
    const bodyAfter = (await page.locator('main').textContent()) ?? '';
    expect(bodyAfter, 'the customer’s screen must have changed').not.toBe(bodyBefore);

    // The new receipt is on the customer's own list, by number.
    await page.goto('/portal/statements');
    await expect(
      page.locator('main').getByText(receipt.payment_number).first(),
      'the customer can quote the receipt for the payment just taken',
    ).toBeVisible();

    // And the figure on the screen is the figure in the record.
    await page.goto('/portal');
    const shown = await page
      .locator('main [data-money]')
      .evaluateAll((nodes) =>
        nodes.map((node) => (node.textContent ?? '').replace(/[^0-9]/g, '')),
      );
    expect(shown, 'the portal shows the balance the database holds').toContain(
      owedAfter.owed,
    );

    await evidencePhase3(page, 'p3-09-repayment-appears-in-the-portal');
  });

  /**
   * §13 P3-21 and §4.4: *"session revocation after deactivation."*
   *
   * The customer is already signed in. Turning their access off at the
   * counter has to end that session at its next statement rather than at
   * their next sign-in — which is what `current_profile_id()` requiring an
   * active profile buys, and what nothing but two browsers can demonstrate.
   */
  test('P3-21 — turning access off ends a session already open', async ({
    page,
    browser,
  }) => {
    await signInAs(page, managerCustomer.phone, temporaryPassword('g'));
    // A temporary password is in force, so the session is pinned to the
    // change screen. That is still a working session, and it is the one being
    // revoked.
    expect(new URL(page.url()).pathname).toBe('/account/password');

    const client = await queryHarnessOne<{ id: string }>(
      `select id from public.clients where full_name = $1`,
      [managerCustomer.name],
    );

    const counter = await staffPage(browser, 'owner');
    await counter.goto(`/clients/${client.id}/online-account`);
    counter.once('dialog', (dialog) => dialog.accept());
    await counter
      .locator('main')
      .getByRole('button', { name: /turn online access off/i })
      .click();
    // A success `Alert` carries `role="status"`, so the outcome is read by
    // what it says — and what it says is the whole claim under test.
    await expect(
      counter.locator('main').getByText(/including from a session already open/i),
      'the officer must be told the open session is over too',
    ).toBeVisible();

    await expect
      .poll(
        async () => {
          const row = await queryHarnessOne<{ status: string }>(
            `select p.status from public.clients c
               join public.profiles p on p.id = c.profile_id
              where c.id = $1`,
            [client.id],
          );
          return row.status;
        },
        { timeout: 20_000, message: 'access was never turned off' },
      )
      .toBe('inactive');

    await evidencePhase3(counter, 'p3-21-access-turned-off');
    await counter.close();

    // The session that was already open is finished — and the person is told
    // why rather than left in a redirect loop, which is what this did before
    // the proxy stopped bouncing a guard's own refusal off the sign-in page.
    await page.goto('/portal');
    expect(
      new URL(page.url()).pathname,
      'a revoked session must not reach the portal',
    ).toBe('/login');
    await expect(
      page.getByText(/account is not active/i),
      'a revoked session must be explained, not looped',
    ).toBeVisible();

    // And signing in again is refused, with the reason.
    const landed = await signInAs(page, managerCustomer.phone, temporaryPassword('g'));
    expect(landed).toBe('/login');
    // Twice over, and both are right: the page's own banner, carried by the
    // `reason` the guard put in the address, and the form's refusal of the
    // attempt just made.
    await expect(page.getByText(/account is not active/i).first()).toBeVisible();

    await evidencePhase3(page, 'p3-21-session-revoked');

    const restore = await staffPage(browser, 'owner');
    await restore.goto(`/clients/${client.id}/online-account`);
    restore.once('dialog', (dialog) => dialog.accept());
    await restore.getByRole('button', { name: /turn online access on/i }).click();
    await expect(
      restore.getByRole('button', { name: /turn online access off/i }),
    ).toBeVisible();
    await restore.close();
    await resetRateLimits();
    expect(await signInAs(page, managerCustomer.phone, temporaryPassword('g'))).toBe(
      '/account/password',
    );
  });
});

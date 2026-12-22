import type { Page } from '@playwright/test';

import {
  expect,
  expectNoErrorBoundary,
  fileSupportingDocument,
  fixtures,
  queryHarness,
  queryHarnessOne,
  stateFile,
  test,
  attachClientGuarantors,
} from './fixtures';
import { evidence } from './evidence';

/**
 * Who may reach what, demonstrated in a browser at three screen sizes.
 *
 * ## Why this file exists
 *
 * Phase 1 found that this system has eight places where a permission is
 * decided — the role grant, the rail, the route guard, the server action, the
 * database function, the RLS policy, whether a form is rendered at all, and
 * whether a submission actually succeeds — and that a change to any one of them
 * can be undone by any of the other seven. The client's §2.3 says so directly:
 * *"Adding navigation links without correcting backend authorization is
 * unacceptable. Similarly, granting backend permissions without exposing the
 * required interface is incomplete."*
 *
 * `tests/db/phase2-registration-authorization.test.ts` covers layers 1, 5 and 6
 * and `tests/integration/nav-guard-agreement.test.ts` covers 2 against 3. Only
 * a browser covers layers 7 and 8 — whether a person is offered the form, and
 * whether pressing the button works — and only a browser can tell the
 * difference between *refused with an explanation* and *silently returned to
 * the dashboard*, which is the whole of §2.4.
 *
 * These are reads and refusals, so they run on desktop, tablet and mobile.
 * The write flows are asserted once, on desktop, in
 * `phase2-secretary-registration.write.spec.ts` — running them three times
 * would register the same person three times.
 */

/**
 * Open the rail, if this viewport keeps it behind a button.
 *
 * At 390px the navigation is a drawer. A test that asserted "the entry is not
 * visible" without opening it would pass on a phone for the wrong reason, and
 * §2.15 is precisely about what the navigation offers.
 */
async function openNavigation(page: Page): Promise<void> {
  const toggle = page
    .getByRole('button', { name: /menu|navigation/i })
    .filter({ visible: true });
  if ((await toggle.count()) > 0) {
    await toggle.first().click();
    await page.waitForTimeout(400);
  }
}

/**
 * Every destination the rail offers this account, with the modules opened.
 *
 * The rail ships collapsed — at rest it shows three links and fifteen buttons —
 * and it is an **accordion**: opening one module closes the last. So there is
 * no state in which the whole rail is visible, and a walk that clicked
 * everything and then read the links would see only the module it happened to
 * open last. (It did: nine links, of a hundred and twenty.)
 *
 * This therefore opens one module at a time and collects after each, tracking
 * which it has already visited so the accordion cannot send it round in a
 * circle. Nested groups collapse the same way and are covered by the same
 * loop, because a group header is a button like any other.
 */
async function railDestinations(page: Page): Promise<readonly string[]> {
  const nav = page.getByRole('navigation');

  const visible = (): Promise<string[]> =>
    nav
      .getByRole('link')
      .filter({ visible: true })
      .evaluateAll((nodes) =>
        nodes
          .map((node) => node.getAttribute('href') ?? '')
          .filter((href) => href.startsWith('/') && !href.startsWith('//')),
      );

  const found = new Set<string>(await visible());
  const opened = new Set<string>();

  // Bounded rather than `while`: a rail that somehow never settles should fail
  // this test by finding too little, not by running until the timeout.
  for (let step = 0; step < 60; step += 1) {
    const collapsed = nav.getByRole('button', { expanded: false }).filter({
      visible: true,
    });

    const labels = await collapsed.evaluateAll((nodes) =>
      nodes.map((node) => (node.textContent ?? '').trim()),
    );

    const next = labels.find((label) => label !== '' && !opened.has(label));
    if (next === undefined) break;

    opened.add(next);

    const button = nav.getByRole('button', { name: next, exact: true }).first();
    if (await button.isVisible().catch(() => false)) {
      await button.click().catch(() => undefined);
      await page.waitForTimeout(150);
    }

    for (const href of await visible()) found.add(href);
  }

  return [...found];
}

/**
 * Did the browser end up somewhere else without saying why?
 *
 * This is the defect of §2.4 stated as a function. A guard that redirects to
 * the dashboard leaves the person on `/` with nothing to read; a guard that
 * refuses properly leaves them on `/no-access` with the reason.
 */
async function expectExplainedRefusal(page: Page, path: string): Promise<void> {
  await page.goto(path);

  await expect(page, `${path} must refuse with an explanation`).toHaveURL(/\/no-access/);
  await expectNoErrorBoundary(page);

  // Everything below is asked of `main`. The navigation rail names roles and
  // screens too, so an unscoped text match could be satisfied by the furniture
  // rather than by the explanation — and on a phone the rail is a drawer,
  // which would make the same assertion pass or fail by viewport.
  const main = page.locator('main');

  // The three things the refusal page owes the reader: that something was
  // refused, what it was, and who to ask.
  await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(
    main.getByText(/does not have access|restricted to roles/i).first(),
  ).toBeVisible();
  await expect(
    main.getByText(/owner|administrator|manager/i).first(),
    'a refusal must say who can do it instead',
  ).toBeVisible();

  // And it must not be the dashboard, which is what it used to be.
  expect(new URL(page.url()).pathname).not.toBe('/');
}

// ===========================================================================
test.describe('as a Secretary/Treasurer', () => {
  test.use({ storageState: stateFile('secretary') });

  /**
   * F6, the defect the client demonstrated.
   *
   * Three screens the counter is employed to use, each of which redirected to
   * the dashboard. This is the test that fails against the original
   * implementation and passes against the corrected one — §4's last
   * requirement — and it fails there for the original reason: `guardPermission`
   * read a capability the Secretary did not hold.
   */
  test('P2-F6 — the three registration screens open', async ({ page }) => {
    for (const path of ['/clients/new', '/guarantors/new', '/membership/enrol']) {
      const response = await page.goto(path);

      expect(response?.status(), `${path} must return 200`).toBe(200);
      expect(page.url(), `${path} must not redirect`).toContain(path);
      await expectNoErrorBoundary(page);

      // Not merely a 200: the form itself has to be on the screen. A page that
      // renders an explanation instead of the form is layer 7 failing while
      // layer 3 passes, which is exactly the half-fix §2.3 forbids.
      await expect(
        page.locator('form').filter({ visible: true }).first(),
        `${path} must render its form`,
      ).toBeVisible();
    }

    await page.goto('/clients/new');
    await evidence(page, 'p2-f6-client-registration-opens');
  });

  /**
   * §2.15 and §2.4 together: the rail offers what the counter can do, and
   * following any of it works.
   */
  test('P2-15 — every entry the rail offers actually opens', async ({ page }) => {
    test.setTimeout(240_000);

    await page.goto('/');
    await expectNoErrorBoundary(page);
    await openNavigation(page);

    const destinations = await railDestinations(page);

    expect(
      destinations.length,
      'the rail must offer the counter a working day’s worth of screens',
    ).toBeGreaterThan(40);

    const refused: string[] = [];
    for (const href of destinations) {
      // `commit` rather than `load`: the only thing being read is where the
      // browser ended up, and a server redirect has already happened by then.
      // Over a hundred destinations, waiting for each to finish rendering
      // would turn this into a ten-minute test for no extra information.
      await page.goto(href, { waitUntil: 'commit' });

      const landed = new URL(page.url()).pathname;
      if (landed === '/no-access' || landed === '/login') refused.push(href);
    }

    // The invariant, and the whole of §2.4's first half: a visible entry never
    // refuses. Before Phase 2 this list held `/clients/new`,
    // `/membership/enrol` and the guarantor register — three entries the rail
    // offered and three screens that bounced the person who followed them.
    expect(refused, 'the rail must not offer what the account cannot reach').toEqual([]);

    await page.goto('/');
    await openNavigation(page);
    await evidence(page, 'p2-15-navigation-reflects-capability');
  });

  /**
   * §2.8: prove the Secretary cannot approve privileged financial
   * transactions.
   *
   * Each of these is a different kind of decision, and the point of listing
   * them separately is that one grant must not have brought any of them along.
   */
  test('P2-08 — cannot approve a privileged financial transaction', async ({ page }) => {
    // A loan that really is awaiting approval, prepared and submitted here if
    // the suite has left none. The screen opens — the counter prepares these —
    // but the decision is not offered.
    //
    // It matters that the loan is genuinely pending. Every assertion below is
    // a `toHaveCount(0)`, and on a loan that some earlier spec has cancelled
    // they all hold for the wrong reason: a cancelled loan offers nobody an
    // approval control. A negative test on stale state is a test that reports
    // the suite’s history and calls it a permission.
    await page.goto(`/loans/${await aPendingApplication(page)}`);
    await expectNoErrorBoundary(page);

    const main = page.locator('main');

    await expect(
      main.getByRole('button', { name: /^approve/i }),
      'approval is not the counter’s',
    ).toHaveCount(0);
    await expect(main.getByRole('button', { name: /^reject/i })).toHaveCount(0);
    await expect(main.getByRole('button', { name: /disburse/i })).toHaveCount(0);

    // Nor the section the decision lives in. On a loan that cannot yet be
    // approved — the seeded application has no guarantor — a Manager is still
    // shown "Approve this loan" with the reasons it is blocked, and offered
    // "Reject this application". A Secretary is shown none of it.
    await expect(main.getByRole('heading', { name: /approve this loan/i })).toHaveCount(
      0,
    );
    await expect(
      main.getByRole('button', { name: /reject this application/i }),
    ).toHaveCount(0);
    await expect(
      main.getByRole('button', { name: /return for correction/i }),
    ).toHaveCount(0);

    // The page did render — otherwise every assertion above would pass for the
    // wrong reason, which is the commonest way a negative browser test lies.
    await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
    await evidence(page, 'p2-08-no-approval-controls');

    // And the decisions that live on their own screens.
    for (const path of ['/benefits/approvals', '/finance/capital']) {
      await page.goto(path);
      expect(page.url(), `${path} must not open to a Secretary`).not.toContain(path);
    }
  });

  /**
   * §2.8 again, and the one that matters most: a role that can widen itself is
   * not a role, it is an administrator.
   */
  test('P2-09 — cannot grant itself permissions or roles', async ({ page }) => {
    await expectExplainedRefusal(page, '/users');
    await evidence(page, 'p2-09-user-administration-refused');

    // The capability names are in the refusal, which is how support reads it.
    await expect(page.getByText(/users:/).first()).toBeVisible();
  });

  /** §2.10, and the §2.4 requirement in the same assertion. */
  test('P2-10 — restricted administration explains rather than redirects', async ({
    page,
  }) => {
    // One screen is deliberately absent from this list, and the absence is a
    // finding in its own right.
    //
    // `/settings` — the Secretary/Treasurer holds `settings:view`. Reading the
    // configured grace period and penalty rate is part of answering a client's
    // question about a late payment; `settings:update` is what is withheld,
    // and that is asserted by the absence of the controls rather than by a
    // refusal of the screen. `/membership/settings` is the same shape, and
    // Polytos Phase 8 asserts it the same way further down.
    //
    // `/membership/policies` joined this list in Phase 8 and is here rather
    // than absent. Through Phase 4 it was the policy register at
    // `membership:view`, because the counter quotes the registration fee from
    // it. They no longer do: that figure is on `/membership/settings`, and
    // the terms governing one member are on that member's own record. What is
    // left at this route is the configuration register — every version the
    // business has had and the officer who approved each — which is
    // management and audit material.
    for (const path of ['/users', '/audit', '/membership/policies']) {
      await expectExplainedRefusal(page, path);
    }

    await page.goto('/audit');
    await evidence(page, 'p2-10-audit-refused-with-reason');

    // The settings screen opens, and offers nothing that changes anything.
    await page.goto('/settings');
    expect(page.url(), 'reading the settings is part of the job').toContain('/settings');
    await expectNoErrorBoundary(page);

    const main = page.locator('main');
    for (const name of [/^save/i, /^update/i, /apply changes/i]) {
      await expect(main.getByRole('button', { name }), String(name)).toHaveCount(0);
    }
    await evidence(page, 'p2-10-settings-readable-not-writable');
  });

  /**
   * The hotfix, still working.
   *
   * §2.14. The capital screens are the Owner's, so what a Secretary proves
   * here is that the hotfix did not widen them; the Owner's half is below.
   */
  test('P2-14a — the capital screens remain the Owner’s', async ({ page }) => {
    await expectExplainedRefusal(page, '/finance/capital');
  });
});

// ===========================================================================
test.describe('as a Manager', () => {
  test.use({ storageState: stateFile('manager') });

  /** §2.13: nothing Phase 2 did took anything away from the Manager. */
  test('P2-13a — the Manager’s own work still opens', async ({ page }) => {
    for (const path of [
      '/',
      '/clients',
      '/clients/new',
      '/loans',
      '/payments',
      '/overdue',
      '/reports',
      '/membership',
      '/savings',
      '/finance',
      '/guarantors',
    ]) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(200);
      expect(page.url(), `${path} must open to a Manager`).toContain(
        path === '/' ? '/' : path,
      );
      await expectNoErrorBoundary(page);
    }

    await evidence(page, 'p2-13a-manager-unaffected');
  });

  test('P2-13b — a Manager still decides on a loan', async ({ page }) => {
    await page.goto(`/loans/${await aPendingApplication(page)}`);
    await expectNoErrorBoundary(page);

    const main = page.locator('main');

    // The seeded application has no guarantor yet, so the approval *button* is
    // correctly withheld — the screen lists what has to be resolved first.
    // Asserting the button would therefore be asserting the seed, not the
    // capability. What proves `loans:approve` is held is that the decision is
    // on the screen at all, with the controls that go with it.
    await expect(
      main.getByRole('heading', { name: /approve this loan/i }),
      'the Manager must still be offered the decision',
    ).toBeVisible();

    await expect(
      main.getByRole('button', { name: /reject this application/i }),
    ).toBeVisible();
    await expect(
      main.getByRole('button', { name: /return for correction/i }),
    ).toBeVisible();

    await evidence(page, 'p2-13b-manager-still-decides');
  });

  /**
   * Decision D1's other half, in the interface — and a correction to this
   * test's own first premise.
   *
   * It was written asserting that a Manager may withdraw a submitted
   * application. A Manager may not, and never could: `loans:cancel` is the
   * Owner/Administrator's alone, and `loans:approve` is what a Manager holds.
   * The two are different acts — refusing an application on its merits is a
   * credit decision and is recorded as `rejected`, while withdrawing one is an
   * administrative act and is recorded as `withdrawn` — and the business keeps
   * the second away from the people who make the first.
   *
   * So what has to be proven here is that Phase 2 *added* a capability without
   * moving one. `loans:cancel_draft` went to all three staff roles;
   * `loans:cancel` stayed exactly where it was. Had the migration widened the
   * existing capability instead of declaring a new one, this test would find a
   * cancellation control in front of a Manager.
   */
  test('P2-13c — a Manager still may not withdraw a submitted application', async ({
    page,
  }) => {
    // A real submitted application, not the seeded one. On a loan that some
    // earlier spec has already cancelled this assertion is vacuously true: a
    // cancelled loan offers nobody a cancellation control, so the test would
    // report success while proving nothing about `loans:cancel`.
    await page.goto(`/loans/${await aPendingApplication(page)}`);
    await expectNoErrorBoundary(page);

    await expect(
      page.getByRole('button', { name: /^cancel this (loan|draft application)$/i }),
      'loans:cancel is the Owner’s, and Phase 2 did not move it',
    ).toHaveCount(0);
  });

  test('P2-13e — a Manager may abandon a draft, which is the new capability', async ({
    page,
  }) => {
    await page.goto(`/loans/${await aDraftLoan()}`);
    await expectNoErrorBoundary(page);

    // The same control, on a draft rather than a submitted application. This is
    // the whole of decision D1: one capability for abandoning your own typing,
    // another for reversing a decision somebody has acted on.
    await expect(
      page
        .getByRole('button', { name: /^cancel this (loan|draft application)$/i })
        .filter({ visible: true }),
    ).toHaveCount(1);
  });
});

// ===========================================================================
test.describe('as an Owner/Administrator', () => {
  test.use({ storageState: stateFile('owner') });

  test('P2-13d — administration and the audit trail still open', async ({ page }) => {
    for (const path of ['/users', '/audit', '/settings', '/membership/policies']) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(200);
      expect(page.url(), `${path} must open to the Owner`).toContain(path);
      await expectNoErrorBoundary(page);
    }

    await page.goto('/users');
    await evidence(page, 'p2-13d-owner-administration-intact');
  });

  /**
   * Decision B, on the one screen Phase 2 owns outright.
   *
   * Creating a staff account and choosing its role *is* user roles and
   * permissions, so decision B — *"correct each component during the phase
   * responsible for its functionality"* — puts
   * `components/users/create-staff-form.tsx` and
   * `components/users/user-admin-panel.tsx` in Phase 2 rather than in a later
   * one. Both now hold their answers.
   *
   * Nothing is created by this test. The submission is refused on the phone
   * number, which is the field the form is asked about, and the assertion is
   * that the other four answers are still on the screen afterwards.
   */
  test('P2-13f — a refused staff account keeps what was typed', async ({ page }) => {
    const response = await page.goto('/users/new');
    expect(response?.status()).toBe(200);
    await expectNoErrorBoundary(page);

    const name = 'Phase Two Retention Check';

    await page.locator('input[name="fullName"]').fill(name);
    await page.locator('input[name="email"]').fill('retention@example.invalid');
    await page.locator('input[name="temporaryPassword"]').fill('a-long-enough-pass-1');
    await page.selectOption('select[name="roleKey"]', { index: 1 });
    const chosenRole = await page.locator('select[name="roleKey"]').inputValue();

    // Not a Ugandan number, and not a near miss either: the form must object.
    await page.locator('input[name="phone"]').fill('12');

    await page.getByRole('button', { name: /create staff account/i }).click();

    // Something on the screen says what is wrong — the field's own message or
    // the banner. Either is a field-level answer about the phone number; what
    // Phase 1 found on the capital screen was neither.
    await expect(
      page.locator('main').getByText(/phone/i).filter({ visible: true }).first(),
      'the form must say which answer it objects to',
    ).toBeVisible();

    // And the other four answers are still there. This is the whole of the
    // correction: a refusal costs a correction, not a re-entry.
    await expect(page.locator('input[name="fullName"]')).toHaveValue(name);
    await expect(page.locator('input[name="email"]')).toHaveValue(
      'retention@example.invalid',
    );
    await expect(page.locator('input[name="temporaryPassword"]')).toHaveValue(
      'a-long-enough-pass-1',
    );
    await expect(
      page.locator('select[name="roleKey"]'),
      'the role chosen must survive the refusal — a select is what React resets first',
    ).toHaveValue(chosenRole);

    await evidence(page, 'p2-13f-staff-form-keeps-its-answers');

    // Nothing was written. A retention test that created an account would be
    // leaving a staff member behind on every run.
    const created = await queryHarness<{ id: string }>(
      `select id from public.profiles where full_name = $1`,
      [name],
    );
    expect(created, 'a refused submission must create nothing').toHaveLength(0);
  });

  /**
   * §2.14: the capital registration hotfix remains functional.
   *
   * The hotfix's own browser coverage lives in `finance-capital.write.spec.ts`;
   * what is asserted here is the part Phase 2 could have broken — that the
   * screen still opens, still renders its form, and that the field-level
   * validation the hotfix added still marks the field and keeps the figures.
   */
  test('P2-14b — capital registration still opens and still marks its fields', async ({
    page,
  }) => {
    // On `/finance/capital`, not `/finance/capital/new`. There is no page at
    // the latter; the recording form is part of the register screen itself.
    // A `ROUTES.newCapitalFunding` constant used to name that path and was
    // removed in Phase 9, having never been referenced by the application.
    const response = await page.goto('/finance/capital');
    expect(response?.status()).toBe(200);
    await expectNoErrorBoundary(page);

    const form = page.locator('form').filter({ visible: true }).first();
    await expect(form).toBeVisible();
    await evidence(page, 'p2-14b-capital-registration-opens');

    // Submit it short of one answer and read what comes back.
    const amount = page
      .getByLabel(/amount/i)
      .filter({ visible: true })
      .first();
    await amount.fill('250000');

    const submit = page
      .getByRole('button', { name: /record|register|save/i })
      .filter({ visible: true })
      .first();
    await submit.click();
    await page.waitForTimeout(1500);

    // Still on the form, with the figure still in it. This is the hotfix's
    // actual defect — the form used to clear itself — asserted again so that
    // Phase 2 cannot quietly undo it.
    await expect(page).toHaveURL(/\/finance\/capital/);
    await expect(amount).toHaveValue('250000');
    await evidence(page, 'p2-14b-capital-validation-keeps-answers');
  });
});

// ===========================================================================
test.describe('as an ordinary client', () => {
  test.use({ storageState: stateFile('borrower') });

  /** §2.11. A customer is not staff, and the registration screens are staff's. */
  test('P2-11 — cannot reach the staff registration screens', async ({ page }) => {
    for (const path of [
      '/clients/new',
      '/guarantors/new',
      '/membership/enrol',
      '/clients',
      '/guarantors',
      '/loans/new',
    ]) {
      await page.goto(path);
      expect(page.url(), `${path} must not open to a customer`).not.toContain(path);
      await expectNoErrorBoundary(page);
    }

    await page.goto('/clients/new');
    await evidence(page, 'p2-11-customer-refused-staff-screens');
  });

  /**
   * §2.12, and the one assertion in this file that is about RLS rather than
   * about a capability.
   *
   * A customer holds `clients:view_own`, not `clients:view`, so the route guard
   * is not what stops them — the row rule is. Which means the test has to ask
   * for a real other customer by id, not for a screen.
   */
  test('P2-12 — cannot read another customer’s record', async ({ page }) => {
    // The other customer is read out of the database rather than named here,
    // because the thing that must not appear is *their* name and a hard-coded
    // one would drift from the seed. The first version of this test matched a
    // name fragment the signed-in borrower happens to share, and so failed on
    // their own portal — which is why it is asked this way.
    const other = await queryHarnessOne<{ id: string; full_name: string }>(
      `select id, full_name from public.clients where id = $1`,
      [fixtures.clients.current],
    );

    await page.goto(`/clients/${other.id}`);
    await expectNoErrorBoundary(page);

    // Not the page, and not the person.
    expect(
      page.url(),
      'a customer must not open another customer’s record',
    ).not.toContain(`/clients/${other.id}`);
    await expect(page.getByText(other.full_name, { exact: true })).toHaveCount(0);

    await evidence(page, 'p2-12-customer-cannot-read-another-record');
  });

  test('P2-11b — the portal is what a customer gets, and it works', async ({ page }) => {
    const response = await page.goto('/portal');
    expect(response?.status()).toBe(200);
    await expectNoErrorBoundary(page);
    await evidence(page, 'p2-11b-customer-portal');
  });
});

/**
 * A loan that is still a draft.
 *
 * `fixtures.loans.draft` is the seeded one and is normally the answer. It is
 * not assumed to be, because a draft is the one seeded row that another spec
 * can legitimately consume: abandoning a draft is itself a Phase 2 capability,
 * and `phase2-secretary-registration.write.spec.ts` exercises it. That spec now
 * creates its own application through the form rather than taking the newest
 * draft — which is the real fix — but a capability test should not rest on
 * another file keeping a promise about shared state. So the fixture is
 * preferred and verified, and any other draft is accepted.
 *
 * What is deliberately *not* done here is creating a draft with SQL to make the
 * test self-sufficient. Inserting a loan row bypasses the lifecycle triggers
 * that decide what a draft is, and a fixture that fakes the state under
 * examination proves nothing. If no draft exists at all the seed is wrong, and
 * the failure says so.
 */
async function aDraftLoan(): Promise<string> {
  const row = await queryHarnessOne<{ id: string }>(
    `select id from public.loans
      where status = 'draft'
      order by (id = $1) desc, created_at desc
      limit 1`,
    [fixtures.loans.draft],
  );

  return row.id;
}

/**
 * A loan application that is waiting for a decision.
 *
 * `fixtures.loans.pending` is deliberately not used. `loan-lifecycle.write.spec.ts`
 * runs earlier in the suite and withdraws it — correctly, because withdrawing a
 * submitted application is what that spec is for. Reading a fixture another
 * spec is entitled to spend is why the first draft of this file passed when run
 * alone and failed when run with the rest of the suite.
 *
 * So one is found if the suite has left one, and otherwise one is made the way
 * the business makes one: the new-application form, then the submit button on
 * the loan page. The officer needs `loans:create` and `loans:submit`, and
 * neither operation moves money or consumes a seeded loan.
 *
 * The same filling as `phase2-secretary-registration.write.spec.ts` P2-07, and
 * for the same reason: a browser test that depends on shared state it did not
 * create is a test that reports the suite's history rather than the product.
 */
async function aPendingApplication(page: Page): Promise<string> {
  const waiting = await queryHarness<{ id: string }>(
    `select id from public.loans
      where status = 'pending_approval'
      order by created_at desc
      limit 1`,
  );

  const found = waiting[0]?.id;
  if (found !== undefined) return found;

  // With a guarantor registered on the profile, because F5 refuses a
  // submission that would produce an application nobody can approve. A
  // borrower with nobody behind them cannot be submitted at all now, which is
  // the point of that rule and not something for this file to work around.
  const client = await queryHarnessOne<{ id: string }>(
    `select c.id from public.clients c
      where c.status = 'active'
        and exists (
          select 1 from public.client_guarantors cg
           where cg.client_id = c.id and cg.active)
        and not exists (
          select 1 from public.loans l
           where l.client_id = c.id
             and l.status in ('draft','pending_approval','approved','active'))
      order by c.created_at desc
      limit 1`,
  );

  const when = await queryHarnessOne<{ on: string }>(
    `select (public.business_date() + 7)::text as on`,
  );

  await page.goto('/loans/new');
  await expectNoErrorBoundary(page);
  await page.selectOption('select[name="clientId"]', client.id);
  await page.locator('input[name="principalAmount"]').fill('400000');
  await page.locator('input[name="proposedDisbursementDate"]').fill(when.on);
  await page.getByRole('button', { name: /^save draft$/i }).click();

  let draftId = '';
  await expect
    .poll(
      async () => {
        const rows = await queryHarness<{ id: string }>(
          `select id from public.loans
            where client_id = $1 and status = 'draft'
            order by created_at desc
            limit 1`,
          [client.id],
        );
        draftId = rows[0]?.id ?? '';
        return draftId;
      },
      { timeout: 25_000, message: 'the new application never became a draft' },
    )
    .not.toBe('');

  // The database commit precedes the streamed action result that tells the
  // browser to open the workbench. Preserve the exact redirect assertion.
  await expect(page).toHaveURL((url) => url.pathname === `/loans/${draftId}`, {
    timeout: 25_000,
  });
  await expect(
    page.getByRole('heading', { name: 'Proposed loan terms', exact: true }),
  ).toBeVisible();

  // What the counter does on the application screen before it presses
  // submit. Driven here rather than through the guarantor panel because this
  // file is about who may approve, and `guarantor-recovery.write.spec.ts`
  // already drives that panel.
  const attached = await attachClientGuarantors(draftId, client.id);
  expect(attached, 'the borrower chosen had no guarantor to attach').toBeGreaterThan(0);

  // And the document the product asks for, for the same reason and in the same
  // spirit: this file is about who may approve, so the requirements that are
  // not about that are satisfied here rather than driven through their screens.
  await fileSupportingDocument(draftId);

  await page.goto(`/loans/${draftId}`);
  await page.getByRole('button', { name: /^submit for approval$/i }).click();

  await expect
    .poll(
      async () => {
        const rows = await queryHarness<{ status: string }>(
          `select status from public.loans where id = $1`,
          [draftId],
        );
        return rows[0]?.status ?? '';
      },
      { timeout: 25_000, message: 'the draft was never submitted for approval' },
    )
    .toBe('pending_approval');

  return draftId;
}

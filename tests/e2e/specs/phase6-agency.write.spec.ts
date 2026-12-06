import type { Browser, Page } from '@playwright/test';

import {
  expect,
  expectNoErrorBoundary,
  queryHarness,
  queryHarnessOne,
  stateFile,
  test,
} from './fixtures';
import { evidence } from './evidence';

/**
 * Phase 6 — the write half of the thirty-five acceptance scenarios.
 *
 * ## What these prove, and why they are browser tests
 *
 * §6.2 is the deadlock: `agency:providers` and `agency:provider_approval`
 * were both granted to `owner_admin` alone, and the approval functions refuse
 * the registrant (SQLSTATE `SD001`). In a company with one Owner there was no
 * sequence of actions by any combination of existing staff that resulted in a
 * live provider. Decision D4 grants the Manager a capability of exactly the
 * decision's width — `agency:provider_registration`, not `agency:providers`,
 * because the audit found twelve functions behind the latter including the
 * unbounded transaction ceiling — and leaves approval with the Owner.
 *
 * Decision C is the other half: an authorized user must be able to configure
 * and revise provider terms without developer intervention, preserving
 * historical transaction terms.
 *
 * The client's §6 is explicit that neither may be claimed from SQL: "Do not
 * claim PASS based only on direct SQL or RPC tests." So each scenario below
 * drives the real form in a real browser, as a real Manager or Owner, against
 * the production build and the real database authorization layer. SQL appears
 * here only to *read back* what the form did, and to set up a fixture the
 * screen cannot create.
 *
 * ## Why these run on desktop alone
 *
 * They register providers and approve terms, which is global state: a live
 * provider is read by the readiness gate and by the posting engine. Running
 * them at three widths would register each provider three times. The three
 * widths are covered by `phase6-agency.spec.ts`, which writes nothing.
 */

async function asRole(browser: Browser, who: 'owner' | 'manager' | 'secretary') {
  const context = await browser.newContext({ storageState: stateFile(who) });
  return { context, page: await context.newPage() };
}

/** Run `body` as `who`, always closing the context. */
async function signedIn<T>(
  browser: Browser,
  who: 'owner' | 'manager' | 'secretary',
  body: (page: Page) => Promise<T>,
): Promise<T> {
  const session = await asRole(browser, who);
  try {
    return await body(session.page);
  } finally {
    await session.context.close();
  }
}

/**
 * A provider code nothing else will collide with.
 *
 * Upper case, letters digits and underscores: that is the column's own CHECK,
 * and a code that fails it would fail validation rather than the control
 * being tested.
 */
const uniqueCode = (prefix: string): string =>
  `${prefix}${Math.random()
    .toString(36)
    .slice(2, 8)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, 'X')}`;

/** Select an option by its visible label, inside one form. */
async function chooseByLabel(
  form: ReturnType<Page['locator']>,
  label: RegExp,
  optionText: string | RegExp,
): Promise<void> {
  // Labels are matched on their start: this application marks a required
  // field in the label itself — "Short code (required)" — so the accessible
  // name is not the words the form designer wrote.
  const select = form.getByLabel(label);
  const value = await select
    .locator('option')
    .filter({ hasText: optionText })
    .first()
    .getAttribute('value');
  expect(value, `no option matching ${String(optionText)}`).not.toBeNull();
  await select.selectOption(value ?? '');
}

/** The registration form on the Register screen. */
function registerForm(page: Page) {
  return page
    .locator('form')
    .filter({ has: page.getByLabel(/^Short code/i) })
    .first();
}

/** The Decision C revision form. */
function reviseForm(page: Page) {
  return page
    .locator('form')
    .filter({ has: page.getByLabel(/^Provider whose terms to revise/i) })
    .first();
}

/**
 * What a form said after it was submitted.
 *
 * `provisioning-forms.tsx` renders the alert as the form's *sibling* inside
 * the card, above it, rather than inside the form — so that a refusal is read
 * before the fields it is about rather than after them. These therefore look
 * one level up from the form, and never inside it.
 *
 * `Alert` gives a refusal `role="alert"` and a success `role="status"`, which
 * is how a submission's answer is told from the card's own prose: matching on
 * words would match the standing explanation each panel carries and pass
 * without the action having run at all. That is not hypothetical — it is what
 * reported the revision form as working while it silently submitted nothing.
 *
 * Only the refusal is read this way. Several of these panels carry a standing
 * `tone="warning"` note, which is also `role="alert"`, so a refusal is always
 * read together with something only the database could have said. A success
 * is read from the register instead: see `expectRateOnScreen`.
 */
function refusalFor(form: ReturnType<Page['locator']>) {
  return form.locator('xpath=..').getByRole('alert');
}

/** The provider's row in the register below the forms. */
function registerRow(page: Page, code: string) {
  return page.getByRole('row').filter({ hasText: code });
}

/**
 * The register, showing the rate a form just proposed.
 *
 * This is the success signal for a revision, and a stronger one than any
 * alert: the words come from the row the action wrote, re-read from the
 * database on the revalidation the action triggered. `provider-provisioning`
 * renders basis points as a percentage to two places.
 */
async function expectRateOnScreen(page: Page, code: string, bps: number): Promise<void> {
  await expect(registerRow(page, code)).toContainText(
    `${(bps / 100).toFixed(2)}% of the amount`,
  );
}

/** The Owner's approval form. */
function approveForm(page: Page) {
  return page
    .locator('form')
    .filter({ has: page.getByLabel(/^Provider whose terms to approve/i) })
    .first();
}

/**
 * Register a provider through the form, as the given role, and return its row.
 *
 * This is the scenario D4 exists for, so it is a helper rather than a single
 * test: several of the cases below need a provider that a Manager registered,
 * and reaching that state any other way would be setting up the fixture the
 * decision is about.
 */
async function registerThroughTheForm(
  page: Page,
  options: { readonly module: 'banking' | 'mobile_money'; readonly rateBps: string },
): Promise<{ readonly id: string; readonly code: string }> {
  const code = uniqueCode('P6');

  await page.goto(`/agency/providers?module=${options.module}`);
  await expectNoErrorBoundary(page);

  const form = registerForm(page);
  await form.getByLabel(/^Short code/i).fill(code);
  await form.getByLabel(/^Name/i).fill(`Phase 6 ${code}`);
  await chooseByLabel(
    form,
    /^Category/i,
    options.module === 'mobile_money' ? /mobile money/i : /agent banking/i,
  );
  await chooseByLabel(form, /^Where the money sits/i, /float/i);
  await chooseByLabel(form, /^Commission is recognised/i, /deferred|when|settle/i);
  await chooseByLabel(form, /^And it is computed/i, /configured|our own|here/i);
  await form.getByLabel(/^Rate/i).fill(options.rateBps);
  await form.getByLabel(/^Agreement reference/i).fill(`${code}-AGR-1`);

  await form.getByRole('button', { name: /^register provider$/i }).click();

  // Wait for the screen, then read the database — in that order, and not the
  // other way around. The form is a server action: it posts, writes, and
  // revalidates this page, which takes a couple of seconds against a real
  // build and a real PostgREST. A test that queried straight after the click
  // would be racing its own submission, and would report "the form did not
  // register the provider" for a form that registers it reliably.
  //
  // What it waits for is the provider's code in the register below the form,
  // which is the screen saying the row exists. The success alert alone would
  // not do: it is the action's own word, and this is the page's.
  await expect(page.getByText(code, { exact: false }).first()).toBeVisible();

  // The row the form created, read back from the register.
  const row = await queryHarnessOne<{ id: string }>(
    `select id::text as id from public.agency_service_providers where code = $1`,
    [code],
  );
  return { id: row.id, code };
}

// ===========================================================================
// §6.2 / D4 — the deadlock, broken through the forms
// ===========================================================================

test.describe('§6.2 — the provider activation deadlock', () => {
  test('[P6-W1] a Manager registers a provider through the form', async ({ browser }) => {
    const registered = await signedIn(browser, 'manager', async (page) => {
      const result = await registerThroughTheForm(page, {
        module: 'banking',
        rateBps: '300',
      });
      // The form says so, rather than the test reading the database and
      // claiming the screen worked.
      await expect(page.getByText(new RegExp(result.code, 'i')).first()).toBeVisible();
      await evidence(page, 'p6-w1-manager-registers', 'phase-6');
      return result;
    });

    const row = await queryHarnessOne<{
      provisional: boolean;
      active: boolean;
      rate: string | null;
      registrar_role: string;
    }>(
      `select p.is_provisional as provisional,
              p.is_active as active,
              p.commission_rate_bps::text as rate,
              coalesce((select r.role_key from public.user_roles r
                         where r.profile_id = p.registered_by limit 1), 'none')
                as registrar_role
         from public.agency_service_providers p where p.id = $1`,
      [registered.id],
    );

    // Provisional and inactive: registration proposes, it does not activate.
    // That is the whole reason the Manager may do it.
    expect(row.provisional).toBe(true);
    expect(row.active).toBe(false);
    expect(Number(row.rate)).toBe(300);
    expect(row.registrar_role).toBe('manager');
  });

  test('[P6-W2] a Manager revises the terms they proposed (Decision C)', async ({
    browser,
  }) => {
    const registered = await signedIn(browser, 'manager', async (page) => {
      const result = await registerThroughTheForm(page, {
        module: 'banking',
        rateBps: '300',
      });

      // Decision C, through the form and with no developer involved.
      await page.goto('/agency/providers?module=banking');
      const form = reviseForm(page);
      await chooseByLabel(
        form,
        /^Provider whose terms to revise/i,
        new RegExp(result.code),
      );
      await form.getByLabel(/^Rate/i).fill('30');
      await form.getByLabel(/^Agreement reference/i).fill(`${result.code}-AGR-2`);
      await form.getByRole('button', { name: /^revise proposed terms$/i }).click();

      await expectRateOnScreen(page, result.code, 30);
      await evidence(page, 'p6-w2-manager-revises', 'phase-6');
      return result;
    });

    const row = await queryHarnessOne<{ rate: string; reference: string | null }>(
      `select commission_rate_bps::text as rate, terms_reference as reference
         from public.agency_service_providers where id = $1`,
      [registered.id],
    );
    expect(Number(row.rate)).toBe(30);
    expect(row.reference).toContain('AGR-2');
  });

  test('[P6-W3] the Owner approves what the Manager registered', async ({ browser }) => {
    // The sequence that was impossible before D4: one person proposes,
    // another approves, and neither is the other.
    const registered = await signedIn(browser, 'manager', async (page) =>
      registerThroughTheForm(page, { module: 'banking', rateBps: '250' }),
    );

    await signedIn(browser, 'owner', async (page) => {
      await page.goto('/agency/providers?module=banking');
      const form = approveForm(page);
      await chooseByLabel(
        form,
        /^Provider whose terms to approve/i,
        new RegExp(registered.code),
      );
      await form.getByLabel(/^Agreement reference/i).fill(`${registered.code}-AGR-1`);
      await form
        .getByLabel(/^What you checked/i)
        .fill('the signed agreement and the rate it carries');
      await form.getByRole('button', { name: /^approve terms$/i }).click();

      // The approval panel carries no standing `role="status"`, so a status
      // here is the action's own answer — and the row says so too.
      await expect(form.locator('xpath=..').getByRole('status')).toBeVisible();
      await expect(registerRow(page, registered.code)).not.toContainText(/provisional/i);
      await evidence(page, 'p6-w3-owner-approves', 'phase-6');
    });

    const row = await queryHarnessOne<{
      provisional: boolean;
      same_person: boolean;
      approver_role: string;
    }>(
      `select p.is_provisional as provisional,
              (p.registered_by = p.terms_approved_by) as same_person,
              coalesce((select r.role_key from public.user_roles r
                         where r.profile_id = p.terms_approved_by limit 1), 'none')
                as approver_role
         from public.agency_service_providers p where p.id = $1`,
      [registered.id],
    );

    // Confirmed, and by somebody other than the registrant — which is the
    // separation of duties the deadlock was protecting at the cost of making
    // the business unworkable.
    expect(row.provisional).toBe(false);
    expect(row.same_person).toBe(false);
    expect(row.approver_role).toBe('owner_admin');
  });

  test('[P6-W4] a Manager is refused approval, on the screen', async ({ browser }) => {
    const registered = await signedIn(browser, 'manager', async (page) =>
      registerThroughTheForm(page, { module: 'banking', rateBps: '275' }),
    );

    await signedIn(browser, 'manager', async (page) => {
      await page.goto('/agency/providers?module=banking');
      // The approval card is not theirs, so it is not on the screen at all —
      // offering a control the database would refuse is the defect this
      // phase is correcting elsewhere.
      await expect(
        page.getByRole('heading', { name: /approve a provider’s commercial terms/i }),
      ).toHaveCount(0);
      await expect(
        page.getByRole('heading', { name: /make a provider live/i }),
      ).toHaveCount(0);
    });

    // And it is the database that holds the line, not the screen: the row is
    // still provisional and nothing approved it.
    const row = await queryHarnessOne<{ provisional: boolean; approver: string | null }>(
      `select is_provisional as provisional, terms_approved_by::text as approver
         from public.agency_service_providers where id = $1`,
      [registered.id],
    );
    expect(row.provisional).toBe(true);
    expect(row.approver).toBeNull();
  });

  test('[P6-W5] an Owner cannot approve their own registration (SD001)', async ({
    browser,
  }) => {
    // The control D4 had to preserve. The Owner registers, then tries to
    // approve, and the database refuses with its own sentence — which the
    // screen passes through rather than replacing with a generic banner.
    const registered = await signedIn(browser, 'owner', async (page) =>
      registerThroughTheForm(page, { module: 'banking', rateBps: '225' }),
    );

    await signedIn(browser, 'owner', async (page) => {
      await page.goto('/agency/providers?module=banking');
      const form = approveForm(page);
      await chooseByLabel(
        form,
        /^Provider whose terms to approve/i,
        new RegExp(registered.code),
      );
      await form.getByLabel(/^Agreement reference/i).fill(`${registered.code}-AGR-1`);
      await form
        .getByLabel(/^What you checked/i)
        .fill('attempting to approve my own registration');
      await form.getByRole('button', { name: /^approve terms$/i }).click();

      /*
        A refusal, which `Alert` renders with role="alert".

        What it says is this application's own sentence for SQLSTATE SD001 —
        `SeparationOfDutiesError.USER_MESSAGE`, which `mapDatabaseError`
        substitutes for the database's wording so that every separation-of-
        duties refusal in the product reads the same. The database's own
        message names the provider; the screen deliberately does not.

        It is filtered to that sentence because the panel carries a standing
        warning saying much the same thing in general terms — "You cannot
        approve a provider you registered" — and a test that read the standing
        warning would pass whether or not the submission was refused, or made.
      */
      const refusal = refusalFor(form).filter({
        hasText: /different authorized officer must complete this action/i,
      });
      await expect(refusal).toBeVisible();
      await expect(refusal).toContainText(/cannot approve or verify your own work/i);
      await evidence(page, 'p6-w5-sd001', 'phase-6');
    });

    const row = await queryHarnessOne<{ provisional: boolean }>(
      `select is_provisional as provisional
         from public.agency_service_providers where id = $1`,
      [registered.id],
    );
    expect(row.provisional).toBe(true);
  });

  test('[P6-W6] a confirmed provider’s terms can no longer be revised', async ({
    browser,
  }) => {
    // Decision C's limit, and what protects historical terms: a revision is
    // a correction to a *proposal*. Once the Owner has approved, the agreed
    // rate is the agreement, and changing it is a new approval rather than an
    // edit.
    const confirmed = await queryHarness<{ code: string }>(
      `select code from public.agency_service_providers
        where not is_provisional and is_active limit 1`,
    );
    expect(confirmed.length, 'the seed has no confirmed provider').toBeGreaterThan(0);

    await signedIn(browser, 'manager', async (page) => {
      await page.goto('/agency/providers?module=banking');
      const select = reviseForm(page).getByLabel(/^Provider whose terms to revise/i);
      const offered = await select
        .locator('option')
        .evaluateAll((nodes) =>
          nodes.map((node) => (node as HTMLOptionElement).textContent ?? ''),
        );

      for (const row of confirmed) {
        expect(
          offered.some((label) => label.includes(row.code)),
          `${row.code} is confirmed and was offered for revision`,
        ).toBe(false);
      }
    });
  });
});

// ===========================================================================
// Decision C — the revision form itself
// ===========================================================================

test.describe('Decision C — revising proposed terms', () => {
  test('[P6-W7] leaving a choice alone does not change it', async ({ browser }) => {
    // The failure this prevents: a form whose selects default to their first
    // option silently rewrites the commission model every time somebody
    // corrects a rate. Both selects therefore carry "Leave as it is" first.
    const registered = await signedIn(browser, 'manager', async (page) => {
      const result = await registerThroughTheForm(page, {
        module: 'mobile_money',
        rateBps: '150',
      });

      await page.goto('/agency/providers?module=mobile_money');
      const form = reviseForm(page);

      for (const label of [/^Commission is recognised/i, /^And it is computed/i]) {
        const first = await form
          .getByLabel(label)
          .locator('option')
          .first()
          .textContent();
        expect(first ?? '', String(label)).toMatch(/leave as it is/i);
      }

      await chooseByLabel(
        form,
        /^Provider whose terms to revise/i,
        new RegExp(result.code),
      );
      await form.getByLabel(/^Rate/i).fill('99');
      await form.getByLabel(/^Agreement reference/i).fill(`${result.code}-AGR-3`);
      await form.getByRole('button', { name: /^revise proposed terms$/i }).click();
      await expectRateOnScreen(page, result.code, 99);

      return result;
    });

    const row = await queryHarnessOne<{ model: string; source: string; rate: string }>(
      `select commission_model as model, commission_source as source,
              commission_rate_bps::text as rate
         from public.agency_service_providers where id = $1`,
      [registered.id],
    );
    expect(Number(row.rate)).toBe(99);
    // Untouched, because the form was left alone on both.
    expect(row.model).toBe('deferred');
    expect(row.source).toBe('configured');
  });

  test('[P6-W8] a refused revision keeps what was typed and changes nothing', async ({
    browser,
  }) => {
    const registered = await signedIn(browser, 'manager', async (page) => {
      const result = await registerThroughTheForm(page, {
        module: 'banking',
        rateBps: '120',
      });

      await page.goto('/agency/providers?module=banking');
      const form = reviseForm(page);
      await chooseByLabel(
        form,
        /^Provider whose terms to revise/i,
        new RegExp(result.code),
      );

      // A rate the database will not accept. The screen must say which field
      // and why — F15 is the generic "check the highlighted fields" banner —
      // and must not clear what was typed, because a cleared form after a
      // refusal is how a correction gets typed twice.
      await form.getByLabel(/^Rate/i).fill('999999');
      await form.getByLabel(/^Agreement reference/i).fill(`${result.code}-AGR-BAD`);
      await form.getByRole('button', { name: /^revise proposed terms$/i }).click();

      // The refusal first — otherwise the value assertion below is true
      // before the submission has even been answered — then the field, which
      // still holds what was typed.
      const refusal = refusalFor(form).first();
      await expect(refusal).toBeVisible();
      await expect(refusal).not.toHaveText(/check the highlighted/i);
      await expect(form.getByLabel(/^Rate/i)).toHaveValue('999999');
      await evidence(page, 'p6-w8-refused-revision', 'phase-6');
      return result;
    });

    const row = await queryHarnessOne<{ rate: string }>(
      `select commission_rate_bps::text as rate
         from public.agency_service_providers where id = $1`,
      [registered.id],
    );
    expect(Number(row.rate), 'a refused revision changed the stored rate').toBe(120);
  });

  test('[P6-W9] a revision never changes commission already earned', async ({
    browser,
  }) => {
    /*
      The requirement behind "preserve historical financial terms".

      `agency_transactions` snapshots `commission_rate_bps_applied` and
      `commission_fixed_applied` at posting, so what a transaction earned is a
      fact about that transaction and not a lookup through the provider. This
      asserts the property that makes revising terms safe at all: every posted
      transaction still carries the rate it was posted at, whatever the
      provider's current rate is.
    */
    const before = await queryHarness<{ id: string; applied: string | null }>(
      `select t.id::text as id, t.commission_rate_bps_applied::text as applied
         from public.agency_transactions t
        where t.status = 'posted' and t.commission_rate_bps_applied is not null
        order by t.created_at limit 20`,
    );
    expect(
      before.length,
      'no posted transaction carries an applied rate',
    ).toBeGreaterThan(0);

    const registered = await signedIn(browser, 'manager', async (page) => {
      const result = await registerThroughTheForm(page, {
        module: 'mobile_money',
        rateBps: '500',
      });
      await page.goto('/agency/providers?module=mobile_money');
      const form = reviseForm(page);
      await chooseByLabel(
        form,
        /^Provider whose terms to revise/i,
        new RegExp(result.code),
      );
      await form.getByLabel(/^Rate/i).fill('1');
      await form.getByLabel(/^Agreement reference/i).fill(`${result.code}-AGR-4`);
      await form.getByRole('button', { name: /^revise proposed terms$/i }).click();
      await expectRateOnScreen(page, result.code, 1);
      return result;
    });
    expect(registered.code).toMatch(/^P6/);

    const after = await queryHarness<{ id: string; applied: string | null }>(
      `select t.id::text as id, t.commission_rate_bps_applied::text as applied
         from public.agency_transactions t
        where t.id = any($1::uuid[])`,
      [before.map((row) => row.id)],
    );

    const was = new Map(before.map((row) => [row.id, row.applied]));
    for (const row of after) {
      expect(row.applied, `transaction ${row.id} had its earned rate rewritten`).toBe(
        was.get(row.id),
      );
    }
  });
});

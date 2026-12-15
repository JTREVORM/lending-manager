import type { Browser, Page } from '@playwright/test';

import {
  expect,
  expectNoErrorBoundary,
  fixtures,
  queryHarness,
  queryHarnessOne,
  resetRateLimits,
  stateFile,
  test,
} from './fixtures';
import { evidence } from './evidence';

/**
 * The configuration budget, cleared before each scenario.
 *
 * `agency.configure` allows twenty configuration changes in five minutes per
 * signed-in officer — a control, asserted by the limiter's own spec, and the
 * right number for an Owner who registers a partner now and another next
 * week. These scenarios compress that week into ninety seconds: one chain
 * registers a category, a provider, two services, an account, approves the
 * terms and the facility, brings it live, sets a threshold, renames it and
 * retires a service, and the next chain starts immediately. The twenty-first
 * act was refused with "Too many configuration changes", which is the
 * limiter working.
 *
 * So the counter is cleared between scenarios, which is the harness standing
 * in for the five minutes a real Owner would have spent reading. Nothing in
 * the product is relaxed: the limit is unchanged, `tests/db/rate-limits` and
 * `security.spec.ts` still assert that it trips, and `resetRateLimits` exists
 * for exactly this and is used the same way by four other spec files.
 */
test.beforeEach(async () => {
  await resetRateLimits();
});

/**
 * Phase 7 — the write half of the thirty-two acceptance scenarios.
 *
 * ## What these prove, and why they are browser tests
 *
 * §1 of the authorization: the Owner must be able to configure providers,
 * categories, services, payment methods and cash accounts *"without developer
 * intervention or per-provider migrations"*, and *"I do not want provider
 * names permanently hardcoded into the system."*
 *
 * F16 and F17 replaced the CHECK constraints that made that impossible with
 * three registries, and `tests/db/` asserts what the database now refuses.
 * But §11 is explicit that the database is not the evidence it asks for:
 * *"Do not substitute direct SQL or RPC calls for browser acceptance."* A
 * registry the Owner cannot reach through a screen has not met §1, however
 * well-constrained it is.
 *
 * So every scenario below drives the real form in a real browser, as the real
 * role, against the production build and the real authorization layer. SQL
 * appears only to *read back* what the form did — which is the part a browser
 * cannot see, and the part that matters in a financial system: that one
 * journal was written, that it balances, and that nothing already posted
 * moved.
 *
 * ## The names used here
 *
 * Every code and name these tests register is generated, and deliberately
 * nothing the business uses: a scenario that registered "MTN" would pass
 * against a system that still had MTN compiled into it. The point of §1 is
 * that a name the developers have never seen works, so these use names the
 * developers have never seen.
 *
 * ## Why these run on desktop alone
 *
 * They register channels and post payments, which is global state: a
 * registered channel appears on every payment form at once, and a posted
 * payment moves the ledger. Running them at three widths would register each
 * channel three times and post each payment three times. The three widths are
 * covered by `phase7-registries.spec.ts`, which writes nothing.
 */

async function signedIn<T>(
  browser: Browser,
  who: 'owner' | 'manager' | 'secretary',
  body: (page: Page) => Promise<T>,
): Promise<T> {
  const context = await browser.newContext({ storageState: stateFile(who) });
  try {
    return await body(await context.newPage());
  } finally {
    await context.close();
  }
}

/**
 * A registry code nothing else will collide with.
 *
 * Lower case, starting with a letter: that is `registryCodeSchema`'s own
 * shape, so a code that failed it would be testing the validator rather than
 * the registry. Short, because the column is 32 characters and the screen
 * shows the code beside the name.
 */
const uniqueCode = (prefix: string): string =>
  `${prefix}_${Math.random()
    .toString(36)
    .slice(2, 8)
    .replace(/[^a-z0-9]/g, 'x')}`;

/** The form on the register screen whose submit button says this. */
function formWithButton(page: Page, button: RegExp) {
  return page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: button }) })
    .first();
}

/**
 * Submit a form and wait for the action to answer.
 *
 * Server actions post, write and revalidate the page, which against a real
 * build and a real PostgREST takes a second or two. Every assertion below
 * waits on something the *page* says afterwards rather than on the click, so
 * none of them is racing its own submission.
 */
async function submit(page: Page, button: RegExp, says: RegExp): Promise<void> {
  await formWithButton(page, button).getByRole('button', { name: button }).click();
  await expect(page.getByText(says)).toBeVisible({ timeout: 20_000 });
}

/** Choose an option by its visible text, inside one form. */
async function choose(
  form: ReturnType<Page['locator']>,
  label: RegExp,
  option: RegExp,
): Promise<void> {
  const select = form.getByLabel(label);
  const value = await select
    .locator('option')
    .filter({ hasText: option })
    .first()
    .getAttribute('value');
  expect(value, `no option matching ${String(option)}`).not.toBeNull();
  await select.selectOption(value ?? '');
}

/**
 * Register a payment method through the screen, as the Owner.
 *
 * The helper several scenarios need: §11.15, §11.16, §11.19, §11.20 and
 * §11.21 each begin from a method that did not exist when the application was
 * built, and reaching that state any other way would be setting up by hand
 * the very thing §1 asks the screen to do.
 */
async function registerChannel(
  page: Page,
  options: {
    readonly name: string;
    readonly settlesInto: RegExp;
    readonly reference: boolean;
  },
): Promise<{ readonly code: string; readonly name: string }> {
  const code = uniqueCode('p7');
  // The code is in the name as well, and that is not decoration: a method is
  // chosen on the payment form by its *name*, so two runs of this spec that
  // both registered "Postbank Counter Deposit" would leave two tiles reading
  // the same words and the click would be ambiguous. This is a throwaway
  // stack, but it is not a fresh one on every run.
  const name = `${options.name} ${code}`;

  await page.goto('/settings/payments');
  await expectNoErrorBoundary(page);

  const form = formWithButton(page, /^register the method$/i);
  await form.getByLabel(/^Code\*/i).fill(code);
  await form.getByLabel(/^Name\*/i).fill(name);
  await choose(form, /^Settles into\*/i, options.settlesInto);
  // Set explicitly either way. The box arrives ticked — requiring a reference
  // is the safe default for a method nobody has described yet — so a test that
  // only ever *checked* it would register every method the same way and then
  // report the form as broken when the reference field appeared.
  const reference = form.getByLabel(/must enter a transaction reference/i);
  await reference.setChecked(options.reference);
  await form.getByLabel(/^Because\*/i).fill('Phase 7 acceptance scenario.');

  await submit(page, /^register the method$/i, /Payment channel registered/i);
  return { code, name };
}

/**
 * The smallest payment this loan will take, as the form states it.
 *
 * The same reasoning as `payment.write.spec.ts`: the minimum depends on the
 * loan and on what has already been paid against it, so a figure typed into a
 * test would be asserting against the seeded schedule. It matters more here
 * than there, because `Continue` is disabled for an amount below the minimum
 * — which looks exactly like a reference rule failing, and sent the first run
 * of these scenarios chasing the wrong defect.
 */
async function statedMinimum(page: Page): Promise<string> {
  const hint = page.getByText(/At least UGX/);
  await expect(hint).toBeVisible();

  const text = (await hint.textContent()) ?? '';
  const minimum = /At least UGX\s*([\d,]+)/.exec(text)?.[1];
  if (minimum === undefined) {
    throw new Error(`Could not read the minimum payment from "${text}".`);
  }
  return minimum.replace(/,/g, '');
}

/**
 * Record a loan repayment through the form, choosing a method by its name.
 *
 * Shared by the three scenarios that need a posted payment through a method
 * the Owner has just registered: §11.15 needs one to exist, §11.20 needs one
 * to survive a rename, §11.21 needs one to survive a retirement.
 */
async function recordRepayment(page: Page, method: string): Promise<string> {
  await page.goto(`/payments/new?loanId=${fixtures.loans.current}`);
  await expectNoErrorBoundary(page);

  await page.getByText(method, { exact: true }).click();
  await page.getByLabel('Amount received').fill(await statedMinimum(page));

  await page.getByRole('button', { name: /^continue$/i }).click();
  await expect(page.getByText('Confirm this payment')).toBeVisible();
  await page.getByRole('button', { name: /^record /i }).click();
  await page.waitForURL(/\/payments\/[0-9a-f-]{36}/, { timeout: 30_000 });

  // The receipt URL carries `?recorded=1`, which is not part of the id.
  return /\/payments\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? '';
}

// ===========================================================================
// §11.1 and §11.24 — configuring without a migration, and the limits on it
// ===========================================================================

test.describe('§11.1 — the Owner configures, without a migration', () => {
  test('[P7-W1] registers a provider category the system has never seen', async ({
    browser,
  }) => {
    const code = uniqueCode('cat');

    await signedIn(browser, 'owner', async (page) => {
      await page.goto('/agency/categories');
      await expectNoErrorBoundary(page);

      const form = formWithButton(page, /^register the category$/i);
      await form.getByLabel(/^Code\*/i).fill(code);
      await form.getByLabel(/^Name\*/i).fill('Insurance premiums');
      await choose(form, /^Reported under\*/i, /agent banking/i);
      await choose(form, /^Commission is recognised in\*/i, /4570/);
      await choose(form, /^Owed to the provider on\*/i, /2290/);
      await form.getByLabel(/Cash, payable/i).check();
      await form.getByLabel(/^Payment — the customer settles a bill/i).check();
      await form.getByLabel(/^Because\*/i).fill('Phase 7 acceptance scenario.');

      await formWithButton(page, /^register the category$/i)
        .getByRole('button', { name: /^register the category$/i })
        .click();

      // The register below the forms, re-read from the database on the
      // revalidation the action triggered. The success alert alone would be
      // the action's own word; this is the page's.
      await expect(page.getByText(code, { exact: false }).first()).toBeVisible({
        timeout: 20_000,
      });
      await evidence(page, 'p7-w1-category-registered', 'phase-7');
    });

    // Registered, and reportable under exactly one of the two modules — §3's
    // requirement that module assignment be unambiguous and never by name.
    const row = await queryHarnessOne<{
      agency_module: string;
      is_active: boolean;
      is_system: boolean;
      income: string;
    }>(
      `select agency_module, is_active, is_system, income_account_code as income
         from public.agency_provider_categories where code = $1`,
      [code],
    );

    expect(row.agency_module).toBe('banking');
    expect(row.is_active).toBe(true);
    // Not a system row: the Owner's own category, which the Owner may retire.
    expect(row.is_system).toBe(false);
    expect(row.income).toBe('4570');
  });

  test('[P7-W2] no migration ran, and no constraint was altered', async () => {
    // §11.1 says "without a migration". The scenario above registered a
    // category through a form; this is the other half of the claim — that the
    // category did not arrive by changing the schema. A seven-value CHECK was
    // exactly what F16 removed, so its absence is the thing to assert.
    // The defect F16 removed was a CHECK on `agency_service_providers.category`
    // enumerating seven values, so that an eighth needed a migration. What
    // must be gone is any CHECK naming a *category*; what must remain is the
    // CHECK pinning `agency_module` to two values, because §3 requires
    // "exactly two primary Agency modules" and that constraint is how the
    // database holds the Owner to it. One is the defect, the other is the
    // control, and a test that confused them would ask for the control's
    // removal.
    const enumerating = await queryHarness<{ name: string; definition: string }>(
      `select c.conname as name, pg_catalog.pg_get_constraintdef(c.oid) as definition
         from pg_catalog.pg_constraint c
         join pg_catalog.pg_class t on t.oid = c.conrelid
        where c.contype = 'c'
          and t.relname in ('agency_service_providers', 'agency_provider_categories')
          and pg_catalog.pg_get_constraintdef(c.oid)
                ~ '(school_fees|tv_subscription|airtime_data|utility)'`,
    );

    expect(
      enumerating.map((c) => `${c.name}: ${c.definition}`),
      'a CHECK still enumerates the provider categories',
    ).toEqual([]);

    // `category` is a foreign key to the register now, which is what makes an
    // eighth category a row rather than a deployment.
    const foreign = await queryHarness<{ name: string }>(
      `select c.conname as name
         from pg_catalog.pg_constraint c
         join pg_catalog.pg_class t on t.oid = c.conrelid
         join pg_catalog.pg_class r on r.oid = c.confrelid
        where c.contype = 'f'
          and t.relname = 'agency_service_providers'
          and r.relname = 'agency_provider_categories'`,
    );
    expect(foreign.length, 'category is not a foreign key to the register').toBe(1);

    // And §3's two modules are still constrained.
    const modules = await queryHarness<{ definition: string }>(
      `select pg_catalog.pg_get_constraintdef(c.oid) as definition
         from pg_catalog.pg_constraint c
         join pg_catalog.pg_class t on t.oid = c.conrelid
        where c.contype = 'c'
          and t.relname = 'agency_provider_categories'
          and c.conname = 'agency_provider_categories_module_valid'`,
    );
    expect(modules.length, '§3: the two-module constraint is gone').toBe(1);
  });
});

test.describe('§11.24 — unsupported accounting mappings are refused', () => {
  test('[P7-W3] a cash account cannot be mapped onto an income account', async ({
    browser,
  }) => {
    await signedIn(browser, 'owner', async (page) => {
      await page.goto('/settings/payments');
      await expectNoErrorBoundary(page);

      const form = formWithButton(page, /^register the cash account$/i);
      await form.getByLabel(/^Code\*/i).fill(uniqueCode('bad'));
      await form.getByLabel(/^Name\*/i).fill('Commission income');
      // 4510 is Mobile Money Commission — an income account. A cash account
      // mapped there would post receipts to revenue, which is the ledger
      // corruption §5 forbids: "Do not allow arbitrary journal formulas or
      // unrestricted account mappings that could corrupt the ledger."
      await form.getByLabel(/^Chart of accounts prefix/i).fill('4510');
      await form.getByLabel(/^Because\*/i).fill('Phase 7 acceptance scenario.');

      await form.getByRole('button', { name: /^register the cash account$/i }).click();

      // Refused, and the screen says why rather than failing silently.
      await expect(
        page.getByText(/asset account|1[0-9]{3}|must start with 1/i).first(),
      ).toBeVisible({ timeout: 20_000 });
      await evidence(page, 'p7-w3-mapping-refused', 'phase-7');
    });

    const leaked = await queryHarness<{ code: string }>(
      `select code from public.cash_account_kinds where account_code_prefix not like '1%'`,
    );
    expect(leaked, 'a cash kind points outside the asset range').toEqual([]);
  });

  test('[P7-W4] the category form offers only the agency income and payable accounts', async ({
    browser,
  }) => {
    // The other way §24 is met: not by refusing a bad mapping after the fact,
    // but by never offering one. Both halves matter — a screen that offered
    // every account in the chart and then refused most of them would be a
    // screen that teaches the Owner nothing.
    await signedIn(browser, 'owner', async (page) => {
      await page.goto('/agency/categories');
      await expectNoErrorBoundary(page);

      const form = formWithButton(page, /^register the category$/i);

      const income = await form
        .getByLabel(/^Commission is recognised in\*/i)
        .locator('option')
        .allTextContents();
      const payable = await form
        .getByLabel(/^Owed to the provider on\*/i)
        .locator('option')
        .allTextContents();

      // Every offered account, the placeholder aside, is in the range its
      // slot belongs to: 45xx agency income, 22xx agency payables.
      const codes = (options: readonly string[]): readonly string[] =>
        options.map((o) => /^(\d{4})/.exec(o.trim())?.[1] ?? '').filter((c) => c !== '');

      expect(codes(income).length).toBeGreaterThan(0);
      expect(codes(payable).length).toBeGreaterThan(0);
      for (const code of codes(income)) expect(code).toMatch(/^45/);
      for (const code of codes(payable)) expect(code).toMatch(/^22/);
    });
  });
});

// ===========================================================================
// §11.15, §11.16 and §11.9 — a method nobody compiled in, on every form
// ===========================================================================

test.describe('§11.15 — a configured method reaches lending and repayment', () => {
  test('[P7-W5] a method registered on the screen takes a loan repayment', async ({
    browser,
  }) => {
    const { code, name } = await signedIn(browser, 'owner', (page) =>
      registerChannel(page, {
        name: 'Postbank Counter Deposit',
        settlesInto: /Cash at bank/i,
        reference: true,
      }),
    );

    // §11.9: the method requires a reference, so the form must ask for one and
    // must not let the cashier past without it. Nothing about this method was
    // known when the form was built — the requirement came out of the
    // registry row the Owner just wrote.
    const recorded = await signedIn(browser, 'secretary', async (page) => {
      await page.goto(`/payments/new?loanId=${fixtures.loans.current}`);
      await expectNoErrorBoundary(page);

      // The method appears as a tile, by the name the Owner gave it.
      await page.getByText(name, { exact: true }).click();

      const reference = page.getByLabel('Transaction reference');
      await expect(reference, 'the registry row did not drive the form').toBeVisible();

      // Whatever this loan will accept, read off the form.
      await page.getByLabel('Amount received').fill(await statedMinimum(page));

      // Still refused: the amount is acceptable and the reference is not there.
      await expect(page.getByRole('button', { name: /^continue$/i })).toBeDisabled();

      await reference.fill('PB-ACCEPT-0001');
      await expect(page.getByRole('button', { name: /^continue$/i })).toBeEnabled();
      await page.getByRole('button', { name: /^continue$/i }).click();

      await expect(page.getByText('Confirm this payment')).toBeVisible();
      await expect(page.getByText(name).first()).toBeVisible();
      await evidence(page, 'p7-w5-new-method-confirm', 'phase-7');

      await page.getByRole('button', { name: /^record /i }).click();
      await page.waitForURL(/\/payments\/[0-9a-f-]{36}/, { timeout: 30_000 });
      await expect(page.getByText(name).first()).toBeVisible();

      // The receipt URL carries `?recorded=1`, which is not part of the id.
      return /\/payments\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? '';
    });

    // The payment carries the new method, and its journal balances. A screen
    // can say "Recorded"; only the ledger can say the money went somewhere
    // real and that the entry sums to nil.
    const payment = await queryHarnessOne<{
      method: string;
      amount: string;
      debits: string;
      credits: string;
    }>(
      `select p.payment_method as method,
              p.amount::text as amount,
              coalesce(sum(l.debit), 0)::text as debits,
              coalesce(sum(l.credit), 0)::text as credits
         from public.loan_payments p
         left join public.journal_entries j on j.source_id = p.id
         left join public.journal_lines l on l.entry_id = j.id
        where p.id = $1
        group by p.payment_method, p.amount`,
      [recorded],
    );

    expect(payment.method).toBe(code);
    expect(Number(payment.amount)).toBeGreaterThan(0);
    expect(payment.debits).toBe(payment.credits);
    expect(Number(payment.debits)).toBeGreaterThan(0);
  });
});

test.describe('§11.16 — membership and savings take the same method', () => {
  test('[P7-W6] a configured method takes a savings deposit', async ({ browser }) => {
    const { code, name } = await signedIn(browser, 'owner', (page) =>
      registerChannel(page, {
        name: 'Equity Agent Deposit',
        settlesInto: /Cash at bank/i,
        reference: false,
      }),
    );

    const account = fixtures.savings.gapped;

    await signedIn(browser, 'secretary', async (page) => {
      await page.goto(`/savings/${account}/deposit`);
      await expectNoErrorBoundary(page);

      await page.getByText(name, { exact: true }).click();

      const amount = page.getByLabel('Amount received');
      await amount.fill('');
      await amount.fill('25000');

      // No reference asked for: this method was registered without the
      // requirement, and the form reflects the row rather than a rule about
      // which names are "mobile money".
      await expect(page.getByLabel('Transaction reference')).toHaveCount(0);

      await page.getByRole('button', { name: 'Continue' }).click();
      await expect(page.getByText('Confirm this deposit')).toBeVisible();
      await page
        .getByRole('button', { name: /^record |^confirm/i })
        .first()
        .click();

      await page.waitForURL(/\/savings\//, { timeout: 30_000 });
      await evidence(page, 'p7-w6-savings-new-method', 'phase-7');
    });

    const deposit = await queryHarnessOne<{ method: string; n: string }>(
      `select payment_method as method, count(*)::text as n
         from public.savings_transactions
        where payment_method = $1
        group by payment_method`,
      [code],
    );
    expect(deposit.method).toBe(code);
    expect(deposit.n).toBe('1');
  });
});

// ===========================================================================
// §11.19, §11.20, §11.21, §11.22 — history survives configuration
// ===========================================================================

test.describe('§11.19–22 — revising, renaming and retiring keep history', () => {
  test('[P7-W7] a payment taken through a method survives its rename', async ({
    browser,
  }) => {
    const { code, name } = await signedIn(browser, 'owner', (page) =>
      registerChannel(page, {
        name: 'Stanchart Till',
        settlesInto: /Cash at hand/i,
        reference: false,
      }),
    );

    // A payment through it, before anything is changed.
    await signedIn(browser, 'secretary', (page) => recordRepayment(page, name));

    const before = await queryHarnessOne<{ id: string; method: string; amount: string }>(
      `select id::text as id, payment_method as method, amount::text as amount
         from public.loan_payments where payment_method = $1`,
      [code],
    );

    // §11.20 — renamed on the screen.
    await signedIn(browser, 'owner', async (page) => {
      await page.goto('/settings/payments');
      const form = formWithButton(page, /^revise the method$/i);
      await choose(form, /^Method\*/i, new RegExp(code));
      await form.getByLabel(/^New name/i).fill(`Standard Chartered Till ${code}`);
      await form.getByLabel(/^Because\*/i).fill('The bank rebranded.');
      await submit(page, /^revise the method$/i, /Payment channel revised/i);
      await evidence(page, 'p7-w7-renamed', 'phase-7');
    });

    // The payment is untouched: same row, same method code, same amount. The
    // name moved; the reference to it did not, because the payment stores the
    // code and the code is not the label.
    const after = await queryHarnessOne<{ method: string; amount: string }>(
      `select payment_method as method, amount::text as amount
         from public.loan_payments where id = $1`,
      [before.id],
    );
    expect(after.method).toBe(before.method);
    expect(after.amount).toBe(before.amount);

    // §11.22 — and it is still reportable, under the new name.
    const named = await queryHarnessOne<{ name: string }>(
      `select name from public.payment_channel_register where code = $1`,
      [code],
    );
    expect(named.name).toBe(`Standard Chartered Till ${code}`);
  });

  test('[P7-W8] retiring a method stops new payments and keeps the old ones', async ({
    browser,
  }) => {
    const { code, name } = await signedIn(browser, 'owner', (page) =>
      registerChannel(page, {
        name: 'Seasonal Market Collection',
        settlesInto: /Cash at hand/i,
        reference: false,
      }),
    );

    await signedIn(browser, 'secretary', (page) => recordRepayment(page, name));

    // §11.21 — retired on the screen.
    await signedIn(browser, 'owner', async (page) => {
      const form = formWithButton(page, /^change the method’s state$/i);
      const method = form.getByLabel(/^Method\*/i);
      let releaseScripts: () => void = () => undefined;
      const scriptsAllowed = new Promise<void>((resolve) => {
        releaseScripts = resolve;
      });
      await page.route('**/_next/static/**/*.js', async (route) => {
        await scriptsAllowed;
        await route.continue();
      });
      try {
        await page.goto('/settings/payments', { waitUntil: 'commit' });
        await expect(method).toBeDisabled();
      } finally {
        releaseScripts();
      }
      await expect(method).toBeEnabled();
      await choose(form, /^Method\*/i, new RegExp(code));
      await choose(form, /^What to do\*/i, /retire it/i);
      await form.getByLabel(/^Because\*/i).fill('The market season ended.');
      await expect(method).toHaveValue(code);
      await submit(page, /^change the method’s state$/i, /Payment channel retired/i);
      const methodRow = page.getByRole('row').filter({ hasText: code });
      await expect(methodRow.getByText('Retired', { exact: true })).toBeVisible();
      await evidence(page, 'p7-w8-retired', 'phase-7');
    });

    // No longer offered to the cashier.
    await signedIn(browser, 'secretary', async (page) => {
      await page.goto(`/payments/new?loanId=${fixtures.loans.current}`);
      await expectNoErrorBoundary(page);
      await expect(page.getByText(name, { exact: true })).toHaveCount(0);
    });

    // §11.22 — and the payment already taken through it is intact and still
    // carries its method, which is the whole of §8: deactivating a provider
    // must not rewrite history.
    const kept = await queryHarnessOne<{ n: string; amount: string }>(
      `select count(*)::text as n, max(amount)::text as amount
         from public.loan_payments where payment_method = $1`,
      [code],
    );
    expect(kept.n).toBe('1');
    expect(Number(kept.amount)).toBeGreaterThan(0);
  });
});

test.describe('§11.21 — and the database refuses it too', () => {
  test('[P7-W11] a retired method is refused by the posting layer, not just hidden', async ({
    browser,
  }) => {
    // A form is not a control. The scenario above shows the cashier is not
    // offered a retired method; this shows that bypassing the form does not
    // help, which is what §11.21 actually asks for. The guard exists because
    // the first run of these scenarios found a retired method still
    // selectable *and* still postable — the register had every constraint the
    // phase specified and no rule about being offered.
    const { code, name } = await signedIn(browser, 'owner', (page) =>
      registerChannel(page, {
        name: 'Closed Branch Counter',
        settlesInto: /Cash at hand/i,
        reference: false,
      }),
    );

    await signedIn(browser, 'owner', async (page) => {
      await page.goto('/settings/payments');
      const form = formWithButton(page, /^change the method’s state$/i);
      await choose(form, /^Method\*/i, new RegExp(code));
      await choose(form, /^What to do\*/i, /retire it/i);
      await form.getByLabel(/^Because\*/i).fill('The branch closed.');
      await submit(page, /^change the method’s state$/i, /Payment channel retired/i);
    });

    // Straight at the table, as a party that has got past the interface.
    // This is the one place in these scenarios where SQL is the subject
    // rather than the read-back: §11 forbids substituting SQL *for* browser
    // acceptance, and the browser half is the scenario above.
    await expect(
      queryHarness(
        `insert into public.loan_payments
           (loan_id, client_id, amount, payment_method,
            idempotency_key, recorded_by, outstanding_before, outstanding_after,
            client_name_at_payment, recorded_by_label)
         select l.id, l.client_id, 1000, $1,
                gen_random_uuid(), l.created_by, 1000, 0, 'Synthetic', 'Synthetic'
           from public.loans l where l.id = $2`,
        [code, fixtures.loans.current],
      ),
      `${name} accepted a payment after being retired`,
    ).rejects.toThrow(/retired and takes no new payments/i);
  });
});

// ===========================================================================
// §11.17 — low-balance monitoring follows what is configured
// ===========================================================================

test.describe('§11.17 — the floors are configurable', () => {
  test('[P7-W9] a floor set on the register is the floor the system uses', async ({
    browser,
  }) => {
    await signedIn(browser, 'owner', async (page) => {
      await page.goto('/settings/payments');
      await expectNoErrorBoundary(page);

      const form = formWithButton(page, /^set the floor$/i);
      // Whatever the picker offers, so long as the kind-level floor is this
      // form's to set. §12 keeps Phase 8's five settings columns as their own
      // write path; since QA-D2 the picker offers those kinds too, because an
      // account-level floor is settable for any kind, and marks them "— one
      // account only". A kind-level floor on one of those is refused, by
      // design, so this scenario takes the first option that is not marked.
      // Reading the option rather than naming a kind keeps this test true
      // when a kind is registered or retired.
      const kinds = form.getByLabel(/^Cash account kind\*/i);
      const option = await kinds
        .locator('option')
        .filter({ hasNotText: /one account only/i })
        .nth(1)
        .getAttribute('value');
      expect(option, 'the floor form offered no cash account kind').not.toBeNull();

      await kinds.selectOption(option ?? '');
      await form.getByLabel(/^Running low below/i).fill('450000');
      await form.getByLabel(/^Because\*/i).fill('Phase 7 acceptance scenario.');

      await form.getByRole('button', { name: /^set the floor$/i }).click();
      await expect(page.getByText(/450,000/).first()).toBeVisible({ timeout: 20_000 });
      await evidence(page, 'p7-w9-floor-set', 'phase-7');
    });

    const floor = await queryHarnessOne<{ threshold: string }>(
      `select threshold::text as threshold
         from public.finance_low_balance_thresholds
        order by updated_at desc nulls last limit 1`,
    );
    expect(floor.threshold).toBe('450000');
  });
});

// ===========================================================================
// §11.17, QA-D2 — a floor for one account, independent of every other
// ===========================================================================

/**
 * The second half of §11.17, which the register could not reach.
 *
 * `finance_low_balance_thresholds` has carried an optional `account_id` since
 * F17 — its own comment cites this scenario: *"a newly registered line is
 * monitored, and a till in a busy branch can carry a different floor from one
 * in a quiet branch without changing the kind's"* — and `notify_low_float()`
 * has read an account's own floor in preference to its kind's since the same
 * migration. No form sent one, so the narrower figure existed in the database
 * and nowhere else. That is QA-D2.
 *
 * Agency float is the kind this matters most for and the one the register
 * could never set: its kind-level floor belongs to the Phase 8 settings form
 * (§12), so before this the only figure available to an agent line was a
 * single number shared by every line in the business.
 */
test.describe('§11.17 and QA-D2 — one account, its own floor', () => {
  test('[P7-W11] two lines hold independent floors, and nothing else moves', async ({
    browser,
  }) => {
    const [first, second] = await queryHarness<{
      id: string;
      code: string;
      name: string;
    }>(
      `select id::text as id, code, name
         from public.ledger_accounts
        where cash_kind = 'agency_float' and status = 'active'
        order by code
        limit 2`,
    );
    expect(first, 'the seed holds no agent float account').toBeDefined();
    expect(second, 'the seed holds fewer than two agent float accounts').toBeDefined();
    if (first === undefined || second === undefined) return;

    // What every other floor is, before. Read in full rather than counted,
    // so the comparison afterwards is of figures and not of a total.
    const before = await queryHarness<{ key: string; threshold: string }>(
      `select coalesce(account_id::text, 'kind:' || cash_kind) as key,
              threshold::text as threshold
         from public.finance_low_balance_thresholds
        order by key`,
    );

    await signedIn(browser, 'owner', async (page) => {
      await page.goto('/settings/payments');
      await expectNoErrorBoundary(page);

      for (const [line, figure] of [
        [first, '310000'],
        [second, '720000'],
      ] as const) {
        const form = formWithButton(page, /^set the floor$/i);
        await choose(form, /^Cash account kind\*/i, /^Agency electronic float/i);
        await choose(form, /^One account only$/i, new RegExp(line.code));
        await form.getByLabel(/^Running low below/i).fill(figure);
        await form
          .getByLabel(/^Note$/i)
          .fill(`What running low means on ${line.code} alone.`);
        await form.getByLabel(/^Because\*/i).fill('Phase 7 acceptance scenario.');

        await submit(page, /^set the floor$/i, /Floor set for that account alone/i);
      }

      // Both figures, read back off the screen that set them — which showed
      // neither before QA-D2, because the kinds table reports the kind-level
      // floor only.
      const table = page.getByRole('table', {
        name: /Floors set for one account rather than a whole kind/i,
      });
      await expect(table.getByRole('row').filter({ hasText: /310,000/ })).toHaveCount(1);
      await expect(table.getByRole('row').filter({ hasText: /720,000/ })).toHaveCount(1);
      await evidence(page, 'p7-w11-two-independent-floors', 'phase-7');
    });

    // Each line holds its own figure, filed against its own kind.
    const floors = await queryHarness<{
      account_id: string;
      cash_kind: string;
      threshold: string;
    }>(
      `select account_id::text as account_id, cash_kind, threshold::text as threshold
         from public.finance_low_balance_thresholds
        where account_id = any ($1::uuid[])
        order by threshold`,
      [[first.id, second.id]],
    );
    expect(floors.length).toBe(2);
    expect(floors[0]).toMatchObject({
      account_id: first.id,
      cash_kind: 'agency_float',
      threshold: '310000',
    });
    expect(floors[1]).toMatchObject({
      account_id: second.id,
      cash_kind: 'agency_float',
      threshold: '720000',
    });

    // And no floor that existed before has changed — including agency
    // float's own kind-level floor, which the settings form owns and this
    // screen refuses to write.
    const after = await queryHarness<{ key: string; threshold: string }>(
      `select coalesce(account_id::text, 'kind:' || cash_kind) as key,
              threshold::text as threshold
         from public.finance_low_balance_thresholds
        order by key`,
    );
    const mine = (key: string): boolean => key === first.id || key === second.id;
    expect(after.filter((row) => !mine(row.key))).toEqual(
      before.filter((row) => !mine(row.key)),
    );

    // Removing one puts that line back under its kind's floor and leaves the
    // other exactly where it was. A blank figure is "stop watching this
    // account against its own number", not "stop watching".
    await signedIn(browser, 'owner', async (page) => {
      await page.goto('/settings/payments');
      const form = formWithButton(page, /^set the floor$/i);
      await choose(form, /^Cash account kind\*/i, /^Agency electronic float/i);
      await choose(form, /^One account only$/i, new RegExp(first.code));
      await form.getByLabel(/^Running low below/i).fill('');
      await form.getByLabel(/^Because\*/i).fill('The line is watched by its kind now.');
      await submit(page, /^set the floor$/i, /own floor is removed/i);
    });

    const left = await queryHarness<{ account_id: string; threshold: string }>(
      `select account_id::text as account_id, threshold::text as threshold
         from public.finance_low_balance_thresholds
        where account_id = any ($1::uuid[])`,
      [[first.id, second.id]],
    );
    expect(left.length).toBe(1);
    expect(left[0]).toMatchObject({ account_id: second.id, threshold: '720000' });
  });
});

// ===========================================================================
// §11.23 — only the Owner may configure
// ===========================================================================

test.describe('§11.23 — unauthorized staff cannot configure', () => {
  test('[P7-W10] the Manager and the Secretary are refused the register', async ({
    browser,
  }) => {
    for (const who of ['manager', 'secretary'] as const) {
      await signedIn(browser, who, async (page) => {
        await page.goto('/settings/payments');
        // Refused at the route guard, before any form renders — not merely
        // hidden from the navigation. §9 requires the check at every layer,
        // and this is the one a typed URL meets.
        await expect(
          formWithButton(page, /^register the method$/i),
          `${who} reached the registration form`,
        ).toHaveCount(0);
        await expectNoErrorBoundary(page);
        await evidence(page, `p7-w10-${who}-refused`, 'phase-7');
      });
    }
  });
});

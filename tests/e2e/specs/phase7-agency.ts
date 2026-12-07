import type { Browser, Page } from '@playwright/test';

import {
  expect,
  expectNoErrorBoundary,
  queryHarnessOne,
  stateFile,
  visit,
} from './fixtures';

/**
 * The Phase 7 agency fixtures, shared by the acceptance specs that need them.
 *
 * Every §11 scenario about a provider the system has never seen begins the
 * same way: a category the Owner creates, a provider under it, a service for
 * it, an account or a line to transact through. `phase7-providers.write` is
 * where each of those steps is itself the thing under test;
 * `phase7-counter.write` needs all four built before its own first assertion
 * and tests none of them. Written twice they would drift, and a fixture that
 * drifts from the screen it drives reports yesterday's product.
 *
 * Nothing here asserts a requirement. Each function drives the real screen
 * and fails loudly if the screen will not do what it is asked, which is what
 * makes it usable as a precondition.
 */

export async function signedIn<T>(
  browser: Browser,
  who: 'owner' | 'owner2' | 'manager' | 'secretary',
  body: (page: Page) => Promise<T>,
): Promise<T> {
  const context = await browser.newContext({ storageState: stateFile(who) });
  try {
    return await body(await context.newPage());
  } finally {
    await context.close();
  }
}

export const suffix = (): string => Math.random().toString(36).slice(2, 8);

/**
 * A Ugandan mobile number no other line holds.
 *
 * `agency_float_msisdn_unique` is global: one SIM, one line, anywhere in the
 * business. So a spec that hard-codes a number passes once and is refused on
 * every later run with "That record already exists", which reads as a product
 * defect and is not one.
 */
export const msisdn = (): string =>
  `+2567${String(Math.floor(Math.random() * 100_000_000)).padStart(8, '0')}`;

/**
 * The four direction boxes on the category form, in the order it renders them.
 *
 * Listed so that `registerCategory` can set every one of them rather than
 * only the ones it wants: see the note there.
 */
export const ALL_DIRECTIONS: readonly RegExp[] = [
  /^Deposit —/i,
  /^Withdrawal —/i,
  /^Payment —/i,
  /^Transfer —/i,
];

/** The form on this screen whose submit button says this. */
export function formWithButton(page: Page, button: RegExp) {
  return page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: button }) })
    .first();
}

export async function choose(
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
 * Register a provider category through the screen, and return its code.
 *
 * §11.2, §11.4 and §11.6 each want a provider the system has never seen. A
 * provider under one of the seven seeded categories would be new in name
 * only, so each of the three begins with a category the Owner creates here.
 */
export async function registerCategory(
  page: Page,
  options: {
    readonly name: string;
    readonly module: RegExp;
    readonly income: RegExp;
    readonly payable: RegExp;
    readonly moneyModel: RegExp;
    readonly directions: readonly RegExp[];
  },
): Promise<string> {
  const code = `c7_${suffix()}`;

  await visit(page, '/agency/categories');
  await expectNoErrorBoundary(page);

  const form = formWithButton(page, /^register the category$/i);
  await form.getByLabel(/^Code\*/i).fill(code);
  // The provider form's category select shows the category's *name*, never
  // its code, so two runs of this spec would offer two "Microfinance agency"
  // options and `choose` would take the first — which is how [P7-P2] came to
  // register its provider under the previous run's category and then report
  // the wrong code. The name carries the code for exactly this reason.
  await form.getByLabel(/^Name\*/i).fill(`${options.name} ${code}`);
  await choose(form, /^Reported under\*/i, options.module);
  await choose(form, /^Commission is recognised in\*/i, options.income);
  await choose(form, /^Owed to the provider on\*/i, options.payable);
  await form.getByLabel(options.moneyModel).check();

  // Every direction set explicitly, ticked or cleared. The form arrives with
  // "Payment" ticked — a sensible default, since a bill-payment category needs
  // that one alone — so a test that only ever *checked* boxes would leave it
  // on and then report the category as allowing a direction the Owner never
  // chose. Which is what the first run of this scenario did.
  for (const [label, wanted] of ALL_DIRECTIONS.map(
    (direction) =>
      [direction, options.directions.some((d) => d.source === direction.source)] as const,
  )) {
    await form.getByLabel(label).setChecked(wanted);
  }
  await form.getByLabel(/^Because\*/i).fill('Phase 7 acceptance scenario.');

  await form.getByRole('button', { name: /^register the category$/i }).click();
  await expect(page.getByText(code, { exact: false }).first()).toBeVisible({
    timeout: 20_000,
  });

  return code;
}

/** Register a provider under a category, through the Phase 6 form. */
export async function registerProvider(
  page: Page,
  options: { readonly name: string; readonly category: RegExp; readonly float: RegExp },
): Promise<{ readonly id: string; readonly code: string }> {
  const code = `P7${suffix().toUpperCase()}`;

  await visit(page, '/agency/providers');
  await expectNoErrorBoundary(page);

  const form = formWithButton(page, /^register provider$/i);
  await form.getByLabel(/^Short code/i).fill(code);
  await form.getByLabel(/^Name/i).fill(options.name);
  await choose(form, /^Category/i, options.category);
  await choose(form, /^Where the money sits/i, options.float);
  await choose(form, /^Commission is recognised/i, /when the partner remits/i);
  await choose(form, /^And it is computed/i, /from the terms recorded here/i);
  await form.getByLabel(/^Rate/i).fill('250');
  await form.getByLabel(/^Agreement reference/i).fill(`${code}-AGR`);

  await form.getByRole('button', { name: /^register provider$/i }).click();
  await expect(page.getByText(code, { exact: false }).first()).toBeVisible({
    timeout: 20_000,
  });

  const row = await queryHarnessOne<{ id: string }>(
    `select id::text as id from public.agency_service_providers where code = $1`,
    [code],
  );
  return { id: row.id, code };
}

/** Register a service for a provider, through the Phase 7 form. */
export async function registerService(
  page: Page,
  options: {
    readonly provider: RegExp;
    readonly name: string;
    readonly direction: RegExp;
    readonly asks: readonly RegExp[];
    readonly ceiling?: string;
  },
): Promise<string> {
  const code = `S${suffix().toUpperCase()}`;

  await visit(page, '/agency/providers');
  await expectNoErrorBoundary(page);

  const form = formWithButton(page, /^register the service$/i);
  await choose(form, /^Provider\*/i, options.provider);
  await form.getByLabel(/^Code\*/i).fill(code);
  await form.getByLabel(/^Name\*/i).fill(options.name);
  await choose(form, /^Which way the money goes\*/i, options.direction);
  for (const ask of options.asks) await form.getByLabel(ask).check();
  if (options.ceiling !== undefined) {
    await form.getByLabel(/^Most in one transaction/i).fill(options.ceiling);
  }
  await form.getByLabel(/^Because/i).fill('Phase 7 acceptance scenario.');

  await form.getByRole('button', { name: /^register the service$/i }).click();
  await expect(page.getByText(/Service registered/i)).toBeVisible({ timeout: 20_000 });

  return code;
}

/**
 * Open an agent account or a Mobile Money line for a provider.
 *
 * ## Why this goes to `/agency/lines`
 *
 * The first draft of this helper looked for the form on `/agency/providers`,
 * where the provider, its commission terms, its float facility and its
 * services are all registered. Accounts are not: Phase 6 §6.1 gives each
 * module its own registration entry, and both of them point at
 * `/agency/lines?module=…`, which is one screen reading one parameter and
 * calling a bank agent account an "agent account" and a Mobile Money account
 * a "line". That is deliberate — they are one row of
 * `agency_provider_float_accounts` — so the words, and therefore the submit
 * button, differ by module.
 *
 * The provider select here shows `name (code)`, so this matches on the code.
 * The required field is the till name, which names the ledger account and
 * must be unique for the provider; the line number and the agent code are
 * each optional, and which of them a real account carries is exactly what
 * §11.3 and §11.5 are about.
 */
export async function registerAccount(
  page: Page,
  options: {
    readonly module: 'banking' | 'mobile_money';
    readonly provider: RegExp;
    readonly tillName: string;
    readonly label?: string;
    readonly agentCode?: string;
    readonly line?: string;
    readonly bankAccount?: string;
  },
): Promise<void> {
  const word = options.module === 'banking' ? 'agent account' : 'line';
  const open = new RegExp(`^Open the ${word}$`, 'i');

  await visit(page, `/agency/lines?module=${options.module}`);
  await expectNoErrorBoundary(page);

  const form = formWithButton(page, open);
  await choose(form, /^Provider$/i, options.provider);
  await form.getByLabel(/^Till name/i).fill(options.tillName);
  if (options.label !== undefined) {
    await form.getByLabel(/^Label/i).fill(options.label);
  }
  if (options.line !== undefined) {
    await form.getByLabel(/^Line number/i).fill(options.line);
  }
  if (options.agentCode !== undefined) {
    await form.getByLabel(/^Agent code/i).fill(options.agentCode);
  }
  if (options.bankAccount !== undefined) {
    await form.getByLabel(/account number/i).fill(options.bankAccount);
  }

  await form.getByRole('button', { name: open }).click();
  // The action's own words, not the module's. A looser pattern here matched
  // the form's "Opened on (optional)" label and reported three lines opened
  // when none had been.
  await expect(form.getByText(/Agent line registered/i)).toBeVisible({
    timeout: 20_000,
  });
}

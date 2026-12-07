import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import type { Browser, Locator, Page } from '@playwright/test';

import type { Who } from './fixtures';
import {
  expect,
  expectNoErrorBoundary,
  fixtures,
  queryHarness,
  queryHarnessOne,
  resetRateLimits,
  stateFile,
  test,
  visit,
} from './fixtures';
import {
  CATEGORY_WITH_A_LENDING_ACCOUNT,
  MONEY,
  NEW_BANK,
  NEW_CASH_KIND,
  NEW_CATEGORY,
  NEW_CHANNEL,
  NEW_WALLET,
  NEW_WALLET_CATEGORY,
  PROVIDER_ACCOUNTS,
  PROVIDER_ON_A_NEW_CATEGORY,
  PROVIDER_SERVICES,
  RETIREMENT_REASON,
} from './phase7-acceptance-fixtures';

/**
 * Track C — the 25 Phase 7-dependent acceptance scenarios, P7X-01 … P7X-25.
 *
 * ## What this file is, and what it is not
 *
 * `ACCEPTANCE-TEST-MATRIX.md` §7 defines twenty-five scenarios, prepared with
 * compiling fixtures and never executed, because the Phase 7 interfaces they
 * drive were on `polytos-finance-agency` and the integration branch carried
 * only F16. This file executes them.
 *
 * It is **independent quality assurance**, not a second implementation. It
 * asserts the requirement as §7 words it, through the real screens, as the
 * real roles, against the production build. Where the application does not
 * meet the requirement the test fails and says what it asked for — it is not
 * rewritten to agree with the application, which is the one thing an
 * acceptance suite must not do.
 *
 * ## Why it imports nothing from Track B
 *
 * Track B's own Phase 7 specs — `phase7-registries.write`, `phase7-providers.write`,
 * `phase7-counter.write` — share `phase7-agency.ts`. This file deliberately does
 * not: it defines its own helpers, so that it compiles and lints unchanged on
 * `polytos-integration` *before* the Phase 7 merge as well as after it, and so
 * that a failure here cannot be a failure in a fixture Track B owns. The only
 * imports are `./fixtures`, which both branches carry, and the §7 data file.
 *
 * ## Why it is skipped unless asked for
 *
 * It registers categories, cash kinds, channels, providers and services, and
 * posts money. That is global state in a shared installation, so it runs on
 * one viewport, once, and only when `E2E_P7X=1`:
 *
 *     bash tests/e2e/harness/stack.sh up
 *     source <(bash tests/e2e/harness/stack.sh env)
 *     E2E_P7X=1 npx playwright test --project=desktop \
 *       tests/e2e/specs/phase7-acceptance.write.spec.ts
 *
 * No project in `playwright.config.ts` is added or changed for it, so a plain
 * `npx playwright test` on either branch behaves exactly as it did.
 *
 * ## SQL
 *
 * §4 of the acceptance order: *"Do not substitute direct RPC calls for browser
 * operations."* Every act and every refusal below is a real form in a real
 * browser. SQL appears twice, and only twice: to read back what the form did —
 * the journal, the balance, the audit row, which a browser cannot see — and to
 * identify which of two rows to open. It never writes, and it never performs a
 * step the screen is supposed to perform.
 */

const P7X = process.env.E2E_P7X === '1';

test.skip(
  !P7X,
  'Track C acceptance suite: set E2E_P7X=1 to run it (it registers providers and posts money).',
);

// ===========================================================================
// Independent helpers
// ===========================================================================

/** The one branch an empty installation has. */
const BRANCH = /BR2601|Head Office/;

/** The counter's customer field, whatever the service asked to be called. */
const IDENTIFIER = /^(?:Customer identifier|Account number|Meter number)/i;

const suffix = (): string => Math.random().toString(36).slice(2, 8);

const ref = (stem: string): string => `${stem}-${suffix().toUpperCase()}`;

/**
 * A regular expression matching this text literally.
 *
 * The fixtures carry real trading-name punctuation on purpose — "Victoria
 * Trust Bank (U) Limited" — because §7 is about screens coping with the shape
 * of a real name. Passed straight to `new RegExp`, the parentheses became a
 * capture group and the chooser waited out its timeout looking for an option
 * that could not exist. That is a test defect, not a product one, so it is
 * fixed here and the fixture keeps the client's wording.
 */
const rx = (text: string): RegExp =>
  new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

/**
 * Track C's own evidence helper.
 *
 * Deliberately not `./evidence.ts`. That helper takes `fullPage: true`
 * screenshots, and three of the Phase 7 gate's failures on `3907cd1` are that
 * call failing with `Protocol error (Page.captureScreenshot): Unable to
 * capture screenshot` on a tall page — a harness defect, reported in
 * `QA-HANDOVER.md`. An acceptance suite that could be reddened by its own
 * camera is not evidence of anything, so this one falls back to the viewport
 * and records that it did rather than failing the scenario.
 */
async function shot(page: Page, name: string): Promise<void> {
  const directory = join(process.cwd(), 'docs/polytos-restructuring/evidence/p7x');
  mkdirSync(directory, { recursive: true });
  const path = join(directory, `${name}.png`);
  try {
    await page.screenshot({ path, fullPage: true });
  } catch {
    await page.screenshot({ path });
  }
}

/**
 * What one scenario leaves for the next, kept on disk rather than in a closure.
 *
 * Playwright restarts the worker process after a test fails, which re-imports
 * the spec file and resets every module-level variable. That is right for
 * isolation and wrong for an acceptance matrix: a chain whose third scenario
 * fails must still report the outcome of its fourth and fifth, and those need
 * the provider the second one registered. Three scenarios reported
 * "P7X-05 did not register a provider" for exactly this reason, and the
 * provider was there.
 *
 * So the handful of identifiers a chain carries forward go through a file in
 * the run directory. Nothing here is a fixture or an assertion — it is the
 * code of a provider a browser registered, written down.
 */
const STATE_FILE = join(process.cwd(), '.e2e', 'p7x-state.json');

function recallAll(): Record<string, string> {
  try {
    return JSON.parse(readFileSync(STATE_FILE, 'utf8')) as Record<string, string>;
  } catch {
    return {};
  }
}

function remember(key: string, value: string): void {
  mkdirSync(dirname(STATE_FILE), { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify({ ...recallAll(), [key]: value }, null, 2));
}

/**
 * Drop everything a chain remembered, so its first scenario starts clean.
 *
 * Called by the scenario that opens each chain. Without it a second run
 * against the same stack would recall the previous run's provider — already
 * live, already carrying lines — and the scenarios that bring one live would
 * wait for a chooser option that cannot be there, reporting a stale state
 * file as a product failure.
 */
function forget(prefix: string): void {
  const kept = Object.fromEntries(
    Object.entries(recallAll()).filter(([key]) => !key.startsWith(prefix)),
  );
  mkdirSync(dirname(STATE_FILE), { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify(kept, null, 2));
}

/** What an earlier scenario remembered, or '' if it never ran. */
function recall(key: string): string {
  return recallAll()[key] ?? '';
}

/** A provider an earlier scenario registered, by the key it recorded it under. */
function recallProvider(
  key: string,
  setBy: string,
): { readonly id: string; readonly code: string; readonly name: string } {
  return {
    id: required(`${key}.id`, setBy),
    code: required(key, setBy),
    name: required(`${key}.name`, setBy),
  };
}

/** The same, failing with the name of the scenario that should have set it. */
function required(key: string, setBy: string): string {
  const value = recall(key);
  expect(value, `${setBy} did not record ${key}; it must run first`).not.toBe('');
  return value;
}

/**
 * The officers this suite signs in as.
 *
 * `owner2` is Phase 7's second officer, which `auth.setup.ts` signs in on
 * `polytos-finance-agency`. The integration branch's own `Who` does not carry
 * it yet, and §5 of the QA order forbids editing another track's fixture — so
 * the cast below is what lets this suite typecheck on the integration branch
 * before the merge and run on the merged tree after it. Several scenarios need
 * two distinct Owners: SD001 refuses the officer who registered a provider
 * from also approving it.
 */
type Officer = 'owner' | 'owner2' | 'manager' | 'secretary';

async function signedIn<T>(
  browser: Browser,
  who: Officer,
  body: (page: Page) => Promise<T>,
): Promise<T> {
  const context = await browser.newContext({
    storageState: stateFile(who as Who),
  });
  try {
    return await body(await context.newPage());
  } finally {
    await context.close();
  }
}

/** The form on this screen whose submit button says this. */
function formWithButton(page: Page, button: RegExp): Locator {
  return page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: button }) })
    .first();
}

/** Choose an option by its visible text, inside one form. */
async function choose(form: Locator, label: RegExp, option: RegExp): Promise<void> {
  const select = form.getByLabel(label);
  const matches = select.locator('option').filter({ hasText: option });

  // Waited for, then diagnosed — and the order of those two is the whole
  // point. `getAttribute` on a locator that resolves to nothing auto-waits, so
  // a chooser that never offers what a scenario asks for used to spend the
  // whole test budget and then report a timeout that said nothing about which
  // chooser or what it did offer; three scenarios were diagnosed twice for
  // that reason. But a bare count is worse: a form that is still revalidating
  // after a submit has not rendered its new options yet, and counting at that
  // instant calls a slow option a missing one. So: wait a bounded time for the
  // option, and if it never arrives, say what the chooser actually offered.
  try {
    await matches.first().waitFor({ state: 'attached', timeout: 15_000 });
  } catch {
    const offered = await select.locator('option').allTextContents();
    throw new Error(
      `${String(label)} offers no option matching ${String(option)} ` +
        `after 15s. It offers: ${offered.map((o) => o.trim()).join(' | ')}`,
    );
  }

  const value = await matches.first().getAttribute('value');
  expect(value, `no value on the option matching ${String(option)}`).not.toBeNull();
  await select.selectOption(value ?? '');
}

/** Whether a select on this form offers an option matching `option`. */
async function offers(form: Locator, label: RegExp, option: RegExp): Promise<boolean> {
  const count = await form
    .getByLabel(label)
    .locator('option')
    .filter({ hasText: option })
    .count();
  return count > 0;
}

/**
 * The four direction checkboxes on the category form, by their own labels.
 *
 * Every one is set explicitly, ticked or cleared: the form arrives with
 * Payment ticked, so a helper that only ever checked boxes would register a
 * category admitting a direction the Owner never chose.
 */
const DIRECTIONS: Readonly<Record<string, RegExp>> = {
  deposit: /^Deposit —/i,
  withdrawal: /^Withdrawal —/i,
  payment: /^Payment —/i,
  transfer: /^Transfer —/i,
};

/**
 * Register a provider category through the Owner's own screen.
 *
 * The code carries a run suffix and the name carries the code, because the
 * provider form's category select shows the *name*: two runs that both
 * registered "Insurance premiums" would offer two identical options and a
 * chooser would silently take the first.
 */
/**
 * Wait until a registry write has actually landed, by reading the register.
 *
 * Completion is read from the database, never from the page, because every
 * DOM signal available here is unreliable for this purpose:
 *
 *   * a success *sentence* can be matched by static prose. `/Provider
 *     registered/i` also matches the copy on `/agency/providers` -- "...so a
 *     provider registered on this screen had nothing it could actually do" --
 *     so it was satisfied the instant the page loaded, and P7X-03 read
 *     `agency_service_providers` about half a second before the row existed;
 *   * the submit button settling is defeated by revalidation, which
 *     re-renders the panel and can replace or duplicate the form the locator
 *     was resolved against.
 *
 * The register is the thing the scenario is actually asserting about, and it
 * is the one place neither copy nor a re-render can move. A helper that
 * returns before its own submission lands is a measuring instrument that
 * cannot be trusted in either direction, which is the whole of the problem.
 */
async function waitForRegister(
  sql: string,
  params: readonly unknown[],
  what: string,
): Promise<void> {
  const deadline = Date.now() + 30_000;
  for (;;) {
    const rows = await queryHarness(sql, params);
    if (rows.length > 0) return;
    if (Date.now() > deadline) {
      throw new Error(`${what} did not reach the register within 30s`);
    }
    await new Promise((resolve) => {
      setTimeout(resolve, 250);
    });
  }
}

async function registerCategory(
  page: Page,
  fixture: typeof NEW_CATEGORY,
  options: { readonly code?: string } = {},
): Promise<{ readonly code: string; readonly name: string }> {
  const code = options.code ?? `${fixture.code.slice(0, 12)}_${suffix()}`;
  const name = `${fixture.name} ${code}`;

  await visit(page, '/agency/categories');
  await expectNoErrorBoundary(page);

  const form = formWithButton(page, /^register the category$/i);
  await form.getByLabel(/^Code\*/i).fill(code);
  await form.getByLabel(/^Name\*/i).fill(name);
  await choose(
    form,
    /^Reported under\*/i,
    fixture.agencyModule === 'banking' ? /agent banking/i : /mobile money/i,
  );
  await choose(
    form,
    /^Commission is recognised in\*/i,
    new RegExp(`^${fixture.incomeAccountCode}`),
  );
  await choose(
    form,
    /^Owed to the provider on\*/i,
    new RegExp(`^${fixture.payableAccountCode}`),
  );

  // The money models the fixture admits, and no other.
  await form.getByLabel(/^Electronic float —/i).setChecked(fixture.allowsProviderFloat);
  await form.getByLabel(/^Cash, payable —/i).setChecked(fixture.allowsCashPayable);

  for (const [direction, label] of Object.entries(DIRECTIONS)) {
    await form
      .getByLabel(label)
      .setChecked((fixture.allowedDirections as readonly string[]).includes(direction));
  }

  await form.getByLabel(/^Because\*/i).fill('P7X acceptance scenario.');
  await form.getByRole('button', { name: /^register the category$/i }).click();

  // Without this the helper returned while the action was still in flight,
  // the next scenario loaded `/agency/providers` before the category
  // committed, and its `<select>` was rendered without the option -- which no
  // amount of waiting on that already-rendered page could ever fix. That is
  // what failed P7X-19: the category existed, 15 seconds after the chooser
  // had been built without it.
  await waitForRegister(
    `select code from public.agency_provider_categories where code = $1`,
    [code],
    `category ${code}`,
  );

  return { code, name };
}

/** Register a provider under a category, through the Phase 6 form. */
async function registerProvider(
  page: Page,
  options: {
    readonly name: string;
    readonly category: RegExp;
    readonly money: RegExp;
    readonly commissionBps: number;
  },
): Promise<{ readonly id: string; readonly code: string; readonly name: string }> {
  const code = `X${suffix().toUpperCase()}`;
  const name = `${options.name} ${code}`;

  await visit(page, '/agency/providers');
  await expectNoErrorBoundary(page);

  const form = formWithButton(page, /^register provider$/i);
  await form.getByLabel(/^Short code/i).fill(code);
  await form.getByLabel(/^Name/i).fill(name);
  await choose(form, /^Category/i, options.category);
  await choose(form, /^Where the money sits/i, options.money);
  await choose(form, /^Commission is recognised/i, /when the partner remits/i);
  await choose(form, /^And it is computed/i, /from the terms recorded here/i);
  await form.getByLabel(/^Rate/i).fill(String(options.commissionBps));
  await form.getByLabel(/^Agreement reference/i).fill(`${code}-AGR`);

  await form.getByRole('button', { name: /^register provider$/i }).click();
  await waitForRegister(
    `select id from public.agency_service_providers where code = $1`,
    [code],
    `provider ${code}`,
  );

  const row = await queryHarnessOne<{ id: string }>(
    `select id::text as id from public.agency_service_providers where code = $1`,
    [code],
  );
  return { id: row.id, code, name };
}

/** Approve a provider's commercial terms. Matched on the provider's name. */
async function approveTerms(
  page: Page,
  provider: RegExp,
  reference: string,
): Promise<void> {
  await visit(page, '/agency/providers');
  const form = formWithButton(page, /^approve terms$/i);
  await choose(form, /^Provider whose terms to approve/i, provider);
  await form.getByLabel(/^Agreement reference/i).fill(reference);
  await form.getByLabel(/^What you checked/i).fill('the signed agreement, clause 4');
  await form.getByRole('button', { name: /^approve terms$/i }).click();
  // The action's own words, waited for before the caller's next step.
  // Without this the chain raced its own submission: the next screen's
  // chooser was read before the revalidation had put the provider in it, and
  // a scenario reported a provisioning step as impossible when it had simply
  // not finished.
  await expect(page.getByText(/Commercial terms approved/i)).toBeVisible({
    timeout: 20_000,
  });
}

async function approveFacility(
  page: Page,
  provider: RegExp,
  limit: string,
  reference: string,
): Promise<void> {
  await visit(page, '/agency/providers');
  const form = formWithButton(page, /^approve facility$/i);
  await choose(form, /^Provider to approve a facility for/i, provider);
  await form.getByLabel(/^Facility/i).fill(limit);
  await form.getByLabel(/^Granted under/i).fill(reference);
  await form.getByRole('button', { name: /^approve facility$/i }).click();
  await expect(page.getByText(/Float facility approved/i)).toBeVisible({
    timeout: 20_000,
  });
}

async function makeLive(page: Page, provider: RegExp, reference: string): Promise<void> {
  await visit(page, '/agency/providers');
  const form = formWithButton(page, /^make live$/i);
  await choose(form, /^Provider to make live/i, provider);
  await form.getByLabel(/^Authorized under/i).fill(reference);
  await form.getByRole('button', { name: /^make live$/i }).click();

  // The page's own statement that it went live, rather than the action's
  // sentence. Activation revalidates the route, which re-renders the
  // provisioning panel and clears the result React was holding — so waiting
  // on "Provider is live" raced the revalidation and reported a provider that
  // had in fact gone live as one that had not. The chooser only offers
  // providers that are complete and not yet live, so its no longer offering
  // this one is the screen saying the same thing and surviving a re-render.
  await expect(
    page
      .getByLabel(/^Provider to make live/i)
      .locator('option')
      .filter({ hasText: provider }),
  ).toHaveCount(0, { timeout: 20_000 });
}

/** Register a service for a provider, through the Phase 7 form. */
async function registerService(
  page: Page,
  options: {
    readonly provider: RegExp;
    readonly service: (typeof PROVIDER_SERVICES)[number];
    readonly asks: readonly RegExp[];
  },
): Promise<string> {
  // Letters, digits and underscores only, 2-32 characters: the registry's own
  // `registryCodeSchema`. The fixture codes carry a hyphen (`CASH-IN`), which
  // the form refuses — so the hyphen becomes an underscore here rather than
  // the fixture being changed, because the fixture is the client's wording.
  const code = `${options.service.code.replace(/-/g, '_')}_${suffix().toUpperCase()}`;

  await visit(page, '/agency/providers');
  await expectNoErrorBoundary(page);

  const form = formWithButton(page, /^register the service$/i);
  await choose(form, /^Provider\*/i, options.provider);
  await form.getByLabel(/^Code\*/i).fill(code);
  await form.getByLabel(/^Name\*/i).fill(`${options.service.name} ${code}`);
  await choose(
    form,
    /^Which way the money goes\*/i,
    new RegExp(`^${options.service.direction}`, 'i'),
  );
  for (const ask of options.asks) await form.getByLabel(ask).check();
  await form
    .getByLabel(/^Most in one transaction/i)
    .fill(String(options.service.maximumAmount));
  await form.getByLabel(/^Because/i).fill('P7X acceptance scenario.');

  await form.getByRole('button', { name: /^register the service$/i }).click();
  await waitForRegister(
    `select code from public.agency_transaction_types where code = $1`,
    [code],
    `service ${code}`,
  );
  return code;
}

/** Open an agent account or a Mobile Money line. */
async function openAccount(
  page: Page,
  options: {
    readonly module: 'banking' | 'mobile_money';
    readonly provider: RegExp;
    readonly tillName: string;
    readonly label?: string;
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
  if (options.label !== undefined) await form.getByLabel(/^Label/i).fill(options.label);
  if (options.bankAccount !== undefined) {
    await form.getByLabel(/account number/i).fill(options.bankAccount);
  }

  await form.getByRole('button', { name: open }).click();
  await expect(form.getByText(/Agent line registered/i)).toBeVisible({
    timeout: 20_000,
  });
}

/** Give the Secretary a counter mandate on a provider's accounts. */
async function mandate(page: Page, provider: RegExp): Promise<void> {
  await visit(page, '/agency/staffing');
  await expectNoErrorBoundary(page);

  const total = await page.getByRole('form', { name: provider }).count();
  expect(total, 'no counter-mandate form for this provider').toBeGreaterThan(0);

  // Re-read the forms after each submission rather than holding an index into
  // them. Authorising revalidates the route, so the list re-renders and an
  // `nth(i)` taken before the first submit points at a detached node — which
  // is how this helper came to wait out a three-minute timeout on a page that
  // had done exactly what it was asked.
  for (let done = 0; done < total; done += 1) {
    const remaining = page
      .getByRole('form', { name: provider })
      .filter({ has: page.getByRole('option', { name: /Namirembe Grace/i }) });
    if ((await remaining.count()) === 0) break;

    const form = remaining.first();
    await choose(form, /^Authorise$/i, /Namirembe Grace/i);
    await form.getByLabel(/^Mandate reference or note/i).fill('P7X counter mandate');
    await form.getByRole('button', { name: /^authorise on this account$/i }).click();
    await expect(page.getByText(/Authorised\. They may now record/i).first()).toBeVisible(
      {
        timeout: 20_000,
      },
    );
  }
}

/** Fund a provider's float line from the branch till. */
async function topUpFloat(
  page: Page,
  till: RegExp,
  amount: number,
  reference: string,
): Promise<void> {
  await visit(page, '/agency/float/replenish');
  await expectNoErrorBoundary(page);

  const form = formWithButton(page, /^record top-up$/i);
  await choose(form, /^Till$/i, till);
  await form.getByLabel(/^Amount \(UGX\)/i).fill(String(amount));
  await choose(form, /^Funded from$/i, /Cash at Hand|Cash at hand/i);
  await form.getByLabel(/^Provider reference$/i).fill(reference);
  await form.getByRole('button', { name: /^record top-up$/i }).click();
  await waitForRegister(
    `select id from public.agency_float_replenishments where provider_reference = $1`,
    [reference],
    `float top-up ${reference}`,
  );
}

/**
 * Record one transaction at the counter, leaving it awaiting verification.
 *
 * Recording writes a draft; sending it for verification is a second
 * deliberate act, which is the control the counter screen's own note
 * describes. A scenario that stopped at "Recorded" would leave the
 * transaction where no verifier can see it.
 */
async function recordAtCounter(
  page: Page,
  options: {
    readonly service: RegExp;
    readonly amount: number;
    readonly fee?: number;
    readonly reference: string;
    readonly till?: RegExp;
    /**
     * Decision OD-5: how the customer's fee crossed the counter. Omitted
     * leaves the control alone, which is what every scenario written before
     * the interface existed did and why none of them had to change. `'none'`
     * chooses *"No fee on this transaction"* explicitly.
     */
    readonly feeMode?: 'deduct_from_payout' | 'collect_separately' | 'none';
    /**
     * What the form is expected to do with this. `recorded` (the default)
     * waits for the draft to reach the register; `refused` must not, because
     * a scenario that asks the counter to break a rule is asserting that no
     * row is ever written — waiting for one would always time out, and the
     * refusal it is testing would be reported as a failure.
     */
    readonly outcome?: 'recorded' | 'refused';
  },
): Promise<void> {
  await visit(page, '/agency/record');
  await expectNoErrorBoundary(page);

  const form = formWithButton(page, /^record transaction$/i);
  const branch = form.getByLabel(/^Branch$/i);
  if ((await branch.count()) > 0) await choose(form, /^Branch$/i, BRANCH);
  await choose(form, /^Service$/i, options.service);

  const till = form.getByLabel(/^Float till$/i);
  if ((await till.count()) > 0) {
    if (options.till !== undefined) {
      await choose(form, /^Float till$/i, options.till);
    } else {
      const first = await till.locator('option').first().getAttribute('value');
      await till.selectOption(first ?? '');
    }
  }

  await form.getByLabel(/^Amount \(UGX\)/i).fill(String(options.amount));

  // The mode before the figure, deliberately: choosing *"No fee on this
  // transaction"* sets the fee back to zero, so a figure typed first would be
  // discarded without saying so. The control is only on a service that pays
  // out — OD-5 gives a deposit no mode, because a deposit's fee is always
  // over and above the amount.
  if (options.feeMode !== undefined) {
    const feeModeSelect = form.getByLabel(/^Customer fee$/i);
    await expect(
      feeModeSelect,
      'the counter form offers no way to say how the customer fee crossed ' +
        'it, so the counter can only ever record the default (OD-5)',
    ).toHaveCount(1, { timeout: 20_000 });
    await feeModeSelect.selectOption(options.feeMode === 'none' ? '' : options.feeMode);
  }

  if (options.fee !== undefined) {
    // Two labels, one field. `record-form.tsx` renders it as *"Fee amount
    // (UGX)"* on a service that pays out and *"Customer fee (UGX)"* on one
    // that takes money in. Matching only the second filled nothing on a
    // withdrawal, and the form then refused the transaction for a fee of
    // zero — correctly, which is how the omission was found.
    const feeField = form.getByLabel(/^(?:Fee amount|Customer fee) \(UGX\)/i);
    if ((await feeField.count()) > 0) await feeField.fill(String(options.fee));
  }
  await form.getByLabel(IDENTIFIER).fill(`ACCT-${suffix().toUpperCase()}`);
  await form.getByLabel(/^Provider reference/i).fill(options.reference);

  await form.getByRole('button', { name: /^record transaction$/i }).click();

  // The same unwaited submission that cost P7X-03 and P7X-19. Here it cost
  // P7X-15: the draft had not been written when `sendForVerification` looked
  // for it in `/agency/history`, so a day of trading that posted perfectly
  // well was reported as a transaction that never happened — and P7X-16 and
  // P7X-18 then failed behind it for want of the commission it earns.
  if ((options.outcome ?? 'recorded') === 'recorded') {
    await waitForRegister(
      `select id from public.agency_transactions where provider_reference = $1`,
      [options.reference],
      `transaction ${options.reference}`,
    );
  }
}

/** Send a recorded draft for verification, from the register. */
async function sendForVerification(page: Page, reference: string): Promise<void> {
  await visit(page, '/agency/history');
  const row = page.getByRole('row').filter({ hasText: reference }).first();
  await expect(row).toBeVisible({ timeout: 20_000 });
  const link = row.getByRole('link').first();
  await link.scrollIntoViewIfNeeded();
  await link.click({ timeout: 20_000 });
  await page.waitForURL(/\/agency\/history\//, { timeout: 20_000 });
  await page.getByRole('button', { name: /^send for verification$/i }).click();
  await expect(page.getByText(/verification|sent/i).first()).toBeVisible({
    timeout: 20_000,
  });
}

/** Verify a recorded transaction as a second officer, which posts it. */
async function verifyAndPost(page: Page, reference: string): Promise<void> {
  await visit(page, '/agency/pending');
  await expectNoErrorBoundary(page);
  const row = page.getByRole('row').filter({ hasText: reference }).first();
  await expect(row).toBeVisible({ timeout: 20_000 });
  const link = row.getByRole('link').first();
  await link.scrollIntoViewIfNeeded();
  await link.click({ timeout: 20_000 });
  await page.waitForURL(/\/agency\/history\//, { timeout: 20_000 });
  await page.getByRole('button', { name: /^verify and post$/i }).click();
  await expect(page.getByText(/posted/i).first()).toBeVisible({ timeout: 20_000 });
}

/** Take a transaction from the counter through to posted, both officers. */
async function tradeOnce(
  browser: Browser,
  options: {
    readonly service: RegExp;
    readonly amount: number;
    readonly fee?: number;
    readonly reference: string;
    readonly till?: RegExp;
    /**
     * Decision OD-5: how the customer's fee crossed the counter. Omitted
     * leaves the control alone, which is what every scenario written before
     * the interface existed did and why none of them had to change. `'none'`
     * chooses *"No fee on this transaction"* explicitly.
     */
    readonly feeMode?: 'deduct_from_payout' | 'collect_separately' | 'none';
  },
): Promise<void> {
  await signedIn(browser, 'secretary', async (page) => {
    await recordAtCounter(page, options);
    await sendForVerification(page, options.reference);
  });
  await signedIn(browser, 'owner', (page) => verifyAndPost(page, options.reference));
}

/**
 * Put opening capital in the branch till — fixture preparation, not a step
 * under test.
 *
 * §4 of the acceptance order permits SQL *"for controlled fixture
 * preparation"*, and this is the case it is for. A float top-up is refused
 * when the till cannot cover it, which is the control working: `/agency/float/
 * replenish` answered *"Cash at Hand — Head Office holds 0 shillings
 * available … which is less than the 2000000 being taken out of it."*
 *
 * The seeded installation's till is spent, so a scenario about float would be
 * asserting against the seed's cash position rather than against the float
 * operations. This does what the business does first — Dr the branch till,
 * Cr `3000 Owner Capital`, for the shortfall only — through `post_journal`,
 * the same function and the same entry type `fixtures.ts` uses for the
 * lending drawer, and for the same stated reason: there is no capital screen
 * that posts owner capital into a till, and inventing one for a test would be
 * inventing a product.
 *
 * Nothing under test is prepared this way. Every float top-up, trade,
 * settlement and refusal below goes through a form.
 */
async function fundBranchTill(atLeast: number): Promise<void> {
  await queryHarness(
    `select public.post_journal(
              b.id, public.business_date(), 'P7X opening capital for the branch',
              'opening_balance', null, null, null,
              jsonb_build_array(
                jsonb_build_object('account_id',
                                   public.branch_cash_account(b.id, 'cash_at_hand'),
                                   'debit', g.shortfall, 'credit', 0),
                jsonb_build_object('account_id', public.ledger_account_by_code('3000'),
                                   'debit', 0, 'credit', g.shortfall)
              ))
       from public.branches b
       cross join lateral (
         select greatest(
                  $1::bigint
                    - public.cash_account_available_balance(
                        public.branch_cash_account(b.id, 'cash_at_hand')),
                  0)::bigint as shortfall
       ) g
      where b.status = 'active' and g.shortfall > 0`,
    [atLeast],
  );
}

/** The journal lines a posted transaction wrote, in account-code order. */
async function linesOf(
  reference: string,
): Promise<
  readonly { readonly code: string; readonly debit: number; readonly credit: number }[]
> {
  const rows = await queryHarness<{ code: string; debit: string; credit: string }>(
    `select la.code, jl.debit::text as debit, jl.credit::text as credit
       from public.agency_transactions t
       join public.journal_lines jl on jl.entry_id = t.journal_entry_id
       join public.ledger_accounts la on la.id = jl.account_id
      where t.provider_reference = $1
      order by la.code, jl.debit desc`,
    [reference],
  );
  return rows.map((r) => ({
    code: r.code,
    debit: Number(r.debit),
    credit: Number(r.credit),
  }));
}

/** The balance a provider's float accounts hold, from the ledger. */
async function floatHeld(providerId: string): Promise<number> {
  const row = await queryHarnessOne<{ balance: string }>(
    `select coalesce(sum(jl.debit - jl.credit), 0)::text as balance
       from public.agency_provider_float_accounts a
       join public.journal_lines jl on jl.account_id = a.ledger_account_id
      where a.provider_id = $1`,
    [providerId],
  );
  return Number(row.balance);
}

/** The whole book's trial balance, as the database computes it. */
async function trialBalance(): Promise<{
  readonly debit: number;
  readonly credit: number;
}> {
  const row = await queryHarnessOne<{ debit: string; credit: string }>(
    `select coalesce(sum(debit), 0)::text as debit,
            coalesce(sum(credit), 0)::text as credit
       from public.journal_lines`,
  );
  return { debit: Number(row.debit), credit: Number(row.credit) };
}

/**
 * The configuration budget, cleared before each scenario.
 *
 * `agency.configure` allows twenty configuration changes in five minutes per
 * officer. These scenarios compress a fortnight of an Owner's configuration
 * into a few minutes, so the counter is cleared between them — the harness
 * standing in for the time a real Owner would have spent reading. Nothing in
 * the product is relaxed: the limit is unchanged and the limiter's own specs
 * still assert that it trips. Four other spec files use this helper the same
 * way.
 */
test.beforeEach(async () => {
  await resetRateLimits();
});

/**
 * Three minutes a scenario rather than Playwright's one.
 *
 * Several of these scenarios are a whole provisioning chain — register,
 * approve the terms, approve the facility, authorize going live, open a line,
 * name a counter officer — each step a page load and a server action against
 * a production build and a real PostgREST. The default sixty seconds is a
 * budget for one act, and a timeout partway through a chain reports the
 * scenario as failing for a reason that is the clock's.
 */
test.setTimeout(180_000);

// ===========================================================================
// P7X-01 … P7X-03, P7X-20, P7X-21, P7X-24 — dynamic provider categories
// ===========================================================================

test.describe('P7X — dynamic provider categories', () => {
  const CAT = 'insurance.category';
  const PRV = 'insurance.provider';

  test('[P7X-01] the Owner registers a category the seeded seven do not cover', async ({
    browser,
  }) => {
    forget('insurance.');
    const category = await signedIn(browser, 'owner', async (page) => {
      const registered = await registerCategory(page, NEW_CATEGORY);

      // The register below the forms, re-read from the database on the
      // revalidation the action triggered. The success alert alone would be
      // the action's own word for it; this is the page's.
      await expect(page.getByText(registered.code, { exact: false }).first()).toBeVisible(
        { timeout: 20_000 },
      );
      await shot(page, 'p7x-01-category-registered');
      remember(CAT, registered.code);
      return registered;
    });

    const row = await queryHarnessOne<{
      agency_module: string;
      is_active: boolean;
      is_system: boolean;
      income: string;
      payable: string;
      directions: string;
    }>(
      `select agency_module, is_active, is_system,
              income_account_code as income, payable_account_code as payable,
              array_to_string(allowed_directions, ',') as directions
         from public.agency_provider_categories where code = $1`,
      [category.code],
    );

    expect(row.agency_module).toBe(NEW_CATEGORY.agencyModule);
    expect(row.income).toBe(NEW_CATEGORY.incomeAccountCode);
    expect(row.payable).toBe(NEW_CATEGORY.payableAccountCode);
    expect(row.is_active).toBe(true);
    // Not a system row: the Owner's own category, which the Owner may retire.
    expect(row.is_system).toBe(false);
    // `allowed_directions` as a restriction, not as a default: the fixture
    // admits `payment` alone, so a category carrying all four would prove
    // nothing about the column.
    expect(row.directions).toBe('payment');

    // §7: "a revision row records who created it and why".
    const revision = await queryHarnessOne<{ n: string; reason: string; who: string }>(
      `select count(*)::text as n,
              coalesce(max(reason), '') as reason,
              coalesce(max(changed_by::text), '') as who
         from public.agency_provider_category_revisions where category_code = $1`,
      [category.code],
    );
    expect(Number(revision.n)).toBeGreaterThanOrEqual(1);
    expect(revision.reason).toMatch(/P7X acceptance scenario/);
    expect(revision.who, 'the revision does not record who made it').not.toBe('');
  });

  test('[P7X-01b] and it is offered when the next provider is registered', async ({
    browser,
  }) => {
    const categoryCode = required(CAT, 'P7X-01');
    // §7: "appears for new providers". A category nobody can see on the
    // provider form is a row, not a feature.
    await signedIn(browser, 'owner', async (page) => {
      await visit(page, '/agency/providers');
      await expectNoErrorBoundary(page);
      const form = formWithButton(page, /^register provider$/i);
      expect(
        await offers(form, /^Category/i, rx(categoryCode)),
        'the new category is not offered on the provider form',
      ).toBe(true);
      await shot(page, 'p7x-01b-category-offered');
    });
  });

  test('[P7X-02] a category whose commission account is a lending account is refused', async ({
    browser,
  }) => {
    const code = `misrouted_${suffix()}`;

    await signedIn(browser, 'owner', async (page) => {
      await visit(page, '/agency/categories');
      await expectNoErrorBoundary(page);

      const form = formWithButton(page, /^register the category$/i);

      // Two ways the requirement can be met, and both are acceptable: the
      // screen may refuse 4100, or it may never offer it. A screen that
      // offered every income account in the chart and then refused most of
      // them would be a screen that teaches the Owner nothing, so the
      // stronger reading is checked first.
      const offered = await offers(
        form,
        /^Commission is recognised in\*/i,
        new RegExp(`^${CATEGORY_WITH_A_LENDING_ACCOUNT.incomeAccountCode}`),
      );

      if (!offered) {
        // Never offered. 4100 Interest Income cannot be chosen at all, which
        // is the constraint `income_account_code ~ '^45[0-9]{2}$'` enforced
        // one layer earlier, where the Owner can see it.
        const codes = await form
          .getByLabel(/^Commission is recognised in\*/i)
          .locator('option')
          .allTextContents();
        const numbers = codes
          .map((o) => /^(\d{4})/.exec(o.trim())?.[1] ?? '')
          .filter((c) => c !== '');
        expect(numbers.length).toBeGreaterThan(0);
        for (const n of numbers) expect(n).toMatch(/^45/);
        await shot(page, 'p7x-02-lending-account-never-offered');
        return;
      }

      // Offered: then it must be refused, and the screen must say why.
      await form.getByLabel(/^Code\*/i).fill(code);
      await form.getByLabel(/^Name\*/i).fill(`Misrouted commissions ${code}`);
      await choose(form, /^Reported under\*/i, /agent banking/i);
      await choose(form, /^Commission is recognised in\*/i, /^4100/);
      await choose(form, /^Owed to the provider on\*/i, /^2290/);
      await form.getByLabel(/^Because\*/i).fill('P7X acceptance scenario.');
      await form.getByRole('button', { name: /^register the category$/i }).click();
      await expect(
        page.getByText(/45|commission|income|refus|cannot|not allowed/i).first(),
      ).toBeVisible({ timeout: 20_000 });
      await shot(page, 'p7x-02-lending-account-refused');
    });

    // Either way, nothing was stored, and no category in the business points
    // a commission at the lending book.
    const stored = await queryHarness<{ code: string }>(
      `select code from public.agency_provider_categories where code = $1`,
      [code],
    );
    expect(stored, 'a category with a lending income account was stored').toEqual([]);

    const misrouted = await queryHarness<{ code: string; income: string }>(
      `select code, income_account_code as income
         from public.agency_provider_categories
        where income_account_code !~ '^45[0-9]{2}$'`,
    );
    expect(misrouted, 'a category points a commission outside the 4500 series').toEqual(
      [],
    );
  });

  test('[P7X-21] the Manager cannot create a category', async ({ browser }) => {
    const before = await queryHarnessOne<{ n: string }>(
      `select count(*)::text as n from public.agency_provider_categories`,
    );

    await signedIn(browser, 'manager', async (page) => {
      await visit(page, '/agency/categories');

      // Refused is refused however the application words it: the screen may
      // not be reachable at all, or it may be readable with no form on it.
      // What must not happen is a Manager registering a category.
      const form = formWithButton(page, /^register the category$/i);
      if ((await form.count()) === 0) {
        await shot(page, 'p7x-21-manager-has-no-form');
        return;
      }

      const code = `mgr_${suffix()}`;
      await form.getByLabel(/^Code\*/i).fill(code);
      await form.getByLabel(/^Name\*/i).fill(`Manager attempt ${code}`);
      await choose(form, /^Reported under\*/i, /agent banking/i);
      await choose(form, /^Commission is recognised in\*/i, /^4570/);
      await choose(form, /^Owed to the provider on\*/i, /^2290/);
      await form.getByLabel(/^Because\*/i).fill('P7X acceptance scenario.');
      await form.getByRole('button', { name: /^register the category$/i }).click();
      await expect(
        page.getByText(/not authorized|not authorised|permission/i).first(),
      ).toBeVisible({ timeout: 20_000 });
      await shot(page, 'p7x-21-manager-refused');
    });

    const after = await queryHarnessOne<{ n: string }>(
      `select count(*)::text as n from public.agency_provider_categories`,
    );
    expect(after.n, 'the Manager created a category').toBe(before.n);
  });

  test('[P7X-03] a provider is registrable against the new category, and usable', async ({
    browser,
  }) => {
    const categoryCode = required(CAT, 'P7X-01');
    const provider = await signedIn(browser, 'owner', async (page) => {
      const registered = await registerProvider(page, {
        name: PROVIDER_ON_A_NEW_CATEGORY.name,
        category: rx(categoryCode),
        // The fixture category admits cash_payable only, so this is the one
        // model it may be registered on — which is the restriction working.
        money: /cash|payable/i,
        commissionBps: PROVIDER_ON_A_NEW_CATEGORY.commissionBps,
      });
      await shot(page, 'p7x-03-provider-on-new-category');
      remember(PRV, registered.code);
      remember(`${PRV}.name`, registered.name);
      remember(`${PRV}.id`, registered.id);
      return registered;
    });

    const row = await queryHarnessOne<{ category: string; module: string }>(
      `select p.category, c.agency_module as module
         from public.agency_service_providers p
         join public.agency_provider_categories c on c.code = p.category
        where p.id = $1`,
      [provider.id],
    );
    expect(row.category).toBe(categoryCode);
    expect(row.module).toBe(NEW_CATEGORY.agencyModule);

    // "Registrable and usable, not merely storable": a service can be
    // configured for it, which is what makes the provider able to trade.
    await signedIn(browser, 'owner', async (page) => {
      await registerService(page, {
        provider: rx(provider.code),
        service: PROVIDER_SERVICES[2]!,
        asks: [/^An account number$/i],
      });
      await shot(page, 'p7x-03-service-on-new-category');
    });

    const service = await queryHarnessOne<{ n: string }>(
      `select count(*)::text as n from public.agency_transaction_types where provider_id = $1`,
      [provider.id],
    );
    expect(Number(service.n)).toBe(1);
  });

  test('[P7X-20] revising a seeded system category is refused, or audited', async ({
    browser,
  }) => {
    const before = await queryHarnessOne<{ module: string }>(
      `select agency_module as module from public.agency_provider_categories
        where code = 'mobile_money'`,
    );
    const revisionsBefore = await queryHarnessOne<{ n: string }>(
      `select count(*)::text as n from public.agency_provider_category_revisions
        where category_code = 'mobile_money'`,
    );

    await signedIn(browser, 'owner', async (page) => {
      await visit(page, '/agency/categories');
      await expectNoErrorBoundary(page);

      const form = formWithButton(page, /^revise the category$/i);
      const reachable = await offers(form, /^Category\*/i, /mobile money/i);

      if (!reachable) {
        // Refused by never being offered. A system category's module cannot
        // be reached from the screen at all.
        await shot(page, 'p7x-20-system-category-not-offered');
        return;
      }

      await choose(form, /^Category\*/i, /mobile money/i);
      const reportedUnder = form.getByLabel(/^Reported under/i);
      if ((await reportedUnder.count()) > 0) {
        await choose(form, /^Reported under/i, /agent banking/i);
      }
      await form.getByLabel(/^Because\*/i).fill('P7X acceptance scenario.');
      await form.getByRole('button', { name: /^revise the category$/i }).click();
      await expect(page.getByText(/revis|refus|not|cannot|system/i).first()).toBeVisible({
        timeout: 20_000,
      });
      await shot(page, 'p7x-20-system-category-revision-attempted');
    });

    const after = await queryHarnessOne<{ module: string }>(
      `select agency_module as module from public.agency_provider_categories
        where code = 'mobile_money'`,
    );
    const revisionsAfter = await queryHarnessOne<{ n: string }>(
      `select count(*)::text as n from public.agency_provider_category_revisions
        where category_code = 'mobile_money'`,
    );

    // §7: "Either refused, or recorded ... with before and after. What must
    // not happen is the module changing out from under a posted transaction
    // with no audit trail."
    if (after.module === before.module) {
      // Refused. Nothing changed, which satisfies the first branch.
      expect(after.module).toBe(before.module);
    } else {
      expect(
        Number(revisionsAfter.n),
        'the module changed with no revision row recording it',
      ).toBeGreaterThan(Number(revisionsBefore.n));
      const recorded = await queryHarnessOne<{ before: string; after: string }>(
        `select coalesce(previous_agency_module, '') as before,
                coalesce(new_agency_module, '') as after
           from public.agency_provider_category_revisions
          where category_code = 'mobile_money'
          order by revision desc limit 1`,
      );
      expect(recorded.before).toBe(before.module);
      expect(recorded.after).toBe(after.module);
    }
  });

  test('[P7X-23] the seeded provisional providers are untouched', async () => {
    // Phase 7 §6 requires that the system work with none of the seeded
    // providers active and that none be deleted. The nine the migrations seed
    // are named here rather than counted, because the harness adds
    // demonstration rows of its own and a count would assert the harness.
    const seeded = [
      'AIRTEL_MONEY',
      'DSTV',
      'GOTV',
      'LYCAMOBILE',
      'MTN_MOMO',
      'NWSC',
      'SCHOOL_FEES',
      'STANBIC',
      'UEDCL',
    ];

    const rows = await queryHarness<{
      code: string;
      is_provisional: boolean;
      is_active: boolean;
    }>(
      `select code, is_provisional, is_active
         from public.agency_service_providers
        where code = any($1::text[]) order by code`,
      [seeded],
    );

    expect(
      rows.map((r) => r.code),
      'a migration-seeded provisional provider is missing',
    ).toEqual([...seeded].sort());
    for (const row of rows) {
      expect(row.is_provisional, `${row.code} is no longer provisional`).toBe(true);
      expect(row.is_active, `${row.code} has been activated`).toBe(false);
    }
  });

  test('[P7X-24] deactivating a category keeps its providers working', async ({
    browser,
  }) => {
    const categoryCode = required(CAT, 'P7X-01');
    const provider = recallProvider(PRV, 'P7X-03');
    await signedIn(browser, 'owner', async (page) => {
      await visit(page, '/agency/categories');
      await expectNoErrorBoundary(page);

      // The retirement form is the third on this screen; its submit button
      // says "Apply", so it is found by the heading's own words instead.
      const form = page
        .locator('form')
        .filter({ has: page.getByLabel(/^Set it to\*/i) })
        .first();
      expect(await form.count(), 'no form retires a category').toBeGreaterThan(0);
      await choose(form, /^Category\*/i, rx(categoryCode));
      await choose(form, /^Set it to\*/i, /^Retired —/i);
      await form.getByLabel(/^Because\*/i).fill('P7X acceptance scenario.');
      await form.getByRole('button', { name: /^apply$/i }).click();
      await expect(page.getByText(/retir|withdraw|not offered/i).first()).toBeVisible({
        timeout: 20_000,
      });
      await shot(page, 'p7x-24-category-retired');
    });

    const row = await queryHarnessOne<{ is_active: boolean }>(
      `select is_active from public.agency_provider_categories where code = $1`,
      [categoryCode],
    );
    expect(row.is_active, 'the category was not retired').toBe(false);

    // §7: "Existing providers keep working; the category stops being offered
    // for new ones. A category that disappeared would orphan live providers."
    const kept = await queryHarnessOne<{ category: string }>(
      `select category from public.agency_service_providers where id = $1`,
      [provider.id],
    );
    expect(kept.category).toBe(categoryCode);

    await signedIn(browser, 'owner', async (page) => {
      await visit(page, '/agency/providers');
      await expectNoErrorBoundary(page);

      // The retired category is gone from the registration chooser.
      const register = formWithButton(page, /^register provider$/i);
      expect(
        await offers(register, /^Category/i, rx(categoryCode)),
        'a retired category is still offered for a new provider',
      ).toBe(false);

      // And the provider registered under it is still on the register, named
      // rather than orphaned.
      await expect(page.getByText(provider.code, { exact: false }).first()).toBeVisible();
      await shot(page, 'p7x-24-provider-survives-retirement');
    });
  });
});

// ===========================================================================
// P7X-04, P7X-23b — a previously unknown banking provider
// ===========================================================================

test.describe('P7X — a previously unknown banking provider', () => {
  const CAT = 'bank.category';
  const PRV = 'bank.provider';

  test('[P7X-04a] the Owner registers a banking category for it', async ({ browser }) => {
    forget('bank.');
    await signedIn(browser, 'owner', async (page) => {
      // The bank's own category, so the provider is new in substance and not
      // only in name: a provider under one of the seeded seven would prove
      // nothing about registering a partner the system has never heard of.
      const category = await registerCategory(page, {
        ...NEW_CATEGORY,
        code: 'agent_bank',
        name: 'Partner agency banking',
        allowsProviderFloat: true,
        allowsCashPayable: true,
        allowedDirections: ['deposit', 'withdrawal'],
        incomeAccountCode: '4520',
        payableAccountCode: '2220',
      });
      await expect(page.getByText(category.code, { exact: false }).first()).toBeVisible({
        timeout: 20_000,
      });
      remember(CAT, category.code);
    });
  });

  test('[P7X-04] the Manager registers the bank; it is provisional and inactive', async ({
    browser,
  }) => {
    const categoryCode = required(CAT, 'P7X-04a');

    const provider = await signedIn(browser, 'manager', async (page) => {
      await visit(page, '/agency/providers');
      await expectNoErrorBoundary(page);

      const form = formWithButton(page, /^register provider$/i);
      expect(
        await form.count(),
        'the Manager cannot reach the provider registration form',
      ).toBeGreaterThan(0);

      const registered = await registerProvider(page, {
        name: NEW_BANK.name,
        category: rx(categoryCode),
        money: /Electronic float|float/i,
        commissionBps: NEW_BANK.commissionBps,
      });
      remember(PRV, registered.code);
      remember(`${PRV}.name`, registered.name);
      remember(`${PRV}.id`, registered.id);
      await shot(page, 'p7x-04-manager-registers-bank');
      return registered;
    });

    const row = await queryHarnessOne<{
      is_provisional: boolean;
      is_active: boolean;
      name: string;
      bps: string | null;
    }>(
      `select is_provisional, is_active, name, commission_rate_bps::text as bps
         from public.agency_service_providers where id = $1`,
      [provider.id],
    );
    // §7: "Registered provisional and inactive by the Manager."
    expect(row.is_provisional, 'the Manager registered a non-provisional provider').toBe(
      true,
    );
    expect(row.is_active, 'the Manager registered a provider already live').toBe(false);
    expect(row.name).toContain(NEW_BANK.name);
    expect(Number(row.bps)).toBe(NEW_BANK.commissionBps);
  });

  test('[P7X-04b] the Manager cannot approve the terms they registered (SD001)', async ({
    browser,
  }) => {
    const provider = recallProvider(PRV, 'P7X-04');
    await signedIn(browser, 'manager', async (page) => {
      await visit(page, '/agency/providers');

      const form = formWithButton(page, /^approve terms$/i);
      if ((await form.count()) === 0) {
        // The screen does not offer the Manager the approval at all, which is
        // the same control held one layer earlier.
        await shot(page, 'p7x-04b-manager-has-no-approval');
      } else {
        const offered = await offers(
          form,
          /^Provider whose terms to approve/i,
          rx(provider.name),
        );
        if (offered) {
          await approveTerms(page, rx(provider.name), `${provider.code}-SD001`);
          await expect(
            page.getByText(/not authorized|not authorised|permission|cannot/i).first(),
          ).toBeVisible({ timeout: 20_000 });
        }
        await shot(page, 'p7x-04b-manager-refused-approval');
      }
    });

    const row = await queryHarnessOne<{ is_provisional: boolean }>(
      `select is_provisional from public.agency_service_providers where id = $1`,
      [provider.id],
    );
    expect(
      row.is_provisional,
      'the Manager approved the terms of a provider they registered themselves',
    ).toBe(true);
  });

  test('[P7X-04c] the Owner approves the terms, and the bank becomes usable', async ({
    browser,
  }) => {
    const provider = recallProvider(PRV, 'P7X-04');
    const reference = `${provider.code}-AGR-1`;

    await signedIn(browser, 'owner', async (page) => {
      await approveTerms(page, rx(provider.name), reference);
      await expect(page.getByText(/approved|terms/i).first()).toBeVisible({
        timeout: 20_000,
      });
      await shot(page, 'p7x-04c-owner-approves-terms');
    });

    const row = await queryHarnessOne<{
      is_provisional: boolean;
      terms_reference: string | null;
      approved_by: string | null;
    }>(
      `select is_provisional, terms_reference, terms_approved_by::text as approved_by
         from public.agency_service_providers where id = $1`,
      [provider.id],
    );
    expect(row.is_provisional, 'the terms were not approved').toBe(false);
    expect(row.terms_reference).toBe(reference);
    expect(row.approved_by, 'no officer is recorded as having approved').not.toBeNull();

    // The approver is not the registrar. SD001 is the control, and the
    // database is where it is kept.
    const sameHand = await queryHarness<{ code: string }>(
      `select code from public.agency_service_providers
        where id = $1 and terms_approved_by = registered_by`,
      [provider.id],
    );
    expect(sameHand, 'the same officer registered and approved the provider').toEqual([]);
  });
});

// ===========================================================================
// P7X-05, P7X-25 — a previously unknown Mobile Money provider,
// and the dynamic Mobile Money category dashboard
// ===========================================================================

/**
 * One chain, declared as a plain `describe` rather than `describe.serial`.
 *
 * `.serial` skips the rest of a chain once one test fails, and an acceptance
 * matrix needs all twenty-five outcomes — including the ones that fail. With
 * `workers: 1` and `fullyParallel: false` the tests still run in declaration
 * order, so the state each one builds is there for the next; each dependent
 * scenario says which setup step it needs, so a missing precondition reports
 * itself rather than looking like the requirement failing.
 */
test.describe('P7X — a previously unknown Mobile Money provider', () => {
  const CAT = 'wallet.category';
  const PRV = 'wallet.provider';
  const TILL = 'wallet.till';

  test('[P7X-05a] the Owner registers a Mobile Money category', async ({ browser }) => {
    forget('wallet.');
    const category = await signedIn(browser, 'owner', async (page) => {
      const registered = await registerCategory(page, NEW_WALLET_CATEGORY);
      await expect(page.getByText(registered.code, { exact: false }).first()).toBeVisible(
        { timeout: 20_000 },
      );
      await shot(page, 'p7x-05a-wallet-category');
      remember(CAT, registered.code);
      return registered;
    });

    const row = await queryHarnessOne<{ module: string }>(
      `select agency_module as module from public.agency_provider_categories where code = $1`,
      [category.code],
    );
    expect(row.module).toBe('mobile_money');
  });

  test('[P7X-05] the Manager registers the wallet and the Owners bring it live', async ({
    browser,
  }) => {
    const categoryCode = required(CAT, 'P7X-05a');

    const provider = await signedIn(browser, 'manager', async (page) => {
      const registered = await registerProvider(page, {
        name: NEW_WALLET.name,
        category: rx(categoryCode),
        money: /Electronic float|float/i,
        commissionBps: NEW_WALLET.commissionBps,
      });
      await shot(page, 'p7x-05-manager-registers-wallet');
      remember(PRV, registered.code);
      remember(`${PRV}.name`, registered.name);
      remember(`${PRV}.id`, registered.id);
      return registered;
    });

    // Terms and the facility, by the Owner who did not register it.
    await signedIn(browser, 'owner', async (page) => {
      await approveTerms(page, rx(provider.name), `${provider.code}-AGR`);
      await approveFacility(page, rx(provider.name), '10000000', `${provider.code}-FAC`);
    });

    const row = await queryHarnessOne<{
      category: string;
      module: string;
      is_provisional: boolean;
      facility: string | null;
    }>(
      `select p.category, c.agency_module as module, p.is_provisional,
              p.float_facility_limit::text as facility
         from public.agency_service_providers p
         join public.agency_provider_categories c on c.code = p.category
        where p.id = $1`,
      [provider.id],
    );
    expect(row.module).toBe('mobile_money');
    expect(row.is_provisional, 'the terms were not approved').toBe(false);
    expect(row.facility, 'no float facility was approved').not.toBeNull();
  });

  test('[P7X-05b] a service, a line, and the Owners bring it live', async ({
    browser,
  }) => {
    const provider = recallProvider(PRV, 'P7X-05');
    // Lower-case letters, digits, hyphens and underscores: the till-name
    // rule, which names the ledger account the line posts to.
    const till = `kira-line-${suffix()}`;
    remember(TILL, till);
    await signedIn(browser, 'owner', async (page) => {
      // The order the activation guard requires, and it is the business's own
      // order rather than the test's convenience: a partner cannot be
      // authorized to trade before there is a service with an agreed ceiling
      // and an account to transact through.
      await registerService(page, {
        provider: rx(provider.code),
        service: PROVIDER_SERVICES[0]!,
        asks: [/^An account number$/i],
      });
      await openAccount(page, {
        module: 'mobile_money',
        provider: rx(provider.code),
        tillName: till,
        label: 'Kira head office line',
      });
      await shot(page, 'p7x-05b-line-opened');

      // The module's own line register, which reads `agency_module` and is
      // therefore the control for the next two scenarios: it proves the
      // provider really is in the Mobile Money module, so a money screen that
      // cannot find it is the money screen's defect and not the data's.
      await visit(page, '/agency/lines?module=mobile_money');
      await expectNoErrorBoundary(page);
      // By the float ledger account the line posts to, which is the one
      // string on this page that is both visible and unambiguously this
      // provider's: `1320.<code>.<branch>.<till>`.
      //
      // Not `getByText(provider.name).first()`. The provider is also an
      // <option> inside the "Open an agent line" chooser, options come first
      // in the document, and an <option> is not a visible element — so that
      // assertion failed while the card it was looking for was on the page.
      // Track B's own suite records meeting the same trap on this screen.
      await expect(
        page.getByText(new RegExp(`1320\\.${provider.code}\\.`)).first(),
      ).toBeVisible({ timeout: 20_000 });
      await shot(page, 'p7x-05b-line-in-module-register');
    });

    // Going live is the other Owner's act — the two-officer control, not an
    // inconvenience.
    await signedIn(browser, 'owner2', (page) =>
      makeLive(page, rx(provider.name), `${provider.code}-BOARD`),
    );

    // Scoped to the till this run opened. A count of the provider's lines
    // would be a count of how many times this suite has been run against the
    // stack, which is the harness and not the product.
    const line = await queryHarnessOne<{ n: string }>(
      `select count(*)::text as n from public.agency_provider_float_accounts
        where provider_id = $1 and till_name = $2 and status = 'active'`,
      [provider.id, till],
    );
    expect(Number(line.n), 'the line this run opened is not active').toBe(1);

    const live = await queryHarnessOne<{ is_active: boolean }>(
      `select is_active from public.agency_service_providers where id = $1`,
      [provider.id],
    );
    expect(live.is_active, 'the provider was not brought live').toBe(true);
  });

  test('[P7X-05c] it appears in the Mobile Money module and in no other', async ({
    browser,
  }) => {
    const provider = recallProvider(PRV, 'P7X-05');
    await signedIn(browser, 'owner', async (page) => {
      // Not in the other module's register — the half of §7 that holds.
      await visit(page, '/agency/banking');
      await expectNoErrorBoundary(page);
      await expect(page.getByText(provider.code, { exact: false })).toHaveCount(0);
      await shot(page, 'p7x-05c-wallet-not-in-banking');

      // And in its own module's money dashboard, which is the half that does
      // not: `/agency/money` calls both `getAgencyMoneyConsolidated` and
      // `getAgencyMoneyDashboard` with `categories: ['mobile_money']` — the
      // category *code*, not the module — so a provider in a category the
      // Owner registered is filtered out of the module it belongs to.
      await visit(page, '/agency/money');
      await expectNoErrorBoundary(page);
      await shot(page, 'p7x-05c-money-dashboard');
      await expect(
        page.getByText(provider.name, { exact: false }).first(),
        'the Mobile Money dashboard does not list a provider in an ' +
          'Owner-registered Mobile Money category: /agency/money filters by the ' +
          "category code literal 'mobile_money' instead of by agency_module",
      ).toBeVisible({ timeout: 20_000 });
    });
  });

  test('[P7X-25] the money page opens for a provider in an Owner-made Mobile Money category', async ({
    browser,
  }) => {
    const provider = recallProvider(PRV, 'P7X-05');
    /**
     * The scenario §7 records as a confirmed latent defect on the certified
     * integration head, and the one it says the final integration cannot
     * close without. `app/(app)/agency/money/[providerCode]/page.tsx` decides
     * module membership by comparing the category **code** against the literal
     * `'mobile_money'`, in three places — so a provider in a category the
     * Owner registered is correctly listed by every screen that reads
     * `agency_module`, and its own page returns 404.
     *
     * This exercises it against a genuinely new category, which is what §6 of
     * the acceptance order asks for. The assertion is the requirement, not the
     * behaviour.
     */
    await signedIn(browser, 'owner', async (page) => {
      const response = await page.goto(`/agency/money/${provider.code}`);
      const status = response?.status() ?? 0;
      await shot(page, 'p7x-25-money-page-for-new-category');

      expect(
        status,
        `GET /agency/money/${provider.code} returned ${String(status)}. ` +
          'A provider in an Owner-registered Mobile Money category must have ' +
          'its own money page; deciding the module by the category code ' +
          'literal is the defect in PHASE-7-INDEPENDENT-REVIEW.md §6, still ' +
          'uncorrected at Phase 7 checkpoint 3907cd1.',
      ).toBeLessThan(400);

      await expectNoErrorBoundary(page);
      await expect(page.getByText(provider.name, { exact: false }).first()).toBeVisible({
        timeout: 20_000,
      });
    });
  });
});

// ===========================================================================
// P7X-06, P7X-12, P7X-13, P7X-14 — several accounts on one provider, and float
// ===========================================================================

test.describe('P7X — multiple accounts, electronic float and its floor', () => {
  const CAT = 'float.category';
  const PRV = 'float.provider';
  const T1 = 'float.till1';
  const T2 = 'float.till2';
  const SVC = 'float.service';

  test('[P7X-06a] a float category, a provider and two accounts on it', async ({
    browser,
  }) => {
    forget('float.');

    const till1 = `p7x-head-${suffix()}`;
    const till2 = `p7x-second-${suffix()}`;
    remember(T1, till1);
    remember(T2, till2);

    const categoryCode = await signedIn(browser, 'owner', async (page) => {
      const category = await registerCategory(page, {
        ...NEW_WALLET_CATEGORY,
        code: 'two_tills',
        name: 'Two-till wallet agency',
      });
      remember(CAT, category.code);
      return category.code;
    });

    // The Manager registers the partner and an Owner approves it. Not one
    // officer doing both: `agency_provider_terms_approval_guard` refuses that
    // with "You cannot approve or verify your own work", which is SD001 and
    // the control P7X-04b asserts in its own right.
    const provider = await signedIn(browser, 'manager', async (page) => {
      const registered = await registerProvider(page, {
        name: 'Nalubaale Wallet Services',
        category: rx(categoryCode),
        money: /Electronic float|float/i,
        commissionBps: MONEY.commissionBps,
      });
      remember(PRV, registered.code);
      remember(`${PRV}.name`, registered.name);
      remember(`${PRV}.id`, registered.id);
      return registered;
    });

    await signedIn(browser, 'owner', async (page) => {
      await approveTerms(page, rx(provider.name), `${provider.code}-AGR`);
      await approveFacility(page, rx(provider.name), '20000000', `${provider.code}-FAC`);
      remember(
        SVC,
        await registerService(page, {
          provider: rx(provider.code),
          service: PROVIDER_SERVICES[0]!,
          asks: [/^An account number$/i],
        }),
      );

      // §7's "multiple bank agency accounts" and "multiple Mobile Money
      // lines", which is the whole of the requirement: a provider with one
      // account proves nothing about whether the posting engine keeps two
      // apart. The two fixture accounts differ in their opening float and in
      // their low-balance floor.
      await openAccount(page, {
        module: 'mobile_money',
        provider: rx(provider.code),
        tillName: till1,
        label: PROVIDER_ACCOUNTS[0]!.label,
      });
      await openAccount(page, {
        module: 'mobile_money',
        provider: rx(provider.code),
        tillName: till2,
        label: PROVIDER_ACCOUNTS[1]!.label,
      });
      await shot(page, 'p7x-06a-two-lines-open');
    });

    await signedIn(browser, 'owner2', (page) =>
      makeLive(page, rx(provider.name), `${provider.code}-BOARD`),
    );

    const rows = await queryHarness<{ till_name: string; code: string }>(
      `select a.till_name, la.code
         from public.agency_provider_float_accounts a
         join public.ledger_accounts la on la.id = a.ledger_account_id
        where a.provider_id = $1 and a.status = 'active'
        order by a.till_name`,
      [provider.id],
    );
    expect(rows.map((r) => r.till_name).sort()).toEqual([till1, till2].sort());

    // Two accounts, two ledger accounts. One shared account would make the
    // two lines indistinguishable in the books, which is the thing §7 is
    // about.
    expect(
      new Set(rows.map((r) => r.code)).size,
      'the two lines share a ledger account',
    ).toBe(2);
  });

  test('[P7X-12] topping up one line raises that line and recognises no income', async ({
    browser,
  }) => {
    const provider = recallProvider(PRV, 'P7X-06a');
    const till1 = required(T1, 'P7X-06a');

    // The seeded till is spent, and a top-up it cannot cover is refused —
    // which is the control working, and not what this scenario is about.
    await fundBranchTill(MONEY.floatTopUp + MONEY.tradingVolume + 1_000_000);

    const before = await floatHeld(provider.id);
    const reference = ref('TOPUP');

    await signedIn(browser, 'owner', async (page) => {
      await topUpFloat(page, rx(till1), MONEY.floatTopUp, reference);
      await expect(page.getByText(/Float replenished/i)).toBeVisible({
        timeout: 20_000,
      });
      await shot(page, 'p7x-12-float-topped-up');
    });

    // "Float rises by the exact amount."
    expect(await floatHeld(provider.id)).toBe(before + MONEY.floatTopUp);

    // "The journal moves cash to the float asset; no income is recognised on
    // a top-up." A top-up that credited commission would overstate income
    // before a single customer had been served.
    const lines = await queryHarness<{ code: string; debit: string; credit: string }>(
      `select la.code, jl.debit::text as debit, jl.credit::text as credit
         from public.agency_float_replenishments m
         join public.journal_lines jl on jl.entry_id = m.journal_entry_id
         join public.ledger_accounts la on la.id = jl.account_id
        where m.provider_reference = $1`,
      [reference],
    );
    expect(lines.length, 'the top-up wrote no journal').toBeGreaterThan(0);

    const debits = lines.reduce((sum, l) => sum + Number(l.debit), 0);
    const credits = lines.reduce((sum, l) => sum + Number(l.credit), 0);
    expect(debits, 'the top-up journal does not balance').toBe(credits);
    expect(debits).toBe(MONEY.floatTopUp);

    for (const line of lines) {
      expect(line.code, `the top-up touched income account ${line.code}`).not.toMatch(
        /^4/,
      );
    }

    // And the other line is untouched. §7's segregation requirement, read at
    // the level of two accounts on one provider.
    const other = await queryHarnessOne<{ balance: string }>(
      `select coalesce(sum(jl.debit - jl.credit), 0)::text as balance
         from public.agency_provider_float_accounts a
         join public.journal_lines jl on jl.account_id = a.ledger_account_id
        where a.provider_id = $1 and a.till_name <> $2`,
      [provider.id, till1],
    );
    expect(Number(other.balance), 'a top-up on one line moved the other').toBe(0);
  });

  test('[P7X-06] the two lines carry their own low-balance floors', async ({
    browser,
  }) => {
    /**
     * §7: *"Both lines post independently; the low-balance warning fires on
     * the tight line while the other stays quiet. A single shared threshold
     * would make the two indistinguishable."*
     *
     * The fixture gives the two accounts floors of 500,000 and 1,000,000.
     *
     * ## What changed here, and why
     *
     * This scenario used to ask only whether a floor form *offered* either
     * line, against a field labelled `Cash account*`. That recorded QA-D2:
     * `/settings/payments` set a floor per cash account **kind**, every
     * provider float line shares the kind `agency_float`, and so two lines of
     * one provider could not be given different floors —
     * `set_low_balance_threshold(p_cash_kind, p_account_id, …)` took an
     * account and no screen passed one.
     *
     * Track B has since added the account chooser. It is **optional** and
     * labelled **"One account only"**, not required and labelled "Cash
     * account", so the old locator could never match it and the scenario
     * would have gone on reporting a corrected defect as open. Rather than
     * re-point the locator and still assert nothing, this now does the thing
     * the requirement is about: it sets **two different floors through the
     * screen** and reads them back from the register. That is a stronger
     * test than the one it replaces, and it is the one that can tell a fixed
     * QA-D2 from an unfixed one.
     */
    const provider = recallProvider(PRV, 'P7X-06a');
    const till1 = required(T1, 'P7X-06a');
    const till2 = required(T2, 'P7X-06a');

    const lines = await queryHarness<{
      till_name: string;
      code: string;
      account_id: string;
    }>(
      `select a.till_name, la.code, la.id::text as account_id
         from public.agency_provider_float_accounts a
         join public.ledger_accounts la on la.id = a.ledger_account_id
        where a.provider_id = $1 order by a.till_name`,
      [provider.id],
    );
    expect(lines.length, 'P7X-06a did not leave two lines on the provider').toBe(2);

    const wanted = new Map<string, number>([
      [till1, PROVIDER_ACCOUNTS[0]!.lowBalanceThreshold],
      [till2, PROVIDER_ACCOUNTS[1]!.lowBalanceThreshold],
    ]);

    await signedIn(browser, 'owner', async (page) => {
      for (const line of lines) {
        const threshold = wanted.get(line.till_name);
        expect(threshold, `no fixture floor for till ${line.till_name}`).toBeDefined();

        await visit(page, '/settings/payments');
        await expectNoErrorBoundary(page);

        const form = formWithButton(page, /^set the floor$/i);
        expect(
          await form.count(),
          'no screen sets a low-balance floor at all: /settings/payments ' +
            'offers no "Set the floor" form',
        ).toBeGreaterThan(0);

        await choose(form, /^Cash account kind/i, /agency_float/i);
        // The optional account chooser QA-D2 asked for. Matched on the
        // ledger account's own code, which begins the option's label, so
        // this does not depend on how the line was named.
        await choose(form, /^One account only/i, rx(line.code));
        await form.getByLabel(/^Running low below/i).fill(String(threshold));
        await form.getByLabel(/^Because/i).fill('P7X acceptance scenario.');
        await form.getByRole('button', { name: /^set the floor$/i }).click();

        await waitForRegister(
          `select id from public.finance_low_balance_thresholds
            where account_id = $1 and threshold = $2`,
          [line.account_id, threshold],
          `floor of ${String(threshold)} on ${line.till_name}`,
        );
      }

      await shot(page, 'p7x-06-low-balance-register');
    });

    const floors = await queryHarness<{ till_name: string; threshold: string }>(
      `select a.till_name, t.threshold::text as threshold
         from public.agency_provider_float_accounts a
         join public.finance_low_balance_thresholds t
           on t.account_id = a.ledger_account_id
        where a.provider_id = $1 order by a.till_name`,
      [provider.id],
    );
    expect(floors.length, 'the two lines do not both carry a floor of their own').toBe(2);
    expect(
      new Set(floors.map((f) => f.threshold)).size,
      'the two lines do not carry different floors, so a warning on one ' +
        'could not be told from a warning on the other',
    ).toBe(2);
    for (const floor of floors) {
      expect(Number(floor.threshold)).toBe(wanted.get(floor.till_name));
    }
  });

  test('[P7X-13] trading draws the float down line by line', async ({ browser }) => {
    const provider = recallProvider(PRV, 'P7X-06a');
    const till1 = required(T1, 'P7X-06a');
    const service = required(SVC, 'P7X-06a');

    await signedIn(browser, 'owner', (page) => mandate(page, rx(provider.name)));

    const before = await floatHeld(provider.id);
    const reference = ref('TRADE');

    await tradeOnce(browser, {
      service: rx(service),
      amount: MONEY.tradingVolume,
      reference,
      till: rx(till1),
    });

    // §7: *"Float falls transaction by transaction."* It falls, and that is
    // the right direction: a customer deposit at an agency counter is the
    // customer handing over cash and the agent sending electronic money the
    // other way, so the till rises and the float is spent. The first draft of
    // this assertion expected a rise and was wrong; the application was not.
    const after = await floatHeld(provider.id);
    expect(
      after,
      'a customer deposit did not draw the float down by the amount deposited',
    ).toBe(before - MONEY.tradingVolume);

    // The journal balances, line by line, which is the only reading that
    // makes the figure above evidence rather than a coincidence.
    const lines = await linesOf(reference);
    expect(lines.length, 'the posted transaction wrote no journal').toBeGreaterThan(0);
    const debits = lines.reduce((sum, l) => sum + l.debit, 0);
    const credits = lines.reduce((sum, l) => sum + l.credit, 0);
    expect(debits, 'the transaction journal does not balance').toBe(credits);

    const book = await trialBalance();
    expect(book.debit, 'the trial balance no longer balances').toBe(book.credit);
  });

  test('[P7X-14] a withdrawal larger than the float holds is refused', async ({
    browser,
  }) => {
    const provider = recallProvider(PRV, 'P7X-06a');
    const till1 = required(T1, 'P7X-06a');

    // A withdrawal service on the same provider, so the refusal is about the
    // money and not about the direction.
    const service = await signedIn(browser, 'owner', (page) =>
      registerService(page, {
        provider: rx(provider.code),
        service: { ...PROVIDER_SERVICES[1]!, maximumAmount: 99_999_999 },
        asks: [/^An account number$/i],
      }),
    );

    const before = await floatHeld(provider.id);
    const reference = ref('OVERDRAWN');

    await signedIn(browser, 'secretary', async (page) => {
      await recordAtCounter(page, {
        service: rx(service),
        amount: MONEY.overdrawnWithdrawal,
        reference,
        till: rx(till1),
      });
      // The same control Phase 10 F-06 proves for the lending drawer, on the
      // agency till: refused, and the screen says what it could not cover.
      await expect(
        page
          .getByText(
            /insufficient|not enough|cannot cover|exceeds|too (?:much|large)|float/i,
          )
          .first(),
      ).toBeVisible({ timeout: 20_000 });
      await shot(page, 'p7x-14-overdrawn-withdrawal-refused');
    });

    // Refused and nothing posted. A refusal that still wrote a journal would
    // be worse than no control at all.
    expect(await floatHeld(provider.id), 'a refused withdrawal moved the float').toBe(
      before,
    );
    const posted = await queryHarness<{ status: string }>(
      `select status from public.agency_transactions
        where provider_reference = $1 and status = 'posted'`,
      [reference],
    );
    expect(posted, 'a refused withdrawal was posted anyway').toEqual([]);

    const book = await trialBalance();
    expect(book.debit).toBe(book.credit);
  });
});

// ===========================================================================
// P7X-07, P7X-08, P7X-09, P7X-22 — a cash account kind, a payment channel,
// and a repayment that reaches the new account and no other
// ===========================================================================

test.describe('P7X — dynamic cash account kinds and payment channels', () => {
  const KIND = 'f17.kind';
  const CHANNEL = 'f17.channel';
  const CHANNEL_NAME = 'f17.channelName';

  test('[P7X-07] the Owner registers a cash account kind, and a branch account appears', async ({
    browser,
  }) => {
    forget('f17.');
    const code = `${NEW_CASH_KIND.code}_${suffix()}`;
    const name = `${NEW_CASH_KIND.name} ${code}`;
    remember(KIND, code);
    remember(`${KIND}.name`, name);

    // `cash_account_kinds` carries `unique (account_code_prefix)` — correctly,
    // since two kinds sharing a prefix would collide on account codes. So the
    // fixture cannot hard-code 1060: a second run of this suite on the same
    // database would be refused for a reason that is not the scenario. Read
    // the taken prefixes and take the next free one in the current-asset band.
    const taken = new Set(
      (
        await queryHarness<{ prefix: string }>(
          `select account_code_prefix as prefix from public.cash_account_kinds`,
        )
      ).map((row) => row.prefix),
    );
    const prefix = Array.from({ length: 40 }, (_, i) => String(1060 + i)).find(
      (candidate) => !taken.has(candidate),
    );
    expect(prefix, 'no free current-asset prefix in 1060-1099').toBeDefined();

    await signedIn(browser, 'owner', async (page) => {
      await visit(page, '/settings/payments');
      await expectNoErrorBoundary(page);

      const form = formWithButton(page, /^register the cash account$/i);
      await form.getByLabel(/^Code\*/i).fill(code);
      await form.getByLabel(/^Name\*/i).fill(name);
      // The 1000 series is current assets; the application assigns the number.
      await form.getByLabel(/^Chart of accounts prefix/i).fill(prefix ?? '');
      await form.getByLabel(/^Each branch gets its own account/i).check();
      await form.getByLabel(/^At most one account per branch/i).check();
      await form.getByLabel(/^Because\*/i).fill('P7X acceptance scenario.');

      await form.getByRole('button', { name: /^register the cash account$/i }).click();
      await expect(page.getByText(/Cash kind registered/i)).toBeVisible({
        timeout: 20_000,
      });
      await shot(page, 'p7x-07-cash-kind-registered');
    });

    const kind = await queryHarnessOne<{ prefix: string; is_active: boolean }>(
      `select account_code_prefix as prefix, is_active
         from public.cash_account_kinds where code = $1`,
      [code],
    );
    expect(kind.is_active).toBe(true);
    expect(kind.prefix).toBe(prefix);

    // §7: *"a branch cash account is created for it. Asserted by name, not by
    // code: the application assigns `1060-BR…` and a fixture naming a code
    // would assert a numbering scheme."*
    const accounts = await queryHarness<{ code: string; name: string; type: string }>(
      `select code, name, account_type as type from public.ledger_accounts
        where cash_kind = $1`,
      [code],
    );
    expect(accounts.length, 'no branch cash account was created for the kind').toBe(1);
    expect(accounts[0]!.name).toContain(name);
    expect(accounts[0]!.type).toBe('asset');
    expect(accounts[0]!.code).toMatch(new RegExp(`^${prefix ?? ''}`));
  });

  test('[P7X-22] the Manager cannot create a payment channel', async ({ browser }) => {
    const before = await queryHarnessOne<{ n: string }>(
      `select count(*)::text as n from public.payment_channels`,
    );

    await signedIn(browser, 'manager', async (page) => {
      await visit(page, '/settings/payments');

      const form = formWithButton(page, /^register the method$/i);
      if ((await form.count()) === 0) {
        await shot(page, 'p7x-22-manager-has-no-register');
        return;
      }

      const code = `mgr_${suffix()}`;
      await form.getByLabel(/^Code\*/i).fill(code);
      await form.getByLabel(/^Name\*/i).fill(`Manager attempt ${code}`);
      await choose(form, /^Settles into\*/i, /Cash at hand/i);
      await form.getByLabel(/^Because\*/i).fill('P7X acceptance scenario.');
      await form.getByRole('button', { name: /^register the method$/i }).click();
      await expect(
        page.getByText(/not authorized|not authorised|permission/i).first(),
      ).toBeVisible({ timeout: 20_000 });
      await shot(page, 'p7x-22-manager-refused');
    });

    const after = await queryHarnessOne<{ n: string }>(
      `select count(*)::text as n from public.payment_channels`,
    );
    expect(after.n, 'the Manager registered a payment channel').toBe(before.n);
  });

  test('[P7X-08] a payment channel settles into the kind just registered', async ({
    browser,
  }) => {
    const kind = required(KIND, 'P7X-07');
    const kindName = required(`${KIND}.name`, 'P7X-07');
    const code = `${NEW_CHANNEL.code}_${suffix()}`;
    // The code is in the name too: a payment form chooses a method by its
    // name, so two runs leaving two identically named tiles would make the
    // click ambiguous.
    const name = `${NEW_CHANNEL.name} ${code}`;
    remember(CHANNEL, code);
    remember(CHANNEL_NAME, name);

    await signedIn(browser, 'owner', async (page) => {
      await visit(page, '/settings/payments');
      await expectNoErrorBoundary(page);

      const form = formWithButton(page, /^register the method$/i);
      await form.getByLabel(/^Code\*/i).fill(code);
      await form.getByLabel(/^Name\*/i).fill(name);
      await choose(form, /^Settles into\*/i, rx(kindName));
      // Set explicitly either way: the box arrives ticked, so a test that only
      // ever checked it would register every method the same way.
      await form.getByLabel(/must enter a transaction reference/i).setChecked(false);
      await form.getByLabel(/^Because\*/i).fill('P7X acceptance scenario.');

      await form.getByRole('button', { name: /^register the method$/i }).click();
      await expect(page.getByText(/Payment channel registered/i)).toBeVisible({
        timeout: 20_000,
      });
      await shot(page, 'p7x-08-channel-registered');
    });

    const row = await queryHarnessOne<{ cash_kind: string; is_active: boolean }>(
      `select cash_kind, is_active from public.payment_channels where code = $1`,
      [code],
    );
    expect(row.cash_kind, 'the channel does not settle into the new kind').toBe(kind);
    expect(row.is_active).toBe(true);

    // §7: *"The channel is offered for repayments and savings."* Both, because
    // a channel offered on one form and not the other is half a registration.
    await signedIn(browser, 'owner', async (page) => {
      await visit(page, `/payments/new?loanId=${fixtures.loans.current}`);
      await expectNoErrorBoundary(page);
      await expect(page.getByText(name, { exact: true }).first()).toBeVisible({
        timeout: 20_000,
      });
      await shot(page, 'p7x-08-channel-on-repayment-form');

      await visit(page, `/savings/${fixtures.savings.saving}/deposit`);
      await expectNoErrorBoundary(page);
      await expect(page.getByText(name, { exact: false }).first()).toBeVisible({
        timeout: 20_000,
      });
      await shot(page, 'p7x-08-channel-on-savings-form');
    });
  });

  test('[P7X-09] a repayment through the new channel reaches that account and no other', async ({
    browser,
  }) => {
    const kind = required(KIND, 'P7X-07');
    const channelCode = required(CHANNEL, 'P7X-08');
    const channelName = required(CHANNEL_NAME, 'P7X-08');

    const account = await queryHarnessOne<{ id: string; code: string }>(
      `select id::text as id, code from public.ledger_accounts where cash_kind = $1`,
      [kind],
    );

    const balanceOf = async (accountId: string): Promise<number> => {
      const row = await queryHarnessOne<{ balance: string }>(
        `select coalesce(sum(jl.debit - jl.credit), 0)::text as balance
           from public.journal_lines jl where jl.account_id = $1`,
        [accountId],
      );
      return Number(row.balance);
    };

    const otherKinds = await queryHarness<{ id: string; code: string }>(
      `select id::text as id, code from public.ledger_accounts
        where cash_kind is not null and cash_kind <> $1`,
      [kind],
    );
    const before = new Map<string, number>();
    for (const other of otherKinds) before.set(other.id, await balanceOf(other.id));
    const beforeNew = await balanceOf(account.id);

    const paid = await signedIn(browser, 'secretary', async (page) => {
      await visit(page, `/payments/new?loanId=${fixtures.loans.current}`);
      await expectNoErrorBoundary(page);

      await page.getByText(channelName, { exact: true }).click();

      // The minimum the form itself states. A figure typed into a test would
      // be asserting against the seeded schedule, and Continue is disabled
      // below the minimum — which looks exactly like a channel rule failing.
      const hint = page.getByText(/At least UGX/);
      await expect(hint).toBeVisible();
      const text = (await hint.textContent()) ?? '';
      const minimum = /At least UGX\s*([\d,]+)/.exec(text)?.[1]?.replace(/,/g, '');
      expect(minimum, 'the form does not state a minimum payment').toBeDefined();

      await page.getByLabel('Amount received').fill(minimum ?? '');
      await page.getByRole('button', { name: /^continue$/i }).click();
      await expect(page.getByText('Confirm this payment')).toBeVisible();
      await page.getByRole('button', { name: /^record /i }).click();
      await page.waitForURL(/\/payments\/[0-9a-f-]{36}/, { timeout: 30_000 });
      await shot(page, 'p7x-09-repayment-receipt');
      return Number(minimum);
    });

    // §7: *"The money reaches the new cash account **and no other**."*
    expect(
      await balanceOf(account.id),
      `the repayment did not reach ${account.code}`,
    ).toBe(beforeNew + paid);

    for (const other of otherKinds) {
      expect(
        await balanceOf(other.id),
        `a payment through ${channelCode} moved ${other.code}`,
      ).toBe(before.get(other.id));
    }

    // And the payment carries the channel, which is what keeps it reportable.
    const payment = await queryHarnessOne<{ method: string }>(
      `select payment_method as method from public.loan_payments
        order by created_at desc limit 1`,
    );
    expect(payment.method).toBe(channelCode);

    // §7: *"and the trial balance still balances. This is the case that would
    // break if a channel were still a CHECK."*
    const book = await trialBalance();
    expect(book.debit, 'the trial balance no longer balances').toBe(book.credit);
  });
});

// ===========================================================================
// P7X-10, P7X-11, P7X-15 … P7X-19 — configurable services, commission,
// settlement, reconciliation and retirement
// ===========================================================================

test.describe('P7X — services, commission, settlement and retirement', () => {
  const PRV = 'trade.provider';
  const TILL = 'trade.till';
  const SVC = 'trade.services';

  test('[P7X-10] three services, their own ceilings, and the QA-D3 revised scope', async ({
    browser,
  }) => {
    forget('trade.');
    const till = `p7x-trade-${suffix()}`;
    remember(TILL, till);

    const categoryCode = await signedIn(browser, 'owner', async (page) => {
      const category = await registerCategory(page, {
        ...NEW_WALLET_CATEGORY,
        code: 'full_agency',
        name: 'Full-service wallet agency',
        allowedDirections: ['deposit', 'withdrawal', 'payment', 'transfer'],
        incomeAccountCode: '4510',
      });
      return category.code;
    });

    const provider = await signedIn(browser, 'manager', async (page) => {
      const registered = await registerProvider(page, {
        name: 'Rwenzori Agency Partners',
        category: rx(categoryCode),
        money: /Electronic float|float/i,
        commissionBps: MONEY.commissionBps,
      });
      remember(PRV, registered.code);
      remember(`${PRV}.name`, registered.name);
      remember(`${PRV}.id`, registered.id);
      return registered;
    });

    const codes: string[] = [];
    await signedIn(browser, 'owner', async (page) => {
      await approveTerms(page, rx(provider.name), `${provider.code}-AGR`);
      await approveFacility(page, rx(provider.name), '20000000', `${provider.code}-FAC`);

      // §7: *"Each service carries its own fee, commission and limits. The
      // withdrawal cap is well below the deposit cap, so a limit that is the
      // service's and not the provider's can be told apart."*
      for (const service of PROVIDER_SERVICES) {
        codes.push(
          await registerService(page, {
            provider: rx(provider.code),
            service,
            asks: [/^An account number$/i],
          }),
        );
      }
      remember(SVC, codes.join(','));

      await openAccount(page, {
        module: 'mobile_money',
        provider: rx(provider.code),
        tillName: till,
        label: 'Rwenzori counter',
      });
      await shot(page, 'p7x-10-three-services');
    });

    await signedIn(browser, 'owner2', (page) =>
      makeLive(page, rx(provider.name), `${provider.code}-BOARD`),
    );

    const rows = await queryHarness<{
      code: string;
      direction: string;
      ceiling: string | null;
    }>(
      `select code, direction, max_single_transaction::text as ceiling
         from public.agency_transaction_types
        where provider_id = $1 and is_active order by code`,
      [provider.id],
    );
    expect(rows.length, 'the three services were not all registered').toBe(3);

    // Three directions, three ceilings — and the ceilings differ, which is
    // the whole point: a limit that is the same on every service cannot show
    // that the limit is the service's.
    expect(new Set(rows.map((r) => r.direction)).size).toBe(3);
    const ceilings = rows.map((r) => Number(r.ceiling));
    expect(new Set(ceilings).size, 'the three services share one ceiling').toBe(3);
    for (const service of PROVIDER_SERVICES) {
      const row = rows.find((r) => r.direction === service.direction);
      expect(row, `no service for direction ${service.direction}`).toBeDefined();
      expect(Number(row?.ceiling)).toBe(service.maximumAmount);
    }

    // ===================================================================
    // QA-D3 — the approved scope clarification
    //
    // THE ORIGINAL FINDING STANDS AND IS NOT WITHDRAWN. §7 as written asks
    // each service to carry "its own fee, commission and limits".
    // `agency_transaction_types` carries the limits alone: it has
    // `max_single_transaction` and `requires_approval_above` and no price
    // column of any kind. A per-service tariff is a schema change plus a
    // counter change, and QA-D3 recorded it as a specification gap of low
    // severity, probably matrix drift.
    //
    // The client has since DEFERRED the per-service tariff and approved a
    // revised acceptance scope of five requirements in its place. This test
    // now asserts those five. The deferral is a decision about what the
    // release must do, not a finding that was wrong, so QA-D3 stays in
    // `QA-HANDOVER.md` §5 and in `QA-RELEASE-REVIEW.md` with its original
    // wording and this clarification recorded beside it.
    //
    // No competing commission implementation is introduced here: every
    // mechanism asserted below is the one Phase 4E and Phase 7 already
    // shipped.
    // ===================================================================
    const columnsOf = async (table: string): Promise<readonly string[]> => {
      const rows = await queryHarness<{ column_name: string }>(
        `select column_name from information_schema.columns
          where table_schema = 'public' and table_name = $1`,
        [table],
      );
      return rows.map((r) => r.column_name);
    };

    const onTransaction = await columnsOf('agency_transactions');
    const onType = await columnsOf('agency_transaction_types');

    // 1. Manually entered transaction fees. Entered per transaction at the
    //    counter, which is where the clarification puts them.
    expect(
      onTransaction,
      'QA-D3.1: a transaction carries no manually entered customer fee',
    ).toContain('customer_fee');

    // 2. Correct configured provider commission terms. The provider's
    //    approved terms are the ones in force; P7X-15 proves the arithmetic
    //    on a real day's trading (750,000 × 90 bps = 6,750) and P7X-17
    //    reconciles it against the authoritative records.
    const terms = await queryHarnessOne<{
      bps: string | null;
      provisional: boolean;
    }>(
      `select commission_rate_bps::text as bps, is_provisional as provisional
         from public.agency_service_providers where id = $1`,
      [provider.id],
    );
    expect(
      Number(terms.bps),
      'QA-D3.2: the provider does not carry the commission terms approved for it',
    ).toBe(MONEY.commissionBps);
    expect(terms.provisional, 'QA-D3.2: the approved provider is still provisional').toBe(
      false,
    );

    // 3. Authorized commission exceptions. An exception is a named, evidenced
    //    act by somebody entitled to make it, not an editable number.
    const exceptionRpc = await queryHarness<{ proname: string }>(
      `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and p.proname = 'authorise_agency_commission_exception'
          and p.prosecdef`,
    );
    expect(
      exceptionRpc.map((r) => r.proname),
      'QA-D3.3: there is no authorized route to a commission exception',
    ).toEqual(['authorise_agency_commission_exception']);
    for (const column of [
      'commission_exception_amount',
      'commission_exception_by',
      'commission_exception_reason',
      'commission_exception_evidence',
    ]) {
      expect(
        onTransaction,
        `QA-D3.3: an exception does not record ${column}, so it could not be audited`,
      ).toContain(column);
    }

    // 4. Configurable service-specific limits. Already proved above: three
    //    services, three directions, three different ceilings, and P7X-11
    //    refuses a transaction outside one and names the limit.
    expect(onType, 'QA-D3.4: a service carries no limit of its own').toContain(
      'max_single_transaction',
    );

    // 5. Accurate historical accounting. The terms in force are written onto
    //    each transaction as it posts, so a later change of rate cannot
    //    restate what was already earned — which is what makes the history
    //    accurate rather than merely stored.
    for (const column of [
      'commission_rate_bps_applied',
      'commission_model_applied',
      'commission_basis_applied',
    ]) {
      expect(
        onTransaction,
        `QA-D3.5: ${column} is not snapshotted, so a change of terms would ` +
          'restate commission already earned on posted transactions',
      ).toContain(column);
    }
  });

  test('[P7X-11] a transaction outside a service limit is refused, naming the limit', async ({
    browser,
  }) => {
    const till = required(TILL, 'P7X-10');
    const services = required(SVC, 'P7X-10').split(',');

    // The withdrawal, whose ceiling the fixture puts well below the deposit's.
    const withdrawal = services.find((c) => c.startsWith('CASH_OUT'));
    expect(withdrawal, 'P7X-10 registered no withdrawal service').toBeDefined();

    const ceiling = PROVIDER_SERVICES[1]!.maximumAmount;
    const reference = ref('OVERLIMIT');

    await signedIn(browser, 'secretary', async (page) => {
      await recordAtCounter(page, {
        service: rx(withdrawal ?? ''),
        amount: ceiling + 1,
        reference,
        till: rx(till),
        // The service ceiling is checked as the draft is written, so this
        // one never reaches the register — which is the assertion.
        outcome: 'refused',
      });

      // §7: *"Refused, naming the limit that was exceeded and which service
      // set it."* Both halves: the figure and whose figure it is.
      // Scoped to the alerts. `getByText(/limit/i).first()` resolved to an
      // <option> inside a chooser — not a visible element, and not a refusal
      // either; the words appear in this screen's own guidance copy.
      const refusal = page
        .getByRole('alert')
        .filter({ hasText: /most|maximum|ceiling|limit|exceed/i })
        .first();
      await expect(refusal).toBeVisible({ timeout: 20_000 });
      const said = (await refusal.textContent()) ?? '';
      await shot(page, 'p7x-11-over-limit-refused');

      expect(
        said.replace(/,/g, ''),
        'the refusal does not state the limit that was exceeded',
      ).toContain(String(ceiling));
    });

    const posted = await queryHarness<{ status: string }>(
      `select status from public.agency_transactions
        where provider_reference = $1 and status = 'posted'`,
      [reference],
    );
    expect(posted, 'a transaction above its service ceiling was posted').toEqual([]);
  });

  test('[P7X-15] a day of trading earns the commission the terms state', async ({
    browser,
  }) => {
    const provider = recallProvider(PRV, 'P7X-10');
    const till = required(TILL, 'P7X-10');
    const services = required(SVC, 'P7X-10').split(',');
    const deposit = services.find((c) => c.startsWith('CASH_IN'));
    expect(deposit, 'P7X-10 registered no deposit service').toBeDefined();

    await fundBranchTill(MONEY.floatTopUp * 2);
    await signedIn(browser, 'owner', async (page) => {
      await topUpFloat(page, rx(till), MONEY.floatTopUp, ref('TOPUP'));
      await expect(page.getByText(/Float replenished/i)).toBeVisible({
        timeout: 20_000,
      });
      await mandate(page, rx(provider.name));
    });

    const income = await queryHarnessOne<{ code: string }>(
      `select la.code
         from public.agency_service_providers p
         join public.agency_provider_categories c on c.code = p.category
         join public.ledger_accounts la on la.code = c.income_account_code
        where p.id = $1`,
      [provider.id],
    );

    const commissionOn = async (code: string): Promise<number> => {
      const row = await queryHarnessOne<{ balance: string }>(
        `select coalesce(sum(jl.credit - jl.debit), 0)::text as balance
           from public.journal_lines jl
           join public.ledger_accounts la on la.id = jl.account_id
          where la.code = $1`,
        [code],
      );
      return Number(row.balance);
    };

    const otherIncome = await queryHarness<{ code: string }>(
      `select code from public.ledger_accounts
        where code ~ '^45[0-9]{2}$' and code <> $1`,
      [income.code],
    );
    const before = await commissionOn(income.code);
    const beforeOthers = new Map<string, number>();
    for (const other of otherIncome) {
      beforeOthers.set(other.code, await commissionOn(other.code));
    }

    const reference = ref('DAY');
    await tradeOnce(browser, {
      service: rx(deposit ?? ''),
      amount: MONEY.tradingVolume,
      reference,
      till: rx(till),
    });

    // §7: *"750,000 × 90 bps = 6,750, credited to the category's own
    // 4500-series account and to no other. Chosen so a reader can check it
    // without a calculator."*
    expect(MONEY.expectedCommission).toBe(
      (MONEY.tradingVolume * MONEY.commissionBps) / 10_000,
    );
    expect(
      await commissionOn(income.code),
      `the commission was not credited to ${income.code}`,
    ).toBe(before + MONEY.expectedCommission);

    for (const other of otherIncome) {
      expect(
        await commissionOn(other.code),
        `the commission also touched ${other.code}`,
      ).toBe(beforeOthers.get(other.code));
    }

    await signedIn(browser, 'owner', async (page) => {
      await visit(page, '/agency/commission');
      await expectNoErrorBoundary(page);
      await shot(page, 'p7x-15-commission-earned');
    });

    const lines = await linesOf(reference);
    const debits = lines.reduce((sum, l) => sum + l.debit, 0);
    const credits = lines.reduce((sum, l) => sum + l.credit, 0);
    expect(debits, 'the trading journal does not balance').toBe(credits);

    const book = await trialBalance();
    expect(book.debit).toBe(book.credit);
  });

  test('[P7X-16] a settlement discharges the receivable and recognises no income twice', async ({
    browser,
  }) => {
    const provider = recallProvider(PRV, 'P7X-10');

    const owedBefore = await queryHarnessOne<{ balance: string }>(
      `select coalesce(sum(jl.debit - jl.credit), 0)::text as balance
         from public.journal_lines jl
         join public.ledger_accounts la on la.id = jl.account_id
         join public.journal_entries je on je.id = jl.entry_id
        where la.code = '1310'
          and je.id in (select journal_entry_id from public.agency_transactions
                         where provider_id = $1 and journal_entry_id is not null)`,
      [provider.id],
    );
    const owed = Number(owedBefore.balance);
    expect(owed, 'the provider is owed no commission to settle').toBeGreaterThan(0);

    const incomeBefore = await queryHarnessOne<{ balance: string }>(
      `select coalesce(sum(jl.credit - jl.debit), 0)::text as balance
         from public.journal_lines jl
         join public.ledger_accounts la on la.id = jl.account_id
        where la.code ~ '^45[0-9]{2}$'`,
    );

    const reference = ref('REMIT');
    await signedIn(browser, 'owner', async (page) => {
      await visit(page, '/agency/commission');
      await expectNoErrorBoundary(page);

      const form = formWithButton(page, /^record remittance$/i);
      await choose(form, /^Provider and branch$/i, rx(provider.name));
      await form.getByLabel(/^Amount received \(UGX\)/i).fill(String(owed));
      await choose(form, /^Received into$/i, /Cash at hand|Cash at Hand|Bank/i);
      await form.getByLabel(/^Provider statement reference/i).fill(reference);
      await form.getByRole('button', { name: /^record remittance$/i }).click();
      await expect(page.getByText(/remittance|settled|recorded/i).first()).toBeVisible({
        timeout: 20_000,
      });
      await shot(page, 'p7x-16-commission-settled');
    });

    const settled = await queryHarnessOne<{ amount: string; n: string }>(
      `select coalesce(sum(settlement_amount), 0)::text as amount,
              count(*)::text as n
         from public.agency_commission_settlements
        where provider_id = $1 and status = 'posted'`,
      [provider.id],
    );
    expect(Number(settled.n), 'no settlement was posted').toBeGreaterThan(0);
    expect(Number(settled.amount)).toBe(owed);

    // §7: *"commission retained is not settled away"* — a remittance clears
    // the receivable and recognises nothing. Income that moved here would be
    // the same commission counted twice.
    const incomeAfter = await queryHarnessOne<{ balance: string }>(
      `select coalesce(sum(jl.credit - jl.debit), 0)::text as balance
         from public.journal_lines jl
         join public.ledger_accounts la on la.id = jl.account_id
        where la.code ~ '^45[0-9]{2}$'`,
    );
    expect(
      Number(incomeAfter.balance),
      'a settlement recognised commission income a second time',
    ).toBe(Number(incomeBefore.balance));

    const book = await trialBalance();
    expect(book.debit, 'the settlement journal does not balance').toBe(book.credit);
  });

  test('[P7X-17] the agency position reconciles against the authoritative records', async ({
    browser,
  }) => {
    const provider = recallProvider(PRV, 'P7X-10');
    const till = required(TILL, 'P7X-10');

    const held = await floatHeld(provider.id);

    await signedIn(browser, 'owner', async (page) => {
      await visit(page, '/agency/reconciliation/float');
      await expectNoErrorBoundary(page);

      const form = formWithButton(page, /^record statement$/i);
      // The line registered in this run is one of the positions offered,
      // found by the provider's name rather than by a column compiled in.
      await expect(
        form
          .getByLabel(/^Float till/i)
          .locator('option')
          .filter({ hasText: rx(till) }),
      ).toHaveCount(1);

      // Stating what the books hold as the provider's own figure is the only
      // reading that proves the position is this line's: a wrong one shows a
      // difference.
      await choose(form, /^Float till/i, rx(till));
      await form.getByLabel(/^Provider statement balance/i).fill(String(held));
      await form.getByLabel(/^Statement reference/i).fill(`stmt-${suffix()}`);
      await form.getByRole('button', { name: /^record statement$/i }).click();
      await expect(
        page
          .getByRole('row')
          .filter({ hasText: rx(till) })
          .first(),
      ).toBeVisible({ timeout: 20_000 });
      await shot(page, 'p7x-17-float-reconciled');
    });

    const row = await queryHarnessOne<{ difference: string; statement: string }>(
      `select r.variance::text as difference,
              r.provider_statement_balance::text as statement
         from public.agency_float_reconciliations r
         join public.agency_provider_float_accounts a on a.id = r.float_account_id
        where a.till_name = $1
        order by r.created_at desc limit 1`,
      [till],
    );
    expect(Number(row.statement)).toBe(held);
    expect(
      Number(row.difference),
      'the books and the provider statement disagree on a figure taken from the books',
    ).toBe(0);

    // And the whole book still balances, which is what makes the line above a
    // reconciliation rather than a reading.
    const book = await trialBalance();
    expect(book.debit).toBe(book.credit);
  });

  test('[P7X-18] retiring a provider keeps its history and takes no new work', async ({
    browser,
  }) => {
    const provider = recallProvider(PRV, 'P7X-10');
    const till = required(TILL, 'P7X-10');
    const services = required(SVC, 'P7X-10').split(',');
    const deposit = services.find((c) => c.startsWith('CASH_IN'));

    const before = await queryHarnessOne<{ n: string }>(
      `select count(*)::text as n from public.agency_transactions
        where provider_id = $1 and status = 'posted'`,
      [provider.id],
    );
    expect(
      Number(before.n),
      'the provider has traded nothing to preserve',
    ).toBeGreaterThan(0);

    await signedIn(browser, 'owner', async (page) => {
      await visit(page, '/agency/providers');
      await expectNoErrorBoundary(page);

      const form = formWithButton(page, /^take out of service$/i);
      await choose(form, /^Take out of service/i, rx(provider.name));
      await form.getByLabel(/^Because/i).fill(RETIREMENT_REASON);
      await form.getByRole('button', { name: /^take out of service$/i }).click();
      await expect(page.getByText(/out of service|retired|stopped/i).first()).toBeVisible(
        { timeout: 20_000 },
      );
      await shot(page, 'p7x-18-provider-retired');
    });

    // §7: *"Retirement is not deletion."*
    const row = await queryHarnessOne<{
      is_active: boolean;
      reason: string | null;
    }>(
      `select is_active, deactivation_reason as reason
         from public.agency_service_providers where id = $1`,
      [provider.id],
    );
    expect(row.is_active, 'the provider was not taken out of service').toBe(false);
    expect(row.reason).toBe(RETIREMENT_REASON);

    // *"Every transaction posted against it survives."*
    const after = await queryHarnessOne<{ n: string }>(
      `select count(*)::text as n from public.agency_transactions
        where provider_id = $1 and status = 'posted'`,
      [provider.id],
    );
    expect(after.n, 'retiring the provider lost a posted transaction').toBe(before.n);

    await signedIn(browser, 'owner', async (page) => {
      // *"It still appears in reports covering the period it traded in."*
      await visit(page, '/agency/reports?module=mobile_money&period=all');
      await expectNoErrorBoundary(page);
      await expect(
        page.getByText(provider.name, { exact: false }).first(),
        'a retired provider has vanished from the reports covering the ' +
          'period it traded in, which takes the business history with it',
      ).toBeVisible({ timeout: 20_000 });
      await shot(page, 'p7x-18-retired-provider-still-in-reports');
    });

    // *"and no new transaction can be recorded against it."*
    const reference = ref('AFTER');
    await signedIn(browser, 'secretary', async (page) => {
      await visit(page, '/agency/record');
      await expectNoErrorBoundary(page);

      const form = formWithButton(page, /^record transaction$/i);
      const stillOffered = await offers(form, /^Service$/i, rx(deposit ?? ''));

      if (!stillOffered) {
        // Refused by never being offered, which is the stronger form.
        await shot(page, 'p7x-18-retired-provider-not-offered');
        return;
      }

      await recordAtCounter(page, {
        service: rx(deposit ?? ''),
        amount: 10_000,
        reference,
        till: rx(till),
      });
      await expect(
        page.getByText(/out of service|not active|retired|refus/i).first(),
      ).toBeVisible({ timeout: 20_000 });
      await shot(page, 'p7x-18-retired-provider-refused');
    });

    const posted = await queryHarness<{ status: string }>(
      `select status from public.agency_transactions
        where provider_reference = $1 and status = 'posted'`,
      [reference],
    );
    expect(posted, 'a retired provider took a new posted transaction').toEqual([]);
  });

  test('[P7X-19] retiring a provider that is still owed money states the payable', async ({
    browser,
  }) => {
    /**
     * §7: *"**Refused**, or permitted only with the payable stated. A provider
     * retired while the business still owed it money would hide a liability."*
     *
     * `deactivate_agency_provider()` is documented as having *"no
     * preconditions: it is the safe direction"*, so the first branch is not
     * the behaviour. The second branch is the one to check, and it is a
     * requirement about what the Owner is told at the moment of deciding —
     * not about what a later report could be made to show.
     */
    const provider = await signedIn(browser, 'owner', async (page) => {
      // A cash-payable provider, so the business holds the customer's money
      // and owes it onward: the shape of the liability §7 is about.
      const category = await registerCategory(page, {
        ...NEW_CATEGORY,
        code: 'biller_owed',
        name: 'Billers the business owes',
      });
      const registered = await registerProvider(page, {
        name: 'Masaka Utility Collections',
        category: rx(category.code),
        money: /holds the customer|owes it onward/i,
        commissionBps: 100,
      });
      return registered;
    });

    const payable = await queryHarnessOne<{ code: string; balance: string }>(
      `select la.code,
              coalesce(sum(jl.credit - jl.debit), 0)::text as balance
         from public.agency_service_providers p
         join public.agency_provider_categories c on c.code = p.category
         join public.ledger_accounts la on la.code = c.payable_account_code
         left join public.journal_lines jl on jl.account_id = la.id
        where p.id = $1 group by la.code`,
      [provider.id],
    );

    await signedIn(browser, 'owner', async (page) => {
      await visit(page, '/agency/providers');
      await expectNoErrorBoundary(page);
      await shot(page, 'p7x-19-retirement-panel');

      const form = formWithButton(page, /^take out of service$/i);
      const offered = await offers(form, /^Take out of service/i, rx(provider.name));

      // A provisional provider is not live, so it is not offered — which is
      // the first branch of §7's "refused", met for the wrong reason: it is
      // not offered because it never traded, not because of the payable.
      // So the claim is made of the screen as a whole: whatever it offers,
      // the Owner must be able to see what the business owes before deciding.
      const said = (await page.locator('body').textContent()) ?? '';
      expect(
        /owed|payable|outstanding|liabilit/i.test(said),
        'the retirement panel says nothing about what the business owes a ' +
          'provider before it is taken out of service: ' +
          'deactivate_agency_provider() has "no preconditions: it is the safe ' +
          'direction", and §7 requires the retirement to be refused or the ' +
          `payable (${payable.code}) to be stated at the point of deciding. ` +
          `The provider is ${offered ? '' : 'not '}offered on the form.`,
      ).toBe(true);
    });
  });
});

// ===========================================================================
// QA-S1 … QA-S3 — §6 of the QA order: the inspections it names that §7's
// twenty-five scenarios do not reach.
//
// These are not acceptance scenarios and they are not numbered as such. They
// are the follow-up questions §6 asks — *"retired payment channels; retired
// provider services; remaining hardcoded settlement-account filters; report
// and export completeness"* — asked of a real browser rather than left as
// hypotheses in a report. They run last and reuse the Mobile Money chain's
// provider, because the question each one asks is about a provider in a
// category an **Owner** registered, which is exactly what that chain built.
// ===========================================================================

test.describe('QA — §6 follow-up inspections', () => {
  const PRV = 'wallet.provider';

  test('[QA-S1] a Mobile Money line in an Owner-made category is worded as a line', async ({
    browser,
  }) => {
    const provider = recallProvider(PRV, 'P7X-05b');

    await signedIn(browser, 'owner', async (page) => {
      await visit(page, '/agency/lines?module=mobile_money');
      await expectNoErrorBoundary(page);

      // The card is addressed the way a screen reader addresses it. The
      // screen builds that name from `l.providerCategory === 'mobile_money'`
      // — the category **code**, not the module — at
      // `app/(app)/agency/lines/page.tsx:208`, with the same comparison
      // wording the suspend button at `:268`.
      // By the provider it belongs to, not by the till: the card's own
      // accessible name is `l.label ?? l.tillName`, and which of the two it
      // is depends on how the line was opened — so naming the till would be
      // asserting the fixture rather than finding the card.
      const card = page
        .getByRole('group')
        .filter({ hasText: rx(provider.name) })
        .first();
      await expect(card, 'the line is not on the Mobile Money lines screen').toBeVisible({
        timeout: 20_000,
      });
      const name = (await card.getAttribute('aria-label')) ?? '';
      await shot(page, 'qa-s1-line-card-wording');

      expect(
        name.startsWith('Agent line'),
        'a Mobile Money line in an Owner-registered category is addressed as ' +
          `an "agent account": the card is named "${name}". ` +
          'app/(app)/agency/lines/page.tsx:208 and :268 word the card and the ' +
          "suspend button by comparing the provider's category *code* against " +
          "the literal 'mobile_money' instead of reading its agency_module, " +
          `and this provider's category is "${provider.code}"'s own. ` +
          'Same root cause as QA-D1; cosmetic and accessibility, not financial.',
      ).toBe(true);
    });
  });

  test('[QA-S2] a retired payment channel is offered on no form and keeps its history', async ({
    browser,
  }) => {
    // Its own channel, so retiring it cannot disturb a scenario that ran
    // earlier or a seeded method the rest of the harness depends on.
    const code = `retire_${suffix()}`;
    const name = `Retirable channel ${code}`;

    await signedIn(browser, 'owner', async (page) => {
      await visit(page, '/settings/payments');
      await expectNoErrorBoundary(page);

      const register = formWithButton(page, /^register the method$/i);
      await register.getByLabel(/^Code\*/i).fill(code);
      await register.getByLabel(/^Name\*/i).fill(name);
      await choose(register, /^Settles into\*/i, /Cash at hand/i);
      await register.getByLabel(/^Because\*/i).fill('QA §6 inspection.');
      await register.getByRole('button', { name: /^register the method$/i }).click();
      await expect(page.getByText(/Payment channel registered/i)).toBeVisible({
        timeout: 20_000,
      });

      // Offered before it is retired, so the assertion after the retirement
      // is about the retirement and not about a channel that was never there.
      await visit(page, `/payments/new?loanId=${fixtures.loans.current}`);
      await expect(page.getByText(name, { exact: true }).first()).toBeVisible({
        timeout: 20_000,
      });

      await visit(page, '/settings/payments');
      const retire = formWithButton(page, /^change the method.s state$/i);
      await choose(retire, /^Method\*/i, rx(name));
      await choose(retire, /^What to do\*/i, /^Retire it$/i);
      await retire.getByLabel(/^Because\*/i).fill('QA §6 inspection.');
      await retire.getByRole('button', { name: /^change the method.s state$/i }).click();
      await expect(page.getByText(/Payment channel retired/i)).toBeVisible({
        timeout: 20_000,
      });
      await shot(page, 'qa-s2-channel-retired');

      // §6's question: *"retired payment channels"*. The screen's own promise
      // is that a retired channel "is offered on no form and keeps every
      // payment ever taken through it".
      await visit(page, `/payments/new?loanId=${fixtures.loans.current}`);
      await expectNoErrorBoundary(page);
      await expect(
        page.getByText(name, { exact: true }),
        'a retired payment channel is still offered on the repayment form',
      ).toHaveCount(0, { timeout: 20_000 });
      await shot(page, 'qa-s2-retired-channel-not-offered');

      await visit(page, `/savings/${fixtures.savings.saving}/deposit`);
      await expectNoErrorBoundary(page);
      await expect(
        page.getByText(name, { exact: true }),
        'a retired payment channel is still offered on the savings form',
      ).toHaveCount(0, { timeout: 20_000 });
    });

    const row = await queryHarnessOne<{ is_active: boolean }>(
      `select is_active from public.payment_channels where code = $1`,
      [code],
    );
    expect(row.is_active, 'retirement deleted the channel instead of retiring it').toBe(
      false,
    );
  });

  test('[QA-S3] the agency reports reach a provider in an Owner-made category', async ({
    browser,
  }) => {
    const provider = recallProvider(PRV, 'P7X-05b');

    await signedIn(browser, 'owner', async (page) => {
      // The report scopes resolve through the register —
      // `lib/agency/reporting.ts:194` calls `categoriesForModule()` — which is
      // what the money routes do not do. This asks the question of the screen
      // rather than of the source.
      await visit(page, '/agency/reports?module=mobile_money');
      await expectNoErrorBoundary(page);
      await shot(page, 'qa-s3-reports-mobile-money');

      const offered = await offers(page.locator('body'), /^Provider/i, rx(provider.name));
      const listed = await page.getByText(provider.name, { exact: false }).count();

      expect(
        offered || listed > 0,
        'the Mobile Money agency reports do not reach a provider in a ' +
          `category an Owner registered (${provider.code}). If this fails, ` +
          'the report scope carries the same defect as QA-D1 and the fix is ' +
          'the same: resolve the scope through getCategoriesForModule().',
      ).toBe(true);
    });
  });
});

// ===========================================================================
// QA-F1 … QA-F5 — decision OD-5 at the counter: how the fee crossed it
//
// §3 of the QA order: independent acceptance for the approved withdrawal fee
// mode interface. Deducting the fee from the payout, collecting it
// separately, a zero-fee withdrawal, the refusal of anything else, correct
// cash movement, correct fee income, and correct reversal and reconciliation.
//
// `tests/db/withdrawal-fee-modes.acceptance.test.ts` asserts the same seven
// requirements against the posting function itself, and eleven of its twelve
// passed before any interface existed — the engine was never the finding.
// These five assert the part only a browser can: that the counter can
// *choose*, that the choice reaches the journal and the register, and that
// the two modes are the only two the form will transmit. FM-4a — a mode that
// is not one of the two — is met here by construction rather than by error
// message, which is the stronger answer: the select offers two modes and no
// third, so an invalid one cannot be sent from the screen at all.
//
// They reuse the two-till provider P7X-06a registered, so that the money they
// move is measured on a line whose float and floors earlier scenarios have
// already reconciled.
// ===========================================================================

test.describe('QA — the withdrawal fee at the counter (OD-5)', () => {
  const PRV = 'float.provider';
  const T1 = 'float.till1';
  const SVC = 'od5.service';
  const SEPARATE = 'od5.separate';

  /** Small, round, and well inside the ceiling the service is registered with. */
  const WITHDRAWAL = 100_000;
  const FEE = 1_000;

  /** Agency Service Fees — where a customer fee is recognised. */
  const FEE_INCOME = '4570';

  /** The branch till's own ledger account, read from the database, not assumed. */
  async function tillAccountCode(): Promise<string> {
    const row = await queryHarnessOne<{ code: string }>(
      `select la.code
         from public.branches b
         join public.ledger_accounts la
           on la.id = public.branch_cash_account(b.id, 'cash_at_hand')
        where b.status = 'active'
        order by b.branch_code
        limit 1`,
    );
    return row.code;
  }

  /** The movements one posted transaction made on one account. */
  function movement(
    lines: readonly {
      readonly code: string;
      readonly debit: number;
      readonly credit: number;
    }[],
    code: string,
  ): { readonly debit: number; readonly credit: number; readonly count: number } {
    const own = lines.filter((line) => line.code === code);
    return {
      debit: own.reduce((sum, line) => sum + line.debit, 0),
      credit: own.reduce((sum, line) => sum + line.credit, 0),
      count: own.length,
    };
  }

  /** A withdrawal service of its own, registered once for these five. */
  async function withdrawalService(
    browser: Browser,
    provider: { readonly code: string },
  ): Promise<string> {
    // Registered once and remembered: QA-F1 … QA-F4 all trade on it, and a
    // second registration would be a second ceiling to keep track of.
    const known = recall(SVC);
    if (known !== '') return known;
    const service = await signedIn(browser, 'owner', (page) =>
      registerService(page, {
        provider: rx(provider.code),
        service: { ...PROVIDER_SERVICES[1]!, maximumAmount: 1_000_000 },
        asks: [/^An account number$/i],
      }),
    );
    remember(SVC, service);
    return service;
  }

  test('[QA-F1] the fee deducted from the payout: one cash movement, the net', async ({
    browser,
  }) => {
    // Nothing of this block's own survives from an earlier run: the service
    // it registers belongs to one database, and a fresh harness would be
    // asked for a service that is not in it.
    forget('od5.');

    const provider = recallProvider(PRV, 'P7X-06a');
    const till1 = required(T1, 'P7X-06a');
    const service = await withdrawalService(browser, provider);

    // A withdrawal hands cash over the counter and takes electronic value in,
    // so the till must hold the money first. Fixture preparation, as §4
    // permits — nothing under test is prepared this way.
    await fundBranchTill(WITHDRAWAL * 6);

    const reference = ref('OD5-DEDUCT');
    await tradeOnce(browser, {
      service: rx(service),
      amount: WITHDRAWAL,
      fee: FEE,
      feeMode: 'deduct_from_payout',
      reference,
      till: rx(till1),
    });

    const lines = await linesOf(reference);
    expect(lines.length, 'the posted withdrawal wrote no journal').toBeGreaterThan(0);

    const till = await tillAccountCode();
    const cash = movement(lines, till);

    // The requirement itself. One movement of cash, and it is the net: the
    // customer received the amount less the fee, and that is all that left
    // the drawer on this transaction.
    expect(
      cash.count,
      'a fee deducted from the payout wrote more than one cash movement, so ' +
        'the drawer reads as two events that never happened',
    ).toBe(1);
    expect(cash.credit, 'the customer was not paid the amount less the fee').toBe(
      WITHDRAWAL - FEE,
    );
    expect(cash.debit, 'cash came back in on a deducted fee').toBe(0);

    // The fee is income all the same. A deduction that recognised nothing
    // would be a discount, not a fee.
    expect(
      movement(lines, FEE_INCOME).credit,
      'the deducted fee was not recognised as fee income',
    ).toBe(FEE);

    const debits = lines.reduce((sum, line) => sum + line.debit, 0);
    const credits = lines.reduce((sum, line) => sum + line.credit, 0);
    expect(debits, 'the transaction journal does not balance').toBe(credits);

    // The counter's choice, as the register kept it.
    const row = await queryHarnessOne<{ customer_fee_mode: string | null }>(
      `select customer_fee_mode from public.agency_transactions
        where provider_reference = $1`,
      [reference],
    );
    expect(row.customer_fee_mode, "the counter's choice did not reach the register").toBe(
      'deduct_from_payout',
    );

    const book = await trialBalance();
    expect(book.debit, 'the trial balance no longer balances').toBe(book.credit);
  });

  test('[QA-F2] the fee collected separately: two cash movements, the gross', async ({
    browser,
  }) => {
    const provider = recallProvider(PRV, 'P7X-06a');
    const till1 = required(T1, 'P7X-06a');
    const service = await withdrawalService(browser, provider);

    await fundBranchTill(WITHDRAWAL * 6);

    const reference = ref('OD5-SEPARATE');
    remember(SEPARATE, reference);
    await tradeOnce(browser, {
      service: rx(service),
      amount: WITHDRAWAL,
      fee: FEE,
      feeMode: 'collect_separately',
      reference,
      till: rx(till1),
    });

    const lines = await linesOf(reference);
    const till = await tillAccountCode();
    const cash = movement(lines, till);

    // The requirement, and the whole reason OD-5 exists. Two movements on the
    // same cash account in opposite directions: the customer received the
    // whole amount, then handed the fee back. The day's physical count
    // reconciles against those two figures. Booked as a deduction it would
    // understate both the cash paid out and the cash taken in by the fee.
    expect(
      cash.count,
      'a separately collected fee was not recorded as two movements of cash',
    ).toBe(2);
    expect(cash.credit, 'the customer was not paid the whole amount').toBe(WITHDRAWAL);
    expect(cash.debit, 'the fee was not taken in as its own movement').toBe(FEE);

    // Same drawer at the end of the day as QA-F1, by a different route.
    expect(
      cash.credit - cash.debit,
      'the net movement of cash differs between the two modes',
    ).toBe(WITHDRAWAL - FEE);

    expect(
      movement(lines, FEE_INCOME).credit,
      'the fee income differs between the two modes',
    ).toBe(FEE);

    const row = await queryHarnessOne<{ customer_fee_mode: string | null }>(
      `select customer_fee_mode from public.agency_transactions
        where provider_reference = $1`,
      [reference],
    );
    expect(row.customer_fee_mode).toBe('collect_separately');

    const book = await trialBalance();
    expect(book.debit).toBe(book.credit);
  });

  test('[QA-F3] a withdrawal with no fee, and no fee income recognised', async ({
    browser,
  }) => {
    const provider = recallProvider(PRV, 'P7X-06a');
    const till1 = required(T1, 'P7X-06a');
    const service = await withdrawalService(browser, provider);

    await fundBranchTill(WITHDRAWAL * 6);

    const reference = ref('OD5-FREE');
    await tradeOnce(browser, {
      service: rx(service),
      amount: WITHDRAWAL,
      feeMode: 'none',
      reference,
      till: rx(till1),
    });

    const lines = await linesOf(reference);
    const till = await tillAccountCode();
    const cash = movement(lines, till);

    expect(cash.count, 'a free withdrawal wrote more than one cash movement').toBe(1);
    expect(cash.credit, 'the customer was not paid the whole amount').toBe(WITHDRAWAL);
    expect(
      movement(lines, FEE_INCOME).count,
      'a waived fee still recognised fee income',
    ).toBe(0);

    const book = await trialBalance();
    expect(book.debit).toBe(book.credit);
  });

  test('[QA-F4] the form offers the two modes and no third, and none on a deposit', async ({
    browser,
  }) => {
    const provider = recallProvider(PRV, 'P7X-06a');
    const service = await withdrawalService(browser, provider);
    const deposit = required('float.service', 'P7X-06a');

    await signedIn(browser, 'secretary', async (page) => {
      await visit(page, '/agency/record');
      await expectNoErrorBoundary(page);

      const form = formWithButton(page, /^record transaction$/i);
      const branch = form.getByLabel(/^Branch$/i);
      if ((await branch.count()) > 0) await choose(form, /^Branch$/i, BRANCH);

      await choose(form, /^Service$/i, rx(service));
      const control = form.getByLabel(/^Customer fee$/i);
      await expect(
        control,
        'a service that pays out offers the counter no fee mode (OD-5)',
      ).toHaveCount(1, { timeout: 20_000 });

      // Exactly three choices: no fee, and the two modes. A third would be a
      // mode the database refuses, and an invalid one is unreachable from the
      // screen — which is how FM-4a is met here.
      const values = await control
        .locator('option')
        .evaluateAll((options) =>
          options.map((option) => (option as HTMLOptionElement).value),
        );
      expect(
        [...values].sort(),
        'the fee mode control does not offer exactly the two approved modes',
      ).toEqual(['', 'collect_separately', 'deduct_from_payout']);
      await shot(page, 'qa-f4-fee-mode-control');

      // And a deposit carries no mode at all: its fee is always over and
      // above the amount deposited, so a control there would be a choice with
      // no effect. OD-5 says so, and the database refuses one.
      await choose(form, /^Service$/i, rx(deposit));
      await expect(
        formWithButton(page, /^record transaction$/i).getByLabel(/^Customer fee$/i),
        'a deposit offers a fee mode, which OD-5 gives it no meaning for',
      ).toHaveCount(0, { timeout: 20_000 });
    });
  });

  test('[QA-F5] reversing a separately collected fee returns the drawer, the income and the float', async ({
    browser,
  }) => {
    const provider = recallProvider(PRV, 'P7X-06a');
    const reference = required(SEPARATE, 'QA-F2');

    const till = await tillAccountCode();
    const before = await linesOf(reference);
    const floatBefore = await floatHeld(provider.id);

    // Reversal is the Manager's, not the counter's: `agency:reverse` is held
    // by manager and owner_admin, and the screen says so to anyone else.
    await signedIn(browser, 'manager', async (page) => {
      await visit(page, '/agency/history');
      const row = page.getByRole('row').filter({ hasText: reference }).first();
      await expect(row).toBeVisible({ timeout: 20_000 });
      const link = row.getByRole('link').first();
      await link.scrollIntoViewIfNeeded();
      await link.click({ timeout: 20_000 });
      await page.waitForURL(/\/agency\/history\//, { timeout: 20_000 });

      const form = formWithButton(page, /^reverse$/i);
      // `Reason* (required)`: a required `Field` renders both the marker and
      // the screen-reader word inside its own label, so both are part of the
      // accessible name. An anchored `/^Reason$/` matched nothing and spent
      // the whole three-minute budget waiting for a control that was on the
      // screen all along — which is why every other chooser in this file
      // matches a required label by its prefix, as `/^Because\*/i` does.
      await form
        .getByLabel(/^Reason\*/i)
        .fill('QA-F5: independent acceptance of the OD-5 reversal path.');
      await form.getByRole('button', { name: /^reverse$/i }).click();
      await expect(page.getByText(/reversed/i).first()).toBeVisible({ timeout: 20_000 });
      await shot(page, 'qa-f5-reversed');
    });

    const row = await queryHarnessOne<{
      status: string;
      reversal_entry_id: string | null;
    }>(
      `select status, reversal_entry_id::text as reversal_entry_id
         from public.agency_transactions where provider_reference = $1`,
      [reference],
    );
    expect(row.status, 'the reversal did not mark the transaction reversed').toBe(
      'reversed',
    );
    expect(
      row.reversal_entry_id,
      'the reversal wrote no contra entry, so the books still carry the ' +
        'original movements',
    ).not.toBeNull();

    // The contra entry mirrors the original line for line, which for a
    // separately collected fee means both cash movements come back: the
    // payout returns to the drawer and the fee leaves it again.
    const after = await queryHarness<{ code: string; debit: string; credit: string }>(
      `select la.code, jl.debit::text as debit, jl.credit::text as credit
         from public.agency_transactions t
         join public.journal_lines jl on jl.entry_id = t.reversal_entry_id
         join public.ledger_accounts la on la.id = jl.account_id
        where t.provider_reference = $1`,
      [reference],
    );
    const contra = after.map((line) => ({
      code: line.code,
      debit: Number(line.debit),
      credit: Number(line.credit),
    }));

    const cashBefore = movement(before, till);
    const cashAfter = movement(contra, till);
    expect(cashAfter.count, 'the contra entry did not mirror both cash movements').toBe(
      2,
    );
    expect(cashAfter.debit, 'the payout did not come back to the drawer').toBe(
      cashBefore.credit,
    );
    expect(cashAfter.credit, 'the fee did not leave the drawer again').toBe(
      cashBefore.debit,
    );
    expect(movement(contra, FEE_INCOME).debit, 'the fee income was not given back').toBe(
      movement(before, FEE_INCOME).credit,
    );

    // The float the withdrawal took in is given back, and the whole book
    // still reconciles to the shilling.
    expect(
      await floatHeld(provider.id),
      'the reversal did not return the electronic float',
    ).toBe(floatBefore - WITHDRAWAL);

    const book = await trialBalance();
    expect(book.debit, 'the book no longer reconciles after a reversal').toBe(
      book.credit,
    );
  });
});

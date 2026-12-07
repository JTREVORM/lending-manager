import type { Browser, Page } from '@playwright/test';

import {
  expect,
  expectNoErrorBoundary,
  queryHarness,
  queryHarnessOne,
  stateFile,
  test,
  visit,
} from './fixtures';
import { evidence } from './evidence';

/**
 * Phase 7 — registering providers nobody compiled in, and giving them
 * services.
 *
 * ## What these prove
 *
 * §11.2, §11.4 and §11.6 ask for a banking provider, a Mobile Money provider
 * and a bill-payment provider the system has never seen; §11.3 and §11.5 for
 * several accounts and several lines apiece; §11.7 that each lands in the
 * right module; §11.8 that its services are configurable; §11.9 that the
 * fields a service requires reach the counter; §11.14 that each line's float
 * is its own.
 *
 * Every provider, category and service below is named something the business
 * does not use and the developers have never seen. That is the point of §1:
 * *"I do not want provider names permanently hardcoded into the system."* A
 * scenario that registered "MTN" would pass against a system with MTN still
 * compiled into it.
 *
 * ## Why it is one serial chain
 *
 * Because that is the sequence the Owner actually performs: a category, then a
 * provider under it, then its accounts, then its services, then a transaction
 * through one. Each step is the previous step's output, and splitting them
 * into independent tests would mean building the fixture behind the interface
 * four times — which is what §11 forbids.
 *
 * ## What the first run of these found
 *
 * That the chain could not be completed at all. A provider registered through
 * the Phase 6 form had no services, and nothing in the system could give it
 * any: `agency_transaction_types` had one write path in the whole codebase,
 * the `insert` in a Phase 4A migration. §11.8's "transaction types
 * configurable" was unmet, and so, in substance, were §11.2, §11.4 and §11.6
 * — a provider that cannot transact has not been registered in any sense the
 * business cares about. `20261204200000` is the fix, and these are the
 * scenarios that asked for it.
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

const suffix = (): string => Math.random().toString(36).slice(2, 8);

/**
 * A Ugandan mobile number no other line holds.
 *
 * `agency_float_msisdn_unique` is global: one SIM, one line, anywhere in the
 * business. So a spec that hard-codes a number passes once and is refused on
 * every later run with "That record already exists", which reads as a product
 * defect and is not one.
 */
const msisdn = (): string =>
  `+2567${String(Math.floor(Math.random() * 100_000_000)).padStart(8, '0')}`;

/**
 * The four direction boxes on the category form, in the order it renders them.
 *
 * Listed so that `registerCategory` can set every one of them rather than
 * only the ones it wants: see the note there.
 */
const ALL_DIRECTIONS: readonly RegExp[] = [
  /^Deposit —/i,
  /^Withdrawal —/i,
  /^Payment —/i,
  /^Transfer —/i,
];

/** The form on this screen whose submit button says this. */
function formWithButton(page: Page, button: RegExp) {
  return page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: button }) })
    .first();
}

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
 * Register a provider category through the screen, and return its code.
 *
 * §11.2, §11.4 and §11.6 each want a provider the system has never seen. A
 * provider under one of the seven seeded categories would be new in name
 * only, so each of the three begins with a category the Owner creates here.
 */
async function registerCategory(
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
async function registerProvider(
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
async function registerService(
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
async function registerAccount(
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

// ===========================================================================
// §11.2, §11.3, §11.7, §11.8 — a bank the system has never seen
// ===========================================================================

test.describe.serial('§11.2 — an unknown banking provider', () => {
  let category = '';
  let provider = { id: '', code: '' };
  const providerName = `Pride Microfinance Agency ${suffix()}`;

  test('[P7-P1] the Owner registers a category for it', async ({ browser }) => {
    category = await signedIn(browser, 'owner', (page) =>
      registerCategory(page, {
        name: 'Microfinance agency',
        module: /agent banking/i,
        income: /4520/,
        payable: /2220/,
        moneyModel: /Cash, payable/i,
        directions: [/^Deposit —/i, /^Withdrawal —/i],
      }),
    );

    const row = await queryHarnessOne<{ module: string; directions: string }>(
      `select agency_module as module, allowed_directions::text as directions
         from public.agency_provider_categories where code = $1`,
      [category],
    );
    expect(row.module).toBe('banking');
    // Exactly the two directions ticked, and not the four the seeded
    // categories carry: the Owner said deposits and withdrawals, so a payment
    // service under this category must later be refused.
    expect(row.directions).toContain('deposit');
    expect(row.directions).toContain('withdrawal');
    expect(row.directions).not.toContain('payment');
  });

  test('[P7-P2] and a provider under it', async ({ browser }) => {
    provider = await signedIn(browser, 'owner', (page) =>
      registerProvider(page, {
        name: providerName,
        category: new RegExp(category),
        float: /holds the customer/i,
      }),
    );

    const row = await queryHarnessOne<{ category: string; provisional: boolean }>(
      `select category, is_provisional as provisional
         from public.agency_service_providers where id = $1`,
      [provider.id],
    );
    // §11.7: under the category the Owner made, which is in the banking
    // module. Not placed by its name, which no code reads.
    expect(row.category).toBe(category);
    // Provisional until its terms are approved — Phase 6's rule, preserved.
    expect(row.provisional).toBe(true);
  });

  test('[P7-P3] §11.8 — its services are configurable, with no migration', async ({
    browser,
  }) => {
    const service = await signedIn(browser, 'owner', (page) =>
      registerService(page, {
        provider: new RegExp(provider.code),
        name: 'Counter deposit',
        direction: /^Deposit —/i,
        asks: [/An account number/i, /customer’s name/i],
        ceiling: '2000000',
      }),
    );

    const row = await queryHarnessOne<{
      direction: string;
      account: boolean;
      name: boolean;
      meter: boolean;
      ceiling: string;
      active: boolean;
    }>(
      `select direction, requires_account_number as account,
              requires_customer_name as name, requires_meter_number as meter,
              max_single_transaction::text as ceiling, is_active as active
         from public.agency_transaction_types
        where provider_id = $1 and code = $2`,
      [provider.id, service],
    );

    expect(row.direction).toBe('deposit');
    // §11.9: exactly what was ticked, and nothing else. The third box was
    // left clear, so the counter must not ask for a meter number.
    expect(row.account).toBe(true);
    expect(row.name).toBe(true);
    expect(row.meter).toBe(false);
    expect(row.ceiling).toBe('2000000');
    expect(row.active).toBe(true);

    // And no migration was involved: the row's provider is one registered
    // through a form in this run, so nothing in `supabase/migrations` could
    // have written it.
    const seeded = await queryHarness<{ n: string }>(
      `select count(*)::text as n from public.agency_transaction_types t
         join public.agency_service_providers p on p.id = t.provider_id
        where p.code = $1`,
      [provider.code],
    );
    expect(seeded[0]?.n).toBe('1');
  });

  test('[P7-P4] §11.24 — a direction its category forbids is refused', async ({
    browser,
  }) => {
    // The category above allows deposits and withdrawals. A bill payment
    // under it would post a journal the Owner did not authorise for this kind
    // of partner, which is the ledger corruption §5 forbids.
    await signedIn(browser, 'owner', async (page) => {
      await visit(page, '/agency/providers');
      const form = formWithButton(page, /^register the service$/i);
      await choose(form, /^Provider\*/i, new RegExp(provider.code));
      await form.getByLabel(/^Code\*/i).fill(`BAD${suffix().toUpperCase()}`);
      await form.getByLabel(/^Name\*/i).fill('Bill payment');
      await choose(form, /^Which way the money goes\*/i, /^Payment —/i);
      await form.getByLabel(/^Because/i).fill('Phase 7 acceptance scenario.');

      await form.getByRole('button', { name: /^register the service$/i }).click();

      // Refused, and the message names the category and what it does allow,
      // so the Owner can see what to change rather than guessing.
      await expect(page.getByText(/cannot be a payment|allows: deposit/i)).toBeVisible({
        timeout: 20_000,
      });
      await evidence(page, 'p7-p4-direction-refused', 'phase-7');
    });
  });

  test('[P7-P5] §11.3 — several accounts for one provider', async ({ browser }) => {
    await signedIn(browser, 'owner', async (page) => {
      // This provider holds the customer's cash and owes it onward, so it
      // advances no float and each account needs the number the money is
      // owed to. The database says so; §11.3 is the scenario that made the
      // screen say so too.
      for (const [index, till] of ['counter-one', 'counter-two'].entries()) {
        await registerAccount(page, {
          module: 'banking',
          provider: new RegExp(provider.code),
          tillName: `${till}-${suffix()}`,
          label: `Pride ${till}`,
          agentCode: `AG${suffix().toUpperCase()}`,
          bankAccount: `01200${String(index)}${suffix().replace(/\D/g, '0')}`,
        });
      }
      await evidence(page, 'p7-p5-two-accounts', 'phase-7');
    });

    const accounts = await queryHarness<{
      id: string;
      account_id: string | null;
      number: string | null;
      float: boolean;
    }>(
      `select a.agent_account_id::text as id, a.ledger_account_id::text as account_id,
              a.bank_account_number as number, a.holds_float as float
         from public.agency_agent_account_register a
        where a.provider_id = $1`,
      [provider.id],
    );

    // Two accounts at the same provider, each identified separately.
    expect(accounts.length).toBe(2);
    expect(new Set(accounts.map((a) => a.number)).size).toBe(2);

    // And neither holds float, because this partner advances none: it takes
    // the customer's cash and owes it onward. §11.14's "independent float
    // balances" is therefore [P7-P7]'s scenario, not this one — a test that
    // demanded two float accounts here would be demanding the database invent
    // a float position for a provider that has none, and the honest shape of
    // this provider's independence is the account number the money is owed
    // to.
    for (const account of accounts) {
      expect(account.float).toBe(false);
      expect(account.account_id).toBeNull();
      expect(account.number).not.toBeNull();
    }
  });
});

// ===========================================================================
// §11.4, §11.5, §11.14 — a Mobile Money operator the system has never seen
// ===========================================================================

test.describe.serial('§11.4 — an unknown Mobile Money provider', () => {
  let provider = { id: '', code: '' };
  const providerName = `Smile Money ${suffix()}`;

  test('[P7-P6] registered under a Mobile Money category the Owner made', async ({
    browser,
  }) => {
    const result = await signedIn(browser, 'owner', async (page) => {
      const category = await registerCategory(page, {
        name: 'Wallet services',
        module: /mobile money/i,
        income: /4510/,
        payable: /2290/,
        moneyModel: /Electronic float/i,
        directions: [/^Deposit —/i, /^Withdrawal —/i],
      });

      return registerProvider(page, {
        name: providerName,
        category: new RegExp(category),
        float: /advances electronic float/i,
      });
    });
    provider = result;

    const row = await queryHarnessOne<{ module: string }>(
      `select c.agency_module as module
         from public.agency_service_providers p
         join public.agency_provider_categories c on c.code = p.category
        where p.id = $1`,
      [provider.id],
    );
    // §11.7: the Mobile Money module, decided by the category's own row.
    expect(row.module).toBe('mobile_money');
  });

  test('[P7-P7] §11.5 and §11.14 — several lines, each with its own float', async ({
    browser,
  }) => {
    await signedIn(browser, 'owner', async (page) => {
      // `agency_float_msisdn_unique` is unique across the whole table, not
      // per provider — a SIM belongs to one line anywhere — so these are
      // generated rather than fixed. The first draft used three literal
      // numbers and the spec's second run was refused with "That record
      // already exists."
      for (const index of [1, 2, 3]) {
        await registerAccount(page, {
          module: 'mobile_money',
          provider: new RegExp(provider.code),
          tillName: `line-${String(index)}-${suffix()}`,
          label: `Smile line ${String(index)}`,
          agentCode: `SM${suffix().toUpperCase()}`,
          line: msisdn(),
        });
      }
      await evidence(page, 'p7-p7-three-lines', 'phase-7');
    });

    const lines = await queryHarness<{
      id: string;
      account_id: string;
      msisdn: string | null;
    }>(
      `select a.agent_account_id::text as id, a.ledger_account_id::text as account_id,
              a.line_msisdn as msisdn
         from public.agency_agent_account_register a
        where a.provider_id = $1
        order by a.line_msisdn`,
      [provider.id],
    );

    expect(lines.length).toBe(3);
    // Three distinct ledger accounts: §11.14. Were they sharing one, a
    // shortfall on one line would be invisible and a reconciliation of it
    // meaningless.
    expect(new Set(lines.map((l) => l.account_id)).size).toBe(3);
    expect(new Set(lines.map((l) => l.msisdn)).size).toBe(3);

    // And each account is this provider's float, at the right branch. The
    // Phase 4A guard asserts it on write; this is the read-back that shows
    // the three rows really are three independent float positions.
    const positions = await queryHarness<{ code: string; cash_kind: string }>(
      `select l.code, l.cash_kind
         from public.agency_agent_account_register a
         join public.ledger_accounts l on l.id = a.ledger_account_id
        where a.provider_id = $1`,
      [provider.id],
    );
    expect(positions.length).toBe(3);
    for (const position of positions) {
      expect(position.cash_kind).toBe('agency_float');
    }
    expect(new Set(positions.map((p) => p.code)).size).toBe(3);
  });
});

// ===========================================================================
// §11.6 — a biller the system has never seen
// ===========================================================================

test.describe.serial('§11.6 — an unknown bill-payment provider', () => {
  test('[P7-P8] a biller, a payment service, and the fields it asks for', async ({
    browser,
  }) => {
    const providerName = `Kampala Waste Collection ${suffix()}`;

    const { provider, service } = await signedIn(browser, 'owner', async (page) => {
      const category = await registerCategory(page, {
        name: 'Waste collection fees',
        module: /agent banking/i,
        income: /4530/,
        payable: /2290/,
        moneyModel: /Cash, payable/i,
        directions: [/^Payment —/i],
      });

      const registered = await registerProvider(page, {
        name: providerName,
        category: new RegExp(category),
        float: /holds the customer/i,
      });

      const code = await registerService(page, {
        provider: new RegExp(registered.code),
        name: 'Monthly collection fee',
        direction: /^Payment —/i,
        // A biller's own reference, which is what §11.9 is about: this
        // provider needs a meter number, and no screen names this provider.
        asks: [/A meter number/i, /customer’s name/i],
        ceiling: '400000',
      });

      await evidence(page, 'p7-p8-biller-registered', 'phase-7');
      return { provider: registered, service: code };
    });

    const row = await queryHarnessOne<{
      direction: string;
      meter: boolean;
      account: boolean;
      module: string;
    }>(
      `select t.direction, t.requires_meter_number as meter,
              t.requires_account_number as account, c.agency_module as module
         from public.agency_transaction_types t
         join public.agency_service_providers p on p.id = t.provider_id
         join public.agency_provider_categories c on c.code = p.category
        where t.provider_id = $1 and t.code = $2`,
      [provider.id, service],
    );

    expect(row.direction).toBe('payment');
    expect(row.meter).toBe(true);
    expect(row.account).toBe(false);
    expect(row.module).toBe('banking');
  });
});

// ===========================================================================
// §11.21 — retiring a service
// ===========================================================================

test.describe.serial('§11.21 — a retired service takes no new transactions', () => {
  test('[P7-P9] retired on the screen, refused at the table', async ({ browser }) => {
    const { provider, service } = await signedIn(browser, 'owner', async (page) => {
      const category = await registerCategory(page, {
        name: 'Seasonal collections',
        module: /agent banking/i,
        income: /4570/,
        payable: /2290/,
        moneyModel: /Cash, payable/i,
        directions: [/^Payment —/i],
      });

      const registered = await registerProvider(page, {
        name: `Harvest Levy Board ${suffix()}`,
        category: new RegExp(category),
        float: /holds the customer/i,
      });

      const code = await registerService(page, {
        provider: new RegExp(registered.code),
        name: 'Harvest levy',
        direction: /^Payment —/i,
        asks: [],
        ceiling: '300000',
      });

      // Retired through the form.
      await visit(page, '/agency/providers');
      const form = formWithButton(page, /^apply$/i);
      await choose(form, /^Service\*/i, new RegExp(code));
      await choose(form, /^What to do\*/i, /retire it/i);
      await form.getByLabel(/^Because\*/i).fill('The season ended.');
      await form.getByRole('button', { name: /^apply$/i }).click();
      await expect(page.getByText(/Service retired/i)).toBeVisible({ timeout: 20_000 });
      await evidence(page, 'p7-p9-service-retired', 'phase-7');

      return { provider: registered, service: code };
    });

    const row = await queryHarnessOne<{ id: string; active: boolean }>(
      `select id::text as id, is_active as active
         from public.agency_transaction_types
        where provider_id = $1 and code = $2`,
      [provider.id, service],
    );
    expect(row.active).toBe(false);

    // The screen no longer offers it for a new transaction.
    //
    // The table refuses one too, and that is the control rather than the
    // screen — but asserting it needs a *valid* agency transaction, and
    // `agency_transaction_guard` rightly refuses a hand-built one for half a
    // dozen reasons before the service guard is ever consulted: a payable
    // provider needs its payable account, a float provider its till. Building
    // one properly is what `tests/db/agency-service-registry.test.ts` does,
    // with the fixtures that exist there. §11 forbids substituting SQL for
    // browser acceptance, not having both: this is the browser half.
    await signedIn(browser, 'secretary', async (page) => {
      await visit(page, '/agency/record');
      await expectNoErrorBoundary(page);
      await expect(page.getByText(new RegExp(service))).toHaveCount(0);
      await evidence(page, 'p7-p9-retired-not-offered', 'phase-7');
    });
  });
});

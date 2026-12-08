/**
 * Capture the Agency and Mobile Money manual screenshots — K-70 onwards.
 *
 * ## What this is
 *
 * `docs/polytos-restructuring/CLIENT-DOCUMENTATION-PLAN.md` §9 holds the
 * screenshot register for the client manuals, and §9.2 reserves **K-70 to
 * K-84** for the agency captures, renumbered on 7 December 2026 because
 * K-47 to K-53 had already been delivered and the held list would have
 * overwritten seven approved pictures. This script takes those fifteen, and
 * the seven the register does not name — provider services, payment channels,
 * both withdrawal fee modes, reconciliation and provider retirement — which
 * continue from **K-85** rather than reusing anything.
 *
 * ## Read-only, deliberately
 *
 * §9.4 is explicit, and the integration capture followed it: this signs in,
 * opens screens and photographs them. It records no transaction, posts no
 * journal entry and changes no setting. The two withdrawal-fee captures fill
 * a form and never submit it, which writes nothing: what they are evidence of
 * is the choice the counter is offered, not a posting.
 *
 * It runs against the isolated end-to-end stack — real PostgreSQL, the real
 * PostgREST binary, the production Next build, database `lending_e2e` — whose
 * every name, telephone number and figure is invented. No real customer
 * appears in any of them.
 *
 * ## Usage
 *
 *   npm run e2e:up                       # once
 *   source <(npm run e2e:env --silent)
 *   node scripts/manuals/capture-agency-manuals.mjs
 */

import { chromium } from 'playwright';
import { mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const BASE = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3000';
const STATE = join(process.cwd(), '.e2e/state');
const OUT = join(process.cwd(), 'docs/polytos-restructuring/evidence/manuals');

/** 1440 wide at a device scale of 2, which is what the register's others are. */
const WIDTH = 1440;
const SCALE = 2;
/** The height a screen is opened at before it is measured. */
const VIEWPORT = { width: WIDTH, height: 900 };
/**
 * The tallest a capture may be.
 *
 * Chromium will not always render a very tall page, and the manual does not
 * want one: past this the picture is a page of a document nobody reads.
 */
const MAX_HEIGHT = 6200;

/**
 * The register, in order.
 *
 * `as` is the role the capture must be taken as — it is part of the evidence,
 * because half of these screens show a different thing, or nothing at all, to
 * a different role. `prepare` fills a form without submitting it.
 */
const REGISTER = [
  // --- §9.2's reserved block, K-70 to K-84 -------------------------------
  { id: 'K-70', as: 'owner', path: '/agency', name: 'agency-rail-two-modules' },
  {
    id: 'K-71',
    as: 'owner',
    path: '/agency/categories',
    name: 'provider-category-register',
    card: /^The register$/,
  },
  {
    id: 'K-72',
    as: 'owner',
    path: '/agency/categories',
    name: 'register-a-category',
    card: /^Register a category$/,
  },
  {
    id: 'K-73',
    as: 'owner',
    path: '/agency/providers',
    name: 'provider-register',
    card: /^Providers$/,
  },
  {
    id: 'K-74',
    as: 'manager',
    path: '/agency/providers',
    name: 'register-a-provider',
    card: /^Register a bank or other provider$/,
  },
  {
    id: 'K-75',
    as: 'owner',
    path: '/agency/providers',
    name: 'provider-approval',
    card: /^Approve a provider.s commercial terms$/,
  },
  {
    id: 'K-76',
    as: 'owner',
    path: '/agency/float',
    name: 'agent-account-detail-with-float',
  },
  {
    id: 'K-77',
    as: 'secretary',
    path: '/agency/record?module=banking',
    name: 'agent-banking-record-a-transaction',
  },
  {
    id: 'K-78',
    as: 'secretary',
    path: '/agency/record?module=mobile_money',
    name: 'mobile-money-record-a-transaction',
  },
  {
    id: 'K-79',
    as: 'owner',
    path: '/agency/lines?module=mobile_money',
    name: 'mobile-money-register-a-line',
    card: /^Open an agent line$/,
  },
  { id: 'K-80', as: 'secretary', path: '/agency/transfers', name: 'float-trade' },
  { id: 'K-81', as: 'secretary', path: '/agency/cash-banking', name: 'cash-banking' },
  { id: 'K-82', as: 'owner', path: '/agency/commission', name: 'commission-daily-run' },
  { id: 'K-83', as: 'owner', path: '/agency/money', name: 'settlement' },
  {
    id: 'K-84',
    as: 'owner',
    path: '/agency/reports?module=mobile_money',
    name: 'agency-reports-scoped',
  },

  // --- continuing from K-85, for what §9.2 does not name -----------------
  {
    id: 'K-85',
    as: 'owner',
    path: '/agency/providers',
    name: 'register-a-service',
    card: /^Register a service$/,
  },
  {
    id: 'K-86',
    as: 'owner',
    path: '/settings/payments',
    name: 'payment-method-register',
    card: /^Payment methods$/,
  },
  {
    id: 'K-87',
    as: 'secretary',
    path: '/agency/record?module=mobile_money',
    name: 'withdrawal-fee-deducted',
    prepare: 'feeDeducted',
  },
  {
    id: 'K-88',
    as: 'secretary',
    path: '/agency/record?module=mobile_money',
    name: 'withdrawal-fee-collected',
    prepare: 'feeCollected',
  },
  {
    id: 'K-89',
    as: 'manager',
    path: '/agency/reconciliation/float',
    name: 'float-reconciliation',
  },
  {
    id: 'K-90',
    as: 'manager',
    path: '/agency/reconciliation/cash',
    name: 'cash-reconciliation',
  },
  {
    id: 'K-91',
    as: 'owner',
    path: '/agency/lines?module=mobile_money',
    name: 'agent-lines-registered',
  },
  { id: 'K-92', as: 'owner', path: '/agency/payables', name: 'provider-payables' },
  {
    id: 'K-93',
    as: 'owner',
    path: '/agency/providers',
    name: 'retire-a-service',
    card: /^Retire a service, or bring one back$/,
  },
  {
    id: 'K-94',
    as: 'owner',
    path: '/agency/providers',
    name: 'take-a-provider-out-of-service',
    card: /^Make a provider live, or take it out of service$/,
  },
  {
    id: 'K-95',
    as: 'owner',
    path: '/agency/categories',
    name: 'retire-a-category',
    card: /^Retire a category, or bring one back$/,
  },
  {
    id: 'K-96',
    as: 'owner',
    path: '/agency/providers',
    name: 'register-an-agent-account',
    card: /^Register an agent account$/,
  },
  {
    id: 'K-97',
    as: 'owner',
    path: '/agency/providers',
    name: 'approve-a-float-facility',
    card: /^Approve a float facility$/,
  },
  {
    id: 'K-98',
    as: 'owner',
    path: '/agency/providers',
    name: 'set-an-approval-threshold',
    card: /^Set an approval threshold$/,
  },
  { id: 'K-99', as: 'secretary', path: '/agency/pending', name: 'pending-verification' },
  {
    id: 'K-100',
    as: 'owner',
    path: '/settings/payments',
    name: 'register-a-cash-account',
    card: /^Register a cash account$/,
  },
];

/** Choose the option whose text matches, from a labelled select. */
async function choose(scope, label, option) {
  const select = scope.getByLabel(label);
  const value = await select
    .locator('option')
    .filter({ hasText: option })
    .first()
    .getAttribute('value');
  if (value === null) throw new Error(`no option matching ${String(option)}`);
  await select.selectOption(value);
}

const WITHDRAWAL = /MTN Mobile Money \(demonstration\) — Cash out of a wallet/i;

/**
 * Fill the counter form as far as the fee question, without submitting it.
 *
 * Nothing is recorded: the evidence wanted here is the control the counter is
 * offered and the sentence it produces, both of which exist before the button
 * is pressed.
 */
async function prepareFee(page, mode) {
  const form = page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: /^record transaction$/i }) })
    .first();
  const branch = form.getByLabel(/^Branch$/i);
  if ((await branch.count()) > 0) await choose(form, /^Branch$/i, /BR2601/);
  await choose(form, /^Service$/i, WITHDRAWAL);
  await form.getByLabel(/^Amount \(UGX\)/i).fill('50000');
  await form.getByLabel(/^Customer fee$/i).selectOption(mode);
  await form.getByLabel(/^Fee amount \(UGX\)/i).fill('500');
  await form.getByLabel(/^Customer identifier/i).fill('+256772100144');
  await form.getByLabel(/^Provider reference/i).fill('MM-DEMO-5501');
  // Nudge the derived panel into view for the picture.
  await form.getByText(/what crosses the counter/i).scrollIntoViewIfNeeded();
}

const PREPARERS = {
  feeDeducted: (page) => prepareFee(page, 'deduct_from_payout'),
  feeCollected: (page) => prepareFee(page, 'collect_separately'),
};

async function main() {
  mkdirSync(OUT, { recursive: true });

  const browser = await chromium.launch({
    args: ['--no-sandbox'],
    ...(existsSync('/opt/pw-browsers/chromium')
      ? { executablePath: '/opt/pw-browsers/chromium' }
      : {}),
  });

  const contexts = new Map();
  const results = [];

  for (const shot of REGISTER) {
    if (!contexts.has(shot.as)) {
      contexts.set(
        shot.as,
        await browser.newContext({
          storageState: join(STATE, `${shot.as}.json`),
          viewport: VIEWPORT,
          deviceScaleFactor: SCALE,
        }),
      );
    }
    const page = await contexts.get(shot.as).newPage();
    let status = 'captured';
    try {
      const response = await page.goto(`${BASE}${shot.path}`, {
        waitUntil: 'networkidle',
        timeout: 45_000,
      });
      const code = response?.status() ?? 0;
      if (code !== 200) throw new Error(`HTTP ${String(code)}`);

      // A screen that rendered its error boundary is a photograph of a
      // defect, and §9.4 forbids one. Refuse rather than write it.
      const body = await page.locator('body').innerText();
      if (/Something went wrong|An error occurred|Application error/i.test(body)) {
        throw new Error('error boundary');
      }

      if (shot.prepare !== undefined) await PREPARERS[shot.prepare](page);

      // A card, when the manual wants one figure rather than one screen.
      //
      // Several of these screens are a whole chapter's worth of cards on one
      // route: `/agency/providers` alone carries twelve forms. A page capture
      // of it is 12,000 pixels tall and useless as a figure — a reader cannot
      // be pointed at "the picture" when the picture is the entire
      // configuration surface. So a capture may name the card it wants, by
      // its heading, and photograph that element alone.
      if (shot.card !== undefined) {
        const heading = page.getByRole('heading', { name: shot.card }).first();
        if ((await heading.count()) === 0) throw new Error('no such card');
        const card = heading.locator(
          'xpath=ancestor::div[contains(@class,"shadow-xs")][1]',
        );
        if ((await card.count()) === 0) throw new Error('card has no panel');
        await card.scrollIntoViewIfNeeded();
        await page.waitForTimeout(300);
        await card.screenshot({ path: join(OUT, `${shot.id}-${shot.name}.png`) });
        results.push({ ...shot, status });
        console.log(
          `${shot.id.padEnd(6)} ${shot.as.padEnd(10)} ${shot.name.padEnd(42)} ${status}`,
        );
        await page.close();
        continue;
      }

      await page.waitForTimeout(400);

      // Grown to the content and captured as a viewport, not `fullPage`.
      //
      // The shell's navigation rail is `position: fixed`. A full-page capture
      // paints a fixed element once, at the scroll offset it occupied, so the
      // rail landed halfway down a 3,000-pixel picture with the page flowing
      // behind it — accurate to the DOM and useless as documentation. Sizing
      // the window to the document instead means there is nothing to scroll,
      // the rail is where a reader sees it, and the whole screen is in frame.
      const needed = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.setViewportSize({
        width: WIDTH,
        height: Math.min(Math.max(needed, 900), MAX_HEIGHT),
      });
      await page.waitForTimeout(500);
      await page.screenshot({ path: join(OUT, `${shot.id}-${shot.name}.png`) });
    } catch (error) {
      status = `NOT CAPTURED — ${String(error).split('\n')[0].slice(0, 110)}`;
    }
    results.push({ ...shot, status });
    console.log(
      `${shot.id.padEnd(6)} ${shot.as.padEnd(10)} ${shot.name.padEnd(42)} ${status}`,
    );
    await page.close();
  }

  for (const context of contexts.values()) await context.close();
  await browser.close();

  const failed = results.filter((r) => r.status !== 'captured');
  console.log(
    `\n${String(results.length - failed.length)}/${String(results.length)} captured`,
  );
  if (failed.length > 0) process.exitCode = 1;
}

await main();

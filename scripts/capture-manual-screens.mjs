/**
 * The client manuals' held Agency screenshots — K-70 to K-86.
 *
 * ## What this is
 *
 * A delivery tool, not a test. It signs in with the harness's own storage
 * states, opens each screen the screenshot register holds, and writes one PNG
 * per capture into `docs/polytos-restructuring/evidence/manuals/`. Nothing
 * here asserts anything about what it photographs; the assertions live in the
 * browser suite.
 *
 * `CLIENT-DOCUMENTATION-PLAN.md` §9.2 names every capture, the role it must be
 * taken as, and why it was held. §9.4 gives the rules this script follows:
 *
 *   1. a demonstration database only — the harness seed is synthetic
 *   2. no credential is ever on screen: it restores a session, types nothing
 *   3. full page, at a stated viewport
 *   4. three viewports for anything in D3 and D4, which is the counter's work
 *   5. after Phase 9, never before — a screenshot of a defect is a defect in
 *      the manual
 *
 * ## It writes nothing
 *
 * Every capture is a GET. No form is submitted, no money is recorded, no
 * setting is changed. That is why it is safe to run against the same stack the
 * browser suite uses, before or after it.
 *
 * ## Two numbers name one screen
 *
 * K-71/K-72 and K-73/K-74 were written when registering a category and
 * registering a provider were screens of their own. F16 and §6.1 made each the
 * register screen's own section, so each pair is one route. The pair is still
 * captured twice, because the second of each is the one the manual shows a
 * *Manager* — who is offered different controls — and that difference is the
 * thing being documented. This is recorded in the run's report rather than
 * hidden.
 *
 *   bash tests/e2e/harness/stack.sh up
 *   bash tests/e2e/harness/stack.sh env > /tmp/env && set -a && . /tmp/env && set +a
 *   node scripts/capture-manual-screens.mjs
 */
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = process.cwd();
const OUT =
  process.env.SHOT_DIR ?? join(ROOT, 'docs/polytos-restructuring/evidence/manuals');
const BASE = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3000';

mkdirSync(OUT, { recursive: true });

/**
 * The float account K-76 photographs.
 *
 * Taken from the environment rather than `fixtures.json`, because the manifest
 * is rewritten by whichever stack seeded last and a stale one sends this to a
 * 404 that looks like a defect in the screen.
 */
const ACCOUNT_ID = process.env.K76_ACCOUNT_ID ?? '';
const MEMBERSHIP_ID = process.env.K22_MEMBERSHIP_ID ?? '';
const LOAN_ID = process.env.K28_LOAN_ID ?? '';
const SAVINGS_ID = process.env.K30_SAVINGS_ID ?? '';
const CLAIM_ID = process.env.K33_CLAIM_ID ?? '';

const DESKTOP = { name: 'desktop', width: 1440, height: 900 };
const PHONE = { name: 'phone', width: 390, height: 844 };

/** Rule 4: the counter's own screens, which D3 documents at three widths. */
const COUNTER = [DESKTOP, { name: 'tablet', width: 820, height: 1180 }, PHONE];

const CAPTURES = [
  { k: 'K-70', name: 'agency-rail', role: 'owner', path: '/agency' },
  {
    k: 'K-71',
    name: 'provider-category-register',
    role: 'owner',
    path: '/agency/categories',
  },
  {
    k: 'K-72',
    name: 'register-a-category',
    role: 'owner',
    path: '/agency/categories',
    // F16 made registering a category a section of the register screen, so a
    // full-page capture here would be K-71 again with a different filename —
    // two identical figures in the manual, one of them mislabelled. This
    // photographs the card instead: the innermost element holding both that
    // heading and a form, so it does not depend on how the card nests. A
    // documented departure from §9.4's rule 3, for the reason rule 3 exists.
    card: 'Register a category',
  },
  { k: 'K-73', name: 'provider-register', role: 'owner', path: '/agency/providers' },
  { k: 'K-74', name: 'register-a-provider', role: 'manager', path: '/agency/providers' },
  { k: 'K-75', name: 'provider-approval', role: 'owner', path: '/agency/pending' },
  {
    k: 'K-76',
    name: 'agent-account-with-float',
    role: 'owner',
    path: ACCOUNT_ID === '' ? null : `/agency/accounts/${ACCOUNT_ID}`,
    skip: ACCOUNT_ID === '' ? 'K76_ACCOUNT_ID is not set' : null,
  },
  {
    k: 'K-77',
    name: 'agent-banking-record',
    role: 'secretary',
    path: '/agency/record?module=banking',
    viewports: COUNTER,
  },
  {
    k: 'K-78',
    name: 'mobile-money-record',
    role: 'secretary',
    path: '/agency/record?module=mobile_money',
    viewports: COUNTER,
  },
  { k: 'K-79', name: 'mobile-money-register-line', role: 'owner', path: '/agency/lines' },
  {
    k: 'K-80',
    name: 'float-trade',
    role: 'secretary',
    path: '/agency/transfers',
    viewports: COUNTER,
  },
  {
    k: 'K-81',
    name: 'cash-banking',
    role: 'secretary',
    path: '/agency/cash-banking',
    viewports: COUNTER,
  },
  { k: 'K-82', name: 'commission-daily-run', role: 'owner', path: '/agency/commission' },
  { k: 'K-83', name: 'settlement', role: 'owner', path: '/agency/payables' },
  { k: 'K-84', name: 'agency-reports', role: 'owner', path: '/agency/reports' },
  {
    k: 'K-85',
    name: 'payment-method-register',
    role: 'owner',
    path: '/settings/payments',
  },
  /*
   * §9.3's captures, held until F17 and released by it.
   *
   * Every one of these screens named a hardcoded payment-method list — MTN and
   * Airtel — so a manual printed before F17 would have named two networks the
   * business may not use. They now read the register, so they can be
   * photographed. The plan calls this "the largest single reason the manuals
   * cannot be finished today"; it is no longer a reason.
   *
   * All but K-33 belong to D3, the counter's manual, so rule 4 takes them at
   * three widths. K-33 is D2's and is taken at the desktop width only.
   */
  {
    k: 'K-22',
    name: 'fee-receipt',
    role: 'secretary',
    path: MEMBERSHIP_ID === '' ? null : `/membership/${MEMBERSHIP_ID}`,
    skip: MEMBERSHIP_ID === '' ? 'K22_MEMBERSHIP_ID is not set' : null,
    viewports: COUNTER,
  },
  {
    k: 'K-28',
    name: 'repayment-and-receipt',
    role: 'secretary',
    // Not `/loans/<id>`: the loan's own page carries no payment method and no
    // repayment form. A repayment is recorded at `/payments/new`, which is the
    // screen that reads the channel register, and `?loanId=` prefills it
    // against the live loan the register entry asks for. Capturing the loan
    // page here would have put a screen with no method list into the manual
    // as the figure for "Repayment and its receipt".
    path: LOAN_ID === '' ? null : `/payments/new?loanId=${LOAN_ID}`,
    skip: LOAN_ID === '' ? 'K28_LOAN_ID is not set' : null,
    viewports: COUNTER,
  },
  {
    k: 'K-30',
    name: 'savings-deposit',
    role: 'secretary',
    path: SAVINGS_ID === '' ? null : `/savings/${SAVINGS_ID}/deposit`,
    skip: SAVINGS_ID === '' ? 'K30_SAVINGS_ID is not set' : null,
    viewports: COUNTER,
  },
  {
    k: 'K-31',
    name: 'withdrawal-request',
    role: 'secretary',
    path: SAVINGS_ID === '' ? null : `/savings/${SAVINGS_ID}/withdraw`,
    skip: SAVINGS_ID === '' ? 'K30_SAVINGS_ID is not set' : null,
    viewports: COUNTER,
  },
  {
    k: 'K-33',
    name: 'benefit-claim-assessed',
    role: 'manager',
    path: CLAIM_ID === '' ? null : `/benefits/claims/${CLAIM_ID}`,
    skip: CLAIM_ID === '' ? 'K33_CLAIM_ID is not set' : null,
  },
  {
    k: 'K-86',
    name: 'float-reconciliation',
    role: 'manager',
    path: '/agency/reconciliation/float',
  },
];

const preinstalled = process.env.E2E_CHROMIUM ?? '/opt/pw-browsers/chromium';
const executablePath = existsSync(preinstalled)
  ? preinstalled
  : chromium.executablePath();
const browser = await chromium.launch({ executablePath });

const stateFor = (role) => {
  const file = join(ROOT, '.e2e', 'state', `${role}.json`);
  if (!existsSync(file)) {
    throw new Error(
      `no signed-in state for ${role}. Run \`npx playwright test --project=setup\` first.`,
    );
  }
  return JSON.parse(readFileSync(file, 'utf8'));
};

const taken = [];
const failed = [];
const skipped = [];

for (const capture of CAPTURES) {
  if (capture.skip !== null && capture.skip !== undefined) {
    skipped.push(`${capture.k} — ${capture.skip}`);
    continue;
  }

  for (const viewport of capture.viewports ?? [DESKTOP]) {
    const context = await browser.newContext({
      storageState: stateFor(capture.role),
      viewport: { width: viewport.width, height: viewport.height },
      // Rule 3 and the register's own note: the delivered captures are at a
      // device scale of 2, so these match them rather than looking softer
      // beside them on the same page.
      deviceScaleFactor: 2,
      ...(viewport.name === 'phone' ? { isMobile: true, hasTouch: true } : {}),
    });
    const page = await context.newPage();
    const label = `${capture.k} ${capture.name} (${viewport.name}, as ${capture.role})`;

    try {
      const response = await page.goto(`${BASE}${capture.path}`, {
        waitUntil: 'domcontentloaded',
        timeout: 30_000,
      });
      const status = response?.status();
      if (status !== 200) {
        failed.push(`${label} → HTTP ${String(status)}`);
        continue;
      }
      if (/\/login/.test(page.url())) {
        failed.push(`${label} → redirected to the sign-in page`);
        continue;
      }
      // An error boundary photographs as a screen, which is exactly the
      // failure rule 5 exists to prevent.
      const boundary = await page
        .getByText(/Something went wrong|Application error/i)
        .count();
      if (boundary > 0) {
        failed.push(`${label} → an error boundary is on the page`);
        continue;
      }
      await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});

      const suffix =
        (capture.viewports ?? [DESKTOP]).length > 1 ? `-${viewport.name}` : '';
      const file = join(OUT, `${capture.k}-${capture.name}${suffix}.png`);

      if (capture.card === undefined) {
        await page.screenshot({ path: file, fullPage: true });
        taken.push(label);
      } else {
        const card = page
          .locator('div')
          .filter({ has: page.getByRole('heading', { name: capture.card, exact: true }) })
          .filter({ has: page.locator('form') })
          .last();
        const count = await card.count();
        if (count === 0) {
          failed.push(
            `${label} → no card holds the heading "${capture.card}" and a form`,
          );
          continue;
        }
        await card.scrollIntoViewIfNeeded();
        await card.screenshot({ path: file });
        taken.push(`${label} — the "${capture.card}" card only`);
      }
    } catch (error) {
      failed.push(`${label} → ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      await context.close();
    }
  }
}

await browser.close();

console.log(`\n  taken:   ${String(taken.length)}`);
for (const line of taken) console.log(`    ${line}`);
if (skipped.length > 0) {
  console.log(`\n  skipped: ${String(skipped.length)}`);
  for (const line of skipped) console.log(`    ${line}`);
}
if (failed.length > 0) {
  console.log(`\n  FAILED:  ${String(failed.length)}`);
  for (const line of failed) console.log(`    ${line}`);
}
console.log('');
process.exit(failed.length > 0 ? 1 : 0);

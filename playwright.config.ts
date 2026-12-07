import { defineConfig, devices } from '@playwright/test';
import { existsSync } from 'node:fs';

import {
  assertTestBrowserUrl,
  assertTestDatabaseUrl,
} from './tests/helpers/test-targets';

/**
 * The browser tests.
 *
 * ## Why these exist
 *
 * Phases 1–8 shipped 2,584 passing tests, a clean typecheck and a clean lint,
 * and three defects that every one of them missed: every authenticated page
 * rendered an error boundary, `/users` returned a 500, and no payment could be
 * recorded at all. None of the three is visible from a unit test, because none
 * of them is a unit: the first was a Tailwind token that emitted no CSS, the
 * second a PostgREST relationship ambiguity, the third a multi-step form that
 * unmounted its own inputs. Each needed a browser, a real HTTP server and a
 * real database to show itself.
 *
 * So these tests drive the production build against a real PostgreSQL with
 * every migration applied, the real PostgREST binary, and synthetic data —
 * `tests/e2e/harness/stack.sh`. They are slow and few, and they cover the
 * paths where a failure means the business cannot operate: signing in,
 * registering a client, taking a loan to disbursement, recording a payment,
 * reversing it, and reading the reports.
 *
 * ## Running them
 *
 *   tests/e2e/harness/stack.sh up
 *   source <(tests/e2e/harness/stack.sh env)
 *   npx playwright test
 *   tests/e2e/harness/stack.sh down
 *
 * They are deliberately not in `npm test`: that must stay runnable without a
 * database, and these need one. `npm run test:e2e` runs them against a stack
 * that is already up.
 */

const baseURL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3000';
assertTestBrowserUrl(baseURL);
if (process.env.E2E_DATABASE_URL) {
  assertTestDatabaseUrl(process.env.E2E_DATABASE_URL, 'browser');
}

/**
 * The browser binary.
 *
 * This sandbox ships a Chromium under `PLAYWRIGHT_BROWSERS_PATH` whose build
 * number need not match the one the installed `@playwright/test` would fetch,
 * and it has no network to fetch another. Pointing at the provided binary is
 * what makes these tests runnable here; where a matching download exists,
 * `E2E_CHROMIUM` is unset and Playwright resolves its own.
 */
const executablePath = process.env.E2E_CHROMIUM ?? '/opt/pw-browsers/chromium';
const browser = existsSync(executablePath) ? { launchOptions: { executablePath } } : {};

const config = defineConfig({
  testDir: './tests/e2e/specs',
  outputDir: './.e2e/playwright',

  // Each spec signs in, writes to the database and reads it back. Parallel
  // workers would race over the same seeded loans — the money is shared
  // state, so the tests are serial.
  fullyParallel: false,
  workers: 1,

  // A flake here is a defect: everything these tests talk to is local and
  // deterministic. Retrying would hide the defect rather than report it.
  retries: 0,
  forbidOnly: !!process.env.CI,

  timeout: 60_000,
  expect: { timeout: 10_000 },

  reporter: process.env.CI ? [['github'], ['list']] : [['list']],

  use: {
    baseURL,
    // The harness serves the application over plain HTTP on loopback; its
    // own certificate is only used for the auth shim, which Node trusts via
    // NODE_EXTRA_CA_CERTS. The browser never speaks to the shim directly.
    ignoreHTTPSErrors: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    // Uganda. The dates on every screen are the business timezone's dates,
    // and a test running in UTC would read yesterday's.
    timezoneId: 'Africa/Kampala',
    locale: 'en-UG',
  },

  projects: [
    {
      // Signs each role in once and saves its storage state. Everything else
      // depends on this, because the sign-in limiter is deliberately tight
      // and a suite that signed in per test would exhaust it.
      name: 'setup',
      testMatch: /auth\.setup\.ts$/,
      use: { ...devices['Desktop Chrome'], ...browser },
    },
    {
      // 1440×900 — the counter laptop.
      name: 'desktop',
      dependencies: ['setup'],
      // Polytos Phase 8. The fresh-installation suite is excluded from every
      // ordinary project and has one of its own, below.
      // Polytos Phase 8. The fresh-installation suite is excluded from every
      // ordinary project and has one of its own, below; the document-storage
      // suite is excluded for the same reason — it needs an object store that
      // the ordinary stack does not start.
      testIgnore: [
        /auth\.setup\.ts$/,
        /membership-fresh-install\.write\.spec\.ts$/,
        /document-storage\.write\.spec\.ts$/,
        /opening-business\.write\.spec\.ts$/,
        // Polytos Phase 10. The operational-acceptance lifecycle needs an
        // installation with nothing in it but the bootstrapped Owner, and has
        // a project of its own below.
        /phase10-lifecycle\.write\.spec\.ts$/,
      ],
      use: {
        ...devices['Desktop Chrome'],
        ...browser,
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: 'tablet',
      dependencies: ['setup'],
      // Narrow on purpose: 768px is the width where a two-column layout has to
      // decide, and running the whole suite a third time would buy very little
      // for a lot of minutes. `phase2-authorization` is here because Polytos
      // Phase 2 §4 asks for the acceptance scenarios at all three widths, and
      // `phase3-portal` because Phase 3 §4.3 asks the same of the customer
      // portal — *"Ensure desktop, tablet and mobile usability"* — and the
      // tablet is the width at which the portal's two-column figures and its
      // nine-entry navigation have to choose between the bar and the drawer.
      // `phase4-lending` joins them because Polytos Phase 4 §11 asks the same
      // of the loan application workbench, which is the screen that phase
      // rebuilt: its action panel, its outstanding requirements and its
      // review all have to be reachable at the width where a two-column
      // layout has to decide.
      // `phase5-capital` because Phase 5 §6 asks the same of the capital
      // workflow, `phase6-agency` because Phase 6 asks it of the restructured
      // Agency rail, and `phase7-registries` because Phase 7 §11 asks for all
      // thirty-two at three widths. Each is the read-only half of its suite:
      // the write halves own the ledger and run once, on desktop.
      //
      // Integration: this list is the union of both tracks'. Neither track's
      // viewport requirement is dropped to resolve the overlap.
      testMatch:
        /(?:policy-update|certification-responsive|phase2-authorization|phase3-portal|phase4-lending|phase5-capital|phase6-agency|phase7-registries)\.spec\.ts$/,
      use: {
        ...devices['Desktop Chrome'],
        ...browser,
        viewport: { width: 768, height: 1024 },
        hasTouch: true,
      },
    },
    {
      // 390×844 — the phone the field officer actually carries. §5 of Phase 9
      // exists because this viewport was never tested.
      name: 'mobile',
      dependencies: ['setup'],
      use: {
        ...devices['Pixel 7'],
        ...browser,
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
      // The write flows are asserted once, on the desktop project; the mobile
      // project covers layout, navigation and reachability. Running every
      // write twice would double the money in the seeded database.
      testIgnore: [/\.write\.spec\.ts$/, /auth\.setup\.ts$/],
    },
    {
      // A business opening for the first time.
      //
      // Phase 8 §16.4: *"the empty-installation path is verified at the
      // database layer, not in a browser. The harness seeds a working book
      // before the application starts, so no browser session exists against a
      // database with no company in it."* `stack.sh` now has a mode that
      // applies every migration and then runs only the real production
      // bootstrap, `scripts/bootstrap-owner.ts`, so that stack exists:
      //
      //     bash tests/e2e/harness/stack.sh down
      //     E2E_OPENING_BUSINESS=1 E2E_PG_DB=lending_opening_e2e \
      //       bash tests/e2e/harness/stack.sh up
      //     source <(E2E_OPENING_BUSINESS=1 E2E_PG_DB=lending_opening_e2e \
      //       bash tests/e2e/harness/stack.sh env)
      //     npx playwright test --project=opening-business
      //
      // **No `setup` dependency**, which is the one thing that makes this
      // project different in kind. `auth.setup.ts` signs in the four seeded
      // roles; on this installation three of them do not exist. The suite
      // signs its three people in itself — once each, saving the session, so
      // that it stays inside the eight-in-five-minutes sign-in limit it is
      // also subject to — and those sign-ins are part of what it verifies.
      //
      // On the ordinary seeded stack the suite steps aside, the way
      // `fresh-install` does, so the `browser` gate stays green.
      //
      // It answers the write-once monthly convention, like `fresh-install`,
      // so it runs on a database of its own and is declared above that
      // project — which the assertion below keeps last.
      name: 'opening-business',
      testMatch: /opening-business\.write\.spec\.ts$/,
      use: {
        ...devices['Desktop Chrome'],
        ...browser,
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      // Polytos Phase 10 — operational acceptance, as one continuous business
      // life, on an installation holding nothing but the bootstrapped Owner.
      //
      // A project of its own for the same reason `opening-business` is one:
      // the ordinary stack seeds a working book before the application
      // starts, and Scenario A *is* the business coming into existence.
      // Scenario G then reconciles the books against a total this suite is
      // the only author of, which it cannot be on a seeded database.
      //
      //     bash tests/e2e/harness/stack.sh down
      //     E2E_OPENING_BUSINESS=1 E2E_PG_DB=lending_phase10_e2e \
      //       bash tests/e2e/harness/stack.sh up
      //     source <(E2E_OPENING_BUSINESS=1 E2E_PG_DB=lending_phase10_e2e \
      //       bash tests/e2e/harness/stack.sh env)
      //     E2E_PHASE_10=1 npx playwright test --project=phase-10
      //
      // **No `setup` dependency.** `auth.setup.ts` signs in the four seeded
      // roles; three of them do not exist here until Scenario A hires them.
      // The suite signs its own people in, once each, and those sign-ins are
      // part of what it verifies.
      //
      // It answers the write-once monthly convention, like `fresh-install`
      // and `opening-business`, so it too is declared above that project.
      //
      // On an ordinary stack it steps aside — `E2E_PHASE_10` is unset there —
      // so a plain `npx playwright test` cannot be reddened by it.
      name: 'phase-10',
      testMatch: /phase10-lifecycle\.write\.spec\.ts$/,
      use: {
        ...devices['Desktop Chrome'],
        ...browser,
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      // Document upload against a real object store.
      //
      // Phase 4 recorded limitation L-1 and Phase 8 restated it as §16.1:
      // *"supporting-document upload is not verified through a browser
      // against real object storage. The harness has no object store."* It
      // now can have one — `tests/e2e/harness/storage.sh` starts the real
      // `supabase/storage-api` and `shim.mjs` proxies `/storage/v1` to it —
      // but only when the stack is brought up asking for it, because the
      // service needs a container runtime and the ordinary gates do not have
      // one to depend on.
      //
      // A project of its own rather than a spec in `desktop`, for two
      // reasons. The ordinary stack has no object store, so every test here
      // would be asserting against a 503 there — the suite steps aside when
      // `E2E_STORAGE_URL` is unset, which is what keeps a plain
      // `npx playwright test` (the `browser` gate) green without anything
      // being weakened; what closes the limitation is the recorded run, not
      // the guard. And the real storage schema has to be installed *before*
      // this project's migrations run, which is a different database build:
      //
      //     bash tests/e2e/harness/stack.sh down
      //     E2E_STORAGE=1 E2E_PG_DB=lending_storage_e2e \
      //       bash tests/e2e/harness/stack.sh up
      //     source <(E2E_STORAGE=1 E2E_PG_DB=lending_storage_e2e \
      //       bash tests/e2e/harness/stack.sh env)
      //     npx playwright test --project=document-storage
      //
      // Declared above `fresh-install` because that one must stay last; the
      // assertion below enforces it.
      name: 'document-storage',
      dependencies: ['setup'],
      testMatch: /document-storage\.write\.spec\.ts$/,
      use: {
        ...devices['Desktop Chrome'],
        ...browser,
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      // Polytos Phase 8, §6 and §9.
      //
      // One suite that cannot run beside the others, because the decision it
      // makes cannot be unmade. The monthly repayment convention is
      // write-once by design — loans are scheduled against it, and §8 says a
      // settings change must not move a collection date on an agreement
      // already made — so the only honest way to assert an Owner choosing it
      // in a browser is on an installation nobody else is using.
      //
      // Answering it on the shared stack would also retire the open decision
      // that `member-loans.spec.ts` and `phase4-member-lending.write.spec.ts`
      // exist to show: the harness leaves it open so the refusal of a
      // three-month loan can be seen.
      //
      // So it runs against a stack of its own, on its own database:
      //
      //     bash tests/e2e/harness/stack.sh down
      //     E2E_PG_DB=lending_fresh_e2e bash tests/e2e/harness/stack.sh up
      //     npx playwright test --project=fresh-install
      //
      // It is a separate project rather than a separate config so that the
      // fixtures, the sign-in setup and the reporters are the same ones.
      name: 'fresh-install',
      dependencies: ['setup'],
      testMatch: /membership-fresh-install\.write\.spec\.ts$/,
      use: {
        ...devices['Desktop Chrome'],
        ...browser,
        viewport: { width: 1440, height: 900 },
      },
    },
  ],
});

/**
 * `fresh-install` must be the last project, and that is now checked.
 *
 * Phase 8 recorded this as an ordinary ordering dependency rather than a
 * guarantee, and said so in its §16: the project answers the monthly
 * repayment convention, which is write-once (D14), and several suites —
 * `member-loans.spec.ts` and `phase4-member-lending.write.spec.ts` — exist to
 * show the refusals that only happen while that question is still open. With
 * `workers: 1` a plain `npx playwright test` runs the projects in the order
 * they are declared, so the suite is green because this project is declared
 * last.
 *
 * Nothing said so to a reader moving a project, and the failure it causes
 * surfaces somewhere else entirely: eligibility scenarios failing on terms
 * they expected to be open, several files away, with nothing pointing here.
 *
 * Playwright's `dependencies` cannot express it — naming the other projects
 * there would also drag them into `--project=fresh-install`, which is the
 * dedicated command this project is run by. So the invariant is asserted
 * instead. It costs nothing at run time and it fails at load, before any
 * browser starts, naming the reason.
 */
const LAST_PROJECT = 'fresh-install';
const declared = (config.projects ?? []).map((project) => project.name);
const position = declared.indexOf(LAST_PROJECT);

if (position !== -1 && position !== declared.length - 1) {
  throw new Error(
    `The '${LAST_PROJECT}' project must be declared last; it is at position ` +
      `${String(position + 1)} of ${String(declared.length)} (${declared.join(', ')}). ` +
      'It answers the write-once monthly repayment convention (D14), and the ' +
      'suites that assert the refusals which only occur while that question is ' +
      'open must therefore run before it. Moving it up turns those suites red ' +
      'for a reason that is not theirs. See the project note above.',
  );
}

export default config;

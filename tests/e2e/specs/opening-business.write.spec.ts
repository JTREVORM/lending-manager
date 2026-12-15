import { join } from 'node:path';

import { evidenceOpening } from './evidence';
import {
  expect,
  expectNoErrorBoundary,
  queryHarness,
  queryHarnessOne,
  signInAs,
  test,
  waitForHydration,
} from './fixtures';

/**
 * A business opening for the first time, in a browser, from nothing.
 *
 * ## The limitation this closes
 *
 * Phase 8 §16.4, recorded rather than smoothed over:
 *
 *   "The empty-installation path is verified at the database layer, not in a
 *    browser. The harness seeds a working book before the application starts,
 *    so no browser session exists against a database with no company in it."
 *
 * That was a property of the harness. `stack.sh` now has a mode in which it
 * applies every migration and then does exactly one more thing — runs
 * `scripts/bootstrap-owner.ts`, the real production bootstrap, the only path
 * in the system that creates authority from nothing. No seed. No book. No
 * client, no loan, no membership, no journal entry, and no member of staff
 * but the first Owner, who arrives owing a password change.
 *
 * Everything this suite then asserts, the Owner and the Secretary have to do
 * through the interface, in order, because nothing has been done for them.
 *
 *     bash tests/e2e/harness/stack.sh down
 *     E2E_OPENING_BUSINESS=1 E2E_PG_DB=lending_opening_e2e \
 *       bash tests/e2e/harness/stack.sh up
 *     source <(E2E_OPENING_BUSINESS=1 E2E_PG_DB=lending_opening_e2e \
 *       bash tests/e2e/harness/stack.sh env)
 *     npx playwright test --project=opening-business
 *
 * ## Why it has no `setup` dependency
 *
 * Every other project depends on `auth.setup.ts`, which signs in the four
 * seeded roles and saves their browser state. On this installation three of
 * those four people do not exist and the fourth has a different phone number,
 * so the suite signs itself in — and the sign-ins are part of what is being
 * verified, not a precondition of it.
 *
 * ## Serial, and deliberately one long story
 *
 * The order is the requirement. A Secretary cannot be created before the
 * Owner has changed their password, membership cannot open before the
 * decisions are answered, nobody can be enrolled before membership opens, and
 * the enrolment needs a second member of staff to witness it. Each test is a
 * step, and a step that fails stops the ones after it rather than reporting
 * four failures for one cause.
 */

test.describe.configure({ mode: 'serial' });

/** The password `stack.sh` gives the bootstrapped Owner. Harness-only. */
const BOOTSTRAP_PASSWORD = process.env.HARNESS_PASSWORD ?? 'Screenshot#Demo2026';

/** What the Owner changes it to at first sign-in. Never printed. */
const OWNER_PASSWORD = 'Opening#Business2026';

const OWNER_PHONE = process.env.E2E_OPENING_OWNER_PHONE ?? '0772400401';

/**
 * The staff this business hires, and the member it registers.
 *
 * Invented people, as everything in this harness is. The phone numbers are in
 * a block nothing else in the suite uses, so a second run against a database
 * that was not recreated fails on the duplicate rather than quietly reusing
 * somebody.
 */
const MANAGER = { name: 'Ssekandi Julius Mukasa', phone: '0772400402' };
const SECRETARY = { name: 'Nabukenya Ritah Kigongo', phone: '0772400403' };
const MEMBER = { name: 'Kyomuhendo Doreen Ahimbisibwe', phone: '0772400411' };
const STAFF_PASSWORD = 'Counter#Opening2026';
const SECRETARY_PASSWORD = 'Counter#Chosen2026';
const MEMBER_PASSWORD = 'Member#Opening2026';
const MEMBER_CHOSEN_PASSWORD = 'MyOwn#Portal2026';

/**
 * Where each person's signed-in session is kept between tests.
 *
 * ## Why these exist
 *
 * Every test in this file used to start with `signInAs`, and the suite failed
 * two thirds of the way through with the member-lending section "not found" —
 * on the sign-in page, because that sign-in had been refused. That was not a
 * bug in the screen. `LIMITS['auth.sign-in']` in `lib/security/rate-limit.ts`
 * allows eight attempts in five minutes, counted per address and per
 * identifier both, and this suite was making fourteen inside one minute.
 *
 * The limiter was right and the suite was wrong, in the ordinary sense as
 * much as the technical one: an Owner setting a business up signs in once and
 * then does the work. So each of the three people here signs in once and
 * their session is carried forward from the moment their password is settled.
 * Three sign-ins against a budget of eight, with nothing relaxed to get
 * there — `resetRateLimits()` is in the fixtures and is deliberately not used
 * here, because a suite that clears the counter cannot notice the day the
 * application starts spending somebody's budget for them.
 *
 * Not `stateFile()`, whose `Who` is the set of people the seeded harness
 * creates. Nobody in this file is one of them.
 */
const SESSION = (who: string): string =>
  join(process.cwd(), '.e2e/state', `opening-${who}.json`);

/**
 * This suite can be run once against a given database.
 *
 * It answers the monthly repayment convention, which is write-once by design
 * (D14), and it hires two people by name. Said here with the remedy, rather
 * than left to surface as a duplicate-phone refusal three tests later.
 *
 * ## Why the first check skips and the two after it fail
 *
 * There are two different situations, and only one of them is a fault.
 *
 * A plain `npx playwright test` — which is what the `browser` gate in
 * `.github/workflows/ci.yml` runs, with no project filter — reaches this
 * project on the ordinary seeded stack, where `E2E_OPENING_BUSINESS` was
 * never set. Nothing is broken there; this suite simply needs a stack it was
 * not given, so it steps aside, exactly as `fresh-install` does for the same
 * reason. Failing instead would turn a required gate red for an environment
 * question, and a red gate that is normal is worse than no gate.
 *
 * Once the mode *has* been asked for, a stale installation is a fault, and
 * the two checks below fail. Reaching them means the stack was brought up for
 * this suite and the suite was then run twice, or something signed in first —
 * both of which produce a confusing failure much later if not caught here.
 *
 * The skip is therefore not how §16.4 stays open. What closes it is a run
 * that was actually executed: `PHASE-8-HANDOVER.md` records the database, the
 * commands and the evidence directory, and the evidence log is the run itself.
 */
test.beforeAll(async () => {
  const remedy =
    'Run `bash tests/e2e/harness/stack.sh down`, then ' +
    '`E2E_OPENING_BUSINESS=1 E2E_PG_DB=lending_opening_e2e ' +
    'bash tests/e2e/harness/stack.sh up`, then re-source ' +
    '`stack.sh env` and run `npx playwright test --project=opening-business`.';

  test.skip(
    (process.env.E2E_OPENING_BUSINESS ?? '0') !== '1',
    'This suite needs an installation that is opening for the first time, ' +
      `and this stack was not brought up for one. ${remedy}`,
  );

  const staff = await queryHarnessOne<{ count: string }>(
    `select pg_catalog.count(*)::text as count
       from public.user_roles where role_key <> 'client'`,
  );

  expect(
    staff.count,
    'This installation already has more than the one bootstrapped Owner, so ' +
      `it is not opening for the first time. ${remedy}`,
  ).toBe('1');

  // The Owner must still owe the password change. Without this the suite
  // reports its third test as a failed assertion about a redirect, when what
  // is true is that this Owner has already signed in once — which is exactly
  // what happened while this suite was being written.
  const owner = await queryHarnessOne<{ must_change_password: boolean }>(
    `select p.must_change_password
       from public.profiles p
       join public.user_roles ur on ur.profile_id = p.id
      where ur.role_key = 'owner_admin'`,
  );

  expect(
    owner.must_change_password,
    'The bootstrapped Owner has already changed their password, so this ' +
      `installation has been signed in to before. ${remedy}`,
  ).toBe(true);
});

// ===========================================================================
// 1. There is a business here, and nothing in it
// ===========================================================================

test.describe('the installation before anybody has done anything', () => {
  test('holds the one Owner the bootstrap made, and no book at all', async () => {
    const counts = await queryHarness<{ what: string; how_many: string }>(
      `select 'clients' as what, pg_catalog.count(*)::text as how_many from public.clients
       union all select 'loans', pg_catalog.count(*)::text from public.loans
       union all select 'memberships', pg_catalog.count(*)::text from public.memberships
       union all select 'journal_entries', pg_catalog.count(*)::text from public.journal_entries
       union all select 'savings_accounts', pg_catalog.count(*)::text from public.savings_accounts
       union all select 'staff', pg_catalog.count(*)::text from public.user_roles where role_key <> 'client'
       order by what`,
    );

    const byName = new Map(counts.map((row) => [row.what, row.how_many]));

    // This is the assertion that makes the rest of the suite mean anything:
    // an opening business, not a configured one with its screens revisited.
    expect(byName.get('clients')).toBe('0');
    expect(byName.get('loans')).toBe('0');
    expect(byName.get('memberships')).toBe('0');
    expect(byName.get('journal_entries')).toBe('0');
    expect(byName.get('savings_accounts')).toBe('0');
    expect(byName.get('staff')).toBe('1');
  });

  test('has not answered the monthly collection question', async () => {
    const monthly = await queryHarnessOne<{ month_anchor: string | null }>(
      "select month_anchor from public.repayment_frequencies where key = 'monthly'",
    );
    expect(monthly.month_anchor).toBeNull();
  });
});

// ===========================================================================
// 2. The Owner signs in
// ===========================================================================

test.describe('the Owner signs in for the first time', () => {
  test('is sent to change the bootstrap password, and does', async ({ page }) => {
    const landed = await signInAs(page, OWNER_PHONE, BOOTSTRAP_PASSWORD);

    // `bootstrap-owner.ts` sets `must_change_password`, so the first screen is
    // not the dashboard. That is the whole point of the bootstrap: the
    // operator's temporary password cannot become the Owner's password.
    expect(landed).toBe('/account/password');
    await expectNoErrorBoundary(page);
    await evidenceOpening(page, '01-owner-must-change-password');

    // The bootstrap password is not asked for again: the operator set it,
    // so they know it, and the Owner signed in with it a moment ago. The
    // form only takes the password the Owner is choosing.
    expect(await page.getByLabel(/^Current password/).count()).toBe(0);
    await page.getByLabel(/^New password/).fill(OWNER_PASSWORD);
    await page.getByLabel(/^Confirm new password/).fill(OWNER_PASSWORD);
    await page.getByRole('button', { name: /set password and continue/i }).click();

    await expect
      .poll(
        async () => {
          // By role rather than by phone: the stored phone is normalised to
          // +256… and reconstructing that here would be a second
          // implementation of `normalizeUgandanPhone` for a test to disagree
          // with. There is exactly one owner_admin on this installation.
          const owner = await queryHarnessOne<{ must_change_password: boolean }>(
            `select p.must_change_password
               from public.profiles p
               join public.user_roles ur on ur.profile_id = p.id
              where ur.role_key = 'owner_admin'`,
          );
          return owner.must_change_password;
        },
        { timeout: 20_000, message: 'the password change never took effect' },
      )
      .toBe(false);

    // Carried forward, rather than signed in again by every test below.
    await page.context().storageState({ path: SESSION('owner') });
  });
});

test.describe('the Owner, now signed in', () => {
  test.use({ storageState: SESSION('owner') });

  test('can open the dashboard of an empty business', async ({ page }) => {
    await page.goto('/');
    await expectNoErrorBoundary(page);

    // The capability set is restored only once the password is the Owner's
    // own — `resolveAuthContext` empties `permissions` while
    // `must_change_password` is true — so a rendered dashboard with the
    // administration rail on it is the evidence that the account is live.
    await expect(page.getByRole('heading', { name: /Business summary/i })).toBeVisible();
    await evidenceOpening(page, '02-owner-dashboard-empty-business');
  });
});

// ===========================================================================
// 3. The company's own details
// ===========================================================================

test.describe('the Owner configures the company', () => {
  test.use({ storageState: SESSION('owner') });

  test('saves the trading name and it is what the shell then shows', async ({ page }) => {
    await page.goto('/settings');
    await expectNoErrorBoundary(page);
    await waitForHydration(page, 'form');

    const company = page.getByRole('region', { name: /^Company$/ });
    await company.getByLabel(/^Trading name/).fill('Bugolobi Savings and Credit');
    await company.getByLabel(/^Registered name/).fill('Bugolobi Savings and Credit Ltd');
    await company.getByLabel(/^Phone$/).fill('0772400400');

    await page.getByRole('button', { name: 'Save company details' }).click();

    await expect
      .poll(
        async () => {
          // `company_settings.company_name`. "Trading name" is what the
          // screen calls it, which is the business's word for it; the column
          // keeps the name it has always had.
          const settings = await queryHarnessOne<{ company_name: string | null }>(
            'select company_name from public.company_settings where id = 1',
          );
          return settings.company_name;
        },
        { timeout: 20_000, message: 'the company details were never saved' },
      )
      .toBe('Bugolobi Savings and Credit');

    await evidenceOpening(page, '03-company-configured');
  });
});

// ===========================================================================
// 4. The staff
// ===========================================================================

/**
 * The staff directory renders every name twice — a card list for a phone
 * (`md:hidden`) and a table from tablet upwards (`hidden md:block`) — so
 * `getByText(name)` matches two nodes and `.first()` is whichever of the two
 * React happened to emit first, not whichever one this viewport shows. At the
 * desktop viewport that is the phone card, which is hidden, and the assertion
 * fails while the screen is perfectly correct. Filtering on visibility asks
 * the question that was meant: the name is on the screen, in whatever
 * rendering this width uses, exactly once.
 */
function onScreen(page: import('@playwright/test').Page, name: string) {
  return page.getByText(name).filter({ visible: true });
}

test.describe('the Owner creates the staff', () => {
  test.use({ storageState: SESSION('owner') });

  async function createStaff(
    page: import('@playwright/test').Page,
    who: { name: string; phone: string },
    role: 'manager' | 'secretary_treasurer',
  ): Promise<void> {
    await page.goto('/users/new');
    await expectNoErrorBoundary(page);
    await waitForHydration(page, 'form');

    await page.getByLabel(/^Full name/).fill(who.name);
    await page.getByLabel(/^Phone number/).fill(who.phone);
    await page.getByLabel(/^Role/).selectOption(role);
    await page.getByLabel(/^Temporary password/).fill(STAFF_PASSWORD);

    await page.getByRole('button', { name: 'Create staff account' }).click();

    await expect
      .poll(
        async () => {
          const rows = await queryHarness<{ role_key: string }>(
            `select ur.role_key
               from public.user_roles ur
               join public.profiles p on p.id = ur.profile_id
              where p.full_name = $1`,
            [who.name],
          );
          return rows[0]?.role_key ?? 'none';
        },
        { timeout: 20_000, message: `${who.name} was never created` },
      )
      .toBe(role);
  }

  test('creates the Manager', async ({ page }) => {
    await createStaff(page, MANAGER, 'manager');
    await evidenceOpening(page, '04-manager-created');
  });

  test('creates the Secretary/Treasurer', async ({ page }) => {
    await createStaff(page, SECRETARY, 'secretary_treasurer');

    await page.goto('/users');
    await expectNoErrorBoundary(page);
    await expect(onScreen(page, MANAGER.name), MANAGER.name).toHaveCount(1);
    await expect(onScreen(page, SECRETARY.name), SECRETARY.name).toHaveCount(1);
    await evidenceOpening(page, '05-staff-created');
  });
});

// ===========================================================================
// 5. The membership programme, configured from nine open decisions
// ===========================================================================

/** The section of the settings screen a reader is looking at. */
function section(page: import('@playwright/test').Page, name: string | RegExp) {
  return page.getByRole('region', { name });
}

/**
 * Wait for a section's Save to have actually happened.
 *
 * The same reasoning as `membership-fresh-install.write.spec.ts`: a
 * `getByText(/saved/i)` matches prose that is already on the page before the
 * button is pressed, so every database read after it races the server action.
 * The success `Alert` has `role="status"` and only exists after a save.
 */
async function expectSaved(region: ReturnType<typeof section>): Promise<void> {
  await expect(
    region.getByRole('status').filter({ hasText: /settings saved/i }),
  ).toBeVisible({ timeout: 20_000 });
}

test.describe('the Owner configures the membership programme', () => {
  test.use({ storageState: SESSION('owner') });

  test('opens Membership Settings on the terms the business itself recorded', async ({
    page,
  }) => {
    await page.goto('/membership/settings');
    await expectNoErrorBoundary(page);

    const running = section(page, 'What the business is running');

    // The readiness panel on an installation where nothing has been switched
    // on yet. §5 of the Phase 8 brief: a closed activity explains itself in
    // business terms rather than looking like a permission failure.
    await expect(running).toContainText(/Nothing is running yet/i);

    // ## What a fresh installation actually starts from
    //
    // This is the assertion this test was first written the wrong way round.
    // It expected every one of D13's five decisions to be unanswered on the
    // screen, and the screen showed "No — every qualifying month counts".
    // That was not the screen inventing a policy. Two draft policy versions
    // ship in the migrations, and `membership_terms_baseline()` chooses the
    // one carrying the most decisions already recorded — which is version
    // 2.0, `20261028001300_official_policy_version.sql`, titled "official
    // policy, management decisions of October 2026". Those are the client's
    // own recorded decisions, not defaults this system picked.
    //
    // So what D13 guarantees is not that the fields are empty. It is that no
    // answer is ever invented: every decision offers "Not chosen yet", and
    // what a field shows is what some recorded version of the business's own
    // terms says. That is what is asserted here, by reading the baseline out
    // of the database and comparing the screen to it — which would catch a
    // screen that defaulted a field, and which the emptiness assertion would
    // not have caught at all.
    const baseline = await queryHarnessOne<{
      version: string;
      qualifying_months_consecutive: boolean | null;
      interest_method: string | null;
      medical_benefit_cap_mode: string | null;
      profit_distribution_basis: string | null;
    }>(
      `select version,
              qualifying_months_consecutive,
              interest_method,
              medical_benefit_cap_mode,
              profit_distribution_basis
         from public.membership_terms_baseline()`,
    );

    expect(baseline.version, 'the shipped official policy is the baseline').toBe('2.0');

    const consecutive = page.getByLabel('Must qualifying months run consecutively?');

    // Every decision can be left unanswered. The option exists whether or not
    // this installation's baseline happens to have answered the question.
    await expect(consecutive.getByRole('option', { name: 'Not chosen yet' })).toHaveCount(
      1,
    );

    // And the answer on the screen is the recorded one, either way.
    await expect(consecutive).toHaveValue(
      baseline.qualifying_months_consecutive === null
        ? ''
        : baseline.qualifying_months_consecutive
          ? 'yes'
          : 'no',
    );

    // The two decisions the shipped policy genuinely leaves open arrive open,
    // and are the only ones that do. An opening business has to answer these
    // two itself before the medical ceiling and any distribution can be run.
    expect(baseline.medical_benefit_cap_mode, 'the yearly ceiling is open').toBeNull();
    expect(baseline.profit_distribution_basis, 'the share rule is open').toBeNull();

    await expect(page.getByLabel('Yearly ceiling on the medical benefit')).toHaveValue(
      '',
    );
    await expect(page.getByLabel('How the share is worked out')).toHaveValue('');

    await evidenceOpening(page, '06-membership-settings-baseline');
  });

  test('saves the general section, which is what opens enrolment', async ({ page }) => {
    await page.goto('/membership/settings');
    await waitForHydration(page, 'form');

    const general = section(page, /^General membership$/);
    await general.getByLabel(/^Programme name/).fill('Bugolobi Members Scheme');
    await general.getByLabel(/^Registration fee \(UGX\)/).fill('30000');
    await general
      .getByRole('button', { name: 'Save general membership settings' })
      .click();
    await expectSaved(general);

    // Read through `membership_terms_baseline()`, not off a settings row.
    // Every one of these answers is a *term*, and a term lives on a policy
    // version: a save writes a new version rather than editing figures loans
    // were priced from, which is what keeps D-whatever's "no approved loan is
    // repriced" true. `membership_settings` holds only which activities are
    // offered; the first version of this spec read the terms from there and
    // got `column "programme_name" does not exist`.
    const terms = await queryHarnessOne<{
      title: string;
      registration_fee: string;
    }>(`select title, registration_fee from public.membership_terms_baseline()`);
    expect(terms.title).toBe('Bugolobi Members Scheme');
    expect(Number(terms.registration_fee)).toBe(30_000);

    const settings = await queryHarnessOne<{ enrolment_offered: boolean }>(
      `select enrolment_offered from public.membership_settings where id = 1`,
    );
    expect(settings.enrolment_offered).toBe(true);

    await evidenceOpening(page, '07-general-membership-saved');
  });

  test('answers the two savings decisions', async ({ page }) => {
    await page.goto('/membership/settings');
    await waitForHydration(page, 'form');

    const savings = section(page, /^Savings$/);
    await savings
      .getByLabel('Must qualifying months run consecutively?')
      .selectOption('no');
    await savings
      .getByLabel('Withdrawing savings while a member loan is outstanding')
      .selectOption('blocked');
    await savings.getByRole('button', { name: 'Save savings settings' }).click();
    await expectSaved(savings);

    const settings = await queryHarnessOne<{
      qualifying_months_consecutive: boolean | null;
      savings_withdrawal_with_active_loan: string | null;
    }>(
      `select qualifying_months_consecutive, savings_withdrawal_with_active_loan
         from public.membership_terms_baseline()`,
    );
    expect(settings.qualifying_months_consecutive).toBe(false);
    expect(settings.savings_withdrawal_with_active_loan).toBe('blocked');

    await evidenceOpening(page, '08-savings-decisions-answered');
  });

  test('answers the three lending decisions and chooses the monthly convention', async ({
    page,
  }) => {
    await page.goto('/membership/settings');
    await waitForHydration(page, 'form');

    const lending = section(page, /^Member lending$/);

    // The convention is write-once (D14), which is why this suite runs on an
    // installation of its own. The screen shows the two answers with worked
    // examples beside them before one is chosen.
    await expect(lending).toContainText(/Monthly repayment date convention/);

    await lending.getByLabel('How often the rate is charged').selectOption('per_month');
    await lending.getByLabel('What the rate is charged on').selectOption('flat');
    await lending
      .getByLabel('How much a member may borrow against their savings (times)')
      .fill('1.50');
    await lending
      .getByLabel('Monthly repayment date convention')
      .selectOption('clamp_to_month_end');

    await lending.getByRole('button', { name: 'Save member lending settings' }).click();
    await expectSaved(lending);

    const settings = await queryHarnessOne<{
      interest_basis: string | null;
      interest_method: string | null;
      savings_to_loan_multiplier_bps: number | null;
    }>(
      `select interest_basis, interest_method, savings_to_loan_multiplier_bps
         from public.membership_terms_baseline()`,
    );
    expect(settings.interest_basis).toBe('per_month');
    expect(settings.interest_method).toBe('flat');
    expect(settings.savings_to_loan_multiplier_bps).toBe(15000);

    // And the cadence the whole loan book will be scheduled against.
    const monthly = await queryHarnessOne<{
      month_anchor: string | null;
      is_active: boolean;
    }>(
      `select month_anchor, is_active
         from public.repayment_frequencies where key = 'monthly'`,
    );
    expect(monthly.month_anchor).toBe('clamp_to_month_end');
    expect(monthly.is_active).toBe(true);

    await evidenceOpening(page, '09-lending-decisions-and-convention');
  });

  test('answers the five benefit decisions', async ({ page }) => {
    await page.goto('/membership/settings');
    await waitForHydration(page, 'form');

    const benefits = section(page, /^Membership benefits$/);
    await benefits
      .getByLabel('Yearly ceiling on the medical benefit')
      .selectOption('no_separate_cap');
    await benefits.getByLabel('Medical claims a year').fill('2');
    await benefits
      .getByLabel('Which year the ceiling is measured over')
      .selectOption('calendar_year');
    await benefits.getByLabel('Confirmations of a death').fill('3');
    await benefits
      .getByLabel(/^How a member qualifies/)
      .selectOption('savings_qualifying_months');

    await benefits.getByRole('button', { name: 'Save benefit settings' }).click();
    await expectSaved(benefits);

    await evidenceOpening(page, '10-benefit-decisions-answered');
  });

  test('membership is now available, and the readiness panel says so', async ({
    page,
  }) => {
    await page.goto('/membership/settings');
    await expectNoErrorBoundary(page);

    const running = section(page, 'What the business is running');
    await expect(running).not.toContainText(/Nothing is running yet/i);

    // Read from the database as well as the screen, because "available" is a
    // state the posting functions and the guard triggers consult, not a label.
    // Both halves, because they are two different things and an activity
    // needs both. `membership_settings.*_offered` is the business's answer to
    // "are we running this?"; the policy version's `is_*_enabled` is whether
    // the terms that activity needs have been settled. A screen can only say
    // "available" when both are true.
    const state = await queryHarnessOne<{
      enrolment_offered: boolean;
      savings_offered: boolean;
      member_lending_offered: boolean;
      benefits_offered: boolean;
    }>(
      `select enrolment_offered, savings_offered,
              member_lending_offered, benefits_offered
         from public.membership_settings where id = 1`,
    );

    const enabled = await queryHarnessOne<{
      is_enrolment_enabled: boolean;
      is_savings_enabled: boolean;
      is_member_lending_enabled: boolean;
      is_benefits_enabled: boolean;
    }>(
      `select is_enrolment_enabled, is_savings_enabled,
              is_member_lending_enabled, is_benefits_enabled
         from public.membership_terms_baseline()`,
    );
    expect(state.enrolment_offered, 'enrolment is offered').toBe(true);
    expect(state.savings_offered, 'savings are offered').toBe(true);
    expect(state.member_lending_offered, 'member lending is offered').toBe(true);
    expect(state.benefits_offered, 'benefits are offered').toBe(true);

    expect(enabled.is_enrolment_enabled, 'enrolment terms are settled').toBe(true);
    expect(enabled.is_savings_enabled, 'savings terms are settled').toBe(true);
    expect(enabled.is_member_lending_enabled, 'lending terms are settled').toBe(true);
    expect(enabled.is_benefits_enabled, 'benefit terms are settled').toBe(true);

    // And the function the enrolment and posting paths actually consult,
    // asked per activity against the version now in force. Two arguments, not
    // none: `membership_intake_open(p_version_id uuid, p_activity text)`.
    const intake = await queryHarnessOne<{
      version: string;
      enrolment: boolean;
      savings: boolean;
      lending: boolean;
      benefits: boolean;
    }>(
      `select v.version,
              public.membership_intake_open(v.id, 'enrolment') as enrolment,
              public.membership_intake_open(v.id, 'savings') as savings,
              public.membership_intake_open(v.id, 'lending') as lending,
              public.membership_intake_open(v.id, 'benefits') as benefits
         from public.membership_terms_baseline() v`,
    );

    // 2.0 shipped; the Owner's four saves each wrote a revision of the same
    // programme rather than editing the shipped terms in place.
    expect(intake.version, 'the terms in force are a revision of 2.0').toMatch(
      /^2\.[1-9][0-9]*$/,
    );
    expect(intake.enrolment, 'enrolment intake is open').toBe(true);
    expect(intake.savings, 'savings intake is open').toBe(true);
    expect(intake.lending, 'member lending intake is open').toBe(true);
    expect(intake.benefits, 'benefit intake is open').toBe(true);

    await evidenceOpening(page, '11-membership-available');
  });

  test('and the enrolment screen is open rather than explaining a refusal', async ({
    page,
  }) => {
    await page.goto('/membership/enrol');
    await expectNoErrorBoundary(page);
    await expect(page.getByText(/Enrolment is not open yet/i)).toHaveCount(0);
    await evidenceOpening(page, '12-enrolment-open');
  });
});

// ===========================================================================
// 6. The Secretary registers the first member
// ===========================================================================

test.describe('the Secretary registers the first member', () => {
  test('signs in, changes the temporary password, and registers the customer', async ({
    page,
  }) => {
    // The temporary password the Owner typed is not the Secretary's password
    // either: `createStaffAccount` sets `must_change_password` the same way
    // the bootstrap does.
    const landed = await signInAs(page, SECRETARY.phone, STAFF_PASSWORD);
    expect(landed).toBe('/account/password');

    // Not the current password: an administrator issued this one, so
    // they know it, and the server has just seen it used to sign in.
    expect(await page.getByLabel(/^Current password/).count()).toBe(0);
    await page.getByLabel(/^New password/).fill(SECRETARY_PASSWORD);
    await page.getByLabel(/^Confirm new password/).fill(SECRETARY_PASSWORD);
    await page.getByRole('button', { name: /set password and continue/i }).click();

    await expect
      .poll(
        async () => {
          const row = await queryHarnessOne<{ must_change_password: boolean }>(
            `select p.must_change_password from public.profiles p
              where p.full_name = $1`,
            [SECRETARY.name],
          );
          return row.must_change_password;
        },
        { timeout: 20_000, message: 'the Secretary never changed their password' },
      )
      .toBe(false);

    await page.context().storageState({ path: SESSION('secretary') });

    await evidenceOpening(page, '13-secretary-signed-in');

    // Register the customer, with the online account in the same act — which
    // is the capability Phase 3 gave the counter (D8, `clients:manage_login`).
    await page.goto('/clients/new');
    await expectNoErrorBoundary(page);
    await waitForHydration(page, 'form');

    await page.getByLabel(/^Full name/).fill(MEMBER.name);
    await page.getByLabel(/^Sex/).selectOption('female');
    await page.getByLabel(/^Date of birth/).fill('1988-07-14');
    await page.getByLabel(/^Phone number/).fill(MEMBER.phone);
    await page.getByLabel(/^Occupation/).fill('Produce trader');
    await page.getByLabel(/^Village or area/).fill('Bugolobi');
    await page.getByLabel(/^District/).fill('Kampala');

    await page.getByLabel(/Create online account for this customer/i).check();
    await page.getByLabel(/^Phone number for signing in/).fill(MEMBER.phone);
    await page.getByLabel(/^Temporary password/).fill(MEMBER_PASSWORD);

    await page.getByRole('button', { name: /^Register client$/ }).click();

    await expect
      .poll(
        async () => {
          const rows = await queryHarness<{ id: string }>(
            'select id from public.clients where full_name = $1',
            [MEMBER.name],
          );
          return rows.length;
        },
        { timeout: 25_000, message: 'the customer was never registered' },
      )
      .toBe(1);

    await evidenceOpening(page, '14-customer-registered');
  });

  test('the customer login exists and is linked to the client record', async () => {
    const client = await queryHarnessOne<{
      id: string;
      profile_id: string | null;
      client_number: string;
    }>('select id, profile_id, client_number from public.clients where full_name = $1', [
      MEMBER.name,
    ]);

    // §4.4 of Phase 3: the login is linked, not merely created.
    expect(client.profile_id).not.toBeNull();
    expect(client.client_number).toMatch(/^CL/);

    const login = await queryHarnessOne<{
      auth_user_id: string | null;
      must_change_password: boolean;
      role_key: string | null;
    }>(
      `select p.auth_user_id,
              p.must_change_password,
              (select ur.role_key from public.user_roles ur
                where ur.profile_id = p.id limit 1) as role_key
         from public.profiles p
        where p.id = $1`,
      [client.profile_id],
    );

    expect(login.auth_user_id).not.toBeNull();
    expect(login.role_key).toBe('client');
    // A customer the counter created owes a password change too.
    expect(login.must_change_password).toBe(true);
  });
});

test.describe('the Secretary enrols that customer as a member', () => {
  test.use({ storageState: SESSION('secretary') });

  test('takes the fee and opens the savings account', async ({ page }) => {
    const client = await queryHarnessOne<{ id: string; full_name: string }>(
      'select id, full_name from public.clients where full_name = $1',
      [MEMBER.name],
    );

    await page.goto(`/membership/enrol?clientId=${client.id}`);
    await expect(page).toHaveURL(/\/membership\/enrol/);
    await expectNoErrorBoundary(page);
    await waitForHydration(page, 'form');

    await page.getByLabel(/name signed as member/i).fill(client.full_name);

    // A second member of staff has to witness it, and the database refuses a
    // witness who is also the recorder — which is why the Manager had to be
    // created before this step could exist at all.
    await page.getByLabel('Who witnessed it?').selectOption({ index: 1 });

    const method = page.locator('select[name="paymentMethod"]').first();
    if ((await method.count()) > 0) await method.selectOption('cash');

    await page.getByRole('button', { name: /^continue$/i }).click();
    await expect(page.getByText(/confirm this enrolment/i).first()).toBeVisible();
    await evidenceOpening(page, '15-enrolment-confirmation');

    await page.getByRole('button', { name: /enrol and collect/i }).click();
    await page.waitForURL(/\/membership\/[0-9a-f-]{36}/, { timeout: 30_000 });
    await expectNoErrorBoundary(page);

    const membership = await queryHarnessOne<{
      status: string;
      membership_number: string;
      fees: string;
      savings_accounts: string;
    }>(
      `select m.status,
              m.membership_number,
              (select pg_catalog.count(*)::text from public.membership_fee_receipts r
                where r.client_id = m.client_id) as fees,
              (select pg_catalog.count(*)::text from public.savings_accounts s
                where s.membership_id = m.id) as savings_accounts
         from public.memberships m
        where m.client_id = $1`,
      [client.id],
    );

    expect(membership.status).toBe('active');
    expect(membership.membership_number).toMatch(/^MB[0-9]{5,}$/);
    expect(membership.fees).toBe('1');
    expect(membership.savings_accounts).toBe('1');

    // The registration fee the Owner configured is what was taken — income to
    // the business, never part of the member's savings.
    const receipt = await queryHarnessOne<{ amount: string }>(
      `select r.amount::text as amount
         from public.membership_fee_receipts r
        where r.client_id = $1`,
      [client.id],
    );
    expect(Number(receipt.amount)).toBe(30000);

    await evidenceOpening(page, '16-member-enrolled');
  });
});

// ===========================================================================
// 7. The member's own portal
// ===========================================================================

test.describe('the member signs in to the portal', () => {
  test('changes the temporary password and reaches their own sections', async ({
    page,
  }) => {
    const landed = await signInAs(page, MEMBER.phone, MEMBER_PASSWORD);
    expect(landed).toBe('/account/password');

    // Not the current password: an administrator issued this one, so
    // they know it, and the server has just seen it used to sign in.
    expect(await page.getByLabel(/^Current password/).count()).toBe(0);
    await page.getByLabel(/^New password/).fill(MEMBER_CHOSEN_PASSWORD);
    await page.getByLabel(/^Confirm new password/).fill(MEMBER_CHOSEN_PASSWORD);
    await page.getByRole('button', { name: /set password and continue/i }).click();

    await page
      .waitForURL((url) => !url.pathname.startsWith('/account/password'), {
        timeout: 20_000,
      })
      .catch(() => undefined);

    await page.goto('/portal');
    await expectNoErrorBoundary(page);

    // A customer lands in the portal and nowhere near the staff shell.
    //
    // Not `getByRole('navigation', { name: /portal/i })`, which was the first
    // attempt and found nothing: both shells name their navigation "Main
    // navigation", so the name does not tell them apart. What does is a
    // destination only the portal has — and asserting on the member's own
    // savings link also says the nav was built for a member rather than for a
    // customer with no membership.
    expect(new URL(page.url()).pathname).toMatch(/^\/portal/);
    await expect(page.getByRole('link', { name: 'My Savings' }).first()).toBeVisible();

    await page.context().storageState({ path: SESSION('member') });

    await evidenceOpening(page, '17-member-portal');
  });
});

test.describe('the member, now signed in', () => {
  test.use({ storageState: SESSION('member') });

  test('sees their own membership and savings, and no staff route', async ({ page }) => {
    await page.goto('/portal/membership');
    await expectNoErrorBoundary(page);
    const membership = await queryHarnessOne<{ membership_number: string }>(
      `select m.membership_number from public.memberships m
         join public.clients c on c.id = m.client_id
        where c.full_name = $1`,
      [MEMBER.name],
    );
    await expect(page.getByText(membership.membership_number).first()).toBeVisible();
    await evidenceOpening(page, '18-member-portal-membership');

    await page.goto('/portal/savings');
    await expectNoErrorBoundary(page);
    await evidenceOpening(page, '19-member-portal-savings');

    // The isolation Phase 3 built, on an installation where this member is
    // the only person in the book.
    await page.goto('/clients');
    expect(new URL(page.url()).pathname).not.toBe('/clients');
  });
});

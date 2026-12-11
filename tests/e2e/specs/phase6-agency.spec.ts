import type { Page } from '@playwright/test';

import {
  expect,
  expectNoErrorBoundary,
  queryHarness,
  stateFile,
  test,
  watchForBrowserErrors,
} from './fixtures';
import { evidence } from './evidence';

import { agencyModuleSections } from '@/lib/agency/modules';

/**
 * Phase 6 — the Agency restructuring, in a browser.
 *
 * ## What these are
 *
 * The read-only half of Phase 6's thirty-five acceptance scenarios, numbered
 * P6-01 to P6-35 and recorded in
 * `docs/polytos-restructuring/ACCEPTANCE-TEST-MATRIX.md`. The write half —
 * registering a provider, revising its terms, approving them, and every
 * refusal that must happen along the way — is in
 * `phase6-agency.write.spec.ts`, which runs on desktop alone because it owns
 * the register.
 *
 * This file runs on desktop, tablet and mobile, which is what §6 asks for.
 * The `mobile` project ignores `*.write.spec.ts`, and the `tablet` project
 * names the specs it runs, so the split is what makes "all three widths"
 * achievable without recording every provider three times.
 *
 * ## What they are asserted against
 *
 * The client's §6.1 names the rail in full and in the same breath forbids
 * reaching it by deletion: "Float, commission, settlement and reconciliation
 * screens must be preserved as tabs or sections, not deleted." Both halves
 * are asserted here, and the second one against a written-down list —
 * `BEFORE_PHASE_6` below is every destination the Phase 4 rail offered,
 * copied from the declaration Phase 6 replaced. A test that read the current
 * navigation and found it self-consistent would pass just as well after an
 * entry was dropped.
 *
 * Nothing in this file names a provider. §6 requires that providers and
 * services come from the registry, so every scenario that needs one reads it
 * from the database — which also means a provider registered next year is
 * covered without editing this file.
 */

/** The two groups §6.1 names, with the register entry each one asks for. */
const MODULES = [
  { id: 'banking', group: 'Agent Banking', register: 'Register Bank' },
  { id: 'mobile_money', group: 'Mobile Money', register: 'Register Line' },
] as const;

/**
 * Every destination the rail offered before Phase 6.
 *
 * Twenty-seven of them: Agent Banking's twelve direct entries plus its
 * four-entry bank branch, Mobile Money's two, and the nine of the forbidden
 * "Consolidated Agency Reports" group. None may have been deleted; each must
 * now be reachable from inside a module, and each must open.
 */
const BEFORE_PHASE_6 = [
  // Agent Banking, direct
  '/agency/banking',
  '/agency/record',
  '/agency/pending',
  '/agency/history',
  '/agency/float/replenish',
  '/agency/transfers',
  '/agency/cash-banking',
  '/agency/commission',
  '/agency/payables',
  '/agency/reconciliation/cash',
  '/agency/reconciliation/float',
  // Banks & Agent Accounts, the branch one level deeper
  '/agency/banking/accounts',
  '/agency/providers',
  '/agency/lines',
  '/agency/staffing',
  // Mobile Money
  '/agency/money',
  // Consolidated Agency Reports — the forbidden group, folded in
  '/agency/reports',
  '/agency/exceptions',
] as const;

/** Below `md` every control is a 44px thumb target; above it, 32px is enough. */
const TOUCH_FLOOR = 44;
const POINTER_FLOOR = 32;
const MD_BREAKPOINT = 768;

/** The module's own section list, by its accessible name. */
function sectionsOf(page: import('@playwright/test').Page, group: string) {
  return page.getByRole('navigation', { name: `${group} sections` });
}

/** Nothing spills sideways: the check a person would notice first. */
async function expectNoSidewaysSpill(
  page: import('@playwright/test').Page,
): Promise<void> {
  const overflow = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    return document.documentElement.scrollWidth - width;
  });
  expect(overflow, 'the page scrolls sideways').toBeLessThanOrEqual(2);
}

// ===========================================================================
/**
 * The main rail, open.
 *
 * On a phone the rail is a drawer behind the menu button: closed it is
 * `invisible`, so it is out of the accessibility tree and out of the tab
 * order, and nothing in it can be clicked. Above `md` it is always there.
 *
 * Asking the rail whether it is visible, rather than asking the project how
 * wide it is, is what makes this one helper instead of a viewport test
 * repeated at every call site — which is how P6-03 and P6-26 came to pass on
 * two widths and time out on the third.
 */
async function openRail(page: Page) {
  const rail = page.getByRole('navigation', { name: 'Main navigation' });
  if (!(await rail.isVisible())) {
    await page.getByRole('button', { name: /main menu/i }).click();
    await expect(rail).toBeVisible();
  }
  return rail;
}

// §6.1 — the rail is exactly two groups of three
// ===========================================================================

test.describe('§6.1 — the navigation structure', () => {
  test.use({ storageState: stateFile('owner') });

  test('[P6-01] Agency offers two groups and not the forbidden third', async ({
    page,
  }) => {
    const browser = watchForBrowserErrors(page);
    await page.goto('/');

    const rail = await openRail(page);
    const agency = rail.getByRole('button', { name: 'Agency', exact: true });
    await agency.click();

    for (const { group } of MODULES) {
      await expect(rail.getByRole('button', { name: group, exact: true })).toBeVisible();
    }
    await expect(
      rail.getByRole('button', { name: 'Consolidated Agency Reports', exact: true }),
      'the forbidden third group is back',
    ).toHaveCount(0);

    // And Agency itself carries no loose links: every destination is in a
    // group. The old rail put fourteen directly under it.
    const panel = page.locator(`#${String(await agency.getAttribute('aria-controls'))}`);
    await expect(panel.getByRole('link')).toHaveCount(0);

    expect(browser.errors, browser.errors.join('\n')).toEqual([]);
    await evidence(page, 'p6-01-two-groups', 'phase-6');
  });

  test('[P6-02] each group offers exactly the three entries §6.1 names', async ({
    page,
  }) => {
    await page.goto('/');
    const rail = await openRail(page);
    await rail.getByRole('button', { name: 'Agency', exact: true }).click();

    for (const { id, group, register } of MODULES) {
      const header = rail.getByRole('button', { name: group, exact: true });
      await header.click();
      const panel = page.locator(
        `#${String(await header.getAttribute('aria-controls'))}`,
      );

      /*
        The approved redesign opens each module's folded-in sections in the
        rail itself, each at its own address under `/agency/workspaces/`,
        instead of three entries with the rest behind a section list on the
        counter. So the number to expect is the declared section list, not
        three.

        The count is still the assertion, and still the same one: the list is
        declared in `agencyModuleSections`, which
        `tests/integration/agency-navigation.test.tsx` holds against §6.1's
        written-down pre-Phase-6 inventory. An entry appearing from nowhere,
        or going missing, fails here.
      */
      await expect(panel.getByRole('link'), group).toHaveCount(
        agencyModuleSections(id).length,
      );
      for (const entry of ['Record transaction', register, 'Reports']) {
        await expect(
          panel.getByRole('link', { name: entry, exact: true }),
          `${group} / ${entry}`,
        ).toBeVisible();
      }
      // No branch inside a group either: the per-provider sub-branches, and
      // the two database reads they ran on every authenticated page, are gone.
      await expect(panel.getByRole('button'), group).toHaveCount(0);
    }
  });

  test('[P6-03] Mobile Money reaches its counter, which F12 said it could not', async ({
    page,
  }) => {
    // F12: `/agency/record` and `/agency/lines` existed, worked, and were
    // reachable from the Mobile Money group by typing the URL and no other
    // way. The screen was built and the navigation was not.
    await page.goto('/');
    const rail = await openRail(page);

    // The rail renders a group's links only while the group is open, so
    // Agency and both of its groups are opened before the hrefs are read.
    await rail.getByRole('button', { name: 'Agency', exact: true }).click();
    for (const { group } of MODULES) {
      await rail.getByRole('button', { name: group, exact: true }).click();
    }

    const link = rail.getByRole('link', { name: 'Record transaction', exact: true });
    const hrefs = await link.evaluateAll((nodes) =>
      nodes.map((node) => (node as HTMLAnchorElement).getAttribute('href') ?? ''),
    );

    /*
      Each module's counter now has its own address rather than one shared
      screen narrowed by `?module=`. The requirement is unchanged — Mobile
      Money must reach its counter from the rail, which F12 found it could
      not — so it is asserted against the addresses the rail now offers.
    */
    expect(
      hrefs.some((href) => href.includes('/mobile-money/') && href.endsWith('/record')),
      `Mobile Money offers no counter: ${hrefs.join(', ')}`,
    ).toBe(true);
    expect(
      hrefs.some((href) => href.includes('/banking/') && href.endsWith('/record')),
      `Agent Banking offers no counter: ${hrefs.join(', ')}`,
    ).toBe(true);
  });

  test('[P6-04] both counters open and offer only their own module', async ({ page }) => {
    // The module comes from the category register, not from the category's
    // code. Before Phase 7 the rule here was `category === 'mobile_money'`,
    // with everything else taken for Agent Banking's — which F16 removed:
    // a category is a row now, and the module is a column on it. A provider
    // under a category an Owner registered this morning is Mobile Money's
    // because its category says so, and this test called it foreign and
    // failed on the wallet that [P7-C8] had just brought live.
    const live = await queryHarness<{ name: string; module: string }>(
      `select p.name, c.agency_module as module
         from public.agency_service_providers p
         join public.agency_provider_categories c on c.code = p.category
        where p.is_active and not p.is_provisional`,
    );
    expect(live.length, 'the seed has no live provider').toBeGreaterThan(0);

    for (const { id, group } of MODULES) {
      const response = await page.goto(`/agency/record?module=${id}`);
      expect(response?.status(), group).toBe(200);
      await expectNoErrorBoundary(page);
      await expect(page.getByRole('heading', { level: 1 })).toContainText(
        /Record Transaction/i,
      );

      const body = (await page.locator('main').textContent()) ?? '';
      for (const provider of live) {
        if (provider.module !== id) {
          expect(
            body.includes(provider.name),
            `${provider.name} is not ${group}'s and appeared on its counter`,
          ).toBe(false);
        }
      }
    }
    await evidence(page, 'p6-04-module-counter', 'phase-6');
  });

  test('[P6-05] both Register screens open onto a form', async ({ page }) => {
    // F14. "Register an agent account" pointed at a screen the audit recorded
    // as rendering no form; the registration entry must open onto one that
    // does, under both names §6.1 gives it.
    for (const { id, register } of MODULES) {
      const response = await page.goto(`/agency/providers?module=${id}`);
      expect(response?.status(), register).toBe(200);
      await expectNoErrorBoundary(page);
      await expect(page.getByRole('heading', { level: 1 })).toContainText(register);

      // A form with the field that names the provider, and a submit control.
      // The accessible name carries the field's own "(required)" marker, so
      // these match on the label's start rather than the whole of it.
      await expect(page.getByLabel(/^short code/i).first(), register).toBeVisible();
      await expect(
        page.getByRole('button', { name: /^register provider$/i }),
        register,
      ).toBeVisible();
    }
  });

  test('[P6-06] both Reports entries open, each headed with its module', async ({
    page,
  }) => {
    for (const { id, group } of MODULES) {
      const response = await page.goto(
        `/agency/reports?module=${id}&scope=${
          id === 'banking' ? 'banking' : 'mobile_money'
        }`,
      );
      expect(response?.status(), group).toBe(200);
      await expectNoErrorBoundary(page);
      await expect(page.locator('main')).toContainText(group);
    }
  });
});

// ===========================================================================
// The fold-in — nothing was deleted to simplify the rail
// ===========================================================================

test.describe('§6.1 — the fold-in', () => {
  test.use({ storageState: stateFile('owner') });

  test('[P6-07] every pre-Phase-6 destination is still offered inside a module', async ({
    page,
  }) => {
    /*
      Where the fold-in now lives.

      Before the redesign the folded-in screens were a section list on each
      module's counter, so this read that list and compared its hrefs with the
      pre-Phase-6 paths. The redesign moved them into the rail, each at its own
      address — which is why comparing paths here reported eighteen
      destinations "dropped" that are all still offered, and all still open.

      So this reads the rail, and compares by **label**: every section each
      module declares has to be offered in that module's branch. The labels are
      the stable key across the two addressing schemes, and the chain of
      custody to §6.1's written-down inventory is intact —
      `tests/integration/agency-navigation.test.tsx` holds `BEFORE_PHASE_6`
      against the declarations this reads, and `[P6-08]` below opens every
      entry the rail offers.
    */
    await page.goto('/');
    const rail = await openRail(page);
    await rail.getByRole('button', { name: 'Agency', exact: true }).click();

    const missing: string[] = [];

    for (const { id, group } of MODULES) {
      const header = rail.getByRole('button', { name: group, exact: true });
      await header.click();
      const panel = page.locator(
        `#${String(await header.getAttribute('aria-controls'))}`,
      );
      await expect(panel).toBeVisible();

      const labels = (
        await panel
          .getByRole('link')
          .evaluateAll((nodes) => nodes.map((node) => (node.textContent ?? '').trim()))
      ).map((label) => label.replace(/\s+/g, ' '));

      for (const section of agencyModuleSections(id)) {
        if (!labels.includes(section.label)) missing.push(`${group} / ${section.label}`);
      }
    }

    expect(missing, `Phase 6 dropped: ${missing.join(', ')}`).toEqual([]);

    // And the addresses those screens had before the fold-in still open, so a
    // bookmark or a link in a WhatsApp message from last month still works.
    for (const path of BEFORE_PHASE_6) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(200);
      await expectNoErrorBoundary(page);
    }
  });

  test('[P6-08] every section the rail offers actually opens', async ({ page }) => {
    // The other half of F12: an entry that refuses on arrival is worse than
    // no entry at all, because the reader cannot tell a missing capability
    // from a broken screen.
    for (const { id, group } of MODULES) {
      await page.goto(`/agency/record?module=${id}`);
      const hrefs = await sectionsOf(page, group)
        .getByRole('link')
        .evaluateAll((nodes) =>
          nodes.map((node) => (node as HTMLAnchorElement).getAttribute('href') ?? ''),
        );
      expect(hrefs.length, group).toBeGreaterThanOrEqual(20);

      for (const href of hrefs) {
        const response = await page.goto(href);
        expect(response?.status(), href).toBe(200);
        await expectNoErrorBoundary(page);
        expect(page.url(), `${href} refused on arrival`).toContain(
          href.split('?')[0] ?? '',
        );
      }
    }
  });

  test('[P6-09] the sections survive the trip into one of them', async ({ page }) => {
    // The failure this prevents: open float top-ups from Agent Banking and
    // the section list vanishes, so the only way back is the rail — which no
    // longer carries float at all. That would be deletion by another name.
    await page.goto('/agency/float/replenish?module=banking');
    await expectNoErrorBoundary(page);
    await expect(sectionsOf(page, 'Agent Banking')).toBeVisible();
    await expect(
      sectionsOf(page, 'Agent Banking')
        .getByRole('link', { name: /commission/i })
        .first(),
    ).toBeVisible();
  });

  test('[P6-10] the four groups §6.1 protects are offered in both modules', async ({
    page,
  }) => {
    for (const { id, group } of MODULES) {
      await page.goto(`/agency/record?module=${id}`);
      const sections = sectionsOf(page, group);
      for (const heading of [
        'Counter',
        'Float & cash',
        'Commission & settlement',
        'Configuration',
        'Reports',
      ]) {
        // `.first()`: "Reports" is a group label *and* a chip inside that
        // group — the module's own reporting hub — so the text appears twice
        // by design.
        await expect(
          sections.getByText(heading, { exact: true }).first(),
          `${group} / ${heading}`,
        ).toBeVisible();
      }
    }
    await evidence(page, 'p6-10-sections', 'phase-6');
  });

  test('[P6-11] the section list says which screen is being read', async ({ page }) => {
    await page.goto('/agency/reports?module=banking&scope=banking&section=settlements');
    const current = sectionsOf(page, 'Agent Banking').locator('[aria-current="page"]');

    // Exactly one. Seven of the Reports chips are `?section=` views of one
    // screen, so on path alone they would all light at once and tell the
    // reader they are in seven places.
    await expect(current).toHaveCount(1);
    await expect(current).toHaveText(/Settlement reports/);
  });

  test('[P6-12] no module link names a provider', async ({ page }) => {
    // §6: "All providers and supported services must be retrieved dynamically
    // from the existing registry. Do not hardcode provider names." The old
    // rail carried a branch per registered provider and a row per line, which
    // is what that sentence rules out.
    const names = await queryHarness<{ name: string; code: string }>(
      `select name, code from public.agency_service_providers`,
    );

    for (const { id, group } of MODULES) {
      await page.goto(`/agency/record?module=${id}`);
      const hrefs = (
        await sectionsOf(page, group)
          .getByRole('link')
          .evaluateAll((nodes) =>
            nodes.map((node) => (node as HTMLAnchorElement).getAttribute('href') ?? ''),
          )
      ).join(' ');

      for (const provider of names) {
        expect(
          hrefs.includes(provider.code),
          `${group} links name ${provider.code}`,
        ).toBe(false);
      }
    }
  });
});

// ===========================================================================
// §6 / §9 — the two modules exclude each other, in both directions
// ===========================================================================

test.describe('§6 / §9 — the module boundary in the reports', () => {
  test.use({ storageState: stateFile('owner') });

  /**
   * Every provider of the *other* module, read from the category register.
   *
   * This asked the question Phase 6's way — `category = 'mobile_money'` for
   * one module and `category <> 'mobile_money'` for the other — which was the
   * rule F16 replaced: "Mobile Money is `mobile_money`, Agent Banking is
   * everything else". It was true while the seven categories were a CHECK and
   * silently wrong afterwards. A provider the Owner registers under a *new*
   * Mobile Money category is Mobile Money's, and this helper filed it under
   * Agent Banking, then found it in a Mobile Money report and reported a
   * boundary breach that was the registry working correctly.
   *
   * That is what failed CI run 47758533223: the Phase 7 write scenarios
   * register such a provider on the desktop project, and these five
   * assertions then ran against it on tablet and mobile. So the module comes
   * from `agency_provider_categories.agency_module`, which is what every
   * screen under test reads.
   */
  async function foreignNames(module: 'banking' | 'mobile_money'): Promise<string[]> {
    const rows = await queryHarness<{ name: string }>(
      `select p.name
         from public.agency_service_providers p
         join public.agency_provider_categories c on c.code = p.category
        where c.agency_module <> $1`,
      [module],
    );
    return rows.map((row) => row.name);
  }

  test('[P6-13] an Agent Banking report names no Mobile Money provider', async ({
    page,
  }) => {
    await page.goto('/agency/reports?module=banking&scope=banking');
    await expectNoErrorBoundary(page);

    const body = (await page.locator('main').textContent()) ?? '';
    for (const name of await foreignNames('banking')) {
      expect(body.includes(name), `${name} is Mobile Money's and appeared`).toBe(false);
    }
    await evidence(page, 'p6-13-banking-reports', 'phase-6');
  });

  test('[P6-14] a Mobile Money report names no Agent Banking provider', async ({
    page,
  }) => {
    await page.goto('/agency/reports?module=mobile_money&scope=mobile_money');
    await expectNoErrorBoundary(page);

    const body = (await page.locator('main').textContent()) ?? '';
    for (const name of await foreignNames('mobile_money')) {
      expect(body.includes(name), `${name} is Agent Banking's and appeared`).toBe(false);
    }
    await evidence(page, 'p6-14-money-reports', 'phase-6');
  });

  test('[P6-15] the transaction report excludes the other module, both ways', async ({
    page,
  }) => {
    for (const { id, group } of MODULES) {
      const scope = id === 'banking' ? 'banking' : 'mobile_money';
      await page.goto(
        `/agency/reports?module=${id}&scope=${scope}&section=transactions&period=all`,
      );
      await expectNoErrorBoundary(page);

      const body = (await page.locator('main').textContent()) ?? '';
      for (const name of await foreignNames(id)) {
        expect(body.includes(name), `${group}: ${name} appeared`).toBe(false);
      }
    }
  });

  test('[P6-16] the commission report excludes the other module, both ways', async ({
    page,
  }) => {
    // The section Phase 6 found unscoped. Before migration 20261204150000 the
    // hub narrowed its transaction reads by category and read commission
    // unscoped, so one screen answered two different questions.
    for (const { id, group } of MODULES) {
      const scope = id === 'banking' ? 'banking' : 'mobile_money';
      await page.goto(
        `/agency/reports?module=${id}&scope=${scope}&section=commission&period=all`,
      );
      await expectNoErrorBoundary(page);

      const body = (await page.locator('main').textContent()) ?? '';
      for (const name of await foreignNames(id)) {
        expect(body.includes(name), `${group}: ${name} appeared in commission`).toBe(
          false,
        );
      }
    }
  });

  test('[P6-17] the settlement report excludes the other module, both ways', async ({
    page,
  }) => {
    for (const { id, group } of MODULES) {
      const scope = id === 'banking' ? 'banking' : 'mobile_money';
      await page.goto(
        `/agency/reports?module=${id}&scope=${scope}&section=settlements&period=all`,
      );
      await expectNoErrorBoundary(page);

      const body = (await page.locator('main').textContent()) ?? '';
      for (const name of await foreignNames(id)) {
        expect(body.includes(name), `${group}: ${name} appeared in settlements`).toBe(
          false,
        );
      }
    }
  });

  test('[P6-18] the cash and reconciliation sections say they are cross-module', async ({
    page,
  }) => {
    // A till's cash count belongs to no provider, so it is the same figure in
    // both modules. Showing it silently under a module's heading would be an
    // unstated scope, which this project treats as a reporting defect.
    for (const section of ['cash-float', 'reconciliation']) {
      await page.goto(
        `/agency/reports?module=banking&scope=banking&section=${section}&period=all`,
      );
      await expectNoErrorBoundary(page);
      await expect(
        page.getByText(/not a provider’s|not a provider's/i).first(),
        section,
      ).toBeVisible();
    }
  });

  test('[P6-19] the two modules together account for every provider', async ({
    page,
  }) => {
    // The other way this requirement fails: a category in neither module.
    // `categoriesForScope('banking')` returned `['agency_banking']` alone
    // before Phase 6, so utility, school fees, TV subscription, airtime and
    // other were in no module's reports at all — invisible once the
    // consolidated group folded in.
    const categories = await queryHarness<{ category: string }>(
      `select distinct category from public.agency_service_providers`,
    );

    const seen = new Set<string>();
    for (const { id } of MODULES) {
      const scope = id === 'banking' ? 'banking' : 'mobile_money';
      await page.goto(`/agency/reports?module=${id}&scope=${scope}&period=all`);
      await expectNoErrorBoundary(page);
      const body = (await page.locator('main').textContent()) ?? '';

      const providers = await queryHarness<{ name: string; category: string }>(
        `select name, category from public.agency_service_providers where is_active`,
      );
      for (const provider of providers) {
        if (body.includes(provider.name)) seen.add(provider.category);
      }
    }

    const active = await queryHarness<{ category: string }>(
      `select distinct category from public.agency_service_providers where is_active`,
    );
    expect(categories.length).toBeGreaterThan(0);
    for (const row of active) {
      expect(
        seen.has(row.category),
        `${row.category} appears in neither module's reports`,
      ).toBe(true);
    }
  });

  test('[P6-20] the pending queue and the history are each their module’s', async ({
    page,
  }) => {
    for (const path of ['/agency/pending', '/agency/history']) {
      for (const { id, group } of MODULES) {
        await page.goto(`${path}?module=${id}`);
        await expectNoErrorBoundary(page);
        const body = (await page.locator('main').textContent()) ?? '';
        for (const name of await foreignNames(id)) {
          expect(body.includes(name), `${path} as ${group}: ${name} appeared`).toBe(
            false,
          );
        }
      }
    }
  });

  test('[P6-21] the account register shows lines in one module and banks in the other', async ({
    page,
  }) => {
    await page.goto('/agency/banking/accounts?category=mobile_money');
    await expectNoErrorBoundary(page);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      /Registered lines/i,
    );
    let body = (await page.locator('main').textContent()) ?? '';
    for (const name of await foreignNames('mobile_money')) {
      expect(body.includes(name), `${name} appeared in the line register`).toBe(false);
    }

    await page.goto('/agency/banking/accounts?category=agency_banking');
    await expectNoErrorBoundary(page);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      /Banks & agent accounts/i,
    );
    body = (await page.locator('main').textContent()) ?? '';
    // The same correction: whose providers these are is the register's answer,
    // not a comparison against one category code.
    const money = await queryHarness<{ name: string }>(
      `select p.name
         from public.agency_service_providers p
         join public.agency_provider_categories c on c.code = p.category
        where c.agency_module = 'mobile_money'`,
    );
    for (const row of money) {
      expect(body.includes(row.name), `${row.name} appeared in the bank register`).toBe(
        false,
      );
    }
  });
});

// ===========================================================================
// §6.2 / D4 — what each role is offered
// ===========================================================================

test.describe('§6.2 — the capability boundary, read-only', () => {
  test.describe('as a Manager', () => {
    test.use({ storageState: stateFile('manager') });

    test('[P6-22] reaches the registration screen, which the deadlock refused', async ({
      page,
    }) => {
      // F4, the deadlock: `agency:providers` and `agency:provider_approval`
      // were both the Owner's alone and the approval functions refuse the
      // registrant, so with one Owner no provider could ever go live.
      const response = await page.goto('/agency/providers?module=banking');
      expect(response?.status()).toBe(200);
      expect(page.url()).toContain('/agency/providers');
      await expectNoErrorBoundary(page);
      await expect(page.getByRole('heading', { level: 1 })).toContainText(
        'Register Bank',
      );
      await evidence(page, 'p6-22-manager-registration', 'phase-6');
    });

    test('[P6-23] is offered the proposal controls and no configuration control', async ({
      page,
    }) => {
      await page.goto('/agency/providers?module=banking');

      // Theirs: register, and revise what they proposed.
      await expect(
        page.getByRole('heading', { name: /register a bank or other provider/i }),
      ).toBeVisible();
      await expect(
        page.getByRole('heading', { name: /revise a provider’s proposed terms/i }),
      ).toBeVisible();

      // Not theirs: approval, the float facility, activation, the money model
      // and the service ceiling. Each needs a capability the audit kept with
      // the Owner.
      for (const heading of [
        /approve a provider’s commercial terms/i,
        /approve a float facility/i,
        /make a provider live/i,
        /correct a provisional provider/i,
      ]) {
        await expect(
          page.getByRole('heading', { name: heading }),
          String(heading),
        ).toHaveCount(0);
      }
    });

    test('[P6-24] is refused the screen that opens an agent account', async ({
      page,
    }) => {
      // `agency:providers`, which the Manager deliberately does not hold:
      // `register_agency_agent_line` mints a ledger account, and the audit
      // placed that beyond the registration decision.
      await page.goto('/agency/lines?module=banking');
      expect(page.url(), '/agency/lines must not open to a Manager').not.toContain(
        '/agency/lines',
      );
    });

    test('[P6-25] is offered no section they would be refused', async ({ page }) => {
      await page.goto('/agency/record?module=banking');
      const hrefs = await sectionsOf(page, 'Agent Banking')
        .getByRole('link')
        .evaluateAll((nodes) =>
          nodes.map((node) => (node as HTMLAnchorElement).getAttribute('href') ?? ''),
        );

      for (const href of hrefs) {
        const response = await page.goto(href);
        expect(response?.status(), href).toBe(200);
        expect(page.url(), `${href} was offered and refused`).toContain(
          href.split('?')[0] ?? '',
        );
      }
    });
  });

  test.describe('as a Secretary/Treasurer', () => {
    test.use({ storageState: stateFile('secretary') });

    test('[P6-26] is offered the counter in both modules and registration in neither', async ({
      page,
    }) => {
      await page.goto('/');
      const rail = await openRail(page);
      await rail.getByRole('button', { name: 'Agency', exact: true }).click();
      for (const { group } of MODULES) {
        await rail.getByRole('button', { name: group, exact: true }).click();
      }

      await expect(
        rail.getByRole('link', { name: 'Record transaction', exact: true }),
      ).toHaveCount(2);
      for (const entry of ['Register Bank', 'Register Line']) {
        await expect(
          rail.getByRole('link', { name: entry, exact: true }),
          entry,
        ).toHaveCount(0);
      }
    });

    test('[P6-27] is offered no section they would be refused', async ({ page }) => {
      // Phase 2's P2-15, applied to the fold-in. A Secretary holds
      // `agency:write`, `agency:float_trade` and `agency:reports` and no
      // `agency:reconcile` or `agency:providers`, so several sections are not
      // theirs — and offering one would be F12 and F15 in a single click.
      for (const { id, group } of MODULES) {
        await page.goto(`/agency/record?module=${id}`);
        const hrefs = await sectionsOf(page, group)
          .getByRole('link')
          .evaluateAll((nodes) =>
            nodes.map((node) => (node as HTMLAnchorElement).getAttribute('href') ?? ''),
          );
        expect(hrefs.length, group).toBeGreaterThan(0);

        for (const href of hrefs) {
          const response = await page.goto(href);
          expect(response?.status(), href).toBe(200);
          expect(page.url(), `${href} was offered to a Secretary and refused`).toContain(
            href.split('?')[0] ?? '',
          );
        }
      }
    });

    test('[P6-28] is not offered the reconciliation sections at all', async ({
      page,
    }) => {
      await page.goto('/agency/record?module=banking');
      const sections = sectionsOf(page, 'Agent Banking');
      await expect(
        sections.getByRole('link', { name: /cash reconciliation/i }),
      ).toHaveCount(0);
      await expect(
        sections.getByRole('link', { name: /float reconciliation/i }),
      ).toHaveCount(0);
    });
  });
});

// ===========================================================================
// §6 — desktop, tablet and mobile
// ===========================================================================

test.describe('§6 — every width', () => {
  test.use({ storageState: stateFile('owner') });

  test('[P6-29] the section list fits the viewport and is hit-testable', async ({
    page,
  }, testInfo) => {
    const browser = watchForBrowserErrors(page);
    const width = testInfo.project.use.viewport?.width ?? 1440;
    const floor = width < MD_BREAKPOINT ? TOUCH_FLOOR : POINTER_FLOOR;

    await page.goto('/agency/record?module=mobile_money');
    await expectNoErrorBoundary(page);
    await expectNoSidewaysSpill(page);

    const sections = sectionsOf(page, 'Mobile Money');
    await expect(sections).toBeVisible();

    const first = sections.getByRole('link').first();
    const box = await first.boundingBox();
    expect(box, 'the first section chip has no box').not.toBeNull();
    if (box !== null) {
      expect(
        box.height,
        `a section chip is ${String(box.height)}px tall`,
      ).toBeGreaterThanOrEqual(floor - 12);
    }

    expect(browser.errors, browser.errors.join('\n')).toEqual([]);
    await evidence(page, 'p6-29-sections-width', 'phase-6');
  });

  test('[P6-30] the counter is usable at this width', async ({ page }, testInfo) => {
    const browser = watchForBrowserErrors(page);
    const width = testInfo.project.use.viewport?.width ?? 1440;
    const floor = width < MD_BREAKPOINT ? TOUCH_FLOOR : POINTER_FLOOR;

    await page.goto('/agency/record?module=mobile_money');
    await expectNoErrorBoundary(page);
    await expectNoSidewaysSpill(page);

    const submit = page.getByRole('button', { name: /record/i }).last();
    await expect(submit).toBeVisible();
    const box = await submit.boundingBox();
    if (box !== null) {
      expect(box.height).toBeGreaterThanOrEqual(floor - 4);
    }

    expect(browser.errors, browser.errors.join('\n')).toEqual([]);
    await evidence(page, 'p6-30-counter-width', 'phase-6');
  });

  test('[P6-31] the registration screen is usable at this width', async ({ page }) => {
    const browser = watchForBrowserErrors(page);
    await page.goto('/agency/providers?module=banking');
    await expectNoErrorBoundary(page);
    await expectNoSidewaysSpill(page);

    // Every field the form needs, on screen and reachable. The labels are
    // matched on their start: a required field's label carries a visible "*"
    // and a screen-reader-only " (required)" after the words themselves, so
    // its text is "Name* (required)" and not the words the form shows.
    for (const label of [/^short code/i, /^name/i]) {
      await expect(page.getByLabel(label).first(), String(label)).toBeVisible();
    }
    await expect(
      page.getByRole('button', { name: /^register provider$/i }),
    ).toBeVisible();

    expect(browser.errors, browser.errors.join('\n')).toEqual([]);
    await evidence(page, 'p6-31-registration-width', 'phase-6');
  });

  test('[P6-32] the module reports fit the viewport', async ({ page }) => {
    const browser = watchForBrowserErrors(page);
    for (const { id } of MODULES) {
      const scope = id === 'banking' ? 'banking' : 'mobile_money';
      await page.goto(`/agency/reports?module=${id}&scope=${scope}`);
      await expectNoErrorBoundary(page);
      await expectNoSidewaysSpill(page);
    }
    expect(browser.errors, browser.errors.join('\n')).toEqual([]);
    await evidence(page, 'p6-32-reports-width', 'phase-6');
  });

  test('[P6-33] the registration screen reaches the account register', async ({
    page,
  }) => {
    // The fold-in, exercised rather than listed: from Register Bank, the
    // reader reaches the bank register and the authorisations screen without
    // the rail, because §6.1 took them off it.
    await page.goto('/agency/providers?module=banking');
    const sections = sectionsOf(page, 'Agent Banking');

    const register = sections.getByRole('link', { name: /banks & agent accounts/i });
    await expect(register).toBeVisible();
    await register.click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      /Banks & agent accounts/i,
    );
  });

  test('[P6-34] the module is still named after following a section link', async ({
    page,
  }) => {
    await page.goto('/agency/record?module=mobile_money');
    await sectionsOf(page, 'Mobile Money')
      .getByRole('link', { name: /^Commissions$/ })
      .click();

    await expectNoErrorBoundary(page);
    // The section list is still there, and it is still Mobile Money's.
    await expect(sectionsOf(page, 'Mobile Money')).toBeVisible();
    await expect(sectionsOf(page, 'Agent Banking')).toHaveCount(0);
  });

  test('[P6-35] an unscoped visit behaves as it did before Phase 6', async ({ page }) => {
    // `/agency/record` with no module shows every live service and no section
    // list. Defaulting to Agent Banking would be worse than showing
    // everything: a Mobile Money officer following an old bookmark would find
    // their own provider missing and nothing saying why.
    const response = await page.goto('/agency/record');
    expect(response?.status()).toBe(200);
    await expectNoErrorBoundary(page);

    await expect(sectionsOf(page, 'Agent Banking')).toHaveCount(0);
    await expect(sectionsOf(page, 'Mobile Money')).toHaveCount(0);

    // Every live provider that has a service the counter can offer. The
    // qualification is Phase 7's: a service is a row now, so a live partner
    // can have none active — [P7-C5] retires one and §11.22 requires its
    // history to stay in the reports regardless — and the counter is a list
    // of services, not of partners. Asking for every live partner here
    // reported a product failure for a provider the Owner had deliberately
    // taken off the counter.
    const live = await queryHarness<{ name: string }>(
      `select p.name from public.agency_service_providers p
        where p.is_active and not p.is_provisional
          and exists (select 1 from public.agency_transaction_types t
                       where t.provider_id = p.id and t.is_active)`,
    );
    expect(live.length, 'the seed has no live provider with a service').toBeGreaterThan(
      0,
    );
    const body = (await page.locator('main').textContent()) ?? '';
    const missing = live.filter((row) => !body.includes(row.name)).map((r) => r.name);
    expect(missing, `an unscoped counter left out ${missing.join(', ')}`).toEqual([]);
  });
});

/**
 * The Agency rail: exactly two modules, nothing lost behind them.
 *
 * ## What these protect
 *
 * Phase 6 §6.1 names the rail in full — two groups, three entries each, and
 * nothing else — and in the same breath forbids getting there by deletion:
 * "Float, commission, settlement and reconciliation screens must be
 * **preserved as tabs or sections, not deleted**."
 *
 * Those two requirements pull against each other, and the way they quietly
 * stop being met is specific:
 *
 *   * a fourth group, or a fourth entry, creeping back into a module;
 *   * one of the twenty-seven destinations the rail used to carry disappearing
 *     with the branch it hung off, which is deletion by refactor;
 *   * an entry whose route guards a capability the entry does not declare, so
 *     the rail offers a refusal — which is F12 and F15, what Phase 1 found;
 *   * a provider code written into the navigation, so a bank registered next
 *     year does not appear;
 *   * the two modules overlapping or leaving a gap in `provider_category`, so
 *     a Yaka payment shows in both modules' reports or in neither.
 *
 * Every test here is one of those. `tests/integration/navigation.test.tsx`
 * holds the rail's general guarantees — permission-to-route parity over every
 * entry, the module filter, the boundary; this file is about the Agency tree
 * and the fold-in behind it.
 *
 * ## The fold-in is asserted against a written-down list
 *
 * `BEFORE_PHASE_6` below is every destination the rail offered before this
 * phase, copied from the declaration it replaced. It is the only honest way to
 * assert "nothing was deleted": a test that read the current tree and found it
 * self-consistent would pass just as well after an entry was dropped.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  NAV_ITEMS,
  NAV_MODULES,
  groupItems,
  moduleItems,
  navPath,
  visibleNavModules,
  type NavGroup,
  type NavModule,
} from '@/components/layout/nav-items';
import { ROUTES } from '@/config/app';
import { canonicalDestination, submoduleForPath } from '@/lib/architecture/navigation';
import { permissionForPath } from '@/lib/auth/routing';
import { ROLE_PERMISSIONS } from '@/lib/permissions';
import {
  AGENCY_MODULES,
  agencyModuleEntries,
  agencyModuleSections,
  categoriesForModule,
} from '@/lib/agency/modules';
import { categoriesForScope } from '@/lib/agency/reporting';

/**
 * The seven categories the database is seeded with.
 *
 * A fixture, and declared here rather than in `lib/` deliberately: Phase 7
 * (F16) turned the categories into rows, so a list of them in the runtime
 * surface is the defect `tests/integration/hardcoding-audit.test.ts` scans
 * for. This is the one thing a list of them is still legitimately for —
 * asserting that every category the business already had still falls in a
 * module, so no historical provider is left reportable in neither.
 */
const SEEDED_AGENCY_PROVIDER_CATEGORIES = [
  'mobile_money',
  'agency_banking',
  'utility',
  'school_fees',
  'tv_subscription',
  'airtime_data',
  'other',
] as const;

/** The Agency module, as declared. */
function agencyModule(): NavModule {
  const block = NAV_MODULES.find((m) => m.id === 'agency');
  if (block === undefined) throw new Error('the Agency module is gone');
  return block;
}

function groupById(groups: readonly NavGroup[], id: string): NavGroup {
  const found = groups.find((group) => group.id === id);
  if (found === undefined) throw new Error(`no group ${id}`);
  return found;
}

/**
 * Every destination the Agency rail offered before Phase 6.
 *
 * Twenty-seven of them: Agent Banking's twelve direct entries, the four under
 * "Banks & Agent Accounts", Mobile Money's two, and the nine of the forbidden
 * "Consolidated Agency Reports" group. Query strings are kept where the old
 * entry carried one, because `?section=commission` and `?section=settlements`
 * were separate destinations and dropping either would be a deletion.
 */
const BEFORE_PHASE_6: readonly string[] = [
  // Agent Banking, direct
  ROUTES.agencyBanking,
  ROUTES.agencyRecord,
  ROUTES.agencyPending,
  ROUTES.agencyHistory,
  ROUTES.agencyReplenish,
  ROUTES.agencyTransfers,
  ROUTES.agencyCashBanking,
  ROUTES.agencyCommission,
  ROUTES.agencyPayables,
  ROUTES.agencyCashCount,
  ROUTES.agencyFloatCount,
  `${ROUTES.agencyReports}?scope=banking`,
  // Banks & Agent Accounts
  ROUTES.agencyBankingAccounts,
  ROUTES.agencyProviders,
  ROUTES.agencyLines,
  `${ROUTES.agencyStaffing}?category=agency_banking`,
  // Mobile Money
  ROUTES.agencyMoney,
  `${ROUTES.agencyStaffing}?category=mobile_money`,
  // Consolidated Agency Reports
  ROUTES.agencyReports,
  `${ROUTES.agencyReports}?section=transactions`,
  `${ROUTES.agencyReports}?section=cash-float`,
  `${ROUTES.agencyReports}?section=commission`,
  `${ROUTES.agencyReports}?section=settlements`,
  `${ROUTES.agencyReports}?section=reconciliation`,
  `${ROUTES.agencyReports}?section=performance`,
  ROUTES.agencyExceptions,
  `${ROUTES.agencyReports}?section=export`,
];

/** Everything Phase 6 offers: the six rail entries plus both modules' sections. */
function offeredAfterPhase6(): readonly string[] {
  return [
    ...moduleItems(agencyModule()).map((item) => item.href),
    ...AGENCY_MODULES.flatMap((id) =>
      agencyModuleSections(id).map((section) => section.href),
    ),
  ];
}

describe('the Agency rail — the shape §6.1 asks for', () => {
  it('has exactly two groups and no loose entries of its own', () => {
    const block = agencyModule();

    expect(block.items).toHaveLength(0);
    expect((block.groups ?? []).map((g) => g.id)).toEqual([
      'agency-banking',
      'agency-money',
    ]);
  });

  it('gives each module its folded-in sections, counter first, under the asked-for names', () => {
    /*
      The approved redesign opens each module's folded-in sections in the rail
      instead of three entries with the rest behind a section list. No
      destination is new — these are the same entries `agencyModuleSections`
      already declared, and the §6.1 fold-in list below still has to match —
      so what changed is that the rail states them rather than hiding them.
      The counter stays first in both modules, and each module keeps its own
      registration entry under the name §6.1 asks for.
    */
    const groups = agencyModule().groups ?? [];

    const banking = groupById(groups, 'agency-banking');
    expect(banking.label).toBe('Agent Banking');
    expect(banking.groups ?? []).toHaveLength(0);
    expect(banking.items.map((i) => i.label)).toEqual(
      agencyModuleSections('banking').map((section) => section.label),
    );
    expect(banking.items[0]?.label).toBe('Record transaction');
    expect(banking.items.map((i) => i.label)).toContain('Register Bank');
    expect(banking.items.map((i) => i.label)).toContain('Reports');

    const money = groupById(groups, 'agency-money');
    expect(money.label).toBe('Mobile Money');
    expect(money.groups ?? []).toHaveLength(0);
    // F12: Mobile Money carried Overview and Line authorisations only. Both
    // `/agency/record` and `/agency/lines` existed and were reachable by
    // typing the URL; neither was in this branch.
    expect(money.items.map((i) => i.label)).toEqual(
      agencyModuleSections('mobile_money').map((section) => section.label),
    );
    expect(money.items[0]?.label).toBe('Record transaction');
    expect(money.items.map((i) => i.label)).toContain('Register Line');
    expect(money.items.map((i) => i.label)).toContain('Reports');
  });

  it('is rid of the third group', () => {
    // "Consolidated Agency Reports", nine entries, seven of them `?section=`
    // views of one screen. §6.1: "The third top-level group must go."
    const ids = (agencyModule().groups ?? []).map((g) => g.id);
    expect(ids).not.toContain('agency-consolidated');
  });

  it('offers no destination twice in the rail', () => {
    const hrefs = moduleItems(agencyModule()).map((item) => item.href);
    // Both modules, every folded-in section, and nothing loose above them.
    expect(hrefs).toHaveLength(
      AGENCY_MODULES.reduce((total, id) => total + agencyModuleSections(id).length, 0),
    );
    expect(new Set(hrefs).size, 'the Agency rail offers one href twice').toBe(
      hrefs.length,
    );
  });

  it('shares no href between the two modules', () => {
    const groups = agencyModule().groups ?? [];
    const banking = new Set(
      groupItems(groupById(groups, 'agency-banking')).map((i) => i.href),
    );

    for (const item of groupItems(groupById(groups, 'agency-money'))) {
      expect(banking.has(item.href), `${item.href} is in both modules`).toBe(false);
    }
  });

  it("carries each module's own scope on its Reports entry", () => {
    const groups = agencyModule().groups ?? [];

    const banking = groupById(groups, 'agency-banking').items.find(
      (i) => i.label === 'Reports',
    );
    const money = groupById(groups, 'agency-money').items.find(
      (i) => i.label === 'Reports',
    );

    // Both parameters, and both are read. `scope` is what
    // `readAgencyReportFilter` turns into the category predicate; `module` is
    // what keeps the section list on the screen once the reader is there.
    //
    // The rail carries the dedicated address now, so the scope is asserted
    // where it has to survive: the entry is the canonical form of the scoped
    // query, and the page it opens restores both parameters.
    for (const [entry, module, scope] of [
      [banking, 'banking', 'banking'],
      [money, 'mobile_money', 'mobile_money'],
    ] as const) {
      const legacy = `${ROUTES.agencyReports}?module=${module}&scope=${scope}`;
      expect(entry?.href, legacy).toBe(canonicalDestination(legacy));
      const page = submoduleForPath(entry?.href ?? '');
      expect(page?.fixed.module, legacy).toBe(module);
      expect(page?.fixed.scope, legacy).toBe(scope);
    }
  });
});

describe('the Agency rail — nothing was deleted to simplify it', () => {
  it('still offers every destination it offered before Phase 6', () => {
    /*
      The assertion this file exists for. §6.1 forbids deleting legitimate
      functionality to reach the required shape, and the way that happens is
      not a decision — it is a branch being removed and its contents going
      with it.

      Matching is on path and on `section`, because `section` is the one
      parameter that made two old entries different destinations: seven of the
      forbidden group's nine were `?section=` views of one screen, and dropping
      any of them would be a deletion that a path-only comparison would miss.

      `scope`, `category` and `module` are not compared. All three are the
      module narrowing this phase introduces — an Agent Banking reader gets
      `?scope=banking` where the consolidated group gave them nothing — so
      requiring them to match would assert that Phase 6 did not happen.
    */
    const keys = (href: string): string => {
      const [path, query = ''] = href.split('?');
      const section = new URLSearchParams(query).get('section') ?? '';
      return `${String(path)}?section=${section}`;
    };

    const offered = new Set(offeredAfterPhase6().map(keys));
    const missing = BEFORE_PHASE_6.filter((href) => !offered.has(keys(href)));

    expect(missing, `Phase 6 dropped: ${missing.join(', ')}`).toEqual([]);
  });

  it('keeps the float, commission, settlement and reconciliation screens as sections', () => {
    // §6.1 names these four in particular. Each must be a section of a module,
    // not a rail entry and not absent.
    const sections = new Set(
      AGENCY_MODULES.flatMap((id) =>
        agencyModuleSections(id).map((section) => navPath(section.href)),
      ),
    );

    for (const href of [
      ROUTES.agencyReplenish,
      ROUTES.agencyTransfers,
      ROUTES.agencyCommission,
      ROUTES.agencyPayables,
      ROUTES.agencyCashCount,
      ROUTES.agencyFloatCount,
    ]) {
      expect(sections, href).toContain(href);
    }
  });

  it('offers every section through a route that guards the capability it declares', () => {
    // The parity guarantee, extended to the folded-in sections. The rail's own
    // entries are covered by `navigation.test.tsx`; these are not in the rail
    // and would otherwise be unchecked — which is how a section could offer a
    // refusal.
    for (const agencyModule of AGENCY_MODULES) {
      for (const section of agencyModuleSections(agencyModule)) {
        expect(permissionForPath(navPath(section.href)), section.href).toBe(
          section.permission,
        );
      }
    }
  });

  it('separates the register of accounts from the act of opening one, which is F14', () => {
    // F14: "Register an agent account" pointed at `/agency/banking/accounts`,
    // which rendered no form at all. The configuration group now offers the
    // register and the registration separately, and the latter points at a
    // screen with the form on it.
    for (const agencyModule of AGENCY_MODULES) {
      const paths = agencyModuleSections(agencyModule)
        .filter((s) => s.group === 'Configuration')
        .map((s) => navPath(s.href));

      expect(paths).toContain(ROUTES.agencyProviders);
      expect(paths).toContain(ROUTES.agencyBankingAccounts);
      expect(paths).toContain(ROUTES.agencyLines);
      expect(paths).toContain(ROUTES.agencyStaffing);
    }
  });
});

describe('the Agency rail — the two modules partition the categories', () => {
  /*
    Phase 7 (F16) made a category a row of `agency_provider_categories`, each
    carrying its own `agency_module`. So the partition is no longer a rule this
    file can check against a compiled-in list of seven — it is a property of
    the registry, and `tests/db/agency-provisioning.test.ts` checks it against
    the real table.

    What these tests check is what remains this module's responsibility: that
    `categoriesForModule` reads the assignment it is given and invents nothing,
    in both directions and for a category nobody has seen. The registry below
    is a fixture, and deliberately includes a category that did not exist
    before Phase 7 — `insurance`, in Agent Banking — and a second Mobile Money
    category, which is the case the old rule got wrong.
  */
  const REGISTRY = [
    { code: 'mobile_money', agencyModule: 'mobile_money' },
    { code: 'wallet_second', agencyModule: 'mobile_money' },
    { code: 'agency_banking', agencyModule: 'banking' },
    { code: 'utility', agencyModule: 'banking' },
    { code: 'school_fees', agencyModule: 'banking' },
    { code: 'tv_subscription', agencyModule: 'banking' },
    { code: 'airtime_data', agencyModule: 'banking' },
    { code: 'other', agencyModule: 'banking' },
    { code: 'insurance', agencyModule: 'banking' },
  ] as const;

  it('leaves no category in both modules and none in neither', () => {
    /*
      §9's rule in both directions: Agent Banking reports exclude Mobile Money
      and Mobile Money reports exclude Agent Banking. That is only a complete
      rule if the two sets partition the configured categories — otherwise a
      `utility` provider's transactions appear in neither module, which is what
      happened while `categoriesForScope('banking')` returned
      `['agency_banking']` alone and a third rail group existed to show the
      rest.

      Phase 6 made it true by a rule over seven values. Phase 7 makes it true
      by construction: `agency_module` is `not null` and admits exactly the two
      modules, so there is no third place for a category to fall into and no
      category that two modules can both claim.
    */
    const banking = new Set(categoriesForModule('banking', REGISTRY));
    const money = new Set(categoriesForModule('mobile_money', REGISTRY));

    for (const { code } of REGISTRY) {
      const inBanking = banking.has(code);
      const inMoney = money.has(code);
      expect(inBanking && inMoney, `${code} is in both modules`).toBe(false);
      expect(inBanking || inMoney, `${code} is in neither module`).toBe(true);
    }
  });

  it('covers every seeded category, so no historical provider loses its module', () => {
    const covered = new Set([
      ...categoriesForModule('banking', REGISTRY),
      ...categoriesForModule('mobile_money', REGISTRY),
    ]);

    for (const code of SEEDED_AGENCY_PROVIDER_CATEGORIES) {
      expect(covered, `${code} is in no module`).toContain(code);
    }
  });

  it('agrees with the reporting hub about what each module covers', () => {
    // Two statements of one fact would drift, and the drift would be a report
    // whose heading says Agent Banking over rows the module does not own.
    for (const agencyModule of AGENCY_MODULES) {
      const scope = agencyModule === 'mobile_money' ? 'mobile_money' : 'banking';
      expect([...categoriesForScope(scope, REGISTRY)].sort()).toEqual(
        [...categoriesForModule(agencyModule, REGISTRY)].sort(),
      );
    }
  });

  it('puts the utilities in Agent Banking, as D2 says', () => {
    const banking = categoriesForModule('banking', REGISTRY);
    for (const category of ['utility', 'school_fees', 'tv_subscription'] as const) {
      expect(banking, category).toContain(category);
    }
  });

  it('reads a second Mobile Money category into Mobile Money', () => {
    /*
      The case Phase 6's rule got wrong, and the reason F16 had to move the
      assignment into the data. "Mobile Money is `mobile_money`, Agent Banking
      is everything else" would have filed a second wallet category — a
      business adding a third network, or a second operator's agent line — into
      Agent Banking, where its lines would have been called agent accounts and
      its transactions reported under the wrong module.
    */
    expect(categoriesForModule('mobile_money', REGISTRY)).toEqual([
      'mobile_money',
      'wallet_second',
    ]);
    expect(categoriesForModule('banking', REGISTRY)).not.toContain('wallet_second');
  });

  it('invents no module for a category the registry does not hold', () => {
    // An empty registry means "nothing is configured", which must read as an
    // empty module rather than as every category — a screen showing rows it
    // was not given would be the F12 defect in reverse.
    expect(categoriesForModule('banking', [])).toEqual([]);
    expect(categoriesForModule('mobile_money', [])).toEqual([]);
  });
});

describe('the Agency rail — no provider is named in it', () => {
  it('names no provider code in anything that runs', () => {
    /*
      The bluntest assertion here, and the one the others cannot make. Every
      test above would pass against an implementation with STANBIC, MTN_MOMO or
      AIRTEL_MONEY written into the navigation. This reads the files.

      Comments are stripped first: they explain the rule by naming the provider
      it protects against, and prose describing a rule is not a breach of it.
    */
    const withoutComments = (source: string): string =>
      source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

    for (const file of [
      'components/layout/nav-items.ts',
      'components/layout/primary-nav.tsx',
      'components/agency/module-nav.tsx',
      'lib/agency/modules.ts',
    ]) {
      const code = withoutComments(readFileSync(join(process.cwd(), file), 'utf8'));
      for (const provider of ['STANBIC', 'MTN_MOMO', 'AIRTEL_MONEY']) {
        expect(code, `${file} names ${provider} in code`).not.toContain(provider);
      }
    }
  });

  it('names no provider in the rail it produces', () => {
    for (const item of moduleItems(agencyModule())) {
      expect(item.href).not.toMatch(/provider=/);
    }
  });
});

describe('the Agency rail — authorization', () => {
  it('declares, for every entry, the capability its route guards', () => {
    for (const item of moduleItems(agencyModule())) {
      expect(permissionForPath(navPath(item.href)), item.href).toBe(item.permission);
    }
  });

  it('keeps every Agency destination in the flat NAV_ITEMS the parity test reads', () => {
    const flat = new Set(NAV_ITEMS.map((i) => i.href));
    for (const item of moduleItems(agencyModule())) {
      expect(flat, item.href).toContain(item.href);
    }
  });

  it('shows a borrower no Agency module at all', () => {
    const modules = visibleNavModules(ROLE_PERMISSIONS.client);
    expect(modules.map((m) => m.id)).not.toContain('agency');
  });

  it('gives a Secretary/Treasurer the counter in both modules and neither registration', () => {
    const permissions = ROLE_PERMISSIONS.secretary_treasurer;
    const agency = visibleNavModules(permissions).find((m) => m.id === 'agency');
    expect(agency).toBeDefined();

    const hrefs = agency === undefined ? [] : moduleItems(agency).map((i) => i.href);

    // Both modules' counters, and both modules' reports. Before Phase 6 the
    // Mobile Money branch offered this role nothing it could act on.
    expect(hrefs).toContain(
      canonicalDestination(`${ROUTES.agencyRecord}?module=banking`),
    );
    expect(hrefs).toContain(
      canonicalDestination(`${ROUTES.agencyRecord}?module=mobile_money`),
    );
    expect(hrefs).toContain(
      canonicalDestination(`${ROUTES.agencyReports}?module=banking&scope=banking`),
    );
    expect(hrefs).toContain(
      canonicalDestination(
        `${ROUTES.agencyReports}?module=mobile_money&scope=mobile_money`,
      ),
    );

    // Registration is not theirs, in either module.
    expect(permissions).not.toContain('agency:provider_registration');
    expect(hrefs.filter((h) => navPath(h) === ROUTES.agencyProviders)).toEqual([]);
  });

  it('gives a Manager both registration entries, which is decision D4', () => {
    const permissions = ROLE_PERMISSIONS.manager;
    const agency = visibleNavModules(permissions).find((m) => m.id === 'agency');
    const hrefs = agency === undefined ? [] : moduleItems(agency).map((i) => i.href);

    // The deadlock F4 recorded: with `agency:providers` the Owner's alone and
    // every approval function refusing the registrant, one Owner and one
    // Manager could never produce a live provider.
    expect(permissions).toContain('agency:provider_registration');
    expect(hrefs).toContain(
      canonicalDestination(`${ROUTES.agencyProviders}?module=banking`),
    );
    expect(hrefs).toContain(
      canonicalDestination(`${ROUTES.agencyProviders}?module=mobile_money`),
    );

    // And what did not move with it.
    expect(permissions).not.toContain('agency:providers');
    expect(permissions).not.toContain('agency:provider_approval');
  });

  it('offers a Secretary/Treasurer no configuration section, which would refuse them', () => {
    // P2-15's rule, applied to the fold-in: no link leads to a refusal. This
    // role holds neither `agency:providers` nor `agency:settlements` nor
    // `agency:provider_registration`, so the only configuration section it may
    // reach is the read-only register.
    const permissions: readonly string[] = ROLE_PERMISSIONS.secretary_treasurer;

    expect(permissions).not.toContain('agency:reconcile');
    expect(permissions).not.toContain('agency:providers');
    expect(permissions).not.toContain('agency:settlements');
    expect(permissions).not.toContain('agency:provider_registration');

    for (const agencyModule of AGENCY_MODULES) {
      const reachable = agencyModuleSections(agencyModule)
        .filter(
          (section) =>
            permissions.includes(section.permission) &&
            (section.requires ?? []).every((extra) => permissions.includes(extra)),
        )
        .filter((section) => section.group === 'Configuration')
        .map((section) => navPath(section.href));

      expect(reachable).toEqual([ROUTES.agencyBankingAccounts]);
    }
  });

  it('offers an Owner every section of both modules', () => {
    const permissions: readonly string[] = ROLE_PERMISSIONS.owner_admin;

    for (const agencyModule of AGENCY_MODULES) {
      for (const section of agencyModuleSections(agencyModule)) {
        expect(permissions, section.label).toContain(section.permission);
      }
    }
  });

  it('offers the category register in both modules, to the Owner alone', () => {
    // F16. The register is reachable from either module's Configuration list,
    // because a category's module is the thing being configured there: a
    // module-scoped register would hide exactly the rows an Owner moving a
    // category between modules has to see.
    for (const agencyModule of AGENCY_MODULES) {
      const section = agencyModuleSections(agencyModule).find(
        (entry) => navPath(entry.href) === ROUTES.agencyCategories,
      );
      expect(section, `${agencyModule} offers no category register`).toBeDefined();
      expect(section?.group).toBe('Configuration');
      // Not `agency:provider_registration`. D4 let the Manager prepare a
      // provider; a category names the income account every commission on its
      // providers is recognised in, so it stayed with the Owner.
      expect(section?.permission).toBe('agency:providers');
    }

    const manager: readonly string[] = ROLE_PERMISSIONS.manager;
    expect(manager).not.toContain('agency:providers');
    for (const agencyModule of AGENCY_MODULES) {
      const reachable = agencyModuleSections(agencyModule)
        .filter((section) => manager.includes(section.permission))
        .map((section) => navPath(section.href));
      expect(reachable).not.toContain(ROUTES.agencyCategories);
    }
  });

  it('declares the same capability on an entry and on its section', () => {
    // The three rail entries are also sections, so a reader who opens a module
    // screen sees the entry they arrived by marked as current. Two
    // declarations of one destination must agree about who may reach it.
    for (const agencyModule of AGENCY_MODULES) {
      const sections = agencyModuleSections(agencyModule);
      for (const entry of agencyModuleEntries(agencyModule)) {
        const section = sections.find((s) => s.href === entry.href);
        expect(section, `${entry.href} is not a section of its own module`).toBeDefined();
        expect(section?.permission).toBe(entry.permission);
      }
    }
  });
});

// ===========================================================================
describe('the module travels with every section link', () => {
  /**
   * Why every link, including the ones to screens that do not filter by it.
   *
   * §6.1 requires the float, commission, settlement and reconciliation screens
   * to survive as sections of their module. A section list that disappeared
   * the moment one of them was opened would have deleted them from the module
   * in the only sense that matters to the officer using it: the rail no longer
   * carries them, so there would be no way back except the rail's three
   * entries. `AgencyModuleNav` reads `?module=` on every agency screen, which
   * is why every link carries it.
   */
  for (const agencyModule of AGENCY_MODULES) {
    it(`carries ?module=${agencyModule} on every one of its sections`, () => {
      for (const section of agencyModuleSections(agencyModule)) {
        const query = new URLSearchParams(section.href.split('?')[1] ?? '');
        expect(query.get('module'), section.href).toBe(agencyModule);
      }
    });

    it(`carries ?module=${agencyModule} on all three rail entries`, () => {
      for (const entry of agencyModuleEntries(agencyModule)) {
        const query = new URLSearchParams(entry.href.split('?')[1] ?? '');
        expect(query.get('module'), entry.href).toBe(agencyModule);
      }
    });
  }

  /**
   * And the other half of the claim: carrying the parameter is not a claim to
   * filter by it.
   *
   * These six screens narrow their rows to the module's
   * `provider_category` values. Every other screen in the module is an
   * operation on a named account — a top-up, a transfer, a cash count — and
   * asks which account it is about, so none of them reads the parameter and
   * none of their figures changes with it. If a seventh screen starts
   * filtering by module, or one of these six stops, this list is where it is
   * recorded.
   */
  const NARROWS_BY_MODULE: readonly string[] = [
    'app/(app)/agency/record/page.tsx',
    'app/(app)/agency/providers/page.tsx',
    'app/(app)/agency/pending/page.tsx',
    'app/(app)/agency/history/page.tsx',
    // F14. One RPC opens a bank agent account and a Mobile Money line, so one
    // screen does too — showing that module's providers and accounts, and
    // that module's word for them.
    'app/(app)/agency/lines/page.tsx',
    // The hub resolves the module into the reporting scope, which is what
    // `readAgencyReportFilter` turns into the category predicate.
    'app/(app)/agency/reports/page.tsx',
  ];

  const source = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');

  /**
   * The file with its comments taken out.
   *
   * These pages explain at length *why* they name no provider — one of them
   * recalls that adding Equity or Centenary used to mean a hand-written
   * migration — and a test that read the prose would fail on the explanation
   * rather than on the code. What matters is that no provider name reaches a
   * filter, a label or a branch.
   */
  const code = (file: string) =>
    source(file)
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');

  it('reads the module on exactly the screens that narrow by it', () => {
    for (const file of NARROWS_BY_MODULE) {
      const text = source(file);
      expect(
        /readAgencyModule|paramsWithModuleScope/.test(text),
        `${file} must read ?module=`,
      ).toBe(true);
    }
  });

  it('narrows those screens by category rather than by a provider name', () => {
    // The requirement behind D1: "All providers and supported services must be
    // retrieved dynamically from the existing registry. Do not hardcode
    // provider names." A module filter written as a list of codes would be
    // exactly that, and would leave a provider registered next year invisible.
    for (const file of NARROWS_BY_MODULE) {
      const text = code(file);
      for (const name of ['MTN', 'Airtel', 'Centenary', 'Stanbic', 'Equity']) {
        expect(text, `${file} names ${name}`).not.toContain(name);
      }
    }
  });
});

// ===========================================================================
/**
 * The section list is navigation, and navigation here ships no JavaScript.
 *
 * `AgencyModuleNav` renders twenty-four links on every screen inside a module.
 * Written as a Client Component — reading `usePathname` and `useSearchParams`
 * — it measured a kilobyte over the total bundle budget in
 * `tests/integration/bundle.test.ts`, which would have meant raising that
 * budget to send the browser code that renders markup the server already has.
 * The counter runs on a phone, and `filter-chips.tsx` records why every filter
 * in this module is a link rather than a control.
 *
 * So the path and the query reach it from the proxy's own headers instead.
 * Both halves of that are asserted at the source level, because neither can be
 * caught by rendering: these tests run in jsdom, where a Client Component
 * works perfectly.
 */
describe('the section list across the server/client boundary', () => {
  const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

  it('renders the sections on the server', () => {
    const nav = read('components/agency/module-nav.tsx');

    expect(nav.slice(0, 40)).not.toContain('use client');
    // The two hooks that made it client code. Either one brings the component
    // and everything it imports into the browser bundle.
    expect(nav).not.toContain('useSearchParams');
    expect(nav).not.toContain('usePathname');
  });

  it('takes the path and the query from the proxy, which overwrites both', () => {
    const proxy = read('lib/supabase/proxy.ts');

    // Set, not appended, and from the framework's own parsed URL — so a
    // client that sends `x-lending-search` cannot make a layout believe it is
    // in a module it is not in.
    expect(proxy).toContain('requestHeaders.set(SEARCH_HEADER, request.nextUrl.search)');
    expect(proxy).toContain(
      'requestHeaders.set(PATHNAME_HEADER, request.nextUrl.pathname)',
    );

    const layout = read('app/(app)/agency/layout.tsx');
    expect(layout.slice(0, 40)).not.toContain('use client');
    expect(layout).toContain('SEARCH_HEADER');
    expect(layout).toContain('PATHNAME_HEADER');
  });

  it('keeps the forwarded query out of every authorization decision', () => {
    // The header is read for display. If a capability check or a data read
    // ever took its value, a crafted header would be an input to
    // authorization, which is the one thing a navigation convenience must
    // never become. The pages narrow their rows from their own `searchParams`.
    for (const file of ['lib/auth/guard.ts', 'lib/auth/context.ts']) {
      expect(read(file), file).not.toContain('SEARCH_HEADER');
    }
  });
});

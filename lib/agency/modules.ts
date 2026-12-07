/**
 * The Agency module is exactly two modules, and this says what they are.
 *
 * ## What Phase 6 asked for, and what was there
 *
 * The client's §6.1 asks for this and nothing else:
 *
 *     Agency
 *     ├── Agent Banking
 *     │   ├── Record Transaction
 *     │   ├── Register Bank
 *     │   └── Reports
 *     └── Mobile Money
 *         ├── Record Transaction
 *         ├── Register Line
 *         └── Reports
 *
 * What the rail carried was three top-level groups: Agent Banking with twelve
 * direct entries and a nested branch of four, Mobile Money with two — missing
 * its own Record Transaction and Register Line although both screens existed
 * (F12) — and a forbidden third group, "Consolidated Agency Reports", whose
 * nine entries were query-string variants of one screen.
 *
 * §6.1 also forbids deleting anything to get there: "Float, commission,
 * settlement and reconciliation screens must be **preserved as tabs or
 * sections, not deleted**." So every one of those twenty-seven destinations
 * survives. What changes is where it is offered: the rail carries the six
 * entries above, and each module's own screens carry the rest, as the sections
 * of that module.
 *
 * This file is the single declaration of that fold-in. The rail reads it, the
 * in-screen section navigation reads it, and the parity test reads it — so the
 * rail cannot drift from what the screens offer, which is how F12 and F14
 * happened in the first place.
 *
 * ## Why the two modules partition the categories rather than naming two
 *
 * `provider_category` has seven values, and the obvious reading — Agent
 * Banking is `agency_banking`, Mobile Money is `mobile_money` — leaves five
 * categories in neither module. That was survivable while a third group
 * existed to show everything; folding that group in makes it a defect, because
 * a Yaka payment or a school-fees collection would appear in no module's
 * reports at all.
 *
 * Decision D2 already settled where they belong: "Yaka, water, GOtv, DStv and
 * school fees are registered **inside Agent Banking** as additional
 * providers", because every one of them is a `cash_payable` partner — the
 * business takes the customer's cash and owes it onward, which is structurally
 * an Agent Banking deposit on the same tables and the same posting engine.
 *
 * So Mobile Money is `mobile_money`, and Agent Banking is everything else.
 * The two sets are disjoint and together cover every category, which is what
 * makes the fold-in lossless and makes §9's rule — Agent Banking reports
 * exclude Mobile Money and Mobile Money reports exclude Agent Banking —
 * a statement about a partition rather than about two of seven cases.
 * `tests/unit/agency-modules.test.ts` asserts both halves of that, including
 * for a category added in future.
 *
 * ## Why a module is a parameter and not a route
 *
 * The same reason every other filter in this module is. One Record Transaction
 * screen reads the module and offers that module's providers; two screens
 * would be two posting paths over one engine, which is the thing the client's
 * requirements rule out and the thing Phase 1 found had already happened
 * elsewhere. `?module=banking` is a view of a screen that reads the
 * parameter.
 */
import { ROUTES } from '@/config/app';
import { type AgencyProviderCategory } from '@/lib/domain/agency';
import type { Permission } from '@/lib/permissions';

import type { AgencyReportScope } from './reporting';

// ---------------------------------------------------------------------------
// The two modules
// ---------------------------------------------------------------------------

export const AGENCY_MODULES = ['banking', 'mobile_money'] as const;
export type AgencyModule = (typeof AGENCY_MODULES)[number];

export function isAgencyModule(value: unknown): value is AgencyModule {
  return (
    typeof value === 'string' && (AGENCY_MODULES as readonly string[]).includes(value)
  );
}

/**
 * The module a request is about, or `null` for a screen reached outside one.
 *
 * `null` rather than a default, deliberately. A screen that silently assumed
 * Agent Banking would show a Mobile Money officer somebody else's figures with
 * nothing saying so — the same mistake as the reporting hub's refusal to guess
 * a date range.
 */
export function readAgencyModule(params: {
  readonly module?: string | readonly string[] | undefined;
}): AgencyModule | null {
  const value = params.module;
  const raw = typeof value === 'string' ? value : value?.[0];
  return isAgencyModule(raw) ? raw : null;
}

/**
 * The module a reporting scope belongs to, or `null` for the consolidated one.
 *
 * The inverse of `AGENCY_MODULE_META[module].scope`, and the reason the
 * reporting hub can present itself as a module's own Reports screen without a
 * second parameter: §6.1 gives each module a Reports entry, and what makes it
 * that module's is the scope it carries.
 */
export function moduleForScope(scope: AgencyReportScope): AgencyModule | null {
  if (scope === 'banking') return 'banking';
  if (scope === 'mobile_money') return 'mobile_money';
  return null;
}

/**
 * What each category says its module is.
 *
 * Phase 7 (F16) turned the categories into rows of
 * `agency_provider_categories`, each carrying its own `agency_module`. So this
 * is the shape the registry is passed to the pure functions below in: read
 * once per request with `getAgencyCategoryModules()`, then handed to whichever
 * of them the screen needs.
 */
export interface AgencyCategoryModule {
  readonly code: AgencyProviderCategory;
  readonly agencyModule: string;
}

/**
 * The categories in one module.
 *
 * Phase 6 answered this with a rule — "Mobile Money is `mobile_money`, Agent
 * Banking is everything else" — because the set of categories was closed and a
 * rule over seven values could be checked for being disjoint and total. Phase 7
 * opened the set, and §3 is explicit that module membership must then be an
 * assignment rather than a rule:
 *
 *   > Every provider category must have an unambiguous module assignment.
 *   > Do not determine module membership through provider names.
 *
 * "Everything else is Agent Banking" is not an assignment; it is what happens
 * to a category nobody assigned. So the module is a column, the database
 * constrains it to the two modules §3 names, and this reads it.
 *
 * The partition is still disjoint and total, and now by construction:
 * `agency_module` is `not null` and admits exactly two values, so every
 * category is in exactly one module and there is no third place to fall into.
 * `tests/unit/agency-modules.test.ts` asserts that over the registry's own
 * rows rather than over a list in this file.
 */
export function categoriesForModule(
  module: AgencyModule,
  categories: readonly AgencyCategoryModule[],
): readonly AgencyProviderCategory[] {
  return categories
    .filter((category) => category.agencyModule === module)
    .map((category) => category.code);
}

/**
 * The module a category belongs to, as a reader's label.
 *
 * Phase 7. Two reports asked this question and each answered it with
 * `providerCategory === 'agency_banking' ? 'Agent Banking' : 'Mobile Money'`,
 * which is the shape §4 forbids twice over: a category code compiled into a
 * report, and a rule whose else-branch swallows every category it has not
 * heard of. After F16 opened the registry, a provider under a category the
 * Owner created — a waste-collection biller, a market-dues collector — was
 * printed as "Mobile Money" on both the commission export and the commission
 * section of the hub, because that was the else. Phase 7 browser acceptance
 * of §11.18 found it.
 *
 * An unreadable or unassigned category prints its own code rather than a
 * guessed module: a code in a cell is visibly a fallback, where the wrong
 * module name is not. Declared here, beside the two modules, so the two
 * readers cannot drift into two answers.
 */
export function agencyModuleLabel(
  category: string,
  categories: readonly AgencyCategoryModule[],
): string {
  const assigned = categories.find((row) => row.code === category)?.agencyModule;
  if (assigned === undefined) return category;
  return isAgencyModule(assigned) ? AGENCY_MODULE_META[assigned].label : assigned;
}

interface AgencyModuleMeta {
  /** The group's name in the rail, and the eyebrow on every screen in it. */
  readonly label: string;
  /** What the module's registration entry is called, per §6.1. */
  readonly registerLabel: string;
  /** What this module calls a registered account, in a sentence. */
  readonly accountWord: string;
  /**
   * What the screen that opens one is called, in full.
   *
   * Spelled out rather than built from `accountWord`, because "Open an agent
   * line" and "Open an agent account" do not share a grammar — and because
   * this string is the accessible name of the form itself, which the Phase 4
   * browser specs already address by name.
   */
  readonly openLabel: string;
  /** The reporting hub's scope that carries this module's categories. */
  readonly scope: AgencyReportScope;
  /** The module's own landing screen, which predates Phase 6. */
  readonly overviewHref: string;
}

export const AGENCY_MODULE_META: Readonly<Record<AgencyModule, AgencyModuleMeta>> = {
  banking: {
    label: 'Agent Banking',
    registerLabel: 'Register Bank',
    accountWord: 'agent account',
    openLabel: 'Open an agent account',
    scope: 'banking',
    overviewHref: ROUTES.agencyBanking,
  },
  mobile_money: {
    label: 'Mobile Money',
    registerLabel: 'Register Line',
    accountWord: 'line',
    openLabel: 'Open an agent line',
    scope: 'mobile_money',
    overviewHref: ROUTES.agencyMoney,
  },
};

// ---------------------------------------------------------------------------
// The six rail entries
// ---------------------------------------------------------------------------

/**
 * One of a module's three rail entries, and where it goes.
 *
 * `permission` is the capability the *route* guards, which the navigation
 * parity test checks against the route map. `requires` is anything further the
 * destination itself demands.
 */
export interface AgencyModuleEntry {
  readonly href: string;
  readonly label: string;
  readonly permission: Permission;
  readonly requires?: readonly Permission[];
}

/** `?module=banking`, or nothing when the parameter would be the default. */
function moduleQuery(module: AgencyModule): string {
  return `?module=${module}`;
}

/**
 * The same href, carrying the module it was offered from.
 *
 * Every section link carries it, including the links to screens that do not
 * filter by it — and that is deliberate, not a false claim. `?module=` has two
 * readers:
 *
 *   * the five register screens (`record`, `providers`, `pending`, `history`,
 *     `reports`), which narrow what they show to that module's
 *     `provider_category` values, and
 *   * `AgencyModuleNav`, which reads it on *every* agency screen to know which
 *     module's sections to offer.
 *
 * The second reader is why cash banking, float top-ups, account transfers, the
 * two reconciliation counts, commissions and settlements carry it too. §6.1
 * requires those screens to be "preserved as tabs or sections, not deleted";
 * a section list that vanished the moment you opened one of them would have
 * deleted them from the module in every sense that matters to the officer
 * using it, leaving them to find their way back through the rail.
 *
 * What it must never do on those screens is imply a filter. They are
 * operations on a named account and each one asks which account it is about,
 * so none of them reads this parameter and none of their figures changes with
 * it. `tests/integration/agency-navigation.test.tsx` pins both halves: every
 * section link carries a module, and the list of screens that *narrow* by one
 * is exactly those five.
 */
function withModule(href: string, module: AgencyModule): string {
  return `${href}${href.includes('?') ? '&' : '?'}module=${module}`;
}

/**
 * The same parameters, with `?module=` resolved into the reporting scope it
 * selects.
 *
 * The reporting hub filters by `scope`, which is what `readAgencyReportFilter`
 * turns into the `provider_category` predicate every read on that screen
 * applies. Its module links carry both, so this normally changes nothing. It
 * matters when only the module is given — a section link followed from
 * elsewhere in the module, or a hand-shortened URL: the hub then reports on
 * that module rather than on the whole business, which is what the address
 * asked for.
 *
 * An explicit `scope` always wins, because the reader typed or followed it.
 */
export function paramsWithModuleScope(
  params: Readonly<Record<string, string | string[] | undefined>>,
): Record<string, string | string[] | undefined> {
  const agencyModule = readAgencyModule(params);
  if (agencyModule === null || params.scope !== undefined) return { ...params };
  return { ...params, scope: AGENCY_MODULE_META[agencyModule].scope };
}

/**
 * The module a screen is being read inside, from its own search parameters.
 *
 * `module` first, because every link this file offers carries it. `scope`
 * second, so a reporting-hub link made before Phase 6 — a saved bookmark, an
 * exported report's footer — still resolves to the module whose categories it
 * selects rather than dropping the reader out of the module silently.
 */
export function moduleFromParams(params: {
  readonly module?: string | readonly string[] | undefined;
  readonly scope?: string | readonly string[] | undefined;
}): AgencyModule | null {
  const direct = readAgencyModule(params);
  if (direct !== null) return direct;
  const value = params.scope;
  const scope = typeof value === 'string' ? value : value?.[0];
  return scope === 'banking' || scope === 'mobile_money' ? moduleForScope(scope) : null;
}

/** The module's Reports entry: the hub, scoped to this module's categories. */
export function agencyModuleReportsHref(module: AgencyModule, section?: string): string {
  const query = new URLSearchParams({ module, scope: AGENCY_MODULE_META[module].scope });
  if (section !== undefined && section !== 'overview') query.set('section', section);
  return `${ROUTES.agencyReports}?${query.toString()}`;
}

/**
 * The three entries §6.1 names, for one module.
 *
 * Register Bank and Register Line are the same screen under two names, scoped
 * by module — because a bank agent account and a Mobile Money line are one row
 * in one table, which is the finding that makes this phase a navigation phase
 * rather than a data-model one. Calling it "Register Line" under Mobile Money
 * is what the client asked for and what that module's reader expects to see.
 */
export function agencyModuleEntries(module: AgencyModule): readonly AgencyModuleEntry[] {
  return [
    {
      href: `${ROUTES.agencyRecord}${moduleQuery(module)}`,
      label: 'Record Transaction',
      permission: 'agency:write',
    },
    {
      href: `${ROUTES.agencyProviders}${moduleQuery(module)}`,
      label: AGENCY_MODULE_META[module].registerLabel,
      permission: 'agency:provider_registration',
    },
    {
      href: agencyModuleReportsHref(module),
      label: 'Reports',
      permission: 'agency:reports',
    },
  ];
}

// ---------------------------------------------------------------------------
// The fold-in: every other destination, as a section of its module
// ---------------------------------------------------------------------------

/** The headings the sections are offered under, in order. */
export const AGENCY_SECTION_GROUPS = [
  'Counter',
  'Float & cash',
  'Commission & settlement',
  'Configuration',
  'Reports',
] as const;
export type AgencySectionGroup = (typeof AGENCY_SECTION_GROUPS)[number];

export interface AgencyModuleSection {
  readonly href: string;
  readonly label: string;
  readonly group: AgencySectionGroup;
  /** The capability the route guards. */
  readonly permission: Permission;
  /** Anything further the destination demands beyond its route prefix. */
  readonly requires?: readonly Permission[];
}

/**
 * Every destination this module offers, including its three rail entries.
 *
 * This is the fold-in table from the Phase 6 architecture record, expressed
 * once in code. Each of the twenty-seven entries the rail used to carry is
 * here, so none was deleted to simplify the rail — which §6.1 forbids.
 *
 * Every link carries `?module=`, and `withModule` above says why and what it
 * does and does not mean: the five register screens narrow their rows by it,
 * the rest carry it only so the section list survives the trip, and no screen
 * claims a filter it does not apply.
 */
export function agencyModuleSections(
  module: AgencyModule,
): readonly AgencyModuleSection[] {
  const meta = AGENCY_MODULE_META[module];
  const q = moduleQuery(module);

  return [
    // --- Counter -----------------------------------------------------------
    {
      href: `${ROUTES.agencyRecord}${q}`,
      label: 'Record transaction',
      group: 'Counter',
      permission: 'agency:write',
    },
    {
      href: withModule(ROUTES.agencyCashBanking, module),
      label: 'Cash banking',
      group: 'Counter',
      permission: 'agency:write',
    },
    {
      href: `${ROUTES.agencyPending}${q}`,
      label: 'Pending verification',
      group: 'Counter',
      permission: 'agency:reports',
    },
    {
      href: `${ROUTES.agencyHistory}${q}`,
      label: 'Transaction history',
      group: 'Counter',
      permission: 'agency:reports',
    },

    // --- Float & cash ------------------------------------------------------
    {
      href: withModule(ROUTES.agencyReplenish, module),
      label: 'Float top-ups',
      group: 'Float & cash',
      permission: 'agency:settlements',
    },
    {
      href: withModule(ROUTES.agencyTransfers, module),
      label: 'Account transfers',
      group: 'Float & cash',
      permission: 'agency:float_trade',
    },
    {
      href: withModule(ROUTES.agencyCashCount, module),
      label: 'Cash reconciliation',
      group: 'Float & cash',
      permission: 'agency:reconcile',
    },
    {
      href: withModule(ROUTES.agencyFloatCount, module),
      label: 'Float reconciliation',
      group: 'Float & cash',
      permission: 'agency:reconcile',
    },

    // --- Commission & settlement -------------------------------------------
    // Two screens, not two report sections. `/agency/commission` is where
    // commission earned is set against what the provider actually remitted and
    // a settlement is recorded; `/agency/payables` is where what is owed
    // onward is remitted. The hub's commission and settlement *reports* read
    // the same figures and are listed under Reports below — both survive,
    // because they answer different questions and §6.1 forbids deleting
    // either.
    {
      href: withModule(ROUTES.agencyCommission, module),
      label: 'Commissions',
      group: 'Commission & settlement',
      permission: 'agency:reports',
    },
    {
      href: withModule(ROUTES.agencyPayables, module),
      label: 'Settlements',
      group: 'Commission & settlement',
      permission: 'agency:reports',
    },

    // --- Configuration -----------------------------------------------------
    {
      href: `${ROUTES.agencyProviders}${q}`,
      label: meta.registerLabel,
      group: 'Configuration',
      permission: 'agency:provider_registration',
    },
    {
      // Phase 7 (F16) dropped the `?category=` this link used to carry. The
      // register is scoped by module now and covers every category assigned to
      // it, so naming one category here would have hidden a second wallet or a
      // second bill-payment category from the module that owns it.
      href: withModule(ROUTES.agencyBankingAccounts, module),
      label: module === 'mobile_money' ? 'Registered lines' : 'Banks & agent accounts',
      group: 'Configuration',
      permission: 'agency:reports',
    },
    {
      href: withModule(ROUTES.agencyLines, module),
      label: module === 'mobile_money' ? 'Open a line' : 'Open an agent account',
      group: 'Configuration',
      permission: 'agency:providers',
    },
    {
      // Phase 7, F16. Both modules offer it, and it is the same register in
      // both: a category's module is the thing being configured there, so a
      // screen showing one module's categories only would hide exactly the
      // rows an Owner moving a category between modules has to see. The
      // module travels so the back link returns where the reader came from.
      href: withModule(ROUTES.agencyCategories, module),
      label: 'Provider categories',
      group: 'Configuration',
      permission: 'agency:providers',
    },
    {
      href: withModule(ROUTES.agencyStaffing, module),
      label: module === 'mobile_money' ? 'Line authorisations' : 'Account authorisations',
      group: 'Configuration',
      permission: 'agency:settlements',
    },

    // --- Reports -----------------------------------------------------------
    // The nine entries of the forbidden third group, split by module. Seven of
    // them were `?section=` views of one screen and still are; what changes is
    // that the scope travels with them, so each module's reports are its own.
    {
      href: withModule(meta.overviewHref, module),
      label: `${meta.label} overview`,
      group: 'Reports',
      permission: 'agency:reports',
    },
    {
      href: agencyModuleReportsHref(module),
      label: 'Reports',
      group: 'Reports',
      permission: 'agency:reports',
    },
    {
      href: agencyModuleReportsHref(module, 'transactions'),
      label: 'Transaction reports',
      group: 'Reports',
      permission: 'agency:reports',
    },
    {
      href: agencyModuleReportsHref(module, 'cash-float'),
      label: 'Cash & float reports',
      group: 'Reports',
      permission: 'agency:reports',
    },
    {
      href: agencyModuleReportsHref(module, 'commission'),
      label: 'Commission reports',
      group: 'Reports',
      permission: 'agency:reports',
    },
    {
      href: agencyModuleReportsHref(module, 'settlements'),
      label: 'Settlement reports',
      group: 'Reports',
      permission: 'agency:reports',
    },
    {
      href: agencyModuleReportsHref(module, 'reconciliation'),
      label: 'Reconciliation reports',
      group: 'Reports',
      permission: 'agency:reports',
    },
    {
      href: agencyModuleReportsHref(module, 'performance'),
      label: 'Agent performance',
      group: 'Reports',
      permission: 'agency:reports',
    },
    {
      href: withModule(ROUTES.agencyExceptions, module),
      label: 'Audit & exception reports',
      group: 'Reports',
      permission: 'agency:reports',
    },
    {
      href: agencyModuleReportsHref(module, 'export'),
      label: 'Export centre',
      group: 'Reports',
      permission: 'agency:reports',
    },
  ];
}

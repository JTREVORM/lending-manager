import { FileBarChart, Landmark, Smartphone } from 'lucide-react';

import { AgencyReportFilters } from '@/components/agency/report-filters';
import {
  AgencyReportSection,
  ReportScopeLine,
  type AgencyReportData,
} from '@/components/agency/report-sections';
import { Alert } from '@/components/ui/alert';
import { PageHeader } from '@/components/ui/page-header';
import { BUSINESS_TIMEZONE, ROUTES } from '@/config/app';
import { guardPermission } from '@/lib/auth/guard';
import {
  getAgencyAgentAccounts,
  getAgencyCashBankings,
  getAgencyCashCounts,
  getAgencyCategoryModules,
  getAgencyCashMovement,
  getAgencyCommission,
  getAgencyCommissionDaily,
  getAgencyMoneyConsolidated,
  getAgencyCommissionSettlements,
  getAgencyFloatStatements,
  getAgencyPayableSettlements,
  getAgencyPayables,
  getAgencyProvidersByCategory,
  getAgencyTransactions,
  getAgencyVariances,
} from '@/lib/data/agency';
import {
  AGENCY_REPORT_SECTION_META,
  readAgencyReportFilter,
  type ParamRecord,
} from '@/lib/agency/reporting';
import {
  AGENCY_MODULE_META,
  moduleForScope,
  paramsWithModuleScope,
} from '@/lib/agency/modules';

export async function generateMetadata({
  searchParams,
}: {
  readonly searchParams: Promise<ParamRecord>;
}): Promise<{ readonly title: string }> {
  // The title needs the section and the scope, neither of which depends on
  // the category registry, so it is read with an empty one rather than paying
  // for a database round trip to name a page.
  const filter = readAgencyReportFilter(
    paramsWithModuleScope(await searchParams),
    BUSINESS_TIMEZONE,
    [],
  );
  const agencyModule = moduleForScope(filter.scope);
  const where = agencyModule === null ? 'Agency' : AGENCY_MODULE_META[agencyModule].label;
  return { title: `${where} — ${AGENCY_REPORT_SECTION_META[filter.section].heading}` };
}

/**
 * The Agency reporting hub: nine views of one filter.
 *
 * ## Why one screen and not twenty-one
 *
 * The client's §6 asks for seven reports at three levels — one account, one
 * provider, the whole business — plus an export centre. Twenty-one routes is
 * the arithmetic if each combination gets its own, and every one would
 * re-derive the same figures from the same views.
 *
 * They do not differ in what they read. A provider-level transaction report
 * and the consolidated one are the same query with one more equality; the
 * level *is* the filter. So the sections are declared once in
 * `lib/agency/reporting.ts`, the rail carries nine links to `?section=`, and
 * this page renders the one that is asked for.
 *
 * ## Why every read happens on every section
 *
 * The sections overlap — the overview shows a figure from almost every
 * reader, the cash section shows the counts and the reconciliation section
 * shows them again beside the variances — so reading them once and passing
 * the results down means each query runs once per request rather than once
 * per section that names it. The alternative, a read per section, would make
 * the overview the most expensive page in the application and would run the
 * same query twice whenever two sections wanted it.
 *
 * ## Why nothing on this page adds anything up that matters
 *
 * The figures come from the Phase 4C/4E views, which attribute GL 1310 and
 * the 2200-series **by source entity** rather than by account, because those
 * accounts are shared between providers. The headline tiles sum the rows the
 * database returned for this reader, which is why they sit above a table of
 * exactly those rows: a branch-scoped officer's "float held" is their
 * branch's, and a figure implying otherwise would be one nobody could
 * reconcile.
 *
 * ## Why a bad date range shows no figures at all
 *
 * `filter.error` is a sentence shown *instead of* the report. A page that
 * silently fell back to this month and showed numbers would be the worst
 * outcome available: the reader would act on figures for a period they did
 * not ask for and nothing would say so.
 */
export default async function AgencyReportsPage({
  searchParams,
}: {
  readonly searchParams: Promise<ParamRecord>;
}) {
  await guardPermission(ROUTES.agencyReports, 'agency:reports');

  const params = paramsWithModuleScope(await searchParams);
  // Phase 7, F16. The categories are rows now, so the scope's
  // `provider_category` predicate is resolved from the registry rather than
  // from a list compiled into this application.
  const categoryModules = await getAgencyCategoryModules();
  const filter = readAgencyReportFilter(
    params,
    BUSINESS_TIMEZONE,
    categoryModules.ok ? categoryModules.rows : [],
  );

  // Phase 6 §6.1. Each module has a Reports entry, and what makes this screen
  // that module's is the scope it arrived with. `categoriesForScope` turns the
  // scope into the `provider_category` predicate every read below applies —
  // so an Agent Banking report excludes Mobile Money and a Mobile Money
  // report excludes Agent Banking, in both directions, because neither can
  // see rows outside its own categories rather than because a heading says so.
  const agencyModule = moduleForScope(filter.scope);
  const meta = agencyModule === null ? null : AGENCY_MODULE_META[agencyModule];

  const accountScope = {
    categories: filter.categories,
    ...(filter.providerCode === null ? {} : { providerCode: filter.providerCode }),
    ...(filter.accountId === null ? {} : { floatAccountId: filter.accountId }),
    ...(filter.branchId === null ? {} : { branchId: filter.branchId }),
  };

  const [
    providers,
    accounts,
    transactions,
    commission,
    payables,
    movement,
    variances,
    cashCounts,
    floatStatements,
    commissionSettlements,
    payableSettlements,
    bankings,
    floatByProvider,
    commissionDaily,
  ] = await Promise.all([
    getAgencyProvidersByCategory(filter.categories),
    getAgencyAgentAccounts(accountScope),
    getAgencyTransactions({
      ...accountScope,
      from: filter.range.from,
      to: filter.range.to,
      limit: 500,
    }),
    // §6 and §9, in both directions. `20261204150000` put
    // `provider_category` on these six views, so the module's categories are
    // a predicate the database applies — before the `limit`, which is what
    // makes the figures right rather than merely headed correctly. Phase 6
    // found all six unscoped: an Agent Banking report excluded Mobile Money
    // transactions and included Mobile Money commission, settlements and
    // float statements, with nothing on the screen saying which was which.
    getAgencyCommission({ categories: filter.categories }),
    getAgencyPayables({ categories: filter.categories }),
    // The three that stay cross-module. A till's cash count, a branch's
    // deposit and a branch's cash movement belong to no provider — there is
    // no category on them to filter by, and inventing one would attribute a
    // drawer of notes to whichever module happened to ask. The section
    // metadata says so on the screen.
    getAgencyCashMovement({ limit: 200 }),
    getAgencyVariances({ limit: 200, categories: filter.categories }),
    getAgencyCashCounts({ limit: 200 }),
    getAgencyFloatStatements({ limit: 200, categories: filter.categories }),
    getAgencyCommissionSettlements({ limit: 200, categories: filter.categories }),
    getAgencyPayableSettlements({ limit: 200, categories: filter.categories }),
    getAgencyCashBankings({
      from: filter.range.from,
      to: filter.range.to,
      limit: 200,
    }),
    // The provider-and-branch float roll-up, scoped to whatever the report's
    // scope selects — so Agent Banking float appears in a consolidated report
    // rather than only in the Mobile Money module, which is what the Owner's
    // decision 3 asked for. The view's own two transfer columns are carried
    // through untouched: a transfer between two of one provider's accounts is
    // not float moving into or out of the provider, and adding it to either
    // total would report twice an amount that never moved.
    getAgencyMoneyConsolidated({ categories: filter.categories }),
    // The Owner's decision 3. Every filter it names is applied: the period
    // from the report's own range, and the provider, account and category
    // from its scope — so the daily breakdown narrows with the report rather
    // than being a separate screen with separate filters.
    getAgencyCommissionDaily({
      ...accountScope,
      from: filter.range.from,
      to: filter.range.to,
      limit: 500,
    }),
  ]);

  const data: AgencyReportData = {
    accounts,
    transactions,
    commission,
    payables,
    movement,
    variances,
    cashCounts,
    floatStatements,
    commissionSettlements,
    payableSettlements,
    bankings,
    floatByProvider,
    commissionDaily,
    // The same rows the filter was resolved from. The two Module columns read
    // them; an unreadable registry leaves them empty and those cells print
    // the category code rather than a guessed module.
    categoryModules: categoryModules.ok ? categoryModules.rows : [],
  };

  const section = AGENCY_REPORT_SECTION_META[filter.section];

  return (
    <div className="min-w-0 space-y-4">
      <PageHeader
        eyebrow={meta === null ? 'Agency reports' : meta.label}
        icon={
          agencyModule === 'mobile_money'
            ? Smartphone
            : agencyModule === 'banking'
              ? Landmark
              : FileBarChart
        }
        title={section.heading}
        description={section.description}
        back={{ href: ROUTES.agency, label: 'Agency Services' }}
      />

      <AgencyReportFilters
        filter={filter}
        providers={providers.ok ? providers.rows : []}
      />

      {filter.error === null ? (
        <>
          <ReportScopeLine filter={filter} />
          <AgencyReportSection filter={filter} data={data} />
        </>
      ) : (
        // No figures at all. See the note above: a silent fallback would be
        // worse than a refusal, because the reader would act on it.
        <Alert tone="danger" title="That date range could not be read">
          {filter.error} No figures are shown, because showing a different period&rsquo;s
          would be worse than showing none.
        </Alert>
      )}
    </div>
  );
}

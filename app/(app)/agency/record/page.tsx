import { Landmark, Network, Smartphone } from 'lucide-react';

import { AgencyReadError } from '@/components/agency/read-failure';

import { RecordForm } from '@/components/agency/record-form';
import { Alert } from '@/components/ui/alert';
import { PageHeader } from '@/components/ui/page-header';
import { ROUTES } from '@/config/app';
import { guardPermission } from '@/lib/auth/guard';
import {
  AGENCY_MODULE_META,
  agencyModuleReportsHref,
  readAgencyModule,
} from '@/lib/agency/modules';
import {
  getAgencyProviders,
  getAgencyServiceTypes,
  getCategoriesForModule,
  getOperatingBranches,
  getPostableFloatTills,
} from '@/lib/data/agency';

type ParamRecord = Readonly<Record<string, string | string[] | undefined>>;

export async function generateMetadata({
  searchParams,
}: {
  readonly searchParams: Promise<ParamRecord>;
}): Promise<{ readonly title: string }> {
  const agencyModule = readAgencyModule(await searchParams);
  return {
    title:
      agencyModule === null
        ? 'Record transaction'
        : `${AGENCY_MODULE_META[agencyModule].label} — record transaction`,
  };
}

/**
 * The counter, in whichever module the officer came from.
 *
 * ## Why one screen serves both modules
 *
 * Because one engine records a deposit whatever the provider is. §6.1 asks for
 * a Record Transaction entry under Agent Banking *and* under Mobile Money, and
 * F12 was that Mobile Money had neither — this screen existed and was
 * reachable only by typing the URL. Two screens would have been two posting
 * paths over one `create_agency_transaction()`, which is the restructuring the
 * client's requirements rule out and the duplication Phase 1 found elsewhere.
 *
 * So `?module=` narrows it. What the officer sees is their module's providers
 * and their module's services, and nothing else.
 *
 * ## Why the narrowing is by category and never by a provider code
 *
 * `agency_transaction_types` carries one row per provider per operation, with
 * that type's own field requirements and its own limits, and
 * `agency_service_providers.category` says which module a provider belongs to.
 * So the module filter is a predicate over a column, and a bank registered
 * next year appears in Agent Banking on the day it is approved with no code
 * change. Nothing here names a provider.
 *
 * Mobile Money is `mobile_money`; Agent Banking is every other category,
 * because decision D2 registers the `cash_payable` billers — Yaka, water,
 * GOtv, DStv, school fees — inside Agent Banking. A Yaka payment is therefore
 * recorded at the Agent Banking counter, which is what D2 asks for, and
 * appears in no Mobile Money list.
 *
 * ## Why an unscoped visit still works
 *
 * `/agency/record` with no module shows every live service, as it always did.
 * Defaulting to Agent Banking would be worse than showing everything: a Mobile
 * Money officer who followed an old bookmark would find their own provider
 * missing and nothing on the screen saying why.
 */
export default async function RecordAgencyTransactionPage({
  searchParams,
}: {
  readonly searchParams: Promise<ParamRecord>;
}) {
  const context = await guardPermission(ROUTES.agencyRecord, 'agency:write');
  const params = await searchParams;
  const agencyModule = readAgencyModule(params);

  const [providers, allServices, tills, branches] = await Promise.all([
    getAgencyProviders(),
    getAgencyServiceTypes(),
    getPostableFloatTills(),
    // Where this officer may record. `create_agency_transaction()` no longer
    // works the branch out for an officer who has none of their own — there
    // was a fallback and it chose the alphabetically first branch — so the
    // form has to ask, and this is what it asks from.
    getOperatingBranches(context.profileId),
  ]);

  const meta = agencyModule === null ? null : AGENCY_MODULE_META[agencyModule];

  const header = (
    <PageHeader
      eyebrow={meta?.label ?? 'Agency'}
      icon={
        agencyModule === 'mobile_money'
          ? Smartphone
          : agencyModule === 'banking'
            ? Landmark
            : Network
      }
      title="Record Transaction"
      description="What the customer asked for and what the provider's system said."
      back={
        agencyModule === null
          ? { href: ROUTES.agency, label: 'Agency Services' }
          : {
              href: agencyModuleReportsHref(agencyModule),
              label: `${meta?.label ?? ''} reports`,
            }
      }
    />
  );

  // A form built from a failed read would offer no service to choose and
  // say "every provider is still provisional" - a statement about the
  // configuration, made from a query that never ran. The officer needs to
  // know it is the screen that is broken, not the counter.
  const failure = [providers, allServices, tills, branches].find((read) => !read.ok);
  if (failure !== undefined && !failure.ok) {
    return (
      <div className="min-w-0 space-y-4">
        {header}
        <AgencyReadError failure={failure} />
      </div>
    );
  }
  if (!providers.ok || !allServices.ok || !tills.ok || !branches.ok) return null;

  // Only services whose provider the posting engine would actually accept,
  // and — when a module is asked for — only that module's.
  //
  // The readiness gate refuses a provisional or inactive provider in the
  // database; offering one here would be offering a refusal.
  const moduleCategories = await getCategoriesForModule(agencyModule);
  const inModule = (category: string): boolean =>
    moduleCategories === null || moduleCategories.includes(category);

  const live = new Set(
    providers.rows
      .filter((p) => p.isActive && !p.isProvisional && inModule(p.category))
      .map((p) => p.id),
  );
  const services = allServices.rows.filter((s) => s.isActive && live.has(s.providerId));

  // Confirmed terms only. A provider with no rate and no fixed amount, or one
  // configured with both — which the database refuses rather than resolves —
  // contributes nothing, so the form shows no figure instead of a guess.
  const terms: Record<string, { rateBps: number | null; fixed: number | null }> = {};
  for (const p of providers.rows) {
    if (!live.has(p.id)) continue;
    const hasRate = p.commissionRateBps !== null;
    const hasFixed = p.commissionFixed !== null;
    if (hasRate === hasFixed) continue;
    terms[p.id] = { rateBps: p.commissionRateBps, fixed: p.commissionFixed };
  }

  return (
    <div className="min-w-0 space-y-4">
      {header}

      {/*
        The empty state a agencyModule needs, and the one Phase 1 wanted. "No service
        is available" on a screen with a agencyModule in its heading is a statement
        about that agencyModule's configuration, and the officer's next question is
        always whether it is their agencyModule or the whole system — so it is
        answered before they ask.
      */}
      {services.length === 0 && meta !== null ? (
        <Alert tone="warning" title={`No ${meta.label} service is live yet`}>
          Every {meta.label} provider is still provisional, inactive, or has no active
          service. Nothing can be recorded against one until its terms are approved and it
          is separately authorized to transact — both on the{' '}
          {meta.registerLabel.toLowerCase()} screen. Other modules are unaffected.
        </Alert>
      ) : null}

      <RecordForm
        services={services}
        tills={tills.rows}
        terms={terms}
        branches={branches.row.choices}
        ownBranch={branches.row.own}
      />
    </div>
  );
}

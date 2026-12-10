import { Landmark, Settings2, Smartphone } from 'lucide-react';

import {
  CategoryForm as RegistryForm,
  type Choice,
} from '@/components/agency/category-forms';
import { RegisterPage } from '@/components/ui/register-page';
import { AgencyReadError } from '@/components/agency/read-failure';

import { ProviderReadinessBadge } from '@/components/agency/badges';
import { FloatModelCorrectionForm } from '@/components/agency/float-model-form';
import { ProviderProvisioning } from '@/components/agency/provider-provisioning';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardHeader } from '@/components/ui/card';
import { DataTable, TableCell, TableHead, TableRow } from '@/components/ui/data-table';
import { Money } from '@/components/ui/money';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyTableRow } from '@/components/ui/states';
import { ROUTES } from '@/config/app';
import { contextCan } from '@/lib/auth/context';
import { guardAnyPermission } from '@/lib/auth/guard';
import {
  getAgencyAgentAccountRegister,
  getAgencyCategoryNames,
  getAgencyProviderCategories,
  getAgencyProviderReadiness,
  getAgencyProviders,
  getAgencyServiceTypes,
  getLiabilityAccountOptions,
  getOperatingBranches,
  getCategoriesForModule,
} from '@/lib/data/agency';
import {
  AGENCY_MODULE_META,
  agencyModuleReportsHref,
  readAgencyModule,
} from '@/lib/agency/modules';
import {
  registerServiceAction,
  renameAgencyProviderAction,
  reviseServiceAction,
  setServiceActiveAction,
} from '@/lib/agency/actions';
import { providerBlockedReason } from '@/lib/domain/agency';

type ParamRecord = Readonly<Record<string, string | string[] | undefined>>;

/**
 * The four directions a service can take — Phase 7, §5.
 *
 * These are the `agency_transaction_types.direction` values the posting engine
 * branches on, and the whole of what a service decides about accounting. All
 * four are offered and the database refuses one the provider's category does
 * not allow, naming the category and what it permits: narrowing the list here
 * would mean this screen deciding, from the provider chosen in another field,
 * which journal entries exist.
 */
const DIRECTION_CHOICES: readonly Choice[] = [
  { value: 'deposit', label: 'Deposit — the customer hands cash over the counter' },
  { value: 'withdrawal', label: 'Withdrawal — the customer takes cash out' },
  { value: 'payment', label: 'Payment — the customer settles a bill with a third party' },
  { value: 'transfer', label: 'Transfer — money moves between two accounts' },
];

/** What a service may require the cashier to enter. */
const SERVICE_ASKS: readonly Choice[] = [
  { value: 'meterNumber', label: 'A meter number' },
  { value: 'accountNumber', label: 'An account number' },
  { value: 'customerName', label: 'The customer’s name' },
];

/**
 * A revision's three-state answer.
 *
 * Blank is "leave it", which `revise_agency_transaction_type` reads a null as.
 * A checkbox cannot say it: an unticked box and an absent field both arrive as
 * nothing, so a revision form built from checkboxes would turn every field the
 * Owner did not touch into "no".
 */
const SERVICE_TRI_STATE: readonly Choice[] = [
  { value: '', label: 'Leave it as it is' },
  { value: 'true', label: 'Yes' },
  { value: 'false', label: 'No' },
];

export async function generateMetadata({
  searchParams,
}: {
  readonly searchParams: Promise<ParamRecord>;
}): Promise<{ readonly title: string }> {
  const agencyModule = readAgencyModule(await searchParams);
  return {
    title:
      agencyModule === null
        ? 'Providers and services'
        : AGENCY_MODULE_META[agencyModule].registerLabel,
  };
}

/**
 * The commercial terms every posting is computed from, and how a partner
 * comes to have them.
 *
 * ## What this screen used to say, and why it no longer says it
 *
 * Until the operational tasks it said:
 *
 *   > Registering a provider, approving its commercial terms or making it
 *   > live is not a screen in this release: the approval workflow for
 *   > commercial terms has not been decided.
 *
 * That was accurate and it was the gap. `STANBIC` was the only bank POLYTOS
 * could ever have; adding Equity or Centenary meant a hand-written migration
 * with the commission rate taken on trust from whatever the ticket said. That
 * is not an approval control, it is the absence of one.
 *
 * The workflow now exists, and the panels below are it, in the order the
 * business works in:
 *
 *   1. One Owner registers the partner. The row is written provisional and
 *      inactive; nothing can be posted against it.
 *   2. A *second* Owner approves its commission against the signed agreement.
 *   3. The same authority approves the float facility the partner has agreed.
 *   4. Agent accounts are opened — one per location, with the partner's own
 *      account number and agent identifier.
 *   5. Each service gets a ceiling and, where wanted, a threshold above which
 *      an independent Manager or Owner must verify.
 *   6. Somebody who did not register it authorizes it to go live, naming the
 *      instrument they were authorized under.
 *
 * Every one of those is refused by the database as well as by this screen,
 * and the separation-of-duties rules are refusals about *people* — which no
 * rendered page can know in advance. So the panels are always shown and the
 * refusal, when it comes, says to ask a colleague.
 *
 * ## `requires_approval_above` is enforced now
 *
 * It was shown struck through here, with an alert explaining that the posting
 * engine did not read it. It does: above the threshold,
 * `verify_agency_transaction()` refuses a verifier without
 * `agency:verify_high_value`, and a trigger refuses the transition into
 * `posted` whatever route stamped the verifier. The column is a working
 * control and is presented as one.
 *
 * ## The float-model correction, still here and still narrow
 *
 * The Owner's decision 1 added `set_agency_provider_float_model()`, and the
 * panel at the foot of this screen calls it. It writes one fact: where a
 * *provisional* provider's money sits. It cannot touch commission terms,
 * cannot make a provider live, refuses a confirmed provider outright, and now
 * also refuses a provider with open agent accounts — because whether an agent
 * account holds float is decided by that very setting.
 */

/** Basis points as a percentage, exactly: 150 becomes 1.50%. */
function ratePercent(bps: number): string {
  const whole = Math.trunc(bps / 100);
  const fraction = Math.abs(bps % 100);
  return `${String(whole)}.${String(fraction).padStart(2, '0')}%`;
}

async function AgencyProvidersPage({
  searchParams,
}: {
  readonly searchParams: Promise<ParamRecord>;
}) {
  // Phase 6, decision D4. The Manager holds `agency:provider_registration`
  // and the Owner holds that and `agency:providers`, so the screen admits
  // either — and each panel below checks which of the two the reader has.
  const context = await guardAnyPermission(ROUTES.agencyProviders, [
    'agency:provider_registration',
    'agency:providers',
  ]);

  // §6.1's "Register Bank" and "Register Line" are this screen under two
  // names. They are not two screens because a bank agent account and a Mobile
  // Money line are one row of `agency_provider_float_accounts` — the finding
  // that makes Phase 6 a navigation phase rather than a data-model one — and
  // two provisioning screens over one table would be two sets of readiness
  // counts that can disagree.
  const params = await searchParams;
  const agencyModule = readAgencyModule(params);
  const meta = agencyModule === null ? null : AGENCY_MODULE_META[agencyModule];
  const categories = await getCategoriesForModule(agencyModule);
  const inModule = (category: string): boolean =>
    categories === null || categories.includes(category);

  const [providers, types, liabilities, readiness, agentAccounts, branches, registry] =
    await Promise.all([
      getAgencyProviders(),
      getAgencyServiceTypes(),
      getLiabilityAccountOptions(),
      getAgencyProviderReadiness(),
      getAgencyAgentAccountRegister(),
      getOperatingBranches(context.profileId),
      // F16. The categories the registration form offers, read rather than
      // compiled in. Narrowed to the module when the screen is being read
      // inside one, so "Register Bank" does not offer a wallet category.
      getAgencyProviderCategories({
        activeOnly: true,
        ...(agencyModule === null ? {} : { agencyModule }),
      }),
    ]);

  // Every category's display name, retired ones included. The register above
  // is the *choices*; this is the *labels*, and they are not the same list: a
  // provider registered into a category that has since been retired still has
  // to read as that category's name rather than as a bare code.
  const categoryNames = await getAgencyCategoryNames();

  const header = (
    <PageHeader
      eyebrow={meta?.label ?? 'Agency'}
      icon={
        agencyModule === 'mobile_money'
          ? Smartphone
          : agencyModule === 'banking'
            ? Landmark
            : Settings2
      }
      title={meta?.registerLabel ?? 'Providers and services'}
      description="The terms every commission figure is computed from."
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

  // "No provider is registered" is a claim about the configuration every
  // commission figure is computed from. It is not something to say because
  // a query failed.
  const failure = [providers, types].find((read) => !read.ok);
  if (failure !== undefined && !failure.ok) {
    return (
      <div className="min-w-0 space-y-4">
        {header}
        <AgencyReadError failure={failure} />
      </div>
    );
  }
  if (!providers.ok || !types.ok) return null;

  // Everything below is this module's, when a module was asked for. The
  // provider rows carry the category and the service rows carry their
  // provider, so both narrowings are a predicate rather than a second query.
  const moduleProviders = providers.rows.filter((p) => inModule(p.category));
  const moduleProviderIds = new Set(moduleProviders.map((p) => p.id));
  const moduleTypes =
    agencyModule === null
      ? types.rows
      : types.rows.filter((t) => moduleProviderIds.has(t.providerId));

  const thresholded = moduleTypes.filter((t) => t.requiresApprovalAbove !== null);

  /**
   * Phase 7, §5 and §11.8. What the three service forms below choose from.
   *
   * Every provider in the module, live or provisional: a provider is
   * registered, then given its services, then approved, and a form that
   * offered only live providers would make that order impossible.
   */
  const serviceProviderChoices: readonly Choice[] = moduleProviders.map((provider) => ({
    value: provider.id,
    label: `${provider.name} (${provider.code})`,
  }));

  /** Every service in the module, with what it is and whether it is offered. */
  const serviceChoices: readonly Choice[] = moduleTypes.map((type) => ({
    value: type.id,
    label: `${type.providerName} · ${type.name} (${type.code})${
      type.isActive ? '' : ' — retired'
    }`,
  }));

  return (
    <div className="min-w-0 space-y-4">
      {header}

      <Alert tone="info">
        Registering a partner, approving its commission against the signed agreement,
        approving its float facility, opening its agent accounts and authorizing it to go
        live are the panels below. Each needs a capability, and three of them refuse the
        person who registered the provider: bringing a partner live takes two
        Owner/Administrator accounts, which is the control rather than an inconvenience.
      </Alert>

      <Card>
        <h2 className="text-sm font-semibold">Providers</h2>
        <div className="mt-2 min-w-0">
          <DataTable caption="Registered agency providers and their commission terms">
            <thead>
              <tr>
                <TableHead width="ref">Code</TableHead>
                <TableHead width="name">Provider</TableHead>
                <TableHead width="ref">Category</TableHead>
                <TableHead width="name">Money model</TableHead>
                <TableHead width="name">Commission</TableHead>
                <TableHead width="prose">Readiness</TableHead>
              </tr>
            </thead>
            <tbody>
              {moduleProviders.length === 0 ? (
                <EmptyTableRow colSpan={6}>No provider is registered.</EmptyTableRow>
              ) : (
                moduleProviders.map((p) => {
                  const blocked = providerBlockedReason(p);
                  return (
                    <TableRow key={p.id}>
                      <TableCell header>
                        <span className="font-mono text-xs">{p.code}</span>
                      </TableCell>
                      <TableCell>{p.name}</TableCell>
                      <TableCell>{categoryNames.get(p.category) ?? p.category}</TableCell>
                      <TableCell>
                        {p.floatModel === 'provider_float'
                          ? 'Electronic float'
                          : 'Cash, payable to the provider'}
                        <span className="text-text-muted mt-0.5 block text-[10px]">
                          {p.commissionModel === 'deferred'
                            ? 'Commission receivable until settled'
                            : 'Commission received at once'}
                        </span>
                      </TableCell>
                      <TableCell>
                        {/*
                          Exactly one of the two is set - the table refuses a
                          provider carrying both - so whichever it is, is the
                          headline rather than a footnote under an empty line.
                        */}
                        {p.commissionRateBps !== null ? (
                          <span className="tabular-nums">
                            {ratePercent(p.commissionRateBps)} of the amount
                          </span>
                        ) : p.commissionFixed !== null ? (
                          <span className="tabular-nums">
                            <Money amount={p.commissionFixed} /> a transaction
                          </span>
                        ) : (
                          <span className="text-text-muted">No terms recorded</span>
                        )}
                      </TableCell>
                      <TableCell wrap="wrap">
                        <ProviderReadinessBadge
                          isActive={p.isActive}
                          isProvisional={p.isProvisional}
                        />
                        {/*
                          The badge says the state; this says what it means for
                          the counter, which is the question an officer is
                          actually asking when they open this screen.
                        */}
                        <span className="text-text-muted mt-1 block text-[10px]">
                          {blocked ?? 'Can be posted against.'}
                        </span>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </tbody>
          </DataTable>
        </div>
      </Card>

      <Card>
        <h2 className="text-sm font-semibold">Transaction types</h2>
        <p className="text-text-muted mt-1 text-xs">
          What each provider offers, and the single-transaction ceiling the database
          enforces on it. A type with no ceiling cannot be posted past draft at all.
        </p>
        <div className="mt-2 min-w-0">
          <DataTable caption="Agency transaction types and their limits">
            <thead>
              <tr>
                <TableHead width="ref">Code</TableHead>
                <TableHead width="name">Provider</TableHead>
                <TableHead width="name">Service</TableHead>
                <TableHead width="ref">Direction</TableHead>
                <TableHead align="numeric" width="money">
                  Maximum one transaction
                </TableHead>
                {/*
                  The heading no longer carries a disclaimer, because there is
                  nothing left to disclaim. It read "Approval threshold (not
                  enforced)" while the posting engine ignored the column; the
                  threshold now gates verification, so the honest heading is
                  the plain one and the figures below are no longer struck
                  through.
                */}
                <TableHead align="numeric" width="money">
                  Second approval above
                </TableHead>
                <TableHead width="status">Active</TableHead>
              </tr>
            </thead>
            <tbody>
              {moduleTypes.length === 0 ? (
                <EmptyTableRow colSpan={7}>No service type is configured.</EmptyTableRow>
              ) : (
                moduleTypes.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell header>
                      <span className="font-mono text-xs">{t.code}</span>
                    </TableCell>
                    <TableCell>{t.providerName}</TableCell>
                    <TableCell>{t.name}</TableCell>
                    <TableCell>{t.direction}</TableCell>
                    <TableCell align="numeric">
                      {t.maxSingleTransaction === null ? (
                        <span className="text-text-muted">None set</span>
                      ) : (
                        <Money amount={t.maxSingleTransaction} />
                      )}
                    </TableCell>
                    <TableCell align="numeric">
                      {t.requiresApprovalAbove === null ? (
                        <span className="text-text-muted">Any amount</span>
                      ) : (
                        <Money amount={t.requiresApprovalAbove} />
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge tone={t.isActive ? 'success' : 'neutral'} shape="pill">
                        {t.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </tbody>
          </DataTable>
        </div>
      </Card>

      <Alert tone="info">
        <strong>Two limits, and they do different things.</strong> The maximum is what may
        be transacted at all, and the database refuses past it. The threshold is the
        amount above which verification needs the high-value capability, which the Manager
        and the Owner hold and which is never the officer who recorded the transaction —
        enforced both in the verification path and by a trigger on the transition into
        posted, so no route can skip it.{' '}
        {thresholded.length === 0
          ? 'No service carries a threshold yet.'
          : thresholded.length === 1
            ? 'One service carries one.'
            : `${String(thresholded.length)} services carry one.`}
      </Alert>

      {/*
        The workflow the old header said did not exist.

        A failed readiness read is not a reason to withhold it: the panels are
        forms, the database is the gate, and a form with an empty provider
        list says so. What a failed read must not do is render as "no provider
        needs anything", which is why the readiness table says what it could
        not read.
      */}
      <ProviderProvisioning
        readiness={readiness.ok ? readiness.rows.filter((r) => inModule(r.category)) : []}
        categories={registry.ok ? registry.rows : []}
        agentAccounts={
          agentAccounts.ok
            ? agentAccounts.rows.filter((a) => inModule(a.providerCategory))
            : []
        }
        serviceTypes={moduleTypes}
        branches={branches.ok ? branches.row.choices : []}
        canConfigure={contextCan(context, 'agency:providers')}
        canPropose={
          contextCan(context, 'agency:provider_registration') ||
          contextCan(context, 'agency:providers')
        }
        canApprove={contextCan(context, 'agency:provider_approval')}
      />

      {readiness.ok ? null : <AgencyReadError failure={readiness} />}

      {/*
        Phase 7, §5 and §11.8 — the Owner configures a provider's services.
        `agency:providers`, the same capability the service ceilings and the
        money model are behind: deciding what a provider offers and deciding
        how much of it may pass in one transaction are the same class of
        decision, and §9 asks that Phase 6's authorization architecture be
        preserved rather than extended. A form rendered for somebody the
        database will refuse is the defect Phase 1 found eighteen times over,
        so it is not rendered.
      */}
      {contextCan(context, 'agency:providers') ? (
        <>
          <Card>
            <CardHeader
              title="Register a service"
              description="What a provider offers at the counter — a deposit, a withdrawal, a bill payment, a transfer — and what the cashier must be asked for. Before Phase 7 this was a row only a migration could write, so a provider registered on this screen had nothing it could actually do."
              as="h2"
            />
            <RegistryForm
              action={registerServiceAction}
              submit="Register the service"
              empty={
                serviceProviderChoices.length === 0
                  ? 'There is no provider to add a service to yet. Register one above first.'
                  : undefined
              }
              fields={[
                {
                  kind: 'select',
                  name: 'providerId',
                  label: 'Provider',
                  required: true,
                  options: serviceProviderChoices,
                  placeholder: 'Choose a provider…',
                  wide: true,
                },
                {
                  kind: 'text',
                  name: 'code',
                  label: 'Code',
                  required: true,
                  hint: 'Letters, digits and underscores — WATER_BILL, CASH_IN. Upper-cased for you. Transactions cite it, so it cannot be changed afterwards.',
                },
                {
                  kind: 'text',
                  name: 'name',
                  label: 'Name',
                  required: true,
                  hint: 'What the cashier reads on the counter screen.',
                },
                {
                  kind: 'select',
                  name: 'direction',
                  label: 'Which way the money goes',
                  required: true,
                  options: DIRECTION_CHOICES,
                  placeholder: 'Choose…',
                  hint: 'This decides the accounting entry. A direction the provider’s category does not allow is refused, and the message names what it does allow.',
                },
                {
                  kind: 'checkboxes',
                  name: 'serviceAsks',
                  legend: 'What the cashier must be asked for',
                  options: SERVICE_ASKS,
                  // None ticked. Each of these is a field somebody fills in at
                  // every transaction, so the restrictive default would be
                  // friction at the counter rather than a control over money —
                  // the opposite of the reasoning behind the ticked defaults on
                  // the cash-account form.
                  initial: [],
                  hint: 'A utility usually needs a meter number, a bank deposit an account number. The counter form renders exactly what is ticked here, and nothing else.',
                },
                {
                  kind: 'text',
                  name: 'maxSingleTransaction',
                  label: 'Most in one transaction',
                  hint: 'Optional. Left blank it means nobody has decided, and the service cannot be posted past draft until a ceiling is set.',
                },
                {
                  kind: 'text',
                  name: 'reason',
                  label: 'Because',
                  hint: 'Optional. Recorded in the audit trail.',
                },
              ]}
            />
          </Card>

          <Card>
            <CardHeader
              title="Revise a service"
              description="Its name, and what the cashier is asked for. Not its code or which way the money goes: every transaction already recorded through it cites the code, and the direction is the accounting entry those transactions were posted by. A different direction is a different service."
              as="h2"
            />
            <RegistryForm
              action={reviseServiceAction}
              submit="Revise the service"
              empty={
                serviceChoices.length === 0
                  ? 'There is no service to revise yet. Register one above first.'
                  : undefined
              }
              fields={[
                {
                  kind: 'select',
                  name: 'transactionTypeId',
                  label: 'Service',
                  required: true,
                  options: serviceChoices,
                  placeholder: 'Choose a service…',
                  wide: true,
                },
                {
                  kind: 'text',
                  name: 'name',
                  label: 'New name',
                  hint: 'Leave blank to keep the current one.',
                },
                {
                  kind: 'select',
                  name: 'requiresMeterNumber',
                  label: 'Ask for a meter number',
                  options: SERVICE_TRI_STATE,
                },
                {
                  kind: 'select',
                  name: 'requiresAccountNumber',
                  label: 'Ask for an account number',
                  options: SERVICE_TRI_STATE,
                },
                {
                  kind: 'select',
                  name: 'requiresCustomerName',
                  label: 'Ask for the customer’s name',
                  options: SERVICE_TRI_STATE,
                },
                {
                  kind: 'text',
                  name: 'reason',
                  label: 'Because',
                  hint: 'Optional. Recorded in the audit trail.',
                },
              ]}
            />
          </Card>

          <Card>
            <CardHeader
              title="Rename a provider"
              description="What the screens, the reports and the exports call this partner. Not its code: every transaction already recorded resolves the partner by that, so the code is immutable and the name is free to change. A partner that rebranded, or was registered with a typo, is renamed here and nothing posted moves."
              as="h2"
            />
            <RegistryForm
              action={renameAgencyProviderAction}
              submit="Rename provider"
              empty={
                serviceProviderChoices.length === 0
                  ? 'There is no provider to rename yet.'
                  : undefined
              }
              fields={[
                {
                  kind: 'select',
                  name: 'providerId',
                  label: 'Provider to rename',
                  required: true,
                  options: serviceProviderChoices,
                  placeholder: 'Choose a provider…',
                  wide: true,
                },
                {
                  kind: 'text',
                  name: 'name',
                  label: 'New name',
                  required: true,
                  hint: 'What the staff should see from now on. At most 120 characters.',
                },
                {
                  kind: 'text',
                  name: 'reason',
                  label: 'Because',
                  hint: 'Optional, and kept with both the old name and the new one, so a report from last quarter can still be traced to this partner.',
                },
              ]}
            />
          </Card>

          <Card>
            <CardHeader
              title="Retire a service, or bring one back"
              description="A retired service takes no new transactions — the database refuses them, not only this screen — and every transaction already recorded through it keeps its place in the reports. A reversal of one of those is still allowed: retiring stops new business, it does not trap a mistake."
              as="h2"
            />
            <RegistryForm
              action={setServiceActiveAction}
              submit="Apply"
              empty={
                serviceChoices.length === 0
                  ? 'There is no service to retire yet.'
                  : undefined
              }
              fields={[
                {
                  kind: 'select',
                  name: 'transactionTypeId',
                  label: 'Service',
                  required: true,
                  options: serviceChoices,
                  placeholder: 'Choose a service…',
                  wide: true,
                },
                {
                  kind: 'select',
                  name: 'isActive',
                  label: 'What to do',
                  required: true,
                  options: [
                    { value: 'false', label: 'Retire it' },
                    { value: 'true', label: 'Bring it back' },
                  ],
                  placeholder: 'Choose…',
                },
                {
                  kind: 'text',
                  name: 'reason',
                  label: 'Because',
                  required: true,
                  hint: 'Required. Taking a service out of use is a decision the audit trail records.',
                },
              ]}
            />
          </Card>
        </>
      ) : null}

      {/*
        The Owner's, and not the Manager's. Decision D4 widened who may propose
        a provider; where a provider's money sits is an accounting
        classification that decides what gets posted next, and
        `set_agency_provider_float_model()` still requires `agency:providers`.
        A form rendered for somebody the database will refuse is the defect
        Phase 1 found eighteen times over, so it is not rendered.
      */}
      {contextCan(context, 'agency:providers') ? (
        <Card>
          <CardHeader
            title="Correct a provisional provider's money model"
            description="Whether the provider advances electronic float, or the company holds the customer's cash and owes it onward."
          />

          <Alert tone="warning" className="mb-3">
            <p>
              <strong>This is a configuration correction, not a financial one.</strong> No
              posted entry is altered, and the change is refused for any provider that
              holds float, owes anything on its payable, or has a posted or in-flight
              transaction. What it governs is what gets posted next.
            </p>
            <p className="mt-2">
              The commercial detail each bank still owes us is separate and is not settled
              by this control: the float facility&rsquo;s limit and terms, the commission
              rate per transaction type, when commission is paid, and which bank account
              the float is drawn against. A provider stays provisional until those are
              confirmed and approved, and a provisional provider cannot be posted against.
            </p>
          </Alert>

          {/*
          A failed liability read is not a reason to withhold the panel. Moving a
          provider *to* `cash_payable` needs a liability account named and would
          have nothing to offer; moving one to `provider_float` — the direction
          the Owner's decision 1 is actually about — needs no account at all.
        */}
          <FloatModelCorrectionForm
            providers={moduleProviders}
            liabilities={liabilities.ok ? liabilities.rows : []}
          />
        </Card>
      ) : null}
    </div>
  );
}

/*
 * The register layout.
 *
 * `RegisterPage` recomposes what this page returns into the shape every
 * register in the application now shares — banner, page-scoped counts, then
 * one panel holding the actions, the filters, the table, the count and the
 * pagination. It is applied here, around the page's own output, rather than
 * inside the return above: the page keeps deciding what it shows, who may see
 * it and what it queries, and this decides only how those parts are arranged.
 */
export default async function AgencyProvidersPageRegister(
  props: Parameters<typeof AgencyProvidersPage>[0],
) {
  return <RegisterPage>{await AgencyProvidersPage(props)}</RegisterPage>;
}

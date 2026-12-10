import { Landmark, SmartphoneNfc } from 'lucide-react';

import {
  AgentLineRegistrationForm,
  AgentLineSuspension,
  AgentLineUpdateForm,
  CommissionSourceForm,
  ServiceLimitForm,
} from '@/components/agency/agent-line-forms';
import { RegisterPage } from '@/components/ui/register-page';
import { AgencyReadError } from '@/components/agency/read-failure';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Money } from '@/components/ui/money';
import { PageHeader } from '@/components/ui/page-header';
import { ROUTES } from '@/config/app';
import { guardPermission } from '@/lib/auth/guard';
import {
  getAgencyAgentLineObligations,
  getAgencyLineCommission,
  getAgencyProviders,
  getAgencyServiceTypes,
  getCategoriesForModule,
} from '@/lib/data/agency';
import { getBranchOptions } from '@/lib/data/products';
import {
  AGENCY_MODULE_META,
  isAgencyModule,
  readAgencyModule,
} from '@/lib/agency/modules';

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
        ? 'Agent accounts & lines'
        : agencyModule === 'mobile_money'
          ? 'Agent lines'
          : 'Bank agent accounts',
  };
}

/**
 * Administering a module's agent accounts.
 *
 * ## Why one screen opens a bank agent account and a Mobile Money line
 *
 * Because they are one row. `agency_provider_float_accounts` holds both, with
 * the same float ledger account, the same commission position and the same
 * close-time obligation check behind each, and `register_agency_agent_line()`
 * is the only function that creates either. §6.1 gives each module its own
 * registration entry, so this screen reads `?module=` and shows that module's
 * providers, that module's accounts, and that module's words for them.
 *
 * That is defect F14. "Register an agent account" was offered under Agent
 * Banking and pointed here, at a screen headed Mobile Money whose provider
 * list offered the networks — so the entry was unusable for what it named,
 * and an officer who tried it would have opened a Mobile Money line from the
 * banking module.
 *
 * Unscoped, it shows everything, as it did before this phase.
 *
 * ## Why this is a card per line rather than a table
 *
 * Every control here is destructive or commercial — suspending a line,
 * closing it for good, setting a ceiling — and each needs a typed reason
 * beside it. A table of buttons invites the wrong row being clicked; a card
 * states which line it is about above the controls that act on it.
 *
 * ## Why closing is offered only when the database would allow it
 *
 * `agency_agent_line_obligations()` is the same function the close refuses
 * on, so the list shown is what would actually block it rather than a
 * second opinion computed here. When that read fails the button is withheld
 * and the screen says the check could not be made — not that the line is
 * clear, which is the failure mode this project has hunted since Phase 19.
 */
async function AgencyAgentLinesPage({
  searchParams,
}: {
  readonly searchParams: Promise<ParamRecord>;
}) {
  await guardPermission(ROUTES.agencyLines, 'agency:providers');

  const agencyModule = readAgencyModule(await searchParams);
  const meta = agencyModule === null ? null : AGENCY_MODULE_META[agencyModule];
  const categories = await getCategoriesForModule(agencyModule);
  const inModule = (category: string): boolean =>
    categories === null || categories.includes(category);

  // What this module calls the thing being opened, and what the screen is
  // called when no module asked. "Agent account or line" is deliberately both
  // words: an unscoped visit lists both kinds, and naming one of them would
  // be wrong about half the rows on the screen.
  const accountWord = meta === null ? 'agent account or line' : meta.accountWord;
  const openLabel = meta === null ? 'Open an agent account or line' : meta.openLabel;
  const moduleLabel = meta === null ? 'agency' : meta.label;

  const [lines, providers, services, branches] = await Promise.all([
    getAgencyLineCommission(categories === null ? undefined : { categories }),
    getAgencyProviders(),
    getAgencyServiceTypes(),
    getBranchOptions(),
  ]);

  // The obligations are read per line, through the same function the close
  // refuses on. Only open lines need it: a closed one has nothing left to
  // check.
  const obligations = new Map<string, readonly string[] | null>();
  if (lines.ok) {
    const open = lines.rows.filter((l) => l.lineStatus !== 'closed');
    const results = await Promise.all(
      open.map(async (l) => {
        const read = await getAgencyAgentLineObligations(l.floatAccountId);
        return [l.floatAccountId, read.ok ? read.row : null] as const;
      }),
    );
    for (const [id, value] of results) obligations.set(id, value);
  }

  // Only this module's providers may be offered. The RPC would accept any of
  // them — one function opens both kinds — so a banking screen listing the
  // networks is an invitation to open the wrong thing, which is the half of
  // F14 that would have gone unnoticed.
  const moduleProviders = providers.ok
    ? providers.rows.filter((p) => inModule(p.category))
    : [];
  const moduleProviderIds = new Set(moduleProviders.map((p) => p.id));

  // What each card on this screen calls the thing it is about — decided by
  // the row's provider's *module*, never by its category's code.
  //
  // That is QA-D1. These two words were chosen by
  // `providerCategory === 'mobile_money'`, which was the same answer only
  // while `mobile_money` was both a module and the single category in it.
  // An Owner who registers a wallet category of their own — §11.21's
  // "previously unknown category assigned to Mobile Money" — would have had
  // its lines called agent accounts on this screen while every other Mobile
  // Money screen called them lines.
  //
  // The module comes off the provider row, which carries its registered
  // category's `agency_module` (see `AgencyProviderRow.agencyModule`). It is
  // read per row rather than from `?module=` because this screen has a third
  // state: no module at all, where it lists both kinds, and the screen's word
  // would then be wrong about half the cards.
  //
  // When the providers read failed the screen already says so, above; the
  // fallback is the module asked for, and failing that the word this screen
  // used before it learned to list both kinds.
  const moduleByProviderId = new Map(
    (providers.ok ? providers.rows : []).map((p) => [p.id, p.agencyModule]),
  );
  const lineWords = (
    providerId: string,
  ): { readonly word: string; readonly cardName: string } => {
    const rowModule = moduleByProviderId.get(providerId) ?? agencyModule;
    const word = isAgencyModule(rowModule)
      ? AGENCY_MODULE_META[rowModule].accountWord
      : 'agent account';
    // "Agent line Kampala till" / "Agent account Kampala till": the module's
    // own noun, with the article this heading does not take.
    return { word, cardName: `Agent ${word === 'line' ? 'line' : 'account'}` };
  };
  const moduleServices = services.ok
    ? services.rows.filter(
        (t) => categories === null || moduleProviderIds.has(t.providerId),
      )
    : [];

  const header = (
    <PageHeader
      eyebrow={moduleLabel === 'agency' ? 'Agency' : moduleLabel}
      icon={agencyModule === 'banking' ? Landmark : SmartphoneNfc}
      title={
        meta === null
          ? 'Agent accounts & lines'
          : agencyModule === 'mobile_money'
            ? 'Agent lines'
            : 'Bank agent accounts'
      }
      description={`Opening ${accountWord === 'line' ? 'a line' : 'an account'}, correcting its identifiers, suspending it, closing it, and the commercial controls behind it.`}
      back={
        meta === null
          ? { href: ROUTES.agency, label: 'Agency Services' }
          : { href: meta.overviewHref, label: meta.label }
      }
    />
  );

  return (
    <div className="min-w-0 space-y-4">
      {header}

      <Alert tone="info">
        Nothing on this screen activates a provider or agrees a rate. A provider goes live
        only once its commission basis and its transaction ceilings have been approved and
        recorded, and that is a separate decision of the Owner&rsquo;s.
      </Alert>

      {providers.ok ? (
        <AgentLineRegistrationForm
          providers={moduleProviders}
          branches={branches}
          moduleLabel={moduleLabel}
          accountWord={accountWord}
          openLabel={openLabel}
        />
      ) : (
        <AgencyReadError failure={providers} />
      )}

      {!lines.ok ? (
        <AgencyReadError failure={lines} />
      ) : lines.rows.length === 0 ? (
        <Alert tone="info">
          No{' '}
          {moduleLabel === 'agency'
            ? 'agent account or line'
            : `${moduleLabel} ${accountWord}`}{' '}
          exists at a branch you can see.
        </Alert>
      ) : (
        <div className="grid min-w-0 gap-3 lg:grid-cols-2">
          {lines.rows.map((l) => (
            // `role="group"` with the line's own name: every control in
            // this card acts on one agent line, and a reason field or a
            // close button found by its label alone would otherwise be
            // ambiguous between the lines on the screen — to a screen
            // reader as much as to a test.
            //
            // The word comes from the row's own module and not from the
            // screen's, because this screen has a third state: no `?module=`
            // at all, where it lists both kinds. Naming those cards from the
            // screen called a Mobile Money line an "agent account" — and
            // quietly renamed the card every existing test and every screen
            // reader addresses it by.
            <Card
              key={l.floatAccountId}
              role="group"
              aria-label={`${lineWords(l.providerId).cardName} ${l.label ?? l.tillName}`}
            >
              <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-sm font-semibold">
                  {l.label ?? l.tillName}
                  <span className="text-text-muted ml-2 text-xs font-normal">
                    {l.providerName} · {l.branchCode}
                  </span>
                </h2>
                <Badge
                  tone={
                    l.lineStatus === 'active'
                      ? 'success'
                      : l.lineStatus === 'suspended'
                        ? 'warning'
                        : 'neutral'
                  }
                >
                  {l.lineStatus}
                </Badge>
              </div>

              <dl className="text-text-muted mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                <dt>Ledger account</dt>
                <dd className="font-mono">{l.ledgerAccountCode}</dd>
                <dt>Float held</dt>
                <dd className="tabular-nums">
                  <Money amount={l.floatBalance} />
                </dd>
                <dt>Commission owed to us</dt>
                <dd className="tabular-nums">
                  <Money amount={l.commissionOutstanding} />
                </dd>
                <dt>Owed back to the provider</dt>
                <dd className="tabular-nums">
                  <Money amount={l.recoveryOwed} />
                </dd>
              </dl>

              {l.lineStatus === 'closed' ? (
                <p className="text-text-muted mt-3 text-xs">
                  Closed. Its history and its ledger account stay; it can never transact
                  again.
                </p>
              ) : (
                <div className="mt-3 min-w-0 space-y-4">
                  <AgentLineUpdateForm line={l} />
                  {/* The word comes from the row, exactly as the card's
                      name does and for the same reason. These controls act
                      on one agent position, so "Suspend this agent account
                      or line" — the screen's word on an unscoped visit — was
                      asking the reader which of the two they were looking
                      at, in a button whose whole job is to be unambiguous.
                      A Mobile Money card says "Suspend this line" again,
                      which is what it said before this screen learned to
                      list both kinds. */}
                  <AgentLineSuspension
                    line={l}
                    obligations={obligations.get(l.floatAccountId) ?? null}
                    accountWord={lineWords(l.providerId).word}
                  />
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      {services.ok ? (
        <ServiceLimitForm services={moduleServices} />
      ) : (
        <AgencyReadError failure={services} />
      )}

      {providers.ok ? <CommissionSourceForm providers={moduleProviders} /> : null}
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
export default async function AgencyAgentLinesPageRegister(
  props: Parameters<typeof AgencyAgentLinesPage>[0],
) {
  return <RegisterPage>{await AgencyAgentLinesPage(props)}</RegisterPage>;
}

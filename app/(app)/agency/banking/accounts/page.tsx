import { Landmark, Smartphone } from 'lucide-react';
import Link from 'next/link';

import { RegisterPage } from '@/components/ui/register-page';
import { AgentAccountTable } from '@/components/agency/agent-accounts';
import { ProviderReadinessBadge } from '@/components/agency/badges';
import { AgencyReadError } from '@/components/agency/read-failure';
import { Card, CardHeader } from '@/components/ui/card';
import { MoneyStat } from '@/components/ui/money';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/states';
import { ROUTES } from '@/config/app';
import { guardPermission } from '@/lib/auth/guard';
import {
  getAgencyAgentAccounts,
  getAgencyCategoryModules,
  getAgencyProvidersByCategory,
} from '@/lib/data/agency';
import { toUgx } from '@/lib/domain/money';
import { isAgencyProviderCategoryCode } from '@/lib/domain/agency';
import {
  AGENCY_MODULE_META,
  categoriesForModule,
  moduleFromParams,
  type AgencyModule,
} from '@/lib/agency/modules';

type SearchParams = Record<string, string | string[] | undefined>;

/**
 * The bank a request asks for, or `null` for all of them.
 *
 * Validated against the database's own code shape and nothing else. A code
 * that is not on the register produces a heading naming it and no rows, which
 * is the honest answer: the filter is a convenience, and what a reader may see
 * is decided by the route's capability and by Row Level Security on the view.
 */
function readProvider(params: SearchParams): string | null {
  const raw = params.provider;
  if (typeof raw !== 'string') return null;
  return /^[A-Z0-9_]{2,32}$/.test(raw) ? raw : null;
}

/**
 * Which register this is, and which categories it covers.
 *
 * ## The two parameters, and why the module wins
 *
 * Before Phase 6 this screen hard-coded `agency_banking`, so the Mobile Money
 * module's own roster link — `?category=mobile_money` — returned the banks.
 * That is the shape of defect F12: a parameter offered by the navigation and
 * ignored by the page. Phase 6 made it read `?category=`.
 *
 * Phase 7 (F16) made a category a row, and that changes which parameter is
 * the right one. A register scoped to one category would show a business that
 * registered a second wallet category only half its lines, and §3 puts every
 * category in exactly one of the two modules precisely so that a module is a
 * complete set. So `?module=` decides, and covers every category assigned to
 * it; `?category=` is honoured only when no module is given, which keeps a
 * bookmark or an exported link made before Phase 7 working and narrow.
 *
 * An unrecognised value falls back to Agent Banking, which is what an
 * unparameterised visit has always shown.
 */
function readCategoryParam(params: SearchParams): string | null {
  const raw = params.category;
  const value = typeof raw === 'string' ? raw : undefined;
  return isAgencyProviderCategoryCode(value) ? value : null;
}

interface RegisterScope {
  readonly agencyModule: AgencyModule;
  readonly categories: readonly string[];
}

async function readScope(params: SearchParams): Promise<RegisterScope> {
  const fromParams = moduleFromParams(params);
  const categoryParam = readCategoryParam(params);
  const registry = await getAgencyCategoryModules();
  const rows = registry.ok ? registry.rows : [];

  if (fromParams !== null) {
    const categories = categoriesForModule(fromParams, rows);
    return {
      agencyModule: fromParams,
      // A module with no configured category reads back as itself rather than
      // as every category: an empty list shows an empty register, which is
      // true, where no list would show the other module's rows.
      categories,
    };
  }

  if (categoryParam !== null) {
    const assigned = rows.find((row) => row.code === categoryParam);
    return {
      agencyModule:
        assigned?.agencyModule === 'mobile_money' ? 'mobile_money' : 'banking',
      categories: [categoryParam],
    };
  }

  return { agencyModule: 'banking', categories: categoriesForModule('banking', rows) };
}

export async function generateMetadata({
  searchParams,
}: {
  readonly searchParams: Promise<SearchParams>;
}): Promise<{ readonly title: string }> {
  const params = await searchParams;
  const code = readProvider(params);
  const scope = await readScope(params);
  const lines = scope.agencyModule === 'mobile_money';
  if (code !== null) return { title: `${code} ${lines ? 'lines' : 'agent accounts'}` };
  return { title: lines ? 'Registered lines' : 'Banks & agent accounts' };
}

/**
 * Every bank and its registered agent accounts, or one bank's.
 *
 * ## Why `?provider=` rather than a route per bank
 *
 * The rail carries a row for each configured bank, and each points here with
 * the bank's code. A route per bank would be a route that has to be created
 * when a bank is registered, which is exactly the restructuring the client's
 * requirements rule out — "support future providers without restructuring
 * application code". This page reads the code, so a bank registered next year
 * has a working page the moment it is on the register.
 *
 * ## Why the accounts table is the same component as Mobile Money's
 *
 * Because a bank agent account and a Mobile Money line are the same row with
 * the same figures behind them. See `AgentAccountTable`.
 */
async function BankAgentAccountsPage({
  searchParams,
}: {
  readonly searchParams: Promise<SearchParams>;
}) {
  await guardPermission(ROUTES.agencyBankingAccounts, 'agency:reports');
  const params = await searchParams;
  const providerCode = readProvider(params);
  const scope = await readScope(params);
  const lines = scope.agencyModule === 'mobile_money';
  const meta = AGENCY_MODULE_META[scope.agencyModule];
  const word = meta.accountWord;

  const [banks, accounts] = await Promise.all([
    getAgencyProvidersByCategory(scope.categories),
    getAgencyAgentAccounts({
      categories: scope.categories,
      ...(providerCode === null ? {} : { providerCode }),
    }),
  ]);

  const bank =
    banks.ok && providerCode !== null
      ? (banks.rows.find((p) => p.code === providerCode) ?? null)
      : null;

  const title =
    providerCode === null
      ? lines
        ? 'Registered lines'
        : 'Banks & agent accounts'
      : (bank?.name ?? `${providerCode} — not on the register`);

  const header = (
    <PageHeader
      eyebrow={meta.label}
      icon={lines ? Smartphone : Landmark}
      title={title}
      description={
        providerCode === null
          ? `Every configured ${lines ? 'network' : 'bank'}, and the ${word}s registered against each.`
          : `The ${word}s registered against this ${lines ? 'network' : 'bank'}, with the float and commission on each.`
      }
      back={{ href: meta.overviewHref, label: meta.label }}
      status={
        bank === null ? undefined : (
          <ProviderReadinessBadge
            isActive={bank.isActive}
            isProvisional={bank.isProvisional}
          />
        )
      }
    />
  );

  if (!accounts.ok) {
    return (
      <div className="min-w-0 space-y-4">
        {header}
        <AgencyReadError failure={accounts} />
      </div>
    );
  }

  const rows = accounts.rows;
  const floatHeld = rows.reduce((sum, r) => sum + r.floatBalance, 0);
  const commissionOwed = rows.reduce((sum, r) => sum + r.commissionOutstanding, 0);
  const commissionToday = rows.reduce((sum, r) => sum + r.commissionToday, 0);
  const pending = rows.reduce((sum, r) => sum + r.transactionsInFlight, 0);

  // A code that is not on the register is a different thing from a bank with
  // no accounts, and the reader needs to be told which they are looking at.
  const unknownBank = providerCode !== null && banks.ok && bank === null;
  const providerWord = lines ? 'network' : 'bank';

  return (
    <div className="min-w-0 space-y-4">
      {header}

      {unknownBank ? (
        <EmptyState
          icon={lines ? Smartphone : Landmark}
          title={`No ${providerWord} is registered under the code ${providerCode}`}
          description={`The code in the address does not match any ${meta.label} provider on the register. It may have been renamed, or the link may be out of date.`}
          action={{
            href: `${ROUTES.agencyBankingAccounts}?module=${scope.agencyModule}`,
            label: lines ? 'All networks & lines' : 'All banks & accounts',
          }}
        />
      ) : (
        <>
          <div className="grid min-w-0 gap-3 sm:grid-cols-3">
            <MoneyStat label="Electronic float held" amount={toUgx(floatHeld)} />
            <MoneyStat label="Commission owed" amount={toUgx(commissionOwed)} />
            {/* The note carries the count rather than a second tile showing
                "UGX 0": a transaction in flight has no value in the book yet,
                because nothing is posted until it is verified. */}
            <MoneyStat
              label="Commission earned today"
              amount={toUgx(commissionToday)}
              note={
                pending === 0
                  ? 'Nothing is waiting for verification'
                  : `${String(pending)} transaction${pending === 1 ? '' : 's'} recorded and not yet posted`
              }
            />
          </div>

          <Card>
            <CardHeader
              title={`Registered ${word}s`}
              description={`Each ${word} holds its own electronic float, its own commission position and its own history.`}
              action={
                <Link
                  href={`${ROUTES.agencyLines}?module=${scope.agencyModule}`}
                  className="text-link text-xs font-semibold hover:underline"
                >
                  {lines ? 'Register a line' : 'Register an account'}
                </Link>
              }
            />
            <AgentAccountTable
              rows={rows}
              agencyModule={scope.agencyModule}
              caption={
                providerCode === null
                  ? `${lines ? 'Mobile Money' : 'Bank'} ${word}s`
                  : `${providerCode} ${word}s`
              }
              showProvider={providerCode === null}
              emptyMessage={
                providerCode === null
                  ? `No ${word} is registered against any ${providerWord} yet.`
                  : `No ${word} is registered against this ${providerWord} yet.`
              }
            />
          </Card>
        </>
      )}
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
export default async function BankAgentAccountsPageRegister(
  props: Parameters<typeof BankAgentAccountsPage>[0],
) {
  return <RegisterPage>{await BankAgentAccountsPage(props)}</RegisterPage>;
}

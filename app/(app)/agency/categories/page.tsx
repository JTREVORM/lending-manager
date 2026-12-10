import { Layers, Landmark, Smartphone } from 'lucide-react';

import { RegisterPage } from '@/components/ui/register-page';
import { CategoryForm, type Choice } from '@/components/agency/category-forms';
import { AgencyReadError } from '@/components/agency/read-failure';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardHeader } from '@/components/ui/card';
import { DataTable, TableCell, TableHead, TableRow } from '@/components/ui/data-table';
import { DateValue } from '@/components/ui/data-value';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyTableRow } from '@/components/ui/states';
import { ROUTES } from '@/config/app';
import {
  registerAgencyProviderCategoryAction,
  reviseAgencyProviderCategoryAction,
  setAgencyProviderCategoryActiveAction,
} from '@/lib/agency/actions';
import { guardPermission } from '@/lib/auth/guard';
import {
  getAgencyCategoryAccountOptions,
  getAgencyProviderCategories,
  getAgencyProviderCategoryRevisions,
} from '@/lib/data/agency';
import { AGENCY_MODULE_META, moduleFromParams } from '@/lib/agency/modules';
import {
  AGENCY_SERVICE_DIRECTION_LABELS,
  AGENCY_SERVICE_DIRECTIONS,
  type AgencyProviderCategoryRow,
} from '@/lib/domain/agency';

type ParamRecord = Readonly<Record<string, string | string[] | undefined>>;

export const metadata = { title: 'Provider categories' };

/** The two modules, named once, on the server. */
const MODULE_CHOICES: readonly Choice[] = [
  { value: 'banking', label: `${AGENCY_MODULE_META.banking.label} — banks and billers` },
  { value: 'mobile_money', label: `${AGENCY_MODULE_META.mobile_money.label} — wallets` },
];

const DIRECTION_CHOICES: readonly Choice[] = AGENCY_SERVICE_DIRECTIONS.map(
  (direction) => ({
    value: direction,
    label: AGENCY_SERVICE_DIRECTION_LABELS[direction],
  }),
);

/** The two money models a category may admit. */
const MONEY_MODELS: readonly Choice[] = [
  {
    value: 'provider_float',
    label: 'Electronic float — the provider advances float to the agent',
  },
  {
    value: 'cash_payable',
    label:
      'Cash, payable — the business holds the customer\u2019s cash and owes it onward',
  },
];

/**
 * A revision form's three answers: yes, no, and leave it alone.
 *
 * A checkbox cannot express the third. An unticked box and an absent field
 * both arrive as "nothing", so a revision form built from checkboxes would
 * turn every field the Owner did not touch into `false` — silently taking the
 * cash-payable model away from a category because the form that renamed it
 * had an unticked box on it.
 */
const TRI_STATE: readonly Choice[] = [
  { value: '', label: 'Leave it as it is' },
  { value: 'true', label: 'Allowed' },
  { value: 'false', label: 'Not allowed' },
];

/** The first of those, reused as the placeholder of every revisable select. */
const LEAVE_IT: readonly Choice[] = [{ value: '', label: 'Leave it as it is' }];

/** What a category admits, in one phrase, for the register's table. */
function modelsPhrase(category: AgencyProviderCategoryRow): string {
  if (category.allowsProviderFloat && category.allowsCashPayable) {
    return 'Electronic float, or the customer’s cash';
  }
  if (category.allowsProviderFloat) return 'Electronic float only';
  if (category.allowsCashPayable) return 'The customer’s cash only';
  // The table's own CHECK forbids neither, so this is unreachable — and said
  // rather than rendered as an empty cell, because an empty cell in a
  // configuration register reads as "nothing is set" when it would mean
  // "something impossible is set".
  return 'Neither — this category admits no provider';
}

/**
 * The provider category register — Phase 7, F16.
 *
 * ## What this screen replaced
 *
 * A seven-value `CHECK` constraint on `agency_service_providers.category`, a
 * `CASE` statement in `agency_category_income_code()`, a second `CASE` in
 * `agency_category_payable_code()`, a `z.enum` in the validation layer and a
 * literal array of seven objects in the provisioning screen. Five copies of
 * one list, and adding a category the business actually uses — insurance
 * premiums, a second wallet, government payments — meant a hand-written
 * migration touching every one of them.
 *
 * The register is now rows. Registering a category is this screen; the
 * refusals that keep it from corrupting the ledger are triggers and a
 * foreign key, not screens.
 *
 * ## What a category decides, which is why this is the Owner's
 *
 * Three things, and none of them is cosmetic:
 *
 *   1. **The income account.** Every shilling of commission earned on every
 *      provider in the category is recognised in the account named here.
 *   2. **The payable.** Where a provider in the category holds the customer's
 *      cash and owes it onward, the debt sits in the account named here.
 *   3. **The module.** Which of the two Agency modules — Agent Banking or
 *      Mobile Money — the providers in it belong to, and therefore whose
 *      counter records their transactions, whose reports carry their figures,
 *      and whether their accounts are called agent accounts or agent lines.
 *
 * That is a chart-of-accounts decision, so this screen guards
 * `agency:providers` and the three functions behind it refuse anybody else.
 * Phase 6's decision D4 let the Manager prepare a *provider*; it said nothing
 * about the classifications providers are registered into, and a screen that
 * let the holder of the narrower capability choose income accounts would be
 * that decision widened by accident.
 *
 * ## Why the module is a column and not a rule
 *
 * Phase 6 partitioned the two modules by "Mobile Money is `mobile_money`,
 * Agent Banking is everything else". That is total and disjoint over seven
 * known codes and silently wrong over an eighth: a second wallet category
 * would have been filed under Agent Banking, its lines called agent accounts
 * and its transactions reported in the wrong module — by a rule, with nothing
 * to correct. `agency_module` is `not null` over exactly two values, so every
 * category has an unambiguous module and the partition is a fact rather than
 * a default.
 *
 * ## Why nothing here deletes
 *
 * A `BEFORE DELETE` trigger refuses every delete on the table, and the
 * provider foreign key is `ON DELETE RESTRICT` behind it. Retiring a category
 * is the operation, and it takes nothing away: its providers keep their
 * category, their float, their commission and their transactions, and every
 * historical row stays in every report. What stops is registration.
 */
async function AgencyProviderCategoriesPage({
  searchParams,
}: {
  readonly searchParams: Promise<ParamRecord>;
}) {
  await guardPermission(ROUTES.agencyCategories, 'agency:providers');

  const params = await searchParams;
  // The screen is reached from either module's Configuration list, and the
  // module travels only so the back link returns where the reader came from.
  // The register itself is never narrowed by it: a category's module is the
  // thing being configured here, so hiding the other module's categories
  // would hide exactly the rows an Owner moving one needs to see.
  const agencyModule = moduleFromParams(params);

  const [categories, accounts, history] = await Promise.all([
    getAgencyProviderCategories(),
    getAgencyCategoryAccountOptions(),
    getAgencyProviderCategoryRevisions({ limit: 60 }),
  ]);

  const header = (
    <PageHeader
      eyebrow={agencyModule === null ? 'Agency' : AGENCY_MODULE_META[agencyModule].label}
      icon={Layers}
      title="Provider categories"
      description="The accounting classification every provider is registered into, and the module its transactions are reported under."
      back={
        agencyModule === null
          ? { href: ROUTES.agency, label: 'Agency Services' }
          : {
              href: `${ROUTES.agencyProviders}?module=${agencyModule}`,
              label: AGENCY_MODULE_META[agencyModule].registerLabel,
            }
      }
    />
  );

  // "No category is registered" is a claim about the configuration every
  // commission figure is computed from. It is not something to say because a
  // query failed.
  if (!categories.ok) {
    return (
      <div className="min-w-0 space-y-4">
        {header}
        <AgencyReadError failure={categories} />
      </div>
    );
  }

  const rows = categories.rows;
  const live = rows.filter((category) => category.isActive);

  const choices: readonly Choice[] = rows.map((category) => ({
    value: category.code,
    label: category.isActive
      ? `${category.name} (${category.code})`
      : `${category.name} (${category.code}) — retired`,
  }));

  const accountChoice = (
    options: readonly { readonly code: string; readonly name: string }[],
  ): readonly Choice[] =>
    options.map((account) => ({
      value: account.code,
      label: `${account.code} — ${account.name}`,
    }));

  const incomeAccounts = accounts.ok ? accountChoice(accounts.income) : [];
  const payableAccounts = accounts.ok ? accountChoice(accounts.payable) : [];

  return (
    <div className="min-w-0 space-y-4">
      {header}

      <Alert tone="info">
        A category is not a label. It names the income account every commission earned on
        its providers is recognised in, the liability their customers&rsquo; money is owed
        on, and which of the two Agency modules their transactions belong to. Registering
        one is something you can do yourself. It may only point at accounts that are
        already in the chart of accounts, and that limit is enforced underneath rather
        than only on this screen.
      </Alert>

      <Card>
        <CardHeader
          title="The register"
          description="Every category, live and retired. A retired one takes no new provider and keeps every transaction it ever carried."
          as="h2"
        />
        <div className="mt-2 min-w-0">
          <DataTable caption="Agency provider categories">
            <thead>
              <tr>
                <TableHead width="ref">Code</TableHead>
                <TableHead width="name">Category</TableHead>
                <TableHead width="name">Reported under</TableHead>
                <TableHead width="name">Commission account</TableHead>
                <TableHead width="name">Payable account</TableHead>
                <TableHead width="prose">Money models</TableHead>
                <TableHead width="prose">Directions</TableHead>
                <TableHead align="numeric" width="ref">
                  Providers
                </TableHead>
                <TableHead width="status">State</TableHead>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <EmptyTableRow colSpan={9}>
                  No provider category is registered. Register one below; no provider can
                  be registered until one exists.
                </EmptyTableRow>
              ) : (
                rows.map((category) => (
                  <TableRow key={category.id}>
                    <TableCell header>
                      <span className="font-mono text-xs">{category.code}</span>
                    </TableCell>
                    <TableCell wrap="wrap">
                      {category.name}
                      {category.description === null ? null : (
                        <span className="text-text-muted mt-0.5 block text-[10px]">
                          {category.description}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      <span className="inline-flex items-center gap-1.5">
                        {category.agencyModule === 'mobile_money' ? (
                          <Smartphone aria-hidden className="size-3.5 shrink-0" />
                        ) : (
                          <Landmark aria-hidden className="size-3.5 shrink-0" />
                        )}
                        {category.agencyModule === 'mobile_money'
                          ? AGENCY_MODULE_META.mobile_money.label
                          : AGENCY_MODULE_META.banking.label}
                      </span>
                    </TableCell>
                    <TableCell>
                      <span className="font-mono text-xs">
                        {category.incomeAccountCode}
                      </span>
                      <span className="text-text-muted mt-0.5 block text-[10px]">
                        {category.incomeAccountName ?? 'Account not found'}
                      </span>
                    </TableCell>
                    <TableCell>
                      <span className="font-mono text-xs">
                        {category.payableAccountCode}
                      </span>
                      <span className="text-text-muted mt-0.5 block text-[10px]">
                        {category.payableAccountName ?? 'Account not found'}
                      </span>
                    </TableCell>
                    <TableCell wrap="wrap">{modelsPhrase(category)}</TableCell>
                    <TableCell wrap="wrap">
                      {category.allowedDirections.length === 0
                        ? '—'
                        : category.allowedDirections
                            .map((direction) => direction.replace(/_/g, ' '))
                            .join(', ')}
                    </TableCell>
                    <TableCell align="numeric">
                      {category.providerCount === 0 ? (
                        <span className="text-text-muted">None</span>
                      ) : (
                        <span className="tabular-nums">
                          {category.activeProviderCount} of {category.providerCount} live
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge
                        tone={category.isActive ? 'success' : 'neutral'}
                        shape="pill"
                      >
                        {category.isActive ? 'Available' : 'Retired'}
                      </Badge>
                      {category.isSystem ? (
                        <span className="text-text-muted mt-1 block text-[10px]">
                          Predates Phase 7
                        </span>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </tbody>
          </DataTable>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Register a category"
          description="Add a category yourself, at any time. You can only point it at accounts that are already in the business's chart of accounts."
          as="h2"
        />
        {accounts.ok ? null : (
          <div className="mb-3">
            <AgencyReadError failure={accounts} />
          </div>
        )}
        {accounts.ok && (incomeAccounts.length === 0 || payableAccounts.length === 0) ? (
          <Alert
            tone="warning"
            className="mb-3"
            title="The chart of accounts is missing a mapping"
          >
            A category needs an active, postable agency commission income account
            (4500&ndash;4599) and an agency payable (2200&ndash;2299). One of the two has
            none, so a category cannot be registered until the chart of accounts carries
            them.
          </Alert>
        ) : null}
        <CategoryForm
          action={registerAgencyProviderCategoryAction}
          submit="Register the category"
          fields={[
            {
              kind: 'text',
              name: 'code',
              label: 'Code',
              required: true,
              hint: 'Lower-case letters, digits and underscores — insurance, bill_payment. It becomes the identifier every provider and every posted transaction in this category carries, and it can never be changed.',
            },
            {
              kind: 'text',
              name: 'name',
              label: 'Name',
              required: true,
              hint: 'What staff will see. This can be revised later; the code cannot.',
            },
            {
              kind: 'select',
              name: 'agencyModule',
              label: 'Reported under',
              required: true,
              initial: 'banking',
              options: MODULE_CHOICES,
              hint: "Which of the two Agency modules this category's transactions belong to. Not a label: it decides which module's reports, registers and counter the providers in it appear in, and whether their accounts are called agent accounts or agent lines.",
            },
            {
              kind: 'text',
              name: 'description',
              label: 'Description',
              hint: 'Optional. Shown beside the category when a provider is registered.',
            },
            {
              kind: 'select',
              name: 'incomeAccountCode',
              label: 'Commission is recognised in',
              required: true,
              placeholder: 'Choose an income account…',
              options: incomeAccounts,
              hint: 'Every shilling of commission earned on every provider in this category credits this account. Only active, postable agency income accounts are offered.',
            },
            {
              kind: 'select',
              name: 'payableAccountCode',
              label: 'Owed to the provider on',
              required: true,
              placeholder: 'Choose a payable account…',
              options: payableAccounts,
              hint: "Where a provider in this category is owed the customer's money, the debt sits here. Required even for a float-only category, because the mapping has to exist before the first provider does.",
            },
            {
              kind: 'checkboxes',
              name: 'moneyModels',
              legend: 'Where the money may sit',
              options: MONEY_MODELS,
              initial: ['provider_float', 'cash_payable'],
              hint: 'A provider in this category may be registered on the models ticked here, and on no other. Tick both where the business has partners of both kinds.',
            },
            {
              kind: 'checkboxes',
              name: 'allowedDirections',
              legend: 'Transaction directions',
              options: DIRECTION_CHOICES,
              initial: ['payment'],
              hint: 'What a service in this category may be configured to do. A bill-payment category needs payment alone; a banking or wallet category needs deposits and withdrawals.',
            },
            {
              kind: 'text',
              name: 'reason',
              label: 'Because',
              required: true,
              wide: true,
              hint: "Kept on the category's audit history permanently. The one thing only you know.",
            },
          ]}
        />
      </Card>

      <Card>
        <CardHeader
          title="Revise a category"
          description="Its name, its description, its accounts, its module and what it admits. Not its code: every provider and every posted transaction cites that, and a rename would orphan them."
          as="h2"
        />
        <Alert tone="warning" className="mb-3">
          <p>
            <strong>No posted entry is altered by anything on this form.</strong> A
            provider keeps the category code it was registered under, and a journal entry
            keeps the accounts it was posted to. Changing the commission account changes
            where the <em>next</em> commission is recognised.
          </p>
          <p className="mt-2">
            Withdrawing a money model or a direction is refused while a provider or a
            service in the category still uses it, so nothing is left configured against a
            rule its category no longer admits.
          </p>
        </Alert>
        <CategoryForm
          action={reviseAgencyProviderCategoryAction}
          submit="Revise the category"
          empty={
            rows.length === 0
              ? 'There is no category to revise yet. Register one above first.'
              : undefined
          }
          fields={[
            {
              kind: 'select',
              name: 'code',
              label: 'Category',
              required: true,
              wide: true,
              placeholder: 'Choose a category…',
              options: choices,
              hint: "Retired categories are included: a retired one can be corrected, and its history is as much a record as a live one's.",
            },
            {
              kind: 'text',
              name: 'name',
              label: 'New name',
              hint: 'Leave blank to keep it. Renaming changes what staff see and nothing else: every provider and every posted transaction keeps the code it was registered under.',
            },
            {
              kind: 'text',
              name: 'description',
              label: 'New description',
              hint: 'Leave blank to keep it.',
            },
            {
              kind: 'select',
              name: 'agencyModule',
              label: 'Reported under',
              options: [...LEAVE_IT, ...MODULE_CHOICES],
              hint: "Moving a category between modules moves every provider in it, and every one of their transactions, into the other module's reports. The figures do not change; where they are read does.",
            },
            {
              kind: 'select',
              name: 'incomeAccountCode',
              label: 'Commission is recognised in',
              options: [...LEAVE_IT, ...incomeAccounts],
              hint: 'Leave as it is to keep the present account. Changing it moves nothing already posted: entries made before the change stay where they were made.',
            },
            {
              kind: 'select',
              name: 'payableAccountCode',
              label: 'Owed to the provider on',
              options: [...LEAVE_IT, ...payableAccounts],
              hint: 'Leave as it is to keep the present account.',
            },
            {
              kind: 'select',
              name: 'allowsProviderFloat',
              label: 'Electronic float allowed',
              options: TRI_STATE,
              hint: 'Withdrawing a model is refused while a provider in the category is registered on it, so no provider is left on a model its category no longer admits.',
            },
            {
              kind: 'select',
              name: 'allowsCashPayable',
              label: 'Cash, payable allowed',
              options: TRI_STATE,
            },
            {
              kind: 'checkboxes',
              name: 'allowedDirections',
              legend: 'Transaction directions',
              options: DIRECTION_CHOICES,
              hint: 'Tick nothing to leave the present set alone. Ticking any replaces the whole set, and withdrawing a direction is refused while a service in the category uses it.',
            },
            {
              kind: 'text',
              name: 'reason',
              label: 'Because',
              required: true,
              wide: true,
              hint: 'Kept on the audit history with what changed, from what, to what.',
            },
          ]}
        />
      </Card>

      <Card>
        <CardHeader
          title="Retire a category, or bring one back"
          description="Retiring stops registration and nothing else."
          as="h2"
        />
        <p className="text-text-muted mb-3 text-xs">
          A retired category&rsquo;s providers keep their float, their commission and
          their transactions, and every historical figure stays in every report. What a
          retired category cannot do is take a new provider.{' '}
          {live.length === 0
            ? 'No category is available at present, so no provider can be registered until one is reinstated or a new one registered.'
            : live.length === 1
              ? 'One category is available.'
              : `${String(live.length)} categories are available.`}
        </p>
        <CategoryForm
          action={setAgencyProviderCategoryActiveAction}
          submit="Apply"
          empty={
            rows.length === 0
              ? 'There is no category to retire yet. Register one above first.'
              : undefined
          }
          fields={[
            {
              kind: 'select',
              name: 'code',
              label: 'Category',
              required: true,
              placeholder: 'Choose a category…',
              options: choices,
            },
            {
              kind: 'select',
              name: 'isActive',
              label: 'Set it to',
              required: true,
              initial: 'false',
              options: [
                {
                  value: 'false',
                  label: 'Retired — no new provider may be registered',
                },
                { value: 'true', label: 'Available again' },
              ],
            },
            {
              kind: 'text',
              name: 'reason',
              label: 'Because',
              required: true,
              wide: true,
              hint: 'Kept on the audit history. Retiring takes nothing away.',
            },
          ]}
        />
      </Card>

      <Card>
        <CardHeader
          title="Audit history"
          description="Every registration, revision, retirement and reinstatement, with who, when, why and what changed. Append-only: a trigger refuses any update or delete on it."
          as="h2"
        />
        <div className="mt-2 min-w-0">
          {history.ok ? (
            <DataTable caption="Provider category audit history">
              <thead>
                <tr>
                  <TableHead width="ref">When</TableHead>
                  <TableHead width="ref">Category</TableHead>
                  <TableHead width="ref">Rev.</TableHead>
                  <TableHead width="ref">Action</TableHead>
                  <TableHead width="name">By</TableHead>
                  <TableHead width="prose">What changed</TableHead>
                  <TableHead width="prose">Because</TableHead>
                </tr>
              </thead>
              <tbody>
                {history.rows.length === 0 ? (
                  <EmptyTableRow colSpan={7}>
                    No category has been configured yet.
                  </EmptyTableRow>
                ) : (
                  history.rows.map((revision) => (
                    <TableRow key={revision.id}>
                      <TableCell>
                        <DateValue value={revision.changedAt} variant="datetime" />
                      </TableCell>
                      <TableCell header>
                        <span className="font-mono text-xs">{revision.categoryCode}</span>
                      </TableCell>
                      <TableCell>
                        <span className="tabular-nums">{revision.revision}</span>
                      </TableCell>
                      <TableCell>{revision.action}</TableCell>
                      <TableCell wrap="wrap">
                        {revision.changedByName ?? 'Set up when the system was installed'}
                      </TableCell>
                      <TableCell wrap="wrap">
                        {revision.changes.length === 0 ? (
                          <span className="text-text-muted">
                            Nothing — the values were restated
                          </span>
                        ) : (
                          <ul className="space-y-0.5">
                            {revision.changes.map((change) => (
                              <li key={change.field}>
                                <span className="font-medium">{change.field}</span>:{' '}
                                {change.from} → {change.to}
                              </li>
                            ))}
                          </ul>
                        )}
                      </TableCell>
                      <TableCell wrap="wrap">
                        {revision.reason ?? <span className="text-text-muted">—</span>}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </tbody>
            </DataTable>
          ) : (
            <AgencyReadError failure={history} />
          )}
        </div>
      </Card>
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
export default async function AgencyProviderCategoriesPageRegister(
  props: Parameters<typeof AgencyProviderCategoriesPage>[0],
) {
  return <RegisterPage>{await AgencyProviderCategoriesPage(props)}</RegisterPage>;
}

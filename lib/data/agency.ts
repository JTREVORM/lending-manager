import 'server-only';

/**
 * Reading agency banking.
 *
 * Every function reads one of the seven Phase 4C views and never a sum this
 * module performs itself — the Phase 10 rule carried forward. A commission or
 * payable figure on a screen is the database's figure, attributed by **source
 * entity** per provider and per branch, because GL 1310 and the 2200-series
 * accounts are each shared between providers and an account-level total would
 * mix them.
 *
 * All seven views are `security_invoker`, so these reads run as the signed-in
 * person and Row Level Security decides what comes back: the capability, and
 * the branch they may see. A borrower holds no agency capability and so reads
 * nothing at all. Nothing here restates that rule, because two copies of a
 * rule drift.
 */

import { logger } from '@/lib/logger';
import { categoriesForModule, type AgencyModule } from '@/lib/agency/modules';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { toBusinessDate } from '@/lib/domain/datetime';
import { toUgx } from '@/lib/domain/money';
import {
  isAgencyDirection,
  isAgencyFloatSource,
  isAgencyLineStatus,
  isAgencyReconciliationStatus,
  isAgencySettlementStatus,
  isAgencyStatus,
  isAgencyTradeKind,
  isAgencyTradeStatus,
  type AgencyCashCountRow,
  type AgencyCashMovementRow,
  type AgencyCommissionRow,
  type AgencyCommissionMonthRow,
  type AgencyCommissionReconciliationRow,
  type AgencyCommissionSettlementRow,
  type AgencyExceptionRow,
  type AgencyFloatRow,
  type AgencyFloatStatementRow,
  type AgencyFloatTradeRow,
  type AgencyLineCommissionRow,
  type AgencyMoneyLineRow,
  type AgencyMoneyProviderRow,
  type AgencyPayableRow,
  type AgencyPayableSettlementRow,
  type AgencyProviderRow,
  type AgencyReconciliationStatus,
  type AgencyServiceTypeRow,
  type AgencyStatus,
  type AgencyTradeStatus,
  type AgencyTransactionRow,
  type AgencyVarianceRow,
  isAgencyCashBankingStatus,
  isAgencyProviderCategoryCode,
  type AgencyAgentAccountRow,
  type AgencyAgentAccountRegisterRow,
  type AgencyProviderReadinessRow,
  type AgencyCashBankingRow,
  type AgencyCashBankingStatus,
  type AgencyProviderCategory,
  type AgencyProviderCategoryRow,
  type AgencyProviderCategoryRevisionRow,
  type BankAccountOption,
  type BankingStaffOption,
  type AgencyAccountOperatorRow,
  type AgencyCommissionDailyRow,
  type AgencyStaffedAccount,
  type LiabilityAccountOption,
  OperatingBranchOption,
} from '@/lib/domain/agency';

/** A figure that may be absent, as shillings. */
function ugxOrNull(value: unknown): ReturnType<typeof toUgx> | null {
  return typeof value === 'number' ? toUgx(value) : null;
}

function ugx(value: unknown): ReturnType<typeof toUgx> {
  return toUgx(typeof value === 'number' ? value : 0);
}

function num(value: unknown): number {
  return typeof value === 'number' ? value : 0;
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function strOrNull(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

/**
 * Why a failed read is not an empty list.
 *
 * Every reader here used to answer a failure with `[]`, logged and moved on.
 * On a screen that renders a register that reads as "nothing yet", and on a
 * screen that totals a column it reads as "UGX 0" - a figure the business
 * would act on, produced by a query that never ran. "No commission
 * outstanding" and "we could not read the commission" are opposite
 * statements, and the data layer was turning the second into the first.
 *
 * So a read returns an outcome and a screen has to handle both arms. The
 * kinds are the ones a reader can actually tell apart:
 *
 *   `forbidden`    the database refused the caller - PostgREST answers
 *                  42501 or its own 401/403 codes. The route guard and RLS
 *                  normally make this unreachable, which is exactly why it
 *                  is worth naming when it happens.
 *   `unavailable`  anything else: the network, the API, a view that is not
 *                  there, a statement timeout.
 *
 * Note what is *not* a kind. Row Level Security refuses by returning no rows
 * rather than by erroring, so "this officer may not see this branch" and
 * "this branch has nothing" are indistinguishable here by design - that
 * distinction is made before the read, by `guardPermission` on the route.
 * Detecting it afterwards would mean inventing a signal the database does
 * not send.
 */
export interface AgencyReadFailure {
  readonly ok: false;
  readonly kind: 'forbidden' | 'unavailable';
  /** What could not be read, for the sentence a screen shows. */
  readonly what: string;
}

/** Rows, or the reason there are none. */
export type AgencyRows<Row> =
  { readonly ok: true; readonly rows: readonly Row[] } | AgencyReadFailure;

/** One row, nothing, or the reason neither could be determined. */
export type AgencyMaybeRow<Row> =
  { readonly ok: true; readonly row: Row | null } | AgencyReadFailure;

/** PostgREST's ways of saying "not you". */
const FORBIDDEN_CODES = new Set(['42501', 'PGRST301', 'PGRST302', '401', '403']);

function failed(
  what: string,
  error: { readonly message: string; readonly code?: string } | null,
): AgencyReadFailure {
  if (error !== null) logger.warn(`Could not read ${what}.`, { error: error.message });
  const kind =
    error?.code !== undefined && FORBIDDEN_CODES.has(error.code)
      ? 'forbidden'
      : 'unavailable';
  return { ok: false, kind, what };
}

// ---------------------------------------------------------------------------
// 1. Float balances by provider and till
// ---------------------------------------------------------------------------

export async function getAgencyFloatBalances(): Promise<AgencyRows<AgencyFloatRow>> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('agency_float_balances')
    .select('*')
    .order('provider_name')
    .order('till_name');

  if (error !== null || data === null)
    return failed('the float and till balances', error);

  return {
    ok: true,
    rows: data.map((r) => ({
      floatAccountId: str(r.float_account_id),
      providerId: str(r.provider_id),
      providerCode: str(r.provider_code),
      providerName: str(r.provider_name),
      branchId: str(r.branch_id),
      branchCode: str(r.branch_code),
      tillName: str(r.till_name),
      tillIsActive: r.till_is_active === true,
      ledgerAccountCode: str(r.ledger_account_code),
      balance: ugx(r.balance),
      providerIsActive: r.provider_is_active === true,
      providerIsProvisional: r.provider_is_provisional === true,
    })),
  };
}

// ---------------------------------------------------------------------------
// 2. Transaction history
// ---------------------------------------------------------------------------

export async function getAgencyTransactions(options?: {
  readonly statuses?: readonly AgencyStatus[];
  readonly providerId?: string;
  /**
   * The provider's own code, which is what a URL carries.
   *
   * Beside `providerId` rather than replacing it: the id is what a page that
   * already holds a provider row filters by, and the code is what
   * `?provider=MTN_MOMO` gives a page that holds nothing yet. Resolving the
   * code to an id here would be a second read for an equality the view can
   * already do, because `provider_code` is one of its columns.
   */
  readonly providerCode?: string;
  /** Agent Banking or Mobile Money, as a filter rather than a second query. */
  readonly categories?: readonly AgencyProviderCategory[];
  readonly floatAccountId?: string;
  readonly branchId?: string;
  readonly from?: string;
  readonly to?: string;
  readonly limit?: number;
}): Promise<AgencyRows<AgencyTransactionRow>> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from('agency_transaction_history')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(options?.limit ?? 50);

  if (options?.statuses !== undefined && options.statuses.length > 0) {
    query = query.in('status', [...options.statuses]);
  }
  if (options?.providerId !== undefined) {
    query = query.eq('provider_id', options.providerId);
  }
  if (options?.providerCode !== undefined) {
    query = query.eq('provider_code', options.providerCode);
  }
  if (options?.categories !== undefined) {
    query = query.in('provider_category', [...options.categories]);
  }
  if (options?.floatAccountId !== undefined) {
    query = query.eq('float_account_id', options.floatAccountId);
  }
  if (options?.branchId !== undefined) {
    query = query.eq('branch_id', options.branchId);
  }
  if (options?.from !== undefined) {
    query = query.gte('transaction_date', options.from);
  }
  if (options?.to !== undefined) {
    query = query.lte('transaction_date', options.to);
  }

  const { data, error } = await query;
  if (error !== null || data === null) return failed('the transaction register', error);

  return { ok: true, rows: data.map(mapTransaction) };
}

/**
 * One transaction, nothing, or the reason neither could be determined.
 *
 * The three are different answers and the screen shows three different
 * things. `null` means the row is not there or not this officer's to see -
 * deliberately indistinguishable, which is why the page answers both with
 * "not found". A failure is neither, and a page that treated it as "not
 * found" would tell an officer their transaction does not exist because a
 * query timed out.
 */
export async function getAgencyTransaction(
  id: string,
): Promise<AgencyMaybeRow<AgencyTransactionRow>> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('agency_transaction_history')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (error !== null) return failed('this transaction', error);
  return { ok: true, row: data === null ? null : mapTransaction(data) };
}

/**
 * A counter, or nothing.
 *
 * Nothing rather than zero or NaN: a screen that could not read the revision
 * must offer no Verify button at all, and a silent default would hand the
 * weaker no-revision path to every caller.
 */
function intOrNull(v: unknown): number | null {
  if (typeof v === 'number') return Number.isSafeInteger(v) ? v : null;
  if (typeof v === 'string' && /^[0-9]+$/.test(v.trim())) return Number(v.trim());
  return null;
}

function mapTransaction(r: Record<string, unknown>): AgencyTransactionRow {
  return {
    id: str(r.id),
    branchId: str(r.branch_id),
    branchCode: str(r.branch_code),
    providerId: str(r.provider_id),
    providerCode: str(r.provider_code),
    providerName: str(r.provider_name),
    typeCode: str(r.type_code),
    typeName: str(r.type_name),
    direction: isAgencyDirection(r.direction) ? r.direction : null,
    transactionDate: toBusinessDate(str(r.transaction_date)),
    status: isAgencyStatus(r.status) ? r.status : 'draft',
    principalAmount: ugx(r.principal_amount),
    customerFee: ugx(r.customer_fee),
    commissionAmount: ugxOrNull(r.commission_amount),
    commissionComputed: ugxOrNull(r.commission_computed),
    commissionSupplied: ugxOrNull(r.commission_supplied),
    commissionExceptionReason: strOrNull(r.commission_exception_reason),
    customerIdentifier: strOrNull(r.customer_identifier),
    providerReference: strOrNull(r.provider_reference),
    journalEntryId: strOrNull(r.journal_entry_id),
    reversalEntryId: strOrNull(r.reversal_entry_id),
    submittedBy: strOrNull(r.submitted_by),
    verifiedBy: strOrNull(r.verified_by),
    revision: intOrNull(r.revision),
    providerCategory: isAgencyProviderCategoryCode(r.provider_category)
      ? r.provider_category
      : null,
    branchName: strOrNull(r.branch_name),
    submittedByName: strOrNull(r.submitted_by_name),
    verifiedByName: strOrNull(r.verified_by_name),
    floatAccountId: strOrNull(r.float_account_id),
    agentCode: strOrNull(r.agent_code),
  };
}

// ---------------------------------------------------------------------------
// 3. Commission earned, received and outstanding
// ---------------------------------------------------------------------------

/**
 * Narrow a provider-scoped report read to one module's categories.
 *
 * Phase 6 §6 and §9 make the separation a hard rule in both directions, and
 * `20261204150000` put `provider_category` on the six views behind the
 * reporting hub so that the rule is a predicate the database applies rather
 * than a filter applied to rows already cut short by a `limit`. Filtering
 * after the limit would have been the subtler bug: an Agent Banking report
 * would have shown fewer rows than exist, with nothing saying so.
 */
export async function getAgencyCommission(options?: {
  readonly categories?: readonly AgencyProviderCategory[];
}): Promise<AgencyRows<AgencyCommissionRow>> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from('agency_commission_summary')
    .select('*')
    .order('provider_name');

  if (options?.categories !== undefined) {
    query = query.in('provider_category', [...options.categories]);
  }

  const { data, error } = await query;
  if (error !== null || data === null) return failed('the commission position', error);

  return {
    ok: true,
    rows: data.map((r) => ({
      providerId: str(r.provider_id),
      providerCode: str(r.provider_code),
      providerName: str(r.provider_name),
      branchId: str(r.branch_id),
      branchCode: str(r.branch_code),
      earned: ugx(r.commission_earned),
      received: ugx(r.commission_received),
      returned: ugx(r.commission_returned),
      outstanding: ugx(r.commission_outstanding),
    })),
  };
}

// ---------------------------------------------------------------------------
// 4. Provider payables and remittances
// ---------------------------------------------------------------------------

export async function getAgencyPayables(options?: {
  readonly categories?: readonly AgencyProviderCategory[];
}): Promise<AgencyRows<AgencyPayableRow>> {
  const supabase = await createSupabaseServerClient();
  let query = supabase.from('agency_payable_summary').select('*').order('provider_name');

  if (options?.categories !== undefined) {
    query = query.in('provider_category', [...options.categories]);
  }

  const { data, error } = await query;
  if (error !== null || data === null) return failed('what is owed to providers', error);

  return {
    ok: true,
    rows: data.map((r) => ({
      providerId: str(r.provider_id),
      providerCode: str(r.provider_code),
      providerName: str(r.provider_name),
      branchId: str(r.branch_id),
      branchCode: str(r.branch_code),
      collected: ugx(r.collected_on_behalf),
      remitted: ugx(r.remitted),
      remittanceReversed: ugx(r.remittance_reversed),
      outstanding: ugx(r.payable_outstanding),
    })),
  };
}

// ---------------------------------------------------------------------------
// 5. Cash and float variances
// ---------------------------------------------------------------------------

export async function getAgencyVariances(options?: {
  readonly kind?: 'cash' | 'float';
  readonly status?: 'open' | 'reconciled';
  readonly limit?: number;
  readonly categories?: readonly AgencyProviderCategory[];
}): Promise<AgencyRows<AgencyVarianceRow>> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from('agency_variance_report')
    .select('*')
    .order('reconciliation_date', { ascending: false })
    .limit(options?.limit ?? 50);

  if (options?.kind !== undefined) query = query.eq('reconciliation_kind', options.kind);
  if (options?.status !== undefined) query = query.eq('status', options.status);
  // A cash count belongs to no provider, so its `provider_category` is null.
  // Dropping those from a module's report would hide every physical cash
  // variance from both modules at once — so the predicate keeps them and
  // excludes only the *other* module's float statements. See the migration's
  // own note on `agency_variance_report`.
  if (options?.categories !== undefined) {
    const list = options.categories.join(',');
    query = query.or(`provider_category.is.null,provider_category.in.(${list})`);
  }

  const { data, error } = await query;
  if (error !== null || data === null)
    return failed('the reconciliation variances', error);

  return {
    ok: true,
    rows: data.map((r) => ({
      kind: r.reconciliation_kind === 'float' ? 'float' : 'cash',
      id: str(r.id),
      branchId: str(r.branch_id),
      branchCode: str(r.branch_code),
      providerName: strOrNull(r.provider_name),
      reconciliationDate: toBusinessDate(str(r.reconciliation_date)),
      systemClosingBalance: ugx(r.system_closing_balance),
      countedOrStatement: ugx(r.counted_or_statement_balance),
      variance: num(r.variance),
      varianceMeans: str(r.variance_means),
      varianceWrittenOff: num(r.variance_written_off),
      status: r.status === 'reconciled' ? 'reconciled' : 'open',
      createdBy: strOrNull(r.created_by),
      reconciledBy: strOrNull(r.reconciled_by),
      statementRef: strOrNull(r.provider_statement_ref),
    })),
  };
}

// ---------------------------------------------------------------------------
// 6. Daily agency cash movement
// ---------------------------------------------------------------------------

export async function getAgencyCashMovement(options?: {
  readonly limit?: number;
}): Promise<AgencyRows<AgencyCashMovementRow>> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('agency_daily_cash_movement')
    .select('*')
    .order('entry_date', { ascending: false })
    .limit(options?.limit ?? 60);

  if (error !== null || data === null) return failed("the day's cash movement", error);

  return {
    ok: true,
    rows: data.map((r) => ({
      branchId: str(r.branch_id),
      branchCode: str(r.branch_code),
      entryDate: toBusinessDate(str(r.entry_date)),
      cashAccountCode: str(r.cash_account_code),
      sourceType: str(r.source_type),
      cashIn: ugx(r.cash_in),
      cashOut: ugx(r.cash_out),
      netMovement: num(r.net_movement),
    })),
  };
}

// ---------------------------------------------------------------------------
// 7. End-of-day exceptions
// ---------------------------------------------------------------------------

export async function getAgencyExceptions(): Promise<AgencyRows<AgencyExceptionRow>> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('agency_end_of_day_exceptions')
    .select('*')
    .order('exception_kind');

  if (error !== null || data === null) return failed('the outstanding exceptions', error);

  return {
    ok: true,
    rows: data.map((r) => ({
      kind: str(r.exception_kind),
      branchId: str(r.branch_id),
      asOfDate: r.as_of_date === null ? null : toBusinessDate(str(r.as_of_date)),
      subjectId: str(r.subject_id),
      providerName: strOrNull(r.provider_name),
      amount: num(r.amount),
      detail: str(r.detail),
    })),
  };
}

// ---------------------------------------------------------------------------
// Configuration: providers and the services they offer
// ---------------------------------------------------------------------------

/**
 * The columns every `AgencyProviderRow` is built from.
 *
 * Phase 7, QA-D1. The embedded `agency_provider_categories(agency_module)` is
 * why this is one constant rather than a string in each reader: two readers
 * returned the same row type from two select lists, and when the module was
 * added to one of them the other kept answering the pre-F16 question. The
 * embedding travels over `agency_providers_category_registered`, the one
 * foreign key between these two tables, so it is unambiguous.
 */
const PROVIDER_SELECT =
  'id, code, name, category, float_model, commission_model, commission_rate_bps, commission_fixed, is_active, is_provisional, agency_provider_categories(agency_module)';

/** One provider row, from `PROVIDER_SELECT`. */
function mapProviderRow(r: Record<string, unknown>): AgencyProviderRow {
  const registered = r.agency_provider_categories as { agency_module?: unknown } | null;

  return {
    id: str(r.id),
    code: str(r.code),
    name: str(r.name),
    category: str(r.category),
    // Never guessed. A category whose row could not be read has no module,
    // and the screens say so rather than assuming one.
    agencyModule:
      typeof registered?.agency_module === 'string' ? registered.agency_module : null,
    floatModel: r.float_model === 'cash_payable' ? 'cash_payable' : 'provider_float',
    commissionModel: r.commission_model === 'immediate' ? 'immediate' : 'deferred',
    commissionRateBps: intOrNull(r.commission_rate_bps),
    commissionFixed: ugxOrNull(r.commission_fixed),
    isActive: r.is_active === true,
    isProvisional: r.is_provisional === true,
  };
}

export async function getAgencyProviders(): Promise<AgencyRows<AgencyProviderRow>> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('agency_service_providers')
    .select(PROVIDER_SELECT)
    .order('name');

  if (error !== null || data === null) return failed('the registered providers', error);

  return { ok: true, rows: data.map(mapProviderRow) };
}

/**
 * The provider categories, as rows.
 *
 * Phase 7, F16. This is what replaced the seven-value list that used to live
 * in `lib/domain/agency.ts`. Every screen that needs to know what categories
 * exist, which module one belongs to, or what a category is called reads it
 * from here — so registering a category makes it appear everywhere at once,
 * which is the whole requirement.
 *
 * `providerCount` is counted in the database rather than by a second read, so
 * the Owner's screen can say "3 providers" beside a category it is offering to
 * retire without a query per row.
 */
export async function getAgencyProviderCategories(options?: {
  readonly activeOnly?: boolean;
  readonly agencyModule?: string;
}): Promise<AgencyRows<AgencyProviderCategoryRow>> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from('agency_provider_category_register')
    .select(
      'id, code, name, description, agency_module, income_account_code, income_account_name, payable_account_code, payable_account_name, allows_provider_float, allows_cash_payable, allowed_directions, is_active, is_system, sort_order, provider_count, active_provider_count',
    )
    .order('sort_order')
    .order('name');

  if (options?.activeOnly === true) query = query.eq('is_active', true);
  if (options?.agencyModule !== undefined) {
    query = query.eq('agency_module', options.agencyModule);
  }

  const { data, error } = await query;

  if (error !== null || data === null) {
    return failed('the provider categories', error);
  }

  return {
    ok: true,
    rows: data.map((r) => ({
      id: str(r.id),
      code: str(r.code),
      name: str(r.name),
      description: strOrNull(r.description),
      agencyModule: str(r.agency_module),
      incomeAccountCode: str(r.income_account_code),
      incomeAccountName: strOrNull(r.income_account_name),
      payableAccountCode: str(r.payable_account_code),
      payableAccountName: strOrNull(r.payable_account_name),
      allowsProviderFloat: r.allows_provider_float === true,
      allowsCashPayable: r.allows_cash_payable === true,
      allowedDirections: Array.isArray(r.allowed_directions)
        ? r.allowed_directions.map((value) => String(value))
        : [],
      isActive: r.is_active === true,
      isSystem: r.is_system === true,
      sortOrder: num(r.sort_order),
      providerCount: num(r.provider_count),
      activeProviderCount: num(r.active_provider_count),
    })),
  };
}

/**
 * The accounts a provider category may be mapped to.
 *
 * Two lists, from one query, filtered to exactly what
 * `agency_provider_category_accounts_guard()` accepts — active, postable, of
 * the right type, and carrying no cash kind — intersected with the code
 * ranges the column's own `CHECK` allows: 45xx for the commission income and
 * 22xx for the payable.
 *
 * ## Why the filter is written here as well as in the trigger
 *
 * §5 of the authorization: "Do not allow arbitrary journal formulas or
 * unrestricted account mappings that could corrupt the ledger." The trigger
 * is the control and refuses anything else whatever this function offers. But
 * a dropdown listing every ledger account would be a dropdown where the
 * Owner's most likely mistake — 1010 Branch cash, which *is* postable — looks
 * like a valid answer, and a refusal after the fact teaches less than an
 * option that was never there. The cash-kind exclusion is the one that
 * matters: an agency commission credited to a till would move a cash figure
 * that no cash count could ever reconcile.
 *
 * If the guard ever takes a fourth condition this list goes on offering a
 * choice that is then refused, which is the drift worth naming here rather
 * than discovering in a browser.
 */
export async function getAgencyCategoryAccountOptions(): Promise<
  | {
      readonly ok: true;
      readonly income: readonly LiabilityAccountOption[];
      readonly payable: readonly LiabilityAccountOption[];
    }
  | AgencyReadFailure
> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('ledger_accounts')
    .select('id, code, name, branch_id, account_type, cash_kind')
    .in('account_type', ['income', 'liability'])
    .eq('is_postable', true)
    .eq('status', 'active')
    .is('cash_kind', null)
    .order('code', { ascending: true });

  if (error !== null || data === null) {
    return failed('the accounts a category may post through', error);
  }

  const income: LiabilityAccountOption[] = [];
  const payable: LiabilityAccountOption[] = [];

  for (const r of data) {
    const code = str(r.code);
    const option: LiabilityAccountOption = {
      id: str(r.id),
      code,
      name: str(r.name),
      branchId: strOrNull(r.branch_id),
    };
    if (r.account_type === 'income' && /^45[0-9]{2}$/.test(code)) income.push(option);
    if (r.account_type === 'liability' && /^22[0-9]{2}$/.test(code)) payable.push(option);
  }

  return { ok: true, income, payable };
}

/**
 * Which module each category belongs to, as the pure functions want it.
 *
 * `categoriesForModule` and `categoriesForScope` used to answer from a
 * compiled-in list. They now take this, so they stay pure — a URL is parsed
 * without touching the database — while the answer comes from the registry.
 */
export async function getAgencyCategoryModules(): Promise<
  AgencyRows<{ readonly code: string; readonly agencyModule: string }>
> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('agency_provider_categories')
    .select('code, agency_module')
    .order('sort_order');

  if (error !== null || data === null) {
    return failed('the provider categories', error);
  }

  return {
    ok: true,
    rows: data.map((r) => ({
      code: str(r.code),
      agencyModule: str(r.agency_module),
    })),
  };
}

/**
 * What each configured category is called, for a label on a screen.
 *
 * Phase 7. This replaced `AGENCY_CATEGORY_LABELS`, a seven-key record keyed by
 * the union type F16 removed. A map rather than a lookup function because the
 * screens that want it want it once and then read it per row.
 *
 * A code the registry does not hold reads back as itself rather than as
 * "Other services": a category that has just been registered must not be
 * mislabelled, and a code on screen is at least true.
 */
export async function getAgencyCategoryNames(): Promise<ReadonlyMap<string, string>> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('agency_provider_categories')
    .select('code, name');

  if (error !== null || data === null) return new Map();

  return new Map(data.map((r) => [str(r.code), str(r.name)]));
}

/**
 * The category codes in one module, or `null` for a screen outside a module.
 *
 * Phase 7. The five module-scoped screens each need this and nothing else from
 * the registry, so they call this rather than reading the whole of it: it is
 * the one-line replacement for the `categoriesForModule(module)` they called
 * before F16, with the registry read where a read belongs.
 *
 * A failed read returns `null`, which those screens already treat as "do not
 * narrow". That is the safe direction: an unnarrowed list shows the reader
 * more than their module and is visibly wrong, where an empty list would show
 * them nothing and look like a module with no providers in it.
 */
export async function getCategoriesForModule(
  agencyModule: AgencyModule | null,
): Promise<readonly string[] | null> {
  if (agencyModule === null) return null;

  const registry = await getAgencyCategoryModules();
  if (!registry.ok) return null;

  return categoriesForModule(agencyModule, registry.rows);
}

/**
 * The category codes of one module, or the reason they could not be read.
 *
 * Phase 7, QA-D1. `getCategoriesForModule` answers `null` for both "no module
 * was asked for" and "the register could not be read", which is right for a
 * screen that narrows an optional filter and wrong for one whose whole
 * identity is a module. The four Mobile Money money routes are the second
 * kind: on an unreadable register, treating `null` as "no narrowing" would
 * list the banks under a Mobile Money heading and render a bank's agent
 * accounts at a Mobile Money URL. So this distinguishes the two, and the
 * caller shows a read failure instead of guessing.
 *
 * An empty list is a real answer, not a failure: a module the Owner has
 * assigned no category to has nothing on its dashboard.
 */
export async function getModuleCategoryCodes(
  agencyModule: AgencyModule,
): Promise<AgencyRows<AgencyProviderCategory>> {
  const registry = await getAgencyCategoryModules();
  if (!registry.ok) return registry;
  return { ok: true, rows: categoriesForModule(agencyModule, registry.rows) };
}

/** One category's audit history — §3's "Audit history", on the screen. */
export async function getAgencyProviderCategoryRevisions(options?: {
  /** One category's history. Omitted, the whole register's, newest first. */
  readonly categoryCode?: string;
  readonly limit?: number;
}): Promise<AgencyRows<AgencyProviderCategoryRevisionRow>> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from('agency_provider_category_history')
    .select(
      'id, category_code, revision, action, changed_at, changed_by_name, reason, previous_name, new_name, previous_description, new_description, previous_agency_module, new_agency_module, previous_income_account_code, new_income_account_code, previous_payable_account_code, new_payable_account_code, previous_allows_provider_float, new_allows_provider_float, previous_allows_cash_payable, new_allows_cash_payable, previous_allowed_directions, new_allowed_directions, previous_is_active, new_is_active',
    );

  if (options?.categoryCode !== undefined) {
    query = query.eq('category_code', options.categoryCode);
  }

  // Newest first across the register, which for one category is its revisions
  // in reverse order and for all of them is the configuration log. `changed_at`
  // leads because revision numbers are per category: ordering by revision alone
  // would interleave two categories' first changes with each other.
  const { data, error } = await query
    .order('changed_at', { ascending: false })
    .order('revision', { ascending: false })
    .limit(options?.limit ?? 200);

  if (error !== null || data === null) {
    return failed('the category history', error);
  }

  return { ok: true, rows: data.map(mapCategoryRevision) };
}

/** How a revision row is read as a list of what changed. */
const CATEGORY_REVISION_FIELDS: readonly {
  readonly field: string;
  readonly previous: string;
  readonly next: string;
}[] = [
  { field: 'Name', previous: 'previous_name', next: 'new_name' },
  { field: 'Description', previous: 'previous_description', next: 'new_description' },
  { field: 'Module', previous: 'previous_agency_module', next: 'new_agency_module' },
  {
    field: 'Commission account',
    previous: 'previous_income_account_code',
    next: 'new_income_account_code',
  },
  {
    field: 'Payable account',
    previous: 'previous_payable_account_code',
    next: 'new_payable_account_code',
  },
  {
    field: 'Admits electronic float',
    previous: 'previous_allows_provider_float',
    next: 'new_allows_provider_float',
  },
  {
    field: "Admits the customer's cash",
    previous: 'previous_allows_cash_payable',
    next: 'new_allows_cash_payable',
  },
  {
    field: 'Service directions',
    previous: 'previous_allowed_directions',
    next: 'new_allowed_directions',
  },
  { field: 'Offered', previous: 'previous_is_active', next: 'new_is_active' },
];

/**
 * A revision's before or after value, as a sentence fragment.
 *
 * `unknown` in, because a revision row carries text, booleans and arrays in
 * the same shape and the screen shows all three the same way. Anything that is
 * none of those is not a value this history records, so it reads as absent
 * rather than as `[object Object]`.
 */
function revisionValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (Array.isArray(value)) return value.map((entry) => String(entry)).join(', ');
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  return '—';
}

function mapCategoryRevision(
  r: Record<string, unknown>,
): AgencyProviderCategoryRevisionRow {
  const action = str(r.action);

  return {
    id: str(r.id),
    categoryCode: str(r.category_code),
    revision: num(r.revision),
    action:
      action === 'registered' ||
      action === 'revised' ||
      action === 'activated' ||
      action === 'deactivated'
        ? action
        : 'revised',
    changedAt: str(r.changed_at),
    changedByName: strOrNull(r.changed_by_name),
    reason: strOrNull(r.reason),
    // Only the fields that moved. A history that listed every field on every
    // row would bury the one thing the reader came to find.
    changes: CATEGORY_REVISION_FIELDS.filter((entry) => {
      const before = r[entry.previous];
      const after = r[entry.next];
      if (before === undefined && after === undefined) return false;
      return revisionValue(before) !== revisionValue(after);
    }).map((entry) => ({
      field: entry.field,
      from: revisionValue(r[entry.previous]),
      to: revisionValue(r[entry.next]),
    })),
  };
}

export async function getAgencyServiceTypes(options?: {
  readonly providerId?: string;
}): Promise<AgencyRows<AgencyServiceTypeRow>> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from('agency_transaction_types')
    .select(
      'id, provider_id, code, name, direction, max_single_transaction, requires_approval_above, is_active, requires_meter_number, requires_account_number, requires_customer_name, agency_service_providers(name)',
    )
    .order('code');

  if (options?.providerId !== undefined) {
    query = query.eq('provider_id', options.providerId);
  }

  const { data, error } = await query;
  if (error !== null || data === null) return failed('the service types', error);

  return {
    ok: true,
    rows: data.map((r) => {
      const provider = r.agency_service_providers as { name?: unknown } | null;
      return {
        id: str(r.id),
        providerId: str(r.provider_id),
        providerName: str(provider?.name),
        code: str(r.code),
        name: str(r.name),
        direction: isAgencyDirection(r.direction) ? r.direction : 'deposit',
        maxSingleTransaction: ugxOrNull(r.max_single_transaction),
        requiresApprovalAbove: ugxOrNull(r.requires_approval_above),
        isActive: r.is_active === true,
        // §11.9. What the counter asks for is the Owner's configuration,
        // read here rather than decided by the screen.
        requiresMeterNumber: r.requires_meter_number === true,
        requiresAccountNumber: r.requires_account_number === true,
        requiresCustomerName: r.requires_customer_name === true,
      };
    }),
  };
}

// ---------------------------------------------------------------------------
// 8. The four Phase 4D operational registers
//
// What an officer has to act on, rather than what a period totalled: counts
// waiting for a second signature, statements waiting to be certified,
// settlements that may need reversing. Each read is one view and no sum.
// ---------------------------------------------------------------------------

export async function getAgencyCashCounts(options?: {
  readonly statuses?: readonly AgencyReconciliationStatus[];
  readonly limit?: number;
}): Promise<AgencyRows<AgencyCashCountRow>> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from('agency_cash_reconciliation_register')
    .select('*')
    .order('reconciliation_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(options?.limit ?? 50);

  if (options?.statuses !== undefined && options.statuses.length > 0) {
    query = query.in('status', [...options.statuses]);
  }

  const { data, error } = await query;
  if (error !== null || data === null) return failed('the physical cash counts', error);

  return {
    ok: true,
    rows: data.map((r) => ({
      id: str(r.id),
      branchId: str(r.branch_id),
      branchCode: str(r.branch_code),
      cashAccountId: str(r.cash_account_id),
      accountCode: str(r.account_code),
      accountName: str(r.account_name),
      reconciliationDate: toBusinessDate(str(r.reconciliation_date)),
      status: isAgencyReconciliationStatus(r.status) ? r.status : 'open',
      systemClosingBalance: ugx(r.system_closing_balance),
      physicalCount: ugx(r.physical_count),
      variance: ugx(r.variance),
      varianceMeans: str(r.variance_means),
      varianceWrittenOff: ugx(r.variance_written_off),
      varianceJournalEntryId: strOrNull(r.variance_journal_entry_id),
      notes: strOrNull(r.notes),
      createdBy: strOrNull(r.created_by),
      reconciledBy: strOrNull(r.reconciled_by),
      currentSystemBalance: ugx(r.current_system_balance),
      balanceMoved: r.balance_moved === true,
    })),
  };
}

export async function getAgencyFloatStatements(options?: {
  readonly statuses?: readonly AgencyReconciliationStatus[];
  readonly limit?: number;
  readonly categories?: readonly AgencyProviderCategory[];
}): Promise<AgencyRows<AgencyFloatStatementRow>> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from('agency_float_reconciliation_register')
    .select('*')
    .order('reconciliation_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(options?.limit ?? 50);

  if (options?.statuses !== undefined && options.statuses.length > 0) {
    query = query.in('status', [...options.statuses]);
  }

  if (options?.categories !== undefined) {
    query = query.in('provider_category', [...options.categories]);
  }

  const { data, error } = await query;
  if (error !== null || data === null)
    return failed('the provider float statements', error);

  return {
    ok: true,
    rows: data.map((r) => ({
      id: str(r.id),
      floatAccountId: str(r.float_account_id),
      tillName: str(r.till_name),
      accountCode: str(r.account_code),
      accountName: str(r.account_name),
      providerId: strOrNull(r.provider_id),
      providerCode: strOrNull(r.provider_code),
      providerName: strOrNull(r.provider_name),
      branchId: strOrNull(r.branch_id),
      branchCode: strOrNull(r.branch_code),
      reconciliationDate: toBusinessDate(str(r.reconciliation_date)),
      status: isAgencyReconciliationStatus(r.status) ? r.status : 'open',
      systemClosingBalance: ugx(r.system_closing_balance),
      providerStatementBalance: ugx(r.provider_statement_balance),
      providerStatementRef: strOrNull(r.provider_statement_ref),
      variance: ugx(r.variance),
      varianceMeans: str(r.variance_means),
      varianceWrittenOff: ugx(r.variance_written_off),
      varianceJournalEntryId: strOrNull(r.variance_journal_entry_id),
      notes: strOrNull(r.notes),
      createdBy: strOrNull(r.created_by),
      reconciledBy: strOrNull(r.reconciled_by),
      currentSystemBalance: ugx(r.current_system_balance),
      balanceMoved: r.balance_moved === true,
    })),
  };
}

export async function getAgencyCommissionSettlements(options?: {
  readonly limit?: number;
  readonly categories?: readonly AgencyProviderCategory[];
}): Promise<AgencyRows<AgencyCommissionSettlementRow>> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from('agency_commission_settlement_register')
    .select('*')
    .order('settlement_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(options?.limit ?? 50);

  if (options?.categories !== undefined) {
    query = query.in('provider_category', [...options.categories]);
  }

  const { data, error } = await query;

  if (error !== null || data === null) {
    return failed('the commission remittances received', error);
  }

  return {
    ok: true,
    rows: data.map((r) => ({
      id: str(r.id),
      providerId: str(r.provider_id),
      providerCode: str(r.provider_code),
      providerName: str(r.provider_name),
      branchId: str(r.branch_id),
      branchCode: str(r.branch_code),
      settlementDate: toBusinessDate(str(r.settlement_date)),
      settlementAmount: ugx(r.settlement_amount),
      settlementAccountCode: str(r.settlement_account_code),
      settlementAccountName: str(r.settlement_account_name),
      providerStatementRef: strOrNull(r.provider_statement_ref),
      status: isAgencySettlementStatus(r.status) ? r.status : 'posted',
      journalEntryId: strOrNull(r.journal_entry_id),
      reversalEntryId: strOrNull(r.reversal_entry_id),
      reversalReason: strOrNull(r.reversal_reason),
    })),
  };
}

export async function getAgencyPayableSettlements(options?: {
  readonly limit?: number;
  readonly categories?: readonly AgencyProviderCategory[];
}): Promise<AgencyRows<AgencyPayableSettlementRow>> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from('agency_payable_settlement_register')
    .select('*')
    .order('settlement_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(options?.limit ?? 50);

  if (options?.categories !== undefined) {
    query = query.in('provider_category', [...options.categories]);
  }

  const { data, error } = await query;

  if (error !== null || data === null) {
    return failed('the remittances paid to providers', error);
  }

  return {
    ok: true,
    rows: data.map((r) => ({
      id: str(r.id),
      providerId: str(r.provider_id),
      providerCode: str(r.provider_code),
      providerName: str(r.provider_name),
      branchId: str(r.branch_id),
      branchCode: str(r.branch_code),
      settlementDate: toBusinessDate(str(r.settlement_date)),
      settlementAmount: ugx(r.settlement_amount),
      cashAccountCode: str(r.cash_account_code),
      cashAccountName: str(r.cash_account_name),
      providerReceiptRef: strOrNull(r.provider_receipt_ref),
      status: isAgencySettlementStatus(r.status) ? r.status : 'posted',
      journalEntryId: strOrNull(r.journal_entry_id),
      reversalEntryId: strOrNull(r.reversal_entry_id),
      reversalReason: strOrNull(r.reversal_reason),
    })),
  };
}

/**
 * The tills a signed-in officer may actually post against, for a form.
 *
 * A failed read is passed through rather than filtered into an empty list.
 * "No till is available" and "we could not read the tills" look identical on
 * a form - both offer nothing to choose - and only one of them means the
 * officer should wait and try again.
 */
export async function getPostableFloatTills(): Promise<AgencyRows<AgencyFloatRow>> {
  const all = await getAgencyFloatBalances();
  if (!all.ok) return all;
  return {
    ok: true,
    rows: all.rows.filter(
      (f) => f.tillIsActive && f.providerIsActive && !f.providerIsProvisional,
    ),
  };
}

// ---------------------------------------------------------------------------
// Phase 4E — Mobile Money
//
// Six more views, read exactly as the seven before them: `security_invoker`,
// so the signed-in person's capability and branch decide what comes back, and
// never a sum this module performs itself. The per-line commission figures in
// particular come from the same functions the posting refusals use, so a
// screen cannot promise what a refusal would deny.
// ---------------------------------------------------------------------------

function mapLineCommission(r: Record<string, unknown>): AgencyLineCommissionRow {
  return {
    floatAccountId: str(r.float_account_id),
    providerId: str(r.provider_id),
    providerCode: str(r.provider_code),
    providerName: str(r.provider_name),
    providerCategory: isAgencyProviderCategoryCode(r.provider_category)
      ? r.provider_category
      : 'other',
    branchId: str(r.branch_id),
    branchCode: str(r.branch_code),
    tillName: str(r.till_name),
    label: strOrNull(r.label),
    lineStatus: isAgencyLineStatus(r.line_status) ? r.line_status : 'active',
    ledgerAccountCode: str(r.ledger_account_code),
    floatBalance: ugx(r.float_balance),
    commissionOutstanding: ugx(r.commission_outstanding),
    recoveryOwed: ugx(r.recovery_owed),
  };
}

/**
 * Commission owed to and by every agent line.
 *
 * `categories` scopes it to a module, for the same reason the two dashboard
 * readers take one: the view carries every agent account whatever its
 * provider's category, so a screen headed with one module's name has to say
 * which rows it means rather than take what it is given.
 */
export async function getAgencyLineCommission(options?: {
  readonly providerCode?: string;
  readonly categories?: readonly AgencyProviderCategory[];
}): Promise<AgencyRows<AgencyLineCommissionRow>> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from('agency_commission_by_line')
    .select('*')
    .order('provider_name')
    .order('till_name');

  if (options?.providerCode !== undefined) {
    query = query.eq('provider_code', options.providerCode);
  }
  if (options?.categories !== undefined) {
    query = query.in('provider_category', [...options.categories]);
  }

  const { data, error } = await query;
  if (error !== null || data === null)
    return failed('the commission owed to each agent line', error);

  return { ok: true, rows: data.map(mapLineCommission) };
}

/**
 * One row per agent line: the provider-scoped operational dashboard.
 *
 * ## Why `categories` is not optional in practice
 *
 * The view is scoped by float model, not by category — it carries every
 * provider that advances electronic float. That was the whole of Mobile Money
 * when it was written, and it stopped being so the moment the Owner's decision
 * 1 let a bank be corrected to `provider_float`: a corrected bank would appear
 * on the Mobile Money dashboard, under a heading naming a module it does not
 * belong to.
 *
 * So a caller says which categories it means. The Mobile Money screens pass
 * `['mobile_money']`, the Agent Banking screens `['agency_banking']`, and the
 * consolidated report passes whichever its scope selects. Omitting it returns
 * both, which is right for a reader that genuinely wants every float-holding
 * provider and wrong for either module's own screen.
 */
export async function getAgencyMoneyDashboard(options?: {
  readonly providerCode?: string;
  readonly categories?: readonly AgencyProviderCategory[];
}): Promise<AgencyRows<AgencyMoneyLineRow>> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from('agency_mobile_money_dashboard')
    .select('*')
    .order('provider_name')
    .order('till_name');

  if (options?.providerCode !== undefined) {
    query = query.eq('provider_code', options.providerCode);
  }
  if (options?.categories !== undefined) {
    query = query.in('provider_category', [...options.categories]);
  }

  const { data, error } = await query;
  if (error !== null || data === null) return failed('the Mobile Money dashboard', error);

  return {
    ok: true,
    rows: data.map((r) => ({
      ...mapLineCommission(r),
      depositsToday: num(r.deposits_today),
      depositValueToday: ugx(r.deposit_value_today),
      withdrawalsToday: num(r.withdrawals_today),
      withdrawalValueToday: ugx(r.withdrawal_value_today),
      commissionToday: ugx(r.commission_today),
      customerFeesToday: ugx(r.customer_fees_today),
      pendingTrades: num(r.pending_trades),
      transactionsInFlight: num(r.transactions_in_flight),
      openCommissionReconciliations: num(r.open_commission_reconciliations),
    })),
  };
}

/**
 * One row per provider per branch.
 *
 * Transfers are their own two columns here because they are their own two
 * columns in the view: adding them to the purchase or sale totals would
 * report twice an amount that never left the provider.
 *
 * `categories` scopes it, for the reason `getAgencyMoneyDashboard` gives at
 * length: the view holds every provider that advances electronic float, and
 * since the Owner's decision 1 that can include a bank.
 *
 * A `cash_payable` provider is absent from the view by design — it holds no
 * electronic float, and its position is a payable rather than a float balance.
 * So a scope of `['agency_banking']` returns the banks that advance float and
 * says nothing about the ones that do not, which is the honest answer and not
 * the same as "no banking float".
 */
export async function getAgencyMoneyConsolidated(options?: {
  readonly categories?: readonly AgencyProviderCategory[];
}): Promise<AgencyRows<AgencyMoneyProviderRow>> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from('agency_mobile_money_consolidated')
    .select('*')
    .order('provider_name')
    .order('branch_code');

  if (options?.categories !== undefined) {
    query = query.in('provider_category', [...options.categories]);
  }

  const { data, error } = await query;
  if (error !== null || data === null)
    return failed('the consolidated float report', error);

  return {
    ok: true,
    rows: data.map((r) => ({
      providerId: str(r.provider_id),
      providerCode: str(r.provider_code),
      providerName: str(r.provider_name),
      // `'other'` rather than `'mobile_money'`, as every other mapper in this
      // file falls back: the column is NOT NULL and carries a registered
      // code, so this is unreachable — but naming a module here would have
      // filed an unreadable category under Mobile Money in a report, which is
      // exactly the guess QA-D1 found on the screens.
      providerCategory: isAgencyProviderCategoryCode(r.provider_category)
        ? r.provider_category
        : 'other',
      branchId: str(r.branch_id),
      branchCode: str(r.branch_code),
      agentLines: num(r.agent_lines),
      activeLines: num(r.active_lines),
      suspendedLines: num(r.suspended_lines),
      floatHeld: ugx(r.float_held),
      commissionOutstanding: ugx(r.commission_outstanding),
      recoveryOwed: ugx(r.recovery_owed),
      floatPurchased: ugx(r.float_purchased),
      purchasePremium: ugx(r.purchase_premium),
      purchaseDiscount: ugx(r.purchase_discount),
      floatSold: ugx(r.float_sold),
      saleFeeIncome: ugx(r.sale_fee_income),
      floatTransferredOut: ugx(r.float_transferred_out),
      floatTransferredIn: ugx(r.float_transferred_in),
    })),
  };
}

/** Float purchases, sales and line-to-line transfers. */
export async function getAgencyFloatTrades(options?: {
  readonly providerCode?: string;
  readonly statuses?: readonly AgencyTradeStatus[];
  readonly limit?: number;
}): Promise<AgencyRows<AgencyFloatTradeRow>> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from('agency_float_trade_register')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(options?.limit ?? 50);

  if (options?.providerCode !== undefined) {
    query = query.eq('provider_code', options.providerCode);
  }
  if (options?.statuses !== undefined && options.statuses.length > 0) {
    query = query.in('status', [...options.statuses]);
  }

  const { data, error } = await query;
  if (error !== null || data === null) return failed('the float trade register', error);

  return {
    ok: true,
    rows: data.map((r) => ({
      id: str(r.id),
      kind: isAgencyTradeKind(r.kind) ? r.kind : 'purchase',
      providerId: str(r.provider_id),
      providerCode: str(r.provider_code),
      providerName: str(r.provider_name),
      branchId: str(r.branch_id),
      branchCode: str(r.branch_code),
      floatAccountId: str(r.float_account_id),
      tillName: str(r.till_name),
      label: strOrNull(r.label),
      counterFloatAccountId: strOrNull(r.counter_float_account_id),
      counterTillName: strOrNull(r.counter_till_name),
      counterLabel: strOrNull(r.counter_label),
      counterBranchCode: strOrNull(r.counter_branch_code),
      settlementAccountCode: strOrNull(r.settlement_account_code),
      settlementAccountName: strOrNull(r.settlement_account_name),
      tradeDate: str(r.trade_date),
      floatAmount: ugx(r.float_amount),
      cashAmount: ugxOrNull(r.cash_amount),
      feeAmount: ugxOrNull(r.fee_amount),
      totalAmount: ugx(r.total_amount),
      purchaseBasis: strOrNull(r.purchase_basis),
      purchaseDifference: ugxOrNull(r.purchase_difference),
      sourceKind: isAgencyFloatSource(r.source_kind) ? r.source_kind : null,
      counterpartyName: strOrNull(r.counterparty_name),
      reference: str(r.reference),
      notes: strOrNull(r.notes),
      status: isAgencyTradeStatus(r.status) ? r.status : 'pending',
      revision: num(r.revision),
      createdBy: str(r.created_by),
      createdAt: str(r.created_at),
      verifiedBy: strOrNull(r.verified_by),
      rejectedReason: strOrNull(r.rejected_reason),
      reversalReason: strOrNull(r.reversal_reason),
    })),
  };
}

/** Provider statement periods reconciled against the books. */
export async function getAgencyCommissionReconciliations(options?: {
  readonly providerCode?: string;
  readonly limit?: number;
}): Promise<AgencyRows<AgencyCommissionReconciliationRow>> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from('agency_commission_reconciliation_register')
    .select('*')
    .order('period_end', { ascending: false })
    .limit(options?.limit ?? 50);

  if (options?.providerCode !== undefined) {
    query = query.eq('provider_code', options.providerCode);
  }

  const { data, error } = await query;
  if (error !== null || data === null)
    return failed('the commission reconciliation register', error);

  return {
    ok: true,
    rows: data.map((r) => ({
      id: str(r.id),
      providerId: str(r.provider_id),
      providerCode: str(r.provider_code),
      providerName: str(r.provider_name),
      branchId: str(r.branch_id),
      branchCode: str(r.branch_code),
      floatAccountId: str(r.float_account_id),
      tillName: str(r.till_name),
      label: strOrNull(r.label),
      periodStart: str(r.period_start),
      periodEnd: str(r.period_end),
      systemCommissionEarned: ugx(r.system_commission_earned),
      providerReportedCommission: ugx(r.provider_reported_commission),
      variance: ugx(r.variance),
      varianceMeans: str(r.variance_means),
      statementRef: str(r.statement_ref),
      status: r.status === 'certified' ? 'certified' : 'open',
      notes: strOrNull(r.notes),
      createdBy: str(r.created_by),
      reconciledBy: strOrNull(r.reconciled_by),
      currentSystemEarned: ugx(r.current_system_earned),
    })),
  };
}

/** Commission and volume per line per calendar month. */
export async function getAgencyCommissionMonths(options?: {
  readonly providerCode?: string;
  readonly limit?: number;
}): Promise<AgencyRows<AgencyCommissionMonthRow>> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from('agency_commission_monthly')
    .select('*')
    .order('month_start', { ascending: false })
    .order('till_name')
    .limit(options?.limit ?? 60);

  if (options?.providerCode !== undefined) {
    query = query.eq('provider_code', options.providerCode);
  }

  const { data, error } = await query;
  if (error !== null || data === null)
    return failed('the monthly commission report', error);

  return {
    ok: true,
    rows: data.map((r) => ({
      floatAccountId: str(r.float_account_id),
      providerId: str(r.provider_id),
      providerCode: str(r.provider_code),
      providerName: str(r.provider_name),
      branchId: str(r.branch_id),
      tillName: str(r.till_name),
      label: strOrNull(r.label),
      monthStart: str(r.month_start),
      transactions: num(r.transactions),
      principal: ugx(r.principal),
      customerFees: ugx(r.customer_fees),
      commissionEarned: ugx(r.commission_earned),
    })),
  };
}

/**
 * The lines a float trade may name, and what stands in the way of closing
 * each one.
 *
 * `obligations` comes from `agency_agent_line_obligations()`, the same
 * function `close_agency_agent_line()` refuses with — so the screen offers the
 * close button on exactly the lines the database would accept, rather than on
 * a second implementation of the rule.
 */
export async function getAgencyAgentLineObligations(
  floatAccountId: string,
): Promise<AgencyMaybeRow<readonly string[]>> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('agency_agent_line_obligations', {
    p_float_account_id: floatAccountId,
  });

  if (error !== null) return failed('what stands in the way of closing this line', error);

  return { ok: true, row: Array.isArray(data) ? data.map((v) => String(v)) : [] };
}

/**
 * Where this officer may record an agency transaction, and whether they have
 * to say.
 *
 * ## Why this read exists at all
 *
 * `create_agency_transaction()` used to work the branch out: the officer's
 * own, or — for an officer whose profile carries none, which is every Head
 * Office account — the alphabetically first active branch. One branch made
 * that correct by accident. Two made it wrong silently, and the approved
 * correction is that a branch-less officer **names** the branch.
 *
 * So the screen has to know two things the auth context does not carry: the
 * officer's own branch, and the branches they may choose between.
 *
 * ## What each answer means
 *
 * `own` is the branch the officer is assigned to, or null for Head Office.
 * When it is set, `choices` holds only it — the database refuses any other,
 * and offering one would be offering a refusal. When it is null, `choices`
 * holds the open branches, and the form makes the officer pick one with no
 * pre-selection: a default here would be the same silent substitution this
 * correction exists to remove.
 *
 * A failed read is reported, not rendered. "No branch is available" on a
 * counter screen reads as a configuration fact, and an officer who believes
 * it stops trying to record the customer in front of them.
 */
export async function getOperatingBranches(profileId: string): Promise<
  | {
      readonly ok: true;
      readonly row: {
        readonly own: OperatingBranchOption | null;
        readonly choices: readonly OperatingBranchOption[];
      };
    }
  | AgencyReadFailure
> {
  const supabase = await createSupabaseServerClient();

  const [mine, branches] = await Promise.all([
    supabase.from('profiles').select('branch_id').eq('id', profileId).maybeSingle(),
    supabase
      .from('branches')
      .select('id, branch_code, name')
      .eq('status', 'active')
      .order('branch_code', { ascending: true }),
  ]);

  if (mine.error !== null) return failed('your branch', mine.error);
  if (branches.error !== null) return failed('the open branches', branches.error);

  const options: OperatingBranchOption[] = (branches.data ?? []).map((row) => ({
    id: String(row.id),
    branchCode: String(row.branch_code),
    name: String(row.name),
  }));

  const ownId = mine.data?.branch_id ?? null;
  const own = ownId === null ? null : (options.find((b) => b.id === ownId) ?? null);

  // A branch-assigned officer whose own branch is not in the open list — it
  // was closed, or they cannot see it — is not offered somebody else's. The
  // database would refuse that anyway; an empty list is the honest answer and
  // the form says what it means.
  return { ok: true, row: { own, choices: own === null ? options : [own] } };
}

// ---------------------------------------------------------------------------
// Agent accounts and agent lines — one reader, two modules
// ---------------------------------------------------------------------------

/**
 * A provider category the view must have produced.
 *
 * Phase 7 (F16) made the set open, so this no longer falls back to `other`
 * when it sees a value it does not recognise — there is nothing to recognise
 * against any more, and a fallback would have relabelled a newly registered
 * category's rows as "Other services" on every screen. It falls back only when
 * the view produced no category at all, which means a provider row the join
 * missed, and `''` is readable as the absence it is.
 */
function category(value: unknown): AgencyProviderCategory {
  return isAgencyProviderCategoryCode(value) ? value : '';
}

function mapAgentAccount(r: Record<string, unknown>): AgencyAgentAccountRow {
  return {
    ...mapLineCommission(r),
    depositsToday: num(r.deposits_today),
    depositValueToday: ugx(r.deposit_value_today),
    withdrawalsToday: num(r.withdrawals_today),
    withdrawalValueToday: ugx(r.withdrawal_value_today),
    commissionToday: ugx(r.commission_today),
    customerFeesToday: ugx(r.customer_fees_today),
    pendingTrades: num(r.pending_trades),
    transactionsInFlight: num(r.transactions_in_flight),
    openCommissionReconciliations: num(r.open_commission_reconciliations),
    providerCategory: category(r.provider_category),
    lineMsisdnMasked: strOrNull(r.line_msisdn_masked),
    agentCode: strOrNull(r.agent_code),
    openedOn: strOrNull(r.opened_on),
    closedOn: strOrNull(r.closed_on),
    branchName: str(r.branch_name),
    transactionsToday: num(r.transactions_today),
  };
}

/**
 * Every agent account or agent line the reader may see, filtered the way the
 * module asking needs.
 *
 * One function for Agent Banking and Mobile Money both, because in the
 * database they are one structure: `agency_mobile_money_dashboard` joins over
 * every float account whatever its provider's category, which is why a bank
 * agent account and an MTN line can share a tested aggregation instead of two
 * that would drift. The module is expressed as a filter, not as a second
 * query.
 *
 * `categories` is how a module asks for its own accounts: the codes come from
 * `getCategoriesForModule`, never from a list in the caller. Omitted, no
 * narrowing — every account the reader may see. Given and *empty*, nothing: a
 * module to which the Owner has assigned no category has an empty register,
 * which is true, where treating that as no narrowing would show it the other
 * module's accounts under its own heading. `/agency/banking/accounts` already
 * said so in a comment and was getting the other answer.
 *
 * `providerCode` narrows to one provider for its own screen. `floatAccountId`
 * narrows to one account for its own page.
 */
export async function getAgencyAgentAccounts(options?: {
  readonly categories?: readonly AgencyProviderCategory[];
  readonly providerCode?: string;
  readonly floatAccountId?: string;
  readonly branchId?: string;
}): Promise<AgencyRows<AgencyAgentAccountRow>> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from('agency_mobile_money_dashboard')
    .select('*')
    .order('provider_name')
    .order('branch_code')
    .order('till_name');

  if (options?.categories !== undefined) {
    query = query.in('provider_category', [...options.categories]);
  }
  if (options?.providerCode !== undefined) {
    query = query.eq('provider_code', options.providerCode);
  }
  if (options?.floatAccountId !== undefined) {
    query = query.eq('float_account_id', options.floatAccountId);
  }
  if (options?.branchId !== undefined) {
    query = query.eq('branch_id', options.branchId);
  }

  const { data, error } = await query;
  if (error !== null || data === null) return failed('the agent accounts', error);

  return { ok: true, rows: data.map(mapAgentAccount) };
}

/**
 * One agent account, or `null` where the reader may not see it.
 *
 * `null` rather than a failure: a reader who may not see an account and an
 * account that does not exist are the same answer to a screen, and
 * distinguishing them on the page would tell an unauthorised reader that the
 * account is real.
 */
export async function getAgencyAgentAccount(
  floatAccountId: string,
): Promise<AgencyMaybeRow<AgencyAgentAccountRow>> {
  const result = await getAgencyAgentAccounts({ floatAccountId });
  if (!result.ok) return result;
  return { ok: true, row: result.rows[0] ?? null };
}

/**
 * The providers in one or more categories, so a module can list its banks or
 * its wallets without naming a single code.
 *
 * The codes are the registry's — from `getCategoriesForModule` or a report's
 * own scope — and never a list in the caller. The three cases are the same
 * three every other category filter in this file applies: omitted or `null`
 * is no narrowing, an empty list narrows to nothing, and a list narrows to
 * it. Phase 7 found the two callers that could not express the first of those
 * and named codes instead: the Agent Banking overview passed
 * `['agency_banking']` and the transfers screen passed
 * `['agency_banking', 'mobile_money']`, so a provider the Owner registered
 * under a category they had created appeared on neither — and the transfers
 * screen could not trade its float however the Owner configured it.
 */
export async function getAgencyProvidersByCategory(
  categories?: readonly AgencyProviderCategory[] | null,
): Promise<AgencyRows<AgencyProviderRow>> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from('agency_service_providers')
    .select(PROVIDER_SELECT)
    .order('name', { ascending: true });

  if (categories !== undefined && categories !== null) {
    query = query.in('category', [...categories]);
  }

  const { data, error } = await query;

  if (error !== null || data === null) return failed('the providers', error);

  return { ok: true, rows: data.map(mapProviderRow) };
}

// ---------------------------------------------------------------------------
// Cash banking — the Agency redesign, client Rule 5
// ---------------------------------------------------------------------------

function cashBankingStatus(value: unknown): AgencyCashBankingStatus {
  return isAgencyCashBankingStatus(value) ? value : 'pending';
}

function mapCashBanking(r: Record<string, unknown>): AgencyCashBankingRow {
  return {
    id: str(r.id),
    branchId: str(r.branch_id),
    branchCode: str(r.branch_code),
    branchName: str(r.branch_name),
    bankingDate: str(r.banking_date),
    amount: ugx(r.amount),
    charge: ugx(r.charge),
    netBanked: ugx(r.net_banked),
    depositReference: str(r.deposit_reference),
    evidenceNote: strOrNull(r.evidence_note),
    notes: strOrNull(r.notes),
    status: cashBankingStatus(r.status),
    revision: num(r.revision),
    cashAccountId: str(r.cash_account_id),
    cashAccountCode: str(r.cash_account_code),
    bankAccountId: str(r.bank_account_id),
    bankAccountCode: str(r.bank_account_code),
    bankAccountName: str(r.bank_account_name),
    bankInstitution: strOrNull(r.bank_institution),
    bankedBy: str(r.banked_by),
    bankedByName: str(r.banked_by_name),
    createdBy: str(r.created_by),
    createdByName: str(r.created_by_name),
    createdAt: str(r.created_at),
    verifiedBy: strOrNull(r.verified_by),
    verifiedByName: strOrNull(r.verified_by_name),
    verifiedAt: strOrNull(r.verified_at),
    rejectedReason: strOrNull(r.rejected_reason),
    journalEntryId: strOrNull(r.journal_entry_id),
    reversalEntryId: strOrNull(r.reversal_entry_id),
    reversedBy: strOrNull(r.reversed_by),
    reversedByName: strOrNull(r.reversed_by_name),
    reversedAt: strOrNull(r.reversed_at),
    reversalReason: strOrNull(r.reversal_reason),
  };
}

/** Cash bankings, newest first, optionally narrowed by state or branch. */
export async function getAgencyCashBankings(options?: {
  readonly statuses?: readonly AgencyCashBankingStatus[];
  readonly branchId?: string;
  readonly from?: string;
  readonly to?: string;
  readonly limit?: number;
}): Promise<AgencyRows<AgencyCashBankingRow>> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from('agency_cash_banking_register')
    .select('*')
    .order('banking_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(options?.limit ?? 100);

  if (options?.statuses !== undefined && options.statuses.length > 0) {
    query = query.in('status', [...options.statuses]);
  }
  if (options?.branchId !== undefined) query = query.eq('branch_id', options.branchId);
  if (options?.from !== undefined) query = query.gte('banking_date', options.from);
  if (options?.to !== undefined) query = query.lte('banking_date', options.to);

  const { data, error } = await query;
  if (error !== null || data === null) return failed('the cash bankings', error);

  return { ok: true, rows: data.map(mapCashBanking) };
}

/**
 * The bank accounts a cash banking may be paid into.
 *
 * Read off `cash_kind = 'bank'` rather than a `1040` code pattern, so a second
 * bank account opened later is offered with no change here. The branch filter
 * is the form's, not the authorization: the database refuses an account of
 * another branch whatever this returns.
 */
export async function getBankAccountOptions(options?: {
  readonly branchId?: string;
}): Promise<AgencyRows<BankAccountOption>> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from('ledger_accounts')
    .select('id, code, name, institution, branch_id, branches(branch_code)')
    .eq('cash_kind', 'bank')
    .eq('is_postable', true)
    .eq('status', 'active')
    .order('code', { ascending: true });

  if (options?.branchId !== undefined) query = query.eq('branch_id', options.branchId);

  const { data, error } = await query;
  if (error !== null || data === null) return failed('the bank accounts', error);

  return {
    ok: true,
    rows: data.map((r) => {
      const branch = r.branches as { branch_code?: unknown } | null;
      return {
        id: str(r.id),
        code: str(r.code),
        name: str(r.name),
        institution: strOrNull(r.institution),
        branchId: str(r.branch_id),
        branchCode: branch === null ? '' : str(branch.branch_code),
      };
    }),
  };
}

/**
 * The staff who may be named as having carried the cash.
 *
 * Active profiles holding a staff role, which is who can be at a counter.
 * Offering the list is a convenience; the database checks the named profile
 * is active and would refuse one that is not.
 */
export async function getBankingStaffOptions(options?: {
  readonly branchId?: string;
}): Promise<AgencyRows<BankingStaffOption>> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from('profiles')
    /*
      `user_roles!user_roles_profile_id_fkey` names the foreign key, because
      `user_roles` reaches `profiles` twice: once as the profile the role
      belongs to, and once as `granted_by`. Left unqualified, PostgREST
      refuses the request (PGRST201) rather than guessing — "Could not embed
      because more than one relationship was found" — and this reader returns
      a failure.

      `lib/data/users.ts` carries the same hint, with a note saying it exists
      because the user directory would not load without it. This reader was
      written later and without it, and the cost was exactly what that note
      warns of: the authorisations screen could offer nobody to authorise, so
      no mandate could be granted through the application at all, and the
      cash banking form could not name who carried the cash. Both failed
      quietly — the screens said what they could not do and kept rendering.

      `!inner` as well as the hint: a profile with no staff role is not a
      candidate, and an outer join would return it with an empty roles array.
    */
    .select(
      'id, full_name, branch_id, user_roles!user_roles_profile_id_fkey!inner(role_key)',
    )
    .eq('status', 'active')
    .neq('user_roles.role_key', 'client')
    .order('full_name', { ascending: true });

  if (options?.branchId !== undefined) query = query.eq('branch_id', options.branchId);

  const { data, error } = await query;
  if (error !== null || data === null) return failed('the staff list', error);

  // One profile may hold several roles, so the inner join can repeat it.
  const seen = new Set<string>();
  const rows: BankingStaffOption[] = [];
  for (const r of data) {
    const id = str(r.id);
    if (seen.has(id)) continue;
    seen.add(id);
    rows.push({
      profileId: id,
      fullName: str(r.full_name),
      branchId: strOrNull(r.branch_id),
    });
  }
  return { ok: true, rows };
}

// ---------------------------------------------------------------------------
// The agent-account roster — the Owner's decision 2, client Rule 6
// ---------------------------------------------------------------------------

/**
 * Every agent account the reader may see, each with its roster.
 *
 * ## Why two reads rather than one
 *
 * `agency_account_operators` joins the roster to the account, so an account
 * with nobody on it does not appear in it at all. That account is the one the
 * screen most needs to show: it is the one where nothing can be posted, and
 * the Owner's whole reason for opening this page is to put somebody on it.
 *
 * So the accounts are read first and the roster second, and the roster is
 * grafted on. An account with an empty roster is then a visible, explainable
 * state rather than an absence.
 *
 * ## Why withdrawn assignments come back too
 *
 * The roster keeps them, and this is the screen where that matters. A pending
 * transaction submitted by somebody whose mandate has since been withdrawn
 * will be refused at posting, and the only way to understand that refusal is
 * to see that the mandate was withdrawn, by whom and why. The two lists are
 * returned separately so a page cannot accidentally count a withdrawn
 * assignment as an authorisation.
 */
export async function getAgencyAccountRosters(options?: {
  readonly branchId?: string;
}): Promise<AgencyRows<AgencyStaffedAccount>> {
  const supabase = await createSupabaseServerClient();

  let accounts = supabase
    .from('agency_provider_float_accounts')
    .select(
      'id, provider_id, label, till_name, status, branch_id, branches(branch_code, name)',
    )
    .order('till_name', { ascending: true });
  if (options?.branchId !== undefined) {
    accounts = accounts.eq('branch_id', options.branchId);
  }

  // Read as three plain selects and joined here, the way the navigation does
  // it. An embedded `!inner` filtered on the provider's category reads more
  // directly but types as an error row against the generated schema, and a
  // cast would be hiding that rather than answering it.
  const [accountResult, providerResult, rosterResult] = await Promise.all([
    accounts,
    /*
      Every provider, not the two whose category codes used to be written
      here.

      `.in('category', ['agency_banking', 'mobile_money'])` was Phase 6's
      shorthand for "a provider in one of the two operational modules", and
      F16 made it wrong: a provider under a category the Owner created today
      is in a module like any other, and this filter dropped it. The
      consequence was not a missing row on a report — it was that nobody
      could ever be authorised on its accounts, because the authorisations
      screen reads this roster and a line that is not in the roster has no
      form. Phase 7 browser acceptance of §11.11 found it that way round:
      the Secretary was refused at the counter, and the mandate she needed
      could not be granted.

      An account whose provider cannot be read is still dropped below, which
      is the only honest reason to drop one.
    */
    supabase.from('agency_service_providers').select('id, code, name, category'),
    supabase
      .from('agency_account_operators')
      .select('*')
      .order('assigned_at', { ascending: false }),
  ]);

  if (accountResult.error !== null || accountResult.data === null) {
    return failed('the agent accounts', accountResult.error);
  }
  if (providerResult.error !== null || providerResult.data === null) {
    return failed('the provider register', providerResult.error);
  }
  if (rosterResult.error !== null || rosterResult.data === null) {
    return failed('the agent account rosters', rosterResult.error);
  }

  const providers = new Map(
    providerResult.data.map((p) => [
      str(p.id),
      { code: str(p.code), name: str(p.name), category: str(p.category) },
    ]),
  );

  const operator = (r: Record<string, unknown>): AgencyAccountOperatorRow => ({
    id: str(r.id),
    floatAccountId: str(r.float_account_id),
    providerId: str(r.provider_id),
    providerCode: str(r.provider_code),
    providerName: str(r.provider_name),
    providerCategory: str(r.provider_category),
    branchId: str(r.branch_id),
    branchCode: str(r.branch_code),
    branchName: str(r.branch_name),
    tillName: str(r.till_name),
    accountLabel: strOrNull(r.account_label),
    accountStatus: str(r.account_status),
    profileId: str(r.profile_id),
    staffName: str(r.staff_name),
    staffStatus: str(r.staff_status),
    status: r.status === 'revoked' ? 'revoked' : 'active',
    assignedByName: str(r.assigned_by_name),
    assignedAt: str(r.assigned_at),
    notes: strOrNull(r.notes),
    revokedByName: strOrNull(r.revoked_by_name),
    revokedAt: strOrNull(r.revoked_at),
    revokedReason: strOrNull(r.revoked_reason),
  });

  const active = new Map<string, AgencyAccountOperatorRow[]>();
  const withdrawn = new Map<string, AgencyAccountOperatorRow[]>();
  for (const raw of rosterResult.data) {
    const row = operator(raw);
    const into = row.status === 'revoked' ? withdrawn : active;
    const list = into.get(row.floatAccountId) ?? [];
    list.push(row);
    into.set(row.floatAccountId, list);
  }

  return {
    ok: true,
    // An account whose provider cannot be read is dropped. That is a read
    // failure on one row, not a classification: every float account belongs
    // to a provider in one of the two modules §3 names, so every one of them
    // needs a roster.
    rows: accountResult.data.flatMap((r) => {
      const provider = providers.get(str(r.provider_id));
      if (provider === undefined) return [];
      const branch = r.branches as { branch_code?: unknown; name?: unknown } | null;
      const id = str(r.id);
      return [
        {
          floatAccountId: id,
          branchId: str(r.branch_id),
          providerCode: provider.code,
          providerName: provider.name,
          providerCategory: provider.category,
          branchCode: branch === null ? '' : str(branch.branch_code),
          branchName: branch === null ? '' : str(branch.name),
          tillName: str(r.till_name),
          accountLabel: strOrNull(r.label),
          accountStatus: str(r.status),
          operators: active.get(id) ?? [],
          withdrawn: withdrawn.get(id) ?? [],
        },
      ];
    }),
  };
}

/**
 * The liability accounts a provider's payable can be named on.
 *
 * Active, postable liabilities — exactly what
 * `agency_provider_accounts_guard()` requires of one, so a name offered here
 * is a name the database will take. The filter is the same three conditions
 * the guard checks, written here so the two cannot drift: if the guard ever
 * takes a fourth, this list goes on offering a choice that is then refused,
 * which is the failure mode worth naming in a comment rather than discovering
 * in a browser.
 */
export async function getLiabilityAccountOptions(): Promise<
  AgencyRows<LiabilityAccountOption>
> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('ledger_accounts')
    .select('id, code, name, branch_id')
    .eq('account_type', 'liability')
    .eq('is_postable', true)
    .eq('status', 'active')
    .order('code', { ascending: true });

  if (error !== null || data === null) return failed('the liability accounts', error);

  return {
    ok: true,
    rows: data.map((r) => ({
      id: str(r.id),
      code: str(r.code),
      name: str(r.name),
      branchId: strOrNull(r.branch_id),
    })),
  };
}

// ---------------------------------------------------------------------------
// Commission by day — the Owner's decision 3, client Rule 3
// ---------------------------------------------------------------------------

/**
 * Commission earned and settled, per day, per agent account.
 *
 * Every filter the Owner's decision 3 names is here — provider, bank account
 * or agent line, and the reporting period — plus the category scope and the
 * branch, so one call serves the Agent Banking module, the Mobile Money module
 * and the consolidated report.
 *
 * The date bounds are applied to `business_date`, which for the earned side is
 * the transaction's own business date and for the settled side is the journal
 * entry's. That is the right pairing and not an accident of the view: a report
 * for March should show what March's transactions earned and what the provider
 * paid during March, not what was paid against March whenever it arrived.
 * Those are different questions, and the second one is reconciliation, which
 * has its own register and its own statement periods.
 */
export async function getAgencyCommissionDaily(options?: {
  readonly from?: string;
  readonly to?: string;
  readonly categories?: readonly AgencyProviderCategory[];
  readonly providerCode?: string;
  readonly floatAccountId?: string;
  readonly branchId?: string;
  readonly limit?: number;
}): Promise<AgencyRows<AgencyCommissionDailyRow>> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from('agency_commission_daily')
    .select('*')
    .order('business_date', { ascending: false })
    .order('provider_name')
    .order('till_name');

  if (options?.from !== undefined) query = query.gte('business_date', options.from);
  if (options?.to !== undefined) query = query.lte('business_date', options.to);
  if (options?.categories !== undefined) {
    query = query.in('provider_category', [...options.categories]);
  }
  if (options?.providerCode !== undefined) {
    query = query.eq('provider_code', options.providerCode);
  }
  if (options?.floatAccountId !== undefined) {
    query = query.eq('float_account_id', options.floatAccountId);
  }
  if (options?.branchId !== undefined) query = query.eq('branch_id', options.branchId);
  if (options?.limit !== undefined) query = query.limit(options.limit);

  const { data, error } = await query;
  if (error !== null || data === null) {
    return failed('the daily commission breakdown', error);
  }

  return {
    ok: true,
    rows: data.map((r) => ({
      businessDate: str(r.business_date),
      floatAccountId: str(r.float_account_id),
      providerId: str(r.provider_id),
      providerCode: str(r.provider_code),
      providerName: str(r.provider_name),
      // `'other'`, as the rest of this file falls back. The column is NOT
      // NULL and carries a registered code, so this is unreachable; naming a
      // module here would have filed an unreadable category under Mobile
      // Money in the commission breakdown. QA-D1's shape, in a mapper.
      providerCategory: isAgencyProviderCategoryCode(r.provider_category)
        ? r.provider_category
        : 'other',
      branchId: str(r.branch_id),
      branchCode: str(r.branch_code),
      branchName: str(r.branch_name),
      tillName: str(r.till_name),
      label: strOrNull(r.label),
      agentCode: strOrNull(r.agent_code),
      lineMsisdnMasked: strOrNull(r.line_msisdn_masked),
      transactions: num(r.transactions),
      principal: ugx(r.principal),
      customerFees: ugx(r.customer_fees),
      earned: ugx(r.commission_earned),
      atPointOfSale: ugx(r.commission_at_point_of_sale),
      settled: ugx(r.commission_settled),
      movement: ugx(r.commission_movement),
    })),
  };
}

// ---------------------------------------------------------------------------
// Operational tasks 2 and 5: the agent-account register, and readiness
//
// Both read a `security_invoker` view, so the capability and the branch rule
// are the reader's own. Neither computes anything: `holdsFloat` is derived in
// the view from whether a float ledger account exists, and every readiness
// flag is the database's answer to the same question
// `activate_agency_provider()` asks.
// ---------------------------------------------------------------------------

function mapAgentAccountRegister(
  r: Record<string, unknown>,
): AgencyAgentAccountRegisterRow {
  return {
    agentAccountId: str(r.agent_account_id),
    providerId: str(r.provider_id),
    providerCode: str(r.provider_code),
    providerName: str(r.provider_name),
    providerCategory: str(r.provider_category),
    floatModel: r.float_model === 'cash_payable' ? 'cash_payable' : 'provider_float',
    providerIsProvisional: r.provider_is_provisional === true,
    providerIsActive: r.provider_is_active === true,
    branchId: str(r.branch_id),
    branchCode: str(r.branch_code),
    branchName: str(r.branch_name),
    tillName: str(r.till_name),
    label: str(r.label),
    agentCode: strOrNull(r.agent_code),
    bankAccountNumber: strOrNull(r.bank_account_number),
    lineMsisdn: strOrNull(r.line_msisdn),
    floatAccountCode: strOrNull(r.float_account_code),
    holdsFloat: r.holds_float === true,
    status: str(r.status),
    statusReason: strOrNull(r.status_reason),
    openedOn: typeof r.opened_on === 'string' ? toBusinessDate(r.opened_on) : null,
    closedOn: typeof r.closed_on === 'string' ? toBusinessDate(r.closed_on) : null,
    notes: strOrNull(r.notes),
    activeStaff: num(r.active_staff),
  };
}

export async function getAgencyAgentAccountRegister(options?: {
  readonly providerId?: string;
  readonly category?: AgencyProviderCategory;
  /** Closed accounts are history; a configuration screen hides them by default. */
  readonly includeClosed?: boolean;
}): Promise<AgencyRows<AgencyAgentAccountRegisterRow>> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from('agency_agent_account_register')
    .select('*')
    .order('provider_name')
    .order('branch_code')
    .order('till_name');

  if (options?.providerId !== undefined) {
    query = query.eq('provider_id', options.providerId);
  }
  if (options?.category !== undefined) {
    query = query.eq('provider_category', options.category);
  }
  if (options?.includeClosed !== true) {
    query = query.neq('status', 'closed');
  }

  const { data, error } = await query;
  if (error !== null || data === null) {
    return failed('the registered agent accounts', error);
  }
  return { ok: true, rows: data.map(mapAgentAccountRegister) };
}

export async function getAgencyProviderReadiness(): Promise<
  AgencyRows<AgencyProviderReadinessRow>
> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('agency_provider_readiness')
    .select('*')
    .order('provider_name');

  if (error !== null || data === null) {
    return failed('what each provider still needs before it can go live', error);
  }

  return {
    ok: true,
    rows: data.map((r) => ({
      providerId: str(r.provider_id),
      providerCode: str(r.provider_code),
      providerName: str(r.provider_name),
      category: str(r.category),
      floatModel: r.float_model === 'cash_payable' ? 'cash_payable' : 'provider_float',
      commissionModel: r.commission_model === 'immediate' ? 'immediate' : 'deferred',
      commissionSource: r.commission_source === 'reported' ? 'reported' : 'configured',
      commissionRateBps:
        typeof r.commission_rate_bps === 'number' ? r.commission_rate_bps : null,
      commissionFixed: ugxOrNull(r.commission_fixed),
      isProvisional: r.is_provisional === true,
      isActive: r.is_active === true,
      termsReference: strOrNull(r.terms_reference),
      termsApprovedAt: strOrNull(r.terms_approved_at),
      floatFacilityLimit: ugxOrNull(r.float_facility_limit),
      facilityReference: strOrNull(r.facility_reference),
      facilityApprovedAt: strOrNull(r.facility_approved_at),
      activationReference: strOrNull(r.activation_reference),
      activatedAt: strOrNull(r.activated_at),
      deactivatedAt: strOrNull(r.deactivated_at),
      deactivationReason: strOrNull(r.deactivation_reason),
      termsApproved: r.terms_approved === true,
      commissionDecided: r.commission_decided === true,
      facilityApproved: r.facility_approved === true,
      servicesWithCeiling: num(r.services_with_ceiling),
      servicesWithThreshold: num(r.services_with_threshold),
      openAgentAccounts: num(r.open_agent_accounts),
      floatHeld: ugx(r.float_held),
      readyToActivate: r.ready_to_activate === true,
    })),
  };
}

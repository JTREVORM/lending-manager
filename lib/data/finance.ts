import 'server-only';

/**
 * Reading money movement.
 *
 * Every function here reads a **view**, never a table and never a sum this
 * module computes itself. That is deliberate and it is the Phase 10 rule
 * carried forward: the ledger is the accounting source of truth, so a balance
 * shown on a screen must be the ledger's balance rather than an addition
 * performed in TypeScript over whatever rows happened to come back.
 *
 * The practical consequence is that a filter here narrows *which rows are
 * returned* and never *which rows count towards a total*. Where a page needs
 * both — a filtered list and a total for the filter — the total comes from
 * the same query the list came from, summed by the database.
 *
 * Reads run as the signed-in person, so Row Level Security decides what comes
 * back: the capability, and the branch they are allowed to see.
 */

import { logger } from '@/lib/logger';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { toBusinessDate, type BusinessDate } from '@/lib/domain/datetime';
import { toUgx, type UgxAmount } from '@/lib/domain/money';
import {
  isNormalSide,
  summariseTrialBalance,
  type TrialBalanceAccount,
  type TrialBalanceSummary,
} from '@/lib/domain/trial-balance';
import {
  isCapitalEvidenceKind,
  isCapitalFundingKind,
  isCapitalFundingStatus,
  type CapitalFundingRow,
  type CapitalPosition,
  type LedgerAccountOption,
  type BankDepositRow,
  type BankDepositStatus,
  type CashAccountAvailability,
  type PendingReceiptRow,
  isAccountType,
  isCashKind,
  isIncomeStatus,
  isMovementStatus,
  isReconciliationStatus,
  type AccountType,
  type BranchCashHolding,
  type BranchCashPosition,
  type CashAccountKind,
  type CashKind,
  type ExpenseRow,
  type IncomeRow,
  type IncomeStatus,
  type LedgerAccountSummary,
  type LedgerLine,
  type MovementStatus,
  type ReconciliationRow,
  type ReconciliationStatus,
  type TransferRow,
} from '@/lib/domain/finance';
import type { AgencyReadFailure, AgencyRows } from '@/lib/data/agency';
import type { PaymentChannel } from '@/lib/domain/payment';

type Raw = Readonly<Record<string, unknown>>;

/** PostgREST's ways of saying "not you". */
const FORBIDDEN_CODES = new Set(['42501', 'PGRST301', 'PGRST302', '401', '403']);

/**
 * A read that did not happen, said so rather than answered with a zero.
 *
 * The same shape `lib/data/agency.ts` uses, and deliberately the same: the
 * registry screens render it with `AgencyReadError`, whose whole argument —
 * that a refused read must not render as an empty register — applies
 * unchanged to a cash kind. Duplicating the component to rename it would
 * leave two copies of that reasoning to drift apart.
 */
function financeReadFailure(
  what: string,
  error: { readonly message: string; readonly code?: string } | null,
): AgencyReadFailure {
  if (error !== null) logger.warn(`Could not read ${what}.`, { error: error.message });
  return {
    ok: false,
    kind:
      error?.code !== undefined && FORBIDDEN_CODES.has(error.code)
        ? 'forbidden'
        : 'unavailable',
    what,
  };
}

function text(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  return '';
}

function nullableText(value: unknown): string | null {
  const read = text(value).trim();
  return read === '' ? null : read;
}

function money(value: unknown): UgxAmount {
  return toUgx(Number(value ?? 0));
}

function signed(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function cashKind(value: unknown): CashKind | null {
  return isCashKind(value) ? value : null;
}

function accountType(value: unknown): AccountType {
  // An account whose type the database does not recognise cannot exist — a
  // CHECK constrains the column — so this falls back rather than throwing,
  // because a report refusing to render over one odd row helps nobody.
  return isAccountType(value) ? value : 'asset';
}

function movementStatus(value: unknown): MovementStatus {
  return isMovementStatus(value) ? value : 'posted';
}

/** How many rows a finance list shows before paging. */
export const FINANCE_PAGE_SIZE = 25;

export interface FinanceFilters {
  readonly from?: BusinessDate;
  readonly to?: BusinessDate;
  readonly branchId?: string;
  readonly status?: string;
  readonly accountId?: string;
  readonly limit?: number;
}

/**
 * The cash-kind register.
 *
 * Phase 7, F17. Where money of each kind sits, how its accounts are opened,
 * and whether it is the business's own spendable cash. Readable by every
 * signed-in staff member, because the kind of an account is on the face of
 * every cash screen; the floors it carries are withheld by RLS from a reader
 * without `settings:view`.
 *
 * Retired kinds are returned too, flagged, for the same reason an inactive
 * expense category is: a historical account still names its kind, and a
 * reader that dropped it would make that row unreadable. §8.
 */
export async function getCashAccountKinds(options?: {
  readonly activeOnly?: boolean;
}): Promise<readonly CashAccountKind[]> {
  const supabase = await createSupabaseServerClient();

  let query = supabase
    .from('cash_account_kind_register')
    .select(
      `code, name, description, account_code_prefix, branch_provisioned, single_account_per_branch, confirms_receipts, spendable_at_counter, settings_column, is_active, sort_order`,
    )
    .order('sort_order')
    .order('code');

  if (options?.activeOnly === true) query = query.eq('is_active', true);

  const { data, error } = await query;

  if (error !== null) {
    logger.warn('Could not read the cash kind register.', { code: error.code });
    return [];
  }

  return (data ?? []).map((row): CashAccountKind => {
    const raw = row as Raw;
    return {
      code: text(raw.code),
      name: text(raw.name),
      description: nullableText(raw.description),
      accountCodePrefix: text(raw.account_code_prefix),
      branchProvisioned: raw.branch_provisioned === true,
      singleAccountPerBranch: raw.single_account_per_branch === true,
      confirmsReceipts: raw.confirms_receipts === true,
      spendableAtCounter: raw.spendable_at_counter === true,
      settingsColumn: nullableText(raw.settings_column),
      isActive: raw.is_active === true,
      sortOrder: Number(raw.sort_order ?? 0),
    };
  });
}

/** A kind's low-balance floor, with the kind's own name for the warning. */
export interface CashKindThreshold {
  readonly code: string;
  readonly name: string;
  readonly threshold: UgxAmount;
}

/**
 * The low-balance floors, per cash kind.
 *
 * Phase 7, F17. The single read path for a floor. `finance_settings` keeps
 * its five columns and remains the *write* path for them — Phase 8 settings
 * are approved and this phase does not rewrite them (§12) — and a trigger
 * mirrors each one into `finance_low_balance_thresholds`, which the register
 * view reports here. So a kind the Owner registers later carries a floor
 * through the same mechanism as `cash_at_hand`, and no screen has to know
 * which of the two tables its figure came from.
 *
 * A kind with no floor is absent rather than zero: zero is a floor that
 * nothing can fall below, which would silently switch monitoring off. The
 * one kind deliberately without one today is `in_transit` — see the note in
 * `20261204170000`.
 *
 * Withheld, not hidden: `finance_low_balance_thresholds` is readable on
 * `settings:view`, so a reader without it sees the kinds and no floors.
 */
export async function getLowBalanceThresholds(): Promise<readonly CashKindThreshold[]> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('cash_account_kind_register')
    .select('code, name, low_balance_threshold')
    .eq('is_active', true)
    .order('sort_order')
    .order('code');

  if (error !== null) {
    logger.warn('Could not read the low-balance floors.', { code: error.code });
    return [];
  }

  const rows: CashKindThreshold[] = [];

  for (const row of data ?? []) {
    const raw = row as Raw;
    if (raw.low_balance_threshold === null || raw.low_balance_threshold === undefined) {
      continue;
    }

    rows.push({
      code: text(raw.code),
      name: text(raw.name),
      threshold: money(raw.low_balance_threshold),
    });
  }

  return rows;
}

/**
 * The codes of the kinds a cash screen may touch.
 *
 * Separate from `getCashAccountKinds` because `getLedgerAccounts` needs only
 * the codes and runs on every finance screen, and because an empty answer
 * here must not silently widen a picker: if the register cannot be read the
 * list is empty and the picker offers nothing, which is a visible failure
 * rather than a quiet one.
 */
export async function getSpendableCashKinds(): Promise<readonly string[]> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('cash_account_kinds')
    .select('code')
    .eq('is_active', true)
    .eq('spendable_at_counter', true)
    .order('sort_order');

  if (error !== null) {
    logger.warn('Could not read the spendable cash kinds.', { code: error.code });
    return [];
  }

  return (data ?? []).map((row) => text((row as Raw).code));
}

/**
 * The payment-channel register: every way a customer can pay the business.
 *
 * Phase 7, F17. This is the payment-method dropdown on the repayment form,
 * the membership enrolment form, the savings deposit and withdrawal forms and
 * the benefit payment panel, and it is the label for a stored method
 * everywhere one is shown.
 *
 * Retired channels are returned too, flagged. §8: "Inactive providers must
 * remain available in historical reports while unavailable for new
 * transactions" — and a payment recorded through a channel since retired must
 * still be named on its own receipt.
 *
 * A channel is **not** an agency provider. Nothing in this row joins to
 * `agency_service_providers`, and nothing here reaches the agency posting
 * engine.
 */
export async function getPaymentChannels(options?: {
  readonly activeOnly?: boolean;
}): Promise<readonly PaymentChannel[]> {
  const supabase = await createSupabaseServerClient();

  let query = supabase
    .from('payment_channel_register')
    .select(
      `code, name, description, cash_kind, cash_kind_name, requires_external_reference, is_active, sort_order`,
    )
    .order('sort_order')
    .order('code');

  if (options?.activeOnly === true) query = query.eq('is_active', true);

  const { data, error } = await query;

  if (error !== null) {
    logger.warn('Could not read the payment channel register.', { code: error.code });
    return [];
  }

  return (data ?? []).map((row): PaymentChannel => {
    const raw = row as Raw;
    return {
      code: text(raw.code),
      name: text(raw.name),
      description: nullableText(raw.description),
      cashKind: text(raw.cash_kind),
      cashKindName: text(raw.cash_kind_name),
      requiresExternalReference: raw.requires_external_reference === true,
      isActive: raw.is_active === true,
      sortOrder: Number(raw.sort_order ?? 0),
    };
  });
}

/**
 * The chart of accounts, with each account's balance.
 *
 * Read for the account pickers on every form and for the Accounts screen.
 * Inactive accounts are returned too, flagged, because a historical expense
 * still names the category it was posted to and a picker that hid it would
 * make that row unreadable.
 */
export async function getLedgerAccounts(options?: {
  readonly type?: AccountType;
  readonly cashOnly?: boolean;
  /**
   * Every account that holds cash of some registered kind, spendable at a
   * counter or not.
   *
   * QA-D2. `cashOnly` means "an account the four cash screens may touch",
   * which is `spendable_at_counter` and so excludes an agent line's float and
   * cash in transit — correctly, for a transfer or an expense. A
   * low-balance floor is the opposite case: an agent line's float is the
   * balance most worth watching, and §11.17 asks for a floor on exactly that.
   */
  readonly anyCashKind?: boolean;
  readonly postableOnly?: boolean;
  readonly activeOnly?: boolean;
}): Promise<readonly LedgerAccountSummary[]> {
  const supabase = await createSupabaseServerClient();

  let query = supabase
    .from('ledger_account_balances')
    .select(
      `account_id, code, name, account_type, cash_kind, branch_id, branch_name, balance, status`,
    )
    .order('code');

  if (options?.type !== undefined) query = query.eq('account_type', options.type);

  // Phase 7, F17. `cashOnly` means "an account the four cash screens may
  // touch" — a transfer, an expense payment, an income receipt and a cash
  // reconciliation — and that is exactly what `assert_cash_account()` admits:
  // a kind the register marks spendable at the counter.
  //
  // This was `query.in('cash_kind', [...CASH_KINDS])` against a four-element
  // array in `lib/domain/finance.ts`. The array was never widened for
  // `agency_float` (Phase 4A) or `in_transit` (Decision A), so it gave the
  // right answer for the wrong reason: those two were excluded because nobody
  // had added them, not because anybody had decided they should be. A
  // seventh kind would have been excluded the same way, silently, and the
  // first sign of it would have been an account missing from a picker.
  //
  // Read from the register, so the picker and the database answer the same
  // question from the same row.
  if (options?.cashOnly === true) {
    const spendable = await getSpendableCashKinds();
    query = query.in('cash_kind', [...spendable]);
  }

  if (options?.anyCashKind === true) query = query.not('cash_kind', 'is', null);

  if (options?.activeOnly === true) query = query.eq('status', 'active');

  const { data, error } = await query;

  if (error !== null) {
    logger.warn('Could not read the chart of accounts.', { code: error.code });
    return [];
  }

  const rows = (data ?? []).map((row): LedgerAccountSummary => {
    const raw = row as Raw;
    return {
      accountId: text(raw.account_id),
      code: text(raw.code),
      name: text(raw.name),
      accountType: accountType(raw.account_type),
      cashKind: cashKind(raw.cash_kind),
      branchId: nullableText(raw.branch_id),
      branchName: nullableText(raw.branch_name),
      balance: money(raw.balance),
      // `ledger_account_balances` does not carry `is_postable`; a heading has
      // no lines and therefore no balance, and the pickers filter by type
      // anyway. Reported as postable so a caller never hides a real account.
      isPostable: true,
      status: text(raw.status) === 'inactive' ? 'inactive' : 'active',
    };
  });

  return rows;
}

/**
 * The postable accounts of one type, for a category picker.
 *
 * Headings are excluded by reading `ledger_accounts` directly rather than the
 * balance view, because `is_postable` is the thing being filtered on and only
 * the table carries it.
 */
export async function getPostableAccounts(
  type: AccountType,
): Promise<readonly LedgerAccountSummary[]> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('ledger_accounts')
    .select('id, code, name, account_type, cash_kind, branch_id, is_postable, status')
    .eq('account_type', type)
    .eq('is_postable', true)
    .eq('status', 'active')
    .order('code');

  if (error !== null) {
    logger.warn('Could not read postable accounts.', { code: error.code, type });
    return [];
  }

  return (data ?? []).map((row): LedgerAccountSummary => {
    const raw = row as Raw;
    return {
      accountId: text(raw.id),
      code: text(raw.code),
      name: text(raw.name),
      accountType: accountType(raw.account_type),
      cashKind: cashKind(raw.cash_kind),
      branchId: nullableText(raw.branch_id),
      branchName: null,
      balance: toUgx(0),
      isPostable: true,
      status: 'active',
    };
  });
}

/**
 * Where the company's money is, per branch.
 *
 * Two reads rather than one. `branch_cash_position` is a row per branch and
 * cash kind, and `branch_liquidity` a row per branch carrying the total; the
 * total is not summed from the rows here, so the two stay independent
 * arithmetic over the same ledger and the reconciliation certificate's
 * comparison of them is a real test rather than a tautology.
 *
 * Phase 7 §10: no cash kind is named. The kinds arrive in the register's own
 * `sort_order`, and a branch that holds none of a kind still carries a zero
 * entry for it, so every branch's table has the same columns.
 */
export async function getCashPositions(): Promise<readonly BranchCashPosition[]> {
  const supabase = await createSupabaseServerClient();

  const [holdings, totals] = await Promise.all([
    supabase
      .from('branch_cash_position')
      .select(
        `branch_id, branch_code, branch_name, cash_kind, cash_kind_name, sort_order, spendable_at_counter, kind_is_active, balance`,
      )
      .order('branch_code')
      .order('sort_order'),
    supabase.from('branch_liquidity').select(`branch_id, total_liquidity`),
  ]);

  if (holdings.error !== null) {
    logger.warn('Could not read the cash position.', { code: holdings.error.code });
    return [];
  }

  if (totals.error !== null) {
    logger.warn('Could not read branch liquidity.', { code: totals.error.code });
    return [];
  }

  const totalByBranch = new Map<string, UgxAmount>(
    (totals.data ?? []).map((row) => {
      const raw = row as Raw;
      return [text(raw.branch_id), money(raw.total_liquidity)] as const;
    }),
  );

  // Grouped in arrival order, so the branches keep `branch_code` order and the
  // holdings keep the register's `sort_order` without a second sort.
  const byBranch = new Map<
    string,
    { position: BranchCashPosition; rows: BranchCashHolding[] }
  >();

  for (const row of holdings.data ?? []) {
    const raw = row as Raw;
    const branchId = text(raw.branch_id);

    let entry = byBranch.get(branchId);
    if (entry === undefined) {
      const rows: BranchCashHolding[] = [];
      entry = {
        rows,
        position: {
          branchId,
          branchCode: text(raw.branch_code),
          branchName: text(raw.branch_name),
          holdings: rows,
          totalLiquidity: totalByBranch.get(branchId) ?? toUgx(0),
        },
      };
      byBranch.set(branchId, entry);
    }

    entry.rows.push({
      cashKind: text(raw.cash_kind),
      name: text(raw.cash_kind_name),
      sortOrder: Number(raw.sort_order ?? 0),
      spendableAtCounter: raw.spendable_at_counter === true,
      kindIsActive: raw.kind_is_active === true,
      balance: money(raw.balance),
    });
  }

  return [...byBranch.values()].map((entry) => entry.position);
}

export async function getTransfers(
  filters: FinanceFilters = {},
): Promise<readonly TransferRow[]> {
  const supabase = await createSupabaseServerClient();

  let query = supabase
    .from('transfer_register')
    .select(
      `id, transfer_number, branch_id, branch_name, transfer_date, amount, status, from_account_name, from_cash_kind, to_account_name, to_cash_kind, external_reference, description, initiated_by_label, approved_by_label, decision_reason`,
    )
    .order('transfer_date', { ascending: false })
    .order('transfer_number', { ascending: false })
    .limit(filters.limit ?? FINANCE_PAGE_SIZE);

  if (filters.from !== undefined) query = query.gte('transfer_date', filters.from);
  if (filters.to !== undefined) query = query.lte('transfer_date', filters.to);
  if (filters.branchId !== undefined) query = query.eq('branch_id', filters.branchId);
  if (filters.status !== undefined) query = query.eq('status', filters.status);

  const { data, error } = await query;

  if (error !== null) {
    logger.warn('Could not read transfers.', { code: error.code });
    return [];
  }

  return (data ?? []).map((row): TransferRow => {
    const raw = row as Raw;
    return {
      id: text(raw.id),
      transferNumber: text(raw.transfer_number),
      branchId: text(raw.branch_id),
      branchName: text(raw.branch_name),
      transferDate: toBusinessDate(text(raw.transfer_date)),
      amount: money(raw.amount),
      status: movementStatus(raw.status),
      fromAccountName: text(raw.from_account_name),
      fromCashKind: cashKind(raw.from_cash_kind),
      toAccountName: text(raw.to_account_name),
      toCashKind: cashKind(raw.to_cash_kind),
      externalReference: nullableText(raw.external_reference),
      description: text(raw.description),
      initiatedByLabel: text(raw.initiated_by_label),
      approvedByLabel: nullableText(raw.approved_by_label),
      decisionReason: nullableText(raw.decision_reason),
    };
  });
}

export async function getExpenses(
  filters: FinanceFilters = {},
): Promise<readonly ExpenseRow[]> {
  const supabase = await createSupabaseServerClient();

  let query = supabase
    .from('expense_register')
    .select(
      `id, expense_number, branch_id, branch_name, expense_date, amount, effective_amount, status, category_code, category_name, payment_account_name, payment_cash_kind, payee, description, external_reference, receipt_path, recorded_by_label, approved_by_label, decision_reason`,
    )
    .order('expense_date', { ascending: false })
    .order('expense_number', { ascending: false })
    .limit(filters.limit ?? FINANCE_PAGE_SIZE);

  if (filters.from !== undefined) query = query.gte('expense_date', filters.from);
  if (filters.to !== undefined) query = query.lte('expense_date', filters.to);
  if (filters.branchId !== undefined) query = query.eq('branch_id', filters.branchId);
  if (filters.status !== undefined) query = query.eq('status', filters.status);
  if (filters.accountId !== undefined) {
    query = query.eq('expense_account_id', filters.accountId);
  }

  const { data, error } = await query;

  if (error !== null) {
    logger.warn('Could not read expenses.', { code: error.code });
    return [];
  }

  return (data ?? []).map((row): ExpenseRow => {
    const raw = row as Raw;
    return {
      id: text(raw.id),
      expenseNumber: text(raw.expense_number),
      branchId: text(raw.branch_id),
      branchName: text(raw.branch_name),
      expenseDate: toBusinessDate(text(raw.expense_date)),
      amount: money(raw.amount),
      effectiveAmount: money(raw.effective_amount),
      status: movementStatus(raw.status),
      categoryCode: text(raw.category_code),
      categoryName: text(raw.category_name),
      paymentAccountName: text(raw.payment_account_name),
      paymentCashKind: cashKind(raw.payment_cash_kind),
      payee: nullableText(raw.payee),
      description: text(raw.description),
      externalReference: nullableText(raw.external_reference),
      receiptPath: nullableText(raw.receipt_path),
      recordedByLabel: text(raw.recorded_by_label),
      approvedByLabel: nullableText(raw.approved_by_label),
      decisionReason: nullableText(raw.decision_reason),
    };
  });
}

export async function getOtherIncome(
  filters: FinanceFilters = {},
): Promise<readonly IncomeRow[]> {
  const supabase = await createSupabaseServerClient();

  let query = supabase
    .from('income_register')
    .select(
      `id, income_number, branch_id, branch_name, income_date, amount, effective_amount, status, category_code, category_name, receiving_account_name, receiving_cash_kind, payer, client_id, client_number, client_name, loan_id, loan_number, description, external_reference, recorded_by_label`,
    )
    .order('income_date', { ascending: false })
    .order('income_number', { ascending: false })
    .limit(filters.limit ?? FINANCE_PAGE_SIZE);

  if (filters.from !== undefined) query = query.gte('income_date', filters.from);
  if (filters.to !== undefined) query = query.lte('income_date', filters.to);
  if (filters.branchId !== undefined) query = query.eq('branch_id', filters.branchId);
  if (filters.status !== undefined) query = query.eq('status', filters.status);
  if (filters.accountId !== undefined) {
    query = query.eq('income_account_id', filters.accountId);
  }

  const { data, error } = await query;

  if (error !== null) {
    logger.warn('Could not read other income.', { code: error.code });
    return [];
  }

  return (data ?? []).map((row): IncomeRow => {
    const raw = row as Raw;
    const status = text(raw.status);
    return {
      id: text(raw.id),
      incomeNumber: text(raw.income_number),
      branchId: text(raw.branch_id),
      branchName: text(raw.branch_name),
      incomeDate: toBusinessDate(text(raw.income_date)),
      amount: money(raw.amount),
      effectiveAmount: money(raw.effective_amount),
      status: (isIncomeStatus(status) ? status : 'posted') satisfies IncomeStatus,
      categoryCode: text(raw.category_code),
      categoryName: text(raw.category_name),
      receivingAccountName: text(raw.receiving_account_name),
      receivingCashKind: cashKind(raw.receiving_cash_kind),
      payer: nullableText(raw.payer),
      clientId: nullableText(raw.client_id),
      clientNumber: nullableText(raw.client_number),
      clientName: nullableText(raw.client_name),
      loanId: nullableText(raw.loan_id),
      loanNumber: nullableText(raw.loan_number),
      description: text(raw.description),
      externalReference: nullableText(raw.external_reference),
      recordedByLabel: text(raw.recorded_by_label),
    };
  });
}

export async function getReconciliations(
  filters: FinanceFilters = {},
): Promise<readonly ReconciliationRow[]> {
  const supabase = await createSupabaseServerClient();

  let query = supabase
    .from('reconciliation_register')
    .select(
      `id, reconciliation_number, branch_id, branch_name, account_code, account_name, cash_kind, business_date, system_balance, counted_balance, variance, status, explanation, performed_by_label, reviewed_by_label, review_notes`,
    )
    .order('business_date', { ascending: false })
    .order('reconciliation_number', { ascending: false })
    .limit(filters.limit ?? FINANCE_PAGE_SIZE);

  if (filters.from !== undefined) query = query.gte('business_date', filters.from);
  if (filters.to !== undefined) query = query.lte('business_date', filters.to);
  if (filters.branchId !== undefined) query = query.eq('branch_id', filters.branchId);
  if (filters.status !== undefined) query = query.eq('status', filters.status);
  if (filters.accountId !== undefined) query = query.eq('account_id', filters.accountId);

  const { data, error } = await query;

  if (error !== null) {
    logger.warn('Could not read reconciliations.', { code: error.code });
    return [];
  }

  return (data ?? []).map((row): ReconciliationRow => {
    const raw = row as Raw;
    const status = text(raw.status);
    return {
      id: text(raw.id),
      reconciliationNumber: text(raw.reconciliation_number),
      branchId: text(raw.branch_id),
      branchName: text(raw.branch_name),
      accountCode: text(raw.account_code),
      accountName: text(raw.account_name),
      cashKind: cashKind(raw.cash_kind),
      businessDate: toBusinessDate(text(raw.business_date)),
      systemBalance: money(raw.system_balance),
      countedBalance: money(raw.counted_balance),
      variance: signed(raw.variance),
      status: (isReconciliationStatus(status)
        ? status
        : 'submitted') satisfies ReconciliationStatus,
      explanation: nullableText(raw.explanation),
      performedByLabel: text(raw.performed_by_label),
      reviewedByLabel: nullableText(raw.reviewed_by_label),
      reviewNotes: nullableText(raw.review_notes),
    };
  });
}

/**
 * The general ledger, optionally narrowed to one account.
 *
 * This is the drill-down behind every financial figure in the system: a
 * balance on a card, a total in a report, a line in the trial balance. It
 * reads `general_ledger`, which is the join of lines, entries, accounts and
 * branches, so nothing here re-derives what a posting meant.
 */
export async function getLedgerLines(
  filters: FinanceFilters & { readonly sourceType?: string } = {},
): Promise<readonly LedgerLine[]> {
  const supabase = await createSupabaseServerClient();

  let query = supabase
    .from('general_ledger')
    .select(
      `line_id, entry_id, entry_number, entry_date, branch_name, source_type, entry_description, account_code, account_name, account_type, debit, credit, signed_amount, memo, loan_id, client_id, reversed_by_entry_id`,
    )
    .order('entry_date', { ascending: false })
    .order('entry_number', { ascending: false })
    .order('line_number', { ascending: true })
    .limit(filters.limit ?? 100);

  if (filters.from !== undefined) query = query.gte('entry_date', filters.from);
  if (filters.to !== undefined) query = query.lte('entry_date', filters.to);
  if (filters.branchId !== undefined) query = query.eq('branch_id', filters.branchId);
  if (filters.accountId !== undefined) query = query.eq('account_id', filters.accountId);
  if (filters.sourceType !== undefined)
    query = query.eq('source_type', filters.sourceType);

  const { data, error } = await query;

  if (error !== null) {
    logger.warn('Could not read the general ledger.', { code: error.code });
    return [];
  }

  return (data ?? []).map((row): LedgerLine => {
    const raw = row as Raw;
    return {
      lineId: text(raw.line_id),
      entryId: text(raw.entry_id),
      entryNumber: text(raw.entry_number),
      entryDate: toBusinessDate(text(raw.entry_date)),
      branchName: text(raw.branch_name),
      sourceType: text(raw.source_type),
      entryDescription: text(raw.entry_description),
      accountCode: text(raw.account_code),
      accountName: text(raw.account_name),
      accountType: accountType(raw.account_type),
      debit: money(raw.debit),
      credit: money(raw.credit),
      signedAmount: signed(raw.signed_amount),
      memo: nullableText(raw.memo),
      loanId: nullableText(raw.loan_id),
      clientId: nullableText(raw.client_id),
      reversedByEntryId: nullableText(raw.reversed_by_entry_id),
    };
  });
}

export interface FinanceSettings {
  readonly transferApprovalThreshold: UgxAmount | null;
  readonly expenseApprovalThreshold: UgxAmount | null;
  readonly allowNegativeCash: boolean;
  readonly reconciliationRequiresReview: boolean;
  readonly lowBalanceCashAtHand: UgxAmount;
  readonly lowBalanceMtn: UgxAmount;
  readonly lowBalanceAirtel: UgxAmount;
  readonly lowBalanceBank: UgxAmount;
}

export async function getFinanceSettings(): Promise<FinanceSettings | null> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('finance_settings')
    .select(
      `transfer_approval_threshold, expense_approval_threshold, allow_negative_cash, reconciliation_requires_review, low_balance_cash_at_hand, low_balance_mtn_mobile_money, low_balance_airtel_money, low_balance_bank`,
    )
    .maybeSingle();

  if (error !== null) {
    logger.warn('Could not read finance settings.', { code: error.code });
    return null;
  }

  if (data === null) return null;

  const raw = data as Raw;

  return {
    transferApprovalThreshold:
      raw.transfer_approval_threshold === null
        ? null
        : money(raw.transfer_approval_threshold),
    expenseApprovalThreshold:
      raw.expense_approval_threshold === null
        ? null
        : money(raw.expense_approval_threshold),
    allowNegativeCash: raw.allow_negative_cash === true,
    reconciliationRequiresReview: raw.reconciliation_requires_review === true,
    lowBalanceCashAtHand: money(raw.low_balance_cash_at_hand),
    lowBalanceMtn: money(raw.low_balance_mtn_mobile_money),
    lowBalanceAirtel: money(raw.low_balance_airtel_money),
    lowBalanceBank: money(raw.low_balance_bank),
  };
}

// ---------------------------------------------------------------------------
// The trial balance
// ---------------------------------------------------------------------------

function normalSide(value: unknown): 'debit' | 'credit' {
  // A CHECK constrains the column against the account type, so an
  // unrecognised side cannot exist. Falling back beats refusing to render the
  // whole statement over one odd row.
  return isNormalSide(value) ? value : 'debit';
}

/**
 * The trial balance: every account's debit and credit totals.
 *
 * Reads `public.trial_balance` and nothing else. The view groups
 * `journal_lines` by account and is declared `security_invoker = true`, so it
 * runs as the caller and Row Level Security decides which journal lines are
 * counted — which is what keeps a reader's branch visibility and their
 * capabilities intact without this function knowing anything about either.
 *
 * `null` on failure rather than an empty statement. A trial balance with no
 * rows and two zero totals would read as "the books are empty and balanced",
 * which is the one answer this page must never give by accident.
 */
export async function getTrialBalance(): Promise<TrialBalanceSummary | null> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('trial_balance')
    .select('code, name, account_type, normal_side, total_debit, total_credit')
    // The view already orders by code; restating it here means the order is
    // the page's own guarantee rather than an implementation detail of the
    // view that a later migration could change without anybody noticing.
    .order('code');

  if (error !== null) {
    logger.warn('Could not read the trial balance.', { code: error.code });
    return null;
  }

  const accounts = (data ?? []).map((row): TrialBalanceAccount => {
    const raw = row as Raw;
    return {
      code: text(raw.code),
      name: text(raw.name),
      accountType: accountType(raw.account_type),
      normalSide: normalSide(raw.normal_side),
      totalDebit: money(raw.total_debit),
      totalCredit: money(raw.total_credit),
    };
  });

  return summariseTrialBalance(accounts);
}

// ---------------------------------------------------------------------------
// Decision A — available funds, confirmation and bank clearance
// ---------------------------------------------------------------------------

/**
 * What each cash account may actually pay out.
 *
 * Reads `cash_account_availability`, which derives booked and pending from
 * the ledger and the restriction register. Nothing here adds anything up: a
 * second derivation of an available balance is a second answer to the one
 * question this whole module exists to settle.
 */
export async function getCashAvailability(): Promise<readonly CashAccountAvailability[]> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('cash_account_availability')
    .select(
      `account_id, code, name, cash_kind, branch_id, booked, pending_confirmation, available, pending_receipts`,
    )
    .order('code');

  if (error !== null) {
    logger.warn('Could not read cash availability.', { code: error.code });
    return [];
  }

  return (data ?? []).map((row): CashAccountAvailability => {
    const raw = row as Raw;
    return {
      accountId: text(raw.account_id),
      code: text(raw.code),
      name: text(raw.name),
      cashKind: text(raw.cash_kind),
      branchId: text(raw.branch_id),
      booked: money(raw.booked),
      pendingConfirmation: money(raw.pending_confirmation),
      available: money(raw.available),
      pendingReceipts: Number(raw.pending_receipts ?? 0),
    };
  });
}

/** Receipts waiting for a second officer to say the money is really there. */
export async function getPendingReceipts(
  limit = FINANCE_PAGE_SIZE,
): Promise<readonly PendingReceiptRow[]> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('cash_receipt_confirmations')
    .select(
      `id, journal_entry_id, account_id, branch_id, amount, source_type, recorded_by_label, created_at`,
    )
    .eq('state', 'pending')
    .order('created_at', { ascending: true })
    .limit(limit);

  if (error !== null) {
    logger.warn('Could not read pending receipts.', { code: error.code });
    return [];
  }

  // The account's name is not on the restriction row — it belongs to the
  // chart — so it is looked up once rather than embedded, which would make
  // the read depend on a foreign-key path PostgREST has to disambiguate.
  const accounts = await getLedgerAccounts();
  const names = new Map(accounts.map((a) => [a.accountId, a.name]));

  return (data ?? []).map((row): PendingReceiptRow => {
    const raw = row as Raw;
    const accountId = text(raw.account_id);
    return {
      id: text(raw.id),
      journalEntryId: text(raw.journal_entry_id),
      accountId,
      accountName: names.get(accountId) ?? 'That account',
      branchId: text(raw.branch_id),
      amount: money(raw.amount),
      sourceType: text(raw.source_type),
      recordedByLabel: text(raw.recorded_by_label),
      createdAt: text(raw.created_at),
    };
  });
}

/** Cash taken to the bank, and what the bank did with it. */
export async function getBankDeposits(
  limit = FINANCE_PAGE_SIZE,
): Promise<readonly BankDepositRow[]> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('bank_deposits')
    .select(
      `id, deposit_number, branch_id, amount, deposit_date, status, from_account_id, bank_account_id, bank_reference, bank_value_date, description, recorded_by_label, verified_by_label, investigation_reason`,
    )
    .order('deposit_date', { ascending: false })
    .order('deposit_number', { ascending: false })
    .limit(limit);

  if (error !== null) {
    logger.warn('Could not read bank deposits.', { code: error.code });
    return [];
  }

  return (data ?? []).map((row): BankDepositRow => {
    const raw = row as Raw;
    return {
      id: text(raw.id),
      depositNumber: text(raw.deposit_number),
      branchId: text(raw.branch_id),
      amount: money(raw.amount),
      depositDate: text(raw.deposit_date),
      status: text(raw.status) as BankDepositStatus,
      fromAccountId: text(raw.from_account_id),
      bankAccountId: text(raw.bank_account_id),
      bankReference: nullableText(raw.bank_reference),
      bankValueDate: nullableText(raw.bank_value_date),
      description: nullableText(raw.description),
      recordedByLabel: text(raw.recorded_by_label),
      verifiedByLabel: nullableText(raw.verified_by_label),
      investigationReason: nullableText(raw.investigation_reason),
    };
  });
}

// ---------------------------------------------------------------------------
// Operational task 3: capital introduced into the business
//
// Reads `capital_funding_register`, a `security_invoker` view, so the
// `capital:view` capability and the branch rule are the reader's own.
// ---------------------------------------------------------------------------

export async function getCapitalFundings(
  limit = FINANCE_PAGE_SIZE,
): Promise<readonly CapitalFundingRow[]> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('capital_funding_register')
    .select('*')
    .order('funded_on', { ascending: false })
    .order('funding_number', { ascending: false })
    .limit(limit);

  if (error !== null) {
    logger.warn('Could not read capital fundings.', { code: error.code });
    return [];
  }

  return (data ?? []).map((row): CapitalFundingRow => {
    const raw = row as Raw;
    return {
      fundingId: text(raw.funding_id),
      fundingNumber: text(raw.funding_number),
      branchId: text(raw.branch_id),
      branchCode: text(raw.branch_code),
      branchName: text(raw.branch_name),
      fundingKind: isCapitalFundingKind(raw.funding_kind) ? raw.funding_kind : 'equity',
      amount: money(raw.amount),
      funderName: text(raw.funder_name),
      interestRateBps:
        typeof raw.interest_rate_bps === 'number' ? raw.interest_rate_bps : null,
      repaymentDueOn: nullableText(raw.repayment_due_on),
      fundedOn: text(raw.funded_on),
      evidenceKind: isCapitalEvidenceKind(raw.evidence_kind)
        ? raw.evidence_kind
        : 'other',
      evidenceReference: text(raw.evidence_reference),
      description: nullableText(raw.description),
      status: isCapitalFundingStatus(raw.status) ? raw.status : 'submitted',
      destinationAccountCode: text(raw.destination_account_code),
      destinationAccountName: text(raw.destination_account_name),
      capitalAccountCode: text(raw.capital_account_code),
      capitalAccountName: text(raw.capital_account_name),
      recordedByLabel: text(raw.recorded_by_label),
      recordedBy: nullableText(raw.recorded_by),
      recordedAt: nullableText(raw.recorded_at),
      verifiedByLabel: nullableText(raw.verified_by_label),
      verifiedBy: nullableText(raw.verified_by),
      verifiedAt: nullableText(raw.verified_at),
      verificationNote: nullableText(raw.verification_note),
      rejectedByLabel: nullableText(raw.rejected_by_label),
      rejectionReason: nullableText(raw.rejection_reason),
      reversedByLabel: nullableText(raw.reversed_by_label),
      reversalReason: nullableText(raw.reversal_reason),
      journalEntryNumber: nullableText(raw.journal_entry_number),
      journalEntryDate: nullableText(raw.journal_entry_date),
    };
  });
}

/**
 * The position, from the rows that actually posted.
 *
 * Summed here rather than by the database, which is the one exception this
 * module's header allows itself and needs justifying. The alternative is a
 * second view whose only job is two `sum`s over a table the caller has just
 * read in full; the rows are already in hand, bounded by the page size, and
 * the arithmetic is integral.
 *
 * What makes it safe is the filter: only `verified` rows count. A submitted
 * funding has posted nothing and a rejected or reversed one is not capital
 * the business holds, so including either would make this figure disagree
 * with the ledger. If the register is ever paged, this has to move into the
 * database — a total over one page is not a total.
 */
export function summariseCapital(rows: readonly CapitalFundingRow[]): CapitalPosition {
  let equity = 0;
  let borrowings = 0;
  let awaiting = 0;

  for (const row of rows) {
    if (row.status === 'submitted') awaiting += 1;
    if (row.status !== 'verified') continue;
    if (row.fundingKind === 'equity') equity += row.amount;
    else borrowings += row.amount;
  }

  return {
    equity: toUgx(equity),
    borrowings: toUgx(borrowings),
    total: toUgx(equity + borrowings),
    awaitingVerification: awaiting,
  };
}

/**
 * The accounts capital may be credited to, split by what they mean.
 *
 * Read from `ledger_accounts` rather than hard-coded, because the business
 * may add a second owner's capital account or a third borrowing line without
 * a code change — `capital_funding_accounts_guard()` validates the series,
 * not the specific code.
 */
export async function getCapitalAccountOptions(): Promise<{
  readonly equity: readonly LedgerAccountOption[];
  readonly borrowings: readonly LedgerAccountOption[];
}> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('ledger_accounts')
    .select('id, code, name, account_type')
    .eq('is_postable', true)
    .eq('status', 'active')
    .order('code');

  if (error !== null) {
    logger.warn('Could not read the capital accounts.', { code: error.code });
    return { equity: [], borrowings: [] };
  }

  const equity: LedgerAccountOption[] = [];
  const borrowings: LedgerAccountOption[] = [];

  for (const row of data ?? []) {
    const raw = row as Raw;
    const code = text(raw.code);
    const option: LedgerAccountOption = {
      id: text(raw.id),
      code,
      name: text(raw.name),
    };
    if (raw.account_type === 'equity' && code.startsWith('3')) equity.push(option);
    if (raw.account_type === 'liability' && code.startsWith('23')) {
      borrowings.push(option);
    }
  }

  return { equity, borrowings };
}

/**
 * How many *other* active members of staff hold a capital capability.
 *
 * ## Why a screen needs to know this
 *
 * The capital functions refuse a self-approval while somebody else could have
 * done it, and allow one when nobody could — `capital_sole_authorized_officer()`
 * in migration `20261209000100` is the database's side of exactly this
 * question. The screen asks it so it can offer the control that will work:
 *
 *   * others exist → the officer who recorded an entry is told that a
 *     colleague must check it, and the button is withheld rather than offered
 *     and refused;
 *   * nobody else → the sole authorized officer is offered "Verify and post"
 *     on their own entry, because that is now what the database will accept.
 *
 * Counts active profiles other than `excludeProfileId` holding a role that
 * carries `permissionKey` — `capital:verify` for checking and rejecting,
 * `capital:reverse` for reversing. Readable by the same people who can reach
 * the form: `users:view` is held by exactly the two roles that hold
 * `capital:record`. On any read failure it returns `null`, and the caller
 * treats that as "cannot tell": the control is offered and the database
 * remains the arbiter, because withholding it on a failed count would hide a
 * route that works.
 */
export async function countOtherCapitalVerifiers(
  excludeProfileId: string,
  permissionKey: 'capital:verify' | 'capital:reverse' = 'capital:verify',
): Promise<number | null> {
  const supabase = await createSupabaseServerClient();

  const { data: roles, error: roleError } = await supabase
    .from('role_permissions')
    .select('role_key')
    .eq('permission_key', permissionKey);

  if (roleError !== null) {
    logger.warn('Could not read which roles carry a capital capability.', {
      code: roleError.code,
      permissionKey,
    });
    return null;
  }

  const verifyingRoles = (roles ?? []).map((row) => row.role_key);
  if (verifyingRoles.length === 0) return 0;

  const { data, error } = await supabase
    .from('user_roles')
    // The foreign key is named on purpose. `user_roles` has two references
    // to `profiles` — `profile_id` and `granted_by` — so an unqualified
    // embed is ambiguous and PostgREST refuses the whole request with
    // PGRST201. It did, on every render of this screen, and the only visible
    // symptom was the screen never knowing whether a second officer existed:
    // the failure returns null, which the caller treats as "could not tell".
    // Found by the browser suite, which is the only thing that could have
    // found it. `lib/data/payments.ts` already names its constraint for the
    // same reason.
    .select('profile_id, profiles!user_roles_profile_id_fkey!inner(status)')
    .in('role_key', verifyingRoles)
    .eq('profiles.status', 'active')
    .neq('profile_id', excludeProfileId);

  if (error !== null) {
    logger.warn('Could not count the staff who hold a capital capability.', {
      code: error.code,
      permissionKey,
    });
    return null;
  }

  // One profile may hold two verifying roles; the question is how many
  // *people* there are.
  return new Set((data ?? []).map((row) => row.profile_id)).size;
}

// ---------------------------------------------------------------------------
// The payment registries (Phase 7, F17)
//
// `getCashAccountKinds` and `getPaymentChannels` above answer "what is the
// vocabulary right now" — active rows, codes and labels, read by every
// operational screen. These three readers answer a different question, asked
// only by the register screen: what does the register hold, including what
// has been retired, and who changed it.
//
// They report a failure rather than an empty list, through the same shape the
// agency readers use. A configuration screen that rendered "no payment
// channels" because the read was refused would be telling the Owner the
// business cannot take money, which is a statement about the business
// produced by a query that never ran.
// ---------------------------------------------------------------------------

/** One cash kind, as the register screen shows it. */
export interface CashAccountKindRow {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly description: string | null;
  readonly accountCodePrefix: string;
  readonly branchProvisioned: boolean;
  readonly singleAccountPerBranch: boolean;
  readonly confirmsReceipts: boolean;
  readonly spendableAtCounter: boolean;
  /**
   * The `finance_settings` column that owns this kind's floor, where one
   * does. Non-null for the five Phase 8 settings columns, and the reason
   * `set_low_balance_threshold` refuses a kind-level floor for them: the
   * settings form is the write path, and this screen points at it rather
   * than offering a second one (§12).
   */
  readonly settingsColumn: string | null;
  readonly isActive: boolean;
  readonly isSystem: boolean;
  readonly sortOrder: number;
  /** Channels, ledger accounts and branches that would be affected by a change. */
  readonly activeChannelCount: number;
  readonly activeAccountCount: number;
  readonly provisionedBranchCount: number;
  /** Null where no floor is set, which is not the same as a floor of zero. */
  readonly lowBalanceThreshold: UgxAmount | null;
}

/** One payment channel, as the register screen shows it. */
export interface PaymentChannelRow {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly description: string | null;
  readonly cashKind: string;
  readonly cashKindName: string;
  /**
   * Whether the kind this channel settles into is itself still active. A
   * channel pointed at a retired kind is the one combination the screen has
   * to call out: it would take money into an account nobody may open.
   */
  readonly cashKindIsActive: boolean;
  readonly requiresExternalReference: boolean;
  readonly isActive: boolean;
  readonly isSystem: boolean;
  readonly sortOrder: number;
}

/** One entry in the registries' shared audit trail. */
export interface PaymentRegistryRevision {
  readonly id: string;
  readonly registry: string;
  readonly code: string;
  readonly revision: number;
  readonly action: string;
  readonly changedAt: string;
  readonly changedByName: string | null;
  readonly reason: string | null;
  readonly previousName: string | null;
  readonly newName: string | null;
  readonly previousCashKind: string | null;
  readonly newCashKind: string | null;
  readonly previousThreshold: UgxAmount | null;
  readonly newThreshold: UgxAmount | null;
  readonly previousIsActive: boolean | null;
  readonly newIsActive: boolean | null;
}

function flag(value: unknown): boolean {
  return value === true;
}

function nullableMoney(value: unknown): UgxAmount | null {
  return value === null || value === undefined ? null : money(value);
}

function nullableFlag(value: unknown): boolean | null {
  return value === null || value === undefined ? null : value === true;
}

/** Every cash kind, retired ones included, as the register screen shows them. */
export async function getCashAccountKindRegister(): Promise<
  AgencyRows<CashAccountKindRow>
> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('cash_account_kind_register')
    .select(
      'id, code, name, description, account_code_prefix, branch_provisioned, single_account_per_branch, confirms_receipts, spendable_at_counter, settings_column, is_active, is_system, sort_order, active_channel_count, active_account_count, provisioned_branch_count, low_balance_threshold',
    )
    .order('sort_order')
    .order('code');

  if (error !== null || data === null) {
    return financeReadFailure('the cash account kinds', error);
  }

  return {
    ok: true,
    rows: data.map((row): CashAccountKindRow => {
      const raw = row as Raw;
      return {
        id: text(raw.id),
        code: text(raw.code),
        name: text(raw.name),
        description: nullableText(raw.description),
        accountCodePrefix: text(raw.account_code_prefix),
        branchProvisioned: flag(raw.branch_provisioned),
        singleAccountPerBranch: flag(raw.single_account_per_branch),
        confirmsReceipts: flag(raw.confirms_receipts),
        spendableAtCounter: flag(raw.spendable_at_counter),
        settingsColumn: nullableText(raw.settings_column),
        isActive: flag(raw.is_active),
        isSystem: flag(raw.is_system),
        sortOrder: Number(raw.sort_order ?? 0),
        activeChannelCount: Number(raw.active_channel_count ?? 0),
        activeAccountCount: Number(raw.active_account_count ?? 0),
        provisionedBranchCount: Number(raw.provisioned_branch_count ?? 0),
        lowBalanceThreshold: nullableMoney(raw.low_balance_threshold),
      };
    }),
  };
}

/**
 * One cash account's own low-balance floor.
 *
 * QA-D2. `cash_account_kind_register.low_balance_threshold` reports the
 * kind-level floor only — `where t.account_id is null` — so an account's own
 * figure appeared on no screen at all, even though `notify_low_float()` has
 * read it in preference to its kind's since F17.
 */
export interface AccountLowBalanceFloorRow {
  readonly id: string;
  readonly cashKind: string;
  readonly accountId: string;
  readonly threshold: UgxAmount;
  readonly note: string | null;
}

/**
 * The floors set against a single account rather than a whole kind.
 *
 * The account is returned by id and named by the caller from the chart it has
 * already read, rather than embedded here: naming it through PostgREST would
 * read `ledger_accounts` on a screen whose capability is `finance:settings`,
 * and the one caller needs that same list for its account picker anyway.
 */
export async function getAccountLowBalanceFloors(): Promise<
  AgencyRows<AccountLowBalanceFloorRow>
> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('finance_low_balance_thresholds')
    .select('id, cash_kind, account_id, threshold, note')
    .not('account_id', 'is', null)
    .order('cash_kind');

  if (error !== null || data === null) {
    return financeReadFailure('the floors set for individual accounts', error);
  }

  return {
    ok: true,
    rows: data.map((row): AccountLowBalanceFloorRow => {
      const raw = row as Raw;
      return {
        id: text(raw.id),
        cashKind: text(raw.cash_kind),
        accountId: text(raw.account_id),
        threshold: money(raw.threshold),
        note: nullableText(raw.note),
      };
    }),
  };
}

/** Every payment channel, retired ones included. */
export async function getPaymentChannelRegister(): Promise<
  AgencyRows<PaymentChannelRow>
> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('payment_channel_register')
    .select(
      'id, code, name, description, cash_kind, cash_kind_name, cash_kind_is_active, requires_external_reference, is_active, is_system, sort_order',
    )
    .order('sort_order')
    .order('code');

  if (error !== null || data === null) {
    return financeReadFailure('the payment channels', error);
  }

  return {
    ok: true,
    rows: data.map((row): PaymentChannelRow => {
      const raw = row as Raw;
      return {
        id: text(raw.id),
        code: text(raw.code),
        name: text(raw.name),
        description: nullableText(raw.description),
        cashKind: text(raw.cash_kind),
        cashKindName: text(raw.cash_kind_name),
        cashKindIsActive: flag(raw.cash_kind_is_active),
        requiresExternalReference: flag(raw.requires_external_reference),
        isActive: flag(raw.is_active),
        isSystem: flag(raw.is_system),
        sortOrder: Number(raw.sort_order ?? 0),
      };
    }),
  };
}

/**
 * The registries' audit trail, newest first.
 *
 * One table for all three registries, so one reader. `limit` keeps the
 * screen's last section finite; the table is append-only and never pruned,
 * because it is the record of who changed a cash mapping and why.
 */
export async function getPaymentRegistryRevisions(
  limit = 40,
): Promise<AgencyRows<PaymentRegistryRevision>> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('payment_registry_history')
    .select(
      'id, registry, code, revision, action, changed_at, changed_by_name, reason, previous_name, new_name, previous_cash_kind, new_cash_kind, previous_threshold, new_threshold, previous_is_active, new_is_active',
    )
    .order('changed_at', { ascending: false })
    .order('revision', { ascending: false })
    .limit(limit);

  if (error !== null || data === null) {
    return financeReadFailure('the payment registry history', error);
  }

  return {
    ok: true,
    rows: data.map((row): PaymentRegistryRevision => {
      const raw = row as Raw;
      return {
        id: text(raw.id),
        registry: text(raw.registry),
        code: text(raw.code),
        revision: Number(raw.revision ?? 0),
        action: text(raw.action),
        changedAt: text(raw.changed_at),
        changedByName: nullableText(raw.changed_by_name),
        reason: nullableText(raw.reason),
        previousName: nullableText(raw.previous_name),
        newName: nullableText(raw.new_name),
        previousCashKind: nullableText(raw.previous_cash_kind),
        newCashKind: nullableText(raw.new_cash_kind),
        previousThreshold: nullableMoney(raw.previous_threshold),
        newThreshold: nullableMoney(raw.new_threshold),
        previousIsActive: nullableFlag(raw.previous_is_active),
        newIsActive: nullableFlag(raw.new_is_active),
      };
    }),
  };
}

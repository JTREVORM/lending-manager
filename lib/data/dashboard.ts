import 'server-only';

import { logger } from '@/lib/logger';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { toBusinessDate, type BusinessDate } from '@/lib/domain/datetime';
import { sumUgx, toUgx, type UgxAmount } from '@/lib/domain/money';
import { isPaymentMethod, type PaymentMethod } from '@/lib/domain/payment';
import type { CashAccountAvailability } from '@/lib/domain/finance';
import { summariseLendingFunds, type LendingFundsPosition } from '@/lib/domain/funds';
import { isDelinquencyState, type DelinquencyState } from '@/lib/domain/delinquency';
import {
  isCollectionStatus,
  resolvePageRequest,
  takePage,
  pageWindow,
  type CollectionStatus,
  type Paged,
} from '@/lib/domain/reporting';

/**
 * The status `restate_loan_agreement` leaves on a withdrawn agreement.
 *
 * A withdrawn record's receivable has already been released on the ledger and
 * its repayments carried onto the corrected agreement, so it is not live
 * lending and must not appear on a dashboard that reports the live book. It
 * stays readable on the loan's own file, which is where an audit looks.
 */
const WITHDRAWN_LOAN_STATUS = 'restated';

/**
 * Reading the dashboards.
 *
 * ## Every figure is read, none is computed
 *
 * `dashboard_portfolio_summary` and `dashboard_collection_summary` are
 * database views that aggregate `loans`, `loan_balances`, `loan_delinquency`
 * and the payment ledger. This module converts their columns into typed
 * values and does nothing else — no addition, no apportioning, no ratios.
 *
 * That is not fastidiousness. A dashboard card that computed its own total
 * would be a second answer to a question the ledger has already answered, and
 * the first time the two disagreed, the business would have no way to tell
 * which was wrong. So the rule is that a card displays a column.
 *
 * ## Under the caller's own policies
 *
 * Every query uses the ordinary server client, so Row Level Security applies.
 * The summary views are `security_invoker`: a caller sees aggregates over the
 * rows their policies admit, not over the whole table. Nothing here uses the
 * privileged client, and a business-wide figure is business-wide only because
 * the caller is entitled to every row in it.
 *
 * ## Reading a dashboard writes nothing
 *
 * Including no penalty. A loan past its grace deadline contributes to
 * `loans_penalty_pending` and its projected charge is labelled pending; the
 * charge is written by the next transaction that touches the loan. Phase 7
 * made reads side-effect free and Phase 8 keeps them that way.
 */

type Raw = Readonly<Record<string, unknown>>;

function text(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  if (typeof value === 'boolean') return String(value);
  return '';
}

function money(value: unknown): UgxAmount {
  return toUgx(Number(value ?? 0));
}

function count(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function nullableDate(value: unknown): BusinessDate | null {
  return value === null || value === undefined ? null : toBusinessDate(text(value));
}

// ---------------------------------------------------------------------------
// The portfolio summary
// ---------------------------------------------------------------------------

export interface PortfolioSummary {
  readonly businessDate: BusinessDate;

  readonly totalClients: number;
  readonly activeClients: number;
  readonly inactiveClients: number;
  readonly suspendedClients: number;
  readonly blacklistedClients: number;
  readonly archivedClients: number;
  readonly clientsWithActiveLoan: number;

  readonly loansTotal: number;
  readonly loansDraft: number;
  readonly loansPendingApproval: number;
  readonly loansApproved: number;
  readonly loansActive: number;
  readonly loansCleared: number;
  readonly loansCancelled: number;

  readonly principalDisbursed: UgxAmount;
  readonly contractualInterest: UgxAmount;
  readonly contractualExpected: UgxAmount;

  readonly contractCollected: UgxAmount;
  readonly principalCollected: UgxAmount;
  readonly interestCollected: UgxAmount;
  readonly penaltyCollected: UgxAmount;
  readonly totalCollected: UgxAmount;
  readonly postedPaymentTotal: UgxAmount;

  readonly contractualOutstanding: UgxAmount;
  readonly principalOutstanding: UgxAmount;
  readonly interestOutstanding: UgxAmount;
  readonly penaltyAssessed: UgxAmount;
  readonly penaltyOutstanding: UgxAmount;
  readonly totalOutstanding: UgxAmount;

  /** Mutually exclusive: these partition the disbursed book exactly. */
  readonly byState: Readonly<Record<DelinquencyState, number>>;
  readonly loansWithSchedule: number;

  /** Overlapping measures — a loan may be counted in more than one. */
  readonly loansWithArrears: number;
  readonly loansPenalised: number;
  readonly loansPenaltyPending: number;

  readonly arrearsTotal: UgxAmount;
  readonly dueTodayTotal: UgxAmount;
  readonly currentDueTotal: UgxAmount;
}

const PORTFOLIO_COLUMNS = `
  business_date, total_clients, active_clients, inactive_clients, suspended_clients,
  blacklisted_clients, archived_clients, clients_with_active_loan,
  loans_total, loans_draft, loans_pending_approval, loans_approved, loans_active,
  loans_cleared, loans_cancelled, principal_disbursed, contractual_interest,
  contractual_expected, contract_collected, principal_collected, interest_collected,
  penalty_collected, total_collected, posted_payment_total, contractual_outstanding,
  principal_outstanding, interest_outstanding, penalty_assessed, penalty_outstanding,
  total_outstanding, loans_with_schedule, loans_state_current, loans_state_due_today,
  loans_state_in_arrears, loans_state_grace_period, loans_state_expired_unpaid,
  loans_state_penalty_due, loans_state_cleared, loans_with_arrears, loans_penalised,
  loans_penalty_pending, arrears_total, due_today_total, current_due_total
`;

/**
 * The business-wide position.
 *
 * Returns `null` when it cannot be read, and the caller shows an explanation
 * rather than zeroes. A dashboard of zeroes that means "the query failed" is
 * indistinguishable from one that means "the business has lent nothing", and
 * the two call for very different reactions.
 */
export async function getPortfolioSummary(): Promise<PortfolioSummary | null> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('dashboard_portfolio_summary')
    .select(PORTFOLIO_COLUMNS)
    .maybeSingle();

  if (error !== null) {
    logger.warn('Could not read the portfolio summary.', { code: error.code });
    return null;
  }

  if (data === null) return null;

  const row = data as Raw;

  return {
    businessDate: toBusinessDate(text(row.business_date)),

    totalClients: count(row.total_clients),
    activeClients: count(row.active_clients),
    inactiveClients: count(row.inactive_clients),
    suspendedClients: count(row.suspended_clients),
    blacklistedClients: count(row.blacklisted_clients),
    archivedClients: count(row.archived_clients),
    clientsWithActiveLoan: count(row.clients_with_active_loan),

    loansTotal: count(row.loans_total),
    loansDraft: count(row.loans_draft),
    loansPendingApproval: count(row.loans_pending_approval),
    loansApproved: count(row.loans_approved),
    loansActive: count(row.loans_active),
    loansCleared: count(row.loans_cleared),
    loansCancelled: count(row.loans_cancelled),

    principalDisbursed: money(row.principal_disbursed),
    contractualInterest: money(row.contractual_interest),
    contractualExpected: money(row.contractual_expected),

    contractCollected: money(row.contract_collected),
    principalCollected: money(row.principal_collected),
    interestCollected: money(row.interest_collected),
    penaltyCollected: money(row.penalty_collected),
    totalCollected: money(row.total_collected),
    postedPaymentTotal: money(row.posted_payment_total),

    contractualOutstanding: money(row.contractual_outstanding),
    principalOutstanding: money(row.principal_outstanding),
    interestOutstanding: money(row.interest_outstanding),
    penaltyAssessed: money(row.penalty_assessed),
    penaltyOutstanding: money(row.penalty_outstanding),
    totalOutstanding: money(row.total_outstanding),

    byState: {
      current: count(row.loans_state_current),
      due_today: count(row.loans_state_due_today),
      in_arrears: count(row.loans_state_in_arrears),
      grace_period: count(row.loans_state_grace_period),
      expired_unpaid: count(row.loans_state_expired_unpaid),
      penalty_due: count(row.loans_state_penalty_due),
      cleared: count(row.loans_state_cleared),
    },
    loansWithSchedule: count(row.loans_with_schedule),

    loansWithArrears: count(row.loans_with_arrears),
    loansPenalised: count(row.loans_penalised),
    loansPenaltyPending: count(row.loans_penalty_pending),

    arrearsTotal: money(row.arrears_total),
    dueTodayTotal: money(row.due_today_total),
    currentDueTotal: money(row.current_due_total),
  };
}

// ---------------------------------------------------------------------------
// The business's own money — what it may lend, and what it has spent
// ---------------------------------------------------------------------------

/**
 * What the business holds, awaits confirmation of, and may lend out.
 *
 * Two reads, in sequence rather than together: the availability view, and the
 * cash-kind register that says which kinds are spendable at the counter. The
 * register is a six-row table on an index, so the second read costs almost
 * nothing, and running them one after the other keeps this function inside
 * the dashboard's single concurrency slot instead of quietly doubling it.
 *
 * `null` when either read fails, and not an empty position. An Owner with no
 * lending funds and an Owner whose figures could not be read need very
 * different reactions, and the dashboard says which it is — a zero here would
 * read as "there is no money", which is the one answer this card must never
 * give by accident.
 *
 * Needs `ledger:view` **and** `receipts:view`. Without the first the
 * availability view returns no rows; without the second it returns rows whose
 * `pending_confirmation` is nought, so `available` would equal the ledger
 * balance and the figure would overstate what may be paid out. The dashboard
 * asks for this section only from a caller holding both.
 */
export async function getLendingFunds(): Promise<LendingFundsPosition | null> {
  const supabase = await createSupabaseServerClient();

  const availability = await supabase
    .from('cash_account_availability')
    .select('cash_kind, booked, pending_confirmation, available, pending_receipts')
    .eq('status', 'active');

  if (availability.error !== null) {
    logger.warn('Could not read cash availability for the dashboard.', {
      code: availability.error.code,
    });
    return null;
  }

  const kinds = await supabase
    .from('cash_account_kinds')
    .select('code')
    .eq('is_active', true)
    .eq('spendable_at_counter', true);

  if (kinds.error !== null) {
    logger.warn('Could not read the spendable cash kinds for the dashboard.', {
      code: kinds.error.code,
    });
    return null;
  }

  const accounts: CashAccountAvailability[] = (availability.data ?? []).map((row) => {
    const raw = row as Raw;
    return {
      // The summary adds up amounts and reads `cashKind`; the identity columns
      // are not selected, so they are not invented here either.
      accountId: '',
      code: '',
      name: '',
      cashKind: text(raw.cash_kind),
      branchId: '',
      booked: money(raw.booked),
      pendingConfirmation: money(raw.pending_confirmation),
      available: money(raw.available),
      pendingReceipts: count(raw.pending_receipts),
    };
  });

  return summariseLendingFunds(
    accounts,
    (kinds.data ?? []).map((row) => text((row as Raw).code)),
  );
}

/**
 * What the business has spent, from the general ledger.
 *
 * The net of every expense account: everything debited to it less everything
 * credited back. `ledger_account_balances` has already signed it the way an
 * expense account is read, so a reversal — which credits the same account —
 * lowers this figure without anything here knowing that a reversal happened.
 *
 * Not the expense register. `expense_register` is a page of recent rows under
 * a limit, and summing a page would understate the total the moment there
 * were more expenses than the page holds. This is the ledger's own answer.
 *
 * `null` on failure, for the same reason as every other figure on this page.
 */
export async function getTotalExpenses(): Promise<UgxAmount | null> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('ledger_account_balances')
    .select('balance')
    .eq('account_type', 'expense');

  if (error !== null) {
    logger.warn('Could not read the expense total.', { code: error.code });
    return null;
  }

  return sumUgx((data ?? []).map((row) => money((row as Raw).balance)));
}

// ---------------------------------------------------------------------------
// Today
// ---------------------------------------------------------------------------

/** What one payment channel took today. */
export interface MethodReceipts {
  readonly code: string;
  /**
   * The channel's registered name. A payment taken under a code that is no
   * longer registered reports under the code itself rather than vanishing —
   * Phase 7 §8: history is not rewritten by a deregistration.
   */
  readonly name: string;
  readonly amount: UgxAmount;
  readonly payments: number;
}

export interface CollectionSummary {
  readonly businessDate: BusinessDate;

  /** The day's target as it stood this morning. */
  readonly expectedToday: UgxAmount;
  /** What is still uncovered of today's collections, right now. */
  readonly remainingToday: UgxAmount;
  readonly loansDueToday: number;
  readonly clientsDueToday: number;
  readonly loansSettledToday: number;

  /** Posted payments received today, reversals excluded. */
  readonly collectedToday: UgxAmount;
  readonly paymentsToday: number;
  readonly clientsPayingToday: number;

  /**
   * Today's receipts split by payment channel, in the register's order.
   *
   * Phase 7 §10: a list, not four fields. `cash_received`, `mtn_received`,
   * `airtel_received` and `bank_received` named four channels, so a fifth
   * one's receipts landed in `collectedToday` and in none of them, and the
   * four quietly stopped summing to the whole. These entries always sum to
   * `collectedToday`, whatever is registered.
   *
   * Only channels that took money today appear. A tile reading zero for a
   * channel nobody used is noise on a daily dashboard.
   */
  readonly byMethod: readonly MethodReceipts[];

  readonly principalCollected: UgxAmount;
  readonly interestCollected: UgxAmount;
  readonly penaltyCollected: UgxAmount;

  readonly reversedTodayAmount: UgxAmount;
  readonly reversedTodayCount: number;
}

const COLLECTION_COLUMNS = `
  business_date, expected_today, remaining_today, loans_due_today, clients_due_today,
  loans_settled_today, collected_today, payments_today, clients_paying_today,
  principal_collected, interest_collected, penalty_collected,
  reversed_today_amount, reversed_today_count
`;

export async function getCollectionSummary(): Promise<CollectionSummary | null> {
  const supabase = await createSupabaseServerClient();

  const [summary, split] = await Promise.all([
    supabase
      .from('dashboard_collection_summary')
      .select(COLLECTION_COLUMNS)
      .maybeSingle(),
    supabase
      .from('dashboard_collection_by_method')
      .select('payment_method, method_name, amount, payments')
      .order('sort_order'),
  ]);

  if (summary.error !== null) {
    logger.warn("Could not read today's collection summary.", {
      code: summary.error.code,
    });
    return null;
  }

  if (summary.data === null) return null;

  // A failed split is not a failed summary: the totals are still true, and a
  // dashboard that showed nothing because one breakdown would not load would
  // be the worse answer. Logged, and the tiles simply do not appear.
  if (split.error !== null) {
    logger.warn("Could not read today's split by payment channel.", {
      code: split.error.code,
    });
  }

  const byMethod: readonly MethodReceipts[] = (split.data ?? []).map(
    (methodRow): MethodReceipts => {
      const raw = methodRow as Raw;
      return {
        code: text(raw.payment_method),
        name: text(raw.method_name),
        amount: money(raw.amount),
        payments: count(raw.payments),
      };
    },
  );

  const row = summary.data as Raw;

  return {
    businessDate: toBusinessDate(text(row.business_date)),

    expectedToday: money(row.expected_today),
    remainingToday: money(row.remaining_today),
    loansDueToday: count(row.loans_due_today),
    clientsDueToday: count(row.clients_due_today),
    loansSettledToday: count(row.loans_settled_today),

    collectedToday: money(row.collected_today),
    paymentsToday: count(row.payments_today),
    clientsPayingToday: count(row.clients_paying_today),

    byMethod,

    principalCollected: money(row.principal_collected),
    interestCollected: money(row.interest_collected),
    penaltyCollected: money(row.penalty_collected),

    reversedTodayAmount: money(row.reversed_today_amount),
    reversedTodayCount: count(row.reversed_today_count),
  };
}

// ---------------------------------------------------------------------------
// Today's collection sheet
// ---------------------------------------------------------------------------

export type { CollectionStatus };

export interface CollectionSheetRow {
  readonly loanId: string;
  readonly loanNumber: string;
  readonly loanStatus: string;
  readonly clientId: string;
  readonly clientNumber: string;
  readonly clientName: string;
  readonly clientPhone: string;
  readonly installmentNumber: number;
  readonly scheduledAmount: UgxAmount;
  readonly expectedToday: UgxAmount;
  readonly collectedToday: UgxAmount;
  readonly paymentsToday: number;
  readonly remainingToday: UgxAmount;
  readonly arrearsAmount: UgxAmount;
  readonly currentDue: UgxAmount;
  readonly totalOutstanding: UgxAmount;
  readonly daysPastDue: number;
  readonly missedInstallmentCount: number;
  readonly state: DelinquencyState;
  readonly collectionStatus: CollectionStatus;
}

const SHEET_COLUMNS = `
  loan_id, loan_number, loan_status, client_id, client_number, client_name,
  client_phone, business_date, installment_number, scheduled_amount, expected_today,
  collected_today, payments_today, remaining_today, arrears_amount, current_due,
  total_outstanding, days_past_due, missed_installment_count, delinquency_state,
  collection_status
`;

function toSheetRow(row: Raw): CollectionSheetRow {
  const rawState = row.delinquency_state;
  const rawStatus = row.collection_status;

  return {
    loanId: text(row.loan_id),
    loanNumber: text(row.loan_number),
    loanStatus: text(row.loan_status),
    clientId: text(row.client_id),
    clientNumber: text(row.client_number),
    clientName: text(row.client_name),
    clientPhone: text(row.client_phone),
    installmentNumber: count(row.installment_number),
    scheduledAmount: money(row.scheduled_amount),
    expectedToday: money(row.expected_today),
    collectedToday: money(row.collected_today),
    paymentsToday: count(row.payments_today),
    remainingToday: money(row.remaining_today),
    arrearsAmount: money(row.arrears_amount),
    currentDue: money(row.current_due),
    totalOutstanding: money(row.total_outstanding),
    daysPastDue: count(row.days_past_due),
    missedInstallmentCount: count(row.missed_installment_count),
    state: isDelinquencyState(rawState) ? rawState : 'current',
    collectionStatus: isCollectionStatus(rawStatus) ? rawStatus : 'unpaid',
  };
}

/**
 * Who is due today.
 *
 * A loan whose collection due today was already covered by an earlier
 * overpayment is absent from the underlying view, so it never appears here.
 * Sending somebody to collect from a borrower who paid ahead is the kind of
 * error that costs the business a customer.
 *
 * Unpaid first, because that is the working order: the list is read top to
 * bottom during the day and the settled rows belong at the bottom.
 */
export async function listCollectionSheet(
  options: {
    readonly status?: CollectionStatus;
    readonly page?: unknown;
    readonly pageSize?: unknown;
  } = {},
): Promise<Paged<CollectionSheetRow> | null> {
  const supabase = await createSupabaseServerClient();
  const request = resolvePageRequest(options);
  const window = pageWindow(request);

  let query = supabase
    .from('collections_today')
    .select(SHEET_COLUMNS)
    .order('collection_status', { ascending: true })
    .order('remaining_today', { ascending: false })
    .order('loan_number', { ascending: true })
    .range(window.from, window.to);

  if (options.status !== undefined) {
    query = query.eq('collection_status', options.status);
  }

  const { data, error } = await query;

  if (error !== null) {
    logger.warn("Could not read today's collection sheet.", {
      code: error.code,
      region: process.env.VERCEL_REGION ?? null,
    });
    return null;
  }

  return takePage(
    (data ?? []).map((row) => toSheetRow(row as Raw)),
    request,
  );
}

// ---------------------------------------------------------------------------
// Recent payments
// ---------------------------------------------------------------------------

export interface RecentPayment {
  readonly paymentId: string;
  readonly paymentNumber: string;
  readonly loanId: string;
  readonly loanNumber: string;
  readonly clientId: string;
  readonly clientName: string;
  readonly amount: UgxAmount;
  readonly paymentMethod: PaymentMethod;
  readonly status: string;
  readonly isEffective: boolean;
  readonly receivedAt: string;
  readonly businessDate: BusinessDate;
  readonly recordedByLabel: string;
  /**
   * Whether this receipt sits on an agreement a restatement withdrew.
   *
   * The receipt itself was posted and was never reversed, so `isEffective`
   * stays true and the row is not struck through. What is true of it is that
   * the same money has been carried onto the corrected agreement and is
   * counted there, so it contributes nothing to a total — which is why the
   * panel labels it rather than showing two identical receipts side by side
   * with no explanation.
   */
  readonly isSuperseded: boolean;
}

/**
 * The latest payments, newest first.
 *
 * Reversed payments are included and labelled. A recent-activity panel that
 * hid them would show a payment this morning that has since been withdrawn as
 * though the money were still in — and the person most likely to look at this
 * panel is the one who needs to know it was taken back.
 */
export async function listRecentPayments(
  limit = 8,
  options: { readonly clientId?: string; readonly loanId?: string } = {},
): Promise<readonly RecentPayment[] | null> {
  const supabase = await createSupabaseServerClient();

  let query = supabase
    .from('payment_register')
    .select(
      `payment_id, payment_number, loan_id, loan_number, client_id, client_name,
       amount, payment_method, status, is_effective, received_at, business_date,
       recorded_by_label, is_superseded`,
    )
    .order('received_at', { ascending: false })
    .limit(Math.min(50, Math.max(1, limit)));

  if (options.clientId !== undefined) query = query.eq('client_id', options.clientId);
  if (options.loanId !== undefined) query = query.eq('loan_id', options.loanId);

  const { data, error } = await query;

  if (error !== null) {
    logger.warn('Could not read recent payments.', {
      code: error.code,
      region: process.env.VERCEL_REGION ?? null,
    });
    return null;
  }

  return (data ?? []).map((raw) => {
    const row = raw as Raw;
    const method = row.payment_method;

    return {
      paymentId: text(row.payment_id),
      paymentNumber: text(row.payment_number),
      loanId: text(row.loan_id),
      loanNumber: text(row.loan_number),
      clientId: text(row.client_id),
      clientName: text(row.client_name),
      amount: money(row.amount),
      paymentMethod: isPaymentMethod(method) ? method : 'cash',
      status: text(row.status),
      isEffective: Boolean(row.is_effective),
      receivedAt: text(row.received_at),
      businessDate: toBusinessDate(text(row.business_date)),
      recordedByLabel: text(row.recorded_by_label),
      isSuperseded: Boolean(row.is_superseded),
    };
  });
}

// ---------------------------------------------------------------------------
// Upcoming collections
// ---------------------------------------------------------------------------

export interface UpcomingCollection {
  readonly loanId: string;
  readonly loanNumber: string;
  readonly installmentNumber: number;
  readonly dueDate: BusinessDate;
  readonly expectedAmount: UgxAmount;
  readonly remainingAmount: UgxAmount;
}

/**
 * Scheduled collections still to come.
 *
 * Filtered on `remaining_amount > 0`, so a future collection a borrower has
 * already covered by paying ahead does not appear. §58 and §130: a prepaid
 * installment is not upcoming work.
 */
export async function listUpcomingCollections(options: {
  readonly after: BusinessDate;
  readonly through: BusinessDate;
  readonly limit?: number;
}): Promise<readonly UpcomingCollection[] | null> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('loan_installment_coverage')
    .select('loan_id, installment_number, due_date, expected_amount, remaining_amount')
    .gt('due_date', options.after)
    .lte('due_date', options.through)
    .gt('remaining_amount', 0)
    // A withdrawn agreement's schedule is not collection work. Its successor
    // carries the live schedule, and listing both asked the field to collect
    // twice from one borrower on one day.
    .eq('loan_withdrawn', false)
    .order('due_date', { ascending: true })
    .limit(Math.min(200, Math.max(1, options.limit ?? 25)));

  if (error !== null) {
    logger.warn('Could not read upcoming collections.', {
      code: error.code,
      region: process.env.VERCEL_REGION ?? null,
    });
    return null;
  }

  const rows = (data ?? []).map((raw) => {
    const row = raw as Raw;
    return {
      loanId: text(row.loan_id),
      installmentNumber: count(row.installment_number),
      dueDate: toBusinessDate(text(row.due_date)),
      expectedAmount: money(row.expected_amount),
      remainingAmount: money(row.remaining_amount),
    };
  });

  if (rows.length === 0) return [];

  // The coverage view carries no foreign key for PostgREST to embed through, so
  // the loan numbers come from one extra query keyed on the ids already read —
  // not one query per row.
  const { data: loans } = await supabase
    .from('loans')
    .select('id, loan_number')
    .in('id', [...new Set(rows.map((row) => row.loanId))]);

  const numbers = new Map(
    (loans ?? []).map((loan) => [text(loan.id), text(loan.loan_number)]),
  );

  return rows.map((row) => ({
    ...row,
    loanNumber: numbers.get(row.loanId) ?? '',
  }));
}

// ---------------------------------------------------------------------------
// Recent lifecycle activity
// ---------------------------------------------------------------------------

export interface LoanActivityRow {
  readonly loanId: string;
  readonly loanNumber: string;
  readonly clientId: string;
  readonly clientName: string;
  readonly principalAmount: UgxAmount;
  readonly totalOutstanding: UgxAmount;
  readonly disbursedAt: string | null;
  readonly clearedAt: string | null;
  readonly penaltyEffectiveDate: BusinessDate | null;
}

function toActivityRow(row: Raw): LoanActivityRow {
  return {
    loanId: text(row.loan_id),
    loanNumber: text(row.loan_number),
    clientId: text(row.client_id),
    clientName: text(row.client_name),
    principalAmount: money(row.principal_amount),
    totalOutstanding: money(row.total_outstanding),
    disbursedAt: row.disbursed_at === null ? null : text(row.disbursed_at),
    clearedAt: row.cleared_at === null ? null : text(row.cleared_at),
    penaltyEffectiveDate: nullableDate(row.penalty_effective_date),
  };
}

async function listLoanActivity(
  column: 'disbursed_at' | 'cleared_at',
  limit: number,
): Promise<readonly LoanActivityRow[] | null> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('loan_portfolio_report')
    .select(
      `loan_id, loan_number, client_id, client_name, principal_amount,
       total_outstanding, disbursed_at, cleared_at, penalty_effective_date`,
    )
    .neq('loan_status', WITHDRAWN_LOAN_STATUS)
    .not(column, 'is', null)
    .order(column, { ascending: false })
    .limit(Math.min(50, Math.max(1, limit)));

  if (error !== null) {
    logger.warn('Could not read recent loan activity.', {
      code: error.code,
      region: process.env.VERCEL_REGION ?? null,
      column,
    });
    return null;
  }

  return (data ?? []).map((raw) => {
    const row = raw as Raw;
    return {
      loanId: text(row.loan_id),
      loanNumber: text(row.loan_number),
      clientId: text(row.client_id),
      clientName: text(row.client_name),
      principalAmount: money(row.principal_amount),
      totalOutstanding: money(row.total_outstanding),
      disbursedAt: row.disbursed_at === null ? null : text(row.disbursed_at),
      clearedAt: row.cleared_at === null ? null : text(row.cleared_at),
      penaltyEffectiveDate: nullableDate(row.penalty_effective_date),
    };
  });
}

/**
 * All three lifecycle cards, selected in the database and bounded.
 *
 * ## Why not one capped read
 *
 * Phase 19 replaced three reads of `loan_portfolio_report` with one, because
 * each of the three cost a scan of the whole loan book: the ordering columns
 * are computed by the view, so PostgREST's `order(...).limit(4)` cannot be
 * answered from an index and the view is materialised in full before four rows
 * are taken. Production's `pg_stat_statements` put those three statements at
 * 20,759-194,125 shared buffer hits *per call*.
 *
 * That one read had no `order by`, and sorted the rows it got in JavaScript.
 * **That was wrong**, and an independent review caught it. Without `order by`,
 * PostgreSQL returns whichever rows it finds first; the `limit(2000)` cap then
 * takes an arbitrary 2,000 of them. Past the cap the "most recent" lists were
 * ranked within an arbitrary subset, so a disbursement made today could be
 * absent while one from last year was shown. The three queries it replaced
 * ordered *server-side* and were correct at any size — the optimisation traded
 * correctness for speed, which is not a trade this module gets to make.
 *
 * ## What it does instead
 *
 * Each card's rows are **selected and ordered by the database**, from a source
 * where the ordering column is stored rather than computed, so the work is
 * bounded by `limit` instead of by the size of the book:
 *
 *   * disbursements — `loans.disbursed_at`, a stored column
 *   * clearances    — `loans.cleared_at`, a stored column
 *   * charges       — `loan_penalties.effective_date`, a stored column with
 *                     its own index (`loan_penalties_effective_date_idx`)
 *
 * Those give at most `3 × limit` loan ids. One further read of
 * `loan_portfolio_report`, filtered to exactly those ids, supplies the figures
 * the cards display — and a `loan_id` filter is the one thing that view *can*
 * push down, which is what Phase 18's delinquency rewrite was for. So the
 * whole book is never scanned, by any of the four statements.
 *
 * The in-memory step is now only re-ordering twelve rows that the database
 * already chose, back into the order the database returned the ids in. It no
 * longer decides *which* rows are recent.
 *
 * ## Why the charge date comes from `loan_penalties`
 *
 * The view carries two: `penalty_effective_date`, derived as
 * `final_due_date + grace_period_days_applied + 1` for every loan whether
 * charged or not, and `penalty_applied_effective_date`, the recorded charge's
 * own date. The card was ordered on the derived one, which cannot be indexed.
 *
 * For a loan that actually carries a charge the two are the same date: the
 * penalty row stores `grace_end_date` and its `effective_date` is the day
 * after it, which is the same arithmetic the view does. Verified against
 * production — all five recorded penalties agree, and
 * `effective_date = grace_end_date + 1` in every one. `tests/db` asserts that
 * agreement, so a future divergence fails a test rather than quietly changing
 * which loans this card lists.
 */
export interface RecentLoanActivity {
  readonly disbursements: readonly LoanActivityRow[];
  readonly clearances: readonly LoanActivityRow[];
  readonly penalised: readonly LoanActivityRow[];
}

export async function listRecentLoanActivity(
  limit = 4,
): Promise<RecentLoanActivity | null> {
  const supabase = await createSupabaseServerClient();

  const take = Math.min(50, Math.max(1, limit));

  /**
   * Keep each loan once, at its first (most recent) appearance, up to `take`.
   *
   * A loan can carry more than one charge over its life, so the penalty
   * ordering can repeat a loan.
   */
  const firstDistinct = (ids: readonly string[]): string[] => {
    const out: string[] = [];
    for (const id of ids) {
      if (id !== '' && !out.includes(id)) out.push(id);
      if (out.length === take) break;
    }
    return out;
  };

  const failed = (table: string, column: string, code: string | undefined) => {
    logger.warn('Could not read recent loan activity.', {
      code,
      table,
      column,
      region: process.env.VERCEL_REGION ?? null,
    });
  };

  /**
   * Loan ids by a stored date on `loans`, ordered and limited by the database.
   *
   * Row Level Security applies to `loans` exactly as it does to the view, so a
   * caller only ever selects ids among the loans their policies admit — a
   * borrower cannot learn that a loan they cannot see was disbursed today.
   */
  const loanIdsBy = async (
    column: 'disbursed_at' | 'cleared_at',
  ): Promise<string[] | null> => {
    const { data, error } =
      column === 'disbursed_at'
        ? await supabase
            .from('loans')
            .select('id, disbursed_at')
            .not('disbursed_at', 'is', null)
            .order('disbursed_at', { ascending: false })
            .limit(take)
        : await supabase
            .from('loans')
            .select('id, cleared_at')
            .not('cleared_at', 'is', null)
            .order('cleared_at', { ascending: false })
            .limit(take);

    if (error !== null) {
      failed('loans', column, error.code);
      return null;
    }

    return firstDistinct((data ?? []).map((raw) => text((raw as Raw).id)));
  };

  /**
   * Loan ids by the recorded charge date, newest first.
   *
   * Over-reads so that one loan with several charges cannot crowd the others
   * out of the window. Still bounded, and still an index range scan on
   * `loan_penalties_effective_date_idx` rather than a scan of the book.
   */
  const penalisedIdsByChargeDate = async (): Promise<string[] | null> => {
    const { data, error } = await supabase
      .from('loan_penalties')
      .select('loan_id, effective_date')
      .order('effective_date', { ascending: false })
      .limit(take * 10);

    if (error !== null) {
      failed('loan_penalties', 'effective_date', error.code);
      return null;
    }

    return firstDistinct((data ?? []).map((raw) => text((raw as Raw).loan_id)));
  };

  const [disbursedIds, clearedIds, penalisedIds] = await Promise.all([
    loanIdsBy('disbursed_at'),
    loanIdsBy('cleared_at'),
    penalisedIdsByChargeDate(),
  ]);

  if (disbursedIds === null || clearedIds === null || penalisedIds === null) {
    return null;
  }

  const wanted = [...new Set([...disbursedIds, ...clearedIds, ...penalisedIds])];

  if (wanted.length === 0) {
    return { disbursements: [], clearances: [], penalised: [] };
  }

  const { data, error } = await supabase
    .from('loan_portfolio_report')
    .select(
      `loan_id, loan_number, client_id, client_name, principal_amount,
       total_outstanding, disbursed_at, cleared_at, penalty_effective_date`,
    )
    .neq('loan_status', WITHDRAWN_LOAN_STATUS)
    .in('loan_id', wanted);

  if (error !== null) {
    logger.warn('Could not read recent loan activity.', {
      code: error.code,
      region: process.env.VERCEL_REGION ?? null,
    });
    return null;
  }

  const byId = new Map<string, LoanActivityRow>();
  for (const raw of (data ?? []) as Raw[]) {
    const row = toActivityRow(raw);
    byId.set(row.loanId, row);
  }

  /**
   * Back into the database's order.
   *
   * An id with no row is dropped rather than filled in: the enrichment read
   * runs under the same policies as the selection, so a missing row means the
   * view does not admit that loan, and inventing a card for it would be worse
   * than leaving it out.
   */
  const inOrder = (ids: readonly string[]): readonly LoanActivityRow[] =>
    ids
      .map((id) => byId.get(id))
      .filter((row): row is LoanActivityRow => row !== undefined);

  return {
    disbursements: inOrder(disbursedIds),
    clearances: inOrder(clearedIds),
    penalised: inOrder(penalisedIds),
  };
}

export function listRecentDisbursements(
  limit = 5,
): Promise<readonly LoanActivityRow[] | null> {
  return listLoanActivity('disbursed_at', limit);
}

export function listRecentClearances(
  limit = 5,
): Promise<readonly LoanActivityRow[] | null> {
  return listLoanActivity('cleared_at', limit);
}

/** Loans carrying a recorded late-payment charge, most recent charge first. */
export async function listRecentlyPenalised(
  limit = 5,
): Promise<readonly LoanActivityRow[] | null> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('loan_portfolio_report')
    .select(
      `loan_id, loan_number, client_id, client_name, principal_amount,
       total_outstanding, disbursed_at, cleared_at, penalty_effective_date`,
    )
    .neq('loan_status', WITHDRAWN_LOAN_STATUS)
    .eq('penalty_applied', true)
    .order('penalty_effective_date', { ascending: false })
    .limit(Math.min(50, Math.max(1, limit)));

  if (error !== null) {
    logger.warn('Could not read recently penalised loans.', {
      code: error.code,
      region: process.env.VERCEL_REGION ?? null,
    });
    return null;
  }

  return (data ?? []).map((raw) => {
    const row = raw as Raw;
    return {
      loanId: text(row.loan_id),
      loanNumber: text(row.loan_number),
      clientId: text(row.client_id),
      clientName: text(row.client_name),
      principalAmount: money(row.principal_amount),
      totalOutstanding: money(row.total_outstanding),
      disbursedAt: row.disbursed_at === null ? null : text(row.disbursed_at),
      clearedAt: row.cleared_at === null ? null : text(row.cleared_at),
      penaltyEffectiveDate: nullableDate(row.penalty_effective_date),
    };
  });
}

// ===========================================================================
// Phase 17 — what the modules built after Phase 8 know
//
// The dashboard was written when the system ended at payments. Since then the
// book has gained aging and portfolio at risk, a recovery file with promises
// and follow-ups, money movements that wait for a decision, and a notification
// stream. All of it was reachable only by opening the screen it lives on,
// which means the one page a person opens first told them nothing about any of
// it.
//
// So three reads are added here. Each is a read of a module built above —
// nothing new is computed, and nothing is a second opinion about a figure
// another screen already states.
// ===========================================================================

/**
 * The recovery work waiting today.
 *
 * One read of `loan_recovery_status`, which is one row per loan in recovery
 * with its open promise and its outstanding follow-up already derived. The
 * counting is done here rather than in SQL for the reason ADR-042 gives: one
 * query, summed in memory, so the figures on the card cannot disagree with
 * each other the way four separate counts can when a payment lands between
 * them.
 */
export interface RecoveryWorkload {
  /** Loans with a promise that falls due today. */
  readonly promisesDueToday: number;
  /** Loans with a promise whose date has passed and is still unpaid. */
  readonly promisesBroken: number;
  /** What those broken promises undertook to pay. */
  readonly promisedBrokenAmount: UgxAmount;
  /** Loans whose follow-up date has passed with nothing recorded since. */
  readonly followUpsOverdue: number;
  /**
   * Loans with anything at all recorded against them — the denominator.
   *
   * Not the number of rows the view returns. `loan_recovery_status` is one
   * row per **live or cleared loan**, whether or not anybody has ever chased
   * it: on the live book that is 26 rows against 4 loans with an action on
   * file. A card reading "26 loans in recovery" would have overstated the
   * chasing six times over, in the direction that flatters.
   */
  readonly loansInRecovery: number;
}

const RECOVERY_WORKLOAD_COLUMNS = `
  loan_id, action_count, overdue_follow_up_on, open_promise_amount,
  open_promise_on, open_promise_status
`;

export async function getRecoveryWorkload(
  today: BusinessDate,
): Promise<RecoveryWorkload | null> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('loan_recovery_status')
    .select(RECOVERY_WORKLOAD_COLUMNS);

  if (error !== null) {
    logger.warn('Could not read the recovery workload.', { code: error.code });
    return null;
  }

  const rows = (data ?? []) as Raw[];

  let promisesDueToday = 0;
  let promisesBroken = 0;
  let promisedBrokenAmount = 0;
  let followUpsOverdue = 0;
  let loansInRecovery = 0;

  for (const row of rows) {
    // The view returns every live or cleared loan, chased or not. A loan is
    // *in recovery* once something has been recorded against it.
    if (Number(row.action_count ?? 0) > 0) loansInRecovery += 1;

    // `overdue_follow_up_on` is already the view's own judgement: a follow-up
    // date in the past with nothing recorded since. Re-deriving it here from
    // `next_follow_up_on` would be a second opinion about the same question.
    if (row.overdue_follow_up_on !== null) followUpsOverdue += 1;

    const status = row.open_promise_status;
    const promisedOn = row.open_promise_on;

    if (status === 'broken') {
      promisesBroken += 1;
      promisedBrokenAmount += Number(row.open_promise_amount ?? 0);
    } else if (
      status === 'pending' &&
      promisedOn !== null &&
      text(promisedOn) === today
    ) {
      // Today only. A promise for Friday is not work for Tuesday, and a card
      // that counted it would make every day look like the busiest one.
      promisesDueToday += 1;
    }
  }

  return {
    promisesDueToday,
    promisesBroken,
    promisedBrokenAmount: toUgx(promisedBrokenAmount),
    followUpsOverdue,
    loansInRecovery,
  };
}

/**
 * Money movements waiting for somebody to decide.
 *
 * Three registers, counted rather than listed: a dashboard card says how many
 * and links to the screen that shows them, because the decision is made there
 * with the detail in front of the person making it.
 *
 * Each count is read only when the caller may actually approve that kind of
 * movement. A Manager who cannot approve an expense is not shown a number they
 * can do nothing about — and more to the point, the query is not run, so the
 * figure is absent from the page rather than hidden in its markup.
 */
export interface PendingApprovals {
  readonly transfers: number;
  readonly expenses: number;
  readonly reconciliations: number;
}

export async function getPendingApprovals(options: {
  readonly transfers: boolean;
  readonly expenses: boolean;
  readonly reconciliations: boolean;
}): Promise<PendingApprovals | null> {
  const supabase = await createSupabaseServerClient();

  /**
   * A count with no rows fetched.
   *
   * `head: true` means PostgREST runs the count and returns no body, which is
   * what a card needs: the rows are on the screen the link goes to.
   */
  const countPending = async (
    table: 'transfer_register' | 'expense_register' | 'reconciliation_register',
    status: string,
  ): Promise<number | null> => {
    const { count: total, error } = await supabase
      .from(table)
      .select('id', { count: 'exact', head: true })
      .eq('status', status);

    if (error !== null) {
      logger.warn('Could not count pending approvals.', {
        table,
        code: error.code,
        region: process.env.VERCEL_REGION ?? null,
      });
      // Not zero. "Nothing is waiting for you" and "the queue could not be
      // read" look identical on a card and call for opposite reactions, and
      // this card is the only prompt an approver gets.
      return null;
    }

    return total ?? 0;
  };

  const [transfers, expenses, reconciliations] = await Promise.all([
    options.transfers
      ? countPending('transfer_register', 'pending_approval')
      : Promise.resolve(0),
    options.expenses
      ? countPending('expense_register', 'pending_approval')
      : Promise.resolve(0),
    // A reconciliation is `submitted` while it waits — it has been counted and
    // is waiting to be reviewed, which is the same kind of queue.
    options.reconciliations
      ? countPending('reconciliation_register', 'submitted')
      : Promise.resolve(0),
  ]);

  // One failed count makes the whole card untrustworthy: the approver cannot
  // tell which number is real, so the page says so instead of showing three
  // figures of which one is a guess.
  if (transfers === null || expenses === null || reconciliations === null) {
    return null;
  }

  return { transfers, expenses, reconciliations };
}

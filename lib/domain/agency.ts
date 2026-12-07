/**
 * Agency banking, as the application sees it.
 *
 * Every figure here is `UgxAmount` — an integer number of shillings, branded
 * so it cannot be mixed with a plain number. Nothing in this module or in the
 * data layer above it computes a balance: the Phase 4C views do that, in the
 * database, attributed per provider and per branch because GL 1310 and the
 * 2200-series accounts are shared between providers.
 */
import type { BusinessDate } from '@/lib/domain/datetime';
import type { UgxAmount } from '@/lib/domain/money';

export const AGENCY_STATUSES = [
  'draft',
  'awaiting_verification',
  'returned',
  'posted',
  'reversed',
  'cancelled',
] as const;
export type AgencyStatus = (typeof AGENCY_STATUSES)[number];

export function isAgencyStatus(value: unknown): value is AgencyStatus {
  return (
    typeof value === 'string' && (AGENCY_STATUSES as readonly string[]).includes(value)
  );
}

export const AGENCY_DIRECTIONS = ['deposit', 'withdrawal', 'payment'] as const;
export type AgencyDirection = (typeof AGENCY_DIRECTIONS)[number];

export function isAgencyDirection(value: unknown): value is AgencyDirection {
  return (
    typeof value === 'string' && (AGENCY_DIRECTIONS as readonly string[]).includes(value)
  );
}

/**
 * Whether cash leaves the till on this direction.
 *
 * Phrased as the posting engine phrases it — `not in ('deposit', 'payment')`
 * — rather than as `=== 'withdrawal'`. The two agree on every direction a
 * counter can record today, and they stop agreeing the moment a fourth
 * direction that pays cash out is registered. `post_agency_transaction()`
 * derives `v_money_in` from exactly that list, and
 * `create_agency_transaction()` refuses a fee mode on exactly its members, so
 * a screen that asked the question the other way round would eventually offer
 * a control the database refuses, or withhold one it requires.
 */
export function agencyDirectionPaysOut(direction: AgencyDirection): boolean {
  return direction !== 'deposit' && direction !== 'payment';
}

/**
 * How a customer fee crossed the counter on a transaction that pays cash out
 * — decision OD-5.
 *
 * Both modes leave the drawer at the same figure, and only one of them tells
 * the truth about what physically crossed the counter. Deducted, the customer
 * receives the amount less the fee and one movement of cash happened.
 * Collected separately, the customer receives the whole amount and hands the
 * fee back, which is two movements in opposite directions on the same cash
 * account. A day of fees collected separately but booked as deductions
 * understates both the cash paid out and the cash received by the same amount,
 * so a physical count reconciles against a figure that never happened.
 *
 * NULL is not a third mode. It means `deduct_from_payout`, which is what every
 * transaction recorded before Phase 4E did, and it is the only thing a deposit
 * may carry: a deposit's fee is always paid over and above the amount
 * deposited, so a mode there would be a control with no effect.
 */
export const AGENCY_CUSTOMER_FEE_MODES = [
  'deduct_from_payout',
  'collect_separately',
] as const;
export type AgencyCustomerFeeMode = (typeof AGENCY_CUSTOMER_FEE_MODES)[number];

/** What the counter calls each mode, and what each one does to the drawer. */
export const AGENCY_CUSTOMER_FEE_MODE_LABELS: Readonly<
  Record<AgencyCustomerFeeMode, string>
> = {
  deduct_from_payout:
    'Deducted from the payout — the customer receives the amount less the fee',
  collect_separately:
    'Collected separately — the customer receives the whole amount and pays the fee',
};

/** How a provider's commission is recognised. */
export type CommissionModel = 'deferred' | 'immediate';

/** Where the money a provider is owed sits until it is settled. */
export type FloatModel = 'provider_float' | 'cash_payable';

/** One row of `agency_transaction_history`. */
export interface AgencyTransactionRow {
  readonly id: string;
  readonly branchId: string;
  readonly branchCode: string;
  readonly providerId: string;
  readonly providerCode: string;
  readonly providerName: string;
  readonly typeCode: string;
  readonly typeName: string;
  readonly direction: AgencyDirection | null;
  readonly transactionDate: BusinessDate;
  readonly status: AgencyStatus;
  readonly principalAmount: UgxAmount;
  readonly customerFee: UgxAmount;
  readonly commissionAmount: UgxAmount | null;
  readonly commissionComputed: UgxAmount | null;
  readonly commissionSupplied: UgxAmount | null;
  readonly commissionExceptionReason: string | null;
  readonly customerIdentifier: string | null;
  readonly providerReference: string | null;
  readonly journalEntryId: string | null;
  readonly reversalEntryId: string | null;
  readonly submittedBy: string | null;
  readonly verifiedBy: string | null;
  /**
   * What the figures were when this row was read.
   *
   * A verifier quotes it back, and the database refuses the posting if the
   * money has moved since - so a manager cannot approve a commission
   * exception an Owner authorised behind an open screen. Null only if the
   * view could not be read, in which case the screen offers no Verify button.
   */
  readonly revision: number | null;
  /**
   * Added by the Agency redesign, for the reports.
   *
   * `providerCategory` is what separates an Agent Banking transaction report
   * from a Mobile Money one without naming a provider code. The two names are
   * the maker and the checker: §6.1 asks for "entering and verifying
   * personnel" on a transaction report and §6.5 for a report per staff member,
   * and a report printing two UUIDs would have to be joined back to `profiles`
   * by every screen that showed one.
   *
   * All five are nullable because a draft has no verifier and a transaction
   * against a `cash_payable` provider has no agent line, so no agent code.
   */
  readonly providerCategory: AgencyProviderCategory | null;
  readonly branchName: string | null;
  readonly submittedByName: string | null;
  readonly verifiedByName: string | null;
  readonly floatAccountId: string | null;
  readonly agentCode: string | null;
}

/** One row of `agency_float_balances`. */
export interface AgencyFloatRow {
  readonly floatAccountId: string;
  readonly providerId: string;
  readonly providerCode: string;
  readonly providerName: string;
  readonly branchId: string;
  readonly branchCode: string;
  readonly tillName: string;
  readonly tillIsActive: boolean;
  readonly ledgerAccountCode: string;
  readonly balance: UgxAmount;
  readonly providerIsActive: boolean;
  readonly providerIsProvisional: boolean;
}

/** One row of `agency_commission_summary`. */
export interface AgencyCommissionRow {
  readonly providerId: string;
  readonly providerCode: string;
  readonly providerName: string;
  readonly branchId: string;
  readonly branchCode: string;
  readonly earned: UgxAmount;
  readonly received: UgxAmount;
  readonly returned: UgxAmount;
  readonly outstanding: UgxAmount;
}

/** One row of `agency_payable_summary`. */
export interface AgencyPayableRow {
  readonly providerId: string;
  readonly providerCode: string;
  readonly providerName: string;
  readonly branchId: string;
  readonly branchCode: string;
  readonly collected: UgxAmount;
  readonly remitted: UgxAmount;
  readonly remittanceReversed: UgxAmount;
  readonly outstanding: UgxAmount;
}

/** One row of `agency_variance_report`. Two conventions, each stated. */
export interface AgencyVarianceRow {
  readonly kind: 'cash' | 'float';
  readonly id: string;
  readonly branchId: string;
  readonly branchCode: string;
  readonly providerName: string | null;
  readonly reconciliationDate: BusinessDate;
  readonly systemClosingBalance: UgxAmount;
  readonly countedOrStatement: UgxAmount;
  readonly variance: number;
  /**
   * What a positive `variance` means on this row.
   *
   * The two reconciliation tables use **opposite** generated conventions —
   * cash is the count less the books, float is the books less the statement —
   * so a reader must never infer the sign from the number alone. The database
   * states it per row and this carries it through unchanged.
   */
  readonly varianceMeans: string;
  readonly varianceWrittenOff: number;
  readonly status: 'open' | 'reconciled';
  readonly createdBy: string | null;
  readonly reconciledBy: string | null;
  readonly statementRef: string | null;
}

/** One row of `agency_daily_cash_movement`. */
export interface AgencyCashMovementRow {
  readonly branchId: string;
  readonly branchCode: string;
  readonly entryDate: BusinessDate;
  readonly cashAccountCode: string;
  readonly sourceType: string;
  readonly cashIn: UgxAmount;
  readonly cashOut: UgxAmount;
  readonly netMovement: number;
}

/** One row of `agency_end_of_day_exceptions`. */
export interface AgencyExceptionRow {
  readonly kind: string;
  readonly branchId: string;
  readonly asOfDate: BusinessDate | null;
  readonly subjectId: string;
  readonly providerName: string | null;
  readonly amount: number;
  readonly detail: string;
}

/** A provider as the configuration screen shows it. */
export interface AgencyProviderRow {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly category: string;
  /**
   * Which Agency module this provider belongs to, read from its category's
   * row in the register.
   *
   * Phase 7, QA-D1. Four money routes decided module membership with
   * `category === 'mobile_money'`, which was the same answer only while that
   * was the one category in the module. A category an Owner registers has a
   * code of its own, so a correctly provisioned Mobile Money provider was
   * invisible to its own module: `/agency/money/<code>` answered 404 while
   * `/agency/lines?module=mobile_money` listed it. The module travels with
   * the provider now, so a screen cannot ask the question the old way.
   *
   * `null` when the category's row could not be read — never guessed. A
   * caller that must decide membership treats `null` as "not this module"
   * only where a wrong yes would be worse than a wrong no, and says why.
   */
  readonly agencyModule: string | null;
  readonly floatModel: FloatModel;
  readonly commissionModel: CommissionModel;
  readonly commissionRateBps: number | null;
  readonly commissionFixed: UgxAmount | null;
  readonly isActive: boolean;
  readonly isProvisional: boolean;
}

/** One service a provider offers. */
export interface AgencyServiceTypeRow {
  readonly id: string;
  readonly providerId: string;
  readonly providerName: string;
  readonly code: string;
  readonly name: string;
  readonly direction: AgencyDirection;
  readonly maxSingleTransaction: UgxAmount | null;
  readonly requiresApprovalAbove: UgxAmount | null;
  readonly isActive: boolean;
  /**
   * What this service asks the cashier for — §11.9.
   *
   * Three booleans the Owner sets when registering or revising the service,
   * and the counter reads to decide what to put on the form. The database
   * refuses a transaction that omits any of them (SQLSTATE P0001, in
   * `record_agency_transaction`), so a counter that did not read them asked
   * for a meter number as "Customer identifier (optional)" and let the
   * cashier discover the rule from a refusal.
   */
  readonly requiresMeterNumber: boolean;
  readonly requiresAccountNumber: boolean;
  readonly requiresCustomerName: boolean;
}

/** The states a reconciliation can be in. */
export const AGENCY_RECONCILIATION_STATUSES = ['open', 'reconciled', 'adjusted'] as const;
export type AgencyReconciliationStatus = (typeof AGENCY_RECONCILIATION_STATUSES)[number];

export function isAgencyReconciliationStatus(
  value: unknown,
): value is AgencyReconciliationStatus {
  return (
    typeof value === 'string' &&
    (AGENCY_RECONCILIATION_STATUSES as readonly string[]).includes(value)
  );
}

/** The states a settlement can be in. */
export const AGENCY_SETTLEMENT_STATUSES = ['posted', 'reversed'] as const;
export type AgencySettlementStatus = (typeof AGENCY_SETTLEMENT_STATUSES)[number];

export function isAgencySettlementStatus(
  value: unknown,
): value is AgencySettlementStatus {
  return (
    typeof value === 'string' &&
    (AGENCY_SETTLEMENT_STATUSES as readonly string[]).includes(value)
  );
}

/**
 * One row of `agency_cash_reconciliation_register`: a counted drawer.
 *
 * `varianceMeans` is carried from the view, as the variance report does it.
 * The cash and float tables use opposite conventions - a cash variance is
 * the count less the books, a float variance is the books less the
 * provider - and a screen that stated either from memory would eventually
 * state it backwards. This one did, before the seeded figures showed it.
 */
export interface AgencyCashCountRow {
  readonly id: string;
  readonly branchId: string;
  readonly branchCode: string;
  readonly cashAccountId: string;
  readonly accountCode: string;
  readonly accountName: string;
  readonly reconciliationDate: BusinessDate;
  readonly status: AgencyReconciliationStatus;
  readonly systemClosingBalance: UgxAmount;
  readonly physicalCount: UgxAmount;
  readonly variance: UgxAmount;
  /** The database's own statement of what this row's sign means. */
  readonly varianceMeans: string;
  readonly varianceWrittenOff: UgxAmount;
  readonly varianceJournalEntryId: string | null;
  readonly notes: string | null;
  readonly createdBy: string | null;
  readonly reconciledBy: string | null;
  /** What the books say now, which approval compares against. */
  readonly currentSystemBalance: UgxAmount;
  /**
   * Whether the account has moved since it was counted.
   *
   * True means approval will refuse this count: its variance no longer
   * describes anything. The screen says so instead of offering a button that
   * cannot work - but the refusal is the database's, not this flag's.
   */
  readonly balanceMoved: boolean;
}

/** One row of `agency_float_reconciliation_register`: a provider statement. */
export interface AgencyFloatStatementRow {
  readonly id: string;
  readonly floatAccountId: string;
  readonly tillName: string;
  readonly accountCode: string;
  readonly accountName: string;
  readonly providerId: string | null;
  readonly providerCode: string | null;
  readonly providerName: string | null;
  readonly branchId: string | null;
  readonly branchCode: string | null;
  readonly reconciliationDate: BusinessDate;
  readonly status: AgencyReconciliationStatus;
  readonly systemClosingBalance: UgxAmount;
  readonly providerStatementBalance: UgxAmount;
  readonly providerStatementRef: string | null;
  readonly variance: UgxAmount;
  /** The database's own statement, and the opposite sign to a cash count. */
  readonly varianceMeans: string;
  readonly varianceWrittenOff: UgxAmount;
  readonly varianceJournalEntryId: string | null;
  readonly notes: string | null;
  readonly createdBy: string | null;
  readonly reconciledBy: string | null;
  readonly currentSystemBalance: UgxAmount;
  readonly balanceMoved: boolean;
}

/** One row of `agency_commission_settlement_register`. */
export interface AgencyCommissionSettlementRow {
  readonly id: string;
  readonly providerId: string;
  readonly providerCode: string;
  readonly providerName: string;
  readonly branchId: string;
  readonly branchCode: string;
  readonly settlementDate: BusinessDate;
  readonly settlementAmount: UgxAmount;
  readonly settlementAccountCode: string;
  readonly settlementAccountName: string;
  readonly providerStatementRef: string | null;
  readonly status: AgencySettlementStatus;
  readonly journalEntryId: string | null;
  readonly reversalEntryId: string | null;
  readonly reversalReason: string | null;
}

/** One row of `agency_payable_settlement_register`. */
export interface AgencyPayableSettlementRow {
  readonly id: string;
  readonly providerId: string;
  readonly providerCode: string;
  readonly providerName: string;
  readonly branchId: string;
  readonly branchCode: string;
  readonly settlementDate: BusinessDate;
  readonly settlementAmount: UgxAmount;
  readonly cashAccountCode: string;
  readonly cashAccountName: string;
  readonly providerReceiptRef: string | null;
  readonly status: AgencySettlementStatus;
  readonly journalEntryId: string | null;
  readonly reversalEntryId: string | null;
  readonly reversalReason: string | null;
}

/**
 * Why a provider cannot be used to post, in words a counter officer can act
 * on. `null` means it can.
 *
 * The readiness rule lives in the database and fails closed there; this is
 * only an explanation, so a screen never has to guess why a refusal happened.
 */
export function providerBlockedReason(provider: {
  readonly isActive: boolean;
  readonly isProvisional: boolean;
}): string | null {
  if (provider.isProvisional) {
    return 'Provisional: its commercial terms have not been approved yet.';
  }
  if (!provider.isActive) return 'Not active.';
  return null;
}

// ---------------------------------------------------------------------------
// Phase 4E — Mobile Money
// ---------------------------------------------------------------------------

/** What an agent line is doing, as decision OD-4 distinguishes it. */
export const AGENCY_LINE_STATUSES = ['active', 'suspended', 'closed'] as const;
export type AgencyLineStatus = (typeof AGENCY_LINE_STATUSES)[number];

export function isAgencyLineStatus(value: unknown): value is AgencyLineStatus {
  return (
    typeof value === 'string' &&
    (AGENCY_LINE_STATUSES as readonly string[]).includes(value)
  );
}

/** The three things a float trade can be. */
export const AGENCY_TRADE_KINDS = ['purchase', 'sale', 'transfer'] as const;
export type AgencyTradeKind = (typeof AGENCY_TRADE_KINDS)[number];

export function isAgencyTradeKind(value: unknown): value is AgencyTradeKind {
  return (
    typeof value === 'string' && (AGENCY_TRADE_KINDS as readonly string[]).includes(value)
  );
}

/**
 * Where a float trade is in its maker-checker lifecycle.
 *
 * `pending` is the one that matters: it has moved no money, because nothing
 * writes a journal until a second officer verifies it.
 */
export const AGENCY_TRADE_STATUSES = [
  'pending',
  'posted',
  'rejected',
  'reversed',
] as const;
export type AgencyTradeStatus = (typeof AGENCY_TRADE_STATUSES)[number];

export function isAgencyTradeStatus(value: unknown): value is AgencyTradeStatus {
  return (
    typeof value === 'string' &&
    (AGENCY_TRADE_STATUSES as readonly string[]).includes(value)
  );
}

/** Where a purchase's float came from. */
export const AGENCY_FLOAT_SOURCES = [
  'provider_service_centre',
  'external_agent',
  'bank',
  'cash',
] as const;
export type AgencyFloatSource = (typeof AGENCY_FLOAT_SOURCES)[number];

export function isAgencyFloatSource(value: unknown): value is AgencyFloatSource {
  return (
    typeof value === 'string' &&
    (AGENCY_FLOAT_SOURCES as readonly string[]).includes(value)
  );
}

/** How a commission recovery payable was cleared (decision OD-10). */
export const AGENCY_RECOVERY_METHODS = ['float_deduction', 'commission_offset'] as const;
export type AgencyRecoveryMethod = (typeof AGENCY_RECOVERY_METHODS)[number];

export function isAgencyRecoveryMethod(value: unknown): value is AgencyRecoveryMethod {
  return (
    typeof value === 'string' &&
    (AGENCY_RECOVERY_METHODS as readonly string[]).includes(value)
  );
}

/** How a withdrawal's customer fee crossed the counter (decision OD-5). */
export const AGENCY_FEE_MODES = ['deduct_from_payout', 'collect_separately'] as const;
export type AgencyFeeMode = (typeof AGENCY_FEE_MODES)[number];

export function isAgencyFeeMode(value: unknown): value is AgencyFeeMode {
  return (
    typeof value === 'string' && (AGENCY_FEE_MODES as readonly string[]).includes(value)
  );
}

/** One row of `agency_commission_by_line`. */
export interface AgencyLineCommissionRow {
  readonly floatAccountId: string;
  readonly providerId: string;
  readonly providerCode: string;
  readonly providerName: string;
  /**
   * The provider's category, which is what says whether this row is a bank
   * agent account or a Mobile Money line.
   *
   * Both views already carry it — it is what `categories` filters on — and a
   * screen showing both kinds needs it per row rather than per screen. Phase
   * 6 found the alternative: the unscoped register called every card an
   * "agent account", Mobile Money lines included.
   */
  readonly providerCategory: AgencyProviderCategory;
  readonly branchId: string;
  readonly branchCode: string;
  readonly tillName: string;
  readonly label: string | null;
  readonly lineStatus: AgencyLineStatus;
  readonly ledgerAccountCode: string;
  readonly floatBalance: UgxAmount;
  readonly commissionOutstanding: UgxAmount;
  readonly recoveryOwed: UgxAmount;
}

/**
 * One row of `agency_mobile_money_dashboard`: one agent line, and everything
 * a supervisor asks about it at once.
 */
export interface AgencyMoneyLineRow extends AgencyLineCommissionRow {
  readonly depositsToday: number;
  readonly depositValueToday: UgxAmount;
  readonly withdrawalsToday: number;
  readonly withdrawalValueToday: UgxAmount;
  readonly commissionToday: UgxAmount;
  readonly customerFeesToday: UgxAmount;
  readonly pendingTrades: number;
  readonly transactionsInFlight: number;
  readonly openCommissionReconciliations: number;
}

/**
 * One row of `agency_mobile_money_consolidated`.
 *
 * `floatTransferredIn` and `floatTransferredOut` are their own columns and are
 * **not** part of `floatPurchased` or `floatSold`: a transfer moves float
 * between two of one provider's own lines, so counting it on both sides would
 * report twice an amount that never moved at all.
 */
export interface AgencyMoneyProviderRow {
  readonly providerId: string;
  readonly providerCode: string;
  readonly providerName: string;
  /**
   * Which module the provider belongs to.
   *
   * On this row since the Owner's decision 1, which made it possible for a
   * bank to advance electronic float. The view this comes from is scoped by
   * float model rather than by category, so without this a consolidated float
   * report could not say which of its rows were banks.
   */
  readonly providerCategory: AgencyProviderCategory;
  readonly branchId: string;
  readonly branchCode: string;
  readonly agentLines: number;
  readonly activeLines: number;
  readonly suspendedLines: number;
  readonly floatHeld: UgxAmount;
  readonly commissionOutstanding: UgxAmount;
  readonly recoveryOwed: UgxAmount;
  readonly floatPurchased: UgxAmount;
  readonly purchasePremium: UgxAmount;
  readonly purchaseDiscount: UgxAmount;
  readonly floatSold: UgxAmount;
  readonly saleFeeIncome: UgxAmount;
  readonly floatTransferredOut: UgxAmount;
  readonly floatTransferredIn: UgxAmount;
}

/** One row of `agency_float_trade_register`. */
export interface AgencyFloatTradeRow {
  readonly id: string;
  readonly kind: AgencyTradeKind;
  readonly providerId: string;
  readonly providerCode: string;
  readonly providerName: string;
  readonly branchId: string;
  readonly branchCode: string;
  readonly floatAccountId: string;
  readonly tillName: string;
  readonly label: string | null;
  readonly counterFloatAccountId: string | null;
  readonly counterTillName: string | null;
  readonly counterLabel: string | null;
  readonly counterBranchCode: string | null;
  readonly settlementAccountCode: string | null;
  readonly settlementAccountName: string | null;
  readonly tradeDate: string;
  readonly floatAmount: UgxAmount;
  readonly cashAmount: UgxAmount | null;
  readonly feeAmount: UgxAmount | null;
  readonly totalAmount: UgxAmount;
  /** 'face value' | 'premium paid' | 'discount received', on a purchase only. */
  readonly purchaseBasis: string | null;
  readonly purchaseDifference: UgxAmount | null;
  readonly sourceKind: AgencyFloatSource | null;
  readonly counterpartyName: string | null;
  readonly reference: string;
  readonly notes: string | null;
  readonly status: AgencyTradeStatus;
  readonly revision: number;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly verifiedBy: string | null;
  readonly rejectedReason: string | null;
  readonly reversalReason: string | null;
}

/** One row of `agency_commission_reconciliation_register`. */
export interface AgencyCommissionReconciliationRow {
  readonly id: string;
  readonly providerId: string;
  readonly providerCode: string;
  readonly providerName: string;
  readonly branchId: string;
  readonly branchCode: string;
  readonly floatAccountId: string;
  readonly tillName: string;
  readonly label: string | null;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly systemCommissionEarned: UgxAmount;
  readonly providerReportedCommission: UgxAmount;
  readonly variance: UgxAmount;
  readonly varianceMeans: string;
  readonly statementRef: string;
  readonly status: 'open' | 'certified';
  readonly notes: string | null;
  readonly createdBy: string;
  readonly reconciledBy: string | null;
  /** What the same period says now; a gap means something was reversed since. */
  readonly currentSystemEarned: UgxAmount;
}

/** One row of `agency_commission_monthly`. */
export interface AgencyCommissionMonthRow {
  readonly floatAccountId: string;
  readonly providerId: string;
  readonly providerCode: string;
  readonly providerName: string;
  readonly branchId: string;
  readonly tillName: string;
  readonly label: string | null;
  readonly monthStart: string;
  readonly transactions: number;
  readonly principal: UgxAmount;
  readonly customerFees: UgxAmount;
  readonly commissionEarned: UgxAmount;
}

/**
 * A branch an officer may record an agency transaction at.
 *
 * In the domain module rather than the data layer because the recording form
 * needs it, and `lib/data/*` is server-only.
 */
export interface OperatingBranchOption {
  readonly id: string;
  readonly branchCode: string;
  readonly name: string;
}

// ---------------------------------------------------------------------------
// Cash banking — the Agency redesign, client Rule 5
// ---------------------------------------------------------------------------

/**
 * The states a cash banking can be in.
 *
 * Four rather than two, for the reason the float trade has four: a control
 * that can only say yes is not a control, so a rejected slip is kept with its
 * reason, and a posted banking that turns out to have gone to the wrong
 * account is reversed rather than edited.
 */
export const AGENCY_CASH_BANKING_STATUSES = [
  'pending',
  'posted',
  'rejected',
  'reversed',
] as const;
export type AgencyCashBankingStatus = (typeof AGENCY_CASH_BANKING_STATUSES)[number];

export function isAgencyCashBankingStatus(
  value: unknown,
): value is AgencyCashBankingStatus {
  return (
    typeof value === 'string' &&
    (AGENCY_CASH_BANKING_STATUSES as readonly string[]).includes(value)
  );
}

/**
 * One row of `agency_cash_banking_register`.
 *
 * `netBanked` is the database's own `amount - charge`, not a subtraction done
 * here: it is what the bank actually credited, and a screen that recomputed it
 * would be a second opinion on a figure the journal already settled.
 */
export interface AgencyCashBankingRow {
  readonly id: string;
  readonly branchId: string;
  readonly branchCode: string;
  readonly branchName: string;
  readonly bankingDate: string;
  readonly amount: UgxAmount;
  readonly charge: UgxAmount;
  readonly netBanked: UgxAmount;
  readonly depositReference: string;
  readonly evidenceNote: string | null;
  readonly notes: string | null;
  readonly status: AgencyCashBankingStatus;
  readonly revision: number;
  readonly cashAccountId: string;
  readonly cashAccountCode: string;
  readonly bankAccountId: string;
  readonly bankAccountCode: string;
  readonly bankAccountName: string;
  readonly bankInstitution: string | null;
  readonly bankedBy: string;
  readonly bankedByName: string;
  readonly createdBy: string;
  readonly createdByName: string;
  readonly createdAt: string;
  readonly verifiedBy: string | null;
  readonly verifiedByName: string | null;
  readonly verifiedAt: string | null;
  readonly rejectedReason: string | null;
  readonly journalEntryId: string | null;
  readonly reversalEntryId: string | null;
  readonly reversedBy: string | null;
  readonly reversedByName: string | null;
  readonly reversedAt: string | null;
  readonly reversalReason: string | null;
}

/** A bank account a cash banking may be paid into. */
export interface BankAccountOption {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly institution: string | null;
  readonly branchId: string;
  readonly branchCode: string;
}

/** A staff member who may be named as having carried the cash. */
export interface BankingStaffOption {
  readonly profileId: string;
  readonly fullName: string;
  readonly branchId: string | null;
}

// ---------------------------------------------------------------------------
// Provider categories — what separates the two operational modules
// ---------------------------------------------------------------------------

/**
 * What a provider category is, now that it is a row.
 *
 * Phase 7 (F16) replaced the seven-value `CHECK` on
 * `agency_service_providers.category` with `agency_provider_categories`: one
 * row per category, carrying the module it belongs to, the two accounting
 * accounts a provider of it posts through, which float models and directions
 * it admits, and whether it is still offered. A new category is a row the
 * Owner writes on a screen, not a migration.
 *
 * So the type is `string`. Nothing in this application may branch on a
 * category's value, because the set is open — which is the whole of F16. What
 * code may do with a category is look it up, and that is what
 * `AgencyProviderCategoryRow` is for.
 */
export type AgencyProviderCategory = string;

/** One row of `agency_provider_categories`, as a screen reads it. */
export interface AgencyProviderCategoryRow {
  readonly id: string;
  readonly code: AgencyProviderCategory;
  readonly name: string;
  readonly description: string | null;
  /** `banking` or `mobile_money`: the module assignment §3 requires. */
  readonly agencyModule: string;
  readonly incomeAccountCode: string;
  /** The account's own name, so the screen need not look it up a second time. */
  readonly incomeAccountName: string | null;
  readonly payableAccountCode: string;
  readonly payableAccountName: string | null;
  readonly allowsProviderFloat: boolean;
  readonly allowsCashPayable: boolean;
  readonly allowedDirections: readonly string[];
  readonly isActive: boolean;
  /** One of the seven that predate Phase 7. Its code cannot be changed. */
  readonly isSystem: boolean;
  readonly sortOrder: number;
  /** How many providers are registered under it, for the Owner's screen. */
  readonly providerCount: number;
  /**
   * How many of those are live.
   *
   * Separate from `providerCount` because retiring a category is refused
   * nothing on this count but reads very differently to an Owner: "3
   * providers, none live" is a category that was configured and never used,
   * and "3 providers, 3 live" is one the counter depends on.
   */
  readonly activeProviderCount: number;
}

/** One row of `agency_provider_category_revisions` — §3's audit history. */
export interface AgencyProviderCategoryRevisionRow {
  readonly id: string;
  readonly categoryCode: string;
  readonly revision: number;
  readonly action: 'registered' | 'revised' | 'activated' | 'deactivated';
  readonly changedAt: string;
  readonly changedByName: string | null;
  readonly reason: string | null;
  /** Each pair is `[what it was, what it became]`, omitted when unchanged. */
  readonly changes: readonly {
    readonly field: string;
    readonly from: string;
    readonly to: string;
  }[];
}

/**
 * The four `agency_transaction_types.direction` values the posting engine
 * implements.
 *
 * This list is NOT dynamic and is not meant to be. §5 of the Phase 7
 * authorization is explicit: "New services must use supported, validated
 * accounting behaviors. Do not allow arbitrary journal formulas or
 * unrestricted account mappings that could corrupt the ledger." A direction is
 * a posting shape somebody wrote and tested — a deposit debits the float and
 * credits the till, a withdrawal does the reverse — so a fifth direction is a
 * fifth posting function, which is code. A category chooses a subset of these
 * four; it cannot add to them, and the database says the same.
 */
export const AGENCY_SERVICE_DIRECTIONS = [
  'deposit',
  'withdrawal',
  'payment',
  'transfer',
] as const;
export type AgencyServiceDirection = (typeof AGENCY_SERVICE_DIRECTIONS)[number];

export function isAgencyServiceDirection(
  value: unknown,
): value is AgencyServiceDirection {
  return (
    typeof value === 'string' &&
    (AGENCY_SERVICE_DIRECTIONS as readonly string[]).includes(value)
  );
}

export const AGENCY_SERVICE_DIRECTION_LABELS: Readonly<
  Record<AgencyServiceDirection, string>
> = {
  deposit: 'Deposit — the customer hands cash over the counter',
  withdrawal: 'Withdrawal — the customer takes cash out',
  payment: 'Payment — the customer settles a bill with a third party',
  transfer: 'Transfer — money moves between two accounts',
};

/**
 * Whether a string is shaped like a category code.
 *
 * Phase 7. It cannot answer whether the category *exists* — that is a database
 * question, and a function in this module that pretended to answer it would be
 * the compiled-in list F16 removed. What it answers is whether a value read
 * off a URL or a form is a plausible code at all, which is the check a route
 * parameter needs before it is used in a query.
 */
export function isAgencyProviderCategoryCode(
  value: unknown,
): value is AgencyProviderCategory {
  return typeof value === 'string' && /^[a-z][a-z0-9_]{1,31}$/.test(value);
}

/**
 * One agent account or agent line, with its identity and today's position.
 *
 * The same row shape for a bank agent account and a Mobile Money line,
 * because in the database they are the same thing: a row of
 * `agency_provider_float_accounts` with its own ledger account. The two
 * modules differ in which `providerCategory` they read, not in what an
 * account is — which is what keeps one tested aggregation behind both.
 */
export interface AgencyAgentAccountRow extends AgencyMoneyLineRow {
  readonly providerCategory: AgencyProviderCategory;
  readonly lineMsisdnMasked: string | null;
  readonly agentCode: string | null;
  readonly openedOn: string | null;
  readonly closedOn: string | null;
  readonly branchName: string;
  readonly transactionsToday: number;
}

/**
 * What a reader calls an account in this module.
 *
 * A bank calls it an agent account and prints an agent number on its
 * statement; MTN and Airtel call it a line and it has a phone number. One
 * screen serving both would otherwise have to pick one word and be wrong half
 * the time.
 */
export function agentAccountNoun(agencyModule: string): {
  readonly singular: string;
  readonly plural: string;
} {
  // Phase 7, F16. Decided by the module, not by a category's name.
  //
  // This tested `category === 'mobile_money'`, which was the same answer while
  // that was the only category in the Mobile Money module. With categories as
  // rows, a business that registers a second wallet category would have had
  // its lines called "agent accounts" — and §3 forbids deciding module
  // membership by a name. The module is what a line is a line of.
  return agencyModule === 'mobile_money'
    ? { singular: 'agent line', plural: 'agent lines' }
    : { singular: 'agent account', plural: 'agent accounts' };
}

/**
 * The name to show for an account: its label, else its provider identifier,
 * else the till it is.
 *
 * Never the raw MSISDN, which is masked in the view it comes from.
 */
export function agentAccountName(row: {
  readonly label: string | null;
  readonly agentCode: string | null;
  readonly lineMsisdnMasked: string | null;
  readonly tillName: string;
}): string {
  return row.label ?? row.agentCode ?? row.lineMsisdnMasked ?? `Till ${row.tillName}`;
}

// ---------------------------------------------------------------------------
// The agent-account roster — the Owner's decision 2, client Rule 6
// ---------------------------------------------------------------------------

/**
 * One authorisation: an employee who may operate one agent account.
 *
 * Carries the withdrawal fields as well as the grant, because the roster keeps
 * withdrawn rows and the screen that shows the roster is the screen that has
 * to answer "who used to be on this account, and who took them off".
 */
export interface AgencyAccountOperatorRow {
  readonly id: string;
  readonly floatAccountId: string;
  readonly providerId: string;
  readonly providerCode: string;
  readonly providerName: string;
  readonly providerCategory: string;
  readonly branchId: string;
  readonly branchCode: string;
  readonly branchName: string;
  readonly tillName: string;
  readonly accountLabel: string | null;
  readonly accountStatus: string;
  readonly profileId: string;
  readonly staffName: string;
  readonly staffStatus: string;
  readonly status: 'active' | 'revoked';
  readonly assignedByName: string;
  readonly assignedAt: string;
  readonly notes: string | null;
  readonly revokedByName: string | null;
  readonly revokedAt: string | null;
  readonly revokedReason: string | null;
}

/**
 * An agent account as the staffing screen lists it, with its roster attached.
 *
 * The account's own identity is repeated on every operator row in the view, so
 * grouping is done once in the reader rather than in the page: a page that
 * grouped would have to agree with the page that counted.
 */
export interface AgencyStaffedAccount {
  readonly floatAccountId: string;
  /**
   * The account's branch, as an id rather than a code.
   *
   * Both are here because both are needed and they are not interchangeable:
   * the code is what a reader recognises the branch by, and the id is what an
   * employee's own `branch_id` can be compared against. Carrying only the code
   * invites exactly that comparison against a UUID, which is silently false
   * for every employee.
   */
  readonly branchId: string;
  readonly providerCode: string;
  readonly providerName: string;
  readonly providerCategory: string;
  readonly branchCode: string;
  readonly branchName: string;
  readonly tillName: string;
  readonly accountLabel: string | null;
  readonly accountStatus: string;
  readonly operators: readonly AgencyAccountOperatorRow[];
  readonly withdrawn: readonly AgencyAccountOperatorRow[];
}

/**
 * A liability account a provider's payable can be named on.
 *
 * The same shape as `BankAccountOption` without the institution, which a
 * liability does not have. Kept separate rather than widened, because a form
 * that offered both lists one type would be a form that could name a bank
 * account as a payable — which `agency_provider_accounts_guard()` refuses, but
 * only after somebody has chosen it.
 */
export interface LiabilityAccountOption {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly branchId: string | null;
}

// ---------------------------------------------------------------------------
// Commission by day — the Owner's decision 3, client Rule 3
// ---------------------------------------------------------------------------

/**
 * One day's commission on one agent account.
 *
 * ## Why there is no `outstanding` field
 *
 * Because there is no such daily figure. Outstanding is a position — what the
 * provider owes at a moment — and it moves with every transaction and every
 * settlement whenever either happens. A field called `outstanding` on a row
 * dated Tuesday would be read as "still owed for Tuesday's business", and no
 * figure can mean that: a settlement on Friday pays down a balance, not a
 * particular Tuesday.
 *
 * The standing position is `commissionOutstanding` on `AgencyLineCommissionRow`,
 * which comes from the one view that has it. What is here is `movement`, named
 * so it cannot be mistaken for a balance.
 *
 * ## Why `atPointOfSale` is separate from `earned`
 *
 * On a provider whose commission model is `immediate`, recognition and receipt
 * are one event: the commission is taken at the counter and never becomes a
 * receivable. It is inside `earned`, because it was earned, and it is given
 * again on its own so a report does not present it as earned-but-unsettled —
 * which would be reporting a debt that was never owed.
 */
export interface AgencyCommissionDailyRow {
  readonly businessDate: string;
  readonly floatAccountId: string;
  readonly providerId: string;
  readonly providerCode: string;
  readonly providerName: string;
  readonly providerCategory: AgencyProviderCategory;
  readonly branchId: string;
  readonly branchCode: string;
  readonly branchName: string;
  readonly tillName: string;
  readonly label: string | null;
  readonly agentCode: string | null;
  readonly lineMsisdnMasked: string | null;
  readonly transactions: number;
  readonly principal: UgxAmount;
  readonly customerFees: UgxAmount;
  readonly earned: UgxAmount;
  readonly atPointOfSale: UgxAmount;
  /**
   * What was settled *to this account* that day — a payout or a recovery.
   *
   * Not "what the provider paid". A provider-level settlement names a
   * provider and a branch and no account, because a lump sum against a
   * branch's whole position does not say which counter earned it;
   * apportioning it would invent a fact the provider never stated. Those
   * receipts are in `AgencyCommissionRow`, at provider level, and in the
   * settlement register.
   *
   * The three words matter. A label reading just "Settled" would have a
   * reader conclude a paying provider had paid nothing.
   */
  readonly settled: UgxAmount;
  /**
   * Earned, less what was taken at the counter, less what was settled to this
   * account. A movement on the receivable, never a balance — and incomplete
   * as a measure of what is owed, for the reason `settled` gives.
   */
  readonly movement: UgxAmount;
}

// ===========================================================================
// Operational tasks 2 and 5 — the agent-account register, and readiness
// ===========================================================================

/**
 * One row of `agency_agent_account_register`.
 *
 * Named for the view rather than for the thing, because
 * `AgencyAgentAccountRow` already means a row of the Phase 4E money views —
 * an agent *line* with its balances and today's figures. This is the register
 * entry: who the partner is, where the account is, what the partner calls it,
 * and whether it holds float at all.
 *
 * `holdsFloat` is the distinction operational task 2 exists to make. A
 * partner that advances electronic float has one `1320` ledger account per
 * agent account, and `floatAccountCode` names it. A partner that holds the
 * customer's cash and owes it onward has none — giving it one would put an
 * asset on the balance sheet that does not exist — so `floatAccountCode` is
 * null and `bankAccountNumber` is what identifies where the money is owed.
 */
export interface AgencyAgentAccountRegisterRow {
  readonly agentAccountId: string;
  readonly providerId: string;
  readonly providerCode: string;
  readonly providerName: string;
  readonly providerCategory: string;
  readonly floatModel: FloatModel;
  readonly providerIsProvisional: boolean;
  readonly providerIsActive: boolean;
  readonly branchId: string;
  readonly branchCode: string;
  readonly branchName: string;
  readonly tillName: string;
  readonly label: string;
  readonly agentCode: string | null;
  readonly bankAccountNumber: string | null;
  readonly lineMsisdn: string | null;
  readonly floatAccountCode: string | null;
  readonly holdsFloat: boolean;
  readonly status: string;
  readonly statusReason: string | null;
  readonly openedOn: BusinessDate | null;
  readonly closedOn: BusinessDate | null;
  readonly notes: string | null;
  readonly activeStaff: number;
}

/**
 * Whether a provider's configuration is complete enough to go live.
 *
 * `readyToActivate` is every precondition at once. It says the configuration
 * is complete; it does **not** say the authorization has been given, which is
 * a person's decision recorded by `activate_agency_provider()`. A screen
 * showing this is telling the Owner what is outstanding, not offering to
 * decide for them.
 */
export interface AgencyProviderReadinessRow {
  readonly providerId: string;
  readonly providerCode: string;
  readonly providerName: string;
  readonly category: string;
  readonly floatModel: FloatModel;
  readonly commissionModel: CommissionModel;
  readonly commissionSource: 'configured' | 'reported';
  readonly commissionRateBps: number | null;
  readonly commissionFixed: UgxAmount | null;
  readonly isProvisional: boolean;
  readonly isActive: boolean;
  readonly termsReference: string | null;
  readonly termsApprovedAt: string | null;
  readonly floatFacilityLimit: UgxAmount | null;
  readonly facilityReference: string | null;
  readonly facilityApprovedAt: string | null;
  readonly activationReference: string | null;
  readonly activatedAt: string | null;
  readonly deactivatedAt: string | null;
  readonly deactivationReason: string | null;
  readonly termsApproved: boolean;
  readonly commissionDecided: boolean;
  readonly facilityApproved: boolean;
  readonly servicesWithCeiling: number;
  readonly servicesWithThreshold: number;
  readonly openAgentAccounts: number;
  readonly floatHeld: UgxAmount;
  readonly readyToActivate: boolean;
}

/**
 * What is still outstanding before a provider may go live, in words.
 *
 * Derived from the readiness row rather than restated in the database,
 * because the sentences are for a person and the refusals are for a caller.
 * The order matches the order `activate_agency_provider()` checks them in, so
 * the first item here is the first refusal somebody would meet.
 */
export function activationBlockers(row: AgencyProviderReadinessRow): readonly string[] {
  const blockers: string[] = [];
  if (!row.termsApproved) {
    blockers.push(
      'Its commercial terms are not approved. A second Owner or Administrator must approve them against the signed agreement.',
    );
  }
  if (!row.commissionDecided) {
    blockers.push(
      'It records no commission rate and no fixed commission, so what it earns is undecided.',
    );
  }
  if (!row.facilityApproved) {
    blockers.push(
      'It advances electronic float and no facility has been approved, so there is no agreed limit on how much of its money the business may hold.',
    );
  }
  if (row.servicesWithCeiling === 0) {
    blockers.push(
      'No active service states a ceiling, so there is nothing it could be asked to do.',
    );
  }
  if (row.openAgentAccounts === 0) {
    blockers.push('No agent account is open, so there is nothing to transact through.');
  }
  return blockers;
}

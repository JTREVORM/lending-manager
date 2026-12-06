/**
 * The vocabulary of money movement.
 *
 * Phase 10 gave the business a ledger. Phase 11 gives it the four ways money
 * moves that are not a loan: a transfer between its own accounts, an expense,
 * a fee or other income, and the daily count that checks the books against
 * what is actually in the drawer.
 *
 * Nothing in this module computes a balance or decides whether a movement is
 * allowed. The database does both, inside the same transaction that writes
 * the journal — see `supabase/migrations/20261011000200_money_movement.sql`.
 * What lives here is the closed set of words the two sides agree on, so a
 * status string cannot be misspelled into existence on the way through.
 */

import type { UgxAmount } from '@/lib/domain/money';
import type { BusinessDate } from '@/lib/domain/datetime';

/**
 * Where money physically sits.
 *
 * ## An open vocabulary, as of Phase 7 (F17)
 *
 * This was four string literals — and had been wrong since
 * `20261107000100` added `agency_float` and `20261120000200` added
 * `in_transit`, neither of which was ever added here. `cashOnly` in
 * `lib/data/finance.ts` filtered on this list, so a float account and a
 * cash-in-transit account were quietly outside every "cash accounts only"
 * read in the application. That is the shape of defect F17 describes: a
 * second copy of a database vocabulary, kept in step by hand, and not kept.
 *
 * The vocabulary now lives in `public.cash_account_kinds`, which
 * `ledger_accounts.cash_kind` references with a `RESTRICT` foreign key. A code
 * is a `string` here, and what makes that safe is the foreign key rather than
 * a type.
 */
export type CashKind = string;

/** The shape of a code, as `cash_account_kinds_code_shape` states it. */
export const CASH_KIND_CODE = /^[a-z][a-z0-9_]{1,31}$/;

/**
 * Whether this is a well-formed cash-kind code.
 *
 * A shape test. Whether a code names a registered kind is the foreign key's
 * question, and it answers it inside the transaction that writes the row.
 */
export function isCashKind(value: unknown): value is CashKind {
  return typeof value === 'string' && CASH_KIND_CODE.test(value);
}

/** One row of the cash-kind register. */
export interface CashAccountKind {
  readonly code: CashKind;
  readonly name: string;
  readonly description: string | null;
  /** The chart prefix an account of this kind is opened under, e.g. `1020`. */
  readonly accountCodePrefix: string;
  readonly branchProvisioned: boolean;
  readonly singleAccountPerBranch: boolean;
  readonly confirmsReceipts: boolean;
  /**
   * Whether money of this kind is the business's own and spendable at the
   * counter, so a transfer, an expense, an income receipt or a cash
   * reconciliation may touch it. False for agency float and cash in transit.
   */
  readonly spendableAtCounter: boolean;
  /**
   * The `finance_settings` column the Phase 8 settings screen sets this
   * kind's low-balance floor in, or `null` if the screen has no field for it.
   */
  readonly settingsColumn: string | null;
  readonly isActive: boolean;
  readonly sortOrder: number;
}

/** A code-to-display-name map, built once from the register. */
export type CashKindLabels = Readonly<Record<string, string>>;

/**
 * Display names for the six kinds that predate Phase 7.
 *
 * A fallback for a caller with no register to hand, and nothing more: §14
 * asks that a compatibility mapping be told apart from active runtime
 * hardcoding, and this decides nothing and offers nothing.
 */
export const HISTORICAL_CASH_KIND_LABELS: CashKindLabels = {
  cash_at_hand: 'Cash at Hand',
  mtn_mobile_money: 'MTN Mobile Money',
  airtel_money: 'Airtel Money',
  bank: 'Bank',
  in_transit: 'Cash in Transit',
  agency_float: 'Agency Float',
};

/** `sacco_counter` becomes "Sacco counter". See `paymentMethodLabel`. */
function readableCode(code: string): string {
  const words = code.replace(/_/g, ' ').trim();
  return words === '' ? code : words.charAt(0).toUpperCase() + words.slice(1);
}

/** What to call a cash kind on screen. */
export function cashKindLabel(code: string, labels?: CashKindLabels): string {
  return labels?.[code] ?? HISTORICAL_CASH_KIND_LABELS[code] ?? readableCode(code);
}

/** The label map for a set of registered kinds, retired ones included. */
export function cashKindLabels(kinds: readonly CashAccountKind[]): CashKindLabels {
  return Object.fromEntries(kinds.map((kind) => [kind.code, kind.name]));
}

/** The kind with this code, or `undefined`. */
export function findCashAccountKind(
  kinds: readonly CashAccountKind[],
  code: string | null | undefined,
): CashAccountKind | undefined {
  if (code === null || code === undefined) return undefined;
  return kinds.find((kind) => kind.code === code);
}

/**
 * The five kinds of account in the chart.
 *
 * Mirrors `ledger_accounts.account_type`. Assets and expenses increase on the
 * debit side and everything else on the credit side, which is the one piece
 * of accounting here that is not a policy choice — the database constrains it.
 */
export const ACCOUNT_TYPES = [
  'asset',
  'liability',
  'equity',
  'income',
  'expense',
] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export function isAccountType(value: unknown): value is AccountType {
  return (
    typeof value === 'string' && (ACCOUNT_TYPES as readonly string[]).includes(value)
  );
}

export const ACCOUNT_TYPE_LABELS: Readonly<Record<AccountType, string>> = {
  asset: 'Asset',
  liability: 'Liability',
  equity: 'Equity',
  income: 'Income',
  expense: 'Expense',
};

/**
 * What a document that moves money can be.
 *
 * `pending_approval` carries **no journal at all**. Nothing has moved, so
 * there is nothing to post; writing a journal and reversing it on rejection
 * would put two entries in the books for an event that never happened.
 */
export const MOVEMENT_STATUSES = [
  'pending_approval',
  'posted',
  'rejected',
  'reversed',
] as const;

export type MovementStatus = (typeof MOVEMENT_STATUSES)[number];

export function isMovementStatus(value: unknown): value is MovementStatus {
  return (
    typeof value === 'string' && (MOVEMENT_STATUSES as readonly string[]).includes(value)
  );
}

export const MOVEMENT_STATUS_LABELS: Readonly<Record<MovementStatus, string>> = {
  pending_approval: 'Awaiting approval',
  posted: 'Posted',
  rejected: 'Rejected',
  reversed: 'Reversed',
};

/** Only a posted movement has affected the books. */
export function isEffective(status: MovementStatus): boolean {
  return status === 'posted';
}

/**
 * Income is recorded, never approved.
 *
 * Money has already arrived by the time anybody types it in. Holding it in a
 * pending state would leave cash in a drawer the books do not know about,
 * which is the opposite of control — so `other_income.status` has two values
 * where the other documents have four.
 */
export const INCOME_STATUSES = ['posted', 'reversed'] as const;
export type IncomeStatus = (typeof INCOME_STATUSES)[number];

export function isIncomeStatus(value: unknown): value is IncomeStatus {
  return (
    typeof value === 'string' && (INCOME_STATUSES as readonly string[]).includes(value)
  );
}

/**
 * What became of a count.
 *
 * `balanced` is the happy path and posts nothing. `submitted` is a difference
 * nobody has decided about yet, and it stays visible for exactly as long as
 * that is true. `rejected` is a difference somebody looked at and declined to
 * write off — the ledger still says what it said, and the count still
 * disagrees with it.
 */
export const RECONCILIATION_STATUSES = [
  'balanced',
  'submitted',
  'approved',
  'rejected',
] as const;

export type ReconciliationStatus = (typeof RECONCILIATION_STATUSES)[number];

export function isReconciliationStatus(value: unknown): value is ReconciliationStatus {
  return (
    typeof value === 'string' &&
    (RECONCILIATION_STATUSES as readonly string[]).includes(value)
  );
}

export const RECONCILIATION_STATUS_LABELS: Readonly<
  Record<ReconciliationStatus, string>
> = {
  balanced: 'Balanced',
  submitted: 'Difference unresolved',
  approved: 'Difference written off',
  rejected: 'Difference rejected',
};

/** A reconciliation that still needs somebody to decide about it. */
export function needsDecision(status: ReconciliationStatus): boolean {
  return status === 'submitted';
}

/**
 * How a variance reads in words.
 *
 * Positive means more money was found than the books expected. Saying
 * "over" and "short" rather than showing a signed number is how a cashier
 * describes it, and the sign is easy to misread on a dense row.
 */
export function describeVariance(variance: number): string {
  if (variance === 0) return 'Agrees with the ledger';
  return variance > 0 ? 'Over' : 'Short';
}

/** A ledger account as the finance screens read it. */
export interface LedgerAccountSummary {
  readonly accountId: string;
  readonly code: string;
  readonly name: string;
  readonly accountType: AccountType;
  readonly cashKind: CashKind | null;
  readonly branchId: string | null;
  readonly branchName: string | null;
  readonly balance: UgxAmount;
  readonly isPostable: boolean;
  readonly status: 'active' | 'inactive';
}

/**
 * One cash kind's balance at one branch.
 *
 * `spendableAtCounter` is what the *kind* admits in principle, not what is
 * available now: agency float and cash in transit are liquidity the company
 * owns and cannot spend at the counter, and a screen that let either into a
 * transfer or expense picker would be offering money that is not there.
 * Available funds remain `cash_account_availability`'s answer.
 *
 * `kindIsActive` is false for a kind that may no longer be opened but still
 * holds money. Phase 7 §8: deactivating a kind must not rewrite history, so
 * the balance keeps reporting; the flag is there for a screen that wants to
 * mark it.
 */
export interface BranchCashHolding {
  readonly cashKind: CashKind;
  readonly name: string;
  readonly sortOrder: number;
  readonly spendableAtCounter: boolean;
  readonly kindIsActive: boolean;
  readonly balance: UgxAmount;
}

/**
 * One branch's liquidity, as the dashboard and the finance pages show it.
 *
 * Phase 7 §10. `holdings` carries one entry per registered cash kind, in the
 * register's own order, rather than a field per kind: registering a seventh
 * kind on the settings screen adds a column to the table with no code change,
 * and nothing in this type names MTN, Airtel or any other provider.
 *
 * `totalLiquidity` is every account carrying a cash kind, so it equals the sum
 * of `holdings` — agency float and cash in transit included. It is read from
 * `branch_liquidity` rather than summed here, so the two remain independent
 * arithmetic over the same ledger and `certifyFinancialReconciliation` can
 * compare them.
 */
export interface BranchCashPosition {
  readonly branchId: string;
  readonly branchCode: string;
  readonly branchName: string;
  readonly holdings: readonly BranchCashHolding[];
  readonly totalLiquidity: UgxAmount;
}

export interface TransferRow {
  readonly id: string;
  readonly transferNumber: string;
  readonly branchId: string;
  readonly branchName: string;
  readonly transferDate: BusinessDate;
  readonly amount: UgxAmount;
  readonly status: MovementStatus;
  readonly fromAccountName: string;
  readonly fromCashKind: CashKind | null;
  readonly toAccountName: string;
  readonly toCashKind: CashKind | null;
  readonly externalReference: string | null;
  readonly description: string;
  readonly initiatedByLabel: string;
  readonly approvedByLabel: string | null;
  readonly decisionReason: string | null;
}

export interface ExpenseRow {
  readonly id: string;
  readonly expenseNumber: string;
  readonly branchId: string;
  readonly branchName: string;
  readonly expenseDate: BusinessDate;
  readonly amount: UgxAmount;
  readonly effectiveAmount: UgxAmount;
  readonly status: MovementStatus;
  readonly categoryCode: string;
  readonly categoryName: string;
  readonly paymentAccountName: string;
  readonly paymentCashKind: CashKind | null;
  readonly payee: string | null;
  readonly description: string;
  readonly externalReference: string | null;
  readonly receiptPath: string | null;
  readonly recordedByLabel: string;
  readonly approvedByLabel: string | null;
  readonly decisionReason: string | null;
}

export interface IncomeRow {
  readonly id: string;
  readonly incomeNumber: string;
  readonly branchId: string;
  readonly branchName: string;
  readonly incomeDate: BusinessDate;
  readonly amount: UgxAmount;
  readonly effectiveAmount: UgxAmount;
  readonly status: IncomeStatus;
  readonly categoryCode: string;
  readonly categoryName: string;
  readonly receivingAccountName: string;
  readonly receivingCashKind: CashKind | null;
  readonly payer: string | null;
  readonly clientId: string | null;
  readonly clientNumber: string | null;
  readonly clientName: string | null;
  readonly loanId: string | null;
  readonly loanNumber: string | null;
  readonly description: string;
  readonly externalReference: string | null;
  readonly recordedByLabel: string;
}

export interface ReconciliationRow {
  readonly id: string;
  readonly reconciliationNumber: string;
  readonly branchId: string;
  readonly branchName: string;
  readonly accountCode: string;
  readonly accountName: string;
  readonly cashKind: CashKind | null;
  readonly businessDate: BusinessDate;
  readonly systemBalance: UgxAmount;
  readonly countedBalance: UgxAmount;
  /** Counted less system. Positive is over, negative is short. */
  readonly variance: number;
  readonly status: ReconciliationStatus;
  readonly explanation: string | null;
  readonly performedByLabel: string;
  readonly reviewedByLabel: string | null;
  readonly reviewNotes: string | null;
}

/** One line of the general ledger. */
export interface LedgerLine {
  readonly lineId: string;
  readonly entryId: string;
  readonly entryNumber: string;
  readonly entryDate: BusinessDate;
  readonly branchName: string;
  readonly sourceType: string;
  readonly entryDescription: string;
  readonly accountCode: string;
  readonly accountName: string;
  readonly accountType: AccountType;
  readonly debit: UgxAmount;
  readonly credit: UgxAmount;
  /** Signed the way the account is read, so a filtered sum is that slice's movement. */
  readonly signedAmount: number;
  readonly memo: string | null;
  readonly loanId: string | null;
  readonly clientId: string | null;
  readonly reversedByEntryId: string | null;
}

/**
 * How a source type reads on a screen.
 *
 * The journal's `source_type` is the event that produced the entry, and a
 * person reading the general ledger wants the event, not the enum.
 */
export const JOURNAL_SOURCE_LABELS: Readonly<Record<string, string>> = {
  opening_balance: 'Opening balance',
  loan_disbursement: 'Loan disbursed',
  loan_repayment: 'Repayment',
  payment_reversal: 'Payment reversed',
  penalty_charge: 'Penalty charged',
  transfer: 'Transfer',
  transfer_reversal: 'Transfer reversed',
  expense: 'Expense',
  expense_reversal: 'Expense reversed',
  other_income: 'Other income',
  other_income_reversal: 'Income reversed',
  reconciliation_adjustment: 'Reconciliation adjustment',
  adjustment: 'Adjustment',
};

export function describeJournalSource(sourceType: string): string {
  return JOURNAL_SOURCE_LABELS[sourceType] ?? sourceType;
}

// ---------------------------------------------------------------------------
// Decision A — available funds, confirmation and bank clearance
// ---------------------------------------------------------------------------

/**
 * What one cash account may actually pay out.
 *
 * Three figures rather than one, and the distinction is the point. `booked` is
 * what the ledger says. `pendingConfirmation` is money that has been received
 * and recorded — so it counts for the borrower who paid it — and that nobody
 * has yet counted, so it does not count for the company. `available` is the
 * difference, and it is the only one a payout is measured against.
 *
 * There is deliberately no branch total here. A branch's liquidity is never a
 * funding source: the money has to be in the account it is leaving.
 */
export interface CashAccountAvailability {
  readonly accountId: string;
  readonly code: string;
  readonly name: string;
  readonly cashKind: string;
  readonly branchId: string;
  readonly booked: UgxAmount;
  readonly pendingConfirmation: UgxAmount;
  readonly available: UgxAmount;
  readonly pendingReceipts: number;
}

/** A receipt waiting for a second officer to say the money is really there. */
export interface PendingReceiptRow {
  readonly id: string;
  readonly journalEntryId: string;
  readonly accountId: string;
  readonly accountName: string;
  readonly branchId: string;
  readonly amount: UgxAmount;
  readonly sourceType: string;
  readonly recordedByLabel: string;
  readonly createdAt: string;
}

export const RECEIPT_SOURCE_LABELS: Readonly<Record<string, string>> = {
  loan_repayment: 'Loan repayment',
  savings_deposit: 'Savings deposit',
  membership_fee: 'Registration fee',
  other_income: 'Other income',
};

export type BankDepositStatus =
  'submitted' | 'cleared' | 'under_investigation' | 'returned_to_till' | 'reversed';

/**
 * Labels that say where the money is, not how the paperwork feels.
 *
 * "In transit" rather than "pending", because a cashier reading "pending"
 * reasonably assumes the bank has it and the record is catching up. It has
 * not: the money is out of the till, not yet at the bank, and spendable by
 * nobody.
 */
export const DEPOSIT_STATUS_LABELS: Readonly<Record<BankDepositStatus, string>> = {
  submitted: 'In transit',
  cleared: 'Cleared by the bank',
  under_investigation: 'Under investigation',
  returned_to_till: 'Returned to the till',
  reversed: 'Clearance reversed',
};

export interface BankDepositRow {
  readonly id: string;
  readonly depositNumber: string;
  readonly branchId: string;
  readonly amount: UgxAmount;
  readonly depositDate: string;
  readonly status: BankDepositStatus;
  readonly fromAccountId: string;
  readonly bankAccountId: string;
  readonly bankReference: string | null;
  readonly bankValueDate: string | null;
  readonly description: string | null;
  readonly recordedByLabel: string;
  readonly verifiedByLabel: string | null;
  readonly investigationReason: string | null;
}

// ===========================================================================
// Operational task 3 — the money the business was started and funded with
// ===========================================================================

/**
 * Equity or borrowing, and why the distinction is the whole table.
 *
 * Equity is the owner's own money: not repayable, carrying no interest, and
 * crediting the 3000 series. The business's net worth rises by the whole
 * amount.
 *
 * Borrowing is somebody else's money: repayable, possibly interest-bearing,
 * and crediting a 2300-series liability. Net worth does not change at all —
 * an asset and a liability arrive together.
 */
export type CapitalFundingKind = 'equity' | 'borrowing';

export const CAPITAL_FUNDING_KIND_LABELS: Readonly<Record<CapitalFundingKind, string>> = {
  equity: 'Owner’s capital',
  borrowing: 'Borrowed',
};

export type CapitalFundingStatus = 'submitted' | 'verified' | 'rejected' | 'reversed';

/**
 * Labels that say what has happened to the money, not how the form feels.
 *
 * "Awaiting verification" rather than "pending", because nothing has posted:
 * the figure is a claim about evidence until a second officer has checked it
 * against the slip, and a reader who sees "pending" reasonably assumes the
 * ledger already carries it.
 */
export const CAPITAL_FUNDING_STATUS_LABELS: Readonly<
  Record<CapitalFundingStatus, string>
> = {
  submitted: 'Awaiting verification',
  verified: 'Posted',
  rejected: 'Rejected',
  reversed: 'Reversed',
};

export type CapitalEvidenceKind =
  | 'bank_transfer'
  | 'cash_deposit'
  | 'cheque'
  | 'mobile_money'
  | 'internal_voucher'
  | 'other';

/**
 * What the evidence for a capital contribution is.
 *
 * ## Why `internal_voucher` exists — Phase 5, Decision A
 *
 * Every other kind on this list is a document somebody else produced, and it
 * carries a reference printed on it. `internal_voucher` is the one kind that
 * does not: cash handed to the business in person has no slip, no transfer
 * and no cheque, so POLYTOS issues the voucher number itself.
 *
 * Before this the list had no such kind, and a legitimate cash contribution
 * could only be recorded by typing an invented number into a field labelled
 * "the number on the slip, transfer or cheque" — which is worse than no
 * record, because the next person to read it believes there is a bank
 * document to check it against.
 *
 * ## The labels say which side of that line each kind is on
 *
 * `cash_deposit` reads "Cash paid in at the bank", not "Cash deposit". It is
 * an *external* kind: paying cash in over a bank counter produces a deposit
 * slip with a number on it. An operator reading "Cash deposit" beside "Bank
 * transfer" would reasonably pick it for cash handed over at the office,
 * which is the one case it is not for — so the label names the bank.
 */
export const CAPITAL_EVIDENCE_KIND_LABELS: Readonly<Record<CapitalEvidenceKind, string>> =
  {
    bank_transfer: 'Bank transfer',
    cash_deposit: 'Cash paid in at the bank (deposit slip)',
    cheque: 'Cheque',
    mobile_money: 'Mobile money transfer',
    internal_voucher: 'Cash received in person (internal voucher)',
    other: 'Another document with a reference on it',
  };

/**
 * The kinds whose reference is printed on a document the business did not
 * produce, and must therefore be supplied by whoever records the entry.
 *
 * Decision A relaxed nothing for these. The list is exported so the form, the
 * validation schema and the tests all read the same rule rather than each
 * restating "everything except a voucher".
 */
export const CAPITAL_EXTERNAL_EVIDENCE_KINDS: readonly CapitalEvidenceKind[] = [
  'bank_transfer',
  'cash_deposit',
  'cheque',
  'mobile_money',
  'other',
];

/** Whether this evidence kind points at a document the business did not issue. */
export function isExternalCapitalEvidence(kind: CapitalEvidenceKind): boolean {
  return kind !== 'internal_voucher';
}

export function isCapitalFundingKind(value: unknown): value is CapitalFundingKind {
  return value === 'equity' || value === 'borrowing';
}

export function isCapitalFundingStatus(value: unknown): value is CapitalFundingStatus {
  return (
    value === 'submitted' ||
    value === 'verified' ||
    value === 'rejected' ||
    value === 'reversed'
  );
}

export function isCapitalEvidenceKind(value: unknown): value is CapitalEvidenceKind {
  return (
    value === 'bank_transfer' ||
    value === 'cash_deposit' ||
    value === 'cheque' ||
    value === 'mobile_money' ||
    value === 'internal_voucher' ||
    value === 'other'
  );
}

/**
 * One row of `capital_funding_register`.
 *
 * `fundedOn` is the date the evidence bears and may be years old — that is
 * how an opening balance is recorded. `journalEntryDate` is the accounting
 * date, which is always the day the funding was verified. Both are carried
 * because they answer different questions and conflating them is how a
 * prior-year balance sheet stops reconciling.
 */
export interface CapitalFundingRow {
  readonly fundingId: string;
  readonly fundingNumber: string;
  readonly branchId: string;
  readonly branchCode: string;
  readonly branchName: string;
  readonly fundingKind: CapitalFundingKind;
  readonly amount: UgxAmount;
  readonly funderName: string;
  readonly interestRateBps: number | null;
  readonly repaymentDueOn: string | null;
  readonly fundedOn: string;
  readonly evidenceKind: CapitalEvidenceKind;
  readonly evidenceReference: string;
  readonly description: string | null;
  readonly status: CapitalFundingStatus;
  readonly destinationAccountCode: string;
  readonly destinationAccountName: string;
  readonly capitalAccountCode: string;
  readonly capitalAccountName: string;
  readonly recordedByLabel: string;
  /**
   * Who recorded it, by profile id.
   *
   * A label is not an identity: two members of staff may share a name, and
   * it is free text written at the moment of the act. The id is here so the
   * register can compare the signed-in person against the officer and
   * withhold an action the separation of duties would refuse, rather than
   * offering a button that always fails. Phase 5.
   */
  readonly recordedBy: string | null;
  readonly recordedAt: string | null;
  readonly verifiedByLabel: string | null;
  /** Who verified it, by profile id. See `recordedBy`. */
  readonly verifiedBy: string | null;
  readonly verifiedAt: string | null;
  readonly verificationNote: string | null;
  readonly rejectedByLabel: string | null;
  readonly rejectionReason: string | null;
  readonly reversedByLabel: string | null;
  readonly reversalReason: string | null;
  readonly journalEntryNumber: string | null;
  readonly journalEntryDate: string | null;
}

/**
 * What the register adds up to, split the way a balance sheet reads it.
 *
 * Only `verified` rows count. A submitted funding has posted nothing and a
 * rejected or reversed one is not capital the business holds, so including
 * either would make this total disagree with the ledger — which is the one
 * thing a figure like this must never do.
 */
export interface CapitalPosition {
  readonly equity: UgxAmount;
  readonly borrowings: UgxAmount;
  readonly total: UgxAmount;
  readonly awaitingVerification: number;
}

/**
 * One ledger account a form may offer, with nothing a form does not need.
 *
 * No balance and no branch: a picker that showed a balance would be showing a
 * figure read at render time and acted on later, and the account's branch is
 * decided by the account itself — `capital_funding_accounts_guard()` refuses
 * a destination belonging to another branch, under lock, at the moment of
 * recording.
 */
export interface LedgerAccountOption {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  /**
   * For a destination account, what kind of money place it is.
   *
   * Optional, because the equity and borrowing pickers are credit accounts
   * and have none. Present on destinations so a picker can offer only the
   * accounts the entry being recorded is allowed to use — Phase 5, Decision
   * A: money evidenced by an internal cash voucher must land in the till, and
   * a picker that offered the bank account would be offering a refusal.
   */
  readonly cashKind?: 'cash_at_hand' | 'bank';
}

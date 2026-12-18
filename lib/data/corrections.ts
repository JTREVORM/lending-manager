import 'server-only';

/**
 * What the Owner's correction screens read.
 *
 * ## Why these reads are here and not in the pages
 *
 * The same reason `loadLoanFormData` exists: a correction screen that read
 * its own choices would be a second opinion about who may be corrected and
 * from which account the money came. One loader per screen, read server-side,
 * so the correction form and the function behind it cannot disagree about
 * what was on offer.
 *
 * ## None of this decides anything
 *
 * Every list below is narrowed to what the database would accept — a borrower
 * whose standing permits an agreement, a cash account that is active — so a
 * screen does not offer a choice the act then refuses. The act refuses it
 * anyway if the world moved in between, which is the point of narrowing here
 * rather than validating here.
 */

import { logger } from '@/lib/logger';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { toBusinessDate, type BusinessDate } from '@/lib/domain/datetime';
import { toUgx, type UgxAmount } from '@/lib/domain/money';

type Raw = Readonly<Record<string, unknown>>;

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const nullableText = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null;
const money = (value: unknown): UgxAmount => toUgx(Number(value ?? 0));

/** A borrower an agreement may be registered against. */
export interface CorrectionClientOption {
  readonly id: string;
  readonly clientNumber: string;
  readonly fullName: string;
  readonly status: string;
  readonly label: string;
}

/** A company account the principal could have been paid out of. */
export interface CorrectionFundingAccount {
  readonly accountId: string;
  readonly code: string;
  readonly name: string;
  readonly balance: UgxAmount;
  readonly branchId: string | null;
}

export interface TakeOnFormData {
  readonly clients: readonly CorrectionClientOption[];
  readonly fundingAccounts: readonly CorrectionFundingAccount[];
  /** True when either list could not be read, so the screen can say so. */
  readonly degraded: boolean;
}

/**
 * The choices a take-on offers.
 *
 * Active **and** inactive borrowers, which looks wrong and is not:
 * `take_on_existing_agreement` accepts both and refuses every other standing.
 * An agreement from the paper register frequently belongs to somebody who has
 * not borrowed since, and a list of active clients only would hide exactly the
 * borrowers a cutover is about. Suspended, blacklisted and archived records
 * are absent, because the function refuses them and says to resolve the
 * client's standing first.
 */
export async function loadTakeOnFormData(): Promise<TakeOnFormData> {
  const supabase = await createSupabaseServerClient();

  const [clients, accounts] = await Promise.all([
    supabase
      .from('clients')
      .select('id, full_name, client_number, status')
      .in('status', ['active', 'inactive'])
      .order('full_name', { ascending: true })
      .limit(1_000),
    supabase
      .from('ledger_account_balances')
      .select('account_id, code, name, balance, branch_id, status')
      .not('cash_kind', 'is', null)
      .eq('status', 'active')
      .order('code', { ascending: true }),
  ]);

  if (clients.error !== null) {
    logger.error('The borrower list could not be read for a take-on.', {
      code: clients.error.code,
    });
  }

  if (accounts.error !== null) {
    logger.error('The cash accounts could not be read for a take-on.', {
      code: accounts.error.code,
    });
  }

  return {
    clients: (clients.data ?? []).map((raw) => {
      const row = raw as Raw;
      return {
        id: text(row.id),
        clientNumber: text(row.client_number),
        fullName: text(row.full_name),
        status: text(row.status),
        label: `${text(row.full_name)} (${text(row.client_number)})`,
      };
    }),
    fundingAccounts: (accounts.data ?? []).map((raw) => {
      const row = raw as Raw;
      return {
        accountId: text(row.account_id),
        code: text(row.code),
        name: text(row.name),
        balance: money(row.balance),
        branchId: nullableText(row.branch_id),
      };
    }),
    degraded: clients.error !== null || accounts.error !== null,
  };
}

/** A repayment already recorded against the record being corrected. */
export interface RecordedCollection {
  readonly paymentNumber: string;
  readonly date: BusinessDate;
  readonly amount: UgxAmount;
  readonly isLegacyOpening: boolean;
}

export interface LoanCorrectionContext {
  /** Every posted repayment on the record, oldest first. */
  readonly collections: readonly RecordedCollection[];
  readonly collected: UgxAmount;
  /** How many collections the record's own schedule holds. */
  readonly installmentCount: number;
  /**
   * How the record came onto these books, read from its own journal entry.
   *
   * This is what decides which funding treatments the correction may use, and
   * it is read from the ledger rather than inferred from the loan's status,
   * for the reason `take_on_existing_agreement` reads it there: what somebody
   * believes about how a loan was funded is exactly what may be wrong.
   *
   * `legacy_loan_opening` — the principal left before these books opened, so
   * the correction may carry the position over as an opening position.
   * `loan_disbursement` — this system paid the cash out, and it cannot be paid
   * out again, so the only permitted treatment is `superseded_record`.
   * `null` — no funding entry at all, which is a record that was never
   * disbursed.
   */
  readonly fundingSource: 'legacy_loan_opening' | 'loan_disbursement' | null;
}

/**
 * What a correction needs to know about the record it is replacing.
 *
 * The repayments are read so the form can offer them back: every shilling
 * already collected has to be carried onto the corrected agreement, and asking
 * an Owner to retype a borrower's payment history from a screen two tabs away
 * is how a figure gets dropped.
 */
export async function getLoanCorrectionContext(
  loanId: string,
): Promise<LoanCorrectionContext> {
  const supabase = await createSupabaseServerClient();

  const [payments, funding, installments] = await Promise.all([
    supabase
      .from('loan_payments')
      .select('payment_number, received_at, amount, status, is_legacy_opening')
      .eq('loan_id', loanId)
      .eq('status', 'posted')
      .order('received_at', { ascending: true }),
    supabase
      .from('journal_entries')
      .select('source_type, posted_at')
      .eq('loan_id', loanId)
      .in('source_type', ['legacy_loan_opening', 'loan_disbursement'])
      .order('posted_at', { ascending: true })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('loan_installments')
      .select('id', { count: 'exact', head: true })
      .eq('loan_id', loanId),
  ]);

  if (payments.error !== null) {
    logger.warn('The repayments on a record being corrected could not be read.', {
      code: payments.error.code,
    });
  }

  const collections = (payments.data ?? []).map((raw) => {
    const row = raw as Raw;
    return {
      paymentNumber: text(row.payment_number),
      // The business day the receipt belongs to. Taken from the instant here
      // rather than from `payment_register.business_date`, because the figure
      // this feeds is a date on a new agreement and must be the date on the
      // old receipt.
      date: toBusinessDate(text(row.received_at).slice(0, 10)),
      amount: money(row.amount),
      isLegacyOpening: row.is_legacy_opening === true,
    };
  });

  const source = funding.data === null ? null : text((funding.data as Raw).source_type);

  return {
    collections,
    collected: toUgx(collections.reduce((running, row) => running + row.amount, 0)),
    installmentCount: installments.count ?? 0,
    fundingSource:
      source === 'legacy_loan_opening' || source === 'loan_disbursement' ? source : null,
  };
}

/** Two records the database thinks may be one borrower. */
export interface DuplicateCandidate {
  readonly leftClientId: string;
  readonly leftClientNumber: string;
  readonly leftFullName: string;
  readonly rightClientId: string;
  readonly rightClientNumber: string;
  readonly rightFullName: string;
  readonly sharesNin: boolean;
  readonly sharesPhone: boolean;
  readonly nameSimilarity: number;
  readonly score: number;
}

/**
 * The merge worklist.
 *
 * `client_duplicate_candidates()` does the matching: shared national
 * identification number, shared telephone, and name similarity above the
 * business's own threshold. It is read rather than recomputed here for the
 * reason every report in this application reads a view — a second matcher in
 * TypeScript would eventually disagree with the one the merge is judged by,
 * and the disagreement would show up as a pair the screen offers and the
 * database refuses.
 *
 * The function requires `clients:view` of its caller and returns nothing to a
 * session that holds none, so an empty list here means "none to show you"
 * rather than "none exist" — which is the same thing from the reader's side,
 * and the route itself is already behind `clients:merge`.
 */
export async function listDuplicateCandidates(): Promise<readonly DuplicateCandidate[]> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc('client_duplicate_candidates');

  if (error !== null) {
    logger.warn('The duplicate-client worklist could not be read.', {
      code: error.code,
    });
    return [];
  }

  return (data ?? []).map((raw) => {
    const row = raw as Raw;
    return {
      leftClientId: text(row.left_client_id),
      leftClientNumber: text(row.left_client_number),
      leftFullName: text(row.left_full_name),
      rightClientId: text(row.right_client_id),
      rightClientNumber: text(row.right_client_number),
      rightFullName: text(row.right_full_name),
      sharesNin: row.shares_nin === true,
      sharesPhone: row.shares_phone === true,
      nameSimilarity: Number(row.name_similarity ?? 0),
      score: Number(row.score ?? 0),
    };
  });
}

// ===========================================================================
// The correction registers
//
// `restate_loan_agreement`, `take_on_existing_agreement` and
// `merge_client_records` each write a register row of their own, holding the
// position before and the position after. They are read rather than
// reconstructed from the audit trail for the reason §78 keeps the two apart:
// the audit trail records who did what, and these hold what the money did.
// ===========================================================================

/** One withdrawal, with the position on either side of it. */
export interface LoanRestatementRecord {
  readonly id: string;
  readonly loanId: string;
  readonly loanNumber: string;
  readonly reason: string;
  readonly restatedAt: string;
  readonly restatedByLabel: string;
  readonly beforeStatus: string;
  readonly beforePrincipal: UgxAmount;
  readonly beforeInterest: UgxAmount;
  readonly beforeTotal: UgxAmount;
  readonly beforeCollected: UgxAmount;
  readonly beforeOutstanding: UgxAmount;
  readonly beforeInstallments: number;
  readonly beforePayments: number;
  readonly replacementLoanId: string | null;
  readonly replacementLoanNumber: string | null;
  readonly afterPrincipal: UgxAmount | null;
  readonly afterInterest: UgxAmount | null;
  readonly afterTotal: UgxAmount | null;
  readonly afterCollected: UgxAmount | null;
  /** What the withdrawal journal moved, and to which account. */
  readonly adjustmentAmount: UgxAmount;
  readonly adjustmentAccountCode: string | null;
}

const nullableMoney = (value: unknown): UgxAmount | null =>
  value === null || value === undefined ? null : toUgx(Number(value));

function toRestatement(raw: Raw): LoanRestatementRecord {
  return {
    id: text(raw.id),
    loanId: text(raw.loan_id),
    loanNumber: text(raw.loan_number),
    reason: text(raw.reason),
    restatedAt: text(raw.restated_at),
    restatedByLabel: text(raw.restated_by_label),
    beforeStatus: text(raw.before_status),
    beforePrincipal: money(raw.before_principal),
    beforeInterest: money(raw.before_interest),
    beforeTotal: money(raw.before_total),
    beforeCollected: money(raw.before_total_collected),
    beforeOutstanding: money(raw.before_total_outstanding),
    beforeInstallments: Number(raw.before_installments ?? 0),
    beforePayments: Number(raw.before_payments ?? 0),
    replacementLoanId: nullableText(raw.replacement_loan_id),
    replacementLoanNumber: nullableText(raw.replacement_loan_number),
    afterPrincipal: nullableMoney(raw.after_principal),
    afterInterest: nullableMoney(raw.after_interest),
    afterTotal: nullableMoney(raw.after_total),
    afterCollected: nullableMoney(raw.after_total_collected),
    adjustmentAmount: money(raw.adjustment_amount),
    adjustmentAccountCode: nullableText(raw.adjustment_account_code),
  };
}

const RESTATEMENT_COLUMNS = `
  id, loan_id, loan_number, reason, restated_at, restated_by_label,
  before_status, before_principal, before_interest, before_total,
  before_total_collected, before_total_outstanding, before_installments,
  before_payments, replacement_loan_id, replacement_loan_number,
  after_principal, after_interest, after_total, after_total_collected,
  adjustment_amount, adjustment_account_code
`;

/**
 * Every agreement correction, newest first.
 *
 * With `loanId`, the corrections touching that loan from either side: the ones
 * that withdrew it, and the one that replaced a record with it. A corrected
 * loan's own page should show what it corrected, not only what corrected it.
 */
export async function listLoanRestatements(options?: {
  readonly loanId?: string;
  readonly limit?: number;
}): Promise<readonly LoanRestatementRecord[]> {
  const supabase = await createSupabaseServerClient();

  let query = supabase
    .from('loan_restatements')
    .select(RESTATEMENT_COLUMNS)
    .order('restated_at', { ascending: false })
    .limit(Math.min(200, Math.max(1, options?.limit ?? 25)));

  if (options?.loanId !== undefined) {
    query = query.or(
      `loan_id.eq.${options.loanId},replacement_loan_id.eq.${options.loanId}`,
    );
  }

  const { data, error } = await query;

  if (error !== null) {
    logger.warn('The agreement corrections could not be read.', { code: error.code });
    return [];
  }

  return (data ?? []).map((raw) => toRestatement(raw as Raw));
}

/** One agreement registered from outside this system. */
export interface LoanTakeOnRecord {
  readonly id: string;
  readonly sourceReference: string;
  readonly loanId: string;
  readonly clientId: string;
  readonly agreementDate: BusinessDate;
  readonly principal: UgxAmount;
  readonly interest: UgxAmount;
  readonly total: UgxAmount;
  readonly daily: UgxAmount;
  readonly collected: UgxAmount;
  readonly fundingTreatment: string;
  readonly installmentsWritten: number;
  readonly repaymentsWritten: number;
  readonly openingReceivable: UgxAmount;
  readonly supersedesLoanId: string | null;
  readonly takenOnAt: string;
  readonly takenOnByLabel: string;
}

export async function listLoanTakeOns(options?: {
  readonly limit?: number;
}): Promise<readonly LoanTakeOnRecord[]> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('loan_take_ons')
    .select(
      `id, source_reference, loan_id, client_id, agreement_date, source_principal,
       source_interest, source_total, source_daily, source_collected,
       funding_treatment, installments_written, repayments_written,
       opening_receivable, supersedes_loan_id, taken_on_at, taken_on_by_label`,
    )
    .order('taken_on_at', { ascending: false })
    .limit(Math.min(200, Math.max(1, options?.limit ?? 25)));

  if (error !== null) {
    logger.warn('The registered agreements could not be read.', { code: error.code });
    return [];
  }

  return (data ?? []).map((item) => {
    const row = item as Raw;
    return {
      id: text(row.id),
      sourceReference: text(row.source_reference),
      loanId: text(row.loan_id),
      clientId: text(row.client_id),
      agreementDate: toBusinessDate(text(row.agreement_date)),
      principal: money(row.source_principal),
      interest: money(row.source_interest),
      total: money(row.source_total),
      daily: money(row.source_daily),
      collected: money(row.source_collected),
      fundingTreatment: text(row.funding_treatment),
      installmentsWritten: Number(row.installments_written ?? 0),
      repaymentsWritten: Number(row.repayments_written ?? 0),
      openingReceivable: money(row.opening_receivable),
      supersedesLoanId: nullableText(row.supersedes_loan_id),
      takenOnAt: text(row.taken_on_at),
      takenOnByLabel: text(row.taken_on_by_label),
    };
  });
}

/** One merge of two records of a borrower, with the position on both sides. */
export interface ClientMergeRecord {
  readonly id: string;
  readonly keptClientId: string;
  readonly keptClientNumber: string;
  readonly mergedClientId: string;
  readonly mergedClientNumber: string;
  readonly reason: string;
  readonly keptLoansBefore: number;
  readonly mergedLoansBefore: number;
  readonly keptCollectedBefore: UgxAmount;
  readonly mergedCollectedBefore: UgxAmount;
  readonly keptLoansAfter: number;
  readonly keptCollectedAfter: UgxAmount;
  readonly loansMoved: number;
  readonly identitiesMoved: number;
  readonly guarantorLinksMoved: number;
  readonly mergedAt: string;
  readonly mergedByLabel: string;
}

export async function listClientMerges(options?: {
  readonly limit?: number;
}): Promise<readonly ClientMergeRecord[]> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('client_merges')
    .select(
      `id, kept_client_id, kept_client_number, merged_client_id, merged_client_number,
       reason, kept_loans_before, merged_loans_before, kept_collected_before,
       merged_collected_before, kept_loans_after, kept_collected_after, loans_moved,
       identities_moved, guarantor_links_moved, merged_at, merged_by_label`,
    )
    .order('merged_at', { ascending: false })
    .limit(Math.min(200, Math.max(1, options?.limit ?? 25)));

  if (error !== null) {
    logger.warn('The record merges could not be read.', { code: error.code });
    return [];
  }

  return (data ?? []).map((item) => {
    const row = item as Raw;
    return {
      id: text(row.id),
      keptClientId: text(row.kept_client_id),
      keptClientNumber: text(row.kept_client_number),
      mergedClientId: text(row.merged_client_id),
      mergedClientNumber: text(row.merged_client_number),
      reason: text(row.reason),
      keptLoansBefore: Number(row.kept_loans_before ?? 0),
      mergedLoansBefore: Number(row.merged_loans_before ?? 0),
      keptCollectedBefore: money(row.kept_collected_before),
      mergedCollectedBefore: money(row.merged_collected_before),
      keptLoansAfter: Number(row.kept_loans_after ?? 0),
      keptCollectedAfter: money(row.kept_collected_after),
      loansMoved: Number(row.loans_moved ?? 0),
      identitiesMoved: Number(row.identities_moved ?? 0),
      guarantorLinksMoved: Number(row.guarantor_links_moved ?? 0),
      mergedAt: text(row.merged_at),
      mergedByLabel: text(row.merged_by_label),
    };
  });
}

// ===========================================================================
// Two records, one guarantor
//
// The same shape as the borrower worklist above, and here for the same
// reason: the matching is `guarantor_duplicate_candidates()`, in the
// database, and the merge it feeds is `merge_guarantor_records()`. A second
// matcher written in TypeScript would eventually offer a pair the merge then
// refused.
//
// A guarantor has no reference number — nobody issues one, because a
// guarantor is not a customer — so a pair is identified by name, telephone
// and the date each was registered. That is what the screen has to show
// somebody choosing which of the two survives.
// ===========================================================================

/** Two live guarantor records that may be one person. */
export interface GuarantorDuplicateCandidate {
  readonly leftGuarantorId: string;
  readonly leftFullName: string;
  readonly leftPhone: string;
  readonly leftRegisteredAt: string;
  readonly rightGuarantorId: string;
  readonly rightFullName: string;
  readonly rightPhone: string;
  readonly rightRegisteredAt: string;
  readonly sharesNin: boolean;
  readonly sharesPhone: boolean;
  readonly nameSimilarity: number;
  readonly score: number;
}

/**
 * The guarantor merge worklist.
 *
 * `guarantor_duplicate_candidates()` requires `guarantors:view` of its caller
 * and returns nothing to a session holding none, so an empty list here means
 * "none to show you" rather than "none exist" — the same thing from the
 * reader's side. The route itself is behind `guarantors:merge`.
 */
export async function listGuarantorDuplicateCandidates(): Promise<
  readonly GuarantorDuplicateCandidate[]
> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc('guarantor_duplicate_candidates');

  if (error !== null) {
    logger.warn('The duplicate-guarantor worklist could not be read.', {
      code: error.code,
    });
    return [];
  }

  return (data ?? []).map((item) => {
    const row = item as Raw;
    return {
      leftGuarantorId: text(row.left_guarantor_id),
      leftFullName: text(row.left_full_name),
      leftPhone: text(row.left_phone),
      leftRegisteredAt: text(row.left_registered_at),
      rightGuarantorId: text(row.right_guarantor_id),
      rightFullName: text(row.right_full_name),
      rightPhone: text(row.right_phone),
      rightRegisteredAt: text(row.right_registered_at),
      sharesNin: row.shares_nin === true,
      sharesPhone: row.shares_phone === true,
      nameSimilarity: Number(row.name_similarity ?? 0),
      score: Number(row.score ?? 0),
    };
  });
}

/** One guarantor merge, with what each record stood behind on either side. */
export interface GuarantorMergeRecord {
  readonly id: string;
  readonly keptGuarantorId: string;
  readonly keptFullName: string;
  readonly mergedGuarantorId: string;
  readonly mergedFullName: string;
  readonly reason: string;
  readonly keptLoansBefore: number;
  readonly mergedLoansBefore: number;
  readonly keptLoansAfter: number;
  readonly loanLinksMoved: number;
  readonly clientLinksMoved: number;
  readonly identityMoved: boolean;
  readonly photographMoved: boolean;
  readonly mergedAt: string;
  readonly mergedByLabel: string;
}

export async function listGuarantorMerges(options?: {
  readonly limit?: number;
}): Promise<readonly GuarantorMergeRecord[]> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('guarantor_merges')
    .select(
      `id, kept_guarantor_id, kept_full_name, merged_guarantor_id, merged_full_name,
       reason, kept_loans_before, merged_loans_before, kept_loans_after,
       loan_links_moved, client_links_moved, identity_moved, photograph_moved,
       merged_at, merged_by_label`,
    )
    .order('merged_at', { ascending: false })
    .limit(Math.min(200, Math.max(1, options?.limit ?? 25)));

  if (error !== null) {
    logger.warn('The guarantor merges could not be read.', { code: error.code });
    return [];
  }

  return (data ?? []).map((item) => {
    const row = item as Raw;
    return {
      id: text(row.id),
      keptGuarantorId: text(row.kept_guarantor_id),
      keptFullName: text(row.kept_full_name),
      mergedGuarantorId: text(row.merged_guarantor_id),
      mergedFullName: text(row.merged_full_name),
      reason: text(row.reason),
      keptLoansBefore: Number(row.kept_loans_before ?? 0),
      mergedLoansBefore: Number(row.merged_loans_before ?? 0),
      keptLoansAfter: Number(row.kept_loans_after ?? 0),
      loanLinksMoved: Number(row.loan_links_moved ?? 0),
      clientLinksMoved: Number(row.client_links_moved ?? 0),
      identityMoved: row.identity_moved === true,
      photographMoved: row.photograph_moved === true,
      mergedAt: text(row.merged_at),
      mergedByLabel: text(row.merged_by_label),
    };
  });
}

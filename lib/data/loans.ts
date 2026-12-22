import 'server-only';

import { cache } from 'react';

import { mapDatabaseError } from '@/lib/db-errors';
import { logger } from '@/lib/logger';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import {
  isLoanStatus,
  isLoanApprovalFailure,
  isLoanClosureKind,
  isLoanWorkflowStage,
  type LoanApprovalFailure,
  type LoanClosureKind,
  type LoanPeriod,
  type LoanStatus,
  type LoanWorkflowStage,
} from '@/lib/domain/loan';
import { toUgx } from '@/lib/domain/money';
import type { LoanSearchInput } from '@/lib/validation/loan';

/**
 * Reading loans.
 *
 * Every query runs as the signed-in caller, so Row Level Security decides what
 * comes back. Nothing here uses the privileged client.
 *
 * ## The sensitive snapshot is a separate call
 *
 * `loan_identity_snapshots` holds the National Identification Numbers captured
 * at approval, behind `loans:view_sensitive`. No function in this module that
 * returns a loan or a list of loans touches that table — so a
 * Secretary/Treasurer, who reads the register all day, cannot leak a NIN
 * through a loan view. `getLoanIdentitySnapshots` is the one function that
 * reads it, and it returns an empty list rather than throwing when the policy
 * refuses, because "you cannot see this" is a normal state for that role
 * rather than an error.
 */

export const LOANS_PAGE_SIZE = 20;

export interface LoanSummary {
  readonly id: string;
  readonly loanNumber: string;
  readonly clientId: string;
  readonly clientName: string;
  readonly clientNumber: string;
  readonly principalAmount: number;
  readonly interestRateBps: number;
  readonly loanTermMonths: number;
  readonly repaymentFrequency: string;
  readonly totalExpectedRepayment: number;
  readonly status: LoanStatus;
  readonly createdAt: string;
  readonly proposedDisbursementDate: string;
  readonly disbursedAt: string | null;
  /**
   * Phase 13. Which product this loan was written under, and where in the
   * workflow it sits. Both come from `loan_workflow_register`, so the
   * register's tabs and its rows cannot disagree about what a stage means.
   */
  readonly productId: string;
  readonly productCode: string;
  readonly productName: string;
  readonly workflowStage: LoanWorkflowStage;
  readonly closureKind: LoanClosureKind | null;
  /** Null for a reader without the capability to see collections. */
  readonly arrearsAmount: number | null;
  readonly daysPastDue: number | null;
  readonly totalOutstanding: number | null;
  readonly guarantorCount: number;
}

export interface LoanDetail extends LoanSummary {
  /**
   * The branch whose money funds this loan.
   *
   * Read so the disbursement form can offer that branch's own accounts: a loan
   * is paid out of its own branch's money, and `post_disbursement_journal`
   * refuses an account from another one.
   */
  readonly branchId: string | null;
  readonly proposedInterestRateBps: number | null;
  readonly interestMethod: string;
  /**
   * Whether the rate is charged each month or once over the loan.
   *
   * Null on every loan this system wrote: the products it offers all charge on
   * a monthly reducing balance, and the column exists for the member-policy
   * engine and for the loans carried over at cutover, which record a flat rate
   * charged once. Read because the screens were stating a method from a
   * constant and so described those rows wrongly.
   */
  readonly interestBasis: string | null;
  readonly totalInterest: number;
  readonly currencyCode: string;
  readonly minLoanAmountApplied: number;
  readonly maxLoanAmountApplied: number | null;
  readonly gracePeriodDaysApplied: number;
  readonly penaltyRateBpsApplied: number;
  readonly submittedAt: string | null;
  /**
   * Who submitted this application, where it is still awaiting a decision.
   *
   * Read so the screen can offer the submitter the one control they are
   * entitled to: taking their own submission back while nobody has decided on
   * it. `loans_guard_transition` stamps the column from the session and
   * refuses a supplied value, and it re-checks the same condition, so this is
   * presentation rather than the control.
   */
  readonly submittedById: string | null;
  /**
   * Whether the borrower's profile is short of what a new loan requires.
   *
   * On the loan rather than on a second read of the client, because the moment
   * it matters is the moment a loan is cleared: that is when an officer asks
   * whether the borrower can take another, and
   * `loans_require_complete_client_profile` answers no while any of the six
   * details is missing. Read from the embedded client row the loan already
   * joins, so it costs nothing extra.
   */
  readonly clientProfileIncomplete: boolean;
  /**
   * The total the borrower was actually told they would repay, where it was
   * agreed as a round figure rather than taken from the calculation.
   *
   * Null on every loan written the ordinary way, which is the point: the
   * screen shows the agreed-total panel only where somebody entered one.
   */
  readonly agreedTotalRepayment: number | null;
  /**
   * The Owner's acceptance of a difference larger than the configured
   * tolerance: who accepted it, when, why, and the two figures as they stood
   * at that moment.
   *
   * All five are set together or not at all —
   * `loans_agreed_total_variance_approval_whole` holds that — so the screen
   * can read one of them to know whether an approval exists. The two stored
   * figures are shown because `approve_loan` refuses an approval whose figures
   * no longer match what it computes: if the application has been edited since,
   * what is on the screen is what the Owner will be asked to accept again.
   */
  readonly agreedTotalVarianceApprovedById: string | null;
  readonly agreedTotalVarianceAt: string | null;
  readonly agreedTotalVarianceJustification: string | null;
  readonly agreedTotalVarianceAgreed: number | null;
  readonly agreedTotalVarianceCalculated: number | null;
  readonly approvedAt: string | null;
  readonly cancelledAt: string | null;
  readonly cancellationReason: string | null;
  readonly reviewNote: string | null;
  readonly notes: string | null;
  readonly updatedAt: string;
}

export interface LoanPage {
  readonly loans: readonly LoanSummary[];
  readonly page: number;
  readonly hasMore: boolean;
}

/** A client snapshot as captured at approval. */
/**
 * The borrower's details as they stood when the loan was written.
 *
 * The personal details are nullable for the same reason they are on the client
 * record: a snapshot taken from a legacy register row carries only what the
 * register held. `fromLegacyImport` says which kind of snapshot this is, so a
 * blank field can be read as "the paper record did not say" rather than as a
 * gap in the capture.
 */
export interface LoanClientSnapshot {
  readonly clientId: string;
  readonly clientNumber: string;
  readonly fullName: string;
  readonly phone: string | null;
  readonly alternativePhone: string | null;
  readonly sex: string | null;
  readonly dateOfBirth: string | null;
  readonly occupation: string | null;
  readonly businessType: string | null;
  readonly villageArea: string | null;
  readonly district: string | null;
  readonly clientStatusAtOrigination: string;
  readonly capturedAt: string;
  readonly fromLegacyImport: boolean;
}

export interface LoanGuarantorSnapshot {
  readonly id: string;
  readonly guarantorId: string;
  readonly fullName: string;
  readonly phone: string;
  readonly sex: string;
  readonly occupation: string;
  readonly location: string;
  readonly district: string | null;
  readonly relationshipToClient: string;
  readonly hadPhotograph: boolean;
}

export interface LoanIdentitySnapshot {
  readonly subjectType: 'client' | 'guarantor';
  readonly subjectId: string;
  readonly nin: string | null;
}

/**
 * Phase 13. The register's columns, read from `loan_workflow_register`.
 *
 * The view, not the table: the product, the collection state and the guarantor
 * count come from it, and deriving any of them here would be a second
 * definition of "in arrears" that the first drift would put at odds with the
 * one the Overdue screen uses.
 */
const REGISTER_COLUMNS =
  'loan_id, loan_number, client_id, client_name, client_number, principal_amount, interest_rate_bps, loan_term_months, repayment_frequency, total_expected_repayment, status, closure_kind, created_at, proposed_disbursement_date, disbursed_at, loan_product_id, product_code, product_name, workflow_stage, arrears_amount, days_past_due, total_outstanding, guarantor_count';

const SUMMARY_COLUMNS =
  'id, loan_number, client_id, principal_amount, interest_rate_bps, loan_term_months, repayment_frequency, total_expected_repayment, status, closure_kind, created_at, proposed_disbursement_date, disbursed_at, loan_product_id, loan_products!inner(product_code, name), clients!inner(full_name, client_number, profile_incomplete)';

const DETAIL_COLUMNS = `${SUMMARY_COLUMNS}, branch_id, proposed_interest_rate_bps, interest_method, interest_basis, total_interest, currency_code, min_loan_amount_applied, max_loan_amount_applied, grace_period_days_applied, penalty_rate_bps_applied, agreed_total_repayment, agreed_total_variance_approved_by, agreed_total_variance_approved_at, agreed_total_variance_justification, agreed_total_variance_agreed, agreed_total_variance_calculated, submitted_at, submitted_by, approved_at, cancelled_at, cancellation_reason, review_note, notes, updated_at`;

/** Pull a string out of a loosely-typed embedded relation. See lib/data/guarantors.ts. */
function textField(fields: Record<string, unknown>, key: string): string {
  const value = fields[key];
  return typeof value === 'string' ? value : '';
}

/**
 * A nullable string column, read without coercion.
 *
 * `String(value)` would render an unexpected object as the literal text
 * `[object Object]` into the interface — which for a cancellation reason or an
 * approval timestamp would be worse than showing nothing.
 */
function nullableText(fields: Record<string, unknown>, key: string): string | null {
  const value = fields[key];
  return typeof value === 'string' ? value : null;
}

/** A nullable number column, read without coercing null to zero. */
function nullableNumber(fields: Record<string, unknown>, key: string): number | null {
  const value = fields[key];
  return value === null || value === undefined ? null : Number(value);
}

function toSummary(row: Record<string, unknown>): LoanSummary {
  const client =
    typeof row.clients === 'object' && row.clients !== null
      ? (row.clients as Record<string, unknown>)
      : {};

  const product =
    typeof row.loan_products === 'object' && row.loan_products !== null
      ? (row.loan_products as Record<string, unknown>)
      : {};

  const status = row.status;
  const closureKind = row.closure_kind;
  const stage = row.workflow_stage;

  return {
    id: String(row.id ?? row.loan_id),
    loanNumber: String(row.loan_number),
    clientId: String(row.client_id),
    // The register view publishes the client's details directly; the table
    // query embeds them. Either shape answers the same two questions.
    clientName:
      typeof row.client_name === 'string'
        ? row.client_name
        : textField(client, 'full_name'),
    clientNumber:
      typeof row.client_number === 'string'
        ? row.client_number
        : textField(client, 'client_number'),
    principalAmount: Number(row.principal_amount),
    interestRateBps: Number(row.interest_rate_bps),
    loanTermMonths: Number(row.loan_term_months),
    repaymentFrequency: String(row.repayment_frequency),
    totalExpectedRepayment: Number(row.total_expected_repayment),
    // Validated rather than asserted: an unrecognised status would otherwise
    // flow into a badge lookup and render as undefined.
    status: isLoanStatus(status) ? status : 'draft',
    createdAt: String(row.created_at),
    proposedDisbursementDate: String(row.proposed_disbursement_date),
    disbursedAt: nullableText(row, 'disbursed_at'),
    productId: String(row.loan_product_id),
    productCode:
      typeof row.product_code === 'string'
        ? row.product_code
        : textField(product, 'product_code'),
    productName:
      typeof row.product_name === 'string'
        ? row.product_name
        : textField(product, 'name'),
    // Derived by the view. A row read straight off the table has no stage, so
    // one is inferred from the status — never from arrears, which the table
    // does not know about.
    workflowStage: isLoanWorkflowStage(stage) ? stage : stageFromStatus(row),
    closureKind: isLoanClosureKind(closureKind) ? closureKind : null,
    arrearsAmount: nullableNumber(row, 'arrears_amount'),
    daysPastDue: nullableNumber(row, 'days_past_due'),
    totalOutstanding: nullableNumber(row, 'total_outstanding'),
    guarantorCount: Number(row.guarantor_count ?? 0),
  };
}

/**
 * The stage a row read off the table sits at.
 *
 * Deliberately conservative: `active` rather than any of the collection
 * stages, because the table carries nothing that could distinguish them and
 * guessing would put a loan in Arrears on no evidence.
 */
function stageFromStatus(row: Record<string, unknown>): LoanWorkflowStage {
  const status = row.status;

  if (status === 'cancelled') {
    return row.closure_kind === 'rejected' ? 'rejected' : 'withdrawn';
  }

  return isLoanWorkflowStage(status) ? status : 'active';
}

/** See lib/data/clients.ts — `%`, `_` and `,` are PostgREST filter metacharacters. */
function escapeSearchTerm(term: string): string {
  return term.replace(/[\\%_,()]/g, (match) => `\\${match}`);
}

/**
 * The loan register.
 *
 * Searched by loan number, client number and client name — the three things a
 * staff member has when somebody is standing in front of them.
 */
export async function listLoans(filter: LoanSearchInput): Promise<LoanPage> {
  const supabase = await createSupabaseServerClient();

  const page = Math.max(1, filter.page);
  const from = (page - 1) * LOANS_PAGE_SIZE;
  // One extra row, to learn whether there is a next page without a count
  // query on every keystroke.
  const to = from + LOANS_PAGE_SIZE;

  let query = supabase
    .from('loan_workflow_register')
    .select(REGISTER_COLUMNS)
    .order('created_at', { ascending: false })
    .range(from, to);

  if (filter.stage !== null) {
    query = query.eq('workflow_stage', filter.stage);
  }

  if (filter.productId !== null) {
    query = query.eq('loan_product_id', filter.productId);
  }

  if (filter.status !== null) {
    query = query.eq('status', filter.status);
  }

  if (filter.clientId !== null) {
    query = query.eq('client_id', filter.clientId);
  }

  if (filter.query !== null) {
    const term = escapeSearchTerm(filter.query.trim());

    if (term !== '') {
      // Every searchable column is on the view, so this is a plain `or`
      // rather than the embedded-relation paths the table query needed.
      query = query.or(
        [
          `loan_number.ilike.%${term}%`,
          `client_name.ilike.%${term}%`,
          `client_number.ilike.%${term}%`,
        ].join(','),
      );
    }
  }

  const { data, error } = await query;

  if (error !== null) {
    logger.warn('Could not list loans.', { code: error.code });
    throw mapDatabaseError(error, 'loan');
  }

  const rows = (data ?? []) as unknown as Record<string, unknown>[];
  const hasMore = rows.length > LOANS_PAGE_SIZE;

  return {
    loans: rows.slice(0, LOANS_PAGE_SIZE).map(toSummary),
    page,
    hasMore,
  };
}

/**
 * One loan, or null when it does not exist or the caller may not see it.
 *
 * Memoised per request with React's `cache`. The loan screen is a layout and a
 * subpage, and both need the loan: without this, opening Payments costs two
 * identical reads of the same row. The memo is request-scoped and never
 * shared between callers, so the policies still decide what comes back.
 */
export const getLoan = cache(async (loanId: string): Promise<LoanDetail | null> => {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('loans')
    .select(DETAIL_COLUMNS)
    .eq('id', loanId)
    .maybeSingle();

  if (error !== null) {
    logger.warn('Could not read a loan.', { code: error.code });
    throw mapDatabaseError(error, 'loan');
  }

  if (data === null) return null;

  const row = data as unknown as Record<string, unknown>;

  return {
    ...toSummary(row),
    branchId: nullableText(row, 'branch_id'),
    proposedInterestRateBps: nullableNumber(row, 'proposed_interest_rate_bps'),
    interestMethod: String(row.interest_method),
    interestBasis: nullableText(row, 'interest_basis'),
    totalInterest: Number(row.total_interest),
    currencyCode: String(row.currency_code),
    minLoanAmountApplied: Number(row.min_loan_amount_applied),
    maxLoanAmountApplied:
      row.max_loan_amount_applied === null ? null : Number(row.max_loan_amount_applied),
    gracePeriodDaysApplied: Number(row.grace_period_days_applied),
    penaltyRateBpsApplied: Number(row.penalty_rate_bps_applied),
    agreedTotalRepayment: nullableNumber(row, 'agreed_total_repayment'),
    agreedTotalVarianceApprovedById: nullableText(
      row,
      'agreed_total_variance_approved_by',
    ),
    agreedTotalVarianceAt: nullableText(row, 'agreed_total_variance_approved_at'),
    agreedTotalVarianceJustification: nullableText(
      row,
      'agreed_total_variance_justification',
    ),
    agreedTotalVarianceAgreed: nullableNumber(row, 'agreed_total_variance_agreed'),
    agreedTotalVarianceCalculated: nullableNumber(
      row,
      'agreed_total_variance_calculated',
    ),
    submittedAt: nullableText(row, 'submitted_at'),
    submittedById: nullableText(row, 'submitted_by'),
    clientProfileIncomplete:
      typeof row.clients === 'object' &&
      row.clients !== null &&
      (row.clients as Record<string, unknown>).profile_incomplete === true,
    approvedAt: nullableText(row, 'approved_at'),
    cancelledAt: nullableText(row, 'cancelled_at'),
    cancellationReason: nullableText(row, 'cancellation_reason'),
    reviewNote: nullableText(row, 'review_note'),
    notes: nullableText(row, 'notes'),
    updatedAt: String(row.updated_at),
  };
});

/**
 * An agreed contractual total, with everything needed to judge it.
 *
 * Returned only where the loan carries one, so the screen shows the panel
 * exactly where somebody entered a figure rather than on every loan.
 *
 * `calculatedTotal` comes from `loan_calculated_total_repayment`, which
 * resolves the rate the way `approve_loan` does and is explicitly advisory:
 * it is what the calculation says *now*, which on an application still being
 * edited is the right thing to show. The figure that is stored is computed
 * inside the approval transaction, and `approve_loan` refuses an Owner
 * approval whose recorded figures no longer match what it computes — so a
 * disagreement between this and the approval fails closed and the Owner is
 * asked again.
 *
 * Null `calculatedTotal` means the engine could not price the loan as it
 * stands (no rate resolved yet, for instance). The panel then shows the agreed
 * figure and says the comparison is not available, rather than inventing one.
 */
export interface LoanAgreedTotal {
  readonly agreedTotal: number;
  readonly calculatedTotal: number | null;
  readonly toleranceUgx: number;
  readonly approval: {
    readonly at: string;
    readonly justification: string;
    readonly agreedTotal: number;
    readonly calculatedTotal: number;
  } | null;
}

export async function getLoanAgreedTotal(
  loan: LoanDetail,
): Promise<LoanAgreedTotal | null> {
  if (loan.agreedTotalRepayment === null) return null;

  const supabase = await createSupabaseServerClient();

  const [settingsResult, calculatedResult] = await Promise.all([
    supabase
      .from('business_settings')
      .select('agreed_total_tolerance_ugx')
      .eq('id', 1)
      .maybeSingle(),
    supabase.rpc('loan_calculated_total_repayment', { p_loan_id: loan.id }),
  ]);

  if (settingsResult.error !== null) {
    logger.warn('The agreed-total tolerance could not be read.', {
      code: settingsResult.error.code,
    });
  }

  if (calculatedResult.error !== null) {
    logger.warn('A loan’s calculated total could not be read.', {
      code: calculatedResult.error.code,
    });
  }

  const calculated = calculatedResult.data;

  return {
    agreedTotal: loan.agreedTotalRepayment,
    calculatedTotal:
      calculatedResult.error !== null || calculated === null ? null : Number(calculated),
    // Zero where the setting cannot be read, which is the conservative
    // reading: a tolerance the screen cannot confirm must not be claimed to
    // exist, or staff would be told a difference will be accepted that
    // `approve_loan` sends to the Owner.
    toleranceUgx: settingsResult.data?.agreed_total_tolerance_ugx ?? 0,
    approval:
      loan.agreedTotalVarianceAt === null ||
      loan.agreedTotalVarianceJustification === null ||
      loan.agreedTotalVarianceAgreed === null ||
      loan.agreedTotalVarianceCalculated === null
        ? null
        : {
            at: loan.agreedTotalVarianceAt,
            justification: loan.agreedTotalVarianceJustification,
            agreedTotal: loan.agreedTotalVarianceAgreed,
            calculatedTotal: loan.agreedTotalVarianceCalculated,
          },
  };
}

/**
 * The stored contractual breakdown.
 *
 * Read, never recomputed. What the borrower was told is what the system
 * reports, so a later change to the engine cannot restate an existing loan.
 */
export const getLoanPeriods = cache(
  async (loanId: string): Promise<readonly LoanPeriod[]> => {
    const supabase = await createSupabaseServerClient();

    const { data, error } = await supabase
      .from('loan_periods')
      .select(
        'period_number, opening_principal, principal_portion, interest, total_obligation, closing_principal',
      )
      .eq('loan_id', loanId)
      .order('period_number', { ascending: true });

    if (error !== null) {
      logger.warn('Could not read a loan breakdown.', { code: error.code });
      return [];
    }

    return (data ?? []).map((row) => ({
      periodNumber: Number(row.period_number),
      openingPrincipal: toUgx(Number(row.opening_principal)),
      principalPortion: toUgx(Number(row.principal_portion)),
      interest: toUgx(Number(row.interest)),
      totalObligation: toUgx(Number(row.total_obligation)),
      closingPrincipal: toUgx(Number(row.closing_principal)),
    }));
  },
);

/**
 * The authoritative breakdown for figures not yet stored.
 *
 * Calls the database function rather than the TypeScript engine, so the
 * preview a staff member sees while entering a loan is the same arithmetic
 * that will be stored at approval. The TypeScript engine exists for tests and
 * for the browser-side preview; this is what the server shows.
 */
export async function previewLoanBreakdown(
  principalAmount: number,
  loanTermMonths: number,
  interestRateBps: number,
): Promise<readonly LoanPeriod[]> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc('calculate_loan_breakdown', {
    p_principal: principalAmount,
    p_interest_rate_bps: interestRateBps,
    p_term_months: loanTermMonths,
  });

  if (error !== null) {
    logger.warn('Could not compute a loan preview.', { code: error.code });
    return [];
  }

  return (data ?? []).map((row) => ({
    periodNumber: Number(row.period_number),
    openingPrincipal: toUgx(Number(row.opening_principal)),
    principalPortion: toUgx(Number(row.principal_portion)),
    interest: toUgx(Number(row.interest)),
    totalObligation: toUgx(Number(row.total_obligation)),
    closingPrincipal: toUgx(Number(row.closing_principal)),
  }));
}

/**
 * Why this loan cannot be approved, or an empty list.
 *
 * Asks the database, which is the same function `approve_loan` calls — so the
 * approval screen cannot show a green light that approval then refuses.
 */
export const loanApprovalFailures = cache(
  async (
    loanId: string,
  ): Promise<readonly { code: LoanApprovalFailure; detail: string | null }[]> => {
    const supabase = await createSupabaseServerClient();

    const { data, error } = await supabase.rpc('validate_loan_for_approval', {
      p_loan_id: loanId,
    });

    if (error !== null) {
      logger.warn('Could not validate a loan for approval.', { code: error.code });
      // Fail closed: an unreadable validation is reported as a blocker rather
      // than as "nothing wrong".
      return [{ code: 'settings_unavailable', detail: null }];
    }

    /*
      A code this build does not recognise is still a refusal.

      The `flatMap` here used to drop one, and dropping it inverted the
      meaning of the whole read: a loan the database would refuse came back
      with an empty list, so the screen said "Every lending rule is satisfied",
      the Approve control was enabled — `blocked` is derived from this list —
      and `approve_loan` then refused it in its own words. That is the same
      "told it was complete, then refused at the decision" failure the
      guarantor-count rule was written to end.

      Failing closed fixed that, but the first version of it over-corrected:
      an unrecognised code replaced the whole list with `settings_unavailable`,
      so an officer whose application was refused for three nameable reasons
      and one unnameable one was shown none of the three. The approval was
      blocked, correctly, and the screen had nothing to act on — and it said
      "Business settings could not be read", which was not what had happened.

      So both halves are kept. Every recognised refusal is returned, in the
      order the validator asked them in, with its own detail and therefore its
      own remedy; and one `unrecognised_refusal` is appended, carrying the
      codes themselves as its detail, which keeps the approval blocked and says
      so honestly. The real codes are logged either way.
    */
    const rows = data ?? [];
    const unrecognised = rows
      .filter((row) => !isLoanApprovalFailure(row.failure_code))
      .map((row) => String(row.failure_code));

    if (unrecognised.length > 0) {
      logger.error('Loan validation returned codes this build does not recognise.', {
        loanId,
        codes: unrecognised,
      });
    }

    const recognised = rows.flatMap((row) => {
      const code = row.failure_code;
      if (!isLoanApprovalFailure(code)) return [];
      return [{ code, detail: row.detail === null ? null : String(row.detail) }];
    });

    if (unrecognised.length === 0) return recognised;

    return [
      ...recognised,
      { code: 'unrecognised_refusal' as const, detail: unrecognised.join(', ') },
    ];
  },
);

export async function getLoanClientSnapshot(
  loanId: string,
): Promise<LoanClientSnapshot | null> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('loan_client_snapshots')
    .select('*')
    .eq('loan_id', loanId)
    .maybeSingle();

  if (error !== null || data === null) return null;

  return {
    clientId: data.client_id,
    clientNumber: data.client_number,
    fullName: data.full_name,
    phone: data.phone,
    alternativePhone: data.alternative_phone,
    sex: data.sex,
    dateOfBirth: data.date_of_birth,
    occupation: data.occupation,
    businessType: data.business_type,
    villageArea: data.village_area,
    district: data.district,
    clientStatusAtOrigination: data.client_status_at_origination,
    capturedAt: data.captured_at,
    fromLegacyImport: data.from_legacy_import,
  };
}

export async function getLoanGuarantorSnapshots(
  loanId: string,
): Promise<readonly LoanGuarantorSnapshot[]> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('loan_guarantor_snapshots')
    .select('*')
    .eq('loan_id', loanId)
    .order('captured_at', { ascending: true });

  if (error !== null) return [];

  return (data ?? []).map((row) => ({
    id: row.id,
    guarantorId: row.guarantor_id,
    fullName: row.full_name,
    phone: row.phone,
    sex: row.sex,
    occupation: row.occupation,
    location: row.location,
    district: row.district,
    relationshipToClient: row.relationship_to_client,
    hadPhotograph: row.had_photograph,
  }));
}

/**
 * The identity snapshots, or an empty list.
 *
 * Empty for a caller without `loans:view_sensitive`, because the policy
 * filters them out. No capability check is written here: the database's answer
 * is the authority, and duplicating the rule in TypeScript would create a
 * second place for it to drift.
 */
export async function getLoanIdentitySnapshots(
  loanId: string,
): Promise<readonly LoanIdentitySnapshot[]> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('loan_identity_snapshots')
    .select('subject_type, subject_id, nin')
    .eq('loan_id', loanId);

  if (error !== null) {
    // A refusal is the expected outcome for a Secretary/Treasurer. Logged at
    // debug level so it does not fill the log with non-events.
    logger.debug('Identity snapshots not readable by this caller.', {
      code: error.code,
    });
    return [];
  }

  return (data ?? []).flatMap((row) => {
    const subjectType = row.subject_type;

    if (subjectType !== 'client' && subjectType !== 'guarantor') return [];

    return [{ subjectType, subjectId: row.subject_id, nin: row.nin }];
  });
}

/** Does this client already have an active loan? For the creation screen. */
export async function clientHasActiveLoan(clientId: string): Promise<boolean> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('loans')
    .select('id')
    .eq('client_id', clientId)
    .eq('status', 'active')
    .limit(1);

  if (error !== null) {
    // Fail closed. Reporting "no active loan" when the check failed would
    // invite a creation that approval then refuses.
    logger.warn('Could not check for an active loan.', { code: error.code });
    return true;
  }

  return (data ?? []).length > 0;
}

/** The earliest installment with a remaining balance, in collection order. */
export async function getNextUnpaidInstallment(loanId: string) {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('loan_installment_coverage')
    .select('due_date, remaining_amount')
    .eq('loan_id', loanId)
    .gt('remaining_amount', 0)
    .order('due_date')
    .order('installment_number')
    .limit(1)
    .maybeSingle();

  if (error) {
    logger.warn('Could not read the next unpaid installment.', { code: error.code });
    return null;
  }
  return data;
}

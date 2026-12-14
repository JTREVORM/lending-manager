import 'server-only';

import { logger } from '@/lib/logger';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import type {
  ClientOption,
  FrequencyOption,
  LoanFormSettings,
  ProductOption,
} from '@/components/loans/loan-form';

/**
 * Everything the loan form needs, read authoritatively server-side.
 *
 * One function rather than three calls from the page, so the loan screens
 * cannot diverge on which settings they believe. The settings in particular
 * decide the minimum amount and which periods are available — a form told its
 * own rules by the browser would be no check at all.
 */
export interface LoanFormData {
  readonly clients: readonly ClientOption[];
  readonly frequencies: readonly FrequencyOption[];
  readonly settings: LoanFormSettings;
  /**
   * Phase 13. The products the business currently sells, with the rules each
   * one applies. The form reads its own limits from the selected product
   * rather than from `business_settings`, because the product is the narrower
   * of the two and is what approval will actually check.
   *
   * Withdrawn products are excluded: a new application cannot be written
   * against one, and offering it would be offering a choice that approval
   * refuses.
   */
  readonly products: readonly ProductOption[];
}

/**
 * Sensible fallbacks if settings cannot be read.
 *
 * Deliberately conservative: the minimum is high rather than zero, and only a
 * single month is offered. If the settings row is unreachable the right
 * failure is a form that refuses plausible loans, not one that accepts
 * anything. The page shows a warning, and the database would refuse the
 * approval regardless.
 */
const FALLBACK_SETTINGS: LoanFormSettings = {
  defaultMonthlyInterestRateBps: 1_500,
  minLoanAmount: 100_000,
  maxLoanAmount: null,
  minLoanTermMonths: 1,
  maxLoanTermMonths: 1,
  multiMonthMinAmount: Number.MAX_SAFE_INTEGER,
  defaultRepaymentFrequency: 'daily',
  // One, not zero, on the same conservative principle as the amount above: a
  // form that cannot read the settings should ask for a guarantor rather than
  // tell a staff member none is needed. Telling them none is needed is the
  // defect this field exists to close.
  minGuarantorsRequired: 1,
  // Zero, which is the conservative reading here and the opposite of the line
  // above: a tolerance the form cannot read must not be claimed to exist, or
  // staff would be told a difference will be accepted that `approve_loan`
  // then sends to the Owner.
  agreedTotalToleranceUgx: 0,
};

/**
 * Who else must appear in the borrower picker, whatever their status.
 *
 * The picker lists active clients, because only an active client may take a
 * *new* loan. An existing draft is a different question: its borrower was
 * chosen when the draft was started and may since have been deactivated,
 * suspended or blacklisted. Leaving them out does not prevent anything — the
 * eligibility rules are enforced at submission, approval and disbursement —
 * it only makes the draft unsavable, because a `select` with nothing selected
 * submits no value at all and the action then refuses an absent borrower.
 *
 * That was a real defect: the seeded draft belongs to a blacklisted borrower,
 * and pressing **Save draft** on it answered "Invalid input: expected string,
 * received null". An officer could neither correct the draft nor cancel it
 * from the form. So an edit screen names the loan's own client here, and the
 * picker carries them with their status shown.
 */
export interface LoanFormDataOptions {
  /** The client this form is already about, if it is editing a draft. */
  readonly includeClientId?: string;
}

export async function loadLoanFormData(
  options: LoanFormDataOptions = {},
): Promise<LoanFormData> {
  const supabase = await createSupabaseServerClient();

  const [
    settingsResult,
    frequenciesResult,
    clientsResult,
    currentClientResult,
    activeLoansResult,
    productsResult,
  ] = await Promise.all([
    supabase
      .from('business_settings')
      .select(
        'default_monthly_interest_rate_bps, min_loan_amount, max_loan_amount, min_loan_term_months, max_loan_term_months, multi_month_min_amount, default_repayment_frequency, min_guarantors_required, agreed_total_tolerance_ugx',
      )
      .eq('id', 1)
      .maybeSingle(),
    supabase
      .from('repayment_frequencies')
      .select('key, label, interval_days, cadence_kind, month_anchor')
      .eq('is_active', true)
      .order('sort_order', { ascending: true }),
    // Only active clients: Phase 3's `canBorrow` rule, applied as a filter
    // so an ineligible client is not offered at all.
    supabase
      .from('clients')
      .select('id, full_name, client_number, profile_incomplete')
      .eq('status', 'active')
      .order('full_name', { ascending: true })
      .limit(500),
    // The loan's own borrower, read whatever their status and whether or not
    // the 500 above reached them. One row, by id. See `LoanFormDataOptions`.
    options.includeClientId === undefined
      ? Promise.resolve({ data: null, error: null })
      : supabase
          .from('clients')
          .select('id, full_name, client_number, profile_incomplete, status')
          .eq('id', options.includeClientId)
          .maybeSingle(),
    supabase.from('loans').select('client_id').eq('status', 'active'),
    supabase
      .from('loan_product_catalogue')
      .select(
        'product_id, product_code, name, description, is_default, min_amount, max_amount, default_interest_rate_bps, min_interest_rate_bps, max_interest_rate_bps, interest_method, interest_override_allowed, min_term_months, max_term_months, allowed_term_months, allowed_repayment_frequencies, default_repayment_frequency, guarantor_required, min_guarantors, collateral_required, application_profile, requires_supporting_documents',
      )
      .eq('status', 'active')
      .order('sort_order', { ascending: true })
      .order('name', { ascending: true }),
  ]);

  if (settingsResult.error !== null) {
    logger.error('Lending settings could not be read for the loan form.', {
      code: settingsResult.error.code,
    });
  }

  const row = settingsResult.data;

  const settings: LoanFormSettings =
    row === null || row === undefined
      ? FALLBACK_SETTINGS
      : {
          defaultMonthlyInterestRateBps: row.default_monthly_interest_rate_bps,
          minLoanAmount: row.min_loan_amount,
          maxLoanAmount: row.max_loan_amount,
          minLoanTermMonths: row.min_loan_term_months,
          maxLoanTermMonths: row.max_loan_term_months,
          multiMonthMinAmount: row.multi_month_min_amount,
          defaultRepaymentFrequency: row.default_repayment_frequency,
          minGuarantorsRequired: row.min_guarantors_required,
          agreedTotalToleranceUgx: row.agreed_total_tolerance_ugx,
        };

  const withActiveLoan = new Set(
    (activeLoansResult.data ?? []).map((loan) => loan.client_id),
  );

  if (currentClientResult.error !== null) {
    logger.warn('The loan’s own borrower could not be read for the form.', {
      code: currentClientResult.error.code,
    });
  }

  const currentClient = currentClientResult.data;

  if (productsResult.error !== null) {
    logger.error('The loan products could not be read for the loan form.', {
      code: productsResult.error.code,
    });
  }

  return {
    settings,
    products: (productsResult.data ?? []).map((product) => ({
      id: product.product_id,
      code: product.product_code,
      name: product.name,
      description: product.description,
      isDefault: product.is_default,
      minAmount: product.min_amount,
      maxAmount: product.max_amount,
      defaultInterestRateBps: product.default_interest_rate_bps,
      minInterestRateBps: product.min_interest_rate_bps,
      maxInterestRateBps: product.max_interest_rate_bps,
      interestMethod: product.interest_method,
      interestOverrideAllowed: product.interest_override_allowed,
      minTermMonths: product.min_term_months,
      maxTermMonths: product.max_term_months,
      allowedTermMonths: product.allowed_term_months,
      allowedRepaymentFrequencies: product.allowed_repayment_frequencies,
      defaultRepaymentFrequency: product.default_repayment_frequency,
      guarantorRequired: product.guarantor_required,
      minGuarantors: product.min_guarantors,
      collateralRequired: product.collateral_required,
      applicationProfile: product.application_profile,
      requiresSupportingDocuments: product.requires_supporting_documents,
    })),
    frequencies: (frequenciesResult.data ?? []).map((frequency) => ({
      key: frequency.key,
      label: frequency.label,
      intervalDays: frequency.interval_days,
      cadenceKind: frequency.cadence_kind,
      monthAnchor: frequency.month_anchor,
    })),
    clients: toClientOptions(clientsResult.data ?? [], currentClient, withActiveLoan),
  };
}

interface ClientRow {
  readonly id: string;
  readonly full_name: string;
  readonly client_number: string;
  readonly profile_incomplete: boolean | null;
  readonly status?: string | null;
}

/**
 * The picker's options, with the loan's own borrower guaranteed present.
 *
 * `current` is appended rather than merged in place when it is missing, and
 * the list is re-sorted by name so it does not arrive at the bottom. A client
 * who is already in the list is left exactly as they were: the status suffix
 * is for the borrower who would otherwise not be offered at all.
 */
function toClientOptions(
  rows: readonly ClientRow[],
  current: ClientRow | null,
  withActiveLoan: ReadonlySet<string>,
): readonly ClientOption[] {
  const all =
    current === null || rows.some((row) => row.id === current.id)
      ? rows
      : [...rows, current].sort((left, right) =>
          left.full_name.localeCompare(right.full_name),
        );

  return all.map((client) => ({
    id: client.id,
    label: `${client.full_name} (${client.client_number})`,
    // Flagged rather than filtered out, so a staff member looking for
    // somebody is told why they cannot be chosen instead of finding them
    // mysteriously absent.
    hasActiveLoan: withActiveLoan.has(client.id),
    profileIncomplete: client.profile_incomplete === true,
    status:
      client.status === undefined || client.status === null || client.status === 'active'
        ? null
        : client.status,
  }));
}

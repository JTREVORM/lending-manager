'use server';

/**
 * Agency banking, as trusted server-side operations.
 *
 * Every function does the same four things in order: confirm a session and
 * its capability, rate-limit the actor, validate the shape of the input, and
 * hand the decision to the database — which runs as the caller, so Row Level
 * Security, the branch rule, the readiness gate, the provider and account
 * locks and the maker-checker rules all apply whatever this module believes.
 *
 * ## Nothing here writes a journal
 *
 * No function below constructs a debit or a credit, computes a commission, or
 * decides whether a payable may be drawn down. The Phase 4A–4C posting
 * functions do, from figures they read themselves under lock, inside the
 * transaction that writes the journal. An action that could supply the legs
 * could post a deposit as a withdrawal; one that could supply the commission
 * would be the operator-typed figure Phase 4B-S took away.
 *
 * ## Nothing here is authorization
 *
 * `requirePermission` is a server-side gate and it is the *second* line:
 * every function it calls refuses the same thing again with SQLSTATE 42501,
 * from `agency_actor()` and `user_can_see_branch()`. Hiding a button is not
 * authorization, and neither is this module — the database is.
 */

import { revalidatePath } from 'next/cache';

import { ROUTES } from '@/config/app';
import { requireAnyPermission, requirePermission } from '@/lib/auth/context';
import { mapDatabaseError } from '@/lib/db-errors';
import { toPublicError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { checkActorRateLimit } from '@/lib/security/rate-limit';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { describeFieldErrors, parseSafely } from '@/lib/validation/validate';
import {
  agencyAccountStaffRevocationSchema,
  agencyAccountStaffSchema,
  agencyAgentAccountSchema,
  agencyFloatFacilitySchema,
  agencyProviderActivationSchema,
  agencyProviderCategoryActivationSchema,
  agencyProviderCategoryRegistrationSchema,
  agencyProviderCategoryRevisionSchema,
  agencyProviderDeactivationSchema,
  agencyProviderFloatModelSchema,
  agencyProviderRegistrationSchema,
  agencyProviderTermsApprovalSchema,
  agencyProviderTermsRevisionSchema,
  agencyTransactionIdSchema,
  agentLineClosureSchema,
  agentLineRegistrationSchema,
  agentLineSuspensionSchema,
  agentLineUpdateSchema,
  verifyAgencyTransactionSchema,
  agencyTransactionReasonSchema,
  cashCountSchema,
  commissionExceptionSchema,
  commissionPayoutSchema,
  commissionReconciliationDecisionSchema,
  commissionReconciliationSchema,
  commissionRecoverySchema,
  commissionSettlementSchema,
  commissionSourceSchema,
  correctReferenceSchema,
  floatReplenishmentSchema,
  floatStatementSchema,
  floatTradeReasonSchema,
  floatTradeSchema,
  floatTradeVerificationSchema,
  payableSettlementSchema,
  reconciliationApprovalSchema,
  recordAgencyTransactionSchema,
  cashBankingReasonSchema,
  cashBankingSchema,
  cashBankingVerificationSchema,
  serviceLimitSchema,
  serviceRegistrationSchema,
  serviceRevisionSchema,
  providerRenameSchema,
  serviceStateSchema,
  serviceThresholdSchema,
  settlementReversalSchema,
} from '@/lib/validation/agency';
import type { ActionResult } from '@/lib/auth/actions';
import type { Permission } from '@/lib/permissions';
import type { RateLimitedAction } from '@/lib/security/rate-limit';

export interface AgencyActionResult extends ActionResult {
  /** The record the action created or acted on, for a redirect. */
  readonly recordId?: string;
}

const INVALID = 'Please check the highlighted fields.';

/** Every agency screen that could be showing a figure this action moved. */
function revalidateAgency(): void {
  for (const route of [
    ROUTES.agency,
    ROUTES.agencyPending,
    ROUTES.agencyHistory,
    ROUTES.agencyFloat,
    ROUTES.agencyCommission,
    ROUTES.agencyPayables,
    ROUTES.agencyCashCount,
    ROUTES.agencyFloatCount,
    ROUTES.agencyReports,
    ROUTES.agencyExceptions,
    // The Agency redesign's screens. A cash banking moves the branch cash
    // position, which the banking overview and the consolidated report both
    // lead with, so both are stale the moment one posts.
    ROUTES.agencyBanking,
    ROUTES.agencyBankingAccounts,
    ROUTES.agencyCashBanking,
    ROUTES.agencyTransfers,
    ROUTES.agencyStaffing,
    // Phase 7, F16. Registering, revising or retiring a category changes what
    // the provider forms offer and which module a provider's transactions are
    // reported under, so the register and the provider screen are both stale.
    ROUTES.agencyCategories,
    ROUTES.agencyProviders,
    ROUTES.dashboard,
  ]) {
    revalidatePath(route);
  }
}

async function authorize(
  permission: Permission | readonly Permission[],
  bucket: RateLimitedAction,
): Promise<{ ok: true } | { ok: false; message: string }> {
  let actor;
  try {
    // A list means "any of these". Phase 6 needs it for the two provider
    // proposal actions, which `agency:provider_registration` and
    // `agency:providers` both reach — the same pair of capabilities the
    // functions themselves accept, so the screen and the database refuse the
    // same people.
    actor =
      typeof permission === 'string'
        ? await requirePermission(permission)
        : await requireAnyPermission(permission);
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }
  const limit = await checkActorRateLimit(bucket, actor.profileId);
  if (!limit.allowed) return { ok: false, message: limit.message };
  return { ok: true };
}

/**
 * The capabilities that may *propose* a provider: register one, and correct
 * the terms of one nobody has approved yet.
 *
 * Two rather than one because `20261204140000` widened the functions without
 * narrowing them: `agency:provider_registration` is what the Manager holds,
 * `agency:providers` is what the Owner held before the decision and still
 * holds. Approving any of it stays `agency:provider_approval`, and is not
 * here.
 */
const PROVIDER_PROPOSAL: readonly Permission[] = [
  'agency:provider_registration',
  'agency:providers',
];

/**
 * The shared tail: map the refusal, or revalidate and report.
 *
 * ## Why a `P0001` keeps its own words here
 *
 * `mapDatabaseError` replaces every database message with a sentence of its
 * own, and it is right to: PostgreSQL's own errors carry table names, column
 * names, constraint names and row values, none of which belong in a browser.
 *
 * But `P0001` is not PostgreSQL's. It is the SQLSTATE of an explicit
 * `raise exception`, so every one of them is a sentence this project wrote -
 * and in the agency engine they are written for the officer at the counter:
 *
 *   "The financial details of this transaction changed since your screen
 *    loaded (you reviewed revision 1, it is now revision 2). Reload and
 *    review the current values before verifying."
 *
 * The generic mapping turns that into "That action is not permitted on this
 * record", which tells a manager they lack permission when what actually
 * happened is that an Owner changed the commission while their screen was
 * open. They would ask for a capability they already have, and the
 * transaction would sit unposted. Phase 4D-F found this with a browser, and
 * it is the difference between a refusal that teaches and one that misleads.
 *
 * Everything else still goes through the mapper, so a unique violation, a
 * check constraint or an RLS denial never reaches a user in the database's
 * words.
 */
function settle(
  error: { code?: string; message: string } | null,
  what: string,
  success: string,
  recordId?: unknown,
): AgencyActionResult {
  if (error !== null) {
    logger.warn(`${what} was refused.`, { code: error.code });
    if (error.code === 'P0001' && error.message.trim() !== '') {
      return { ok: false, message: error.message };
    }
    return { ok: false, message: mapDatabaseError(error).userMessage };
  }
  revalidateAgency();
  return {
    ok: true,
    message: success,
    recordId: typeof recordId === 'string' ? recordId : undefined,
  };
}

/**
 * A revision form's three-state answer: yes, no, or leave it alone.
 *
 * A checkbox cannot express the third. An unticked box and an absent field
 * both arrive as "nothing", so a revision form built from checkboxes would
 * turn every field the Owner did not touch into `false` — silently taking the
 * cash-payable model away from a category because the form that renamed it
 * had an unticked box on it. The selects therefore send `'true'`, `'false'`
 * or `''`, and only the first two are an answer.
 */
function readTriState(value: FormDataEntryValue | null): boolean | null {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return null;
}

// ===========================================================================
// The counter
// ===========================================================================

export async function recordAgencyTransactionAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:write', 'agency.record');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(recordAgencyTransactionSchema, {
    transactionTypeId: formData.get('transactionTypeId'),
    principalAmount: formData.get('principalAmount'),
    branchId: formData.get('branchId') ?? null,
    floatAccountId: formData.get('floatAccountId') ?? null,
    customerIdentifier: formData.get('customerIdentifier'),
    customerName: formData.get('customerName'),
    providerReference: formData.get('providerReference'),
    customerFee: formData.get('customerFee') ?? 0,
    // `?? null` and not `?? ''`: the counter form omits this control entirely
    // on a deposit, and `null` is what the schema's `isBlank` reads as "not
    // answered" alongside the `''` a rendered select sends.
    customerFeeMode: formData.get('customerFeeMode') ?? null,
    description: formData.get('description'),
    idempotencyKey: formData.get('idempotencyKey'),
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();

  // The commission argument is deliberately null. A figure typed at the
  // counter is what Phase 4B-S refused: a difference from the provider's
  // configured terms now needs an Owner's authorisation with evidence.
  const { data, error } = await supabase.rpc('create_agency_transaction', {
    p_transaction_type_id: input.transactionTypeId,
    p_principal_amount: input.principalAmount,
    p_float_account_id: input.floatAccountId ?? null,
    p_customer_identifier: input.customerIdentifier,
    p_customer_name: input.customerName ?? null,
    p_provider_reference: input.providerReference,
    p_customer_fee: input.customerFee,
    // Decision OD-5. Null means `deduct_from_payout`, which is what every
    // transaction recorded before Phase 4E did and what a deposit must carry:
    // the argument has existed since 20261115000500 and the counter was the
    // one thing never passing it, so a fee collected separately was recorded
    // as deducted and the day's cash movements were understated at both ends.
    // The direction rule is the database's — it refuses a mode on a deposit or
    // a payment in the direction's own words, and `settle()` passes a P0001
    // through verbatim.
    p_customer_fee_mode: input.customerFeeMode ?? null,
    p_commission_supplied: null,
    p_description: input.description ?? null,
    p_transaction_date: null,
    p_idempotency_key: input.idempotencyKey,
    // Null when the officer has a branch of their own: the database uses it,
    // and refuses any other. Named when they have none, and refused when
    // they have none and name nothing — there is no fallback.
    p_branch_id: input.branchId ?? null,
  });

  return settle(error, 'Recording an agency transaction', 'Transaction recorded.', data);
}

/**
 * One lifecycle move that takes an id and a reason.
 *
 * Written out per RPC rather than through one generic helper: the four
 * functions have different argument types, and a helper that reached them
 * through a cast was trading a type error for a silent one.
 */
async function withReason(
  formData: FormData,
  options: {
    readonly permission: Permission;
    readonly bucket: RateLimitedAction;
    readonly what: string;
    readonly success: string;
    readonly call: (
      supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
      transactionId: string,
      reason: string,
      // A thenable builder rather than a Promise: that is what .rpc() returns.
    ) => PromiseLike<{
      data: unknown;
      error: { code?: string; message: string } | null;
    }>;
  },
): Promise<AgencyActionResult> {
  const allowed = await authorize(options.permission, options.bucket);
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(agencyTransactionReasonSchema, {
    transactionId: formData.get('transactionId'),
    reason: formData.get('reason'),
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await options.call(
    supabase,
    parsed.data.transactionId,
    parsed.data.reason,
  );
  return settle(error, options.what, options.success, data);
}

export async function submitAgencyTransactionAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:write', 'agency.lifecycle');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(agencyTransactionIdSchema, {
    transactionId: formData.get('transactionId'),
  });
  if (!parsed.success) return { ok: false, message: INVALID };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('submit_agency_transaction', {
    p_transaction_id: parsed.data.transactionId,
  });
  return settle(error, 'Submitting a transaction', 'Sent for verification.');
}

export async function verifyAgencyTransactionAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:verify', 'agency.verify');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(verifyAgencyTransactionSchema, {
    transactionId: formData.get('transactionId'),
    reviewedRevision: formData.get('reviewedRevision'),
  });
  if (!parsed.success) return { ok: false, message: INVALID };

  const supabase = await createSupabaseServerClient();
  // Posts the journal. The database refuses an officer verifying their own
  // entry, a provisional or inactive provider, insufficient cash or float,
  // and a bank payable that would go into net debit.
  //
  // `reviewedRevision` is the revision the screen was rendered from. The
  // database refuses the posting if the figures have moved since - an Owner
  // authorising a commission exception behind an open screen, say - so the
  // manager reloads and sees what they are approving. Passing it is not a
  // substitute for that check: the database compares it with the row it
  // locks, and refuses a call that quotes nothing just as firmly once the
  // figures have changed after submission.
  const { data, error } = await supabase.rpc('verify_agency_transaction', {
    p_transaction_id: parsed.data.transactionId,
    p_expected_revision: parsed.data.reviewedRevision,
  });
  return settle(error, 'Verifying a transaction', 'Verified and posted.', data);
}

export async function returnAgencyTransactionAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  return withReason(formData, {
    permission: 'agency:verify',
    bucket: 'agency.lifecycle',
    what: 'Returning a transaction',
    success: 'Returned for correction.',
    call: (supabase, id, reason) =>
      supabase.rpc('return_agency_transaction', {
        p_transaction_id: id,
        p_reason: reason,
      }),
  });
}

export async function cancelAgencyTransactionAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  return withReason(formData, {
    permission: 'agency:write',
    bucket: 'agency.lifecycle',
    what: 'Cancelling a transaction',
    success: 'Cancelled.',
    call: (supabase, id, reason) =>
      supabase.rpc('cancel_agency_transaction', {
        p_transaction_id: id,
        p_reason: reason,
      }),
  });
}

export async function reverseAgencyTransactionAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  // A prior-day reversal additionally needs agency:reverse_cross_day, which
  // the database checks: this action does not decide which day it is.
  return withReason(formData, {
    permission: 'agency:reverse',
    bucket: 'agency.reverse',
    what: 'Reversing a transaction',
    success: 'Reversed by contra entry.',
    call: (supabase, id, reason) =>
      supabase.rpc('reverse_agency_transaction', {
        p_transaction_id: id,
        p_reason: reason,
      }),
  });
}

export async function correctAgencyReferenceAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:correct', 'agency.lifecycle');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(correctReferenceSchema, {
    transactionId: formData.get('transactionId'),
    newReference: formData.get('newReference'),
    reason: formData.get('reason'),
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('update_agency_transaction_reference', {
    p_transaction_id: parsed.data.transactionId,
    p_new_reference: parsed.data.newReference,
    p_reason: parsed.data.reason,
  });
  return settle(
    error,
    'Correcting a reference',
    'Reference corrected. No journal moved.',
  );
}

export async function authoriseCommissionExceptionAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:commission_exception', 'agency.lifecycle');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(commissionExceptionSchema, {
    transactionId: formData.get('transactionId'),
    reason: formData.get('reason'),
    evidence: formData.get('evidence'),
    proposedAmount: formData.get('proposedAmount'),
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const supabase = await createSupabaseServerClient();
  // The fourth argument is what makes this reachable at all: the counter
  // supplies no commission, so without a proposed figure the database would
  // refuse every transaction the interface can produce.
  const { error } = await supabase.rpc('authorise_agency_commission_exception', {
    p_transaction_id: parsed.data.transactionId,
    p_reason: parsed.data.reason,
    p_evidence: parsed.data.evidence,
    p_proposed_amount: parsed.data.proposedAmount,
  });
  return settle(error, 'Authorising a commission difference', 'Difference authorised.');
}

// ===========================================================================
// Settlement, remittance and replenishment
// ===========================================================================

export async function recordCommissionSettlementAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:settlements', 'agency.settlement');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(commissionSettlementSchema, {
    providerId: formData.get('providerId'),
    branchId: formData.get('branchId'),
    amount: formData.get('amount'),
    settlementAccountId: formData.get('settlementAccountId'),
    statementRef: formData.get('statementRef'),
    settlementDate: formData.get('settlementDate') ?? null,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('record_commission_settlement', {
    p_provider_id: input.providerId,
    p_branch_id: input.branchId,
    p_settlement_amount: input.amount,
    p_settlement_account_id: input.settlementAccountId,
    p_statement_ref: input.statementRef ?? null,
    p_settlement_date: input.settlementDate ?? null,
  });
  return settle(
    error,
    'Recording a commission settlement',
    'Commission settlement recorded.',
    data,
  );
}

export async function reverseCommissionSettlementAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:reverse', 'agency.reverse');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(settlementReversalSchema, {
    settlementId: formData.get('settlementId'),
    reason: formData.get('reason'),
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('reverse_commission_settlement', {
    p_settlement_id: parsed.data.settlementId,
    p_reason: parsed.data.reason,
  });
  return settle(
    error,
    'Correcting a commission settlement',
    'Settlement corrected. The receivable is restored.',
    data,
  );
}

export async function postPayableSettlementAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:settlements', 'agency.settlement');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(payableSettlementSchema, {
    providerId: formData.get('providerId'),
    branchId: formData.get('branchId'),
    amount: formData.get('amount'),
    cashAccountId: formData.get('cashAccountId'),
    receiptRef: formData.get('receiptRef'),
    settlementDate: formData.get('settlementDate') ?? null,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('post_agency_payable_settlement', {
    p_provider_id: input.providerId,
    p_branch_id: input.branchId,
    p_settlement_amount: input.amount,
    p_cash_account_id: input.cashAccountId,
    p_receipt_ref: input.receiptRef ?? null,
    p_settlement_date: input.settlementDate ?? null,
  });
  return settle(error, 'Remitting collections', 'Remittance recorded.', data);
}

export async function reversePayableSettlementAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:reverse', 'agency.reverse');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(settlementReversalSchema, {
    settlementId: formData.get('settlementId'),
    reason: formData.get('reason'),
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('reverse_agency_payable_settlement', {
    p_settlement_id: parsed.data.settlementId,
    p_reason: parsed.data.reason,
  });
  return settle(error, 'Reversing a remittance', 'Remittance reversed.', data);
}

export async function postFloatReplenishmentAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:settlements', 'agency.replenish');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(floatReplenishmentSchema, {
    floatAccountId: formData.get('floatAccountId'),
    amount: formData.get('amount'),
    fundingAccountId: formData.get('fundingAccountId'),
    reference: formData.get('reference'),
    replenishmentDate: formData.get('replenishmentDate') ?? null,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('post_float_replenishment', {
    p_float_account_id: input.floatAccountId,
    p_amount: input.amount,
    p_funding_account_id: input.fundingAccountId,
    p_reference: input.reference ?? null,
    p_replenishment_date: input.replenishmentDate ?? null,
  });
  return settle(error, 'Topping up a float till', 'Float replenished.', data);
}

// ===========================================================================
// Reconciliation
// ===========================================================================

export async function submitCashCountAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:reconcile', 'agency.reconcile');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(cashCountSchema, {
    cashAccountId: formData.get('cashAccountId'),
    physicalCount: formData.get('physicalCount'),
    reconciliationDate: formData.get('reconciliationDate') ?? null,
    notes: formData.get('notes'),
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('submit_agency_cash_reconciliation', {
    p_cash_account_id: input.cashAccountId,
    p_physical_count: input.physicalCount,
    p_date: input.reconciliationDate ?? null,
    p_notes: input.notes ?? null,
  });
  return settle(
    error,
    'Recording a cash count',
    'Count recorded. A second officer must certify it.',
    data,
  );
}

export async function approveCashCountAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:reconcile', 'agency.reconcile_decision');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(reconciliationApprovalSchema, {
    reconciliationId: formData.get('reconciliationId'),
    adjust: formData.get('adjust') === 'on' || formData.get('adjust') === 'true',
    reason: formData.get('reason'),
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  // Writing the difference off additionally needs agency:variance_adjustment,
  // which the database checks. It also refuses the officer who recorded the
  // count, and a count whose underlying balance has moved since.
  const { data, error } = await supabase.rpc('approve_agency_cash_reconciliation', {
    p_reconciliation_id: input.reconciliationId,
    p_adjust: input.adjust,
    p_reason: input.reason ?? null,
  });
  return settle(
    error,
    'Certifying a cash count',
    input.adjust ? 'Certified and the difference written off.' : 'Certified.',
    data,
  );
}

export async function submitFloatStatementAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:reconcile', 'agency.reconcile');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(floatStatementSchema, {
    floatAccountId: formData.get('floatAccountId'),
    statementBalance: formData.get('statementBalance'),
    statementRef: formData.get('statementRef'),
    reconciliationDate: formData.get('reconciliationDate') ?? null,
    notes: formData.get('notes'),
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('submit_agency_float_reconciliation', {
    p_float_account_id: input.floatAccountId,
    p_statement_balance: input.statementBalance,
    p_statement_ref: input.statementRef ?? null,
    p_date: input.reconciliationDate ?? null,
    p_notes: input.notes ?? null,
  });
  return settle(
    error,
    'Recording a float statement',
    'Statement recorded. A second officer must certify it.',
    data,
  );
}

export async function approveFloatStatementAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:reconcile', 'agency.reconcile_decision');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(reconciliationApprovalSchema, {
    reconciliationId: formData.get('reconciliationId'),
    adjust: formData.get('adjust') === 'on' || formData.get('adjust') === 'true',
    reason: formData.get('reason'),
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('approve_agency_float_reconciliation', {
    p_reconciliation_id: input.reconciliationId,
    p_adjust: input.adjust,
    p_reason: input.reason ?? null,
  });
  return settle(
    error,
    'Certifying a float statement',
    input.adjust ? 'Certified and the difference written off.' : 'Certified.',
    data,
  );
}

// ===========================================================================
// Phase 4E — Mobile Money
//
// Thirteen more operations, each doing the same four things in the same
// order, and each handing the decision to a database function that refuses
// the same thing again. Three are worth a word.
//
// `recordFloatTradeAction` posts nothing. It writes a pending row, and a
// pending row moves no balance because nothing writes a journal until
// `verifyFloatTradeAction` — which is a *different* capability held by a
// different person, and the data layer refuses the same person doing both.
//
// `verifyFloatTradeAction` sends the revision the officer was shown, for the
// same reason `verifyAgencyTransactionAction` does: a verifier must not post
// figures that changed while their screen was open.
//
// `certifyCommissionReconciliationAction` moves no money at all, by design.
// Decision OD-2: a reconciliation never posts a financial change.
// ===========================================================================

export async function recordFloatTradeAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:float_trade', 'agency.float_trade');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(floatTradeSchema, {
    kind: formData.get('kind'),
    floatAccountId: formData.get('floatAccountId'),
    floatAmount: formData.get('floatAmount'),
    reference: formData.get('reference'),
    counterFloatAccountId: formData.get('counterFloatAccountId') ?? null,
    settlementAccountId: formData.get('settlementAccountId') ?? null,
    cashAmount: formData.get('cashAmount') ?? null,
    feeAmount: formData.get('feeAmount') ?? null,
    sourceKind: formData.get('sourceKind') ?? null,
    counterpartyName: formData.get('counterpartyName') ?? null,
    tradeDate: formData.get('tradeDate') ?? null,
    notes: formData.get('notes') ?? null,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('record_agency_float_trade', {
    p_kind: input.kind,
    p_float_account_id: input.floatAccountId,
    p_float_amount: input.floatAmount,
    p_reference: input.reference,
    p_counter_float_account_id: input.counterFloatAccountId ?? null,
    p_settlement_account_id: input.settlementAccountId ?? null,
    p_cash_amount: input.cashAmount ?? null,
    p_fee_amount: input.feeAmount ?? null,
    p_source_kind: input.sourceKind ?? null,
    p_counterparty_name: input.counterpartyName ?? null,
    p_trade_date: input.tradeDate ?? null,
    p_notes: input.notes ?? null,
  });
  return settle(
    error,
    'Recording a float trade',
    'Recorded, and waiting for a second officer. Nothing has moved yet.',
    data,
  );
}

export async function verifyFloatTradeAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:settlements', 'agency.settlement');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(floatTradeVerificationSchema, {
    tradeId: formData.get('tradeId'),
    expectedRevision: formData.get('expectedRevision') ?? null,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('verify_agency_float_trade', {
    p_trade_id: parsed.data.tradeId,
    p_expected_revision: parsed.data.expectedRevision ?? null,
  });
  return settle(error, 'Posting a float trade', 'Float trade posted.', data);
}

export async function rejectFloatTradeAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:settlements', 'agency.settlement');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(floatTradeReasonSchema, {
    tradeId: formData.get('tradeId'),
    reason: formData.get('reason'),
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('reject_agency_float_trade', {
    p_trade_id: parsed.data.tradeId,
    p_reason: parsed.data.reason,
  });
  return settle(
    error,
    'Rejecting a float trade',
    'Refused, with your reason on the record. Nothing was posted.',
  );
}

export async function reverseFloatTradeAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:reverse', 'agency.reverse');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(floatTradeReasonSchema, {
    tradeId: formData.get('tradeId'),
    reason: formData.get('reason'),
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('reverse_agency_float_trade', {
    p_trade_id: parsed.data.tradeId,
    p_reason: parsed.data.reason,
  });
  return settle(
    error,
    'Reversing a float trade',
    'Reversed. Both entries are kept and the balances are restored.',
    data,
  );
}

export async function recordCommissionPayoutAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:settlements', 'agency.settlement');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(commissionPayoutSchema, {
    floatAccountId: formData.get('floatAccountId'),
    amount: formData.get('amount'),
    providerReference: formData.get('providerReference'),
    payoutDate: formData.get('payoutDate') ?? null,
    notes: formData.get('notes') ?? null,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('record_agency_commission_payout', {
    p_float_account_id: input.floatAccountId,
    p_amount: input.amount,
    p_provider_reference: input.providerReference,
    p_payout_date: input.payoutDate ?? null,
    p_notes: input.notes ?? null,
  });
  return settle(
    error,
    'Recording a commission payout',
    'Commission recorded against the line, and the receivable is cleared by that much.',
    data,
  );
}

export async function recordCommissionRecoveryAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:settlements', 'agency.settlement');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(commissionRecoverySchema, {
    floatAccountId: formData.get('floatAccountId'),
    amount: formData.get('amount'),
    method: formData.get('method'),
    providerReference: formData.get('providerReference'),
    recoveryDate: formData.get('recoveryDate') ?? null,
    notes: formData.get('notes') ?? null,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('record_agency_commission_recovery', {
    p_float_account_id: input.floatAccountId,
    p_amount: input.amount,
    p_method: input.method,
    p_provider_reference: input.providerReference,
    p_recovery_date: input.recoveryDate ?? null,
    p_notes: input.notes ?? null,
  });
  return settle(
    error,
    'Recording a commission recovery',
    'Recovery recorded, and what was owed back is lower by that much.',
    data,
  );
}

export async function submitCommissionReconciliationAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:reconcile', 'agency.reconcile');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(commissionReconciliationSchema, {
    floatAccountId: formData.get('floatAccountId'),
    periodStart: formData.get('periodStart'),
    periodEnd: formData.get('periodEnd'),
    providerReportedCommission: formData.get('providerReportedCommission'),
    statementRef: formData.get('statementRef'),
    notes: formData.get('notes') ?? null,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('submit_agency_commission_reconciliation', {
    p_float_account_id: input.floatAccountId,
    p_period_start: input.periodStart,
    p_period_end: input.periodEnd,
    p_provider_reported_commission: input.providerReportedCommission,
    p_statement_ref: input.statementRef,
    p_notes: input.notes ?? null,
  });
  return settle(
    error,
    'Reconciling a commission statement',
    'Statement recorded against the books. Nothing has been posted.',
    data,
  );
}

export async function certifyCommissionReconciliationAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:reconcile', 'agency.reconcile_decision');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(commissionReconciliationDecisionSchema, {
    reconciliationId: formData.get('reconciliationId'),
    notes: formData.get('notes') ?? null,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('certify_agency_commission_reconciliation', {
    p_reconciliation_id: parsed.data.reconciliationId,
    p_notes: parsed.data.notes ?? null,
  });
  return settle(
    error,
    'Certifying a commission statement',
    'Certified. No balance changed: a difference is corrected at the transaction, not here.',
  );
}

// ---------------------------------------------------------------------------
// Agent line administration — the Owner's
// ---------------------------------------------------------------------------

export async function registerAgentLineAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:providers', 'agency.configure');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(agentLineRegistrationSchema, {
    providerId: formData.get('providerId'),
    branchId: formData.get('branchId'),
    tillName: formData.get('tillName'),
    label: formData.get('label') ?? null,
    lineMsisdn: formData.get('lineMsisdn') ?? null,
    agentCode: formData.get('agentCode') ?? null,
    bankAccountNumber: formData.get('bankAccountNumber') ?? null,
    openedOn: formData.get('openedOn') ?? null,
    notes: formData.get('notes') ?? null,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('register_agency_agent_line', {
    p_provider_id: input.providerId,
    p_branch_id: input.branchId,
    p_till_name: input.tillName,
    p_label: input.label ?? null,
    p_line_msisdn: input.lineMsisdn ?? null,
    p_agent_code: input.agentCode ?? null,
    p_opened_on: input.openedOn ?? null,
    p_notes: input.notes ?? null,
    p_bank_account_number: input.bankAccountNumber ?? null,
  });
  return settle(
    error,
    'Registering an agent line',
    'Agent line registered, with its own float account.',
    data,
  );
}

export async function updateAgentLineAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:providers', 'agency.configure');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(agentLineUpdateSchema, {
    floatAccountId: formData.get('floatAccountId'),
    label: formData.get('label') ?? null,
    lineMsisdn: formData.get('lineMsisdn') ?? null,
    agentCode: formData.get('agentCode') ?? null,
    notes: formData.get('notes') ?? null,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('update_agency_agent_line', {
    p_float_account_id: input.floatAccountId,
    p_label: input.label ?? null,
    p_line_msisdn: input.lineMsisdn ?? null,
    p_agent_code: input.agentCode ?? null,
    p_notes: input.notes ?? null,
  });
  return settle(error, 'Editing an agent line', 'Agent line updated.');
}

export async function setAgentLineSuspendedAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:providers', 'agency.configure');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(agentLineSuspensionSchema, {
    floatAccountId: formData.get('floatAccountId'),
    suspended: formData.get('suspended'),
    reason: formData.get('reason'),
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('set_agency_agent_line_suspended', {
    p_float_account_id: input.floatAccountId,
    p_suspended: input.suspended,
    p_reason: input.reason,
  });
  return settle(
    error,
    input.suspended ? 'Suspending an agent line' : 'Reinstating an agent line',
    input.suspended
      ? 'Suspended. New business stops at once; the float and the history remain, and can still be moved off.'
      : 'Reinstated. The line is trading again.',
  );
}

export async function closeAgentLineAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:providers', 'agency.configure');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(agentLineClosureSchema, {
    floatAccountId: formData.get('floatAccountId'),
    reason: formData.get('reason'),
    closedOn: formData.get('closedOn') ?? null,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('close_agency_agent_line', {
    p_float_account_id: input.floatAccountId,
    p_reason: input.reason,
    p_closed_on: input.closedOn ?? null,
  });
  return settle(error, 'Closing an agent line', 'Agent line closed.');
}

/**
 * Register a service a provider offers — Phase 7, §5 and §11.8.
 *
 * Behind `agency:providers`, the same capability the two service-limit
 * functions require and deliberately not a new one: deciding what a provider
 * offers and deciding how much of it may pass in one transaction are the same
 * class of decision, and §9 asks that the Phase 6 authorization architecture
 * be preserved rather than extended.
 */
export async function registerServiceAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:providers', 'agency.configure');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(serviceRegistrationSchema, {
    providerId: formData.get('providerId'),
    code: formData.get('code'),
    name: formData.get('name'),
    direction: formData.get('direction'),
    // One checkbox group sharing a name, which is the control the shared
    // register form renders. `getAll` because a repeated name is a list.
    requiresMeterNumber: formData.getAll('serviceAsks').includes('meterNumber'),
    requiresAccountNumber: formData.getAll('serviceAsks').includes('accountNumber'),
    requiresCustomerName: formData.getAll('serviceAsks').includes('customerName'),
    maxSingleTransaction: formData.get('maxSingleTransaction') ?? null,
    reason: formData.get('reason') ?? null,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('register_agency_transaction_type', {
    p_provider_id: input.providerId,
    p_code: input.code,
    p_name: input.name,
    p_direction: input.direction,
    p_requires_meter_number: input.requiresMeterNumber,
    p_requires_account_number: input.requiresAccountNumber,
    p_requires_customer_name: input.requiresCustomerName,
    p_max_single_transaction: input.maxSingleTransaction ?? null,
    p_reason: input.reason ?? null,
  });
  return settle(
    error,
    'Registering a service',
    'Service registered. The counter offers it from now on, and no migration was needed.',
    data,
  );
}

/**
 * Revise one: its name and what the cashier is asked for.
 *
 * Not its code and not its direction. Every transaction recorded through the
 * service cites the code, and the direction decides the journal those
 * transactions were posted by — changing it would make the history say a
 * payment had been a withdrawal. A different direction is a different service.
 */
export async function reviseServiceAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:providers', 'agency.configure');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(serviceRevisionSchema, {
    transactionTypeId: formData.get('transactionTypeId'),
    name: formData.get('name') ?? null,
    requiresMeterNumber: serviceTriState(formData, 'requiresMeterNumber'),
    requiresAccountNumber: serviceTriState(formData, 'requiresAccountNumber'),
    requiresCustomerName: serviceTriState(formData, 'requiresCustomerName'),
    reason: formData.get('reason') ?? null,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('revise_agency_transaction_type', {
    p_transaction_type_id: input.transactionTypeId,
    p_name: input.name ?? null,
    p_requires_meter_number: input.requiresMeterNumber ?? null,
    p_requires_account_number: input.requiresAccountNumber ?? null,
    p_requires_customer_name: input.requiresCustomerName ?? null,
    p_reason: input.reason ?? null,
  });
  return settle(
    error,
    'Revising a service',
    'Service revised. Every transaction already recorded through it is unchanged — only its name, and what the cashier is asked for next.',
    data,
  );
}

/**
 * Retire a service, or bring one back — §11.21 and §8.
 *
 * Retiring stops new transactions: `assert_agency_service_offered` refuses
 * them at the table, so the rule holds whether or not the screen is used. It
 * changes nothing already recorded, and a reversal of an old transaction
 * through a retired service is still allowed, because retiring stops new
 * business rather than trapping a mistake.
 */
export async function setServiceActiveAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:providers', 'agency.configure');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(serviceStateSchema, {
    transactionTypeId: formData.get('transactionTypeId'),
    isActive: formData.get('isActive'),
    reason: formData.get('reason'),
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('set_agency_transaction_type_active', {
    p_transaction_type_id: input.transactionTypeId,
    p_is_active: input.isActive,
    p_reason: input.reason,
  });
  return settle(
    error,
    input.isActive ? 'Reinstating a service' : 'Retiring a service',
    input.isActive
      ? 'Service reinstated. The counter offers it again.'
      : 'Service retired. It takes no new transactions, and every one already recorded through it keeps its place in the reports.',
    data,
  );
}

/**
 * A revision form's three-state answer for a service: yes, no, or leave it.
 *
 * The same reasoning as the payment registers' `registryTriState`, kept local
 * because the two files share no helper module and a boolean read from a
 * select is three lines.
 */
function serviceTriState(formData: FormData, name: string): boolean | null {
  const raw = formData.get(name);
  if (typeof raw !== 'string' || raw === '') return null;
  return raw === 'true';
}

export async function renameAgencyProviderAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:providers', 'agency.configure');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(providerRenameSchema, {
    providerId: formData.get('providerId'),
    name: formData.get('name'),
    reason: formData.get('reason') ?? null,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('rename_agency_provider', {
    p_provider_id: input.providerId,
    p_name: input.name,
    p_reason: input.reason ?? null,
  });
  return settle(
    error,
    'Renaming a provider',
    'Provider renamed. Every transaction already posted still resolves to it.',
  );
}

export async function setServiceLimitAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:providers', 'agency.configure');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(serviceLimitSchema, {
    transactionTypeId: formData.get('transactionTypeId'),
    maxSingleTransaction: formData.get('maxSingleTransaction'),
    reason: formData.get('reason') ?? null,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('set_agency_service_limit', {
    p_transaction_type_id: input.transactionTypeId,
    p_max_single_transaction: input.maxSingleTransaction,
    p_reason: input.reason ?? null,
  });
  return settle(
    error,
    'Setting a service ceiling',
    'Ceiling set. The service can now be posted against.',
    data,
  );
}

export async function setCommissionSourceAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:providers', 'agency.configure');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(commissionSourceSchema, {
    providerId: formData.get('providerId'),
    source: formData.get('source'),
    reason: formData.get('reason') ?? null,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('set_agency_provider_commission_source', {
    p_provider_id: input.providerId,
    p_source: input.source,
    p_reason: input.reason ?? null,
  });
  return settle(
    error,
    "Setting a provider's commission source",
    input.source === 'reported'
      ? 'Commission will be taken from each transaction’s confirmation message.'
      : "Commission will be computed from the provider's configured terms.",
    data,
  );
}

// ---------------------------------------------------------------------------
// Cash banking — the Agency redesign, client Rule 5
//
// Four actions and a strict division between them: recording writes a pending
// document and posts nothing, and exactly one of the other three posts. That
// is the maker-checker control, and it is enforced by the database — which
// refuses the person who recorded a banking from posting it, whatever these
// functions do. Neither the amount banked nor the charge is turned into a
// debit or a credit here; `verify_agency_cash_banking()` builds the legs from
// the row it locks.
// ---------------------------------------------------------------------------

/**
 * Record an agent's deposit of collected cash into a company bank account.
 *
 * Takes `agency:write`, the counter capability, because the person who fills
 * this in is the one who banked the money. Nothing moves until a second
 * officer posts it.
 */
export async function recordCashBankingAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:write', 'agency.record');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(cashBankingSchema, {
    bankAccountId: formData.get('bankAccountId'),
    amount: formData.get('amount'),
    depositReference: formData.get('depositReference'),
    bankedBy: formData.get('bankedBy') ?? null,
    charge: formData.get('charge') ?? null,
    bankingDate: formData.get('bankingDate') ?? null,
    evidenceNote: formData.get('evidenceNote') ?? null,
    notes: formData.get('notes') ?? null,
    branchId: formData.get('branchId') ?? null,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('record_agency_cash_banking', {
    p_bank_account_id: input.bankAccountId,
    p_amount: input.amount,
    p_reference: input.depositReference,
    p_banked_by: input.bankedBy ?? null,
    p_charge: input.charge ?? 0,
    p_banking_date: input.bankingDate ?? null,
    p_evidence_note: input.evidenceNote ?? null,
    p_notes: input.notes ?? null,
    p_branch_id: input.branchId ?? null,
  });

  return settle(
    error,
    'Recording a cash banking',
    'Recorded, and waiting for a second officer. No cash has moved yet.',
    data,
  );
}

/**
 * Post a recorded cash banking.
 *
 * Takes `agency:settlements`. The database refuses the person who recorded it
 * and compares the revision the screen was showing against the row it locks,
 * so a figure cannot change between the screen and the click.
 */
export async function verifyCashBankingAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:settlements', 'agency.settlement');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(cashBankingVerificationSchema, {
    bankingId: formData.get('bankingId'),
    reviewedRevision: formData.get('reviewedRevision'),
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('verify_agency_cash_banking', {
    p_banking_id: parsed.data.bankingId,
    p_expected_revision: parsed.data.reviewedRevision,
  });

  return settle(
    error,
    'Posting a cash banking',
    'Posted. The cash has moved from the till to the bank account.',
    parsed.data.bankingId,
  );
}

/** Reject a recorded cash banking, with a reason. Posts nothing. */
export async function rejectCashBankingAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:settlements', 'agency.settlement');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(cashBankingReasonSchema, {
    bankingId: formData.get('bankingId'),
    reason: formData.get('reason'),
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('reject_agency_cash_banking', {
    p_banking_id: parsed.data.bankingId,
    p_reason: parsed.data.reason,
  });

  return settle(
    error,
    'Rejecting a cash banking',
    'Rejected, with your reason on the record. Nothing was posted.',
    parsed.data.bankingId,
  );
}

/**
 * Reverse a posted cash banking by contra entries.
 *
 * Takes `agency:reverse`, and the database additionally requires
 * `agency:reverse_cross_day` for a banking dated before today. The original
 * journal is never touched.
 */
export async function reverseCashBankingAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:reverse', 'agency.reverse');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(cashBankingReasonSchema, {
    bankingId: formData.get('bankingId'),
    reason: formData.get('reason'),
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('reverse_agency_cash_banking', {
    p_banking_id: parsed.data.bankingId,
    p_reason: parsed.data.reason,
  });

  return settle(
    error,
    'Reversing a cash banking',
    'Reversed by contra entries. The original posting is unchanged.',
    parsed.data.bankingId,
  );
}

// ---------------------------------------------------------------------------
// The agent-account roster — the Owner's decision 2, client Rule 6
//
// Neither of these actions is the control. The control is
// `agency_transaction_operator_guard()` and
// `agency_float_trade_operator_guard()`, which run on the posting paths and
// refuse an officer who is not on the account's roster however they got
// there. These two administer the list those triggers read.
//
// That distinction is why they take `agency:providers` or `agency:settlements`
// rather than a capability of their own: `agency_staffing_actor()` resolves
// one of those two and raises 42501 otherwise, so a Secretary with
// `agency:write` cannot add themselves to an account and then record against
// it. The capability check here is the early, legible refusal; the database's
// is the one that decides.
// ---------------------------------------------------------------------------

/**
 * Authorise an employee to operate an agent account.
 *
 * The database refuses an employee from another branch, a closed account, an
 * employee who is already on it, and a caller without oversight. It does not
 * refuse a *suspended* account: a suspension is temporary and the mandate
 * outlives it, so the roster can be put in order while the account is paused.
 */
export async function assignAgencyAccountStaffAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  // `agency:settlements`, held by the Manager and the Owner, which is exactly
  // who `agency_staffing_actor()` admits. It was `agency:providers` — the
  // Owner's alone — and that was stricter than the database it fronts.
  const allowed = await authorize('agency:settlements', 'agency.configure');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(agencyAccountStaffSchema, {
    floatAccountId: formData.get('floatAccountId'),
    profileId: formData.get('profileId'),
    notes: formData.get('notes') ?? null,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('assign_agency_account_staff', {
    p_float_account_id: input.floatAccountId,
    p_profile_id: input.profileId,
    p_notes: input.notes ?? null,
  });

  return settle(
    error,
    'Authorising an employee on an agent account',
    'Authorised. They may now record against this account.',
    data,
  );
}

/**
 * Withdraw an employee's authorisation.
 *
 * The row is kept and marked withdrawn rather than deleted, so a transaction
 * posted last month still has a roster to be read against. What this stops is
 * the next one: the guard reads active assignments only.
 *
 * It does not touch anything already recorded. A pending transaction submitted
 * by someone whose mandate is withdrawn before it posts will be refused at
 * posting, which is correct and is the case the Owner should know about — the
 * document has to be cancelled or the mandate restored, and the register says
 * which.
 */
export async function revokeAgencyAccountStaffAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  // The same capability as granting: withdrawing a mandate is the same
  // decision in the other direction.
  const allowed = await authorize('agency:settlements', 'agency.configure');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(agencyAccountStaffRevocationSchema, {
    floatAccountId: formData.get('floatAccountId'),
    profileId: formData.get('profileId'),
    reason: formData.get('reason'),
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('revoke_agency_account_staff', {
    p_float_account_id: input.floatAccountId,
    p_profile_id: input.profileId,
    p_reason: input.reason,
  });

  return settle(
    error,
    "Withdrawing an employee's authorisation on an agent account",
    'Withdrawn. They may no longer record against this account.',
    data,
  );
}

// ---------------------------------------------------------------------------
// Correcting a provisional provider's float model — the Owner's decision 1
// ---------------------------------------------------------------------------

/**
 * Move a provisional provider between the two float models.
 *
 * Every guard worth having is in the database, and they are structural rather
 * than advisory: the provider must still be provisional, hold no float, owe
 * nothing on its payable, and have no posted or in-flight transaction citing
 * the model in force. A confirmed provider is refused outright and told to
 * settle the position it holds under the present model first.
 *
 * So this action adds nothing but the early capability refusal and the words
 * for the two outcomes. In particular it does **not** pre-check whether the
 * provider is provisional in order to hide the control: a screen that decides
 * can be stale, and the refusal the database gives is better written than any
 * absence of a button.
 */
export async function setAgencyProviderFloatModelAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:providers', 'agency.configure');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(agencyProviderFloatModelSchema, {
    providerId: formData.get('providerId'),
    floatModel: formData.get('floatModel'),
    payableAccountId: formData.get('payableAccountId') ?? null,
    reason: formData.get('reason'),
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('set_agency_provider_float_model', {
    p_provider_id: input.providerId,
    p_float_model: input.floatModel,
    p_payable_account_id: input.payableAccountId ?? null,
    p_reason: input.reason,
  });

  return settle(
    error,
    "Correcting a provider's float model",
    input.floatModel === 'provider_float'
      ? 'Corrected. This provider supplies electronic float, and float accounts can now be opened against it.'
      : 'Corrected. Customer money taken on this provider is now owed on the liability you named.',
    data,
  );
}

// ===========================================================================
// Operational tasks 1, 2 and 5 — registering a partner, and bringing it live
//
// Four of these end in the database refusing the *caller* for being the
// person who registered the provider: SQLSTATE SD001, which `settle` maps
// through `mapDatabaseError` to "A different authorized officer must complete
// this action." Nothing here checks that rule itself. It depends on who
// registered a row, which this module does not know and must not guess.
// ===========================================================================

export async function registerAgencyProviderAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  // Decision D4: the Manager proposes, the Owner approves. The pair mirrors
  // `register_agency_provider()`'s own clause exactly.
  const allowed = await authorize(PROVIDER_PROPOSAL, 'agency.configure');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(agencyProviderRegistrationSchema, {
    code: formData.get('code'),
    name: formData.get('name'),
    category: formData.get('category'),
    floatModel: formData.get('floatModel'),
    commissionModel: formData.get('commissionModel'),
    commissionSource: formData.get('commissionSource') ?? 'configured',
    commissionRateBps: formData.get('commissionRateBps') ?? null,
    commissionFixed: formData.get('commissionFixed') ?? null,
    termsReference: formData.get('termsReference') ?? null,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('register_agency_provider', {
    p_code: input.code,
    p_name: input.name,
    p_category: input.category,
    p_float_model: input.floatModel,
    p_commission_model: input.commissionModel,
    p_commission_source: input.commissionSource,
    p_commission_rate_bps: input.commissionRateBps ?? null,
    p_commission_fixed: input.commissionFixed ?? null,
    p_terms_reference: input.termsReference ?? null,
  });
  return settle(
    error,
    'Registering a provider',
    'Provider registered. Its terms are not approved and it is not live: a second Owner or Administrator must approve them, and going live is a separate authorization.',
    data,
  );
}

export async function reviseAgencyProviderTermsAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  // Decision C's action, Decision D4's capability. Revising terms nobody has
  // approved yet is part of the proposal, which is why it sits with it.
  const allowed = await authorize(PROVIDER_PROPOSAL, 'agency.configure');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(agencyProviderTermsRevisionSchema, {
    providerId: formData.get('providerId'),
    commissionModel: formData.get('commissionModel') ?? null,
    commissionSource: formData.get('commissionSource') ?? null,
    commissionRateBps: formData.get('commissionRateBps') ?? null,
    commissionFixed: formData.get('commissionFixed') ?? null,
    termsReference: formData.get('termsReference') ?? null,
    clearRate: formData.get('clearRate') ?? null,
    clearFixed: formData.get('clearFixed') ?? null,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('revise_agency_provider_terms', {
    p_provider_id: input.providerId,
    p_commission_model: input.commissionModel ?? null,
    p_commission_source: input.commissionSource ?? null,
    p_commission_rate_bps: input.commissionRateBps ?? null,
    p_commission_fixed: input.commissionFixed ?? null,
    p_terms_reference: input.termsReference ?? null,
    p_clear_rate: input.clearRate === 'true',
    p_clear_fixed: input.clearFixed === 'true',
  });
  return settle(error, 'Revising a provider’s terms', 'Proposed terms updated.');
}

export async function approveAgencyProviderTermsAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:provider_approval', 'agency.configure');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(agencyProviderTermsApprovalSchema, {
    providerId: formData.get('providerId'),
    termsReference: formData.get('termsReference'),
    note: formData.get('note') ?? null,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('approve_agency_provider_terms', {
    p_provider_id: input.providerId,
    p_terms_reference: input.termsReference,
    p_note: input.note ?? null,
  });
  return settle(
    error,
    'Approving a provider’s terms',
    'Commercial terms approved. The provider is still not live: that is a separate authorization.',
  );
}

export async function setAgencyFloatFacilityAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:provider_approval', 'agency.configure');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(agencyFloatFacilitySchema, {
    providerId: formData.get('providerId'),
    limit: formData.get('limit'),
    reference: formData.get('reference'),
    note: formData.get('note') ?? null,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('set_agency_float_facility', {
    p_provider_id: input.providerId,
    p_limit: input.limit,
    p_reference: input.reference,
    p_note: input.note ?? null,
  });
  return settle(
    error,
    'Approving a float facility',
    'Float facility approved. Float cannot be replenished or purchased above it.',
  );
}

export async function setServiceThresholdAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:providers', 'agency.configure');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(serviceThresholdSchema, {
    transactionTypeId: formData.get('transactionTypeId'),
    requiresApprovalAbove: formData.get('requiresApprovalAbove'),
    reason: formData.get('reason') ?? null,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('set_agency_service_threshold', {
    p_transaction_type_id: input.transactionTypeId,
    p_requires_approval_above: input.requiresApprovalAbove,
    p_reason: input.reason ?? null,
  });
  return settle(
    error,
    'Setting an approval threshold',
    'Approval threshold set. Above it, only the Owner may verify a transaction.',
  );
}

export async function registerAgencyAgentAccountAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:providers', 'agency.configure');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(agencyAgentAccountSchema, {
    providerId: formData.get('providerId'),
    branchId: formData.get('branchId'),
    tillName: formData.get('tillName'),
    label: formData.get('label') ?? null,
    lineMsisdn: formData.get('lineMsisdn') ?? null,
    agentCode: formData.get('agentCode') ?? null,
    bankAccountNumber: formData.get('bankAccountNumber') ?? null,
    openedOn: formData.get('openedOn') ?? null,
    notes: formData.get('notes') ?? null,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('register_agency_agent_line', {
    p_provider_id: input.providerId,
    p_branch_id: input.branchId,
    p_till_name: input.tillName,
    p_label: input.label ?? null,
    p_line_msisdn: input.lineMsisdn ?? null,
    p_agent_code: input.agentCode ?? null,
    p_opened_on: input.openedOn ?? null,
    p_notes: input.notes ?? null,
    p_bank_account_number: input.bankAccountNumber ?? null,
  });
  return settle(error, 'Registering an agent account', 'Agent account registered.', data);
}

export async function activateAgencyProviderAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:provider_approval', 'agency.lifecycle');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(agencyProviderActivationSchema, {
    providerId: formData.get('providerId'),
    authorizationReference: formData.get('authorizationReference'),
    note: formData.get('note') ?? null,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('activate_agency_provider', {
    p_provider_id: input.providerId,
    p_authorization_reference: input.authorizationReference,
    p_note: input.note ?? null,
  });
  return settle(
    error,
    'Making a provider live',
    'Provider is live. Transactions may now be recorded and posted against it.',
  );
}

export async function deactivateAgencyProviderAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:provider_approval', 'agency.lifecycle');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(agencyProviderDeactivationSchema, {
    providerId: formData.get('providerId'),
    reason: formData.get('reason'),
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('deactivate_agency_provider', {
    p_provider_id: input.providerId,
    p_reason: input.reason,
  });
  return settle(
    error,
    'Taking a provider out of service',
    'Provider is out of service. Nothing further may be posted against it; corrections to what is already posted are still possible.',
  );
}

// ===========================================================================
// Phase 7, F16 — the provider category register
//
// Three actions, all the Owner's (`agency:providers`), none of them a
// proposal. `PROVIDER_PROPOSAL` deliberately does not appear below: decision
// D4 let the Manager propose a *provider*, and said nothing about the
// accounting classifications providers are registered into. A category names
// the income account every commission on it is recognised in and the payable
// every provider in it is owed on, and it decides which of the two Agency
// modules its transactions are reported under. That is a chart-of-accounts
// decision, so it stays where `agency:providers` already was, and
// `register_agency_provider_category()` refuses the Manager again.
//
// None of the three can delete anything. There is no deletion action here
// because there is no deletion function to call: a BEFORE DELETE trigger
// refuses every delete on the table, so retiring a category is
// `setAgencyProviderCategoryActiveAction` with `isActive` false — which
// leaves its providers, their transactions and their history exactly where
// they are and only stops new providers being registered into it.
// ===========================================================================

/**
 * Register a provider category — F16's answer to "without a migration".
 *
 * Nothing here checks whether the accounts named are the right *kind* of
 * account. `agency_provider_category_accounts_guard()` does, as a trigger, on
 * every insert and every update: an income account that is not active,
 * postable, of type income and free of a cash kind is refused, and so is a
 * payable that is not an active postable liability. A pre-check here would be
 * a second opinion read before the form was submitted, and the one that
 * matters is taken inside the transaction that writes the row.
 */
export async function registerAgencyProviderCategoryAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:providers', 'agency.configure');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  // `getAll` because the four direction boxes share one name, and a filter
  // rather than `String(...)` because a FormData entry can be a File — which
  // would stringify to "[object File]" and be refused by the schema with a
  // message about letter case.
  const directions = formData
    .getAll('allowedDirections')
    .filter((value): value is string => typeof value === 'string');
  const models = formData
    .getAll('moneyModels')
    .filter((value): value is string => typeof value === 'string');

  const parsed = parseSafely(agencyProviderCategoryRegistrationSchema, {
    code: formData.get('code'),
    name: formData.get('name'),
    agencyModule: formData.get('agencyModule'),
    incomeAccountCode: formData.get('incomeAccountCode'),
    payableAccountCode: formData.get('payableAccountCode'),
    description: formData.get('description') ?? null,
    // The two money models are one checkbox group, so they arrive as the
    // values that were ticked rather than as two fields. Presence, not a
    // parsed string: a box the person left alone is simply absent from the
    // FormData, and `optionalField` cannot help with a field that is not
    // there to receive anything.
    allowsProviderFloat: models.includes('provider_float'),
    allowsCashPayable: models.includes('cash_payable'),
    allowedDirections: directions,
    reason: formData.get('reason'),
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('register_agency_provider_category', {
    p_code: input.code,
    p_name: input.name,
    p_agency_module: input.agencyModule,
    p_income_account_code: input.incomeAccountCode,
    p_payable_account_code: input.payableAccountCode,
    p_description: input.description ?? null,
    p_allows_provider_float: input.allowsProviderFloat,
    p_allows_cash_payable: input.allowsCashPayable,
    p_allowed_directions: [...input.allowedDirections],
    p_reason: input.reason,
  });

  return settle(
    error,
    'Registering a provider category',
    'Category registered. Providers can be registered into it, and its transactions are reported under the module you assigned it to.',
    data,
  );
}

/**
 * Revise one.
 *
 * A blank field means "leave it", which is what the function reads a null as,
 * so the form carries every field and sends only what was answered. The code
 * is not revisable at all: a trigger refuses changing it, because
 * `agency_service_providers.category` cites it and every historical provider
 * row would be orphaned by a rename. The *name* is revisable, which is what
 * "renaming a category" means on this screen and what scenario 20 asks for —
 * the display name changes, the identifier every posted row carries does not.
 */
export async function reviseAgencyProviderCategoryAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:providers', 'agency.configure');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  // `getAll` because the four direction boxes share one name, and a filter
  // rather than `String(...)` because a FormData entry can be a File — which
  // would stringify to "[object File]" and be refused by the schema with a
  // message about letter case.
  const directions = formData
    .getAll('allowedDirections')
    .filter((value): value is string => typeof value === 'string');

  const parsed = parseSafely(agencyProviderCategoryRevisionSchema, {
    code: formData.get('code'),
    name: formData.get('name') ?? null,
    description: formData.get('description') ?? null,
    agencyModule: formData.get('agencyModule') ?? null,
    incomeAccountCode: formData.get('incomeAccountCode') ?? null,
    payableAccountCode: formData.get('payableAccountCode') ?? null,
    // Three states, not two. A revision form's checkbox cannot mean "false"
    // and "leave it" with the same empty value, so each money model is a
    // select over yes/no/unchanged and "unchanged" is sent as null.
    allowsProviderFloat: readTriState(formData.get('allowsProviderFloat')),
    allowsCashPayable: readTriState(formData.get('allowsCashPayable')),
    // Likewise: no box ticked is "leave the directions alone", because a
    // category with no direction at all is refused by the function.
    allowedDirections: directions.length === 0 ? null : directions,
    reason: formData.get('reason'),
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('revise_agency_provider_category', {
    p_code: input.code,
    p_name: input.name ?? null,
    p_description: input.description ?? null,
    p_agency_module: input.agencyModule ?? null,
    p_income_account_code: input.incomeAccountCode ?? null,
    p_payable_account_code: input.payableAccountCode ?? null,
    p_allows_provider_float: input.allowsProviderFloat ?? null,
    p_allows_cash_payable: input.allowsCashPayable ?? null,
    p_allowed_directions:
      input.allowedDirections === null || input.allowedDirections === undefined
        ? null
        : [...input.allowedDirections],
    p_reason: input.reason,
  });

  return settle(
    error,
    'Revising a provider category',
    'Revised. The change is on the category\u2019s audit history, and no posted transaction was altered: a provider keeps the category code it was registered under.',
    data,
  );
}

/**
 * Retire a category, or bring a retired one back.
 *
 * Retiring is not deleting and is not a financial operation. Its providers
 * keep their category, their float, their commission and their transactions;
 * its historical rows stay in every report. What stops is registration: no
 * new provider may be registered into a retired category, which is the whole
 * of what scenario 21 asks of a category.
 */
export async function setAgencyProviderCategoryActiveAction(
  _previous: AgencyActionResult | undefined,
  formData: FormData,
): Promise<AgencyActionResult> {
  const allowed = await authorize('agency:providers', 'agency.configure');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(agencyProviderCategoryActivationSchema, {
    code: formData.get('code'),
    isActive: formData.get('isActive') === 'true',
    reason: formData.get('reason'),
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('set_agency_provider_category_active', {
    p_code: input.code,
    p_active: input.isActive,
    p_reason: input.reason,
  });

  return settle(
    error,
    input.isActive ? 'Reinstating a provider category' : 'Retiring a provider category',
    input.isActive
      ? 'Reinstated. Providers may be registered into it again.'
      : 'Retired. No new provider may be registered into it; its providers, their transactions and their history are untouched and still reported.',
    data,
  );
}

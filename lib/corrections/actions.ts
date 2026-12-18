'use server';

/**
 * The Owner's corrections, as trusted server-side operations.
 *
 * ## What these four acts are for
 *
 * A lending business that has been running on paper arrives with agreements
 * this system did not write, borrowers entered twice, and figures recorded
 * wrongly against a loan the field is already collecting on. Before these
 * workflows existed the only ways to put any of that right were a direct
 * database update — which bypasses every accounting control the system has —
 * or leaving it wrong.
 *
 *   * **Register an existing running loan.** An agreement made outside this
 *     system, with its real date, its real daily collection and every
 *     repayment already taken.
 *   * **Correct a loan agreement.** The same registration, plus the record it
 *     replaces. The corrected loan is written and the misstated one withdrawn
 *     in a single transaction.
 *   * **Withdraw a record.** The agreement should never have been recorded and
 *     nothing replaces it.
 *   * **Merge two records of one borrower.**
 *
 * ## Nothing here computes money, and nothing here decides
 *
 * The same rule as `lib/loans/actions.ts`. Each function checks the
 * capability, rate-limits the actor, validates the shape of what was typed,
 * and hands the figures to the database function that owns the rules. Every
 * rule that matters — the product's rate ceiling, whether the predecessor's
 * journal permits the funding treatment asked for, whether the till holds the
 * cash, whether two records may be merged at all, that the same agreement
 * cannot be registered twice — is re-derived there, under the caller's own
 * Row Level Security, and would refuse a caller who skipped this layer
 * entirely.
 *
 * The capability check here is therefore not the control. It is so that
 * somebody who may not do this is told at the door rather than after filling
 * in a form.
 *
 * ## Idempotency is the database's, not a token's
 *
 * `take_on_existing_agreement` is idempotent on the source reference: a retry
 * after a dropped connection returns the loan already written, and the same
 * reference with *different* figures is refused outright rather than put on
 * the books twice. `restate_loan_agreement` refuses a record already
 * withdrawn, and `merge_client_records` refuses a record already merged. So a
 * double submission produces a clear answer instead of a duplicate, and none
 * of these actions carries a nonce.
 */

import { revalidatePath } from 'next/cache';

import { ROUTES } from '@/config/app';
import { requirePermission } from '@/lib/auth/context';
import { mapDatabaseError } from '@/lib/db-errors';
import { toPublicError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { checkActorRateLimit } from '@/lib/security/rate-limit';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import {
  correctLoanAgreementSchema,
  mergeClientRecordsSchema,
  mergeGuarantorRecordsSchema,
  registerExistingLoanSchema,
  withdrawLoanRecordSchema,
} from '@/lib/validation/correction';
import { describeFieldErrors, parseSafely } from '@/lib/validation/validate';
import type { ActionResult } from '@/lib/auth/actions';

export interface CorrectionActionResult extends ActionResult {
  /** The loan the act produced or acted on, for the redirect after success. */
  readonly loanId?: string;
  readonly clientId?: string;
  /** The guarantor record the act kept, for the links shown after success. */
  readonly guarantorId?: string;
}

/**
 * Every refusal these functions raise is shown to the Owner verbatim.
 *
 * `surfaceRefusal` for the reason a reversal uses it: the three functions
 * refuse in sentences written for the person who has to act on them — "loan
 * LN260045 was paid out in cash by this system, and that cash cannot be paid
 * out again", "source xlsx:Sheet1:row42 was already registered as loan
 * LN260051, with different figures". Replacing those with a generic failure
 * would leave somebody staring at a form with no idea which figure is wrong.
 */
const REFUSAL = { surfaceRefusal: true } as const;

/** The screens whose figures any of these acts can change. */
function revalidateCorrection(loanId?: string, clientId?: string): void {
  revalidatePath(ROUTES.dashboard);
  revalidatePath(ROUTES.loans);
  revalidatePath(ROUTES.clients);
  revalidatePath(ROUTES.payments);
  revalidatePath(ROUTES.reports);
  revalidatePath(ROUTES.overdue);
  revalidatePath(ROUTES.portal);
  if (loanId !== undefined) revalidatePath(`${ROUTES.loans}/${loanId}`);
  if (clientId !== undefined) revalidatePath(`${ROUTES.clients}/${clientId}`);
}

// ===========================================================================
// Register an existing running loan
// ===========================================================================

export async function registerExistingLoanAction(
  _previous: CorrectionActionResult | undefined,
  formData: FormData,
): Promise<CorrectionActionResult> {
  let actor;
  try {
    actor = await requirePermission('loans:take_on');
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  const limit = await checkActorRateLimit('loans.take_on', actor.profileId);
  if (!limit.allowed) return { ok: false, message: limit.message };

  const parsed = parseSafely(registerExistingLoanSchema, {
    sourceReference: formData.get('sourceReference'),
    clientId: formData.get('clientId'),
    agreementDate: formData.get('agreementDate'),
    principal: formData.get('principal'),
    agreedInterest: formData.get('agreedInterest'),
    totalRepayment: formData.get('totalRepayment'),
    dailyRepayment: formData.get('dailyRepayment'),
    fundingTreatment: formData.get('fundingTreatment'),
    fundingAccountId: formData.get('fundingAccountId'),
    repayments: formData.get('repayments') ?? '',
    rateAuthorisation: formData.get('rateAuthorisation'),
  });

  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc('take_on_existing_agreement', {
    p_source_reference: input.sourceReference,
    p_client_id: input.clientId,
    p_agreement_date: input.agreementDate,
    p_principal: input.principal,
    p_agreed_interest: input.agreedInterest,
    p_total_repayment: input.totalRepayment,
    p_daily_repayment: input.dailyRepayment,
    p_funding_treatment: input.fundingTreatment,
    p_funding_account_id: input.fundingAccountId,
    p_repayments: [...input.repayments],
    p_supersedes_loan_id: null,
    p_restatement_reason: null,
    p_rate_authorisation: input.rateAuthorisation,
  });

  if (error !== null) {
    logger.warn('An existing agreement could not be registered.', {
      code: error.code,
      sourceReference: input.sourceReference,
      reason: error.message,
    });
    return {
      ok: false,
      message: mapDatabaseError(error, 'loan', REFUSAL).userMessage,
    };
  }

  const loanId = typeof data === 'string' ? data : undefined;
  revalidateCorrection(loanId, input.clientId);

  return {
    ok: true,
    message:
      'The agreement is on the books with its schedule and every repayment already taken.',
    loanId,
    clientId: input.clientId,
  };
}

// ===========================================================================
// Correct a loan agreement
// ===========================================================================

/**
 * Writes the corrected agreement and withdraws the misstated one, together.
 *
 * Both capabilities are required, and both are checked: the act registers an
 * agreement (`loans:take_on`) and withdraws a record (`loans:restate`). They
 * are one holder in this business, but the act genuinely does both things and
 * a screen that asked for only one of them would be describing itself wrongly.
 */
export async function correctLoanAgreementAction(
  _previous: CorrectionActionResult | undefined,
  formData: FormData,
): Promise<CorrectionActionResult> {
  let actor;
  try {
    actor = await requirePermission('loans:take_on');
    await requirePermission('loans:restate');
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  const limit = await checkActorRateLimit('loans.restate', actor.profileId);
  if (!limit.allowed) return { ok: false, message: limit.message };

  const parsed = parseSafely(correctLoanAgreementSchema, {
    sourceReference: formData.get('sourceReference'),
    clientId: formData.get('clientId'),
    agreementDate: formData.get('agreementDate'),
    principal: formData.get('principal'),
    agreedInterest: formData.get('agreedInterest'),
    totalRepayment: formData.get('totalRepayment'),
    dailyRepayment: formData.get('dailyRepayment'),
    fundingTreatment: formData.get('fundingTreatment'),
    fundingAccountId: formData.get('fundingAccountId'),
    repayments: formData.get('repayments') ?? '',
    supersedesLoanId: formData.get('supersedesLoanId'),
    restatementReason: formData.get('restatementReason'),
    rateAuthorisation: formData.get('rateAuthorisation'),
  });

  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc('take_on_existing_agreement', {
    p_source_reference: input.sourceReference,
    p_client_id: input.clientId,
    p_agreement_date: input.agreementDate,
    p_principal: input.principal,
    p_agreed_interest: input.agreedInterest,
    p_total_repayment: input.totalRepayment,
    p_daily_repayment: input.dailyRepayment,
    p_funding_treatment: input.fundingTreatment,
    p_funding_account_id: input.fundingAccountId,
    p_repayments: [...input.repayments],
    p_supersedes_loan_id: input.supersedesLoanId,
    p_restatement_reason: input.restatementReason,
    p_rate_authorisation: input.rateAuthorisation,
  });

  if (error !== null) {
    logger.warn('A loan agreement could not be corrected.', {
      code: error.code,
      supersedesLoanId: input.supersedesLoanId,
      reason: error.message,
    });
    return {
      ok: false,
      message: mapDatabaseError(error, 'loan', REFUSAL).userMessage,
    };
  }

  const loanId = typeof data === 'string' ? data : undefined;
  revalidateCorrection(loanId, input.clientId);
  revalidatePath(`${ROUTES.loans}/${input.supersedesLoanId}`);

  return {
    ok: true,
    message:
      'The corrected agreement is on the books and the misstated record has been withdrawn. Nothing was deleted.',
    loanId,
    clientId: input.clientId,
  };
}

// ===========================================================================
// Withdraw a record, with nothing replacing it
// ===========================================================================

export async function withdrawLoanRecordAction(
  _previous: CorrectionActionResult | undefined,
  formData: FormData,
): Promise<CorrectionActionResult> {
  let actor;
  try {
    actor = await requirePermission('loans:restate');
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  const limit = await checkActorRateLimit('loans.restate', actor.profileId);
  if (!limit.allowed) return { ok: false, message: limit.message };

  const parsed = parseSafely(withdrawLoanRecordSchema, {
    loanId: formData.get('loanId'),
    reason: formData.get('reason'),
  });

  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const { loanId, reason } = parsed.data;
  const supabase = await createSupabaseServerClient();

  const { error } = await supabase.rpc('restate_loan_agreement', {
    p_loan_id: loanId,
    p_reason: reason,
    p_replacement_loan_id: null,
  });

  if (error !== null) {
    logger.warn('A loan record could not be withdrawn.', {
      code: error.code,
      loanId,
      reason: error.message,
    });
    return {
      ok: false,
      message: mapDatabaseError(error, 'loan', REFUSAL).userMessage,
    };
  }

  revalidateCorrection(loanId);

  return {
    ok: true,
    message:
      'The record has been withdrawn. It stays readable, with its schedule and its payments, and owes nothing.',
    loanId,
  };
}

// ===========================================================================
// Merge two records of one borrower
// ===========================================================================

export async function mergeClientRecordsAction(
  _previous: CorrectionActionResult | undefined,
  formData: FormData,
): Promise<CorrectionActionResult> {
  let actor;
  try {
    actor = await requirePermission('clients:merge');
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  const limit = await checkActorRateLimit('clients.merge', actor.profileId);
  if (!limit.allowed) return { ok: false, message: limit.message };

  const parsed = parseSafely(mergeClientRecordsSchema, {
    keepClientId: formData.get('keepClientId'),
    mergeClientId: formData.get('mergeClientId'),
    reason: formData.get('reason'),
  });

  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const { keepClientId, mergeClientId, reason } = parsed.data;
  const supabase = await createSupabaseServerClient();

  const { error } = await supabase.rpc('merge_client_records', {
    p_keep_client_id: keepClientId,
    p_merge_client_id: mergeClientId,
    p_reason: reason,
  });

  if (error !== null) {
    logger.warn('Two client records could not be merged.', {
      code: error.code,
      keepClientId,
      mergeClientId,
      reason: error.message,
    });
    return {
      ok: false,
      message: mapDatabaseError(error, 'client', REFUSAL).userMessage,
    };
  }

  revalidateCorrection(undefined, keepClientId);
  revalidatePath(`${ROUTES.clients}/${mergeClientId}`);
  revalidatePath(ROUTES.clientDuplicates);

  return {
    ok: true,
    message:
      'The records are now one. Every loan, payment, document and remark is on the record you kept; the other is archived and still readable.',
    clientId: keepClientId,
  };
}

// ===========================================================================
// Merge two records of one guarantor
//
// The same act as the borrower merge above, on the register next to it, and
// here rather than in `lib/guarantors/actions.ts` for that reason: a merge is
// a correction, it writes its own register row, and it is read back on the
// corrections screens.
//
// What makes it necessary is in the production audit trail. A guarantor was
// registered, a detail could not be recorded on that record, and a second
// record of the same person was made instead — and the loan kept naming the
// first one. Until the two are one record, the loan is refused approval for a
// fact the business holds twice over.
// ===========================================================================

export async function mergeGuarantorRecordsAction(
  _previous: CorrectionActionResult | undefined,
  formData: FormData,
): Promise<CorrectionActionResult> {
  let actor;
  try {
    actor = await requirePermission('guarantors:merge');
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  const limit = await checkActorRateLimit('guarantors.merge', actor.profileId);
  if (!limit.allowed) return { ok: false, message: limit.message };

  const parsed = parseSafely(mergeGuarantorRecordsSchema, {
    keepGuarantorId: formData.get('keepGuarantorId'),
    mergeGuarantorId: formData.get('mergeGuarantorId'),
    reason: formData.get('reason'),
  });

  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const { keepGuarantorId, mergeGuarantorId, reason } = parsed.data;
  const supabase = await createSupabaseServerClient();

  const { error } = await supabase.rpc('merge_guarantor_records', {
    p_keep_guarantor_id: keepGuarantorId,
    p_merge_guarantor_id: mergeGuarantorId,
    p_reason: reason,
  });

  if (error !== null) {
    logger.warn('Two guarantor records could not be merged.', {
      code: error.code,
      keepGuarantorId,
      mergeGuarantorId,
      reason: error.message,
    });
    return {
      ok: false,
      message: mapDatabaseError(error, 'guarantor', REFUSAL).userMessage,
    };
  }

  // Every screen that names a guarantor, plus the loans whose blockers the
  // merge may have just cleared. The loan pages are not revalidated by id —
  // which loans moved is the database's answer, not this layer's — so the
  // register and the dashboard are refreshed and a loan page re-reads its own
  // blockers when it is next opened.
  revalidatePath(ROUTES.guarantors);
  revalidatePath(`${ROUTES.guarantors}/${keepGuarantorId}`);
  revalidatePath(`${ROUTES.guarantors}/${mergeGuarantorId}`);
  revalidatePath(ROUTES.guarantorDuplicates);
  revalidatePath(ROUTES.guarantorRegister);
  revalidatePath(ROUTES.loans);
  revalidatePath(ROUTES.clients);
  revalidatePath(ROUTES.dashboard);

  return {
    ok: true,
    message:
      'The records are now one. Every loan undertaking, client association, identification number and photograph is on the record you kept; the other is archived and still readable.',
    guarantorId: keepGuarantorId,
  };
}

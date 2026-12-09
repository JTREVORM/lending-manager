'use server';

/**
 * Moving the company's own money, as trusted server-side operations.
 *
 * Every function does the same four things in order: confirm a session and
 * its capability, rate-limit the actor, validate the shape of the input, and
 * hand the decision to the database — which runs as the caller, so Row Level
 * Security, the posting function's own rules and the approval threshold all
 * apply whatever this module believes.
 *
 * ## Nothing here writes a journal
 *
 * No function below constructs a debit or a credit. `record_transfer`,
 * `record_expense`, `record_other_income` and `submit_reconciliation` do,
 * from figures they read themselves, inside the transaction that writes the
 * document. An action that could supply the legs could post a transfer that
 * credited nothing, or an expense that debited income.
 *
 * ## Nothing here decides whether approval is needed
 *
 * The threshold lives in `finance_settings` and is read inside the posting
 * function. A caller that could decide would be a caller that could opt out.
 */

import { revalidatePath } from 'next/cache';

import { ROUTES } from '@/config/app';
import { requirePermission } from '@/lib/auth/context';
import { mapDatabaseError } from '@/lib/db-errors';
import { toPublicError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { checkActorRateLimit } from '@/lib/security/rate-limit';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { describeFieldErrors, parseSafely } from '@/lib/validation/validate';
import {
  approveExpenseSchema,
  approveTransferSchema,
  expenseDecisionSchema,
  incomeDecisionSchema,
  reconciliationDecisionSchema,
  recordExpenseSchema,
  recordIncomeSchema,
  capitalFundingReasonSchema,
  capitalFundingVerificationSchema,
  confirmReceiptsSchema,
  depositReasonSchema,
  depositReturnSchema,
  recordCapitalFundingSchema,
  recordDepositSchema,
  recordTransferSchema,
  rejectReconciliationSchema,
  verifyDepositSchema,
  submitReconciliationSchema,
  transferDecisionSchema,
} from '@/lib/validation/finance';
import {
  cashAccountKindRegistrationSchema,
  cashAccountKindRevisionSchema,
  lowBalanceThresholdSchema,
  paymentChannelRegistrationSchema,
  paymentChannelRevisionSchema,
  registryActivationSchema,
} from '@/lib/validation/payment-registry';
import type { ActionResult } from '@/lib/auth/actions';
import type { Permission } from '@/lib/permissions';
import type { RateLimitedAction } from '@/lib/security/rate-limit';

export interface FinanceActionResult extends ActionResult {
  /** The document the action created or acted on, for a redirect. */
  readonly recordId?: string;
}

const INVALID = 'Please check the highlighted fields.';

/** Every finance screen that could be showing a figure this action moved. */
function revalidateFinance(): void {
  revalidatePath(ROUTES.finance);
  revalidatePath(ROUTES.transfers);
  revalidatePath(ROUTES.expenses);
  revalidatePath(ROUTES.otherIncome);
  revalidatePath(ROUTES.reconciliation);
  revalidatePath(ROUTES.dashboard);
}

/**
 * The preamble every action shares: capability, then rate limit.
 *
 * Written once because four modules repeating it is four chances to leave
 * one of them out, and the one left out is the one that matters.
 */
async function authorize(
  permission: Permission,
  bucket: RateLimitedAction,
): Promise<{ ok: true } | { ok: false; message: string }> {
  let actor;
  try {
    actor = await requirePermission(permission);
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  const limit = await checkActorRateLimit(bucket, actor.profileId);
  if (!limit.allowed) return { ok: false, message: limit.message };

  return { ok: true };
}

// ---------------------------------------------------------------------------
// Transfers
// ---------------------------------------------------------------------------

export async function recordTransferAction(
  _previous: FinanceActionResult | undefined,
  formData: FormData,
): Promise<FinanceActionResult> {
  const allowed = await authorize('transfers:create', 'finance.transfer');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(recordTransferSchema, {
    fromAccountId: formData.get('fromAccountId'),
    toAccountId: formData.get('toAccountId'),
    amount: formData.get('amount'),
    transferDate: formData.get('transferDate'),
    description: formData.get('description'),
    externalReference: formData.get('externalReference'),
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

  const { data, error } = await supabase.rpc('record_transfer', {
    p_from_account_id: input.fromAccountId,
    p_to_account_id: input.toAccountId,
    p_amount: input.amount,
    p_transfer_date: input.transferDate,
    p_description: input.description,
    p_external_reference: input.externalReference ?? null,
  });

  if (error !== null) {
    logger.warn('A transfer could not be recorded.', { code: error.code });
    return { ok: false, message: mapDatabaseError(error).userMessage };
  }

  revalidateFinance();

  return {
    ok: true,
    // Deliberately non-committal about whether it posted: the threshold
    // decides, in the database, and the register says which happened.
    message: 'Transfer recorded.',
    recordId: typeof data === 'string' ? data : undefined,
  };
}

export async function approveTransferAction(
  _previous: FinanceActionResult | undefined,
  formData: FormData,
): Promise<FinanceActionResult> {
  const allowed = await authorize('transfers:approve', 'finance.transfer_decision');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(approveTransferSchema, {
    transferId: formData.get('transferId'),
  });

  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('approve_transfer', {
    p_transfer_id: parsed.data.transferId,
  });

  if (error !== null) {
    logger.warn('A transfer could not be approved.', { code: error.code });
    return { ok: false, message: mapDatabaseError(error).userMessage };
  }

  revalidateFinance();
  return { ok: true, message: 'Transfer approved and posted.' };
}

export async function rejectTransferAction(
  _previous: FinanceActionResult | undefined,
  formData: FormData,
): Promise<FinanceActionResult> {
  const allowed = await authorize('transfers:approve', 'finance.transfer_decision');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(transferDecisionSchema, {
    transferId: formData.get('transferId'),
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
  const { error } = await supabase.rpc('reject_transfer', {
    p_transfer_id: parsed.data.transferId,
    p_reason: parsed.data.reason,
  });

  if (error !== null) {
    logger.warn('A transfer could not be rejected.', { code: error.code });
    return { ok: false, message: mapDatabaseError(error).userMessage };
  }

  revalidateFinance();
  return { ok: true, message: 'Transfer rejected. Nothing was posted.' };
}

export async function reverseTransferAction(
  _previous: FinanceActionResult | undefined,
  formData: FormData,
): Promise<FinanceActionResult> {
  const allowed = await authorize('transfers:approve', 'finance.transfer_decision');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(transferDecisionSchema, {
    transferId: formData.get('transferId'),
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
  const { error } = await supabase.rpc('reverse_transfer', {
    p_transfer_id: parsed.data.transferId,
    p_reason: parsed.data.reason,
  });

  if (error !== null) {
    logger.warn('A transfer could not be reversed.', { code: error.code });
    return { ok: false, message: mapDatabaseError(error).userMessage };
  }

  revalidateFinance();
  return {
    ok: true,
    message:
      'Transfer reversed. The original posting stands, cancelled by a contra entry.',
  };
}

// ---------------------------------------------------------------------------
// Expenses
// ---------------------------------------------------------------------------

export async function recordExpenseAction(
  _previous: FinanceActionResult | undefined,
  formData: FormData,
): Promise<FinanceActionResult> {
  const allowed = await authorize('expenses:create', 'finance.expense');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(recordExpenseSchema, {
    expenseAccountId: formData.get('expenseAccountId'),
    paymentAccountId: formData.get('paymentAccountId'),
    amount: formData.get('amount'),
    expenseDate: formData.get('expenseDate'),
    description: formData.get('description'),
    payee: formData.get('payee'),
    externalReference: formData.get('externalReference'),
    receiptPath: formData.get('receiptPath'),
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

  const { data, error } = await supabase.rpc('record_expense', {
    p_expense_account_id: input.expenseAccountId,
    p_payment_account_id: input.paymentAccountId,
    p_amount: input.amount,
    p_expense_date: input.expenseDate,
    p_description: input.description,
    p_payee: input.payee ?? null,
    p_external_reference: input.externalReference ?? null,
    p_receipt_path: input.receiptPath ?? null,
  });

  if (error !== null) {
    logger.warn('An expense could not be recorded.', { code: error.code });
    return { ok: false, message: mapDatabaseError(error).userMessage };
  }

  revalidateFinance();

  return {
    ok: true,
    message: 'Expense recorded.',
    recordId: typeof data === 'string' ? data : undefined,
  };
}

export async function approveExpenseAction(
  _previous: FinanceActionResult | undefined,
  formData: FormData,
): Promise<FinanceActionResult> {
  const allowed = await authorize('expenses:approve', 'finance.expense_decision');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(approveExpenseSchema, {
    expenseId: formData.get('expenseId'),
  });

  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('approve_expense', {
    p_expense_id: parsed.data.expenseId,
  });

  if (error !== null) {
    logger.warn('An expense could not be approved.', { code: error.code });
    return { ok: false, message: mapDatabaseError(error).userMessage };
  }

  revalidateFinance();
  return { ok: true, message: 'Expense approved and posted.' };
}

export async function rejectExpenseAction(
  _previous: FinanceActionResult | undefined,
  formData: FormData,
): Promise<FinanceActionResult> {
  const allowed = await authorize('expenses:approve', 'finance.expense_decision');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(expenseDecisionSchema, {
    expenseId: formData.get('expenseId'),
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
  const { error } = await supabase.rpc('reject_expense', {
    p_expense_id: parsed.data.expenseId,
    p_reason: parsed.data.reason,
  });

  if (error !== null) {
    logger.warn('An expense could not be rejected.', { code: error.code });
    return { ok: false, message: mapDatabaseError(error).userMessage };
  }

  revalidateFinance();
  return { ok: true, message: 'Expense rejected. Nothing was posted.' };
}

export async function reverseExpenseAction(
  _previous: FinanceActionResult | undefined,
  formData: FormData,
): Promise<FinanceActionResult> {
  const allowed = await authorize('expenses:approve', 'finance.expense_decision');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(expenseDecisionSchema, {
    expenseId: formData.get('expenseId'),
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
  const { error } = await supabase.rpc('reverse_expense', {
    p_expense_id: parsed.data.expenseId,
    p_reason: parsed.data.reason,
  });

  if (error !== null) {
    logger.warn('An expense could not be reversed.', { code: error.code });
    return { ok: false, message: mapDatabaseError(error).userMessage };
  }

  revalidateFinance();
  return {
    ok: true,
    message:
      'Expense reversed. The original posting stands, cancelled by a contra entry.',
  };
}

// ---------------------------------------------------------------------------
// Other income
// ---------------------------------------------------------------------------

export async function recordIncomeAction(
  _previous: FinanceActionResult | undefined,
  formData: FormData,
): Promise<FinanceActionResult> {
  const allowed = await authorize('income:create', 'finance.income');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(recordIncomeSchema, {
    incomeAccountId: formData.get('incomeAccountId'),
    receivingAccountId: formData.get('receivingAccountId'),
    amount: formData.get('amount'),
    incomeDate: formData.get('incomeDate'),
    description: formData.get('description'),
    payer: formData.get('payer'),
    clientId: formData.get('clientId') === '' ? null : formData.get('clientId'),
    loanId: formData.get('loanId') === '' ? null : formData.get('loanId'),
    externalReference: formData.get('externalReference'),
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

  const { data, error } = await supabase.rpc('record_other_income', {
    p_income_account_id: input.incomeAccountId,
    p_receiving_account_id: input.receivingAccountId,
    p_amount: input.amount,
    p_income_date: input.incomeDate,
    p_description: input.description,
    p_payer: input.payer ?? null,
    p_client_id: input.clientId ?? null,
    p_loan_id: input.loanId ?? null,
    p_external_reference: input.externalReference ?? null,
  });

  if (error !== null) {
    logger.warn('Income could not be recorded.', { code: error.code });
    return { ok: false, message: mapDatabaseError(error).userMessage };
  }

  revalidateFinance();

  return {
    ok: true,
    message: 'Income recorded.',
    recordId: typeof data === 'string' ? data : undefined,
  };
}

export async function reverseIncomeAction(
  _previous: FinanceActionResult | undefined,
  formData: FormData,
): Promise<FinanceActionResult> {
  const allowed = await authorize('income:create', 'finance.income');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(incomeDecisionSchema, {
    incomeId: formData.get('incomeId'),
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
  const { error } = await supabase.rpc('reverse_other_income', {
    p_income_id: parsed.data.incomeId,
    p_reason: parsed.data.reason,
  });

  if (error !== null) {
    logger.warn('Income could not be reversed.', { code: error.code });
    return { ok: false, message: mapDatabaseError(error).userMessage };
  }

  revalidateFinance();
  return {
    ok: true,
    message: 'Income reversed. The original posting stands, cancelled by a contra entry.',
  };
}

// ---------------------------------------------------------------------------
// Reconciliation
// ---------------------------------------------------------------------------

export async function submitReconciliationAction(
  _previous: FinanceActionResult | undefined,
  formData: FormData,
): Promise<FinanceActionResult> {
  const allowed = await authorize('reconciliation:perform', 'finance.reconciliation');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(submitReconciliationSchema, {
    accountId: formData.get('accountId'),
    businessDate: formData.get('businessDate'),
    countedBalance: formData.get('countedBalance'),
    explanation: formData.get('explanation'),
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

  const { data, error } = await supabase.rpc('submit_reconciliation', {
    p_account_id: input.accountId,
    p_business_date: input.businessDate,
    p_counted_balance: input.countedBalance,
    p_explanation: input.explanation ?? null,
  });

  if (error !== null) {
    logger.warn('A reconciliation could not be recorded.', { code: error.code });
    return { ok: false, message: mapDatabaseError(error).userMessage };
  }

  revalidateFinance();

  return {
    ok: true,
    // What happened next depends on whether the count agreed, which the
    // register shows. Claiming either outcome here would be guessing.
    message: 'Count recorded.',
    recordId: typeof data === 'string' ? data : undefined,
  };
}

export async function approveReconciliationAction(
  _previous: FinanceActionResult | undefined,
  formData: FormData,
): Promise<FinanceActionResult> {
  const allowed = await authorize(
    'reconciliation:approve',
    'finance.reconciliation_decision',
  );
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(reconciliationDecisionSchema, {
    reconciliationId: formData.get('reconciliationId'),
    notes: formData.get('notes'),
  });

  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('approve_reconciliation', {
    p_reconciliation_id: parsed.data.reconciliationId,
    p_notes: parsed.data.notes ?? null,
  });

  if (error !== null) {
    logger.warn('A reconciliation could not be approved.', { code: error.code });
    return { ok: false, message: mapDatabaseError(error).userMessage };
  }

  revalidateFinance();
  return {
    ok: true,
    message: 'Difference written off to Cash Over and Short by an explicit journal.',
  };
}

export async function rejectReconciliationAction(
  _previous: FinanceActionResult | undefined,
  formData: FormData,
): Promise<FinanceActionResult> {
  const allowed = await authorize(
    'reconciliation:approve',
    'finance.reconciliation_decision',
  );
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(rejectReconciliationSchema, {
    reconciliationId: formData.get('reconciliationId'),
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
  const { error } = await supabase.rpc('reject_reconciliation', {
    p_reconciliation_id: parsed.data.reconciliationId,
    p_reason: parsed.data.reason,
  });

  if (error !== null) {
    logger.warn('A reconciliation could not be rejected.', { code: error.code });
    return { ok: false, message: mapDatabaseError(error).userMessage };
  }

  revalidateFinance();
  return {
    ok: true,
    message: 'Rejected. The difference is still outstanding and the ledger is unchanged.',
  };
}

// ---------------------------------------------------------------------------
// Decision A — confirming cash received, and banking it
//
// Nothing below decides whether money is available. `confirm_cash_receipt`,
// `record_bank_deposit`, `verify_bank_deposit` and the rest read the balances
// and apply the rules themselves, inside the transaction that writes the
// document, under the account locks. An action that could pass an amount or
// an account the database did not check would be an action that could pay out
// money the business does not hold — which is the whole thing this module was
// added to prevent.
//
// Nor does anything below decide *who* may confirm. The refusal of a person
// confirming their own receipt is a CHECK constraint and a function raise, in
// that order; the capability check here only decides whether the screen
// should have offered the button.
// ---------------------------------------------------------------------------

export async function confirmCashReceiptsAction(
  _previous: FinanceActionResult | undefined,
  formData: FormData,
): Promise<FinanceActionResult> {
  const allowed = await authorize('receipts:confirm', 'finance.receipt_confirmation');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(confirmReceiptsSchema, {
    confirmationIds: formData.getAll('confirmationIds'),
    note: formData.get('note'),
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

  const { data, error } = await supabase.rpc('confirm_cash_receipts', {
    p_confirmation_ids: input.confirmationIds,
    p_note: input.note ?? null,
  });

  if (error !== null) {
    logger.warn('Receipts could not be confirmed.', { code: error.code });
    return { ok: false, message: mapDatabaseError(error).userMessage };
  }

  // The batch answers per receipt, because a drawer may hold one the
  // confirmer recorded themselves. Saying "12 confirmed" when one was refused
  // would be the kind of quiet half-success this module exists to avoid.
  const rows = Array.isArray(data) ? data : [];
  const confirmed = rows.filter((r) => r.outcome === 'confirmed').length;
  const refused = rows.length - confirmed;

  revalidateFinance();
  revalidatePath(ROUTES.receipts);

  if (refused > 0) {
    const first = rows.find((r) => r.outcome === 'refused')?.detail ?? '';
    return {
      ok: confirmed > 0,
      message:
        `${String(confirmed)} confirmed, ${String(refused)} refused. ` +
        (first === '' ? 'Somebody else must confirm those.' : first),
    };
  }

  return {
    ok: true,
    message:
      confirmed === 1
        ? 'Receipt confirmed. The money is now available.'
        : `${String(confirmed)} receipts confirmed. The money is now available.`,
  };
}

export async function recordBankDepositAction(
  _previous: FinanceActionResult | undefined,
  formData: FormData,
): Promise<FinanceActionResult> {
  const allowed = await authorize('deposits:create', 'finance.deposit');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(recordDepositSchema, {
    fromAccountId: formData.get('fromAccountId'),
    bankAccountId: formData.get('bankAccountId'),
    amount: formData.get('amount'),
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

  const { data, error } = await supabase.rpc('record_bank_deposit', {
    p_from_account_id: input.fromAccountId,
    p_bank_account_id: input.bankAccountId,
    p_amount: input.amount,
    p_description: input.description ?? null,
    p_idempotency_key: input.idempotencyKey,
  });

  if (error !== null) {
    logger.warn('A bank deposit could not be recorded.', { code: error.code });
    return { ok: false, message: mapDatabaseError(error).userMessage };
  }

  revalidateFinance();
  revalidatePath(ROUTES.deposits);

  return {
    ok: true,
    recordId: typeof data === 'string' ? data : undefined,
    // Said plainly, because a cashier who believes the bank already has it
    // will reconcile against the wrong figure.
    message: 'Deposit recorded. The money is in transit and cannot be spent yet.',
  };
}

export async function verifyBankDepositAction(
  _previous: FinanceActionResult | undefined,
  formData: FormData,
): Promise<FinanceActionResult> {
  const allowed = await authorize('deposits:verify', 'finance.deposit_decision');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(verifyDepositSchema, {
    depositId: formData.get('depositId'),
    bankReference: formData.get('bankReference'),
    bankValueDate: formData.get('bankValueDate'),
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

  const { error } = await supabase.rpc('verify_bank_deposit', {
    p_deposit_id: input.depositId,
    p_bank_reference: input.bankReference,
    p_bank_value_date: input.bankValueDate,
    p_deposit_slip_path: null,
    p_notes: input.notes ?? null,
  });

  if (error !== null) {
    logger.warn('A bank clearance could not be verified.', { code: error.code });
    return { ok: false, message: mapDatabaseError(error).userMessage };
  }

  revalidateFinance();
  revalidatePath(ROUTES.deposits);

  return { ok: true, message: 'Clearance verified. The money is now in the bank.' };
}

export async function openDepositInvestigationAction(
  _previous: FinanceActionResult | undefined,
  formData: FormData,
): Promise<FinanceActionResult> {
  const allowed = await authorize('deposits:verify', 'finance.deposit_decision');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(depositReasonSchema, {
    depositId: formData.get('depositId'),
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
  const { error } = await supabase.rpc('open_deposit_investigation', {
    p_deposit_id: parsed.data.depositId,
    p_reason: parsed.data.reason,
  });

  if (error !== null) {
    logger.warn('A deposit investigation could not be opened.', { code: error.code });
    return { ok: false, message: mapDatabaseError(error).userMessage };
  }

  revalidateFinance();
  revalidatePath(ROUTES.deposits);

  return {
    ok: true,
    // No journal was posted and the money has not moved. Saying so is the
    // difference between an investigation and a pretended recovery.
    message: 'Investigation opened. The money stays in transit until it is found.',
  };
}

export async function confirmCashReturnAction(
  _previous: FinanceActionResult | undefined,
  formData: FormData,
): Promise<FinanceActionResult> {
  const allowed = await authorize('deposits:verify', 'finance.deposit_decision');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(depositReturnSchema, {
    depositId: formData.get('depositId'),
    evidenceNote: formData.get('evidenceNote'),
  });

  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('confirm_physical_cash_return', {
    p_deposit_id: parsed.data.depositId,
    p_evidence_note: parsed.data.evidenceNote,
  });

  if (error !== null) {
    logger.warn('A physical cash return could not be confirmed.', { code: error.code });
    return { ok: false, message: mapDatabaseError(error).userMessage };
  }

  revalidateFinance();
  revalidatePath(ROUTES.deposits);

  return { ok: true, message: 'Return confirmed. The cash is back in the till.' };
}

export async function reverseBankClearanceAction(
  _previous: FinanceActionResult | undefined,
  formData: FormData,
): Promise<FinanceActionResult> {
  const allowed = await authorize('deposits:reverse', 'finance.deposit_decision');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(depositReasonSchema, {
    depositId: formData.get('depositId'),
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
  const { error } = await supabase.rpc('reverse_bank_clearance', {
    p_deposit_id: parsed.data.depositId,
    p_reason: parsed.data.reason,
  });

  if (error !== null) {
    logger.warn('A bank clearance could not be reversed.', { code: error.code });
    return { ok: false, message: mapDatabaseError(error).userMessage };
  }

  revalidateFinance();
  revalidatePath(ROUTES.deposits);

  return { ok: true, message: 'Clearance reversed. The money is back in transit.' };
}

// ---------------------------------------------------------------------------
// Operational task 3 — capital introduced into the business
//
// Recording posts nothing. `verify_capital_funding()` writes the journal, and
// the database refuses the officer who recorded it with SQLSTATE SD001 —
// which `mapDatabaseError` renders as "A different authorized officer must
// complete this action" — but only while another active officer holds the
// capability. Where the actor is the only holder, the same call succeeds and
// the row records that the check was completed alone. Nothing here decides
// either way: it depends on who recorded the row and on who else exists,
// neither of which this module knows.
// ---------------------------------------------------------------------------

export async function recordCapitalFundingAction(
  _previous: FinanceActionResult | undefined,
  formData: FormData,
): Promise<FinanceActionResult> {
  const allowed = await authorize('capital:record', 'finance.deposit');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(recordCapitalFundingSchema, {
    fundingKind: formData.get('fundingKind'),
    amount: formData.get('amount'),
    destinationAccountId: formData.get('destinationAccountId'),
    capitalAccountId: formData.get('capitalAccountId'),
    funderName: formData.get('funderName'),
    fundedOn: formData.get('fundedOn'),
    evidenceKind: formData.get('evidenceKind'),
    evidenceReference: formData.get('evidenceReference'),
    interestRateBps: formData.get('interestRateBps') ?? null,
    repaymentDueOn: formData.get('repaymentDueOn') ?? null,
    description: formData.get('description') ?? null,
    idempotencyKey: formData.get('idempotencyKey'),
  });

  if (!parsed.success) {
    return {
      ok: false,
      // Named outright rather than "check the highlighted fields". The one
      // rule this form can break invisibly — borrowing terms on an equity
      // contribution — belongs to a control the equity form never renders,
      // so there would be nothing highlighted to check.
      message: describeFieldErrors(parsed.error.fieldErrors, INVALID),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc('record_capital_funding', {
    p_funding_kind: input.fundingKind,
    p_amount: input.amount,
    p_destination_account_id: input.destinationAccountId,
    p_capital_account_id: input.capitalAccountId,
    p_funder_name: input.funderName,
    p_funded_on: input.fundedOn,
    p_evidence_kind: input.evidenceKind,
    // Empty string rather than null, so the twelve-parameter signature of
    // `record_capital_funding()` is unchanged and nothing in the generated
    // database types has to move. The function reads it through
    // `nullif(btrim(coalesce(...)), '')`, so a blank arrives as null and a
    // voucher number is issued. Phase 5, Decision A.
    p_evidence_reference: input.evidenceReference ?? '',
    p_idempotency_key: input.idempotencyKey,
    p_interest_rate_bps: input.interestRateBps ?? null,
    p_repayment_due_on: input.repaymentDueOn ?? null,
    p_description: input.description ?? null,
  });

  if (error !== null) {
    logger.warn('A capital funding could not be recorded.', { code: error.code });
    return { ok: false, message: mapDatabaseError(error).userMessage };
  }

  revalidateFinance();
  revalidatePath(ROUTES.capital);

  const recordId = typeof data === 'string' ? data : undefined;

  // Phase 5, Decision A. When POLYTOS issued the voucher number, the operator
  // has to write that number on the paper voucher before it leaves their
  // desk, so the number is read back and said in the confirmation rather than
  // left for them to find in the register. Only on that one path, and a
  // failure to read it is not a failure to record: the funding is already
  // written, and the register shows the number either way.
  let issuedVoucher: string | null = null;
  if (
    input.evidenceKind === 'internal_voucher' &&
    (input.evidenceReference ?? '').trim() === '' &&
    recordId !== undefined
  ) {
    const { data: row, error: readError } = await supabase
      .from('capital_funding_register')
      .select('evidence_reference')
      .eq('funding_id', recordId)
      .maybeSingle();

    if (readError !== null) {
      logger.warn('A capital voucher was issued but could not be read back.', {
        code: readError.code,
      });
    } else if (typeof row?.evidence_reference === 'string') {
      issuedVoucher = row.evidence_reference;
    }
  }

  return {
    ok: true,
    recordId,
    // Said plainly: an Owner who believes the balance sheet already carries
    // this will reconcile against a figure that is not there.
    //
    // Who does the checking is deliberately not named here. This module
    // cannot tell whether the operator is the only holder of `capital:verify`
    // — the register below can, and says so on the row — and a message that
    // asserted "somebody other than you" told the client's one-Owner business
    // to go and find an Owner it does not have.
    message:
      issuedVoucher === null
        ? 'Capital recorded. Nothing has posted yet: confirm it against the evidence on its row below, and that is what writes the journal entry.'
        : `Capital recorded as voucher ${issuedVoucher}. Write that number on the voucher and file it. Nothing has posted yet: confirm it against the voucher on its row below, and that is what writes the journal entry.`,
  };
}

export async function verifyCapitalFundingAction(
  _previous: FinanceActionResult | undefined,
  formData: FormData,
): Promise<FinanceActionResult> {
  const allowed = await authorize('capital:verify', 'finance.deposit');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(capitalFundingVerificationSchema, {
    fundingId: formData.get('fundingId'),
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

  const { error } = await supabase.rpc('verify_capital_funding', {
    p_funding_id: input.fundingId,
    p_note: input.note ?? null,
  });

  if (error !== null) {
    logger.warn('A capital funding could not be verified.', { code: error.code });
    return { ok: false, message: mapDatabaseError(error).userMessage };
  }

  revalidateFinance();
  revalidatePath(ROUTES.capital);
  revalidatePath(ROUTES.ledger);

  return {
    ok: true,
    message:
      'Capital verified and posted. The ledger, the account the money landed in and the funds available to lend have all moved. The entry is dated today; the evidence date is kept beside it.',
  };
}

export async function rejectCapitalFundingAction(
  _previous: FinanceActionResult | undefined,
  formData: FormData,
): Promise<FinanceActionResult> {
  const allowed = await authorize('capital:verify', 'finance.deposit');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(capitalFundingReasonSchema, {
    fundingId: formData.get('fundingId'),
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

  const { error } = await supabase.rpc('reject_capital_funding', {
    p_funding_id: input.fundingId,
    p_reason: input.reason,
  });

  if (error !== null) {
    logger.warn('A capital funding could not be rejected.', { code: error.code });
    return { ok: false, message: mapDatabaseError(error).userMessage };
  }

  revalidateFinance();
  revalidatePath(ROUTES.capital);

  return {
    ok: true,
    message: 'Capital funding rejected. Nothing posted, and it cannot be revived.',
  };
}

export async function reverseCapitalFundingAction(
  _previous: FinanceActionResult | undefined,
  formData: FormData,
): Promise<FinanceActionResult> {
  const allowed = await authorize('capital:reverse', 'finance.deposit');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(capitalFundingReasonSchema, {
    fundingId: formData.get('fundingId'),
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

  const { error } = await supabase.rpc('reverse_capital_funding', {
    p_funding_id: input.fundingId,
    p_reason: input.reason,
  });

  if (error !== null) {
    logger.warn('A capital funding could not be reversed.', { code: error.code });
    return { ok: false, message: mapDatabaseError(error).userMessage };
  }

  revalidateFinance();
  revalidatePath(ROUTES.capital);
  revalidatePath(ROUTES.ledger);

  return { ok: true, message: 'Capital funding reversed by contra entry.' };
}

// ---------------------------------------------------------------------------
// The payment registries (Phase 7, F17)
//
// Seven actions over the two registers and the per-kind floors. Every one of
// them holds `finance:settings` — the same capability the seven database
// functions require, so the screen and the database refuse the same people —
// and every one carries a reason, because the row it writes is also the audit
// entry that explains it.
//
// Nothing here maps a ledger account. §5: "Do not allow arbitrary journal
// formulas or unrestricted account mappings that could corrupt the ledger."
// A cash kind carries a four-digit prefix in the chart's asset block and
// `ensure_branch_cash_account()` mints the account; a channel carries a cash
// kind. There is no field on any of these forms that could aim money
// somewhere of the sender's choosing.
// ---------------------------------------------------------------------------

/** The screens a registry change makes stale. */
function revalidateRegistries(): void {
  for (const route of [
    ROUTES.paymentRegistries,
    ROUTES.settings,
    ROUTES.finance,
    // Every screen that offers a payment-method dropdown or shows a cash
    // position reads the register, so each is stale the moment a channel is
    // registered, renamed or retired.
    ROUTES.payments,
    ROUTES.collectionSummary,
    ROUTES.transfers,
    ROUTES.reconciliation,
    ROUTES.dashboard,
  ]) {
    revalidatePath(route);
  }
}

/**
 * The shared tail for a registry write.
 *
 * Separate from the finance one above because of `P0001`. Every refusal these
 * seven functions raise is a sentence written for the Owner at the settings
 * screen, naming the configured codes or the control that owns the figure:
 *
 *   "cash_at_hand's floor is set on the finance settings form, which writes
 *    finance_settings.low_balance_cash_at_hand. Set it there; this register
 *    mirrors it."
 *
 * `mapDatabaseError` would turn that into "That action is not permitted on
 * this record", which tells the Owner they lack a capability when what
 * actually happened is that they used the second of two forms. They would
 * ask for a permission they already hold, and the floor would stay unset.
 * Everything else still goes through the mapper, so a unique violation or an
 * RLS denial never reaches a user in the database's words.
 */
function settleRegistry(
  error: { code?: string; message: string } | null,
  what: string,
  success: string,
  recordId?: unknown,
): FinanceActionResult {
  if (error !== null) {
    logger.warn(`${what} was refused.`, { code: error.code });
    if (error.code === 'P0001' && error.message.trim() !== '') {
      return { ok: false, message: error.message };
    }
    return { ok: false, message: mapDatabaseError(error).userMessage };
  }

  revalidateRegistries();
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
 * turn every field the Owner did not touch into `false` — silently telling a
 * channel it no longer needs a transaction reference because the form that
 * renamed it had an unticked box on it. The selects therefore send `'true'`,
 * `'false'` or `''`, and only the first two are an answer.
 */
function registryTriState(value: FormDataEntryValue | null): boolean | null {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return null;
}

/** A checkbox: ticked or not. Presence, not a parsed string. */
function ticked(formData: FormData, name: string): boolean {
  return formData.get(name) !== null;
}

/**
 * One box of a group, by its value.
 *
 * Three independent booleans arrive as one checkbox group sharing a name,
 * because that is the control the shared register form renders. `getAll`
 * because a repeated name is a list, and a filter rather than `String(...)`
 * because a FormData entry can be a File — which would stringify to
 * "[object File]" and quietly count as a different box.
 */
function tickedIn(formData: FormData, group: string, value: string): boolean {
  return formData
    .getAll(group)
    .filter((entry): entry is string => typeof entry === 'string')
    .includes(value);
}

function invalid(
  fieldErrors: Readonly<Record<string, readonly string[]>>,
): FinanceActionResult {
  return {
    ok: false,
    message: describeFieldErrors(fieldErrors, INVALID),
    fieldErrors,
  };
}

export async function registerCashAccountKindAction(
  _previous: FinanceActionResult | undefined,
  formData: FormData,
): Promise<FinanceActionResult> {
  const allowed = await authorize('finance:settings', 'settings.update');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(cashAccountKindRegistrationSchema, {
    code: formData.get('code'),
    name: formData.get('name'),
    description: formData.get('description'),
    accountCodePrefix: formData.get('accountCodePrefix'),
    branchProvisioned: tickedIn(formData, 'kindRules', 'branchProvisioned'),
    singleAccountPerBranch: tickedIn(formData, 'kindRules', 'singleAccountPerBranch'),
    confirmsReceipts: tickedIn(formData, 'kindRules', 'confirmsReceipts'),
    reason: formData.get('reason'),
  });
  if (!parsed.success) return invalid(parsed.error.fieldErrors);

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('register_cash_account_kind', {
    p_code: input.code,
    p_name: input.name,
    p_description: input.description ?? null,
    p_account_code_prefix: input.accountCodePrefix,
    p_branch_provisioned: input.branchProvisioned,
    p_single_account_per_branch: input.singleAccountPerBranch,
    p_confirms_receipts: input.confirmsReceipts,
    p_reason: input.reason,
  });

  return settleRegistry(
    error,
    'Registering a cash account kind',
    'Cash kind registered. A payment channel can now settle into it, and the cash position reports it as soon as an account carries a balance.',
    data,
  );
}

export async function reviseCashAccountKindAction(
  _previous: FinanceActionResult | undefined,
  formData: FormData,
): Promise<FinanceActionResult> {
  const allowed = await authorize('finance:settings', 'settings.update');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(cashAccountKindRevisionSchema, {
    code: formData.get('code'),
    name: formData.get('name'),
    description: formData.get('description'),
    confirmsReceipts: registryTriState(formData.get('confirmsReceipts')),
    reason: formData.get('reason'),
  });
  if (!parsed.success) return invalid(parsed.error.fieldErrors);

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('revise_cash_account_kind', {
    p_code: input.code,
    p_name: input.name ?? null,
    p_description: input.description ?? null,
    p_confirms_receipts: input.confirmsReceipts ?? null,
    p_reason: input.reason,
  });

  return settleRegistry(
    error,
    'Revising a cash account kind',
    'Cash kind revised. Every account, balance and journal entry already recorded under it is unchanged — only what the screens call it, and what it admits next.',
  );
}

export async function setCashAccountKindActiveAction(
  _previous: FinanceActionResult | undefined,
  formData: FormData,
): Promise<FinanceActionResult> {
  const allowed = await authorize('finance:settings', 'settings.update');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(registryActivationSchema, {
    code: formData.get('code'),
    isActive: formData.get('isActive') === 'true',
    reason: formData.get('reason'),
  });
  if (!parsed.success) return invalid(parsed.error.fieldErrors);

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('set_cash_account_kind_active', {
    p_code: input.code,
    p_active: input.isActive,
    p_reason: input.reason,
  });

  return settleRegistry(
    error,
    'Changing a cash account kind’s status',
    input.isActive
      ? 'Cash kind reinstated. Accounts may be opened under it again.'
      : 'Cash kind retired. No new account may be opened under it, and every balance already held under it keeps reporting — a retired kind stays on the cash position and in historical reports.',
  );
}

export async function registerPaymentChannelAction(
  _previous: FinanceActionResult | undefined,
  formData: FormData,
): Promise<FinanceActionResult> {
  const allowed = await authorize('finance:settings', 'settings.update');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(paymentChannelRegistrationSchema, {
    code: formData.get('code'),
    name: formData.get('name'),
    description: formData.get('description'),
    cashKind: formData.get('cashKind'),
    requiresExternalReference: ticked(formData, 'requiresExternalReference'),
    reason: formData.get('reason'),
  });
  if (!parsed.success) return invalid(parsed.error.fieldErrors);

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('register_payment_channel', {
    p_code: input.code,
    p_name: input.name,
    p_description: input.description ?? null,
    p_cash_kind: input.cashKind,
    p_requires_external_reference: input.requiresExternalReference,
    p_reason: input.reason,
  });

  return settleRegistry(
    error,
    'Registering a payment channel',
    'Payment channel registered. It appears on every payment form at once — no deployment, and no migration.',
    data,
  );
}

export async function revisePaymentChannelAction(
  _previous: FinanceActionResult | undefined,
  formData: FormData,
): Promise<FinanceActionResult> {
  const allowed = await authorize('finance:settings', 'settings.update');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(paymentChannelRevisionSchema, {
    code: formData.get('code'),
    name: formData.get('name'),
    description: formData.get('description'),
    cashKind: formData.get('cashKind'),
    requiresExternalReference: registryTriState(
      formData.get('requiresExternalReference'),
    ),
    reason: formData.get('reason'),
  });
  if (!parsed.success) return invalid(parsed.error.fieldErrors);

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('revise_payment_channel', {
    p_code: input.code,
    p_name: input.name ?? null,
    p_description: input.description ?? null,
    p_cash_kind: input.cashKind ?? null,
    p_requires_external_reference: input.requiresExternalReference ?? null,
    p_reason: input.reason,
  });

  return settleRegistry(
    error,
    'Revising a payment channel',
    'Payment channel revised. Where it settles *next* has changed; where every payment already taken settled has not, and both mappings are in the register’s history.',
  );
}

export async function setPaymentChannelActiveAction(
  _previous: FinanceActionResult | undefined,
  formData: FormData,
): Promise<FinanceActionResult> {
  const allowed = await authorize('finance:settings', 'settings.update');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(registryActivationSchema, {
    code: formData.get('code'),
    isActive: formData.get('isActive') === 'true',
    reason: formData.get('reason'),
  });
  if (!parsed.success) return invalid(parsed.error.fieldErrors);

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('set_payment_channel_active', {
    p_code: input.code,
    p_active: input.isActive,
    p_reason: input.reason,
  });

  return settleRegistry(
    error,
    'Changing a payment channel’s status',
    input.isActive
      ? 'Payment channel reinstated. It is offered on the payment forms again.'
      : 'Payment channel retired. It is offered on no form from now on, and every payment already taken through it keeps its method, its receipt and its place in the reports.',
  );
}

export async function setLowBalanceThresholdAction(
  _previous: FinanceActionResult | undefined,
  formData: FormData,
): Promise<FinanceActionResult> {
  const allowed = await authorize('finance:settings', 'settings.update');
  if (!allowed.ok) return { ok: false, message: allowed.message };

  const parsed = parseSafely(lowBalanceThresholdSchema, {
    cashKind: formData.get('cashKind'),
    accountId: formData.get('accountId'),
    threshold: formData.get('threshold'),
    note: formData.get('note'),
    reason: formData.get('reason'),
  });
  if (!parsed.success) return invalid(parsed.error.fieldErrors);

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  // QA-D2. Null is every account of the kind; an id is that one account's
  // own floor, which wins over its kind's wherever it is set. The form asks
  // for the kind either way, because the floor is filed against the kind and
  // the function refuses an account that is not of it — a mismatch is a
  // mistake worth a sentence, not a silently reinterpreted instruction.
  const accountId = input.accountId ?? null;
  const { error } = await supabase.rpc('set_low_balance_threshold', {
    p_cash_kind: input.cashKind,
    p_account_id: accountId,
    p_threshold: input.threshold,
    p_note: input.note ?? null,
    p_reason: input.reason,
  });

  return settleRegistry(
    error,
    'Setting a low-balance floor',
    input.threshold === null
      ? accountId === null
        ? 'Floor removed. Nothing warns on this kind now — which is the right answer only where somebody is watching it another way.'
        : 'That account’s own floor is removed. It is watched against its kind’s floor again, if its kind has one.'
      : accountId === null
        ? 'Floor set. An account of this kind that falls below it is flagged on the cash position, in amber and in words.'
        : 'Floor set for that account alone. It is watched against this figure rather than its kind’s, and no other account changed.',
  );
}

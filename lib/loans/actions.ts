'use server';

/**
 * The loan lifecycle, as trusted server-side operations.
 *
 * Every function performs the five checks in order: a session exists, the
 * account is active (`current_profile_id()` resolves only active profiles),
 * the capability is held, the input validates, and the target is authorised —
 * the last by running as the caller, so Row Level Security and the state
 * machine decide.
 *
 * ## Nothing here computes money
 *
 * No function in this module calculates interest, a total, or a breakdown.
 * The database does, in `approve_loan`. These actions pass identifiers and
 * read results back.
 *
 * That is the whole reason the approval function takes only a loan id. An
 * approver who could supply the figures could approve a loan at zero
 * interest, and `loans:approve` is held by the Manager — so the figures are
 * not the caller's to supply.
 *
 * ## Double submission
 *
 * Every lifecycle operation is idempotent by *state* rather than by a token.
 * `approve_loan` locks the row and refuses a loan that is not awaiting
 * approval; `disburse_loan` refuses one that is not approved; `cancel_loan`
 * refuses one already cancelled. So a double tap produces a clear "this loan
 * is already approved" rather than two approvals or two audit events. A
 * nonce-based guard would add a table and a cleanup job to achieve what the
 * state machine already gives for free.
 */

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { ROUTES } from '@/config/app';
import { requireAnyPermission, requirePermission } from '@/lib/auth/context';
import { mapDatabaseError } from '@/lib/db-errors';
import { toPublicError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { refuseMissingSupportingDocument } from '@/lib/loans/supporting-documents';
import { checkActorRateLimit } from '@/lib/security/rate-limit';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import {
  approveLoanSchema,
  approveLoanTotalVarianceSchema,
  cancelLoanSchema,
  createLoanSchema,
  disburseLoanSchema,
  returnLoanSchema,
  submitLoanSchema,
  updateLoanDraftSchema,
} from '@/lib/validation/loan';
import { rejectLoanSchema } from '@/lib/validation/loan-application';
import { describeFieldErrors, parseSafely } from '@/lib/validation/validate';
import type { ActionResult } from '@/lib/auth/actions';

export interface LoanActionResult extends ActionResult {
  readonly loanId?: string;
}

/**
 * The product's rate band, checked before a draft is saved.
 *
 * ## Why this exists
 *
 * `approve_loan` has always refused a proposal outside the product's band,
 * and that refusal is still the one that counts. But it arrives at approval,
 * phrased in basis points — an Owner in production typed `15` into a field
 * that wanted basis points, saved a draft nothing objected to, and met
 * "A rate of 15 bp is outside what Individual Loans permits (1200 to 1800
 * bp)" at the moment the application was supposed to be decided. The draft
 * was cancelled rather than corrected.
 *
 * So the band is now checked where the rate is typed, in the unit it is typed
 * in, and the refusal says what to do. Same shape as the amount and term
 * checks above it: told immediately, and told again by the database.
 *
 * Returns the refusal to send back, or `null` when the proposal is acceptable
 * (including when there is no proposal — a blank field means the product's own
 * rate, which is always permitted).
 */
async function refuseUnpermittedRate(
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
  loanProductId: string,
  proposedInterestRateBps: number | null,
): Promise<ActionResult | null> {
  if (proposedInterestRateBps === null) return null;

  const { data: product, error } = await supabase
    .from('loan_product_catalogue')
    .select(
      'name, default_interest_rate_bps, min_interest_rate_bps, max_interest_rate_bps, interest_override_allowed',
    )
    .eq('product_id', loanProductId)
    .maybeSingle();

  // Unreadable or unknown: say nothing here and let the insert's own foreign
  // key and `approve_loan` speak. A rate check must not become a second way
  // for a draft to fail to save.
  if (error !== null || product === null) return null;

  const standard = Number(product.default_interest_rate_bps);
  const lowest = Number(product.min_interest_rate_bps);
  const highest = Number(product.max_interest_rate_bps);
  const name = String(product.name);

  if (proposedInterestRateBps === standard) return null;

  if (product.interest_override_allowed !== true) {
    return {
      ok: false,
      message: `${name} is written at one rate, ${percent(standard)}% a month. Leave the proposed rate blank.`,
      fieldErrors: { proposedInterestRateBps: ['This product has a single rate.'] },
    };
  }

  if (proposedInterestRateBps < lowest || proposedInterestRateBps > highest) {
    return {
      ok: false,
      message: `${name} is written between ${percent(lowest)}% and ${percent(highest)}% a month. ${percent(proposedInterestRateBps)}% is outside that, so this rate would be refused at approval.`,
      fieldErrors: {
        proposedInterestRateBps: [
          `Enter a monthly rate from ${percent(lowest)}% to ${percent(highest)}%.`,
        ],
      },
    };
  }

  return null;
}

/**
 * The one database refusal that speaks in basis points, said in per cent.
 *
 * `approve_loan` raises "A rate of 15 bp is outside what Individual Loans
 * permits (1200 to 1800 bp)." Every other sentence the lifecycle functions
 * raise is already in the words a lender uses, and this one is the sentence an
 * Owner actually met in production — on a draft whose rate had been typed into
 * a field that asked for basis points.
 *
 * Both halves of that are fixed where they belong: the field asks in per cent,
 * and the action refuses an out-of-band rate before the draft is saved. This
 * covers the remaining case — a draft written before either change, or by some
 * other route — so that the refusal is readable wherever it comes from.
 *
 * Anything that does not match is returned untouched.
 */
function inPerCent(message: string): string {
  const match =
    /^A rate of (\d+) bp is outside what (.+) permits \((\d+) to (\d+) bp\)\.$/.exec(
      message,
    );

  if (match === null) return message;

  const [, proposed, product, lowest, highest] = match;

  return (
    `${String(product)} is written between ${percent(Number(lowest))}% and ` +
    `${percent(Number(highest))}% a month. This application proposes ` +
    `${percent(Number(proposed))}%, which is outside that. Edit the ` +
    `application and enter a monthly rate inside the band.`
  );
}

/** Basis points as a percentage, for a message a person reads. */
function percent(bps: number): string {
  return String(Math.round(bps) / 100);
}

/**
 * Start a loan draft.
 *
 * The draft carries the *shape* of the proposed loan — client, amount, term,
 * rhythm, intended date — and no price. The rate, the method and the totals
 * are set at approval from the settings in force then, which is why the
 * insert below writes placeholder policy values that approval overwrites.
 *
 * Those placeholders are the current settings, read server-side. They are not
 * trusted as the agreed terms; they exist because the columns are NOT NULL and
 * a draft has to be savable. Approval replaces every one of them.
 */
export async function createLoanAction(
  _previous: LoanActionResult | undefined,
  formData: FormData,
): Promise<LoanActionResult> {
  try {
    await requirePermission('loans:create');
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  const parsed = parseSafely(createLoanSchema, {
    clientId: formData.get('clientId'),
    loanProductId: formData.get('loanProductId'),
    principalAmount: formData.get('principalAmount'),
    loanTermMonths: formData.get('loanTermMonths'),
    repaymentFrequency: formData.get('repaymentFrequency'),
    proposedInterestRateBps: formData.get('proposedInterestRateBps'),
    proposedDisbursementDate: formData.get('proposedDisbursementDate'),
    agreedTotalRepayment: formData.get('agreedTotalRepayment'),
    notes: formData.get('notes'),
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

  // Read authoritatively, server-side. Never from the submitted form.
  const { data: settings, error: settingsError } = await supabase
    .from('business_settings')
    .select(
      'default_monthly_interest_rate_bps, default_interest_method, min_loan_amount, max_loan_amount, grace_period_days, penalty_rate_bps, min_loan_term_months, max_loan_term_months, multi_month_min_amount',
    )
    .eq('id', 1)
    .maybeSingle();

  if (settingsError !== null || settings === null) {
    logger.error('Business settings are unavailable; cannot start a loan.', {
      code: settingsError?.code,
    });
    return {
      ok: false,
      message: 'Lending settings could not be read. Contact your administrator.',
    };
  }

  // Checked here so the person entering the loan is told immediately, rather
  // than discovering it at approval. The database checks all of this again at
  // approval, which is the check that counts — settings may change in between.
  if (input.principalAmount < settings.min_loan_amount) {
    return {
      ok: false,
      message: `The minimum loan is UGX ${settings.min_loan_amount.toLocaleString('en-UG')}.`,
      fieldErrors: { principalAmount: ['Below the current minimum.'] },
    };
  }

  if (
    settings.max_loan_amount !== null &&
    input.principalAmount > settings.max_loan_amount
  ) {
    return {
      ok: false,
      message: `The maximum loan is UGX ${settings.max_loan_amount.toLocaleString('en-UG')}.`,
      fieldErrors: { principalAmount: ['Above the current maximum.'] },
    };
  }

  if (
    input.loanTermMonths > 1 &&
    input.principalAmount < settings.multi_month_min_amount
  ) {
    return {
      ok: false,
      message: `A loan of more than one month requires at least UGX ${settings.multi_month_min_amount.toLocaleString('en-UG')}.`,
      fieldErrors: { loanTermMonths: ['Not available at this amount.'] },
    };
  }

  if (
    input.loanTermMonths < settings.min_loan_term_months ||
    input.loanTermMonths > settings.max_loan_term_months
  ) {
    return {
      ok: false,
      message: `Loan periods currently run from ${String(settings.min_loan_term_months)} to ${String(settings.max_loan_term_months)} months.`,
      fieldErrors: { loanTermMonths: ['Not a permitted period.'] },
    };
  }

  const rateRefusal = await refuseUnpermittedRate(
    supabase,
    input.loanProductId,
    input.proposedInterestRateBps,
  );
  if (rateRefusal !== null) return rateRefusal;

  // `loan_number` is absent: the trigger mints it and refuses a supplied
  // value. So is `status`, which defaults to draft — and the insert policy
  // would refuse anything else.
  const { data: created, error: insertError } = await supabase
    .from('loans')
    .insert({
      client_id: input.clientId,
      loan_product_id: input.loanProductId,
      principal_amount: input.principalAmount,
      loan_term_months: input.loanTermMonths,
      repayment_frequency: input.repaymentFrequency,
      proposed_interest_rate_bps: input.proposedInterestRateBps,
      proposed_disbursement_date: input.proposedDisbursementDate,
      // Null where nothing separate was agreed, which is most loans. Where it
      // is given, `approve_loan` decides whether the business may honour it:
      // within the tolerance, with the Owner's recorded approval beyond that,
      // and never above the product's rate ceiling.
      agreed_total_repayment: input.agreedTotalRepayment,
      notes: input.notes,
      // Placeholders, overwritten at approval. See the note above.
      interest_rate_bps: settings.default_monthly_interest_rate_bps,
      interest_method: settings.default_interest_method,
      min_loan_amount_applied: settings.min_loan_amount,
      max_loan_amount_applied: settings.max_loan_amount,
      grace_period_days_applied: settings.grace_period_days,
      penalty_rate_bps_applied: settings.penalty_rate_bps,
    })
    .select('id, loan_number')
    .single();

  if (insertError !== null) {
    logger.warn('Could not start a loan.', { code: insertError.code });
    return { ok: false, message: friendlyLoanError(insertError) };
  }

  revalidatePath(ROUTES.loans);

  return {
    ok: true,
    loanId: created.id,
    message: `Loan ${created.loan_number} has been started as a draft.`,
  };
}

/**
 * Start a loan and go to the screen it is worked on.
 *
 * ## Why the loan's own screen
 *
 * Polytos Phase 4 §5: *"The draft loan application page must be the main
 * working screen"*, and *"do not force the Secretary to search unrelated
 * pages for essential actions."*
 *
 * For a time that meant a second address, `/loans/{id}/application`, because
 * the loan screen was one long read-only page whose empty states were all a
 * new draft had. Two screens for one loan is what produced two guarantor
 * lists, two document panels and two accounts of what was outstanding, so the
 * loan screen is now a tab per concern and each tab both reads and collects.
 * A new draft lands on its Overview, which carries the terms it was just
 * given, what is still missing, and the controls for both.
 *
 * Only *creation* navigates. Editing a draft returns to the loan, and a
 * member loan's form does its own navigation.
 */
export async function createLoanAndRedirect(
  previous: LoanActionResult | undefined,
  formData: FormData,
): Promise<LoanActionResult> {
  const result = await createLoanAction(previous, formData);

  if (result.ok && result.loanId !== undefined) {
    redirect(`${ROUTES.loans}/${result.loanId}`);
  }

  return result;
}

/** Change a draft. Refused once the loan has left draft, by the state machine. */
export async function updateLoanDraftAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    await requirePermission('loans:update_draft');
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  const parsed = parseSafely(updateLoanDraftSchema, {
    loanId: formData.get('loanId'),
    clientId: formData.get('clientId'),
    loanProductId: formData.get('loanProductId'),
    principalAmount: formData.get('principalAmount'),
    loanTermMonths: formData.get('loanTermMonths'),
    repaymentFrequency: formData.get('repaymentFrequency'),
    proposedInterestRateBps: formData.get('proposedInterestRateBps'),
    proposedDisbursementDate: formData.get('proposedDisbursementDate'),
    agreedTotalRepayment: formData.get('agreedTotalRepayment'),
    notes: formData.get('notes'),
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

  const rateRefusal = await refuseUnpermittedRate(
    supabase,
    input.loanProductId,
    input.proposedInterestRateBps,
  );
  if (rateRefusal !== null) return rateRefusal;

  // An explicit column list. No status, no attribution, no totals — each has
  // its own operation, and the guard trigger would refuse them here anyway.
  const { error } = await supabase
    .from('loans')
    .update({
      client_id: input.clientId,
      loan_product_id: input.loanProductId,
      principal_amount: input.principalAmount,
      loan_term_months: input.loanTermMonths,
      repayment_frequency: input.repaymentFrequency,
      proposed_interest_rate_bps: input.proposedInterestRateBps,
      proposed_disbursement_date: input.proposedDisbursementDate,
      agreed_total_repayment: input.agreedTotalRepayment,
      notes: input.notes,
    })
    .eq('id', input.loanId);

  if (error !== null) {
    logger.warn('Could not update a loan draft.', { code: error.code });
    return { ok: false, message: friendlyLoanError(error) };
  }

  revalidatePath(`${ROUTES.loans}/${input.loanId}`);
  revalidatePath(ROUTES.loans);

  return { ok: true, message: 'The draft has been updated.' };
}

/** Submit a draft for a decision. */
export async function submitLoanAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    await requirePermission('loans:submit');
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  const parsed = parseSafely(submitLoanSchema, { loanId: formData.get('loanId') });

  if (!parsed.success) return { ok: false, message: 'That loan was not recognised.' };

  /*
    The evidence the product asks for, checked where the submission is made.

    `loans_guard_transition` refuses this submission anyway — before the
    trusted-path exemption, so a direct UPDATE and `service_role` are bound by
    it too — and that refusal is the one that counts. This is here so the
    officer reads a sentence naming the tab and the usual document instead of a
    database exception, which is the same reasoning `refuseUnpermittedRate`
    applies to a rate outside the product's band.

    Deliberately not a draft check: a draft may be saved with nothing attached,
    which is one of the reasons a draft exists. This fires only on the act of
    submitting.
  */
  const documentRefusal = await refuseMissingSupportingDocument(parsed.data.loanId);

  if (documentRefusal !== null) {
    return { ok: false, message: documentRefusal };
  }

  const supabase = await createSupabaseServerClient();

  /*
    `submitted_at` and `submitted_by` are absent: the transition trigger stamps
    both from the session, so a submission cannot be attributed to somebody
    else. The state machine refuses this unless the loan is a draft, which
    makes a double tap a clear refusal rather than a second submission.

    `.select('status')` is the part that matters, and it is not cosmetic. An
    UPDATE that matches no row — because the loan has already moved, because it
    is somebody else's branch, because row-level security filtered it out —
    comes back from PostgREST with **no error at all**. Without reading the row
    back, this action reported a successful submission while the application sat
    in draft, which is exactly the defect being fixed: the screen said
    "submitted and awaiting approval" and the register still said Draft.

    So the new status is read in the same statement that writes it, and anything
    other than one row now awaiting approval is reported as the failure it is.
  */
  const { data: submitted, error } = await supabase
    .from('loans')
    .update({ status: 'pending_approval', review_note: null })
    .eq('id', parsed.data.loanId)
    .select('status')
    .maybeSingle();

  if (error !== null) {
    logger.warn('Could not submit a loan.', { code: error.code });
    return { ok: false, message: friendlyLoanError(error) };
  }

  if (submitted === null) {
    logger.warn('A loan submission changed no row.', { loanId: parsed.data.loanId });
    return {
      ok: false,
      message:
        'This application could not be submitted: it was not found as a draft you may submit. Reload the loan and check whether somebody has already submitted or cancelled it.',
    };
  }

  if (submitted.status !== 'pending_approval') {
    logger.error('A submitted loan is not awaiting approval.', {
      loanId: parsed.data.loanId,
      status: submitted.status,
    });
    return {
      ok: false,
      message: `This application was not submitted: it is ${String(submitted.status)}. Reload the loan and try again.`,
    };
  }

  revalidatePath(`${ROUTES.loans}/${parsed.data.loanId}`);
  revalidatePath(ROUTES.loans);

  return { ok: true, message: 'The loan has been submitted for approval.' };
}

/**
 * Approve a loan.
 *
 * Delegates entirely to `public.approve_loan`, which revalidates every rule
 * against current settings, computes the authoritative breakdown, captures
 * every snapshot and freezes the terms — in one transaction. Either all of it
 * or none: there is no partially approved loan.
 */
export async function approveLoanAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  let actor;
  try {
    actor = await requirePermission('loans:approve');
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  // A decision, not throughput. The database still refuses a second
  // transition on the same loan; this is the brake on a script walking the
  // whole book.
  const limit = await checkActorRateLimit('loans.approve', actor.profileId);
  if (!limit.allowed) return { ok: false, message: limit.message };

  const parsed = parseSafely(approveLoanSchema, { loanId: formData.get('loanId') });

  if (!parsed.success) return { ok: false, message: 'That loan was not recognised.' };

  const supabase = await createSupabaseServerClient();

  const { error } = await supabase.rpc('approve_loan', {
    p_loan_id: parsed.data.loanId,
  });

  if (error !== null) {
    logger.warn('Could not approve a loan.', { code: error.code });
    return { ok: false, message: friendlyLoanError(error) };
  }

  revalidatePath(`${ROUTES.loans}/${parsed.data.loanId}`);
  revalidatePath(ROUTES.loans);

  return {
    ok: true,
    message: 'The loan has been approved. The money has not been released yet.',
  };
}

/**
 * Return a submitted application to draft, with a note saying why.
 *
 * Two people may do this and they are doing two different things. An approver
 * returns it **for correction**, which is a review decision and needs
 * `loans:approve`. The person who submitted it may also take their own
 * submission back while nobody has decided on it — the same reasoning D1
 * applied to abandoning a draft, and the gap that left LN260001 stuck: the
 * officer who submitted an application with no guarantor could not ask the
 * system to undo it, and registered a duplicate client instead.
 *
 * Either capability gets through this door; `loans_guard_transition` decides
 * which of the two the caller actually is, against the `submitted_by` it
 * stamped itself. That split is deliberate — an action cannot be the authority
 * on whose submission this was, because it would be reading a column anybody
 * can ask it to read.
 */
export async function returnLoanToDraftAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    await requireAnyPermission(['loans:approve', 'loans:submit']);
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  const parsed = parseSafely(returnLoanSchema, {
    loanId: formData.get('loanId'),
    reviewNote: formData.get('reviewNote'),
  });

  if (!parsed.success) {
    return {
      ok: false,
      message: 'Say what needs changing.',
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const supabase = await createSupabaseServerClient();

  const { error } = await supabase
    .from('loans')
    .update({ status: 'draft', review_note: parsed.data.reviewNote })
    .eq('id', parsed.data.loanId);

  if (error !== null) {
    logger.warn('Could not return a loan to draft.', { code: error.code });
    return { ok: false, message: friendlyLoanError(error) };
  }

  revalidatePath(`${ROUTES.loans}/${parsed.data.loanId}`);
  revalidatePath(ROUTES.loans);

  // One sentence for both, because the action does not know which of the two
  // callers it served and must not guess: the database decided that, and a
  // message claiming "returned for correction" to somebody who withdrew their
  // own submission would be the screen inventing a review that never happened.
  return { ok: true, message: 'The application has been returned to draft.' };
}

/**
 * Record the Owner's acceptance of an agreed total that sits outside the
 * tolerance.
 *
 * The capability `loans:approve_total_variance` is the Owner's alone, and the
 * database holds the same rule — this check only spares the Owner-less caller
 * a round trip and a database refusal written for a developer.
 *
 * Everything that matters is decided in `approve_loan_total_variance`: that
 * the loan is still an application, that an agreed total is actually present,
 * that the difference genuinely exceeds the configured tolerance, and that the
 * calculated total, agreed total, difference and interest rate are all written
 * into the loan so a later approval can refuse a figure that has since moved.
 * This action supplies the loan and the justification and nothing else, for the
 * same reason `approveLoanAction` supplies no figures.
 */
export async function approveLoanTotalVarianceAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    await requirePermission('loans:approve_total_variance');
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  const parsed = parseSafely(approveLoanTotalVarianceSchema, {
    loanId: formData.get('loanId'),
    justification: formData.get('justification'),
  });

  if (!parsed.success) {
    return {
      ok: false,
      message: 'Say why the business is accepting this total.',
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const supabase = await createSupabaseServerClient();

  const { error } = await supabase.rpc('approve_loan_total_variance', {
    p_loan_id: parsed.data.loanId,
    p_justification: parsed.data.justification,
  });

  if (error !== null) {
    logger.warn('Could not approve an agreed-total difference.', { code: error.code });
    return { ok: false, message: friendlyLoanError(error) };
  }

  revalidatePath(`${ROUTES.loans}/${parsed.data.loanId}`);

  return {
    ok: true,
    message: 'The agreed total has been approved. The loan can now be approved.',
  };
}

/**
 * Release the money and activate the loan.
 *
 * The one-active-loan rule is enforced by a trigger on `loans` under an
 * advisory lock, so two concurrent disbursements for the same client cannot
 * both succeed — whichever arrives second is refused with the limit named.
 */
export async function disburseLoanAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  let actor;
  try {
    actor = await requirePermission('loans:disburse');
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  // A decision, not throughput. The database still refuses a second
  // transition on the same loan; this is the brake on a script walking the
  // whole book.
  const limit = await checkActorRateLimit('loans.disburse', actor.profileId);
  if (!limit.allowed) return { ok: false, message: limit.message };

  const parsed = parseSafely(disburseLoanSchema, {
    loanId: formData.get('loanId'),
    fundingAccountId: formData.get('fundingAccountId'),
  });

  if (!parsed.success) return { ok: false, message: 'That loan was not recognised.' };

  const supabase = await createSupabaseServerClient();

  /*
    `p_funding_account_id` is the account the money actually leaves.

    Omitting it is not neutral: the journal then takes the branch's cash at
    hand, which is one of four or five places the business keeps money and
    frequently the emptiest. That is why a loan the business could fund was
    refused for insufficient funds. Passing null still means cash at hand, for
    a caller that names no account.
  */
  const { error } = await supabase.rpc('disburse_loan', {
    p_loan_id: parsed.data.loanId,
    p_funding_account_id: parsed.data.fundingAccountId,
  });

  if (error !== null) {
    logger.warn('Could not disburse a loan.', { code: error.code });
    return { ok: false, message: friendlyLoanError(error) };
  }

  revalidatePath(`${ROUTES.loans}/${parsed.data.loanId}`);
  revalidatePath(ROUTES.loans);

  return { ok: true, message: 'The loan is now active.' };
}

/**
 * Refuse an application.
 *
 * Separate from `cancelLoanAction` rather than a flag on it, for the reason
 * `reject_loan` is separate from `cancel_loan`: the two are different
 * decisions with different preconditions and different capabilities. A
 * refusal can only happen to an application awaiting a decision and belongs to
 * whoever may approve one; a cancellation can also take back a loan already
 * approved and belongs to the Owner.
 *
 * Both end as `status = 'cancelled'` with `closure_kind` saying which, so the
 * register can separate a credit decision from a change of mind — and a
 * report about lending standards counts only the first.
 */
export async function rejectLoanAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  let actor;
  try {
    actor = await requirePermission('loans:approve');
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  // A decision, not throughput — the same brake the approval carries, for the
  // same reason: the database still refuses a second transition on the same
  // loan, and this is what stops a script walking the whole book.
  const limit = await checkActorRateLimit('loans.approve', actor.profileId);
  if (!limit.allowed) return { ok: false, message: limit.message };

  const parsed = parseSafely(rejectLoanSchema, {
    loanId: formData.get('loanId'),
    reason: formData.get('reason'),
  });

  if (!parsed.success) {
    return {
      ok: false,
      message: 'Say why this application is being refused.',
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const supabase = await createSupabaseServerClient();

  const { error } = await supabase.rpc('reject_loan', {
    p_loan_id: parsed.data.loanId,
    p_reason: parsed.data.reason,
  });

  if (error !== null) {
    logger.warn('Could not reject a loan application.', { code: error.code });
    return { ok: false, message: friendlyLoanError(error) };
  }

  revalidatePath(`${ROUTES.loans}/${parsed.data.loanId}`);
  revalidatePath(ROUTES.loans);

  return {
    ok: true,
    message: 'The application has been refused. The reason is recorded against it.',
  };
}

/**
 * Cancel a loan before the money moves.
 *
 * Polytos Phase 2, decision D1. Two capabilities reach this action and they
 * reach different loans. `loans:cancel` withdraws any loan before
 * disbursement. `loans:cancel_draft` abandons a draft and nothing else.
 *
 * The gate here is deliberately the *looser* of the two, because this layer
 * does not know the loan's status — it holds a form submission, not a row.
 * Reading the loan here to decide would be a second read racing the one
 * `cancel_loan()` already does under a row lock, and the answer could change
 * between them. So `cancel_loan()` establishes the status and the capability
 * together, and this check exists only to refuse somebody holding neither
 * before a pointless round trip.
 */
export async function cancelLoanAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    await requireAnyPermission(['loans:cancel', 'loans:cancel_draft']);
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  const parsed = parseSafely(cancelLoanSchema, {
    loanId: formData.get('loanId'),
    reason: formData.get('reason'),
  });

  if (!parsed.success) {
    return {
      ok: false,
      message: 'Say why this loan is being cancelled.',
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const supabase = await createSupabaseServerClient();

  const { error } = await supabase.rpc('cancel_loan', {
    p_loan_id: parsed.data.loanId,
    p_reason: parsed.data.reason,
  });

  if (error !== null) {
    logger.warn('Could not cancel a loan.', { code: error.code });
    return { ok: false, message: friendlyLoanError(error) };
  }

  revalidatePath(`${ROUTES.loans}/${parsed.data.loanId}`);
  revalidatePath(ROUTES.loans);

  return { ok: true, message: 'The loan has been cancelled.' };
}

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

/**
 * Turn a database error into something a person can act on.
 *
 * The guards, constraints and lifecycle functions raise messages written for
 * exactly this purpose, so `P0001` is passed through — "this client already
 * has 1 active loan(s); the limit is 1" is more useful than anything this
 * layer could invent. Everything else goes through `mapDatabaseError`, which
 * never exposes SQL or a constraint name.
 */
function friendlyLoanError(error: { code?: string; message?: string }): string {
  if (error.code === 'P0001' && typeof error.message === 'string') {
    return inPerCent(error.message);
  }

  if (error.code === '42501') {
    return 'You do not have permission to do that.';
  }

  return toPublicError(mapDatabaseError(error, 'loan')).message;
}

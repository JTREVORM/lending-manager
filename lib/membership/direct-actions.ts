'use server';

/**
 * Registering a member who was never a borrower, and recording what they
 * brought with them from the register that came before this one.
 *
 * ## Why this is a separate module from `lib/membership/actions.ts`
 *
 * Not because the act is different — it is the same enrolment, and when the
 * fee is being paid now the database delegates the whole of it to
 * `enrol_member` — but because the *authority* is different. Every function
 * in that module needs `membership:create`. Two of the three here also need
 * `membership:carry_over`, which belongs to the Owner alone, and the third
 * needs `clients:create` as well because it is creating a person. Keeping
 * them together would make a reader check, function by function, which rule
 * applied; keeping them apart says it once at the top.
 *
 * ## Nothing here decides what reaches the ledger
 *
 * A fee paid before this system existed posts no journal at all, and a
 * savings balance already held posts one with no cash leg. Both of those are
 * decisions the migrations make and the database enforces — see
 * `20261215000100` and `20261215000200`. These actions check a capability, a
 * rate limit and a form, and then call a function that runs as the caller, so
 * Row Level Security, branch scope and the ADR-050 activation preconditions
 * all still apply to anybody who reaches the database another way.
 *
 * ## Double submission
 *
 * As with enrolment: the key is minted when the form renders, so a double tap,
 * a lost response and a replayed form all carry the same one. The direct
 * registration derives two further keys from it — one for an opening deposit,
 * one for a carried-over balance — because the database requires each
 * submission to be distinguishable, and because a retry that drops the
 * deposit must not look like a different deposit. See ADR-030.
 */

import { createHash, randomUUID } from 'node:crypto';

import { revalidatePath } from 'next/cache';

import { ROUTES } from '@/config/app';
import { requirePermission } from '@/lib/auth/context';
import { mapDatabaseError } from '@/lib/db-errors';
import { toPublicError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { provisionPortalAccount } from '@/lib/clients/portal-accounts';
import { checkActorRateLimit } from '@/lib/security/rate-limit';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getPaymentChannels } from '@/lib/data/finance';
import { paymentMethodLabels, referenceRule } from '@/lib/domain/payment';
import {
  carriedOverFeeSchema,
  openingSavingsBalanceSchema,
  registerMemberDirectlySchemaFor,
} from '@/lib/validation/membership-direct';
import {
  clientLoginBlockSchema,
  clientLoginRequestedSchema,
} from '@/lib/validation/client';
import { parseSafely } from '@/lib/validation/validate';
import { ugxAmountSchema, uuidSchema } from '@/lib/validation/common';
import type { PossibleDuplicate } from '@/lib/clients/actions';
import type { ActionResult } from '@/lib/auth/actions';

export interface DirectRegistrationResult extends ActionResult {
  readonly membershipId?: string;
  readonly clientId?: string;
  readonly reviewRequired?: true;
  /** F6, as the client register states it: a question, asked once. */
  readonly possibleDuplicates?: readonly PossibleDuplicate[];
  /**
   * Set when the registration itself succeeded and the optional online
   * account did not. The registration stands — see `enrolMemberAction`, which
   * carries the same field for the same reason.
   */
  readonly loginWarning?: string;
}

const FIELD_ERROR_MESSAGE = 'Please check the highlighted fields.';

/**
 * Mint an idempotency key for a direct registration or a carry-over form.
 *
 * `node:crypto`, and on the server, for the reason `mintEnrolmentKey` gives:
 * a client-chosen key is a way to replay somebody else's submission and read
 * back what it recorded.
 */
export async function mintRegistrationKey(): Promise<string> {
  return Promise.resolve(randomUUID());
}

/**
 * A second key derived from the first.
 *
 * Stable across retries — the same submission always derives the same one —
 * and distinct from the key it came from, which the database requires: a
 * carried-over balance submitted under the registration's own key would be
 * indistinguishable from the registration, and a replay could not be told
 * apart from a correction.
 */
function derivedKey(purpose: string, key: string): string {
  return createHash('sha256').update(`${purpose}:${key}`).digest('hex').slice(0, 32);
}

// ---------------------------------------------------------------------------
// Registering somebody who was never a borrower
// ---------------------------------------------------------------------------

/**
 * Register a person and enrol them as a member, in one transaction.
 *
 * Two capabilities, because two things happen: a person enters the register
 * and a membership is opened. Neither is new — an officer who may do both
 * separately may do them together — and that is deliberate. The capability
 * this feature adds, `membership:carry_over`, is needed only when something
 * is being carried over, and the database checks it again whatever this says.
 */
export async function registerMemberDirectlyAction(
  _previous: DirectRegistrationResult | undefined,
  formData: FormData,
): Promise<DirectRegistrationResult> {
  let actor;
  try {
    actor = await requirePermission('membership:create');
    await requirePermission('clients:create');
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  const limit = await checkActorRateLimit('membership.enrol', actor.profileId);
  if (!limit.allowed) return { ok: false, message: limit.message };

  const channels = await getPaymentChannels();

  const parsed = parseSafely(
    registerMemberDirectlySchemaFor(
      referenceRule(channels),
      paymentMethodLabels(channels),
    ),
    {
      fullName: formData.get('fullName'),
      sex: formData.get('sex'),
      dateOfBirth: formData.get('dateOfBirth'),
      phone: formData.get('phone'),
      alternativePhone: formData.get('alternativePhone'),
      occupation: formData.get('occupation'),
      businessType: formData.get('businessType'),
      villageArea: formData.get('villageArea'),
      district: formData.get('district'),
      nin: formData.get('nin'),
      clientNotes: formData.get('clientNotes'),
      idempotencyKey: formData.get('idempotencyKey'),
      consentMethod: formData.get('consentMethod'),
      signatureName: formData.get('signatureName'),
      signaturePath: formData.get('signaturePath'),
      witnessProfileId: formData.get('witnessProfileId'),
      challengeId: formData.get('challengeId'),
      feeMode: formData.get('feeMode'),
      paymentMethod: formData.get('paymentMethod'),
      externalReference: formData.get('externalReference'),
      carriedFeeAmount: formData.get('carriedFeeAmount'),
      carriedFeePaidOn: formData.get('carriedFeePaidOn'),
      carriedFeeEvidence: formData.get('carriedFeeEvidence'),
      initialDeposit: formData.get('initialDeposit'),
      depositReference: formData.get('depositReference'),
      openingBalance: formData.get('openingBalance'),
      openingHeldSince: formData.get('openingHeldSince'),
      openingEvidence: formData.get('openingEvidence'),
      notes: formData.get('notes'),
      existingClientId: formData.get('existingClientId'),
      confirmNotDuplicate: formData.get('confirmNotDuplicate'),
    },
  );

  if (!parsed.success) {
    return {
      ok: false,
      message: FIELD_ERROR_MESSAGE,
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const carrying =
    input.feeMode === 'carried_over' || (input.openingBalance ?? null) !== null;

  // Checked here as well as in the database, so the refusal names the thing
  // the officer cannot do rather than arriving as a generic denial from a
  // function that has already taken two locks.
  if (carrying) {
    try {
      await requirePermission('membership:carry_over');
    } catch {
      return {
        ok: false,
        message:
          'Only the Owner can record a fee or a savings balance carried over from the previous register.',
      };
    }
  }

  const reviewedPolicyId = uuidSchema.safeParse(formData.get('reviewedPolicyId'));
  const reviewedFeeInput = formData.get('reviewedRegistrationFee');
  const reviewedFee = ugxAmountSchema.safeParse(
    typeof reviewedFeeInput === 'string' && /^\d+$/.test(reviewedFeeInput)
      ? Number(reviewedFeeInput)
      : undefined,
  );
  if (!reviewedPolicyId.success || !reviewedFee.success) {
    return {
      ok: false,
      reviewRequired: true,
      message:
        'Reload the registration form and review the current membership policy and amounts.',
    };
  }

  const supabase = await createSupabaseServerClient();

  // --- Is this person already in the register? ----------------------------
  //
  // F6, asked the way `createClientAction` asks it: once, with what matched
  // listed, and answered by a tick rather than a wall. Asked here rather than
  // left to the database's own `MD001` because the screen can only show the
  // records if it has them as records — a sentence listing client numbers is
  // not something an officer can click.
  //
  // Skipped when an existing person is being enrolled: there is nothing to
  // duplicate.
  let confirmed = input.confirmNotDuplicate === true;
  if (!confirmed && (input.existingClientId ?? null) === null) {
    const { data: matches, error: duplicateError } = await supabase.rpc(
      'find_possible_duplicate_clients',
      {
        p_full_name: input.fullName,
        p_phone: input.phone,
        p_nin: input.nin ?? null,
      },
    );

    // A failed check never blocks a registration, for the reason the client
    // register gives: the duplicate it would have caught is a problem, and a
    // counter that cannot register anybody is a worse one. The database asks
    // the same question again on the way through.
    if (duplicateError === null && matches !== null && matches.length > 0) {
      return {
        ok: false,
        message:
          matches.length === 1
            ? 'One record in the register may already be this person. Check it before registering a second one.'
            : `${String(matches.length)} records in the register may already be this person. Check them before registering another.`,
        possibleDuplicates: matches.map((row) => ({
          clientNumber: row.client_number,
          fullName: row.full_name,
          status: row.status,
          matchReason:
            row.match_reason === 'nin' || row.match_reason === 'phone'
              ? row.match_reason
              : 'name',
        })),
      };
    }

    confirmed = duplicateError === null;
  }

  // --- The optional online account ----------------------------------------
  //
  // Validated before the registration, so a mistyped login phone costs a
  // correction rather than a posted registration fee. Nothing is created
  // until the membership exists.
  const requested = parseSafely(clientLoginRequestedSchema, {
    createLogin: formData.get('createLogin'),
  });

  let login: { loginPhone: string; temporaryPassword: string } | null = null;

  if (requested.success && requested.data.createLogin) {
    try {
      await requirePermission('clients:create_login');
    } catch {
      return {
        ok: false,
        message: 'You do not have permission to create online accounts for customers.',
        fieldErrors: {
          createLogin: ['You may register this member, but not create their login.'],
        },
      };
    }

    const loginLimit = await checkActorRateLimit('clients.create-login', actor.profileId);
    if (!loginLimit.allowed) return { ok: false, message: loginLimit.message };

    const loginParsed = parseSafely(clientLoginBlockSchema, {
      loginPhone: formData.get('loginPhone'),
      temporaryPassword: formData.get('temporaryPassword'),
    });

    if (!loginParsed.success) {
      return {
        ok: false,
        message: FIELD_ERROR_MESSAGE,
        fieldErrors: loginParsed.error.fieldErrors,
      };
    }

    login = loginParsed.data;
  }

  const { data, error } = await supabase.rpc('register_member_directly', {
    p_full_name: input.fullName,
    p_sex: input.sex,
    p_date_of_birth: input.dateOfBirth,
    p_phone: input.phone,
    p_occupation: input.occupation,
    p_village_area: input.villageArea,
    p_district: input.district,
    p_consent_method: input.consentMethod,
    p_signature_name: input.signatureName,
    p_idempotency_key: input.idempotencyKey,
    p_reviewed_policy_id: reviewedPolicyId.data,
    p_reviewed_registration_fee: reviewedFee.data,
    p_fee_mode: input.feeMode,
    p_payment_method: input.paymentMethod ?? null,
    p_fee_reference: input.externalReference ?? null,
    p_carried_fee_amount: input.carriedFeeAmount ?? null,
    p_carried_fee_paid_on: input.carriedFeePaidOn ?? null,
    p_carried_fee_evidence: input.carriedFeeEvidence ?? null,
    p_alternative_phone: input.alternativePhone ?? null,
    p_business_type: input.businessType,
    p_nin: input.nin ?? null,
    p_client_notes: input.clientNotes,
    p_signature_path: input.signaturePath ?? null,
    p_witness_profile_id: input.witnessProfileId ?? null,
    p_challenge_id: input.challengeId ?? null,
    p_initial_deposit: input.initialDeposit ?? null,
    p_deposit_reference: input.depositReference ?? null,
    p_deposit_idempotency_key: derivedKey(
      'membership-opening-deposit',
      input.idempotencyKey,
    ),
    p_opening_balance: input.openingBalance ?? null,
    p_opening_held_since: input.openingHeldSince ?? null,
    p_opening_evidence: input.openingEvidence ?? null,
    p_opening_idempotency_key: derivedKey(
      'membership-opening-balance',
      input.idempotencyKey,
    ),
    p_notes: input.notes ?? null,
    p_existing_client_id: input.existingClientId ?? null,
    p_confirm_not_duplicate: confirmed,
  });

  if (error !== null) {
    // No amounts, no consent evidence, no identification number. A failed
    // registration is an operational event; the figures belong on the ledger
    // and the evidence in the database, not in logs read by more people.
    logger.warn('A member could not be registered directly.', {
      code: error.code,
      feeMode: input.feeMode,
      carrying,
      consentMethod: input.consentMethod,
    });

    if (error.code === 'MP001') {
      return { ok: false, reviewRequired: true, message: error.message };
    }

    return { ok: false, message: mapDatabaseError(error).userMessage };
  }

  const membershipId = typeof data === 'string' ? data : null;

  if (membershipId === null) {
    return {
      ok: false,
      message: 'The registration was not recorded. Try again, or report this.',
    };
  }

  // The client id is read back rather than remembered: the person may have
  // existed already, in which case the registration reused their record.
  const { data: membership } = await supabase
    .from('memberships')
    .select('client_id')
    .eq('id', membershipId)
    .maybeSingle();

  const clientId = membership?.client_id ?? input.existingClientId ?? null;

  let loginWarning: string | undefined;
  let loginCreated = false;

  if (login !== null && clientId !== null) {
    const outcome = await provisionPortalAccount({
      clientId,
      loginPhone: login.loginPhone,
      temporaryPassword: login.temporaryPassword,
    });

    loginCreated = outcome.ok;

    // The registration is posted and stands. The account is the one thing
    // outstanding, and it can be created from the customer's page without
    // registering anybody twice.
    if (!outcome.ok) loginWarning = outcome.message;
  }

  revalidatePath(ROUTES.membership);
  revalidatePath(`${ROUTES.membership}/${membershipId}`);
  revalidatePath(ROUTES.savings);
  revalidatePath(ROUTES.clients);
  if (clientId !== null) revalidatePath(`${ROUTES.clients}/${clientId}`, 'layout');

  return {
    ok: true,
    message:
      input.feeMode === 'carried_over'
        ? loginCreated
          ? 'Member registered. The registration fee was carried over from the previous register, and their online account is ready.'
          : 'Member registered. The registration fee was carried over from the previous register, so nothing was posted as income today.'
        : loginCreated
          ? 'Member registered. The registration fee has been posted, and their online account is ready.'
          : 'Member registered. The registration fee has been posted.',
    membershipId,
    clientId: clientId ?? undefined,
    loginWarning,
  };
}

// ---------------------------------------------------------------------------
// A fee that was paid before this system existed
// ---------------------------------------------------------------------------

/**
 * Record, against a membership that already exists, a registration fee paid in
 * the register that came before this one.
 *
 * No journal is written. The money was income in a period that is closed and
 * the cash it produced is already inside the opening position, so posting it
 * now would recognise the same revenue twice and invent a receipt for a till
 * that never saw it. What this records is evidence, and the activation guard
 * accepts that evidence in place of a posted receipt — visibly, through
 * `membership_fee_is_settled`, rather than by widening what "posted" means.
 */
export async function recordCarriedOverFeeAction(
  _previous: DirectRegistrationResult | undefined,
  formData: FormData,
): Promise<DirectRegistrationResult> {
  let actor;
  try {
    actor = await requirePermission('membership:carry_over');
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  const limit = await checkActorRateLimit('membership.fee', actor.profileId);
  if (!limit.allowed) return { ok: false, message: limit.message };

  const parsed = parseSafely(carriedOverFeeSchema, {
    membershipId: formData.get('membershipId'),
    amount: formData.get('amount'),
    paidOn: formData.get('paidOn'),
    evidenceReference: formData.get('evidenceReference'),
    idempotencyKey: formData.get('idempotencyKey'),
    notes: formData.get('notes'),
  });

  if (!parsed.success) {
    return {
      ok: false,
      message: FIELD_ERROR_MESSAGE,
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();

  const { error } = await supabase.rpc('record_carried_over_membership_fee', {
    p_membership_id: input.membershipId,
    p_amount: input.amount,
    p_paid_on: input.paidOn,
    p_evidence_reference: input.evidenceReference,
    p_idempotency_key: input.idempotencyKey,
    p_notes: input.notes ?? null,
  });

  if (error !== null) {
    logger.warn('A carried-over membership fee could not be recorded.', {
      code: error.code,
      membershipId: input.membershipId,
    });
    return { ok: false, message: mapDatabaseError(error).userMessage };
  }

  revalidatePath(ROUTES.membership);
  revalidatePath(`${ROUTES.membership}/${input.membershipId}`);

  return {
    ok: true,
    membershipId: input.membershipId,
    message:
      'Recorded. The fee was paid in the previous register, so nothing has been posted as income today. The membership can now be activated.',
  };
}

// ---------------------------------------------------------------------------
// A savings balance the member already held
// ---------------------------------------------------------------------------

/**
 * Carry a savings balance onto a membership that already exists.
 *
 * Unlike the fee, this *must* reach the ledger: the money is still owed to
 * the member, so a balance that existed only in the savings register would be
 * a liability the accounts do not show. It reaches it without touching cash —
 * `Dr 3100 Opening Balance Equity`, `Cr 2100 Member Savings` — because no
 * shilling crossed the counter today. The deposit is not a contribution and
 * buys no qualifying month; see `docs/POLYTOS-DIRECT-REGISTRATION.md` for why
 * that is the conservative arm of an undecided question.
 */
export async function openSavingsOpeningBalanceAction(
  _previous: DirectRegistrationResult | undefined,
  formData: FormData,
): Promise<DirectRegistrationResult> {
  let actor;
  try {
    actor = await requirePermission('membership:carry_over');
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  const limit = await checkActorRateLimit('savings.deposit', actor.profileId);
  if (!limit.allowed) return { ok: false, message: limit.message };

  const parsed = parseSafely(openingSavingsBalanceSchema, {
    membershipId: formData.get('membershipId'),
    amount: formData.get('amount'),
    heldSince: formData.get('heldSince'),
    evidenceReference: formData.get('evidenceReference'),
    idempotencyKey: formData.get('idempotencyKey'),
    notes: formData.get('notes'),
  });

  if (!parsed.success) {
    return {
      ok: false,
      message: FIELD_ERROR_MESSAGE,
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();

  const { error } = await supabase.rpc('open_member_savings_balance', {
    p_membership_id: input.membershipId,
    p_amount: input.amount,
    p_held_since: input.heldSince,
    p_evidence_reference: input.evidenceReference,
    p_idempotency_key: input.idempotencyKey,
    p_notes: input.notes ?? null,
  });

  if (error !== null) {
    logger.warn('A carried-over savings balance could not be opened.', {
      code: error.code,
      membershipId: input.membershipId,
    });
    return { ok: false, message: mapDatabaseError(error).userMessage };
  }

  revalidatePath(ROUTES.membership);
  revalidatePath(`${ROUTES.membership}/${input.membershipId}`);
  revalidatePath(ROUTES.savings);

  return {
    ok: true,
    membershipId: input.membershipId,
    message:
      'Recorded. The balance is now on the books as money owed to the member, and no cash was taken today.',
  };
}

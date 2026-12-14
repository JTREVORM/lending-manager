'use server';

/**
 * Client management, as trusted server-side operations.
 *
 * Every function here performs the five checks the specification asks for, in
 * this order:
 *
 *   1. a session exists  —  `requirePermission` resolves it
 *   2. the account is active  —  `current_profile_id()` only resolves active
 *      profiles, so an inactive account resolves to no identity at all
 *   3. the capability is held  —  `requirePermission`
 *   4. the input validates  —  a Zod schema, against raw `FormData`
 *   5. the target is authorised  —  the write runs **as the caller**, so Row
 *      Level Security and the column guards decide, per row and per column
 *
 * Step 5 is the one worth dwelling on. None of these actions uses the
 * privileged client, with exactly one exception — linking a portal login,
 * which calls a `service_role`-only database function. Everything else goes
 * through the caller's own session, so if the capability check at step 3 were
 * somehow wrong, the database would still refuse. The checks here exist to
 * give a decent error message, not to be the boundary.
 *
 * ## Allowlists, not object spreading
 *
 * Each update names its columns literally. Nothing spreads a parsed payload
 * into `.update()`, because a schema that gains a field would then silently
 * gain the ability to write a column. The column guards in the database would
 * catch the privileged ones, but the general principle is cheaper than relying
 * on that.
 */

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { ROUTES } from '@/config/app';
import { requirePermission } from '@/lib/auth/context';
import { mapDatabaseError } from '@/lib/db-errors';
import { PROFILE_DETAILS, describeMissingDetails } from '@/lib/domain/client';
import { toPublicError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { CLIENT_NOTICE_LOGIN_FAILED } from '@/lib/clients/portal-account-state';
import { provisionPortalAccount } from '@/lib/clients/portal-accounts';
import { checkActorRateLimit } from '@/lib/security/rate-limit';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { uploadDocument } from '@/lib/storage/documents';
import {
  changeClientStatusSchema,
  clientLoginBlockSchema,
  clientLoginRequestedSchema,
  createClientSchema,
  createRemarkSchema,
  linkClientProfileSchema,
  retractRemarkSchema,
  updateClientIdentitySchema,
  updateClientSchema,
  updateIncompleteClientSchema,
} from '@/lib/validation/client';
import { describeFieldErrors, parseSafely } from '@/lib/validation/validate';
import type { ActionResult } from '@/lib/auth/actions';

/** A created client's id, so the caller can be sent to its page. */
export interface ClientActionResult extends ActionResult {
  readonly clientId?: string;
  /**
   * Polytos Phase 3, Track A. True when the officer asked for an online
   * account and it was not created.
   *
   * It exists because the registration *succeeds* in that case — §6 requires
   * the customer record and the client number to stand — and because
   * `createClientAndRedirect` then sends the officer to the customer's page,
   * where a success-toned message about the whole submission has nowhere to
   * be shown. Without this flag the officer is handed a record that quietly
   * says "has no online account", having just typed a password for one. The
   * browser acceptance run found exactly that.
   *
   * A boolean rather than the warning text, because the destination is
   * reached through a redirect and text carried in a URL is text an attacker
   * can choose. The page maps this to a fixed sentence of its own.
   */
  readonly loginRequestedButNotCreated?: boolean;
  /**
   * F6. Records the register already holds that may be this same person.
   *
   * Present only when the officer has not yet said they are different people.
   * The registration is refused *once*, with these listed, and goes through on
   * the next submission — so the check is a question rather than a wall. Two
   * borrowers are in the production register twice because nothing ever asked.
   *
   * No National Identification Number is carried here, whatever matched. The
   * officer is told that a record already holds the number they typed; they
   * are not shown a number they did not already have.
   */
  readonly possibleDuplicates?: readonly PossibleDuplicate[];
}

/** F6. One record the register already holds that may be the same person. */
export interface PossibleDuplicate {
  readonly clientNumber: string;
  readonly fullName: string;
  readonly status: string;
  /** Why it matched: the identification number, the telephone, or the name. */
  readonly matchReason: 'nin' | 'phone' | 'name';
}

/**
 * Register a client.
 *
 * The order of operations is chosen so that no failure leaves a half-record:
 *
 *   1. the client row, which mints the client number atomically
 *   2. the identity row, if a NIN was given
 *   3. the photograph and identity document, if files were given
 *
 *   4. the online account, if the officer ticked the box
 *
 * Steps 2 to 4 can fail without invalidating step 1 — a client with no NIN
 * recorded yet is a normal state, and so is one whose photograph did not
 * upload. So a failure there is **reported but not rolled back**, and the
 * caller lands on the client's page with a message saying what still needs
 * doing. The alternative — deleting the client because a photograph failed —
 * would discard a client number that has already been issued, and would be a
 * worse outcome than a missing photograph.
 *
 * Step 4 is Phase 3 §3, and the same rule decides its failure handling, for a
 * stronger reason: §6 requires that a customer whose login could not be
 * created keeps their customer record and their client number, and that the
 * officer can retry the account from the customer's page without registering
 * anybody twice. So a failed login is a warning on a successful registration,
 * never a rolled-back one.
 *
 * What is checked *before* anything is written, rather than warned about
 * afterwards, is everything the officer can fix by editing the form: the
 * capability to create a login at all, the budget for doing so, the login
 * phone number and the temporary password. Registering a customer and then
 * telling them the password was too short would cost a client number for a
 * typo.
 */
export async function createClientAction(
  _previous: ClientActionResult | undefined,
  formData: FormData,
): Promise<ClientActionResult> {
  let actorId: string;

  try {
    const actor = await requirePermission('clients:create');
    actorId = actor.profileId;
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  const parsed = parseSafely(createClientSchema, {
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

  // --- 0. The optional online account, checked before anything is written --
  // An unticked box leaves all of this alone, which is the §3 requirement:
  // ordinary registration must behave exactly as it did before.
  const requested = parseSafely(clientLoginRequestedSchema, {
    createLogin: formData.get('createLogin'),
  });
  const wantsLogin = requested.success && requested.data.createLogin;

  let login: { loginPhone: string; temporaryPassword: string } | null = null;

  if (wantsLogin) {
    try {
      await requirePermission('clients:create_login');
    } catch {
      // Not reachable from the form, which only shows the box to officers who
      // hold the capability. A crafted request lands here and is refused
      // before a client number is spent.
      return {
        ok: false,
        message: 'You do not have permission to create online accounts for customers.',
        fieldErrors: {
          createLogin: ['You may register this customer, but not create their login.'],
        },
      };
    }

    const limit = await checkActorRateLimit('clients.create-login', actorId);
    if (!limit.allowed) return { ok: false, message: limit.message };

    const loginParsed = parseSafely(clientLoginBlockSchema, {
      // Blank means "the number they registered with", which is what the form
      // prefills and what is right nearly every time.
      loginPhone: asText(formData.get('loginPhone')) ?? input.phone,
      temporaryPassword: formData.get('temporaryPassword'),
    });

    if (!loginParsed.success) {
      return {
        ok: false,
        message: describeFieldErrors(loginParsed.error.fieldErrors),
        fieldErrors: loginParsed.error.fieldErrors,
      };
    }

    login = loginParsed.data;
  }

  const supabase = await createSupabaseServerClient();

  // --- 0b. Is this person already in the register? ------------------------
  //
  // F6. Asked before a client number is spent, and asked once. Two borrowers
  // are in the production register twice, each because a registration could
  // not be completed on the existing file and a second one was made instead —
  // and nothing at the counter ever said the first one was there.
  //
  // A question, not a wall: the officer is shown what matched, ticks to say
  // these are different people, and submits again. An officer who knows the
  // register holds twins, or a mother and daughter of the same name, is not
  // stopped from registering either of them.
  if (asText(formData.get('confirmNotDuplicate')) !== 'yes') {
    const { data: matches, error: duplicateError } = await supabase.rpc(
      'find_possible_duplicate_clients',
      {
        p_full_name: input.fullName,
        p_phone: input.phone,
        p_nin: input.nin ?? null,
      },
    );

    // A failed check never blocks a registration. The duplicate it would have
    // caught is a problem; a counter that cannot register anybody is a worse
    // one, and `client_duplicate_candidates()` finds the same pair afterwards.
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
  }

  // --- 1. The client row -------------------------------------------------
  // `client_number` is absent: the trigger mints it and refuses a supplied
  // value. `status` is absent: it defaults to active, and the insert policy
  // would refuse a restricted one anyway.
  const { data: created, error: insertError } = await supabase
    .from('clients')
    .insert({
      full_name: input.fullName,
      sex: input.sex,
      date_of_birth: input.dateOfBirth,
      phone: input.phone,
      alternative_phone: input.alternativePhone,
      occupation: input.occupation,
      business_type: input.businessType,
      village_area: input.villageArea,
      district: input.district,
      notes: input.notes,
    })
    .select('id, client_number')
    .single();

  if (insertError !== null) {
    logger.warn('Could not register a client.', { code: insertError.code });
    return { ok: false, message: friendlyClientError(insertError) };
  }

  const clientId = created.id;
  const warnings: string[] = [];
  let loginFailed = false;

  // --- 2. The identity row -----------------------------------------------
  if (input.nin !== null) {
    const { error: identityError } = await supabase
      .from('client_identities')
      .insert({ client_id: clientId, nin: input.nin });

    if (identityError !== null) {
      logger.warn('Could not record a client identity number.', {
        code: identityError.code,
      });
      warnings.push(
        identityError.code === '23505'
          ? 'That National Identification Number is already recorded against another client, so it was not saved.'
          : 'The National Identification Number could not be saved. Add it from the client page.',
      );
    }
  }

  // --- 3. The documents ---------------------------------------------------
  const photo = formData.get('photo');

  if (photo instanceof File && photo.size > 0) {
    const outcome = await uploadDocument('clients', clientId, 'photo', photo);

    if (outcome.ok && outcome.path !== undefined) {
      const { error } = await supabase
        .from('clients')
        .update({ photo_path: outcome.path })
        .eq('id', clientId);

      if (error !== null) {
        warnings.push('The photograph was uploaded but could not be attached.');
      }
    } else {
      warnings.push(outcome.message ?? 'The photograph could not be uploaded.');
    }
  }

  const document = formData.get('idDocument');

  if (document instanceof File && document.size > 0) {
    const outcome = await uploadDocument('clients', clientId, 'id', document);

    if (outcome.ok && outcome.path !== undefined) {
      // Upsert, because the identity row may not exist yet when no NIN was
      // given — the document and the number are recorded independently.
      const { error } = await supabase
        .from('client_identities')
        .upsert(
          { client_id: clientId, id_document_path: outcome.path },
          { onConflict: 'client_id' },
        );

      if (error !== null) {
        warnings.push('The identity document was uploaded but could not be attached.');
      }
    } else {
      warnings.push(outcome.message ?? 'The identity document could not be uploaded.');
    }
  }

  // --- 4. The online account ---------------------------------------------
  if (login !== null) {
    const outcome = await provisionPortalAccount({
      clientId,
      loginPhone: login.loginPhone,
      temporaryPassword: login.temporaryPassword,
      fullName: input.fullName,
    });

    if (!outcome.ok) {
      // §6. The customer record stands, the client number stands, and the
      // account can be created again from their page — which resumes rather
      // than duplicates. The outcome's own message says which of those is the
      // next step.
      warnings.push(outcome.message);
      loginFailed = true;
    }
  }

  revalidatePath(ROUTES.clients);

  // A warning does not make this a failure: the client exists and holds a
  // number. The message says what is still outstanding.
  return {
    ok: true,
    clientId,
    loginRequestedButNotCreated: loginFailed,
    message:
      warnings.length > 0
        ? `${input.fullName} is registered as ${created.client_number}, but: ${warnings.join(' ')}`
        : login !== null
          ? `${input.fullName} is registered as ${created.client_number}, and can sign in with ${login.loginPhone} and the temporary password. They will be asked to change it.`
          : `${input.fullName} is registered as ${created.client_number}.`,
  };
}

/** Change a client's ordinary details. */
export async function updateClientAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    await requirePermission('clients:update');
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  const clientId = formData.get('clientId');
  const supabase = await createSupabaseServerClient();

  /*
    Which rules this submission is held to depends on the client's **current**
    state, read here and not taken from the form.

    A client whose profile is already incomplete may be completed a piece at a
    time: forty-one of the borrowers carried in from the paper register are in
    that state, `loans_require_complete_client_profile` refuses each of them a
    new loan until all six fields are present, and a form that demanded all six
    in one submission meant a staff member who had found the phone number but
    not the date of birth could save nothing. Nothing is what got saved.

    A client whose profile is complete is held to the full rules, because
    relaxing them for everybody would let an officer blank a field and quietly
    make a borrower unable to borrow. And even on the lenient path, a field
    that currently holds a value may not be emptied — checked below. Partial
    completion adds what is known; it never removes what is recorded.
  */
  const { data: current } = await supabase
    .from('clients')
    .select(
      'profile_incomplete, phone, sex, date_of_birth, occupation, village_area, district',
    )
    .eq('id', typeof clientId === 'string' ? clientId : '')
    .maybeSingle();

  const completingProfile = current?.profile_incomplete === true;

  const submitted = {
    clientId,
    fullName: formData.get('fullName'),
    sex: formData.get('sex'),
    dateOfBirth: formData.get('dateOfBirth'),
    phone: formData.get('phone'),
    alternativePhone: formData.get('alternativePhone'),
    occupation: formData.get('occupation'),
    businessType: formData.get('businessType'),
    villageArea: formData.get('villageArea'),
    district: formData.get('district'),
    notes: formData.get('notes'),
  };

  const parsed = completingProfile
    ? parseSafely(updateIncompleteClientSchema, submitted)
    : parseSafely(updateClientSchema, submitted);

  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;

  if (completingProfile && current !== null && current !== undefined) {
    // Nothing recorded may be unrecorded by the lenient path.
    const row = current as unknown as Record<string, unknown>;
    const submittedByColumn: Record<string, unknown> = {
      phone: input.phone,
      sex: input.sex,
      date_of_birth: input.dateOfBirth,
      occupation: input.occupation,
      village_area: input.villageArea,
      district: input.district,
    };

    const emptied = PROFILE_DETAILS.filter(
      (detail) =>
        row[detail.column] !== null && submittedByColumn[detail.column] === null,
    );

    if (emptied.length > 0) {
      return {
        ok: false,
        message: `This profile is being completed, so a detail already on it cannot be removed. Put back the ${describeMissingDetails(
          emptied.map((detail) => detail.field),
        )}.`,
      };
    }
  }

  // An explicit column list. Note the absence of `client_number`, `status`,
  // `profile_id` and `photo_path` — each has its own operation and capability,
  // and the database guard would refuse them here regardless.
  const { error } = await supabase
    .from('clients')
    .update({
      full_name: input.fullName,
      sex: input.sex,
      date_of_birth: input.dateOfBirth,
      phone: input.phone,
      alternative_phone: input.alternativePhone,
      occupation: input.occupation,
      business_type: input.businessType,
      village_area: input.villageArea,
      district: input.district,
      notes: input.notes,
    })
    .eq('id', input.clientId);

  if (error !== null) {
    logger.warn('Could not update a client.', { code: error.code });
    return { ok: false, message: friendlyClientError(error) };
  }

  revalidatePath(`${ROUTES.clients}/${input.clientId}`, 'layout');
  revalidatePath(ROUTES.clients);

  if (!completingProfile) {
    return { ok: true, message: 'The client record has been updated.' };
  }

  /*
    On the completion path the useful sentence is not "saved" — it is whether
    this borrower can now be given a loan.

    `loans_require_complete_client_profile` refuses a new loan while any of the
    six is missing, and until now a staff member had no way to find out how
    close they were except by trying to raise a loan and reading the refusal.
    Computed from what was written rather than re-read, so the answer is about
    this submission.
  */
  const written: Record<string, unknown> = {
    phone: input.phone,
    sex: input.sex,
    date_of_birth: input.dateOfBirth,
    occupation: input.occupation,
    village_area: input.villageArea,
    district: input.district,
  };

  const stillMissing = PROFILE_DETAILS.filter(
    (detail) => written[detail.column] === null,
  );

  return {
    ok: true,
    message:
      stillMissing.length === 0
        ? 'The client record has been updated. The profile is now complete, so this borrower can be given a new loan.'
        : `The client record has been updated. Still needed before a new loan can be issued: ${describeMissingDetails(
            stillMissing.map((detail) => detail.field),
          )}. Repayments on existing loans are unaffected.`,
  };
}

/** Correct a client's National Identification Number. Requires reading it. */
export async function updateClientIdentityAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    // Both: writing an identity number without being able to read it would be
    // a blind overwrite of evidence.
    await requirePermission('clients:view_nin');
    await requirePermission('clients:update');
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  const parsed = parseSafely(updateClientIdentitySchema, {
    clientId: formData.get('clientId'),
    nin: formData.get('nin'),
  });

  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const supabase = await createSupabaseServerClient();

  const { error } = await supabase
    .from('client_identities')
    .upsert(
      { client_id: parsed.data.clientId, nin: parsed.data.nin },
      { onConflict: 'client_id' },
    );

  if (error !== null) {
    logger.warn('Could not update a client identity.', { code: error.code });
    return {
      ok: false,
      message:
        error.code === '23505'
          ? 'That National Identification Number is already recorded against another client.'
          : friendlyClientError(error),
    };
  }

  revalidatePath(`${ROUTES.clients}/${parsed.data.clientId}`, 'layout');

  return { ok: true, message: 'The identity details have been updated.' };
}

/**
 * Change a client's status.
 *
 * The capability required depends on the status, and the decision is made by
 * the database guard rather than here — this check is the narrower of the two
 * so the error message is useful. Blacklisting needs `clients:blacklist`,
 * which only the Owner holds.
 */
export async function changeClientStatusAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  const parsed = parseSafely(changeClientStatusSchema, {
    clientId: formData.get('clientId'),
    status: formData.get('status'),
    reason: formData.get('reason'),
  });

  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const input = parsed.data;

  const required =
    input.status === 'blacklisted'
      ? 'clients:blacklist'
      : input.status === 'archived'
        ? 'clients:archive'
        : 'clients:status';

  try {
    await requirePermission(required);
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  const supabase = await createSupabaseServerClient();

  // Lifting a blacklisting also needs `clients:blacklist`, which the guard
  // enforces by inspecting the *old* status — something this action cannot see
  // without a read, and should not rely on seeing.
  const { error } = await supabase
    .from('clients')
    .update({ status: input.status, status_reason: input.reason })
    .eq('id', input.clientId);

  if (error !== null) {
    logger.warn('Could not change a client status.', { code: error.code });
    return { ok: false, message: friendlyClientError(error) };
  }

  revalidatePath(`${ROUTES.clients}/${input.clientId}`, 'layout');
  revalidatePath(ROUTES.clients);

  return { ok: true, message: 'The client status has been changed.' };
}

/**
 * Replace a client's photograph or identity document.
 *
 * The new file is uploaded **before** the database is repointed, and the old
 * object is left in place. So a failed upload leaves the record pointing at
 * the previous file, which still exists — there is no window in which the
 * database names a file that is not there.
 */
export async function replaceClientDocumentAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  let actor;
  try {
    actor = await requirePermission('clients:documents');
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  // An upload is the one path that moves bytes into storage, so it is the one
  // worth a budget even though the bucket is private and the size is checked.
  const limit = await checkActorRateLimit('uploads.document', actor.profileId);
  if (!limit.allowed) return { ok: false, message: limit.message };

  const clientId = formData.get('clientId');
  const kindRaw = formData.get('kind');
  const file = formData.get('file');

  if (typeof clientId !== 'string' || clientId === '') {
    return { ok: false, message: 'No client was named.' };
  }

  if (kindRaw !== 'photo' && kindRaw !== 'id') {
    return { ok: false, message: 'That document kind is not recognised.' };
  }

  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, message: 'Choose a file to upload.' };
  }

  if (kindRaw === 'id') {
    try {
      await requirePermission('clients:view_nin');
    } catch (error) {
      return { ok: false, message: toPublicError(error).message };
    }
  }

  const outcome = await uploadDocument('clients', clientId, kindRaw, file);

  if (!outcome.ok || outcome.path === undefined) {
    return { ok: false, message: outcome.message ?? 'The upload failed.' };
  }

  const supabase = await createSupabaseServerClient();

  const { error, data } =
    kindRaw === 'photo'
      ? await supabase
          .from('clients')
          .update({ photo_path: outcome.path })
          .eq('id', clientId)
          .select('id')
          .maybeSingle()
      : await supabase
          .from('client_identities')
          .upsert(
            { client_id: clientId, id_document_path: outcome.path },
            { onConflict: 'client_id' },
          )
          .select('client_id')
          .maybeSingle();

  if (error !== null || data === null) {
    logger.warn('Could not attach an uploaded document.', { code: error?.code });
    // The upload succeeded, so the previous file is still in place and still
    // referenced. Saying so plainly beats a generic failure.
    return {
      ok: false,
      message:
        'The file uploaded but could not be attached to the record. The previous one is still in place.',
    };
  }

  revalidatePath(`${ROUTES.clients}/${clientId}`, 'layout');

  return {
    ok: true,
    message:
      kindRaw === 'photo'
        ? 'The photograph has been replaced.'
        : 'The identity document has been replaced.',
  };
}

/** Detach the current file through the same audited row update used for replacement. */
export async function detachClientDocumentAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  const clientId = formData.get('clientId');
  const kind = formData.get('kind');
  const path = formData.get('path');

  if (
    typeof clientId !== 'string' ||
    typeof path !== 'string' ||
    (kind !== 'photo' && kind !== 'id') ||
    !path.startsWith(`clients/${clientId}/${kind}/`)
  ) {
    return { ok: false, message: 'No attachment was selected.' };
  }

  try {
    await requirePermission('clients:documents');
    if (kind === 'id') await requirePermission('clients:view_nin');
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  const supabase = await createSupabaseServerClient();
  const result =
    kind === 'photo'
      ? await supabase
          .from('clients')
          .update({ photo_path: null })
          .eq('id', clientId)
          .eq('photo_path', path)
          .select('id')
          .maybeSingle()
      : await supabase
          .from('client_identities')
          .update({ id_document_path: null })
          .eq('client_id', clientId)
          .eq('id_document_path', path)
          .select('client_id')
          .maybeSingle();

  if (result.error || !result.data) {
    return {
      ok: false,
      message: 'The attachment could not be removed. Refresh the record and try again.',
    };
  }

  revalidatePath(`${ROUTES.clients}/${clientId}`, 'layout');
  return {
    ok: true,
    message:
      kind === 'photo' ? 'Photograph removed.' : 'Identification document removed.',
  };
}

/**
 * Link a client record to a portal login.
 *
 * The one operation here that uses the privileged client, because
 * `link_client_profile` is callable only by `service_role`. That is
 * deliberate: this decides which login can read which client's data, so it
 * must not be reachable from a browser session however the request is crafted.
 * Every invariant — the client is unlinked, the profile is active and unused —
 * is checked inside the function under an advisory lock, so two concurrent
 * links cannot both pass and both commit.
 */
export async function linkClientProfileAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    await requirePermission('clients:link_auth');
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  const parsed = parseSafely(linkClientProfileSchema, {
    clientId: formData.get('clientId'),
    profileId: formData.get('profileId'),
  });

  if (!parsed.success) {
    return { ok: false, message: 'Choose a client and an account to link.' };
  }

  try {
    const admin = createSupabaseAdminClient('link a client record to a portal login');

    const { error } = await admin.rpc('link_client_profile', {
      p_client_id: parsed.data.clientId,
      p_profile_id: parsed.data.profileId,
    });

    if (error !== null) {
      logger.warn('Could not link a client to a profile.', { code: error.code });
      // These messages come from the function's own invariant checks and are
      // safe to show: each describes a state the operator can act on.
      return { ok: false, message: error.message };
    }
  } catch (error) {
    logger.error('The client linking path is unavailable.', { error });
    return {
      ok: false,
      message: 'Linking is not available. Please contact your administrator.',
    };
  }

  revalidatePath(`${ROUTES.clients}/${parsed.data.clientId}`, 'layout');

  return { ok: true, message: 'The portal login has been linked.' };
}

// ---------------------------------------------------------------------------
// Remarks
// ---------------------------------------------------------------------------

/** Add a remark. Append-only: this is the only way to write one. */
export async function createRemarkAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    await requirePermission('clients:remarks_create');
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  const parsed = parseSafely(createRemarkSchema, {
    clientId: formData.get('clientId'),
    body: formData.get('body'),
    category: formData.get('category'),
  });

  if (!parsed.success) {
    return {
      ok: false,
      message: describeFieldErrors(parsed.error.fieldErrors),
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const supabase = await createSupabaseServerClient();

  // `created_by` and `created_by_label` are absent: a trigger derives both
  // from the session, so a remark cannot be attributed to somebody else.
  const { error } = await supabase.from('client_remarks').insert({
    client_id: parsed.data.clientId,
    body: parsed.data.body,
    category: parsed.data.category,
  });

  if (error !== null) {
    logger.warn('Could not add a remark.', { code: error.code });
    return { ok: false, message: friendlyClientError(error) };
  }

  revalidatePath(`${ROUTES.clients}/${parsed.data.clientId}`, 'layout');

  return { ok: true, message: 'The remark has been added.' };
}

/**
 * Withdraw a remark by appending a retraction.
 *
 * Nothing is edited or removed: the original stays exactly as written, and a
 * new remark records that it was withdrawn and why. That is what makes the
 * history trustworthy — a remark that could be quietly reworded afterwards
 * would be worthless as evidence of what was known at the time.
 */
export async function retractRemarkAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    await requirePermission('clients:remarks_create');
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  const parsed = parseSafely(retractRemarkSchema, {
    clientId: formData.get('clientId'),
    remarkId: formData.get('remarkId'),
    body: formData.get('body'),
  });

  if (!parsed.success) {
    return {
      ok: false,
      message: 'Say why this remark is being withdrawn.',
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const supabase = await createSupabaseServerClient();

  const { error } = await supabase.from('client_remarks').insert({
    client_id: parsed.data.clientId,
    body: parsed.data.body,
    category: 'retraction',
    retracts_remark_id: parsed.data.remarkId,
  });

  if (error !== null) {
    logger.warn('Could not retract a remark.', { code: error.code });
    return { ok: false, message: friendlyClientError(error) };
  }

  revalidatePath(`${ROUTES.clients}/${parsed.data.clientId}`, 'layout');

  return { ok: true, message: 'The remark has been withdrawn.' };
}

/**
 * Register a client and go straight to their page.
 *
 * ## The notice
 *
 * Polytos Phase 3, Track A. A registration whose online account could not be
 * created is still a success — the customer exists and holds a client number,
 * which §6 requires — so this redirects, and the message `createClientAction`
 * composed is lost with the form state it was returned to. The officer then
 * reads "this customer has no online account" on a record they have just
 * asked for one on, with nothing to say the request was refused.
 *
 * So the one fact that cannot be re-derived from the record travels in the
 * address as `CLIENT_NOTICE_LOGIN_FAILED`, and the client page maps it to a
 * sentence of its own. The token is matched exactly and nothing from the URL
 * is rendered: text carried through a redirect is text whoever wrote the link
 * chose. It is declared in `portal-account-state.ts` because this module is
 * `'use server'` and may export nothing but async functions.
 */
export async function createClientAndRedirect(
  previous: ClientActionResult | undefined,
  formData: FormData,
): Promise<ClientActionResult> {
  const result = await createClientAction(previous, formData);

  if (result.ok && result.clientId !== undefined) {
    const notice =
      result.loginRequestedButNotCreated === true
        ? `?notice=${CLIENT_NOTICE_LOGIN_FAILED}`
        : '';
    redirect(`${ROUTES.clients}/${result.clientId}${notice}`);
  }

  return result;
}

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

/**
 * Turn a database error into something a person can act on.
 *
 * The guards and constraints raise messages written for exactly this purpose,
 * so `P0001` is passed through. Everything else goes through
 * `mapDatabaseError`, which never exposes SQL or a constraint name.
 */
/** A form field as text, or null when it is absent or blank. */
function asText(value: FormDataEntryValue | null): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function friendlyClientError(error: { code?: string; message?: string }): string {
  if (error.code === 'P0001' && typeof error.message === 'string') {
    return error.message;
  }

  if (error.code === '42501') {
    return 'You do not have permission to do that.';
  }

  return toPublicError(mapDatabaseError(error, 'client')).message;
}

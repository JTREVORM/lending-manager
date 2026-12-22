'use server';

/**
 * Guarantor management, as trusted server-side operations.
 *
 * Same five checks as the client actions, and the same principle: every write
 * runs as the caller, so Row Level Security and the column guards are the
 * boundary and these checks exist to produce a decent error message.
 *
 * ## Search before create
 *
 * `findGuarantorByNin` and the guarantor search exist so the registration flow
 * can offer an existing person before making a new record. That matters
 * because the same individual genuinely does guarantee several borrowers, and
 * three copies of them would mean three photographs to keep current and no way
 * to see that one person carries three obligations — which is exactly the
 * exposure a lender wants visible.
 */

import { revalidatePath } from 'next/cache';

import { ROUTES } from '@/config/app';
import { contextCan, requirePermission } from '@/lib/auth/context';
import { mapDatabaseError } from '@/lib/db-errors';
import { toPublicError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { checkActorRateLimit } from '@/lib/security/rate-limit';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { uploadDocument } from '@/lib/storage/documents';
import {
  createGuarantorSchema,
  detachGuarantorSchema,
  linkGuarantorSchema,
  replaceGuarantorPhotoSchema,
  updateGuarantorSchema,
} from '@/lib/validation/client';
import { describeFieldErrors, parseSafely } from '@/lib/validation/validate';
import type { ActionResult } from '@/lib/auth/actions';
import type { AuthContext } from '@/lib/auth/context';

/** A well-formed identifier, so a stray form field cannot become a cache key. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A guarantor the register may already hold, as the counter is shown it. */
export interface PossibleDuplicateGuarantor {
  readonly guarantorId: string;
  readonly fullName: string;
  readonly phone: string;
  readonly matchReason: 'nin' | 'phone' | 'name';
}

export interface GuarantorActionResult extends ActionResult {
  readonly guarantorId?: string;
  /**
   * Guarantors the register may already hold for the person just submitted.
   *
   * Present only on a refusal, and it is what lets the form name *which*
   * records it means rather than asserting that some exist. The registration
   * screen renders a confirmation control when this is set; see
   * `components/guarantors/guarantor-form.tsx`.
   */
  readonly possibleDuplicates?: readonly PossibleDuplicateGuarantor[];
}

/**
 * Register a guarantor, and optionally attach them to a client at once.
 *
 * The two are separate database writes with separate capabilities
 * (`guarantors:create` and `guarantors:link`), both of which the Manager
 * holds. The attachment is attempted only after the guarantor exists, and a
 * failure to attach is reported without discarding the guarantor — the person
 * is on record either way, and the attachment can be made from the client's
 * page.
 *
 * ## The photograph is offered only to a caller who may upload one
 *
 * `guarantors:documents` is held by Manager and Owner, deliberately and on
 * record (20261003000100, reaffirmed by 20261203000100 when the counter gained
 * `guarantors:create`). A Secretary/Treasurer may therefore register a
 * guarantor and may not attach their photograph, and the storage policy plus
 * the column guard on `guarantors.photo_path` both enforce it.
 *
 * Until this was fixed the registration form offered the file input to every
 * holder of `guarantors:create`, so the counter chose a photograph, the
 * database refused the object, and the screen said "… is registered, but: That
 * file could not be saved. Please try again." Trying again meant submitting the
 * form again, which registered the person a second time — which is what
 * happened in production on 17 December. Hence three changes, all of them here
 * or next to it: the field is gated, a submitted photograph the caller cannot
 * upload is reported as a permission matter rather than as a storage failure,
 * and a second registration of somebody already on record is queried before it
 * is made. `replaceGuarantorPhotoAction` below is the fourth — the retry that
 * did not exist.
 */
export async function createGuarantorAction(
  _previous: GuarantorActionResult | undefined,
  formData: FormData,
): Promise<GuarantorActionResult> {
  let actor: AuthContext;

  try {
    actor = await requirePermission('guarantors:create');
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  // The five the form asks. The six it stopped asking in December were read
  // here and dropped by the schema; reading them suggested otherwise.
  const parsed = parseSafely(createGuarantorSchema, {
    fullName: formData.get('fullName'),
    phone: formData.get('phone'),
    location: formData.get('location'),
    nin: formData.get('nin'),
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

  // --- Is this person already on record? ----------------------------------
  //
  // The same question `createClientAction` asks, by the same function family
  // and for the same reason (F6, 20261213000600): two borrowers reached the
  // production register twice because a registration could not be completed on
  // the existing file and a second one was made instead. Guarantor
  // registration was the one counter flow that never asked, and on 17 December
  // it collected the same kind of pair — one person entered twice, fifty-one
  // minutes apart, because the first attempt reported a problem with the
  // photograph and the operator read that as "it did not save".
  //
  // A question, not a wall, exactly as for clients: the operator is shown what
  // matched, ticks to say these are different people, and submits again.
  // Guarantors genuinely do share a household handset, and a rule that refused
  // the second of two brothers outright would be refusing ordinary work.
  if (formData.get('confirmNotDuplicate') !== 'yes') {
    const { data: matches, error: duplicateError } = await supabase.rpc(
      'find_possible_duplicate_guarantors',
      {
        p_full_name: input.fullName,
        p_phone: input.phone,
        p_nin: input.nin ?? null,
      },
    );

    // A failed check never blocks a registration: the duplicate it would have
    // caught is a problem, and a counter that cannot register anybody is a
    // worse one. `guarantor_duplicate_candidates()` finds the same pair
    // afterwards.
    if (duplicateError === null && matches !== null && matches.length > 0) {
      return {
        ok: false,
        message:
          matches.length === 1
            ? 'One guarantor already on record may be this person. Check it before registering a second one — a photograph that failed to save does not mean the registration failed.'
            : `${String(matches.length)} guarantors already on record may be this person. Check them before registering another.`,
        possibleDuplicates: matches.map((row) => ({
          guarantorId: row.guarantor_id,
          fullName: row.full_name,
          phone: row.phone,
          matchReason:
            row.match_reason === 'nin' || row.match_reason === 'phone'
              ? row.match_reason
              : 'name',
        })),
      };
    }
  }

  const { data: created, error: insertError } = await supabase
    .from('guarantors')
    .insert({
      full_name: input.fullName,
      phone: input.phone,
      location: input.location,
    })
    .select('id')
    .single();

  if (insertError !== null) {
    logger.warn('Could not register a guarantor.', { code: insertError.code });
    return { ok: false, message: friendlyError(insertError) };
  }

  const guarantorId = created.id;
  const warnings: string[] = [];

  if (input.nin !== null) {
    const { error } = await supabase
      .from('guarantor_identities')
      .insert({ guarantor_id: guarantorId, nin: input.nin });

    if (error !== null) {
      warnings.push(
        error.code === '23505'
          ? 'That National Identification Number is already recorded against another guarantor, so it was not saved — which means this person is now on record twice. Find the other record in the directory and merge the two.'
          : 'The National Identification Number could not be saved, so no loan this person guarantees can be approved yet. Open their record and record it again.',
      );
    }
  }

  const photo = formData.get('photo');

  if (photo instanceof File && photo.size > 0) {
    if (!contextCan(actor, 'guarantors:documents')) {
      // The form does not offer the field to this caller, so reaching here
      // means a stale page or a hand-made request. Either way the record is
      // sound and the remedy is somebody else's photograph upload, not a
      // second registration.
      warnings.push(
        "The photograph was not saved, because uploading a guarantor photograph is a Manager capability. The record is complete; ask a Manager to add the photograph from this guarantor's page. Do not register this person again.",
      );
    } else {
      const outcome = await uploadDocument('guarantors', guarantorId, 'photo', photo);

      if (outcome.ok && outcome.path !== undefined) {
        const { error } = await supabase
          .from('guarantors')
          .update({ photo_path: outcome.path })
          .eq('id', guarantorId);

        if (error !== null) {
          warnings.push(
            "The photograph was uploaded but could not be attached. Add it again from this guarantor's page.",
          );
        }
      } else {
        warnings.push(
          `${outcome.message ?? 'The photograph could not be uploaded.'} The record is saved, so add the photograph from this guarantor's page rather than registering them again.`,
        );
      }
    }
  }

  // Attaching to a client, when the flow came from a client's page.
  const clientId = formData.get('clientId');
  const relationship = formData.get('relationshipToClient');

  if (typeof clientId === 'string' && clientId !== '') {
    const link = parseSafely(linkGuarantorSchema, {
      clientId,
      guarantorId,
      relationshipToClient: relationship,
    });

    if (!link.success) {
      warnings.push(
        'The guarantor was registered but not attached: the relationship was missing.',
      );
    } else {
      const { error } = await supabase.from('client_guarantors').insert({
        client_id: link.data.clientId,
        guarantor_id: link.data.guarantorId,
        relationship_to_client: link.data.relationshipToClient,
      });

      if (error !== null) {
        warnings.push('The guarantor was registered but could not be attached.');
      } else {
        revalidatePath(`${ROUTES.clients}/${clientId}`, 'layout');
      }
    }
  }

  revalidatePath(ROUTES.guarantors);

  return {
    ok: true,
    guarantorId,
    message:
      warnings.length === 0
        ? `${input.fullName} is registered as a guarantor.`
        : `${input.fullName} is registered, but: ${warnings.join(' ')}`,
  };
}

/**
 * Add or replace a guarantor's photograph, against a record that already
 * exists.
 *
 * This is the retry path, and its absence was half of the production failure.
 * A photograph could only ever be attached in the same submission that created
 * the guarantor: the registration form rendered the file input when
 * `!editing`, the edit form rendered nothing, and the guarantor's own page
 * offered no upload. So when an upload failed the record was saved without it
 * and there was no way to try again — the only control on screen that mentioned
 * a photograph was the registration form, and using it registered the person
 * again.
 *
 * Ordered as `replaceClientDocumentAction` is, and for the same reason: the new
 * object is uploaded before the row is repointed, and the old object is left
 * alone. A failure therefore leaves the record pointing at the previous
 * photograph, which still exists. There is no moment at which the row names a
 * file that is not there.
 */
export async function replaceGuarantorPhotoAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  let actor: AuthContext;

  try {
    actor = await requirePermission('guarantors:documents');
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  // The one path here that moves bytes into storage, so it carries a budget,
  // on the same counter as client document uploads.
  const limit = await checkActorRateLimit('uploads.document', actor.profileId);
  if (!limit.allowed) return { ok: false, message: limit.message };

  const parsed = parseSafely(replaceGuarantorPhotoSchema, {
    guarantorId: formData.get('guarantorId'),
  });

  if (!parsed.success) {
    return { ok: false, message: 'That guarantor was not recognised.' };
  }

  const file = formData.get('photo');

  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, message: 'Choose a photograph to upload.' };
  }

  const { guarantorId } = parsed.data;
  const supabase = await createSupabaseServerClient();

  // Established before a byte moves. The storage policy requires the folder to
  // belong to a guarantor the caller can see, so an unknown record would be
  // refused there instead — and answered with "That file could not be saved",
  // which is precisely the sentence this whole change exists to stop producing
  // for something that is not a storage problem. Read as the caller, so a
  // record they may not see is a record that is not there.
  const { data: subject, error: lookupError } = await supabase
    .from('guarantors')
    .select('id')
    .eq('id', guarantorId)
    .maybeSingle();

  if (lookupError !== null) {
    logger.warn('Could not read a guarantor before attaching a photograph.', {
      code: lookupError.code,
    });
    return { ok: false, message: friendlyError(lookupError) };
  }

  if (subject === null) {
    return { ok: false, message: 'That guarantor is no longer on record.' };
  }

  const outcome = await uploadDocument('guarantors', guarantorId, 'photo', file);

  if (!outcome.ok || outcome.path === undefined) {
    return { ok: false, message: outcome.message ?? 'The upload failed.' };
  }

  const { data, error } = await supabase
    .from('guarantors')
    .update({ photo_path: outcome.path })
    .eq('id', guarantorId)
    .select('id')
    .maybeSingle();

  if (error !== null || data === null) {
    logger.warn('Could not attach a guarantor photograph.', { code: error?.code });
    return {
      ok: false,
      message:
        'The photograph uploaded but could not be attached to the record. Any previous one is still in place.',
    };
  }

  revalidatePath(`${ROUTES.guarantors}/${guarantorId}`);
  revalidatePath(ROUTES.guarantors);

  return { ok: true, message: 'The photograph has been saved.' };
}

/** Change a guarantor's details. */
export async function updateGuarantorAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    await requirePermission('guarantors:update');
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  const parsed = parseSafely(updateGuarantorSchema, {
    guarantorId: formData.get('guarantorId'),
    fullName: formData.get('fullName'),
    phone: formData.get('phone'),
    location: formData.get('location'),
    nin: formData.get('nin'),
    dateOfBirth: formData.get('dateOfBirth'),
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

  const { error } = await supabase
    .from('guarantors')
    /*
      The five, and the date of birth where one was supplied.

      An update that also wrote the questions the form no longer asks would
      blank them on every record that still holds them — the register would
      lose, on the first edit, exactly the history this change promised to
      keep. So `sex`, `alternative_phone`, `occupation`, `employer_name` and
      `district` are not named here at all, and the date of birth is named only
      when there is one to write.
    */
    .update({
      full_name: input.fullName,
      phone: input.phone,
      location: input.location,
      /*
        The date of birth, where one was given, and the record's own where one
        was not.

        `...(x !== null ? { c: x } : {})` rather than `c: x` because the column
        is one of the six the five-question form stopped asking for, and the
        comment above is the whole reason: writing `null` over a date already on
        file would blank it on the first edit. Blank means "leave it alone", as
        it does for the number below.

        It is here rather than beside the number because, unlike the number,
        this column is readable by anybody who may read the record at all, so
        the ordinary table update is enough and no SECURITY DEFINER function is
        needed to get past a SELECT policy.
      */
      ...(input.dateOfBirth !== null ? { date_of_birth: input.dateOfBirth } : {}),
    })
    .eq('id', input.guarantorId);

  if (error !== null) {
    logger.warn('Could not update a guarantor.', { code: error.code });
    return { ok: false, message: friendlyError(error) };
  }

  /*
    The identification number, written under `guarantors:update`.

    It used to need `guarantors:view_nin` as well — the capability to *read*
    one — and that is the defect LN260050 records. `guarantors:view_nin` is a
    Manager capability and the counter is a Secretary/Treasurer, so an officer
    who tried to supply a missing number was told "The details were saved. You
    do not have permission to change the identity number." — reported as a
    success, with the number dropped. They registered the person again fifty
    minutes later, and the loan they had already submitted has been refused for
    `guarantor_incomplete` ever since, that being the absence of this very row.

    So: recorded with the capability that may correct the rest of the record,
    which is what the policy asks for as of 20261218000200. Reading one back is
    still `guarantors:view_nin` and is not asked for here. A blank field leaves
    what is on file alone — `input.nin` is null then, and an officer who cannot
    read the number must not erase it by saving the form.

    A refusal is now reported as a refusal. A number that did not go in is the
    difference between an approvable loan and one that is stuck, so it may not
    be mentioned in passing at the end of a success.
  */
  if (input.nin !== null) {
    // Through the function rather than the table. PostgreSQL applies the
    // SELECT policy to an update that names a row, and reading a number is
    // still `guarantors:view_nin` — so an upsert from the counter is refused
    // outright, silently in the one direction that matters. The function
    // asks for `guarantors:update`, writes the number and returns nothing.
    const { error: ninError } = await supabase.rpc('record_guarantor_identification', {
      p_guarantor_id: input.guarantorId,
      p_nin: input.nin,
    });

    if (ninError !== null) {
      logger.warn('Could not record a guarantor identification number.', {
        code: ninError.code,
      });

      return {
        ok: false,
        message:
          ninError.code === '23505'
            ? 'The rest of the details were saved, but that National Identification Number is already recorded against another guarantor — so this may be the same person twice. Open the guarantor directory, find the other record, and merge the two rather than holding the number on both.'
            : 'The rest of the details were saved, but the National Identification Number was not. Try it again — a guarantor with no number on file cannot be accepted on a loan.',
      };
    }
  }

  revalidatePath(`${ROUTES.guarantors}/${input.guarantorId}`);
  revalidatePath(ROUTES.guarantors);

  /*
    And the application this was corrected from, where it was.

    The guarantor card on a loan application posts this action so that a
    missing telephone number, location or identification number can be
    supplied without leaving the screen. Without this the officer saves the record, the page
    re-renders from cache, and the blocker they just cleared is still printed
    on it — which reads as the save having failed.
  */
  const loanId = formData.get('loanId');

  if (typeof loanId === 'string' && UUID.test(loanId)) {
    revalidatePath(`${ROUTES.loans}/${loanId}/guarantors`);
    revalidatePath(`${ROUTES.loans}/${loanId}/documents`);
    revalidatePath(`${ROUTES.loans}/${loanId}`);
  }

  return { ok: true, message: 'The guarantor record has been updated.' };
}

/** Attach an existing guarantor to a client. */
export async function linkGuarantorAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    await requirePermission('guarantors:link');
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  const parsed = parseSafely(linkGuarantorSchema, {
    clientId: formData.get('clientId'),
    guarantorId: formData.get('guarantorId'),
    relationshipToClient: formData.get('relationshipToClient'),
  });

  if (!parsed.success) {
    return {
      ok: false,
      message: 'Choose a guarantor and say how they know the client.',
      fieldErrors: parsed.error.fieldErrors,
    };
  }

  const supabase = await createSupabaseServerClient();

  const { error } = await supabase.from('client_guarantors').insert({
    client_id: parsed.data.clientId,
    guarantor_id: parsed.data.guarantorId,
    relationship_to_client: parsed.data.relationshipToClient,
  });

  if (error !== null) {
    logger.warn('Could not attach a guarantor.', { code: error.code });

    // The partial unique index on (client_id, guarantor_id) WHERE active.
    if (error.code === '23505') {
      return {
        ok: false,
        message: 'That guarantor already stands for this client.',
      };
    }

    return { ok: false, message: friendlyError(error) };
  }

  revalidatePath(`${ROUTES.clients}/${parsed.data.clientId}`, 'layout');
  revalidatePath(`${ROUTES.guarantors}/${parsed.data.guarantorId}`);

  return { ok: true, message: 'The guarantor has been attached.' };
}

/**
 * Detach a guarantor from a client.
 *
 * Deactivates rather than deletes, and the database refuses to revive a
 * detached association — a new one must be made instead. That keeps the
 * history legible: Phase 4 will issue loans against these associations, and
 * "the record was deleted" is not an explanation of what the business relied
 * on at the time.
 */
export async function detachGuarantorAction(
  _previous: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    await requirePermission('guarantors:link');
  } catch (error) {
    return { ok: false, message: toPublicError(error).message };
  }

  const parsed = parseSafely(detachGuarantorSchema, {
    linkId: formData.get('linkId'),
    clientId: formData.get('clientId'),
    reason: formData.get('reason'),
  });

  if (!parsed.success) {
    return { ok: false, message: 'That association was not recognised.' };
  }

  const supabase = await createSupabaseServerClient();

  // `detached_at` and `detached_by` are absent: the guard trigger stamps both,
  // so the attribution cannot be forged or omitted.
  const { error } = await supabase
    .from('client_guarantors')
    .update({ active: false, detached_reason: parsed.data.reason })
    .eq('id', parsed.data.linkId);

  if (error !== null) {
    logger.warn('Could not detach a guarantor.', { code: error.code });
    return { ok: false, message: friendlyError(error) };
  }

  revalidatePath(`${ROUTES.clients}/${parsed.data.clientId}`, 'layout');

  return { ok: true, message: 'The guarantor has been detached.' };
}

function friendlyError(error: { code?: string; message?: string }): string {
  if (error.code === 'P0001' && typeof error.message === 'string') {
    return error.message;
  }

  if (error.code === '42501') {
    return 'You do not have permission to do that.';
  }

  return toPublicError(mapDatabaseError(error, 'guarantor')).message;
}

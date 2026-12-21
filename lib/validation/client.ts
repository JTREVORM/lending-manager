/**
 * Validation for client and guarantor input.
 *
 * Every schema here runs on the server, inside the Server Action, against the
 * raw `FormData`. The same schemas are used to shape the forms, but that is a
 * convenience: the browser's copy can be skipped entirely by anyone posting
 * directly, so nothing below is "the client-side check".
 *
 * Three principles, each with a consequence visible in the code:
 *
 *   **Identity data is never silently corrected.** A phone number is
 *   normalised, because `0771 234 567` and `+256771234567` are the same number
 *   written two ways. A National Identification Number is uppercased and has
 *   spaces removed, because that is also formatting. But a NIN of the wrong
 *   length is rejected rather than padded, and a name is not "corrected" at
 *   all beyond trimming — the business works from the card in the person's
 *   hand, and a system that quietly alters identity data produces records that
 *   match nothing.
 *
 *   **Required means required at the counter.** Fields the business genuinely
 *   collects on its paper form are required. Fields it often does not have —
 *   an alternative phone, a NIN when the card is at home, a business type for
 *   somebody who is employed — are optional, because a system that cannot
 *   record a real client until every box is full gets filled with fiction.
 *
 *   **Upper bounds everywhere.** Every string has a maximum length. Without
 *   one, a text column is an invitation to store a megabyte in a name field.
 */

import { z } from 'zod';

import {
  CLIENT_STATUSES,
  COMPOSABLE_REMARK_CATEGORIES,
  MINIMUM_CLIENT_AGE,
  NIN_PATTERN,
  SEXES,
  normalizeNin,
} from '@/lib/domain/client';
import { fullNameSchema, passwordSchema, ugandanPhoneSchema, uuidSchema } from './common';

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

/** An optional free-text field: blank becomes null rather than an empty string. */
const optionalText = (label: string, max: number) =>
  z
    .union([
      z
        .string()
        .trim()
        .max(max, `${label} cannot be longer than ${String(max)} characters.`),
      z.literal(''),
    ])
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional()
    .transform((value) => value ?? null);

/** A required free-text field, trimmed. */
const requiredText = (label: string, max: number, min = 2) =>
  z
    .string({ error: `${label} is required.` })
    .trim()
    .min(min, `${label} is required.`)
    .max(max, `${label} cannot be longer than ${String(max)} characters.`);

export const sexSchema = z.enum(SEXES, { error: 'Select female or male.' });

export const clientStatusSchema = z.enum(CLIENT_STATUSES, {
  error: 'Select a valid status.',
});

/**
 * An optional alternative phone number.
 *
 * Optional, and normalised when present. The "must differ from the primary"
 * rule is applied at the object level, where both numbers are in view.
 */
export const optionalUgandanPhoneSchema = z
  .union([ugandanPhoneSchema, z.literal('')])
  .transform((value) => (value === '' ? null : value))
  .nullable()
  .optional()
  .transform((value) => value ?? null);

/**
 * A National Identification Number.
 *
 * Normalised (spaces removed, uppercased) and then checked for shape. The
 * normalisation is applied before validation so that a number read aloud and
 * typed `cm 9105 1234 abcd` is accepted, while `CM123` is still refused.
 */
export const ninSchema = z
  .string({ error: 'Enter the National Identification Number.' })
  .trim()
  .transform(normalizeNin)
  .refine((value) => NIN_PATTERN.test(value), {
    message:
      'A NIN is 14 characters: CM or CF followed by twelve letters or digits. Check the card.',
  });

export const optionalNinSchema = z
  .union([ninSchema, z.literal('')])
  .transform((value) => (value === '' ? null : value))
  .nullable()
  .optional()
  .transform((value) => value ?? null);

/**
 * A date of birth, as an ISO date string from a date input.
 *
 * Both bounds are checked here as well as in the database. The lower bound
 * catches a mistyped year — a client born in 1890 is a typo, not a customer —
 * and the upper enforces the borrowing age with a message that says what the
 * rule is, rather than failing an opaque database constraint at the counter.
 *
 * ## Why this takes a subject
 *
 * The same date, the same bounds and the same eighteen years are asked of a
 * guarantor by `20261221000100`, which refuses an approval whose guarantors
 * include somebody whose age the business does not know. A guarantor told
 * "a client must be at least 18" would reasonably wonder which client, so the
 * noun is a parameter and the rule is not written twice.
 */
export function dateOfBirthSchemaFor(subject: 'client' | 'guarantor') {
  return z
    .string({ error: 'Enter the date of birth.' })
    .trim()
    .min(1, 'Enter the date of birth.')
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the date of birth as YYYY-MM-DD.')
    .refine(
      (value) => {
        // `Date.parse` is not enough on its own: JavaScript rolls an impossible
        // day over rather than rejecting it, so `1990-02-30` parses happily and
        // becomes 2 March. Silently recording a different date of birth than the
        // one submitted is exactly the quiet corruption of identity data this
        // module exists to prevent — so the parsed date is read back and its
        // components must match what was given.
        const parsed = new Date(`${value}T00:00:00Z`);

        if (Number.isNaN(parsed.getTime())) return false;

        const [year, month, day] = value.split('-').map(Number);

        return (
          parsed.getUTCFullYear() === year &&
          parsed.getUTCMonth() + 1 === month &&
          parsed.getUTCDate() === day
        );
      },
      { message: 'That is not a real date. Check the day and month.' },
    )
    .refine(
      (value) => {
        const born = new Date(`${value}T00:00:00Z`);
        return born.getUTCFullYear() >= 1900;
      },
      { message: 'Check the year of birth.' },
    )
    .refine(
      (value) => {
        // Compared against today in Kampala, because that is the day the person
        // is standing at the counter. Comparing in UTC would turn away an
        // eighteenth birthday for the first three hours of the day.
        const born = new Date(`${value}T00:00:00Z`);
        const today = new Date();
        const kampalaToday = new Date(today.getTime() + 3 * 60 * 60 * 1000);

        const eighteenth = new Date(born);
        eighteenth.setUTCFullYear(eighteenth.getUTCFullYear() + MINIMUM_CLIENT_AGE);

        return eighteenth <= kampalaToday;
      },
      {
        message: `A ${subject} must be at least ${String(MINIMUM_CLIENT_AGE)} years old.`,
      },
    );
}

export const dateOfBirthSchema = dateOfBirthSchemaFor('client');

/**
 * The same date of birth, asked of a guarantor.
 *
 * Not on the registration form — that asks five questions and this is not one
 * of them. It is asked for on the loan workbench, where `guarantor_age_unknown`
 * reports that an approval is waiting for it.
 */
export const guarantorDateOfBirthSchema = dateOfBirthSchemaFor('guarantor');

// ---------------------------------------------------------------------------
// Clients
// ---------------------------------------------------------------------------

/**
 * Registering a client.
 *
 * `client_number` is absent by design: it is minted by the database, and a
 * schema that accepted one would imply a caller could choose it.
 */
export const createClientSchema = z
  .object({
    fullName: fullNameSchema,
    sex: sexSchema,
    dateOfBirth: dateOfBirthSchema,

    phone: ugandanPhoneSchema,
    alternativePhone: optionalUgandanPhoneSchema,

    occupation: requiredText('Occupation', 80),
    businessType: optionalText('Business type', 80),

    villageArea: requiredText('Village or area', 80),
    district: requiredText('District', 60),

    nin: optionalNinSchema,
    notes: optionalText('Notes', 2000),
  })
  .refine((value) => value.alternativePhone !== value.phone, {
    message: 'The alternative number is the same as the main number.',
    path: ['alternativePhone'],
  });

export type CreateClientInput = z.infer<typeof createClientSchema>;

/**
 * Editing a client.
 *
 * Note which fields are *not* here: `clientNumber`, `status`, `profileId`,
 * `photoPath`. Each is changed through its own narrower operation with its own
 * capability, so a general edit form cannot reach them. That is the allowlist
 * the specification asks for, expressed as a type rather than as a filter
 * somebody has to remember to apply.
 *
 * `nin` is present but handled separately in the action: writing it requires
 * `clients:view_nin`, which the Secretary/Treasurer who may use this form does
 * not hold.
 */
export const updateClientSchema = z
  .object({
    clientId: uuidSchema,

    fullName: fullNameSchema,
    sex: sexSchema,
    dateOfBirth: dateOfBirthSchema,

    phone: ugandanPhoneSchema,
    alternativePhone: optionalUgandanPhoneSchema,

    occupation: requiredText('Occupation', 80),
    businessType: optionalText('Business type', 80),

    villageArea: requiredText('Village or area', 80),
    district: requiredText('District', 60),

    notes: optionalText('Notes', 2000),
  })
  .refine((value) => value.alternativePhone !== value.phone, {
    message: 'The alternative number is the same as the main number.',
    path: ['alternativePhone'],
  });

export type UpdateClientInput = z.infer<typeof updateClientSchema>;

/** Blank becomes null; anything present is held to the full rule. */
const asOptional = <Schema extends z.ZodType<string>>(schema: Schema) =>
  z
    .union([schema, z.literal('')])
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional()
    .transform((value) => value ?? null);

/**
 * Editing a client whose profile is **already** incomplete.
 *
 * The six fields `profile_incomplete` is generated from — phone, sex, date of
 * birth, occupation, village or area, district — may be left blank here. Every
 * other rule is unchanged, and a value that *is* given is held to exactly the
 * same standard as on the full form: a malformed phone number or an impossible
 * date is still refused.
 *
 * ## Why this exists
 *
 * Forty-one of the forty-eight borrowers carried in from the paper register
 * have an incomplete profile, and `loans_require_complete_client_profile`
 * refuses a new loan to each of them until all six are present. The only form
 * for filling them in required all six in one submission, so a staff member
 * who had found the borrower's phone number but not their date of birth could
 * save nothing at all. The work could not be done a piece at a time, so it was
 * not done; one officer registered a second client record instead, which is
 * the duplicate still in the register.
 *
 * ## Why it is not simply the ordinary form relaxed
 *
 * Because that would let an officer blank a field on a borrower whose profile
 * is complete, and quietly make them unable to borrow. Which schema applies is
 * decided in the action from the client's **current** state, and the action
 * separately refuses emptying a field that holds a value. Partial completion
 * is a way to add what is known, never a way to remove what is recorded.
 */
export const updateIncompleteClientSchema = z
  .object({
    clientId: uuidSchema,

    fullName: fullNameSchema,
    sex: asOptional(sexSchema),
    dateOfBirth: asOptional(dateOfBirthSchema),

    phone: optionalUgandanPhoneSchema,
    alternativePhone: optionalUgandanPhoneSchema,

    occupation: optionalText('Occupation', 80),
    businessType: optionalText('Business type', 80),

    villageArea: optionalText('Village or area', 80),
    district: optionalText('District', 60),

    notes: optionalText('Notes', 2000),
  })
  .refine(
    (value) => value.alternativePhone === null || value.alternativePhone !== value.phone,
    {
      message: 'The alternative number is the same as the main number.',
      path: ['alternativePhone'],
    },
  );

export type UpdateIncompleteClientInput = z.infer<typeof updateIncompleteClientSchema>;

/** Correcting a client's identity data. Requires `clients:view_nin`. */
export const updateClientIdentitySchema = z.object({
  clientId: uuidSchema,
  nin: optionalNinSchema,
});

/**
 * Changing a client's status.
 *
 * The reason requirement is conditional, matching the database constraint: a
 * restriction must say why, an ordinary state need not. Checked at the object
 * level because it depends on the status chosen.
 */
export const changeClientStatusSchema = z
  .object({
    clientId: uuidSchema,
    status: clientStatusSchema,
    reason: optionalText('Reason', 500),
  })
  .refine(
    (value) =>
      !['suspended', 'blacklisted'].includes(value.status) ||
      (value.reason !== null && value.reason.trim().length >= 3),
    {
      message: 'Say why. This is recorded against the client permanently.',
      path: ['reason'],
    },
  );

export type ChangeClientStatusInput = z.infer<typeof changeClientStatusSchema>;

/** Searching and filtering the client directory. */
export const clientSearchSchema = z.object({
  // Short enough to be a search box, long enough for a full name.
  query: z
    .union([z.string().trim().max(120), z.literal('')])
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional()
    .transform((value) => value ?? null),
  status: z
    .union([clientStatusSchema, z.literal('')])
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional()
    .transform((value) => value ?? null),
  /**
   * Narrow the register to profiles a new loan cannot yet be issued against.
   *
   * `loans_require_complete_client_profile` refuses a new loan while any of
   * phone, sex, date of birth, occupation, village or area and district is
   * missing. Forty-one of the forty-eight borrowers carried in from the paper
   * register are in that state, `public.client_incomplete_profiles` has listed
   * them since the cutover, and no screen read it — so the only way to find
   * out was to raise a loan and be refused at the counter. This is the filter
   * that answers the question before a borrower is standing there.
   */
  profile: z
    .union([z.literal('incomplete'), z.literal('')])
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional()
    .transform((value) => value ?? null),
  page: z.coerce.number().int().min(1).max(10_000).optional().default(1),
});

export type ClientSearchInput = z.infer<typeof clientSearchSchema>;

/** Linking a client to a portal login. Owner-only. */
export const linkClientProfileSchema = z.object({
  clientId: uuidSchema,
  profileId: uuidSchema,
});

// ---------------------------------------------------------------------------
// Online accounts
//
// Phase 3 §3 and §5. Giving a customer a login is deliberately *not* part of
// `createClientSchema`: an officer who does not tick the box must be able to
// register a customer exactly as before, and a schema that carried optional
// login fields would let a typo in a password block a valid registration.
//
// So the request is two schemas rather than one. The checkbox is parsed on its
// own; the credential block is parsed only when the box is ticked, and then
// strictly. The field names it reports — `loginPhone`, `temporaryPassword` —
// are the names the form uses, so the errors land on the right inputs.
// ---------------------------------------------------------------------------

export {
  clientLoginBlockSchema,
  clientLoginRequestedSchema,
  type ClientLoginBlockInput,
} from './client-login';

/** Giving an already-registered customer an online account. §5. */
export const createClientLoginSchema = z.object({
  clientId: uuidSchema,
  loginPhone: ugandanPhoneSchema,
  temporaryPassword: passwordSchema,
});

/**
 * Assisted password recovery. §5 and §10.
 *
 * There is no self-service reset: a customer's authentication address is
 * derived from their phone number under `.invalid`, which can never receive
 * mail, so nothing can be emailed to them. An officer issues a temporary
 * password in person and the account is forced to change it at next sign-in.
 * The password is never stored, never logged and never shown again.
 */
export const resetClientLoginPasswordSchema = z.object({
  clientId: uuidSchema,
  temporaryPassword: passwordSchema,
});

/**
 * Turning portal access off and on again. §5.
 *
 * An explicit two-valued choice rather than a checkbox: this arrives from a
 * button, and a missing field must not be read as "deactivate".
 */
export const setClientPortalAccessSchema = z.object({
  clientId: uuidSchema,
  access: z.enum(['enable', 'disable'], {
    error: 'Choose whether to enable or disable online access.',
  }),
});

// ---------------------------------------------------------------------------
// Remarks
// ---------------------------------------------------------------------------

export const remarkCategorySchema = z.enum(COMPOSABLE_REMARK_CATEGORIES, {
  error: 'Select a category.',
});

export const createRemarkSchema = z.object({
  clientId: uuidSchema,
  // The lower bound is deliberate: a two-character remark is a mis-click, and
  // this table cannot be edited afterwards.
  body: z
    .string({ error: 'Write the remark.' })
    .trim()
    .min(3, 'Write at least a few words. A remark cannot be edited later.')
    .max(2000, 'A remark cannot be longer than 2000 characters.'),
  category: remarkCategorySchema,
});

export type CreateRemarkInput = z.infer<typeof createRemarkSchema>;

export const retractRemarkSchema = z.object({
  clientId: uuidSchema,
  remarkId: uuidSchema,
  body: z
    .string({ error: 'Say why this is being withdrawn.' })
    .trim()
    .min(3, 'Say why this is being withdrawn.')
    .max(2000, 'A retraction cannot be longer than 2000 characters.'),
});

// ---------------------------------------------------------------------------
// Guarantors
// ---------------------------------------------------------------------------

/**
 * Registering a guarantor: the five the business asked for.
 *
 * Who they are, how to reach them, where they are, how the business knows
 * they are that person, and — where the registration is attached to somebody
 * — what they are to them. Eleven questions were asked before, and the six
 * that went are the ones no rule in this system reads: a guarantor's sex,
 * date of birth, second telephone number, district, occupation and employer
 * were collected, stored and never consulted by the approval, the schedule,
 * the recovery or any report.
 *
 * The columns stay, and the records that hold those answers keep them. What
 * changed is that a counter is no longer asked for them, and nothing refuses
 * a guarantor for the want of one.
 *
 * The identification is one of the five and is asked for every time, because
 * `validate_loan_for_approval_internal` refuses a loan guaranteed by somebody
 * the business cannot identify: copying the number at the counter is cheaper
 * than discovering it at the decision.
 *
 * It is nevertheless optional *in this schema*, and that is deliberate rather
 * than a softening. The number is held in `guarantor_identities` and read
 * only with `guarantors:view_nin`, so an officer who may register a guarantor
 * but may not read one back sees a blank field on an edit; making it required
 * would mean that officer could not correct a telephone number without
 * retyping a number they are not allowed to see, and a blank submission would
 * erase what is on file. Blank therefore means "leave what is there alone".
 * The refusal lives at approval, where the register can be checked.
 */
export const createGuarantorSchema = z.object({
  fullName: fullNameSchema,
  phone: ugandanPhoneSchema,
  location: requiredText('Location', 120),
  nin: optionalNinSchema,
});

export type CreateGuarantorInput = z.infer<typeof createGuarantorSchema>;

/**
 * Editing a guarantor's own record.
 *
 * The five of `createGuarantorSchema`, plus a date of birth that registration
 * does not ask for.
 *
 * ## Why the date of birth is on the edit and not the registration
 *
 * Exactly the reason the identification number is required at approval and
 * optional here. `guarantor_age_unknown` refuses a loan whose guarantors
 * include somebody whose age the business cannot confirm, so the date has to
 * exist by the time anybody decides; but asking for it at the counter would
 * make the five questions six, and it is wanted for the guarantors who go on
 * to stand behind a loan rather than for all of them.
 *
 * Blank means "leave what is on file alone", as it does for the number. A
 * value that *is* given is held to the same standard as a client's: a real
 * date, in this century or the last, of somebody at least eighteen — said in a
 * sentence here rather than surfacing as `guarantors_date_of_birth_adult`.
 */
export const updateGuarantorSchema = createGuarantorSchema.safeExtend({
  guarantorId: uuidSchema,
  dateOfBirth: asOptional(guarantorDateOfBirthSchema),
});

/**
 * Attaching a guarantor to a client.
 *
 * The relationship is required and is recorded per association rather than on
 * the guarantor, because the same person is a brother to one client and a
 * business partner to another.
 */
export const linkGuarantorSchema = z.object({
  clientId: uuidSchema,
  guarantorId: uuidSchema,
  relationshipToClient: requiredText('Relationship to the borrower', 60),
});

export const detachGuarantorSchema = z.object({
  linkId: uuidSchema,
  clientId: uuidSchema,
  reason: optionalText('Reason', 300),
});

/**
 * Replacing a guarantor's photograph after the fact.
 *
 * The file itself is validated by `uploadDocument`, which is the only place
 * that can read its first bytes; all this asks is that the record named is a
 * record.
 */
export const replaceGuarantorPhotoSchema = z.object({
  guarantorId: uuidSchema,
});

export const guarantorSearchSchema = z.object({
  query: z
    .union([z.string().trim().max(120), z.literal('')])
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional()
    .transform((value) => value ?? null),
  page: z.coerce.number().int().min(1).max(10_000).optional().default(1),
});

// ---------------------------------------------------------------------------
// Uploads
// ---------------------------------------------------------------------------

/** 5 MiB. A phone photograph is well under this; a scanned PDF can approach it. */
export {
  MAX_UPLOAD_BYTES,
  ALLOWED_PHOTO_MIME_TYPES,
  ALLOWED_DOCUMENT_MIME_TYPES,
  isAllowedPhotoMimeType,
  isAllowedDocumentMimeType,
  type AllowedPhotoMimeType,
} from '@/lib/storage/file-limits';

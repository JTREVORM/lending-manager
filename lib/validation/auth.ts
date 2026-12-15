/**
 * Validation for the authentication and user-administration surfaces.
 *
 * As in Phase 1, these schemas are shared between the form and the Server
 * Action, so a rule cannot hold in one and not the other. Everything is
 * re-validated server-side regardless of what the browser did.
 */

import { z } from 'zod';

import {
  fullNameSchema,
  optionalEmailSchema,
  passwordSchema,
  profileStatusSchema,
  roleKeySchema,
  ugandanPhoneSchema,
  uuidSchema,
} from './common';

/**
 * The password rules live in `./common`, with the other primitives shared
 * between this module and `./client`.
 *
 * Re-exported here because this is where every caller has always found them,
 * and because a staff password and a customer's temporary password are the
 * same rule — moving them apart would be how the two drift. The move itself
 * was a bundle decision: a Client Component that needs only the number should
 * not pull the staff-administration schemas into its chunk, and
 * `./client` importing `./auth` for one schema put them in the borrower
 * register's chunk as well.
 */
export { MIN_PASSWORD_LENGTH, passwordSchema } from './common';

/**
 * The sign-in form.
 *
 * The identifier is deliberately NOT validated as a phone number here. A
 * validation message distinguishing "that is not a phone number" from "those
 * details are wrong" would be the start of an enumeration oracle, and the
 * sign-in action returns one generic failure for every cause. The only check
 * is that something was typed.
 */
export const signInSchema = z.object({
  identifier: z
    .string({ error: 'Enter your phone number.' })
    .trim()
    .min(1, 'Enter your phone number.')
    .max(60, 'That does not look like a phone number.'),
  password: z.string({ error: 'Enter your password.' }).min(1, 'Enter your password.'),
});

export type SignInInput = z.input<typeof signInSchema>;

/** Changing one's own password. */
export const changePasswordSchema = z
  .object({
    currentPassword: z
      .string({ error: 'Enter your current password.' })
      .min(1, 'Enter your current password.'),
    newPassword: passwordSchema,
    confirmPassword: z.string({ error: 'Confirm your new password.' }).min(1),
  })
  .superRefine((value, ctx) => {
    if (value.newPassword !== value.confirmPassword) {
      ctx.addIssue({
        code: 'custom',
        path: ['confirmPassword'],
        message: 'The two passwords do not match.',
      });
    }

    if (value.newPassword === value.currentPassword) {
      ctx.addIssue({
        code: 'custom',
        path: ['newPassword'],
        message: 'Choose a password different from your current one.',
      });
    }
  });

export type ChangePasswordInput = z.input<typeof changePasswordSchema>;

/**
 * Replacing an administrator-issued temporary password.
 *
 * The same two new-password fields and the same `passwordSchema` as the
 * voluntary change above, with the current password deliberately absent.
 *
 * ## Why the field is absent rather than optional
 *
 * A user who has just signed in with a temporary password has already proved
 * they know it — that sign-in *was* the proof, moments ago, and the server
 * re-checks how recently it happened before it accepts this shape at all (see
 * `lib/auth/password-change-mode.ts`). Asking for it a second time on the
 * screen they were forced onto is not a second check; it is the same check,
 * re-run against a password the interface is about to invalidate.
 *
 * Making it optional on one schema would have been the smaller diff and the
 * worse design: a single schema that sometimes requires the current password
 * can be satisfied without it by anybody who can post a form, and the
 * decision about which rule applies would move from the server to the shape
 * of the request. Two schemas means the server chooses which one to parse,
 * and a request cannot choose for it.
 *
 * The "different from your current password" rule is not restated here, for
 * the same reason: this workflow never receives the current password, so it
 * has nothing to compare against. Supabase Auth refuses an unchanged password
 * itself, and that refusal is reported through the normal update failure.
 */
export const replaceTemporaryPasswordSchema = z
  .object({
    newPassword: passwordSchema,
    confirmPassword: z.string({ error: 'Confirm your new password.' }).min(1),
  })
  .superRefine((value, ctx) => {
    if (value.newPassword !== value.confirmPassword) {
      ctx.addIssue({
        code: 'custom',
        path: ['confirmPassword'],
        message: 'The two passwords do not match.',
      });
    }
  });

export type ReplaceTemporaryPasswordInput = z.input<
  typeof replaceTemporaryPasswordSchema
>;

/**
 * Creating a staff account.
 *
 * `roleKey` is validated as one of the known roles here; whether the acting
 * administrator may actually grant *that* role is a separate, authoritative
 * check made by the database trigger, because it depends on who is asking.
 */
export const createStaffUserSchema = z.object({
  fullName: fullNameSchema,
  phone: ugandanPhoneSchema,
  email: optionalEmailSchema,
  roleKey: roleKeySchema,
  temporaryPassword: passwordSchema,
});

export type CreateStaffUserInput = z.input<typeof createStaffUserSchema>;

/** Editing another user's contact details. Never their role or status. */
export const updateUserDetailsSchema = z.object({
  profileId: uuidSchema,
  fullName: fullNameSchema,
  email: optionalEmailSchema,
});

export type UpdateUserDetailsInput = z.input<typeof updateUserDetailsSchema>;

/** Editing one's own contact details. The profile comes from the session. */
export const updateOwnDetailsSchema = z.object({
  fullName: fullNameSchema,
  email: optionalEmailSchema,
});

export type UpdateOwnDetailsInput = z.input<typeof updateOwnDetailsSchema>;

/**
 * Changing an account's status.
 *
 * `archived` is excluded: archiving is a retention decision with consequences
 * beyond access, and Phase 2 only needs to turn access on and off.
 */
export const setUserStatusSchema = z.object({
  profileId: uuidSchema,
  status: profileStatusSchema.refine(
    (value) => value === 'active' || value === 'suspended' || value === 'inactive',
    'Choose active, inactive or suspended.',
  ),
});

export type SetUserStatusInput = z.input<typeof setUserStatusSchema>;

export const assignRoleSchema = z.object({
  profileId: uuidSchema,
  roleKey: roleKeySchema,
});

export type AssignRoleInput = z.input<typeof assignRoleSchema>;

export const revokeRoleSchema = assignRoleSchema;

/** Issuing a temporary password for another user. */
export const resetUserPasswordSchema = z.object({
  profileId: uuidSchema,
  temporaryPassword: passwordSchema,
});

export type ResetUserPasswordInput = z.input<typeof resetUserPasswordSchema>;

/** Filters on the user directory. */
export const userDirectoryFilterSchema = z.object({
  search: z.string().trim().max(80).optional(),
  role: z.union([roleKeySchema, z.literal('all')]).default('all'),
  status: z.union([profileStatusSchema, z.literal('all')]).default('all'),
});

export type UserDirectoryFilter = z.output<typeof userDirectoryFilterSchema>;

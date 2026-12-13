import { z } from 'zod';

import { passwordSchema, ugandanPhoneSchema } from './common';

/**
 * A checkbox.
 *
 * An unchecked box sends nothing at all, so `null` and `undefined` are false
 * rather than missing. Anything present is true, which is what a browser's
 * `value="on"` means.
 */
const checkbox = z
  .union([z.string(), z.null(), z.undefined()])
  .optional()
  .transform((value) => value !== null && value !== undefined && value !== '');

/** Did the officer ask for an online account? Read before anything else. */
export const clientLoginRequestedSchema = z.object({
  createLogin: checkbox,
});

/**
 * The credential block, validated only when the box is ticked.
 *
 * The phone number is separate from the customer's registered number on
 * purpose. It is prefilled from it — the same number is the right answer
 * nearly every time — but a customer whose registered number belongs to a
 * relative, or who has two lines, signs in with the one they actually hold.
 * Forcing them to be the same would mean changing the customer's identity
 * record in order to fix a login, which is exactly backwards.
 */
export const clientLoginBlockSchema = z.object({
  loginPhone: ugandanPhoneSchema,
  temporaryPassword: passwordSchema,
});

export type ClientLoginBlockInput = z.infer<typeof clientLoginBlockSchema>;

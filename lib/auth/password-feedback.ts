/**
 * What a password form can say while somebody is still typing.
 *
 * The Lovable design shows the requirements as a ticked list beneath the
 * field, filling in as the password is typed rather than turning into an
 * error after a refused submission. This is the reading behind that list: a
 * pure function of the two or three boxes, with no state of its own.
 *
 * The rules themselves are not restated here. The length and both character
 * expressions are imported from `passwordSchema`'s own module, so the list a
 * user reads cannot drift from the check the server makes — if the policy
 * moves, the list moves with it.
 *
 * Leaked-password rejection is a separate control, configured in Supabase;
 * nothing here claims to do it.
 */
import {
  MIN_PASSWORD_LENGTH,
  PASSWORD_NUMBER,
  PASSWORD_SPECIAL_CHARACTER,
  passwordLength,
} from '@/lib/validation/common';

export interface PasswordFeedback {
  /** Long enough. */
  readonly length: boolean;
  /** Contains a digit. */
  readonly number: boolean;
  /** Contains a special character. */
  readonly specialCharacter: boolean;
  /** Null until the confirmation box has something in it. */
  readonly confirmation: boolean | null;
  /** Null until both the current and the new box have something in them. */
  readonly different: boolean | null;
}

export function passwordFeedback(
  password: string,
  confirmation: string,
  currentPassword = '',
): PasswordFeedback {
  return {
    length: passwordLength(password) >= MIN_PASSWORD_LENGTH,
    number: PASSWORD_NUMBER.test(password),
    specialCharacter: PASSWORD_SPECIAL_CHARACTER.test(password),
    confirmation: confirmation.length === 0 ? null : password === confirmation,
    different:
      currentPassword.length === 0 || password.length === 0
        ? null
        : password !== currentPassword,
  };
}

/**
 * Whether the three requirements are all met.
 *
 * What the submit button is disabled on. Deliberately *only* the three
 * composition rules: confirmation and "different from the current one" are
 * reported separately, and a form that also waits on those decides for itself
 * whether to do so.
 */
export function passwordRequirementsMet(feedback: PasswordFeedback): boolean {
  return feedback.length && feedback.number && feedback.specialCharacter;
}

export { MIN_PASSWORD_LENGTH };

/**
 * What a password form can say while somebody is still typing.
 *
 * The redesign asks for the requirements to be shown as a ticked list that
 * fills in as the password is typed, rather than as a sentence underneath it
 * that only turns into an error after a refused submission. That is an
 * interface change and this is all of it: a pure reading of the two boxes.
 *
 * **The policy itself is unchanged.** The reference design shipped a six
 * character minimum with a digit and a punctuation rule; production requires
 * twelve characters and nothing else, the project's own Supabase Auth policy
 * is set to the same twelve, and weakening either would weaken every account
 * that exists. So the list has one requirement in it, which is the one the
 * server enforces — `passwordSchema` in `lib/validation/common.ts` — and the
 * form cannot drift from it, because the figure is imported rather than
 * written out.
 *
 * Leaked-password rejection is a separate control, configured in Supabase and
 * deliberately left as it is; nothing here claims to do it.
 */
import { MIN_PASSWORD_LENGTH } from '@/lib/validation/common';

export interface PasswordFeedback {
  /** The one rule: long enough. */
  readonly length: boolean;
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
    length: password.length >= MIN_PASSWORD_LENGTH,
    confirmation: confirmation.length === 0 ? null : password === confirmation,
    different:
      currentPassword.length === 0 || password.length === 0
        ? null
        : password !== currentPassword,
  };
}

export { MIN_PASSWORD_LENGTH };

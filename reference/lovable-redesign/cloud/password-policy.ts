import { z } from 'zod';

export const MIN_PASSWORD_LENGTH = 6;
export const PASSWORD_HINT = 'At least 6 characters, including one number and one special character.';
const PASSWORD_NUMBER = /[0-9]/;
const PASSWORD_SPECIAL_CHARACTER = /[^\p{L}\p{N}\s]/u;

export function passwordFeedback(password: string, confirmation: string) {
  return {
    length: password.length >= MIN_PASSWORD_LENGTH,
    number: PASSWORD_NUMBER.test(password),
    specialCharacter: PASSWORD_SPECIAL_CHARACTER.test(password),
    confirmation: confirmation.length === 0 ? null : password === confirmation,
  };
}

export const passwordSchema = z.string({ error: 'Enter a password.' })
  .min(MIN_PASSWORD_LENGTH, PASSWORD_HINT)
  .max(72, 'Passwords cannot be longer than 72 characters.')
  .regex(PASSWORD_NUMBER, 'Include at least one number.')
  .regex(PASSWORD_SPECIAL_CHARACTER, 'Include at least one special character.');

export const passwordChangeInputSchema = z.object({
  currentPassword: z.string().optional(),
  newPassword: passwordSchema,
  confirmPassword: z.string().min(1, 'Confirm your new password.'),
}).superRefine((value, ctx) => {
  if (value.newPassword !== value.confirmPassword) {
    ctx.addIssue({ code: 'custom', path: ['confirmPassword'], message: 'The two passwords do not match.' });
  }
  if (value.currentPassword && value.newPassword === value.currentPassword) {
    ctx.addIssue({ code: 'custom', path: ['newPassword'], message: 'Choose a password different from your current one.' });
  }
});

export const PWNED_PASSWORD_MESSAGE = 'This password is too common and has appeared in data leaks. Choose a less predictable one (for example, avoid names with @123).';

export function passwordDestination(roles: readonly string[]): string {
  return roles.includes('client') ? '/portal' : '/';
}

export async function completePasswordChange(
  input: z.output<typeof passwordChangeInputSchema>,
  forced: boolean,
  roles: readonly string[],
  steps: {
    update: (password: string, currentPassword?: string) => Promise<boolean | 'pwned'>;
    confirm: () => Promise<boolean>;
  },
) {
  if (!forced && !input.currentPassword) {
    return { ok: false, message: 'Enter your current password.', fieldErrors: { currentPassword: ['Enter your current password.'] } as Record<string, string[]> };
  }
  const updated = await steps.update(input.newPassword, forced ? undefined : input.currentPassword);
  if (updated === 'pwned') {
    return { ok: false, message: PWNED_PASSWORD_MESSAGE, fieldErrors: { newPassword: [PWNED_PASSWORD_MESSAGE] } as Record<string, string[]> };
  }
  if (!updated) {
    return { ok: false, message: 'Your password was not accepted. Check the password requirements and try again.' };
  }
  if (!await steps.confirm()) {
    return { ok: false, message: 'Your password changed, but access could not be unlocked. Sign in with your new password and contact your administrator.' };
  }
  return { ok: true, message: 'Your password has been changed.', redirectTo: passwordDestination(roles) };
}

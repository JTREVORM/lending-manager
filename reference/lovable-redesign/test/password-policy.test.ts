import { describe, expect, it, vi } from 'vitest';
import { passwordSchema, passwordChangeInputSchema, completePasswordChange, passwordFeedback } from '@/cloud/password-policy';
import { createStaffUserSchema, resetUserPasswordSchema } from '@/lib/validation/auth';
import { createClientLoginSchema, resetClientLoginPasswordSchema } from '@/lib/validation/client';

const input = { newPassword: 'Abcd1!', confirmPassword: 'Abcd1!' };

describe('live password feedback', () => {
  it('checks the length as soon as six characters are entered and unchecks on deletion', () => {
    expect(passwordFeedback('Abcde', '').length).toBe(false);
    expect(passwordFeedback('Abcdef', '').length).toBe(true);
  });
  it('checks the number independently of the length and symbol', () => {
    expect(passwordFeedback('1', '')).toMatchObject({ length: false, number: true, specialCharacter: false });
    expect(passwordFeedback('Abcdef!', '').number).toBe(false);
  });
  it('checks a special character but not whitespace', () => {
    expect(passwordFeedback('!', '').specialCharacter).toBe(true);
    expect(passwordFeedback('Abcd1 ', '').specialCharacter).toBe(false);
  });
  it('withholds matching feedback until confirmation typing begins', () => {
    expect(passwordFeedback('Abcd1!', '').confirmation).toBeNull();
    expect(passwordFeedback('', '').confirmation).toBeNull();
  });
  it('reports mismatch while typing and matches when the passwords become equal', () => {
    expect(passwordFeedback('Abcd1!', 'Abcd1').confirmation).toBe(false);
    expect(passwordFeedback('Abcd1!', 'Abcd1!').confirmation).toBe(true);
  });
  it('rechecks confirmation when the new password changes', () => {
    expect(passwordFeedback('Abcd2!', 'Abcd1!').confirmation).toBe(false);
  });
});

describe('approved password rules', () => {
  it('accepts exactly six characters containing a number and symbol', () => {
    expect(passwordSchema.safeParse('Abcd1!').success).toBe(true);
  });
  it('refuses fewer than six characters', () => {
    expect(passwordSchema.safeParse('Abc1!').success).toBe(false);
  });
  it('requires a number', () => {
    expect(passwordSchema.safeParse('Abcde!').success).toBe(false);
  });
  it('requires a special character, not whitespace', () => {
    expect(passwordSchema.safeParse('Abcde1').success).toBe(false);
    expect(passwordSchema.safeParse('Abcd1 ').success).toBe(false);
  });
  it('requires matching confirmation', () => {
    expect(passwordChangeInputSchema.safeParse({ ...input, confirmPassword: 'Abcd2!' }).success).toBe(false);
  });
  it('shares the six-character policy with staff account creation and reset', () => {
    expect(createStaffUserSchema.shape.temporaryPassword.safeParse('Abcd1!').success).toBe(true);
    expect(resetUserPasswordSchema.shape.temporaryPassword.safeParse('Abcde1').success).toBe(false);
    expect(createClientLoginSchema.shape.temporaryPassword.safeParse('Abcd1!').success).toBe(true);
    expect(resetClientLoginPasswordSchema.shape.temporaryPassword.safeParse('Abcde1').success).toBe(false);
  });
});

describe('password-change completion', () => {
  it.each([['owner_admin', '/'], ['manager', '/'], ['secretary_treasurer', '/'], ['client', '/portal']])(
    'unlocks %s without re-entering a temporary password and opens %s', async (role, destination) => {
      const update = vi.fn().mockResolvedValue(true);
      const confirm = vi.fn().mockResolvedValue(true);
      const result = await completePasswordChange(input, true, [role], { update, confirm });
      expect(update).toHaveBeenCalledWith('Abcd1!', undefined);
      expect(confirm).toHaveBeenCalledOnce();
      expect(update.mock.invocationCallOrder[0]).toBeLessThan(confirm.mock.invocationCallOrder[0]!);
      expect(result).toMatchObject({ ok: true, redirectTo: destination });
    },
  );
  it('requires the current password for an ordinary change', async () => {
    const update = vi.fn();
    const confirm = vi.fn();
    expect((await completePasswordChange(input, false, ['owner_admin'], { update, confirm })).ok).toBe(false);
    expect(update).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
  });
  it('passes the current password to Auth for an ordinary change', async () => {
    const update = vi.fn().mockResolvedValue(true);
    const confirm = vi.fn().mockResolvedValue(true);
    expect((await completePasswordChange({ ...input, currentPassword: 'Old1!!' }, false, ['owner_admin'], { update, confirm })).ok).toBe(true);
    expect(update).toHaveBeenCalledWith('Abcd1!', 'Old1!!');
  });
  it('does not clear the flag or redirect when Auth refuses the new password', async () => {
    const confirm = vi.fn();
    const result = await completePasswordChange(input, true, ['client'], { update: vi.fn().mockResolvedValue(false), confirm });
    expect(confirm).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
    expect(result).not.toHaveProperty('redirectTo');
  });
  it('does not redirect before the forced-change requirement is cleared', async () => {
    const result = await completePasswordChange(input, true, ['client'], { update: vi.fn().mockResolvedValue(true), confirm: vi.fn().mockResolvedValue(false) });
    expect(result.ok).toBe(false);
    expect(result.message).toContain('Your password changed');
    expect(result).not.toHaveProperty('redirectTo');
  });
});

import { describe as d2, it as i2, expect as e2 } from 'vitest';
import { completePasswordChange as cpc, PWNED_PASSWORD_MESSAGE } from '@/cloud/password-policy';
d2('leaked passwords', () => {
  i2('explains a refused common password', async () => {
    const r = await cpc({ newPassword: 'Pass@123', confirmPassword: 'Pass@123' }, true, ['manager'], { update: async () => 'pwned', confirm: async () => true });
    e2(r.ok).toBe(false);
    e2(r.message).toBe(PWNED_PASSWORD_MESSAGE);
  });
});

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  MIN_PASSWORD_LENGTH,
  passwordFeedback,
  passwordRequirementsMet,
} from '@/lib/auth/password-feedback';
import {
  PASSWORD_SYMBOLS,
  passwordLength,
  passwordSchema,
} from '@/lib/validation/common';

/**
 * The live reading behind the ticked requirements list, ported from the
 * Lovable design's own coverage
 * (`reference/lovable-redesign/test/password-policy.test.ts`).
 *
 * The point of these is the *immediacy*: each line ticks the moment its rule
 * is satisfied and reverts the moment it is not, independently of the others.
 */
describe('live password feedback', () => {
  it('checks the length as soon as six characters are entered and unchecks on deletion', () => {
    expect(MIN_PASSWORD_LENGTH).toBe(6);
    expect(passwordFeedback('Abcde', '').length).toBe(false);
    expect(passwordFeedback('Abcdef', '').length).toBe(true);
    expect(passwordFeedback('Abcde', '').length).toBe(false);
  });

  it('checks the number independently of the length and the symbol', () => {
    expect(passwordFeedback('1', '')).toMatchObject({
      length: false,
      number: true,
      specialCharacter: false,
    });
    expect(passwordFeedback('Abcdef!', '').number).toBe(false);
  });

  it('checks a special character but not whitespace', () => {
    expect(passwordFeedback('!', '').specialCharacter).toBe(true);
    expect(passwordFeedback('Abcd1 ', '').specialCharacter).toBe(false);
  });

  it('does not ask for an uppercase or a lowercase letter', () => {
    expect(passwordRequirementsMet(passwordFeedback('abcd1!', ''))).toBe(true);
    expect(passwordRequirementsMet(passwordFeedback('ABCD1!', ''))).toBe(true);
  });

  it('reverts a requirement when the character satisfying it is deleted', () => {
    expect(passwordRequirementsMet(passwordFeedback('Abcd1!', ''))).toBe(true);
    expect(passwordRequirementsMet(passwordFeedback('Abcd1', ''))).toBe(false);
    expect(passwordRequirementsMet(passwordFeedback('Abcd!', ''))).toBe(false);
  });

  it('withholds matching feedback until confirmation typing begins', () => {
    expect(passwordFeedback('Abcd1!', '').confirmation).toBeNull();
    expect(passwordFeedback('', '').confirmation).toBeNull();
  });

  it('reports a mismatch while typing and a match once the two become equal', () => {
    expect(passwordFeedback('Abcd1!', 'Abcd1').confirmation).toBe(false);
    expect(passwordFeedback('Abcd1!', 'Abcd1!').confirmation).toBe(true);
  });

  it('rechecks the confirmation when the new password changes', () => {
    expect(passwordFeedback('Abcd2!', 'Abcd1!').confirmation).toBe(false);
  });

  it('withholds the "different from your current" line until both boxes have text', () => {
    expect(passwordFeedback('Abcd1!', '', '').different).toBeNull();
    expect(passwordFeedback('', '', 'Old1!!').different).toBeNull();
    expect(passwordFeedback('Abcd1!', '', 'Abcd1!').different).toBe(false);
    expect(passwordFeedback('Abcd2!', '', 'Abcd1!').different).toBe(true);
  });
});

describe('the list and the schema agree', () => {
  // The form must never tick every line for a password the server then
  // refuses, nor refuse one with every line ticked: that is what teaches
  // users that the error messages are unreliable.
  it.each([
    'Abcd1!',
    'abcd1!',
    'ABCD1!',
    '1234!!',
    'Abcde1',
    'Abcde!',
    'Abc1!',
    'Abcd1 ',
    '',
    'a'.repeat(6),
    'correct horse battery',
    'correct horse battery 1!',
  ])('agrees on %o', (candidate) => {
    expect(passwordRequirementsMet(passwordFeedback(candidate, ''))).toBe(
      passwordSchema.safeParse(candidate).success,
    );
  });
});

describe("the special-character set is Supabase Auth's own", () => {
  /**
   * Supabase Auth is the final authority on a password, and its documented
   * symbol list is this exact string. A rule here that accepted a symbol Auth
   * does not recognise would tick every line on the form and then be refused
   * on submission.
   *
   * The same string is what the production Auth policy is set to, in
   * `.github/workflows/polytos-auth-policy.yml`. If Supabase ever changes the
   * list, this is the assertion that says so.
   */
  it('matches the list Supabase documents, character for character', () => {
    // Supabase documents it as `!@#$%^&*()_+-=[]{};'\:"|<>?,./`~`, where `\:`
    // is the escape for a literal colon — so the list itself holds a colon
    // and no backslash.
    expect(PASSWORD_SYMBOLS).toBe('!@#$%^&*()_+-=[]{};\':"|<>?,./`~');
  });

  it('does not accept a backslash, which Auth does not permit', () => {
    expect(passwordFeedback('abcd1\\', '').specialCharacter).toBe(false);
    expect(passwordSchema.safeParse('abcd1\\').success).toBe(false);
  });

  it('accepts every symbol in that list, one at a time', () => {
    for (const symbol of PASSWORD_SYMBOLS) {
      expect(passwordFeedback(`abcd1${symbol}`, '').specialCharacter, symbol).toBe(true);
      expect(passwordSchema.safeParse(`abcd1${symbol}`).success, symbol).toBe(true);
    }
  });

  it('refuses a symbol Auth would not recognise, rather than promising wrongly', () => {
    for (const exotic of ['\u00a7', '\u20ac', '\u2013', '\u00a3']) {
      expect(passwordFeedback(`abcd1${exotic}`, '').specialCharacter, exotic).toBe(false);
      expect(passwordSchema.safeParse(`abcd1${exotic}`).success, exotic).toBe(false);
    }
  });

  it('counts characters the way Auth counts them', () => {
    // Auth counts runes; `String.length` counts UTF-16 code units, so a
    // six-code-unit password of three astral characters is three characters
    // to Auth and must be three here too.
    expect(passwordLength('\u{1f600}\u{1f600}\u{1f600}')).toBe(3);
    expect(passwordFeedback('\u{1f600}\u{1f600}\u{1f600}', '').length).toBe(false);
  });
});

describe('the production Auth policy mirrors the application', () => {
  /**
   * `.github/workflows/polytos-auth-policy.yml` is how the production
   * project's own password settings are applied, and it reads the two values
   * from its own `env` block rather than importing them — a workflow cannot
   * import TypeScript. So this is the assertion that keeps the copy honest.
   *
   * `password_required_characters` is two colon-separated groups and Auth
   * requires one character from each: the digits, then Supabase's symbol
   * list, with `\:` escaping the colon that is itself a permitted symbol. No
   * group for letters, which is "no mandatory letter case" in Auth's terms.
   */
  const workflow = readFileSync('.github/workflows/polytos-auth-policy.yml', 'utf8');

  it('sets the same minimum length', () => {
    expect(workflow).toContain(`MIN_PASSWORD_LENGTH: '${String(MIN_PASSWORD_LENGTH)}'`);
  });

  it('requires a digit and the same symbol list, and no letter case', () => {
    // Single quotes are doubled, because the workflow holds the value in a
    // single-quoted YAML scalar.
    const configured = PASSWORD_SYMBOLS.replace(':', '\\:').replace(/'/g, "''");
    expect(workflow).toContain(`REQUIRED_CHARACTERS: '0123456789:${configured}'`);
    // A group of letters would mandate a letter case, which the policy does not.
    expect(workflow).not.toContain('abcdefghijklmnopqrstuvwxyz');
    expect(workflow).not.toContain('ABCDEFGHIJKLMNOPQRSTUVWXYZ');
  });
});

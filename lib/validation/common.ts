/**
 * Reusable Zod schemas for the primitives this domain keeps re-using.
 *
 * These are deliberately shared between forms, Server Actions and domain
 * operations so that a phone number typed into a form and a phone number
 * arriving at an API endpoint are held to exactly the same standard. A rule
 * that lives only in a React component is not a rule.
 *
 * Validation here complements the database rather than replacing it: every
 * constraint expressed below also exists as a `CHECK`, `NOT NULL` or `UNIQUE`
 * in the schema, so a write that somehow skipped this layer still cannot
 * corrupt the data.
 */

import { z } from 'zod';

import { MAX_UGX_AMOUNT } from '@/lib/domain/money';
import { normalizeUgandanPhone } from '@/lib/domain/phone';
import { MAX_BPS } from '@/lib/domain/rate';
import { isBusinessDate } from '@/lib/domain/datetime';
import { PROFILE_STATUSES } from '@/lib/domain/status';
import { ROLE_KEYS } from '@/lib/permissions/roles';
import { REFERENCE_SCOPES } from '@/lib/domain/reference';

/** A trimmed, non-empty string. Whitespace-only input is rejected. */
export const nonEmptyString = (label: string, max = 255): z.ZodString =>
  z
    .string({ error: `${label} is required.` })
    .trim()
    .min(1, `${label} is required.`)
    .max(max, `${label} must be ${String(max)} characters or fewer.`);

/** An optional string that normalises blank input to `null`. */
export const optionalString = (max = 255) =>
  z
    .string()
    .trim()
    .max(max, `Must be ${String(max)} characters or fewer.`)
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional();

export const uuidSchema = z.string().uuid('Must be a valid identifier.');

/**
 * An optional form field: `schema` when answered, `null` when it is not.
 *
 * ## Why this exists
 *
 * `formData.get('x')` returns the **empty string** for a control the person
 * left alone — an untouched text box, a select sitting on its placeholder, a
 * blank date. It returns `null` only when the field is not in the form at
 * all. So `someSchema.nullable().optional()` describes a shape no browser
 * ever sends: the parse fails with "Phone number is required" against a field
 * the form itself labels optional.
 *
 * Earlier phases wrote `z.union([schema, z.literal('')])` inline, a dozen
 * times, and Phase 4 needed a dozen more. This is that idiom, named — and
 * named after the thing it models, which is a field somebody may leave empty.
 *
 * It was not a theoretical tidy-up. Phase 4's beneficiary form shipped with
 * two fields the schema refused when blank, and because every unit test
 * handed the schema a parsed object rather than a `FormData`, only the
 * browser suite caught it.
 */
export const optionalField = <Schema extends z.ZodType>(schema: Schema) =>
  z
    .union([schema, z.literal('')])
    .transform((value): z.output<Schema> | null =>
      value === '' ? null : (value as z.output<Schema>),
    )
    .nullable()
    .optional();

/**
 * Was an optional field left unanswered?
 *
 * There are three ways a blank optional field reaches a schema, and which one
 * arrives is an accident of plumbing rather than a distinction anybody means:
 *
 *   - `undefined` — the property was omitted, which is what a TypeScript
 *     caller writes and what every unit test produced;
 *   - `null` — the control was not rendered at all, so `formData.get()`
 *     returned `null` and the action's `?? null` kept it;
 *   - `''` — the control was rendered and left empty, which `optionalField`
 *     then turns into `null` anyway.
 *
 * A cross-field rule that tests only one of the three is a rule that holds in
 * the tests and fails in the browser. That is not hypothetical: it is exactly
 * how `recordCapitalFundingSchema` came to refuse **every** owner's capital
 * contribution ever submitted. The refinement asked whether the interest rate
 * was `undefined`; the equity form does not render an interest rate, so the
 * action sent `null`; `null === undefined` is false; the contribution was
 * refused and the error was attached to a field the form never displayed.
 *
 * So cross-field rules ask this instead of comparing against one spelling.
 */
export function isBlank(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === 'string' && value.trim() === '')
  );
}

/**
 * A person's full name.
 *
 * Permits the letters, spaces, hyphens and apostrophes that Ugandan names
 * actually contain, and rejects digits and punctuation that indicate a
 * mis-filled field. Deliberately permissive about scripts — `\p{L}` covers
 * accented and non-Latin letters.
 */
export const fullNameSchema = nonEmptyString('Full name', 120)
  .min(2, 'Full name must be at least 2 characters.')
  .regex(
    /^[\p{L}][\p{L}\s'\-.]*$/u,
    'Full name may only contain letters, spaces, hyphens, apostrophes and full stops.',
  );

/**
 * A Ugandan phone number in any form staff might type, normalised to E.164.
 *
 * The output is always `+256` followed by nine digits, which is what the
 * `UNIQUE` column and its `CHECK` constraint expect.
 */
export const ugandanPhoneSchema = z
  .string({ error: 'Phone number is required.' })
  .trim()
  .min(1, 'Phone number is required.')
  .transform((value, ctx) => {
    try {
      return normalizeUgandanPhone(value);
    } catch (error) {
      ctx.addIssue({
        code: 'custom',
        message: error instanceof Error ? error.message : 'Invalid phone number.',
      });
      return z.NEVER;
    }
  });

/**
 * The password policy, as designed in the Lovable source package.
 *
 * Six characters, at least one number and at least one special character; no
 * mandated uppercase or lowercase letter. That is the policy the reference
 * design shipped (`reference/lovable-redesign/cloud/password-policy.ts`) and
 * it is now the policy here, in place of the twelve-characters-and-nothing-
 * else rule production had been hardened to. The reduction from twelve to six
 * was approved by the system owner explicitly; it is recorded in
 * docs/DECISIONS.md so that a later reader does not take it for drift.
 *
 * The three rules are the three lines the form shows while somebody types, so
 * the list a user reads and the check the server makes are the same thing —
 * see `lib/auth/password-feedback.ts`, which reads these same expressions
 * rather than restating them.
 *
 * Supabase Auth enforces its own project-level policy as well, and is the
 * final authority on a password. Its minimum length is set to the same six,
 * so the two cannot disagree: a server minimum stricter than this one would
 * reject passwords the form had already accepted, which teaches users that
 * the error messages are unreliable.
 *
 * Auth's character requirements are deliberately left off, and the number and
 * special-character rules here are the only enforcement of them. That is a
 * platform limit, not a preference: `password_required_characters` is a closed
 * enum, and every value in it that requires a symbol also makes a lowercase
 * AND an uppercase letter mandatory — which this policy rules out, and which
 * would have Auth refuse `abcd1!` after the form had ticked all three
 * requirements. So these two rules hold on the one path every password-setting
 * surface goes through, and nothing else may grow a rule of its own. See
 * `.github/workflows/polytos-auth-policy.yml` and
 * docs/POLYTOS-PRODUCTION-CONFIGURATION.md.
 *
 * Existing accounts are untouched: this is validation on a password being
 * *set*, nothing re-checks a stored hash, and nobody is forced to change a
 * password that still works.
 *
 * The control that would genuinely add to this is refusing passwords found in
 * breach corpora. Supabase offers it, on the Pro plan only.
 */
export const MIN_PASSWORD_LENGTH = 6;

/** One digit, anywhere. */
export const PASSWORD_NUMBER = /[0-9]/;

/**
 * The symbols that count as a special character.
 *
 * This is Supabase Auth's own documented symbol list, character for
 * character, and that is the whole reason it is written out rather than
 * expressed as "anything that is not a letter or a number". Auth is the final
 * authority on a password: a rule here that accepted a symbol Auth does not
 * recognise — a typographic dash, a currency sign, an emoji, a backslash —
 * would tick every requirement on the form and then be refused on
 * submission, which is what teaches users that the error messages are
 * unreliable. Every punctuation mark on a phone keyboard is in this list.
 *
 * Auth's own configuration value writes the colon as `\:`, because `:`
 * separates one required-character group from the next in that setting. This
 * is the list itself, unescaped, so the colon appears once and the backslash
 * — which is not a permitted symbol — does not appear at all. Auth is not
 * configured to require a symbol (it cannot be, without also requiring a
 * letter case), but it is the authority on which symbols a password may
 * contain at all, so this is still its list and not one of our choosing.
 *
 * Whitespace is deliberately absent, as it is in Auth's list: a trailing
 * space is almost always a typing accident rather than a deliberate choice.
 */
export const PASSWORD_SYMBOLS = '!@#$%^&*()_+-=[]{};\':"|<>?,./`~';

export const PASSWORD_SPECIAL_CHARACTER = new RegExp(
  `[${PASSWORD_SYMBOLS.replace(/[\\\]^-]/g, '\\$&')}]`,
);

/** The one-line summary, for a field with no room for the ticked list. */
export const PASSWORD_HINT =
  'At least 6 characters, including one number and one special character.';

export const passwordSchema = z
  .string({ error: 'Enter a password.' })
  // Characters, not UTF-16 code units: Supabase Auth counts runes, and a
  // minimum that disagreed with it in either direction would be a minimum the
  // form and the server did not share.
  .refine((value) => passwordLength(value) >= MIN_PASSWORD_LENGTH, PASSWORD_HINT)
  .max(72, 'Passwords cannot be longer than 72 characters.')
  .regex(PASSWORD_NUMBER, 'Include at least one number.')
  .regex(PASSWORD_SPECIAL_CHARACTER, 'Include at least one special character.');

/** The password's length in characters, as Supabase Auth counts it. */
export function passwordLength(password: string): number {
  return [...password].length;
}

/** An email address, lowercased. Optional throughout: many clients have none. */
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Enter a valid email address.')
  .max(254, 'Email address is too long.');

export const optionalEmailSchema = z
  .union([emailSchema, z.literal('')])
  .transform((value) => (value === '' ? null : value))
  .nullable()
  .optional();

/**
 * A monetary amount in whole Ugandan shillings.
 *
 * Fractional input is rejected rather than rounded — see lib/domain/money.ts.
 */
export const ugxAmountSchema = z
  .number({ error: 'Amount is required.' })
  .int('Amount must be a whole number of shillings.')
  .min(0, 'Amount cannot be negative.')
  .max(MAX_UGX_AMOUNT, `Amount cannot exceed ${MAX_UGX_AMOUNT.toLocaleString('en-UG')}.`);

/** A strictly positive monetary amount, for values where zero is meaningless. */
export const positiveUgxAmountSchema = ugxAmountSchema.min(
  1,
  'Amount must be greater than zero.',
);

/**
 * A monetary amount as a human types it, in whole shillings.
 *
 * Shared rather than copied, because the comma rule below is subtle enough
 * that two implementations would eventually disagree — and the amount of a
 * loan and the amount of a payment are equally load-bearing.
 *
 * ## The comma rule, which is the whole point
 *
 * Spaces are always formatting. Commas are **conditionally** formatting, and
 * the distinction is not cosmetic: stripping every comma turns `100000,50` —
 * a decimal comma, which much of the world writes — into 10,000,050
 * shillings. A hundredfold error, accepted silently, on the single most
 * important number on the screen. So a comma is accepted only where a
 * thousands separator belongs: groups of exactly three digits, from the right.
 *
 * Fractional input is **rejected rather than rounded**. Someone typing
 * `4000.50` has either mistyped or is thinking in a currency that is not UGX,
 * and quietly turning it into `4001` would hide which.
 */
export const ugxAmountFromText = (messages: {
  /** Shown when the field is empty. */
  readonly empty: string;
  /** Shown when the text is not a whole number of shillings. */
  readonly malformed: string;
  /** Shown when the value is zero or negative. */
  readonly nonPositive: string;
  /**
   * Whether zero is a legitimate answer.
   *
   * Off everywhere a figure represents money changing hands, where zero is a
   * typo. On for a *count*: an empty drawer is a real and important thing to
   * record, and refusing it would push the one reading a reconciliation most
   * needs out of the system.
   */
  readonly allowZero?: boolean;
}) =>
  z.union([z.string(), z.number()]).transform((value, ctx) => {
    const text = typeof value === 'number' ? String(value) : value.trim();

    if (text === '') {
      ctx.addIssue({ code: 'custom', message: messages.empty });
      return z.NEVER;
    }

    const spaceless = text.replace(/\s/g, '');

    const grouped = /^\d{1,3}(,\d{3})+$/.test(spaceless);
    const plain = /^\d+$/.test(spaceless);

    if (!grouped && !plain) {
      ctx.addIssue({ code: 'custom', message: messages.malformed });
      return z.NEVER;
    }

    const amount = Number(spaceless.replace(/,/g, ''));

    if (!Number.isSafeInteger(amount) || amount < 0) {
      ctx.addIssue({ code: 'custom', message: messages.nonPositive });
      return z.NEVER;
    }

    if (amount === 0 && messages.allowZero !== true) {
      ctx.addIssue({ code: 'custom', message: messages.nonPositive });
      return z.NEVER;
    }

    if (amount > MAX_UGX_AMOUNT) {
      ctx.addIssue({ code: 'custom', message: 'That amount is implausibly large.' });
      return z.NEVER;
    }

    return amount;
  });

/**
 * A rate in integer basis points. 15% is `1500`.
 *
 * **Not for a field read off a form.** This is `z.number()`, and every HTML
 * control yields a string, so a schema field that reads a form through this
 * refuses the only kind of value a browser can send — and says "Invalid
 * input" while doing it. Three schema fields did exactly that, which is why
 * no borrowed capital carrying interest and no commission-earning agency
 * provider could be registered at all. Use `basisPointsFromText` below for
 * anything a person types, and this only for a rate a TypeScript caller
 * already holds as a number, or one converted with `percentToBps` from
 * lib/domain/rate.ts first.
 */
export const basisPointsSchema = z
  .number({ error: 'Rate is required.' })
  .int('Rate must be a whole number of basis points (15% is 1500).')
  .min(0, 'Rate cannot be negative.')
  .max(MAX_BPS, `Rate cannot exceed ${MAX_BPS.toLocaleString('en-UG')} basis points.`);

/**
 * A rate in basis points as a human types it into a form.
 *
 * `basisPointsSchema` above is `z.number()`, and an HTML form has no way to
 * submit a number: every control yields a string. Three schema fields read a
 * rate straight off a form against the numeric schema, so every one of them
 * refused the only kind of value a browser can send, with Zod's unhelpful
 * default message — "Invalid input" — attached. Between them they made it
 * impossible to record borrowed capital that carries interest, to register
 * any agency provider that earns a commission, or to revise one's terms.
 *
 * This is the counterpart `ugxAmountFromText` has always been for money, and
 * it exists for the same reason: the parsing rule belongs in one place rather
 * than in each form's idea of how to coerce its own input.
 *
 * A number is accepted as well as a string so that a TypeScript caller and a
 * browser reach the same schema. Spaces are formatting and are removed.
 * Commas are not: unlike an amount, a rate has no thousands grouping worth
 * supporting, and accepting `12,5` would silently read a decimal comma as
 * 125 basis points. Fractional input is rejected rather than rounded — `12.5`
 * is somebody thinking in percent, and guessing which they meant is how a
 * rate ends up off by two orders of magnitude.
 */
export const basisPointsFromText = (messages: {
  /** Shown when the field is empty. */
  readonly empty: string;
  /** Shown when the text is not a whole number of basis points. */
  readonly malformed: string;
}) =>
  z.union([z.string(), z.number()]).transform((value, ctx) => {
    const text = typeof value === 'number' ? String(value) : value.trim();

    if (text === '') {
      ctx.addIssue({ code: 'custom', message: messages.empty });
      return z.NEVER;
    }

    const spaceless = text.replace(/\s/g, '');

    if (!/^\d+$/.test(spaceless)) {
      ctx.addIssue({ code: 'custom', message: messages.malformed });
      return z.NEVER;
    }

    const bps = Number(spaceless);

    if (!Number.isSafeInteger(bps) || bps < 0) {
      ctx.addIssue({ code: 'custom', message: messages.malformed });
      return z.NEVER;
    }

    if (bps > MAX_BPS) {
      ctx.addIssue({
        code: 'custom',
        message: `Rate cannot exceed ${MAX_BPS.toLocaleString('en-UG')} basis points.`,
      });
      return z.NEVER;
    }

    return bps;
  });

/**
 * A rate as an ordinary person writes a percentage, converted to basis points.
 *
 * ## Why this exists beside `basisPointsFromText`
 *
 * `basisPointsFromText` is correct, and it is the right schema wherever a
 * form genuinely asks for basis points. Its own comment, though, records the
 * reason this one had to be written: it refuses `12.5` deliberately, because
 * *"12.5 is somebody thinking in percent, and guessing which they meant is
 * how a rate ends up off by two orders of magnitude"*.
 *
 * That is a correct decision about an incorrect question. The capital screen
 * is filled in by the staff of a one-Owner lending business, and it asked
 * them for "the interest rate in basis points: 1200 is 12%". Basis points are
 * trade jargon. A Manager who has agreed 12% with a lender will type `12`,
 * and a system that reads that as 0.12% has recorded the wrong loan — while a
 * Manager who has agreed 12.5% cannot record it at all.
 *
 * So the capital form asks for a percentage, which is what the agreement with
 * the lender is written in, and this schema converts. Storage does not change:
 * the column is still integer basis points, for every reason
 * `lib/domain/rate.ts` gives.
 *
 * ## What it accepts, and what it refuses
 *
 * `12`, `12.5`, `12.50`, `0`, ` 12 ` and `12,5` — the last because a decimal
 * comma is how a great many people write it and, unlike a thousands
 * separator on an amount, there is no competing reading of it in a rate under
 * 1,000%. Two decimal places, because one hundredth of a percent is exactly
 * the resolution a basis point has; a third would have to be rounded, and
 * silently rounding somebody's rate is not this layer's business.
 *
 * A percent sign is removed rather than refused: a person told to enter a
 * percentage may reasonably type one.
 */
export const percentageRateFromText = (messages: {
  /**
   * What a blank field means. A message refuses it; `'optional'` returns
   * `null`.
   *
   * This schema handles its own blank rather than being wrapped in
   * `optionalField`, and deliberately. `optionalField` is
   * `z.union([schema, z.literal('')])`, and when a non-empty value fails the
   * inner schema **both** branches of that union fail, so Zod reports the
   * union's own "Invalid input" and discards the message the inner schema
   * wrote. Every optional field in this application that is filled in wrongly
   * therefore says "Invalid input" — which is the same class of defect as the
   * hotfix's F5, one layer further in, and it is recorded as an outstanding
   * defect in `PHASE-5-HANDOVER.md` rather than fixed here, because
   * `optionalField` is shared with the other development track and changing
   * what it returns for a blank field would change behaviour well outside
   * this phase.
   */
  readonly blank: { readonly optional: true } | { readonly refuse: string };
  /** Shown when the text is not a percentage this will accept. */
  readonly malformed: string;
  /** The largest percentage allowed, and the message for exceeding it. */
  readonly max: { readonly percent: number; readonly message: string };
}) =>
  z.unknown().transform((value, ctx): number | null => {
    if (value === undefined || value === null) {
      if ('optional' in messages.blank) return null;
      ctx.addIssue({ code: 'custom', message: messages.blank.refuse });
      return z.NEVER;
    }

    if (typeof value !== 'string' && typeof value !== 'number') {
      ctx.addIssue({ code: 'custom', message: messages.malformed });
      return z.NEVER;
    }

    const text = typeof value === 'number' ? String(value) : value.trim();

    if (text === '') {
      if ('optional' in messages.blank) return null;
      ctx.addIssue({ code: 'custom', message: messages.blank.refuse });
      return z.NEVER;
    }

    // A percent sign is formatting. A decimal comma is a decimal point.
    // Spaces are neither.
    const cleaned = text.replace(/\s/g, '').replace(/%$/, '').replace(',', '.');

    if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
      ctx.addIssue({ code: 'custom', message: messages.malformed });
      return z.NEVER;
    }

    if (Number(cleaned) > messages.max.percent) {
      ctx.addIssue({ code: 'custom', message: messages.max.message });
      return z.NEVER;
    }

    // Two decimal places times one hundred is a whole number of basis points,
    // but `12.5 * 100` is not exactly 1250 in binary floating point. The
    // digits are shifted as text and then read, so no rounding happens at all.
    const [whole, fraction = ''] = cleaned.split('.');
    const bps = Number(`${whole}${fraction.padEnd(2, '0')}`);

    if (!Number.isSafeInteger(bps) || bps < 0) {
      ctx.addIssue({ code: 'custom', message: messages.malformed });
      return z.NEVER;
    }

    return bps;
  });

/** A calendar date as `YYYY-MM-DD`, interpreted in the business timezone. */
export const businessDateSchema = z
  .string({ error: 'Date is required.' })
  .trim()
  .refine(isBusinessDate, 'Enter a valid date in YYYY-MM-DD format.');

/** A count of whole days, e.g. a grace period. */
export const dayCountSchema = z
  .number({ error: 'Number of days is required.' })
  .int('Number of days must be a whole number.')
  .min(0, 'Number of days cannot be negative.')
  .max(3_650, 'Number of days cannot exceed 3,650 (ten years).');

/** A loan term in whole months. */
export const monthCountSchema = z
  .number({ error: 'Number of months is required.' })
  .int('Number of months must be a whole number.')
  .min(1, 'Number of months must be at least 1.')
  .max(120, 'Number of months cannot exceed 120 (ten years).');

export const profileStatusSchema = z.enum(PROFILE_STATUSES, {
  error: 'Select a valid status.',
});

export const roleKeySchema = z.enum(ROLE_KEYS, { error: 'Select a valid role.' });

export const referenceScopeSchema = z.enum(REFERENCE_SCOPES);

/** ISO 4217 currency code. */
export const currencyCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .length(3, 'Currency code must be exactly three letters.')
  .regex(/^[A-Z]{3}$/, 'Currency code must be three uppercase letters.');

/** IANA timezone identifier, validated against the host's timezone database. */
export const timezoneSchema = z
  .string()
  .trim()
  .min(1, 'Timezone is required.')
  .refine((value) => {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, 'Enter a valid IANA timezone, for example Africa/Kampala.');

/** BCP 47 locale identifier. */
export const localeSchema = z
  .string()
  .trim()
  .min(2, 'Locale is required.')
  .regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/, 'Enter a valid locale, for example en-UG.');

/**
 * Storage object path, e.g. `client-documents/<uuid>/id-front/<uuid>.jpg`.
 *
 * Rejects absolute paths and any `..` segment, so a crafted value cannot
 * escape its intended prefix. See docs/DECISIONS.md (ADR-010).
 */
export const storagePathSchema = z
  .string()
  .trim()
  .min(1, 'File path is required.')
  .max(1_024, 'File path is too long.')
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9._\-/]*$/,
    'File path may only contain letters, numbers, dots, underscores, hyphens and slashes.',
  )
  .refine((value) => !value.includes('..'), 'File path may not contain "..".')
  .refine((value) => !value.startsWith('/'), 'File path may not start with "/".');

/** Cursor-free pagination parameters, with safe bounds. */
export const paginationSchema = z.object({
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(25),
});

export type Pagination = z.infer<typeof paginationSchema>;

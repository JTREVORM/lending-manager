/**
 * The bridge between Zod and the application error taxonomy.
 *
 * Zod's own `ZodError` is a developer-facing structure. Everything that
 * crosses a boundary goes through here instead, so a Server Action returns a
 * `ValidationError` with field-keyed messages that a form can render, and the
 * raw Zod internals stay server-side.
 */

import type { z } from 'zod';

import { ValidationError, type FieldErrors } from '@/lib/errors';

/** Flatten Zod issues into `{ 'field.path': ['message', …] }`. */
export function toFieldErrors(error: z.ZodError): FieldErrors {
  const fields: Record<string, string[]> = {};

  for (const issue of error.issues) {
    // An issue with an empty path is a whole-object refinement; file it under
    // a reserved key so a form can still surface it.
    const key = issue.path.length === 0 ? '_form' : issue.path.join('.');
    (fields[key] ??= []).push(issue.message);
  }

  return fields;
}

/**
 * Parse `input`, throwing a `ValidationError` on failure.
 *
 * Use this where a failure is exceptional — inside a domain operation whose
 * caller has already validated, for instance.
 */
export function parseOrThrow<Schema extends z.ZodType>(
  schema: Schema,
  input: unknown,
  message = 'One or more fields are invalid.',
): z.output<Schema> {
  const result = schema.safeParse(input);

  if (!result.success) {
    throw new ValidationError(message, toFieldErrors(result.error));
  }

  return result.data;
}

/** The outcome of a non-throwing parse. */
export type ParseResult<Output> =
  | { readonly success: true; readonly data: Output }
  | { readonly success: false; readonly error: ValidationError };

/**
 * Parse without throwing.
 *
 * Preferred in Server Actions, where a validation failure is an ordinary
 * outcome to be returned to the form rather than an exception.
 */
export function parseSafely<Schema extends z.ZodType>(
  schema: Schema,
  input: unknown,
  message = 'One or more fields are invalid.',
): ParseResult<z.output<Schema>> {
  const result = schema.safeParse(input);

  if (!result.success) {
    return {
      success: false,
      error: new ValidationError(message, toFieldErrors(result.error)),
    };
  }

  return { success: true, data: result.data };
}

/**
 * Convert `FormData` to a plain object before validation.
 *
 * Repeated keys become arrays, so multi-select inputs survive. Empty strings
 * are preserved rather than coerced — the individual schema decides whether a
 * blank value means "absent" (see `optionalString`), because for some fields
 * clearing them is a deliberate act.
 *
 * `File` entries are passed through untouched for upload handling in a later
 * phase.
 */
export function formDataToObject(formData: FormData): Record<string, unknown> {
  const result: Record<string, unknown> = {};

  for (const [key, value] of formData.entries()) {
    const existing = result[key];

    if (existing === undefined) {
      result[key] = value;
    } else if (Array.isArray(existing)) {
      existing.push(value);
    } else {
      result[key] = [existing, value];
    }
  }

  return result;
}

/**
 * A refusal an operator can act on, built from the field errors.
 *
 * ## Why the generic sentence was not enough
 *
 * Forty-three actions answer a failed parse with "Please check the
 * highlighted fields." That is fine when the form highlights them. It is
 * actively misleading when it cannot — and it cannot whenever the offending
 * field is one the form does not render for the choice the operator made.
 *
 * The capital screen was the worst case of this and the one that reached the
 * client. An owner's contribution was refused with an error on
 * `interestRateBps`, a control that exists only for a borrowing. The banner
 * said to check the highlighted fields; there was nothing to check, nothing
 * highlighted, and no way to discover what was wrong from the screen.
 *
 * So: one problem is stated outright, a few are listed, and only a form with
 * more wrong than is worth reading falls back to the generic sentence — by
 * which point the field markers really are the better guide.
 */
export function describeFieldErrors(
  fieldErrors: Readonly<Record<string, readonly string[] | undefined>>,
  fallback = 'Please check the highlighted fields.',
): string {
  const messages = Object.values(fieldErrors)
    .map((entry) => entry?.[0])
    .filter((message): message is string => typeof message === 'string');

  if (messages.length === 0) return fallback;
  if (messages.length === 1) return messages[0]!;
  if (messages.length > 3) return fallback;

  return `${String(messages.length)} things need correcting. ${messages.join(' ')}`;
}

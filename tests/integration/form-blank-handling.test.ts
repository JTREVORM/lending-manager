import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

/**
 * Every optional field a form can leave blank, against all three spellings.
 *
 * ## Why this file exists
 *
 * A server action reads its answers out of a `FormData`, and "unanswered"
 * reaches it spelled three different ways:
 *
 *   - `undefined` — the key was never set, which is what a TypeScript caller
 *     writes and what every unit test in this repository produced;
 *   - `null` — `formData.get()` returns `null` for a control the form did not
 *     render, and sixty-six call sites keep it with `?? null`;
 *   - `''` — the control was rendered and the operator left it empty.
 *
 * Which one arrives is an accident of plumbing. No operator means anything
 * different by them. A schema field that accepts one and refuses another is
 * therefore a form that refuses a submission for a field nobody filled in,
 * and names it in the refusal.
 *
 * That is not a hypothesis. It is how `recordCapitalFundingSchema` came to
 * refuse **every** owner's capital contribution ever submitted: the equity
 * form renders no interest rate, the action sent `null`, and the rule asked
 * whether it was `undefined`. The client found it in a live demonstration.
 * Twenty of the same mismatch were still in the schemas when it was fixed,
 * in the agency, finance and member-lending modules.
 *
 * The unit tests for those schemas all passed throughout, because a unit test
 * writes `{}` and gets `undefined`. So this sweep does not test a schema. It
 * tests every schema a form feeds, discovered from the actions themselves, so
 * that a field added later cannot quietly reintroduce the defect — including
 * in a module nobody was thinking about.
 */

const VALIDATION_MODULES = [
  'agency',
  'benefits',
  'client',
  'common',
  'finance',
  'loan',
  'loan-application',
  'loan-product',
  'meetings',
  'member-loan',
  'membership',
  'membership-policy',
  'notification',
  'payment',
  'policy-update',
  'profile',
  'savings',
  'security',
  'settings',
] as const;

/** One field of one schema, as some action reads it off a form. */
interface FormField {
  /** The action file that reads it, for the failure message. */
  readonly source: string;
  readonly schema: string;
  readonly field: string;
  /** Whether that action turns an absent control into `null`. */
  readonly nulled: boolean;
}

/**
 * Every `parseSafely(schema, { field: formData.get(...) })` in the codebase.
 *
 * Read out of the source rather than listed by hand: a list would be correct
 * on the day it was written and silently incomplete afterwards, which is the
 * failure mode this whole file exists to close.
 */
function formFields(): readonly FormField[] {
  const found: FormField[] = [];

  for (const entry of readdirSync('lib', { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;

    let source: string;
    try {
      source = readFileSync(join('lib', entry.name, 'actions.ts'), 'utf8');
    } catch {
      continue;
    }

    for (const call of source.matchAll(
      /parseSafely\(\s*(\w+)\s*,\s*\{([\s\S]*?)\n {2}\}\)/g,
    )) {
      const schema = call[1] ?? '';
      for (const read of (call[2] ?? '').matchAll(
        /(\w+):\s*formData\.get\([^)]*\)(\s*\?\?\s*null)?/g,
      )) {
        found.push({
          source: `lib/${entry.name}/actions.ts`,
          schema,
          field: read[1] ?? '',
          nulled: read[2] !== undefined,
        });
      }
    }
  }

  return found;
}

/**
 * The object shape behind a schema, through whatever wraps it.
 *
 * Half the schemas that matter here carry a `.refine()` or a `.transform()`,
 * so the shape is not on the outermost node.
 */
function shapeOf(schema: unknown): Record<string, z.ZodType> | null {
  let node = schema as {
    def?: {
      type?: string;
      shape?: Record<string, z.ZodType>;
      innerType?: unknown;
      in?: unknown;
    };
  };

  for (let depth = 0; depth < 12; depth += 1) {
    if (node?.def === undefined) return null;
    if (node.def.type === 'object') return node.def.shape ?? null;

    const inner = node.def.innerType ?? node.def.in;
    if (inner === undefined) return null;
    node = inner as typeof node;
  }

  return null;
}

async function loadSchemas(): Promise<Map<string, z.ZodType>> {
  const schemas = new Map<string, z.ZodType>();

  for (const name of VALIDATION_MODULES) {
    const loaded: unknown = await import(`@/lib/validation/${name}`);
    for (const [key, value] of Object.entries(loaded as Record<string, unknown>)) {
      if (!schemas.has(key)) schemas.set(key, value as z.ZodType);
    }
  }

  return schemas;
}

describe('every field a form reads', () => {
  it('treats the three spellings of blank alike, or refuses all three', async () => {
    const schemas = await loadSchemas();
    const inconsistent = new Set<string>();

    for (const { source, schema, field, nulled } of formFields()) {
      const shape = shapeOf(schemas.get(schema));
      const fieldSchema = shape?.[field];
      if (fieldSchema === undefined) continue;

      const accepts = (value: unknown): boolean => fieldSchema.safeParse(value).success;
      const spellings = {
        undefined: accepts(undefined),
        null: accepts(null),
        "''": accepts(''),
      };
      const answers = Object.values(spellings);

      // A required field refuses all three and says so against the field,
      // which is right. Only disagreement is the defect.
      if (answers.every((answer) => answer) || answers.every((answer) => !answer)) {
        continue;
      }

      const refused = Object.entries(spellings)
        .filter(([, accepted]) => !accepted)
        .map(
          ([spelling, _accepted]) =>
            `${spelling} → ${
              fieldSchema.safeParse(
                spelling === "''" ? '' : spelling === 'null' ? null : undefined,
              ).error?.issues[0]?.message ?? 'refused'
            }`,
        )
        .join('; ');

      inconsistent.add(
        `${schema}.${field} (${source}${nulled ? ', sends null when unrendered' : ''}): ${refused}` +
          ' — wrap it in optionalField() so a blank is a blank however it arrives',
      );
    }

    expect([...inconsistent].sort()).toEqual([]);
  });

  it('accepts null wherever an action sends null for an unrendered control', async () => {
    const schemas = await loadSchemas();
    const refusing = new Set<string>();

    for (const { source, schema, field, nulled } of formFields()) {
      if (!nulled) continue;

      const shape = shapeOf(schemas.get(schema));
      const fieldSchema = shape?.[field];
      if (fieldSchema === undefined) continue;

      const parsed = fieldSchema.safeParse(null);
      if (!parsed.success) {
        refusing.add(
          `${schema}.${field} (${source}): null → ${
            parsed.error.issues[0]?.message ?? 'refused'
          }`,
        );
      }
    }

    expect([...refusing].sort()).toEqual([]);
  });

  it('found the actions to read, so a silent zero cannot pass for a pass', () => {
    const fields = formFields();
    expect(fields.length).toBeGreaterThan(400);
    expect(fields.filter((field) => field.nulled).length).toBeGreaterThan(50);
  });
});

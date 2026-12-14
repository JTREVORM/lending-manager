import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * Every column a read asks PostgREST for has to exist.
 *
 * ## The defect this closes
 *
 * `lib/data/loans.ts` asked for `agreed_total_variance_at`. The column the F3
 * migration added is `agreed_total_variance_approved_at`. PostgREST answered
 * `column loans.agreed_total_variance_at does not exist`, the loan detail page
 * threw, and **every loan page in the application returned 500** — along with
 * payments, the member loan screens and anything else that opens a loan.
 *
 * Nothing caught it. The database tests exercise the SQL, and the SQL was
 * right. The type checker cannot help: a PostgREST `select` is one string, and
 * a typo inside it is still a valid string. The unit tests mock the client.
 * The browser suite found it, which is the correct outcome — on the last run
 * before a push, after six phases of work, from a hundred and ninety-one
 * minutes of stack time.
 *
 * ## What this asserts
 *
 * The column lists in `lib/data` name columns that exist somewhere in this
 * schema. It is a spelling check, deliberately: it does not resolve which
 * table each list reads, because the lists are shared, re-used across views
 * and interpolated into one another, and a check that tried to resolve them
 * would be a second implementation of PostgREST. A misspelling is the whole
 * failure mode — `agreed_total_variance_at` appears nowhere in the schema at
 * all — and a one-second test that fails on it is worth more than an exact
 * one nobody can maintain.
 *
 * Embedded relationships, aliases and aggregates are skipped: anything
 * carrying a bracket, a bang or a colon is PostgREST syntax rather than a bare
 * column, and the shape of those is what the browser suite is for.
 */

/** Column names the generated types and the migrations between them know. */
function knownColumnNames(): ReadonlySet<string> {
  const known = new Set<string>();

  // The generated types, which are the authority for tables and for the views
  // whose types are in step.
  const types = readFileSync(join(process.cwd(), 'types/database.types.ts'), 'utf8');
  for (const [, name] of types.matchAll(/^\s{10,}([a-z][a-z0-9_]*)\??:/gm)) {
    if (name !== undefined) known.add(name);
  }

  // And the migrations, for the rest. A view column introduced by `as` is a
  // real column whether or not the generated types have caught up with it —
  // three of the membership policy flags are in exactly that position — and a
  // spelling check that failed on those would be noise rather than a finding.
  const dir = join(process.cwd(), 'supabase/migrations');
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.sql')) continue;
    const sql = readFileSync(join(dir, file), 'utf8');
    for (const [, name] of sql.matchAll(/\bas\s+([a-z][a-z0-9_]*)\b/gi)) {
      if (name !== undefined) known.add(name.toLowerCase());
    }
    for (const [, name] of sql.matchAll(
      /\badd\s+column\s+(?:if\s+not\s+exists\s+)?([a-z][a-z0-9_]*)/gi,
    )) {
      if (name !== undefined) known.add(name.toLowerCase());
    }
  }

  return known;
}

interface NamedColumn {
  readonly file: string;
  readonly constant: string;
  readonly column: string;
}

function columnsAskedFor(): readonly NamedColumn[] {
  const dir = join(process.cwd(), 'lib/data');
  const found: NamedColumn[] = [];

  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.ts')) continue;
    const source = readFileSync(join(dir, file), 'utf8');

    for (const [, constant, declaration] of source.matchAll(
      /const\s+([A-Z][A-Z_]*COLUMNS)\s*=\s*([\s\S]*?);\n/g,
    )) {
      if (constant === undefined || declaration === undefined) continue;

      const body = declaration
        // `${SUMMARY_COLUMNS}` is checked where it is declared.
        .replace(/\$\{[^}]*\}/g, '')
        .replace(/\bas const\b/g, '')
        .replace(/[`'"]/g, '')
        .replace(/\s*\+\s*/g, '');

      for (const piece of body.split(',')) {
        const column = piece.trim();
        if (column === '') continue;
        // PostgREST syntax rather than a bare column: an embed, an alias, a
        // cast or an aggregate.
        if (/[()!:]/.test(column)) continue;
        found.push({ file, constant, column });
      }
    }
  }

  return found;
}

describe('what a read asks the database for', () => {
  const known = knownColumnNames();
  const asked = columnsAskedFor();

  it('finds the column lists to check', () => {
    // A regex that stopped matching would otherwise pass this file silently.
    expect(asked.length).toBeGreaterThan(200);
    expect(known.size).toBeGreaterThan(1500);
  });

  it('names only columns this schema has', () => {
    const unknown = asked
      .filter(({ column }) => !/^[a-z][a-z0-9_]*$/.test(column) || !known.has(column))
      .map(({ file, constant, column }) => `lib/data/${file} ${constant}: ${column}`);

    expect(unknown, unknown.join('\n')).toEqual([]);
  });
});

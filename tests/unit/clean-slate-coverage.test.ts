import { describe, expect, it } from 'vitest';

import { REFERENCE_SCOPES } from '@/lib/domain/reference';

import {
  PRESERVE_SEQUENCES,
  RESET_SEQUENCES,
  classifySequences,
} from '../../scripts/lib/clean-slate.mjs';

/**
 * The clean slate's counter lists, checked against the code that declares the
 * counters — with no database.
 *
 * ## Why this test exists, given `clean-slate.test.ts` already checks this
 *
 * `tests/db/clean-slate.test.ts` asks the same question of a live
 * `reference_formats`, and it is the stronger check: it reads what the
 * migrations actually installed. But it is reachable only on a machine with a
 * migrated cluster, and inside `npm run test:db` it is the *eighteenth* of
 * eighteen `&&`-chained vitest projects. A new scope that nobody classified
 * is therefore invisible until the slowest gate has run every other suite
 * first — which is exactly how `capital_voucher` reached CI unclassified in
 * run 47298059753, after `capital_funding` had reached it the same way once
 * before (commit 2684a7f).
 *
 * This runs in the `unit` project, in the fast `checks, unit/integration,
 * build` gate, in milliseconds, on any checkout. Adding a scope to
 * `REFERENCE_SCOPES` without deciding whether the client's first real
 * document of that kind is numbered 1 now fails in the first gate to
 * finish, by name.
 *
 * The two are not redundant. `tests/db/schema.test.ts` asserts that
 * `reference_formats` holds exactly `REFERENCE_SCOPES` — so a scope added to
 * a migration and not to this file is caught there, and a scope added to this
 * file and classified nowhere is caught here. Together they close the loop
 * the database test closes alone only at the end of the longest job.
 */
describe('the clean slate classifies every counter the code declares', () => {
  it('names every scope in REFERENCE_SCOPES in exactly one list', () => {
    const { unclassified, missing } = classifySequences([...REFERENCE_SCOPES]);

    expect(
      unclassified,
      'reference scopes that neither RESET_SEQUENCES nor PRESERVE_SEQUENCES ' +
        'names. Add each to one of them in scripts/lib/clean-slate.mjs, with ' +
        'the reason: reset it if the table it numbers is emptied, preserve it ' +
        'if that table survives',
    ).toEqual([]);

    expect(
      missing,
      'counters a clean-slate list names that REFERENCE_SCOPES does not ' +
        'declare. Either the scope was removed and the list is stale, or the ' +
        'name is misspelled',
    ).toEqual([]);
  });

  it('keeps the two lists disjoint, so each counter has one verdict', () => {
    const both = RESET_SEQUENCES.filter((scope: string) =>
      PRESERVE_SEQUENCES.includes(scope),
    );
    expect(both, 'a counter cannot be both reset and preserved').toEqual([]);
  });

  it('classifies the Phase 5 capital counters, and resets both', () => {
    // Named rather than left to the loop above, because this is the pair the
    // CI database gate failed on and the regression is specifically theirs.
    // The voucher *is* the `capital_fundings` row, which the clean slate
    // empties, so the client's first voucher is CV2600001 — not a number
    // carried over from a demonstration.
    expect(RESET_SEQUENCES).toContain('capital_funding');
    expect(RESET_SEQUENCES).toContain('capital_voucher');
    expect(PRESERVE_SEQUENCES).not.toContain('capital_voucher');
  });

  it('still reports an unknown scope rather than passing it silently', () => {
    // The guard above is only worth anything if classifySequences actually
    // objects, so this proves the mechanism on a scope that will never exist.
    const { unclassified } = classifySequences([
      ...REFERENCE_SCOPES,
      'scope_a_later_migration_invented',
    ]);
    expect(unclassified).toEqual(['scope_a_later_migration_invented']);
  });
});

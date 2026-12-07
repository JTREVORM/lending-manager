/**
 * The audit trail's before-and-after, as a person reads it.
 *
 * Phase 9, F9-06. The trail used to render the pair with `JSON.stringify`, so
 * the Owner saw `{"before":{"status":"open"},"after":{"variance":-2000,
 * "variance_journal_entry_id":null}}`. These tests are the shape of what
 * replaced it, and — more importantly — the two things that must *not* happen
 * while making it readable:
 *
 *   1. **No value becomes money.** A figure whose units this layer cannot
 *      know must not acquire a currency. A wrong currency on an audit record
 *      is worse than a bare number.
 *   2. **Nothing is dropped.** Not an unchanged field, not an identifier.
 *      An audit trail that hides part of the change has stopped being one.
 */
import { describe, expect, it } from 'vitest';

import {
  auditChangeRows,
  auditChangeSummary,
  auditFieldLabel,
  auditValueText,
} from '@/lib/domain/audit-changes';

describe('a column name, in words', () => {
  it('turns snake_case into a sentence', () => {
    expect(auditFieldLabel('variance_written_off')).toBe('Variance written off');
    expect(auditFieldLabel('status')).toBe('Status');
  });

  it('drops a trailing _id, which tells the reader nothing', () => {
    expect(auditFieldLabel('variance_journal_entry_id')).toBe('Variance journal entry');
    expect(auditFieldLabel('branch_id')).toBe('Branch');
  });

  it('leaves a column called exactly `id` alone rather than blanking it', () => {
    expect(auditFieldLabel('id')).toBe('Id');
  });
});

describe('a stored value, as a person should see it', () => {
  it('says "Not set" rather than null', () => {
    expect(auditValueText(null)).toBe('Not set');
    expect(auditValueText(undefined)).toBe('Not set');
  });

  it('says Yes and No rather than true and false', () => {
    expect(auditValueText(true)).toBe('Yes');
    expect(auditValueText(false)).toBe('No');
  });

  it('groups a number without claiming a currency', () => {
    expect(auditValueText(3477990)).toBe('3,477,990');
    expect(auditValueText(-2000)).toBe('-2,000');
    expect(auditValueText(0)).toBe('0');
  });

  it('never prints a currency symbol or code', () => {
    for (const value of [1, -2000, 3477990, 0.5]) {
      expect(auditValueText(value)).not.toMatch(/UGX|USD|[$£€]/);
    }
  });

  it('distinguishes an empty string from a missing one', () => {
    expect(auditValueText('')).toBe('Empty');
    expect(auditValueText('reconciled')).toBe('reconciled');
  });

  it('flattens a nested object into labelled parts rather than braces', () => {
    expect(auditValueText({ cash_at_hand: 500, bank: null })).toBe(
      'Cash at hand: 500; Bank: Not set',
    );
    expect(auditValueText({})).toBe('Nothing');
    expect(auditValueText([])).toBe('Nothing');
    expect(auditValueText([1, 2])).toBe('1, 2');
  });

  it('produces no braces, brackets or bare nulls anywhere', () => {
    const text = auditValueText({ a: null, b: [1, { c: true }], d: 'x' });
    expect(text).not.toMatch(/[{}[\]]/);
    expect(text).not.toMatch(/\bnull\b/);
  });
});

describe('the rows of one change', () => {
  const before = { status: 'open', reason: null };
  const after = {
    status: 'reconciled',
    reason: null,
    variance: -2000,
    variance_journal_entry_id: null,
  };

  it('puts what changed first', () => {
    const rows = auditChangeRows(before, after);
    expect(rows[0]?.field).toBe('Status');
    expect(rows[0]?.before).toBe('open');
    expect(rows[0]?.after).toBe('reconciled');
    expect(rows[0]?.changed).toBe(true);
  });

  it('keeps the fields that did not change', () => {
    const rows = auditChangeRows(before, after);
    const reason = rows.find((r) => r.field === 'Reason');
    expect(reason).toBeDefined();
    expect(reason?.changed).toBe(false);
  });

  it('loses no column from either side', () => {
    const rows = auditChangeRows(before, after);
    expect(new Set(rows.map((r) => r.field))).toEqual(
      new Set(['Status', 'Reason', 'Variance', 'Variance journal entry']),
    );
  });

  it('reads a record that did not exist before as a recording, not a change', () => {
    const rows = auditChangeRows(null, { amount: 800000 });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.before).toBeNull();
    expect(rows[0]?.after).toBe('800,000');
    expect(auditChangeSummary(null, { amount: 800000 })).toBe('What was recorded (1)');
  });

  it('reads a record that no longer exists as a removal', () => {
    expect(auditChangeSummary({ amount: 1 }, null)).toBe('What was removed (1)');
  });

  it('says so when the values were restated and nothing moved', () => {
    expect(auditChangeSummary({ status: 'open' }, { status: 'open' })).toBe(
      'What changed (the values were restated)',
    );
  });

  it('counts the changed fields in the summary', () => {
    // Two, not three. `variance_journal_entry_id` is absent before and null
    // after, which is not a change a reader cares about and is not counted as
    // one — while `variance`, absent before and a figure after, is.
    expect(auditChangeSummary(before, after)).toBe('What changed (2)');
  });

  it('marks an identifier as a reference rather than as a fact', () => {
    const rows = auditChangeRows(null, {
      branch_id: '527850cb-8e04-4244-b9e9-d9aee0cb8a95',
      physical_count: 3475990,
    });
    expect(rows.find((r) => r.field === 'Branch')?.reference).toBe(true);
    expect(rows.find((r) => r.field === 'Physical count')?.reference).toBe(false);
  });

  it('still shows the identifier, because an audit record may not hide one', () => {
    const rows = auditChangeRows(null, {
      branch_id: '527850cb-8e04-4244-b9e9-d9aee0cb8a95',
    });
    expect(rows[0]?.after).toBe('527850cb-8e04-4244-b9e9-d9aee0cb8a95');
  });

  it('tells a record that never existed apart from a column that was blank', () => {
    const created = auditChangeRows(null, { reason: null });
    expect(created[0]?.before).toBeNull();

    const blanked = auditChangeRows({ reason: 'x' }, { reason: null });
    expect(blanked[0]?.before).toBe('x');
    expect(blanked[0]?.after).toBe('Not set');
  });

  it('returns nothing when there is nothing on either side', () => {
    expect(auditChangeRows(null, null)).toEqual([]);
    expect(auditChangeSummary(null, null)).toBe('What changed');
  });

  it('survives a value that is not a record at all', () => {
    expect(auditChangeRows('not a record', null)).toEqual([]);
    expect(auditChangeRows(null, 42)).toEqual([]);
  });
});

describe('two columns that would read the same', () => {
  it('keeps them apart rather than showing one heading twice', () => {
    // `branch_id` becomes "Branch". A table that also has a `branch` column
    // would otherwise produce two rows under one heading, and the reader could
    // not tell which was which.
    const rows = auditChangeRows(
      { branch: 'Bugolobi', branch_id: 'a' },
      { branch: 'Kyanja', branch_id: 'b' },
    );

    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((r) => r.field))).toEqual(new Set(['Branch', 'Branch id']));
  });

  it('still drops the _id when there is nothing to collide with', () => {
    const rows = auditChangeRows(null, { branch_id: 'a' });
    expect(rows[0]?.field).toBe('Branch');
  });
});

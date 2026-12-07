/**
 * Turning an audit entry's before-and-after into something a person reads.
 *
 * ## The defect this replaces
 *
 * The trail used to render the pair as `JSON.stringify({ before, after })`,
 * so the Owner — whose own workflow is "read the audit trail" — was shown
 *
 * ```json
 * { "before": { "status": "open" },
 *   "after": { "reason": null, "variance": -2000,
 *              "variance_written_off": 0,
 *              "variance_journal_entry_id": null } }
 * ```
 *
 * Braces, `null`, column names and bare identifiers. Phase 9 recorded it as
 * F9-06.
 *
 * ## What is deliberately *not* done here
 *
 * **No value is reformatted as money.** `variance: -2000` is a figure in a
 * column whose units this module cannot know — minor units in one table,
 * whole shillings in another — and a wrong currency on an audit record is
 * worse than a plain number. Numbers are given thousands separators, which
 * changes how a quantity is read but never what it is, and nothing else.
 *
 * **Nothing is hidden.** An identifier is still shown, because an audit trail
 * that drops a reference is no longer a complete record of the change. What
 * changes is that it is labelled in words and marked as a reference rather
 * than sitting unexplained among the facts.
 *
 * **No field is renamed by a lookup table.** A per-column dictionary would
 * drift the moment a migration adds a column — and Phase 7 is adding columns
 * now. The field name is turned into words mechanically, which is right often
 * enough to be worth it and never silently wrong about which column it is.
 */

/** One row of the before-and-after, ready to render. */
export interface AuditChangeRow {
  /** The column, in words. */
  readonly field: string;
  /** What it was. `null` means the record did not exist before. */
  readonly before: string | null;
  /** What it became. `null` means the record no longer exists. */
  readonly after: string | null;
  /** True when the two differ — the rows a reader is actually looking for. */
  readonly changed: boolean;
  /** True when the value is an opaque reference rather than a fact. */
  readonly reference: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `variance_written_off` → `Variance written off`; `..._id` loses the `_id`. */
export function auditFieldLabel(column: string): string {
  const trimmed = column.replace(/_id$/, '');
  const words = (trimmed === '' ? column : trimmed).replaceAll('_', ' ').trim();
  if (words === '') return column;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * One stored value, as a person should see it.
 *
 * Returns `undefined` when the key was absent altogether, which the caller
 * tells apart from a key that is present and null.
 */
export function auditValueText(value: unknown): string {
  if (value === null || value === undefined) return 'Not set';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value.toLocaleString('en-GB') : String(value);
  }
  if (typeof value === 'string') return value === '' ? 'Empty' : value;
  if (Array.isArray(value)) {
    return value.length === 0
      ? 'Nothing'
      : value.map((v) => auditValueText(v)).join(', ');
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return 'Nothing';
    return entries
      .map(([k, v]) => `${auditFieldLabel(k)}: ${auditValueText(v)}`)
      .join('; ');
  }
  // Nothing else can come out of `JSON.parse`, so this arm is only reached if
  // a caller hands us a value that never came from the audit column at all. A
  // bigint is still a figure and is read as one; anything else is named rather
  // than stringified into `[object Object]`.
  if (typeof value === 'bigint') return value.toLocaleString('en-GB');
  return `(${typeof value})`;
}

/** True for a value that is a reference rather than something to read. */
function isReference(column: string, value: unknown): boolean {
  if (typeof value === 'string' && UUID.test(value)) return true;
  return /(^|_)id$/.test(column) && value !== null && value !== undefined;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/**
 * The before-and-after of one audit entry, as rows.
 *
 * Changed fields come first, because they are what the reader opened the
 * disclosure for; the rest follow in the order the record gives them, so that
 * nothing is dropped.
 */
export function auditChangeRows(
  before: unknown,
  after: unknown,
): readonly AuditChangeRow[] {
  const was = asRecord(before);
  const now = asRecord(after);
  if (was === null && now === null) return [];

  const columns: string[] = [];
  for (const key of Object.keys(was ?? {})) columns.push(key);
  for (const key of Object.keys(now ?? {})) if (!columns.includes(key)) columns.push(key);

  // Two columns can collapse to one label: `branch_id` becomes "Branch", and a
  // table that also has a `branch` column would then show two rows with the
  // same heading and no way to tell them apart. Where that happens the `_id`
  // one keeps its own name, which is ugly and unambiguous, in that order of
  // priority — an audit trail may be hard to read before it may be wrong.
  const labelCount = new Map<string, number>();
  for (const column of columns) {
    const label = auditFieldLabel(column);
    labelCount.set(label, (labelCount.get(label) ?? 0) + 1);
  }
  const labelFor = (column: string): string => {
    const label = auditFieldLabel(column);
    if ((labelCount.get(label) ?? 0) < 2) return label;
    const words = column.replaceAll('_', ' ').trim();
    return words.charAt(0).toUpperCase() + words.slice(1);
  };

  const rows = columns.map((column) => {
    const hadIt = was !== null && column in was;
    const hasIt = now !== null && column in now;
    const oldValue = hadIt ? was[column] : undefined;
    const newValue = hasIt ? now[column] : undefined;

    // A record that did not exist has no "before" at all, which is not the
    // same as a column that was null — the first is "this is new", the second
    // is "this was blank", and the trail must not blur them.
    const beforeText = was === null ? null : auditValueText(oldValue);
    const afterText = now === null ? null : auditValueText(newValue);

    return {
      field: labelFor(column),
      before: beforeText,
      after: afterText,
      changed: beforeText !== afterText,
      reference: isReference(column, hasIt ? newValue : oldValue),
    };
  });

  return [...rows.filter((r) => r.changed), ...rows.filter((r) => !r.changed)];
}

/** A one-line summary for the disclosure's own label. */
export function auditChangeSummary(before: unknown, after: unknown): string {
  const rows = auditChangeRows(before, after);
  if (rows.length === 0) return 'What changed';
  if (asRecord(before) === null) return `What was recorded (${String(rows.length)})`;
  if (asRecord(after) === null) return `What was removed (${String(rows.length)})`;
  const changed = rows.filter((r) => r.changed).length;
  if (changed === 0) return 'What changed (the values were restated)';
  return `What changed (${String(changed)})`;
}

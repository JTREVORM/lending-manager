/**
 * Reading and writing CSV, for the registers that export and import.
 *
 * A module of its own, and not inside `components/ui/register-toolkit.tsx`,
 * for a measured reason: the universal export-and-print strip on every
 * register needs these three functions and nothing else, and importing them
 * from the toolkit pulled the selection hook, the dialog and the action menu
 * into forty page bundles that had no use for them — fifty kilobytes of it,
 * on the measurement in `tests/integration/bundle.test.ts`. The toolkit
 * re-exports them, so its own callers are unaffected.
 */

/**
 * One CSV cell.
 *
 * A text value starting with `=`, `+`, `-`, `@` or a control character is
 * prefixed with an apostrophe. Excel and LibreOffice read those as formulas,
 * and a client whose name or notes field begins with one would otherwise run
 * as a formula in whoever's spreadsheet opens the export. A number is left
 * alone: it is meant to be a number.
 */
export function csvCell(value: string | number | null): string {
  if (value === null) return '';

  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text) && typeof value !== 'number') text = `'${text}`;

  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(
  headers: readonly string[],
  rows: readonly (readonly (string | number | null)[])[],
): string {
  return [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
}

export function downloadCsv(filename: string, csv: string): void {
  // The byte-order mark is what makes Excel read the file as UTF-8. Without
  // it, a district or a client's name with a non-ASCII character opens as
  // mojibake, and the first thing a reader does with an export is check a name.
  const blob = new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

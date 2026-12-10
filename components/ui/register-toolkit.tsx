'use client';

/**
 * The controls a register has beyond its filters: selection, sorting, how many
 * rows are shown, CSV export, a dialog, and the per-row action menu.
 *
 * Two rules hold throughout, and they are what make these safe to add to a
 * screen that moves money.
 *
 * **Nothing here writes data.** Every row action is a link to the page that
 * already owns the operation, so the existing permission check, confirmation
 * step and approval rule all still happen, on the server, where they were. A
 * menu that posted a status change would be a second, weaker copy of rules
 * that exist once.
 *
 * **Nothing here queries.** Sorting, the extra filters and the row count all
 * act on the rows the server already returned for this page — rows this
 * reader was authorised to see. They never reach past the page, which is why
 * the summary cards say "On this page" and the row count still comes from the
 * server's own count.
 */
import { ArrowDown, ArrowUp, ArrowUpDown, MoreVertical, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

// ---------------------------------------------------------------------------
// Selection
// ---------------------------------------------------------------------------

const NOTHING_SELECTED: ReadonlySet<string> = new Set();

export function useSelection(ids: readonly string[]) {
  /*
    A new set of rows — a filter, a sort, a different page — clears the
    selection. A tick carried onto rows the reader can no longer see is a tick
    they cannot remove, and an export of "the selected clients" they cannot
    check.

    The rows the selection belongs to are stored *with* it and compared during
    render, rather than cleared by an effect. An effect would render one frame
    with the stale ticks still shown, and on a register that frame is a tick
    against the wrong borrower.
  */
  const key = ids.join(',');
  const [state, setState] = useState<{
    readonly key: string;
    readonly selected: ReadonlySet<string>;
  }>({ key, selected: NOTHING_SELECTED });

  const selected = state.key === key ? state.selected : NOTHING_SELECTED;

  const allSelected = ids.length > 0 && ids.every((id) => selected.has(id));
  const someSelected = ids.some((id) => selected.has(id));

  return {
    selected,
    allSelected,
    someSelected,
    toggle(id: string): void {
      const next = new Set(selected);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      setState({ key, selected: next });
    },
    toggleAll(this: void): void {
      setState({ key, selected: allSelected ? NOTHING_SELECTED : new Set(ids) });
    },
  };
}

// ---------------------------------------------------------------------------
// Sorting
// ---------------------------------------------------------------------------

export type SortState<K extends string> = {
  readonly key: K;
  readonly dir: 'asc' | 'desc';
} | null;

/**
 * Sorts the rows this page returned.
 *
 * Deliberately not a database sort. The register's own ordering — newest
 * registration, oldest arrears — is the one the business reads it by and the
 * one pagination is built on; re-ordering the whole book from a column heading
 * would change which rows are on page one, silently. This re-orders the twenty
 * rows in front of the reader, which is what a column heading in a paginated
 * register can honestly promise.
 */
export function sortRows<T, K extends string>(
  rows: readonly T[],
  sort: SortState<K>,
  value: (row: T, key: K) => string | number,
): readonly T[] {
  if (sort === null) return rows;

  const factor = sort.dir === 'asc' ? 1 : -1;

  return [...rows].sort((a, b) => {
    const x = value(a, sort.key);
    const y = value(b, sort.key);
    if (typeof x === 'number' && typeof y === 'number') return (x - y) * factor;
    return String(x).localeCompare(String(y), 'en', { numeric: true }) * factor;
  });
}

/** Ascending, then descending, then back to the register's own order. */
export function nextSort<K extends string>(current: SortState<K>, key: K): SortState<K> {
  if (current?.key !== key) return { key, dir: 'asc' };
  if (current.dir === 'asc') return { key, dir: 'desc' };
  return null;
}

export function SortButton<K extends string>({
  label,
  column,
  sort,
  onSort,
}: {
  readonly label: string;
  readonly column: K;
  readonly sort: SortState<K>;
  readonly onSort: (key: K) => void;
}) {
  const active = sort !== null && sort.key === column;
  const Icon = !active ? ArrowUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown;

  return (
    <button
      type="button"
      className="register-sort"
      onClick={() => {
        onSort(column);
      }}
      aria-label={`Sort by ${label}${active ? (sort.dir === 'asc' ? ', ascending' : ', descending') : ''}`}
    >
      {label}
      <Icon aria-hidden="true" className="size-3.5" />
    </button>
  );
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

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

/** Enough CSV to read a file a person exported from a spreadsheet. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const source = text.replace(/^﻿/, '');

  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i] ?? '';

    if (quoted) {
      if (ch === '"' && source[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
      continue;
    }

    if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && source[i + 1] === '\n') i += 1;
      row.push(cell);
      if (row.some((value) => value.trim() !== '')) rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }

  row.push(cell);
  if (row.some((value) => value.trim() !== '')) rows.push(row);

  return rows;
}

// ---------------------------------------------------------------------------
// How many rows are shown
// ---------------------------------------------------------------------------

export const ROWS_PER_PAGE = [10, 20] as const;

export function RowsPerPage({
  value,
  onChange,
}: {
  readonly value: number;
  readonly onChange: (value: number) => void;
}) {
  return (
    <label className="register-rows">
      <span>Rows shown</span>
      <select
        value={value}
        onChange={(event) => {
          onChange(Number(event.target.value));
        }}
      >
        {ROWS_PER_PAGE.map((count) => (
          <option key={count} value={count}>
            {count}
          </option>
        ))}
      </select>
    </label>
  );
}

// ---------------------------------------------------------------------------
// A dialog
// ---------------------------------------------------------------------------

export function Dialog({
  title,
  onClose,
  children,
}: {
  readonly title: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    panel.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  return (
    <div
      className="register-dialog-backdrop"
      // A click on the backdrop closes it, which is the convention; the panel
      // stops its own clicks from reaching here.
      onClick={onClose}
      role="presentation"
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="register-dialog"
        onClick={(event) => {
          event.stopPropagation();
        }}
      >
        <div className="register-dialog-head">
          <h2>{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close">
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Row actions
// ---------------------------------------------------------------------------

export interface RowAction {
  readonly label: string;
  readonly href: string;
  readonly tone?: 'danger';
}

export function ActionMenu({
  label,
  actions,
}: {
  readonly label: string;
  readonly actions: readonly RowAction[];
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const onDown = (event: MouseEvent): void => {
      if (box.current && !box.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false);
    };

    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // A menu button that opens an empty menu is worse than no button: this
  // reader holds none of the capabilities the actions need.
  if (actions.length === 0) return null;

  return (
    <div className="register-menu" ref={box}>
      <button
        type="button"
        className="register-icon"
        aria-label={`More actions for ${label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setOpen((value) => !value);
        }}
      >
        <MoreVertical aria-hidden="true" className="size-4" />
      </button>
      {open ? (
        <ul role="menu" className="register-menu-list">
          {actions.map((action) => (
            <li key={action.label} role="none">
              <Link
                role="menuitem"
                href={action.href}
                className={action.tone === 'danger' ? 'register-menu-danger' : undefined}
                onClick={() => {
                  setOpen(false);
                }}
              >
                {action.label}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/**
 * A single row action as an icon.
 *
 * Given a reason, it renders as a disabled marker carrying that reason rather
 * than disappearing: "you cannot edit an archived client" is information, and
 * a row whose icons move about depending on its status is harder to scan than
 * one where the third icon is always the same thing.
 */
export function IconAction({
  href,
  title,
  children,
  disabledReason,
}: {
  readonly href: string;
  readonly title: string;
  readonly children: ReactNode;
  readonly disabledReason?: string;
}) {
  if (disabledReason !== undefined) {
    return (
      <span
        className="register-icon register-icon-disabled"
        title={disabledReason}
        aria-label={disabledReason}
        role="img"
      >
        {children}
      </span>
    );
  }

  return (
    <Link href={href} className="register-icon" title={title} aria-label={title}>
      {children}
    </Link>
  );
}

/** Narrows the rows this page returned. Never reaches past the page. */
export function usePageFilter<T>(rows: readonly T[], predicate: (row: T) => boolean) {
  return useMemo(() => rows.filter(predicate), [rows, predicate]);
}

'use client';

/**
 * Shared register controls for the Clients and Loan registers: selection,
 * page-row sorting, rows shown, CSV export, the More filters panel and
 * the per-row action menu. Nothing here writes data: every action is a link
 * to the existing page that owns the operation, so existing permission,
 * confirmation and approval rules remain authoritative.
 */
import Link from 'next/link';
import { ArrowDown, ArrowUp, ArrowUpDown, MoreVertical, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { supabase } from '@/integrations/supabase/client';
import { permissionsFor } from '@/lib/permissions/permissions';
import { isRoleKey } from '@/lib/permissions/roles';

/** The signed-in staff member's permissions, or null while loading. */
export function useRegisterPermissions(): ReadonlySet<string> | null {
  const [permissions, setPermissions] = useState<ReadonlySet<string> | null>(null);
  useEffect(() => {
    let live = true;
    const rpc = supabase.rpc as unknown as (
      name: string,
    ) => Promise<{ data: unknown; error: unknown }>;
    void rpc('current_session_context').then(({ data, error }) => {
      if (!live) return;
      const row = (Array.isArray(data) ? data[0] : data) as
        | { outcome?: string; role_keys?: unknown[]; must_change_password?: boolean }
        | null
        | undefined;
      if (error || !row || row.outcome !== 'ok' || row.must_change_password === true) {
        setPermissions(new Set());
        return;
      }
      const roles = (row.role_keys ?? []).filter(isRoleKey);
      setPermissions(new Set(permissionsFor(roles)));
    });
    return () => {
      live = false;
    };
  }, []);
  return permissions;
}

export function useSelection(ids: readonly string[]) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const key = ids.join(',');
  useEffect(() => setSelected(new Set()), [key]);
  const allSelected = ids.length > 0 && ids.every((id) => selected.has(id));
  const someSelected = ids.some((id) => selected.has(id));
  return {
    selected,
    allSelected,
    someSelected,
    toggle(id: string) {
      setSelected((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
    },
    toggleAll() {
      setSelected(allSelected ? new Set() : new Set(ids));
    },
  };
}

export type SortState<K extends string> = { key: K; dir: 'asc' | 'desc' } | null;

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

export function nextSort<K extends string>(current: SortState<K>, key: K): SortState<K> {
  if (current === null || current.key !== key) return { key, dir: 'asc' };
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
      onClick={() => onSort(column)}
      title={`Sort by ${label}`}
      aria-label={`Sort by ${label}${active ? (sort.dir === 'asc' ? ', ascending' : ', descending') : ''}`}
    >
      {label}
      <Icon aria-hidden="true" className="size-3.5" />
    </button>
  );
}

/** Quote a CSV cell; neutralise spreadsheet formula prefixes. */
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

export function downloadCsv(filename: string, csv: string) {
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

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
      <span>Rows per page</span>
      <select value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {ROWS_PER_PAGE.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Dialog({
  title,
  onClose,
  children,
}: {
  readonly title: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="register-dialog-backdrop" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="register-dialog"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="register-dialog-head">
          <h2>{title}</h2>
          <button type="button" onClick={onClose} title="Close" aria-label="Close">
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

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
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  if (actions.length === 0) return null;
  return (
    <div className="register-menu" ref={ref}>
      <button
        type="button"
        className="register-icon"
        title={`More actions for ${label}`}
        aria-label={`More actions for ${label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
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
                onClick={() => setOpen(false)}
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

/** Page-scoped extra filters: applied only to the rows the server returned. */
export function usePageFilter<T>(rows: readonly T[], predicate: (row: T) => boolean) {
  return useMemo(() => rows.filter(predicate), [rows, predicate]);
}

/** Minimal CSV parser for the import preview (quoted fields supported). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i] ?? '';
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(cell);
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

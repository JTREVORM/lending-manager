'use client';

/**
 * The row of tools above a register: export, print, refresh, extra filters,
 * and — where a register has one — an import.
 *
 * Export and the extra filters act on the rows the server returned for this
 * page; print and refresh are the browser's own. The import is the only
 * control here that writes anything, and it writes through the registration
 * the application already performs, one record at a time.
 */
import { Download, Filter, Layers, Printer, RefreshCw, Upload } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition, type ReactNode } from 'react';

import { DataTable, TableCell, TableHead, TableRow } from '@/components/ui/data-table';
import { Dialog, parseCsv } from '@/components/ui/register-toolkit';
import {
  CLIENT_IMPORT_MAX_ROWS,
  type ClientImportResult,
} from '@/lib/clients/import-columns';

export interface ImportSpec {
  readonly title: string;
  /** Columns a row must carry. */
  readonly required: readonly string[];
  /** Columns written when present. */
  readonly optional?: readonly string[];
  /** The column checked for repeats, in the file and against this page. */
  readonly duplicateColumn: string;
  /** Values of that column already registered, normalised the same way. */
  readonly existing: ReadonlySet<string>;
  /** Saves the checked rows. Resolves to what happened to each one. */
  readonly save: (
    rows: readonly Readonly<Record<string, string>>[],
  ) => Promise<ClientImportResult>;
}

export function RegisterToolsBar({
  importSpec,
  onExport,
  exportLabel,
  filters,
  activeFilters,
  byProductHref,
  print,
  refresh,
}: {
  readonly importSpec?: ImportSpec;
  readonly onExport: () => void;
  readonly exportLabel: string;
  /** The contents of the "More filters" dialog. */
  readonly filters?: ReactNode;
  readonly activeFilters?: number;
  readonly byProductHref?: string;
  readonly print?: boolean;
  readonly refresh?: boolean;
}) {
  const [dialog, setDialog] = useState<'import' | 'filters' | null>(null);
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const active = activeFilters ?? 0;

  return (
    <div className="register-tools print:hidden">
      {byProductHref === undefined ? null : (
        <Link href={byProductHref} className="register-tool">
          <Layers aria-hidden="true" className="size-4" /> By product
        </Link>
      )}

      {importSpec === undefined ? null : (
        <button
          type="button"
          className="register-tool"
          onClick={() => {
            setDialog('import');
          }}
        >
          <Upload aria-hidden="true" className="size-4" /> {importSpec.title}
        </button>
      )}

      <button
        type="button"
        className="register-tool"
        onClick={onExport}
        title={exportLabel}
      >
        <Download aria-hidden="true" className="size-4" /> Export
      </button>

      {print === true ? (
        <button
          type="button"
          className="register-tool"
          onClick={() => {
            window.print();
          }}
        >
          <Printer aria-hidden="true" className="size-4" /> Print
        </button>
      ) : null}

      {refresh === true ? (
        <button
          type="button"
          className="register-tool"
          disabled={refreshing}
          onClick={() => {
            startRefresh(() => {
              router.refresh();
            });
          }}
        >
          <RefreshCw
            aria-hidden="true"
            className={refreshing ? 'size-4 animate-spin' : 'size-4'}
          />
          {refreshing ? 'Refreshing…' : 'Refresh'}
        </button>
      ) : null}

      {filters === undefined ? null : (
        <button
          type="button"
          className="register-tool"
          onClick={() => {
            setDialog('filters');
          }}
        >
          <Filter aria-hidden="true" className="size-4" /> More filters
          {active > 0 ? <span className="register-tool-count">{active}</span> : null}
        </button>
      )}

      {dialog === 'filters' && filters !== undefined ? (
        <Dialog
          title="More filters"
          onClose={() => {
            setDialog(null);
          }}
        >
          {filters}
          <div className="register-dialog-actions">
            <button
              type="button"
              className="register-tool"
              onClick={() => {
                setDialog(null);
              }}
            >
              Done
            </button>
          </div>
        </Dialog>
      ) : null}

      {dialog === 'import' && importSpec !== undefined ? (
        <ImportDialog
          spec={importSpec}
          onClose={() => {
            setDialog(null);
          }}
        />
      ) : null}
    </div>
  );
}

interface Checked {
  readonly line: number;
  readonly cells: readonly string[];
  readonly record: Readonly<Record<string, string>>;
  readonly problems: readonly string[];
}

function ImportDialog({
  spec,
  onClose,
}: {
  readonly spec: ImportSpec;
  readonly onClose: () => void;
}) {
  const [rows, setRows] = useState<readonly (readonly string[])[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ClientImportResult | null>(null);
  const [saving, startSaving] = useTransition();
  const router = useRouter();

  async function read(file: File): Promise<void> {
    setError(null);
    setRows(null);
    setResult(null);

    if (!/\.csv$/i.test(file.name)) {
      setError(
        'Choose a CSV file. Save an Excel workbook as CSV (comma separated) first.',
      );
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError('The file is larger than 2 MB.');
      return;
    }

    const parsed = parseCsv(await file.text());
    if (parsed.length < 2) {
      setError('The file has no records below the header row.');
      return;
    }
    setRows(parsed);
  }

  const header = (rows?.[0] ?? []).map((name) => name.trim().toLowerCase());
  const missing = spec.required.filter((column) => !header.includes(column));
  const duplicateAt = header.indexOf(spec.duplicateColumn);
  const known = [...spec.required, ...(spec.optional ?? [])];

  const seen = new Set<string>();
  const checked: readonly Checked[] = (rows ?? []).slice(1).map((cells, index) => {
    const problems: string[] = [];
    const record: Record<string, string> = {};

    for (const column of known) {
      const at = header.indexOf(column);
      const value = at < 0 ? '' : (cells[at] ?? '').trim();
      if (value !== '') record[column] = value;
      if (spec.required.includes(column) && value === '')
        problems.push(`${column} missing`);
    }

    const key = duplicateAt < 0 ? '' : (cells[duplicateAt] ?? '').replace(/\s+/g, '');
    if (key !== '') {
      if (seen.has(key)) problems.push('repeated in this file');
      if (spec.existing.has(key)) problems.push('already registered');
      seen.add(key);
    }

    return { line: index + 2, cells, record, problems };
  });

  const valid = checked.filter((row) => row.problems.length === 0);
  const invalid = checked.length - valid.length;
  const tooMany = valid.length > CLIENT_IMPORT_MAX_ROWS;

  const canImport =
    missing.length === 0 && valid.length > 0 && !tooMany && result === null && !saving;

  return (
    <Dialog title={spec.title} onClose={onClose}>
      <p className="register-dialog-note">
        Required columns: {spec.required.join(', ')}.
        {spec.optional === undefined ? null : ` Optional: ${spec.optional.join(', ')}.`}{' '}
        Every record is checked and shown here before anything is saved, and each one is
        registered through the same form the New Client page uses — so the same rules
        apply.
      </p>

      <input
        type="file"
        accept=".csv,text/csv"
        aria-label="Choose a CSV file"
        disabled={saving}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void read(file);
        }}
      />

      {error === null ? null : (
        <p role="alert" className="register-dialog-error">
          {error}
        </p>
      )}

      {rows === null ? null : (
        <>
          {missing.length > 0 ? (
            <p role="alert" className="register-dialog-error">
              Missing columns: {missing.join(', ')}
            </p>
          ) : (
            <p className="register-dialog-note">
              {checked.length} records read · {valid.length} ready · {invalid} with
              problems
              {tooMany
                ? ` · too many to import at once (the limit is ${String(CLIENT_IMPORT_MAX_ROWS)})`
                : ''}
            </p>
          )}

          {/* The shared table shell, for the reasons it exists: the preview
              is wider than the dialog, so it needs a scroller a keyboard can
              reach, and it needs to say what it is. */}
          <div className="register-preview">
            <DataTable
              caption={`${spec.title}: every record read from the file, with what is wrong with it`}
              density="compact"
              maxHeight="22rem"
              stickyHeader
            >
              <thead>
                <tr>
                  <TableHead>Row</TableHead>
                  {(rows[0] ?? []).map((name, index) => (
                    <TableHead key={`${name}-${String(index)}`}>{name}</TableHead>
                  ))}
                  <TableHead>Check</TableHead>
                </tr>
              </thead>
              <tbody>
                {checked.slice(0, 50).map((row) => {
                  const outcome = result?.rows.find((one) => one.line === row.line);
                  return (
                    <TableRow key={row.line}>
                      <TableCell>{row.line}</TableCell>
                      {row.cells.map((cell, index) => (
                        <TableCell key={`${String(row.line)}-${String(index)}`}>
                          {cell}
                        </TableCell>
                      ))}
                      <TableCell
                        className={
                          row.problems.length > 0 || outcome?.ok === false
                            ? 'register-dialog-error'
                            : undefined
                        }
                      >
                        {row.problems.length > 0
                          ? row.problems.join('; ')
                          : outcome === undefined
                            ? 'Ready'
                            : outcome.ok
                              ? 'Registered'
                              : (outcome.message ?? 'Refused')}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </tbody>
            </DataTable>
          </div>

          {checked.length > 50 ? (
            <p className="register-dialog-note">
              The first 50 records are shown. All {checked.length} are checked and
              imported.
            </p>
          ) : null}
        </>
      )}

      {result === null ? null : (
        <p
          role="status"
          className={
            result.refused > 0 ? 'register-dialog-error' : 'register-dialog-note'
          }
        >
          {result.message}
        </p>
      )}

      <div className="register-dialog-actions">
        <button type="button" className="register-tool" onClick={onClose}>
          {result === null ? 'Cancel' : 'Close'}
        </button>
        <button
          type="button"
          className="register-tool register-tool-primary"
          disabled={!canImport}
          onClick={() => {
            startSaving(async () => {
              const outcome = await spec.save(valid.map((row) => row.record));
              setResult(outcome);
              // The register behind the dialog is now out of date by however
              // many records were written.
              if (outcome.created > 0) router.refresh();
            });
          }}
        >
          {saving
            ? 'Importing…'
            : `Import ${String(valid.length)} ${valid.length === 1 ? 'record' : 'records'}`}
        </button>
      </div>
    </Dialog>
  );
}

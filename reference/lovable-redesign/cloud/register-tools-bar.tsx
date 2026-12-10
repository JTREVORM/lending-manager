'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Download, Filter, Layers, Printer, RefreshCw, Upload } from 'lucide-react';
import { useState, useTransition, type ReactNode } from 'react';

import { Dialog, parseCsv } from './register-toolkit';

export interface ImportSpec {
  readonly title: string;
  readonly required: readonly string[];
  readonly duplicateColumn: string;
  readonly existing: ReadonlySet<string>;
  readonly unavailable: string;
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
  readonly filters: ReactNode;
  readonly activeFilters: number;
  readonly byProductHref?: string;
  readonly print?: boolean;
  readonly refresh?: boolean;
}) {
  const [dialog, setDialog] = useState<'import' | 'filters' | null>(null);
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  return (
    <div className="register-tools" data-register-tools>
      {byProductHref !== undefined ? (
        <Link href={byProductHref} className="register-tool" title="Loans grouped by product">
          <Layers aria-hidden="true" className="size-4" /> By Product
        </Link>
      ) : null}
      {importSpec !== undefined ? (
        <button type="button" className="register-tool" onClick={() => setDialog('import')}>
          <Upload aria-hidden="true" className="size-4" /> {importSpec.title}
        </button>
      ) : null}
      <button type="button" className="register-tool" onClick={onExport} title={exportLabel}>
        <Download aria-hidden="true" className="size-4" /> Export
      </button>
      {print === true ? (
        <button type="button" className="register-tool" onClick={() => window.print()}>
          <Printer aria-hidden="true" className="size-4" /> Print
        </button>
      ) : null}
      {refresh === true ? (
        <button
          type="button"
          className="register-tool"
          disabled={refreshing}
          onClick={() => startRefresh(() => router.refresh())}
        >
          <RefreshCw aria-hidden="true" className={refreshing ? 'size-4 animate-spin' : 'size-4'} />
          {refreshing ? 'Refreshing…' : 'Refresh'}
        </button>
      ) : null}
      <button type="button" className="register-tool" onClick={() => setDialog('filters')}>
        <Filter aria-hidden="true" className="size-4" /> More Filters
        {activeFilters > 0 ? <span className="register-tool-count">{activeFilters}</span> : null}
      </button>

      {dialog === 'filters' ? (
        <Dialog title="More filters" onClose={() => setDialog(null)}>
          {filters}
          <div className="register-dialog-actions">
            <button type="button" className="register-tool" onClick={() => setDialog(null)}>
              Done
            </button>
          </div>
        </Dialog>
      ) : null}
      {dialog === 'import' && importSpec !== undefined ? (
        <ImportDialog spec={importSpec} onClose={() => setDialog(null)} />
      ) : null}
    </div>
  );
}

function ImportDialog({ spec, onClose }: { readonly spec: ImportSpec; readonly onClose: () => void }) {
  const [rows, setRows] = useState<string[][] | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function read(file: File) {
    setError(null);
    setRows(null);
    if (!/\.csv$/i.test(file.name)) {
      setError('Choose a CSV file. Save Excel workbooks as CSV (comma separated) first.');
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

  const header = rows?.[0]?.map((h) => h.trim().toLowerCase()) ?? [];
  const missing = spec.required.filter((c) => !header.includes(c));
  const dupIndex = header.indexOf(spec.duplicateColumn);
  const seen = new Set<string>();
  const records = (rows ?? []).slice(1).map((r) => {
    const problems: string[] = [];
    spec.required.forEach((c) => {
      const i = header.indexOf(c);
      if (i >= 0 && (r[i] ?? '').trim() === '') problems.push(`${c} missing`);
    });
    const key = dupIndex >= 0 ? (r[dupIndex] ?? '').replace(/\s+/g, '') : '';
    if (key !== '') {
      if (seen.has(key)) problems.push('duplicate in file');
      if (spec.existing.has(key)) problems.push('already registered');
      seen.add(key);
    }
    return { cells: r, problems };
  });
  const invalid = records.filter((r) => r.problems.length > 0).length;

  return (
    <Dialog title={spec.title} onClose={onClose}>
      <p className="register-dialog-note">
        Required columns: {spec.required.join(', ')}. Records are validated and previewed here
        before anything is saved.
      </p>
      <input
        type="file"
        accept=".csv,text/csv"
        aria-label="Choose a CSV file"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void read(f);
        }}
      />
      {error !== null ? <p role="alert" className="register-dialog-error">{error}</p> : null}
      {rows !== null ? (
        <>
          {missing.length > 0 ? (
            <p role="alert" className="register-dialog-error">
              Missing columns: {missing.join(', ')}
            </p>
          ) : (
            <p className="register-dialog-note">
              {records.length} records read · {records.length - invalid} valid · {invalid} with problems
            </p>
          )}
          <div className="register-preview">
            <table>
              <thead>
                <tr>
                  {(rows[0] ?? []).map((h, i) => (
                    <th key={i}>{h}</th>
                  ))}
                  <th>Check</th>
                </tr>
              </thead>
              <tbody>
                {records.slice(0, 50).map((r, i) => (
                  <tr key={i}>
                    {r.cells.map((c, j) => (
                      <td key={j}>{c}</td>
                    ))}
                    <td className={r.problems.length ? 'register-dialog-error' : ''}>
                      {r.problems.length ? r.problems.join('; ') : 'OK'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
      <p className="register-dialog-note" data-import-unavailable>
        {spec.unavailable}
      </p>
      <div className="register-dialog-actions">
        <button type="button" className="register-tool" onClick={onClose}>
          Close
        </button>
        <button type="button" className="register-tool" disabled title={spec.unavailable}>
          Confirm import
        </button>
      </div>
    </Dialog>
  );
}

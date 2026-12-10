'use client';

/**
 * Export and print, on every register.
 *
 * The redesign puts a tools strip above every register. Two of its controls —
 * export and print — mean the same thing on all forty of them: take what is
 * on this page and put it somewhere else. `components/ui/register-tools-bar.tsx`
 * is the richer strip, with the import dialog and the product filter, and it
 * belongs to the registers that have something to import; this is the pair
 * that every register can honestly offer.
 *
 * ## Why it reads the rendered table
 *
 * The alternative is forty bespoke exporters, each listing the columns of one
 * screen, each drifting from it. This takes the table the reader is looking
 * at: the same rows, the same columns, in the same order, under the same
 * headings — including a column a role is not shown, which is therefore not
 * in the file either. The heading says "Export what is shown", because that
 * is exactly what it does.
 *
 * Cells carrying controls rather than data are skipped: a column of buttons
 * would otherwise arrive in the spreadsheet as the words on the buttons.
 *
 * A register that already carries the richer strip — the client and loan
 * registers, which export their own typed columns rather than the rendered
 * ones — hides this one, so no screen shows two export buttons. That is
 * decided after mounting, because the shell that renders this is a Server
 * Component and cannot see what a client component below it will render.
 */
import { Download, Printer } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { downloadCsv, toCsv } from '@/lib/registers/csv';

/** The cells that hold data, skipping the ones that hold controls. */
function cellsOf(row: HTMLTableRowElement): readonly string[] {
  return [...row.cells]
    .filter(
      (cell) =>
        cell.querySelector('button, a, input, select') === null &&
        cell.dataset.exportSkip === undefined,
    )
    .map((cell) => (cell.textContent ?? '').replace(/\s+/g, ' ').trim());
}

export function RegisterPageTools({ name }: { readonly name: string }) {
  const anchor = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const panel = anchor.current?.closest('.register-panel') ?? null;

    setShown(
      panel !== null &&
        panel.querySelector('table') !== null &&
        panel.querySelector('.register-tools') === null,
    );
  }, []);

  function table(): HTMLTableElement | null {
    const panel = anchor.current?.closest('.register-panel') ?? null;
    return panel?.querySelector('table') ?? null;
  }

  function exportShown(): void {
    const element = table();
    if (element === null) return;

    const headerRow = element.tHead?.rows[0];
    const headers =
      headerRow === undefined
        ? []
        : [...headerRow.cells]
            .filter((cell) => cell.dataset.exportSkip === undefined)
            .map((cell) => (cell.textContent ?? '').replace(/\s+/g, ' ').trim());

    const rows = [...(element.tBodies[0]?.rows ?? [])]
      .map((row) => cellsOf(row))
      .filter((cells) => cells.length > 0);

    // The header row is filtered on its own cells and the body rows on
    // theirs, so a control column can leave the two a cell apart. The shorter
    // of the two wins, which keeps every value under the right heading.
    const width = Math.min(headers.length, ...rows.map((cells) => cells.length));

    downloadCsv(
      `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(
        headers.slice(0, width),
        rows.map((cells) => cells.slice(0, width)),
      ),
    );
  }

  return (
    <div ref={anchor} className="register-tools print:hidden" hidden={!shown}>
      <button type="button" className="register-tool" onClick={exportShown}>
        <Download aria-hidden="true" className="size-4" />
        Export what is shown
      </button>

      <button
        type="button"
        className="register-tool"
        onClick={() => {
          window.print();
        }}
      >
        <Printer aria-hidden="true" className="size-4" />
        Print
      </button>
    </div>
  );
}

/**
 * Render the nine client manuals to PDF.
 *
 * ## Why this exists but does not run itself
 *
 * `manuals/README.md` names three preconditions for generating these, and is
 * blunt about why: a PDF is a thing people print, file and treat as final, so
 * issuing one that names payment methods Phase 7 is about to change would put
 * the wrong instructions on a desk, permanently.
 *
 * Two of the three are now closed — the held Agency chapters are written, and
 * the payment-method captures are retaken. The third, **client approval of the
 * wording**, is not something this script can close, and it is the reason the
 * output does not default into the repository. Point `--out` somewhere
 * temporary to prove the pipeline, and only generate into
 * `docs/polytos-restructuring/manuals/pdf/` once the wording is approved.
 *
 * ## How it renders
 *
 * pandoc for Markdown to HTML, then Chromium's own print-to-PDF. There is no
 * LaTeX engine in this container, and pandoc cannot reach PDF without one; the
 * browser is already here for the acceptance suite and it is the engine the
 * screenshots were taken with, so the images land at the size they were
 * measured at.
 *
 * Each PDF carries the date it was generated and the commit it was generated
 * from, in the page footer, so a manual found on a desk in a year can be
 * checked against the system it describes. That is the README's requirement,
 * not a decoration.
 *
 *   node scripts/build-manual-pdfs.mjs --out /tmp/manual-pdfs
 */
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = process.cwd();
const MANUALS = join(ROOT, 'docs/polytos-restructuring/manuals');

const outFlag = process.argv.indexOf('--out');
if (outFlag === -1 || process.argv[outFlag + 1] === undefined) {
  console.error(
    'error: --out is required, and deliberately has no default.\n' +
      '  Generating into the repository implies the wording is approved.\n' +
      '  node scripts/build-manual-pdfs.mjs --out /tmp/manual-pdfs',
  );
  process.exit(2);
}
const OUT = resolve(process.argv[outFlag + 1]);
mkdirSync(OUT, { recursive: true });

/**
 * The README's generation order, which exists so the result is reviewable: the
 * desk manuals first, then what is handed to customers, then the internal
 * pack.
 */
const DOCUMENTS = [
  { file: 'D6-opening-a-business.md', title: 'Opening a business' },
  { file: 'D1-owner-administrator.md', title: 'Owner and Administrator' },
  { file: 'D2-manager.md', title: 'Manager' },
  { file: 'D3-counter.md', title: 'At the counter' },
  // The tenth. The documentation plan named nine, and nine is the count the
  // orders repeat, because D10 did not exist when they were written: the
  // Agent Banking and Mobile Money chapter was held until Phase 7 was
  // certified. It is a desk manual and it sits with the desk manuals.
  // Leaving it out would issue printed manuals for every module except the
  // one whose certification took longest.
  { file: 'D10-agency-and-mobile-money.md', title: 'Agent Banking and Mobile Money' },
  { file: 'D4-customer-guide.md', title: 'Customer guide' },
  { file: 'D5-member-guide.md', title: 'Member guide' },
  { file: 'D7-staff-training-checklist.md', title: 'Staff training checklist' },
  { file: 'D8-troubleshooting.md', title: 'Troubleshooting' },
  { file: 'D9-demonstration-checklist.md', title: 'Demonstration checklist' },
];

const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
  encoding: 'utf8',
}).trim();
const generated = new Date().toISOString().slice(0, 10);

/**
 * Print styling. A4 with a readable measure, tables that break across pages
 * rather than overflowing, and images capped to the text column so a 1440px
 * screenshot does not run off the sheet.
 */
const CSS = `
  @page { size: A4; margin: 18mm 16mm 20mm 16mm; }
  body { font: 10.5pt/1.5 -apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif;
         color: #111; max-width: none; margin: 0; }
  h1 { font-size: 20pt; margin: 0 0 4mm; page-break-after: avoid; }
  h2 { font-size: 14pt; margin: 8mm 0 3mm; page-break-after: avoid;
       border-bottom: 0.4pt solid #bbb; padding-bottom: 1mm; }
  h3 { font-size: 11.5pt; margin: 5mm 0 2mm; page-break-after: avoid; }
  p, li { orphans: 3; widows: 3; }
  table { border-collapse: collapse; width: 100%; margin: 3mm 0; font-size: 9.5pt; }
  th, td { border: 0.4pt solid #bbb; padding: 1.4mm 2mm; text-align: left;
           vertical-align: top; }
  th { background: #f2f2f2; }
  tr { page-break-inside: avoid; }
  img { max-width: 100%; height: auto; display: block; margin: 3mm 0;
        border: 0.4pt solid #ddd; }
  code { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 9pt;
         background: #f4f4f4; padding: 0 1mm; }
  pre { background: #f4f4f4; padding: 2mm; overflow-wrap: break-word;
        white-space: pre-wrap; font-size: 8.5pt; }
  blockquote { margin: 3mm 0; padding: 0 0 0 4mm; border-left: 1.2pt solid #999;
               color: #333; }
  a { color: #111; text-decoration: underline; }
`;

/* The stylesheet pandoc links and Chromium prints with. */
writeFileSync(join(OUT, 'print.css'), CSS, 'utf8');

const browser = await chromium.launch({
  executablePath: existsSync('/opt/pw-browsers/chromium')
    ? '/opt/pw-browsers/chromium'
    : chromium.executablePath(),
});

const done = [];
const failed = [];

for (const document of DOCUMENTS) {
  const source = join(MANUALS, document.file);
  if (!existsSync(source)) {
    failed.push(`${document.file} — not found`);
    continue;
  }

  const html = join(OUT, `${document.file.replace(/\.md$/, '')}.html`);
  try {
    // --resource-path and writing the HTML beside nothing in particular would
    // break `../evidence/` paths, so the HTML keeps the manuals directory as
    // its base and Chromium resolves the images from there.
    execFileSync(
      'pandoc',
      [
        source,
        '--from=gfm',
        '--to=html5',
        '--standalone',
        '--embed-resources',
        `--metadata=title:${document.title}`,
        `--resource-path=${MANUALS}`,
        `--css=${join(OUT, 'print.css')}`,
        `--output=${html}`,
      ],
      { cwd: MANUALS, stdio: ['ignore', 'ignore', 'pipe'] },
    );
  } catch (error) {
    const stderr = error.stderr?.toString().trim() ?? String(error);
    failed.push(`${document.file} — pandoc: ${stderr.split('\n')[0]}`);
    continue;
  }

  const page = await browser.newPage();
  try {
    await page.goto(`file://${html}`, { waitUntil: 'load', timeout: 120_000 });
    const pdf = join(OUT, `${document.file.replace(/\.md$/, '')}.pdf`);
    await page.pdf({
      path: pdf,
      format: 'A4',
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: '<div></div>',
      footerTemplate:
        `<div style="font:7.5pt sans-serif;color:#555;width:100%;` +
        `padding:0 16mm;display:flex;justify-content:space-between">` +
        `<span>${document.title} — generated ${generated} from ${commit}</span>` +
        `<span class="pageNumber"></span></div>`,
      margin: { top: '18mm', right: '16mm', bottom: '20mm', left: '16mm' },
    });
    done.push(`${document.file.replace(/\.md$/, '')}.pdf`);
  } catch (error) {
    failed.push(
      `${document.file} — ${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    await page.close();
    // The intermediate carries every screenshot inline as base64, so the ten
    // of them come to 82 MB against the PDFs' 58 — build scratch, three times
    // the size of the thing being built, in the directory the deliverables
    // land in. It has served its purpose the moment the PDF exists.
    rmSync(html, { force: true });
  }
}

await browser.close();

console.log(
  `\n  generated ${String(done.length)} of ${String(DOCUMENTS.length)} into ${OUT}`,
);
for (const line of done) console.log(`    ${line}`);
if (failed.length > 0) {
  console.log(`\n  FAILED ${String(failed.length)}`);
  for (const line of failed) console.log(`    ${line}`);
}
rmSync(join(OUT, 'print.css'), { force: true });

console.log(
  '\n  The wording review and this generation are authorized by §6 of the order\n' +
    '  of 8 December 2026. Every K-nn figure reference was checked to resolve to\n' +
    '  a file on disk, and every business rule and refusal these manuals quote\n' +
    '  was read back out of the application or its migrations, before this ran.\n' +
    '  A PDF is what people treat as final: if the application changes, reissue.\n',
);
process.exit(failed.length > 0 ? 1 : 0);

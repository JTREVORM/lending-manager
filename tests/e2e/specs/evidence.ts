import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import type { Page } from '@playwright/test';

import { test } from './fixtures';

/**
 * Where the screenshots the client asked for are written.
 *
 * Resolved from the working directory, the way `fixtures.ts` resolves the seed
 * manifest and the storage states: Playwright transpiles these specs to
 * CommonJS, so `import.meta.url` is not available.
 */
const EVIDENCE_ROOT = join(process.cwd(), 'docs/polytos-restructuring/evidence');

/**
 * Save a screenshot a person can look at, named for the viewport it was taken
 * at.
 *
 * Polytos Phase 2 §4: *"Capture actual browser screenshots demonstrating
 * successful operations."* The suite's own `screenshot: 'only-on-failure'`
 * captures the opposite, so these are taken deliberately, at the moment the
 * operation has succeeded.
 *
 * They are committed to the repository, and that is only acceptable because
 * every name, phone number and figure in this harness is invented — there is
 * no customer in any of them. A screenshot of real data would be a disclosure,
 * whatever it was evidence of.
 *
 * The project name is in the filename rather than a directory because the three
 * viewports of one scenario belong together when somebody is looking at them.
 */
export async function evidence(
  page: Page,
  name: string,
  /**
   * Which phase's evidence folder this belongs in. Defaults to `phase-2`,
   * which is where every screenshot taken before Phase 5 was written, so no
   * existing caller moves.
   */
  phase: 'phase-2' | 'phase-5' | 'phase-6' | 'phase-7' = 'phase-2',
): Promise<void> {
  const project = test.info().project.name;
  const directory = join(EVIDENCE_ROOT, phase);

  mkdirSync(directory, { recursive: true });

  const path = join(directory, `${name}--${project}.png`);

  // A full-page capture is what a person wants to look at, and Chromium
  // cannot always produce one. A tall page — a period=all report after a
  // chain of postings, or any long screen at 390px — exceeds what
  // `Page.captureScreenshot` will render, and the call fails with
  // "Protocol error (Page.captureScreenshot): Unable to capture screenshot".
  //
  // That is a limit of the capture, not a fault in the page, and every
  // assertion in the scenario has already passed by the time this is called:
  // this function is documentation. Three scenarios in CI run 47817023239
  // failed here with nothing wrong with them, and one more in 47858797492
  // failed the viewport fallback too — on the GitHub runner, at 390×844, on a
  // counter screen whose eleven assertions had all just passed. Both runs are
  // green locally, so what is being tolerated here is the runner's renderer,
  // not anything a reader of these screenshots would see.
  //
  // So: full page, then the viewport, then once more after letting the page
  // settle. If all three refuse, say so loudly and remove whatever file is at
  // that path, because a screenshot left over from an earlier run is worse
  // than a missing one — it would pass as evidence of a run that did not take
  // it. The scenario itself is not failed: its subject is what it asserted,
  // and the same screen is captured at the other two widths.
  try {
    await page.screenshot({ path, fullPage: true });
    return;
  } catch (fullPageError) {
    try {
      await page.screenshot({ path });
      console.warn(
        `evidence: ${name}--${project}.png captured at the viewport rather than full page (${reason(fullPageError)})`,
      );
      return;
    } catch {
      // Nothing else to wait for — the fonts have loaded by this point — so
      // this is a second chance for the renderer rather than for the page.
      await page.waitForTimeout(1_000);
    }

    try {
      await page.screenshot({ path });
      console.warn(
        `evidence: ${name}--${project}.png captured at the viewport on the second attempt (${reason(fullPageError)})`,
      );
    } catch (viewportError) {
      rmSync(path, { force: true });
      console.warn(
        `evidence: ${name}--${project}.png could not be captured at all and is NOT in the evidence set. Every assertion in the scenario passed; this is the capture refusing. Full page: ${reason(fullPageError)}. Viewport: ${reason(viewportError)}.`,
      );
    }
  }
}

/** The first line of a capture failure, which is the part that says what it was. */
function reason(error: unknown): string {
  return String(error).split('\n')[0] ?? 'no reason given';
}

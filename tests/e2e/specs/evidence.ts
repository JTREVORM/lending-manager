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

/** Polytos Phase 3, Track A. Its own directory, beside Phase 2's. */
const EVIDENCE_PHASE_3 = join(
  process.cwd(),
  'docs/polytos-restructuring/evidence/phase-3',
);

/** Polytos Phase 4, Track A. Its own directory, beside Phase 3's. */
const EVIDENCE_PHASE_4 = join(
  process.cwd(),
  'docs/polytos-restructuring/evidence/phase-4',
);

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
   * Which phase's folder this belongs in. Defaults to `phase-2`, where every
   * screenshot taken before Phase 5 was written, so no existing caller moves.
   *
   * Integration note. Track A gave each phase a named function — `evidencePhase3`
   * and the three below it — and Track B gave this one an optional phase
   * argument. Both are kept: the named functions because Track A's call sites
   * use them and because a Phase 2 call site cannot silently start writing
   * somewhere else, and this argument because Track B's Phase 5 and Phase 6
   * call sites pass it. Neither track's evidence can land in the other's
   * directory by accident.
   */
  phase: 'phase-2' | 'phase-5' | 'phase-6' | 'phase-7' = 'phase-2',
): Promise<void> {
  await saveEvidence(page, name, join(EVIDENCE_ROOT, phase));
}

/**
 * The same, written to Phase 3's own directory.
 *
 * Polytos Phase 3 §11 asks for browser evidence of the phase's own screens.
 * A separate function rather than an argument on `evidence`, so that no Phase
 * 2 call site can silently start writing somewhere else.
 *
 * ## Passwords
 *
 * The authorization forbids a credential reaching a screenshot. The Phase 3
 * spec types its temporary passwords into `PasswordInput`, which is a
 * `type="password"` field — the characters are never rendered — and it never
 * prints one. This helper takes a full-page screenshot like Phase 2's, so the
 * masking is the input's, not a step this function performs.
 */
export async function evidencePhase3(page: Page, name: string): Promise<void> {
  await saveEvidence(page, name, EVIDENCE_PHASE_3);
}

/**
 * The same, written to Phase 4's own directory.
 *
 * Polytos Phase 4 §11 asks for browser evidence of the twenty-eight
 * acceptance scenarios, and §17 for the screenshots to be part of the
 * handover. A third function rather than an argument, for the reason the
 * second one exists: no earlier phase's call site can silently start writing
 * into this phase's evidence.
 */
export async function evidencePhase4(page: Page, name: string): Promise<void> {
  await saveEvidence(page, name, EVIDENCE_PHASE_4);
}

/** Polytos Phase 8, Track A. Its own directory, beside Phase 4's. */
const EVIDENCE_PHASE_8 = join(
  process.cwd(),
  'docs/polytos-restructuring/evidence/phase-8',
);

/**
 * The same, written to Phase 8's own directory.
 *
 * Polytos Phase 8 §13 lists thirty acceptance scenarios to be exercised in a
 * browser, and §18 asks the handover to report the browser evidence. A fourth
 * function rather than an argument, for the reason the second and third exist:
 * no earlier phase's call site can start writing into this phase's evidence,
 * and no call here can overwrite an approved screenshot of an earlier one.
 */
export async function evidencePhase8(page: Page, name: string): Promise<void> {
  await saveEvidence(page, name, EVIDENCE_PHASE_8);
}

/**
 * Polytos document-storage verification. Its own directory, beside Phase 8's.
 *
 * Not a phase's directory, because this is not a phase: it is the closure of
 * the one limitation Phase 4 (L-1) and Phase 8 (§16.1) both carried forward —
 * *"supporting-document upload is not verified through a browser against real
 * object storage"* — and the client's instruction is that it be resolved
 * before production acceptance. A directory of its own so that no approved
 * screenshot of Phases 2, 3, 4 or 8 can be overwritten by it.
 */
const EVIDENCE_STORAGE = join(
  process.cwd(),
  'docs/polytos-restructuring/evidence/document-storage',
);

export async function evidenceStorage(page: Page, name: string): Promise<void> {
  await saveEvidence(page, name, EVIDENCE_STORAGE);
}

/**
 * Polytos opening-business verification. Its own directory again.
 *
 * This closes Phase 8 §16.4 — *"the empty-installation path is verified at
 * the database layer, not in a browser"* — so it is the record of a business
 * being set up from nothing, not of a phase. Separate from every phase
 * directory for the reason the others are: no approved screenshot of Phases
 * 2, 3, 4 or 8 can be overwritten from here.
 */
const EVIDENCE_OPENING = join(
  process.cwd(),
  'docs/polytos-restructuring/evidence/opening-business',
);

export async function evidenceOpening(page: Page, name: string): Promise<void> {
  await saveEvidence(page, name, EVIDENCE_OPENING);
}

/**
 * Polytos Phase 10. The operational acceptance lifecycle, filed by scenario.
 *
 * One directory per scenario — `scenario-a`, `scenario-b`, … — because §9.0 of
 * `FINAL-OPERATIONAL-TEST-PLAN.md` asks for *"a screenshot of the stated
 * screen for each step, filed under `evidence/phase-10/<stage>/`"*, and a
 * reader checking Scenario D should not have to pick its screens out of
 * seventy.
 */
const EVIDENCE_PHASE_10 = join(
  process.cwd(),
  'docs/polytos-restructuring/evidence/phase-10',
);

export async function evidencePhase10(
  page: Page,
  scenario: string,
  name: string,
): Promise<void> {
  await saveEvidence(page, name, join(EVIDENCE_PHASE_10, `scenario-${scenario}`));
}

/**
 * The December 2026 loan-correction work: the four Owner-only workflows and
 * the reporting defect they depend on.
 *
 * Its own directory because a reader checking the correction release should
 * not have to pick its screens out of a phase folder.
 */
const EVIDENCE_CORRECTIONS = join(
  process.cwd(),
  'docs/polytos-restructuring/evidence/corrections',
);

export async function evidenceCorrections(page: Page, name: string): Promise<void> {
  await saveEvidence(page, name, EVIDENCE_CORRECTIONS);
}

async function saveEvidence(page: Page, name: string, directory: string): Promise<void> {
  const project = test.info().project.name;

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

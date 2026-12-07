import { mkdirSync } from 'node:fs';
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

  await page.screenshot({
    path: join(directory, `${name}--${project}.png`),
    fullPage: true,
  });
}

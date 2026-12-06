import { MONTH_ANCHOR_EXAMPLES } from '@/lib/domain/membership-settings';

import { evidencePhase8 } from './evidence';
import {
  expect,
  expectNoErrorBoundary,
  queryHarness,
  queryHarnessOne,
  stateFile,
  test,
  waitForHydration,
} from './fixtures';

/**
 * The decisions that cannot be unmade, on an installation nobody else is using.
 *
 * ## Why this suite is on its own
 *
 * §6 of the Phase 8 brief asks that the monthly repayment convention be
 * business configuration, that its consequences be explained, and that the
 * schedules it produces be verified across month lengths, February, leap
 * years and month-end dates — and §13 asks that the acceptance be done in a
 * browser rather than by calling SQL.
 *
 * That setting is write-once. It has to be: a loan's collection dates are
 * generated from it, and §8 forbids a settings change moving a date on an
 * agreement already made. So an Owner answering it in a browser is an act
 * that cannot be undone, which makes the shared browser stack the wrong place
 * for it twice over — the suite could not clean up after itself, and the open
 * decision it would close is the one `member-loans.spec.ts` and
 * `phase4-member-lending.write.spec.ts` exist to show.
 *
 * It therefore runs in the `fresh-install` project against a stack brought up
 * on its own database. See the project's note in `playwright.config.ts` for
 * the three commands.
 *
 * ## What it does not claim
 *
 * It is not a literally empty installation. The stack seeds its own book, so
 * what is isolated here is the decision, not the data. The empty-installation
 * path — migrations applied, nothing seeded, the first Save adopting the
 * shipped terms — is asserted in `tests/db/membership-settings.test.ts` and
 * in the migration suite, and `PHASE-8-HANDOVER.md` says so rather than
 * claiming a browser walked it.
 */

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  // This suite can be run exactly once against a given database, because the
  // decision it makes cannot be unmade. Said here, with the remedy, rather
  // than left to surface as four confusing failures in four different places
  // on the second run.
  //
  // Skipped rather than failed, because a second run reaches the project on a
  // database it cannot be run on, and a red run there would say "the
  // write-once decision is broken" when what is true is "this suite needs an
  // installation that has not answered the question yet".
  //
  // What actually happens on the shared stack, measured rather than assumed:
  // `seed.mjs` never writes `month_anchor`, so a stack brought up fresh
  // (`stack.sh up` drops and recreates the database) arrives with the question
  // open, this project runs there, and it answers the question for that
  // database. It is last in the project list in `playwright.config.ts` and the
  // runner uses one worker, so in a plain `npx playwright test` it answers the
  // question after every suite that needs it open has already finished — which
  // is why the full regression is green rather than in spite of it. That is an
  // ordering dependency, not a guarantee: a project reordered above this one,
  // or a second run against a database that was not recreated, sees the
  // question already answered. The second case lands here and reports the
  // remedy below; the first would show as eligibility scenarios in
  // `member-loans.spec.ts` failing on terms they expect to be open.
  //
  // The phase's own evidence does not rely on any of that. It was run on an
  // installation of its own, `lending_fresh_e2e`, by the three commands in the
  // skip message, and `PHASE-8-HANDOVER.md` §5 records where and when.
  const frequency = await queryHarnessOne<{ month_anchor: string | null }>(
    "select month_anchor from public.repayment_frequencies where key = 'monthly'",
  );

  test.skip(
    frequency.month_anchor !== null,
    'The monthly convention is already answered on this database, and it is ' +
      'answered once. Run this project against an installation of its own: ' +
      '`bash tests/e2e/harness/stack.sh down`, then ' +
      '`E2E_PG_DB=lending_fresh_e2e bash tests/e2e/harness/stack.sh up`, then ' +
      '`npx playwright test --project=fresh-install`.',
  );
});

/** The section of the settings screen a reader is looking at. */
function section(page: import('@playwright/test').Page, name: string) {
  return page.getByRole('region', { name });
}

/**
 * Wait for a section's Save to have actually happened.
 *
 * Not `getByText(/saved/i)`, which is what this was first written as and
 * which asserted nothing at all: the Savings section explains how "the months
 * a member has saved" are counted, and the lending section says "no approved
 * loan is repriced", so a match was already on the page before the button was
 * pressed. `.first()` resolved to it immediately, every database read that
 * followed raced the server action, and the suite failed in a different place
 * each run.
 *
 * The success message is the one thing on the page that only exists after a
 * save: an `Alert` with `role="status"` whose text is "<Section> settings
 * saved." — so that is what is waited for, inside the section that was saved.
 */
async function expectSaved(region: ReturnType<typeof section>): Promise<void> {
  await expect(
    region.getByRole('status').filter({ hasText: /settings saved/i }),
  ).toBeVisible();
}

test.describe('the Owner answers the monthly collection question', () => {
  test.use({ storageState: stateFile('owner') });

  test('is told the consequence of each answer before choosing one', async ({ page }) => {
    await page.goto('/membership/settings');
    await expectNoErrorBoundary(page);

    const lending = section(page, 'Member lending');

    // The harness leaves this open, so the screen should be naming it — and
    // naming it as a limit rather than a closure, which is the honest answer
    // and not the one this test first expected. A member loan collected
    // weekly up to two months is priceable without the monthly convention;
    // only the calendar-monthly ones wait on it. §9 asks that a feature the
    // business has not enabled be explained clearly, and "available, with
    // one limit" is a clearer thing to read than "closed" when four fifths
    // of member lending works.
    const readiness = section(page, 'What the business is running');
    const lendingState = readiness
      .getByRole('listitem')
      .filter({ hasText: 'Member loans' });

    await expect(lendingState).toContainText(/Available, with one limit/i);
    await expect(lendingState).toContainText('Monthly repayment date convention');
    await expect(lendingState).toContainText(/weekly ones are unaffected/i);

    // §6: the two conventions side by side, on the dates where they differ.
    // A table of worked examples is the difference between configuring a due
    // date and guessing one.
    const comparison = lending.getByRole('table', {
      name: /two monthly conventions, side by side/i,
    });
    await expect(comparison).toBeVisible();

    // The cases §6 names, each on the screen: a month that is short of the
    // day, February, a leap year's February, a 30-day month, a multi-month
    // step, and a day every month has — where the two answers agree and the
    // Owner can see that they do.
    for (const [situation, outcome] of [
      ['Agreed on 31 January, first collection a month later', '2027-02-28'],
      [
        'Agreed on 31 January in a leap year, first collection a month later',
        '2028-02-29',
      ],
      ['Agreed on 31 January, second collection', '2027-03-31'],
      ['Agreed on 31 March, collection in a 30-day month', '2027-04-30'],
      ['Agreed on the 15th', '2027-02-15'],
    ] as const) {
      const row = comparison.getByRole('row').filter({ hasText: situation });
      await expect(row, situation).toHaveCount(1);
      // `not.toHaveCount(0)` rather than exactly one: where the two
      // conventions agree — the 15th of any month, or a second collection
      // that lands on a 31st — the same date is in both columns, and that
      // agreement is the point of showing those rows.
      await expect(row.locator(`time[datetime="${outcome}"]`), outcome).not.toHaveCount(
        0,
      );
    }

    // Both answers named, in the business's words rather than as the two
    // values the column takes — as the table's own column headings, so they
    // are on screen before anything is chosen. Scoped to the headings
    // deliberately: the words are also the two `<option>` labels, and an
    // option inside a closed select is not something a person has read.
    await expect(
      comparison.getByRole('columnheader', {
        name: 'Collect on the last day of that month',
      }),
    ).toBeVisible();
    await expect(
      comparison.getByRole('columnheader', {
        name: 'Collect on the first day of the next month',
      }),
    ).toBeVisible();

    // And once an answer is picked, its consequence in a sentence — still
    // before the Save, which is §7's "review effects" step. Nothing is
    // recorded by choosing.
    await waitForHydration(page, 'select[name="monthAnchor"]');
    await lending
      .getByLabel('Monthly repayment date convention')
      .selectOption('roll_forward_to_next_month');

    // The consequence, in the arithmetic an Owner can check against a
    // calendar rather than in the name of the rule.
    await expect(
      lending.getByText(/collected on 1 March instead of 28 February/i),
    ).toBeVisible();
    await expect(
      lending.getByText(/never taken earlier than the agreed day of the month/i),
    ).toBeVisible();

    const untouched = await queryHarnessOne<{ month_anchor: string | null }>(
      "select month_anchor from public.repayment_frequencies where key = 'monthly'",
    );
    expect(untouched.month_anchor, 'choosing is not saving').toBeNull();

    await evidencePhase8(page, 'p8-01-fresh-installation-settings-screen');
  });

  test('records the answer, and what it opens becomes available', async ({ page }) => {
    await page.goto('/membership/settings');

    const lending = section(page, 'Member lending');

    await lending
      .getByLabel('Monthly repayment date convention')
      .selectOption('clamp_to_month_end');
    await lending.getByRole('button', { name: 'Save member lending settings' }).click();
    await expectSaved(lending);
    await expectNoErrorBoundary(page);

    const frequency = await queryHarnessOne<{ month_anchor: string; is_active: boolean }>(
      "select month_anchor, is_active from public.repayment_frequencies where key = 'monthly'",
    );
    expect(frequency.month_anchor).toBe('clamp_to_month_end');
    // Recorded and usable in the one act. A cadence a borrower can choose on
    // an application and approval would then refuse is the state this avoids.
    expect(frequency.is_active).toBe(true);

    // §7's last step, and §9's: the functionality it was holding up is open.
    await page.reload();
    const readiness = section(page, 'What the business is running');
    await expect(
      readiness.getByRole('listitem').filter({ hasText: 'Member loans' }),
    ).toContainText('Available');

    await evidencePhase8(page, 'p8-09-settings-saved-opens-member-lending');
  });

  test('shows every worked example, and marks the column it chose', async ({ page }) => {
    // The arithmetic is not re-derived here. `tests/db/membership-settings.test.ts`
    // recomputes every one of these examples against
    // `monthly_collection_date()`, so the figures in `MONTH_ANCHOR_EXAMPLES`
    // are already known to be what the database will do. What a browser adds
    // is that the Owner can see all of them, that they are dates rather than
    // column values, and that the answer they gave is the one marked.
    await page.goto('/membership/settings');
    await expectNoErrorBoundary(page);

    const comparison = section(page, 'Member lending').getByRole('table', {
      name: /two monthly conventions, side by side/i,
    });

    for (const example of MONTH_ANCHOR_EXAMPLES) {
      const row = comparison.getByRole('row').filter({ hasText: example.situation });
      await expect(row, example.situation).toHaveCount(1);

      // Both answers on the row, each written the way the rest of the system
      // writes a date — "28 February 2027", not "2027-02-28".
      for (const iso of [example.clampToMonthEnd, example.rollForwardToNextMonth]) {
        await expect(row.locator(`time[datetime="${iso}"]`), iso).not.toHaveCount(0);
      }
    }

    // Saved as clamp-to-month-end by the test above, so that column is the
    // one emphasised. An Owner who has answered should not have to work out
    // which half of the table is now theirs.
    const chosen = comparison
      .getByRole('row')
      .filter({ hasText: MONTH_ANCHOR_EXAMPLES[0]?.situation ?? '' })
      // Only the two date columns: the situation cell is a row header and
      // carries the same weight by design, so including it would count a
      // cell nobody chose.
      .locator('td.font-semibold');
    await expect(chosen).toHaveCount(1);
    // The house date format, which is what `DateValue` renders and what the
    // rest of the system shows: "28 Feb 2027".
    await expect(chosen).toContainText('28 Feb 2027');

    await evidencePhase8(page, 'p8-16-monthly-conventions-side-by-side');
  });

  test('cannot be offered a second answer at all, and is told why', async ({ page }) => {
    await page.goto('/membership/settings');
    await expectNoErrorBoundary(page);

    const lending = section(page, 'Member lending');
    const convention = lending.getByLabel('Monthly repayment date convention');

    // Not "offered and refused" — which is what this test first expected and
    // what the database does on its own. The screen does better: once loans
    // can be scheduled against the answer, the control is disabled, so an
    // Owner is never invited to make a change that would be rejected. §8 asks
    // for a clear explanation where a setting has retrospective
    // implications; a dead control with a sentence beside it is clearer than
    // a live one with a refusal behind it.
    await expect(convention).toBeDisabled();
    await expect(convention).toHaveValue('clamp_to_month_end');
    await expect(
      lending.getByText(/Already chosen. It cannot be changed, because loans have been/i),
    ).toBeVisible();

    // And the warning that it is a one-time choice is gone, because it has
    // been made. A screen that still said "this one is chosen once" after it
    // was chosen would be telling the reader nothing they can act on.
    await expect(lending.getByText(/This one is chosen once/i)).toHaveCount(0);

    // Saving the rest of the section still works, and leaves it alone: the
    // disabled control submits nothing, and the function treats the same
    // answer as a no-op rather than a violation.
    await lending
      .getByLabel('Longest loan for someone who is not a member (months)')
      .fill('4');
    await lending.getByRole('button', { name: 'Save member lending settings' }).click();
    await expectSaved(lending);

    const frequency = await queryHarnessOne<{ month_anchor: string }>(
      "select month_anchor from public.repayment_frequencies where key = 'monthly'",
    );
    expect(frequency.month_anchor).toBe('clamp_to_month_end');

    await evidencePhase8(page, 'p8-16-convention-is-chosen-once');
  });

  test('no schedule that existed before the answer moved', async ({ page }) => {
    // The whole reason the setting is write-once, asserted the only way that
    // means anything: every installment of every loan in the book, before and
    // after the two saves above.
    //
    // The snapshot is taken now rather than in `beforeAll` because the point
    // is not that this suite changed nothing — it is that answering the
    // question changes nothing, which the refusal above has already shown
    // from the other side. What this adds is the whole book rather than one
    // loan: a monthly convention reaches every schedule or none.
    const schedule = await queryHarness<Record<string, unknown>>(
      `select loan_id, installment_number, due_date
         from public.loan_installments
        order by loan_id, installment_number`,
    );
    expect(schedule.length).toBeGreaterThan(0);

    await page.goto('/membership/settings');
    const lending = section(page, 'Member lending');
    await lending.getByLabel('Longest member loan (months)').fill('6');
    await lending.getByRole('button', { name: 'Save member lending settings' }).click();
    await expectSaved(lending);

    const after = await queryHarness<Record<string, unknown>>(
      `select loan_id, installment_number, due_date
         from public.loan_installments
        order by loan_id, installment_number`,
    );
    expect(after).toEqual(schedule);
  });
});

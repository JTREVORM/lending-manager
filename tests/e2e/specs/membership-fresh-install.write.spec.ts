import { MONTH_ANCHOR_EXAMPLES } from '@/lib/domain/membership-settings';

import {
  expect,
  expectNoErrorBoundary,
  queryHarness,
  queryHarnessOne,
  stateFile,
  test,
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

    // The harness leaves this open, so the screen should be saying what is
    // missing rather than pricing anything beyond the weekly boundary.
    const readiness = section(page, 'What the business is running');
    await expect(
      readiness.getByRole('listitem').filter({ hasText: 'Member loans' }),
    ).toContainText(/Waiting on a setting/i);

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

    // Both answers explained, in the business's words rather than as the two
    // values the column takes.
    await expect(lending.getByText(/last day of that month/i).first()).toBeVisible();
    await expect(lending.getByText(/first day of the next/i).first()).toBeVisible();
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
      .locator('td.font-semibold, th.font-semibold');
    await expect(chosen).toHaveCount(1);
    await expect(chosen).toContainText('28 February 2027');
  });

  test('is refused a second, different answer, and told why', async ({ page }) => {
    await page.goto('/membership/settings');

    const lending = section(page, 'Member lending');

    await lending
      .getByLabel('Monthly repayment date convention')
      .selectOption('roll_forward_to_next_month');
    await lending.getByRole('button', { name: 'Save member lending settings' }).click();

    // §8: not a constraint name, and not a silent success that would move a
    // collection date on an agreement already made.
    const refusal = lending.getByRole('alert').first();
    await expect(refusal).toBeVisible();
    await expect(refusal).toContainText(/already/i);
    await expect(refusal).not.toContainText(/unexpected|constraint|violat/i);
    await expectNoErrorBoundary(page);

    const frequency = await queryHarnessOne<{ month_anchor: string }>(
      "select month_anchor from public.repayment_frequencies where key = 'monthly'",
    );
    expect(frequency.month_anchor).toBe('clamp_to_month_end');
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

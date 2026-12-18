import type { Page } from '@playwright/test';

import {
  expect,
  expectNoErrorBoundary,
  queryHarness,
  queryHarnessOne,
  stateFile,
  submitGuarantorRegistration,
  test,
} from './fixtures';

/**
 * The counter records a guarantor's identification, and corrects it.
 *
 * ## The defect this proves is closed
 *
 * LN260050 sat at `pending_approval` refused for `guarantor_incomplete` while
 * the number it was refused for was in the business's own records — on a
 * second record of the same guarantor, made because the first one could not
 * be corrected.
 *
 * Writing a guarantor's National Identification Number had been tied to
 * reading one: both guarantor screens rendered the field only to a holder of
 * `guarantors:view_nin`, the table's UPDATE policy required it, and
 * `updateGuarantorAction` caught the refusal and returned success. So the
 * Secretary/Treasurer who takes the applications could never record the one
 * fact approval refuses for, was told the record had been saved, and had one
 * visible lever left: register the person again.
 *
 * Nothing in the unit, integration or database suites proves the fix end to
 * end, and the reason is the same one `guarantor-recovery.write.spec.ts`
 * records: the database fixtures write the identity row directly, so they
 * were always more complete than the screens. Only a browser signed in as the
 * counter shows what the counter can actually do.
 *
 * ## What this walks
 *
 * As the Secretary/Treasurer: register a guarantor with a number, read the
 * row back from the database, open the edit form and find it says a number is
 * already on file without showing it, save with the field blank and find the
 * number unchanged, then replace it and find the replacement stored. Then, as
 * each role, who may reach the duplicate worklist.
 *
 * Every number asserted is read from the database. The screens never show one
 * to this role, which is the point.
 */

const DIGITS_AS_LETTERS = 'abcdefghij';

function letterStamp(): string {
  return String(Date.now())
    .slice(-6)
    .split('')
    .map((digit) => DIGITS_AS_LETTERS[Number(digit)] ?? 'x')
    .join('');
}

function phone(): string {
  return `+25677${String(Date.now()).slice(-7)}`;
}

function nin(tail: string): string {
  return `CM${String(Date.now()).slice(-8)}${tail}`.slice(0, 14);
}

/** The number on file, read as the table owner — never through a screen. */
async function storedNin(guarantorId: string): Promise<string | null> {
  const rows = await queryHarness<{ nin: string | null }>(
    `select nin from public.guarantor_identities where guarantor_id = $1`,
    [guarantorId],
  );
  return rows[0]?.nin ?? null;
}

async function guarantorIdByName(name: string): Promise<string> {
  const row = await queryHarnessOne<{ id: string }>(
    `select id::text as id from public.guarantors
      where full_name = $1 order by created_at desc limit 1`,
    [name],
  );
  return row.id;
}

async function fillRegistration(page: Page, name: string): Promise<void> {
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Sex').selectOption('male');
  await page.getByLabel('Date of birth').fill('1984-07-02');
  await page.getByLabel(/^Phone number/).fill(phone());
  await page.getByLabel('Occupation').fill('Shopkeeper');
  await page.getByLabel(/^Location/).fill('Ntinda');
}

const COUNTER_GUARANTOR = `Mugalu Identify ${letterStamp()}`;
const FIRST_NUMBER = nin('AAAA');
const REPLACEMENT = nin('BBBB');

let guarantorId = '';

test.describe('the counter records a guarantor identification', () => {
  test.use({ storageState: stateFile('secretary') });

  test('is offered the field at registration, and the number is stored', async ({
    page,
  }) => {
    await page.goto('/guarantors/new');
    await expectNoErrorBoundary(page);

    // Offered, where it used to be absent for this role. The sentence beside
    // it is the one that was missing on 17 December: it says why the number
    // matters rather than leaving the field to speak for itself.
    const field = page.getByLabel(/National Identification Number/);
    await expect(field).toBeVisible();
    await expect(
      page.getByText(/cannot be approved until a number is on file/i),
    ).toBeVisible();

    await fillRegistration(page, COUNTER_GUARANTOR);
    await field.fill(FIRST_NUMBER);
    await submitGuarantorRegistration(page);

    await expect(
      page.getByText(`${COUNTER_GUARANTOR} is registered as a guarantor`),
    ).toBeVisible({ timeout: 20_000 });

    // The sentence that sent an officer back to the form, and then to a
    // second registration.
    await expect(page.getByText(/could not be saved/i)).toHaveCount(0);
    await expect(page.getByText(/do not have permission/i)).toHaveCount(0);
    await expectNoErrorBoundary(page);

    guarantorId = await guarantorIdByName(COUNTER_GUARANTOR);
    expect(await storedNin(guarantorId)).toBe(FIRST_NUMBER);
  });

  test('is told a number is on file without being shown it', async ({ page }) => {
    expect(guarantorId).not.toBe('');

    await page.goto(`/guarantors/${guarantorId}/edit`);
    await expectNoErrorBoundary(page);

    const field = page.getByLabel(/National Identification Number/);
    await expect(field).toBeVisible();

    // Blank, and said to be blank on purpose. A blank field with no sentence
    // reads as "there is no number", which is what produced the duplicate.
    await expect(field).toHaveValue('');
    await expect(page.getByText(/A number is already on file/i)).toBeVisible();

    // And the number itself is nowhere on the page, for a role that may not
    // read one.
    await expect(page.getByText(FIRST_NUMBER)).toHaveCount(0);
  });

  test('keeps the number on file when the field is left blank', async ({ page }) => {
    await page.goto(`/guarantors/${guarantorId}/edit`);
    await page.getByLabel('Occupation').fill('Trader');
    await page.getByRole('button', { name: /save changes/i }).click();

    await expect(page.getByText(/saved|updated/i).first()).toBeVisible({
      timeout: 20_000,
    });

    expect(await storedNin(guarantorId)).toBe(FIRST_NUMBER);
  });

  test('records a replacement number, and says so rather than appearing to', async ({
    page,
  }) => {
    await page.goto(`/guarantors/${guarantorId}/edit`);
    await page.getByLabel(/National Identification Number/).fill(REPLACEMENT);
    await page.getByRole('button', { name: /save changes/i }).click();

    await expect(page.getByText(/saved|updated/i).first()).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText(/do not have permission/i)).toHaveCount(0);

    await expect
      .poll(async () => storedNin(guarantorId), {
        timeout: 20_000,
        message: 'the replacement number never reached the database',
      })
      .toBe(REPLACEMENT);
  });

  test('may not reach the duplicate worklist', async ({ page }) => {
    // Reading the directory is counter work; declaring two records one person
    // is a decision, and the route is behind `guarantors:merge`.
    await page.goto('/guarantors/duplicates');
    await expect(page).not.toHaveURL(/\/guarantors\/duplicates$/);
  });
});

test.describe('the duplicate worklist', () => {
  test.use({ storageState: stateFile('owner') });

  test('opens for a holder of guarantors:merge', async ({ page }) => {
    await page.goto('/guarantors/duplicates');
    await expectNoErrorBoundary(page);

    await expect(
      page.getByRole('heading', { name: /possible duplicate guarantors/i }),
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: /to decide/i })).toBeVisible();
    await expect(
      page.getByRole('heading', { name: /records already merged/i }),
    ).toBeVisible();

    // What a merge refuses, said here rather than met as a refusal.
    await expect(page.getByText(/different.*identification numbers/i)).toBeVisible();
  });
});

test.afterAll(async () => {
  // The e2e database is not torn down between runs, and this file registers a
  // namesake each time. The identity row goes with the guarantor.
  if (guarantorId !== '') {
    await queryHarness(`delete from public.guarantors where id = $1`, [guarantorId]);
  }
});

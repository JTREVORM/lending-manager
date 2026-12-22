import type { Page } from '@playwright/test';

import {
  businessDay,
  expect,
  expectNoErrorBoundary,
  queryHarness,
  queryHarnessOne,
  fileSupportingDocument,
  stateFile,
  test,
  submitClientRegistration,
  submitExternalGuarantorCapture,
  submitGuarantorRegistration,
} from './fixtures';

/**
 * The confirmation that a guarantor's record was saved, and that it survives.
 *
 * ## The defect this proves is closed (A1)
 *
 * `CompleteGuarantorRecordForm` holds the result of the last save in
 * `useActionState`, and a component's state dies with the component. The card
 * used to render that component only while something was still missing from
 * the record — so supplying the *last* missing fact unmounted the very thing
 * holding the news of it. The form vanished, no message was shown, and the
 * only evidence the save had worked was one cell of a six-cell detail grid
 * changing.
 *
 * It worked in every case except the final one, which is why nobody had seen
 * it: supply a fact while others remain and the message appears normally.
 *
 * It was found by a test that could not pass. Five write specs asserted
 * `The guarantor record has been updated.` after supplying a date of birth,
 * and the date was demonstrably on the card while the sentence was nowhere on
 * the page.
 *
 * That matters more than a missing nicety. The remedy staff reach for when
 * they cannot tell a save from a silent failure is to do it again — and for a
 * guarantor, doing it again means a second record of the same person. That is
 * LN260050's whole history, and `possibleDuplicates` exists in the register
 * because of it.
 *
 * ## What this walks
 *
 * One guarantor with two missing facts, so that both halves of the defect are
 * exercised in one pass:
 *
 *   1. the identification is supplied while the date of birth is still
 *      missing — the confirmation shows, and the form is still offered;
 *   2. the date of birth is supplied, which is the last missing fact — the
 *      confirmation *still* shows, and the form is correctly gone;
 *   3. the register holds exactly one record of that person, not two;
 *   4. the application is submitted and approved, so a record completed this
 *      way is not left stuck.
 *
 * Step 2 is the regression. Before the fix it fails on the confirmation and
 * passes on everything else.
 *
 * ## Why a write spec and not a mobile one
 *
 * `playwright.config.ts` asserts write flows once, on the desktop project,
 * because every write puts money in the seeded database. A confirmation only
 * exists after a write, so there is no read-only way to see it. The narrow
 * viewport is covered inside this test instead, by resizing for the
 * assertions that are about the message being visible — which is the thing
 * Phase 9 §5 asks of a 390px screen, and costs no second ledger.
 */

test.use({ storageState: stateFile('owner') });

const DIGITS_AS_LETTERS = 'abcdefghij';

function letterStamp(): string {
  return String(Date.now())
    .slice(-6)
    .split('')
    .map((digit) => DIGITS_AS_LETTERS[Number(digit)] ?? 'x')
    .join('');
}

/** A borrower who can actually be approved: no running loan, and identified. */
async function registerBorrower(page: Page): Promise<string> {
  const fullName = `Wamala Confirm ${letterStamp()}`;

  await page.goto('/clients/new');
  await page.getByLabel('Full name').fill(fullName);
  await page.getByLabel('Sex').selectOption('male');
  await page.getByLabel('Date of birth').fill('1990-02-11');
  await page.getByLabel(/^Phone number/).fill(`+25677213${String(Date.now()).slice(-4)}`);
  await page.getByLabel('Village or area').fill('Kyanja');
  await page.getByLabel('District').fill('Kampala');
  await page.getByLabel('Occupation').fill('Grocer');
  await submitClientRegistration(page);

  await page.waitForURL(/\/clients\/[0-9a-f-]{36}/, { timeout: 20_000 });

  const clientId = /\/clients\/([0-9a-f-]{36})/.exec(page.url())?.[1];

  if (clientId === undefined) throw new Error('The client page gave no identifier.');

  await queryHarness(
    `insert into public.client_identities (client_id, nin) values ($1, $2)
     on conflict (client_id) do nothing`,
    [clientId, `CM${String(Date.now()).slice(-8)}WXYZ`.slice(0, 14)],
  );

  return fullName;
}

/** The record-completion form, as the card offers it. */
function completionForm(page: Page) {
  return page
    .locator('form')
    .filter({ hasText: /Save these details/ })
    .first();
}

/** The control that opens it. Absent once nothing is missing. */
function completionButton(page: Page) {
  return page.getByRole('button', { name: /^Complete .*’s record$/ });
}

test.describe('completing a guarantor’s record', () => {
  test.slow();

  test('confirms the save, and goes on confirming it once nothing is missing', async ({
    page,
  }) => {
    const borrower = await registerBorrower(page);

    // --- a draft -------------------------------------------------------
    await page.goto('/loans/new');
    await expectNoErrorBoundary(page);

    const productSelect = page.getByLabel('Loan product');
    await expect(productSelect).toBeVisible();
    const productValue = await productSelect
      .locator('option')
      .filter({ hasText: 'Individual Loans' })
      .first()
      .getAttribute('value');

    if (productValue === null) {
      throw new Error('Individual Loans was not offered as a product.');
    }

    await productSelect.selectOption(productValue);

    const clientSelect = page.getByLabel('Client');
    await expect(clientSelect).toBeVisible();

    await page.getByLabel('Loan amount').fill('400000');
    await page.getByLabel('Loan period').selectOption({ index: 0 });

    const clientValue = await clientSelect
      .locator('option')
      .filter({ hasText: borrower })
      .first()
      .getAttribute('value');

    if (clientValue === null) {
      throw new Error(`The new borrower ${borrower} was not offered a loan.`);
    }

    await clientSelect.selectOption(clientValue);
    await page.getByLabel('Intended disbursement date').fill(await businessDay());
    await page.getByRole('button', { name: /^save draft$/i }).click();

    await page.waitForURL(/\/loans\/[0-9a-f-]{36}$/, { timeout: 20_000 });
    const loanUrl = page.url();

    /*
      A guarantor captured with neither an identification number nor a date of
      birth, which is exactly what the five questions produce.

      The capture form offers the number and does not insist on it, so leaving
      it blank is an ordinary thing a counter does — and it is what gives this
      record *two* missing facts rather than one, which is what makes the
      intermediate case and the final case distinguishable at all.
    */
    const guarantorName = `Ssentongo Confirm ${letterStamp()}`;

    await page.goto(`${loanUrl}/guarantors`);
    await expectNoErrorBoundary(page);

    await page.getByRole('button', { name: /capture a new guarantor/i }).click();
    await page.getByLabel('Full name').fill(guarantorName);
    await page.getByLabel(/^Phone/).fill(`+25677214${String(Date.now()).slice(-4)}`);
    await page.getByLabel('Location').fill('Kyanja');
    await page.getByLabel(/Relationship to the borrower/).fill('Business associate');
    await submitExternalGuarantorCapture(page);

    await expect(page.getByText(/added to this application/i).first()).toBeVisible({
      timeout: 20_000,
    });

    // The undertaking, which is not what this test is about but is required
    // before the application can be submitted at the end of it.
    await page.getByRole('button', { name: /take the undertaking/i }).click();
    await page.getByRole('checkbox').first().check();
    await page.getByLabel('Signed as').fill(guarantorName);
    await page.getByLabel('Witness name').fill('Nabirye Sarah');
    await page.getByRole('button', { name: /record the undertaking/i }).click();
    await expect(page.getByText('Undertaking signed').first()).toBeVisible({
      timeout: 20_000,
    });

    // --- the card states both gaps, before anything is supplied ----------
    await page.goto(`${loanUrl}/guarantors`);
    await expectNoErrorBoundary(page);

    await expect(page.getByText('No — approval will be refused').first()).toBeVisible();
    await expect(
      page.getByText('Not recorded — approval will be refused').first(),
    ).toBeVisible();

    // --- 1. a fact supplied while another is still missing ---------------
    //
    // The case that always worked. Asserted so that a future change cannot
    // fix the final case by breaking this one.
    await completionButton(page).first().click();

    const first = completionForm(page);
    await first
      .getByLabel('National Identification Number')
      .fill(`CF${String(Date.now()).slice(-8)}WXYZ`.slice(0, 14));
    await first.getByRole('button', { name: /save these details/i }).click();

    await expect(
      page.getByText('The guarantor record has been updated.').first(),
    ).toBeVisible({ timeout: 20_000 });

    /*
      The form is still there, open, with the date of birth still to answer. A
      successful save does not close it, and nothing about this record is
      finished — so the fields must not go away yet.
    */
    await expect(completionForm(page).getByLabel('Date of birth')).toBeVisible();

    // And on a fresh view of the tab the control comes back, because the
    // record is still incomplete.
    await page.goto(`${loanUrl}/guarantors`);
    await expect(completionButton(page).first()).toBeVisible({ timeout: 20_000 });
    await expect(
      page.getByText('Not recorded — approval will be refused').first(),
    ).toBeVisible();
    await expect(page.getByText('No — approval will be refused')).toHaveCount(0);

    /*
      --- 2. the last missing fact -------------------------------------

      The regression. Before the fix the card stopped rendering
      `CompleteGuarantorRecordForm` the moment `onTheirRecord` emptied, and the
      component took its own `useActionState` — and therefore this very
      sentence — with it.
    */
    await completionButton(page).first().click();

    const second = completionForm(page);
    await second.getByLabel('Date of birth').fill('1986-08-14');
    await second.getByRole('button', { name: /save these details/i }).click();

    await expect(
      page.getByText('The guarantor record has been updated.').first(),
    ).toBeVisible({ timeout: 20_000 });

    // The save really did complete the record: the date is on the card and
    // the form is correctly no longer offered. The confirmation above is not
    // a stale message from the previous round — the control that produced it
    // has gone, and the message has not.
    await expect(page.getByText('14 Aug 1986').first()).toBeVisible();
    await expect(completionButton(page)).toHaveCount(0);
    await expect(page.getByText('Not recorded — approval will be refused')).toHaveCount(
      0,
    );

    /*
      And at the width of the phone a field officer carries.

      Phase 9 §5 asks for this viewport, and the message is the one thing on
      this card a narrow screen could plausibly push out of sight. The page is
      resized rather than run again as a mobile project, because the mobile
      project does not run write specs on purpose — see the file header.
    */
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(
      page.getByText('The guarantor record has been updated.').first(),
    ).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 });

    /*
      --- 3. one person, one record ------------------------------------

      The consequence the defect actually had. Read from the database rather
      than from the screen, because the screen is the thing under suspicion.
    */
    const records = await queryHarnessOne<{ rows: string; dated: string }>(
      `select pg_catalog.count(*)::text as rows,
              pg_catalog.count(g.date_of_birth)::text as dated
         from public.guarantors g
        where g.full_name = $1`,
      [guarantorName],
    );
    expect(Number(records.rows)).toBe(1);
    expect(Number(records.dated)).toBe(1);

    /*
      --- 4. and the application is not stuck --------------------------

      A record completed this way satisfies the approval validator. If it did
      not, the confirmation would be telling the truth about the save and a
      lie about what it achieved.

      The supporting document is filed first, through the harness connection.
      Individual Loans asks for one, and since `20261221000100` a submission
      without it is refused — which is a different rule from the one this test
      is about, and would otherwise stop it before it reached the question it
      asks. The filing form itself is proved by P4-05 and by the
      document-storage spec, against the real store.
    */
    await fileSupportingDocument(loanUrl.split('/').pop() ?? '');

    await page.goto(loanUrl);
    await page.getByRole('button', { name: /submit for approval/i }).click();
    await expect(page.getByText(/awaiting approval/i).first()).toBeVisible({
      timeout: 20_000,
    });

    await page.goto(loanUrl);
    await page.getByRole('button', { name: /^approve/i }).click();
    await page.getByRole('button', { name: /yes, approve this loan/i }).click();
    await expect(page.getByText(/approved/i).first()).toBeVisible({ timeout: 20_000 });
    await expectNoErrorBoundary(page);
  });

  /*
    The same record, corrected from the register.

    Not the same defect, but the gap the fix for it uncovered: once a date of
    birth is on file the loan workbench stops offering the field, and the
    register's own edit form did not ask for one at all — so a date typed
    wrongly had nowhere left to be corrected. A record a person cannot fix is
    the other road to a duplicate, and it is the road the register's
    `possibleDuplicates` block was built to watch.
  */
  test('a date of birth already on file can still be corrected in the register', async ({
    page,
  }) => {
    const guarantorName = `Nakato Correct ${letterStamp()}`;

    await page.goto('/guarantors/new');
    await expectNoErrorBoundary(page);

    await page.getByLabel('Full name').fill(guarantorName);
    await page
      .getByLabel(/^Phone number/)
      .fill(`+25677215${String(Date.now()).slice(-4)}`);
    await page.getByLabel(/^Location/).fill('Nsumbi');
    await page
      .getByLabel(/National Identification Number/)
      .fill(`CF${String(Date.now()).slice(-8)}ABCD`.slice(0, 14));

    await submitGuarantorRegistration(page);

    await expect(
      page.getByText(`${guarantorName} is registered as a guarantor`).first(),
    ).toBeVisible({ timeout: 20_000 });

    // The registration does not redirect, so the record is found the way the
    // other specs find one: by asking the database what the screen wrote.
    const created = await queryHarnessOne<{ id: string }>(
      `select g.id::text as id from public.guarantors g where g.full_name = $1`,
      [guarantorName],
    );
    const guarantorId = created.id;

    // Registration asked five questions and none of them was this, which is
    // the point: the record arrives without a date, and the register says so
    // in the same words the loan workbench uses.
    await page.goto(`/guarantors/${guarantorId}`);
    await expectNoErrorBoundary(page);
    await expect(
      page.getByText('Not recorded — approval will be refused').first(),
    ).toBeVisible();

    // A date, and then the correction of it — the sequence a mistyped year
    // produces, and the one that used to have no answer anywhere.
    await page.goto(`/guarantors/${guarantorId}/edit`);
    await expectNoErrorBoundary(page);

    await page.getByLabel('Date of birth').fill('1996-08-14');
    await page.getByRole('button', { name: /save changes/i }).click();
    await expect(
      page.getByText('The guarantor record has been updated.').first(),
    ).toBeVisible({ timeout: 20_000 });

    await page.goto(`/guarantors/${guarantorId}`);
    await expect(page.getByText('14 Aug 1996').first()).toBeVisible();

    await page.goto(`/guarantors/${guarantorId}/edit`);
    await expect(page.getByLabel('Date of birth')).toHaveValue('1996-08-14');

    await page.getByLabel('Date of birth').fill('1986-08-14');
    await page.getByRole('button', { name: /save changes/i }).click();
    await expect(
      page.getByText('The guarantor record has been updated.').first(),
    ).toBeVisible({ timeout: 20_000 });

    await page.goto(`/guarantors/${guarantorId}`);
    await expect(page.getByText('14 Aug 1986').first()).toBeVisible();

    // One record throughout. A correction is a correction, not a second
    // person.
    const records = await queryHarnessOne<{ rows: string }>(
      `select pg_catalog.count(*)::text as rows
         from public.guarantors g
        where g.full_name = $1`,
      [guarantorName],
    );
    expect(Number(records.rows)).toBe(1);

    // And the eighteen holds here too, said in a sentence rather than
    // surfaced as the name of a CHECK constraint.
    await page.goto(`/guarantors/${guarantorId}/edit`);
    await page.getByLabel('Date of birth').fill('2019-08-14');
    await page.getByRole('button', { name: /save changes/i }).click();
    await expect(page.getByText(/must be at least 18 years old/i).first()).toBeVisible({
      timeout: 20_000,
    });

    // Refused, and the date on file is untouched by the refusal.
    const unchanged = await queryHarnessOne<{ dob: string }>(
      `select g.date_of_birth::text as dob from public.guarantors g where g.id = $1`,
      [guarantorId],
    );
    expect(unchanged.dob).toBe('1986-08-14');
  });
});

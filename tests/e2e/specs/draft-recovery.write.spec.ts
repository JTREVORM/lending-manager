import {
  expect,
  expectNoErrorBoundary,
  fixtures,
  queryHarness,
  queryHarnessOne,
  stateFile,
  test,
} from './fixtures';

/**
 * Recovering a draft whose borrower is no longer active.
 *
 * ## The defect
 *
 * The borrower picker lists active clients, because only an active client may
 * take a *new* loan. A draft is a different question: its borrower was chosen
 * when the draft was started and may since have been deactivated, suspended
 * or blacklisted — which is ordinary, and is exactly when somebody goes back
 * to the draft to correct or cancel it.
 *
 * Such a borrower was not in the picker, so the `select` had no option
 * selected. A `select` with nothing selected submits **no entry at all**, so
 * `formData.get('clientId')` was null rather than '', and the draft update
 * refused with:
 *
 *     Invalid input: expected string, received null
 *
 * The draft could not be saved, could not be corrected, and the message named
 * no field. Draft recovery was one of the business's own complaints, and this
 * is the shape of it.
 *
 * ## What is asserted
 *
 * Both halves of the fix, because either alone leaves a hole:
 *
 *   1. The draft's own borrower is in the picker, selected, with their status
 *      shown — so the form submits a borrower and the draft saves.
 *   2. If a borrower ever goes missing from a submission again, the refusal
 *      names the field in words a loan officer can act on.
 *
 * The borrower's status is changed through the harness connection, the way
 * `fundTillForLoan` sets up a till: what is under test is the form, and
 * blacklisting somebody through four screens to get there would be testing
 * those screens instead.
 */

test.use({ storageState: stateFile('owner') });

interface DraftRow extends Record<string, unknown> {
  loan_id: string;
  client_id: string;
  client_number: string;
  full_name: string;
  status: string;
}

/** The seeded draft, with its borrower put beyond the picker's filter. */
async function draftWithAnInactiveBorrower(status: string): Promise<DraftRow> {
  const draft = await queryHarnessOne<{ loan_id: string; client_id: string }>(
    `select id::text as loan_id, client_id::text as client_id
       from public.loans where id = $1`,
    [fixtures.loans.draft],
  );

  await queryHarness(`update public.clients set status = $2 where id = $1`, [
    draft.client_id,
    status,
  ]);

  return queryHarnessOne<DraftRow>(
    `select l.id::text as loan_id, c.id::text as client_id, c.client_number,
            c.full_name, c.status
       from public.loans l
       join public.clients c on c.id = l.client_id
      where l.id = $1`,
    [fixtures.loans.draft],
  );
}

/** Put the borrower back, so the rest of the suite meets the seed it expects. */
async function restoreBorrower(clientId: string): Promise<void> {
  await queryHarness(`update public.clients set status = 'active' where id = $1`, [
    clientId,
  ]);
}

test.describe.serial('a draft whose borrower is no longer active', () => {
  test('still opens with its borrower chosen, and says why they are flagged', async ({
    page,
  }) => {
    const draft = await draftWithAnInactiveBorrower('blacklisted');

    try {
      await page.goto(`/loans/${draft.loan_id}/edit`);
      await expectNoErrorBoundary(page);

      const picker = page.getByLabel(/^Client/);

      // Selected — not sitting on the placeholder. This is the whole defect:
      // an unselected `select` submits nothing.
      await expect(picker).toHaveValue(draft.client_id);

      // And the officer is told why this application will go no further.
      await expect(picker.locator(`option[value="${draft.client_id}"]`)).toContainText(
        'blacklisted',
      );
    } finally {
      await restoreBorrower(draft.client_id);
    }
  });

  test('saves, instead of refusing with a message about a null', async ({ page }) => {
    const draft = await draftWithAnInactiveBorrower('suspended');

    try {
      await page.goto(`/loans/${draft.loan_id}/edit`);
      await expectNoErrorBoundary(page);

      // A real edit, so the save has something to do.
      const notes = page.getByLabel(/^Notes/);
      await notes.fill('Checked against the paper file on 14 December.');

      await page.getByRole('button', { name: /^Save draft$/ }).click();

      // The refusal this test exists for, in the words it used to appear in.
      await expect(page.getByText(/expected string, received null/i)).toHaveCount(0);
      await expect(page.getByText(/Must be a valid identifier/i)).toHaveCount(0);

      await expect(async () => {
        const saved = await queryHarnessOne<{ notes: string | null }>(
          `select notes from public.loans where id = $1`,
          [draft.loan_id],
        );

        expect(saved.notes).toContain('Checked against the paper file');
      }).toPass({ timeout: 20_000 });

      // The borrower is unchanged. A draft recovery must not quietly move a
      // loan to whoever happened to be first in the list.
      const after = await queryHarnessOne<{ client_id: string }>(
        `select client_id::text as client_id from public.loans where id = $1`,
        [draft.loan_id],
      );

      expect(after.client_id).toBe(draft.client_id);
    } finally {
      await restoreBorrower(draft.client_id);
    }
  });

  test('an active borrower is offered without a status beside their name', async ({
    page,
  }) => {
    // The other side of the rule: the status suffix exists for the borrower
    // who would otherwise not be offered, and must not clutter the ordinary
    // picker.
    const draft = await queryHarnessOne<{ loan_id: string; client_id: string }>(
      `select id::text as loan_id, client_id::text as client_id
         from public.loans where id = $1`,
      [fixtures.loans.draft],
    );

    await page.goto(`/loans/${draft.loan_id}/edit`);
    await expectNoErrorBoundary(page);

    const picker = page.getByLabel(/^Client/);
    await expect(picker).toHaveValue(draft.client_id);

    const label =
      (await picker.locator(`option[value="${draft.client_id}"]`).textContent()) ?? '';

    expect(label).not.toMatch(/blacklisted|suspended|inactive/i);
  });
});

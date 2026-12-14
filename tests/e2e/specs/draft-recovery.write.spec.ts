import {
  expect,
  expectNoErrorBoundary,
  fixtures,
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
 * ## Why this file mutates nothing
 *
 * The seeded draft already *is* the case: its borrower is blacklisted, which
 * is why the defect was reachable at all. An earlier version of this file set
 * that status itself and put it back as `active` afterwards — which both
 * raced the specs that read the same draft in a parallel worker and left the
 * seed permanently wrong for every project that ran after it, breaking the
 * application-workbench reads at all three widths. The condition is in the
 * seed; the test reads it and asserts the precondition it depends on rather
 * than creating it.
 *
 * The only write is the draft's own notes, through the form — which is the
 * thing under test.
 */

test.use({ storageState: stateFile('owner') });

interface DraftRow extends Record<string, unknown> {
  loan_id: string;
  client_id: string;
  status: string;
}

/** The seeded draft, with the borrower status this file depends on. */
async function seededDraft(): Promise<DraftRow> {
  const draft = await queryHarnessOne<DraftRow>(
    `select l.id::text as loan_id, c.id::text as client_id, c.status
       from public.loans l
       join public.clients c on c.id = l.client_id
      where l.id = $1`,
    [fixtures.loans.draft],
  );

  // Stated, not assumed: if the seed ever stops flagging this borrower the
  // tests below would pass while proving nothing, and this is the line that
  // says so instead.
  expect(
    draft.status,
    'the seeded draft belongs to a borrower the picker filters out',
  ).not.toBe('active');

  return draft;
}

test.describe.serial('a draft whose borrower is no longer active', () => {
  test('still opens with its borrower chosen, and says why they are flagged', async ({
    page,
  }) => {
    const draft = await seededDraft();

    await page.goto(`/loans/${draft.loan_id}/edit`);
    await expectNoErrorBoundary(page);

    const picker = page.getByLabel(/^Client/);

    // Selected — not sitting on the placeholder. This is the whole defect:
    // an unselected `select` submits nothing.
    await expect(picker).toHaveValue(draft.client_id);

    // And the officer is told why this application will go no further.
    await expect(picker.locator(`option[value="${draft.client_id}"]`)).toContainText(
      draft.status,
    );
  });

  test('saves, instead of refusing with a message about a null', async ({ page }) => {
    const draft = await seededDraft();

    await page.goto(`/loans/${draft.loan_id}/edit`);
    await expectNoErrorBoundary(page);

    // A real edit, so the save has something to do.
    const note = `Checked against the paper file at ${new Date().toISOString()}.`;
    const notes = page.getByLabel(/^Notes/);
    await notes.fill(note);

    await page.getByRole('button', { name: /^Save draft$/ }).click();

    // The refusal this test exists for, in the words it used to appear in.
    await expect(page.getByText(/expected string, received null/i)).toHaveCount(0);
    await expect(page.getByText(/Must be a valid identifier/i)).toHaveCount(0);

    await expect(async () => {
      const saved = await queryHarnessOne<{ notes: string | null }>(
        `select notes from public.loans where id = $1`,
        [draft.loan_id],
      );

      expect(saved.notes).toBe(note);
    }).toPass({ timeout: 20_000 });

    // The borrower is unchanged. A draft recovery must not quietly move a
    // loan to whoever happened to be first in the list, and must not change
    // the status that put them outside the picker either.
    const after = await queryHarnessOne<DraftRow>(
      `select l.id::text as loan_id, c.id::text as client_id, c.status
         from public.loans l
         join public.clients c on c.id = l.client_id
        where l.id = $1`,
      [draft.loan_id],
    );

    expect(after.client_id).toBe(draft.client_id);
    expect(after.status).toBe(draft.status);
  });

  test('an active borrower is offered without a status beside their name', async ({
    page,
  }) => {
    // The other side of the rule: the status suffix exists for the borrower
    // who would otherwise not be offered, and must not clutter the ordinary
    // picker. Read from an active client in the same picker, so this proves
    // the distinction without changing anybody's status.
    const draft = await seededDraft();
    const active = await queryHarnessOne<{ client_id: string }>(
      `select id::text as client_id
         from public.clients
        where status = 'active' and archived_at is null
          and merged_into_client_id is null
        order by full_name
        limit 1`,
    );

    await page.goto(`/loans/${draft.loan_id}/edit`);
    await expectNoErrorBoundary(page);

    const picker = page.getByLabel(/^Client/);
    await expect(picker).toHaveValue(draft.client_id);

    const label =
      (await picker.locator(`option[value="${active.client_id}"]`).textContent()) ?? '';

    expect(label, 'an active client is listed at all').not.toBe('');
    expect(label).not.toMatch(/blacklisted|suspended|inactive/i);
  });
});

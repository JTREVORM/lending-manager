import { expect, fixtures, queryHarnessOne, stateFile, test } from './fixtures';

test.use({ storageState: stateFile('owner') });

test('edits the profile and sees the saved field after refresh', async ({ page }) => {
  const id = fixtures.clients.current;
  const before = await queryHarnessOne<{ occupation: string }>(
    'select occupation from public.clients where id = $1',
    [id],
  );
  const profile = `/clients/${id}/profile`;
  await page.goto(profile);
  await page.getByRole('link', { name: 'Edit Client', exact: true }).click();
  const field = page.getByLabel('Occupation');
  const save = page.getByRole('button', { name: /save changes/i });
  const updated = `${before.occupation} update`;
  await field.fill(updated);
  await save.click();
  await expect
    .poll(
      async () =>
        (
          await queryHarnessOne<{ occupation: string }>(
            'select occupation from public.clients where id = $1',
            [id],
          )
        ).occupation,
    )
    .toBe(updated);
  await page.goto(profile);
  await expect(page.getByText(updated, { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Edit Client', exact: true }).click();
  await field.fill(before.occupation);
  await save.click();
  await expect
    .poll(
      async () =>
        (
          await queryHarnessOne<{ occupation: string }>(
            'select occupation from public.clients where id = $1',
            [id],
          )
        ).occupation,
    )
    .toBe(before.occupation);
});

test('creates, finds and withdraws an audited remark', async ({ page }) => {
  const id = fixtures.clients.current;
  const remark = `Client detail verification ${Date.now()}`;
  await page.goto(`/clients/${id}/remarks`);
  await page.getByLabel(/^Remark/).fill(remark);
  await page.getByRole('button', { name: 'Add remark' }).click();
  await expect(page.getByText(remark, { exact: true })).toBeVisible();
  await page.getByLabel('Search remarks').fill('no matching results expected');
  await expect(page.getByText(remark, { exact: true })).toHaveCount(0);
  await page.getByLabel('Search remarks').fill(remark);
  const entry = page.getByRole('listitem').filter({ hasText: remark });
  await entry.getByRole('button', { name: 'Withdraw this remark' }).click();
  await entry
    .getByLabel('Why is this being withdrawn?')
    .fill('Test correction for the isolated record.');
  await entry.getByRole('button', { name: 'Confirm withdrawal' }).click();
  await expect(entry.getByText('Withdrawn', { exact: true })).toBeVisible();
  await expect(entry.getByText(remark, { exact: true })).toBeVisible();
});

test('opens enrolment preselected for a non-member', async ({ page }) => {
  const row = await queryHarnessOne<{ id: string; client_number: string }>(
    `select id, client_number from public.clients c
     where not exists (select 1 from public.memberships m where m.client_id = c.id)
       and c.status = 'active' and c.profile_incomplete = false order by c.client_number limit 1`,
  );
  await page.goto(`/clients/${row.id}/membership`);
  await expect(page.getByText('Not a Member', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Register as Member' }).click();
  await expect(page).toHaveURL(new RegExp(`/membership/enrol\\?clientId=${row.id}$`));
  await expect(page.getByText(row.client_number, { exact: false }).first()).toBeVisible();
});

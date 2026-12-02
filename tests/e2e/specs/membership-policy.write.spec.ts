import {
  expect,
  expectNoErrorBoundary,
  queryHarnessOne,
  stateFile,
  test,
} from './fixtures';

/**
 * Drafting, approving and activating a membership policy version, in a
 * browser.
 *
 * ## Why this suite exists
 *
 * The screens could read a policy version and record its timing, and nothing
 * could approve one or put one in force. A fresh database ships two unapproved
 * drafts, so `active_membership_policy_id()` was NULL and every enrolment was
 * refused — the business could not start its own membership programme from
 * inside the application. These are the paths that close that, and they are
 * exactly the kind that a unit test cannot see: a disabled button, a
 * conditional field that appears when a select changes, and a server action
 * that recomputes what the form claims.
 *
 * ## What it deliberately does not do
 *
 * It does not touch the seeded version in force. Replacing the active version
 * carries every member across to new terms, and `active -> superseded` is a
 * one-way transition — a spec that superseded it could not put it back, and
 * every suite that runs afterwards would be reading a book with no policy in
 * force. So the activation test asserts the guard that sends the person to
 * transition management, and the one case that cannot be reached here — a
 * business with no policy at all — is covered on a throwaway database.
 *
 * Each run drafts its own version number, because `version` is unique and a
 * suite that reused one would pass once.
 */

/** A version number this run owns, within `^[0-9]+\.[0-9]+$`. */
function uniqueVersion(): string {
  return `900.${String(Date.now() % 1_000_000)}`;
}

/** A date the timing rule accepts: today or later, in the business timezone. */
function soon(daysAhead: number): string {
  const date = new Date();
  date.setDate(date.getDate() + daysAhead);
  return date.toISOString().slice(0, 10);
}

/**
 * Fill the figures every version must carry.
 *
 * The open decisions are left alone, so the caller chooses how complete the
 * draft is. No figure here is a recommendation — they are a test's numbers.
 */
async function fillSettledFigures(
  page: import('@playwright/test').Page,
  version: string,
): Promise<void> {
  await page.getByLabel(/^Version/).fill(version);
  await page.getByLabel(/^Title/).fill(`Browser test ${version}`);

  await page.getByLabel('Registration fee (UGX)').fill('5000');
  await page.getByLabel('Monthly savings minimum (UGX)').fill('50000');
  await page.getByLabel('Qualifying months of savings').fill('6');

  await page.getByLabel('Member loan rate (basis points)').fill('500');
  await page.getByLabel('Longest member loan term (months)').fill('5');
  await page.getByLabel('Longest weekly-repayment term (months)').fill('3');
  await page.getByLabel('Longest non-member loan term (months)').fill('3');

  await page.getByLabel('Medical benefit rate (basis points)').fill('500');
  await page.getByLabel('Minimum admission (days)').fill('2');
  await page.getByLabel('Family condolence benefit (UGX)').fill('100000');
  await page.getByLabel('Member bereavement benefit (UGX)').fill('200000');
}

test.describe('membership policy drafting and approval', () => {
  test.use({ storageState: stateFile('owner') });

  test('an incomplete version cannot be approved without acknowledging what it closes', async ({
    page,
  }) => {
    const version = uniqueVersion();

    await page.goto('/membership/policies/new');
    await expectNoErrorBoundary(page);

    await fillSettledFigures(page, version);

    // Every open decision is left blank, so this version will close member
    // savings, member lending, benefits and profit sharing.
    await page.getByRole('button', { name: 'Create the draft' }).click();
    await expect(page.getByText(/saved as a draft/)).toBeVisible();

    // The draft now exists and the register links to it.
    const row = await queryHarnessOne<{ id: string }>(
      'select id from public.membership_policy_versions where version = $1',
      [version],
    );

    await page.goto(`/membership/policies/${row.id}`);
    await expectNoErrorBoundary(page);

    // Scoped to the review list by name: the sidebar carries nav entries
    // reading "Member Loans" and "Benefit Payments", and getByText matches a
    // substring without regard to case.
    const review = page.getByRole('list', { name: 'What this version will allow' });
    const activity = (name: string) =>
      review.getByRole('listitem').filter({ hasText: name });

    // Enrolment is the one part that waits on no open question.
    await expect(activity('Enrolment and registration fees')).toContainText(
      'Will be open',
    );
    await expect(activity('Benefit payments')).toContainText('Will be closed');
    await expect(activity('Member loans')).toContainText('Will be closed');

    // Approval is refused outright until the effective date is recorded,
    // because approval freezes the date along with everything else.
    await expect(page.getByText('Record the effective date first')).toBeVisible();

    await page.getByLabel('Takes effect on').fill(soon(3));
    await page.getByLabel('Minute authorising this date').fill('BROWSER-TEST-MIN-1');
    await page.getByRole('button', { name: 'Record the date' }).click();
    await expect(
      page.getByText('Authorized date recorded.', { exact: false }),
    ).toBeVisible();

    await page.reload();
    await expectNoErrorBoundary(page);

    // Now approvable in principle, and refused in practice: the button stays
    // disabled until the person has said they have read what they are closing.
    const approve = page.getByRole('button', { name: `Approve version ${version}` });
    await expect(page.getByText(/decisions not yet taken/)).toBeVisible();
    await expect(approve).toBeDisabled();

    await page.getByLabel('Authorising minute or resolution').fill('BROWSER-TEST-MIN-2');
    await expect(approve).toBeDisabled();

    // Named, not positional: the acknowledgement is the only checkbox on the
    // page today and a test that assumed so would break the day it is not.
    await page.getByRole('checkbox', { name: /I have read what will be closed/ }).check();
    await expect(approve).toBeEnabled();
    await approve.click();

    // A successful approval revalidates the page, and an approved version is
    // past approving — so the approval card is replaced by the activation
    // step rather than keeping a success message. The state is the
    // confirmation, and it is a better one: the next thing to do appears.
    await expect(
      page.getByRole('heading', { name: 'Put this version in force' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: `Approve version ${version}` }),
    ).toHaveCount(0);
    await expectNoErrorBoundary(page);

    // The database agrees, and attribution is its own: the guard stamps the
    // approver from the session rather than taking it from the form.
    const approved = await queryHarnessOne<{
      approved_at: string | null;
      approved_by_label: string | null;
      approval_reference: string | null;
      status: string;
    }>(
      'select approved_at, approved_by_label, approval_reference, status' +
        ' from public.membership_policy_versions where version = $1',
      [version],
    );
    expect(approved.approved_at).not.toBeNull();
    expect(approved.approved_by_label).not.toBeNull();
    expect(approved.approval_reference).toBe('BROWSER-TEST-MIN-2');
    // Approved is not in force. Those are two different acts.
    expect(approved.status).toBe('draft');
  });

  test('a complete version is approvable without an acknowledgement, and the figures freeze', async ({
    page,
  }) => {
    const version = uniqueVersion();

    await page.goto('/membership/policies/new');
    await fillSettledFigures(page, version);

    // Every open decision answered. "No separate yearly ceiling" and "No —
    // any months count" are answers, not absences, and the review must treat
    // them as such.
    await page
      .getByLabel('Must the qualifying months be consecutive?')
      .selectOption('no');
    await page
      .getByLabel('May savings be withdrawn while a member loan is running?')
      .selectOption('blocked');
    await page
      .getByLabel('Is that rate charged per month or once per loan?')
      .selectOption('per_month');
    await page.getByLabel('How is member loan interest calculated?').selectOption('flat');
    await page.getByLabel('Borrowing limit against savings (basis points)').fill('20000');
    await page
      .getByLabel('Is there a yearly ceiling on the medical benefit?')
      .selectOption('no_separate_cap');
    await page.getByLabel('Medical claims a member may make in a year').fill('2');
    await page
      .getByLabel('How is the benefit year measured?')
      .selectOption('calendar_year');
    await page
      .getByLabel('When may a member first claim a benefit?')
      .selectOption('savings_qualifying_months');
    await page.getByLabel('Death confirmations required').fill('2');
    await page
      .getByLabel('How is the year-end profit share calculated?')
      .selectOption('pro_rata_savings');
    await page.getByLabel('Meeting absence fine (UGX)').fill('2000');

    await page.getByRole('button', { name: 'Create the draft' }).click();
    await expect(page.getByText(/saved as a draft/)).toBeVisible();

    const row = await queryHarnessOne<{ id: string }>(
      'select id from public.membership_policy_versions where version = $1',
      [version],
    );

    await page.goto(`/membership/policies/${row.id}`);
    await page.getByLabel('Takes effect on').fill(soon(4));
    await page.getByLabel('Minute authorising this date').fill('BROWSER-TEST-MIN-3');
    await page.getByRole('button', { name: 'Record the date' }).click();
    await expect(
      page.getByText('Authorized date recorded.', { exact: false }),
    ).toBeVisible();

    await page.reload();
    await expectNoErrorBoundary(page);

    // Nothing is closed, so no acknowledgement is asked for and none is shown.
    const review = page.getByRole('list', { name: 'What this version will allow' });
    await expect(review.getByText('Will be closed')).toHaveCount(0);
    await expect(review.getByText('Will be open')).toHaveCount(5);
    await expect(page.getByText(/decisions not yet taken/)).toHaveCount(0);

    const approve = page.getByRole('button', { name: `Approve version ${version}` });
    await page.getByLabel('Authorising minute or resolution').fill('BROWSER-TEST-MIN-4');
    await expect(approve).toBeEnabled();
    await approve.click();

    // As above: approval hands the screen on to the activation step.
    await expect(
      page.getByRole('heading', { name: 'Put this version in force' }),
    ).toBeVisible();

    await page.reload();
    await expectNoErrorBoundary(page);

    // Approved means frozen: the configuration form is gone, replaced by the
    // read-only terms. A form that posted into a frozen row would collect a
    // careful set of figures and throw them away.
    await expect(page.getByRole('button', { name: 'Save the draft' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Configure the terms' })).toHaveCount(
      0,
    );
  });

  test('putting a version in force is refused while another one holds the slot', async ({
    page,
  }) => {
    // The seeded book has a version in force. If it ever does not, this
    // throws rather than passing quietly, because the guard being asserted
    // below only exists when one does.
    await queryHarnessOne<{ version: string }>(
      "select version from public.membership_policy_versions where status = 'active'",
    );

    const draft = await queryHarnessOne<{ id: string }>(
      'select id from public.membership_policy_versions' +
        " where status = 'draft' and approved_at is not null" +
        ' order by created_at desc limit 1',
    );

    await page.goto(`/membership/policies/${draft.id}`);
    await expectNoErrorBoundary(page);

    await expect(page.getByText('Another version is already in force')).toBeVisible();
    await expect(page.getByText(/transition management/)).toBeVisible();
    await expect(page.getByRole('button', { name: /Put version/ })).toHaveCount(0);
  });
});

test.describe('membership policy management is the Owner’s', () => {
  test.use({ storageState: stateFile('secretary') });

  test('a Secretary/Treasurer can read the terms and cannot reach the screens that change them', async ({
    page,
  }) => {
    await page.goto('/membership/policies');
    await expectNoErrorBoundary(page);

    // The terms are counter knowledge: somebody has to be able to answer
    // "what does it cost to join".
    await expect(page.getByRole('heading', { name: 'Membership policy' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'New version' })).toHaveCount(0);

    // `guardPermission` sends a caller without the capability to their own
    // landing page, so the assertion is where they ended up, not a status
    // code. What must not happen is a form being rendered to somebody who
    // cannot post it.
    await page.goto('/membership/policies/new');
    await expect(page).not.toHaveURL(/\/membership\/policies\/new/);
    await expect(page.getByRole('button', { name: 'Create the draft' })).toHaveCount(0);
  });
});

import type { Page } from '@playwright/test';

import {
  expect,
  expectNoErrorBoundary,
  queryHarness,
  queryHarnessOne,
  stateFile,
  test,
  submitClientRegistration,
  submitGuarantorRegistration,
} from './fixtures';
import { evidence } from './evidence';

/**
 * The counter takes a customer on, in a browser, as the counter.
 *
 * ## Why this file exists
 *
 * Every assertion here failed before Phase 2, and not one of them could have
 * failed in a database test. `tests/db/rls-clients.test.ts` asserted — correctly
 * for the matrix as it stood — that a Secretary/Treasurer *cannot* register a
 * client. The RLS policy said so, the page guard said so, and the business said
 * the opposite. The demonstration is where that disagreement surfaced: a member
 * of staff clicked a visible menu entry and arrived back on the dashboard with
 * nothing on screen having changed.
 *
 * So these run as a real Secretary/Treasurer, against the production Next.js
 * build, the real auth shim and the real database authorization layer. They
 * submit the actual forms. The client's §3.5 is explicit about the last part —
 * *"Do not bypass the browser form using direct SQL or RPC calls"* — and it is
 * the right instruction, because bypassing the form is exactly how the original
 * defect survived 2,584 passing tests.
 *
 * SQL appears in this file for two purposes only, both of them reads or
 * fixtures and never the act under test: confirming that what the form claimed
 * actually reached the database, and putting the membership policy into a state
 * the interface has no screen for.
 *
 * Synthetic throughout: invented names, the harness's own +25677210xxxx phone
 * range, no real person's details.
 */

test.use({ storageState: stateFile('secretary') });

/**
 * A stamp unique to this run, in letters.
 *
 * The stack is not torn down between runs and these tests write real rows, so a
 * fixed name would collide with the previous run's. Letters rather than digits
 * because the application only accepts letters, spaces, hyphens, apostrophes
 * and full stops in a person's name — which is correct, and a fixture that
 * broke that rule would be testing the validator instead of the registration.
 */
const DIGITS_AS_LETTERS = 'abcdefghij';
const STAMP = String(Date.now())
  .slice(-6)
  .split('')
  .map((digit) => DIGITS_AS_LETTERS[Number(digit)] ?? 'x')
  .join('');
const PHONE_SUFFIX = String(Date.now()).slice(-4);

/**
 * The directory renders every row twice — a card list for phones and a table
 * for wider screens — and hides one with `display: none`. A plain text match
 * finds two nodes, one never visible at this width, so asking for the visible
 * one is the only assertion that means "a person can see this".
 */
function visibleInMain(page: Page, text: string | RegExp) {
  return page.locator('main').getByText(text).filter({ visible: true });
}

/**
 * Reveal the cancellation form.
 *
 * The reason box is not on the page until the person asks for it — the cancel
 * control is a disclosure, not a submit — so a test that went straight for
 * `#cancel-reason` would report the control missing when it is merely closed.
 *
 * The wording depends on the act: a draft offers "Cancel this draft
 * application", because abandoning your own typing is not withdrawing a loan
 * the business has acted on (decision D1).
 */
async function openCancelForm(page: Page): Promise<void> {
  await page
    .getByRole('button', { name: /^cancel this (loan|draft application)$/i })
    .filter({ visible: true })
    .first()
    .click();
}

/** Search the client directory the way a person does: commit, don't type. */
async function searchClients(page: Page, term: string): Promise<void> {
  const box = page.locator('#client-search');
  await box.fill(term);
  await box.press('Enter');
  await page.waitForURL(new RegExp(`q=${encodeURIComponent(term)}`), { timeout: 15_000 });
}

// ===========================================================================
test.describe('P2-01 and P2-02 — registering and editing a client', () => {
  const NAME = `Nakiwala Counter ${STAMP}`;
  const PHONE = `+25677210${PHONE_SUFFIX}`;

  test('registers a client, finds them, edits them, and the change sticks', async ({
    page,
  }) => {
    // --- The screen opens at all, which it did not before ------------------
    await page.goto('/clients/new');
    await expect(page, 'the counter must not be bounced off registration').toHaveURL(
      /\/clients\/new$/,
    );
    await expectNoErrorBoundary(page);

    // --- Register ----------------------------------------------------------
    await page.getByLabel('Full name').fill(NAME);
    await page.getByLabel('Sex').selectOption('female');
    await page.getByLabel('Date of birth').fill('1991-07-19');
    await page.getByLabel(/^Phone number/).fill(PHONE);
    await page.getByLabel('Village or area').fill('Kyaliwajjala');
    await page.getByLabel('District').fill('Wakiso');
    await page.getByLabel('Occupation').fill('Market vendor');

    await submitClientRegistration(page);

    // Registration lands on the new client's own page.
    await page.waitForURL(/\/clients\/[0-9a-f-]{36}/, { timeout: 20_000 });
    await expectNoErrorBoundary(page);
    await expect(visibleInMain(page, NAME).first()).toBeVisible();

    // --- The client number was minted by the database ----------------------
    //
    // This is what the old restriction was defending, and it still holds: the
    // number is assigned by a trigger, not chosen by whoever filled the form.
    const row = await queryHarnessOne<{ client_number: string; created_by: string }>(
      `select c.client_number, coalesce(p.full_name, '(none)') as created_by
         from public.clients c
         left join public.profiles p on p.id = c.created_by
        where c.full_name = $1`,
      [NAME],
    );
    expect(row.client_number).toMatch(/^[A-Z]+[0-9]+$/);

    // And it carries the counter's own name, which is the point of letting them
    // do it rather than sharing a Manager's login.
    expect(row.created_by).not.toBe('(none)');

    // --- The register finds them -------------------------------------------
    await page.goto('/clients');
    await searchClients(page, STAMP);
    await expect(visibleInMain(page, NAME).first()).toBeVisible({ timeout: 15_000 });

    // --- The directory links to the right record ---------------------------
    //
    // Found by client number, not by name. The row's link wraps the number
    // cell — the name sits in a sibling cell — so the link's accessible name is
    // "CL26018" and a search by the person's name finds nothing. That is a
    // reasonable design (the number is the identifier the business uses), and
    // it is the kind of fact only a browser tells you.
    //
    // The href is read rather than clicked, because a click dispatched at a
    // row's accessible name can land on a cell that swallows it — which would
    // say nothing about whether the directory points at the right client. The
    // href says exactly that.
    const directoryRow = page
      .getByRole('link', { name: row.client_number, exact: true })
      .filter({ visible: true })
      .first();

    const href = await directoryRow.getAttribute('href');
    expect(href, 'the directory must link to the client it is showing').toMatch(
      /^\/clients\/[0-9a-f-]{36}$/,
    );

    // --- Edit permitted information, and confirm it persists ---------------
    await page.goto(`${href ?? ''}/edit`);
    await expect(page).toHaveURL(/\/clients\/[0-9a-f-]{36}\/edit/);
    await expectNoErrorBoundary(page);

    await page.getByLabel('Occupation').fill('Wholesale vendor');
    await page
      .getByRole('button', { name: /save|update/i })
      .filter({ visible: true })
      .first()
      .click();

    // Asserted in the database rather than from the screen, and polled rather
    // than waited for by navigation: `updateClientAction` answers in place —
    // an edit is often one field, and bouncing the operator back to the record
    // would cost them the next one. A screen that says a change was saved is
    // not evidence that it was.
    await expect
      .poll(
        async () => {
          const rows = await queryHarness<{ occupation: string }>(
            `select occupation from public.clients where full_name = $1`,
            [NAME],
          );
          return rows[0]?.occupation ?? '';
        },
        { timeout: 20_000, message: 'the correction never reached the database' },
      )
      .toBe('Wholesale vendor');

    // And the record shows it, which is what the client asked to see.
    await page.goto(href ?? '');
    await expect(visibleInMain(page, /Wholesale vendor/).first()).toBeVisible();
  });

  test('marks the field and keeps every answer when the form is refused', async ({
    page,
  }) => {
    // The client's §3.5 asks for field-level error messages, and Decision B
    // asks for entered information to survive a refusal. This is both, on the
    // screen the counter uses most.
    await page.goto('/clients/new');

    const keptName = `Nakiwala Refused ${STAMP}`;
    await page.getByLabel('Full name').fill(keptName);
    await page.getByLabel('Sex').selectOption('male');
    await page.getByLabel('Date of birth').fill('1991-07-19');
    // A phone number the E.164 check refuses.
    await page.getByLabel(/^Phone number/).fill('07701');
    await page.getByLabel('Village or area').fill('Kyaliwajjala');
    await page.getByLabel('District').fill('Wakiso');
    await page.getByLabel('Occupation').fill('Market vendor');

    await submitClientRegistration(page);

    // Still on the form.
    await expect(page).toHaveURL(/\/clients\/new$/);
    await expectNoErrorBoundary(page);

    // The field is marked, not merely a banner at the top. This is the exact
    // failure from the demonstration — "Please check the highlighted fields."
    // with nothing highlighted — asserted on a different screen.
    const phone = page.getByLabel(/^Phone number/);
    await expect(phone).toHaveAttribute('aria-invalid', 'true');

    // Every answer survived.
    await expect(page.getByLabel('Full name')).toHaveValue(keptName);
    await expect(page.getByLabel('Village or area')).toHaveValue('Kyaliwajjala');
    await expect(page.getByLabel('District')).toHaveValue('Wakiso');
    await expect(page.getByLabel('Occupation')).toHaveValue('Market vendor');

    // And nothing was written.
    const rows = await queryHarness<{ count: string }>(
      `select pg_catalog.count(*)::text as count from public.clients where full_name = $1`,
      [keptName],
    );
    expect(rows[0]?.count).toBe('0');
  });
});

// ===========================================================================
test.describe('P2-03 — registering a guarantor', () => {
  const GUARANTOR = `Ssekandi Surety ${STAMP}`;

  test('registers a guarantor from the directory, then finds and edits them', async ({
    page,
  }) => {
    // The entry point is part of the test. Before Phase 2 the directory told
    // the reader to "search before registering someone new" and offered no way
    // to register one — the form was reachable only from a client's own page,
    // with a clientId in the query string.
    await page.goto('/guarantors');
    await expectNoErrorBoundary(page);

    await page.getByRole('link', { name: /register guarantor/i }).click();
    await page.waitForURL(/\/guarantors\/new/, { timeout: 20_000 });
    await expectNoErrorBoundary(page);

    // No photograph field, because this role holds `guarantors:create` and not
    // `guarantors:documents`. It was offered one until 18 December, and on
    // 17 December production collected the consequence: the storage policy
    // refused the object, the record was written without it, and the screen
    // said "… is registered, but: That file could not be saved. Please try
    // again." Asserted here rather than only in the storage suite, because
    // that suite steps aside on a stack with no object store and this one
    // needs none to see that the control is absent.
    await expect(page.getByLabel('Photograph')).toHaveCount(0);
    await expect(page.locator('input[name="photo"]')).toHaveCount(0);

    await page.getByLabel('Full name').fill(GUARANTOR);
    await page.getByLabel('Sex').selectOption('male');
    await page.getByLabel('Date of birth').fill('1979-03-03');
    await page.getByLabel(/^Phone number/).fill(`+25677211${PHONE_SUFFIX}`);
    await page.getByLabel('Occupation').fill('Shopkeeper');
    await page
      .getByLabel(/location|village|area/i)
      .first()
      .fill('Ntinda');

    await submitGuarantorRegistration(page);

    // `createGuarantorAction` answers in place rather than redirecting — a
    // guarantor is often registered mid-application, and bouncing the operator
    // away from the form would lose the thread. So the evidence that it worked
    // is the row, not a navigation.
    await expect
      .poll(
        async () => {
          const rows = await queryHarness<{ count: string }>(
            `select pg_catalog.count(*)::text as count from public.guarantors where full_name = $1`,
            [GUARANTOR],
          );
          return rows[0]?.count ?? '0';
        },
        { timeout: 20_000, message: 'the guarantor was never written' },
      )
      .toBe('1');

    await expectNoErrorBoundary(page);

    const row = await queryHarnessOne<{ id: string; full_name: string }>(
      `select id, full_name from public.guarantors where full_name = $1`,
      [GUARANTOR],
    );
    expect(row.full_name).toBe(GUARANTOR);

    // Searchable, which §3.6 asks for explicitly.
    await page.goto('/guarantors');
    const search = page.locator('input[type="search"], #guarantor-search').first();
    await search.fill(STAMP);
    await search.press('Enter');
    await expect(visibleInMain(page, GUARANTOR).first()).toBeVisible({
      timeout: 15_000,
    });

    // Updating permitted details.
    await page.goto(`/guarantors/${row.id}`);
    await expectNoErrorBoundary(page);
    const occupation = page.getByLabel('Occupation').filter({ visible: true });

    if ((await occupation.count()) === 0) {
      // The guarantor's record shows their details without a form; the edit
      // form is its own screen. Follow it rather than declaring the capability
      // unproven.
      await page.goto(`/guarantors/${row.id}/edit`);
      await expect(page).toHaveURL(/\/guarantors\/[0-9a-f-]{36}\/edit/);
      await expectNoErrorBoundary(page);
    }

    await page.getByLabel('Occupation').fill('Hardware dealer');
    await page
      .getByRole('button', { name: /save|update/i })
      .filter({ visible: true })
      .first()
      .click();

    // Same as the client edit: the action answers in place, so the evidence is
    // the row rather than a navigation.
    await expect
      .poll(
        async () => {
          const rows = await queryHarness<{ occupation: string }>(
            `select occupation from public.guarantors where id = $1`,
            [row.id],
          );
          return rows[0]?.occupation ?? '';
        },
        { timeout: 20_000, message: 'the correction never reached the database' },
      )
      .toBe('Hardware dealer');
  });

  test('is asked before registering the same guarantor twice', async ({ page }) => {
    // The other half of the 17 December pair. The first attempt reported a
    // problem with the photograph, the operator read that as a failed
    // registration, and fifty-one minutes later the same person was entered
    // again under a second number. Client registration has asked this question
    // since 20261213000600; guarantor registration was the one counter flow
    // that never did.
    //
    // Depends on the registration above, which this file runs in order.
    await page.goto('/guarantors/new');
    await expectNoErrorBoundary(page);

    await page.getByLabel('Full name').fill(GUARANTOR);
    await page.getByLabel('Sex').selectOption('male');
    await page.getByLabel('Date of birth').fill('1979-03-03');
    // A second handset, as in production, and one no other test in this file
    // uses: the match under test is the name, which is what a re-typed
    // registration repeats, and a shared number would prove the wrong thing.
    await page.getByLabel(/^Phone number/).fill(`+25677219${PHONE_SUFFIX}`);
    await page.getByLabel('Occupation').fill('Shopkeeper');
    await page
      .getByLabel(/location|village|area/i)
      .first()
      .fill('Ntinda');

    await page.getByRole('button', { name: /register guarantor/i }).click();

    // Refused once, naming the record it is worried about and why.
    await expect(page.getByText(/may be this person/i).first()).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText(/very similar name/i).first()).toBeVisible();
    await expectNoErrorBoundary(page);

    // Nothing written, and nothing typed lost.
    await expect(page.getByLabel('Full name')).toHaveValue(GUARANTOR);
    const rows = await queryHarness<{ count: string }>(
      `select pg_catalog.count(*)::text as count
         from public.guarantors where full_name = $1`,
      [GUARANTOR],
    );
    expect(rows[0]?.count).toBe('1');

    // A question, not a wall: the counter says they are different people and
    // the registration goes through, exactly as the client form behaves.
    await page.getByLabel(/different person/i).check();
    await page.getByRole('button', { name: /register guarantor/i }).click();

    await expect
      .poll(
        async () => {
          const after = await queryHarness<{ count: string }>(
            `select pg_catalog.count(*)::text as count
               from public.guarantors where full_name = $1`,
            [GUARANTOR],
          );
          return after[0]?.count ?? '0';
        },
        { timeout: 20_000, message: 'the confirmed registration never went through' },
      )
      .toBe('2');

    await expectNoErrorBoundary(page);
  });

  test('attaches a guarantor to the borrower they came in with', async ({ page }) => {
    // §2.2 item 5: "Associate guarantors with borrowers where appropriate."
    const client = await queryHarnessOne<{ id: string }>(
      `select id from public.clients
        where status = 'active'
          and not exists (select 1 from public.client_guarantors cg
                           where cg.client_id = clients.id and cg.active)
        order by created_at desc
        limit 1`,
    );

    await page.goto(`/clients/${client.id}`);
    await expectNoErrorBoundary(page);

    const add = page
      .getByRole('link', { name: /guarantor/i })
      .filter({ visible: true })
      .first();
    await add.click();
    await page.waitForURL(/\/guarantors\/new\?clientId=/, { timeout: 20_000 });

    const attached = `Nabukeera Attached ${STAMP}`;
    await page.getByLabel('Full name').fill(attached);
    await page.getByLabel('Sex').selectOption('female');
    await page.getByLabel('Date of birth').fill('1985-11-11');
    await page.getByLabel(/^Phone number/).fill(`+25677212${PHONE_SUFFIX}`);
    await page.getByLabel('Occupation').fill('Tailor');
    await page
      .getByLabel(/location|village|area/i)
      .first()
      .fill('Kireka');

    const relationship = page.getByLabel(/relationship/i).filter({ visible: true });
    if ((await relationship.count()) > 0) await relationship.first().fill('Neighbour');

    await submitGuarantorRegistration(page);

    await expect
      .poll(
        async () => {
          const rows = await queryHarness<{ count: string }>(
            `select pg_catalog.count(*)::text as count
               from public.client_guarantors cg
               join public.guarantors g on g.id = cg.guarantor_id
              where cg.client_id = $1 and g.full_name = $2 and cg.active`,
            [client.id, attached],
          );
          return rows[0]?.count ?? '0';
        },
        { timeout: 20_000, message: 'the guarantor was never attached' },
      )
      .toBe('1');

    await expectNoErrorBoundary(page);

    const link = await queryHarnessOne<{ count: string }>(
      `select pg_catalog.count(*)::text as count
         from public.client_guarantors cg
         join public.guarantors g on g.id = cg.guarantor_id
        where cg.client_id = $1 and g.full_name = $2 and cg.active`,
      [client.id, attached],
    );
    expect(link.count).toBe('1');
  });
});

// ===========================================================================
test.describe('P2-04, P2-05 and P2-06 — enrolling a member', () => {
  test('enrols an eligible client, takes the fee, and opens the savings account', async ({
    page,
  }) => {
    // A client with no membership, registered by this suite or the seed.
    const client = await queryHarnessOne<{ id: string; full_name: string }>(
      `select c.id, c.full_name
         from public.clients c
        where c.status = 'active'
          and not exists (
            select 1 from public.memberships m
             where m.client_id = c.id
               and m.status in ('pending', 'active', 'suspended'))
        order by c.created_at desc
        limit 1`,
    );

    await page.goto(`/membership/enrol?clientId=${client.id}`);
    await expect(page, 'the counter must not be bounced off enrolment').toHaveURL(
      /\/membership\/enrol/,
    );
    await expectNoErrorBoundary(page);

    // The registration fee comes from the policy in force and is not typed —
    // which is why P2-05 is satisfied by completing this form rather than by a
    // separate fee screen. `record_membership_fee()` reads the same capability.
    await expect(visibleInMain(page, /Registration fee/i).first()).toBeVisible();

    await page.getByLabel(/name signed as member/i).fill(client.full_name);

    // Another member of staff has to witness it; the database refuses a witness
    // who is also the recorder, so the select never offers the signed-in person.
    const witness = page.getByLabel('Who witnessed it?');
    await witness.selectOption({ index: 1 });

    const method = page.locator('select[name="paymentMethod"]').first();
    if ((await method.count()) > 0) await method.selectOption('cash');

    await page.getByRole('button', { name: /^continue$/i }).click();

    // The confirmation step, which is where the figures are checked against
    // what the member hands over.
    await expect(visibleInMain(page, /confirm this enrolment/i).first()).toBeVisible();

    await page.getByRole('button', { name: /enrol and collect/i }).click();

    await page.waitForURL(/\/membership\/[0-9a-f-]{36}/, { timeout: 30_000 });
    await expectNoErrorBoundary(page);

    // --- The three things the business means by "enrolled" -----------------
    const membership = await queryHarnessOne<{
      status: string;
      membership_number: string;
      fees: string;
      savings_accounts: string;
    }>(
      `select m.status,
              m.membership_number,
              (select pg_catalog.count(*)::text from public.membership_fee_receipts r
                where r.client_id = m.client_id) as fees,
              (select pg_catalog.count(*)::text from public.savings_accounts s
                where s.membership_id = m.id) as savings_accounts
         from public.memberships m
        where m.client_id = $1`,
      [client.id],
    );

    expect(membership.status).toBe('active');
    expect(membership.membership_number).toMatch(/^MB[0-9]{5,}$/);
    expect(membership.fees).toBe('1');
    // §2.7: "Verify that the membership number and related savings account are
    // created correctly."
    expect(membership.savings_accounts).toBe('1');
  });

  /**
   * §2.7, the half that is easy to forget — and where it had to be tested.
   *
   * The requirement: *"Test both active and inactive membership
   * configurations. An inactive configuration must produce a clear business
   * explanation, not an authorization failure."* With §2.2's warning behind it:
   * *"Do not confuse an inactive membership configuration with insufficient
   * user permissions."*
   *
   * **The inactive half is not testable from a browser against this harness,
   * and that is the database being right rather than the test being lazy.**
   * `is_enrolment_enabled` is a generated column:
   *
   *     (status = 'active' and approved_at is not null)
   *
   * and both inputs are deliberately one-way. `membership_policy_versions`
   * admits `active -> superseded` and nothing out of `superseded`, and
   * `approved_at` cannot be changed once set — *"Policy version % has already
   * been approved. Publish a new version instead."* A policy under which
   * members are enrolled is an immutable financial record, which is correct:
   * a member is held to the terms they accepted, so the terms cannot be edited
   * behind them.
   *
   * So closing enrolment in the shared browser database would be permanent. An
   * earlier draft of this test did exactly that — superseded the version, then
   * failed to restore it, because the restore is the transition the guard
   * refuses — and every later membership spec in the run then failed against a
   * business with no policy in force. The stack had to be rebuilt.
   *
   * The inactive configuration is therefore asserted in
   * `tests/db/membership-enrolment.test.ts`, which runs inside a transaction
   * that rolls back, so the same mutation costs nothing. It proves the exact
   * requirement: the refusal is *"The membership policy version in force does
   * not open enrolment."* — a statement about the business, naming no
   * capability.
   *
   * What is left here is the half a browser can reach, and it is the half that
   * matters most for §2.2's warning: a *different* business precondition,
   * refused on this screen, in business language, to somebody who holds every
   * capability the screen needs. If the page confused "not permitted" with
   * "not possible", this is where it would show.
   */
  test('explains a business precondition as business state, not a refusal', async ({
    page,
  }) => {
    const member = await queryHarnessOne<{ client_id: string }>(
      `select client_id from public.memberships where status = 'active' limit 1`,
    );

    await page.goto(`/membership/enrol?clientId=${member.client_id}`);

    // Still on the enrolment screen. Not the dashboard, not /no-access, not
    // sign-in.
    await expect(page).toHaveURL(/\/membership\/enrol/);
    await expectNoErrorBoundary(page);

    const main = page.locator('main');

    // A business explanation: this person is already a member.
    await expect(
      main.getByText(/already|member since|existing membership/i).first(),
    ).toBeVisible();

    // And explicitly not an authorization one. This is the assertion the
    // client's instruction is really about: the counter holds
    // `membership:create`, so anything that read like a permission problem
    // here would send them to an administrator over a business fact.
    await expect(main.getByText(/not authori[sz]ed/i)).toHaveCount(0);
    await expect(main.getByText(/do not have access/i)).toHaveCount(0);
    await expect(main.getByText(/permission|capability/i)).toHaveCount(0);

    await evidence(page, 'p2-07-business-precondition-not-a-refusal');
  });
});

// ===========================================================================
test.describe('P2-07 — preparing a loan application', () => {
  /**
   * §2.2 items 10 to 13: prepare, resume and edit, and abandon a draft.
   *
   * The first three the counter could already do. The fourth is decision D1,
   * and before it a mistyped draft sat in the register until an Owner removed
   * it.
   *
   * ## Why this fills the form rather than taking the newest draft
   *
   * The first version of this test opened the screen and then cancelled
   * whichever draft was newest in the register. On a one-worker suite that is
   * almost right and occasionally wrong: the draft it reached for was the
   * seeded one, and `phase2-authorization.spec.ts` needs that row intact to
   * prove a Manager is offered the same control on a draft. Cancelling it made
   * the Manager test pass on desktop — which runs first — and fail on tablet
   * and mobile. A test that consumes another test’s fixture is a defect in
   * the suite, not a flake.
   *
   * Filling the form fixes that at the root and is the stronger test anyway.
   * §3.5’s instruction — *"Do not bypass the browser form using direct SQL
   * or RPC calls"* — is about registration, but it is the right rule here too:
   * the draft this cancels is now one the counter actually typed.
   */
  test('starts a draft from the form, resumes it, and abandons it', async ({ page }) => {
    const client = await queryHarnessOne<{ id: string }>(
      `select c.id from public.clients c
        where c.status = 'active'
          and not exists (
            select 1 from public.loans l
             where l.client_id = c.id
               and l.status in ('draft','pending_approval','approved','active'))
        order by c.created_at desc
        limit 1`,
    );

    // Kampala’s date, not the runner’s. The form will not take a
    // disbursement date in the past, and whose past that is matters: a suite
    // running in UTC after 21:00 would offer the business yesterday.
    const when = await queryHarnessOne<{ on: string }>(
      `select (public.business_date() + 7)::text as on`,
    );

    await page.goto('/loans/new');
    await expect(page).toHaveURL(/\/loans\/new/);
    await expectNoErrorBoundary(page);

    // The product is defaulted by the screen, and it decides the amounts, the
    // periods and the rate, so it is left as the business published it.
    // Everything the screen does not answer for itself is answered here.
    await page.selectOption('select[name="clientId"]', client.id);
    await page.locator('input[name="principalAmount"]').fill('500000');
    await page.locator('input[name="proposedDisbursementDate"]').fill(when.on);

    await page.getByRole('button', { name: /^start application$/i }).click();

    // Polled rather than read once: the action redirects to the draft and the
    // register revalidates, and the row is what proves the form worked.
    let draftId = '';
    await expect
      .poll(
        async () => {
          const rows = await queryHarness<{ id: string }>(
            `select id from public.loans
              where client_id = $1 and status = 'draft'
              order by created_at desc
              limit 1`,
            [client.id],
          );
          draftId = rows[0]?.id ?? '';
          return draftId;
        },
        {
          timeout: 25_000,
          message: 'the application the counter typed never became a draft',
        },
      )
      .not.toBe('');

    // The row can commit while the browser is still reading the streamed
    // action result that opens the workbench.
    await expect(page).toHaveURL((url) => url.pathname === `/loans/${draftId}`, {
      timeout: 25_000,
    });
    // The draft opens on its own Overview, which states the terms the counter
    // typed. The old screen called this section "Application"; the loan now
    // carries the terms under their own heading, with the six tabs above it.
    await expect(
      page.getByRole('heading', { name: 'Proposed loan terms', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Guarantors', exact: true }),
    ).toBeVisible();
    await expectNoErrorBoundary(page);
    await evidence(page, 'p2-07-draft-prepared');

    // Resuming it: the edit screen opens rather than refusing.
    await page.goto(`/loans/${draftId}/edit`);
    await expect(page).toHaveURL((url) => url.pathname === `/loans/${draftId}/edit`);
    await expectNoErrorBoundary(page);

    // Abandoning it, through the control on the loan page.
    await page.goto(`/loans/${draftId}`);

    await expect(
      page
        .getByRole('button', { name: /^cancel this (loan|draft application)$/i })
        .filter({ visible: true }),
      'decision D1: the counter must be offered a way to abandon its own draft',
    ).toHaveCount(1);

    await openCancelForm(page);

    const reason = page.locator('#cancel-reason');
    await expect(reason).toBeVisible();
    await reason.fill('Recorded against the wrong client');
    await page.getByRole('button', { name: /confirm cancellation/i }).click();

    await expect
      .poll(
        async () => {
          const rows = await queryHarness<{ status: string; closure_kind: string }>(
            `select status, closure_kind from public.loans where id = $1`,
            [draftId],
          );
          return `${rows[0]?.status ?? ''}/${rows[0]?.closure_kind ?? ''}`;
        },
        { timeout: 20_000, message: 'the draft was never abandoned' },
      )
      // `withdrawn`, not `rejected`. Abandoning your own typing is not a credit
      // decision, and a report on lending standards must not count it as one.
      .toBe('cancelled/withdrawn');

    await evidence(page, 'p2-07-draft-abandoned');
  });
});

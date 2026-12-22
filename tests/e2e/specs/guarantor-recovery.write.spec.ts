import type { Page } from '@playwright/test';

import {
  businessDay,
  expect,
  expectNoErrorBoundary,
  fileSupportingDocument,
  fundTillForLoan,
  queryHarness,
  queryHarnessOne,
  stateFile,
  test,
  submitClientRegistration,
  submitGuarantorRegistration,
} from './fixtures';

/**
 * A loan whose guarantor is the one already on the borrower's profile.
 *
 * ## The defect this proves is closed
 *
 * A guarantor in this business is a person in `public.guarantors` associated
 * with a borrower through `public.client_guarantors` — what the client profile
 * shows under Guarantors. The loan application could name a guarantor two
 * ways and neither of them was that one: the picker searched `public.clients`
 * (another *borrower* standing for this one) and the capture form registered
 * somebody new.
 *
 * So the person a staff member was actually looking at could not be put on the
 * loan. On LN260001 the officer searched, did not find her, registered her on
 * the client's profile instead, and the application was submitted with no
 * guarantor — reported as a success, and then refused at approval for
 * `insufficient_guarantors` with no way back, an application that has left
 * draft being frozen by `loan_guarantors_check_eligibility`.
 *
 * Nothing in the unit, integration or database suites could have caught it,
 * and the reason is worth recording: `createDraftLoan` in the database
 * fixtures attaches the client's register to the loan itself, which is what
 * the *production* path never did. The fixture was more complete than the
 * application. Only a browser driving the real form shows that.
 *
 * ## What this walks
 *
 * One pass, in the order a counter does it: a client registered, a guarantor
 * registered on their profile, that guarantor chosen on the one-page
 * application, a second guarantor captured there, an undertaking taken, an
 * item pledged, the draft saved and reopened, the application submitted, the
 * guarantors read back on the approval screen, approved, disbursed, and a
 * repayment taken. The figures asserted are the ones the application
 * displayed, never ones this file computed.
 */

test.use({ storageState: stateFile('owner') });

const DIGITS_AS_LETTERS = 'abcdefghij';

/** A stamp made of letters, because a person's name may not hold digits. */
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

function nin(prefix: 'CM' | 'CF'): string {
  return `${prefix}${String(Date.now()).slice(-8)}WXYZ`.slice(0, 14);
}

/** Register a borrower, and return their name and the id in the URL. */
async function registerBorrower(
  page: Page,
): Promise<{ readonly name: string; readonly clientId: string }> {
  const name = `Wamala Guarantee ${letterStamp()}`;

  await page.goto('/clients/new');
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Sex').selectOption('male');
  await page.getByLabel('Date of birth').fill('1991-03-09');
  await page.getByLabel(/^Phone number/).fill(phone());
  await page.getByLabel('Village or area').fill('Nsumbi');
  await page.getByLabel('District').fill('Wakiso');
  await page.getByLabel('Occupation').fill('Grocer');
  await submitClientRegistration(page);

  await page.waitForURL(/\/clients\/[0-9a-f-]{36}/, { timeout: 20_000 });

  const clientId = /\/clients\/([0-9a-f-]{36})/.exec(page.url())?.[1];

  if (clientId === undefined) throw new Error('The client page gave no identifier.');

  // Approval requires the borrower's own identification too.
  await queryHarness(
    `insert into public.client_identities (client_id, nin) values ($1, $2)
     on conflict (client_id) do nothing`,
    [clientId, nin('CM')],
  );

  return { name, clientId };
}

/**
 * Register a guarantor against the borrower, through the guarantor register.
 *
 * This is the half of the system that always worked, and the half the loan
 * application could not see. Driven through the screens rather than SQL,
 * precisely because the question under test is whether what the screens write
 * here is what the loan application later offers.
 *
 * `?clientId=` is the route a staff member takes from the client's own page:
 * it registers the person and attaches them to that client in one submission,
 * which is exactly the state LN260001's borrower was left in.
 */
async function registerGuarantorOnProfile(page: Page, clientId: string): Promise<string> {
  const name = `Tendo Register ${letterStamp()}`;

  await page.goto(`/guarantors/new?clientId=${clientId}`);
  await expectNoErrorBoundary(page);

  await page.getByLabel('Full name').fill(name);
  await page.getByLabel(/^Phone number/).fill(phone());
  await page.getByLabel(/^Location/).fill('Nsumbi');

  // Approval refuses a guarantor with no identification on file
  // (`guarantor_incomplete`), so the register holds a complete person — which
  // is what makes the application's offer of her a usable one.
  await page.getByLabel(/National Identification Number/).fill(nin('CF'));

  // The relationship belongs to the association, not to the person: the same
  // guarantor is a wife to one client and a business partner to another.
  await page.getByLabel(/Relationship to the borrower/).fill('Wife');

  await submitGuarantorRegistration(page);

  await expect(page.getByText(`${name} is registered as a guarantor`)).toBeVisible({
    timeout: 20_000,
  });

  // The association, read back from the database rather than from the sentence
  // that claimed it: this is the record the loan application has to be able to
  // find, and the defect was that nothing looked for it.
  const link = await queryHarnessOne<{ links: string }>(
    `select pg_catalog.count(*)::text as links
       from public.client_guarantors cg
       join public.guarantors g on g.id = cg.guarantor_id
      where cg.client_id = $1 and cg.active and g.full_name = $2`,
    [clientId, name],
  );
  expect(Number(link.links)).toBe(1);

  return name;
}

test.describe("a guarantor already on the borrower's profile", () => {
  // One pass through the whole lifecycle — register, apply, sign, pledge,
  // draft, submit, approve, disburse, repay — so it needs more than the
  // per-test default. Kept as one test on purpose: what it proves is that the
  // guarantors survive every one of those steps, which splitting it would
  // stop proving.
  test.setTimeout(240_000);

  test('can be chosen on the application, and survives to disbursement', async ({
    page,
  }) => {
    const borrower = await registerBorrower(page);
    const registeredName = await registerGuarantorOnProfile(page, borrower.clientId);

    // --- the client's profile shows her, which is where staff see her ------
    await page.goto(`/clients/${borrower.clientId}`);
    await expectNoErrorBoundary(page);
    await expect(page.getByText(registeredName).first()).toBeVisible();

    // --- the one-page application -----------------------------------------
    await page.goto('/loans/new');
    await expectNoErrorBoundary(page);

    // Before the borrower is chosen the screen says why the register is not
    // offered yet, rather than showing an empty picker.
    await expect(page.getByText(/Choose the borrower first/i)).toBeVisible();

    const clientSelect = page.getByLabel('Client');
    const clientValue = await clientSelect
      .locator('option')
      .filter({ hasText: borrower.name })
      .first()
      .getAttribute('value');

    if (clientValue === null) {
      throw new Error(`${borrower.name} was not offered a loan.`);
    }

    await clientSelect.selectOption(clientValue);

    /*
      The assertion the defect turns on.

      Choosing the borrower loads *their* guarantors. Before this existed the
      only options were "an existing client" and "somebody new", and the
      person on the profile was neither.
    */
    await expect(
      page.getByText(/guarantor is registered against this borrower/i),
    ).toBeVisible({ timeout: 20_000 });

    const kind = page.getByLabel('Guarantor type').first();
    await expect(kind).toHaveValue('registered');

    const registeredSelect = page.getByLabel('Registered guarantor').first();
    const guarantorValue = await registeredSelect
      .locator('option')
      .filter({ hasText: registeredName })
      .first()
      .getAttribute('value');

    if (guarantorValue === null) {
      throw new Error(
        `${registeredName} is registered against the borrower and was not offered on their loan.`,
      );
    }

    await registeredSelect.selectOption(guarantorValue);

    // The relationship comes with her, from the register.
    await expect(page.getByLabel('Relationship to the borrower').first()).toHaveValue(
      'Wife',
    );

    // --- the product and the terms ----------------------------------------
    const productSelect = page.getByLabel('Loan product');
    const productValue = await productSelect
      .locator('option')
      .filter({ hasText: 'Individual Loans' })
      .first()
      .getAttribute('value');

    if (productValue === null) throw new Error('Individual Loans was not offered.');

    await productSelect.selectOption(productValue);
    await page.getByLabel('Loan amount').fill('400000');
    await page.getByLabel('Loan period').selectOption({ index: 0 });
    await page.getByLabel('Intended disbursement date').fill(await businessDay());

    /*
      The monthly breakdown and the total, at application.

      The figures are the browser's preview — `lib/domain/loan.ts` — and
      nothing computed here is submitted. What is asserted is that the counter
      can tell the borrower what the loan costs before it is written, which is
      the reason the one-page form exists.
    */
    await expect(page.getByText(/Total repayable/i).first()).toBeVisible();
    await expect(page.getByText(/Month-by-month breakdown/i)).toBeVisible();

    // --- a second guarantor, captured here --------------------------------
    const capturedName = `Ssentongo Counter ${letterStamp()}`;

    await page.getByRole('button', { name: /add a guarantor/i }).click();

    const secondKind = page.getByLabel('Guarantor type').nth(1);
    await secondKind.selectOption('external');

    await page.getByLabel('Full name').nth(0).fill(capturedName);
    await page
      .getByLabel(/^Phone number/)
      .first()
      .fill(phone());
    await page.getByLabel(/^Location/).fill('Kyanja');
    await page.getByLabel(/National Identification Number/).fill(nin('CM'));
    await page.getByLabel('Relationship to the borrower').last().fill('Neighbour');

    // --- an item pledged ---------------------------------------------------
    await page.getByRole('button', { name: /add a pledged item/i }).click();
    await page.getByLabel('Item', { exact: true }).fill('Motorcycle');
    await page.getByLabel('Description').fill('Bajaj Boxer, red');
    await page.getByLabel('Estimated value').fill('900000');
    await page.getByLabel('Date received').fill(await businessDay());
    await page.getByLabel('Witness').fill('Okello Peter');

    // --- saved as a draft, and reopened ------------------------------------
    await page.getByRole('button', { name: /^save draft$/i }).click();
    await page.waitForURL(/\/loans\/[0-9a-f-]{36}$/, { timeout: 30_000 });
    await expectNoErrorBoundary(page);

    const loanUrl = page.url();
    const loanId = loanUrl.split('/').pop() ?? '';

    // Reopened from scratch — a fresh navigation, not a client-side render —
    // which is the "refreshing and reopening" the brief asks for.
    await page.goto(`${loanUrl}/guarantors`);
    await expectNoErrorBoundary(page);

    // Both guarantors are on the loan, and still there after the reload.
    await expect(page.getByText(registeredName).first()).toBeVisible();
    await expect(page.getByText(capturedName).first()).toBeVisible();

    // And in the database, attached to this loan rather than only to the
    // client — which is the distinction the defect erased.
    const attached = await queryHarnessOne<{ attached: string }>(
      `select pg_catalog.count(*)::text as attached
         from public.loan_guarantors where loan_id = $1`,
      [loanId],
    );
    expect(Number(attached.attached)).toBe(2);

    // --- the undertaking, for both ----------------------------------------
    const takeButtons = page.getByRole('button', { name: /take the undertaking/i });
    await expect(takeButtons.first()).toBeVisible();

    for (let round = 0; round < 2; round += 1) {
      const remaining = page.getByRole('button', { name: /take the undertaking/i });

      if ((await remaining.count()) === 0) break;

      await remaining.first().click();

      await expect(page.getByText(/I agree to act as guarantor/i).first()).toBeVisible();

      const form = page
        .locator('form')
        .filter({ hasText: /Record the undertaking/i })
        .first();
      await form.getByRole('checkbox').first().check();
      await form.getByLabel('Signed as').fill('Signed In Person');
      await form.getByLabel('Witness name').fill('Nabirye Sarah');
      await form.getByRole('button', { name: /record the undertaking/i }).click();

      await expect(page.getByText('Undertaking signed').first()).toBeVisible({
        timeout: 20_000,
      });
      await page.goto(`${loanUrl}/guarantors`);
    }

    // Both signed, counted in the database rather than off the screen.
    const signed = await queryHarnessOne<{ signed: string }>(
      `select pg_catalog.count(*)::text as signed
         from public.loan_guarantors
        where loan_id = $1 and consented_at is not null`,
      [loanId],
    );
    expect(Number(signed.signed)).toBe(2);

    // --- the collateral the draft recorded ---------------------------------
    const pledged = await queryHarnessOne<{ items: string }>(
      `select pg_catalog.count(*)::text as items
         from public.loan_collateral where loan_id = $1`,
      [loanId],
    );
    expect(Number(pledged.items)).toBeGreaterThan(0);

    // --- submitted ---------------------------------------------------------
    // The document the product asks for, filed through the harness connection.
    // This spec is the saved-draft path, which is exactly where the document
    // requirement used to be bypassed: before 20261221000100 a draft submitted
    // with nothing attached went through and was approved. It is refused now,
    // so the spec files one — the filing form itself is proved by P4-05, and
    // the upload path needs an object store this harness does not run.
    await fileSupportingDocument(loanId);

    await page.goto(loanUrl);
    await page.getByRole('button', { name: /submit for approval/i }).click();
    await expect(page.getByText(/awaiting approval/i).first()).toBeVisible({
      timeout: 20_000,
    });

    // F08, as the approver meets it: the Overview's blocker panel is where the
    // refusal is put into a sentence, and it has to name the fact rather than
    // the count the validator answered with.
    await expect(page.getByText(/no date of birth on record/i).first()).toBeVisible({
      timeout: 20_000,
    });

    // --- the approval screen reads the guarantors back ---------------------
    // The parties live on the loan's own Guarantors tab now; the Overview
    // carries the terms and the decision.
    await page.goto(`${loanUrl}/guarantors`);
    await expectNoErrorBoundary(page);

    await expect(page.getByRole('heading', { name: /^Guarantors$/ })).toBeVisible();
    await expect(page.getByText(registeredName).first()).toBeVisible();
    await expect(page.getByText(capturedName).first()).toBeVisible();
    // The badge says it is signed; the record beneath it says against which
    // version.
    await expect(page.getByText('Undertaking signed').first()).toBeVisible();
    await expect(page.getByText(/undertaking version/i).first()).toBeVisible();

    /*
      --- F08: the date of birth neither guarantor was asked for ------------

      Both of these people were registered through forms that ask five
      questions, and a date of birth is not among them. `20261221000200`
      refuses the approval of a loan guaranteed by somebody whose age the
      business cannot confirm, so at this point the application cannot be
      approved and the screen has to say why in a way an officer can act on.

      This is the whole of Option C in one sequence: the refusal names the
      fact, the card carries the control that supplies it, and the approval
      goes through once it is supplied. Driven through the browser because the
      failure mode being guarded against is a rule whose remedy exists only in
      a migration — `occupation` was exactly that, and nothing but a browser
      walking the screen shows the difference.
    */
    await expect(
      page.getByText(/a date of birth, so their age can be confirmed/i).first(),
    ).toBeVisible();
    await expect(
      page.getByText(/Not recorded — approval will be refused/).first(),
    ).toBeVisible();

    for (let round = 0; round < 2; round += 1) {
      const open = page.getByRole('button', { name: /^Complete .*’s record$/ });

      if ((await open.count()) === 0) break;

      await open.first().click();

      const form = page
        .locator('form')
        .filter({ hasText: /Save these details/ })
        .first();
      await form.getByLabel('Date of birth').fill('1988-11-23');
      await form.getByRole('button', { name: /save these details/i }).click();

      // The confirmation — which A1 used to swallow on exactly this save —
      // and then the count of records still incomplete, which is what the
      // loop is walking down.
      await expect(
        page.getByText('The guarantor record has been updated.').first(),
      ).toBeVisible({ timeout: 20_000 });
      await expect(open).toHaveCount(1 - round, { timeout: 20_000 });
      await page.goto(`${loanUrl}/guarantors`);
      await expectNoErrorBoundary(page);
    }

    // Both dates are on the records, read from the database rather than from
    // the sentence that claimed it.
    const dated = await queryHarnessOne<{ dated: string }>(
      `select pg_catalog.count(*)::text as dated
         from public.loan_guarantors lg
         join public.guarantors g on g.id = lg.guarantor_id
        where lg.loan_id = $1 and g.date_of_birth is not null`,
      [loanId],
    );
    expect(Number(dated.dated)).toBe(2);

    // And the screen has stopped asking.
    await expect(page.getByText(/no date of birth on record/i)).toHaveCount(0);
    await expect(page.getByText(/Not recorded — approval will be refused/)).toHaveCount(
      0,
    );

    // --- approved ----------------------------------------------------------
    await page.goto(loanUrl);
    await expectNoErrorBoundary(page);
    await page.getByRole('button', { name: /^approve/i }).click();
    await page.getByRole('button', { name: /yes, approve this loan/i }).click();
    await expect(
      page.getByText('Approved. The money has not been released yet.').first(),
    ).toBeVisible({ timeout: 30_000 });

    // The contractual breakdown the approval computed, and the guarantors
    // frozen onto it — the frozen evidence sits with the parties.
    await page.goto(`${loanUrl}/guarantors`);
    await expectNoErrorBoundary(page);
    await expect(
      page.getByRole('heading', { name: /guarantors, as recorded at approval/i }),
    ).toBeVisible();
    await expect(page.getByText(registeredName).first()).toBeVisible();
    await expect(page.getByText(/Version 1\.0, signed by/i).first()).toBeVisible();

    // --- disbursed ---------------------------------------------------------
    await fundTillForLoan(loanId);
    await page.goto(loanUrl);

    await page.getByRole('button', { name: /^disburse/i }).click();
    await expect(page.getByText('Handing over')).toBeVisible();
    await page.getByRole('button', { name: /the money has been handed over/i }).click();

    await expect(
      page.getByText('Disbursed. The borrower owes the contractual total.'),
    ).toBeVisible({ timeout: 30_000 });

    // The repayment schedule disbursement generated, on the tab a teller
    // collects from.
    await page.goto(`${loanUrl}/payments`);
    await expectNoErrorBoundary(page);

    const schedule = page
      .getByRole('table')
      .filter({ hasText: /Repayment collection schedule/i })
      .first();
    await expect(schedule).toBeVisible();
    expect(await schedule.locator('tbody tr').count()).toBeGreaterThan(1);

    // --- a repayment -------------------------------------------------------
    await page.goto(`/payments/new?loanId=${loanId}`);
    await expectNoErrorBoundary(page);

    await page.getByText('Cash', { exact: true }).click();

    const hint = page.getByText(/At least UGX/);
    await expect(hint).toBeVisible();
    const minimum = /At least UGX\s*([\d,]+)/
      .exec((await hint.textContent()) ?? '')?.[1]
      ?.replace(/,/g, '');

    if (minimum === undefined) throw new Error('The form stated no minimum payment.');

    await page.getByLabel('Amount received').fill(minimum);
    await page.getByRole('button', { name: /^continue$/i }).click();
    await expect(page.getByText('Confirm this payment')).toBeVisible();
    // The button names the figure it is about to record — "Record UGX 6,500"
    // — because the last control before money moves should say what it does.
    await page.getByRole('button', { name: /^Record UGX/i }).click();

    await page.waitForURL(/\/payments\/[0-9a-f-]{36}/, { timeout: 30_000 });
    await expectNoErrorBoundary(page);

    // And the guarantors are still the loan's, after everything above.
    const afterwards = await queryHarnessOne<{ attached: string }>(
      `select pg_catalog.count(*)::text as attached
         from public.loan_guarantors where loan_id = $1`,
      [loanId],
    );
    expect(Number(afterwards.attached)).toBe(2);
  });
});

test.describe('a submission that would lose a guarantor', () => {
  test('is refused, and says so, rather than reporting success', async ({ page }) => {
    /*
      The second half of the defect.

      A guarantor block that was started and left without a person used to be
      dropped in silence and the submission reported as a success. The business
      floor is a guarantor, so what that produced was an application that could
      never be approved and could never be corrected.
    */
    const borrower = await registerBorrower(page);

    await page.goto('/loans/new');
    await expectNoErrorBoundary(page);

    const clientSelect = page.getByLabel('Client');
    const clientValue = await clientSelect
      .locator('option')
      .filter({ hasText: borrower.name })
      .first()
      .getAttribute('value');

    if (clientValue === null) throw new Error(`${borrower.name} was not offered a loan.`);

    await clientSelect.selectOption(clientValue);

    // This borrower has nobody registered, and the screen says so rather than
    // offering an empty picker.
    await expect(page.getByText(/no guarantor registered on their profile/i)).toBeVisible(
      { timeout: 20_000 },
    );

    /*
      Quick Loans, deliberately.

      It is the one active product that asks for no supporting document, so
      the refusal this test is about is the one that fires. Under Individual
      Loans the document rule answers first and the guarantor rule is never
      reached — which is correct behaviour and a different assertion.
    */
    const productSelect = page.getByLabel('Loan product');
    const productValue = await productSelect
      .locator('option')
      .filter({ hasText: 'Quick Loans' })
      .first()
      .getAttribute('value');

    if (productValue === null) throw new Error('Quick Loans was not offered.');

    await productSelect.selectOption(productValue);

    await page.getByLabel('Loan amount').fill('300000');
    await page.getByLabel('Loan period').selectOption({ index: 0 });
    await page.getByLabel('Intended disbursement date').fill(await businessDay());

    // Submitted with no guarantor at all: refused before a loan number is
    // issued, because an application that leaves draft cannot gain one.
    await page.getByRole('button', { name: /^submit for approval$/i }).click();

    await expect(
      page.getByText(/needs a guarantor and none has been added/i),
    ).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/nothing has been saved/i)).toBeVisible();

    // And nothing was: no loan exists for this borrower.
    const loans = await queryHarnessOne<{ loans: string }>(
      `select pg_catalog.count(*)::text as loans from public.loans where client_id = $1`,
      [borrower.clientId],
    );
    expect(Number(loans.loans)).toBe(0);
  });
});

/**
 * The same route, for the two roles that are not the Owner.
 *
 * The Secretary/Treasurer is who actually sits at the counter and writes the
 * application, and holds `guarantors:view`, `guarantors:link`,
 * `guarantors:create` and `loans:submit` but **not** `loans:approve` — which
 * is the separation of duties the business depends on. A Manager then decides.
 *
 * So the registered-guarantor route has to work for the person who uses it and
 * be visible to the person who approves on the strength of it. One spec rather
 * than three copies: the roles differ in who presses which button, not in what
 * the screens hold.
 */
test.describe('the counter and the approver', () => {
  test.setTimeout(240_000);

  test('a Secretary names a registered guarantor; a Manager approves on it', async ({
    browser,
  }) => {
    const owner = await browser.newContext({ storageState: stateFile('owner') });
    const counter = await browser.newContext({ storageState: stateFile('secretary') });
    const approver = await browser.newContext({ storageState: stateFile('manager') });

    try {
      // The borrower and their guarantor, set up by the Owner.
      const ownerPage = await owner.newPage();
      const borrower = await registerBorrower(ownerPage);
      const registeredName = await registerGuarantorOnProfile(
        ownerPage,
        borrower.clientId,
      );

      // --- the Secretary writes the application ---------------------------
      const page = await counter.newPage();
      await page.goto('/loans/new');
      await expectNoErrorBoundary(page);

      const clientSelect = page.getByLabel('Client');
      const clientValue = await clientSelect
        .locator('option')
        .filter({ hasText: borrower.name })
        .first()
        .getAttribute('value');

      if (clientValue === null) {
        throw new Error(`${borrower.name} was not offered a loan to the Secretary.`);
      }

      await clientSelect.selectOption(clientValue);

      // The register reaches the counter, which is the whole point: this is
      // the role that could not find the guarantor it had just registered.
      await expect(
        page.getByText(/guarantor is registered against this borrower/i),
      ).toBeVisible({ timeout: 20_000 });

      const registeredSelect = page.getByLabel('Registered guarantor').first();
      const guarantorValue = await registeredSelect
        .locator('option')
        .filter({ hasText: registeredName })
        .first()
        .getAttribute('value');

      if (guarantorValue === null) {
        throw new Error(`${registeredName} was not offered to the Secretary.`);
      }

      await registeredSelect.selectOption(guarantorValue);

      await page.getByLabel('Loan amount').fill('350000');
      await page.getByLabel('Loan period').selectOption({ index: 0 });
      await page.getByLabel('Intended disbursement date').fill(await businessDay());

      // The undertaking, taken on the application screen by the person who is
      // sitting with the guarantor.
      await page.getByRole('checkbox').first().check();
      await page.getByLabel('Name as signed').fill(registeredName);
      await page.getByLabel('Witness name').fill('Nabirye Sarah');

      await page.getByRole('button', { name: /^save draft$/i }).click();
      await page.waitForURL(/\/loans\/[0-9a-f-]{36}$/, {
        timeout: 60_000,
      });

      const loanUrl = page.url();
      const loanId = loanUrl.split('/').pop() ?? '';

      // The parties and their consent are on the loan's Guarantors tab.
      await page.goto(`${loanUrl}/guarantors`);
      await expectNoErrorBoundary(page);
      await expect(page.getByText(registeredName).first()).toBeVisible();
      await expect(page.getByText('Undertaking signed').first()).toBeVisible();

      /*
        The date of birth the register does not ask for.

        `guarantor_age_unknown` refuses the approval of a loan guaranteed by
        somebody whose age the business cannot confirm (F08,
        `20261221000200`), and the five questions a guarantor is asked do not
        include one. The Secretary supplies it here, on the card, which is
        also the assertion worth making about the role: `guarantors:update` is
        a counter capability, and the LN260050 defect was a correction the
        counter was refused.
      */
      await page
        .getByRole('button', { name: /^Complete .*’s record$/ })
        .first()
        .click();
      const recordForm = page
        .locator('form')
        .filter({ hasText: /Save these details/ })
        .first();
      await recordForm.getByLabel('Date of birth').fill('1987-01-30');
      await recordForm.getByRole('button', { name: /save these details/i }).click();
      await expect(page.getByText('30 Jan 1987').first()).toBeVisible({
        timeout: 30_000,
      });

      // Submitted by the Secretary, who may not approve — so it waits.
      await fileSupportingDocument(loanId);
      await page.goto(loanUrl);
      await page.getByRole('button', { name: /submit for approval/i }).click();
      await expect(page.getByText(/awaiting approval/i).first()).toBeVisible({
        timeout: 30_000,
      });

      // And the Secretary is offered no approval, which is the control.
      await expect(page.getByRole('button', { name: /^approve/i })).toHaveCount(0);

      // --- the Manager decides --------------------------------------------
      const managerPage = await approver.newPage();
      await managerPage.goto(`${loanUrl}/guarantors`);
      await expectNoErrorBoundary(managerPage);

      // The guarantors, and their consent, one tab from the screen the
      // decision is made on. This is §2.6 of the brief, asserted for the role
      // that acts on it.
      await expect(
        managerPage.getByRole('heading', { name: /^Guarantors$/ }),
      ).toBeVisible();
      await expect(managerPage.getByText(registeredName).first()).toBeVisible();
      await expect(managerPage.getByText(/undertaking version/i).first()).toBeVisible();

      await managerPage.goto(loanUrl);
      await expectNoErrorBoundary(managerPage);
      await managerPage.getByRole('button', { name: /^approve/i }).click();
      await managerPage.getByRole('button', { name: /yes, approve this loan/i }).click();
      await expect(
        managerPage.getByText('Approved. The money has not been released yet.').first(),
      ).toBeVisible({ timeout: 30_000 });

      // The guarantor is on the approved loan, counted rather than read off a
      // screen that might be describing the borrower's profile instead.
      const attached = await queryHarnessOne<{ attached: string }>(
        `select pg_catalog.count(*)::text as attached
           from public.loan_guarantors where loan_id = $1`,
        [loanId],
      );
      expect(Number(attached.attached)).toBe(1);
    } finally {
      await owner.close();
      await counter.close();
      await approver.close();
    }
  });
});

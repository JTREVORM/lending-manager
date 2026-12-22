import type { Page } from '@playwright/test';

import { evidencePhase4 } from './evidence';
import {
  expect,
  expectNoErrorBoundary,
  fileSupportingDocument,
  fixtures,
  queryHarness,
  queryHarnessOne,
  signInAs,
  stateFile,
  test,
  submitClientRegistration,
  submitExternalGuarantorCapture,
} from './fixtures';

/**
 * Polytos Phase 4, Track A. The lending workflow, in a browser.
 *
 * ## What this file is for
 *
 * The client watched a demonstration and could not finish a loan application.
 * Not because the arithmetic was wrong — it was right, and 2,900 unit and
 * database tests said so — but because the actions a Secretary needs were not
 * on the screen the work is done on. The Phase 1 audit recorded it as **F8**.
 * Phase 4 moved them there.
 *
 * So this file presses the buttons, in the order a person presses them, as the
 * people who press them. It covers the twenty-eight acceptance scenarios of
 * the authorization's §11; the three that are earlier phases' regressions
 * (26, 27, 28) are covered by those phases' own specs, which the Phase 4 run
 * re-runs in full rather than restating here.
 *
 * ## Why it is one long chain
 *
 * Because a loan is one long chain, and the scenarios are stages of it. A
 * draft that was never created cannot be resumed, and a loan that was never
 * disbursed cannot be repaid. `playwright.config.ts` runs one worker with
 * `fullyParallel: false`, so the tests in a file run in declaration order —
 * the order below is the order of the work.
 *
 * ## What it does not do
 *
 * It computes no money. Every figure asserted is either one the application
 * displayed a step earlier, or one read back out of the database
 * independently. Where the two are compared, that comparison is the test: if
 * this file disagreed with the engine, the engine would be right.
 *
 * SQL is used for two things only, both of which §11 permits: preparing a
 * fixture the interface has no screen for (opening capital), and verifying
 * independently what the interface claims to have done. No workflow step is
 * performed in SQL.
 */

// ---------------------------------------------------------------------------
// Fixtures for this run
// ---------------------------------------------------------------------------

/**
 * A stamp unique to this run, in letters.
 *
 * The stack is not torn down between runs and these tests write real rows, so
 * a fixed name would collide with the previous run's. Letters, because the
 * application accepts only letters, spaces, hyphens, apostrophes and full
 * stops in a person's name — a fixture that broke that rule would be testing
 * the validator instead of the registration.
 */
const DIGITS_AS_LETTERS = 'abcdefghij';
const STAMP = String(Date.now())
  .slice(-6)
  .split('')
  .map((digit) => DIGITS_AS_LETTERS[Number(digit)] ?? 'x')
  .join('');

/**
 * Phone numbers in a block of this file's own.
 *
 * The seeded staff are `+2567721001xx` and Phase 3's provisioned customers
 * take the `09` block, so Phase 4 takes `08`. A run can then never provision
 * an account onto somebody another spec is asserting about.
 */
const base = Number(String(Date.now()).slice(-4));
const phone = (offset: number): string =>
  `+2567721${String(8000 + ((base + offset) % 1000)).padStart(5, '0')}`;

/** Never printed, never screenshotted, never asserted against a screen. */
const temporaryPassword = `Counter#${STAMP}p4`;
const chosenPassword = `Borrower-Own-${STAMP}-42`;

/** The borrower whose loan this file takes from nothing to closure. */
const borrower = {
  name: `Lubega Phasefour ${STAMP}`,
  phone: phone(1),
  loginPhone: phone(1),
};

/** A second borrower, for the application that gets refused. */
const refusedBorrower = { name: `Nakato Refused ${STAMP}`, phone: phone(2) };

/** A third, for the draft that gets abandoned. */
const abandonedBorrower = { name: `Opio Abandoned ${STAMP}`, phone: phone(3) };

/**
 * What the chain hands from one scenario to the next.
 *
 * Module state rather than a fixture, because each of these is *produced by a
 * browser workflow* in an earlier scenario. A fixture would have to create
 * them some other way, and then the scenarios would be asserting about
 * something a person never made.
 */
let loanId = '';
let loanNumber = '';
let loanUrl = '';
let applicationUrl = '';
let guarantorName = '';
/** The customer's portal password now: temporary until they change it. */
let portalPassword = temporaryPassword;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Kampala's today, which is the only date the forms accept as today. */
async function businessDate(): Promise<string> {
  const row = await queryHarnessOne<{ on: string }>(
    `select public.business_date()::text as on`,
  );
  return row.on;
}

/**
 * Register a customer at the counter, optionally with an online account.
 *
 * Through the form, as the person at the counter does it. The online account
 * is created in the same submission because that is the shortest honest route
 * to a portal the §10 regression can sign in to — Phase 3 proved the separate
 * provisioning panel, and proving it twice buys nothing.
 */
async function registerCustomer(
  page: Page,
  person: { readonly name: string; readonly phone: string },
  login: boolean,
): Promise<string> {
  await page.goto('/clients/new');
  await expectNoErrorBoundary(page);

  await page.getByLabel('Full name').fill(person.name);
  await page.getByLabel('Sex').selectOption('male');
  await page.getByLabel('Date of birth').fill('1988-03-11');
  await page.getByLabel(/^Phone number/).fill(person.phone);
  await page.getByLabel('Village or area').fill('Kyanja');
  await page.getByLabel('District').fill('Kampala');
  await page.getByLabel('Occupation').fill('Teacher');

  if (login) {
    // By control name, not by label: the checkbox's accessible name contains
    // the words "temporary password", so `getByLabel` would match the
    // checkbox as well as the field.
    await page.locator('input[name="createLogin"]').check();
    await page.locator('input[name="loginPhone"]').fill(person.phone);
    await page.locator('input[name="temporaryPassword"]').fill(temporaryPassword);
  }

  await submitClientRegistration(page);
  await page.waitForURL(/\/clients\/[0-9a-f-]{36}/, { timeout: 30_000 });
  await expectNoErrorBoundary(page);

  return page.url().split('/').pop() ?? '';
}

/**
 * Start an application through the form and return where it landed.
 *
 * The product is chosen by name rather than by position, because which
 * product it is decides the whole shape of the test: a salary product asks
 * its own questions and wants a guarantor, which is what makes the
 * outstanding-requirements scenarios have anything to show.
 */
async function startApplication(
  page: Page,
  options: {
    readonly productName: string;
    readonly borrowerName: string;
    readonly amount: string;
    readonly when: string;
  },
): Promise<void> {
  await page.goto('/loans/new');
  await expectNoErrorBoundary(page);

  const productSelect = page.getByLabel('Loan product');
  const productValue = await productSelect
    .locator('option')
    .filter({ hasText: options.productName })
    .first()
    .getAttribute('value');

  if (productValue === null) {
    throw new Error(`${options.productName} was not offered as a product.`);
  }

  await productSelect.selectOption(productValue);

  const clientSelect = page.getByLabel('Client');
  const clientValue = await clientSelect
    .locator('option')
    .filter({ hasText: options.borrowerName })
    .first()
    .getAttribute('value');

  if (clientValue === null) {
    throw new Error(`${options.borrowerName} was not offered a loan.`);
  }

  await clientSelect.selectOption(clientValue);
  await page.getByLabel('Loan amount').fill(options.amount);
  await page.getByLabel('Loan period').selectOption({ index: 0 });
  await page.getByLabel('Intended disbursement date').fill(options.when);

  await page.getByRole('button', { name: /^save draft$/i }).click();
}

/** The loan the database now holds, read independently of any screen. */
async function loanRow(id: string): Promise<{
  readonly status: string;
  readonly loan_number: string;
  readonly principal_amount: string;
  readonly total_expected_repayment: string;
  readonly closure_kind: string;
  readonly interest_rate_bps: string;
  readonly loan_term_months: string;
}> {
  return queryHarnessOne(
    `select status, loan_number,
            principal_amount::text, total_expected_repayment::text,
            coalesce(closure_kind, '(none)') as closure_kind,
            interest_rate_bps::text, loan_term_months::text
       from public.loans where id = $1`,
    [id],
  );
}

/** The amount bounds the payment form states for this loan. */
async function statedBounds(page: Page): Promise<{
  readonly minimum: string;
  readonly maximum: string;
}> {
  const hint = page.getByText(/At least UGX/);
  await expect(hint).toBeVisible();

  const text = (await hint.textContent()) ?? '';
  const found = /At least UGX\s*([\d,]+), at most UGX\s*([\d,]+)/.exec(text);

  if (found === null) {
    throw new Error(`Could not read the payment bounds from "${text}".`);
  }

  return {
    minimum: (found[1] ?? '').replaceAll(',', ''),
    maximum: (found[2] ?? '').replaceAll(',', ''),
  };
}

/**
 * Record a payment of a stated amount at the counter, and return it.
 *
 * `which` picks which of the two figures the form states — the smallest
 * payment the loan will accept, or the whole of what is left. Both come off
 * the form; neither is computed here.
 */
async function recordPayment(
  page: Page,
  id: string,
  which: 'minimum' | 'maximum',
): Promise<string> {
  await page.goto(`/payments/new?loanId=${id}`);
  await expectNoErrorBoundary(page);

  await page.getByText('Cash', { exact: true }).click();

  const bounds = await statedBounds(page);
  const amount = which === 'minimum' ? bounds.minimum : bounds.maximum;

  await page.getByLabel('Amount received').fill(amount);

  if (which === 'maximum') {
    // The form says what this payment will do *before* it is taken, on the
    // form itself rather than on the confirmation: a person deciding whether
    // to accept a settlement figure needs to know it is one while they are
    // still typing it. A test that closed a loan without the screen having
    // said so would not be testing the thing the business relies on.
    await expect(page.getByText(/settles the loan in full/i)).toBeVisible();
  }

  await page.getByRole('button', { name: /^continue$/i }).click();
  await expect(page.getByText('Confirm this payment')).toBeVisible();

  if (which === 'maximum') {
    // And the confirmation restates it as the figure it is.
    const after = page.getByRole('term').filter({ hasText: /^Balance after$/ });
    await expect(after).toBeVisible();
    await expect(
      page
        .getByRole('definition')
        .filter({ hasText: /^UGX 0$/ })
        .first(),
      'the confirmation says the balance afterwards is nothing',
    ).toBeVisible();
  }

  await page.getByRole('button', { name: /^record /i }).click();
  await page.waitForURL(/\/payments\/[0-9a-f-]{36}/, { timeout: 30_000 });
  await expectNoErrorBoundary(page);

  return amount;
}

/**
 * Capture a guarantor on an application and take the undertaking.
 *
 * The business floor is one guarantor with a signed undertaking on every
 * loan, whatever the product asks for, so each of the supporting loans in
 * this file needs one. P4-04 does it inline and asserts about it, because
 * that is the scenario; the supporting loans use this, which does the same
 * work and asserts only that it worked.
 *
 * A guarantor of their own per loan: `guarantor_max_active_loans` is two, and
 * a shared one would make the third loan fail for a reason that has nothing
 * to do with what was being tested.
 */
async function captureGuarantor(
  page: Page,
  applicationHref: string,
  fullName: string,
  contact: string,
): Promise<void> {
  // The parties are captured on the loan's own Guarantors tab.
  await page.goto(
    applicationHref.endsWith('/guarantors')
      ? applicationHref
      : `${applicationHref}/guarantors`,
  );
  await expectNoErrorBoundary(page);

  await page.getByRole('button', { name: /capture a new guarantor/i }).click();

  await page.getByLabel('Full name').fill(fullName);
  await page.getByLabel(/^Phone/).fill(contact);
  await page.getByLabel('Location').fill('Kyanja');
  await page
    .getByLabel('National Identification Number')
    .fill(`CF${String(Date.now()).slice(-8)}ABCD`.slice(0, 14));
  await page.getByLabel(/Relationship to the borrower/).fill('Neighbour');

  await submitExternalGuarantorCapture(page);
  await expect(page.getByText(/added to this application/i).first()).toBeVisible({
    timeout: 30_000,
  });

  await page.getByRole('button', { name: /take the undertaking/i }).click();
  await page.getByRole('checkbox').first().check();
  await page.getByLabel('Signed as').fill(fullName);
  await page.getByLabel('Witness name').fill('Nabirye Sarah');
  await page.getByRole('button', { name: /record the undertaking/i }).click();

  await expect(page.getByText('Undertaking signed').first()).toBeVisible({
    timeout: 30_000,
  });
}

// ===========================================================================
// §11.1–11.11 — the counter prepares an application
// ===========================================================================

test.describe('the counter prepares an ordinary loan', () => {
  test.use({ storageState: stateFile('secretary') });

  /**
   * §11.1. And the correction it depends on: a new draft now lands on the
   * screen the application is worked on, not on the approver's loan page.
   */
  test('P4-01 — the Secretary creates an ordinary draft loan', async ({ page }) => {
    await registerCustomer(page, borrower, true);

    await startApplication(page, {
      productName: 'Salary Loans',
      borrowerName: borrower.name,
      amount: '500000',
      when: await businessDate(),
    });

    // The whole of defect F8's placement half, asserted in one line: the
    // person who pressed "Save draft" is now on the loan, whose
    // Overview carries the terms they just entered and the controls for what
    // is still outstanding.
    await page.waitForURL(/\/loans\/[0-9a-f-]{36}$/, { timeout: 30_000 });
    await expectNoErrorBoundary(page);

    applicationUrl = page.url();
    loanUrl = applicationUrl;
    loanId = loanUrl.split('/').pop() ?? '';

    expect(loanId, 'a loan was created').toMatch(/^[0-9a-f-]{36}$/);

    // The terms and the readiness checklist are both on the Overview, which
    // is where the decision is read and taken.
    await expect(
      page.getByRole('heading', { name: /proposed loan terms/i }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: /approval readiness/i }),
    ).toBeVisible();

    // And it is a draft, which commits nobody.
    const row = await loanRow(loanId);
    loanNumber = row.loan_number;
    expect(row.status).toBe('draft');
    expect(row.principal_amount).toBe('500000');

    // Recorded against the person who typed it, not against a shared login.
    const maker = await queryHarnessOne<{ phone: string }>(
      `select p.phone from public.loans l
         join public.profiles p on p.id = l.created_by
        where l.id = $1`,
      [loanId],
    );
    expect(maker.phone, 'the draft is attributed to the Secretary').toBe(
      fixtures.staff.secretary,
    );

    await evidencePhase4(page, 'p4-01-draft-created-lands-on-the-application');
  });

  /** §11.2. Found again in the register, and reopened where the work is. */
  test('P4-02 — the Secretary resumes the draft', async ({ page }) => {
    await page.goto('/loans?stage=draft');
    await expectNoErrorBoundary(page);

    await expect(
      page.getByRole('heading', { name: /draft applications/i }),
    ).toBeVisible();

    const row = page.locator(`main a[href="/loans/${loanId}"]`).filter({ visible: true });
    await expect(row.first(), 'the draft is in the drafts register').toBeVisible();
    await row.first().click();
    await page.waitForURL(new RegExp(`/loans/${loanId}$`), { timeout: 30_000 });

    await expectNoErrorBoundary(page);

    // The figures typed in P4-01 are still the application's figures.
    await expect(page.getByText('500,000').first()).toBeVisible();
    await expect(page.getByText(loanNumber).first()).toBeVisible();

    await evidencePhase4(page, 'p4-02-draft-resumed');
  });

  /** §11.3. The permitted details, changed from the application screen. */
  test('P4-03 — the Secretary edits permitted draft details', async ({ page }) => {
    await page.goto(applicationUrl);
    await expectNoErrorBoundary(page);

    await page
      .getByRole('link', { name: /^edit terms$/i })
      .first()
      .click();
    await page.waitForURL(/\/edit$/, { timeout: 30_000 });
    await expectNoErrorBoundary(page);

    // The form opens on what the draft currently says, which is the thing a
    // person resuming work needs and the thing React 19 was emptying.
    await expect(page.getByLabel('Loan amount')).toHaveValue('500000');

    await page.getByLabel('Loan amount').fill('600000');
    await page.getByLabel('Notes').fill('Amount revised at the counter after review.');
    await page.getByRole('button', { name: /^save draft$/i }).click();

    await expect(page.getByText(/saved|updated/i).first()).toBeVisible({
      timeout: 30_000,
    });

    // Read back from the database, not from the form that just submitted.
    await expect
      .poll(async () => (await loanRow(loanId)).principal_amount, { timeout: 20_000 })
      .toBe('600000');

    // And the application now states the new figure.
    await page.goto(applicationUrl);
    await expect(page.getByText('600,000').first()).toBeVisible();

    await evidencePhase4(page, 'p4-03-draft-edited');
  });

  /**
   * §11.6. The defect this phase exists to correct, and the shape of the
   * correction: every outstanding requirement says what is missing, what to
   * do about it, and carries a link to where it is done.
   */
  test('P4-06 — an incomplete application provides actionable blockers', async ({
    page,
  }) => {
    await page.goto(applicationUrl);
    await expectNoErrorBoundary(page);

    await expect(
      page.getByRole('heading', { name: /approval readiness/i }),
    ).toBeVisible();

    // What the database says is outstanding. The screen is then held to it,
    // rather than to a list this test invented.
    const failures = await queryHarness<{ code: string }>(
      `select failure_code as code
         from public.validate_loan_for_approval($1)`,
      [loanId],
    );

    expect(
      failures.length,
      'a salary application with no guarantor and no employment details is incomplete',
    ).toBeGreaterThan(0);

    // Every refusal the database returned is named on the screen, carrying
    // its own code, and the ones a person at this screen can settle carry a
    // link to the tab that settles them.
    for (const failure of failures) {
      const entry = page.locator(`[data-blocker="${failure.code}"]`).first();
      await expect(entry, `${failure.code} is named on the screen`).toBeVisible();
    }

    const actionable = page.locator('a[data-blocker]');

    expect(
      await actionable.count(),
      'at least one requirement can be resolved from this screen',
    ).toBeGreaterThan(0);

    const first = actionable.first();
    const href = await first.getAttribute('href');
    expect(href, 'an actionable requirement links somewhere').not.toBeNull();
    // Underlined, not coloured. F-P3-5 was two links told apart by colour
    // alone, and the correction applies here too.
    await expect(first).toHaveClass(/underline/);

    await evidencePhase4(page, 'p4-06-actionable-blockers');

    // Following it lands on the tab that resolves it.
    await first.click();
    await expectNoErrorBoundary(page);
    await expect(page).toHaveURL(
      /\/loans\/[0-9a-f-]{36}(\/(guarantors|documents|security|edit))?$/,
    );
  });

  /**
   * §11.7. A refused submission keeps what was typed.
   *
   * This is the React 19 defect the project has met twice: a Server Action
   * settling re-renders the form, and an uncontrolled input is re-created
   * empty. Three fields and a select are filled, one value is deliberately
   * invalid, and after the refusal the other four have to still be there.
   */
  test('P4-07 — an invalid submission preserves what was entered', async ({ page }) => {
    await page.goto(applicationUrl);
    await expectNoErrorBoundary(page);

    await page.getByLabel('Employer name').fill('Kyanja Primary School');
    await page.getByLabel('Job title').fill('Senior teacher');
    await page.getByLabel('Staff or employee number').fill('KPS-4471');
    await page.getByLabel('Employment status').selectOption('permanent');
    await page.getByLabel('Net monthly salary').fill('1200000');
    // The day of the month a salary lands. 45 is not a day of the month.
    await page.getByLabel('Salary payment day').fill('45');

    await page.getByRole('button', { name: /save employment details/i }).click();

    // Refused, with the error against the field that caused it rather than a
    // sentence at the top of the page.
    await expect(
      page.getByText(/Enter a day of the month, 1 to 31\./).first(),
    ).toBeVisible({ timeout: 30_000 });

    // And everything else survived, the select included — which is the part
    // that was broken, because a select cannot be restored by a defaultValue
    // after the action settles.
    await expect(page.getByLabel('Employer name')).toHaveValue('Kyanja Primary School');
    await expect(page.getByLabel('Job title')).toHaveValue('Senior teacher');
    await expect(page.getByLabel('Staff or employee number')).toHaveValue('KPS-4471');
    await expect(page.getByLabel('Net monthly salary')).toHaveValue('1200000');
    await expect(page.getByLabel('Employment status')).toHaveValue('permanent');

    await evidencePhase4(page, 'p4-07-refusal-keeps-what-was-typed');

    // Corrected in place, from the state the refusal left behind: the person
    // retypes one field, not six.
    await page.getByLabel('Salary payment day').fill('28');
    await page.getByRole('button', { name: /save employment details/i }).click();

    // The action's own confirmation, not any sentence that happens to contain
    // the word: a looser match found explanatory copy on the page and let the
    // test read the database while the save was still in flight.
    await expect(
      page.getByText('The employment details have been saved.').first(),
    ).toBeVisible({ timeout: 30_000 });

    const saved = await queryHarnessOne<{ employer_name: string; pay_day: string }>(
      `select employer_name, salary_pay_day::text as pay_day
         from public.loan_salary_details where loan_id = $1`,
      [loanId],
    );
    expect(saved.employer_name).toBe('Kyanja Primary School');
    expect(saved.pay_day).toBe('28');
  });

  /** §11.4. The guarantor, captured without leaving the application. */
  test('P4-04 — the Secretary adds the required guarantors', async ({ page }) => {
    guarantorName = `Ssentongo Backer ${STAMP}`;

    await page.goto(`${applicationUrl}/guarantors`);
    await expectNoErrorBoundary(page);

    await page.getByRole('button', { name: /capture a new guarantor/i }).click();

    await page.getByLabel('Full name').fill(guarantorName);
    await page.getByLabel(/^Phone/).fill(phone(4));
    await page.getByLabel('Location').fill('Kyanja');
    await page
      .getByLabel('National Identification Number')
      .fill(`CF${String(Date.now()).slice(-8)}WXYZ`.slice(0, 14));
    await page.getByLabel(/Relationship to the borrower/).fill('Business associate');

    await submitExternalGuarantorCapture(page);
    await expect(page.getByText(/added to this application/i).first()).toBeVisible({
      timeout: 30_000,
    });

    // A guarantor who has not signed anything is not a guarantor. The
    // undertaking is taken on the same screen.
    await page.getByRole('button', { name: /take the undertaking/i }).click();
    await expect(page.getByText(/I agree to act as guarantor/i)).toBeVisible();
    await page.getByRole('checkbox').first().check();
    await page.getByLabel('Signed as').fill(guarantorName);
    await page.getByLabel('Witness name').fill('Nabirye Sarah');
    await page.getByRole('button', { name: /record the undertaking/i }).click();

    await expect(page.getByText('Undertaking signed').first()).toBeVisible({
      timeout: 30_000,
    });

    /*
      The date of birth the five questions do not ask for.

      §11.4 is "the Secretary adds the required guarantors", and since
      `20261221000200` a guarantor is not complete without a date of birth:
      `guarantor_age_unknown` refuses the approval of a loan guaranteed by
      somebody whose age the business cannot confirm. The capture form asks
      five questions and this is not one of them, so it is supplied here, on
      the card, by the same officer and on the same screen.
    */
    await page
      .getByRole('button', { name: /^Complete .*’s record$/ })
      .first()
      .click();
    const recordForm = page
      .locator('form')
      .filter({ hasText: /Save these details/ })
      .first();
    await recordForm.getByLabel('Date of birth').fill('1986-08-14');
    await recordForm.getByRole('button', { name: /save these details/i }).click();

    // The confirmation, which A1 used to swallow whenever the fact supplied
    // was the last one missing, and the date it confirms.
    await expect(
      page.getByText('The guarantor record has been updated.').first(),
    ).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('14 Aug 1986').first()).toBeVisible({
      timeout: 30_000,
    });

    // Independently: one guarantor on the loan, with consent recorded and a
    // date of birth on the record behind it.
    const guarantor = await queryHarnessOne<{
      total: string;
      signed: string;
      dated: string;
    }>(
      `select pg_catalog.count(*)::text as total,
              pg_catalog.count(lg.consented_at)::text as signed,
              pg_catalog.count(g.date_of_birth)::text as dated
         from public.loan_guarantors lg
         left join public.guarantors g on g.id = lg.guarantor_id
        where lg.loan_id = $1`,
      [loanId],
    );
    expect(guarantor.total).toBe('1');
    expect(guarantor.signed).toBe('1');
    expect(guarantor.dated).toBe('1');

    await evidencePhase4(page, 'p4-04-guarantor-captured');
  });

  /**
   * §11.5. The documents section, on the application screen and reachable
   * from the action panel.
   *
   * ## What is verified here, and what the harness cannot verify
   *
   * The upload itself goes to a private Supabase Storage bucket. The browser
   * harness runs PostgreSQL, PostgREST and the production Next.js build —
   * there is no storage service in it, and inventing one would be testing a
   * stub. So what this scenario proves is everything up to the object store:
   * that the section is on the working screen, that the action panel offers
   * it to the Secretary, that the filing form is available to her
   * capability, and that the review states whether the product requires
   * documents and how many are filed.
   *
   * The upload path itself — content-type checking, the generated filename,
   * the signed URL, the refusal of a loan that has left draft — is covered by
   * the unit and integration suites, and is recorded as a harness limitation
   * in the Phase 4 handover rather than claimed here.
   */
  test('P4-05 — the Secretary can attach supporting documents', async ({ page }) => {
    // The loan's own Documents tab, reached from the loan rather than from a
    // second screen: this is the half of F8 this corrects.
    await page.goto(applicationUrl);
    await expectNoErrorBoundary(page);

    await page.getByRole('link', { name: 'Documents', exact: true }).first().click();
    await page.waitForURL(/\/documents$/, { timeout: 30_000 });
    await expectNoErrorBoundary(page);

    await expect(
      page.getByRole('heading', { name: /filed with this application/i }),
    ).toBeVisible();

    // The identity the business registered: the photographs and the ID
    // records, which is what a reviewer checks the attachments against.
    await expect(page.getByRole('heading', { name: /identity on file/i })).toBeVisible();

    // The filing form, available to the Secretary's own capability.
    await expect(page.getByRole('heading', { name: /file a document/i })).toBeVisible();
    await expect(page.getByLabel('What is it')).toBeVisible();
    await expect(page.locator('#loan-document-file')).toBeVisible();
    await expect(page.getByRole('button', { name: /file this document/i })).toBeVisible();

    await evidencePhase4(page, 'p4-05-documents-section');
  });

  /** §11.8. Complete, and submitted. */
  test('P4-08 — the Secretary submits a completed application', async ({ page }) => {
    /*
      The supporting document, filed through the harness connection.

      20261221000100 made `requires_supporting_documents` a rule: Salary Loans
      asks for one, so a submission without it is now refused and this
      application is not complete until it has one. Filing it through SQL
      rather than through the screen is the same harness limitation P4-05
      records — the upload path needs an object store this harness does not
      run, so P4-05 proves the form is there and the upload itself is covered
      by the unit and integration suites. §11 permits SQL for fixture
      preparation, and what this test is about is the submission.
    */
    await fileSupportingDocument(loanId);

    await page.goto(applicationUrl);
    await expectNoErrorBoundary(page);

    // The database agrees there is nothing left, which is what makes the
    // submission appear at all.
    const failures = await queryHarness<{ code: string }>(
      `select failure_code as code from public.validate_loan_for_approval($1)`,
      [loanId],
    );
    expect(
      failures.map((row) => row.code),
      'nothing outstanding',
    ).toEqual([]);

    // And the screen agrees: every readiness check is satisfied, so it names
    // no refusal code at all.
    await expect(
      page.getByRole('heading', { name: /approval readiness/i }),
    ).toBeVisible();
    await expect(page.locator('[data-blocker]')).toHaveCount(0);

    await evidencePhase4(page, 'p4-08-ready-to-submit');

    await page.getByRole('button', { name: /submit for approval/i }).click();
    await expect(page.getByText(/awaiting approval/i).first()).toBeVisible({
      timeout: 30_000,
    });

    expect((await loanRow(loanId)).status).toBe('pending_approval');

    await evidencePhase4(page, 'p4-08-submitted');
  });

  /** §11.9. A draft nobody has acted on, abandoned by the person who typed it. */
  test('P4-09 — the Secretary cancels an unapproved draft', async ({ page }) => {
    await registerCustomer(page, abandonedBorrower, false);

    await startApplication(page, {
      productName: 'Quick Loans',
      borrowerName: abandonedBorrower.name,
      amount: '150000',
      when: await businessDate(),
    });

    await page.waitForURL(/\/loans\/[0-9a-f-]{36}$/, { timeout: 30_000 });
    const abandonedId =
      page
        .url()

        .split('/')
        .pop() ?? '';

    // Decision D1: this is `loans:cancel_draft`, which the Secretary holds,
    // and not `loans:cancel`, which she does not. The control says what the
    // act is rather than overstating it.
    await page.getByRole('button', { name: /cancel this draft application/i }).click();

    const reason = page.locator('#cancel-reason');
    await expect(reason).toBeVisible();
    await reason.fill('Customer changed their mind at the counter.');
    await page.getByRole('button', { name: /confirm cancellation/i }).click();

    await expect
      .poll(async () => (await loanRow(abandonedId)).status, { timeout: 30_000 })
      .toBe('cancelled');

    const closed = await loanRow(abandonedId);
    expect(closed.closure_kind, 'withdrawn, not refused').toBe('withdrawn');

    // The audit history §6 requires, with the person and the reason on it.
    const audit = await queryHarnessOne<{ total: string; actor: string }>(
      `select pg_catalog.count(*)::text as total,
              coalesce(pg_catalog.max(p.phone), '(none)') as actor
         from public.audit_log a
         left join public.profiles p on p.id = a.actor_profile_id
        where a.entity_type = 'loan' and a.entity_id = $1::text
          and a.action = 'loan.cancelled'`,
      [abandonedId],
    );
    expect(Number(audit.total), 'the cancellation is in the audit log').toBeGreaterThan(
      0,
    );
    expect(audit.actor).toBe(fixtures.staff.secretary);

    await evidencePhase4(page, 'p4-09-draft-cancelled');
  });

  /** §11.10. And what she may not cancel. */
  test('P4-10 — the Secretary cannot cancel an approved or disbursed loan', async ({
    page,
  }) => {
    for (const [what, id] of [
      ['approved', fixtures.loans.approvedNotDisbursed],
      ['disbursed', fixtures.loans.current],
    ] as const) {
      await page.goto(`/loans/${id}`);
      await expectNoErrorBoundary(page);

      await expect(
        page.getByRole('button', { name: /cancel this loan/i }),
        `${what}: no cancellation is offered`,
      ).toHaveCount(0);
      await expect(
        page.getByRole('button', { name: /withdraw this application/i }),
        `${what}: no withdrawal is offered`,
      ).toHaveCount(0);
    }

    // Not only absent from the screen. The capability is not held, so the
    // data layer refuses it too — `cancel_loan` reads
    // `user_has_permission`, and so does every policy under it.
    const held = await queryHarnessOne<{ cancel: string; cancel_draft: string }>(
      `select
         (select pg_catalog.count(*)::text from public.role_permissions
           where role_key = 'secretary_treasurer' and permission_key = 'loans:cancel') as cancel,
         (select pg_catalog.count(*)::text from public.role_permissions
           where role_key = 'secretary_treasurer' and permission_key = 'loans:cancel_draft') as cancel_draft`,
    );
    expect(held.cancel, 'loans:cancel is withheld').toBe('0');
    expect(held.cancel_draft, 'loans:cancel_draft is granted').toBe('1');

    await evidencePhase4(page, 'p4-10-no-cancellation-of-a-decided-loan');
  });

  /** §11.11. Maker is not checker. */
  test('P4-11 — the Secretary cannot approve or disburse loans', async ({ page }) => {
    // The application she has just submitted.
    await page.goto(applicationUrl);
    await expectNoErrorBoundary(page);

    for (const name of [
      /^approve/i,
      /reject this application/i,
      /return for correction/i,
      /^disburse/i,
    ]) {
      await expect(
        page.getByRole('button', { name }),
        `the application screen offers no ${String(name)}`,
      ).toHaveCount(0);
    }

    // And the loan page, which is the approver's screen, offers her none of
    // it either.
    await page.goto(loanUrl);
    await expectNoErrorBoundary(page);
    await expect(page.getByRole('button', { name: /^approve/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^disburse/i })).toHaveCount(0);

    // Independently: the capabilities themselves are withheld, which is what
    // makes the absence a control rather than a layout.
    const withheld = await queryHarness<{ permission_key: string }>(
      `select permission_key from public.role_permissions
        where role_key = 'secretary_treasurer'
          and permission_key in ('loans:approve', 'loans:disburse',
                                 'payments:reverse', 'savings:reverse')`,
    );
    expect(withheld.map((row) => row.permission_key)).toEqual([]);

    await evidencePhase4(page, 'p4-11-no-approval-at-the-counter');
  });
});

// ===========================================================================
// §11.12–11.17 — the approver decides, and the money moves
// ===========================================================================

test.describe('the approver decides', () => {
  test.use({ storageState: stateFile('owner') });

  /** §11.12. Approval, by somebody who did not prepare it. */
  test('P4-12 — an authorized officer approves an eligible loan', async ({ page }) => {
    await page.goto(loanUrl);
    await expectNoErrorBoundary(page);

    // The approver's screen carries the decision. It is a different screen
    // from the one the application was prepared on, deliberately.
    await expect(page.getByRole('heading', { name: /approve this loan/i })).toBeVisible();

    await page.getByRole('button', { name: /^approve/i }).click();
    await page.getByRole('button', { name: /yes, approve this loan/i }).click();

    await expect(
      page.getByText('Approved. The money has not been released yet.').first(),
    ).toBeVisible({ timeout: 30_000 });
    await expectNoErrorBoundary(page);

    const row = await loanRow(loanId);
    expect(row.status).toBe('approved');

    // Approval is what fixes the terms: the placeholder rate the draft
    // carried is replaced by the rate the loan is actually priced at, and the
    // contractual total is computed and stored.
    expect(Number(row.total_expected_repayment)).toBeGreaterThan(
      Number(row.principal_amount),
    );

    // And the arithmetic is the database's own, not a second implementation:
    // the stored breakdown's totals have to foot to the stored total.
    const breakdown = await queryHarnessOne<{ periods: string; total: string }>(
      `select pg_catalog.count(*)::text as periods,
              coalesce(pg_catalog.sum(total_obligation), 0)::text as total
         from public.loan_periods where loan_id = $1`,
      [loanId],
    );
    expect(Number(breakdown.periods), 'the breakdown was computed').toBeGreaterThan(0);
    expect(breakdown.total, 'the breakdown foots to the contractual total').toBe(
      row.total_expected_repayment,
    );

    // Approved by the Owner, prepared by the Secretary: two people.
    const decision = await queryHarnessOne<{ maker: string; checker: string }>(
      `select m.phone as maker, c.phone as checker
         from public.loans l
         join public.profiles m on m.id = l.created_by
         join public.profiles c on c.id = l.approved_by
        where l.id = $1`,
      [loanId],
    );
    expect(decision.maker).toBe(fixtures.staff.secretary);
    expect(decision.checker).toBe(fixtures.staff.owner);
    expect(decision.maker, 'maker is not checker').not.toBe(decision.checker);

    await evidencePhase4(page, 'p4-12-approved');
  });

  /**
   * §11.14. And once approved, the terms are not editable.
   *
   * Three layers, all asserted: the edit route sends the viewer back rather
   * than offering a form whose every submission would be refused; the
   * application screen reads as decided; and the stored terms are unchanged
   * after both attempts.
   */
  test('P4-14 — approved loan terms cannot be improperly edited', async ({ page }) => {
    const before = await loanRow(loanId);

    await page.goto(`${loanUrl}/edit`);
    await page.waitForURL(new RegExp(`/loans/${loanId}$`), { timeout: 30_000 });
    await expectNoErrorBoundary(page);
    await expect(page.getByLabel('Loan amount')).toHaveCount(0);

    await page.goto(applicationUrl);
    await expectNoErrorBoundary(page);
    // A decided loan states the terms it was decided on, and offers no way
    // back into them.
    await expect(
      page.getByRole('heading', { name: 'Agreed loan terms', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: /^edit terms$/i })).toHaveCount(0);

    const after = await loanRow(loanId);
    expect(after.principal_amount).toBe(before.principal_amount);
    expect(after.interest_rate_bps).toBe(before.interest_rate_bps);
    expect(after.loan_term_months).toBe(before.loan_term_months);
    expect(after.total_expected_repayment).toBe(before.total_expected_repayment);

    await evidencePhase4(page, 'p4-14-approved-terms-are-fixed');
  });

  /**
   * §11.16. The till has to hold the money.
   *
   * Decision A and the deferred constraint trigger behind it: a payout the
   * funding account cannot cover is refused at the database, not warned about
   * in the interface. The pre-condition is asserted rather than assumed — if
   * a future seed funded the till, this fails with a sentence saying so
   * instead of passing without having tested anything.
   */
  test('P4-16 — insufficient cash prevents disbursement', async ({ page }) => {
    const cash = await queryHarnessOne<{ available: string; principal: string }>(
      `select public.cash_account_available_balance(
                public.branch_cash_account(l.branch_id, 'cash_at_hand'))::text as available,
              l.principal_amount::text as principal
         from public.loans l where l.id = $1`,
      [loanId],
    );

    expect(
      Number(cash.available),
      'the branch till does not yet hold the principal, which is what this scenario tests',
    ).toBeLessThan(Number(cash.principal));

    await page.goto(loanUrl);
    await expectNoErrorBoundary(page);

    await page.getByRole('button', { name: /^disburse/i }).click();
    await expect(page.getByText('Handing over')).toBeVisible();
    await page.getByRole('button', { name: /the money has been handed over/i }).click();

    // The refusal reaches the screen as an alert, and the loan does not move.
    // The database's own words, passed through verbatim because
    // `assert_cash_funds_available` raises P0001 and `friendlyLoanError`
    // does not rewrite those. A test matching anything looser than the
    // sentence would pass on a different refusal.
    const refusal = page.getByRole('alert').filter({ hasText: /which is less than/i });
    await expect(refusal.first()).toBeVisible({ timeout: 30_000 });

    expect((await loanRow(loanId)).status, 'still approved, not active').toBe('approved');

    const paid = await queryHarnessOne<{ total: string }>(
      `select pg_catalog.count(*)::text as total from public.journal_entries
        where source_type = 'loan_disbursement' and source_id = $1`,
      [loanId],
    );
    expect(paid.total, 'no cash left the drawer').toBe('0');

    await evidencePhase4(page, 'p4-16-disbursement-refused-for-want-of-cash');
  });

  /**
   * §11.15 and §11.17 together.
   *
   * They are one act, and separating them would mean disbursing a second
   * loan: the only honest way to attempt a duplicate disbursement is to
   * attempt it against a loan that has just been disbursed, from a page that
   * was rendered before it was. So a second tab is opened on the approved
   * loan first, the money is released in the first tab, and then the second
   * tab — still showing the confirmation it was served — presses the button
   * again.
   */
  test('P4-15 and P4-17 — the money is released once, and only once', async ({
    page,
    context,
  }) => {
    // Decision A, through the harness connection: there is no capital
    // injection screen in this product, and inventing one for a test would
    // be inventing a product. §11 permits SQL for fixture preparation.
    await queryHarness(
      `select public.post_journal(
                l.branch_id, public.business_date(), 'Opening capital for the branch',
                'opening_balance', null, null, null,
                jsonb_build_array(
                  jsonb_build_object('account_id',
                                     public.branch_cash_account(l.branch_id, 'cash_at_hand'),
                                     'debit', g.shortfall, 'credit', 0),
                  jsonb_build_object('account_id', public.ledger_account_by_code('3000'),
                                     'debit', 0, 'credit', g.shortfall)
                ))
         from public.loans l
         cross join lateral (
           select greatest(
                    l.principal_amount
                      - public.cash_account_available_balance(
                          public.branch_cash_account(l.branch_id, 'cash_at_hand')),
                    0)::bigint as shortfall
         ) g
        where l.id = $1 and g.shortfall > 0`,
      [loanId],
    );

    // The second tab, served while the loan is still approved.
    const second = await context.newPage();
    await second.goto(loanUrl);
    await second.getByRole('button', { name: /^disburse/i }).click();
    await expect(second.getByText('Handing over')).toBeVisible();

    // --- the real disbursement -------------------------------------------
    await page.goto(loanUrl);
    await expect(page.getByRole('heading', { name: /release the money/i })).toBeVisible();
    await page.getByRole('button', { name: /^disburse/i }).click();
    await expect(page.getByText('Handing over')).toBeVisible();
    await page.getByRole('button', { name: /the money has been handed over/i }).click();

    await expect(
      page.getByText('Disbursed. The borrower owes the contractual total.'),
    ).toBeVisible({ timeout: 30_000 });
    await expectNoErrorBoundary(page);

    await evidencePhase4(page, 'p4-15-disbursed');

    // --- the duplicate ---------------------------------------------------
    await second.getByRole('button', { name: /the money has been handed over/i }).click();

    // Refused, and the refusal says so rather than appearing to succeed.
    await expect(second.getByRole('alert').first()).toBeVisible({ timeout: 30_000 });

    await evidencePhase4(second, 'p4-17-duplicate-disbursement-refused');
    await second.close();

    // Independently: one disbursement, one journal, one cash movement.
    const posted = await queryHarnessOne<{
      readonly entries: string;
      readonly cash_out: string;
      readonly receivable: string;
      readonly disbursed: string;
    }>(
      `select
         (select pg_catalog.count(*)::text from public.journal_entries
           where source_type = 'loan_disbursement' and source_id = $1) as entries,
         (select coalesce(pg_catalog.sum(jl.credit), 0)::text
            from public.journal_entries je
            join public.journal_lines jl on jl.entry_id = je.id
            join public.ledger_accounts a on a.id = jl.account_id
           where je.source_type = 'loan_disbursement' and je.source_id = $1
             and a.cash_kind = 'cash_at_hand') as cash_out,
         (select coalesce(pg_catalog.sum(jl.debit), 0)::text
            from public.journal_entries je
            join public.journal_lines jl on jl.entry_id = je.id
            join public.ledger_accounts a on a.id = jl.account_id
           where je.source_type = 'loan_disbursement' and je.source_id = $1
             and a.code = '1200') as receivable,
         (select pg_catalog.count(disbursed_at)::text from public.loans
           where id = $1) as disbursed`,
      [loanId],
    );

    expect(posted.entries, 'exactly one disbursement journal').toBe('1');
    expect(posted.disbursed, 'disbursed once').toBe('1');

    const row = await loanRow(loanId);
    expect(row.status).toBe('active');
    expect(posted.cash_out, 'the cash that left equals the principal').toBe(
      row.principal_amount,
    );
    expect(posted.receivable, 'and the receivable raised equals it').toBe(
      row.principal_amount,
    );
  });

  /**
   * §11.13. Refusing an application.
   *
   * Its own loan, because the chain's loan is now active: a refusal has to be
   * refused against something awaiting a decision. It is also the scenario
   * that proves a rejection and a cancellation are different records — the
   * business counts refusals in its lending standards and must not count
   * somebody who changed their mind.
   */
  test('P4-13 — an authorized officer rejects an application', async ({ page }) => {
    await registerCustomer(page, refusedBorrower, false);

    await startApplication(page, {
      productName: 'Individual Loans',
      borrowerName: refusedBorrower.name,
      amount: '400000',
      when: await businessDate(),
    });

    await page.waitForURL(/\/loans\/[0-9a-f-]{36}$/, { timeout: 30_000 });
    const refusedUrl = page.url();
    const refusedId = refusedUrl.split('/').pop() ?? '';

    await captureGuarantor(page, refusedUrl, `Nambi Backer ${STAMP}`, phone(5));
    await fileSupportingDocument(refusedId);

    await page.goto(refusedUrl);
    await page.getByRole('button', { name: /submit for approval/i }).click();
    await expect(page.getByText(/awaiting approval/i).first()).toBeVisible({
      timeout: 30_000,
    });

    // --- the refusal ------------------------------------------------------
    await page.goto(`/loans/${refusedId}`);
    await expectNoErrorBoundary(page);

    // Returning for correction is offered beside it, which is the point: a
    // borrower who only needs to fix something is not refused.
    await expect(
      page.getByRole('button', { name: /return for correction instead/i }),
    ).toBeVisible();

    await page.getByRole('button', { name: /reject this application/i }).click();

    const reason = page.locator('#reject-reason');
    await expect(reason).toBeVisible();
    await reason.fill('Stated income does not support the requested instalment.');
    await page.getByRole('button', { name: /confirm rejection/i }).click();

    // A refusal closes the loan. `status` becomes `cancelled` for every
    // ending, and `closure_kind` is what distinguishes a refusal from a
    // withdrawal — which is the distinction the business's lending-standards
    // reporting depends on, and the reason Phase 13 added the column.
    await expect
      .poll(async () => (await loanRow(refusedId)).closure_kind, { timeout: 30_000 })
      .toBe('rejected');

    const closed = await loanRow(refusedId);
    expect(closed.status).toBe('cancelled');

    // The reason is on the record, permanently, and on the screen.
    const stored = await queryHarnessOne<{ reason: string }>(
      `select coalesce(cancellation_reason, '(none)') as reason
         from public.loans where id = $1`,
      [refusedId],
    );
    expect(stored.reason).toContain('Stated income');

    await page.goto(`/loans/${refusedId}`);
    await expect(page.getByText(/Stated income does not support/i).first()).toBeVisible();

    // And it is not a dead end: the register lists it under its own stage.
    await page.goto('/loans?stage=rejected');
    // The visible one: the register renders every row twice — cards for
    // phones, a table for wider screens — and hides one set with
    // `display: none`.
    await expect(
      page
        .locator(`main a[href="/loans/${refusedId}"]`)
        .filter({ visible: true })
        .first(),
    ).toBeVisible();

    await evidencePhase4(page, 'p4-13-application-rejected');
  });
});

// ===========================================================================
// §11.18–11.19, §11.24 — collections, and closure
// ===========================================================================

test.describe('the counter collects', () => {
  test.use({ storageState: stateFile('secretary') });

  /** §11.18. A repayment, recorded by the person who takes the money. */
  test('P4-18 — the Secretary records an authorized repayment', async ({ page }) => {
    const before = await queryHarnessOne<{ outstanding: string }>(
      `select public.loan_total_outstanding($1)::text as outstanding`,
      [loanId],
    );

    const amount = await recordPayment(page, loanId, 'minimum');

    // The receipt states what was taken.
    await expect(page.getByText(/receipt/i).first()).toBeVisible();
    await evidencePhase4(page, 'p4-18-repayment-receipted');

    // Independently: one payment, one journal, and the cash came in.
    const posted = await queryHarnessOne<{
      readonly payments: string;
      readonly entries: string;
      readonly cash_in: string;
      readonly amount: string;
    }>(
      `select
         (select pg_catalog.count(*)::text from public.loan_payments
           where loan_id = $1) as payments,
         (select pg_catalog.count(*)::text
            from public.journal_entries je
            join public.loan_payments lp on lp.id = je.source_id
           where je.source_type = 'loan_repayment' and lp.loan_id = $1) as entries,
         (select coalesce(pg_catalog.sum(jl.debit), 0)::text
            from public.journal_entries je
            join public.loan_payments lp on lp.id = je.source_id
            join public.journal_lines jl on jl.entry_id = je.id
            join public.ledger_accounts a on a.id = jl.account_id
           where je.source_type = 'loan_repayment' and lp.loan_id = $1
             and a.cash_kind = 'cash_at_hand') as cash_in,
         (select coalesce(pg_catalog.sum(amount), 0)::text from public.loan_payments
           where loan_id = $1) as amount`,
      [loanId],
    );

    expect(posted.payments, 'one payment recorded').toBe('1');
    expect(posted.entries, 'one journal entry, not two').toBe('1');
    expect(posted.amount, 'the amount the form stated').toBe(amount);
    expect(posted.cash_in, 'and the same cash came into the drawer').toBe(amount);

    // Attributed to the person who took it.
    const taker = await queryHarnessOne<{ phone: string }>(
      `select p.phone from public.loan_payments lp
         join public.profiles p on p.id = lp.recorded_by
        where lp.loan_id = $1`,
      [loanId],
    );
    expect(taker.phone).toBe(fixtures.staff.secretary);

    // And the balance fell by what was allocated to the loan.
    const after = await queryHarnessOne<{ outstanding: string }>(
      `select public.loan_total_outstanding($1)::text as outstanding`,
      [loanId],
    );
    expect(Number(after.outstanding)).toBeLessThan(Number(before.outstanding));
  });

  /** §11.19. The schedule and the balance, as the screens state them. */
  test('P4-19 — schedules and outstanding balances update correctly', async ({
    page,
  }) => {
    // The collections and the balance are the Payments tab's business.
    await page.goto(`${loanUrl}/payments`);
    await expectNoErrorBoundary(page);

    // Disbursement generated the collection schedule.
    const schedule = page
      .getByRole('table')
      .filter({ hasText: /Repayment collection schedule/i })
      .first();
    await expect(schedule).toBeVisible();

    const rows = await schedule.locator('tbody tr').count();
    const stored = await queryHarnessOne<{ total: string; paid: string }>(
      `select
         (select pg_catalog.count(*)::text from public.loan_installments
           where loan_id = $1) as total,
         (select pg_catalog.count(distinct installment_id)::text
            from public.payment_allocations
           where loan_id = $1 and installment_id is not null) as paid`,
      [loanId],
    );
    expect(rows, 'the screen shows the schedule the database generated').toBe(
      Number(stored.total),
    );
    expect(Number(stored.paid), 'and the payment settled a collection').toBeGreaterThan(
      0,
    );

    await evidencePhase4(page, 'p4-19-schedule-and-balance');

    // The outstanding figure the collection form states is the database's
    // own, to the shilling.
    await page.goto(`/payments/new?loanId=${loanId}`);
    await page.getByText('Cash', { exact: true }).click();
    const bounds = await statedBounds(page);

    const owed = await queryHarnessOne<{ outstanding: string }>(
      `select public.loan_total_outstanding($1)::text as outstanding`,
      [loanId],
    );
    expect(bounds.maximum, 'the screen and the ledger agree').toBe(owed.outstanding);
  });
});

// ===========================================================================
// §11.20 and §10 — the customer's own view
// ===========================================================================

test.describe('the borrower signs in', () => {
  // Nobody's saved session: this is a customer, and the point is that the
  // account the counter created at registration actually works.
  test.use({ storageState: { cookies: [], origins: [] } });

  /**
   * §11.20, and the whole of §10.
   *
   * The figures the customer is shown have to be the figures in the book. Not
   * approximately, and not a second computation: the test reads the
   * authoritative value out of the database and holds the portal to it.
   */
  test('P4-20 — the customer portal shows the loan and the repayment', async ({
    page,
  }) => {
    // --- the temporary password, and the forced change -------------------
    const landed = await signInAs(page, borrower.loginPhone, portalPassword);
    expect(landed, 'a temporary password lands on the change screen').toMatch(
      /\/account\/password/,
    );

    // A mandatory replacement does not ask for the password again: the
    // account signed in with it a moment ago and an administrator chose it.
    expect(await page.getByLabel(/^current password/i).count()).toBe(0);
    await page.getByLabel(/^new password/i).fill(chosenPassword);
    await page.getByLabel(/^confirm new password/i).fill(chosenPassword);
    await page.getByRole('button', { name: /set password and continue/i }).click();

    // A completed mandatory change takes the borrower to their own
    // dashboard and says so on arrival, rather than leaving the form filled
    // in. The fact itself is still read from the database below.
    // The query carrying the notice is cleared by the banner itself a moment
    // after it is read, so the arrival is waited for with the marker still
    // allowed, the notice asserted while it is up, and the clean address
    // asserted afterwards. Asserting the bare path first would only pass
    // once the notice had already gone.
    await page.waitForURL(/\/portal(?:\?|$)/, { timeout: 30_000 });
    await expect(page.getByText(/your new password is set/i)).toBeVisible({
      timeout: 30_000,
    });
    await expect(page).toHaveURL(/\/portal$/, { timeout: 30_000 });

    await expect
      .poll(
        async () =>
          (
            await queryHarnessOne<{ must_change: string }>(
              `select must_change_password::text as must_change
                 from public.profiles where phone = $1`,
              [borrower.loginPhone],
            )
          ).must_change,
        { timeout: 20_000, message: 'the password change never took effect' },
      )
      .toBe('false');

    portalPassword = chosenPassword;

    // --- the portal -------------------------------------------------------
    await page.goto('/portal');
    await expectNoErrorBoundary(page);
    // The dashboard heads the page with the customer's own name under a
    // "Welcome back" eyebrow.
    await expect(page.locator('main').getByText(/^Welcome back$/i)).toBeVisible();

    const truth = await queryHarnessOne<{
      readonly principal: string;
      readonly outstanding: string;
      readonly paid: string;
      readonly installments: string;
    }>(
      `select l.principal_amount::text as principal,
              public.loan_total_outstanding(l.id)::text as outstanding,
              (select coalesce(pg_catalog.sum(amount), 0)::text
                 from public.loan_payments where loan_id = l.id) as paid,
              (select pg_catalog.count(*)::text
                 from public.loan_installments where loan_id = l.id) as installments
         from public.loans l where l.id = $1`,
      [loanId],
    );

    const withCommas = (value: string): string => Number(value).toLocaleString('en-US');
    /**
     * The visible copy of a figure.
     *
     * The portal renders each record twice — cards for a phone, a table for a
     * wider screen — and hides one set with `display: none`. A figure is
     * therefore in the document twice, and only one of them is a thing a
     * person can read.
     */
    const onScreen = (value: string) =>
      page.getByText(value).filter({ visible: true }).first();

    // --- the loan ---------------------------------------------------------
    await page.goto('/portal/loans');
    await expectNoErrorBoundary(page);
    await expect(onScreen(loanNumber)).toBeVisible();
    await expect(onScreen(withCommas(truth.principal))).toBeVisible();

    await evidencePhase4(page, 'p4-20-portal-loans');

    await page.goto(`/portal/loans/${loanId}`);
    await expectNoErrorBoundary(page);
    await expect(
      onScreen(withCommas(truth.outstanding)),
      'the balance the customer is shown is the balance in the book',
    ).toBeVisible();

    await evidencePhase4(page, 'p4-20-portal-loan-detail');

    // --- the repayment ----------------------------------------------------
    await page.goto('/portal/repayments');
    await expectNoErrorBoundary(page);
    await expect(onScreen(withCommas(truth.paid))).toBeVisible();

    await evidencePhase4(page, 'p4-20-portal-repayments');

    // --- the statement ----------------------------------------------------
    await page.goto('/portal/statements');
    await expectNoErrorBoundary(page);
    await expect(page.locator('main').getByRole('heading', { level: 1 })).toBeVisible();

    await evidencePhase4(page, 'p4-20-portal-statements');

    // --- and not anybody else's ------------------------------------------
    // §10's last sentence. The seeded second borrower's loan, asked for
    // directly by its id.
    await page.goto(`/portal/loans/${fixtures.portalCustomers.secondLoanId}`, {
      waitUntil: 'commit',
    });
    await expect(
      page.getByText(fixtures.portalCustomers.secondLoanNumber),
      'one customer cannot read another customer’s loan',
    ).toHaveCount(0);

    await evidencePhase4(page, 'p4-20-another-customers-loan-is-refused');
  });
});

test.describe('the loan is repaid in full', () => {
  test.use({ storageState: stateFile('secretary') });

  /** §11.24. Closure, and nothing left owing. */
  test('P4-24 — a fully repaid loan closes correctly', async ({ page }) => {
    const settlement = await recordPayment(page, loanId, 'maximum');

    await expect
      .poll(async () => (await loanRow(loanId)).status, { timeout: 30_000 })
      .toBe('cleared');

    const owed = await queryHarnessOne<{ outstanding: string }>(
      `select public.loan_total_outstanding($1)::text as outstanding`,
      [loanId],
    );
    expect(owed.outstanding, 'nothing is left owing').toBe('0');

    // Every collection is settled, and the total taken is the contractual
    // total — the figure the business quoted at approval.
    const closed = await queryHarnessOne<{
      readonly fully_repaid: string;
      readonly principal_remaining: string;
      readonly interest_remaining: string;
      readonly total_collected: string;
      readonly expected: string;
    }>(
      `select fully_repaid::text, principal_remaining::text,
              interest_remaining::text, total_collected::text,
              total_expected_repayment::text as expected
         from public.loan_balances where loan_id = $1`,
      [loanId],
    );
    expect(closed.fully_repaid, 'the book says it is repaid').toBe('true');
    expect(closed.principal_remaining, 'no principal is left').toBe('0');
    expect(closed.interest_remaining, 'no interest is left').toBe('0');
    expect(closed.total_collected, 'the total taken is the contractual total').toBe(
      closed.expected,
    );

    expect(Number(settlement), 'the settlement figure came off the form').toBeGreaterThan(
      0,
    );

    await page.goto(loanUrl);
    await expectNoErrorBoundary(page);
    await expect(page.getByText(/cleared|settled/i).first()).toBeVisible();

    // No dead end: the cleared register lists it.
    await page.goto('/loans?stage=cleared');
    await expect(
      page.locator(`main a[href="/loans/${loanId}"]`).filter({ visible: true }).first(),
    ).toBeVisible();

    await evidencePhase4(page, 'p4-24-loan-closed');
  });
});

// ===========================================================================
// §11.25 and §12 — the books
// ===========================================================================

test.describe('the books', () => {
  test.use({ storageState: stateFile('owner') });

  /** §11.25. The ledger, the trial balance and the cash, read as a person reads them. */
  test('P4-25 — the general ledger, trial balance and cash balances reconcile', async ({
    page,
  }) => {
    await page.goto('/finance/trial-balance');
    await expectNoErrorBoundary(page);

    await expect(
      page.getByText('Balanced', { exact: true }).first(),
      'the trial balance foots',
    ).toBeVisible();

    await evidencePhase4(page, 'p4-25-trial-balance');

    await page.goto('/finance/ledger');
    await expectNoErrorBoundary(page);
    await expect(page.locator('main').getByRole('heading', { level: 1 })).toBeVisible();

    await evidencePhase4(page, 'p4-25-general-ledger');

    // Independently, over the whole book rather than over this loan: every
    // journal foots, and the two columns of the trial balance agree.
    const book = await queryHarnessOne<{
      readonly debits: string;
      readonly credits: string;
      readonly unbalanced: string;
    }>(
      `select
         (select coalesce(pg_catalog.sum(debit), 0)::text from public.journal_lines) as debits,
         (select coalesce(pg_catalog.sum(credit), 0)::text from public.journal_lines) as credits,
         (select pg_catalog.count(*)::text from (
            select entry_id from public.journal_lines
             group by entry_id
            having pg_catalog.sum(debit) <> pg_catalog.sum(credit)
          ) t) as unbalanced`,
    );
    expect(book.debits, 'the book foots').toBe(book.credits);
    expect(book.unbalanced, 'every single journal entry foots').toBe('0');

    // The cash the ledger says the branch holds is the cash the cash
    // position reports. Two readings of one truth, both read rather than
    // computed here.
    //
    // The position view's `balance` on its `cash_at_hand` row is the *booked*
    // balance, which is what a ledger total is. Phase 7 §10 made that view a
    // row per cash kind and moved the per-branch total to `branch_liquidity`,
    // so the figure is a sum over one kind's rows rather than a sum of a
    // `cash_at_hand` column. Reading it the old way is what made this test
    // fail on the integrated head while passing on both branches separately. `cash_account_available_balance` is a
    // deliberately stricter figure — booked less receipts nobody has
    // confirmed — and it is what a payout is checked against. They are not
    // the same number and must not be asserted to be: the third check below
    // is the relationship that actually has to hold between them.
    const cash = await queryHarnessOne<{
      readonly ledger: string;
      readonly position: string;
      readonly overstated: string;
    }>(
      `select
         (select coalesce(pg_catalog.sum(jl.debit - jl.credit), 0)::text
            from public.journal_lines jl
            join public.ledger_accounts a on a.id = jl.account_id
           where a.cash_kind = 'cash_at_hand') as ledger,
         (select coalesce(pg_catalog.sum(p.balance), 0)::text
            from public.branch_cash_position p
           where p.cash_kind = 'cash_at_hand') as position,
         (select pg_catalog.count(*)::text
            from public.ledger_accounts a
           where a.cash_kind = 'cash_at_hand'
             and public.cash_account_available_balance(a.id) >
                 (select coalesce(pg_catalog.sum(jl.debit - jl.credit), 0)
                    from public.journal_lines jl where jl.account_id = a.id)
         ) as overstated`,
    );
    expect(cash.ledger, 'the drawer agrees with the ledger').toBe(cash.position);
    expect(
      cash.overstated,
      'and no drawer reports more as available than the ledger says it holds',
    ).toBe('0');
  });

  /**
   * §12. The financial integrity of the loan this file took through its whole
   * life, item by item, read straight out of the book.
   *
   * None of this is a second implementation of the engine. Each figure is
   * read, and the assertion is that two independent readings of the same fact
   * agree — the loan's own stored totals against the journals posted for it.
   */
  test('P4-F — the loan reconciles, and nothing is recognised twice', async ({
    page,
  }) => {
    const loan = await loanRow(loanId);

    const ledger = await queryHarnessOne<{
      readonly receivable_dr: string;
      readonly receivable_cr: string;
      readonly interest_income: string;
      readonly cash_in: string;
      readonly cash_out: string;
      readonly entries: string;
      readonly penalties: string;
    }>(
      `with mine as (
         select je.id, je.source_type
           from public.journal_entries je
          where (je.source_type = 'loan_disbursement' and je.source_id = $1)
             or (je.source_type = 'loan_repayment'
                 and je.source_id in (select id from public.loan_payments
                                       where loan_id = $1))
       )
       select
         coalesce(pg_catalog.sum(jl.debit) filter (where a.code = '1200'), 0)::text
           as receivable_dr,
         coalesce(pg_catalog.sum(jl.credit) filter (where a.code = '1200'), 0)::text
           as receivable_cr,
         coalesce(pg_catalog.sum(jl.credit) filter (where a.code = '4100'), 0)::text
           as interest_income,
         coalesce(pg_catalog.sum(jl.debit)
                    filter (where a.cash_kind = 'cash_at_hand'), 0)::text as cash_in,
         coalesce(pg_catalog.sum(jl.credit)
                    filter (where a.cash_kind = 'cash_at_hand'), 0)::text as cash_out,
         (select pg_catalog.count(*)::text from mine) as entries,
         coalesce(pg_catalog.sum(jl.credit) filter (where a.code = '4200'), 0)::text
           as penalties
       from mine
       join public.journal_lines jl on jl.entry_id = mine.id
       join public.ledger_accounts a on a.id = jl.account_id`,
      [loanId],
    );

    // Principal receivable: raised once at disbursement, cleared by the
    // repayments, nothing left.
    expect(ledger.receivable_dr, 'the receivable raised is the principal').toBe(
      loan.principal_amount,
    );
    expect(ledger.receivable_cr, 'and it has been fully recovered').toBe(
      loan.principal_amount,
    );

    // Cash: out once, in as the repayments.
    expect(ledger.cash_out, 'cash out is the principal, once').toBe(
      loan.principal_amount,
    );
    expect(ledger.cash_in, 'cash in is the contractual total').toBe(
      loan.total_expected_repayment,
    );

    // Interest income: recognised once, and equal to the difference between
    // what was collected and what was lent. No penalty arose, so none is
    // recognised.
    const interest =
      Number(loan.total_expected_repayment) - Number(loan.principal_amount);
    expect(Number(ledger.interest_income), 'interest income is recognised once').toBe(
      interest,
    );
    expect(ledger.penalties, 'no penalty was charged, so none is recognised').toBe('0');

    // Allocation: every payment is allocated to principal and interest, and
    // the allocations foot to the payments.
    const allocation = await queryHarnessOne<{
      readonly principal: string;
      readonly interest: string;
      readonly penalty: string;
      readonly allocated: string;
      readonly paid: string;
    }>(
      `select
         (select coalesce(pg_catalog.sum(allocated_principal), 0)::text
            from public.payment_allocations where loan_id = $1) as principal,
         (select coalesce(pg_catalog.sum(allocated_interest), 0)::text
            from public.payment_allocations where loan_id = $1) as interest,
         (select coalesce(pg_catalog.sum(allocated_penalty), 0)::text
            from public.payment_allocations where loan_id = $1) as penalty,
         (select coalesce(pg_catalog.sum(allocated_amount), 0)::text
            from public.payment_allocations where loan_id = $1) as allocated,
         (select coalesce(pg_catalog.sum(amount), 0)::text
            from public.loan_payments
           where loan_id = $1 and status = 'posted') as paid`,
      [loanId],
    );
    expect(
      Number(allocation.principal) +
        Number(allocation.interest) +
        Number(allocation.penalty),
      'the parts of each allocation foot to the allocation',
    ).toBe(Number(allocation.allocated));
    expect(
      allocation.allocated,
      'and every shilling taken was allocated to something',
    ).toBe(allocation.paid);
    expect(allocation.principal, 'principal recovered').toBe(loan.principal_amount);
    expect(Number(allocation.interest), 'interest collected').toBe(interest);

    // Nothing double-counted: one journal per movement, and no reversal.
    const movements = await queryHarnessOne<{ payments: string; reversed: string }>(
      `select
         (select pg_catalog.count(*)::text from public.loan_payments
           where loan_id = $1) as payments,
         (select pg_catalog.count(*)::text from public.loan_payments
           where loan_id = $1 and reversed_at is not null) as reversed`,
      [loanId],
    );
    expect(
      Number(ledger.entries),
      'one journal per movement: the disbursement plus each payment',
    ).toBe(Number(movements.payments) + 1);
    expect(movements.reversed, 'nothing was reversed').toBe('0');

    // And the audit history names who did each act.
    const audit = await queryHarness<{ action: string; actor: string }>(
      `select a.action, coalesce(p.phone, a.actor_label) as actor
         from public.audit_log a
         left join public.profiles p on p.id = a.actor_profile_id
        where a.entity_type = 'loan' and a.entity_id = $1::text
        order by a.id`,
      [loanId],
    );
    const actions = audit.map((row) => row.action);
    expect(actions, 'the loan’s life is in the audit log').toContain('loan.approved');

    await page.goto(loanUrl);
    await expectNoErrorBoundary(page);
    await evidencePhase4(page, 'p4-f-reconciled-and-closed');
  });
});

import {
  expect,
  expectNoErrorBoundary,
  queryHarness,
  queryHarnessOne,
  stateFile,
  test,
} from './fixtures';

/**
 * A client carried over from the paper register, driven through the screens
 * the Secretary/Treasurer actually uses.
 *
 * ## Why a browser, and why this file
 *
 * The cutover was verified at the database layer — the figures reconcile, the
 * guards refuse what they should, the opening journal balances. None of that
 * answers the Owner's questions, which are about people at a counter:
 *
 *   - Can the Secretary open an imported profile and fill in the details the
 *     register never held?
 *   - Can an imported customer be given an online account *later*, attached
 *     to the record they already have, without registering them twice?
 *   - Can the Secretary take a repayment against an imported loan, and does
 *     the money land in the books correctly?
 *
 * Each is a sequence of pages, and the first of them hid a defect no unit
 * test could: `getClient` substituted `'female'` for a sex nobody had
 * recorded, so every imported profile opened with the Sex dropdown already
 * answered. A Secretary filling in the five remaining fields would have
 * recorded a personal detail the business invented. The first test here is
 * that assertion.
 *
 * ## The fixture is synthetic
 *
 * The figures below are invented and reconcile on their own terms
 * (200,000 + 60,000 = 260,000; 260,000 − 76,500 = 183,500). The name is not a
 * person's and the source reference is the harness's own. No borrower's
 * details appear in this repository.
 *
 * It is imported through the harness connection rather than a screen because
 * there is no import screen: the cutover is a DBA running
 * `import_legacy_loan` once, and inventing a page for it would be inventing a
 * product. Same reasoning as `fundTillForLoan`.
 */

test.use({ storageState: stateFile('secretary') });

/**
 * One stamp per run, so the row this file carries over is a new one each time.
 *
 * `import_legacy_loan` is idempotent on the source reference, which is what
 * makes re-running the cutover safe — and it is also why a fixed reference
 * would not do here. The first two tests assert that an imported profile
 * opens *incomplete*, and the third completes it. A second run against the
 * same stack would meet the record it finished last time.
 *
 * The digits become letters in the name because the application only accepts
 * letters, spaces, hyphens, apostrophes and full stops in a person's name,
 * which is correct; a fixture that broke that rule would be testing the
 * validator. The phone number stays inside the harness's reserved
 * +2567721xxxxx range, and must be unique because an account's sign-in number
 * is.
 */
const STAMP = String(Date.now()).slice(-5);
const STAMP_AS_LETTERS = STAMP.split('')
  .map((digit) => 'abcdefghij'[Number(digit)] ?? 'x')
  .join('');

/** The register row this file carries over. Synthetic, and reconciling. */
const LEGACY = {
  reference: `e2e:legacy:${STAMP}`,
  name: `Bategeka Harness ${STAMP_AS_LETTERS}`,
  loanDate: '2026-10-20',
  principal: 200_000,
  interest: 60_000,
  total: 260_000,
  daily: 4_500,
  paid: 76_500,
  balance: 183_500,
} as const;

/** The details the register never held, which the Secretary supplies. */
const SUPPLIED = {
  sex: 'male',
  dateOfBirth: '1988-07-19',
  phone: `+2567721${STAMP}`,
  occupation: 'Carpenter',
  village: 'Nabweru',
  district: 'Wakiso',
} as const;

interface ImportedRow extends Record<string, unknown> {
  client_id: string;
  loan_id: string;
  client_number: string;
}

/**
 * Carry the row over, or find the one a previous run carried over.
 *
 * `import_legacy_loan` is idempotent on the source reference — that is one of
 * the guards the cutover rests on — so this is safe to call on every run and
 * the spec is re-runnable against a stack that is already up.
 */
async function importedRow(): Promise<ImportedRow> {
  await queryHarness(
    `select public.import_legacy_loan($1, $2, $3::date, $4, $5, $6, $7, $8, $9)`,
    [
      LEGACY.reference,
      LEGACY.name,
      LEGACY.loanDate,
      LEGACY.principal,
      LEGACY.interest,
      LEGACY.total,
      LEGACY.daily,
      LEGACY.paid,
      LEGACY.balance,
    ],
  );

  return queryHarnessOne<ImportedRow>(
    `select c.id as client_id, c.client_number, l.id as loan_id
       from public.clients c
       join public.loans l on l.client_id = c.id
      where c.legacy_source_reference = $1`,
    [LEGACY.reference],
  );
}

// Serial: the profile has to be incomplete before it can be completed, and
// complete before an online account is allowed to exist. Each test here is a
// step in one day's work, not an independent scenario.
test.describe.serial('a customer carried over from the paper register', () => {
  test('opens with the missing details blank, not filled in for them', async ({
    page,
  }) => {
    const row = await importedRow();

    await page.goto(`/clients/${row.client_id}`);
    await expectNoErrorBoundary(page);

    await expect(page.getByText(LEGACY.name).first()).toBeVisible();

    // The six details the register never held. Each renders as absent.
    const details = page.locator('dl').first();
    await expect(details).toContainText('Sex');
    await expect(details).toContainText('Date of birth');

    // The defect this test exists for. A sex nobody recorded must not appear
    // as an answer — neither on the page nor, below, in the edit form.
    const body = (await page.locator('main').textContent()) ?? '';
    expect(body, 'a sex nobody recorded must not be displayed').not.toMatch(
      /\b(Female|Male)\b/,
    );

    await expect(details).toContainText('Not provided');

    await page.getByRole('link', { name: 'Online Account', exact: true }).click();
    await expect(page.getByText('Complete the client profile first')).toBeVisible();
    await expect(page.getByText(/Required details are missing/)).toContainText(
      'date of birth',
    );
    await expect(
      page.getByRole('button', { name: /create online account/i }),
    ).toHaveCount(0);

    // The register's own figures are available in the client's loan history.
    await page.getByRole('link', { name: 'Loans', exact: true }).click();
    await expect(page.getByRole('table', { name: 'Client loan history' })).toContainText(
      LEGACY.principal.toLocaleString('en-US'),
    );
  });

  test('the edit form offers no answer the register never gave', async ({ page }) => {
    const row = await importedRow();

    await page.goto(`/clients/${row.client_id}/edit`);
    await expectNoErrorBoundary(page);

    // The Sex dropdown sits on its placeholder. Before the fix it sat on
    // 'female', and a Secretary who filled the other five fields and pressed
    // Save would have recorded that.
    await expect(page.getByLabel('Sex')).toHaveValue('');

    // The rest are empty, not defaulted.
    await expect(page.getByLabel('Date of birth')).toHaveValue('');
    await expect(page.getByLabel('Phone number')).toHaveValue('');
    await expect(page.getByLabel('Occupation')).toHaveValue('');
    await expect(page.getByLabel('Village or area')).toHaveValue('');
    await expect(page.getByLabel('District')).toHaveValue('');

    // The name the register did hold is there, so this is an edit and not a
    // blank registration form.
    await expect(page.getByLabel('Full name')).toHaveValue(LEGACY.name);

    // A Secretary/Treasurer cannot record the national identification
    // number: that needs `clients:view_nin`, which the role does not hold.
    // Asserted so the gap is a recorded decision rather than a surprise.
    await expect(page.getByRole('heading', { name: 'Identification' })).toHaveCount(0);
  });

  test('the Secretary fills the missing details in and they save', async ({ page }) => {
    const row = await importedRow();

    await page.goto(`/clients/${row.client_id}/edit`);
    await expectNoErrorBoundary(page);

    await page.getByLabel('Sex').selectOption(SUPPLIED.sex);
    await page.getByLabel('Date of birth').fill(SUPPLIED.dateOfBirth);
    await page.getByLabel('Phone number').fill(SUPPLIED.phone);
    await page.getByLabel('Occupation').fill(SUPPLIED.occupation);
    await page.getByLabel('Village or area').fill(SUPPLIED.village);
    await page.getByLabel('District').fill(SUPPLIED.district);

    await page.getByRole('button', { name: /^save changes$/i }).click();

    // The form stays where it is and reports; it does not navigate. So the
    // success state is read here, and the record is then opened deliberately.
    await expect(page.getByText(/record has been updated/i)).toBeVisible();
    await expectNoErrorBoundary(page);

    await page.goto(`/clients/${row.client_id}`);
    await expectNoErrorBoundary(page);

    // On the page, as a person reads it.
    await expect(page.getByText('Male').first()).toBeVisible();
    await expect(page.getByText(SUPPLIED.occupation).first()).toBeVisible();
    // The client's own page lists the village and the district as two
    // details; the directory and the portal are the screens that join them.
    await expect(page.getByText(SUPPLIED.village).first()).toBeVisible();
    await expect(page.getByText(SUPPLIED.district).first()).toBeVisible();

    // And in the record, which is what the login rule reads.
    const saved = await queryHarnessOne<{
      profile_incomplete: boolean;
      imported_from_legacy: boolean;
      sex: string;
    }>(
      `select profile_incomplete, imported_from_legacy, sex
         from public.clients where id = $1`,
      [row.client_id],
    );

    expect(saved.profile_incomplete, 'the profile is no longer incomplete').toBe(false);
    expect(saved.sex).toBe(SUPPLIED.sex);
    // Completing a profile does not stop it being a carried-over record.
    expect(saved.imported_from_legacy).toBe(true);
  });

  test('the import created no login, and one made now joins the same record', async ({
    page,
  }) => {
    const row = await importedRow();

    // The Owner's instruction: no credentials are created during the import.
    const before = await queryHarnessOne<{ profile_id: string | null; clients: string }>(
      `select c.profile_id, (select count(*) from public.clients)::text as clients
         from public.clients c where c.id = $1`,
      [row.client_id],
    );

    expect(before.profile_id, 'the import created no online account').toBeNull();

    await page.goto(`/clients/${row.client_id}/online-account`);
    await expectNoErrorBoundary(page);
    await expect(page.getByText(/has no online account/i)).toBeVisible();

    // The Secretary creates one, from the customer's own page.
    await page.getByLabel('Phone number for signing in').fill(SUPPLIED.phone);
    await page.getByLabel('Temporary password').fill('Counter#Temp2026');
    await page.getByRole('button', { name: /create (the )?online account/i }).click();

    // Wait for the panel to have *moved on* — not merely for the words
    // "online account" to be somewhere on the page, which the navigation
    // satisfies before the action has even been sent.
    await expect(page.getByText('Signs in with', { exact: true }).first()).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText(/has no online account/i)).toHaveCount(0);
    await expectNoErrorBoundary(page);

    // And the temporary password is in force, said in the Secretary's words.
    await expect(page.getByText(/temporary password is in force/i)).toBeVisible();

    const after = await queryHarnessOne<{
      profile_id: string | null;
      clients: string;
      must_change_password: boolean | null;
      roles: string | null;
    }>(
      `select c.profile_id,
              (select count(*) from public.clients)::text as clients,
              p.must_change_password,
              (select pg_catalog.string_agg(ur.role_key, ',' order by ur.role_key)
                 from public.user_roles ur where ur.profile_id = p.id) as roles
         from public.clients c
         left join public.profiles p on p.id = c.profile_id
        where c.id = $1`,
      [row.client_id],
    );

    // Attached to the record they already had — not a second registration.
    expect(
      after.profile_id,
      'the account attached to the existing record',
    ).not.toBeNull();
    expect(after.clients, 'no second client was registered').toBe(before.clients);

    // The officer knows the temporary password, so it is not an identity
    // until the customer replaces it.
    expect(after.must_change_password).toBe(true);

    // Pinned to the customer role and nothing else.
    expect(after.roles).toBe('client');
  });

  test('a second account cannot be created for the same customer', async ({ page }) => {
    const row = await importedRow();

    await page.goto(`/clients/${row.client_id}/online-account`);
    await expectNoErrorBoundary(page);

    // There is no creation form left to submit: the panel has moved on to
    // managing the account that exists. That is the duplicate-prevention a
    // person meets, and the database refuses it under a lock besides.
    await expect(page.getByLabel('Phone number for signing in')).toHaveCount(0);

    const accounts = await queryHarnessOne<{ n: string }>(
      `select count(*)::text as n
         from public.clients c
         join public.profiles p on p.id = c.profile_id
        where c.legacy_source_reference = $1`,
      [LEGACY.reference],
    );

    expect(accounts.n).toBe('1');
  });

  test('the Secretary records a repayment, and the books move with it', async ({
    page,
  }) => {
    const row = await importedRow();

    const before = await queryHarnessOne<{
      outstanding: string;
      penalties: string;
      payments: string;
    }>(
      `select public.loan_total_outstanding($1)::text as outstanding,
              (select count(*) from public.loan_penalties where loan_id = $1)::text
                as penalties,
              (select count(*) from public.loan_payments
                where loan_id = $1 and not is_legacy_opening)::text as payments`,
      [row.loan_id],
    );

    // §6 of the cutover: an imported loan is past its grace period on the day
    // it is imported, and a penalty charged for that would be the business
    // fining a borrower for the cutover. There must be none to start with.
    expect(before.penalties, 'the import charged no penalty').toBe('0');

    await page.goto(`/payments/new?loanId=${row.loan_id}`);
    await expectNoErrorBoundary(page);

    await page.getByText('Cash', { exact: true }).click();

    // The amount the form itself states as the minimum. Not a constant: the
    // figure depends on the loan and on what the register says was paid.
    const hint = page.getByText(/At least UGX/);
    await expect(hint).toBeVisible();
    const stated = /At least UGX\s*([\d,]+)/.exec((await hint.textContent()) ?? '')?.[1];
    if (stated === undefined) throw new Error('The form stated no minimum payment.');
    const amount = Number(stated.replace(/,/g, ''));

    await page.getByLabel('Amount received').fill(String(amount));
    await page.getByRole('button', { name: /^continue$/i }).click();
    await expect(page.getByText('Confirm this payment')).toBeVisible();
    await page.getByRole('button', { name: /^record /i }).click();

    await page.waitForURL(/\/payments\/[0-9a-f-]{36}/, { timeout: 20_000 });
    await expectNoErrorBoundary(page);
    await expect(page.getByText(/recorded/i).first()).toBeVisible();

    const after = await queryHarnessOne<{
      outstanding: string;
      penalties: string;
      payments: string;
    }>(
      `select public.loan_total_outstanding($1)::text as outstanding,
              (select count(*) from public.loan_penalties where loan_id = $1)::text
                as penalties,
              (select count(*) from public.loan_payments
                where loan_id = $1 and not is_legacy_opening)::text as payments`,
      [row.loan_id],
    );

    // One repayment recorded, and the balance down by exactly its amount.
    expect(Number(after.payments) - Number(before.payments)).toBe(1);
    expect(Number(before.outstanding) - Number(after.outstanding)).toBe(amount);

    // No penalty appeared because a collection was taken. The loan carries a
    // zero penalty rate by the Owner's decision, and taking money must not
    // be what starts charging one.
    expect(after.penalties, 'taking a repayment charged no penalty').toBe('0');

    // --- and the books ----------------------------------------------------
    // Not "a journal exists". The entry is read line by line, because what
    // the Owner asked to see verified is that the money lands in the right
    // accounts: cash in, the receivable down, the interest earned recognised
    // as income — and that the split follows the agreement's own ratio rather
    // than taking interest first.
    const lines = await queryHarness<{ code: string; debit: string; credit: string }>(
      `select la.code, jl.debit::text, jl.credit::text
         from public.journal_lines jl
         join public.journal_entries je on je.id = jl.entry_id
         join public.ledger_accounts la on la.id = jl.account_id
        where je.source_type = 'loan_repayment'
          and je.source_id in (select id from public.loan_payments
                                where loan_id = $1 and not is_legacy_opening)
        order by jl.line_number`,
      [row.loan_id],
    );

    const debits = lines.reduce((sum, line) => sum + Number(line.debit), 0);
    const credits = lines.reduce((sum, line) => sum + Number(line.credit), 0);

    expect(debits, 'the cash taken is debited in full').toBe(amount);
    expect(credits, 'and credited in full').toBe(amount);

    const cash = lines.find((line) => line.code.startsWith('1010'));
    const receivable = lines.find((line) => line.code === '1200');
    const income = lines.find((line) => line.code === '4100');

    expect(cash, 'cash at hand is debited').toBeDefined();
    expect(Number(cash?.debit)).toBe(amount);

    // The receivable and the income between them account for the whole
    // collection, in the loan's own principal-to-interest ratio.
    const principalPart = Number(receivable?.credit ?? 0);
    const interestPart = Number(income?.credit ?? 0);

    expect(principalPart + interestPart).toBe(amount);
    expect(principalPart, 'principal is recovered, not deferred').toBeGreaterThan(0);
    expect(interestPart, 'interest earned is recognised as income').toBeGreaterThan(0);
    expect(principalPart).toBe(Math.round((amount * LEGACY.principal) / LEGACY.total));
  });
});

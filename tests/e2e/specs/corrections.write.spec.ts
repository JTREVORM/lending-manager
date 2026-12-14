import {
  expect,
  expectNoErrorBoundary,
  fixtures,
  queryHarness,
  queryHarnessOne,
  stateFile,
  test,
} from './fixtures';
import { evidenceCorrections } from './evidence';

/**
 * The four Owner-only correction workflows, driven in a browser.
 *
 * ## Why a browser, and why this file
 *
 * The December 2026 reconciliation found four customer records that the
 * paper register and this system disagreed about. The database side of the
 * answer — `take_on_existing_agreement`, `restate_loan_agreement`,
 * `merge_client_records`, `approve_loan_total_variance` — is driven as real
 * roles by `tests/db/loan-restatement-and-take-on.test.ts`, and the reporting
 * side by `tests/db/a-withdrawn-record-is-not-the-live-one.test.ts`.
 *
 * Neither answers the Owner's question, which is about a person at a desk
 * about to move a borrower's position:
 *
 *   - Does the screen refuse to submit until the figures add up?
 *   - Does it show the record being replaced beside the corrected figures,
 *     so an Owner approves a change rather than a form?
 *   - After the correction, does the borrower's file show one debt and not
 *     two — on the client page, the loan register, the dashboard and the
 *     portfolio report?
 *   - Is the withdrawn record still there to read?
 *
 * Only a browser against a real database answers those, because the defect
 * they guard against was exactly a read path: before
 * `20261214000100_a_withdrawn_record_is_not_the_live_one.sql`, a corrected
 * borrower's outstanding was the sum of both agreements and the collection
 * sheet listed them twice.
 *
 * ## Every figure here is invented
 *
 * The names are the harness's own and the figures reconcile on their own
 * terms. No customer of the business appears in this file, in the screenshots
 * it writes, or anywhere in this repository. That is a condition of
 * committing browser evidence at all.
 */

test.use({ storageState: stateFile('owner') });

/** One stamp per run, so each run carries over a row of its own. */
const STAMP = String(Date.now()).slice(-6);
const STAMP_AS_LETTERS = STAMP.split('')
  .map((digit) => 'abcdefghij'[Number(digit)] ?? 'x')
  .join('');

/**
 * The register row this file corrects.
 *
 * Shaped like the reconciliation's own hardest case — a loan already on the
 * books at one total, which the paper agreement puts at another, with a
 * repayment already taken against it — with invented figures:
 *
 *   recorded   255,000 + 38,500 = 293,500, of which 30,000 is repaid
 *   agreed     305,200 + 45,800 = 351,000 at 10,000 a day
 */
const RECORDED = {
  reference: `e2e:correct:${STAMP}`,
  name: `Kirabo Harness ${STAMP_AS_LETTERS}`,
  loanDate: '2026-12-01',
  principal: 255_000,
  interest: 38_500,
  total: 293_500,
  daily: 11_000,
  paid: 30_000,
  balance: 263_500,
} as const;

/** What the paper agreement actually says. */
const AGREED = {
  reference: `e2e:agreed:${STAMP}`,
  date: '2026-12-01',
  principal: '305200',
  interest: '45800',
  total: '351000',
  daily: '10000',
  collections: 36,
  outstanding: 291_000,
  collected: 60_000,
} as const;

interface ImportedRow extends Record<string, unknown> {
  client_id: string;
  loan_id: string;
  loan_number: string;
  client_number: string;
}

/**
 * Carry the row over, or find the one an earlier run carried over.
 *
 * `import_legacy_loan` is idempotent on its source reference, so this is safe
 * to call on every run — the same property the cutover itself rests on. It is
 * done through the harness connection rather than a screen because there is
 * no import screen: the cutover is a DBA running the function once.
 */
async function recordedRow(): Promise<ImportedRow> {
  await queryHarness(
    `select public.import_legacy_loan($1, $2, $3::date, $4, $5, $6, $7, $8, $9)`,
    [
      RECORDED.reference,
      RECORDED.name,
      RECORDED.loanDate,
      RECORDED.principal,
      RECORDED.interest,
      RECORDED.total,
      RECORDED.daily,
      RECORDED.paid,
      RECORDED.balance,
    ],
  );

  // The client's *carried-over* loan, specifically. Once this file has
  // corrected it the borrower has two rows — the withdrawn one and the one
  // that replaced it — so the oldest is the subject, and `loan_take_ons`
  // names the other.
  return queryHarnessOne<ImportedRow>(
    `select c.id as client_id, c.client_number, l.id as loan_id, l.loan_number
       from public.clients c
       join public.loans l on l.client_id = c.id
      where c.legacy_source_reference = $1
        and not exists (
          select 1 from public.loan_take_ons t where t.loan_id = l.id
        )`,
    [RECORDED.reference],
  );
}

/** Type a money figure into one of the agreement's controlled fields. */
async function fill(
  page: import('@playwright/test').Page,
  label: RegExp,
  value: string,
): Promise<void> {
  const field = page.getByLabel(label);
  await field.fill('');
  await field.fill(value);
}

test.describe.serial('correcting a loan agreement', () => {
  test('the register screen refuses to confirm an agreement that does not add up', async ({
    page,
  }) => {
    await page.goto('/loans/existing');
    await expectNoErrorBoundary(page);

    await expect(
      page.getByRole('heading', { name: /Register an existing/i }).first(),
    ).toBeVisible();

    // Nothing can be confirmed from an empty form.
    const review = page.getByRole('button', { name: /Review and confirm/ });
    await expect(review).toBeDisabled();

    // Figures that do not add up: 100,000 + 20,000 is not 130,000.
    await fill(page, /^Principal/, '100000');
    await fill(page, /^Agreed interest/, '20000');
    await fill(page, /^Total repayable/, '130000');
    await fill(page, /^Daily collection/, '5000');

    await expect(page.getByText(/do not add up/i)).toBeVisible();
    await expect(review).toBeDisabled();

    // Corrected, and the plan appears: 120,000 at 5,000 a day is 24
    // collections, which is arithmetic the reader can check.
    await fill(page, /^Total repayable/, '120000');
    await expect(page.getByText(/do not add up/i)).toHaveCount(0);

    // Scoped to the preview's own "Collections" figure. A bare text match on
    // "24" finds the navigation and the register behind it.
    await expect(
      page
        .locator('dt', { hasText: /^Collections$/ })
        .locator('xpath=following-sibling::dd[1]'),
    ).toHaveText('24');

    await evidenceCorrections(page, 'register-existing-loan-refuses-bad-figures');
  });

  test('a correction shows the record it replaces beside the corrected figures', async ({
    page,
  }) => {
    const row = await recordedRow();

    await page.goto(`/loans/${row.loan_id}/correct`);
    await expectNoErrorBoundary(page);

    // The borrower cannot be changed in correction mode: a correction
    // restates an agreement, it does not move a loan to somebody else.
    await expect(page.getByLabel(/^Borrower/)).toHaveCount(0);
    await expect(page.getByText(/cannot move a loan to somebody else/)).toBeVisible();

    // The repayment already taken is offered back rather than retyped.
    await expect(page.getByLabel(/^Amount/).first()).toHaveValue('30000');

    await page.getByLabel(/^Source reference/).fill(AGREED.reference);
    await page.getByLabel(/^Date of the agreement/).fill(AGREED.date);
    await fill(page, /^Principal/, AGREED.principal);
    await fill(page, /^Agreed interest/, AGREED.interest);
    await fill(page, /^Total repayable/, AGREED.total);
    await fill(page, /^Daily collection/, AGREED.daily);

    // The before-and-after table: the recorded figures against the agreed
    // ones, in the same row, with the collection count beneath.
    const comparison = page.getByRole('table', {
      name: /before the correction|being replaced/i,
    });
    await expect(comparison).toContainText('293,500');
    await expect(comparison).toContainText('351,000');

    // And the plan the database will write, before the act rather than after.
    await expect(
      page
        .locator('dt', { hasText: /^Collections$/ })
        .locator('xpath=following-sibling::dd[1]'),
    ).toHaveText(String(AGREED.collections));

    await evidenceCorrections(page, 'loan-agreement-correction-before-and-after');
  });

  test('withdraws the recorded agreement and writes the agreed one, together', async ({
    page,
  }) => {
    const row = await recordedRow();

    await page.goto(`/loans/${row.loan_id}/correct`);
    await expectNoErrorBoundary(page);

    await page.getByLabel(/^Source reference/).fill(AGREED.reference);
    await page.getByLabel(/^Date of the agreement/).fill(AGREED.date);
    await fill(page, /^Principal/, AGREED.principal);
    await fill(page, /^Agreed interest/, AGREED.interest);
    await fill(page, /^Total repayable/, AGREED.total);
    await fill(page, /^Daily collection/, AGREED.daily);

    // A second collection, so the carried position is the 60,000 the paper
    // register shows rather than the 30,000 this system had.
    await page.getByRole('button', { name: /Add a collection/ }).click();
    await page.getByLabel(/^Collection 2 — date/).fill('2026-12-03');
    await page
      .getByLabel(/^Amount/)
      .last()
      .fill('30000');

    await page
      .getByLabel(/^Reason for the correction/)
      .fill(
        'The paper agreement puts this loan at 351,000 against the 293,500 carried over from the register. Corrected to the signed agreement.',
      );

    // Nothing is written until the consequence has been read.
    await page.getByRole('button', { name: /Review and confirm/ }).click();

    await expect(
      page.getByText(/This withdraws a record and writes another, together/),
    ).toBeVisible();
    await expect(page.getByText(/stays readable with its/)).toBeVisible();
    await expect(page.getByText(/Nothing is deleted/)).toBeVisible();

    await evidenceCorrections(page, 'loan-agreement-correction-confirmation');

    await page
      .getByRole('button', { name: new RegExp(`Withdraw ${row.loan_number}`) })
      .click();

    // The database, not the screen, is the record of what happened.
    await expect(async () => {
      const withdrawn = await queryHarnessOne<{
        status: string;
        superseded_by: string | null;
      }>(
        `select status, superseded_by_loan_id::text as superseded_by
           from public.loans where id = $1`,
        [row.loan_id],
      );

      expect(withdrawn.status).toBe('restated');
      expect(withdrawn.superseded_by).not.toBeNull();
    }).toPass({ timeout: 20_000 });
  });

  test('the borrower now owes one debt, not two', async ({ page }) => {
    const row = await recordedRow();

    // What the database says, first, so a passing screen cannot pass on a
    // figure the database does not hold.
    const live = await queryHarnessOne<{ outstanding: string; loans: string }>(
      `select coalesce(sum(b.total_outstanding), 0)::text as outstanding,
              count(*)::text                              as loans
         from public.loan_balances b
         join public.loans l on l.id = b.loan_id
        where l.client_id = $1 and l.status <> 'restated'`,
      [row.client_id],
    );

    expect(live.loans).toBe('1');
    expect(live.outstanding).toBe(String(AGREED.outstanding));

    await page.goto(`/clients/${row.client_id}/loans`);
    await expectNoErrorBoundary(page);

    // One live debt, at the agreed figure.
    await expect(page.getByText('291,000').first()).toBeVisible();

    // The withdrawn record is still listed, and labelled as what it is.
    await expect(page.getByText(/Withdrawn and corrected/).first()).toBeVisible();

    await evidenceCorrections(page, 'client-file-after-a-correction');

    // The withdrawn record still has a statement. An audit is the reason the
    // record is kept at all.
    const withdrawn = await queryHarnessOne<{ id: string }>(
      `select id::text from public.loans where id = $1`,
      [row.loan_id],
    );

    await page.goto(`/loans/${withdrawn.id}`);
    await expectNoErrorBoundary(page);

    await expect(
      page.getByText(/This agreement has been withdrawn and corrected/),
    ).toBeVisible();

    await evidenceCorrections(page, 'withdrawn-record-stays-readable');
  });

  test('the portfolio report and the dashboard count it once', async ({ page }) => {
    const row = await recordedRow();

    // The report's own filter: a withdrawn record is not in the live set.
    await page.goto('/reports/loans');
    await expectNoErrorBoundary(page);

    const reportBody = (await page.locator('main').textContent()) ?? '';
    expect(
      reportBody,
      'a withdrawn agreement is not in the live portfolio',
    ).not.toContain(row.loan_number);

    await evidenceCorrections(page, 'portfolio-report-excludes-withdrawn');

    // And the dashboard's portfolio summary agrees with the sum over the
    // live loans, which is the assertion the defect failed.
    const summary = await queryHarnessOne<{
      contractual_outstanding: string;
      restated: string;
    }>(
      `select s.contractual_outstanding::text as contractual_outstanding,
              s.loans_restated::text          as restated
         from public.dashboard_portfolio_summary s`,
    );

    const liveSum = await queryHarnessOne<{ total: string }>(
      `select coalesce(sum(b.contractual_outstanding), 0)::text as total
         from public.loan_balances b
         join public.loans l on l.id = b.loan_id
        where l.status <> 'restated'`,
    );

    expect(summary.contractual_outstanding).toBe(liveSum.total);
    expect(Number(summary.restated)).toBeGreaterThanOrEqual(1);

    await page.goto('/dashboard');
    await expectNoErrorBoundary(page);
    await evidenceCorrections(page, 'dashboard-after-a-correction');
  });
});

test.describe('the duplicate worklist', () => {
  test('names what two records share, and asks which one survives', async ({ page }) => {
    await page.goto('/clients/duplicates');
    await expectNoErrorBoundary(page);

    await expect(
      page.getByRole('heading', { name: /duplicate|Possible/i }).first(),
    ).toBeVisible();

    // The worklist is a reading of the data, so an empty one is a valid
    // state. What must be true either way is that the screen explains the
    // identification rule before anything is merged.
    await expect(page.getByText(/identification/i).first()).toBeVisible();

    await evidenceCorrections(page, 'client-duplicate-worklist');
  });
});

test.describe.serial('approving a difference on the agreed total', () => {
  /**
   * The business runs a tolerance of UGX 0, confirmed in the December 2026
   * reconciliation: every difference between the figure written on the
   * agreement and the figure the calculation produces is the Owner's to
   * approve, one loan at a time, with a reason. The tolerance is not widened
   * to make a rounding difference disappear.
   */
  /**
   * The difference is put on the draft through the harness connection rather
   * than the edit form. Not to avoid a control — the approval itself is
   * driven through the screen and the authenticated RPC below — but because
   * what is under test here is the approval, and the edit form has a defect
   * of its own on a seeded draft (it refuses with "expected string, received
   * null"), which belongs in its own change. Same reasoning as
   * `fundTillForLoan`.
   */
  async function draftWithAVariance(): Promise<{ loanId: string; agreed: number }> {
    const draft = fixtures.loans.draft;

    const calculated = await queryHarnessOne<{ total: string }>(
      `select public.loan_calculated_total_repayment($1)::text as total`,
      [draft],
    );

    // A few shillings above the calculation — the reconciliation's own shape,
    // where an agreement written by hand differs from the calculation by less
    // than the price of a sweet — and beyond a tolerance of zero, so it needs
    // the Owner.
    //
    // The amount varies per run because an approval names both figures: once
    // this file has approved a difference, approving the same one again is
    // not a decision the screen offers, and it should not be. That is F3's
    // rule, and a re-run of this spec against a standing stack reads it.
    const agreed = Number(calculated.total) + 10 + (Number(STAMP) % 90);

    // Only the agreed total is written here. The approval itself cannot be:
    // a trigger refuses any write to the approval columns — "An approval of
    // an agreed-total difference is recorded by approve_loan_total_variance,
    // not by writing to the loan" — which is the control this test depends
    // on, so the difference is varied per run instead of clearing anything.
    await queryHarness(
      `update public.loans set agreed_total_repayment = $2 where id = $1`,
      [draft, String(agreed)],
    );

    return { loanId: draft, agreed };
  }

  test('an agreed total beyond the tolerance stops the loan until it is approved', async ({
    page,
  }) => {
    const { loanId } = await draftWithAVariance();

    await page.goto(`/loans/${loanId}`);
    await expectNoErrorBoundary(page);

    await expect(
      page.getByRole('heading', { name: 'Agreed total', exact: true }),
    ).toBeVisible();
    await expect(page.getByText(/beyond what the business accepts/)).toBeVisible();

    await evidenceCorrections(page, 'agreed-total-variance-outstanding');
  });

  test('the Owner approves it in two steps, with a reason, and it is recorded', async ({
    page,
  }) => {
    const { loanId: draft } = await draftWithAVariance();

    await page.goto(`/loans/${draft}`);
    await expectNoErrorBoundary(page);

    // Step one: the opener. Nothing is approved by pressing it.
    await page.getByRole('button', { name: /Approve this difference…/ }).click();

    // Step two: both figures, what becomes of the difference, and that it is
    // permanent — then the reason.
    await expect(page.getByText(/final month/).first()).toBeVisible();

    await page
      .getByLabel(/^Why the business accepts this total/)
      .fill(
        'The agreement was written at a round figure. The difference is a rounding difference carried on the final month and agreed with the borrower at signing.',
      );

    await evidenceCorrections(page, 'agreed-total-variance-confirmation');

    await page.getByRole('button', { name: /^Approve this difference$/ }).click();

    await expect(async () => {
      const approval = await queryHarnessOne<{
        justification: string | null;
        approved_at: string | null;
      }>(
        `select agreed_total_variance_justification as justification,
                agreed_total_variance_approved_at::text as approved_at
           from public.loans
          where id = $1`,
        [draft],
      );

      expect(approval.approved_at).not.toBeNull();

      expect(approval.justification ?? '').toContain('rounding difference');
    }).toPass({ timeout: 20_000 });

    await evidenceCorrections(page, 'agreed-total-variance-approved');
  });
});

// ===========================================================================
// Who may do any of it
//
// The database refuses a Manager each of the four acts — `tests/db/
// loan-restatement-and-take-on.test.ts` ("refuses a Manager, who may approve
// loans but not withdraw one"), `tests/db/client-merge.test.ts` ("a caller
// without the capability") and `tests/db/agreed-total-tolerance.test.ts`
// ("refuses a Manager the approval, which is the Owner's alone"). That is the
// layer that matters, and it is covered.
//
// This is the other half: a Manager must not be *offered* the workflows
// either. A screen that opens and then refuses every button is the half-fix
// the authorization phase forbids, and a rail entry that bounces the person
// who follows it is the F6 defect the client reported. So each route is
// followed as a Manager and as a Secretary, and the loan screen is read for
// a correction entry that should not be there.
// ===========================================================================

const OWNER_ONLY_ROUTES = ['/loans/existing', '/clients/duplicates'] as const;

for (const role of ['manager', 'secretary'] as const) {
  test.describe(`as a ${role === 'manager' ? 'Manager' : 'Secretary/Treasurer'}`, () => {
    test.use({ storageState: stateFile(role) });

    test('is refused every correction screen, at the door', async ({ page }) => {
      for (const route of [
        ...OWNER_ONLY_ROUTES,
        `/loans/${fixtures.loans.current}/correct`,
      ]) {
        // `commit`, as the authorization suite does: the only thing read is
        // where the browser ended up, and a server redirect has happened by
        // then.
        await page.goto(route, { waitUntil: 'commit' });

        expect(
          new URL(page.url()).pathname,
          `${route} must refuse a ${role} rather than open`,
        ).toBe('/no-access');
      }
    });

    test('is offered no way in from the loan it would correct', async ({ page }) => {
      const response = await page.goto(`/loans/${fixtures.loans.current}`);

      // The loan itself has to be on screen, or every assertion below holds
      // for the wrong reason: a 404 offers nobody a correction link either.
      expect(response?.status(), 'the loan screen must open for this role').toBe(200);
      await expectNoErrorBoundary(page);

      const main = page.locator('main');

      await expect(
        main.getByRole('heading', { name: /page not found/i }),
        'this must be the loan, not a missing record',
      ).toHaveCount(0);

      await expect(
        main.getByRole('link', { name: /correct this agreement/i }),
        'the correction entry is the Owner’s',
      ).toHaveCount(0);

      await expect(
        main.getByRole('button', { name: /withdraw this record/i }),
      ).toHaveCount(0);
    });
  });
}

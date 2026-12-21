import type { Page } from '@playwright/test';

import { evidencePhase4 } from './evidence';
import {
  expect,
  expectNoErrorBoundary,
  fileSupportingDocument,
  fixtures,
  queryHarness,
  queryHarnessOne,
  stateFile,
  test,
  submitExternalGuarantorCapture,
} from './fixtures';

/**
 * Polytos Phase 4, Track A. Member lending, in a browser.
 *
 * ## The defect this exists for
 *
 * *"Member lending was unavailable because membership settings were not
 * active."* The client said so in the demonstration, and the §9 authorization
 * is explicit about what Phase 4 may and may not do about it:
 *
 *   * **may**: prove the member-lending *workflow* works, against a valid
 *     membership configuration in an isolated test fixture;
 *   * **may not**: rewrite the membership policy architecture. *"Phase 8 owns
 *     the replacement of complicated membership policy workflows with simple
 *     Membership Settings."*
 *
 * So the harness publishes a policy version that answers three of the four
 * lending questions and leaves the fourth open on purpose — exactly the
 * partially-configured state the business is really in. What that buys is a
 * suite that can prove both halves at once: weekly member loans of one or two
 * months are priceable, approvable and collectable **now**, and a three-month
 * one is refused for the question nobody has answered. Phase 8 is what turns
 * the second into the first for a fresh production installation, and this file
 * is deliberately not that work.
 *
 * ## Its own member
 *
 * `fixtures.memberships.preparing`, enrolled by the seed with six unbroken
 * qualifying months and no loan of any kind. Phase 4 takes a member loan
 * through its whole life, and a member who ends the run holding a cleared
 * loan cannot also be the member whose eligibility panel another spec
 * asserts reads "May borrow".
 */

/**
 * A stamp unique to this run, in letters.
 *
 * Letters, because a person's name may hold only letters, spaces, hyphens,
 * apostrophes and full stops — a fixture that broke that rule would be
 * testing the validator instead of the capture. `SUFFIX` keeps the digits,
 * for the phone number.
 */
const DIGITS_AS_LETTERS = 'abcdefghij';
const SUFFIX = String(Date.now()).slice(-4);
const STAMP = String(Date.now())
  .slice(-6)
  .split('')
  .map((digit) => DIGITS_AS_LETTERS[Number(digit)] ?? 'x')
  .join('');

/** The loan the Secretary prepares in P4-21 and the rest of the file uses. */
let memberLoanId = '';
let memberLoanUrl = '';
let memberLoanNumber = '';

/** What the policy says a member may borrow, read from the database. */
async function assessment(clientId: string): Promise<{
  readonly eligible: string;
  readonly available: string;
  readonly pledged: string;
  readonly max_loan: string;
  readonly multiplier: string;
  readonly months: string;
  readonly required: string;
  readonly blocking: string;
}> {
  return queryHarnessOne(
    `select coalesce(eligible_savings, 0)::text as eligible,
            coalesce(available_savings, 0)::text as available,
            coalesce(pledged_savings, 0)::text as pledged,
            coalesce(max_eligible_loan, 0)::text as max_loan,
            coalesce(multiplier_bps, 0)::text as multiplier,
            coalesce(qualifying_months, 0)::text as months,
            coalesce(months_required, 0)::text as required,
            coalesce(pg_catalog.array_length(blocking_reasons, 1), 0)::text as blocking
       from public.assess_member_loan_eligibility($1)`,
    [clientId],
  );
}

/** The eligibility panel on a member's own record. */
async function openEligibility(page: Page, membershipId: string): Promise<void> {
  await page.goto(`/membership/${membershipId}`);
  await expectNoErrorBoundary(page);
  await expect(page.getByText('Member loan eligibility').first()).toBeVisible();
}

/**
 * Capture a guarantor on an application and take the undertaking.
 *
 * The Member Loans product asks for one, and so does the business floor. A
 * pledge against the member's own savings secures the loan but does not
 * replace the undertaking — `validate_loan_for_approval` refuses a member
 * loan with no guarantor exactly as it refuses an ordinary one, which is the
 * business's rule and not something Phase 4 changes.
 *
 * It is done here on the Phase 4 application workbench, which is worth
 * saying: the screen the phase rebuilt serves a member loan as it serves any
 * other, and this is where that is proved.
 */
async function captureGuarantor(page: Page, applicationHref: string): Promise<void> {
  // The parties are captured on the loan's own Guarantors tab.
  await page.goto(
    applicationHref.endsWith('/guarantors')
      ? applicationHref
      : `${applicationHref}/guarantors`,
  );
  await expectNoErrorBoundary(page);

  await page.getByRole('button', { name: /capture a new guarantor/i }).click();

  await page.getByLabel('Full name').fill(`Mukasa Backer ${STAMP}`);
  await page
    .getByLabel(/^Phone/)
    .fill(`+2567721${String(7000 + (Number(SUFFIX) % 1000)).padStart(5, '0')}`);
  await page.getByLabel('Location').fill('Namugongo');
  await page
    .getByLabel('National Identification Number')
    .fill(`CM${String(Date.now()).slice(-8)}MNOP`.slice(0, 14));
  await page.getByLabel(/Relationship to the borrower/).fill('Fellow member');

  await submitExternalGuarantorCapture(page);
  await expect(page.getByText(/added to this application/i).first()).toBeVisible({
    timeout: 30_000,
  });

  await page.getByRole('button', { name: /take the undertaking/i }).click();
  await page.getByRole('checkbox').first().check();
  await page.getByLabel('Signed as').fill(`Mukasa Backer ${STAMP}`);
  await page.getByLabel('Witness name').fill('Nabirye Sarah');
  await page.getByRole('button', { name: /record the undertaking/i }).click();

  await expect(page.getByText('Undertaking signed').first()).toBeVisible({
    timeout: 30_000,
  });

  /*
    The date of birth the five questions do not ask for.

    `guarantor_age_unknown` refuses the approval of a loan guaranteed by
    somebody whose age the business cannot confirm (F08, `20261221000200`). A
    member loan is no exception, and the control that answers it is the same
    card on the same tab.
  */
  await page
    .getByRole('button', { name: /^Complete .*’s record$/ })
    .first()
    .click();
  const recordForm = page
    .locator('form')
    .filter({ hasText: /Save these details/ })
    .first();
  await recordForm.getByLabel('Date of birth').fill('1985-03-19');
  await recordForm.getByRole('button', { name: /save these details/i }).click();
  await expect(page.getByText('19 Mar 1985').first()).toBeVisible({ timeout: 30_000 });
}

// ===========================================================================
// §11.21 — the counter prepares a member loan
// ===========================================================================

test.describe('the counter prepares a member loan', () => {
  test.use({ storageState: stateFile('secretary') });

  /**
   * §11.21, and decision D10.
   *
   * Until Phase 4 this scenario could not be run at all: `member_loans:create`
   * was withheld from the Secretary/Treasurer, so the role that meets members
   * at the counter could not open the application. Migration
   * `20261204010000` granted it, withholding every capability that *decides*
   * anything — and this is the scenario that shows the grant does what it was
   * granted for.
   */
  test('P4-21 — the Secretary prepares a member loan under valid settings', async ({
    page,
  }) => {
    const clientId = fixtures.memberClients.preparing;
    const truth = await assessment(clientId);

    expect(truth.blocking, 'this member is eligible, which is the premise').toBe('0');
    expect(
      Number(truth.months),
      'and has served the qualifying period',
    ).toBeGreaterThanOrEqual(Number(truth.required));

    // --- the panel on the member's own record ---------------------------
    await openEligibility(page, fixtures.memberships.preparing);

    await expect(page.getByText('May borrow').first()).toBeVisible();

    // The ceiling on the screen is the ceiling the database computed. §9
    // asks for the savings-to-loan multiplier to be verified, and this is
    // that: two readings of one figure, neither of them this test's.
    const ceiling = Number(truth.max_loan).toLocaleString('en-US');
    await expect(page.getByText(ceiling).first()).toBeVisible();

    await evidencePhase4(page, 'p4-21-eligibility-panel');

    // --- the one action the panel offers ---------------------------------
    await page.getByRole('link', { name: /open a member loan application/i }).click();
    await page.waitForURL(/\/member-loans\/new/, { timeout: 30_000 });
    await expectNoErrorBoundary(page);

    // --- the application --------------------------------------------------
    const asked = '150000';
    await page.getByLabel('Amount applied for').fill(asked);
    await page.getByLabel('Loan term').selectOption('1');
    await page
      .getByLabel('Purpose')
      .fill(`Timber for a workshop order, Phase 4 acceptance ${STAMP}.`);

    // The preview is the contract the member is agreeing to, and it is on
    // screen before the button is pressed rather than after it.
    await expect(
      page.getByRole('table', { name: /What the member would owe, month by month/i }),
    ).toBeVisible();

    await evidencePhase4(page, 'p4-21-member-loan-application');

    await page.getByRole('button', { name: /open the application/i }).click();
    await page.waitForURL(/\/loans\/[0-9a-f-]{36}/, { timeout: 30_000 });
    await expectNoErrorBoundary(page);

    memberLoanUrl = new URL(page.url()).pathname;
    memberLoanId = memberLoanUrl.split('/').pop() ?? '';

    // A draft on the member loan product, prepared by the Secretary.
    const row = await queryHarnessOne<{
      readonly status: string;
      readonly loan_number: string;
      readonly principal: string;
      readonly product: string;
      readonly membership: string;
      readonly maker: string;
    }>(
      `select l.status, l.loan_number, l.principal_amount::text as principal,
              pr.product_code as product,
              (l.membership_id is not null)::text as membership,
              coalesce(p.phone, '(none)') as maker
         from public.loans l
         join public.loan_products pr on pr.id = l.loan_product_id
         left join public.profiles p on p.id = l.created_by
        where l.id = $1`,
      [memberLoanId],
    );

    memberLoanNumber = row.loan_number;
    expect(row.status).toBe('draft');
    expect(row.principal).toBe(asked);
    expect(row.product, 'on the member loan product').toBe('ML');
    expect(row.maker, 'prepared by the Secretary — decision D10').toBe(
      fixtures.staff.secretary,
    );

    // And the membership is deliberately *not* named yet. `approve_loan`
    // writes `loans.membership_id` from the client's live membership and
    // freezes it there, so an application cannot assert whose savings it is
    // to be lent against — the decision does. Asserting the null is
    // asserting that control, not describing an omission.
    expect(
      row.membership,
      'a draft does not yet name the membership it is secured on',
    ).toBe('false');

    // And nothing has been pledged: preparing an application commits nobody.
    const pledged = await queryHarnessOne<{ total: string }>(
      `select pg_catalog.count(*)::text as total
         from public.member_loan_savings_pledges where loan_id = $1`,
      [memberLoanId],
    );
    expect(pledged.total, 'no savings are pledged by a draft').toBe('0');

    await evidencePhase4(page, 'p4-21-member-loan-draft');
  });

  /**
   * §11.22. Who is refused, and whether the screen says why.
   *
   * Four refusals, each a different rule of §9's list, each read on the
   * screen the decision would be made on. The reasons are not typed into
   * this test: they are read out of `assess_member_loan_eligibility` — the
   * same function the approval uses — and the screen is then held to every
   * one of them. A refusal the database makes and the screen does not state
   * is the defect this scenario exists to catch.
   */
  test('P4-22 — ineligible members are refused with clear explanations', async ({
    page,
  }) => {
    const cases = [
      {
        what: 'has not saved the qualifying months',
        membershipId: fixtures.memberships.saving,
        evidence: 'p4-22-qualifying-months-not-saved',
      },
      {
        what: 'already has a live loan',
        membershipId: fixtures.memberships.borrowing,
        evidence: 'p4-22-already-has-a-loan',
      },
      {
        what: 'is not an activated membership',
        membershipId: fixtures.memberships.pendingConsent,
        evidence: 'p4-22-membership-not-activated',
      },
    ] as const;

    for (const subject of cases) {
      const member = await queryHarnessOne<{ client_id: string }>(
        `select client_id from public.memberships where id = $1`,
        [subject.membershipId],
      );

      const reasons = await queryHarness<{ reason: string }>(
        `select pg_catalog.unnest(blocking_reasons) as reason
           from public.assess_member_loan_eligibility($1)`,
        [member.client_id],
      );

      expect(
        reasons.length,
        `${subject.what}: the database refuses this member, which is the premise`,
      ).toBeGreaterThan(0);

      await openEligibility(page, subject.membershipId);

      await expect(
        page.getByText('Cannot borrow yet').first(),
        subject.what,
      ).toBeVisible();

      // Every reason the approval would give, on the screen, in its own
      // words rather than summarised into a count.
      for (const { reason } of reasons) {
        await expect(
          page.getByText(reason, { exact: false }).first(),
          `${subject.what}: "${reason.slice(0, 60)}…" is on the screen`,
        ).toBeVisible();
      }

      await expect(
        page.getByRole('link', { name: /open a member loan application/i }),
        `${subject.what}: and no application is offered`,
      ).toHaveCount(0);

      await evidencePhase4(page, subject.evidence);
    }

    // And a client who is not a member at all. The member-loan form, asked
    // for directly, says what is wrong and where the ordinary loan register
    // is — a dead end would be the defect.
    await page.goto(
      `/member-loans/new?client=${fixtures.portalCustomers.secondClientId}`,
    );
    await expectNoErrorBoundary(page);
    await expect(
      page.getByRole('heading', { name: /cannot take a member loan/i }),
    ).toBeVisible();
    await expect(
      page.getByText(/a client may borrow without being a member/i),
    ).toBeVisible();

    await evidencePhase4(page, 'p4-22-not-a-member');
  });
});

// ===========================================================================
// §11.23 — the whole life of a member loan
// ===========================================================================

test.describe('a member loan runs its course', () => {
  test.use({ storageState: stateFile('secretary') });

  test('P4-23a — the Secretary submits it for a decision', async ({ page }) => {
    await page.goto(memberLoanUrl);
    await expectNoErrorBoundary(page);

    // On the member loan product, and that is as much as a draft says: the
    // panel naming the membership it is secured on appears once approval has
    // written `loans.membership_id`, which is the control asserted in P4-21.
    await expect(page.getByText(/Member Loans/).first()).toBeVisible();

    // The one requirement outstanding on it. The Member Loans product asks
    // for a guarantor and the business floor asks for one too, so the
    // workbench refuses the submission until it is there — which is the
    // Phase 4 correction working on a member loan: the requirement is stated
    // with the action beside it.
    // Stated on the loan's own Overview, in the readiness panel, carrying the
    // database's refusal code on the control that resolves it.
    await expect(page.locator('[data-blocker]').first()).toBeVisible();

    await captureGuarantor(page, memberLoanUrl);

    /*
      And the document the member product asks for. 20261221000100 made
      `requires_supporting_documents` a rule, and ML sets it — so until one is
      filed the readiness panel carries a blocker and the submission is
      refused. Filed through the harness connection for the reason P4-05
      records: the upload path needs an object store this harness does not
      run, and what this test is about is the member submission.
    */
    await fileSupportingDocument(memberLoanId);

    await page.goto(memberLoanUrl);
    await expectNoErrorBoundary(page);
    await expect(page.locator('[data-blocker]')).toHaveCount(0);
    await page.getByRole('button', { name: /submit for approval/i }).click();
    await expect(page.getByText(/awaiting approval/i).first()).toBeVisible({
      timeout: 30_000,
    });

    const row = await queryHarnessOne<{ status: string }>(
      `select status from public.loans where id = $1`,
      [memberLoanId],
    );
    expect(row.status).toBe('pending_approval');
  });
});

test.describe('the approver decides the member loan', () => {
  test.use({ storageState: stateFile('owner') });

  test('P4-23b — it is approved, and the savings are pledged', async ({ page }) => {
    const before = await assessment(fixtures.memberClients.preparing);

    await page.goto(memberLoanUrl);
    await expectNoErrorBoundary(page);

    await page.getByRole('button', { name: /^approve/i }).click();
    await page.getByRole('button', { name: /yes, approve this loan/i }).click();

    await expect(
      page.getByText('Approved. The money has not been released yet.').first(),
    ).toBeVisible({ timeout: 30_000 });
    await expectNoErrorBoundary(page);

    // The pledge, and the evidence it can be re-derived from. §9's
    // savings-to-loan multiplier, asserted as arithmetic the database did and
    // recorded rather than as a figure this test computed.
    const pledge = await queryHarnessOne<{
      readonly pledged: string;
      readonly principal: string;
      readonly multiplier: string;
      readonly released: string;
      readonly by: string;
    }>(
      `select pledged_amount::text as pledged, loan_principal::text as principal,
              multiplier_bps::text as multiplier,
              coalesce(released_at::text, '(open)') as released,
              coalesce(p.phone, pledged_by_label) as by
         from public.member_loan_savings_pledges g
         left join public.profiles p on p.id = g.pledged_by
        where g.loan_id = $1`,
      [memberLoanId],
    );

    // And now the loan says what it is secured on, which it could not while
    // it was an application.
    await expect(page.getByText(/Lent against a membership/i).first()).toBeVisible();

    expect(pledge.released, 'the pledge is open while the loan is live').toBe('(open)');
    expect(pledge.by, 'pledged by the approver').toBe(fixtures.staff.owner);
    expect(
      Number(pledge.pledged),
      'the pledge is the principal over the multiplier, rounded up',
    ).toBe(Math.ceil((Number(pledge.principal) * 10_000) / Number(pledge.multiplier)));

    // And the member's capacity has fallen by exactly that.
    //
    // `eligible_savings` is what they have saved and does not move when a
    // loan is written; `pledged_savings` is what is committed and
    // `available_savings` is the difference. The pledge has to show up in
    // the second two and leave the first alone, which is three assertions
    // rather than one because each of them could fail on its own.
    const after = await assessment(fixtures.memberClients.preparing);

    expect(
      after.eligible,
      'what the member has saved is unchanged by lending against it',
    ).toBe(before.eligible);
    expect(
      Number(after.pledged) - Number(before.pledged),
      'the pledge is recorded against their savings',
    ).toBe(Number(pledge.pledged));
    expect(
      Number(before.available) - Number(after.available),
      'and that much is no longer available to secure anything else',
    ).toBe(Number(pledge.pledged));

    await evidencePhase4(page, 'p4-23-member-loan-approved');
  });

  test('P4-23c — and disbursed', async ({ page }) => {
    // Decision A: the drawer has to hold the money. §11 permits SQL for
    // fixture preparation, and there is no capital-injection screen in this
    // product to use instead.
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
      [memberLoanId],
    );

    await page.goto(memberLoanUrl);
    await page.getByRole('button', { name: /^disburse/i }).click();
    await expect(page.getByText('Handing over')).toBeVisible();
    await page.getByRole('button', { name: /the money has been handed over/i }).click();

    await expect(
      page.getByText('Disbursed. The borrower owes the contractual total.'),
    ).toBeVisible({ timeout: 30_000 });

    // Weekly collections, which is the only cadence the policy can schedule.
    const schedule = await queryHarnessOne<{ total: string; frequency: string }>(
      `select (select pg_catalog.count(*)::text from public.loan_installments
                where loan_id = $1) as total,
              (select repayment_frequency from public.loans where id = $1) as frequency`,
      [memberLoanId],
    );
    expect(schedule.frequency).toBe('weekly');
    expect(Number(schedule.total), 'a weekly schedule was generated').toBeGreaterThan(1);

    await evidencePhase4(page, 'p4-23-member-loan-disbursed');
  });
});

test.describe('the member repays', () => {
  test.use({ storageState: stateFile('secretary') });

  test('P4-23d — it is collected in full, closed, and the pledge released', async ({
    page,
  }) => {
    await page.goto(`/payments/new?loanId=${memberLoanId}`);
    await expectNoErrorBoundary(page);
    await page.getByText('Cash', { exact: true }).click();

    const hint = page.getByText(/At least UGX/);
    await expect(hint).toBeVisible();
    const text = (await hint.textContent()) ?? '';
    const settlement = /at most UGX\s*([\d,]+)/.exec(text)?.[1]?.replaceAll(',', '');

    if (settlement === undefined) {
      throw new Error(`Could not read the settlement figure from "${text}".`);
    }

    await page.getByLabel('Amount received').fill(settlement);

    // Said on the form, while the figure is still being typed, rather than on
    // the confirmation after it.
    await expect(page.getByText(/settles the loan in full/i)).toBeVisible();

    await page.getByRole('button', { name: /^continue$/i }).click();
    await expect(page.getByText('Confirm this payment')).toBeVisible();
    await page.getByRole('button', { name: /^record /i }).click();
    await page.waitForURL(/\/payments\/[0-9a-f-]{36}/, { timeout: 30_000 });

    await expect
      .poll(
        async () =>
          (
            await queryHarnessOne<{ status: string }>(
              `select status from public.loans where id = $1`,
              [memberLoanId],
            )
          ).status,
        { timeout: 30_000 },
      )
      .toBe('cleared');

    // The pledge is released when the loan stops being a live obligation,
    // and the member's savings are available to them again.
    const pledge = await queryHarnessOne<{ released: string }>(
      `select coalesce(released_at::text, '(open)') as released
         from public.member_loan_savings_pledges where loan_id = $1`,
      [memberLoanId],
    );
    expect(pledge.released, 'the pledge is released at closure').not.toBe('(open)');

    const owed = await queryHarnessOne<{ outstanding: string }>(
      `select public.loan_total_outstanding($1)::text as outstanding`,
      [memberLoanId],
    );
    expect(owed.outstanding).toBe('0');

    await page.goto(memberLoanUrl);
    await expectNoErrorBoundary(page);
    await expect(page.getByText(memberLoanNumber).first()).toBeVisible();

    await evidencePhase4(page, 'p4-23-member-loan-closed');
  });
});

// ===========================================================================
// §9 — what Phase 4 proves, and what it hands to Phase 8
// ===========================================================================

test.describe('the boundary between Phase 4 and Phase 8', () => {
  test.use({ storageState: stateFile('secretary') });

  /**
   * Not one of the twenty-eight. It is the evidence behind §9's last
   * instruction — *"clearly distinguish Phase 4 workflow readiness from final
   * fresh-install member lending readiness, which depends on Phase 8"* — and
   * it belongs in the suite rather than only in prose, because a sentence in
   * a handover cannot go stale loudly.
   */
  test('P4-M — a term the policy cannot schedule is refused, not priced', async ({
    page,
  }) => {
    await page.goto(`/member-loans/new?client=${fixtures.memberClients.applying}`);
    await expectNoErrorBoundary(page);

    const boundary = fixtures.memberLending.weeklyCadenceMaxMonths;

    // One question of the four is unanswered: what a monthly collection does
    // in a month that has no such day. Until the business answers it, a loan
    // long enough to need that answer cannot be scheduled — and the screen
    // says so instead of quoting terms it could not honour.
    await page.getByLabel('Amount applied for').fill('150000');
    await page.getByLabel('Loan term').selectOption(String(boundary + 1));

    await expect(
      page.getByText(/cannot be scheduled yet/i),
      'the refusal is explained, with the decision that would lift it',
    ).toBeVisible();

    // The question itself, named on the screen rather than referred to.
    await expect(
      page.getByText(/month that has no such day has not been decided/i),
    ).toBeVisible();

    // The cadence is stated as a consequence of the policy rather than as a
    // choice somebody could make differently.
    await expect(
      page.getByText(
        /Weekly up to 2 months and calendar-monthly beyond it, which the programme sets/i,
      ),
    ).toBeVisible();

    // And the screen names the exact decision Phase 8 has to settle, and
    // where it lives. This is §9's *"document exactly what Phase 8 must
    // accomplish"* already answered in the interface, which is why this test
    // asserts it rather than only the handover saying so.
    await expect(
      page.getByText(/does the collection fall on the last day of that month/i),
    ).toBeVisible();
    await expect(page.getByText('repayment_frequencies.month_anchor')).toBeVisible();

    // The figures are still shown — the arithmetic is not what is undecided —
    // and the screen is explicit that the refusal is the database's: *"the
    // database refuses it rather than guessing a date."* So what is asserted
    // is the refusal, stated where the decision is made, and not an absence
    // of numbers.
    await expect(
      page.getByText(/the database refuses it rather than guessing a date/i),
    ).toBeVisible();

    await evidencePhase4(page, 'p4-m-undecided-policy-refuses-a-longer-term');

    // And the shorter term the policy *can* schedule carries no warning at
    // all, on the same screen, with the same figures. This is the
    // distinction §9 asks for, in one scenario: Phase 4 workflow readiness
    // here, Phase 8 fresh-install readiness there.
    await page.getByLabel('Loan term').selectOption(String(boundary));
    await expect(
      page.getByRole('table', { name: /What the member would owe, month by month/i }),
    ).toBeVisible();
    await expect(
      page.getByText(/cannot be scheduled yet/i),
      'a term the policy can schedule is not warned about',
    ).toHaveCount(0);

    await evidencePhase4(page, 'p4-m-a-term-it-can-schedule-is-priced');
  });
});

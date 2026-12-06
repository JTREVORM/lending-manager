import { evidencePhase8 } from './evidence';
import {
  expect,
  expectNoErrorBoundary,
  fixtures,
  queryHarness,
  queryHarnessOne,
  stateFile,
  test,
  waitForHydration,
} from './fixtures';

/**
 * Changing what the business offers its members, in a browser.
 *
 * ## What this suite replaced
 *
 * `membership-policy.write.spec.ts`, which drove the workflow Phase 8 removed:
 * fill a new-version form, create a draft, record an authorized effective
 * date, tick an acknowledgement, approve the version, then put it in force —
 * six acts across three screens, with a seventh for moving existing members.
 * §2 of the brief names those concepts as the ones an ordinary business user
 * must no longer have to handle, so the spec that asserted a business user
 * could handle them has no subject left.
 *
 * What is asserted instead is the workflow §7 asks for, end to end and in
 * exactly that many steps:
 *
 *     Open Membership Settings → Configure rules → Review effects
 *       → Save settings → Relevant functionality becomes available
 *
 * ## Why these assertions need a browser
 *
 * `tests/db/membership-settings.test.ts` proves the database half: that one
 * call mints and freezes a version, that an approved loan is untouched, that a
 * Secretary is refused. None of that can see a Save button that posts the
 * wrong field name, a conditional textarea that never appears, a confirmation
 * checkbox that is rendered but not required, or a refusal that arrives as
 * "unexpected error" because the action swallowed the database's sentence.
 * Those are what this suite is for, and §13 asks for them in a browser.
 *
 * ## What it restores, and what it cannot
 *
 * The browser stack has one seeded database, shared by every spec, and this is
 * the only suite that changes the terms in force. So it puts back what it
 * changed — but it does it the way the business would, because the database
 * will not let it do otherwise:
 *
 *   * **The figures** are saved back through the interface. A save never edits
 *     a version, it mints one, so the row the later specs read is a different
 *     row with the same content. That is the right invariant to restore:
 *     `membership.spec.ts` asserts that the screen agrees with the database
 *     about the undecided rules and the five activity gates, and those are
 *     generated columns. `afterAll` asserts they match the seeded version's.
 *   * **Availability** is a current-state singleton rather than a version, so
 *     it is restored with a plain UPDATE through the harness connection.
 *   * **The version history is not rewound.** `membership_policy_versions`
 *     refuses DELETE at statement level — a savings account is frozen to the
 *     version it was opened under, so removing one would silently re-price
 *     history — and §12 says not to delete financial history. The versions
 *     this suite minted stay on the record, superseded, which is what they
 *     are. A test that fought that guard would be testing a database the
 *     client will never run.
 *
 * The one change that cannot be undone at all is the monthly repayment
 * convention: it is write-once by design, because loans are scheduled against
 * it. So that scenario is not here. It runs on a throwaway installation in
 * `membership-fresh-install.write.spec.ts`, which is also where §9's
 * empty-installation scenarios belong.
 */

test.describe.configure({ mode: 'serial' });

/**
 * What the seeded terms decided, and what they left open.
 *
 * The figures are what this suite changes and puts back. The gates are the
 * invariant later specs depend on, and `afterAll` proves they are intact.
 */
interface SeededTerms extends Record<string, unknown> {
  readonly id: string;
  readonly version: string;
  readonly registration_fee: string;
  readonly member_loan_interest_rate_bps: number;
  readonly member_loan_max_term_months: number;
  readonly member_loan_weekly_cadence_max_months: number;
  readonly qualifying_months_consecutive: boolean | null;
  readonly savings_withdrawal_with_active_loan: string | null;
  readonly interest_basis: string | null;
  readonly interest_method: string | null;
  readonly savings_to_loan_multiplier_bps: number | null;
  readonly medical_benefit_rate_bps: number;
  readonly family_condolence_benefit: string;
  readonly undecided: number;
  readonly is_enrolment_enabled: boolean;
  readonly is_savings_enabled: boolean;
  readonly is_member_lending_enabled: boolean;
  readonly is_benefits_enabled: boolean;
  readonly is_profit_sharing_enabled: boolean;
}

/**
 * What must read the same before and after this suite.
 *
 * The five gates are generated columns, so they answer for themselves. The
 * undecided count is not a column — it is the nine open decisions, counted
 * the way `tests/e2e/harness/seed.mjs` counts them for the manifest that
 * `membership.spec.ts` asserts against. Counted the same way here, so the two
 * cannot drift apart without this failing.
 */
const TERMS_COLUMNS = `registration_fee::text,
    member_loan_interest_rate_bps,
    member_loan_max_term_months,
    member_loan_weekly_cadence_max_months,
    qualifying_months_consecutive,
    savings_withdrawal_with_active_loan,
    interest_basis,
    interest_method,
    savings_to_loan_multiplier_bps,
    medical_benefit_rate_bps,
    family_condolence_benefit::text,
    (select count(*)
       from (values
         (v.interest_basis), (v.interest_method),
         (v.savings_to_loan_multiplier_bps::text),
         (v.qualifying_months_consecutive::text),
         (v.savings_withdrawal_with_active_loan),
         (v.profit_distribution_basis),
         (v.medical_benefit_annual_cap::text),
         (v.medical_benefit_claims_per_year::text),
         (v.benefit_waiting_period_days::text)
       ) as nine(answer)
      where nine.answer is null)::int as undecided,
    is_enrolment_enabled, is_savings_enabled, is_member_lending_enabled,
    is_benefits_enabled, is_profit_sharing_enabled`;

/**
 * The availability switches this suite starts from, whatever ran before it.
 *
 * Set rather than snapshotted, and for a reason worth writing down: the first
 * version of this suite read the switches in `beforeAll` and put them back in
 * `afterAll`, which is correct for a suite that passes and useless for one
 * that does not. A failure halfway through left savings withheld, the restore
 * faithfully preserved that, and every later run then failed in a different
 * place - a counter that is already closed cannot be closed again, so the
 * explanation the test was looking for was never shown.
 *
 * A suite that changes shared state has to begin from a state it chose. This
 * is the state the installation ships in, which is also the state §4 asks
 * for: everything offered except profit sharing, which is not switched on
 * until somebody says how the surplus is divided.
 */
const SHIPPED_AVAILABILITY: Readonly<Record<string, string | boolean | null>> = {
  enrolment_offered: true,
  savings_offered: true,
  member_lending_offered: true,
  benefits_offered: true,
  profit_sharing_offered: false,
  enrolment_withheld_reason: null,
  savings_withheld_reason: null,
  member_lending_withheld_reason: null,
  benefits_withheld_reason: null,
  profit_sharing_withheld_reason:
    'The year-end profit distribution basis has not been decided.',
};

const AVAILABILITY_COLUMNS = Object.keys(SHIPPED_AVAILABILITY);

/** Put the switches where this suite expects to find them. */
async function resetAvailability(): Promise<void> {
  await queryHarness(
    `update public.membership_settings set ${AVAILABILITY_COLUMNS.map(
      (column, index) => `${column} = $${String(index + 1)}`,
    ).join(', ')} where id = 1`,
    AVAILABILITY_COLUMNS.map((column) => SHIPPED_AVAILABILITY[column]),
  );
}

let seeded: SeededTerms;

test.beforeAll(async () => {
  await resetAvailability();

  // And the one *term* this suite deliberately changes in both directions:
  // the profit distribution basis, which §4 says must be answered before
  // profit sharing is switched on. The suite clears it, sets it, and clears
  // it again, so the book has to start from the state the seed leaves it in —
  // undecided — or the undecided count below compares a run against the
  // leftovers of the run before it.
  //
  // Through the harness connection because `beforeAll` has no browser. The
  // permission check inside the function is skipped when `auth.uid()` is
  // null, which is what a direct connection is; every save this suite
  // actually asserts about goes through a signed-in Owner and a button.
  await queryHarness(
    `select public.save_profit_sharing_settings(
              false, null,
              'The year-end profit distribution basis has not been decided.')`,
  );

  seeded = await queryHarnessOne<SeededTerms>(
    `select v.id, v.version, ${TERMS_COLUMNS}
       from public.membership_policy_versions v
      where v.status = 'active'`,
  );
});

test.afterAll(async () => {
  // Availability is current state, not a version, so it goes straight back to
  // the state `beforeAll` set - not to whatever this run happened to leave.
  await resetAvailability();

  // The figures were saved back through the interface by the last test. What
  // is asserted here is the invariant the rest of the browser suite reads:
  // the terms in force decide what the seeded terms decided, and leave open
  // what they left open. A different row, the same book.
  const restored = await queryHarnessOne<SeededTerms>(
    `select v.id, v.version, ${TERMS_COLUMNS}
       from public.membership_policy_versions v
      where v.status = 'active'`,
  );

  for (const column of [
    'registration_fee',
    'member_loan_interest_rate_bps',
    'qualifying_months_consecutive',
    'savings_withdrawal_with_active_loan',
    'interest_basis',
    'interest_method',
    'savings_to_loan_multiplier_bps',
    'medical_benefit_rate_bps',
    'family_condolence_benefit',
    'undecided',
    'is_enrolment_enabled',
    'is_savings_enabled',
    'is_member_lending_enabled',
    'is_benefits_enabled',
    'is_profit_sharing_enabled',
  ] as const) {
    expect(restored[column], `${column} is back where the seed left it`).toEqual(
      seeded[column],
    );
  }
});

/** The section of the settings screen a reader is looking at. */
function section(page: import('@playwright/test').Page, name: string) {
  return page.getByRole('region', { name });
}

/**
 * Wait for a section's Save to have actually happened.
 *
 * Not `getByText(/saved/i)`, which is what this was first written as and
 * which asserted nothing at all: the Savings section explains how "the months
 * a member has saved" are counted, and the lending section says "no approved
 * loan is repriced", so a match was already on the page before the button was
 * pressed. `.first()` resolved to it immediately, every database read that
 * followed raced the server action, and the suite failed in a different place
 * each run.
 *
 * The success message is the one thing on the page that only exists after a
 * save: an `Alert` with `role="status"` whose text is "<Section> settings
 * saved." — so that is what is waited for, inside the section that was saved.
 */
async function expectSaved(region: ReturnType<typeof section>): Promise<void> {
  await expect(
    region.getByRole('status').filter({ hasText: /settings saved/i }),
  ).toBeVisible();
}

// ===========================================================================
test.describe('an Owner changes the terms', () => {
  test.use({ storageState: stateFile('owner') });

  test('offers no draft, no approval and no publishing anywhere on the screen', async ({
    page,
  }) => {
    await page.goto('/membership/settings');
    await expectNoErrorBoundary(page);

    // §2's seven concepts, as a user would meet them: as controls. Each of
    // these was a button on the workflow this screen replaced.
    for (const name of [
      /create the draft/i,
      /save the draft/i,
      /approve/i,
      /publish/i,
      /put .* in force/i,
      /record the date/i,
      /supersede/i,
      /transition/i,
    ]) {
      await expect(page.getByRole('button', { name }), String(name)).toHaveCount(0);
    }

    // And as words. §2's seven concepts, named: a business user configuring
    // the programme should not have to read any of them.
    //
    // "Approve" is deliberately not in this list. The forms say "an approved
    // loan keeps its rate" and "every withdrawal is approved by a Manager",
    // which is §7's other half — the simplification covers business
    // configuration and removes no approval from an individual loan, payment,
    // claim or withdrawal. Those sentences are the brief being followed, not
    // broken, so what is asserted is the vocabulary of the removed workflow
    // rather than the word.
    const forms = page.locator('main form');
    await expect(forms).not.toHaveCount(0);
    await expect(
      forms.getByText(/policy version|\bdraft\b|publish|put in force|transition/i),
    ).toHaveCount(0);

    // What there is instead: one Save per section, and five of them.
    for (const label of [
      'Save general membership settings',
      'Save savings settings',
      'Save member lending settings',
      'Save benefit settings',
      'Save profit sharing settings',
    ]) {
      await expect(page.getByRole('button', { name: label }), label).toBeVisible();
    }

    await evidencePhase8(page, 'p8-10-no-policy-approval-workflow');
  });

  test('says in business words which required decisions are missing', async ({
    page,
  }) => {
    await page.goto('/membership/settings');

    // The harness leaves the monthly convention open, so member lending is
    // the activity with something outstanding. The panel names the setting,
    // and names it the way the form labels it.
    const readiness = section(page, 'What the business is running');
    await expect(readiness).toBeVisible();

    const main = page.locator('main');

    // §5: no raw database field names. Column names and basis-point suffixes
    // are what leak when a refusal or a readiness list is built from the
    // database's own vocabulary, and this is the width of the page.
    const rawNames = await main.evaluate((element) => {
      const text = element.textContent ?? '';
      // Snake-case identifiers and the bps suffix. Hyphenated English and
      // ordinary prose do not match either.
      return [
        ...new Set([
          ...(text.match(/\b[a-z]+_[a-z_]+\b/g) ?? []),
          ...(text.match(/\b\w*_bps\b/g) ?? []),
        ]),
      ];
    });
    expect(rawNames, 'the settings screen shows no database field names').toEqual([]);

    await evidencePhase8(page, 'p8-07-missing-settings-named');
  });

  test('saving a section puts it in force, and the history records the handover', async ({
    page,
  }) => {
    await page.goto('/membership/settings');
    await expectNoErrorBoundary(page);

    const general = section(page, 'General membership');

    // A figure this run owns, so the assertion is about this save rather than
    // about whatever the seed happened to set — and one that is certainly a
    // *change*, which is the part this test turns on.
    //
    // It used to be `5000 + (Date.now() % 900)`, and the harness seeds a
    // registration fee of 5000. One run in nine hundred drew a remainder of
    // nought, typed the fee that was already in force, and failed on the next
    // line: a save that changes nothing publishes nothing and returns the
    // version already in force, which is the documented idempotence of
    // `publish_membership_terms` and the reason an Owner who opens the screen
    // and presses Save does not accumulate versions. The product was right and
    // the test's own figure was wrong. CI drew that value on run
    // 47616350553 — a one-in-nine-hundred flake that would have come back.
    //
    // So the figure is derived from the fee in force rather than from a range
    // that contains it, and it cannot coincide with it.
    const fee = Number(seeded.registration_fee) + 1000 + (Date.now() % 900);

    await general.getByLabel('Registration fee (UGX)').fill(String(fee));
    await general
      .getByRole('button', { name: 'Save general membership settings' })
      .click();

    // One act. The confirmation is a sentence, not a next step.
    await expectSaved(general);
    await expectNoErrorBoundary(page);

    await evidencePhase8(page, 'p8-02-registration-fee-saved');

    // The database: a new version, in force, carrying the figure — and the
    // seeded one superseded with no gap and no overlap between them.
    const now = await queryHarnessOne<{
      id: string;
      registration_fee: string;
      in_force_from: string;
      approved_at: string | null;
      approved_by_label: string | null;
      supersedes_id: string | null;
    }>(
      `select id, registration_fee::text, in_force_from, approved_at,
              approved_by_label, supersedes_id
         from public.membership_policy_versions where status = 'active'`,
    );

    expect(Number(now.registration_fee)).toBe(fee);
    expect(now.id, 'a save mints a version rather than editing one').not.toBe(seeded.id);
    expect(now.supersedes_id).toBe(seeded.id);
    // Approved and attributed without anybody being asked to approve
    // anything: §7 removes the step, not the record.
    expect(now.approved_at).not.toBeNull();
    expect(now.approved_by_label).not.toBeNull();

    const retired = await queryHarnessOne<{
      status: string;
      in_force_until: string | null;
    }>(
      'select status, in_force_until from public.membership_policy_versions where id = $1',
      [seeded.id],
    );
    expect(retired.status).toBe('superseded');
    // Gapless: the moment one set of terms ended is the moment the next
    // began, so "which terms governed this transaction" has one answer.
    expect(retired.in_force_until).toEqual(now.in_force_from);

    // §8: a complete audit trail, naming the officer and the section.
    const audit = await queryHarnessOne<{
      actor_label: string | null;
      metadata: { readonly section?: string };
    }>(
      `select actor_label, metadata from public.audit_log
        where action = 'membership_settings.saved'
        order by occurred_at desc limit 1`,
    );
    expect(audit.actor_label).not.toBeNull();
    expect(audit.metadata.section).toBe('general');

    // And the history screen reads the handover back.
    await page.goto('/membership/policies');
    await expectNoErrorBoundary(page);
    await expect(
      page.getByRole('heading', { name: 'In force', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Previous terms', exact: true }),
    ).toBeVisible();
  });

  test('a refusal arrives in the business’s own words, on the field it is about', async ({
    page,
  }) => {
    await page.goto('/membership/settings');

    const lending = section(page, 'Member lending');

    // Weekly collection cannot run longer than the longest loan: a boundary
    // the database states as a sentence rather than a constraint name.
    await lending.getByLabel('Longest member loan (months)').fill('5');
    await lending.getByLabel('Weekly collection up to (months)').fill('9');
    await lending.getByRole('button', { name: 'Save member lending settings' }).click();

    // Not "unexpected error", and not a constraint name.
    const refusal = lending.getByRole('alert').first();
    await expect(refusal).toBeVisible();
    await expect(refusal).not.toContainText(/unexpected|constraint|violat|P0001|23514/i);
    await expect(lending.getByText(/weekly/i).first()).toBeVisible();
    await expectNoErrorBoundary(page);

    // Nothing was saved: a refused section leaves the terms alone.
    const active = await queryHarnessOne<{
      member_loan_weekly_cadence_max_months: number;
    }>(
      `select member_loan_weekly_cadence_max_months
         from public.membership_policy_versions where status = 'active'`,
    );
    expect(active.member_loan_weekly_cadence_max_months).not.toBe(9);
  });

  test('sets all five of the decisions the brief requires, from this one screen', async ({
    page,
  }) => {
    // §5's five, each moved to its other answer so the screen is shown to be
    // setting them rather than displaying what the seed happened to choose.
    // The last test in this suite puts them back.
    await page.goto('/membership/settings');
    await expectNoErrorBoundary(page);
    await waitForHydration(page, 'select[name="qualifyingMonthsConsecutive"]');

    const savings = section(page, 'Savings');
    await savings
      .getByLabel('Must qualifying months run consecutively?')
      .selectOption('yes');
    await savings
      .getByLabel('Withdrawing savings while a member loan is outstanding')
      .selectOption('blocked');
    await savings.getByRole('button', { name: 'Save savings settings' }).click();
    await expectSaved(savings);

    const lending = section(page, 'Member lending');
    await lending.getByLabel('How often the rate is charged').selectOption('per_loan');
    await lending.getByLabel('What the rate is charged on').selectOption('flat');
    await lending
      .getByLabel('How much a member may borrow against their savings (times)')
      .fill('3');
    await lending.getByRole('button', { name: 'Save member lending settings' }).click();
    await expectSaved(lending);
    await expectNoErrorBoundary(page);

    const answered = await queryHarnessOne<{
      qualifying_months_consecutive: boolean | null;
      savings_withdrawal_with_active_loan: string | null;
      interest_basis: string | null;
      interest_method: string | null;
      savings_to_loan_multiplier_bps: number | null;
    }>(
      `select qualifying_months_consecutive, savings_withdrawal_with_active_loan,
              interest_basis, interest_method, savings_to_loan_multiplier_bps
         from public.membership_policy_versions where status = 'active'`,
    );

    expect(answered).toEqual({
      qualifying_months_consecutive: true,
      savings_withdrawal_with_active_loan: 'blocked',
      interest_basis: 'per_loan',
      interest_method: 'flat',
      savings_to_loan_multiplier_bps: 30_000,
    });

    // And read back as the business's words, not as the five column values.
    // §5: no raw database field names shown to an ordinary user. What the
    // Owner sees is the control with their answer chosen in it, so the
    // assertion is on the chosen option's own text — `per_loan` is in the
    // markup, as every HTML select's value is, and nowhere a reader looks.
    await page.reload();
    await waitForHydration(page, 'select[name="interestBasis"]');

    for (const [control, chosen] of [
      ['interestBasis', 'Once per loan'],
      ['interestMethod', 'Flat on the original principal'],
      ['savingsWithdrawalWithActiveLoan', 'Blocked while a member loan is active'],
    ] as const) {
      await expect(
        page.locator(`select[name="${control}"] option:checked`),
        control,
      ).toHaveText(chosen);
    }

    await evidencePhase8(page, 'p8-06-five-required-decisions-set');
  });

  test('saves the benefit settings, and says what they open', async ({ page }) => {
    await page.goto('/membership/settings');
    await expectNoErrorBoundary(page);

    const benefits = section(page, 'Membership benefits');

    await benefits.getByLabel('Medical benefit share of the bill (%)').fill('7');
    await benefits.getByLabel('Family condolence payment (UGX)').fill('120000');
    await benefits.getByRole('button', { name: 'Save benefit settings' }).click();
    await expectSaved(benefits);
    await expectNoErrorBoundary(page);

    const saved = await queryHarnessOne<{
      medical_benefit_rate_bps: number;
      family_condolence_benefit: string;
    }>(
      `select medical_benefit_rate_bps, family_condolence_benefit::text
         from public.membership_policy_versions where status = 'active'`,
    );
    expect(saved.medical_benefit_rate_bps).toBe(700);
    expect(Number(saved.family_condolence_benefit)).toBe(120_000);

    // §9: the reader is told what is now available rather than left to guess.
    const readiness = section(page, 'What the business is running');
    await expect(
      readiness.getByRole('listitem').filter({ hasText: 'Benefit payments' }),
    ).toContainText('Available');

    await evidencePhase8(page, 'p8-05-benefit-settings-saved');
  });

  test('names the field a refusal is about, and keeps what was typed beside it', async ({
    page,
  }) => {
    // Two §13 scenarios in one submission, because they are the same moment:
    // the explanation has to be attached to the control it is about, and the
    // valid answers typed alongside it have to survive. A settings screen
    // with thirty controls that empties itself on a refusal costs an Owner the
    // whole page for one mistake.
    await page.goto('/membership/settings');
    await expectNoErrorBoundary(page);
    await waitForHydration(page, 'select[name="interestBasis"]');

    const lending = section(page, 'Member lending');

    const rate = lending.getByLabel('Member loan interest rate (%)');
    const term = lending.getByLabel('Longest member loan (months)');
    const weekly = lending.getByLabel('Weekly collection up to (months)');

    await rate.fill('6.5');
    await term.fill('5');
    await lending.getByLabel('How often the rate is charged').selectOption('per_month');
    await weekly.fill('9');

    await lending.getByRole('button', { name: 'Save member lending settings' }).click();

    // The refusal is on the control it is about, announced, and the control is
    // marked invalid rather than only tinted.
    await expect(weekly).toHaveAttribute('aria-invalid', 'true');
    const described = await weekly.getAttribute('aria-describedby');
    expect(described).not.toBeNull();
    await expect(
      page.locator(`#${(described ?? '').split(' ').at(-1) ?? 'none'}`),
    ).toHaveText(/weekly/i);

    // And nothing else on the form is marked, because nothing else was wrong.
    // `Input` sets the attribute only when there is something to mark, so a
    // valid control carries none at all.
    expect(await rate.getAttribute('aria-invalid')).toBeNull();

    await evidencePhase8(page, 'p8-08-refusal-names-the-field-and-keeps-the-rest');

    // What was typed is still there — including the select, which is the one
    // React empties on its own after a Server Action settles.
    await expect(rate).toHaveValue('6.5');
    await expect(term).toHaveValue('5');
    await expect(weekly).toHaveValue('9');
    await expect(lending.getByLabel('How often the rate is charged')).toHaveValue(
      'per_month',
    );

    // Correcting the one field it complained about is enough.
    await weekly.fill('4');
    await lending.getByRole('button', { name: 'Save member lending settings' }).click();
    await expectSaved(lending);

    const saved = await queryHarnessOne<{
      member_loan_interest_rate_bps: number;
      member_loan_weekly_cadence_max_months: number;
    }>(
      `select member_loan_interest_rate_bps, member_loan_weekly_cadence_max_months
         from public.membership_policy_versions where status = 'active'`,
    );
    expect(saved.member_loan_interest_rate_bps).toBe(650);
    expect(saved.member_loan_weekly_cadence_max_months).toBe(4);
  });

  test('withdrawing something in use explains what, and requires confirmation', async ({
    page,
  }) => {
    await page.goto('/membership/settings');

    // The availability switch is controlled by React state, so it has to be
    // hydrated before it is clicked. See `waitForHydration`.
    await waitForHydration(page, 'input[name="savingsOffered"]');

    const savings = section(page, 'Savings');

    // The seeded book has open savings accounts, so turning savings off is a
    // change with consequences for people who are already saving.
    await savings.getByRole('checkbox', { name: 'Taking member savings' }).uncheck();

    await expect(savings.getByText(/This is in use/i)).toBeVisible();
    // What is in use, in figures — and what closing it does and does not do.
    // A member's balance stays owed to them: §8 forbids a settings change
    // reaching money already recorded, and the sentence must not claim
    // otherwise.
    await expect(savings.getByText(/savings account/i).first()).toBeVisible();
    await expect(
      savings.getByText(/balances stay owed|still ask for theirs/i).first(),
    ).toBeVisible();

    await savings
      .getByLabel('What should people be told?')
      .fill('Savings are paused while the committee reviews the minimum.');

    // The explicit authorized confirmation §8 asks for. Saving without it is
    // refused rather than quietly accepted.
    await savings.getByRole('button', { name: 'Save savings settings' }).click();
    await expect(savings.getByRole('alert').first()).toBeVisible();

    const stillOffered = await queryHarnessOne<{ savings_offered: boolean }>(
      'select savings_offered from public.membership_settings where id = 1',
    );
    expect(stillOffered.savings_offered, 'refused, not saved').toBe(true);

    await evidencePhase8(page, 'p8-03-withdrawal-needs-confirmation');

    // Confirmed, and now it saves.
    await savings.getByRole('checkbox', { name: /I understand/i }).check();
    await savings.getByRole('button', { name: 'Save savings settings' }).click();
    await expectSaved(savings);
    await expectNoErrorBoundary(page);

    const withheld = await queryHarnessOne<{
      savings_offered: boolean;
      savings_withheld_reason: string | null;
    }>(
      'select savings_offered, savings_withheld_reason from public.membership_settings where id = 1',
    );
    expect(withheld.savings_offered).toBe(false);
    expect(withheld.savings_withheld_reason).toContain('committee');
  });

  test('a withheld activity reads as a decision, not as a fault', async ({ page }) => {
    // Continues from the test above: savings is off, with a reason.
    await page.goto('/savings');
    await expectNoErrorBoundary(page);

    // §9: the business's own sentence, and nothing suggesting a broken system.
    await expect(page.getByText(/committee reviews the minimum/i).first()).toBeVisible();
    await expect(page.getByText(/error|failed|unavailable|try again/i)).toHaveCount(0);

    await evidencePhase8(page, 'p8-25-withheld-activity-is-a-decision');
  });

  test('re-opening it clears the explanation and restores the counter', async ({
    page,
  }) => {
    await page.goto('/membership/settings');

    await waitForHydration(page, 'input[name="savingsOffered"]');

    const savings = section(page, 'Savings');
    await savings.getByRole('checkbox', { name: 'Taking member savings' }).check();
    await savings.getByRole('button', { name: 'Save savings settings' }).click();
    await expectSaved(savings);

    const reopened = await queryHarnessOne<{
      savings_offered: boolean;
      savings_withheld_reason: string | null;
    }>(
      'select savings_offered, savings_withheld_reason from public.membership_settings where id = 1',
    );
    expect(reopened.savings_offered).toBe(true);
    // A stale explanation on a reopened counter is worse than none.
    expect(reopened.savings_withheld_reason).toBeNull();

    await page.goto('/savings');
    await expectNoErrorBoundary(page);
    await expect(page.getByText(/committee reviews the minimum/i)).toHaveCount(0);
  });

  test('profit sharing cannot be switched on without saying how it is worked out', async ({
    page,
  }) => {
    await page.goto('/membership/settings');

    await waitForHydration(page, 'input[name="profitSharingOffered"]');

    const profit = section(page, 'Profit sharing');

    // The premise first, through the interface, because the terms are
    // append-only: once any run chooses a basis it stays on the record until
    // somebody clears it, and a test that assumed the seed's answer would
    // pass once and then quietly assert nothing.
    //
    // Clearing it is a scenario in its own right: §4 says profit sharing must
    // not be enabled without defined business rules, and the business
    // withdrawing the rule it had is the other direction of that.
    await profit.getByLabel('How the share is worked out').selectOption('');
    await profit.getByRole('checkbox', { name: 'Sharing profit with members' }).uncheck();
    await profit
      .getByLabel('What should people be told?')
      .fill('The committee has not set a basis for sharing the surplus.');
    await profit.getByRole('button', { name: 'Save profit sharing settings' }).click();
    await expectSaved(profit);

    const cleared = await queryHarnessOne<{ profit_distribution_basis: string | null }>(
      `select profit_distribution_basis from public.membership_policy_versions
        where status = 'active'`,
    );
    expect(cleared.profit_distribution_basis).toBeNull();

    // §4: not silently enabled without defined business rules.
    await page.reload();
    await waitForHydration(page, 'input[name="profitSharingOffered"]');

    await profit.getByRole('checkbox', { name: 'Sharing profit with members' }).check();
    await profit.getByRole('button', { name: 'Save profit sharing settings' }).click();

    await expect(profit.getByRole('alert').first()).toBeVisible();
    const refused = await queryHarnessOne<{ profit_sharing_offered: boolean }>(
      'select profit_sharing_offered from public.membership_settings where id = 1',
    );
    expect(refused.profit_sharing_offered).toBe(false);

    // With the basis named, it saves — and the basis is chosen from the
    // company's options in words, not typed as a database value.
    await profit
      .getByLabel('How the share is worked out')
      .selectOption({ label: 'In proportion to savings held' });
    await profit.getByRole('button', { name: 'Save profit sharing settings' }).click();
    await expectSaved(profit);
    await expectNoErrorBoundary(page);

    const enabled = await queryHarnessOne<{
      profit_sharing_offered: boolean;
      profit_distribution_basis: string | null;
    }>(
      `select s.profit_sharing_offered, v.profit_distribution_basis
         from public.membership_settings s
         cross join public.membership_policy_versions v
        where s.id = 1 and v.status = 'active'`,
    );
    expect(enabled.profit_sharing_offered).toBe(true);
    expect(enabled.profit_distribution_basis).toBe('pro_rata_savings');
  });

  test('changing the rate does not reprice a loan already approved', async ({ page }) => {
    // §8, through the interface this time: the figures and every installment
    // of a running member loan, before and after an Owner changes the terms
    // those figures came from.
    const columns =
      'interest_rate_bps, interest_method, interest_basis, loan_term_months,' +
      ' repayment_frequency, total_interest::text, total_expected_repayment::text';

    const before = await queryHarnessOne<Record<string, unknown>>(
      `select ${columns} from public.loans where id = $1`,
      [fixtures.memberLoans.active],
    );
    const scheduleBefore = await queryHarness<Record<string, unknown>>(
      `select installment_number, due_date, scheduled_principal::text,
              scheduled_interest::text, expected_amount::text
         from public.loan_installments where loan_id = $1
        order by installment_number`,
      [fixtures.memberLoans.active],
    );
    expect(scheduleBefore.length).toBeGreaterThan(0);

    await page.goto('/membership/settings');

    const lending = section(page, 'Member lending');
    await lending.getByLabel('Member loan interest rate (%)').fill('9');
    await lending.getByRole('button', { name: 'Save member lending settings' }).click();
    await expectSaved(lending);
    await expectNoErrorBoundary(page);

    // The new terms are in force for applications taken from now on.
    const active = await queryHarnessOne<{ member_loan_interest_rate_bps: number }>(
      `select member_loan_interest_rate_bps
         from public.membership_policy_versions where status = 'active'`,
    );
    expect(active.member_loan_interest_rate_bps).toBe(900);

    // And the agreement already made is exactly as it was.
    const after = await queryHarnessOne<Record<string, unknown>>(
      `select ${columns} from public.loans where id = $1`,
      [fixtures.memberLoans.active],
    );
    expect(after).toEqual(before);

    const scheduleAfter = await queryHarness<Record<string, unknown>>(
      `select installment_number, due_date, scheduled_principal::text,
              scheduled_interest::text, expected_amount::text
         from public.loan_installments where loan_id = $1
        order by installment_number`,
      [fixtures.memberLoans.active],
    );
    expect(scheduleAfter).toEqual(scheduleBefore);

    await page.goto('/loans/' + fixtures.memberLoans.active);
    await evidencePhase8(page, 'p8-21-approved-loan-keeps-its-terms');
  });

  test('and the figures go back the way they came: by saving them', async ({ page }) => {
    // Not a teardown so much as the last scenario. §8 asks that a change
    // affecting future applications be distinguishable from one reaching
    // existing members, and this is that distinction demonstrated from the
    // other direction: the terms can be moved back, nothing that already
    // happened moves with them, and the way to do it is the same single Save.
    await page.goto('/membership/settings');
    await expectNoErrorBoundary(page);

    const general = section(page, 'General membership');
    await general
      .getByLabel('Registration fee (UGX)')
      .fill(String(Number(seeded.registration_fee)));
    await general
      .getByRole('button', { name: 'Save general membership settings' })
      .click();
    await expectSaved(general);

    const benefits = section(page, 'Membership benefits');
    await benefits
      .getByLabel('Medical benefit share of the bill (%)')
      .fill(String(seeded.medical_benefit_rate_bps / 100));
    await benefits
      .getByLabel('Family condolence payment (UGX)')
      .fill(String(Number(seeded.family_condolence_benefit)));
    await benefits.getByRole('button', { name: 'Save benefit settings' }).click();
    await expectSaved(benefits);

    // The two savings decisions go back to unanswered, which is a real answer
    // on this screen: "Not chosen yet" is the first option, and choosing it
    // is how an Owner reopens a decision rather than leaving a stale one.
    await waitForHydration(page, 'select[name="qualifyingMonthsConsecutive"]');
    const savings = section(page, 'Savings');
    await savings
      .getByLabel('Must qualifying months run consecutively?')
      .selectOption(
        seeded.qualifying_months_consecutive === null
          ? ''
          : seeded.qualifying_months_consecutive
            ? 'yes'
            : 'no',
      );
    await savings
      .getByLabel('Withdrawing savings while a member loan is outstanding')
      .selectOption(seeded.savings_withdrawal_with_active_loan ?? '');
    await savings.getByRole('button', { name: 'Save savings settings' }).click();
    await expectSaved(savings);

    const lending = section(page, 'Member lending');
    await lending
      .getByLabel('Member loan interest rate (%)')
      .fill(String(seeded.member_loan_interest_rate_bps / 100));
    await lending
      .getByLabel('Longest member loan (months)')
      .fill(String(seeded.member_loan_max_term_months));
    await lending
      .getByLabel('Weekly collection up to (months)')
      .fill(String(seeded.member_loan_weekly_cadence_max_months));
    await lending
      .getByLabel('How much a member may borrow against their savings (times)')
      .fill(
        seeded.savings_to_loan_multiplier_bps === null
          ? ''
          : String(seeded.savings_to_loan_multiplier_bps / 10_000),
      );
    await lending
      .getByLabel('How often the rate is charged')
      .selectOption(seeded.interest_basis ?? '');
    await lending
      .getByLabel('What the rate is charged on')
      .selectOption(seeded.interest_method ?? '');
    await lending.getByRole('button', { name: 'Save member lending settings' }).click();
    await expectSaved(lending);

    await waitForHydration(page, 'input[name="profitSharingOffered"]');
    const profit = section(page, 'Profit sharing');
    await profit.getByRole('checkbox', { name: 'Sharing profit with members' }).uncheck();
    await profit
      .getByLabel('What should people be told?')
      .fill('The committee has not set a basis for sharing the surplus.');
    await profit.getByLabel('How the share is worked out').selectOption('');
    await profit.getByRole('button', { name: 'Save profit sharing settings' }).click();
    await expectSaved(profit);
    await expectNoErrorBoundary(page);

    // `afterAll` asserts the generated gates agree with the seeded version.
    // This asserts the thing a browser can see that it cannot: the screen now
    // says what it said before anybody touched it.
    await page.reload();
    const readiness = section(page, 'What the business is running');
    await expect(
      readiness.getByRole('listitem').filter({ hasText: 'Year-end profit sharing' }),
    ).not.toContainText('Available');
  });
});

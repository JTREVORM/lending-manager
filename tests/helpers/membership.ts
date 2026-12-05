import { query, queryOne } from './db';

/**
 * Make a pending membership activatable.
 *
 * Polytos Phase 2 added two preconditions to `pending -> active`
 * (ADR-050): the registration fee must have reached the ledger unreversed,
 * and a **verified** acceptance of the member's own policy version must
 * exist. Both are enforced inside `memberships_guard_transition`, so they
 * bind every caller — including the table owner these fixtures run as.
 *
 * The Phase 1 lifecycle tests are about the lifecycle, not about enrolment.
 * They were written when activation needed only the capability, and their own
 * comments said Phase 2 would add these. This is that addition: it satisfies
 * the preconditions the way a real enrolment does — through
 * `record_membership_fee`, which posts a journal, and through an acceptance
 * the guard verifies — so the tests keep asserting what they always asserted
 * without any rule being relaxed to let them.
 *
 * Returns the receipt id, for tests that then want to reverse it.
 */
export async function satisfyActivationPreconditions(
  membershipId: string,
  witnessProfileId: string,
): Promise<string> {
  const receipt = await queryOne<{ id: string }>(
    `select public.record_membership_fee(
              $1,
              (select v.registration_fee
                 from public.membership_policy_versions v
                 join public.memberships m on m.policy_version_id = v.id
                where m.id = $1),
              'cash', null, gen_random_uuid()) as id`,
    [membershipId],
  );

  await query(
    `insert into public.membership_terms_acceptances
       (membership_id, policy_version_id, accepted_at, signature_name,
        consent_method, witness_profile_id)
     select $1, m.policy_version_id, pg_catalog.now(), c.full_name,
            'witnessed_in_branch', $2
       from public.memberships m
       join public.clients c on c.id = m.client_id
      where m.id = $1
     on conflict (membership_id, policy_version_id) do nothing`,
    [membershipId, witnessProfileId],
  );

  // Decision A. The fee is cash over the counter, so it carries a
  // restriction; a fixture standing in for a branch that took it counts it.
  const { confirmRecordedReceipts } = await import('./db');
  await confirmRecordedReceipts();

  return receipt.id;
}

/**
 * Enrol a client and leave the membership `active`, the way the counter does.
 *
 * A convenience over `enrol_member` for fixtures that need a member rather
 * than an enrolment: it goes through the same function the application calls,
 * so a fixture cannot drift into a state the product cannot produce.
 */
export async function enrolMember(
  clientId: string,
  witnessProfileId: string,
  options: {
    readonly initialDeposit?: number;
    readonly paymentMethod?: string;
  } = {},
): Promise<{ readonly membershipId: string; readonly savingsAccountId: string | null }> {
  const row = await queryOne<{ id: string }>(
    `select public.enrol_member(
              $1, $2, null, 'witnessed_in_branch',
              (select full_name from public.clients where id = $1),
              gen_random_uuid(), null, $3, null,
              -- Cast: an uncast NULL for the deposit leaves both its own
              -- parameter and the key expression below untyped.
              $4::bigint, null,
              case when $4::bigint is null then null else gen_random_uuid() end,
              null) as id`,
    [
      clientId,
      options.paymentMethod ?? 'cash',
      witnessProfileId,
      options.initialDeposit ?? null,
    ],
  );

  // Decision A. `enrol_member` takes the registration fee — and, when one is
  // given, an opening deposit — over the counter in cash, so both reach the
  // till carrying a confirmation restriction. A fixture standing in for a
  // branch that physically received and counted the money confirms it here,
  // so that suites whose subject is membership, benefits or meetings have a
  // till they can spend from rather than a till of unconfirmed receipts.
  const { confirmRecordedReceipts } = await import('./db');
  await confirmRecordedReceipts();

  const account = await query<{ id: string }>(
    `select id from public.savings_accounts where membership_id = $1`,
    [row.id],
  );

  return { membershipId: row.id, savingsAccountId: account[0]?.id ?? null };
}

/**
 * A membership policy version with the savings rules decided, in force today.
 *
 * The seeded version 1.0 is an unapproved draft with all nine rules open, so
 * savings never open under it. Tests that need a working savings module need
 * a version that answers the savings questions — and saying which answers a
 * fixture chose, in the fixture, is better than a migration quietly choosing
 * them for the whole system.
 */
export async function publishTestPolicy(options: {
  readonly version: string;
  /** Days before the business date. Each version needs its own day. */
  readonly effectiveDaysAgo: number;
  readonly qualifyingMonthsConsecutive?: boolean;
  readonly withdrawalRule?: 'allowed' | 'blocked' | 'above_pledged';
  readonly registrationFee?: number;
  readonly monthlyMinimum?: number;
  /**
   * Polytos Phase 3, the three decisions member lending waits on.
   *
   * All three default to **undecided**, deliberately. A fixture that silently
   * opened member lending would make every test that depends on it being shut
   * pass for the wrong reason, and there are more of those than there are
   * tests of lending itself. A test that wants a priced member loan says so,
   * in the test, and the TEST ONLY label on the version it publishes says the
   * figures are the fixture's rather than the client's.
   */
  readonly interestBasis?: 'per_month' | 'per_loan' | null;
  readonly interestMethod?: 'flat' | 'reducing_balance_monthly' | null;
  readonly savingsToLoanMultiplierBps?: number | null;
  /**
   * Polytos Phase 4, the three decisions benefits wait on — plus the annual
   * period, which Phase 4 found and which is not one of the client's nine.
   *
   * All four default to **undecided**, for the same reason the lending three
   * do: a fixture that silently opened benefits would make every test that
   * depends on them being shut pass for the wrong reason, and there are more
   * of those than there are tests of benefits themselves. A test that wants
   * an assessable claim says so, in the test.
   */
  readonly medicalAnnualCap?: number | null;
  readonly medicalClaimsPerYear?: number | null;
  readonly benefitWaitingPeriodDays?: number | null;
  readonly medicalYearBasis?: 'calendar_year' | 'enrolment_anniversary' | null;
  /**
   * The policy update's two reshaped benefit decisions.
   *
   * Both **derive from the older option by default**, so every test written
   * before the update keeps working unchanged and keeps meaning what it meant:
   *
   *   - passing `medicalAnnualCap` implies `medicalCapMode: 'amount'`, because
   *     a cap amount is only meaningful under that mode. A test that wants the
   *     other arm — the claim count as the whole limit — passes
   *     `medicalCapMode: 'no_separate_cap'` and no amount;
   *   - passing `benefitWaitingPeriodDays` implies
   *     `benefitQualificationBasis: 'waiting_period_days'`. A test of the
   *     client's own rule passes `'savings_qualifying_months'` and no days.
   *
   * Neither is defaulted into a *decision*: with both older options absent,
   * both of these stay NULL and every benefit gate stays shut.
   */
  readonly medicalCapMode?: 'amount' | 'no_separate_cap' | null;
  readonly benefitQualificationBasis?:
    'waiting_period_days' | 'savings_qualifying_months' | null;
  /**
   * Rule 12 and rule 15, which the client answered outright.
   *
   * These default to the client's own figures rather than to undecided,
   * because — unlike the nine — there is no arm of either to leave open: three
   * confirmations and UGX 5,000 are what the client said. The TEST ONLY label
   * on the version still says the figures are the fixture's. A test of the
   * undecided state passes `null` explicitly.
   */
  readonly deathConfirmationsRequired?: number | null;
  readonly meetingAbsenceFine?: number | null;
  /**
   * Defaults to `active`. Pass `superseded` for a historical version a test
   * needs to point at: `membership_policy_versions_one_active` allows exactly
   * one version in force, so a fixture that wants a second version has to say
   * which of the two is the live one, and saying it here is clearer than
   * inserting it live and immediately retiring it.
   */
  readonly status?: 'draft' | 'active' | 'superseded';
}): Promise<string> {
  const row = await queryOne<{ id: string }>(
    `insert into public.membership_policy_versions
       (version, title, effective_from, status, approved_at, approved_by_label,
        registration_fee, monthly_savings_minimum, savings_qualifying_months,
        member_loan_interest_rate_bps, member_loan_max_term_months,
        member_loan_weekly_cadence_max_months, non_member_loan_max_term_months,
        medical_benefit_rate_bps, medical_benefit_min_admission_days,
        family_condolence_benefit, member_bereavement_benefit,
        qualifying_months_consecutive, savings_withdrawal_with_active_loan,
        interest_basis, interest_method, savings_to_loan_multiplier_bps,
        medical_benefit_annual_cap, medical_benefit_claims_per_year,
        benefit_waiting_period_days, medical_benefit_year_basis,
        medical_benefit_cap_mode, benefit_qualification_basis,
        death_confirmations_required, meeting_absence_fine,
        in_force_from, in_force_until)
     values ($1, $2, (public.business_date() - $3::int), $8,
             pg_catalog.now(), 'test fixture',
             $4, $5, 6, 500, 5, 2, 3, 500, 1, 100000, 200000, $6, $7,
             $9, $10, $11::int,
             $12::bigint, $13::smallint, $14::smallint, $15,
             $16, $17, $18::smallint, $19::bigint,
             -- Polytos Phase 8. The interval has to match the status, which
             -- membership_policy_in_force_matches_status holds: a draft has
             -- none, an active version has a start, a superseded one has both.
             -- Dated from effective_from, so a fixture asking for a version
             -- that took effect ten days ago gets one whose in-force interval
             -- says so too.
             case $8
               when 'draft' then null
               else (public.business_date() - $3::int)::timestamptz
             end,
             case $8
               when 'superseded'
                 then (public.business_date() - $3::int)::timestamptz
                        + interval '1 microsecond'
               else null
             end)
     returning id`,
    [
      options.version,
      `TEST ONLY policy ${options.version}`,
      options.effectiveDaysAgo,
      options.registrationFee ?? 5000,
      options.monthlyMinimum ?? 50000,
      options.qualifyingMonthsConsecutive ?? false,
      options.withdrawalRule ?? 'allowed',
      options.status ?? 'active',
      options.interestBasis ?? null,
      options.interestMethod ?? null,
      options.savingsToLoanMultiplierBps ?? null,
      options.medicalAnnualCap ?? null,
      options.medicalClaimsPerYear ?? null,
      options.benefitWaitingPeriodDays ?? null,
      options.medicalYearBasis ?? null,
      // Derived, so an older test's intent carries over exactly.
      options.medicalCapMode ??
        (options.medicalAnnualCap === undefined || options.medicalAnnualCap === null
          ? null
          : 'amount'),
      options.benefitQualificationBasis ??
        (options.benefitWaitingPeriodDays === undefined ||
        options.benefitWaitingPeriodDays === null
          ? null
          : 'waiting_period_days'),
      options.deathConfirmationsRequired === undefined
        ? 3
        : options.deathConfirmationsRequired,
      options.meetingAbsenceFine === undefined ? 5000 : options.meetingAbsenceFine,
    ],
  );
  return row.id;
}

/**
 * Open the `monthly` cadence for a test, with an anchor it chooses.
 *
 * The seeded row is inactive with `month_anchor` NULL, because what a monthly
 * collection does in a month that has no such day is a business decision
 * nobody has made. A test that needs calendar-monthly scheduling decides it
 * **in the test**, which is the point: the convention a test proves is the
 * fixture's, not a default the system adopted on the client's behalf.
 *
 * The anchor is write-once by trigger, so this can set it and never change it.
 * `resetMonthlyCadence` exists for the tests that need the other convention,
 * and uses the documented owner-level exemption the same way
 * `forcePolicyStatus` does.
 */
export async function openMonthlyCadence(
  anchor: 'clamp_to_month_end' | 'roll_forward_to_next_month',
): Promise<void> {
  await resetMonthlyCadence();

  await query(
    `update public.repayment_frequencies
        set month_anchor = $1, is_active = true
      where key = 'monthly'`,
    [anchor],
  );
}

/** Put the `monthly` cadence back to undecided and closed. */
export async function resetMonthlyCadence(): Promise<void> {
  await query(
    `alter table public.repayment_frequencies
       disable trigger repayment_frequencies_guard_identity`,
  );
  try {
    await query(
      `update public.repayment_frequencies
          set month_anchor = null, is_active = false
        where key = 'monthly'`,
    );
  } finally {
    await query(
      `alter table public.repayment_frequencies
         enable trigger repayment_frequencies_guard_identity`,
    );
  }
}

/**
 * Make the member loan product sellable, for a test.
 *
 * The migration seeds `ML` inactive, because its price is three decisions the
 * client has not made. A test that drives a member loan activates it and says
 * which cadences it offers — `monthly` only once `openMonthlyCadence` has run,
 * because `loan_products_within_business_rules` refuses a product naming an
 * inactive cadence.
 */
export async function openMemberLoanProduct(options?: {
  readonly cadences?: readonly string[];
}): Promise<string> {
  const cadences = options?.cadences ?? ['weekly'];

  const row = await queryOne<{ id: string }>(
    `update public.loan_products
        set status = 'active',
            allowed_repayment_frequencies = $1::text[],
            default_repayment_frequency = $2
      where product_code = 'ML'
      returning id`,
    [cadences, cadences[0]],
  );
  return row.id;
}

/** Put the member loan product back to the state the migration seeds. */
export async function closeMemberLoanProduct(): Promise<void> {
  await query(
    `update public.loan_products
        set status = 'inactive',
            allowed_repayment_frequencies = array['weekly'],
            default_repayment_frequency = 'weekly'
      where product_code = 'ML'`,
  );
}

/**
 * Put the whole membership configuration back to what a fresh install ships.
 *
 * Polytos Phase 8. Every version returns to an unapproved draft with no
 * in-force interval and no place in the chain, and the availability singleton
 * returns to its seeded values — everything offered except profit sharing,
 * which ships off with its reason recorded.
 *
 * ## Why a suite needs this rather than assuming a clean database
 *
 * The settings suite is about the act of configuring a business that has not
 * been configured, and the database the suite runs against has usually been
 * configured several times over by whatever ran before it. Asserting "nothing
 * is in force" would then pass or fail on file ordering, which is the
 * definition of the problem rather than bad luck — the same reasoning that
 * gave the four seeder suites projects of their own.
 *
 * It is the documented owner-level exemption `forcePolicyStatus` uses, and
 * safe for the same reason: a throwaway database, as the owner, with no
 * application code involved. Rows are never deleted — the table refuses that
 * and financial history is not a fixture's to remove — only returned to
 * draft.
 */
export async function resetMembershipConfiguration(): Promise<void> {
  await query(
    `alter table public.membership_policy_versions
       disable trigger membership_policy_versions_guard,
       disable trigger membership_policy_versions_chain_guard,
       disable trigger membership_policy_terms_guard,
       disable trigger audit_membership_policy_change`,
  );
  try {
    // Order matters: the chain's foreign key is `on delete restrict`, but a
    // version still pointing at another through `supersedes_id` would keep a
    // stale chain alive across the reset, so the pointers go first.
    await query(`update public.membership_policy_versions set supersedes_id = null`);
    await query(
      `update public.membership_policy_versions
          set status = 'draft', approved_at = null, approved_by = null,
              approved_by_label = null, approval_reference = null,
              in_force_from = null, in_force_until = null`,
    );
  } finally {
    await query(
      `alter table public.membership_policy_versions
         enable trigger audit_membership_policy_change,
         enable trigger membership_policy_terms_guard,
         enable trigger membership_policy_versions_chain_guard,
         enable trigger membership_policy_versions_guard`,
    );
  }

  await query(
    `alter table public.membership_settings
       disable trigger audit_membership_settings_change`,
  );
  try {
    await query(
      `update public.membership_settings
          set enrolment_offered = true,
              savings_offered = true,
              member_lending_offered = true,
              benefits_offered = true,
              profit_sharing_offered = false,
              enrolment_withheld_reason = null,
              savings_withheld_reason = null,
              member_lending_withheld_reason = null,
              benefits_withheld_reason = null,
              profit_sharing_withheld_reason =
                'The year-end profit distribution basis has not been decided.',
              updated_by = null
        where id = 1`,
    );
  } finally {
    await query(
      `alter table public.membership_settings
         enable trigger audit_membership_settings_change`,
    );
  }
}

/**
 * Put a seeded policy version in force for the duration of a suite.
 *
 * The seeded versions ship as drafts, deliberately — see migration
 * 20261019000200 — so nothing can be enrolled against them as shipped. A
 * suite that needs to exercise the lifecycle has to put one in force first,
 * and "in force" is three things: active, approved **and** started. The seed
 * carries 1 November 2026 as the date the programme begins, so the effective
 * date moves back with the status; backdating it is the fixture saying "the
 * programme is running", which is the premise those suites are written
 * against.
 *
 * ## Why this is shared rather than written per suite
 *
 * Polytos Phase 8 gave a non-draft version an in-force interval, and
 * `membership_policy_in_force_matches_status` holds the two together. Two
 * suites had their own copy of this UPDATE, and both broke on that
 * constraint. One copy means the next integrity rule on this table is
 * satisfied once rather than found twice.
 *
 * Returns the version's id. Reverse it with `restoreSeededPolicy`.
 */
export async function activateSeededPolicy(version = '1.0'): Promise<string> {
  const row = await queryOne<{ id: string }>(
    `update public.membership_policy_versions
        set approved_at = pg_catalog.now(),
            status = 'active',
            effective_from = public.business_date() - 1,
            in_force_from = pg_catalog.now(),
            in_force_until = null
      where version = $1
      returning id`,
    [version],
  );
  return row.id;
}

/**
 * Put a seeded version back to the draft the migration ships.
 *
 * `approved_at` and the three chain columns are frozen once set, so both
 * guards are suspended for the restore — the documented owner-level exemption
 * `forcePolicyStatus` uses, and safe for the same reason: a throwaway
 * database, as the owner, with no application code involved. The audit
 * trigger is suspended too, so a fixture's rewind does not appear in the
 * audit log as a decision somebody made.
 */
export async function restoreSeededPolicy(
  version = '1.0',
  effectiveFrom = '2026-11-01',
): Promise<void> {
  await query(
    `alter table public.membership_policy_versions
       disable trigger membership_policy_versions_guard,
       disable trigger membership_policy_versions_chain_guard,
       disable trigger audit_membership_policy_change`,
  );
  try {
    await query(
      `update public.membership_policy_versions
          set status = 'draft', approved_at = null, approved_by = null,
              approved_by_label = null, effective_from = $2,
              in_force_from = null, in_force_until = null,
              supersedes_id = null
        where version = $1`,
      [version, effectiveFrom],
    );
  } finally {
    await query(
      `alter table public.membership_policy_versions
         enable trigger audit_membership_policy_change,
         enable trigger membership_policy_versions_chain_guard,
         enable trigger membership_policy_versions_guard`,
    );
  }
}

/**
 * Retire a test policy version, around the one-way status rule.
 *
 * A version's status moves `draft -> active -> superseded` and never back —
 * `membership-hardening.test.ts` asserts that in both directions and for the
 * privileged path too. A fixture that needs to rewind between tests is not a
 * counter-example to the rule; it is the documented owner-level exemption,
 * safe here for the same reason `deleteTestUsers` is.
 *
 * ## Polytos Phase 8: the in-force interval moves with the status
 *
 * A version now records the exact interval it governed, and
 * `membership_policy_in_force_matches_status` holds the two together: a draft
 * has no interval, an active version has a start and no end, a superseded one
 * has both. That constraint is the reason "which terms governed this
 * enrolment" is answerable to the microsecond, so the fixture satisfies it
 * rather than being let through it — a helper that could leave an active
 * version with no start would be a helper that could hide the bug the
 * constraint exists to catch.
 *
 * `membership_policy_versions_chain_guard` makes the three columns write-once, so it
 * is disabled alongside the status guard for the same documented reason.
 */
export async function forcePolicyStatus(
  versionId: string,
  status: 'draft' | 'active' | 'superseded',
): Promise<void> {
  await query(
    `alter table public.membership_policy_versions
       disable trigger membership_policy_versions_guard,
       disable trigger membership_policy_versions_chain_guard`,
  );
  try {
    await query(
      `update public.membership_policy_versions
          set status = $2,
              in_force_from = case $2
                when 'draft' then null
                else coalesce(in_force_from, approved_at, created_at)
              end,
              in_force_until = case $2
                when 'superseded'
                  then coalesce(
                    in_force_until,
                    coalesce(in_force_from, approved_at, created_at)
                      + interval '1 microsecond'
                  )
                else null
              end
        where id = $1`,
      [versionId, status],
    );
  } finally {
    await query(
      `alter table public.membership_policy_versions
         enable trigger membership_policy_versions_guard,
         enable trigger membership_policy_versions_chain_guard`,
    );
  }
}

/**
 * Post a savings deposit on a chosen business date, committed.
 *
 * Contribution months, consecutive runs and "as of" qualification are all
 * dated facts: none of them can be exercised by a test that can only deposit
 * today. `post_savings_deposit` stamps `value_date` from
 * `public.business_date()`, which honours `app.business_now` — but only for a
 * direct owner session, never for an application path. That is the same
 * mechanism the delinquency and payment fixtures use, and it is why the clock
 * is testable without any date column being writable.
 *
 * Committed rather than rolled back, because a deposit's effect has to be
 * visible to the balance, the contribution view and the deposit after it.
 */
export async function depositOn(
  savingsAccountId: string,
  amount: number,
  options: {
    /** A business date, `YYYY-MM-DD`. Defaults to the clock as it stands. */
    readonly on?: string;
    readonly paymentMethod?: string;
    readonly externalReference?: string | null;
    /** Omit to post as the owner, through the trusted path. */
    readonly actor?: { readonly authUserId: string };
  } = {},
): Promise<string> {
  const { getClient } = await import('./db');
  const client = await getClient();

  try {
    await client.query('begin');

    if (options.on !== undefined) {
      // Midday, so the Kampala offset cannot move the date either way.
      await client.query(`select set_config('app.business_now', $1, true)`, [
        `${options.on}T09:00:00Z`,
      ]);
    }

    if (options.actor !== undefined) {
      await client.query(`select set_config('request.jwt.claim.sub', $1, true)`, [
        options.actor.authUserId,
      ]);
      await client.query('set local role authenticated');
    }

    const posted = await client.query(
      `select public.post_savings_deposit($1, $2, $3, $4, gen_random_uuid()) as id`,
      [
        savingsAccountId,
        amount,
        options.paymentMethod ?? 'cash',
        options.externalReference ?? null,
      ],
    );

    await client.query('reset role');
    await client.query('commit');

    // Decision A. A deposit is restricted until a second officer counts the
    // drawer; a fixture standing in for months of savings counts it here, so
    // that the tests whose subject is savings read as they always did.
    const { confirmRecordedReceipts } = await import('./db');
    await confirmRecordedReceipts();

    return (posted.rows[0] as { id: string }).id;
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

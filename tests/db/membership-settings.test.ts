import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  asUser,
  asUserCommitted,
  createTestUser,
  deleteTestUsers,
  type TestUser,
} from '../helpers/auth-fixtures';
import { closePool, expectError, hasDatabase, query, queryOne } from '../helpers/db';
import {
  createLoanScenario,
  createMemberLoanDraft,
  disburseApprovedLoan,
  tryApproveLoan,
} from '../helpers/loan-fixtures';
import {
  closeMemberLoanProduct,
  depositOn,
  enrolMember,
  openMemberLoanProduct,
  resetMembershipConfiguration,
} from '../helpers/membership';

/**
 * Membership Settings: one Save where there were five acts.
 *
 * ## What this suite is for
 *
 * Phase 8's instruction was to remove policy versions, drafts, approvals,
 * publication and policy transitions from what an ordinary business user has
 * to do, *without* discarding the financial-integrity mechanisms underneath.
 * Those two halves pull against each other, and every test here is about the
 * seam between them.
 *
 * Three properties carry the weight:
 *
 *   1. **One Save does all five steps, atomically.** A save that minted a
 *      version and failed to put it in force would leave the business with
 *      terms nobody is held to; one that activated before superseding would
 *      leave two versions in force. Both are asserted on the chain rather
 *      than on a success message.
 *
 *   2. **Saving settings never reaches backwards.** An approved loan keeps
 *      its rate, its term and every due date on its schedule, byte for byte,
 *      across a settings change that alters all three for new applications.
 *      This is the §8 requirement, and it is the one a reviewer should read
 *      first.
 *
 *   3. **Availability closes intake and nothing else.** An Owner switching
 *      savings off must not thereby stop a member withdrawing a balance the
 *      business owes them, stop an approved benefit claim being paid, or make
 *      every member read as unqualified. The first cut of this phase did all
 *      three, by folding availability into `membership_policy_allows()`; the
 *      tests that would have caught it are here.
 *
 * Everything is attacked through the functions themselves rather than through
 * a screen, for the reason the member-loan suites give: a form can be
 * defeated by a POST, and the only control that holds against a forged
 * request is the one inside the function that writes.
 */
const describeDb = hasDatabase ? describe : describe.skip;

interface Actors {
  readonly owner: TestUser;
  readonly manager: TestUser;
  readonly secretary: TestUser;
}

let fx: Actors;

/** The draft the first Save adopts, read before anything is saved. */
let baselineId: string | null;

/** The version in force, or null on a fresh installation. */
async function inForce(): Promise<{
  readonly id: string;
  readonly version: string;
  readonly inForceFrom: string | null;
  readonly inForceUntil: string | null;
  readonly supersedesId: string | null;
  readonly approvedAt: string | null;
  readonly registrationFee: string;
} | null> {
  const rows = await query<{
    id: string;
    version: string;
    in_force_from: string | null;
    in_force_until: string | null;
    supersedes_id: string | null;
    approved_at: string | null;
    registration_fee: string;
  }>(
    `select id, version,
            in_force_from::text as in_force_from,
            in_force_until::text as in_force_until,
            supersedes_id,
            approved_at::text as approved_at,
            registration_fee::text as registration_fee
       from public.membership_policy_versions
      where status = 'active'`,
  );

  const row = rows[0];
  if (row === undefined) return null;

  return {
    id: row.id,
    version: row.version,
    inForceFrom: row.in_force_from,
    inForceUntil: row.in_force_until,
    supersedesId: row.supersedes_id,
    approvedAt: row.approved_at,
    registrationFee: row.registration_fee,
  };
}

/** Save the general section as the Owner, committed, and return the version. */
async function saveGeneral(
  registrationFee: number,
  options: { readonly qualifyingMonths?: number; readonly fine?: number } = {},
): Promise<void> {
  const result = await asUserCommitted(fx.owner, [
    {
      sql: `select public.save_membership_general_settings($1, $2::bigint, $3::smallint, $4::bigint)`,
      params: [
        'Polytos Staff Savings and Benefits Programme',
        registrationFee,
        options.qualifyingMonths ?? 6,
        options.fine ?? 5000,
      ],
    },
  ]);

  expect(result.ok, JSON.stringify(result)).toBe(true);
}

beforeAll(async () => {
  if (!hasDatabase) return;

  const [owner, manager, secretary] = await Promise.all([
    createTestUser('owner_admin'),
    createTestUser('manager'),
    createTestUser('secretary_treasurer'),
  ]);

  fx = { owner, manager, secretary };

  // The suite's subject is configuring a business that has not been
  // configured, so it starts from that state rather than asserting the
  // database happened to be in it. See `resetMembershipConfiguration`.
  await resetMembershipConfiguration();

  baselineId = (
    await queryOne<{ id: string | null }>(
      `select (public.membership_terms_baseline()).id as id`,
    )
  ).id;
});

afterAll(async () => {
  if (!hasDatabase) return;
  await deleteTestUsers();
  await closePool();
});

describeDb('the Membership Settings singleton', () => {
  it('ships with one row that cannot be inserted or deleted', async () => {
    const rows = await query<{ count: string }>(
      `select pg_catalog.count(*)::text as count from public.membership_settings`,
    );
    expect(rows[0]?.count).toBe('1');

    const second = await expectError(
      `insert into public.membership_settings (id) values (2)`,
    );
    expect(second).not.toBeNull();

    const removed = await expectError(`delete from public.membership_settings`);
    expect(removed).not.toBeNull();
  });

  it('ships offering everything except profit sharing, with the reason recorded', async () => {
    const row = await queryOne<{
      enrolment_offered: boolean;
      savings_offered: boolean;
      member_lending_offered: boolean;
      benefits_offered: boolean;
      profit_sharing_offered: boolean;
      profit_sharing_withheld_reason: string | null;
    }>(`select * from public.membership_settings where id = 1`);

    expect(row.enrolment_offered).toBe(true);
    expect(row.savings_offered).toBe(true);
    expect(row.member_lending_offered).toBe(true);
    expect(row.benefits_offered).toBe(true);

    // §4: "Do not silently enable profit sharing without defined business
    // rules." It ships off, and the reason is the Owner's to read rather than
    // a blank they have to guess at.
    expect(row.profit_sharing_offered).toBe(false);
    expect(row.profit_sharing_withheld_reason).toContain('has not been decided');
  });

  it('is readable by anybody who may see the membership programme, and by nobody else', async () => {
    for (const actor of ['owner', 'manager', 'secretary'] as const) {
      const read = await asUser(fx[actor], `select id from public.membership_settings`);
      expect(read.ok, actor).toBe(true);
      expect(read.rows.length, actor).toBe(1);
    }
  });

  it('takes no UPDATE from a session, whatever capability it holds', async () => {
    // There is no update policy at all. Availability is written only through
    // `save_membership_availability`, so an Owner with a direct connection
    // cannot switch savings off without the confirmation rule running.
    // A valid row, so the refusal is RLS rather than a CHECK: withholding an
    // activity requires a reason, and a direct UPDATE that broke that rule
    // would be refused for the wrong reason and prove nothing about who may
    // write here.
    const attempt = await asUser(
      fx.owner,
      `update public.membership_settings
          set savings_offered = false,
              savings_withheld_reason = 'A direct UPDATE that must not land.'
        where id = 1`,
    );

    // Refused at the grant, not merely filtered by a policy: `authenticated`
    // holds SELECT on this table and nothing else, so the refusal is
    // "permission denied" rather than zero rows affected. The stronger of the
    // two, and worth asserting as the stronger one — a policy can be added
    // later and a missing grant cannot be worked around.
    expect(attempt.ok, JSON.stringify(attempt)).toBe(false);
    expect(attempt.code).toBe('42501');

    const unchanged = await queryOne<{ savings_offered: boolean }>(
      `select savings_offered from public.membership_settings where id = 1`,
    );
    expect(unchanged.savings_offered).toBe(true);
  });
});

describeDb('the first Save on a fresh installation', () => {
  it('adopts the shipped terms rather than minting a third version', async () => {
    expect(await inForce()).toBeNull();

    const before = await queryOne<{ count: string }>(
      `select pg_catalog.count(*)::text as count
         from public.membership_policy_versions`,
    );

    await saveGeneral(20000);

    const after = await queryOne<{ count: string }>(
      `select pg_catalog.count(*)::text as count
         from public.membership_policy_versions`,
    );

    // The same rows. A fresh installation ships two drafts — 1.0, the
    // client's founding document, and 2.0, their October 2026 decisions with
    // thirteen of the fifteen already recorded — and the first Save approves
    // 2.0 and puts it in force. Minting a 2.1 to hold figures that are
    // already sitting in 2.0 would make the first thing an Owner ever does
    // look like a correction of something.
    expect(after.count).toBe(before.count);

    const live = await inForce();

    // The adopted version is the baseline the suite read before saving:
    // `membership_terms_baseline()` returns the draft with the most decisions
    // already recorded, which on a shipped installation is 2.0 — the client's
    // October 2026 figures, thirteen of fifteen answered. Asserted as an
    // identity rather than as the literal '2.0' so the suite says what the
    // rule is instead of what the seed happens to contain.
    expect(live?.id).toBe(baselineId);
    expect(live?.approvedAt).not.toBeNull();
    expect(live?.inForceFrom).not.toBeNull();
    expect(live?.inForceUntil).toBeNull();
    expect(live?.supersedesId).toBeNull();
    expect(live?.registrationFee).toBe('20000');
  });

  it('opens enrolment and savings in that one act', async () => {
    const rows = await query<{
      activity: string;
      offered: boolean;
      terms_ready: boolean;
      open: boolean;
      missing_settings: string[];
    }>(`select * from public.membership_activity_readiness()`);

    const open = (activity: string): boolean =>
      rows.find((row) => row.activity === activity)?.open ?? false;

    // Enrolment waits on no undecided rule and savings waits on two the
    // shipped terms already answer, so one Save is genuinely enough to start
    // taking members and their money. §9 asks for exactly that.
    expect(open('enrolment')).toBe(true);
    expect(open('savings')).toBe(true);
  });

  it('names the settings an activity waits on, in the screen\u2019s own words', async () => {
    const rows = await query<{ activity: string; missing_settings: string[] }>(
      `select activity, missing_settings from public.membership_activity_readiness()`,
    );

    const missing = (activity: string): string[] =>
      rows.find((row) => row.activity === activity)?.missing_settings ?? [];

    // §5: "Where the Owner has not configured a required decision, explain
    // exactly which setting is missing", and §5 again: "Do not display raw
    // database field names to ordinary users." These are the settings
    // screen's field names, which `lib/domain/membership-settings.ts` maps to
    // the words on the form; a unit test holds the two lists to one set.
    expect(missing('profit_sharing')).toEqual(['profitDistributionBasis']);
    expect(missing('enrolment')).toEqual([]);

    for (const key of missing('benefits')) {
      expect(key).not.toMatch(/_/);
    }
  });

  it('records the save in the audit log, naming the officer and the section', async () => {
    const row = await queryOne<{
      action: string;
      actor_label: string | null;
      metadata: Record<string, unknown>;
    }>(
      `select action, actor_label, metadata
         from public.audit_log
        where action = 'membership_settings.saved'
        order by occurred_at desc
        limit 1`,
    );

    expect(row.action).toBe('membership_settings.saved');
    expect(row.metadata.section).toBe('general');
    expect(String(row.metadata.applies_to)).toContain('future applications');
  });
});

describeDb('saving a section again', () => {
  it('publishes nothing when no figure changed', async () => {
    const before = await inForce();

    await saveGeneral(20000);

    const after = await inForce();

    // The same row, untouched. An Owner who opens the screen, reads it and
    // presses Save — which is what somebody does when they are checking
    // rather than changing — must not thereby mint a version, because a
    // register of fifty identical versions is a register nobody can read.
    expect(after?.id).toBe(before?.id);
    expect(after?.version).toBe(before?.version);
    expect(after?.inForceFrom).toBe(before?.inForceFrom);
  });

  it('mints the next version and supersedes the old one when a figure changes', async () => {
    const before = await inForce();

    await saveGeneral(25000);

    const after = await inForce();

    expect(after?.id).not.toBe(before?.id);
    expect(after?.registrationFee).toBe('25000');

    // The minor number moves within the same major: 2.0 becomes 2.1. The
    // Owner never types it and never sees it on the settings screen — it is
    // what the configuration history is ordered by.
    expect(after?.version).toBe(
      `${String(before?.version).split('.')[0] ?? ''}.${String(
        Number(String(before?.version).split('.')[1] ?? '0') + 1,
      )}`,
    );
    expect(after?.supersedesId).toBe(before?.id);

    const retired = await queryOne<{
      status: string;
      in_force_until: string | null;
      registration_fee: string;
    }>(
      `select status, in_force_until::text as in_force_until,
              registration_fee::text as registration_fee
         from public.membership_policy_versions where id = $1`,
      [before?.id],
    );

    expect(retired.status).toBe('superseded');

    // Gapless, to the microsecond. "Which terms governed this enrolment at
    // 14:32" is answered by this equality and by nothing else — the rule it
    // replaced was that no two versions could share a calendar day, which
    // cannot answer the question at all once an Owner saves three sections
    // in one afternoon.
    expect(retired.in_force_until).toBe(after?.inForceFrom);

    // And the retired version still states the figure it was agreed under.
    expect(retired.registration_fee).toBe('20000');
  });

  it('keeps the chain write-once, even for the table owner', async () => {
    const live = await inForce();

    const rewritten = await expectError(
      `update public.membership_policy_versions
          set in_force_from = pg_catalog.now()
        where id = $1`,
      [live?.id],
    );

    expect(rewritten?.message).toMatch(/cannot be rewritten/i);
  });
});

describeDb('who may save the settings', () => {
  it('refuses a Secretary every section, and the availability switch', async () => {
    const attempts: readonly { readonly name: string; readonly sql: string }[] = [
      {
        name: 'general',
        sql: `select public.save_membership_general_settings('x', 1000::bigint, 6::smallint, null)`,
      },
      {
        name: 'savings',
        sql: `select public.save_membership_savings_settings(50000::bigint, true, 'blocked')`,
      },
      {
        name: 'lending',
        sql: `select public.save_member_lending_settings(500, 'per_month', 'flat', 20000, 5::smallint, 2::smallint, 3::smallint)`,
      },
      {
        name: 'availability',
        sql: `select public.save_membership_availability(p_savings_offered := false, p_savings_withheld_reason := 'no')`,
      },
      {
        name: 'monthly convention',
        sql: `select public.set_monthly_repayment_convention('clamp_to_month_end')`,
      },
    ];

    for (const attempt of attempts) {
      const refused = await asUser(fx.secretary, attempt.sql);

      // §10: "The Secretary prepares and records. The Secretary must not gain
      // loans:approve or other privileged financial capabilities." Setting
      // what the business charges its members is squarely one of those.
      expect(refused.ok, attempt.name).toBe(false);
      expect(refused.code, attempt.name).toBe('42501');
    }
  });

  it('refuses a Manager too: the terms are the Owner\u2019s to set', async () => {
    const refused = await asUser(
      fx.manager,
      `select public.save_membership_general_settings('x', 1000::bigint, 6::smallint, null)`,
    );

    expect(refused.ok).toBe(false);
    expect(refused.code).toBe('42501');
  });
});

describeDb('refusals written for the Owner, not for a developer', () => {
  it('names the setting to fix in DETAIL, and says why in business language', async () => {
    const refused = await asUser(
      fx.owner,
      `select public.save_member_lending_settings(500, 'per_month', 'flat', 20000,
                                                  5::smallint, 9::smallint, 3::smallint)`,
    );

    expect(refused.ok).toBe(false);

    // The weekly cadence cannot run longer than the longest member loan. The
    // message is a sentence an Owner can act on, and `DETAIL` carries the
    // settings screen's own field name so the form can highlight the control
    // rather than printing a paragraph above it.
    expect(refused.message).toMatch(/weekly/i);
    expect(refused.detail).toBe('memberLoanWeeklyCadenceMaxMonths');
  });

  it('names the interest controls rather than letting a constraint answer', async () => {
    // The form offers both as pickers, so neither of these can come off the
    // screen. They are checked all the same, because a CHECK violation
    // reaches the Owner as "That action is not permitted on this record" —
    // `mapDatabaseError` genericises what it cannot vouch for — and a refusal
    // that does not name the control is one somebody has to guess at.
    const basis = await asUser(
      fx.owner,
      `select public.save_member_lending_settings(500, 'per_fortnight', 'flat', 20000,
                                                  5::smallint, 2::smallint, 3::smallint)`,
    );
    expect(basis.ok).toBe(false);
    expect(basis.detail).toBe('interestBasis');
    expect(basis.message).toMatch(/each month of the loan|once for the whole loan/i);

    const method = await asUser(
      fx.owner,
      `select public.save_member_lending_settings(500, 'per_month', 'compound', 20000,
                                                  5::smallint, 2::smallint, 3::smallint)`,
    );
    expect(method.ok).toBe(false);
    expect(method.detail).toBe('interestMethod');
    expect(method.message).toMatch(/balance still owed/i);
  });

  it('refuses to switch profit sharing on with no distribution basis', async () => {
    const refused = await asUser(
      fx.owner,
      `select public.save_profit_sharing_settings(true, null)`,
    );

    // §4: "Do not silently enable profit sharing without defined business
    // rules." There is no default dividend formula in this system and
    // inventing one would be inventing a financial term on the company's
    // behalf, which §5 forbids outright.
    expect(refused.ok).toBe(false);
    expect(refused.message).toMatch(/basis|how/i);
  });
});

describeDb('the monthly collection convention', () => {
  it('refuses a convention nobody defined, naming the two that exist', async () => {
    const refused = await asUser(
      fx.owner,
      `select public.set_monthly_repayment_convention('whenever_convenient')`,
    );

    expect(refused.ok).toBe(false);
    expect(refused.message).toMatch(/last day of that month/i);
    expect(refused.message).toMatch(/first day of the next/i);
  });

  it('records the choice and opens the monthly cadence in one act', async () => {
    const saved = await asUserCommitted(fx.owner, [
      { sql: `select public.set_monthly_repayment_convention('clamp_to_month_end')` },
    ]);
    expect(saved.ok, JSON.stringify(saved)).toBe(true);

    const cadence = await queryOne<{ month_anchor: string | null; is_active: boolean }>(
      `select month_anchor, is_active from public.repayment_frequencies
        where key = 'monthly'`,
    );

    // Both, or neither. A recorded anchor with the cadence still closed would
    // be a decision an Owner made that changed nothing they can see; an open
    // cadence with no anchor would be a form offering monthly collection that
    // approval then refuses. §6: "Do not silently guess due dates."
    expect(cadence.month_anchor).toBe('clamp_to_month_end');
    expect(cadence.is_active).toBe(true);
  });

  it('accepts the same answer again, and refuses a different one', async () => {
    const again = await asUserCommitted(fx.owner, [
      { sql: `select public.set_monthly_repayment_convention('clamp_to_month_end')` },
    ]);
    expect(again.ok).toBe(true);

    const changed = await asUser(
      fx.owner,
      `select public.set_monthly_repayment_convention('roll_forward_to_next_month')`,
    );

    // Write-once, because loans are scheduled against it. Changing it would
    // silently move the due dates of every monthly loan already on the books,
    // which §8 forbids in as many words: "Preserve existing contractual
    // schedules for approved loans."
    expect(changed.ok).toBe(false);
    expect(changed.message).toMatch(/already|cannot|scheduled/i);
  });

  it('agrees with the worked examples the settings screen shows', async () => {
    // The table on the lending form is what an Owner reads *before* making a
    // write-once decision, so a wrong row there is worse than a wrong row
    // anywhere else on the screen: it is a figure that changes the decision
    // and cannot be corrected afterwards. Recomputed here from the same
    // function the generator uses.
    const { MONTH_ANCHOR_EXAMPLES } = await import('@/lib/domain/membership-settings');

    for (const example of MONTH_ANCHOR_EXAMPLES) {
      const row = await queryOne<{ clamp: string; roll: string }>(
        `select public.monthly_collection_date($1::date, $2::int, 'clamp_to_month_end')::text
                 as clamp,
               public.monthly_collection_date($1::date, $2::int, 'roll_forward_to_next_month')::text
                 as roll`,
        [example.anchorDate, example.months],
      );

      expect(row.clamp, example.situation).toBe(example.clampToMonthEnd);
      expect(row.roll, example.situation).toBe(example.rollForwardToNextMonth);
    }
  });
});

describeDb('availability closes intake, and nothing else', () => {
  // A real member, enrolled and saving, before anything is withheld. The
  // tests below are about what a withheld activity does to somebody who is
  // already in the programme, and invented ids would test trigger ordering
  // instead: the claim and membership guards that run ahead of the
  // availability guard would refuse the row first, for a different reason.
  let member: { readonly membershipId: string; readonly clientId: string };
  let savingsAccountId: string;

  beforeAll(async () => {
    const witness = await queryOne<{ id: string }>(
      `insert into public.profiles (full_name, phone, status)
       values ('Settings Witness', '+256700044901', 'active')
       returning id`,
    );

    const clientRow = await queryOne<{ id: string }>(
      `insert into public.clients
         (full_name, sex, date_of_birth, phone, occupation, village_area, district)
       values ('Settings Member', 'female', '1990-01-01', '+256700044902',
               'Trader', 'Kalerwe', 'Kampala')
       returning id`,
    );

    const enrolled = await enrolMember(clientRow.id, witness.id, {
      initialDeposit: 100_000,
    });

    if (enrolled.savingsAccountId === null) {
      throw new Error('expected a savings account');
    }

    member = { membershipId: enrolled.membershipId, clientId: clientRow.id };
    savingsAccountId = enrolled.savingsAccountId;
  });

  it('leaves the terms gate alone, because withdrawals and payments run behind it', async () => {
    const live = await inForce();

    const withheld = await asUserCommitted(fx.owner, [
      {
        sql: `select public.save_membership_availability(
                p_savings_offered := false,
                p_savings_withheld_reason := $1,
                p_confirm_affects_existing_members := true)`,
        params: ['The committee is reviewing the monthly minimum before we reopen.'],
      },
    ]);
    expect(withheld.ok, JSON.stringify(withheld)).toBe(true);

    const gates = await queryOne<{
      terms: boolean;
      offered: boolean;
      intake: boolean;
    }>(
      `select public.membership_policy_allows($1, 'savings') as terms,
              public.membership_activity_offered('savings') as offered,
              public.membership_intake_open($1, 'savings') as intake`,
      [live?.id],
    );

    // This is the assertion the first cut of Phase 8 would have failed.
    // `membership_policy_allows` is asked by `request_savings_withdrawal`, by
    // `post_benefit_payment` and by `savings_qualification_under_policy`, so
    // folding availability into it stopped a member withdrawing a balance the
    // business owes them, stopped an approved claim being paid, and reported
    // every member as unqualified. §8 forbids all three.
    expect(gates.terms).toBe(true);
    expect(gates.offered).toBe(false);
    expect(gates.intake).toBe(false);
  });

  it('still answers a member’s savings qualification while savings are withheld', async () => {
    const live = await inForce();

    const answered = await query<{ qualifies: boolean; blocked_reason: string | null }>(
      `select qualifies, blocked_reason
         from public.savings_qualification_under_policy(
                $1, $2, public.business_date())`,
      [savingsAccountId, live?.id],
    );

    // It answers rather than refusing, which is the point: member lending
    // eligibility is computed from this, and an Owner pausing deposits must
    // not thereby make every member unassessable. The answer may well be
    // "not yet qualified" — one month of saving against six — but it is an
    // answer about the member rather than about the business's opening hours.
    expect(answered.length).toBe(1);
    expect(answered[0]?.blocked_reason ?? '').not.toMatch(/not open|not offering/i);
  });

  it('still lets a member ask for their own balance back', async () => {
    // The sharpest version of the rule. Money in that account is the
    // business's debt to this member, and an availability switch is a
    // decision about what the business will take on — not a cancellation of
    // what it already owes. §8: "preserve ... historical savings
    // transactions, accrued entitlements".
    const balance = await queryOne<{ held: string }>(
      `select coalesce(pg_catalog.sum(signed_amount), 0)::text as held
         from public.savings_transactions
        where savings_account_id = $1`,
      [savingsAccountId],
    );
    expect(Number(balance.held)).toBeGreaterThan(0);

    const refusal = await expectError(
      `select public.request_savings_withdrawal($1, 10000::bigint, 'Member asked')`,
      [savingsAccountId],
    );

    // Whatever else refuses it — an unmet notice period, a rule about active
    // loans — it must not be the availability switch, because that would be
    // the switch confiscating the balance.
    expect(refusal?.message ?? '').not.toMatch(
      /not operating savings|not taking savings/i,
    );
  });

  it('refuses a deposit, and leaves a withdrawal alone', async () => {
    const refused = await expectError(
      `insert into public.savings_transactions
         (savings_account_id, membership_id, client_id, kind, amount,
          payment_method, value_date)
       values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 'deposit',
               10000, 'cash', public.business_date())`,
    );

    // The availability guard fires before anything else can, so the message
    // is the business's own sentence rather than a foreign-key complaint
    // about the invented ids — which is how this test knows it was the guard.
    expect(refused?.message).toMatch(/not taking savings deposits/i);
    expect(refused?.message).toContain('committee is reviewing');
  });

  it('refuses a new membership and a new benefit claim once those are withheld', async () => {
    await asUserCommitted(fx.owner, [
      {
        sql: `select public.save_membership_availability(
                p_enrolment_offered := false,
                p_enrolment_withheld_reason := $1,
                p_benefits_offered := false,
                p_benefits_withheld_reason := $2,
                p_confirm_affects_existing_members := true)`,
        params: [
          'Enrolment reopens when the new membership cards arrive.',
          'Benefit cover is between insurers this quarter.',
        ],
      },
    ]);

    const otherClient = await queryOne<{ id: string }>(
      `insert into public.clients
         (full_name, sex, date_of_birth, phone, occupation, village_area, district)
       values ('Would Be Member', 'male', '1991-01-01', '+256700044903',
               'Trader', 'Kalerwe', 'Kampala')
       returning id`,
    );

    const noMember = await expectError(
      `insert into public.memberships (client_id, applied_on)
       values ($1, public.business_date())`,
      [otherClient.id],
    );
    expect(noMember?.message).toMatch(/not enrolling members/i);
    expect(noMember?.message).toContain('membership cards');

    const live = await inForce();

    const noClaim = await expectError(
      `insert into public.benefit_claims
         (claim_type, membership_id, client_id, policy_version_id, event_date,
          bill_amount, admission_at, discharge_at, provider_name)
       values ('medical', $1, $2, $3, public.business_date() - 2,
               250000, (public.business_date() - 4)::timestamptz,
               (public.business_date() - 2)::timestamptz, 'Mulago')`,
      [member.membershipId, member.clientId, live?.id],
    );
    expect(noClaim?.message).toMatch(/not accepting benefit claims/i);
    expect(noClaim?.message).toContain('between insurers');
  });

  it('leaves an application already waiting able to be completed', async () => {
    // The sentence the Owner is shown before they confirm says this, so it is
    // asserted rather than trusted. Both the form and the database's own
    // refusal once claimed that closing enrolment stopped a waiting
    // application being completed; the guard is on INSERT into `memberships`,
    // and `record_membership_fee` asks the terms gate rather than this
    // switch, so it never did.
    //
    // That is the right behaviour and not a gap: somebody who has applied,
    // and who may already have paid, is owed the rest of the process. §8
    // preserves membership obligations, and an application frozen by a
    // setting would be one the business could neither finish nor refund.
    // Taken while the counter is open, which is the only time it could be:
    // the test makes its own applicant rather than hoping the suite left one,
    // so it asserts the same thing whatever ran before it.
    await asUserCommitted(fx.owner, [
      { sql: `select public.save_membership_availability(p_enrolment_offered := true)` },
    ]);

    const applicant = await queryOne<{ id: string }>(
      `insert into public.clients
         (full_name, sex, date_of_birth, phone, occupation, village_area, district)
       values ('Applied Before The Pause', 'female', '1990-02-02', '+256700044917',
               'Trader', 'Kalerwe', 'Kampala')
       returning id`,
    );

    const waiting = await queryOne<{ id: string; policy_version_id: string }>(
      `insert into public.memberships (client_id, applied_on)
       values ($1, public.business_date())
       returning id, policy_version_id`,
      [applicant.id],
    );

    await asUserCommitted(fx.owner, [
      {
        sql: `select public.save_membership_availability(
                p_enrolment_offered := false,
                p_enrolment_withheld_reason := $1,
                p_confirm_affects_existing_members := true)`,
        params: ['Enrolment reopens when the new membership cards arrive.'],
      },
    ]);

    const gates = await queryOne<{ intake: boolean; terms: boolean }>(
      `select public.membership_intake_open($1, 'enrolment') as intake,
              public.membership_policy_allows($1, 'enrolment') as terms`,
      [waiting.policy_version_id],
    );

    // Closed to a new application, open to the one already in the book.
    expect(gates.intake).toBe(false);
    expect(gates.terms).toBe(true);

    // And the act that completes it is not refused by the switch. The till
    // this suite has no branch for may well refuse it for its own reasons —
    // what is asserted is that the reason is never "the business is not
    // enrolling members", which is the claim the explanation makes.
    const fee = await expectError(
      `select public.record_membership_fee($1, 5000, 'cash', null, null)`,
      [waiting.id],
    );
    if (fee !== null) {
      expect(fee.message).not.toMatch(/not enrolling members/i);
    }
  });

  it('switching an activity back on clears the reason with it', async () => {
    await asUserCommitted(fx.owner, [
      {
        sql: `select public.save_membership_availability(
                p_enrolment_offered := true,
                p_savings_offered := true,
                p_benefits_offered := true)`,
      },
    ]);

    const row = await queryOne<{
      savings_offered: boolean;
      savings_withheld_reason: string | null;
      enrolment_withheld_reason: string | null;
    }>(`select * from public.membership_settings where id = 1`);

    // A reason belongs to a withheld activity. One left behind on an activity
    // that is open again would be shown to nobody and would rot into a
    // sentence about last quarter — which is why the table has a constraint
    // saying so, not only a function that tidies up.
    expect(row.savings_offered).toBe(true);
    expect(row.savings_withheld_reason).toBeNull();
    expect(row.enrolment_withheld_reason).toBeNull();
  });
});

describeDb('withdrawing an activity that is in use', () => {
  it('refuses without confirmation, and says how many members it affects', async () => {
    const refused = await asUser(
      fx.owner,
      `select public.save_membership_availability(
                p_savings_offered := false,
                p_savings_withheld_reason := 'Closing the savings counter.')`,
    );

    // §8: "Where a setting has material retrospective implications, provide a
    // clear explanation and require explicit authorized confirmation."
    // Switching savings off while accounts are open closes a Secretary's till
    // and turns away a member who came to deposit, so it is exactly that
    // case — and the refusal states the number rather than warning in the
    // abstract.
    expect(refused.ok).toBe(false);
    expect(refused.message).toMatch(/1 member savings account is open/i);
    expect(refused.message).toMatch(/balances stay owed/i);
    expect(refused.message).toMatch(/confirm/i);
  });

  it('goes through once the Owner confirms, and the confirmation is not a capability', async () => {
    const confirmed = await asUserCommitted(fx.owner, [
      {
        sql: `select public.save_membership_availability(
                p_savings_offered := false,
                p_savings_withheld_reason := 'Closing the savings counter.',
                p_confirm_affects_existing_members := true)`,
      },
    ]);
    expect(confirmed.ok, JSON.stringify(confirmed)).toBe(true);

    // A Secretary confirming does not make it allowed: the confirmation says
    // "I know what this does", and the capability says "you may do it". A
    // flag that bypassed the capability would be a privilege escalation
    // dressed as a checkbox.
    const stillRefused = await asUser(
      fx.secretary,
      `select public.save_membership_availability(
                p_savings_offered := true,
                p_confirm_affects_existing_members := true)`,
    );
    expect(stillRefused.ok).toBe(false);
    expect(stillRefused.code).toBe('42501');

    await asUserCommitted(fx.owner, [
      { sql: `select public.save_membership_availability(p_savings_offered := true)` },
    ]);
  });
});

describeDb('a settings change never reaches an approved loan', () => {
  let loanId: string;
  let agreed: {
    interest_rate_bps: number;
    interest_method: string;
    interest_basis: string | null;
    loan_term_months: number;
    repayment_frequency: string;
    total_interest: string;
    total_expected_repayment: string;
  };
  let installments: readonly {
    installment_number: number;
    due_date: string;
    scheduled_principal: string;
    scheduled_interest: string;
    expected_amount: string;
  }[];

  beforeAll(async () => {
    // The whole configuration, saved the way an Owner saves it: three
    // sections, three Saves. One qualifying month rather than six, because
    // the terms this suite publishes take effect today — a member cannot have
    // saved under them last March, and backdating a deposit to before a
    // version started is refused by the gate rather than quietly allowed.
    // The length of the qualifying period is not what this block is about.
    const saved = await asUserCommitted(fx.owner, [
      {
        sql: `select public.save_membership_general_settings(
                'Polytos Staff Savings and Benefits Programme',
                20000::bigint, 1::smallint, 5000::bigint)`,
      },
      {
        sql: `select public.save_membership_savings_settings(
                50000::bigint, false, 'allowed')`,
      },
      {
        sql: `select public.save_member_lending_settings(
                500, 'per_month', 'flat', 20000,
                5::smallint, 2::smallint, 3::smallint)`,
      },
    ]);
    expect(saved.ok, JSON.stringify(saved)).toBe(true);

    await openMemberLoanProduct();

    const scenario = await createLoanScenario();
    const witness = await queryOne<{ id: string }>(
      `insert into public.profiles (full_name, phone, status)
       values ('Preservation Witness', '+256700044910', 'active')
       returning id`,
    );

    // 500,000 saved against a 2x multiplier is a ceiling of 1,000,000, so the
    // 400,000 loan below is inside it.
    const enrolled = await enrolMember(scenario.clientId, witness.id, {
      initialDeposit: 500_000,
    });
    if (enrolled.savingsAccountId === null) {
      throw new Error('expected a savings account');
    }

    loanId = await createMemberLoanDraft(scenario.clientId, {
      principal: 400_000,
      termMonths: 2,
      frequency: 'weekly',
    });

    const refusal = await tryApproveLoan(loanId, {
      secretary: scenario.secretary,
      owner: scenario.owner,
    });
    expect(refusal, 'the loan has to be approved for this to mean anything').toBeNull();

    // Disbursed, because the schedule is generated when the money goes out.
    // §8's "existing repayment schedules" are the instalments of a live loan,
    // and an approved-but-undisbursed loan has none to preserve — so a test
    // that stopped at approval would assert the preservation of nothing.
    await disburseApprovedLoan(loanId, {
      secretary: scenario.secretary,
      owner: scenario.owner,
    });

    agreed = await queryOne(
      `select interest_rate_bps, interest_method, interest_basis,
              loan_term_months, repayment_frequency,
              total_interest::text as total_interest,
              total_expected_repayment::text as total_expected_repayment
         from public.loans where id = $1`,
      [loanId],
    );

    installments = await query(
      `select installment_number,
              due_date::text as due_date,
              scheduled_principal::text as scheduled_principal,
              scheduled_interest::text as scheduled_interest,
              expected_amount::text as expected_amount
         from public.loan_installments
        where loan_id = $1
        order by installment_number`,
      [loanId],
    );

    expect(installments.length).toBeGreaterThan(0);
  });

  afterAll(async () => {
    await closeMemberLoanProduct();
  });

  it('keeps the rate, the method, the term and the total it was agreed at', async () => {
    // Everything this loan was priced on, changed at once: the rate trebled,
    // the method moved from flat to reducing balance, the longest term cut.
    const changed = await asUserCommitted(fx.owner, [
      {
        sql: `select public.save_member_lending_settings(
                1500, 'per_month', 'reducing_balance_monthly', 30000,
                4::smallint, 1::smallint, 3::smallint)`,
      },
    ]);
    expect(changed.ok, JSON.stringify(changed)).toBe(true);

    const now = await queryOne<typeof agreed>(
      `select interest_rate_bps, interest_method, interest_basis,
              loan_term_months, repayment_frequency,
              total_interest::text as total_interest,
              total_expected_repayment::text as total_expected_repayment
         from public.loans where id = $1`,
      [loanId],
    );

    // §8, the whole of it: "Do not retrospectively reprice approved loans."
    // Asserted field by field rather than on a hash, so a failure says which
    // term moved.
    expect(now.interest_rate_bps).toBe(agreed.interest_rate_bps);
    expect(now.interest_method).toBe(agreed.interest_method);
    expect(now.interest_basis).toBe(agreed.interest_basis);
    expect(now.loan_term_months).toBe(agreed.loan_term_months);
    expect(now.repayment_frequency).toBe(agreed.repayment_frequency);
    expect(now.total_interest).toBe(agreed.total_interest);
    expect(now.total_expected_repayment).toBe(agreed.total_expected_repayment);
  });

  it('keeps every due date and every instalment on its schedule, unchanged', async () => {
    const now = await query(
      `select installment_number,
              due_date::text as due_date,
              scheduled_principal::text as scheduled_principal,
              scheduled_interest::text as scheduled_interest,
              expected_amount::text as expected_amount
         from public.loan_installments
        where loan_id = $1
        order by installment_number`,
      [loanId],
    );

    // Compared as a whole, in order: an instalment inserted, dropped,
    // re-dated or re-split by a settings save would be a contractual schedule
    // the borrower never agreed to. §8: "Preserve existing contractual
    // schedules for approved loans."
    expect(now).toEqual(installments);
  });

  it('holds the loan to the terms it was approved under, wherever the member moves', async () => {
    const governing = await queryOne<{ version: string; rate: number }>(
      `select v.version, v.member_loan_interest_rate_bps as rate
         from public.loans l
         join public.memberships m on m.id = l.membership_id
         join public.membership_policy_versions v on v.id = m.policy_version_id
        where l.id = $1`,
      [loanId],
    );

    const live = await inForce();

    // `memberships.policy_version_id` is the version this member was enrolled
    // under, and it is not the one in force: that is the provenance the
    // agreement above was priced from, and it is why availability had to be
    // current-state rather than versioned — a switch recorded on the newest
    // version would never reach this member at all.
    //
    // It is deliberately *not* read as "the terms governing this member".
    // Phase 8 separated the two, because reading them as one closed the
    // programme to everybody already in it the moment an Owner saved a
    // figure: see `a save reaches the members already enrolled` below, and
    // the migration `20261204030000_terms_reach_the_members_already_enrolled`.
    expect(governing.version).not.toBe(live?.version);
    expect(governing.rate).toBe(agreed.interest_rate_bps);
  });
});

// ===========================================================================
describeDb('a save reaches the members already enrolled', () => {
  /**
   * The defect this describe exists for.
   *
   * Phase 8's save mints a version, puts it in force and supersedes the one
   * before it. Three things were true at the same time, and together they
   * were a trap:
   *
   *   1. the eight `is_*_enabled` columns are generated, and each began
   *      `status = 'active'`;
   *   2. a membership, a savings account and a benefit claim each freeze the
   *      version they were created under;
   *   3. `membership_policy_allows()` — the gate every posting function
   *      consults — read those columns.
   *
   * So changing the registration fee superseded the version every existing
   * member was frozen to, every gate on it read false, and the programme shut
   * to its own members: no deposit, no application, no approval, no
   * assessment of a claim already recorded, and a portal with its benefits
   * section gone. The full browser regression found it, in `phase3-portal`,
   * which is the first scenario in that run to read a member's own screen
   * after an Owner has saved something.
   *
   * Every test here is one sentence of §8: a change reaches future
   * applications, including applications by existing members, and reaches
   * nothing already recorded.
   */
  let member: { readonly membershipId: string; readonly clientId: string };
  let savingsAccountId: string;
  let frozenVersionId: string;

  beforeAll(async () => {
    // Settings an Owner has configured, so savings and member lending are
    // both open before anybody is enrolled under them.
    const configured = await asUserCommitted(fx.owner, [
      {
        sql: `select public.save_membership_savings_settings(
                50000::bigint, false, 'allowed')`,
      },
      {
        sql: `select public.save_member_lending_settings(
                500, 'per_month', 'flat', 20000,
                5::smallint, 2::smallint, 3::smallint)`,
      },
    ]);
    expect(configured.ok, JSON.stringify(configured)).toBe(true);

    const witness = await queryOne<{ id: string }>(
      `insert into public.profiles (full_name, phone, status)
       values ('Stranding Witness', '+256700044951', 'active')
       returning id`,
    );
    const clientRow = await queryOne<{ id: string }>(
      `insert into public.clients
         (full_name, sex, date_of_birth, phone, occupation, village_area, district)
       values ('Already Enrolled', 'male', '1988-04-04', '+256700044952',
               'Carpenter', 'Bwaise', 'Kampala')
       returning id`,
    );

    const enrolled = await enrolMember(clientRow.id, witness.id, {
      initialDeposit: 100_000,
    });
    if (enrolled.savingsAccountId === null) {
      throw new Error('expected a savings account');
    }

    member = { membershipId: enrolled.membershipId, clientId: clientRow.id };
    savingsAccountId = enrolled.savingsAccountId;
    frozenVersionId = (
      await queryOne<{ id: string }>(
        'select policy_version_id as id from public.memberships where id = $1',
        [member.membershipId],
      )
    ).id;

    // And then the Owner changes a figure, which is all it took.
    await saveGeneral(7000);
  });

  it('leaves the superseded terms permitting what they always permitted', async () => {
    const retired = await queryOne<{
      status: string;
      savings: boolean;
      lending: boolean;
      gate: boolean;
    }>(
      `select status,
              public.membership_policy_allows(id, 'savings') as savings,
              public.membership_policy_allows(id, 'lending') as lending,
              is_savings_enabled as gate
         from public.membership_policy_versions where id = $1`,
      [frozenVersionId],
    );

    // Superseded, and still complete. The two readings are different
    // questions from Phase 8 on: the generated column says "this is not the
    // version the business is running on", and the gate says "these terms
    // answer the questions savings waits on" — which they do, because
    // nothing about them changed when the fee did.
    expect(retired.status).toBe('superseded');
    expect(retired.gate).toBe(false);
    expect(retired.savings).toBe(true);
    expect(retired.lending).toBe(true);
  });

  it('moves the member onto the terms in force, without touching their provenance', async () => {
    const live = await inForce();

    const resolved = await queryOne<{
      governing: string;
      enrolled_under: string;
    }>(
      `select public.membership_governing_policy(m.id) as governing,
              m.policy_version_id as enrolled_under
         from public.memberships m where m.id = $1`,
      [member.membershipId],
    );

    // §7: no transition, no acceptance batch, nobody asked to move anybody.
    expect(resolved.governing).toBe(live?.id);
    // §8: the terms they joined under are still on the record.
    expect(resolved.enrolled_under).toBe(frozenVersionId);
    expect(resolved.governing).not.toBe(resolved.enrolled_under);
  });

  it('still takes their savings deposit', async () => {
    const transactionId = await depositOn(savingsAccountId, 60_000);
    expect(transactionId).toBeTruthy();

    const posted = await queryOne<{ held: string }>(
      `select coalesce(pg_catalog.sum(signed_amount), 0)::text as held
         from public.savings_transactions where savings_account_id = $1`,
      [savingsAccountId],
    );
    expect(Number(posted.held)).toBe(160_000);
  });

  it('still assesses them for a member loan, and quotes the new rate', async () => {
    const assessed = await queryOne<{
      policy_version_id: string;
      policy_version: string;
      blocking_reasons: readonly string[];
    }>(
      `select policy_version_id, policy_version, blocking_reasons
         from public.member_loan_eligibility_of(
                $1, 100000::bigint, 2::smallint, 'monthly', public.business_date())`,
      [member.clientId],
    );

    const live = await inForce();

    // The assessment runs at all, which is what was broken, and it runs
    // against the terms in force: a new application is a future application,
    // whoever makes it. The member may still be short of qualifying months —
    // that is a fact about them — but no reason here is about the policy
    // being shut.
    expect(assessed.policy_version_id).toBe(live?.id);
    expect(assessed.policy_version).toBe(live?.version);
    expect(assessed.blocking_reasons.join(' | ')).not.toMatch(
      /not approved and in force|is not open|undecided/i,
    );
  });

  it('still reads as a member whose programme is running, on their own register row', async () => {
    const row = await queryOne<{
      policy_savings_enabled: boolean;
      policy_member_lending_enabled: boolean;
      policy_version: string;
    }>(
      `select policy_savings_enabled, policy_member_lending_enabled, policy_version
         from public.membership_register where id = $1`,
      [member.membershipId],
    );

    // The portal reads `policy_benefits_enabled` off this view, which is
    // where the Benefits section of a customer's own menu comes from. Savings
    // and lending are the two this installation has decided; all of them read
    // false before the fix, for every member in the book.
    expect(row.policy_savings_enabled).toBe(true);
    expect(row.policy_member_lending_enabled).toBe(true);
  });

  it('judges a month already saved against the minimum that was in force then', async () => {
    // The other direction, and the one §8 states outright: a settings change
    // must not recalculate what is already recorded. The account opened
    // before the save, so any date before today resolves to the terms it was
    // opened under — whatever the business has changed since.
    const resolved = await queryOne<{ past: string; today: string }>(
      `select public.savings_account_governing_policy(
                $1, public.business_date() - 1) as past,
              public.savings_account_governing_policy($1) as today`,
      [savingsAccountId],
    );

    const live = await inForce();

    expect(resolved.past).toBe(frozenVersionId);
    expect(resolved.today).toBe(live?.id);
  });
});

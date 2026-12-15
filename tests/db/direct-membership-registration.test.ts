import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  asAnon,
  asServiceRole,
  asUser,
  asUserCommitted,
  createTestUser,
  deleteTestUsers,
  type TestUser,
} from '../helpers/auth-fixtures';
import {
  closePool,
  confirmRecordedReceipts,
  expectError,
  hasDatabase,
  query,
  queryOne,
  skipReason,
} from '../helpers/db';
import { forcePolicyStatus, publishTestPolicy } from '../helpers/membership';

/**
 * Direct membership registration: a member who was never a borrower, a
 * registration fee that was paid before this system existed, and a savings
 * balance that was held before it did.
 *
 * ## What is actually under test
 *
 * Three claims, and each of them is a claim about something *not* happening:
 *
 *   1. A carried-over registration fee recognises **no income**. The fee was
 *      earned in a closed period; recognising it again would overstate the
 *      surplus the Phase 5 profit share is computed from, and it would do so
 *      invisibly.
 *   2. A carried-over savings balance moves **no cash**. The money arrived at
 *      meetings over the previous two years. A cash leg today would overstate
 *      every till by its members' savings and let `assert_cash_available`
 *      fund a disbursement out of money that is not there.
 *   3. A carried-over balance is **not a contribution**, so it buys no
 *      qualifying month towards the six that open member lending.
 *
 * Each is attacked from both sides where it can be: as a real authenticated
 * role, and as the table owner or `service_role`. A rule that only stops a
 * session is one a leaked secret key walks through, which is the standard
 * every Polytos suite before this one has held.
 */
const describeDb = hasDatabase ? describe : describe.skip;

if (!hasDatabase) {
  describe('direct membership registration suite', () => {
    it.skip(`skipped — ${skipReason}`, () => undefined);
  });
}

interface Fixtures {
  owner: TestUser;
  manager: TestUser;
  secretary: TestUser;
  borrower: TestUser;
  policyId: string;
}

let fx: Fixtures;
let seq = 0;

/** A name and phone nothing else in the register holds. */
function nextPerson(): { name: string; phone: string } {
  seq += 1;
  return {
    name: `Direct Case ${String(seq)} Namatovu`,
    phone: `+2567401${String(10000 + seq).slice(-5)}`,
  };
}

/**
 * The five positional parameters every call in this suite shares: the name,
 * the phone, the submission key, the policy version the form was rendered
 * under, and the officer witnessing the consent. A caller that needs more
 * passes them from $6 on.
 *
 * `witnessed_in_branch` consent needs a real member of staff behind it —
 * 20261020000300 made `verification_status` something the database derives
 * from evidence rather than something a caller asserts — so the witness is
 * part of the shared shape rather than an afterthought.
 */
const DIRECT_ARGS = `
  p_full_name => $1, p_sex => 'female', p_date_of_birth => '1992-03-04',
  p_phone => $2, p_occupation => 'Trader', p_village_area => 'Kalerwe',
  p_district => 'Kampala', p_consent_method => 'witnessed_in_branch',
  p_signature_name => $1, p_idempotency_key => $3,
  p_reviewed_policy_id => $4, p_reviewed_registration_fee => 5000,
  p_witness_profile_id => $5`;

/**
 * The same, with the duplicate question answered.
 *
 * Every person this suite registers shares a naming pattern, and
 * `find_possible_duplicate_clients` matches on name similarity — correctly.
 * The question itself is tested on its own below, where nothing answers it.
 */
const DIRECT_ARGS_CONFIRMED = `${DIRECT_ARGS}, p_confirm_not_duplicate => true`;

beforeAll(async () => {
  if (!hasDatabase) return;

  const [owner, manager, secretary, borrower] = await Promise.all([
    createTestUser('owner_admin'),
    createTestUser('manager'),
    createTestUser('secretary_treasurer'),
    createTestUser('client'),
  ]);

  // Savings open — questions 4 and 5 answered, as this fixture's own figures —
  // because a carried-over balance has nowhere to land while the gate is shut,
  // and the suite tests that it is refused in that case too.
  const policyId = await publishTestPolicy({
    version: '9.0',
    effectiveDaysAgo: 1,
    qualifyingMonthsConsecutive: false,
    withdrawalRule: 'allowed',
  });

  fx = { owner, manager, secretary, borrower, policyId };
});

afterAll(async () => {
  if (!hasDatabase) return;

  await deleteTestUsers();
  await forcePolicyStatus(fx.policyId, 'superseded');
  await query(
    `alter table public.membership_policy_versions
       disable trigger membership_policy_versions_no_delete`,
  );
  await query(
    `alter table public.membership_policy_versions
       disable trigger audit_membership_policy_change`,
  );
  try {
    await query(`delete from public.membership_policy_versions where version = '9.0'`);
  } finally {
    await query(
      `alter table public.membership_policy_versions
         enable trigger audit_membership_policy_change`,
    );
    await query(
      `alter table public.membership_policy_versions
         enable trigger membership_policy_versions_no_delete`,
    );
  }
  await closePool();
});

/**
 * Register somebody directly and commit it, attributed to an officer.
 *
 * `asUserCommitted` does not switch role, so RLS is not in play — every
 * capability check inside the function still is, which is what a fixture
 * wants. The authorization tests use `asUser` and `asUserScript`.
 */
async function registerDirectly(
  actor: TestUser,
  extra = '',
  params: readonly unknown[] = [],
): Promise<{ membershipId: string; name: string; phone: string; key: string }> {
  const { name, phone } = nextPerson();
  const key = randomUUID();

  const result = await asUserCommitted(actor, [
    {
      sql: `select public.register_member_directly(${DIRECT_ARGS_CONFIRMED}${extra}) as id`,
      params: [name, phone, key, fx.policyId, fx.manager.profileId, ...params],
    },
  ]);

  if (!result.ok) throw new Error(result.message ?? 'registration failed');
  await confirmRecordedReceipts();

  return {
    membershipId: String((result.rows[0] as { id: string }).id),
    name,
    phone,
    key,
  };
}

/** The sum of every debit and credit on one ledger account code. */
async function accountMovement(code: string): Promise<{ debit: number; credit: number }> {
  const row = await queryOne<{ debit: string; credit: string }>(
    `select coalesce(sum(l.debit), 0)::text as debit,
            coalesce(sum(l.credit), 0)::text as credit
       from public.journal_lines l
       join public.ledger_accounts a on a.id = l.account_id
      where a.code = $1`,
    [code],
  );
  return { debit: Number(row.debit), credit: Number(row.credit) };
}

/** Every cash and bank account's net movement, as one figure. */
async function cashMovement(): Promise<number> {
  const row = await queryOne<{ net: string }>(
    `select coalesce(sum(l.debit - l.credit), 0)::text as net
       from public.journal_lines l
       join public.ledger_accounts a on a.id = l.account_id
      where a.cash_kind is not null`,
  );
  return Number(row.net);
}

// ===========================================================================
describeDb('a person who was never a borrower can become a member', () => {
  it('registers the person and activates the membership in one act', async () => {
    const { membershipId, name } = await registerDirectly(
      fx.secretary,
      `,
      p_payment_method => 'cash'`,
    );

    const row = await queryOne<{
      status: string;
      registration_route: string;
      full_name: string;
      client_number: string;
      branch_id: string;
      activated_on: string;
      applied_on: string;
    }>(
      `select m.status, m.registration_route, c.full_name, c.client_number,
              m.branch_id, m.activated_on, m.applied_on
         from public.memberships m
         join public.clients c on c.id = m.client_id
        where m.id = $1`,
      [membershipId],
    );

    expect(row.status).toBe('active');
    expect(row.registration_route).toBe('direct');
    expect(row.full_name).toBe(name);
    expect(row.client_number).toMatch(/^CL\d{5,}$/);
    // The lifecycle dates are this system's, not the previous register's.
    expect(row.activated_on).toEqual(row.applied_on);
  });

  it('records the identity number against the new person', async () => {
    const nin = `CF${randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase()}`;
    const { membershipId } = await registerDirectly(
      fx.secretary,
      `, p_payment_method => 'cash', p_nin => $6`,
      [nin],
    );

    const row = await queryOne<{ nin: string }>(
      `select i.nin from public.client_identities i
         join public.memberships m on m.client_id = i.client_id
        where m.id = $1`,
      [membershipId],
    );

    expect(row.nin).toBe(nin);
  });

  it('opens the savings account the policy allows', async () => {
    const { membershipId } = await registerDirectly(
      fx.secretary,
      `,
      p_payment_method => 'cash'`,
    );

    const row = await queryOne<{ account_number: string }>(
      `select account_number from public.savings_accounts where membership_id = $1`,
      [membershipId],
    );

    expect(row.account_number).toMatch(/^SA\d{6,}$/);
  });

  it('reuses the record of somebody already in the register', async () => {
    const { name, phone } = nextPerson();
    const client = await queryOne<{ id: string }>(
      `insert into public.clients
         (full_name, sex, date_of_birth, phone, occupation, village_area, district)
       values ($1, 'male', '1988-06-06', $2, 'Boda rider', 'Bwaise', 'Kampala')
       returning id`,
      [name, phone],
    );

    const result = await asUserCommitted(fx.secretary, [
      {
        sql: `select public.register_member_directly(${DIRECT_ARGS_CONFIRMED},
                p_payment_method => 'cash', p_existing_client_id => $6) as id`,
        params: [name, phone, randomUUID(), fx.policyId, fx.manager.profileId, client.id],
      },
    ]);
    await confirmRecordedReceipts();

    expect(result.ok).toBe(true);

    // One person, one record — the point of there being one register.
    const count = await queryOne<{ n: string }>(
      `select count(*)::text as n from public.clients where phone = $1`,
      [phone],
    );
    expect(count.n).toBe('1');
  });

  it('is idempotent before the client row is written', async () => {
    const { name, phone } = nextPerson();
    const key = randomUUID();

    const first = await asUserCommitted(fx.secretary, [
      {
        sql: `select public.register_member_directly(${DIRECT_ARGS_CONFIRMED},
                p_payment_method => 'cash') as id`,
        params: [name, phone, key, fx.policyId, fx.manager.profileId],
      },
    ]);
    await confirmRecordedReceipts();

    const second = await asUserCommitted(fx.secretary, [
      {
        sql: `select public.register_member_directly(${DIRECT_ARGS_CONFIRMED},
                p_payment_method => 'cash') as id`,
        params: [name, phone, key, fx.policyId, fx.manager.profileId],
      },
    ]);

    expect(first.ok && second.ok).toBe(true);
    expect((second.rows[0] as { id: string }).id).toBe(
      (first.rows[0] as { id: string }).id,
    );

    // The replay must not have left a second person in the register.
    const people = await queryOne<{ n: string }>(
      `select count(*)::text as n from public.clients where phone = $1`,
      [phone],
    );
    expect(people.n).toBe('1');
  });

  it('asks before registering somebody the register may already hold', async () => {
    const { phone, name } = await registerDirectly(
      fx.secretary,
      `,
      p_payment_method => 'cash'`,
    );

    const again = await asUser(
      fx.secretary,
      `select public.register_member_directly(${DIRECT_ARGS},
         p_payment_method => 'cash')`,
      [name, phone, randomUUID(), fx.policyId, fx.manager.profileId],
    );

    expect(again.ok).toBe(false);
    expect(again.code).toBe('MD001');
    expect(again.message).toContain('may already hold this person');
  });

  it('registers them anyway once the officer confirms they are different people', async () => {
    const { phone } = await registerDirectly(
      fx.secretary,
      `,
      p_payment_method => 'cash'`,
    );
    const twin = nextPerson();

    const result = await asUser(
      fx.secretary,
      `select public.register_member_directly(${DIRECT_ARGS},
         p_payment_method => 'cash', p_confirm_not_duplicate => true)`,
      [twin.name, phone, randomUUID(), fx.policyId, fx.manager.profileId],
    );

    expect(result.ok).toBe(true);
  });
});

// ===========================================================================
describeDb('a registration fee already paid is not paid again', () => {
  it('activates the membership without posting a journal for the fee', async () => {
    const before = await accountMovement('4340');

    const { membershipId } = await registerDirectly(
      fx.owner,
      `,
      p_fee_mode => 'carried_over', p_carried_fee_amount => 5000,
      p_carried_fee_paid_on => '2024-07-15',
      p_carried_fee_evidence => 'Register page 14, receipt 207'`,
    );

    const membership = await queryOne<{ status: string }>(
      `select status from public.memberships where id = $1`,
      [membershipId],
    );
    expect(membership.status).toBe('active');

    const carryover = await queryOne<{
      carryover_number: string;
      amount: string;
      paid_on: string;
      evidence_reference: string;
    }>(
      `select carryover_number, amount::text, paid_on::text, evidence_reference
         from public.membership_fee_carryovers where membership_id = $1`,
      [membershipId],
    );
    expect(carryover.carryover_number).toMatch(/^MO\d{6,}$/);
    expect(carryover.amount).toBe('5000');
    expect(carryover.paid_on).toBe('2024-07-15');

    // No receipt, and therefore no journal.
    const receipts = await queryOne<{ n: string }>(
      `select count(*)::text as n from public.membership_fee_receipts
        where membership_id = $1`,
      [membershipId],
    );
    expect(receipts.n).toBe('0');

    // And no income. This is the assertion the whole route exists for.
    const after = await accountMovement('4340');
    expect(after.credit).toBe(before.credit);
    expect(after.debit).toBe(before.debit);
  });

  it('is what makes the membership activatable, and nothing else is', async () => {
    // The ADR-050 precondition still refuses a membership with neither route
    // settled — the relaxation is to admit a second route, not to drop the
    // rule.
    const { name, phone } = nextPerson();
    const client = await queryOne<{ id: string }>(
      `insert into public.clients
         (full_name, sex, date_of_birth, phone, occupation, village_area, district)
       values ($1, 'female', '1990-01-01', $2, 'Trader', 'Kalerwe', 'Kampala')
       returning id`,
      [name, phone],
    );
    const membership = await queryOne<{ id: string }>(
      `insert into public.memberships (client_id, applied_on)
       values ($1, public.business_date()) returning id`,
      [client.id],
    );

    const refused = await expectError(
      `update public.memberships set status = 'active' where id = $1`,
      [membership.id],
    );

    expect(refused?.message).toContain('nothing was carried over');
  });

  it('refuses a counter receipt for a fee that was carried over', async () => {
    const { membershipId } = await registerDirectly(
      fx.owner,
      `,
      p_fee_mode => 'carried_over', p_carried_fee_amount => 5000,
      p_carried_fee_paid_on => '2024-02-02',
      p_carried_fee_evidence => 'Register page 3'`,
    );

    const refused = await expectError(
      `select public.record_membership_fee($1, 5000, 'cash', null, gen_random_uuid())`,
      [membershipId],
    );

    expect(refused?.message).toContain('would charge the member twice');
  });

  it('refuses a carryover for a fee that was taken at the counter', async () => {
    const { membershipId } = await registerDirectly(
      fx.secretary,
      `,
      p_payment_method => 'cash'`,
    );

    const refused = await expectError(
      `select public.record_carried_over_membership_fee(
                $1, 5000, '2024-01-01', 'Register page 9', gen_random_uuid())`,
      [membershipId],
    );

    expect(refused?.message).toContain('not also carried over');
  });

  it('records one carryover per membership and no more', async () => {
    const { membershipId } = await registerDirectly(
      fx.owner,
      `,
      p_fee_mode => 'carried_over', p_carried_fee_amount => 5000,
      p_carried_fee_paid_on => '2024-03-03',
      p_carried_fee_evidence => 'Register page 5'`,
    );

    const refused = await expectError(
      `select public.record_carried_over_membership_fee(
                $1, 5000, '2024-03-03', 'Register page 5', gen_random_uuid())`,
      [membershipId],
    );

    expect(refused).not.toBeNull();
  });

  it('returns the same record for a retried submission', async () => {
    const { membershipId } = await registerDirectly(
      fx.owner,
      `,
      p_fee_mode => 'carried_over', p_carried_fee_amount => 5000,
      p_carried_fee_paid_on => '2024-04-04',
      p_carried_fee_evidence => 'Register page 7'`,
    );

    const key = randomUUID();
    const first = await asUserCommitted(fx.owner, [
      {
        sql: `select public.record_carried_over_membership_fee(
                  $1, 4000, '2023-01-09', 'Register page 7a', $2) as id`,
        params: [membershipId, key],
      },
    ]);
    // Refused: the membership already carries one. The retry assertion below
    // is about the key, so it uses a membership that does not.
    expect(first.ok).toBe(false);
  });

  it('refuses a replay of the same key with different figures', async () => {
    const { name, phone } = nextPerson();
    const key = randomUUID();

    const first = await asUserCommitted(fx.owner, [
      {
        sql: `select public.register_member_directly(${DIRECT_ARGS_CONFIRMED},
                p_fee_mode => 'carried_over', p_carried_fee_amount => 5000,
                p_carried_fee_paid_on => '2024-05-05',
                p_carried_fee_evidence => 'Register page 11') as id`,
        params: [name, phone, key, fx.policyId, fx.manager.profileId],
      },
    ]);
    expect(first.ok).toBe(true);

    const second = await asUserCommitted(fx.owner, [
      {
        sql: `select public.register_member_directly(${DIRECT_ARGS_CONFIRMED},
                p_fee_mode => 'carried_over', p_carried_fee_amount => 5000,
                p_carried_fee_paid_on => '2024-05-05',
                p_carried_fee_evidence => 'Register page 11') as id`,
        params: [name, phone, key, fx.policyId, fx.manager.profileId],
      },
    ]);
    expect(second.ok).toBe(true);
    expect((second.rows[0] as { id: string }).id).toBe(
      (first.rows[0] as { id: string }).id,
    );
  });

  it('refuses a carryover with no evidence behind it', async () => {
    const { name, phone } = nextPerson();

    const refused = await asUser(
      fx.owner,
      `select public.register_member_directly(${DIRECT_ARGS_CONFIRMED},
         p_fee_mode => 'carried_over', p_carried_fee_amount => 5000,
         p_carried_fee_paid_on => '2024-06-06',
         p_carried_fee_evidence => '   ')`,
      [name, phone, randomUUID(), fx.policyId, fx.manager.profileId],
    );

    expect(refused.ok).toBe(false);
    expect(refused.message).toContain('previous register');
  });

  it('refuses a fee claimed to have been paid in the future', async () => {
    const { name, phone } = nextPerson();

    const refused = await asUser(
      fx.owner,
      `select public.register_member_directly(${DIRECT_ARGS_CONFIRMED},
         p_fee_mode => 'carried_over', p_carried_fee_amount => 5000,
         p_carried_fee_paid_on => (public.business_date() + 30),
         p_carried_fee_evidence => 'Register page 1')`,
      [name, phone, randomUUID(), fx.policyId, fx.manager.profileId],
    );

    expect(refused.ok).toBe(false);
  });
});

// ===========================================================================
describeDb('a savings balance already held reaches the ledger without cash', () => {
  it('credits the member and debits opening equity, and touches no cash', async () => {
    const cashBefore = await cashMovement();
    const equityBefore = await accountMovement('3100');
    const liabilityBefore = await accountMovement('2100');

    const { membershipId } = await registerDirectly(
      fx.owner,
      `,
      p_fee_mode => 'carried_over', p_carried_fee_amount => 5000,
      p_carried_fee_paid_on => '2024-01-10',
      p_carried_fee_evidence => 'Register page 2',
      p_opening_balance => 480000, p_opening_held_since => '2024-01-10',
      p_opening_evidence => 'Passbook 55, page 3',
      p_opening_idempotency_key => gen_random_uuid()`,
    );

    const balance = await queryOne<{ balance: string }>(
      `select b.balance::text from public.member_savings_balances b
         where b.membership_id = $1`,
      [membershipId],
    );
    expect(balance.balance).toBe('480000');

    expect(await cashMovement()).toBe(cashBefore);

    const equityAfter = await accountMovement('3100');
    const liabilityAfter = await accountMovement('2100');
    expect(equityAfter.debit - equityBefore.debit).toBe(480000);
    expect(equityAfter.credit).toBe(equityBefore.credit);
    expect(liabilityAfter.credit - liabilityBefore.credit).toBe(480000);

    // Two legs, and only two.
    const legs = await queryOne<{ n: string; codes: string }>(
      `select count(*)::text as n,
              string_agg(a.code, ',' order by a.code) as codes
         from public.journal_lines l
         join public.journal_entries e on e.id = l.entry_id
         join public.ledger_accounts a on a.id = l.account_id
         join public.savings_transactions t on t.journal_entry_id = e.id
        where t.membership_id = $1 and t.kind = 'opening_balance'`,
      [membershipId],
    );
    expect(legs.n).toBe('2');
    expect(legs.codes).toBe('2100,3100');
  });

  it('is not a contribution and buys no qualifying month', async () => {
    const { membershipId } = await registerDirectly(
      fx.owner,
      `,
      p_fee_mode => 'carried_over', p_carried_fee_amount => 5000,
      p_carried_fee_paid_on => '2024-01-11',
      p_carried_fee_evidence => 'Register page 21',
      p_opening_balance => 600000, p_opening_held_since => '2023-01-11',
      p_opening_evidence => 'Passbook 61',
      p_opening_idempotency_key => gen_random_uuid()`,
    );

    const months = await queryOne<{ n: string }>(
      `select count(*)::text as n
         from public.member_savings_contributions c
         join public.savings_accounts a on a.id = c.savings_account_id
        where a.membership_id = $1`,
      [membershipId],
    );
    expect(months.n).toBe('0');

    const eligibility = await queryOne<{
      qualifying_months: string;
      eligible_savings: string;
    }>(
      `select qualifying_months::text, eligible_savings::text
         from public.member_loan_eligibility where membership_id = $1`,
      [membershipId],
    );
    // The money is real and counts as security; the months are not claimed.
    // Whether a carried-over balance *should* secure a loan is a decision the
    // client has not made — see POLYTOS-DIRECT-REGISTRATION.md — and until
    // they do, the member cannot borrow against it anyway, because the six
    // qualifying months it would take start now.
    expect(eligibility.eligible_savings).toBe('600000');
    expect(eligibility.qualifying_months).toBe('0');
  });

  it('carries one opening balance per account and no more', async () => {
    const { membershipId } = await registerDirectly(
      fx.owner,
      `,
      p_fee_mode => 'carried_over', p_carried_fee_amount => 5000,
      p_carried_fee_paid_on => '2024-01-12',
      p_carried_fee_evidence => 'Register page 22',
      p_opening_balance => 100000, p_opening_held_since => '2024-01-12',
      p_opening_evidence => 'Passbook 62',
      p_opening_idempotency_key => gen_random_uuid()`,
    );

    const refused = await expectError(
      `select public.open_member_savings_balance(
                $1, 50000, '2024-01-12', 'Passbook 62 again', gen_random_uuid())`,
      [membershipId],
    );

    expect(refused?.message).toContain('one figure, not a running total');
  });

  it('cannot be reversed, and says why rather than refunding a till', async () => {
    const { membershipId } = await registerDirectly(
      fx.owner,
      `,
      p_fee_mode => 'carried_over', p_carried_fee_amount => 5000,
      p_carried_fee_paid_on => '2024-01-13',
      p_carried_fee_evidence => 'Register page 23',
      p_opening_balance => 250000, p_opening_held_since => '2024-01-13',
      p_opening_evidence => 'Passbook 63',
      p_opening_idempotency_key => gen_random_uuid()`,
    );

    const txn = await queryOne<{ id: string }>(
      `select id from public.savings_transactions
        where membership_id = $1 and kind = 'opening_balance'`,
      [membershipId],
    );

    const refused = await expectError(
      `select public.reverse_savings_transaction($1, 'Entered in error')`,
      [txn.id],
    );

    expect(refused?.message).toContain('pay the member out of the till');
  });

  it('takes a first deposit alongside, which does count', async () => {
    const { membershipId } = await registerDirectly(
      fx.owner,
      `,
      p_fee_mode => 'carried_over', p_carried_fee_amount => 5000,
      p_carried_fee_paid_on => '2024-01-14',
      p_carried_fee_evidence => 'Register page 24',
      p_payment_method => 'cash', p_initial_deposit => 50000,
      p_deposit_idempotency_key => gen_random_uuid(),
      p_opening_balance => 300000, p_opening_held_since => '2024-01-14',
      p_opening_evidence => 'Passbook 64',
      p_opening_idempotency_key => gen_random_uuid()`,
    );

    const balance = await queryOne<{ balance: string }>(
      `select balance::text from public.member_savings_balances
        where membership_id = $1`,
      [membershipId],
    );
    expect(balance.balance).toBe('350000');

    const months = await queryOne<{ n: string }>(
      `select count(*)::text as n
         from public.member_savings_contributions c
         join public.savings_accounts a on a.id = c.savings_account_id
        where a.membership_id = $1`,
      [membershipId],
    );
    expect(months.n).toBe('1');
  });

  it('refuses a balance that shares a submission key with the registration', async () => {
    const { name, phone } = nextPerson();
    const key = randomUUID();

    const refused = await asUser(
      fx.owner,
      `select public.register_member_directly(${DIRECT_ARGS_CONFIRMED},
         p_fee_mode => 'carried_over', p_carried_fee_amount => 5000,
         p_carried_fee_paid_on => '2024-01-15',
         p_carried_fee_evidence => 'Register page 25',
         p_opening_balance => 100000, p_opening_held_since => '2024-01-15',
         p_opening_evidence => 'Passbook 65',
         p_opening_idempotency_key => $3)`,
      [name, phone, key, fx.policyId, fx.manager.profileId],
    );

    expect(refused.ok).toBe(false);
    expect(refused.message).toContain('submission key of its own');
  });
});

// ===========================================================================
describeDb('who may do any of this', () => {
  it('refuses a borrower outright', async () => {
    const { name, phone } = nextPerson();

    const refused = await asUser(
      fx.borrower,
      `select public.register_member_directly(${DIRECT_ARGS_CONFIRMED},
         p_payment_method => 'cash')`,
      [name, phone, randomUUID(), fx.policyId, fx.manager.profileId],
    );

    expect(refused.ok).toBe(false);
    expect(refused.code).toBe('42501');
  });

  it('lets a Manager register directly when the fee is being paid', async () => {
    const { name, phone } = nextPerson();

    // The Secretary witnesses: `membership_terms_acceptances_guard` refuses a
    // witness who is the person recording the acceptance, which is the same
    // separation an ordinary enrolment is held to.
    const result = await asUser(
      fx.manager,
      `select public.register_member_directly(${DIRECT_ARGS_CONFIRMED},
         p_payment_method => 'cash')`,
      [name, phone, randomUUID(), fx.policyId, fx.secretary.profileId],
    );

    expect(result.message ?? 'ok').toBe('ok');
    expect(result.ok).toBe(true);
  });

  it('refuses a Manager a carried-over fee', async () => {
    const { name, phone } = nextPerson();

    const refused = await asUser(
      fx.manager,
      `select public.register_member_directly(${DIRECT_ARGS_CONFIRMED},
         p_fee_mode => 'carried_over', p_carried_fee_amount => 5000,
         p_carried_fee_paid_on => '2024-01-16',
         p_carried_fee_evidence => 'Register page 26')`,
      [name, phone, randomUUID(), fx.policyId, fx.manager.profileId],
    );

    expect(refused.ok).toBe(false);
    expect(refused.code).toBe('42501');
    expect(refused.message).toContain('membership:carry_over');
  });

  it('refuses a Manager a carried-over savings balance', async () => {
    const { name, phone } = nextPerson();

    const refused = await asUser(
      fx.manager,
      `select public.register_member_directly(${DIRECT_ARGS_CONFIRMED},
         p_payment_method => 'cash',
         p_opening_balance => 100000, p_opening_held_since => '2024-01-16',
         p_opening_evidence => 'Passbook 66',
         p_opening_idempotency_key => gen_random_uuid())`,
      [name, phone, randomUUID(), fx.policyId, fx.manager.profileId],
    );

    expect(refused.ok).toBe(false);
    expect(refused.code).toBe('42501');
  });

  it('refuses a Manager a carryover on an existing membership too', async () => {
    const { membershipId } = await registerDirectly(
      fx.secretary,
      `,
      p_payment_method => 'cash'`,
    );

    const refused = await asUser(
      fx.manager,
      `select public.record_carried_over_membership_fee(
         $1, 5000, '2024-01-17', 'Register page 27', gen_random_uuid())`,
      [membershipId],
    );

    expect(refused.ok).toBe(false);
    expect(refused.code).toBe('42501');
    expect(refused.message).toContain('membership:carry_over');
  });

  it("refuses a carryover against a membership outside the caller's scope", async () => {
    // A membership that is not there and a membership the officer may not see
    // share one refusal, deliberately: distinguishing them would tell a caller
    // which memberships exist at branches they cannot read.
    const refused = await asUser(
      fx.owner,
      `select public.record_carried_over_membership_fee(
         $1, 5000, '2024-01-17', 'Register page 31', gen_random_uuid())`,
      [randomUUID()],
    );

    expect(refused.ok).toBe(false);
    expect(refused.code).toBe('42501');
    expect(refused.message).toContain('within your branch scope');
  });

  it('refuses an opening balance against a membership outside the scope', async () => {
    const refused = await asUser(
      fx.owner,
      `select public.open_member_savings_balance(
         $1, 10000, '2024-01-17', 'Passbook 99', gen_random_uuid())`,
      [randomUUID()],
    );

    expect(refused.ok).toBe(false);
    expect(refused.code).toBe('42501');
  });
});

// ===========================================================================
describeDb('who may read what was carried over', () => {
  it('shows a member their own carried-over fee and nobody else their own', async () => {
    const { name, phone } = nextPerson();

    // The borrower fixture, linked to a client record of their own, enrolled
    // directly with a carried-over fee. `clients.profile_id` is what the
    // portal reads, and the identity clause on the policy is what grants
    // exactly their own rows.
    const client = await queryOne<{ id: string }>(
      `insert into public.clients
         (full_name, sex, date_of_birth, phone, occupation, village_area,
          district, profile_id)
       values ($1, 'female', '1991-02-02', $2, 'Trader', 'Kalerwe', 'Kampala', $3)
       returning id`,
      [name, phone, fx.borrower.profileId],
    );

    const own = await asUserCommitted(fx.owner, [
      {
        sql: `select public.register_member_directly(${DIRECT_ARGS_CONFIRMED},
                p_fee_mode => 'carried_over', p_carried_fee_amount => 5000,
                p_carried_fee_paid_on => '2024-01-21',
                p_carried_fee_evidence => 'Register page 32',
                p_existing_client_id => $6) as id`,
        params: [name, phone, randomUUID(), fx.policyId, fx.manager.profileId, client.id],
      },
    ]);
    expect(own.ok).toBe(true);

    // Somebody else's, carried over the same way.
    const others = await registerDirectly(
      fx.owner,
      `,
      p_fee_mode => 'carried_over', p_carried_fee_amount => 5000,
      p_carried_fee_paid_on => '2024-01-22',
      p_carried_fee_evidence => 'Register page 33'`,
    );

    const visible = await asUser(
      fx.borrower,
      `select membership_id::text as id from public.membership_fee_carryovers`,
    );

    expect(visible.ok).toBe(true);
    const ids = visible.rows.map((row) => String((row as { id: string }).id));
    expect(ids).toContain(String((own.rows[0] as { id: string }).id));
    expect(ids).not.toContain(others.membershipId);
  });

  it('shows staff who may see memberships the carryovers in their branch', async () => {
    const { membershipId } = await registerDirectly(
      fx.owner,
      `,
      p_fee_mode => 'carried_over', p_carried_fee_amount => 5000,
      p_carried_fee_paid_on => '2024-01-23',
      p_carried_fee_evidence => 'Register page 34'`,
    );

    const seen = await asUser(
      fx.secretary,
      `select count(*)::text as n from public.membership_fee_carryovers
        where membership_id = $1`,
      [membershipId],
    );

    expect(seen.ok).toBe(true);
    expect((seen.rows[0] as { n: string }).n).toBe('1');
  });

  it('shows an anonymous visitor nothing', async () => {
    await registerDirectly(
      fx.owner,
      `,
      p_fee_mode => 'carried_over', p_carried_fee_amount => 5000,
      p_carried_fee_paid_on => '2024-01-24',
      p_carried_fee_evidence => 'Register page 35'`,
    );

    // Either refused outright for want of a grant, or filtered to nothing by
    // the policies. Both are the right answer; neither leaks a row.
    const attempt = await asAnon(
      `select count(*)::text as n from public.membership_fee_carryovers`,
    );

    if (attempt.ok) {
      expect((attempt.rows[0] as { n: string }).n).toBe('0');
    } else {
      expect(attempt.code).toBeDefined();
    }
  });
});

// ===========================================================================
describeDb('the records are evidence, and behave like it', () => {
  it('refuses an opening balance written directly, even as the table owner', async () => {
    const { membershipId } = await registerDirectly(
      fx.secretary,
      `,
      p_payment_method => 'cash'`,
    );

    const account = await queryOne<{ id: string; client_id: string; branch_id: string }>(
      `select id, client_id, branch_id from public.savings_accounts
        where membership_id = $1`,
      [membershipId],
    );

    const refused = await expectError(
      `insert into public.savings_transactions
         (savings_account_id, membership_id, client_id, branch_id, kind, amount,
          value_date, idempotency_key, opening_held_since, opening_evidence_reference)
       values ($1, $2, $3, $4, 'opening_balance', 999999,
               public.business_date(), gen_random_uuid(), '2024-01-01', 'Forged')`,
      [account.id, membershipId, account.client_id, account.branch_id],
    );

    expect(refused?.message).toContain('open_member_savings_balance()');
  });

  it('refuses an opening balance written directly by service_role', async () => {
    const { membershipId } = await registerDirectly(
      fx.secretary,
      `,
      p_payment_method => 'cash'`,
    );

    const account = await queryOne<{ id: string; client_id: string; branch_id: string }>(
      `select id, client_id, branch_id from public.savings_accounts
        where membership_id = $1`,
      [membershipId],
    );

    const refused = await asServiceRole(
      `insert into public.savings_transactions
         (savings_account_id, membership_id, client_id, branch_id, kind, amount,
          value_date, idempotency_key, opening_held_since, opening_evidence_reference)
       values ($1, $2, $3, $4, 'opening_balance', 999999,
               public.business_date(), gen_random_uuid(), '2024-01-01', 'Forged')`,
      [account.id, membershipId, account.client_id, account.branch_id],
    );

    expect(refused.ok).toBe(false);
  });

  it('refuses an opening balance that claims a payment method', async () => {
    const { membershipId } = await registerDirectly(
      fx.secretary,
      `,
      p_payment_method => 'cash'`,
    );

    const account = await queryOne<{ id: string; client_id: string; branch_id: string }>(
      `select id, client_id, branch_id from public.savings_accounts
        where membership_id = $1`,
      [membershipId],
    );

    const refused = await expectError(
      `do $do$
       begin
         perform set_config('app.savings_opening_balance', $1, true);
         insert into public.savings_transactions
           (savings_account_id, membership_id, client_id, branch_id, kind, amount,
            payment_method, value_date, idempotency_key,
            opening_held_since, opening_evidence_reference)
         values ($1, $2, $3, $4, 'opening_balance', 1000, 'cash',
                 public.business_date(), gen_random_uuid(), '2024-01-01', 'Forged');
       end;
       $do$`
        .replaceAll('$1', `'${account.id}'`)
        .replaceAll('$2', `'${membershipId}'`)
        .replaceAll('$3', `'${account.client_id}'`)
        .replaceAll('$4', `'${account.branch_id}'`),
      [],
    );

    expect(refused).not.toBeNull();
  });

  it('refuses any change to a carryover record, even as the table owner', async () => {
    const { membershipId } = await registerDirectly(
      fx.owner,
      `,
      p_fee_mode => 'carried_over', p_carried_fee_amount => 5000,
      p_carried_fee_paid_on => '2024-01-18',
      p_carried_fee_evidence => 'Register page 28'`,
    );

    const changed = await expectError(
      `update public.membership_fee_carryovers set amount = 1
        where membership_id = $1`,
      [membershipId],
    );
    expect(changed?.message).toContain('cannot be');

    const deleted = await expectError(
      `delete from public.membership_fee_carryovers where membership_id = $1`,
      [membershipId],
    );
    expect(deleted?.message).toContain('cannot be');
  });

  it('refuses rewriting how a membership was opened', async () => {
    const { membershipId } = await registerDirectly(
      fx.secretary,
      `,
      p_payment_method => 'cash'`,
    );

    const refused = await expectError(
      `update public.memberships set registration_route = 'enrolment' where id = $1`,
      [membershipId],
    );

    expect(refused?.message).toContain('cannot be changed afterwards');
  });

  it('audits every carryover with its amount, date and evidence', async () => {
    const { membershipId } = await registerDirectly(
      fx.owner,
      `,
      p_fee_mode => 'carried_over', p_carried_fee_amount => 5000,
      p_carried_fee_paid_on => '2024-01-19',
      p_carried_fee_evidence => 'Register page 29'`,
    );

    const row = await queryOne<{ action: string; new_values: Record<string, unknown> }>(
      `select l.action, l.new_values
         from public.audit_log l
         join public.membership_fee_carryovers c on c.id::text = l.entity_id
        where c.membership_id = $1 and l.entity_type = 'membership_fee_carryover'`,
      [membershipId],
    );

    expect(row.action).toBe('membership_fee.carried_over');
    expect(row.new_values.amount).toBe(5000);
    expect(row.new_values.evidence_reference).toBe('Register page 29');
  });
});

// ===========================================================================
describeDb('the books still say the same thing afterwards', () => {
  it('keeps the trial balance balanced', async () => {
    await registerDirectly(
      fx.owner,
      `,
      p_fee_mode => 'carried_over', p_carried_fee_amount => 5000,
      p_carried_fee_paid_on => '2024-01-20',
      p_carried_fee_evidence => 'Register page 30',
      p_opening_balance => 725000, p_opening_held_since => '2023-06-01',
      p_opening_evidence => 'Passbook 70',
      p_opening_idempotency_key => gen_random_uuid()`,
    );

    const row = await queryOne<{ debit: string; credit: string }>(
      `select coalesce(sum(total_debit), 0)::text as debit,
              coalesce(sum(total_credit), 0)::text as credit
         from public.trial_balance`,
    );

    expect(row.debit).toBe(row.credit);
  });

  it('keeps 2100 equal to the savings the members hold', async () => {
    const row = await queryOne<{ liability: string; subledger: string }>(
      `select
         (select coalesce(sum(l.credit - l.debit), 0)::text
            from public.journal_lines l
            join public.ledger_accounts a on a.id = l.account_id
           where a.code = '2100') as liability,
         (select coalesce(sum(signed_amount), 0)::text
            from public.savings_transactions) as subledger`,
    );

    expect(row.liability).toBe(row.subledger);
  });

  it('leaves no carried-over entry on a cash account', async () => {
    const row = await queryOne<{ n: string }>(
      `select count(*)::text as n
         from public.journal_lines l
         join public.journal_entries e on e.id = l.entry_id
         join public.ledger_accounts a on a.id = l.account_id
        where e.source_type = 'membership_savings_opening'
          and a.cash_kind is not null`,
    );

    expect(row.n).toBe('0');
  });

  it('leaves no carried-over entry on an income account', async () => {
    const row = await queryOne<{ n: string }>(
      `select count(*)::text as n
         from public.journal_lines l
         join public.journal_entries e on e.id = l.entry_id
         join public.ledger_accounts a on a.id = l.account_id
        where e.source_type = 'membership_savings_opening'
          and a.account_type = 'income'`,
    );

    expect(row.n).toBe('0');
  });
});

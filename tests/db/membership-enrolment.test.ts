import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  asUser,
  asUserCommitted,
  asUserScript,
  createTestUser,
  deleteTestUsers,
  type TestUser,
} from '../helpers/auth-fixtures';
import {
  closePool,
  expectError,
  hasDatabase,
  inRollbackTransaction,
  query,
  queryOne,
  skipReason,
} from '../helpers/db';
import { forcePolicyStatus, publishTestPolicy } from '../helpers/membership';

/**
 * Enrolment, the ADR-050 activation preconditions, and consent that can be
 * checked.
 *
 * ## What these are really testing
 *
 * Phase 1 shipped a membership record with no way to become a member. The two
 * things it promised Phase 2 would add are the two things most worth
 * attacking:
 *
 *   1. A membership must not reach `active` unless the registration fee has
 *      actually reached the ledger and a **verified** acceptance of the
 *      member's own policy version exists.
 *   2. A typed name must not count as consent.
 *
 * Both are enforced inside the database, above the trusted-path exemption, so
 * each is attacked twice: as a real authenticated role, and as the table
 * owner. A rule that only stops a session is one a leaked service key walks
 * through.
 */
const describeDb = hasDatabase ? describe : describe.skip;

if (!hasDatabase) {
  describe('membership enrolment suite', () => {
    it.skip(`skipped — ${skipReason}`, () => undefined);
  });
}

interface Fixtures {
  owner: TestUser;
  manager: TestUser;
  secretary: TestUser;
  borrower: TestUser;
  policyId: string;
  /** A client with no membership, replaced for each test that consumes one. */
  nextClient: () => Promise<string>;
}

let fx: Fixtures;
let clientSeq = 0;

async function makeClient(name: string, phone: string): Promise<string> {
  const row = await queryOne<{ id: string }>(
    `insert into public.clients
       (full_name, sex, date_of_birth, phone, occupation, village_area, district)
     values ($1, 'female', '1990-01-01', $2, 'Trader', 'Kalerwe', 'Kampala')
     returning id`,
    [name, phone],
  );
  return row.id;
}

beforeAll(async () => {
  if (!hasDatabase) return;

  const [owner, manager, secretary, borrower] = await Promise.all([
    createTestUser('owner_admin'),
    createTestUser('manager'),
    createTestUser('secretary_treasurer'),
    createTestUser('client'),
  ]);

  const policyId = await publishTestPolicy({
    version: '7.0',
    effectiveDaysAgo: 1,
    qualifyingMonthsConsecutive: false,
    withdrawalRule: 'allowed',
  });

  fx = {
    owner,
    manager,
    secretary,
    borrower,
    policyId,
    nextClient: async () => {
      clientSeq += 1;
      return makeClient(
        `Enrolment Case ${clientSeq}`,
        `+2567002${String(10000 + clientSeq).slice(-5)}`,
      );
    },
  };
});

afterAll(async () => {
  if (!hasDatabase) return;

  await deleteTestUsers();
  // The signature object this suite uploads. `storage.objects` is global
  // state that `deleteTestUsers` knows nothing about, so a file left here
  // would be counted by the next suite that asks what is in the bucket —
  // which is exactly how `rls-savings.test.ts` started failing in a full run
  // and passing on its own.
  await query(`delete from storage.objects where bucket_id = 'membership-consent'`);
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
    await query(`delete from public.membership_policy_versions where version = '7.0'`);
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

/** A pending membership with nothing else done to it. */
async function pendingMembership(): Promise<{ id: string; clientId: string }> {
  const clientId = await fx.nextClient();
  const row = await queryOne<{ id: string }>(
    `insert into public.memberships (client_id, applied_on)
     values ($1, public.business_date()) returning id`,
    [clientId],
  );
  return { id: row.id, clientId };
}

// ===========================================================================
describeDb('a membership cannot be activated without a posted fee', () => {
  it('refuses activation when no fee has been taken', async () => {
    const { id } = await pendingMembership();

    const refused = await expectError(
      `update public.memberships set status = 'active' where id = $1`,
      [id],
    );

    expect(refused?.message).toContain('registration fee has not been posted');
  });

  it('refuses activation when the fee was taken and then reversed', async () => {
    const { id } = await pendingMembership();

    const receipt = await queryOne<{ id: string }>(
      `select public.record_membership_fee($1, 5000, 'cash', null, gen_random_uuid()) as id`,
      [id],
    );
    await query(
      `insert into public.membership_terms_acceptances
         (membership_id, policy_version_id, accepted_at, signature_name,
          consent_method, witness_profile_id)
       select $1, policy_version_id, pg_catalog.now(), 'Signed', 'witnessed_in_branch', $2
         from public.memberships where id = $1`,
      [id, fx.manager.profileId],
    );

    // Reversed, so the ledger no longer carries it.
    await query(`select public.reverse_membership_fee($1, 'Posted in error')`, [
      receipt.id,
    ]);

    const refused = await expectError(
      `update public.memberships set status = 'active' where id = $1`,
      [id],
    );

    expect(refused?.message).toContain('registration fee has not been posted');
  });

  it('refuses activation when the journal entry behind the fee was reversed', async () => {
    // The receipt still says `posted`; its journal does not. The precondition
    // reads the journal, which is what "successfully posted" has to mean.
    const { id } = await pendingMembership();

    // Two statements, deliberately. A single query that both posts the fee
    // and reads the receipt back finds nothing: the row the function inserts
    // is not in the snapshot the enclosing statement is already reading under.
    const posting = await queryOne<{ id: string }>(
      `select public.record_membership_fee(
                $1, 5000, 'cash', null, gen_random_uuid()) as id`,
      [id],
    );
    const receipt = await queryOne<{ id: string; journal_entry_id: string }>(
      `select id, journal_entry_id
         from public.membership_fee_receipts where id = $1`,
      [posting.id],
    );
    await query(
      `insert into public.membership_terms_acceptances
         (membership_id, policy_version_id, accepted_at, signature_name,
          consent_method, witness_profile_id)
       select $1, policy_version_id, pg_catalog.now(), 'Signed', 'witnessed_in_branch', $2
         from public.memberships where id = $1`,
      [id, fx.manager.profileId],
    );

    const posted = await queryOne<{ ok: boolean }>(
      `select public.membership_fee_is_posted($1) as ok`,
      [id],
    );
    expect(posted.ok).toBe(true);

    // Stamp the entry as reversed without touching the receipt.
    await query(
      `alter table public.journal_entries disable trigger journal_entries_guard_update`,
    );
    try {
      await query(
        `update public.journal_entries
            set reversed_by_entry_id = (
              select id from public.journal_entries
               where id <> $1 order by entry_number limit 1)
          where id = $1`,
        [receipt.journal_entry_id],
      );
    } finally {
      await query(
        `alter table public.journal_entries enable trigger journal_entries_guard_update`,
      );
    }

    const stillPosted = await queryOne<{ ok: boolean }>(
      `select public.membership_fee_is_posted($1) as ok`,
      [id],
    );
    expect(stillPosted.ok, 'a reversed entry is not a posted fee').toBe(false);

    const refused = await expectError(
      `update public.memberships set status = 'active' where id = $1`,
      [id],
    );
    expect(refused?.message).toContain('registration fee has not been posted');
  });

  it('refuses the activation from a Manager too, not only from the table owner', async () => {
    const { id } = await pendingMembership();

    const refused = await asUser(
      fx.manager,
      `update public.memberships set status = 'active' where id = $1`,
      [id],
    );

    expect(refused.ok).toBe(false);
    expect(refused.message ?? '').toContain('registration fee has not been posted');
  });

  it('refuses a fee that is not the published amount', async () => {
    const { id } = await pendingMembership();

    const refused = await expectError(
      `select public.record_membership_fee($1, 4000, 'cash', null, gen_random_uuid())`,
      [id],
    );

    expect(refused?.message).toContain('5000');
  });
});

// ===========================================================================
describeDb('a membership cannot be activated without verified consent', () => {
  it('refuses activation when the fee is posted but nothing was accepted', async () => {
    const { id } = await pendingMembership();
    await query(
      `select public.record_membership_fee($1, 5000, 'cash', null, gen_random_uuid())`,
      [id],
    );

    const refused = await expectError(
      `update public.memberships set status = 'active' where id = $1`,
      [id],
    );

    expect(refused?.message).toContain('no verified acceptance');
  });

  it('refuses an acceptance of a different policy version', async () => {
    const other = await publishTestPolicy({
      version: '7.9',
      effectiveDaysAgo: 40,
      status: 'superseded',
    });

    const { id } = await pendingMembership();
    await query(
      `select public.record_membership_fee($1, 5000, 'cash', null, gen_random_uuid())`,
      [id],
    );
    await query(
      `insert into public.membership_terms_acceptances
         (membership_id, policy_version_id, accepted_at, signature_name,
          consent_method, witness_profile_id)
       values ($1, $2, pg_catalog.now(), 'Signed', 'witnessed_in_branch', $3)`,
      [id, other, fx.manager.profileId],
    );

    const refused = await expectError(
      `update public.memberships set status = 'active' where id = $1`,
      [id],
    );

    expect(refused?.message).toContain('no verified acceptance');
  });

  it('refuses an acceptance that is nothing but a typed name', async () => {
    const { id } = await pendingMembership();

    const refused = await expectError(
      `insert into public.membership_terms_acceptances
         (membership_id, policy_version_id, accepted_at, signature_name,
          consent_method)
       select $1, policy_version_id, pg_catalog.now(), 'Any Name I Like',
              'legacy_typed_name'
         from public.memberships where id = $1`,
      [id],
    );

    expect(refused?.message).toContain('must use a method that can be checked');
  });

  it('refuses a caller-supplied verified flag, even from the table owner', async () => {
    // The whole Phase 1 defect in one assertion: the column is derived, and
    // asserting it does not make it so.
    const { id } = await pendingMembership();

    await query(
      `insert into public.membership_terms_acceptances
         (membership_id, policy_version_id, accepted_at, signature_name,
          consent_method, witness_profile_id, verification_status)
       select $1, policy_version_id, pg_catalog.now(), 'Signed',
              'witnessed_in_branch', $2, 'verified'
         from public.memberships where id = $1`,
      [id, fx.manager.profileId],
    );

    // It verified — but because the witness is real, not because the caller
    // said so. The next case proves the difference.
    const row = await queryOne<{ verification_status: string }>(
      `select verification_status from public.membership_terms_acceptances
        where membership_id = $1`,
      [id],
    );
    expect(row.verification_status).toBe('verified');

    const { id: second } = await pendingMembership();
    const refused = await expectError(
      `insert into public.membership_terms_acceptances
         (membership_id, policy_version_id, accepted_at, signature_name,
          consent_method, witness_profile_id, verification_status)
       select $1, policy_version_id, pg_catalog.now(), 'Signed',
              'witnessed_in_branch',
              '00000000-0000-4000-8000-00000000dead'::uuid, 'verified'
         from public.memberships where id = $1`,
      [second],
    );

    expect(
      refused?.message,
      'a verified flag with no real witness behind it is refused',
    ).toContain('must be a member of staff');
  });

  it('refuses a witness who is the person recording the acceptance', async () => {
    const { id } = await pendingMembership();

    const refused = await asUser(
      fx.manager,
      `insert into public.membership_terms_acceptances
         (membership_id, policy_version_id, accepted_at, signature_name,
          consent_method, witness_profile_id)
       select $1, policy_version_id, pg_catalog.now(), 'Signed',
              'witnessed_in_branch', $2
         from public.memberships where id = $1`,
      [id, fx.manager.profileId],
    );

    expect(refused.ok).toBe(false);
    expect(refused.message ?? '').toMatch(/witness cannot be the person recording/i);
  });

  it('refuses a witness whose account is suspended', async () => {
    const suspended = await createTestUser('manager', 'suspended');
    const { id } = await pendingMembership();

    const refused = await expectError(
      `insert into public.membership_terms_acceptances
         (membership_id, policy_version_id, accepted_at, signature_name,
          consent_method, witness_profile_id)
       select $1, policy_version_id, pg_catalog.now(), 'Signed',
              'witnessed_in_branch', $2
         from public.memberships where id = $1`,
      [id, suspended.profileId],
    );

    expect(refused?.message).toContain('suspended');
  });

  it('refuses a signature document that nobody uploaded', async () => {
    const { id } = await pendingMembership();

    const refused = await expectError(
      `insert into public.membership_terms_acceptances
         (membership_id, policy_version_id, accepted_at, signature_name,
          consent_method, signature_path)
       select $1, policy_version_id, pg_catalog.now(), 'Signed',
              'signature_document',
              -- Cast, because an uncast parameter in the concatenation is
              -- inferred as text, and the predicate below would then be
              -- comparing uuid to text.
              'memberships/' || $1::uuid || '/signature/claimed.png'
         from public.memberships where id = $1::uuid`,
      [id],
    );

    expect(refused?.message).toContain('No signature document has been uploaded');
  });

  it('accepts a signature document that is actually there, and refuses one belonging to another member', async () => {
    const first = await pendingMembership();
    const second = await pendingMembership();

    const path = `memberships/${first.id}/signature/signed.png`;
    await query(
      `insert into storage.objects (bucket_id, name) values ('membership-consent', $1)`,
      [path],
    );

    await query(
      `insert into public.membership_terms_acceptances
         (membership_id, policy_version_id, accepted_at, signature_name,
          consent_method, signature_path)
       select $1, policy_version_id, pg_catalog.now(), 'Signed',
              'signature_document', $2
         from public.memberships where id = $1`,
      [first.id, path],
    );

    const row = await queryOne<{ verification_status: string; evidence_digest: string }>(
      `select verification_status, evidence_digest
         from public.membership_terms_acceptances where membership_id = $1`,
      [first.id],
    );
    expect(row.verification_status).toBe('verified');
    expect(row.evidence_digest).toMatch(/^[0-9a-f]{64}$/);

    // The same file cannot be presented for somebody else's acceptance: the
    // path names the first membership, and the digest is unique anyway.
    const refused = await expectError(
      `insert into public.membership_terms_acceptances
         (membership_id, policy_version_id, accepted_at, signature_name,
          consent_method, signature_path)
       select $1, policy_version_id, pg_catalog.now(), 'Signed',
              'signature_document', $2
         from public.memberships where id = $1`,
      [second.id, path],
    );

    expect(refused?.message).toContain('belongs to a different membership');
  });

  it('refuses a portal acceptance recorded by anybody but the member', async () => {
    const { id, clientId } = await pendingMembership();
    await query(`select public.link_client_profile($1, $2)`, [
      clientId,
      fx.borrower.profileId,
    ]);

    const refused = await asUser(
      fx.manager,
      `insert into public.membership_terms_acceptances
         (membership_id, policy_version_id, accepted_at, signature_name,
          consent_method, member_profile_id)
       select $1, policy_version_id, pg_catalog.now(), 'Signed',
              'member_portal', $2
         from public.memberships where id = $1`,
      [id, fx.borrower.profileId],
    );

    expect(refused.ok).toBe(false);
    expect(refused.message ?? '').toMatch(/must be made by the member/i);
  });
});

// ===========================================================================
describeDb('the one-time consent code', () => {
  it('verifies an acceptance, and cannot be spent twice', async () => {
    const { id } = await pendingMembership();

    const challenge = await queryOne<{ challenge_id: string; code: string }>(
      `select challenge_id, code
         from public.issue_membership_consent_code(
                $1, (select policy_version_id from public.memberships where id = $1))`,
      [id],
    );

    expect(challenge.code).toMatch(/^[0-9]{6}$/);

    // The digest is stored, never the code.
    const stored = await queryOne<{ code_digest: string }>(
      `select code_digest from public.membership_consent_challenges where id = $1`,
      [challenge.challenge_id],
    );
    expect(stored.code_digest).not.toBe(challenge.code);
    expect(stored.code_digest).toMatch(/^[0-9a-f]{64}$/);

    const wrong = await expectError(
      `select public.redeem_membership_consent_code($1, '000000')`,
      [challenge.challenge_id],
    );
    // A wrong guess is possible but counted; the right one still works.
    expect(wrong === null || wrong.message.includes('does not match')).toBe(true);

    await query(`select public.redeem_membership_consent_code($1, $2)`, [
      challenge.challenge_id,
      challenge.code,
    ]);

    await query(
      `insert into public.membership_terms_acceptances
         (membership_id, policy_version_id, accepted_at, signature_name,
          consent_method, challenge_id)
       select $1, policy_version_id, pg_catalog.now(), 'Signed',
              'one_time_code', $2
         from public.memberships where id = $1`,
      [id, challenge.challenge_id],
    );

    const row = await queryOne<{ verification_status: string }>(
      `select verification_status from public.membership_terms_acceptances
        where membership_id = $1`,
      [id],
    );
    expect(row.verification_status).toBe('verified');

    const consumed = await queryOne<{ consumed_at: string | null }>(
      `select consumed_at from public.membership_consent_challenges where id = $1`,
      [challenge.challenge_id],
    );
    expect(consumed.consumed_at, 'the challenge is spent').not.toBeNull();
  });

  it('refuses a challenge issued for a different membership', async () => {
    const a = await pendingMembership();
    const b = await pendingMembership();

    const challenge = await queryOne<{ challenge_id: string }>(
      `select challenge_id
         from public.issue_membership_consent_code(
                $1, (select policy_version_id from public.memberships where id = $1))`,
      [a.id],
    );

    const refused = await expectError(
      `insert into public.membership_terms_acceptances
         (membership_id, policy_version_id, accepted_at, signature_name,
          consent_method, challenge_id)
       select $1, policy_version_id, pg_catalog.now(), 'Signed',
              'one_time_code', $2
         from public.memberships where id = $1`,
      [b.id, challenge.challenge_id],
    );

    expect(refused?.message).toContain('different membership');
  });
});

// ===========================================================================
describeDb('enrol_member does the whole thing, or none of it', () => {
  it('enrols, takes the fee, verifies consent, activates and opens the account', async () => {
    const clientId = await fx.nextClient();

    const membership = await queryOne<{ id: string }>(
      `select public.enrol_member(
                $1, 'cash', null, 'witnessed_in_branch', 'New Member',
                gen_random_uuid(), null, $2, null, null, null, null, null) as id`,
      [clientId, fx.manager.profileId],
    );

    const row = await queryOne<{
      status: string;
      activated_on: string;
      account_number: string;
      balance: string;
    }>(
      `select m.status, m.activated_on, a.account_number, b.balance
         from public.memberships m
         join public.savings_accounts a on a.membership_id = m.id
         join public.member_savings_balances b on b.savings_account_id = a.id
        where m.id = $1`,
      [membership.id],
    );

    expect(row.status).toBe('active');
    expect(row.activated_on).not.toBeNull();
    expect(row.account_number).toMatch(/^SA\d{6,}$/);
    expect(row.balance).toBe('0');
  });

  it('takes the fee and the first deposit as one payment, split correctly', async () => {
    const clientId = await fx.nextClient();

    const membership = await queryOne<{ id: string }>(
      `select public.enrol_member(
                $1, 'cash', null, 'witnessed_in_branch', 'Combined Payer',
                gen_random_uuid(), null, $2, null,
                50000, null, gen_random_uuid(), null) as id`,
      [clientId, fx.manager.profileId],
    );

    const row = await queryOne<{ balance: string }>(
      `select b.balance
         from public.savings_accounts a
         join public.member_savings_balances b on b.savings_account_id = a.id
        where a.membership_id = $1`,
      [membership.id],
    );
    expect(row.balance, 'the deposit, not the whole 55,000').toBe('50000');

    const ledger = await query<{ code: string; dr: string; cr: string }>(
      `select a.code,
              coalesce(sum(l.debit), 0)::text as dr,
              coalesce(sum(l.credit), 0)::text as cr
         from public.journal_lines l
         join public.ledger_accounts a on a.id = l.account_id
         join public.journal_entries e on e.id = l.entry_id
        where e.client_id = (select client_id from public.memberships where id = $1)
        group by a.code order by a.code`,
      [membership.id],
    );

    const byCode = Object.fromEntries(ledger.map((r) => [r.code, r]));
    expect(byCode['2100']?.cr, 'savings are a liability').toBe('50000');
    expect(byCode['4340']?.cr, 'the fee is income').toBe('5000');
    expect(byCode['1010-BR2601']?.dr, 'one payment of 55,000 arrived').toBe('55000');
  });

  it('refuses a second live membership for the same client', async () => {
    const clientId = await fx.nextClient();

    await query(
      `select public.enrol_member(
                $1, 'cash', null, 'witnessed_in_branch', 'Once Only',
                gen_random_uuid(), null, $2, null, null, null, null, null)`,
      [clientId, fx.manager.profileId],
    );

    const refused = await expectError(
      `select public.enrol_member(
                $1, 'cash', null, 'witnessed_in_branch', 'Twice',
                gen_random_uuid(), null, $2, null, null, null, null, null)`,
      [clientId, fx.manager.profileId],
    );

    expect(refused?.message).toContain('already holds a live membership');
  });

  it('replays a retried enrolment rather than enrolling twice', async () => {
    const clientId = await fx.nextClient();
    const key = (await queryOne<{ k: string }>(`select gen_random_uuid() as k`)).k;

    const first = await queryOne<{ id: string }>(
      `select public.enrol_member(
                $1, 'cash', null, 'witnessed_in_branch', 'Retried',
                $2::uuid, null, $3, null, null, null, null, null) as id`,
      [clientId, key, fx.manager.profileId],
    );
    const second = await queryOne<{ id: string }>(
      `select public.enrol_member(
                $1, 'cash', null, 'witnessed_in_branch', 'Retried',
                $2::uuid, null, $3, null, null, null, null, null) as id`,
      [clientId, key, fx.manager.profileId],
    );

    expect(second.id, 'the same membership comes back').toBe(first.id);

    const receipts = await query<{ n: string }>(
      `select count(*)::text as n from public.membership_fee_receipts
        where membership_id = $1`,
      [first.id],
    );
    expect(receipts[0]?.n, 'the fee was taken once').toBe('1');
  });

  it('leaves nothing behind when the consent cannot be verified', async () => {
    const clientId = await fx.nextClient();

    const refused = await expectError(
      `select public.enrol_member(
                $1, 'cash', null, 'signature_document', 'Unsigned',
                gen_random_uuid(),
                'memberships/00000000-0000-4000-8000-000000000000/signature/none.png',
                null, null, null, null, null, null)`,
      [clientId],
    );

    expect(refused).not.toBeNull();

    // The whole thing rolled back: no membership, no receipt, no journal.
    const left = await queryOne<{ memberships: string; receipts: string }>(
      `select
         (select count(*)::text from public.memberships where client_id = $1) as memberships,
         (select count(*)::text from public.membership_fee_receipts
            where client_id = $1) as receipts`,
      [clientId],
    );
    expect(left.memberships).toBe('0');
    expect(left.receipts).toBe('0');
  });

  /**
   * Polytos Phase 2. The whole point of the phase, at the layer that decides.
   *
   * This asserted a refusal naming `membership:create`. It now asserts the
   * complete enrolment, because the counter is the role that enrols.
   *
   * Worth noting what this test caught on the way: granting `membership:create`
   * alone was *not* enough. `enrol_member()` activates the membership in step
   * five, which fired `memberships_guard_transition()` and demanded
   * `membership:manage_status` — so the Secretary got as far as the fee and the
   * consent and was then refused, by a trigger, about a status they had not
   * asked to change. Migration 20261203000200 is what fixed that, and this
   * assertion is what would have failed without it.
   */
  it('enrols a member for a Secretary/Treasurer, fee, consent and all', async () => {
    const clientId = await fx.nextClient();

    // One transaction: `asUser` rolls back after each call, so the enrolment
    // and the read of its effect have to happen together or the read sees
    // nothing.
    const enrolled = await asUserScript(fx.secretary, [
      {
        sql: `select public.enrol_member(
                  $1, 'cash', null, 'witnessed_in_branch', 'Counter Enrolled',
                  gen_random_uuid(), null, $2, null, null, null, null, null, $3, 5000) as id`,
        params: [clientId, fx.manager.profileId, fx.policyId],
      },
      {
        // Active, numbered, and with the fee on the ledger — the three things
        // the business means by "enrolled".
        sql: `select m.status,
                     m.membership_number,
                     (select count(*)::text from public.membership_fee_receipts r
                       where r.client_id = m.client_id) as fees
                from public.memberships m
               where m.client_id = $1`,
        params: [clientId],
      },
    ]);

    expect(enrolled.ok, enrolled.message).toBe(true);
    expect(enrolled.rows[0]?.status).toBe('active');
    expect(String(enrolled.rows[0]?.membership_number)).toMatch(/^MB[0-9]{5,}$/);
    expect(enrolled.rows[0]?.fees).toBe('1');
  });

  /**
   * Polytos Phase 2 §2.7, and the assertion the browser suite cannot make.
   *
   * The requirement: *"Test both active and inactive membership
   * configurations. An inactive configuration must produce a clear business
   * explanation, not an authorization failure."* And §2.2's warning behind it:
   * *"Do not confuse an inactive membership configuration with insufficient
   * user permissions."*
   *
   * This lives here rather than in a browser spec because closing enrolment is
   * irreversible by design. `is_enrolment_enabled` is generated from
   * `status = 'active' and approved_at is not null`; the guard admits
   * `active -> superseded` and nothing back, and refuses any change to
   * `approved_at` once it is set. A policy that members are held to is an
   * immutable financial record, which is correct — a member agreed to those
   * terms, so the terms cannot be edited behind them.
   *
   * A browser test that superseded the policy would therefore break the shared
   * harness for every membership spec after it. An earlier draft of the Phase 2
   * browser suite did exactly that, and the stack had to be rebuilt. Here the
   * whole test runs inside a transaction that rolls back, so the same mutation
   * costs nothing — and `forcePolicyStatus` exists precisely for this.
   *
   * What is asserted is the shape of the refusal, not merely that there is one:
   * it must talk about enrolment and the policy, say what would put it right,
   * and must not mention a capability. A caller who is told they lack a permission goes and asks an
   * administrator for one, and the administrator has nothing to give them.
   */
  it('refuses enrolment in business terms when the policy does not open it', async () => {
    const clientId = await fx.nextClient();

    const policy = await queryOne<{ id: string }>(
      `select id from public.membership_policy_versions
        where public.membership_policy_allows(id, 'enrolment')
        order by effective_from desc
        limit 1`,
    );

    await forcePolicyStatus(policy.id, 'superseded');

    try {
      const refused = await asUser(
        fx.secretary,
        `select public.enrol_member(
             $1, 'cash', null, 'witnessed_in_branch', 'Counter Closed',
             gen_random_uuid(), null, $2, null, null, null, null, null, $3, 5000)`,
        [clientId, fx.manager.profileId, policy.id],
      );

      expect(refused.ok).toBe(false);

      // A statement about the business, and a well-made one — it says what is
      // missing and who has to do what about it:
      //
      //   "No membership policy version is in force. Approve and activate one,
      //    on or before today, before enrolling a member."
      expect(refused.message).toMatch(/enrol/i);
      expect(refused.message).toMatch(/policy/i);
      expect(refused.message).toMatch(/in force|approve|activate/i);

      // And not about the caller. The Secretary holds `membership:create` — it
      // was granted in 20261203000100 — so a message naming a capability here
      // would be both wrong and actively misleading.
      expect(refused.message).not.toMatch(/capability/i);
      expect(refused.message).not.toMatch(/permission/i);
      expect(refused.message).not.toMatch(/membership:create/);
    } finally {
      await forcePolicyStatus(policy.id, 'active');
    }

    // And the configuration is genuinely back, so nothing after this test is
    // running against a business with no policy in force.
    const restored = await queryOne<{ open: boolean }>(
      `select public.membership_policy_allows($1, 'enrolment') as open`,
      [policy.id],
    );
    expect(restored.open).toBe(true);
  });

  /**
   * Polytos Phase 2. The limit of what the grant opened.
   *
   * `pending -> active` admits `membership:create`, because the guard refuses
   * that transition anyway unless the fee is posted and the consent verified.
   * Nothing else moved: suspending a member, withdrawing one, or recording a
   * death all still require `membership:manage_status`.
   */
  it('refuses a Secretary suspending the member they just enrolled', async () => {
    const clientId = await fx.nextClient();

    // Both statements in one transaction, so the suspension is attempted
    // against a membership that actually exists. Run as two `asUser` calls the
    // enrolment would be rolled back first, the UPDATE would match no row, and
    // a zero row count would read as a refusal when nothing had been refused.
    const refused = await asUserScript(fx.secretary, [
      {
        sql: `select public.enrol_member(
                  $1, 'cash', null, 'witnessed_in_branch', 'Counter Enrolled Two',
                  gen_random_uuid(), null, $2, null, null, null, null, null, $3, 5000) as id`,
        params: [clientId, fx.manager.profileId, fx.policyId],
      },
      {
        sql: `update public.memberships
                 set status = 'suspended', status_reason = 'Trying it on'
               where client_id = $1`,
        params: [clientId],
      },
      {
        sql: `select status from public.memberships where client_id = $1`,
        params: [clientId],
      },
    ]);

    // The UPDATE policy on `memberships` wants `membership:update` or
    // `membership:manage_status`, and the counter holds neither, so the row is
    // filtered out rather than refused with a message. Zero rows changed is the
    // closed outcome; the read in the same transaction is what proves it, since
    // a successful write would be visible there.
    //
    // So the counter can enrol a member and then cannot touch their standing —
    // which is the separation this grant was careful to keep.
    expect(refused.ok, refused.message).toBe(true);
    expect(refused.rows[0]?.status).toBe('active');
  });
});

// ===========================================================================
describeDb('membership cards', () => {
  async function activeMembership(): Promise<string> {
    const clientId = await fx.nextClient();
    const row = await queryOne<{ id: string }>(
      `select public.enrol_member(
                $1, 'cash', null, 'witnessed_in_branch', 'Card Holder',
                gen_random_uuid(), null, $2, null, null, null, null, null) as id`,
      [clientId, fx.manager.profileId],
    );
    return row.id;
  }

  it('issues one card, and a reissue supersedes it without touching the balance', async () => {
    const membershipId = await activeMembership();

    await query(`select public.issue_membership_card($1)`, [membershipId]);
    await query(
      `select public.post_savings_deposit(
                   (select id from public.savings_accounts where membership_id = $1),
                   40000, 'cash', null, gen_random_uuid())`,
      [membershipId],
    );

    await query(`select public.issue_membership_card($1, 'lost')`, [membershipId]);

    const cards = await query<{ card_number: string; status: string; reason: string }>(
      `select card_number, status, issue_reason as reason
         from public.membership_cards where membership_id = $1
        order by card_number`,
      [membershipId],
    );

    expect(cards).toHaveLength(2);
    expect(cards[0]?.status).toBe('superseded');
    expect(cards[1]?.status).toBe('active');
    expect(cards[1]?.reason).toBe('lost');

    const balance = await queryOne<{ balance: string }>(
      `select b.balance from public.savings_accounts a
         join public.member_savings_balances b on b.savings_account_id = a.id
        where a.membership_id = $1`,
      [membershipId],
    );
    expect(balance.balance, 'reissuing a card moves no money').toBe('40000');

    const memberships = await queryOne<{ n: string }>(
      `select count(*)::text as n from public.memberships where id = $1`,
      [membershipId],
    );
    expect(memberships.n, 'reissuing a card creates no membership').toBe('1');
  });

  it('refuses a card for a membership that is not yet a membership', async () => {
    const { id } = await pendingMembership();

    const refused = await expectError(`select public.issue_membership_card($1)`, [id]);

    expect(refused?.message).toContain('pending');
  });

  it('gives a verification code that identifies nothing on its own', async () => {
    const membershipId = await activeMembership();
    await query(`select public.issue_membership_card($1)`, [membershipId]);

    const card = await queryOne<{ code: string; number: string; client_id: string }>(
      `select verification_code as code, card_number as number, client_id
         from public.membership_cards where membership_id = $1`,
      [membershipId],
    );

    expect(card.code).toMatch(/^[A-Z0-9]{12}$/);
    // Not derived from anything the member is identified by, so a scanned
    // code reveals nothing by itself.
    expect(card.code).not.toContain(card.number);
    expect(card.code).not.toContain(card.client_id.slice(0, 8).toUpperCase());
    // And the letters that are read aloud as each other are absent.
    expect(card.code).not.toMatch(/[IO01]/);
  });
});

const ENROL_REVIEWED_SQL = `select public.enrol_member(
  p_client_id => $1,
  p_payment_method => 'cash',
  p_fee_reference => null,
  p_consent_method => 'witnessed_in_branch',
  p_signature_name => 'Reviewed Client',
  p_fee_idempotency_key => $2,
  p_witness_profile_id => $3,
  p_initial_deposit => $4,
  p_deposit_idempotency_key => $5,
  p_reviewed_policy_id => $6,
  p_reviewed_registration_fee => $7
) as id`;

function enrolmentAttempt(clientId: string, deposit: number | null = 50000) {
  return [
    clientId,
    randomUUID(),
    fx.manager.profileId,
    deposit,
    randomUUID(),
    fx.policyId,
    5000,
  ] as const;
}

async function commitEnrolment(params: readonly unknown[]) {
  return asUserCommitted(fx.secretary, [
    { sql: 'set local role authenticated' },
    { sql: ENROL_REVIEWED_SQL, params },
  ]);
}

async function enrolmentPostings(clientId: string) {
  return queryOne(
    `select
       (select count(*)::int from public.memberships where client_id = $1) as memberships,
       (select count(*)::int from public.membership_fee_receipts where client_id = $1) as fees,
       (select count(*)::int from public.savings_transactions where client_id = $1) as deposits,
       (select count(*)::int from public.journal_entries where client_id = $1) as journals`,
    [clientId],
  );
}

const RECORD_FEE_SQL = `select public.record_membership_fee($1, $2, 'cash', null, $3) as id`;

async function commitFee(params: readonly unknown[]) {
  return asUserCommitted(fx.secretary, [
    { sql: 'set local role authenticated' },
    { sql: RECORD_FEE_SQL, params },
  ]);
}

describeDb('standalone membership fee authorization and posting', () => {
  it('does not treat a standalone fee receipt as a completed enrolment', async () => {
    const membership = await pendingMembership();
    const [clientId, feeKey, witness, deposit, depositKey, policy, fee] =
      enrolmentAttempt(membership.clientId, null);
    const payment = await commitFee([membership.id, fee, feeKey]);
    expect(payment.ok, payment.message).toBe(true);

    const replay = await commitEnrolment([
      clientId,
      feeKey,
      witness,
      deposit,
      depositKey,
      policy,
      fee,
    ]);
    expect(replay).toMatchObject({ ok: false, code: 'P0001', rows: [] });
    expect(replay.message).toMatch(/separate registration fee/i);
    expect(await enrolmentPostings(clientId)).toEqual({
      memberships: 1,
      fees: 1,
      deposits: 0,
      journals: 1,
    });
    expect(
      await queryOne('select status from public.memberships where id = $1', [
        membership.id,
      ]),
    ).toEqual({ status: 'pending' });
  });

  it('replays the same receipt only to its original authorized officer for the same payment', async () => {
    const membership = await pendingMembership();
    const otherMembership = await pendingMembership();
    const key = randomUUID();
    const attempt = [membership.id, 5000, key];
    const posted = await commitFee(attempt);
    expect(posted.ok, posted.message).toBe(true);

    const retry = await asUser(fx.secretary, RECORD_FEE_SQL, attempt);
    expect(retry).toMatchObject({ ok: true, rows: posted.rows });

    await inRollbackTransaction(async (transaction) => {
      await transaction.query('set local role authenticated');
      await expect(transaction.query(RECORD_FEE_SQL, attempt)).rejects.toMatchObject({
        code: '42501',
      });
    });

    for (const caller of [fx.borrower, fx.owner]) {
      const refused = await asUser(caller, RECORD_FEE_SQL, attempt);
      expect(refused).toMatchObject({ ok: false, code: '42501', rows: [] });
    }
    const differentTarget = await asUser(fx.secretary, RECORD_FEE_SQL, [
      otherMembership.id,
      5000,
      key,
    ]);
    expect(differentTarget).toMatchObject({ ok: false, code: '42501', rows: [] });
    const differentAmount = await asUser(fx.secretary, RECORD_FEE_SQL, [
      membership.id,
      4000,
      key,
    ]);
    expect(differentAmount).toMatchObject({ ok: false, code: 'P0001', rows: [] });
    expect(differentAmount.message).toMatch(/different payment details/i);
    expect(await enrolmentPostings(otherMembership.clientId)).toMatchObject({
      fees: 0,
      journals: 0,
    });
  });

  it('refuses both posting and receipt replay outside the caller’s current branch', async () => {
    const membership = await pendingMembership();
    const unpaid = await pendingMembership();
    const attempt = [membership.id, 5000, randomUUID()];
    const posted = await commitFee(attempt);
    expect(posted.ok, posted.message).toBe(true);

    const branch = await queryOne<{ id: string }>(
      `insert into public.branches (branch_code, name, location, opened_on)
       values ('FEE-SCOPE', 'Receipt Scope Test', 'Kampala', public.business_date())
       returning id`,
    );
    try {
      await query('update public.profiles set branch_id = $1 where id = $2', [
        branch.id,
        fx.secretary.profileId,
      ]);
      const replay = await asUser(fx.secretary, RECORD_FEE_SQL, attempt);
      const fresh = await asUser(fx.secretary, RECORD_FEE_SQL, [
        unpaid.id,
        5000,
        randomUUID(),
      ]);
      expect(replay).toMatchObject({ ok: false, code: '42501', rows: [] });
      expect(fresh).toMatchObject({ ok: false, code: '42501', rows: [] });
      expect(fresh.message).toBe(replay.message);
      expect(await enrolmentPostings(unpaid.clientId)).toMatchObject({
        fees: 0,
        journals: 0,
      });
    } finally {
      await query('update public.profiles set branch_id = null where id = $1', [
        fx.secretary.profileId,
      ]);
      await query('delete from public.branches where id = $1', [branch.id]);
    }
  });

  it('serializes competing keys and identical retries into one receipt, journal and audit event', async () => {
    const membership = await pendingMembership();
    const attempt = [membership.id, 5000, randomUUID()];
    const competingAttempt = [membership.id, 5000, randomUUID()];
    const submissions = await inRollbackTransaction(async (transaction) => {
      await transaction.query(
        'select id from public.memberships where id = $1 for update',
        [membership.id],
      );
      return {
        first: commitFee(attempt),
        retry: commitFee(attempt),
        competing: commitFee(competingAttempt),
      };
    });
    const [first, retry, competing] = await Promise.all([
      submissions.first,
      submissions.retry,
      submissions.competing,
    ]);
    if (first.ok) {
      expect(retry).toMatchObject({ ok: true, rows: first.rows });
      expect(competing).toMatchObject({ ok: false, code: '23505' });
    } else {
      expect(first).toMatchObject({ ok: false, code: '23505' });
      expect(retry).toMatchObject({ ok: false, code: '23505' });
      expect(competing.ok, competing.message).toBe(true);
    }
    expect(await enrolmentPostings(membership.clientId)).toMatchObject({
      fees: 1,
      journals: 1,
    });
    const audit = await queryOne(
      `select count(*)::int as recorded
        from public.audit_log a
        join public.membership_fee_receipts r on r.id::text = a.entity_id
        where r.membership_id = $1 and a.action = 'membership_fee.recorded'
          and a.actor_profile_id = $2`,
      [membership.id, fx.secretary.profileId],
    );
    expect(audit).toEqual({ recorded: 1 });
  });
});

describeDb('reviewed enrolment authorization and posting', () => {
  it('returns a committed enrolment only to its eligible original officer and client', async () => {
    const clientId = await fx.nextClient();
    const attempt = enrolmentAttempt(clientId);
    const posted = await commitEnrolment(attempt);
    expect(posted.ok, posted.message).toBe(true);

    const original = await asUser(fx.secretary, ENROL_REVIEWED_SQL, attempt);
    expect(original.rows).toEqual(posted.rows);
    expect(original.ok).toBe(true);

    const borrower = await asUser(fx.borrower, ENROL_REVIEWED_SQL, attempt);
    expect(borrower).toMatchObject({ ok: false, code: '42501', rows: [] });

    const otherOfficer = await asUser(fx.owner, ENROL_REVIEWED_SQL, attempt);
    expect(otherOfficer).toMatchObject({ ok: false, code: '42501', rows: [] });

    const otherClient = await fx.nextClient();
    const wrongClient = await asUser(fx.secretary, ENROL_REVIEWED_SQL, [
      otherClient,
      ...attempt.slice(1),
    ]);
    expect(wrongClient).toMatchObject({ ok: false, code: '42501', rows: [] });

    const changed = [...attempt];
    changed[3] = null;
    changed[4] = randomUUID();
    const changedPayment = await asUser(fx.secretary, ENROL_REVIEWED_SQL, changed);
    expect(changedPayment).toMatchObject({ ok: false, code: 'P0001' });

    await query(
      "update public.clients set status = 'inactive', status_reason = 'Test eligibility' where id = $1",
      [clientId],
    );
    const inactive = await asUser(fx.secretary, ENROL_REVIEWED_SQL, attempt);
    expect(inactive).toMatchObject({ ok: false, code: 'P0001' });
    expect(inactive.message).toMatch(/only active clients/i);
    expect(await enrolmentPostings(clientId)).toEqual({
      memberships: 1,
      fees: 1,
      deposits: 1,
      journals: 2,
    });
  });

  it('enforces the caller’s branch for both new submissions and replays', async () => {
    const clientId = await fx.nextClient();
    const attempt = enrolmentAttempt(clientId, null);
    const original = await commitEnrolment(attempt);
    expect(original.ok, original.message).toBe(true);

    const otherClient = await fx.nextClient();
    const fresh = enrolmentAttempt(otherClient, null);
    const branch = await queryOne<{ id: string }>(
      `insert into public.branches (branch_code, name, location, opened_on)
       values ('ENROL-SCOPE', 'Enrolment Scope Test', 'Kampala', public.business_date())
       returning id`,
    );
    try {
      await query('update public.profiles set branch_id = $1 where id = $2', [
        branch.id,
        fx.secretary.profileId,
      ]);
      const replay = await asUser(fx.secretary, ENROL_REVIEWED_SQL, attempt);
      const newSubmission = await asUser(fx.secretary, ENROL_REVIEWED_SQL, fresh);
      expect(replay).toMatchObject({ ok: false, code: '42501', rows: [] });
      expect(newSubmission).toMatchObject({ ok: false, code: '42501', rows: [] });
      expect(replay.message).toBe(newSubmission.message);
      expect(await enrolmentPostings(otherClient)).toEqual({
        memberships: 0,
        fees: 0,
        deposits: 0,
        journals: 0,
      });
    } finally {
      await query('update public.profiles set branch_id = null where id = $1', [
        fx.secretary.profileId,
      ]);
      await query('delete from public.branches where id = $1', [branch.id]);
    }
  });

  it('requires a reviewed policy and a matching fee before creating records', async () => {
    const clientId = await fx.nextClient();
    const attempt = enrolmentAttempt(clientId, null);
    const missingReview = await asUser(fx.secretary, ENROL_REVIEWED_SQL, [
      ...attempt.slice(0, 5),
      null,
      null,
    ]);
    expect(missingReview).toMatchObject({ ok: false, code: 'MP001' });

    const wrongFee = await asUser(fx.secretary, ENROL_REVIEWED_SQL, [
      ...attempt.slice(0, 6),
      4999,
    ]);
    expect(wrongFee).toMatchObject({ ok: false, code: 'MP001' });
    expect(wrongFee.message).toMatch(/review the updated amounts/i);
    expect(await enrolmentPostings(clientId)).toEqual({
      memberships: 0,
      fees: 0,
      deposits: 0,
      journals: 0,
    });
  });

  it('rejects a review after new terms are published, even when the fee is unchanged', async () => {
    const clientId = await fx.nextClient();
    const attempt = enrolmentAttempt(clientId, null);
    const stale = await asUserScript(fx.owner, [
      {
        sql: `select public.save_membership_general_settings(
          'Reviewed Policy Test', 5000::bigint, 6::smallint, null
        )`,
      },
      { sql: ENROL_REVIEWED_SQL, params: attempt },
    ]);
    expect(stale).toMatchObject({ ok: false, code: 'MP001' });
    expect(stale.message).toMatch(/review the updated amounts/i);
    expect(await enrolmentPostings(clientId)).toEqual({
      memberships: 0,
      fees: 0,
      deposits: 0,
      journals: 0,
    });
  });

  it('serializes concurrent retries and a competing enrolment without duplicating money', async () => {
    const clientId = await fx.nextClient();
    const attempt = enrolmentAttempt(clientId);
    const competing = enrolmentAttempt(clientId);
    // Hold the client row while all three sessions are dispatched. Two
    // deliveries use the same key. A competing form has independent keys.
    const submissions = await inRollbackTransaction(async (transaction) => {
      await transaction.query('select id from public.clients where id = $1 for update', [
        clientId,
      ]);
      const first = commitEnrolment(attempt);
      const retry = commitEnrolment(attempt);
      const competitor = commitEnrolment(competing);
      // Wrap the promises so the helper releases the client row before awaiting them.
      return { first, retry, competitor };
    });
    const [first, retry, competitor] = await Promise.all([
      submissions.first,
      submissions.retry,
      submissions.competitor,
    ]);
    if (first.ok) {
      expect(retry).toMatchObject({ ok: true, rows: first.rows });
      expect(competitor).toMatchObject({ ok: false, code: 'P0001' });
    } else {
      expect(retry).toMatchObject({ ok: false, code: 'P0001' });
      expect(competitor.ok, competitor.message).toBe(true);
    }
    expect(await enrolmentPostings(clientId)).toEqual({
      memberships: 1,
      fees: 1,
      deposits: 1,
      journals: 2,
    });
  });

  it('rejects a used deposit key and rolls back when consent fails after the fee', async () => {
    const existing = enrolmentAttempt(await fx.nextClient());
    const posted = await commitEnrolment(existing);
    expect(posted.ok, posted.message).toBe(true);

    const clientId = await fx.nextClient();
    const attempt = enrolmentAttempt(clientId);
    const reused = [...attempt];
    reused[4] = existing[4];
    const duplicate = await asUser(fx.secretary, ENROL_REVIEWED_SQL, reused);
    expect(duplicate.message).toMatch(/deposit submission key has already been used/i);

    const invalidWitness = [...attempt];
    invalidWitness[2] = fx.secretary.profileId;
    const invalid = await asUser(fx.secretary, ENROL_REVIEWED_SQL, invalidWitness);
    expect(invalid.message).toMatch(/witness cannot be the person recording/i);
    expect(await enrolmentPostings(clientId)).toEqual({
      memberships: 0,
      fees: 0,
      deposits: 0,
      journals: 0,
    });

    const retried = await commitEnrolment(attempt);
    expect(retried.ok, retried.message).toBe(true);
    expect(await enrolmentPostings(clientId)).toEqual({
      memberships: 1,
      fees: 1,
      deposits: 1,
      journals: 2,
    });
  });
});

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
  hasDatabase,
  inRollbackTransaction,
  query,
  queryOne,
  skipReason,
} from '../helpers/db';
import {
  createDraftLoan,
  createLoanScenario,
  deleteTestLoans,
  nextNin,
  nextPhone,
} from '../helpers/loan-fixtures';

/**
 * Two records, one guarantor.
 *
 * ## The production failure this suite is written against
 *
 * An application sat refused for a fact the business held. Its single
 * guarantor record carried no National Identification Number, so
 * `validate_loan_for_approval` reported `guarantor_incomplete` — while a
 * second record of the same person, registered fifty-one minutes later,
 * carried the number, the photograph and the borrower's own association, and
 * stood behind no loan at all.
 *
 * Nothing in the schema could put that right. The loan named one record, the
 * evidence was on the other, and the only lever anybody had was to unlink the
 * guarantor — which loses a signed undertaking — or to register the person a
 * third time.
 *
 * `merge_guarantor_records` is that lever. What it must do, and must refuse,
 * is asserted here against the database rather than against the screen,
 * because the screen is not what the money is kept by.
 *
 * Every statement runs as a real database role. Names are invented and the
 * telephone numbers come from the harness's own range.
 */
const describeDb = hasDatabase ? describe : describe.skip;

if (!hasDatabase) {
  describe('guarantor merge', () => {
    it.skip(`skipped — ${skipReason}`, () => undefined);
  });
}

/** A guarantor on record, written as the table owner. */
async function guarantor(
  fullName: string,
  options?: {
    readonly nin?: string;
    readonly photo?: boolean;
  },
): Promise<string> {
  const row = await queryOne<{ id: string }>(
    `insert into public.guarantors
       (full_name, sex, date_of_birth, phone, occupation, location, district, photo_path)
     values ($1, 'male', '1985-01-01', $2, 'Trader', 'Ntinda', 'Kampala', $3)
     returning id::text as id`,
    [
      fullName,
      nextPhone(),
      options?.photo === true
        ? 'guarantors/00000000-0000-4000-8000-00000000f00d/photo/a.jpg'
        : null,
    ],
  );

  if (options?.nin !== undefined) {
    await query(
      `insert into public.guarantor_identities (guarantor_id, nin) values ($1, $2)`,
      [row.id, options.nin],
    );
  }

  return row.id;
}

/** Attach a guarantor to a loan, with an undertaking signed. */
async function standBehind(loanId: string, guarantorId: string): Promise<void> {
  await query(
    `insert into public.loan_guarantors
       (loan_id, guarantor_id, relationship_to_client,
        consent_terms_id, consent_version, consented_at,
        signature_name, witness_name, witness_phone, consent_place)
     select $1, $2, 'Brother', t.id, t.version, pg_catalog.now(),
            g.full_name, 'Fixture Witness', '+256700000902', 'Kampala'
       from public.guarantor_consent_terms t
       join public.guarantors g on g.id = $2
      where t.is_current`,
    [loanId, guarantorId],
  );
}

describeDb('guarantor merge', () => {
  let owner: TestUser;
  let manager: TestUser;
  let secretary: TestUser;

  beforeAll(async () => {
    await deleteTestUsers();
    owner = await createTestUser('owner_admin');
    manager = await createTestUser('manager');
    secretary = await createTestUser('secretary_treasurer');
  });

  afterAll(async () => {
    await deleteTestLoans();
    await deleteTestUsers();
    await closePool();
  });

  // -------------------------------------------------------------------------
  describe('who may declare two records one person', () => {
    it('is the Owner and the Manager, and not the counter', async () => {
      const rows = await query<{ role_key: string }>(
        `select role_key from public.role_permissions
          where permission_key = 'guarantors:merge'
          order by role_key`,
      );

      expect(rows.map((row) => row.role_key)).toEqual(['manager', 'owner_admin']);
    });

    it('refuses the counter outright, before reading either record', async () => {
      const keep = await guarantor('Merge Refusal Keep');
      const merge = await guarantor('Merge Refusal Merge');

      const attempt = await asUser(
        secretary,
        `select public.merge_guarantor_records($1::uuid, $2::uuid, 'the same person')`,
        [keep, merge],
      );

      expect(attempt.ok).toBe(false);
      expect(attempt.code).toBe('42501');
      expect(attempt.message).toContain('guarantors:merge');
    });
  });

  // -------------------------------------------------------------------------
  describe('what a merge moves', () => {
    it('moves the loan, the association, the number and the photograph', async () => {
      const scenario = await createLoanScenario();

      // The record the loan names: no number, no photograph. The production
      // shape exactly.
      const named = await guarantor('Merge Subject Named');
      const nin = nextNin('CM');
      // The record the evidence is on, attached to the borrower.
      const complete = await guarantor('Merge Subject Complete', { nin, photo: true });

      const loanId = await createDraftLoan(scenario.clientId, {
        withoutLoanGuarantors: true,
      });

      await standBehind(loanId, named);

      await query(
        `insert into public.client_guarantors (client_id, guarantor_id, relationship_to_client)
         values ($1, $2, 'Brother')`,
        [scenario.clientId, complete],
      );

      const result = await asUserScript(owner, [
        {
          sql: `select public.merge_guarantor_records($1::uuid, $2::uuid, 'one national identification document, checked against both files') as id`,
          params: [complete, named],
        },
        {
          sql: `select
                  (select pg_catalog.count(*) from public.loan_guarantors lg
                    where lg.guarantor_id = $1::uuid)::int as kept_loans,
                  (select pg_catalog.count(*) from public.loan_guarantors lg
                    where lg.guarantor_id = $2::uuid)::int as merged_loans,
                  (select g.archived_at is not null from public.guarantors g
                    where g.id = $2::uuid) as merged_archived,
                  (select g.merged_into_guarantor_id::text from public.guarantors g
                    where g.id = $2::uuid) as points_at,
                  (select i.nin from public.guarantor_identities i
                    where i.guarantor_id = $1::uuid) as kept_nin,
                  (select g.photo_path is not null from public.guarantors g
                    where g.id = $1::uuid) as kept_photo,
                  (select m.loan_links_moved from public.guarantor_merges m
                    where m.merged_guarantor_id = $2::uuid) as links_moved,
                  (select pg_catalog.count(*) from public.audit_log a
                    where a.action = 'guarantor.merged'
                      and a.entity_id = $2::uuid::text)::int as audited`,
          params: [complete, named],
        },
      ]);

      expect(result.ok).toBe(true);
      const row = result.rows[0]!;
      expect(row.kept_loans).toBe(1);
      expect(row.merged_loans).toBe(0);
      expect(row.merged_archived).toBe(true);
      expect(row.points_at).toBe(complete);
      // The number was already on the survivor, so nothing moved onto it.
      expect(row.kept_nin).toBe(nin);
      expect(row.kept_photo).toBe(true);
      expect(row.links_moved).toBe(1);
      expect(row.audited).toBe(1);
    });

    it('carries the number onto a survivor holding none', async () => {
      const nin = nextNin('CM');
      const keep = await guarantor('Merge Number Keep');
      const merge = await guarantor('Merge Number Merge', { nin, photo: true });

      const result = await asUserScript(owner, [
        {
          sql: `select public.merge_guarantor_records($1::uuid, $2::uuid, 'one person, two files')`,
          params: [keep, merge],
        },
        {
          sql: `select
                  (select i.nin from public.guarantor_identities i
                    where i.guarantor_id = $1::uuid) as kept_nin,
                  (select pg_catalog.count(*) from public.guarantor_identities i
                    where i.guarantor_id = $2::uuid)::int as merged_identities,
                  (select g.photo_path is not null from public.guarantors g
                    where g.id = $1::uuid) as kept_photo,
                  (select m.identity_moved from public.guarantor_merges m
                    where m.merged_guarantor_id = $2::uuid) as identity_moved,
                  (select m.photograph_moved from public.guarantor_merges m
                    where m.merged_guarantor_id = $2::uuid) as photograph_moved`,
          params: [keep, merge],
        },
      ]);

      expect(result.ok).toBe(true);
      const row = result.rows[0]!;
      expect(row.kept_nin).toBe(nin);
      expect(row.merged_identities).toBe(0);
      expect(row.kept_photo).toBe(true);
      expect(row.identity_moved).toBe(true);
      expect(row.photograph_moved).toBe(true);
    });

    it('answers a repeated call with the merge that already happened', async () => {
      const keep = await guarantor('Merge Idempotent Keep');
      const merge = await guarantor('Merge Idempotent Merge');

      const result = await asUserScript(owner, [
        {
          sql: `select public.merge_guarantor_records($1::uuid, $2::uuid, 'one person') as first`,
          params: [keep, merge],
        },
        {
          sql: `select public.merge_guarantor_records($1::uuid, $2::uuid, 'one person') as again,
                       (select pg_catalog.count(*) from public.guarantor_merges m
                         where m.merged_guarantor_id = $2::uuid)::int as rows`,
          params: [keep, merge],
        },
      ]);

      expect(result.ok).toBe(true);
      expect(result.rows[0]!.rows).toBe(1);
    });
  });

  // -------------------------------------------------------------------------
  describe('what a merge refuses', () => {
    it('refuses two records carrying different numbers', async () => {
      const keep = await guarantor('Merge Clash Keep', { nin: nextNin('CM') });
      const merge = await guarantor('Merge Clash Merge', { nin: nextNin('CM') });

      const attempt = await asUser(
        owner,
        `select public.merge_guarantor_records($1::uuid, $2::uuid, 'looks like one person')`,
        [keep, merge],
      );

      expect(attempt.ok).toBe(false);
      expect(attempt.message).toContain('different National Identification Numbers');
    });

    it('refuses two records standing behind one application, and names it', async () => {
      const scenario = await createLoanScenario();
      const loanId = await createDraftLoan(scenario.clientId, {
        withoutLoanGuarantors: true,
      });
      const loan = await queryOne<{ loan_number: string }>(
        `select loan_number from public.loans where id = $1`,
        [loanId],
      );

      const keep = await guarantor('Merge Both Keep');
      const merge = await guarantor('Merge Both Merge');
      await standBehind(loanId, keep);
      await standBehind(loanId, merge);

      const attempt = await asUser(
        owner,
        `select public.merge_guarantor_records($1::uuid, $2::uuid, 'one person')`,
        [keep, merge],
      );

      expect(attempt.ok).toBe(false);
      expect(attempt.message).toContain(loan.loan_number);
      expect(attempt.message).toContain('Remove one of the two');
    });

    it('refuses a reason that says nothing', async () => {
      const keep = await guarantor('Merge Reason Keep');
      const merge = await guarantor('Merge Reason Merge');

      const attempt = await asUser(
        owner,
        `select public.merge_guarantor_records($1::uuid, $2::uuid, '   ')`,
        [keep, merge],
      );

      expect(attempt.ok).toBe(false);
      expect(attempt.message).toContain('Say why these two records are one person');
    });

    it('refuses an archived record as the survivor', async () => {
      const keep = await guarantor('Merge Archived Keep');
      const merge = await guarantor('Merge Archived Merge');
      await query(`update public.guarantors set archived_at = now() where id = $1`, [
        keep,
      ]);

      const attempt = await asUser(
        owner,
        `select public.merge_guarantor_records($1::uuid, $2::uuid, 'one person')`,
        [keep, merge],
      );

      expect(attempt.ok).toBe(false);
      expect(attempt.message).toContain('is archived');
    });

    it('refuses the officer who registered the duplicate while another holder exists', async () => {
      const keep = await guarantor('Merge Duties Keep');

      // Registered by the Manager, so the Manager is the one who cannot also
      // declare it a duplicate.
      const created = await asUserCommitted(manager, [
        {
          sql: `insert into public.guarantors
                  (full_name, sex, date_of_birth, phone, occupation, location, district)
                values ('Merge Duties Merge', 'male', '1985-01-01', $1, 'Trader', 'Ntinda', 'Kampala')
                returning id::text as id`,
          params: [nextPhone()],
        },
      ]);
      const merge = (created.rows[0] as { id: string }).id;

      const refused = await asUser(
        manager,
        `select public.merge_guarantor_records($1::uuid, $2::uuid, 'one person')`,
        [keep, merge],
      );

      expect(refused.ok).toBe(false);
      expect(refused.code).toBe('SD001');

      // The Owner, who registered neither, may.
      const allowed = await asUser(
        owner,
        `select public.merge_guarantor_records($1::uuid, $2::uuid, 'one person, both files checked')`,
        [keep, merge],
      );

      expect(allowed.ok).toBe(true);
    });
  });

  // -------------------------------------------------------------------------
  describe('the register it writes', () => {
    it('is readable to a holder of guarantors:view and to nobody else', async () => {
      const policy = await queryOne<{ qual: string }>(
        `select qual from pg_policies
          where tablename = 'guarantor_merges' and cmd = 'SELECT'`,
      );

      expect(policy.qual).toContain('guarantors:view');
    });

    it('refuses to be rewritten, even by the Owner who wrote it', async () => {
      const keep = await guarantor('Merge Rewrite Keep');
      const merge = await guarantor('Merge Rewrite Merge');

      const attempt = await asUserScript(owner, [
        {
          sql: `select public.merge_guarantor_records($1::uuid, $2::uuid, 'one person') as id`,
          params: [keep, merge],
        },
        {
          sql: `update public.guarantor_merges set reason = 'rewritten'
                 where merged_guarantor_id = $1`,
          params: [merge],
        },
      ]);

      // The privilege is the first refusal: no role holds UPDATE on the
      // register at all. The trigger below it is what answers the table owner.
      expect(attempt.ok).toBe(false);
      expect(attempt.code).toBe('42501');
    });

    it('refuses to be deleted', async () => {
      const keep = await guarantor('Merge Delete Keep');
      const merge = await guarantor('Merge Delete Merge');

      const attempt = await asUserScript(owner, [
        {
          sql: `select public.merge_guarantor_records($1::uuid, $2::uuid, 'one person') as id`,
          params: [keep, merge],
        },
        {
          sql: `delete from public.guarantor_merges where merged_guarantor_id = $1`,
          params: [merge],
        },
      ]);

      expect(attempt.ok).toBe(false);
      expect(attempt.code).toBe('42501');
    });

    // The privilege above answers every role. The triggers under it answer the
    // table owner, which is what a migration, a script or a direct connection
    // runs as — so they are proved separately, in transactions that are rolled
    // back because the register refuses to let its own rows be tidied away.
    it.each([
      ['rewritten', `update public.guarantor_merges set reason = 'rewritten'`],
      ['deleted', `delete from public.guarantor_merges`],
    ])('refuses the table owner too: %s', async (_what, statement) => {
      const keep = await guarantor(`Merge Owner Keep ${_what}`);
      const merge = await guarantor(`Merge Owner Merge ${_what}`);

      await inRollbackTransaction(async (client) => {
        await client.query(
          `insert into public.guarantor_merges
             (kept_guarantor_id, merged_guarantor_id, kept_full_name, merged_full_name,
              reason, kept_loans_before, merged_loans_before, kept_loans_after,
              loan_links_moved, client_links_moved, identity_moved, photograph_moved,
              merged_by_label)
           values ($1, $2, 'Keep', 'Merge', 'fixture',
                   0, 0, 0, 0, 0, false, false, 'fixture')`,
          [keep, merge],
        );

        await expect(
          client.query(`${statement} where reason = 'fixture'`),
        ).rejects.toThrow(/append-only/);
      });
    });
  });

  // -------------------------------------------------------------------------
  describe('the identification the counter could not record', () => {
    it('is refused to the table by the counter, which is why the function exists', async () => {
      // The policy on `guarantor_identities` asks for `guarantors:update`, and
      // that alone is not enough: PostgreSQL reads the SELECT policy too on an
      // update that names a row, and reading a number is `guarantors:view_nin`.
      // Asserted so that a later relaxation of the SELECT policy — which would
      // widen disclosure — cannot pass unnoticed as a fix.
      const subject = await guarantor('Merge Identity Direct', { nin: nextNin('CM') });

      const upsert = await asUser(
        secretary,
        `insert into public.guarantor_identities (guarantor_id, nin) values ($1, $2)
           on conflict (guarantor_id) do update set nin = excluded.nin`,
        [subject, nextNin('CM')],
      );

      expect(upsert.ok).toBe(false);
      expect(upsert.code).toBe('42501');
    });

    it('is recorded by the counter through the function', async () => {
      const subject = await guarantor('Merge Identity Counter');
      const number = nextNin('CM');

      const recorded = await asUserScript(secretary, [
        {
          sql: `select public.record_guarantor_identification($1, $2)`,
          params: [subject, number],
        },
        {
          sql: `select public.guarantor_has_identification($1) as held`,
          params: [subject],
        },
      ]);

      expect(recorded.ok).toBe(true);
      expect((recorded.rows[0] as { held: boolean }).held).toBe(true);
    });

    it('corrects a number already on file without disclosing it', async () => {
      const subject = await guarantor('Merge Identity Correct', { nin: nextNin('CM') });
      const corrected = nextNin('CM');

      const result = await asUserScript(secretary, [
        {
          sql: `select public.record_guarantor_identification($1, $2)`,
          params: [subject, corrected],
        },
        {
          // Read as the table owner would not prove the policy; read as the
          // counter, which must still see nothing.
          sql: `select pg_catalog.count(*)::int as visible
                  from public.guarantor_identities i where i.guarantor_id = $1`,
          params: [subject],
        },
      ]);

      expect(result.ok).toBe(true);
      expect((result.rows[0] as { visible: number }).visible).toBe(0);

      const stored = await queryOne<{ nin: string }>(
        `select nin from public.guarantor_identities where guarantor_id = $1`,
        [subject],
      );
      // Rolled back with the script, so the stored number is the original.
      expect(stored.nin).not.toBe(corrected);
    });

    it('leaves what is on file alone when the field comes back blank', async () => {
      const original = nextNin('CM');
      const subject = await guarantor('Merge Identity Blank', { nin: original });

      const result = await asUserScript(secretary, [
        {
          sql: `select public.record_guarantor_identification($1, '   ')`,
          params: [subject],
        },
        {
          sql: `select public.guarantor_has_identification($1) as held`,
          params: [subject],
        },
      ]);

      expect(result.ok).toBe(true);
      expect((result.rows[0] as { held: boolean }).held).toBe(true);

      const stored = await queryOne<{ nin: string }>(
        `select nin from public.guarantor_identities where guarantor_id = $1`,
        [subject],
      );
      expect(stored.nin).toBe(original);
    });

    it('is reported as held without the number itself being returned', async () => {
      const withNumber = await guarantor('Merge Identity Held', { nin: nextNin('CM') });
      const without = await guarantor('Merge Identity Absent');

      const held = await asUser(
        secretary,
        `select public.guarantor_has_identification($1) as answer`,
        [withNumber],
      );
      const absent = await asUser(
        secretary,
        `select public.guarantor_has_identification($1) as answer`,
        [without],
      );

      expect((held.rows[0] as { answer: boolean }).answer).toBe(true);
      expect((absent.rows[0] as { answer: boolean }).answer).toBe(false);
    });
  });
});

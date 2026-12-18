import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  asUser,
  createTestUser,
  deleteTestUsers,
  type TestUser,
} from '../helpers/auth-fixtures';
import { closePool, hasDatabase, query, queryOne, skipReason } from '../helpers/db';
import { nextNin, nextPhone } from '../helpers/loan-fixtures';

/**
 * One guarantor, one record — and a photograph that can be added afterwards.
 *
 * ## The production failure this suite is written against
 *
 * On 17 December a Secretary/Treasurer registered a guarantor with a
 * photograph attached and was told:
 *
 *     "… is registered, but: That file could not be saved. Please try again."
 *
 * Fifty-one minutes later the same person was registered a second time, under
 * a second telephone number. Both halves of that have a cause here:
 *
 *   1. `guarantors:documents` is a Manager capability, held by Manager and
 *      Owner and deliberately withheld from the counter (20261003000100,
 *      reaffirmed by 20261203000100). The registration form offered the file
 *      input to every holder of `guarantors:create` regardless, so the counter
 *      chose a photograph the storage policy and the `photo_path` column guard
 *      were both always going to refuse. Asserted below at both layers, because
 *      the fix is to stop *offering* the upload, and an application fix must
 *      not be mistaken for the database having relaxed.
 *
 *   2. Guarantor registration asked nothing before writing. Client
 *      registration has asked since 20261213000600, which exists because the
 *      client register had collected the same kind of pair for the same kind of
 *      reason. `find_possible_duplicate_guarantors()` is that question for
 *      guarantors, on the same threshold and the same ranking.
 *
 * Every statement runs as a real database role. Names are invented and the
 * telephone numbers come from the harness's own range.
 */
const describeDb = hasDatabase ? describe : describe.skip;

if (!hasDatabase) {
  describe('guarantor duplicate registration', () => {
    it.skip(`skipped — ${skipReason}`, () => undefined);
  });
}

/** A guarantor on record, written as the table owner rather than through a policy. */
async function guarantor(
  fullName: string,
  phone?: string,
): Promise<{ id: string; phone: string }> {
  const number = phone ?? nextPhone();

  const row = await queryOne<{ id: string }>(
    `insert into public.guarantors
       (full_name, sex, date_of_birth, phone, occupation, location, district)
     values ($1, 'male', '1985-01-01', $2, 'Trader', 'Ntinda', 'Kampala')
     returning id::text as id`,
    [fullName, number],
  );

  return { id: row.id, phone: number };
}

describeDb('guarantor duplicate registration', () => {
  let owner: TestUser;
  let manager: TestUser;
  let secretary: TestUser;
  let borrower: TestUser;

  beforeAll(async () => {
    await deleteTestUsers();
    owner = await createTestUser('owner_admin');
    manager = await createTestUser('manager');
    secretary = await createTestUser('secretary_treasurer');
    borrower = await createTestUser('client');
  });

  afterAll(async () => {
    await deleteTestUsers();
    await closePool();
  });

  // -------------------------------------------------------------------------
  describe('the capability that produced the message', () => {
    it('is held by the Manager and not by the counter', async () => {
      const row = await queryOne<{ manager: boolean; secretary: boolean }>(
        `select exists (
                  select 1 from public.role_permissions
                  where role_key = 'manager'
                    and permission_key = 'guarantors:documents'
                ) as manager,
                exists (
                  select 1 from public.role_permissions
                  where role_key = 'secretary_treasurer'
                    and permission_key = 'guarantors:documents'
                ) as secretary`,
      );

      // The separation of duties is the recorded decision, not the defect. The
      // defect was offering the upload to somebody it does not cover.
      expect(row.manager).toBe(true);
      expect(row.secretary).toBe(false);
    });

    it('refuses the counter the storage object, and the Manager not', async () => {
      const subject = await guarantor('Surety Storage Subject');

      const refused = await asUser(
        secretary,
        `insert into storage.objects (bucket_id, name)
         values ('guarantor-documents', $1)`,
        [`guarantors/${subject.id}/photo/counter.jpg`],
      );

      // 42501 — row level security. This is the exact refusal that reached the
      // operator as "That file could not be saved. Please try again."
      expect(refused.ok).toBe(false);
      expect(refused.code).toBe('42501');

      const allowed = await asUser(
        manager,
        `insert into storage.objects (bucket_id, name)
         values ('guarantor-documents', $1)`,
        [`guarantors/${subject.id}/photo/manager.jpg`],
      );

      expect(allowed.ok).toBe(true);
    });

    it('refuses the counter the photo_path column, and the Manager not', async () => {
      const subject = await guarantor('Surety Column Subject');
      const path = `guarantors/${subject.id}/photo/abc123.jpg`;

      const refused = await asUser(
        secretary,
        `update public.guarantors set photo_path = $2 where id = $1`,
        [subject.id, path],
      );

      // The second layer. Even had the object been accepted, the row would not
      // have been repointed — which is why the fix belongs in the form rather
      // than in a wider grant.
      expect(refused.ok).toBe(false);

      const allowed = await asUser(
        manager,
        `update public.guarantors set photo_path = $2 where id = $1`,
        [subject.id, path],
      );

      expect(allowed.ok).toBe(true);
    });

    it('still lets the counter register a guarantor without one', async () => {
      const result = await asUser(
        secretary,
        `insert into public.guarantors
           (full_name, sex, date_of_birth, phone, occupation, location)
         values ('Surety Counter Registered','female','1990-02-02',$1,'Trader','Ntinda')
         returning id`,
        [nextPhone()],
      );

      // The whole point of 20261203000100. A record without a photograph is a
      // complete record, and the message should never have implied otherwise.
      expect(result.ok).toBe(true);
    });
  });

  // -------------------------------------------------------------------------
  describe('asking before registering', () => {
    it('is calibrated on the same threshold as the client register', async () => {
      const row = await queryOne<{ threshold: string }>(
        `select public.client_name_similarity_threshold()::text as threshold`,
      );

      expect(Number(row.threshold)).toBeCloseTo(0.45, 5);
    });

    it('finds the guarantor already holding that telephone number, on either number', async () => {
      const phone = nextPhone();
      const alternative = nextPhone();
      const held = await guarantor('Phone Held Surety', phone);

      await query(`update public.guarantors set alternative_phone = $2 where id = $1`, [
        held.id,
        alternative,
      ]);

      for (const asked of [phone, alternative]) {
        const result = await asUser(
          owner,
          `select guarantor_id::text as guarantor_id, match_reason
             from public.find_possible_duplicate_guarantors($1, $2)`,
          ['Someone Entirely Different', asked],
        );

        expect(result.ok).toBe(true);
        const hit = result.rows?.find((r) => r.guarantor_id === held.id);
        expect(hit, `looked up ${asked}`).toBeDefined();
        expect(hit?.match_reason).toBe('phone');
      }
    });

    it('finds the guarantor already holding that identification number', async () => {
      const held = await guarantor('Nin Held Surety');
      const nin = nextNin('CM');

      await query(
        `insert into public.guarantor_identities (guarantor_id, nin) values ($1, $2)`,
        [held.id, nin],
      );

      const result = await asUser(
        owner,
        `select guarantor_id::text as guarantor_id, match_reason, score::text as score
           from public.find_possible_duplicate_guarantors($1, null, $2)`,
        ['Someone Entirely Different', nin],
      );

      expect(result.ok).toBe(true);
      const hit = result.rows?.find((r) => r.guarantor_id === held.id);
      expect(hit).toBeDefined();
      expect(hit?.match_reason).toBe('nin');
      expect(Number(hit?.score)).toBe(1);
    });

    it('warns the counter off a number it may not itself read', async () => {
      const held = await guarantor('Nin Shielded Surety');
      const nin = nextNin('CF');

      await query(
        `insert into public.guarantor_identities (guarantor_id, nin) values ($1, $2)`,
        [held.id, nin],
      );

      // A Secretary/Treasurer holds `guarantors:view` and not
      // `guarantors:view_nin`, so they cannot read the number.
      const direct = await asUser(
        secretary,
        `select nin from public.guarantor_identities where guarantor_id = $1`,
        [held.id],
      );
      expect(direct.rows ?? []).toEqual([]);

      // They are warned all the same, and the answer carries the record, not
      // the number. That is what `security definer` buys here.
      const result = await asUser(
        secretary,
        `select guarantor_id::text as guarantor_id, match_reason
           from public.find_possible_duplicate_guarantors($1, null, $2)`,
        ['Someone Entirely Different', nin],
      );

      expect(result.ok).toBe(true);
      const hit = result.rows?.find((r) => r.guarantor_id === held.id);
      expect(hit?.match_reason).toBe('nin');
      expect(Object.keys(hit ?? {})).not.toContain('nin');
    });

    it('matches a name exactly where the comparison reaches the threshold', async () => {
      const existing = await guarantor('Ssekandi Specimen Alpha');

      for (const asked of [
        'Ssekandi Specimen Alpha',
        'Ssekandi Specimen Alfa',
        'Wholly Unrelated Surety',
      ]) {
        const measured = await queryOne<{ over: boolean }>(
          `select extensions.similarity(lower($1), lower($2))
                    >= public.client_name_similarity_threshold() as over`,
          ['Ssekandi Specimen Alpha', asked],
        );

        const result = await asUser(
          owner,
          `select guarantor_id::text as guarantor_id
             from public.find_possible_duplicate_guarantors($1)`,
          [asked],
        );

        const found = result.rows?.some((r) => r.guarantor_id === existing.id) ?? false;

        expect(found, `${asked} (over threshold: ${String(measured.over)})`).toBe(
          measured.over,
        );
      }
    });

    it('leaves out a guarantor who has been archived', async () => {
      const archived = await guarantor('Archived Surety Specimen');

      await query(`update public.guarantors set archived_at = now() where id = $1`, [
        archived.id,
      ]);

      const result = await asUser(
        owner,
        `select guarantor_id::text as guarantor_id
           from public.find_possible_duplicate_guarantors($1)`,
        ['Archived Surety Specimen'],
      );

      expect(result.rows?.some((r) => r.guarantor_id === archived.id) ?? false).toBe(
        false,
      );
    });

    it('leaves out the record being edited, when one is named', async () => {
      const self = await guarantor('Self Excluded Surety');

      const result = await asUser(
        owner,
        `select guarantor_id::text as guarantor_id
           from public.find_possible_duplicate_guarantors($1, $2, null, $3)`,
        ['Self Excluded Surety', self.phone, self.id],
      );

      expect(result.rows?.some((r) => r.guarantor_id === self.id) ?? false).toBe(false);
    });

    it('tells a borrower nothing', async () => {
      const held = await guarantor('Hidden From Borrower Surety');

      const result = await asUser(
        borrower,
        `select guarantor_id::text as guarantor_id
           from public.find_possible_duplicate_guarantors($1, $2)`,
        ['Hidden From Borrower Surety', held.phone],
      );

      // A borrower holds no guarantor capability at all, so the question
      // answers nothing rather than confirming who is on record.
      expect(result.ok === false || result.rows?.length === 0).toBe(true);
    });

    it('reports and never acts', async () => {
      const before = await queryOne<{ count: string }>(
        `select count(*)::text as count from public.guarantors`,
      );

      const existing = await guarantor('Reports Never Acts Surety');

      await asUser(
        owner,
        `select * from public.find_possible_duplicate_guarantors($1, $2)`,
        ['Reports Never Acts Surety', existing.phone],
      );

      const after = await queryOne<{ count: string }>(
        `select count(*)::text as count from public.guarantors`,
      );

      // One row was added by the fixture and none by the question.
      expect(Number(after.count)).toBe(Number(before.count) + 1);
    });

    it('does not wall off two people who share a name and a handset', async () => {
      const handset = nextPhone();
      await guarantor('Namesake Brother Surety', handset);

      const second = await asUser(
        owner,
        `insert into public.guarantors
           (full_name, sex, date_of_birth, phone, occupation, location)
         values ('Namesake Brother Surety','male','1992-03-03',$1,'Trader','Ntinda')
         returning id`,
        [handset],
      );

      // Deliberately no unique constraint: two brothers of the same name
      // sharing one telephone is ordinary here, and `clients` records the same
      // decision by not making a telephone number unique either. The control is
      // the question the counter must answer, not a refusal it cannot pass.
      expect(second.ok).toBe(true);
    });
  });

  // -------------------------------------------------------------------------
  describe('the worklist for the pairs already on record', () => {
    it('lists a pair once, oldest first', async () => {
      const first = await guarantor('Worklist Pair Surety');
      const second = await guarantor('Worklist Pair Surety');

      const result = await asUser(
        owner,
        `select left_guarantor_id::text as l, right_guarantor_id::text as r
           from public.guarantor_duplicate_candidates()
          where left_guarantor_id in ($1, $2)
            and right_guarantor_id in ($1, $2)`,
        [first.id, second.id],
      );

      expect(result.ok).toBe(true);
      expect(result.rows).toHaveLength(1);
      expect(result.rows?.[0]?.l).toBe(first.id);
      expect(result.rows?.[0]?.r).toBe(second.id);
    });

    it('tells a borrower nothing', async () => {
      const result = await asUser(
        borrower,
        `select * from public.guarantor_duplicate_candidates()`,
      );

      expect(result.ok === false || result.rows?.length === 0).toBe(true);
    });
  });
});

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  asServiceRole,
  asUser,
  asUserCommitted,
  createTestUser,
  deleteTestUsers,
  type TestUser,
} from '../helpers/auth-fixtures';
import {
  closePool,
  deleteLoanCorrectionRegisters,
  hasDatabase,
  query,
  queryOne,
  setTestBusinessClock,
  skipReason,
} from '../helpers/db';
import { deleteTestLoans, nextNin, nextPhone } from '../helpers/loan-fixtures';
import { deleteTestPayments } from '../helpers/payment-fixtures';

/**
 * One borrower, one record.
 *
 * ## What this is for
 *
 * Two borrowers are in the production register twice, each a counter
 * workaround that split one person's history across two files. Nothing
 * detected it when the second record was made, and nothing could put the two
 * back together afterwards.
 *
 * ## What the rehearsal against the live register found
 *
 * Read-only, before anything was written. The figures the thresholds below are
 * calibrated against:
 *
 *   * 48 borrowers, **7 with a National Identification Number** and 41
 *     without. The same 41 have no telephone number either.
 *   * **zero NIN conflicts**, and `client_identities_nin_unique` has been in
 *     place since cutover — so the investigation's "prevent duplicates with a
 *     unique NIN index" was already done, and **both known duplicate pairs
 *     walked straight past it**, because neither pair has a NIN at all.
 *   * the two pairs score **0.842** and **0.480** on trigram similarity, and
 *     one of them shares a telephone number.
 *   * across the 1,128 pairs the register makes: 15 at ≥ 0.30, 10 at ≥ 0.40,
 *     **5 at ≥ 0.45**, 4 at ≥ 0.50, 1 at ≥ 0.60.
 *
 * 0.45 is therefore the loosest threshold that catches both real pairs, and it
 * yields five candidates in the whole register. 0.50 would miss one of the two.
 *
 * ## What is asserted here
 *
 *   1. **Detection reports and never acts.** No registration is refused, no
 *      record is touched, and a caller without `clients:view` sees nothing.
 *   2. **The threshold is the measured one**, and inclusion agrees with it
 *      exactly at the boundary.
 *   3. **The merge moves the loans**, which is the only thing that changes a
 *      forward-looking control.
 *   4. **Nothing recorded is lost.** Every payment still names the file it was
 *      received against, and the survivor's collection history is the sum of
 *      both — asserted by the function inside the transaction, and again here.
 *   5. **Authorization**: the Owner's capability, a named actor, a reason, and
 *      the separation of duties where a second holder exists.
 *   6. **Idempotency**, and a refusal of a second, different survivor.
 *   7. **The marker cannot be reached from outside the function**, by anyone,
 *      `service_role` and the table owner included.
 *
 * Borrower names are never used in this suite. The repository is public and
 * the register it describes is not.
 */

const fixtureNow = new Date('2026-12-13T09:00:00Z');

let sequence = 0;

interface Pair {
  readonly keepId: string;
  readonly keepNumber: string;
  readonly mergeId: string;
  readonly mergeNumber: string;
}

/** A borrower carried in from the paper register, with one running loan. */
async function importedBorrower(options?: {
  readonly name?: string;
  readonly principal?: number;
  readonly interest?: number;
  readonly daily?: number;
  readonly paid?: number;
}): Promise<{ clientId: string; clientNumber: string; loanId: string }> {
  sequence += 1;

  const principal = options?.principal ?? 150_000;
  const interest = options?.interest ?? 22_500;
  const total = principal + interest;
  const paid = options?.paid ?? 0;

  const imported = await queryOne<{ loan: string; client: string }>(
    `select out_loan_id::text as loan, out_client_id::text as client
       from public.import_legacy_loan($1, $2, $3::date, $4, $5, $6, $7, $8, $9)`,
    [
      `xlsx:Merge:row${String(900 + sequence)}`,
      options?.name ?? `Merge Borrower ${String(sequence)}`,
      '2026-12-01',
      principal,
      interest,
      total,
      options?.daily ?? 6_000,
      paid,
      total - paid,
    ],
  );

  const row = await queryOne<{ client_number: string }>(
    `select client_number from public.clients where id = $1`,
    [imported.client],
  );

  return {
    clientId: imported.client,
    clientNumber: row.client_number,
    loanId: imported.loan,
  };
}

/** A borrower with no loan at all, registered at the counter. */
async function counterClient(
  name: string,
  phone?: string,
): Promise<{
  id: string;
  clientNumber: string;
}> {
  const row = await queryOne<{ id: string; client_number: string }>(
    `insert into public.clients
       (full_name, sex, date_of_birth, phone, occupation, village_area, district, status)
     values ($1, 'female', '1990-01-01', $2, 'Trader', 'Kalerwe', 'Kampala', 'active')
     returning id::text as id, client_number`,
    [name, phone ?? nextPhone()],
  );
  return { id: row.id, clientNumber: row.client_number };
}

async function clientRow(id: string): Promise<Record<string, string | null>> {
  return queryOne<Record<string, string | null>>(
    `select status,
            merged_into_client_id::text as merged_into_client_id,
            merged_at::text as merged_at,
            merged_by::text as merged_by,
            merge_reason,
            profile_id::text as profile_id,
            archived_at::text as archived_at
       from public.clients where id = $1`,
    [id],
  );
}

/** What the loans attached to a record add up to, as the function measures it. */
async function attached(clientId: string): Promise<{ loans: number; collected: number }> {
  const row = await queryOne<{ loans: string; collected: string }>(
    `select (select count(*) from public.loans l where l.client_id = $1)::text as loans,
            (select coalesce(sum(p.amount), 0)
               from public.loan_payments p
               join public.loans l on l.id = p.loan_id
              where l.client_id = $1 and p.status = 'posted')::text as collected`,
    [clientId],
  );
  return { loans: Number(row.loans), collected: Number(row.collected) };
}

const describeDb = hasDatabase ? describe : describe.skip;

if (!hasDatabase) {
  describe('client merging', () => {
    it.skip(`skipped — ${skipReason}`, () => undefined);
  });
}

describeDb('client merging', () => {
  let owner: TestUser;

  beforeAll(async () => {
    await setTestBusinessClock(fixtureNow);
    await deleteTestPayments();
    await deleteTestLoans();
    await deleteTestUsers();
    owner = await createTestUser('owner_admin');
  });

  afterAll(async () => {
    await deleteLoanCorrectionRegisters();
    await deleteTestPayments();
    await deleteTestLoans();
    await deleteTestUsers();
    await closePool();
  });

  // -------------------------------------------------------------------------
  describe('the rehearsal', () => {
    it('reports no National Identification Number held twice', async () => {
      const result = await asUser(owner, `select * from public.nin_conflicts()`);
      expect(result.ok).toBe(true);
      expect(result.rows).toHaveLength(0);
    });

    it('cannot be made to report one, because the index refuses the second', async () => {
      const a = await counterClient('Rehearsal Subject A');
      const b = await counterClient('Rehearsal Subject B');
      const nin = nextNin('CF');

      await query(
        `insert into public.client_identities (client_id, nin) values ($1, $2)`,
        [a.id, nin],
      );

      const second = await asServiceRole(
        `insert into public.client_identities (client_id, nin) values ($1, $2)`,
        [b.id, nin],
      );

      expect(second.ok).toBe(false);
      expect(second.code).toBe('23505');
    });

    it('tells a caller without clients:view nothing', async () => {
      const clerk = await createTestUser('client');
      const result = await asUser(clerk, `select * from public.nin_conflicts()`);
      // Either refused outright or answered with nothing. Never with a NIN.
      expect(result.ok === false || result.rows?.length === 0).toBe(true);
    });
  });

  // -------------------------------------------------------------------------
  describe('detection', () => {
    it('is calibrated at the measured threshold', async () => {
      const row = await queryOne<{ threshold: string }>(
        `select public.client_name_similarity_threshold()::text as threshold`,
      );
      expect(Number(row.threshold)).toBeCloseTo(0.45, 5);
    });

    it('finds the record already holding that National Identification Number', async () => {
      const held = await counterClient('Nin Holder One');
      const nin = nextNin('CF');
      await query(
        `insert into public.client_identities (client_id, nin) values ($1, $2)`,
        [held.id, nin],
      );

      const result = await asUser(
        owner,
        `select client_number, match_reason, score::text as score
           from public.find_possible_duplicate_clients($1, null, $2)`,
        ['Someone Entirely Different', nin],
      );

      expect(result.ok).toBe(true);
      const hit = result.rows?.find((r) => r.client_number === held.clientNumber);
      expect(hit).toBeDefined();
      expect(hit?.match_reason).toBe('nin');
      expect(Number(hit?.score)).toBe(1);
    });

    it('finds the record already holding that telephone number, on either number', async () => {
      const phone = nextPhone();
      const alternative = nextPhone();
      const held = await counterClient('Phone Holder One', phone);
      await query(`update public.clients set alternative_phone = $2 where id = $1`, [
        held.id,
        alternative,
      ]);

      for (const asked of [phone, alternative]) {
        const result = await asUser(
          owner,
          `select client_number, match_reason
             from public.find_possible_duplicate_clients($1, $2)`,
          ['Someone Entirely Different', asked],
        );
        expect(result.ok).toBe(true);
        const hit = result.rows?.find((r) => r.client_number === held.clientNumber);
        expect(hit, `looked up ${asked}`).toBeDefined();
        expect(hit?.match_reason).toBe('phone');
      }
    });

    it('includes a name exactly when the comparison reaches the threshold', async () => {
      const existing = await counterClient('Namayanja Specimen Alpha');

      for (const asked of [
        'Namayanja Specimen Alpha',
        'Namayanja Specimen Alfa',
        'Namayanja Alpha',
        'Wholly Unrelated Person',
      ]) {
        const measured = await queryOne<{ score: string; over: boolean }>(
          `select extensions.similarity(lower($1), lower($2))::text as score,
                  extensions.similarity(lower($1), lower($2))
                    >= public.client_name_similarity_threshold() as over`,
          ['Namayanja Specimen Alpha', asked],
        );

        const result = await asUser(
          owner,
          `select client_number from public.find_possible_duplicate_clients($1)`,
          [asked],
        );

        const found = (result.rows ?? []).some(
          (r) => r.client_number === existing.clientNumber,
        );
        expect(found, `${asked} scored ${measured.score}`).toBe(measured.over);
      }
    });

    it('leaves out the record the caller names, so a client can be re-checked', async () => {
      const existing = await counterClient('Kyeyune Specimen Beta');

      const result = await asUser(
        owner,
        `select client_number from public.find_possible_duplicate_clients($1, null, null, $2)`,
        ['Kyeyune Specimen Beta', existing.id],
      );

      expect(result.ok).toBe(true);
      expect(
        (result.rows ?? []).some((r) => r.client_number === existing.clientNumber),
      ).toBe(false);
    });

    it('tells a caller without clients:view nothing', async () => {
      const held = await counterClient('Hidden Specimen Gamma');
      const clerk = await createTestUser('client');

      const result = await asUser(
        clerk,
        `select client_number from public.find_possible_duplicate_clients($1)`,
        ['Hidden Specimen Gamma'],
      );

      expect(
        result.ok === false ||
          !(result.rows ?? []).some((r) => r.client_number === held.clientNumber),
      ).toBe(true);
    });

    it('lists a pair once in the register-wide worklist, with the stronger reason', async () => {
      const phone = nextPhone();
      const first = await counterClient('Ssemanda Specimen Delta', phone);
      const second = await counterClient('Ssemanda Specimen Delta', nextPhone());
      await query(`update public.clients set alternative_phone = $2 where id = $1`, [
        second.id,
        phone,
      ]);

      const result = await asUser(
        owner,
        `select left_client_number, right_client_number, shares_phone, shares_nin,
                score::text as score
           from public.client_duplicate_candidates()`,
      );

      expect(result.ok).toBe(true);
      const pairs = (result.rows ?? []).filter(
        (r) =>
          [first.clientNumber, second.clientNumber].includes(
            String(r.left_client_number),
          ) &&
          [first.clientNumber, second.clientNumber].includes(
            String(r.right_client_number),
          ),
      );

      expect(pairs).toHaveLength(1);
      expect(pairs[0]?.shares_phone).toBe(true);
      expect(pairs[0]?.shares_nin).toBe(false);
      expect(Number(pairs[0]?.score)).toBeCloseTo(0.9, 5);
      // Listed in the order a person reads a register in.
      expect(
        String(pairs[0]?.left_client_number) < String(pairs[0]?.right_client_number),
      ).toBe(true);
    });
  });

  // -------------------------------------------------------------------------
  describe('merging two records that are one person', () => {
    async function pair(options?: {
      readonly keepPaid?: number;
      readonly mergePaid?: number;
    }): Promise<Pair & { keepLoanId: string; mergeLoanId: string }> {
      const keep = await importedBorrower({ paid: options?.keepPaid ?? 12_000 });
      const merge = await importedBorrower({ paid: options?.mergePaid ?? 18_000 });
      return {
        keepId: keep.clientId,
        keepNumber: keep.clientNumber,
        keepLoanId: keep.loanId,
        mergeId: merge.clientId,
        mergeNumber: merge.clientNumber,
        mergeLoanId: merge.loanId,
      };
    }

    async function merge(
      p: { keepId: string; mergeId: string },
      reasonText = 'One person, registered twice at the counter in December.',
      actor: TestUser = owner,
    ) {
      return asUserCommitted(actor, [
        {
          sql: `select public.merge_client_records($1, $2, $3)::text as id`,
          params: [p.keepId, p.mergeId, reasonText],
        },
      ]);
    }

    it('moves the loans onto the survivor and marks the duplicate', async () => {
      const p = await pair();
      const before = await attached(p.keepId);

      const result = await merge(p);
      expect(result.ok, result.message).toBe(true);

      expect((await attached(p.keepId)).loans).toBe(before.loans + 1);
      expect((await attached(p.mergeId)).loans).toBe(0);

      const row = await clientRow(p.mergeId);
      expect(row.status).toBe('merged');
      expect(row.merged_into_client_id).toBe(p.keepId);
      expect(row.merged_at).not.toBeNull();
      expect(row.merged_by).not.toBeNull();
      expect(row.merge_reason).toBe(
        'One person, registered twice at the counter in December.',
      );
      // `merged` is not `archived`, and the archive stamp stays clear.
      expect(row.archived_at).toBeNull();

      // The survivor is untouched.
      const survivor = await clientRow(p.keepId);
      expect(survivor.status).toBe('active');
      expect(survivor.merged_into_client_id).toBeNull();
    });

    it('loses not a shilling of either collection history', async () => {
      const p = await pair({ keepPaid: 12_000, mergePaid: 18_000 });
      const keepBefore = await attached(p.keepId);
      const mergeBefore = await attached(p.mergeId);

      expect(keepBefore.collected).toBe(12_000);
      expect(mergeBefore.collected).toBe(18_000);

      expect((await merge(p)).ok).toBe(true);

      // The survivor now answers for both figures.
      expect((await attached(p.keepId)).collected).toBe(30_000);

      // And every payment still names the file it was received against, which
      // is the only thing an append-only receipt may say.
      const stillNamed = await queryOne<{ count: string }>(
        `select count(*)::text as count from public.loan_payments
          where client_id = $1 and status = 'posted'`,
        [p.mergeId],
      );
      expect(Number(stillNamed.count)).toBeGreaterThan(0);
    });

    it('records both numbers, what moved and the reconciliation', async () => {
      const p = await pair({ keepPaid: 9_000, mergePaid: 21_000 });
      expect((await merge(p)).ok).toBe(true);

      const row = await queryOne<Record<string, string | null>>(
        `select kept_client_number, merged_client_number, reason,
                kept_loans_before::text, merged_loans_before::text,
                kept_collected_before::text, merged_collected_before::text,
                kept_loans_after::text, kept_collected_after::text,
                loans_moved::text, identities_moved::text, guarantor_links_moved::text,
                released_profile_id::text, merged_by::text, merged_by_label
           from public.client_merges where merged_client_id = $1`,
        [p.mergeId],
      );

      expect(row.kept_client_number).toBe(p.keepNumber);
      expect(row.merged_client_number).toBe(p.mergeNumber);
      expect(Number(row.kept_loans_before)).toBe(1);
      expect(Number(row.merged_loans_before)).toBe(1);
      expect(Number(row.kept_collected_before)).toBe(9_000);
      expect(Number(row.merged_collected_before)).toBe(21_000);
      expect(Number(row.kept_loans_after)).toBe(2);
      expect(Number(row.kept_collected_after)).toBe(30_000);
      expect(Number(row.loans_moved)).toBe(1);
      expect(row.released_profile_id).toBeNull();
      expect(row.merged_by).not.toBeNull();
      expect(row.merged_by_label).not.toBe('system');
    });

    it('is append-only, to everyone', async () => {
      const p = await pair();
      expect((await merge(p)).ok).toBe(true);

      const updated = await asServiceRole(
        `update public.client_merges set reason = 'rewritten' where merged_client_id = $1`,
        [p.mergeId],
      );
      expect(updated.ok).toBe(false);

      const deleted = await asServiceRole(
        `delete from public.client_merges where merged_client_id = $1`,
        [p.mergeId],
      );
      expect(deleted.ok).toBe(false);
    });

    it('moves the number onto a survivor holding none, and leaves it where the survivor holds one', async () => {
      // The cutover import gives every carried-over borrower an identity row
      // holding nothing at all, so what moves is the number and the document,
      // not the row.
      const toMove = await pair();
      const nin = nextNin('CF');
      await query(`update public.client_identities set nin = $2 where client_id = $1`, [
        toMove.mergeId,
        nin,
      ]);

      expect((await merge(toMove)).ok).toBe(true);

      const survivor = await queryOne<{ nin: string | null }>(
        `select nin from public.client_identities where client_id = $1`,
        [toMove.keepId],
      );
      expect(survivor.nin).toBe(nin);

      // And it is not left on the duplicate as well: one NIN, one file.
      const duplicate = await queryOne<{ nin: string | null }>(
        `select nin from public.client_identities where client_id = $1`,
        [toMove.mergeId],
      );
      expect(duplicate.nin).toBeNull();

      const register = await queryOne<{ identities_moved: string }>(
        `select identities_moved::text from public.client_merges where merged_client_id = $1`,
        [toMove.mergeId],
      );
      expect(Number(register.identities_moved)).toBe(1);

      // And the other way round: the survivor already holds a number, so the
      // duplicate's file keeps whatever it had.
      const toKeep = await pair();
      const keptNin = nextNin('CF');
      await query(`update public.client_identities set nin = $2 where client_id = $1`, [
        toKeep.keepId,
        keptNin,
      ]);

      expect((await merge(toKeep)).ok).toBe(true);

      const stayed = await queryOne<{ nin: string }>(
        `select nin from public.client_identities where client_id = $1`,
        [toKeep.keepId],
      );
      expect(stayed.nin).toBe(keptNin);

      const second = await queryOne<{ identities_moved: string }>(
        `select identities_moved::text from public.client_merges where merged_client_id = $1`,
        [toKeep.mergeId],
      );
      expect(Number(second.identities_moved)).toBe(0);
    });

    it('moves the guarantor associations onto the survivor', async () => {
      const p = await pair();
      const guarantor = await queryOne<{ id: string }>(
        `insert into public.guarantors
           (full_name, sex, date_of_birth, phone, occupation, location, photo_path)
         values ('Merge Guarantor', 'male', '1985-01-01', $1, 'Teacher', 'Bweyogerere',
                 'guarantors/00000000-0000-4000-8000-000000000001/photo/a.jpg')
         returning id::text as id`,
        [nextPhone()],
      );
      await query(
        `insert into public.client_guarantors (client_id, guarantor_id, relationship_to_client)
         values ($1, $2, 'Brother')`,
        [p.mergeId, guarantor.id],
      );

      expect((await merge(p)).ok).toBe(true);

      const moved = await queryOne<{ count: string }>(
        `select count(*)::text as count from public.client_guarantors
          where client_id = $1 and guarantor_id = $2`,
        [p.keepId, guarantor.id],
      );
      expect(Number(moved.count)).toBe(1);

      const register = await queryOne<{ guarantor_links_moved: string }>(
        `select guarantor_links_moved::text from public.client_merges
          where merged_client_id = $1`,
        [p.mergeId],
      );
      expect(Number(register.guarantor_links_moved)).toBe(1);
    });

    it('releases a portal login the duplicate held, and records it', async () => {
      const p = await pair();
      const borrower = await createTestUser('client');

      await query(`select set_config('app.linking_client_auth', 'on', false)`);
      await query(
        `update public.clients
            set phone = coalesce(phone, $2), sex = coalesce(sex, 'female'),
                date_of_birth = coalesce(date_of_birth, '1990-01-01'),
                occupation = coalesce(occupation, 'Trader'),
                village_area = coalesce(village_area, 'Kalerwe'),
                district = coalesce(district, 'Kampala'),
                profile_id = $3
          where id = $1`,
        [p.mergeId, nextPhone(), borrower.profileId],
      );
      await query(`select set_config('app.linking_client_auth', 'off', false)`);

      expect((await merge(p)).ok).toBe(true);

      expect((await clientRow(p.mergeId)).profile_id).toBeNull();

      const register = await queryOne<{ released_profile_id: string | null }>(
        `select released_profile_id::text from public.client_merges
          where merged_client_id = $1`,
        [p.mergeId],
      );
      expect(register.released_profile_id).toBe(borrower.profileId);
    });
  });

  // -------------------------------------------------------------------------
  describe('what a merge refuses', () => {
    async function attempt(
      keepId: string,
      mergeId: string,
      reasonText = 'A duplicate of the same borrower.',
      actor: TestUser = owner,
    ) {
      return asUserCommitted(actor, [
        {
          sql: `select public.merge_client_records($1, $2, $3)`,
          params: [keepId, mergeId, reasonText],
        },
      ]);
    }

    it('two records carrying different National Identification Numbers', async () => {
      const keep = await importedBorrower();
      const other = await importedBorrower();
      await query(`update public.client_identities set nin = $2 where client_id = $1`, [
        keep.clientId,
        nextNin('CF'),
      ]);
      await query(`update public.client_identities set nin = $2 where client_id = $1`, [
        other.clientId,
        nextNin('CF'),
      ]);

      const result = await attempt(keep.clientId, other.clientId);
      expect(result.ok).toBe(false);
      expect(result.message).toMatch(/different National Identification Numbers/i);

      // And nothing moved.
      expect((await attached(other.clientId)).loans).toBe(1);
      expect((await clientRow(other.clientId)).status).not.toBe('merged');
    });

    it('a record merged into itself', async () => {
      const only = await importedBorrower();
      const result = await attempt(only.clientId, only.clientId);
      expect(result.ok).toBe(false);
      expect(result.message).toMatch(/merged into itself/i);
    });

    it('a merge with nothing said about why', async () => {
      const keep = await importedBorrower();
      const other = await importedBorrower();
      const result = await attempt(keep.clientId, other.clientId, '   ');
      expect(result.ok).toBe(false);
      expect(result.message).toMatch(/Say why/i);
    });

    it('a caller without the capability', async () => {
      const keep = await importedBorrower();
      const other = await importedBorrower();
      const manager = await createTestUser('manager');

      const result = await attempt(
        keep.clientId,
        other.clientId,
        'A duplicate of the same borrower.',
        manager,
      );
      expect(result.ok).toBe(false);
      expect(result.code).toBe('42501');
      expect(result.message).toMatch(/clients:merge/);
    });

    it('a survivor that has itself been merged away', async () => {
      const first = await importedBorrower();
      const second = await importedBorrower();
      const third = await importedBorrower();

      expect((await attempt(first.clientId, second.clientId)).ok).toBe(true);

      const result = await attempt(second.clientId, third.clientId);
      expect(result.ok).toBe(false);
      expect(result.message).toMatch(/Merge into the surviving record/i);
    });

    it('a second, different survivor for a record already merged away', async () => {
      const first = await importedBorrower();
      const second = await importedBorrower();
      const elsewhere = await importedBorrower();

      expect((await attempt(first.clientId, second.clientId)).ok).toBe(true);

      const result = await attempt(elsewhere.clientId, second.clientId);
      expect(result.ok).toBe(false);
      expect(result.message).toMatch(/already merged into/i);
    });

    it('a repeated call, which is answered with the first merge rather than a second', async () => {
      const keep = await importedBorrower();
      const other = await importedBorrower();

      const first = await asUserCommitted(owner, [
        {
          sql: `select public.merge_client_records($1, $2, $3)::text as id`,
          params: [keep.clientId, other.clientId, 'A duplicate of the same borrower.'],
        },
      ]);
      expect(first.ok).toBe(true);

      const again = await asUserCommitted(owner, [
        {
          sql: `select public.merge_client_records($1, $2, $3)::text as id`,
          params: [keep.clientId, other.clientId, 'A duplicate of the same borrower.'],
        },
      ]);
      expect(again.ok).toBe(true);
      expect(again.rows?.[0]?.id).toBe(first.rows?.[0]?.id);

      const rows = await queryOne<{ count: string }>(
        `select count(*)::text as count from public.client_merges where merged_client_id = $1`,
        [other.clientId],
      );
      expect(Number(rows.count)).toBe(1);
    });

    it('the officer who registered the duplicate, while another holder exists', async () => {
      const keep = await importedBorrower();
      const other = await importedBorrower();

      const secondOwner = await createTestUser('owner_admin');
      await query(`update public.clients set created_by = $2 where id = $1`, [
        other.clientId,
        secondOwner.profileId,
      ]);

      const result = await attempt(
        keep.clientId,
        other.clientId,
        'A duplicate of the same borrower.',
        secondOwner,
      );
      expect(result.ok).toBe(false);
      expect(result.code).toBe('SD001');
      expect(result.message).toMatch(/you cannot be the one/i);
    });
  });

  // -------------------------------------------------------------------------
  describe('the marker cannot be reached from outside the function', () => {
    it('refuses a hand-written pointer, to service_role and to the table owner', async () => {
      const keep = await importedBorrower();
      const other = await importedBorrower();

      const asService = await asServiceRole(
        `update public.clients
            set status = 'merged', merged_into_client_id = $2,
                merged_at = now(), merge_reason = 'by hand'
          where id = $1`,
        [other.clientId, keep.clientId],
      );
      expect(asService.ok).toBe(false);
      expect(asService.message).toMatch(/merge_client_records/);

      let ownerRefused = false;
      try {
        await query(
          `update public.clients
              set status = 'merged', merged_into_client_id = $2,
                  merged_at = now(), merge_reason = 'by hand'
            where id = $1`,
          [other.clientId, keep.clientId],
        );
      } catch (error) {
        ownerRefused = true;
        expect(String((error as { message?: string }).message)).toMatch(
          /merge_client_records/,
        );
      }
      expect(ownerRefused).toBe(true);
    });

    it('refuses a hand-written change of a loan’s borrower', async () => {
      const keep = await importedBorrower();
      const other = await importedBorrower();

      const moved = await asServiceRole(
        `update public.loans set client_id = $2 where id = $1`,
        [other.loanId, keep.clientId],
      );
      expect(moved.ok).toBe(false);
      expect(moved.message).toMatch(/agreed terms of a loan cannot be changed/i);
    });

    it('refuses an edit to a record that has been merged away', async () => {
      const keep = await importedBorrower();
      const other = await importedBorrower();

      expect(
        (
          await asUserCommitted(owner, [
            {
              sql: `select public.merge_client_records($1, $2, $3)`,
              params: [
                keep.clientId,
                other.clientId,
                'A duplicate of the same borrower.',
              ],
            },
          ])
        ).ok,
      ).toBe(true);

      const edited = await asServiceRole(
        `update public.clients set notes = 'a note on a dead file' where id = $1`,
        [other.clientId],
      );
      expect(edited.ok).toBe(false);
      expect(edited.message).toMatch(/surviving file/i);
    });
  });

  // -------------------------------------------------------------------------
  describe('what the register looks like afterwards', () => {
    it('leaves a merged record out of duplicate detection', async () => {
      const keep = await counterClient('Nakimera Specimen Epsilon');
      const other = await importedBorrower({ name: 'Nakimera Specimen Epsilon' });

      expect(
        (
          await asUserCommitted(owner, [
            {
              sql: `select public.merge_client_records($1, $2, $3)`,
              params: [keep.id, other.clientId, 'A duplicate of the same borrower.'],
            },
          ])
        ).ok,
      ).toBe(true);

      const result = await asUser(
        owner,
        `select client_number from public.find_possible_duplicate_clients($1)`,
        ['Nakimera Specimen Epsilon'],
      );
      expect(result.ok).toBe(true);
      const numbers = (result.rows ?? []).map((r) => String(r.client_number));
      expect(numbers).toContain(keep.clientNumber);

      const mergedNumber = await queryOne<{ client_number: string }>(
        `select client_number from public.clients where id = $1`,
        [other.clientId],
      );
      expect(numbers).not.toContain(mergedNumber.client_number);
    });

    it('cannot be lent to, because it is not an active client', async () => {
      const keep = await importedBorrower();
      const other = await importedBorrower();

      expect(
        (
          await asUserCommitted(owner, [
            {
              sql: `select public.merge_client_records($1, $2, $3)`,
              params: [
                keep.clientId,
                other.clientId,
                'A duplicate of the same borrower.',
              ],
            },
          ])
        ).ok,
      ).toBe(true);

      const row = await clientRow(other.clientId);
      expect(row.status).toBe('merged');

      const active = await queryOne<{ count: string }>(
        `select count(*)::text as count from public.clients
          where id = $1 and status = 'active'`,
        [other.clientId],
      );
      expect(Number(active.count)).toBe(0);
    });
  });
});

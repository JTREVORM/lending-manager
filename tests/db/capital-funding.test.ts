/**
 * Capital introduced into the business — operational task 3.
 *
 * ## What was missing
 *
 * POLYTOS could account for every shilling that moved through it and not for
 * the shillings it began with. `3000 Owner Capital` has existed since Phase
 * 10 and exactly one thing ever credited it: the Phase 10 backfill, which
 * *derived* an opening balance by finding the deepest the cash position ever
 * reached. Its own memo says so. There was no document, no function and no
 * screen — so an Owner who put 50,000,000 into the business had nowhere to
 * say so, and a lender who advanced 20,000,000 was indistinguishable from an
 * owner who contributed it.
 *
 * ## What this file measures
 *
 * Three things, with the ledger as the arbiter throughout:
 *
 *   1. **Equity is not borrowing.** An equity contribution credits the 3000
 *      series and raises net worth; a borrowing credits a 2300-series
 *      liability and does not. Neither can touch the other's accounts.
 *   2. **Recording posts nothing.** The journal is written by a second
 *      officer's verification, and the officer who recorded it may not be
 *      the one who verifies, rejects or — having verified — reverses.
 *   3. **The entries balance, and keep balancing.** Every posting is checked
 *      debit against credit, and the whole book's trial balance is checked
 *      after the destructive cases.
 *
 * ## The three dates, and why the test cares
 *
 * `funded_on` is what the evidence says and may be years old — that is how an
 * opening balance is recorded. The journal is dated the business date,
 * always. A test that let those two be the same date would not notice if the
 * posting function started trusting the evidence date, which is the one thing
 * that would let somebody post into a closed period.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  asUser,
  asUserCommitted,
  createTestUser,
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

const describeDb = hasDatabase ? describe : describe.skip;
if (!hasDatabase) {
  describe('capital funding', () => {
    it.skip(`skipped - ${skipReason}`, () => undefined);
  });
}

interface Line {
  readonly code: string;
  readonly debit: string;
  readonly credit: string;
}

describeDb('capital introduced into the business', () => {
  /** Records capital. Never verifies it. */
  let recorder: TestUser;
  /** Verifies it. Never reverses what they verified. */
  let verifier: TestUser;
  /** A Manager: may record and read, may not verify or reverse. */
  let manager: TestUser;
  /** A front-office account: holds none of the four capabilities. */
  let clerk: TestUser;

  let branch: string;
  let bankAccountId: string;
  let tillAccountId: string;
  let equityAccountId: string;
  let borrowingAccountId: string;
  let savingsAccountId: string;

  let seq = 0;
  const ref = (stem: string): string =>
    `${stem}-${String((process.pid % 100) * 1000 + ++seq).padStart(6, '0')}`;

  /** The ledger lines of one entry, in order. */
  async function linesOf(entryId: string): Promise<readonly Line[]> {
    return query<Line>(
      `select a.code, jl.debit::text as debit, jl.credit::text as credit
         from public.journal_lines jl
         join public.ledger_accounts a on a.id = jl.account_id
        where jl.entry_id = $1 order by jl.line_number`,
      [entryId],
    );
  }

  async function balanceOf(accountId: string): Promise<number> {
    const row = await queryOne<{ balance: string }>(
      `select coalesce(balance, 0)::text as balance
         from public.ledger_account_balances where account_id = $1`,
      [accountId],
    );
    return Number(row.balance);
  }

  /** Record a funding as the recorder, returning its id. */
  async function record(opts: {
    readonly kind: 'equity' | 'borrowing';
    readonly amount: number;
    readonly destination?: string;
    readonly capital?: string;
    readonly fundedOn?: string;
    readonly rateBps?: number | null;
    readonly dueOn?: string | null;
    readonly actor?: TestUser;
  }): Promise<string> {
    const result = await asUserCommitted(opts.actor ?? recorder, [
      {
        sql: `select public.record_capital_funding(
                $1, $2::bigint, $3, $4, $5, $6::date, 'bank_transfer', $7,
                gen_random_uuid(), $8, $9::date)::text as id`,
        params: [
          opts.kind,
          opts.amount,
          opts.destination ?? bankAccountId,
          opts.capital ?? (opts.kind === 'equity' ? equityAccountId : borrowingAccountId),
          'Jane Trevor',
          opts.fundedOn ?? '2026-01-04',
          ref('EFT'),
          opts.rateBps ?? null,
          opts.dueOn ?? null,
        ],
      },
    ]);
    expect(result.ok, result.message).toBe(true);
    return String(result.rows[0]?.id);
  }

  beforeAll(async () => {
    recorder = await createTestUser('owner_admin');
    verifier = await createTestUser('owner_admin');
    manager = await createTestUser('manager');
    clerk = await createTestUser('secretary_treasurer');

    const b = await queryOne<{ id: string }>(
      `select id::text as id from public.branches order by branch_code limit 1`,
    );
    branch = b.id;

    await query(`update public.profiles set branch_id = $1 where id = any($2::uuid[])`, [
      branch,
      [recorder.profileId, verifier.profileId, manager.profileId, clerk.profileId],
    ]);

    const account = async (code: string): Promise<string> => {
      const row = await queryOne<{ id: string }>(
        `select id::text as id from public.ledger_accounts where code = $1`,
        [code],
      );
      return row.id;
    };

    const bank = await queryOne<{ id: string }>(
      `select id::text as id from public.ledger_accounts
        where cash_kind = 'bank' and branch_id = $1 limit 1`,
      [branch],
    );
    bankAccountId = bank.id;

    const till = await queryOne<{ id: string }>(
      `select id::text as id from public.ledger_accounts
        where cash_kind = 'cash_at_hand' and branch_id = $1 limit 1`,
      [branch],
    );
    tillAccountId = till.id;

    equityAccountId = await account('3000');
    borrowingAccountId = await account('2320');
    savingsAccountId = await account('2100');
  });

  afterAll(async () => {
    // Deliberately no `deleteTestUsers()`. This suite posts journals, and a
    // journal entry names the profile that made it with ON DELETE RESTRICT —
    // deleting the officers would mean deleting the entries they posted,
    // which is the one thing a financial system must not offer. Every agency
    // suite that posts money ends the same way: the project has a database of
    // its own and is thrown away with it.
    await closePool();
  });

  // =========================================================================
  // The chart has somewhere to put a borrowing
  // =========================================================================

  describe('the chart of accounts', () => {
    it('carries a 2300 series for money the business itself borrowed', async () => {
      const rows = await query<{
        code: string;
        account_type: string;
        is_postable: boolean;
      }>(
        `select code, account_type, is_postable from public.ledger_accounts
          where code like '23%' order by code`,
      );
      expect(rows.map((r) => r.code)).toEqual(['2300', '2310', '2320', '2330']);
      for (const row of rows) expect(row.account_type).toBe('liability');
      // 2300 is a heading; its three children are what entries land on.
      expect(rows.find((r) => r.code === '2300')?.is_postable).toBe(false);
      expect(rows.filter((r) => r.is_postable)).toHaveLength(3);
    });

    it('parents them under 2000 Liabilities, beside savings and agency payables', async () => {
      const row = await queryOne<{ parent: string }>(
        `select p.code as parent from public.ledger_accounts a
           join public.ledger_accounts p on p.id = a.parent_id
          where a.code = '2300'`,
      );
      expect(row.parent).toBe('2000');
    });
  });

  // =========================================================================
  // Recording
  // =========================================================================

  describe('recording', () => {
    it('is refused to a front-office account', async () => {
      const attempt = await asUser(
        clerk,
        `select public.record_capital_funding('equity', 1000000::bigint, $1, $2,
           'Someone', public.business_date(), 'cash_deposit', 'X-1', gen_random_uuid())`,
        [bankAccountId, equityAccountId],
      );
      expect(attempt.ok).toBe(false);
      expect(attempt.code).toBe('42501');
    });

    it('posts nothing: the balance sheet does not move', async () => {
      const before = await balanceOf(bankAccountId);
      const id = await record({ kind: 'equity', amount: 50_000_000 });

      const row = await queryOne<{ status: string; journal: string | null }>(
        `select status, journal_entry_id::text as journal
           from public.capital_fundings where id = $1`,
        [id],
      );
      expect(row.status).toBe('submitted');
      expect(row.journal).toBeNull();
      expect(await balanceOf(bankAccountId)).toBe(before);
    });

    it('numbers the document from the counter, as CF', async () => {
      const id = await record({ kind: 'equity', amount: 1_000_000 });
      const row = await queryOne<{ funding_number: string }>(
        `select funding_number from public.capital_fundings where id = $1`,
        [id],
      );
      expect(row.funding_number).toMatch(/^CF\d{2}\d{5}$/);
    });

    it('refuses an equity contribution that carries repayment terms', async () => {
      const attempt = await asUser(
        recorder,
        `select public.record_capital_funding('equity', 1000000::bigint, $1, $2,
           'Someone', public.business_date(), 'bank_transfer', 'X-2', gen_random_uuid(), 1200, '2027-01-01'::date)`,
        [bankAccountId, equityAccountId],
      );
      expect(attempt.ok).toBe(false);
      expect(attempt.message).toMatch(/not repayable and carries no interest/i);
    });

    it('refuses a borrowing credited to equity, and to member savings', async () => {
      for (const [account, label] of [
        [equityAccountId, 'equity'],
        [savingsAccountId, 'member savings'],
      ] as const) {
        const attempt = await asUser(
          recorder,
          `select public.record_capital_funding('borrowing', 1000000::bigint, $1, $2,
             'A Lender', public.business_date(), 'bank_transfer', 'X-3', gen_random_uuid())`,
          [bankAccountId, account],
        );
        expect(attempt.ok, `a borrowing must not credit ${label}`).toBe(false);
        expect(attempt.message).toMatch(/2300-series borrowing/i);
      }
    });

    it('refuses an equity contribution credited to a liability', async () => {
      const attempt = await asUser(
        recorder,
        `select public.record_capital_funding('equity', 1000000::bigint, $1, $2,
           'Someone', public.business_date(), 'bank_transfer', 'X-4', gen_random_uuid())`,
        [bankAccountId, borrowingAccountId],
      );
      expect(attempt.ok).toBe(false);
      expect(attempt.message).toMatch(/credits the 3000 series/i);
    });

    it('refuses money landing anywhere but a cash or bank account', async () => {
      // Cash in Transit, not a receivable: it is branch-held, so the
      // destination passes the branch check and the *kind* is what refuses
      // it. A receivable has no branch at all and would be turned away one
      // step earlier, which would prove the wrong thing.
      const transit = await queryOne<{ id: string }>(
        `select id::text as id from public.ledger_accounts
          where cash_kind = 'in_transit' and branch_id = $1 limit 1`,
        [branch],
      );
      const attempt = await asUser(
        recorder,
        `select public.record_capital_funding('equity', 1000000::bigint, $1, $2,
           'Someone', public.business_date(), 'bank_transfer', 'X-5', gen_random_uuid())`,
        [transit.id, equityAccountId],
      );
      expect(attempt.ok).toBe(false);
      expect(attempt.message).toMatch(/must land in a cash or bank account/i);
    });

    it('refuses evidence dated in the future', async () => {
      const attempt = await asUser(
        recorder,
        `select public.record_capital_funding('equity', 1000000::bigint, $1, $2,
           'Someone', public.business_date() + 1, 'bank_transfer', 'X-6', gen_random_uuid())`,
        [bankAccountId, equityAccountId],
      );
      expect(attempt.ok).toBe(false);
      expect(attempt.message).toMatch(/in the future/i);
    });

    it('requires somebody to have provided it, and a reference to the evidence', async () => {
      const noFunder = await asUser(
        recorder,
        `select public.record_capital_funding('equity', 1000000::bigint, $1, $2,
           '  ', public.business_date(), 'bank_transfer', 'X-7', gen_random_uuid())`,
        [bankAccountId, equityAccountId],
      );
      expect(noFunder.ok).toBe(false);
      expect(noFunder.message).toMatch(/who provided this money/i);

      const noEvidence = await asUser(
        recorder,
        `select public.record_capital_funding('equity', 1000000::bigint, $1, $2,
           'Someone', public.business_date(), 'bank_transfer', '  ', gen_random_uuid())`,
        [bankAccountId, equityAccountId],
      );
      expect(noEvidence.ok).toBe(false);
      expect(noEvidence.message).toMatch(/reference of the evidence/i);
    });

    it('is idempotent on the receipt key', async () => {
      const key = await queryOne<{ k: string }>(`select gen_random_uuid()::text as k`);
      const once = await asUserCommitted(recorder, [
        {
          sql: `select public.record_capital_funding('equity', 7000000::bigint, $1, $2,
                  'Twice', public.business_date(), 'bank_transfer', $3, $4::uuid)::text as id`,
          params: [bankAccountId, equityAccountId, ref('IDEM'), key.k],
        },
      ]);
      const twice = await asUserCommitted(recorder, [
        {
          sql: `select public.record_capital_funding('equity', 7000000::bigint, $1, $2,
                  'Twice', public.business_date(), 'bank_transfer', $3, $4::uuid)::text as id`,
          params: [bankAccountId, equityAccountId, ref('IDEM'), key.k],
        },
      ]);
      expect(twice.rows[0]?.id).toBe(once.rows[0]?.id);

      const count = await queryOne<{ count: string }>(
        `select count(*)::text as count from public.capital_fundings
          where idempotency_key = $1::uuid`,
        [key.k],
      );
      expect(count.count).toBe('1');
    });

    it('is write-once in what it claims: the figures cannot be edited', async () => {
      const id = await record({ kind: 'equity', amount: 3_000_000 });
      const attempt = await query(
        `update public.capital_fundings set amount = 9000000 where id = $1`,
        [id],
      ).then(
        () => 'allowed',
        (error: Error) => error.message,
      );
      expect(attempt).not.toBe('allowed');
      expect(attempt).toMatch(/is the thing being verified/i);
    });

    it('cannot be deleted', async () => {
      const id = await record({ kind: 'equity', amount: 2_000_000 });
      const attempt = await query(`delete from public.capital_fundings where id = $1`, [
        id,
      ]).then(
        () => 'allowed',
        (error: Error) => error.message,
      );
      expect(attempt).not.toBe('allowed');
    });

    it('is open to a Manager, who may read the register but not verify', async () => {
      const id = await record({ kind: 'equity', amount: 4_000_000, actor: manager });
      expect(id).toBeTruthy();

      const attempt = await asUser(manager, `select public.verify_capital_funding($1)`, [
        id,
      ]);
      expect(attempt.ok).toBe(false);
      expect(attempt.code).toBe('42501');
    });
  });

  // =========================================================================
  // Verification is what posts
  // =========================================================================

  describe('verification', () => {
    it('refuses the officer who recorded it, with SD001', async () => {
      const id = await record({ kind: 'equity', amount: 5_000_000 });
      const attempt = await asUser(recorder, `select public.verify_capital_funding($1)`, [
        id,
      ]);
      expect(attempt.ok).toBe(false);
      expect(attempt.code).toBe('SD001');
      expect(attempt.message).toMatch(/cannot verify it/i);
    });

    it('posts an equity contribution as a debit to the bank and a credit to 3000', async () => {
      const before = await balanceOf(bankAccountId);
      const beforeEquity = await balanceOf(equityAccountId);
      const id = await record({ kind: 'equity', amount: 50_000_000 });

      const posted = await asUserCommitted(verifier, [
        {
          sql: `select public.verify_capital_funding($1, 'Checked against the statement')::text as entry`,
          params: [id],
        },
      ]);
      expect(posted.ok, posted.message).toBe(true);
      const entry = String(posted.rows[0]?.entry);

      const lines = await linesOf(entry);
      expect(lines).toHaveLength(2);
      expect(lines[0]?.debit).toBe('50000000');
      expect(lines[1]?.code).toBe('3000');
      expect(lines[1]?.credit).toBe('50000000');

      expect(await balanceOf(bankAccountId)).toBe(before + 50_000_000);
      expect(await balanceOf(equityAccountId)).toBe(beforeEquity + 50_000_000);
    });

    it('posts a borrowing as a debit to the bank and a credit to 2320', async () => {
      const beforeBorrowings = await balanceOf(borrowingAccountId);
      const beforeEquity = await balanceOf(equityAccountId);

      const id = await record({
        kind: 'borrowing',
        amount: 20_000_000,
        rateBps: 1800,
        dueOn: '2027-02-01',
      });
      const posted = await asUserCommitted(verifier, [
        {
          sql: `select public.verify_capital_funding($1, 'Checked against the facility letter')::text as entry`,
          params: [id],
        },
      ]);
      expect(posted.ok, posted.message).toBe(true);

      const lines = await linesOf(String(posted.rows[0]?.entry));
      expect(lines[1]?.code).toBe('2320');
      expect(lines[1]?.credit).toBe('20000000');

      expect(await balanceOf(borrowingAccountId)).toBe(beforeBorrowings + 20_000_000);
      // The distinction the whole table exists to make: borrowing does not
      // raise the owner's capital.
      expect(await balanceOf(equityAccountId)).toBe(beforeEquity);
    });

    it('dates the journal today, whatever the evidence says', async () => {
      const id = await record({
        kind: 'equity',
        amount: 1_500_000,
        fundedOn: '2024-03-15',
      });
      const posted = await asUserCommitted(verifier, [
        {
          sql: `select public.verify_capital_funding($1)::text as entry`,
          params: [id],
        },
      ]);
      const row = await queryOne<{
        entry_date: string;
        funded_on: string;
        business: string;
      }>(
        `select je.entry_date::text as entry_date, f.funded_on::text as funded_on,
                public.business_date()::text as business
           from public.journal_entries je
           join public.capital_fundings f on f.journal_entry_id = je.id
          where je.id = $1`,
        [String(posted.rows[0]?.entry)],
      );
      expect(row.funded_on).toBe('2024-03-15');
      expect(row.entry_date).toBe(row.business);
      expect(row.entry_date).not.toBe(row.funded_on);
    });

    it('is idempotent: a second verification returns the same journal', async () => {
      const id = await record({ kind: 'equity', amount: 6_000_000 });
      const first = await asUserCommitted(verifier, [
        { sql: `select public.verify_capital_funding($1)::text as entry`, params: [id] },
      ]);
      const second = await asUserCommitted(verifier, [
        { sql: `select public.verify_capital_funding($1)::text as entry`, params: [id] },
      ]);
      expect(second.rows[0]?.entry).toBe(first.rows[0]?.entry);

      const count = await queryOne<{ count: string }>(
        `select count(*)::text as count from public.journal_entries
          where source_type = 'capital_funding' and source_id = $1`,
        [id],
      );
      expect(count.count).toBe('1');
    });

    it('records who verified it and when, and that cannot be edited afterwards', async () => {
      const id = await record({ kind: 'equity', amount: 1_200_000 });
      await asUserCommitted(verifier, [
        { sql: `select public.verify_capital_funding($1, 'checked')`, params: [id] },
      ]);

      const row = await queryOne<{ verified_by: string; label: string }>(
        `select verified_by::text as verified_by, verified_by_label as label
           from public.capital_fundings where id = $1`,
        [id],
      );
      expect(row.verified_by).toBe(verifier.profileId);
      expect(row.label).not.toBe('');

      const attempt = await query(
        `update public.capital_fundings set verified_by = $2 where id = $1`,
        [id, recorder.profileId],
      ).then(
        () => 'allowed',
        (error: Error) => error.message,
      );
      expect(attempt).not.toBe('allowed');
      expect(attempt).toMatch(/once recorded, cannot be edited/i);
    });
  });

  // =========================================================================
  // Rejection and reversal
  // =========================================================================

  describe('rejection', () => {
    it('refuses the recorder, needs a reason, posts nothing, and is terminal', async () => {
      const id = await record({ kind: 'equity', amount: 900_000 });

      const own = await asUser(
        recorder,
        `select public.reject_capital_funding($1, 'cheque bounced')`,
        [id],
      );
      expect(own.ok).toBe(false);
      expect(own.code).toBe('SD001');

      const silent = await asUser(
        verifier,
        `select public.reject_capital_funding($1, '')`,
        [id],
      );
      expect(silent.ok).toBe(false);
      expect(silent.message).toMatch(/why this capital funding is being rejected/i);

      const done = await asUserCommitted(verifier, [
        {
          sql: `select public.reject_capital_funding($1, 'The cheque was returned unpaid.')`,
          params: [id],
        },
      ]);
      expect(done.ok, done.message).toBe(true);

      const row = await queryOne<{ status: string; journal: string | null }>(
        `select status, journal_entry_id::text as journal
           from public.capital_fundings where id = $1`,
        [id],
      );
      expect(row.status).toBe('rejected');
      expect(row.journal).toBeNull();

      const revive = await asUser(verifier, `select public.verify_capital_funding($1)`, [
        id,
      ]);
      expect(revive.ok).toBe(false);
      expect(revive.message).toMatch(/cannot be verified/i);
    });
  });

  describe('reversal', () => {
    it('refuses the officer who verified it', async () => {
      const id = await record({ kind: 'equity', amount: 2_500_000 });
      await asUserCommitted(verifier, [
        { sql: `select public.verify_capital_funding($1)`, params: [id] },
      ]);

      const attempt = await asUser(
        verifier,
        `select public.reverse_capital_funding($1, 'recorded twice in error')`,
        [id],
      );
      expect(attempt.ok).toBe(false);
      expect(attempt.code).toBe('SD001');
    });

    it('posts the contra, and the account returns to where it was', async () => {
      const before = await balanceOf(bankAccountId);
      const beforeEquity = await balanceOf(equityAccountId);

      const id = await record({ kind: 'equity', amount: 4_400_000 });
      await asUserCommitted(verifier, [
        { sql: `select public.verify_capital_funding($1)`, params: [id] },
      ]);
      expect(await balanceOf(bankAccountId)).toBe(before + 4_400_000);

      const reversed = await asUserCommitted(recorder, [
        {
          sql: `select public.reverse_capital_funding($1, 'EFT was a duplicate.')::text as entry`,
          params: [id],
        },
      ]);
      expect(reversed.ok, reversed.message).toBe(true);

      const lines = await linesOf(String(reversed.rows[0]?.entry));
      expect(lines[0]?.code).toBe('3000');
      expect(lines[0]?.debit).toBe('4400000');
      expect(lines[1]?.credit).toBe('4400000');

      expect(await balanceOf(bankAccountId)).toBe(before);
      expect(await balanceOf(equityAccountId)).toBe(beforeEquity);

      const row = await queryOne<{ status: string }>(
        `select status from public.capital_fundings where id = $1`,
        [id],
      );
      expect(row.status).toBe('reversed');
    });

    it('refuses when the money has already been spent, rather than going negative', async () => {
      // Into the till, which starts empty in this suite, so the whole of this
      // contribution can be moved out again and nothing else interferes.
      const id = await record({
        kind: 'equity',
        amount: 5_000_000,
        destination: tillAccountId,
      });
      await asUserCommitted(verifier, [
        { sql: `select public.verify_capital_funding($1)`, params: [id] },
      ]);

      // Lend it out, as a disbursement would.
      await query(
        `select public.post_journal($1, public.business_date(), 'Lent out', 'adjustment',
           null, null, null,
           jsonb_build_array(
             jsonb_build_object('account_id', public.ledger_account_by_code('1200'),
               'debit', 5000000, 'credit', 0),
             jsonb_build_object('account_id', $2::uuid, 'debit', 0, 'credit', 5000000)),
           now(), $3, 'capital fixture')`,
        [branch, tillAccountId, recorder.profileId],
      );

      const attempt = await asUser(
        recorder,
        `select public.reverse_capital_funding($1, 'tried after lending it out')`,
        [id],
      );
      expect(attempt.ok).toBe(false);
      expect(attempt.message).toMatch(/less than the 5000000 being taken out/i);
    });
  });

  // =========================================================================
  // The register, and the book
  // =========================================================================

  describe('the register and the ledger', () => {
    it('reports both ledger accounts, the evidence and the whole trail', async () => {
      const id = await record({ kind: 'borrowing', amount: 8_000_000, rateBps: 1500 });
      await asUserCommitted(verifier, [
        { sql: `select public.verify_capital_funding($1, 'checked')`, params: [id] },
      ]);

      const row = await queryOne<{
        funding_kind: string;
        capital_account_code: string;
        destination_account_code: string;
        status: string;
        interest_rate_bps: number;
        journal_entry_number: string;
        verified_by_label: string;
      }>(
        `select funding_kind, capital_account_code, destination_account_code, status,
                interest_rate_bps, journal_entry_number, verified_by_label
           from public.capital_funding_register where funding_id = $1`,
        [id],
      );
      expect(row.funding_kind).toBe('borrowing');
      expect(row.capital_account_code).toBe('2320');
      expect(row.destination_account_code).not.toBe('2320');
      expect(row.status).toBe('verified');
      expect(row.interest_rate_bps).toBe(1500);
      expect(row.journal_entry_number).toMatch(/^JV/);
      expect(row.verified_by_label).not.toBe('');
    });

    it('leaves every capital entry balanced, and the whole book with it', async () => {
      const unbalanced = await query<{ entry_number: string }>(
        `select je.entry_number
           from public.journal_entries je
           join public.journal_lines jl on jl.entry_id = je.id
          where je.source_type in ('capital_funding', 'capital_funding_reversal')
          group by je.id, je.entry_number
         having sum(jl.debit) <> sum(jl.credit)`,
      );
      expect(unbalanced).toEqual([]);

      const book = await queryOne<{ difference: string }>(
        `select (sum(debit) - sum(credit))::text as difference from public.journal_lines`,
      );
      expect(book.difference).toBe('0');
    });

    it('names its entries so a reader knows which half of the sheet moved', async () => {
      const rows = await query<{ description: string; source_type: string }>(
        `select description, source_type from public.journal_entries
          where source_type = 'capital_funding' order by entry_number`,
      );
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) {
        expect(row.description).toMatch(/^(Capital contributed by|Borrowing from) /);
      }
    });

    // =======================================================================
    // Phase 5 — the register carries each officer's identity, not just a name
    //
    // The defect this closes was not in the database. The separation of
    // duties worked: the officer who recorded an entry could not verify it
    // and the officer who verified one could not reverse it, as CHECK
    // constraints and as function raises. The *screen* could not tell whose
    // entry a row was, because the register view carried labels and no ids,
    // so it offered every officer every control and the database refused
    // them one by one.
    //
    // In a business with one Owner that made reversal unreachable: the only
    // holder of `capital:reverse` had verified every posted entry, so every
    // "Reverse" button on the screen was certain to fail. The client's
    // requirement 8 forbids exactly that.
    //
    // The remedy is these four columns, and these tests are what hold them
    // in place — including that adding them widened nobody's access.
    // =======================================================================
    it('carries the recorder and the verifier by profile id, not only by name', async () => {
      const id = await record({ kind: 'equity', amount: 4_000_000 });

      const submitted = await queryOne<{
        recorded_by: string;
        recorded_by_label: string;
        verified_by: string | null;
      }>(
        `select recorded_by::text, recorded_by_label, verified_by::text
           from public.capital_funding_register where funding_id = $1`,
        [id],
      );
      // The id is the recorder's own, so a screen can compare it against the
      // signed-in person instead of comparing names.
      expect(submitted.recorded_by).toBe(recorder.profileId);
      expect(submitted.recorded_by_label).not.toBe('');
      expect(submitted.verified_by).toBeNull();

      await asUserCommitted(verifier, [
        { sql: `select public.verify_capital_funding($1, 'checked')`, params: [id] },
      ]);

      const verified = await queryOne<{
        recorded_by: string;
        verified_by: string;
        rejected_by: string | null;
        reversed_by: string | null;
      }>(
        `select recorded_by::text, verified_by::text,
                rejected_by::text, reversed_by::text
           from public.capital_funding_register where funding_id = $1`,
        [id],
      );
      expect(verified.verified_by).toBe(verifier.profileId);
      // Which is the whole point: the two are different people, and the
      // register now says so in a form a comparison can use.
      expect(verified.verified_by).not.toBe(verified.recorded_by);
      expect(verified.rejected_by).toBeNull();
      expect(verified.reversed_by).toBeNull();
    });

    it('still shows a reader only the rows their own policy allows', async () => {
      // The view is `security_invoker`, so the four new columns are governed
      // by the reader's RLS on `capital_fundings` exactly as the rest of the
      // row is. A clerk holding no `capital:view` sees nothing — which is
      // what makes adding the ids a convenience for the screen rather than a
      // disclosure.
      const options = await queryOne<{ reloptions: string }>(
        `select array_to_string(reloptions, ',') as reloptions
           from pg_class where relname = 'capital_funding_register'`,
      );
      expect(options.reloptions).toContain('security_invoker=true');

      const seen = await asUser(
        clerk,
        `select count(*)::text as total from public.capital_funding_register`,
      );
      expect(seen.ok).toBe(true);
      expect(seen.rows[0]?.total).toBe('0');
    });
  });

  // =========================================================================
  // Phase 5, Decision A — cash contributions and internal capital vouchers
  //
  // The defect: `evidence_reference` is `not null` with a CHECK requiring it
  // non-blank, and `record_capital_funding()` refused a blank one naming "the
  // bank slip, the transfer, the cheque". An owner who put cash on the table
  // had none of those, so the only way to open the books was to invent a bank
  // reference — a worse record than none, because the next reader believes
  // there is a document to check it against.
  //
  // What these tests hold the fix to: the voucher route is *stricter* than
  // the external kinds, not looser, and the external kinds are untouched.
  // =========================================================================
  describe('an internal capital voucher', () => {
    /** Record cash in person. `reference: null` asks POLYTOS to issue one. */
    async function recordVoucher(opts: {
      readonly amount?: number;
      readonly destination?: string;
      readonly reference?: string | null;
      readonly description?: string | null;
      readonly actor?: TestUser;
      readonly kind?: 'equity' | 'borrowing';
    }) {
      return asUserCommitted(opts.actor ?? recorder, [
        {
          sql: `select public.record_capital_funding(
                  $1, $2::bigint, $3, $4, $5, $6::date, 'internal_voucher', $7,
                  gen_random_uuid(), null, null, $8)::text as id`,
          params: [
            opts.kind ?? 'equity',
            opts.amount ?? 5_000_000,
            opts.destination ?? tillAccountId,
            opts.kind === 'borrowing' ? borrowingAccountId : equityAccountId,
            'Jane Trevor',
            '2026-01-04',
            opts.reference ?? null,
            opts.description === undefined
              ? 'Cash counted at the Head Office counter and witnessed by the Secretary.'
              : opts.description,
          ],
        },
      ]);
    }

    it('is accepted with no external reference, and is issued a voucher number', async () => {
      const result = await recordVoucher({});
      expect(result.ok, result.message).toBe(true);

      const row = await queryOne<{
        evidence_kind: string;
        evidence_reference: string;
        status: string;
      }>(
        `select evidence_kind, evidence_reference, status
           from public.capital_fundings where id = $1`,
        [String(result.rows[0]?.id)],
      );

      expect(row.evidence_kind).toBe('internal_voucher');
      // Issued by the house counter, and plainly internal: nobody can mistake
      // CV2600001 for a bank reference, which is the point.
      expect(row.evidence_reference).toMatch(/^CV\d{2}\d{5,}$/);
      // And it is still a document, not a posting.
      expect(row.status).toBe('submitted');
    });

    it('keeps a voucher number typed from a paper book', async () => {
      const mine = ref('BOOK');
      const result = await recordVoucher({ reference: mine });
      expect(result.ok, result.message).toBe(true);

      const row = await queryOne<{ evidence_reference: string }>(
        `select evidence_reference from public.capital_fundings where id = $1`,
        [String(result.rows[0]?.id)],
      );
      expect(row.evidence_reference).toBe(mine);
    });

    it('refuses a voucher number that has already been used', async () => {
      const mine = ref('BOOK');
      expect((await recordVoucher({ reference: mine })).ok).toBe(true);

      const second = await recordVoucher({ reference: mine });
      expect(second.ok).toBe(false);
      // Names the contribution that holds it, so the operator can go and look
      // rather than guess.
      expect(second.message).toMatch(/has already been used, by capital funding CF/);
    });

    it('refuses a voucher that does not say how the cash was received', async () => {
      const result = await recordVoucher({ description: null });
      expect(result.ok).toBe(false);
      expect(result.message).toMatch(/only evidence this contribution will ever have/);
    });

    it('refuses to bank voucher money, because a bank has its own record', async () => {
      // The control that keeps Decision A scoped to cash. Without it the
      // voucher route would be a way of recording a bank credit with no bank
      // reference, which is the thing the decision's stated limit forbids.
      const result = await recordVoucher({ destination: bankAccountId });
      expect(result.ok).toBe(false);
      expect(result.message).toMatch(/must land in a cash account/);
    });

    it('issues one voucher however many times the same submission is retried', async () => {
      const key = await queryOne<{ key: string }>(
        `select gen_random_uuid()::text as key`,
      );

      const submit = async () =>
        asUserCommitted(recorder, [
          {
            sql: `select public.record_capital_funding(
                    'equity', 2500000::bigint, $1, $2, 'Jane Trevor', '2026-01-04'::date,
                    'internal_voucher', null, $3::uuid, null, null,
                    'Cash counted twice because the operator pressed twice.')::text as id`,
            params: [tillAccountId, equityAccountId, key.key],
          },
        ]);

      const before = await queryOne<{ last_value: string | null }>(
        `select max(last_value)::text as last_value from public.reference_sequences
          where scope = 'capital_voucher'`,
      );

      const first = await submit();
      const second = await submit();

      expect(first.ok, first.message).toBe(true);
      expect(second.ok, second.message).toBe(true);
      // The same funding came back, so there is one contribution...
      expect(String(second.rows[0]?.id)).toBe(String(first.rows[0]?.id));

      const after = await queryOne<{ last_value: string | null }>(
        `select max(last_value)::text as last_value from public.reference_sequences
          where scope = 'capital_voucher'`,
      );
      // ...and exactly one voucher number was drawn for it. The replay return
      // comes before the counter is touched.
      expect(Number(after.last_value) - Number(before.last_value ?? 0)).toBe(1);

      const rows = await query(
        `select 1 from public.capital_fundings where idempotency_key = $1`,
        [key.key],
      );
      expect(rows).toHaveLength(1);
    });

    it('posts a voucher to the till and to equity, and nowhere else', async () => {
      const amount = 7_500_000;
      const recorded = await recordVoucher({ amount });
      expect(recorded.ok, recorded.message).toBe(true);
      const id = String(recorded.rows[0]?.id);

      const tillBefore = await balanceOf(tillAccountId);
      const equityBefore = await balanceOf(equityAccountId);

      const verified = await asUserCommitted(verifier, [
        {
          sql: `select public.verify_capital_funding($1, 'Counted against the voucher.')::text as entry`,
          params: [id],
        },
      ]);
      expect(verified.ok, verified.message).toBe(true);

      const lines = await linesOf(String(verified.rows[0]?.entry));
      expect(lines).toHaveLength(2);

      const debit = lines.find((line) => Number(line.debit) > 0);
      const credit = lines.find((line) => Number(line.credit) > 0);
      // Cash at hand rises; equity rises. Never a 4000-series revenue
      // account: capital is not income, and a book that treated it as income
      // would overstate the year's profit by the whole contribution.
      expect(debit?.code).toMatch(/^1010/);
      expect(credit?.code).toMatch(/^3/);
      expect(Number(debit?.debit)).toBe(amount);
      expect(Number(credit?.credit)).toBe(amount);

      expect(await balanceOf(tillAccountId)).toBe(tillBefore + amount);
      expect(Math.abs((await balanceOf(equityAccountId)) - equityBefore)).toBe(amount);
    });

    it('cannot be verified by the officer who recorded it', async () => {
      // The maker-checker rule is not relaxed for a voucher. If anything it
      // matters more here, because the voucher is the business's own document.
      const recorded = await recordVoucher({});
      expect(recorded.ok).toBe(true);

      const own = await asUser(
        recorder,
        `select public.verify_capital_funding($1, null)`,
        [String(recorded.rows[0]?.id)],
      );
      expect(own.ok).toBe(false);
      expect(own.message).toMatch(/you cannot verify it/i);
    });

    it('is refused to a Manager for verification, and to front office entirely', async () => {
      const recorded = await recordVoucher({});
      expect(recorded.ok).toBe(true);
      const id = String(recorded.rows[0]?.id);

      const byManager = await asUser(
        manager,
        `select public.verify_capital_funding($1, null)`,
        [id],
      );
      expect(byManager.ok).toBe(false);
      expect(byManager.message).toMatch(/capital:verify/);

      const byClerk = await recordVoucher({ actor: clerk });
      expect(byClerk.ok).toBe(false);
      expect(byClerk.message).toMatch(/capital:record/);
    });

    it('leaves a permanent audit record naming who issued the number', async () => {
      const recorded = await recordVoucher({});
      expect(recorded.ok).toBe(true);
      const id = String(recorded.rows[0]?.id);

      const event = await queryOne<{
        action: string;
        actor_label: string;
        metadata: Record<string, unknown>;
      }>(
        `select action, actor_label, metadata from public.audit_log
          where entity_type = 'capital_funding' and entity_id = $1
            and action = 'capital_funding.recorded'`,
        [id],
      );
      expect(event.action).toBe('capital_funding.recorded');
      expect(event.actor_label).not.toBe('');
      expect(event.metadata.evidence_kind).toBe('internal_voucher');
      // Whether POLYTOS issued the number or the operator brought one from a
      // paper book is itself an audit fact, and an auditor asking "who chose
      // this reference" has to be able to answer it.
      expect(event.metadata.voucher_issued_by_system).toBe(true);
      expect(String(event.metadata.evidence_reference)).toMatch(/^CV/);

      // And the row cannot be deleted, so the history is permanent.
      const deleted = await query(`select 1 from public.capital_fundings where id = $1`, [
        id,
      ]);
      expect(deleted).toHaveLength(1);
    });
  });

  describe('external evidence, which Decision A does not touch', () => {
    it.each(['bank_transfer', 'cash_deposit', 'cheque', 'mobile_money', 'other'])(
      'still refuses %s with no reference',
      async (evidenceKind) => {
        const result = await asUserCommitted(recorder, [
          {
            sql: `select public.record_capital_funding(
                    'equity', 1000000::bigint, $1, $2, 'Jane Trevor', '2026-01-04'::date,
                    $3, null, gen_random_uuid(), null, null,
                    'Described, which is not a substitute for the reference.')::text as id`,
            params: [bankAccountId, equityAccountId, evidenceKind],
          },
        ]);

        expect(result.ok).toBe(false);
        expect(result.message).toMatch(/Record the reference of the evidence/);
      },
    );

    it('tells the operator about the voucher route instead of leaving them stuck', async () => {
      // Without this sentence an operator who cannot supply a reference has
      // no way of learning what to do, and goes back to inventing one.
      const result = await asUserCommitted(recorder, [
        {
          sql: `select public.record_capital_funding(
                  'equity', 1000000::bigint, $1, $2, 'Jane Trevor', '2026-01-04'::date,
                  'bank_transfer', '   ', gen_random_uuid(), null, null, null)::text as id`,
          params: [bankAccountId, equityAccountId],
        },
      ]);

      expect(result.ok).toBe(false);
      expect(result.message).toMatch(/internal capital voucher instead/);
    });

    it('needs no description, as it never did', async () => {
      const result = await asUserCommitted(recorder, [
        {
          sql: `select public.record_capital_funding(
                  'equity', 1000000::bigint, $1, $2, 'Jane Trevor', '2026-01-04'::date,
                  'bank_transfer', $3, gen_random_uuid(), null, null, null)::text as id`,
          params: [bankAccountId, equityAccountId, ref('EFT')],
        },
      ]);
      expect(result.ok, result.message).toBe(true);
    });
  });

  // =========================================================================
  // Phase 5 — how many people could verify this, established rather than
  // inherited from whatever the test database happens to hold
  //
  // ## The defect in the test, not in the product
  //
  // `tests/e2e/specs/phase5-capital.write.spec.ts` scenario 15 counts the
  // other active holders of `capital:verify` and then branches: it asserts
  // the dead-end warning when the count is zero and asserts its absence when
  // it is not. That branch is correct — warning of a dead end that does not
  // exist would be a lie — but it means the situation actually exercised is
  // whichever one the environment produced. Run alone against the client's
  // seed it proves the one-verifier case and never the other; run inside the
  // full regression suite, where `forced-password-api.spec.ts` creates an
  // active `owner_admin` of its own, it proves the other and never the one.
  // Neither run proves both, and no run says which it proved.
  //
  // ## What this block does instead
  //
  // It builds the population it needs out of isolated fixtures, asserts the
  // premise it has just established, and then asks the question. Both
  // situations are covered in the same run, on any database:
  //
  //   * exactly one active capital verifier, and
  //   * more than one active capital verifier,
  //
  // and each asserts the outcome the staffing warrants. With a second officer
  // available, self-verification is refused with `SD001` — that is the
  // separation of duties the client's §8 requires, and it is unchanged. With
  // nobody else holding `capital:verify`, refusing meant the business could
  // never put its own opening capital on the books and could never correct a
  // posted entry, so the sole authorized officer completes the entry and the
  // row and the audit trail record that they did it alone.
  //
  // ## Why nothing is left altered
  //
  // Each case runs inside `inRollbackTransaction`, so the premise exists for
  // the length of one transaction and is rolled back: no profile's status,
  // no funding and no journal entry survives. The sole-verifier case has to
  // make the other verifiers inactive to be the sole-verifier case at all —
  // there is no other way to have one — and doing it inside a transaction
  // that is always rolled back is what keeps that from being a change to
  // anybody's identity. The seeded Owner is active again before the next
  // assertion runs, which is asserted below.
  //
  // The JWT subject is set without `set role authenticated`, for the reason
  // `asUserCommitted` sets out: the session resolves to a named profile, so
  // every capability check and every separation-of-duties raise inside the
  // functions applies, while RLS does not turn a fixture into a policy test.
  // The policies have their own tests; this one is about who may act.
  // =========================================================================

  describe('self-verification depends on whether anybody else could verify', () => {
    /**
     * The question the capital screen asks before the form is filled in.
     *
     * The same rule as `countOtherCapitalVerifiers()` in `lib/data/finance.ts`:
     * distinct *active* profiles holding a role that carries `capital:verify`,
     * excluding the viewer. Expressed here as one statement because this runs
     * against the database the function reads, and because the count is the
     * premise of each case rather than the thing under test.
     */
    const OTHER_VERIFIERS = `
      select count(distinct ur.profile_id)::int as others
        from public.user_roles ur
        join public.profiles p on p.id = ur.profile_id
        join public.role_permissions rp on rp.role_key = ur.role_key
       where rp.permission_key = 'capital:verify'
         and p.status = 'active'
         and p.id <> $1::uuid`;

    /** Every active profile that could verify capital, by id. */
    const ACTIVE_VERIFIERS = `
      select distinct ur.profile_id::text as id
        from public.user_roles ur
        join public.profiles p on p.id = ur.profile_id
        join public.role_permissions rp on rp.role_key = ur.role_key
       where rp.permission_key = 'capital:verify'
         and p.status = 'active'`;

    /** The same set, left as `uuid` so it can be compared with `profiles.id`. */
    const ACTIVE_VERIFIER_IDS = `
      select distinct ur.profile_id
        from public.user_roles ur
        join public.profiles p on p.id = ur.profile_id
        join public.role_permissions rp on rp.role_key = ur.role_key
       where rp.permission_key = 'capital:verify'
         and p.status = 'active'`;

    /** Record a funding on an open client, attributed to `actor`. */
    async function recordOn(
      client: { query: (sql: string, params?: readonly unknown[]) => Promise<unknown> },
      actor: TestUser,
      reference: string,
    ): Promise<string> {
      await client.query(`select set_config('request.jwt.claim.sub', $1, true)`, [
        actor.authUserId,
      ]);
      const result = (await client.query(
        `select public.record_capital_funding(
           'equity', 2500000::bigint, $1, $2, 'Nalubega Sarah Kiwanuka',
           '2026-01-04'::date, 'bank_transfer', $3, gen_random_uuid(),
           null, null)::text as id`,
        [bankAccountId, equityAccountId, reference],
      )) as { rows: { id: string }[] };
      return result.rows[0]!.id;
    }

    /** Attempt a verification as `actor`, returning the SQLSTATE or null. */
    async function verifyAs(
      client: { query: (sql: string, params?: readonly unknown[]) => Promise<unknown> },
      actor: TestUser,
      fundingId: string,
    ): Promise<{ code: string | null; message: string | null }> {
      await client.query(`select set_config('request.jwt.claim.sub', $1, true)`, [
        actor.authUserId,
      ]);
      // A raise inside a transaction aborts it, and both cases below go on
      // reading the database after the refusal they are about. The savepoint
      // is what lets a refusal be an observation rather than the end of the
      // transaction; without it the second assertion in each case would fail
      // for the wrong reason.
      await client.query('savepoint before_verify');
      try {
        await client.query(`select public.verify_capital_funding($1, 'checked')`, [
          fundingId,
        ]);
        await client.query('release savepoint before_verify');
        return { code: null, message: null };
      } catch (error) {
        await client.query('rollback to savepoint before_verify');
        const pg = error as { code?: string; message?: string };
        return { code: pg.code ?? null, message: pg.message ?? null };
      }
    }

    it('lets the sole active capital verifier check and post their own entry', async () => {
      // The client runs POLYTOS with one Owner. `capital:verify` is the
      // Owner's alone, so refusing self-verification here refused the only
      // route the business has to put its own opening capital on the books:
      // the entry sat awaiting a second officer who does not exist and the
      // ledger never carried the money the business was started with.
      //
      // The rule now asks whether anybody else *could* have checked it. This
      // case is the "nobody could" branch, and it asserts the whole way
      // through: the journal posts, the two sides balance, the destination
      // account's balance and its available-for-lending figure both move by
      // the amount, and the row and the audit trail record that the check was
      // completed by the sole authorized officer rather than by two people.
      const sole = await createTestUser('owner_admin');
      await query(`update public.profiles set branch_id = $1 where id = $2`, [
        branch,
        sole.profileId,
      ]);

      await inRollbackTransaction(async (client) => {
        // --- the premise, built ------------------------------------------
        // Everyone else who could verify becomes inactive, inside this
        // transaction only. `sole` keeps `owner_admin`, so the safeguard
        // that refuses a business with no active Owner is satisfied
        // throughout — if it were not, this statement would raise here
        // rather than produce a database the product disallows.
        await client.query(
          `update public.profiles set status = 'inactive'
            where id in (${ACTIVE_VERIFIER_IDS}) and id <> $1::uuid`,
          [sole.profileId],
        );

        // --- the premise, asserted ---------------------------------------
        const others = (await client.query(OTHER_VERIFIERS, [sole.profileId])) as {
          rows: { others: number }[];
        };
        expect(
          others.rows[0]!.others,
          'the point of this case is that there is nobody else, so the case is ' +
            'void unless the count is exactly zero',
        ).toBe(0);

        const all = (await client.query(ACTIVE_VERIFIERS)) as { rows: { id: string }[] };
        expect(
          all.rows.map((r) => r.id),
          'exactly one active capital verifier, and it is the fixture',
        ).toEqual([sole.profileId]);

        // The database agrees with the screen about who is alone.
        const alone = (await client.query(
          `select public.sole_authorized_officer($1, 'capital:verify') as sole`,
          [sole.profileId],
        )) as { rows: { sole: boolean }[] };
        expect(alone.rows[0]!.sole).toBe(true);

        // --- the balances before anything is posted ----------------------
        const AMOUNT = 2_500_000;
        const before = (await client.query(
          `select coalesce(public.ledger_account_balance($1), 0)::text as booked,
                  (select available::text from public.cash_account_availability
                    where account_id = $1) as available`,
          [bankAccountId],
        )) as { rows: { booked: string; available: string | null }[] };

        // --- the question ------------------------------------------------
        const fundingId = await recordOn(client, sole, ref('SOLE'));

        const attempt = await verifyAs(client, sole, fundingId);
        expect(
          attempt.code,
          `the only Owner must be able to post the business's own capital: ${
            attempt.message ?? ''
          }`,
        ).toBeNull();

        const after = (await client.query(
          `select status,
                  journal_entry_id::text as journal_entry_id,
                  verified_by::text     as verified_by,
                  recorded_by::text     as recorded_by,
                  sole_officer_checked
             from public.capital_fundings where id = $1`,
          [fundingId],
        )) as {
          rows: {
            status: string;
            journal_entry_id: string | null;
            verified_by: string;
            recorded_by: string;
            sole_officer_checked: boolean;
          }[];
        };
        expect(after.rows[0]!.status).toBe('verified');
        expect(after.rows[0]!.journal_entry_id).not.toBeNull();
        expect(after.rows[0]!.verified_by).toBe(sole.profileId);
        expect(after.rows[0]!.recorded_by).toBe(sole.profileId);
        // Not a two-officer approval, and the row does not pretend it was.
        expect(after.rows[0]!.sole_officer_checked).toBe(true);

        // --- the ledger ---------------------------------------------------
        const lines = (await client.query(
          `select a.code, jl.debit::text as debit, jl.credit::text as credit
             from public.journal_lines jl
             join public.ledger_accounts a on a.id = jl.account_id
            where jl.entry_id = $1 order by jl.line_number`,
          [after.rows[0]!.journal_entry_id],
        )) as { rows: { code: string; debit: string; credit: string }[] };
        expect(lines.rows).toHaveLength(2);
        expect(lines.rows[0]!.debit).toBe(String(AMOUNT));
        expect(lines.rows[1]!.credit).toBe(String(AMOUNT));
        expect(lines.rows[1]!.code).toBe('3000');

        // --- cash, bank and the money available to lend -------------------
        // `cash_account_availability` is what every outgoing path reads
        // before it pays anything out, so this is the assertion that posted
        // capital is genuinely lendable and not merely an equity credit.
        const now = (await client.query(
          `select coalesce(public.ledger_account_balance($1), 0)::text as booked,
                  (select available::text from public.cash_account_availability
                    where account_id = $1) as available`,
          [bankAccountId],
        )) as { rows: { booked: string; available: string | null }[] };
        expect(Number(now.rows[0]!.booked) - Number(before.rows[0]!.booked)).toBe(AMOUNT);
        expect(
          Number(now.rows[0]!.available) - Number(before.rows[0]!.available ?? 0),
          'posted capital raises the funds available for lending',
        ).toBe(AMOUNT);

        // And the whole book still balances.
        const tb = (await client.query(
          `select coalesce(sum(jl.debit), 0)::text as debits,
                  coalesce(sum(jl.credit), 0)::text as credits
             from public.journal_lines jl`,
        )) as { rows: { debits: string; credits: string }[] };
        expect(tb.rows[0]!.debits).toBe(tb.rows[0]!.credits);

        // --- the audit trail ----------------------------------------------
        const audit = (await client.query(
          `select action, metadata
             from public.audit_log
            where entity_type = 'capital_funding' and entity_id = $1
            order by occurred_at`,
          [fundingId],
        )) as { rows: { action: string; metadata: Record<string, unknown> }[] };
        expect(audit.rows.map((r) => r.action)).toEqual([
          'capital_funding.recorded',
          'capital_funding.verified',
        ]);
        expect(audit.rows[1]!.metadata.sole_officer_checked).toBe(true);

        // --- and the correction route is open too -------------------------
        // `capital:reverse` is the Owner's alone and a posted entry is
        // always verified by a holder of `capital:verify`, so before this
        // change every posted capital entry in a one-Owner business was
        // irreversible whatever the staffing elsewhere.
        await client.query(`select set_config('request.jwt.claim.sub', $1, true)`, [
          sole.authUserId,
        ]);
        await client.query('savepoint before_reverse');
        let reverseCode: string | null = null;
        try {
          await client.query(
            `select public.reverse_capital_funding($1, 'recorded against the wrong slip')`,
            [fundingId],
          );
          await client.query('release savepoint before_reverse');
        } catch (error) {
          await client.query('rollback to savepoint before_reverse');
          reverseCode = (error as { code?: string }).code ?? null;
        }
        expect(reverseCode, 'the only Owner can correct what they posted').toBeNull();

        const reversed = (await client.query(
          `select status, sole_officer_reversed,
                  reversal_entry_id::text as reversal_entry_id
             from public.capital_fundings where id = $1`,
          [fundingId],
        )) as {
          rows: {
            status: string;
            sole_officer_reversed: boolean;
            reversal_entry_id: string | null;
          }[];
        };
        expect(reversed.rows[0]!.status).toBe('reversed');
        expect(reversed.rows[0]!.reversal_entry_id).not.toBeNull();
        expect(reversed.rows[0]!.sole_officer_reversed).toBe(true);

        // The money went back out again, so the cash position is where it
        // started and the reversal did not leave the till overstated.
        const restored = (await client.query(
          `select coalesce(public.ledger_account_balance($1), 0)::text as booked`,
          [bankAccountId],
        )) as { rows: { booked: string }[] };
        expect(restored.rows[0]!.booked).toBe(before.rows[0]!.booked);
      });
    });

    it('still refuses a Manager who records capital, with no capability at all', async () => {
      // Requirement 3, and the reason the sole-officer rule is about the
      // *capability* and not about being alone in the room. A Manager holds
      // `capital:record` and not `capital:verify`, so an entry they record
      // needs the Owner however few Owners there are — the refusal is 42501,
      // a permission denial, and never the sole-officer path.
      const id = await record({ kind: 'equity', amount: 4_000_000, actor: manager });

      const attempt = await asUser(
        manager,
        `select public.verify_capital_funding($1, 'checked')`,
        [id],
      );
      expect(attempt.ok).toBe(false);
      expect(attempt.code).toBe('42501');

      const row = await queryOne<{ status: string; journal: string | null }>(
        `select status, journal_entry_id::text as journal
           from public.capital_fundings where id = $1`,
        [id],
      );
      expect(row.status).toBe('submitted');
      expect(row.journal).toBeNull();

      // And the Owner can then post it, which is the workflow requirement 3
      // describes.
      const byOwner = await asUserCommitted(verifier, [
        {
          sql: `select public.verify_capital_funding($1, 'checked the slip')`,
          params: [id],
        },
      ]);
      expect(byOwner.ok, byOwner.message).toBe(true);

      const posted = await queryOne<{
        status: string;
        verified_by: string;
        sole_officer_checked: boolean;
      }>(
        `select status, verified_by::text as verified_by, sole_officer_checked
           from public.capital_fundings where id = $1`,
        [id],
      );
      expect(posted.status).toBe('verified');
      expect(posted.verified_by).toBe(verifier.profileId);
      expect(
        posted.sole_officer_checked,
        'a two-officer approval is not marked as a sole-officer one',
      ).toBe(false);
    });

    it('refuses the recorder when other active capital verifiers exist', async () => {
      const first = await createTestUser('owner_admin');
      const second = await createTestUser('owner_admin');
      await query(
        `update public.profiles set branch_id = $1 where id = any($2::uuid[])`,
        [branch, [first.profileId, second.profileId]],
      );

      await inRollbackTransaction(async (client) => {
        // --- the premise, asserted rather than arranged -------------------
        // Nothing is deactivated here: two isolated active owner_admins are
        // enough to make the count greater than zero whatever else the
        // database holds, and `second` is asserted to be among the people the
        // screen would be counting.
        const others = (await client.query(OTHER_VERIFIERS, [first.profileId])) as {
          rows: { others: number }[];
        };
        expect(
          others.rows[0]!.others,
          'the point of this case is that somebody else could verify',
        ).toBeGreaterThan(0);

        const all = (await client.query(ACTIVE_VERIFIERS)) as { rows: { id: string }[] };
        const ids = all.rows.map((r) => r.id);
        expect(ids).toContain(first.profileId);
        expect(ids).toContain(second.profileId);
        expect(ids.length, 'more than one active capital verifier').toBeGreaterThan(1);

        // --- the question, same as the case above -------------------------
        const fundingId = await recordOn(client, first, ref('PAIR'));

        const own = await verifyAs(client, first, fundingId);
        expect(
          own.code,
          'a second verifier existing does not make self-verification allowed',
        ).toBe('SD001');
        expect(own.message).toMatch(/you cannot verify it/i);

        const stillUnposted = (await client.query(
          `select status from public.capital_fundings where id = $1`,
          [fundingId],
        )) as { rows: { status: string }[] };
        expect(stillUnposted.rows[0]!.status).toBe('submitted');

        // --- and the difference between the two cases ---------------------
        // The refusal above is about *who* asked, not about capability: the
        // other verifier's identical request succeeds and posts the journal.
        // Without this, both cases would be consistent with a function that
        // simply refuses everybody.
        const byOther = await verifyAs(client, second, fundingId);
        expect(byOther.code, byOther.message ?? '').toBeNull();

        const posted = (await client.query(
          `select status, journal_entry_id::text as journal_entry_id,
                  verified_by::text as verified_by, recorded_by::text as recorded_by
             from public.capital_fundings where id = $1`,
          [fundingId],
        )) as {
          rows: {
            status: string;
            journal_entry_id: string | null;
            verified_by: string;
            recorded_by: string;
          }[];
        };
        expect(posted.rows[0]!.status).toBe('verified');
        expect(posted.rows[0]!.journal_entry_id).not.toBeNull();
        expect(posted.rows[0]!.verified_by).toBe(second.profileId);
        expect(posted.rows[0]!.recorded_by).toBe(first.profileId);
        expect(posted.rows[0]!.verified_by).not.toBe(posted.rows[0]!.recorded_by);
      });
    });

    it('refuses a forged sole-officer flag, and the self-approval behind it', async () => {
      // `sole_officer_checked` is what lets
      // `capital_fundings_verifier_not_recorder` permit a self-verification,
      // so a flag written without the finding behind it would be a way past
      // the separation of duties. Two defences, asserted in order.
      //
      // First: no signed-in caller can write the column at all. `select` is
      // the only privilege `authenticated` holds on this table.
      const id = await record({ kind: 'equity', amount: 1_500_000 });

      const asStaff = await asUser(
        recorder,
        `update public.capital_fundings set sole_officer_checked = true where id = $1`,
        [id],
      );
      expect(asStaff.ok, 'a signed-in caller must not be able to write the flag').toBe(
        false,
      );
      expect(asStaff.code).toBe('42501');

      const grants = await query<{ privilege_type: string }>(
        `select privilege_type from information_schema.role_table_grants
          where table_schema = 'public' and table_name = 'capital_fundings'
            and grantee = 'authenticated' order by privilege_type`,
      );
      expect(grants.map((g) => g.privilege_type)).toEqual(['SELECT']);

      // Second: a direct write as the table owner — which is what the secret
      // key is, and what a future code path inside a SECURITY DEFINER
      // function would be. `recorder` and `verifier` are both active holders
      // of `capital:verify`, so no sole-officer flag is true of this row, and
      // `sole_officer_flags_guard()` refuses it with SD001 rather than
      // writing it.
      await expect(
        query(
          `update public.capital_fundings
              set sole_officer_checked = true, verified_by = recorded_by
            where id = $1`,
          [id],
        ),
      ).rejects.toMatchObject({ code: 'SD001' });

      // The attack stated whole: forge the flag and post your own entry in
      // the same statement. Refused, and nothing moved.
      await expect(
        query(
          `update public.capital_fundings
              set sole_officer_checked = true,
                  status               = 'verified',
                  verified_by          = recorded_by,
                  verified_by_label    = recorded_by_label,
                  verified_at          = now()
            where id = $1`,
          [id],
        ),
      ).rejects.toMatchObject({ code: 'SD001' });

      const row = await queryOne<{
        status: string;
        journal: string | null;
        sole_officer_checked: boolean;
        sole_officer_reversed: boolean;
      }>(
        `select status, journal_entry_id::text as journal,
                sole_officer_checked, sole_officer_reversed
           from public.capital_fundings where id = $1`,
        [id],
      );
      expect(row.status).toBe('submitted');
      expect(row.journal).toBeNull();
      expect(row.sole_officer_checked).toBe(false);
      expect(row.sole_officer_reversed).toBe(false);

      // And the function route is refused too, so the flag was the only thing
      // being tried and it bought nothing.
      const own = await asUser(
        recorder,
        `select public.verify_capital_funding($1, 'checked')`,
        [id],
      );
      expect(own.ok).toBe(false);
      expect(own.code).toBe('SD001');
    });

    it('leaves every verifier the database started with active', async () => {
      // The sole-verifier case deactivates people to establish its premise.
      // This is the assertion that the rollback did its job, so a later
      // suite — or a later assertion in this one — cannot be reading a
      // database this block quietly changed.
      const active = await query<{ id: string }>(ACTIVE_VERIFIERS);
      expect(
        active.length,
        'more than one active verifier, as the fixtures left it',
      ).toBeGreaterThan(1);

      const inactiveOwners = await query<{ id: string }>(
        `select p.id::text as id from public.profiles p
           join public.user_roles ur on ur.profile_id = p.id
          where ur.role_key = 'owner_admin' and p.status <> 'active'`,
      );
      expect(inactiveOwners, 'no Owner was left disabled by the case above').toEqual([]);
    });
  });
});

/**
 * Track C — independent acceptance of the withdrawal fee modes (decision OD-5).
 *
 * ## What this file is
 *
 * Independent quality assurance of the seven acceptance requirements the
 * client set for the withdrawal fee mode interface:
 *
 *   1. the fee is deducted from the payout;
 *   2. the fee is collected separately;
 *   3. a withdrawal carries no fee at all;
 *   4. an invalid fee mode is refused;
 *   5. the cash movement recorded is the one that happened;
 *   6. the fee income recognised is correct;
 *   7. a reversal unwinds it, and the book still reconciles.
 *
 * It asserts the requirement as the client worded it, through the real
 * posting path — `create_agency_transaction` → `submit` → `verify`, as the
 * two officers — against the real ledger. Where the application does not meet
 * the requirement the test fails and says what it asked for. It is not
 * rewritten to agree with the application.
 *
 * ## Why it does not import Track B's spec helpers
 *
 * `tests/db/agency-money-foundation.test.ts` is Track B's own file and covers
 * part of this ground. This file deliberately shares nothing with it but the
 * repository-wide helpers in `tests/helpers/`, so that a pass here cannot be a
 * pass in a fixture the implementing track owns, and so that the two are a
 * genuine cross-check rather than one measurement counted twice.
 *
 * ## Why the assertions are per-account totals, not a line-by-line equality
 *
 * A line-for-line comparison also asserts the commission treatment, the line
 * order and the narration — none of which is what OD-5 is about, and all of
 * which would make this file fail for a change that is not a fee-mode change.
 * What OD-5 is about is *how much cash moved, in which direction, on which
 * account*, so that is what is measured.
 *
 * ## What it does NOT cover, and why
 *
 * No screen offers the choice yet: at the certified Phase 7 head there is no
 * `fee_mode` anywhere in `app/`, `components/` or `lib/data`. The counter form
 * therefore posts the NULL default (`deduct_from_payout`) and cannot reach
 * `collect_separately`. §3 of this file's acceptance is the engine's; the
 * *interface* acceptance is `[FM-UI]` at the end, and it is expected to fail
 * until Track B lands the form. That is the finding, not a defect in this file.
 *
 * ## Running it
 *
 *   ./scripts/pg-local.sh up          # or any throwaway cluster on 5433
 *   DATABASE_URL=postgresql://lending@127.0.0.1:5433/lending_test \
 *     npx vitest run --config tests/db/withdrawal-fee-modes.vitest.config.mts
 *
 * It adds no project to `vitest.config.mts` and changes no shared
 * configuration, so it is inert in every existing gate until someone wires it
 * in deliberately.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  asUser,
  asUserCommitted,
  createTestUser,
  type TestUser,
} from '../helpers/auth-fixtures';
import { closePool, hasDatabase, query, queryOne, skipReason } from '../helpers/db';
import { staffAgentAccount } from '../helpers/agency';

const describeDb = hasDatabase ? describe : describe.skip;
if (!hasDatabase) {
  describe('withdrawal fee modes', () => {
    it.skip(`skipped - ${skipReason}`, () => undefined);
  });
}

/** The fee income account OD-5 recognises a customer service fee in. */
const FEE_INCOME = '4570';

interface Movement {
  readonly debit: number;
  readonly credit: number;
  readonly lines: number;
}

describeDb('withdrawal fee modes — independent acceptance (OD-5)', () => {
  let owner: TestUser;
  let mgr: TestUser;
  let sec: TestUser;
  let branch: string;
  let cashCode: string;

  let withdrawalType: string;
  let depositType: string;
  let tillId: string;
  let floatCode: string;

  // -----------------------------------------------------------------------
  // Reading the book
  // -----------------------------------------------------------------------

  async function balance(code: string): Promise<number> {
    const r = await queryOne<{ v: string }>(
      `select coalesce(b.balance, 0)::text as v
         from public.ledger_accounts a
         left join public.ledger_account_balances b on b.account_id = a.id
        where a.code = $1`,
      [code],
    );
    return Number(r.v);
  }

  /** What one entry did to one account: gross debit, gross credit, line count. */
  async function movement(entryId: string, code: string): Promise<Movement> {
    const r = await queryOne<{ d: string; c: string; n: string }>(
      `select coalesce(sum(l.debit), 0)::text  as d,
              coalesce(sum(l.credit), 0)::text as c,
              count(*)::text                   as n
         from public.journal_lines l
         join public.ledger_accounts a on a.id = l.account_id
        where l.entry_id = $1 and a.code = $2`,
      [entryId, code],
    );
    return { debit: Number(r.d), credit: Number(r.c), lines: Number(r.n) };
  }

  /** The whole book. Debits must equal credits, always, to the shilling. */
  async function trialBalance(): Promise<{ debits: number; credits: number }> {
    const r = await queryOne<{ d: string; c: string }>(
      `select coalesce(sum(debit), 0)::text as d, coalesce(sum(credit), 0)::text as c
         from public.journal_lines`,
    );
    return { debits: Number(r.d), credits: Number(r.c) };
  }

  // -----------------------------------------------------------------------
  // Writing the fixtures
  // -----------------------------------------------------------------------

  async function fund(code: string, amount: number): Promise<void> {
    await query(
      `select public.post_journal(
          (select branch_id from public.ledger_accounts where code = $1),
          current_date, $3, 'opening_balance', null, null, null,
          jsonb_build_array(
            jsonb_build_object('account_id',
              (select id from public.ledger_accounts where code = $1),
              'debit', $2::bigint, 'credit', 0),
            jsonb_build_object('account_id', public.ledger_account_by_code('3000'),
              'debit', 0, 'credit', $2::bigint)),
          now(),
          (select p.id from public.profiles p
             join public.user_roles r on r.profile_id = p.id
            where r.role_key = 'owner_admin' order by p.created_at limit 1),
          'OD-5 acceptance fixture')`,
      [code, amount, `fm ${code} ${Math.random().toString(36).slice(2, 8)}`],
    );
  }

  /**
   * Record, submit and verify one transaction, as the two officers the
   * control requires. Returns the journal entry it posted.
   */
  async function post(
    typeId: string,
    amount: number,
    extra: { fee?: number; feeMode?: string | null } = {},
  ): Promise<{ id: string; entry: string }> {
    const key = `FM-${Math.random().toString(36).slice(2, 12)}`;
    const c = await asUserCommitted(sec, [
      {
        sql: `select public.create_agency_transaction(
                $1, $2, $3, '+256770001234', 'Counter customer', $4,
                $5, 0, null, null, $4, $6) as id`,
        params: [typeId, amount, tillId, key, extra.fee ?? 0, extra.feeMode ?? null],
      },
    ]);
    expect(c.ok, c.message).toBe(true);
    const id = (c.rows[0] as { id: string }).id;

    const s = await asUserCommitted(sec, [
      { sql: `select public.submit_agency_transaction($1)`, params: [id] },
    ]);
    expect(s.ok, s.message).toBe(true);

    const v = await asUserCommitted(mgr, [
      { sql: `select public.verify_agency_transaction($1)`, params: [id] },
    ]);
    expect(v.ok, v.message).toBe(true);

    const row = await queryOne<{ entry: string }>(
      `select journal_entry_id::text as entry
         from public.agency_transactions where id = $1`,
      [id],
    );
    return { id, entry: row.entry };
  }

  /** Attempt to record one, without expecting it to succeed. */
  async function attempt(
    typeId: string,
    amount: number,
    fee: number,
    feeMode: string | null,
  ): Promise<{ ok: boolean; message: string }> {
    const key = `FMX-${Math.random().toString(36).slice(2, 12)}`;
    const r = await asUser(
      sec,
      `select public.create_agency_transaction(
          $1, $2, $3, '+256770001234', 'Counter customer', $4, $5, 0, null, null, $4, $6)`,
      [typeId, amount, tillId, key, fee, feeMode],
    );
    return { ok: r.ok, message: r.message ?? '' };
  }

  beforeAll(async () => {
    owner = await createTestUser('owner_admin');
    mgr = await createTestUser('manager');
    sec = await createTestUser('secretary_treasurer');

    branch = (
      await queryOne<{ id: string }>(
        `select id from public.branches where status = 'active' order by branch_code limit 1`,
      )
    ).id;
    await query(`update public.profiles set branch_id = $1 where id = any($2::uuid[])`, [
      branch,
      [mgr.profileId, sec.profileId],
    ]);
    await query(`update public.profiles set branch_id = null where id = $1`, [
      owner.profileId,
    ]);

    cashCode = (
      await queryOne<{ code: string }>(
        `select code from public.ledger_accounts
          where branch_id = $1 and cash_kind = 'cash_at_hand' limit 1`,
        [branch],
      )
    ).code;
    await fund(cashCode, 500_000_000);

    await query(
      `update public.finance_settings set allow_negative_cash = false,
              allow_negative_agency_float = false where id = 1`,
    );

    // A provider whose commission is reported per transaction, supplied as 0
    // here: this file is about the fee, and a commission treatment in the
    // same entry would be a second variable in every assertion.
    const pr = await queryOne<{ id: string }>(
      `insert into public.agency_service_providers
         (code, name, category, float_model, income_account_id,
          commission_model, commission_source, commission_rate_bps,
          commission_fixed, is_provisional, is_active)
       values ('FEEMODE_OD5', 'OD-5 acceptance provider', 'mobile_money',
               'provider_float',
               (select id from public.ledger_accounts where code = '4510'),
               'deferred', 'reported', null, null, false, true)
       returning id`,
    );

    withdrawalType = (
      await queryOne<{ id: string }>(
        `insert into public.agency_transaction_types
           (provider_id, code, name, direction, max_single_transaction)
         values ($1, 'OD5W', 'OD-5 withdrawal', 'withdrawal', 500000000)
         returning id`,
        [pr.id],
      )
    ).id;
    depositType = (
      await queryOne<{ id: string }>(
        `insert into public.agency_transaction_types
           (provider_id, code, name, direction, max_single_transaction)
         values ($1, 'OD5D', 'OD-5 deposit', 'deposit', 500000000)
         returning id`,
        [pr.id],
      )
    ).id;

    tillId = (
      await queryOne<{ id: string }>(
        `select public.ensure_agency_float_account($1, $2) as id`,
        [pr.id, branch],
      )
    ).id;
    await staffAgentAccount(tillId);
    floatCode = (
      await queryOne<{ code: string }>(
        `select a.code from public.agency_provider_float_accounts f
           join public.ledger_accounts a on a.id = f.ledger_account_id
          where f.id = $1`,
        [tillId],
      )
    ).code;
    await fund(floatCode, 200_000_000);
  }, 180_000);

  afterAll(async () => {
    await closePool();
  });

  // =======================================================================
  // 1. The fee is deducted from the payout
  // =======================================================================

  it('[FM-1] deducts the fee from the payout: one cash movement, the net', async () => {
    const before = await balance(cashCode);
    const { entry } = await post(withdrawalType, 50_000, {
      fee: 500,
      feeMode: 'deduct_from_payout',
    });

    const cash = await movement(entry, cashCode);
    expect(
      cash,
      'a deducted fee is one movement of cash: the customer is handed ' +
        '49,500 and nothing comes back over the counter',
    ).toEqual({ debit: 0, credit: 49_500, lines: 1 });

    expect(await movement(entry, floatCode)).toEqual({
      debit: 50_000,
      credit: 0,
      lines: 1,
    });
    expect(await balance(cashCode)).toBe(before - 49_500);
  });

  it('[FM-1b] treats no fee mode at all as a deduction, as every row before OD-5', async () => {
    const before = await balance(cashCode);
    const { entry } = await post(withdrawalType, 50_000, { fee: 500, feeMode: null });

    expect(
      await movement(entry, cashCode),
      'NULL must keep its pre-OD-5 arithmetic, or every transaction already ' +
        'posted would change meaning',
    ).toEqual({ debit: 0, credit: 49_500, lines: 1 });
    expect(await balance(cashCode)).toBe(before - 49_500);
  });

  // =======================================================================
  // 2. The fee is collected separately
  // =======================================================================

  it('[FM-2] collects the fee separately: two cash movements, the gross', async () => {
    const before = await balance(cashCode);
    const { entry } = await post(withdrawalType, 50_000, {
      fee: 500,
      feeMode: 'collect_separately',
    });

    const cash = await movement(entry, cashCode);
    expect(
      cash,
      'the customer receives the whole 50,000 and hands back 500: two lines ' +
        'on the same cash account in opposite directions. A single net line ' +
        'would understate both the cash paid out and the cash received, and ' +
        'a physical count at the end of the day reconciles against movements',
    ).toEqual({ debit: 500, credit: 50_000, lines: 2 });

    expect(
      await balance(cashCode),
      'the net effect on the drawer is identical to a deduction — that is ' +
        'the point: the same transaction, told truthfully',
    ).toBe(before - 49_500);
  });

  // =======================================================================
  // 3. A withdrawal with no fee
  // =======================================================================

  it('[FM-3] posts a withdrawal with no fee, and recognises no fee income', async () => {
    const beforeCash = await balance(cashCode);
    const beforeFee = await balance(FEE_INCOME);
    const { entry } = await post(withdrawalType, 50_000, { fee: 0, feeMode: null });

    expect(await movement(entry, cashCode)).toEqual({
      debit: 0,
      credit: 50_000,
      lines: 1,
    });
    expect(
      await movement(entry, FEE_INCOME),
      'a withdrawal with no fee must not touch the fee income account at all',
    ).toEqual({ debit: 0, credit: 0, lines: 0 });
    expect(await balance(cashCode)).toBe(beforeCash - 50_000);
    expect(await balance(FEE_INCOME)).toBe(beforeFee);
  });

  // =======================================================================
  // 4. An invalid fee mode is refused
  // =======================================================================

  it('[FM-4a] refuses a fee mode that is not one of the two', async () => {
    const r = await attempt(withdrawalType, 50_000, 500, 'waived');
    expect(r.ok, 'an unknown fee mode was accepted').toBe(false);
  });

  it('[FM-4b] refuses a fee mode with no fee to apply it to', async () => {
    const r = await attempt(withdrawalType, 50_000, 0, 'collect_separately');
    expect(
      r.ok,
      'a mode with nothing to deduct or collect is a control with no effect, ' +
        'and a control with no effect is one somebody will set and rely on',
    ).toBe(false);
  });

  it('[FM-4c] refuses a fee mode on a deposit, whose fee is always on top', async () => {
    const r = await attempt(depositType, 50_000, 500, 'collect_separately');
    expect(r.ok, 'a deposit accepted a deduction mode').toBe(false);
    expect(r.message).toMatch(/always collected on top|no deduction mode/i);
  });

  // =======================================================================
  // 5 & 6. Gross cash movement, and fee income, across a day
  // =======================================================================

  it('[FM-5] records the gross movements of a day, not the net of them', async () => {
    // Three withdrawals of 50,000 with a 500 fee, collected separately. The
    // drawer falls by 148,500 either way; what distinguishes the two is that
    // 150,000 was paid out and 1,500 was received, and a day booked as
    // deductions would understate both by the same 1,500.
    const beforeCash = await balance(cashCode);
    let paidOut = 0;
    let received = 0;

    for (let i = 0; i < 3; i += 1) {
      const { entry } = await post(withdrawalType, 50_000, {
        fee: 500,
        feeMode: 'collect_separately',
      });
      const cash = await movement(entry, cashCode);
      paidOut += cash.credit;
      received += cash.debit;
    }

    expect(paidOut, 'the cash actually paid out across the day').toBe(150_000);
    expect(received, 'the cash actually received back across the day').toBe(1_500);
    expect(await balance(cashCode)).toBe(beforeCash - 148_500);
  });

  it('[FM-6] recognises the same fee income whichever way the fee crossed', async () => {
    const before = await balance(FEE_INCOME);

    const a = await post(withdrawalType, 20_000, {
      fee: 400,
      feeMode: 'deduct_from_payout',
    });
    const b = await post(withdrawalType, 20_000, {
      fee: 400,
      feeMode: 'collect_separately',
    });

    expect(await movement(a.entry, FEE_INCOME)).toEqual({
      debit: 0,
      credit: 400,
      lines: 1,
    });
    expect(await movement(b.entry, FEE_INCOME)).toEqual({
      debit: 0,
      credit: 400,
      lines: 1,
    });
    expect(
      await balance(FEE_INCOME),
      'how the fee reached the till is a cash question, not an income one',
    ).toBe(before + 800);
  });

  // =======================================================================
  // 7. Reversal, and reconciliation
  // =======================================================================

  it('[FM-7] reverses a separately collected fee, unwinding both movements', async () => {
    const beforeCash = await balance(cashCode);
    const beforeFee = await balance(FEE_INCOME);
    const beforeFloat = await balance(floatCode);

    const posted = await post(withdrawalType, 60_000, {
      fee: 600,
      feeMode: 'collect_separately',
    });
    expect(await movement(posted.entry, cashCode)).toEqual({
      debit: 600,
      credit: 60_000,
      lines: 2,
    });

    const rev = await asUserCommitted(owner, [
      {
        sql: `select public.reverse_agency_transaction($1, $2)`,
        params: [posted.id, 'OD-5 acceptance: reversal and reconciliation'],
      },
    ]);
    expect(rev.ok, rev.message).toBe(true);

    expect(
      await balance(cashCode),
      'a reversal must put the drawer back exactly where it was',
    ).toBe(beforeCash);
    expect(await balance(FEE_INCOME), 'a reversed transaction earned no fee income').toBe(
      beforeFee,
    );
    expect(await balance(floatCode), 'the float returns too').toBe(beforeFloat);
  });

  it('[FM-7b] leaves the whole book reconciled, to the shilling', async () => {
    const { debits, credits } = await trialBalance();
    expect(debits, 'debits do not equal credits after the fee-mode scenarios').toBe(
      credits,
    );
    expect(debits).toBeGreaterThan(0);
  });

  // =======================================================================
  // The interface, which is the part that is not there yet
  // =======================================================================

  it('[FM-UI] a screen somewhere lets the counter choose how the fee is taken', async () => {
    // Deliberately asserted against the source: there is no screen to drive,
    // which is the finding. `create_agency_transaction` has taken
    // `p_customer_fee_mode` since Phase 4E and nothing passes it, so the
    // counter can only ever post the NULL default — the business can record a
    // separately collected fee in the database and cannot record one at the
    // counter.
    const { readFileSync, readdirSync, statSync } = await import('node:fs');
    const path = await import('node:path');

    const roots = ['app', 'components', 'lib/data', 'lib/agency'];
    const hits: string[] = [];
    const walk = (dir: string): void => {
      let entries: string[];
      try {
        entries = readdirSync(dir);
      } catch {
        return;
      }
      for (const name of entries) {
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) {
          walk(full);
        } else if (/\.tsx?$/.test(name)) {
          const text = readFileSync(full, 'utf8');
          if (/customerFeeMode|customer_fee_mode|collect_separately/.test(text)) {
            hits.push(full);
          }
        }
      }
    };
    for (const root of roots) walk(root);

    expect(
      hits,
      'no screen, action or data function mentions the fee mode: the ' +
        'withdrawal fee mode interface is not implemented, so a cashier ' +
        'cannot choose between deducting the fee and collecting it, and ' +
        'every withdrawal the counter posts takes the NULL default',
    ).not.toEqual([]);
  });
});

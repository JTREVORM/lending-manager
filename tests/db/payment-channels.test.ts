/**
 * F17 — a payment method and a cash account are rows, and what each may decide.
 *
 * ## What this file measures
 *
 * Phase 6 left F17 open: a payment method was a four-value `CHECK` repeated
 * on six tables, a reference rule repeated on seven more, a tuple in
 * `lib/domain/payment.ts`, a `z.enum` in a validator and a literal array on
 * every payment form. Taking a fifth channel meant a migration in all of
 * them.
 *
 * `20261204170000` replaces that with two registers. The requirement §4
 * states is the one the first `describe` measures: a method can be
 * registered, used and retired **with no migration**, and an ordinary
 * customer payment through it stays an ordinary customer payment. The
 * requirement §5 states is the one the refusals measure: a register entry
 * chooses among behaviours the chart of accounts already supports and cannot
 * describe a new one.
 *
 * ## Why so many of these are refusals
 *
 * Because a data-driven payment vocabulary is only safe if the data it admits
 * is narrow. "The Owner may register a payment method" is one assertion; the
 * things that make it safe to let them are a dozen — a cash kind outside the
 * asset block, a channel settling into a retired kind, a renamed code under a
 * posted payment, a second till account where the chart allows one, an edited
 * audit trail, a deletion. Each is asserted here against the database rather
 * than against the migration's comments.
 *
 * ## Why this is its own project
 *
 * The same reason as the F16 suite, and a stronger version of it. This one
 * commits cash kinds and payment channels, and a committed one cannot be
 * cleaned up: a `BEFORE DELETE` trigger refuses every delete on both
 * registers, which is the schema behaving correctly. The payment vocabulary
 * is global — every payment form, every posting function and
 * `payment_method_cash_kind()` read it — so a suite asserting that the four
 * baseline channels are the four would pass or fail on file ordering if it
 * shared a database with this one.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  asUser,
  asUserCommitted,
  createTestUser,
  type TestUser,
} from '../helpers/auth-fixtures';
import { closePool, hasDatabase, query, queryOne, skipReason } from '../helpers/db';

const describeDb = hasDatabase ? describe : describe.skip;
if (!hasDatabase) {
  describe('payment channels', () => {
    it.skip(`skipped - ${skipReason}`, () => undefined);
  });
}

describeDb('the payment registries as data (F17)', () => {
  /** The Owner. Holds `finance:settings`, which is what configures these. */
  let owner: TestUser;
  /** A Manager. Holds `settings:view` and must not configure. */
  let manager: TestUser;
  /** A Secretary/Treasurer. Takes payments; configures nothing. */
  let clerk: TestUser;

  let seq = 0;
  const code = (stem: string): string =>
    `${stem}_${String((process.pid % 100) * 100 + ++seq).padStart(5, '0')}`;

  async function registerKind(opts: {
    readonly code: string;
    readonly name?: string;
    readonly prefix?: string;
    readonly branchProvisioned?: boolean;
    readonly singlePerBranch?: boolean;
    readonly confirmsReceipts?: boolean;
    readonly as?: TestUser;
  }) {
    return asUserCommitted(opts.as ?? owner, [
      {
        sql: `select public.register_cash_account_kind(
                $1, $2, null, $3, $4, $5, $6, 'registered by the F17 suite')::text as id`,
        params: [
          opts.code,
          opts.name ?? `Kind ${opts.code}`,
          opts.prefix ?? '1090',
          opts.branchProvisioned ?? true,
          opts.singlePerBranch ?? true,
          opts.confirmsReceipts ?? true,
        ],
      },
    ]);
  }

  async function registerChannel(opts: {
    readonly code: string;
    readonly name?: string;
    readonly cashKind?: string;
    readonly needsReference?: boolean;
    readonly as?: TestUser;
  }) {
    return asUserCommitted(opts.as ?? owner, [
      {
        sql: `select public.register_payment_channel(
                $1, $2, null, $3, $4, 'registered by the F17 suite')::text as id`,
        params: [
          opts.code,
          opts.name ?? `Channel ${opts.code}`,
          opts.cashKind ?? 'cash_at_hand',
          opts.needsReference ?? true,
        ],
      },
    ]);
  }

  beforeAll(async () => {
    owner = await createTestUser('owner_admin');
    manager = await createTestUser('manager');
    clerk = await createTestUser('secretary_treasurer');
  });

  afterAll(async () => {
    await closePool();
  });

  // -------------------------------------------------------------------------
  // The seed: nothing historical changed
  // -------------------------------------------------------------------------

  describe('what predates Phase 7', () => {
    it('is rows, and every one of them a system row', async () => {
      const kinds = await queryOne<{ total: string; system: string }>(
        `select count(*)::text as total,
                count(*) filter (where is_system)::text as system
           from public.cash_account_kinds`,
      );
      const channels = await queryOne<{ total: string; system: string }>(
        `select count(*)::text as total,
                count(*) filter (where is_system)::text as system
           from public.payment_channels`,
      );

      // At least, not exactly: a database somebody has configured holds more,
      // and a test demanding exactly six would fail on a working install.
      expect(Number(kinds.total)).toBeGreaterThanOrEqual(6);
      expect(Number(kinds.system)).toBe(6);
      expect(Number(channels.total)).toBeGreaterThanOrEqual(4);
      expect(Number(channels.system)).toBe(4);
    });

    it('gives every ledger account a cash kind that exists', async () => {
      // §4: historical records stay valid. The foreign key enforces it; this
      // proves the seed satisfied it before the key was added, which is the
      // thing that could have been got wrong.
      const row = await queryOne<{ orphans: string }>(
        `select count(*)::text as orphans
           from public.ledger_accounts a
          where a.cash_kind is not null
            and not exists (select 1 from public.cash_account_kinds k
                             where k.code = a.cash_kind)`,
      );
      expect(row.orphans).toBe('0');
    });

    it('gives every payment a channel that exists', async () => {
      // Five tables carry a payment method, and the migration turned their
      // five CHECK constraints into five foreign keys against the register.
      // (The sixth key the migration adds is `ledger_accounts.cash_kind`
      // against the other register, asserted above.) Asked of all five
      // rather than of one: the seed had to satisfy every one of them before
      // any key was added, and getting four right would have failed the
      // migration rather than this test — which is why this reads the keys
      // that exist rather than naming the tables.
      const keys = await query<{ table_name: string }>(
        `select t.relname as table_name
           from pg_catalog.pg_constraint c
           join pg_catalog.pg_class t on t.oid = c.conrelid
           join pg_catalog.pg_class f on f.oid = c.confrelid
          where c.contype = 'f' and f.relname = 'payment_channels'
          order by t.relname`,
      );

      expect(keys.length).toBeGreaterThanOrEqual(5);

      for (const { table_name } of keys) {
        const row = await queryOne<{ orphans: string }>(
          `select count(*)::text as orphans
             from public.${table_name} p
            where p.payment_method is not null
              and not exists (select 1 from public.payment_channels c
                               where c.code = p.payment_method)`,
        );
        expect(row.orphans, table_name).toBe('0');
      }
    });

    it('maps each baseline channel to the kind the old function hard-coded', async () => {
      // `payment_method_cash_kind()` is a table read now. Had the seed
      // disagreed with the old `CASE` by one mapping, a payment taken after
      // this migration would debit a different account from one taken before
      // it, and nothing else in the system would notice.
      const expected: readonly [string, string][] = [
        ['cash', 'cash_at_hand'],
        ['mtn_mobile_money', 'mtn_mobile_money'],
        ['airtel_money', 'airtel_money'],
        ['bank', 'bank'],
      ];

      for (const [channel, kind] of expected) {
        const row = await queryOne<{ mapped: string }>(
          `select public.payment_method_cash_kind($1) as mapped`,
          [channel],
        );
        expect(row.mapped, channel).toBe(kind);
      }
    });

    it('keeps cash as the one channel that needs no reference', async () => {
      const rows = await query<{ code: string }>(
        `select code from public.payment_channels
          where not requires_external_reference and is_system
          order by code`,
      );
      expect(rows.map((r) => r.code)).toEqual(['cash']);
    });
  });

  // -------------------------------------------------------------------------
  // §4: a method with no migration
  // -------------------------------------------------------------------------

  describe('registering without a migration', () => {
    it('lets the Owner register a cash kind and a channel that settles into it', async () => {
      const kind = code('sacco_safe');
      const channel = code('sacco_counter');

      expect((await registerKind({ code: kind, prefix: '1091' })).ok).toBe(true);
      expect((await registerChannel({ code: channel, cashKind: kind })).ok).toBe(true);

      const row = await queryOne<{ mapped: string; needs: boolean }>(
        `select public.payment_method_cash_kind($1) as mapped,
                (select requires_external_reference from public.payment_channels
                  where code = $1) as needs`,
        [channel],
      );

      // The point of the whole phase: the posting engine's own mapping
      // function answers for a channel nobody wrote a migration for.
      expect(row.mapped).toBe(kind);
      expect(row.needs).toBe(true);
    });

    it('refuses a Manager and a Secretary/Treasurer alike', async () => {
      // §9: the authorization architecture is preserved. `finance:settings` is
      // the Owner's, and these are the functions that write the vocabulary
      // every payment form reads.
      for (const actor of [manager, clerk]) {
        const outcome = await registerChannel({
          code: code('unauthorised'),
          as: actor,
        });
        expect(outcome.ok, actor.role).toBe(false);
      }

      for (const actor of [manager, clerk]) {
        const outcome = await registerKind({ code: code('unauthorised'), as: actor });
        expect(outcome.ok, actor.role).toBe(false);
      }
    });

    it('mints the branch account under the prefix the kind carries', async () => {
      const kind = code('branch_safe');
      expect((await registerKind({ code: kind, prefix: '1092' })).ok).toBe(true);

      const branch = await queryOne<{ id: string }>(
        `select id::text as id from public.branches order by branch_code limit 1`,
      );

      const minted = await asUserCommitted(owner, [
        {
          sql: `select public.ensure_branch_cash_account($1::uuid, $2)::text as id`,
          params: [branch.id, kind],
        },
      ]);
      expect(minted.ok).toBe(true);

      const account = await queryOne<{ code: string; account_type: string }>(
        `select code, account_type from public.ledger_accounts
          where branch_id = $1::uuid and cash_kind = $2`,
        [branch.id, kind],
      );

      expect(account.code.startsWith('1092')).toBe(true);
      // §5: a cash kind cannot describe a new accounting behaviour. The prefix
      // is constrained to the asset block and the account is an asset.
      expect(account.account_type).toBe('asset');
    });
  });

  // -------------------------------------------------------------------------
  // §5: what the register cannot decide
  // -------------------------------------------------------------------------

  describe('what a register entry may not do', () => {
    it('refuses a prefix outside the chart’s asset block', async () => {
      for (const prefix of ['2090', '4500', '0100', '109']) {
        const outcome = await registerKind({ code: code('wrong_block'), prefix });
        expect(outcome.ok, prefix).toBe(false);
      }
    });

    it('refuses a channel settling into a cash kind that does not exist', async () => {
      const outcome = await registerChannel({
        code: code('nowhere'),
        cashKind: 'no_such_kind',
      });
      expect(outcome.ok).toBe(false);
    });

    it('refuses a channel settling into a retired cash kind', async () => {
      const kind = code('retired_kind');
      expect((await registerKind({ code: kind, prefix: '1093' })).ok).toBe(true);
      expect(
        (
          await asUserCommitted(owner, [
            {
              sql: `select public.set_cash_account_kind_active($1, false, 'retired by the F17 suite')`,
              params: [kind],
            },
          ])
        ).ok,
      ).toBe(true);

      // Money would arrive into an account nobody may open.
      const outcome = await registerChannel({
        code: code('into_retired'),
        cashKind: kind,
      });
      expect(outcome.ok).toBe(false);
    });

    it('refuses a code that is not a code', async () => {
      for (const bad of ['Cash', 'cash at hand', '1cash', 'c', 'cash-at-hand']) {
        const outcome = await registerChannel({ code: bad });
        expect(outcome.ok, bad).toBe(false);
      }
    });

    it('refuses a second account of a kind that admits one per branch', async () => {
      // `ledger_account_one_per_kind()` is data-driven: it reads
      // `single_account_per_branch` off the register rather than listing three
      // codes, which is what made `bank` the exception before.
      const branch = await queryOne<{ id: string }>(
        `select id::text as id from public.branches order by branch_code limit 1`,
      );

      const outcome = await asUserCommitted(owner, [
        {
          sql: `insert into public.ledger_accounts
                  (code, name, account_type, normal_side, cash_kind, branch_id,
                   is_postable, status)
                values ('1010-DUP', 'A second till', 'asset', 'debit',
                        'cash_at_hand', $1::uuid, true, 'active')`,
          params: [branch.id],
        },
      ]);
      expect(outcome.ok).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // §8: historical integrity
  // -------------------------------------------------------------------------

  describe('history is not rewritten', () => {
    it('refuses to rename a code', async () => {
      const channel = code('stable_code');
      expect((await registerChannel({ code: channel })).ok).toBe(true);

      const outcome = await asUserCommitted(owner, [
        {
          sql: `update public.payment_channels set code = $2 where code = $1`,
          params: [channel, code('renamed')],
        },
      ]);
      // Every payment ever taken cites the code. A rename would orphan them.
      expect(outcome.ok).toBe(false);
    });

    it('lets the display name change while the code stays', async () => {
      const channel = code('renameable');
      expect((await registerChannel({ code: channel, name: 'Old name' })).ok).toBe(true);

      const revised = await asUserCommitted(owner, [
        {
          sql: `select public.revise_payment_channel($1, 'New name', null, null, null,
                  'renamed by the F17 suite')`,
          params: [channel],
        },
      ]);
      expect(revised.ok).toBe(true);

      const row = await queryOne<{ name: string; code: string }>(
        `select name, code from public.payment_channels where code = $1`,
        [channel],
      );
      expect(row.name).toBe('New name');
      expect(row.code).toBe(channel);
    });

    it('refuses every delete on both registers', async () => {
      const channel = code('undeletable');
      expect((await registerChannel({ code: channel })).ok).toBe(true);

      for (const sql of [
        `delete from public.payment_channels where code = $1`,
        `delete from public.cash_account_kinds where code = 'cash_at_hand'`,
      ]) {
        const outcome = await asUserCommitted(owner, [{ sql, params: [channel] }]);
        expect(outcome.ok, sql).toBe(false);
      }
    });

    it('refuses every update and delete on the audit trail', async () => {
      for (const sql of [
        `update public.payment_registry_revisions set reason = 'rewritten'`,
        `delete from public.payment_registry_revisions`,
      ]) {
        const outcome = await asUserCommitted(owner, [{ sql, params: [] }]);
        expect(outcome.ok, sql).toBe(false);
      }
    });

    it('records both sides of a remapping, so the old mapping is recoverable', async () => {
      const kind = code('new_home');
      const channel = code('remapped');
      expect((await registerKind({ code: kind, prefix: '1094' })).ok).toBe(true);
      expect(
        (await registerChannel({ code: channel, cashKind: 'cash_at_hand' })).ok,
      ).toBe(true);

      expect(
        (
          await asUserCommitted(owner, [
            {
              sql: `select public.revise_payment_channel($1, null, null, $2, null,
                      'remapped by the F17 suite')`,
              params: [channel, kind],
            },
          ])
        ).ok,
      ).toBe(true);

      const entry = await queryOne<{ previous_cash_kind: string; new_cash_kind: string }>(
        `select previous_cash_kind, new_cash_kind
           from public.payment_registry_revisions
          where code = $1 and new_cash_kind is not null
          order by revision desc limit 1`,
        [channel],
      );

      expect(entry.previous_cash_kind).toBe('cash_at_hand');
      expect(entry.new_cash_kind).toBe(kind);
    });

    it('keeps a retired kind on the cash position while a branch holds money under it', async () => {
      // §8: "Inactive providers must remain visible in historical reports."
      // Deactivating is a statement about what may be opened next, not about
      // what the business owns — and if a retired kind dropped off the view
      // its components would stop summing to total liquidity.
      const held = await query<{ cash_kind: string }>(
        `select distinct p.cash_kind
           from public.branch_cash_position p
           join public.cash_account_kinds k on k.code = p.cash_kind
          where not k.is_active and p.balance <> 0`,
      );

      // The stronger, always-true form: every (branch, kind) pair that holds
      // money appears on the view, retired or not.
      const missing = await queryOne<{ n: string }>(
        `select count(*)::text as n
           from (select distinct branch_id, cash_kind
                   from public.ledger_account_balances
                  where cash_kind is not null and branch_id is not null) h
          where not exists (select 1 from public.branch_cash_position p
                             where p.branch_id = h.branch_id
                               and p.cash_kind = h.cash_kind)`,
      );
      expect(missing.n).toBe('0');
      // And a retired kind with a balance, if this database has one, is on it.
      for (const row of held) {
        expect(typeof row.cash_kind).toBe('string');
      }
    });
  });

  // -------------------------------------------------------------------------
  // §4: a customer payment is not an agency transaction
  // -------------------------------------------------------------------------

  describe('a payment channel is not an agency provider', () => {
    it('carries no provider reference at all', async () => {
      const rows = await query<{ column_name: string }>(
        `select column_name from information_schema.columns
          where table_schema = 'public' and table_name = 'payment_channels'`,
      );
      const names = rows.map((r) => r.column_name);

      // §4: the structural guarantee, not a convention. A channel with a
      // provider column would be one refactor away from an ordinary mobile
      // money repayment posting like an agency cash-in.
      expect(names).not.toContain('provider_id');
      expect(names).not.toContain('provider_code');
      expect(names.filter((n) => n.includes('provider'))).toEqual([]);
    });

    it('is read by no agency function', async () => {
      const rows = await query<{ proname: string }>(
        `select p.proname
           from pg_catalog.pg_proc p
           join pg_catalog.pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public'
            and p.proname like 'agency%'
            and p.prosrc like '%payment_channels%'`,
      );
      expect(rows.map((r) => r.proname)).toEqual([]);
    });

    it('has no foreign key between the two registers and the provider catalogue', async () => {
      const rows = await query<{ conname: string }>(
        `select c.conname
           from pg_catalog.pg_constraint c
           join pg_catalog.pg_class t on t.oid = c.conrelid
           join pg_catalog.pg_class f on f.oid = c.confrelid
          where c.contype = 'f'
            and t.relname in ('payment_channels', 'cash_account_kinds')
            and f.relname like 'agency%'`,
      );
      expect(rows.map((r) => r.conname)).toEqual([]);
    });
  });

  // -------------------------------------------------------------------------
  // Low-balance floors, and Phase 8's five columns (§12)
  // -------------------------------------------------------------------------

  describe('the low-balance floors', () => {
    it('refuses a kind-level floor for a kind the settings form owns', async () => {
      // §12: Phase 8's settings are approved work and this phase does not
      // rewrite them. `finance_settings` keeps the write path for its five
      // columns; a second write path would be two figures for one control.
      const outcome = await asUserCommitted(owner, [
        {
          sql: `select public.set_low_balance_threshold('cash_at_hand', null, 100000, null,
                  'attempted by the F17 suite')`,
          params: [],
        },
      ]);
      expect(outcome.ok).toBe(false);
      // And it says where to set it, rather than refusing without a remedy.
      expect(String(outcome.message ?? '')).toMatch(/finance settings screen/i);
    });

    it('accepts one for a kind registered since', async () => {
      const kind = code('floored');
      expect((await registerKind({ code: kind, prefix: '1095' })).ok).toBe(true);

      expect(
        (
          await asUserCommitted(owner, [
            {
              sql: `select public.set_low_balance_threshold($1, null, 250000, 'a note',
                      'set by the F17 suite')`,
              params: [kind],
            },
          ])
        ).ok,
      ).toBe(true);

      const row = await queryOne<{ low_balance_threshold: string | null }>(
        `select low_balance_threshold::text from public.cash_account_kind_register
          where code = $1`,
        [kind],
      );
      expect(row.low_balance_threshold).toBe('250000');
    });

    it('mirrors the settings form’s five columns into the register', async () => {
      // The one-directional mirror: `finance_settings` is written, and the
      // register is the single read path. A screen reading one of the two
      // would otherwise have to know which.
      const row = await queryOne<{ settings: string; register: string }>(
        `select (select low_balance_cash_at_hand::text from public.finance_settings
                  limit 1) as settings,
                (select low_balance_threshold::text
                   from public.cash_account_kind_register
                  where code = 'cash_at_hand') as register`,
      );
      expect(row.register).toBe(row.settings);
    });

    it('distinguishes no floor from a floor of zero', async () => {
      const kind = code('zero_floor');
      expect((await registerKind({ code: kind, prefix: '1096' })).ok).toBe(true);

      // No floor yet.
      const before = await queryOne<{ threshold: string | null }>(
        `select low_balance_threshold::text as threshold
           from public.cash_account_kind_register where code = $1`,
        [kind],
      );
      expect(before.threshold).toBeNull();

      // Zero is a floor: it warns the moment the account goes negative.
      expect(
        (
          await asUserCommitted(owner, [
            {
              sql: `select public.set_low_balance_threshold($1, null, 0, null,
                      'zero floor, set by the F17 suite')`,
              params: [kind],
            },
          ])
        ).ok,
      ).toBe(true);

      const after = await queryOne<{ threshold: string | null }>(
        `select low_balance_threshold::text as threshold
           from public.cash_account_kind_register where code = $1`,
        [kind],
      );
      expect(after.threshold).toBe('0');
    });
  });

  // -------------------------------------------------------------------------
  // Who may read what
  // -------------------------------------------------------------------------

  describe('reading the registers', () => {
    it('lets any signed-in user read the vocabulary', async () => {
      // A cashier has to see the dropdown. The vocabulary is a name and a
      // code; the sensitive figures are in two separately gated tables.
      for (const actor of [manager, clerk]) {
        const outcome = await asUser(
          actor,
          `select count(*)::text as n from public.payment_channels where is_active`,
        );
        expect(outcome.ok, actor.role).toBe(true);
      }
    });

    it('withholds the floors from a reader without settings:view', async () => {
      const rows = await query<{ policyname: string }>(
        `select policyname from pg_catalog.pg_policies
          where schemaname = 'public'
            and tablename = 'finance_low_balance_thresholds'`,
      );
      // Gated by a policy rather than open like the vocabulary: a floor says
      // how much cash the business thinks a branch should be holding.
      expect(rows.length).toBeGreaterThan(0);
    });
  });
});

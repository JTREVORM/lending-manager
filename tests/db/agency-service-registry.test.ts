/**
 * Phase 7 §5 and §11.8 — a provider's services are rows, not a migration.
 *
 * ## What this file measures, and why it exists beside the browser suite
 *
 * §11 requires the thirty-two scenarios to be accepted through real
 * authenticated browser workflows, and they are: `register_agency_transaction_type`
 * and its two companions are exercised on `/agency/providers` by
 * `tests/e2e/specs/phase7-providers.write.spec.ts`. Two of the controls behind
 * them cannot be reached from a screen at all, which is the point of them:
 *
 *   - `assert_agency_service_offered()`, the AFTER-INSERT trigger that refuses
 *     a transaction on a retired service. The screen stops offering the
 *     service, so a browser cannot ask for one; the trigger is what answers a
 *     direct insert, and a direct insert is what a test has to make.
 *   - the refusal of a journal mapping the chart does not support, which is
 *     §5's "do not allow arbitrary journal formulas". The screen never offers
 *     one.
 *
 * So this file is the other half of §11.8 and §11.21, not a substitute for
 * either. Where a browser can ask the question, the browser asks it.
 *
 * ## Why the retired-service insert is built by copying a posted row
 *
 * `agency_transaction_guard` is a BEFORE trigger with a dozen rules of its
 * own: a payable provider needs its payable account, a float provider its
 * till, the amounts have to agree with the commission terms. A hand-built row
 * fails one of those long before the service guard is consulted — which is
 * exactly what the first attempt at this assertion did, and it reported the
 * wrong control. So the fixture records a real transaction while the service
 * is still offered, retires the service, and then inserts a copy of that row.
 * Everything the BEFORE guard checks is then true by construction, and the
 * only thing that has changed is the one thing under test.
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
  expectError,
  hasDatabase,
  query,
  queryOne,
  skipReason,
} from '../helpers/db';

const describeDb = hasDatabase ? describe : describe.skip;
if (!hasDatabase) {
  describe('agency service registry', () => {
    it.skip(`skipped - ${skipReason}`, () => undefined);
  });
}

describeDb('agency services as data (Phase 7 §5)', () => {
  /** The Owner. Holds `agency:providers`, which is what configures a service. */
  let owner: TestUser;
  /** A Manager. Holds `agency:provider_registration`, and must not configure. */
  let manager: TestUser;
  /** A Secretary/Treasurer. Records transactions; configures nothing. */
  let clerk: TestUser;

  let seq = 0;
  const code = (stem: string): string =>
    `${stem}_${String((process.pid % 100) * 100 + ++seq).padStart(5, '0')}`;

  /** A category with exactly the directions given. */
  async function category(directions: readonly string[], module = 'banking') {
    const name = code('svc_cat');
    const result = await asUserCommitted(owner, [
      {
        sql: `select public.register_agency_provider_category(
                $1, $2, $3, '4590', '2290', null, true, true, $4,
                'registered by the Phase 7 service-registry suite')::text as id`,
        params: [name, `Category ${name}`, module, directions],
      },
    ]);
    expect(result.ok, result.message).toBe(true);
    return name;
  }

  /** A provisional provider under a category. */
  async function provider(categoryCode: string, model = 'cash_payable') {
    const providerCode = code('SVCP').toUpperCase();
    const result = await asUserCommitted(owner, [
      {
        sql: `select public.register_agency_provider(
                $1, $2, $3, $4, 'deferred')::text as id`,
        params: [providerCode, `Provider ${providerCode}`, categoryCode, model],
      },
    ]);
    expect(result.ok, result.message).toBe(true);
    const row = await queryOne<{ id: string }>(
      `select id::text as id from public.agency_service_providers where code = $1`,
      [providerCode],
    );
    return { id: row.id, code: providerCode };
  }

  /** Register a service, returning the result rather than throwing. */
  async function registerService(opts: {
    readonly providerId: string;
    readonly code?: string;
    readonly name?: string;
    readonly direction?: string;
    readonly meter?: boolean;
    readonly account?: boolean;
    readonly customer?: boolean;
    readonly ceiling?: number | null;
    readonly as?: TestUser;
  }) {
    const serviceCode = opts.code ?? code('SVC').toUpperCase();
    const result = await asUserCommitted(opts.as ?? owner, [
      {
        sql: `select public.register_agency_transaction_type(
                $1, $2, $3, $4, $5, $6, $7, $8,
                'registered by the Phase 7 service-registry suite')::text as id`,
        params: [
          opts.providerId,
          serviceCode,
          opts.name ?? `Service ${serviceCode}`,
          opts.direction ?? 'deposit',
          opts.meter ?? false,
          opts.account ?? false,
          opts.customer ?? false,
          opts.ceiling === undefined ? 1_000_000 : opts.ceiling,
        ],
      },
    ]);
    return { result, code: serviceCode };
  }

  /**
   * A copy of one recorded transaction, with a new id, a new idempotency key
   * and a new provider reference — the three things the table holds unique —
   * and `original_id` set when the third parameter is given.
   *
   * Copying rather than building is deliberate: see this file's header.
   */
  const COPY = `insert into public.agency_transactions
     select (t).* from (
       select jsonb_populate_record(
         null::public.agency_transactions,
         to_jsonb(a) || jsonb_build_object(
           'id', gen_random_uuid(),
           'idempotency_key', $2::text,
           'provider_reference', $2::text,
           'original_id', $3::text)) as t
         from public.agency_transactions a where a.id = $1) s`;

  beforeAll(async () => {
    owner = await createTestUser('owner_admin');
    manager = await createTestUser('manager');
    clerk = await createTestUser('secretary_treasurer');
  });

  afterAll(async () => {
    await closePool();
  });

  // -------------------------------------------------------------------------
  // §11.8 — configurable, with no migration
  // -------------------------------------------------------------------------
  describe('a service is registered, revised and retired as data', () => {
    it('registers one under its provider, with the fields it asks for', async () => {
      const cat = await category(['deposit', 'withdrawal']);
      const p = await provider(cat);

      const { result, code: serviceCode } = await registerService({
        providerId: p.id,
        direction: 'withdrawal',
        meter: true,
        customer: true,
        ceiling: 400_000,
      });
      expect(result.ok, result.message).toBe(true);

      const row = await queryOne<{
        direction: string;
        meter: boolean;
        account: boolean;
        customer: boolean;
        ceiling: string;
        active: boolean;
      }>(
        `select direction, requires_meter_number as meter,
                requires_account_number as account,
                requires_customer_name as customer,
                max_single_transaction::text as ceiling, is_active as active
           from public.agency_transaction_types
          where provider_id = $1 and code = $2`,
        [p.id, serviceCode],
      );
      expect(row.direction).toBe('withdrawal');
      expect(row.meter).toBe(true);
      expect(row.account).toBe(false);
      expect(row.customer).toBe(true);
      expect(Number(row.ceiling)).toBe(400_000);
      expect(row.active).toBe(true);
    });

    it('records the registration in the audit trail', async () => {
      const cat = await category(['deposit']);
      const p = await provider(cat);
      const { result } = await registerService({ providerId: p.id });
      expect(result.ok, result.message).toBe(true);

      const events = await query<{ action: string }>(
        `select action from public.audit_log
          where action = 'agency_service_type.registered'
          order by occurred_at desc limit 1`,
      );
      expect(events.length).toBe(1);
    });

    it('revises the name and what the cashier is asked for, and nothing else', async () => {
      const cat = await category(['deposit']);
      const p = await provider(cat);
      const { result, code: serviceCode } = await registerService({
        providerId: p.id,
        meter: true,
      });
      expect(result.ok, result.message).toBe(true);

      const id = await queryOne<{ id: string }>(
        `select id::text as id from public.agency_transaction_types
          where provider_id = $1 and code = $2`,
        [p.id, serviceCode],
      );

      const revised = await asUserCommitted(owner, [
        {
          sql: `select public.revise_agency_transaction_type(
                  $1, 'Renamed at the counter', false, true, null, 'the till staff asked')`,
          params: [id.id],
        },
      ]);
      expect(revised.ok, revised.message).toBe(true);

      const row = await queryOne<{
        name: string;
        direction: string;
        code: string;
        meter: boolean;
        account: boolean;
        customer: boolean;
      }>(
        `select name, direction, code, requires_meter_number as meter,
                requires_account_number as account, requires_customer_name as customer
           from public.agency_transaction_types where id = $1`,
        [id.id],
      );
      expect(row.name).toBe('Renamed at the counter');
      // The code and the direction are what posted transactions cite and were
      // posted by. A revision cannot touch either — there is no parameter for
      // them, which is the control.
      expect(row.code).toBe(serviceCode);
      expect(row.direction).toBe('deposit');
      expect(row.meter).toBe(false);
      expect(row.account).toBe(true);
      // `null` means "leave it alone", not "false".
      expect(row.customer).toBe(false);
    });

    it('retires one, and refuses a retirement that changes nothing', async () => {
      const cat = await category(['deposit']);
      const p = await provider(cat);
      const { code: serviceCode } = await registerService({ providerId: p.id });
      const id = await queryOne<{ id: string }>(
        `select id::text as id from public.agency_transaction_types
          where provider_id = $1 and code = $2`,
        [p.id, serviceCode],
      );

      const retired = await asUserCommitted(owner, [
        {
          sql: `select public.set_agency_transaction_type_active($1, false, 'the season ended')`,
          params: [id.id],
        },
      ]);
      expect(retired.ok, retired.message).toBe(true);

      const again = await asUser(
        owner,
        `select public.set_agency_transaction_type_active($1, false, 'the season ended')`,
        [id.id],
      );
      expect(again.ok).toBe(false);
      expect(again.message).toMatch(/already/i);
    });
  });

  // -------------------------------------------------------------------------
  // §5 and §11.24 — the registry chooses among behaviours, it cannot invent one
  // -------------------------------------------------------------------------
  describe('what the registry refuses', () => {
    it('refuses a direction the provider’s category does not allow', async () => {
      const cat = await category(['deposit', 'withdrawal']);
      const p = await provider(cat);

      const { result } = await registerService({
        providerId: p.id,
        direction: 'payment',
      });
      expect(result.ok).toBe(false);
      expect(result.message).toMatch(/cannot be a payment/i);
      // And the message names what the category does allow, so the Owner can
      // see what to change rather than guess.
      expect(result.message).toMatch(/deposit/i);
      expect(result.message).toMatch(/withdrawal/i);
    });

    it('refuses a direction outside the four the ledger posts', async () => {
      const cat = await category(['deposit']);
      const p = await provider(cat);
      const { result } = await registerService({
        providerId: p.id,
        direction: 'donation',
      });
      expect(result.ok).toBe(false);
    });

    it('refuses a code shape transactions could not cite', async () => {
      const cat = await category(['deposit']);
      const p = await provider(cat);
      for (const bad of ['a', 'HAS SPACE', 'HAS-HYPHEN', 'HAS.DOT', '']) {
        const { result } = await registerService({ providerId: p.id, code: bad });
        expect(result.ok, `accepted ${bad}`).toBe(false);
      }

      // A lower-case code is not a bad shape: the function upper-cases it,
      // which is what the counter screen promises, and stores the result.
      const lower = await registerService({ providerId: p.id, code: 'lower_case' });
      expect(lower.result.ok, lower.result.message).toBe(true);
      const stored = await queryOne<{ code: string }>(
        `select code from public.agency_transaction_types
          where provider_id = $1 order by created_at desc limit 1`,
        [p.id],
      );
      expect(stored.code).toBe('LOWER_CASE');
    });

    it('refuses a second service under the same provider and code', async () => {
      const cat = await category(['deposit']);
      const p = await provider(cat);
      const first = await registerService({ providerId: p.id });
      expect(first.result.ok, first.result.message).toBe(true);

      const second = await registerService({ providerId: p.id, code: first.code });
      expect(second.result.ok).toBe(false);
    });

    it('refuses a ceiling of zero or less, and allows none at all', async () => {
      const cat = await category(['deposit']);
      const p = await provider(cat);
      for (const bad of [0, -1]) {
        const { result } = await registerService({ providerId: p.id, ceiling: bad });
        expect(result.ok, `accepted ${String(bad)}`).toBe(false);
      }
      // No ceiling is a different thing from a ceiling of nothing: it means
      // nobody has decided, and the provider cannot go live until somebody
      // does.
      const undecided = await registerService({ providerId: p.id, ceiling: null });
      expect(undecided.result.ok, undecided.result.message).toBe(true);
    });

    it('refuses a service under a retired category', async () => {
      const cat = await category(['deposit']);
      const p = await provider(cat);
      const retired = await asUserCommitted(owner, [
        {
          sql: `select public.set_agency_provider_category_active($1, false, 'withdrawn')`,
          params: [cat],
        },
      ]);
      expect(retired.ok, retired.message).toBe(true);

      const { result } = await registerService({ providerId: p.id });
      expect(result.ok).toBe(false);
    });

    it('refuses anyone without the configuring capability', async () => {
      const cat = await category(['deposit']);
      const p = await provider(cat);
      for (const user of [manager, clerk]) {
        const { result } = await registerService({ providerId: p.id, as: user });
        expect(result.ok).toBe(false);
        expect(result.code).toBe('42501');
      }
    });

    it('names no ledger account and posts no journal', async () => {
      // §5: "Do not allow arbitrary journal formulas or unrestricted account
      // mappings that could corrupt the ledger." The registry cannot, because
      // none of its three functions mentions the ledger at all — the journal
      // is still `post_journal`'s, decided by the category and the direction.
      const bodies = await query<{ name: string; src: string }>(
        `select proname as name, prosrc as src from pg_proc
          where proname in ('register_agency_transaction_type',
                            'revise_agency_transaction_type',
                            'set_agency_transaction_type_active')`,
      );
      expect(bodies.length).toBe(3);
      for (const body of bodies) {
        expect(body.src, body.name).not.toMatch(
          /ledger_account|post_journal|journal_lines/,
        );
      }
    });
  });

  // -------------------------------------------------------------------------
  // §11.21 and §11.28 — a retired service takes no new transactions, and
  // reversals of its old ones still work
  // -------------------------------------------------------------------------
  describe('a retired service, at the table', () => {
    it('refuses a new transaction and allows the reversal of an old one', async () => {
      const cat = await category(['deposit']);
      const p = await provider(cat, 'cash_payable');
      const { result, code: serviceCode } = await registerService({
        providerId: p.id,
        direction: 'deposit',
        ceiling: 500_000,
      });
      expect(result.ok, result.message).toBe(true);

      const service = await queryOne<{ id: string }>(
        `select id::text as id from public.agency_transaction_types
          where provider_id = $1 and code = $2`,
        [p.id, serviceCode],
      );

      // One real transaction, recorded while the service is still offered.
      // Everything `agency_transaction_guard` insists on is true of this row,
      // which is why the copies below reach the service guard at all.
      const branch = await queryOne<{ id: string }>(
        `select id::text as id from public.branches order by branch_code limit 1`,
      );
      const recorded = await asUserCommitted(clerk, [
        {
          sql: `select public.create_agency_transaction(
                  $1, 20000, null, '+256770012000', 'C', $2, 0,
                  null, null, null, $2, null, null, $3)::text as id`,
          params: [service.id, code('REF').toUpperCase(), branch.id],
        },
      ]);
      expect(recorded.ok, recorded.message).toBe(true);
      const original = (recorded.rows[0] as { id: string }).id;

      const retired = await asUserCommitted(owner, [
        {
          sql: `select public.set_agency_transaction_type_active($1, false, 'the season ended')`,
          params: [service.id],
        },
      ]);
      expect(retired.ok, retired.message).toBe(true);

      // A new transaction on the retired service, as a copy of the one that
      // was accepted. Only the service's state has changed.
      //
      // Run as the schema owner rather than through `asUser`, because no
      // signed-in role may insert into this table at all — it is written by
      // `create_agency_transaction` and nothing else, which is itself a
      // control. That is why the browser suite cannot ask this question and
      // this file can: the trigger is the backstop for a writer that has
      // already got past the grants, and the only way to be that writer here
      // is to be the owner.
      const refused = await expectError(COPY, [
        original,
        code('REF2').toUpperCase(),
        null,
      ]);
      expect(refused).not.toBeNull();
      expect(refused?.message ?? '').toMatch(/retired|no longer offered|takes no new/i);
      // And the message says what to do about it rather than only that it
      // cannot be done.
      expect(refused?.message ?? '').toMatch(/unaffected|still offered|authorized user/i);

      // The reversal of the transaction already recorded is not a new
      // transaction, and the guard lets it through: §11.28. A control that
      // blocked it would strand the money.
      const reversal = await expectError(COPY, [
        original,
        code('REV').toUpperCase(),
        original,
      ]);
      expect(reversal === null ? 'accepted' : reversal.message).toBe('accepted');
    });
  });

  // -------------------------------------------------------------------------
  // The register the screens read
  // -------------------------------------------------------------------------
  describe('agency_service_register', () => {
    it('joins each service to its provider and its category’s directions', async () => {
      const cat = await category(['deposit', 'withdrawal']);
      const p = await provider(cat);
      const { result, code: serviceCode } = await registerService({
        providerId: p.id,
        direction: 'withdrawal',
      });
      expect(result.ok, result.message).toBe(true);

      const row = await queryOne<{
        provider_code: string;
        category_code: string;
        allowed: string;
        posted: string;
      }>(
        `select provider_code, category_code,
                allowed_directions::text as allowed, posted_transactions::text as posted
           from public.agency_service_register
          where code = $1`,
        [serviceCode],
      );
      expect(row.provider_code).toBe(p.code);
      expect(row.category_code).toBe(cat);
      expect(row.allowed).toContain('withdrawal');
      expect(Number(row.posted)).toBe(0);
    });
  });
});

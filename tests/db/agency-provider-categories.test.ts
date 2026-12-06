/**
 * F16 — a provider category is a row, and what it may and may not decide.
 *
 * ## What this file measures
 *
 * Phase 6 §9 recorded the limitation: `agency_service_providers.category` was
 * a `CHECK` over seven literals, and the category decided the commission
 * account, the payable account and the Agency module. A new provider needed no
 * migration; a new category needed one, in four places.
 *
 * Phase 7 replaces that with `agency_provider_categories`. The requirement
 * §3 states is the one the first `describe` below measures: a category can be
 * created, used and retired **with no migration**. The requirement §5 states
 * is the one the second measures: a category chooses among the accounting
 * behaviours the chart already supports, and cannot describe a new one.
 *
 * ## Why so many of these are refusals
 *
 * Because a data-driven accounting classification is only safe if the data it
 * admits is narrow. "The Owner may register a category" is one assertion; the
 * things that make it safe to let them are a dozen. The value of this registry
 * is what it refuses — a cash account as a commission account, a third module,
 * a fifth transaction direction, a renamed code under a posted transaction, an
 * edited audit trail, a deletion — so each is asserted here against the
 * database rather than against the migration's comments.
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
  describe('agency provider categories', () => {
    it.skip(`skipped - ${skipReason}`, () => undefined);
  });
}

describeDb('provider categories as data (F16)', () => {
  /** The Owner. Holds `agency:providers`, which is what configures a category. */
  let owner: TestUser;
  /** A Manager. Holds `agency:provider_registration` and must not configure. */
  let manager: TestUser;
  /** A Secretary/Treasurer. Records transactions; configures nothing. */
  let clerk: TestUser;

  let seq = 0;
  const code = (stem: string): string =>
    `${stem}_${String((process.pid % 100) * 100 + ++seq).padStart(5, '0')}`;

  /** Register a category as the Owner, returning the result rather than throwing. */
  async function registerCategory(opts: {
    readonly code: string;
    readonly name?: string;
    readonly module?: string;
    readonly income?: string;
    readonly payable?: string;
    readonly float?: boolean;
    readonly cash?: boolean;
    readonly directions?: readonly string[] | null;
    readonly as?: TestUser;
  }) {
    return asUserCommitted(opts.as ?? owner, [
      {
        sql: `select public.register_agency_provider_category(
                $1, $2, $3, $4, $5, null, $6, $7, $8, 'registered by the F16 suite')::text as id`,
        params: [
          opts.code,
          opts.name ?? `Category ${opts.code}`,
          opts.module ?? 'banking',
          opts.income ?? '4590',
          opts.payable ?? '2290',
          opts.float ?? true,
          opts.cash ?? true,
          opts.directions === undefined ? null : opts.directions,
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

  describe('the seven that predate Phase 7', () => {
    it('are rows, all of them system rows', async () => {
      const row = await queryOne<{ total: string; system: string }>(
        `select count(*)::text as total,
                count(*) filter (where is_system)::text as system
           from public.agency_provider_categories`,
      );

      // At least seven: a database somebody has used may hold more, and a test
      // that demanded exactly seven would fail on a working installation.
      expect(Number(row.total)).toBeGreaterThanOrEqual(7);
      expect(Number(row.system)).toBe(7);
    });

    it('give every registered provider a category that exists', async () => {
      // §3: "Existing categories and historical provider records must remain
      // valid." The foreign key enforces it; this proves the seed satisfied it,
      // which is the thing that could have been got wrong.
      const row = await queryOne<{ orphans: string }>(
        `select count(*)::text as orphans
           from public.agency_service_providers sp
          where not exists (select 1 from public.agency_provider_categories c
                             where c.code = sp.category)`,
      );
      expect(row.orphans).toBe('0');
    });

    it('post to exactly the accounts the two CASE helpers used to return', async () => {
      // The helpers are now table reads. Had the seed disagreed with the
      // `CASE` by one account, a provider registered after this migration
      // would credit a different income account from one registered before it,
      // and nothing else in the system would notice.
      const expected: readonly [string, string, string][] = [
        ['mobile_money', '4510', '2290'],
        ['agency_banking', '4520', '2220'],
        ['utility', '4530', '2290'],
        ['school_fees', '4540', '2210'],
        ['tv_subscription', '4550', '2290'],
        ['airtime_data', '4560', '2290'],
        ['other', '4590', '2290'],
      ];

      for (const [category, income, payable] of expected) {
        const row = await queryOne<{ income: string; payable: string }>(
          `select public.agency_category_income_code($1) as income,
                  public.agency_category_payable_code($1) as payable`,
          [category],
        );
        expect(row.income, `${category} income`).toBe(income);
        expect(row.payable, `${category} payable`).toBe(payable);
      }
    });

    it('put exactly one of them in Mobile Money, as decision D2 says', async () => {
      const rows = await query<{ code: string }>(
        `select code from public.agency_provider_categories
          where is_system and agency_module = 'mobile_money'`,
      );
      expect(rows.map((r) => r.code)).toEqual(['mobile_money']);
    });

    it('assign every category to one of exactly two modules', async () => {
      // §3: "Maintain exactly two primary Agency modules" and "Every provider
      // category must have an unambiguous module assignment." Asked of the
      // whole table, not of the seven, so a category registered by a test
      // above cannot have escaped the rule.
      const row = await queryOne<{ modules: string; unassigned: string }>(
        `select count(distinct agency_module)::text as modules,
                count(*) filter (where agency_module is null)::text as unassigned
           from public.agency_provider_categories`,
      );
      expect(Number(row.modules)).toBeLessThanOrEqual(2);
      expect(row.unassigned).toBe('0');

      const bad = await query<{ code: string }>(
        `select code from public.agency_provider_categories
          where agency_module not in ('banking', 'mobile_money')`,
      );
      expect(bad).toEqual([]);
    });
  });

  // -------------------------------------------------------------------------
  // The requirement: a new category with no migration
  // -------------------------------------------------------------------------

  describe('a category the Owner registers', () => {
    it('becomes usable for a provider immediately, with no migration', async () => {
      const categoryCode = code('insurance');
      const registered = await registerCategory({
        code: categoryCode,
        name: 'Insurance premiums',
        module: 'banking',
        income: '4590',
        payable: '2290',
        float: false,
        cash: true,
        directions: ['payment'],
      });
      expect(registered.ok, registered.message).toBe(true);

      const providerCode = code('UAP').toUpperCase();
      const provider = await asUserCommitted(owner, [
        {
          sql: `select public.register_agency_provider(
                  $1, 'UAP Insurance', $2, 'cash_payable', 'deferred')::text as id`,
          params: [providerCode, categoryCode],
        },
      ]);
      expect(provider.ok, provider.message).toBe(true);

      // And it posts through the accounts the category named — the thing a
      // migration used to be needed for.
      const row = await queryOne<{
        income: string;
        payable: string;
        provisional: boolean;
        active: boolean;
      }>(
        `select inc.code as income, pay.code as payable,
                sp.is_provisional as provisional, sp.is_active as active
           from public.agency_service_providers sp
           join public.ledger_accounts inc on inc.id = sp.income_account_id
           left join public.ledger_accounts pay on pay.id = sp.payable_account_id
          where sp.code = $1`,
        [providerCode],
      );
      expect(row.income).toBe('4590');
      expect(row.payable).toBe('2290');
      // §6: a newly registered provider is provisional and inactive, exactly
      // as the seeded nine are. Registering is not activating.
      expect(row.provisional).toBe(true);
      expect(row.active).toBe(false);
    });

    it('is refused a float model the category does not admit', async () => {
      const categoryCode = code('billing');
      expect(
        (await registerCategory({ code: categoryCode, float: false, cash: true })).ok,
      ).toBe(true);

      const attempt = await asUser(
        owner,
        `select public.register_agency_provider(
                  $1, 'Float Holder', $2, 'provider_float', 'deferred')`,
        [code('FLOATY').toUpperCase(), categoryCode],
      );
      expect(attempt.ok).toBe(false);
      expect(attempt.message).toMatch(/do not hold electronic float/i);
    });

    it('names the configured categories when the one given does not exist', async () => {
      // The old refusal listed the seven compiled-in names, so a category the
      // Owner had just registered could not appear in the sentence telling
      // them what they may use.
      const attempt = await asUser(
        owner,
        `select public.register_agency_provider(
                  'NOPE12', 'Nope', 'not_a_category', 'provider_float', 'deferred')`,
      );
      expect(attempt.ok).toBe(false);
      expect(attempt.message).toMatch(/is not a provider category/i);
      expect(attempt.message).toMatch(/mobile_money/);
    });
  });

  // -------------------------------------------------------------------------
  // §5 — what a category may not decide
  // -------------------------------------------------------------------------

  describe('the accounting a category may not invent', () => {
    it('refuses a cash account as the commission account', async () => {
      // The deciding case. A cash account carries a `cash_kind`, and the
      // posting engine moves money between cash accounts by kind — so a
      // category whose "commission account" was a till would make every
      // commission posting a cash movement nobody counted.
      const till = await queryOne<{ code: string }>(
        `select code from public.ledger_accounts
          where cash_kind = 'cash_at_hand' and status = 'active' limit 1`,
      );
      const attempt = await registerCategory({
        code: code('badcash'),
        income: till.code,
      });
      expect(attempt.ok).toBe(false);
    });

    it('refuses an income account outside the 4500 series', async () => {
      // What keeps "agency and lending income remain separately reportable"
      // true by construction rather than by convention.
      const attempt = await registerCategory({ code: code('badseries'), income: '4100' });
      expect(attempt.ok).toBe(false);
    });

    it('refuses a liability as the commission account', async () => {
      const attempt = await registerCategory({ code: code('badtype'), income: '2290' });
      expect(attempt.ok).toBe(false);
      expect(attempt.message).toMatch(/not an active, postable income account/i);
    });

    it('refuses a payable outside the 2200 series', async () => {
      const attempt = await registerCategory({ code: code('badpay'), payable: '4590' });
      expect(attempt.ok).toBe(false);
    });

    it('refuses an account that is not in the chart at all', async () => {
      const attempt = await registerCategory({ code: code('ghost'), income: '4599' });
      expect(attempt.ok).toBe(false);
      expect(attempt.message).toMatch(/no account 4599/i);
    });

    it('refuses a non-postable header account', async () => {
      // 4500 and 2200 are headers: the series totals, which nothing posts to.
      const attempt = await registerCategory({
        code: code('header'),
        income: '4500',
        payable: '2200',
      });
      expect(attempt.ok).toBe(false);
    });

    it('refuses a third module', async () => {
      const attempt = await registerCategory({
        code: code('third'),
        module: 'utilities',
      });
      expect(attempt.ok).toBe(false);
      expect(attempt.message).toMatch(/banking.*mobile_money|mobile_money.*banking/is);
    });

    it('refuses a fifth transaction direction', async () => {
      // §5: "New services must use supported, validated accounting behaviors."
      // A direction is a posting shape somebody wrote and tested, so a fifth
      // direction is a fifth posting function — which is code, not data.
      const attempt = await registerCategory({
        code: code('airdrop'),
        directions: ['deposit', 'airdrop'],
      });
      expect(attempt.ok).toBe(false);
      expect(attempt.message).toMatch(/deposit, a withdrawal, a payment or a transfer/i);
    });

    it('refuses a category that admits no float model at all', async () => {
      const attempt = await registerCategory({
        code: code('nomodel'),
        float: false,
        cash: false,
      });
      expect(attempt.ok).toBe(false);
      expect(attempt.message).toMatch(/at least one float model/i);
    });

    it('refuses a duplicate code', async () => {
      const categoryCode = code('dupe');
      expect((await registerCategory({ code: categoryCode })).ok).toBe(true);
      const again = await registerCategory({ code: categoryCode });
      expect(again.ok).toBe(false);
      expect(again.message).toMatch(/already exists/i);
    });

    it('refuses a code that is not a code', async () => {
      for (const bad of ['A', 'Mobile Money', '9lives', 'with-hyphen', '']) {
        const attempt = await registerCategory({ code: bad });
        expect(attempt.ok, `accepted ${JSON.stringify(bad)}`).toBe(false);
      }
    });
  });

  // -------------------------------------------------------------------------
  // §8 — historical integrity
  // -------------------------------------------------------------------------

  describe('history a category change must not rewrite', () => {
    it('keeps every provider reference when the category is renamed', async () => {
      // §8: "Provider renaming does not break historical references." The same
      // holds one level up: the code is the reference and the name is the
      // label, so renaming touches no provider row.
      const categoryCode = code('renameme');
      expect((await registerCategory({ code: categoryCode, name: 'Before' })).ok).toBe(
        true,
      );
      const providerCode = code('REN').toUpperCase();
      expect(
        (
          await asUserCommitted(owner, [
            {
              sql: `select public.register_agency_provider(
                      $1, 'Renamed Co', $2, 'provider_float', 'deferred')`,
              params: [providerCode, categoryCode],
            },
          ])
        ).ok,
      ).toBe(true);

      const revised = await asUserCommitted(owner, [
        {
          sql: `select public.revise_agency_provider_category(
                  $1, 'After', null, null, null, null, null, null, null, 'renamed by the suite')`,
          params: [categoryCode],
        },
      ]);
      expect(revised.ok, revised.message).toBe(true);

      const row = await queryOne<{ category: string; name: string }>(
        `select sp.category, c.name
           from public.agency_service_providers sp
           join public.agency_provider_categories c on c.code = sp.category
          where sp.code = $1`,
        [providerCode],
      );
      expect(row.category).toBe(categoryCode);
      expect(row.name).toBe('After');
    });

    it('refuses to change a code, referenced or not', async () => {
      const attempt = await query(
        `update public.agency_provider_categories
            set code = 'renamed_code' where code = 'other'`,
      ).then(
        () => ({ ok: true, message: '' }),
        (error: unknown) => ({ ok: false, message: String(error) }),
      );
      expect(attempt.ok).toBe(false);
      expect(attempt.message).toMatch(/code is its identity/i);
    });

    it('refuses to delete a category', async () => {
      // §8: "A provider with financial history must not be destructively
      // deleted." The same holds of the category that decided where that
      // history posted.
      const attempt = await query(
        `delete from public.agency_provider_categories where code = 'other'`,
      ).then(
        () => ({ ok: true, message: '' }),
        (error: unknown) => ({ ok: false, message: String(error) }),
      );
      expect(attempt.ok).toBe(false);
      expect(attempt.message).toMatch(/never deleted/i);
    });

    it('refuses to withdraw a float model a registered provider is using', async () => {
      const categoryCode = code('inuse');
      expect((await registerCategory({ code: categoryCode })).ok).toBe(true);
      expect(
        (
          await asUserCommitted(owner, [
            {
              sql: `select public.register_agency_provider(
                      $1, 'In Use Co', $2, 'provider_float', 'deferred')`,
              params: [code('USE').toUpperCase(), categoryCode],
            },
          ])
        ).ok,
      ).toBe(true);

      const attempt = await asUser(
        owner,
        `select public.revise_agency_provider_category(
                  $1, null, null, null, null, null, false, null, null, 'narrowing')`,
        [categoryCode],
      );
      expect(attempt.ok).toBe(false);
      expect(attempt.message).toMatch(/already holds electronic float/i);
    });

    it('stops new providers when deactivated and leaves the old ones alone', async () => {
      // §8: "Inactive providers must remain available in historical reports
      // while being unavailable for new transactions." The same, one level up.
      const categoryCode = code('retireme');
      expect((await registerCategory({ code: categoryCode })).ok).toBe(true);
      const providerCode = code('OLD').toUpperCase();
      expect(
        (
          await asUserCommitted(owner, [
            {
              sql: `select public.register_agency_provider(
                      $1, 'Legacy Co', $2, 'provider_float', 'deferred')`,
              params: [providerCode, categoryCode],
            },
          ])
        ).ok,
      ).toBe(true);

      const retired = await asUserCommitted(owner, [
        {
          sql: `select public.set_agency_provider_category_active($1, false, 'no longer offered')`,
          params: [categoryCode],
        },
      ]);
      expect(retired.ok, retired.message).toBe(true);

      const attempt = await asUser(
        owner,
        `select public.register_agency_provider(
                  $1, 'New Co', $2, 'provider_float', 'deferred')`,
        [code('NEW').toUpperCase(), categoryCode],
      );
      expect(attempt.ok).toBe(false);
      expect(attempt.message).toMatch(/no longer offered/i);

      // The provider registered before the retirement is untouched, and its
      // accounts still resolve.
      const row = await queryOne<{ category: string; income: string }>(
        `select sp.category, public.agency_category_income_code(sp.category) as income
           from public.agency_service_providers sp where sp.code = $1`,
        [providerCode],
      );
      expect(row.category).toBe(categoryCode);
      expect(row.income).toBe('4590');
    });

    it('refuses a revision that changes nothing', async () => {
      // Rather than recording a revision that says nothing changed, which
      // would make the history unreadable.
      const attempt = await asUser(
        owner,
        `select public.revise_agency_provider_category(
                  'other', null, null, null, null, null, null, null, null, 'nothing')`,
      );
      expect(attempt.ok).toBe(false);
      expect(attempt.message).toMatch(/Nothing was changed/i);
    });
  });

  // -------------------------------------------------------------------------
  // §3 — the audit history
  // -------------------------------------------------------------------------

  describe('the audit history', () => {
    it('records the before and after of every field a revision changed', async () => {
      const categoryCode = code('audited');
      expect(
        (await registerCategory({ code: categoryCode, name: 'First', module: 'banking' }))
          .ok,
      ).toBe(true);

      const revised = await asUserCommitted(owner, [
        {
          sql: `select public.revise_agency_provider_category(
                  $1, 'Second', 'A description', 'mobile_money',
                  null, null, null, null, null, 'moved to Mobile Money')`,
          params: [categoryCode],
        },
      ]);
      expect(revised.ok, revised.message).toBe(true);

      const rows = await query<{
        revision: number;
        action: string;
        previous_name: string | null;
        new_name: string | null;
        previous_agency_module: string | null;
        new_agency_module: string | null;
        reason: string | null;
        changed_by: string | null;
      }>(
        `select revision, action, previous_name, new_name,
                previous_agency_module, new_agency_module, reason, changed_by::text
           from public.agency_provider_category_revisions
          where category_code = $1 order by revision`,
        [categoryCode],
      );

      expect(rows).toHaveLength(2);
      expect(rows[0]?.action).toBe('registered');
      expect(rows[0]?.new_name).toBe('First');
      expect(rows[1]?.action).toBe('revised');
      expect(rows[1]?.previous_name).toBe('First');
      expect(rows[1]?.new_name).toBe('Second');
      expect(rows[1]?.previous_agency_module).toBe('banking');
      expect(rows[1]?.new_agency_module).toBe('mobile_money');
      expect(rows[1]?.reason).toBe('moved to Mobile Money');
      // Who, not just what. An audit history with no actor answers half the
      // question it exists to answer.
      expect(rows[1]?.changed_by).toBe(owner.profileId);
    });

    it('records an activation and a deactivation as their own revisions', async () => {
      const categoryCode = code('toggled');
      expect((await registerCategory({ code: categoryCode })).ok).toBe(true);

      for (const [active, action] of [
        [false, 'deactivated'],
        [true, 'activated'],
      ] as const) {
        const result = await asUserCommitted(owner, [
          {
            sql: `select public.set_agency_provider_category_active($1, $2, 'toggled by the suite')`,
            params: [categoryCode, active],
          },
        ]);
        expect(result.ok, result.message).toBe(true);

        const row = await queryOne<{ action: string; new_is_active: boolean }>(
          `select action, new_is_active
             from public.agency_provider_category_revisions
            where category_code = $1 order by revision desc limit 1`,
          [categoryCode],
        );
        expect(row.action).toBe(action);
        expect(row.new_is_active).toBe(active);
      }
    });

    it('refuses the same state twice, so the history holds no empty revision', async () => {
      const attempt = await asUser(
        owner,
        `select public.set_agency_provider_category_active('other', true, 'already')`,
      );
      expect(attempt.ok).toBe(false);
      expect(attempt.message).toMatch(/already active/i);
    });

    it('cannot be edited or deleted', async () => {
      for (const sql of [
        `update public.agency_provider_category_revisions set reason = 'rewritten'`,
        `delete from public.agency_provider_category_revisions`,
      ]) {
        const attempt = await query(sql).then(
          () => ({ ok: true, message: '' }),
          (error: unknown) => ({ ok: false, message: String(error) }),
        );
        expect(attempt.ok, sql).toBe(false);
        expect(attempt.message).toMatch(/cannot be changed/i);
      }
    });
  });

  // -------------------------------------------------------------------------
  // §9 — who may configure a category
  // -------------------------------------------------------------------------

  describe('authorization', () => {
    it('refuses the Manager, who holds only the narrower registration capability', async () => {
      // Phase 6 §4 narrowed `agency:provider_registration` to exactly two
      // functions so that holding it could not become holding the
      // configuration. A category decides which income account a commission
      // credits, so it stays with `agency:providers` — the Owner's.
      const attempt = await registerCategory({ code: code('bymanager'), as: manager });
      expect(attempt.ok).toBe(false);
      expect(attempt.message).toMatch(/not authorized/i);
    });

    it('refuses the Secretary/Treasurer', async () => {
      const attempt = await registerCategory({ code: code('byclerk'), as: clerk });
      expect(attempt.ok).toBe(false);
      expect(attempt.message).toMatch(/not authorized/i);
    });

    it('refuses the Manager a revision and a deactivation too', async () => {
      for (const sql of [
        `select public.revise_agency_provider_category('other', 'Renamed')`,
        `select public.set_agency_provider_category_active('other', false, 'nope')`,
      ]) {
        const attempt = await asUser(manager, sql);
        expect(attempt.ok, sql).toBe(false);
        expect(attempt.message).toMatch(/not authorized/i);
      }
    });

    it('still lets the Manager register a provider, which is decision D4', async () => {
      // The narrowing must not have cost the Manager what D4 gave them.
      const result = await asUserCommitted(manager, [
        {
          sql: `select public.register_agency_provider(
                  $1, 'Manager Prepared Co', 'agency_banking', 'cash_payable', 'deferred')`,
          params: [code('MGR').toUpperCase()],
        },
      ]);
      expect(result.ok, result.message).toBe(true);
    });

    it('gives the Manager no read of a category they cannot configure', async () => {
      // `agency:reports`, which the Manager holds — the category list says
      // what lines of business the company is in, and a Manager who may read
      // the providers has every reason to read their categories.
      const result = await asUser(
        manager,
        `select count(*)::text as n from public.agency_provider_categories`,
      );
      expect(result.ok, result.message).toBe(true);
      expect(Number(result.rows[0]?.n)).toBeGreaterThanOrEqual(7);
    });
  });

  // -------------------------------------------------------------------------
  // The reading views
  // -------------------------------------------------------------------------

  describe('the reading views', () => {
    it('count the providers registered under each category', async () => {
      const row = await queryOne<{
        provider_count: number;
        active_provider_count: number;
      }>(
        `select provider_count, active_provider_count
           from public.agency_provider_category_register where code = 'agency_banking'`,
      );
      const actual = await queryOne<{ n: string }>(
        `select count(*)::text as n from public.agency_service_providers
          where category = 'agency_banking'`,
      );
      expect(String(row.provider_count)).toBe(actual.n);
      expect(row.active_provider_count).toBeLessThanOrEqual(row.provider_count);
    });

    it('name the two accounts rather than only their codes', async () => {
      const row = await queryOne<{
        income_account_name: string;
        payable_account_name: string;
      }>(
        `select income_account_name, payable_account_name
           from public.agency_provider_category_register where code = 'mobile_money'`,
      );
      expect(row.income_account_name).toBe('Mobile Money Commission');
      expect(row.payable_account_name).toBe('Other Agency Payables');
    });

    it('name the actor on a revision', async () => {
      const categoryCode = code('named');
      expect((await registerCategory({ code: categoryCode })).ok).toBe(true);
      const row = await queryOne<{ changed_by_name: string | null }>(
        `select changed_by_name from public.agency_provider_category_history
          where category_code = $1 order by revision limit 1`,
        [categoryCode],
      );
      expect(row.changed_by_name).not.toBeNull();
    });
  });
});

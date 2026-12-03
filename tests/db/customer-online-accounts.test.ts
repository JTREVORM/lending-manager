import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  asServiceRole,
  asUser,
  asUserCommitted,
  asUserScript,
  createTestUser,
  deleteTestUsers,
  type TestUser,
} from '../helpers/auth-fixtures';
import { closePool, hasDatabase, query, queryOne, skipReason } from '../helpers/db';

/**
 * Customer online accounts, attacked.
 *
 * Polytos Phase 3 gives the Secretary/Treasurer and the Manager two
 * capabilities they did not have: `clients:create_login` and
 * `clients:manage_login`. Each creates or changes an authentication identity,
 * which is the most dangerous kind of power to widen — the client's
 * authorization is explicit about the line it must not cross:
 *
 *   > They must not gain permission to create privileged staff accounts or
 *   > assign administrative roles through this functionality.
 *
 * The whole of that guarantee rests on two things: the role is a **literal**
 * inside `provision_client_portal_account()`, and every management path
 * consults `is_customer_login_profile()`, which no staff profile can satisfy.
 *
 * So this file does not check that the happy path works and stop. Most of its
 * length is spent trying to reach a staff account from a counter session:
 * directly, through each function, and with the announcement GUCs set by hand.
 *
 * ## Which helper proves which thing, because it matters here
 *
 * Three of these helpers were used wrongly in a first draft, and each mistake
 * made a test pass or fail for the wrong reason. The rule that came out of it:
 *
 *   - **`asUser` / `asUserScript`** switch to the `authenticated` role, so Row
 *     Level Security applies. They are the only way to prove a policy refuses
 *     something — and they roll back, so nothing can be observed afterwards.
 *   - **`asUserCommitted`** sets the JWT subject without switching role, so
 *     the session resolves to a named profile (every capability check and
 *     every audit trigger applies) but RLS does not. It is the only way to
 *     write state a later read can see, and it is what the happy-path tests
 *     use. It proves *function* authorization, never policy authorization.
 *   - **`query`** runs as the table owner and sees everything. Verification
 *     reads go through it, because a Secretary cannot read a customer's
 *     profile row at all — a verification read performed as the Secretary
 *     comes back empty, which looks exactly like a failed write.
 *
 * And where a policy filters the target row rather than a trigger raising, the
 * statement **succeeds and affects nothing**. Asserting an error message there
 * would be asserting a trigger the statement never reached, and would keep
 * passing if that trigger were deleted. Those tests assert `rowCount`.
 */
const describeDb = hasDatabase ? describe : describe.skip;

if (!hasDatabase) {
  describe('customer online accounts suite', () => {
    it.skip(`skipped — ${skipReason}`, () => undefined);
  });
}

let clientSequence = 0;

/**
 * A customer with no portal login.
 *
 * The phone shares `createTestUser`'s `+2567000` prefix on purpose, so
 * `deleteTestUsers()` clears the profiles these customers are given. The
 * suffix is offset into a band that helper cannot reach: it numbers from
 * `(pid % 100) * 1000 + <small sequence>`, so starting at +900 collides only
 * after nine hundred staff fixtures in one process.
 */
async function makeClient(): Promise<{ id: string; phone: string }> {
  clientSequence += 1;
  const suffix = String(
    (process.pid % 100) * 1000 + 900 + (clientSequence % 100),
  ).padStart(5, '0');
  const phone = `+2567000${suffix}`;

  const row = await queryOne<{ id: string }>(
    `insert into public.clients
       (full_name, sex, date_of_birth, phone, occupation, village_area, district)
     values ($1, 'female', '1990-04-04', $2, 'Trader', 'Nakawa', 'Kampala')
     returning id`,
    [`Customer ${suffix}`, phone],
  );

  return { id: row.id, phone };
}

/** Provision an account for a customer, as a named officer, and commit it. */
async function provision(
  officer: TestUser,
  client: { id: string; phone: string },
): Promise<void> {
  const result = await asUserCommitted(officer, [
    {
      sql: `select public.provision_client_portal_account($1, $2)`,
      params: [client.id, client.phone],
    },
  ]);

  // Fail loudly here rather than letting a later assertion report a confusing
  // absence: a fixture that silently did not provision makes every following
  // expectation lie about what it tested.
  expect(result.ok, `provisioning failed: ${result.message ?? ''}`).toBe(true);
}

/**
 * Clear the forced-change flag on an account, as the database's own trusted
 * path does.
 *
 * Two statements on one connection rather than one `query()` call: a
 * multi-command string with parameters is not something PostgreSQL will accept
 * as a prepared statement, and `set_config(..., true)` is transaction-local, so
 * the UPDATE has to run on the same connection inside the same transaction.
 */
async function settlePassword(profileId: string | null): Promise<void> {
  const { getClient } = await import('../helpers/db');
  const client = await getClient();

  try {
    await client.query('begin');
    await client.query(`select set_config('app.completing_password_change', 'on', true)`);
    await client.query(
      `update public.profiles set must_change_password = false where id = $1`,
      [profileId],
    );
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

interface Counts {
  readonly clients: number;
  readonly loans: number;
  readonly payments: number;
  readonly savings: number;
  readonly memberships: number;
  readonly installments: number;
}

interface AccountRow {
  readonly profile_id: string | null;
  readonly status: string | null;
  readonly must_change_password: boolean | null;
  readonly password_set_at: Date | null;
  readonly phone: string | null;
  readonly full_name: string | null;
  readonly auth_user_id: string | null;
  readonly roles: string | null;
  readonly granted_by: string | null;
}

/** The profile a customer's account was given, read as the owner. */
async function accountFor(clientId: string): Promise<AccountRow> {
  return queryOne<AccountRow>(
    `select c.profile_id,
            p.status,
            p.must_change_password,
            p.password_set_at,
            p.phone,
            p.full_name,
            p.auth_user_id,
            (select string_agg(ur.role_key, ',' order by ur.role_key)
               from public.user_roles ur where ur.profile_id = p.id) as roles,
            (select ur.granted_by from public.user_roles ur
              where ur.profile_id = p.id limit 1) as granted_by
       from public.clients c
       left join public.profiles p on p.id = c.profile_id
      where c.id = $1`,
    [clientId],
  );
}

describeDb('customer online accounts', () => {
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
  describe('the capability grants, and what they left alone', () => {
    it('gives both new capabilities to the counter, the Manager and the Owner', async () => {
      const rows = await query<{ role_key: string; permission_key: string }>(
        `select role_key, permission_key from public.role_permissions
          where permission_key in ('clients:create_login', 'clients:manage_login')
          order by permission_key, role_key`,
      );

      expect(rows.map((row) => `${row.permission_key}/${row.role_key}`)).toEqual([
        'clients:create_login/manager',
        'clients:create_login/owner_admin',
        'clients:create_login/secretary_treasurer',
        'clients:manage_login/manager',
        'clients:manage_login/owner_admin',
        'clients:manage_login/secretary_treasurer',
      ]);
    });

    it('gives a borrower neither', async () => {
      const row = await queryOne<{ held: number }>(
        `select count(*)::int as held from public.role_permissions
          where role_key = 'client'
            and permission_key in ('clients:create_login', 'clients:manage_login')`,
      );

      expect(row.held).toBe(0);
    });

    it('leaves every staff administration capability exactly where it was', async () => {
      // The point of the whole design. If this test ever fails, the counter has
      // been handed staff administration and Phase 3 has broken its own
      // central promise.
      const rows = await query<{ role_key: string; permission_key: string }>(
        `select role_key, permission_key from public.role_permissions
          where permission_key in (
            'users:create', 'users:assign_role',
            'users:reset_password', 'users:disable',
            'clients:link_auth'
          )
          order by permission_key, role_key`,
      );

      expect(rows.map((row) => `${row.permission_key}/${row.role_key}`)).toEqual([
        'clients:link_auth/owner_admin',
        'users:assign_role/owner_admin',
        'users:create/owner_admin',
        'users:disable/owner_admin',
        'users:reset_password/owner_admin',
      ]);
    });
  });

  // -------------------------------------------------------------------------
  describe('is_customer_login_profile — the narrowing predicate', () => {
    it('refuses every staff profile', async () => {
      for (const staff of [owner, manager, secretary]) {
        const row = await queryOne<{ ok: boolean }>(
          `select public.is_customer_login_profile($1) as ok`,
          [staff.profileId],
        );

        expect(row.ok, `${staff.role} passed the predicate`).toBe(false);
      }
    });

    it('refuses a client-role profile that is linked to no customer', async () => {
      // `borrower` holds the client role but no client record points at it.
      const row = await queryOne<{ ok: boolean }>(
        `select public.is_customer_login_profile($1) as ok`,
        [borrower.profileId],
      );

      expect(row.ok).toBe(false);
    });

    it('refuses a null profile rather than answering true by vacuity', async () => {
      const row = await queryOne<{ ok: boolean }>(
        `select public.is_customer_login_profile(null) as ok`,
      );

      expect(row.ok).toBe(false);
    });

    it('admits a provisioned customer login', async () => {
      const client = await makeClient();
      await provision(secretary, client);

      const account = await accountFor(client.id);
      const row = await queryOne<{ ok: boolean }>(
        `select public.is_customer_login_profile($1) as ok`,
        [account.profile_id],
      );

      expect(row.ok).toBe(true);
    });
  });

  // -------------------------------------------------------------------------
  describe('provisioning, by a Secretary/Treasurer', () => {
    it('creates the profile, pins it to the client role, and links the customer', async () => {
      const client = await makeClient();
      await provision(secretary, client);

      const account = await accountFor(client.id);

      expect(account.profile_id).not.toBeNull();
      expect(account.phone).toBe(client.phone);
      expect(account.status).toBe('active');
      expect(account.roles).toBe('client');

      // Born needing a password change, so the account resolves to no identity
      // at all until its holder replaces what the officer typed.
      expect(account.must_change_password).toBe(true);

      // No authentication identity yet. There is no SQL path to one; the
      // application links it with the Admin API.
      expect(account.auth_user_id).toBeNull();

      // Attribution. The reason these functions run as the caller rather than
      // as service_role: an audit trail that cannot name the officer is not one.
      expect(account.granted_by).toBe(secretary.profileId);
    });

    it('works for a Manager and for the Owner too', async () => {
      for (const officer of [manager, owner]) {
        const client = await makeClient();
        await provision(officer, client);

        const account = await accountFor(client.id);
        expect(account.roles, `${officer.role} could not provision`).toBe('client');
        expect(account.granted_by).toBe(officer.profileId);
      }
    });

    it('takes the customer’s own name when none is supplied', async () => {
      const client = await makeClient();
      await provision(secretary, client);

      const account = await accountFor(client.id);
      const row = await queryOne<{ full_name: string }>(
        `select full_name from public.clients where id = $1`,
        [client.id],
      );

      expect(account.full_name).toBe(row.full_name);
    });

    it('records the creation in the audit trail, against the officer and not “system”', async () => {
      const client = await makeClient();
      await provision(secretary, client);

      const account = await accountFor(client.id);
      const row = await queryOne<{ actor_profile_id: string; actor_label: string }>(
        `select actor_profile_id, actor_label from public.audit_log
          where action = 'user.created' and entity_id = $1`,
        [account.profile_id],
      );

      expect(row.actor_profile_id).toBe(secretary.profileId);
      expect(row.actor_label).toBe(secretary.fullName);
    });
  });

  // -------------------------------------------------------------------------
  describe('provisioning, refused', () => {
    it('refuses a borrower', async () => {
      const client = await makeClient();

      const result = await asUser(
        borrower,
        `select public.provision_client_portal_account($1, $2)`,
        [client.id, client.phone],
      );

      expect(result.ok).toBe(false);
      expect(result.message).toMatch(/clients:create_login/);
    });

    it('refuses a second account for a customer who already has one', async () => {
      const client = await makeClient();
      await provision(secretary, client);

      const result = await asUserCommitted(secretary, [
        {
          sql: `select public.provision_client_portal_account($1, $2)`,
          params: [client.id, '+256700999001'],
        },
      ]);

      expect(result.ok).toBe(false);
      expect(result.message).toMatch(/already has an online account/i);
    });

    it('refuses a phone number that already belongs to an account', async () => {
      const client = await makeClient();

      const result = await asUserCommitted(secretary, [
        {
          sql: `select public.provision_client_portal_account($1, $2)`,
          // The Owner's own number. An officer who typed it must be told, not
          // handed a constraint violation — and certainly not given the
          // Owner's profile.
          params: [client.id, owner.phone],
        },
      ]);

      expect(result.ok).toBe(false);
      expect(result.message).toMatch(/already belongs to an account/i);

      // And nothing was half-written.
      expect((await accountFor(client.id)).profile_id).toBeNull();
    });

    it('refuses a number that is not a canonical Ugandan one', async () => {
      const client = await makeClient();

      for (const bad of ['0772123456', '+44772123456', '+25677212345', 'not a phone']) {
        const result = await asUserCommitted(secretary, [
          {
            sql: `select public.provision_client_portal_account($1, $2)`,
            params: [client.id, bad],
          },
        ]);

        expect(result.ok, `${bad} was accepted`).toBe(false);
        expect(result.message).toMatch(/Ugandan phone number/i);
      }

      expect((await accountFor(client.id)).profile_id).toBeNull();
    });

    it('refuses a customer that does not exist', async () => {
      const result = await asUserCommitted(secretary, [
        {
          sql: `select public.provision_client_portal_account($1, $2)`,
          params: ['00000000-0000-0000-0000-000000000000', '+256700999002'],
        },
      ]);

      expect(result.ok).toBe(false);
      expect(result.message).toMatch(/No such customer/i);
    });
  });

  // -------------------------------------------------------------------------
  describe('privilege escalation, attempted', () => {
    it('still refuses a Secretary inserting a role directly', async () => {
      const result = await asUser(
        secretary,
        `insert into public.user_roles (profile_id, role_key) values ($1, 'client')`,
        [borrower.profileId],
      );

      expect(result.ok).toBe(false);
      expect(result.message).toMatch(/users:assign_role|row-level security/i);
    });

    it('refuses a Secretary granting a staff role even with the announcement set', async () => {
      // The attack the announced path is designed to survive. Setting the GUC
      // by hand must buy nothing: the branch is pinned to the `client` role, so
      // every staff role falls through to the original rules and is refused.
      for (const role of ['secretary_treasurer', 'manager', 'owner_admin']) {
        const result = await asUserScript(secretary, [
          { sql: `select set_config('app.provisioning_customer_login', 'on', true)` },
          {
            sql: `insert into public.user_roles (profile_id, role_key) values ($1, $2)`,
            params: [borrower.profileId, role],
          },
        ]);

        expect(result.ok, `${role} was granted`).toBe(false);
        expect(result.message).toMatch(/users:assign_role|row-level security/i);
      }
    });

    it('refuses a borrower granting the client role even with the announcement set', async () => {
      // The announcement authorises nothing by itself: the branch also demands
      // `clients:create_login`, which a borrower does not hold.
      const other = await createTestUser('client');

      const result = await asUserScript(borrower, [
        { sql: `select set_config('app.provisioning_customer_login', 'on', true)` },
        {
          sql: `insert into public.user_roles (profile_id, role_key) values ($1, 'client')`,
          params: [other.profileId],
        },
      ]);

      expect(result.ok).toBe(false);
      expect(result.message).toMatch(/users:assign_role|row-level security/i);
    });

    it('refuses a Secretary granting themselves the client role through the announced path', async () => {
      // Rule 1 of 20261002000400 — nobody administers their own roles — has to
      // survive the new branch, so the branch excludes the actor's own profile
      // and the original rule catches it.
      const result = await asUserScript(secretary, [
        { sql: `select set_config('app.provisioning_customer_login', 'on', true)` },
        {
          sql: `insert into public.user_roles (profile_id, role_key) values ($1, 'client')`,
          params: [secretary.profileId],
        },
      ]);

      expect(result.ok).toBe(false);
      expect(result.message).toMatch(/users:assign_role|row-level security/i);
    });

    it('never exempts a revocation', async () => {
      // The branch is INSERT-only. The DELETE policy on `user_roles` is keyed
      // on `users:assign_role`, so a Secretary's DELETE matches no visible row:
      // the statement succeeds and removes nothing. `rowCount` is therefore the
      // assertion — an error message here would be asserting a trigger the
      // statement never reached.
      const result = await asUserScript(secretary, [
        { sql: `select set_config('app.provisioning_customer_login', 'on', true)` },
        {
          sql: `delete from public.user_roles where profile_id = $1 and role_key = 'client'`,
          params: [borrower.profileId],
        },
      ]);

      expect(result.rowCount).toBe(0);

      const row = await queryOne<{ still_held: number }>(
        `select count(*)::int as still_held from public.user_roles
          where profile_id = $1 and role_key = 'client'`,
        [borrower.profileId],
      );

      expect(row.still_held).toBe(1);
    });

    it('still refuses a Secretary creating a profile directly', async () => {
      // RLS layer 1 is untouched: the only way a counter session writes a
      // profile is through the provisioning function.
      const result = await asUser(
        secretary,
        `insert into public.profiles (full_name, phone, status, must_change_password)
         values ('Manufactured Staff', '+256700999003', 'active', true)`,
      );

      expect(result.ok).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  describe('reaching a staff account through the management functions', () => {
    it('refuses to reset a password on a customer with no account', async () => {
      const client = await makeClient();

      const result = await asUser(
        secretary,
        `select public.require_client_portal_password_change($1)`,
        [client.id],
      );

      expect(result.ok).toBe(false);
      expect(result.message).toMatch(/no online account/i);
    });

    it('refuses to deactivate a customer who has no account', async () => {
      const client = await makeClient();

      const result = await asUser(
        secretary,
        `select public.set_client_portal_access($1, false)`,
        [client.id],
      );

      expect(result.ok).toBe(false);
      expect(result.message).toMatch(/no online account/i);
    });

    it('refuses both management functions to a borrower', async () => {
      const client = await makeClient();

      for (const sql of [
        `select public.set_client_portal_access($1, false)`,
        `select public.require_client_portal_password_change($1)`,
      ]) {
        const result = await asUser(borrower, sql, [client.id]);

        expect(result.ok).toBe(false);
        expect(result.message).toMatch(/clients:manage_login/);
      }
    });

    it('refuses a Secretary raising the password flag on a staff profile', async () => {
      // `clients:manage_login` must buy nothing against a member of staff. Two
      // controls refuse it and the outer one hides the inner: the UPDATE policy
      // on `profiles` admits only the caller's own row plus the three
      // staff-administration capabilities, so a Secretary aiming at the Owner
      // matches no row and the column guard is never consulted. The assertion
      // is that nothing moved, which holds whichever control did the work and
      // fails if either is lost.
      for (const staff of [owner, manager]) {
        const result = await asUserScript(secretary, [
          { sql: `select set_config('app.managing_customer_login', 'on', true)` },
          {
            sql: `update public.profiles set must_change_password = true where id = $1`,
            params: [staff.profileId],
          },
        ]);

        expect(result.rowCount, `${staff.role}'s password was reset`).toBe(0);

        const row = await queryOne<{ must_change_password: boolean }>(
          `select must_change_password from public.profiles where id = $1`,
          [staff.profileId],
        );

        expect(row.must_change_password).toBe(false);
      }
    });

    it('refuses a Secretary deactivating a staff profile', async () => {
      for (const staff of [owner, manager]) {
        const result = await asUserScript(secretary, [
          { sql: `select set_config('app.managing_customer_login', 'on', true)` },
          {
            sql: `update public.profiles set status = 'inactive' where id = $1`,
            params: [staff.profileId],
          },
        ]);

        expect(result.rowCount, `${staff.role} was disabled`).toBe(0);

        const row = await queryOne<{ status: string }>(
          `select status from public.profiles where id = $1`,
          [staff.profileId],
        );

        expect(row.status).toBe('active');
      }
    });

    it('refuses even an Owner session clearing the forced-change flag by hand', async () => {
      // The rule that binds every caller including service_role, stated before
      // the trusted-path exemption. Nothing may lower the flag except
      // `confirm_password_change()`: lowering it without a password actually
      // changing is what would let an officer sign in as the customer.
      //
      // Asserted through the Owner, because the Owner is the one session that
      // reaches the row at all — a Secretary's UPDATE would be filtered by the
      // policy and would prove nothing about the guard.
      const client = await makeClient();
      await provision(secretary, client);
      const account = await accountFor(client.id);

      const result = await asUserScript(owner, [
        { sql: `select set_config('app.managing_customer_login', 'on', true)` },
        {
          sql: `update public.profiles set must_change_password = false where id = $1`,
          params: [account.profile_id],
        },
      ]);

      expect(result.ok).toBe(false);
      expect(result.message).toMatch(/confirming a completed password change/i);
    });

    it('keeps suspended and archived out of reach of the customer path', async () => {
      // Only active and inactive are reachable through
      // `clients:manage_login`. 'suspended' and 'archived' carry
      // staff-administration meaning, and archiving would have to satisfy a
      // check constraint on `archived_at`.
      const client = await makeClient();
      await provision(secretary, client);
      const account = await accountFor(client.id);

      for (const status of ['suspended', 'archived']) {
        const result = await asUserScript(secretary, [
          { sql: `select set_config('app.managing_customer_login', 'on', true)` },
          {
            sql: `update public.profiles set status = $2 where id = $1`,
            params: [account.profile_id, status],
          },
        ]);

        // Filtered by the UPDATE policy before the guard is reached, which is
        // the same outcome by a cheaper route.
        expect(result.rowCount, `moved to ${status}`).toBe(0);
      }

      const row = await queryOne<{ status: string }>(
        `select status from public.profiles where id = $1`,
        [account.profile_id],
      );

      expect(row.status).toBe('active');
    });

    it('refuses a Secretary re-pointing a customer account at another login', async () => {
      // The link is still `link_client_profile`'s alone, and that function is
      // still service_role-only.
      const client = await makeClient();
      await provision(secretary, client);

      const result = await asUser(
        secretary,
        `update public.clients set profile_id = $2 where id = $1`,
        [client.id, borrower.profileId],
      );

      expect(result.ok).toBe(false);
      expect(result.message).toMatch(/linking function/i);
    });
  });

  // -------------------------------------------------------------------------
  describe('turning portal access off and on', () => {
    it('deactivates, and keeps the linkage', async () => {
      const client = await makeClient();
      await provision(secretary, client);

      const result = await asUserCommitted(secretary, [
        { sql: `select public.set_client_portal_access($1, false)`, params: [client.id] },
      ]);

      expect(result.ok).toBe(true);

      const account = await accountFor(client.id);
      expect(account.status).toBe('inactive');

      // Deactivation revokes access; it does not forget whose account it was.
      expect(account.profile_id).not.toBeNull();
    });

    it('makes the account resolve to no identity', async () => {
      // The reason deactivation is enough on its own: every policy in the
      // schema resolves identity through `current_profile_id()`, and that
      // function admits only an active profile. An inactive customer reads
      // nothing, through the application or through PostgREST directly.
      const client = await makeClient();
      await provision(secretary, client);
      const account = await accountFor(client.id);

      // Put the account into the state a real signed-in customer is in: an
      // authentication identity, and a password they have already chosen.
      const authUser = await queryOne<{ id: string }>(
        `insert into auth.users (email) values ($1) returning id`,
        [`portal.${process.pid}.${clientSequence}@test.invalid`],
      );
      await query(`update public.profiles set auth_user_id = $2 where id = $1`, [
        account.profile_id,
        authUser.id,
      ]);
      await settlePassword(account.profile_id);

      const before = await asUser(
        { authUserId: authUser.id },
        `select public.current_profile_id() as id`,
      );
      expect(before.rows[0]?.id).toBe(account.profile_id);

      await asUserCommitted(secretary, [
        { sql: `select public.set_client_portal_access($1, false)`, params: [client.id] },
      ]);

      const after = await asUser(
        { authUserId: authUser.id },
        `select public.current_profile_id() as id`,
      );
      expect(after.rows[0]?.id).toBeNull();
    });

    it('reactivates', async () => {
      const client = await makeClient();
      await provision(secretary, client);

      await asUserCommitted(secretary, [
        { sql: `select public.set_client_portal_access($1, false)`, params: [client.id] },
      ]);
      const result = await asUserCommitted(secretary, [
        { sql: `select public.set_client_portal_access($1, true)`, params: [client.id] },
      ]);

      expect(result.ok).toBe(true);
      expect((await accountFor(client.id)).status).toBe('active');
    });

    it('refuses to restore an account staff suspended', async () => {
      // A suspension is a staff decision and stays with `users:disable`. The
      // customer path must not be a way around it.
      const client = await makeClient();
      await provision(secretary, client);
      const account = await accountFor(client.id);

      await query(`update public.profiles set status = 'suspended' where id = $1`, [
        account.profile_id,
      ]);

      const result = await asUserCommitted(secretary, [
        { sql: `select public.set_client_portal_access($1, true)`, params: [client.id] },
      ]);

      expect(result.ok).toBe(false);
      expect(result.message).toMatch(/suspended or archived/i);
      expect((await accountFor(client.id)).status).toBe('suspended');
    });

    it('deletes no financial record, which is the client’s requirement in §5', async () => {
      const counts = `select (select count(*) from public.clients)::int           as clients,
                             (select count(*) from public.loans)::int             as loans,
                             (select count(*) from public.loan_payments)::int     as payments,
                             (select count(*) from public.savings_accounts)::int  as savings,
                             (select count(*) from public.memberships)::int       as memberships,
                             (select count(*) from public.loan_installments)::int as installments`;

      const before = await queryOne<Counts>(counts);

      // The customer is registered **after** the baseline, so the expectation
      // below names the one row this test is responsible for and every other
      // count stays put.
      const client = await makeClient();
      await provision(secretary, client);
      await asUserCommitted(secretary, [
        { sql: `select public.set_client_portal_access($1, false)`, params: [client.id] },
      ]);

      const after = await queryOne<Counts>(counts);

      // The customer count is the only one that moved, and it moved by the row
      // this test created — not by the provisioning and not by the
      // deactivation.
      expect(after.loans).toBe(before.loans);
      expect(after.payments).toBe(before.payments);
      expect(after.savings).toBe(before.savings);
      expect(after.memberships).toBe(before.memberships);
      expect(after.installments).toBe(before.installments);
      expect(after.clients).toBe(before.clients + 1);
    });
  });

  // -------------------------------------------------------------------------
  describe('assisted password recovery', () => {
    it('raises the flag and stamps the database’s own clock', async () => {
      const client = await makeClient();
      await provision(secretary, client);
      const account = await accountFor(client.id);

      // The customer has set their own password, so the reset has something to
      // undo. Only `confirm_password_change()` may clear the flag, which is why
      // this step is an owner-level write here and a privileged call in the
      // application.
      await settlePassword(account.profile_id);

      const result = await asUserCommitted(secretary, [
        {
          sql: `select public.require_client_portal_password_change($1) as profile_id`,
          params: [client.id],
        },
      ]);

      expect(result.ok).toBe(true);
      expect(result.rows[0]?.profile_id).toBe(account.profile_id);

      const after = await accountFor(client.id);
      expect(after.must_change_password).toBe(true);
      expect(after.password_set_at).not.toBeNull();
    });

    it('is the only way a counter session raises that flag', async () => {
      // Without the function, a counter session's UPDATE is filtered by the
      // policy on `profiles` and changes nothing.
      const client = await makeClient();
      await provision(secretary, client);
      const account = await accountFor(client.id);

      await settlePassword(account.profile_id);

      const result = await asUserScript(secretary, [
        {
          sql: `update public.profiles set must_change_password = true where id = $1`,
          params: [account.profile_id],
        },
      ]);

      expect(result.rowCount).toBe(0);
      expect((await accountFor(client.id)).must_change_password).toBe(false);
    });

    it('works for a Manager and the Owner too', async () => {
      for (const officer of [manager, owner]) {
        const client = await makeClient();
        await provision(secretary, client);

        const result = await asUserCommitted(officer, [
          {
            sql: `select public.require_client_portal_password_change($1)`,
            params: [client.id],
          },
        ]);

        expect(result.ok, `${officer.role} could not reset`).toBe(true);
      }
    });
  });

  // -------------------------------------------------------------------------
  describe('what staff may read about an account', () => {
    it('reports the unprovisioned shape without inventing one', async () => {
      const client = await makeClient();

      const result = await asUser(
        secretary,
        `select * from public.client_portal_account_state($1)`,
        [client.id],
      );

      expect(result.ok).toBe(true);
      expect(result.rows[0]?.has_account).toBe(false);
      expect(result.rows[0]?.profile_id).toBeNull();
    });

    it('reports a provisioned account’s state', async () => {
      const client = await makeClient();
      await provision(secretary, client);

      const result = await asUser(
        secretary,
        `select * from public.client_portal_account_state($1)`,
        [client.id],
      );

      expect(result.ok).toBe(true);
      expect(result.rows[0]?.has_account).toBe(true);
      expect(result.rows[0]?.status).toBe('active');
      expect(result.rows[0]?.must_change_password).toBe(true);
      expect(result.rows[0]?.phone).toBe(client.phone);
    });

    it('reports a half-provisioned account as having no login yet', async () => {
      // The state Phase 3 §6 has to make visible: the profile was written, the
      // Supabase Auth identity was not. The account resolves to no identity on
      // every path — `current_profile_id()` matches `auth_user_id` against
      // `auth.uid()`, and NULL matches nothing — so the officer needs to be
      // told which half is missing in order to retry the other one.
      const client = await makeClient();
      await provision(secretary, client);

      const result = await asUser(
        secretary,
        `select * from public.client_portal_account_state($1)`,
        [client.id],
      );

      expect(result.rows[0]?.has_account).toBe(true);
      expect(result.rows[0]?.has_login).toBe(false);
    });

    it('reports a completed account as having a login', async () => {
      const client = await makeClient();
      await provision(secretary, client);
      const account = await accountFor(client.id);

      // As the owner, which is the trusted path the privileged client takes:
      // `auth_user_id` is refused on every session path by the column guard,
      // because re-pointing it would let one profile adopt another's login.
      // The identity has to exist first — the column carries a foreign key
      // into `auth.users`, which is what makes an unlinked profile the only
      // half-provisioned shape the database can hold.
      const identity = await queryOne<{ id: string }>(
        `insert into auth.users (email) values ($1) returning id`,
        [`${String(Date.now())}.login@test.invalid`],
      );

      await query(`update public.profiles set auth_user_id = $1 where id = $2`, [
        identity.id,
        account.profile_id,
      ]);

      const result = await asUser(
        secretary,
        `select * from public.client_portal_account_state($1)`,
        [client.id],
      );

      expect(result.rows[0]?.has_account).toBe(true);
      expect(result.rows[0]?.has_login).toBe(true);
    });

    it('returns no credential, no hash and no authentication id', async () => {
      // The column list is the disclosure decision, so it is asserted rather
      // than trusted: a later `create or replace` that adds `auth_user_id` or
      // anything password-shaped fails here.
      const output = await query<{ name: string }>(
        `select u.nm as name
           from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace,
                unnest(p.proargnames, p.proargmodes) as u(nm, md)
          where n.nspname = 'public'
            and p.proname = 'client_portal_account_state'
            and u.md = 't'
          order by u.nm`,
      );

      expect(output.map((row) => row.name)).toEqual([
        'created_at',
        'full_name',
        'has_account',
        'has_login',
        'last_sign_in_at',
        'must_change_password',
        'password_set_at',
        'phone',
        'profile_id',
        'status',
      ]);

      for (const row of output) {
        // `must_change_password` and `password_set_at` are state, not
        // credentials, and are the two columns the panel exists to show. What
        // must never appear is a credential or the authentication id.
        expect(row.name).not.toMatch(/^password$|hash|token|secret|auth_user|encrypted/);
      }
    });

    it('refuses a borrower', async () => {
      const client = await makeClient();

      const result = await asUser(
        borrower,
        `select * from public.client_portal_account_state($1)`,
        [client.id],
      );

      expect(result.ok).toBe(false);
      expect(result.message).toMatch(/clients:view/);
    });
  });

  // -------------------------------------------------------------------------
  describe('the functions are not reachable by anon', () => {
    it('gives anon EXECUTE on none of them', async () => {
      for (const name of [
        'provision_client_portal_account',
        'set_client_portal_access',
        'require_client_portal_password_change',
        'client_portal_account_state',
        'is_customer_login_profile',
      ]) {
        const row = await queryOne<{ can_execute: boolean }>(
          `select coalesce(bool_or(has_function_privilege('anon', p.oid, 'execute')), false)
                    as can_execute
             from pg_proc p
             join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = $1`,
          [name],
        );

        expect(row.can_execute, `anon can execute ${name}`).toBe(false);
      }
    });

    it('keeps link_client_profile service_role-only, as Phase 3 found it', async () => {
      // Phase 3 reuses it rather than replacing it, so its grant must not have
      // drifted.
      for (const role of ['anon', 'authenticated']) {
        const row = await queryOne<{ can_execute: boolean }>(
          `select coalesce(bool_or(has_function_privilege($1, p.oid, 'execute')), false)
                    as can_execute
             from pg_proc p
             join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = 'link_client_profile'`,
          [role],
        );

        expect(row.can_execute, `${role} can execute link_client_profile`).toBe(false);
      }
    });

    it('refuses service_role the provisioning function, because it checks a session capability', async () => {
      // Not a limitation to work around: the capability check reads
      // `current_profile_id()`, which resolves nothing without a session. The
      // application calls this as the officer, which is the whole point — and
      // is what makes the audit trail name a person.
      const client = await makeClient();

      const result = await asServiceRole(
        `select public.provision_client_portal_account($1, $2)`,
        [client.id, client.phone],
      );

      expect(result.ok).toBe(false);
      expect(result.message).toMatch(/clients:create_login/);
    });
  });
});

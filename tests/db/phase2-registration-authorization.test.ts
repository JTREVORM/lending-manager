import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  asUser,
  asUserScript,
  createTestUser,
  deleteTestUsers,
  type TestUser,
} from '../helpers/auth-fixtures';
import { closePool, hasDatabase, query, queryOne, skipReason } from '../helpers/db';

/**
 * Polytos Phase 2, at the layer that decides.
 *
 * ## Why this suite exists separately
 *
 * The phase changed who may register a customer, and the client asked for
 * every one of eight authorization layers to be verified for each corrected
 * permission. Six of those layers are in TypeScript and are covered by the
 * unit, integration and browser suites. Two are here, and they are the two
 * that actually enforce anything: the SECURITY DEFINER functions, and Row
 * Level Security.
 *
 * The distinction matters. An application check decides whether a control
 * renders. A caller holding a valid token can skip all of it by talking to
 * PostgREST directly — so if the grant did not reach the database, the phase
 * delivered a button and not a permission. And in the other direction: if the
 * database admits something the phase meant to withhold, no amount of interface
 * design makes that safe.
 *
 * So each capability is asserted twice. Once that it works, and once that it
 * has not brought anything else with it.
 */
const describeDb = hasDatabase ? describe : describe.skip;

if (!hasDatabase) {
  describe('Phase 2 registration authorization', () => {
    it.skip(`skipped — ${skipReason}`, () => undefined);
  });
}

describeDb('Phase 2 registration authorization', () => {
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

  /** A committed client record to hang guarantors and loans off. */
  async function makeClient(name: string, phone: string): Promise<string> {
    const row = await queryOne<{ id: string }>(
      `insert into public.clients
         (full_name, sex, date_of_birth, phone, occupation, village_area, district)
       values ($1, 'female', '1990-01-01', $2, 'Trader', 'Area', 'District')
       returning id`,
      [name, phone],
    );
    return row.id;
  }

  // =========================================================================
  describe('the six capabilities the phase moved', () => {
    const MOVED = [
      'clients:create',
      'guarantors:create',
      'guarantors:update',
      'guarantors:link',
      'membership:create',
      'loans:cancel_draft',
    ] as const;

    it('resolves every one of them for the counter role', async () => {
      // `user_has_permission()` is the function every policy and every guard
      // calls. Asserting it directly is asserting the thing, not a proxy for it.
      for (const capability of MOVED) {
        const result = await asUser(
          secretary,
          `select public.user_has_permission($1) as held`,
          [capability],
        );

        expect(result.ok, `${capability}: ${String(result.message)}`).toBe(true);
        expect(result.rows[0]?.held, capability).toBe(true);
      }
    });

    /**
     * The client's §2.9 requirement, asserted rather than argued.
     *
     * "Verify that existing staff accounts automatically receive the intended
     * corrected role permissions without being deleted or recreated."
     *
     * Permissions are held by roles, and `user_has_permission()` joins
     * `user_roles` to `role_permissions` at call time. So an account that
     * existed before the migration resolves the new capabilities on its next
     * request, with nothing rewritten on the account itself. This test takes an
     * account, records its identity, and proves both halves of that sentence.
     */
    it('gives an existing account the new capabilities without touching it', async () => {
      const before = await queryOne<{
        id: string;
        created_at: string;
        roles: string;
      }>(
        `select p.id,
                p.created_at::text as created_at,
                (select pg_catalog.count(*)::text from public.user_roles ur
                  where ur.profile_id = p.id) as roles
           from public.profiles p
          where p.id = $1`,
        [secretary.profileId],
      );

      const held = await asUser(
        secretary,
        `select public.user_has_permission('clients:create') as held`,
      );
      expect(held.rows[0]?.held).toBe(true);

      const after = await queryOne<{
        id: string;
        created_at: string;
        roles: string;
      }>(
        `select p.id,
                p.created_at::text as created_at,
                (select pg_catalog.count(*)::text from public.user_roles ur
                  where ur.profile_id = p.id) as roles
           from public.profiles p
          where p.id = $1`,
        [secretary.profileId],
      );

      expect(after.id).toBe(before.id);
      expect(after.created_at).toBe(before.created_at);
      expect(after.roles).toBe(before.roles);
    });

    it('grants none of them to a borrower', async () => {
      for (const capability of MOVED) {
        const result = await asUser(
          borrower,
          `select public.user_has_permission($1) as held`,
          [capability],
        );

        expect(result.rows[0]?.held, capability).toBe(false);
      }
    });
  });

  // =========================================================================
  describe('what the counter still may not do', () => {
    /**
     * The list from the client's §2.8, asserted capability by capability.
     *
     * "Ensure the Secretary cannot independently approve privileged financial
     * transactions, assign administrative roles, alter security settings or
     * bypass approval requirements."
     *
     * Written out rather than spot-checked, because a capability quietly
     * appearing in the wrong row is the kind of mistake that reads as correct.
     */
    const WITHHELD = [
      'loans:approve',
      'loans:disburse',
      'loans:cancel',
      'payments:reverse',
      'savings:reverse',
      'savings:approve_withdrawal',
      'savings:post_withdrawal',
      'capital:view',
      'capital:record',
      'capital:verify',
      'capital:reverse',
      'clients:status',
      'clients:blacklist',
      'clients:archive',
      'clients:documents',
      'clients:view_nin',
      'clients:link_auth',
      'clients:remarks_create',
      'guarantors:release',
      'guarantors:view_nin',
      'guarantors:documents',
      'membership:update',
      'membership:manage_status',
      'membership:manage_policies',
      'membership_policy:manage',
      'users:view',
      'users:create',
      'users:update',
      'users:disable',
      'audit:view',
      'settings:update',
      'agency:verify',
      'agency:reverse',
      'agency:settlements',
      'agency:reconcile',
      'agency:providers',
      'agency:provider_approval',
      'transfers:approve',
      'expenses:approve',
      'reconciliation:approve',
      'receipts:confirm',
      'beneficiaries:verify',
      'benefits:assess',
      'benefits:approve',
      'benefits:pay',
      'products:manage',
    ] as const;

    it('holds none of the privileged capabilities', async () => {
      const held: string[] = [];

      for (const capability of WITHHELD) {
        const result = await asUser(
          secretary,
          `select public.user_has_permission($1) as held`,
          [capability],
        );

        if (result.rows[0]?.held === true) held.push(capability);
      }

      expect(held, `the counter should hold none of these: ${held.join(', ')}`).toEqual(
        [],
      );
    });

    it('cannot grant itself a capability', async () => {
      const attempt = await asUser(
        secretary,
        `insert into public.role_permissions (role_key, permission_key)
         values ('secretary_treasurer', 'loans:approve')`,
      );

      // Either the policy filters the write out or it raises. Both are
      // denials; what matters is that the grant is not there afterwards.
      expect(attempt.ok ? attempt.rowCount : 0).toBe(0);

      const after = await query<{ count: string }>(
        `select pg_catalog.count(*)::text as count
           from public.role_permissions
          where role_key = 'secretary_treasurer' and permission_key = 'loans:approve'`,
      );
      expect(after[0]?.count).toBe('0');
    });

    it('cannot give itself another role', async () => {
      const attempt = await asUser(
        secretary,
        `insert into public.user_roles (profile_id, role_key)
         values ($1, 'owner_admin')`,
        [secretary.profileId],
      );

      expect(attempt.ok ? attempt.rowCount : 0).toBe(0);
    });
  });

  // =========================================================================
  describe('cancelling a draft, and only a draft', () => {
    /**
     * Decision D1 at the layer that enforces it.
     *
     * The split is the whole of the decision: `loans:cancel_draft` abandons a
     * draft, `loans:cancel` withdraws anything before disbursement. If
     * `cancel_loan()` did not distinguish them, granting the counter the first
     * would have handed it the second, and the Owner's control over approved
     * lending would be gone.
     */
    async function draftLoan(clientId: string): Promise<string> {
      const row = await queryOne<{ id: string }>(
        `insert into public.loans
           (client_id, principal_amount, interest_rate_bps, interest_method,
            loan_term_months, repayment_frequency, min_loan_amount_applied,
            grace_period_days_applied, penalty_rate_bps_applied,
            proposed_disbursement_date)
         values ($1, 600000, 1500, 'reducing_balance_monthly', 3, 'monthly',
                 100000, 3, 5000, public.business_date())
         returning id`,
        [clientId],
      );
      return row.id;
    }

    /**
     * A loan already awaiting approval, inserted in that state.
     *
     * Not drafted and then submitted: since
     * `20261213000200_an_application_cannot_become_un_completable`, a
     * submission is refused unless the application already carries the
     * guarantors approval will ask for, and these tests are about who may
     * cancel a submitted loan rather than about how it got there. The guard is
     * BEFORE UPDATE, so an insert in the target state is the shortest honest
     * way to stand one up.
     */
    async function submittedLoan(clientId: string): Promise<string> {
      const row = await queryOne<{ id: string }>(
        `insert into public.loans
           (client_id, principal_amount, interest_rate_bps, interest_method,
            loan_term_months, repayment_frequency, min_loan_amount_applied,
            grace_period_days_applied, penalty_rate_bps_applied,
            proposed_disbursement_date, status)
         values ($1, 600000, 1500, 'reducing_balance_monthly', 3, 'monthly',
                 100000, 3, 5000, public.business_date(), 'pending_approval')
         returning id`,
        [clientId],
      );
      return row.id;
    }

    it('lets the counter abandon a draft', async () => {
      const clientId = await makeClient('Draft Owner', '+256700301001');
      const loanId = await draftLoan(clientId);

      const result = await asUserScript(secretary, [
        {
          sql: `select public.cancel_loan($1, 'Entered the wrong amount')`,
          params: [loanId],
        },
        {
          sql: `select status, closure_kind, cancellation_reason
                  from public.loans where id = $1`,
          params: [loanId],
        },
      ]);

      expect(result.ok, result.message).toBe(true);
      expect(result.rows[0]?.status).toBe('cancelled');
      // `withdrawn`, not `rejected`: abandoning your own typing is not a credit
      // decision, and a report on lending standards must not count it as one.
      expect(result.rows[0]?.closure_kind).toBe('withdrawn');
      expect(result.rows[0]?.cancellation_reason).toBe('Entered the wrong amount');
    });

    it('refuses the counter a loan that has been submitted', async () => {
      const clientId = await makeClient('Submitted Owner', '+256700301002');
      const loanId = await submittedLoan(clientId);

      const refused = await asUserScript(secretary, [
        {
          sql: `select public.cancel_loan($1, 'Changed my mind')`,
          params: [loanId],
        },
      ]);

      expect(refused.ok).toBe(false);
      expect(refused.message ?? '').toContain('loans:cancel');
      // And specifically not the draft capability, which is the point of the
      // split: the message names the capability this stage actually wants.
      expect(refused.message ?? '').not.toContain('loans:cancel_draft');
    });

    it('still lets the Owner withdraw a submitted application', async () => {
      const clientId = await makeClient('Owner Withdraws', '+256700301003');
      const loanId = await submittedLoan(clientId);

      const result = await asUserScript(owner, [
        {
          sql: `select public.cancel_loan($1, 'Client withdrew the request')`,
          params: [loanId],
        },
        { sql: `select status from public.loans where id = $1`, params: [loanId] },
      ]);

      expect(result.ok, result.message).toBe(true);
      expect(result.rows[0]?.status).toBe('cancelled');
    });

    it('lets a Manager abandon a draft too', async () => {
      const clientId = await makeClient('Manager Draft', '+256700301004');
      const loanId = await draftLoan(clientId);

      const result = await asUser(
        manager,
        `select public.cancel_loan($1, 'Duplicate application')`,
        [loanId],
      );

      expect(result.ok, result.message).toBe(true);
    });
  });

  // =========================================================================
  describe('registering through the data layer the application uses', () => {
    it('lets the counter register a client and then correct it', async () => {
      const result = await asUserScript(secretary, [
        {
          sql: `insert into public.clients
                  (full_name, sex, date_of_birth, phone, occupation,
                   village_area, district)
                values ('Counter Registered', 'male', '1988-04-04',
                        '+256700302001', 'Boda rider', 'Kiwatule', 'Kampala')
                returning id, client_number`,
        },
        {
          sql: `update public.clients set phone = '+256700302999'
                 where full_name = 'Counter Registered'
                 returning client_number, phone`,
        },
      ]);

      expect(result.ok, result.message).toBe(true);
      // The client number is minted by the database, which is what the old
      // restriction was defending. It still is — the counter cannot choose it.
      expect(String(result.rows[0]?.client_number)).toMatch(/^[A-Z]+[0-9]+$/);
      expect(result.rows[0]?.phone).toBe('+256700302999');
    });

    it('still refuses the counter a client number of its own choosing', async () => {
      const attempt = await asUser(
        secretary,
        `insert into public.clients
           (client_number, full_name, sex, date_of_birth, phone, occupation,
            village_area, district)
         values ('CL000001', 'Forged Number', 'female', '1990-01-01',
                 '+256700302002', 'Trader', 'Area', 'District')`,
      );

      expect(attempt.ok).toBe(false);
      expect(attempt.message ?? '').toMatch(/assigned by the database|client number/i);
    });

    it('lets the counter register a guarantor and attach them to a borrower', async () => {
      const clientId = await makeClient('Has Surety', '+256700302003');

      const result = await asUserScript(secretary, [
        {
          sql: `insert into public.guarantors
                  (full_name, sex, date_of_birth, phone, occupation, location)
                values ('Counter Surety', 'male', '1980-02-02', '+256700302004',
                        'Shopkeeper', 'Ntinda')
                returning id`,
        },
        {
          sql: `insert into public.client_guarantors
                  (client_id, guarantor_id, relationship_to_client)
                select $1, id, 'Neighbour' from public.guarantors
                 where full_name = 'Counter Surety'
                returning id, active`,
          params: [clientId],
        },
      ]);

      expect(result.ok, result.message).toBe(true);
      expect(result.rows[0]?.active).toBe(true);
    });
  });
});

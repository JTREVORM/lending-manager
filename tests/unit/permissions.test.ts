import { describe, expect, it } from 'vitest';

import { REPAYMENT_FREQUENCY_DEFAULTS } from '@/config/defaults';
import {
  PROFILE_STATUSES,
  canTransact,
  isArchived,
  isProfileStatus,
  PROFILE_STATUS_LABELS,
} from '@/lib/domain/status';
import {
  PERMISSIONS,
  ROLE_KEYS,
  ROLE_PERMISSIONS,
  ROLE_RANK,
  ROLES,
  STAFF_ROLE_KEYS,
  can,
  canAll,
  canAny,
  effectiveRole,
  hasAtLeastRole,
  isPermission,
  isRoleKey,
  isStaff,
  permissionsFor,
  rolePermissionPairs,
  type Permission,
  type RoleKey,
} from '@/lib/permissions';

describe('role vocabulary', () => {
  it('contains exactly the four business roles', () => {
    expect([...ROLE_KEYS]).toEqual([
      'client',
      'secretary_treasurer',
      'manager',
      'owner_admin',
    ]);
  });

  it('defines every role with a unique, ascending rank', () => {
    const ranks = ROLE_KEYS.map((key) => ROLE_RANK[key]);
    expect(new Set(ranks).size).toBe(ranks.length);
    expect([...ranks]).toEqual([...ranks].sort((a, b) => a - b));
  });

  it('leaves gaps between ranks so a role can be inserted later', () => {
    // Adding a role between manager and owner_admin must not require
    // renumbering the existing ones.
    for (let index = 1; index < ROLE_KEYS.length; index += 1) {
      const previous = ROLE_RANK[ROLE_KEYS[index - 1]!];
      const current = ROLE_RANK[ROLE_KEYS[index]!];
      expect(current - previous).toBeGreaterThan(1);
    }
  });

  it('marks only the employee roles as staff', () => {
    expect([...STAFF_ROLE_KEYS]).toEqual([
      'secretary_treasurer',
      'manager',
      'owner_admin',
    ]);
    expect(ROLES.client.isStaff).toBe(false);
  });

  it('gives every role a non-empty label and description', () => {
    for (const key of ROLE_KEYS) {
      expect(ROLES[key].label.trim().length).toBeGreaterThan(0);
      expect(ROLES[key].description.trim().length).toBeGreaterThan(0);
    }
  });

  it('uses keys that satisfy the database CHECK constraint', () => {
    // Mirrors roles_key_format in migration 20261001000300.
    for (const key of ROLE_KEYS) {
      expect(key).toMatch(/^[a-z][a-z0-9_]*$/);
      expect(key.length).toBeGreaterThanOrEqual(2);
      expect(key.length).toBeLessThanOrEqual(50);
    }
  });

  it('discriminates role keys', () => {
    expect(isRoleKey('manager')).toBe(true);
    expect(isRoleKey('superuser')).toBe(false);
    expect(isRoleKey(null)).toBe(false);
  });
});

describe('effectiveRole', () => {
  it('picks the highest-ranked role held', () => {
    expect(effectiveRole(['client', 'manager'])).toBe('manager');
    expect(effectiveRole(['owner_admin', 'secretary_treasurer'])).toBe('owner_admin');
    expect(effectiveRole(['manager'])).toBe('manager');
  });

  it('returns null for no roles rather than defaulting to client', () => {
    // An account with no role assignment is incomplete, not a borrower.
    // Defaulting would silently grant portal access to a half-created user.
    expect(effectiveRole([])).toBeNull();
  });
});

describe('hasAtLeastRole', () => {
  it('treats a higher rank as satisfying a lower requirement', () => {
    expect(hasAtLeastRole(['owner_admin'], 'manager')).toBe(true);
    expect(hasAtLeastRole(['manager'], 'manager')).toBe(true);
    expect(hasAtLeastRole(['manager'], 'owner_admin')).toBe(false);
    expect(hasAtLeastRole(['secretary_treasurer'], 'manager')).toBe(false);
  });

  it('fails closed with no roles', () => {
    expect(hasAtLeastRole([], 'client')).toBe(false);
  });
});

describe('isStaff', () => {
  it('identifies employees', () => {
    expect(isStaff(['secretary_treasurer'])).toBe(true);
    expect(isStaff(['client'])).toBe(false);
    expect(isStaff([])).toBe(false);
  });
});

describe('permission matrix', () => {
  it('declares grants for every role, so none is silently undefined', () => {
    for (const key of ROLE_KEYS) {
      expect(ROLE_PERMISSIONS[key]).toBeDefined();
      expect(Array.isArray(ROLE_PERMISSIONS[key])).toBe(true);
    }
  });

  it('grants only permissions that exist', () => {
    for (const key of ROLE_KEYS) {
      for (const permission of ROLE_PERMISSIONS[key]) {
        expect(PERMISSIONS).toContain(permission);
      }
    }
  });

  it('names every permission as resource:action', () => {
    for (const permission of PERMISSIONS) {
      expect(permission).toMatch(/^[a-z][a-z0-9_]*:[a-z][a-z0-9_]*$/);
    }
  });

  it('lists no permission twice', () => {
    expect(new Set(PERMISSIONS).size).toBe(PERMISSIONS.length);
  });

  it('grants no role the same permission twice', () => {
    for (const key of ROLE_KEYS) {
      const granted = ROLE_PERMISSIONS[key];
      expect(new Set(granted).size, key).toBe(granted.length);
    }
  });

  it('discriminates permission names', () => {
    expect(isPermission('settings:view')).toBe(true);
    expect(isPermission('loans:approve')).toBe(true);
    expect(isPermission('settings:write')).toBe(false);
    // A capability a later phase will add. Using a genuinely non-existent one
    // keeps this assertion meaningful; `loans:approve` used to serve here and
    // stopped being a negative case the moment Phase 4 declared it.
    expect(isPermission('payments:post')).toBe(false);
  });
});

/**
 * The authorization matrix.
 *
 * This is the table the business agreed, asserted cell by cell. It is written
 * exhaustively rather than as a handful of spot checks because a permission
 * silently appearing in the wrong row is the kind of mistake that reads as
 * correct and is caught only by stating the whole grid.
 *
 * `tests/db/rls-identity.test.ts` asserts the same matrix at the database
 * level, where it is actually enforced.
 */
describe('authorization matrix', () => {
  const MATRIX: Readonly<Record<Permission, readonly RoleKey[]>> = {
    'membership_policy:manage': ['owner_admin'],
    'meetings:excuse_review': ['manager', 'owner_admin'],
    'fines:view': ['secretary_treasurer', 'manager', 'owner_admin'],
    'fines:assess': ['manager', 'owner_admin'],
    'fines:collect': ['secretary_treasurer', 'manager', 'owner_admin'],
    'fines:reverse': ['owner_admin'],
    'dashboard:view': ['secretary_treasurer', 'manager', 'owner_admin'],
    'account:view': ['client', 'secretary_treasurer', 'manager', 'owner_admin'],
    'account:update': ['client', 'secretary_treasurer', 'manager', 'owner_admin'],
    'portal:view': ['client'],
    'users:view': ['manager', 'owner_admin'],
    'users:create': ['owner_admin'],
    'users:update': ['owner_admin'],
    'users:disable': ['owner_admin'],
    'users:assign_role': ['owner_admin'],
    'users:reset_password': ['owner_admin'],
    'settings:view': ['secretary_treasurer', 'manager', 'owner_admin'],
    'settings:update': ['owner_admin'],
    'audit:view': ['owner_admin'],

    // --- Phase 10: branch network and the financial ledger ------------------
    // Everyone who works here may see where the money is; a treasurer most of
    // all, since they are the one holding it. Opening a branch and
    // hand-posting a journal are the Owner's, for the same reason disbursing
    // and reversing are: they are the two acts that can move money without an
    // operational event behind them.
    'branches:view': ['secretary_treasurer', 'manager', 'owner_admin'],
    'branches:create': ['owner_admin'],
    'branches:update': ['manager', 'owner_admin'],
    'ledger:view': ['secretary_treasurer', 'manager', 'owner_admin'],
    'ledger:post': ['owner_admin'],

    // --- Phase 11: money movement -------------------------------------------
    // Recording and approving are split in every row. The treasurer moves
    // the money and counts it; the Manager is the second pair of eyes; the
    // thresholds and the chart of accounts are the Owner's, because a
    // Manager who could raise the threshold could approve their own work by
    // making approval unnecessary.
    'transfers:view': ['secretary_treasurer', 'manager', 'owner_admin'],
    'transfers:create': ['secretary_treasurer', 'manager', 'owner_admin'],
    'transfers:approve': ['manager', 'owner_admin'],
    'expenses:view': ['secretary_treasurer', 'manager', 'owner_admin'],
    'expenses:create': ['secretary_treasurer', 'manager', 'owner_admin'],
    'expenses:approve': ['manager', 'owner_admin'],
    'income:view': ['secretary_treasurer', 'manager', 'owner_admin'],
    'income:create': ['secretary_treasurer', 'manager', 'owner_admin'],
    'reconciliation:view': ['secretary_treasurer', 'manager', 'owner_admin'],
    'reconciliation:perform': ['secretary_treasurer', 'manager', 'owner_admin'],
    'reconciliation:approve': ['manager', 'owner_admin'],
    'finance:settings': ['owner_admin'],
    'finance:accounts': ['owner_admin'],

    // Decision A. The treasurer records money in and takes it to the bank;
    // the Manager confirms both; the Owner alone may unwind a clearance.
    'receipts:view': ['secretary_treasurer', 'manager', 'owner_admin'],
    'receipts:confirm': ['manager', 'owner_admin'],
    'deposits:view': ['secretary_treasurer', 'manager', 'owner_admin'],
    'deposits:create': ['secretary_treasurer', 'manager', 'owner_admin'],
    'deposits:verify': ['manager', 'owner_admin'],
    'deposits:reverse': ['owner_admin'],

    // --- Phase 12: loan products --------------------------------------------
    // Everybody who sells a loan needs to know what the business offers;
    // only the Owner sets the price.
    'products:view': ['secretary_treasurer', 'manager', 'owner_admin'],
    'products:manage': ['owner_admin'],

    // Phase 13. The words a guarantor signs are the Owner's to change, for
    // the same reason pricing is: somebody has to answer for them.
    'guarantor_terms:manage': ['owner_admin'],

    // --- Polytos Phase 1: membership ----------------------------------------
    // A borrower is absent from every row, as they are from the client rows
    // above and for the same reason: they read their own membership through
    // the identity clause on `clients.profile_id`, never through a
    // capability. Granting `membership:view` to `client` would hand them the
    // whole register, which is what the capability means everywhere else.
    //
    // The Secretary/Treasurer reads and does not enrol, mirroring
    // `clients:create`. `membership:manage_policies` is the Owner's alone:
    // it sets the registration fee, the savings minimum, the interest rule
    // and the benefit amounts.
    'membership:view': ['secretary_treasurer', 'manager', 'owner_admin'],
    'membership:create': ['secretary_treasurer', 'manager', 'owner_admin'],
    'membership:update': ['manager', 'owner_admin'],
    'membership:manage_status': ['manager', 'owner_admin'],
    // Direct membership registration. The Owner's alone: carrying a fee over
    // activates a membership with no money changing hands, and carrying a
    // savings balance over creates a liability the business did not collect
    // today.
    'membership:carry_over': ['owner_admin'],
    'membership:manage_policies': ['owner_admin'],

    // --- Polytos Phase 2: savings -------------------------------------------
    // The split that matters is between taking money in and giving it back.
    // A Secretary runs the counter: they may see the register, record a
    // deposit and prepare a withdrawal. Deciding one and paying it are the
    // Manager's, and `decide_savings_withdrawal` additionally refuses a
    // decision from whoever prepared it — so a Manager who prepares a
    // withdrawal still cannot approve it, and the split is a control rather
    // than a label on a permissions page.
    //
    // Reversing is the Owner's alone, like `payments:reverse` and for the
    // same reason: the person who records money must not be the person who
    // can withdraw the record.
    //
    // A member holds none of these. They read their own account, their own
    // statement and their own fee receipt through the identity clause in the
    // RLS policy, exactly as a borrower reads their own client record. And
    // they may not deposit to their own account: the money has to arrive at
    // a counter before a record of it should exist.
    'savings:view': ['secretary_treasurer', 'manager', 'owner_admin'],
    'savings:deposit': ['secretary_treasurer', 'manager', 'owner_admin'],
    'savings:request_withdrawal': ['secretary_treasurer', 'manager', 'owner_admin'],
    'savings:approve_withdrawal': ['manager', 'owner_admin'],
    'savings:post_withdrawal': ['manager', 'owner_admin'],
    'savings:view_reports': ['manager', 'owner_admin'],

    // Polytos Phase 3. The counter answers "do I qualify yet?"; opening a
    // member-loan application is withheld from it, as enrolment is, because
    // it commits the business to lend against member savings.
    'member_loans:view_eligibility': ['secretary_treasurer', 'manager', 'owner_admin'],
    'member_loans:create': ['secretary_treasurer', 'manager', 'owner_admin'],
    'savings:reverse': ['owner_admin'],

    // --- Polytos Phase 4: beneficiaries -------------------------------------
    // A beneficiary is who receives UGX 200,000 when a member dies, so
    // recording one and attesting to it are two capabilities — and
    // `verify_member_beneficiary` additionally refuses a verification from
    // whoever recorded the record, which is what makes the split a control
    // rather than a label on this page: a Manager holds both.
    //
    // `membership:view_sensitive` is the narrow one. The counter holds
    // `beneficiaries:view` and not this: knowing that a member has a verified
    // next of kin is counter work, and reading that person's telephone number
    // and identity reference is not.
    'beneficiaries:view': ['secretary_treasurer', 'manager', 'owner_admin'],
    'beneficiaries:manage': ['secretary_treasurer', 'manager', 'owner_admin'],
    'beneficiaries:verify': ['manager', 'owner_admin'],
    'membership:view_sensitive': ['manager', 'owner_admin'],

    // --- Polytos Phase 4: benefits ------------------------------------------
    // Read the four stages down the column rather than across the row: no
    // single role below the Owner holds two non-adjacent ones, so no one role
    // can carry a claim from the counter to cash.
    //
    //                        claim  assess  approve  pay
    //   Secretary/Treasurer    x       -       -      -
    //   Manager                x       x       -      x
    //   Owner/Admin            x       x       x      x
    //
    // The Owner holds everything, as they do everywhere else here, and
    // `approve_benefit_claim` is what stops them being both the assessor and
    // the approver of one claim. A rule that *no* person may hold both keys
    // would make a claim unapprovable on any day the one other key-holder is
    // out, which in a business of three people is not a control but an
    // outage.
    //
    // Reversing a benefit payment is absent, deliberately: it takes
    // `savings:reverse` above, the Owner's alone and already the authority
    // over every other reversal in this programme.
    'benefits:view': ['secretary_treasurer', 'manager', 'owner_admin'],
    'benefits:claim': ['secretary_treasurer', 'manager', 'owner_admin'],
    'benefits:assess': ['manager', 'owner_admin'],
    'benefits:approve': ['owner_admin'],
    'benefits:pay': ['manager', 'owner_admin'],

    // --- Polytos Phase 4: meetings ------------------------------------------
    // Clerical work, so the counter does it. A member holds neither: the
    // register is recorded by staff about members, and the portal has no
    // meetings surface — publishing minutes to the membership is a disclosure
    // decision nobody has made.
    'meetings:view': ['secretary_treasurer', 'manager', 'owner_admin'],
    'meetings:manage': ['secretary_treasurer', 'manager', 'owner_admin'],

    // --- Phase 3: clients ---------------------------------------------------
    // A borrower is absent from every row here, including `clients:view`.
    // They read their own client record through the identity clause in the
    // RLS policy, not through a capability — see the note in
    // lib/permissions/permissions.ts.
    'clients:view': ['secretary_treasurer', 'manager', 'owner_admin'],
    'clients:create': ['secretary_treasurer', 'manager', 'owner_admin'],
    'clients:update': ['secretary_treasurer', 'manager', 'owner_admin'],
    'clients:status': ['manager', 'owner_admin'],
    // Owner-only: a standing commercial judgement, not an operational state.
    'clients:blacklist': ['owner_admin'],
    'clients:archive': ['owner_admin'],
    'clients:merge': ['owner_admin'],
    'clients:documents': ['manager', 'owner_admin'],
    // Not held by the Secretary/Treasurer, who reads the directory all day.
    'clients:view_nin': ['manager', 'owner_admin'],
    // Owner-only: decides who may sign in and see a client's data.
    'clients:link_auth': ['owner_admin'],
    // Polytos Phase 3. The counter upwards, deliberately, and narrower than
    // the row above it: these two can only create and manage a login that is
    // a customer's. `clients:link_auth` can point any profile at any client
    // record and stays where it is.
    'clients:create_login': ['secretary_treasurer', 'manager', 'owner_admin'],
    'clients:manage_login': ['secretary_treasurer', 'manager', 'owner_admin'],
    'clients:remarks_view': ['secretary_treasurer', 'manager', 'owner_admin'],
    // Deliberately not the Secretary/Treasurer: a remark that will later weigh
    // on a lending decision should carry a Manager's name.
    'clients:remarks_create': ['manager', 'owner_admin'],

    // --- Phase 3: guarantors ------------------------------------------------
    'guarantors:view': ['secretary_treasurer', 'manager', 'owner_admin'],
    'guarantors:create': ['secretary_treasurer', 'manager', 'owner_admin'],
    'guarantors:update': ['secretary_treasurer', 'manager', 'owner_admin'],
    'guarantors:documents': ['manager', 'owner_admin'],
    'guarantors:view_nin': ['manager', 'owner_admin'],
    'guarantors:link': ['secretary_treasurer', 'manager', 'owner_admin'],
    // Phase 14. Discharging a liability on money already lent, so it sits with
    // the roles that decide rather than the one that files.
    'guarantors:release': ['manager', 'owner_admin'],
    // Declaring two guarantor records to be one person. The counter registers
    // the duplicate; putting the two back together is a decision, so it sits
    // with the same roles as a release.
    'guarantors:merge': ['manager', 'owner_admin'],

    // --- Phase 4: loans -----------------------------------------------------
    'loans:view': ['secretary_treasurer', 'manager', 'owner_admin'],
    'loans:create': ['secretary_treasurer', 'manager', 'owner_admin'],
    'loans:update_draft': ['secretary_treasurer', 'manager', 'owner_admin'],
    // Phase 13. Filing paperwork is clerical work, so it reaches the same
    // three roles that may edit the draft it belongs to.
    'loans:documents': ['secretary_treasurer', 'manager', 'owner_admin'],
    'loans:submit': ['secretary_treasurer', 'manager', 'owner_admin'],
    // The Secretary/Treasurer enters loans and decides nothing.
    'loans:approve': ['manager', 'owner_admin'],
    // Owner-only, and this is the phase's main internal control: a Manager
    // who could both approve and disburse could originate, approve and pay
    // out a loan alone.
    'loans:disburse': ['owner_admin'],
    'loans:cancel': ['owner_admin'],
    'loans:cancel_draft': ['secretary_treasurer', 'manager', 'owner_admin'],
    'loans:view_sensitive': ['manager', 'owner_admin'],
    // The Owner's alone. The Manager approves loans and does not set aside
    // the figure the calculation produced.
    'loans:approve_total_variance': ['owner_admin'],
    'loans:restate': ['owner_admin'],
    'loans:take_on': ['owner_admin'],

    // Phase 5. Every staff role that reads the loan register also reads the
    // collection schedules; the borrower reaches their own through the
    // ownership clause in the policy rather than through a capability.
    'schedules:view': ['secretary_treasurer', 'manager', 'owner_admin'],

    // Phase 6. Posting and reversing are separate, and reversal is the
    // Owner's alone: the person who records a payment must not be the person
    // who can withdraw the record.
    'payments:view': ['secretary_treasurer', 'manager', 'owner_admin'],
    'payments:create': ['secretary_treasurer', 'manager', 'owner_admin'],
    'payments:reverse': ['owner_admin'],

    // Phase 7. Both read-only: nothing in delinquency is entered by a person,
    // so there is no create, edit, delete or waive capability to place in any
    // row. A borrower sees their own arrears and their own penalty through the
    // ownership clauses in the policies, never through a capability, which is
    // why `client` is absent from both.
    'delinquency:view': ['secretary_treasurer', 'manager', 'owner_admin'],
    'penalties:view': ['secretary_treasurer', 'manager', 'owner_admin'],
    // Phase 15. The surface, not the rows: every notification is behind the
    // capability of the thing it is about, so this grants no new data.
    'notifications:view': ['secretary_treasurer', 'manager', 'owner_admin'],

    // --- Phase 14: security and recovery ------------------------------------
    // The front office takes the item in and makes the calls, so all four go
    // to every staff role. The decision to let somebody out of a guarantee is
    // the one that does not — see `guarantors:release` above.
    'collateral:view': ['secretary_treasurer', 'manager', 'owner_admin'],
    'collateral:manage': ['secretary_treasurer', 'manager', 'owner_admin'],
    'recovery:view': ['secretary_treasurer', 'manager', 'owner_admin'],
    'recovery:record': ['secretary_treasurer', 'manager', 'owner_admin'],

    // Phase 8. Reporting is split by what the figures reveal. The counter role
    // gets the working reports; the Manager also gets the book; what the
    // business earns is the Owner's alone.
    'reports:view_operational': ['secretary_treasurer', 'manager', 'owner_admin'],
    'reports:view_financial': ['manager', 'owner_admin'],
    'reports:view_sensitive': ['owner_admin'],

    // Phase 4A. The agency banking module, with the same maker-checker split
    // the money-movement rows above use: the Secretary/Treasurer records and
    // reads, the Manager verifies and settles, and reopening a closed day or
    // defining the providers is the Owner's alone. `client` appears in none of
    // them — a borrower holds no agency capability, which is what makes every
    // agency RLS predicate false for them.
    'agency:write': ['secretary_treasurer', 'manager', 'owner_admin'],
    'agency:verify': ['manager', 'owner_admin'],
    'agency:reverse': ['manager', 'owner_admin'],
    'agency:reverse_cross_day': ['owner_admin'],
    'agency:correct': ['manager', 'owner_admin'],
    'agency:settlements': ['manager', 'owner_admin'],
    // Decision OD-7. The counter records a float purchase, sale or transfer;
    // a different holder of agency:settlements posts it. Both halves are
    // needed, which is why the recording half reaches down to the cashier
    // and the posting half does not.
    'agency:float_trade': ['secretary_treasurer', 'manager', 'owner_admin'],
    'agency:reconcile': ['manager', 'owner_admin'],
    'agency:providers': ['owner_admin'],
    'agency:commission_exception': ['owner_admin'],
    'agency:variance_adjustment': ['owner_admin'],
    'agency:reports': ['secretary_treasurer', 'manager', 'owner_admin'],

    // Operational tasks 1 and 5. Both the Owner's alone, and both separate
    // from `agency:providers`, which the Owner also holds: the separation of
    // duties inside the database is between two *people* holding these, not
    // between two roles.
    'agency:provider_approval': ['owner_admin'],
    // Phase 6, decision D4. The narrow half of `agency:providers`: propose a
    // provider and propose what it pays. The Manager holds this and not
    // `agency:providers`, which still carries the service ceiling, the
    // high-value threshold, the float model and agent-line administration —
    // see migration 20261204140000 for the audit that drew the line here.
    'agency:provider_registration': ['manager', 'owner_admin'],
    // The approved policy: an independent Manager or Owner. Owner-only was a
    // guess at decision L and migration 20261122000100 corrected it.
    'agency:verify_high_value': ['manager', 'owner_admin'],

    // Operational task 3. A Manager records capital and reads the register;
    // only the Owner verifies it into the ledger or reverses it.
    'capital:view': ['manager', 'owner_admin'],
    'capital:record': ['manager', 'owner_admin'],
    'capital:verify': ['owner_admin'],
    'capital:reverse': ['owner_admin'],
  };

  it('covers every declared permission', () => {
    // A permission added without a row here is an untested capability.
    expect(Object.keys(MATRIX).sort()).toEqual([...PERMISSIONS].sort());
  });

  it.each(PERMISSIONS)('grants %s to exactly the intended roles', (permission) => {
    const expected = MATRIX[permission];

    for (const role of ROLE_KEYS) {
      expect(can([role], permission), `${role} / ${permission}`).toBe(
        expected.includes(role),
      );
    }
  });

  it('keeps a borrower out of every staff surface', () => {
    // The single most important row: a client must never reach staff data.
    for (const permission of [
      'dashboard:view',
      'users:view',
      'users:create',
      'users:assign_role',
      'settings:view',
      'settings:update',
      'audit:view',
    ] as const) {
      expect(can(['client'], permission), permission).toBe(false);
    }
  });

  it('keeps a Secretary/Treasurer out of user administration entirely', () => {
    for (const permission of [
      'users:view',
      'users:create',
      'users:update',
      'users:disable',
      'users:assign_role',
      'users:reset_password',
      'settings:update',
      'audit:view',
    ] as const) {
      expect(can(['secretary_treasurer'], permission), permission).toBe(false);
    }
  });

  it('lets a Manager see staff but administer none of them', () => {
    // The Manager's boundary is the one most likely to be widened by accident,
    // because "manager" sounds like it should include administration.
    expect(can(['manager'], 'users:view')).toBe(true);

    for (const permission of [
      'users:create',
      'users:update',
      'users:disable',
      'users:assign_role',
      'users:reset_password',
    ] as const) {
      expect(can(['manager'], permission), permission).toBe(false);
    }
  });

  it('keeps settings changes and the audit trail with the Owner alone', () => {
    for (const role of ['client', 'secretary_treasurer', 'manager'] as const) {
      expect(can([role], 'settings:update'), role).toBe(false);
      expect(can([role], 'audit:view'), role).toBe(false);
    }

    expect(can(['owner_admin'], 'settings:update')).toBe(true);
    expect(can(['owner_admin'], 'audit:view')).toBe(true);
  });

  it('gives the Owner every staff capability, and deliberately not the borrower one', () => {
    // `portal:view` is the client portal. An Owner administers the business
    // and does not hold it — which is the clearest demonstration that grants
    // are read from the matrix rather than inferred from rank.
    const borrowerOnly: readonly Permission[] = ['portal:view'];

    for (const permission of PERMISSIONS) {
      expect(can(['owner_admin'], permission), permission).toBe(
        !borrowerOnly.includes(permission),
      );
    }
  });
});

describe('rank never substitutes for an explicit grant', () => {
  it("does not give a higher-ranked role a lower one's exclusive permission", () => {
    // `portal:view` belongs to the lowest-ranked role. An Owner outranks a
    // client and still must not hold it — proof that grants are read from the
    // matrix and not derived from ordering.
    expect(ROLE_RANK.owner_admin).toBeGreaterThan(ROLE_RANK.client);
    expect(can(['owner_admin'], 'portal:view')).toBe(false);
    expect(can(['manager'], 'portal:view')).toBe(false);
  });

  it('does not give a Manager an Owner-only permission despite outranking others', () => {
    expect(ROLE_RANK.manager).toBeGreaterThan(ROLE_RANK.secretary_treasurer);
    expect(can(['manager'], 'users:assign_role')).toBe(false);
  });

  it('would not grant a newly added permission to anyone by default', () => {
    // Every permission is held by at least one role today, but the mechanism
    // that matters is that `can` reads the table rather than inferring from
    // rank — so an unlisted capability is held by nobody.
    // A Phase 5 capability that does not exist yet. It has to be one nothing
    // declares: the previous placeholder was `loans:approve`, which Phase 4
    // then granted, quietly turning this into a test of nothing.
    const unlisted = 'payments:post' as Permission;
    for (const role of ROLE_KEYS) {
      expect(can([role], unlisted), role).toBe(false);
    }
  });
});

describe('combining roles', () => {
  it('unions the grants of every role held', () => {
    // The documented rule: permissions are additive and there are no deny
    // rules, so holding an extra role can only ever widen access.
    const granted = permissionsFor(['secretary_treasurer', 'owner_admin']);

    expect(granted).toContain('settings:update');
    expect(granted).toContain('dashboard:view');
    expect(new Set(granted).size).toBe(granted.length);
  });

  it('gives a combination exactly the union, never more', () => {
    const combined = new Set(permissionsFor(['client', 'manager']));
    const expected = new Set([...ROLE_PERMISSIONS.client, ...ROLE_PERMISSIONS.manager]);

    expect([...combined].sort()).toEqual([...expected].sort());
  });

  it('does not let a second role unlock an Owner-only capability', () => {
    expect(can(['manager', 'secretary_treasurer'], 'users:assign_role')).toBe(false);
    expect(can(['client', 'manager'], 'audit:view')).toBe(false);
  });

  it('evaluates canAll and canAny', () => {
    expect(canAll(['owner_admin'], ['settings:view', 'settings:update'])).toBe(true);
    expect(canAll(['manager'], ['settings:view', 'settings:update'])).toBe(false);
    expect(canAny(['manager'], ['settings:view', 'settings:update'])).toBe(true);
    expect(canAny(['client'], ['settings:view', 'settings:update'])).toBe(false);
  });

  it('fails closed for no roles and for an unknown role', () => {
    expect(can([], 'dashboard:view')).toBe(false);
    expect(can(['not_a_role' as RoleKey], 'dashboard:view')).toBe(false);
    expect(permissionsFor([])).toEqual([]);
  });
});

describe('rolePermissionPairs', () => {
  it('flattens the matrix to the shape seeded into the database', () => {
    const pairs = rolePermissionPairs();

    const total = ROLE_KEYS.reduce((sum, role) => sum + ROLE_PERMISSIONS[role].length, 0);
    expect(pairs).toHaveLength(total);

    for (const { role, permission } of pairs) {
      expect(ROLE_PERMISSIONS[role]).toContain(permission);
    }
  });

  it('is deterministic, so the database comparison is stable', () => {
    expect(rolePermissionPairs()).toEqual(rolePermissionPairs());
  });
});

describe('profile statuses', () => {
  it('defines the lifecycle', () => {
    expect([...PROFILE_STATUSES]).toEqual([
      'active',
      'inactive',
      'suspended',
      'archived',
    ]);
  });

  it('permits transacting only when active', () => {
    expect(canTransact('active')).toBe(true);
    expect(canTransact('inactive')).toBe(false);
    expect(canTransact('suspended')).toBe(false);
    expect(canTransact('archived')).toBe(false);
  });

  it("identifies the archived state, this system's substitute for deletion", () => {
    expect(isArchived('archived')).toBe(true);
    expect(isArchived('inactive')).toBe(false);
  });

  it('labels every status', () => {
    for (const status of PROFILE_STATUSES) {
      expect(PROFILE_STATUS_LABELS[status]).toBeTruthy();
    }
  });

  it('discriminates statuses', () => {
    expect(isProfileStatus('active')).toBe(true);
    expect(isProfileStatus('deleted')).toBe(false);
  });
});

describe('repayment frequency defaults', () => {
  it('covers the cadences the business supports, and says which are open', () => {
    expect(REPAYMENT_FREQUENCY_DEFAULTS.map((entry) => entry.key)).toEqual([
      'daily',
      'every_2_days',
      'every_3_days',
      // Polytos Phase 3. Seven days is a week, every week.
      'weekly',
      // Polytos Phase 3. A calendar month is not a number of days at all.
      'monthly',
    ]);
    expect(REPAYMENT_FREQUENCY_DEFAULTS.map((entry) => entry.intervalDays)).toEqual([
      1,
      2,
      3,
      7,
      // Null, not 30: an `interval_days = 30` cadence would drift a loan
      // disbursed on 31 January onto 2 March, 1 April, 1 May.
      null,
    ]);
    expect(REPAYMENT_FREQUENCY_DEFAULTS.map((entry) => entry.cadenceKind)).toEqual([
      'fixed_days',
      'fixed_days',
      'fixed_days',
      'fixed_days',
      'calendar_month',
    ]);
    // The monthly cadence is closed until the business decides what a monthly
    // collection does in a month that has no such day. A cadence offered in a
    // picker that approval would then refuse is a control that fails late.
    expect(REPAYMENT_FREQUENCY_DEFAULTS.map((entry) => entry.isActive)).toEqual([
      true,
      true,
      true,
      true,
      false,
    ]);
  });
});

import { afterAll, describe, expect, it } from 'vitest';

import { deleteTestUsers, type TestUser } from '../helpers/auth-fixtures';
import { createDraftLoan, createLoanScenario } from '../helpers/loan-fixtures';
import { closePool, getClient, hasDatabase, queryOne, skipReason } from '../helpers/db';

/**
 * Submitting a loan application, as each role that may.
 *
 * ## What this is for
 *
 * "Submit application" was leaving finished applications in Draft. The cause
 * was not a missing capability and not a refused transition: it was that the
 * UPDATE behind the button was never checked. PostgREST answers an UPDATE that
 * matched **no row** with no error at all, so the screen reported a submission
 * that had not happened — and the register, reading the same database, still
 * said Draft.
 *
 * So these tests do not assert that a message was shown. They drive the exact
 * statements `submitLoanAction` and `approveLoanAction` run, as a real
 * Secretary/Treasurer, Manager and Owner/Administrator with real JWT subjects,
 * and then ask the **database** and the **register** where the loan is:
 *
 *   Secretary/Treasurer   draft -> pending_approval, and no further
 *   Manager               draft -> pending_approval -> approved
 *   Owner/Administrator   draft -> pending_approval -> approved
 *
 * and in every case: not active, not disbursed, no money released.
 *
 * `loan_workflow_register` is the register the screens read, so it is asserted
 * alongside `loans.status` rather than assumed to agree with it.
 */
const describeDb = hasDatabase ? describe : describe.skip;

if (!hasDatabase) {
  describe('loan application submission suite', () => {
    it.skip(`skipped — ${skipReason}`, () => undefined);
  });
}

/** The row count an UPDATE changed, which is the thing that was not checked. */
async function runAs(
  user: Pick<TestUser, 'authUserId'>,
  sql: string,
  params: readonly unknown[],
): Promise<number> {
  const client = await getClient();

  try {
    await client.query('begin');
    await client.query(`select set_config('request.jwt.claim.sub', $1, true)`, [
      user.authUserId,
    ]);
    await client.query('set local role authenticated');

    const result = await client.query(sql, [...params]);

    await client.query('reset role');
    await client.query('commit');

    return result.rowCount ?? 0;
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

/** `submitLoanAction`'s own statement, including the row it reads back. */
async function submitAs(
  user: Pick<TestUser, 'authUserId'>,
  loanId: string,
): Promise<number> {
  return runAs(
    user,
    `update public.loans set status = 'pending_approval', review_note = null
      where id = $1
      returning status`,
    [loanId],
  );
}

/** `approveLoanAction`'s own call. */
async function approveAs(
  user: Pick<TestUser, 'authUserId'>,
  loanId: string,
): Promise<void> {
  await runAs(user, `select public.approve_loan($1)`, [loanId]);
}

interface Placement {
  readonly status: string;
  readonly stage: string;
  readonly submittedBy: string | null;
  readonly approvedBy: string | null;
  readonly disbursedAt: string | null;
}

/** Where the loan is, according to the database and the register it feeds. */
async function placementOf(loanId: string): Promise<Placement> {
  return queryOne<Placement>(
    `select l.status,
            r.workflow_stage          as "stage",
            l.submitted_by::text      as "submittedBy",
            l.approved_by::text       as "approvedBy",
            l.disbursed_at::text      as "disbursedAt"
       from public.loans l
       join public.loan_workflow_register r on r.loan_id = l.id
      where l.id = $1`,
    [loanId],
  );
}

describeDb('submitting a loan application', () => {
  afterAll(async () => {
    await deleteTestUsers();
    await closePool();
  });

  it('moves a Secretary/Treasurer’s application to awaiting approval', async () => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId);

    expect((await placementOf(loanId)).status).toBe('draft');

    // The statement the button runs, and the row count the action now reads.
    // One row, not zero: a submission that changes nothing is the defect.
    expect(await submitAs(scenario.secretary, loanId)).toBe(1);

    const placement = await placementOf(loanId);

    expect(placement.status).toBe('pending_approval');
    expect(placement.stage).toBe('pending_approval');
    expect(placement.submittedBy).not.toBeNull();
    expect(placement.disbursedAt).toBeNull();
  });

  it('refuses to let a Secretary/Treasurer approve what they submitted', async () => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId);

    await submitAs(scenario.secretary, loanId);

    await expect(approveAs(scenario.secretary, loanId)).rejects.toThrow(/loans:approve/i);

    // Retained safely where a refused approval leaves it, which is the rule:
    // the application is not lost and not advanced.
    const placement = await placementOf(loanId);

    expect(placement.status).toBe('pending_approval');
    expect(placement.stage).toBe('pending_approval');
    expect(placement.approvedBy).toBeNull();
  });

  it.each([
    [
      'manager',
      (scenario: Awaited<ReturnType<typeof createLoanScenario>>) => scenario.manager,
    ],
    [
      'owner_admin',
      (scenario: Awaited<ReturnType<typeof createLoanScenario>>) => scenario.owner,
    ],
  ] as const)(
    'moves a %s’s application to awaiting disbursement, and no further',
    async (_role, pick) => {
      const scenario = await createLoanScenario();
      const approver = pick(scenario);
      const loanId = await createDraftLoan(scenario.clientId);

      // Exactly what the one-page form does for a role that may approve: the
      // submission, then the approval, as the same person — and nothing else.
      expect(await submitAs(approver, loanId)).toBe(1);
      await approveAs(approver, loanId);

      const placement = await placementOf(loanId);

      expect(placement.status).toBe('approved');
      // `proposed_disbursement_date` is today on the fixture, so the register
      // places it in the queue a disburser works from.
      expect(placement.stage).toBe('awaiting_disbursement');
      expect(placement.approvedBy).not.toBeNull();

      // No automatic disbursement. Releasing money is a separate decision on a
      // separate screen, and submission never reaches it.
      expect(placement.disbursedAt).toBeNull();
    },
  );

  it('does not submit a loan that is no longer a draft', async () => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId);

    await submitAs(scenario.secretary, loanId);
    await approveAs(scenario.owner, loanId);

    // The state machine refuses it, rather than the application reporting a
    // second submission that did not happen.
    await expect(submitAs(scenario.secretary, loanId)).rejects.toThrow(
      /cannot move from approved to pending_approval/i,
    );

    expect((await placementOf(loanId)).status).toBe('approved');
  });
});

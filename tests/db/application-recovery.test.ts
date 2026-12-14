import { afterAll, describe, expect, it } from 'vitest';

import {
  asServiceRole,
  asUserCommitted,
  createTestUser,
  deleteTestUsers,
  type TestUser,
} from '../helpers/auth-fixtures';
import {
  createDraftLoan,
  createLoanScenario,
  disburseLoan,
} from '../helpers/loan-fixtures';
import { deleteTestPayments, postPayment } from '../helpers/payment-fixtures';
import { closePool, hasDatabase, query, queryOne, skipReason } from '../helpers/db';

/**
 * An application that cannot be completed, and the way back out of one.
 *
 * ## What this is for
 *
 * Four of the applications carried over from the paper register sat in
 * Awaiting approval and could not move. Each needed a guarantor it did not
 * have, and `loan_guarantors` is frozen once an application leaves draft — so
 * approval refused them for want of a guarantor, and nothing could add one.
 * Return to draft, the one control that would have freed them, was reachable
 * only by somebody holding `loans:approve`, and the officers who had submitted
 * them did not.
 *
 * Two rules close that, and both are asserted here against the database
 * rather than against a screen:
 *
 *   - an application cannot be submitted with too few guarantors, so the
 *     unfixable state is never entered, and
 *   - the person who submitted an application can take it back, whether or
 *     not they may approve anything.
 *
 * The second half of the file is the other half of the same story: a borrower
 * whose loan is cleared and whose profile is short of what a new application
 * needs. The register's borrowers are in that state by the dozen, and the
 * question these tests answer is whether completing the profile is enough to
 * let them borrow again.
 */
const describeDb = hasDatabase ? describe : describe.skip;

if (!hasDatabase) {
  describe('application recovery suite', () => {
    it.skip(`skipped — ${skipReason}`, () => undefined);
  });
}

/** The submission statement `submitLoanAction` runs, as a signed-in user. */
async function submitAs(user: Pick<TestUser, 'authUserId'>, loanId: string) {
  return asUserCommitted(user, [
    {
      sql: `update public.loans set status = 'pending_approval', review_note = null
             where id = $1`,
      params: [loanId],
    },
  ]);
}

/** The statement `returnLoanToDraftAction` runs, as a signed-in user. */
async function returnToDraftAs(
  user: Pick<TestUser, 'authUserId'>,
  loanId: string,
  note: string,
) {
  return asUserCommitted(user, [
    {
      sql: `update public.loans set status = 'draft', review_note = $2 where id = $1`,
      params: [loanId, note],
    },
  ]);
}

async function statusOf(loanId: string): Promise<string> {
  const row = await queryOne<{ status: string }>(
    `select status from public.loans where id = $1`,
    [loanId],
  );
  return row.status;
}

async function reviewNoteOf(loanId: string): Promise<string | null> {
  const row = await queryOne<{ note: string | null }>(
    `select review_note as "note" from public.loans where id = $1`,
    [loanId],
  );
  return row.note;
}

/** The one refusal both halves of the submission rule raise. */
const TOO_FEW =
  /Guarantors are part of an application and cannot be added once it has been submitted/;

describeDb('an application cannot become un-completable', () => {
  afterAll(async () => {
    await deleteTestUsers();
    await closePool();
  });

  it('states the premise: guarantors are frozen once an application is submitted', async () => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId);

    await submitAs(scenario.secretary, loanId);

    // This is the trap, and it is working as designed: the terms and the
    // backing of a submitted application are what the approver is being asked
    // to decide on, so neither may move under them. The fix is therefore not
    // to unfreeze this — it is to refuse the submission that would need it.
    const attempt = await asUserCommitted(scenario.secretary, [
      {
        sql: `delete from public.loan_guarantors where loan_id = $1`,
        params: [loanId],
      },
    ]);

    expect(attempt.ok).toBe(false);
  });

  it('refuses a submission with too few guarantors, and says how many', async () => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId, {
      withoutLoanGuarantors: true,
    });

    const attempt = await submitAs(scenario.secretary, loanId);

    expect(attempt.ok).toBe(false);
    expect(attempt.message).toMatch(TOO_FEW);
    // The count, both halves of it: an officer who is told "needs 1 and has 0"
    // knows what to do next, and one told "insufficient_guarantors" does not.
    expect(attempt.message).toMatch(/needs 1 guarantor\(s\) and has 0/);
    expect(await statusOf(loanId)).toBe('draft');
  });

  it.each([
    ['an owner_admin', 'owner'],
    ['a manager', 'manager'],
  ] as const)('refuses %s the same submission', async (_label, role) => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId, {
      withoutLoanGuarantors: true,
    });

    // A capability is not an exemption. An Owner submitting an application
    // that can never be approved produces the same stuck row as anybody else,
    // and the Owner is the person who cannot be rescued by asking somebody
    // more senior.
    const attempt = await submitAs(
      role === 'owner' ? scenario.owner : scenario.manager,
      loanId,
    );

    expect(attempt.ok).toBe(false);
    expect(attempt.message).toMatch(TOO_FEW);
    expect(await statusOf(loanId)).toBe('draft');
  });

  it('refuses service_role too, which has no session to check', async () => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId, {
      withoutLoanGuarantors: true,
    });

    // The Phase 2 lesson, applied: the rule is stated before the trusted-path
    // exemption, so the key that bypasses Row Level Security does not bypass
    // this. An import or a repair script cannot create the stuck state either.
    const attempt = await asServiceRole(
      `update public.loans set status = 'pending_approval' where id = $1`,
      [loanId],
    );

    expect(attempt.ok).toBe(false);
    expect(attempt.message).toMatch(TOO_FEW);
    expect(await statusOf(loanId)).toBe('draft');
  });

  it('refuses the table owner, which is how a migration would do it', async () => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId, {
      withoutLoanGuarantors: true,
    });

    await expect(
      query(`update public.loans set status = 'pending_approval' where id = $1`, [
        loanId,
      ]),
    ).rejects.toThrow(TOO_FEW);

    expect(await statusOf(loanId)).toBe('draft');
  });

  it('counts the product minimum when it is higher than the business floor', async () => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId);

    // Business Loans require two. The application has the one the client's
    // register supplied, which satisfies the business floor and not the
    // product — and the effective minimum is the higher of the two, because a
    // product minimum that a business-wide setting could undercut would not be
    // a minimum.
    await query(
      `update public.loans
          set loan_product_id = (select id from public.loan_products
                                  where product_code = 'BL')
        where id = $1`,
      [loanId],
    );

    const attempt = await submitAs(scenario.secretary, loanId);

    expect(attempt.ok).toBe(false);
    expect(attempt.message).toMatch(/needs 2 guarantor\(s\) and has 1/);
  });

  it('submits once the guarantors are on the application', async () => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId);

    const attempt = await submitAs(scenario.secretary, loanId);

    expect(attempt.ok).toBe(true);
    expect(await statusOf(loanId)).toBe('pending_approval');
  });
});

describeDb('taking a submission back', () => {
  afterAll(async () => {
    await deleteTestUsers();
    await closePool();
  });

  it('lets the officer who submitted an application put it back in draft', async () => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId);

    await submitAs(scenario.secretary, loanId);

    // A Secretary/Treasurer holds loans:submit and not loans:approve. Before
    // this they could put an application beyond their own reach and had to
    // find a Manager to get it back — which is how four of them stayed where
    // they were.
    const attempt = await returnToDraftAs(
      scenario.secretary,
      loanId,
      'Guarantor was left off.',
    );

    expect(attempt.ok).toBe(true);
    expect(await statusOf(loanId)).toBe('draft');
    expect(await reviewNoteOf(loanId)).toBe('Guarantor was left off.');
  });

  it('refuses a different officer who holds only loans:submit', async () => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId);

    await submitAs(scenario.secretary, loanId);

    const other = await createTestUser('secretary_treasurer');
    const attempt = await returnToDraftAs(other, loanId, 'Not mine to withdraw.');

    // Not a review and not their submission, so neither door is open. The
    // relaxation is "your own submission", not "anybody who can submit".
    expect(attempt.ok).toBe(false);
    expect(attempt.message).toMatch(/loans:approve/);
    expect(await statusOf(loanId)).toBe('pending_approval');
  });

  it.each([
    ['an owner_admin', 'owner'],
    ['a manager', 'manager'],
  ] as const)('still lets %s return somebody else’s application', async (_l, role) => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId);

    await submitAs(scenario.secretary, loanId);

    const attempt = await returnToDraftAs(
      role === 'owner' ? scenario.owner : scenario.manager,
      loanId,
      'Principal looks wrong against the stated income.',
    );

    expect(attempt.ok).toBe(true);
    expect(await statusOf(loanId)).toBe('draft');
  });

  it('frees the guarantors again, so the application can be finished', async () => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId);

    await submitAs(scenario.secretary, loanId);
    await returnToDraftAs(scenario.secretary, loanId, 'Adding the second guarantor.');

    // The whole point of the return. In draft the backing can be changed, and
    // the application can then be submitted and approved — the route the four
    // stuck applications never had.
    const detach = await asUserCommitted(scenario.secretary, [
      { sql: `delete from public.loan_guarantors where loan_id = $1`, params: [loanId] },
    ]);

    expect(detach.ok).toBe(true);

    // And it cannot be re-submitted while it is short, so the return does not
    // become a new way into the stuck state.
    expect((await submitAs(scenario.secretary, loanId)).ok).toBe(false);
  });
});

describeDb('borrowing again after a loan is cleared', () => {
  afterAll(async () => {
    await deleteTestUsers();
    await closePool();
  });

  it('refuses a new application while the borrower’s profile is short', async () => {
    const scenario = await createLoanScenario({ incompleteLegacyClient: true });

    // The refusal arrives at INSERT, which is why the directory, the client
    // page and the cleared loan all say so now: by the time an officer has
    // filled in an application, the first statement already fails — and it
    // failed with a borrower standing at the counter.
    await expect(createDraftLoan(scenario.clientId)).rejects.toThrow(
      /incomplete profile, so a new loan cannot be issued/,
    );
  });

  it('names exactly what is missing, in the words the screens use', async () => {
    const scenario = await createLoanScenario({ incompleteLegacyClient: true });

    await expect(createDraftLoan(scenario.clientId)).rejects.toThrow(
      /Missing: sex, dateOfBirth, occupation/,
    );

    // The same list, in the same order, that the client page and the cleared
    // loan's prompt read. Both are computed from the same six values, so they
    // cannot disagree about which details to go and collect.
    const missing = await queryOne<{ details: string[] }>(
      `select public.client_missing_details($1) as "details"`,
      [scenario.clientId],
    );

    expect(missing.details).toEqual(['sex', 'dateOfBirth', 'occupation']);
  });

  it('lets the borrower take another loan once the profile is completed', async () => {
    const scenario = await createLoanScenario({ incompleteLegacyClient: true });

    await query(
      `update public.clients
          set sex = 'female', date_of_birth = '1992-04-04', occupation = 'Trader'
        where id = $1`,
      [scenario.clientId],
    );

    // `profile_incomplete` is a generated column, so completing the profile
    // clears it without anything having to remember to.
    const client = await queryOne<{ incomplete: boolean; missing: string[] }>(
      `select profile_incomplete as "incomplete",
              public.client_missing_details(id) as "missing"
         from public.clients where id = $1`,
      [scenario.clientId],
    );

    expect(client.incomplete).toBe(false);
    expect(client.missing).toEqual([]);

    // The whole way through, not merely as far as the insert that used to
    // fail: a borrower the business wants back is no use half-approved.
    const loanId = await createDraftLoan(scenario.clientId);

    expect((await submitAs(scenario.secretary, loanId)).ok).toBe(true);
    expect(
      (
        await asUserCommitted(scenario.owner, [
          { sql: `select public.approve_loan($1)`, params: [loanId] },
        ])
      ).ok,
    ).toBe(true);
    expect(await statusOf(loanId)).toBe('approved');
  });

  it('completes a profile one detail at a time, as the screen now allows', async () => {
    const scenario = await createLoanScenario({ incompleteLegacyClient: true });

    // What the lenient edit schema permits: saving what is known today
    // without being made to invent the rest. A borrower who remembers their
    // occupation but has to bring their date of birth tomorrow should not
    // have to be turned away twice.
    await query(`update public.clients set occupation = 'Trader' where id = $1`, [
      scenario.clientId,
    ]);

    const halfway = await queryOne<{ incomplete: boolean; missing: string[] }>(
      `select profile_incomplete as "incomplete",
              public.client_missing_details(id) as "missing"
         from public.clients where id = $1`,
      [scenario.clientId],
    );

    expect(halfway.incomplete).toBe(true);
    expect(halfway.missing).toEqual(['sex', 'dateOfBirth']);

    // Still refused, and the refusal now names two details rather than three.
    await expect(createDraftLoan(scenario.clientId)).rejects.toThrow(
      /Missing: sex, dateOfBirth/,
    );
  });

  it('leaves an existing loan alone while the borrower’s profile is short', async () => {
    const scenario = await createLoanScenario({ incompleteLegacyClient: true });

    await query(
      `update public.clients
          set sex = 'female', date_of_birth = '1992-04-04', occupation = 'Trader'
        where id = $1`,
      [scenario.clientId],
    );

    const loanId = await createDraftLoan(scenario.clientId);
    await submitAs(scenario.secretary, loanId);
    await asUserCommitted(scenario.owner, [
      { sql: `select public.approve_loan($1)`, params: [loanId] },
    ]);

    // The detail goes missing again — a correction to a record that should
    // never have carried a guessed value, which is a thing that happens.
    await query(`update public.clients set occupation = null where id = $1`, [
      scenario.clientId,
    ]);

    // The rule is about issuing, not about collecting. An existing loan must
    // still be workable, because a borrower who owes money still owes it —
    // and stopping repayments would be the first thing a rule this broad
    // could break.
    const update = await asUserCommitted(scenario.owner, [
      {
        sql: `update public.loans set review_note = 'noted' where id = $1`,
        params: [loanId],
      },
    ]);

    expect(update.ok).toBe(true);
    expect(await statusOf(loanId)).toBe('approved');
  });
});

describeDb('a borrower who paid, and came back', () => {
  afterAll(async () => {
    await deleteTestPayments();
    await deleteTestUsers();
    await closePool();
  });

  it('issues a second loan once the first is cleared and the profile is complete', async () => {
    const scenario = await createLoanScenario({ incompleteLegacyClient: true });

    // The borrower as the register carried them: three details short. Their
    // existing loan is not in question — this is about the next one.
    await query(
      `update public.clients
          set sex = 'female', date_of_birth = '1992-04-04', occupation = 'Trader'
        where id = $1`,
      [scenario.clientId],
    );

    const first = await createDraftLoan(scenario.clientId, { principal: 300_000 });
    await disburseLoan(first, scenario);

    // Settle it in full. The payment function clears the loan itself when
    // nothing is left outstanding, which is the event the whole screen-level
    // prompt hangs off.
    const owed = await queryOne<{ total: string }>(
      `select total_expected_repayment::text as "total" from public.loans where id = $1`,
      [first],
    );

    await postPayment(first, scenario.owner, { amount: Number(owed.total) });

    expect(await statusOf(first)).toBe('cleared');

    // And now the thing the business actually wants: the same borrower
    // borrowing again. `loans_enforce_active_limit` permits one active loan,
    // and a cleared one does not count — so this is the repeat borrowing the
    // register's best customers were being refused.
    const second = await createDraftLoan(scenario.clientId, { principal: 400_000 });

    expect((await submitAs(scenario.secretary, second)).ok).toBe(true);
    expect(
      (
        await asUserCommitted(scenario.owner, [
          { sql: `select public.approve_loan($1)`, params: [second] },
        ])
      ).ok,
    ).toBe(true);
    expect(await statusOf(second)).toBe('approved');
  });

  it('refuses the second loan while the profile is still short', async () => {
    const scenario = await createLoanScenario({ incompleteLegacyClient: true });

    await query(
      `update public.clients
          set sex = 'female', date_of_birth = '1992-04-04', occupation = 'Trader'
        where id = $1`,
      [scenario.clientId],
    );

    const first = await createDraftLoan(scenario.clientId, { principal: 300_000 });
    await disburseLoan(first, scenario);

    const owed = await queryOne<{ total: string }>(
      `select total_expected_repayment::text as "total" from public.loans where id = $1`,
      [first],
    );

    await postPayment(first, scenario.owner, { amount: Number(owed.total) });
    expect(await statusOf(first)).toBe('cleared');

    // A detail goes missing again — a guessed value corrected to nothing,
    // which is a thing that happens on a record that came in off paper.
    await query(`update public.clients set occupation = null where id = $1`, [
      scenario.clientId,
    ]);

    // Refused, and the cleared loan's own screen is where the officer is told
    // so, because that is the screen they are looking at when the borrower
    // asks.
    await expect(createDraftLoan(scenario.clientId)).rejects.toThrow(
      /incomplete profile, so a new loan cannot be issued/,
    );

    // The cleared loan is untouched by the refusal.
    expect(await statusOf(first)).toBe('cleared');
  });
});

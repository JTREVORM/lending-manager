import { afterAll, describe, expect, it } from 'vitest';

import {
  asServiceRole,
  asUserCommitted,
  deleteTestUsers,
  type TestUser,
} from '../helpers/auth-fixtures';
import {
  attachSupportingDocument,
  createDraftLoan,
  createLoanScenario,
  fundForDisbursement,
  tryApproveSubmittedLoan,
} from '../helpers/loan-fixtures';
import { LOAN_APPROVAL_FAILURES } from '@/lib/domain/loan';
import { closePool, hasDatabase, query, queryOne, skipReason } from '../helpers/db';

/**
 * A product that asks for evidence gets it.
 *
 * ## What this is for
 *
 * `loan_products.requires_supporting_documents` was configuration nothing
 * read. Four of the six products set it; the application screen showed a
 * notice about it and no rule anywhere enforced it. A draft saved with no
 * document submitted, validated with no failures and approved — which is to
 * say the column described an intention rather than a rule, and an officer
 * reading the notice and a system acting on it disagreed.
 *
 * Migration `20261221000100` makes it a rule, and states it at the two points
 * the lifecycle actually turns:
 *
 *   - **submission**, in `loans_guard_transition`, so an application that
 *     cannot be approved is never created, and
 *   - **approval**, in `validate_loan_for_approval_internal`, so the
 *     readiness panel names the same rule the approval enforces.
 *
 * ## Why submission is the gate and not approval alone
 *
 * `loan_documents_guard` has always frozen the documents on an application
 * past draft: they are what the approver is being asked to decide on, the
 * same discipline that freezes its guarantors and its terms. So an approval
 * blocker on its own would have produced LN260001 again — an application
 * awaiting a decision, refused for want of a document, with no way to attach
 * one. Refusing the submission is what keeps that state out of existence,
 * and the pairing is asserted here rather than assumed: the test
 * `'cannot reach a decision needing a document it can no longer take'` is the
 * one that would fail if a later change moved the rule to approval alone.
 *
 * ## What is deliberately left alone
 *
 * Quick Loans and the legacy product set the column false, and a product that
 * asks for nothing must not grow a requirement — optional stays optional.
 * `loans_guard_transition` is BEFORE UPDATE only, so `import_legacy_loan` and
 * `take_on_existing_agreement`, which insert a loan straight to `active`, are
 * untouched: a carried-over agreement is evidence of a decision already made
 * and is not being asked to satisfy a rule written afterwards.
 */
const describeDb = hasDatabase ? describe : describe.skip;

if (!hasDatabase) {
  describe('supporting documents suite', () => {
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

async function statusOf(loanId: string): Promise<string> {
  const row = await queryOne<{ status: string }>(
    `select status from public.loans where id = $1`,
    [loanId],
  );
  return row.status;
}

/** Point an application at a named product. */
async function useProduct(loanId: string, code: string): Promise<void> {
  await query(
    `update public.loans
        set loan_product_id = (select id from public.loan_products
                                where product_code = $2)
      where id = $1`,
    [loanId, code],
  );
}

async function failureCodes(loanId: string): Promise<readonly string[]> {
  const rows = await query<{ failure_code: string }>(
    `select failure_code from public.validate_loan_for_approval($1)`,
    [loanId],
  );
  return rows.map((row) => row.failure_code);
}

/** The one refusal the submission guard raises. */
const REFUSAL = /requires a supporting document and this application has none/;

describeDb('the document a product asks for', () => {
  afterAll(async () => {
    await deleteTestUsers();
    await closePool();
  });

  // -------------------------------------------------------------------------
  // The premise
  // -------------------------------------------------------------------------

  it('states the premise: four of the six products ask for one', async () => {
    const rows = await query<{ product_code: string; requires: boolean }>(
      `select product_code, requires_supporting_documents as "requires"
         from public.loan_products order by product_code`,
    );

    // Quoted so that a product repointed at the other setting shows up here
    // as a decision somebody made rather than as a silent change of rule.
    expect(Object.fromEntries(rows.map((r) => [r.product_code, r.requires]))).toEqual({
      QL: false,
      SL: true,
      BL: true,
      IL: true,
      ML: true,
      'IL-LEGACY': false,
    });
  });

  // -------------------------------------------------------------------------
  // A draft may be saved without one
  // -------------------------------------------------------------------------

  it('saves a draft with no document at all', async () => {
    const scenario = await createLoanScenario();

    // The requirement is on submitting, not on drafting. An officer taking an
    // application over a counter fills the form before the borrower has
    // produced the ID, and a rule that refused the save would lose the form.
    const loanId = await createDraftLoan(scenario.clientId, {
      withoutSupportingDocuments: true,
    });

    expect(await statusOf(loanId)).toBe('draft');
    const row = await queryOne<{ count: string }>(
      `select count(*)::text as count from public.loan_documents where loan_id = $1`,
      [loanId],
    );
    expect(row.count).toBe('0');
  });

  it('lets a draft be edited and re-saved while it has no document', async () => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId, {
      withoutSupportingDocuments: true,
    });

    const attempt = await asUserCommitted(scenario.secretary, [
      {
        sql: `update public.loans set principal_amount = 750000 where id = $1`,
        params: [loanId],
      },
    ]);

    expect(attempt.ok).toBe(true);
  });

  // -------------------------------------------------------------------------
  // Submission is refused without one
  // -------------------------------------------------------------------------

  it('refuses a submission with no document, and names the product', async () => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId, {
      withoutSupportingDocuments: true,
    });

    const attempt = await submitAs(scenario.secretary, loanId);

    expect(attempt.ok).toBe(false);
    expect(attempt.message).toMatch(REFUSAL);
    // The product by name, the tab to go to and the document to look for. An
    // officer told `supporting_documents_missing` knows none of those.
    expect(attempt.message).toMatch(/Individual Loans/);
    expect(attempt.message).toMatch(/Documents tab/);
    expect(attempt.message).toMatch(/National ID/);
    // And that the work is not lost, which is the question an officer whose
    // submission was just refused actually has.
    expect(attempt.message).toMatch(/nothing entered on it is lost/);
    expect(await statusOf(loanId)).toBe('draft');
  });

  // Business Loans is left off: it asks for two guarantors, and that rule is
  // stated first, so the refusal an officer sees there is the guarantor one.
  // BL's own wording is asserted through the approval detail below.
  it.each([
    ['Salary Loans', 'SL'],
    ['Individual Loans', 'IL'],
  ] as const)('refuses it on %s too, by that name', async (name, code) => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId, {
      withoutSupportingDocuments: true,
    });
    await useProduct(loanId, code);

    const attempt = await submitAs(scenario.secretary, loanId);

    expect(attempt.ok).toBe(false);
    expect(attempt.message).toMatch(new RegExp(`^${name} requires a supporting`));
  });

  it.each([
    ['an owner_admin', 'owner'],
    ['a manager', 'manager'],
  ] as const)('refuses %s the same submission', async (_label, role) => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId, {
      withoutSupportingDocuments: true,
    });

    // A capability is not an exemption, the same reading `20261213000200`
    // took of the guarantor rule. An Owner who submits an application that
    // cannot be approved is the person nobody more senior can rescue.
    const attempt = await submitAs(
      role === 'owner' ? scenario.owner : scenario.manager,
      loanId,
    );

    expect(attempt.ok).toBe(false);
    expect(attempt.message).toMatch(REFUSAL);
    expect(await statusOf(loanId)).toBe('draft');
  });

  it('refuses service_role, which has no session to check', async () => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId, {
      withoutSupportingDocuments: true,
    });

    // The rule is stated before the trusted-path exemption, so the key that
    // bypasses Row Level Security does not bypass this either.
    const attempt = await asServiceRole(
      `update public.loans set status = 'pending_approval' where id = $1`,
      [loanId],
    );

    expect(attempt.ok).toBe(false);
    expect(attempt.message).toMatch(REFUSAL);
    expect(await statusOf(loanId)).toBe('draft');
  });

  it('refuses the table owner, which is how a migration would do it', async () => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId, {
      withoutSupportingDocuments: true,
    });

    await expect(
      query(`update public.loans set status = 'pending_approval' where id = $1`, [
        loanId,
      ]),
    ).rejects.toThrow(REFUSAL);

    expect(await statusOf(loanId)).toBe('draft');
  });

  it('submits once the document is filed', async () => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId, {
      withoutSupportingDocuments: true,
    });

    expect((await submitAs(scenario.secretary, loanId)).ok).toBe(false);

    await attachSupportingDocument(loanId);

    const attempt = await submitAs(scenario.secretary, loanId);

    expect(attempt.ok).toBe(true);
    expect(await statusOf(loanId)).toBe('pending_approval');
  });

  it('accepts any one of the kinds that belongs to the application', async () => {
    // The rule counts evidence, not a particular document: the product does
    // not say *which* paper, and a business that files a trading licence has
    // answered it as well as one that files an ID.
    for (const kind of [
      'supporting',
      'payslip',
      'employment_letter',
      'trading_licence',
      'bank_statement',
      'business_photo',
    ]) {
      const scenario = await createLoanScenario();
      const loanId = await createDraftLoan(scenario.clientId, {
        withoutSupportingDocuments: true,
      });
      await attachSupportingDocument(loanId, { kind });

      const attempt = await submitAs(scenario.secretary, loanId);

      expect(attempt.ok, kind).toBe(true);
    }
  });

  // -------------------------------------------------------------------------
  // A guarantor's own paperwork is not the application's evidence
  // -------------------------------------------------------------------------

  it("does not count a guarantor's document as the application's", async () => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId, {
      withoutSupportingDocuments: true,
    });

    const guarantorRow = await queryOne<{ id: string }>(
      `select id from public.loan_guarantors where loan_id = $1 limit 1`,
      [loanId],
    );
    await query(
      `insert into public.loan_documents
         (loan_id, loan_guarantor_id, kind, storage_path, content_type, byte_size)
       values ($1::uuid, $2::uuid, 'guarantor_photograph',
               'loans/' || $1::text || '/guarantor_photograph/' ||
                 md5(gen_random_uuid()::text) || '.jpg',
               'image/jpeg', 20000)`,
      [loanId, guarantorRow.id],
    );

    // A guarantor's photograph answers the guarantor requirement, which is a
    // separate rule with its own refusal. Counting it here would let an
    // application satisfy the borrower's evidence with somebody else's.
    const attempt = await submitAs(scenario.secretary, loanId);

    expect(attempt.ok).toBe(false);
    expect(attempt.message).toMatch(REFUSAL);
  });

  // -------------------------------------------------------------------------
  // Optional stays optional
  // -------------------------------------------------------------------------

  it('submits a Quick Loan with no document, because QL asks for none', async () => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId, {
      principal: 500_000,
      termMonths: 1,
      withoutSupportingDocuments: true,
    });
    await useProduct(loanId, 'QL');

    const attempt = await submitAs(scenario.secretary, loanId);

    expect(attempt.ok).toBe(true);
    expect(await statusOf(loanId)).toBe('pending_approval');
  });

  it('reports no document failure on a Quick Loan at approval either', async () => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId, {
      principal: 500_000,
      termMonths: 1,
      withoutSupportingDocuments: true,
    });
    await useProduct(loanId, 'QL');

    expect(await failureCodes(loanId)).not.toContain('supporting_documents_missing');
  });

  // -------------------------------------------------------------------------
  // Approval reports the same rule
  // -------------------------------------------------------------------------

  it('reports supporting_documents_missing while the draft has none', async () => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId, {
      withoutSupportingDocuments: true,
    });

    // The readiness panel on a draft reads this, which is where an officer
    // sees the rule before meeting it — and the approval enforces the same
    // one, so the screen and the decision cannot disagree.
    expect(await failureCodes(loanId)).toContain('supporting_documents_missing');

    await attachSupportingDocument(loanId);

    expect(await failureCodes(loanId)).not.toContain('supporting_documents_missing');
  });

  it('names the product in the failure detail', async () => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId, {
      withoutSupportingDocuments: true,
    });
    await useProduct(loanId, 'BL');

    const rows = await query<{ failure_code: string; detail: string | null }>(
      `select failure_code, detail from public.validate_loan_for_approval($1)`,
      [loanId],
    );

    const row = rows.find((r) => r.failure_code === 'supporting_documents_missing');
    expect(row?.detail).toBe('Business Loans');
  });

  it('refuses an approval whose document was taken off behind the guard', async () => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId);
    expect((await submitAs(scenario.secretary, loanId)).ok).toBe(true);

    // How contrived this has to be is the finding. A submitted application
    // cannot be repointed at another product — `loans_guard_transition`
    // freezes the terms — and its documents cannot be removed, so the only
    // way to reach an approval that needs a document and has none is to
    // suspend the guard, which is to say a repair script or a bad migration.
    // The approval rule exists for exactly that: it is the second statement
    // of a rule the submission already made, not the only one.
    await query(`alter table public.loan_documents disable trigger loan_documents_guard`);
    try {
      await query(`delete from public.loan_documents where loan_id = $1`, [loanId]);
    } finally {
      await query(
        `alter table public.loan_documents enable trigger loan_documents_guard`,
      );
    }

    const refusal = await tryApproveSubmittedLoan(loanId, {
      secretary: scenario.secretary,
      owner: scenario.owner,
    });

    expect(refusal).toMatch(/supporting_documents_missing/);
    expect(await statusOf(loanId)).toBe('pending_approval');
  });

  it('cannot be repointed at another product once submitted', async () => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId);
    expect((await submitAs(scenario.secretary, loanId)).ok).toBe(true);

    // Stated here because the test above depends on it: if the product could
    // be changed under a submitted application, an officer could submit under
    // Quick Loans and have it approved as an Individual Loan, and the
    // document rule would be a rule anybody could step around.
    await expect(useProduct(loanId, 'QL')).rejects.toThrow(
      /agreed terms of a loan cannot be changed after it leaves draft/,
    );
  });

  // -------------------------------------------------------------------------
  // The state that must not exist
  // -------------------------------------------------------------------------

  it('cannot reach a decision needing a document it can no longer take', async () => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId, {
      withoutSupportingDocuments: true,
    });

    // Two halves of one rule, asserted together because the pairing is the
    // rule. First: the documents on a submitted application are frozen.
    await attachSupportingDocument(loanId);
    expect((await submitAs(scenario.secretary, loanId)).ok).toBe(true);

    await expect(attachSupportingDocument(loanId, { kind: 'payslip' })).rejects.toThrow(
      /documents on a pending_approval application cannot be changed/,
    );

    // Second: which is survivable only because the submission was refused
    // while a document could still be taken. If a later change moved the
    // document rule to approval alone, this test is the one that would fail,
    // and the stuck application would be back.
    const other = await createDraftLoan(scenario.clientId, {
      withoutSupportingDocuments: true,
    });
    expect((await submitAs(scenario.secretary, other)).ok).toBe(false);
    expect(await statusOf(other)).toBe('draft');
  });

  it('lets a returned application be fixed and resubmitted', async () => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId, {
      withoutSupportingDocuments: true,
    });
    await attachSupportingDocument(loanId);
    expect((await submitAs(scenario.secretary, loanId)).ok).toBe(true);

    // An approver sends it back for a better copy of the ID. Back in draft
    // the documents unfreeze, the old one comes off, the new one goes on, and
    // the application submits again — the whole round trip, because a rule
    // that could only be satisfied once would be a rule nobody could correct.
    const returned = await asUserCommitted(scenario.owner, [
      {
        sql: `update public.loans set status = 'draft', review_note = $2 where id = $1`,
        params: [loanId, 'The ID copy is unreadable.'],
      },
    ]);
    expect(returned.ok).toBe(true);

    await query(`delete from public.loan_documents where loan_id = $1`, [loanId]);
    expect((await submitAs(scenario.secretary, loanId)).ok).toBe(false);

    await attachSupportingDocument(loanId, { label: 'National ID (reissued)' });

    const attempt = await submitAs(scenario.secretary, loanId);
    expect(attempt.ok).toBe(true);
    expect(await statusOf(loanId)).toBe('pending_approval');
  });

  // -------------------------------------------------------------------------
  // What the rule must not reach
  // -------------------------------------------------------------------------

  it('leaves every later transition alone', async () => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId);
    expect((await submitAs(scenario.secretary, loanId)).ok).toBe(true);

    const refusal = await tryApproveSubmittedLoan(loanId, {
      secretary: scenario.secretary,
      owner: scenario.owner,
    });
    expect(refusal).toBeNull();
    expect(await statusOf(loanId)).toBe('approved');

    // The rule is stated for draft → pending_approval and nowhere else. A
    // loan whose documents went missing after approval — which no screen
    // offers, but a repair script might — must still be disbursable,
    // repayable and closable: a rule about an application is not a rule about
    // a loan the business has already agreed, and a borrower waiting for
    // money is not made to wait on paperwork about a decision already taken.
    await query(`alter table public.loan_documents disable trigger loan_documents_guard`);
    try {
      await query(`delete from public.loan_documents where loan_id = $1`, [loanId]);
    } finally {
      await query(
        `alter table public.loan_documents enable trigger loan_documents_guard`,
      );
    }

    await fundForDisbursement(loanId);
    const disbursed = await asUserCommitted(scenario.owner, [
      { sql: `select public.disburse_loan($1)`, params: [loanId] },
    ]);

    expect(disbursed.ok).toBe(true);
    expect(await statusOf(loanId)).toBe('active');
  });

  it('answers true for an application whose product asks for nothing', async () => {
    const scenario = await createLoanScenario();
    const loanId = await createDraftLoan(scenario.clientId, {
      withoutSupportingDocuments: true,
    });
    await useProduct(loanId, 'IL-LEGACY');

    // The helper is the one answer both rules read, so it is asserted
    // directly as well as through them.
    const row = await queryOne<{ satisfied: boolean }>(
      `select public.loan_supporting_documents_satisfied($1) as "satisfied"`,
      [loanId],
    );
    expect(row.satisfied).toBe(true);
  });

  it('is not reachable by a signed-in session', async () => {
    // It takes a loan id and answers a question about a row the caller's own
    // policy may not return, so it runs as the table owner — and nothing but
    // the two privileged callers may call it.
    const rows = await query<{ has: boolean }>(
      `select has_function_privilege('authenticated',
                'public.loan_supporting_documents_satisfied(uuid)', 'execute') as "has"`,
    );
    expect(rows[0]?.has).toBe(false);

    const anon = await query<{ has: boolean }>(
      `select has_function_privilege('anon',
                'public.loan_supporting_documents_satisfied(uuid)', 'execute') as "has"`,
    );
    expect(anon[0]?.has).toBe(false);
  });
});

/**
 * Do the database's refusals and the interface's vocabulary agree?
 *
 * They did not, and that is how the document rule came to be added to a screen
 * that would have dropped it. `loanApprovalFailures` read the validator's rows
 * and quietly discarded any code `LOAN_APPROVAL_FAILURES` did not name — so a
 * loan the database would refuse came back with an empty list, the screen said
 * every rule was satisfied, and `approve_loan` then refused it in its own
 * words. The same "told it was complete, then refused at the decision" shape
 * that `20261213000200` was written to end.
 *
 * Both halves are fixed. An unrecognised code fails closed, so no future rule
 * can be dropped on the way to a screen; and the eleven codes this build once
 * could not name are all named, so none of them arrives as an unhelpfully
 * worded refusal either.
 *
 * What this test holds in place is the agreement itself, in both directions:
 * every code the database can return is one this build words, and every code
 * this build words is one the database can return. A thirty-first rule added
 * to the validator breaks this test rather than reaching a screen unworded,
 * and a rule deleted from the database breaks it rather than leaving dead
 * wording behind.
 *
 * One name is on this build's list and is not a rule of the database's:
 * `unrecognised_refusal`, which is what the application says about a refusal
 * it meets and cannot word. It exists precisely so that the fail-closed
 * answer can be *shown beside* the refusals the build does name rather than
 * replacing them. It is exempted here by name, not by a rule of the shape
 * "anything unmatched is fine" — and the exemption is asserted in both
 * directions too, so that the day the database gains a code of this name the
 * test says so rather than letting two different things wear one word.
 */
describeDb('the failure codes the database can return', () => {
  afterAll(async () => {
    await closePool();
  });

  it('names every one of them, and names nothing it cannot return', async () => {
    // Scraped from the validator's own body rather than provoked one rule at a
    // time: provoking all thirty would need thirty scenarios, and
    // the pattern `return query select 'code'::text` is how every one of them
    // is emitted, so the scrape is exact rather than approximate.
    const rows = await query<{ code: string }>(
      `select distinct m[1] as code
         from pg_proc p,
              regexp_matches(p.prosrc,
                'return query[[:space:]]+select[[:space:]]+''([a-z_]+)''::text',
                'g') m
        where p.proname = 'validate_loan_for_approval_internal'
        order by 1`,
    );

    const emitted = rows.map((row) => row.code);
    const named = [...LOAN_APPROVAL_FAILURES] as string[];

    // The one name that is the application's own, stated here rather than
    // filtered for: if it ever became a rule of the validator's, the
    // assertion below it would fail and somebody would have to decide which
    // of the two things the word means.
    const APPLICATION_ONLY = ['unrecognised_refusal'];

    expect(named).toEqual(expect.arrayContaining(APPLICATION_ONLY));
    expect(emitted).not.toEqual(expect.arrayContaining(APPLICATION_ONLY));

    // Nothing the database emits is unaccounted for. A new rule in the
    // validator fails here, at a name, rather than on a screen that tells a
    // loan officer every rule is satisfied.
    expect(emitted.filter((code) => !named.includes(code))).toEqual([]);

    // Every other code this build names is one the database can actually
    // return, so a rule deleted from the database cannot leave dead wording
    // behind.
    expect(
      named.filter((code) => !emitted.includes(code) && !APPLICATION_ONLY.includes(code)),
    ).toEqual([]);
  });

  it('includes the document rule among them', async () => {
    const rows = await query<{ code: string }>(
      `select distinct m[1] as code
         from pg_proc p,
              regexp_matches(p.prosrc,
                'return query[[:space:]]+select[[:space:]]+''([a-z_]+)''::text',
                'g') m
        where p.proname = 'validate_loan_for_approval_internal'`,
    );

    expect(rows.map((row) => row.code)).toContain('supporting_documents_missing');
  });
});

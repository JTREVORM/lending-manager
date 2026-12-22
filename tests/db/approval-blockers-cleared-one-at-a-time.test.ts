/**
 * Several requirements outstanding at once, cleared one at a time.
 *
 * ## Why this file exists
 *
 * Every other test of the approval validator puts one rule in front of it:
 * `supporting-documents.test.ts` asks about the document, `guarantor-age.test.ts`
 * asks about the date of birth, `approval-refusals-the-eleven.test.ts` asks
 * about one of the eleven. Each is right about its own rule, and between them
 * they say nothing about the shape a real application actually arrives in —
 * two or three things short at the same time, fixed one at a time, over as
 * many visits to the screen.
 *
 * That gap is not theoretical. Integrating the document rule with the
 * guarantor-age rule put two independently written clauses into one function
 * body, and the first version of the application's fail-closed read collapsed
 * a four-row answer into one row. Both are the same kind of defect: correct
 * about one rule, wrong about several, and invisible to every test that only
 * ever asks about one.
 *
 * ## What is asserted
 *
 * One application, four requirements, in the order an officer meets them:
 *
 *   1. no guarantors and no document — two refusals from one call;
 *   2. guarantors attached, their date of birth unrecorded — the count is
 *      satisfied, the age is not, the document is still missing;
 *   3. the date of birth recorded — the age clears and nothing else moves;
 *   4. the document filed — the list empties, the submission the document rule
 *      guards is accepted, and the approval the other three guard goes through.
 *
 * Each step asserts the whole list, not a containment: a step that cleared
 * more than was done would put the Approve control in front of somebody too
 * early, and one that cleared less would send them back to work already
 * finished. The rule being removed at each step belongs to a different
 * migration from the one before it, which is the point — this is the test
 * that fails if either migration's clause is lost when a third restates the
 * function.
 *
 * The same shape is asserted of the application's read of this answer, and of
 * a refusal it cannot name, in
 * `tests/integration/loan-approval-failures.test.ts` and
 * `tests/unit/loan-blockers.test.ts`. This file is about the database's own
 * answer.
 */
import { afterAll, describe, expect, it } from 'vitest';

import { closePool, hasDatabase, query, skipReason } from '../helpers/db';
import {
  approveLoan,
  attachClientGuarantorsToLoan,
  attachSupportingDocument,
  createDraftLoan,
  createLoanScenario,
  submitLoan,
} from '../helpers/loan-fixtures';

const describeDb = hasDatabase ? describe : describe.skip;

if (!hasDatabase) {
  describe('clearing approval blockers one at a time', () => {
    it.skip(`skipped — ${skipReason}`, () => undefined);
  });
}

async function failureCodes(loanId: string): Promise<readonly string[]> {
  const rows = await query<{ failure_code: string }>(
    `select failure_code from public.validate_loan_for_approval($1)`,
    [loanId],
  );
  return rows.map((row) => row.failure_code);
}

/** Unrecord the date of birth of every guarantor standing behind a loan. */
async function forgetGuarantorAges(loanId: string): Promise<void> {
  await query(
    `update public.guarantors g
        set date_of_birth = null
      where exists (select 1 from public.loan_guarantors lg
                     where lg.guarantor_id = g.id and lg.loan_id = $1)`,
    [loanId],
  );
}

async function recordGuarantorAges(loanId: string, born: string): Promise<void> {
  await query(
    `update public.guarantors g
        set date_of_birth = $2::date
      where exists (select 1 from public.loan_guarantors lg
                     where lg.guarantor_id = g.id and lg.loan_id = $1)`,
    [loanId, born],
  );
}

describeDb('an application short of several requirements at once', () => {
  afterAll(async () => {
    await closePool();
  });

  it('names each of them, and clears exactly the one that was satisfied', async () => {
    const borrower = await createLoanScenario();
    const loanId = await createDraftLoan(borrower.clientId, {
      withoutLoanGuarantors: true,
      withoutSupportingDocuments: true,
    });

    // 1. Two rules, from two migrations, in one answer.
    expect([...(await failureCodes(loanId))].sort()).toEqual([
      'insufficient_guarantors',
      'supporting_documents_missing',
    ]);

    // 2. The guarantors are found and sign; nobody has asked them their age.
    //    The count clears, the age does not, and the document is untouched by
    //    either — which is the assertion that fails if one migration's clause
    //    is written over the other's.
    await attachClientGuarantorsToLoan(loanId, borrower.clientId);
    await forgetGuarantorAges(loanId);

    expect([...(await failureCodes(loanId))].sort()).toEqual([
      'guarantor_age_unknown',
      'supporting_documents_missing',
    ]);

    // 3. The date of birth is recorded. One rule clears, one remains.
    await recordGuarantorAges(loanId, '1984-06-02');

    expect(await failureCodes(loanId)).toEqual(['supporting_documents_missing']);

    // 4. The document is filed. Nothing is left, and the two gates the two
    //    migrations wrote — the submission guard and the approval validator —
    //    both let it through.
    await attachSupportingDocument(loanId);

    expect(await failureCodes(loanId)).toEqual([]);
    await expect(submitLoan(loanId, borrower)).resolves.toBeUndefined();
    await expect(approveLoan(loanId, borrower)).resolves.toBeUndefined();
  });

  it('refuses the submission while any one of them is outstanding', async () => {
    /*
      The same four requirements, cleared in the opposite order, and tested at
      the other gate. `loans_guard_transition` refuses a submission for want
      of a document; the guarantor rules are approval-time rules and do not
      stop one. Asserting both here is what keeps the two from being confused
      for each other: the document rule has to hold at submission, because
      documents freeze past draft, and the age rule must NOT, because a date
      of birth can still be recorded on an application awaiting a decision.
    */
    const borrower = await createLoanScenario();
    const loanId = await createDraftLoan(borrower.clientId, {
      withoutSupportingDocuments: true,
    });
    await forgetGuarantorAges(loanId);

    await expect(submitLoan(loanId, borrower)).rejects.toThrow(
      /requires a supporting document and this application has none/,
    );

    await attachSupportingDocument(loanId);

    // Now submittable, with the age still unrecorded — and refused at the
    // decision rather than at the counter.
    await expect(submitLoan(loanId, borrower)).resolves.toBeUndefined();
    expect(await failureCodes(loanId)).toEqual(['guarantor_age_unknown']);

    await recordGuarantorAges(loanId, '1979-11-20');

    expect(await failureCodes(loanId)).toEqual([]);
    await expect(approveLoan(loanId, borrower)).resolves.toBeUndefined();
  });
});

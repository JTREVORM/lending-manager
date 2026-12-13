import { afterAll, afterEach, describe, expect, it } from 'vitest';

import {
  asServiceRole,
  asUserCommitted,
  deleteTestUsers,
  type TestUser,
} from '../helpers/auth-fixtures';
import {
  createDraftLoan,
  createLoanScenario,
  disburseLoan,
} from '../helpers/loan-fixtures';
import { closePool, hasDatabase, query, queryOne, skipReason } from '../helpers/db';

/**
 * The total the business agreed, and the tolerance it is allowed.
 *
 * ## What this is for
 *
 * The engine computes a loan's total repayment from the principal, the rate
 * and the term. The business agrees a round figure with the borrower at the
 * counter. On the four loans carried in from the paper register the two differ
 * by tens of shillings, and the computed figure simply won — so the schedule
 * collected a total the borrower had never agreed to, and the difference sat
 * there as permanent arrears or as a loan that would not clear.
 *
 * `loans.agreed_total_repayment` records what was agreed.
 * `business_settings.agreed_total_tolerance_ugx` is what the business accepts
 * without further authorisation; it defaults to zero, and the intended initial
 * production setting is 100.
 *
 * ## The question these tests exist to answer
 *
 * Not "can a loan carry an agreed total" — that is one column. It is whether
 * the agreed total can be used to charge what the product forbids. The agreed
 * total *becomes* the loan's interest, because the schema requires
 * `total_expected_repayment = principal_amount + total_interest`. So every
 * test below that looks like a rounding test is really a test of the rate
 * ceiling, and the ones at the end are the point of the file: a product that
 * permits no override admits rounding and nothing else, a justified variance
 * cannot exceed the ceiling by a shilling, and nobody but the Owner can
 * authorise one.
 *
 * Figures throughout: a 600,000 principal over three months. At the standard
 * 1500 bp that is 180,000 of interest and a calculated total of 780,000, with
 * 30,000 of it in the final month. At the product's 1800 bp ceiling it is
 * 216,000 and 816,000.
 */
const describeDb = hasDatabase ? describe : describe.skip;

if (!hasDatabase) {
  describe('agreed total suite', () => {
    it.skip(`skipped — ${skipReason}`, () => undefined);
  });
}

const CALCULATED = 780_000;
const FINAL_MONTH_INTEREST = 30_000;
const CEILING_TOTAL = 816_000;

/** The business's tolerance, as the Owner would set it. */
async function setTolerance(shillings: number): Promise<void> {
  await query(
    `update public.business_settings set agreed_total_tolerance_ugx = $1 where id = 1`,
    [shillings],
  );
}

/** What the officer writes on the draft: the figure agreed with the borrower. */
async function setAgreedTotal(loanId: string, total: number | null): Promise<void> {
  await query(`update public.loans set agreed_total_repayment = $2 where id = $1`, [
    loanId,
    total,
  ]);
}

async function submitAs(user: Pick<TestUser, 'authUserId'>, loanId: string) {
  return asUserCommitted(user, [
    {
      sql: `update public.loans set status = 'pending_approval' where id = $1`,
      params: [loanId],
    },
  ]);
}

async function approveAs(user: Pick<TestUser, 'authUserId'>, loanId: string) {
  return asUserCommitted(user, [
    { sql: `select public.approve_loan($1)`, params: [loanId] },
  ]);
}

async function approveVarianceAs(
  user: Pick<TestUser, 'authUserId'>,
  loanId: string,
  justification: string,
) {
  return asUserCommitted(user, [
    {
      sql: `select public.approve_loan_total_variance($1, $2)`,
      params: [loanId, justification],
    },
  ]);
}

interface Totals {
  readonly total: string;
  readonly interest: string;
  readonly periodsTotal: string | null;
  readonly finalInterest: string | null;
}

async function totalsOf(loanId: string): Promise<Totals> {
  return queryOne<Totals>(
    `select l.total_expected_repayment::text as "total",
            l.total_interest::text          as "interest",
            (select pg_catalog.sum(lp.total_obligation)::text
               from public.loan_periods lp where lp.loan_id = l.id) as "periodsTotal",
            (select lp.interest::text from public.loan_periods lp
              where lp.loan_id = l.id order by lp.period_number desc limit 1)
                                            as "finalInterest"
       from public.loans l where l.id = $1`,
    [loanId],
  );
}

/** A draft of the standard shape, priced at the standard rate. */
async function standardDraft(
  scenario: Awaited<ReturnType<typeof createLoanScenario>>,
  options?: { readonly productCode?: string; readonly proposedRateBps?: number },
): Promise<string> {
  const loanId = await createDraftLoan(scenario.clientId, {
    principal: 600_000,
    termMonths: 3,
  });

  if (options?.productCode !== undefined) {
    await query(
      `update public.loans
          set loan_product_id = (select id from public.loan_products
                                  where product_code = $2)
        where id = $1`,
      [loanId, options.productCode],
    );
  }

  if (options?.proposedRateBps !== undefined) {
    await query(`update public.loans set proposed_interest_rate_bps = $2 where id = $1`, [
      loanId,
      options.proposedRateBps,
    ]);
  }

  return loanId;
}

describeDb('a loan with no agreed total', () => {
  afterEach(async () => {
    await setTolerance(0);
  });

  afterAll(async () => {
    await deleteTestUsers();
    await closePool();
  });

  it('is approved against the calculated total, exactly as before', async () => {
    const scenario = await createLoanScenario();
    const loanId = await standardDraft(scenario);

    await submitAs(scenario.secretary, loanId);
    expect((await approveAs(scenario.owner, loanId)).ok).toBe(true);

    const totals = await totalsOf(loanId);

    expect(totals.total).toBe(String(CALCULATED));
    expect(totals.periodsTotal).toBe(String(CALCULATED));
    expect(totals.finalInterest).toBe(String(FINAL_MONTH_INTEREST));
  });

  it('records nothing in the variance register', async () => {
    const scenario = await createLoanScenario();
    const loanId = await standardDraft(scenario);

    await submitAs(scenario.secretary, loanId);
    await approveAs(scenario.owner, loanId);

    const count = await queryOne<{ n: string }>(
      `select pg_catalog.count(*)::text as "n"
         from public.loan_agreed_total_variances where loan_id = $1`,
      [loanId],
    );

    // "Nothing was agreed separately" is not a variance of zero. Writing a row
    // would make the register read as though every loan had been negotiated.
    expect(count.n).toBe('0');
  });
});

describeDb('a loan carrying the total that was agreed', () => {
  afterEach(async () => {
    await setTolerance(0);
  });

  afterAll(async () => {
    await deleteTestUsers();
    await closePool();
  });

  it('is approved against it when the two figures agree to the shilling', async () => {
    const scenario = await createLoanScenario();
    const loanId = await standardDraft(scenario);

    await setAgreedTotal(loanId, CALCULATED);
    await submitAs(scenario.secretary, loanId);

    expect((await approveAs(scenario.owner, loanId)).ok).toBe(true);
    expect((await totalsOf(loanId)).total).toBe(String(CALCULATED));
  });

  it('records the agreement even when there was no difference', async () => {
    const scenario = await createLoanScenario();
    const loanId = await standardDraft(scenario);

    await setAgreedTotal(loanId, CALCULATED);
    await submitAs(scenario.secretary, loanId);
    await approveAs(scenario.owner, loanId);

    const row = await queryOne<{
      calculated: string;
      agreed: string;
      difference: string;
      within: boolean;
      rate: number;
      approvedBy: string | null;
      justification: string | null;
    }>(
      `select calculated_total::text as "calculated",
              agreed_total::text     as "agreed",
              difference::text       as "difference",
              within_tolerance       as "within",
              interest_rate_bps      as "rate",
              approved_by::text      as "approvedBy",
              justification          as "justification"
         from public.loan_agreed_total_variances where loan_id = $1`,
      [loanId],
    );

    // "The two agreed" is a finding an auditor wants recorded, not an absence.
    expect(row.calculated).toBe(String(CALCULATED));
    expect(row.agreed).toBe(String(CALCULATED));
    expect(row.difference).toBe('0');
    expect(row.within).toBe(true);
    expect(row.rate).toBe(1500);
    expect(row.approvedBy).toBeNull();
    expect(row.justification).toBeNull();
  });

  it('puts a difference within the tolerance on the final month', async () => {
    await setTolerance(100);

    const scenario = await createLoanScenario();
    const loanId = await standardDraft(scenario);

    await setAgreedTotal(loanId, CALCULATED + 50);
    await submitAs(scenario.secretary, loanId);

    expect((await approveAs(scenario.owner, loanId)).ok).toBe(true);

    const totals = await totalsOf(loanId);

    // The loan owes what was agreed, the breakdown comes to the same figure,
    // and the rounding sits in the last contractual month — which is where the
    // business puts it, because the final collection is the one that finishes
    // the loan.
    expect(totals.total).toBe(String(CALCULATED + 50));
    expect(totals.interest).toBe(String(CALCULATED + 50 - 600_000));
    expect(totals.periodsTotal).toBe(String(CALCULATED + 50));
    expect(totals.finalInterest).toBe(String(FINAL_MONTH_INTEREST + 50));
  });

  it('accepts a difference the other way, below the calculated total', async () => {
    await setTolerance(100);

    const scenario = await createLoanScenario();
    const loanId = await standardDraft(scenario);

    await setAgreedTotal(loanId, CALCULATED - 80);
    await submitAs(scenario.secretary, loanId);

    expect((await approveAs(scenario.owner, loanId)).ok).toBe(true);

    const totals = await totalsOf(loanId);

    expect(totals.total).toBe(String(CALCULATED - 80));
    expect(totals.finalInterest).toBe(String(FINAL_MONTH_INTEREST - 80));
  });

  it('records the four figures in the audit history', async () => {
    await setTolerance(100);

    const scenario = await createLoanScenario();
    const loanId = await standardDraft(scenario);

    await setAgreedTotal(loanId, CALCULATED + 60);
    await submitAs(scenario.secretary, loanId);
    await approveAs(scenario.owner, loanId);

    const entry = await queryOne<{ values: Record<string, unknown> }>(
      `select new_values as "values" from public.audit_log
        where entity_type = 'loan' and entity_id = $1
          and action = 'loan.agreed_total_applied'`,
      [loanId],
    );

    expect(entry.values.calculated_total).toBe(CALCULATED);
    expect(entry.values.agreed_total).toBe(CALCULATED + 60);
    expect(entry.values.difference).toBe(60);
    expect(entry.values.interest_rate_bps).toBe(1500);
    expect(entry.values.within_tolerance).toBe(true);
  });

  it('collects exactly the agreed total once the loan is disbursed', async () => {
    await setTolerance(100);

    const scenario = await createLoanScenario();
    const loanId = await standardDraft(scenario);

    await setAgreedTotal(loanId, CALCULATED + 50);
    await disburseLoan(loanId, scenario);

    const scheduled = await queryOne<{ total: string; count: string }>(
      `select pg_catalog.sum(expected_amount)::text as "total",
              pg_catalog.count(*)::text            as "count"
         from public.loan_installments where loan_id = $1`,
      [loanId],
    );

    // The whole point of the change, and the thing that would have broken if
    // the breakdown and the loan's own total had been allowed to disagree:
    // `generate_loan_schedule` reconciles the schedule against
    // `total_expected_repayment` to the shilling and refuses to disburse if it
    // does not match.
    expect(scheduled.total).toBe(String(CALCULATED + 50));
    expect(Number(scheduled.count)).toBeGreaterThan(0);
  });

  it('refuses a total below the principal, which would be a gift', async () => {
    const scenario = await createLoanScenario();
    const loanId = await standardDraft(scenario);

    await expect(setAgreedTotal(loanId, 599_999)).rejects.toThrow(
      /loans_agreed_total_not_below_principal/,
    );
  });

  it('freezes the agreed total when the application is submitted', async () => {
    await setTolerance(100);

    const scenario = await createLoanScenario();
    const loanId = await standardDraft(scenario);

    await setAgreedTotal(loanId, CALCULATED + 50);
    await submitAs(scenario.secretary, loanId);

    // It is one of the figures the approver is deciding on, so it freezes with
    // the principal, the term and the proposed rate.
    await expect(setAgreedTotal(loanId, CALCULATED + 90)).rejects.toThrow(
      /agreed terms of a loan cannot be changed after it leaves draft/,
    );
  });
});

describeDb('a difference larger than the business accepts', () => {
  afterEach(async () => {
    await setTolerance(0);
  });

  afterAll(async () => {
    await deleteTestUsers();
    await closePool();
  });

  it('is refused, naming both figures and the tolerance', async () => {
    await setTolerance(100);

    const scenario = await createLoanScenario();
    const loanId = await standardDraft(scenario);

    await setAgreedTotal(loanId, CALCULATED + 500);
    await submitAs(scenario.secretary, loanId);

    const attempt = await approveAs(scenario.owner, loanId);

    expect(attempt.ok).toBe(false);
    expect(attempt.message).toMatch(/780,?500|780500/);
    expect(attempt.message).toMatch(/more than the 100 the business accepts/);

    // Refused, not quietly rounded: the application is still awaiting a
    // decision and the figures are untouched.
    expect(
      (
        await queryOne<{ status: string }>(
          `select status from public.loans where id = $1`,
          [loanId],
        )
      ).status,
    ).toBe('pending_approval');
  });

  it('is refused on a zero tolerance, which is the default', async () => {
    const scenario = await createLoanScenario();
    const loanId = await standardDraft(scenario);

    await setAgreedTotal(loanId, CALCULATED + 1);
    await submitAs(scenario.secretary, loanId);

    const attempt = await approveAs(scenario.owner, loanId);

    expect(attempt.ok).toBe(false);
    expect(attempt.message).toMatch(/more than the 0 the business accepts/);
  });

  it('is approved once the Owner accepts it and says why', async () => {
    await setTolerance(100);

    const scenario = await createLoanScenario();
    const loanId = await standardDraft(scenario);

    await setAgreedTotal(loanId, CALCULATED + 500);

    const approval = await approveVarianceAs(
      scenario.owner,
      loanId,
      'Agreed at the counter on a round 780,500 and written on the agreement.',
    );

    expect(approval.ok).toBe(true);

    await submitAs(scenario.secretary, loanId);
    expect((await approveAs(scenario.owner, loanId)).ok).toBe(true);

    const totals = await totalsOf(loanId);

    expect(totals.total).toBe(String(CALCULATED + 500));
    expect(totals.periodsTotal).toBe(String(CALCULATED + 500));
  });

  it('keeps who approved it, when and why, beside the figures', async () => {
    await setTolerance(100);

    const scenario = await createLoanScenario();
    const loanId = await standardDraft(scenario);

    await setAgreedTotal(loanId, CALCULATED + 500);
    await approveVarianceAs(
      scenario.owner,
      loanId,
      'Round figure agreed at the counter.',
    );
    await submitAs(scenario.secretary, loanId);
    await approveAs(scenario.owner, loanId);

    const row = await queryOne<{
      calculated: string;
      agreed: string;
      difference: string;
      within: boolean;
      rate: number;
      tolerance: string;
      approvedBy: string | null;
      justification: string | null;
    }>(
      `select calculated_total::text as "calculated",
              agreed_total::text     as "agreed",
              difference::text       as "difference",
              within_tolerance       as "within",
              interest_rate_bps      as "rate",
              tolerance_applied::text as "tolerance",
              approved_by::text      as "approvedBy",
              justification          as "justification"
         from public.loan_agreed_total_variances where loan_id = $1`,
      [loanId],
    );

    expect(row.calculated).toBe(String(CALCULATED));
    expect(row.agreed).toBe(String(CALCULATED + 500));
    expect(row.difference).toBe('500');
    expect(row.within).toBe(false);
    expect(row.rate).toBe(1500);
    expect(row.tolerance).toBe('100');
    expect(row.approvedBy).not.toBeNull();
    expect(row.justification).toBe('Round figure agreed at the counter.');
  });

  it('refuses a Manager the approval, which is the Owner’s alone', async () => {
    await setTolerance(100);

    const scenario = await createLoanScenario();
    const loanId = await standardDraft(scenario);

    await setAgreedTotal(loanId, CALCULATED + 500);

    const attempt = await approveVarianceAs(
      scenario.manager,
      loanId,
      'I think this is fine.',
    );

    // A Manager may approve a loan. Accepting a total other than the one the
    // business's own engine computed is a decision about the price, and the
    // price is the Owner's.
    expect(attempt.ok).toBe(false);
    expect(attempt.message).toMatch(/loans:approve_total_variance/);
  });

  it('refuses an approval with no reason given', async () => {
    await setTolerance(100);

    const scenario = await createLoanScenario();
    const loanId = await standardDraft(scenario);

    await setAgreedTotal(loanId, CALCULATED + 500);

    expect((await approveVarianceAs(scenario.owner, loanId, '   ')).ok).toBe(false);
  });

  it('refuses an approval of a difference that is within the tolerance', async () => {
    await setTolerance(100);

    const scenario = await createLoanScenario();
    const loanId = await standardDraft(scenario);

    await setAgreedTotal(loanId, CALCULATED + 50);

    const attempt = await approveVarianceAs(scenario.owner, loanId, 'Belt and braces.');

    // Nothing to approve is not an approval. Recorded, it would make the
    // register read as though every rounding difference had been escalated.
    expect(attempt.ok).toBe(false);
    expect(attempt.message).toMatch(/nothing to approve/);
  });

  it('refuses the approval columns to anybody writing the loan directly', async () => {
    await setTolerance(100);

    const scenario = await createLoanScenario();
    const loanId = await standardDraft(scenario);

    await setAgreedTotal(loanId, CALCULATED + 500);

    const direct = await asServiceRole(
      `update public.loans
          set agreed_total_variance_approved_by = (select id from public.profiles limit 1),
              agreed_total_variance_approved_at = pg_catalog.now(),
              agreed_total_variance_justification = 'Signed off.',
              agreed_total_variance_agreed = $2,
              agreed_total_variance_calculated = $3
        where id = $1`,
      [loanId, CALCULATED + 500, CALCULATED],
    );

    // The Phase 2 lesson again: the rule sits before the trusted-path
    // exemption, so the key that bypasses Row Level Security does not write an
    // approval either. An approval anybody editing the loan could write is not
    // an approval of anything.
    expect(direct.ok).toBe(false);
    expect(direct.message).toMatch(/recorded by approve_loan_total_variance/);
  });

  it('refuses the table owner too, which is how a migration would do it', async () => {
    await setTolerance(100);

    const scenario = await createLoanScenario();
    const loanId = await standardDraft(scenario);

    await setAgreedTotal(loanId, CALCULATED + 500);

    await expect(
      query(
        `update public.loans set agreed_total_variance_justification = 'Signed off.'
          where id = $1`,
        [loanId],
      ),
    ).rejects.toThrow(/recorded by approve_loan_total_variance/);
  });

  it('is stale once the agreed total moves, and says so', async () => {
    await setTolerance(100);

    const scenario = await createLoanScenario();
    const loanId = await standardDraft(scenario);

    await setAgreedTotal(loanId, CALCULATED + 500);
    await approveVarianceAs(scenario.owner, loanId, 'Agreed at 780,500.');

    // Still a draft, so the officer can change what they wrote — and then the
    // Owner's approval is an approval of a different difference.
    await setAgreedTotal(loanId, CALCULATED + 900);
    await submitAs(scenario.secretary, loanId);

    const attempt = await approveAs(scenario.owner, loanId);

    expect(attempt.ok).toBe(false);
    expect(attempt.message).toMatch(/figures changed after the approval/);
  });

  it('is discarded when the application goes back to draft', async () => {
    await setTolerance(100);

    const scenario = await createLoanScenario();
    const loanId = await standardDraft(scenario);

    await setAgreedTotal(loanId, CALCULATED + 500);
    await approveVarianceAs(scenario.owner, loanId, 'Agreed at 780,500.');
    await submitAs(scenario.secretary, loanId);

    await asUserCommitted(scenario.owner, [
      {
        sql: `update public.loans set status = 'draft', review_note = 'Check the total.'
               where id = $1`,
        params: [loanId],
      },
    ]);

    const loan = await queryOne<{ by: string | null; why: string | null }>(
      `select agreed_total_variance_approved_by::text as "by",
              agreed_total_variance_justification     as "why"
         from public.loans where id = $1`,
      [loanId],
    );

    // Returned to draft the figures can be edited again, so an approval left
    // standing would authorise whatever the loan said next.
    expect(loan.by).toBeNull();
    expect(loan.why).toBeNull();
  });

  it('refuses a difference deeper than the final month can carry', async () => {
    await setTolerance(100);

    const scenario = await createLoanScenario();
    const loanId = await standardDraft(scenario);

    await setAgreedTotal(loanId, CALCULATED - FINAL_MONTH_INTEREST - 1);
    await approveVarianceAs(scenario.owner, loanId, 'Borrower paid most of it up front.');
    await submitAs(scenario.secretary, loanId);

    const attempt = await approveAs(scenario.owner, loanId);

    // The rounding goes on the last contractual month, and a month cannot
    // carry negative interest. A difference this large is not rounding: the
    // terms themselves are wrong.
    expect(attempt.ok).toBe(false);
    expect(attempt.message).toMatch(/more interest than the final month/);
  });
});

describeDb('the rate ceiling, which the agreed total may not reach around', () => {
  afterEach(async () => {
    await setTolerance(0);
  });

  afterAll(async () => {
    await deleteTestUsers();
    await closePool();
  });

  it('refuses an approved difference above what the product permits', async () => {
    await setTolerance(100);

    const scenario = await createLoanScenario();
    const loanId = await standardDraft(scenario);

    // Individual Loans price between 1200 and 1800 bp. At 1800 the interest is
    // 216,000, so this agreed total asks for a shilling more than the product's
    // own ceiling — by way of a total rather than a rate.
    await setAgreedTotal(loanId, CEILING_TOTAL + 1);
    await approveVarianceAs(scenario.owner, loanId, 'Owner says the borrower agreed.');
    await submitAs(scenario.secretary, loanId);

    const attempt = await approveAs(scenario.owner, loanId);

    expect(attempt.ok).toBe(false);
    expect(attempt.message).toMatch(/cannot exceed the product's rate ceiling/);
  });

  it('accepts a difference that stays inside the product’s band', async () => {
    await setTolerance(100);

    const scenario = await createLoanScenario();
    const loanId = await standardDraft(scenario);

    // 790,000 is 190,000 of interest on 600,000, which is inside the 1200-1800
    // band the product permits. Nothing is being reached around: the Owner
    // could have priced the loan there, and the audit records the rate it was
    // priced at beside the total that was agreed.
    await setAgreedTotal(loanId, 790_000);
    await approveVarianceAs(scenario.owner, loanId, 'Round 790,000 agreed.');
    await submitAs(scenario.secretary, loanId);

    expect((await approveAs(scenario.owner, loanId)).ok).toBe(true);
    expect((await totalsOf(loanId)).total).toBe('790000');
  });

  it('admits rounding and nothing else on a product that permits no override', async () => {
    await setTolerance(100);

    const scenario = await createLoanScenario();
    const loanId = await standardDraft(scenario, { productCode: 'IL-LEGACY' });

    // Individual Loan (migrated) is priced at a fixed 1500 bp and allows no
    // override, so the ceiling is the standard rate itself and the calculated
    // total *is* the most the product can charge. Rounding within the
    // tolerance is still accepted.
    await setAgreedTotal(loanId, CALCULATED + 50);
    await submitAs(scenario.secretary, loanId);

    expect((await approveAs(scenario.owner, loanId)).ok).toBe(true);
    expect((await totalsOf(loanId)).total).toBe(String(CALCULATED + 50));
  });

  it('refuses a justified difference on a product that permits no override', async () => {
    await setTolerance(100);

    const scenario = await createLoanScenario();
    const loanId = await standardDraft(scenario, { productCode: 'IL-LEGACY' });

    await setAgreedTotal(loanId, CALCULATED + 5_000);
    await approveVarianceAs(scenario.owner, loanId, 'Owner approved 785,000.');
    await submitAs(scenario.secretary, loanId);

    const attempt = await approveAs(scenario.owner, loanId);

    // This is the control the whole feature turns on. A product whose rate
    // cannot be overridden cannot have its price raised by agreeing a larger
    // total instead, whoever approves it.
    expect(attempt.ok).toBe(false);
    expect(attempt.message).toMatch(/permits at most/);
  });

  it('lets the tolerance exceed the ceiling by no more than itself', async () => {
    await setTolerance(100);

    const scenario = await createLoanScenario();
    const loanId = await standardDraft(scenario, { proposedRateBps: 1800 });

    // Priced at the ceiling already. A 50-shilling rounding is still accepted,
    // because a tolerance that could not round a loan priced at the top of the
    // band would not be a tolerance.
    await setAgreedTotal(loanId, CEILING_TOTAL + 50);
    await submitAs(scenario.secretary, loanId);

    expect((await approveAs(scenario.owner, loanId)).ok).toBe(true);
    expect((await totalsOf(loanId)).total).toBe(String(CEILING_TOTAL + 50));
  });

  it('refuses more than the tolerance above the ceiling, even approved', async () => {
    await setTolerance(100);

    const scenario = await createLoanScenario();
    const loanId = await standardDraft(scenario, { proposedRateBps: 1800 });

    await setAgreedTotal(loanId, CEILING_TOTAL + 200);
    await approveVarianceAs(scenario.owner, loanId, 'Owner approved the round figure.');
    await submitAs(scenario.secretary, loanId);

    const attempt = await approveAs(scenario.owner, loanId);

    expect(attempt.ok).toBe(false);
    expect(attempt.message).toMatch(/rate ceiling/);
  });

  it('leaves the stored rate as the validated one', async () => {
    await setTolerance(100);

    const scenario = await createLoanScenario();
    const loanId = await standardDraft(scenario);

    await setAgreedTotal(loanId, 790_000);
    await approveVarianceAs(scenario.owner, loanId, 'Round 790,000 agreed.');
    await submitAs(scenario.secretary, loanId);
    await approveAs(scenario.owner, loanId);

    const loan = await queryOne<{ rate: number }>(
      `select interest_rate_bps as "rate" from public.loans where id = $1`,
      [loanId],
    );

    // The agreed total does not become a rate. The loan is still priced at the
    // rate that was validated against the product, every rate rule still
    // applied to it, and the difference is recorded as a difference — which is
    // what an auditor needs to see rather than a rate nobody authorised.
    expect(loan.rate).toBe(1500);
  });
});

describeDb('the tolerance setting itself', () => {
  afterEach(async () => {
    await setTolerance(0);
  });

  afterAll(async () => {
    await closePool();
  });

  it('defaults to zero, so nothing changes until the Owner sets it', async () => {
    const row = await queryOne<{ tolerance: string }>(
      `select agreed_total_tolerance_ugx::text as "tolerance"
         from public.business_settings where id = 1`,
      [],
    );

    expect(row.tolerance).toBe('0');
  });

  it('accepts the intended production setting of 100', async () => {
    await setTolerance(100);

    expect(
      (
        await queryOne<{ tolerance: string }>(
          `select agreed_total_tolerance_ugx::text as "tolerance"
             from public.business_settings where id = 1`,
          [],
        )
      ).tolerance,
    ).toBe('100');
  });

  it('refuses a negative tolerance', async () => {
    await expect(setTolerance(-1)).rejects.toThrow(
      /business_settings_agreed_total_tolerance_bounded/,
    );
  });

  it('caps itself, so it cannot be widened into a loophole', async () => {
    // 10,000 is the cap. A tolerance larger than that would start to swallow
    // differences that are not rounding at all, and raising it takes a
    // migration — which is a reviewed code change rather than a settings edit.
    await expect(setTolerance(10_001)).rejects.toThrow(
      /business_settings_agreed_total_tolerance_bounded/,
    );
  });
});

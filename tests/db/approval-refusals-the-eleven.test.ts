import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { deleteTestUsers, type TestUser } from '../helpers/auth-fixtures';
import { closePool, hasDatabase, query, queryOne, skipReason } from '../helpers/db';
import {
  createDraftLoan,
  createLoanScenario,
  createMemberLoanDraft,
} from '../helpers/loan-fixtures';
import {
  closeMemberLoanProduct,
  depositOn,
  enrolMember,
  forcePolicyStatus,
  openMemberLoanProduct,
  publishTestPolicy,
  resetMonthlyCadence,
} from '../helpers/membership';
import { resolveLoanApprovalFailure, type LoanApprovalFailure } from '@/lib/domain/loan';

/**
 * The eleven refusals, from the database to the screen.
 *
 * ## What this is for
 *
 * `validate_loan_for_approval` can return twenty-eight failure codes. Until
 * H2.1 the interface named seventeen of them, and `loanApprovalFailures`
 * discarded the rest — so eleven real refusals reached the approval screen as
 * nothing at all. All eleven are now named, and two kinds of test hold that
 * in place:
 *
 *   - `supporting-documents.test.ts` scrapes the validator's body and proves
 *     the two vocabularies agree, in both directions, for all twenty-eight;
 *   - `loan-blockers.test.ts` proves what each code says, from every detail
 *     shape the database can send.
 *
 * Neither proves the join: that the detail the database *actually* sends is
 * the shape the wording was written for. A code can be named, worded and
 * still read as nonsense if the sentence expects a number and the function
 * sends a status, or expects a month count and gets a membership number.
 *
 * This file provokes the refusals through real scenarios, reads the real
 * `(code, detail)` pair back, and renders the officer's sentence from it.
 *
 * ## Why these four, in particular
 *
 * Seven of the eleven already fire in a database test: `guarantor_concentration`
 * in `guarantor-concentration.test.ts`, and `member_policy_not_open`,
 * `member_amount_above_ceiling`, `member_not_qualified`, `member_not_active`,
 * `member_product_not_member` and `member_cadence_not_permitted` in
 * `member-loan-approval.test.ts`. Four had no database coverage at all —
 * nothing anywhere had ever seen them fire — and the audit of their wording
 * was therefore an audit of a reading of the source. They are the four here,
 * each with the sentence it produces.
 */
const describeDb = hasDatabase ? describe : describe.skip;

if (!hasDatabase) {
  describe('the eleven refusals', () => {
    it.skip(`skipped — ${skipReason}`, () => undefined);
  });
}

interface Refusal {
  readonly failure_code: string;
  readonly detail: string | null;
}

/** Every refusal the validator raises for a loan, as the screen receives it. */
async function refusals(loanId: string): Promise<readonly Refusal[]> {
  return query<Refusal>(
    `select failure_code, detail from public.validate_loan_for_approval($1)`,
    [loanId],
  );
}

/** One refusal by code, or `undefined` if the rule did not fire. */
async function refusal(loanId: string, code: string): Promise<Refusal | undefined> {
  return (await refusals(loanId)).find((row) => row.failure_code === code);
}

/** The sentence and the remedy a loan officer would be shown for it. */
function asShown(row: Refusal) {
  return resolveLoanApprovalFailure(row.failure_code as LoanApprovalFailure, row.detail);
}

let witnessProfileId: string;

/** A member with six qualifying months, governed by the policy published here. */
async function qualifiedMember(options?: { readonly deposit?: number }): Promise<{
  readonly clientId: string;
  readonly membershipId: string;
  readonly membershipNumber: string;
  readonly savingsAccountId: string | null;
  readonly actors: { secretary: TestUser; manager: TestUser; owner: TestUser };
}> {
  const scenario = await createLoanScenario();
  const { membershipId, savingsAccountId } = await enrolMember(
    scenario.clientId,
    witnessProfileId,
  );

  const today = await queryOne<{ d: string }>(`select public.business_date()::text as d`);

  if (savingsAccountId !== null) {
    for (const monthsBack of [6, 5, 4, 3, 2, 1]) {
      const on = await queryOne<{ d: string }>(
        `select ($1::date - ($2::int || ' months')::interval)::date::text as d`,
        [today.d, monthsBack],
      );
      await depositOn(savingsAccountId, options?.deposit ?? 200_000, { on: on.d });
    }
  }

  const membership = await queryOne<{ membership_number: string }>(
    `select membership_number from public.memberships where id = $1`,
    [membershipId],
  );

  return {
    clientId: scenario.clientId,
    membershipId,
    membershipNumber: membership.membership_number,
    savingsAccountId,
    actors: {
      secretary: scenario.secretary,
      manager: scenario.manager,
      owner: scenario.owner,
    },
  };
}

describeDb('the eleven refusals, from the database to the screen', () => {
  beforeAll(async () => {
    const witness = await queryOne<{ id: string }>(
      `insert into public.profiles (full_name, phone, status)
       values ('Refusal Witness', '+256700033101', 'active')
       returning id`,
    );
    witnessProfileId = witness.id;
  });

  afterAll(async () => {
    await deleteTestUsers();
    await closePool();
  });

  // =========================================================================
  describe('a cadence whose month nobody has decided', () => {
    /*
      `cadence_anchor_undecided` is not a member rule and does not need a
      member: it fires for any loan on a `calendar_month` cadence whose
      `month_anchor` is NULL.

      Reaching it takes one ordinary act of configuration. The seeded
      `monthly` row is inactive *and* undecided, so today the validator
      refuses a monthly loan with `frequency_not_permitted` and this rule is
      unreachable. An administrator who opens the cadence before settling what
      it means in a month with no 31st reaches it immediately — which is the
      case the rule was written for, and the reason it is checked at approval
      rather than left to `generate_loan_schedule` at the disbursement
      counter with the borrower standing there.
    */
    afterAll(async () => {
      await resetMonthlyCadence();
    });

    it('refuses the approval, and says why in terms of collections', async () => {
      await query(
        `update public.repayment_frequencies
            set is_active = true
          where key = 'monthly' and month_anchor is null`,
      );

      const scenario = await createLoanScenario();
      const loanId = await createDraftLoan(scenario.clientId, {
        principal: 400_000,
        termMonths: 1,
        frequency: 'monthly',
      });

      const row = await refusal(loanId, 'cadence_anchor_undecided');

      expect(row).toBeDefined();
      // The detail is the cadence key, which the wording turns into a word.
      expect(row?.detail).toBe('monthly');

      const shown = asShown(row!);
      expect(shown.explanation).toBe(
        'Collections on a monthly schedule have no agreed day of the month, so no repayment dates can be worked out.',
      );
      // The officer is sent to the application's own terms rather than to
      // Settings, and that is deliberate: choosing one of the day-counted
      // cadences is their own work and gets the borrower their loan today,
      // while deciding what a monthly collection means in a month with no
      // 31st is an Owner's decision that holds up every monthly loan. The
      // remedy names both, in that order.
      expect(shown.target).toBe('application_terms');
      expect(shown.selfService).toBe(true);
      expect(shown.remedy).toMatch(/Membership settings, under Member lending/);
    });

    it('is not raised once the day of the month is settled', async () => {
      // The other half: the rule must not refuse what the business has
      // decided, or it is a different wrong answer.
      await query(
        `update public.repayment_frequencies
            set is_active = true, month_anchor = 'clamp_to_month_end'
          where key = 'monthly'`,
      );

      const scenario = await createLoanScenario();
      const loanId = await createDraftLoan(scenario.clientId, {
        principal: 400_000,
        termMonths: 1,
        frequency: 'monthly',
      });

      expect(await refusal(loanId, 'cadence_anchor_undecided')).toBeUndefined();
      expect(await refusal(loanId, 'frequency_not_permitted')).toBeUndefined();
    });
  });

  // =========================================================================
  describe('the member rules nothing had ever seen fire', () => {
    let policyId: string;

    beforeAll(async () => {
      // Every lending decision made, so that `member_policy_not_open` does
      // not fire first and hide the three rules below it.
      policyId = await publishTestPolicy({
        version: '321.1',
        effectiveDaysAgo: 530,
        qualifyingMonthsConsecutive: false,
        withdrawalRule: 'allowed',
        interestBasis: 'per_month',
        interestMethod: 'reducing_balance_monthly',
        savingsToLoanMultiplierBps: 20_000,
      });
      await openMemberLoanProduct();
    });

    afterAll(async () => {
      await closeMemberLoanProduct();
      await forcePolicyStatus(policyId, 'superseded');
    });

    it('names the membership when there is no savings account behind it', async () => {
      /*
        How contrived this has to be is itself the finding, and it is the same
        finding as the document rule's: `enrol_member` always opens the
        account, `savings_accounts_no_delete` refuses to let one go, the
        provenance guard refuses to move one to another membership, and
        `savings_transactions` is append-only, so an account that has ever
        been used cannot be unpicked at all. A membership with no savings
        account is therefore not something the counter can produce — it is a
        repair script, a bad migration, or a restore that dropped a table's
        rows.

        The rule exists for exactly that, and it is worth having: with no
        account there is no qualifying history and nothing securing the loan,
        so an approval must not pass merely because the checks below it had
        nothing to read.

        Enrolled with no opening deposit, so the account being removed has no
        transactions and the append-only rule is not touched.
      */
      const scenario = await createLoanScenario();
      const { membershipId, savingsAccountId } = await enrolMember(
        scenario.clientId,
        witnessProfileId,
      );
      const membership = await queryOne<{ membership_number: string }>(
        `select membership_number from public.memberships where id = $1`,
        [membershipId],
      );
      expect(savingsAccountId).not.toBeNull();

      await query(
        `alter table public.savings_accounts disable trigger savings_accounts_no_delete`,
      );
      try {
        await query(`delete from public.savings_accounts where id = $1`, [
          savingsAccountId,
        ]);
      } finally {
        await query(
          `alter table public.savings_accounts enable trigger savings_accounts_no_delete`,
        );
      }

      const loanId = await createMemberLoanDraft(scenario.clientId, {
        principal: 400_000,
        termMonths: 2,
      });

      const row = await refusal(loanId, 'member_savings_missing');

      expect(row).toBeDefined();
      // The detail is the membership number, not a count and not a status.
      expect(row?.detail).toBe(membership.membership_number);

      const shown = asShown(row!);
      expect(shown.explanation).toBe(
        `Membership ${membership.membership_number} has no savings account, and a member loan is lent against savings.`,
      );
      expect(shown.target).toBe('borrower_membership');
      expect(shown.selfService).toBe(false);
    });

    it('says dormant when the account is dormant, because no status is called suspended', async () => {
      /*
        The code is `member_savings_suspended` and there is no such status: an
        account is `active`, `dormant` or `closed`. The detail carries the real
        one, so the sentence can say it. Repeating the code's own word would
        send somebody looking for a restriction nobody applied.

        Whether a dormant account should block a member loan at all is a
        business question, and it is not answered here. The rule is the
        business's; this test is about what the officer is told when it fires.
      */
      const member = await qualifiedMember();
      await query(
        `update public.savings_accounts
            set status = 'dormant', status_reason = 'No activity for twelve months'
          where id = $1`,
        [member.savingsAccountId],
      );

      const loanId = await createMemberLoanDraft(member.clientId, {
        principal: 400_000,
        termMonths: 2,
      });

      const row = await refusal(loanId, 'member_savings_suspended');

      expect(row).toBeDefined();
      expect(row?.detail).toBe('dormant');

      const shown = asShown(row!);
      expect(shown.explanation).toMatch(/savings account is dormant/);
      expect(shown.explanation).not.toMatch(/suspended/);
      expect(shown.target).toBe('borrower_membership');
    });

    it('says closed when the account is closed', async () => {
      const member = await qualifiedMember();
      const today = await queryOne<{ d: string }>(
        `select public.business_date()::text as d`,
      );
      await query(
        `update public.savings_accounts
            set status = 'closed', status_reason = 'Closed at the member''s request',
                closed_on = $2::date
          where id = $1`,
        [member.savingsAccountId, today.d],
      );

      const loanId = await createMemberLoanDraft(member.clientId, {
        principal: 400_000,
        termMonths: 2,
      });

      const row = await refusal(loanId, 'member_savings_suspended');

      expect(row).toBeDefined();
      expect(row?.detail).toBe('closed');
      expect(asShown(row!).explanation).toBe(
        'This member’s savings account is closed, and a member loan is lent against savings.',
      );
    });

    it('refuses a term longer than the member’s own policy allows, and says what it allows', async () => {
      /*
        Six months on a policy whose `member_loan_max_term_months` is five.
        The business ceiling is three and a member product is deliberately
        exempt from it, so this is the only rule standing between a member and
        a term their documents do not permit — and before H2.1 it was the one
        rule that could refuse an approval while the screen showed every check
        satisfied.

        Weekly, so that `cadence_anchor_undecided` does not fire first: the
        term check runs before the member cadence check, which is why the
        cadence being wrong for six months does not hide this.
      */
      const member = await qualifiedMember();
      const loanId = await createMemberLoanDraft(member.clientId, {
        principal: 400_000,
        termMonths: 6,
        frequency: 'weekly',
      });

      const row = await refusal(loanId, 'member_term_above_maximum');

      expect(row).toBeDefined();
      expect(row?.detail).toBe('5');

      const shown = asShown(row!);
      expect(shown.explanation).toBe(
        'This loan runs longer than the member’s terms allow, which is 5 months.',
      );
      expect(shown.target).toBe('application_terms');
      // A term is the counter's own work, so this one is theirs to fix.
      expect(shown.selfService).toBe(true);
    });

    it('permits the longest term the policy does allow', async () => {
      // Five months is the ceiling, so five months must not be refused by the
      // rule that refuses six.
      const member = await qualifiedMember();
      const loanId = await createMemberLoanDraft(member.clientId, {
        principal: 400_000,
        termMonths: 5,
        frequency: 'weekly',
      });

      expect(await refusal(loanId, 'member_term_above_maximum')).toBeUndefined();
    });
  });
});

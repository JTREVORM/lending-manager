import { describe, expect, it } from 'vitest';

import {
  LOAN_APPROVAL_FAILURES,
  LOAN_BLOCKER_TARGETS,
  LOAN_READINESS_ITEMS,
  describeLoanApprovalFailure,
  loanApprovalReadiness,
  partitionLoanBlockers,
  resolveLoanApprovalFailure,
  type LoanApprovalFailure,
} from '@/lib/domain/loan';

/**
 * Polytos Phase 4, the client's §5: *"Every missing requirement or blocker must
 * explain what is missing and provide an appropriate action or link to resolve
 * it."*
 *
 * The defect this guards against is not a wrong sentence. It is a screen that
 * states a rule and stops — which is what `/loans/{id}/application` did for
 * every one of these thirty-one codes, and what a reviewer reading the code could
 * not see, because listing a failure *looks* like handling it.
 *
 * So these tests assert the property rather than the prose: every code the
 * database can return has a remedy, the remedy says something, and the target
 * is one the screen knows how to route to. The exact wording is deliberately
 * not asserted — it is meant to be rewritten by whoever next reads it at a
 * counter.
 */
describe('every approval blocker carries a remedy', () => {
  it('resolves all thirty-one failure codes', () => {
    // Belt and braces with the compiler: `resolveLoanApprovalFailure` is a
    // total switch, so a new code fails to compile. This catches the other
    // direction — a code deleted from the list but still returned by the
    // database, which would compile and silently stop being explained.
    expect(LOAN_APPROVAL_FAILURES).toHaveLength(31);

    for (const code of LOAN_APPROVAL_FAILURES) {
      const resolution = resolveLoanApprovalFailure(code, null);

      expect(resolution.code).toBe(code);
      expect(resolution.explanation.trim()).not.toBe('');
      expect(resolution.remedy.trim()).not.toBe('');
      expect(LOAN_BLOCKER_TARGETS).toContain(resolution.target);
    }
  });

  it('says what to do, not only what is wrong', () => {
    // A remedy that merely restates the explanation is the defect wearing a
    // different hat. Every one of them has to differ from it.
    for (const code of LOAN_APPROVAL_FAILURES) {
      const resolution = resolveLoanApprovalFailure(code, null);
      expect(resolution.remedy).not.toBe(resolution.explanation);
    }
  });

  it('carries the figure the rule was checked against into the explanation', () => {
    // `detail` is what lets a blocker say "raise it to 100,000" instead of
    // "it is too small". Four codes carry an amount; this is the one the
    // demonstration actually hit.
    const resolution = resolveLoanApprovalFailure('below_minimum', '100000');
    expect(resolution.explanation).toContain('100,000');
    expect(resolution.target).toBe('application_terms');
    expect(resolution.selfService).toBe(true);
  });

  it('sends each blocker to the place its answer lives', () => {
    const expected: Readonly<Record<LoanApprovalFailure, string>> = {
      loan_not_found: 'none',
      client_not_found: 'none',
      settings_unavailable: 'lending_settings',
      client_not_active: 'borrower_record',
      active_loan_exists: 'borrower_record',
      below_minimum: 'application_terms',
      above_maximum: 'application_terms',
      term_not_permitted: 'application_terms',
      term_requires_higher_amount: 'application_terms',
      frequency_not_permitted: 'application_terms',
      insufficient_guarantors: 'application_guarantors',
      guarantor_incomplete: 'application_guarantors',
      guarantor_consent_missing: 'application_guarantors',
      guarantor_ineligible: 'application_guarantors',
      guarantor_age_unknown: 'application_guarantors',
      guarantor_underage: 'application_guarantors',
      salary_details_missing: 'application_questions',
      business_details_missing: 'application_questions',
      supporting_documents_missing: 'application_documents',
      // The eleven. The three that are fixed by editing the loan go to the
      // terms; the six that are somebody else's work go to the membership
      // record; the guarantor ceiling goes where the other guarantor rules go.
      guarantor_concentration: 'application_guarantors',
      cadence_anchor_undecided: 'application_terms',
      member_product_not_member: 'application_terms',
      member_not_active: 'borrower_membership',
      member_policy_not_open: 'lending_settings',
      member_savings_missing: 'borrower_membership',
      member_savings_suspended: 'borrower_membership',
      member_not_qualified: 'borrower_membership',
      member_amount_above_ceiling: 'application_terms',
      member_term_above_maximum: 'application_terms',
      member_cadence_not_permitted: 'application_terms',
      // Not the database's, and nowhere to send anybody: a refusal this build
      // cannot name is not about any one part of the application.
      unrecognised_refusal: 'none',
    };

    for (const code of LOAN_APPROVAL_FAILURES) {
      expect(resolveLoanApprovalFailure(code, null).target).toBe(expected[code]);
    }
  });
});

describe('what the person at the screen can fix themselves', () => {
  it('refers the borrower-status blockers to somebody else', () => {
    // The whole point of the split. A Secretary offered a button for a
    // blacklisting is offered a refusal; the remedy has to name the decision
    // instead. These three are the ones no amount of editing this application
    // will clear.
    for (const code of ['client_not_active', 'active_loan_exists'] as const) {
      expect(resolveLoanApprovalFailure(code, null).selfService).toBe(false);
    }
    expect(resolveLoanApprovalFailure('settings_unavailable', null).selfService).toBe(
      false,
    );
  });

  it('treats everything on the application itself as the counter’s own work', () => {
    for (const code of [
      'below_minimum',
      'above_maximum',
      'term_not_permitted',
      'term_requires_higher_amount',
      'frequency_not_permitted',
      'insufficient_guarantors',
      'guarantor_incomplete',
      'guarantor_consent_missing',
      'guarantor_ineligible',
      'salary_details_missing',
      'business_details_missing',
    ] as const) {
      expect(resolveLoanApprovalFailure(code, null).selfService).toBe(true);
    }
  });

  it('partitions a mixed list, actionable first, and loses nothing', () => {
    const { actionable, referred } = partitionLoanBlockers([
      { code: 'client_not_active', detail: 'blacklisted' },
      { code: 'insufficient_guarantors', detail: '1' },
      { code: 'guarantor_consent_missing', detail: '1' },
    ]);

    expect(actionable.map((entry) => entry.code)).toEqual([
      'insufficient_guarantors',
      'guarantor_consent_missing',
    ]);
    expect(referred.map((entry) => entry.code)).toEqual(['client_not_active']);
    expect(actionable.length + referred.length).toBe(3);
  });

  it('returns two empty lists for an application with nothing wrong', () => {
    const { actionable, referred } = partitionLoanBlockers([]);
    expect(actionable).toEqual([]);
    expect(referred).toEqual([]);
  });
});

/**
 * The readiness checklist, which had no tests until the document rule needed
 * a line on it.
 *
 * It is the thing an approver reads before deciding, and it is derived — every
 * item's state comes from the codes the database returned and from two flags
 * about what the product asks for. The property worth asserting is that the
 * derivation cannot lie in either direction: an item cannot read satisfied
 * while a rule refuses it, and it cannot read outstanding where no rule does.
 */
describe('the approval readiness checklist', () => {
  const noSecurity = { required: false, provided: false };

  it('covers every item, in the order the approver asks them', () => {
    const readiness = loanApprovalReadiness([], {
      security: noSecurity,
      documents: { required: false },
    });

    expect(readiness.map((check) => check.item)).toEqual([...LOAN_READINESS_ITEMS]);
  });

  it('assigns every failure code to exactly one item', () => {
    // The mapping is total by type, so this catches the other direction: a
    // code that reaches no item would be a rule the approver is never shown,
    // which is the whole defect this checklist exists to prevent.
    for (const code of LOAN_APPROVAL_FAILURES) {
      const readiness = loanApprovalReadiness([{ code, detail: null }], {
        security: noSecurity,
        documents: { required: true },
      });

      const outstanding = readiness.filter((check) => check.state === 'outstanding');

      expect(outstanding, code).toHaveLength(1);
      expect(
        outstanding[0]?.reasons.map((reason) => reason.code),
        code,
      ).toEqual([code]);
    }
  });

  it('reads a document requirement as satisfied once nothing refuses it', () => {
    const readiness = loanApprovalReadiness([], {
      security: noSecurity,
      documents: { required: true },
    });
    const documents = readiness.find((check) => check.item === 'documents');

    expect(documents?.state).toBe('satisfied');
    expect(documents?.segment).toBe('documents');
  });

  it('reads it as not required where the product asks for nothing', () => {
    // Two of the six products ask for no document. Saying "the evidence this
    // product asks for is filed" there would be a sentence about a document
    // that does not exist, so the item says what is true instead — the same
    // courtesy the security line gets.
    const readiness = loanApprovalReadiness([], {
      security: noSecurity,
      documents: { required: false },
    });
    const documents = readiness.find((check) => check.item === 'documents');

    expect(documents?.state).toBe('optional');
    expect(documents?.summary).toMatch(/Not required/);
  });

  it('lets a refusal outrank the flag', () => {
    // If the validator and the product configuration ever disagree, the
    // validator is the rule. An item that read "not required" while the
    // approval was being refused for that exact reason is the failure mode
    // this checklist was built to end.
    const readiness = loanApprovalReadiness(
      [{ code: 'supporting_documents_missing', detail: 'Business Loans' }],
      { security: noSecurity, documents: { required: false } },
    );
    const documents = readiness.find((check) => check.item === 'documents');

    expect(documents?.state).toBe('outstanding');
    expect(documents?.reasons.map((reason) => reason.code)).toEqual([
      'supporting_documents_missing',
    ]);
  });

  it('names the product in the sentence the approver reads', () => {
    expect(
      describeLoanApprovalFailure('supporting_documents_missing', 'Salary Loans'),
    ).toMatch(/^Salary Loans requires a supporting document/);
    expect(describeLoanApprovalFailure('supporting_documents_missing', null)).toMatch(
      /^This product requires a supporting document/,
    );
  });

  it('sends the approver to the Documents tab, and says to do it while drafting', () => {
    const resolution = resolveLoanApprovalFailure(
      'supporting_documents_missing',
      'Business Loans',
    );

    expect(resolution.target).toBe('application_documents');
    expect(resolution.remedy).toMatch(/Documents tab/);
    // The part that keeps the remedy honest. `loan_documents_guard` freezes
    // the documents on a submitted application, so a remedy that said "attach
    // one" and stopped would be advice the screen cannot carry out.
    expect(resolution.remedy).toMatch(/while the application is still a draft/);
    expect(resolution.remedy).toMatch(/returned to draft/);
  });
});

/**
 * The eleven refusals the interface could not name.
 *
 * Every one was live in the database and absent from `LOAN_APPROVAL_FAILURES`,
 * and `loanApprovalFailures` discarded what it could not name — so a loan the
 * database would refuse arrived at the screen as an empty list, the checklist
 * said every rule was satisfied, and `approve_loan` refused it at the decision.
 *
 * The property tests above already hold all thirty-one to having an
 * explanation, a remedy that differs from it, and a target the screen can
 * route to. What this block asserts is the thing a property cannot: that the
 * sentence says the right thing. Each case names the figure or the status the
 * database sent, because a message that drops the detail sends somebody to go
 * and look it up — which was the complaint these messages exist to answer.
 */
describe('the eleven refusals, in words', () => {
  const say = (code: LoanApprovalFailure, detail: string | null): string =>
    describeLoanApprovalFailure(code, detail);

  it('names how many guarantors are at the ceiling, and reads for one', () => {
    expect(say('guarantor_concentration', '1')).toMatch(
      /A guarantor on this application already stands behind as many active loans/,
    );
    // Plural, because "1 of the guarantors stand behind" is the sort of
    // sentence that makes a reader distrust the rest of the screen.
    expect(say('guarantor_concentration', '2')).toMatch(/^2 of the guarantors/);
  });

  it('says which cadence has no agreed day of the month', () => {
    // The database sends the key. A person reads a word.
    expect(say('cadence_anchor_undecided', 'monthly')).toMatch(
      /Collections on a monthly schedule have no agreed day of the month/,
    );
    expect(say('cadence_anchor_undecided', 'every_2_days')).toMatch(/every two days/);
  });

  it('names the product that asks for a membership', () => {
    expect(say('member_product_not_member', 'Member Loans')).toMatch(
      /^Member Loans is for members of the savings programme, and this borrower has no membership\./,
    );
  });

  it.each([
    ['pending', /application has been taken but not completed/],
    ['suspended', /suspended by a decision of the business/],
    ['withdrawn', /membership has ended/],
    ['deceased', /the member has died/],
  ] as const)('tells a %s membership apart from the others', (status, shape) => {
    // Four statuses, four answers. A registration nobody finished paying for
    // is a morning's work and a death is not, so one sentence for all four
    // would be the wrong sentence three times.
    expect(say('member_not_active', status)).toMatch(shape);
  });

  it.each([
    ['pending', /Complete the registration/],
    ['suspended', /an Owner’s decision/],
    ['withdrawn', /a new application starts a new one/],
    ['deceased', /No further lending is possible/],
  ] as const)('and gives a %s membership its own remedy', (status, shape) => {
    const resolution = resolveLoanApprovalFailure('member_not_active', status);

    expect(resolution.remedy).toMatch(shape);
    // None of the four is this person's to fix, so none renders as a link.
    expect(resolution.selfService).toBe(false);
  });

  it('passes the policy refusal through as the database composed it', () => {
    // `member_lending_blocked_reason` builds a whole sentence naming each
    // undecided value. Rewording it here would say less, so it is not reworded.
    const reason =
      'Member lending is held up because the multiple of savings a member may borrow is undecided.';

    expect(say('member_policy_not_open', reason)).toBe(reason);
    // And the remedy sends them to the screen that actually holds those
    // decisions. It said "Settings → Membership" first, which is not a screen
    // this system has: the answers are given in Membership settings and
    // published as a policy version.
    expect(resolveLoanApprovalFailure('member_policy_not_open', reason).remedy).toMatch(
      /Membership settings/,
    );
  });

  it('names the membership with no savings account', () => {
    expect(say('member_savings_missing', 'PM-0042')).toMatch(
      /^Membership PM-0042 has no savings account/,
    );
  });

  it('says what the savings account actually is, not "suspended"', () => {
    // The database code is `member_savings_suspended` and no such status
    // exists: an account is active, dormant or closed. "Suspended" would send
    // somebody looking for a restriction nobody applied.
    expect(say('member_savings_suspended', 'dormant')).toMatch(
      /savings account is dormant — nothing has moved on it for a long time/,
    );
    expect(say('member_savings_suspended', 'closed')).toMatch(
      /savings account is closed/,
    );
    expect(say('member_savings_suspended', 'dormant')).not.toMatch(/suspended/i);
  });

  it('carries the qualifying months into the sentence', () => {
    expect(say('member_not_qualified', '2 of 6')).toMatch(
      /has 2 of 6 qualifying months of savings/,
    );
  });

  it('tells an amount above the ceiling from a ceiling nobody set', () => {
    // One code, two shapes. The database sends a figure when there is a
    // ceiling and a sentence when the multiplier is undecided, so the wording
    // has to ask which it got rather than assume.
    expect(say('member_amount_above_ceiling', '1200000')).toMatch(
      /Their ceiling is UGX 1,200,000\./,
    );
    expect(
      say(
        'member_amount_above_ceiling',
        'the savings-to-loan multiplier has not been decided',
      ),
    ).toMatch(
      /cannot be worked out: the savings-to-loan multiplier has not been decided/,
    );
  });

  it('names the member’s own ceiling on the term, and counts months', () => {
    expect(say('member_term_above_maximum', '3')).toMatch(/which is 3 months\./);
    expect(say('member_term_above_maximum', '1')).toMatch(/which is 1 month\./);
  });

  it('names the cadence a member loan of this length is collected on', () => {
    expect(say('member_cadence_not_permitted', 'weekly')).toMatch(
      /collected weekly, and this application says otherwise/,
    );
  });

  it('never leaves a blank where the database sent no detail', () => {
    // A refusal that reads "This loan runs longer than  allow" is worse than
    // one that reads vaguely, and `detail` is nullable on every code.
    for (const code of LOAN_APPROVAL_FAILURES) {
      const explanation = say(code, null);

      expect(explanation.trim(), code).not.toBe('');
      expect(explanation, code).not.toMatch(/\bnull\b|\bundefined\b|\bNaN\b/);
      expect(explanation, code).not.toMatch(/ {2}/);
    }
  });

  it('puts each of the eleven on a line of the checklist', () => {
    const items = new Map(
      [
        'guarantor_concentration',
        'cadence_anchor_undecided',
        'member_product_not_member',
        'member_not_active',
        'member_policy_not_open',
        'member_savings_missing',
        'member_savings_suspended',
        'member_not_qualified',
        'member_amount_above_ceiling',
        'member_term_above_maximum',
        'member_cadence_not_permitted',
      ].map((code) => {
        const readiness = loanApprovalReadiness(
          [{ code: code as LoanApprovalFailure, detail: null }],
          {
            security: { required: false, provided: false },
            documents: { required: true },
          },
        );
        const outstanding = readiness.filter((check) => check.state === 'outstanding');
        expect(outstanding, code).toHaveLength(1);
        return [code, outstanding[0]?.item];
      }),
    );

    // Stated as a table rather than per-code, so that moving one reads as a
    // decision somebody made.
    expect(Object.fromEntries(items)).toEqual({
      guarantor_concentration: 'guarantors',
      cadence_anchor_undecided: 'application',
      member_product_not_member: 'membership',
      member_not_active: 'membership',
      member_policy_not_open: 'membership',
      member_savings_missing: 'membership',
      member_savings_suspended: 'membership',
      member_not_qualified: 'membership',
      member_amount_above_ceiling: 'application',
      member_term_above_maximum: 'application',
      member_cadence_not_permitted: 'application',
    });
  });

  it('makes no claim about membership on a loan with nothing outstanding', () => {
    // The line is grey, not green. A tick saying "membership is in order"
    // would be false on five of the six products, and this module is not told
    // which product it is looking at — `loan_product_catalogue` does not carry
    // `requires_membership`. So it says only what it knows.
    const readiness = loanApprovalReadiness([], {
      security: { required: false, provided: false },
      documents: { required: true },
    });
    const membership = readiness.find((check) => check.item === 'membership');

    expect(membership?.state).toBe('optional');
    expect(membership?.summary).toMatch(/Asked only of a product lent against savings/);
    expect(membership?.summary).not.toMatch(/satisfied|in order|active membership/i);
  });
});

/*
  Several things wrong at once, and one of them unreadable.

  The regression this guards against is specific and was real: when the
  validator returned a code this build could not name, `loanApprovalFailures`
  replaced the *whole* list with a single `settings_unavailable`. The approval
  stayed blocked, which was right, and the officer lost every remedy they
  could have acted on, which was not — and the sentence they were shown,
  "Business settings could not be read", described something that had not
  happened.

  The read itself is tested in `tests/integration/loan-approval-failures.test.ts`.
  What is asserted here is what the screen then does with the list: that a
  mixed list stays mixed, that each recognised refusal keeps its own words and
  its own destination, and that the unnameable one is carried as a warning of
  its own rather than as a replacement for the rest.
*/
describe('a refusal this build cannot name, alongside ones it can', () => {
  const MIXED = [
    { code: 'insufficient_guarantors' as const, detail: '2' },
    { code: 'supporting_documents_missing' as const, detail: 'Business Loans' },
    { code: 'guarantor_age_unknown' as const, detail: '1' },
    { code: 'unrecognised_refusal' as const, detail: 'collateral_value_short' },
  ];

  it('keeps every recognised remedy, and adds the warning rather than replacing them', () => {
    const { actionable, referred } = partitionLoanBlockers(MIXED);

    // The three a person can act on, each with its own words.
    expect(actionable.map((entry) => entry.code)).toEqual([
      'insufficient_guarantors',
      'supporting_documents_missing',
      'guarantor_age_unknown',
    ]);
    expect(actionable.every((entry) => entry.remedy.trim() !== '')).toBe(true);
    expect(actionable.map((entry) => entry.target)).toEqual([
      'application_guarantors',
      'application_documents',
      'application_guarantors',
    ]);

    // And the one nobody at this screen can act on, kept and not merged into
    // them.
    expect(referred.map((entry) => entry.code)).toEqual(['unrecognised_refusal']);
  });

  it('names the code it could not read, because that is the only handle on it', () => {
    const resolution = resolveLoanApprovalFailure(
      'unrecognised_refusal',
      'collateral_value_short',
    );

    expect(resolution.explanation).toContain('collateral_value_short');
    expect(resolution.selfService).toBe(false);
    expect(resolution.target).toBe('none');
    // It must not claim the settings are unreadable, which is what the
    // previous carrier said and was not true.
    expect(resolution.explanation).not.toMatch(/settings could not be read/i);
  });

  it('still says what is missing, item by item, with the warning among them', () => {
    const readiness = loanApprovalReadiness(MIXED, {
      security: { required: false, provided: false },
      documents: { required: true },
    });

    const outstanding = readiness.filter((check) => check.state === 'outstanding');

    // Guarantors and documents are each named as outstanding in their own
    // right: the unreadable code has not swallowed them.
    expect(outstanding.map((check) => check.item)).toEqual(
      expect.arrayContaining(['guarantors', 'documents', 'application']),
    );
    expect(readiness.find((check) => check.item === 'documents')?.state).toBe(
      'outstanding',
    );
  });

  it('blocks the approval on the warning alone', () => {
    // The case that matters most: nothing nameable is wrong, and the approval
    // still may not proceed.
    const { actionable, referred } = partitionLoanBlockers([
      { code: 'unrecognised_refusal', detail: 'some_future_rule' },
    ]);

    expect(actionable).toHaveLength(0);
    expect(referred).toHaveLength(1);

    const readiness = loanApprovalReadiness(
      [{ code: 'unrecognised_refusal', detail: 'some_future_rule' }],
      { security: { required: false, provided: false }, documents: { required: true } },
    );

    expect(readiness.some((check) => check.state === 'outstanding')).toBe(true);
  });
});

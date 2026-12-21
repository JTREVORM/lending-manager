import { describe, expect, it } from 'vitest';

import {
  LOAN_APPROVAL_FAILURES,
  LOAN_BLOCKER_TARGETS,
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
 * every one of these eighteen codes, and what a reviewer reading the code could
 * not see, because listing a failure *looks* like handling it.
 *
 * So these tests assert the property rather than the prose: every code the
 * database can return has a remedy, the remedy says something, and the target
 * is one the screen knows how to route to. The exact wording is deliberately
 * not asserted — it is meant to be rewritten by whoever next reads it at a
 * counter.
 */
describe('every approval blocker carries a remedy', () => {
  it('resolves all eighteen failure codes', () => {
    // Belt and braces with the compiler: `resolveLoanApprovalFailure` is a
    // total switch, so a new code fails to compile. This catches the other
    // direction — a code deleted from the list but still returned by the
    // database, which would compile and silently stop being explained.
    expect(LOAN_APPROVAL_FAILURES).toHaveLength(18);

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

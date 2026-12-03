import { describe, expect, it } from 'vitest';

import { agencyProviderRegistrationSchema } from '@/lib/validation/agency';
import { agencyProviderTermsRevisionSchema } from '@/lib/validation/agency';
import { recordCapitalFundingSchema } from '@/lib/validation/finance';
import { basisPointsFromText, isBlank } from '@/lib/validation/common';

/**
 * The gap between what a form sends and what a schema expects.
 *
 * ## Why this file exists
 *
 * Every one of these cases was green before the hotfix, in a suite of several
 * thousand tests, while the operation it stands for was impossible to perform
 * in a browser. That is not an accident of coverage; it is an accident of
 * *shape*. A unit test builds its input in TypeScript, where an omitted
 * optional property is `undefined` and a rate is a number. An HTML form can
 * express neither: a control that is not rendered arrives as `null`, a
 * control left empty arrives as `''`, and every value of every control
 * arrives as a string.
 *
 * So the cases below are written the way the **server action** builds them,
 * not the way a caller would like to. Each one is a literal transcription of
 * what `formData.get()` produces for that field on that screen. Change the
 * action's plumbing and these should be changed to match, because their whole
 * value is that they are not idealised.
 *
 * ## What was actually broken
 *
 * Eight of the eleven behaviours here failed. Between them they meant:
 *
 *   * **no owner's capital contribution could ever be recorded** — the
 *     refinement asked whether the interest rate was `undefined`, the equity
 *     form does not render an interest rate, so the action sent `null`, and
 *     every contribution was refused with the error attached to a field the
 *     form does not display;
 *   * **no borrowed capital carrying interest could be recorded** — the rate
 *     was validated by a bare `z.number()`;
 *   * **no agency provider earning commission could be registered**, by the
 *     same two faults, which made Scenario E impossible to begin.
 *
 * The three that passed are here too, and matter just as much: they are the
 * rules that must *survive* the fix. A repair that let an equity contribution
 * carry an interest rate would be a worse defect than the one it replaced.
 */

/** What `formData.get()` returns for a control the form did not render. */
const NOT_RENDERED = null;
/** What it returns for a control the operator left empty. */
const LEFT_EMPTY = '';

describe('isBlank', () => {
  it.each([
    ['an omitted property', undefined],
    ['a control that was never rendered', NOT_RENDERED],
    ['a control left empty', LEFT_EMPTY],
    ['a control holding only spaces', '   '],
  ])('treats %s as unanswered', (_label, value) => {
    expect(isBlank(value)).toBe(true);
  });

  it.each([
    ['zero', 0],
    ['a rate', 1200],
    ['text', 'cash'],
    ['false', false],
  ])('treats %s as answered', (_label, value) => {
    expect(isBlank(value)).toBe(false);
  });
});

describe('basisPointsFromText', () => {
  const schema = basisPointsFromText({ empty: 'empty', malformed: 'malformed' });

  it('parses the string a browser actually sends', () => {
    expect(schema.parse('1200')).toBe(1200);
  });

  it('parses a number, so a TypeScript caller reaches the same schema', () => {
    expect(schema.parse(1200)).toBe(1200);
  });

  it('ignores spaces, which are formatting', () => {
    expect(schema.parse(' 1200 ')).toBe(1200);
  });

  it('refuses a decimal rather than rounding it', () => {
    // Somebody typing 12.5 is thinking in percent. Reading it as 12 or 13
    // basis points would be wrong by two orders of magnitude, silently.
    expect(schema.safeParse('12.5').success).toBe(false);
  });

  it('refuses a percent sign rather than guessing', () => {
    expect(schema.safeParse('12%').success).toBe(false);
  });

  it('refuses a negative rate', () => {
    expect(schema.safeParse('-100').success).toBe(false);
  });
});

describe('recording capital, as the capital form submits it', () => {
  const submitted = {
    amount: '20000000',
    destinationAccountId: '11111111-1111-4111-8111-111111111111',
    capitalAccountId: '22222222-2222-4222-8222-222222222222',
    funderName: 'Nalubega Sarah Kiwanuka',
    fundedOn: '2026-11-02',
    evidenceKind: 'bank_transfer',
    evidenceReference: 'STB/TRF/2026/41187',
    description: NOT_RENDERED,
    idempotencyKey: '33333333-3333-4333-8333-333333333333',
  };

  it("accepts an owner's contribution, whose rate controls are never rendered", () => {
    // The regression. This exact payload was refused by every build of the
    // system until the hotfix, so no business could record the money it
    // opened with.
    const result = recordCapitalFundingSchema.safeParse({
      ...submitted,
      fundingKind: 'equity',
      interestRateBps: NOT_RENDERED,
      repaymentDueOn: NOT_RENDERED,
    });

    expect(result.error?.flatten().fieldErrors).toBeUndefined();
    expect(result.success).toBe(true);
  });

  it("accepts an owner's contribution when the controls are rendered and empty", () => {
    const result = recordCapitalFundingSchema.safeParse({
      ...submitted,
      fundingKind: 'equity',
      interestRateBps: LEFT_EMPTY,
      repaymentDueOn: LEFT_EMPTY,
    });

    expect(result.success).toBe(true);
  });

  it('accepts borrowed money carrying a rate typed into the form', () => {
    const result = recordCapitalFundingSchema.safeParse({
      ...submitted,
      fundingKind: 'borrowing',
      interestRateBps: '1200',
      repaymentDueOn: '2027-11-01',
    });

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.interestRateBps).toBe(1200);
  });

  it('accepts borrowed money on which no interest was agreed', () => {
    const result = recordCapitalFundingSchema.safeParse({
      ...submitted,
      fundingKind: 'borrowing',
      interestRateBps: LEFT_EMPTY,
      repaymentDueOn: LEFT_EMPTY,
    });

    expect(result.success).toBe(true);
  });

  it("still refuses an owner's contribution that claims to carry interest", () => {
    // The control the fix must not relax. Equity is not repayable; a
    // contribution with a rate on it is a loan to the business and has to be
    // recorded as one, or the balance sheet says the wrong thing.
    const result = recordCapitalFundingSchema.safeParse({
      ...submitted,
      fundingKind: 'equity',
      interestRateBps: '1200',
      repaymentDueOn: NOT_RENDERED,
    });

    expect(result.success).toBe(false);
    expect(result.error?.flatten().fieldErrors.interestRateBps).toBeDefined();
  });

  it('still refuses a destination that is also the source', () => {
    const result = recordCapitalFundingSchema.safeParse({
      ...submitted,
      fundingKind: 'equity',
      interestRateBps: NOT_RENDERED,
      repaymentDueOn: NOT_RENDERED,
      capitalAccountId: submitted.destinationAccountId,
    });

    expect(result.success).toBe(false);
  });
});

describe('registering an agency provider, as the provider form submits it', () => {
  const submitted = {
    code: 'CENTENARY',
    name: 'Centenary Bank Agency',
    category: 'agency_banking',
    floatModel: 'provider_float',
    commissionModel: 'deferred',
    termsReference: 'CBA/AGENT/2026/014',
  };

  it('accepts a partner whose terms state a percentage', () => {
    // The regression that made Scenario E impossible to start: a new bank
    // could not be registered at all if it earned commission, which every
    // bank does.
    const result = agencyProviderRegistrationSchema.safeParse({
      ...submitted,
      commissionSource: 'configured',
      commissionRateBps: '150',
      commissionFixed: LEFT_EMPTY,
    });

    expect(result.error?.flatten().fieldErrors).toBeUndefined();
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.commissionRateBps).toBe(150);
  });

  it('accepts a partner whose terms state a fixed fee', () => {
    const result = agencyProviderRegistrationSchema.safeParse({
      ...submitted,
      commissionSource: 'configured',
      commissionRateBps: LEFT_EMPTY,
      commissionFixed: '500',
    });

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.commissionFixed).toBe(500);
  });

  it('accepts a partner that reports its own commission, with the rate left blank', () => {
    // Blank is the *only* correct answer here, and it was refused, because
    // the rule tested for `undefined` and an empty control sends `''`.
    const result = agencyProviderRegistrationSchema.safeParse({
      ...submitted,
      commissionSource: 'reported',
      commissionRateBps: LEFT_EMPTY,
      commissionFixed: LEFT_EMPTY,
    });

    expect(result.success).toBe(true);
  });

  it('still refuses a reported-commission partner that also states a rate', () => {
    const result = agencyProviderRegistrationSchema.safeParse({
      ...submitted,
      commissionSource: 'reported',
      commissionRateBps: '150',
      commissionFixed: LEFT_EMPTY,
    });

    expect(result.success).toBe(false);
  });
});

describe('correcting a provisional provider’s terms', () => {
  it('accepts a corrected rate typed into the form', () => {
    const result = agencyProviderTermsRevisionSchema.safeParse({
      providerId: '44444444-4444-4444-8444-444444444444',
      commissionModel: LEFT_EMPTY,
      commissionSource: LEFT_EMPTY,
      commissionRateBps: '175',
      commissionFixed: LEFT_EMPTY,
      termsReference: LEFT_EMPTY,
      clearRate: LEFT_EMPTY,
      clearFixed: LEFT_EMPTY,
    });

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.commissionRateBps).toBe(175);
  });
});

/**
 * The number of guarantors an application actually needs.
 *
 * The one-page application form told every officer "At least one" whatever
 * product they picked, because it read the product's `minGuarantors` alone and
 * `business_settings.min_guarantors_required` not at all — and the form that
 * edits a draft read the product and printed the raw number. Business Loans
 * require two. An officer who attached one, submitted, and then found the
 * application could neither be approved nor corrected had been told the truth
 * by nothing on the screen.
 *
 * The effective minimum is the higher of the two, because a product minimum a
 * business-wide setting could undercut would not be a minimum. These assert
 * that, the words it is said in, and the other half of the same fix: that the
 * borrower picker says which clients cannot take a loan at all.
 */
import { describe, expect, it, vi } from 'vitest';

// `loan-form` is a client module that imports the Server Action module, which
// carries `import 'server-only'` and refuses to load outside a server graph.
// What is under test here is three pure functions it exports beside the form.
vi.mock('@/lib/loans/actions', () => ({
  createLoanAndRedirect: vi.fn(),
  updateLoanDraftAction: vi.fn(),
}));

import {
  clientPickerLabel,
  describeGuarantorRequirement,
  effectiveMinGuarantors,
} from '@/components/loans/loan-form';

describe('the effective guarantor minimum', () => {
  it('takes the higher of the product and the business floor', () => {
    expect(effectiveMinGuarantors(2, 1)).toBe(2);
    expect(effectiveMinGuarantors(1, 2)).toBe(2);
  });

  it('is the business floor for a product that sets none', () => {
    // Quick Loans carry `min_guarantors = 0`. That is the product declining to
    // raise the bar, not the business lowering it — and the business requires
    // one.
    expect(effectiveMinGuarantors(0, 1)).toBe(1);
  });

  it('is the business floor while the product is still unchosen', () => {
    // The form shows the requirement before a product is picked, and the
    // honest answer then is the floor every product shares.
    expect(effectiveMinGuarantors(undefined, 1)).toBe(1);
  });

  it('is none only when neither asks for any', () => {
    expect(effectiveMinGuarantors(0, 0)).toBe(0);
  });
});

describe('how the requirement is worded', () => {
  it('says none required rather than zero', () => {
    expect(describeGuarantorRequirement(0)).toBe('None required');
  });

  it('says at least one rather than at least 1', () => {
    expect(describeGuarantorRequirement(1)).toBe('At least one');
  });

  it('gives the number from two upwards', () => {
    // "At least 2" is where the officer who attached one and submitted needed
    // the screen to say something, and it is the number that matters.
    expect(describeGuarantorRequirement(2)).toBe('At least 2');
    expect(describeGuarantorRequirement(3)).toBe('At least 3');
  });
});

describe('the borrower picker', () => {
  const CLIENT = {
    id: 'aaaaaaaa-0000-4000-8000-000000000001',
    label: 'CL26001 — Nakato Beatrice',
    hasActiveLoan: false,
    profileIncomplete: false,
    status: null,
  };

  it('leaves a borrower who can take a loan unmarked', () => {
    expect(clientPickerLabel(CLIENT)).toBe('CL26001 — Nakato Beatrice');
  });

  it('says when a profile is short of what a new loan needs', () => {
    // The refusal used to arrive from the database after the form was filled
    // in. Said in the picker, it arrives before anybody starts.
    expect(clientPickerLabel({ ...CLIENT, profileIncomplete: true })).toBe(
      'CL26001 — Nakato Beatrice — profile incomplete',
    );
  });

  it('says when a borrower already has a loan running', () => {
    expect(clientPickerLabel({ ...CLIENT, hasActiveLoan: true })).toBe(
      'CL26001 — Nakato Beatrice — has an active loan',
    );
  });

  it('says both, in one line, when both are true', () => {
    expect(
      clientPickerLabel({ ...CLIENT, hasActiveLoan: true, profileIncomplete: true }),
    ).toBe('CL26001 — Nakato Beatrice — has an active loan, profile incomplete');
  });

  it('says a borrower is not active, and says it first', () => {
    // A draft's own borrower is carried into the picker whatever their
    // status, because a picker with nothing selected submits nothing and the
    // draft could then not be saved at all. The status leads the line: it is
    // the reason the application will go no further, and the other two
    // markers are secondary to it.
    expect(clientPickerLabel({ ...CLIENT, status: 'blacklisted' })).toBe(
      'CL26001 — Nakato Beatrice — blacklisted',
    );

    expect(
      clientPickerLabel({ ...CLIENT, status: 'suspended', hasActiveLoan: true }),
    ).toBe('CL26001 — Nakato Beatrice — suspended, has an active loan');
  });
});

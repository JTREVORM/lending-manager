/**
 * The agreed contractual total on the screen.
 *
 * Four of the loans carried over from the paper register had been agreed as
 * round figures, and the reducing-balance calculation lands a few hundred
 * shillings either side of such a figure. The system had nowhere to put that,
 * so the agreed figure was either lost or entered as a rate — which is how a
 * loan ends up priced outside what its product permits.
 *
 * What is asserted here is what staff are *told*:
 *
 *   - a difference inside the tolerance says no approval is needed;
 *   - a difference beyond it says an Owner must accept it and say why;
 *   - somebody without the Owner's capability is told that rather than shown
 *     a form that would refuse them;
 *   - an approval that no longer matches the figures does not read as a green
 *     tick, because `approve_loan` will refuse the loan;
 *   - and a loan the engine cannot price shows no invented difference.
 *
 * Every rule is enforced in the database and driven as real roles by
 * `tests/db/agreed-total-tolerance.test.ts`. These assertions are about the
 * sentences, which is the part a test on the database cannot see.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

// A `'use server'` module reaching `server-only` code, which refuses to load
// in a client-component graph. What the action does is checked in the database
// suite; what it is handed is checked by the form below.
vi.mock('@/lib/loans/actions', () => ({
  approveLoanTotalVarianceAction: vi.fn(),
  createLoanAndRedirect: vi.fn(),
  updateLoanDraftAction: vi.fn(),
}));

import {
  AgreedTotalPanel,
  needsVarianceApproval,
} from '@/components/loans/agreed-total-panel';
import { LoanForm, type LoanFormSettings } from '@/components/loans/loan-form';
import { agreedTotalDifference } from '@/lib/domain/loan';
import type { LoanAgreedTotal, LoanDetail } from '@/lib/data/loans';

const LOAN_ID = '00000000-0000-4000-8000-000000000001';

/** 600,000 for three months at 1,500 bp: interest 180,000, total 780,000. */
function agreed(overrides: Partial<LoanAgreedTotal> = {}): LoanAgreedTotal {
  return {
    agreedTotal: 780_000,
    calculatedTotal: 780_000,
    toleranceUgx: 100,
    approval: null,
    ...overrides,
  };
}

describe('the difference between an agreed and a calculated total', () => {
  it('is nothing at all when the two agree', () => {
    expect(
      agreedTotalDifference({
        calculatedTotal: 780_000,
        agreedTotal: 780_000,
        toleranceUgx: 0,
      }),
    ).toEqual({ difference: 0, withinTolerance: true });
  });

  it('is positive when the borrower was told more', () => {
    expect(
      agreedTotalDifference({
        calculatedTotal: 779_940,
        agreedTotal: 780_000,
        toleranceUgx: 100,
      }),
    ).toEqual({ difference: 60, withinTolerance: true });
  });

  it('is negative when the borrower was told less, and the tolerance covers both', () => {
    // The tolerance is a distance, not a ceiling. A business that accepts
    // 100 more and not 100 less would be rounding in its own favour only.
    expect(
      agreedTotalDifference({
        calculatedTotal: 780_060,
        agreedTotal: 780_000,
        toleranceUgx: 100,
      }),
    ).toEqual({ difference: -60, withinTolerance: true });
  });

  it('counts a difference exactly at the tolerance as inside it', () => {
    // `approve_loan` and the register's own CHECK both compare with `<=`.
    // Disagreeing here would tell staff an approval is needed that the
    // database then does not ask for.
    expect(
      agreedTotalDifference({
        calculatedTotal: 780_000,
        agreedTotal: 780_100,
        toleranceUgx: 100,
      }),
    ).toEqual({ difference: 100, withinTolerance: true });
  });

  it('is beyond a tolerance of zero for any difference at all', () => {
    // Zero is the default, and the backward-compatible setting: before this
    // feature every total came from the calculation.
    expect(
      agreedTotalDifference({
        calculatedTotal: 780_000,
        agreedTotal: 780_001,
        toleranceUgx: 0,
      }),
    ).toEqual({ difference: 1, withinTolerance: false });
  });

  it('is unavailable when the loan cannot be priced', () => {
    expect(
      agreedTotalDifference({
        calculatedTotal: null,
        agreedTotal: 780_000,
        toleranceUgx: 100,
      }),
    ).toBeNull();
  });
});

describe('whether an Owner still has something to approve', () => {
  it('is no while the difference is inside the tolerance', () => {
    expect(
      needsVarianceApproval({
        agreed: agreed({ agreedTotal: 780_000, calculatedTotal: 779_940 }),
        status: 'pending_approval',
      }),
    ).toBe(false);
  });

  it('is yes for a difference beyond it with no approval recorded', () => {
    expect(
      needsVarianceApproval({
        agreed: agreed({ agreedTotal: 800_000 }),
        status: 'pending_approval',
      }),
    ).toBe(true);
  });

  it('is no once an approval covers exactly these figures', () => {
    expect(
      needsVarianceApproval({
        agreed: agreed({
          agreedTotal: 800_000,
          approval: {
            at: '2026-12-13T09:30:00Z',
            justification: 'Agreed at the counter with the borrower present.',
            agreedTotal: 800_000,
            calculatedTotal: 780_000,
          },
        }),
        status: 'pending_approval',
      }),
    ).toBe(false);
  });

  it('is yes again once the agreed total has moved since the approval', () => {
    // This is the one that matters. `approve_loan` refuses an approval whose
    // recorded figures no longer match what it computes, so a screen showing
    // a green tick here would be promising an approval the database will
    // refuse.
    expect(
      needsVarianceApproval({
        agreed: agreed({
          agreedTotal: 820_000,
          approval: {
            at: '2026-12-13T09:30:00Z',
            justification: 'Agreed at the counter with the borrower present.',
            agreedTotal: 800_000,
            calculatedTotal: 780_000,
          },
        }),
        status: 'pending_approval',
      }),
    ).toBe(true);
  });

  it('is yes again once the calculation has moved since the approval', () => {
    expect(
      needsVarianceApproval({
        agreed: agreed({
          agreedTotal: 800_000,
          calculatedTotal: 816_000,
          approval: {
            at: '2026-12-13T09:30:00Z',
            justification: 'Agreed at the counter with the borrower present.',
            agreedTotal: 800_000,
            calculatedTotal: 780_000,
          },
        }),
        status: 'pending_approval',
      }),
    ).toBe(true);
  });

  it('is no on a loan past the application stage', () => {
    // `approve_loan_total_variance` refuses anything but a draft or a
    // submitted application, so the form would refuse whoever pressed it.
    for (const status of ['approved', 'active', 'cleared', 'cancelled']) {
      expect(
        needsVarianceApproval({ agreed: agreed({ agreedTotal: 800_000 }), status }),
      ).toBe(false);
    }
  });

  it('is no when the loan cannot be priced, because there is no difference to approve', () => {
    expect(
      needsVarianceApproval({
        agreed: agreed({ agreedTotal: 800_000, calculatedTotal: null }),
        status: 'draft',
      }),
    ).toBe(false);
  });
});

describe('the agreed total panel', () => {
  it('shows both figures and the tolerance', () => {
    render(
      <AgreedTotalPanel
        loanId={LOAN_ID}
        status="pending_approval"
        agreed={agreed({ agreedTotal: 780_000, calculatedTotal: 779_940 })}
        canApproveVariance={false}
      />,
    );

    expect(screen.getByText('UGX 779,940')).toBeTruthy();
    expect(screen.getByText('UGX 780,000')).toBeTruthy();
    // Twice: in the figures, and again in the sentence saying the difference
    // is inside it.
    expect(screen.getAllByText('UGX 100').length).toBe(2);
  });

  it('says no approval is needed inside the tolerance', () => {
    render(
      <AgreedTotalPanel
        loanId={LOAN_ID}
        status="pending_approval"
        agreed={agreed({ agreedTotal: 780_000, calculatedTotal: 779_940 })}
        canApproveVariance
      />,
    );

    expect(screen.getByText(/No approval is needed/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Approve this difference/ })).toBeNull();
  });

  /*
    The approval is two steps, and the second one is the form.

    An approval names both figures, is written permanently against the loan,
    and turns the difference into interest the borrower repays. So the Owner
    reads what it does before there is a control that does it — the same
    two-step a payment reversal uses, and for a larger consequence.
  */
  it('offers the Owner the form only once they have read the consequence', async () => {
    const user = userEvent.setup();

    render(
      <AgreedTotalPanel
        loanId={LOAN_ID}
        status="pending_approval"
        agreed={agreed({ agreedTotal: 800_000 })}
        canApproveVariance
      />,
    );

    // Nothing to type into, and nothing to press that approves anything.
    expect(screen.queryByLabelText('Why the business accepts this total')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Approve this difference' })).toBeNull();

    await user.click(screen.getByRole('button', { name: /Approve this difference/ }));

    expect(screen.getByText(/This changes what the borrower repays/)).toBeTruthy();
    expect(screen.getByText(/becomes.*more interest/s)).toBeTruthy();
    expect(screen.getByText(/approval will refuse the loan/)).toBeTruthy();
    expect(screen.getByLabelText('Why the business accepts this total')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Approve this difference' })).toBeTruthy();
  });

  it('lets the Owner step back out of the confirmation without approving', async () => {
    const user = userEvent.setup();

    render(
      <AgreedTotalPanel
        loanId={LOAN_ID}
        status="pending_approval"
        agreed={agreed({ agreedTotal: 800_000 })}
        canApproveVariance
      />,
    );

    await user.click(screen.getByRole('button', { name: /Approve this difference/ }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('button', { name: 'Approve this difference' })).toBeNull();
    expect(screen.getByRole('button', { name: /Approve this difference…/ })).toBeTruthy();
  });

  it('tells anybody else that an Owner must accept it, rather than offering a form', () => {
    render(
      <AgreedTotalPanel
        loanId={LOAN_ID}
        status="pending_approval"
        agreed={agreed({ agreedTotal: 800_000 })}
        canApproveVariance={false}
      />,
    );

    expect(screen.getByText(/An Owner\s+must accept it and say why/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve this difference' })).toBeNull();
  });

  it('shows a recorded approval with its figures and its reason', () => {
    render(
      <AgreedTotalPanel
        loanId={LOAN_ID}
        status="pending_approval"
        agreed={agreed({
          agreedTotal: 800_000,
          approval: {
            at: '2026-12-13T09:30:00Z',
            justification: 'Agreed at the counter with the borrower present.',
            agreedTotal: 800_000,
            calculatedTotal: 780_000,
          },
        })}
        canApproveVariance
      />,
    );

    expect(screen.getByText(/The Owner has approved this difference/)).toBeTruthy();
    expect(
      screen.getByText('Agreed at the counter with the borrower present.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve this difference' })).toBeNull();
  });

  it('warns that a stale approval no longer covers the loan, and asks again', () => {
    render(
      <AgreedTotalPanel
        loanId={LOAN_ID}
        status="pending_approval"
        agreed={agreed({
          agreedTotal: 820_000,
          approval: {
            at: '2026-12-13T09:30:00Z',
            justification: 'Agreed at the counter with the borrower present.',
            agreedTotal: 800_000,
            calculatedTotal: 780_000,
          },
        })}
        canApproveVariance
      />,
    );

    expect(
      screen.getByText(/The recorded approval no longer matches these figures/),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: /Approve this difference…/ })).toBeTruthy();
  });

  it('invents no difference for a loan the engine cannot price', () => {
    render(
      <AgreedTotalPanel
        loanId={LOAN_ID}
        status="draft"
        agreed={agreed({ agreedTotal: 780_000, calculatedTotal: null })}
        canApproveVariance
      />,
    );

    expect(screen.getByText(/cannot be priced for this loan/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve this difference' })).toBeNull();
  });

  it('posts the loan it was given, so the action cannot be aimed at another', async () => {
    const user = userEvent.setup();

    render(
      <AgreedTotalPanel
        loanId={LOAN_ID}
        status="pending_approval"
        agreed={agreed({ agreedTotal: 800_000 })}
        canApproveVariance
      />,
    );

    await user.click(screen.getByRole('button', { name: /Approve this difference/ }));

    const hidden = document.querySelector('input[name="loanId"]');

    expect(hidden?.getAttribute('value')).toBe(LOAN_ID);
  });
});

/**
 * The draft editor, as a borrower-facing figure is entered into it.
 *
 * 600,000 over three months at 15% a month on the reducing balance: interest
 * 180,000, total 780,000. Those are the reference figures the database suite
 * uses, so a disagreement between the preview and the engine shows up as a
 * disagreement between these two suites.
 */
const PRODUCT_ID = 'cccccccc-0000-4000-8000-000000000001';

const PRODUCTS = [
  {
    id: PRODUCT_ID,
    code: 'IL',
    name: 'Individual Loans',
    description: null,
    isDefault: true,
    minAmount: 50_000,
    maxAmount: 5_000_000,
    defaultInterestRateBps: 1500,
    minInterestRateBps: 1200,
    maxInterestRateBps: 1800,
    interestMethod: 'reducing_balance',
    interestOverrideAllowed: true,
    minTermMonths: 1,
    maxTermMonths: 3,
    allowedTermMonths: null,
    allowedRepaymentFrequencies: ['daily'],
    defaultRepaymentFrequency: 'daily',
    guarantorRequired: true,
    minGuarantors: 1,
    collateralRequired: false,
    applicationProfile: 'standard',
    requiresSupportingDocuments: false,
  },
];

function settings(toleranceUgx: number): LoanFormSettings {
  return {
    defaultMonthlyInterestRateBps: 1500,
    minLoanAmount: 50_000,
    maxLoanAmount: 5_000_000,
    minLoanTermMonths: 1,
    maxLoanTermMonths: 3,
    multiMonthMinAmount: 200_000,
    defaultRepaymentFrequency: 'daily',
    minGuarantorsRequired: 1,
    agreedTotalToleranceUgx: toleranceUgx,
  };
}

const DRAFT = {
  id: '00000000-0000-4000-8000-00000000000d',
  loanNumber: 'LN260050',
  clientId: 'aaaaaaaa-0000-4000-8000-000000000001',
  clientName: 'Nakato Beatrice',
  productId: PRODUCT_ID,
  principalAmount: 600_000,
  loanTermMonths: 3,
  repaymentFrequency: 'daily',
  proposedInterestRateBps: 1500,
  proposedDisbursementDate: '2026-12-12',
  agreedTotalRepayment: null,
  notes: null,
  status: 'draft',
} as unknown as LoanDetail;

function renderEditor(toleranceUgx: number) {
  return render(
    <LoanForm
      loan={DRAFT}
      clients={[
        {
          id: DRAFT.clientId,
          fullName: 'Nakato Beatrice',
          clientNumber: 'CL260001',
        } as never,
      ]}
      frequencies={[{ key: 'daily', label: 'Daily' } as never]}
      products={PRODUCTS as never}
      settings={settings(toleranceUgx)}
    />,
  );
}

describe('entering an agreed total on a draft', () => {
  it('offers the field as optional, and says what leaving it blank means', () => {
    renderEditor(100);

    const field = screen.getByLabelText<HTMLInputElement>(
      'Total agreed with the borrower',
    );

    expect(field.value).toBe('');
    expect(field.required).toBe(false);
    expect(screen.getByText(/Leave blank to use the calculation/)).toBeTruthy();
  });

  it('says nothing at all while the agreed figure matches the calculation', async () => {
    const user = userEvent.setup();
    renderEditor(100);

    await user.type(screen.getByLabelText('Total agreed with the borrower'), '780000');

    expect(screen.queryByText(/than the calculation/)).toBeNull();
  });

  it('says a small difference is inside what the business accepts', async () => {
    const user = userEvent.setup();
    renderEditor(100);

    await user.type(screen.getByLabelText('Total agreed with the borrower'), '780100');

    expect(screen.getByText(/inside the UGX 100 the business accepts/)).toBeTruthy();
    expect(screen.getByText(/more than the calculation/)).toBeTruthy();
  });

  it('warns that a larger difference needs the Owner, and says why', async () => {
    const user = userEvent.setup();
    renderEditor(100);

    await user.type(screen.getByLabelText('Total agreed with the borrower'), '800000');

    expect(
      screen.getByText(/beyond the UGX 100 the business accepts, so the Owner must/),
    ).toBeTruthy();
  });

  it('needs the Owner for any difference at all where no tolerance is set', async () => {
    // Zero is the default and the backward-compatible setting. A form that
    // stayed quiet here would be promising an approval the database refuses.
    const user = userEvent.setup();
    renderEditor(0);

    await user.type(screen.getByLabelText('Total agreed with the borrower'), '780001');

    expect(screen.getByText(/so the Owner must approve the difference/)).toBeTruthy();
  });
});

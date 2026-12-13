/**
 * The unit the draft editor asks the rate in.
 *
 * This form asked for "Proposed monthly rate … in basis points". An Owner
 * editing a draft in production typed `15`, meaning fifteen per cent. The
 * draft saved 15 basis points without complaint and `approve_loan` refused
 * the application: "A rate of 15 bp is outside what Individual Loans permits
 * (1200 to 1800 bp)". The application was cancelled rather than corrected.
 *
 * The form next door — the one-page application — has always asked in per
 * cent and posted basis points in a hidden field. This asserts the editor now
 * agrees with it, in both directions: what it shows for a stored rate, and
 * what it posts for a typed one.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { LoanForm } from '@/components/loans/loan-form';
import type { LoanDetail } from '@/lib/data/loans';

vi.mock('@/lib/loans/actions', () => ({
  createLoanAndRedirect: vi.fn(),
  updateLoanDraftAction: vi.fn(),
}));

const productId = 'cccccccc-0000-4000-8000-000000000001';
const clientId = 'aaaaaaaa-0000-4000-8000-000000000001';

/** Individual Loans as production prices it: 15% standard, 12% to 18%. */
const PRODUCTS = [
  {
    id: productId,
    code: 'IND',
    name: 'Individual Loans',
    description: null,
    isDefault: true,
    minAmount: 50_000,
    maxAmount: 5_000_000,
    defaultInterestRateBps: 1500,
    minInterestRateBps: 1200,
    maxInterestRateBps: 1800,
    interestMethod: 'flat',
    interestOverrideAllowed: true,
    minTermMonths: 1,
    maxTermMonths: 6,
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

const SETTINGS = {
  defaultMonthlyInterestRateBps: 1500,
  minLoanAmount: 50_000,
  maxLoanAmount: 5_000_000,
  minLoanTermMonths: 1,
  maxLoanTermMonths: 6,
  multiMonthMinAmount: 200_000,
  defaultRepaymentFrequency: 'daily',
  minGuarantorsRequired: 1,
  agreedTotalToleranceUgx: 0,
};

/**
 * A draft carrying a stored proposal of 1,650 basis points.
 *
 * Cast rather than spelled out in full: this form reads eight of the detail's
 * forty-odd fields, and a complete fixture would say nothing the test is
 * about.
 */
const DRAFT = {
  id: 'bbbbbbbb-0000-4000-8000-000000000001',
  loanNumber: 'LN260048',
  clientId,
  clientName: 'Nakato Beatrice',
  productId,
  principalAmount: 273_913,
  loanTermMonths: 1,
  repaymentFrequency: 'daily',
  proposedInterestRateBps: 1650,
  proposedDisbursementDate: '2026-12-12',
  notes: null,
  status: 'draft',
} as unknown as LoanDetail;

function renderEditor() {
  return render(
    <LoanForm
      loan={DRAFT}
      clients={[
        {
          id: clientId,
          fullName: 'Nakato Beatrice',
          clientNumber: 'CL260001',
        } as never,
      ]}
      frequencies={[{ key: 'daily', label: 'Daily' } as never]}
      products={PRODUCTS as never}
      settings={SETTINGS}
    />,
  );
}

describe('editing a draft rate', () => {
  it('shows a stored 1,650 basis points as 16.5 per cent', () => {
    renderEditor();

    expect(screen.getByLabelText(/Proposed monthly rate \(%\)/)).toHaveValue('16.5');
  });

  it('states the permitted band in per cent', () => {
    renderEditor();

    expect(screen.getByText(/Permitted: 12% to 18%/)).toBeTruthy();
  });

  it('posts the basis points the column holds, not the figure typed', async () => {
    const { container } = renderEditor();

    const field = screen.getByLabelText(/Proposed monthly rate \(%\)/);
    await userEvent.clear(field);
    await userEvent.type(field, '17.25');

    const hidden = container.querySelector<HTMLInputElement>(
      'input[type="hidden"][name="proposedInterestRateBps"]',
    );
    expect(hidden?.value).toBe('1725');
  });

  it('says a rate outside the band is outside it, where it is typed', async () => {
    renderEditor();

    const field = screen.getByLabelText(/Proposed monthly rate \(%\)/);
    await userEvent.clear(field);
    // The figure the Owner actually typed, now read as 0.15% rather than
    // silently accepted as 15 basis points.
    await userEvent.type(field, '0.15');

    expect(screen.getByText(/Outside the rate this product permits/)).toBeTruthy();
  });
});

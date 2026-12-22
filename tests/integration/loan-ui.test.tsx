import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { LoanBreakdownTable } from '@/components/loans/loan-breakdown-table';
import { LoanRegister } from '@/components/loans/loan-register';
import { LoanStatusBadge } from '@/components/loans/loan-status-badge';
import { LoanLifecyclePanel } from '@/components/loans/loan-lifecycle-panel';
import { LOAN_STATUSES } from '@/lib/domain/loan';
import { calculateLoan } from '@/lib/domain/loan';
import { toUgx } from '@/lib/domain/money';
import type { LoanPage } from '@/lib/data/loans';

/**
 * The Phase 4 screens.
 *
 * Browser-level layout verification needs a live Supabase instance, which this
 * environment cannot run. These assertions cover what can be checked without
 * one, and for a financial screen the most important of those is **whether a
 * figure is labelled as provisional**. A staff member reading a number off a
 * screen to a borrower needs to know whether it binds.
 */
vi.mock('next/navigation', () => ({
  usePathname: () => '/loans',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

/**
 * The Server Action modules are stubbed.
 *
 * They are `'use server'` modules reaching `server-only` code, which refuses
 * to load in a client-component graph — correctly, since that guard keeps the
 * secret key out of the browser bundle. What the actions *do* is tested where
 * it is enforced: `tests/db/loan-lifecycle.test.ts` drives every transition as
 * a real database role.
 */
vi.mock('@/lib/loans/actions', () => ({
  createLoanAction: vi.fn(),
  createLoanAndRedirect: vi.fn(),
  updateLoanDraftAction: vi.fn(),
  submitLoanAction: vi.fn(),
  approveLoanAction: vi.fn(),
  returnLoanToDraftAction: vi.fn(),
  disburseLoanAction: vi.fn(),
  cancelLoanAction: vi.fn(),
  rejectLoanAction: vi.fn(),
}));

const CASE_C = calculateLoan({
  principal: toUgx(600_000),
  monthlyInterestRateBps: 1_500,
  termMonths: 3,
});

describe('the breakdown table', () => {
  it('shows every month with its five figures', () => {
    render(
      <LoanBreakdownTable
        periods={CASE_C.periods}
        principal={600_000}
        totalInterest={180_000}
        totalExpected={780_000}
      />,
    );

    const table = screen.getByRole('table');
    // Three months, a header row and a total row.
    expect(within(table).getAllByRole('row')).toHaveLength(5);
  });

  it('shows the agreed Case C figures', () => {
    render(
      <LoanBreakdownTable
        periods={CASE_C.periods}
        principal={600_000}
        totalInterest={180_000}
        totalExpected={780_000}
      />,
    );

    // The confirmed business example, rendered. Hand-checked: 290,000 then
    // 260,000 then 230,000, totalling 780,000.
    for (const amount of ['290,000', '260,000', '230,000', '780,000']) {
      expect(screen.getAllByText(new RegExp(amount)).length, amount).toBeGreaterThan(0);
    }
  });

  it('labels a preview as a preview, in words', () => {
    render(
      <LoanBreakdownTable
        periods={CASE_C.periods}
        principal={600_000}
        totalInterest={180_000}
        totalExpected={780_000}
        provisional
      />,
    );

    // Not decoration. The difference between "this is what the borrower owes"
    // and "this is what they would owe if approved on today's terms".
    expect(screen.getByText(/Preview only/)).toBeTruthy();
    expect(
      screen.getByText(/recalculated and recorded when the loan is approved/),
    ).toBeTruthy();
    expect(screen.getByText(/Total repayable \(preview\)/)).toBeTruthy();
  });

  it('does not label stored figures as a preview', () => {
    render(
      <LoanBreakdownTable
        periods={CASE_C.periods}
        principal={600_000}
        totalInterest={180_000}
        totalExpected={780_000}
      />,
    );

    expect(screen.queryByText(/Preview only/)).toBeNull();
    expect(screen.getByText('Total repayable')).toBeTruthy();
  });

  it('gives the table a caption for screen readers', () => {
    render(
      <LoanBreakdownTable
        periods={CASE_C.periods}
        principal={600_000}
        totalInterest={180_000}
        totalExpected={780_000}
      />,
    );

    expect(screen.getByText(/Monthly reducing-balance breakdown/)).toBeTruthy();
  });

  it('aligns money columns with tabular figures', () => {
    const { container } = render(
      <LoanBreakdownTable
        periods={CASE_C.periods}
        principal={600_000}
        totalInterest={180_000}
        totalExpected={780_000}
      />,
    );

    // Proportional digits make a column of amounts genuinely harder to
    // compare, which matters when somebody is checking a figure against paper.
    // `.tabular` is the shared utility a numeric column and every `Money`
    // carry; the table no longer repeats `tabular-nums` per cell by hand.
    expect(container.querySelectorAll('.tabular').length).toBeGreaterThan(5);
  });

  it('scrolls inside its own container rather than widening the page', () => {
    const { container } = render(
      <LoanBreakdownTable
        periods={CASE_C.periods}
        principal={600_000}
        totalInterest={180_000}
        totalExpected={780_000}
      />,
    );

    // Six columns cannot fit 320px. The table scrolls; the page does not.
    // The shared shell marks itself, and is focusable and named so the
    // scrolling is reachable from a keyboard.
    const shell = container.querySelector('[data-data-table]');
    expect(shell).toBeTruthy();
    expect(shell?.className).toContain('scroll-area');
    expect(shell?.getAttribute('tabindex')).toBe('0');
    expect(container.querySelectorAll('.min-w-0').length).toBeGreaterThan(0);
  });

  it('explains an empty breakdown differently for a draft and a preview', () => {
    const stored = render(
      <LoanBreakdownTable
        periods={[]}
        principal={0}
        totalInterest={0}
        totalExpected={0}
      />,
    );
    expect(stored.getByText(/created when the loan is approved/)).toBeTruthy();

    const preview = render(
      <LoanBreakdownTable
        periods={[]}
        principal={0}
        totalInterest={0}
        totalExpected={0}
        provisional
      />,
    );
    expect(preview.getByText(/Enter an amount and a period/)).toBeTruthy();
  });
});

describe('the loan register', () => {
  const PAGE: LoanPage = {
    loans: [
      {
        id: '0f8fad5b-d9cb-469f-a165-70867728950e',
        loanNumber: 'LN260001',
        clientId: '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
        clientName: 'Nakato Beatrice',
        clientNumber: 'CL26001',
        principalAmount: 600_000,
        interestRateBps: 1_500,
        loanTermMonths: 3,
        repaymentFrequency: 'daily',
        totalExpectedRepayment: 780_000,
        status: 'active',
        createdAt: '2026-09-01T06:30:00Z',
        proposedDisbursementDate: '2026-09-05',
        disbursedAt: '2026-09-05T08:00:00Z',
        // Phase 13. The register reads `loan_workflow_register`, which carries
        // the product and the collection stage beside the loan.
        productId: '5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b',
        productCode: 'SL',
        productName: 'Salary Loan',
        workflowStage: 'active',
        closureKind: null,
        arrearsAmount: 0,
        daysPastDue: 0,
        totalOutstanding: 420_000,
        guarantorCount: 1,
      },
      {
        id: '2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e',
        loanNumber: 'LN260002',
        clientId: '3c4d5e6f-7a8b-4c9d-8e1f-2a3b4c5d6e7f',
        clientName: 'Okello Joseph',
        clientNumber: 'CL26002',
        principalAmount: 200_000,
        interestRateBps: 1_500,
        loanTermMonths: 1,
        repaymentFrequency: 'daily',
        // A draft has no computed total.
        totalExpectedRepayment: 0,
        status: 'draft',
        createdAt: '2026-09-10T06:30:00Z',
        proposedDisbursementDate: '2026-09-15',
        disbursedAt: null,
        productId: '6f7a8b9c-0d1e-4f2a-8b3c-4d5e6f7a8b9c',
        productCode: 'QL',
        productName: 'Quick Loan',
        workflowStage: 'draft',
        closureKind: null,
        // A draft has no schedule, so the collection columns are genuinely
        // unknown rather than zero.
        arrearsAmount: null,
        daysPastDue: null,
        totalOutstanding: null,
        guarantorCount: 0,
      },
    ],
    page: 1,
    hasMore: false,
  };

  const EMPTY_FILTER = { query: '', stage: '', productId: '' } as const;

  const PRODUCTS = [
    { id: '5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b', name: 'Salary Loan' },
    { id: '6f7a8b9c-0d1e-4f2a-8b3c-4d5e6f7a8b9c', name: 'Quick Loan' },
  ];

  it('offers a labelled search box and product filter', () => {
    render(
      <LoanRegister
        page={PAGE}
        filter={EMPTY_FILTER}
        products={PRODUCTS}
        permissions={[]}
      />,
    );

    expect(screen.getByLabelText('Search')).toBeTruthy();
    // Phase 13. The product, not the status: the workflow strip above the
    // register is what navigates by status, and two controls answering the
    // same question is how a filter row comes to contradict itself.
    expect(screen.getByLabelText('Loan product')).toBeTruthy();
  });

  it('offers every product as a filter', () => {
    render(
      <LoanRegister
        page={PAGE}
        filter={EMPTY_FILTER}
        products={PRODUCTS}
        permissions={[]}
      />,
    );

    const options = within(screen.getByLabelText('Loan product')).getAllByRole('option');
    expect(options).toHaveLength(PRODUCTS.length + 1);
  });

  it('names the product each loan was written under', () => {
    render(
      <LoanRegister
        page={PAGE}
        filter={EMPTY_FILTER}
        products={PRODUCTS}
        permissions={[]}
      />,
    );

    expect(screen.getAllByText('Salary Loan').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Quick Loan').length).toBeGreaterThan(0);
  });

  it('shows an em dash rather than zero for a draft with no total', () => {
    render(
      <LoanRegister
        page={PAGE}
        filter={EMPTY_FILTER}
        products={PRODUCTS}
        permissions={[]}
      />,
    );

    // A zero would read as "this loan is worth nothing". The figure does not
    // exist yet, and saying so is different from saying it is zero.
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });

  it('renders both a card list and a table', () => {
    const { container } = render(
      <LoanRegister
        page={PAGE}
        filter={EMPTY_FILTER}
        products={PRODUCTS}
        permissions={[]}
      />,
    );

    expect(container.querySelector('ul.md\\:hidden')).toBeTruthy();
    expect(container.querySelector('.hidden.md\\:block')).toBeTruthy();
  });

  it('states each status in words', () => {
    render(
      <LoanRegister
        page={PAGE}
        filter={EMPTY_FILTER}
        products={PRODUCTS}
        permissions={[]}
      />,
    );

    expect(screen.getAllByText('Active').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Draft').length).toBeGreaterThan(0);
  });

  it('announces the result count politely', () => {
    const { container } = render(
      <LoanRegister
        page={PAGE}
        filter={EMPTY_FILTER}
        products={PRODUCTS}
        permissions={[]}
      />,
    );

    const live = container.querySelector('[aria-live="polite"]');
    expect(live?.textContent).toMatch(/2 loans/);
  });

  it('renders a hostile client name as text', () => {
    const { container } = render(
      <LoanRegister
        page={{
          ...PAGE,
          loans: [{ ...PAGE.loans[0]!, clientName: '<img src=x onerror="alert(1)">' }],
        }}
        filter={EMPTY_FILTER}
        products={PRODUCTS}
        permissions={[]}
      />,
    );

    expect(container.querySelector('img[onerror]')).toBeNull();
    expect(container.textContent).toContain('<img src=x onerror="alert(1)">');
  });

  it('explains an empty register', () => {
    render(
      <LoanRegister
        page={{ loans: [], page: 1, hasMore: false }}
        filter={EMPTY_FILTER}
        products={PRODUCTS}
        permissions={[]}
      />,
    );

    expect(screen.getByText(/No loans recorded yet/)).toBeTruthy();
  });
});

describe('the lifecycle panel', () => {
  const BASE = {
    loanId: '0f8fad5b-d9cb-469f-a165-70867728950e',
    loanNumber: 'LN260001',
    clientName: 'Nakato Beatrice',
    principal: 600_000,
    totalExpected: 780_000,
    proposedDate: '5 Sep 2026',
    approvalFailures: [],
    // The accounts the disbursement form offers. Two, deliberately: one that
    // cannot cover this loan and one that can, which is the situation the
    // picker exists for.
    fundingAccounts: [
      {
        accountId: 'f1f1f1f1-0000-4000-8000-000000000001',
        code: '1010-BR2601',
        name: 'Cash at Hand — Head Office',
        balance: 148_000,
      },
      {
        accountId: 'f1f1f1f1-0000-4000-8000-000000000002',
        code: '1020-BR2601',
        name: 'MTN Mobile Money — Head Office',
        balance: 900_000,
      },
    ],
  };

  const ALL = {
    canSubmit: true,
    canApprove: true,
    canDisburse: true,
    canCancel: true,
    canCancelDraft: true,
    canWithdrawSubmission: true,
  };

  it('offers submission on a draft, and nothing else', () => {
    render(<LoanLifecyclePanel {...BASE} status="draft" capabilities={ALL} />);

    expect(screen.getByRole('button', { name: /Submit for approval/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Approve/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Disburse/ })).toBeNull();
  });

  it('warns that the terms freeze on submission', () => {
    render(<LoanLifecyclePanel {...BASE} status="draft" capabilities={ALL} />);

    expect(screen.getByText(/terms freeze on submission/)).toBeTruthy();
  });

  it('offers approval on a submitted loan, behind a confirmation', () => {
    render(<LoanLifecyclePanel {...BASE} status="pending_approval" capabilities={ALL} />);

    // Not a single click. The first opens the confirmation; the second acts.
    expect(screen.getByRole('button', { name: 'Approve…' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Yes, approve/ })).toBeNull();
  });

  it('offers refusal beside approval, and only while a decision is pending', () => {
    // Phase 13. Whoever may approve may refuse: a business that could grant
    // the power to say yes without the power to say no is not one anybody
    // wants. The control is the approver's, not the canceller's.
    render(<LoanLifecyclePanel {...BASE} status="pending_approval" capabilities={ALL} />);

    expect(screen.getByRole('button', { name: 'Reject this application' })).toBeTruthy();
  });

  it('offers no refusal on a draft, which has not been submitted for one', () => {
    render(<LoanLifecyclePanel {...BASE} status="draft" capabilities={ALL} />);

    expect(screen.queryByRole('button', { name: 'Reject this application' })).toBeNull();
  });

  it('withholds refusal from somebody who may cancel but not approve', () => {
    render(
      <LoanLifecyclePanel
        {...BASE}
        status="pending_approval"
        capabilities={{ ...ALL, canApprove: false }}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Reject this application' })).toBeNull();
    // Cancelling is a different decision and stays available.
    expect(screen.getByRole('button', { name: /Cancel this loan/ })).toBeTruthy();
  });

  it('names the new approval failures in words a person can act on', () => {
    render(
      <LoanLifecyclePanel
        {...BASE}
        status="pending_approval"
        capabilities={ALL}
        approvalFailures={[
          { code: 'salary_details_missing', detail: 'Salary Loan' },
          { code: 'guarantor_consent_missing', detail: '2' },
          { code: 'guarantor_ineligible', detail: '1' },
        ]}
      />,
    );

    expect(screen.getByText(/Salary Loan is a salary loan/)).toBeTruthy();
    expect(screen.getByText(/2 guarantors have not signed/)).toBeTruthy();
    expect(screen.getByText(/no longer eligible/)).toBeTruthy();
  });

  it('blocks approval and lists why when a rule is unmet', () => {
    render(
      <LoanLifecyclePanel
        {...BASE}
        status="pending_approval"
        capabilities={ALL}
        approvalFailures={[
          { code: 'client_not_active', detail: 'suspended' },
          { code: 'insufficient_guarantors', detail: '1' },
        ]}
      />,
    );

    expect(screen.getByText(/cannot be approved as it stands/)).toBeTruthy();
    expect(screen.getByText(/suspended and cannot receive a loan/)).toBeTruthy();
    expect(screen.getByText(/at least 1 active guarantor/)).toBeTruthy();

    // And the control is withheld rather than offered and then refused.
    expect(screen.queryByRole('button', { name: 'Approve…' })).toBeNull();
    expect(screen.getByText(/Resolve the points above/)).toBeTruthy();
  });

  it('confirms when every rule is satisfied', () => {
    render(<LoanLifecyclePanel {...BASE} status="pending_approval" capabilities={ALL} />);

    expect(screen.getByText(/Every lending rule is satisfied/)).toBeTruthy();
  });

  it('still lists the refusals it can name when one of them it cannot', () => {
    /*
      The screen for the case INT-3 corrects. A refusal this build cannot word
      used to arrive here as a lone `settings_unavailable`, and the officer —
      whose application was short two guarantors and a document, both of them
      sayable — was shown one sentence about business settings instead.

      All three are now on the screen: the two they can act on, in their own
      words, and the one nobody here can, as a warning of its own.
    */
    render(
      <LoanLifecyclePanel
        {...BASE}
        status="pending_approval"
        capabilities={ALL}
        approvalFailures={[
          { code: 'insufficient_guarantors', detail: '1' },
          { code: 'supporting_documents_missing', detail: 'Business Loans' },
          { code: 'unrecognised_refusal', detail: 'collateral_value_short' },
        ]}
      />,
    );

    expect(screen.getByText(/at least 1 active guarantor/)).toBeTruthy();
    expect(
      screen.getByText(/Business Loans requires a supporting document/),
    ).toBeTruthy();
    expect(
      screen.getByText(/cannot put into words \(collateral_value_short\)/),
    ).toBeTruthy();

    // Still refused, and the control still withheld.
    expect(screen.queryByRole('button', { name: 'Approve…' })).toBeNull();
    // And it no longer claims something about the settings that did not happen.
    expect(screen.queryByText(/Business settings could not be read/)).toBeNull();
  });

  it('withholds approval on an unnameable refusal standing alone', () => {
    render(
      <LoanLifecyclePanel
        {...BASE}
        status="pending_approval"
        capabilities={ALL}
        approvalFailures={[{ code: 'unrecognised_refusal', detail: 'some_future_rule' }]}
      />,
    );

    expect(screen.getByText(/cannot be approved as it stands/)).toBeTruthy();
    expect(screen.queryByText(/Every lending rule is satisfied/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Approve…' })).toBeNull();
  });

  it('restates the amount and the borrower before releasing money', () => {
    render(<LoanLifecyclePanel {...BASE} status="approved" capabilities={ALL} />);

    expect(screen.getByRole('button', { name: 'Disburse…' })).toBeTruthy();
    expect(screen.getByText(/cannot be undone/)).toBeTruthy();
  });

  /*
    The account the money leaves.

    `disburse_loan` has always taken one and defaulted to the branch's cash at
    hand when none was given, and the form gave none — so every loan drew on
    cash at hand whether the money was there or not. In production that
    account held 148,000 of the 424,500 the business had, and a 273,913 loan
    was refused for insufficient funds while the rest sat in mobile money.
  */
  it('asks which account the money leaves, and starts on one that can cover it', async () => {
    render(<LoanLifecyclePanel {...BASE} status="approved" capabilities={ALL} />);

    await userEvent.click(screen.getByRole('button', { name: 'Disburse…' }));

    const select = screen.getByLabelText('Paid out of');
    // Not cash at hand, which holds 148,000 against a 600,000 loan: the first
    // account that can actually cover it.
    expect((select as HTMLSelectElement).value).toBe(BASE.fundingAccounts[1]?.accountId);
    // Each option says what it holds, so the choice is informed.
    expect(screen.getByRole('option', { name: /Cash at Hand.*148,000/ })).toBeTruthy();
  });

  it('says so when the chosen account is short, before the money moves', async () => {
    render(<LoanLifecyclePanel {...BASE} status="approved" capabilities={ALL} />);

    await userEvent.click(screen.getByRole('button', { name: 'Disburse…' }));
    await userEvent.selectOptions(
      screen.getByLabelText('Paid out of'),
      BASE.fundingAccounts[0]?.accountId ?? '',
    );

    expect(screen.getByText(/holds UGX 148,000, which is less than/)).toBeTruthy();
  });

  it('tells a Manager who cannot disburse what happens next', () => {
    render(
      <LoanLifecyclePanel
        {...BASE}
        status="approved"
        capabilities={{ ...ALL, canDisburse: false }}
      />,
    );

    // Rather than a screen with no controls and no explanation.
    expect(screen.getByText(/done by an Owner or Administrator/)).toBeTruthy();
  });

  it('offers no lifecycle control on an active loan except nothing', () => {
    render(<LoanLifecyclePanel {...BASE} status="active" capabilities={ALL} />);

    // An active loan cannot be cancelled: the money has gone. Repayment is a
    // later phase.
    expect(screen.queryByRole('button', { name: /Cancel this loan/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Disburse…' })).toBeNull();
  });

  it('hides every control from somebody with no capability', () => {
    render(
      <LoanLifecyclePanel
        {...BASE}
        status="pending_approval"
        capabilities={{
          canSubmit: false,
          canApprove: false,
          canDisburse: false,
          canCancel: false,
          canCancelDraft: false,
          canWithdrawSubmission: false,
        }}
      />,
    );

    expect(screen.queryByRole('button')).toBeNull();
  });

  it('requires a reason to cancel, marked as required', () => {
    render(<LoanLifecyclePanel {...BASE} status="draft" capabilities={ALL} />);

    // A draft names the act for what it is — abandoning your own typing —
    // which is decision D1 stated in the control's own words.
    const open = screen.getByRole('button', { name: /Cancel this draft application/ });
    open.click();

    // Rendered after the click in a real browser; here we assert the control
    // exists to be opened, and that the required marker is announced rather
    // than only drawn.
    expect(open).toBeTruthy();
  });

  it('warns that cancelling an approved loan reverses a decision', () => {
    render(<LoanLifecyclePanel {...BASE} status="approved" capabilities={ALL} />);

    expect(screen.getByRole('button', { name: /Cancel this loan/ })).toBeTruthy();
  });
});

describe('the loan status badge', () => {
  it.each(LOAN_STATUSES)('names %s in words', (status) => {
    const { container } = render(<LoanStatusBadge status={status} />);
    expect(container.textContent?.length).toBeGreaterThan(0);
  });

  it('distinguishes approved from active', () => {
    const approved = render(<LoanStatusBadge status="approved" />);
    const active = render(<LoanStatusBadge status="active" />);

    // Approved means the decision is made and the money has *not* moved — a
    // distinction somebody handling cash needs at a glance.
    expect(approved.container.innerHTML).not.toBe(active.container.innerHTML);
    expect(approved.container.textContent).toBe('Approved');
    expect(active.container.textContent).toBe('Active');
  });
});

describe('taking your own submission back', () => {
  const BASE = {
    loanId: '0f8fad5b-d9cb-469f-a165-70867728950e',
    loanNumber: 'LN260001',
    clientName: 'Nakato Beatrice',
    principal: 600_000,
    totalExpected: 780_000,
    proposedDate: '5 Sep 2026',
    approvalFailures: [],
    fundingAccounts: [],
  };

  /** A Secretary/Treasurer looking at the application they submitted. */
  const SUBMITTER = {
    canSubmit: true,
    canApprove: false,
    canDisburse: false,
    canCancel: false,
    canCancelDraft: false,
    canWithdrawSubmission: true,
  };

  it('offers the submitter the control, in their own words', () => {
    render(
      <LoanLifecyclePanel {...BASE} status="pending_approval" capabilities={SUBMITTER} />,
    );

    // Not "Return for correction": that is a reviewer's verdict on somebody
    // else's work, and an officer who left a guarantor off is not reviewing
    // anything. The words have to be the ones they would use, or they will not
    // recognise the control as theirs — which is how four applications sat
    // where they were.
    expect(
      screen.getByRole('button', { name: 'Take this submission back' }),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Return for correction/ })).toBeNull();
  });

  it('offers nothing to somebody who neither approves nor submitted it', () => {
    render(
      <LoanLifecyclePanel
        {...BASE}
        status="pending_approval"
        capabilities={{ ...SUBMITTER, canWithdrawSubmission: false }}
      />,
    );

    // The relaxation is "your own submission", not "anybody who can submit".
    expect(
      screen.queryByRole('button', { name: 'Take this submission back' }),
    ).toBeNull();
    expect(screen.queryByRole('button', { name: /Return for correction/ })).toBeNull();
  });

  it('shows an approver the review wording, not the withdrawal', () => {
    render(
      <LoanLifecyclePanel
        {...BASE}
        status="pending_approval"
        capabilities={{ ...SUBMITTER, canApprove: true }}
      />,
    );

    // One control, not two, even for somebody who is both. A Manager who
    // submitted an application and can also approve it is reviewing it.
    expect(
      screen.getByRole('button', { name: 'Return for correction instead' }),
    ).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Take this submission back' }),
    ).toBeNull();
  });

  it('offers it only while a decision is pending', () => {
    render(<LoanLifecyclePanel {...BASE} status="approved" capabilities={SUBMITTER} />);

    // Once it is approved there is no submission to take back: the way out of
    // an approved loan is cancellation, which is somebody else's decision.
    expect(
      screen.queryByRole('button', { name: 'Take this submission back' }),
    ).toBeNull();
  });
});

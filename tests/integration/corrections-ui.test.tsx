/**
 * The Owner's correction screens.
 *
 * Every rule these screens describe is enforced in the database and driven as
 * real roles by `tests/db/loan-restatement-and-take-on.test.ts`. What is
 * asserted here is the part a database test cannot see: what the Owner is
 * *told* before they do something that moves a borrower's position.
 *
 *   - nothing submits until the figures add up, the schedule reconciles and
 *     the consequence has been read;
 *   - the consequence is stated in money, and says what is kept rather than
 *     implying something is deleted;
 *   - a correction shows the record it replaces beside the corrected figures,
 *     so an Owner approves a change and not a form;
 *   - the repayments already taken are offered back rather than retyped;
 *   - a record this system paid out in cash is offered one funding treatment
 *     and told why;
 *   - and a merge makes the choice of surviving record explicit.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

// `'use server'` modules reach `server-only`, which refuses to load inside a
// client-component graph. What each action does is checked in the database
// suite; what the forms hand it is checked here.
vi.mock('@/lib/corrections/actions', () => ({
  registerExistingLoanAction: vi.fn(),
  correctLoanAgreementAction: vi.fn(),
  withdrawLoanRecordAction: vi.fn(),
  mergeClientRecordsAction: vi.fn(),
}));

import {
  AgreementForm,
  type SupersededRecord,
} from '@/components/corrections/agreement-form';
import { MergeWorklist } from '@/components/corrections/merge-worklist';
import { WithdrawRecordPanel } from '@/components/corrections/withdraw-record-panel';
import type {
  CorrectionFundingAccount,
  DuplicateCandidate,
} from '@/lib/data/corrections';
import { toUgx } from '@/lib/domain/money';

const CLIENT_ID = '00000000-0000-4000-8000-00000000c001';
const OTHER_CLIENT_ID = '00000000-0000-4000-8000-00000000c002';
const LOAN_ID = '00000000-0000-4000-8000-00000000100a';
const ACCOUNT_ID = '00000000-0000-4000-8000-0000000000a1';

const TODAY = '2026-12-14';

const CLIENTS = [
  {
    id: CLIENT_ID,
    clientNumber: 'CL26044',
    fullName: 'A Borrower',
    status: 'active',
    label: 'A Borrower (CL26044)',
  },
];

const ACCOUNTS: readonly CorrectionFundingAccount[] = [
  {
    accountId: ACCOUNT_ID,
    code: '1010-BR2601',
    name: 'Cash at Hand',
    balance: toUgx(546_000),
    branchId: null,
  },
];

/** The December reconciliation's own case: 351,000 against a recorded 293,500. */
const SUPERSEDED: SupersededRecord = {
  loanId: LOAN_ID,
  loanNumber: 'LN260044',
  clientId: CLIENT_ID,
  clientLabel: 'A Borrower (CL26044)',
  status: 'active',
  principal: 255_000,
  interest: 38_500,
  total: 293_500,
  collected: 30_000,
  outstanding: 263_500,
  installmentCount: 27,
  fundingSource: 'legacy_loan_opening',
};

/** Fills the agreement in, leaving the collections and funding to the caller. */
async function enterAgreement(
  user: ReturnType<typeof userEvent.setup>,
  figures: {
    readonly reference: string;
    readonly date: string;
    readonly principal: string;
    readonly interest: string;
    readonly total: string;
    readonly daily: string;
  },
): Promise<void> {
  await user.type(screen.getByLabelText(/Source reference/), figures.reference);
  await user.type(screen.getByLabelText(/Date of the agreement/), figures.date);
  await user.type(screen.getByLabelText(/^Principal/), figures.principal);
  await user.type(screen.getByLabelText(/^Agreed interest/), figures.interest);
  await user.type(screen.getByLabelText(/^Total repayable/), figures.total);
  await user.type(screen.getByLabelText(/^Daily collection/), figures.daily);
}

describe('registering an existing running loan', () => {
  it('will not be confirmed until the agreement is complete', () => {
    render(
      <AgreementForm clients={CLIENTS} fundingAccounts={ACCOUNTS} businessDate={TODAY} />,
    );

    const review = screen.getByRole('button', { name: /Review and confirm/ });
    expect(review.hasAttribute('disabled')).toBe(true);
    expect(
      screen.getByText(/The figures must add up and the schedule must reconcile/),
    ).toBeTruthy();
  });

  it('refuses figures that do not add up, where they are typed', async () => {
    const user = userEvent.setup();

    render(
      <AgreementForm clients={CLIENTS} fundingAccounts={ACCOUNTS} businessDate={TODAY} />,
    );

    await enterAgreement(user, {
      reference: 'register:7',
      date: '2026-12-01',
      principal: '305200',
      interest: '45800',
      // 305,200 + 45,800 is 351,000, not 350,000.
      total: '350000',
      daily: '10000',
    });

    expect(screen.getByText(/The figures do not add up/)).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /Review and confirm/ }).hasAttribute('disabled'),
    ).toBe(true);
  });

  it('shows the plan the database will write, and then the consequence', async () => {
    const user = userEvent.setup();

    render(
      <AgreementForm clients={CLIENTS} fundingAccounts={ACCOUNTS} businessDate={TODAY} />,
    );

    await enterAgreement(user, {
      reference: 'register:7',
      date: '2026-12-01',
      principal: '305200',
      interest: '45800',
      total: '351000',
      daily: '10000',
    });
    await user.selectOptions(screen.getByLabelText(/^Borrower/), CLIENT_ID);

    // 351,000 at 10,000 a day: thirty-five whole days and 1,000 left over, the
    // first falling the day after the agreement.
    expect(screen.getByText('36')).toBeTruthy();
    expect(screen.getByText('2026-12-02')).toBeTruthy();
    expect(screen.getByText('2027-01-06')).toBeTruthy();

    const review = screen.getByRole('button', { name: /Review and confirm/ });
    expect(review.hasAttribute('disabled')).toBe(false);

    await user.click(review);

    expect(screen.getByText(/This puts a debt on the books/)).toBeTruthy();
    expect(screen.getByText(/36 collections and a journal entry/)).toBeTruthy();
    expect(screen.getByText(/corrected by a further correction/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Register this agreement' })).toBeTruthy();
  });

  it('asks which account the money left when it says cash already went out', async () => {
    const user = userEvent.setup();

    render(
      <AgreementForm clients={CLIENTS} fundingAccounts={ACCOUNTS} businessDate={TODAY} />,
    );

    expect(screen.queryByLabelText(/The account the money came out of/)).toBeNull();

    await user.selectOptions(
      screen.getByLabelText(/^Funding treatment/),
      'cash_already_paid_out',
    );

    expect(screen.getByLabelText(/The account the money came out of/)).toBeTruthy();
    expect(screen.getByText(/must hold it/)).toBeTruthy();
  });
});

describe('correcting a loan agreement', () => {
  it('shows the record being replaced beside the corrected figures', async () => {
    const user = userEvent.setup();

    render(
      <AgreementForm
        clients={CLIENTS}
        fundingAccounts={ACCOUNTS}
        businessDate={TODAY}
        superseded={SUPERSEDED}
        recordedCollections={[{ date: '2026-12-02', amount: 30_000 }]}
      />,
    );

    await enterAgreement(user, {
      reference: 'correct:LN260044',
      date: '2026-12-01',
      principal: '305200',
      interest: '45800',
      total: '351000',
      daily: '10000',
    });

    const table = screen.getByRole('table', {
      name: /The record being replaced against the corrected agreement/,
    });

    // Both sides of every figure, so the Owner approves a change.
    expect(within(table).getByText('LN260044 now')).toBeTruthy();
    expect(within(table).getByText('Corrected')).toBeTruthy();
    expect(within(table).getByText(/293,500/)).toBeTruthy();
    expect(within(table).getByText(/351,000/)).toBeTruthy();
  });

  it('offers the repayments already taken rather than asking for them again', () => {
    render(
      <AgreementForm
        clients={CLIENTS}
        fundingAccounts={ACCOUNTS}
        businessDate={TODAY}
        superseded={SUPERSEDED}
        recordedCollections={[
          { date: '2026-12-02', amount: 30_000 },
          { date: '2026-12-05', amount: 30_000 },
        ]}
      />,
    );

    expect(screen.getByLabelText(/^Collection 1 — date/).getAttribute('value')).toBe(
      '2026-12-02',
    );
    expect(screen.getAllByLabelText(/^Amount/)[0]?.getAttribute('value')).toBe('30000');
    expect(screen.getAllByLabelText(/^Amount/)).toHaveLength(2);
    expect(screen.getByText(/none is dropped/)).toBeTruthy();
  });

  it('keeps the borrower fixed, because a correction cannot move a loan', () => {
    render(
      <AgreementForm
        clients={CLIENTS}
        fundingAccounts={ACCOUNTS}
        businessDate={TODAY}
        superseded={SUPERSEDED}
      />,
    );

    expect(screen.queryByLabelText(/^Borrower/)).toBeNull();
    expect(screen.getByText('A Borrower (CL26044)')).toBeTruthy();
    expect(screen.getByText(/cannot move a loan to somebody else/)).toBeTruthy();
  });

  it('offers one funding treatment where this system paid the cash out', () => {
    render(
      <AgreementForm
        clients={CLIENTS}
        fundingAccounts={ACCOUNTS}
        businessDate={TODAY}
        superseded={{ ...SUPERSEDED, fundingSource: 'loan_disbursement' }}
      />,
    );

    expect(screen.queryByLabelText(/^Funding treatment/)).toBeNull();
    expect(screen.getByText(/cannot be paid out again/)).toBeTruthy();
    expect(screen.getAllByText(/restatement clearing account/).length).toBeGreaterThan(0);
  });

  it('says what is withdrawn, and that nothing is deleted', async () => {
    const user = userEvent.setup();

    render(
      <AgreementForm
        clients={CLIENTS}
        fundingAccounts={ACCOUNTS}
        businessDate={TODAY}
        superseded={SUPERSEDED}
        recordedCollections={[{ date: '2026-12-02', amount: 30_000 }]}
      />,
    );

    await enterAgreement(user, {
      reference: 'correct:LN260044',
      date: '2026-12-01',
      principal: '305200',
      interest: '45800',
      total: '351000',
      daily: '10000',
    });
    await user.type(
      screen.getByLabelText(/^Reason for the correction/),
      'The register recorded the wrong total.',
    );

    await user.click(screen.getByRole('button', { name: /Review and confirm/ }));

    expect(
      screen.getByText(/This withdraws a record and writes another, together/),
    ).toBeTruthy();
    expect(screen.getByText(/stays readable with its/)).toBeTruthy();
    expect(screen.getByText(/Nothing is deleted/)).toBeTruthy();
    expect(
      screen.getByRole('button', {
        name: /Withdraw LN260044 and write the corrected agreement/,
      }),
    ).toBeTruthy();
  });
});

describe('withdrawing a record', () => {
  it('does not look like a delete, and offers the correction instead', () => {
    render(
      <WithdrawRecordPanel
        loanId={LOAN_ID}
        loanNumber="LN260044"
        outstanding={263_500}
        collected={30_000}
        correctHref="/loans/x/correct"
      />,
    );

    expect(
      screen.getByText(/The record is kept in full and marked withdrawn/),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: /correct the agreement/ })).toBeTruthy();
    expect(screen.queryByLabelText(/Why this record is being withdrawn/)).toBeNull();
  });

  it('spells out what comes off the books and what stays', async () => {
    const user = userEvent.setup();

    render(
      <WithdrawRecordPanel
        loanId={LOAN_ID}
        loanNumber="LN260044"
        outstanding={263_500}
        collected={30_000}
        correctHref="/loans/x/correct"
      />,
    );

    await user.click(screen.getByRole('button', { name: /Withdraw…/ }));

    expect(screen.getByText(/This takes a debt off the books/)).toBeTruthy();
    expect(screen.getByText(/263,500/)).toBeTruthy();
    expect(
      screen.getByText(/No payment is reversed and no money is returned/),
    ).toBeTruthy();
    expect(screen.getByText(/the borrower will have no live agreement/i)).toBeTruthy();
    expect(screen.getByLabelText(/Why this record is being withdrawn/)).toBeTruthy();
  });
});

describe('merging two records of one borrower', () => {
  const candidate: DuplicateCandidate = {
    leftClientId: CLIENT_ID,
    leftClientNumber: 'CL26041',
    leftFullName: 'A Borrower',
    rightClientId: OTHER_CLIENT_ID,
    rightClientNumber: 'CL26048',
    rightFullName: 'A  Borrower',
    sharesNin: false,
    sharesPhone: true,
    nameSimilarity: 0.84,
    score: 0.84,
  };

  it('says nothing was found rather than showing an empty table', () => {
    render(<MergeWorklist candidates={[]} />);

    expect(screen.getByText('No possible duplicates')).toBeTruthy();
  });

  it('makes the surviving record an explicit choice', async () => {
    const user = userEvent.setup();

    render(<MergeWorklist candidates={[candidate]} />);

    expect(screen.getByText(/Choose which record is kept/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Review and confirm/ })).toBeNull();

    await user.click(screen.getAllByRole('button', { name: 'Keep this record' })[0]!);

    expect(screen.getByText(/, merging/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Review and confirm/ })).toBeTruthy();
  });

  it('warns that a differing identification number will refuse the merge', () => {
    render(<MergeWorklist candidates={[candidate]} />);

    expect(screen.getByText(/do not share an identification number/)).toBeTruthy();
    expect(screen.getByText(/cannot be edited afterwards/)).toBeTruthy();
  });

  it('says what moves, what is archived, and that it cannot be undone', async () => {
    const user = userEvent.setup();

    render(<MergeWorklist candidates={[candidate]} />);

    await user.click(screen.getAllByRole('button', { name: 'Keep this record' })[0]!);
    await user.click(screen.getByRole('button', { name: /Review and confirm/ }));

    expect(screen.getByText(/This makes two records one/)).toBeTruthy();
    expect(screen.getByText(/moves onto CL26041/)).toBeTruthy();
    expect(screen.getByText(/CL26048 is archived/)).toBeTruthy();
    expect(screen.getByText(/cannot be undone/)).toBeTruthy();
    expect(screen.getByLabelText(/Why these are one borrower/)).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Merge CL26048 into CL26041' }),
    ).toBeTruthy();
  });
});

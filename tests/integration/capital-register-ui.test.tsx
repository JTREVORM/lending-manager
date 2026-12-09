import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { CapitalRegister } from '@/components/finance/capital-register';
import {
  type CapitalFundingRow,
  type CapitalPosition,
  type LedgerAccountOption,
} from '@/lib/domain/finance';
import { toUgx } from '@/lib/domain/money';

/**
 * The capital register's two gates.
 *
 * ## What this protects
 *
 * The client runs POLYTOS with one Owner. `capital:verify` and
 * `capital:reverse` are the Owner's alone, so the register's old rule —
 * withhold every control on the viewer's own row — meant the only Owner could
 * record capital and never post it, and could never correct a posted entry.
 * The screen was not wrong to withhold a button the database would refuse;
 * what changed is that the database no longer refuses it when nobody else
 * holds the capability (`capital_sole_authorized_officer()`, migration
 * `20261209000100`).
 *
 * So the register now asks two questions rather than one: is this the
 * viewer's own work, and could anybody else have checked it. These tests pin
 * both answers, in both directions, because getting either wrong is invisible
 * — a withheld control looks like a considered decision, and an offered one
 * that the database refuses looks like a broken button.
 *
 * The browser suite drives the same rule end to end
 * (`tests/e2e/specs/phase5-capital.write.spec.ts`, scenario 15) and the
 * database suite proves the refusal itself
 * (`tests/db/capital-funding.test.ts`). This file is the cheap, deterministic
 * statement of which control the screen renders, which neither of those can
 * make for both staffing situations in one run.
 */

vi.mock('next/navigation', () => ({
  usePathname: () => '/finance/capital',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

// The register's client half imports the server actions, which import
// `server-only`. The forms under test are rendered for their controls and
// their prose, not for what the actions do — those have their own tests and a
// browser suite that drives them for real.
vi.mock('@/lib/finance/actions', () => ({
  recordCapitalFundingAction: vi.fn(),
  rejectCapitalFundingAction: vi.fn(),
  reverseCapitalFundingAction: vi.fn(),
  verifyCapitalFundingAction: vi.fn(),
}));

const VIEWER = '11111111-1111-4111-8111-111111111111';
const COLLEAGUE = '22222222-2222-4222-8222-222222222222';

const POSITION: CapitalPosition = {
  equity: toUgx(0),
  borrowings: toUgx(0),
  total: toUgx(0),
  awaitingVerification: 0,
};

const ACCOUNTS: readonly LedgerAccountOption[] = [
  { id: 'acc-bank', code: '1020', name: 'Bank', cashKind: 'bank' },
];

function funding(overrides: Partial<CapitalFundingRow> = {}): CapitalFundingRow {
  return {
    fundingId: 'f-1',
    fundingNumber: 'CF2600001',
    branchId: 'b-1',
    branchCode: 'HQ',
    branchName: 'Head Office',
    fundingKind: 'equity',
    amount: toUgx(500_000),
    funderName: 'Nalubega Sarah Kiwanuka',
    interestRateBps: null,
    repaymentDueOn: null,
    fundedOn: '2026-11-08',
    evidenceKind: 'bank_transfer',
    evidenceReference: 'EFT-1',
    description: null,
    status: 'submitted',
    destinationAccountCode: '1020',
    destinationAccountName: 'Bank',
    capitalAccountCode: '3000',
    capitalAccountName: 'Owner Capital',
    recordedByLabel: 'The Owner',
    recordedBy: VIEWER,
    recordedAt: '2026-11-08T08:00:00Z',
    verifiedByLabel: null,
    verifiedBy: null,
    verifiedAt: null,
    verificationNote: null,
    rejectedByLabel: null,
    rejectionReason: null,
    reversedByLabel: null,
    reversalReason: null,
    journalEntryNumber: null,
    journalEntryDate: null,
    ...overrides,
  };
}

/** The register, with only the gates under test varying. */
function renderRegister(options: {
  readonly fundings: readonly CapitalFundingRow[];
  readonly canSelfVerify: boolean;
  readonly canSelfReverse: boolean;
}): void {
  render(
    <CapitalRegister
      fundings={options.fundings}
      position={POSITION}
      destinations={ACCOUNTS}
      equityAccounts={ACCOUNTS}
      borrowingAccounts={ACCOUNTS}
      canRecord={false}
      canVerify
      canReverse
      canSelfVerify={options.canSelfVerify}
      canSelfReverse={options.canSelfReverse}
      viewerProfileId={VIEWER}
    />,
  );
}

describe('the capital register decides who may check an entry', () => {
  it('offers the sole authorized officer the control on their own entry', () => {
    renderRegister({
      fundings: [funding()],
      canSelfVerify: true,
      canSelfReverse: true,
    });

    // The control the one-Owner business could not reach. Offered because the
    // database will now accept it, and said in words so the Owner knows it is
    // theirs rather than wondering who is meant to press it.
    expect(screen.getByRole('button', { name: /Verify and post/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Reject$/ })).toBeTruthy();
    expect(screen.getByText(/you are the only officer who can confirm it/i)).toBeTruthy();
  });

  it('withholds it, with the reason, when a colleague could check it', () => {
    renderRegister({
      fundings: [funding()],
      canSelfVerify: false,
      canSelfReverse: false,
    });

    // The separation of duties, unchanged for a business that can staff it.
    expect(screen.queryByRole('button', { name: /Verify and post/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Reject$/ })).toBeNull();
    expect(
      screen.getByText(/You recorded this entry and another Owner or Administrator/i),
    ).toBeTruthy();
  });

  it("always offers the control on somebody else's entry", () => {
    // The ordinary two-officer path, and the assertion that `canSelfVerify`
    // gates the viewer's *own* row and nothing else.
    renderRegister({
      fundings: [funding({ recordedBy: COLLEAGUE, recordedByLabel: 'The Manager' })],
      canSelfVerify: false,
      canSelfReverse: false,
    });

    expect(screen.getByRole('button', { name: /Verify and post/i })).toBeTruthy();
    expect(
      screen.getByText(/Check the amount and the evidence before posting it/i),
    ).toBeTruthy();
  });

  it('lets the sole Owner reverse what they posted, and otherwise does not', () => {
    const posted = funding({
      status: 'verified',
      verifiedBy: VIEWER,
      verifiedByLabel: 'The Owner',
      verifiedAt: '2026-11-09T08:00:00Z',
      journalEntryNumber: 'JE2600001',
      journalEntryDate: '2026-11-09',
    });

    // `capital:reverse` is the Owner's alone and a posted entry is always
    // verified by a holder of `capital:verify`, which is also the Owner's
    // alone — so in a one-Owner business every posted capital entry was
    // irreversible. This is the correction route, open.
    renderRegister({ fundings: [posted], canSelfVerify: true, canSelfReverse: true });
    expect(screen.getByRole('button', { name: /^Reverse$/ })).toBeTruthy();
  });

  it('offers no acknowledgement checkbox, and says who confirms', () => {
    // Requirement 2. The form used to put a warning and an acknowledgement
    // checkbox in front of the submit button whenever nobody else held
    // `capital:verify`: the entry could then be neither verified nor rejected
    // by anybody, and the form made the operator agree to that before it
    // would accept one. It also disabled the button until they did. The
    // database no longer produces that dead end, so the warning and the
    // checkbox are gone and what is said instead is which step comes next.
    render(
      <CapitalRegister
        fundings={[]}
        position={POSITION}
        destinations={ACCOUNTS}
        equityAccounts={ACCOUNTS}
        borrowingAccounts={ACCOUNTS}
        canRecord
        canVerify
        canReverse
        canSelfVerify
        canSelfReverse
        viewerProfileId={VIEWER}
      />,
    );

    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByText(/Nobody could verify this entry yet/i)).toBeNull();
    expect(screen.getByText(/You confirm this one yourself/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Record capital$/ })).not.toHaveProperty(
      'disabled',
      true,
    );
  });

  it('withholds the reversal from the officer who posted it when another Owner exists', () => {
    const posted = funding({
      status: 'verified',
      verifiedBy: VIEWER,
      verifiedByLabel: 'The Owner',
      verifiedAt: '2026-11-09T08:00:00Z',
      journalEntryNumber: 'JE2600001',
      journalEntryDate: '2026-11-09',
    });

    renderRegister({ fundings: [posted], canSelfVerify: false, canSelfReverse: false });

    expect(screen.queryByRole('button', { name: /^Reverse$/ })).toBeNull();
    expect(
      screen.getByText(/You verified this entry and another Owner can reverse it/i),
    ).toBeTruthy();
  });
});

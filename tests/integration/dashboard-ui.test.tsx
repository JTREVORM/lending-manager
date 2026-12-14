import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { CollectionSheet } from '@/components/dashboard/collection-sheet';
import { ExecutiveCards } from '@/components/dashboard/executive-cards';
import { LoanActivity } from '@/components/dashboard/loan-activity';
import { PortfolioCards } from '@/components/dashboard/portfolio-cards';
import { RecentPayments } from '@/components/dashboard/recent-payments';
import { TodayCards } from '@/components/dashboard/today-cards';
import { UpcomingCollections } from '@/components/dashboard/upcoming-collections';
import { StatCard } from '@/components/reports/stat-card';
import { toBusinessDate } from '@/lib/domain/datetime';
import { toUgx } from '@/lib/domain/money';
import { METRIC_DEFINITIONS } from '@/lib/domain/reporting';
import type { LendingFundsPosition } from '@/lib/domain/funds';
import type {
  CollectionSheetRow,
  CollectionSummary,
  LoanActivityRow,
  PortfolioSummary,
  RecentPayment,
  UpcomingCollection,
} from '@/lib/data/dashboard';
import { getByCompositeText } from '../helpers/text';

/**
 * The Phase 8 dashboards.
 *
 * ## What these assertions are for
 *
 * A dashboard that looks good and shows the wrong financial number is a
 * financial defect, and the ways that happens are specific:
 *
 *   - a figure with a three-word label and no stated meaning, which two people
 *     then act on for different reasons;
 *   - "expected minus collected" presented as what remains, which it is not;
 *   - a method split described as a cash position the system cannot support;
 *   - interest called profit;
 *   - a reversed payment shown as money in hand;
 *   - a prepaid collection listed as due;
 *   - a blank card where a query failed, indistinguishable from a true zero.
 *
 * Each has a test below. Where a figure is rendered, the value asserted is the
 * one passed in — these components display, they do not compute, and a test
 * that recomputed the expectation would be checking the wrong thing.
 */

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const TIMEZONE = 'Africa/Kampala';

const collectionSummary: CollectionSummary = {
  businessDate: toBusinessDate('2026-10-04'),
  expectedToday: toUgx(120_000),
  remainingToday: toUgx(40_000),
  loansDueToday: 30,
  clientsDueToday: 28,
  loansSettledToday: 20,
  collectedToday: toUgx(95_000),
  paymentsToday: 22,
  clientsPayingToday: 21,
  // Phase 7 §10: the split is rows, in the register's order, and sums to
  // `collectedToday`. `bank` is deliberately absent rather than zero — the
  // view emits no row for a channel nobody used today, and the tiles must
  // cope with that rather than assume four.
  byMethod: [
    { code: 'cash', name: 'Cash', amount: toUgx(60_000), payments: 14 },
    {
      code: 'mtn_mobile_money',
      name: 'MTN Mobile Money',
      amount: toUgx(25_000),
      payments: 6,
    },
    { code: 'airtel_money', name: 'Airtel Money', amount: toUgx(10_000), payments: 2 },
  ],
  principalCollected: toUgx(76_000),
  interestCollected: toUgx(15_000),
  penaltyCollected: toUgx(4_000),
  reversedTodayAmount: toUgx(8_000),
  reversedTodayCount: 1,
};

const portfolioSummary: PortfolioSummary = {
  businessDate: toBusinessDate('2026-10-04'),
  totalClients: 140,
  activeClients: 120,
  inactiveClients: 10,
  suspendedClients: 4,
  blacklistedClients: 3,
  archivedClients: 3,
  clientsWithActiveLoan: 90,
  loansTotal: 210,
  loansDraft: 4,
  loansPendingApproval: 2,
  loansApproved: 1,
  loansActive: 95,
  loansCleared: 100,
  loansCancelled: 8,
  principalDisbursed: toUgx(180_000_000),
  contractualInterest: toUgx(45_000_000),
  contractualExpected: toUgx(225_000_000),
  contractCollected: toUgx(150_000_000),
  principalCollected: toUgx(120_000_000),
  interestCollected: toUgx(30_000_000),
  penaltyCollected: toUgx(1_500_000),
  totalCollected: toUgx(151_500_000),
  postedPaymentTotal: toUgx(151_500_000),
  contractualOutstanding: toUgx(75_000_000),
  principalOutstanding: toUgx(60_000_000),
  interestOutstanding: toUgx(15_000_000),
  penaltyAssessed: toUgx(4_000_000),
  penaltyOutstanding: toUgx(2_500_000),
  totalOutstanding: toUgx(77_500_000),
  byState: {
    current: 60,
    due_today: 8,
    in_arrears: 14,
    grace_period: 5,
    expired_unpaid: 3,
    penalty_due: 5,
    cleared: 100,
  },
  loansWithSchedule: 195,
  loansWithArrears: 27,
  loansPenalised: 5,
  loansPenaltyPending: 3,
  arrearsTotal: toUgx(6_400_000),
  dueTodayTotal: toUgx(40_000),
  currentDueTotal: toUgx(6_440_000),
};

/**
 * A funds position whose three figures are deliberately distinct, so a card
 * that showed the wrong one of them would fail rather than coincide.
 */
const lendingFunds: LendingFundsPosition = {
  ledgerBalance: toUgx(8_000_000),
  awaitingConfirmation: toUgx(1_200_000),
  availableForLending: toUgx(6_800_000),
  receiptsAwaitingConfirmation: 2,
  accountsCounted: 4,
};

const sheetRow = (overrides: Partial<CollectionSheetRow> = {}): CollectionSheetRow => ({
  loanId: 'loan-1',
  loanNumber: 'LN-2026-00001',
  loanStatus: 'active',
  clientId: 'client-1',
  clientNumber: 'CL-2026-00001',
  clientName: 'Nakimuli Zainabu',
  clientPhone: '+256700000001',
  installmentNumber: 7,
  scheduledAmount: toUgx(4_000),
  expectedToday: toUgx(4_000),
  collectedToday: toUgx(0),
  paymentsToday: 0,
  remainingToday: toUgx(4_000),
  arrearsAmount: toUgx(8_000),
  currentDue: toUgx(12_000),
  totalOutstanding: toUgx(96_000),
  daysPastDue: 6,
  missedInstallmentCount: 2,
  state: 'in_arrears',
  collectionStatus: 'unpaid',
  ...overrides,
});

// ===========================================================================
describe('a stat card', () => {
  it('shows the value it is given, unchanged', () => {
    render(
      <StatCard label="Collected today" value="UGX 95,000" metric="collected_today" />,
    );

    expect(screen.getByText('UGX 95,000')).toBeInTheDocument();
  });

  it('keeps the definition in the card, behind an info control', () => {
    // A definition nobody can reach is a definition nobody agrees on. It is
    // no longer *printed* under the figure — that turned a dashboard into a
    // page of documentation — but it is still in the card, still in the
    // accessibility tree, and still one press away.
    render(<StatCard label="Total collected" value="UGX 10" metric="total_collected" />);

    expect(
      screen.getByText(METRIC_DEFINITIONS.total_collected.definition),
    ).toBeInTheDocument();

    const info = screen.getByRole('button', { name: /what total collected means/i });
    expect(info).toHaveAttribute('aria-expanded', 'false');
    expect(info).toHaveAttribute(
      'aria-controls',
      screen.getByText(METRIC_DEFINITIONS.total_collected.definition).id,
    );
  });

  it('shows the definition when the info control is pressed', async () => {
    const user = userEvent.setup();
    render(<StatCard label="Total collected" value="UGX 10" metric="total_collected" />);

    const info = screen.getByRole('button', { name: /what total collected means/i });
    await user.click(info);

    expect(info).toHaveAttribute('aria-expanded', 'true');
    // One copy of the sentence, whether it is open or shut: two would mean a
    // screen reader hearing it twice.
    expect(
      screen.getAllByText(METRIC_DEFINITIONS.total_collected.definition),
    ).toHaveLength(1);
    expect(
      screen.getByText(METRIC_DEFINITIONS.total_collected.definition).className,
    ).not.toContain('sr-only');

    await user.click(info);
    expect(info).toHaveAttribute('aria-expanded', 'false');
  });

  it('keeps the info control outside a linked card anchor', () => {
    // A `<button>` inside an `<a>` is invalid, and a press on it would open
    // the definition *and* navigate away from the card being asked about.
    render(
      <StatCard
        label="Arrears"
        value="UGX 1"
        definition="What is past due."
        href="/overdue"
      />,
    );

    const link = screen.getByRole('link');
    const info = screen.getByRole('button', { name: /what arrears means/i });
    expect(link.contains(info)).toBe(false);
  });

  it('holds one figure, one supporting line, and no paragraph', () => {
    // The shape of the card is the point of the simplification pass: a
    // title, a figure, and at most one short line under it.
    render(
      <StatCard
        label="Principal disbursed"
        value="UGX 26,500,000"
        secondary="26 loans paid out"
        metric="principal_disbursed"
      />,
    );

    expect(screen.getByText('Principal disbursed')).toBeInTheDocument();
    expect(screen.getByText('UGX 26,500,000')).toBeInTheDocument();
    expect(screen.getByText('26 loans paid out')).toBeInTheDocument();

    // The definition is present but not laid out — it carries `sr-only`
    // until the control is pressed, so it occupies no height in the card.
    expect(
      screen.getByText(METRIC_DEFINITIONS.principal_disbursed.definition).className,
    ).toContain('sr-only');
  });

  it('becomes a real link when it leads somewhere', () => {
    // A div with an onClick would look identical and be unusable by keyboard.
    render(<StatCard label="Arrears" value="UGX 1" definition="x" href="/overdue" />);

    expect(screen.getByRole('link')).toHaveAttribute('href', '/overdue');
  });

  it('is not a link when it leads nowhere', () => {
    render(<StatCard label="Arrears" value="UGX 1" definition="x" />);

    expect(screen.queryByRole('link')).toBeNull();
  });
});

// ===========================================================================
describe("today's figures", () => {
  it('shows the three figures it is given', () => {
    render(<TodayCards summary={collectionSummary} canSeeMethods />);

    expect(screen.getAllByText('UGX 120,000').length).toBeGreaterThan(0);
    expect(screen.getAllByText('UGX 95,000').length).toBeGreaterThan(0);
    expect(screen.getAllByText('UGX 40,000').length).toBeGreaterThan(0);
  });

  it('says in words that expected minus collected is not what remains', () => {
    // 120,000 − 95,000 is 25,000, and what remains is 40,000, because money
    // taken today may have settled an older collection. A screen that implied
    // the subtraction would be inventing a relationship the ledger has not.
    render(<TodayCards summary={collectionSummary} canSeeMethods />);

    expect(
      screen.getByText(/expected minus collected is not the same as still due today/i),
    ).toBeInTheDocument();
  });

  it('labels the method figures as received, never as a position', () => {
    render(<TodayCards summary={collectionSummary} canSeeMethods />);

    // Phase 7 §10: a tile per registered channel, labelled from the
    // register's own name, so the labels are whatever the business configured
    // and this test reads them off the fixture rather than naming four.
    for (const method of collectionSummary.byMethod) {
      expect(screen.getByText(`${method.name} received`)).toBeInTheDocument();
    }

    // And a channel that took nothing today has no tile at all. `bank` is
    // absent from the fixture for exactly this reason.
    expect(screen.queryByText('Bank transfer received')).not.toBeInTheDocument();

    // The phrases a dashboard must never *assert* about a receipts figure.
    // Where they appear at all they appear denied — "never balances", "not
    // the Cash at Hand balance" — which is the honest way to head off the
    // reading somebody would otherwise bring to one.
    //
    // Phase 10 changed only what follows the denial. The balances are real
    // now, so the text names where they live rather than claiming they are
    // not tracked.
    const text = document.body.textContent ?? '';
    for (const claim of ['cash at hand', 'cash at bank', 'wallet balance']) {
      if (!text.toLowerCase().includes(claim)) continue;
      expect(text).toMatch(new RegExp(`not\\s+(a\\s+|the\\s+)?${claim}`, 'i'));
    }
    expect(text).not.toMatch(/\bfloat\b/i);
  });

  it('withholds the method split from a role that may not see it', () => {
    // Not hidden in the markup — the page does not fetch it and does not
    // render it, which is the difference between a presentation decision and
    // a leak somebody finds by reading the HTML.
    render(<TodayCards summary={collectionSummary} canSeeMethods={false} />);

    expect(screen.queryByText('Cash received')).toBeNull();
    expect(screen.queryByText('MTN received')).toBeNull();
  });

  it('shows reversals as their own figure when there are any', () => {
    render(<TodayCards summary={collectionSummary} canSeeMethods />);

    expect(screen.getByText('Reversed today')).toBeInTheDocument();
    expect(screen.getByText('UGX 8,000')).toBeInTheDocument();
  });

  it('does not show a reversal card on a day with none', () => {
    render(
      <TodayCards
        summary={{
          ...collectionSummary,
          reversedTodayCount: 0,
          reversedTodayAmount: toUgx(0),
        }}
        canSeeMethods
      />,
    );

    expect(screen.queryByText('Reversed today')).toBeNull();
  });
});

// ===========================================================================
describe('the loan book', () => {
  it('keeps the delinquency breakdown summing to the disbursed book', () => {
    // The seven states are mutually exclusive, and the screen states the
    // arithmetic so a reader can check it rather than trust it.
    render(<PortfolioCards summary={portfolioSummary} canSeeReports />);

    const sum = Object.values(portfolioSummary.byState).reduce((a, b) => a + b, 0);
    expect(sum).toBe(portfolioSummary.loansWithSchedule);
    expect(screen.getByText(/add up to the 195 disbursed loans/i)).toBeInTheDocument();
  });

  it('shows lifecycle counts and delinquency counts under separate headings', () => {
    // A penalised loan is active *and* penalty_due. Adding the families
    // together double-counts, so they never appear in one list.
    render(<PortfolioCards summary={portfolioSummary} canSeeReports />);

    expect(screen.getByRole('heading', { name: 'The loan book' })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /disbursed loans by status/i }),
    ).toBeInTheDocument();
    expect(screen.getByText('Active loans')).toBeInTheDocument();
  });

  it('says that a penalised loan is still an active loan', () => {
    render(<PortfolioCards summary={portfolioSummary} canSeeReports />);

    expect(
      screen.getByText(METRIC_DEFINITIONS.loans_active.definition),
    ).toBeInTheDocument();
  });

  it('says which arrears count overlaps the others', () => {
    // 14 loans are in the `in_arrears` state but 27 have a past-due amount,
    // because a loan in grace or already charged usually has arrears too.
    // Adding the two would claim 41 loans out of 195.
    render(<PortfolioCards summary={portfolioSummary} canSeeReports />);

    expect(screen.getByText(/27 loans have a past-due amount/i)).toBeInTheDocument();
    expect(screen.getByText(/overlaps/i)).toBeInTheDocument();
  });

  it('separates charges raised from charges unpaid', () => {
    render(<PortfolioCards summary={portfolioSummary} canSeeReports />);

    expect(screen.getByText('Penalties charged')).toBeInTheDocument();
    expect(screen.getByText('Penalties unpaid')).toBeInTheDocument();
    expect(screen.getByText('UGX 4,000,000')).toBeInTheDocument();
    expect(screen.getByText('UGX 2,500,000')).toBeInTheDocument();
  });

  it('links a state to the report filtered on it, when reports are available', () => {
    render(<PortfolioCards summary={portfolioSummary} canSeeReports />);

    const links = screen.getAllByRole('link').map((link) => link.getAttribute('href'));
    expect(links).toContain('/reports/loans?state=penalty_due');
    expect(links).toContain('/reports/loans?status=active');
  });

  it('drops the report links for a role that cannot open them', () => {
    render(<PortfolioCards summary={portfolioSummary} canSeeReports={false} />);

    const links = screen.getAllByRole('link').map((link) => link.getAttribute('href'));
    expect(links.some((href) => href?.startsWith('/reports'))).toBe(false);
  });
});

// ===========================================================================
describe('the business summary', () => {
  it('never calls interest profit', () => {
    render(<ExecutiveCards summary={portfolioSummary} />);

    const text = document.body.textContent ?? '';
    expect(text).toMatch(/Interest collected/);
    expect(text).not.toMatch(/\brevenue\b/i);
    expect(text).not.toMatch(/\bearnings\b/i);

    // "Profit" appears only to deny it: every occurrence is negated.
    for (const match of text.matchAll(/.{0,40}profit/gi)) {
      expect(match[0]).toMatch(/\bnot\b|\bneither\b|\bnever\b|\bno\b/i);
    }
  });

  it('says plainly that the figures are not profit', () => {
    render(<ExecutiveCards summary={portfolioSummary} />);

    expect(
      screen.getByText(/Neither is profit — this system records no costs/i),
    ).toBeInTheDocument();
  });

  it('shows interest charged beside interest collected', () => {
    // They are rarely equal and the difference is meaningful, so neither
    // stands in for the other. Charged is a headline card and collected is in
    // the group below it; what matters is that both are on the screen, each
    // once, so neither amount appears twice under two labels.
    render(<ExecutiveCards summary={portfolioSummary} />);

    expect(screen.getByText('Total interest charged')).toBeInTheDocument();
    expect(screen.getByText('Interest collected')).toBeInTheDocument();
    expect(screen.getByText('UGX 45,000,000')).toBeInTheDocument();
    expect(screen.getByText('UGX 30,000,000')).toBeInTheDocument();
  });

  it('shows penalty charged beside penalty collected', () => {
    render(<ExecutiveCards summary={portfolioSummary} />);

    expect(screen.getByText('Penalty collected')).toBeInTheDocument();
    expect(screen.getByText(/UGX 4,000,000 charged/)).toBeInTheDocument();
  });

  it('says that reversed payments are excluded from what was collected', () => {
    render(<ExecutiveCards summary={portfolioSummary} />);

    expect(screen.getByText('Reversed payments excluded')).toBeInTheDocument();
  });

  /**
   * The Owner could not see how principal disbursed, total collected and the
   * outstanding balance related to one another. The answer is the order and
   * the two cards between them, so the order is asserted rather than left to
   * whoever next edits the file.
   */
  it('puts the seven business figures in the order the money moves', () => {
    render(
      <ExecutiveCards
        summary={portfolioSummary}
        funds={lendingFunds}
        totalExpenses={toUgx(12_000_000)}
      />,
    );

    const labels = screen
      .getAllByText(
        /^(Principal disbursed|Total interest charged|Total expected repayment|Total collected|Total outstanding balance|Available lending funds|Total expenses)$/,
      )
      .map((node) => node.textContent);

    expect(labels).toEqual([
      'Principal disbursed',
      'Total interest charged',
      'Total expected repayment',
      'Total collected',
      'Total outstanding balance',
      'Available lending funds',
      'Total expenses',
    ]);
  });

  it('never calls the outstanding balance a portfolio', () => {
    // The Owner's own words. "Outstanding portfolio" invited the reading that
    // it was a valuation of the book rather than what borrowers owe.
    render(<ExecutiveCards summary={portfolioSummary} />);

    expect(document.body.textContent ?? '').not.toMatch(/outstanding portfolio/i);
  });

  it('shows expected repayment as principal plus interest', () => {
    render(<ExecutiveCards summary={portfolioSummary} />);

    // 180,000,000 + 45,000,000. The figure is the view's own column; what is
    // asserted here is that the card shown is that column and says what it is.
    expect(screen.getByText('Total expected repayment')).toBeInTheDocument();
    expect(screen.getByText('UGX 225,000,000')).toBeInTheDocument();
    expect(screen.getByText('Principal plus interest')).toBeInTheDocument();
  });

  it('breaks the outstanding balance into principal, interest and penalties', () => {
    render(<ExecutiveCards summary={portfolioSummary} />);

    const heading = screen.getByText(/Total outstanding balance, broken down/);
    expect(heading).toBeInTheDocument();

    expect(screen.getByText('Outstanding principal')).toBeInTheDocument();
    expect(screen.getByText('UGX 60,000,000')).toBeInTheDocument();
    expect(screen.getByText('Outstanding interest')).toBeInTheDocument();
    expect(screen.getByText('UGX 15,000,000')).toBeInTheDocument();
    expect(screen.getByText('Outstanding penalties')).toBeInTheDocument();
    expect(screen.getByText('UGX 2,500,000')).toBeInTheDocument();

    // And states the total the three come to, so a reader is not left adding
    // three cards up to find out whether they do.
    expect(
      getByCompositeText(/Principal, interest and penalties come to UGX 77,500,000/),
    ).toBeInTheDocument();
  });

  it('shows how much of what is owed has been repaid, as a proportion', () => {
    render(<ExecutiveCards summary={portfolioSummary} />);

    // 151,500,000 collected of 229,000,000 collected-and-owed is 66%.
    expect(screen.getByText('66% collected')).toBeInTheDocument();
    expect(getByCompositeText(/34% remaining/)).toBeInTheDocument();

    const bar = screen.getByRole('img', { name: /66% collected/ });
    expect(bar).toHaveAccessibleName(/UGX 151,500,000/);
    expect(bar).toHaveAccessibleName(/34% remaining/);
    expect(bar).toHaveAccessibleName(/UGX 77,500,000 still owed/);
  });

  it('shows no repayment bar for a book with nothing lent and nothing owed', () => {
    // A full bar and an empty bar are both answers to a question that does
    // not apply.
    render(
      <ExecutiveCards
        summary={{
          ...portfolioSummary,
          totalCollected: toUgx(0),
          totalOutstanding: toUgx(0),
        }}
      />,
    );

    expect(screen.queryByText(/Repayment progress/)).not.toBeInTheDocument();
  });

  it('keeps the ledger balance, the unconfirmed receipts and available funds apart', () => {
    render(<ExecutiveCards summary={portfolioSummary} funds={lendingFunds} />);

    expect(screen.getByText('Ledger balance')).toBeInTheDocument();
    expect(screen.getByText('UGX 8,000,000')).toBeInTheDocument();
    expect(screen.getByText('Awaiting confirmation')).toBeInTheDocument();
    expect(screen.getByText('UGX 1,200,000')).toBeInTheDocument();
    // Twice on purpose: once as a headline card, and once restated in the
    // sentence that says how the three relate.
    expect(screen.getByText('Available lending funds')).toBeInTheDocument();
    expect(screen.getAllByText('UGX 6,800,000')).toHaveLength(2);

    expect(screen.getByText(/2 receipts not yet counted/)).toBeInTheDocument();
  });

  it('says that available funds are a position and not a funding source', () => {
    // A loan is paid out of one account, and that account has to hold the
    // money on its own — the database refuses anything else.
    render(<ExecutiveCards summary={portfolioSummary} funds={lendingFunds} />);

    expect(
      getByCompositeText(/not a funding source: a loan is still paid out of one account/),
    ).toBeInTheDocument();
  });

  it('leaves the money figures out entirely when they could not be read', () => {
    // Not shown as nought: an Owner with nothing to lend and an Owner whose
    // ledger would not answer need very different reactions.
    render(
      <ExecutiveCards summary={portfolioSummary} funds={null} totalExpenses={null} />,
    );

    expect(screen.queryByText('Available lending funds')).not.toBeInTheDocument();
    expect(screen.queryByText('Total expenses')).not.toBeInTheDocument();
    expect(screen.queryByText('Ledger balance')).not.toBeInTheDocument();

    // And the loan-book figures are still all there.
    expect(screen.getByText('Principal disbursed')).toBeInTheDocument();
    expect(screen.getByText('Total outstanding balance')).toBeInTheDocument();
  });

  it('says that expenses are a business cost and not a borrower debt', () => {
    render(
      <ExecutiveCards summary={portfolioSummary} totalExpenses={toUgx(12_000_000)} />,
    );

    expect(screen.getByText('Total expenses')).toBeInTheDocument();
    expect(screen.getByText('UGX 12,000,000')).toBeInTheDocument();
    expect(screen.getByText(/not a borrower's debt/)).toBeInTheDocument();
  });

  it('carries a definition on every card it draws', () => {
    // §162, for the cards this change added as much as for the ones it did
    // not. A money figure with a three-word label is the thing that makes two
    // staff members confident about different numbers.
    render(
      <ExecutiveCards
        summary={portfolioSummary}
        funds={lendingFunds}
        totalExpenses={toUgx(12_000_000)}
      />,
    );

    const hints = screen.getAllByRole('button', { name: /^What .* means$/ });
    expect(hints.length).toBeGreaterThanOrEqual(14);
  });
});

// ===========================================================================
describe("today's collection sheet", () => {
  it('shows who to call and what to ask for', () => {
    render(<CollectionSheet rows={[sheetRow()]} canCollect />);

    expect(screen.getAllByText('Nakimuli Zainabu').length).toBeGreaterThan(0);
    // One phone format across the whole system as of Phase 9: international,
    // grouped, matching what the column actually stores.
    expect(screen.getAllByText('+256 700 000 001').length).toBeGreaterThan(0);
    expect(screen.getAllByText('LN-2026-00001').length).toBeGreaterThan(0);
  });

  it('keeps past unpaid, due today and current due as three columns', () => {
    render(<CollectionSheet rows={[sheetRow()]} canCollect />);

    expect(screen.getAllByText('Due today').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Past unpaid').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Current due').length).toBeGreaterThan(0);
    // 4,000 due today plus 8,000 past unpaid is 12,000 current due.
    expect(screen.getAllByText('12,000').length).toBeGreaterThan(0);
  });

  it('never presents missed collections as days', () => {
    // Two missed collections six days ago. On a three-day cadence those are
    // different numbers, and conflating them overstates lateness threefold.
    render(<CollectionSheet rows={[sheetRow()]} canCollect />);

    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/2 days/);
  });

  it('states the payment status in words, never only in colour', () => {
    render(
      <CollectionSheet
        rows={[
          sheetRow({ loanId: 'a', collectionStatus: 'unpaid' }),
          sheetRow({ loanId: 'b', collectionStatus: 'part_paid' }),
          sheetRow({ loanId: 'c', collectionStatus: 'paid', remainingToday: toUgx(0) }),
        ]}
        canCollect
      />,
    );

    expect(screen.getAllByText('Not paid').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Part paid').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Settled').length).toBeGreaterThan(0);
  });

  it('links to the existing payment form rather than offering its own', () => {
    // A report may start a workflow; it may not reimplement one.
    render(<CollectionSheet rows={[sheetRow()]} canCollect />);

    const collect = screen.getAllByRole('link', { name: 'Collect' })[0];
    expect(collect).toHaveAttribute('href', '/payments/new?loanId=loan-1');
  });

  it('offers no collect link to somebody who may not record a payment', () => {
    render(<CollectionSheet rows={[sheetRow()]} canCollect={false} />);

    expect(screen.queryByRole('link', { name: 'Collect' })).toBeNull();
  });

  it('explains an empty sheet instead of showing a blank table', () => {
    render(<CollectionSheet rows={[]} canCollect />);

    expect(screen.getByText('Nothing is due today')).toBeInTheDocument();
    // And says why, including that prepaid collections are not listed.
    expect(screen.getByText(/paid ahead are not listed/i)).toBeInTheDocument();
  });

  it('gives the table a caption so a screen reader knows what it lists', () => {
    render(<CollectionSheet rows={[sheetRow()]} canCollect />);

    const table = screen.getByRole('table');
    expect(
      within(table).getByText(/Loans with a collection due today/i),
    ).toBeInTheDocument();
  });

  it('labels every column header', () => {
    render(<CollectionSheet rows={[sheetRow()]} canCollect />);

    const headers = screen
      .getAllByRole('columnheader')
      .map((header) => header.textContent);

    expect(headers).toContain('Client');
    expect(headers).toContain('Phone');
    expect(headers).toContain('Payment status');
  });
});

// ===========================================================================
describe('recent payments', () => {
  const payment = (overrides: Partial<RecentPayment> = {}): RecentPayment => ({
    paymentId: 'p1',
    paymentNumber: 'RC-2026-00001',
    loanId: 'loan-1',
    loanNumber: 'LN-2026-00001',
    clientId: 'client-1',
    clientName: 'Nakimuli Zainabu',
    amount: toUgx(4_000),
    paymentMethod: 'cash',
    status: 'posted',
    isEffective: true,
    receivedAt: '2026-10-04T07:30:00Z',
    businessDate: toBusinessDate('2026-10-04'),
    recordedByLabel: 'A Secretary',
    isSuperseded: false,
    ...overrides,
  });

  it('marks a reversed payment and strikes its amount through', () => {
    // Somebody glancing at this panel most needs to know that this morning's
    // payment has since been withdrawn.
    render(
      <RecentPayments
        payments={[payment({ status: 'reversed', isEffective: false })]}
        timeZone={TIMEZONE}
      />,
    );

    expect(screen.getByText('Reversed')).toBeInTheDocument();
    expect(screen.getByText('UGX 4,000').className).toContain('line-through');
  });

  it('does not strike through a posted payment', () => {
    render(<RecentPayments payments={[payment()]} timeZone={TIMEZONE} />);

    expect(screen.queryByText('Reversed')).toBeNull();
    expect(screen.getByText('UGX 4,000').className).not.toContain('line-through');
  });

  it('explains an empty panel', () => {
    render(<RecentPayments payments={[]} timeZone={TIMEZONE} />);

    expect(screen.getByText('No payments recorded yet')).toBeInTheDocument();
  });
});

// ===========================================================================
describe('upcoming collections', () => {
  const upcoming = (overrides: Partial<UpcomingCollection> = {}): UpcomingCollection => ({
    loanId: 'loan-1',
    loanNumber: 'LN-2026-00001',
    installmentNumber: 8,
    dueDate: toBusinessDate('2026-10-05'),
    expectedAmount: toUgx(4_000),
    remainingAmount: toUgx(4_000),
    ...overrides,
  });

  it('groups by day and totals what is uncovered', () => {
    render(
      <UpcomingCollections
        collections={[
          upcoming(),
          upcoming({ loanId: 'loan-2', loanNumber: 'LN-2026-00002' }),
          upcoming({
            loanId: 'loan-3',
            loanNumber: 'LN-2026-00003',
            dueDate: toBusinessDate('2026-10-06'),
          }),
        ]}
      />,
    );

    expect(screen.getByText('5 Oct 2026')).toBeInTheDocument();
    expect(screen.getByText('6 Oct 2026')).toBeInTheDocument();
    expect(getByCompositeText(/UGX 8,000 · 2 loans/)).toBeInTheDocument();
    expect(getByCompositeText(/UGX 4,000 · 1 loan/)).toBeInTheDocument();
  });

  it('says that prepaid collections are not listed', () => {
    render(<UpcomingCollections collections={[]} />);

    expect(
      screen.getByText(/already been paid ahead are not listed/i),
    ).toBeInTheDocument();
  });
});

// ===========================================================================
describe('recent loan activity', () => {
  const row = (overrides: Partial<LoanActivityRow> = {}): LoanActivityRow => ({
    loanId: 'loan-1',
    loanNumber: 'LN-2026-00001',
    clientId: 'client-1',
    clientName: 'Nakimuli Zainabu',
    principalAmount: toUgx(500_000),
    totalOutstanding: toUgx(0),
    disbursedAt: '2026-09-01T07:00:00Z',
    clearedAt: '2026-10-01T07:00:00Z',
    penaltyEffectiveDate: null,
    ...overrides,
  });

  it('describes a disbursement by its date and principal', () => {
    render(
      <LoanActivity
        rows={[row()]}
        kind="disbursed"
        timeZone={TIMEZONE}
        emptyTitle="none"
        emptyDescription="none"
      />,
    );

    // en-UG abbreviates September as "Sept".
    expect(screen.getByText(/Paid out 1 Sept 2026/)).toBeInTheDocument();
    expect(screen.getByText('UGX 500,000')).toBeInTheDocument();
  });

  it('describes a charge by the date it applies from', () => {
    render(
      <LoanActivity
        rows={[
          row({
            penaltyEffectiveDate: toBusinessDate('2026-10-14'),
            totalOutstanding: toUgx(150_000),
          }),
        ]}
        kind="penalised"
        timeZone={TIMEZONE}
        emptyTitle="none"
        emptyDescription="none"
      />,
    );

    expect(screen.getByText(/Charge from 14 Oct 2026/)).toBeInTheDocument();
  });

  it('explains an empty panel in its own words', () => {
    render(
      <LoanActivity
        rows={[]}
        kind="cleared"
        timeZone={TIMEZONE}
        emptyTitle="No loans settled yet"
        emptyDescription="A loan appears here once it is fully paid."
      />,
    );

    expect(screen.getByText('No loans settled yet')).toBeInTheDocument();
  });
});

// ===========================================================================
describe('money formatting across the dashboard', () => {
  it('groups thousands and shows no decimals anywhere', () => {
    render(
      <>
        <TodayCards summary={collectionSummary} canSeeMethods />
        <ExecutiveCards summary={portfolioSummary} />
      </>,
    );

    const text = document.body.textContent ?? '';
    expect(text).toContain('UGX 180,000,000');
    // A decimal point in a shilling figure would mean a fractional shilling.
    expect(text).not.toMatch(/UGX [\d,]+\.\d/);
  });
});

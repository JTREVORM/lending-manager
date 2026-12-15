import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ClientMembershipPanel } from '@/components/membership/client-membership-panel';
import { getEnrolmentDetailContent } from '@/components/membership/enrolment-detail-content';
import { EnrolmentForm } from '@/components/membership/enrolment-form';
import { EnrolmentAvatar } from '@/components/membership/enrolment-inputs';
import { MembershipHistory } from '@/components/membership/membership-history';
import { MembershipPolicyPanel } from '@/components/membership/membership-policy-panel';
import { MembershipRegister } from '@/components/membership/membership-register';
import { MembershipStatusBadge } from '@/components/membership/membership-status-badge';
import { NAV_MODULES, visibleNavModules } from '@/components/layout/nav-items';
import { ROUTES } from '@/config/app';
import { permissionForPath } from '@/lib/auth/routing';
import { ROLE_PERMISSIONS } from '@/lib/permissions';
import {
  MEMBERSHIP_STATUSES,
  MEMBERSHIP_STATUS_LABELS,
  UNDECIDED_POLICY_RULES,
} from '@/lib/domain/membership';
import { toUgx } from '@/lib/domain/money';
import { toBps } from '@/lib/domain/rate';
import { enrolMemberAction } from '@/lib/membership/actions';
import type {
  MembershipPage,
  MembershipPolicy,
  MembershipStatusEvent,
  MembershipSummary,
} from '@/lib/data/membership';

import { TEST_CHANNELS } from '../helpers/channels';

/**
 * The Polytos Phase 1 membership screens.
 *
 * Browser-level layout verification is the Playwright suite's job. What these
 * assert is the part that breaks silently: the structural choices that keep a
 * register usable at 320px, the accessibility wiring that is invisible when
 * it is wrong, and — the one specific to this phase — that the screens do not
 * offer a control for a workflow that does not exist, and do not render an
 * undecided policy rule as though it were a decided one.
 */
// Mocked for the same reason the client screens are: what a Server Action
// does is proved against a real database in `tests/db`, and importing one here
// would pull a `server-only` module into a Client Component test.
vi.mock('@/lib/membership/actions', () => ({
  enrolMemberAction: vi.fn(),
  issueConsentCodeAction: vi.fn(),
  issueMembershipCardAction: vi.fn(),
  mintEnrolmentKey: vi.fn(),
  recordConsentAction: vi.fn(),
  recordMembershipFeeAction: vi.fn(),
  redeemConsentCodeAction: vi.fn(),
  reverseMembershipFeeAction: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/membership',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const MEMBER: MembershipSummary = {
  id: 'b7d1a2c3-0000-4000-8000-000000000001',
  membershipNumber: 'MB260001',
  clientId: 'b7d1a2c3-0000-4000-8000-0000000000c1',
  clientNumber: 'CL26001',
  // A deliberately long three-part Ugandan name: the value that used to wrap
  // and clip in every register before the shared table layer.
  fullName: 'Nakabugo Ssemakula Nabukeera-Kiwanuka',
  phone: '+256772110015',
  villageArea: 'Kyanja Ring Road',
  district: 'Kampala',
  branchName: 'Head Office',
  status: 'active',
  appliedOn: '2026-03-02',
  activatedOn: '2026-03-09',
  endedOn: null,
  policyVersion: '1.0',
};

const PAGE: MembershipPage = { memberships: [MEMBER], page: 1, hasMore: false };
const EMPTY_PAGE: MembershipPage = { memberships: [], page: 1, hasMore: false };

/** The seeded version: in force, approved, and still eight rules short. */
const DRAFT_POLICY: MembershipPolicy = {
  id: 'b7d1a2c3-0000-4000-8000-0000000000p1',
  version: '1.0',
  title: 'Polytos membership programme — proposed terms',
  effectiveFrom: '2026-11-01',
  status: 'draft',

  registrationFee: toUgx(5_000),
  monthlySavingsMinimum: toUgx(50_000),
  savingsQualifyingMonths: 6,

  memberLoanInterestRateBps: toBps(500),
  memberLoanMaxTermMonths: 5,
  memberLoanWeeklyCadenceMaxMonths: 2,
  nonMemberLoanMaxTermMonths: 3,

  medicalBenefitRateBps: toBps(500),
  medicalBenefitMinAdmissionDays: 1,
  familyCondolenceBenefit: toUgx(100_000),
  memberBereavementBenefit: toUgx(200_000),

  interestBasis: null,
  interestMethod: null,
  savingsToLoanMultiplierBps: null,
  qualifyingMonthsConsecutive: null,
  savingsWithdrawalWithActiveLoan: null,
  profitDistributionBasis: null,
  medicalBenefitAnnualCap: null,
  medicalBenefitClaimsPerYear: null,
  benefitWaitingPeriodDays: null,

  approvedAt: null,
  approvedByLabel: null,
  approvalReference: null,
  // A draft opens nothing at all, which is what the five say here. They are
  // the database's own generated columns, so a fixture states them rather
  // than deriving them — deriving them would test the fixture.
  isEnrolmentEnabled: false,
  isSavingsEnabled: false,
  isMemberLendingEnabled: false,
  isBenefitsEnabled: false,
  isProfitSharingEnabled: false,
  isFinanciallyEnabled: false,
  notes: null,
  meetingAbsenceFine: null,
};

const DECIDED_POLICY: MembershipPolicy = {
  ...DRAFT_POLICY,
  status: 'active',
  interestBasis: 'per_month',
  interestMethod: 'flat',
  savingsToLoanMultiplierBps: toBps(20_000),
  qualifyingMonthsConsecutive: true,
  savingsWithdrawalWithActiveLoan: 'blocked',
  profitDistributionBasis: 'pro_rata_savings',
  medicalBenefitAnnualCap: toUgx(500_000),
  medicalBenefitClaimsPerYear: 2,
  benefitWaitingPeriodDays: 90,
  approvedAt: '2026-10-01T09:00:00.000Z',
  approvedByLabel: 'Trevor Mwesigwa',
  approvalReference: 'Board minute 2026/04',
  isEnrolmentEnabled: true,
  isSavingsEnabled: true,
  isMemberLendingEnabled: true,
  isBenefitsEnabled: true,
  isProfitSharingEnabled: true,
  isFinanciallyEnabled: true,
};

/**
 * Approved and in force, with only the savings and lending rules settled.
 *
 * The case the single switch could not express: a counter may take a
 * registration fee and monthly savings while nobody has decided the medical
 * cap or the profit formula.
 */
const PARTLY_DECIDED_POLICY: MembershipPolicy = {
  ...DRAFT_POLICY,
  status: 'active',
  interestBasis: 'per_month',
  interestMethod: 'flat',
  savingsToLoanMultiplierBps: toBps(20_000),
  qualifyingMonthsConsecutive: true,
  savingsWithdrawalWithActiveLoan: 'blocked',
  approvedAt: '2026-10-01T09:00:00.000Z',
  approvedByLabel: 'Trevor Mwesigwa',
  isEnrolmentEnabled: true,
  isSavingsEnabled: true,
  isMemberLendingEnabled: true,
  isBenefitsEnabled: false,
  isProfitSharingEnabled: false,
  isFinanciallyEnabled: false,
};

const HISTORY: readonly MembershipStatusEvent[] = [
  {
    id: 1,
    fromStatus: null,
    toStatus: 'pending',
    reason: null,
    effectiveOn: '2026-03-02',
    changedByLabel: 'Trevor Mwesigwa',
    occurredAt: '2026-03-02T08:00:00.000Z',
  },
  {
    id: 2,
    fromStatus: 'pending',
    toStatus: 'active',
    reason: null,
    effectiveOn: '2026-03-09',
    changedByLabel: 'Trevor Mwesigwa',
    occurredAt: '2026-03-09T08:00:00.000Z',
  },
];

// ===========================================================================
describe('the membership register', () => {
  it('names the table, so a screen reader arriving at it knows what it is', () => {
    render(<MembershipRegister page={PAGE} filter={{ query: '', status: '' }} />);

    expect(
      screen.getByRole('table', { name: /membership register/i }),
    ).toBeInTheDocument();
  });

  it('renders a long member name in full, beside the number that identifies them', () => {
    render(<MembershipRegister page={PAGE} filter={{ query: '', status: '' }} />);

    // Twice: once in the phone card, once in the table. Both must carry it
    // whole — a clipped name on a membership register is a member nobody can
    // find.
    const names = screen.getAllByText('Nakabugo Ssemakula Nabukeera-Kiwanuka');
    expect(names.length).toBeGreaterThanOrEqual(2);

    expect(screen.getAllByText('MB260001').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('CL26001').length).toBeGreaterThanOrEqual(1);
  });

  it('offers every status as a filter, labelled in words', () => {
    render(<MembershipRegister page={PAGE} filter={{ query: '', status: '' }} />);

    const select = screen.getByLabelText('Status');

    for (const status of MEMBERSHIP_STATUSES) {
      expect(
        within(select).getByRole('option', { name: MEMBERSHIP_STATUS_LABELS[status] }),
      ).toBeInTheDocument();
    }
  });

  it('counts what it is showing without claiming a total it was not given', () => {
    render(<MembershipRegister page={PAGE} filter={{ query: '', status: '' }} />);

    expect(screen.getByText(/1 membership on this page/i)).toBeInTheDocument();
  });

  it('tells an empty register why it is empty, and offers no action', () => {
    render(<MembershipRegister page={EMPTY_PAGE} filter={{ query: '', status: '' }} />);

    expect(screen.getByText(/No members have been enrolled yet/i)).toBeInTheDocument();

    // The whole point of the phase. A button leading to a form that cannot
    // complete would be a worse lie than an empty table.
    expect(screen.queryByRole('link', { name: /enrol/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /enrol/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /register member/i })).toBeNull();
  });

  it('says an empty search is an empty search, not an empty programme', () => {
    render(
      <MembershipRegister page={EMPTY_PAGE} filter={{ query: 'zzz', status: '' }} />,
    );

    expect(screen.getByText(/No memberships match this search/i)).toBeInTheDocument();
  });

  it('offers no savings, withdrawal or benefit control anywhere', () => {
    render(<MembershipRegister page={PAGE} filter={{ query: '', status: '' }} />);

    // The claim is about *controls*, so it is asserted on roles rather than
    // on text. "Withdrawn" is a legitimate status in the filter — the
    // lifecycle state a membership ends in — and a text match would have
    // flagged it, which is how an over-broad assertion becomes one somebody
    // later deletes.
    for (const name of [/collect savings/i, /withdraw/i, /pay benefit/i, /enrol/i]) {
      expect(screen.queryByRole('button', { name }), String(name)).toBeNull();
      expect(screen.queryByRole('link', { name }), String(name)).toBeNull();
    }

    // And no savings or benefit language at all, which has no innocent
    // reading on this screen the way "withdrawn" does.
    expect(screen.queryByText(/collect savings/i)).toBeNull();
    expect(screen.queryByText(/pay benefit/i)).toBeNull();
  });
});

// ===========================================================================
describe('the status badge', () => {
  it('states every status in words rather than in colour alone', () => {
    for (const status of MEMBERSHIP_STATUSES) {
      const { unmount } = render(<MembershipStatusBadge status={status} />);
      expect(screen.getByText(MEMBERSHIP_STATUS_LABELS[status])).toBeInTheDocument();
      unmount();
    }
  });
});

// ===========================================================================
describe('the policy panel', () => {
  it('renders every undecided rule as "Not decided", never as a blank or a zero', () => {
    render(<MembershipPolicyPanel policy={DRAFT_POLICY} />);

    // Eight of the nine appear as a value in the body; the ninth
    // (`qualifyingMonthsConsecutive`) does too. One marker per rule.
    expect(screen.getAllByText('Not decided')).toHaveLength(
      UNDECIDED_POLICY_RULES.length,
    );

    // And no amount is invented for a rule nobody has set.
    expect(screen.queryByText('UGX 0')).toBeNull();
  });

  it('lists every outstanding decision by name, so the reader knows what to ask', () => {
    render(<MembershipPolicyPanel policy={DRAFT_POLICY} />);

    expect(
      screen.getByRole('table', { name: /decisions still outstanding/i }),
    ).toBeInTheDocument();

    expect(
      screen.getByText(/9 of the programme's rules have not been settled/i),
    ).toBeInTheDocument();
  });

  it('says plainly that nothing can run until the settings are saved', () => {
    render(<MembershipPolicyPanel policy={DRAFT_POLICY} />);

    // Phase 1 asserted the word "draft" here, and it was the right word then:
    // the only way to open the programme was for somebody to approve a draft,
    // so naming the thing they had to approve was the useful sentence.
    //
    // Polytos Phase 8 removed that workflow. There is no draft for a business
    // user to find, and telling them one exists would send them looking for a
    // screen that no longer has an Approve button on it. The act that opens
    // the programme is now saving Membership Settings, so that is what the
    // alert names.
    expect(screen.getByRole('alert')).toHaveTextContent(
      /membership settings have not been saved yet/i,
    );
    expect(screen.getByRole('alert')).not.toHaveTextContent(/draft/i);
  });

  it('renders the confirmed figures the client’s documents state', () => {
    render(<MembershipPolicyPanel policy={DRAFT_POLICY} />);

    expect(screen.getByText('UGX 5,000')).toBeInTheDocument();
    expect(screen.getByText('UGX 50,000')).toBeInTheDocument();
    expect(screen.getByText('UGX 100,000')).toBeInTheDocument();
    expect(screen.getByText('UGX 200,000')).toBeInTheDocument();
    expect(screen.getByText('6 months')).toBeInTheDocument();
    expect(screen.getByText('5 months')).toBeInTheDocument();
  });

  it('drops the warning and the outstanding list once every rule is decided', () => {
    render(<MembershipPolicyPanel policy={DECIDED_POLICY} />);

    expect(screen.queryByText('Not decided')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(
      screen.queryByRole('table', { name: /decisions still outstanding/i }),
    ).toBeNull();
  });

  it('answers the five activities separately, not with one verdict', () => {
    render(<MembershipPolicyPanel policy={PARTLY_DECIDED_POLICY} />);

    const table = screen.getByRole('table', {
      name: /whether this version opens them/i,
    });

    // Enrolment, savings and lending are open; benefits and profit sharing
    // are not. One switch could express none of this.
    const rows = within(table).getAllByRole('row').slice(1);
    const verdicts = rows.map((row) => ({
      activity: within(row).getAllByRole('cell')[0]?.textContent ?? '',
      open: (within(row).getAllByRole('cell')[1]?.textContent ?? '').trim(),
    }));

    expect(verdicts).toHaveLength(5);
    expect(verdicts.find((v) => v.activity.includes('Enrolment'))?.open).toBe('Open');
    expect(verdicts.find((v) => v.activity.includes('Member savings'))?.open).toBe(
      'Open',
    );
    expect(verdicts.find((v) => v.activity.includes('Member loans'))?.open).toBe('Open');
    expect(verdicts.find((v) => v.activity.includes('Benefit payments'))?.open).toBe(
      'Closed',
    );
    expect(verdicts.find((v) => v.activity.includes('profit sharing'))?.open).toBe(
      'Closed',
    );
  });

  it('names the decision holding each closed activity up, and nothing else', () => {
    render(<MembershipPolicyPanel policy={PARTLY_DECIDED_POLICY} />);

    const table = screen.getByRole('table', {
      name: /whether this version opens them/i,
    });
    const benefits = within(table)
      .getAllByRole('row')
      .find((row) => row.textContent?.includes('Benefit payments'));

    expect(benefits).toBeDefined();
    // Its own three, and not the profit formula, which holds up a different
    // activity entirely.
    expect(benefits).toHaveTextContent(/medical benefit pays one member in a year/i);
    expect(benefits).toHaveTextContent(/medical claims/i);
    expect(benefits).toHaveTextContent(/benefit may first be claimed/i);
    expect(benefits).not.toHaveTextContent(/profit share is calculated/i);
  });

  it('never tells a reader that an open activity cannot run', () => {
    render(<MembershipPolicyPanel policy={PARTLY_DECIDED_POLICY} />);

    // The old banner said "No membership transaction can run against this
    // version", which was false the moment a version was approved and in
    // force: the registration fee waits on none of the nine.
    expect(screen.queryByText(/no membership transaction can run/i)).toBeNull();
  });

  it('offers no control that would publish or approve a version', () => {
    render(<MembershipPolicyPanel policy={DRAFT_POLICY} />);

    expect(screen.queryByRole('button', { name: /approve/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /publish/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /edit/i })).toBeNull();
  });
});

// ===========================================================================
describe('the lifecycle history', () => {
  it('reads forwards, oldest first, because it is a story', () => {
    render(<MembershipHistory events={HISTORY} />);

    const rows = screen.getAllByRole('row');
    // Header, then the two events in the order they happened.
    expect(within(rows[1]!).getByText('Pending')).toBeInTheDocument();
    expect(within(rows[2]!).getByText('Active')).toBeInTheDocument();
  });

  it('says "not recorded" rather than leaving the opening row blank', () => {
    render(<MembershipHistory events={HISTORY} />);

    expect(screen.getAllByLabelText('Not recorded').length).toBeGreaterThan(0);
  });

  it('says so when there is no history, rather than rendering an empty grid', () => {
    render(<MembershipHistory events={[]} />);

    expect(screen.getByText(/No status history/i)).toBeInTheDocument();
  });
});

// ===========================================================================
describe('membership on the client record', () => {
  it('says a non-member is not a problem', () => {
    render(<ClientMembershipPanel memberships={[]} />);

    expect(
      screen.getByText(/not a member of the savings and benefits programme/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/Membership is optional/i)).toBeInTheDocument();

    // And offers no enrolment action, for the same reason the register does
    // not.
    expect(screen.queryByRole('link', { name: /enrol/i })).toBeNull();
  });

  it('lists every membership the client has held, not only the live one', () => {
    const former: MembershipSummary = {
      ...MEMBER,
      id: 'b7d1a2c3-0000-4000-8000-000000000002',
      membershipNumber: 'MB260002',
      status: 'withdrawn',
      endedOn: '2026-08-01',
    };

    render(<ClientMembershipPanel memberships={[MEMBER, former]} />);

    expect(screen.getByRole('link', { name: 'MB260001' })).toHaveAttribute(
      'href',
      `${ROUTES.membership}/${MEMBER.id}`,
    );
    expect(screen.getByRole('link', { name: 'MB260002' })).toBeInTheDocument();
    expect(screen.getByText('Withdrawn')).toBeInTheDocument();
  });
});

// ===========================================================================
describe('client photographs in the enrolment picker', () => {
  it('renders a signed photo and falls back to initials if it cannot be loaded', () => {
    const photoUrl = 'https://storage.example.test/client-photo?token=fixture';
    const { container } = render(
      <EnrolmentAvatar name="Nakato Beatrice" photoUrl={photoUrl} />,
    );
    const photo = container.querySelector('img');
    expect(photo).toHaveAttribute('src', photoUrl);
    if (photo === null) throw new Error('Expected a signed photograph');
    fireEvent.error(photo);
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('NB')).toBeVisible();
  });
});

describe('membership enrolment', () => {
  const PROPS = {
    clientId: '11111111-2222-4333-8444-555555555555',
    clientName: 'Nakato Beatrice',
    clientNumber: 'CL-0001',
    clientPhone: '+256771234567',
    registrationFee: toUgx(20_000),
    policyId: '2d4cba08-4409-4893-9da3-591ee6b56b51',
    monthlySavingsMinimum: toUgx(10_000),
    witnesses: [{ profileId: 'w1', fullName: 'Opio James' }],
    idempotencyKey: '33333333-2222-4333-8444-555555555555',
    detailContent: getEnrolmentDetailContent(null),
    /* The channel register, as the page reads it. Phase 7, F17. */
    channels: TEST_CHANNELS,
  };

  it('carries the reviewed policy and fee and requires a reload when they change', async () => {
    const witness = {
      profileId: 'a481f095-eb8e-4d03-93ba-99343d9e4c94',
      fullName: 'Opio James',
    };
    const reviewResult: ReturnType<typeof enrolMemberAction> = Promise.resolve({
      ok: false,
      reviewRequired: true,
      message:
        'Reload the enrolment form and review the updated amounts before confirming.',
    });
    vi.mocked(enrolMemberAction).mockReturnValueOnce(reviewResult);
    render(<EnrolmentForm {...PROPS} witnesses={[witness]} />);
    fireEvent.change(screen.getByLabelText(/Who witnessed it/), {
      target: { value: witness.profileId },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Enrol and collect/ }));
      await reviewResult;
    });

    expect(screen.getByRole('button', { name: 'Reload current policy' })).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent(/review the updated amounts/i);
    expect(
      screen.queryByRole('button', { name: /Enrol and collect|Continue/ }),
    ).toBeNull();

    const submitted = vi.mocked(enrolMemberAction).mock.lastCall?.[1];
    expect(submitted?.get('reviewedPolicyId')).toBe(PROPS.policyId);
    expect(submitted?.get('reviewedRegistrationFee')).toBe('20000');
  });

  it('offers an account to a client who has none', () => {
    render(<EnrolmentForm {...PROPS} canCreateLogin />);

    expect(screen.getByRole('group', { name: 'Online account' })).toBeTruthy();
    expect(
      screen.getByLabelText(/Create online account for this customer/),
    ).toHaveProperty('checked', false);
  });

  it('offers no second account to a client who already signs in', () => {
    // §4, and the point of the whole section: one person, one online account.
    const account = { hasAccount: true, hasLogin: true, phone: '+256771234567' };
    render(
      <EnrolmentForm
        {...PROPS}
        canCreateLogin
        existingAccount={account}
        detailContent={getEnrolmentDetailContent(account)}
      />,
    );

    expect(screen.queryByRole('group', { name: 'Online account' })).toBeNull();
    expect(
      screen.getByText(/already has an online account/i, { selector: '*' }),
    ).toBeTruthy();
    // The membership arrives in the login they already hold, and their
    // password is not touched.
    expect(
      screen.getByText(/membership and savings will appear in that same account/i),
    ).toBeTruthy();
  });

  it('sends a half-finished account to be completed rather than started again', () => {
    const account = { hasAccount: true, hasLogin: false, phone: '+256771234567' };
    render(
      <EnrolmentForm
        {...PROPS}
        canCreateLogin
        existingAccount={account}
        detailContent={getEnrolmentDetailContent(account)}
      />,
    );

    expect(screen.queryByRole('group', { name: 'Online account' })).toBeNull();
    expect(screen.getByText(/no password yet/i)).toBeTruthy();
  });

  it('offers nothing at all without the capability', () => {
    render(<EnrolmentForm {...PROPS} />);

    expect(screen.queryByRole('group', { name: 'Online account' })).toBeNull();
    expect(screen.queryByLabelText(/Temporary password/)).toBeNull();
  });
});

describe('membership navigation', () => {
  it('is a module of its own, directly after Clients and before Savings', () => {
    // A membership is a fact about a client, so it reads next to Clients; a
    // savings account belongs to a membership, so Savings reads next to this.
    // Polytos Phase 2 inserted Savings between Membership and Loan
    // Management, which is why this no longer asserts that Membership abuts
    // `loans`.
    //
    // Polytos Phase 3 inserted Member Lending between Savings and Loan
    // Management, for the same reason in the next link of the same chain: a
    // member loan is secured against a savings balance, so it reads next to
    // Savings — and it is the programme's lending rather than the whole book,
    // so it reads before Loan Management. The chain is asserted link by link
    // rather than by position, so a module added anywhere else does not
    // break it.
    const ids = NAV_MODULES.map((module) => module.id);

    expect(ids).toContain('membership');
    expect(ids.indexOf('membership')).toBe(ids.indexOf('clients') + 1);
    expect(ids.indexOf('savings')).toBe(ids.indexOf('membership') + 1);
    expect(ids.indexOf('member_loans')).toBe(ids.indexOf('savings') + 1);
    // Polytos Phase 4 put Benefits and Meetings between Member Lending and
    // Loans, so the membership programme's five modules are contiguous and in
    // the order a member meets them: they join, they save, they borrow, they
    // claim, they come to the meeting. Loans — the whole book, read by a loan
    // officer — begins after them.
    //
    // Asserted as the whole chain rather than as "member_loans is before
    // loans", so inserting a sixth module in the middle is a decision
    // somebody has to make here rather than something a diff absorbs.
    expect(ids.indexOf('benefits')).toBe(ids.indexOf('member_loans') + 1);
    expect(ids.indexOf('meetings')).toBe(ids.indexOf('benefits') + 1);
    expect(ids.indexOf('loans')).toBe(ids.indexOf('meetings') + 1);
  });

  it('requires the same capability the route guard requires', () => {
    const block = NAV_MODULES.find((candidate) => candidate.id === 'membership');

    expect(block).toBeDefined();

    for (const item of block?.items ?? []) {
      const path = item.href.split('?')[0] ?? '';
      expect(permissionForPath(path), item.href).toBe(item.permission);
    }
  });

  it('shows the module to every staff role and to no borrower', () => {
    for (const role of ['secretary_treasurer', 'manager', 'owner_admin'] as const) {
      const ids = visibleNavModules(ROLE_PERMISSIONS[role]).map((module) => module.id);
      expect(ids, role).toContain('membership');
    }

    const borrower = visibleNavModules(ROLE_PERMISSIONS.client).map(
      (module) => module.id,
    );
    expect(borrower).not.toContain('membership');
  });

  it('offers no entry for a workflow that still does not exist', () => {
    // Phase 1 refused every one of these words, because none of the
    // workflows existed and a rail entry opening onto a form that could not
    // complete would have been the system telling a clerk that savings could
    // be taken.
    //
    // Polytos Phase 2 built enrolment and savings, so `enrol` and `savings`
    // have left this list and the entries that carry them are asserted below
    // instead. Benefit claims, meetings and the profit share are still
    // absent, and the rules behind all three are among the questions the
    // client has not answered — so a rail entry for any of them would be the
    // same lie Phase 1 refused to tell.
    const block = NAV_MODULES.find((candidate) => candidate.id === 'membership');

    for (const item of block?.items ?? []) {
      expect(item.label, item.href).not.toMatch(/benefit|meeting|profit/i);
    }
  });

  it('offers enrolment, and only to somebody who may enrol', () => {
    const block = NAV_MODULES.find((candidate) => candidate.id === 'membership');
    const enrol = block?.items.find((item) => item.href === ROUTES.enrolMember);

    expect(enrol, 'enrolment is built, so the rail offers it').toBeDefined();

    // `permission` is what the route prefix map says, so a visible link and a
    // protected route cannot disagree; `requires` is what the page itself
    // demands. Together they mean a Secretary — who holds `membership:view`
    // and not `membership:create` — is never offered a form they cannot
    // submit.
    expect(enrol?.permission).toBe('membership:view');
    expect(enrol?.requires).toEqual(['membership:create']);
  });

  it('keeps savings in a module of its own, with the queue behind the approval capability', () => {
    const block = NAV_MODULES.find((candidate) => candidate.id === 'savings');

    expect(block, 'savings is its own module').toBeDefined();

    const register = block?.items.find((item) => item.href === ROUTES.savings);
    expect(register?.permission).toBe('savings:view');

    // The withdrawal queue is a Manager's list of decisions. Guarded by the
    // approval capability rather than by `savings:view`, which every staff
    // role holds — and the route table lists the longer path first so it does
    // not inherit the shorter one's requirement.
    const queue = block?.items.find((item) => item.href === ROUTES.savingsWithdrawals);
    expect(queue?.permission).toBe('savings:approve_withdrawal');
    expect(permissionForPath(ROUTES.savingsWithdrawals)).toBe(
      'savings:approve_withdrawal',
    );
    expect(permissionForPath(ROUTES.savings)).toBe('savings:view');
  });

  it('guards the membership routes on membership:view and nothing looser', () => {
    expect(permissionForPath(ROUTES.membership)).toBe('membership:view');
    expect(permissionForPath(`${ROUTES.membership}/abc`)).toBe('membership:view');

    // Polytos Phase 8. The settings screen is the counter-facing one, so it
    // keeps the module's floor: a Secretary reads the figures in force,
    // read-only, because answering "what is the registration fee" is their
    // job.
    expect(permissionForPath(ROUTES.membershipSettings)).toBe('membership:view');

    // `/membership/policies` does not, any more. It was the policy register
    // at `membership:view`; what is left of it after Phase 8 is the
    // configuration history — every set of terms the business has had, the
    // interval each governed and the officer who approved it. The figures a
    // clerk needs moved to the settings screen, and the terms governing one
    // member are on that member's own record, so nothing a clerk does needs
    // this route.
    expect(permissionForPath(ROUTES.membershipPolicies)).toBe('membership_policy:manage');
  });
});

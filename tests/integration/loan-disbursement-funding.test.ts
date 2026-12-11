/**
 * The two production defects the Owner met, at the action boundary.
 *
 * Both are about a refusal arriving too late, or from the wrong account.
 *
 * 1. **The rate.** The draft editor asked for a monthly rate "in basis
 *    points". An Owner typed `15`, meaning fifteen per cent, and nothing
 *    objected until `approve_loan` refused the application with "A rate of 15
 *    bp is outside what Individual Loans permits (1200 to 1800 bp)". The
 *    draft was cancelled rather than corrected. The band is now checked where
 *    the rate is entered, and said in per cent.
 *
 * 2. **The account.** `disburse_loan` takes the account the money leaves and
 *    defaults to the branch's cash at hand. The form never sent one, so every
 *    loan drew on cash at hand — in production 148,000 of the 424,500 the
 *    business held — and a loan it could plainly fund was refused for want of
 *    funds. The chosen account now reaches the function.
 *
 * Every write is mocked. These assertions are about what the action sends and
 * what it refuses, not about what the database then does with it; the database
 * has its own suite.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  require: vi.fn(),
  rpc: vi.fn(),
  product: vi.fn(),
  settings: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  rateLimit: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));

vi.mock('@/lib/auth/context', () => ({
  requirePermission: mocks.require,
  requireAnyPermission: mocks.require,
}));

vi.mock('@/lib/security/rate-limit', () => ({ checkActorRateLimit: mocks.rateLimit }));

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: () =>
    Promise.resolve({
      rpc: mocks.rpc,
      from: (table: string) => {
        const query = {
          select: () => query,
          eq: () => query,
          maybeSingle:
            table === 'loan_product_catalogue' ? mocks.product : mocks.settings,
          single: (): unknown => mocks.insert(),
          insert: () => query,
          update: () => {
            mocks.update();
            return query;
          },
        };
        return query;
      },
    }),
}));

const { approveLoanAction, createLoanAction, disburseLoanAction, updateLoanDraftAction } =
  await import('@/lib/loans/actions');

const loanId = 'bbbbbbbb-0000-4000-8000-000000000001';
const clientId = 'aaaaaaaa-0000-4000-8000-000000000001';
const productId = 'cccccccc-0000-4000-8000-000000000001';
const accountId = 'f1f1f1f1-0000-4000-8000-000000000002';

/** A product priced the way Individual Loans is in production: 12% to 18%. */
function product(overrides: Record<string, unknown> = {}) {
  return {
    data: {
      name: 'Individual Loans',
      default_interest_rate_bps: 1500,
      min_interest_rate_bps: 1200,
      max_interest_rate_bps: 1800,
      interest_override_allowed: true,
      ...overrides,
    },
    error: null,
  };
}

const SETTINGS = {
  data: {
    default_monthly_interest_rate_bps: 1500,
    default_interest_method: 'flat',
    min_loan_amount: 50_000,
    max_loan_amount: 5_000_000,
    grace_period_days: 0,
    penalty_rate_bps: 500,
    min_loan_term_months: 1,
    max_loan_term_months: 6,
    multi_month_min_amount: 200_000,
  },
  error: null,
};

function draft(rateBps: string): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    clientId,
    loanProductId: productId,
    principalAmount: '273913',
    loanTermMonths: '1',
    repaymentFrequency: 'daily',
    proposedInterestRateBps: rateBps,
    proposedDisbursementDate: '2026-12-12',
    notes: '',
  })) {
    form.set(key, value);
  }
  return form;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.require.mockResolvedValue({ profileId: 'p1' });
  mocks.rateLimit.mockResolvedValue({ allowed: true });
  mocks.settings.mockResolvedValue(SETTINGS);
  mocks.product.mockResolvedValue(product());
  mocks.insert.mockResolvedValue({
    data: { id: loanId, loan_number: 'LN260049' },
    error: null,
  });
  mocks.rpc.mockResolvedValue({ error: null });
});

describe('the rate a draft proposes', () => {
  it('refuses 15 basis points in per cent, before the draft is saved', async () => {
    const result = await createLoanAction(undefined, draft('15'));

    expect(result.ok).toBe(false);
    // The figures a person reads, not basis points.
    expect(result.message).toContain('12%');
    expect(result.message).toContain('18%');
    expect(result.message).toContain('0.15%');
    expect(result.fieldErrors?.proposedInterestRateBps?.[0]).toContain('12% to 18%');
    // And nothing was written, so there is no draft to meet this at approval.
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('accepts a rate inside the band', async () => {
    const result = await createLoanAction(undefined, draft('1650'));

    expect(result.ok).toBe(true);
    expect(mocks.insert).toHaveBeenCalled();
  });

  it('accepts a blank proposal, which means the product own rate', async () => {
    const result = await createLoanAction(undefined, draft(''));

    expect(result.ok).toBe(true);
  });

  it('refuses any proposal on a product written at one rate', async () => {
    mocks.product.mockResolvedValue(product({ interest_override_allowed: false }));

    const result = await createLoanAction(undefined, draft('1700'));

    expect(result.ok).toBe(false);
    expect(result.message).toContain('one rate');
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('checks the band when a draft is edited, which is where it was typed', async () => {
    const form = draft('15');
    form.set('loanId', loanId);

    const result = await updateLoanDraftAction(undefined, form);

    expect(result.ok).toBe(false);
    expect(result.message).toContain('0.15%');
    expect(mocks.update).not.toHaveBeenCalled();
  });
});

describe('the refusal an older draft still meets at approval', () => {
  it('says the band in per cent, not in basis points', async () => {
    mocks.rpc.mockResolvedValue({
      error: {
        code: 'P0001',
        message:
          'A rate of 15 bp is outside what Individual Loans permits (1200 to 1800 bp).',
      },
    });

    const form = new FormData();
    form.set('loanId', loanId);

    const result = await approveLoanAction(undefined, form);

    expect(result.ok).toBe(false);
    expect(result.message).toContain('Individual Loans');
    expect(result.message).toContain('12% and 18%');
    expect(result.message).toContain('0.15%');
    expect(result.message, 'no basis points in a sentence a person reads').not.toContain(
      'bp',
    );
  });

  it('leaves every other refusal exactly as the database said it', async () => {
    mocks.rpc.mockResolvedValue({
      error: {
        code: 'P0001',
        message: 'This loan cannot be approved: insufficient_guarantors',
      },
    });

    const form = new FormData();
    form.set('loanId', loanId);

    const result = await approveLoanAction(undefined, form);

    expect(result.message).toBe('This loan cannot be approved: insufficient_guarantors');
  });
});

describe('the account a disbursement leaves', () => {
  it('sends the chosen account to disburse_loan', async () => {
    const form = new FormData();
    form.set('loanId', loanId);
    form.set('fundingAccountId', accountId);

    const result = await disburseLoanAction(undefined, form);

    expect(result.ok).toBe(true);
    expect(mocks.rpc).toHaveBeenCalledWith('disburse_loan', {
      p_loan_id: loanId,
      p_funding_account_id: accountId,
    });
  });

  it('still disburses with no account named, which means cash at hand', async () => {
    const form = new FormData();
    form.set('loanId', loanId);

    const result = await disburseLoanAction(undefined, form);

    expect(result.ok).toBe(true);
    expect(mocks.rpc).toHaveBeenCalledWith('disburse_loan', {
      p_loan_id: loanId,
      p_funding_account_id: null,
    });
  });
});

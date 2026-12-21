/**
 * What the screen does with a refusal it cannot name.
 *
 * `loanApprovalFailures` is the read behind the readiness checklist and behind
 * the Approve control, which is enabled from exactly one fact: whether this
 * list is empty. So the one thing it must never do is return an empty list for
 * a loan the database would refuse.
 *
 * It did. The mapping from row to code dropped any `failure_code` that
 * `LOAN_APPROVAL_FAILURES` did not name, and the database emits eleven it does
 * not — every one of them live. The screen therefore said "Every lending rule
 * is satisfied", the Approve control came up enabled, and `approve_loan`
 * refused the loan in its own words at the decision: the same shape as
 * LN260001, reached by a different route.
 *
 * What is asserted here is the mechanism, not the eleven codes. An unreadable
 * validation and an unnameable refusal now behave the same way — both are
 * reported as a blocker — because "I could not tell" and "I do not know what
 * this means" are the same answer from the approver's side, and neither of
 * them is "nothing is wrong".
 *
 * H2.1 named all eleven, so the stand-in for an unnameable code here is
 * `collateral_value_short`, which no build names and the database does not
 * emit. That is the point: the mechanism has to hold for the twenty-ninth
 * rule somebody adds to the validator next, and nothing about it depends on
 * which codes happen to be unnamed today. The agreement between the two
 * vocabularies is pinned by `tests/db/supporting-documents.test.ts`, which
 * fails in either direction — a code the database gains, or one this build
 * names and the database cannot return.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { LOAN_APPROVAL_FAILURES } from '@/lib/domain/loan';

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

// `lib/data/loans.ts` carries `import 'server-only'`, which refuses to load
// in a client graph; the directive is the thing being relied on, not the thing
// being tested, so it is stubbed the way `refusal-destination.test.ts` does.
vi.mock('server-only', () => ({}));

// `cache()` is React's request-scoped memo. Unwrapping it is what lets each
// case here see its own mocked answer rather than the first one.
vi.mock('react', () => ({ cache: (fn: unknown) => fn }));

vi.mock('@/lib/logger', () => ({
  logger: { warn: mocks.warn, error: mocks.error, info: vi.fn(), debug: vi.fn() },
}));

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: () => Promise.resolve({ rpc: mocks.rpc }),
}));

const { loanApprovalFailures } = await import('@/lib/data/loans');

const LOAN_ID = '3f1c9d2a-7b4e-4c8f-9a1d-2e5b6c7d8e9f';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('reading why a loan cannot be approved', () => {
  it('returns the codes it recognises, with their detail', async () => {
    mocks.rpc.mockResolvedValue({
      data: [
        { failure_code: 'insufficient_guarantors', detail: '2' },
        { failure_code: 'supporting_documents_missing', detail: 'Business Loans' },
      ],
      error: null,
    });

    expect(await loanApprovalFailures(LOAN_ID)).toEqual([
      { code: 'insufficient_guarantors', detail: '2' },
      { code: 'supporting_documents_missing', detail: 'Business Loans' },
    ]);
  });

  it('uses a stand-in code that really is unnameable', () => {
    // Without this, the three tests below would quietly stop testing anything
    // the day somebody adds `collateral_value_short` to the vocabulary: they
    // would still pass, by taking the recognised path and asserting the
    // unrecognised answer, and nobody would know.
    expect([...LOAN_APPROVAL_FAILURES] as string[]).not.toContain(
      'collateral_value_short',
    );
  });

  it('returns nothing for a loan with nothing against it', async () => {
    mocks.rpc.mockResolvedValue({ data: [], error: null });

    // The only answer that enables the Approve control, which is why every
    // other branch in this file has to avoid producing it by accident.
    expect(await loanApprovalFailures(LOAN_ID)).toEqual([]);
  });

  it('reports a blocker when the validation cannot be read at all', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: '42501' } });

    expect(await loanApprovalFailures(LOAN_ID)).toEqual([
      { code: 'settings_unavailable', detail: null },
    ]);
    expect(mocks.warn).toHaveBeenCalled();
  });

  it('reports a blocker for a refusal this build cannot name', async () => {
    mocks.rpc.mockResolvedValue({
      data: [{ failure_code: 'collateral_value_short', detail: null }],
      error: null,
    });

    /*
      The defect, inverted. Before this the list came back empty and the
      screen said every rule was satisfied.

      The stand-in is a code the database does not have. It used to be
      `member_savings_missing`, one of the eleven real refusals this build
      could not name — and now names, which is why this test had to stop using
      it. The mechanism is what is under test, not the gap: it has to hold for
      the twenty-ninth rule somebody adds to the validator next, whatever it
      is called.
    */
    const failures = await loanApprovalFailures(LOAN_ID);

    expect(failures).toEqual([{ code: 'settings_unavailable', detail: null }]);
    expect(failures).not.toEqual([]);
  });

  it('logs the code it could not name, so the gap is findable', async () => {
    mocks.rpc.mockResolvedValue({
      data: [{ failure_code: 'collateral_value_short', detail: null }],
      error: null,
    });

    await loanApprovalFailures(LOAN_ID);

    // Silent to the approver, who can do nothing with the word; loud to
    // whoever maintains the vocabulary, who can.
    expect(mocks.error).toHaveBeenCalledWith(
      expect.stringContaining('codes this build does not recognise'),
      expect.objectContaining({ codes: ['collateral_value_short'] }),
    );
  });

  it('does not let a recognised code carry an unrecognised one through', async () => {
    mocks.rpc.mockResolvedValue({
      data: [
        { failure_code: 'insufficient_guarantors', detail: '2' },
        { failure_code: 'collateral_value_short', detail: null },
      ],
      error: null,
    });

    // The partial case is the dangerous one: a screen showing one real reason
    // looks like it is showing all of them, and an approver who clears the
    // guarantor would meet the second refusal at the decision. Reporting the
    // whole read as unreliable is the honest answer.
    expect(await loanApprovalFailures(LOAN_ID)).toEqual([
      { code: 'settings_unavailable', detail: null },
    ]);
  });

  it('treats a null row set as nothing rather than as a failure', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: null });

    // PostgREST returns null for an empty set from some shapes of call. That
    // is not an error and must not be reported as one.
    expect(await loanApprovalFailures(LOAN_ID)).toEqual([]);
  });
});

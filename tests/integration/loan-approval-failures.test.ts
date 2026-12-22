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
 * validation and an unnameable refusal are both reported as a blocker,
 * because "I could not tell" and "I do not know what this means" are the same
 * answer from the approver's side, and neither of them is "nothing is wrong".
 *
 * They are not, however, reported the same way, and the difference is the
 * correction INT-3 makes. Failing closed was first written as "replace the
 * whole list with `settings_unavailable`", which blocked the approval and
 * threw away every refusal the officer could have acted on — and said the
 * settings could not be read, which was not what had happened. Now every
 * recognised refusal is kept, with its own detail and therefore its own
 * remedy, and a single `unrecognised_refusal` is appended beside them.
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
      the thirty-first rule somebody adds to the validator next, whatever it
      is called.

      The code itself is the detail. It is the only handle anybody has on a
      refusal nobody can word, and it is what the person who can act on it
      will be asked for.
    */
    const failures = await loanApprovalFailures(LOAN_ID);

    expect(failures).toEqual([
      { code: 'unrecognised_refusal', detail: 'collateral_value_short' },
    ]);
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

  it('keeps a recognised code when an unrecognised one arrives with it', async () => {
    mocks.rpc.mockResolvedValue({
      data: [
        { failure_code: 'insufficient_guarantors', detail: '2' },
        { failure_code: 'collateral_value_short', detail: null },
      ],
      error: null,
    });

    /*
      The mixed case, which is the one the first fix got wrong.

      Both halves have to be true at once. The guarantor rule is real, it is
      nameable, and the officer can clear it — so it must still be on the
      screen, with its own number in it. And the refusal nobody can word is
      also real, so the approval must stay blocked after the guarantor is
      found: the list is not empty when the nameable part of it is cleared.

      What it must NOT do is what it used to: answer this read with one
      `settings_unavailable` and nothing else, leaving an officer with three
      things to fix and no way to learn what any of them were.
    */
    expect(await loanApprovalFailures(LOAN_ID)).toEqual([
      { code: 'insufficient_guarantors', detail: '2' },
      { code: 'unrecognised_refusal', detail: 'collateral_value_short' },
    ]);
  });

  it('treats a null row set as nothing rather than as a failure', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: null });

    // PostgREST returns null for an empty set from some shapes of call. That
    // is not an error and must not be reported as one.
    expect(await loanApprovalFailures(LOAN_ID)).toEqual([]);
  });
});

/*
  Several things wrong at once, and then cleared one at a time.

  Every test above puts one thing in front of the read. These put the shape a
  real application arrives in: a draft that is short of guarantors, has no
  document filed, and whose guarantor's age nobody has recorded — three
  refusals from one validator call, which is how `validate_loan_for_approval`
  answers. Nothing in the code under test imposes an order or a limit on them,
  and that is exactly the kind of fact a regression quietly breaks: the first
  version of failing closed collapsed a four-row answer to one row, and every
  test then in the file still passed, because each of them asked about a
  single row.

  The clearance sequence is the other half. An officer does not fix three
  things at once; they fix one, reload, and expect to see two. Each step here
  is its own read, with its own answer, which is what the screen really does
  between one reload and the next.
*/
describe('an application with several things outstanding', () => {
  const GUARANTORS = { failure_code: 'insufficient_guarantors', detail: '2' };
  const AGE = { failure_code: 'guarantor_age_unknown', detail: '1' };
  const DOCUMENT = {
    failure_code: 'supporting_documents_missing',
    detail: 'Business Loans',
  };
  const CONSENT = { failure_code: 'guarantor_consent_missing', detail: '1' };

  it('returns every one of them, in the order the validator asked them in', async () => {
    mocks.rpc.mockResolvedValue({
      data: [GUARANTORS, AGE, CONSENT, DOCUMENT],
      error: null,
    });

    // Four rows in, four out, each with its own detail — the detail is what
    // lets the screen say "two" and name the product rather than state the
    // rule in the abstract.
    expect(await loanApprovalFailures(LOAN_ID)).toEqual([
      { code: 'insufficient_guarantors', detail: '2' },
      { code: 'guarantor_age_unknown', detail: '1' },
      { code: 'guarantor_consent_missing', detail: '1' },
      { code: 'supporting_documents_missing', detail: 'Business Loans' },
    ]);
  });

  it('keeps all of them when an unnameable refusal arrives among them', async () => {
    mocks.rpc.mockResolvedValue({
      data: [
        GUARANTORS,
        AGE,
        { failure_code: 'collateral_value_short', detail: null },
        DOCUMENT,
      ],
      error: null,
    });

    // The three nameable refusals keep their place and their detail; the
    // fourth is appended as the warning, once, last, whatever position it
    // arrived in. Appending it last is deliberate: the things a person can
    // act on come first.
    expect(await loanApprovalFailures(LOAN_ID)).toEqual([
      { code: 'insufficient_guarantors', detail: '2' },
      { code: 'guarantor_age_unknown', detail: '1' },
      { code: 'supporting_documents_missing', detail: 'Business Loans' },
      { code: 'unrecognised_refusal', detail: 'collateral_value_short' },
    ]);
  });

  it('gathers several unnameable refusals into one warning, naming each', async () => {
    mocks.rpc.mockResolvedValue({
      data: [
        DOCUMENT,
        { failure_code: 'collateral_value_short', detail: null },
        { failure_code: 'some_future_rule', detail: 'whatever it carries' },
      ],
      error: null,
    });

    // One warning rather than two identical ones, because the sentence it
    // produces is the same either way and a screen repeating it twice says
    // nothing more. Both codes are in the detail, so neither is lost.
    const failures = await loanApprovalFailures(LOAN_ID);

    expect(failures).toHaveLength(2);
    expect(failures[1]).toEqual({
      code: 'unrecognised_refusal',
      detail: 'collateral_value_short, some_future_rule',
    });
    expect(mocks.error).toHaveBeenCalledWith(
      expect.stringContaining('codes this build does not recognise'),
      expect.objectContaining({
        codes: ['collateral_value_short', 'some_future_rule'],
      }),
    );
  });

  it('shortens the list by exactly the requirement that was cleared', async () => {
    // Four reads, as an officer would make them: find the guarantors, record
    // the age, take the consent, file the document. Each step must remove its
    // own refusal and leave the others standing — a read that cleared more
    // than was done would put the Approve control in front of somebody too
    // early, and one that cleared less would send them back to work already
    // finished.
    const steps: { rows: (typeof GUARANTORS)[]; left: string[] }[] = [
      {
        rows: [GUARANTORS, AGE, CONSENT, DOCUMENT],
        left: [
          'insufficient_guarantors',
          'guarantor_age_unknown',
          'guarantor_consent_missing',
          'supporting_documents_missing',
        ],
      },
      {
        rows: [AGE, CONSENT, DOCUMENT],
        left: [
          'guarantor_age_unknown',
          'guarantor_consent_missing',
          'supporting_documents_missing',
        ],
      },
      {
        rows: [CONSENT, DOCUMENT],
        left: ['guarantor_consent_missing', 'supporting_documents_missing'],
      },
      { rows: [DOCUMENT], left: ['supporting_documents_missing'] },
      { rows: [], left: [] },
    ];

    for (const step of steps) {
      mocks.rpc.mockResolvedValue({ data: step.rows, error: null });
      const failures = await loanApprovalFailures(LOAN_ID);
      expect(failures.map((failure) => failure.code)).toEqual(step.left);
    }
  });

  it('does not clear the approval while the unnameable refusal remains', async () => {
    // The same sequence, with one refusal nobody can word sitting underneath
    // it. Clearing all three nameable requirements empties the actionable
    // part of the list and must not empty the list: `blocked` is derived from
    // whether this is empty, so an empty answer here would hand somebody an
    // Approve control over a loan `approve_loan` will refuse.
    const sequence = [
      [GUARANTORS, AGE, { failure_code: 'collateral_value_short', detail: null }],
      [AGE, { failure_code: 'collateral_value_short', detail: null }],
      [{ failure_code: 'collateral_value_short', detail: null }],
    ];

    for (const rows of sequence) {
      mocks.rpc.mockResolvedValue({ data: rows, error: null });
      const failures = await loanApprovalFailures(LOAN_ID);

      expect(failures.length).toBeGreaterThan(0);
      expect(failures.at(-1)).toEqual({
        code: 'unrecognised_refusal',
        detail: 'collateral_value_short',
      });
    }
  });
});

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { RecordForm } from '@/components/agency/record-form';
import type { AgencyActionResult } from '@/lib/agency/actions';
import type { AgencyFloatRow, AgencyServiceTypeRow } from '@/lib/domain/agency';
import { toUgx } from '@/lib/domain/money';

/**
 * The agency recording form, and the one thing about it that is not visual.
 *
 * ## Why this file exists
 *
 * Phase 4D minted one idempotency key per mounted form. That is right for a
 * double tap and wrong for the thing a counter actually does: serve the next
 * customer. The second submission carried the first one's key, the database
 * returned the first transaction - correctly, because that is what an
 * idempotency key means - and this form reported success for money nobody
 * had recorded.
 *
 * The database now refuses a key reused against different details
 * (`tests/db/agency-transaction-engine.test.ts`), and that is the control.
 * This file asserts the other half: that the form retires a key when, and
 * only when, a transaction was actually recorded.
 *
 * ## What it cannot assert
 *
 * Anything about posting. The server action is a `'use server'` module
 * reaching `server-only` code, which refuses to load in a client graph - so
 * it is stubbed here, and the real path is driven in a browser against real
 * PostgreSQL by `tests/e2e/specs/agency.write.spec.ts`.
 */

const recordAgencyTransactionAction = vi.fn();

vi.mock('@/lib/agency/actions', () => ({
  recordAgencyTransactionAction: (
    previous: AgencyActionResult | undefined,
    formData: FormData,
  ) => recordAgencyTransactionAction(previous, formData) as unknown,
}));

const SERVICE: AgencyServiceTypeRow = {
  id: 'type-1',
  providerId: 'provider-1',
  providerName: 'MTN Mobile Money',
  code: 'MTN_DEP',
  name: 'Cash in to a wallet',
  direction: 'deposit',
  maxSingleTransaction: toUgx(2_000_000),
  requiresApprovalAbove: null,
  isActive: true,
  // §11.9. This service asks for nothing in particular, which is what keeps
  // the general wording on the identifier field below.
  requiresMeterNumber: false,
  requiresAccountNumber: false,
  requiresCustomerName: false,
};

const TILL: AgencyFloatRow = {
  floatAccountId: 'till-1',
  providerId: 'provider-1',
  providerCode: 'MTN',
  providerName: 'MTN Mobile Money',
  branchId: 'branch-1',
  branchCode: 'BR2601',
  tillName: 'main',
  tillIsActive: true,
  ledgerAccountCode: '1320.MTN.BR2601',
  balance: toUgx(1_500_000),
  providerIsActive: true,
  providerIsProvisional: false,
};

/**
 * The officer's own branch, which is the ordinary case at a counter.
 *
 * Phase 4E's correction: the branch is never assumed. A branch-assigned
 * officer records at theirs and the form says so; one with no branch has to
 * choose, which `agency-money.write.spec.ts` drives in a real browser.
 */
const OWN_BRANCH = { id: 'branch-1', branchCode: 'BR2601', name: 'Head Office' };

/** The key the form would send if it were submitted right now. */
function currentKey(container: HTMLElement): string {
  const field = container.querySelector<HTMLInputElement>('input[name="idempotencyKey"]');
  expect(field).not.toBeNull();
  return field?.value ?? '';
}

async function fillAndSubmit(
  user: ReturnType<typeof userEvent.setup>,
  details: { amount: string; customer: string; reference: string },
): Promise<void> {
  await user.clear(screen.getByLabelText(/amount/i));
  await user.type(screen.getByLabelText(/amount/i), details.amount);
  await user.type(screen.getByLabelText(/customer identifier/i), details.customer);
  await user.type(screen.getByLabelText(/provider reference/i), details.reference);
  await user.click(screen.getByRole('button', { name: /record transaction/i }));
}

describe('the agency recording form carries one key per submission', () => {
  it('keeps the key when a submission fails, and retires it when one succeeds', async () => {
    const user = userEvent.setup();

    // First submission fails: nothing was recorded, so the officer's retry
    // must be the same submission asked again.
    recordAgencyTransactionAction.mockResolvedValueOnce({
      ok: false,
      message: 'The provider is temporarily unavailable.',
    } satisfies AgencyActionResult);

    const { container } = render(
      <RecordForm
        services={[SERVICE]}
        tills={[TILL]}
        terms={{ 'provider-1': { rateBps: 150, fixed: null } }}
        branches={[OWN_BRANCH]}
        ownBranch={OWN_BRANCH}
      />,
    );

    const firstKey = currentKey(container);
    expect(firstKey).not.toBe('');

    await fillAndSubmit(user, {
      amount: '50000',
      customer: '+256770000001',
      reference: 'MP-0001',
    });

    expect(await screen.findByText(/temporarily unavailable/i)).toBeVisible();
    expect(currentKey(container)).toBe(firstKey);

    // And what the officer typed is still there. React resets an
    // uncontrolled form after a form action completes, whatever the action
    // returned - so before these fields were controlled, a failure left the
    // counter staring at a blank form with the customer still waiting and
    // no way to tell whether the money had moved.
    expect(screen.getByLabelText<HTMLInputElement>(/customer identifier/i).value).toBe(
      '+256770000001',
    );
    expect(screen.getByLabelText<HTMLInputElement>(/provider reference/i).value).toBe(
      'MP-0001',
    );
    expect(screen.getByLabelText<HTMLInputElement>(/amount/i).value).toBe('50000');

    // The retry: same key, so the database can tell it is the same
    // submission rather than a second customer.
    recordAgencyTransactionAction.mockResolvedValueOnce({
      ok: true,
      message: 'Saved to the counter register.',
    } satisfies AgencyActionResult);

    await user.click(screen.getByRole('button', { name: /record transaction/i }));
    expect(await screen.findByText(/saved to the counter register/i)).toBeVisible();

    const sent = recordAgencyTransactionAction.mock.calls.map(
      (call) => (call[1] as FormData).get('idempotencyKey') as string,
    );
    expect(sent).toEqual([firstKey, firstKey]);

    // Recorded. The next customer is a new transaction, so a new key.
    const secondKey = currentKey(container);
    expect(secondKey).not.toBe(firstKey);
  });

  it('clears the customer fields once a transaction is recorded', async () => {
    const user = userEvent.setup();
    recordAgencyTransactionAction.mockResolvedValue({
      ok: true,
      message: 'Saved to the counter register.',
    } satisfies AgencyActionResult);

    render(
      <RecordForm
        services={[SERVICE]}
        tills={[TILL]}
        terms={{ 'provider-1': { rateBps: 150, fixed: null } }}
        branches={[OWN_BRANCH]}
        ownBranch={OWN_BRANCH}
      />,
    );

    await fillAndSubmit(user, {
      amount: '50000',
      customer: '+256770000002',
      reference: 'MP-0002',
    });
    expect(await screen.findByText(/saved to the counter register/i)).toBeVisible();

    // A form still showing the last customer is a form that invites
    // recording them twice.
    expect(screen.getByLabelText<HTMLInputElement>(/amount/i).value).toBe('');
    expect(screen.getByLabelText<HTMLInputElement>(/customer identifier/i).value).toBe(
      '',
    );
    expect(screen.getByLabelText<HTMLInputElement>(/provider reference/i).value).toBe('');

    // The service stays chosen: a counter works one provider at a time, and
    // re-choosing it per customer is how an officer posts to the wrong till.
    expect(screen.getByLabelText<HTMLSelectElement>(/^service$/i).value).toBe('type-1');
  });

  it('sends a different key for a second customer recorded without reloading', async () => {
    // The defect, stated as the behaviour that replaces it. Two customers,
    // one mounted form, no reload: two keys.
    const user = userEvent.setup();
    recordAgencyTransactionAction.mockResolvedValue({
      ok: true,
      message: 'Saved to the counter register.',
    } satisfies AgencyActionResult);

    render(
      <RecordForm
        services={[SERVICE]}
        tills={[TILL]}
        terms={{ 'provider-1': { rateBps: 150, fixed: null } }}
        branches={[OWN_BRANCH]}
        ownBranch={OWN_BRANCH}
      />,
    );

    await fillAndSubmit(user, {
      amount: '50000',
      customer: '+256770000003',
      reference: 'MP-0003',
    });
    expect(await screen.findByText(/saved to the counter register/i)).toBeVisible();

    await fillAndSubmit(user, {
      amount: '75000',
      customer: '+256770000004',
      reference: 'MP-0004',
    });

    const sent = recordAgencyTransactionAction.mock.calls.map((call) => ({
      key: (call[1] as FormData).get('idempotencyKey') as string,
      customer: (call[1] as FormData).get('customerIdentifier') as string,
      amount: (call[1] as FormData).get('principalAmount') as string,
    }));

    expect(sent).toHaveLength(2);
    expect(sent[0]?.customer).toBe('+256770000003');
    expect(sent[1]?.customer).toBe('+256770000004');
    expect(sent[1]?.amount).toBe('75000');
    expect(sent[1]?.key).not.toBe(sent[0]?.key);
  });

  it('cannot be submitted twice while the first submission is in flight', async () => {
    // The double tap. React keeps the action pending and the button
    // disabled throughout, so the second press never reaches the server at
    // all - and if one ever did, it would carry the same key.
    const user = userEvent.setup();
    let release: ((value: AgencyActionResult) => void) | undefined;
    recordAgencyTransactionAction.mockImplementationOnce(
      () =>
        new Promise<AgencyActionResult>((resolve) => {
          release = resolve;
        }),
    );

    render(
      <RecordForm
        services={[SERVICE]}
        tills={[TILL]}
        terms={{ 'provider-1': { rateBps: 150, fixed: null } }}
        branches={[OWN_BRANCH]}
        ownBranch={OWN_BRANCH}
      />,
    );

    await fillAndSubmit(user, {
      amount: '50000',
      customer: '+256770000005',
      reference: 'MP-0005',
    });

    const button = screen.getByRole('button', { name: /record transaction/i });
    expect(button).toBeDisabled();
    await user.click(button);
    expect(recordAgencyTransactionAction).toHaveBeenCalledTimes(1);

    release?.({ ok: true, message: 'Saved to the counter register.' });
    expect(await screen.findByText(/saved to the counter register/i)).toBeVisible();
  });
});

/**
 * The withdrawal fee mode at the counter — decision OD-5.
 *
 * The database has carried this since Phase 4E and the form was the one caller
 * never passing it, so every fee a cashier recorded was booked as deducted
 * including the ones physically collected. These assert what the form now
 * sends, because "the argument exists" was true throughout the defect.
 */
const WITHDRAWAL: AgencyServiceTypeRow = {
  ...SERVICE,
  id: 'type-2',
  code: 'MTN_WDR',
  name: 'Cash out of a wallet',
  direction: 'withdrawal',
};

/** The last FormData the mocked action was called with. */
function lastSubmission(): FormData {
  const calls = recordAgencyTransactionAction.mock.calls;
  return calls[calls.length - 1]?.[1] as FormData;
}

function renderCounter(service: AgencyServiceTypeRow) {
  return render(
    <RecordForm
      services={[service]}
      tills={[TILL]}
      terms={{ 'provider-1': { rateBps: 150, fixed: null } }}
      branches={[OWN_BRANCH]}
      ownBranch={OWN_BRANCH}
    />,
  );
}

describe('the counter says how a withdrawal fee crossed it', () => {
  it('offers no mode on a deposit, where the fee is always on top', () => {
    renderCounter(SERVICE);

    // Not "hidden": absent. A control the database would refuse is not a
    // control, and the fee box keeps its own wording.
    expect(screen.queryByLabelText(/^customer fee$/i)).toBeNull();
    expect(screen.getByLabelText(/^customer fee \(ugx\)/i)).toBeVisible();
  });

  it('asks the fee question before the figure on a withdrawal', () => {
    renderCounter(WITHDRAWAL);

    const mode = screen.getByLabelText<HTMLSelectElement>(/^customer fee$/i);
    expect(mode).toBeVisible();
    // "No fee" is the default, which is what most of a counter's day is and
    // what every transaction recorded before this correction carried.
    expect(mode.value).toBe('');

    // And with no fee there is no amount box to leave inconsistent with it.
    // "A mode with no fee" is refused by two database constraints; the form
    // makes it unreachable rather than recoverable.
    expect(screen.queryByLabelText(/fee amount \(ugx\)/i)).toBeNull();
  });

  it.each([
    ['deduct_from_payout', /receives the amount less the fee/i],
    ['collect_separately', /receives the whole amount/i],
  ] as const)('sends %s exactly as the RPC argument needs it', async (mode, wording) => {
    const user = userEvent.setup();
    recordAgencyTransactionAction.mockResolvedValue({
      ok: true,
      message: 'Saved to the counter register.',
    } satisfies AgencyActionResult);

    renderCounter(WITHDRAWAL);

    // The option says what happens to the customer's money, not the column
    // value: a cashier choosing between "deduct_from_payout" and
    // "collect_separately" is reading a schema, not a counter.
    expect(screen.getByRole('option', { name: wording })).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText(/^customer fee$/i), mode);
    await user.clear(screen.getByLabelText(/fee amount \(ugx\)/i));
    await user.type(screen.getByLabelText(/fee amount \(ugx\)/i), '500');
    await user.clear(screen.getByLabelText(/^amount \(ugx\)/i));
    await user.type(screen.getByLabelText(/^amount \(ugx\)/i), '50000');
    await user.type(screen.getByLabelText(/customer identifier/i), '+256770000010');
    await user.type(screen.getByLabelText(/provider reference/i), 'MM-5001');
    await user.click(screen.getByRole('button', { name: /record transaction/i }));

    expect(await screen.findByText(/saved to the counter register/i)).toBeVisible();
    const sent = lastSubmission();
    expect(sent.get('customerFeeMode')).toBe(mode);
    expect(sent.get('customerFee')).toBe('500');
    expect(sent.get('principalAmount')).toBe('50000');
  });

  it('says what will cross the counter, differently for each mode', async () => {
    const user = userEvent.setup();
    renderCounter(WITHDRAWAL);

    await user.clear(screen.getByLabelText(/^amount \(ugx\)/i));
    await user.type(screen.getByLabelText(/^amount \(ugx\)/i), '50000');
    await user.selectOptions(
      screen.getByLabelText(/^customer fee$/i),
      'deduct_from_payout',
    );
    await user.clear(screen.getByLabelText(/fee amount \(ugx\)/i));
    await user.type(screen.getByLabelText(/fee amount \(ugx\)/i), '500');

    // Deducted: one movement, and the customer gets 49,500.
    const deducted = screen.getByText(/what crosses the counter/i).closest('div');
    expect(deducted?.textContent).toMatch(/49,500/);
    expect(deducted?.textContent).toMatch(/already taken out/i);

    await user.selectOptions(
      screen.getByLabelText(/^customer fee$/i),
      'collect_separately',
    );
    await user.clear(screen.getByLabelText(/fee amount \(ugx\)/i));
    await user.type(screen.getByLabelText(/fee amount \(ugx\)/i), '500');

    // Collected: two movements, and the customer gets the whole 50,000. The
    // drawer ends at the same figure either way, which is exactly why the
    // officer needs to be told which one they have chosen.
    const collected = screen.getByText(/what crosses the counter/i).closest('div');
    expect(collected?.textContent).toMatch(/50,000/);
    expect(collected?.textContent).toMatch(/hands over/i);
    expect(collected?.textContent).toMatch(/500/);
  });

  it('sends no mode when there is no fee, and an explicit zero with it', async () => {
    const user = userEvent.setup();
    recordAgencyTransactionAction.mockResolvedValue({
      ok: true,
      message: 'Saved to the counter register.',
    } satisfies AgencyActionResult);

    renderCounter(WITHDRAWAL);

    await user.clear(screen.getByLabelText(/^amount \(ugx\)/i));
    await user.type(screen.getByLabelText(/^amount \(ugx\)/i), '20000');
    await user.type(screen.getByLabelText(/customer identifier/i), '+256770000011');
    await user.type(screen.getByLabelText(/provider reference/i), 'MM-5002');
    await user.click(screen.getByRole('button', { name: /record transaction/i }));

    expect(await screen.findByText(/saved to the counter register/i)).toBeVisible();
    const sent = lastSubmission();
    expect(sent.get('customerFeeMode')).toBe('');
    expect(sent.get('customerFee')).toBe('0');
  });

  it('returns the figure to zero when the fee is waived', async () => {
    const user = userEvent.setup();
    recordAgencyTransactionAction.mockResolvedValue({
      ok: true,
      message: 'Saved to the counter register.',
    } satisfies AgencyActionResult);

    renderCounter(WITHDRAWAL);

    await user.selectOptions(
      screen.getByLabelText(/^customer fee$/i),
      'collect_separately',
    );
    await user.clear(screen.getByLabelText(/fee amount \(ugx\)/i));
    await user.type(screen.getByLabelText(/fee amount \(ugx\)/i), '700');

    // Changing their mind. A figure left behind but hidden is how a counter
    // records a fee it meant to waive, so the amount goes with the mode.
    await user.selectOptions(screen.getByLabelText(/^customer fee$/i), '');
    expect(screen.queryByLabelText(/fee amount \(ugx\)/i)).toBeNull();

    await user.selectOptions(
      screen.getByLabelText(/^customer fee$/i),
      'deduct_from_payout',
    );
    expect(screen.getByLabelText<HTMLInputElement>(/fee amount \(ugx\)/i).value).toBe(
      '0',
    );
  });

  it('keeps the mode and the figure through a refusal', async () => {
    const user = userEvent.setup();
    recordAgencyTransactionAction.mockResolvedValueOnce({
      ok: false,
      message: 'That till belongs to a different branch.',
    } satisfies AgencyActionResult);

    renderCounter(WITHDRAWAL);

    await user.selectOptions(
      screen.getByLabelText(/^customer fee$/i),
      'collect_separately',
    );
    await user.clear(screen.getByLabelText(/fee amount \(ugx\)/i));
    await user.type(screen.getByLabelText(/fee amount \(ugx\)/i), '500');
    await user.clear(screen.getByLabelText(/^amount \(ugx\)/i));
    await user.type(screen.getByLabelText(/^amount \(ugx\)/i), '50000');
    await user.type(screen.getByLabelText(/customer identifier/i), '+256770000012');
    await user.type(screen.getByLabelText(/provider reference/i), 'MM-5003');
    await user.click(screen.getByRole('button', { name: /record transaction/i }));

    expect(await screen.findByText(/different branch/i)).toBeVisible();

    // Everything the officer answered is still on the screen. A refusal that
    // cleared the mode would be worse than one that cleared a text box: the
    // officer would retype the figure, not notice the mode had reverted, and
    // record the money as deducted when it was collected.
    expect(screen.getByLabelText<HTMLSelectElement>(/^customer fee$/i).value).toBe(
      'collect_separately',
    );
    expect(screen.getByLabelText<HTMLInputElement>(/fee amount \(ugx\)/i).value).toBe(
      '500',
    );
    expect(screen.getByLabelText<HTMLInputElement>(/^amount \(ugx\)/i).value).toBe(
      '50000',
    );
    expect(screen.getByLabelText<HTMLInputElement>(/provider reference/i).value).toBe(
      'MM-5003',
    );
  });

  it('clears the mode once a transaction is recorded, so the next customer starts fresh', async () => {
    const user = userEvent.setup();
    recordAgencyTransactionAction.mockResolvedValue({
      ok: true,
      message: 'Saved to the counter register.',
    } satisfies AgencyActionResult);

    renderCounter(WITHDRAWAL);

    await user.selectOptions(
      screen.getByLabelText(/^customer fee$/i),
      'deduct_from_payout',
    );
    await user.clear(screen.getByLabelText(/fee amount \(ugx\)/i));
    await user.type(screen.getByLabelText(/fee amount \(ugx\)/i), '500');
    await user.clear(screen.getByLabelText(/^amount \(ugx\)/i));
    await user.type(screen.getByLabelText(/^amount \(ugx\)/i), '50000');
    await user.type(screen.getByLabelText(/customer identifier/i), '+256770000013');
    await user.type(screen.getByLabelText(/provider reference/i), 'MM-5004');
    await user.click(screen.getByRole('button', { name: /record transaction/i }));

    expect(await screen.findByText(/saved to the counter register/i)).toBeVisible();

    // The next customer's fee is their own. Carrying the last one's mode is
    // how a waived fee becomes a charged one.
    expect(screen.getByLabelText<HTMLSelectElement>(/^customer fee$/i).value).toBe('');
    expect(screen.queryByLabelText(/fee amount \(ugx\)/i)).toBeNull();
  });
});

/**
 * What a refusal must not move — found while verifying the fee mode.
 *
 * React restores a controlled input after a form action and does not restore a
 * controlled select, and `formData.get()` reads the DOM. So every select on
 * this form reverted to its first option on a resolved submission while the
 * state kept the officer's choice, and a retry after a refusal sent the
 * reverted value. For the service that is a transaction recorded against
 * another provider; for the till it is value taken out of another float
 * account; for the fee mode it is a collected fee booked as a deducted one.
 *
 * These are the assertions that would have caught it.
 */
describe('a refusal leaves every choice where the officer left it', () => {
  const SECOND: AgencyServiceTypeRow = {
    ...SERVICE,
    id: 'type-3',
    code: 'MTN_BILL',
    name: 'Pay a bill',
    direction: 'payment',
  };

  const SECOND_TILL: AgencyFloatRow = {
    ...TILL,
    floatAccountId: 'till-2',
    tillName: 'Counter two',
  };

  it('keeps the service that was chosen, and submits it on the retry', async () => {
    const user = userEvent.setup();
    recordAgencyTransactionAction.mockResolvedValue({
      ok: false,
      message: 'That provider reference is already recorded.',
    } satisfies AgencyActionResult);

    render(
      <RecordForm
        services={[SERVICE, SECOND]}
        tills={[TILL]}
        terms={{ 'provider-1': { rateBps: 150, fixed: null } }}
        branches={[OWN_BRANCH]}
        ownBranch={OWN_BRANCH}
      />,
    );

    // The second service, not the first — the first is what a reverted select
    // would show and send.
    await user.selectOptions(screen.getByLabelText(/^service$/i), 'type-3');
    await user.clear(screen.getByLabelText(/^amount \(ugx\)/i));
    await user.type(screen.getByLabelText(/^amount \(ugx\)/i), '30000');
    await user.type(screen.getByLabelText(/customer identifier/i), '+256770000020');
    await user.type(screen.getByLabelText(/provider reference/i), 'BILL-1');
    await user.click(screen.getByRole('button', { name: /record transaction/i }));

    expect(await screen.findByText(/already recorded/i)).toBeVisible();
    expect(screen.getByLabelText<HTMLSelectElement>(/^service$/i).value).toBe('type-3');

    // The retry. This is the assertion that matters: the officer corrects the
    // reference and presses Record, and the money goes to the service they
    // chose rather than the first one in the list.
    await user.clear(screen.getByLabelText(/provider reference/i));
    await user.type(screen.getByLabelText(/provider reference/i), 'BILL-2');
    await user.click(screen.getByRole('button', { name: /record transaction/i }));

    expect(lastSubmission().get('transactionTypeId')).toBe('type-3');
  });

  it('keeps the till that was chosen, and submits it on the retry', async () => {
    const user = userEvent.setup();
    recordAgencyTransactionAction.mockResolvedValue({
      ok: false,
      message: 'That provider reference is already recorded.',
    } satisfies AgencyActionResult);

    render(
      <RecordForm
        services={[SERVICE]}
        tills={[TILL, SECOND_TILL]}
        terms={{ 'provider-1': { rateBps: 150, fixed: null } }}
        branches={[OWN_BRANCH]}
        ownBranch={OWN_BRANCH}
      />,
    );

    await user.selectOptions(screen.getByLabelText(/^float till$/i), 'till-2');
    await user.clear(screen.getByLabelText(/^amount \(ugx\)/i));
    await user.type(screen.getByLabelText(/^amount \(ugx\)/i), '30000');
    await user.type(screen.getByLabelText(/customer identifier/i), '+256770000021');
    await user.type(screen.getByLabelText(/provider reference/i), 'TILL-1');
    await user.click(screen.getByRole('button', { name: /record transaction/i }));

    expect(await screen.findByText(/already recorded/i)).toBeVisible();
    expect(screen.getByLabelText<HTMLSelectElement>(/^float till$/i).value).toBe(
      'till-2',
    );

    await user.clear(screen.getByLabelText(/provider reference/i));
    await user.type(screen.getByLabelText(/provider reference/i), 'TILL-2');
    await user.click(screen.getByRole('button', { name: /record transaction/i }));

    // A till is a float account. Posting against the wrong one takes value out
    // of a balance nobody drew down.
    expect(lastSubmission().get('floatAccountId')).toBe('till-2');
  });

  it('keeps the branch that was chosen by a Head Office officer', async () => {
    const user = userEvent.setup();
    recordAgencyTransactionAction.mockResolvedValue({
      ok: false,
      message: 'That provider reference is already recorded.',
    } satisfies AgencyActionResult);

    const OTHER_BRANCH = { ...OWN_BRANCH, id: 'branch-2', branchCode: 'BR2' };

    render(
      <RecordForm
        services={[SERVICE]}
        tills={[]}
        terms={{ 'provider-1': { rateBps: 150, fixed: null } }}
        branches={[OWN_BRANCH, OTHER_BRANCH]}
        // No branch of their own, so the branch has to be said.
        ownBranch={null}
      />,
    );

    await user.selectOptions(screen.getByLabelText(/^branch$/i), 'branch-2');
    await user.clear(screen.getByLabelText(/^amount \(ugx\)/i));
    await user.type(screen.getByLabelText(/^amount \(ugx\)/i), '30000');
    await user.type(screen.getByLabelText(/customer identifier/i), '+256770000022');
    await user.type(screen.getByLabelText(/provider reference/i), 'BR-1');
    await user.click(screen.getByRole('button', { name: /record transaction/i }));

    expect(await screen.findByText(/already recorded/i)).toBeVisible();
    expect(screen.getByLabelText<HTMLSelectElement>(/^branch$/i).value).toBe('branch-2');

    await user.clear(screen.getByLabelText(/provider reference/i));
    await user.type(screen.getByLabelText(/provider reference/i), 'BR-2');
    await user.click(screen.getByRole('button', { name: /record transaction/i }));

    // The branch decides which drawer the cash moves through.
    expect(lastSubmission().get('branchId')).toBe('branch-2');
  });
});

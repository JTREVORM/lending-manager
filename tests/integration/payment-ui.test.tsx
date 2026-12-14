import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { LoanBalanceSummary } from '@/components/payments/loan-balance-summary';
import { PaymentForm } from '@/components/payments/payment-form';
import { PaymentCorrection } from '@/components/payments/payment-correction';
import { PaymentReceipt } from '@/components/payments/payment-receipt';
import { PaymentRegister, type PaymentRow } from '@/components/payments/payment-register';
import { PaymentReversalPanel } from '@/components/payments/payment-reversal-panel';
import { PortalPaymentHistory } from '@/components/payments/portal-payment-history';
import { toBusinessDate } from '@/lib/domain/datetime';
import { toUgx } from '@/lib/domain/money';
import type { PaymentObligation } from '@/lib/domain/payment';
import { DOCUMENT_BRANDING } from '../helpers/branding';
import { TEST_CHANNELS, TEST_METHOD_LABELS } from '../helpers/channels';
import { getByCompositeText } from '../helpers/text';

/**
 * The Phase 6 screens.
 *
 * Browser-level layout verification needs a live Supabase instance, which this
 * environment cannot run. These assertions cover what can be checked without
 * one, and for a payment screen the most important are:
 *
 *   - the **confirmation step** shows the figures before the money is
 *     committed, because a mistyped amount is far cheaper to catch than to
 *     reverse;
 *   - a **reversal** never reads as a deletion;
 *   - a **reversed receipt** still exists and says so;
 *   - and nothing anywhere shows a figure the ledger does not support.
 */

vi.mock('next/navigation', () => ({
  usePathname: () => '/payments',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

/**
 * The Server Action module is stubbed.
 *
 * It is a `'use server'` module reaching `server-only` code, which refuses to
 * load in a client-component graph — correctly, since that guard keeps the
 * secret key out of the browser bundle. What the actions *do* is tested where
 * it is enforced: `tests/db/payment-posting.test.ts` drives every rule as a
 * real database role.
 */
vi.mock('@/lib/payments/actions', () => ({
  recordPaymentAction: vi.fn(),
  reversePaymentAction: vi.fn(),
  mintIdempotencyKey: vi.fn(),
}));

const TIMEZONE = 'Africa/Kampala';

/** Three UGX 4,000 collections — principal 3,000, interest 1,000. */
function obligations(): readonly PaymentObligation[] {
  return [1, 2, 3].map((number) => ({
    obligationId: `inst-${String(number)}`,
    kind: 'installment' as const,
    sequenceNumber: number,
    effectiveDate: toBusinessDate(`2026-11-0${String(number)}`),
    expectedAmount: toUgx(4_000),
    scheduledPrincipal: toUgx(3_000),
    scheduledInterest: toUgx(1_000),
    scheduledPenalty: toUgx(0),
    allocatedAmount: toUgx(0),
    allocatedPrincipal: toUgx(0),
    allocatedInterest: toUgx(0),
    allocatedPenalty: toUgx(0),
  }));
}

const FORM_PROPS = {
  loanId: '11111111-2222-4333-8444-555555555555',
  loanNumber: 'LN260001',
  clientName: 'Amina Nakato',
  clientNumber: 'CL26001',
  obligations: obligations(),
  outstanding: 12_000,
  unpaidDue: 4_000,
  minimumPayment: 4_000,
  idempotencyKey: '99999999-8888-4777-8666-555555555555',
  /**
   * The channel register, as the page reads it. Phase 7, F17: the form has no
   * list of its own, so every assertion below about the method choices is an
   * assertion about this register — the four seeded channels and one the
   * Owner added afterwards.
   */
  channels: TEST_CHANNELS,
} as const;

// ---------------------------------------------------------------------------
// The payment form
// ---------------------------------------------------------------------------

describe('the payment form', () => {
  it('shows the borrower, the loan, what is due and the balance', () => {
    render(<PaymentForm {...FORM_PROPS} />);

    expect(screen.getByText('Amina Nakato')).toBeInTheDocument();
    expect(screen.getByText('CL26001')).toBeInTheDocument();
    expect(screen.getByText('LN260001')).toBeInTheDocument();
    // Both figures appear twice — in the summary and in the amount hint.
    expect(screen.getAllByText(/UGX\s*4,000/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/UGX\s*12,000/).length).toBeGreaterThan(0);
  });

  it('prefills the amount with what is due now', () => {
    // The fast collection flow: the borrower has almost certainly come to pay
    // what is due, so the staff member should not have to type it.
    render(<PaymentForm {...FORM_PROPS} />);

    const amount = screen.getByLabelText(/Amount received/i);
    expect(amount).toHaveValue('4000');
  });

  it('carries the idempotency key as a hidden field', () => {
    // Minted when the form rendered, so a double tap sends the same key and
    // the database returns the payment that already exists.
    const { container } = render(<PaymentForm {...FORM_PROPS} />);

    const hidden = container.querySelector('input[name="idempotencyKey"]');

    expect(hidden).not.toBeNull();
    expect(hidden).toHaveValue(FORM_PROPS.idempotencyKey);
  });

  it('states the minimum and the maximum it will accept', () => {
    render(<PaymentForm {...FORM_PROPS} />);

    expect(screen.getByText(/At least UGX\s*4,000/)).toBeInTheDocument();
    expect(screen.getByText(/at most UGX\s*12,000/)).toBeInTheDocument();
  });

  it('previews how the payment would be applied', async () => {
    const user = userEvent.setup();
    render(<PaymentForm {...FORM_PROPS} />);

    const amount = screen.getByLabelText(/Amount received/i);
    await user.clear(amount);
    await user.type(amount, '10000');

    // 4,000 + 4,000 + 2,000 across three collections.
    expect(screen.getByText(/would cover 3 collections/i)).toBeInTheDocument();
    // Interest-first: 3,000 principal twice plus 1,000 on the third = 7,000
    // principal; 1,000 interest three times = 3,000.
    expect(getByCompositeText(/UGX\s*7,000 principal/)).toBeInTheDocument();
    expect(getByCompositeText(/UGX\s*3,000 interest/)).toBeInTheDocument();
    expect(getByCompositeText(/Balance afterwards UGX\s*2,000/)).toBeInTheDocument();
  });

  it('says plainly when a payment would settle the loan', async () => {
    const user = userEvent.setup();
    render(<PaymentForm {...FORM_PROPS} />);

    const amount = screen.getByLabelText(/Amount received/i);
    await user.clear(amount);
    await user.type(amount, '12000');

    expect(screen.getByText(/settles the loan in full/i)).toBeInTheDocument();
  });

  it('warns before the staff member commits, when the amount is below the minimum', async () => {
    const user = userEvent.setup();
    render(<PaymentForm {...FORM_PROPS} />);

    const amount = screen.getByLabelText(/Amount received/i);
    await user.clear(amount);
    await user.type(amount, '2000');

    expect(screen.getByText(/smallest payment accepted now/i)).toBeInTheDocument();
    // And there is no way forward.
    expect(screen.getByRole('button', { name: /Continue/i })).toBeDisabled();
  });

  it('warns when the amount is above the outstanding balance', async () => {
    const user = userEvent.setup();
    render(<PaymentForm {...FORM_PROPS} />);

    const amount = screen.getByLabelText(/Amount received/i);
    await user.clear(amount);
    await user.type(amount, '20000');

    expect(screen.getByText(/more than this loan still owes/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Continue/i })).toBeDisabled();
  });

  it('asks for a reference only where the channel carries one', async () => {
    const user = userEvent.setup();
    render(<PaymentForm {...FORM_PROPS} />);

    // Cash: no field at all, rather than a field that would be refused.
    expect(screen.queryByLabelText(/Transaction reference/i)).toBeNull();
    expect(screen.getByText(/carry no external reference/i)).toBeInTheDocument();

    await user.click(screen.getByText('MTN Mobile Money'));

    expect(screen.getByLabelText(/Transaction reference/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Transaction reference/i)).toBeRequired();

    // Phase 7, F17: and back to none for the channel the Owner registered,
    // which carries no reference and is not called "cash". A form that read
    // the rule off the method's *name* would ask for one here.
    await user.click(screen.getByText('Sacco counter'));

    expect(screen.queryByLabelText(/Transaction reference/i)).toBeNull();
    expect(screen.getByText(/Sacco counter payments carry no/i)).toBeInTheDocument();
  });

  it('will not go forward on Mobile Money until the reference is entered', async () => {
    // Found by recording a payment in a browser. `Continue` is a
    // `type="button"`, so the browser's own `required` validation never runs
    // — a cashier could select MTN, leave the reference blank, read the whole
    // allocation on the confirmation screen, press "Record UGX …" and only
    // then be told what was missing. The reference is also what stops the
    // same transfer being recorded twice, so it is not a detail to collect
    // after the figures have been agreed.
    const user = userEvent.setup();
    render(<PaymentForm {...FORM_PROPS} />);

    // Cash is complete without one.
    expect(screen.getByRole('button', { name: /Continue/i })).toBeEnabled();

    await user.click(screen.getByText('MTN Mobile Money'));
    expect(screen.getByRole('button', { name: /Continue/i })).toBeDisabled();

    // Whitespace is not a reference.
    await user.type(screen.getByLabelText(/Transaction reference/i), '   ');
    expect(screen.getByRole('button', { name: /Continue/i })).toBeDisabled();

    await user.clear(screen.getByLabelText(/Transaction reference/i));
    await user.type(screen.getByLabelText(/Transaction reference/i), 'MP260104.1234');
    expect(screen.getByRole('button', { name: /Continue/i })).toBeEnabled();

    // And switching back to cash does not strand the form.
    await user.click(screen.getByText('Cash'));
    expect(screen.getByRole('button', { name: /Continue/i })).toBeEnabled();
  });

  it('offers the register, and only the register', () => {
    // Phase 7, F17. This asserted "exactly the four confirmed methods", which
    // is what made a fifth channel impossible: the four were literals in this
    // component. The form now renders the rows it is handed, so what it
    // offers is exactly the business's own list — including `sacco_counter`,
    // which exists in no union anywhere in the source.
    render(<PaymentForm {...FORM_PROPS} />);

    for (const channel of TEST_CHANNELS) {
      expect(screen.getByText(channel.name), channel.code).toBeInTheDocument();
    }

    const offered = screen.getAllByRole('radio', { hidden: true });
    expect(offered).toHaveLength(TEST_CHANNELS.length);

    // And nothing beyond it: a cheque is not in this register, so it is not
    // on this form.
    expect(screen.queryByText(/cheque/i)).toBeNull();
  });

  it('will not go forward on a bank transfer until its reference is entered', async () => {
    // The same rule as Mobile Money, and from the same place: the channel's
    // own row. Phase 7, F17 also made the field's wording come from the
    // register — the hint names the channel that issued the reference, so a
    // cashier is told where to look without the label being chosen per
    // method in this file.
    const user = userEvent.setup();
    render(<PaymentForm {...FORM_PROPS} />);

    await user.click(screen.getByText('Bank transfer'));
    expect(screen.getByRole('button', { name: /Continue/i })).toBeDisabled();

    const field = screen.getByLabelText(/Transaction reference/i);
    expect(screen.getByText(/exactly as Bank transfer issued it/i)).toBeInTheDocument();
    // And the warning that was missing on 9 December 2026.
    expect(screen.getByText(/Not today’s date/i)).toBeInTheDocument();

    await user.type(field, 'FT26100800123');
    expect(screen.getByRole('button', { name: /Continue/i })).toBeEnabled();
  });

  // =======================================================================
  describe('where focus goes when the confirmation appears', () => {
    /**
     * Step one unmounts when step two appears, so the control that was
     * focused stops existing and the browser drops focus to `<body>`:
     * somebody working by keyboard is returned to the top of the document and
     * has to tab back down past the whole navigation, and somebody using a
     * screen reader is told nothing — the screen changed and the only
     * indication was visual.
     *
     * Asserted here rather than in a browser because nothing about the
     * rendered output looks wrong when focus is in the wrong place, which is
     * exactly how it gets lost again.
     */

    it('the panel takes focus, not the button that commits the payment', async () => {
      const user = userEvent.setup();
      render(<PaymentForm {...FORM_PROPS} />);

      await user.click(screen.getByRole('button', { name: /Continue/i }));

      const panel = screen
        .getByRole('heading', { name: /Confirm this payment/i })
        .closest('[tabindex="-1"]');

      expect(panel).not.toBeNull();
      expect(document.activeElement).toBe(panel);
    });

    it('the focused panel names itself, so it is announced', async () => {
      const user = userEvent.setup();
      render(<PaymentForm {...FORM_PROPS} />);

      await user.click(screen.getByRole('button', { name: /Continue/i }));

      const panel = document.activeElement as HTMLElement;
      const labelledBy = panel.getAttribute('aria-labelledby');

      expect(labelledBy).toBe('confirm-payment-heading');
      expect(document.getElementById(labelledBy ?? '')?.textContent).toMatch(
        /Confirm this payment/i,
      );
    });

    it('does not steal focus back once somebody has moved on', async () => {
      const user = userEvent.setup();
      render(<PaymentForm {...FORM_PROPS} />);

      await user.click(screen.getByRole('button', { name: /Continue/i }));

      const record = screen.getByRole('button', { name: /^Record /i });
      record.focus();
      expect(document.activeElement).toBe(record);

      // A later render must leave them where they are. Taking focus on every
      // render rather than on the transition would be its own bug.
      await user.hover(record);
      expect(document.activeElement).toBe(record);
    });
  });

  describe('the confirmation step', () => {
    it('shows every figure the specification requires before posting', async () => {
      const user = userEvent.setup();
      render(<PaymentForm {...FORM_PROPS} />);

      const amount = screen.getByLabelText(/Amount received/i);
      await user.clear(amount);
      await user.type(amount, '10000');
      await user.click(screen.getByRole('button', { name: /Continue/i }));

      expect(screen.getByText(/Confirm this payment/i)).toBeInTheDocument();

      // Client, loan, amount, method, balance before and after.
      expect(screen.getByText('Borrower')).toBeInTheDocument();
      expect(screen.getByText('Loan')).toBeInTheDocument();
      expect(screen.getByText('Amount')).toBeInTheDocument();
      expect(screen.getByText('Method')).toBeInTheDocument();
      expect(screen.getByText('Balance before')).toBeInTheDocument();
      expect(screen.getByText('Balance after')).toBeInTheDocument();

      expect(screen.getAllByText(/UGX\s*10,000/).length).toBeGreaterThan(0);
    });

    it('shows the allocation, collection by collection', async () => {
      const user = userEvent.setup();
      render(<PaymentForm {...FORM_PROPS} />);

      const amount = screen.getByLabelText(/Amount received/i);
      await user.clear(amount);
      await user.type(amount, '10000');
      await user.click(screen.getByRole('button', { name: /Continue/i }));

      const table = screen.getByRole('table');
      // Header plus three allocations.
      expect(within(table).getAllByRole('row')).toHaveLength(4);
      expect(within(table).getByText(/^Collection$/)).toBeInTheDocument();
    });

    it('explains that interest is covered before principal', async () => {
      const user = userEvent.setup();
      render(<PaymentForm {...FORM_PROPS} />);

      await user.click(screen.getByRole('button', { name: /Continue/i }));

      expect(
        screen.getByText(/interest on each collection is covered before its principal/i),
      ).toBeInTheDocument();
    });

    it('promises the schedule will not change', async () => {
      const user = userEvent.setup();
      render(<PaymentForm {...FORM_PROPS} />);

      await user.click(screen.getByRole('button', { name: /Continue/i }));

      expect(screen.getByText(/schedule itself does not change/i)).toBeInTheDocument();
    });

    it('warns that only the Owner can undo it', async () => {
      const user = userEvent.setup();
      render(<PaymentForm {...FORM_PROPS} />);

      await user.click(screen.getByRole('button', { name: /Continue/i }));

      expect(screen.getByText(/withdrawn by the Owner/i)).toBeInTheDocument();
    });

    it('lets the staff member go back and change the amount', async () => {
      const user = userEvent.setup();
      render(<PaymentForm {...FORM_PROPS} />);

      await user.click(screen.getByRole('button', { name: /Continue/i }));
      expect(screen.getByText(/Confirm this payment/i)).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /Back/i }));
      expect(screen.queryByText(/Confirm this payment/i)).toBeNull();
      expect(screen.getByLabelText(/Amount received/i)).toBeInTheDocument();
    });

    /**
     * The regression this exists for: step one is unmounted while step two is
     * shown, and an unmounted input is not part of the form. When the amount,
     * method, reference and note lived only in step one, the submission
     * carried the loan id and the idempotency key alone — so every payment was
     * rejected for fields the staff member could no longer see, and nothing
     * could be recorded through the interface at all.
     *
     * Asserting on the FormData the browser would build, rather than on what
     * is painted, is the point: a confirmation step that *shows* the right
     * figures while *submitting* none of them is exactly the failure that got
     * through.
     */
    it('submits the figures it is confirming, not just the hidden ids', async () => {
      const user = userEvent.setup();
      const { container } = render(<PaymentForm {...FORM_PROPS} />);

      const amount = screen.getByLabelText(/Amount received/i);
      await user.clear(amount);
      await user.type(amount, '10000');
      await user.click(screen.getByRole('radio', { name: /MTN Mobile Money/i }));
      await user.type(screen.getByLabelText(/Transaction reference/i), 'MP250101ABC');
      await user.type(screen.getByLabelText(/Note/i), 'Paid at the shop');
      await user.click(screen.getByRole('button', { name: /Continue/i }));

      const form = container.querySelector('form');
      expect(form).not.toBeNull();

      const data = new FormData(form!);
      expect(data.get('loanId')).toBe(FORM_PROPS.loanId);
      expect(data.get('idempotencyKey')).toBe(FORM_PROPS.idempotencyKey);
      expect(data.get('amount')).toBe('10000');
      expect(data.get('paymentMethod')).toBe('mtn_mobile_money');
      expect(data.get('externalReference')).toBe('MP250101ABC');
      expect(data.get('notes')).toBe('Paid at the shop');
    });

    it('carries no reference for a cash payment, which the database refuses', async () => {
      const user = userEvent.setup();
      const { container } = render(<PaymentForm {...FORM_PROPS} />);

      await user.click(screen.getByRole('button', { name: /Continue/i }));

      const data = new FormData(container.querySelector('form')!);
      expect(data.get('paymentMethod')).toBe('cash');
      expect(data.get('externalReference')).toBeNull();
    });

    it('names the amount on the submit button, so it cannot be tapped blind', async () => {
      const user = userEvent.setup();
      render(<PaymentForm {...FORM_PROPS} />);

      const amount = screen.getByLabelText(/Amount received/i);
      await user.clear(amount);
      await user.type(amount, '12000');
      await user.click(screen.getByRole('button', { name: /Continue/i }));

      expect(
        screen.getByRole('button', { name: /Record UGX\s*12,000/ }),
      ).toBeInTheDocument();
    });
  });

  it('uses a numeric keypad but a text field, so decimals are rejected not offered', () => {
    render(<PaymentForm {...FORM_PROPS} />);

    const amount = screen.getByLabelText(/Amount received/i);

    expect(amount).toHaveAttribute('type', 'text');
    expect(amount).toHaveAttribute('inputmode', 'numeric');
  });
});

// ---------------------------------------------------------------------------
// The register
// ---------------------------------------------------------------------------

describe('the payment register', () => {
  const ROWS = [
    {
      id: 'p1',
      paymentNumber: 'PAY260001',
      loanId: 'l1',
      loanNumber: 'LN260001',
      clientName: 'Amina Nakato',
      clientNumber: 'CL26001',
      amount: 4_000,
      paymentMethod: 'cash' as const,
      status: 'posted' as const,
      receivedAt: '2026-11-01T09:00:00Z',
      recordedByLabel: 'Sarah Treasurer',
    },
    {
      id: 'p2',
      paymentNumber: 'PAY260002',
      loanId: 'l1',
      loanNumber: 'LN260001',
      clientName: 'Amina Nakato',
      clientNumber: 'CL26001',
      amount: 8_000,
      paymentMethod: 'mtn_mobile_money' as const,
      status: 'reversed' as const,
      receivedAt: '2026-11-02T09:00:00Z',
      recordedByLabel: 'Sarah Treasurer',
    },
  ];

  it('lists every payment with its receipt number and method', () => {
    render(
      <PaymentRegister payments={ROWS} page={1} hasMore={false} timeZone={TIMEZONE} />,
    );

    expect(screen.getAllByText('PAY260001').length).toBeGreaterThan(0);
    expect(screen.getAllByText('PAY260002').length).toBeGreaterThan(0);
    expect(screen.getAllByText('MTN Mobile Money').length).toBeGreaterThan(0);
  });

  it('names a payment taken through a channel registered after the release', () => {
    // Phase 7, F17 §4. `sacco_counter` is in no union and in no label map in
    // the source: it is a row the Owner added, and its name reaches this
    // screen through `methodLabels`. Before this phase the register printed
    // `undefined` for a method it did not know, which is how a hardcoded
    // list fails in front of a cashier.
    const rows: readonly PaymentRow[] = [
      {
        id: 'p3',
        paymentNumber: 'PAY260003',
        loanId: 'l1',
        loanNumber: 'LN260001',
        clientName: 'Amina Nakato',
        clientNumber: 'CL26001',
        amount: 4_000,
        paymentMethod: 'sacco_counter',
        status: 'posted',
        receivedAt: '2026-11-03T09:00:00Z',
        recordedByLabel: 'Sarah Treasurer',
      },
    ];

    render(
      <PaymentRegister
        payments={rows}
        page={1}
        hasMore={false}
        timeZone={TIMEZONE}
        methodLabels={TEST_METHOD_LABELS}
      />,
    );

    expect(screen.getAllByText('Sacco counter').length).toBeGreaterThan(0);
    expect(document.body.textContent ?? '').not.toMatch(/undefined/);
  });

  it('offers the register as the method filter, not a compiled-in list', () => {
    render(
      <PaymentRegister
        payments={ROWS}
        page={1}
        hasMore={false}
        timeZone={TIMEZONE}
        methodLabels={TEST_METHOD_LABELS}
      />,
    );

    const filter = screen.getByLabelText(/Method/i);
    const offered = [...filter.querySelectorAll('option')].map((o) => o.textContent);

    expect(offered).toContain('Sacco counter');
    expect(offered).toContain('MTN Mobile Money');
    expect(offered).toContain('All methods');
  });

  it('keeps a reversed payment listed rather than hiding it', () => {
    // A register that dropped reversed payments would be impossible to
    // reconcile against a cash drawer, and would hide the one event a
    // reviewer most wants to see.
    render(
      <PaymentRegister payments={ROWS} page={1} hasMore={false} timeZone={TIMEZONE} />,
    );

    expect(screen.getAllByText('PAY260002').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Reversed').length).toBeGreaterThan(0);
  });

  it('strikes through a reversed amount and says so for a screen reader', () => {
    const { container } = render(
      <PaymentRegister payments={ROWS} page={1} hasMore={false} timeZone={TIMEZONE} />,
    );

    const struck = container.querySelectorAll('.line-through');
    expect(struck.length).toBeGreaterThan(0);

    expect(screen.getAllByText(/reversed, no longer counted/i).length).toBeGreaterThan(0);
  });

  it('never describes a reversal as a deletion', () => {
    render(
      <PaymentRegister payments={ROWS} page={1} hasMore={false} timeZone={TIMEZONE} />,
    );

    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/\bdeleted\b|\bremoved\b|\bvoid(ed)?\b/i);
  });

  it('offers filters by method, status and date', () => {
    render(
      <PaymentRegister payments={ROWS} page={1} hasMore={false} timeZone={TIMEZONE} />,
    );

    expect(screen.getByLabelText(/Method/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Status$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^From$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^To$/i)).toBeInTheDocument();
  });

  it('offers a search by receipt number or transaction reference', () => {
    render(
      <PaymentRegister payments={ROWS} page={1} hasMore={false} timeZone={TIMEZONE} />,
    );

    expect(
      screen.getByLabelText(/Search payments by receipt number/i),
    ).toBeInTheDocument();
  });

  it('hides the filters when embedded on a loan', () => {
    render(
      <PaymentRegister
        payments={ROWS}
        page={1}
        hasMore={false}
        timeZone={TIMEZONE}
        showFilters={false}
      />,
    );

    expect(screen.queryByLabelText(/Method/i)).toBeNull();
  });

  it('distinguishes an empty filter result from an empty ledger', () => {
    render(
      <PaymentRegister payments={[]} page={1} hasMore={false} timeZone={TIMEZONE} />,
    );

    expect(screen.getByText(/not the same as no payments existing/i)).toBeInTheDocument();
  });

  it('renders cards as well as a table, for narrow screens', () => {
    const { container } = render(
      <PaymentRegister payments={ROWS} page={1} hasMore={false} timeZone={TIMEZONE} />,
    );

    const list = container.querySelector('ul');
    expect(list).not.toBeNull();
    expect(list?.querySelectorAll('li')).toHaveLength(2);
    expect(list?.className).toContain('md:hidden');
  });

  it('names the table, for a reader who arrives at it directly', () => {
    render(
      <PaymentRegister payments={ROWS} page={1} hasMore={false} timeZone={TIMEZONE} />,
    );

    // A name rather than a list of the columns. The same string names the
    // scrolling region around the table, and a sentence enumerating eight
    // headings makes a poor thing to hear announced — the headings
    // themselves already say what the columns are.
    const caption = screen.getByText('Payment register');
    expect(caption.tagName.toLowerCase()).toBe('caption');
    expect(screen.getByRole('region', { name: 'Payment register' })).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// The receipt
// ---------------------------------------------------------------------------

describe('the receipt', () => {
  const RECEIPT = {
    // Phase 12: one branding object, rendered by the shared letterhead the
    // loan statement also uses, in place of the four loose company props the
    // receipt carried before.
    branding: DOCUMENT_BRANDING,
    paymentNumber: 'PAY260001',
    receivedAt: '2026-11-01T09:00:00Z',
    clientName: 'Amina Nakato',
    clientNumber: 'CL26001',
    loanNumber: 'LN260001',
    amount: 4_000,
    paymentMethod: 'cash' as const,
    externalReference: null,
    outstandingBefore: 12_000,
    outstandingAfter: 8_000,
    recordedByLabel: 'Sarah Treasurer',
    timeZone: TIMEZONE,
    reversedAt: null,
    reversalReason: null,
  };

  it('shows everything the specification requires', () => {
    render(<PaymentReceipt {...RECEIPT} />);

    expect(screen.getByText('Kampala Credit Ltd')).toBeInTheDocument();
    // Phase 12. The letterhead publishes both numbers on one line, the
    // tagline under the name, and the postal and office addresses — the same
    // header a loan statement carries, so the two documents a borrower holds
    // agree about who issued them.
    expect(screen.getByText('Lending that moves with you')).toBeInTheDocument();
    expect(screen.getByText('+256700000000 · +256700000001')).toBeInTheDocument();
    expect(screen.getByText('P.O. Box 1234, Kampala')).toBeInTheDocument();
    expect(screen.getByText('Plot 5, Kampala Road, Kampala, Uganda')).toBeInTheDocument();
    expect(screen.getByText('PAY260001')).toBeInTheDocument();
    expect(screen.getByText('Amina Nakato')).toBeInTheDocument();
    expect(screen.getByText('CL26001')).toBeInTheDocument();
    expect(screen.getByText('LN260001')).toBeInTheDocument();
    expect(screen.getByText('Cash')).toBeInTheDocument();
    expect(screen.getByText('Sarah Treasurer')).toBeInTheDocument();
    expect(screen.getByText(/UGX\s*12,000/)).toBeInTheDocument();
    expect(screen.getByText(/UGX\s*4,000/)).toBeInTheDocument();
    expect(screen.getByText(/UGX\s*8,000/)).toBeInTheDocument();
  });

  it('satisfies the receipt balance invariant it displays', () => {
    // before − amount = after. Enforced by a CHECK constraint in the
    // database; asserted here because this is where a borrower reads it.
    expect(RECEIPT.outstandingBefore - RECEIPT.amount).toBe(RECEIPT.outstandingAfter);

    render(<PaymentReceipt {...RECEIPT} />);

    expect(screen.getByText('Balance before')).toBeInTheDocument();
    expect(screen.getByText('Amount paid')).toBeInTheDocument();
    expect(screen.getByText('Balance after')).toBeInTheDocument();
  });

  it('shows a Mobile Money reference when there is one', () => {
    render(
      <PaymentReceipt
        {...RECEIPT}
        paymentMethod="mtn_mobile_money"
        externalReference="MTN-ABC-123"
      />,
    );

    expect(screen.getByText('MTN-ABC-123')).toBeInTheDocument();
    expect(screen.getByText('Transaction reference')).toBeInTheDocument();
  });

  it('omits the reference row entirely for cash', () => {
    render(<PaymentReceipt {...RECEIPT} />);

    expect(screen.queryByText('Transaction reference')).toBeNull();
  });

  it('marks a reversed receipt loudly and still shows every figure', () => {
    render(
      <PaymentReceipt
        {...RECEIPT}
        reversedAt="2026-11-03T10:00:00Z"
        reversalReason="posted against the wrong loan"
      />,
    );

    expect(screen.getByText('REVERSED')).toBeInTheDocument();
    expect(
      screen.getByText(/no longer counts toward the loan balance/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/posted against the wrong loan/i)).toBeInTheDocument();

    // The original figures are still there — a borrower holding the printed
    // slip must be able to find the record it refers to.
    expect(screen.getByText('PAY260001')).toBeInTheDocument();
    expect(screen.getByText(/UGX\s*4,000/)).toBeInTheDocument();
  });

  it('explains that the figures are what the receipt said, not the live balance', () => {
    render(
      <PaymentReceipt
        {...RECEIPT}
        reversedAt="2026-11-03T10:00:00Z"
        reversalReason="posted against the wrong loan"
      />,
    );

    expect(
      screen.getByText(/what this receipt said when it was issued/i),
    ).toBeInTheDocument();
  });

  it('lists the allocation when it is supplied', () => {
    render(
      <PaymentReceipt
        {...RECEIPT}
        allocations={[
          {
            id: 'a1',
            installmentNumber: 1,
            dueDate: toBusinessDate('2026-11-01'),
            allocatedAmount: 4_000,
            allocatedPrincipal: 3_000,
            allocatedInterest: 1_000,
          },
        ]}
      />,
    );

    expect(screen.getByText(/Applied to collection/i)).toBeInTheDocument();
    expect(screen.getByText(/#1 due/)).toBeInTheDocument();
  });

  it('tells the borrower to keep it and quotes the number to use', () => {
    render(<PaymentReceipt {...RECEIPT} />);

    expect(
      screen.getByText(/PAY260001 identifies this payment in any query/i),
    ).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// The reversal panel
// ---------------------------------------------------------------------------

describe('the reversal panel', () => {
  const PANEL = {
    paymentId: 'p1',
    paymentNumber: 'PAY260001',
    amount: 10_000,
    loanNumber: 'LN260001',
    willReopenLoan: false,
    alreadyReversed: false,
  };

  it('the reason form takes focus when it replaces the Reverse button', async () => {
    // Same reason as the payment confirmation: the button that was focused is
    // unmounted, and a reversal is not a step to perform with focus lost.
    const user = userEvent.setup();
    render(<PaymentReversalPanel {...PANEL} />);

    await user.click(screen.getByRole('button', { name: /^Reverse…$/i }));

    const form = screen.getByLabelText(/Reason for this reversal/i).closest('form');

    expect(form).not.toBeNull();
    expect(document.activeElement).toBe(form);
  });

  it('never calls itself a delete', () => {
    render(<PaymentReversalPanel {...PANEL} />);

    const text = document.body.textContent ?? '';

    expect(text).not.toMatch(/\bdelete\b|\bremove\b|\bvoid\b/i);
    expect(screen.getByRole('button', { name: /Reverse/i })).toBeInTheDocument();
  });

  it('says the record is kept', () => {
    render(<PaymentReversalPanel {...PANEL} />);

    expect(screen.getByText(/record is kept and marked reversed/i)).toBeInTheDocument();
  });

  it('spells out the consequence in money before confirming', async () => {
    const user = userEvent.setup();
    render(<PaymentReversalPanel {...PANEL} />);

    await user.click(screen.getByRole('button', { name: /Reverse…/i }));

    expect(screen.getByText(/This changes what the borrower owes/i)).toBeInTheDocument();
    expect(screen.getByText(/UGX\s*10,000/)).toBeInTheDocument();
    expect(screen.getByText(/more than it does now/i)).toBeInTheDocument();
    expect(screen.getByText(/Nothing is deleted/i)).toBeInTheDocument();
  });

  it('warns when the loan would reopen', async () => {
    const user = userEvent.setup();
    render(<PaymentReversalPanel {...PANEL} willReopenLoan />);

    await user.click(screen.getByRole('button', { name: /Reverse…/i }));

    expect(screen.getByText(/currently settled/i)).toBeInTheDocument();
    expect(screen.getByText(/reopen it as active/i)).toBeInTheDocument();
  });

  it('requires a reason and explains why', async () => {
    const user = userEvent.setup();
    render(<PaymentReversalPanel {...PANEL} />);

    await user.click(screen.getByRole('button', { name: /Reverse…/i }));

    const reason = screen.getByLabelText(/Reason for this reversal/i);

    expect(reason).toBeRequired();
    expect(
      screen.getByText(/only record of why the money was withdrawn/i),
    ).toBeInTheDocument();
  });

  it('promises the schedule will not change', async () => {
    const user = userEvent.setup();
    render(<PaymentReversalPanel {...PANEL} />);

    await user.click(screen.getByRole('button', { name: /Reverse…/i }));

    expect(screen.getByText(/schedule itself does not change/i)).toBeInTheDocument();
  });

  it('offers nothing on a payment already reversed', () => {
    render(<PaymentReversalPanel {...PANEL} alreadyReversed />);

    expect(screen.getByText(/already been reversed/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Reverse/i })).toBeNull();
  });

  it('says a reversal cannot itself be undone', () => {
    render(<PaymentReversalPanel {...PANEL} alreadyReversed />);

    expect(screen.getByText(/cannot be undone/i)).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// The balance summary
// ---------------------------------------------------------------------------

describe('the loan balance summary', () => {
  const BALANCE = {
    totalExpectedRepayment: 115_000,
    totalPaid: 23_000,
    outstanding: 92_000,
    principalPaid: 20_000,
    principalRemaining: 80_000,
    interestPaid: 3_000,
    interestRemaining: 12_000,
    unpaidScheduledDue: 11_500,
    // Phase 7. No penalty on this loan, which is the ordinary case: the
    // penalty-bearing variants are asserted separately below.
    penaltyAssessed: 0,
    penaltyPaid: 0,
    penaltyRemaining: 0,
    totalOutstanding: 92_000,
    postedPaymentCount: 2,
    reversedPaymentCount: 1,
    fullyRepaid: false,
    reconciles: true,
    reconciliationProblem: null,
  };

  it('shows every figure the specification requires', () => {
    render(<LoanBalanceSummary {...BALANCE} />);

    expect(screen.getByText(/UGX\s*92,000/)).toBeInTheDocument();
    expect(screen.getByText(/UGX\s*23,000/)).toBeInTheDocument();
    expect(screen.getByText(/UGX\s*11,500/)).toBeInTheDocument();
    expect(getByCompositeText(/20,000 paid/)).toBeInTheDocument();
    expect(screen.getByText(/80,000/)).toBeInTheDocument();
    expect(getByCompositeText(/3,000 paid/)).toBeInTheDocument();
    expect(screen.getByText(/12,000/)).toBeInTheDocument();
  });

  it('calls what is due "due now" and never arrears', () => {
    // Whether an unpaid collection is *arrears* depends on a grace period and
    // carries a penalty, both of which are Phase 7's.
    render(<LoanBalanceSummary {...BALANCE} />);

    expect(screen.getByText('Due now')).toBeInTheDocument();

    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/\barrears\b|\boverdue\b|\bmissed\b|\bpenalt/i);
  });

  it('notes reversed payments without counting them', () => {
    render(<LoanBalanceSummary {...BALANCE} />);

    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText(/1 reversed, not counted/i)).toBeInTheDocument();
  });

  it('says plainly when a loan is settled', () => {
    render(
      <LoanBalanceSummary
        {...BALANCE}
        outstanding={0}
        totalPaid={115_000}
        principalPaid={100_000}
        principalRemaining={0}
        interestPaid={15_000}
        interestRemaining={0}
        unpaidScheduledDue={0}
        fullyRepaid
      />,
    );

    expect(screen.getByText(/Fully repaid/i)).toBeInTheDocument();
  });

  it('warns loudly, and tells staff not to quote the figure, when it does not reconcile', () => {
    // Unreachable — the posting function reconciles before it commits — which
    // is exactly why it must announce itself if it ever appears.
    render(
      <LoanBalanceSummary
        {...BALANCE}
        reconciles={false}
        reconciliationProblem="paid plus outstanding is not the contractual total."
      />,
    );

    expect(screen.getByText(/does not reconcile/i)).toBeInTheDocument();
    expect(screen.getByText(/Do not take a payment/i)).toBeInTheDocument();
    expect(screen.getByText(/Report it immediately/i)).toBeInTheDocument();
  });

  it('uses a description list, so each figure is labelled for a screen reader', () => {
    const { container } = render(<LoanBalanceSummary {...BALANCE} />);

    const lists = container.querySelectorAll('dl');
    expect(lists.length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// The client portal
// ---------------------------------------------------------------------------

describe('the client portal payment history', () => {
  const PAYMENTS = [
    {
      id: 'p1',
      paymentNumber: 'PAY260001',
      loanNumber: 'LN260001',
      amount: 4_000,
      paymentMethod: 'cash' as const,
      status: 'posted' as const,
      receivedAt: '2026-11-01T09:00:00Z',
    },
    {
      id: 'p2',
      paymentNumber: 'PAY260002',
      loanNumber: 'LN260001',
      amount: 8_000,
      paymentMethod: 'mtn_mobile_money' as const,
      status: 'reversed' as const,
      receivedAt: '2026-11-02T09:00:00Z',
    },
  ];

  it('shows what the borrower paid, with the receipt number to quote', () => {
    render(<PortalPaymentHistory payments={PAYMENTS} timeZone={TIMEZONE} />);

    expect(screen.getByText('PAY260001')).toBeInTheDocument();
    // Twice: the row, and the total, which this one payment makes up.
    expect(screen.getAllByText(/UGX\s*4,000/)).toHaveLength(2);
    expect(screen.getByText('Cash')).toBeInTheDocument();
  });

  it('totals only the posted payments', () => {
    render(<PortalPaymentHistory payments={PAYMENTS} timeZone={TIMEZONE} />);

    // 4,000 posted; the 8,000 reversal does not count.
    expect(screen.getByText('Total you have paid')).toBeInTheDocument();
    expect(screen.getByText(/Across 1 payment$/)).toBeInTheDocument();
  });

  it('shows a reversed payment rather than hiding it, and explains it', () => {
    // The worst outcome for a borrower holding a withdrawn receipt is a portal
    // showing no trace of it.
    render(<PortalPaymentHistory payments={PAYMENTS} timeZone={TIMEZONE} />);

    expect(screen.getByText('PAY260002')).toBeInTheDocument();
    expect(screen.getByText('Reversed')).toBeInTheDocument();
    expect(
      screen.getByText(/ask our staff if you were not expecting/i),
    ).toBeInTheDocument();
  });

  it('shows no staff attribution or internal note', () => {
    // Operational records about the business's own handling are not facts
    // about the borrower's payment.
    render(<PortalPaymentHistory payments={PAYMENTS} timeZone={TIMEZONE} />);

    const text = document.body.textContent ?? '';

    expect(text).not.toMatch(/received by|recorded by|treasurer|note/i);
  });

  it('shows no balance, because a single figure would read as a settlement quote', () => {
    render(<PortalPaymentHistory payments={PAYMENTS} timeZone={TIMEZONE} />);

    const text = document.body.textContent ?? '';

    expect(text).not.toMatch(/outstanding|balance remaining|you owe/i);
  });

  it('is a card list at every width, for a phone held one-handed', () => {
    const { container } = render(
      <PortalPaymentHistory payments={PAYMENTS} timeZone={TIMEZONE} />,
    );

    expect(container.querySelector('table')).toBeNull();
    expect(container.querySelector('ul')?.querySelectorAll('li')).toHaveLength(2);
  });
});

describe('the Correction section', () => {
  const CORRECTION = {
    paymentId: 'p1',
    paymentNumber: 'PAY260043',
    amount: 30_000,
    loanNumber: 'LN260044',
    willReopenLoan: false,
    alreadyReversed: false,
    isLegacyOpening: false,
  };

  /**
   * Two kinds of row live in `loan_payments` and only one is a receipt.
   *
   * A payment somebody took at a counter can be reversed: the record stays and
   * a contra journal gives the money back. An opening paid-to-date carried
   * over from the paper register cannot — no cash arrived, no repayment
   * journal was posted, and a contra would credit a till that never received
   * the money. The database refuses it at three layers; what is asserted here
   * is only what the Owner is shown.
   */

  it('offers the reversal control for a payment taken at the counter', () => {
    render(<PaymentCorrection {...CORRECTION} />);

    expect(screen.getByRole('button', { name: /^Reverse…$/i })).toBeInTheDocument();
  });

  it('offers no reversal control for a carried-over opening record', () => {
    render(<PaymentCorrection {...CORRECTION} isLegacyOpening />);

    // Not a disabled button, and not a button at all: there is nothing here to
    // press. A control that can only fail is worse than its absence.
    expect(screen.queryByRole('button', { name: /Reverse/i })).toBeNull();
    expect(screen.getByText(/cannot be reversed/i)).toBeInTheDocument();
  });

  it('says what the record is, in the terms the books use', () => {
    render(<PaymentCorrection {...CORRECTION} isLegacyOpening />);

    const text = document.body.textContent ?? '';

    expect(text).toMatch(/PAY260043/);
    expect(text).toMatch(/LN260044/);
    expect(text).toMatch(/opening paid-to-date carried over/i);
    expect(text).toMatch(/not a receipt/i);
    expect(text).toMatch(/no cash account was credited/i);
  });

  it('says why, and names the remedy', () => {
    // A refusal that only says no is what sent staff to the workaround. The
    // explanation has to carry the consequence and the next step.
    render(<PaymentCorrection {...CORRECTION} isLegacyOpening />);

    const text = document.body.textContent ?? '';

    expect(text).toMatch(/refund of money the business never took/i);
    expect(text).toMatch(/interest it never earned/i);
    expect(text).toMatch(/opening position is corrected instead/i);
    expect(text).toMatch(/ask the Owner/i);
  });

  it('never calls the refusal a deletion, or the record a mistake', () => {
    render(<PaymentCorrection {...CORRECTION} isLegacyOpening />);

    const text = document.body.textContent ?? '';

    expect(text).not.toMatch(/\bdelete\b|\bremove\b|\bvoid\b/i);
    // The record is correct as a record. What may be wrong is the figure the
    // paper register carried, which is a different thing and a different fix.
    expect(text).not.toMatch(/\berror\b|\bmistake\b|\binvalid\b/i);
  });
});

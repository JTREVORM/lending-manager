import { describe, expect, it } from 'vitest';

import {
  AGENCY_CUSTOMER_FEE_MODES,
  AGENCY_CUSTOMER_FEE_MODE_LABELS,
  AGENCY_DIRECTIONS,
  agencyDirectionPaysOut,
} from '@/lib/domain/agency';
import { recordAgencyTransactionSchema } from '@/lib/validation/agency';

/**
 * The withdrawal fee mode, as the counter form sends it — decision OD-5.
 *
 * ## What was wrong
 *
 * Phase 4E built every layer of this but the last one. The column exists, both
 * check constraints exist, `post_agency_transaction()` posts the second cash
 * movement, and `create_agency_transaction()` has taken a
 * `p_customer_fee_mode` argument since migration 20261115000500. The counter
 * was the one caller never passing it, so every fee a cashier recorded arrived
 * as NULL and NULL means `deduct_from_payout`.
 *
 * A fee physically collected was therefore booked as deducted. The net effect
 * on the drawer is identical in both modes, which is why nothing complained:
 * the till still reconciled. What was wrong was the gross — a day of
 * separately collected fees understates the cash paid out and the cash
 * received by the same amount, and a physical count reconciles against
 * movements rather than against the net.
 *
 * ## How these cases are built
 *
 * The way `recordAgencyTransactionAction` builds its input, not the way a
 * TypeScript caller would like to: a control the form did not render arrives
 * as `null`, a select left on its first option arrives as `''`, and every
 * value arrives as a string. A test that handed this schema a tidy object
 * would pass against a form no browser can satisfy, which is the fault
 * `tests/unit/form-serialisation.test.ts` exists to remember.
 */

/** What `formData.get()` returns for a control the form did not render. */
const NOT_RENDERED = null;
/** What it returns for a select sitting on its first option. */
const LEFT_EMPTY = '';

/** Everything the record form sends that is not the fee or its mode. */
const REST = {
  transactionTypeId: '9f8c1d2e-3b4a-4c5d-8e9f-0a1b2c3d4e5f',
  principalAmount: '50000',
  branchId: NOT_RENDERED,
  floatAccountId: '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
  customerIdentifier: '0772000111',
  customerName: 'Nakato Grace',
  providerReference: 'MM-88213',
  description: NOT_RENDERED,
  idempotencyKey: 'ui-abc123-0',
} as const;

describe('agencyDirectionPaysOut', () => {
  /**
   * The engine derives `v_money_in` from `direction in ('deposit','payment')`
   * and `create_agency_transaction()` refuses a mode on exactly that list, so
   * the helper the form asks has to agree with both or the screen will one day
   * offer a control the database refuses.
   */
  it.each([
    ['a withdrawal', 'withdrawal', true],
    ['a deposit', 'deposit', false],
    ['a payment', 'payment', false],
  ] as const)('says %s %s cash out', (_label, direction, expected) => {
    expect(agencyDirectionPaysOut(direction)).toBe(expected);
  });

  it('answers for every direction a transaction can carry', () => {
    for (const direction of AGENCY_DIRECTIONS) {
      expect(typeof agencyDirectionPaysOut(direction)).toBe('boolean');
    }
  });
});

describe('the fee mode vocabulary', () => {
  /**
   * These two strings are a database contract, not labels. The check
   * constraint `agency_transactions_fee_mode_valid` names them, and renaming
   * one here would be refused at the constraint rather than at the form.
   */
  it('is exactly the two values the check constraint allows', () => {
    expect([...AGENCY_CUSTOMER_FEE_MODES]).toStrictEqual([
      'deduct_from_payout',
      'collect_separately',
    ]);
  });

  it('gives the counter wording for each mode', () => {
    for (const mode of AGENCY_CUSTOMER_FEE_MODES) {
      expect(AGENCY_CUSTOMER_FEE_MODE_LABELS[mode]).toMatch(/\S/);
    }
  });
});

describe('recordAgencyTransactionSchema — the fee and its mode', () => {
  it.each([...AGENCY_CUSTOMER_FEE_MODES])(
    'carries %s through unchanged, as the RPC argument needs it',
    (mode) => {
      const parsed = recordAgencyTransactionSchema.safeParse({
        ...REST,
        customerFee: '500',
        customerFeeMode: mode,
      });

      expect(parsed.success).toBe(true);
      if (!parsed.success) return;
      expect(parsed.data.customerFeeMode).toBe(mode);
      expect(parsed.data.customerFee).toBe(500);
    },
  );

  /**
   * "No fee" is the third answer the counter has, and it is the select's first
   * option rather than a value of its own. `optionalField` is what makes it
   * expressible: a bare enum would refuse `''` as "not a valid mode" against
   * the option the form itself presents as the common case.
   */
  it('reads the "no fee" option as no mode at all', () => {
    const parsed = recordAgencyTransactionSchema.safeParse({
      ...REST,
      customerFee: '0',
      customerFeeMode: LEFT_EMPTY,
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.customerFeeMode).toBeNull();
    expect(parsed.data.customerFee).toBe(0);
  });

  /**
   * A deposit's fee is always paid on top of the amount deposited, so the form
   * renders no mode control there at all and the action sends `null`. This is
   * the case that must keep working untouched: it is every transaction
   * recorded before this correction.
   */
  it('accepts a fee with no mode, which is what a deposit sends', () => {
    const parsed = recordAgencyTransactionSchema.safeParse({
      ...REST,
      customerFee: '500',
      customerFeeMode: NOT_RENDERED,
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.customerFeeMode).toBeNull();
    expect(parsed.data.customerFee).toBe(500);
  });

  it('accepts a zero fee with no mode, which is most of a counter’s day', () => {
    const parsed = recordAgencyTransactionSchema.safeParse({
      ...REST,
      customerFee: '0',
      customerFeeMode: NOT_RENDERED,
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.customerFeeMode).toBeNull();
    expect(parsed.data.customerFee).toBe(0);
  });

  /**
   * A mode with nothing to apply it to. The database refuses this twice — the
   * `agency_transactions_fee_mode_needs_fee` constraint and a raise in
   * `create_agency_transaction()` — and a constraint violation reaches the
   * counter as "That record could not be saved". The point of refusing it here
   * is the field the message lands on.
   */
  it.each([...AGENCY_CUSTOMER_FEE_MODES])(
    'refuses %s with no fee, on the field the officer can act on',
    (mode) => {
      const parsed = recordAgencyTransactionSchema.safeParse({
        ...REST,
        customerFee: '0',
        customerFeeMode: mode,
      });

      expect(parsed.success).toBe(false);
      if (parsed.success) return;
      const paths = parsed.error.issues.map((issue) => issue.path.join('.'));
      expect(paths).toContain('customerFee');
      // Not under a reserved whole-object key, which the form cannot display
      // beside the box that needs changing.
      expect(paths).not.toContain('');
    },
  );

  it('refuses a mode the check constraint does not allow', () => {
    const parsed = recordAgencyTransactionSchema.safeParse({
      ...REST,
      customerFee: '500',
      customerFeeMode: 'waived',
    });

    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    expect(parsed.error.issues.map((issue) => issue.path.join('.'))).toContain(
      'customerFeeMode',
    );
  });

  /**
   * Whether a direction may carry a mode is the database's rule, not this
   * schema's. `create_agency_transaction()` refuses one on a deposit or a
   * payment in the direction's own words and `settle()` passes that P0001
   * through verbatim; the form declines to offer the control rather than
   * re-deriving a direction it loaded earlier and could have stale.
   */
  it('does not try to decide the direction rule itself', () => {
    const parsed = recordAgencyTransactionSchema.safeParse({
      ...REST,
      customerFee: '500',
      customerFeeMode: 'collect_separately',
    });

    expect(parsed.success).toBe(true);
  });

  /**
   * A refusal has to come back with every field the officer typed still
   * identifiable, because the form holds its values in state and renders the
   * messages beside the boxes. A refusal that discarded the rest of the input
   * would leave a cashier with a customer in front of them and a blank screen.
   */
  it('reports only the field at fault, leaving the rest of the input alone', () => {
    const parsed = recordAgencyTransactionSchema.safeParse({
      ...REST,
      customerFee: '0',
      customerFeeMode: 'deduct_from_payout',
    });

    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    const paths = new Set(parsed.error.issues.map((issue) => issue.path.join('.')));
    expect(paths).toStrictEqual(new Set(['customerFee']));
  });

  it('still refuses a negative fee, mode or no mode', () => {
    for (const mode of [NOT_RENDERED, ...AGENCY_CUSTOMER_FEE_MODES]) {
      const parsed = recordAgencyTransactionSchema.safeParse({
        ...REST,
        customerFee: '-500',
        customerFeeMode: mode,
      });
      expect(parsed.success).toBe(false);
    }
  });
});

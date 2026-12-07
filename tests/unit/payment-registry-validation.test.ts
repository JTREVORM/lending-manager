import { describe, expect, it } from 'vitest';

import {
  cashAccountKindRegistrationSchema,
  cashAccountKindRevisionSchema,
  lowBalanceThresholdSchema,
  paymentChannelRegistrationSchema,
  paymentChannelRevisionSchema,
  registryActivationSchema,
} from '@/lib/validation/payment-registry';

/**
 * What the register forms accept, and what they refuse — Phase 7, F17.
 *
 * The thing worth measuring here is not that a valid form passes. It is that
 * these schemas check a *shape* and never a list of codes: a `z.enum` of the
 * four seeded channels would have reintroduced F17 one layer above the
 * database, and would be stale the moment the Owner registered a fifth.
 */
describe('the payment registry schemas', () => {
  const REASON = 'The sacco now collects at its own counter.';

  describe('a registry code', () => {
    const valid = ['cash', 'sacco_counter', 'bank2', 'head_office_safe'];
    // Upper case is deliberately absent: it is accepted and lower-cased, for
    // the reason the test below gives.
    const invalid = [
      ['cash at hand', 'a space'],
      ['1cash', 'a leading digit'],
      ['c', 'one character'],
      ['cash-at-hand', 'a hyphen'],
      ['_cash', 'a leading underscore'],
    ] as const;

    it('accepts the shape the table’s own CHECK accepts', () => {
      for (const code of valid) {
        const parsed = paymentChannelRegistrationSchema.safeParse({
          code,
          name: 'A method',
          cashKind: 'cash_at_hand',
          requiresExternalReference: true,
          reason: REASON,
        });
        expect(parsed.success, code).toBe(true);
      }
    });

    it('refuses what the CHECK refuses, with a reason that names the rule', () => {
      for (const [code, why] of invalid) {
        const parsed = paymentChannelRegistrationSchema.safeParse({
          code,
          name: 'A method',
          cashKind: 'cash_at_hand',
          requiresExternalReference: true,
          reason: REASON,
        });
        expect(parsed.success, `${code} — ${why}`).toBe(false);
      }
    });

    it('lower-cases what it accepts, rather than refusing a capital', () => {
      // The table stores `code = lower(code)`. A form that refused "SACCO"
      // outright would be stricter than the database for no reason a user
      // could act on; one that passed it through would be refused by the
      // CHECK after the round trip.
      const parsed = paymentChannelRegistrationSchema.safeParse({
        code: '  SACCO_COUNTER  ',
        name: 'Sacco counter',
        cashKind: 'CASH_AT_HAND',
        requiresExternalReference: false,
        reason: REASON,
      });
      expect(parsed.success).toBe(true);
      expect(parsed.success ? parsed.data.code : null).toBe('sacco_counter');
      expect(parsed.success ? parsed.data.cashKind : null).toBe('cash_at_hand');
    });

    it('names no channel and no cash kind anywhere in the schema', () => {
      // The guard behind the whole phase. A schema that listed the seeded
      // codes would be a second copy of the list the migration removed.
      const source = JSON.stringify([
        paymentChannelRegistrationSchema,
        cashAccountKindRegistrationSchema,
      ]);
      for (const code of ['mtn_mobile_money', 'airtel_money']) {
        expect(source, code).not.toContain(code);
      }
    });
  });

  describe('a cash account kind', () => {
    const base = {
      code: 'head_office_safe',
      name: 'Head office safe',
      accountCodePrefix: '1060',
      branchProvisioned: true,
      singleAccountPerBranch: true,
      confirmsReceipts: true,
      reason: REASON,
    };

    it('accepts a prefix in the chart’s asset block', () => {
      for (const accountCodePrefix of ['1010', '1060', '1999']) {
        const parsed = cashAccountKindRegistrationSchema.safeParse({
          ...base,
          accountCodePrefix,
        });
        expect(parsed.success, accountCodePrefix).toBe(true);
      }
    });

    it('refuses a prefix outside it, because cash is an asset', () => {
      // `ledger_accounts_cash_is_asset` refuses the account anyway. Keeping
      // the obvious mistake off the screen is this schema's whole job here.
      for (const accountCodePrefix of ['2060', '4500', '0100', '106', '10600']) {
        const parsed = cashAccountKindRegistrationSchema.safeParse({
          ...base,
          accountCodePrefix,
        });
        expect(parsed.success, accountCodePrefix).toBe(false);
      }
    });

    it('offers no ledger account, and no spendability', () => {
      // §5: "Do not allow arbitrary journal formulas or unrestricted account
      // mappings." There is no field through which money could be aimed at an
      // account of the sender's choosing, and `spendable_at_counter` is an
      // accounting judgement rather than a configuration field.
      const parsed = cashAccountKindRegistrationSchema.safeParse({
        ...base,
        accountId: '00000000-0000-0000-0000-000000000000',
        accountCode: '1010',
        spendableAtCounter: true,
      });
      expect(parsed.success).toBe(true);
      const keys = parsed.success ? Object.keys(parsed.data) : [];
      expect(keys).not.toContain('accountId');
      expect(keys).not.toContain('accountCode');
      expect(keys).not.toContain('spendableAtCounter');
    });

    it('does not let a revision touch the code’s prefix or its provisioning', () => {
      // Accounts already minted carry the prefix, and already exist per
      // branch. A revision that changed either would leave the register
      // disagreeing with the chart about where this kind's accounts live.
      const parsed = cashAccountKindRevisionSchema.safeParse({
        code: 'cash_at_hand',
        accountCodePrefix: '1099',
        branchProvisioned: false,
        singleAccountPerBranch: false,
        reason: REASON,
      });
      expect(parsed.success).toBe(true);
      const keys = parsed.success ? Object.keys(parsed.data) : [];
      expect(keys).not.toContain('accountCodePrefix');
      expect(keys).not.toContain('branchProvisioned');
      expect(keys).not.toContain('singleAccountPerBranch');
    });
  });

  describe('a revision’s three states', () => {
    it('reads a blank as “leave it”, not as “no”', () => {
      // The defect this prevents: a form that renamed a channel and left the
      // reference question alone would otherwise tell the channel it needs no
      // transaction reference.
      const parsed = paymentChannelRevisionSchema.safeParse({
        code: 'mtn_mobile_money',
        name: 'MTN MoMo',
        requiresExternalReference: null,
        reason: REASON,
      });
      expect(parsed.success).toBe(true);
      expect(parsed.success ? parsed.data.requiresExternalReference : 'unset').not.toBe(
        false,
      );
    });

    it('carries a false through when one is actually sent', () => {
      const parsed = paymentChannelRevisionSchema.safeParse({
        code: 'mtn_mobile_money',
        requiresExternalReference: false,
        reason: REASON,
      });
      expect(parsed.success).toBe(true);
      expect(parsed.success ? parsed.data.requiresExternalReference : 'unset').toBe(
        false,
      );
    });

    it('requires a reason on every form, including a retirement', () => {
      for (const [schema, input] of [
        [
          paymentChannelRevisionSchema,
          { code: 'cash', name: 'Cash in hand', reason: '' },
        ],
        [registryActivationSchema, { code: 'cash', isActive: false, reason: '   ' }],
      ] as const) {
        const parsed = schema.safeParse(input);
        expect(parsed.success).toBe(false);
      }
    });
  });

  describe('a low-balance floor', () => {
    const base = { cashKind: 'head_office_safe', reason: REASON };

    it('treats a blank as removing the floor, and zero as a floor', () => {
      // The distinction the whole control turns on. A floor of zero warns the
      // moment an account goes negative; no floor warns never, and
      // `notify_low_float()` reads an absent floor as "do not warn". Reading
      // a blank as zero would silently switch monitoring *on* for an account
      // the Owner meant to stop watching, and reading zero as blank would
      // switch it off for the one they most meant to watch.
      const blank = lowBalanceThresholdSchema.safeParse({ ...base, threshold: '' });
      expect(blank.success).toBe(true);
      expect(blank.success ? blank.data.threshold : 'unset').toBeNull();

      const zero = lowBalanceThresholdSchema.safeParse({ ...base, threshold: '0' });
      expect(zero.success).toBe(true);
      expect(zero.success ? zero.data.threshold : 'unset').toBe(0);
    });

    it('accepts a figure typed the way a Ugandan clerk types it', () => {
      for (const threshold of ['500000', '500,000', ' 500000 ']) {
        const parsed = lowBalanceThresholdSchema.safeParse({ ...base, threshold });
        expect(parsed.success, threshold).toBe(true);
        expect(parsed.success ? parsed.data.threshold : null, threshold).toBe(500_000);
      }
    });

    it('refuses a negative floor and a fraction of a shilling', () => {
      for (const threshold of ['-1', '-500000', '500.50', '0.5']) {
        const parsed = lowBalanceThresholdSchema.safeParse({ ...base, threshold });
        expect(parsed.success, threshold).toBe(false);
      }
    });
  });
});

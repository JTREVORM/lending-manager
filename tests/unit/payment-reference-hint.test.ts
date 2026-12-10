import { describe, expect, it } from 'vitest';

import { externalReferenceHint, type PaymentChannel } from '@/lib/domain/payment';

/**
 * What the reference field tells a counter clerk to type.
 *
 * This is one sentence on a form and it has a cost attached. On
 * 9 December 2026 an Owner spent seven minutes unable to record an Airtel
 * repayment because the date had been typed into this field, and the date
 * had already been used on a payment taken earlier the same evening. One
 * network transaction is one payment, so the second was refused. The hint
 * said only "The reference Airtel Money issued for this payment", which
 * nobody reads as "not the date".
 *
 * So the wording is tested: where the code comes from, and what it is not.
 */
function channel(overrides: Partial<PaymentChannel> = {}): PaymentChannel {
  return {
    code: 'airtel_money',
    name: 'Airtel Money',
    description: null,
    cashKind: 'airtel_money',
    cashKindName: 'Airtel Money',
    requiresExternalReference: true,
    isActive: true,
    sortOrder: 30,
    ...overrides,
  };
}

describe('the transaction reference hint', () => {
  it('tells the clerk to copy the code the channel issued, naming it', () => {
    expect(externalReferenceHint(channel())).toContain(
      'exactly as Airtel Money issued it',
    );
    expect(
      externalReferenceHint(
        channel({ code: 'bank', name: 'Bank Transfer', cashKind: 'bank' }),
      ),
    ).toContain('exactly as Bank Transfer issued it');
  });

  it('points at the confirmation message rather than at a figure to hand', () => {
    expect(externalReferenceHint(channel())).toContain('confirmation message on the');
  });

  it('rules out the date and the phone number, which is the whole point', () => {
    for (const subject of [
      channel(),
      channel({ code: 'bank', name: 'Bank Transfer', cashKind: 'bank' }),
      channel({ code: 'later', name: 'Something Later', cashKind: 'unregistered_kind' }),
      undefined,
    ]) {
      const hint = externalReferenceHint(subject);

      expect(hint, subject?.code ?? 'no channel').toContain('date');
      expect(hint, subject?.code ?? 'no channel').toContain('phone number');
    }
  });

  it('warns that a code already recorded is refused', () => {
    // The refusal the counter met. Saying so on the form is cheaper than
    // saying it afterwards.
    expect(externalReferenceHint(channel())).toContain(
      'already been recorded is refused',
    );
  });

  it('names no channel code, so a channel registered later reads correctly', () => {
    // Phase 7, F17. A hint that branched on `airtel_money` would be a second
    // copy of the register, and the static hardcoding audit refuses one.
    const later = externalReferenceHint(
      channel({ code: 'card', name: 'Card Terminal', cashKind: 'card_settlement' }),
    );

    expect(later).toContain('exactly as Card Terminal issued it');
    expect(later).not.toContain('Airtel');
    expect(later).not.toContain('MTN');
  });
});

import { describe, expect, it } from 'vitest';

import {
  carriedDateSchema,
  carriedOverFeeSchema,
  evidenceReferenceSchema,
  openingSavingsBalanceSchema,
  registerMemberDirectlySchemaFor,
} from '../../lib/validation/membership-direct';

/**
 * What a direct registration form is allowed to say.
 *
 * ## What these tests are not
 *
 * They are not the control. Every rule below is restated in the database,
 * where it binds a caller who never loads the form — `tests/db/
 * direct-membership-registration.test.ts` is where that is proven. What is
 * tested here is that the officer at the counter gets a sentence under the
 * right field instead of a refusal from a function that has already taken two
 * advisory locks.
 *
 * ## The one rule worth stating twice
 *
 * A carried-over fee and a fee handed over now are mutually exclusive, and
 * the schema refuses each one's fields in the other's mode. That is not
 * tidiness: a submission carrying both a payment channel and a carried-over
 * amount is a submission nobody can read afterwards, and the figure that was
 * really settled would be whichever one the database happened to look at
 * first.
 */

/** A registration that validates, with the fee being paid at the counter. */
const COLLECTING = {
  fullName: 'Sarah Nakato',
  sex: 'female',
  dateOfBirth: '1990-02-03',
  phone: '0772123456',
  occupation: 'Trader',
  villageArea: 'Kalerwe',
  district: 'Kampala',
  idempotencyKey: '7f1d4c4a-6c7a-4a8f-9a3f-2b1d4c4a6c7a',
  consentMethod: 'witnessed_in_branch',
  signatureName: 'Sarah Nakato',
  witnessProfileId: '2b1d4c4a-6c7a-4a8f-9a3f-7f1d4c4a6c7a',
  feeMode: 'collect',
  paymentMethod: 'cash',
} as const;

/** The same registration with the fee settled in the previous register. */
const CARRIED = {
  ...COLLECTING,
  feeMode: 'carried_over',
  paymentMethod: '',
  carriedFeeAmount: '5000',
  carriedFeePaidOn: '2024-06-01',
  carriedFeeEvidence: 'Receipt book 3, page 14',
} as const;

/** Cash takes no external reference; mobile money requires one. */
const RULE = { cash: false, mobile_money: true } as const;
const LABELS = { cash: 'Cash', mobile_money: 'Mobile money' } as const;

const schema = registerMemberDirectlySchemaFor(RULE, LABELS);

/** The first message against one field, or undefined. */
function errorOn(input: unknown, field: string): string | undefined {
  const parsed = schema.safeParse(input);
  if (parsed.success) return undefined;
  return parsed.error.issues.find((issue) => issue.path[0] === field)?.message;
}

describe('registering a member who was never a borrower', () => {
  it('accepts a registration with the fee paid at the counter', () => {
    expect(schema.safeParse(COLLECTING).success).toBe(true);
  });

  it('accepts a registration with the fee settled in the previous register', () => {
    expect(schema.safeParse(CARRIED).success).toBe(true);
  });

  it('asks how the fee arrived when it is being paid now', () => {
    expect(errorOn({ ...COLLECTING, paymentMethod: '' }, 'paymentMethod')).toBe(
      'Say how the registration fee arrived.',
    );
  });

  it('does not ask how the fee arrived when it was paid before', () => {
    expect(errorOn(CARRIED, 'paymentMethod')).toBeUndefined();
  });

  it('asks how a deposit arrived even when the fee was carried over', () => {
    expect(errorOn({ ...CARRIED, initialDeposit: '20000' }, 'paymentMethod')).toBe(
      'Say how the first deposit arrived.',
    );
  });

  it('requires the reference a channel says it carries', () => {
    expect(
      errorOn({ ...COLLECTING, paymentMethod: 'mobile_money' }, 'externalReference'),
    ).toBe('Mobile money payments need the reference from the network or the bank.');
  });

  it('refuses a reference from a channel that carries none', () => {
    expect(
      errorOn({ ...COLLECTING, externalReference: 'MM123' }, 'externalReference'),
    ).toBe('Cash payments carry no external reference.');
  });

  it('refuses a payment reference on a fee that was paid before', () => {
    expect(errorOn({ ...CARRIED, externalReference: 'MM123' }, 'externalReference')).toBe(
      'A fee paid before this system has no payment reference here.',
    );
  });
});

describe('a fee that was paid before', () => {
  it.each([
    ['carriedFeeAmount', 'Enter what the previous register says was paid.'],
    ['carriedFeePaidOn', 'Enter the date the previous register gives.'],
    ['carriedFeeEvidence', 'Say where this came from in the previous register.'],
  ])('requires %s', (field, message) => {
    expect(errorOn({ ...CARRIED, [field]: '' }, field)).toBe(message);
  });

  it.each(['carriedFeeAmount', 'carriedFeePaidOn', 'carriedFeeEvidence'] as const)(
    'refuses %s when the fee is being paid now',
    (field) => {
      const value = field === 'carriedFeeAmount' ? '5000' : '2024-06-01';
      expect(
        errorOn(
          { ...COLLECTING, [field]: field === 'carriedFeeEvidence' ? 'Book 3' : value },
          field,
        ),
      ).toBe('The fee is being paid now, so there is nothing to carry over.');
    },
  );
});

describe('a savings balance the member already held', () => {
  it('accepts a balance with a date and a source', () => {
    expect(
      schema.safeParse({
        ...COLLECTING,
        openingBalance: '600000',
        openingHeldSince: '2024-01-01',
        openingEvidence: 'Savings book 7',
      }).success,
    ).toBe(true);
  });

  it('requires the date it has been held since', () => {
    expect(
      errorOn(
        { ...COLLECTING, openingBalance: '600000', openingEvidence: 'Savings book 7' },
        'openingHeldSince',
      ),
    ).toBe('Enter the date the member has been saving since.');
  });

  it('requires where the balance came from', () => {
    expect(
      errorOn(
        { ...COLLECTING, openingBalance: '600000', openingHeldSince: '2024-01-01' },
        'openingEvidence',
      ),
    ).toBe('Say where the balance came from in the previous register.');
  });

  it('refuses a date with no balance to describe', () => {
    expect(
      errorOn({ ...COLLECTING, openingHeldSince: '2024-01-01' }, 'openingHeldSince'),
    ).toBe('There is no carried-over balance for this to describe.');
  });

  it('keeps a deposit and a carried-over balance apart', () => {
    // Both at once is legitimate: a member hands over money today *and*
    // already held some. Neither refuses the other, and the database writes
    // them as two transactions under two keys.
    expect(
      schema.safeParse({
        ...COLLECTING,
        initialDeposit: '20000',
        openingBalance: '600000',
        openingHeldSince: '2024-01-01',
        openingEvidence: 'Savings book 7',
      }).success,
    ).toBe(true);
  });
});

describe('a deposit taken today', () => {
  it('requires the deposit reference a channel says it carries', () => {
    expect(
      errorOn(
        {
          ...COLLECTING,
          paymentMethod: 'mobile_money',
          externalReference: 'MM123',
          initialDeposit: '20000',
        },
        'depositReference',
      ),
    ).toBe('Enter the reference for the deposit as well.');
  });

  it('refuses the same reference for the fee and the deposit', () => {
    expect(
      errorOn(
        {
          ...COLLECTING,
          paymentMethod: 'mobile_money',
          externalReference: 'MM123',
          initialDeposit: '20000',
          depositReference: 'MM123',
        },
        'depositReference',
      ),
    ).toBe('Use a different transaction reference for the savings deposit.');
  });

  it('refuses a reference with no deposit to belong to', () => {
    expect(
      errorOn(
        {
          ...COLLECTING,
          paymentMethod: 'mobile_money',
          externalReference: 'MM1',
          depositReference: 'MM2345',
        },
        'depositReference',
      ),
    ).toBe('There is no deposit for this reference to belong to.');
  });
});

describe('the person', () => {
  it('refuses an alternative number that is the main number', () => {
    expect(
      errorOn({ ...COLLECTING, alternativePhone: COLLECTING.phone }, 'alternativePhone'),
    ).toBe('The alternative number is the same as the main number.');
  });
});

describe('a date a previous register gives', () => {
  it('accepts a date in the past', () => {
    expect(carriedDateSchema.safeParse('2020-01-01').success).toBe(true);
  });

  it('refuses a date in the future', () => {
    const future = new Date(Date.now() + 40 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    expect(carriedDateSchema.safeParse(future).error?.issues[0]?.message).toBe(
      'That date is in the future.',
    );
  });
});

describe('where a figure came from', () => {
  it('accepts a short real answer from a real book', () => {
    expect(evidenceReferenceSchema.safeParse('p14').success).toBe(true);
  });

  it('refuses a blank one', () => {
    expect(evidenceReferenceSchema.safeParse('').success).toBe(false);
  });
});

describe('carrying something onto a membership that already exists', () => {
  const BASE = {
    membershipId: '7f1d4c4a-6c7a-4a8f-9a3f-2b1d4c4a6c7a',
    amount: '5000',
    evidenceReference: 'Receipt book 3, page 14',
    idempotencyKey: '2b1d4c4a-6c7a-4a8f-9a3f-7f1d4c4a6c7a',
  } as const;

  it('takes a fee with the date it was paid', () => {
    expect(
      carriedOverFeeSchema.safeParse({ ...BASE, paidOn: '2024-06-01' }).success,
    ).toBe(true);
  });

  it('takes a balance with the date it has been held since', () => {
    expect(
      openingSavingsBalanceSchema.safeParse({ ...BASE, heldSince: '2024-06-01' }).success,
    ).toBe(true);
  });

  it('refuses a fee with no evidence', () => {
    expect(
      carriedOverFeeSchema.safeParse({
        ...BASE,
        paidOn: '2024-06-01',
        evidenceReference: '',
      }).success,
    ).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';

import {
  CLIENT_STATUSES,
  statusIsAssignable,
  PROFILE_DETAILS,
  PROFILE_DETAIL_COUNT,
  MINIMUM_CLIENT_AGE,
  ageOn,
  canBorrow,
  formatCalendarDate,
  formatClientLocation,
  isClientStatus,
  isNin,
  describeMissingDetails,
  isSex,
  maskNin,
  profileDetailLabel,
  ninAgreesWithSex,
  normalizeNin,
  statusRequiresReason,
} from '@/lib/domain/client';
import {
  changeClientStatusSchema,
  clientLoginBlockSchema,
  clientLoginRequestedSchema,
  createClientLoginSchema,
  createClientSchema,
  createGuarantorSchema,
  updateGuarantorSchema,
  createRemarkSchema,
  dateOfBirthSchema,
  isAllowedDocumentMimeType,
  isAllowedPhotoMimeType,
  linkGuarantorSchema,
  ninSchema,
  optionalNinSchema,
  resetClientLoginPasswordSchema,
  setClientPortalAccessSchema,
  updateClientSchema,
  updateIncompleteClientSchema,
} from '@/lib/validation/client';
import { contentMatchesDeclaredType } from '@/lib/storage/file-types';

/** A registration payload that passes, for tests that vary one field. */
const VALID_CLIENT = {
  fullName: 'Nakato Beatrice',
  sex: 'female',
  dateOfBirth: '1990-05-12',
  phone: '0771234567',
  alternativePhone: '',
  occupation: 'Trader',
  businessType: 'Produce',
  villageArea: 'Kalerwe',
  district: 'Kampala',
  nin: '',
  notes: '',
};

describe('client status', () => {
  it('names exactly the five business states, and the one nobody sets', () => {
    expect([...CLIENT_STATUSES]).toEqual([
      'active',
      'inactive',
      'suspended',
      'blacklisted',
      'archived',
      // F6. Written by merge_client_records and by nothing else. It is in the
      // list because a row read from the database can carry it and the
      // directory has to name it; it is not a state anybody moves a client to.
      'merged',
    ]);
  });

  it('offers every state but the merged one', () => {
    expect(CLIENT_STATUSES.filter(statusIsAssignable)).toEqual([
      'active',
      'inactive',
      'suspended',
      'blacklisted',
      'archived',
    ]);
    expect(statusIsAssignable('merged')).toBe(false);
  });

  it('discriminates statuses', () => {
    expect(isClientStatus('blacklisted')).toBe(true);
    expect(isClientStatus('deleted')).toBe(false);
    expect(isClientStatus('')).toBe(false);
    expect(isClientStatus(undefined)).toBe(false);
  });

  it('demands a reason only for a deliberate restriction', () => {
    expect(statusRequiresReason('suspended')).toBe(true);
    expect(statusRequiresReason('blacklisted')).toBe(true);
    // No judgement is implied by these, so none needs explaining.
    expect(statusRequiresReason('active')).toBe(false);
    expect(statusRequiresReason('inactive')).toBe(false);
    expect(statusRequiresReason('archived')).toBe(false);
  });

  it('lets only an active client borrow', () => {
    expect(canBorrow('active')).toBe(true);

    for (const status of ['inactive', 'suspended', 'blacklisted', 'archived'] as const) {
      expect(canBorrow(status), status).toBe(false);
    }
  });
});

describe('sex', () => {
  it('matches the national identity document', () => {
    expect(isSex('female')).toBe(true);
    expect(isSex('male')).toBe(true);
    expect(isSex('Female')).toBe(false);
    expect(isSex('other')).toBe(false);
  });
});

describe('where a client lives', () => {
  it('joins the village or area and the district', () => {
    expect(formatClientLocation('Kyebando', 'Kampala')).toBe('Kyebando, Kampala');
  });

  // A legacy-imported record may hold one part, the other, or neither. The
  // point of the helper is that none of those renders a lone comma.
  it('gives the one part it has, without a dangling comma', () => {
    expect(formatClientLocation('Kyebando', null)).toBe('Kyebando');
    expect(formatClientLocation(null, 'Kampala')).toBe('Kampala');
  });

  it('is null when neither part is on file', () => {
    expect(formatClientLocation(null, null)).toBeNull();
  });

  // Blank is as absent as null: an empty string in the column would otherwise
  // produce 'Kyebando, ' with nothing after the comma.
  it('treats blank and whitespace as absent', () => {
    expect(formatClientLocation('Kyebando', '')).toBe('Kyebando');
    expect(formatClientLocation('   ', 'Kampala')).toBe('Kampala');
    expect(formatClientLocation('', '  ')).toBeNull();
  });
});

describe('the National Identification Number', () => {
  it('accepts a well-formed number', () => {
    expect(isNin('CM91051234ABCD')).toBe(true);
    expect(isNin('CF88120000ZZZZ')).toBe(true);
  });

  it.each([
    ['too short', 'CM9105123ABC'],
    ['too long', 'CM91051234ABCDE'],
    ['wrong first letter', 'XM91051234ABCD'],
    ['wrong sex marker', 'CX91051234ABCD'],
    ['lowercase', 'cm91051234abcd'],
    ['with punctuation', 'CM-91051234ABC'],
    ['empty', ''],
  ])('rejects one that is %s', (_label, value) => {
    expect(isNin(value)).toBe(false);
  });

  it('normalises spacing and case, which is formatting rather than correction', () => {
    // Cards are read aloud and typed with spaces. The characters themselves
    // are never altered.
    expect(normalizeNin('cm 9105 1234 abcd')).toBe('CM91051234ABCD');
    expect(normalizeNin('CM-9105-1234-ABCD')).toBe('CM91051234ABCD');
    expect(normalizeNin('  CM91051234ABCD  '.trim())).toBe('CM91051234ABCD');
  });

  it('does not pad or repair a wrong-length number', () => {
    // The business works from the card in the person's hand. Silently
    // "fixing" identity data produces records that match nothing.
    const parsed = ninSchema.safeParse('CM123');
    expect(parsed.success).toBe(false);
  });

  it('accepts a normalisable number through the schema', () => {
    const parsed = ninSchema.safeParse('cm 9105 1234 abcd');
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data).toBe('CM91051234ABCD');
  });

  it('treats blank as absent rather than invalid', () => {
    // A client registered before their card is present still gets a record.
    const parsed = optionalNinSchema.safeParse('');
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data).toBeNull();
  });

  it('masks to the last three characters', () => {
    expect(maskNin('CM91051234ABCD')).toBe('***BCD');
    expect(maskNin('ABC')).toBe('***');
    expect(maskNin('')).toBe('***');
  });

  it('reports a sex disagreement without deciding which field is wrong', () => {
    expect(ninAgreesWithSex('CF91051234ABCD', 'female')).toBe(true);
    expect(ninAgreesWithSex('CM91051234ABCD', 'male')).toBe(true);
    // A mismatch means somebody mistyped one of the two — which one is a
    // person's judgement, not a form's.
    expect(ninAgreesWithSex('CF91051234ABCD', 'male')).toBe(false);
    expect(ninAgreesWithSex('CM91051234ABCD', 'female')).toBe(false);
  });
});

describe('age', () => {
  it('counts completed years', () => {
    expect(ageOn(new Date('1990-05-12'), new Date('2026-05-12'))).toBe(36);
    // The day before the birthday, they are still 35.
    expect(ageOn(new Date('1990-05-12'), new Date('2026-05-11'))).toBe(35);
    expect(ageOn(new Date('1990-05-12'), new Date('2026-05-13'))).toBe(36);
  });

  it('handles a birthday at the turn of the year', () => {
    expect(ageOn(new Date('2000-01-01'), new Date('2025-12-31'))).toBe(25);
    expect(ageOn(new Date('2000-12-31'), new Date('2025-01-01'))).toBe(24);
  });

  it('rejects a date of birth below the borrowing age', () => {
    const tooYoung = new Date();
    tooYoung.setFullYear(tooYoung.getFullYear() - (MINIMUM_CLIENT_AGE - 1));

    const parsed = dateOfBirthSchema.safeParse(tooYoung.toISOString().slice(0, 10));

    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues[0]?.message).toMatch(/18 years old/);
    }
  });

  it('accepts somebody who turned 18 today', () => {
    const exactly = new Date();
    exactly.setFullYear(exactly.getFullYear() - MINIMUM_CLIENT_AGE);

    const parsed = dateOfBirthSchema.safeParse(exactly.toISOString().slice(0, 10));
    expect(parsed.success).toBe(true);
  });

  it.each([
    ['a mistyped year', '1890-01-01'],
    ['a non-date', 'yesterday'],
    ['the wrong format', '12/05/1990'],
    ['empty', ''],
  ])('rejects %s', (_label, value) => {
    expect(dateOfBirthSchema.safeParse(value).success).toBe(false);
  });

  it.each([
    ['30 February', '1990-02-30'],
    ['29 February in a common year', '1990-02-29'],
    ['31 April', '1990-04-31'],
    ['month 13', '1990-13-01'],
    ['day 00', '1990-01-00'],
    ['month 00', '1990-00-01'],
  ])('rejects %s rather than rolling it over', (_label, value) => {
    // JavaScript parses these and quietly moves them to a different day.
    // Recording a date of birth other than the one submitted is the quiet
    // corruption of identity data this module exists to prevent.
    expect(dateOfBirthSchema.safeParse(value).success, value).toBe(false);
  });

  it('accepts 29 February in a leap year', () => {
    expect(dateOfBirthSchema.safeParse('1988-02-29').success).toBe(true);
  });

  it('renders a stored calendar date without shifting it', () => {
    // A date of birth is a calendar date, not an instant. Converting it to
    // Kampala time would show the wrong day for anyone born before 03:00.
    expect(formatCalendarDate('1990-05-12')).toBe('12 May 1990');
    expect(formatCalendarDate('not a date')).toBe('—');
  });
});

describe('registering a client', () => {
  it('accepts the confirmed business fields', () => {
    const parsed = createClientSchema.safeParse(VALID_CLIENT);
    expect(parsed.success).toBe(true);
  });

  it('normalises the phone number to E.164', () => {
    const parsed = createClientSchema.safeParse({
      ...VALID_CLIENT,
      phone: '0771 234 567',
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.phone).toBe('+256771234567');
  });

  it.each([
    ['fullName', ''],
    ['sex', ''],
    ['dateOfBirth', ''],
    ['phone', ''],
    ['occupation', ''],
    ['villageArea', ''],
    ['district', ''],
  ])('requires %s', (field, value) => {
    const parsed = createClientSchema.safeParse({ ...VALID_CLIENT, [field]: value });
    expect(parsed.success, field).toBe(false);
  });

  it.each([
    ['alternativePhone', ''],
    ['businessType', ''],
    ['nin', ''],
    ['notes', ''],
  ])('treats %s as optional', (field, value) => {
    const parsed = createClientSchema.safeParse({ ...VALID_CLIENT, [field]: value });
    expect(parsed.success, field).toBe(true);
  });

  it('rejects an invalid phone number', () => {
    for (const phone of ['123', '+1555123456', '07712345', 'not a phone']) {
      const parsed = createClientSchema.safeParse({ ...VALID_CLIENT, phone });
      expect(parsed.success, phone).toBe(false);
    }
  });

  it('rejects an alternative number identical to the main one', () => {
    const parsed = createClientSchema.safeParse({
      ...VALID_CLIENT,
      phone: '0771234567',
      alternativePhone: '+256771234567',
    });

    // Written two ways, the same number. Normalising first is what lets this
    // be caught rather than stored as a second contact that is not one.
    expect(parsed.success).toBe(false);
  });

  it('trims surrounding whitespace', () => {
    const parsed = createClientSchema.safeParse({
      ...VALID_CLIENT,
      occupation: '  Trader  ',
      villageArea: '  Kalerwe ',
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.occupation).toBe('Trader');
      expect(parsed.data.villageArea).toBe('Kalerwe');
    }
  });

  it('rejects a whitespace-only required field', () => {
    const parsed = createClientSchema.safeParse({
      ...VALID_CLIENT,
      occupation: '   ',
    });

    expect(parsed.success).toBe(false);
  });

  it('bounds every free-text field', () => {
    for (const field of ['occupation', 'villageArea', 'district', 'notes']) {
      const parsed = createClientSchema.safeParse({
        ...VALID_CLIENT,
        [field]: 'x'.repeat(5000),
      });
      expect(parsed.success, field).toBe(false);
    }
  });

  it('has no client number field at all', () => {
    // A schema that accepted one would imply a caller could choose it. The
    // database mints it and refuses a supplied value.
    const parsed = createClientSchema.safeParse({
      ...VALID_CLIENT,
      clientNumber: 'CL26999',
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect('clientNumber' in parsed.data).toBe(false);
    }
  });

  it.each([
    ['a script tag in a name', '<script>alert(1)</script>'],
    ['an HTML entity attack', '"><img src=x onerror=alert(1)>'],
    ['a template injection', '${process.env.SUPABASE_SECRET_KEY}'],
  ])('rejects %s as a name, because names are letters', (_label, fullName) => {
    // The name pattern allows letters, spaces, hyphens, apostrophes and full
    // stops. That is not the XSS defence — React escaping is — but it means a
    // payload never reaches storage in the first place.
    const parsed = createClientSchema.safeParse({ ...VALID_CLIENT, fullName });
    expect(parsed.success).toBe(false);
  });

  it('accepts a real Ugandan name with an apostrophe or hyphen', () => {
    for (const fullName of [
      "N'gambwa Sarah",
      'Mary-Jane Nabukeera',
      'John Paul Okello',
    ]) {
      const parsed = createClientSchema.safeParse({ ...VALID_CLIENT, fullName });
      expect(parsed.success, fullName).toBe(true);
    }
  });

  it('allows a free-text field to contain markup, which the view escapes', () => {
    // Occupation and notes are genuinely free text — a trader might write
    // "Hardware & building". Rejecting angle brackets here would be the wrong
    // layer; React escapes on output, and the database stores text.
    const parsed = createClientSchema.safeParse({
      ...VALID_CLIENT,
      occupation: 'Hardware & building',
      notes: 'Shop is <next to> the mosque',
    });

    expect(parsed.success).toBe(true);
  });
});

describe('editing a client', () => {
  const VALID_UPDATE = {
    ...VALID_CLIENT,
    clientId: '11111111-2222-4333-8444-555555555555',
  };

  it('accepts a well-formed edit', () => {
    expect(updateClientSchema.safeParse(VALID_UPDATE).success).toBe(true);
  });

  it('carries no privileged field', () => {
    const parsed = updateClientSchema.safeParse({
      ...VALID_UPDATE,
      status: 'blacklisted',
      clientNumber: 'CL26999',
      profileId: '11111111-2222-4333-8444-666666666666',
      photoPath: 'clients/x/photo/y.jpg',
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      // The allowlist is the type. Each of these has its own operation and
      // its own capability, so none can ride along with a general edit.
      for (const field of ['status', 'clientNumber', 'profileId', 'photoPath']) {
        expect(field in parsed.data, field).toBe(false);
      }
    }
  });

  it('requires a well-formed client identifier', () => {
    const parsed = updateClientSchema.safeParse({
      ...VALID_UPDATE,
      clientId: 'not-a-uuid',
    });
    expect(parsed.success).toBe(false);
  });
});

describe('changing a status', () => {
  const CLIENT_ID = '11111111-2222-4333-8444-555555555555';

  it.each(['suspended', 'blacklisted'])('demands a reason for %s', (status) => {
    const parsed = changeClientStatusSchema.safeParse({
      clientId: CLIENT_ID,
      status,
      reason: '',
    });

    expect(parsed.success, status).toBe(false);
  });

  it('rejects a reason that is merely a keystroke', () => {
    const parsed = changeClientStatusSchema.safeParse({
      clientId: CLIENT_ID,
      status: 'blacklisted',
      reason: 'x',
    });

    expect(parsed.success).toBe(false);
  });

  it('accepts a restriction with a real reason', () => {
    const parsed = changeClientStatusSchema.safeParse({
      clientId: CLIENT_ID,
      status: 'blacklisted',
      reason: 'Defaulted on two loans and left the district.',
    });

    expect(parsed.success).toBe(true);
  });

  it.each(['active', 'inactive', 'archived'])('accepts %s without a reason', (status) => {
    const parsed = changeClientStatusSchema.safeParse({
      clientId: CLIENT_ID,
      status,
      reason: '',
    });
    expect(parsed.success, status).toBe(true);
  });

  it('rejects a status outside the vocabulary', () => {
    const parsed = changeClientStatusSchema.safeParse({
      clientId: CLIENT_ID,
      status: 'deleted',
      reason: 'because',
    });
    expect(parsed.success).toBe(false);
  });

  it('bounds the reason', () => {
    const parsed = changeClientStatusSchema.safeParse({
      clientId: CLIENT_ID,
      status: 'suspended',
      reason: 'x'.repeat(2000),
    });
    expect(parsed.success).toBe(false);
  });
});

describe('the optional online account', () => {
  const CLIENT_ID = '11111111-2222-4333-8444-555555555555';

  it('reads an unticked box as no request, not as missing input', () => {
    // A browser sends nothing at all for an unticked checkbox. If that parsed
    // as a failure, registering a customer without a login would stop working
    // — which is the one thing §3 says must not change.
    for (const value of [null, undefined, '']) {
      const parsed = clientLoginRequestedSchema.safeParse({ createLogin: value });
      expect(parsed.success).toBe(true);
      expect(parsed.data?.createLogin).toBe(false);
    }
  });

  it('reads a ticked box as a request', () => {
    expect(
      clientLoginRequestedSchema.safeParse({ createLogin: 'on' }).data?.createLogin,
    ).toBe(true);
  });

  it('accepts a login phone number and a long enough temporary password', () => {
    const parsed = clientLoginBlockSchema.safeParse({
      loginPhone: '0771 234 567',
      temporaryPassword: 'market day 11!',
    });

    expect(parsed.success).toBe(true);
    // Normalised, because `0771234567` and `+256771234567` are the same number
    // written two ways, and the authentication address is derived from it.
    expect(parsed.data?.loginPhone).toBe('+256771234567');
  });

  it('refuses a short temporary password, naming the field', () => {
    const parsed = clientLoginBlockSchema.safeParse({
      loginPhone: '+256771234567',
      temporaryPassword: 'short',
    });

    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((issue) => issue.path[0])).toContain(
      'temporaryPassword',
    );
  });

  it('refuses a login phone number that is not a Ugandan one', () => {
    const parsed = clientLoginBlockSchema.safeParse({
      loginPhone: '12345',
      temporaryPassword: 'market day 11!',
    });

    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((issue) => issue.path[0])).toContain('loginPhone');
  });

  it('requires both fields once the box is ticked', () => {
    const parsed = clientLoginBlockSchema.safeParse({});

    expect(parsed.success).toBe(false);
    const fields = parsed.error?.issues.map((issue) => issue.path[0]) ?? [];
    expect(fields).toContain('loginPhone');
    expect(fields).toContain('temporaryPassword');
  });

  it('takes a temporary password for an assisted reset, and a customer', () => {
    expect(
      resetClientLoginPasswordSchema.safeParse({
        clientId: CLIENT_ID,
        temporaryPassword: 'market day 11!',
      }).success,
    ).toBe(true);

    expect(
      resetClientLoginPasswordSchema.safeParse({
        clientId: CLIENT_ID,
        temporaryPassword: 'short',
      }).success,
    ).toBe(false);
  });

  it('will not read a missing field as "turn access off"', () => {
    // A two-valued choice rather than a checkbox, because this arrives from a
    // button and the absent case must not deactivate anybody.
    expect(setClientPortalAccessSchema.safeParse({ clientId: CLIENT_ID }).success).toBe(
      false,
    );
    expect(
      setClientPortalAccessSchema.safeParse({ clientId: CLIENT_ID, access: '' }).success,
    ).toBe(false);

    for (const access of ['enable', 'disable']) {
      expect(
        setClientPortalAccessSchema.safeParse({ clientId: CLIENT_ID, access }).success,
      ).toBe(true);
    }
  });

  it('needs a customer to attach the account to, when created later', () => {
    expect(
      createClientLoginSchema.safeParse({
        clientId: 'not-a-uuid',
        loginPhone: '+256771234567',
        temporaryPassword: 'market day 11!',
      }).success,
    ).toBe(false);

    expect(
      createClientLoginSchema.safeParse({
        clientId: CLIENT_ID,
        loginPhone: '+256771234567',
        temporaryPassword: 'market day 11!',
      }).success,
    ).toBe(true);
  });
});

describe('remarks', () => {
  const CLIENT_ID = '11111111-2222-4333-8444-555555555555';

  it('accepts a real remark', () => {
    const parsed = createRemarkSchema.safeParse({
      clientId: CLIENT_ID,
      body: 'Payment was two weeks late in March; promised to settle by Friday.',
      category: 'payment_concern',
    });

    expect(parsed.success).toBe(true);
  });

  it.each([
    ['empty', ''],
    ['whitespace', '   '],
    ['a single keystroke', 'x'],
  ])('rejects a remark that is %s', (_label, body) => {
    // This table cannot be edited afterwards, so a mis-click must not become
    // a permanent record.
    const parsed = createRemarkSchema.safeParse({
      clientId: CLIENT_ID,
      body,
      category: 'general',
    });
    expect(parsed.success).toBe(false);
  });

  it('bounds the length', () => {
    const parsed = createRemarkSchema.safeParse({
      clientId: CLIENT_ID,
      body: 'x'.repeat(2001),
      category: 'general',
    });
    expect(parsed.success).toBe(false);
  });

  it('accepts exactly the maximum length', () => {
    const parsed = createRemarkSchema.safeParse({
      clientId: CLIENT_ID,
      body: 'x'.repeat(2000),
      category: 'general',
    });
    expect(parsed.success).toBe(true);
  });

  it('does not offer retraction as a category a person may choose', () => {
    // `retraction` is set by the retract action, which also records which
    // remark is being withdrawn. Choosing it by hand would produce a
    // retraction that retracts nothing.
    const parsed = createRemarkSchema.safeParse({
      clientId: CLIENT_ID,
      body: 'Withdrawing this',
      category: 'retraction',
    });
    expect(parsed.success).toBe(false);
  });

  it('stores markup as written, for the view to escape', () => {
    const parsed = createRemarkSchema.safeParse({
      clientId: CLIENT_ID,
      body: '<script>alert("remark")</script> said he would pay',
      category: 'general',
    });

    // A remark is free text about a real conversation. Rejecting angle
    // brackets would be the wrong layer: React escapes on output.
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.body).toContain('<script>');
    }
  });
});

describe('guarantors', () => {
  /*
    Five questions, since December 2026. Sex, date of birth, a second number,
    district, occupation and employer were asked until then and read by no
    rule; the columns and every answer already in them remain, and an older
    record is still legal.
  */
  const VALID_GUARANTOR = {
    fullName: 'Okello John',
    phone: '0781234567',
    location: 'Bweyogerere',
    nin: 'CM900123456789',
  };

  it('accepts the five a guarantor is asked for', () => {
    expect(createGuarantorSchema.safeParse(VALID_GUARANTOR).success).toBe(true);
  });

  it.each([
    ['fullName', ''],
    ['phone', ''],
    ['location', ''],
  ])('requires %s', (field, value) => {
    const parsed = createGuarantorSchema.safeParse({
      ...VALID_GUARANTOR,
      [field]: value,
    });
    expect(parsed.success, field).toBe(false);
  });

  it('no longer asks the six that no rule reads', () => {
    // Sent by an older form, and ignored rather than refused.
    const parsed = createGuarantorSchema.safeParse({
      ...VALID_GUARANTOR,
      sex: 'male',
      dateOfBirth: '1985-03-03',
      alternativePhone: '0771234567',
      occupation: 'Teacher',
      district: 'Wakiso',
      employerName: 'Kampala Primary',
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(Object.keys(parsed.data).sort()).toEqual([
        'fullName',
        'location',
        'nin',
        'phone',
      ]);
    }
  });

  it('treats the identification number as optional in the form', () => {
    // Optional here and required by `validate_loan_for_approval_internal`:
    // the register may hold a guarantor whose card has not been copied yet,
    // and the approval of any loan they guarantee is what is refused.
    const parsed = createGuarantorSchema.safeParse({ ...VALID_GUARANTOR, nin: '' });
    expect(parsed.success).toBe(true);
  });

  /*
    F08, and the one place in the application where a guarantor is asked for a
    date of birth.

    Registration is not that place and must not become it: `createGuarantorSchema`
    has no `dateOfBirth` key and the case above proves one sent is discarded.
    `updateGuarantorSchema` has one, optional, because `guarantor_age_unknown`
    refuses the approval of a loan guaranteed by somebody whose age the business
    cannot confirm, and the form on the loan workbench is where that refusal is
    answered.
  */
  describe('the date of birth the loan workbench asks for', () => {
    const VALID_UPDATE = {
      ...VALID_GUARANTOR,
      guarantorId: '11111111-2222-4333-8444-555555555555',
    };

    it('is not asked for at registration', () => {
      expect('dateOfBirth' in createGuarantorSchema.shape).toBe(false);
    });

    it('is optional on an edit, and blank leaves what is on file alone', () => {
      for (const value of ['', undefined, null]) {
        const parsed = updateGuarantorSchema.safeParse({
          ...VALID_UPDATE,
          dateOfBirth: value,
        });
        expect(parsed.success, String(value)).toBe(true);
        if (parsed.success) expect(parsed.data.dateOfBirth).toBeNull();
      }
    });

    it('accepts a date of birth that is given', () => {
      const parsed = updateGuarantorSchema.safeParse({
        ...VALID_UPDATE,
        dateOfBirth: '1988-02-29',
      });
      expect(parsed.success).toBe(true);
      if (parsed.success) expect(parsed.data.dateOfBirth).toBe('1988-02-29');
    });

    it('refuses a guarantor below the age the business requires', () => {
      const lastYear = new Date();
      lastYear.setUTCFullYear(lastYear.getUTCFullYear() - 12);
      const parsed = updateGuarantorSchema.safeParse({
        ...VALID_UPDATE,
        dateOfBirth: lastYear.toISOString().slice(0, 10),
      });

      expect(parsed.success).toBe(false);
      if (!parsed.success) {
        // "A guarantor must be…", not "A client must be…". The subject is a
        // parameter of the schema for exactly this sentence: an officer told
        // the wrong noun on the guarantor's own card has to work out which
        // record the message is about.
        expect(parsed.error.issues.map((issue) => issue.message).join(' ')).toContain(
          'A guarantor must be at least 18',
        );
      }
    });

    it('refuses a date that is not a date, as it does for a client', () => {
      for (const value of ['1990-02-30', '11-02-1990', '1899-12-31']) {
        const parsed = updateGuarantorSchema.safeParse({
          ...VALID_UPDATE,
          dateOfBirth: value,
        });
        expect(parsed.success, value).toBe(false);
      }
    });
  });

  it('requires a relationship when attaching to a client', () => {
    const parsed = linkGuarantorSchema.safeParse({
      clientId: '11111111-2222-4333-8444-555555555555',
      guarantorId: '11111111-2222-4333-8444-666666666666',
      relationshipToClient: '',
    });
    expect(parsed.success).toBe(false);
  });

  it('accepts a relationship', () => {
    const parsed = linkGuarantorSchema.safeParse({
      clientId: '11111111-2222-4333-8444-555555555555',
      guarantorId: '11111111-2222-4333-8444-666666666666',
      relationshipToClient: 'Brother',
    });
    expect(parsed.success).toBe(true);
  });
});

describe('upload types', () => {
  it('accepts the photograph formats phones produce', () => {
    for (const mime of ['image/jpeg', 'image/png', 'image/webp', 'image/heic']) {
      expect(isAllowedPhotoMimeType(mime), mime).toBe(true);
    }
  });

  it('excludes SVG from photographs', () => {
    // An SVG is a document that can contain script, so a stored SVG served
    // from this origin would be a scripting vector dressed as a picture.
    // Nobody photographs a client with a vector camera.
    expect(isAllowedPhotoMimeType('image/svg+xml')).toBe(false);
    expect(isAllowedDocumentMimeType('image/svg+xml')).toBe(false);
  });

  it.each([
    'application/x-msdownload',
    'text/html',
    'application/javascript',
    'application/zip',
    'application/octet-stream',
    '',
  ])('rejects %s', (mime) => {
    expect(isAllowedPhotoMimeType(mime), mime).toBe(false);
    expect(isAllowedDocumentMimeType(mime), mime).toBe(false);
  });

  it('accepts a PDF for an identity document but not for a photograph', () => {
    // A national ID is often scanned rather than photographed.
    expect(isAllowedDocumentMimeType('application/pdf')).toBe(true);
    expect(isAllowedPhotoMimeType('application/pdf')).toBe(false);
  });
});

describe('upload content, checked by its first bytes', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);
  // 'MZ' — a Windows executable.
  const exe = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]);
  // '<?xml' — an SVG renamed to .png.
  const svg = new Uint8Array([0x3c, 0x3f, 0x78, 0x6d, 0x6c, 0x20]);

  it('accepts content that matches its declared type', () => {
    expect(contentMatchesDeclaredType('image/jpeg', jpeg)).toBe(true);
    expect(contentMatchesDeclaredType('image/png', png)).toBe(true);
    expect(contentMatchesDeclaredType('application/pdf', pdf)).toBe(true);
  });

  it('refuses an executable renamed to a photograph', () => {
    // An extension is a claim; the first bytes are evidence.
    expect(contentMatchesDeclaredType('image/jpeg', exe)).toBe(false);
    expect(contentMatchesDeclaredType('image/png', exe)).toBe(false);
  });

  it('refuses an SVG declaring itself a PNG', () => {
    expect(contentMatchesDeclaredType('image/png', svg)).toBe(false);
  });

  it('refuses a JPEG declaring itself a PNG, and the reverse', () => {
    expect(contentMatchesDeclaredType('image/png', jpeg)).toBe(false);
    expect(contentMatchesDeclaredType('image/jpeg', png)).toBe(false);
  });

  it('refuses a type it has no signature for, rather than waving it through', () => {
    // Failing closed matters more here than supporting an exotic format.
    expect(contentMatchesDeclaredType('image/gif', jpeg)).toBe(false);
    expect(contentMatchesDeclaredType('image/svg+xml', svg)).toBe(false);
    expect(contentMatchesDeclaredType('', jpeg)).toBe(false);
  });

  it('refuses a file too short to carry a signature', () => {
    expect(contentMatchesDeclaredType('image/jpeg', new Uint8Array([0xff]))).toBe(false);
    expect(contentMatchesDeclaredType('image/png', new Uint8Array([]))).toBe(false);
  });

  it('requires both markers for a container format', () => {
    // RIFF without WEBP at byte 8 is some other RIFF file — an AVI, say.
    const riffOnly = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x41, 0x56, 0x49, 0x20,
    ]);
    expect(contentMatchesDeclaredType('image/webp', riffOnly)).toBe(false);

    const webp = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    ]);
    expect(contentMatchesDeclaredType('image/webp', webp)).toBe(true);
  });
});

describe('completing a profile the paper register left short', () => {
  const COMPLETE = {
    fullName: 'Nakato Beatrice',
    sex: 'female',
    dateOfBirth: '1990-05-12',
    phone: '0771234567',
    alternativePhone: '',
    occupation: 'Trader',
    businessType: 'Produce',
    villageArea: 'Kalerwe',
    district: 'Kampala',
    nin: '',
    notes: '',
    clientId: '11111111-2222-4333-8444-555555555555',
  };

  it('accepts a save that fills in only part of what is missing', () => {
    // Forty-one of the register's borrowers are short of at least one of the
    // six. An officer who has the occupation today and the date of birth
    // tomorrow must be able to save the occupation, or the record stays as it
    // is and the borrower is turned away twice.
    const parsed = updateIncompleteClientSchema.safeParse({
      ...COMPLETE,
      sex: '',
      dateOfBirth: '',
      occupation: 'Trader',
    });

    expect(parsed.success).toBe(true);
  });

  it('accepts a save that fills in none of it', () => {
    const parsed = updateIncompleteClientSchema.safeParse({
      ...COMPLETE,
      sex: '',
      dateOfBirth: '',
      phone: '',
      occupation: '',
      villageArea: '',
      district: '',
    });

    expect(parsed.success).toBe(true);
  });

  it('still requires the name, which no record is without', () => {
    // The relaxation is for details the paper register did not carry. A client
    // with no name is not an incomplete record, it is a different defect.
    expect(
      updateIncompleteClientSchema.safeParse({ ...COMPLETE, fullName: '' }).success,
    ).toBe(false);
  });

  it('still validates what is supplied', () => {
    // Optional is not unchecked. A date of birth that makes the borrower nine
    // years old is refused on this path exactly as it is on the strict one.
    expect(
      updateIncompleteClientSchema.safeParse({ ...COMPLETE, dateOfBirth: '2017-01-01' })
        .success,
    ).toBe(false);
    expect(
      updateIncompleteClientSchema.safeParse({ ...COMPLETE, phone: '12345' }).success,
    ).toBe(false);
    expect(
      updateIncompleteClientSchema.safeParse({ ...COMPLETE, sex: 'other' }).success,
    ).toBe(false);
  });

  it('refuses an alternative phone equal to the main one, as the strict path does', () => {
    // The refine has to survive the fields becoming nullable, which is where a
    // relaxed copy of a schema usually loses a rule.
    expect(
      updateIncompleteClientSchema.safeParse({
        ...COMPLETE,
        alternativePhone: COMPLETE.phone,
      }).success,
    ).toBe(false);
  });

  it('carries no privileged field, any more than the strict path does', () => {
    const parsed = updateIncompleteClientSchema.safeParse({
      ...COMPLETE,
      status: 'blacklisted',
      clientNumber: 'CL26999',
      profileId: '11111111-2222-4333-8444-666666666666',
      photoPath: 'clients/x/photo/y.jpg',
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      for (const field of ['status', 'clientNumber', 'profileId', 'photoPath']) {
        expect(field in parsed.data).toBe(false);
      }
    }
  });

  it('is the only path that relaxes anything', () => {
    // The strict schema must keep refusing the same payload, so the lenient
    // one cannot be reached by accident: `updateClientAction` picks it only
    // for a client whose `profile_incomplete` the database reports true.
    expect(
      updateClientSchema.safeParse({ ...COMPLETE, sex: '', dateOfBirth: '' }).success,
    ).toBe(false);
  });
});

describe('the six details a loan requires', () => {
  it('names them in the order the database reports them', () => {
    // `public.client_missing_details` returns exactly this list, in this
    // order, and `tests/db/application-recovery.test.ts` asserts that against
    // a live database. Both halves are needed: this one fails fast when the
    // list here drifts, and that one fails when the database's does.
    expect(PROFILE_DETAILS.map((detail) => detail.field)).toEqual([
      'phone',
      'sex',
      'dateOfBirth',
      'occupation',
      'villageArea',
      'district',
    ]);
  });

  it('pairs each with the column it is generated from', () => {
    expect(PROFILE_DETAILS.map((detail) => detail.column)).toEqual([
      'phone',
      'sex',
      'date_of_birth',
      'occupation',
      'village_area',
      'district',
    ]);
  });

  it('counts six, which is what the screens tell staff', () => {
    expect(PROFILE_DETAIL_COUNT).toBe(6);
  });

  it('reads as a sentence rather than a list of field names', () => {
    expect(describeMissingDetails(['sex'])).toBe('sex');
    expect(describeMissingDetails(['sex', 'dateOfBirth'])).toBe('sex and date of birth');
    expect(describeMissingDetails(['phone', 'sex', 'villageArea'])).toBe(
      'phone number, sex and village or area',
    );
  });

  it('says nothing when nothing is missing', () => {
    expect(describeMissingDetails([])).toBe('');
  });

  it('falls back to the raw name rather than rendering nothing', () => {
    // A field added to the generated column before it is added here must still
    // reach the screen as something a reader can act on.
    expect(profileDetailLabel('nextOfKin')).toBe('nextOfKin');
  });
});

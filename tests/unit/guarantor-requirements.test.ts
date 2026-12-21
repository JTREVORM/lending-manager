import { describe, expect, it } from 'vitest';

import {
  GUARANTOR_REQUIREMENTS,
  describeGuarantorRequirement,
  guarantorRequirementLivesOn,
  missingGuarantorRequirements,
} from '@/lib/domain/guarantor';

/**
 * What an approval refuses a guarantor for, clause by clause.
 *
 * These assertions are paired with `validate_loan_for_approval_internal`. Its
 * `guarantor_incomplete` test is three `btrim(coalesce(…, '')) = ''` clauses —
 * the telephone number, the location and the relationship — and an identity
 * existence check. Two more facts come back under codes of their own:
 * `guarantor_consent_missing` for the undertaking, and `guarantor_age_unknown`
 * for the date of birth. The database answers each with a count, which is why
 * this exists: a count sent an officer looking at LN260050's guarantor for an
 * unnamed defect, and what they did next was register the person a second
 * time.
 *
 * `occupation` was a fourth blank-test until `20261219000100` removed it. It
 * is deliberately absent here, and the case below guards its absence: a
 * guarantor registered by the five-question form has no occupation and must
 * read as complete on that count, because the database approves them for it.
 *
 * The date of birth went the other way on the same day. `20261219000100`
 * relaxed the NOT NULL, which left `guarantor_min_age_years` unenforceable —
 * three functions compared a date against it and every one of them passed an
 * absent date, and the approval rule read none at all. `20261221000100` makes
 * the approval refuse an unknown age, so it is a requirement, and the form
 * that supplies it is the same one that supplies the other three.
 *
 * `tests/db/loan-lifecycle.test.ts` asserts that the database agrees with this
 * list on a real loan. This asserts the list itself.
 */
function complete(): {
  phone: string | null;
  location: string | null;
  relationshipToClient: string | null;
  hasIdentification: boolean;
  dateOfBirth: string | null;
  consentSigned: boolean;
} {
  return {
    phone: '+256771234567',
    location: 'Bweyogerere',
    relationshipToClient: 'Sister',
    hasIdentification: true,
    dateOfBirth: '1990-04-11',
    consentSigned: true,
  };
}

describe('missingGuarantorRequirements', () => {
  it('finds nothing missing on a complete guarantor', () => {
    expect(missingGuarantorRequirements(complete())).toEqual([]);
  });

  it('names a missing telephone number', () => {
    expect(missingGuarantorRequirements({ ...complete(), phone: null })).toEqual([
      'phone',
    ]);
  });

  /*
    The F07 regression, as a test.

    A guarantor registered through the five-question form holds a name, a
    telephone number, an identification number, a location and a relationship,
    and no occupation. `20261219000100` stopped `validate_loan_for_approval`
    reading one; for two days this module went on naming it, so the loan
    screen told an officer that an approval would be refused for a field no
    form offers — and `CompleteGuarantorRecordForm` has no input that could
    have cleared it.
  */
  it('finds nothing missing on a guarantor the five-question form produced', () => {
    expect(
      missingGuarantorRequirements({
        phone: '+256771234567',
        location: 'Bweyogerere',
        relationshipToClient: 'Sister',
        hasIdentification: true,
        // Not one of the five, and recorded afterwards on the loan workbench.
        // A record that has reached the point of being approvable holds one.
        dateOfBirth: '1990-04-11',
        consentSigned: true,
      }),
    ).toEqual([]);
  });

  it('does not name an occupation among the requirements', () => {
    expect(GUARANTOR_REQUIREMENTS).not.toContain('occupation');
    expect(GUARANTOR_REQUIREMENTS).toEqual([
      'phone',
      'location',
      'relationship',
      'identification',
      'date_of_birth',
      'undertaking',
    ]);
  });

  /*
    The F08 regression, as a test.

    This is the state the five-question form leaves a guarantor in before
    anybody opens the loan workbench: every one of the five answered, and no
    date of birth. Until `20261221000100` the approval let that through, so
    `guarantor_min_age_years` was enforced against nobody registered after
    19 December. The screen has to name it, because naming it is what makes
    the refusal answerable rather than a second registration.
  */
  it('names a missing date of birth', () => {
    expect(missingGuarantorRequirements({ ...complete(), dateOfBirth: null })).toEqual([
      'date_of_birth',
    ]);
  });

  it('names a missing location', () => {
    expect(missingGuarantorRequirements({ ...complete(), location: null })).toEqual([
      'location',
    ]);
  });

  it('names a missing relationship', () => {
    expect(
      missingGuarantorRequirements({ ...complete(), relationshipToClient: null }),
    ).toEqual(['relationship']);
  });

  it('names missing identification — the refusal LN260050 sat on', () => {
    expect(
      missingGuarantorRequirements({ ...complete(), hasIdentification: false }),
    ).toEqual(['identification']);
  });

  it('names an unsigned undertaking', () => {
    expect(missingGuarantorRequirements({ ...complete(), consentSigned: false })).toEqual(
      ['undertaking'],
    );
  });

  /*
    The SQL writes `btrim(coalesce(c.phone, g.phone), '')) = ''`, so a field
    holding spaces is as absent there as a null is. A screen that disagreed
    would promise an approval the database then refuses.
  */
  it('treats whitespace as absent, exactly as the SQL does', () => {
    expect(
      missingGuarantorRequirements({
        ...complete(),
        phone: '   ',
        location: '\t',
        relationshipToClient: ' ',
        dateOfBirth: '  ',
      }),
    ).toEqual(['phone', 'location', 'relationship', 'date_of_birth']);
  });

  it('names everything at once, in reading order', () => {
    expect(
      missingGuarantorRequirements({
        phone: null,
        location: null,
        relationshipToClient: null,
        hasIdentification: false,
        dateOfBirth: null,
        consentSigned: false,
      }),
    ).toEqual([...GUARANTOR_REQUIREMENTS]);
  });
});

describe('describeGuarantorRequirement', () => {
  it('has a sentence for every requirement', () => {
    for (const requirement of GUARANTOR_REQUIREMENTS) {
      expect(describeGuarantorRequirement(requirement).length).toBeGreaterThan(3);
    }
  });
});

describe('guarantorRequirementLivesOn', () => {
  /*
    The split that decides which form the screen offers. The four facts about
    the person are on the guarantor's own record and are correctable whatever
    the loan's status; the two about this loan are on the application.

    Each of the four has an input in `CompleteGuarantorRecordForm`, which is
    what makes the warning actionable. A requirement that lived on the record
    with no field to supply it is the F07 defect in one sentence — which is
    why the date of birth arrived with its input in the same change as its
    rule, and why this case asserts the pairing rather than trusting it.
  */
  it("puts the person's own facts on their record", () => {
    expect(guarantorRequirementLivesOn('phone')).toBe('record');
    expect(guarantorRequirementLivesOn('location')).toBe('record');
    expect(guarantorRequirementLivesOn('identification')).toBe('record');
    expect(guarantorRequirementLivesOn('date_of_birth')).toBe('record');
  });

  it("puts this loan's own facts on the application", () => {
    expect(guarantorRequirementLivesOn('relationship')).toBe('application');
    expect(guarantorRequirementLivesOn('undertaking')).toBe('application');
  });
});

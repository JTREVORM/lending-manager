/**
 * The age the business requires of a guarantor.
 *
 * `business_settings.guarantor_min_age_years` stopped being enforced on
 * 19 December 2026 and nothing reported it. Three functions compared a date of
 * birth against that setting, and every one of them passed an absent date —
 * `loan_guarantors_check_eligibility` by an explicit `is not null`, and the two
 * candidate pickers by three-valued logic, because `null > date` evaluates to
 * `null` and the CASE branch never fires. A fourth place,
 * `validate_loan_for_approval_internal`, did not read a date of birth at all.
 *
 * None of that mattered while `guarantors.date_of_birth` was NOT NULL: the
 * column's own CHECK refused anybody under eighteen when the row was written.
 * `20261219000100` relaxed that NOT NULL so the five-question registration
 * could write a legal record, and from that moment the only enforcement of the
 * minimum age was a constraint that a NULL satisfies vacuously. Every guarantor
 * registered after it had no age rule applied to them at all. That is F08.
 *
 * `20261221000100` makes the approval read the date. These tests are that rule,
 * in the shape the business meets it:
 *
 *   * a guarantor with no date of birth can still be *attached*, because the
 *     inline capture on an application writes and attaches in one action and
 *     the five questions do not include a date;
 *   * the loan cannot be *approved* until a date is recorded;
 *   * recording one clears it;
 *   * somebody visibly too young is still refused at attachment;
 *   * and a guarantor who was old enough when attached and is not when the
 *     decision is taken is refused at the decision — which is the case the
 *     attachment trigger cannot see, because it fires once.
 */
import { describe, expect, it } from 'vitest';

import { hasDatabase, query, queryOne, skipReason } from '../helpers/db';
import { MINIMUM_CLIENT_AGE } from '@/lib/domain/client';
import {
  approveLoan,
  createDraftLoan,
  createLoanScenario,
  submitLoan,
  tryApproveSubmittedLoan,
} from '../helpers/loan-fixtures';

/**
 * A guarantor exactly as the five-question form leaves one: a name, a phone,
 * a location, an identification number — and no date of birth.
 */
async function createFiveQuestionGuarantor(
  name: string,
  phone: string,
  nin: string,
  dateOfBirth: string | null = null,
): Promise<string> {
  const backer = await queryOne<{ id: string }>(
    `insert into public.guarantors (full_name, phone, location, date_of_birth)
     values ($1, $2, 'Kalerwe', $3::date)
     returning id`,
    [name, phone, dateOfBirth],
  );
  await query(
    `insert into public.guarantor_identities (guarantor_id, nin) values ($1, $2)`,
    [backer.id, nin],
  );
  return backer.id;
}

/** Attach `backerId` to `loanId` with the undertaking already signed. */
async function attachWithUndertaking(
  loanId: string,
  backerId: string,
  signature: string,
): Promise<void> {
  await query(
    `insert into public.loan_guarantors
       (loan_id, guarantor_id, relationship_to_client,
        consent_terms_id, consent_version, consented_at,
        signature_name, witness_name)
     select $1, $2, 'Friend', t.id, t.version, pg_catalog.now(), $3, 'Fixture Witness'
       from public.guarantor_consent_terms t where t.is_current`,
    [loanId, backerId, signature],
  );
}

/** The codes `validate_loan_for_approval` returns for one loan. */
async function approvalFailures(loanId: string): Promise<readonly string[]> {
  const rows = await query<{ failure_code: string }>(
    `select failure_code from public.validate_loan_for_approval($1)`,
    [loanId],
  );
  return rows.map((row) => row.failure_code);
}

async function minimumAge(): Promise<number> {
  const row = await queryOne<{ years: number }>(
    `select guarantor_min_age_years as years from public.business_settings where id = 1`,
  );
  return row.years;
}

const describeDb = hasDatabase ? describe : describe.skip;

if (!hasDatabase) {
  describe('guarantor age suite', () => {
    it.skip(`skipped — ${skipReason}`, () => undefined);
  });
}

describeDb('a guarantor whose age the business does not know', () => {
  it('can still be attached to a draft, because registration does not ask', async () => {
    /*
      Deliberate, and the reason the refusal is at approval rather than at
      attachment. The inline capture on the loan workbench registers a
      guarantor and attaches them in one action; a refusal here would make
      everybody that form produces unattachable, with no control on the screen
      to answer it. That is the shape of the `occupation` defect, and once was
      enough.
    */
    const borrower = await createLoanScenario({ withoutGuarantor: true });
    const loanId = await createDraftLoan(borrower.clientId);
    const backer = await createFiveQuestionGuarantor(
      'Ageless Backer',
      '+256700092001',
      'CM80010192AAAA',
    );

    await expect(
      attachWithUndertaking(loanId, backer, 'Ageless Backer'),
    ).resolves.toBeUndefined();

    const attached = await queryOne<{ count: number }>(
      `select pg_catalog.count(*)::int as count
         from public.loan_guarantors where loan_id = $1`,
      [loanId],
    );
    expect(attached.count).toBe(1);
  });

  it('refuses the approval, naming the age and not something else', async () => {
    /*
      The F08 regression. Before `20261221000100` this loan approved: every
      other rule is satisfied — the guarantor has a phone, a location, a
      relationship, an identification number and a signed undertaking — and no
      rule anywhere read the date of birth.
    */
    const borrower = await createLoanScenario({ withoutGuarantor: true });
    const loanId = await createDraftLoan(borrower.clientId);
    const backer = await createFiveQuestionGuarantor(
      'Unknown Age Backer',
      '+256700092002',
      'CM80010192BBBB',
    );
    await attachWithUndertaking(loanId, backer, 'Unknown Age Backer');
    await submitLoan(loanId, borrower);

    const failures = await approvalFailures(loanId);

    expect(failures).toContain('guarantor_age_unknown');
    // And for the right reason. `guarantor_incomplete` would mean the screen
    // sends the officer looking for a missing phone number that is not missing.
    expect(failures).not.toContain('guarantor_incomplete');
    expect(failures).not.toContain('guarantor_consent_missing');

    const refusal = await tryApproveSubmittedLoan(loanId, borrower);
    expect(refusal).toMatch(/guarantor_age_unknown/);
  });

  it('approves once the date of birth is recorded', async () => {
    // The other half of the rule, and the one that makes it a condition rather
    // than a wall: what the workbench's completion form writes is enough.
    const borrower = await createLoanScenario({ withoutGuarantor: true });
    const loanId = await createDraftLoan(borrower.clientId);
    const backer = await createFiveQuestionGuarantor(
      'Completed Backer',
      '+256700092003',
      'CM80010192CCCC',
    );
    await attachWithUndertaking(loanId, backer, 'Completed Backer');
    await submitLoan(loanId, borrower);

    expect(await approvalFailures(loanId)).toContain('guarantor_age_unknown');

    await query(`update public.guarantors set date_of_birth = $2 where id = $1`, [
      backer,
      '1984-06-02',
    ]);

    expect(await approvalFailures(loanId)).toEqual([]);
    await expect(approveLoan(loanId, borrower)).resolves.toBeUndefined();
  });

  it('catches a borrower standing as guarantor with no date of birth', async () => {
    /*
      The `coalesce(c.date_of_birth, g.date_of_birth)` branch. A guarantee can
      name a client instead of a register entry, and 37 of the 49 clients
      carried in from the paper register hold no date of birth — so this is not
      a hypothetical shape, it is most of the register.
    */
    const borrower = await createLoanScenario({ withoutGuarantor: true });
    const backerClient = await createLoanScenario({ incompleteLegacyClient: true });

    const dob = await queryOne<{ date_of_birth: string | null }>(
      `select date_of_birth from public.clients where id = $1`,
      [backerClient.clientId],
    );
    // The fixture is only useful here if it really is a client with no date.
    expect(dob.date_of_birth).toBeNull();

    const loanId = await createDraftLoan(borrower.clientId);
    await query(
      `insert into public.loan_guarantors
         (loan_id, guarantor_client_id, relationship_to_client,
          consent_terms_id, consent_version, consented_at,
          signature_name, witness_name)
       select $1, $2, 'Neighbour', t.id, t.version, pg_catalog.now(),
              'Legacy Backer', 'Fixture Witness'
         from public.guarantor_consent_terms t where t.is_current`,
      [loanId, backerClient.clientId],
    );
    await submitLoan(loanId, borrower);

    expect(await approvalFailures(loanId)).toContain('guarantor_age_unknown');

    /*
      And it is not a dead end.

      A guarantee that names a client is the case the loan workbench answers
      with a link rather than a form — "This guarantor is a borrower in their
      own right, so these details live on their client record" — so the date
      is supplied on the client, not on a second guarantor record. That it
      clears the refusal is the half worth asserting: a remedy that points
      somewhere is only a remedy if what you do there works.
    */
    const registerBefore = await queryOne<{ rows: string }>(
      `select pg_catalog.count(*)::text as rows from public.guarantors`,
    );

    await query(`update public.clients set date_of_birth = $2 where id = $1`, [
      backerClient.clientId,
      '1984-03-22',
    ]);

    expect(await approvalFailures(loanId)).not.toContain('guarantor_age_unknown');
    expect(await approvalFailures(loanId)).not.toContain('guarantor_underage');

    /*
      And no second record of the person was needed to do it. The duplicate is
      the failure mode this whole line of work exists to prevent, so the count
      is asserted rather than assumed.
    */
    const registerAfter = await queryOne<{ rows: string }>(
      `select pg_catalog.count(*)::text as rows from public.guarantors`,
    );
    expect(registerAfter.rows).toBe(registerBefore.rows);
  });
});

describeDb('a guarantor below the age the business requires', () => {
  it('is refused at attachment, as it always was', async () => {
    /*
      Unchanged by `20261221000100`, and asserted so that the change which
      added the approval clause cannot quietly remove the attachment one.

      The bar is raised rather than the guarantor made a child, because a
      guarantor under eighteen cannot be written at all:
      `guarantors_date_of_birth_adult` is `date_of_birth <= today - interval
      '18 years'` and the interval is a literal. Somebody below a bar the
      business has set *above* eighteen is the only under-the-minimum guarantor
      the schema can hold, and it exercises the same branch of the trigger.
    */
    const borrower = await createLoanScenario({ withoutGuarantor: true });
    const loanId = await createDraftLoan(borrower.clientId);
    const backer = await createFiveQuestionGuarantor(
      'Too Young Backer',
      '+256700092004',
      'CM80010192DDDD',
      '1996-05-05',
    );

    const previous = await minimumAge();
    try {
      await query(
        `update public.business_settings set guarantor_min_age_years = 45 where id = 1`,
      );
      await expect(
        attachWithUndertaking(loanId, backer, 'Too Young Backer'),
      ).rejects.toThrow(/is under 45/i);
    } finally {
      await query(
        `update public.business_settings set guarantor_min_age_years = $1 where id = 1`,
        [previous],
      );
    }
  });

  it('is refused at approval when the bar moved after the attachment', async () => {
    /*
      The case the attachment trigger cannot see.

      It fires once, when the row is written. A business that raises
      `guarantor_min_age_years` afterwards has changed the rule for every
      decision still to be taken, and an approval that trusted a trigger which
      ran last week would approve against last week's rule. So the approval
      re-reads the facts, and this is the test that it does.
    */
    const borrower = await createLoanScenario({ withoutGuarantor: true });
    const loanId = await createDraftLoan(borrower.clientId);
    const backer = await createFiveQuestionGuarantor(
      'Moved Bar Backer',
      '+256700092005',
      'CM80010192EEEE',
      '1996-05-05',
    );
    await attachWithUndertaking(loanId, backer, 'Moved Bar Backer');
    await submitLoan(loanId, borrower);

    // Old enough under the standing rule.
    expect(await approvalFailures(loanId)).toEqual([]);

    const previous = await minimumAge();
    try {
      await query(
        `update public.business_settings set guarantor_min_age_years = 45 where id = 1`,
      );
      const failures = await approvalFailures(loanId);
      expect(failures).toContain('guarantor_underage');
      // The detail is the bar, so the screen can say what it is rather than
      // only that it was not met.
      const detail = await queryOne<{ detail: string | null }>(
        `select detail from public.validate_loan_for_approval($1)
          where failure_code = 'guarantor_underage'`,
        [loanId],
      );
      expect(detail.detail).toBe('45');
    } finally {
      await query(
        `update public.business_settings set guarantor_min_age_years = $1 where id = 1`,
        [previous],
      );
    }
  });
});

describeDb('the minimum age the business may set', () => {
  it('starts at eighteen, because the column constraints cannot go lower', async () => {
    /*
      `guarantor_min_age_years` accepted 16 and 17 and could never honour
      them: `clients_date_of_birth_adult` and `guarantors_date_of_birth_adult`
      both compare against a literal `interval '18 years'`, and a CHECK
      constraint cannot read a setting. Rather than leave a number in the
      settings table that the schema overrules, `20261221000100` narrows the
      range to what the schema can actually deliver.
    */
    const constraint = await queryOne<{ definition: string }>(
      `select pg_get_constraintdef(oid) as definition
         from pg_catalog.pg_constraint
        where conname = 'business_settings_guarantor_age_sane'`,
    );
    expect(constraint.definition).toMatch(/18/);
    expect(constraint.definition).not.toMatch(/16/);

    const previous = await minimumAge();
    try {
      await expect(
        query(
          `update public.business_settings set guarantor_min_age_years = 16 where id = 1`,
        ),
      ).rejects.toThrow(/business_settings_guarantor_age_sane/);
    } finally {
      await query(
        `update public.business_settings set guarantor_min_age_years = $1 where id = 1`,
        [previous],
      );
    }
  });

  /*
    Both ends of the range, and the two values just outside it.

    The constraint is the only place the range exists: the settings screen
    shows the figure and no screen writes it, and `MINIMUM_CLIENT_AGE` in
    TypeScript is the floor rather than a reading of the setting. So a change
    to either bound has to break a test here, or it breaks nothing until an
    approval is refused in production by a number nobody meant to allow.
  */
  it('accepts eighteen and eighty, and nothing either side of them', async () => {
    const previous = await minimumAge();

    try {
      for (const accepted of [18, 80]) {
        await query(
          `update public.business_settings set guarantor_min_age_years = $1 where id = 1`,
          [accepted],
        );
        expect(await minimumAge()).toBe(accepted);
      }

      for (const refused of [17, 81]) {
        await expect(
          query(
            `update public.business_settings set guarantor_min_age_years = $1 where id = 1`,
            [refused],
          ),
        ).rejects.toThrow(/business_settings_guarantor_age_sane/);
      }
    } finally {
      await query(
        `update public.business_settings set guarantor_min_age_years = $1 where id = 1`,
        [previous],
      );
    }
  });

  /*
    And the floor agrees with the one the forms state in a sentence.

    `A guarantor must be at least 18 years old.` is written from
    `MINIMUM_CLIENT_AGE`, a constant rather than a reading of this setting —
    deliberately, because a Zod schema shared with client components cannot
    query the database. What makes that safe is that the constant is the
    *floor*: anything above it is enforced at approval, by the rule that can
    read the setting. What would make it unsafe is the two numbers drifting
    apart, so they are compared here.
  */
  it('has the same floor as the message the forms show', async () => {
    const constraint = await queryOne<{ definition: string }>(
      `select pg_get_constraintdef(oid) as definition
         from pg_catalog.pg_constraint
        where conname = 'business_settings_guarantor_age_sane'`,
    );

    const floor = /guarantor_min_age_years >= (\d+)/.exec(constraint.definition)?.[1];

    expect(floor).toBe(String(MINIMUM_CLIENT_AGE));

    /*
      And the two date-of-birth constraints hard-code the same eighteen, which
      is the whole reason the floor is where it is: a CHECK cannot read a
      setting, so no setting below their literal could ever take effect.
    */
    const columnChecks = await query<{ definition: string }>(
      `select pg_get_constraintdef(oid) as definition
         from pg_catalog.pg_constraint
        where conname in ('clients_date_of_birth_adult', 'guarantors_date_of_birth_adult')`,
    );

    expect(columnChecks).toHaveLength(2);

    for (const row of columnChecks) {
      expect(row.definition).toMatch(/18 years/);
    }
  });
});

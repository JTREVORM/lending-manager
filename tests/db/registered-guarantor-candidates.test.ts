/**
 * The borrower's own registered guarantors, as attachable candidates.
 *
 * ## The defect this function exists to close
 *
 * A guarantor in this business is a person in `public.guarantors` associated
 * with a borrower through `public.client_guarantors`. That association is what
 * the client's profile shows under Guarantors, and it is what staff create
 * when a borrower brings somebody who vouches for them.
 *
 * The loan application could name a guarantor two ways and neither of them was
 * that one. `public.guarantor_candidates` searches `public.clients` — another
 * *borrower* standing for this one — and the external-guarantor form registers
 * somebody new. So the one person a staff member was actually looking for, the
 * guarantor already on the borrower's profile, could not be selected anywhere
 * on the application.
 *
 * On LN260001 that is what happened: the officer could not find the guarantor
 * in the picker, registered her on the client's profile instead, and the loan
 * reached `pending_approval` with none — where `validate_loan_for_approval`
 * refuses it for `insufficient_guarantors` and
 * `loan_guarantors_check_eligibility` refuses any correction, the application
 * having left draft.
 *
 * These tests hold the missing half in place: the association is found, the
 * relationship comes with it, somebody already on the loan is marked rather
 * than hidden, and each rule that would refuse the write is reported as a
 * reason instead of as an absence.
 */
import { describe, expect, it } from 'vitest';

import { hasDatabase, query, queryOne } from '../helpers/db';
import { createDraftLoan, createLoanScenario } from '../helpers/loan-fixtures';

interface Candidate {
  readonly guarantor_id: string;
  readonly link_id: string;
  readonly full_name: string;
  readonly phone: string;
  readonly occupation: string;
  readonly location: string;
  readonly relationship_to_client: string;
  readonly has_identification: boolean;
  readonly guaranteeing_count: number;
  readonly already_attached: boolean;
  readonly eligible: boolean;
  readonly reasons: readonly string[];
}

function candidates(clientId: string, loanId: string | null = null) {
  return query<Candidate>(
    `select * from public.registered_guarantor_candidates($1, $2)`,
    [clientId, loanId],
  );
}

describe.skipIf(!hasDatabase)(
  'the borrower’s registered guarantors',
  { timeout: 60_000 },
  () => {
    it('finds the guarantor on the borrower’s profile', async () => {
      // The assertion the application never made. Before this function existed
      // there was no query anywhere in the system that answered "who is already
      // registered against this borrower, and may they stand for a loan".
      const scenario = await createLoanScenario();

      const found = await candidates(scenario.clientId);

      expect(found).toHaveLength(1);
      expect(found[0]?.guarantor_id).toBe(scenario.guarantorId);
      expect(found[0]?.full_name).toBe('Loan Guarantor');
      expect(found[0]?.eligible).toBe(true);
      expect(found[0]?.reasons).toEqual([]);
    });

    it('carries the relationship the register already records', async () => {
      // So the picker can prefill it. Retyping "Brother" is work the screen can
      // do, and a relationship nobody retyped is a relationship nobody mistyped.
      const scenario = await createLoanScenario();

      const found = await candidates(scenario.clientId);

      expect(found[0]?.relationship_to_client).toBe('Brother');
    });

    it('returns nothing for a borrower who has nobody registered', async () => {
      const scenario = await createLoanScenario({ withoutGuarantor: true });

      expect(await candidates(scenario.clientId)).toHaveLength(0);
    });

    it('omits a detached association, which is history rather than a choice', async () => {
      const scenario = await createLoanScenario();

      await query(
        `update public.client_guarantors
          set active = false, detached_at = pg_catalog.now(), detached_reason = 'fixture'
        where client_id = $1`,
        [scenario.clientId],
      );

      expect(await candidates(scenario.clientId)).toHaveLength(0);
    });

    it('marks somebody already on this loan rather than hiding them', async () => {
      // Hidden, a staff member goes looking for a guarantor who is already
      // attached and concludes the screen has lost her.
      const scenario = await createLoanScenario();
      const loanId = await createDraftLoan(scenario.clientId, {
        withoutLoanGuarantors: true,
      });

      await query(
        `insert into public.loan_guarantors (loan_id, guarantor_id, relationship_to_client)
       values ($1, $2, 'Brother')`,
        [loanId, scenario.guarantorId],
      );

      const found = await candidates(scenario.clientId, loanId);

      expect(found).toHaveLength(1);
      expect(found[0]?.already_attached).toBe(true);
      expect(found[0]?.eligible).toBe(false);
      expect(found[0]?.reasons).toContain('already_attached');
    });

    it('does not mark them attached against a different loan', async () => {
      const scenario = await createLoanScenario();
      const attachedTo = await createDraftLoan(scenario.clientId, {
        withoutLoanGuarantors: true,
      });

      await query(
        `insert into public.loan_guarantors (loan_id, guarantor_id, relationship_to_client)
       values ($1, $2, 'Brother')`,
        [attachedTo, scenario.guarantorId],
      );

      // With no loan in the question at all, which is how the one-page
      // application asks it: the loan does not exist yet.
      const found = await candidates(scenario.clientId, null);

      expect(found[0]?.already_attached).toBe(false);
      expect(found[0]?.eligible).toBe(true);
    });

    it('reports a guarantor with no identification as the approval would', async () => {
      // `validate_loan_for_approval` refuses the loan for `guarantor_incomplete`
      // without a NIN, so the picker says so before the attachment rather than
      // after the submission.
      const scenario = await createLoanScenario({ incompleteGuarantor: true });

      const found = await candidates(scenario.clientId);

      expect(found[0]?.has_identification).toBe(false);
      expect(found[0]?.eligible).toBe(false);
      expect(found[0]?.reasons).toContain('no_identification');
    });

    it('reports an archived guarantor, which the trigger refuses outright', async () => {
      const scenario = await createLoanScenario();

      await query(
        `update public.guarantors set archived_at = pg_catalog.now() where id = $1`,
        [scenario.guarantorId],
      );

      const found = await candidates(scenario.clientId);

      expect(found[0]?.eligible).toBe(false);
      expect(found[0]?.reasons).toContain('guarantor_archived');
    });

    it('counts the active loans this person already stands behind', async () => {
      const scenario = await createLoanScenario();

      const ceiling = await queryOne<{ guarantor_max_active_loans: number }>(
        `select guarantor_max_active_loans from public.business_settings where id = 1`,
      );

      expect(Number(ceiling.guarantor_max_active_loans)).toBeGreaterThan(0);

      const found = await candidates(scenario.clientId);

      // Nothing active yet, so nothing counted and nothing refused.
      expect(Number(found[0]?.guaranteeing_count)).toBe(0);
      expect(found[0]?.reasons).not.toContain('guarantee_limit');
    });
  },
);

import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import {
  BusinessDetailsSummary,
  SalaryDetailsForm,
  SalaryDetailsSummary,
} from '@/components/loans/application-details-form';
import { LoanDocumentsPanel } from '@/components/loans/loan-documents-panel';
import { LoanGuarantorSection } from '@/components/loans/loan-guarantor-section';
import type {
  GuarantorCandidate,
  GuarantorConsentTerms,
  LoanApplicationProfile,
  LoanDocument,
  LoanGuarantor,
  RegisteredGuarantorCandidate,
} from '@/lib/data/loan-application';
import { attachExternalGuarantorAction } from '@/lib/loans/application-actions';
import { updateGuarantorAction } from '@/lib/guarantors/actions';

/**
 * The Phase 13 application screens.
 *
 * What these can check without a database is the thing that matters most about
 * this part of the system: whether a staff member is told *why* somebody
 * cannot guarantee a loan, whether a guarantor who has not signed is visibly
 * unsigned, and whether an undertaking is shown in full before it is accepted.
 * A guarantor is agreeing to pay somebody else's debt; what makes that
 * enforceable is that they were shown the words.
 */
vi.mock('next/navigation', () => ({
  usePathname: () => '/loans',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

/*
  The guarantor register's own action, posted by the card's record-completion
  form. Mocked for the same reason as the application's actions: the module is
  `'use server'` and reaches `server-only` through the storage helpers, which
  a client component under test cannot import.
*/
vi.mock('@/lib/guarantors/actions', () => ({
  updateGuarantorAction: vi.fn(),
}));

vi.mock('@/lib/loans/application-actions', () => ({
  saveSalaryDetailsAction: vi.fn(),
  saveBusinessDetailsAction: vi.fn(),
  attachClientGuarantorAction: vi.fn(),
  attachExternalGuarantorAction: vi.fn(),
  attachRegisteredGuarantorAction: vi.fn(),
  removeLoanGuarantorAction: vi.fn(),
  recordGuarantorConsentAction: vi.fn(),
  uploadLoanDocumentAction: vi.fn(),
  removeLoanDocumentAction: vi.fn(),
}));

const LOAN_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

const TERMS: GuarantorConsentTerms = {
  id: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
  version: '1.0',
  title: 'Guarantor undertaking',
  body: 'I confirm that I have read and understood this undertaking before signing it. I agree to act as guarantor for the loan described on this application.',
  effectiveFrom: '2026-10-01',
};

function guarantor(overrides: Partial<LoanGuarantor> = {}): LoanGuarantor {
  return {
    id: '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
    loanId: LOAN_ID,
    subjectKind: 'external',
    guarantorId: '2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e',
    guarantorClientId: null,
    clientNumber: null,
    fullName: 'Nabirye Sarah',
    phone: '+256771234567',
    alternativePhone: null,
    sex: 'female',
    dateOfBirth: '1988-04-12',
    occupation: 'Tailor',
    employerName: 'Self employed',
    location: 'Bweyogerere',
    district: 'Wakiso',
    relationshipToClient: 'Sister',
    consentTermsId: null,
    consentVersion: null,
    consentedAt: null,
    signatureName: null,
    witnessName: null,
    witnessPhone: null,
    consentPlace: null,
    consentSigned: false,
    hasIdentification: true,
    hasSignatureImage: false,
    hasPhotograph: true,
    evidenceFrozen: false,
    documentCount: 0,
    createdAt: '2026-10-01T08:00:00Z',
    ...overrides,
  };
}

function candidate(overrides: Partial<GuarantorCandidate> = {}): GuarantorCandidate {
  return {
    clientId: '3c4d5e6f-7a8b-4c9d-8e1f-2a3b4c5d6e7f',
    clientNumber: 'CL26007',
    fullName: 'Okello Joseph',
    phone: '+256700111222',
    occupation: 'Boda rider',
    location: 'Kawempe',
    district: 'Kampala',
    status: 'active',
    hasIdentification: true,
    activeLoanCount: 0,
    arrearsAmount: 0,
    guaranteeingCount: 0,
    alreadyAttached: false,
    eligible: true,
    reasons: [],
    ...overrides,
  };
}

/*
  Phase 21 removed `LoanWorkflowTabs` and the three tests that rendered it.
  The strip duplicated the sidebar's Loan Management module, and what replaced
  it — the heading naming the open view — is a pure function, covered in
  `tests/unit/loan-application-validation.test.ts`, and asserted in a browser
  in `tests/e2e/specs/loan-application.write.spec.ts`.
*/

// ---------------------------------------------------------------------------
describe('guarantors on an application', () => {
  it('says how many are still needed', () => {
    render(
      <LoanGuarantorSection
        loanId={LOAN_ID}
        guarantors={[]}
        candidates={[]}
        registered={[]}
        searchTerm=""
        terms={TERMS}
        editable
        awaitingDecision
        canUpdateGuarantor
        canLink
        canCreate
        requiredCount={2}
      />,
    );

    expect(screen.getByText(/needs 2 guarantors and has none/i)).toBeTruthy();
  });

  it('warns that an unsigned undertaking blocks the approval', () => {
    render(
      <LoanGuarantorSection
        loanId={LOAN_ID}
        guarantors={[guarantor()]}
        candidates={[]}
        registered={[]}
        searchTerm=""
        terms={TERMS}
        editable
        awaitingDecision
        canUpdateGuarantor
        canLink
        canCreate
        requiredCount={1}
      />,
    );

    expect(screen.getByText(/has not signed the undertaking/i)).toBeTruthy();
    expect(screen.getAllByText('Not signed').length).toBeGreaterThan(0);
  });

  it('shows the version, the signatory and the witness once it is signed', () => {
    render(
      <LoanGuarantorSection
        loanId={LOAN_ID}
        guarantors={[
          guarantor({
            consentSigned: true,
            consentVersion: '1.0',
            consentedAt: '2026-10-02T09:15:00Z',
            signatureName: 'Nabirye Sarah',
            witnessName: 'Opio Daniel',
          }),
        ]}
        candidates={[]}
        registered={[]}
        searchTerm=""
        terms={TERMS}
        editable
        awaitingDecision
        canUpdateGuarantor
        canLink
        canCreate
        requiredCount={1}
      />,
    );

    expect(screen.getByText('Undertaking version 1.0')).toBeTruthy();
    expect(screen.getByText('Opio Daniel')).toBeTruthy();
    expect(
      screen.getByText(/Publishing a new version does not change what this guarantor/i),
    ).toBeTruthy();
  });

  it('distinguishes an existing client from somebody new', () => {
    render(
      <LoanGuarantorSection
        loanId={LOAN_ID}
        guarantors={[
          guarantor({
            subjectKind: 'client',
            guarantorId: null,
            guarantorClientId: '4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a',
            clientNumber: 'CL26009',
          }),
        ]}
        candidates={[]}
        registered={[]}
        searchTerm=""
        terms={TERMS}
        editable
        awaitingDecision
        canUpdateGuarantor
        canLink
        canCreate
        requiredCount={1}
      />,
    );

    expect(screen.getByText('Existing client')).toBeTruthy();
    expect(screen.getByText(/CL26009/)).toBeTruthy();
  });

  it('says when a guarantor has no identification on file', () => {
    render(
      <LoanGuarantorSection
        loanId={LOAN_ID}
        guarantors={[guarantor({ hasIdentification: false })]}
        candidates={[]}
        registered={[]}
        searchTerm=""
        terms={TERMS}
        editable
        awaitingDecision
        canUpdateGuarantor
        canLink
        canCreate
        requiredCount={1}
      />,
    );

    expect(screen.getByText('No — approval will be refused')).toBeTruthy();
  });

  it('offers no controls once the application has left draft', () => {
    render(
      <LoanGuarantorSection
        loanId={LOAN_ID}
        guarantors={[guarantor()]}
        candidates={[]}
        registered={[]}
        searchTerm=""
        terms={TERMS}
        editable={false}
        awaitingDecision={false}
        canUpdateGuarantor
        canLink
        canCreate
        requiredCount={1}
      />,
    );

    expect(screen.queryByText('Add a guarantor')).toBeNull();
    expect(screen.queryByText('Take the undertaking')).toBeNull();
  });

  /*
    The other half of the same rule, and the one LN260050 turned on. *Which*
    people stand behind an application freezes at submission; an unsigned
    undertaking and the guarantor's own file do not, because the first is a
    signature nobody has taken yet and the second describes the person rather
    than the agreement. The screen used to freeze all three together, which is
    how an application refused for `guarantor_incomplete` came to have no
    control on it that could clear the refusal.
  */
  it('still takes the undertaking and completes the record while awaiting a decision', () => {
    render(
      <LoanGuarantorSection
        loanId={LOAN_ID}
        guarantors={[guarantor({ consentSigned: false, hasIdentification: false })]}
        candidates={[]}
        registered={[]}
        searchTerm=""
        terms={TERMS}
        editable={false}
        awaitingDecision
        canUpdateGuarantor
        canLink
        canCreate
        requiredCount={1}
      />,
    );

    // The people cannot be changed.
    expect(screen.queryByText('Add a guarantor')).toBeNull();

    // What is outstanding is named, not counted.
    expect(screen.getByText('a National Identification Number on file')).toBeTruthy();

    // And both remedies are on the screen.
    expect(screen.getByText('Take the undertaking')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Complete .*’s record/ })).toBeTruthy();
  });

  /*
    A1. The confirmation of a save, after the save has removed the reason the
    form was on the screen.

    `CompleteGuarantorRecordForm` holds its result in `useActionState`, and the
    card used to render it only while something was missing — so the save that
    completed a record unmounted the component holding the news of it. The
    officer saw the form disappear and was told nothing, in the one case where
    being told matters most, and the remedy staff reach for when they cannot
    tell a save from a silent failure is to do it again. For a guarantor that
    means a second record of the same person, which is LN260050's whole
    history.

    This is the unmount itself, reproduced: render with something missing,
    save, then re-render as the server would once the fact is on the record.
    The browser proves the same thing in
    `tests/e2e/specs/guarantor-confirmation.write.spec.ts`; this proves it in
    milliseconds, and fails on the exact line that regressed.
  */
  it('keeps the confirmation after the save that completes the record', async () => {
    const user = userEvent.setup();

    vi.mocked(updateGuarantorAction).mockResolvedValue({
      ok: true,
      message: 'The guarantor record has been updated.',
    });

    const incomplete = guarantor({ dateOfBirth: null });

    const { rerender } = render(
      <LoanGuarantorSection
        loanId={LOAN_ID}
        guarantors={[incomplete]}
        candidates={[]}
        registered={[]}
        searchTerm=""
        terms={TERMS}
        editable={false}
        awaitingDecision
        canUpdateGuarantor
        canLink
        canCreate
        requiredCount={1}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Complete .*’s record/ }));
    await user.click(screen.getByRole('button', { name: /save these details/i }));

    expect(
      await screen.findByText('The guarantor record has been updated.'),
    ).toBeTruthy();

    /*
      The server action revalidates, and the card comes back with a record that
      is no longer missing anything. Before the fix this re-render was the end
      of the confirmation.
    */
    rerender(
      <LoanGuarantorSection
        loanId={LOAN_ID}
        guarantors={[guarantor({ dateOfBirth: '1986-08-14' })]}
        candidates={[]}
        registered={[]}
        searchTerm=""
        terms={TERMS}
        editable={false}
        awaitingDecision
        canUpdateGuarantor
        canLink
        canCreate
        requiredCount={1}
      />,
    );

    expect(screen.getByText('The guarantor record has been updated.')).toBeTruthy();

    // And the form is correctly gone: the message is not a leftover control
    // that nobody removed, it is the news of a record that is now complete.
    expect(screen.queryByRole('button', { name: /Complete .*’s record/ })).toBeNull();
    expect(screen.getByText('14 Aug 1986')).toBeTruthy();
  });

  /*
    The other half, which always worked and must go on working: a save that
    leaves something still missing keeps both the message and the form.
  */
  it('keeps the confirmation and the form when something is still missing', async () => {
    const user = userEvent.setup();

    vi.mocked(updateGuarantorAction).mockResolvedValue({
      ok: true,
      message: 'The guarantor record has been updated.',
    });

    const { rerender } = render(
      <LoanGuarantorSection
        loanId={LOAN_ID}
        guarantors={[guarantor({ dateOfBirth: null, hasIdentification: false })]}
        candidates={[]}
        registered={[]}
        searchTerm=""
        terms={TERMS}
        editable={false}
        awaitingDecision
        canUpdateGuarantor
        canLink
        canCreate
        requiredCount={1}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Complete .*’s record/ }));
    await user.click(screen.getByRole('button', { name: /save these details/i }));

    expect(
      await screen.findByText('The guarantor record has been updated.'),
    ).toBeTruthy();

    // The identification went in; the date of birth did not.
    rerender(
      <LoanGuarantorSection
        loanId={LOAN_ID}
        guarantors={[guarantor({ dateOfBirth: null, hasIdentification: true })]}
        candidates={[]}
        registered={[]}
        searchTerm=""
        terms={TERMS}
        editable={false}
        awaitingDecision
        canUpdateGuarantor
        canLink
        canCreate
        requiredCount={1}
      />,
    );

    expect(screen.getByText('The guarantor record has been updated.')).toBeTruthy();
    /*
      The form is still there — open, as the officer left it, because a
      successful save does not close it and nothing about this record is
      finished. The collapsed button comes back on the next navigation; what
      matters here is that the fields did not go away with something still
      outstanding.
    */
    expect(screen.getByRole('button', { name: /save these details/i })).toBeTruthy();
    expect(
      screen.getByText('a date of birth, so their age can be confirmed'),
    ).toBeTruthy();
  });

  /*
    And a complete record with nothing to report draws neither. The component
    is mounted for every external guarantor now, so "mounted" must not mean
    "visible".
  */
  it('draws nothing at all for a complete record that was not just saved', () => {
    render(
      <LoanGuarantorSection
        loanId={LOAN_ID}
        guarantors={[guarantor()]}
        candidates={[]}
        registered={[]}
        searchTerm=""
        terms={TERMS}
        editable={false}
        awaitingDecision
        canUpdateGuarantor
        canLink
        canCreate
        requiredCount={1}
      />,
    );

    expect(screen.queryByRole('button', { name: /Complete .*’s record/ })).toBeNull();
    expect(screen.queryByText('The guarantor record has been updated.')).toBeNull();
  });

  /*
    A guarantor who is a borrower in their own right.

    Their details live on their client record, so the card offers a link there
    rather than a form — and `20261221000200` made that matter: 37 of the 49
    clients carried in from the paper register hold no date of birth, and an
    approval is now refused for every one of them that stands behind a loan.
    The remedy has to point somewhere, and this is the assertion that it does.

    It is also the branch the A1 fix rearranged. The card used to test
    `onTheirRecord.length > 0` once, around both cases; it now tests it inside
    the client case only, because the external case is mounted unconditionally
    for the sake of its confirmation. A client guarantor with nothing missing
    must still get nothing, and this is what says so.
  */
  it('sends an existing client to their own record, and only while something is missing', () => {
    const asClient = {
      subjectKind: 'client' as const,
      guarantorId: null,
      guarantorClientId: '7f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f',
      clientNumber: 'CL26007',
    };

    const { rerender } = render(
      <LoanGuarantorSection
        loanId={LOAN_ID}
        guarantors={[guarantor({ ...asClient, dateOfBirth: null })]}
        candidates={[]}
        registered={[]}
        searchTerm=""
        terms={TERMS}
        editable={false}
        awaitingDecision
        canUpdateGuarantor
        canLink
        canCreate
        requiredCount={1}
      />,
    );

    expect(screen.getByText(/borrower in their own right/i)).toBeTruthy();
    expect(screen.getByRole('link', { name: /Open .*’s record/ })).toBeTruthy();
    // Never a form: writing a client's details through the guarantor register
    // would be a second record of somebody who already has one.
    expect(screen.queryByRole('button', { name: /Complete .*’s record/ })).toBeNull();
    expect(
      screen.getByText('a date of birth, so their age can be confirmed'),
    ).toBeTruthy();

    // Supplied on the client record, the pointer goes away with the reason
    // for it.
    rerender(
      <LoanGuarantorSection
        loanId={LOAN_ID}
        guarantors={[guarantor({ ...asClient, dateOfBirth: '1984-03-22' })]}
        candidates={[]}
        registered={[]}
        searchTerm=""
        terms={TERMS}
        editable={false}
        awaitingDecision
        canUpdateGuarantor
        canLink
        canCreate
        requiredCount={1}
      />,
    );

    expect(screen.queryByText(/borrower in their own right/i)).toBeNull();
    expect(screen.getByText('22 Mar 1984')).toBeTruthy();
  });

  it('offers both routes to adding one', () => {
    render(
      <LoanGuarantorSection
        loanId={LOAN_ID}
        guarantors={[]}
        candidates={[]}
        registered={[]}
        searchTerm=""
        terms={TERMS}
        editable
        awaitingDecision
        canUpdateGuarantor
        canLink
        canCreate
        requiredCount={1}
      />,
    );

    expect(screen.getByText('Search existing clients')).toBeTruthy();
    expect(screen.getByText('Capture a new guarantor')).toBeTruthy();
    expect(
      screen.getByText(/appears in the guarantor register straight away/i),
    ).toBeTruthy();
  });

  it('hides the capture route from somebody who may not register a guarantor', () => {
    render(
      <LoanGuarantorSection
        loanId={LOAN_ID}
        guarantors={[]}
        candidates={[]}
        registered={[]}
        searchTerm=""
        terms={TERMS}
        editable
        awaitingDecision
        canUpdateGuarantor
        canLink
        canCreate={false}
        requiredCount={1}
      />,
    );

    expect(screen.getByText('Search existing clients')).toBeTruthy();
    expect(screen.queryByText('Capture a new guarantor')).toBeNull();
  });

  it('refuses to offer a consent when no undertaking is published', () => {
    // A signature against no terms is evidence of nothing.
    render(
      <LoanGuarantorSection
        loanId={LOAN_ID}
        guarantors={[guarantor()]}
        candidates={[]}
        registered={[]}
        searchTerm=""
        terms={null}
        editable
        awaitingDecision
        canUpdateGuarantor
        canLink
        canCreate
        requiredCount={1}
      />,
    );

    expect(
      screen.getByText(/No guarantor undertaking is currently published/i),
    ).toBeTruthy();
    expect(screen.queryByText('Take the undertaking')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
describe('choosing an existing client as guarantor', () => {
  function renderPicker(candidates: readonly GuarantorCandidate[]) {
    return render(
      <LoanGuarantorSection
        loanId={LOAN_ID}
        guarantors={[]}
        candidates={candidates}
        registered={[]}
        searchTerm="Okello"
        terms={TERMS}
        editable
        awaitingDecision
        canUpdateGuarantor
        canLink
        canCreate
        requiredCount={1}
      />,
    );
  }

  it('opens itself when a search is already in the URL', () => {
    // Searching the register is a GET form, which navigates. A panel whose
    // openness lived only in component state closed itself on the way back
    // with the results in it — found by a browser test searching for a
    // client.
    renderPicker([candidate()]);

    expect(screen.getByLabelText('Search the client register')).toBeTruthy();
    expect(screen.getByText('Okello Joseph')).toBeTruthy();
  });

  it('lists an ineligible candidate with the reason rather than hiding them', () => {
    // "Mysteriously absent" sends a staff member looking for somebody
    // standing in front of them.
    renderPicker([
      candidate({
        eligible: false,
        reasons: ['has_active_loan', 'in_arrears'],
        activeLoanCount: 1,
      }),
    ]);

    expect(screen.getByText('Okello Joseph')).toBeTruthy();
    expect(screen.getByText(/Has an outstanding loan of their own/i)).toBeTruthy();
    expect(screen.getByText(/Behind on their own repayments/i)).toBeTruthy();

    // Listed, and not selectable: the trigger would refuse the write, so the
    // screen does not offer it.
    const radio = screen.getByRole('radio');
    expect(radio.hasAttribute('disabled')).toBe(true);
  });

  it('offers an eligible candidate, and says so', () => {
    renderPicker([candidate()]);

    expect(screen.getByText(/Eligible to guarantee this loan/i)).toBeTruthy();
    expect(screen.getByRole('radio').hasAttribute('disabled')).toBe(false);
  });

  it('shows the client number and phone, which is what staff search by', () => {
    renderPicker([candidate()]);

    expect(screen.getByText(/CL26007/)).toBeTruthy();
    expect(screen.getByText(/\+256700111222/)).toBeTruthy();
  });

  it('closes the picker when there is no search to show', () => {
    render(
      <LoanGuarantorSection
        loanId={LOAN_ID}
        guarantors={[]}
        candidates={[]}
        registered={[]}
        searchTerm=""
        terms={TERMS}
        editable
        awaitingDecision
        canUpdateGuarantor
        canLink
        canCreate
        requiredCount={1}
      />,
    );

    // A candidate list rendered behind a closed panel would be a list a
    // screen reader announces and nobody asked for.
    expect(screen.getByText('Search existing clients')).toBeTruthy();
    expect(screen.queryByLabelText('Search the client register')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
describe("choosing a guarantor from the borrower's own register", () => {
  /*
    The defect this covers.

    A guarantor in this business is a person in `guarantors` associated with a
    borrower through `client_guarantors` — what the client profile shows under
    Guarantors. The application offered a *client* search and a capture form
    and neither reached that association, so the guarantor a staff member was
    looking at on the profile could not be put on the loan. LN260001 reached
    `pending_approval` with none, a guarantor on its borrower's profile, and a
    screen that had said the submission succeeded.
  */
  function registeredGuarantor(
    overrides: Partial<RegisteredGuarantorCandidate> = {},
  ): RegisteredGuarantorCandidate {
    return {
      guarantorId: '4d5e6f7a-8b9c-4d0e-9f1a-2b3c4d5e6f7a',
      linkId: '5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b',
      fullName: 'Tendo Sofia',
      phone: '+256755878900',
      occupation: 'Teacher',
      location: 'Nsumbi',
      district: null,
      relationshipToClient: 'Wife',
      hasIdentification: true,
      guaranteeingCount: 0,
      alreadyAttached: false,
      eligible: true,
      reasons: [],
      ...overrides,
    };
  }

  function renderSection(registered: readonly RegisteredGuarantorCandidate[]) {
    return render(
      <LoanGuarantorSection
        loanId={LOAN_ID}
        guarantors={[]}
        candidates={[]}
        registered={registered}
        searchTerm=""
        terms={TERMS}
        editable
        awaitingDecision
        canUpdateGuarantor
        canLink
        canCreate
        requiredCount={1}
      />,
    );
  }

  it("offers the borrower's register as a route of its own", () => {
    renderSection([registeredGuarantor()]);

    expect(screen.getByText(/From this borrower’s register/i)).toBeTruthy();
  });

  it('says when a registered guarantor is not yet on the loan', () => {
    // The sentence that would have stopped LN260001: the person is there, and
    // she is not on this application.
    renderSection([registeredGuarantor()]);

    expect(
      screen.getByText(
        /Tendo Sofia is registered against this borrower and is not yet on this loan/i,
      ),
    ).toBeTruthy();
  });

  it('does not offer the route at all when the borrower has nobody registered', () => {
    renderSection([]);

    expect(screen.queryByText(/From this borrower’s register/i)).toBeNull();
    expect(screen.getByText('Capture a new guarantor')).toBeTruthy();
  });

  it('lists an ineligible registered guarantor with the reason, not hidden', async () => {
    renderSection([
      registeredGuarantor({
        eligible: false,
        hasIdentification: false,
        reasons: ['no_identification'],
      }),
    ]);

    await userEvent.click(
      screen.getByRole('button', { name: /From this borrower’s register/i }),
    );

    expect(screen.getByText('Tendo Sofia')).toBeTruthy();
    expect(screen.getByText(/No identification on file/i)).toBeTruthy();
    expect(screen.getByRole('radio').hasAttribute('disabled')).toBe(true);
  });

  it('prefills the relationship the register already records', async () => {
    // Prefilling is not deciding: the field stays editable, because the same
    // person is a wife on one loan and a business partner on another.
    renderSection([registeredGuarantor()]);

    await userEvent.click(
      screen.getByRole('button', { name: /From this borrower’s register/i }),
    );
    await userEvent.click(screen.getByRole('radio'));

    const relationship = screen.getByLabelText(/Relationship to the borrower/i);
    expect((relationship as HTMLInputElement).value).toBe('Wife');
  });

  it('cannot be submitted until somebody is chosen', async () => {
    renderSection([registeredGuarantor()]);

    await userEvent.click(
      screen.getByRole('button', { name: /From this borrower’s register/i }),
    );

    const add = screen.getByRole('button', { name: /Add this guarantor/i });
    expect(add.hasAttribute('disabled')).toBe(true);

    await userEvent.click(screen.getByRole('radio'));
    expect(add.hasAttribute('disabled')).toBe(false);
  });
});

describe('the questions a product asks', () => {
  const SALARY_PROFILE: LoanApplicationProfile = {
    loanId: LOAN_ID,
    loanNumber: 'LN260001',
    status: 'pending_approval',
    productCode: 'SL',
    productName: 'Salary Loan',
    applicationProfile: 'salary',
    requiresSupportingDocuments: true,
    detailsPresent: true,
    collateralRequired: false,
    minGuarantors: 1,
    documentCount: 2,
    salary: {
      employerName: 'Mukwano Industries',
      employerContact: '+256700111222',
      jobTitle: 'Machine operator',
      staffNumber: 'MI-4471',
      netMonthlySalary: 850_000,
      salaryPayDay: 28,
      employmentStartedOn: '2022-03-01',
      employmentStatus: 'permanent',
      salaryVerification: 'payslip_seen',
      hasPayslip: true,
      hasEmploymentLetter: false,
    },
    business: null,
  };

  it('reads back the employment once the application is submitted', () => {
    render(<SalaryDetailsSummary profile={SALARY_PROFILE} />);

    expect(screen.getByText('Mukwano Industries')).toBeTruthy();
    expect(screen.getByText('Machine operator')).toBeTruthy();
    expect(screen.getByText('Day 28 of the month')).toBeTruthy();
    expect(screen.getByText('Payslip seen')).toBeTruthy();
    expect(screen.getByText('Payslip')).toBeTruthy();
  });

  it('warns when a salary product has no employment recorded', () => {
    render(<SalaryDetailsSummary profile={{ ...SALARY_PROFILE, salary: null }} />);

    expect(screen.getByText(/approval will be refused until they are/i)).toBeTruthy();
  });

  it('offers the form while the application is a draft', () => {
    render(
      <SalaryDetailsForm
        loanId={LOAN_ID}
        profile={{ ...SALARY_PROFILE, status: 'draft' }}
        editable
      />,
    );

    expect(screen.getByLabelText(/Employer name/)).toBeTruthy();
    expect(screen.getByLabelText(/Salary payment day/)).toBeTruthy();
    expect(screen.getByText('Save employment details')).toBeTruthy();
  });

  it('reads back rather than offering a form once it has left draft', () => {
    render(
      <SalaryDetailsForm loanId={LOAN_ID} profile={SALARY_PROFILE} editable={false} />,
    );

    expect(screen.queryByLabelText(/Employer name/)).toBeNull();
    expect(screen.getByText('Mukwano Industries')).toBeTruthy();
  });

  it('shows what a business turns over and what it spends', () => {
    render(
      <BusinessDetailsSummary
        profile={{
          ...SALARY_PROFILE,
          productName: 'Business Loan',
          applicationProfile: 'business',
          salary: null,
          business: {
            businessName: 'Kalerwe Produce Stall',
            businessType: 'Produce retail',
            businessLocation: 'Kalerwe market',
            businessContact: null,
            tradingSince: '2019-06-01',
            monthlyTurnover: 2_400_000,
            monthlyExpenses: 1_600_000,
            employeeCount: 2,
            premisesOwnership: 'rented',
            tradingLicenceNumber: 'KCCA-99812',
            loanPurpose: 'Buy stock ahead of the school term',
            hasTradingLicence: true,
            hasBankStatement: false,
          },
        }}
      />,
    );

    expect(screen.getByText('Kalerwe Produce Stall')).toBeTruthy();
    expect(screen.getByText('UGX 2,400,000')).toBeTruthy();
    expect(screen.getByText('UGX 1,600,000')).toBeTruthy();
    expect(screen.getByText('Buy stock ahead of the school term')).toBeTruthy();
    expect(screen.getByText('Rented')).toBeTruthy();
  });

  it('shows an em dash for expenses nobody counted, never a zero', () => {
    render(
      <BusinessDetailsSummary
        profile={{
          ...SALARY_PROFILE,
          applicationProfile: 'business',
          salary: null,
          business: {
            businessName: 'Kalerwe Produce Stall',
            businessType: 'Produce retail',
            businessLocation: 'Kalerwe market',
            businessContact: null,
            tradingSince: null,
            monthlyTurnover: 2_400_000,
            monthlyExpenses: null,
            employeeCount: null,
            premisesOwnership: null,
            tradingLicenceNumber: null,
            loanPurpose: 'Buy stock ahead of the school term',
            hasTradingLicence: false,
            hasBankStatement: false,
          },
        }}
      />,
    );

    // A zero would read as "this business has no costs", which is a claim
    // nobody made.
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
describe('the documents filed with an application', () => {
  function document(overrides: Partial<LoanDocument> = {}): LoanDocument {
    return {
      id: '5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b',
      loanId: LOAN_ID,
      loanGuarantorId: null,
      kind: 'payslip',
      storagePath: `loans/${LOAN_ID}/payslip/${'a1'.repeat(16)}.pdf`,
      label: 'September payslip',
      contentType: 'application/pdf',
      byteSize: 48_000,
      createdAt: '2026-10-02T09:00:00Z',
      ...overrides,
    };
  }

  it('names each document by kind and description', () => {
    render(
      <LoanDocumentsPanel
        loanId={LOAN_ID}
        documents={[document()]}
        guarantors={[]}
        applicationProfile="salary"
        editable
        canUpload
        requiresSupportingDocuments
      />,
    );

    expect(screen.getAllByText('Payslip').length).toBeGreaterThan(0);
    expect(screen.getByText(/September payslip/)).toBeTruthy();
  });

  it('exposes no address for a stored file', () => {
    // A permanent URL is a credential: once it exists, anyone it is forwarded
    // to can read the document indefinitely, with no record and no revocation.
    const { container } = render(
      <LoanDocumentsPanel
        loanId={LOAN_ID}
        documents={[document()]}
        guarantors={[]}
        applicationProfile="salary"
        editable
        canUpload
        requiresSupportingDocuments
      />,
    );

    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).not.toContain('a1a1a1');
  });

  it('offers the kinds a salary product actually files', () => {
    render(
      <LoanDocumentsPanel
        loanId={LOAN_ID}
        documents={[]}
        guarantors={[]}
        applicationProfile="salary"
        editable
        canUpload
        requiresSupportingDocuments={false}
      />,
    );

    const select = screen.getByLabelText(/What is it/);
    const labels = within(select)
      .getAllByRole('option')
      .map((option) => option.textContent);

    expect(labels).toContain('Payslip');
    expect(labels).toContain('Employment letter');
    expect(labels).not.toContain('Trading licence');
  });

  it('offers the kinds a business product actually files', () => {
    render(
      <LoanDocumentsPanel
        loanId={LOAN_ID}
        documents={[]}
        guarantors={[]}
        applicationProfile="business"
        editable
        canUpload
        requiresSupportingDocuments={false}
      />,
    );

    const labels = within(screen.getByLabelText(/What is it/))
      .getAllByRole('option')
      .map((option) => option.textContent);

    expect(labels).toContain('Trading licence');
    expect(labels).toContain('Bank statement');
    expect(labels).not.toContain('Payslip');
  });

  it('offers the guarantor kinds only when there is a guarantor to file them against', () => {
    render(
      <LoanDocumentsPanel
        loanId={LOAN_ID}
        documents={[]}
        guarantors={[guarantor()]}
        applicationProfile="quick"
        editable
        canUpload
        requiresSupportingDocuments={false}
      />,
    );

    const labels = within(screen.getByLabelText(/What is it/))
      .getAllByRole('option')
      .map((option) => option.textContent);

    expect(labels).toContain('Guarantor signature');
    expect(labels).toContain('Guarantor identification');
  });

  it('offers no upload once the application has left draft', () => {
    render(
      <LoanDocumentsPanel
        loanId={LOAN_ID}
        documents={[document()]}
        guarantors={[]}
        applicationProfile="salary"
        editable={false}
        canUpload
        requiresSupportingDocuments={false}
      />,
    );

    expect(screen.queryByText('File a document')).toBeNull();
    expect(screen.queryByText('Remove')).toBeNull();
  });

  it('offers no upload to somebody without the capability', () => {
    render(
      <LoanDocumentsPanel
        loanId={LOAN_ID}
        documents={[]}
        guarantors={[]}
        applicationProfile="salary"
        editable
        canUpload={false}
        requiresSupportingDocuments={false}
      />,
    );

    expect(screen.queryByText('File a document')).toBeNull();
  });

  it('says a required document is missing, and what it stops', () => {
    render(
      <LoanDocumentsPanel
        loanId={LOAN_ID}
        documents={[]}
        guarantors={[]}
        applicationProfile="business"
        editable
        canUpload
        requiresSupportingDocuments
      />,
    );

    // "Expects" was the old word and it understated the rule: as of migration
    // 20261221000100 the submission is refused outright, so the panel names
    // the act that is blocked and the document that unblocks it.
    expect(
      screen.getByText(/requires a supporting document and none is filed/i),
    ).toBeTruthy();
    expect(screen.getByText(/Submission is refused without it/)).toBeTruthy();
    expect(screen.getByText(/National ID/i)).toBeTruthy();
  });

  it('does not count a guarantor’s own paperwork as the application’s evidence', () => {
    // The defect this closes. The panel tested `documents.length`, so a loan
    // carrying nothing but a guarantor's photograph showed no warning — and
    // was then refused at submission and at approval by a database rule that
    // counts only documents belonging to the application. One rule, one
    // screen.
    render(
      <LoanDocumentsPanel
        loanId={LOAN_ID}
        documents={[
          document({
            kind: 'guarantor_photograph',
            loanGuarantorId: '8f2d6c1e-5b3a-4d7e-9c2f-1a4b6d8e0c35',
            label: 'Guarantor photograph',
          }),
        ]}
        guarantors={[]}
        applicationProfile="business"
        editable
        canUpload
        requiresSupportingDocuments
      />,
    );

    expect(
      screen.getByText(/requires a supporting document and none is filed/i),
    ).toBeTruthy();
    expect(screen.getByText(/belong to a guarantor/i)).toBeTruthy();
  });

  it('says nothing where the product asks for no document', () => {
    // Optional stays optional. A product that does not ask for evidence must
    // not grow a warning, on an empty application or any other.
    render(
      <LoanDocumentsPanel
        loanId={LOAN_ID}
        documents={[]}
        guarantors={[]}
        applicationProfile="individual"
        editable
        canUpload
        requiresSupportingDocuments={false}
      />,
    );

    expect(screen.queryByText(/requires a supporting document/i)).toBeNull();
    expect(screen.queryByText(/cannot be submitted or approved/i)).toBeNull();
  });

  it('offers no upload control once the application has left draft', () => {
    // `loan_documents_guard` refuses an insert, an update and a delete on any
    // application past draft: its documents are what the approver is being
    // asked to decide on, the same discipline that freezes its guarantors and
    // its terms. The screen offers exactly what the database permits.
    const { container } = render(
      <LoanDocumentsPanel
        loanId={LOAN_ID}
        documents={[]}
        guarantors={[]}
        applicationProfile="salary"
        editable={false}
        canUpload
        requiresSupportingDocuments
      />,
    );

    expect(container.querySelector('input[type="file"]')).toBeNull();
    // And it says what to do instead, rather than showing a rule with no way
    // out. This is the application that would otherwise be stuck: submitted,
    // approval refused for want of a document, no control to attach one.
    expect(screen.getByText(/[Rr]eturn it to draft/)).toBeTruthy();
    expect(screen.getByText(/nothing entered on it is lost/)).toBeTruthy();
  });

  it('tells a drafter to attach one before submitting', () => {
    render(
      <LoanDocumentsPanel
        loanId={LOAN_ID}
        documents={[]}
        guarantors={[]}
        applicationProfile="salary"
        editable
        canUpload
        requiresSupportingDocuments
      />,
    );

    expect(screen.getByText(/Attach one before submitting/)).toBeTruthy();
    expect(screen.getByText(/Submission is refused without it/)).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
describe('capturing a guarantor who may already be on record', () => {
  /*
    The defect this covers.

    The capture form is the second route into `public.guarantors`, and until
    ADR-076 it asked nothing: a counter that had already registered somebody
    at the guarantor screen could capture them again from a loan application
    half an hour later, which is how two "Mugabi Topher" rows reached
    production on 17 December. The question now asked at registration has to
    be asked here too, and the answer has to name the records it found —
    a warning that says "there may be a duplicate" and shows nothing leaves
    the officer no way to check.
  */
  function renderCapture() {
    return render(
      <LoanGuarantorSection
        loanId={LOAN_ID}
        guarantors={[]}
        candidates={[]}
        registered={[]}
        searchTerm=""
        terms={TERMS}
        editable
        awaitingDecision
        canUpdateGuarantor
        canLink
        canCreate
        requiredCount={1}
      />,
    );
  }

  async function openCapture(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByText('Capture a new guarantor'));
  }

  it('names the records it found and asks before capturing another', async () => {
    const user = userEvent.setup();
    vi.mocked(attachExternalGuarantorAction).mockResolvedValue({
      ok: false,
      message:
        'One guarantor already on record may be this person. Check it before capturing them again — if it is the same person, attach them from the register above instead.',
      possibleDuplicates: [
        {
          guarantorId: '7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c0d',
          fullName: 'Mugabi Topher',
          phone: '+256741001793',
          matchReason: 'name',
        },
      ],
    });

    renderCapture();
    await openCapture(user);
    await user.click(screen.getByRole('button', { name: 'Add this guarantor' }));

    expect(
      await screen.findByText('One guarantor already on record may be this person'),
    ).toBeTruthy();
    expect(screen.getByText('Mugabi Topher')).toBeTruthy();
    expect(screen.getByText('(+256741001793)')).toBeTruthy();
    expect(screen.getByText('Has a very similar name.')).toBeTruthy();

    // The question is a question. Nothing is walled off, so the officer can
    // say this is a different person and go on.
    const tick = screen.getByLabelText(/different person/i);
    expect(tick).toBeTruthy();
    await user.click(tick);
    expect((tick as HTMLInputElement).checked).toBe(true);
  });

  it('does not repeat the sentence above its own evidence', async () => {
    const user = userEvent.setup();
    vi.mocked(attachExternalGuarantorAction).mockResolvedValue({
      ok: false,
      message: '2 guarantors already on record may be this person.',
      possibleDuplicates: [
        {
          guarantorId: '8b9c0d1e-2f3a-4b4c-9d5e-6f7a8b9c0d1e',
          fullName: 'Mugabi Topher',
          phone: '+256741001793',
          matchReason: 'phone',
        },
        {
          guarantorId: '9c0d1e2f-3a4b-4c5d-8e6f-7a8b9c0d1e2f',
          fullName: 'Mugabi Topher',
          phone: '+256750356187',
          matchReason: 'nin',
        },
      ],
    });

    renderCapture();
    await openCapture(user);
    await user.click(screen.getByRole('button', { name: 'Add this guarantor' }));

    expect(
      await screen.findByText('2 guarantors already on record may be this person'),
    ).toBeTruthy();
    expect(screen.getByText('Holds the same telephone number.')).toBeTruthy();
    expect(
      screen.getByText('Holds the same National Identification Number.'),
    ).toBeTruthy();
    // The message itself is suppressed while the records are on screen.
    expect(
      screen.queryByText('2 guarantors already on record may be this person.'),
    ).toBeNull();
  });

  it('shows an ordinary refusal when there is no duplicate to show', async () => {
    const user = userEvent.setup();
    vi.mocked(attachExternalGuarantorAction).mockResolvedValue({
      ok: false,
      message: 'A date of birth is required.',
    });

    renderCapture();
    await openCapture(user);
    await user.click(screen.getByRole('button', { name: 'Add this guarantor' }));

    expect(await screen.findByText('A date of birth is required.')).toBeTruthy();
    expect(screen.queryByLabelText(/different person/i)).toBeNull();
  });
});

/**
 * What submitting the one-page application actually does.
 *
 * Every write is mocked, which is the point: these assertions are about the
 * *composition* — that the existing actions are the ones called, in an order
 * that cannot leave a loan submitted with its guarantors missing, and that
 * nothing reaches approval or disbursement that should not.
 *
 * Ported from the redesign's own suite and extended where the decisions
 * differ: a refused approval here leaves the application submitted and says
 * so, rather than reporting the whole submission as a failure.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  require: vi.fn(),
  create: vi.fn(),
  submit: vi.fn(),
  approve: vi.fn(),
  attachClient: vi.fn(),
  attachExternal: vi.fn(),
  attachRegistered: vi.fn(),
  consent: vi.fn(),
  salary: vi.fn(),
  business: vi.fn(),
  document: vi.fn(),
  collateral: vi.fn(),
  product: vi.fn(),
  link: vi.fn(),
  status: vi.fn(),
  settings: vi.fn(),
  guarantorCount: vi.fn(),
}));

vi.mock('@/lib/auth/context', () => ({ requirePermission: mocks.require }));

vi.mock('@/lib/loans/actions', () => ({
  createLoanAction: mocks.create,
  submitLoanAction: mocks.submit,
  approveLoanAction: mocks.approve,
}));

vi.mock('@/lib/loans/application-actions', () => ({
  attachClientGuarantorAction: mocks.attachClient,
  attachExternalGuarantorAction: mocks.attachExternal,
  attachRegisteredGuarantorAction: mocks.attachRegistered,
  recordGuarantorConsentAction: mocks.consent,
  saveSalaryDetailsAction: mocks.salary,
  saveBusinessDetailsAction: mocks.business,
  uploadLoanDocumentAction: mocks.document,
}));

vi.mock('@/lib/recovery/actions', () => ({ recordCollateralAction: mocks.collateral }));

/*
  The database, as a shape rather than a server.

  `loan_guarantors` is read two ways and they are not interchangeable: once
  with `maybeSingle` to find the row an attachment produced, and once as a
  `head` count to assert the guarantors are actually on the loan. The count is
  awaited directly, so the query object has to be a thenable — which is what
  the real builder is, and getting that wrong here would make the check this
  file is partly about silently untested.
*/
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: () =>
    Promise.resolve({
      from: (table: string) => {
        let counting = false;

        const query = {
          select: (_columns?: string, options?: { readonly count?: string }) => {
            if (options?.count !== undefined) counting = true;
            return query;
          },
          eq: () => query,
          maybeSingle:
            table === 'loan_product_catalogue'
              ? mocks.product
              : // The loan's own row, read back so a reported status is the one
                // the database holds rather than the one the actions attempted.
                table === 'loans'
                ? mocks.status
                : table === 'business_settings'
                  ? mocks.settings
                  : mocks.link,
          then: (
            resolve: (value: unknown) => unknown,
            reject?: (reason: unknown) => unknown,
          ): Promise<unknown> => {
            const answer: Promise<unknown> =
              counting && table === 'loan_guarantors'
                ? (mocks.guarantorCount() as Promise<unknown>)
                : Promise.resolve({ data: null, error: null });

            return answer.then(resolve, reject);
          },
        };

        return query;
      },
    }),
}));

const { submitLoanApplicationAction } =
  await import('@/lib/loans/application-submission');

const clientId = 'aaaaaaaa-0000-4000-8000-000000000001';
const productId = 'cccccccc-0000-4000-8000-000000000001';
const loanId = 'bbbbbbbb-0000-4000-8000-000000000001';
const guarantorClientId = 'dddddddd-0000-4000-8000-000000000001';

function application(): FormData {
  const form = new FormData();

  for (const [key, value] of Object.entries({
    clientId,
    loanProductId: productId,
    principalAmount: '200000',
    loanTermMonths: '1',
    repaymentFrequency: 'daily',
    proposedInterestRateBps: '',
    proposedDisbursementDate: '2026-12-10',
    notes: '',
  })) {
    form.set(key, value);
  }

  return form;
}

function withGuarantor(form: FormData, relationship = 'Brother'): FormData {
  form.set('guarantor.0.kind', 'client');
  form.set('guarantor.0.guarantorClientId', guarantorClientId);
  form.set('guarantor.0.relationshipToClient', relationship);
  return form;
}

function withCollateral(form: FormData, value = '300000'): FormData {
  form.set('security.0.itemName', 'Motorcycle');
  form.set('security.0.description', 'Bajaj Boxer, red');
  form.set('security.0.estimatedValue', value);
  form.set('security.0.receivedOn', '2026-12-01');
  form.set('security.0.witnessName', 'Okello Peter');
  form.set('security.0.itemType', 'motorcycle');
  return form;
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.require.mockResolvedValue({ roles: ['manager'], profileId: 'profile' });
  mocks.create.mockResolvedValue({ ok: true, loanId });
  mocks.submit.mockResolvedValue({ ok: true });
  mocks.approve.mockResolvedValue({ ok: true });
  mocks.attachClient.mockResolvedValue({ ok: true });
  mocks.attachExternal.mockResolvedValue({ ok: true });
  mocks.attachRegistered.mockResolvedValue({ ok: true });
  mocks.consent.mockResolvedValue({ ok: true });
  mocks.collateral.mockResolvedValue({ ok: true });
  mocks.salary.mockResolvedValue({ ok: true });
  mocks.business.mockResolvedValue({ ok: true });
  mocks.document.mockResolvedValue({ ok: true });
  mocks.product.mockResolvedValue({
    data: {
      application_profile: 'quick',
      requires_supporting_documents: false,
      min_guarantors: 0,
    },
    error: null,
  });
  mocks.link.mockResolvedValue({ data: { id: 'link' }, error: null });
  // The business's own guarantor floor. Zero by default, so the existing
  // assertions about products that ask for none are about those products.
  mocks.settings.mockResolvedValue({
    data: { min_guarantors_required: 0 },
    error: null,
  });
  // The guarantors are on the loan: one row per block composed, which is what
  // the submission asserts before it reports anything as submitted.
  mocks.guarantorCount.mockImplementation(() =>
    Promise.resolve({ count: 1, error: null }),
  );
  // The ordinary outcome: the actions did what they reported. Submission
  // stops at `pending_approval` for every role — approving is a separate
  // decision, taken on the loan.
  mocks.status.mockResolvedValue({ data: { status: 'pending_approval' }, error: null });
});

describe('the whole application, submitted once', () => {
  it('creates and submits, and leaves the decision to be taken', async () => {
    const result = await submitLoanApplicationAction(undefined, application());

    expect(result).toMatchObject({ ok: true, loanId, status: 'pending_approval' });
    expect(mocks.create).toHaveBeenCalledOnce();
    expect(mocks.submit).toHaveBeenCalledOnce();
  });

  /*
    The control this screen used to spend for convenience.

    A Manager's submission approved the loan in the same action, so the
    business could not afterwards tell a weighed decision from a keystroke.
    Submitting and approving are two acts now, and this holds the Manager —
    the role that had the shortcut — to the same path as everybody else.
  */
  it('does not approve what a Manager has just submitted', async () => {
    const result = await submitLoanApplicationAction(undefined, application());

    expect(result).toMatchObject({ ok: true, status: 'pending_approval' });
    expect(mocks.approve).not.toHaveBeenCalled();
  });

  it('does not approve what an Owner has just submitted either', async () => {
    mocks.require.mockResolvedValue({ roles: ['owner_admin'] });

    const result = await submitLoanApplicationAction(undefined, application());

    expect(result).toMatchObject({ ok: true, status: 'pending_approval' });
    expect(mocks.approve).not.toHaveBeenCalled();
  });

  it('leaves a Secretary/Treasurer’s application awaiting approval', async () => {
    mocks.require.mockResolvedValue({ roles: ['secretary_treasurer'] });
    mocks.status.mockResolvedValue({ data: { status: 'pending_approval' }, error: null });

    const result = await submitLoanApplicationAction(undefined, application());

    expect(result).toMatchObject({ ok: true, status: 'pending_approval' });
    expect(mocks.approve).not.toHaveBeenCalled();
  });

  it('reads the role from the session, not from the form', async () => {
    mocks.require.mockResolvedValue({ roles: ['secretary_treasurer'] });
    mocks.status.mockResolvedValue({ data: { status: 'pending_approval' }, error: null });

    const form = application();
    form.set('role', 'owner_admin');
    form.set('roles', 'owner_admin');

    expect(await submitLoanApplicationAction(undefined, form)).toMatchObject({
      status: 'pending_approval',
    });
    expect(mocks.approve).not.toHaveBeenCalled();
  });

  /*
    The three defects that used to leave a submitted application in Draft, each
    as an assertion. All three come from the same mistake: believing what the
    submission attempted rather than reading what the database holds.
  */
  it('reports a refused submission as a draft, in words, and does not approve', async () => {
    mocks.submit.mockResolvedValue({
      ok: false,
      message: 'This application could not be submitted: it was not found as a draft.',
    });
    mocks.status.mockResolvedValue({ data: { status: 'draft' }, error: null });

    const result = await submitLoanApplicationAction(undefined, application());

    expect(result.ok).toBe(false);
    expect(result.status).toBe('draft');
    expect(result.loanId).toBe(loanId);
    expect(result.message).toContain('NOT submitted');
    // The exact reason, passed through rather than summarised away.
    expect(result.message).toContain('not found as a draft');
    expect(mocks.approve).not.toHaveBeenCalled();
  });

  it('refuses to call an application submitted when the loan is still a draft', async () => {
    mocks.require.mockResolvedValue({ roles: ['secretary_treasurer'] });
    // The silent no-op: `submitLoanAction` reported success and the row did
    // not move. Reported as the failure it is, never as a submission.
    mocks.status.mockResolvedValue({ data: { status: 'draft' }, error: null });

    const result = await submitLoanApplicationAction(undefined, application());

    expect(result.ok).toBe(false);
    expect(result.message).toContain('not awaiting approval');
  });

  it('leaves an application awaiting approval when approval did not take', async () => {
    // The approval action reported success and the loan is still awaiting a
    // decision. The borrower's application is safe, and the message says where
    // it is rather than claiming a disbursement queue it never reached.
    mocks.status.mockResolvedValue({ data: { status: 'pending_approval' }, error: null });

    const result = await submitLoanApplicationAction(undefined, application());

    expect(result).toMatchObject({ ok: true, status: 'pending_approval' });
    expect(result.message).toContain('awaiting approval');
  });

  it('writes nothing at all when the actor is refused', async () => {
    mocks.require.mockRejectedValue(new Error('You may not create loans.'));

    expect((await submitLoanApplicationAction(undefined, application())).ok).toBe(false);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('saves the guarantors and the security before submitting', async () => {
    const form = withCollateral(withGuarantor(application()));

    expect((await submitLoanApplicationAction(undefined, form)).ok).toBe(true);

    const attached = mocks.attachClient.mock.invocationCallOrder[0] ?? 0;
    const pledged = mocks.collateral.mock.invocationCallOrder[0] ?? 0;
    const submitted = mocks.submit.mock.invocationCallOrder[0] ?? 0;

    expect(attached).toBeLessThan(submitted);
    expect(pledged).toBeLessThan(submitted);
  });

  it('records an undertaking against the guarantor it was signed by', async () => {
    const form = withGuarantor(application());
    form.set('guarantor.0.accepted', 'on');
    form.set('guarantor.0.signatureName', 'Okello James');
    form.set('guarantor.0.witnessName', 'Nakato Grace');

    expect((await submitLoanApplicationAction(undefined, form)).ok).toBe(true);
    expect(mocks.consent).toHaveBeenCalledOnce();

    const consented = mocks.consent.mock.calls[0]?.[1] as FormData;
    expect(consented.get('loanGuarantorId')).toBe('link');
    expect(consented.get('loanId')).toBe(loanId);
  });
});

describe('what it refuses before issuing a loan number', () => {
  it('an incomplete guarantor', async () => {
    const form = withGuarantor(application(), '');

    const result = await submitLoanApplicationAction(undefined, form);

    expect(result.ok).toBe(false);
    expect(result.message).toContain('guarantor 1');
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('an undertaking with no witness', async () => {
    const form = withGuarantor(application());
    form.set('guarantor.0.accepted', 'on');
    form.set('guarantor.0.signatureName', 'Okello James');

    expect((await submitLoanApplicationAction(undefined, form)).ok).toBe(false);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('a pledged item with no value anybody could read', async () => {
    const form = withCollateral(application(), 'about three hundred');

    const result = await submitLoanApplicationAction(undefined, form);

    expect(result.ok).toBe(false);
    expect(result.message).toContain('collateral item 1');
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('a product that is no longer sold', async () => {
    mocks.product.mockResolvedValue({ data: null, error: null });

    expect((await submitLoanApplicationAction(undefined, application())).ok).toBe(false);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('a missing document the product requires', async () => {
    mocks.product.mockResolvedValue({
      data: {
        application_profile: 'quick',
        requires_supporting_documents: true,
        min_guarantors: 0,
      },
      error: null,
    });

    const result = await submitLoanApplicationAction(undefined, application());

    expect(result.ok).toBe(false);
    expect(result.message).toContain('supporting document');
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('salary details the product asks for and the form did not carry', async () => {
    mocks.product.mockResolvedValue({
      data: {
        application_profile: 'salary',
        requires_supporting_documents: false,
        min_guarantors: 0,
      },
      error: null,
    });

    expect((await submitLoanApplicationAction(undefined, application())).ok).toBe(false);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.salary).not.toHaveBeenCalled();
  });

  it('an empty extra block, which is somebody who changed their mind', async () => {
    const form = application();
    form.set('guarantor.0.kind', 'client');
    form.set('guarantor.0.guarantorClientId', '');
    form.set('guarantor.0.relationshipToClient', '');

    expect((await submitLoanApplicationAction(undefined, form)).ok).toBe(true);
    expect(mocks.attachClient).not.toHaveBeenCalled();
  });
});

describe("the borrower's own registered guarantors", () => {
  /*
    The defect, as assertions.

    A guarantor in this business is a person in `guarantors` associated with a
    borrower through `client_guarantors` — what the client profile shows. The
    application could only name another *client* or capture somebody new, so
    the guarantor on the profile could not be chosen; the picker was left
    empty, and this function silently dropped the block and reported the
    submission as a success. LN260001 is that loan: `pending_approval`, no
    guarantor, a guarantor on its borrower's profile, and no way to add one
    because the application had left draft.
  */
  const registeredGuarantorId = 'eeeeeeee-0000-4000-8000-000000000001';

  function withRegisteredGuarantor(form: FormData): FormData {
    form.set('guarantor.0.kind', 'registered');
    form.set('guarantor.0.guarantorId', registeredGuarantorId);
    form.set('guarantor.0.relationshipToClient', 'Wife');
    return form;
  }

  it('attaches one by reference, through the register action', async () => {
    const result = await submitLoanApplicationAction(
      undefined,
      withRegisteredGuarantor(application()),
    );

    expect(result.ok).toBe(true);
    expect(mocks.attachRegistered).toHaveBeenCalledOnce();
    expect(mocks.attachClient).not.toHaveBeenCalled();
    expect(mocks.attachExternal).not.toHaveBeenCalled();

    const attached = mocks.attachRegistered.mock.calls[0]?.[1] as FormData;
    expect(attached.get('guarantorId')).toBe(registeredGuarantorId);
    expect(attached.get('loanId')).toBe(loanId);
  });

  it('records the undertaking against the registered guarantor it names', async () => {
    const form = withRegisteredGuarantor(application());
    form.set('guarantor.0.accepted', 'on');
    form.set('guarantor.0.signatureName', 'Tendo Sofia');
    form.set('guarantor.0.witnessName', 'Nakato Grace');

    expect((await submitLoanApplicationAction(undefined, form)).ok).toBe(true);
    expect(mocks.consent).toHaveBeenCalledOnce();
    expect((mocks.consent.mock.calls[0]?.[1] as FormData).get('loanGuarantorId')).toBe(
      'link',
    );
  });

  it('refuses a register block with nobody chosen, rather than dropping it', async () => {
    // The whole defect in one assertion. The staff member answered the
    // relationship and left the picker alone, because the person they wanted
    // was not in it. This used to be submitted as a loan with no guarantor.
    const form = application();
    form.set('guarantor.0.kind', 'registered');
    form.set('guarantor.0.guarantorId', '');
    form.set('guarantor.0.relationshipToClient', 'Wife');

    const result = await submitLoanApplicationAction(undefined, form);

    expect(result.ok).toBe(false);
    expect(result.message).toContain('Guarantor 1 has no person chosen');
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('refuses a client block with nobody chosen but an answer given', async () => {
    const form = application();
    form.set('guarantor.0.kind', 'client');
    form.set('guarantor.0.guarantorClientId', '');
    form.set('guarantor.0.relationshipToClient', 'Brother');

    const result = await submitLoanApplicationAction(undefined, form);

    expect(result.ok).toBe(false);
    expect(result.message).toContain('no person chosen');
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('refuses a block whose undertaking was ticked but whose person was not', async () => {
    const form = application();
    form.set('guarantor.0.kind', 'external');
    form.set('guarantor.0.accepted', 'on');
    form.set('guarantor.0.signatureName', 'Tendo Sofia');

    const result = await submitLoanApplicationAction(undefined, form);

    expect(result.ok).toBe(false);
    expect(result.message).toContain('no person chosen');
    expect(mocks.create).not.toHaveBeenCalled();
  });
});

describe('a submission the guarantor rules would refuse', () => {
  it('is refused before a loan number is issued when the business asks for one', async () => {
    // The business floor is a guarantor, the application has none, and an
    // application that leaves draft cannot have one added: the guard refuses
    // the write. So this is refused here rather than becoming a loan that can
    // neither be approved nor corrected.
    mocks.settings.mockResolvedValue({
      data: { min_guarantors_required: 1 },
      error: null,
    });

    const result = await submitLoanApplicationAction(undefined, application());

    expect(result.ok).toBe(false);
    expect(result.message).toContain('needs a guarantor');
    expect(result.message).toContain('nothing has been saved');
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('counts the product’s own minimum, where it asks for more', async () => {
    mocks.product.mockResolvedValue({
      data: {
        application_profile: 'quick',
        requires_supporting_documents: false,
        min_guarantors: 2,
      },
      error: null,
    });

    const result = await submitLoanApplicationAction(
      undefined,
      withGuarantor(application()),
    );

    expect(result.ok).toBe(false);
    expect(result.message).toContain('needs 2 guarantors');
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('lets a draft be saved short of them, which is what a draft is for', async () => {
    mocks.settings.mockResolvedValue({
      data: { min_guarantors_required: 1 },
      error: null,
    });

    const form = application();
    form.set('intent', 'draft');

    expect((await submitLoanApplicationAction(undefined, form)).ok).toBe(true);
  });

  it('never reports a submission whose guarantors are not on the loan', async () => {
    // The silent no-op, for a guarantor. Every attachment reported `ok` and
    // the rows are not there, so this is reported as a draft that was not
    // submitted — never as a success.
    mocks.guarantorCount.mockImplementation(() =>
      Promise.resolve({ count: 0, error: null }),
    );

    const result = await submitLoanApplicationAction(
      undefined,
      withGuarantor(application()),
    );

    expect(result.ok).toBe(false);
    expect(result.status).toBe('draft');
    expect(result.loanId).toBe(loanId);
    expect(result.message).toContain('NOT submitted');
    expect(result.message).toContain('0 of 1 guarantors were recorded');
    expect(mocks.submit).not.toHaveBeenCalled();
    expect(mocks.approve).not.toHaveBeenCalled();
  });

  it('refuses to report one when the guarantors cannot be counted at all', async () => {
    mocks.guarantorCount.mockImplementation(() =>
      Promise.resolve({ count: null, error: { code: '42501' } }),
    );

    const result = await submitLoanApplicationAction(
      undefined,
      withGuarantor(application()),
    );

    expect(result.ok).toBe(false);
    expect(result.message).toContain('could not be confirmed');
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it('checks the same count on a draft, so a draft is never overstated', async () => {
    mocks.guarantorCount.mockImplementation(() =>
      Promise.resolve({ count: 0, error: null }),
    );

    const form = withGuarantor(application());
    form.set('intent', 'draft');

    const result = await submitLoanApplicationAction(undefined, form);

    expect(result.ok).toBe(false);
    expect(result.message).toContain('guarantors were recorded');
  });
});

describe('saving a draft instead of submitting', () => {
  function draft(): FormData {
    const form = application();
    form.set('intent', 'draft');
    return form;
  }

  it('writes the loan and stops before the submission', async () => {
    const result = await submitLoanApplicationAction(undefined, draft());

    expect(result).toMatchObject({ ok: true, loanId, status: 'draft' });
    expect(mocks.create).toHaveBeenCalledOnce();
    expect(mocks.submit).not.toHaveBeenCalled();
    expect(mocks.approve).not.toHaveBeenCalled();
  });

  it('saves the guarantors and the security that were answered', async () => {
    const result = await submitLoanApplicationAction(
      undefined,
      withCollateral(withGuarantor(draft())),
    );

    expect(result.ok).toBe(true);
    expect(mocks.attachClient).toHaveBeenCalledOnce();
    expect(mocks.collateral).toHaveBeenCalledOnce();
  });

  it('defers the document the product requires', async () => {
    mocks.product.mockResolvedValue({
      data: {
        application_profile: 'quick',
        requires_supporting_documents: true,
        min_guarantors: 0,
      },
      error: null,
    });

    expect((await submitLoanApplicationAction(undefined, draft())).ok).toBe(true);
  });

  it("defers the product's own questions, and saves them once answered", async () => {
    mocks.product.mockResolvedValue({
      data: {
        application_profile: 'salary',
        requires_supporting_documents: false,
        min_guarantors: 0,
      },
      error: null,
    });

    // Unanswered: a draft is saved and the employment questions wait for the
    // application page, which is where they have always been asked.
    expect((await submitLoanApplicationAction(undefined, draft())).ok).toBe(true);
    expect(mocks.salary).not.toHaveBeenCalled();

    // Answered: validated and saved, on a draft as on a submission.
    const answered = draft();
    answered.set('employerName', 'Kyanja Trading');
    answered.set('jobTitle', 'Shop manager');
    answered.set('netMonthlySalary', '900000');
    answered.set('salaryPayDay', '28');

    expect((await submitLoanApplicationAction(undefined, answered)).ok).toBe(true);
    expect(mocks.salary).toHaveBeenCalledOnce();
  });

  it('still refuses an incomplete guarantor', async () => {
    const result = await submitLoanApplicationAction(
      undefined,
      withGuarantor(draft(), ''),
    );

    expect(result.ok).toBe(false);
    expect(mocks.create).not.toHaveBeenCalled();
  });
});

describe('what happens when a write fails half-way', () => {
  it('does not submit a loan whose security was refused', async () => {
    mocks.collateral.mockResolvedValue({ ok: false, message: 'Security refused.' });

    const result = await submitLoanApplicationAction(
      undefined,
      withCollateral(application()),
    );

    expect(result).toMatchObject({ ok: false, loanId });
    expect(result.message).toContain('Security refused.');
    expect(mocks.submit).not.toHaveBeenCalled();
    expect(mocks.approve).not.toHaveBeenCalled();
  });

  it('hands back the loan number so the work is finished, not repeated', async () => {
    mocks.attachClient.mockResolvedValue({ ok: false, message: 'Not eligible.' });

    const result = await submitLoanApplicationAction(
      undefined,
      withGuarantor(application()),
    );

    expect(result.loanId).toBe(loanId);
    expect(result.message).toContain('saved');
  });

  it('never disburses', async () => {
    const form = withCollateral(withGuarantor(application()));
    form.set('status', 'active');
    form.set('disbursedAt', '2026-12-10');

    expect((await submitLoanApplicationAction(undefined, form)).status).toBe(
      'pending_approval',
    );

    // The only money-releasing action in the system is `disburseLoanAction`,
    // and this module does not import it. Asserted here as well, because the
    // one thing this form must never do is hand out cash.
    const submission = await import('@/lib/loans/application-submission');
    expect(Object.keys(submission)).toEqual(['submitLoanApplicationAction']);
  });
});

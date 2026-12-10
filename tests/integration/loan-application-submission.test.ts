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
  consent: vi.fn(),
  salary: vi.fn(),
  business: vi.fn(),
  document: vi.fn(),
  collateral: vi.fn(),
  product: vi.fn(),
  link: vi.fn(),
  status: vi.fn(),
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
  recordGuarantorConsentAction: mocks.consent,
  saveSalaryDetailsAction: mocks.salary,
  saveBusinessDetailsAction: mocks.business,
  uploadLoanDocumentAction: mocks.document,
}));

vi.mock('@/lib/recovery/actions', () => ({ recordCollateralAction: mocks.collateral }));

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: () =>
    Promise.resolve({
      from: (table: string) => {
        const query = {
          select: () => query,
          eq: () => query,
          maybeSingle:
            table === 'loan_product_catalogue'
              ? mocks.product
              : // The loan's own row, read back so a reported status is the one
                // the database holds rather than the one the actions attempted.
                table === 'loans'
                ? mocks.status
                : mocks.link,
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
  form.set('security.0.itemType', 'motorcycle');
  form.set('security.0.description', 'Bajaj Boxer, red');
  form.set('security.0.estimatedValue', value);
  form.set('security.0.valuedOn', '2026-12-01');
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
  // The ordinary outcome: the actions did what they reported.
  mocks.status.mockResolvedValue({ data: { status: 'approved' }, error: null });
});

describe('the whole application, submitted once', () => {
  it('creates, submits and runs the approval checks for a Manager', async () => {
    const result = await submitLoanApplicationAction(undefined, application());

    expect(result).toMatchObject({ ok: true, loanId, status: 'approved' });
    expect(mocks.create).toHaveBeenCalledOnce();
    expect(mocks.submit).toHaveBeenCalledOnce();
    expect(mocks.approve).toHaveBeenCalledOnce();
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
    const approved = mocks.approve.mock.invocationCallOrder[0] ?? 0;

    expect(attached).toBeLessThan(submitted);
    expect(pledged).toBeLessThan(submitted);
    expect(submitted).toBeLessThan(approved);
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

  it('reports a refused approval as an application awaiting approval', async () => {
    mocks.approve.mockResolvedValue({
      ok: false,
      message: 'A guarantor has not signed.',
    });

    const result = await submitLoanApplicationAction(undefined, application());

    // The submission succeeded; the decision did not. Reporting the whole act
    // as a failure would send a staff member to write the application again.
    expect(result).toMatchObject({ ok: true, loanId, status: 'pending_approval' });
    expect(result.message).toContain('A guarantor has not signed.');
  });

  it('never disburses', async () => {
    const form = withCollateral(withGuarantor(application()));
    form.set('status', 'active');
    form.set('disbursedAt', '2026-12-10');

    expect((await submitLoanApplicationAction(undefined, form)).status).toBe('approved');

    // The only money-releasing action in the system is `disburseLoanAction`,
    // and this module does not import it. Asserted here as well, because the
    // one thing this form must never do is hand out cash.
    const submission = await import('@/lib/loans/application-submission');
    expect(Object.keys(submission)).toEqual(['submitLoanApplicationAction']);
  });
});

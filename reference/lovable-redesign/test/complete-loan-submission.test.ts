import { describe, expect, it, vi, beforeEach } from 'vitest';
const mocks = vi.hoisted(() => ({ require: vi.fn(), create: vi.fn(), submit: vi.fn(), approve: vi.fn(), attach: vi.fn(), collateral: vi.fn(), salary: vi.fn(), business: vi.fn(), consent: vi.fn(), document: vi.fn(), product: vi.fn() }));
vi.mock('@/lib/auth/context', () => ({ requirePermission: mocks.require }));
vi.mock('@/lib/loans/actions', () => ({ createLoanAction: mocks.create, submitLoanAction: mocks.submit, approveLoanAction: mocks.approve }));
vi.mock('@/lib/loans/application-actions', () => ({ attachClientGuarantorAction: mocks.attach, attachExternalGuarantorAction: mocks.attach, recordGuarantorConsentAction: mocks.consent, saveSalaryDetailsAction: mocks.salary, saveBusinessDetailsAction: mocks.business, uploadLoanDocumentAction: mocks.document }));
vi.mock('@/lib/recovery/actions', () => ({ recordCollateralAction: mocks.collateral }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => ({ from: () => { const q = { select: () => q, eq: () => q, maybeSingle: mocks.product }; return q; } }) }));
import { submitCompleteLoan } from '@/cloud/loan-submission';
const clientId = 'aaaaaaaa-0000-4000-8000-000000000001';
const loanId = 'bbbbbbbb-0000-4000-8000-000000000001';
function form() { const data = new FormData(); for (const [key, value] of Object.entries({ clientId, loanProductId: loanId, principalAmount: '200000', loanTermMonths: '1', repaymentFrequency: 'daily', proposedInterestRateBps: '', proposedDisbursementDate: '2026-12-10', notes: '' })) data.set(key, value); return data; }
beforeEach(() => { vi.resetAllMocks(); mocks.require.mockResolvedValue({ roles: ['manager'] }); mocks.create.mockResolvedValue({ ok: true, loanId }); mocks.submit.mockResolvedValue({ ok: true }); mocks.approve.mockResolvedValue({ ok: true }); mocks.attach.mockResolvedValue({ ok: true }); mocks.collateral.mockResolvedValue({ ok: true }); mocks.product.mockResolvedValue({ data: { application_profile: 'quick' }, error: null }); });
describe('complete application action', () => {
  it('submits an application without a supporting document', async () => {
    expect(await submitCompleteLoan(undefined, form())).toMatchObject({ ok: true, loanId, status: 'approved' });
    expect(mocks.document).not.toHaveBeenCalled();
  });
  it.each(['owner_admin', 'manager'])('uses verified %s role, not a submitted role, to await disbursement', async (role) => {
    mocks.require.mockResolvedValue({ roles: [role] });
    const data = form(); data.set('role', 'secretary_treasurer');
    expect(await submitCompleteLoan(undefined, data)).toMatchObject({ ok: true, loanId, status: 'approved' });
    expect(mocks.submit).toHaveBeenCalledOnce(); expect(mocks.approve).toHaveBeenCalledOnce();
  });
  it('does not let a secretary supplied administrator role skip approval', async () => {
    mocks.require.mockResolvedValue({ roles: ['secretary_treasurer'] });
    const data = form(); data.set('role', 'owner_admin');
    expect(await submitCompleteLoan(undefined, data)).toMatchObject({ ok: true, status: 'pending_approval' });
    expect(mocks.approve).not.toHaveBeenCalled();
  });
  it('validates inline guarantors before creating a loan', async () => {
    const data = form(); data.set('guarantor.0.kind', 'client'); data.set('guarantor.0.guarantorClientId', loanId); data.set('guarantor.0.relationshipToClient', '');
    expect((await submitCompleteLoan(undefined, data)).ok).toBe(false); expect(mocks.create).not.toHaveBeenCalled();
  });
  it('validates inline collateral before creating a loan', async () => {
    const data = form(); data.set('security.0.description', 'Motorcycle'); data.set('security.0.estimatedValue', 'bad'); data.set('security.0.itemType', 'motorcycle'); data.set('security.0.valuedOn', '2026-12-10');
    expect((await submitCompleteLoan(undefined, data)).ok).toBe(false); expect(mocks.create).not.toHaveBeenCalled();
  });
  it('saves guarantors and collateral before the submission and approval', async () => {
    const data = form(); data.set('guarantor.0.kind', 'client'); data.set('guarantor.0.guarantorClientId', loanId); data.set('guarantor.0.relationshipToClient', 'Brother'); data.set('security.0.description', 'Motorcycle'); data.set('security.0.estimatedValue', '300000'); data.set('security.0.itemType', 'motorcycle'); data.set('security.0.valuedOn', '2026-12-10');
    expect((await submitCompleteLoan(undefined, data)).ok).toBe(true);
    expect(mocks.attach.mock.invocationCallOrder[0]).toBeLessThan(mocks.submit.mock.invocationCallOrder[0]!);
    expect(mocks.collateral.mock.invocationCallOrder[0]).toBeLessThan(mocks.submit.mock.invocationCallOrder[0]!);
    expect(mocks.submit.mock.invocationCallOrder[0]).toBeLessThan(mocks.approve.mock.invocationCallOrder[0]!);
  });
  it('keeps a partially saved draft and does not submit it after collateral fails', async () => {
    mocks.collateral.mockResolvedValue({ ok: false, message: 'Collateral refused.' });
    const data = form(); data.set('security.0.description', 'Motorcycle'); data.set('security.0.estimatedValue', '300000'); data.set('security.0.itemType', 'motorcycle'); data.set('security.0.valuedOn', '2026-12-10');
    expect(await submitCompleteLoan(undefined, data)).toMatchObject({ ok: false, loanId }); expect(mocks.submit).not.toHaveBeenCalled(); expect(mocks.approve).not.toHaveBeenCalled();
  });
  it('returns the original approval refusal and leaves the loan pending', async () => {
    mocks.approve.mockResolvedValue({ ok: false, message: 'Guarantor consent missing.' });
    expect(await submitCompleteLoan(undefined, form())).toMatchObject({ ok: false, loanId, status: 'pending_approval' });
  });
  it('writes nothing when the caller is refused', async () => {
    mocks.require.mockRejectedValue(new Error('Not authorised.'));
    expect((await submitCompleteLoan(undefined, form())).ok).toBe(false); expect(mocks.create).not.toHaveBeenCalled();
  });
});

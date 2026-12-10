import { describe, it, expect, vi } from 'vitest';
import { shouldApproveOnSubmission, finishLoanSubmission, loanPreview } from '@/cloud/loan-submission-policy';

describe('one-page loan submission rules', () => {
  it.each(['owner_admin', 'manager'] as const)('%s uses original approval after submission', async (role) => {
    const order: string[] = [];
    const result = await finishLoanSubmission([role], async () => { order.push('submit'); return { ok: true }; }, async () => { order.push('approve'); return { ok: true }; });
    expect(order).toEqual(['submit', 'approve']);
    expect(result.status).toBe('approved');
  });
  it('Secretary/Treasurer waits for approval without approving', async () => {
    const approve = vi.fn();
    const result = await finishLoanSubmission(['secretary_treasurer'], async () => ({ ok: true }), approve);
    expect(result.status).toBe('pending_approval');
    expect(approve).not.toHaveBeenCalled();
  });
  it('never advances a failed submission to approval', async () => {
    const approve = vi.fn();
    expect(await finishLoanSubmission(['manager'], async () => ({ ok: false, message: 'Refused' }), approve)).toEqual({ ok: false, message: 'Refused' });
    expect(approve).not.toHaveBeenCalled();
  });
  it('preserves approval refusal instead of pretending to await disbursement', async () => {
    const result = await finishLoanSubmission(['manager'], async () => ({ ok: true }), async () => ({ ok: false, message: 'Guarantor consent missing.' }));
    expect(result.ok).toBe(false);
    expect(result.status).toBe('pending_approval');
    expect(result.message).toContain('Guarantor consent missing.');
  });
  it('does not auto-approve for a client', () => { expect(shouldApproveOnSubmission(['client'])).toBe(false); });
  it('quotes the original reducing-balance calculation', () => {
    const preview = loanPreview('200,000', '2', 1500, '2026-10-10');
    expect(preview?.principal).toBe(200000);
    expect(preview?.totalInterest).toBe(45000);
    expect(preview?.totalExpectedRepayment).toBe(245000);
  });
  it('uses calendar days rather than a fixed 30-day daily-payment divisor', () => {
    const preview = loanPreview('200000', '1', 1500, '2026-02-10');
    expect(preview?.daily?.count).toBe(27);
    expect(preview?.daily?.minimum).toBe(8518);
    expect(preview?.daily?.maximum).toBe(8520);
  });
  it('does not fabricate daily payments without an intended date', () => { expect(loanPreview('200000', '1', 1500, '')?.daily).toBeNull(); });
  it.each(['', '0', '1.5', 'bad'])('does not quote invalid principal %s', (amount) => { expect(loanPreview(amount, '1', 1500, '2026-10-10')).toBeNull(); });
});

import { roundDailyPayment, percentToBps } from '@/cloud/loan-submission-policy';
describe('owner daily rounding and percent rate', () => {
  it('rounds daily payments up to the next 500', () => {
    expect(roundDailyPayment(3833)).toBe(4000);
    expect(roundDailyPayment(3400)).toBe(3500);
    expect(roundDailyPayment(4000)).toBe(4000);
  });
  it('reads a monthly percentage as basis points', () => {
    expect(percentToBps('3.5')).toBe(350);
    expect(percentToBps('10')).toBe(1000);
    expect(Number.isNaN(percentToBps('abc'))).toBe(true);
  });
});

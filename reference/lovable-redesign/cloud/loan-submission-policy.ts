import { can, type RoleKey } from '@/lib/permissions';
import { calculateLoan } from '@/lib/domain/loan';
import { toUgx } from '@/lib/domain/money';
import { toBusinessDate } from '@/lib/domain/datetime';
import { generateRepaymentSchedule } from '@/lib/domain/repayment-schedule';
import type { ActionResult } from '@/lib/auth/actions';

export function shouldApproveOnSubmission(roles: readonly RoleKey[]) {
  return roles.some((role) => role === 'owner_admin' || role === 'manager') && can(roles, 'loans:approve');
}
/** Owner rule: show daily payments rounded up to the next UGX 500 (3,833 → 4,000). */
export function roundDailyPayment(amount: number) {
  return Math.ceil(amount / 500) * 500;
}
/** The rate is entered as a monthly percentage (e.g. 3.5) and stored in basis points (350). */
export function percentToBps(value: string) {
  const text = value.trim().replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return Number.NaN;
  return Math.round(Number(text) * 100);
}
export function loanPreview(principal: string, term: string, rate: number, date: string) {
  const amount = principal.replace(/[\s,]/g, '');
  if (!/^\d+$/.test(amount) || !Number.isSafeInteger(Number(amount))) return null;
  try {
    const calculation = calculateLoan({ principal: toUgx(Number(amount)), termMonths: Number(term), monthlyInterestRateBps: rate });
    let daily: { minimum: number; maximum: number; count: number } | null = null;
    if (date) {
      const schedule = generateRepaymentSchedule({ disbursementDate: toBusinessDate(date), periods: calculation.periods, intervalDays: 1 });
      const amounts = schedule.installments.map((row) => row.expectedAmount);
      daily = { minimum: Math.min(...amounts), maximum: Math.max(...amounts), count: amounts.length };
    }
    return { ...calculation, daily };
  } catch { return null; }
}
export async function finishLoanSubmission(
  roles: readonly RoleKey[],
  submit: () => Promise<ActionResult>,
  approve: () => Promise<ActionResult>,
): Promise<ActionResult & { status?: 'pending_approval' | 'approved' }> {
  const submitted = await submit();
  if (!submitted.ok) return submitted;
  if (!shouldApproveOnSubmission(roles)) return { ok: true, status: 'pending_approval', message: 'Application submitted. It is awaiting approval.' };
  const approved = await approve();
  if (!approved.ok) return { ...approved, status: 'pending_approval', message: `Application saved and submitted, but approval was refused. ${approved.message ?? 'Review the application requirements.'}` };
  return { ok: true, status: 'approved', message: 'Application approved and awaiting disbursement. No money has been released.' };
}

/**
 * Which row actions a register offers. Pure, so the status/stage and
 * permission rules are testable. Every action is a link to the existing page
 * that performs it; none mutates data from the register.
 */
import type { RowAction } from './register-toolkit';

type Perms = ReadonlySet<string>;

export interface ClientRowInput {
  readonly id: string;
  readonly status: string;
  readonly hasPortalLogin: boolean;
}

export function clientLoginAction(c: ClientRowInput, p: Perms): RowAction | null {
  const href = `/clients/${c.id}#online-account-heading`;
  if (c.hasPortalLogin) {
    return p.has('clients:manage_login') ? { label: 'Manage login account', href } : null;
  }
  if (!p.has('clients:create_login') || c.status !== 'active') return null;
  return { label: 'Create login account', href };
}

export function clientActions(c: ClientRowInput, p: Perms): RowAction[] {
  const base = `/clients/${c.id}`;
  const status = `${base}#status-heading`;
  const out: RowAction[] = [];
  const archived = c.status === 'archived';
  if (p.has('clients:update') && !archived)
    out.push({ label: 'Complete client profile', href: `${base}/edit` });
  if (p.has('loans:create') && c.status === 'active')
    out.push({ label: 'Create loan application', href: '/loans/new' });
  if (p.has('loans:view'))
    out.push({ label: 'View loan history', href: `/loans?clientId=${c.id}` });
  if (p.has('payments:view'))
    out.push({ label: 'View repayment history', href: `${base}#client-payments-heading` });
  if (p.has('clients:documents'))
    out.push({ label: 'Manage documents', href: `${base}#documents-heading` });
  if (p.has('clients:status')) {
    if (c.status === 'inactive') out.push({ label: 'Activate client', href: status });
    if (c.status === 'active') out.push({ label: 'Deactivate client', href: status });
    if (c.status === 'active' || c.status === 'inactive')
      out.push({ label: 'Suspend client', href: status, tone: 'danger' });
    if (c.status === 'suspended') out.push({ label: 'Reinstate client', href: status });
  }
  if (p.has('clients:blacklist')) {
    if (c.status === 'blacklisted') out.push({ label: 'Remove from blacklist', href: status });
    else if (!archived) out.push({ label: 'Blacklist client', href: status, tone: 'danger' });
  }
  if (p.has('audit:view'))
    out.push({ label: 'View activity history', href: '/audit?entity=client' });
  return out;
}

export interface LoanRowInput {
  readonly id: string;
  readonly workflowStage: string;
}

export function loanCanEdit(l: LoanRowInput, p: Perms): boolean {
  return l.workflowStage === 'draft' && p.has('loans:update_draft');
}

export function loanActions(l: LoanRowInput, p: Perms): RowAction[] {
  const base = `/loans/${l.id}`;
  const app = `${base}/application`;
  const life = `${base}#lifecycle-heading`;
  const pay = { label: 'Record repayment', href: `/payments/new?loanId=${l.id}` };
  const schedule = { label: 'View repayment schedule', href: `${base}#schedule-heading` };
  const payments = { label: 'View payment history', href: `${base}#payments-heading` };
  const balance = { label: 'View outstanding balance', href: `${base}#balance-heading` };
  const statement = { label: 'Generate loan statement', href: `${base}/statement` };
  const out: RowAction[] = [];
  const canPay = p.has('payments:create');
  const canSeePay = p.has('payments:view');
  switch (l.workflowStage) {
    case 'draft':
      out.push({ label: 'Continue application', href: app });
      if (p.has('loans:update_draft')) out.push({ label: 'Edit application', href: `${base}/edit` });
      if (p.has('loans:submit')) out.push({ label: 'Submit for approval', href: app });
      if (p.has('loans:cancel_draft'))
        out.push({ label: 'Cancel application', href: app, tone: 'danger' });
      break;
    case 'pending_approval':
      out.push({ label: 'View application', href: base });
      out.push({ label: 'Review application', href: app });
      if (p.has('loans:approve')) {
        out.push({ label: 'Approve application', href: life });
        out.push({ label: 'Reject application', href: life, tone: 'danger' });
      }
      break;
    case 'approved':
    case 'awaiting_disbursement':
      out.push({ label: 'View approval details', href: life });
      out.push(schedule);
      if (p.has('loans:disburse')) out.push({ label: 'Disburse loan', href: life });
      break;
    case 'active':
      if (canPay) out.push(pay);
      out.push(schedule);
      if (canSeePay) out.push(payments);
      out.push(balance, statement);
      break;
    case 'grace_period':
      if (canPay) out.push(pay);
      out.push({ label: 'View grace period details', href: `${base}#delinquency-heading` });
      out.push(balance);
      if (canSeePay) out.push({ ...payments, label: 'View repayment history' });
      break;
    case 'arrears':
      if (canPay) out.push(pay);
      out.push({ label: 'View overdue instalments', href: `${base}#schedule-heading` });
      out.push({ label: 'View arrears details', href: `${base}#delinquency-heading` });
      out.push({ label: 'View collection history', href: `${base}#recovery-heading` });
      out.push({ label: 'Record collection follow-up', href: `${base}#recovery-heading` });
      break;
    case 'cleared':
      out.push({ label: 'View loan details', href: base });
      if (canSeePay) out.push({ ...payments, label: 'View repayment history' });
      out.push(statement);
      break;
    default:
      out.push({ label: 'View application', href: app });
      out.push({ label: 'View rejection or cancellation reason', href: life });
      out.push({ label: 'View application history', href: life });
  }
  return out;
}

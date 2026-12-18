/**
 * Which actions a register row offers.
 *
 * Pure functions of the row and the reader's capabilities, so the rules are
 * testable and in one place rather than spread across two registers' markup.
 *
 * Every action is a link to the page that already performs it. None of them
 * mutates anything from the register, which is the whole reason a contextual
 * menu can be added to a screen that moves money: approving a loan still
 * happens on the loan's own page, behind its own guard, its own confirmation
 * and its own maker–checker rule. This decides what to *offer*, and offering
 * is all it does — a reader who reached an action another way would meet
 * exactly the same refusal.
 *
 * The capability tests mirror the destinations' own guards. An action the
 * reader cannot complete is not listed, because a menu of refusals teaches
 * people to ignore the menu.
 */
import { canonicalDestination } from '@/lib/architecture/navigation';
import type { RowAction } from '@/components/ui/register-toolkit';

type Capabilities = ReadonlySet<string>;

// ---------------------------------------------------------------------------
// Clients
// ---------------------------------------------------------------------------

export interface ClientRowInput {
  readonly id: string;
  readonly status: string;
  readonly hasPortalLogin: boolean;
}

/**
 * The login account action, which is a different thing depending on whether
 * there is one — and is offered for a new account only on an active client,
 * because that is what `clients:create_login`'s own screen requires.
 */
export function clientLoginAction(
  client: ClientRowInput,
  held: Capabilities,
): RowAction | null {
  const href = `/clients/${client.id}#online-account-heading`;

  if (client.hasPortalLogin) {
    return held.has('clients:manage_login')
      ? { label: 'Manage login account', href }
      : null;
  }

  if (!held.has('clients:create_login') || client.status !== 'active') return null;

  return { label: 'Create login account', href };
}

export function clientActions(client: ClientRowInput, held: Capabilities): RowAction[] {
  const base = `/clients/${client.id}`;
  const status = `${base}#status-heading`;
  const archived = client.status === 'archived';
  const actions: RowAction[] = [];

  if (held.has('clients:update') && !archived) {
    actions.push({ label: 'Complete client profile', href: `${base}/edit` });
  }
  if (held.has('loans:create') && client.status === 'active') {
    actions.push({ label: 'Create loan application', href: '/loans/new' });
  }
  if (held.has('loans:view')) {
    actions.push({ label: 'View loan history', href: `/loans?clientId=${client.id}` });
  }
  if (held.has('payments:view')) {
    actions.push({
      label: 'View repayment history',
      href: `${base}#client-payments-heading`,
    });
  }
  if (held.has('clients:documents')) {
    actions.push({ label: 'Manage documents', href: `${base}/documents` });
  }

  if (held.has('clients:status')) {
    if (client.status === 'inactive')
      actions.push({ label: 'Activate client', href: status });
    if (client.status === 'active')
      actions.push({ label: 'Deactivate client', href: status });
    if (client.status === 'active' || client.status === 'inactive') {
      actions.push({ label: 'Suspend client', href: status, tone: 'danger' });
    }
    if (client.status === 'suspended')
      actions.push({ label: 'Reinstate client', href: status });
  }

  if (held.has('clients:blacklist')) {
    if (client.status === 'blacklisted') {
      actions.push({ label: 'Remove from blacklist', href: status });
    } else if (!archived) {
      actions.push({ label: 'Blacklist client', href: status, tone: 'danger' });
    }
  }

  if (held.has('audit:view')) {
    actions.push({
      label: 'View activity history',
      href: canonicalDestination('/audit?entity=client'),
    });
  }

  return actions;
}

// ---------------------------------------------------------------------------
// Loans
// ---------------------------------------------------------------------------

export interface LoanRowInput {
  readonly id: string;
  readonly workflowStage: string;
}

export function loanCanEdit(loan: LoanRowInput, held: Capabilities): boolean {
  return loan.workflowStage === 'draft' && held.has('loans:update_draft');
}

/**
 * What a loan offers at each stage of its life.
 *
 * The stages are the application's own (`lib/domain/loan.ts`), and the actions
 * follow what is true of a loan at each: a draft is continued or cancelled, an
 * approved loan is disbursed by somebody who may, an active loan is collected
 * on, a cleared one is read and printed.
 *
 * Disbursement is a link to the loan's lifecycle section and nothing more.
 * Nothing in this file releases money, and the one action that does still
 * requires the reader to arrive at that section and act there.
 */
export function loanActions(loan: LoanRowInput, held: Capabilities): RowAction[] {
  const base = `/loans/${loan.id}`;
  // The loan screen is a tab per concern. "Continue" and "disburse" both land
  // on the Overview, which carries the terms, what is still outstanding and
  // the controls for whatever the next act is; the collection views have
  // their own address.
  const application = base;
  const lifecycle = base;

  const recordPayment = {
    label: 'Record repayment',
    href: `/payments/new?loanId=${loan.id}`,
  };
  const schedule = { label: 'View repayment schedule', href: `${base}/payments` };
  const payments = { label: 'View payment history', href: `${base}/payments` };
  const balance = { label: 'View outstanding balance', href: `${base}/payments` };
  const statement = { label: 'Generate loan statement', href: `${base}/statement` };

  const canCollect = held.has('payments:create');
  const canReadPayments = held.has('payments:view');
  const actions: RowAction[] = [];

  switch (loan.workflowStage) {
    case 'draft':
      actions.push({ label: 'Continue application', href: application });
      if (held.has('loans:update_draft')) {
        actions.push({ label: 'Edit application', href: `${base}/edit` });
      }
      if (held.has('loans:submit')) {
        actions.push({ label: 'Submit for approval', href: application });
      }
      if (held.has('loans:cancel_draft')) {
        actions.push({ label: 'Cancel application', href: application, tone: 'danger' });
      }
      break;

    case 'pending_approval':
      actions.push({ label: 'View application', href: base });
      actions.push({ label: 'Review application', href: application });
      if (held.has('loans:approve')) {
        actions.push({ label: 'Approve application', href: lifecycle });
        actions.push({ label: 'Reject application', href: lifecycle, tone: 'danger' });
      }
      break;

    case 'approved':
    case 'awaiting_disbursement':
      actions.push({ label: 'View approval details', href: lifecycle });
      actions.push(schedule);
      if (held.has('loans:disburse')) {
        actions.push({ label: 'Disburse loan', href: lifecycle });
      }
      break;

    case 'active':
      if (canCollect) actions.push(recordPayment);
      actions.push(schedule);
      if (canReadPayments) actions.push(payments);
      actions.push(balance, statement);
      break;

    case 'grace_period':
      if (canCollect) actions.push(recordPayment);
      actions.push({
        label: 'View grace period details',
        href: `${base}#delinquency-heading`,
      });
      actions.push(balance);
      if (canReadPayments) actions.push({ ...payments, label: 'View repayment history' });
      break;

    case 'arrears':
      if (canCollect) actions.push(recordPayment);
      actions.push({
        label: 'View overdue instalments',
        href: `${base}/payments`,
      });
      actions.push({
        label: 'View arrears details',
        href: `${base}#delinquency-heading`,
      });
      actions.push({
        label: 'View collection history',
        href: `${base}#recovery-heading`,
      });
      break;

    case 'cleared':
      actions.push({ label: 'View loan details', href: base });
      if (canReadPayments) actions.push({ ...payments, label: 'View repayment history' });
      actions.push(statement);
      break;

    // Rejected, withdrawn, cancelled: read-only from here on.
    default:
      actions.push({ label: 'View application', href: application });
      actions.push({ label: 'View the reason it ended', href: lifecycle });
      actions.push({ label: 'View application history', href: lifecycle });
  }

  return actions;
}

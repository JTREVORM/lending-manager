import 'server-only';

import { createHash } from 'node:crypto';

import { headers } from 'next/headers';

import { logger } from '@/lib/logger';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';

/**
 * Rate limiting, per action rather than per application.
 *
 * ## Why one global limit would be wrong
 *
 * A cashier at a market counter records a payment every few seconds on a busy
 * morning. A sign-in attempt every few seconds is somebody guessing a
 * password. One number cannot describe both, and the number that protects
 * sign-in would stop the business working.
 *
 * So each action carries its own budget, chosen from what the work actually
 * looks like. The table below is the whole policy; there is no default that
 * quietly applies to something nobody considered, because `LIMITS` is a
 * closed map and the type system refuses an action that is not in it.
 *
 * ## What is counted, and against whom
 *
 * The key is a hash of the action and a subject. The subject is the
 * **signed-in profile** wherever there is one: limiting a logged-in cashier
 * by IP would throttle the whole office, which shares one connection. Before
 * sign-in there is no profile, so the subject is the client address — and
 * that is the one case where a shared office connection is the right thing to
 * limit, because it is also what an attacker is coming from.
 *
 * The address is read from the proxy's forwarded headers, which is spoofable
 * by anyone talking to the origin directly. It is used *only* for
 * pre-authentication limits, and the sign-in limiter additionally counts
 * against the identifier being tried, so forging the header moves an attacker
 * from one bucket to another without widening the budget on any account.
 *
 * ## Failure
 *
 * Documented, and different for reads and writes. See `onStoreFailure` below.
 */

export type RateLimitedAction =
  | 'auth.sign-in'
  | 'auth.password-change'
  | 'users.create'
  | 'users.reset-password'
  | 'payments.create'
  | 'payments.reverse'
  | 'loans.approve'
  | 'loans.disburse'
  | 'finance.transfer'
  | 'finance.transfer_decision'
  | 'finance.expense'
  | 'finance.expense_decision'
  | 'finance.income'
  | 'finance.reconciliation'
  | 'finance.reconciliation_decision'
  | 'finance.receipt_confirmation'
  | 'finance.deposit'
  | 'finance.deposit_decision'
  | 'settings.product'
  | 'settings.update'
  | 'reports.export'
  | 'reports.read'
  | 'uploads.document'
  | 'recovery.record'
  | 'security.collateral'
  | 'security.decision'
  // Polytos Phase 2. Enrolment, consent and savings.
  | 'membership.enrol'
  | 'membership.fee'
  | 'membership.consent'
  | 'membership.consent_code'
  | 'membership.card'
  | 'savings.deposit'
  | 'savings.withdrawal'
  | 'savings.withdrawal_decision'
  | 'savings.reverse'
  // Polytos Phase 3. Opening a member-loan application, and customer logins.
  | 'member_loan.create'
  | 'clients.create-login'
  | 'clients.reset-login-password'
  | 'clients.portal-access'
  // Polytos Phase 4. Benefits, beneficiaries and meetings.
  | 'benefit.claim'
  | 'benefit.assess'
  | 'benefit.decision'
  | 'benefit.pay'
  | 'benefit.reverse'
  | 'beneficiary.manage'
  | 'beneficiary.verify'
  | 'meeting.manage'
  | 'meeting.attendance'
  // Polytos Phase 4D. Agency banking: the counter, settlement and counting.
  | 'agency.record'
  | 'agency.lifecycle'
  | 'agency.verify'
  | 'agency.reverse'
  | 'agency.settlement'
  | 'agency.replenish'
  | 'agency.reconcile'
  | 'agency.reconcile_decision'
  | 'agency.float_trade'
  | 'agency.configure'
  // The Owner's corrections. Rare, deliberate, and each one moves a borrower's
  // position or merges two identities — so the ceiling is low and the window
  // long, as it is for a reversal.
  | 'loans.take_on'
  | 'loans.restate'
  | 'clients.merge'
  | 'guarantors.merge';

export interface RateLimitRule {
  /** Requests permitted inside one window. */
  readonly limit: number;
  readonly windowSeconds: number;
  /**
   * What happens when the counter itself is unreachable.
   *
   * `'closed'` refuses the request. Chosen for the paths where an unlimited
   * attempt is worse than an outage: password guessing, and account creation.
   *
   * `'open'` lets it through. Chosen for ordinary work, including recording a
   * payment — a database that cannot count is a database that cannot post a
   * payment either, so refusing here would add nothing except a second,
   * confusing failure on top of the real one.
   */
  readonly onStoreFailure: 'open' | 'closed';
  /** Shown to the person. Never names the limit's internals. */
  readonly message: string;
}

/**
 * The policy.
 *
 * Numbers chosen from the work, not from a round figure:
 *
 *   - **Sign-in** — 8 in 5 minutes. A person who has genuinely forgotten
 *     which of two passwords it is needs three or four; a script needs
 *     thousands.
 *   - **Password change** — 5 in 15 minutes, because the form asks for the
 *     current password and is therefore also a guessing oracle.
 *   - **Recording a payment** — 60 a minute. A cashier taking a payment every
 *     second for a full minute is working faster than anyone does; a loop is
 *     faster still. `post_payment` is idempotent, so this is a brake on
 *     volume, not the protection against a double tap.
 *   - **Reversal, approval, disbursement** — 20 an hour. These are decisions,
 *     not throughput. Twenty in an hour is already an unusual day.
 *   - **Exports** — 10 in 10 minutes. A CSV of the whole register is the most
 *     expensive thing this system does and the most useful thing to steal.
 *   - **Report reads** — 120 a minute, which no human reaches and a scraper
 *     does immediately.
 *   - **Uploads** — 20 in 10 minutes, matched to registering a client with a
 *     photograph and an identity document.
 *   - **Recovery actions** — 120 in 10 minutes. A collections officer working
 *     a list of overdue loans records one every few seconds for an hour, and
 *     an append-only table means a mis-click cannot be tidied away, so the
 *     limit has to sit above a genuinely busy morning rather than at it.
 *   - **Recording security** — 30 a minute, the rhythm of taking in a pile of
 *     items against one application.
 *   - **Releasing or realising** — 20 an hour, and closed. These are the two
 *     decisions in Phase 14 that let somebody out of a liability or dispose of
 *     an asset, which puts them with reversal and approval rather than with
 *     ordinary work.
 */
export const LIMITS: Readonly<Record<RateLimitedAction, RateLimitRule>> = {
  'auth.sign-in': {
    limit: 8,
    windowSeconds: 300,
    onStoreFailure: 'closed',
    message: 'Too many sign-in attempts. Wait a few minutes and try again.',
  },
  'auth.password-change': {
    limit: 5,
    windowSeconds: 900,
    onStoreFailure: 'closed',
    message: 'Too many password attempts. Wait a few minutes and try again.',
  },
  'users.create': {
    limit: 10,
    windowSeconds: 3600,
    onStoreFailure: 'closed',
    message: 'Too many accounts created just now. Try again shortly.',
  },
  'users.reset-password': {
    limit: 10,
    windowSeconds: 3600,
    onStoreFailure: 'closed',
    message: 'Too many password resets just now. Try again shortly.',
  },
  'payments.create': {
    limit: 60,
    windowSeconds: 60,
    onStoreFailure: 'open',
    message: 'Payments are being recorded faster than expected. Try again in a moment.',
  },
  'payments.reverse': {
    limit: 20,
    windowSeconds: 3600,
    onStoreFailure: 'closed',
    message: 'Too many reversals in the last hour. Try again shortly.',
  },
  /*
    The corrections. Closed on a store failure, with the reversals: each of
    these writes a journal entry or moves a borrower's whole file, and an
    unlimited retry loop against one of them is worse than being told to wait.
    The ceilings are what a day of deliberate correction work looks like —
    the December cutover was four agreements and two merges — not what an
    ordinary day of lending looks like.
  */
  'loans.take_on': {
    limit: 20,
    windowSeconds: 3600,
    onStoreFailure: 'closed',
    message: 'Too many loans registered in the last hour. Try again shortly.',
  },
  'loans.restate': {
    limit: 20,
    windowSeconds: 3600,
    onStoreFailure: 'closed',
    message: 'Too many agreement corrections in the last hour. Try again shortly.',
  },
  'clients.merge': {
    limit: 20,
    windowSeconds: 3600,
    onStoreFailure: 'closed',
    message: 'Too many record merges in the last hour. Try again shortly.',
  },
  'guarantors.merge': {
    limit: 20,
    windowSeconds: 3600,
    onStoreFailure: 'closed',
    message: 'Too many guarantor merges in the last hour. Try again shortly.',
  },
  // Phase 14. Recording the chase is ordinary work; letting a guarantor out or
  // selling an item is a decision.
  'recovery.record': {
    limit: 120,
    windowSeconds: 600,
    onStoreFailure: 'open',
    message:
      'Recovery actions are being recorded faster than expected. Try again in a moment.',
  },
  'security.collateral': {
    limit: 30,
    windowSeconds: 60,
    onStoreFailure: 'open',
    message: 'Security is being recorded faster than expected. Try again in a moment.',
  },
  'security.decision': {
    limit: 20,
    windowSeconds: 3600,
    onStoreFailure: 'closed',
    message: 'Too many release decisions in the last hour. Try again shortly.',
  },
  // --- Polytos Phase 2 ------------------------------------------------------
  //
  // The same shape Phase 11 settled on: recording money is throughput and
  // fails open, because a counter that cannot count usually means a database
  // that cannot post either and a second confusing failure helps nobody;
  // deciding about money is a decision rather than throughput, so it is
  // slower and fails closed.
  //
  // Two have numbers chosen from the work rather than copied:
  //
  //   * `membership.consent_code` is 10 in 15 minutes, and tighter than the
  //     rest, because each call sends a code to a member's phone. An
  //     unlimited one is a way to make the business send somebody dozens of
  //     messages, and it fails closed for the same reason a password reset
  //     does — an outage here costs an enrolment, while an unlimited attempt
  //     costs the member's trust.
  //   * `membership.enrol` is 30 a minute, matching a transfer rather than a
  //     payment: enrolment involves a conversation and a signature, so a
  //     counter that could enrol sixty people a minute is not a counter.
  'membership.enrol': {
    limit: 30,
    windowSeconds: 60,
    onStoreFailure: 'open',
    message: 'Enrolments are being recorded faster than expected. Try again in a moment.',
  },
  'membership.fee': {
    limit: 60,
    windowSeconds: 60,
    onStoreFailure: 'open',
    message: 'Fees are being recorded faster than expected. Try again in a moment.',
  },
  'membership.consent': {
    limit: 30,
    windowSeconds: 60,
    onStoreFailure: 'open',
    message:
      'Acceptances are being recorded faster than expected. Try again in a moment.',
  },
  'membership.consent_code': {
    limit: 10,
    windowSeconds: 900,
    onStoreFailure: 'closed',
    message: 'Too many codes sent just now. Wait a few minutes before sending another.',
  },
  'membership.card': {
    limit: 20,
    windowSeconds: 3600,
    onStoreFailure: 'open',
    message: 'Too many cards issued in the last hour. Try again shortly.',
  },
  'savings.deposit': {
    limit: 60,
    windowSeconds: 60,
    onStoreFailure: 'open',
    message: 'Deposits are being recorded faster than expected. Try again in a moment.',
  },
  'savings.withdrawal': {
    limit: 30,
    windowSeconds: 60,
    onStoreFailure: 'open',
    message:
      'Withdrawals are being prepared faster than expected. Try again in a moment.',
  },
  // Polytos Phase 3. An hour's window rather than a minute's, because opening
  // a member-loan application is deliberate work with a member in front of
  // you — nobody opens twenty an hour, and a per-minute limit would be a
  // brake on nothing. Fails **open**, like the deposit limiter: the protection
  // against a double tap is the loan's own state, so a store that is down must
  // not stop a counter working.
  'member_loan.create': {
    limit: 20,
    windowSeconds: 3600,
    onStoreFailure: 'open',
    message:
      'Too many member loan applications opened in the last hour. Try again shortly.',
  },
  'savings.withdrawal_decision': {
    limit: 20,
    windowSeconds: 3600,
    onStoreFailure: 'closed',
    message: 'Too many withdrawal decisions in the last hour. Try again shortly.',
  },

  // Customer online accounts. The two that mint or replace a credential sit
  // with `users.create` and `users.reset-password` — same shape of act, same
  // hour-long window, and **closed**, because an unlimited run at provisioning
  // or at issuing temporary passwords is worse than an outage. The budget is
  // 20 rather than 10: registering customers at a counter on a market day is
  // ordinary work in a way that creating staff accounts is not.
  'clients.create-login': {
    limit: 20,
    windowSeconds: 3600,
    onStoreFailure: 'closed',
    message: 'Too many online accounts created in the last hour. Try again shortly.',
  },
  'clients.reset-login-password': {
    limit: 20,
    windowSeconds: 3600,
    onStoreFailure: 'closed',
    message: 'Too many password resets in the last hour. Try again shortly.',
  },
  // Fails **open**, unlike the two above. This is the control that cuts a
  // customer's access off; a counter that cannot reach the limit store must
  // still be able to use it. Toggling access grants nothing and leaves no
  // credential behind, and the act is idempotent, so the worst an unlimited
  // run achieves is noise in the audit trail.
  'clients.portal-access': {
    limit: 40,
    windowSeconds: 3600,
    onStoreFailure: 'open',
    message: 'Too many online access changes in the last hour. Try again shortly.',
  },

  // --- Polytos Phase 4 ------------------------------------------------------
  //
  // The window is the hour on everything here except marking a register,
  // because each of these is deliberate work with a person in front of you.
  // Nobody opens twenty benefit claims an hour, and a per-minute limit would
  // be a brake on nothing.
  //
  // The `onStoreFailure` split is the one that matters. Opening a claim,
  // assessing one, registering a beneficiary and marking a register all fail
  // **open**: the protection against a double submission is the claim's own
  // state and the register's own unique constraint, so a counter must not be
  // stopped by a store that is down. Deciding a claim, paying one, reversing
  // a payment and verifying a beneficiary fail **closed**, for the reason
  // `savings.withdrawal_decision` and `savings.reverse` do: each is an
  // irreversible act on the business's money or on who gets paid, and an
  // unlimited attempt at one is worse than an outage.
  'benefit.claim': {
    limit: 40,
    windowSeconds: 3600,
    onStoreFailure: 'open',
    message: 'Too many benefit claims opened in the last hour. Try again shortly.',
  },
  'benefit.assess': {
    limit: 40,
    windowSeconds: 3600,
    onStoreFailure: 'open',
    message: 'Too many claims assessed in the last hour. Try again shortly.',
  },
  'benefit.decision': {
    limit: 30,
    windowSeconds: 3600,
    onStoreFailure: 'closed',
    message: 'Too many benefit decisions in the last hour. Try again shortly.',
  },
  'benefit.pay': {
    limit: 30,
    windowSeconds: 3600,
    onStoreFailure: 'closed',
    message: 'Too many benefit payments in the last hour. Try again shortly.',
  },
  'benefit.reverse': {
    limit: 10,
    windowSeconds: 3600,
    onStoreFailure: 'closed',
    message: 'Too many benefit payment reversals in the last hour. Try again shortly.',
  },
  'beneficiary.manage': {
    limit: 40,
    windowSeconds: 3600,
    onStoreFailure: 'open',
    message: 'Too many beneficiary records in the last hour. Try again shortly.',
  },
  'beneficiary.verify': {
    limit: 40,
    windowSeconds: 3600,
    onStoreFailure: 'closed',
    message: 'Too many beneficiary verifications in the last hour. Try again shortly.',
  },
  'meeting.manage': {
    limit: 30,
    windowSeconds: 3600,
    onStoreFailure: 'open',
    message: 'Too many meeting changes in the last hour. Try again shortly.',
  },
  // A register is marked one member at a time, by somebody standing at a
  // door with sixty people arriving. Per minute, and generous.
  'meeting.attendance': {
    limit: 120,
    windowSeconds: 60,
    onStoreFailure: 'open',
    message: 'Attendance is being marked faster than expected. Try again in a moment.',
  },
  // --- Polytos Phase 4D: agency banking ------------------------------------
  //
  // The counter is the busiest surface in the business: a mobile money agent
  // records a transaction every minute or two at a market branch, so the
  // recording limit is generous and fails *open* - refusing a genuine
  // customer at the counter because a rate-limit store is unreachable would
  // be worse than the abuse it prevents, and the database still refuses a
  // duplicate idempotency key whatever this allows.
  //
  // The decisions are different. Verification posts to the ledger and a
  // reversal unposts; both fail *closed*, because an unmetered loop over
  // either is a financial event rather than a busy counter.
  'agency.record': {
    limit: 60,
    windowSeconds: 60,
    onStoreFailure: 'open',
    message:
      'Transactions are being recorded faster than expected. Try again in a moment.',
  },
  'agency.lifecycle': {
    limit: 60,
    windowSeconds: 60,
    onStoreFailure: 'open',
    message: 'Too many changes at once. Try again in a moment.',
  },
  'agency.verify': {
    limit: 40,
    windowSeconds: 60,
    onStoreFailure: 'closed',
    message: 'Too many verifications at once. Wait a moment and try again.',
  },
  'agency.reverse': {
    limit: 10,
    windowSeconds: 60,
    onStoreFailure: 'closed',
    message: 'Too many reversals at once. Wait a moment and try again.',
  },
  'agency.settlement': {
    limit: 20,
    windowSeconds: 60,
    onStoreFailure: 'closed',
    message: 'Too many settlements at once. Wait a moment and try again.',
  },
  'agency.replenish': {
    limit: 20,
    windowSeconds: 60,
    onStoreFailure: 'closed',
    message: 'Too many float top-ups at once. Wait a moment and try again.',
  },
  'agency.reconcile': {
    limit: 20,
    windowSeconds: 60,
    onStoreFailure: 'open',
    message: 'Too many counts at once. Try again in a moment.',
  },
  'agency.reconcile_decision': {
    limit: 20,
    windowSeconds: 60,
    onStoreFailure: 'closed',
    message: 'Too many approvals at once. Wait a moment and try again.',
  },
  'agency.float_trade': {
    // Its own bucket rather than sharing agency.replenish: a cashier
    // recording trades and a manager topping float up are different people
    // doing different work, and one should not exhaust the other's budget.
    limit: 20,
    windowSeconds: 60,
    onStoreFailure: 'closed',
    message: 'Too many float trades at once. Wait a moment and try again.',
  },
  'agency.configure': {
    limit: 20,
    windowSeconds: 300,
    onStoreFailure: 'closed',
    message: 'Too many configuration changes. Wait a few minutes and try again.',
  },
  'savings.reverse': {
    limit: 20,
    windowSeconds: 3600,
    onStoreFailure: 'closed',
    message: 'Too many reversals in the last hour. Try again shortly.',
  },
  'loans.approve': {
    limit: 20,
    windowSeconds: 3600,
    onStoreFailure: 'open',
    message: 'Too many approvals in the last hour. Try again shortly.',
  },
  'loans.disburse': {
    limit: 20,
    windowSeconds: 3600,
    onStoreFailure: 'closed',
    message: 'Too many disbursements in the last hour. Try again shortly.',
  },
  // Phase 11. Recording a movement is ordinary work and fails open, for the
  // reason payments do: a counter that cannot count usually means a database
  // that cannot post either, and a second confusing failure helps nobody.
  // Deciding about one is a decision rather than throughput, so it is slower
  // and fails closed — the same shape as a reversal or an approval.
  'finance.transfer': {
    limit: 30,
    windowSeconds: 60,
    onStoreFailure: 'open',
    message: 'Transfers are being recorded faster than expected. Try again in a moment.',
  },
  'finance.transfer_decision': {
    limit: 20,
    windowSeconds: 3600,
    onStoreFailure: 'closed',
    message: 'Too many transfer decisions in the last hour. Try again shortly.',
  },
  'finance.expense': {
    limit: 30,
    windowSeconds: 60,
    onStoreFailure: 'open',
    message: 'Expenses are being recorded faster than expected. Try again in a moment.',
  },
  'finance.expense_decision': {
    limit: 20,
    windowSeconds: 3600,
    onStoreFailure: 'closed',
    message: 'Too many expense decisions in the last hour. Try again shortly.',
  },
  'finance.income': {
    limit: 60,
    windowSeconds: 60,
    onStoreFailure: 'open',
    message: 'Income is being recorded faster than expected. Try again in a moment.',
  },
  'finance.reconciliation': {
    limit: 20,
    windowSeconds: 600,
    onStoreFailure: 'open',
    message: 'Too many counts just now. Try again in a few minutes.',
  },
  // Decision A. Confirming a drawer of receipts is ordinary end-of-day work
  // and is batched, so the ceiling is generous and a counter that cannot
  // count fails open — the confirmation releases money the business already
  // has, and blocking it would strand the till rather than protect it.
  'finance.receipt_confirmation': {
    limit: 60,
    windowSeconds: 60,
    onStoreFailure: 'open',
    message: 'Receipts are being confirmed faster than expected. Try again in a moment.',
  },
  'finance.deposit': {
    limit: 30,
    windowSeconds: 60,
    onStoreFailure: 'open',
    message: 'Deposits are being recorded faster than expected. Try again in a moment.',
  },
  // Verifying a clearance, opening an investigation, confirming a physical
  // return and reversing a clearance are decisions rather than throughput, so
  // they are slower and fail closed — the same shape as every other decision
  // in this module.
  'finance.deposit_decision': {
    limit: 20,
    windowSeconds: 3600,
    onStoreFailure: 'closed',
    message: 'Too many deposit decisions in the last hour. Try again shortly.',
  },
  'finance.reconciliation_decision': {
    limit: 20,
    windowSeconds: 3600,
    onStoreFailure: 'closed',
    message: 'Too many reconciliation decisions in the last hour. Try again shortly.',
  },
  // Phase 12. Changing a product changes the rate the business lends at, so
  // this is a decision rather than throughput: slow, and failing closed. A
  // counter that cannot count must not become a way to reprice the business
  // unobserved.
  // Phase 12. The company's identity, the lending rules and the finance
  // thresholds. Same shape as a product change and for the same reason: each
  // is a decision about how the business operates, not throughput.
  'settings.update': {
    limit: 30,
    windowSeconds: 3600,
    onStoreFailure: 'closed',
    message: 'Too many settings changes in the last hour. Try again shortly.',
  },
  'settings.product': {
    limit: 30,
    windowSeconds: 3600,
    onStoreFailure: 'closed',
    message: 'Too many product changes in the last hour. Try again shortly.',
  },
  'reports.export': {
    limit: 10,
    windowSeconds: 600,
    onStoreFailure: 'open',
    message: 'Too many downloads just now. Try again in a few minutes.',
  },
  'reports.read': {
    limit: 120,
    windowSeconds: 60,
    onStoreFailure: 'open',
    message: 'Too many report requests just now. Try again in a moment.',
  },
  'uploads.document': {
    limit: 20,
    windowSeconds: 600,
    onStoreFailure: 'open',
    message: 'Too many uploads just now. Try again in a few minutes.',
  },
};

export interface RateLimitVerdict {
  readonly allowed: boolean;
  readonly remaining: number;
  readonly retryAfterSeconds: number;
  readonly message: string;
}

/**
 * The address this request appears to come from.
 *
 * Only ever used for a caller with no session. The headers are set by
 * whatever sits in front of the application and are not trustworthy on their
 * own — which is why `checkRateLimit` takes an explicit `subject` and the
 * sign-in path passes the identifier being tried as well.
 */
export async function clientAddress(): Promise<string> {
  const headerList = await headers();

  const forwarded = headerList.get('x-forwarded-for');
  if (forwarded !== null && forwarded.trim() !== '') {
    // Left-most entry is the original client where the chain is trusted.
    const first = forwarded.split(',')[0]?.trim();
    if (first !== undefined && first !== '') return first;
  }

  return headerList.get('x-real-ip')?.trim() ?? 'unknown';
}

/**
 * Hash the bucket, so the stored key identifies nobody.
 *
 * A dump of `rate_limit_counters` should say that some action was limited and
 * nothing else — not which phone number somebody was trying, and not which
 * staff member is near their export quota.
 */
function bucketKey(action: RateLimitedAction, subject: string): string {
  return createHash('sha256').update(`${action}\u0000${subject}`).digest('hex');
}

/**
 * Consume one unit of an action's budget.
 *
 * Returns a verdict rather than throwing, so the caller decides what a refusal
 * looks like — a form shows it as a message, a route returns 429 with
 * `Retry-After`. Neither reveals the limit or the window: "wait a few minutes"
 * tells a person what to do without telling a script how fast it may go.
 */
export async function checkRateLimit(
  action: RateLimitedAction,
  subject: string,
  options: {
    /**
     * True for a caller who has no session yet — sign-in, in practice.
     *
     * `consume_rate_limit` is granted to `authenticated` and `service_role`
     * and deliberately **not** to `anon`. If an anonymous browser could call
     * it, anyone could exhaust a chosen account's sign-in budget and lock
     * that person out, which turns a defence into a denial of service. So the
     * pre-authentication limiter runs through the privileged client, which is
     * used here to *count* and for nothing else: it reads no data, writes no
     * record, and the verdict it returns cannot widen anyone's access.
     */
    readonly preAuthenticated?: boolean;
  } = {},
): Promise<RateLimitVerdict> {
  const rule = LIMITS[action];

  try {
    const supabase =
      options.preAuthenticated === true
        ? createSupabaseAdminClient('rate limiting a caller who has no session yet')
        : await createSupabaseServerClient();

    const { data, error } = await supabase.rpc('consume_rate_limit', {
      p_bucket_key: bucketKey(action, subject),
      p_action: action,
      p_limit: rule.limit,
      p_window_seconds: rule.windowSeconds,
    });

    if (error !== null) throw error;

    const row = Array.isArray(data) ? data[0] : data;

    if (row === undefined || row === null) {
      return storeFailed(action, rule, 'The limiter returned no verdict.');
    }

    const allowed = Boolean(row.allowed);

    if (!allowed) {
      // A refusal is an operational event worth seeing. The subject is never
      // logged — the hash is not reversible and the raw subject is a phone
      // number or an address.
      logger.warn('A request was rate limited.', {
        action,
        retryAfterSeconds: Number(row.retry_after_seconds ?? 0),
      });
    }

    return {
      allowed,
      remaining: Number(row.remaining ?? 0),
      retryAfterSeconds: Number(row.retry_after_seconds ?? 0),
      message: rule.message,
    };
  } catch (error) {
    return storeFailed(action, rule, describeLimiterFailure(error));
  }
}

/**
 * What to put in the log when the limiter could not be consulted.
 *
 * A `PostgrestError` is a plain object, not an `Error`, so a bare
 * `instanceof Error` check reduced every database-side refusal to "Unknown
 * limiter failure" — which is how a misconfigured API key once presented
 * itself as an unexplained outage on the sign-in form. The code and the hint
 * are the two fields that say which it was; the message is quoted as it
 * arrives, and nothing here is shown to the person.
 */
function describeLimiterFailure(error: unknown): string {
  if (error instanceof Error) return error.message;

  if (typeof error === 'object' && error !== null) {
    const candidate = error as {
      message?: unknown;
      code?: unknown;
      hint?: unknown;
      details?: unknown;
    };

    const parts = [
      typeof candidate.code === 'string' ? `[${candidate.code}]` : null,
      typeof candidate.message === 'string' ? candidate.message : null,
      typeof candidate.details === 'string' ? candidate.details : null,
      typeof candidate.hint === 'string' ? candidate.hint : null,
    ].filter((part): part is string => part !== null && part !== '');

    if (parts.length > 0) return parts.join(' ');
  }

  // Nothing recognisable. Say what arrived rather than "unknown": the
  // constructor name alone has twice been enough to find the cause.
  const shape =
    typeof error === 'object' && error !== null
      ? `${error.constructor?.name ?? 'object'} {${Object.keys(error).join(',')}}`
      : typeof error;

  return `Unrecognised limiter failure (${shape}).`;
}

function storeFailed(
  action: RateLimitedAction,
  rule: RateLimitRule,
  reason: string,
): RateLimitVerdict {
  logger.error('The rate limiter could not be consulted.', {
    action,
    stance: rule.onStoreFailure,
    reason,
  });

  if (rule.onStoreFailure === 'open') {
    return {
      allowed: true,
      remaining: 0,
      retryAfterSeconds: 0,
      message: rule.message,
    };
  }

  return {
    allowed: false,
    remaining: 0,
    retryAfterSeconds: 60,
    message:
      'This action is temporarily unavailable. Try again shortly, and tell your administrator if it continues.',
  };
}

/**
 * The response headers that accompany a refusal.
 *
 * `Retry-After` is the one piece of information a caller legitimately needs.
 * The limit and the remaining budget are deliberately not published: they let
 * a script pace itself to stay just inside the policy.
 */
export function rateLimitHeaders(verdict: RateLimitVerdict): Record<string, string> {
  return { 'Retry-After': String(Math.max(verdict.retryAfterSeconds, 1)) };
}

/**
 * The common case: a signed-in person doing a thing they are allowed to do.
 *
 * Keyed on the profile rather than the address, because a lending office
 * shares one internet connection — limiting by address would mean the second
 * cashier of the morning is throttled by the first one's work. The profile is
 * resolved from the session and cannot be supplied by the caller, so there is
 * nothing here to forge.
 *
 * Returns the verdict rather than throwing, so a form can show the message
 * where the person is looking instead of replacing the page with an error.
 */
export async function checkActorRateLimit(
  action: RateLimitedAction,
  profileId: string,
): Promise<RateLimitVerdict> {
  return await checkRateLimit(action, `profile:${profileId}`);
}

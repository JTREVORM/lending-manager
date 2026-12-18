/**
 * The permission matrix.
 *
 * ## Capabilities, not role-name comparisons
 *
 * Authorization is expressed as named capabilities (`users:create`), never as
 * `role === 'owner_admin'` scattered through components. That matters for a
 * reason beyond tidiness: when the business later decides a Manager may reset
 * passwords, the change is one line in this table, not a hunt through every
 * screen and endpoint for role checks that happened to encode the old rule.
 *
 * ## Grants are explicit, never derived from rank
 *
 * `ROLE_RANK` exists, and it is deliberately **not** used to decide
 * permissions. A Manager outranks a Secretary/Treasurer, but a Manager does
 * not therefore receive every capability a future Owner-only feature adds.
 * Each role's grants are listed by hand, so a new permission defaults to being
 * held by nobody until somebody decides who should have it.
 *
 * Rank is used for two narrow things, both documented where they happen:
 * ordering roles in the interface, and the rule that an administrator may not
 * assign a role outranking their own.
 *
 * ## Multiple roles are additive
 *
 * A profile may hold several roles. The effective permission set is the
 * **union** of every held role's grants; there are no deny rules, so adding a
 * role can only ever widen access. `can()` returns true if any held role
 * grants the capability.
 *
 * ## This is one of two enforcement layers, not the boundary
 *
 * These checks decide whether a control renders and whether a Server Action
 * proceeds. A caller holding a valid token can skip all of it by calling the
 * Supabase REST API directly, so **Row Level Security is the real boundary**.
 *
 * Every grant here is mirrored into `public.role_permissions` by migration
 * `20261002000100`, and RLS policies are written against
 * `public.user_has_permission(...)`. A database test asserts the two
 * representations are identical, so this file and the policies cannot drift
 * apart.
 */

import { ROLE_KEYS, type RoleKey } from './roles';

/**
 * Named capabilities, as `resource:action`.
 *
 * The colon separator is the Phase 1 convention and is kept deliberately —
 * `resource:action` reads unambiguously because resources never contain a
 * colon, whereas a dot is also how nested fields are written elsewhere in the
 * codebase.
 *
 * Permissions for unbuilt lending functionality are **not** declared here.
 * A permission nothing enforces is a false assurance, and the matrix is
 * cheaper to extend than to audit.
 */
export const PERMISSIONS = [
  // Policy implementation: mirrored by the explicit database grants.
  'membership_policy:manage',
  'meetings:excuse_review',
  'fines:view',
  'fines:assess',
  'fines:collect',
  'fines:reverse',
  // --- Application shell ---------------------------------------------------
  /** Reach the authenticated staff shell and its dashboard. */
  'dashboard:view',

  // --- Own account ---------------------------------------------------------
  /** View one's own profile and account details. */
  'account:view',
  /** Change one's own non-privileged details (name, contact email). */
  'account:update',

  // --- Client portal -------------------------------------------------------
  /** Reach the client portal. Borrowers only. */
  'portal:view',

  // --- User administration -------------------------------------------------
  /** See the staff directory and individual user records. */
  'users:view',
  /** Create a staff account and its linked authentication identity. */
  'users:create',
  /** Change another user's name or contact details. */
  'users:update',
  /** Activate, suspend or archive another user's account. */
  'users:disable',
  /** Grant or revoke role assignments. */
  'users:assign_role',
  /** Set another user's password to a temporary value. */
  'users:reset_password',

  // --- Settings ------------------------------------------------------------
  /** Read company and business settings. */
  'settings:view',
  /** Change company or business settings. */
  'settings:update',

  // --- Audit ---------------------------------------------------------------
  /** Read the audit trail. */
  'audit:view',

  // --- Branch network ------------------------------------------------------
  /** See the branch network, its branches and their performance. */
  'branches:view',
  /** Open a new branch. */
  'branches:create',
  /** Change a branch's details, its manager or its status. */
  'branches:update',

  // --- Financial ledger ----------------------------------------------------
  // Reading the ledger is separated from posting to it because almost nobody
  // should post. An operational act — taking a payment, releasing money,
  // moving cash to the bank — writes its own balanced journal; a person
  // hand-constructing one is correcting something, and that is the Owner's.
  /** Read account balances, journals, the general ledger and the trial balance. */
  'ledger:view',
  /** Hand-post a journal entry. Corrections only. */
  'ledger:post',

  // --- Money movement ------------------------------------------------------
  // Phase 11. Recording a movement and agreeing to it are separate
  // capabilities throughout, because an approval step where the same person
  // holds both is not a control, it is paperwork. `record_transfer` and
  // `record_expense` additionally refuse an approval from the person who
  // asked for it, so holding both capabilities still does not let one person
  // move money above the threshold alone.
  /** See transfers between the company's own accounts. */
  'transfers:view',
  /** Move money between the company's own accounts. */
  'transfers:create',
  /** Approve, reject or reverse a transfer. */
  'transfers:approve',
  /** See what the business has spent. */
  'expenses:view',
  /** Record an expense. */
  'expenses:create',
  /** Approve, reject or reverse an expense. */
  'expenses:approve',
  /** See non-loan income. */
  'income:view',
  /** Record a fee or other non-loan income. */
  'income:create',
  /** See account reconciliations and their differences. */
  'reconciliation:view',
  /** Count an account and record what was found. */
  'reconciliation:perform',
  /** Approve a reconciliation difference, writing it off to Cash Over and Short. */
  'reconciliation:approve',
  /** Change approval thresholds, overdraft policy and low-balance levels. */
  'finance:settings',
  /** Add or retire a ledger account, including an expense or income category. */
  'finance:accounts',

  // --- Decision A: no unfunded payouts ------------------------------------
  /** Read the register of cash receipts awaiting confirmation. */
  'receipts:view',
  /**
   * Confirm that money recorded as received is physically in the till.
   *
   * A receipt counts for the borrower the moment it is recorded — their
   * arrears fall, their deadline moves — and counts for the *company* only
   * once a second person has seen the cash. Refused for a receipt the
   * confirmer recorded themselves, at the function layer and as a CHECK.
   */
  'receipts:confirm',
  /** Read the bank deposit register. */
  'deposits:view',
  /**
   * Record that cash has left a till for the bank.
   *
   * It moves into Cash in Transit, where it is spendable by nobody — which is
   * the honest position until the bank says otherwise.
   */
  'deposits:create',
  /**
   * Verify the bank's clearance, open an investigation, or confirm that
   * unbanked cash physically came back. Never the person who recorded it.
   */
  'deposits:verify',
  /**
   * Reverse a verified clearance.
   *
   * The Owner's alone, and never the officer who verified it — an Owner holds
   * `deposits:verify` too, so without that rule one person could clear a
   * deposit and then unclear it.
   */
  'deposits:reverse',

  // --- Phase 13 -----------------------------------------------------------
  /**
   * Publish a new version of the undertaking a guarantor signs.
   *
   * The Owner's alone. A guarantor's liability is defined by the words they
   * signed, and the person who may change those words is the person who
   * answers for them.
   */
  'guarantor_terms:manage',

  // --- Loan products -------------------------------------------------------
  // Phase 12. Reading the catalogue is ordinary work — a loan officer has to
  // know what the business sells. Changing it is pricing, which is the
  // Owner's for the same reason `settings:update` is: a Manager who could
  // reprice a product could lend at a rate nobody agreed.
  /** See the loan products and their terms. */
  'products:view',
  /** Create a loan product, change its terms, or retire it. */
  'products:manage',

  // --- Membership ----------------------------------------------------------
  // Polytos Phase 1. Membership is a fact about a *client record*, not a
  // role: a `member` role would mean a borrower whose savings lapse loses
  // their portal login, and it would give the business two answers to "who is
  // this person". So these govern a row in `public.memberships` keyed on
  // `clients.id`, and the four existing roles are untouched.
  //
  // Enrolling is withheld from the Secretary/Treasurer for the same reason
  // `clients:create` is: it mints a membership number, binds the business to
  // a benefits programme and starts a savings qualification clock. They hold
  // the read, because from Polytos Phase 2 they are the people taking savings
  // over the counter and cannot do that without looking a member up.
  //
  /** See the membership register, a membership record and the published policy. */
  'membership:view',
  /** Enrol an existing client as a member. */
  'membership:create',
  /** Correct a membership's ordinary details. */
  'membership:update',
  /** Move a membership between pending, active, suspended, withdrawn and deceased. */
  'membership:manage_status',
  /**
   * Record what a member brought with them from the previous register.
   *
   * Two things: a registration fee they had already paid, and a savings
   * balance they were already holding. Neither moves cash — the fee was
   * income in a period these books do not cover, and the savings arrived at
   * meetings before they opened — and the first of them *activates a
   * membership without any money changing hands*, which is exactly the shape
   * of the thing a fraud would want.
   *
   * So the Owner's alone, for the reason `membership:manage_policies` is. The
   * counter takes fees, and a Manager supervises the people who do; carrying
   * one over is the act of deciding that one need not be taken, which is a
   * judgement about the business's own history rather than front-office work.
   */
  'membership:carry_over',
  /**
   * Publish or approve a version of the membership policy.
   *
   * The Owner's alone, for the reason `settings:update` and
   * `guarantor_terms:manage` are: it sets the registration fee, the savings
   * minimum, the interest rule and the benefit amounts. A Manager who could
   * change those could change what the business charges and what it owes
   * without asking anybody.
   */
  'membership:manage_policies',
  /**
   * See a beneficiary's contact details and identity reference.
   *
   * Polytos Phase 4, and the capability Phase 1 deliberately declined to
   * declare: the Phase 1 schema held no personal data of its own — the member
   * *is* the client, behind `clients:view` — so declaring it then would have
   * promised a restriction over nothing.
   *
   * `member_beneficiary_identities` is that data, and it is the business's
   * **payment instruction** for the bereavement benefit. It lives in a table
   * of its own rather than behind a column rule, because Row Level Security
   * is row-level: a single table could only grant or deny the whole row, so
   * the clerk who must be able to see *that* a member has a verified next of
   * kin would thereby see who she is and how to reach her. The same split
   * `client_identities` already makes for a National Identification Number.
   */
  'membership:view_sensitive',

  // --- Member savings ------------------------------------------------------
  //
  // Taking money in and letting money out are not the same act, and the
  // people who may do them are not the same people. A deposit needs no second
  // opinion: the money is arriving. A withdrawal is money leaving on
  // somebody's judgement, so it is three capabilities rather than one, and
  // `decide_savings_withdrawal` additionally refuses a decision from the
  // person who prepared the request. Without that refusal the split would
  // exist only on this page — a Manager holds both.
  /** See the savings register, a member's account, their statement and contributions. */
  'savings:view',
  /** Record a savings deposit and issue its receipt. */
  'savings:deposit',
  /** Prepare a savings withdrawal request for review. */
  'savings:request_withdrawal',
  /** Approve or reject a prepared withdrawal. Never the person who prepared it. */
  'savings:approve_withdrawal',
  /** Pay an approved withdrawal and post it to the ledger. */
  'savings:post_withdrawal',
  /**
   * Reverse a posted savings transaction, with a reason.
   *
   * The Owner's alone. A reversal rewrites what the books say happened, and
   * the person who took the money is the last person who should be able to
   * decide it never arrived — the judgement `payments:reverse` already
   * encodes. It also carries restricting a savings account, which is the same
   * class of supervisory act over the same records.
   */
  'savings:reverse',
  /** See savings totals across members: the liability, period movements, compliance. */
  'savings:view_reports',

  // --- Member loans --------------------------------------------------------
  //
  // Polytos Phase 3. A member loan *is* a loan: it is approved by
  // `loans:approve`, disbursed by `loans:disburse`, collected by
  // `payments:create` and reversed by `payments:reverse`, because it is a row
  // in `public.loans` and a second authority over the same act would be two
  // answers to "who may lend the business's money".
  //
  // So Phase 3 adds only what is genuinely new. An eligibility assessment is
  // not a view of savings and not a view of a membership: it is a **lending
  // offer**, a figure saying how much the business will put in this person's
  // hands, derived from a multiplier the Owner sets. Reading it needs saying.
  //
  // Opening a member-loan application is not `loans:create` either. That
  // opens an application against a product the business sells to anybody;
  // this one asserts the borrower is a member under a named policy version
  // with a savings record that supports the amount — a claim the database
  // re-checks at approval.
  //
  // Deliberately absent: a `member_loans:approve`. The eligibility rules are
  // enforced inside `validate_loan_for_approval`, so an approver holding
  // `loans:approve` still cannot approve an unqualified member, and a
  // separate approval capability would let the business grant member-loan
  // approval to somebody it does not trust with lending.
  /** See whether a member qualifies, the savings evidence, and their ceiling. */
  'member_loans:view_eligibility',
  /** Open a member-loan application against a member's savings record. */
  'member_loans:create',

  // --- Beneficiaries -------------------------------------------------------
  //
  // Polytos Phase 4. A row in `member_beneficiaries` decides who receives
  // UGX 200,000 when a member dies. The obvious fraud against a benefits
  // scheme is not a forged hospital bill — it is a member of staff who
  // records themselves as the beneficiary of a member they expect to die.
  //
  // So registering and verifying are two capabilities, and
  // `verify_member_beneficiary` additionally refuses a verification from
  // whoever recorded the record. Without that refusal the split would exist
  // only on this page: a Manager holds both.
  /** See that a member has a registered next of kin, and whether it is verified. */
  'beneficiaries:view',
  /** Register a member's beneficiary, or request a change to one. */
  'beneficiaries:manage',
  /** Confirm a beneficiary record against its evidence. Never whoever recorded it. */
  'beneficiaries:verify',

  // --- Benefits ------------------------------------------------------------
  //
  // Polytos Phase 4. A benefit is money leaving the business on the strength
  // of a document somebody produced: nobody here saw the admission, nobody
  // attended the funeral, and the invoice is a photograph. So the act splits
  // into the four judgements it actually contains, each held by somebody who
  // can refuse the one before it — the shape a savings withdrawal already
  // uses, with one stage more, because a withdrawal returns a member their
  // own money and a benefit spends the company's.
  //
  // `approve_benefit_claim` refuses an approval from the person who assessed
  // it, by profile id *and* by actor label. That is the control the roadmap
  // calls the one that must not be collapsed, and it is what makes the split
  // hold for the Owner, who holds both keys and must — a rule that no person
  // may hold both would make a claim unapprovable on any day the one other
  // key-holder is out.
  //
  // Deliberately absent: a `benefits:reverse`. Reversing a posted benefit
  // payment takes `savings:reverse`, the Owner's alone and already the
  // authority over every other reversal in this programme; a second
  // capability over the same class of act would be two answers to "who may
  // un-say a payment".
  /** See the benefit claim register, a claim and its history. */
  'benefits:view',
  /** Open a benefit claim for a member and attach the evidence supplied. */
  'benefits:claim',
  /** Check a claim's evidence against the policy and record what is payable. */
  'benefits:assess',
  /** Approve or refuse an assessed claim. Never the person who assessed it. */
  'benefits:approve',
  /** Pay an approved benefit and post it to the ledger. */
  'benefits:pay',

  // --- Meetings ------------------------------------------------------------
  //
  // Polytos Phase 4. Two capabilities, because scheduling a meeting and
  // recording who attended are the same kind of act — clerical, reversible,
  // and about no money at all.
  //
  // Deliberately absent: a `meetings:attend`. Attendance is recorded *by
  // staff about members*; a member has no account that could mark themselves
  // present, and inventing one would be inventing a self-service register
  // nobody asked for.
  /** See the meeting calendar, a meeting, its minutes and its attendance register. */
  'meetings:view',
  /** Schedule, reschedule or cancel a meeting, record attendance, write minutes. */
  'meetings:manage',

  // --- Clients -------------------------------------------------------------
  // The spelling is `resource:action` with one colon, which is the format the
  // `permissions` table constrains. Where the Phase 3 specification suggested
  // a nested `clients:remarks:view`, the capability is named
  // `clients:remarks_view` instead; the grant is the same.
  /** See the client directory, search clients, and open a client record. */
  'clients:view',
  /** Register a new client. */
  'clients:create',
  /** Change a client's ordinary details. */
  'clients:update',
  /** Move a client between active, inactive and suspended. */
  'clients:status',
  /** Blacklist a client, or lift a blacklisting. */
  'clients:blacklist',
  /** Archive a client record, which replaces deletion. */
  'clients:archive',
  /**
   * F6. Declare two client records to be the same person.
   *
   * Moves the duplicate's loans, National Identification Number and guarantor
   * associations onto the surviving file and retains the duplicate pointing at
   * it. Confers no power to edit or delete a payment, a savings transaction, a
   * membership, a fine or a journal entry: all of those stay append-only and
   * keep naming the record they were written against.
   */
  'clients:merge',
  /** Upload or replace a client's photograph and identity document. */
  'clients:documents',
  /** Read a client's National Identification Number and identity document. */
  'clients:view_nin',
  /** Link or unlink a client record and a portal login. */
  'clients:link_auth',
  /**
   * Give a customer an online account for the client portal.
   *
   * Polytos Phase 3. Narrower than `users:create` in the one way that matters:
   * `provision_client_portal_account()` writes the literal `'client'` as the
   * role and takes no role argument, so this confers no power to make a staff
   * account or to assign any other role. Holding it does not widen
   * `users:create`, `users:assign_role` or `clients:link_auth`, all of which
   * remain the Owner's.
   */
  'clients:create_login',
  /**
   * Reset a customer's portal password, and turn their portal access on and off.
   *
   * Polytos Phase 3. Refused against any profile that is not a customer login
   * — `is_customer_login_profile()` requires a link to a client record and the
   * absence of every staff role — so it cannot reach a member of staff.
   * Resetting a *staff* password is still `users:reset_password`, and
   * disabling a staff account is still `users:disable`.
   */
  'clients:manage_login',
  /** Read internal staff remarks on a client. */
  'clients:remarks_view',
  /** Add an internal staff remark to a client. */
  'clients:remarks_create',

  // --- Guarantors ----------------------------------------------------------
  /** See the guarantor directory and open a guarantor record. */
  'guarantors:view',
  /** Register a new guarantor. */
  'guarantors:create',
  /** Change a guarantor's details. */
  'guarantors:update',
  /** Upload or replace a guarantor's photograph. */
  'guarantors:documents',
  /** Read a guarantor's National Identification Number. */
  'guarantors:view_nin',
  /** Attach a guarantor to a client, or detach one. */
  'guarantors:link',
  /**
   * Declare two guarantor records to be the same person.
   *
   * Moves the duplicate's loan undertakings, client associations,
   * identification number and photograph onto the surviving record and
   * retains the duplicate pointing at it. Confers no power to edit a signed
   * undertaking, a snapshot taken at approval or any figure on a loan: those
   * stay as they were written and keep naming the record they were written
   * against.
   */
  'guarantors:merge',
  /**
   * Let a guarantor out of a live loan.
   *
   * Phase 14. Separate from `guarantors:link`, which is clerical work on an
   * application being assembled. A release discharges somebody's liability on
   * money that has already gone out, which is a decision of the same weight
   * as approving the loan was — so the Secretary/Treasurer who attaches
   * guarantors all day does not hold it.
   */
  'guarantors:release',

  // --- Loans ---------------------------------------------------------------
  // The lifecycle is split across several capabilities rather than one
  // `loans:manage`, because the separation between *entering* a loan,
  // *approving* it and *releasing the money* is the main internal control a
  // lending business of this size has. One capability would collapse all
  // three into the same person.
  /** See the loan register and open a loan record. */
  'loans:view',
  /** Start a loan draft and enter its details. */
  'loans:create',
  /** Change a loan while it is still a draft. */
  'loans:update_draft',
  /** Submit a completed draft for approval. */
  'loans:submit',
  /** Approve a loan, or return it to draft for correction. */
  'loans:approve',
  /** Release the money and activate an approved loan. */
  'loans:disburse',
  /** Cancel a loan before it is disbursed. */
  'loans:cancel',
  /**
   * Abandon a loan that is still a draft.
   *
   * Polytos Phase 2, decision D1. Separate from `loans:cancel` because the two
   * are different acts wearing one name. Cancelling an *approved* loan takes
   * back a commercial decision somebody made, and stays the Owner's. Abandoning
   * a draft nobody has acted on is tidying up — usually tidying up your own
   * mistake — and the person who typed it should be able to do it.
   *
   * Withholding it produced the worse outcome: a Secretary/Treasurer could
   * start an application and then had no way to abandon it, so a mistyped draft
   * sat in the register until an Owner was asked to remove it.
   *
   * `cancel_loan()` is what enforces the split. It accepts this capability only
   * while the loan is a draft, and requires `loans:cancel` for anything
   * further on. Holding this grants no power over an approved loan.
   */
  'loans:cancel_draft',
  /**
   * Attach or remove the supporting documents on a loan application.
   *
   * Phase 13. Its own capability rather than part of `loans:update_draft`,
   * matching `clients:documents`: filing a payslip and agreeing a loan amount
   * are different acts, and a business may want the first without the second.
   * Reading what was filed follows `loans:view`.
   */
  'loans:documents',
  /** Read the identity snapshots captured against a loan. */
  'loans:view_sensitive',
  /**
   * Accept an agreed contractual total that differs from the calculated one by
   * more than the configured tolerance, with a recorded justification.
   *
   * The Owner's alone, and separate from `loans:approve`, because the two are
   * different acts. Approving a loan applies the business's rules to an
   * application; accepting a difference beyond the tolerance *sets aside* a
   * figure the rules produced, and the business decided that is the Owner's
   * judgement. The Manager holds `loans:approve` and does not hold this.
   *
   * It buys no room on the rate. `approve_loan` still refuses an agreed total
   * that would price the loan above what the product permits, and refuses it
   * on this route with no tolerance slack at all. See migration
   * `20261213000300`.
   */
  'loans:approve_total_variance',

  /**
   * Withdraw a loan record whose agreement was misstated, in favour of a
   * corrected one. The Owner's alone.
   *
   * A loan's terms freeze when it leaves draft, and everything derived from
   * them is append-only, so a misstated agreement cannot be edited: the record
   * is withdrawn and a corrected one stands in its place, with the receivable
   * moved between them by balanced journals. That rewrites what a borrower is
   * recorded as owing, which is why it sits with the Owner and not with the
   * Manager who may approve and disburse. `restate_loan_agreement` also
   * refuses a self-restatement where another holder of this capability exists.
   * See migration `20261213000400`.
   */
  'loans:restate',

  /**
   * Register a loan the business is already collecting against, with its real
   * agreement date and its historical collections. The Owner's alone.
   *
   * It writes a loan straight to active, with an opening position or a
   * recorded cash payout behind it, which no other route can do. The 2026
   * cutover import did the same thing once, as a migration; this is the same
   * act performed deliberately afterwards, and it carries the interest-rate
   * ceiling the import never applied. See migration `20261213000500`.
   */
  'loans:take_on',

  // Phase 5. One capability, not a `schedules:view` / `schedules:view_all`
  // pair: a schedule is visible exactly when its loan is, and every staff
  // role that reads schedules already reads the whole loan register, so the
  // two would grant the same thing under different names. A capability that
  // cannot be told apart from another is a false promise about what the
  // system enforces. See migration 20261005000100.
  //
  // There is no create, edit or delete counterpart. The schedule is generated
  // by the database inside the disbursement transaction and is then
  // contractual history; no role may write one, so no capability exists to be
  // granted by mistake.
  /** See the repayment collection schedule generated for a loan. */
  'schedules:view',

  // Phase 6. Recording a payment and *un*recording one are deliberately
  // separate capabilities, and reversal is the Owner's alone — the direct
  // analogue of Phase 4 withholding `loans:disburse` from the Manager. A
  // staff member who could both post and reverse could pocket a cash payment,
  // hand over a receipt and withdraw the record afterwards, leaving a trail
  // they wrote themselves.
  //
  // There is no `payments:view_receipt`: a receipt is a rendering of a
  // payment, so anybody who can read the payment already reads every figure
  // on it. And no edit or delete capability, because financial history is
  // corrected by reversing, never by rewriting.
  /** See the payment register, a payment record and its receipt. */
  'payments:view',
  /** Record a payment received from a borrower. */
  'payments:create',
  /** Reverse a payment recorded in error. */
  'payments:reverse',

  // Phase 7. Both read-only, because nothing in delinquency is entered by a
  // person: arrears are derived from the schedule and the ledger, and the
  // penalty is calculated by a trusted database function from the loan's own
  // snapshotted terms.
  //
  // There is deliberately no `penalties:create`, `penalties:edit`,
  // `penalties:delete` or `penalties:waive`. A penalty amount a staff member
  // could type would not be a penalty — it would be a charge, and the
  // business rule says 50% of what the borrower owed when the grace period
  // ran out, which is a figure only the ledger knows.
  //
  // They are separate from each other because they answer different questions:
  // the overdue list is the collections team's working tool, while a penalty
  // is a charge against a borrower's account and the kind of figure a business
  // may later want to restrict. Separating them now costs one entry.
  /** See arrears, missed collections and the overdue list across loans. */
  'delinquency:view',
  /** See a loan's expiry penalty: its basis, rate, amount and what remains. */
  'penalties:view',

  // Phase 15. The notification *surface*, not the rows.
  //
  // It grants nobody a notification they could not already have read: every
  // row is behind the capability of the thing it is about, so a
  // Secretary/Treasurer holding this sees a loan awaiting approval and does
  // not see a reversal or a variance. It exists so the route has a capability
  // of its own rather than borrowing `dashboard:view` — the defect Phases 3,
  // 6 and 8 each found once, where a placeholder route stayed open behind the
  // broad capability after the real screen landed.
  //
  // There is no `notifications:manage` and no delete. The stream is a log of
  // what happened; reading one is a receipt, and nothing un-happens.
  /** See the notification bell and the notifications page. */
  'notifications:view',

  // Phase 14. Security and recovery.
  //
  // Reading and recording are split, and recording is one capability rather
  // than a create/update/delete family, because the underlying tables do not
  // offer the family: `loan_recovery_actions` refuses every UPDATE and DELETE
  // outright, and a pledged item's identity freezes at disbursement. A
  // `recovery:edit` capability would be a promise the schema cannot keep.
  //
  // There is no `recovery:delete` and no `collateral:delete` for the same
  // reason. An item taken in and no longer wanted is *released*, which is a
  // status with a date and an actor; a note written in error is corrected by
  // appending a correction. Both leave the original visible, which is the
  // whole point of a recovery file somebody will later be asked to justify.
  /** See the security recorded against a loan. */
  'collateral:view',
  /** Record security against a loan, and release or realise it. */
  'collateral:manage',
  /** See the recovery history and follow-ups on a loan. */
  'recovery:view',
  /** Record a recovery action, follow-up or promise to pay. */
  'recovery:record',

  // Phase 8. Reporting is split by *what the figures reveal*, not by which
  // screen they appear on. One `reports:view` would have meant that the person
  // who counts cash over the counter and the person who owns the business see
  // the same screens, and the first financial report shipped behind it would
  // have handed the portfolio's interest income to the counter.
  //
  // A reporting capability grants the reporting *surface*, never the rows: the
  // arrears report also needs `delinquency:view`, the collection report also
  // needs `payments:view`, and Row Level Security decides what comes back in
  // either case. So these three widen nobody's access to a record they could
  // not already open one at a time.
  //
  // There is no `reports:export` apart from viewing. A holder who may read a
  // report may take the CSV of exactly the rows it showed them; denying that
  // would be denying copy-and-paste rather than enforcing anything. What
  // export does need is the same check on the server, which the route
  // handlers perform.
  /** Open the operational reports: collections, today's list, arrears, grace. */
  'reports:view_operational',
  /** Open portfolio-wide reports: the loan register, cleared loans, penalties. */
  'reports:view_financial',
  /** Open the executive summary: interest and penalty collected, principal lent. */
  'reports:view_sensitive',

  // --- Phase 4A: agency banking and digital payments ----------------------
  //
  // The same maker-checker split the money-movement module uses, for the same
  // reason: verification is what posts an agency transaction to the ledger, so
  // whoever recorded it must not be the one who posts it. `agency:verify` is
  // therefore withheld from the Secretary/Treasurer exactly as
  // `transfers:approve` is, and the database enforces the stronger rule that
  // nobody verifies their own entry whatever role they hold.
  /** Record, edit and cancel draft agency transactions. Posts nothing. */
  'agency:write',
  /** Verify somebody else's agency transaction, which posts it to the ledger. */
  'agency:verify',
  /** Reverse a posted agency transaction dated today, by contra entries. */
  'agency:reverse',
  /** Reverse a posted agency transaction dated before today. */
  'agency:reverse_cross_day',
  /** Correct the provider reference on a posted transaction. No journal. */
  'agency:correct',
  /** Post commission settlements, payable remittances and float top-ups. */
  'agency:settlements',
  /**
   * Record a float purchase, sale or line-to-line transfer as pending.
   *
   * Moves no money: posting one requires `agency:settlements`, held by a
   * different person, and the maker-checker separation is a CHECK on
   * `agency_float_trades` rather than a hidden button. Decision OD-7 extends
   * the recording half to cashiers for exactly this reason — a float sale is
   * a cash payment to an external party with a fee the seller types, so one
   * person should not be able to complete it alone.
   */
  'agency:float_trade',
  /** Submit and approve cash-till and provider-float reconciliations. */
  'agency:reconcile',
  /** Create and edit providers, their transaction types and their float tills. */
  'agency:providers',
  /**
   * Write a reconciliation variance off to the over-and-short accounts.
   *
   * The Owner's alone. `agency:reconcile` records a count and certifies it;
   * moving the difference into the ledger is a separate act, because
   * otherwise a manager who miscounts can certify the miscount into the
   * books. A variance is always *recorded* without this capability — it is
   * only *written off* with it.
   */
  'agency:variance_adjustment',
  /**
   * Authorise a commission figure that differs from what the provider's
   * configured terms produce, against a reason and external evidence.
   *
   * The Owner's alone, and deliberately not the Manager's. Recognised
   * commission is income, so letting the officer who records a transaction
   * also decide what it earned would make the figure self-certifying. A
   * Manager still verifies the transaction; what they cannot do is move the
   * number. The database refuses anybody without this capability with
   * SQLSTATE 42501.
   */
  'agency:commission_exception',
  /** View agency transactions, balances, commission and settlement history. */
  'agency:reports',

  // --- Operational tasks 1, 3 and 5 ---------------------------------------
  /**
   * Approve a registered provider's commercial terms, its float facility, and
   * the decision to make it live.
   *
   * The Owner's alone, and separate from `agency:providers` on purpose.
   * `agency:providers` registers a partner and proposes what it pays;
   * this one confirms those terms against the signed agreement and authorizes
   * the provider to transact. The database refuses the profile that registered
   * the provider with SQLSTATE SD001, so bringing a partner live needs two
   * Owner/Administrator accounts — which is the control, not an accident.
   */
  'agency:provider_approval',
  /**
   * Register an agency provider, and propose or correct its commercial terms
   * while it is still provisional.
   *
   * The Manager's and the Owner's, by decision D4. Narrower than
   * `agency:providers` on purpose, and the audit that produced it is in
   * migration `20261204140000`: twelve functions require `agency:providers`
   * and only two of them are this proposal. The other ten create ledger
   * accounts, move a provider between float models, open and close agent
   * lines, and set the service ceiling and the high-value verification bar.
   *
   * `set_agency_service_limit()` is the one that decides the shape. It writes
   * `max_single_transaction`, which is what the posting engine refuses past,
   * and the Manager already holds `agency:write`, `agency:verify` and
   * `agency:verify_high_value`. One role that could both raise the ceiling and
   * record against it is not "preparing a provider registration".
   *
   * What this capability can reach is inert: `register_agency_provider()`
   * writes the row provisional and inactive, and
   * `revise_agency_provider_terms()` refuses a provider whose terms are
   * approved. Nothing may be posted against either until an Owner — not the
   * registrant — approves the terms, approves the facility and authorizes the
   * provider to transact.
   */
  'agency:provider_registration',
  /**
   * Verify an agency transaction above its service's approval threshold.
   *
   * The Manager's and the Owner's. The approved policy is an **independent
   * Manager or Owner** — the rule this business already approved for bank
   * deposits as Decision A rule 8, "a different authorized Manager or Owner
   * verifies clearance; no self-verification". It was implemented as
   * Owner-only first, which was a guess at an unresolved decision and the
   * wrong one: it leaves every large counter transaction waiting for one
   * person, and a threshold that is routinely worked around by splitting an
   * amount is not a control. Migration `20261122000100` corrected it.
   *
   * It stays a capability of its own rather than collapsing into
   * `agency:verify`, which has the same holders today, for three reasons:
   * the Owner can return to Owner-only by revoking one grant rather than
   * changing a posting path; a future role granted `agency:verify` does not
   * inherit above-threshold authority with it; and `verified_by` on an
   * above-threshold transaction is then a profile the database checked
   * against a named capability at the moment it posted.
   *
   * Enforced twice in the database: once in `verify_agency_transaction()`
   * for a clear refusal, and once by a trigger that reads the authority of
   * the verifier recorded on the row rather than the caller's.
   */
  'agency:verify_high_value',

  /** Read the register of capital the business was started and funded with. */
  'capital:view',
  /**
   * Record that capital has been introduced, with its evidence.
   *
   * Posts nothing. The journal is written by a second officer's verification,
   * because an equity credit is the least self-correcting entry this business
   * makes — a short till shows up at the next count, a wrong capital figure
   * shows up nowhere.
   */
  'capital:record',
  /**
   * Verify capital against its evidence, which posts it.
   *
   * The Owner's alone, and never one's own record: the database refuses that
   * with SQLSTATE SD001.
   */
  'capital:verify',
  /**
   * Reverse a posted capital funding.
   *
   * The Owner's alone, never the officer who verified it, and only while the
   * money is still in the account it landed in.
   */
  'capital:reverse',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export function isPermission(value: unknown): value is Permission {
  return typeof value === 'string' && (PERMISSIONS as readonly string[]).includes(value);
}

/**
 * Grants per role.
 *
 * Every role is listed explicitly — including an empty set, were one empty —
 * so that adding a role to `ROLE_KEYS` without deciding its grants is a type
 * error rather than a silent denial.
 *
 * ### Why the Manager's set stops where it does
 *
 * A Manager supervises lending operations and needs to see who works here, so
 * they hold `users:view`. They deliberately do **not** hold `users:create`,
 * `users:assign_role`, `users:disable` or `users:reset_password`: those are
 * the capabilities that would let a Manager promote themselves, manufacture an
 * Owner account, or lock the Owner out. Concentrating account administration
 * in one role is the point of having the role.
 *
 * `settings:update` and `audit:view` are Owner-only for the same reason — the
 * first changes the rates money is lent at, the second is the record of who
 * changed them.
 */
export const ROLE_PERMISSIONS: Readonly<Record<RoleKey, readonly Permission[]>> = {
  // A borrower reaches the portal and their own account. Nothing else. They
  // must never see the staff shell, other clients, or any administration.
  // A borrower reaches the portal and their own account. Nothing else.
  //
  // Note what is *not* here: `clients:view`. A borrower does read their own
  // client record, but through the identity clause in the RLS policy on
  // `public.clients`, which is keyed on their profile and grants exactly one
  // row. `clients:view` means "read the directory" everywhere else in the
  // system, and granting it here would mean exactly that.
  client: ['portal:view', 'account:view', 'account:update'],

  secretary_treasurer: [
    'fines:view',
    'fines:collect',
    'dashboard:view',
    'account:view',
    'account:update',
    'settings:view',

    // Whoever handles the cash has to be able to see where it is. Reading
    // the ledger is not an administrative privilege here; it is the thing a
    // treasurer is for.
    'branches:view',
    'ledger:view',

    // Phase 11. The treasurer is the person who physically moves the money,
    // so they record transfers, expenses, fees and the daily count. They
    // approve none of it: the threshold exists precisely so that a second
    // person sees anything large, and `reconciliation:approve` is what turns
    // a counted difference into a write-off.
    'transfers:view',
    'transfers:create',
    'expenses:view',
    'expenses:create',
    'income:view',
    'income:create',
    'reconciliation:view',
    'reconciliation:perform',

    // Decision A. The treasurer is the person who physically handles the
    // money, so they record what came in and take it to the bank. They
    // confirm neither: a receipt they recorded is confirmed by somebody else,
    // and the bank's clearance is verified by somebody else. That separation
    // is the whole of the control.
    'receipts:view',
    'deposits:view',
    'deposits:create',
    'products:view',

    // Customer registration and the operational client work around it: take
    // a new customer on, find them again, check their details, correct a
    // phone number, read the remarks left for them to act on.
    //
    // ## `clients:create` was withheld, and that was wrong
    //
    // Polytos Phase 2. Until now this role could not register a client, on the
    // reasoning that minting a client number is a Manager's act. The business
    // says otherwise, and the business is right: the Secretary/Treasurer *is*
    // the counter. They are the person a walk-in customer talks to, and
    // routine customer registration is the first thing that person does.
    //
    // Withholding it did not make the system safer. It made it unusable: the
    // role that meets customers could not take one on, so either a Manager sat
    // at the counter or a Manager's login was shared. The second is what
    // actually happens, and it destroys the attribution the restriction was
    // meant to protect.
    //
    // Registration is also not a decision. It records who somebody is. Every
    // act that *decides* something about them — status, blacklisting,
    // archiving, linking a login, reading their National Identification
    // Number, writing a remark that will weigh on a lending decision — stays
    // where it was. The registration form already renders without the National
    // Identification Number and document sections for a holder who lacks those
    // capabilities, so this grant widens the form by nothing.
    //
    // Deliberately still absent: `clients:status`, `clients:blacklist`,
    // `clients:archive`, `clients:documents`, `clients:view_nin`,
    // `clients:link_auth`, `clients:remarks_create`.
    'clients:view',
    'clients:create',
    'clients:update',
    'clients:remarks_view',

    // Polytos Phase 3. Giving a customer an online account, and helping them
    // back into it. The client's authorization names this role first:
    //
    //   > The Secretary/Treasurer, Manager and Owner must be able to create
    //   > customer logins within their authorized customer-registration
    //   > workflows.
    //
    // `clients:link_auth` is still absent, and the two are not the same act.
    // That one points an *existing* login at a client record and is the
    // general-purpose linkage; these two create and manage a login that can
    // only ever be a customer's. The role is a literal inside
    // `provision_client_portal_account()`, and every management path consults
    // `is_customer_login_profile()`, so neither capability reaches a staff
    // account — which is the line the authorization draws in terms.
    //
    // `clients:manage_login` goes to the counter and not only upwards, and
    // that is a decision rather than symmetry. A counter that can create an
    // account but cannot help the customer who comes back having forgotten
    // the password is F6 again: the work gets done on a borrowed Manager
    // login, and the attribution the restriction existed to protect is
    // destroyed.
    'clients:create_login',
    'clients:manage_login',

    // Polytos Phase 2. Guarantors, for the same reason and with the same
    // limit. The counter captures the person who is standing surety, corrects
    // their details, and attaches them to the borrower they came in with.
    //
    // `guarantors:link` is the attaching, and it is here because a guarantor
    // who is registered and attached to nobody is security on nothing — the
    // registration and the undertaking are one conversation at the counter.
    //
    // Deliberately absent: `guarantors:release`, which discharges a
    // guarantor's liability, and `guarantors:view_nin` and
    // `guarantors:documents`. Discharging is a Manager's decision for the same
    // reason this role does not approve loans.
    'guarantors:view',
    'guarantors:create',
    'guarantors:update',
    'guarantors:link',

    // Polytos Phase 2. Enrolment, for the same reason again. The counter
    // enrols a member, takes the registration fee and captures consent —
    // `record_membership_fee()`, `issue_consent_code()` and
    // `redeem_consent_code()` all read this capability, so the whole counter
    // conversation is one grant.
    //
    // This does not open member lending. The membership *policy* still gates
    // every member activity, `membership:manage_policies` is still the
    // Owner's alone, and an inactive configuration refuses enrolment with a
    // business explanation rather than an authorization error.
    //
    // Deliberately absent: `membership:manage_status` (moving a membership
    // between pending, active and suspended) and `membership:manage_policies`.
    'membership:view',
    'membership:create',

    // Polytos Phase 2. The counter takes money and prepares requests. It
    // decides nothing: a withdrawal it prepares is decided by somebody else,
    // which the posting function enforces rather than assuming.
    'savings:view',
    'savings:deposit',
    'savings:request_withdrawal',

    // Polytos Phase 3. The counter is the person a member asks "do I qualify
    // yet?" while paying in, and answering that is the whole point of a
    // qualification clock.
    'member_loans:view_eligibility',

    // Polytos Phase 4, decision D10. Preparing a member loan application is
    // counter work for the same reason preparing an ordinary one is: it
    // records a request and decides nothing. Phase 2 withheld it, and said
    // why — the module was closed on every database, so the capability would
    // have had nothing behind it and no way to test that it was correctly
    // bounded. Phase 4 owns the module and exercises the bound in a browser.
    //
    // There is no `member_loans:approve` to withhold alongside it: approval of
    // a member loan runs through `loans:approve`, which this role does not
    // hold. Every eligibility rule is enforced by
    // `assess_member_loan_eligibility()` and `create_member_loan_application()`
    // whoever the caller is, and on a database where the business has not
    // configured member lending this capability prepares nothing — which is
    // Phase 8's to change, not this one's.
    'member_loans:create',

    // Polytos Phase 4. The counter is the person a bereaved family walks up
    // to, so they open the claim and take the documents; they read the
    // register to answer "has my claim been decided?"; and they register
    // beneficiaries, because next of kin is collected at enrolment and at the
    // counter afterwards.
    //
    // They do not verify a beneficiary, do not assess, do not approve and do
    // not pay. And they hold `beneficiaries:view` but **not**
    // `membership:view_sensitive`: knowing that a member has a verified next
    // of kin is counter work; reading that person's telephone number and
    // identity reference is not.
    'beneficiaries:view',
    'beneficiaries:manage',
    'benefits:view',
    'benefits:claim',

    // Meetings are clerical work, and this is the role that does it.
    'meetings:view',
    'meetings:manage',

    // The business's own description of this role is that they record loan
    // details and amounts. So: everything up to asking for a decision, and
    // nothing that makes one.
    //
    // `loans:cancel_draft` is the one addition, and it is not a decision: it
    // abandons a draft nobody has acted on, which is how somebody undoes their
    // own typing. `loans:cancel` — taking back an approved loan — is still the
    // Owner's, and `cancel_loan()` enforces the difference rather than
    // trusting this list.
    'loans:view',
    'loans:create',
    'loans:update_draft',
    'loans:documents',
    'loans:submit',
    'loans:cancel_draft',

    // The Secretary/Treasurer collects the money, so the schedule is the
    // document they work from daily.
    'schedules:view',

    // Records what comes over the counter. Cannot unrecord it.
    'payments:view',
    'payments:create',

    // Chasing collections is this role's daily work.
    'delinquency:view',
    'penalties:view',
    'notifications:view',

    // Phase 14. The front office takes the item in and makes the calls, so it
    // records both. It does not hold `guarantors:release`: discharging a
    // guarantor's liability is a Manager's decision, for the reason this role
    // does not approve loans either.
    'collateral:view',
    'collateral:manage',
    'recovery:view',
    'recovery:record',

    // The collection sheet and the arrears list are this role's working
    // documents all day. Deliberately nothing beyond: portfolio-wide
    // outstanding, business-wide interest income and the executive summary are
    // not needed to take money over a counter, and §42 asks for that to be a
    // decision rather than an inheritance.
    'reports:view_operational',

    // Phase 4A. This role is the counter: it records the agency transaction
    // and reads its own day's work. It does not verify — not even somebody
    // else's — which is the same line already drawn at `transfers:approve`
    // and `expenses:approve`.
    'agency:write',
    // Decision OD-7: the counter may record a float purchase, sale or
    // line-to-line transfer. It posts nothing — a different holder of
    // agency:settlements verifies it, and the data layer refuses the same
    // person doing both.
    'agency:float_trade',
    'agency:reports',
  ],

  manager: [
    'meetings:excuse_review',
    'fines:view',
    'fines:assess',
    'fines:collect',
    'dashboard:view',
    'account:view',
    'account:update',
    'settings:view',
    'users:view',

    // A Manager runs a branch, so they may correct its details and its
    // manager, and read the money it holds. Opening a new branch is not
    // theirs: it is a commercial act with a cash float behind it.
    'branches:view',
    'branches:update',
    'ledger:view',

    // Phase 11. A Manager is the second pair of eyes on money movement, and
    // may also record it — the posting functions refuse an approval from the
    // person who asked, so holding both does not collapse the control.
    // `finance:settings` and `finance:accounts` are not theirs: changing a
    // threshold or adding an account would let a Manager widen what they may
    // approve without asking.
    'transfers:view',
    'transfers:create',
    'transfers:approve',
    'expenses:view',
    'expenses:create',
    'expenses:approve',
    'income:view',
    'income:create',
    'reconciliation:view',
    'reconciliation:perform',
    'reconciliation:approve',

    // Decision A. The Manager is the second person: they confirm the cash a
    // cashier recorded and verify what the bank did with a deposit. Reversing
    // a clearance is not theirs — that is the Owner's, and never the verifier.
    'receipts:view',
    'receipts:confirm',
    'deposits:view',
    'deposits:create',
    'deposits:verify',
    'products:view',

    // The Manager runs lending operations, so clients and guarantors are
    // theirs to register, correct and comment on.
    //
    // Two are withheld, both commercial rather than technical decisions.
    // `clients:blacklist` is the business permanently refusing to lend to
    // someone — the one status that is a standing judgement rather than an
    // operational state, and it should carry an Owner's name.
    // `clients:link_auth` decides who can sign in and see a client's data,
    // which is the same class of act as creating a staff account.
    //
    // Polytos Phase 3 adds the two narrow customer-login capabilities beside
    // it, and leaves `clients:link_auth` where it was. The distinction is the
    // breadth of the target: `clients:link_auth` can point any profile at any
    // client record, which is why it stays the Owner's; the Phase 3 pair can
    // only create a `client`-role login and can only act on a profile
    // `is_customer_login_profile()` admits.
    'clients:view',
    'clients:create',
    'clients:update',
    'clients:status',
    'clients:documents',
    'clients:view_nin',
    'clients:create_login',
    'clients:manage_login',
    'clients:remarks_view',
    'clients:remarks_create',
    'guarantors:view',
    'guarantors:create',
    'guarantors:update',
    'guarantors:documents',
    'guarantors:view_nin',
    'guarantors:link',
    'guarantors:release',
    // The counter registers a guarantor twice when a detail cannot be put
    // right on the first record; putting the two back together is the
    // Manager's, as merging two borrower files is the Owner's.
    'guarantors:merge',

    // Polytos Phase 1. The Manager runs membership operations as they run
    // lending operations. Not `membership:manage_policies`: see above.
    'membership:view',
    'membership:create',
    'membership:update',
    'membership:manage_status',

    // Polytos Phase 2. Supervises savings: may decide a withdrawal and may
    // pay one. Not `savings:reverse` — rewriting what the books say happened
    // is the Owner's, for the same reason `payments:reverse` is.
    'savings:view',
    'savings:deposit',
    'savings:request_withdrawal',
    'savings:approve_withdrawal',
    'savings:post_withdrawal',
    'savings:view_reports',

    // Polytos Phase 3. Runs member lending as they run lending. Approval is
    // still `loans:approve`, below.
    'member_loans:view_eligibility',
    'member_loans:create',

    // Polytos Phase 4. Supervises the programme: verifies beneficiary
    // records, assesses claims and pays approved ones.
    //
    // **Not** `benefits:approve`. That is the independent judgement above the
    // assessment, and granting a Manager both would make the separation
    // depend entirely on the function refusing them, with nothing behind it
    // if that refusal were ever relaxed. The structure and the function both
    // say it, which is why it holds.
    //
    // `membership:view_sensitive`, because an assessor has to look at who the
    // business is about to pay and a payer has to hand over the money.
    'beneficiaries:view',
    'beneficiaries:manage',
    'beneficiaries:verify',
    'membership:view_sensitive',
    'benefits:view',
    'benefits:claim',
    'benefits:assess',
    'benefits:pay',
    'meetings:view',
    'meetings:manage',

    // Reviews and approves, and may return a draft for correction.
    //
    // Deliberately **not** `loans:disburse`. A Manager also holds
    // `loans:create`, so granting disbursement as well would let one person
    // originate a loan, approve it and hand over the cash with nobody else
    // involved. Withholding it means the money is released by somebody who
    // did not approve it, which is the whole value of having two roles.
    //
    // Also not `loans:cancel`: cancelling an approved loan reverses a
    // decision, and the person who made it should not be the only one who can
    // unmake it.
    'loans:view',
    'loans:create',
    'loans:update_draft',
    'loans:documents',
    'loans:submit',
    'loans:approve',
    'loans:cancel_draft',
    'loans:view_sensitive',

    'schedules:view',

    // The same as the Secretary/Treasurer. A Manager approves loans; that
    // does not extend to withdrawing a payment a borrower holds a receipt for.
    'payments:view',
    'payments:create',

    'delinquency:view',
    'penalties:view',
    'notifications:view',

    'collateral:view',
    'collateral:manage',
    'recovery:view',
    'recovery:record',

    // Supervising lending is not possible without seeing the book: what is
    // outstanding, what is late, what has been charged. Still not
    // `reports:view_sensitive` — what the business *earns* is the Owner's
    // figure, and a Manager needs none of it to chase a payment or approve a
    // loan.
    'reports:view_operational',
    'reports:view_financial',

    // Phase 4A. The Manager is the checker for agency work: they verify what
    // the counter recorded, reverse the current day's mistakes, settle with
    // providers and approve a reconciliation. Two are withheld. Reopening a
    // closed day (`agency:reverse_cross_day`) and defining the providers
    // themselves (`agency:providers`) are the Owner's.
    //
    // Phase 6 decision D4 adds the third thing a Manager may now do:
    // `agency:provider_registration`, which proposes a provider and proposes
    // what it pays. Not `agency:providers`, which would have carried the
    // service ceiling with it — see the capability's own note.
    'agency:write',
    'agency:verify',
    'agency:reverse',
    'agency:correct',
    'agency:settlements',
    'agency:reconcile',
    'agency:float_trade',
    'agency:reports',

    'agency:provider_registration',

    // The approved threshold policy: an independent Manager or Owner, never
    // the officer who recorded the transaction. See the capability's note.
    'agency:verify_high_value',

    // Operational task 3. A Manager records what the evidence says about
    // capital arriving and can read the register. They verify none of it:
    // `capital:verify` and `capital:reverse` are the Owner's, because the
    // business's own capital structure is not front- or middle-office work.
    'capital:view',
    'capital:record',
  ],

  owner_admin: [
    'membership_policy:manage',
    'meetings:excuse_review',
    'fines:view',
    'fines:assess',
    'fines:collect',
    'fines:reverse',
    'dashboard:view',
    'account:view',
    'account:update',
    'settings:view',
    'settings:update',
    'users:view',

    'branches:view',
    'branches:create',
    'branches:update',
    'ledger:view',
    'ledger:post',

    'transfers:view',
    'transfers:create',
    'transfers:approve',
    'expenses:view',
    'expenses:create',
    'expenses:approve',
    'income:view',
    'income:create',
    'reconciliation:view',
    'reconciliation:perform',
    'reconciliation:approve',
    'finance:settings',
    'finance:accounts',

    // Decision A. Everything the Manager holds, and the one act reserved to
    // the Owner: unwinding a clearance that has already been verified.
    'receipts:view',
    'receipts:confirm',
    'deposits:view',
    'deposits:create',
    'deposits:verify',
    'deposits:reverse',
    'products:view',
    'products:manage',
    // Phase 13. The words a guarantor signs.
    'guarantor_terms:manage',

    'users:create',
    'users:update',
    'users:disable',
    'users:assign_role',
    'users:reset_password',
    'audit:view',

    'clients:view',
    'clients:create',
    'clients:update',
    'clients:status',
    'clients:blacklist',
    'clients:archive',
    'clients:merge',
    'clients:documents',
    'clients:view_nin',
    'clients:link_auth',
    'clients:create_login',
    'clients:manage_login',
    'clients:remarks_view',
    'clients:remarks_create',
    'guarantors:view',
    'guarantors:create',
    'guarantors:update',
    'guarantors:documents',
    'guarantors:view_nin',
    'guarantors:link',
    'guarantors:release',
    'guarantors:merge',

    'membership:view',
    'membership:create',
    'membership:update',
    'membership:manage_status',
    'membership:carry_over',
    'membership:manage_policies',

    'savings:view',
    'savings:deposit',
    'savings:request_withdrawal',
    'savings:approve_withdrawal',
    'savings:post_withdrawal',
    'savings:reverse',
    'savings:view_reports',

    'member_loans:view_eligibility',
    'member_loans:create',

    'beneficiaries:view',
    'beneficiaries:manage',
    'beneficiaries:verify',
    'membership:view_sensitive',

    // Every benefit stage, including both halves of the control. The
    // function-level refusal is what stops the Owner being the assessor and
    // the approver of one claim — and that, rather than withholding a key, is
    // the only arrangement that works in a business this size.
    'benefits:view',
    'benefits:claim',
    'benefits:assess',
    'benefits:approve',
    'benefits:pay',

    'meetings:view',
    'meetings:manage',

    'loans:view',
    'loans:create',
    'loans:update_draft',
    'loans:documents',
    'loans:submit',
    'loans:approve',
    'loans:disburse',
    'loans:cancel',
    'loans:cancel_draft',
    'loans:view_sensitive',
    'loans:approve_total_variance',
    'loans:restate',
    'loans:take_on',

    'schedules:view',

    'payments:view',
    'payments:create',
    'payments:reverse',

    'delinquency:view',
    'penalties:view',
    'notifications:view',

    'collateral:view',
    'collateral:manage',
    'recovery:view',
    'recovery:record',

    'reports:view_operational',
    'reports:view_financial',
    'reports:view_sensitive',

    // Phase 4A. Everything the Manager holds, plus the two that are the
    // Owner's alone: reopening a day that has closed, and deciding which
    // providers the business acts for and on what commission terms.
    'agency:write',
    'agency:verify',
    'agency:reverse',
    'agency:reverse_cross_day',
    'agency:correct',
    'agency:settlements',
    'agency:float_trade',
    'agency:reconcile',
    'agency:providers',
    'agency:provider_registration',
    'agency:provider_approval',
    'agency:verify_high_value',
    'agency:commission_exception',
    'agency:variance_adjustment',
    'agency:reports',

    // Operational task 3.
    'capital:view',
    'capital:record',
    'capital:verify',
    'capital:reverse',
  ],
} as const;

/**
 * Does any of these roles grant `permission`?
 *
 * Fails closed: no roles, an unknown role, or an ungranted permission all
 * return `false`.
 */
export function can(roles: readonly RoleKey[], permission: Permission): boolean {
  return roles.some((role) => ROLE_PERMISSIONS[role]?.includes(permission) === true);
}

/** Every permission these roles grant between them, deduplicated. */
export function permissionsFor(roles: readonly RoleKey[]): readonly Permission[] {
  const granted = new Set<Permission>();
  for (const role of roles) {
    for (const permission of ROLE_PERMISSIONS[role] ?? []) granted.add(permission);
  }
  return [...granted];
}

/** Do these roles grant every one of `permissions`? */
export function canAll(
  roles: readonly RoleKey[],
  permissions: readonly Permission[],
): boolean {
  return permissions.every((permission) => can(roles, permission));
}

/** Do these roles grant at least one of `permissions`? */
export function canAny(
  roles: readonly RoleKey[],
  permissions: readonly Permission[],
): boolean {
  return permissions.some((permission) => can(roles, permission));
}

/**
 * Exhaustiveness guard, evaluated at module load.
 *
 * If a role is added to `ROLE_KEYS` without an entry in `ROLE_PERMISSIONS`,
 * the `Record<RoleKey, …>` type already fails to compile. This runtime check
 * covers the reverse direction and the case of types being bypassed.
 */
const missingRoles = ROLE_KEYS.filter((role) => ROLE_PERMISSIONS[role] === undefined);
if (missingRoles.length > 0) {
  throw new Error(
    `ROLE_PERMISSIONS is missing an entry for: ${missingRoles.join(', ')}. Every role must declare its grants, even if empty.`,
  );
}

/**
 * Flattened `(role, permission)` pairs, sorted deterministically.
 *
 * This is the shape seeded into `public.role_permissions`, and the shape a
 * database test compares against. Keeping the projection here means the
 * migration and the test read from one definition.
 */
export function rolePermissionPairs(): readonly {
  role: RoleKey;
  permission: Permission;
}[] {
  return ROLE_KEYS.flatMap((role) =>
    [...ROLE_PERMISSIONS[role]].sort().map((permission) => ({ role, permission })),
  ).sort((a, b) =>
    a.role === b.role
      ? a.permission.localeCompare(b.permission)
      : a.role.localeCompare(b.role),
  );
}

/**
 * Which roles hold this capability, in ascending order of authority.
 *
 * Polytos Phase 2. Written for the refusal page: telling somebody "you cannot
 * do this" is half an answer, and "a Manager or an Owner/Administrator can"
 * is the other half. Deriving it from the matrix rather than writing the
 * sentence by hand means the explanation cannot go stale when a grant moves —
 * which is exactly what happened to the Secretary/Treasurer's own role
 * description, left saying it registers clients for as long as it could not.
 */
export function rolesHolding(permission: Permission): readonly RoleKey[] {
  return ROLE_KEYS.filter((role) => ROLE_PERMISSIONS[role].includes(permission));
}

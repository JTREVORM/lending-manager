/**
 * Centralised application configuration.
 *
 * These are *build-time* constants: identity, locale and conventions that the
 * application needs before it can talk to the database. Anything the business
 * must be able to change at runtime (company name, interest rates, loan
 * limits) lives in the database instead — see `config/defaults.ts` for the
 * fallbacks used when the database has not been read yet.
 *
 * Rule of thumb: if the Owner/Admin should be able to edit it from a screen,
 * it does not belong in this file.
 */

/**
 * Working application name.
 *
 * TEMPORARY: the client's company registration is still in progress. The
 * authoritative, user-facing company name is `company_settings.company_name`
 * in the database and is read through `lib/data/company.ts`. This constant is
 * only the fallback used before/if that row is unavailable, plus the name of
 * the software itself.
 */
export const APP_NAME = 'Money Lending Management System' as const;

/** Short form used in tight spaces (mobile header, PWA name later). */
export const APP_SHORT_NAME = 'Lending Manager' as const;

/**
 * The build's version, inlined by `next.config.ts` from `package.json`.
 *
 * Shown on the Settings page and reported by `/api/health`, so what a person
 * reads on a screen and what a monitor reads over HTTP are the same string.
 * Falls back to `0.0.0` rather than throwing: a missing version number is not
 * a reason to refuse to render a page.
 */
export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? '0.0.0';

export const APP_DESCRIPTION =
  'Loan, repayment and client management for a Ugandan money lending business.' as const;

/** ISO 4217 currency code. The business operates exclusively in Ugandan shillings. */
export const DEFAULT_CURRENCY_CODE = 'UGX' as const;

/** BCP 47 locale used for number and date formatting. */
export const DEFAULT_LOCALE = 'en-UG' as const;

/**
 * IANA timezone of the business.
 *
 * All timestamps are stored in UTC (`timestamptz`); this is the zone used to
 * render them and to decide what "today" means for business purposes such as
 * reference-number year rollover and (in later phases) repayment due dates.
 */
export const BUSINESS_TIMEZONE = 'Africa/Kampala' as const;

/** Deployment environments the application understands. */
export const APP_ENVIRONMENTS = ['development', 'test', 'staging', 'production'] as const;
export type AppEnvironment = (typeof APP_ENVIRONMENTS)[number];

/** Log levels, ordered from most to least verbose. */
export const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

/**
 * Delivery phase of this codebase. Used by the UI to label functionality that
 * is deliberately not built yet, so staff are never shown a dead control.
 */
export const CURRENT_PHASE = 15 as const;

/** Canonical route paths, so links are never hand-typed across the codebase. */
export const ROUTES = {
  /** Public. The only route an anonymous visitor may reach. */
  login: '/login',

  /** Staff shell. */
  dashboard: '/',
  clients: '/clients',
  loans: '/loans',
  payments: '/payments',
  overdue: '/overdue',
  reports: '/reports',

  /**
   * Phase 14. Debt & Security.
   *
   * `/overdue` stays what it was — the arrears worklist a collections officer
   * opens every morning — and `/recovery` is the hub above it: aging, risk,
   * the chase, the promises and the security. Two routes rather than one
   * because they answer different questions, and the morning list should not
   * have to load a portfolio summary to show itself.
   */
  recovery: '/recovery',
  collectionSummary: '/payments/summary',
  guarantorRegister: '/guarantors/register',

  /**
   * Phase 15. The notification stream.
   *
   * Its own route rather than a panel only: the bell holds the five most
   * recent unread, which is what somebody standing at the counter needs, and
   * everything else — the history, the filters, marking a batch read — is a
   * screen.
   */
  notifications: '/notifications',

  /**
   * Polytos Phase 1. Membership.
   *
   * `/membership`, singular, because the section is the programme rather
   * than a bag of member records — the same reading that makes `/finance`
   * singular and `/clients` plural. The register lives at the root of it,
   * a membership record at `/membership/{id}`, and the read-only policy at
   * `/membership/policies`.
   *
   * Its own capability prefix, `membership:view`, rather than borrowing
   * `clients:view`: the defect Phases 3, 6 and 8 each found once was a
   * placeholder route left behind a broad capability after the real screen
   * landed.
   */
  membership: '/membership',

  /**
   * Polytos Phase 8. Membership Settings — where the programme is configured.
   *
   * One screen, five sections, one Save per section. It replaces the policy
   * drafting, approval, activation and transition screens for every ordinary
   * purpose, because the brief calls those *"internal implementation
   * concepts, not appropriate daily business workflows"*.
   *
   * It sits under `/membership` rather than `/settings` for the reason the
   * programme has its own section at all: `settings:view` is the capability
   * for the company's lending configuration, and the membership programme is
   * governed by `membership:view` to read and `membership_policy:manage` to
   * change. A Secretary/Treasurer holds the first and not the second, and the
   * page is built so that they see the configuration and no control that
   * would change it.
   */
  membershipSettings: '/membership/settings',

  /**
   * The configuration history, read-only.
   *
   * Every version of the programme's terms, with the exact interval each was
   * in force for and who approved it. Kept — and kept at the path it has
   * always had — because a superseded version is not history to be hidden: it
   * is what priced every loan approved under it, what every claim recorded
   * under it is assessed against, what each month of savings was judged by,
   * and the terms each member joined under. §12 of the Phase 8 brief asks
   * that historical configuration records and authorized audit access be
   * preserved, and this is where they are.
   *
   * What it no longer carries is any control that drafts, approves, activates
   * or transitions. Those are the workflow the phase removed.
   */
  membershipPolicies: '/membership/policies',

  /**
   * Polytos Phase 2. Enrolment and savings.
   *
   * Enrolment sits under `/membership` because it is how a client becomes a
   * member — the act belongs to the programme, not to the savings book.
   *
   * Savings get their own section rather than a tab on the membership record,
   * because the work is a register: a counter spends its day moving between
   * accounts taking deposits, and a path that required picking a member first
   * would make the common case the slow one. The withdrawal queue is a screen
   * of its own for the same reason — it is a Manager's list of decisions, not
   * a detail of any one member.
   */
  enrolMember: '/membership/enrol',

  /**
   * Polytos Phase 22. Registering somebody who was never a borrower.
   *
   * A sibling of `/membership/enrol` rather than a mode of it. Enrolment
   * starts by choosing a client the register already holds, and this starts
   * with a person who is not in it — so the first screen of each is a
   * different screen, and a single route would have had to guess which one
   * the officer wanted.
   */
  registerMember: '/membership/register',
  savings: '/savings',
  savingsWithdrawals: '/savings/withdrawals',

  /**
   * Polytos Phase 3. Member lending.
   *
   * Its own section rather than a filter on `/loans`, and the reason is the
   * same one that gave savings a section: the work is different. `/loans` is
   * the whole book, read by a loan officer; this is the membership
   * programme's lending position, read beside the savings it is secured
   * against, and it carries a register of *members* — who qualifies, and what
   * their savings support — which has no place in a list of loans.
   *
   * A member loan itself is **not** here. It is a row in `loans`, so it opens
   * at `/loans/{id}` like every other loan, with a member panel on it. A
   * second detail screen would be a second set of controls over one
   * agreement.
   *
   * `member_loans:view_eligibility` by prefix, not `loans:view`: what this
   * section discloses is a lending offer — how much the business will put in
   * a named person's hands — which is commercially sensitive in a way the
   * loan book is not.
   */
  memberLoans: '/member-loans',
  newMemberLoan: '/member-loans/new',

  /**
   * Polytos Phase 4. Benefits, beneficiaries and meetings.
   *
   * `/benefits` is the section, singular, for the reason `/finance` is: it is
   * the programme's promise rather than a bag of claim records. The dashboard
   * lives at its root, the register at `/benefits/claims`, and a claim opens
   * at `/benefits/claims/{id}`.
   *
   * ## Why the approval queue and the payment queue are their own routes
   *
   * They are different people's work, and each is guarded by the capability
   * that does it. A Manager assesses and pays; an Owner approves. Making
   * either a filter on the register would put a Manager one tap from a screen
   * the route guard refuses them — which savings learned with its withdrawal
   * queue, and the answer is the same: a route per act, offered only to the
   * people who hold it.
   *
   * ## Why beneficiaries are a route and not only a panel
   *
   * They are both. The panel on the membership profile is where a beneficiary
   * is registered, because next of kin is a fact about a member. The register
   * at `/beneficiaries` exists for the opposite question — *which* members
   * have an unverified record — and that one has no membership to hang off.
   * An unverified beneficiary is a bereavement benefit that cannot be paid,
   * and nobody discovers that at a convenient moment.
   *
   * ## Meetings
   *
   * Its own section rather than entries under Membership, for the reason
   * savings got one: the work is different. A meeting is a date, a register
   * and a set of minutes, read by whoever is clerking — not a view of any one
   * member.
   */
  benefits: '/benefits',
  benefitClaims: '/benefits/claims',
  newBenefitClaim: '/benefits/claims/new',
  benefitApprovals: '/benefits/approvals',
  benefitPayments: '/benefits/payments',
  benefitReports: '/benefits/reports',
  beneficiaries: '/beneficiaries',
  meetings: '/meetings',
  newMeeting: '/meetings/new',

  /** Phase 11. Money that is not a loan: transfers, expenses, fees, counts. */
  finance: '/finance',
  transfers: '/finance/transfers',
  newTransfer: '/finance/transfers/new',
  expenses: '/finance/expenses',
  newExpense: '/finance/expenses/new',
  otherIncome: '/finance/income',
  newIncome: '/finance/income/new',
  reconciliation: '/finance/reconciliation',
  /** Decision A. Cash recorded as received, awaiting a second officer. */
  receipts: '/finance/receipts',
  /** Decision A. Cash taken to the bank, and what the bank did with it. */
  deposits: '/finance/deposits',
  newReconciliation: '/finance/reconciliation/new',
  /**
   * Operational task 3. The money the business was started and funded with.
   *
   * Under `/finance` rather than in settings, because it is accounting: an
   * equity contribution and a bank loan each post a journal entry, and the
   * register is read beside the trial balance it explains.
   */
  capital: '/finance/capital',
  // No `newCapitalFunding`. There is no `/finance/capital/new` page and there
  // never was: capital is recorded on the register screen itself. The constant
  // existed, pointed at nothing, was referenced nowhere in the application,
  // and was removed in Phase 9 — it could only ever have sent somebody to a
  // 404.
  ledger: '/finance/ledger',

  /**
   * Phase 4D. Agency banking and digital payments.
   *
   * Its own section rather than a corner of `/finance`, because it is a
   * different business: the money belongs to a provider or a customer until
   * it is settled, and the people who run a counter all day should not have
   * to walk through the company's own cash book to reach it. The accounting
   * still lands in the same ledger, which is why every screen here reads the
   * Phase 4C views rather than totalling anything itself.
   */
  agency: '/agency',
  agencyRecord: '/agency/record',
  agencyPending: '/agency/pending',
  agencyHistory: '/agency/history',
  agencyFloat: '/agency/float',
  agencyReplenish: '/agency/float/replenish',
  agencyCommission: '/agency/commission',
  agencyPayables: '/agency/payables',
  agencyCashCount: '/agency/reconciliation/cash',
  agencyFloatCount: '/agency/reconciliation/float',
  agencyReports: '/agency/reports',
  agencyExceptions: '/agency/exceptions',
  agencyProviders: '/agency/providers',
  /**
   * Phase 7, F16. The provider category register.
   *
   * Deliberately not a `?section=` of `/agency/providers`. A category is not
   * a provider: it is the accounting classification a provider is registered
   * *into*, it decides which of the two Agency modules that provider's
   * transactions are reported under, and configuring one is the Owner's
   * (`agency:providers`) where registering a provider is now also the
   * Manager's (`agency:provider_registration`). Two authorities on one
   * screen would mean a screen the Manager reaches and half of which refuses
   * them, which is the Phase 1 defect.
   */
  agencyCategories: '/agency/categories',
  /**
   * Phase 4E. The Mobile Money screens.
   *
   * `/agency/money` is the provider-and-line view of the same postings the
   * rest of the module already shows: it reads the Phase 4E views and adds
   * the float trades, the per-line commission and the statement
   * reconciliations. It is deliberately not a second transaction counter —
   * a deposit or a withdrawal is still recorded at `/agency/record`, by the
   * engine that was already there.
   *
   * `/agency/lines` is the Owner's administration of the lines themselves:
   * opening one, correcting its identifiers, suspending it, closing it, and
   * the two commercial controls (the transaction ceiling and where the
   * commission figure comes from). It needs `agency:providers`, the same
   * capability as the provider register, because that is what it is — the
   * configuration behind the counter rather than the counter.
   */
  agencyMoney: '/agency/money',
  agencyLines: '/agency/lines',
  /**
   * The Agency redesign. Agent Banking as its own branch of the module.
   *
   * The client's confirmed requirements put Agent Banking and Mobile Money in
   * two separate operational modules, and the schema has carried that
   * distinction since Phase 4A in `agency_service_providers.category`. What
   * was missing was anywhere to stand: a bank had no overview, no register of
   * its agent accounts and no page for one account, so "Stanbic's agent
   * accounts" was a question the application could not answer even though the
   * rows were there.
   *
   * `/agency/banking` is that branch. It is **not** a second counter — a
   * customer deposit or withdrawal is still recorded at `/agency/record`, on
   * the Phase 4B engine — and it is not a second reporting pipeline. It is the
   * place a bank, its agent accounts and one account's own position are read.
   *
   * The two deeper routes are dynamic on purpose: `[providerCode]` is a
   * provider's own code and `[accountId]` an agent account's id, so a bank
   * registered next year appears with no code change. Nothing here names
   * STANBIC.
   */
  agencyBanking: '/agency/banking',
  agencyBankingAccounts: '/agency/banking/accounts',
  /**
   * The Agency redesign. Two operations the module could not perform.
   *
   * `/agency/cash-banking` is client Rule 5: an agent banking collected
   * physical cash into the company's own bank account, which is a movement
   * from Cash at Hand to a bank account and is none of a customer deposit, a
   * float top-up or revenue. It had no screen and no posting path before, and
   * the three ways it might have been recorded instead each misclassified it.
   *
   * `/agency/transfers` is the register and the form for moving float and
   * cash between authorised accounts — the Phase 4E float trades, which had a
   * posting engine, a maker-checker control and a register component but only
   * appeared inside one provider's Mobile Money screen. A transfer between a
   * bank agent account and another is the same operation, so it gets a place
   * of its own rather than a second implementation.
   */
  /**
   * The Agency redesign. One agent account or agent line, in detail.
   *
   * Deliberately **not** two routes. A bank calls it an agent account and a
   * Mobile Money network calls it a line, but in the database they are one
   * row of `agency_provider_float_accounts` with one ledger account of its
   * own, and the per-account figures a supervisor asks for — float, today's
   * deposits and withdrawals, today's commission, what is pending, what is
   * unreconciled — come from one view for both. Two detail pages would be two
   * sets of figures that could disagree with each other and with the ledger.
   *
   * So the route is keyed on the account alone. Which module a reader came
   * from is a fact about the page's own breadcrumb, not about the account.
   */
  agencyAccounts: '/agency/accounts',
  agencyCashBanking: '/agency/cash-banking',
  agencyTransfers: '/agency/transfers',
  /**
   * The Owner's decision 2, client Rule 6. Who may operate which agent
   * account.
   *
   * One route for both modules, for the reason `agencyAccounts` gives: a bank
   * agent account and a Mobile Money line are one row, so an employee's
   * authorisations are one list rather than two that could disagree. It is
   * also the screen that answers the question an audit actually asks — not
   * "what may this person do", which is the role, but "who was authorised on
   * this account on the day that transaction posted", which is the roster.
   *
   * Not under `/users`. A role is an employee's standing in the company and
   * belongs with the employee; an account mandate is a fact about the account,
   * is granted and withdrawn by whoever runs the agency business, and in a
   * bank's own paperwork sits with the account rather than with the staff
   * file.
   */
  agencyStaffing: '/agency/staffing',
  /**
   * Phase 18. The trial balance.
   *
   * Under `/finance` rather than `/reports`, which is where a treasurer looks
   * for it and what the brief asked for. It is nonetheless a document: the
   * export route beside it reuses the reporting pipeline's fields, CSV writer
   * and letterheaded PDF renderer, so the file it produces is the same shape
   * as every other statement this system issues.
   *
   * `ledger:view` by prefix, the same capability as the general ledger it
   * aggregates — and the right one, because a trial balance says nothing the
   * ledger does not.
   */
  trialBalance: '/finance/trial-balance',

  settings: '/settings',
  /**
   * Phase 12. Loan products have their own screens under `/settings`.
   *
   * Only these two, deliberately. The other six subjects the settings module
   * covers — company, lending rules, guarantor rules, finance, branches and
   * references — are sections of `/settings` itself, because each is a single
   * form or a single list and seven routes would be six redirects and a
   * breadcrumb. Products are different: a list, a create form and an edit
   * form, read by roles that hold `products:view` and no `settings:view`.
   */
  loanProducts: '/settings/products',
  newLoanProduct: '/settings/products/new',
  /**
   * Phase 7, F17. The cash-kind and payment-channel registers.
   *
   * Its own route for the reason products have one: a list, a register form,
   * a revision form and an audit trail is not a section of a page. And it is
   * under `/settings` rather than `/finance` because it is configuration —
   * what the business calls its accounts and which channels it takes money
   * through — rather than accounting: nothing on it posts a journal entry.
   *
   * Read on `finance:settings`, the same capability the seven database
   * functions require, so the screen and the database refuse the same people.
   */
  paymentRegistries: '/settings/payments',

  /**
   * The Owner's corrections.
   *
   * Two routes, each keyed on what it acts on rather than gathered into a
   * "corrections" section. `/loans/existing` registers an agreement made
   * outside this system, which is a kind of lending and belongs with the loan
   * book. `/clients/duplicates` is the merge worklist, which is a fact about
   * client records and belongs with them. Correcting one misstated agreement
   * has no route of its own at all: it opens at `/loans/{id}/correct`, beside
   * `/loans/{id}/edit`, because it is a thing done to one loan and a reader
   * must arrive at it from the loan they are correcting.
   *
   * Both sit above their parent in the prefix map, so `loans:take_on` and
   * `clients:merge` guard them rather than `loans:view` and `clients:view`.
   * The capabilities are the Owner's alone; the database re-checks each one.
   */
  registerExistingLoan: '/loans/existing',
  clientDuplicates: '/clients/duplicates',

  /**
   * The same thing for guarantors, and above `/guarantors` in the prefix map
   * so `guarantors:merge` guards it rather than `guarantors:view`.
   */
  guarantorDuplicates: '/guarantors/duplicates',

  users: '/users',
  audit: '/audit',
  guarantors: '/guarantors',

  /** Phase 9. Shown by the service worker when there is no network. */
  offline: '/offline',

  /**
   * Phase 9. Liveness and readiness for whatever is watching the deployment.
   * Public, and says as little as a monitor can work with.
   */
  health: '/api/health',

  /** Every signed-in user, whatever their role. */
  account: '/account',
  changePassword: '/account/password',

  /**
   * Where a refused request lands, instead of silently back on the dashboard.
   *
   * Polytos Phase 2. Reachable by anybody with a session — it must be, or a
   * refusal would itself be refused and the redirect would loop. It carries no
   * business data: the path that was refused, which roles may perform it, and
   * what to do about it.
   */
  noAccess: '/no-access',

  /** Borrowers. */
  portal: '/portal',

  /**
   * Polytos Phase 3. The customer portal's own sections.
   *
   * Every one of these sits under the `/portal` prefix, which
   * `lib/auth/routing.ts` already guards with `portal:view` — the prefix map
   * is a longest-prefix match, so a section added here is protected the
   * moment it exists and cannot be reached by a reader who is not a
   * customer. No routing change was needed for any of them, and that is why
   * the portal was split into routes rather than into tabs on one page: a tab
   * is not a destination a person can be sent to, bookmark, or return to.
   *
   * The three membership sections are **not** gated by a capability, because
   * membership is data rather than a role — see `lib/data/portal.ts`. They are
   * absent from the menu for a customer who is not a member, and the
   * self-clauses in the policies are what refuse the data to one who types
   * the path anyway.
   */
  portalLoans: '/portal/loans',
  portalRepayments: '/portal/repayments',
  portalStatements: '/portal/statements',
  portalSavings: '/portal/savings',
  portalMembership: '/portal/membership',
  portalBenefits: '/portal/benefits',
  portalNotifications: '/portal/notifications',
  /**
   * The customer's own profile, inside the portal rather than at `/account`.
   *
   * `/account` renders in the staff frame, so a customer opening it lost the
   * portal menu entirely. §9 lists My Profile as a portal section and
   * requires customer navigation to stay separate from staff navigation;
   * `/account` is left exactly as it was, for staff.
   */
  portalProfile: '/portal/profile',
} as const;

export type RouteKey = keyof typeof ROUTES;

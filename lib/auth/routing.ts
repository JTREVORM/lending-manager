/**
 * Which capability each route requires, and where each role lands.
 *
 * ## Why this is a pure module
 *
 * It is imported by the proxy (which runs before any database call), by server
 * layouts (which enforce it), and by the navigation component in the browser
 * (which uses it to decide what to show). A single declarative table keeps
 * those three in agreement — the common failure is a menu that hides a link
 * while the route behind it stays reachable, and that cannot happen when both
 * read the same map.
 *
 * Nothing here is a security control on its own. It is the map that the
 * server-side guard enforces and that Row Level Security backstops.
 */

import { ROUTES } from '@/config/app';
import { originalPath } from '@/lib/architecture/navigation';
import type { Permission } from '@/lib/permissions';

/**
 * Routes reachable without a session.
 *
 * Everything not listed requires authentication. Fail-closed: a route added
 * without being considered is protected by default, which is the safe
 * direction for the mistake to go.
 */
export const PUBLIC_ROUTE_PREFIXES: readonly string[] = [
  ROUTES.login,
  // Phase 9. The installable-application surface, which is reached before
  // there is a session and must stay reachable when there is no network.
  //
  // None of it carries anything private: the manifest holds the software's
  // own name and icons, and the offline page deliberately shows no figures at
  // all. Redirecting them to sign-in would mean the service worker precaches
  // a sign-in page as its offline fallback, and an offline borrower would be
  // told to log in rather than told the figures are unavailable.
  ROUTES.offline,
  // Phase 9. The health endpoint, which a monitor reaches with no session.
  //
  // Reachable, and deliberately uninformative: it reports whether the process
  // is up, whether the database answers, and which build is running. Not the
  // database's host, not the schema version, not a row count, not a reason for
  // a failure. A health check is the easiest thing on a deployment to probe,
  // so what it says is said to everybody.
  ROUTES.health,
];

/**
 * The capability each protected route requires.
 *
 * Longest prefix wins, so `/account/password` can differ from `/account`.
 */
const ROUTE_PERMISSIONS: readonly {
  readonly prefix: string;
  readonly permission: Permission;
}[] = [
  // Polytos Phase 2. The explanation a refused request lands on. `account:view`
  // is held by every role including `client`, so anybody with a session can
  // read why they were refused. It must stay the loosest capability in this
  // table: if the refusal page could itself be refused, `guardPage` would
  // redirect to it, be refused, and redirect to it again.
  { prefix: ROUTES.noAccess, permission: 'account:view' },
  { prefix: ROUTES.users, permission: 'users:view' },
  { prefix: ROUTES.audit, permission: 'audit:view' },
  // Phase 12. Longest prefix wins, so the product routes are listed before
  // `/settings` itself. `products:view` is deliberately *not* the same
  // capability: a Secretary/Treasurer may read the products — they have to,
  // to answer "what rate is a Salary Loan" — but holds no `settings:view`
  // and must not reach the company record or the finance thresholds.
  { prefix: ROUTES.loanProducts, permission: 'products:view' },
  // Phase 7, F17. The payment-method and cash-account registers are the
  // Owner's, so this prefix sits above the `/settings` one — the match is
  // longest-prefix-first, which is what makes a narrower child route possible
  // at all. `finance:settings` rather than `settings:view` because that is
  // what the seven database functions behind the screen require, and a
  // Manager who could open it on `settings:view` would meet a refusal on
  // every form instead of being told at the door.
  { prefix: ROUTES.paymentRegistries, permission: 'finance:settings' },
  { prefix: ROUTES.settings, permission: 'settings:view' },
  // The merge worklist, above `/clients` so the narrower capability wins. A
  // reader with `clients:view` sees two records of one borrower on the
  // directory; deciding that they are one person, and which number survives,
  // is `clients:merge` and is the Owner's.
  { prefix: ROUTES.clientDuplicates, permission: 'clients:merge' },
  { prefix: ROUTES.clients, permission: 'clients:view' },
  // Polytos Phase 8. The longer prefix first. `/membership/policies` was the
  // policy register at `membership:view`, on the Phase 1 reasoning that
  // reading the registration fee and the savings minimum is ordinary counter
  // work. It is — and it is no longer what this route is for.
  //
  // The figures a clerk needs are on `/membership/settings`, which every
  // holder of `membership:view` reads (read-only unless they can manage), and
  // the terms governing one member are on that member's own record. What is
  // left here is the configuration register: every set of terms the business
  // has had, the exact interval each governed, and which officer approved it.
  // That is management and audit material, so it takes the capability that
  // changes the configuration.
  // Polytos Phase 8. The two retired workflow routes, ahead of the register
  // they sit under, because all either one does now is redirect to
  // Membership Settings. Longest prefix wins, so these are matched first.
  //
  // They are listed at `membership:view` — the floor for the whole membership
  // surface — rather than inheriting `membership_policy:manage` from the
  // register. A Secretary with an old bookmark holds the first and not the
  // second, and guarding a redirect with the capability of the screen that
  // was removed turned "this moved, here it is" into "no access, you need
  // membership_policy:manage": a dead end naming a capability, about a screen
  // that no longer exists, for somebody who may read what replaced it. §12
  // asks that the old routes be handled safely and deliberately, and that is
  // what this is. Neither page reads anything: each calls
  // `permanentRedirect`, and the screen it lands on does its own guarding.
  { prefix: '/membership/policies/transitions', permission: 'membership:view' },
  { prefix: '/membership/policies/new', permission: 'membership:view' },
  { prefix: ROUTES.membershipPolicies, permission: 'membership_policy:manage' },
  // Polytos Phase 1. `membership:view` is the floor for the whole membership
  // surface.
  { prefix: ROUTES.membership, permission: 'membership:view' },
  // Polytos Phase 2. `/savings` is its own prefix with its own capability
  // rather than a branch of `/membership`, because the two answer different
  // questions: `membership:view` says who may read the register of members,
  // and `savings:view` says who may read what those members are holding.
  //
  // The longer prefix comes first. `/savings/withdrawals` would otherwise
  // match `/savings` and be guarded by `savings:view`, which every staff role
  // holds — so the withdrawal queue would open to a Secretary who may prepare
  // a withdrawal but may not decide one. `savings:approve_withdrawal` is the
  // floor for the queue; the decision itself is checked again by the action
  // and refused again by the posting function.
  { prefix: ROUTES.savingsWithdrawals, permission: 'savings:approve_withdrawal' },
  { prefix: ROUTES.savings, permission: 'savings:view' },
  // Polytos Phase 3. The longer prefix first, as above: `/member-loans/new`
  // would otherwise match `/member-loans` and be guarded by
  // `member_loans:view_eligibility`, which the Secretary/Treasurer holds — so
  // the application form would open to somebody who may answer "do you
  // qualify?" but may not commit the business to lending. `member_loans:create`
  // is the floor for the form; the action checks it again and the insert
  // policy refuses again.
  { prefix: ROUTES.newMemberLoan, permission: 'member_loans:create' },
  { prefix: ROUTES.memberLoans, permission: 'member_loans:view_eligibility' },
  // The guarantor merge worklist, above `/guarantors` so the narrower
  // capability wins, for the reason the client one sits above `/clients`:
  // reading the directory is ordinary counter work, and deciding that two
  // records are one person — and which of them every loan will name from then
  // on — is not.
  { prefix: ROUTES.guarantorDuplicates, permission: 'guarantors:merge' },
  { prefix: ROUTES.guarantors, permission: 'guarantors:view' },
  // Registering an agreement made outside this system, above `/loans` for the
  // reason the merge worklist sits above `/clients`: it puts a receivable and
  // a journal entry on the books from figures typed by hand, which is
  // `loans:take_on` and nobody else's.
  { prefix: ROUTES.registerExistingLoan, permission: 'loans:take_on' },
  { prefix: ROUTES.loans, permission: 'loans:view' },
  // Its own capability as of Phase 6, rather than `dashboard:view`. The same
  // latent defect Phase 3 found on `/clients`: a placeholder route left
  // guarded by the broad capability stays open after the real screen lands,
  // and the menu hiding the entry is not protection.
  { prefix: ROUTES.payments, permission: 'payments:view' },
  // Phase 7. Its own capability, not the dashboard's — the mistake Phase 3
  // made with `/clients` and Phase 6 found again on `/payments`.
  { prefix: ROUTES.overdue, permission: 'delinquency:view' },
  // Phase 14. Debt & Security. `recovery:view` rather than
  // `delinquency:view`, because the two answer different questions and a
  // business may want the arrears list open to the counter while the recovery
  // file — who was called, what was promised, which guarantor was let out —
  // stays with the people who work it. The guarantor register at
  // `/guarantors/register` is deliberately *not* listed: it sits under the
  // `/guarantors` prefix and `guarantors:view` is the right floor for it,
  // with the page itself checking the narrower capabilities it needs.
  { prefix: ROUTES.recovery, permission: 'recovery:view' },
  // Phase 15. `notifications:view` gates the surface. It opens no row a
  // reader could not already have read — every notification is behind the
  // capability of the thing it is about — but the route gets a capability of
  // its own rather than borrowing `dashboard:view`, which is the defect
  // Phases 3, 6 and 8 each found once.
  // Polytos Phase 4. Longer prefixes first, as above.
  //
  // `/benefits/approvals` is guarded by `benefits:approve` and
  // `/benefits/payments` by `benefits:pay`, rather than by the section's own
  // `benefits:view` — because each is a different person's queue, and a
  // Manager who may read the register must not be offered a screen they
  // cannot act on. The same reasoning that put `savings:approve_withdrawal`
  // on the withdrawal queue.
  //
  // `/benefits/reports` takes `benefits:view` and not `reports:view_financial`:
  // the screen's own figures come from `benefit_summary`, and the one General
  // Ledger figure on it is fetched by a function that checks the financial
  // capability itself and returns nothing without it. Guarding the whole
  // route on the stricter capability would hide the claim counts from the
  // people who work the claims.
  { prefix: ROUTES.benefitApprovals, permission: 'benefits:approve' },
  { prefix: ROUTES.benefitPayments, permission: 'benefits:pay' },
  { prefix: ROUTES.benefitReports, permission: 'benefits:view' },
  { prefix: ROUTES.benefitClaims, permission: 'benefits:view' },
  { prefix: ROUTES.benefits, permission: 'benefits:view' },
  // `beneficiaries:view` rather than `benefits:view`: the register says which
  // members have a next of kin on file, which is a membership fact, and the
  // counter holds it while holding no benefit capability beyond opening a
  // claim.
  { prefix: ROUTES.beneficiaries, permission: 'beneficiaries:view' },
  { prefix: ROUTES.meetings, permission: 'meetings:view' },
  { prefix: ROUTES.notifications, permission: 'notifications:view' },
  // Phase 8. `reports:view_operational` is the floor for the reporting
  // surface, not `dashboard:view`: §98 is explicit that a dashboard
  // capability must not open a report, which is the third time this project
  // has been told about the same defect. The two narrower reporting
  // capabilities are checked by the individual pages, because they differ
  // *within* this prefix — the loan register needs
  // `reports:view_financial` while the collection report does not — and a
  // prefix map cannot express that. The pages call `guardPermission`, and
  // their export routes check again.
  { prefix: ROUTES.reports, permission: 'reports:view_operational' },
  // Phase 11. Longest prefix wins, so the four document routes are listed
  // before `/finance` itself: a Secretary/Treasurer holds `transfers:view`
  // and `ledger:view` alike, but a Manager who one day holds only one of
  // them must reach only the one. `/finance` itself needs `ledger:view`,
  // because the overview's whole content is the cash position.
  { prefix: ROUTES.transfers, permission: 'transfers:view' },
  { prefix: ROUTES.expenses, permission: 'expenses:view' },
  { prefix: ROUTES.otherIncome, permission: 'income:view' },
  { prefix: ROUTES.reconciliation, permission: 'reconciliation:view' },
  { prefix: ROUTES.ledger, permission: 'ledger:view' },
  // Decision A. Both sit under /finance, so they come before the /finance
  // rule for the same reason the transfer and expense registers do: a
  // Secretary/Treasurer holds `receipts:view` and `deposits:view` without
  // holding `ledger:view`, and must reach their own screens.
  { prefix: ROUTES.receipts, permission: 'receipts:view' },
  { prefix: ROUTES.deposits, permission: 'deposits:view' },
  // Operational task 3. Also under /finance, and before the /finance rule
  // for the same reason: a Manager holds `capital:view` without holding
  // `ledger:view`, and must reach the register they record into.
  { prefix: ROUTES.capital, permission: 'capital:view' },
  { prefix: ROUTES.finance, permission: 'ledger:view' },
  // Phase 4D. Agency banking. Listed longest-prefix first, as everywhere in
  // this table, so `/agency/record` is not swallowed by `/agency`. The four
  // that need more than `agency:reports` are the ones that *do* something:
  // recording, reconciling and configuring. Verification and reversal have no
  // route of their own - they are actions on a transaction's own page, where
  // the control is rendered or explained according to the capability.
  { prefix: ROUTES.agencyRecord, permission: 'agency:write' },
  // The Agency redesign. Longest-prefix first again, so
  // `/agency/banking/accounts` is not swallowed by `/agency/banking` and
  // neither is swallowed by `/agency`.
  //
  // Cash banking takes `agency:write`, not `agency:settlements`: recording an
  // agent's deposit slip is a counter action, and the Secretary/Treasurer who
  // runs the counter holds `agency:write`. Posting it needs
  // `agency:settlements` and the database refuses anyone else — which is where
  // that control belongs, because it is a control on the posting rather than
  // on the screen. Giving the screen the stronger capability would hide the
  // form from the only person who fills it in.
  //
  // Transfers take `agency:float_trade`, the capability the Phase 4E engine
  // already requires to record one.
  { prefix: ROUTES.agencyCashBanking, permission: 'agency:write' },
  { prefix: ROUTES.agencyTransfers, permission: 'agency:float_trade' },
  // The roster takes `agency:settlements`, which is held by the Manager and
  // the Owner and by nobody else — exactly the two `agency_staffing_actor()`
  // admits.
  //
  // Not `agency:reports`, which `/agency` would otherwise lend it by prefix:
  // granting a mandate decides who may move the business's money through an
  // agent account, and a Secretary who may read every agency report has no
  // business granting one. The database agrees and refuses her with 42501.
  //
  // And not `agency:providers` either, which is where this started. That is
  // the Owner's alone, and it locked the Manager out of a screen the database
  // intends them to use — `tests/db/agency-account-staff.test.ts` asserts "a
  // Manager assigns too, which is the oversight the decision asked for", and
  // the function's own refusal reads "An Owner or a Manager does that". An
  // application stricter than the control it administers is still a defect:
  // with the Owner away, nobody could authorise a cashier, which is the
  // deadlock the oversight clause exists to prevent, arriving by another door.
  { prefix: ROUTES.agencyStaffing, permission: 'agency:settlements' },
  { prefix: ROUTES.agencyBankingAccounts, permission: 'agency:reports' },
  { prefix: ROUTES.agencyAccounts, permission: 'agency:reports' },
  { prefix: ROUTES.agencyBanking, permission: 'agency:reports' },
  { prefix: ROUTES.agencyCashCount, permission: 'agency:reconcile' },
  { prefix: ROUTES.agencyFloatCount, permission: 'agency:reconcile' },
  { prefix: ROUTES.agencyReplenish, permission: 'agency:settlements' },
  // Phase 6, decision D4. The provider screen now guards the narrower
  // `agency:provider_registration`, which the Manager and the Owner both
  // hold, because the Manager has to reach the registration and terms forms
  // on it. Every panel on that screen that is not a proposal still checks
  // `agency:providers` before it renders, and the database checks it again.
  //
  // `/agency/lines` keeps `agency:providers`. Opening a till or a Mobile Money
  // line creates a ledger account and is the Owner's; D4 did not move it, so
  // the rail must not offer the Manager a screen that would refuse them.
  { prefix: ROUTES.agencyProviders, permission: 'agency:provider_registration' },
  // Phase 7, F16. The category register is the Owner's, not the Manager's.
  // A category names the income account every commission on its providers is
  // recognised in and decides which module they are reported under, so it
  // guards `agency:providers` — the same capability the three functions
  // behind it require, and deliberately not the narrower one D4 gave the
  // Manager for preparing a provider.
  { prefix: ROUTES.agencyCategories, permission: 'agency:providers' },
  { prefix: ROUTES.agencyLines, permission: 'agency:providers' },
  { prefix: ROUTES.agencyMoney, permission: 'agency:reports' },
  { prefix: ROUTES.agencyPending, permission: 'agency:reports' },
  { prefix: ROUTES.agencyHistory, permission: 'agency:reports' },
  { prefix: ROUTES.agencyFloat, permission: 'agency:reports' },
  { prefix: ROUTES.agencyCommission, permission: 'agency:reports' },
  { prefix: ROUTES.agencyPayables, permission: 'agency:reports' },
  { prefix: ROUTES.agencyReports, permission: 'agency:reports' },
  { prefix: ROUTES.agencyExceptions, permission: 'agency:reports' },
  { prefix: ROUTES.agency, permission: 'agency:reports' },
  { prefix: ROUTES.portal, permission: 'portal:view' },
  { prefix: ROUTES.account, permission: 'account:view' },
  // The dashboard is last: '/' prefixes everything, so it must only match
  // once no more specific route has.
  { prefix: ROUTES.dashboard, permission: 'dashboard:view' },
];

/** Is this path reachable without signing in? */
export function isPublicPath(pathname: string): boolean {
  return PUBLIC_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/**
 * Paths that make no sense to somebody who is already signed in.
 *
 * Just the sign-in page. "Public" and "for signed-out visitors only" used to
 * be the same set, because `/login` was the only public path — so the proxy
 * redirected a signed-in caller away from *any* public path. Adding
 * `/api/health` made that wrong in a way worth recording: a signed-in browser,
 * or a monitor that happened to hold a session cookie, asked for the health
 * endpoint and got a 307 to the dashboard and a page of HTML where it expected
 * JSON.
 *
 * The offline page is in the same position. It is served by the service worker
 * rather than navigated to, so the redirect never fired in practice — but a
 * signed-in person with no network has more use for "the figures are
 * unavailable" than for a dashboard that cannot load.
 */
export function isSignedOutOnlyPath(pathname: string): boolean {
  return pathname === ROUTES.login || pathname.startsWith(`${ROUTES.login}/`);
}

/**
 * The reasons `guardPage` sends a caller who *has* a session to sign-in.
 *
 * Polytos Phase 3, Track A — found in a browser, and it was an infinite
 * redirect.
 *
 * A token can be valid while the account behind it is not: a customer or a
 * member of staff whose profile has just been deactivated holds a signed JWT
 * for an hour afterwards. The guard resolves no profile, so it redirects to
 * `/login?reason=no_active_profile`; the proxy sees a request that carries a
 * session heading for a signed-out-only path and sends it to the dashboard;
 * the dashboard's guard resolves no profile either. Round it went, until the
 * browser gave up with `ERR_TOO_MANY_REDIRECTS` — and the sentence explaining
 * what had happened was never shown.
 *
 * The proxy cannot settle this by asking who the caller is: it reads the token
 * and nothing else, by design, and a database call on every asset request is
 * what that design exists to avoid. What it can do is leave alone a request
 * that the guard itself sent, which is what these two tokens mark.
 *
 * Nothing is granted by them. A crafted `?reason=` on a signed-in, *active*
 * account shows that person the sign-in form and a sentence that does not
 * apply to them, and they can go anywhere from there; no page, record or
 * capability is reachable that was not reachable before.
 */
export function isGuardRefusalReason(value: string | null): boolean {
  return value === 'no_active_profile' || value === 'no_roles';
}

/**
 * The capability a path requires, or `null` if it is public.
 *
 * An unrecognised path returns `dashboard:view` rather than `null`: an
 * unknown route under an authenticated area should require *something*, and
 * a 404 shown to a signed-in user is better than a page shown to one who
 * should not see it.
 */
export function permissionForPath(pathname: string): Permission | null {
  if (isPublicPath(pathname)) return null;

  // A dedicated operational page is one filtered view of an original screen,
  // so it requires exactly what that screen requires — resolved here, once,
  // rather than by each caller.
  //
  // Prefix matching alone would get most of them right and a few of them
  // dangerously wrong. `/agency/workspaces/banking/record` is the Agency
  // module's record-transaction screen, which guards `agency:write`; the
  // longest prefix that matches the dedicated path is `/agency`, which guards
  // reading. Asking the table what the page *is* closes that gap for every
  // one of the hundred and one.
  pathname = originalPath(pathname);

  const match = ROUTE_PERMISSIONS.filter(
    ({ prefix }) =>
      pathname === prefix ||
      (prefix === ROUTES.dashboard ? false : pathname.startsWith(`${prefix}/`)),
  ).sort((a, b) => b.prefix.length - a.prefix.length)[0];

  return match?.permission ?? 'dashboard:view';
}

/** What a caller needs in order to be routed somewhere sensible. */
export interface LandingSubject {
  readonly permissions: readonly Permission[];
  readonly mustChangePassword: boolean;
}

/**
 * Where to send a user once they are signed in.
 *
 * A forced password change outranks everything: an account still holding an
 * administrator-issued temporary password goes to the change-password screen
 * and nowhere else, because until it is changed, somebody other than the
 * account holder knows the password.
 *
 * Otherwise, staff land on the dashboard and borrowers on the portal. A user
 * with neither capability — which should not happen, since an account with no
 * role is refused at sign-in — lands on their own account page, which is the
 * one thing every signed-in user may see.
 */
export function landingPathFor(subject: LandingSubject): string {
  if (subject.mustChangePassword) return ROUTES.changePassword;
  if (subject.permissions.includes('dashboard:view')) return ROUTES.dashboard;
  if (subject.permissions.includes('portal:view')) return ROUTES.portal;
  return ROUTES.account;
}

/**
 * Build the sign-in URL.
 *
 * `next` carries only a path from this site. Accepting a full URL would make
 * the sign-in page an open redirect — a way to make a phishing destination
 * look as though the lender sent you there, which is exactly what makes such a
 * link persuasive.
 */
export function signInRedirectPath(pathname?: string, reason?: string): string {
  const params = new URLSearchParams();

  const next = safeNextPath(pathname);
  if (next !== null && next !== ROUTES.dashboard && next !== ROUTES.login) {
    params.set('next', next);
  }

  if (reason !== undefined) params.set('reason', reason);

  const query = params.toString();
  return query === '' ? ROUTES.login : `${ROUTES.login}?${query}`;
}

/**
 * Build the URL of the explanation a refused request lands on.
 *
 * Polytos Phase 2. Before this, `guardPage` and `guardPermission` sent a
 * refused caller to `landingPathFor()` — the dashboard, for staff. A
 * Secretary/Treasurer clicked a menu entry, the page refused them, and they
 * arrived back where they started with nothing on the screen having changed.
 * The client watched that happen and reasonably concluded that options were
 * missing from the account.
 *
 * `from` is sanitised exactly as `next` is, and for the same reason: it is
 * rendered on the page, and an unchecked value would let a crafted link put
 * arbitrary text in front of a signed-in user.
 *
 * `need` is the capability that was missing. It is the caller's own
 * authorization state, so it is safe to show them, and it is what turns
 * "ask somebody" into "ask somebody for this".
 */
export function noAccessPath(pathname?: string, permission?: Permission): string {
  const params = new URLSearchParams();

  const from = safeNextPath(pathname);
  if (from !== null) params.set('from', from);
  if (permission !== undefined) params.set('need', permission);

  const query = params.toString();
  return query === '' ? ROUTES.noAccess : `${ROUTES.noAccess}?${query}`;
}

/**
 * Sanitise a `next` parameter before redirecting to it.
 *
 * Returns `null` for anything that is not a plain in-site path, including
 * protocol-relative `//evil.example`, absolute URLs, and backslashes — which
 * some browsers normalise to forward slashes, turning `/\evil.example` into a
 * protocol-relative URL.
 */
export function safeNextPath(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  if (!value.startsWith('/')) return null;
  if (value.startsWith('//')) return null;
  if (value.includes('\\')) return null;
  if (value.length > 512) return null;
  return value;
}

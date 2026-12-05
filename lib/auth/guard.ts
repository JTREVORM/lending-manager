import 'server-only';

import { redirect } from 'next/navigation';

import { ROUTES } from '@/config/app';
import { getAuthContext, type AuthContext } from '@/lib/auth/context';
import {
  landingPathFor,
  noAccessPath,
  permissionForPath,
  signInRedirectPath,
} from '@/lib/auth/routing';
import { can, canAny, isStaff, type Permission } from '@/lib/permissions';
import { checkActorRateLimit } from '@/lib/security/rate-limit';

/**
 * The authoritative route guard, run inside Server Components.
 *
 * ## Why this exists when the proxy already redirects
 *
 * The proxy knows only what the token says: that somebody signed in. It cannot
 * cheaply know whether that account was suspended two minutes ago, or which
 * capabilities it holds now. This runs with a database read behind it and
 * answers both.
 *
 * Running it in a layout means the redirect happens before any of the page's
 * markup is produced, so there is no flash of content the caller should not
 * see — the thing a client-side `useEffect` redirect cannot promise.
 *
 * ## It is still not the boundary
 *
 * A caller who skips the application entirely and queries Supabase directly
 * never reaches this code. Row Level Security is what stops them, and every
 * policy is written so that it would. This layer makes the application behave
 * correctly; the database makes it safe.
 */

/**
 * Where a refused caller goes.
 *
 * ## Staff get an explanation
 *
 * Polytos Phase 2 §2.4. This used to be `landingPathFor(context)` for
 * everybody — the dashboard, for staff — which is the behaviour the client saw
 * in a demonstration: the Secretary/Treasurer clicked a visible menu entry and
 * arrived back where they started with nothing on the screen having changed.
 * Three screens behaved that way, and the conclusion drawn, reasonably, was
 * that options were missing from the account. A member of staff is now told
 * what was refused and which roles hold it.
 *
 * ## A customer does not
 *
 * A borrower who types `/clients` is not a member of staff who has hit the
 * edge of their remit; they are outside the staff application altogether, and
 * their own place is the portal. Sending them to `/no-access` would be wrong
 * twice over.
 *
 * It would be an **information disclosure**: the refusal page names the roles
 * that hold the missing capability, so a customer typing staff URLs could read
 * off the lender's internal authorization model — which capabilities exist,
 * and who holds each. That is a map for somebody looking for an account worth
 * taking over, and it is of no use to an honest customer.
 *
 * And it would be worse to use. `clients:view` means nothing to a borrower,
 * and "ask a Manager or the Owner" is not an answer to a question they never
 * asked. Their portal is.
 *
 * So the explanation is for people whose work this application is, and the
 * invariant that a customer always lands on their own portal — asserted in
 * `tests/e2e/specs/auth.spec.ts`, 'a borrower is confined to the portal' —
 * stands exactly as it did.
 */
function refusalPathFor(
  context: AuthContext,
  pathname: string,
  required: Permission,
): string {
  if (!isStaff(context.roles)) {
    return landingPathFor(context);
  }

  return noAccessPath(pathname, required);
}

/**
 * Require a usable session, and send the caller somewhere sensible if not.
 *
 * Redirects rather than throwing, because a page cannot usefully render an
 * authorization failure it has no session for.
 */
export async function guardPage(pathname: string): Promise<AuthContext> {
  const result = await getAuthContext();

  if (!result.ok) {
    // Every failure goes to the sign-in page, with a reason the page turns
    // into a sentence. The reason is safe to expose here because the caller
    // already proved they hold a session for the account in question — except
    // for `no_session`, which says nothing about anyone.
    const reason = result.reason === 'no_session' ? undefined : result.reason;
    redirect(signInRedirectPath(pathname, reason));
  }

  const context = result.context;

  // An administrator-issued temporary password is still in force, so somebody
  // other than the account holder knows it. Nothing else is reachable until it
  // is changed — not the dashboard, not the portal.
  if (context.mustChangePassword && pathname !== ROUTES.changePassword) {
    redirect(ROUTES.changePassword);
  }

  const required = permissionForPath(pathname);

  if (required !== null && !can(context.roles, required)) {
    // Polytos Phase 2 §2.4. Staff are told what was refused; a customer goes
    // to their portal. `refusalPathFor` carries the reasoning.
    //
    // `/no-access` itself requires `account:view`, which every role holds, so
    // the explanation is always reachable.
    if (pathname !== ROUTES.noAccess) {
      redirect(refusalPathFor(context, pathname, required));
    }

    // The refusal page itself was refused, which means `account:view` is not
    // held — a misconfigured matrix or an account with no role, not a routine
    // denial. There is nowhere useful to send them, so say so at sign-in
    // rather than loop.
    redirect(signInRedirectPath(pathname, 'no_roles'));
  }

  return context;
}

/**
 * Require a specific capability on a page, independent of its path.
 *
 * For a surface whose requirement is narrower than its route's — a page that
 * anyone may open but whose action needs more.
 */
export async function guardPermission(
  pathname: string,
  permission: Permission,
): Promise<AuthContext> {
  const context = await guardPage(pathname);

  if (!can(context.roles, permission)) {
    // The same correction as in `guardPage`, and the more important one of the
    // two: this is the guard `/clients/new`, `/guarantors/new` and
    // `/membership/enrol` run, so this line is what bounced the Secretary.
    redirect(refusalPathFor(context, pathname, permission));
  }

  return context;
}

/**
 * Require *any* of a set of capabilities on a page.
 *
 * `guardPermission` takes one, and `guardReportPage` takes several but
 * requires all of them. Phase 6 needs the third shape: the provider screen is
 * reachable by the Manager, who holds `agency:provider_registration`, and by
 * the Owner, who holds that and `agency:providers`. Requiring both would have
 * locked the Manager out of the screen the migration exists to open, and
 * requiring only the new one would be a quiet claim that nobody else may read
 * it — which is not true and would break on the next capability that reaches
 * here.
 *
 * The refusal names the first capability, because that is the one the reader
 * is most likely meant to be granted.
 */
export async function guardAnyPermission(
  pathname: string,
  permissions: readonly Permission[],
): Promise<AuthContext> {
  const [first] = permissions;
  if (first === undefined) {
    throw new Error('guardAnyPermission needs at least one capability to check.');
  }

  const context = await guardPage(pathname);

  if (!canAny(context.roles, permissions)) {
    redirect(refusalPathFor(context, pathname, first));
  }

  return context;
}

/**
 * The guard a report page runs: capability, then budget.
 *
 * Report reads are the heaviest queries in the system and the ones a scraper
 * would walk. 120 a minute is a number no person reaches by clicking and a
 * script reaches immediately, so the limit costs honest use nothing.
 *
 * It fails **open** when the counter is unreachable — see `LIMITS` — because
 * a report is a read. Refusing to show a manager their arrears because a
 * counter table is unavailable would be an outage caused by a safety
 * mechanism, which is the wrong trade for an operation that changes nothing.
 */
export async function guardReportPage(
  pathname: string,
  permissions: readonly Permission[],
): Promise<AuthContext> {
  let context: AuthContext | undefined;

  for (const permission of permissions) {
    context = await guardPermission(pathname, permission);
  }

  if (context === undefined) {
    throw new Error('guardReportPage needs at least one capability to check.');
  }

  const limit = await checkActorRateLimit('reports.read', context.profileId);

  if (!limit.allowed) {
    // A read, so this is a message rather than a thrown error: the page is
    // still the right page, it simply has nothing new to show yet.
    throw new RateLimitedError(limit.message, limit.retryAfterSeconds);
  }

  return context;
}

/** Raised when a report read exceeds its budget. Carries the wait. */
export class RateLimitedError extends Error {
  readonly retryAfterSeconds: number;

  constructor(message: string, retryAfterSeconds: number) {
    super(message);
    this.name = 'RateLimitedError';
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

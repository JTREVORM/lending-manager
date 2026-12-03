import { ShieldAlert } from 'lucide-react';

import Link from 'next/link';

import { Alert } from '@/components/ui/alert';
import { Card, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { ROUTES } from '@/config/app';
import { guardPage } from '@/lib/auth/guard';
import { landingPathFor, safeNextPath } from '@/lib/auth/routing';
import { ROLES, isPermission, isStaff, rolesHolding } from '@/lib/permissions';

export const metadata = { title: 'You do not have access to that' };

/**
 * Why a request was refused, and who can do it instead.
 *
 * ## The behaviour this replaces
 *
 * Until Polytos Phase 2 a refused page redirected to the caller's landing
 * page. For staff that is the dashboard. So a Secretary/Treasurer clicked
 * "New Client" in the navigation rail, the page refused them, and they arrived
 * back on the dashboard with nothing on the screen having changed — no
 * message, no explanation, not even a flicker to suggest something had
 * happened. Three screens behaved that way during the client's demonstration
 * and the conclusion drawn, reasonably, was that options were missing from the
 * account.
 *
 * ## What it says, and why that is safe to say
 *
 * Three things: what was refused, which roles may perform it, and what to do.
 *
 * The capability and the roles holding it are the caller's own authorization
 * context and the business's own org chart. Neither is a secret from a
 * signed-in member of staff, and withholding them is what produced a
 * demonstration spent guessing. `rolesHolding()` reads the live matrix, so the
 * sentence cannot drift away from the grants the way a hand-written one would.
 *
 * ## What it does not do
 *
 * It does not offer to request access. An escalation path that mails an Owner
 * is a feature, not an error page, and a page that hints at one it does not
 * have is worse than a page that tells you who to ask.
 */
export default async function NoAccessPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const context = await guardPage(ROUTES.noAccess);
  const params = await searchParams;

  const raw = typeof params.from === 'string' ? params.from : null;

  // Sanitised with the same function that sanitises a `next` parameter, and
  // for a closely related reason: this value is rendered, so an unchecked one
  // would let a crafted link put arbitrary text in front of a signed-in user.
  const from = safeNextPath(raw);

  /**
   * Is the reader somebody this application is the work of?
   *
   * `guardPage` sends a customer to their portal rather than here, so a
   * non-staff reader on this page typed the URL themselves. The page still
   * renders for them — it is only an explanation, and `account:view` is held by
   * every role — but it says less.
   *
   * What it withholds is the two sentences built from the authorization model:
   * the capability key and the roles that hold it. To a customer that is a
   * readable map of the lender's internal permissions — which capabilities
   * exist and who holds each — and it answers no question a customer has. To a
   * member of staff it is the whole point of the page.
   */
  const readerIsStaff = isStaff(context.roles);

  const needed =
    readerIsStaff && typeof params.need === 'string' && isPermission(params.need)
      ? params.need
      : null;

  const holders = needed === null ? [] : rolesHolding(needed);

  // Highest authority last, which is how the sentence reads naturally: "a
  // Manager or an Owner/Administrator". `rolesHolding` returns ascending rank
  // already; this only turns it into prose.
  const holderLabels = holders
    .filter((role) => ROLES[role].isStaff)
    .map((role) => ROLES[role].label);

  const whoCanDoIt = listPhrase(holderLabels);

  const landing = landingPathFor(context);
  const landingLabel = landing === ROUTES.portal ? 'your account' : 'the dashboard';

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader
        eyebrow="Access"
        icon={ShieldAlert}
        title="You do not have access to that"
        description="Your account is working normally. This particular screen is restricted."
      />

      <Card>
        <CardHeader
          title="What happened"
          description="Nothing was changed and nothing was saved."
        />

        <div className="space-y-3 text-[13px]">
          {from === null ? (
            <p className="text-text">
              The screen you asked for is restricted to roles your account does not hold.
            </p>
          ) : (
            <p className="text-text">
              Your account does not have access to{' '}
              <span className="text-text font-semibold break-all">{from}</span>.
            </p>
          )}

          {whoCanDoIt === null ? (
            <p className="text-text-muted">
              {readerIsStaff
                ? 'Ask an Owner or Administrator whether your account should have access to it.'
                : 'If you were trying to reach something in your own account, use the link below.'}
            </p>
          ) : (
            <p className="text-text">
              This is done by {aOrAn(whoCanDoIt)}
              <span className="font-semibold">{whoCanDoIt}</span>. Ask one of them to do
              it, or ask an Owner or Administrator to give your account the access.
            </p>
          )}
        </div>
      </Card>

      <Alert tone="info" title="If you expected to be able to do this">
        Tell whoever set up your account which screen refused you and what you were trying
        to do. The detail below is what they will need.
        {needed === null ? null : (
          <>
            {' '}
            Access required:{' '}
            <span className="font-mono text-[12px] font-semibold">{needed}</span>.
          </>
        )}
      </Alert>

      <p className="text-[13px]">
        <Link
          href={landing}
          className="text-brand font-semibold underline underline-offset-4"
        >
          Go back to {landingLabel}
        </Link>
      </p>
    </div>
  );
}

/**
 * "Manager", "Manager or Owner / Administrator", "A, B or C".
 *
 * Returns `null` for an empty list so the caller can choose a different
 * sentence rather than print "This is done by .".
 */
function listPhrase(labels: readonly string[]): string | null {
  const [first] = labels;
  if (first === undefined) return null;
  if (labels.length === 1) return first;

  const last = labels[labels.length - 1];
  if (last === undefined) return first;

  return `${labels.slice(0, -1).join(', ')} or ${last}`;
}

/**
 * "a Manager", "an Owner / Administrator".
 *
 * Trivial, and worth doing: this sentence is the one a refused member of staff
 * reads, and "a Owner" reads as a system talking rather than a colleague.
 */
function aOrAn(label: string): string {
  return /^[AEIOU]/i.test(label) ? 'an ' : 'a ';
}

import { KeyRound } from 'lucide-react';

import { ChangePasswordForm } from '@/components/auth/change-password-form';
import { Alert } from '@/components/ui/alert';
import { Card, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { ROUTES } from '@/config/app';
import { guardPermission } from '@/lib/auth/guard';
import {
  requiresCurrentPassword,
  resolvePasswordChangeWorkflow,
} from '@/lib/auth/password-change-mode';

export const metadata = { title: 'Change password' };

/**
 * Change password.
 *
 * Also the forced destination for an account still holding an
 * administrator-issued temporary password: the route guard sends such a user
 * here and refuses everywhere else, because until it is changed, somebody
 * other than the account holder knows the password.
 *
 * ## One screen, two workflows
 *
 * Polytos. The screen asked every caller for their current password, including
 * the newly provisioned user who had typed that very password into the sign-in
 * form a minute earlier and been sent here by the guard. That ask was the
 * step people failed on, and it proved nothing the server did not already
 * know.
 *
 * So `resolvePasswordChangeWorkflow` decides which form to render, from the
 * database's forced-change flag and the recency of the account's last real
 * sign-in. Its module carries the full reasoning, and two properties of the
 * arrangement are worth stating where the decision is visible:
 *
 *   - **The server decides, and decides twice.** This page resolves the
 *     workflow to choose the fields, and `changePasswordAction` resolves it
 *     again to choose the schema it will parse. Neither reads the request. A
 *     posted form that omits the current password does not thereby obtain the
 *     shorter path; it is refused by the schema the server picked.
 *
 *   - **A stale session is sent back through the longer path**, not blocked.
 *     For an account under a forced change the "current password" *is* the
 *     temporary password, so asking for it is the reauthentication — a
 *     verified sign-in with it, performed server-side, which is the same proof
 *     the fresh case relies on and no weaker for being asked late.
 */
export default async function ChangePasswordPage() {
  const context = await guardPermission(ROUTES.changePassword, 'account:view');
  const workflow = await resolvePasswordChangeWorkflow(context);

  // Polytos Phase 3. One password screen for everybody, because the
  // forced-change guard pins a single path and two credential-change
  // implementations is one too many. What differs is only where "back" goes:
  // a customer belongs in their portal, and staff on their account page.
  // Sending a customer to `/account` would drop them into the staff frame,
  // which for them has no navigation in it at all.
  //
  // Read off the role rather than off `portal:view`, and that is not a
  // stylistic choice: `resolveAuthContext` hands out **no** capabilities while
  // a temporary password is in force, so a customer arriving here under the
  // forced-change guard — which is most of the arrivals on this screen — holds
  // `portal:view` nowhere, and a capability test would offer them the staff
  // page they cannot open. The role is the one fact about them that the
  // temporary password does not suppress.
  const isCustomer = context.roles.includes('client');

  return (
    <div className="mx-auto max-w-lg space-y-5">
      <PageHeader
        eyebrow="Account Security"
        icon={KeyRound}
        // No way back out of a mandatory change: the guard refuses every other
        // page until it is done, so a "My profile" link here would be a
        // control that bounces straight back. Offering it was how the screen
        // read as optional when it is not.
        {...(context.mustChangePassword
          ? {}
          : {
              back: isCustomer
                ? { href: ROUTES.portalProfile, label: 'My profile' }
                : { href: ROUTES.account, label: 'My account' },
            })}
        title={context.mustChangePassword ? 'Choose your password' : 'Change password'}
        description={
          context.mustChangePassword
            ? 'Choose something only you know. We will take you straight in once it is set.'
            : 'Choose something only you know. You will stay signed in on this device.'
        }
      />

      {context.mustChangePassword ? (
        <Alert tone="warning" title="Choose your own password">
          You signed in with a password your administrator set, so they know it too.
          Choose a new one now — you will not be able to use the rest of the system until
          you do.
        </Alert>
      ) : null}

      {workflow.kind === 'reauthenticate' ? (
        <Alert tone="info" title="Confirm it is you">
          You have been on this page for a while, so we need the password you signed in
          with once more before we set the new one.
        </Alert>
      ) : null}

      <Card>
        <CardHeader
          title="New password"
          description={
            context.mustChangePassword
              ? 'Set this and we will take you to your dashboard.'
              : 'You will stay signed in on this device.'
          }
        />
        <ChangePasswordForm
          requireCurrentPassword={requiresCurrentPassword(workflow)}
          mandatory={context.mustChangePassword}
        />
      </Card>
    </div>
  );
}

import { KeyRound } from 'lucide-react';

import { ChangePasswordForm } from '@/components/auth/change-password-form';
import { Alert } from '@/components/ui/alert';
import { Card, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { ROUTES } from '@/config/app';
import { guardPermission } from '@/lib/auth/guard';

export const metadata = { title: 'Change password' };

/**
 * Change password.
 *
 * Also the forced destination for an account still holding an
 * administrator-issued temporary password: the route guard sends such a user
 * here and refuses everywhere else, because until it is changed, somebody
 * other than the account holder knows the password.
 */
export default async function ChangePasswordPage() {
  const context = await guardPermission(ROUTES.changePassword, 'account:view');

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
        back={
          isCustomer
            ? { href: ROUTES.portalProfile, label: 'My profile' }
            : { href: ROUTES.account, label: 'My account' }
        }
        title="Change password"
        description="Choose something only you know. You will stay signed in on this device."
      />

      {context.mustChangePassword ? (
        <Alert tone="warning" title="Choose your own password">
          You signed in with a password your administrator set, so they know it too.
          Choose a new one now — you will not be able to use the rest of the system until
          you do.
        </Alert>
      ) : null}

      <Card>
        <CardHeader
          title="New password"
          description="You will stay signed in on this device."
        />
        <ChangePasswordForm />
      </Card>
    </div>
  );
}

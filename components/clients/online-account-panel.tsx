import { ActionLink } from '@/components/ui/page-header';
import { clientDetailHref } from '@/lib/clients/detail-routes';
import { Alert } from '@/components/ui/alert';
import { Card } from '@/components/ui/card';
import { PhoneValue } from '@/components/ui/data-value';
import { formatRecordedDate } from '@/lib/domain/client';
import {
  CreateOnlineAccountForm,
  OnlineAccessForm,
  ResetOnlineAccountPasswordForm,
} from './online-account-forms';
import type { PortalAccountState } from '@/lib/clients/portal-account-state';

/**
 * A customer's online account, on their own record.
 *
 * Phase 3 §5. Four questions an officer at a counter actually asks, answered
 * in one place: does this customer have an account, can they sign in, have
 * they been locked out, and what can I do about it.
 *
 * ## What is never shown
 *
 * The password. There is nothing to show — Supabase Auth holds a hash this
 * application cannot read, and the database function behind this panel returns
 * no credential, no hash and no authentication id. "Reset the password" means
 * issuing a new temporary one, which is displayed nowhere: the officer types
 * it, hands it over in person, and the customer is forced to change it at
 * their next sign-in.
 *
 * Password recovery is staff-assisted for a structural reason rather than a
 * policy one. A customer's authentication address is derived from their phone
 * number under `.invalid`, which can never receive mail, so there is nothing
 * to send a reset link to. See `lib/auth/identity.ts`.
 *
 * ## Turning access off is not a delete
 *
 * It sets the profile inactive, which `current_profile_id()` resolves to no
 * identity — so an open session stops working at its next statement rather
 * than at its next sign-in. The customer's loans, repayments, savings,
 * membership and history are untouched, and switching it back on restores
 * exactly what was there. The panel says so, because "deactivate" reads like
 * a delete to anybody who has not been told otherwise.
 *
 * ## This file ships no JavaScript
 *
 * The panel itself is a Server Component: the summary of the account's state,
 * every explanation on it, and the two states that offer nothing are rendered
 * on the server, so none of that text and none of `formatRecordedDate`
 * reaches the browser. Only the three forms are client code, in
 * `online-account-forms.tsx`, and they take primitives. The borrower
 * register's chunk is already one of the larger ones and this section is on
 * every client record.
 *
 * ## Three forms, three results
 *
 * Each action has its own `useActionState`, so a refused password reset does
 * not clear the message from a successful activation, and neither touches the
 * creation form. The temporary password fields are held in state for the same
 * reason the staff form holds its own: a password composed to be read aloud
 * once is the worst field on a screen to have to invent twice after a refusal.
 */
export function OnlineAccountPanel({
  clientId,
  clientName,
  clientPhone,
  account,
  canCreate,
  canManage,
  missingDetails = [],
  canEdit = false,
}: {
  readonly clientId: string;
  readonly clientName: string;
  /**
   * The number they registered with, which prefills the sign-in field. Null
   * for a legacy-imported record that has no phone number yet.
   */
  readonly clientPhone: string | null;
  /** Null when the account state could not be read. */
  readonly account: PortalAccountState | null;
  readonly canCreate: boolean;
  readonly canManage: boolean;
  readonly missingDetails?: readonly string[];
  readonly canEdit?: boolean;
}) {
  if (account === null) {
    return (
      <Card>
        <p className="text-text-muted text-sm">
          Whether this customer has an online account could not be read just now.
        </p>
      </Card>
    );
  }

  if (!account.hasAccount) {
    return (
      <Card>
        <p className="text-text text-sm">
          <span className="font-medium">{clientName} has no online account.</span> With
          one, they can check their own loans, repayments, balances and statements without
          coming in.
        </p>

        {canCreate ? (
          <div className="mt-4">
            {missingDetails.length > 0 ? (
              <div className="space-y-3">
                <Alert tone="warning" title="Complete the client profile first">
                  Required details are missing ({missingDetails.join(', ')}).
                </Alert>
                {canEdit ? (
                  <ActionLink href={`${clientDetailHref(clientId)}/edit`}>
                    Edit Client
                  </ActionLink>
                ) : null}
              </div>
            ) : (
              <CreateOnlineAccountForm clientId={clientId} clientPhone={clientPhone} />
            )}
          </div>
        ) : (
          <p className="text-text-muted mt-2 text-sm">
            Creating one needs permission you do not have. Ask the Secretary, the Manager
            or the Owner.
          </p>
        )}
      </Card>
    );
  }

  if (!account.hasLogin) {
    return (
      <Card>
        <Alert tone="warning" title="This account was started but never finished">
          A profile exists for {clientName}, but no password was ever created for it, so
          they cannot sign in and the account grants nothing. Finishing it does not
          register or enrol anybody again.
        </Alert>

        {canCreate ? (
          <div className="mt-4">
            <CreateOnlineAccountForm
              clientId={clientId}
              clientPhone={account.phone ?? clientPhone}
              finishing
            />
          </div>
        ) : (
          <p className="text-text-muted mt-2 text-sm">
            Finishing it needs permission you do not have.
          </p>
        )}
      </Card>
    );
  }

  const active = account.status === 'active';
  const restorableOnlyByOwner =
    account.status !== 'active' && account.status !== 'inactive';

  return (
    <Card>
      <dl className="grid min-w-0 gap-4 sm:grid-cols-2">
        <Detail label="Activation status">
          {active ? 'Active' : (account.status ?? 'Unavailable')}
        </Detail>
        <Detail label="Password change required">
          {account.mustChangePassword ? 'Yes' : 'No'}
        </Detail>
        <Detail label="Signs in with">
          {account.phone === null ? 'Not provided' : <PhoneValue value={account.phone} />}
        </Detail>
        <Detail label="Online access">
          {active ? (
            <span className="text-text font-medium">On</span>
          ) : (
            <span className="text-danger font-medium">
              Off{restorableOnlyByOwner ? ' — suspended' : ''}
            </span>
          )}
        </Detail>
        <Detail label="Password status">
          {account.mustChangePassword
            ? 'A temporary password is in force. They must choose their own at their next sign-in.'
            : account.passwordSetAt === null
              ? 'Set by the customer'
              : `Chosen by the customer on ${formatRecordedDate(account.passwordSetAt)}`}
        </Detail>
        <Detail label="Last signed in">
          {account.lastSignInAt === null
            ? 'Never'
            : formatRecordedDate(account.lastSignInAt)}
        </Detail>
        {account.createdAt === null ? null : (
          <Detail label="Account created">{formatRecordedDate(account.createdAt)}</Detail>
        )}
      </dl>

      {canManage ? (
        <div className="border-border mt-4 space-y-4 border-t pt-4">
          <ResetOnlineAccountPasswordForm clientId={clientId} clientName={clientName} />
          <OnlineAccessForm
            clientId={clientId}
            active={active}
            locked={restorableOnlyByOwner}
          />
        </div>
      ) : (
        <p className="text-text-muted mt-4 text-sm">
          Resetting a password or turning access off needs permission you do not have.
        </p>
      )}
    </Card>
  );
}

function Detail({
  label,
  children,
}: {
  readonly label: string;
  readonly children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-text-muted text-sm">{label}</dt>
      <dd className="text-text break-words">{children}</dd>
    </div>
  );
}

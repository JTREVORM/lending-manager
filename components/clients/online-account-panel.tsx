'use client';

import { useActionState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { useFormValues } from '@/components/ui/form-values';
import { PasswordInput } from '@/components/ui/password-input';
import { PhoneValue } from '@/components/ui/data-value';
import {
  createClientLoginAction,
  resetClientLoginPasswordAction,
  setClientPortalAccessAction,
} from '@/lib/clients/portal-account-actions';
import { formatRecordedDate } from '@/lib/domain/client';
import { MIN_PASSWORD_LENGTH } from '@/lib/validation/auth';
import type { ActionResult } from '@/lib/auth/actions';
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
}: {
  readonly clientId: string;
  readonly clientName: string;
  /** The number they registered with, which prefills the sign-in field. */
  readonly clientPhone: string;
  /** Null when the account state could not be read. */
  readonly account: PortalAccountState | null;
  readonly canCreate: boolean;
  readonly canManage: boolean;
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
            <CreateForm clientId={clientId} clientPhone={clientPhone} />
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
            <CreateForm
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
        <Detail label="Signs in with">
          {account.phone === null ? '—' : <PhoneValue value={account.phone} />}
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
        <Detail label="Password">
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
          <ResetForm clientId={clientId} clientName={clientName} />
          <AccessForm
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

/** Create the account, or finish one whose password was never created. */
function CreateForm({
  clientId,
  clientPhone,
  finishing = false,
}: {
  readonly clientId: string;
  readonly clientPhone: string;
  readonly finishing?: boolean;
}) {
  const [state, formAction, pending] = useActionState<ActionResult | undefined, FormData>(
    createClientLoginAction,
    undefined,
  );

  const { values, merge, formRef } = useFormValues(
    { loginPhone: clientPhone, temporaryPassword: '' },
    state,
  );

  return (
    <form ref={formRef} action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="clientId" value={clientId} />

      {state?.message !== undefined ? (
        <Alert tone={state.ok ? 'success' : 'danger'}>{state.message}</Alert>
      ) : null}

      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        <Field
          label="Phone number for signing in"
          name="loginPhone"
          type="tel"
          inputMode="tel"
          autoComplete="off"
          required
          value={values.loginPhone}
          onChange={(event) => {
            merge({ loginPhone: event.target.value });
          }}
          hint={
            finishing
              ? 'The number this account was started with.'
              : 'Usually the number they registered with.'
          }
          error={state?.fieldErrors?.loginPhone?.[0]}
          disabled={pending}
        />

        <PasswordInput
          label="Temporary password"
          name="temporaryPassword"
          autoComplete="new-password"
          required
          value={values.temporaryPassword}
          onChange={(event) => {
            merge({ temporaryPassword: event.target.value });
          }}
          hint={`At least ${String(MIN_PASSWORD_LENGTH)} characters. Give it to the customer in person — it is not shown again.`}
          error={state?.fieldErrors?.temporaryPassword?.[0]}
          disabled={pending}
        />
      </div>

      <Button type="submit" disabled={pending}>
        {pending
          ? 'Creating…'
          : finishing
            ? 'Finish the online account'
            : 'Create online account'}
      </Button>
    </form>
  );
}

/** Issue a temporary password, for a customer who has forgotten theirs. */
function ResetForm({
  clientId,
  clientName,
}: {
  readonly clientId: string;
  readonly clientName: string;
}) {
  const [state, formAction, pending] = useActionState<ActionResult | undefined, FormData>(
    resetClientLoginPasswordAction,
    undefined,
  );

  const { values, merge, formRef } = useFormValues({ temporaryPassword: '' }, state);

  return (
    <form ref={formRef} action={formAction} className="space-y-3" noValidate>
      <input type="hidden" name="clientId" value={clientId} />

      <h3 className="text-text text-sm font-semibold">Forgotten password</h3>
      <p className="text-text-muted text-sm">
        There is no password to look up and no reset link to send — {clientName} signs in
        with a phone number, not an email address. Type a new temporary password, hand it
        over in person, and they will be asked to choose their own.
      </p>

      {state?.message !== undefined ? (
        <Alert tone={state.ok ? 'success' : 'danger'}>{state.message}</Alert>
      ) : null}

      <PasswordInput
        label="New temporary password"
        name="temporaryPassword"
        autoComplete="new-password"
        required
        value={values.temporaryPassword}
        onChange={(event) => {
          merge({ temporaryPassword: event.target.value });
        }}
        hint={`At least ${String(MIN_PASSWORD_LENGTH)} characters.`}
        error={state?.fieldErrors?.temporaryPassword?.[0]}
        disabled={pending}
      />

      <Button type="submit" variant="secondary" disabled={pending}>
        {pending ? 'Resetting…' : 'Issue a temporary password'}
      </Button>
    </form>
  );
}

/** Turn online access off, or on again. Never a delete. */
function AccessForm({
  clientId,
  active,
  locked,
}: {
  readonly clientId: string;
  readonly active: boolean;
  /** The account is suspended or archived: only the Owner can restore it. */
  readonly locked: boolean;
}) {
  const [state, formAction, pending] = useActionState<ActionResult | undefined, FormData>(
    setClientPortalAccessAction,
    undefined,
  );

  return (
    <form action={formAction} className="space-y-3" noValidate>
      <input type="hidden" name="clientId" value={clientId} />
      <input type="hidden" name="access" value={active ? 'disable' : 'enable'} />

      <h3 className="text-text text-sm font-semibold">Online access</h3>
      <p className="text-text-muted text-sm">
        {active
          ? 'Turning access off stops them signing in, including from a session already open. Their loans, repayments, savings, membership and history are not affected, and access can be turned back on.'
          : 'They cannot sign in at the moment. Turning access back on restores exactly what was there — their password is unchanged.'}
      </p>

      {state?.message !== undefined ? (
        <Alert tone={state.ok ? 'success' : 'danger'}>{state.message}</Alert>
      ) : null}

      {locked ? (
        <Alert tone="warning">
          This account is suspended. Only the Owner or Administrator can restore it.
        </Alert>
      ) : (
        <Button
          type="submit"
          variant={active ? 'danger' : 'secondary'}
          disabled={pending}
        >
          {pending
            ? 'Saving…'
            : active
              ? 'Turn online access off'
              : 'Turn online access on'}
        </Button>
      )}
    </form>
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

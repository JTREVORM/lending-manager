'use client';

import { useActionState } from 'react';

import { PasswordRequirements } from '@/components/auth/password-requirements';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { useFormValues } from '@/components/ui/form-values';
import { PasswordInput } from '@/components/ui/password-input';
import {
  createClientLoginAction,
  resetClientLoginPasswordAction,
  setClientPortalAccessAction,
} from '@/lib/clients/portal-account-actions';
import { passwordFeedback, passwordRequirementsMet } from '@/lib/auth/password-feedback';
import type { ActionResult } from '@/lib/auth/actions';

/**
 * The three forms on a customer's Online Account panel.
 *
 * Split out of the panel so that the panel can be a Server Component: the
 * state summary and its explanations are the bulk of that screen's text, they
 * never change in the browser, and this section renders on every client
 * record. These three need a client because each carries its own
 * `useActionState` — a refused password reset must not clear the message from
 * a successful activation — and because the temporary-password fields are
 * held in state through a refusal, for the reason the staff form holds its
 * own: a password composed to be read aloud once is the worst field on a
 * screen to have to invent twice.
 *
 * Every prop is a primitive. Nothing here imports the account state type, the
 * domain, or anything that would pull a server module into the chunk.
 */

/** Create the account, or finish one whose password was never created. */
export function CreateOnlineAccountForm({
  clientId,
  clientPhone,
  finishing = false,
}: {
  readonly clientId: string;
  /**
   * The number to prefill the sign-in field with, or null when the client
   * record has none — a legacy-imported customer whose phone number the
   * Secretary has not supplied yet. The field is still required; it just
   * starts empty instead of being prefilled with an invented value.
   */
  readonly clientPhone: string | null;
  readonly finishing?: boolean;
}) {
  const [state, formAction, pending] = useActionState<ActionResult | undefined, FormData>(
    createClientLoginAction,
    undefined,
  );

  const { values, merge, formRef } = useFormValues(
    { loginPhone: clientPhone ?? '', temporaryPassword: '' },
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
          hint={
            <>
              <span className="block">
                Give it to the customer in person — it is not shown again.
              </span>
              <PasswordRequirements
                feedback={passwordFeedback(values.temporaryPassword, '')}
              />
            </>
          }
          error={state?.fieldErrors?.temporaryPassword?.[0]}
          disabled={pending}
        />
      </div>

      <Button
        type="submit"
        disabled={
          pending ||
          !passwordRequirementsMet(passwordFeedback(values.temporaryPassword, ''))
        }
      >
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
export function ResetOnlineAccountPasswordForm({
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
    <form
      ref={formRef}
      action={formAction}
      className="space-y-3"
      noValidate
      onSubmit={(event) => {
        if (
          !window.confirm(
            `Issue a new temporary password for ${clientName}? It will replace their current password and they will be required to change it when they sign in.`,
          )
        )
          event.preventDefault();
      }}
    >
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
        hint={
          <PasswordRequirements
            feedback={passwordFeedback(values.temporaryPassword, '')}
          />
        }
        error={state?.fieldErrors?.temporaryPassword?.[0]}
        disabled={pending}
      />

      <Button
        type="submit"
        variant="secondary"
        disabled={
          pending ||
          !passwordRequirementsMet(passwordFeedback(values.temporaryPassword, ''))
        }
      >
        {pending ? 'Resetting…' : 'Issue a temporary password'}
      </Button>
    </form>
  );
}

/** Turn online access off, or on again. Never a delete. */
export function OnlineAccessForm({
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
    <form
      action={formAction}
      className="space-y-3"
      noValidate
      onSubmit={(event) => {
        if (
          !window.confirm(
            active
              ? 'Disable online access? The customer will lose access, including from open sessions.'
              : 'Restore online access? The customer will be able to sign in again.',
          )
        )
          event.preventDefault();
      }}
    >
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

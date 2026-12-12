'use client';

/**
 * Change your own password.
 *
 * The Lovable design's interface: the three requirements fill in as the
 * password is typed, the confirmation says whether the two match before the
 * form is submitted rather than after it is refused, and the button stays
 * disabled until there is nothing left to refuse.
 *
 * The rules in the list are read from the schema the server enforces, through
 * `lib/auth/password-feedback.ts`, so the list and the check cannot disagree.
 */
import { useActionState, useState } from 'react';

import {
  PasswordMatch,
  PasswordRequirements,
  Requirement,
} from '@/components/auth/password-requirements';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { PasswordInput } from '@/components/ui/password-input';
import { changePasswordAction } from '@/lib/auth/actions';
import { passwordFeedback, passwordRequirementsMet } from '@/lib/auth/password-feedback';
import type { ActionResult } from '@/lib/auth/actions';

export function ChangePasswordForm() {
  const [state, formAction, pending] = useActionState<ActionResult | undefined, FormData>(
    changePasswordAction,
    undefined,
  );

  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirmation, setConfirmation] = useState('');

  const feedback = passwordFeedback(next, confirmation, current);

  // Everything the form itself can judge: the three rules, a confirmation
  // that matches, a current password to prove, and a new password that is not
  // the old one. Anything still wrong after this is the server's to say.
  const ready =
    passwordRequirementsMet(feedback) &&
    feedback.confirmation === true &&
    current.length > 0 &&
    feedback.different !== false;

  return (
    <form action={formAction} className="space-y-4" noValidate>
      {state?.message !== undefined ? (
        <Alert tone={state.ok ? 'success' : 'danger'}>{state.message}</Alert>
      ) : null}

      <PasswordInput
        label="Current password"
        name="currentPassword"
        autoComplete="current-password"
        required
        hint="The one you signed in with."
        error={state?.fieldErrors?.currentPassword?.[0]}
        disabled={pending}
        value={current}
        onChange={(event) => {
          setCurrent(event.target.value);
        }}
      />

      <PasswordInput
        label="New password"
        name="newPassword"
        autoComplete="new-password"
        required
        hint={
          <>
            <PasswordRequirements feedback={feedback} />
            {feedback.different === false ? (
              <span className="block space-y-1 pt-1" role="list">
                <Requirement met={false}>
                  Different from your current password
                </Requirement>
              </span>
            ) : null}
          </>
        }
        error={state?.fieldErrors?.newPassword?.[0]}
        disabled={pending}
        value={next}
        onChange={(event) => {
          setNext(event.target.value);
        }}
      />

      <PasswordInput
        label="Confirm new password"
        name="confirmPassword"
        autoComplete="new-password"
        required
        error={state?.fieldErrors?.confirmPassword?.[0]}
        disabled={pending}
        value={confirmation}
        onChange={(event) => {
          setConfirmation(event.target.value);
        }}
        {...(feedback.confirmation === null
          ? {}
          : { hint: <PasswordMatch matches={feedback.confirmation} /> })}
      />

      <Button
        type="submit"
        size="lg"
        loading={pending}
        disabled={!ready}
        className="w-full sm:w-auto"
      >
        {pending ? 'Changing password' : 'Change password'}
      </Button>
    </form>
  );
}

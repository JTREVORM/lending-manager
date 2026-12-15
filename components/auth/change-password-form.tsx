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
 *
 * ## Two shapes, chosen by the server
 *
 * `requireCurrentPassword` is passed in by the page, which resolved it from
 * session state — the forced-change flag and how recently the account really
 * signed in. It is **not** a convenience toggle and must not become one: the
 * Server Action resolves the same question again and parses whichever schema
 * *it* chose, so rendering the short form does not make the short form
 * acceptable. Hiding the field when the server is not going to read it keeps
 * the screen honest; it does not decide anything.
 *
 * Both shapes submit to the same action and neither sends a hint about which
 * one it is. There is deliberately no hidden `mode` field: a request that
 * could name its own workflow would be a request that could choose the weaker
 * one.
 *
 * ## On success this component renders nothing
 *
 * The action redirects — it does not return — so there is no success state to
 * draw and no "your password has been changed" left sitting above two boxes
 * that still hold the password. The confirmation appears on the dashboard the
 * browser lands on. `useActionState` therefore only ever receives failures,
 * which is why `state` is read for errors alone.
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

export function ChangePasswordForm({
  /**
   * Whether this workflow asks for the current password. Resolved server-side
   * by `resolvePasswordChangeWorkflow`; see the note above on why the form
   * cannot decide it.
   */
  requireCurrentPassword = true,
  /**
   * A forced replacement of an issued temporary password, rather than a
   * voluntary change. Changes only the wording of the submit control, so a
   * user who was sent here understands they are finishing something.
   */
  mandatory = false,
}: {
  readonly requireCurrentPassword?: boolean;
  readonly mandatory?: boolean;
} = {}) {
  const [state, formAction, pending] = useActionState<ActionResult | undefined, FormData>(
    changePasswordAction,
    undefined,
  );

  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirmation, setConfirmation] = useState('');

  // The "different from your current password" check needs the current one to
  // compare against, and in the mandatory workflow there is nothing to
  // compare: the box does not exist. Passing the empty string makes
  // `passwordFeedback` report `different: null`, which is the honest answer —
  // not yet known — and the gate below treats it as nothing to wait for.
  // Supabase refuses an unchanged password itself, and that refusal is
  // reported as a field error like any other.
  const feedback = passwordFeedback(next, confirmation, current);

  // Everything the form itself can judge: the three rules, a confirmation
  // that matches, a current password to prove where one is asked for, and a
  // new password that is not the old one. Anything still wrong after this is
  // the server's to say.
  const ready =
    passwordRequirementsMet(feedback) &&
    feedback.confirmation === true &&
    (!requireCurrentPassword || current.length > 0) &&
    feedback.different !== false;

  return (
    <form action={formAction} className="space-y-4" noValidate>
      {/* Failures only — a success never reaches this component, because the
          action redirects. `tone` is still read off `state.ok` rather than
          hardcoded to danger, so a future action that does return a success
          is not silently painted as an error. */}
      {state?.message !== undefined ? (
        <Alert tone={state.ok ? 'success' : 'danger'}>{state.message}</Alert>
      ) : null}

      {requireCurrentPassword ? (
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
      ) : null}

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
        {pending
          ? 'Changing password'
          : mandatory
            ? 'Set password and continue'
            : 'Change password'}
      </Button>
    </form>
  );
}

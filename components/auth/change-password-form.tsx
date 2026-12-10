'use client';

/**
 * Change your own password.
 *
 * The redesign's interface: the requirement fills in as the password is
 * typed, and the confirmation says whether the two match before the form is
 * submitted rather than after it is refused. The policy behind it is
 * production's and is untouched — twelve characters, no composition rules,
 * leaked-password rejection left to Supabase — and the figure in the list is
 * imported from the schema the server enforces, so the two cannot disagree.
 * See `lib/auth/password-feedback.ts`.
 */
import { Check, Circle, X } from 'lucide-react';
import { useActionState, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { PasswordInput } from '@/components/ui/password-input';
import { changePasswordAction } from '@/lib/auth/actions';
import { MIN_PASSWORD_LENGTH, passwordFeedback } from '@/lib/auth/password-feedback';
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
          <span
            role="list"
            aria-label="Password requirements"
            className="block space-y-1 pt-1"
          >
            <Requirement met={feedback.length}>
              At least {String(MIN_PASSWORD_LENGTH)} characters — a short phrase you can
              remember works well
            </Requirement>
            {feedback.different === null ? null : (
              <Requirement met={feedback.different}>
                Different from your current password
              </Requirement>
            )}
          </span>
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
          : {
              hint: (
                <span
                  role="status"
                  aria-live="polite"
                  className={`flex items-center gap-2 ${
                    feedback.confirmation ? 'text-success' : 'text-danger'
                  }`}
                >
                  {feedback.confirmation ? (
                    <Check aria-hidden="true" className="size-4 shrink-0" />
                  ) : (
                    <X aria-hidden="true" className="size-4 shrink-0" />
                  )}
                  {feedback.confirmation
                    ? 'The two passwords match'
                    : 'The two passwords do not match'}
                </span>
              ),
            })}
      />

      <Button type="submit" size="lg" loading={pending} className="w-full sm:w-auto">
        {pending ? 'Changing password' : 'Change password'}
      </Button>
    </form>
  );
}

/** One requirement, ticked or not, announced rather than only coloured. */
function Requirement({
  met,
  children,
}: {
  readonly met: boolean;
  readonly children: React.ReactNode;
}) {
  const Icon = met ? Check : Circle;

  return (
    <span
      role="listitem"
      className={`flex items-center gap-2 ${met ? 'text-success' : 'text-text-muted'}`}
    >
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      <span>
        <span className="sr-only">{met ? 'Met: ' : 'Not yet met: '}</span>
        {children}
      </span>
    </span>
  );
}

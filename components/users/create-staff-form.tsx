'use client';

import { useActionState } from 'react';

import { PasswordRequirements } from '@/components/auth/password-requirements';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { useFormValues } from '@/components/ui/form-values';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { createStaffUserAction } from '@/lib/auth/admin-actions';
import { passwordFeedback, passwordRequirementsMet } from '@/lib/auth/password-feedback';
import { ROLES, type RoleKey } from '@/lib/permissions';
import type { ActionResult } from '@/lib/auth/actions';

/**
 * Create a staff account.
 *
 * The role options are the ones the acting administrator may actually grant,
 * resolved server-side from their own rank. The database refuses anything
 * beyond that regardless, so this is about not offering a choice that will be
 * rejected rather than about preventing one.
 *
 * ## Why every control is held in state
 *
 * Polytos Phase 2, decision B. A Server Action form empties its DOM controls
 * when the action answers, so a refused submission — a phone number already on
 * file is the common one — returned an empty form. The administrator had named
 * a person, chosen their role and composed a temporary password, and got none
 * of it back.
 *
 * This screen is Phase 2's own: creating a staff account and choosing its role
 * *is* user roles and permissions. The client's decision B is to correct each
 * component during the phase responsible for its functionality, and that is
 * this one.
 *
 * The temporary password is held with the rest. It is no more exposed in React
 * state than it was in the input it was typed into, and a password composed to
 * be handed over in person is the worst field on the form to have to invent
 * twice.
 */
export function CreateStaffForm({
  assignableRoles,
}: {
  readonly assignableRoles: readonly RoleKey[];
}) {
  const [state, formAction, pending] = useActionState<ActionResult | undefined, FormData>(
    createStaffUserAction,
    undefined,
  );

  const { values, set, formRef } = useFormValues(
    { fullName: '', phone: '', email: '', roleKey: '', temporaryPassword: '' },
    state,
  );

  return (
    <form ref={formRef} action={formAction} className="space-y-4" noValidate>
      {state?.message !== undefined ? (
        <Alert tone={state.ok ? 'success' : 'danger'}>{state.message}</Alert>
      ) : null}

      <Field
        label="Full name"
        name="fullName"
        autoComplete="name"
        required
        value={values.fullName}
        onChange={(event) => set('fullName', event.target.value)}
        error={state?.fieldErrors?.fullName?.[0]}
        disabled={pending}
      />

      <Field
        label="Phone number"
        name="phone"
        type="tel"
        inputMode="tel"
        required
        value={values.phone}
        onChange={(event) => set('phone', event.target.value)}
        hint="This is what they will sign in with. For example 0772 123 456."
        error={state?.fieldErrors?.phone?.[0]}
        disabled={pending}
      />

      <Field
        label="Email address"
        name="email"
        type="email"
        inputMode="email"
        value={values.email}
        onChange={(event) => set('email', event.target.value)}
        hint="Optional. Used for contact only — sign-in is by phone number."
        error={state?.fieldErrors?.email?.[0]}
        disabled={pending}
      />

      <div className="space-y-1.5">
        <Label htmlFor="roleKey" required>
          Role
        </Label>
        <select
          id="roleKey"
          name="roleKey"
          required
          disabled={pending}
          defaultValue=""
          onChange={(event) => set('roleKey', event.target.value)}
          aria-describedby="roleKey-hint"
          className="min-h-touch bg-surface text-text border-border-strong w-full rounded-lg border px-3 py-2 text-base sm:text-sm"
        >
          <option value="" disabled>
            Choose a role
          </option>
          {assignableRoles.map((role) => (
            <option key={role} value={role}>
              {ROLES[role].label}
            </option>
          ))}
        </select>
        <p id="roleKey-hint" className="text-text-muted text-xs">
          You can only grant roles up to your own level of authority.
        </p>
        {state?.fieldErrors?.roleKey?.[0] !== undefined ? (
          <p role="alert" className="text-danger text-xs font-medium">
            {state.fieldErrors.roleKey[0]}
          </p>
        ) : null}
      </div>

      <PasswordInput
        label="Temporary password"
        name="temporaryPassword"
        autoComplete="new-password"
        required
        value={values.temporaryPassword}
        onChange={(event) => set('temporaryPassword', event.target.value)}
        hint={
          <>
            <span className="block">
              Give it to them in person — it is not shown again, and they must change it
              when they first sign in.
            </span>
            <PasswordRequirements
              feedback={passwordFeedback(values.temporaryPassword, '')}
            />
          </>
        }
        error={state?.fieldErrors?.temporaryPassword?.[0]}
        disabled={pending}
      />

      <Button
        type="submit"
        size="lg"
        loading={pending}
        disabled={
          !passwordRequirementsMet(passwordFeedback(values.temporaryPassword, ''))
        }
        className="w-full sm:w-auto"
      >
        {pending ? 'Creating account' : 'Create staff account'}
      </Button>
    </form>
  );
}

'use client';

import { useActionState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { useFormValues } from '@/components/ui/form-values';
import { updateClientIdentityAction } from '@/lib/clients/actions';
import type { ActionResult } from '@/lib/auth/actions';

/**
 * Correct a client's National Identification Number.
 *
 * Separate from the main edit form because it writes a different table under a
 * different policy, and because a change here is a correction to identity
 * evidence rather than an ordinary edit — it deserves its own deliberate
 * submission rather than riding along with a phone number change.
 *
 * The existing value is shown in full: somebody correcting a number needs to
 * see what is currently recorded in order to compare it with the card.
 */
export function ClientIdentityForm({
  clientId,
  currentNin,
}: {
  readonly clientId: string;
  readonly currentNin: string | null;
}) {
  const [state, formAction, pending] = useActionState<ActionResult | undefined, FormData>(
    updateClientIdentityAction,
    undefined,
  );

  // Held in state so a refusal costs a correction rather than a re-entry. One
  // field, but the field is a fourteen-character number copied off a card —
  // the worst possible thing to have to retype. Same correction as
  // `client-form.tsx`.
  const { values, set, formRef } = useFormValues({ nin: currentNin ?? '' }, state);

  return (
    <form ref={formRef} action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="clientId" value={clientId} />

      {state?.message !== undefined ? (
        <Alert tone={state.ok ? 'success' : 'danger'}>{state.message}</Alert>
      ) : null}

      <Field
        label="National Identification Number"
        name="nin"
        autoCapitalize="characters"
        spellCheck={false}
        value={values.nin}
        onChange={(event) => set('nin', event.target.value)}
        hint="14 characters, beginning CM or CF. Clear the field to remove the recorded number."
        error={state?.fieldErrors?.nin?.[0]}
      />

      <Button type="submit" disabled={pending}>
        {pending ? 'Saving…' : 'Save identification'}
      </Button>
    </form>
  );
}

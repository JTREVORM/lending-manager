'use client';

import { useEffect, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { Check, Circle, X } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { PasswordInput } from '@/components/ui/password-input';
import { getAuthContext } from '@/lib/auth/context';
import { changeOwnPassword } from '@/cloud/password.functions';
import { passwordFeedback, passwordChangeInputSchema } from '@/cloud/password-policy';
import type { ActionResult } from '@/lib/auth/actions';

function Requirement({ met, children }: { met: boolean; children: React.ReactNode }) {
  const Icon = met ? Check : Circle;
  return <span role="listitem" className={`flex items-center gap-2 ${met ? 'text-success' : 'text-text-muted'}`}>
    <Icon aria-hidden="true" className="size-4 shrink-0" />
    <span><span className="sr-only">{met ? 'Met: ' : 'Not yet met: '}</span>{children}</span>
  </span>;
}

export function ChangePasswordForm() {
  const change = useServerFn(changeOwnPassword);
  const [forced, setForced] = useState<boolean | null>(null);
  const [state, setState] = useState<ActionResult>();
  const [pending, setPending] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const feedback = passwordFeedback(newPassword, confirmation);
  useEffect(() => {
    let active = true;
    void getAuthContext().then((result) => {
      if (!active) return;
      if (result.ok) setForced(result.context.mustChangePassword);
      else setState({ ok: false, message: 'Please sign in again.' });
    }).catch(() => { if (active) setState({ ok: false, message: 'Could not load your account. Please reload.' }); });
    return () => { active = false; };
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || forced === null) return;
    const form = new FormData(event.currentTarget);
    const parsed = passwordChangeInputSchema.safeParse({
      ...(forced ? {} : { currentPassword: String(form.get('currentPassword') ?? '') }),
      newPassword: form.get('newPassword'), confirmPassword: form.get('confirmPassword'),
    });
    if (!parsed.success) {
      setState({ ok: false, message: 'Please check the highlighted fields.', fieldErrors: parsed.error.flatten().fieldErrors });
      return;
    }
    setPending(true);
    try {
      const result = await change({ data: parsed.data });
      setState(result);
      if (result.ok && result.redirectTo) {
        // A full navigation discards the previously resolved forced-change tree.
        window.location.replace(result.redirectTo);
        return;
      }
    } catch {
      setState({ ok: false, message: 'Could not change your password. Please try again.' });
    }
    setPending(false);
  }

  return <form onSubmit={submit} className="space-y-4" noValidate>
    {state?.message ? <Alert tone={state.ok ? 'success' : 'danger'}>{state.message}</Alert> : null}
    {forced === null ? <p role="status">Loading account security…</p> : null}
    {forced === false ? <PasswordInput label="Current password" name="currentPassword" autoComplete="current-password" required disabled={pending} error={state?.fieldErrors?.currentPassword?.[0]} /> : null}
    <PasswordInput label="New password" name="newPassword" autoComplete="new-password" required value={newPassword} onChange={(event) => { setNewPassword(event.target.value); setState(undefined); }} hint={
      <span role="list" aria-label="Password requirements" className="block space-y-1 pt-1">
        <Requirement met={feedback.length}>At least 6 characters</Requirement>
        <Requirement met={feedback.number}>At least 1 number</Requirement>
        <Requirement met={feedback.specialCharacter}>At least 1 special character</Requirement>
      </span>
    } disabled={pending || forced === null} error={state?.fieldErrors?.newPassword?.[0]} />
    <PasswordInput label="Confirm new password" name="confirmPassword" autoComplete="new-password" required value={confirmation} onChange={(event) => { setConfirmation(event.target.value); setState(undefined); }} disabled={pending || forced === null} error={state?.fieldErrors?.confirmPassword?.[0]} hint={
      feedback.confirmation === null ? undefined : <span role="status" aria-live="polite" className={`flex items-center gap-2 ${feedback.confirmation ? 'text-success' : 'text-danger'}`}>
        {feedback.confirmation ? <Check aria-hidden="true" className="size-4 shrink-0" /> : <X aria-hidden="true" className="size-4 shrink-0" />}
        {feedback.confirmation ? 'Password matches' : 'Passwords do not match'}
      </span>
    } />
    <Button type="submit" size="lg" loading={pending} disabled={forced === null} className="w-full sm:w-auto">{pending ? 'Updating password' : 'Update password'}</Button>
  </form>;
}

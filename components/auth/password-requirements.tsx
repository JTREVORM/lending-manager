'use client';

/**
 * The live requirements list beneath a password field.
 *
 * The Lovable design's three lines — six characters, one number, one special
 * character — each ticking green the moment the password satisfies them and
 * reverting the moment it stops. One component rather than a copy per form,
 * because the staff-registration, client-login, temporary-password, reset and
 * change screens all show the same list, and five copies is how four of them
 * end up out of date.
 *
 * Rendered inside `PasswordInput`'s `hint` slot, which is a `<p>`: everything
 * here is therefore inline elements carrying list roles, not `<ul>`/`<li>`.
 */
import { Check, Circle, X } from 'lucide-react';

import type { PasswordFeedback } from '@/lib/auth/password-feedback';

export function PasswordRequirements({
  feedback,
}: {
  readonly feedback: PasswordFeedback;
}) {
  return (
    <span role="list" aria-label="Password requirements" className="block space-y-1 pt-1">
      <Requirement met={feedback.length}>At least 6 characters</Requirement>
      <Requirement met={feedback.number}>At least 1 number</Requirement>
      <Requirement met={feedback.specialCharacter}>
        At least 1 special character
      </Requirement>
    </span>
  );
}

/** One requirement, ticked or not, announced rather than only coloured. */
export function Requirement({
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

/**
 * Whether the two passwords match, once there is a confirmation to compare.
 *
 * Silent until the confirmation box has something in it: telling somebody
 * their passwords do not match before they have typed the second one is noise.
 */
export function PasswordMatch({ matches }: { readonly matches: boolean | null }) {
  if (matches === null) return null;

  return (
    <span
      role="status"
      aria-live="polite"
      className={`flex items-center gap-2 ${matches ? 'text-success' : 'text-danger'}`}
    >
      {matches ? (
        <Check aria-hidden="true" className="size-4 shrink-0" />
      ) : (
        <X aria-hidden="true" className="size-4 shrink-0" />
      )}
      {matches ? 'The two passwords match' : 'The two passwords do not match'}
    </span>
  );
}

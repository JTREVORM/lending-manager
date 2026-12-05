'use client';

import type { ReactNode } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  MEMBERSHIP_SETTINGS,
  type MembershipSettingsSection,
} from '@/lib/domain/membership-settings';

/**
 * The shared furniture of a Membership Settings section.
 *
 * Every section is the same shape, and it is the shape the brief's §7 asks
 * for: *"Open Membership Settings → Configure rules → Review effects → Save
 * settings → Relevant functionality becomes available."*
 *
 *   1. the availability switch, first, because an activity the business is
 *      not offering makes the rest of the section advisory;
 *   2. the rules;
 *   3. what saving them will do, stated before the button rather than after;
 *   4. one Save.
 *
 * No draft, no approve, no publish, no activate. The database does those five
 * steps in one transaction behind the single button, which is the whole of
 * Phase 8 in one sentence.
 */

/**
 * The availability switch, and the explanation the business owes whoever is
 * turned away while it is off.
 *
 * The reason field appears only when the switch is off, because a reason for
 * something that is being offered is text nobody will ever read — and the
 * database's paired constraints refuse to store one.
 */
export function AvailabilitySwitch({
  settingKey,
  name,
  reasonName,
  offered,
  onOfferedChange,
  reason,
  onReasonChange,
  error,
  reasonError,
  inUse,
}: {
  readonly settingKey: string;
  readonly name: string;
  readonly reasonName: string;
  readonly offered: boolean;
  readonly onOfferedChange: (value: boolean) => void;
  readonly reason: string;
  readonly onReasonChange: (value: string) => void;
  readonly error?: string;
  readonly reasonError?: string;
  /**
   * What is already relying on this activity — "14 open savings accounts".
   * Shown only when the Owner is switching it off, because that is the only
   * time it changes anything, and it is what §8 asks be explained before an
   * authorized confirmation is given.
   */
  readonly inUse?: string;
}) {
  const setting = MEMBERSHIP_SETTINGS[settingKey];

  return (
    <div className="min-w-0 space-y-3 sm:col-span-2">
      <label className="border-border bg-surface-sunken flex min-w-0 items-start gap-3 rounded-md border p-3">
        <input
          type="checkbox"
          name={name}
          checked={offered}
          onChange={(event) => onOfferedChange(event.target.checked)}
          className="accent-accent mt-0.5 size-4 shrink-0"
        />
        <span className="min-w-0">
          <span className="text-text block text-sm font-medium">{setting?.label}</span>
          <span className="text-text-muted mt-0.5 block text-xs">
            {setting?.consequence ?? setting?.question}
          </span>
        </span>
      </label>

      {error === undefined ? null : (
        <p role="alert" className="text-danger text-xs">
          {error}
        </p>
      )}

      {offered ? null : (
        <div className="min-w-0 space-y-1.5">
          <label htmlFor={reasonName} className="text-text block text-sm font-medium">
            What should people be told?
          </label>
          <textarea
            id={reasonName}
            name={reasonName}
            value={reason}
            onChange={(event) => onReasonChange(event.target.value)}
            rows={2}
            maxLength={500}
            placeholder="Shown to staff and to members wherever this would otherwise be available."
            aria-invalid={reasonError !== undefined}
            className="bg-surface text-text border-border-strong focus-visible:border-accent min-h-touch w-full rounded-lg border px-4 py-3 text-base focus-visible:[box-shadow:var(--ring-focus)] focus-visible:outline-none md:rounded-sm md:px-2.5 md:py-1.5 md:text-[13px]"
          />
          {reasonError === undefined ? null : (
            <p role="alert" className="text-danger text-xs">
              {reasonError}
            </p>
          )}
          {inUse === undefined ? null : (
            <Alert tone="warning" title="This is in use">
              {inUse}
            </Alert>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The explicit authorized confirmation §8 requires.
 *
 * Shown only when the Owner has actually turned something off that is in use.
 * A confirmation box that is always on screen is one that is always ticked,
 * which is the opposite of a confirmation.
 */
export function RetrospectiveConfirmation({
  checked,
  onChange,
  what,
}: {
  readonly checked: boolean;
  readonly onChange: (value: boolean) => void;
  readonly what: string;
}) {
  return (
    <div className="sm:col-span-2">
      <label className="border-warning/35 bg-warning-surface flex min-w-0 items-start gap-3 rounded-md border p-3">
        <input
          type="checkbox"
          name="confirmAffectsExistingMembers"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          className="accent-accent mt-0.5 size-4 shrink-0"
        />
        <span className="text-text text-sm">{what}</span>
      </label>
    </div>
  );
}

/**
 * What saving will do, in the business's terms, immediately above the button.
 *
 * The brief's §8 asks that changes affecting future applications be
 * distinguished from changes affecting existing members. They are not the same
 * sentence and they are not equally reassuring, so both are stated — every
 * time, on every section, because an Owner should never have to remember
 * which kind of setting they are editing.
 */
export function SettingsEffects({
  children,
  existing,
}: {
  readonly children?: ReactNode;
  /** The counts, where there is anything to count. */
  readonly existing?: ReactNode;
}) {
  return (
    <Alert tone="info" title="What saving this does">
      <p>
        These rules apply to <strong>applications taken from now on</strong>.
      </p>
      <p className="mt-2">
        Nothing already agreed changes: an approved loan keeps its rate, its term and
        every repayment date; savings already recorded keep their balances and their
        qualifying months; benefit decisions already taken stand; and every existing
        member stays on the terms they accepted.
      </p>
      {existing}
      {children}
    </Alert>
  );
}

/** The one button, with the result of the last attempt above it. */
export function SettingsFooter({
  pending,
  result,
  label,
}: {
  readonly pending: boolean;
  readonly result: { readonly ok: boolean; readonly message?: string } | undefined;
  readonly label: string;
}) {
  return (
    <div className="min-w-0 space-y-3">
      {result?.ok === true && result.message !== undefined ? (
        <Alert tone="success">{result.message}</Alert>
      ) : null}
      {result?.ok === false && result.message !== undefined ? (
        <Alert tone="danger">{result.message}</Alert>
      ) : null}

      <Button type="submit" loading={pending}>
        {pending ? 'Saving…' : label}
      </Button>
    </div>
  );
}

/** A read-only section, for a reader who may see the terms and not change them. */
export function ReadOnlySection({
  section,
  children,
}: {
  readonly section: MembershipSettingsSection;
  readonly children: ReactNode;
}) {
  return (
    <Card>
      <dl className="grid min-w-0 gap-4 sm:grid-cols-2" data-section={section}>
        {children}
      </dl>
    </Card>
  );
}

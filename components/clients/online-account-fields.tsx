'use client';

import { PasswordRequirements } from '@/components/auth/password-requirements';
import { Field } from '@/components/ui/field';
import { PasswordInput } from '@/components/ui/password-input';
import { FormSection, FullWidth } from './form-section';
import { passwordFeedback } from '@/lib/auth/password-feedback';

/** The three answers the online-account block collects. */
export interface OnlineAccountValues {
  createLogin: boolean;
  loginPhone: string;
  temporaryPassword: string;
}

/**
 * The optional "create an online account" block at the foot of a form.
 *
 * Phase 3 §3 and §4. One component for client registration and for membership
 * enrolment, because the decision is the same one in both places and two
 * copies of a credential field is how they drift apart.
 *
 * ## Optional, and visibly so
 *
 * The box is unticked. Nothing below it exists until it is ticked, and leaving
 * it alone has to register the customer exactly as it did before Phase 3 —
 * which is also what the Server Action does: it reads the box first and parses
 * none of this when it is clear. An officer at a counter with a customer who
 * does not own a smartphone should not have to think about any of it.
 *
 * ## Why the sign-in number is its own field
 *
 * It is prefilled from the number the customer registered with, because that
 * is the right answer nearly every time. But it is a separate answer, because
 * the registered number is sometimes a relative's handset or a shop line, and
 * the person signing in holds a different one. Making them the same field
 * would mean editing a customer's identity record in order to fix a login.
 *
 * Left blank, the number above is used. That is stated in the hint rather than
 * copied into the box on every keystroke, which would fight an officer typing
 * a different one.
 *
 * ## The password
 *
 * Typed by the officer and handed over in person. It is held in form state
 * with the rest of the answers — no more exposed there than in the input it
 * was typed into, and a password composed to be read aloud once is the worst
 * field on a form to have to invent twice after a refusal. It is never
 * returned by the action, never logged and never shown again, and the account
 * is created already owing a change, which the database enforces rather than
 * a redirect.
 */
export function OnlineAccountFields({
  values,
  onChange,
  fieldError,
  disabled = false,
  fallbackPhone,
  description,
}: {
  readonly values: OnlineAccountValues;
  /**
   * Record one or more answers. `merge` from `useFormValues`, which the host
   * form already holds — a partial update rather than a per-field setter,
   * because the host's value type is wider than this block's and a generic
   * setter cannot be narrowed to it.
   */
  readonly onChange: (changes: Partial<OnlineAccountValues>) => void;
  readonly fieldError: (name: string) => string | undefined;
  readonly disabled?: boolean;
  /** The number used when the sign-in field is left blank. */
  readonly fallbackPhone?: string;
  readonly description?: string;
}) {
  const boxError = fieldError('createLogin');

  return (
    <FormSection
      title="Online account"
      description={
        description ??
        'Optional. An online account lets the customer check their own loans, repayments and balances. You can also create one later from their page.'
      }
    >
      <FullWidth>
        <label className="border-border bg-surface-raised min-h-touch flex cursor-pointer items-start gap-3 rounded-lg border p-3">
          <input
            type="checkbox"
            name="createLogin"
            value="on"
            checked={values.createLogin}
            onChange={(event) => {
              onChange({ createLogin: event.target.checked });
            }}
            disabled={disabled}
            className="accent-accent mt-0.5 size-5 shrink-0"
          />
          <span className="min-w-0">
            <span className="text-text block text-sm font-semibold">
              Create online account for this customer
            </span>
            <span className="text-text-muted block text-[13px]">
              They will sign in with their phone number and a temporary password you give
              them, and will be asked to change it straight away.
            </span>
          </span>
        </label>

        {boxError !== undefined ? (
          <p role="alert" className="text-danger mt-1.5 text-xs font-medium">
            {boxError}
          </p>
        ) : null}
      </FullWidth>

      {values.createLogin ? (
        <>
          <Field
            label="Phone number for signing in"
            name="loginPhone"
            type="tel"
            inputMode="tel"
            autoComplete="off"
            value={values.loginPhone}
            onChange={(event) => {
              onChange({ loginPhone: event.target.value });
            }}
            hint={
              fallbackPhone !== undefined && fallbackPhone !== ''
                ? `Leave blank to use ${fallbackPhone}.`
                : 'Leave blank to use the number above.'
            }
            error={fieldError('loginPhone')}
            disabled={disabled}
          />

          <PasswordInput
            label="Temporary password"
            name="temporaryPassword"
            autoComplete="new-password"
            required
            value={values.temporaryPassword}
            onChange={(event) => {
              onChange({ temporaryPassword: event.target.value });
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
            error={fieldError('temporaryPassword')}
            disabled={disabled}
          />
        </>
      ) : null}
    </FormSection>
  );
}

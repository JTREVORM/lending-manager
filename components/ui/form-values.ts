'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';

/**
 * The answers a form is holding, kept through a refused submission.
 *
 * ## Why a form has to hold its own answers at all
 *
 * A Server Action form with uncontrolled inputs loses everything the moment
 * the action answers. That is tolerable when the answer is "recorded". It is
 * not tolerable when the answer is "no": the operator is told to correct one
 * field and handed an empty form, so a refusal costs a complete re-entry
 * rather than a correction. On the capital screen that meant twenty million
 * shillings, a funder, a date and a bank slip reference retyped on every
 * attempt — and since the same screen highlighted nothing, retyped without
 * ever learning what was wrong.
 *
 * So the answers live in React state, and are cleared on success only.
 *
 * ## And why that is not sufficient on its own
 *
 * React empties a form's DOM controls once its action settles. For an
 * `<input>` that is invisible, because the value is re-applied from state on
 * the render that follows. For a `<select>` it is not: the reset moves the
 * element onto its first option, the `value` prop React is holding has not
 * changed, so there is nothing for the reconciler to write back. The element
 * and the state quietly disagree, and `formData` on the next submission
 * carries the empty one.
 *
 * The symptom is narrow and nasty. After a rejected submission every typed
 * answer survives and the pickers silently fall back to "Choose an account",
 * so an operator correcting the one field the screen complained about submits
 * again with no account chosen and is refused a second time, for something
 * else. Remounting the pickers when the result arrives does not help: the
 * reset happens in the same commit, after the new element is in place.
 *
 * `formRef` therefore has to be attached to the `<form>`, and the values are
 * written back into its selects after that commit, from the state that was
 * never lost — only where the two differ, so typing never fights the user.
 *
 * A checkbox has the same problem for the same reason, and Phase 3 is where it
 * first mattered: the optional "create an online account" box at the foot of
 * client registration is what decides whether the two credential fields below
 * it are even on the screen. A refusal that silently unticked it would hide
 * the fields the officer had just filled in, and the next submission would
 * register the customer with no login at all — the opposite of what was
 * asked for, reported as a success. Booleans are therefore written back to
 * `checked` alongside the selects.
 */
export interface FormValues<Values extends object> {
  /** What the controls should show. Pass each one `value={values.x}`. */
  readonly values: Values;
  /** Record one answer, from a control's `onChange`. */
  readonly set: <Name extends keyof Values>(name: Name, value: Values[Name]) => void;
  /** Record several at once, where one answer invalidates another. */
  readonly merge: (changes: Partial<Values>) => void;
  /** Attach to the `<form>`. Without it the selects cannot be restored. */
  readonly formRef: RefObject<HTMLFormElement | null>;
}

export function useFormValues<Values extends object>(
  /** Every field the form collects, empty. Also what a success resets to. */
  blank: Values,
  /**
   * The current action result. Compared by identity, so pass the value
   * `useActionState` returned rather than a fresh object.
   */
  result: { readonly ok: boolean } | undefined,
): FormValues<Values> {
  const [values, setValues] = useState<Values>(blank);

  // Cleared during render rather than in an effect, so the emptied form is
  // the first thing painted after a success, and guarded by the previous
  // result so it happens once per answer instead of on every keystroke.
  const [settled, setSettled] = useState<{ readonly ok: boolean } | undefined>(undefined);

  if (result !== settled) {
    setSettled(result);
    if (result?.ok === true) setValues(blank);
  }

  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    const form = formRef.current;
    if (form === null) return;

    for (const [name, value] of Object.entries(values)) {
      const control = form.elements.namedItem(name);

      if (typeof value === 'boolean') {
        if (
          control instanceof HTMLInputElement &&
          control.type === 'checkbox' &&
          control.checked !== value
        ) {
          control.checked = value;
        }
        continue;
      }

      if (typeof value !== 'string') continue;

      if (control instanceof HTMLSelectElement && control.value !== value) {
        control.value = value;
      }
    }
  }, [result, values]);

  return {
    values,
    set: (name, value) => {
      setValues((current) => ({ ...current, [name]: value }));
    },
    merge: (changes) => {
      setValues((current) => ({ ...current, ...changes }));
    },
    formRef,
  };
}

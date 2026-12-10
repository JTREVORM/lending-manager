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

/**
 * Write the held answers back into a form's selects and checkboxes.
 *
 * Extracted so the two hooks below share one implementation of the part that
 * is actually subtle. The header explains why it is needed at all; the short
 * version is that React's post-action reset moves a `<select>` onto its first
 * option without changing the `value` prop it is holding, so the element and
 * the state quietly disagree and the next submission carries the empty one.
 */
function useControlWriteBack<Values extends object>(
  values: Values,
  result: { readonly ok: boolean } | undefined,
  formRef: RefObject<HTMLFormElement | null>,
): void {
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
  }, [formRef, result, values]);
}

/**
 * The same, for a form that edits something that already exists.
 *
 * ## Why a settings form cannot use `useFormValues`
 *
 * `useFormValues` empties itself on success, which is right for a form that
 * records a new thing: the next deposit is not the last one. A settings form
 * is the opposite — it shows the business's current configuration, and after
 * a successful save the answers on the screen *are* the configuration. Reset
 * it to what it opened with and an Owner who has just raised the registration
 * fee to 7,500 watches the field snap back to 5,000 under a message saying it
 * was saved. They would reasonably conclude it had not been.
 *
 * So this one never clears. It re-seeds only when the server sends different
 * values — which happens after a save, because the action revalidates the
 * page — and that re-seed is what reconciles the form with what was actually
 * stored, rather than with what was typed.
 *
 * Refused submissions keep every answer, which is the whole point: §13 of the
 * Phase 8 brief asks that valid information survive a failed submission, and
 * a settings screen with thirty controls is where that matters most.
 */
export function useSettingsFormValues<Values extends object>(
  /** What the business currently has stored, from the server. */
  stored: Values,
  result: { readonly ok: boolean } | undefined,
): FormValues<Values> {
  const [values, setValues] = useState<Values>(stored);

  // Compared field by field rather than by identity: the server sends a fresh
  // object on every render, and re-seeding on identity would overwrite what
  // the Owner is in the middle of typing.
  const [seeded, setSeeded] = useState<Values>(stored);

  const changed = (Object.keys(stored) as (keyof Values)[]).some(
    (key) => stored[key] !== seeded[key],
  );

  if (changed) {
    setSeeded(stored);
    setValues(stored);
  }

  const formRef = useRef<HTMLFormElement>(null);

  useControlWriteBack(values, result, formRef);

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

  useControlWriteBack(values, result, formRef);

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

/**
 * The same, for a form whose field names are not known when it is written.
 *
 * The one-page loan application repeats a block of guarantor fields and a
 * block of collateral fields as many times as the staff member needs, so its
 * names are `guarantor.2.phone` rather than a fixed list. Everything above
 * applies unchanged — a refusal must not cost a re-entry, and a `<select>`
 * must be written back after React's post-action reset — but the record of
 * answers has to grow as blocks are added.
 *
 * It never clears itself: the application navigates away on success, so the
 * only reset that matters is the one this hook exists to undo.
 */
export interface DynamicAnswers {
  /** Every answer held, by field name. */
  readonly values: Readonly<Record<string, string | boolean>>;
  /** One answer as text, or the fallback where it has not been given. */
  readonly text: (name: string, fallback?: string) => string;
  /** One answer as a tick. */
  readonly flag: (name: string) => boolean;
  readonly set: (name: string, value: string | boolean) => void;
}

/**
 * The form element's ref is returned beside the answers rather than on them,
 * so a component can hand the answers to a child without handing it a ref:
 * `react-hooks/refs` reads passing an object that carries one as reading the
 * ref during render, and it is right to — the child has no business with it.
 */
export interface DynamicFormValues extends DynamicAnswers {
  /** Attach to the `<form>`. Without it the selects cannot be restored. */
  readonly formRef: RefObject<HTMLFormElement | null>;
}

export function useDynamicFormValues(
  result: { readonly ok: boolean } | undefined,
): DynamicFormValues {
  const [values, setValues] = useState<Record<string, string | boolean>>({});

  const formRef = useRef<HTMLFormElement>(null);

  useControlWriteBack(values, result, formRef);

  return {
    values,
    text: (name, fallback = '') => {
      const held = values[name];
      return typeof held === 'string' ? held : fallback;
    },
    flag: (name) => values[name] === true,
    set: (name, value) => {
      setValues((current) => ({ ...current, [name]: value }));
    },
    formRef,
  };
}

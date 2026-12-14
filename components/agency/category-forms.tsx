'use client';

import { useActionState, useState, useSyncExternalStore, type ReactNode } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field, SelectField } from '@/components/ui/field';
import { useFormValues } from '@/components/ui/form-values';
import type { AgencyActionResult } from '@/lib/agency/actions';

function subscribeToHydration() {
  return () => undefined;
}

/**
 * The provider category register's forms — Phase 7, F16.
 *
 * ## One component for three forms
 *
 * Registering a category, revising one and retiring one are three Server
 * Actions over the same table, and the forms that call them differ only in
 * which fields they carry and what each field says. Written as three
 * components they were three copies of the same twelve-field layout, with the
 * revise form a near superset of the register form, and they cost 3.9 KB
 * gzipped of a budget `tests/integration/bundle.test.ts` caps for the whole
 * application.
 *
 * So the field list is data, assembled on the server by
 * `app/(app)/agency/categories/page.tsx`, and this file is the one renderer.
 * Every label, hint, legend and option text is therefore rendered where every
 * other word on the screen is rendered, and none of it is in the browser's
 * bundle — the division `provider-provisioning.tsx` keeps with
 * `provisioning-forms.tsx`, taken one step further because here the *shape*
 * differs too and not only the words.
 *
 * ## Why these are client components at all
 *
 * Because of what a refusal costs otherwise. A Server Action form with
 * uncontrolled inputs loses every answer the moment the action replies, so an
 * Owner told to correct one field is handed an empty form — and on this
 * screen that is a code, a name, a module, two accounts, two money models,
 * four direction boxes and a reason, retyped. `useFormValues` holds them and
 * writes the selects back after React empties the settled form, for the
 * reasons its own header sets out.
 *
 * ## Why no form hides itself
 *
 * Each is rendered only for somebody holding `agency:providers`, which is the
 * one thing the page can know. Whether the accounts named are of the right
 * kind, whether a narrowing would orphan a provider already registered on a
 * model, whether the code is taken: all of that is checked by the database
 * inside the transaction that writes the row, and its refusals are written to
 * be read. A control greyed out from data read when the page rendered would
 * be deciding on a stale fact and explaining nothing.
 */

/** One choice in a select, or one box in a group. */
export interface Choice {
  readonly value: string;
  readonly label: string;
}

/** A field the register's forms can carry. */
export type CategoryField =
  | {
      readonly kind: 'text';
      readonly name: string;
      readonly label: string;
      readonly required?: boolean;
      readonly hint?: ReactNode;
      /** Across both columns, for a field whose hint is a paragraph. */
      readonly wide?: boolean;
    }
  | {
      readonly kind: 'select';
      readonly name: string;
      readonly label: string;
      readonly required?: boolean;
      readonly hint?: ReactNode;
      readonly placeholder?: string;
      readonly options: readonly Choice[];
      /** What the control shows before anybody answers. */
      readonly initial?: string;
      readonly wide?: boolean;
    }
  | {
      readonly kind: 'checkboxes';
      readonly name: string;
      readonly legend: string;
      readonly hint?: ReactNode;
      readonly options: readonly Choice[];
      /** Which boxes start ticked, and what a success resets them to. */
      readonly initial?: readonly string[];
    };

const BOX =
  'border-border bg-surface-sunken flex min-w-0 items-start gap-3 rounded-md border p-2.5';

/**
 * A set of ticked boxes, cleared when the action succeeds.
 *
 * `useFormValues` restores selects and single booleans after React empties a
 * settled form, and it is the right tool for both. It is not the right tool
 * for a *set* of boxes sharing one name: there is no single control to write a
 * value back to, and `form.elements.namedItem` on a repeated name returns a
 * RadioNodeList rather than an element. So a group keeps its own state, reset
 * on exactly the same signal and for the same reason — a refusal must not
 * cost the operator the answers they already gave.
 *
 * Reset during render rather than in an effect, guarded by the previous
 * result, so the emptied form is the first thing painted after a success
 * instead of flashing the old answers for a frame.
 */
function useTicked(
  initial: Readonly<Record<string, readonly string[]>>,
  result: { readonly ok: boolean } | undefined,
): readonly [
  Readonly<Record<string, readonly string[]>>,
  (name: string, value: string, next: boolean) => void,
] {
  const [ticked, setTicked] = useState(initial);
  const [settled, setSettled] = useState<{ readonly ok: boolean } | undefined>(undefined);

  if (result !== settled) {
    setSettled(result);
    if (result?.ok === true) setTicked(initial);
  }

  return [
    ticked,
    (name, value, next) => {
      setTicked((current) => {
        const held = current[name] ?? [];
        return {
          ...current,
          [name]: next ? [...held, value] : held.filter((entry) => entry !== value),
        };
      });
    },
  ];
}

/**
 * One of the register's three forms.
 *
 * `fields` is the form. The page builds it, so adding a field to the revise
 * form is a line there rather than a branch here, and nothing about the words
 * reaches the browser.
 */
export function CategoryForm({
  action,
  fields,
  submit,
  empty,
}: {
  readonly action: (
    previous: AgencyActionResult | undefined,
    formData: FormData,
  ) => Promise<AgencyActionResult>;
  readonly fields: readonly CategoryField[];
  readonly submit: string;
  /**
   * Shown instead of the form when it has nothing to act on — a revise or
   * retire form with no category registered yet. Rendered on the server.
   */
  readonly empty?: ReactNode;
}) {
  const [result, run, pending] = useActionState<AgencyActionResult | undefined, FormData>(
    action,
    undefined,
  );
  // A controlled field edited in server-rendered HTML can lose that value on
  // the first React update. Enable the controls when their handlers are ready.
  const hydrated = useSyncExternalStore(
    subscribeToHydration,
    () => true,
    () => false,
  );

  const blank: Record<string, string> = {};
  const ticks: Record<string, readonly string[]> = {};
  for (const field of fields) {
    if (field.kind === 'checkboxes') ticks[field.name] = field.initial ?? [];
    else blank[field.name] = field.kind === 'select' ? (field.initial ?? '') : '';
  }

  const { values, set, formRef } = useFormValues<Record<string, string>>(blank, result);
  const [ticked, tick] = useTicked(ticks, result);

  const errors = result?.fieldErrors ?? {};

  if (empty !== undefined) return <Alert tone="info">{empty}</Alert>;

  return (
    <>
      {result?.message === undefined ? null : (
        <Alert tone={result.ok ? 'success' : 'danger'} className="mb-3">
          {result.message}
        </Alert>
      )}

      <form ref={formRef} action={run} className="grid min-w-0 gap-4 sm:grid-cols-2">
        {fields.map((field) => {
          if (field.kind === 'checkboxes') {
            const chosen = ticked[field.name] ?? [];
            return (
              <fieldset key={field.name} className="min-w-0 sm:col-span-2">
                <legend className="text-text text-sm font-medium">{field.legend}</legend>
                {field.hint === undefined ? null : (
                  <p className="text-text-muted mt-0.5 text-xs">{field.hint}</p>
                )}
                <div className="mt-2 grid min-w-0 gap-2 sm:grid-cols-2">
                  {field.options.map((option) => (
                    <label key={option.value} className={BOX}>
                      <input
                        type="checkbox"
                        name={field.name}
                        value={option.value}
                        disabled={!hydrated}
                        checked={chosen.includes(option.value)}
                        onChange={(event) => {
                          tick(field.name, option.value, event.target.checked);
                        }}
                        className="accent-accent mt-0.5 size-4 shrink-0"
                      />
                      <span className="text-text text-sm">{option.label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            );
          }

          const common = {
            label: field.label,
            name: field.name,
            required: field.required ?? false,
            hint: field.hint,
            error: errors[field.name]?.[0],
            disabled: !hydrated,
            value: values[field.name] ?? '',
          };

          return (
            <div
              key={field.name}
              className={field.wide === true ? 'min-w-0 sm:col-span-2' : 'min-w-0'}
            >
              {field.kind === 'select' ? (
                <SelectField
                  {...common}
                  placeholder={field.placeholder}
                  options={field.options}
                  onChange={(event) => {
                    set(field.name, event.target.value);
                  }}
                />
              ) : (
                <Field
                  {...common}
                  onChange={(event) => {
                    set(field.name, event.target.value);
                  }}
                />
              )}
            </div>
          );
        })}

        <div className="sm:col-span-2">
          <Button
            type="submit"
            size="sm"
            variant="save"
            loading={pending}
            disabled={!hydrated}
          >
            {submit}
          </Button>
        </div>
      </form>
    </>
  );
}

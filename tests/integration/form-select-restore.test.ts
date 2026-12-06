import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

import { describe, expect, it } from 'vitest';

/**
 * Every picker in a form that restores its own answers must record them.
 *
 * ## The defect this exists to stop
 *
 * `useFormValues` holds a form's answers in React state so that a refused
 * submission does not empty the screen, and — because React resets a
 * `<select>` when a Server Action settles, without changing any prop the
 * reconciler can see — it writes those answers *back into the form's selects*
 * after every render.
 *
 * That write-back is keyed by control name. So a select whose name is one of
 * the hook's keys, but which records nothing when it is used, is actively
 * reset by it: the state's value for that name stays empty, and the first
 * keystroke in any other field re-runs the effect and puts the picker back on
 * its placeholder.
 *
 * Phase 6 shipped exactly that in the provider terms revision form. The
 * symptom is as bad as it gets for an operator: choose a provider, type a
 * rate, press the button, and nothing happens at all. Nothing happens because
 * the form fails its own `required` check on a control the operator *did*
 * answer, and a browser reports that as a tooltip on a control that may be
 * scrolled out of view. No refusal, no message, nothing recorded.
 *
 * ## What is and is not allowed
 *
 * A select in a restoring form is fine either controlled (`value={...}`) or
 * uncontrolled with a change handler that records the choice — the second is
 * the pattern most of these forms use, and it is safe for the same reason:
 * the state and the control agree, so the write-back writes back what was
 * chosen. What is not allowed is a picker that is neither, including a local
 * wrapper component that accepts no change handler at all and therefore
 * cannot be made to record one.
 *
 * It took a browser to find and no unit test could have, so this is a static
 * sweep over the source rather than a test of one component: the next form to
 * reach for a convenient local `<Chooser>` would reintroduce it in a module
 * nobody was looking at.
 */

/** Every tracked `.tsx` under the application that uses the hook. */
function filesUsingTheHook(): readonly string[] {
  const tracked = execFileSync('git', ['ls-files', 'app', 'components'], {
    encoding: 'utf8',
  })
    .split('\n')
    .filter((path) => path.endsWith('.tsx'));

  // The call is often generic — `useFormValues<TermsRevisionValues>(` — so
  // this matches the name and not the parenthesis. An earlier draft of this
  // sweep looked for `useFormValues(` and quietly excluded the one file the
  // defect was in.
  return tracked.filter((path) => /\buseFormValues\b/.test(readFileSync(path, 'utf8')));
}

/**
 * Split a module into its components, by the declarations that start them.
 *
 * Crude on purpose: the question each chunk has to answer is "does this
 * component restore its answers, and what does it render", and a chunk that
 * runs on into the next component can only make this sweep stricter.
 */
function components(source: string): readonly { name: string; body: string }[] {
  const starts = [...source.matchAll(/^(?:export )?(?:function|const) (\w+)/gm)];
  return starts.map((match, index) => ({
    name: match[1] ?? '?',
    body: source.slice(match.index, starts[index + 1]?.index ?? source.length),
  }));
}

/**
 * The opening tag of every `<select>` rendered in a chunk of source.
 *
 * The space after the tag name is what keeps prose out: three of these files
 * discuss `<select>` in a comment about this very hook, and a comment is not
 * a control. Every select this sweep is about carries attributes.
 */
function selectTags(body: string): readonly string[] {
  return [...body.matchAll(/<select\s[^>]*>/g)].map((match) => match[0]);
}

/** A component that holds its answers: `useFormValues(` or `useFormValues<`. */
const RESTORES = /\buseFormValues\s*[<(]/;

/** A control that neither shows the state nor records a change. */
function records(tag: string): boolean {
  return /\bvalue=\{/.test(tag) || /\bon(?:Change|ValueChange)=/.test(tag);
}

describe('a form that restores its answers', () => {
  const files = filesUsingTheHook();

  it('finds the forms to check', () => {
    // A sweep that silently found nothing would pass for ever.
    expect(files.length).toBeGreaterThan(5);
  });

  it.each(files)('%s renders no picker that records nothing', (path) => {
    const source = readFileSync(path, 'utf8');
    const chunks = components(source);

    // Pickers defined in this file that cannot record a choice at all: their
    // own select is uncontrolled and they take no change handler, so no
    // caller can fix them from outside. `Chooser` in `provisioning-forms.tsx`
    // is one, and is correct in the eight panels that do not restore.
    const silentWrappers = chunks
      .filter(
        (chunk) =>
          !RESTORES.test(chunk.body) &&
          selectTags(chunk.body).length > 0 &&
          !selectTags(chunk.body).some((tag) => records(tag)) &&
          !/\bon(?:Change|ValueChange)[?=:]/.test(chunk.body),
      )
      .map((chunk) => chunk.name);

    for (const chunk of chunks) {
      if (!RESTORES.test(chunk.body)) continue;

      expect(
        selectTags(chunk.body).filter((tag) => !records(tag)),
        `${chunk.name} restores its answers and renders a <select> that records nothing`,
      ).toEqual([]);

      for (const wrapper of silentWrappers) {
        expect(
          chunk.body.includes(`<${wrapper}`),
          `${chunk.name} restores its answers and renders <${wrapper}>, which records nothing`,
        ).toBe(false);
      }
    }
  });
});

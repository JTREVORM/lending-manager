import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  MEMBERSHIP_SETTINGS,
  MEMBERSHIP_SETTINGS_SECTIONS,
  MEMBERSHIP_SETTING_KEYS,
  MONTH_ANCHORS,
  MONTH_ANCHOR_CONSEQUENCES,
  MONTH_ANCHOR_EXAMPLES,
  MONTH_ANCHOR_LABELS,
  REQUIRED_MEMBERSHIP_DECISIONS,
  describeMissingSettings,
  isMonthAnchor,
  settingLabel,
  settingQuestion,
  settingSection,
} from '@/lib/domain/membership-settings';

/**
 * The words the settings screen uses, held to what they have to be.
 *
 * ## Why a vocabulary needs tests at all
 *
 * Two of Phase 8's instructions are about language rather than behaviour:
 * *"Do not display raw database field names to ordinary users"* and *"Do not
 * invent financial terms on behalf of the company."* Neither can be caught by
 * a type — `label: 'qualifying_months_consecutive'` typechecks perfectly —
 * and both are the kind of thing that decays one hurried commit at a time.
 *
 * The third instruction these tests carry is §5's: *"Where the Owner has not
 * configured a required decision, explain exactly which setting is missing."*
 * The database answers that in `membership_activity_readiness()`, as a list
 * of keys, and this file is what guarantees every key it can return has words
 * on this side. A key with no entry would reach the screen as itself — which
 * is the raw field name the brief forbids, arriving by the exact route the
 * brief was worried about.
 */
describe('the settings vocabulary', () => {
  it('gives every setting a section, a label and a question', () => {
    expect(MEMBERSHIP_SETTING_KEYS.length).toBeGreaterThan(20);

    for (const key of MEMBERSHIP_SETTING_KEYS) {
      const descriptor = MEMBERSHIP_SETTINGS[key];

      expect(descriptor, key).toBeDefined();
      expect(MEMBERSHIP_SETTINGS_SECTIONS, key).toContain(descriptor?.section);

      // A label is what the control is called and a question is what it asks.
      // Both, because a label alone leaves the Owner deciding what "Interest
      // basis" means for their business, which is where an invented term
      // creeps in.
      expect(descriptor?.label.length, key).toBeGreaterThan(2);
      expect(descriptor?.question.length, key).toBeGreaterThan(10);
      expect(descriptor?.question, key).toMatch(/\?$/);
    }
  });

  it('shows no database identifier to a reader', () => {
    for (const key of MEMBERSHIP_SETTING_KEYS) {
      const descriptor = MEMBERSHIP_SETTINGS[key];
      const text = `${descriptor?.label ?? ''} ${descriptor?.question ?? ''} ${
        descriptor?.consequence ?? ''
      }`;

      // Three shapes, and each one is a way a column name has reached a screen
      // before: snake_case lifted from the table, a `_bps` suffix left on a
      // rate, and the word "null" standing in for "not decided".
      expect(text, key).not.toMatch(/[a-z]+_[a-z]+/);
      expect(text, key).not.toMatch(/_bps\b/i);
      expect(text, key).not.toMatch(/\bnull\b/i);
    }
  });

  it('keys are camelCase, because that is what the database sends in DETAIL', () => {
    // The contract runs both ways: `assert_membership_terms_coherent()` puts
    // one of these keys in `DETAIL`, `settingsRefusal()` passes a message
    // through only when `DETAIL` names one, and the form highlights the field
    // of that name. A key that did not match a form field name would silently
    // turn a precise refusal into a generic one.
    for (const key of MEMBERSHIP_SETTING_KEYS) {
      expect(key, key).toMatch(/^[a-z][A-Za-z0-9]*$/);
    }
  });

  it('gives each of the five required decisions a home, and a consequence', () => {
    for (const key of REQUIRED_MEMBERSHIP_DECISIONS) {
      const descriptor = MEMBERSHIP_SETTINGS[key];

      expect(descriptor, key).toBeDefined();

      // §5 names these five specifically. Each is a choice with a financial
      // effect the Owner is entitled to understand before making it — whether
      // a member may withdraw savings while a loan is live decides what the
      // security behind that loan is actually worth — so each carries a
      // sentence saying what follows from the answer.
      expect(descriptor?.consequence, key).toBeDefined();
      expect(descriptor?.consequence?.length ?? 0, key).toBeGreaterThan(30);
    }
  });

  it('answers for a key it does not know without crashing or leaking it', () => {
    expect(settingLabel('somethingNobodyDefined')).toBe('somethingNobodyDefined');
    expect(settingQuestion('somethingNobodyDefined')).toBeNull();
    expect(settingSection('somethingNobodyDefined')).toBeNull();
  });

  it('names the missing settings in a sentence, in screen order', () => {
    const one = describeMissingSettings(['interestBasis']);
    expect(one).toContain(MEMBERSHIP_SETTINGS.interestBasis?.label ?? '');
    expect(one).not.toContain('interestBasis');

    const two = describeMissingSettings(['interestMethod', 'interestBasis']);
    expect(two).toContain(MEMBERSHIP_SETTINGS.interestBasis?.label ?? '');
    expect(two).toContain(MEMBERSHIP_SETTINGS.interestMethod?.label ?? '');

    expect(describeMissingSettings([])).toBeNull();
  });
});

describe('the keys the database can return', () => {
  it('has words for every settings key named in the Phase 8 migration', () => {
    // Read from the migration rather than from a list repeated here, so the
    // two cannot drift. Every quoted camelCase string in a `missing_settings`
    // array, a `limited_by_settings` array or a refusal's `detail` is a key
    // the database can hand to the interface.
    const sql = readFileSync(
      'supabase/migrations/20261204020000_membership_settings.sql',
      'utf8',
    );

    const fromArrays = [...sql.matchAll(/then\s+'([a-z][A-Za-z0-9]*)'\s+end/g)].map(
      (match) => match[1] ?? '',
    );
    const fromDetails = [...sql.matchAll(/detail\s*=\s*'([a-z][A-Za-z0-9]*)'/g)].map(
      (match) => match[1] ?? '',
    );

    const keys = [...new Set([...fromArrays, ...fromDetails])].filter(
      (key) => key !== '',
    );

    // A guard on the extraction itself: a regex that stopped matching would
    // otherwise turn this test into one that asserts nothing.
    expect(keys.length).toBeGreaterThan(15);

    for (const key of keys) {
      expect(
        MEMBERSHIP_SETTINGS[key],
        `${key} is named in the migration but has no words in lib/domain/membership-settings.ts`,
      ).toBeDefined();
    }
  });
});

describe('the monthly collection conventions', () => {
  it('offers exactly the two the database accepts, each with a label and a consequence', () => {
    expect([...MONTH_ANCHORS]).toEqual([
      'clamp_to_month_end',
      'roll_forward_to_next_month',
    ]);

    for (const anchor of MONTH_ANCHORS) {
      expect(MONTH_ANCHOR_LABELS[anchor].length).toBeGreaterThan(5);

      // §6: "explain the consequences clearly". The decision is write-once
      // because loans are scheduled against it, so the explanation is the
      // only chance the Owner gets.
      expect(MONTH_ANCHOR_CONSEQUENCES[anchor].length).toBeGreaterThan(40);
    }

    expect(isMonthAnchor('clamp_to_month_end')).toBe(true);
    expect(isMonthAnchor('whenever_convenient')).toBe(false);
    expect(isMonthAnchor(null)).toBe(false);
  });

  it('works the examples on the dates where the two conventions differ', () => {
    // The table on the lending form is read *before* a write-once decision,
    // so a row that agreed with neither convention would change the decision
    // and could not be corrected afterwards. The arithmetic itself is
    // asserted against the database in `tests/db/membership-settings.test.ts`;
    // what is checked here is that the cases are the ones that matter.
    expect(MONTH_ANCHOR_EXAMPLES.length).toBeGreaterThanOrEqual(5);

    const differing = MONTH_ANCHOR_EXAMPLES.filter(
      (example) => example.clampToMonthEnd !== example.rollForwardToNextMonth,
    );
    expect(differing.length).toBeGreaterThanOrEqual(3);

    // February, a leap year, and a step of more than one month: the three
    // §6 names that a reader is most likely to get wrong unaided.
    expect(
      MONTH_ANCHOR_EXAMPLES.some((example) => example.clampToMonthEnd.includes('-02-')),
    ).toBe(true);
    expect(
      MONTH_ANCHOR_EXAMPLES.some(
        (example) =>
          example.clampToMonthEnd.endsWith('-02-29') ||
          example.rollForwardToNextMonth.endsWith('-02-29'),
      ),
    ).toBe(true);
    expect(MONTH_ANCHOR_EXAMPLES.some((example) => example.months > 1)).toBe(true);

    // And one date neither convention moves, so the Owner can see that the
    // choice is about month-ends rather than about every loan they make.
    expect(
      MONTH_ANCHOR_EXAMPLES.some(
        (example) => example.clampToMonthEnd === example.rollForwardToNextMonth,
      ),
    ).toBe(true);

    for (const example of MONTH_ANCHOR_EXAMPLES) {
      expect(example.anchorDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(example.clampToMonthEnd).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(example.rollForwardToNextMonth).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(example.situation.length).toBeGreaterThan(15);
    }
  });
});

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * The static hardcoding audit — Phase 7 §14.
 *
 * ## What this measures, and why it is a test rather than a document
 *
 * §1 of the authorization: *"I do not want provider names permanently
 * hardcoded into the system."* §14 asks for an audit that distinguishes
 * "legitimate historical migrations, reference fixtures and compatibility
 * mappings from active runtime hardcoding".
 *
 * An audit written as prose is true on the day it is written. This one walks
 * the whole runtime surface on every CI run, so the next session that adds a
 * four-option dropdown or a `cashKind === 'mtn_mobile_money'` filter is told
 * at the gate rather than after the business has registered a fifth channel
 * and found half the application cannot see it.
 *
 * ## The four legitimate categories, and how each is recognised
 *
 * 1. **Historical migrations.** Every migration before `20261204170000`
 *    names the codes the business had when it was written. §16 forbids
 *    modifying them and §8 requires they keep applying. Not scanned here —
 *    this file reads no SQL. The database has its own guard, and a stronger
 *    one: `20261204170000` ends in a `prosrc` audit that fails the migration
 *    if any *live* function still names one of the codes. A function is what
 *    runs, so that is the check that matters.
 *
 * 2. **Compatibility mappings.** `HISTORICAL_PAYMENT_METHOD_LABELS` and
 *    `HISTORICAL_CASH_KIND_LABELS`: a label of last resort for a code whose
 *    register row could not be read, so a screen says "MTN Mobile Money"
 *    rather than `mtn_mobile_money` even when the read failed. Allowlisted
 *    below, with the exact number of mentions each is allowed.
 *
 * 3. **Reference fixtures.** `tests/` is not scanned. A fixture naming MTN is
 *    a fixture, and `tests/db/payment-channels.test.ts` deliberately
 *    registers a *fifth* channel so that a four-shaped assumption fails
 *    rather than passes.
 *
 * 4. **Comments and documentation.** Stripped before matching. Some thirty
 *    comments explain a decision by naming the provider the business actually
 *    has, which is how a reader understands why the decision was taken.
 *    Nothing reads a comment.
 *
 * ## What is therefore a finding
 *
 * A code or a provider name in *executable* TypeScript under `lib/`, `app/`,
 * `components/`, `config/` or `scripts/`, outside the allowlist. That is the
 * set that decides what a screen offers, what a validator accepts, and what a
 * report columns itself by.
 *
 * ## Why the matching is word-bounded
 *
 * `agency_float_trades` is a table, `submit_agency_float_reconciliation` a
 * function, `low_balance_mtn_mobile_money` one of Phase 8's five settings
 * columns that §12 forbids rewriting. None of them is a decision taken on a
 * provider's name, and a substring match reports all three. An audit that
 * cries wolf gets an allowlist entry per false positive, and an allowlist
 * that long stops being read — which is the failure mode this file exists to
 * avoid. So a code matches only where it stands as a whole identifier.
 */

/**
 * The seeded codes that name a company or a counterparty.
 *
 * `cash`, `bank`, `cash_at_hand` and `in_transit` are deliberately absent:
 * each is an ordinary English word or a system kind naming no provider, and
 * `cash_at_hand` → `bank` is a protected accounting rule (decision D9) that
 * `assert_cash_banking_accounts` enforces. Banking physical cash *is* the
 * movement of notes and coin to the bank; there is no configuration in which
 * it means something else.
 */
const SEEDED_CODES: readonly string[] = [
  'mtn_mobile_money',
  'airtel_money',
  'agency_float',
];

/**
 * The seven provider-category codes F16 turned into rows.
 *
 * These are the ones the seven-value CHECK enumerated. A category code in
 * executable code is the same defect as a payment-method code: a branch on
 * one of them decides a module, an account or a column from a value the Owner
 * can now add to, so anything they created is handled by the else.
 *
 * Two of these were still live when §11.11 and §11.18 were accepted in a
 * browser. `getAgencyAccountRosters()` filtered providers with
 * `.in('category', ['agency_banking', 'mobile_money'])`, which left a new
 * provider's lines out of the authorisations screen and so made them
 * unstaffable; the commission export's Module column read
 * `providerCategory === 'agency_banking' ? 'Agent Banking' : 'Mobile Money'`,
 * which printed every new category as Mobile Money. Neither was reachable by
 * the earlier lists in this file, which is why this one exists.
 *
 * `mobile_money` is deliberately absent: it is also one of the two *module*
 * values §3 fixes, `agency_module` is constrained to exactly those two, and
 * `lib/agency/modules.ts` is where they belong. A scan that could not tell
 * the module from the category would make this audit unreadable, which is
 * the one thing an audit cannot afford.
 */
const CATEGORY_CODES: readonly string[] = [
  'agency_banking',
  'utility_payments',
  'school_fees',
  'airtime_data',
  'bill_payments',
  'money_transfer',
];

/** Provider and brand names, in the forms they appear in. */
const PROVIDER_NAMES: readonly string[] = [
  'MTN',
  'Airtel',
  'Stanbic',
  'Centenary',
  'Yaka',
  'NWSC',
  'GOtv',
  'DStv',
  'UEDCL',
];

interface Exception {
  /** Why this file may name a code or a provider. */
  readonly why: string;
  /**
   * How many mentions it may make, exactly.
   *
   * A ceiling rather than a blanket pass: a file allowlisted for a label map
   * cannot also grow a four-option dropdown without the count moving, and
   * moving the count means writing down why.
   */
  readonly mentions: number;
}

/**
 * Files permitted to name a code or a provider, each for a stated reason.
 *
 * Deliberately a file list and not a pattern. A pattern would quietly admit
 * the next file somebody named similarly, which is how an allowlist becomes
 * the thing it was meant to constrain.
 */
const ALLOWED: Readonly<Record<string, Exception>> = {
  // Category 2 — compatibility mappings. Two codes and two labels apiece.
  'lib/domain/payment.ts': { why: 'HISTORICAL_PAYMENT_METHOD_LABELS', mentions: 4 },
  // The same, plus `agency_float`, whose label carries no provider name.
  'lib/domain/finance.ts': { why: 'HISTORICAL_CASH_KIND_LABELS', mentions: 5 },
  // A glyph per code where there is an apt one, keyed by `string` with a
  // wallet fallback, so a kind registered later renders rather than breaking.
  // It decides nothing: no figure, no option, no column.
  'components/finance/cash-position.tsx': { why: 'the ICONS fallback map', mentions: 3 },
  // Phase 8's five low-balance settings fields, which §12 forbids rewriting.
  // `finance_settings` keeps the write path and the register mirrors it, so
  // these two screens are the only place the old field *labels* survive —
  // and a label is what the Owner reads, not what the system branches on.
  'app/(app)/settings/page.tsx': { why: "Phase 8's settings labels (§12)", mentions: 2 },
  'components/settings/rules-forms.tsx': {
    why: "Phase 8's settings labels (§12)",
    mentions: 2,
  },
};

const ROOTS: readonly string[] = ['lib', 'app', 'components', 'config', 'scripts'];

/** Every TypeScript and ESM source file under a root. */
function sources(dir: string): readonly string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry.startsWith('.')) continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      out.push(...sources(path));
    } else if (['.ts', '.tsx', '.mjs'].includes(extname(entry))) {
      out.push(path);
    }
  }
  return out;
}

/**
 * Comments and JSX text stripped, so prose explaining a decision is not read
 * as the decision.
 *
 * JSX text is stripped too, and has to be: a screen that *says* "the floors
 * for the till, the two mobile money lines and the bank are set on the
 * settings form" is explaining the rule to the Owner in the words they know,
 * which is the opposite of hardcoding. What matters is whether a literal
 * reaches a comparison, an option list, or a key.
 */
function executable(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^[^\n'"`]*\/\/.*$/gm, '')
    .replace(/>[^<>{}]+</g, '><');
}

/** Whole-identifier matches only — see the note on word boundaries above. */
function mentions(text: string): readonly string[] {
  const found: string[] = [];

  for (const code of SEEDED_CODES) {
    const hits = text.match(new RegExp(`(?<![a-z0-9_])${code}(?![a-z0-9_])`, 'g'));
    if (hits) found.push(...hits);
  }
  for (const code of CATEGORY_CODES) {
    const hits = text.match(new RegExp(`(?<![a-z0-9_])${code}(?![a-z0-9_])`, 'g'));
    if (hits) found.push(...hits);
  }
  for (const provider of PROVIDER_NAMES) {
    const hits = text.match(new RegExp(`\\b${provider}\\b`, 'g'));
    if (hits) found.push(...hits);
  }

  return found;
}

/**
 * The Agency module, where a provider is *supposed* to be nameable.
 *
 * It is the module that transacts on a counterparty's behalf, and its help
 * text says "Equity, Centenary, a utility, a school" because that is how an
 * Owner recognises what the field is for. §6 keeps the nine seeded providers
 * as editable, inactive records; the audit that matters there is that nothing
 * *activates* one, which `tests/db/` asserts rather than a grep.
 */
function inAgencyModule(name: string): boolean {
  return name.includes('/agency/') || name.includes('agency-');
}

describe('the static hardcoding audit (§14)', () => {
  const files = ROOTS.flatMap((root) => sources(join(process.cwd(), root)));
  const named = (file: string): string => relative(process.cwd(), file);

  it('finds the runtime sources, so a passing run is not vacuous', () => {
    expect(files.length).toBeGreaterThanOrEqual(300);
  });

  it('names no seeded payment channel or cash kind in executable code', () => {
    const findings: string[] = [];

    for (const file of files) {
      const name = named(file);
      if (ALLOWED[name] !== undefined) continue;

      const text = executable(readFileSync(file, 'utf8'));
      for (const code of SEEDED_CODES) {
        if (new RegExp(`(?<![a-z0-9_])${code}(?![a-z0-9_])`).test(text)) {
          findings.push(`${name} names '${code}'`);
        }
      }
    }

    expect(findings, findings.join('\n')).toEqual([]);
  });

  it('names no seeded provider category in executable code', () => {
    const findings: string[] = [];

    for (const file of files) {
      const name = named(file);
      if (ALLOWED[name] !== undefined) continue;

      const text = executable(readFileSync(file, 'utf8'));
      for (const code of CATEGORY_CODES) {
        if (new RegExp(`(?<![a-z0-9_])${code}(?![a-z0-9_])`).test(text)) {
          findings.push(`${name} names the category '${code}'`);
        }
      }
    }

    expect(findings, findings.join('\n')).toEqual([]);
  });

  it('names no provider or brand in executable code outside the Agency module', () => {
    const findings: string[] = [];

    for (const file of files) {
      const name = named(file);
      if (ALLOWED[name] !== undefined || inAgencyModule(name)) continue;

      const text = executable(readFileSync(file, 'utf8'));
      for (const provider of PROVIDER_NAMES) {
        if (new RegExp(`\\b${provider}\\b`).test(text)) {
          findings.push(`${name} names ${provider}`);
        }
      }
    }

    expect(findings, findings.join('\n')).toEqual([]);
  });

  it('offers no compiled-in list of payment methods or cash kinds', () => {
    // The shape F17 removed, and the one most likely to come back: a literal
    // array of the methods, as a constant a form maps over. Named separately
    // from the code scan because it is what a reviewer should look for, and
    // because such a constant could be written with none of the codes in it.
    const findings: string[] = [];

    for (const file of files) {
      const name = named(file);
      const text = executable(readFileSync(file, 'utf8'));
      if (
        /\b(PAYMENT_METHODS|MOBILE_MONEY_METHODS|CASH_KINDS|METHOD_OPTIONS)\b/.test(text)
      ) {
        findings.push(`${name} declares a compiled-in method or kind list`);
      }
    }

    expect(findings, findings.join('\n')).toEqual([]);
  });

  it('keeps every exception earning its place, to the exact mention', () => {
    // An allowlist that outlives its reason stops being an allowlist and
    // becomes a blind spot. Each entry must still match, and match exactly as
    // much as it was granted: fewer means the exception should be deleted,
    // more means something was added under cover of it.
    const drift: string[] = [];

    for (const [name, { why, mentions: allowed }] of Object.entries(ALLOWED)) {
      const found = mentions(executable(readFileSync(join(process.cwd(), name), 'utf8')));
      if (found.length === allowed) continue;

      drift.push(
        found.length === 0
          ? `${name} no longer needs its exception (${why})`
          : `${name} was granted ${String(allowed)} mentions for ${why} but makes ` +
              `${String(found.length)}: ${found.join(', ')}`,
      );
    }

    expect(drift, drift.join('\n')).toEqual([]);
  });
});

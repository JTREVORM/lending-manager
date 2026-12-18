#!/usr/bin/env node
/**
 * Audit the loan arithmetic for floating-point hazards.
 *
 * `0.15 * 200_000` is 30000.000000000004 in IEEE 754. Across a three-period
 * loan that is invisible; across a year of posted payments it is a ledger that
 * does not balance. So the loan path is held to integer and `BigInt`
 * arithmetic only, and this checks that mechanically rather than by review.
 *
 * Run as part of the verification sweep:  node scripts/audit-financial-arithmetic.mjs
 */

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';

/**
 * The files that compute or carry loan money.
 *
 * `lib/domain/money.ts` is deliberately **not** here. It is Phase 1's money
 * layer and contains one float-tolerant escape hatch — `roundToShilling`,
 * which takes an arbitrary number and therefore uses `Math.round` for its
 * half-up mode. That function exists for callers who genuinely hold a
 * non-integer, and the loan engine is not one of them: it reaches money only
 * through `applyRateBps`, `divideEvenly`, `sumUgx` and `toUgx`, all of which
 * are `BigInt` or integer throughout.
 *
 * That is asserted below rather than assumed, so the exclusion cannot quietly
 * become a hole.
 */
const FINANCIAL_FILES = [
  'lib/domain/loan.ts',
  'lib/validation/loan.ts',
  'lib/loans/actions.ts',
  'lib/data/loans.ts',
  // Phase 5. The schedule allocates contractual money across collection
  // dates, so it is held to the same standard as the engine that produced it.
  'lib/domain/repayment-schedule.ts',
  'lib/data/schedules.ts',
  // Polytos Phase 3. The member loan engine computes a contractual breakdown
  // under a configurable interest basis and method, and a borrowing ceiling
  // from a multiplier — so it is held to the same standard as the engine it
  // delegates its reducing-balance arm to.
  'lib/domain/member-loan.ts',
  // The screens that render money. They only format, but a `toFixed` here
  // would show a borrower a different figure from the one on record.
  'components/loans/loan-breakdown-table.tsx',
  'components/loans/repayment-schedule-table.tsx',
  'components/loans/schedule-summary.tsx',
  // Phase 6. The payment ledger: allocation, the data layer that reads it back,
  // and every screen that shows a borrower a figure.
  'lib/domain/payment.ts',
  'lib/validation/payment.ts',
  'lib/data/payments.ts',
  'lib/payments/actions.ts',
  'components/payments/payment-form.tsx',
  'components/payments/payment-receipt.tsx',
  'components/payments/payment-register.tsx',
  'components/payments/loan-balance-summary.tsx',
  'components/payments/portal-payment-history.tsx',
  // Phase 7. The delinquency engine computes arrears and the one-time
  // penalty, so it is held to exactly the same standard: no float, no
  // percentage arithmetic, a rate in basis points and half-up rounding
  // through `applyRateBps`.
  'lib/domain/delinquency.ts',
  'lib/data/delinquency.ts',
  'components/delinquency/delinquency-panel.tsx',
  'components/delinquency/penalty-card.tsx',
  'components/delinquency/overdue-list.tsx',
  'components/delinquency/portal-loan-position.tsx',
  // Phase 8. The reporting layer computes no money — it aggregates figures the
  // database already decided — but that is exactly why it is scanned. A
  // percentage, a ratio or a `toFixed` creeping into a dashboard would
  // produce a figure that *looks* authoritative while disagreeing with the
  // ledger it claims to report, which is the worst failure mode available to
  // a report.
  'lib/domain/reporting.ts',
  'lib/data/reports.ts',
  'lib/data/dashboard.ts',
  'lib/reports/csv.ts',
  'lib/reports/filters.ts',
  'components/reports/stat-card.tsx',
  'components/reports/collection-report-view.tsx',
  'components/reports/portfolio-report-view.tsx',
  'components/reports/arrears-report-view.tsx',
  'components/reports/loan-statement.tsx',
  'components/dashboard/today-cards.tsx',
  'components/dashboard/portfolio-cards.tsx',
  'components/dashboard/executive-cards.tsx',
  'components/dashboard/collection-sheet.tsx',
  'components/dashboard/recent-payments.tsx',
  'components/dashboard/upcoming-collections.tsx',
  'components/dashboard/loan-activity.tsx',
  'components/portal/portal-loan-card.tsx',
  // Polytos. The redesigned client dashboard. The domain module arranges
  // authoritative figures and computes the one quantity on the page that is
  // not read from a row — the repayment percentage — in exact BigInt integer
  // arithmetic; the reader below it converts database values and derives
  // nothing; and the panels format. All of them are scanned for the reason
  // every borrower-facing surface is: this is the screen a customer trusts
  // for what they owe, and a figure computed here would look authoritative
  // while being free to disagree with the ledger it reports.
  'lib/domain/portal-dashboard.ts',
  'lib/data/portal-dashboard.ts',
  'components/portal/dashboard/summary-grid.tsx',
  'components/portal/dashboard/today-card.tsx',
  'components/portal/dashboard/progress-card.tsx',
  'components/portal/dashboard/installment-tracker.tsx',
  'components/portal/dashboard/active-loan-card.tsx',
  'components/portal/dashboard/recent-repayments.tsx',
  'components/clients/client-loan-summary.tsx',
  // Phase 9. Every sum in the application now passes through this one
  // component on its way to a screen. It formats and never computes, which
  // makes it the single highest-leverage place for a `toFixed` to do damage:
  // one line here would misstate every figure in the system at once.
  'components/ui/money.tsx',
  // Phase 18. The trial balance. It computes no money — it arranges the two
  // columns `public.trial_balance` returns and foots them — but that is
  // exactly why it is scanned: the whole value of the screen is the claim
  // that debits equal credits exactly, and a `Math.round` or a decimal
  // division anywhere near it would produce a statement that looked balanced
  // and was not.
  'lib/domain/trial-balance.ts',
  'components/finance/trial-balance.tsx',
  // Phase 9. The chart draws money to scale. It works out widths and never
  // figures — but a `toFixed` or a rounded total here would produce a picture
  // that disagrees with the table beside it while looking authoritative,
  // which is the worst failure available to a chart.
  'components/charts/magnitude-chart.tsx',
];

const UNSAFE = [
  [/\*\s*0\.\d+/, 'a float-literal rate (e.g. `* 0.15`)'],
  [/\bparseFloat\b/, 'parseFloat'],
  [/Number\.parseFloat/, 'Number.parseFloat'],
  [/\/\s*100(?:\.0)?\b(?!\d)/, 'a decimal division by 100'],
  [/\bMath\.round\(/, 'Math.round on money'],
  [/\bMath\.(?:floor|ceil)\((?![^)]*length)/, 'Math.floor/ceil on money'],
  [/::\s*(?:float|double|real)/, 'a float cast in SQL'],
  // `numeric` belongs here with the floats, and its absence was a hole. This
  // schema admits no `numeric` *column* — `tests/db/schema.test.ts` fails the
  // build on one — but a `::numeric` **cast** inside an expression is exactly
  // the escape into decimal arithmetic that rule exists to prevent, and it was
  // being scanned straight past. Found by injecting
  // `round((p * bps)::numeric / 10000.0)` into the agency commission engine and
  // watching this audit report no hazard.
  [/::\s*numeric/, 'a numeric (decimal) cast in SQL'],
  // And the division that usually accompanies it. The rule above caught only
  // a divisor of 100 or 100.0, so `/ 10000.0` — the obvious way to turn basis
  // points into a fraction — went unread.
  [/\/\s*\d+\.\d+/, 'a decimal-literal division'],
  [/\btoFixed\(/, 'toFixed'],
];

/** The money helpers the loan engine is permitted to reach. */
const PERMITTED_MONEY_IMPORTS = new Set([
  'applyRateBps',
  'divideEvenly',
  'sumUgx',
  'toUgx',
  'formatUgx',
  'MAX_UGX_AMOUNT',
  'UgxAmount',
]);

/**
 * Integer arithmetic on **counts and calendar dates**, which the money
 * patterns above cannot tell apart from arithmetic on amounts.
 *
 * Each entry is a specific expression with the reason it is not a money
 * hazard. The list is verified below: an entry that no longer appears in its
 * file fails the audit, so an exemption cannot outlive the line it was
 * written for and quietly cover something new.
 */
const ACKNOWLEDGED = [
  {
    path: 'lib/domain/repayment-schedule.ts',
    snippet: 'Math.floor(totalDays / cadenceIntervalDays)',
    reason:
      'how many collection dates fit in the term — a count of days, not an amount. ' +
      'Every amount in this file goes through divideEvenly, which is BigInt.',
  },
  {
    path: 'lib/loans/actions.ts',
    snippet: 'return String(Math.round(bps) / 100);',
    reason:
      'renders a basis-point rate as a percentage for a refusal message. A ' +
      'rate is not an amount, the result is a string, and no money is ' +
      'derived from it — the same rendering `bpsToPercent` does for the ' +
      'application form.',
  },
  {
    path: 'components/payments/loan-balance-summary.tsx',
    snippet: 'Math.round((totalPaid / totalExpectedRepayment) * 100)',
    reason:
      'a progress percentage for display, not an amount. Rounding it is correct, ' +
      'and no figure derived from it is ever stored, compared or quoted — the ' +
      'money beside it is formatted from the exact integers.',
  },

  // The four below surfaced the moment this audit stopped enumerating date
  // prefixes and began reading every migration. None computes an amount.
  {
    path: 'supabase/migrations/20261015000200_notification_triggers.sql',
    snippet: "pg_catalog.to_char(new.penalty_rate_bps / 100.0, 'FM999990.0')",
    reason:
      'renders a basis-point rate as a percentage inside a notification ' +
      'sentence. A rate is not an amount, the result is a string, and no ' +
      'money is derived from it.',
  },
  {
    path: 'supabase/migrations/20261015000300_notification_backfill.sql',
    snippet: "pg_catalog.to_char(pen.penalty_rate_bps / 100.0, 'FM999990.0')",
    reason:
      'the same rate-to-percentage rendering as the trigger it backfills, ' +
      'for the same notification text.',
  },
  {
    path: 'supabase/migrations/20261022000500_benefit_claims.sql',
    snippet: '/ 86400.0',
    reason:
      'seconds to days for admission_elapsed_days, floored to an integer. ' +
      'A count of days, not an amount.',
  },
  {
    path: 'supabase/migrations/20261028000600_condolence_family_eligibility.sql',
    snippet: '/ 86400.0',
    reason:
      'the same seconds-to-days conversion, in the migration that restates ' +
      'the admission trigger.',
  },

  // The legacy cutover. Neither line computes an amount: every figure the
  // imported loan carries — principal, interest, total repayment, the daily
  // collection — is the figure written on paper, passed in and stored
  // unchanged. Checked against the function body before this exemption was
  // written, and the insert at line 713 is where to check it again.
  {
    path: 'supabase/migrations/20261209000400_legacy_loan_import.sql',
    snippet: 'pg_catalog.ceil(v_count / 30.0)',
    reason:
      'the smallest whole number of months that contains the collection ' +
      'plan, from a count of collections. A count, not an amount: the ' +
      'source register records no term, and loan_term_months is the only ' +
      'thing this feeds.',
  },
  {
    path: 'supabase/migrations/20261209000400_legacy_loan_import.sql',
    snippet: '(p_agreed_interest::numeric / p_principal::numeric) * 10000',
    reason:
      'the flat charge already agreed on paper, expressed as a rate so the ' +
      'screens show the true charge rather than the product placeholder. A ' +
      'rate is not an amount and nothing is computed back from it: ' +
      'total_interest and total_expected_repayment are the paper figures ' +
      'themselves, and the schedule is built from those.',
  },

  // The standard rounded collection, migration 20261210000100. Both engines
  // compute it in exact integer arithmetic — `roundUpToCollectionStep` uses a
  // remainder, `ceilDivide` uses BigInt, and the SQL below uses `div`, which
  // is integer division and not a decimal one. The casts are there *because*
  // this is money: the product of two shilling figures overflows a bigint, and
  // `numeric` is the only exact type wide enough to hold it. No decimal
  // arithmetic happens on either side of the cast, and the TypeScript and SQL
  // results are compared installment by installment in
  // `tests/db/schedule-parity.test.ts`.
  {
    path: 'supabase/migrations/20261210000100_standard_rounded_daily_collection.sql',
    snippet: 'pg_catalog.div(k.span_to::numeric * v_interest_total',
    reason:
      'exact integer division of a product too wide for a bigint, which is ' +
      'what `numeric` is for. `div` truncates exactly; nothing decimal is ' +
      'computed, and the result is cast straight back to bigint.',
  },
  {
    path: 'supabase/migrations/20261210000100_standard_rounded_daily_collection.sql',
    snippet: 'pg_catalog.div(k.span_from::numeric * v_interest_total',
    reason:
      'the lower end of the same cumulative split, by the same exact integer ' +
      'division.',
  },
  {
    path: 'supabase/migrations/20261210000100_standard_rounded_daily_collection.sql',
    snippet: 'v_contract_total::numeric)::bigint',
    reason:
      'the divisor of those two divisions, cast so the division stays exact ' +
      'and cast straight back to bigint.',
  },

  // --- The take-on of an agreement already running, migration 20261213000500.
  //
  // Four lines, and the first two are the same two already acknowledged above
  // against 20261209000400, because this is the migration that restates that
  // logic for an agreement taken on at the counter rather than imported. The
  // register keys on the file path, so the restated file needs its own entries
  // and cannot inherit them.
  //
  // Not one of the four computes an amount the borrower pays. Every figure the
  // agreement carries — principal, interest, total repayment, the daily
  // collection — is the figure written on the paper the borrower signed, passed
  // in and stored unchanged. Checked against the function body before these
  // were written; `register_existing_agreement` is where to check them again.
  {
    path: 'supabase/migrations/20261213000500_an_existing_agreement_can_be_taken_on.sql',
    snippet: 'pg_catalog.ceil(v_count / 30.0)',
    reason:
      'the smallest whole number of months that contains the collection ' +
      'plan, from a count of collections. A count, not an amount: the ' +
      'agreement records no term, and loan_term_months is the only thing ' +
      'this feeds.',
  },
  {
    path: 'supabase/migrations/20261213000500_an_existing_agreement_can_be_taken_on.sql',
    snippet: '(p_agreed_interest::numeric / p_principal::numeric) * 10000',
    reason:
      'the flat charge already agreed on paper, expressed as a rate so the ' +
      'screens show the true charge rather than the product placeholder. A ' +
      'rate is not an amount and nothing is computed back from it: ' +
      'total_interest and total_expected_repayment are the paper figures ' +
      'themselves, and the schedule is built from those.',
  },
  {
    path: 'supabase/migrations/20261213000500_an_existing_agreement_can_be_taken_on.sql',
    snippet: 'v_rate_bps::numeric / v_term::numeric',
    reason:
      'that same rate spread over the months the collections run, so a flat ' +
      'charge can be compared with a product band quoted per month. A rate ' +
      'divided by a count of months is a rate; it is quoted in the refusal ' +
      'message and never multiplied back into money.',
  },
  // The ceiling itself, on two lines of one expression. These are the only two
  // entries in this register that sit on an amount, and the casts are there
  // *because* it is one: a shilling principal times a basis-point rate times a
  // day count overflows a bigint well inside MAX_UGX_AMOUNT, and `numeric` is
  // the only exact type wide enough to hold it. No decimal arithmetic happens —
  // there is exactly one division, last, and the result is rounded straight
  // back to bigint. Integer arithmetic here would be exact for ordinary
  // figures and would overflow at the top of the permitted range, which is the
  // worse failure: a ceiling that wraps admits a price it should refuse.
  // Verified against the four confirmed agreements, which reproduce their
  // asserted ceilings to the shilling.
  {
    path: 'supabase/migrations/20261213000500_an_existing_agreement_can_be_taken_on.sql',
    snippet: 'p_principal::numeric * v_product.max_interest_rate_bps::numeric',
    reason:
      'the interest ceiling: an exact-width product of two integer figures, ' +
      'too wide for a bigint, which is what `numeric` is for.',
  },
  {
    path: 'supabase/migrations/20261213000500_an_existing_agreement_can_be_taken_on.sql',
    snippet: '* v_ceiling_days::numeric / 300000::numeric',
    reason:
      'the rest of that one expression — the collection span, then the ' +
      'single division by 300000 that turns basis points over thirty days ' +
      'into shillings. Reported only once the block-comment rule was ' +
      'tightened; before that this line was skipped for beginning with `*`.',
  },

  // --- One borrower, one record, migration 20261213000600.
  //
  // Six pg_trgm similarity scores on a 0-1 scale. Not shillings, and no money
  // is reachable from them: the only thing they do is decide which records are
  // offered to a counter as possible duplicates, and in what order. A merge
  // moves money only through `merge_client_records`, which reconciles its
  // totals inside the transaction and is covered by tests/db.
  {
    path: 'supabase/migrations/20261213000600_one_borrower_one_record.sql',
    snippet: 'select 0.45::real',
    reason:
      'the name-similarity threshold, calibrated against the live register: ' +
      'the loosest value that catches both known duplicate pairs. A score, ' +
      'not an amount.',
  },
  {
    path: 'supabase/migrations/20261213000600_one_borrower_one_record.sql',
    snippet: "when a.name = '' then 0::real",
    reason:
      'an absent name scores zero, typed to match `extensions.similarity` ' +
      'in the other arm of the same CASE, which returns real.',
  },
  {
    path: 'supabase/migrations/20261213000600_one_borrower_one_record.sql',
    snippet: 'case when nin_match then 1.0::real',
    reason:
      'a shared National Identification Number ranks above every trigram ' +
      'score, so the counter sees the certain match first. A rank, not an ' +
      'amount.',
  },
  {
    path: 'supabase/migrations/20261213000600_one_borrower_one_record.sql',
    snippet: 'when phone_match then 0.9::real',
    reason:
      'a shared telephone number ranks just below a shared NIN, because a ' +
      'household shares a handset. A rank, not an amount.',
  },
  {
    path: 'supabase/migrations/20261213000600_one_borrower_one_record.sql',
    snippet: 'case when shares_nin then 1.0::real',
    reason:
      'the same ranking, in the register-wide candidate view that lists ' +
      'pairs rather than matches against one asked-for person.',
  },
  {
    path: 'supabase/migrations/20261213000600_one_borrower_one_record.sql',
    snippet: 'when shares_phone then 0.9::real',
    reason: 'the same, for a shared telephone number.',
  },

  // --- The same question asked about guarantors, migration 20261218000100.
  //
  // Seven lines, and every one of them is the guarantor counterpart of a line
  // already acknowledged against 20261213000600 above: the same two functions,
  // the same ranking, the same trigram score. The register keys on the file
  // path, so the guarantor file needs its own entries and cannot inherit them.
  //
  // The casts are `::numeric` where F6's are `::real` because
  // `tests/integration/migrations.test.ts` refuses a floating-point type
  // anywhere in a migration — a rule written so that money can never be stored
  // in one. Nothing here is money. A similarity score is a number between zero
  // and one that decides which possible duplicate the counter is shown first;
  // no amount is computed, stored, compared or quoted anywhere in the file,
  // which reads `guarantors` and `guarantor_identities` and writes nothing.
  {
    path: 'supabase/migrations/20261218000100_guarantor_registration_asks_first.sql',
    snippet: "case when a.name = '' then 0::numeric",
    reason:
      'an empty name scores zero rather than comparing it against every ' +
      'record in the register. A score, not an amount.',
  },
  {
    path: 'supabase/migrations/20261218000100_guarantor_registration_asks_first.sql',
    snippet: 'else extensions.similarity(pg_catalog.lower(g.full_name), a.name)::numeric',
    reason:
      'the trigram similarity between the name being registered and a name ' +
      'already on record, flagged at 0.45. A score, not an amount.',
  },
  {
    path: 'supabase/migrations/20261218000100_guarantor_registration_asks_first.sql',
    snippet: 'case when nin_match then 1.0::numeric',
    reason:
      'a shared National Identification Number ranks above every trigram ' +
      'score, so the counter sees the certain match first. A rank, not an ' +
      'amount.',
  },
  {
    path: 'supabase/migrations/20261218000100_guarantor_registration_asks_first.sql',
    snippet: 'when phone_match then 0.9::numeric',
    reason:
      'a shared telephone number ranks just below a shared NIN, because a ' +
      'household shares a handset. A rank, not an amount.',
  },
  {
    path: 'supabase/migrations/20261218000100_guarantor_registration_asks_first.sql',
    snippet: ')::numeric as name_similarity',
    reason:
      'the same trigram similarity, between the two names of a pair, in the ' +
      'register-wide worklist rather than a match against one asked-for ' +
      'person.',
  },
  {
    path: 'supabase/migrations/20261218000100_guarantor_registration_asks_first.sql',
    snippet: 'case when shares_nin then 1.0::numeric',
    reason:
      'the same ranking, in that register-wide worklist. A rank, not an ' + 'amount.',
  },
  {
    path: 'supabase/migrations/20261218000100_guarantor_registration_asks_first.sql',
    snippet: 'when shares_phone then 0.9::numeric',
    reason: 'the same, for a shared telephone number.',
  },
];

const findings = [];

function scan(path) {
  const text = readFileSync(path, 'utf8');

  // Whether the line being read sits inside a `/* ... */` block.
  //
  // This used to be guessed from the line alone: anything whose first
  // character was `*` was taken for a JSDoc continuation and skipped. A
  // multi-line SQL expression continued onto a line beginning with its
  // multiplication operator is indistinguishable from that by shape, so
  //
  //     v_ceiling_interest := pg_catalog.round(
  //       p_principal::numeric * v_product.max_interest_rate_bps::numeric
  //         * v_ceiling_days::numeric / 300000::numeric
  //     )::bigint;
  //
  // had its first line read and its second skipped — a numeric cast and a
  // decimal-literal division, in the interest ceiling of all places, that this
  // audit could never have reported. Measured across the whole repository when
  // the rule was tightened: four lines had been hidden by it, three of them
  // genuine prose inside `/** ... */` and the fourth that one.
  //
  // Tracking the block means prose is still skipped for being prose, and
  // arithmetic is never skipped for resembling it.
  let inBlockComment = false;

  text.split('\n').forEach((line, index) => {
    const trimmed = line.trim();

    const opens = line.lastIndexOf('/*');
    const closes = line.lastIndexOf('*/');
    const wasInBlockComment = inBlockComment;
    if (opens !== -1 && opens > closes) inBlockComment = true;
    else if (closes !== -1 && closes > opens) inBlockComment = false;

    // Comments explain the hazard; they are not the hazard.
    if (
      (wasInBlockComment && trimmed.startsWith('*')) ||
      trimmed.startsWith('//') ||
      trimmed.startsWith('--') ||
      trimmed.startsWith('/*')
    ) {
      return;
    }

    const cleared = ACKNOWLEDGED.some(
      (entry) => entry.path === path && line.includes(entry.snippet),
    );

    if (cleared) return;

    for (const [pattern, label] of UNSAFE) {
      if (pattern.test(line)) {
        findings.push({ path, line: index + 1, label, text: trimmed.slice(0, 80) });
      }
    }
  });
}

for (const file of FINANCIAL_FILES) scan(file);

const migrations = readdirSync('supabase/migrations')
  .filter((name) =>
    // Phases 4 and 5 — the loan calculation and the schedule generator —
    // and Polytos Phase 3, which adds the member interest engine, the
    // eligibility ceiling and the pledge arithmetic to the same files'
    // worth of risk.
    //
    // Every migration, with no date prefixes.
    //
    // This list used to enumerate prefixes — 20261004, 20261005, 20261021,
    // and then 20261107 and 20261108 when the agency engine arrived. That
    // design is why it went stale twice: Phase 4B-S added 20261109 and
    // Phase 4C added 20261110, and neither was read, so the audit reported
    // a pass over code it had never opened. An allowlist of dates cannot
    // keep up with a repository that keeps adding dates.
    //
    // Reading everything cannot go stale. It surfaced four non-money
    // divisions in older migrations on the first run; each is acknowledged
    // above with its reason, and each acknowledgement is verified to still
    // describe a real line, so none of them can quietly cover something new.
    name.endsWith('.sql'),
  )
  .map((name) => join('supabase/migrations', name));

for (const file of migrations) scan(file);

// --- The money.ts exclusion, verified ---------------------------------------
// Five engines: the Phase 4 loan calculation, the Phase 5 schedule
// allocation, the Phase 6 payment allocation, the Phase 7 delinquency and
// penalty arithmetic, and the Polytos Phase 3 member loan breakdown and
// borrowing ceiling. Each must reach the money layer only through helpers
// this audit has cleared as integer or BigInt throughout.
for (const enginePath of [
  'lib/domain/loan.ts',
  'lib/domain/repayment-schedule.ts',
  'lib/domain/payment.ts',
  'lib/domain/delinquency.ts',
  // Polytos Phase 3.
  'lib/domain/member-loan.ts',
]) {
  const engine = readFileSync(enginePath, 'utf8');
  const importBlock = /import\s*\{([^}]*)\}\s*from\s*'@\/lib\/domain\/money'/.exec(
    engine,
  );

  if (importBlock === null) {
    findings.push({
      path: enginePath,
      line: 0,
      label: 'no recognisable money import — the audit cannot verify what it uses',
      text: '',
    });
    continue;
  }

  const imported = importBlock[1]
    .split(',')
    .map((name) => name.replace(/\btype\b/, '').trim())
    .filter((name) => name !== '');

  for (const name of imported) {
    if (!PERMITTED_MONEY_IMPORTS.has(name)) {
      findings.push({
        path: enginePath,
        line: 0,
        label: `reaches \`${name}\` in the money layer, which this audit has not cleared as integer-only`,
        text: '',
      });
    }
  }
}

// --- Every acknowledged exemption still describes a real line --------------
// Without this an exemption outlives the code it was written for, and the next
// `Math.floor` on that file passes unexamined.
for (const entry of ACKNOWLEDGED) {
  if (!readFileSync(entry.path, 'utf8').includes(entry.snippet)) {
    findings.push({
      path: entry.path,
      line: 0,
      label: `stale exemption: \`${entry.snippet}\` is no longer in this file`,
      text: '',
    });
  }
}

// --- A positive control, so "clean" is never "the scanner is broken" --------
const CONTROL = 'const interest = principal * 0.15;';
if (!UNSAFE.some(([pattern]) => pattern.test(CONTROL))) {
  console.error('  the scanner failed its own positive control');
  process.exit(2);
}

if (findings.length > 0) {
  console.error('Floating-point hazards in the loan arithmetic:\n');
  for (const finding of findings) {
    console.error(`  ${finding.path}:${finding.line}  ${finding.label}`);
    if (finding.text !== '') console.error(`    ${finding.text}`);
  }
  process.exit(1);
}

const count = FINANCIAL_FILES.length + migrations.length;
console.log(`  ${String(count)} financial files scanned, no hazard found`);
console.log('  all five engines reach only integer/BigInt money helpers');
console.log(
  `  ${String(ACKNOWLEDGED.length)} acknowledged non-money exemption(s), each verified present`,
);
console.log('  scanner verified against a positive control');

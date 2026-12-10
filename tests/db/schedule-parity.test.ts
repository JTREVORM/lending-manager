import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { closePool, hasDatabase, query, queryOne, skipReason } from '../helpers/db';
import { toBusinessDate, type BusinessDate } from '@/lib/domain/datetime';
import { calculateLoan } from '@/lib/domain/loan';
import { toUgx } from '@/lib/domain/money';
import {
  generateRepaymentSchedule,
  type SchedulePeriodInput,
} from '@/lib/domain/repayment-schedule';

/**
 * The two schedule engines, reconciled.
 *
 * `public.generate_loan_schedule` is authoritative — it writes the rows that
 * a borrower is collected against. `lib/domain/repayment-schedule.ts` drives
 * the preview staff see before disbursement. Two implementations of one rule
 * is a standing risk, so it is tested as one question: do they produce
 * identical output, date by date and shilling by shilling?
 *
 * ## Why this does not disburse hundreds of loans
 *
 * Driving several hundred full lifecycles would take minutes and would mostly
 * re-test Phase 4. The arithmetic and calendar rules under test live in the
 * SQL expression itself, so this exercises that expression directly against a
 * generated contract — the same CTE, the same window join, the same integer
 * allocation, the same `date + interval 'n months'`.
 *
 * `schedule-generation.test.ts` covers the real path end to end. This covers
 * the rules exhaustively. Both are needed: neither alone would catch a
 * divergence that only appears on a leap-year February.
 */
const describeDb = hasDatabase ? describe : describe.skip;

if (!hasDatabase) {
  describe('schedule parity suite', () => {
    it.skip(`skipped — ${skipReason}`, () => undefined);
  });
}

interface SqlRow {
  readonly installment_number: string;
  readonly period_number: string;
  readonly period_installment_number: string;
  readonly due_date: string;
  readonly scheduled_principal: string;
  readonly scheduled_interest: string;
  readonly expected_amount: string;
}

/**
 * The database's schedule for a given contract, cadence and anchor date.
 *
 * This is `generate_loan_schedule`'s own query, with the contract supplied as
 * a literal set rather than read from `loan_periods`. Everything that decides
 * a date or an amount — the anchored month boundaries, the window join, the
 * remainder placement — is character-for-character the expression the
 * function uses.
 */
async function sqlSchedule(
  disbursementDate: string,
  periods: readonly { principal: number; interest: number }[],
  intervalDays: number,
): Promise<readonly SqlRow[]> {
  const periodValues = periods
    .map(
      (period, index) =>
        `(${String(index + 1)}::smallint, ${String(period.principal)}::bigint, ${String(period.interest)}::bigint)`,
    )
    .join(', ');

  return query<SqlRow>(
    `with
       anchor as (select $1::date as start_date, $2::integer as interval_days),
       contract (period_number, principal_portion, interest) as (values ${periodValues}),
       cadence as (
         select (a.start_date + (step * a.interval_days))::date as due_date
         from anchor a,
              pg_catalog.generate_series(
                1,
                ((a.start_date + ($3 || ' months')::interval)::date - a.start_date)
                  / a.interval_days
              ) as step
       ),
       windows as (
         select c.period_number,
                (a.start_date + ((c.period_number - 1) || ' months')::interval)::date
                  as win_start,
                (a.start_date + (c.period_number || ' months')::interval)::date
                  as win_end
         from contract c, anchor a
       ),
       assigned as (
         select w.period_number, c.due_date,
                pg_catalog.row_number() over (order by c.due_date) as loan_position,
                pg_catalog.row_number() over (
                  partition by w.period_number order by c.due_date
                ) as period_position
         from windows w
         join cadence c on c.due_date >= w.win_start and c.due_date < w.win_end
       ),
       -- The standard collection: the agreed total over the collections the
       -- cadence produces, rounded up to the next note, in the same two
       -- integer ceilings the function uses.
       figures as (
         select
           (select pg_catalog.sum(principal_portion + interest)::bigint from contract)
             as contract_total,
           (select pg_catalog.sum(interest)::bigint from contract) as interest_total,
           (select pg_catalog.count(*)::integer from assigned) as collections
       ),
       standard as (
         select
           f.contract_total,
           f.collections,
           case
             when f.contract_total = 0 then 0::bigint
             else ((((f.contract_total + f.collections - 1) / f.collections) + 499) / 500)
                    * 500
           end as amount
         from figures f
       ),
       plan as (
         select
           s.contract_total,
           s.amount,
           case
             when s.amount = 0 then s.collections
             else ((s.contract_total + s.amount - 1) / s.amount)::integer
           end as used
         from standard s
       ),
       -- The collections the rounding leaves, each with the stretch of the
       -- contract it gathers.
       kept as (
         select
           a.period_number,
           a.due_date,
           a.loan_position,
           a.period_position,
           ((a.loan_position - 1) * p.amount) as span_from,
           least(a.loan_position * p.amount, p.contract_total) as span_to
         from assigned a, plan p
         where a.loan_position <= p.used
       ),
       split as (
         select
           k.period_number,
           k.due_date,
           k.loan_position,
           k.period_position,
           (k.span_to - k.span_from) as amount,
           case
             when f.contract_total = 0 then 0::bigint
             else pg_catalog.div(k.span_to::numeric * f.interest_total,
                                 f.contract_total::numeric)::bigint
                - pg_catalog.div(k.span_from::numeric * f.interest_total,
                                 f.contract_total::numeric)::bigint
           end as interest
         from kept k, figures f
       )
     select
       s.loan_position::text        as installment_number,
       s.period_number::text        as period_number,
       s.period_position::text      as period_installment_number,
       s.due_date::text             as due_date,
       (s.amount - s.interest)::text as scheduled_principal,
       s.interest::text             as scheduled_interest,
       s.amount::text               as expected_amount
     from split s
     order by s.loan_position`,
    [disbursementDate, intervalDays, String(periods.length)],
  );
}

/** Deterministic generator, so a failure is reproducible. */
function makeRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

function addDays(date: BusinessDate, days: number): BusinessDate {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return toBusinessDate(shifted.toISOString().slice(0, 10));
}

describeDb('schedule engine parity', () => {
  beforeAll(async () => {
    // Touch the pool before the loop, so a connection failure reports itself
    // once rather than three hundred times.
    await queryOne<{ ok: boolean }>(`select true as ok`);
  });

  afterAll(async () => {
    await closePool();
  });

  it('agrees with the TypeScript engine on 300 generated schedules', async () => {
    const random = makeRandom(20_261_005);
    let checked = 0;
    let totalInstallments = 0;

    for (let iteration = 0; iteration < 300; iteration += 1) {
      // Awkward principals on purpose: amounts that do not divide cleanly by
      // any plausible collection count.
      const principal = toUgx(50_001 + Math.floor(random() * 4_949_999));
      const termMonths = 1 + Math.floor(random() * 3);
      const bps = Math.floor(random() * 3_001); // 0% to 30%
      // Polytos Phase 3 added `weekly`, so the sweep covers the four fixed-day
      // cadences the business offers rather than the three it used to. Drawn
      // from the real set rather than a range, so a cadence the business
      // retires drops out of the sweep by editing one line.
      const FIXED_DAY_INTERVALS = [1, 2, 3, 7] as const;
      const intervalDays =
        FIXED_DAY_INTERVALS[Math.floor(random() * FIXED_DAY_INTERVALS.length)] ?? 1;

      // Four years of anchors, sweeping every month length, both month-end
      // clamps and two leap years.
      const disbursementDate = addDays(
        toBusinessDate('2026-01-01'),
        Math.floor(random() * 1_461),
      );

      const contract = calculateLoan({
        principal,
        monthlyInterestRateBps: bps,
        termMonths,
      });

      const periods: readonly SchedulePeriodInput[] = contract.periods.map((period) => ({
        periodNumber: period.periodNumber,
        principalPortion: period.principalPortion,
        interest: period.interest,
        totalObligation: period.totalObligation,
      }));

      const typescript = generateRepaymentSchedule({
        disbursementDate,
        periods,
        intervalDays,
      });

      const sql = await sqlSchedule(
        disbursementDate,
        contract.periods.map((period) => ({
          principal: period.principalPortion,
          interest: period.interest,
        })),
        intervalDays,
      );

      const context = `principal ${String(principal)}, term ${String(termMonths)}, bps ${String(bps)}, interval ${String(intervalDays)}, disbursed ${disbursementDate}`;

      expect(sql.length, `${context}: installment count`).toBe(
        typescript.installments.length,
      );

      // Compared row by row rather than on totals. Two schedules can share a
      // total and disagree about every date in it.
      for (const [index, expected] of typescript.installments.entries()) {
        const actual = sql[index];

        expect(actual, `${context}: row ${String(index + 1)} missing`).toBeDefined();

        expect(
          {
            installmentNumber: Number(actual?.installment_number),
            loanPeriodNumber: Number(actual?.period_number),
            periodInstallmentNumber: Number(actual?.period_installment_number),
            dueDate: actual?.due_date,
            scheduledPrincipal: Number(actual?.scheduled_principal),
            scheduledInterest: Number(actual?.scheduled_interest),
            expectedAmount: Number(actual?.expected_amount),
          },
          `${context}: row ${String(index + 1)}`,
        ).toEqual({
          installmentNumber: expected.installmentNumber,
          loanPeriodNumber: expected.loanPeriodNumber,
          periodInstallmentNumber: expected.periodInstallmentNumber,
          dueDate: expected.dueDate,
          scheduledPrincipal: expected.scheduledPrincipal,
          scheduledInterest: expected.scheduledInterest,
          expectedAmount: expected.expectedAmount,
        });
      }

      totalInstallments += sql.length;
      checked += 1;
    }

    expect(checked).toBe(300);
    // A guard against the loop silently degenerating into empty comparisons:
    // 300 schedules of one to three months cannot be fewer than this.
    expect(totalInstallments).toBeGreaterThan(5_000);
  });

  it('agrees on every month-end and leap-year anchor the specification names', async () => {
    const ANCHORS = [
      '2027-01-28',
      '2027-01-29',
      '2027-01-30',
      '2027-01-31',
      '2027-02-28',
      '2028-01-28',
      '2028-01-29',
      '2028-01-30',
      '2028-01-31',
      '2028-02-28',
      '2028-02-29',
      '2027-04-30',
      '2027-08-31',
      '2027-12-31',
      '2026-11-30',
    ] as const;

    for (const anchor of ANCHORS) {
      for (const termMonths of [1, 2, 3]) {
        for (const intervalDays of [1, 2, 3]) {
          const contract = calculateLoan({
            principal: toUgx(600_001),
            monthlyInterestRateBps: 1_500,
            termMonths,
          });

          const typescript = generateRepaymentSchedule({
            disbursementDate: toBusinessDate(anchor),
            periods: contract.periods,
            intervalDays,
          });

          const sql = await sqlSchedule(
            anchor,
            contract.periods.map((period) => ({
              principal: period.principalPortion,
              interest: period.interest,
            })),
            intervalDays,
          );

          const context = `${anchor}, ${String(termMonths)}m, every ${String(intervalDays)}d`;

          expect(
            sql.map((row) => row.due_date),
            `${context}: dates`,
          ).toEqual(typescript.installments.map((row) => row.dueDate));

          expect(
            sql.map((row) => Number(row.expected_amount)),
            `${context}: amounts`,
          ).toEqual(typescript.installments.map((row) => row.expectedAmount));
        }
      }
    }
  });

  it('agrees that PostgreSQL and addBusinessMonths clamp and anchor alike', async () => {
    // The single most load-bearing shared assumption. If these two ever
    // disagreed about 31 January, every schedule anchored on a month end
    // would differ between preview and record.
    const { addBusinessMonths } = await import('@/lib/domain/datetime');

    const CASES = [
      ['2027-01-31', 1],
      ['2027-01-31', 2],
      ['2027-01-31', 3],
      ['2028-01-31', 1],
      ['2028-01-29', 1],
      ['2026-08-31', 1],
      ['2026-08-31', 2],
      ['2026-11-30', 3],
      ['2028-02-29', 12],
      ['2026-12-31', 2],
    ] as const;

    for (const [date, months] of CASES) {
      const row = await queryOne<{ result: string }>(
        `select ($1::date + ($2 || ' months')::interval)::date::text as result`,
        [date, String(months)],
      );

      expect(row.result, `${date} + ${String(months)} months`).toBe(
        addBusinessMonths(toBusinessDate(date), months),
      );
    }
  });

  it('agrees on the integer allocation rule, including the awkward cases', async () => {
    // `divideEvenly(amount, parts, 'last')` against the SQL CASE expression,
    // over the remainder shapes that matter: none, one, almost all, and an
    // amount smaller than the number of parts.
    const { divideEvenly } = await import('@/lib/domain/money');

    const CASES = [
      [100_000, 30],
      [100_001, 3],
      [100_000, 7],
      [1, 30],
      [7, 30],
      [29, 30],
      [30, 30],
      [31, 30],
      [0, 10],
      [999_999, 91],
      [245_001, 60],
    ] as const;

    for (const [amount, parts] of CASES) {
      const rows = await query<{ part: string }>(
        `select ((($1::bigint / $2::bigint)
                  + case when position > $2::bigint - ($1::bigint % $2::bigint)
                         then 1 else 0 end))::text as part
           from pg_catalog.generate_series(1, $2::bigint) as position
          order by position`,
        [String(amount), String(parts)],
      );

      const sqlParts = rows.map((row) => Number(row.part));
      const tsParts = [...divideEvenly(toUgx(amount), parts, { remainder: 'last' })];

      expect(sqlParts, `${String(amount)} over ${String(parts)}`).toEqual(tsParts);
      // And, whichever engine, nothing is lost.
      expect(sqlParts.reduce((total, part) => total + part, 0)).toBe(amount);
    }
  });
  // =========================================================================
  // Polytos Phase 3 — the calendar-monthly arm
  //
  // The fixed-day arm above is the one every stored schedule was built by, and
  // its parity is what proves nothing moved. This is the new arm, and it needs
  // its own parity for the same reason: the preview a member is shown is the
  // TypeScript engine's and the dates they are collected on are the
  // database's.
  //
  // The database side is driven through `public.monthly_collection_date`
  // rather than through a hand-copied expression, because that function *is*
  // the rule — `generate_loan_schedule` calls it, so there is nothing to keep
  // in step.
  // =========================================================================
  it('agrees with the TypeScript engine on calendar-monthly schedules', async () => {
    const random = makeRandom(20_261_021);
    let checked = 0;

    for (const anchor of ['clamp_to_month_end', 'roll_forward_to_next_month'] as const) {
      for (let iteration = 0; iteration < 120; iteration += 1) {
        const principal = toUgx(100_001 + Math.floor(random() * 4_899_999));
        const termMonths = 1 + Math.floor(random() * 5);
        const bps = Math.floor(random() * 1_001);

        const disbursementDate = addDays(
          toBusinessDate('2024-01-01'),
          Math.floor(random() * 1_096),
        );

        const contract = calculateLoan({
          principal,
          monthlyInterestRateBps: bps,
          termMonths,
        });

        const periods: readonly SchedulePeriodInput[] = contract.periods.map(
          (period) => ({
            periodNumber: period.periodNumber,
            principalPortion: period.principalPortion,
            interest: period.interest,
            totalObligation: period.totalObligation,
          }),
        );

        const typescript = generateRepaymentSchedule({
          disbursementDate,
          periods,
          cadenceKind: 'calendar_month',
          monthAnchor: anchor,
        });

        const sql = await query<{ months: string; due_date: string }>(
          `select step::text as months,
                  public.monthly_collection_date($1::date, step, $3)::text as due_date
             from pg_catalog.generate_series(1, $2::int) as step
            order by step`,
          [disbursementDate, termMonths, anchor],
        );

        const context = `${anchor}: principal ${String(principal)}, term ${String(termMonths)}, bps ${String(bps)}, disbursed ${disbursementDate}`;

        // One collection per contractual month, by construction on both sides.
        expect(typescript.installments.length, `${context}: count`).toBe(termMonths);
        expect(sql.length, `${context}: count`).toBe(termMonths);

        for (const [index, installment] of typescript.installments.entries()) {
          expect(installment.dueDate, `${context}: collection ${String(index + 1)}`).toBe(
            sql[index]?.due_date,
          );

          // And each collection gathers its own month's whole obligation, with
          // no division and therefore no remainder to lose.
          expect(
            installment.scheduledPrincipal,
            `${context}: principal ${String(index + 1)}`,
          ).toBe(contract.periods[index]?.principalPortion);
          expect(
            installment.scheduledInterest,
            `${context}: interest ${String(index + 1)}`,
          ).toBe(contract.periods[index]?.interest);
        }

        expect(typescript.cadenceKind, context).toBe('calendar_month');
        expect(typescript.intervalDays, context).toBeNull();
        expect(typescript.monthAnchor, context).toBe(anchor);
        expect(typescript.totalScheduledAmount, context).toBe(
          contract.totalExpectedRepayment,
        );

        checked += 1;
      }
    }

    expect(checked).toBe(240);
  });

  it('refuses a calendar-monthly preview while the convention is undecided', () => {
    // Fail shut, on both sides. The database arm is asserted in
    // tests/db/calendar-month-schedule.test.ts; this is the preview, so a
    // member is never shown a collection date nobody chose.
    const contract = calculateLoan({
      principal: toUgx(500_000),
      monthlyInterestRateBps: 500,
      termMonths: 3,
    });

    expect(() =>
      generateRepaymentSchedule({
        disbursementDate: toBusinessDate('2026-01-31'),
        periods: contract.periods.map((period) => ({
          periodNumber: period.periodNumber,
          principalPortion: period.principalPortion,
          interest: period.interest,
          totalObligation: period.totalObligation,
        })),
        cadenceKind: 'calendar_month',
        monthAnchor: null,
      }),
    ).toThrow(/has not decided it/i);
  });

  it('refuses a cadence carrying both an interval and an anchor', () => {
    const contract = calculateLoan({
      principal: toUgx(500_000),
      monthlyInterestRateBps: 500,
      termMonths: 2,
    });

    const periods = contract.periods.map((period) => ({
      periodNumber: period.periodNumber,
      principalPortion: period.principalPortion,
      interest: period.interest,
      totalObligation: period.totalObligation,
    }));

    // The same pairing the two CHECK constraints state in the database, so
    // the preview cannot be asked for a schedule the generator would refuse.
    expect(() =>
      generateRepaymentSchedule({
        disbursementDate: toBusinessDate('2026-01-15'),
        periods,
        cadenceKind: 'calendar_month',
        intervalDays: 30,
        monthAnchor: 'clamp_to_month_end',
      }),
    ).toThrow(/no collection interval in days/i);

    expect(() =>
      generateRepaymentSchedule({
        disbursementDate: toBusinessDate('2026-01-15'),
        periods,
        cadenceKind: 'fixed_days',
        intervalDays: 7,
        monthAnchor: 'clamp_to_month_end',
      }),
    ).toThrow(/no monthly collection anchor/i);
  });
});

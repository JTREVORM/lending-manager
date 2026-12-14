/**
 * The preview and the database must agree about the schedule.
 *
 * `planTakeOn` is shown to the Owner before a take-on is performed, and
 * `take_on_existing_agreement` writes the schedule afterwards. The preview
 * exists so that somebody approving figures can see what they produce; it is
 * worth nothing if the two can drift, and nothing in TypeScript can stop them
 * drifting.
 *
 * So this runs real take-ons against the real function and compares every
 * collection, row for row: the due date, the amount, the principal and the
 * interest. If the function's arithmetic is ever changed, this fails rather
 * than the preview quietly becoming a work of fiction.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createTestUser, deleteTestUsers, type TestUser } from '../helpers/auth-fixtures';
import { closePool, getClient, hasDatabase, query, queryOne } from '../helpers/db';
import { deleteTestLoans, nextNin, nextPhone } from '../helpers/loan-fixtures';
import { deleteTestPayments } from '../helpers/payment-fixtures';
import { toBusinessDate } from '@/lib/domain/datetime';
import { planTakeOn } from '@/lib/domain/take-on';

const d = hasDatabase ? describe : describe.skip;

interface Agreement {
  readonly label: string;
  readonly date: string;
  readonly principal: number;
  readonly interest: number;
  readonly total: number;
  readonly daily: number;
  /**
   * The Owner's written authorisation, where the agreement prices above the
   * product's standard rate.
   *
   * One of these agreements needs it, and that is the point of including it:
   * 41,100 of interest on 273,900 over a month is 1,501 bp where the product
   * permits 1,500, so the ceiling refuses it by fifteen shillings. The
   * business's decision was to leave the global tolerance at zero and
   * authorise that one difference in writing, which is exactly this argument.
   */
  readonly authorisation?: string;
}

/**
 * The four shapes the December reconciliation actually produced, plus two
 * that exercise the rounding: a loan with no interest, and one whose daily
 * figure divides the total exactly so there is no remainder on the last line.
 */
const AGREEMENTS: readonly Agreement[] = [
  {
    label: 'a remainder on the last collection',
    date: '2026-12-01',
    principal: 305_200,
    interest: 45_800,
    total: 351_000,
    daily: 10_000,
  },
  {
    label: 'a small remainder against a large daily figure',
    date: '2026-12-08',
    principal: 434_700,
    interest: 65_300,
    total: 500_000,
    daily: 16_500,
  },
  {
    label: 'a total the daily figure divides exactly',
    date: '2026-12-09',
    principal: 273_900,
    interest: 41_100,
    total: 315_000,
    daily: 10_500,
    authorisation:
      'Owner authorisation: the agreed interest of 41,100 is 15 shillings above the ceiling of 41,085, a rounding to the nearest hundred on the figure written on the agreement. The global tolerance stays at zero.',
  },
  {
    label: 'no interest at all',
    date: '2026-12-01',
    principal: 60_000,
    interest: 0,
    total: 60_000,
    daily: 7_000,
  },
];

/**
 * A borrower with nothing on the books.
 *
 * `max_active_loans_per_client` is one, so each agreement below needs its own
 * borrower — otherwise the second take-on is refused for the right reason and
 * tells this suite nothing about arithmetic.
 */
async function freshClient(): Promise<string> {
  const row = await queryOne<{ id: string }>(
    `insert into public.clients
       (full_name, sex, date_of_birth, phone, occupation, village_area, district, status)
     values ('Parity Borrower', 'female', '1990-01-01', $1, 'Trader', 'Kalerwe', 'Kampala',
             'active')
     returning id::text as id`,
    [nextPhone()],
  );
  await query(`insert into public.client_identities (client_id, nin) values ($1, $2)`, [
    row.id,
    nextNin('CF'),
  ]);
  return row.id;
}

d('the take-on preview and the database agree', () => {
  let owner: TestUser;

  beforeAll(async () => {
    owner = await createTestUser('owner_admin');
  }, 120_000);

  afterAll(async () => {
    await deleteTestPayments();
    await deleteTestLoans();
    await deleteTestUsers();
    await closePool();
  });

  for (const [index, agreement] of AGREEMENTS.entries()) {
    it(`writes the previewed schedule for ${agreement.label}`, async () => {
      const plan = planTakeOn({
        agreementDate: toBusinessDate(agreement.date),
        principal: agreement.principal,
        agreedInterest: agreement.interest,
        totalRepayment: agreement.total,
        dailyRepayment: agreement.daily,
      });

      expect(plan.reconciles).toBe(true);

      const connection = await getClient();
      let loanId: string;
      try {
        await connection.query('begin');
        await connection.query(`select set_config('request.jwt.claim.sub', $1, true)`, [
          owner.authUserId,
        ]);
        const clientId = await freshClient();
        const written = await connection.query<{ loan: string }>(
          `select public.take_on_existing_agreement(
             $1, $2, $3::date, $4, $5, $6, $7, 'opening_position', null, '[]'::jsonb,
             null, null, $8
           )::text as loan`,
          [
            `parity:${String(index)}`,
            clientId,
            agreement.date,
            agreement.principal,
            agreement.interest,
            agreement.total,
            agreement.daily,
            agreement.authorisation ?? null,
          ],
        );
        loanId = written.rows[0]!.loan;
        await connection.query('commit');
      } catch (error) {
        await connection.query('rollback');
        throw error;
      } finally {
        connection.release();
      }

      const written = await query<{
        installment_number: number;
        due_date: string;
        expected_amount: string;
        scheduled_principal: string;
        scheduled_interest: string;
      }>(
        `select installment_number, due_date::text as due_date, expected_amount::text,
                scheduled_principal::text, scheduled_interest::text
           from public.loan_installments
          where loan_id = $1
          order by installment_number`,
        [loanId],
      );

      expect(written).toHaveLength(plan.collections.length);

      for (const [position, row] of written.entries()) {
        const previewed = plan.collections[position]!;

        expect({
          number: row.installment_number,
          due: row.due_date,
          amount: Number(row.expected_amount),
          principal: Number(row.scheduled_principal),
          interest: Number(row.scheduled_interest),
        }).toEqual({
          number: previewed.installmentNumber,
          due: previewed.dueDate,
          amount: previewed.expectedAmount,
          principal: previewed.scheduledPrincipal,
          interest: previewed.scheduledInterest,
        });
      }
    }, 60_000);
  }
});

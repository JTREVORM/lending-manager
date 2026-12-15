import 'server-only';

import { logger } from '@/lib/logger';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { toBusinessDate, type BusinessDate } from '@/lib/domain/datetime';
import { toUgx, type UgxAmount } from '@/lib/domain/money';
import type { DashboardInstallmentInput } from '@/lib/domain/portal-dashboard';

/**
 * The one read the client dashboard adds.
 *
 * ## Why this is not `getLoanStatement` per loan
 *
 * The dashboard's installment tracker needs every stored collection on every
 * running loan, and `getLoanStatement` would supply them — at three queries a
 * loan, two of which the dashboard does not use. For a borrower with two
 * loans that is six round trips to draw one grid, on the page a customer opens
 * first and most often.
 *
 * So this asks the one question the tracker has: the collections on these
 * loans, four columns wide, in one request. `loan_installment_coverage` is the
 * same view the statement reads and the same view the delinquency figures are
 * derived from, so the grid cannot disagree with the schedule or with the
 * position — there is no second source to drift from.
 *
 * ## Nothing is recomputed, including what remains
 *
 * `remaining_amount` is read, not obtained by subtracting the allocation from
 * the expectation. The view derives it from the allocations of posted payments
 * only — a reversed payment contributes nothing — and reproducing that rule
 * here would be a second implementation of it, free to fall out of step the
 * first time reversal handling changes.
 *
 * ## Row Level Security decides what comes back
 *
 * Through the caller's own client, so the policies on `loan_installments` and
 * `payment_allocations` apply: a borrower reaches the collections on their own
 * loans and nobody else's. The loan ids passed in came from
 * `listClientDelinquency`, which is itself bounded the same way — so this is
 * narrowing a set the policies have already decided, not widening one.
 */

export interface PortalInstallmentRow extends DashboardInstallmentInput {
  readonly loanId: string;
  readonly installmentNumber: number;
  readonly dueDate: BusinessDate;
  readonly expectedAmount: UgxAmount;
  readonly allocatedAmount: UgxAmount;
  readonly remainingAmount: UgxAmount;
}

/**
 * Every stored collection on the given loans, oldest first.
 *
 * An empty list of loans returns an empty result without a query: PostgREST's
 * `in` with no values is a request that cannot match, and sending it would be
 * a round trip to be told nothing.
 */
export async function listClientInstallments(
  loanIds: readonly string[],
): Promise<readonly PortalInstallmentRow[]> {
  if (loanIds.length === 0) return [];

  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('loan_installment_coverage')
    .select(
      'loan_id, installment_number, due_date, expected_amount, allocated_amount, remaining_amount',
    )
    .in('loan_id', [...loanIds])
    .order('due_date', { ascending: true })
    .order('installment_number', { ascending: true });

  if (error !== null) {
    logger.warn('Could not read a borrower"s collections for the dashboard.', {
      code: error.code,
    });
    return [];
  }

  return (data ?? []).map((raw) => {
    const row = raw as Readonly<Record<string, unknown>>;

    return {
      loanId: String(row.loan_id),
      installmentNumber: Number(row.installment_number),
      dueDate: toBusinessDate(String(row.due_date)),
      expectedAmount: toUgx(Number(row.expected_amount)),
      allocatedAmount: toUgx(Number(row.allocated_amount)),
      remainingAmount: toUgx(Number(row.remaining_amount)),
    };
  });
}

/**
 * The display names of the repayment cadences, by key.
 *
 * One query for the whole register rather than one per loan, and deliberately
 * **not** filtered on `is_active`: a loan written under a cadence the business
 * has since retired still has to say what it was written under, and filtering
 * would blank the field on exactly the historical loans a customer is most
 * likely to be asking about. `getRepaymentFrequencyLabel` in
 * `lib/data/products.ts` makes the same choice for the staff screens, for the
 * same reason.
 *
 * Any signed-in reader may select the register
 * (`repayment_frequencies_select_authenticated`), a customer included, and no
 * row in it says anything confidential — it is the lender's own published
 * vocabulary.
 *
 * A key the register does not hold falls back to the key itself at the call
 * site, which is what the screens showed before labels existed, so an
 * unreadable row loses nothing.
 */
export async function getRepaymentFrequencyLabels(): Promise<
  ReadonlyMap<string, string>
> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('repayment_frequencies')
    .select('key, label');

  if (error !== null) {
    logger.warn('Could not read the repayment cadence labels.', { code: error.code });
    return new Map();
  }

  return new Map((data ?? []).map((row) => [String(row.key), String(row.label)]));
}

/**
 * The product each of these loans was written under, by loan id.
 *
 * ## Why the snapshot rather than the product register
 *
 * `loan_products` requires `products:view`, which a customer does not hold and
 * should not: the register carries every product the business offers, with its
 * ceilings and its rate bands, and that is the lender's commercial
 * configuration rather than anything about this borrower.
 *
 * `loan_product_snapshots` is the opposite — one row per loan, frozen at
 * approval, and its policy grants a borrower the row for **their own** loan
 * explicitly ("the terms they agreed to are theirs to see", migration
 * 20261012000200). So this reads the product name a customer is entitled to:
 * the one on their own agreement.
 *
 * It is also the more correct figure quite apart from authorization. A product
 * renamed last month did not rename the agreement signed in March, and the
 * snapshot is what that agreement says.
 */
export async function getLoanProductNames(
  loanIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  if (loanIds.length === 0) return new Map();

  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from('loan_product_snapshots')
    .select('loan_id, product_name')
    .in('loan_id', [...loanIds]);

  if (error !== null) {
    logger.warn('Could not read the product names for a borrower"s loans.', {
      code: error.code,
    });
    return new Map();
  }

  return new Map(
    (data ?? []).map((row) => [String(row.loan_id), String(row.product_name)]),
  );
}

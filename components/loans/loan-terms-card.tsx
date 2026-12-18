import { Money } from '@/components/ui/money';
import { toUgx } from '@/lib/domain/money';

/**
 * The six figures an approver reads first.
 *
 * ## Why the total is set apart
 *
 * It is the one figure that is quoted to the borrower, and it was previously
 * the eighth row of a two-column definition list, below the interest method
 * and the intended disbursement date. On LN260050 it was also *wrong* — zero,
 * because `approve_loan` is what writes `total_expected_repayment` and until
 * it runs the column holds nothing. Both are fixed here: the figure is
 * computed where it is not yet stored, and it is given the weight it has in
 * the conversation at the counter.
 *
 * ## Calculated and agreed are not the same word
 *
 * Before approval every figure below is what the calculation says, and the
 * heading says so. After it they are the contract. The component is told
 * which, rather than inferring it from a status, because the same distinction
 * is made in three places and one source for it is one place to get it wrong.
 */
export function LoanTermsCard({
  principal,
  interest,
  totalRepayable,
  rateLabel,
  termLabel,
  frequencyLabel,
  provisional,
}: {
  readonly principal: number;
  readonly interest: number | null;
  readonly totalRepayable: number | null;
  readonly rateLabel: string;
  readonly termLabel: string;
  readonly frequencyLabel: string;
  readonly provisional: boolean;
}) {
  return (
    <section
      aria-labelledby="terms-heading"
      className="border-border bg-surface min-w-0 space-y-4 rounded-xl border p-4 shadow-xs sm:p-5"
    >
      <h2 id="terms-heading" className="text-text text-base font-semibold">
        {provisional ? 'Proposed loan terms' : 'Agreed loan terms'}
      </h2>

      <dl className="grid min-w-0 gap-3 sm:grid-cols-3">
        <Figure label="Principal">
          <Money amount={toUgx(principal)} size="lg" weight="bold" />
        </Figure>

        <Figure label={provisional ? 'Interest (calculated)' : 'Interest'}>
          <Money
            amount={interest === null ? null : toUgx(interest)}
            size="lg"
            weight="bold"
          />
        </Figure>

        <div className="bg-accent-2-surface border-accent-2/40 min-w-0 rounded-lg border px-3 py-2.5">
          <dt className="text-text-muted text-xs font-medium tracking-wide uppercase">
            {provisional ? 'Total repayable (calculated)' : 'Total repayable'}
          </dt>
          <dd className="text-text mt-1">
            <Money
              amount={totalRepayable === null ? null : toUgx(totalRepayable)}
              size="lg"
              weight="bold"
            />
          </dd>
        </div>
      </dl>

      <dl className="border-border grid min-w-0 gap-3 border-t pt-3 sm:grid-cols-3">
        <Figure label="Interest rate" small>
          {rateLabel}
        </Figure>
        <Figure label="Term" small>
          {termLabel}
        </Figure>
        <Figure label="Repayment frequency" small>
          {frequencyLabel}
        </Figure>
      </dl>
    </section>
  );
}

function Figure({
  label,
  children,
  small = false,
}: {
  readonly label: string;
  readonly children: React.ReactNode;
  readonly small?: boolean;
}) {
  return (
    <div className="min-w-0 px-3 py-2.5">
      <dt className="text-text-muted text-xs font-medium tracking-wide uppercase">
        {label}
      </dt>
      <dd
        className={
          small
            ? 'text-text mt-1 text-base font-semibold break-words'
            : 'text-text mt-1 break-words'
        }
      >
        {children}
      </dd>
    </div>
  );
}

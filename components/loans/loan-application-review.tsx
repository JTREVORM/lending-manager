import { Alert } from '@/components/ui/alert';
import { Card } from '@/components/ui/card';
import { LoanBreakdownTable } from '@/components/loans/loan-breakdown-table';
import { Money } from '@/components/ui/money';
import type { LoanPeriod } from '@/lib/domain/loan';
import { toUgx } from '@/lib/domain/money';
import { formatBps, toBps } from '@/lib/domain/rate';
import { formatCalendarDate } from '@/lib/domain/client';

/**
 * The application, read back as one thing before it is submitted.
 *
 * ## Why this exists
 *
 * The client's §7 names fourteen facts that must be clearly displayed, and
 * before Phase 4 they were spread across three screens: the terms on the loan
 * page, the product's questions and the documents here, the schedule nowhere
 * at all until approval. *"The Secretary could not complete the entire loan
 * preparation workflow"* was partly this — there was no point at which a
 * person could read what they were about to submit.
 *
 * So this is a review, in the sense the client's §5 asks for: one card per
 * group, every figure named, and the one thing a borrower always asks —
 * *"what do I pay back in total?"* — stated rather than implied.
 *
 * ## Why the schedule here is labelled an estimate
 *
 * Because it is one, and saying so is not a disclaimer. `calculateLoan` runs
 * the same arithmetic as `public.calculate_loan_breakdown`, and a parity test
 * holds the two to the period — but it runs it against the rate proposed
 * *now*, and approval recomputes from the product's rate *then*. If an Owner
 * moves the rate in between, the stored figures will differ from these. A
 * staff member reading a number aloud to a borrower has to know which of the
 * two they are holding.
 *
 * Nothing computed here is submitted anywhere. The form posts an amount, a
 * period, a cadence and at most a proposed rate.
 */
export interface ApplicationReviewProps {
  readonly borrowerName: string;
  readonly borrowerNumber: string;
  readonly productName: string;
  readonly productCode: string;
  /**
   * What the money is for.
   *
   * Business products ask this as a required question and store it on
   * `loan_business_details`; nothing else in the schema holds a purpose, so
   * for every other product this is the application's notes, labelled as
   * such. Inventing a column for it would be Phase 9's usability work, not
   * this phase's, and leaving the fact off the screen would miss the client's
   * §7 list.
   */
  readonly purpose: string | null;
  readonly purposeSource: 'business_details' | 'notes' | null;
  readonly principal: number;
  readonly interestRateBps: number;
  readonly rateIsProposed: boolean;
  readonly interestMethodLabel: string;
  readonly termMonths: number;
  readonly repaymentFrequencyLabel: string;
  readonly proposedDisbursementDate: string;
  readonly requiredGuarantors: number;
  readonly guarantorsAttached: number;
  readonly guarantorsConsented: number;
  readonly collateralRequired: boolean;
  readonly gracePeriodDays: number;
  readonly penaltyRateBps: number;
  readonly documentCount: number;
  readonly requiresSupportingDocuments: boolean;
  /**
   * The instalment breakdown, computed server-side by
   * `public.calculate_loan_breakdown` — the same function `approve_loan` uses
   * — or read from `loan_periods` once the loan has its own. Empty when the
   * terms as they stand cannot be priced at all.
   */
  readonly periods: readonly LoanPeriod[];
  readonly totalInterest: number;
  readonly totalExpected: number;
  /**
   * True while the figures are an estimate rather than the loan's own stored
   * breakdown. Not decoration: it is the difference between "this is what the
   * borrower owes" and "this is what the borrower would owe if the loan were
   * approved on today's terms".
   */
  readonly provisional: boolean;
}

export function LoanApplicationReview(props: ApplicationReviewProps) {
  const { periods, totalInterest, totalExpected, provisional } = props;

  return (
    <div className="min-w-0 space-y-4">
      {/* --- Who, and what for -------------------------------------------- */}
      <Card className="min-w-0 space-y-3">
        <h3 className="text-text text-base font-semibold">
          The borrower and the product
        </h3>
        <dl className="grid min-w-0 gap-3 sm:grid-cols-2">
          <Fact label="Borrower">
            {props.borrowerName} ({props.borrowerNumber})
          </Fact>
          <Fact label="Loan product">
            {props.productName} ({props.productCode})
          </Fact>
          <Fact label="Loan purpose" wide>
            {props.purpose === null || props.purpose.trim() === '' ? (
              <span className="text-text-muted">
                Not recorded.{' '}
                {props.purposeSource === 'business_details'
                  ? 'This product asks for it below.'
                  : 'This product does not ask for it; the application’s notes are where it would go.'}
              </span>
            ) : (
              <>
                <span className="break-words">{props.purpose}</span>
                {props.purposeSource === 'notes' ? (
                  <span className="text-text-muted mt-0.5 block text-sm">
                    From the application’s notes. This product does not ask the question
                    separately.
                  </span>
                ) : null}
              </>
            )}
          </Fact>
        </dl>
      </Card>

      {/* --- The terms ---------------------------------------------------- */}
      <Card className="min-w-0 space-y-3">
        <h3 className="text-text text-base font-semibold">The terms applied for</h3>
        <dl className="grid min-w-0 gap-3 sm:grid-cols-2">
          <Fact label="Requested principal">
            <Money amount={toUgx(props.principal)} />
          </Fact>
          <Fact label="Monthly interest rate">
            {formatBps(toBps(props.interestRateBps))}
            {props.rateIsProposed ? (
              <span className="text-text-muted ml-1 text-sm">
                proposed — set at approval
              </span>
            ) : null}
          </Fact>
          <Fact label="Interest calculation method">{props.interestMethodLabel}</Fact>
          <Fact label="Loan duration">
            {props.termMonths === 1 ? '1 month' : `${String(props.termMonths)} months`}
          </Fact>
          <Fact label="Repayment frequency">{props.repaymentFrequencyLabel}</Fact>
          <Fact label="Intended disbursement">
            {formatCalendarDate(props.proposedDisbursementDate)}
          </Fact>
        </dl>
      </Card>

      {/* --- Security and cover ------------------------------------------- */}
      <Card className="min-w-0 space-y-3">
        <h3 className="text-text text-base font-semibold">Guarantor requirements</h3>
        <dl className="grid min-w-0 gap-3 sm:grid-cols-2">
          <Fact label="Guarantors required">
            {props.requiredGuarantors === 0
              ? 'None required'
              : props.requiredGuarantors === 1
                ? 'At least one'
                : `At least ${String(props.requiredGuarantors)}`}
          </Fact>
          <Fact label="Guarantors attached">
            {String(props.guarantorsAttached)}
            {props.guarantorsAttached > 0 ? (
              <span className="text-text-muted ml-1 text-sm">
                {props.guarantorsConsented === props.guarantorsAttached
                  ? 'all have signed the undertaking'
                  : `${String(props.guarantorsConsented)} have signed the undertaking`}
              </span>
            ) : null}
          </Fact>
          <Fact label="Security">
            {props.collateralRequired
              ? 'This product requires collateral'
              : 'Not required by this product'}
          </Fact>
          <Fact label="Supporting documents">
            {props.documentCount === 0
              ? props.requiresSupportingDocuments
                ? 'None filed — this product expects them'
                : 'None filed'
              : props.documentCount === 1
                ? 'One filed'
                : `${String(props.documentCount)} filed`}
          </Fact>
        </dl>
      </Card>

      {/* --- Charges ------------------------------------------------------ */}
      <Card className="min-w-0 space-y-3">
        <h3 className="text-text text-base font-semibold">Applicable charges</h3>
        <p className="text-text-muted text-sm">
          This business charges no arrangement or processing fee: interest is the price of
          the loan. What is listed here is what becomes payable if the loan is not cleared
          on time, at the rates this loan was written under.
        </p>
        <dl className="grid min-w-0 gap-3 sm:grid-cols-2">
          <Fact label="Grace period after expiry">
            {props.gracePeriodDays === 1
              ? '1 day'
              : `${String(props.gracePeriodDays)} days`}
          </Fact>
          <Fact label="Late penalty, once, on the remaining debt">
            {formatBps(toBps(props.penaltyRateBps))}
          </Fact>
        </dl>
      </Card>

      {/* --- The money ---------------------------------------------------- */}
      <section aria-labelledby="estimate-heading" className="min-w-0 space-y-3">
        <h3 id="estimate-heading" className="text-text text-base font-semibold">
          {provisional ? 'Estimated instalment schedule' : 'The contractual repayment'}
        </h3>

        {periods.length === 0 ? (
          <Alert tone="warning">
            The instalment schedule cannot be estimated from the terms as they stand.
            Correct the amount, the period or the rate and it will appear here.
          </Alert>
        ) : (
          <>
            {/*
              Only the one figure, and deliberately.

              The breakdown table below already carries the principal and the
              total interest twice — once in its total row and once in its own
              summary — so repeating all three here made the same three numbers
              appear three times inside twenty lines, which is how a screen
              teaches somebody to stop reading it. What the client's §7 asks to
              be *clearly displayed* is the total contractual repayment, and
              that is the figure a borrower asks for by name.
            */}
            <Card className="min-w-0">
              <dl className="min-w-0">
                <Fact label="Total contractual repayment">
                  <strong className="text-text text-lg">
                    <Money amount={toUgx(totalExpected)} />
                  </strong>
                  {provisional ? (
                    <span className="text-text-muted mt-0.5 block text-sm">
                      On today&rsquo;s terms. Recalculated and recorded at approval.
                    </span>
                  ) : null}
                </Fact>
              </dl>
            </Card>

            <LoanBreakdownTable
              periods={periods}
              principal={props.principal}
              totalInterest={totalInterest}
              totalExpected={totalExpected}
              provisional={provisional}
            />
          </>
        )}
      </section>
    </div>
  );
}

function Fact({
  label,
  children,
  wide = false,
}: {
  readonly label: string;
  readonly children: React.ReactNode;
  readonly wide?: boolean;
}) {
  return (
    <div className={wide ? 'min-w-0 sm:col-span-2' : 'min-w-0'}>
      <dt className="text-text-muted text-sm">{label}</dt>
      <dd className="text-text mt-0.5 break-words">{children}</dd>
    </div>
  );
}

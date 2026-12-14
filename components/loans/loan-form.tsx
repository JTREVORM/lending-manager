'use client';

import { useActionState, useMemo, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { useFormValues } from '@/components/ui/form-values';
import { Label } from '@/components/ui/label';
import { FormSection, FullWidth } from '@/components/clients/form-section';
import { SelectField } from '@/components/clients/select-field';
import { Money } from '@/components/ui/money';
import { LoanBreakdownTable } from './loan-breakdown-table';
import { createLoanAndRedirect, updateLoanDraftAction } from '@/lib/loans/actions';
import { agreedTotalDifference, calculateLoan } from '@/lib/domain/loan';
import { formatUgx, toUgx } from '@/lib/domain/money';
import { formatBps, toBps } from '@/lib/domain/rate';
import { bpsToPercent, percentToBps } from '@/lib/loans/application-policy';
import type { LoanDetail } from '@/lib/data/loans';
import type { ActionResult } from '@/lib/auth/actions';
import type { LoanActionResult } from '@/lib/loans/actions';

/**
 * A whole-shilling amount as typed, or null while it is not one yet.
 *
 * Spaces and thousands separators are forgiven because staff type them; a
 * half-typed figure is not an error, it is somebody still typing, so this
 * returns null rather than throwing. Exported because both loan forms parse
 * the same two money boxes and must agree on what counts as an amount.
 */
export function parseWholeAmount(text: string): number | null {
  const cleaned = text.replace(/[\s,]/g, '');
  if (!/^\d+$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

export interface LoanFormSettings {
  readonly defaultMonthlyInterestRateBps: number;
  readonly minLoanAmount: number;
  readonly maxLoanAmount: number | null;
  readonly minLoanTermMonths: number;
  readonly maxLoanTermMonths: number;
  readonly multiMonthMinAmount: number;
  readonly defaultRepaymentFrequency: string;
  /**
   * The business's floor on guarantors, which every product sits above.
   *
   * `validate_loan_for_approval` requires
   * `greatest(business_settings.min_guarantors_required, product.min_guarantors)`,
   * and these forms used to show the product's figure alone. On LN260001 the
   * product asked for none, the business asked for one, the form said "None
   * required by this product", and the application reached
   * `pending_approval` with no guarantor — where guarantors can no longer be
   * added. Showing one number and enforcing another is how an application
   * becomes un-completable.
   */
  readonly minGuarantorsRequired: number;
  /**
   * How far the agreed contractual total may sit from the calculated one
   * before the Owner has to accept the difference in writing.
   *
   * Zero on a business that has not set it, which is the backward-compatible
   * setting: every difference then needs the Owner. Shown rather than assumed,
   * because the figure is a release decision and the screen must not state a
   * tolerance the database does not hold.
   */
  readonly agreedTotalToleranceUgx: number;
}

/**
 * How many guarantors this application actually needs.
 *
 * The stricter of the two rules, which is the one `validate_loan_for_approval`
 * applies. Exported because three screens must agree on it, and because the
 * number staff are shown has to be the number the database will ask for.
 */
export function effectiveMinGuarantors(
  productMinGuarantors: number | undefined,
  businessMinGuarantors: number,
): number {
  return Math.max(productMinGuarantors ?? 0, businessMinGuarantors);
}

/**
 * A borrower in the picker, with whatever stands in the way of lending to them.
 *
 * Both reasons at once where both apply: a borrower can perfectly well have an
 * active loan *and* an incomplete profile, and an officer told only about the
 * first will clear it and meet the second.
 */
export function clientPickerLabel(client: ClientOption): string {
  const reasons = [
    client.status ?? '',
    client.hasActiveLoan ? 'has an active loan' : '',
    client.profileIncomplete ? 'profile incomplete' : '',
  ].filter((reason) => reason !== '');

  return reasons.length === 0 ? client.label : `${client.label} — ${reasons.join(', ')}`;
}

/** The requirement in a sentence, for a form that has to say it plainly. */
export function describeGuarantorRequirement(required: number): string {
  if (required === 0) return 'None required';
  if (required === 1) return 'At least one';
  return `At least ${String(required)}`;
}

/**
 * A product, as the application form needs it.
 *
 * Everything the form uses to narrow itself: the amounts, the periods, the
 * cadences, the rate and whether it may be moved, and which further questions
 * the product asks. All of it read server-side from `loan_product_catalogue`;
 * none of it accepted from the browser.
 */
export interface ProductOption {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly description: string | null;
  readonly isDefault: boolean;
  readonly minAmount: number;
  readonly maxAmount: number;
  readonly defaultInterestRateBps: number;
  readonly minInterestRateBps: number;
  readonly maxInterestRateBps: number;
  readonly interestMethod: string;
  readonly interestOverrideAllowed: boolean;
  readonly minTermMonths: number;
  readonly maxTermMonths: number;
  readonly allowedTermMonths: readonly number[] | null;
  readonly allowedRepaymentFrequencies: readonly string[];
  readonly defaultRepaymentFrequency: string;
  readonly guarantorRequired: boolean;
  readonly minGuarantors: number;
  readonly collateralRequired: boolean;
  readonly applicationProfile: string;
  readonly requiresSupportingDocuments: boolean;
}

export interface ClientOption {
  readonly id: string;
  readonly label: string;
  readonly hasActiveLoan: boolean;
  /**
   * Is a detail a new loan requires still missing from this borrower's record?
   *
   * `loans_require_complete_client_profile` refuses the loan — at submission,
   * at approval and at disbursement — while any of phone, sex, date of birth,
   * occupation, village or area and district is absent. Forty-one of the
   * forty-eight borrowers carried in from the paper register are in that
   * state, and the picker said nothing: an officer chose the borrower, filled
   * in the whole application and met the refusal at the end of it.
   *
   * Flagged rather than hidden, on the same principle as the active-loan
   * marker beside it. Somebody looking for a borrower needs to be told why
   * they cannot be chosen, not to find them mysteriously absent.
   */
  readonly profileIncomplete: boolean;
  /**
   * The borrower's own status, where it is not `active`.
   *
   * Only an active client may take a *new* loan, so the picker lists active
   * clients and this is null for every one of them. An existing draft is a
   * different question: its borrower was chosen when the draft was started
   * and may since have been deactivated, suspended or blacklisted. That
   * borrower is carried into the picker anyway — see `LoanFormDataOptions` —
   * because a `select` with nothing selected submits no value, which made
   * the draft unsavable and unrecoverable. The status is shown beside the
   * name so the officer knows why the application will not go further.
   */
  readonly status: string | null;
}

export interface FrequencyOption {
  readonly key: string;
  readonly label: string;
  /**
   * Days between collections, and which kind of step that is.
   *
   * Carried so the one-page application can generate the real collection
   * schedule for the cadence the staff member chose, rather than assuming a
   * daily one. Read from `repayment_frequencies`, server-side, like the label.
   */
  readonly intervalDays: number | null;
  readonly cadenceKind: string;
  readonly monthAnchor: string | null;
}

const PROFILE_PROMPTS: Readonly<Record<string, string>> = {
  salary:
    'A salary loan. Once the draft is saved you will be asked for the employer, the job, the net salary and the day it is paid.',
  business:
    'A business loan. Once the draft is saved you will be asked for the business, what it turns over and what the money is for.',
  quick: 'A quick loan. No further questions beyond the terms below.',
  individual: 'An individual loan. The standard application.',
};

/**
 * Enter or edit a loan application.
 *
 * ## The product comes first, and everything narrows behind it
 *
 * A loan's terms are the product's terms. Choosing Salary Loan rather than
 * Quick Loan changes the permitted amounts, the available periods, the
 * cadences offered, the rate, how many guarantors the application needs and
 * which further questions it asks — so the product is the first control on
 * the form and the rest of the form is a function of it.
 *
 * None of that narrowing is a security control. `approve_loan` re-checks
 * every bound against the product at the moment of the decision, and refuses
 * a rate the product does not permit however it arrived. What the narrowing
 * buys is a staff member not entering a 90-day Quick Loan and discovering at
 * approval that no such thing exists.
 *
 * ## The preview, and why it recomputes in the browser
 *
 * As the amount, the period and the rate change, the breakdown below updates
 * immediately — computed by `lib/domain/loan.ts` in the browser. That is a
 * deliberate exception to "never trust browser arithmetic", and it is safe
 * for one reason: **nothing computed here is ever submitted.** The form posts
 * an amount, a period, a cadence and at most a proposed rate; the database
 * recomputes from the product at approval. The browser's figures reach no
 * database column.
 *
 * The parity test between the TypeScript engine and the SQL one is what makes
 * those figures trustworthy enough to say out loud to a borrower.
 */
export function LoanForm({
  loan,
  clients,
  frequencies,
  products,
  settings,
}: {
  readonly loan?: LoanDetail;
  readonly clients: readonly ClientOption[];
  readonly frequencies: readonly FrequencyOption[];
  readonly products: readonly ProductOption[];
  readonly settings: LoanFormSettings;
}) {
  const editing = loan !== undefined;

  const [state, formAction, pending] = useActionState<
    LoanActionResult | ActionResult | undefined,
    FormData
  >(editing ? updateLoanDraftAction : createLoanAndRedirect, undefined);

  const initialProductId =
    loan?.productId ??
    products.find((product) => product.isDefault)?.id ??
    products[0]?.id ??
    '';

  const [productId, setProductId] = useState(initialProductId);
  const [principalText, setPrincipalText] = useState(
    editing ? String(loan.principalAmount) : '',
  );
  const [termMonths, setTermMonths] = useState(
    editing ? String(loan.loanTermMonths) : '1',
  );
  /*
    The total the borrower was actually told, where it was agreed as a round
    figure rather than read off the calculation. Blank on almost every
    application, and blank means "use the calculation".
  */
  const [agreedTotalText, setAgreedTotalText] = useState(
    editing && loan.agreedTotalRepayment !== null
      ? String(loan.agreedTotalRepayment)
      : '',
  );
  /*
    Held as a **percentage**, which is the unit the business speaks in.

    It used to be held — and asked for — in basis points, and that is the
    defect this field is being changed for. An Owner editing a draft read
    "Proposed monthly rate" and typed `15`, meaning fifteen per cent. The
    field took it as 15 basis points, the draft saved without complaint
    because nothing checked the proposal at save time, and `approve_loan` then
    refused the application with "A rate of 15 bp is outside what Individual
    Loans permits (1200 to 1800 bp)" — jargon, at the one moment it was too
    late to act on. The application form next door has always asked in per
    cent; this one now agrees with it, and the basis points the column holds
    are posted in a hidden field.
  */
  const [rateText, setRateText] = useState(
    editing && loan.proposedInterestRateBps !== null
      ? bpsToPercent(loan.proposedInterestRateBps)
      : '',
  );

  /**
   * Polytos Phase 4, Decision B's second list, entry 13, and the client's §7:
   * *"Preserve entered information after failed submissions."*
   *
   * The amount and the proposed rate already survived, because the preview
   * needs them in state. Four answers did not: the product, the borrower, the
   * period, the cadence, the intended disbursement date and the notes. React
   * 19 empties a form's controls once its action settles, so a refusal left
   * the borrower unselected and the date blank — and the amount still filled
   * in, which is worse than an empty form, because it looks finished.
   *
   * The notes are the one that costs most. A paragraph the reviewer is meant
   * to read, retyped from memory on every refusal.
   *
   * The product and the period are also driven by `useState` above, because
   * the rest of the form narrows behind them. Both are kept here as well:
   * that state drives *the render*, and this drives *what is posted* — the
   * selects stay uncontrolled and `formRef` restores them after React's
   * reset, which is the only thing that works. See `useFormValues`.
   */
  const { values, set, formRef } = useFormValues(
    {
      loanProductId: initialProductId,
      clientId: loan?.clientId ?? '',
      loanTermMonths: editing ? String(loan.loanTermMonths) : '1',
      repaymentFrequency:
        loan?.repaymentFrequency ??
        products.find((product) => product.id === initialProductId)
          ?.defaultRepaymentFrequency ??
        settings.defaultRepaymentFrequency,
      proposedDisbursementDate: loan?.proposedDisbursementDate ?? '',
      notes: loan?.notes ?? '',
    },
    state,
  );

  const product = useMemo(
    () => products.find((candidate) => candidate.id === productId),
    [products, productId],
  );

  const principal = useMemo(() => parseWholeAmount(principalText), [principalText]);

  /**
   * The periods this product offers.
   *
   * `allowed_term_months` is an explicit list where the product has one — a
   * Quick Loan that runs for 1 or 3 months and nothing between. Where it is
   * null the product offers a range, and the business-wide multi-month
   * threshold still narrows it: a longer period becomes *available* at or
   * above an amount, which is the confirmed rule.
   */
  const availableTerms = useMemo(() => {
    if (product === undefined) return [1];

    if (product.allowedTermMonths !== null && product.allowedTermMonths.length > 0) {
      return [...product.allowedTermMonths].sort((a, b) => a - b);
    }

    const ceiling =
      (principal ?? 0) >= settings.multiMonthMinAmount ? product.maxTermMonths : 1;

    const terms: number[] = [];
    for (
      let months = Math.max(1, product.minTermMonths);
      months <= ceiling;
      months += 1
    ) {
      terms.push(months);
    }

    return terms.length > 0 ? terms : [1];
  }, [product, principal, settings.multiMonthMinAmount]);

  const availableFrequencies = useMemo(() => {
    if (product === undefined) return frequencies;

    const permitted = new Set(product.allowedRepaymentFrequencies);
    const offered = frequencies.filter((frequency) => permitted.has(frequency.key));

    // A product whose cadences are all inactive would otherwise leave the
    // select empty and the form unsubmittable with no explanation.
    return offered.length > 0 ? offered : frequencies;
  }, [product, frequencies]);

  const proposedRateBps = useMemo(() => {
    const cleaned = rateText.trim();
    if (cleaned === '') return product?.defaultInterestRateBps ?? null;
    const bps = percentToBps(cleaned);
    return Number.isNaN(bps) ? null : bps;
  }, [rateText, product]);

  /**
   * The preview.
   *
   * `calculateLoan` throws on invalid input rather than returning a partial
   * result, which is right for a financial engine and means this has to catch:
   * a half-typed amount is not an error, it is somebody still typing.
   */
  const preview = useMemo(() => {
    if (principal === null || proposedRateBps === null) return null;

    const months = Number(termMonths);

    if (!Number.isInteger(months) || months < 1) return null;
    if (!availableTerms.includes(months)) return null;

    try {
      return calculateLoan({
        principal: toUgx(principal),
        monthlyInterestRateBps: proposedRateBps,
        termMonths: months,
      });
    } catch {
      return null;
    }
  }, [principal, termMonths, availableTerms, proposedRateBps]);

  const fieldError = (name: string): string | undefined =>
    state?.fieldErrors?.[name]?.[0];

  const belowMinimum =
    principal !== null && product !== undefined && principal < product.minAmount;
  const aboveMaximum =
    principal !== null && product !== undefined && principal > product.maxAmount;

  const rateOutOfRange =
    product !== undefined &&
    rateText.trim() !== '' &&
    proposedRateBps !== null &&
    (proposedRateBps < product.minInterestRateBps ||
      proposedRateBps > product.maxInterestRateBps);

  const agreedTotal = parseWholeAmount(agreedTotalText);

  const agreedDifference = agreedTotalDifference({
    calculatedTotal: preview === null ? null : preview.totalExpectedRepayment,
    agreedTotal,
    toleranceUgx: settings.agreedTotalToleranceUgx,
  });

  return (
    <div className="min-w-0 space-y-5">
      <form ref={formRef} action={formAction} className="space-y-4" noValidate>
        {state?.message !== undefined ? (
          <Alert tone={state.ok ? 'success' : 'danger'}>{state.message}</Alert>
        ) : null}

        {editing ? <input type="hidden" name="loanId" value={loan.id} /> : null}

        {/* --- 1. The product ------------------------------------------- */}
        <FormSection
          title="Loan product"
          description="Choose what the borrower is applying for. The amounts, periods and rate below are the product's."
        >
          <FullWidth>
            <SelectField
              label="Loan product"
              name="loanProductId"
              required
              defaultValue={initialProductId}
              options={products.map((candidate) => ({
                value: candidate.id,
                label: `${candidate.name} (${candidate.code})`,
              }))}
              error={fieldError('loanProductId')}
              onValueChange={(value) => {
                set('loanProductId', value);
                setProductId(value);
              }}
            />
          </FullWidth>

          {product !== undefined ? (
            <FullWidth>
              <div className="border-border bg-surface-sunken min-w-0 space-y-2 rounded-lg border p-3">
                {product.description !== null ? (
                  <p className="text-text text-sm">{product.description}</p>
                ) : null}
                <p className="text-text-muted text-sm">
                  {PROFILE_PROMPTS[product.applicationProfile] ??
                    'The standard application.'}
                </p>
                <dl className="grid min-w-0 gap-2 text-sm sm:grid-cols-2">
                  <ProductFact label="Amount">
                    <Money amount={toUgx(product.minAmount)} /> –{' '}
                    <Money amount={toUgx(product.maxAmount)} />
                  </ProductFact>
                  <ProductFact label="Standard rate">
                    {formatBps(toBps(product.defaultInterestRateBps))} per month
                  </ProductFact>
                  <ProductFact label="Guarantors">
                    {/* The effective requirement, not the product's own
                        figure: the business sets a floor that every product
                        sits above, and approval applies the stricter of the
                        two. See `effectiveMinGuarantors`. */}
                    {describeGuarantorRequirement(
                      effectiveMinGuarantors(
                        product.minGuarantors,
                        settings.minGuarantorsRequired,
                      ),
                    )}
                  </ProductFact>
                  <ProductFact label="Security">
                    {product.collateralRequired ? 'Collateral required' : 'Not required'}
                  </ProductFact>
                </dl>
              </div>
            </FullWidth>
          ) : null}
        </FormSection>

        {/* --- 2. The borrower ------------------------------------------ */}
        <FormSection
          title="Borrower"
          description="Only an active client with no outstanding loan can take a new one."
        >
          <FullWidth>
            <SelectField
              label="Client"
              name="clientId"
              required
              defaultValue={loan?.clientId}
              options={[
                { value: '', label: 'Select a client…' },
                ...clients.map((client) => ({
                  value: client.id,
                  // Flagged rather than hidden: a staff member looking for
                  // somebody needs to know why they cannot be chosen.
                  label: clientPickerLabel(client),
                })),
              ]}
              error={fieldError('clientId')}
              onValueChange={(value) => {
                set('clientId', value);
              }}
            />
          </FullWidth>
        </FormSection>

        {/* --- 3. Amount and period ------------------------------------- */}
        <FormSection title="Amount and period">
          <Field
            label="Loan amount"
            name="principalAmount"
            inputMode="numeric"
            required
            value={principalText}
            onChange={(event) => {
              setPrincipalText(event.target.value);
            }}
            hint={
              product === undefined
                ? 'Whole shillings.'
                : `Whole shillings. ${formatUgx(toUgx(product.minAmount))} to ${formatUgx(toUgx(product.maxAmount))}.`
            }
            error={fieldError('principalAmount')}
          />

          <SelectField
            label="Loan period"
            name="loanTermMonths"
            required
            defaultValue={termMonths}
            options={availableTerms.map((months) => ({
              value: String(months),
              label: months === 1 ? '1 month' : `${String(months)} months`,
            }))}
            hint={
              product?.allowedTermMonths !== null &&
              product?.allowedTermMonths !== undefined
                ? 'The periods this product offers.'
                : principal !== null && principal < settings.multiMonthMinAmount
                  ? `A longer period becomes available at ${formatUgx(toUgx(settings.multiMonthMinAmount))}.`
                  : 'Interest reduces each month as the balance falls.'
            }
            error={fieldError('loanTermMonths')}
            onValueChange={(value) => {
              set('loanTermMonths', value);
              setTermMonths(value);
            }}
          />

          <SelectField
            label="Repayment frequency"
            name="repaymentFrequency"
            required
            defaultValue={
              loan?.repaymentFrequency ??
              product?.defaultRepaymentFrequency ??
              settings.defaultRepaymentFrequency
            }
            options={availableFrequencies.map((frequency) => ({
              value: frequency.key,
              label: frequency.label,
            }))}
            hint="How often the borrower pays. The collection dates are generated at disbursement."
            error={fieldError('repaymentFrequency')}
            onValueChange={(value) => {
              set('repaymentFrequency', value);
            }}
          />

          <Field
            label="Intended disbursement date"
            name="proposedDisbursementDate"
            type="date"
            required
            hint="When the business expects to hand over the money."
            error={fieldError('proposedDisbursementDate')}
            value={values.proposedDisbursementDate}
            onChange={(event) => {
              set('proposedDisbursementDate', event.target.value);
            }}
          />

          {/*
            Optional, and deliberately placed after the figures it argues
            with. Entering it does not change the interest rate: the rate
            rules are applied to the rate, and `approve_loan` refuses an
            agreed total that would price the loan above what the product
            permits. See the migration `20261213000300`.
          */}
          <Field
            label="Total agreed with the borrower"
            name="agreedTotalRepayment"
            inputMode="numeric"
            value={agreedTotalText}
            onChange={(event) => {
              setAgreedTotalText(event.target.value);
            }}
            hint="Optional. Only where a round figure was written on the agreement. Leave blank to use the calculation below."
            error={fieldError('agreedTotalRepayment')}
          />

          {/*
            Only where the product permits it. A disabled control would say
            "you may not do this"; its absence says "this product has one
            rate", which is the truth.
          */}
          {product?.interestOverrideAllowed === true ? (
            <>
              <Field
                label="Proposed monthly rate (%)"
                name="proposedInterestRatePercent"
                inputMode="decimal"
                value={rateText}
                onChange={(event) => {
                  setRateText(event.target.value);
                }}
                hint={`Per month. Leave blank for the standard ${bpsToPercent(product.defaultInterestRateBps)}%. Permitted: ${bpsToPercent(product.minInterestRateBps)}% to ${bpsToPercent(product.maxInterestRateBps)}%.`}
                error={
                  rateOutOfRange
                    ? 'Outside the rate this product permits.'
                    : fieldError('proposedInterestRateBps')
                }
              />
              {/*
                What is actually posted: the basis points the column holds.
                The percentage box above is the staff member's unit, this is
                the database's, and both the action and `approve_loan`
                re-check whatever arrives here against the product.
              */}
              <input
                type="hidden"
                name="proposedInterestRateBps"
                value={
                  rateText.trim() === '' || proposedRateBps === null
                    ? ''
                    : String(proposedRateBps)
                }
              />
            </>
          ) : (
            <input type="hidden" name="proposedInterestRateBps" value="" />
          )}
        </FormSection>

        {belowMinimum && product !== undefined ? (
          <Alert tone="warning">
            <Money amount={toUgx(principal)} /> is below {product.name}&rsquo;s minimum of{' '}
            <Money amount={toUgx(product.minAmount)} />.
          </Alert>
        ) : null}

        {aboveMaximum && product !== undefined ? (
          <Alert tone="warning">
            <Money amount={toUgx(principal)} /> is above {product.name}&rsquo;s maximum of{' '}
            <Money amount={toUgx(product.maxAmount)} />.
          </Alert>
        ) : null}

        {rateOutOfRange && product !== undefined ? (
          <Alert tone="warning">
            {product.name} permits {formatBps(toBps(product.minInterestRateBps))} to{' '}
            {formatBps(toBps(product.maxInterestRateBps))} a month. Approval will refuse a
            rate outside that.
          </Alert>
        ) : null}

        {agreedDifference !== null && agreedDifference.difference !== 0 ? (
          <Alert tone={agreedDifference.withinTolerance ? 'info' : 'warning'}>
            The agreed total is{' '}
            <Money amount={toUgx(Math.abs(agreedDifference.difference))} />{' '}
            {agreedDifference.difference > 0 ? 'more' : 'less'} than the calculation.{' '}
            {agreedDifference.withinTolerance
              ? `That is inside the ${formatUgx(toUgx(settings.agreedTotalToleranceUgx))} the business accepts, and approval will apply it to the final month.`
              : `That is beyond the ${formatUgx(toUgx(settings.agreedTotalToleranceUgx))} the business accepts, so the Owner must approve the difference and say why before this loan can be approved.`}
          </Alert>
        ) : null}

        {/* --- 4. Notes -------------------------------------------------- */}
        <FormSection title="Notes">
          <FullWidth>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="loan-notes">Notes</Label>
              <textarea
                id="loan-notes"
                name="notes"
                rows={3}
                maxLength={2000}
                value={values.notes}
                onChange={(event) => {
                  set('notes', event.target.value);
                }}
                className="border-border bg-surface text-text focus-visible:outline-accent w-full rounded-lg border p-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2"
              />
              <p className="text-text-muted text-sm">
                Optional. Anything the reviewer should know.
              </p>
            </div>
          </FullWidth>
        </FormSection>

        <div className="flex flex-col gap-3 sm:flex-row-reverse">
          <Button type="submit" disabled={pending} className="sm:w-auto">
            {pending
              ? editing
                ? 'Saving…'
                : 'Starting…'
              : editing
                ? 'Save draft'
                : 'Start application'}
          </Button>
        </div>

        {!editing ? (
          <p className="text-text-muted text-sm">
            Saving the draft issues a loan number. The guarantors, the documents and any
            further questions this product asks are entered on the application page that
            follows.
          </p>
        ) : null}
      </form>

      <section aria-labelledby="preview-heading" className="min-w-0 space-y-3">
        <h2 id="preview-heading" className="text-text text-lg font-semibold">
          Calculation
        </h2>
        <p className="text-text-muted text-sm">
          Reducing balance at{' '}
          {formatBps(toBps(proposedRateBps ?? settings.defaultMonthlyInterestRateBps))}{' '}
          per month on the opening balance.
        </p>

        <LoanBreakdownTable
          periods={preview?.periods ?? []}
          principal={preview?.principal ?? 0}
          totalInterest={preview?.totalInterest ?? 0}
          totalExpected={preview?.totalExpectedRepayment ?? 0}
          provisional
        />
      </section>
    </div>
  );
}

function ProductFact({
  label,
  children,
}: {
  readonly label: string;
  readonly children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-text-muted">{label}</dt>
      <dd className="text-text">{children}</dd>
    </div>
  );
}

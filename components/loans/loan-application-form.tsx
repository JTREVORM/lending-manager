'use client';

/**
 * The whole loan application, on one page.
 *
 * ## What this replaced, and why
 *
 * Taking a loan used to be five screens: start a draft, answer what the
 * product asks, add the guarantors, record the security, file the document,
 * then submit. Each step was a page load and a saved draft, and the client's
 * demonstration found the obvious consequence — applications abandoned
 * half-assembled, and a counter that could not tell a borrower what their
 * loan would cost until the end of it.
 *
 * So the whole application is here, the figures update as the answers are
 * typed, and submission is one act. `lib/loans/application-submission.ts`
 * says what that act does: it composes the same Server Actions the five
 * screens called, each keeping its own capability check and its own audit
 * trail. Those screens still exist and still work — an application can still
 * be finished a piece at a time, which is what happens when something is
 * refused half-way.
 *
 * ## The figures, and what they are not
 *
 * The calculation panel is computed in the browser by `lib/domain/loan.ts`
 * and `lib/domain/repayment-schedule.ts`. That is the exception the existing
 * form already makes to "never trust browser arithmetic", and it is safe for
 * the same reason: **nothing computed here is submitted.** The form posts an
 * amount, a period, a cadence, a date and at most a proposed rate.
 * `public.approve_loan` computes the contractual breakdown.
 *
 * One figure is shown for the daily collection, and it is the one a collector
 * asks for at the door: the repayment, rounded up to the next UGX 500, because
 * the business collects in notes and nobody carries change for UGX 6,017.
 * There is no second "guidance" figure beside it any more, and no range —
 * `generateRepaymentSchedule` and `generate_loan_schedule` both build the plan
 * from this figure, and the plan stops once the agreed total is gathered, so
 * the rounding shortens the loan by a day or two rather than overcharging it.
 */
import Link from 'next/link';
import { useActionState, useEffect, useMemo, useState } from 'react';

import { FormSection, FullWidth } from '@/components/clients/form-section';
import { SelectField } from '@/components/clients/select-field';
import { LoanBreakdownTable } from '@/components/loans/loan-breakdown-table';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { useDynamicFormValues, type DynamicAnswers } from '@/components/ui/form-values';
import { Label } from '@/components/ui/label';
import { Money } from '@/components/ui/money';
import { ROUTES } from '@/config/app';
import type {
  GuarantorConsentTerms,
  RegisteredGuarantorCandidate,
} from '@/lib/data/loan-application';
import { describeGuarantorIneligibility } from '@/lib/domain/guarantor';
import { agreedTotalDifference } from '@/lib/domain/loan';
import { loadRegisteredGuarantorOptions } from '@/lib/loans/guarantor-options';
import {
  COLLATERAL_ITEM_TYPES,
  COLLATERAL_ITEM_TYPE_LABELS,
} from '@/lib/domain/security';
import { formatUgx, toUgx } from '@/lib/domain/money';
import { formatBps, toBps } from '@/lib/domain/rate';
import {
  applicationPreview,
  bpsToPercent,
  percentToBps,
  shouldApproveOnSubmission,
  COLLECTION_ROUNDING_UGX,
  type ApplicationPreview,
} from '@/lib/loans/application-policy';
import { submitLoanApplicationAction } from '@/lib/loans/application-submission';
import { can, type RoleKey } from '@/lib/permissions';
import {
  clientPickerLabel,
  describeGuarantorRequirement,
  effectiveMinGuarantors,
  parseWholeAmount,
  type ClientOption,
  type FrequencyOption,
  type LoanFormSettings,
  type ProductOption,
} from './loan-form';

export function LoanApplicationForm({
  clients,
  products,
  frequencies,
  settings,
  roles,
  consentTerms,
}: {
  readonly clients: readonly ClientOption[];
  readonly products: readonly ProductOption[];
  readonly frequencies: readonly FrequencyOption[];
  readonly settings: LoanFormSettings;
  readonly roles: readonly RoleKey[];
  readonly consentTerms: GuarantorConsentTerms | null;
}) {
  const [state, action, pending] = useActionState(submitLoanApplicationAction, undefined);

  const { formRef, ...answers } = useDynamicFormValues(state);

  /*
    Where the staff member lands.

    A draft goes to its application page, which is where the rest of it is
    finished and where the staged workflow has always continued. A submitted
    application goes to the loan itself, which is where its decision is shown
    — awaiting approval, or awaiting disbursement where the approval checks
    passed. A full navigation rather than a router push, so the page is read
    fresh: the loan it opens was written by this submission.
  */
  const destination =
    state?.ok === true && state.loanId !== undefined
      ? state.status === 'draft'
        ? `${ROUTES.loans}/${state.loanId}/application`
        : `${ROUTES.loans}/${state.loanId}`
      : null;

  useEffect(() => {
    if (destination !== null) window.location.assign(destination);
  }, [destination]);

  const initial = products.find((item) => item.isDefault) ?? products[0];

  const [productId, setProductId] = useState(initial?.id ?? '');
  const [borrowerId, setBorrowerId] = useState('');
  const [principalText, setPrincipalText] = useState('');
  // The round figure written on the agreement, where there is one. Blank on
  // almost every application; blank means "use the calculation".
  const [agreedTotalText, setAgreedTotalText] = useState('');
  const [termText, setTermText] = useState('1');
  const [rateText, setRateText] = useState('');
  const [date, setDate] = useState('');
  const [frequencyKey, setFrequencyKey] = useState(
    initial?.defaultRepaymentFrequency ?? settings.defaultRepaymentFrequency,
  );
  const [guarantorBlocks, setGuarantorBlocks] = useState<readonly number[]>([0]);
  const [securityBlocks, setSecurityBlocks] = useState<readonly number[]>([]);

  /*
    The borrower's own guarantors, read when the borrower is chosen.

    This is the choice the screen never offered. A guarantor in this business
    is a person on the borrower's profile — `client_guarantors` — and the
    picker here only ever listed other *clients* or captured somebody new. So
    the guarantor a staff member was looking at on the profile was the one
    person they could not put on the loan, and LN260001 reached approval with
    none while its borrower's profile showed one.

    Keyed by the borrower, so an answer that arrives after the borrower has
    been changed again is discarded rather than shown against the wrong
    person.
  */
  const [register, setRegister] = useState<{
    readonly clientId: string;
    readonly candidates: readonly RegisteredGuarantorCandidate[];
    readonly unavailable: boolean;
  } | null>(null);

  useEffect(() => {
    if (borrowerId === '') return;

    let current = true;

    void loadRegisteredGuarantorOptions(borrowerId).then((options) => {
      if (current && options.clientId === borrowerId) setRegister(options);
    });

    return () => {
      current = false;
    };
  }, [borrowerId]);

  /*
    The register, only where it belongs to the borrower on the screen now.

    Derived rather than cleared in the effect: a `setState` in an effect body
    is a cascading render, and there is nothing to clear — an answer held for a
    borrower who is no longer chosen simply does not match, which is the same
    test that discards a late answer.
  */
  const borrowerRegister = register?.clientId === borrowerId ? register : null;
  const registered = borrowerRegister?.candidates ?? [];

  const product = products.find((item) => item.id === productId);

  const principal = useMemo(() => parseWholeAmount(principalText), [principalText]);

  /**
   * How many guarantors this application needs before it can be submitted.
   *
   * The stricter of the business's floor and the product's own figure, which
   * is the rule `validate_loan_for_approval` applies. Shown rather than the
   * product's figure alone, because the two can differ and the one that binds
   * is the larger — see `effectiveMinGuarantors`.
   */
  //
  // `Number(...)` rather than the property itself: the React Compiler cannot
  // see inside an imported function, so handing it a value read straight off
  // `product` makes it assume `product` may be mutated — and it then declines
  // to compile the two `useMemo`s below that depend on it. A fresh primitive
  // carries no such claim. The arithmetic is unchanged; the column is an
  // integer.
  const requiredGuarantors = effectiveMinGuarantors(
    product === undefined ? undefined : Number(product.minGuarantors),
    settings.minGuarantorsRequired,
  );

  /** The periods this product offers, narrowed by the multi-month threshold. */
  const permittedTerms = useMemo(() => {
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

  const term = permittedTerms.includes(Number(termText))
    ? termText
    : String(permittedTerms[0] ?? 1);

  const availableFrequencies = useMemo(() => {
    if (product === undefined) return frequencies;

    const permitted = new Set(product.allowedRepaymentFrequencies);
    const offered = frequencies.filter((item) => permitted.has(item.key));

    return offered.length > 0 ? offered : frequencies;
  }, [product, frequencies]);

  const frequency =
    availableFrequencies.find((item) => item.key === frequencyKey) ??
    availableFrequencies.find(
      (item) => item.key === product?.defaultRepaymentFrequency,
    ) ??
    availableFrequencies[0];

  /**
   * The rate, in basis points.
   *
   * Typed as a monthly percentage, which is how the business quotes it, and
   * carried in a hidden field in the basis points the column holds. An empty
   * box means the product's standard rate, which is what approval would use.
   */
  const rateBps =
    rateText.trim() === ''
      ? (product?.defaultInterestRateBps ?? settings.defaultMonthlyInterestRateBps)
      : percentToBps(rateText);

  const preview: ApplicationPreview | null = useMemo(
    () =>
      applicationPreview({
        principalText,
        termMonths: term,
        monthlyInterestRateBps: rateBps,
        date,
        intervalDays: frequency?.intervalDays ?? null,
        cadenceKind: frequency?.cadenceKind ?? 'fixed_days',
        monthAnchor: frequency?.monthAnchor ?? null,
      }),
    [principalText, term, rateBps, date, frequency],
  );

  const fieldError = (name: string): string | undefined =>
    state?.fieldErrors?.[name]?.[0];

  const amountInvalid = principalText.trim() !== '' && principal === null;
  const belowMinimum =
    principal !== null &&
    product !== undefined &&
    principal < Math.max(product.minAmount, settings.minLoanAmount);
  const aboveMaximum =
    principal !== null &&
    product !== undefined &&
    principal >
      Math.min(product.maxAmount, settings.maxLoanAmount ?? Number.MAX_SAFE_INTEGER);
  const rateInvalid =
    product !== undefined &&
    (!Number.isInteger(rateBps) ||
      rateBps < product.minInterestRateBps ||
      rateBps > product.maxInterestRateBps);

  /*
    The agreed total against the calculation.

    `Number(...)` on the tolerance for the same reason the guarantor minimum
    is wrapped below: a bare property read of `settings` inside an argument to
    an imported function makes the React Compiler give up memoizing the
    `useMemo` above it. A fresh primitive carries no aliasing claim.
  */
  const agreedDifference = agreedTotalDifference({
    calculatedTotal: preview === null ? null : preview.totalExpectedRepayment,
    agreedTotal: parseWholeAmount(agreedTotalText),
    toleranceUgx: Number(settings.agreedTotalToleranceUgx),
  });

  const approvesOnSubmission = shouldApproveOnSubmission(roles);
  const saved = state?.loanId !== undefined && state.ok !== false;

  const blocked =
    pending ||
    saved ||
    products.length === 0 ||
    clients.length === 0 ||
    amountInvalid ||
    belowMinimum ||
    aboveMaximum ||
    rateInvalid;

  return (
    <form ref={formRef} action={action} className="min-w-0 space-y-5" noValidate>
      {state?.message !== undefined ? (
        <Alert tone={state.ok ? 'success' : 'danger'}>{state.message}</Alert>
      ) : null}

      {state?.loanId !== undefined ? (
        <Link
          href={`${ROUTES.loans}/${state.loanId}/application`}
          className="text-accent inline-block font-semibold underline"
        >
          Open the saved application
        </Link>
      ) : null}

      {/*
        Disabled once a loan number exists, whatever happened next. A second
        press of Submit after a partial failure would take out a second loan
        for the same borrower, which is the one mistake this form must not
        make easy.
      */}
      <fieldset
        disabled={pending || state?.loanId !== undefined}
        className="min-w-0 space-y-5 disabled:opacity-75"
      >
        {/* --- 1. Borrower and terms ----------------------------------- */}
        <FormSection
          title="Borrower and loan"
          description="Choose the borrower and the product. The product decides the amounts, the periods, the rate and what else this application asks for."
        >
          <SelectField
            label="Client"
            name="clientId"
            required
            defaultValue=""
            error={fieldError('clientId')}
            onValueChange={(value) => {
              setBorrowerId(value);
              answers.set('clientId', value);
            }}
            options={[
              { value: '', label: 'Select a client…' },
              ...clients.map((item) => ({
                value: item.id,
                label: clientPickerLabel(item),
              })),
            ]}
          />

          <SelectField
            label="Loan product"
            name="loanProductId"
            required
            defaultValue={productId}
            error={fieldError('loanProductId')}
            onValueChange={(value) => {
              setProductId(value);
              setRateText('');
              answers.set('loanProductId', value);
            }}
            options={products.map((item) => ({
              value: item.id,
              label: `${item.name} (${item.code})`,
            }))}
          />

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
                : `Whole shillings. ${formatUgx(toUgx(Math.max(product.minAmount, settings.minLoanAmount)))} to ${formatUgx(toUgx(Math.min(product.maxAmount, settings.maxLoanAmount ?? Number.MAX_SAFE_INTEGER)))}.`
            }
            error={
              fieldError('principalAmount') ??
              (amountInvalid
                ? 'Enter a positive whole number of shillings.'
                : belowMinimum
                  ? 'Below the permitted minimum for this product.'
                  : aboveMaximum
                    ? 'Above the permitted maximum for this product.'
                    : undefined)
            }
          />

          <SelectField
            key={`term-${productId}-${permittedTerms.join(',')}`}
            label="Loan period"
            name="loanTermMonths"
            required
            defaultValue={term}
            error={fieldError('loanTermMonths')}
            hint={
              principal !== null && principal < settings.multiMonthMinAmount
                ? `A longer period becomes available at ${formatUgx(toUgx(settings.multiMonthMinAmount))}.`
                : 'Interest reduces each month as the balance falls.'
            }
            onValueChange={(value) => {
              setTermText(value);
              answers.set('loanTermMonths', value);
            }}
            options={permittedTerms.map((months) => ({
              value: String(months),
              label: months === 1 ? '1 month' : `${String(months)} months`,
            }))}
          />

          <SelectField
            key={`frequency-${productId}`}
            label="Repayment frequency"
            name="repaymentFrequency"
            required
            defaultValue={frequency?.key ?? ''}
            error={fieldError('repaymentFrequency')}
            hint="How often the borrower pays. The collection dates are generated at disbursement."
            onValueChange={(value) => {
              setFrequencyKey(value);
              answers.set('repaymentFrequency', value);
            }}
            options={availableFrequencies.map((item) => ({
              value: item.key,
              label: item.label,
            }))}
          />

          <Field
            label="Total agreed with the borrower"
            name="agreedTotalRepayment"
            inputMode="numeric"
            value={agreedTotalText}
            onChange={(event) => {
              setAgreedTotalText(event.target.value);
            }}
            hint="Optional. Only where a round figure was written on the agreement. Leave blank to use the calculation."
            error={fieldError('agreedTotalRepayment')}
          />

          {agreedDifference !== null && agreedDifference.difference !== 0 ? (
            <FullWidth>
              <Alert tone={agreedDifference.withinTolerance ? 'info' : 'warning'}>
                The agreed total is{' '}
                <Money amount={toUgx(Math.abs(agreedDifference.difference))} />{' '}
                {agreedDifference.difference > 0 ? 'more' : 'less'} than the calculation.{' '}
                {agreedDifference.withinTolerance
                  ? `That is inside the ${formatUgx(toUgx(Number(settings.agreedTotalToleranceUgx)))} the business accepts, and approval will apply it to the final month.`
                  : `That is beyond the ${formatUgx(toUgx(Number(settings.agreedTotalToleranceUgx)))} the business accepts, so the Owner must approve the difference and say why before this loan can be approved.`}
              </Alert>
            </FullWidth>
          ) : null}

          <Field
            label="Intended disbursement date"
            name="proposedDisbursementDate"
            type="date"
            required
            hint="When the business expects to hand over the money."
            error={fieldError('proposedDisbursementDate')}
            value={date}
            onChange={(event) => {
              setDate(event.target.value);
            }}
          />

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
                  rateInvalid
                    ? 'Outside the rate this product permits.'
                    : fieldError('proposedInterestRateBps')
                }
              />
              {/*
                What is actually posted: the basis points the column holds.
                The percentage box above is the staff member's unit; this is
                the database's, and approval re-checks it against the product
                whatever arrives here.
              */}
              <input
                type="hidden"
                name="proposedInterestRateBps"
                value={
                  rateText.trim() === '' || Number.isNaN(rateBps) ? '' : String(rateBps)
                }
              />
            </>
          ) : (
            <input type="hidden" name="proposedInterestRateBps" value="" />
          )}

          <FullWidth>
            <LiveCalculation
              preview={preview}
              frequencyLabel={frequency?.label ?? 'each collection'}
              rateBps={rateBps}
            />
          </FullWidth>
        </FormSection>

        {/* --- 2. What the product asks -------------------------------- */}
        {product?.applicationProfile === 'salary' ? (
          <FormSection
            title="Employment"
            description="This product is lent against a salary, so approval checks these."
          >
            <Answer
              answers={answers}
              label="Employer name"
              name="employerName"
              required
            />
            <Answer answers={answers} label="Job title" name="jobTitle" required />
            <Answer
              answers={answers}
              label="Net monthly salary"
              name="netMonthlySalary"
              inputMode="numeric"
              required
            />
            <Answer
              answers={answers}
              label="Salary payment day"
              name="salaryPayDay"
              type="number"
              min={1}
              max={31}
              required
              hint="The day of the month it is paid."
            />
            <Answer answers={answers} label="Employer contact" name="employerContact" />
            <Answer answers={answers} label="Staff number" name="staffNumber" />
          </FormSection>
        ) : null}

        {product?.applicationProfile === 'business' ? (
          <FormSection
            title="Business"
            description="This product is lent against a trading business, so approval checks these."
          >
            <Answer
              answers={answers}
              label="Business name"
              name="businessName"
              required
            />
            <Answer
              answers={answers}
              label="Business type"
              name="businessType"
              required
            />
            <Answer
              answers={answers}
              label="Business location"
              name="businessLocation"
              required
            />
            <Answer
              answers={answers}
              label="Monthly turnover"
              name="monthlyTurnover"
              inputMode="numeric"
              required
            />
            <Answer
              answers={answers}
              label="Monthly expenses"
              name="monthlyExpenses"
              inputMode="numeric"
            />
            <Answer
              answers={answers}
              label="What the loan is for"
              name="loanPurpose"
              required
              minLength={5}
            />
          </FormSection>
        ) : null}

        {/* --- 3. Guarantors ------------------------------------------- */}
        <FormSection
          title="Guarantors"
          description={
            /* The effective requirement, which is the stricter of the
               business's floor and the product's own figure — the rule
               `validate_loan_for_approval` applies. This description used to
               read the product alone and so told staff "This product requires
               none" on an application the business required one for. They
               submitted it, and guarantors cannot be added after that. */
            product === undefined
              ? 'Eligibility and the signed undertaking are checked under the existing rules.'
              : requiredGuarantors === 0
                ? 'None required. Any you add are checked under the existing rules.'
                : `${describeGuarantorRequirement(requiredGuarantors)} — and they must be on the application before it is submitted, because guarantors cannot be added afterwards.`
          }
        >
          <FullWidth>
            {can(roles, 'guarantors:link') ? (
              <div className="min-w-0 space-y-4">
                {borrowerId === '' ? (
                  <Alert tone="info">
                    Choose the borrower first. Their registered guarantors are then
                    offered here, so somebody already on their profile can be put on this
                    loan without being re-registered.
                  </Alert>
                ) : borrowerRegister === null ? null : borrowerRegister.unavailable ? (
                  <Alert tone="warning">
                    This borrower&rsquo;s registered guarantors could not be read, so only
                    an existing client or a newly captured person can be chosen here.
                    Check the guarantors on the client&rsquo;s profile before submitting.
                  </Alert>
                ) : registered.length === 0 ? (
                  <Alert tone="info">
                    This borrower has no guarantor registered on their profile. Capture
                    the person they have brought below — they are added to the
                    borrower&rsquo;s register at the same time.
                  </Alert>
                ) : (
                  <Alert tone="success">
                    {registered.length === 1
                      ? 'One guarantor is registered against this borrower and is offered below.'
                      : `${String(registered.length)} guarantors are registered against this borrower and are offered below.`}
                  </Alert>
                )}

                {guarantorBlocks.map((index) => (
                  <GuarantorBlock
                    key={index}
                    index={index}
                    answers={answers}
                    clients={clients.filter((item) => item.id !== borrowerId)}
                    registered={registered}
                    allowExternal={can(roles, 'guarantors:create')}
                    terms={consentTerms}
                    remove={() => {
                      setGuarantorBlocks((items) =>
                        items.filter((item) => item !== index),
                      );
                    }}
                  />
                ))}

                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setGuarantorBlocks((items) => [...items, Math.max(-1, ...items) + 1]);
                  }}
                >
                  Add a guarantor
                </Button>
              </div>
            ) : (
              <p className="text-text-muted text-sm">
                Your role cannot add guarantors. A member of staff who can must complete
                this requirement before the loan is approved.
              </p>
            )}
          </FullWidth>
        </FormSection>

        {/* --- 4. Security --------------------------------------------- */}
        <FormSection
          title="Security"
          description={
            product?.collateralRequired === true
              ? 'This product requires security. Record each pledged item.'
              : 'Record pledged items where there are any. The existing collateral rules apply.'
          }
        >
          <FullWidth>
            {can(roles, 'collateral:manage') ? (
              <div className="min-w-0 space-y-4">
                {securityBlocks.map((index) => (
                  <SecurityBlock
                    key={index}
                    index={index}
                    answers={answers}
                    remove={() => {
                      setSecurityBlocks((items) =>
                        items.filter((item) => item !== index),
                      );
                    }}
                  />
                ))}

                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setSecurityBlocks((items) => [...items, Math.max(-1, ...items) + 1]);
                  }}
                >
                  Add a pledged item
                </Button>
              </div>
            ) : (
              <p className="text-text-muted text-sm">
                Your role cannot record security. A member of staff who can must complete
                this requirement before the loan is approved.
              </p>
            )}
          </FullWidth>
        </FormSection>

        {/* --- 5. Notes and the document ------------------------------- */}
        <FormSection title="Supporting information">
          <FullWidth>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="application-notes">Notes</Label>
              <textarea
                id="application-notes"
                name="notes"
                rows={3}
                maxLength={2000}
                value={answers.text('notes')}
                onChange={(event) => {
                  answers.set('notes', event.target.value);
                }}
                className="border-border bg-surface text-text focus-visible:outline-accent w-full rounded-lg border p-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2"
              />
              <p className="text-text-muted text-sm">
                Optional. Anything the reviewer should know.
              </p>
            </div>
          </FullWidth>

          {can(roles, 'loans:documents') ? (
            <Field
              label="Supporting document"
              name="file"
              type="file"
              required={product?.requiresSupportingDocuments === true}
              hint={
                product?.requiresSupportingDocuments === true
                  ? 'Required by this product — the National ID is the usual one. The existing file-size and type rules apply.'
                  : 'Optional. The National ID is the usual one.'
              }
            />
          ) : null}
        </FormSection>

        {preview !== null ? (
          <details className="border-border bg-surface min-w-0 rounded-lg border p-4">
            <summary className="text-text cursor-pointer text-sm font-semibold">
              Month-by-month breakdown
            </summary>
            <div className="mt-4">
              <LoanBreakdownTable
                periods={preview.periods}
                principal={preview.principal}
                totalInterest={preview.totalInterest}
                totalExpected={preview.totalExpectedRepayment}
                provisional
              />
            </div>
          </details>
        ) : null}

        <p className="text-text-muted text-sm">
          {approvesOnSubmission
            ? 'When you submit, the existing approval checks run. If they pass, the loan awaits disbursement.'
            : 'When you submit, the loan awaits approval.'}{' '}
          No money is released by this form.
        </p>

        <div className="flex flex-col gap-3 sm:flex-row-reverse sm:justify-end">
          <Button type="submit" name="intent" value="submit" disabled={blocked}>
            {pending ? 'Working…' : 'Submit application'}
          </Button>

          {/*
            The other half of the screen's job. An application waiting on a
            guarantor's signature or a copy of an ID is saved with everything
            answered so far and finished on its application page, which is
            what the staged workflow has always done.
          */}
          <Button
            type="submit"
            name="intent"
            value="draft"
            variant="outline"
            disabled={blocked}
          >
            Start application
          </Button>
        </div>

        <p className="text-text-muted text-sm">
          Start application saves what is answered and gives the loan its number; nothing
          is submitted until it is complete.
        </p>
      </fieldset>
    </form>
  );
}

/**
 * The live figures.
 *
 * One collection figure, not two and not a range. The daily repayment *is* the
 * rounded figure now — `generateRepaymentSchedule` builds the plan from it and
 * `generate_loan_schedule` writes it — so printing a contractual instalment
 * beside a rounded "guidance" one would be showing a figure the schedule no
 * longer contains.
 */
function LiveCalculation({
  preview,
  frequencyLabel,
  rateBps,
}: {
  readonly preview: ApplicationPreview | null;
  readonly frequencyLabel: string;
  readonly rateBps: number;
}) {
  const collections = preview?.collections ?? null;

  return (
    <section
      aria-label="Live loan calculation"
      className="bg-surface-sunken border-border min-w-0 rounded-lg border p-4"
    >
      <p className="text-text mb-3 text-sm font-semibold">
        Calculation <span className="text-text-muted font-normal">· estimate</span>
      </p>

      <dl className="grid min-w-0 grid-cols-2 gap-4 text-sm">
        <Figure label="Principal" amount={preview?.principal} />
        <Figure label="Total interest" amount={preview?.totalInterest} />
        <Figure label="Total repayable" amount={preview?.totalExpectedRepayment} />
        <Figure
          label={`Repayment (${frequencyLabel.toLowerCase()})`}
          amount={collections?.amount}
        />
      </dl>

      <p className="text-text-muted mt-3 text-xs">
        {collections === null
          ? 'Enter the amount and the intended date to see the repayment.'
          : `${String(collections.count)} collections from the intended date, at ${formatBps(toBps(rateBps))} a month, each rounded up to the next ${formatUgx(toUgx(COLLECTION_ROUNDING_UGX))} so it can be collected in notes. The last collection carries ${formatUgx(toUgx(collections.finalAmount))}, which is what is left of the total repayable — the borrower pays no more than that.`}{' '}
        Approval and disbursement confirm the final figures and the collection dates.
      </p>
    </section>
  );
}

function Figure({ label, amount }: { readonly label: string; readonly amount?: number }) {
  return (
    <div className="min-w-0">
      <dt className="text-text-muted">{label}</dt>
      <dd className="text-text mt-1 font-semibold break-words tabular-nums">
        {amount === undefined ? '—' : <Money amount={toUgx(amount)} />}
      </dd>
    </div>
  );
}

/** A text field whose answer survives a refusal. */
function Answer({
  answers,
  label,
  name,
  hint,
  ...input
}: {
  readonly answers: DynamicAnswers;
  readonly label: string;
  readonly name: string;
  readonly hint?: string;
  readonly required?: boolean;
  readonly type?: string;
  readonly inputMode?: 'numeric' | 'decimal' | 'tel';
  readonly min?: number;
  readonly max?: number;
  readonly minLength?: number;
}) {
  return (
    <Field
      label={label}
      name={name}
      value={answers.text(name)}
      onChange={(event) => {
        answers.set(name, event.target.value);
      }}
      {...(hint === undefined ? {} : { hint })}
      {...input}
    />
  );
}

/**
 * One guarantor, by one of three routes.
 *
 * ## Why there are three and not two
 *
 * There were two: another existing *client*, or somebody captured new. The
 * person a staff member is usually looking at — the guarantor already on the
 * borrower's profile, in `client_guarantors` — was neither, so they could not
 * be chosen at all. Staff who had registered a guarantor on the profile found
 * an empty picker, left it empty, and the application was submitted with no
 * guarantor on it. That is the defect LN260001 records.
 *
 * So "From this borrower's register" is first, and it is the default whenever
 * the borrower has one, because it is the answer in all but the first loan a
 * borrower takes.
 */
function GuarantorBlock({
  index,
  answers,
  clients,
  registered,
  allowExternal,
  terms,
  remove,
}: {
  readonly index: number;
  readonly answers: DynamicAnswers;
  readonly clients: readonly ClientOption[];
  readonly registered: readonly RegisteredGuarantorCandidate[];
  readonly allowExternal: boolean;
  readonly terms: GuarantorConsentTerms | null;
  readonly remove: () => void;
}) {
  const prefix = `guarantor.${String(index)}.`;

  /*
    The route, and why the default moves.

    Whichever route is offered first is the one most blocks will use, and a
    default of "an existing client" is what sent staff looking through a list
    of borrowers for a guarantor who was never in it. Where the borrower has
    a register, that is the default; where they have none, capturing somebody
    is — and the select still carries both, so neither is a dead end.
  */
  const defaultKind =
    registered.length > 0 ? 'registered' : allowExternal ? 'external' : 'client';
  const kind = answers.text(`${prefix}kind`, defaultKind);

  const chosen = answers.text(`${prefix}guarantorId`);
  const chosenRegistered = registered.find((item) => item.guarantorId === chosen);

  const signed = answers.flag(`${prefix}accepted`);

  return (
    <FormSection title={`Guarantor ${String(index + 1)}`}>
      {/*
        The chosen route is posted in a hidden field as well as held in the
        select. React empties a form's controls once an action settles, and a
        select whose value the reconciler has not been told changed is left on
        its first option — `useControlWriteBack` repairs that, but the hidden
        field means the submission never depends on the repair having run.
      */}
      <input type="hidden" name={`${prefix}kind`} value={kind} />

      <SelectField
        label="Guarantor type"
        name={`${prefix}kindChoice`}
        defaultValue={defaultKind}
        key={`kind-${String(index)}-${defaultKind}`}
        onValueChange={(value) => {
          answers.set(`${prefix}kind`, value);
        }}
        options={[
          ...(registered.length > 0
            ? [{ value: 'registered', label: "From this borrower's register" }]
            : []),
          { value: 'client', label: 'An existing client' },
          ...(allowExternal ? [{ value: 'external', label: 'Somebody new' }] : []),
        ]}
      />

      {kind === 'registered' ? (
        <>
          <SelectField
            label="Registered guarantor"
            name={`${prefix}guarantorId`}
            defaultValue=""
            onValueChange={(value) => {
              answers.set(`${prefix}guarantorId`, value);

              // The register already records how this person knows the
              // borrower. Prefilling it is not the same as deciding it: the
              // field stays editable, because the same person is a wife on
              // one loan and a business partner on another.
              const match = registered.find((item) => item.guarantorId === value);

              if (match !== undefined) {
                answers.set(`${prefix}relationshipToClient`, match.relationshipToClient);
              }
            }}
            options={[
              { value: '', label: 'Select a registered guarantor…' },
              ...registered.map((item) => ({
                value: item.guarantorId,
                label: item.eligible
                  ? `${item.fullName} — ${item.relationshipToClient}`
                  : `${item.fullName} — cannot stand for this loan`,
              })),
            ]}
          />

          <FullWidth>
            {chosenRegistered === undefined ? (
              <p className="text-text-muted text-sm">
                Chosen from the borrower&rsquo;s own profile. The person is referenced,
                never copied, so their undertaking stays attached to the record the
                profile shows.
              </p>
            ) : chosenRegistered.eligible ? (
              <p className="text-text-muted text-sm">
                {chosenRegistered.phone} · {chosenRegistered.occupation} ·{' '}
                {chosenRegistered.location}
              </p>
            ) : (
              <Alert tone="danger">
                <ul className="list-disc space-y-0.5 pl-5">
                  {chosenRegistered.reasons.map((reason) => (
                    <li key={reason}>
                      {describeGuarantorIneligibility(reason, {
                        guaranteeingCount: chosenRegistered.guaranteeingCount,
                        activeLoanCount: 0,
                      })}
                    </li>
                  ))}
                </ul>
              </Alert>
            )}
          </FullWidth>
        </>
      ) : kind === 'client' ? (
        <SelectField
          label="Guarantor from the client register"
          name={`${prefix}guarantorClientId`}
          defaultValue=""
          hint="Another borrower standing for this one. The borrower's own registered guarantors are the option above."
          onValueChange={(value) => {
            answers.set(`${prefix}guarantorClientId`, value);
          }}
          options={[
            { value: '', label: 'Select a client…' },
            ...clients.map((item) => ({ value: item.id, label: item.label })),
          ]}
        />
      ) : (
        <>
          <Answer answers={answers} label="Full name" name={`${prefix}fullName`} />
          <Answer
            answers={answers}
            label="Phone number"
            name={`${prefix}phone`}
            type="tel"
          />
          <SelectField
            label="Sex"
            name={`${prefix}sex`}
            defaultValue=""
            onValueChange={(value) => {
              answers.set(`${prefix}sex`, value);
            }}
            options={[
              { value: '', label: 'Select…' },
              { value: 'female', label: 'Female' },
              { value: 'male', label: 'Male' },
            ]}
          />
          <Answer
            answers={answers}
            label="Date of birth"
            name={`${prefix}dateOfBirth`}
            type="date"
          />
          <Answer answers={answers} label="Occupation" name={`${prefix}occupation`} />
          <Answer
            answers={answers}
            label="Home or business location"
            name={`${prefix}location`}
          />
          <Answer
            answers={answers}
            label="National Identification Number"
            name={`${prefix}nin`}
            hint="Fourteen letters and digits, from the card. Approval is refused without one on file."
          />
        </>
      )}

      <Answer
        answers={answers}
        label="Relationship to the borrower"
        name={`${prefix}relationshipToClient`}
      />

      <FullWidth>
        {terms === null ? (
          <p className="text-text-muted text-sm">
            No guarantor undertaking is published, so a signature cannot be recorded here.
            The guarantor can still be added, and the undertaking recorded from the
            application page once an Owner publishes one.
          </p>
        ) : (
          <>
            <details className="text-text-muted mb-3 text-sm">
              <summary className="cursor-pointer">
                {terms.title} · version {terms.version}
              </summary>
              <p className="mt-2 whitespace-pre-wrap">{terms.body}</p>
            </details>

            <label className="text-text flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                name={`${prefix}accepted`}
                checked={signed}
                onChange={(event) => {
                  answers.set(`${prefix}accepted`, event.target.checked);
                }}
                className="mt-1 shrink-0"
              />
              This guarantor has accepted and signed the undertaking
            </label>
          </>
        )}
      </FullWidth>

      {signed ? (
        <>
          <Answer
            answers={answers}
            label="Name as signed"
            name={`${prefix}signatureName`}
            required
          />
          <Answer
            answers={answers}
            label="Witness name"
            name={`${prefix}witnessName`}
            required
          />
          <Answer
            answers={answers}
            label="Witness phone"
            name={`${prefix}witnessPhone`}
            type="tel"
          />
          <Answer
            answers={answers}
            label="Where it was signed"
            name={`${prefix}consentPlace`}
          />
        </>
      ) : null}

      <FullWidth>
        <Button type="button" variant="ghost" onClick={remove}>
          Remove guarantor {String(index + 1)}
        </Button>
      </FullWidth>
    </FormSection>
  );
}

function SecurityBlock({
  index,
  answers,
  remove,
}: {
  readonly index: number;
  readonly answers: DynamicAnswers;
  readonly remove: () => void;
}) {
  const prefix = `security.${String(index)}.`;

  return (
    <FormSection title={`Pledged item ${String(index + 1)}`}>
      <SelectField
        label="Kind of item"
        name={`${prefix}itemType`}
        defaultValue="other"
        onValueChange={(value) => {
          answers.set(`${prefix}itemType`, value);
        }}
        options={COLLATERAL_ITEM_TYPES.map((value) => ({
          value,
          label: COLLATERAL_ITEM_TYPE_LABELS[value],
        }))}
      />
      <Answer answers={answers} label="Description" name={`${prefix}description`} />
      <Answer
        answers={answers}
        label="Estimated value"
        name={`${prefix}estimatedValue`}
        inputMode="numeric"
      />
      <Answer
        answers={answers}
        label="Valued on"
        name={`${prefix}valuedOn`}
        type="date"
      />
      <Answer
        answers={answers}
        label="Serial or registration number"
        name={`${prefix}serialNumber`}
      />
      <Answer
        answers={answers}
        label="Ownership document"
        name={`${prefix}ownershipDocument`}
      />
      <Answer answers={answers} label="Where it is kept" name={`${prefix}location`} />

      <FullWidth>
        <Button type="button" variant="ghost" onClick={remove}>
          Remove item {String(index + 1)}
        </Button>
      </FullWidth>
    </FormSection>
  );
}

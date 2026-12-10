'use client';

import { useActionState, useMemo, useState, type ComponentProps } from 'react';
import Link from 'next/link';
import { LoanForm as OriginalLoanForm } from '../components/loans/loan-form';
import type { ClientOption, ProductOption, FrequencyOption, LoanFormSettings } from '../components/loans/loan-form';
import type { GuarantorConsentTerms } from '@/lib/data/loan-application';
import type { RoleKey } from '@/lib/permissions';
import { can } from '@/lib/permissions';
import { Field } from '@/components/ui/field';
import { SelectField } from '@/components/clients/select-field';
import { FormSection, FullWidth } from '@/components/clients/form-section';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Money } from '@/components/ui/money';
import { LoanBreakdownTable } from '@/components/loans/loan-breakdown-table';
import { toUgx } from '@/lib/domain/money';
import { COLLATERAL_ITEM_TYPES, COLLATERAL_ITEM_TYPE_LABELS } from '@/lib/domain/security';
import { loanPreview, percentToBps, roundDailyPayment, shouldApproveOnSubmission } from './loan-submission-policy';
import { submitCompleteLoan } from './loan-submission';

export type { ClientOption, ProductOption, FrequencyOption, LoanFormSettings };
type Props = ComponentProps<typeof OriginalLoanForm> & { roles?: readonly RoleKey[]; consentTerms?: GuarantorConsentTerms | null };
export function LoanForm(props: Props) {
  return props.loan ? <OriginalLoanForm {...props} /> : <NewLoanApplication {...props} />;
}
function NewLoanApplication({ clients, products, frequencies, settings, roles = [], consentTerms = null }: Props) {
  const [state, action, pending] = useActionState(async (previous: Parameters<typeof submitCompleteLoan>[0], form: FormData) => {
    const result = await submitCompleteLoan(previous, form);
    if (result.ok && result.status) window.location.assign(result.status === 'approved' ? '/loans/awaiting-disbursement' : '/loans/pending-approval');
    return result;
  }, undefined);
  const initial = products.find((item) => item.isDefault) ?? products[0];
  const [productId, setProductId] = useState(initial?.id ?? '');
  const product = products.find((item) => item.id === productId);
  const [borrower, setBorrower] = useState('');
  const [principal, setPrincipal] = useState('');
  const [term, setTerm] = useState('1');
  const [rate, setRate] = useState('');
  const [date, setDate] = useState('');
  const [guarantors, setGuarantors] = useState([0]);
  const [security, setSecurity] = useState([0]);
  const [frequency, setFrequency] = useState(initial?.defaultRepaymentFrequency ?? settings.defaultRepaymentFrequency);
  const amount = Number(principal.replace(/[\s,]/g, ''));
  const permittedTerms = useMemo(() => {
    if (!product) return [];
    if (product.allowedTermMonths?.length) return [...product.allowedTermMonths];
    const ceiling = amount >= settings.multiMonthMinAmount ? product.maxTermMonths : 1;
    return Array.from({ length: Math.max(0, ceiling - product.minTermMonths + 1) }, (_, i) => i + product.minTermMonths);
  }, [product, amount, settings.multiMonthMinAmount]);
  const selectedTerm = permittedTerms.includes(Number(term)) ? term : String(permittedTerms[0] ?? 1);
  const selectedRate = rate === '' ? product?.defaultInterestRateBps ?? settings.defaultMonthlyInterestRateBps : percentToBps(rate);
  const preview = loanPreview(principal, selectedTerm, selectedRate, date);
  const availableFrequencies = frequencies.filter((item) => product?.allowedRepaymentFrequencies.includes(item.key));
  const selectedFrequency = availableFrequencies.some((item) => item.key === frequency) ? frequency : product?.defaultRepaymentFrequency ?? '';
  const amountInvalid = principal !== '' && (!Number.isSafeInteger(amount) || amount <= 0 || !/^\d+$/.test(principal.replace(/[\s,]/g, '')));
  const below = product && principal !== '' && amount < Math.max(product.minAmount, settings.minLoanAmount);
  const above = product && amount > Math.min(product.maxAmount, settings.maxLoanAmount ?? Number.MAX_SAFE_INTEGER);
  const rateInvalid = product && (!Number.isInteger(selectedRate) || selectedRate < product.minInterestRateBps || selectedRate > product.maxInterestRateBps);
  const error = (name: string) => state?.fieldErrors?.[name]?.[0];
  const auto = shouldApproveOnSubmission(roles);
  return <form action={action} className="min-w-0 space-y-5">
    {state?.message && <Alert tone={state.ok ? 'success' : 'danger'}>{state.message}</Alert>}
    {state?.loanId && <Link href={`/loans/${state.loanId}/application`} className="text-accent inline-block font-semibold underline">Open saved application</Link>}
    <fieldset disabled={pending || Boolean(state?.loanId)} className="min-w-0 space-y-5 disabled:opacity-75">
      <FormSection title="Borrower and loan" description="Choose the borrower and product. The product's existing lending rules still apply.">
        <SelectField label="Client" name="clientId" required defaultValue="" error={error('clientId')} onValueChange={setBorrower} options={clients.filter((item) => !item.hasActiveLoan).map((item) => ({ value: item.id, label: item.label }))} />
        <SelectField label="Loan product" name="loanProductId" required defaultValue={productId} error={error('loanProductId')} onValueChange={(value) => { setProductId(value); setRate(''); }} options={products.map((item) => ({ value: item.id, label: item.name }))} />
        <Field label="Principal amount (UGX)" name="principalAmount" inputMode="numeric" value={principal} onChange={(event) => setPrincipal(event.target.value)} required error={error('principalAmount') ?? (amountInvalid ? 'Enter a positive whole number of shillings.' : below ? 'Below the permitted minimum.' : above ? 'Above the permitted maximum.' : undefined)} hint={product ? `Permitted: UGX ${Math.max(product.minAmount, settings.minLoanAmount).toLocaleString()} – ${Math.min(product.maxAmount, settings.maxLoanAmount ?? Number.MAX_SAFE_INTEGER).toLocaleString()}` : undefined} />
        <SelectField key={`term-${productId}-${permittedTerms.join(',')}`} label="Loan period" name="loanTermMonths" required defaultValue={selectedTerm} onValueChange={setTerm} options={permittedTerms.map((months) => ({ value: String(months), label: `${months} ${months === 1 ? 'month' : 'months'}` }))} error={error('loanTermMonths')} />
        <SelectField key={`frequency-${productId}`} label="Repayment frequency" name="repaymentFrequency" required defaultValue={selectedFrequency} onValueChange={setFrequency} options={availableFrequencies.map((item) => ({ value: item.key, label: item.label }))} error={error('repaymentFrequency')} />
        <Field label="Intended disbursement date" name="proposedDisbursementDate" type="date" required value={date} onChange={(event) => setDate(event.target.value)} error={error('proposedDisbursementDate')} />
        {product?.interestOverrideAllowed ? <><Field label="Proposed monthly rate (%)" name="proposedInterestRatePercent" inputMode="decimal" value={rate} onChange={(event) => setRate(event.target.value)} hint={`Standard rate: ${product.defaultInterestRateBps / 100}% per month. Leave blank to use it.`} error={rateInvalid ? 'Outside the product’s permitted rate.' : error('proposedInterestRateBps')} /><input type="hidden" name="proposedInterestRateBps" value={rate === '' ? '' : String(selectedRate)} /></> : <input type="hidden" name="proposedInterestRateBps" value="" />}
        <FullWidth><section aria-label="Live loan calculation" className="bg-surface-sunken border-border min-w-0 rounded-lg border p-4">
            <p className="text-text mb-3 text-sm font-semibold">Loan calculation <span className="text-text-muted font-normal">· Estimate</span></p>
            <dl className="grid min-w-0 grid-cols-2 gap-4 text-sm">
              <Figure label="Principal" amount={preview?.principal} />
              <Figure label="Total interest" amount={preview?.totalInterest} />
              <Figure label={selectedFrequency === 'daily' ? 'Daily payment' : 'Daily equivalent'} amount={preview?.daily ? roundDailyPayment(preview.daily.maximum) : undefined} />
              <Figure label="Total money due" amount={preview?.totalExpectedRepayment} />
            </dl>
            <p className="text-text-muted mt-3 text-xs">{preview?.daily ? `${preview.daily.count} daily collections, based on the intended date. Daily payment is rounded up to the next UGX 500.` : 'Enter an amount and intended date to see the daily estimate.'} Final figures and collection dates are confirmed by the original approval and disbursement rules.</p>
          </section></FullWidth>
      </FormSection>
      {product?.applicationProfile === 'salary' && <FormSection title="Salary details">
        <Field label="Employer name" name="employerName" required /><Field label="Job title" name="jobTitle" required />
        <Field label="Net monthly salary (UGX)" name="netMonthlySalary" inputMode="numeric" required /><Field label="Salary payment day" name="salaryPayDay" type="number" min={1} max={31} required />
        <Field label="Employer contact" name="employerContact" /><Field label="Staff number" name="staffNumber" />
        <input type="hidden" name="salaryVerification" value="not_checked" />
      </FormSection>}
      {product?.applicationProfile === 'business' && <FormSection title="Business details">
        <Field label="Business name" name="businessName" required /><Field label="Business type" name="businessType" required />
        <Field label="Business location" name="businessLocation" required /><Field label="Monthly turnover (UGX)" name="monthlyTurnover" inputMode="numeric" required />
        <Field label="Monthly expenses (UGX)" name="monthlyExpenses" inputMode="numeric" /><Field label="Loan purpose" name="loanPurpose" required minLength={5} />
      </FormSection>}
      <FormSection title="Guarantors" description={`This product requires ${product?.minGuarantors ?? 0} guarantor(s). Eligibility and signed consent are checked under the existing rules.`}>
        <FullWidth><div className="space-y-4">
          {can(roles, 'guarantors:link') ? <>{guarantors.map((index) => <GuarantorFields key={index} index={index} clients={clients.filter((item) => item.id !== borrower)} allowExternal={can(roles, 'guarantors:create')} terms={consentTerms} remove={() => setGuarantors((items) => items.filter((item) => item !== index))} />)}
          <Button type="button" variant="outline" onClick={() => setGuarantors((items) => [...items, Math.max(-1, ...items) + 1])}>Add guarantor</Button></> : <p className="text-text-muted text-sm">Your role cannot add guarantors. An authorised staff member must complete this requirement.</p>}
        </div></FullWidth>
      </FormSection>
      <FormSection title="Security / collateral" description={product?.collateralRequired ? 'This product requires collateral. Record each pledged item below.' : 'Record pledged items where applicable. Existing collateral rules still apply.'}>
        <FullWidth><div className="space-y-4">{can(roles, 'collateral:manage') ? <>{security.map((index) => <FormSection key={index} title={`Collateral item ${index + 1}`}>
          <SelectField label="Item type" name={`security.${index}.itemType`} defaultValue="other" options={COLLATERAL_ITEM_TYPES.map((value) => ({ value, label: COLLATERAL_ITEM_TYPE_LABELS[value] }))} />
          <Field label="Description of item" name={`security.${index}.description`} />
          <Field label="Estimated value (UGX)" name={`security.${index}.estimatedValue`} inputMode="numeric" />
          <Field label="Valuation date" name={`security.${index}.valuedOn`} type="date" />
          <Field label="Serial / registration number" name={`security.${index}.serialNumber`} /><Field label="Ownership document" name={`security.${index}.ownershipDocument`} />
          <Field label="Item location" name={`security.${index}.location`} />
          <Button type="button" variant="ghost" onClick={() => setSecurity((items) => items.filter((item) => item !== index))}>Remove collateral item {index + 1}</Button>
        </FormSection>)}<Button type="button" variant="outline" onClick={() => setSecurity((items) => [...items, Math.max(-1, ...items) + 1])}>Add collateral item</Button></> : <p className="text-text-muted text-sm">Your role cannot record collateral. An authorised staff member must complete this requirement.</p>}</div></FullWidth>
      </FormSection>
      <FormSection title="Supporting information">
        <Field label="Notes" name="notes" />
        {can(roles, 'loans:documents') && <Field label="Supporting document (optional)" name="file" type="file" hint="Optional — National ID recommended. Original file-size and document rules apply." />}
      </FormSection>
      {preview && <details className="border-border bg-surface rounded-lg border p-4"><summary className="text-text cursor-pointer text-sm font-semibold">Monthly repayment breakdown</summary><div className="mt-4"><LoanBreakdownTable periods={preview.periods} totalInterest={preview.totalInterest} totalExpected={preview.totalExpectedRepayment} principal={preview.principal} provisional /></div></details>}
      <p className="text-text-muted text-sm">{auto ? 'After submission, the existing approval checks run. If they pass, this loan awaits disbursement.' : 'After submission, this loan awaits approval.'} No money is released by this form.</p>
      <Button type="submit" disabled={pending || !products.length || !clients.length || amountInvalid || Boolean(below || above || rateInvalid) || !permittedTerms.length}>{pending ? 'Submitting application…' : 'Submit application'}</Button>
    </fieldset>
  </form>;
}
function Figure({ label, amount, maximum }: { label: string; amount?: number; maximum?: number }) {
  return <div className="min-w-0"><dt className="text-text-muted">{label}</dt><dd className="text-text mt-1 break-words font-semibold tabular-nums">{amount === undefined ? '—' : <><Money amount={toUgx(amount)} />{maximum !== undefined && maximum !== amount ? <> – <Money amount={toUgx(maximum)} /></> : null}</>}</dd></div>;
}
function GuarantorFields({ index, clients, terms, allowExternal, remove }: { index: number; clients: readonly ClientOption[]; terms: GuarantorConsentTerms | null; allowExternal: boolean; remove: () => void }) {
  const [kind, setKind] = useState('client');
  const [signed, setSigned] = useState(false);
  const prefix = `guarantor.${index}.`;
  return <FormSection title={`Guarantor ${index + 1}`}>
    <SelectField label="Guarantor type" name={prefix + 'kind'} defaultValue="client" onValueChange={setKind} options={[{ value: 'client', label: 'Existing client' }, ...(allowExternal ? [{ value: 'external', label: 'New guarantor' }] : [])]} />
    {kind === 'client' ? <SelectField label="Guarantor client" name={prefix + 'guarantorClientId'} defaultValue="" options={clients.map((item) => ({ value: item.id, label: item.label }))} /> : <>
      <Field label="Guarantor full name" name={prefix + 'fullName'} /><Field label="Phone number" name={prefix + 'phone'} type="tel" />
      <SelectField label="Sex" name={prefix + 'sex'} options={[{ value: 'female', label: 'Female' }, { value: 'male', label: 'Male' }]} />
      <Field label="Date of birth" name={prefix + 'dateOfBirth'} type="date" /><Field label="Occupation" name={prefix + 'occupation'} />
      <Field label="Home / business location" name={prefix + 'location'} /><Field label="National identification number" name={prefix + 'nin'} />
    </>}
    <Field label="Relationship to borrower" name={prefix + 'relationshipToClient'} />
    <FullWidth>{terms ? <><details className="text-text-muted mb-3 text-sm"><summary className="cursor-pointer">{terms.title} · version {terms.version}</summary><p className="mt-2 whitespace-pre-wrap">{terms.body}</p></details>
      <label className="text-text flex items-start gap-2 text-sm"><input type="checkbox" name={prefix + 'accepted'} checked={signed} onChange={(event) => setSigned(event.target.checked)} className="mt-1 shrink-0" />Guarantor has accepted and signed this undertaking</label></> : <p className="text-text-muted text-sm">No published undertaking is available. Consent cannot be recorded or approval bypassed.</p>}</FullWidth>
    {signed && <><Field label="Name as signed" name={prefix + 'signatureName'} required /><Field label="Witness name" name={prefix + 'witnessName'} required /><Field label="Witness phone" name={prefix + 'witnessPhone'} type="tel" /><Field label="Signing place" name={prefix + 'consentPlace'} /></>}
    <Button type="button" variant="ghost" onClick={remove}>Remove guarantor {index + 1}</Button>
  </FormSection>;
}

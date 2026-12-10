import { requirePermission } from '@/lib/auth/context';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { createLoanAction, submitLoanAction, approveLoanAction, type LoanActionResult } from '@/lib/loans/actions';
import { attachClientGuarantorAction, attachExternalGuarantorAction, recordGuarantorConsentAction, saveSalaryDetailsAction, saveBusinessDetailsAction, uploadLoanDocumentAction } from '@/lib/loans/application-actions';
import { recordCollateralAction } from '@/lib/recovery/actions';
import { createLoanSchema } from '@/lib/validation/loan';
import { attachClientGuarantorSchema, attachExternalGuarantorSchema, recordGuarantorConsentSchema, salaryDetailsSchema, businessDetailsSchema } from '@/lib/validation/loan-application';
import { recordCollateralSchema } from '@/lib/validation/security';
import { finishLoanSubmission } from './loan-submission-policy';

function section(form: FormData, prefix: string) {
  const result = new FormData();
  for (const [key, value] of form) if (key.startsWith(prefix)) result.set(key.slice(prefix.length), value);
  return result;
}
function raw(form: FormData) { return Object.fromEntries(form.entries()); }

/** Compose existing caller-authorised actions; never supply calculated figures or a target status. */
export interface CompleteLoanResult extends LoanActionResult { readonly status?: 'pending_approval' | 'approved' }
export async function submitCompleteLoan(_previous: CompleteLoanResult | undefined, form: FormData): Promise<CompleteLoanResult> {
  let loanId: string | undefined;
  try {
    const actor = await requirePermission('loans:create');
    await requirePermission('loans:submit');
    const terms = createLoanSchema.safeParse(raw(form));
    if (!terms.success) return { ok: false, message: 'Check the loan details.', fieldErrors: terms.error.flatten().fieldErrors };
    const client = await createSupabaseServerClient();
    const { data: product, error } = await client.from('loan_product_catalogue').select('application_profile').eq('product_id', terms.data.loanProductId).eq('status', 'active').maybeSingle();
    if (error || !product) return { ok: false, message: 'The selected loan product is unavailable.' };
    const guarantors: FormData[] = [];
    const indexes = [...new Set([...form.keys()].map((key) => /^guarantor\.(\d+)\./.exec(key)?.[1]).filter((key): key is string => key !== undefined))];
    for (const index of indexes) {
      const item = section(form, `guarantor.${index}.`);
      if (!item.get('guarantorClientId') && !item.get('fullName')) continue;
      item.set('loanId', terms.data.clientId); // Validate shape before any write; replaced with the created loan ID below.
      const schema = item.get('kind') === 'client' ? attachClientGuarantorSchema : attachExternalGuarantorSchema;
      const parsed = schema.safeParse(raw(item));
      if (!parsed.success) return { ok: false, message: `Check guarantor ${Number(index) + 1}: ${parsed.error.issues[0]?.message ?? 'details are incomplete.'}` };
      if ('phone' in parsed.data && typeof parsed.data.phone === 'string') item.set('phone', parsed.data.phone);
      await requirePermission('guarantors:link');
      if (item.get('kind') !== 'client') await requirePermission('guarantors:create');
      if (item.get('accepted')) {
        const consent = recordGuarantorConsentSchema.safeParse({ ...raw(item), loanGuarantorId: terms.data.clientId });
        if (!consent.success) return { ok: false, message: `Check guarantor ${Number(index) + 1} consent: ${consent.error.issues[0]?.message}` };
      }
      guarantors.push(item);
    }
    const security: FormData[] = [];
    const securityIndexes = [...new Set([...form.keys()].map((key) => /^security\.(\d+)\./.exec(key)?.[1]).filter((key): key is string => key !== undefined))];
    for (const index of securityIndexes) {
      const item = section(form, `security.${index}.`);
      if (!item.get('description') && !item.get('estimatedValue')) continue;
      item.set('loanId', terms.data.clientId);
      const parsed = recordCollateralSchema.safeParse(raw(item));
      if (!parsed.success) return { ok: false, message: `Check collateral item ${Number(index) + 1}: ${parsed.error.issues[0]?.message}` };
      await requirePermission('collateral:manage');
      security.push(item);
    }
    if (product.application_profile === 'salary' || product.application_profile === 'business') {
      await requirePermission('loans:update_draft');
      const schema = product.application_profile === 'salary' ? salaryDetailsSchema : businessDetailsSchema;
      const parsed = schema.safeParse({ ...raw(form), loanId: terms.data.clientId, salaryVerification: 'not_checked' });
      if (!parsed.success) return { ok: false, message: `Check the ${product.application_profile} details: ${parsed.error.issues[0]?.message}` };
    }
    const created = await createLoanAction(undefined, form);
    if (!created.ok || !created.loanId) return created;
    loanId = created.loanId;
    form.set('loanId', loanId);
    const check = (result: { ok: boolean; message?: string }) => { if (!result.ok) throw new Error(result.message ?? 'An application detail could not be saved.'); };
    if (product.application_profile === 'salary') check(await saveSalaryDetailsAction(undefined, form));
    if (product.application_profile === 'business') check(await saveBusinessDetailsAction(undefined, form));
    for (const item of guarantors) {
      item.set('loanId', loanId);
      check(await (item.get('kind') === 'client' ? attachClientGuarantorAction : attachExternalGuarantorAction)(undefined, item));
      if (item.get('accepted')) {
        let linkQuery = client.from('loan_guarantors').select('id').eq('loan_id', loanId);
        if (item.get('kind') === 'client') {
          linkQuery = linkQuery.eq('guarantor_client_id', String(item.get('guarantorClientId')));
        } else {
          const { data: person, error: personError } = await client.from('guarantors').select('id').eq('phone', String(item.get('phone'))).maybeSingle();
          if (personError || !person) throw new Error('The guarantor was saved, but their identity could not be confirmed for consent.');
          linkQuery = linkQuery.eq('guarantor_id', person.id);
        }
        const { data: link, error: linkError } = await linkQuery.maybeSingle();
        if (linkError || !link) throw new Error('The guarantor was saved, but their consent could not be located.');
        item.set('loanGuarantorId', link.id);
        check(await recordGuarantorConsentAction(undefined, item));
      }
    }
    for (const item of security) { item.set('loanId', loanId); check(await recordCollateralAction(undefined, item)); }
    const file = form.get('file');
    if (file instanceof File && file.size > 0) { form.set('kind', 'supporting'); check(await uploadLoanDocumentAction(undefined, form)); }
    const result = await finishLoanSubmission(actor.roles, () => submitLoanAction(undefined, form), () => approveLoanAction(undefined, form));
    return { ...result, loanId };
  } catch (error) {
    return { ok: false, ...(loanId ? { loanId } : {}), message: `${loanId ? 'Your application was saved. Open it below to finish safely without creating another loan. ' : ''}${error instanceof Error ? error.message : 'The application could not be submitted.'}` };
  }
}

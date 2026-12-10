'use server';

/**
 * The one-page loan application, submitted in one act.
 *
 * ## What this is, and what it deliberately is not
 *
 * The client asked for one screen: borrower, terms, guarantors, collateral and
 * the supporting document together, submitted once, instead of a draft
 * followed by four more screens. That is what this is — and it is a
 * *composition* of the actions those screens already called, not a second
 * implementation of them.
 *
 * Every write below goes through the existing Server Action, which keeps its
 * own `requirePermission`, its own validation and its own audit trail:
 *
 *   - `createLoanAction` for the loan itself,
 *   - `saveSalaryDetailsAction` / `saveBusinessDetailsAction` for what the
 *     product asks,
 *   - `attachClientGuarantorAction` / `attachExternalGuarantorAction` and
 *     `recordGuarantorConsentAction` for the guarantors,
 *   - `recordCollateralAction` for the security,
 *   - `uploadLoanDocumentAction` for the document,
 *   - `submitLoanAction`, and `approveLoanAction` where the actor may approve.
 *
 * Nothing here computes a figure that reaches a column, and nothing here
 * disburses. `public.approve_loan` still recomputes the whole contractual
 * breakdown from the product and still refuses an application that does not
 * meet its rules — the guarantor count, the collateral requirement, the rate
 * bounds, the separation-of-duties checks. Where it refuses, the loan stays
 * awaiting approval and the form says so in words.
 *
 * ## Why every section is validated before anything is written
 *
 * A loan number is issued by the first write. If the third guarantor's phone
 * number were rejected after that, the business would own a half-assembled
 * application and the staff member would have no way of knowing whether to
 * start again. So each section is parsed against the same schema its own
 * action uses *before* the loan is created, and the submission refuses with a
 * sentence naming the section. After that point a failure is reported with the
 * loan number and a link, so the work is finished rather than repeated.
 */
import { requirePermission } from '@/lib/auth/context';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import {
  approveLoanAction,
  createLoanAction,
  submitLoanAction,
  type LoanActionResult,
} from '@/lib/loans/actions';
import {
  attachClientGuarantorAction,
  attachExternalGuarantorAction,
  recordGuarantorConsentAction,
  saveBusinessDetailsAction,
  saveSalaryDetailsAction,
  uploadLoanDocumentAction,
} from '@/lib/loans/application-actions';
import { recordCollateralAction } from '@/lib/recovery/actions';
import { createLoanSchema } from '@/lib/validation/loan';
import {
  attachClientGuarantorSchema,
  attachExternalGuarantorSchema,
  businessDetailsSchema,
  recordGuarantorConsentSchema,
  salaryDetailsSchema,
} from '@/lib/validation/loan-application';
import { recordCollateralSchema } from '@/lib/validation/security';
import { shouldApproveOnSubmission } from '@/lib/loans/application-policy';
import { logger } from '@/lib/logger';
import { toPublicError } from '@/lib/errors';

export interface LoanApplicationResult extends LoanActionResult {
  /** Where the application ended up, when it got that far. */
  readonly status?: 'draft' | 'pending_approval' | 'approved';
}

/** The fields of one repeated block, with the prefix taken off. */
function section(form: FormData, prefix: string): FormData {
  const result = new FormData();

  for (const [key, value] of form.entries()) {
    if (key.startsWith(prefix)) result.set(key.slice(prefix.length), value);
  }

  return result;
}

function indexesOf(form: FormData, group: string): readonly string[] {
  const pattern = new RegExp(`^${group}\\.(\\d+)\\.`);

  return [
    ...new Set(
      [...form.keys()]
        .map((key) => pattern.exec(key)?.[1])
        .filter((index): index is string => index !== undefined),
    ),
  ];
}

function plain(form: FormData): Record<string, unknown> {
  return Object.fromEntries(form.entries());
}

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === 'string' ? value : '';
}

/**
 * Submit a complete application.
 *
 * The one export, because a `'use server'` module may only export async
 * functions. The policy helpers it reads are in
 * `lib/loans/application-policy.ts`.
 */
export async function submitLoanApplicationAction(
  _previous: LoanApplicationResult | undefined,
  form: FormData,
): Promise<LoanApplicationResult> {
  let loanId: string | undefined;

  /**
   * Which button was pressed.
   *
   * The screen offers both acts, because both are real: an application taken
   * at the counter with the borrower present is finished in one go, and one
   * that is waiting on a guarantor's signature or a copy of an ID is saved
   * and finished later. "Start application" writes everything that has been
   * answered — the loan, the guarantors, the security, the document — and
   * stops before submission, which is what the staged workflow has always
   * done and what the application page continues.
   */
  const draftOnly = form.get('intent') === 'draft';

  try {
    // Both capabilities up front: this form does both acts, and finding out
    // after the loan exists that the actor may not submit it would leave a
    // draft nobody asked for.
    const actor = await requirePermission('loans:create');
    if (!draftOnly) await requirePermission('loans:submit');

    const terms = createLoanSchema.safeParse(plain(form));

    if (!terms.success) {
      return {
        ok: false,
        message: 'Check the loan details.',
        fieldErrors: terms.error.flatten().fieldErrors,
      };
    }

    const supabase = await createSupabaseServerClient();

    // The product's own rules, read server-side. The browser sends an
    // identifier and nothing else about the product.
    const { data: product, error: productError } = await supabase
      .from('loan_product_catalogue')
      .select('application_profile, requires_supporting_documents, min_guarantors')
      .eq('product_id', terms.data.loanProductId)
      .eq('status', 'active')
      .maybeSingle();

    if (productError !== null || product === null) {
      return { ok: false, message: 'The selected loan product is unavailable.' };
    }

    const file = form.get('file');
    const hasDocument = file instanceof File && file.size > 0;

    // B5, preserved: where the product requires supporting documents, the
    // application is not submittable without one. The form marks the field
    // required for the same products, so this is the floor rather than the
    // first the staff member hears of it. A draft is exempt, because filing
    // the document later is one of the reasons a draft exists.
    if (!draftOnly && product.requires_supporting_documents === true && !hasDocument) {
      return {
        ok: false,
        message:
          'This product requires a supporting document. Attach one — the National ID is the usual one — and submit again.',
      };
    }

    // --- Validate every section before the first write --------------------

    const guarantors: FormData[] = [];

    for (const index of indexesOf(form, 'guarantor')) {
      const item = section(form, `guarantor.${index}.`);
      const external = text(item, 'kind') !== 'client';

      // An empty block is somebody who pressed "Add guarantor" and changed
      // their mind, not an error.
      if (text(item, 'guarantorClientId') === '' && text(item, 'fullName') === '') {
        continue;
      }

      // The loan does not exist yet, so the shape is checked against a
      // placeholder of the right type — the borrower's own identifier, which
      // is a UUID — and replaced with the real loan below. Nothing is written
      // with it.
      item.set('loanId', terms.data.clientId);

      const schema = external
        ? attachExternalGuarantorSchema
        : attachClientGuarantorSchema;
      const parsed = schema.safeParse(plain(item));

      if (!parsed.success) {
        return {
          ok: false,
          message: `Check guarantor ${String(Number(index) + 1)}: ${
            parsed.error.issues[0]?.message ?? 'the details are incomplete.'
          }`,
        };
      }

      // The schema normalises a phone number; the normalised form is what the
      // consent lookup below has to match on.
      if ('phone' in parsed.data && typeof parsed.data.phone === 'string') {
        item.set('phone', parsed.data.phone);
      }

      await requirePermission('guarantors:link');
      if (external) await requirePermission('guarantors:create');

      if (text(item, 'accepted') !== '') {
        const consent = recordGuarantorConsentSchema.safeParse({
          ...plain(item),
          loanGuarantorId: terms.data.clientId,
        });

        if (!consent.success) {
          return {
            ok: false,
            message: `Check guarantor ${String(Number(index) + 1)}'s undertaking: ${
              consent.error.issues[0]?.message ?? 'the details are incomplete.'
            }`,
          };
        }
      }

      guarantors.push(item);
    }

    const security: FormData[] = [];

    for (const index of indexesOf(form, 'security')) {
      const item = section(form, `security.${index}.`);

      if (text(item, 'description') === '' && text(item, 'estimatedValue') === '') {
        continue;
      }

      item.set('loanId', terms.data.clientId);

      const parsed = recordCollateralSchema.safeParse(plain(item));

      if (!parsed.success) {
        return {
          ok: false,
          message: `Check collateral item ${String(Number(index) + 1)}: ${
            parsed.error.issues[0]?.message ?? 'the details are incomplete.'
          }`,
        };
      }

      await requirePermission('collateral:manage');
      security.push(item);
    }

    const profile = product.application_profile;

    /*
      Whether the product's own questions have been answered.

      A draft may be saved before they are: answering them is part of
      finishing the application, and the application page has always been
      where that happens. A submission may not — the questions are what
      approval checks a salary or business loan against. So an unanswered
      block is skipped on a draft and refused on a submission, and a block
      that *was* answered is validated and saved either way.
    */
    const profileAnswered =
      profile === 'salary'
        ? text(form, 'employerName') !== ''
        : text(form, 'businessName') !== '';

    const savesProfile =
      (profile === 'salary' || profile === 'business') && (!draftOnly || profileAnswered);

    if (savesProfile) {
      await requirePermission('loans:update_draft');

      const schema = profile === 'salary' ? salaryDetailsSchema : businessDetailsSchema;
      const parsed = schema.safeParse({
        ...plain(form),
        loanId: terms.data.clientId,
        ...(profile === 'salary' ? { salaryVerification: 'not_checked' } : {}),
      });

      if (!parsed.success) {
        return {
          ok: false,
          message: `Check the ${profile} details: ${
            parsed.error.issues[0]?.message ?? 'they are incomplete.'
          }`,
        };
      }
    }

    // --- Write, in the order the records depend on each other -------------

    const created = await createLoanAction(undefined, form);

    if (!created.ok || created.loanId === undefined) return created;

    loanId = created.loanId;
    form.set('loanId', loanId);

    const check = (result: { ok: boolean; message?: string }): void => {
      if (!result.ok) {
        throw new Error(result.message ?? 'An application detail could not be saved.');
      }
    };

    if (savesProfile && profile === 'salary') {
      check(await saveSalaryDetailsAction(undefined, form));
    }

    if (savesProfile && profile === 'business') {
      check(await saveBusinessDetailsAction(undefined, form));
    }

    for (const item of guarantors) {
      item.set('loanId', loanId);

      const external = text(item, 'kind') !== 'client';

      check(
        await (external ? attachExternalGuarantorAction : attachClientGuarantorAction)(
          undefined,
          item,
        ),
      );

      if (text(item, 'accepted') === '') continue;

      // Which row the attachment produced. Read back rather than assumed: the
      // undertaking is a signature, and recording one against the wrong
      // guarantor is worse than refusing to record it.
      let query = supabase.from('loan_guarantors').select('id').eq('loan_id', loanId);

      if (external) {
        const { data: person, error: personError } = await supabase
          .from('guarantors')
          .select('id')
          .eq('phone', text(item, 'phone'))
          .maybeSingle();

        if (personError !== null || person === null) {
          throw new Error(
            'The guarantor was saved, but their identity could not be confirmed, so the undertaking was not recorded. Record it on the application page.',
          );
        }

        query = query.eq('guarantor_id', person.id);
      } else {
        query = query.eq('guarantor_client_id', text(item, 'guarantorClientId'));
      }

      const { data: link, error: linkError } = await query.maybeSingle();

      if (linkError !== null || link === null) {
        throw new Error(
          'The guarantor was saved, but the undertaking could not be matched to them. Record it on the application page.',
        );
      }

      item.set('loanGuarantorId', link.id);
      check(await recordGuarantorConsentAction(undefined, item));
    }

    for (const item of security) {
      item.set('loanId', loanId);
      check(await recordCollateralAction(undefined, item));
    }

    if (hasDocument) {
      // `kind` is set here rather than taken from the browser: this field is
      // the application's supporting document, and the guarantor kinds belong
      // to a guarantor.
      form.set('kind', 'supporting');
      form.delete('loanGuarantorId');
      check(await uploadLoanDocumentAction(undefined, form));
    }

    if (draftOnly) {
      return {
        ok: true,
        loanId,
        status: 'draft',
        message:
          'The application has been saved and given a loan number. Finish it below and submit it when it is complete.',
      };
    }

    const submitted = await submitLoanAction(undefined, form);

    /*
      What the loan's status actually is, read back from the database.

      Not inferred from the actions having returned `ok`, and that distinction
      is the whole of defect: a submission that changed no row used to come
      back without an error, so the screen said "submitted and awaiting
      approval" while the register still said Draft and nobody knew which to
      believe. `submitLoanAction` now refuses that case outright, and this
      reads the row as well — so every sentence below names the state the
      database holds rather than the state this function attempted.
    */
    const written = loanId;

    const actualStatus = async (): Promise<string | null> => {
      const { data, error } = await supabase
        .from('loans')
        .select('status')
        .eq('id', written)
        .maybeSingle();

      if (error !== null || data === null) return null;

      return String(data.status);
    };

    if (!submitted.ok) {
      logger.warn('A one-page application was saved but not submitted.', {});

      return {
        ...submitted,
        loanId,
        status: 'draft',
        message: `The application was saved as a draft and NOT submitted. ${
          submitted.message ?? 'Open it below, check the details and submit it again.'
        }`,
      };
    }

    if (!shouldApproveOnSubmission(actor.roles)) {
      // Asserted rather than assumed, for the reason above: the one thing this
      // must never do is report a submission that did not happen.
      if ((await actualStatus()) !== 'pending_approval') {
        return {
          ok: false,
          loanId,
          status: 'draft',
          message:
            'The application was saved, but it is not awaiting approval. Open it below and submit it again.',
        };
      }

      return {
        ok: true,
        loanId,
        status: 'pending_approval',
        message: 'The application has been submitted and is awaiting approval.',
      };
    }

    const approved = await approveLoanAction(undefined, form);
    const status = await actualStatus();

    if (!approved.ok || status !== 'approved') {
      // Not a failure of the submission: the application is saved and
      // submitted, and the approval rules declined it. It stays awaiting
      // approval, which is exactly where a declined approval leaves it — and
      // the reason it was declined is given in full rather than summarised.
      return {
        ok: true,
        loanId,
        status: 'pending_approval',
        message: `The application was submitted, but approval was refused: ${
          approved.message ?? 'review the application requirements.'
        } It is awaiting approval, and nothing has been lost.`,
      };
    }

    return {
      ok: true,
      loanId,
      status: 'approved',
      message:
        'The application has been approved and is awaiting disbursement. No money has been released.',
    };
  } catch (error) {
    logger.warn('A one-page loan application could not be completed.', {
      saved: loanId !== undefined,
    });

    const detail = error instanceof Error ? error.message : toPublicError(error).message;

    return {
      ok: false,
      ...(loanId === undefined ? {} : { loanId }),
      message:
        loanId === undefined
          ? detail
          : `The application was saved. Open it below to finish it without starting another loan. ${detail}`,
    };
  }
}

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
 *   - `submitLoanAction`.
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
  createLoanAction,
  submitLoanAction,
  type LoanActionResult,
} from '@/lib/loans/actions';
import {
  attachClientGuarantorAction,
  attachExternalGuarantorAction,
  attachRegisteredGuarantorAction,
  recordGuarantorConsentAction,
  saveBusinessDetailsAction,
  saveSalaryDetailsAction,
  uploadLoanDocumentAction,
} from '@/lib/loans/application-actions';
import { supportingDocumentRefusalOnOnePageForm } from '@/lib/loans/supporting-documents';
import { recordCollateralAction } from '@/lib/recovery/actions';
import { createLoanSchema } from '@/lib/validation/loan';
import {
  attachClientGuarantorSchema,
  attachExternalGuarantorSchema,
  attachRegisteredGuarantorSchema,
  businessDetailsSchema,
  recordGuarantorConsentSchema,
  salaryDetailsSchema,
} from '@/lib/validation/loan-application';
import { recordCollateralSchema } from '@/lib/validation/security';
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
    await requirePermission('loans:create');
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
      .select('name, application_profile, requires_supporting_documents, min_guarantors')
      .eq('product_id', terms.data.loanProductId)
      .eq('status', 'active')
      .maybeSingle();

    if (productError !== null || product === null) {
      return { ok: false, message: 'The selected loan product is unavailable.' };
    }

    const file = form.get('file');
    const hasDocument = file instanceof File && file.size > 0;

    /*
      B5, preserved: where the product requires supporting documents, the
      application is not submittable without one. The form marks the field
      required for the same products, so this is the floor rather than the
      first the staff member hears of it. A draft is exempt, because filing the
      document later is one of the reasons a draft exists.

      As of migration `20261221000100` this is no longer the only place the
      rule is kept — `loans_guard_transition` refuses the submission and
      `validate_loan_for_approval` refuses the approval, which is what closes
      the staged path this check never covered. It stays because it is the only
      one of the three that can refuse *before the first write*, which is what
      lets the sentence say "nothing has been saved"; the wording now comes
      from the same module as the other two so all three agree.
    */
    if (!draftOnly && product.requires_supporting_documents === true && !hasDocument) {
      return {
        ok: false,
        message: supportingDocumentRefusalOnOnePageForm(
          product.name === null ? null : String(product.name),
        ),
      };
    }

    // --- Validate every section before the first write --------------------

    const guarantors: FormData[] = [];

    for (const index of indexesOf(form, 'guarantor')) {
      const item = section(form, `guarantor.${index}.`);
      const kind = text(item, 'kind');
      const external = kind === 'external';
      const fromRegister = kind === 'registered';

      const subject = fromRegister
        ? text(item, 'guarantorId')
        : external
          ? text(item, 'fullName')
          : text(item, 'guarantorClientId');

      /*
        An untouched block against a block that was started and left unfinished.

        These used to be the same thing: anything without a subject was
        skipped, silently, and the application was submitted without it. That
        is the defect LN260001 records — a staff member who could not find
        their guarantor in the picker left the block as it was, and the
        submission reported success on a loan with no guarantor, which
        `validate_loan_for_approval` then refused for `insufficient_guarantors`
        with no way to add one, the application having left draft.

        So a block that has had *anything* answered — a relationship, a
        signature, a chosen route other than the one it opened on, any field of
        a new person — is a guarantor the staff member meant to add, and the
        submission refuses rather than dropping it. A block with nothing in it
        at all is still somebody who pressed "Add a guarantor" and changed
        their mind.
      */
      if (subject === '') {
        const started = [...item.entries()].some(([key, value]) => {
          if (key === 'kind' || key === 'kindChoice' || key === 'loanId') return false;
          return typeof value === 'string' && value.trim() !== '';
        });

        if (!started) continue;

        return {
          ok: false,
          message: `Guarantor ${String(Number(index) + 1)} has no person chosen. ${
            fromRegister
              ? "Choose one of the borrower's registered guarantors"
              : external
                ? 'Enter their name and details'
                : 'Choose a client'
          }, or remove the block. Nothing has been saved.`,
        };
      }

      // The loan does not exist yet, so the shape is checked against a
      // placeholder of the right type — the borrower's own identifier, which
      // is a UUID — and replaced with the real loan below. Nothing is written
      // with it.
      item.set('loanId', terms.data.clientId);

      const schema = fromRegister
        ? attachRegisteredGuarantorSchema
        : external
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

      // An untouched block, which the form adds and the applicant never
      // filled in. Security is optional, so an empty one is skipped rather
      // than refused.
      if (
        text(item, 'itemName') === '' &&
        text(item, 'description') === '' &&
        text(item, 'estimatedValue') === '' &&
        text(item, 'receivedOn') === '' &&
        text(item, 'witnessName') === ''
      ) {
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

    /*
      Enough guarantors to be submittable at all.

      `validate_loan_for_approval` is still the authority and still re-checks
      this at the decision, but it runs *after* submission — and an application
      that leaves draft cannot have a guarantor added to it, because
      `loan_guarantors_check_eligibility` refuses the write. So a submission
      with too few guarantors produced a loan that could never be approved and
      could never be corrected, reported as a success. LN260001 is that loan.

      The floor is the stricter of the business's own minimum and the product's,
      which is the same `greatest(...)` the validator computes. A draft is
      exempt: finishing the guarantors later is one of the reasons a draft
      exists.
    */
    if (!draftOnly) {
      const { data: settings } = await supabase
        .from('business_settings')
        .select('min_guarantors_required')
        .eq('id', 1)
        .maybeSingle();

      const required = Math.max(
        Number(settings?.min_guarantors_required ?? 0),
        Number(product.min_guarantors ?? 0),
      );

      if (guarantors.length < required) {
        return {
          ok: false,
          message:
            required === 1
              ? `This loan needs a guarantor and none has been added, so nothing has been saved. Choose one of the borrower's registered guarantors above, or capture the person they have brought. Submitting without one would produce an application that cannot be approved and cannot be changed.`
              : `This loan needs ${String(required)} guarantors and ${
                  guarantors.length === 0
                    ? 'none has'
                    : `only ${String(guarantors.length)} have`
                } been added, so nothing has been saved. Add the rest above, or save it as a draft and finish it on the application page.`,
        };
      }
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

      const kind = text(item, 'kind');
      const external = kind === 'external';
      const fromRegister = kind === 'registered';

      check(
        await (
          fromRegister
            ? attachRegisteredGuarantorAction
            : external
              ? attachExternalGuarantorAction
              : attachClientGuarantorAction
        )(undefined, item),
      );

      if (text(item, 'accepted') === '') continue;

      // Which row the attachment produced. Read back rather than assumed: the
      // undertaking is a signature, and recording one against the wrong
      // guarantor is worse than refusing to record it.
      let query = supabase.from('loan_guarantors').select('id').eq('loan_id', loanId);

      if (fromRegister) {
        query = query.eq('guarantor_id', text(item, 'guarantorId'));
      } else if (external) {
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

    /*
      That the guarantors are actually on the loan, counted in the database.

      Every attachment above returned `ok`, and that used to be the end of it.
      It is not sufficient, for the same reason the submission's own status is
      read back below rather than inferred: a write that changed no row —
      refused by a policy that answers with silence rather than an error, or
      swallowed by an `on conflict` — reports no error, and a screen that said
      "submitted" over a loan with no guarantor on it is precisely the defect
      this file now exists to make impossible.

      So the rows are counted. Fewer than were composed means the application
      is incomplete, and that is said with the loan number and a link, never
      as a success.
    */
    if (guarantors.length > 0) {
      const { count, error: countError } = await supabase
        .from('loan_guarantors')
        .select('id', { count: 'exact', head: true })
        .eq('loan_id', loanId);

      if (countError !== null || count === null || count < guarantors.length) {
        return {
          ok: false,
          loanId,
          status: 'draft',
          message: `The application was saved as a draft and NOT submitted: ${
            countError !== null || count === null
              ? 'the guarantors on it could not be confirmed'
              : `${String(count)} of ${String(guarantors.length)} guarantors were recorded`
          }. Open it below, check the guarantors and submit it again. No guarantor has been invented and none has been reported as signed.`,
        };
      }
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

    /*
      Submitting is not approving, whoever is at the counter.

      This used to approve the loan in the same action when an Owner or a
      Manager submitted it, on the reasoning that they would otherwise submit
      an application and go looking for it again. The cost of that convenience
      is that the business cannot tell, afterwards, that anybody weighed the
      application: the same keystroke made the claim and accepted it, and an
      approval nobody can distinguish from a submission is not a control.

      So the loan waits, and the decision is taken on the loan's Overview,
      against the readiness checks and the figures the approval itself will
      use. An Owner who wants to approve what they have just typed is one
      click away from doing it deliberately.
    */
    return {
      ok: true,
      loanId,
      status: 'pending_approval',
      message: 'The application has been submitted and is awaiting approval.',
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

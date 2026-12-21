/**
 * The supporting-document requirement, said once.
 *
 * ## Why this module exists at all
 *
 * `loan_products.requires_supporting_documents` was enforced in exactly one
 * place — the one-screen application's submit path — and the staged path, the
 * validator and `approve_loan` all ignored it. The fix is migration
 * `20261221000100`, which puts the rule in the database on both the submission
 * and the approval gate, through one function so the two cannot drift.
 *
 * This module is the application-side half of that single source. It exists so
 * that the sentence a staff member reads is the same sentence whichever path
 * refused them, and so that the check in front of the database says what the
 * database is about to say rather than something near enough.
 *
 * **It is not the enforcement.** `loans_guard_transition` refuses the
 * submission and `validate_loan_for_approval` refuses the approval, both
 * before the trusted-path exemption, so `service_role` and a direct UPDATE are
 * bound by them. What this adds is the refusal arriving as a sentence on a
 * form rather than as a raised exception, which is the difference between an
 * officer knowing what to do next and an officer reading a database error.
 *
 * ## What satisfies it
 *
 * One document belonging to the **application** — `loan_guarantor_id is null`.
 * A guarantor's own identification is evidence about the guarantor, is asked
 * for separately and is tested separately by `guarantor_incomplete`; counting
 * it here would let a product that asks for the borrower's ID be satisfied by
 * somebody else's. `loan_documents_guarantor_kinds` makes the column and the
 * kind exactly equivalent, so this agrees with the database by construction.
 *
 * ## Why there is no `server-only` here
 *
 * Nothing in `lib/loans/` carries it — the Server Actions use `'use server'`
 * and the helpers beside them, such as `application-policy.ts`, carry no
 * directive at all. This is one of those helpers: its only callers are
 * `'use server'` modules, which are server-side by construction, and adding
 * the import would break the integration tests that drive those actions
 * directly without proving anything the directive on the callers does not
 * already prove.
 */

import { createSupabaseServerClient } from '@/lib/supabase/server';
import { logger } from '@/lib/logger';

/**
 * The sentence, in one place.
 *
 * Deliberately the same wording as the exception
 * `loans_guard_transition` raises, so a staff member who meets the rule twice
 * — once on the form and once from the database, because somebody else
 * attached the document in between — does not read two different accounts of
 * it. It names the product, says what to attach, says where, and says that
 * nothing is lost, which is the part that stops an officer starting again on a
 * second application. LN260001 is what starting again looks like.
 */
export function supportingDocumentRefusal(productName: string | null): string {
  return `${productName ?? 'This product'} requires a supporting document and this application has none. Attach one on the Documents tab — the borrower's National ID is the usual one — and submit again. The application stays as a draft in the meantime, and nothing entered on it is lost.`;
}

/**
 * The same rule, said to somebody whose application does not exist yet.
 *
 * The one-screen form is refused *before the first write*, so there is no
 * Documents tab to send them to and no draft to reassure them about — the
 * sentence above would be describing a loan that is not there. What this says
 * instead is the thing that is true on that screen: the file field is on the
 * form in front of them, and they may save the work as a draft and come back
 * with the document rather than lose it.
 *
 * Both controls are named as the screen names them. The first draft of this
 * sentence said "Start application", which is the button on the *staged*
 * registration form in `loan-form.tsx`; this screen's two buttons are
 * "Submit for approval" and "Save draft". A refusal that names a control the
 * reader cannot see is worse than one that names none, because they go
 * looking for it.
 */
export function supportingDocumentRefusalOnOnePageForm(
  productName: string | null,
): string {
  return `${productName ?? 'This product'} requires a supporting document. Attach one under Supporting information, in the Supporting document field — the borrower's National ID is the usual one — and submit again. Nothing has been saved. If the document is not to hand, "Save draft" keeps everything entered here, gives the application its number, and the document can be filed against it afterwards.`;
}

/**
 * Whether this loan already satisfies its product's requirement.
 *
 * Mirrors `public.loan_supporting_documents_satisfied`, which is the one that
 * counts, and is checked against it by a database test rather than by reading
 * the two side by side.
 *
 * Returns the refusal sentence, or `null` when there is nothing to refuse —
 * including when the product asks for no document, which is most products on
 * most days.
 *
 * ## Why an unreadable product is not a refusal
 *
 * Same reasoning as `refuseUnpermittedRate`: where the product or the
 * documents cannot be read, this says nothing and lets the database speak. A
 * check meant to produce a better sentence must not become a second way for a
 * submission to fail, and the gate behind it is not optional — it will refuse
 * on its own if the requirement really is unmet.
 */
export async function refuseMissingSupportingDocument(
  loanId: string,
): Promise<string | null> {
  const supabase = await createSupabaseServerClient();

  const { data: loan, error: loanError } = await supabase
    .from('loans')
    .select('loan_product_id')
    .eq('id', loanId)
    .maybeSingle();

  if (loanError !== null || loan?.loan_product_id == null) return null;

  const { data: product, error: productError } = await supabase
    .from('loan_product_catalogue')
    .select('name, requires_supporting_documents')
    .eq('product_id', loan.loan_product_id)
    .maybeSingle();

  if (productError !== null || product === null) return null;
  if (product.requires_supporting_documents !== true) return null;

  // `head: true` with an exact count: the rows themselves are not wanted, only
  // whether there is one, and a document row carries a storage path that has
  // no business being read to answer a yes-or-no question.
  const { count, error: documentError } = await supabase
    .from('loan_documents')
    .select('id', { count: 'exact', head: true })
    .eq('loan_id', loanId)
    .is('loan_guarantor_id', null);

  if (documentError !== null) {
    logger.warn('Could not count the documents on a loan.', {
      loanId,
      code: documentError.code,
    });
    return null;
  }

  if ((count ?? 0) > 0) return null;

  return supportingDocumentRefusal(String(product.name));
}

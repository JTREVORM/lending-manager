/**
 * The check that puts a sentence in front of the database rule.
 *
 * Migration `20261221000100` is the enforcement: `loans_guard_transition`
 * refuses a submission without the document a product asks for, and
 * `validate_loan_for_approval` refuses the approval. Both sit before the
 * trusted-path exemption, so neither `service_role` nor a direct UPDATE gets
 * past them, and the database tests in `tests/db/supporting-documents.test.ts`
 * are what prove that.
 *
 * What this file is about is the other half: `refuseMissingSupportingDocument`
 * runs in `submitLoanAction` ahead of the write, so a staff member meets the
 * rule as a sentence on a form rather than as a raised exception. Two things
 * matter about such a check and both are asserted here —
 *
 *   - **it must agree with the database**, in particular about what counts: a
 *     guarantor's own photograph is not the borrower's evidence, which is the
 *     distinction the Documents panel used to get wrong, and
 *   - **it must never become a second way to fail**. Where the product or the
 *     documents cannot be read it says nothing and lets the gate behind it
 *     speak, the same reading `refuseUnpermittedRate` takes. A check that
 *     exists to produce a better message has no business refusing a submission
 *     the database would have allowed.
 *
 * Supabase is mocked as a shape rather than a server. The filters are what the
 * assertions are about, so the mock records them instead of ignoring them.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  loan: vi.fn(),
  product: vi.fn(),
  documents: vi.fn(),
  warn: vi.fn(),
}));

/** Every `.eq` / `.is` filter the module applied, by table. */
const filters: Record<string, [string, unknown][]> = {};
/** The options passed to `.select` on `loan_documents`. */
let documentSelect: { readonly count?: string; readonly head?: boolean } | undefined;

vi.mock('@/lib/logger', () => ({
  logger: { warn: mocks.warn, error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: () =>
    Promise.resolve({
      from: (table: string) => {
        filters[table] ??= [];

        const query = {
          select: (
            _columns?: string,
            options?: { readonly count?: string; readonly head?: boolean },
          ) => {
            if (table === 'loan_documents') documentSelect = options;
            return query;
          },
          eq: (column: string, value: unknown) => {
            filters[table]?.push([column, value]);
            return query;
          },
          is: (column: string, value: unknown) => {
            filters[table]?.push([column, value]);
            return query;
          },
          maybeSingle: (): unknown =>
            table === 'loans' ? mocks.loan() : mocks.product(),
          // The document read is awaited directly rather than through
          // `maybeSingle`, because it asks for a count and not for rows — so
          // the query object has to be a thenable, which is what the real
          // builder is.
          then: (resolve: (value: unknown) => unknown) =>
            Promise.resolve(mocks.documents()).then(resolve),
        };

        return query;
      },
    }),
}));

const {
  refuseMissingSupportingDocument,
  supportingDocumentRefusal,
  supportingDocumentRefusalOnOnePageForm,
} = await import('@/lib/loans/supporting-documents');

const LOAN_ID = '3f1c9d2a-7b4e-4c8f-9a1d-2e5b6c7d8e9f';
const PRODUCT_ID = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

/** The loan's own row, pointing at a product. */
function loanRow() {
  return { data: { loan_product_id: PRODUCT_ID }, error: null };
}

function productRow(requires: boolean, name = 'Business Loans') {
  return { data: { name, requires_supporting_documents: requires }, error: null };
}

function documentCount(count: number) {
  return { data: null, count, error: null };
}

beforeEach(() => {
  vi.clearAllMocks();
  for (const key of Object.keys(filters)) delete filters[key];
  documentSelect = undefined;
});

describe('the supporting document a product asks for', () => {
  it('refuses a submission when the product asks and nothing is filed', async () => {
    mocks.loan.mockResolvedValue(loanRow());
    mocks.product.mockResolvedValue(productRow(true));
    mocks.documents.mockResolvedValue(documentCount(0));

    const refusal = await refuseMissingSupportingDocument(LOAN_ID);

    expect(refusal).toBe(supportingDocumentRefusal('Business Loans'));
    // The product by name, where to go, what to attach, and that the work is
    // not lost — which is the question an officer whose submission was just
    // refused actually has, and the one LN260001 answered badly.
    expect(refusal).toMatch(/^Business Loans requires a supporting document/);
    expect(refusal).toMatch(/Documents tab/);
    expect(refusal).toMatch(/National ID/);
    expect(refusal).toMatch(/nothing entered on it is lost/);
  });

  it('says nothing when a document is filed', async () => {
    mocks.loan.mockResolvedValue(loanRow());
    mocks.product.mockResolvedValue(productRow(true));
    mocks.documents.mockResolvedValue(documentCount(1));

    expect(await refuseMissingSupportingDocument(LOAN_ID)).toBeNull();
  });

  it('says nothing when the product asks for no document', async () => {
    mocks.loan.mockResolvedValue(loanRow());
    mocks.product.mockResolvedValue(productRow(false, 'Quick Loans'));
    mocks.documents.mockResolvedValue(documentCount(0));

    // Optional stays optional, and the documents are not even read: two of the
    // six products ask for nothing and most submissions are of those.
    expect(await refuseMissingSupportingDocument(LOAN_ID)).toBeNull();
    expect(mocks.documents).not.toHaveBeenCalled();
  });

  it("counts the application's documents and not a guarantor's", async () => {
    mocks.loan.mockResolvedValue(loanRow());
    mocks.product.mockResolvedValue(productRow(true));
    mocks.documents.mockResolvedValue(documentCount(0));

    await refuseMissingSupportingDocument(LOAN_ID);

    // The filter is the rule. `public.loan_supporting_documents_satisfied`
    // counts `loan_guarantor_id is null`, so this counts the same thing — a
    // guarantor's identification is evidence about the guarantor, is asked for
    // by its own rule, and must not satisfy a requirement made of the
    // borrower. Asserted on the filter rather than on a result, because a
    // result can be right by accident.
    expect(filters.loan_documents).toEqual([
      ['loan_id', LOAN_ID],
      ['loan_guarantor_id', null],
    ]);
  });

  it('asks for a count and not for the rows', async () => {
    mocks.loan.mockResolvedValue(loanRow());
    mocks.product.mockResolvedValue(productRow(true));
    mocks.documents.mockResolvedValue(documentCount(0));

    await refuseMissingSupportingDocument(LOAN_ID);

    // A document row carries a storage path, and a storage path is the thing
    // a signed URL is minted from. Nothing here needs one to answer a
    // yes-or-no question.
    expect(documentSelect).toEqual({ count: 'exact', head: true });
  });

  it('reads the product named on the loan', async () => {
    mocks.loan.mockResolvedValue(loanRow());
    mocks.product.mockResolvedValue(productRow(true));
    mocks.documents.mockResolvedValue(documentCount(0));

    await refuseMissingSupportingDocument(LOAN_ID);

    expect(filters.loans).toEqual([['id', LOAN_ID]]);
    expect(filters.loan_product_catalogue).toEqual([['product_id', PRODUCT_ID]]);
  });

  // -------------------------------------------------------------------------
  // It must not become a second way to fail
  // -------------------------------------------------------------------------

  it('says nothing when the loan cannot be read', async () => {
    mocks.loan.mockResolvedValue({ data: null, error: { code: 'PGRST116' } });

    // The gate behind this is not optional: if the requirement really is
    // unmet, `loans_guard_transition` refuses the submission in its own words.
    // What a failed read here must never do is refuse a submission the
    // database would have allowed.
    expect(await refuseMissingSupportingDocument(LOAN_ID)).toBeNull();
  });

  it('says nothing when the product cannot be read', async () => {
    mocks.loan.mockResolvedValue(loanRow());
    mocks.product.mockResolvedValue({ data: null, error: { code: '42501' } });

    expect(await refuseMissingSupportingDocument(LOAN_ID)).toBeNull();
  });

  it('says nothing, and logs, when the documents cannot be counted', async () => {
    mocks.loan.mockResolvedValue(loanRow());
    mocks.product.mockResolvedValue(productRow(true));
    mocks.documents.mockResolvedValue({
      data: null,
      count: null,
      error: { code: '42501' },
    });

    expect(await refuseMissingSupportingDocument(LOAN_ID)).toBeNull();
    // Silent to the officer, not silent to the operator: a select policy that
    // has started refusing this read is worth knowing about, and the officer
    // is about to be told by the database anyway.
    expect(mocks.warn).toHaveBeenCalledWith(
      'Could not count the documents on a loan.',
      expect.objectContaining({ loanId: LOAN_ID }),
    );
  });

  it('says nothing when the loan names no product', async () => {
    mocks.loan.mockResolvedValue({ data: { loan_product_id: null }, error: null });

    // `loans.loan_product_id` is NOT NULL and `loans_stamp_product` fills it
    // with the default, so this is unreachable through the application — and
    // the database helper coalesces the same way, answering "satisfied" for a
    // loan with no product rather than refusing one.
    expect(await refuseMissingSupportingDocument(LOAN_ID)).toBeNull();
  });

  // -------------------------------------------------------------------------
  // The wording, said once
  // -------------------------------------------------------------------------

  it('falls back to a product name it does not have', () => {
    expect(supportingDocumentRefusal(null)).toMatch(
      /^This product requires a supporting document/,
    );
    expect(supportingDocumentRefusalOnOnePageForm(null)).toMatch(
      /^This product requires a supporting document/,
    );
  });
});

/**
 * Does the refusal name controls the reader can actually see?
 *
 * It did not. The one-screen form's refusal told the reader that
 * "Start application" would save their work as a draft — and
 * "Start application" is the button on the *staged* registration form in
 * `loan-form.tsx`. The one-screen form's two buttons are "Submit for
 * approval" and "Save draft". Somebody following that sentence would have
 * looked for a control that was not there, on the one screen where losing
 * patience means retyping the whole application.
 *
 * Read from the components' own source rather than from a rendered tree: what
 * is being checked is that two strings in two files agree, and rendering the
 * one-screen form would need its products, settings, clients and server
 * actions stood up to prove nothing more. The scrape is narrow — a button
 * label, in the file that owns it — and it fails if either side moves.
 */
describe('the controls a refusal names', () => {
  const ONE_PAGE_FORM = 'components/loans/loan-application-form.tsx';
  const STAGED_FORM = 'components/loans/loan-form.tsx';

  async function source(path: string): Promise<string> {
    const { readFile } = await import('node:fs/promises');
    return readFile(path, 'utf8');
  }

  /**
   * The label of a `<Button>` on that form, as the reader sees it.
   *
   * Either quoted — a label behind a `pending` ternary — or as element text,
   * which JSX indents across lines, so whitespace is collapsed first.
   */
  function hasButtonLabel(code: string, label: string): boolean {
    const flat = code.replace(/\s+/g, ' ');
    return flat.includes(`'${label}'`) || flat.includes(`> ${label} <`);
  }

  it('quotes "Save draft", which is on the screen it is shown on', async () => {
    const refusal = supportingDocumentRefusalOnOnePageForm('Member Loans');

    expect(refusal).toContain('"Save draft"');
    expect(hasButtonLabel(await source(ONE_PAGE_FORM), 'Save draft')).toBe(true);
  });

  it('does not quote "Start application", which is on a different screen', async () => {
    const refusal = supportingDocumentRefusalOnOnePageForm('Member Loans');

    expect(refusal).not.toContain('Start application');
    // The label still exists — on the staged form, where it belongs. If it is
    // ever renamed there, this test says so rather than leaving the comment in
    // `supporting-documents.ts` describing a button nobody has.
    expect(hasButtonLabel(await source(STAGED_FORM), 'Start application')).toBe(true);
  });

  it('sends the reader to the field that takes the document', async () => {
    const refusal = supportingDocumentRefusalOnOnePageForm('Member Loans');
    const code = await source(ONE_PAGE_FORM);

    expect(refusal).toContain('Supporting information');
    expect(refusal).toContain('Supporting document');
    expect(code).toContain('title="Supporting information"');
    expect(code).toContain('label="Supporting document"');
  });

  it('sends the reader to the Documents tab when there is a loan to go to', async () => {
    // The other sentence, for an application that exists. The tab is built
    // from a segment list in the loan's own layout.
    const layout = await source('app/(app)/loans/[loanId]/(detail)/layout.tsx');

    expect(supportingDocumentRefusal('Member Loans')).toContain('Documents tab');
    expect(layout).toContain("segment: 'documents', label: 'Documents'");
  });
});

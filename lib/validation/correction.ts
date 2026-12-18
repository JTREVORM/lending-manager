/**
 * Validation for the Owner's correction workflows.
 *
 * ## Shape here, money there
 *
 * The same division every schema in this directory observes. These refuse
 * what is not a whole number of shillings, a date, an identifier or a reason
 * long enough to be a reason. They do not decide whether the figures may be
 * registered: `take_on_existing_agreement`, `restate_loan_agreement` and
 * `merge_client_records` each re-derive their own rules — the product's rate
 * ceiling, which funding treatment the predecessor's journal permits, whether
 * two records may be merged at all — and each re-checks the capability.
 *
 * Two of the rules below look like business rules and are not. A total that
 * does not equal principal plus interest, and a daily collection larger than
 * the whole loan, are refused here *as well as* there, because they are
 * arithmetic a person can see on the form in front of them: telling somebody
 * at the moment they type it beats telling them when the act is refused. The
 * database's refusal is still the one that counts.
 */

import { z } from 'zod';

import { businessDateSchema, nonEmptyString, uuidSchema } from './common';
import { ugxAmountFromText } from './common';

/**
 * Why a record is being corrected, withdrawn or merged.
 *
 * A length floor for the reason `reversePaymentSchema` has one: this is the
 * only account of why a borrower's agreement changed, and "error" tells
 * whoever reads the file next to nothing. The restatement reason is written
 * onto both loans and into the audit log, so it outlives everybody who was in
 * the room.
 */
const correctionReasonSchema = z
  .string({ error: 'Say why this correction is being made.' })
  .trim()
  .min(
    10,
    'Explain the reason in at least 10 characters — it is recorded permanently against both records.',
  )
  .max(2_000, 'Keep the reason to 2,000 characters or fewer.');

/**
 * Whose cash paid out the principal.
 *
 * The three the database accepts, no more. `opening_position` means the money
 * left before these books opened; `cash_already_paid_out` means it came out
 * of a company account that is on these books, and the till must hold it;
 * `superseded_record` takes the position over from the record being replaced,
 * through the restatement clearing account, and is the only treatment allowed
 * where the predecessor was disbursed by this system — because that cash
 * cannot be paid out twice.
 */
export const fundingTreatmentSchema = z.enum(
  ['opening_position', 'cash_already_paid_out', 'superseded_record'],
  { error: 'Say how the principal was funded.' },
);

export type FundingTreatment = z.infer<typeof fundingTreatmentSchema>;

/**
 * One historical collection, as it was taken.
 *
 * No method: the take-on records these as carried-over openings rather than
 * as receipts at a counter unless the principal itself was a cash movement on
 * these books, and in that case the function chooses the posting. A form that
 * asked for a payment channel would be asking about a drawer that was never
 * opened.
 */
const carriedCollectionSchema = z.object({
  date: businessDateSchema,
  amount: ugxAmountFromText({
    empty: 'Enter the amount collected.',
    malformed:
      'Enter a whole number of shillings, for example 30000 or 30,000. Ugandan shillings have no smaller unit.',
    nonPositive: 'A collection is for an amount greater than zero.',
  }),
});

export type CarriedCollectionInput = z.infer<typeof carriedCollectionSchema>;

/**
 * The collections already taken, as the form carries them.
 *
 * A JSON array in a single hidden field rather than indexed form fields. The
 * list is edited in the browser — rows added and removed — and a posted body
 * of `repayments[3][amount]` would have to be reassembled into an array here,
 * which is a second place for the order to go wrong. The order matters: the
 * database allocates them in the order given.
 */
export const carriedCollectionsSchema = z
  .string()
  .trim()
  .transform((value, ctx) => {
    if (value === '') return [] as CarriedCollectionInput[];

    let parsed: unknown;
    try {
      parsed = JSON.parse(value);
    } catch {
      ctx.addIssue({
        code: 'custom',
        message: 'The list of collections could not be read. Enter them again.',
      });
      return z.NEVER;
    }

    if (!Array.isArray(parsed)) {
      ctx.addIssue({
        code: 'custom',
        message: 'The collections must be a list, even an empty one.',
      });
      return z.NEVER;
    }

    if (parsed.length > 500) {
      ctx.addIssue({
        code: 'custom',
        message:
          'That is more than 500 collections. Register the agreement with its position as an opening figure instead.',
      });
      return z.NEVER;
    }

    const rows: CarriedCollectionInput[] = [];

    for (const [index, row] of parsed.entries()) {
      const one = carriedCollectionSchema.safeParse(row);

      if (!one.success) {
        ctx.addIssue({
          code: 'custom',
          message: `Collection ${String(index + 1)}: ${
            one.error.issues[0]?.message ?? 'is not a date and an amount.'
          }`,
        });
        return z.NEVER;
      }

      rows.push(one.data);
    }

    return rows;
  });

const agreementFigures = {
  sourceReference: nonEmptyString('Source reference', 200),
  clientId: uuidSchema,
  agreementDate: businessDateSchema,
  principal: ugxAmountFromText({
    empty: 'Enter the principal on the agreement.',
    malformed:
      'Enter a whole number of shillings, for example 305200 or 305,200. Ugandan shillings have no smaller unit.',
    nonPositive: 'Enter a principal greater than zero.',
  }),
  agreedInterest: ugxAmountFromText({
    empty: 'Enter the interest on the agreement, or 0.',
    malformed:
      'Enter a whole number of shillings, for example 45800 or 45,800. Ugandan shillings have no smaller unit.',
    nonPositive: 'Interest cannot be negative.',
    allowZero: true,
  }),
  totalRepayment: ugxAmountFromText({
    empty: 'Enter the total repayable on the agreement.',
    malformed:
      'Enter a whole number of shillings, for example 351000 or 351,000. Ugandan shillings have no smaller unit.',
    nonPositive: 'Enter a total greater than zero.',
  }),
  dailyRepayment: ugxAmountFromText({
    empty: 'Enter the daily collection agreed with the borrower.',
    malformed:
      'Enter a whole number of shillings, for example 10000 or 10,000. Ugandan shillings have no smaller unit.',
    nonPositive: 'Enter a daily collection greater than zero.',
  }),
  fundingTreatment: fundingTreatmentSchema,
  fundingAccountId: z
    .union([z.literal(''), uuidSchema])
    .optional()
    .transform((value) => (value === '' || value === undefined ? null : value)),
  repayments: carriedCollectionsSchema,
};

/** The arithmetic a person can see on the form, refused where they can see it. */
function addsUp<
  T extends {
    totalRepayment: number;
    principal: number;
    agreedInterest: number;
    dailyRepayment: number;
  },
>(value: T, ctx: z.RefinementCtx): void {
  if (value.totalRepayment !== value.principal + value.agreedInterest) {
    ctx.addIssue({
      code: 'custom',
      path: ['totalRepayment'],
      message: `The figures do not add up: ${String(value.principal)} principal plus ${String(
        value.agreedInterest,
      )} interest is ${String(value.principal + value.agreedInterest)}.`,
    });
  }

  if (value.dailyRepayment > value.totalRepayment) {
    ctx.addIssue({
      code: 'custom',
      path: ['dailyRepayment'],
      message: 'The daily collection cannot be larger than the whole loan.',
    });
  }
}

/**
 * Registering an existing running loan: an agreement made outside this system
 * that the business is already collecting on.
 */
export const registerExistingLoanSchema = z
  .object({
    ...agreementFigures,
    rateAuthorisation: z
      .string()
      .trim()
      .max(2_000, 'Keep the authorisation to 2,000 characters or fewer.')
      .optional()
      .transform((value) => (value === '' || value === undefined ? null : value)),
  })
  .superRefine(addsUp);

export type RegisterExistingLoanInput = z.infer<typeof registerExistingLoanSchema>;

/**
 * Correcting a misstated agreement: the same registration, plus the record it
 * replaces and why.
 *
 * One schema rather than two, because it is one act in the database. The
 * corrected loan is written first and `restate_loan_agreement` runs as the
 * last thing inside the same transaction, so either both happen or neither
 * does. A form that submitted a withdrawal and then a registration could
 * leave a borrower with no live agreement at all.
 */
export const correctLoanAgreementSchema = z
  .object({
    ...agreementFigures,
    supersedesLoanId: uuidSchema,
    restatementReason: correctionReasonSchema,
    rateAuthorisation: z
      .string()
      .trim()
      .max(2_000, 'Keep the authorisation to 2,000 characters or fewer.')
      .optional()
      .transform((value) => (value === '' || value === undefined ? null : value)),
  })
  .superRefine(addsUp);

export type CorrectLoanAgreementInput = z.infer<typeof correctLoanAgreementSchema>;

/**
 * Withdrawing a record with no replacement.
 *
 * Separate from the correction above because it is a different decision: the
 * agreement was recorded and should never have been, and no corrected version
 * takes its place. The ledger entry is the same either way — the receivable
 * comes off — which is why this is offered at all rather than left as
 * something only a correction can do.
 */
export const withdrawLoanRecordSchema = z.object({
  loanId: uuidSchema,
  reason: correctionReasonSchema,
});

export type WithdrawLoanRecordInput = z.infer<typeof withdrawLoanRecordSchema>;

/**
 * Merging two records of one borrower.
 *
 * Which record is kept is the caller's decision and is deliberately explicit:
 * the merge moves every loan, payment, document and remark onto the kept
 * record and archives the other, and a form that chose for them would make the
 * surviving client number a matter of luck.
 */
export const mergeClientRecordsSchema = z
  .object({
    keepClientId: uuidSchema,
    mergeClientId: uuidSchema,
    reason: correctionReasonSchema,
  })
  .superRefine((value, ctx) => {
    if (value.keepClientId === value.mergeClientId) {
      ctx.addIssue({
        code: 'custom',
        path: ['mergeClientId'],
        message: 'Choose two different records. A record cannot be merged into itself.',
      });
    }
  });

export type MergeClientRecordsInput = z.infer<typeof mergeClientRecordsSchema>;

/**
 * Merging two records of one guarantor.
 *
 * The same decision as the borrower merge above, and explicit for the same
 * reason: the surviving record is the one every loan this person stands
 * behind will name from then on, and the one whose identification and
 * photograph the approval rule is read against.
 */
export const mergeGuarantorRecordsSchema = z
  .object({
    keepGuarantorId: uuidSchema,
    mergeGuarantorId: uuidSchema,
    reason: correctionReasonSchema,
  })
  .superRefine((value, ctx) => {
    if (value.keepGuarantorId === value.mergeGuarantorId) {
      ctx.addIssue({
        code: 'custom',
        path: ['mergeGuarantorId'],
        message: 'Choose two different records. A record cannot be merged into itself.',
      });
    }
  });

export type MergeGuarantorRecordsInput = z.infer<typeof mergeGuarantorRecordsSchema>;

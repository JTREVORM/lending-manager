/**
 * Validation for agency banking.
 *
 * Shape here, policy in the database — the same division the rest of the
 * money layer keeps. Whether a provider is still provisional, whether a till
 * holds enough float, whether a payable would go into net debit, whether the
 * commission supplied matches the provider's configured terms, whether the
 * officer verifying is the one who recorded it: every one of those depends on
 * state that can change between the form rendering and the button being
 * pressed, so checking it here would be checking a stale fact. The Phase
 * 4A–4C functions re-evaluate all of it at the moment of posting, against
 * locked rows, inside the transaction that writes the journal.
 *
 * What this layer refuses is input that could not be right under any state:
 * a blank reason, a negative amount, an identifier that is not one.
 *
 * ## Deliberately absent
 *
 * No schema here carries a commission rate, a transaction limit or an
 * approval threshold. Decision L — whether `requires_approval_above` should
 * gate verification — is unresolved, and a form that offered a threshold
 * would be inventing the policy that decision is waiting on.
 */

import { z } from 'zod';

import {
  basisPointsFromText,
  businessDateSchema,
  isBlank,
  nonEmptyString,
  optionalField,
  optionalString,
  ugxAmountFromText,
  uuidSchema,
} from './common';

import { AGENCY_CUSTOMER_FEE_MODES } from '../domain/agency';

/**
 * A commission rate on a partner's business, as it is typed in.
 *
 * Read through the bare numeric schema until now, which no browser can
 * satisfy: it refused every provider whose terms state a percentage, so no
 * bank or operator earning commission could be registered at all. See
 * `basisPointsFromText`.
 */
const commissionRateSchema = basisPointsFromText({
  empty: 'Enter the rate, or leave it blank if the partner reports its own.',
  malformed:
    'Enter a whole number of basis points, for example 150 for 1.5%. Do not type a percent sign or a decimal.',
});

/** A fixed commission per transaction, in whole shillings. */
const commissionFixedSchema = ugxAmountFromText({
  empty: 'Enter the fee, or leave it blank.',
  malformed: 'Enter a whole number of shillings, for example 500.',
  nonPositive: 'Enter a fee greater than zero, or leave it blank.',
});

/** Money changing hands: never zero, which would be a typo. */
const amountSchema = ugxAmountFromText({
  empty: 'Enter an amount in shillings.',
  malformed: 'Enter a whole number of shillings, with no decimals.',
  nonPositive: 'Enter an amount greater than zero.',
});

/** A customer fee, which may legitimately be nothing. */
const feeSchema = ugxAmountFromText({
  empty: 'Enter a fee, or zero.',
  malformed: 'Enter a whole number of shillings, with no decimals.',
  nonPositive: 'A fee cannot be negative.',
  allowZero: true,
});

/**
 * How that fee crossed the counter — decision OD-5.
 *
 * Optional, and blank is the answer the counter gives most often: a deposit
 * never carries a mode, and a transaction with no fee has nothing to apply one
 * to. `optionalField` is what makes blank expressible at all — the select
 * sends `''` for its "no fee" option, and a bare enum would refuse it as "not
 * a valid mode" against a control the form itself labels as the common case.
 *
 * Which directions may carry a mode is **not** checked here, deliberately.
 * `create_agency_transaction()` owns that rule and refuses a mode on a deposit
 * or a payment in the direction's own words; the form would have to re-derive
 * the service's direction from a list it loaded earlier to ask the same
 * question, and would get a different answer the moment an Owner revises the
 * service while the screen is open. The same division as `branchId` above.
 */
const customerFeeModeSchema = optionalField(
  z.enum(AGENCY_CUSTOMER_FEE_MODES, {
    message: 'Choose how the fee was handled, or choose no fee.',
  }),
);

/** A physical count: an empty drawer is a real and important reading. */
const countSchema = ugxAmountFromText({
  empty: 'Enter what was counted.',
  malformed: 'Enter a whole number of shillings, with no decimals.',
  nonPositive: 'A count cannot be negative.',
  allowZero: true,
});

const reasonSchema = nonEmptyString('Reason', 500);
const referenceSchema = optionalString(120);

/** What the provider's own system called it. Required to record a transaction. */
const providerReferenceSchema = nonEmptyString('Provider reference', 120);

// ---------------------------------------------------------------------------
// Recording and moving a transaction through its lifecycle
// ---------------------------------------------------------------------------

export const recordAgencyTransactionSchema = z
  .object({
    transactionTypeId: uuidSchema,
    principalAmount: amountSchema,
    /**
     * The branch this transaction is recorded at.
     *
     * Optional here and decided by the database, deliberately. An officer
     * assigned to a branch records at it and need send nothing; one who is not
     * — Head Office — must name a branch, and
     * `create_agency_transaction()` refuses the call when they do not. Making
     * it required in this schema would mean the form deciding a rule the
     * database owns, and getting a different answer when the two drift.
     */
    branchId: optionalField(uuidSchema),
    /** Absent for a `cash_payable` provider, which has no till of its own. */
    floatAccountId: optionalField(uuidSchema),
    customerIdentifier: nonEmptyString('Customer identifier', 120),
    customerName: optionalString(160),
    providerReference: providerReferenceSchema,
    customerFee: feeSchema,
    /**
     * Blank on every deposit and on every transaction with no fee. Named only
     * when cash goes out and the business charged for it.
     */
    customerFeeMode: customerFeeModeSchema,
    description: optionalString(500),
    /**
     * The client supplies this so a retry of the same submission cannot post
     * twice. The database enforces it with a unique index; this only carries it.
     */
    idempotencyKey: nonEmptyString('Submission key', 80),
  })
  .superRefine((input, ctx) => {
    /**
     * A mode with nothing to apply it to.
     *
     * The database carries this as a check constraint
     * (`agency_transactions_fee_mode_needs_fee`) and
     * `create_agency_transaction()` raises on it too, so this is not the control
     * — it is the refusal arriving on the field the officer can act on. A
     * constraint violation reaches the counter as "That record could not be
     * saved"; this reaches it as a message under the fee box.
     *
     * Asked with `isBlank` rather than against one spelling of empty: the mode
     * arrives as `undefined` from a unit test, `null` from an action whose
     * `formData.get()` found no control, and `''` from a rendered select left on
     * its first option, and a rule that tested only one of the three would hold
     * here and fail in the browser.
     */
    if (!isBlank(input.customerFeeMode) && input.customerFee === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['customerFee'],
        message:
          'Enter the fee being deducted or collected, or say that there is no fee on this transaction.',
      });
    }
  });
export type RecordAgencyTransactionInput = z.infer<typeof recordAgencyTransactionSchema>;

export const agencyTransactionIdSchema = z.object({
  transactionId: uuidSchema,
});

/**
 * Verification carries the revision the screen was showing.
 *
 * Not a policy check: the database compares it with the row it locks. What
 * this refuses is a form that lost the value, which would otherwise fall back
 * to the weaker no-token path.
 */
export const verifyAgencyTransactionSchema = z.object({
  transactionId: uuidSchema,
  reviewedRevision: z
    .string()
    .trim()
    .min(1, 'Reload the transaction before verifying it.')
    .regex(/^[0-9]+$/, 'Reload the transaction before verifying it.')
    .transform((v) => Number(v))
    .refine((v) => Number.isSafeInteger(v) && v >= 1, {
      message: 'Reload the transaction before verifying it.',
    }),
});

export const agencyTransactionReasonSchema = z.object({
  transactionId: uuidSchema,
  reason: reasonSchema,
});

export const correctReferenceSchema = z.object({
  transactionId: uuidSchema,
  newReference: providerReferenceSchema,
  reason: reasonSchema,
});

export const commissionExceptionSchema = z.object({
  transactionId: uuidSchema,
  reason: reasonSchema,
  /** A statement number, a handset reference, a ticket: something checkable. */
  evidence: nonEmptyString('External evidence', 200),
  /**
   * The figure the Owner is authorising.
   *
   * Required by the interface, because the counter supplies none: the
   * standard form has no commission field, so without this the owner-only
   * workflow would have no figure to authorise. Zero is a legitimate answer -
   * "we agreed nothing on this one" is a real decision - so it is allowed
   * here and the database refuses it only if it equals what the terms
   * already produce.
   */
  proposedAmount: ugxAmountFromText({
    empty: 'Enter the commission being authorised.',
    malformed: 'Enter a whole number of shillings, with no decimals.',
    nonPositive: 'A commission cannot be negative.',
    allowZero: true,
  }),
});

// ---------------------------------------------------------------------------
// Settlement, remittance and replenishment
// ---------------------------------------------------------------------------

export const commissionSettlementSchema = z.object({
  providerId: uuidSchema,
  branchId: uuidSchema,
  amount: amountSchema,
  settlementAccountId: uuidSchema,
  statementRef: referenceSchema,
  settlementDate: optionalField(businessDateSchema),
});

export const payableSettlementSchema = z.object({
  providerId: uuidSchema,
  branchId: uuidSchema,
  amount: amountSchema,
  cashAccountId: uuidSchema,
  receiptRef: referenceSchema,
  settlementDate: optionalField(businessDateSchema),
});

export const settlementReversalSchema = z.object({
  settlementId: uuidSchema,
  reason: reasonSchema,
});

export const floatReplenishmentSchema = z.object({
  floatAccountId: uuidSchema,
  amount: amountSchema,
  fundingAccountId: uuidSchema,
  reference: referenceSchema,
  replenishmentDate: optionalField(businessDateSchema),
});

// ---------------------------------------------------------------------------
// Reconciliation
// ---------------------------------------------------------------------------

export const cashCountSchema = z.object({
  cashAccountId: uuidSchema,
  physicalCount: countSchema,
  reconciliationDate: optionalField(businessDateSchema),
  notes: optionalString(500),
});

export const floatStatementSchema = z.object({
  floatAccountId: uuidSchema,
  statementBalance: countSchema,
  statementRef: referenceSchema,
  reconciliationDate: optionalField(businessDateSchema),
  notes: optionalString(500),
});

/**
 * Approving a count.
 *
 * `adjust` is explicit and defaults to off. A difference never writes itself
 * into the ledger: an unexplained variance is a real outcome and stays on the
 * record as one. When it is on, the reason is required — and
 * `agency:variance_adjustment` is checked by the database, not here.
 */
export const reconciliationApprovalSchema = z
  .object({
    reconciliationId: uuidSchema,
    adjust: z.coerce.boolean().default(false),
    reason: optionalString(500),
  })
  .refine((value) => !value.adjust || (value.reason ?? '').trim() !== '', {
    message: 'Say why the difference is being written off.',
    path: ['reason'],
  });

// ---------------------------------------------------------------------------
// Phase 4E — Mobile Money
//
// The same division as above: shape here, policy in the database. Whether a
// line holds enough float to sell, whether a period overlaps one already
// reconciled, whether the verifier is the person who recorded it, whether a
// line can be closed — every one of those depends on state that can change
// between the form rendering and the button being pressed.
//
// Two shapes deserve a note.
//
// A float trade's fields depend on its kind, and the schema does **not**
// enforce that dependency: `record_agency_float_trade()` does, with messages
// that name the kind. Encoding it twice would mean two sets of words for one
// rule, and the database's set is the one that cannot be bypassed.
//
// A sale's fee allows zero, and that is the point of decision OD-6: "sell
// without fee" is a stated zero rather than a blank, so a cashier who leaves
// the field empty is asked rather than assumed about.
// ---------------------------------------------------------------------------

/** What was actually paid for float, which may differ from its face value. */
const paidSchema = ugxAmountFromText({
  empty: 'Enter what was paid for the float.',
  malformed: 'Enter a whole number of shillings, with no decimals.',
  nonPositive: 'Enter an amount greater than zero.',
});

export const floatTradeSchema = z.object({
  kind: z.enum(['purchase', 'sale', 'transfer']),
  floatAccountId: uuidSchema,
  floatAmount: amountSchema,
  reference: providerReferenceSchema,
  counterFloatAccountId: optionalField(uuidSchema),
  settlementAccountId: optionalField(uuidSchema),
  cashAmount: optionalField(paidSchema),
  feeAmount: optionalField(feeSchema),
  sourceKind: optionalField(
    z.enum(['provider_service_centre', 'external_agent', 'bank', 'cash']),
  ),
  counterpartyName: optionalString(160),
  tradeDate: optionalField(businessDateSchema),
  notes: optionalString(500),
});

export const floatTradeVerificationSchema = z.object({
  tradeId: uuidSchema,
  /**
   * The revision the officer was shown. Optional so a caller that cannot
   * supply one still works, and sent by every screen, because a verifier who
   * posts figures they never saw is the thing it prevents.
   */
  expectedRevision: optionalField(z.coerce.number().int().positive()),
});

export const floatTradeReasonSchema = z.object({
  tradeId: uuidSchema,
  reason: reasonSchema,
});

export const commissionPayoutSchema = z.object({
  floatAccountId: uuidSchema,
  amount: amountSchema,
  /** Required, not optional: without it the duplicate index has nothing to bite on. */
  providerReference: providerReferenceSchema,
  payoutDate: optionalField(businessDateSchema),
  notes: optionalString(500),
});

export const commissionRecoverySchema = z.object({
  floatAccountId: uuidSchema,
  amount: amountSchema,
  method: z.enum(['float_deduction', 'commission_offset']),
  providerReference: providerReferenceSchema,
  recoveryDate: optionalField(businessDateSchema),
  notes: optionalString(500),
});

export const commissionReconciliationSchema = z.object({
  floatAccountId: uuidSchema,
  /** The provider's own statement dates, copied off the statement. */
  periodStart: businessDateSchema,
  periodEnd: businessDateSchema,
  /** A statement showing no commission is a real reading, so zero is allowed. */
  providerReportedCommission: countSchema,
  statementRef: providerReferenceSchema,
  notes: optionalString(500),
});

export const commissionReconciliationDecisionSchema = z.object({
  reconciliationId: uuidSchema,
  notes: optionalString(500),
});

const tillNameSchema = z
  .string()
  .trim()
  .min(1, 'Enter a till name.')
  .max(31, 'A till name is at most 31 characters.')
  .regex(
    /^[a-z0-9][a-z0-9_-]*$/,
    'A till name is lower-case letters, digits, hyphens and underscores.',
  );

const msisdnSchema = z
  .string()
  .trim()
  .regex(/^\+256[0-9]{9}$/, 'Enter a Ugandan mobile number, as +256700000000.');

export const agentLineRegistrationSchema = z.object({
  providerId: uuidSchema,
  branchId: uuidSchema,
  tillName: tillNameSchema,
  label: optionalString(80),
  lineMsisdn: optionalField(msisdnSchema),
  agentCode: optionalString(40),
  /**
   * Where the money is owed, for a partner that advances no float.
   *
   * `register_agency_agent_line()` has always taken it and refuses a
   * cash-payable provider's account without it — "with no float account that
   * is the only record of where the money is owed". The Phase 6 form on
   * `/agency/providers` carries it; this schema, which backs each module's own
   * registration entry, did not, so Agent Banking's entry could not open an
   * account for a cash-payable bank at all. Phase 7 browser acceptance of
   * §11.3 found that: optional here, because whether it is required is the
   * provider's float model and the database decides it.
   */
  bankAccountNumber: optionalString(40),
  openedOn: optionalField(businessDateSchema),
  notes: optionalString(500),
});

export const agentLineUpdateSchema = z.object({
  floatAccountId: uuidSchema,
  label: optionalString(80),
  lineMsisdn: optionalField(msisdnSchema),
  agentCode: optionalString(40),
  notes: optionalString(500),
});

export const agentLineSuspensionSchema = z.object({
  floatAccountId: uuidSchema,
  suspended: z
    .union([z.literal('true'), z.literal('false')])
    .transform((v) => v === 'true'),
  reason: reasonSchema,
});

export const agentLineClosureSchema = z.object({
  floatAccountId: uuidSchema,
  reason: reasonSchema,
  closedOn: optionalField(businessDateSchema),
});

/**
 * Registering a service a provider offers — Phase 7, §5 and §11.8.
 *
 * The gap this fills: before Phase 7 a service was a row only a migration
 * could write, so a provider the Owner registered had no services and no way
 * to acquire any. §1 rules that out — "without developer intervention or
 * per-provider migrations" — and §5 lists transaction types among what
 * provider and service management must cover.
 *
 * What is deliberately absent: any account, any ledger code, any formula. A
 * service carries none and never did; the direction is what selects the
 * journal, and the database refuses a direction the provider's category does
 * not allow. §5: "Do not allow arbitrary journal formulas or unrestricted
 * account mappings that could corrupt the ledger."
 */
export const serviceRegistrationSchema = z.object({
  providerId: uuidSchema,
  /**
   * Upper case, which is the column's own CHECK. Upper-cased here rather than
   * refused, because a code is a label the Owner types and `water_bill` means
   * what `WATER_BILL` means — the same decision `registryCodeSchema` takes in
   * the opposite direction for the lower-case registries.
   */
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(
      /^[A-Z0-9_]{2,32}$/,
      'A code is 2 to 32 characters: letters, digits and underscores.',
    ),
  name: nonEmptyString('Name', 80),
  direction: z.enum(['deposit', 'withdrawal', 'payment', 'transfer']),
  /**
   * What the cashier must be asked for. §11.9's dynamic required fields: the
   * recording form renders these three from the service's own row, so a
   * utility that needs a meter number asks for one without any screen naming
   * that utility.
   */
  requiresMeterNumber: z.boolean(),
  requiresAccountNumber: z.boolean(),
  requiresCustomerName: z.boolean(),
  /** Optional: left unset it means nobody has decided, not "no limit". */
  maxSingleTransaction: optionalField(amountSchema),
  reason: optionalString(500),
});

export type ServiceRegistrationInput = z.infer<typeof serviceRegistrationSchema>;

/**
 * Revising one.
 *
 * Not the code, which every transaction recorded through it cites, and not
 * the direction, which decides the journal those transactions were posted by:
 * changing it would make the history say a payment had been a withdrawal. A
 * different direction is a different service.
 */
export const serviceRevisionSchema = z.object({
  transactionTypeId: uuidSchema,
  name: optionalString(80),
  // Optional, and absent means "leave it": the three-state answer a revision
  // form needs, which `revise_agency_transaction_type` reads a null as. A
  // checkbox cannot express it — an unticked box and an absent field both
  // arrive as nothing — so the form sends a select and this takes a boolean
  // or nothing at all.
  requiresMeterNumber: optionalField(z.boolean()),
  requiresAccountNumber: optionalField(z.boolean()),
  requiresCustomerName: optionalField(z.boolean()),
  reason: optionalString(500),
});

export type ServiceRevisionInput = z.infer<typeof serviceRevisionSchema>;

/** Retiring a service, or bringing one back. The reason is required. */
export const serviceStateSchema = z.object({
  transactionTypeId: uuidSchema,
  isActive: z
    .union([z.literal('true'), z.literal('false')])
    .transform((value) => value === 'true'),
  reason: reasonSchema,
});

export type ServiceStateInput = z.infer<typeof serviceStateSchema>;

/**
 * Renaming a provider.
 *
 * §8 and §11.20. The code is not here and never will be: it is what every
 * posted transaction resolves this partner by, and the reason a rename is
 * safe at all is that it cannot reach it.
 */
export const providerRenameSchema = z.object({
  providerId: uuidSchema,
  name: nonEmptyString('Name', 120),
  reason: optionalString(500),
});

export type ProviderRenameInput = z.infer<typeof providerRenameSchema>;

export const serviceLimitSchema = z.object({
  transactionTypeId: uuidSchema,
  /** A ceiling of zero is refused by the database: it means "nothing may be transacted". */
  maxSingleTransaction: amountSchema,
  reason: optionalString(500),
});

export const commissionSourceSchema = z.object({
  providerId: uuidSchema,
  source: z.enum(['configured', 'reported']),
  reason: optionalString(500),
});

// ---------------------------------------------------------------------------
// Cash banking — the Agency redesign, client Rule 5
// ---------------------------------------------------------------------------

/**
 * Recording an agent's deposit of collected cash into a company bank account.
 *
 * `bankAccountId` is required and `cashAccountId` is deliberately absent: the
 * branch has exactly one cash-at-hand wallet and the database looks it up, so
 * a form that could name it could name another branch's.
 *
 * The charge is optional and defaults to zero, which is the ordinary case. It
 * is validated here only for shape — that it is a whole non-negative number;
 * whether it is below the amount is checked by the database, against the
 * amount it has, because a cross-field rule checked here would be checked
 * again there anyway and the second answer is the one that decides.
 */
export const cashBankingSchema = z.object({
  bankAccountId: uuidSchema,
  amount: amountSchema,
  depositReference: nonEmptyString('Bank deposit reference', 64),
  /**
   * Who physically carried the cash. Optional: the database defaults it to
   * the person recording, which is the common case, and naming somebody else
   * is what makes a supervisor-recorded banking accountable to the cashier
   * who did it.
   */
  bankedBy: optionalField(uuidSchema),
  charge: optionalField(feeSchema),
  bankingDate: optionalField(businessDateSchema),
  evidenceNote: optionalString(500),
  notes: optionalString(500),
  /** Head Office names the branch; a branch officer's own is used. */
  branchId: optionalField(uuidSchema),
});
export type CashBankingInput = z.infer<typeof cashBankingSchema>;

/**
 * Verification carries the revision the screen was showing, for the reason
 * `verifyAgencyTransactionSchema` gives: the database compares it against the
 * row it locks, and what this refuses is a form that lost the value and would
 * otherwise fall back to the weaker no-token path.
 */
export const cashBankingVerificationSchema = z.object({
  bankingId: uuidSchema,
  reviewedRevision: z
    .string()
    .trim()
    .min(1, 'Reload the cash banking before posting it.')
    .regex(/^[0-9]+$/, 'Reload the cash banking before posting it.')
    .transform((v) => Number(v))
    .refine((v) => Number.isSafeInteger(v) && v >= 1, {
      message: 'Reload the cash banking before posting it.',
    }),
});

/** Rejecting or reversing one: both need a reason, and say so. */
export const cashBankingReasonSchema = z.object({
  bankingId: uuidSchema,
  reason: reasonSchema,
});

// ---------------------------------------------------------------------------
// The agent-account roster — the Agency redesign, client Rule 6
// ---------------------------------------------------------------------------

/**
 * Putting an employee on an account's roster.
 *
 * Both fields are required and there is no branch field: the account names its
 * own branch, and `assign_agency_account_staff()` refuses an employee whose
 * branch is not that one. A form that could name a branch could name the wrong
 * one, and the answer that decides is the database's either way.
 *
 * `notes` is where the authorisation gets its paper trail — the mandate
 * reference, the board minute, whatever the bank asked for. Optional, because
 * an assignment made by an Owner is already attributed to the Owner.
 */
export const agencyAccountStaffSchema = z.object({
  floatAccountId: uuidSchema,
  profileId: uuidSchema,
  notes: optionalString(500),
});
export type AgencyAccountStaffInput = z.infer<typeof agencyAccountStaffSchema>;

/**
 * Taking one off it. The reason is required, unlike on an assignment: an
 * assignment is self-explanatory, a withdrawal is the thing somebody will ask
 * about later — a transfer, a suspension, a resignation, a bank revoking a
 * mandate — and the roster keeps the row rather than deleting it precisely so
 * that question has an answer.
 */
export const agencyAccountStaffRevocationSchema = z.object({
  floatAccountId: uuidSchema,
  profileId: uuidSchema,
  reason: reasonSchema,
});

// ---------------------------------------------------------------------------
// Correcting a provisional provider's float model — the Owner's decision 1
// ---------------------------------------------------------------------------

/**
 * Moving a provider between the two float models.
 *
 * `payableAccountId` is optional *here* and required by the database when the
 * target is `cash_payable`, which is the one cross-field rule this schema
 * deliberately does not check. The reason is the same as the cash banking
 * charge: the database checks it against the provider it locks, and a provider
 * can stop being provisional between this screen loading and the click.
 *
 * The reason is required. Every other guard on this function is structural —
 * provisional, no posted history, no float, no payable outstanding — so by the
 * time one gets here the database has stopped asking whether the change is
 * safe and the only open question is why somebody made it.
 */
export const agencyProviderFloatModelSchema = z.object({
  providerId: uuidSchema,
  floatModel: z.enum(['provider_float', 'cash_payable']),
  payableAccountId: optionalField(uuidSchema),
  reason: reasonSchema,
});
export type AgencyProviderFloatModelInput = z.infer<
  typeof agencyProviderFloatModelSchema
>;

// ===========================================================================
// Operational tasks 1, 2 and 5 — registering a partner and bringing it live
//
// Shape only, as everywhere else here. Whether a provider's terms are already
// approved, whether a facility is smaller than the float held, whether the
// person pressing the button is the one who registered the partner: all of
// that is state the database re-reads under lock, and all of it can change
// between this form rendering and the click.
//
// One thing did change in this file's own terms. Its header said no schema
// here carries an approval threshold, because "Decision L — whether
// `requires_approval_above` should gate verification — is unresolved". It is
// resolved: operational task 5 enforces it, and `serviceThresholdSchema`
// below is the form that sets it.
// ===========================================================================

/**
 * A provider category, by its stable code.
 *
 * ## Why this is no longer an enum
 *
 * Until Phase 7 it was `z.enum([...])` over the seven codes the chart of
 * accounts was organised by, and that enum was F16's third copy of the list —
 * after the `CHECK` constraint on `agency_service_providers.category` and the
 * `CASE` in `agency_category_income_code()`. The Owner can now register a
 * category without a migration, and a form that validated against the
 * compiled-in seven would have refused the eighth before the database ever
 * saw it: the Owner would register "Insurance premiums", open the provider
 * form, and be told their own category is not a valid option.
 *
 * So what is checked here is what a code *is* — the same shape the table's own
 * `CHECK` enforces — and what codes *exist* is checked where the answer is
 * current, by the foreign key and by the registry lookup inside
 * `register_agency_provider()`, whose refusal names the configured active
 * codes rather than seven compiled-in ones.
 *
 * This is not a weakening. An unknown code was refused before and is refused
 * now; the difference is that the refusal comes from the register rather than
 * from a list that goes stale the moment a category is added.
 */
export const agencyProviderCategorySchema = z
  .string()
  .trim()
  .min(2, 'Choose a category.')
  .max(32, 'Use at most 32 characters.')
  .regex(
    /^[a-z][a-z0-9_]{1,31}$/,
    'A category code is lower-case letters, digits and underscores, starting with a letter.',
  );

/** The two Agency modules, and nothing else. Exactly the column's `CHECK`. */
export const agencyModuleSchema = z.enum(['banking', 'mobile_money']);

/** An income account a category's commission may be recognised in: 45xx. */
const categoryIncomeAccountSchema = z
  .string()
  .trim()
  .regex(/^45[0-9]{2}$/, 'Choose an agency commission income account (4500-4599).');

/** A liability a category's provider may be owed on: 22xx. */
const categoryPayableAccountSchema = z
  .string()
  .trim()
  .regex(/^22[0-9]{2}$/, 'Choose an agency payable account (2200-2299).');

/**
 * The directions a category's services may be configured for.
 *
 * A category admitting no direction could hold a provider with no service
 * that could ever be posted, so at least one is required. The four values are
 * the posting engine's own, and a fifth cannot be invented here any more than
 * it can in the table: the engine has a branch for each of these and none for
 * anything else.
 */
const categoryDirectionsSchema = z
  .array(z.enum(['deposit', 'withdrawal', 'payment', 'transfer']))
  .min(1, 'Choose at least one transaction direction.');

/**
 * Registering a provider category — F16, and the Owner's alone.
 *
 * The accounts are chosen rather than derived, because a category *is* the
 * mapping: before Phase 7 the seven mappings lived in a `CASE` statement and
 * an eighth meant a migration. What stops an arbitrary choice from corrupting
 * the ledger is not this schema but `agency_provider_category_accounts_guard()`,
 * which refuses an income account that is not an active, postable income
 * account with no cash kind, and a payable that is not an active, postable
 * liability with no cash kind. The code ranges here only keep the obvious
 * mistake off the screen.
 */
export const agencyProviderCategoryRegistrationSchema = z.object({
  code: agencyProviderCategorySchema,
  name: nonEmptyString('Name', 120),
  agencyModule: agencyModuleSchema,
  incomeAccountCode: categoryIncomeAccountSchema,
  payableAccountCode: categoryPayableAccountSchema,
  description: optionalString(500),
  allowsProviderFloat: z.boolean(),
  allowsCashPayable: z.boolean(),
  allowedDirections: categoryDirectionsSchema,
  reason: reasonSchema,
});

/**
 * Revising one.
 *
 * Every field is optional and a blank one means "leave it", which is what
 * `revise_agency_provider_category()` reads a null as. The code is not here
 * at all: a trigger refuses changing it, because historical provider rows
 * cite it and a renamed code would orphan them.
 */
export const agencyProviderCategoryRevisionSchema = z.object({
  code: agencyProviderCategorySchema,
  name: optionalString(120),
  description: optionalString(500),
  agencyModule: optionalField(agencyModuleSchema),
  incomeAccountCode: optionalField(categoryIncomeAccountSchema),
  payableAccountCode: optionalField(categoryPayableAccountSchema),
  allowsProviderFloat: optionalField(z.boolean()),
  allowsCashPayable: optionalField(z.boolean()),
  allowedDirections: optionalField(categoryDirectionsSchema),
  reason: reasonSchema,
});

/** Retiring a category, or bringing a retired one back. */
export const agencyProviderCategoryActivationSchema = z.object({
  code: agencyProviderCategorySchema,
  isActive: z.boolean(),
  reason: reasonSchema,
});

/**
 * Registering a partner.
 *
 * No ledger account is offered. The category decides both accounts, because
 * `agency_provider_accounts_guard()` can catch an income account of the wrong
 * type but cannot catch 4510 Mobile Money Commission on a bank — and a
 * dropdown offering seven valid-looking wrong answers is a defect waiting for
 * a busy afternoon.
 *
 * `commissionRateBps` and `commissionFixed` are both optional because a
 * partner may pay a percentage, a flat fee, both, or — where it reports its
 * own commission — neither. The database refuses the combinations that are
 * contradictory.
 */
export const agencyProviderRegistrationSchema = z
  .object({
    code: z
      .string({ error: 'A short code is required.' })
      .trim()
      .min(2, 'Use at least 2 characters.')
      .max(32, 'Use at most 32 characters.')
      .regex(
        /^[A-Za-z0-9_]+$/,
        'Use letters, digits or underscores only, such as EQUITY or CENTENARY.',
      )
      .transform((value) => value.toUpperCase()),
    name: nonEmptyString('Name', 120),
    category: agencyProviderCategorySchema,
    floatModel: z.enum(['provider_float', 'cash_payable']),
    commissionModel: z.enum(['immediate', 'deferred']),
    commissionSource: z.enum(['configured', 'reported']),
    commissionRateBps: optionalField(commissionRateSchema),
    commissionFixed: optionalField(commissionFixedSchema),
    termsReference: optionalString(120),
  })
  // `isBlank`, not `=== undefined`: a control left empty reaches the schema
  // as `null`, so testing only for `undefined` refused a reported-commission
  // partner whose rate fields were blank — which is the only way they can be.
  .refine(
    (value) =>
      value.commissionSource !== 'reported' ||
      (isBlank(value.commissionRateBps) && isBlank(value.commissionFixed)),
    {
      path: ['commissionRateBps'],
      error:
        'A partner that reports its own commission states no rate here. Clear the rate, or record the terms as configured.',
    },
  );
export type AgencyProviderRegistrationInput = z.infer<
  typeof agencyProviderRegistrationSchema
>;

/** Correcting the proposed terms of a partner nobody has approved yet. */
export const agencyProviderTermsRevisionSchema = z.object({
  providerId: uuidSchema,
  commissionModel: optionalField(z.enum(['immediate', 'deferred'])),
  commissionSource: optionalField(z.enum(['configured', 'reported'])),
  commissionRateBps: optionalField(commissionRateSchema),
  commissionFixed: optionalField(commissionFixedSchema),
  termsReference: optionalString(120),
  clearRate: optionalField(z.union([z.literal('true'), z.literal('false')])),
  clearFixed: optionalField(z.union([z.literal('true'), z.literal('false')])),
});
export type AgencyProviderTermsRevisionInput = z.infer<
  typeof agencyProviderTermsRevisionSchema
>;

/**
 * Approving them.
 *
 * The reference is required here and not merely optional-with-a-default: it
 * is the whole content of the approval. POLYTOS does not hold the signed
 * agreement, so a record that does not say where it is has approved nothing.
 */
export const agencyProviderTermsApprovalSchema = z.object({
  providerId: uuidSchema,
  termsReference: nonEmptyString('Agreement reference', 120),
  note: optionalString(500),
});
export type AgencyProviderTermsApprovalInput = z.infer<
  typeof agencyProviderTermsApprovalSchema
>;

/** The most float a partner has agreed to advance, and the paper saying so. */
export const agencyFloatFacilitySchema = z.object({
  providerId: uuidSchema,
  limit: amountSchema,
  reference: nonEmptyString('Facility reference', 120),
  note: optionalString(500),
});
export type AgencyFloatFacilityInput = z.infer<typeof agencyFloatFacilitySchema>;

/**
 * The amount above which the Owner must verify a service's transactions.
 *
 * Separate from `serviceLimitSchema`, which sets the ceiling above which
 * nothing may be transacted at all. The two answer different questions and
 * the database stores them in different columns.
 */
export const serviceThresholdSchema = z.object({
  transactionTypeId: uuidSchema,
  requiresApprovalAbove: amountSchema,
  reason: optionalString(500),
});
export type ServiceThresholdInput = z.infer<typeof serviceThresholdSchema>;

/** Registering an agent account, on either float model. */
export const agencyAgentAccountSchema = z.object({
  providerId: uuidSchema,
  branchId: uuidSchema,
  tillName: tillNameSchema,
  label: optionalString(80),
  lineMsisdn: optionalField(msisdnSchema),
  agentCode: optionalString(40),
  bankAccountNumber: optionalString(40),
  openedOn: optionalField(businessDateSchema),
  notes: optionalString(500),
});
export type AgencyAgentAccountInput = z.infer<typeof agencyAgentAccountSchema>;

/** Making a partner live, or taking it out of service. */
export const agencyProviderActivationSchema = z.object({
  providerId: uuidSchema,
  authorizationReference: nonEmptyString('Authorization reference', 120),
  note: optionalString(500),
});
export type AgencyProviderActivationInput = z.infer<
  typeof agencyProviderActivationSchema
>;

export const agencyProviderDeactivationSchema = z.object({
  providerId: uuidSchema,
  reason: reasonSchema,
});
export type AgencyProviderDeactivationInput = z.infer<
  typeof agencyProviderDeactivationSchema
>;

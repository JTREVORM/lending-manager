import { z } from 'zod';

import {
  isBlank,
  nonEmptyString,
  optionalField,
  optionalString,
  ugxAmountFromText,
  uuidSchema,
} from '@/lib/validation/common';

/**
 * What the Owner may send to the cash-kind and payment-channel registers.
 *
 * ## Why these schemas check a shape and not a list
 *
 * Phase 7, F17. The point of the registers is that the codes are rows, so a
 * schema that validated against a list of codes would reintroduce exactly
 * what the migration removed, one layer up — and it would be stale the moment
 * the Owner registered a kind. A `z.enum([...])` here would have the Owner
 * register "Safe at head office" and then be told by the channel form that
 * their own kind is not a valid option.
 *
 * So what is checked here is what a code *is* — the same shape the tables'
 * own `CHECK` constraints enforce — and what codes *exist* is checked where
 * the answer is current: by the foreign key, and by the registry lookups
 * inside `register_payment_channel()` and `set_low_balance_threshold()`,
 * whose refusals name the configured codes rather than four compiled-in ones.
 *
 * This is not a weakening. An unknown code was refused before and is refused
 * now; the difference is where the refusal comes from.
 *
 * ## What these schemas deliberately cannot express
 *
 * §5: "Do not allow arbitrary journal formulas or unrestricted account
 * mappings that could corrupt the ledger." Nothing here names a ledger
 * account. A cash kind carries an account-code *prefix*, in the 1000 asset
 * block, and `ensure_branch_cash_account()` mints the account under it; a
 * channel carries a cash kind and nothing else. So a registration cannot aim
 * money at an arbitrary account, and `spendable_at_counter`, `is_system` and
 * `sort_order` are not offered at all — the first because what may be spent
 * at a counter is an accounting judgement rather than a configuration field.
 */

/** The shape of a registry code: exactly `cash_account_kinds_code_shape`. */
const registryCodeSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, 'Use at least 2 characters.')
  .max(32, 'Use at most 32 characters.')
  .regex(
    /^[a-z][a-z0-9_]{1,31}$/,
    'A code is lower-case letters, digits and underscores, starting with a letter.',
  );

/**
 * A cash kind's account-code prefix: `1` and three digits.
 *
 * Exactly `cash_account_kinds_prefix_shape`, and the reason the register
 * cannot aim a cash kind at a liability: 1000-1999 is the asset block of the
 * chart, and `ledger_accounts_cash_is_asset` refuses the rest anyway.
 */
const accountPrefixSchema = z
  .string()
  .trim()
  .regex(
    /^1[0-9]{3}$/,
    'A cash account prefix is 1 followed by three digits, such as 1060. Cash is an asset, so it lives in the 1000 block.',
  );

const reasonSchema = nonEmptyString('Reason', 500);

/**
 * A low-balance floor.
 *
 * Zero is allowed and means something: a floor of zero warns as soon as the
 * account goes negative, which for a till is exactly the right alarm. Blank
 * is handled by the caller, where it means "remove the floor" rather than
 * "zero" — see `lowBalanceThresholdSchema`.
 */
const thresholdAmountSchema = ugxAmountFromText({
  empty: 'Enter the amount, or leave it blank to remove the floor.',
  malformed:
    'Enter a whole number of shillings, for example 500000 or 500,000. Ugandan shillings have no smaller unit.',
  nonPositive: 'A floor cannot be negative.',
  allowZero: true,
});

/** Registering a cash account kind. */
export const cashAccountKindRegistrationSchema = z.object({
  code: registryCodeSchema,
  name: nonEmptyString('Name', 80),
  description: optionalString(500),
  accountCodePrefix: accountPrefixSchema,
  branchProvisioned: z.boolean(),
  singleAccountPerBranch: z.boolean(),
  confirmsReceipts: z.boolean(),
  reason: reasonSchema,
});

/**
 * Revising one.
 *
 * Every field but the code is optional, and a blank one means "leave it",
 * which is what `revise_cash_account_kind()` reads a null as. The code is not
 * revisable: `payment_registry_code_is_stable()` refuses it, because
 * `ledger_accounts.cash_kind` cites it and every historical account row would
 * be orphaned by a rename. The *name* is revisable, which is what renaming a
 * kind means on this screen — the display name changes, the identifier every
 * posted account carries does not.
 *
 * `accountCodePrefix` is absent for the same reason as the code: accounts
 * already minted under the old prefix keep it, so changing it would leave a
 * register that disagreed with the chart about where this kind's accounts
 * live. `branchProvisioned` and `singleAccountPerBranch` are absent because
 * they describe accounts that already exist.
 */
export const cashAccountKindRevisionSchema = z.object({
  code: registryCodeSchema,
  name: optionalString(80),
  description: optionalString(500),
  confirmsReceipts: optionalField(z.boolean()),
  reason: reasonSchema,
});

/** Registering a payment channel. */
export const paymentChannelRegistrationSchema = z.object({
  code: registryCodeSchema,
  name: nonEmptyString('Name', 80),
  description: optionalString(500),
  cashKind: registryCodeSchema,
  requiresExternalReference: z.boolean(),
  reason: reasonSchema,
});

/**
 * Revising one.
 *
 * `cashKind` *is* revisable, unlike a cash kind's prefix, and deliberately:
 * a business that moves its MTN collections from one wallet arrangement to
 * another changes where new receipts land. What it does not change is where
 * the old ones landed — `payment_registry_revisions` records both the
 * previous and the new mapping, and no journal entry is rewritten.
 */
export const paymentChannelRevisionSchema = z.object({
  code: registryCodeSchema,
  name: optionalString(80),
  description: optionalString(500),
  cashKind: optionalField(registryCodeSchema),
  requiresExternalReference: optionalField(z.boolean()),
  reason: reasonSchema,
});

/** Retiring a registry row, or bringing a retired one back. */
export const registryActivationSchema = z.object({
  code: registryCodeSchema,
  isActive: z.boolean(),
  reason: reasonSchema,
});

/**
 * Setting or removing a kind's low-balance floor.
 *
 * A blank `threshold` removes the floor rather than setting it to zero. The
 * two are different instructions and a form cannot leave them ambiguous: a
 * floor of zero warns the moment an account goes negative, and no floor
 * switches the warning off. `notify_low_float()` reads an absent floor as
 * "do not warn", so conflating them would silently stop monitoring an account
 * the Owner meant to watch most closely.
 */
export const lowBalanceThresholdSchema = z.object({
  cashKind: registryCodeSchema,
  /**
   * One account of that kind, or nothing for every account of it.
   *
   * QA-D2. `set_low_balance_threshold()` has taken an account since F17 — the
   * floor table's own comment cites §11.17, "a newly registered line is
   * monitored, and a till in a busy branch can carry a different floor from
   * one in a quiet branch" — and `notify_low_float()` has read the account's
   * own floor in preference to its kind's since the same migration. No form
   * sent it, so the narrower figure could not be set at all.
   *
   * Which accounts exist, and whether the one chosen is of the kind chosen,
   * is checked where the answer is current: by the foreign key and by the
   * function, whose refusal names the account and the kind.
   */
  accountId: optionalField(uuidSchema),
  threshold: z
    .unknown()
    .transform((value) => (isBlank(value) ? null : value))
    .pipe(thresholdAmountSchema.nullable()),
  note: optionalString(200),
  reason: reasonSchema,
});

import type { PaymentChannel } from '@/lib/domain/payment';
import type { CashAccountKind } from '@/lib/domain/finance';

/**
 * The payment channels and cash kinds a rendering test is given.
 *
 * ## Why a fixture, and not a constant imported from the application
 *
 * Phase 7, F17. A payment method is a row in `payment_channels`, not a member
 * of a union compiled into the code, so a component is handed the register and
 * renders whatever is in it. There is no list in `lib/domain/payment.ts` left
 * to import — that absence is the point of the phase — and a test that reached
 * for one would be asserting the defect it removed.
 *
 * These rows are what `payment_channel_register` returns for the four seeded
 * channels, plus one the Owner registered afterwards. The fifth is deliberate:
 * every test that renders a payment form is then a test that a channel nobody
 * wrote into the source appears on it, is selectable, and carries the
 * reference rule its own row states.
 */
function channel(
  code: string,
  name: string,
  cashKind: string,
  cashKindName: string,
  requiresExternalReference: boolean,
  sortOrder: number,
): PaymentChannel {
  return {
    code,
    name,
    description: null,
    cashKind,
    cashKindName,
    requiresExternalReference,
    isActive: true,
    sortOrder,
  };
}

/** The four seeded channels, in the register's order. */
export const SEEDED_CHANNELS: readonly PaymentChannel[] = [
  channel('cash', 'Cash', 'cash_at_hand', 'Cash at hand', false, 10),
  channel(
    'mtn_mobile_money',
    'MTN Mobile Money',
    'mtn_mobile_money',
    'MTN Mobile Money',
    true,
    20,
  ),
  channel('airtel_money', 'Airtel Money', 'airtel_money', 'Airtel Money', true, 30),
  channel('bank', 'Bank transfer', 'bank', 'Cash at bank', true, 40),
];

/**
 * A channel registered after the release, against the counter's own drawer.
 *
 * Carries no external reference, which is what makes it more than a renamed
 * `cash`: a form that hard-coded "cash is the one without a reference" shows
 * this one with a reference field, and a test that renders it catches that.
 */
export const ADDED_CHANNEL: PaymentChannel = channel(
  'sacco_counter',
  'Sacco counter',
  'cash_at_hand',
  'Cash at hand',
  false,
  50,
);

/** The register a rendering test is handed: the seeded four and the added one. */
export const TEST_CHANNELS: readonly PaymentChannel[] = [
  ...SEEDED_CHANNELS,
  ADDED_CHANNEL,
];

/** `{ cash: 'Cash', … }`, for a component that takes labels rather than rows. */
export const TEST_METHOD_LABELS: Readonly<Record<string, string>> = Object.fromEntries(
  TEST_CHANNELS.map((row) => [row.code, row.name]),
);

function kind(
  code: string,
  name: string,
  accountCodePrefix: string,
  options: {
    readonly branchProvisioned?: boolean;
    readonly singleAccountPerBranch?: boolean;
    readonly confirmsReceipts?: boolean;
    readonly spendableAtCounter?: boolean;
    readonly settingsColumn?: string | null;
    readonly sortOrder: number;
  },
): CashAccountKind {
  return {
    code,
    name,
    description: null,
    accountCodePrefix,
    branchProvisioned: options.branchProvisioned ?? true,
    singleAccountPerBranch: options.singleAccountPerBranch ?? true,
    confirmsReceipts: options.confirmsReceipts ?? true,
    spendableAtCounter: options.spendableAtCounter ?? true,
    settingsColumn: options.settingsColumn ?? null,
    isActive: true,
    sortOrder: options.sortOrder,
  };
}

/** The six seeded cash kinds, in the register's order. */
export const TEST_CASH_KINDS: readonly CashAccountKind[] = [
  kind('cash_at_hand', 'Cash at hand', '1010', {
    settingsColumn: 'low_balance_cash_at_hand',
    sortOrder: 10,
  }),
  kind('mtn_mobile_money', 'MTN Mobile Money', '1020', {
    settingsColumn: 'low_balance_mtn_mobile_money',
    sortOrder: 20,
  }),
  kind('airtel_money', 'Airtel Money', '1030', {
    settingsColumn: 'low_balance_airtel_money',
    sortOrder: 30,
  }),
  kind('bank', 'Cash at bank', '1040', {
    singleAccountPerBranch: false,
    settingsColumn: 'low_balance_bank',
    sortOrder: 40,
  }),
  kind('in_transit', 'Cash in transit', '1050', {
    confirmsReceipts: false,
    spendableAtCounter: false,
    sortOrder: 50,
  }),
  kind('agency_float', 'Agency electronic float', '1320', {
    branchProvisioned: false,
    singleAccountPerBranch: false,
    confirmsReceipts: false,
    spendableAtCounter: false,
    settingsColumn: 'low_balance_agency_float',
    sortOrder: 60,
  }),
];

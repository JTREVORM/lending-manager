/**
 * Phase 10, §2 — the fixtures for the Phase 7-dependent acceptance scenarios.
 *
 * The acceptance order authorizes preparing these scenarios now and completing
 * them after the final Phase 7 integration, and forbids implementing the
 * underlying Phase 7 functionality here. So this file is **data only**. It
 * imports nothing from the application and references no Phase 7 function,
 * screen or table, which is why it compiles on the integration branch today
 * while `agency_provider_categories` is the only Phase 7 migration present and
 * the registration screens are still on `polytos-finance-agency`.
 *
 * What each constant is for, and the scenario that will consume it, is in
 * `docs/polytos-restructuring/ACCEPTANCE-TEST-MATRIX.md` §7. Nothing here is
 * executed by any current project; `tsc` and ESLint see it, which is the
 * point — a fixture that stops compiling is a fixture that has drifted from
 * the schema, and that is worth knowing before the integration rather than
 * during it.
 *
 * ## Why these values and not others
 *
 * Every account code below is an account that **already exists** in the seeded
 * chart, verified against `public.ledger_accounts` on an empty installation:
 * the 4500 series are income, the 2200 series liabilities. F16's own guard,
 * `agency_provider_category_accounts_guard()`, refuses a category whose
 * accounts do not exist, are inactive, are not postable or are of the wrong
 * type — so a fixture that invented a code would be testing the guard by
 * accident instead of testing the scenario.
 *
 * The provider names are invented. Two of them deliberately resemble real
 * Ugandan institutions in *shape* only — a bank and a mobile-money operator —
 * because the scenario is about registering a provider the system has never
 * heard of, and a name like "Test Provider 1" would not show whether the
 * screens cope with the punctuation and length of a real trading name. No
 * real institution's branding, licence number or tariff is reproduced.
 */

/** A provider category the Owner registers, which F16 made a row. */
export interface CategoryFixture {
  /** Stable code. Same shape as every other code in the agency schema. */
  readonly code: string;
  readonly name: string;
  /** Exactly two modules exist, per Phase 7 §3. */
  readonly agencyModule: 'banking' | 'mobile_money';
  /** Must be an existing, active, postable income account, 4500 series. */
  readonly incomeAccountCode: string;
  /** Must be an existing, active, postable liability account, 2200 series. */
  readonly payableAccountCode: string;
  readonly allowsProviderFloat: boolean;
  readonly allowsCashPayable: boolean;
  readonly allowedDirections: readonly (
    'deposit' | 'withdrawal' | 'payment' | 'transfer'
  )[];
}

/**
 * A category the seeded seven do not cover: insurance premium collection.
 *
 * Chosen because it is a service a Ugandan SACCO plausibly adds and because it
 * is a *payment* only — no deposits, no withdrawals — which exercises
 * `allowed_directions` as a restriction rather than as a default. A category
 * that admitted all four directions would prove nothing about the column.
 */
export const NEW_CATEGORY: CategoryFixture = {
  code: 'insurance_premium',
  name: 'Insurance premiums',
  agencyModule: 'banking',
  incomeAccountCode: '4570',
  payableAccountCode: '2290',
  allowsProviderFloat: false,
  allowsCashPayable: true,
  allowedDirections: ['payment'],
};

/**
 * A second category, in the other module, so that P7X-03's provider cannot be
 * registered against the first one by accident.
 */
export const NEW_WALLET_CATEGORY: CategoryFixture = {
  code: 'wallet_agent',
  name: 'Wallet agent services',
  agencyModule: 'mobile_money',
  incomeAccountCode: '4510',
  payableAccountCode: '2290',
  allowsProviderFloat: true,
  allowsCashPayable: false,
  allowedDirections: ['deposit', 'withdrawal', 'transfer'],
};

/**
 * A category whose accounts are deliberately wrong, for the refusal scenario.
 *
 * `4100` exists and is income, but it is **Interest Income** — a lending
 * account, not a 4500-series agency commission account. The constraint
 * `income_account_code ~ '^45[0-9]{2}$'` must refuse it. This is the fixture
 * for P7X-02's negative half: a category that could point a commission at the
 * lending book would quietly misstate both.
 */
export const CATEGORY_WITH_A_LENDING_ACCOUNT: CategoryFixture = {
  ...NEW_CATEGORY,
  code: 'misrouted',
  name: 'Misrouted commissions',
  incomeAccountCode: '4100',
};

/** A provider the business registers itself, which Phase 7 §5 adds. */
export interface ProviderFixture {
  readonly code: string;
  readonly name: string;
  readonly categoryCode: string;
  /** What the provider is called on a receipt the customer keeps. */
  readonly tradingName: string;
  readonly contactPhone: string;
  /** Commission in basis points, so a half-percent is expressible. */
  readonly commissionBps: number;
  readonly settlementDays: number;
}

/**
 * A bank the system has never heard of — the scenario the Phase 1 audit
 * recorded as the one fragment of the client's original Scenario E:
 * *"Register a new, previously unknown banking provider."*
 */
export const NEW_BANK: ProviderFixture = {
  code: 'VICTORIA-AGENCY',
  name: 'Victoria Trust Bank (U) Limited',
  categoryCode: 'agency_banking',
  tradingName: 'Victoria Trust Agent Banking',
  contactPhone: '0414200300',
  commissionBps: 75,
  settlementDays: 2,
};

/** A Mobile Money provider the system has never heard of. */
export const NEW_WALLET: ProviderFixture = {
  code: 'KIRA-WALLET',
  name: 'Kira Mobile Wallet Uganda Limited',
  categoryCode: 'wallet_agent',
  tradingName: 'Kira Wallet',
  contactPhone: '0776200400',
  commissionBps: 120,
  settlementDays: 1,
};

/**
 * A provider registered against the category above, to prove a *registered*
 * category is usable and not merely storable. A category nobody can register
 * a provider against is a row, not a feature.
 */
export const PROVIDER_ON_A_NEW_CATEGORY: ProviderFixture = {
  code: 'NILE-ASSURANCE',
  name: 'Nile Assurance Company Limited',
  categoryCode: NEW_CATEGORY.code,
  tradingName: 'Nile Assurance premium collection',
  contactPhone: '0414200500',
  commissionBps: 250,
  settlementDays: 7,
};

/** One of several accounts or tills a provider may hold. */
export interface ProviderAccountFixture {
  readonly label: string;
  readonly accountNumber: string;
  /** The branch's own name, so the fixture does not carry a database id. */
  readonly branchName: string;
  readonly openingFloat: number;
  readonly lowBalanceThreshold: number;
}

/**
 * Two accounts on one provider, which is the whole of the "multiple accounts
 * and lines" requirement: a provider with one account proves nothing about
 * whether the posting engine keeps them apart.
 *
 * The thresholds differ so that P7X-06 can show the low-balance warning firing
 * on one line while the other is comfortable — a single shared threshold would
 * make the two indistinguishable.
 */
export const PROVIDER_ACCOUNTS: readonly ProviderAccountFixture[] = [
  {
    label: 'Head office counter',
    accountNumber: '0120045600781',
    branchName: 'Head Office',
    openingFloat: 4_000_000,
    lowBalanceThreshold: 500_000,
  },
  {
    label: 'Second till',
    accountNumber: '0120045600782',
    branchName: 'Head Office',
    openingFloat: 1_200_000,
    lowBalanceThreshold: 1_000_000,
  },
];

/** A payment channel, which F17 made a row of `payment_channels`. */
export interface ChannelFixture {
  readonly code: string;
  readonly name: string;
  /**
   * The cash kind the channel settles into, as a *code to be registered* —
   * not one of the seeded five.
   *
   * The seeded kinds on an empty installation are `cash_at_hand`,
   * `mtn_mobile_money`, `airtel_money`, `bank` and `in_transit`, each with one
   * account per branch (`1010-BR…` through `1050-BR…`). F17 makes the kind a
   * row of `cash_account_kinds`, so a third wallet is a registration rather
   * than a migration — and that is exactly what this fixture asks for.
   */
  readonly cashKind: string;
  /**
   * The branch whose cash account the channel resolves to, by name.
   *
   * Deliberately not an account code. A branch cash account's code is
   * assigned by the application — `1060-BR2601` and so on — so a fixture that
   * named one would be asserting a numbering scheme rather than a behaviour,
   * and would break the first time a branch was added before this one.
   */
  readonly branchName: string;
  readonly acceptsRepayments: boolean;
  readonly acceptsSavings: boolean;
}

/**
 * A channel the seeded set does not carry, settling into a cash kind the
 * seeded set does not carry either.
 *
 * Both halves matter. A channel pointed at `airtel_money` would land the
 * money in the Airtel account and reconcile perfectly while being wrong: the
 * business would have one wallet's float standing for another's, and the first
 * reconciliation against the operator's own statement would be the discovery.
 * So P7X-07 registers the kind, P7X-08 registers the channel onto it, and
 * P7X-09 takes a repayment through it and proves the money reached the new
 * account and no other.
 */
export const NEW_CASH_KIND = {
  code: 'kira_wallet',
  name: 'Kira Wallet',
  /** The 1000-series is current assets; the application assigns the number. */
  accountNamePattern: /^Kira Wallet — /,
} as const;

export const NEW_CHANNEL: ChannelFixture = {
  code: 'kira_wallet',
  name: 'Kira Wallet',
  cashKind: NEW_CASH_KIND.code,
  branchName: 'Head Office',
  acceptsRepayments: true,
  acceptsSavings: true,
};

/** A transaction service a provider offers, with its own price. */
export interface ServiceFixture {
  readonly code: string;
  readonly name: string;
  readonly direction: 'deposit' | 'withdrawal' | 'payment' | 'transfer';
  readonly customerFee: number;
  readonly commissionBps: number;
  /** The least and most a single transaction may be. */
  readonly minimumAmount: number;
  readonly maximumAmount: number;
}

/**
 * Three services on one provider, deliberately covering three directions and
 * three prices. The withdrawal is capped well below the deposit, because a
 * limit that is the same on every service cannot show that the limit is the
 * service's and not the provider's.
 */
export const PROVIDER_SERVICES: readonly ServiceFixture[] = [
  {
    code: 'CASH-IN',
    name: 'Customer deposit',
    direction: 'deposit',
    customerFee: 0,
    commissionBps: 50,
    minimumAmount: 5_000,
    maximumAmount: 5_000_000,
  },
  {
    code: 'CASH-OUT',
    name: 'Customer withdrawal',
    direction: 'withdrawal',
    customerFee: 1_000,
    commissionBps: 90,
    minimumAmount: 5_000,
    maximumAmount: 1_000_000,
  },
  {
    code: 'BILL-PAY',
    name: 'Bill payment',
    direction: 'payment',
    customerFee: 500,
    commissionBps: 150,
    minimumAmount: 1_000,
    maximumAmount: 2_000_000,
  },
];

/**
 * The float, commission and settlement figures the money scenarios use.
 *
 * They are chosen so that the arithmetic is checkable by hand on a screen:
 * a 2,000,000 top-up, a 750,000 day's trading and a 90 bps commission give
 * 6,750 — a figure a reader can verify without a calculator, which is what
 * makes the reconciliation scenario readable as evidence.
 */
export const MONEY = {
  floatTopUp: 2_000_000,
  tradingVolume: 750_000,
  commissionBps: 90,
  /** 750,000 × 90 / 10,000. */
  expectedCommission: 6_750,
  settlementAmount: 743_250,
  /** Deliberately more than the till holds, for the refusal scenario. */
  overdrawnWithdrawal: 9_999_999,
} as const;

/**
 * The reason text a retirement must carry.
 *
 * Retirement is not deletion, and the distinction is the scenario: a retired
 * provider keeps every transaction posted against it and keeps appearing in
 * the reports that cover the period it traded in. A provider that vanished
 * would take the business's own history with it.
 */
export const RETIREMENT_REASON =
  'Phase 10 acceptance: the agreement with this provider ended on 31 December.';

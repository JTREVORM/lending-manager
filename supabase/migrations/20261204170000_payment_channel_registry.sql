-- ===========================================================================
-- Phase 7 — F17. A payment method becomes a row, and so does a cash kind.
--
-- ## The limitation this removes
--
-- `'cash', 'mtn_mobile_money', 'airtel_money', 'bank'` is written out, as
-- string literals, in:
--
--   * five CHECK constraints — `loan_payments`, `membership_fee_receipts`,
--     `savings_transactions`, `benefit_payments`, `meeting_fine_payments`
--   * five more CHECKs saying "only cash may carry no external reference"
--   * six posting functions, each with its own `not in (...)` guard
--   * `payment_method_cash_kind()`, as a `CASE` over the four
--   * `register_receipt_restrictions()`, as a list of the four cash kinds
--     whose receipts need confirming
--   * `notify_low_float()`, as a `CASE` from cash kind to a
--     `finance_settings` column
--   * `ledger_accounts.cash_kind`, as a six-value CHECK
--   * `branch_cash_position`, as two named columns
--   * `lib/domain/finance.ts`, `lib/domain/payment.ts`,
--     `lib/validation/policy-update.ts`, `lib/data/finance.ts`
--
-- Adding the wallet a Ugandan business actually gained — a second Airtel
-- product, a bank's own wallet, a new operator — is therefore a migration
-- plus a dozen source edits, which is F17.
--
-- ## What replaces it: two registries, deliberately separate
--
-- `cash_account_kinds` — **where money sits.** The vocabulary of
-- `ledger_accounts.cash_kind`: notes in a till, a float on a wallet, a bank
-- balance, money in transit. It carries the account-code prefix a branch's
-- account for that kind is created under, and whether receipts into it need
-- a cashier's confirmation.
--
-- `payment_channels` — **how a customer paid.** What a repayment, a
-- membership fee, a savings deposit or a benefit payout was tendered through.
-- Each names exactly one cash kind, so the money lands where that kind's
-- account is, and says whether it arrives with somebody else's reference.
--
-- ## What a payment channel is NOT
--
-- §4 of the authorization: "Distinguish a general payment channel from an
-- agency provider and a specific registered account or line" and "Avoid
-- making an ordinary customer Mobile Money repayment behave like an agency
-- cash-in or cash-out transaction. These are financially distinct
-- operations."
--
-- So `payment_channels` has **no** `provider_id` column, no foreign key to
-- `agency_service_providers`, and no foreign key to
-- `agency_provider_float_accounts`. Nothing in the agency posting engine
-- reads this table, and nothing here reads the agency registries. The two
-- facts they could be confused for are kept apart structurally rather than by
-- a naming convention:
--
--   * A borrower repaying by MTN hands the business money. It increases a
--     company cash balance and reduces what they owe. There is no float, no
--     commission, no provider payable, and the business is a party to the
--     transaction.
--   * An agency cash-out hands a *stranger's* money over the counter. It
--     reduces the company's till, reduces the provider's float, earns
--     commission, and the business is an agent rather than a party.
--
-- Configuring a channel called "MTN" therefore cannot make a repayment post
-- like an agency withdrawal, however it is named: the posting function that
-- reads `payment_channels` has no agency legs in it, and the one that posts
-- agency legs never looks at `payment_channels`. That is the whole of §4's
-- distinction, and it is a property of which table each engine reads.
--
-- ## The defect this fixes on the way past
--
-- `20261120000200` added a sixth cash kind, `in_transit`, and widened the
-- CHECK on `ledger_accounts.cash_kind` for it. It did not add a branch to
-- `notify_low_float()`'s `CASE`, so that `CASE` returns NULL for a cash-in-
-- transit account, the function `continue`s, and every such account has been
-- silently exempt from low-balance monitoring since. The header of
-- `20261107000100` warns about exactly this fall-through.
--
-- A `CASE` over literals cannot be made to fail loudly when a value is added
-- elsewhere. `finance_low_balance_thresholds` can: the threshold is a row
-- keyed by cash kind, with an optional per-account override, and a kind with
-- no row has no floor — which is now a visible, configurable fact rather than
-- a missing branch in a function nobody re-read.
--
-- ## Historical validity
--
-- §8: "Preserve previously recorded agency transactions, historical payment
-- method identifiers, provider and service references..."
--
-- Both registries are seeded with exactly the values in force, `is_system`,
-- before any foreign key is added, so every historical row validates
-- unchanged and not one is rewritten. Every foreign key is `on update
-- restrict` and `on delete restrict`: a channel any payment cites can be
-- retired but never deleted and never renamed under a posted row. Retiring a
-- channel stops it being offered for new payments; every historical payment
-- that used it stays readable, reportable and exportable.
-- ===========================================================================


-- ---------------------------------------------------------------------------
-- 1. Where money sits
-- ---------------------------------------------------------------------------

create table public.cash_account_kinds (
  id                  uuid primary key default gen_random_uuid(),
  code                text not null unique,
  name                text not null,
  description         text,

  -- The chart-of-accounts prefix an account of this kind is created under:
  -- 1010 is Cash at Hand, 1020 MTN Mobile Money, 1320 the agency float
  -- accounts. Stored rather than derived because
  -- `ensure_branch_cash_account()` below has to mint `1020-BR2601` for a
  -- branch that has no such account yet, and `20261120000200` already does
  -- exactly that for `in_transit` with the prefix written into the function.
  account_code_prefix text not null,

  -- Whether one account of this kind is minted per branch, under
  -- `<prefix>-<branch_code>`. True for the tills, the wallets, the bank
  -- account and cash in transit, which is how every branch cash account in
  -- this chart is already named.
  --
  -- False for `agency_float`, and that is not an exception bolted on: an
  -- agency float account belongs to a registered line rather than to a
  -- branch — `1320.{PROVIDER}.{BRANCH}` — and there can be several per
  -- branch, one per account or line. `open_agency_agent_line()` mints those,
  -- under lock, with the provider's own identifiers. A branch-level
  -- provisioner must not also mint one, or a branch would acquire a float
  -- account belonging to no provider.
  branch_provisioned  boolean not null default true,

  -- Whether a branch may hold at most one account of this kind.
  --
  -- This is the rule `ledger_accounts_one_wallet_per_branch` has enforced
  -- since 20261010000100, as a partial unique index over
  -- `('cash_at_hand', 'mtn_mobile_money', 'airtel_money')` — three literal
  -- codes, two of them a network's name. `bank` is deliberately outside it,
  -- because a business may hold several bank accounts, and `agency_float` is
  -- outside it because a provider may have several lines.
  --
  -- A partial index's predicate must be IMMUTABLE, so it cannot read this
  -- table and the index cannot be made data-driven. Section 12 therefore adds
  -- a trigger that enforces the same rule for every kind, takes an advisory
  -- lock on the branch and kind so it holds under concurrency, and leaves the
  -- two existing indexes in place: for the five kinds they cover, the index
  -- remains the guarantee and the trigger only reaches the same answer first,
  -- with a sentence instead of a constraint name.
  single_account_per_branch boolean not null default true,

  -- Whether a receipt into an account of this kind waits for a cashier to
  -- confirm it. `register_receipt_restrictions()` listed the four customer-
  -- facing kinds and left out agency float and cash in transit, which is a
  -- property of the kind and now says so.
  confirms_receipts   boolean not null default true,

  -- Whether money in an account of this kind is the business's own and
  -- spendable at the counter — so a transfer, an expense payment, an income
  -- receipt or a cash reconciliation may touch it.
  --
  -- `assert_cash_account()` and `assert_spendable_account()` each refused two
  -- kinds by name: `agency_float`, because float is the provider's money and
  -- moves through the agency module, and `in_transit`, because money on its
  -- way to the bank is not spendable until the bank clears it. Both refusals
  -- stay, word for word; what changes is that they are read from here, so a
  -- kind registered in Phase 7 states its own answer instead of being
  -- admitted by default into two financial guards.
  --
  -- `lib/data/finance.ts` filtered the same four screens on a four-element
  -- array in `lib/domain/finance.ts`, which had never been widened for either
  -- of those two kinds. It reads this column now.
  spendable_at_counter boolean not null default true,

  -- The `finance_settings` column the Phase 8 settings screen sets this
  -- kind's low-balance floor in, where there is one; null otherwise.
  --
  -- §12 of the authorization: "Do not independently rewrite approved Phase 8
  -- settings functionality." Five of the six seeded kinds have a column on
  -- that screen, and the screen stays the one place those five floors are
  -- set. The alternative to naming the column here was to write the five
  -- kind-to-column pairs into the mirror trigger and again into
  -- `set_low_balance_threshold()`, which is the shape of hardcoding F17
  -- exists to remove. Named here, the mapping is a row: the trigger reads it
  -- through `to_jsonb(new) ->> settings_column`, and the floor-setting
  -- function refuses a kind-level floor for exactly the kinds that have one
  -- and says where to set it instead.
  --
  -- A kind registered in Phase 7 or later has none, because the settings
  -- screen has no column for it — its floor is a row, set in the register.
  settings_column     text,

  is_active           boolean not null default true,
  is_system           boolean not null default false,
  sort_order          integer not null default 100,
  created_at          timestamptz not null default now(),
  created_by          uuid references public.profiles(id) on delete restrict,
  updated_at          timestamptz not null default now(),
  updated_by          uuid references public.profiles(id) on delete restrict,

  constraint cash_account_kinds_code_shape
    check (code = lower(code) and code ~ '^[a-z][a-z0-9_]{1,31}$'),

  constraint cash_account_kinds_name_shape
    check (pg_catalog.btrim(name) = name
           and pg_catalog.length(name) between 2 and 80),

  constraint cash_account_kinds_description_shape
    check (description is null
           or (pg_catalog.btrim(description) = description
               and pg_catalog.length(description) between 2 and 500)),

  -- Four digits, and in the 1000 series: every account money sits in is a
  -- current asset, and a cash kind whose accounts were filed under 4000 would
  -- put a till in the income statement.
  constraint cash_account_kinds_prefix_shape
    check (account_code_prefix ~ '^1[0-9]{3}$'),

  constraint cash_account_kinds_prefix_unique
    unique (account_code_prefix),

  -- A column name, not an expression. The mirror trigger interpolates it into
  -- a JSON key lookup rather than into SQL, so this is defence in depth
  -- rather than the only thing standing between a value here and an
  -- injection; it is here because a typo should be refused at the write
  -- rather than silently yield a null floor.
  constraint cash_account_kinds_settings_column_shape
    check (settings_column is null
           or settings_column ~ '^low_balance_[a-z][a-z0-9_]{1,40}$'),

  constraint cash_account_kinds_settings_column_unique
    unique (settings_column)
);

comment on table public.cash_account_kinds is
  'Phase 7, F17. The vocabulary of ledger_accounts.cash_kind, as rows: where money of each kind sits, the chart prefix a branch account for it is created under, and whether receipts into it need a cashier''s confirmation. Replaced a six-value CHECK constraint and the kind lists inside register_receipt_restrictions() and notify_low_float().';

comment on column public.cash_account_kinds.account_code_prefix is
  'The chart-of-accounts prefix for this kind, e.g. 1020. A branch-provisioned kind''s account is <prefix>-<branch_code>, which is how every branch cash account in this chart is already named.';

comment on column public.cash_account_kinds.branch_provisioned is
  'Whether one account of this kind is minted per branch. False for agency_float, whose accounts belong to a registered provider line rather than to a branch and are minted by open_agency_agent_line().';

comment on column public.cash_account_kinds.single_account_per_branch is
  'Whether a branch may hold at most one account of this kind. True for the tills, the wallets and cash in transit; false for bank, because a business may hold several bank accounts, and for agency_float, because a provider may have several lines. Enforced by ledger_accounts_one_cash_account_per_kind (Phase 7, F17), which generalises the partial index ledger_accounts_one_wallet_per_branch.';

comment on column public.cash_account_kinds.confirms_receipts is
  'Whether money received into an account of this kind waits for a cashier to confirm it. True for the kinds a customer hands money through; false for agency float, which is the provider''s money, and for cash in transit, which has already been counted.';

comment on column public.cash_account_kinds.spendable_at_counter is
  'Whether money of this kind is the business''s own and spendable at the counter, so a transfer, an expense, an income receipt or a cash reconciliation may touch it. False for agency float, which is the provider''s money, and for cash in transit, which the bank has not cleared. Read by assert_cash_account() and assert_spendable_account(), which named those two kinds before Phase 7.';

comment on column public.cash_account_kinds.settings_column is
  'The finance_settings column the Phase 8 settings screen sets this kind''s low-balance floor in, or null if the screen has no field for it. Set for the five kinds that predate Phase 7 and never by register_cash_account_kind(); it is what lets the mirror trigger and set_low_balance_threshold() know which floors the settings screen owns without either of them naming a kind.';


-- ---------------------------------------------------------------------------
-- 2. How a customer paid
-- ---------------------------------------------------------------------------

create table public.payment_channels (
  id                          uuid primary key default gen_random_uuid(),
  code                        text not null unique,
  name                        text not null,
  description                 text,

  -- Exactly one, and NOT NULL: a channel whose money went nowhere is not a
  -- channel. This is the whole of what a channel decides about the ledger,
  -- and it is a reference to a kind rather than a formula, so configuring a
  -- channel cannot invent a posting.
  cash_kind                   text not null,

  -- Everything but cash arrives with somebody else's reference on it: a
  -- network transaction id, or a line on a bank statement. Without one a
  -- posting cannot be matched back to the other side's record, which is the
  -- whole of reconciliation. Stated per channel because it is a fact about
  -- the channel, where the five CHECK constraints it replaces stated it as
  -- "not cash".
  requires_external_reference boolean not null default true,

  is_active                   boolean not null default true,
  is_system                   boolean not null default false,
  sort_order                  integer not null default 100,
  created_at                  timestamptz not null default now(),
  created_by                  uuid references public.profiles(id) on delete restrict,
  updated_at                  timestamptz not null default now(),
  updated_by                  uuid references public.profiles(id) on delete restrict,

  constraint payment_channels_code_shape
    check (code = lower(code) and code ~ '^[a-z][a-z0-9_]{1,31}$'),

  constraint payment_channels_name_shape
    check (pg_catalog.btrim(name) = name
           and pg_catalog.length(name) between 2 and 80),

  constraint payment_channels_description_shape
    check (description is null
           or (pg_catalog.btrim(description) = description
               and pg_catalog.length(description) between 2 and 500)),

  constraint payment_channels_cash_kind_registered
    foreign key (cash_kind) references public.cash_account_kinds(code)
      on update restrict on delete restrict
);

comment on table public.payment_channels is
  'Phase 7, F17. How a customer paid: the vocabulary of payment_method on loan_payments, membership_fee_receipts, savings_transactions, benefit_payments and meeting_fine_payments, as rows. Each names one cash kind, so the money lands where that kind''s account is. Deliberately carries NO provider_id and no reference to the agency registries: a channel is not an agency provider and not a registered line, and the agency posting engine never reads this table. See the header.';

comment on column public.payment_channels.cash_kind is
  'The cash kind this channel''s money lands in. A reference, not a formula: a channel selects from the places money can sit, and cannot describe a new one.';


-- ---------------------------------------------------------------------------
-- 3. Low-balance floors, as rows
-- ---------------------------------------------------------------------------

create table public.finance_low_balance_thresholds (
  id         uuid primary key default gen_random_uuid(),
  cash_kind  text not null references public.cash_account_kinds(code)
               on update restrict on delete restrict,

  -- NULL means "every account of this kind". A row naming an account is that
  -- account's own floor, which §11 scenario 17 asks for: a newly registered
  -- line is monitored, and a till in a busy branch can carry a different
  -- floor from one in a quiet branch without changing the kind's.
  account_id uuid references public.ledger_accounts(id) on delete restrict,

  threshold  bigint not null,
  note       text,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete restrict,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete restrict,

  -- Integer shillings, never negative. A negative floor would warn on every
  -- posting, which is how a warning becomes noise and then becomes ignored.
  constraint finance_low_balance_thresholds_sane check (threshold >= 0),

  constraint finance_low_balance_thresholds_note_shape
    check (note is null
           or (pg_catalog.btrim(note) = note
               and pg_catalog.length(note) between 2 and 500))
);

-- Two unique indexes rather than one constraint: `unique (cash_kind,
-- account_id)` does not stop two kind-level rows, because in SQL two NULLs
-- are not equal and a second kind-level floor would make which one applies an
-- accident of physical order.
create unique index finance_low_balance_thresholds_per_account
  on public.finance_low_balance_thresholds (account_id)
  where account_id is not null;

create unique index finance_low_balance_thresholds_per_kind
  on public.finance_low_balance_thresholds (cash_kind)
  where account_id is null;

comment on table public.finance_low_balance_thresholds is
  'Phase 7, F17. The floor below which an account of a cash kind raises a low-balance notification. One row per kind, plus an optional row per account that overrides it. Replaced the CASE in notify_low_float() that mapped five of the six cash kinds to a finance_settings column and silently exempted the sixth.';


-- ---------------------------------------------------------------------------
-- 4. One audit history for all three
-- ---------------------------------------------------------------------------
--
-- One table rather than three, because the three registries are one subject —
-- how money is tendered and where it lands — and an Owner asking "who changed
-- the MTN mapping and why" should not have to know which of three tables the
-- answer is in. `registry` names which one, and every revisable field of all
-- three has a previous/new pair here; a field the registry in question does
-- not have is simply null on its rows.
--
-- Append-only, by trigger. §8 and §9: the record of who changed a financial
-- mapping is evidence, and evidence that can be edited is not evidence.

create table public.payment_registry_revisions (
  id                              uuid primary key default gen_random_uuid(),
  registry                        text not null,
  code                            text not null,
  revision                        integer not null,
  action                          text not null,

  -- The creation instant of an append-only row, and therefore the time the
  -- change happened. There is no `updated_at` because there is no update.
  changed_at                      timestamptz not null default now(),
  changed_by                      uuid references public.profiles(id) on delete restrict,
  reason                          text,

  previous_name                   text,
  new_name                        text,
  previous_description            text,
  new_description                 text,
  previous_cash_kind              text,
  new_cash_kind                   text,
  previous_requires_reference     boolean,
  new_requires_reference          boolean,
  previous_confirms_receipts      boolean,
  new_confirms_receipts           boolean,
  previous_threshold              bigint,
  new_threshold                   bigint,
  previous_is_active              boolean,
  new_is_active                   boolean,

  constraint payment_registry_revisions_registry_valid
    check (registry = any (array['cash_account_kind',
                                 'payment_channel',
                                 'low_balance_threshold'])),

  constraint payment_registry_revisions_action_valid
    check (action = any (array['registered', 'revised', 'activated',
                               'deactivated', 'cleared'])),

  constraint payment_registry_revisions_revision_positive
    check (revision >= 1),

  constraint payment_registry_revisions_reason_shape
    check (reason is null
           or (pg_catalog.btrim(reason) = reason
               and pg_catalog.length(reason) between 2 and 500)),

  unique (registry, code, revision)
);

create index payment_registry_revisions_by_record
  on public.payment_registry_revisions (registry, code, revision desc);

comment on table public.payment_registry_revisions is
  'Phase 7, F17. The append-only audit history of cash_account_kinds, payment_channels and finance_low_balance_thresholds: who changed which mapping, when, why, and from what to what. A trigger refuses every UPDATE and DELETE.';


create or replace function public.payment_registry_revisions_append_only()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception
    'The payment registry history cannot be %. It is the record of who changed a financial mapping and why.',
    case tg_op when 'UPDATE' then 'edited' else 'deleted' end
    using errcode = 'P0001';
end;
$$;

comment on function public.payment_registry_revisions_append_only() is
  'Phase 7, F17. Refuses UPDATE and DELETE on payment_registry_revisions. Append-only by trigger rather than by convention: a revoked privilege can be granted back, and the Data API is given select alone, but a migration or a DEFINER function would still be able to rewrite history without this.';

drop trigger if exists payment_registry_revisions_no_update
  on public.payment_registry_revisions;
create trigger payment_registry_revisions_no_update
  before update or delete on public.payment_registry_revisions
  for each row execute function public.payment_registry_revisions_append_only();

revoke all on function public.payment_registry_revisions_append_only()
  from public, anon, authenticated;


-- ---------------------------------------------------------------------------
-- 5. The guards
-- ---------------------------------------------------------------------------

-- A code is cited by posted rows, so it cannot change. Nor may the three
-- columns of a cash kind that decide what its accounts are: the chart prefix
-- is in the code of every account already minted under it, and the two
-- provisioning flags are the rules those accounts were minted under.
-- Revising them would make the register describe a shape the chart does not
-- have, and `single_account_per_branch` turned on after a branch has opened
-- two would leave the trigger in section 12 refusing every further write to
-- rows that are already there.
create or replace function public.payment_registry_code_is_stable()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.code <> old.code then
    raise exception
      'A code cannot be changed: "%" is cited by every row recorded under it, and renaming it would orphan them. Retire it and register the replacement instead.',
      old.code
      using errcode = 'P0001';
  end if;

  if pg_catalog.lower(tg_table_name) = 'cash_account_kinds' then
    if new.account_code_prefix <> old.account_code_prefix then
      raise exception
        'The chart prefix of "%" cannot be changed. It is in the code of every account already opened under it, and those codes are themselves cited by posted journal lines.',
        old.code
        using errcode = 'P0001';
    end if;

    if new.branch_provisioned <> old.branch_provisioned
       or new.single_account_per_branch <> old.single_account_per_branch
       or new.spendable_at_counter <> old.spendable_at_counter then
      raise exception
        'How accounts of kind "%" are provisioned cannot be changed. The accounts that exist were opened under the present rule, and a new rule would describe them wrongly rather than correct them.',
        old.code
        using errcode = 'P0001';
    end if;

    if new.settings_column is distinct from old.settings_column then
      raise exception
        'Which settings field owns the floor for "%" cannot be changed. Pointing a kind at a different settings column, or at none, would move where its floor is set without moving the floor.',
        old.code
        using errcode = 'P0001';
    end if;
  end if;

  return new;
end;
$$;

comment on function public.payment_registry_code_is_stable() is
  'Phase 7, F17. Refuses a change to cash_account_kinds.code or payment_channels.code, and to the three cash-kind columns that describe accounts already minted (account_code_prefix, branch_provisioned, single_account_per_branch). The foreign keys are ON UPDATE RESTRICT and would refuse a code change too once a row cited it; this refuses it with a sentence, and refuses it before the first row exists as well.';

drop trigger if exists cash_account_kinds_code_stable on public.cash_account_kinds;
create trigger cash_account_kinds_code_stable
  before update on public.cash_account_kinds
  for each row execute function public.payment_registry_code_is_stable();

drop trigger if exists payment_channels_code_stable on public.payment_channels;
create trigger payment_channels_code_stable
  before update on public.payment_channels
  for each row execute function public.payment_registry_code_is_stable();


-- Nothing in either registry is ever deleted.
create or replace function public.payment_registry_is_never_deleted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception
    '"%" cannot be deleted. Historical rows cite it and must keep reading correctly. Retire it instead: a retired entry is offered for nothing new and every record made under it stays readable and reportable.',
    old.code
    using errcode = 'P0001';
end;
$$;

comment on function public.payment_registry_is_never_deleted() is
  'Phase 7, F17. Refuses DELETE on cash_account_kinds and payment_channels. The RESTRICT foreign keys would refuse it for any entry in use; this makes the refusal a sentence the Owner can act on, and makes it the same sentence whether or not anything has been recorded under it yet.';

drop trigger if exists cash_account_kinds_no_delete on public.cash_account_kinds;
create trigger cash_account_kinds_no_delete
  before delete on public.cash_account_kinds
  for each row execute function public.payment_registry_is_never_deleted();

drop trigger if exists payment_channels_no_delete on public.payment_channels;
create trigger payment_channels_no_delete
  before delete on public.payment_channels
  for each row execute function public.payment_registry_is_never_deleted();


-- A channel may not be pointed at a retired cash kind.
create or replace function public.payment_channel_cash_kind_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_active boolean;
begin
  select k.is_active into v_active
    from public.cash_account_kinds k
   where k.code = new.cash_kind;

  -- Existence is the foreign key's job. This is about state, which a foreign
  -- key cannot see.
  if v_active is not null and not v_active and new.is_active then
    raise exception
      'Cash kind "%" is retired, so an active payment channel cannot land money in it. Reinstate the kind, or choose another.',
      new.cash_kind
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

comment on function public.payment_channel_cash_kind_guard() is
  'Phase 7, F17. Refuses an active payment channel whose cash kind is retired. A channel exists to put money somewhere, and a retired kind is a place the business has stopped keeping money.';

drop trigger if exists payment_channels_cash_kind_guard on public.payment_channels;
create trigger payment_channels_cash_kind_guard
  before insert or update on public.payment_channels
  for each row execute function public.payment_channel_cash_kind_guard();


-- A per-account threshold must name an account of its own kind.
create or replace function public.low_balance_threshold_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text;
begin
  if new.account_id is null then
    return new;
  end if;

  select a.cash_kind into v_kind
    from public.ledger_accounts a
   where a.id = new.account_id;

  if v_kind is null then
    raise exception
      'That account holds no cash kind, so it has no float to run low. A low-balance floor belongs on a till, a wallet, a bank account or a float account.'
      using errcode = 'P0001';
  end if;

  if v_kind <> new.cash_kind then
    raise exception
      'That account is a % account, not a % one. A floor naming an account must name an account of its own kind, or the figure it is compared against would be a different balance.',
      v_kind, new.cash_kind
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

comment on function public.low_balance_threshold_guard() is
  'Phase 7, F17. Holds a per-account low-balance floor to an account of its own cash kind, and refuses one on an account that holds no cash at all. Without it a floor could be compared against a receivable balance and warn forever.';

drop trigger if exists finance_low_balance_thresholds_guard
  on public.finance_low_balance_thresholds;
create trigger finance_low_balance_thresholds_guard
  before insert or update on public.finance_low_balance_thresholds
  for each row execute function public.low_balance_threshold_guard();


drop trigger if exists cash_account_kinds_set_updated_at on public.cash_account_kinds;
create trigger cash_account_kinds_set_updated_at
  before update on public.cash_account_kinds
  for each row execute function public.set_updated_at();

drop trigger if exists payment_channels_set_updated_at on public.payment_channels;
create trigger payment_channels_set_updated_at
  before update on public.payment_channels
  for each row execute function public.set_updated_at();

drop trigger if exists finance_low_balance_thresholds_set_updated_at
  on public.finance_low_balance_thresholds;
create trigger finance_low_balance_thresholds_set_updated_at
  before update on public.finance_low_balance_thresholds
  for each row execute function public.set_updated_at();

revoke all on function public.payment_registry_code_is_stable()
  from public, anon, authenticated;
revoke all on function public.payment_registry_is_never_deleted()
  from public, anon, authenticated;
revoke all on function public.payment_channel_cash_kind_guard()
  from public, anon, authenticated;
revoke all on function public.low_balance_threshold_guard()
  from public, anon, authenticated;


-- ---------------------------------------------------------------------------
-- 6. Seed exactly what is in force
-- ---------------------------------------------------------------------------
--
-- Before any foreign key is added, so every historical row validates
-- unchanged and not one is rewritten. The six cash kinds are exactly the six
-- values `ledger_accounts_cash_kind_valid` allows today, with the prefix each
-- one's accounts already carry in the chart; the four channels are exactly
-- the four values the five payment CHECK constraints allow today, each
-- mapped to the kind `payment_method_cash_kind()` maps it to.
--
-- `is_system` marks them as predating Phase 7. It confers no privilege and
-- withholds none: a system row can be renamed, remapped and retired like any
-- other. It is there so a reader of the register can tell what the business
-- chose from what it inherited.

insert into public.cash_account_kinds
  (code, name, description, account_code_prefix, branch_provisioned,
   single_account_per_branch, confirms_receipts, spendable_at_counter,
   settings_column, is_system, sort_order)
values
  ('cash_at_hand', 'Cash at hand',
   'Notes and coin in the branch till.',
   '1010', true, true, true, true, 'low_balance_cash_at_hand', true, 10),
  ('mtn_mobile_money', 'MTN Mobile Money',
   'The balance on the business MTN Mobile Money line.',
   '1020', true, true, true, true, 'low_balance_mtn_mobile_money', true, 20),
  ('airtel_money', 'Airtel Money',
   'The balance on the business Airtel Money line.',
   '1030', true, true, true, true, 'low_balance_airtel_money', true, 30),
  -- `single_account_per_branch` false, because
  -- `ledger_accounts_one_wallet_per_branch` has always left `bank` out: a
  -- business may hold several bank accounts, and the chart admits them.
  ('bank', 'Cash at bank',
   'The balance on the business bank account.',
   '1040', true, false, true, true, 'low_balance_bank', true, 40),
  -- Not spendable at the counter, and no `settings_column`, so no floor.
  -- See section 7.
  ('in_transit', 'Cash in transit',
   'Money that has left the till for the bank and has not yet been cleared. Not spendable, and already counted, so a receipt into it waits for nobody.',
   '1050', true, true, false, false, null, true, 50),
  ('agency_float', 'Agency electronic float',
   'Electronic value a provider has advanced to a registered agent account or line. The provider''s money, held by the business as agent, so a receipt into it is not a receipt of the business''s own cash.',
   '1320', false, false, false, false, 'low_balance_agency_float', true, 60);

insert into public.payment_channels
  (code, name, description, cash_kind, requires_external_reference,
   is_system, sort_order)
values
  ('cash', 'Cash',
   'Notes and coin handed over at the counter.',
   'cash_at_hand', false, true, 10),
  ('mtn_mobile_money', 'MTN Mobile Money',
   'Paid in to the business MTN line. Not an agency transaction: the customer is paying the business, not using the business as an agent.',
   'mtn_mobile_money', true, true, 20),
  ('airtel_money', 'Airtel Money',
   'Paid in to the business Airtel line. Not an agency transaction, for the same reason.',
   'airtel_money', true, true, 30),
  ('bank', 'Bank transfer',
   'Transferred to the business bank account, or paid in over a bank counter.',
   'bank', true, true, 40);

-- Revision 1 for every seeded row, so the history is complete from the
-- beginning rather than starting at the first change somebody makes.
insert into public.payment_registry_revisions
  (registry, code, revision, action, changed_at, reason,
   new_name, new_description, new_confirms_receipts, new_is_active)
select 'cash_account_kind', k.code, 1, 'registered', k.created_at,
       'Installed with the schema: the cash kinds in force before Phase 7.',
       k.name, k.description, k.confirms_receipts, k.is_active
  from public.cash_account_kinds k;

insert into public.payment_registry_revisions
  (registry, code, revision, action, changed_at, reason,
   new_name, new_description, new_cash_kind, new_requires_reference, new_is_active)
select 'payment_channel', c.code, 1, 'registered', c.created_at,
       'Installed with the schema: the payment methods in force before Phase 7.',
       c.name, c.description, c.cash_kind, c.requires_external_reference, c.is_active
  from public.payment_channels c;


-- ---------------------------------------------------------------------------
-- 7. The low-balance floors in force, and who owns them
-- ---------------------------------------------------------------------------
--
-- `finance_settings` carries five low-balance columns and the Phase 8
-- settings screen writes them. §12: "Do not independently rewrite approved
-- Phase 8 settings functionality." So those five columns stay, remain the
-- place the screen writes, and a trigger mirrors them into the kind-level
-- rows below. The registry is the single *read* path; for those five kinds
-- the settings screen is the single *write* path, and
-- `set_low_balance_threshold()` refuses a kind-level floor for them and says
-- where to set it.
--
-- `in_transit` gets no row, which is deliberate. It has had no floor since
-- `20261120000200` added it, and inventing one here would be setting a
-- financial policy nobody has asked for. The difference is that the absence
-- is now a visible empty row in a register instead of a missing branch in a
-- `CASE`, and an Owner can set one without a migration.

insert into public.finance_low_balance_thresholds
  (cash_kind, account_id, threshold, note)
select k.code, null,
       (pg_catalog.to_jsonb(s) ->> k.settings_column)::bigint,
       'Mirrored from the finance settings, which remain where this floor is set.'
  from public.cash_account_kinds k
 cross join public.finance_settings s
 where k.settings_column is not null
   and (pg_catalog.to_jsonb(s) ->> k.settings_column) is not null;

insert into public.payment_registry_revisions
  (registry, code, revision, action, changed_at, reason, new_threshold)
select 'low_balance_threshold', t.cash_kind, 1, 'registered', t.created_at,
       'Installed with the schema: mirrored from the finance settings in force before Phase 7.',
       t.threshold
  from public.finance_low_balance_thresholds t
 where t.account_id is null;


create or replace function public.mirror_low_balance_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row  jsonb := pg_catalog.to_jsonb(new);
  v_pair record;
begin
  -- The kind-to-column mapping is `cash_account_kinds.settings_column`, so
  -- this function names no cash kind and no settings column. A kind whose
  -- floor the settings screen does not carry has none, and falls out of the
  -- loop; a column named here that `finance_settings` does not have would
  -- yield null and be skipped, rather than raise.
  for v_pair in
    select k.code as kind, (v_row ->> k.settings_column)::bigint as value
      from public.cash_account_kinds k
     where k.settings_column is not null
  loop
    if v_pair.value is null then
      continue;
    end if;

    insert into public.finance_low_balance_thresholds
      (cash_kind, account_id, threshold, note, updated_by)
    values
      (v_pair.kind, null, v_pair.value,
       'Mirrored from the finance settings, which remain where this floor is set.',
       new.updated_by)
    on conflict (cash_kind) where account_id is null
    do update set threshold  = excluded.threshold,
                  updated_at = pg_catalog.now(),
                  updated_by = excluded.updated_by;
  end loop;

  return null;
end;
$$;

comment on function public.mirror_low_balance_settings() is
  'Phase 7, F17. Copies the five low-balance columns of finance_settings into the kind-level rows of finance_low_balance_thresholds, so the Phase 8 settings screen stays the one place those five are set while notify_low_float() reads one table for every kind. Phase 7 added no column to finance_settings and rewrote none of that screen.';

drop trigger if exists finance_settings_mirror_low_balance on public.finance_settings;
create trigger finance_settings_mirror_low_balance
  after insert or update on public.finance_settings
  for each row execute function public.mirror_low_balance_settings();

revoke all on function public.mirror_low_balance_settings()
  from public, anon, authenticated;


-- ---------------------------------------------------------------------------
-- 8. The CHECK constraints become foreign keys
-- ---------------------------------------------------------------------------
--
-- Six constraints over string literals, replaced by six references to the
-- registries. `on update restrict` and `on delete restrict` on every one, so
-- a kind or a channel that any row cites can be retired but never deleted and
-- never renamed under a posted row — which is §8's requirement expressed as a
-- constraint rather than as a convention.

alter table public.ledger_accounts
  drop constraint if exists ledger_accounts_cash_kind_valid;

alter table public.ledger_accounts
  add constraint ledger_accounts_cash_kind_registered
    foreign key (cash_kind) references public.cash_account_kinds(code)
      on update restrict on delete restrict;

alter table public.loan_payments
  drop constraint if exists loan_payments_method_valid;
alter table public.loan_payments
  add constraint loan_payments_method_registered
    foreign key (payment_method) references public.payment_channels(code)
      on update restrict on delete restrict;

alter table public.membership_fee_receipts
  drop constraint if exists membership_fee_method_valid;
alter table public.membership_fee_receipts
  add constraint membership_fee_method_registered
    foreign key (payment_method) references public.payment_channels(code)
      on update restrict on delete restrict;

alter table public.savings_transactions
  drop constraint if exists savings_transaction_method_valid;
alter table public.savings_transactions
  add constraint savings_transaction_method_registered
    foreign key (payment_method) references public.payment_channels(code)
      on update restrict on delete restrict;

alter table public.benefit_payments
  drop constraint if exists benefit_payment_method_valid;
alter table public.benefit_payments
  add constraint benefit_payment_method_registered
    foreign key (payment_method) references public.payment_channels(code)
      on update restrict on delete restrict;

alter table public.meeting_fine_payments
  drop constraint if exists meeting_fine_payment_method_valid;
alter table public.meeting_fine_payments
  add constraint meeting_fine_payment_method_registered
    foreign key (payment_method) references public.payment_channels(code)
      on update restrict on delete restrict;


-- ---------------------------------------------------------------------------
-- 9. "Only cash carries no reference" becomes a property of the channel
-- ---------------------------------------------------------------------------
--
-- Seven more CHECK constraints name `'cash'` directly, in three shapes:
--
--     loan_payments_no_reference_for_cash
--     membership_fee_cash_has_no_reference
--     savings_transaction_cash_has_no_reference
--       check (payment_method <> 'cash' or external_reference is null)
--
--     loan_payments_reference_required_for_mobile_money
--       check (payment_method = 'cash' or external_reference is not null ...)
--
--     benefit_payment_reference_shape
--     meeting_fine_payment_reference_shape
--       check (case payment_method when 'cash' then external_reference is null
--                                  else external_reference is not null and ...)
--
-- Together they say two true things: a cash payment carries no external
-- reference — there is no network id on a banknote, and one typed against it
-- is a mistake or an invention — and every other payment carries one, because
-- a posting that cannot be matched to the other side's record cannot be
-- reconciled.
--
-- But they say both about one literal channel. A second cash-like channel
-- would be allowed a reference it cannot have and excused one it must have,
-- and every channel the business adds would need its own copy of both halves
-- in five tables.
--
-- One trigger function, five triggers, reading
-- `payment_channels.requires_external_reference`. The rule is unchanged for
-- the four existing channels, because `cash` is the only one whose flag is
-- false. The two `*_reference_shape` constraints also carried a length bound,
-- which has nothing to do with the channel; those bounds are re-stated below
-- as CHECK constraints of their own, naming no channel, so the arithmetic of
-- a reference stays in the schema where a reader of the table can see it.

create or replace function public.payment_reference_matches_channel()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_requires boolean;
begin
  if new.payment_method is null then
    return new;
  end if;

  select c.requires_external_reference into v_requires
    from public.payment_channels c
   where c.code = new.payment_method;

  -- Existence is the foreign key's job, and it runs after this trigger on an
  -- insert. A channel this trigger cannot find is one the foreign key is
  -- about to refuse, so saying nothing here leaves the better message.
  if v_requires is null then
    return new;
  end if;

  if not v_requires and new.external_reference is not null then
    raise exception
      'A % payment carries no external reference. There is nothing on the other side to match it against, so a reference recorded here could not be reconciled with anything.',
      new.payment_method
      using errcode = 'P0001';
  end if;

  if v_requires
     and (new.external_reference is null
          or pg_catalog.btrim(new.external_reference) = '') then
    raise exception
      'A % payment needs the reference the other side gave it. Without it the posting cannot be matched against the network''s or the bank''s own record, which is the whole of reconciliation.',
      new.payment_method
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

comment on function public.payment_reference_matches_channel() is
  'Phase 7, F17. Refuses an external reference on a payment whose channel does not carry one. Replaced five CHECK constraints of the form "payment_method <> ''cash'' or external_reference is null", which stated the rule about one literal channel. The requirement that a channel which DOES carry a reference has one is enforced by the posting functions, which also normalise and de-duplicate it.';

alter table public.loan_payments
  drop constraint if exists loan_payments_no_reference_for_cash;
alter table public.loan_payments
  drop constraint if exists loan_payments_reference_required_for_mobile_money;

alter table public.membership_fee_receipts
  drop constraint if exists membership_fee_cash_has_no_reference;

alter table public.savings_transactions
  drop constraint if exists savings_transaction_cash_has_no_reference;

-- These two carried the length bound as well as the channel rule, so the
-- bound is re-stated without the channel. The numbers are exactly the ones
-- the dropped constraints enforced: 4 to 100 characters of trimmed text.
alter table public.benefit_payments
  drop constraint if exists benefit_payment_reference_shape;
alter table public.benefit_payments
  add constraint benefit_payment_reference_length
    check (external_reference is null
           or (pg_catalog.char_length(pg_catalog.btrim(external_reference)) between 4 and 100));

alter table public.meeting_fine_payments
  drop constraint if exists meeting_fine_payment_reference_shape;
alter table public.meeting_fine_payments
  add constraint meeting_fine_payment_reference_length
    check (external_reference is null
           or pg_catalog.char_length(pg_catalog.btrim(external_reference)) >= 4);

drop trigger if exists loan_payments_reference_matches_channel on public.loan_payments;
create trigger loan_payments_reference_matches_channel
  before insert or update on public.loan_payments
  for each row execute function public.payment_reference_matches_channel();

drop trigger if exists membership_fee_reference_matches_channel
  on public.membership_fee_receipts;
create trigger membership_fee_reference_matches_channel
  before insert or update on public.membership_fee_receipts
  for each row execute function public.payment_reference_matches_channel();

drop trigger if exists savings_transaction_reference_matches_channel
  on public.savings_transactions;
create trigger savings_transaction_reference_matches_channel
  before insert or update on public.savings_transactions
  for each row execute function public.payment_reference_matches_channel();

drop trigger if exists benefit_payment_reference_matches_channel
  on public.benefit_payments;
create trigger benefit_payment_reference_matches_channel
  before insert or update on public.benefit_payments
  for each row execute function public.payment_reference_matches_channel();

drop trigger if exists meeting_fine_reference_matches_channel
  on public.meeting_fine_payments;
create trigger meeting_fine_reference_matches_channel
  before insert or update on public.meeting_fine_payments
  for each row execute function public.payment_reference_matches_channel();

revoke all on function public.payment_reference_matches_channel()
  from public, anon, authenticated;


-- ---------------------------------------------------------------------------
-- 10. The six posting functions read the register
-- ---------------------------------------------------------------------------
--
-- Every function that records a customer payment carried its own copy of the
-- list:
--
--     if p_payment_method not in ('cash', 'mtn_mobile_money',
--                                 'airtel_money', 'bank') then
--       raise exception 'Unknown payment method "%".', p_payment_method;
--     end if;
--
-- and then its own copy of the reference rule, `p_payment_method = 'cash'`
-- against `'bank'` and "Mobile Money". Six functions, twelve literals of the
-- same four codes. A channel registered on the settings screen would have
-- been refused by all six.
--
-- Both become reads of `payment_channels`: the row is fetched once into
-- `v_channel`, its absence is the refusal — which names the channels that are
-- actually configured, so an Owner who has just registered one is not told
-- their own channel is unknown — and `requires_external_reference` decides
-- the reference rule. Nothing else in any of the six changes.
--
-- These definitions are the live ones, re-stated with exactly that
-- substitution applied; they are not rewrites. Each was taken from
-- `pg_get_functiondef` against the database the approved migrations build,
-- so the clearing logic, the idempotency locks, the penalty allocation, the
-- withdrawal policy checks and the attribution are character-for-character
-- what Phase 5 and the phases before it left behind. A reader comparing this
-- section against 20261007000800, 20261020000400, 20261020000600,
-- 20261020000700, 20261028000750 and 20261028001000 should find the channel
-- lookup and the reference rule different and nothing else.
--
-- `create or replace` keeps the existing EXECUTE grants, so the revokes at
-- the end of the section are a restatement rather than a repair. They are
-- here because a reader checking that a SECURITY DEFINER function in this
-- file is not callable by `anon` should find the answer in this file.

create or replace function public.post_payment(
  p_loan_id uuid,
  p_amount bigint,
  p_payment_method text,
  p_external_reference text,
  p_idempotency_key uuid,
  p_notes text default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_channel     public.payment_channels;
  v_loan        public.loans;
  v_client      public.clients;
  v_actor       uuid;
  v_reference   text;
  v_outstanding bigint;
  v_minimum     bigint;
  v_payment_id  uuid;
  v_allocated   bigint;
  v_mismatch    record;
  v_after       bigint;
  v_penalty_id  uuid;
begin
  -- --- Idempotency, before anything else ---------------------------------
  --
  -- The lock is taken on the *key*, not the loan, so two deliveries of the
  -- same submission serialise against each other even before the loan is
  -- known. Without it both could find no existing payment and both proceed;
  -- the unique constraint would stop the second committing, but with a
  -- constraint violation rather than the clean replay below.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('payment_key:' || p_idempotency_key::text)
  );

  select id into v_payment_id
  from public.loan_payments
  where idempotency_key = p_idempotency_key;

  -- A retried submission — a double tap, a lost response, a replayed form —
  -- returns the payment that already exists. The money is recorded once and
  -- the caller gets the same answer it would have got the first time.
  if v_payment_id is not null then
    return v_payment_id;
  end if;

  -- --- The actor ----------------------------------------------------------
  -- Derived from the session, never a parameter. A payment that cannot name
  -- who received the money is not a record anybody can be held to — the
  -- ADR-025 rule, applied to the counter.
  v_actor := public.current_profile_id();

  if v_actor is null then
    raise exception
      'A payment must be recorded by a signed-in member of staff.'
      using errcode = 'P0001';
  end if;

  if auth.uid() is not null and not public.user_has_permission('payments:create') then
    raise exception 'Recording a payment requires the payments:create capability.'
      using errcode = 'P0001';
  end if;

  -- --- The loan -----------------------------------------------------------
  -- Locked for the rest of the transaction, so a concurrent payment against
  -- the same loan waits here rather than racing the allocation below.
  select * into v_loan from public.loans where id = p_loan_id for update;

  if not found then
    raise exception 'No such loan.' using errcode = 'P0001';
  end if;

  -- Only a live loan can receive money. A draft, a loan awaiting approval and
  -- an approved-but-undisbursed loan have had nothing paid out to repay; a
  -- cancelled loan was never agreed; and a cleared loan owes nothing, which
  -- the outstanding check below would catch anyway but which deserves its own
  -- message.
  if v_loan.status = 'cleared' then
    raise exception
      'Loan % is fully repaid. There is nothing left to pay.', v_loan.loan_number
      using errcode = 'P0001';
  end if;

  if v_loan.status <> 'active' then
    raise exception
      'A payment can only be recorded against an active loan; loan % is %.',
      v_loan.loan_number, v_loan.status
      using errcode = 'P0001';
  end if;

  -- --- Phase 7: the penalty, before any balance is read ------------------
  --
  -- This is the critical ordering in the whole phase. If a loan is already
  -- past its grace deadline, the charge exists as a matter of business rule
  -- whether or not anything has written it down yet — so it is written down
  -- *here*, before the outstanding balance is read, before the cap is
  -- applied, and before the receipt figures are frozen.
  --
  -- Without this a borrower could walk in after the grace period, pay the
  -- contractual balance to the shilling, and have the loan clear — escaping a
  -- penalty that was due, purely because no scheduled job had run. The
  -- materialisation shares this transaction and this loan's row lock, so the
  -- two cannot interleave.
  v_penalty_id := public.ensure_penalty_applied(p_loan_id);

  select * into v_client from public.clients where id = v_loan.client_id;

  if not found then
    raise exception 'The client on this loan no longer exists.' using errcode = 'P0001';
  end if;

  -- Note what is deliberately *not* checked: the client's status. A
  -- blacklisted or suspended borrower must still be able to repay — refusing
  -- their money would be both commercially absurd and a way to manufacture
  -- arrears. Eligibility gates lending, not repayment.

  -- --- The method and its reference ---------------------------------------
  -- Phase 10 adds Bank. The table constraint was widened in migration
  -- 20261010000200; this is the function's own copy of the same rule, which
  -- exists so the caller gets a sentence rather than a constraint name.
  -- Phase 7, F17. The channel is looked up in the register rather than
  -- compared against four literals, and the refusal names the channels that
  -- are actually configured and active, so an Owner who has just registered
  -- one is not told their own channel is unknown.
  select c.* into v_channel
  from public.payment_channels c
  where c.code = p_payment_method and c.is_active;

  if v_channel.code is null then
    raise exception
      'Payment channel "%" is not configured, or is retired. The channels in use are: %.',
      p_payment_method,
      coalesce((select pg_catalog.string_agg(c.code, ', ' order by c.sort_order, c.code)
                  from public.payment_channels c where c.is_active),
               'none configured')
      using errcode = 'P0001';
  end if;

  -- Normalised once, here, so every stored reference is comparable and the
  -- uniqueness rule cannot be defeated by whitespace or case. Trimmed and
  -- upper-cased; nothing else is stripped, because an internal character a
  -- network put there is part of the reference.
  v_reference := pg_catalog.upper(pg_catalog.btrim(coalesce(p_external_reference, '')));

  if v_reference = '' then
    v_reference := null;
  end if;

  -- Phase 7, F17. Whether a channel carries somebody else's reference is a
  -- column on its register row, not a comparison against a literal code, so
  -- a channel registered later states its own answer and neither this
  -- function nor its callers need changing. The refusals name the channel the
  -- operator chose rather than a code.
  if not v_channel.requires_external_reference then
    -- Forbidden rather than ignored. Silently dropping a reference a staff
    -- member typed would lose information they thought they had recorded.
    if v_reference is not null then
      raise exception
        '% payments carry no external reference. The payment number is the reference.',
        v_channel.name using errcode = 'P0001';
    end if;
  elsif v_reference is null then
    -- A channel that requires one arrives through somebody else's system and
    -- carries their reference. Without it a posting cannot be matched back to
    -- a statement, which is the whole of reconciliation, and a duplicate
    -- delivery cannot be told from a second genuine payment.
    raise exception
      '% payments need the external reference from the network or the bank. It is what makes the posting reconcilable and a duplicate detectable.',
      v_channel.name using errcode = 'P0001';
  elsif char_length(v_reference) < 4 then
    raise exception
      'That transaction reference is too short to identify a payment.'
      using errcode = 'P0001';
  end if;

  -- The duplicate check, stated explicitly so the message explains itself.
  -- The unique index is the real guarantee — it holds under concurrency,
  -- where this check alone would not.
  if v_reference is not null and exists (
    select 1 from public.loan_payments
    where payment_method = p_payment_method and external_reference = v_reference
  ) then
    raise exception
      'A % payment with reference % has already been recorded.',
      p_payment_method, v_reference
      using errcode = 'P0001';
  end if;

  -- --- The amount ---------------------------------------------------------
  if p_amount is null or p_amount <= 0 then
    raise exception 'A payment must be more than zero shillings.'
      using errcode = 'P0001';
  end if;

  -- Everything the borrower owes: the contract plus any unpaid penalty. The
  -- cap, the receipt figures and the clearance test are all this figure, so a
  -- penalty cannot be paid around.
  v_outstanding := public.loan_total_outstanding(p_loan_id);

  if v_outstanding <= 0 then
    raise exception
      'Loan % owes nothing further.', v_loan.loan_number
      using errcode = 'P0001';
  end if;

  -- No credit balances in this phase. A borrower offering more than they owe
  -- is told the balance rather than having the excess parked somewhere
  -- nothing in the system knows how to return.
  if p_amount > v_outstanding then
    raise exception
      'That is more than loan % still owes. The outstanding balance is % shillings.',
      v_loan.loan_number, v_outstanding
      using errcode = 'P0001';
  end if;

  -- The minimum: the remaining amount of the earliest unpaid **obligation**.
  -- Stated against the remainder rather than the nominal figure, so an
  -- obligation a previous overpayment part-covered accepts what is actually
  -- left of it.
  --
  -- Phase 7 widens the source from collections to obligations, which changes
  -- nothing while any collection is unpaid — a penalty's effective date is
  -- later than every due date, so it sorts last — and makes the rule say the
  -- right thing once the contract is settled and only a penalty remains: then
  -- the minimum is what is left of the penalty.
  select o.remaining_amount into v_minimum
  from public.loan_obligations o
  where o.loan_id = p_loan_id and o.remaining_amount > 0
  order by o.effective_date, o.obligation_rank, o.sequence_number
  limit 1;

  if v_minimum is not null and p_amount < v_minimum then
    raise exception
      'The smallest payment accepted now is % shillings, the amount still outstanding on the earliest unpaid obligation.',
      v_minimum
      using errcode = 'P0001';
  end if;

  -- --- Record the payment -------------------------------------------------
  -- The payment number is minted by the trigger; the receipt balances and the
  -- snapshots are computed here from figures this function derived.
  insert into public.loan_payments (
    loan_id, client_id, amount, payment_method, external_reference,
    idempotency_key, received_at, recorded_by,
    outstanding_before, outstanding_after,
    client_name_at_payment, recorded_by_label, notes
  )
  values (
    p_loan_id, v_loan.client_id, p_amount, p_payment_method, v_reference,
    -- Phase 7: `business_now()` rather than `pg_catalog.now()`. Still not
    -- caller-supplied — a clock the client controls would decide which
    -- collections a payment covers, and whether it beat a grace deadline —
    -- but now the same clock the delinquency comparisons use, so a payment's
    -- business date and the business date can never disagree.
    p_idempotency_key, public.business_now(), v_actor,
    v_outstanding, v_outstanding - p_amount,
    v_client.full_name, public.audit_actor_label(),
    nullif(pg_catalog.btrim(coalesce(p_notes, '')), '')
  )
  returning id into v_payment_id;

  -- --- Allocate it --------------------------------------------------------
  --
  -- One statement, not a loop. A payment settling a month of daily
  -- collections touches thirty rows, and a per-row insert would fire the
  -- append-only and audit triggers thirty times.
  --
  -- The running total is what makes this work without a loop: for each unpaid
  -- collection in due-date order, `before` is everything still owed on the
  -- *earlier* ones, so what this collection receives is whatever the payment
  -- has left after them — clamped to what it is owed, and floored at zero so
  -- collections beyond the payment's reach drop out.
  --
  -- `least`, `greatest` and `coalesce` are SQL constructs rather than
  -- functions: the parser resolves them, so they are deliberately unqualified
  -- even under `search_path = ''`. A `pg_catalog.`-qualified form of any of
  -- them does not exist and fails at parse time, which is how this was
  -- found. The same applies to `nullif`.
  with ordered as (
    select
      o.installment_id,
      o.penalty_id,
      o.remaining_amount,
      o.remaining_interest,
      o.remaining_penalty,
      pg_catalog.sum(o.remaining_amount) over (
        order by o.effective_date, o.obligation_rank, o.sequence_number
        rows between unbounded preceding and 1 preceding
      ) as owed_before
    from public.loan_obligations o
    where o.loan_id = p_loan_id
      and o.remaining_amount > 0
  ),
  taken as (
    select
      o.installment_id,
      o.penalty_id,
      o.remaining_interest,
      o.remaining_penalty,
      least(
        o.remaining_amount,
        greatest(p_amount - coalesce(o.owed_before, 0), 0)
      ) as take
    from ordered o
  )
  insert into public.payment_allocations (
    payment_id, installment_id, penalty_id, loan_id,
    allocated_amount, allocated_principal, allocated_interest, allocated_penalty
  )
  select
    v_payment_id,
    t.installment_id,
    t.penalty_id,
    p_loan_id,
    t.take,
    -- The three components, each a `least` of two integers, so they sum to the
    -- amount exactly with nothing to round. An obligation is either
    -- contractual or a penalty, never both, so at most one of the two `least`
    -- terms below is non-zero for any row:
    --
    --   a collection -> remaining_penalty is 0, so interest first, then principal
    --   a penalty    -> remaining_interest is 0, so the whole take is penalty
    --
    -- Principal is what is left over, which is what keeps a penalty from ever
    -- being recorded as principal or as contractual interest. The table's
    -- CHECK constraints refuse the row if it ever were.
    t.take
      - least(t.remaining_interest, t.take)
      - least(t.remaining_penalty, t.take),
    least(t.remaining_interest, t.take),
    least(t.remaining_penalty, t.take)
  from taken t
  where t.take > 0;

  -- --- Reconcile, inside the transaction ----------------------------------
  --
  -- The allocation above is exact by construction, but "by construction" is an
  -- argument and this is a ledger. A failure here rolls back the payment, its
  -- allocations and the audit entries together, so there is no partial
  -- posting and no misleading success in the trail.

  select pg_catalog.sum(allocated_amount) into v_allocated
  from public.payment_allocations
  where payment_id = v_payment_id;

  -- No unallocated money, and none invented.
  if v_allocated is distinct from p_amount then
    raise exception
      'Payment reconciliation failed: % shillings were recorded but % allocated.',
      p_amount, coalesce(v_allocated, 0)
      using errcode = 'P0001';
  end if;

  -- No obligation over-allocated, in total or in any component. Checked
  -- across the whole loan rather than only the rows this payment touched, so
  -- a pre-existing inconsistency cannot be built upon — and across penalties
  -- as well as collections, so a payment cannot over-cover a charge either.
  select o.obligation_kind, o.sequence_number, o.remaining_amount,
         o.remaining_principal, o.remaining_interest, o.remaining_penalty
    into v_mismatch
  from public.loan_obligations o
  where o.loan_id = p_loan_id
    and (
      o.remaining_amount < 0
      or o.remaining_principal < 0
      or o.remaining_interest < 0
      or o.remaining_penalty < 0
    )
  order by o.effective_date, o.obligation_rank, o.sequence_number
  limit 1;

  if v_mismatch is not null then
    raise exception
      'Payment reconciliation failed: % % is over-allocated (remaining amount %, principal %, interest %, penalty %).',
      v_mismatch.obligation_kind, v_mismatch.sequence_number,
      v_mismatch.remaining_amount, v_mismatch.remaining_principal,
      v_mismatch.remaining_interest, v_mismatch.remaining_penalty
      using errcode = 'P0001';
  end if;

  -- The headline reconciliation: posted payments equal posted allocations.
  v_after := public.loan_total_outstanding(p_loan_id);

  if v_after < 0 then
    raise exception
      'Payment reconciliation failed: the loan would owe % shillings.', v_after
      using errcode = 'P0001';
  end if;

  if v_after <> v_outstanding - p_amount then
    raise exception
      'Payment reconciliation failed: the balance moved from % to %, not to %.',
      v_outstanding, v_after, v_outstanding - p_amount
      using errcode = 'P0001';
  end if;

  -- --- Clearance ----------------------------------------------------------
  -- Automatic, in this same transaction, and never a manual act. The
  -- transition guard re-derives the balance itself before permitting it, so
  -- this cannot clear a loan that still owes money even if the arithmetic
  -- above were wrong.
  if v_after = 0 then
    update public.loans set status = 'cleared' where id = p_loan_id;
  end if;


  -- --- Phase 10: the ledger ----------------------------------------------
  --
  -- Last, after the allocations exist and after the reconciliation above has
  -- proved them, because the journal is posted *from* those allocations. A
  -- failure here rolls back the payment, its allocations, the clearance and
  -- the audit entries together.
  perform public.post_repayment_journal(v_payment_id);
  return v_payment_id;
end;
$$;


create or replace function public.post_savings_deposit(
  p_savings_account_id uuid,
  p_amount bigint,
  p_payment_method text,
  p_external_reference text,
  p_idempotency_key uuid,
  p_notes text default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_channel     public.payment_channels;
  v_account     public.savings_accounts;
  v_membership  public.memberships;
  v_actor       uuid;
  v_label       text;
  v_reference   text;
  v_txn_id      uuid;
  v_cash        uuid;
  v_liability   uuid;
  v_entry_id    uuid;
  v_date        date;
begin
  v_actor := public.current_profile_id();
  v_label := public.audit_actor_label();

  -- Authorisation first, and **above the replay shortcut below**, which is
  -- not an ordering detail. A caller who may not deposit must not be able to
  -- learn a transaction id by replaying a key either: the early return is a
  -- read of somebody else's movement, and putting it before this check would
  -- have made every posted deposit readable by any signed-in caller holding a
  -- key. The rule is: establish who is asking, then decide whether this is a
  -- retry of their own request.
  if v_actor is null and auth.uid() is not null then
    raise exception
      'A deposit must be recorded by a signed-in member of staff.'
      using errcode = 'P0001';
  end if;

  if auth.uid() is not null and not public.user_has_permission('savings:deposit') then
    raise exception 'Recording a deposit requires the savings:deposit capability.'
      using errcode = 'P0001';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('savings_txn_key:' || p_idempotency_key::text)
  );

  select id into v_txn_id
  from public.savings_transactions where idempotency_key = p_idempotency_key;

  -- The retry path. A lost response, a double tap, a replayed form: the money
  -- is recorded once and the caller gets the answer it would have had.
  if v_txn_id is not null then
    return v_txn_id;
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'A deposit must be more than zero shillings.'
      using errcode = 'P0001';
  end if;

  -- Locked for the rest of the transaction. A concurrent deposit or
  -- withdrawal on the same account waits here.
  select * into v_account
  from public.savings_accounts where id = p_savings_account_id for update;

  if not found then
    raise exception 'No such savings account.' using errcode = 'P0001';
  end if;

  if v_account.status = 'closed' then
    raise exception
      'Savings account % is closed.', v_account.account_number
      using errcode = 'P0001';
  end if;

  select * into v_membership
  from public.memberships where id = v_account.membership_id;

  if v_membership.status not in ('pending', 'active', 'suspended') then
    raise exception
      'Membership % has ended. Its savings account takes no further deposits.',
      v_membership.membership_number using errcode = 'P0001';
  end if;

  if not public.membership_policy_allows(public.savings_account_governing_policy(v_account.id), 'savings') then
    raise exception
      'Savings are not open under the policy version governing this account. The savings rules have not been decided.'
      using errcode = 'P0001';
  end if;

  -- --- The method and its reference ---------------------------------------
  -- Phase 7, F17. The channel is looked up in the register rather than
  -- compared against four literals, and the refusal names the channels that
  -- are actually configured and active, so an Owner who has just registered
  -- one is not told their own channel is unknown.
  select c.* into v_channel
  from public.payment_channels c
  where c.code = p_payment_method and c.is_active;

  if v_channel.code is null then
    raise exception
      'Payment channel "%" is not configured, or is retired. The channels in use are: %.',
      p_payment_method,
      coalesce((select pg_catalog.string_agg(c.code, ', ' order by c.sort_order, c.code)
                  from public.payment_channels c where c.is_active),
               'none configured')
      using errcode = 'P0001';
  end if;

  v_reference := pg_catalog.upper(pg_catalog.btrim(coalesce(p_external_reference, '')));
  if v_reference = '' then
    v_reference := null;
  end if;

  -- Phase 7, F17. Whether a channel carries somebody else's reference is a
  -- column on its register row, not a comparison against a literal code, so
  -- a channel registered later states its own answer and neither this
  -- function nor its callers need changing. The refusals name the channel the
  -- operator chose rather than a code.
  if not v_channel.requires_external_reference then
    if v_reference is not null then
      raise exception
        '% deposits carry no external reference. The transaction number is the reference.',
        v_channel.name using errcode = 'P0001';
    end if;
  elsif v_reference is null then
    raise exception
      '% deposits need the external reference from the network or the bank. It is what makes the line findable when the account is reconciled.',
      v_channel.name using errcode = 'P0001';
  elsif char_length(v_reference) < 4 then
    raise exception
      'That transaction reference is too short to identify a deposit.'
      using errcode = 'P0001';
  end if;

  v_cash := public.branch_cash_account(
    v_account.branch_id, public.payment_method_cash_kind(p_payment_method));
  v_liability := public.ledger_account_by_code('2100');
  v_date := public.business_date();

  -- The id is minted here rather than by the default, so the journal can
  -- name its source before the source row exists and the row can carry its
  -- entry id from the moment it is written.
  --
  -- The alternative — insert, post, then UPDATE the entry id back — would
  -- need the append-only trigger suspended for the duration, and
  -- `alter table ... disable trigger` takes an ACCESS EXCLUSIVE lock on the
  -- whole table. Every deposit in the business would serialise behind every
  -- other, and readers would block too. `journal_entries.source_id` carries
  -- no foreign key precisely so this ordering is available.
  v_txn_id := pg_catalog.gen_random_uuid();

  v_entry_id := public.post_journal(
    v_account.branch_id,
    v_date,
    'Member savings deposit — ' || v_account.account_number,
    'savings_deposit',
    v_txn_id,
    null,
    v_account.client_id,
    pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'account_id', v_cash, 'debit', p_amount, 'credit', 0,
        'memo', 'Savings received'),
      pg_catalog.jsonb_build_object(
        'account_id', v_liability, 'debit', 0, 'credit', p_amount,
        'memo', 'Member savings — ' || v_account.account_number)
    ),
    null, v_actor, v_label
  );

  insert into public.savings_transactions (
    id, savings_account_id, membership_id, client_id, branch_id,
    kind, amount, payment_method, cash_account_id, external_reference,
    idempotency_key, value_date, journal_entry_id,
    recorded_by, recorded_by_label, notes
  )
  values (
    v_txn_id, p_savings_account_id, v_account.membership_id, v_account.client_id,
    v_account.branch_id,
    'deposit', p_amount, p_payment_method, v_cash, v_reference,
    p_idempotency_key, v_date, v_entry_id, v_actor, v_label,
    nullif(pg_catalog.btrim(coalesce(p_notes, '')), '')
  );

  return v_txn_id;
end;
$$;


create or replace function public.post_savings_withdrawal(
  p_request_id uuid,
  p_payment_method text,
  p_external_reference text,
  p_idempotency_key uuid
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_channel   public.payment_channels;
  v_request   public.savings_withdrawal_requests;
  v_withdrawable bigint;
  v_policy_id uuid;
  v_account   public.savings_accounts;
  v_actor     uuid;
  v_label     text;
  v_reference text;
  v_txn_id    uuid;
  v_cash      uuid;
  v_liability uuid;
  v_entry_id  uuid;
  v_balance   bigint;
  v_date      date;
begin
  v_actor := public.current_profile_id();
  v_label := public.audit_actor_label();

  -- Authorisation above the replay shortcut, for the reason set out in
  -- `post_savings_deposit`: the early return reads a movement, so it has to
  -- sit behind the check that decides whether this caller may see one.
  if v_actor is null and auth.uid() is not null then
    raise exception
      'A withdrawal must be paid by a signed-in member of staff.'
      using errcode = 'P0001';
  end if;

  if auth.uid() is not null
     and not public.user_has_permission('savings:post_withdrawal') then
    raise exception
      'Paying a withdrawal requires the savings:post_withdrawal capability.'
      using errcode = 'P0001';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('savings_txn_key:' || p_idempotency_key::text)
  );

  select id into v_txn_id
  from public.savings_transactions where idempotency_key = p_idempotency_key;

  if v_txn_id is not null then
    return v_txn_id;
  end if;

  select * into v_request
  from public.savings_withdrawal_requests where id = p_request_id for update;

  if not found then
    raise exception 'No such withdrawal request.' using errcode = 'P0001';
  end if;

  if v_request.status <> 'approved' then
    raise exception
      'Withdrawal request % is %. Only an approved request is paid.',
      v_request.request_number, v_request.status using errcode = 'P0001';
  end if;

  if not public.user_can_see_branch(v_request.branch_id) then
    raise exception 'You cannot pay that branch''s withdrawal.' using errcode = '42501';
  end if;

  -- Serialize decisions that can reopen debt against withdrawal or bereavement payment.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('policy_client_financial:' || v_request.client_id::text)
  );

  perform public.lock_savings_capacity(v_request.savings_account_id);

  -- The account lock. Everything below reads the balance, so it is taken
  -- before the balance is read and held until the transaction commits.
  select * into v_account
  from public.savings_accounts where id = v_request.savings_account_id for update;

  if v_account.status <> 'active' then
    raise exception
      'Savings account % is %.', v_account.account_number, v_account.status
      using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.memberships m
    where m.id = v_account.membership_id and m.status = 'active'
  ) then
    raise exception 'A withdrawal needs an active membership.' using errcode = 'P0001';
  end if;

  v_policy_id := public.savings_account_governing_policy(v_account.id);
  if not public.membership_policy_allows(v_policy_id, 'savings') then
    raise exception 'Savings are not open under the governing policy.' using errcode = 'P0001';
  end if;

  -- The check that counts. The balance at request time was informative; this
  -- one is holding a lock, so a deposit withdrawn twice and two approved
  -- requests racing each other both stop here.
  select coalesce(sum(signed_amount), 0)::bigint into v_balance
  from public.savings_transactions
  where savings_account_id = v_request.savings_account_id;

  if v_request.amount > v_balance then
    raise exception
      'Savings account % now holds % shillings, which is less than the % approved. The balance moved after the decision.',
      v_account.account_number, v_balance, v_request.amount
      using errcode = 'P0001';
  end if;

  v_withdrawable := public.savings_withdrawable_amount(v_account.id);
  if v_withdrawable is null or v_request.amount > v_withdrawable then
    raise exception 'An outstanding loan or savings pledge now blocks this withdrawal.'
      using errcode = 'P0001';
  end if;

  -- Phase 7, F17. The channel is looked up in the register rather than
  -- compared against four literals, and the refusal names the channels that
  -- are actually configured and active, so an Owner who has just registered
  -- one is not told their own channel is unknown.
  select c.* into v_channel
  from public.payment_channels c
  where c.code = p_payment_method and c.is_active;

  if v_channel.code is null then
    raise exception
      'Payment channel "%" is not configured, or is retired. The channels in use are: %.',
      p_payment_method,
      coalesce((select pg_catalog.string_agg(c.code, ', ' order by c.sort_order, c.code)
                  from public.payment_channels c where c.is_active),
               'none configured')
      using errcode = 'P0001';
  end if;

  v_reference := pg_catalog.upper(pg_catalog.btrim(coalesce(p_external_reference, '')));
  if v_reference = '' then
    v_reference := null;
  end if;

  -- Phase 7, F17. Whether a channel carries somebody else's reference is a
  -- column on its register row, not a comparison against a literal code, so
  -- a channel registered later states its own answer and neither this
  -- function nor its callers need changing. The refusals name the channel the
  -- operator chose rather than a code.
  if not v_channel.requires_external_reference then
    if v_reference is not null then
      raise exception
        '% withdrawals carry no external reference. The transaction number is the reference.',
        v_channel.name using errcode = 'P0001';
    end if;
  elsif v_reference is null then
    raise exception
      '% withdrawals need the external reference from the network or the bank.',
      v_channel.name using errcode = 'P0001';
  elsif char_length(v_reference) < 4 then
    raise exception
      'That transaction reference is too short to identify a withdrawal.'
      using errcode = 'P0001';
  end if;

  v_cash := public.branch_cash_account(
    v_account.branch_id, public.payment_method_cash_kind(p_payment_method));

  -- Decision A. The company's own money, in the one account this withdrawal
  -- leaves. The checks above are all about the member's savings; none of them
  -- asks whether the business holds the cash to pay them.
  perform public.assert_spendable_account(v_cash, 'funding');
  perform public.assert_cash_funds_available(v_cash, v_request.amount);
  v_liability := public.ledger_account_by_code('2100');
  v_date := public.business_date();
  v_txn_id := pg_catalog.gen_random_uuid();

  v_entry_id := public.post_journal(
    v_account.branch_id,
    v_date,
    'Member savings withdrawal — ' || v_account.account_number,
    'savings_withdrawal',
    v_txn_id,
    null,
    v_account.client_id,
    pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'account_id', v_liability, 'debit', v_request.amount, 'credit', 0,
        'memo', 'Member savings — ' || v_account.account_number),
      pg_catalog.jsonb_build_object(
        'account_id', v_cash, 'debit', 0, 'credit', v_request.amount,
        'memo', 'Savings paid out')
    ),
    null, v_actor, v_label
  );

  insert into public.savings_transactions (
    id, savings_account_id, membership_id, client_id, branch_id,
    kind, amount, payment_method, cash_account_id, external_reference,
    idempotency_key, value_date, journal_entry_id, withdrawal_request_id,
    recorded_by, recorded_by_label
  )
  values (
    v_txn_id, v_request.savings_account_id, v_request.membership_id,
    v_request.client_id, v_request.branch_id,
    'withdrawal', v_request.amount, p_payment_method, v_cash, v_reference,
    p_idempotency_key, v_date, v_entry_id, p_request_id, v_actor, v_label
  );

  update public.savings_withdrawal_requests
     set status = 'paid',
         paid_transaction_id = v_txn_id,
         paid_at = pg_catalog.now()
   where id = p_request_id;

  return v_txn_id;
end;
$$;


create or replace function public.post_benefit_payment(
  p_claim_id uuid,
  p_payment_method text,
  p_external_reference text,
  p_idempotency_key uuid
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_channel   public.payment_channels;
  v_claim     public.benefit_claims;
  v_snapshot  public.benefit_assessment_snapshots;
  v_client    public.clients;
  v_actor     uuid;
  v_label     text;
  v_reference text;
  v_payment_id uuid;
  v_cash      uuid;
  v_expense   uuid;
  v_entry_id  uuid;
  v_date      date;
  v_recipient_kind text;
  v_recipient_name text;
  v_recipient_phone text;
  v_beneficiary_id uuid;
  v_beneficiary_number text;
  v_blocked   text;
begin
  v_actor := public.current_profile_id();
  v_label := public.audit_actor_label();

  -- Authorisation above the replay shortcut. ADR-056: the early return reads
  -- a payment record, so it sits behind the check that decides whether this
  -- caller may see one.
  if v_actor is null and auth.uid() is not null then
    raise exception
      'A benefit must be paid by a signed-in member of staff.'
      using errcode = 'P0001';
  end if;

  if auth.uid() is not null and not public.user_has_permission('benefits:pay') then
    raise exception
      'Paying a benefit requires the benefits:pay capability.'
      using errcode = 'P0001';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('benefit_payment_key:' || p_idempotency_key::text)
  );

  select id into v_payment_id
  from public.benefit_payments where idempotency_key = p_idempotency_key;

  if v_payment_id is not null then
    if not exists (
      select 1 from public.benefit_payments bp
      where bp.id = v_payment_id and bp.claim_id = p_claim_id
        and bp.payment_method = p_payment_method
        and coalesce(bp.external_reference, '') =
          pg_catalog.upper(pg_catalog.btrim(coalesce(p_external_reference, '')))
        and public.user_can_see_branch(bp.branch_id)
    ) then
      raise exception 'That receipt key belongs to another payment request.'
        using errcode = '42501';
    end if;
    return v_payment_id;
  end if;

  select * into v_claim from public.benefit_claims where id = p_claim_id for update;

  if not found then
    raise exception 'No such benefit claim.' using errcode = 'P0001';
  end if;

  if v_claim.status <> 'approved' then
    raise exception
      'Claim % is %. Only an approved claim is paid.',
      v_claim.claim_number, v_claim.status using errcode = 'P0001';
  end if;

  if not public.user_can_see_branch(v_claim.branch_id) then
    raise exception 'You cannot pay that branch''s claim.' using errcode = '42501';
  end if;

  -- Serialize decisions that can reopen debt against withdrawal or bereavement payment.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('policy_client_financial:' || v_claim.client_id::text)
  );

  -- The conditions that can change between approval and payment, re-asked at
  -- the moment the money moves: this benefit's gate, and rule 14's loan.
  v_blocked := public.benefit_payment_blocked_reason(p_claim_id);

  if v_blocked is not null then
    raise exception
      'Claim % cannot be paid. %', v_claim.claim_number, v_blocked
      using errcode = 'P0001';
  end if;

  select * into v_snapshot
  from public.benefit_assessment_snapshots where claim_id = p_claim_id;

  if not found then
    raise exception
      'Claim % has no assessment snapshot, so there is no authorised recipient or amount. Nothing is paid on a claim whose assessment is not on the record.',
      v_claim.claim_number using errcode = 'P0001';
  end if;

  if v_claim.approved_amount is null or v_claim.approved_amount <= 0 then
    raise exception
      'Claim % has no approved amount.', v_claim.claim_number using errcode = 'P0001';
  end if;

  if v_claim.approved_amount > v_snapshot.assessed_amount then
    raise exception
      'Claim % is approved for % but was assessed at %. A payment never exceeds the assessment it rests on.',
      v_claim.claim_number, v_claim.approved_amount, v_snapshot.assessed_amount
      using errcode = 'P0001';
  end if;

  -- The recipient, from the authorisation rather than from the live record.
  if v_claim.claim_type = 'member_bereavement' then
    if v_snapshot.beneficiary_id is null
       or v_snapshot.beneficiary_name is null
       or v_snapshot.beneficiary_phone is null then
      raise exception
        'Claim %''s assessment records no verified beneficiary, so there is nobody the business may pay.',
        v_claim.claim_number using errcode = 'P0001';
    end if;

    v_recipient_kind := 'beneficiary';
    v_recipient_name := v_snapshot.beneficiary_name;
    v_recipient_phone := v_snapshot.beneficiary_phone;
    v_beneficiary_id := v_snapshot.beneficiary_id;
    v_beneficiary_number := v_snapshot.beneficiary_number;
  else
    select * into v_client from public.clients where id = v_claim.client_id;

    if v_client.phone is null then
      raise exception
        'Client % has no telephone number on record, so the payment has no recipient detail to issue a receipt against.',
        v_client.client_number using errcode = 'P0001';
    end if;

    v_recipient_kind := 'member';
    v_recipient_name := v_client.full_name;
    v_recipient_phone := v_client.phone;
    v_beneficiary_id := null;
    v_beneficiary_number := null;
  end if;

  -- Phase 7, F17. The channel is looked up in the register rather than
  -- compared against four literals, and the refusal names the channels that
  -- are actually configured and active, so an Owner who has just registered
  -- one is not told their own channel is unknown.
  select c.* into v_channel
  from public.payment_channels c
  where c.code = p_payment_method and c.is_active;

  if v_channel.code is null then
    raise exception
      'Payment channel "%" is not configured, or is retired. The channels in use are: %.',
      p_payment_method,
      coalesce((select pg_catalog.string_agg(c.code, ', ' order by c.sort_order, c.code)
                  from public.payment_channels c where c.is_active),
               'none configured')
      using errcode = 'P0001';
  end if;

  v_reference := pg_catalog.upper(pg_catalog.btrim(coalesce(p_external_reference, '')));
  if v_reference = '' then
    v_reference := null;
  end if;

  -- Phase 7, F17. Whether a channel carries somebody else's reference is a
  -- column on its register row, not a comparison against a literal code, so
  -- a channel registered later states its own answer and neither this
  -- function nor its callers need changing. The refusals name the channel the
  -- operator chose rather than a code.
  if not v_channel.requires_external_reference then
    if v_reference is not null then
      raise exception
        '% benefit payments carry no external reference. The payment number is the reference.',
        v_channel.name using errcode = 'P0001';
    end if;
  elsif v_reference is null then
    raise exception
      '% benefit payments need the external reference from the network or the bank.',
      v_channel.name using errcode = 'P0001';
  elsif char_length(v_reference) < 4 then
    raise exception
      'That transaction reference is too short to identify a payment.'
      using errcode = 'P0001';
  end if;

  v_cash := public.branch_cash_account(
    v_claim.branch_id, public.payment_method_cash_kind(p_payment_method));

  -- Decision A. The funding account, before anything is posted.
  perform public.assert_spendable_account(v_cash, 'funding');
  perform public.assert_cash_funds_available(v_cash, v_claim.approved_amount);
  v_expense := public.benefit_expense_account(v_claim.claim_type);

  if v_expense is null then
    raise exception
      'There is no benefit expense account for a claim of type "%".', v_claim.claim_type
      using errcode = 'P0001';
  end if;

  v_date := public.business_date();
  v_payment_id := pg_catalog.gen_random_uuid();

  v_entry_id := public.post_journal(
    v_claim.branch_id,
    v_date,
    'Member benefit — ' || v_claim.claim_number || ' (' || v_claim.claim_type || ')',
    'benefit_payment',
    v_payment_id,
    -- No loan. A benefit payment is not a loan event, and attaching one would
    -- put it on the loan's own ledger view.
    null,
    v_claim.client_id,
    pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'account_id', v_expense,
        'debit', v_claim.approved_amount, 'credit', 0,
        'memo', 'Benefit — ' || v_claim.claim_number),
      pg_catalog.jsonb_build_object(
        'account_id', v_cash,
        'debit', 0, 'credit', v_claim.approved_amount,
        'memo', 'Benefit paid to ' || v_recipient_kind)
    ),
    null, v_actor, v_label
  );

  insert into public.benefit_payments (
    id, payment_number, claim_id, claim_number, claim_type,
    membership_id, client_id, branch_id, amount,
    recipient_kind, recipient_name, recipient_phone,
    recipient_beneficiary_id, recipient_beneficiary_number,
    payment_method, cash_account_id, expense_account_id, external_reference,
    idempotency_key, value_date, journal_entry_id,
    paid_by, paid_by_label
  )
  values (
    v_payment_id, 'BP000000', p_claim_id, v_claim.claim_number, v_claim.claim_type,
    v_claim.membership_id, v_claim.client_id, v_claim.branch_id,
    v_claim.approved_amount,
    v_recipient_kind, v_recipient_name, v_recipient_phone,
    v_beneficiary_id, v_beneficiary_number,
    p_payment_method, v_cash, v_expense, v_reference,
    p_idempotency_key, v_date, v_entry_id,
    v_actor, v_label
  );

  update public.benefit_claims
     set status = 'paid',
         payment_id = v_payment_id
   where id = p_claim_id;

  return v_payment_id;
end;
$$;


create or replace function public.post_meeting_fine_payment(
  p_fine_id uuid,
  p_amount bigint,
  p_payment_method text,
  p_external_reference text,
  p_idempotency_key uuid
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_channel   public.payment_channels;
  v_fine      public.meeting_fines;
  v_existing  public.meeting_fine_payments;
  v_actor     uuid;
  v_label     text;
  v_reference text;
  v_payment_id uuid;
  v_cash      uuid;
  v_income    uuid;
  v_entry_id  uuid;
  v_date      date;
  v_remaining bigint;
begin
  v_actor := public.current_profile_id();
  v_label := public.audit_actor_label();

  -- Authorisation above the replay shortcut: the early return reads a payment
  -- record, so it sits behind the check that decides whether this caller may
  -- see one.
  if v_actor is null and auth.uid() is not null then
    raise exception
      'A fine payment must be received by a signed-in member of staff.'
      using errcode = 'P0001';
  end if;

  if auth.uid() is not null and not public.user_has_permission('fines:collect') then
    raise exception
      'Recording a fine payment requires the fines:collect capability.'
      using errcode = '42501';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('meeting_fine_payment_key:' || p_idempotency_key::text)
  );

  select * into v_existing
  from public.meeting_fine_payments where idempotency_key = p_idempotency_key;

  if found then
    if not public.user_can_see_branch(v_existing.branch_id) then
      raise exception 'You cannot read that branch''s fine payments.' using errcode = '42501';
    end if;
    if v_existing.fine_id is distinct from p_fine_id
       or v_existing.amount is distinct from p_amount
       or v_existing.payment_method is distinct from p_payment_method
       or v_existing.external_reference is distinct from
          nullif(upper(btrim(coalesce(p_external_reference, ''))), '') then
      raise exception 'This idempotency key belongs to a different payment request.'
        using errcode = 'P0001';
    end if;
    return v_existing.id;
  end if;

  select * into v_fine from public.meeting_fines where id = p_fine_id for update;

  if not found then
    raise exception 'No such fine.' using errcode = 'P0001';
  end if;

  if not public.user_can_see_branch(v_fine.branch_id) then
    raise exception 'You cannot collect that branch''s fines.' using errcode = '42501';
  end if;

  if v_fine.status = 'cancelled' then
    raise exception
      'Fine % was cancelled. There is nothing to collect.',
      v_fine.fine_number using errcode = 'P0001';
  end if;

  v_remaining := v_fine.amount - v_fine.amount_paid;

  if v_remaining <= 0 then
    raise exception
      'Fine % is settled in full. A second collection would be the member paying twice.',
      v_fine.fine_number using errcode = 'P0001';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'A payment must be more than zero shillings.'
      using errcode = 'P0001';
  end if;

  if p_amount > v_remaining then
    raise exception
      'Fine % has % shillings outstanding. A payment of % would collect more than is owed.',
      v_fine.fine_number, v_remaining, p_amount using errcode = 'P0001';
  end if;

  -- Phase 7, F17. The channel is looked up in the register rather than
  -- compared against four literals, and the refusal names the channels that
  -- are actually configured and active, so an Owner who has just registered
  -- one is not told their own channel is unknown.
  select c.* into v_channel
  from public.payment_channels c
  where c.code = p_payment_method and c.is_active;

  if v_channel.code is null then
    raise exception
      'Payment channel "%" is not configured, or is retired. The channels in use are: %.',
      p_payment_method,
      coalesce((select pg_catalog.string_agg(c.code, ', ' order by c.sort_order, c.code)
                  from public.payment_channels c where c.is_active),
               'none configured')
      using errcode = 'P0001';
  end if;

  v_reference := pg_catalog.upper(pg_catalog.btrim(coalesce(p_external_reference, '')));
  if v_reference = '' then
    v_reference := null;
  end if;

  -- Phase 7, F17. Whether a channel carries somebody else's reference is a
  -- column on its register row, not a comparison against a literal code, so
  -- a channel registered later states its own answer and neither this
  -- function nor its callers need changing. The refusals name the channel the
  -- operator chose rather than a code.
  if not v_channel.requires_external_reference then
    if v_reference is not null then
      raise exception
        '% payments carry no external reference. The payment number is the reference.',
        v_channel.name using errcode = 'P0001';
    end if;
  elsif v_reference is null then
    raise exception
      '% payments need the external reference from the network or the bank.',
      v_channel.name using errcode = 'P0001';
  elsif char_length(v_reference) < 4 then
    raise exception
      'That transaction reference is too short to identify a payment.'
      using errcode = 'P0001';
  end if;

  v_cash := public.branch_cash_account(
    v_fine.branch_id, public.payment_method_cash_kind(p_payment_method));
  v_income := public.ledger_account_by_code('4400');

  if v_income is null then
    raise exception 'There is no meeting fine income account.' using errcode = 'P0001';
  end if;

  v_date := public.business_date();
  v_payment_id := pg_catalog.gen_random_uuid();

  -- The one entry a fine ever produces. Recognised on receipt, as 4200
  -- Penalty Income is: an assessed fine is a charge, not income.
  v_entry_id := public.post_journal(
    v_fine.branch_id,
    v_date,
    'Meeting fine — ' || v_fine.fine_number || ' (' || v_fine.meeting_number || ')',
    'other_income',
    v_payment_id,
    null,
    v_fine.client_id,
    pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'account_id', v_cash,
        'debit', p_amount, 'credit', 0,
        'memo', 'Fine received by ' || p_payment_method),
      pg_catalog.jsonb_build_object(
        'account_id', v_income,
        'debit', 0, 'credit', p_amount,
        'memo', 'Meeting fine — ' || v_fine.fine_number)
    ),
    null, v_actor, v_label
  );

  insert into public.meeting_fine_payments (
    id, payment_number, fine_id, fine_number,
    membership_id, client_id, branch_id,
    amount, payment_method, cash_account_id, income_account_id,
    external_reference, idempotency_key, value_date, journal_entry_id,
    received_by, received_by_label
  )
  values (
    v_payment_id, 'FP000000', p_fine_id, v_fine.fine_number,
    v_fine.membership_id, v_fine.client_id, v_fine.branch_id,
    p_amount, p_payment_method, v_cash, v_income,
    v_reference, p_idempotency_key, v_date, v_entry_id,
    v_actor, v_label
  );

  update public.meeting_fines
     set amount_paid = amount_paid + p_amount,
         status = case
           when amount_paid + p_amount >= amount then 'paid'
           else 'outstanding'
         end
   where id = p_fine_id;

  return v_payment_id;
end;
$$;


create or replace function public.record_membership_fee(
  p_membership_id uuid,
  p_amount bigint,
  p_payment_method text,
  p_external_reference text,
  p_idempotency_key uuid,
  p_notes text default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_channel    public.payment_channels;
  v_membership public.memberships;
  v_client     public.clients;
  v_policy     public.membership_policy_versions;
  v_actor      uuid;
  v_label      text;
  v_reference  text;
  v_receipt_id uuid;
  v_account    uuid;
  v_income     uuid;
  v_entry_id   uuid;
  v_date       date;
begin
  -- --- Idempotency, before anything else ---------------------------------
  -- The lock is on the key, so two deliveries of one submission serialise
  -- here rather than racing to the unique constraint.
  -- --- The actor ----------------------------------------------------------
  --
  -- Established, and authorised, **before** the replay shortcut below. The
  -- early return hands back a receipt id, which is a read of a document; a
  -- caller who may not collect a fee must not reach one by replaying a key.
  -- The lock and the lookup follow the check, not the other way round.
  v_actor := public.current_profile_id();
  v_label := public.audit_actor_label();

  if v_actor is null and auth.uid() is not null then
    raise exception
      'A registration fee must be recorded by a signed-in member of staff.'
      using errcode = 'P0001';
  end if;

  if auth.uid() is not null
     and not public.user_has_permission('membership:create') then
    raise exception
      'Collecting a registration fee requires the membership:create capability.'
      using errcode = 'P0001';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('membership_fee_key:' || p_idempotency_key::text)
  );

  select id into v_receipt_id
  from public.membership_fee_receipts
  where idempotency_key = p_idempotency_key;

  if v_receipt_id is not null then
    return v_receipt_id;
  end if;

  -- --- The membership -----------------------------------------------------
  select * into v_membership
  from public.memberships where id = p_membership_id for update;

  if not found then
    raise exception 'No such membership.' using errcode = 'P0001';
  end if;

  if v_membership.status not in ('pending', 'active', 'suspended') then
    raise exception
      'Membership % has ended. A registration fee cannot be taken against it.',
      v_membership.membership_number using errcode = 'P0001';
  end if;

  select * into v_client from public.clients where id = v_membership.client_id;

  if not found then
    raise exception 'The client on this membership no longer exists.'
      using errcode = 'P0001';
  end if;

  -- --- The terms ----------------------------------------------------------
  select * into v_policy
  from public.membership_policy_versions
  where id = v_membership.policy_version_id;

  if not public.membership_policy_allows(v_membership.policy_version_id, 'enrolment') then
    raise exception
      'Policy version % does not open enrolment, so no registration fee can be taken under it.',
      v_policy.version using errcode = 'P0001';
  end if;

  -- The published figure, not the caller's. The whole point of versioning the
  -- policy is that this number is not a parameter.
  if p_amount is distinct from v_policy.registration_fee then
    raise exception
      'The registration fee under policy version % is % shillings, not %.',
      v_policy.version, v_policy.registration_fee, coalesce(p_amount, 0)
      using errcode = 'P0001';
  end if;

  -- --- The method and its reference ---------------------------------------
  -- Phase 7, F17. The channel is looked up in the register rather than
  -- compared against four literals, and the refusal names the channels that
  -- are actually configured and active, so an Owner who has just registered
  -- one is not told their own channel is unknown.
  select c.* into v_channel
  from public.payment_channels c
  where c.code = p_payment_method and c.is_active;

  if v_channel.code is null then
    raise exception
      'Payment channel "%" is not configured, or is retired. The channels in use are: %.',
      p_payment_method,
      coalesce((select pg_catalog.string_agg(c.code, ', ' order by c.sort_order, c.code)
                  from public.payment_channels c where c.is_active),
               'none configured')
      using errcode = 'P0001';
  end if;

  v_reference := pg_catalog.upper(pg_catalog.btrim(coalesce(p_external_reference, '')));
  if v_reference = '' then
    v_reference := null;
  end if;

  -- Phase 7, F17. Whether a channel carries somebody else's reference is a
  -- column on its register row, not a comparison against a literal code, so
  -- a channel registered later states its own answer and neither this
  -- function nor its callers need changing. The refusals name the channel the
  -- operator chose rather than a code.
  if not v_channel.requires_external_reference then
    if v_reference is not null then
      raise exception
        '% payments carry no external reference. The receipt number is the reference.',
        v_channel.name using errcode = 'P0001';
    end if;
  elsif v_reference is null then
    raise exception
      '% payments need the external reference from the network or the bank. It is what makes the line findable when the account is reconciled.',
      v_channel.name using errcode = 'P0001';
  elsif char_length(v_reference) < 4 then
    raise exception
      'That transaction reference is too short to identify a payment.'
      using errcode = 'P0001';
  end if;

  -- --- Where the money landed ---------------------------------------------
  v_account := public.branch_cash_account(
    v_membership.branch_id,
    public.payment_method_cash_kind(p_payment_method));

  v_income := public.ledger_account_by_code('4340');
  v_date := public.business_date();

  -- --- The journal, then the receipt --------------------------------------
  --
  -- The id is minted here rather than by the column default, so the journal
  -- can name its source before the source row exists and the receipt can
  -- carry its entry id from the moment it is written. Writing the row first
  -- and updating the entry id back would mean a receipt that is, for an
  -- instant, a document with no accounting behind it — and the guard above
  -- refuses that update anyway, because a receipt is evidence rather than a
  -- working record. `journal_entries.source_id` carries no foreign key
  -- precisely so this ordering is available.
  v_receipt_id := pg_catalog.gen_random_uuid();

  v_entry_id := public.post_journal(
    v_membership.branch_id,
    v_date,
    'Membership registration fee — ' || v_membership.membership_number,
    'membership_fee',
    v_receipt_id,
    null,
    v_membership.client_id,
    pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'account_id', v_account, 'debit', p_amount, 'credit', 0,
        'memo', 'Registration fee received'),
      pg_catalog.jsonb_build_object(
        'account_id', v_income, 'debit', 0, 'credit', p_amount,
        'memo', 'Membership registration fee income')
    ),
    null, v_actor, v_label
  );

  insert into public.membership_fee_receipts (
    id, membership_id, client_id, branch_id, policy_version_id,
    amount, payment_method, receiving_account_id, external_reference,
    idempotency_key, business_date, journal_entry_id,
    recorded_by, recorded_by_label, client_name_at_payment, notes
  )
  values (
    v_receipt_id, p_membership_id, v_membership.client_id, v_membership.branch_id,
    v_membership.policy_version_id,
    p_amount, p_payment_method, v_account, v_reference,
    p_idempotency_key, v_date, v_entry_id,
    v_actor, v_label, v_client.full_name,
    nullif(pg_catalog.btrim(coalesce(p_notes, '')), '')
  );

  return v_receipt_id;
end;
$$;

revoke all on function public.post_payment(uuid, bigint, text, text, uuid, text)
  from public, anon;
revoke all on function public.post_savings_deposit(uuid, bigint, text, text, uuid, text)
  from public, anon;
revoke all on function public.post_savings_withdrawal(uuid, text, text, uuid)
  from public, anon;
revoke all on function public.post_benefit_payment(uuid, text, text, uuid)
  from public, anon;
revoke all on function public.post_meeting_fine_payment(uuid, bigint, text, text, uuid)
  from public, anon;
revoke all on function public.record_membership_fee(uuid, bigint, text, text, uuid, text)
  from public, anon;


-- ---------------------------------------------------------------------------
-- 11. The helpers read the registers
-- ---------------------------------------------------------------------------
--
-- `payment_method_cash_kind` was the mapping, written as a CASE over the four
-- codes. It is now the `cash_kind` column of the channel's row, which is where
-- the mapping was always going to have to live once a channel could be
-- registered: a new channel names the kind of account its money lands in, and
-- this function reports it.
--
-- IMMUTABLE becomes STABLE, for the same reason
-- `agency_category_income_code` did in 20261204160000: a function that reads a
-- table cannot promise the same answer forever. Nothing depended on the
-- promise — no index, no generated column and no CHECK constraint calls it;
-- `grep -rn payment_method_cash_kind supabase/migrations` finds only call
-- sites inside other functions — so the weakening costs nothing. It stays a
-- SECURITY INVOKER `sql` function, because `payment_channels` is readable by
-- every signed-in staff member (section 13): the register is the dropdown.

create or replace function public.payment_method_cash_kind(p_method text)
returns text
language sql
stable
set search_path = ''
as $$
  select c.cash_kind
    from public.payment_channels c
   where c.code = p_method;
$$;

comment on function public.payment_method_cash_kind(text) is
  'The cash kind a payment through this channel lands in, read from the channel register (Phase 7, F17). Was a CASE over four literal codes; STABLE rather than IMMUTABLE because it now reads a table.';

revoke all on function public.payment_method_cash_kind(text) from public, anon, authenticated;
grant execute on function public.payment_method_cash_kind(text) to authenticated;

-- `register_receipt_restrictions` listed the four kinds whose receipts a
-- supervisor confirms, excluding `agency_float` (the provider's money, not the
-- business's) and `in_transit` (already confirmed on its way out of the till).
-- That judgement is now `cash_account_kinds.confirms_receipts`, so a kind
-- registered later states its own answer and this function stops being a place
-- anybody has to remember to edit.
--
-- Everything else is the live definition unchanged: the
-- `receipt_requires_confirmation` gate, the back-dated-history exemption, the
-- debit-side-only filter and the idempotent `on conflict do nothing`.

create or replace function public.register_receipt_restrictions(
  p_entry_id uuid,
  p_source_type text,
  p_branch_id uuid,
  p_recorded_by uuid,
  p_recorded_by_label text,
  p_entry_date date default null
)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_rows integer := 0;
begin
  if not public.receipt_requires_confirmation(p_source_type) then
    return 0;
  end if;

  -- History, not a receipt. See the header.
  if p_entry_date is not null and p_entry_date < public.business_date() then
    return 0;
  end if;

  insert into public.cash_receipt_confirmations
    (journal_entry_id, account_id, branch_id, amount, source_type,
     recorded_by, recorded_by_label)
  select p_entry_id, l.account_id, p_branch_id, (l.debit - l.credit), p_source_type,
         p_recorded_by, coalesce(p_recorded_by_label, 'system')
    from public.journal_lines l
    join public.ledger_accounts a on a.id = l.account_id
    -- Phase 7, F17. Was an IN list of the four customer-facing kinds, written
    -- out in the function. An inner join, so a NULL cash_kind still falls
    -- out, exactly as that list excluded it.
    join public.cash_account_kinds k on k.code = a.cash_kind and k.confirms_receipts
   where l.entry_id = p_entry_id
     and l.debit > l.credit
  on conflict (journal_entry_id, account_id) do nothing;

  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;

comment on function public.register_receipt_restrictions(uuid, text, uuid, uuid, text, date) is
  'Opens a supervisor confirmation for every cash account a receipt debited, where the cash kind says receipts into it are confirmed (Phase 7, F17: was a list of four literal kinds).';

revoke all on function
  public.register_receipt_restrictions(uuid, text, uuid, uuid, text, date)
  from public, anon, authenticated;

-- `notify_low_float` read the floor from a CASE over the five
-- `finance_settings` columns. Two consequences, one of them a live defect:
--
--   * `in_transit`, added by 20261120000200, has no branch in that CASE. Every
--     cash-in-transit account has therefore been silently exempt from
--     low-balance monitoring since the day the kind was introduced — not
--     refused, not warned about, simply never checked, because
--     `v_threshold is null` falls through to `continue`.
--   * A kind registered in Phase 7 would have been exempt for the same reason,
--     and nothing would have said so.
--
-- Reading `finance_low_balance_thresholds` fixes both structurally. A kind
-- with no row is still skipped — a floor is a judgement, and inventing one for
-- `in_transit` here would be setting a policy nobody has asked for — but the
-- absence is now a missing row an Owner can see and fill, rather than a
-- missing branch in a CASE nobody can see.
--
-- It also gains per-account floors: the account-specific row wins over the
-- kind-level one, which is what scenario 17 asks for when a branch's second
-- till or a newly registered line needs its own figure.

create or replace function public.notify_low_float()
returns trigger
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row record;
  v_threshold bigint;
  v_balance bigint;
  v_date date;
begin
  v_date := public.business_date();

  for v_row in
    select distinct a.id, a.name, a.cash_kind, a.branch_id
      from inserted i
      join public.ledger_accounts a on a.id = i.account_id
     where a.cash_kind is not null
  loop
    -- Phase 7, F17. The account's own floor if one is set, otherwise the
    -- floor for its kind. `nulls last` is what makes that precedence: the
    -- account-specific row sorts first because its `account_id` is not null.
    select t.threshold into v_threshold
      from public.finance_low_balance_thresholds t
     where t.cash_kind = v_row.cash_kind
       and (t.account_id = v_row.id or t.account_id is null)
     order by t.account_id nulls last
     limit 1;

    if v_threshold is null then
      continue;
    end if;

    select b.balance into v_balance
      from public.ledger_account_balances b
     where b.account_id = v_row.id;

    if coalesce(v_balance, 0) <= v_threshold then
      perform public.raise_notification(
        'low_float', 'attention',
        pg_catalog.format('%s is low', v_row.name),
        pg_catalog.format('UGX %s left, against a floor of UGX %s.',
          pg_catalog.to_char(coalesce(v_balance, 0), 'FM999,999,999,999'),
          pg_catalog.to_char(v_threshold, 'FM999,999,999,999')),
        'ledger:view', 'ledger_account', v_row.id,
        -- Once per account per business day. Nothing enforces a floor — a
        -- float running low is a thing to know about rather than a thing to
        -- refuse, as Phase 11 put it — so the notification is the whole
        -- mechanism and it must not become noise.
        pg_catalog.format('float:%s:%s', v_row.id, v_date),
        null, v_row.branch_id
      );
    end if;
  end loop;

  return null;
end;
$$;

comment on function public.notify_low_float() is
  'Raises a low-balance notification once per cash account per business day, against the floor in finance_low_balance_thresholds — the account''s own if one is set, otherwise its kind''s (Phase 7, F17: was a CASE over five finance_settings columns, which silently exempted in_transit).';

revoke all on function public.notify_low_float() from public, anon, authenticated;



-- `assert_cash_account()` and `assert_spendable_account()` each refused two
-- cash kinds by name, with two sentences apiece that are among the best
-- refusals in the schema: float moves through the agency module, and money on
-- its way to the bank is not spendable until the bank has cleared it. Both
-- sentences are kept exactly. What changes is that the question "may money be
-- moved through an account of this kind" is read from
-- `cash_account_kinds.spendable_at_counter` rather than compared against two
-- literals, so a kind registered in Phase 7 is not admitted into a financial
-- guard by default, and the guard's own message names the kind.
--
-- The two refusals are kept apart rather than merged because a reader who has
-- been told the wrong thing twice learns nothing: the generic message is used
-- only for a kind registered after Phase 7, which has no established story to
-- tell.

create or replace function public.assert_cash_account(
  p_account_id uuid,
  p_role text
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  r record;
begin
  select a.cash_kind, a.status, a.name, a.is_postable,
         k.name as kind_name, k.spendable_at_counter
    into r
    from public.ledger_accounts a
    left join public.cash_account_kinds k on k.code = a.cash_kind
   where a.id = p_account_id;

  if r is null then
    raise exception 'The % account does not exist.', p_role using errcode = 'P0001';
  end if;

  if r.cash_kind is null then
    raise exception
      '% is not a cash account, so money cannot be % it.', r.name,
      case p_role when 'source' then 'taken out of' else 'put into' end
      using errcode = 'P0001';
  end if;

  if not r.spendable_at_counter then
    -- The two sentences the schema has carried since Phase 4A and Decision A,
    -- unchanged. The kind is read from the register; which message to give is
    -- still decided by which kind it is, because these two have histories a
    -- generic sentence would lose.
    if r.cash_kind = 'agency_float' then
      raise exception
        '% is an agency float account. Float is moved through the agency services module, not through a cash transfer.',
        r.name
        using errcode = 'P0001';
    elsif r.cash_kind = 'in_transit' then
      raise exception
        '% is Cash in Transit. Money reaches it by recording a bank deposit and leaves it only when a different officer verifies the bank''s clearance or the physical return of the cash.',
        r.name
        using errcode = 'P0001';
    end if;

    raise exception
      '% holds %, which the register does not mark as spendable at the counter. Money of this kind is moved by the workflow that owns it, not by a cash transfer.',
      r.name, r.kind_name
      using errcode = 'P0001';
  end if;

  if r.status <> 'active' or not r.is_postable then
    raise exception '% is not active, so it cannot be used.', r.name
      using errcode = 'P0001';
  end if;
end;
$$;

comment on function public.assert_cash_account(uuid, text) is
  'Refuses an account a cash transfer, an expense, an income receipt or a cash reconciliation may not touch: one with no cash kind, one whose kind the register does not mark spendable at the counter, and one that is not active and postable. Phase 7, F17: the kind is read from cash_account_kinds rather than compared against agency_float and in_transit by name.';

revoke all on function public.assert_cash_account(uuid, text)
  from public, anon, authenticated;

create or replace function public.assert_spendable_account(
  p_account_id uuid,
  p_role text
)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r record;
begin
  select a.cash_kind, a.status, a.name, a.is_postable,
         k.name as kind_name, k.spendable_at_counter
    into r
    from public.ledger_accounts a
    left join public.cash_account_kinds k on k.code = a.cash_kind
   where a.id = p_account_id;

  if r is null then
    raise exception 'The % account does not exist.', coalesce(p_role, 'funding')
      using errcode = 'P0001';
  end if;

  if r.cash_kind is null then
    raise exception '% is not a cash account, so money cannot be paid out of it.', r.name
      using errcode = 'P0001';
  end if;

  if not r.spendable_at_counter then
    if r.cash_kind = 'agency_float' then
      raise exception
        '% is an agency float account. Float is moved through the agency services module, not paid out at the counter.',
        r.name using errcode = 'P0001';
    elsif r.cash_kind = 'in_transit' then
      raise exception
        '% holds money on its way to the bank. It is not spendable until the bank has cleared it, and it can only be moved by a verified clearance or a verified physical return.',
        r.name using errcode = 'P0001';
    end if;

    raise exception
      '% holds %, which the register does not mark as spendable at the counter. Nothing is paid out of it at the counter.',
      r.name, r.kind_name
      using errcode = 'P0001';
  end if;

  if r.status <> 'active' or not r.is_postable then
    raise exception '% is not active, so it cannot be used.', r.name
      using errcode = 'P0001';
  end if;
end;
$$;

comment on function public.assert_spendable_account(uuid, text) is
  'Refuses to pay money out of an account that is not the business''s own spendable cash. Phase 7, F17: spendability is cash_account_kinds.spendable_at_counter rather than two kind codes written into the function.';

revoke all on function public.assert_spendable_account(uuid, text)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 12. A registered kind gets its accounts, and keeps its uniqueness rule
-- ---------------------------------------------------------------------------
--
-- Registering a cash kind is not enough to make a channel that maps to it
-- usable: `branch_cash_account()` refuses a branch that has no active account
-- of the kind, and before Phase 7 the only things that ever minted one were a
-- one-off insert in 20261010000200 (Head Office, five kinds) and
-- `ensure_branch_transit_account()` (one kind, prefix written into the
-- function). A newly registered kind would have had no account anywhere, and
-- the first payment through its channel would have been refused with
-- "This branch has no active X account" and no way to create one.
--
-- `ensure_branch_cash_account()` is `ensure_branch_transit_account()` with the
-- kind as an argument and the prefix read from the register. The older
-- function is left alone: it is cited by the transit workflow, its `on
-- conflict (branch_id) where cash_kind = 'in_transit'` targets an index this
-- one cannot assume, and replacing a working function to save a dozen lines is
-- not what F17 asks for.

create or replace function public.ensure_branch_cash_account(
  p_branch_id uuid,
  p_cash_kind text
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_kind public.cash_account_kinds;
  v_id   uuid;
  b      record;
begin
  if not public.user_has_permission('finance:settings') then
    raise exception
      'Opening a branch cash account requires the finance:settings capability.'
      using errcode = 'P0001';
  end if;

  select k.* into v_kind
    from public.cash_account_kinds k
   where k.code = p_cash_kind;

  if v_kind.code is null then
    raise exception
      'Cash kind "%" is not in the register, so there is no chart prefix to open an account under.',
      p_cash_kind using errcode = 'P0001';
  end if;

  if not v_kind.is_active then
    raise exception
      '"%" is retired. A retired kind keeps its accounts and its history; it is offered for nothing new.',
      v_kind.name using errcode = 'P0001';
  end if;

  if not v_kind.branch_provisioned then
    raise exception
      '% accounts are not opened per branch. One belongs to a registered provider account or line, and open_agency_agent_line() opens it.',
      v_kind.name using errcode = 'P0001';
  end if;

  select br.id, br.branch_code, br.name into b
    from public.branches br
   where br.id = p_branch_id;

  if b.id is null then
    raise exception 'No such branch.' using errcode = 'P0001';
  end if;

  -- Serialised on the branch and the kind, so two operators opening the same
  -- account at the same moment produce one account and the same answer. The
  -- same lock the trigger below takes, so the two cannot interleave.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('cash_account:' || p_branch_id::text || ':' || p_cash_kind)
  );

  select a.id into v_id
    from public.ledger_accounts a
   where a.branch_id = p_branch_id
     and a.cash_kind = p_cash_kind
     and a.status = 'active'
   order by a.code
   limit 1;

  if v_id is not null then
    return v_id;
  end if;

  insert into public.ledger_accounts
    (code, name, account_type, normal_side, cash_kind, branch_id,
     is_postable, status, description)
  values
    (v_kind.account_code_prefix || '-' || b.branch_code,
     v_kind.name || ' — ' || b.name,
     'asset', 'debit', p_cash_kind, b.id, true, 'active',
     'Opened by the cash-kind register (Phase 7, F17). ' ||
       coalesce(v_kind.description, v_kind.name || ' held at this branch.'))
  returning id into v_id;

  return v_id;
end;
$$;

comment on function public.ensure_branch_cash_account(uuid, text) is
  'Opens the branch account for a cash kind, under <prefix>-<branch_code>, idempotently and under lock; returns the existing one if there is one. Phase 7, F17: generalises ensure_branch_transit_account() so a kind registered on the settings screen becomes usable without a migration. Requires finance:settings.';

revoke all on function public.ensure_branch_cash_account(uuid, text)
  from public, anon, authenticated;
grant execute on function public.ensure_branch_cash_account(uuid, text) to authenticated;


-- The uniqueness rule, as a property rather than three literal codes.
--
-- `ledger_accounts_one_wallet_per_branch` stays exactly as it is, and for the
-- three kinds it covers it remains the guarantee. For every other kind —
-- `in_transit`, which has its own one-per-branch index, and anything
-- registered in Phase 7 or later — this trigger is the whole of the rule, and
-- the advisory lock is what makes it hold under concurrency: every writer to
-- `ledger_accounts` passes through here, so two concurrent inserts for the
-- same branch and kind serialise rather than both finding nothing.
--
-- ## Why AFTER, not BEFORE
--
-- A BEFORE trigger runs ahead of the table's CHECK constraints and of every
-- unique index, so this one would have pre-empted them: an attempt to open a
-- second Cash at Hand account that was *also* typed as a liability would have
-- been refused for the wrong reason, and `ledger_accounts_cash_is_asset`
-- would never have been reached. Firing AFTER leaves each existing
-- constraint's own message in front of the reason it describes, and only
-- then adds this rule for the kinds no constraint covers.
--
-- Deferring the lock to AFTER costs nothing: the lock is transaction-scoped
-- either way, so a second writer still blocks on it until the first commits
-- and then counts the row the first inserted.
create or replace function public.ledger_account_one_per_kind()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_single boolean;
  v_name   text;
  v_taken  text;
begin
  if new.cash_kind is null or new.branch_id is null then
    return new;
  end if;

  if tg_op = 'UPDATE'
     and new.cash_kind is not distinct from old.cash_kind
     and new.branch_id is not distinct from old.branch_id
     and new.status is not distinct from old.status then
    return new;
  end if;

  if new.status <> 'active' then
    return new;
  end if;

  select k.single_account_per_branch, k.name into v_single, v_name
    from public.cash_account_kinds k
   where k.code = new.cash_kind;

  -- A kind absent from the register is the foreign key's refusal to make, not
  -- this trigger's. A kind that allows several accounts has nothing to check.
  if v_single is not true then
    return new;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('cash_account:' || new.branch_id::text || ':' || new.cash_kind)
  );

  select a.code into v_taken
    from public.ledger_accounts a
   where a.branch_id = new.branch_id
     and a.cash_kind = new.cash_kind
     and a.status = 'active'
     and a.id <> new.id
   limit 1;

  if v_taken is not null then
    raise exception
      'This branch already holds a % account, %. A branch keeps one account of this kind, so that its balance is the branch''s position in it rather than one of several.',
      v_name, v_taken
      using errcode = 'P0001';
  end if;

  -- An AFTER trigger's return value is discarded. Returned anyway, because a
  -- plpgsql trigger function that falls off its end returns NULL, and a
  -- reader comparing this with the BEFORE triggers above should not have to
  -- work out whether the difference is deliberate.
  return new;
end;
$$;

comment on function public.ledger_account_one_per_kind() is
  'Phase 7, F17. Refuses a second active account of a cash kind whose single_account_per_branch is true, under an advisory lock on the branch and kind. Generalises ledger_accounts_one_wallet_per_branch, a partial unique index over three literal codes, to every registered kind; that index is left in place and remains the guarantee for the three it covers. Fires AFTER so that it does not pre-empt the table''s own CHECK constraints and unique indexes, each of which explains its own refusal better.';

drop trigger if exists ledger_accounts_one_cash_account_per_kind
  on public.ledger_accounts;
create trigger ledger_accounts_one_cash_account_per_kind
  after insert or update on public.ledger_accounts
  for each row execute function public.ledger_account_one_per_kind();

revoke all on function public.ledger_account_one_per_kind()
  from public, anon, authenticated;


-- ---------------------------------------------------------------------------
-- 13. Row level security
-- ---------------------------------------------------------------------------
--
-- `payment_channels` and `cash_account_kinds` are readable by every signed-in
-- staff member, with no capability test. That is deliberate and it is the one
-- place in Phase 7 where a register is not capability-gated, so the reasoning
-- belongs here rather than in a commit message:
--
--   * The channel register *is* the payment-method dropdown. A Secretary
--     recording a repayment, a membership fee or a savings deposit must read
--     it to fill the form at all, and those three screens are the whole of
--     their job. Gating it behind a capability would mean inventing one that
--     every recording role must hold, which is the same set as "signed in".
--   * It says nothing confidential. Four rows naming Cash, two networks and
--     the bank are visible on the face of every receipt the business issues.
--     No balance, no limit, no account number, no customer.
--   * `payment_method_cash_kind()` is SECURITY INVOKER and is called from
--     read paths, so a policy here would have to be satisfied by every reader
--     of a payment anyway, or the function would silently return null and a
--     posting would look for an account of kind NULL.
--
-- The floors and the audit history are not reference data and are gated:
-- `finance_low_balance_thresholds` is a policy figure, `settings:view` sees
-- it; `payment_registry_revisions` is who changed what, which
-- `finance:settings` sees.
--
-- No INSERT, UPDATE or DELETE policy on any of the four. Every write goes
-- through the SECURITY DEFINER functions in section 15, which is how the
-- agency registries and the Phase 8 settings tables are written.

alter table public.cash_account_kinds enable row level security;
alter table public.payment_channels enable row level security;
alter table public.finance_low_balance_thresholds enable row level security;
alter table public.payment_registry_revisions enable row level security;

drop policy if exists cash_account_kinds_select_signed_in
  on public.cash_account_kinds;
create policy cash_account_kinds_select_signed_in
  on public.cash_account_kinds
  for select to authenticated
  using (true);

drop policy if exists payment_channels_select_signed_in
  on public.payment_channels;
create policy payment_channels_select_signed_in
  on public.payment_channels
  for select to authenticated
  using (true);

drop policy if exists finance_low_balance_thresholds_select_with_permission
  on public.finance_low_balance_thresholds;
create policy finance_low_balance_thresholds_select_with_permission
  on public.finance_low_balance_thresholds
  for select to authenticated
  using ((select public.user_has_permission('settings:view')));

drop policy if exists payment_registry_revisions_select_with_permission
  on public.payment_registry_revisions;
create policy payment_registry_revisions_select_with_permission
  on public.payment_registry_revisions
  for select to authenticated
  using ((select public.user_has_permission('finance:settings')));

revoke all on table public.cash_account_kinds from anon, authenticated;
revoke all on table public.payment_channels from anon, authenticated;
revoke all on table public.finance_low_balance_thresholds from anon, authenticated;
revoke all on table public.payment_registry_revisions from anon, authenticated;

grant select on table public.cash_account_kinds to authenticated;
grant select on table public.payment_channels to authenticated;
grant select on table public.finance_low_balance_thresholds to authenticated;
grant select on table public.payment_registry_revisions to authenticated;


-- ---------------------------------------------------------------------------
-- 14. What the screens read
-- ---------------------------------------------------------------------------
--
-- `security_invoker`, so each view is read under the policies above rather
-- than the owner's rights, and a reader without `settings:view` sees no floors
-- through `cash_account_kind_register` either.

create or replace view public.cash_account_kind_register
with (security_invoker = true) as
select
  k.id,
  k.code,
  k.name,
  k.description,
  k.account_code_prefix,
  k.branch_provisioned,
  k.single_account_per_branch,
  k.confirms_receipts,
  k.spendable_at_counter,
  k.settings_column,
  k.is_active,
  k.is_system,
  k.sort_order,
  -- How many channels send money here. A kind nothing maps to is a kind that
  -- is configured and unused, which is worth seeing before retiring it.
  (select pg_catalog.count(*)
     from public.payment_channels c
    where c.cash_kind = k.code and c.is_active)::integer as active_channel_count,
  -- How many accounts exist, and across how many branches. The second figure
  -- is what says whether a newly registered kind has been provisioned yet.
  (select pg_catalog.count(*)
     from public.ledger_accounts a
    where a.cash_kind = k.code and a.status = 'active')::integer
    as active_account_count,
  (select pg_catalog.count(distinct a.branch_id)
     from public.ledger_accounts a
    where a.cash_kind = k.code and a.status = 'active')::integer
    as provisioned_branch_count,
  (select t.threshold
     from public.finance_low_balance_thresholds t
    where t.cash_kind = k.code and t.account_id is null) as low_balance_threshold,
  k.created_at,
  k.updated_at
from public.cash_account_kinds k;

comment on view public.cash_account_kind_register is
  'Phase 7, F17. The cash-kind register as the settings screen shows it: each kind, how it is provisioned, how many channels and accounts it carries, in how many branches, and its kind-level low-balance floor. security_invoker, so the floor is withheld from a reader without settings:view.';

revoke all on table public.cash_account_kind_register from anon, authenticated;
grant select on table public.cash_account_kind_register to authenticated;

create or replace view public.payment_channel_register
with (security_invoker = true) as
select
  c.id,
  c.code,
  c.name,
  c.description,
  c.cash_kind,
  k.name as cash_kind_name,
  k.is_active as cash_kind_is_active,
  c.requires_external_reference,
  c.is_active,
  c.is_system,
  c.sort_order,
  c.created_at,
  c.updated_at
from public.payment_channels c
join public.cash_account_kinds k on k.code = c.cash_kind;

comment on view public.payment_channel_register is
  'Phase 7, F17. The payment-channel register: every way a customer can pay the business, the kind of account the money lands in, and whether the channel carries somebody else''s reference. This is the payment-method dropdown, and it is readable by every signed-in staff member for that reason.';

revoke all on table public.payment_channel_register from anon, authenticated;
grant select on table public.payment_channel_register to authenticated;

create or replace view public.payment_registry_history
with (security_invoker = true) as
select
  r.id,
  r.registry,
  r.code,
  r.revision,
  r.action,
  r.changed_at,
  r.changed_by,
  p.full_name as changed_by_name,
  r.reason,
  r.previous_name,
  r.new_name,
  r.previous_description,
  r.new_description,
  r.previous_cash_kind,
  r.new_cash_kind,
  r.previous_requires_reference,
  r.new_requires_reference,
  r.previous_confirms_receipts,
  r.new_confirms_receipts,
  r.previous_threshold,
  r.new_threshold,
  r.previous_is_active,
  r.new_is_active
from public.payment_registry_revisions r
left join public.profiles p on p.id = r.changed_by
order by r.changed_at desc, r.registry, r.code, r.revision desc;

comment on view public.payment_registry_history is
  'Phase 7, F17. One audit history for the cash-kind register, the channel register and the low-balance floors: what changed, from what to what, when, by whom and why. Append-only at the table.';

revoke all on table public.payment_registry_history from anon, authenticated;
grant select on table public.payment_registry_history to authenticated;


-- ---------------------------------------------------------------------------
-- 15. The write path
-- ---------------------------------------------------------------------------
--
-- Seven functions, all `finance:settings`, all SECURITY DEFINER with EXECUTE
-- revoked and granted back to `authenticated` alone. There is no INSERT,
-- UPDATE or DELETE policy on any of the four tables, so these are the only way
-- in — the pattern 20261204160000 used for the category register and the
-- Phase 8 settings tables use for their own rows.
--
-- `finance:settings` rather than a new capability, and that is a deliberate
-- reading of §9 of the authorization. A payment channel is not an agency
-- provider: it is a financial rule of the business as a whole, in the same
-- class as the low-balance floors, the default charge and the business date,
-- which `finance:settings` already governs and which Phase 8 put on the Owner.
-- Inventing `payments:channels` would have given the same people the same
-- power under a second name, and would have had to be added to the Owner role
-- and to nobody else.
--
-- Every function writes its revision row in the same transaction as the
-- change, so the history cannot diverge from the register. None of them
-- deletes anything.

create or replace function public.register_cash_account_kind(
  p_code text,
  p_name text,
  p_description text,
  p_account_code_prefix text,
  p_branch_provisioned boolean default true,
  p_single_account_per_branch boolean default true,
  p_confirms_receipts boolean default true,
  p_reason text default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_id    uuid;
  v_code  text;
  v_branch record;
begin
  if not public.user_has_permission('finance:settings') then
    raise exception
      'Registering a cash kind requires the finance:settings capability.'
      using errcode = 'P0001';
  end if;

  v_actor := public.current_profile_id();
  v_code  := pg_catalog.lower(pg_catalog.btrim(coalesce(p_code, '')));

  insert into public.cash_account_kinds
    (code, name, description, account_code_prefix, branch_provisioned,
     single_account_per_branch, confirms_receipts, settings_column,
     is_active, is_system, created_by, updated_by)
  values
    (v_code,
     pg_catalog.btrim(coalesce(p_name, '')),
     nullif(pg_catalog.btrim(coalesce(p_description, '')), ''),
     pg_catalog.btrim(coalesce(p_account_code_prefix, '')),
     coalesce(p_branch_provisioned, true),
     coalesce(p_single_account_per_branch, true),
     coalesce(p_confirms_receipts, true),
     -- Never set here. The Phase 8 settings screen has no field for a kind
     -- registered now, so this kind's floor is a row in the register.
     null,
     true, false, v_actor, v_actor)
  returning id into v_id;

  insert into public.payment_registry_revisions
    (registry, code, revision, action, changed_by, reason,
     new_name, new_description, new_confirms_receipts, new_is_active)
  values
    ('cash_account_kind', v_code, 1, 'registered', v_actor,
     nullif(pg_catalog.btrim(coalesce(p_reason, '')), ''),
     pg_catalog.btrim(coalesce(p_name, '')),
     nullif(pg_catalog.btrim(coalesce(p_description, '')), ''),
     coalesce(p_confirms_receipts, true), true);

  -- A kind with no account anywhere is a kind no payment can be recorded
  -- against, so the accounts are opened now rather than left as a second step
  -- somebody has to know about. Idempotent, and skipped for a kind whose
  -- accounts belong to a provider line rather than to a branch.
  if coalesce(p_branch_provisioned, true) then
    for v_branch in
      select b.id from public.branches b where b.status = 'active' order by b.branch_code
    loop
      perform public.ensure_branch_cash_account(v_branch.id, v_code);
    end loop;
  end if;

  return v_id;
end;
$$;

comment on function public.register_cash_account_kind(text, text, text, text, boolean, boolean, boolean, text) is
  'Registers a cash kind, writes revision 1, and opens its account in every active branch where the kind is branch-provisioned. Requires finance:settings. Phase 7, F17.';

revoke all on function public.register_cash_account_kind(text, text, text, text, boolean, boolean, boolean, text)
  from public, anon;
grant execute on function public.register_cash_account_kind(text, text, text, text, boolean, boolean, boolean, text)
  to authenticated;


create or replace function public.revise_cash_account_kind(
  p_code text,
  p_name text default null,
  p_description text default null,
  p_confirms_receipts boolean default null,
  p_reason text default null
)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_old   public.cash_account_kinds;
  v_name  text;
  v_desc  text;
  v_conf  boolean;
  v_rev   integer;
begin
  if not public.user_has_permission('finance:settings') then
    raise exception
      'Revising a cash kind requires the finance:settings capability.'
      using errcode = 'P0001';
  end if;

  v_actor := public.current_profile_id();

  select * into v_old
    from public.cash_account_kinds
   where code = pg_catalog.lower(pg_catalog.btrim(coalesce(p_code, '')))
     for update;

  if v_old.code is null then
    raise exception 'There is no cash kind "%" in the register.', p_code
      using errcode = 'P0001';
  end if;

  -- A null argument leaves the field alone. An empty description clears it;
  -- an empty name does not, because a kind with no name cannot be shown.
  v_name := coalesce(nullif(pg_catalog.btrim(coalesce(p_name, '')), ''), v_old.name);
  v_desc := case
              when p_description is null then v_old.description
              else nullif(pg_catalog.btrim(p_description), '')
            end;
  v_conf := coalesce(p_confirms_receipts, v_old.confirms_receipts);

  if v_name = v_old.name
     and v_desc is not distinct from v_old.description
     and v_conf = v_old.confirms_receipts then
    raise exception
      'That revision would change nothing about "%".', v_old.name
      using errcode = 'P0001';
  end if;

  select coalesce(pg_catalog.max(r.revision), 0) + 1 into v_rev
    from public.payment_registry_revisions r
   where r.registry = 'cash_account_kind' and r.code = v_old.code;

  update public.cash_account_kinds
     set name              = v_name,
         description       = v_desc,
         confirms_receipts = v_conf,
         updated_by        = v_actor
   where id = v_old.id;

  insert into public.payment_registry_revisions
    (registry, code, revision, action, changed_by, reason,
     previous_name, new_name,
     previous_description, new_description,
     previous_confirms_receipts, new_confirms_receipts,
     previous_is_active, new_is_active)
  values
    ('cash_account_kind', v_old.code, v_rev, 'revised', v_actor,
     nullif(pg_catalog.btrim(coalesce(p_reason, '')), ''),
     v_old.name, v_name,
     v_old.description, v_desc,
     v_old.confirms_receipts, v_conf,
     v_old.is_active, v_old.is_active);

  return v_rev;
end;
$$;

comment on function public.revise_cash_account_kind(text, text, text, boolean, text) is
  'Revises a cash kind''s name, description and receipt-confirmation rule, and appends a revision. The code, the chart prefix, the provisioning flags and the settings column are immutable by trigger. Requires finance:settings. Phase 7, F17.';

revoke all on function public.revise_cash_account_kind(text, text, text, boolean, text)
  from public, anon;
grant execute on function public.revise_cash_account_kind(text, text, text, boolean, text)
  to authenticated;


create or replace function public.set_cash_account_kind_active(
  p_code text,
  p_active boolean,
  p_reason text default null
)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_old   public.cash_account_kinds;
  v_rev   integer;
  v_users text;
begin
  if not public.user_has_permission('finance:settings') then
    raise exception
      'Retiring or restoring a cash kind requires the finance:settings capability.'
      using errcode = 'P0001';
  end if;

  v_actor := public.current_profile_id();

  select * into v_old
    from public.cash_account_kinds
   where code = pg_catalog.lower(pg_catalog.btrim(coalesce(p_code, '')))
     for update;

  if v_old.code is null then
    raise exception 'There is no cash kind "%" in the register.', p_code
      using errcode = 'P0001';
  end if;

  if v_old.is_active = coalesce(p_active, true) then
    raise exception
      '"%" is already %.', v_old.name,
      case when v_old.is_active then 'in use' else 'retired' end
      using errcode = 'P0001';
  end if;

  -- Retiring a kind that channels still send money to would leave those
  -- channels pointing at a retired kind, which `payment_channel_cash_kind_guard`
  -- refuses on a write and which nothing else would notice. Refused here,
  -- naming the channels, so the Owner retires them first or remaps them.
  if not coalesce(p_active, true) then
    select pg_catalog.string_agg(c.name, ', ' order by c.sort_order, c.code)
      into v_users
      from public.payment_channels c
     where c.cash_kind = v_old.code and c.is_active;

    if v_users is not null then
      raise exception
        '"%" still receives money from %. Retire or remap those channels first; a channel cannot send money to a retired kind.',
        v_old.name, v_users
        using errcode = 'P0001';
    end if;
  end if;

  select coalesce(pg_catalog.max(r.revision), 0) + 1 into v_rev
    from public.payment_registry_revisions r
   where r.registry = 'cash_account_kind' and r.code = v_old.code;

  update public.cash_account_kinds
     set is_active  = coalesce(p_active, true),
         updated_by = v_actor
   where id = v_old.id;

  insert into public.payment_registry_revisions
    (registry, code, revision, action, changed_by, reason,
     previous_name, new_name,
     previous_is_active, new_is_active)
  values
    ('cash_account_kind', v_old.code, v_rev,
     case when coalesce(p_active, true) then 'activated' else 'deactivated' end,
     v_actor, nullif(pg_catalog.btrim(coalesce(p_reason, '')), ''),
     v_old.name, v_old.name,
     v_old.is_active, coalesce(p_active, true));

  return v_rev;
end;
$$;

comment on function public.set_cash_account_kind_active(text, boolean, text) is
  'Retires or restores a cash kind. Refuses to retire one that active payment channels still send money to. Accounts of a retired kind keep their balances and their history and stay in every report; nothing new is opened or posted through them. Requires finance:settings. Phase 7, F17.';

revoke all on function public.set_cash_account_kind_active(text, boolean, text)
  from public, anon;
grant execute on function public.set_cash_account_kind_active(text, boolean, text)
  to authenticated;


create or replace function public.register_payment_channel(
  p_code text,
  p_name text,
  p_description text,
  p_cash_kind text,
  p_requires_external_reference boolean default true,
  p_reason text default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_id    uuid;
  v_code  text;
  v_kind  text;
begin
  if not public.user_has_permission('finance:settings') then
    raise exception
      'Registering a payment channel requires the finance:settings capability.'
      using errcode = 'P0001';
  end if;

  v_actor := public.current_profile_id();
  v_code  := pg_catalog.lower(pg_catalog.btrim(coalesce(p_code, '')));
  v_kind  := pg_catalog.lower(pg_catalog.btrim(coalesce(p_cash_kind, '')));

  -- The foreign key refuses a kind that does not exist and
  -- `payment_channel_cash_kind_guard` refuses one that is retired or whose
  -- accounts belong to a provider line. Both are left to do their work; this
  -- function adds no third copy of either rule.
  insert into public.payment_channels
    (code, name, description, cash_kind, requires_external_reference,
     is_active, is_system, created_by, updated_by)
  values
    (v_code,
     pg_catalog.btrim(coalesce(p_name, '')),
     nullif(pg_catalog.btrim(coalesce(p_description, '')), ''),
     v_kind,
     coalesce(p_requires_external_reference, true),
     true, false, v_actor, v_actor)
  returning id into v_id;

  insert into public.payment_registry_revisions
    (registry, code, revision, action, changed_by, reason,
     new_name, new_description, new_cash_kind, new_requires_reference,
     new_is_active)
  values
    ('payment_channel', v_code, 1, 'registered', v_actor,
     nullif(pg_catalog.btrim(coalesce(p_reason, '')), ''),
     pg_catalog.btrim(coalesce(p_name, '')),
     nullif(pg_catalog.btrim(coalesce(p_description, '')), ''),
     v_kind, coalesce(p_requires_external_reference, true), true);

  return v_id;
end;
$$;

comment on function public.register_payment_channel(text, text, text, text, boolean, text) is
  'Registers a way a customer can pay the business — a channel, not an agency provider — against the cash kind its money lands in, and writes revision 1. Requires finance:settings. Phase 7, F17.';

revoke all on function public.register_payment_channel(text, text, text, text, boolean, text)
  from public, anon;
grant execute on function public.register_payment_channel(text, text, text, text, boolean, text)
  to authenticated;


create or replace function public.revise_payment_channel(
  p_code text,
  p_name text default null,
  p_description text default null,
  p_cash_kind text default null,
  p_requires_external_reference boolean default null,
  p_reason text default null
)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_old   public.payment_channels;
  v_name  text;
  v_desc  text;
  v_kind  text;
  v_ref   boolean;
  v_rev   integer;
  v_count bigint;
begin
  if not public.user_has_permission('finance:settings') then
    raise exception
      'Revising a payment channel requires the finance:settings capability.'
      using errcode = 'P0001';
  end if;

  v_actor := public.current_profile_id();

  select * into v_old
    from public.payment_channels
   where code = pg_catalog.lower(pg_catalog.btrim(coalesce(p_code, '')))
     for update;

  if v_old.code is null then
    raise exception 'There is no payment channel "%" in the register.', p_code
      using errcode = 'P0001';
  end if;

  v_name := coalesce(nullif(pg_catalog.btrim(coalesce(p_name, '')), ''), v_old.name);
  v_desc := case
              when p_description is null then v_old.description
              else nullif(pg_catalog.btrim(p_description), '')
            end;
  v_kind := coalesce(
    nullif(pg_catalog.lower(pg_catalog.btrim(coalesce(p_cash_kind, ''))), ''),
    v_old.cash_kind);
  v_ref  := coalesce(p_requires_external_reference,
                     v_old.requires_external_reference);

  if v_name = v_old.name
     and v_desc is not distinct from v_old.description
     and v_kind = v_old.cash_kind
     and v_ref = v_old.requires_external_reference then
    raise exception
      'That revision would change nothing about "%".', v_old.name
      using errcode = 'P0001';
  end if;

  -- §8 of the authorization: a revision must not rewrite history. Remapping a
  -- channel to a different cash kind does not rewrite one posted journal
  -- line — every entry already made names its account by id — but it does
  -- mean the next payment through this channel lands somewhere else, and the
  -- two sets of postings then sit under one channel code. Allowed, because an
  -- Owner who has moved the business MTN line to a different ledger account
  -- has to be able to say so, but only with a reason on the record.
  if v_kind <> v_old.cash_kind then
    select pg_catalog.count(*) into v_count
      from public.loan_payments where payment_method = v_old.code;

    if v_count > 0
       and nullif(pg_catalog.btrim(coalesce(p_reason, '')), '') is null then
      raise exception
        '% payments have already been recorded through "%". Moving it to a different cash kind needs a reason on the record, because the postings before and after will sit in different accounts under one channel.',
        v_count, v_old.name
        using errcode = 'P0001';
    end if;
  end if;

  select coalesce(pg_catalog.max(r.revision), 0) + 1 into v_rev
    from public.payment_registry_revisions r
   where r.registry = 'payment_channel' and r.code = v_old.code;

  update public.payment_channels
     set name                        = v_name,
         description                 = v_desc,
         cash_kind                   = v_kind,
         requires_external_reference = v_ref,
         updated_by                  = v_actor
   where id = v_old.id;

  insert into public.payment_registry_revisions
    (registry, code, revision, action, changed_by, reason,
     previous_name, new_name,
     previous_description, new_description,
     previous_cash_kind, new_cash_kind,
     previous_requires_reference, new_requires_reference,
     previous_is_active, new_is_active)
  values
    ('payment_channel', v_old.code, v_rev, 'revised', v_actor,
     nullif(pg_catalog.btrim(coalesce(p_reason, '')), ''),
     v_old.name, v_name,
     v_old.description, v_desc,
     v_old.cash_kind, v_kind,
     v_old.requires_external_reference, v_ref,
     v_old.is_active, v_old.is_active);

  return v_rev;
end;
$$;

comment on function public.revise_payment_channel(text, text, text, text, boolean, text) is
  'Revises a payment channel''s name, description, cash kind and reference rule, and appends a revision. Remapping the cash kind of a channel that has recorded payments needs a reason. The code is immutable by trigger. Requires finance:settings. Phase 7, F17.';

revoke all on function public.revise_payment_channel(text, text, text, text, boolean, text)
  from public, anon;
grant execute on function public.revise_payment_channel(text, text, text, text, boolean, text)
  to authenticated;


create or replace function public.set_payment_channel_active(
  p_code text,
  p_active boolean,
  p_reason text default null
)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_old   public.payment_channels;
  v_rev   integer;
  v_left  integer;
begin
  if not public.user_has_permission('finance:settings') then
    raise exception
      'Retiring or restoring a payment channel requires the finance:settings capability.'
      using errcode = 'P0001';
  end if;

  v_actor := public.current_profile_id();

  select * into v_old
    from public.payment_channels
   where code = pg_catalog.lower(pg_catalog.btrim(coalesce(p_code, '')))
     for update;

  if v_old.code is null then
    raise exception 'There is no payment channel "%" in the register.', p_code
      using errcode = 'P0001';
  end if;

  if v_old.is_active = coalesce(p_active, true) then
    raise exception
      '"%" is already %.', v_old.name,
      case when v_old.is_active then 'in use' else 'retired' end
      using errcode = 'P0001';
  end if;

  -- A business with no way to take a payment cannot trade. Refused rather
  -- than warned about, because the screen that would warn is the screen the
  -- Owner is already on and the next person to find out would be a Secretary
  -- with a customer at the counter.
  if not coalesce(p_active, true) then
    select pg_catalog.count(*)::integer into v_left
      from public.payment_channels c
     where c.is_active and c.code <> v_old.code;

    if v_left = 0 then
      raise exception
        '"%" is the only payment channel left in use. Register another before retiring it, or the business has no way to take a payment.',
        v_old.name
        using errcode = 'P0001';
    end if;
  end if;

  select coalesce(pg_catalog.max(r.revision), 0) + 1 into v_rev
    from public.payment_registry_revisions r
   where r.registry = 'payment_channel' and r.code = v_old.code;

  update public.payment_channels
     set is_active  = coalesce(p_active, true),
         updated_by = v_actor
   where id = v_old.id;

  insert into public.payment_registry_revisions
    (registry, code, revision, action, changed_by, reason,
     previous_name, new_name,
     previous_is_active, new_is_active)
  values
    ('payment_channel', v_old.code, v_rev,
     case when coalesce(p_active, true) then 'activated' else 'deactivated' end,
     v_actor, nullif(pg_catalog.btrim(coalesce(p_reason, '')), ''),
     v_old.name, v_old.name,
     v_old.is_active, coalesce(p_active, true));

  return v_rev;
end;
$$;

comment on function public.set_payment_channel_active(text, boolean, text) is
  'Retires or restores a payment channel. A retired channel is offered on no form and refused by every posting function; every payment already recorded through it keeps its code, its journal and its place in every report. Refuses to retire the last one. Requires finance:settings. Phase 7, F17.';

revoke all on function public.set_payment_channel_active(text, boolean, text)
  from public, anon;
grant execute on function public.set_payment_channel_active(text, boolean, text)
  to authenticated;


create or replace function public.set_low_balance_threshold(
  p_cash_kind text,
  p_account_id uuid default null,
  p_threshold bigint default null,
  p_note text default null,
  p_reason text default null
)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_kind  public.cash_account_kinds;
  v_old   public.finance_low_balance_thresholds;
  v_code  text;
  -- A scalar rather than a record: an unassigned plpgsql RECORD raises on
  -- field access, and this is null whenever the floor is kind-level.
  v_acct_name text;
  v_acct_kind text;
  v_rev   integer;
begin
  if not public.user_has_permission('finance:settings') then
    raise exception
      'Setting a low-balance floor requires the finance:settings capability.'
      using errcode = 'P0001';
  end if;

  v_actor := public.current_profile_id();

  select k.* into v_kind
    from public.cash_account_kinds k
   where k.code = pg_catalog.lower(pg_catalog.btrim(coalesce(p_cash_kind, '')));

  if v_kind.code is null then
    raise exception 'There is no cash kind "%" in the register.', p_cash_kind
      using errcode = 'P0001';
  end if;

  -- §12. For the five kinds the Phase 8 settings screen carries, that screen
  -- is the write path and this function says so rather than competing with
  -- it: a floor written here would be overwritten by the next settings save,
  -- which is worse than a refusal. An account-level floor is a different
  -- figure that the screen has no field for, so it is accepted for every
  -- kind.
  if p_account_id is null and v_kind.settings_column is not null then
    raise exception
      'The floor for % is set on the finance settings screen, which is still the one place it is set. Set a floor for a single account here instead, or change the figure there.',
      v_kind.name
      using errcode = 'P0001';
  end if;

  if p_account_id is not null then
    select a.name, a.cash_kind into v_acct_name, v_acct_kind
      from public.ledger_accounts a
     where a.id = p_account_id;

    if v_acct_name is null then
      raise exception 'No such ledger account.' using errcode = 'P0001';
    end if;

    if v_acct_kind is distinct from v_kind.code then
      raise exception
        '% is not a % account, so a % floor against it would never be read.',
        v_acct_name, v_kind.name, v_kind.name
        using errcode = 'P0001';
    end if;
  end if;

  -- The code the history files this under: the kind for a kind-level floor,
  -- the account's own code for an account-level one, so the two never collide
  -- in `(registry, code, revision)`.
  v_code := case
              when p_account_id is null then v_kind.code
              else v_kind.code || ':' || p_account_id::text
            end;

  select * into v_old
    from public.finance_low_balance_thresholds t
   where t.cash_kind = v_kind.code
     and t.account_id is not distinct from p_account_id
     for update;

  if p_threshold is null then
    if v_old.id is null then
      raise exception
        'There is no floor to clear for %.', v_kind.name
        using errcode = 'P0001';
    end if;

    delete from public.finance_low_balance_thresholds where id = v_old.id;
  elsif v_old.id is null then
    insert into public.finance_low_balance_thresholds
      (cash_kind, account_id, threshold, note, created_by, updated_by)
    values
      (v_kind.code, p_account_id, p_threshold,
       nullif(pg_catalog.btrim(coalesce(p_note, '')), ''), v_actor, v_actor);
  else
    if v_old.threshold = p_threshold then
      raise exception
        'That floor is already UGX %.',
        pg_catalog.to_char(p_threshold, 'FM999,999,999,999')
        using errcode = 'P0001';
    end if;

    update public.finance_low_balance_thresholds
       set threshold  = p_threshold,
           note       = case
                          when p_note is null then note
                          else nullif(pg_catalog.btrim(p_note), '')
                        end,
           updated_by = v_actor
     where id = v_old.id;
  end if;

  select coalesce(pg_catalog.max(r.revision), 0) + 1 into v_rev
    from public.payment_registry_revisions r
   where r.registry = 'low_balance_threshold' and r.code = v_code;

  insert into public.payment_registry_revisions
    (registry, code, revision, action, changed_by, reason,
     previous_name, new_name,
     previous_threshold, new_threshold)
  values
    ('low_balance_threshold', v_code, v_rev,
     case
       when p_threshold is null then 'cleared'
       when v_old.id is null then 'registered'
       else 'revised'
     end,
     v_actor, nullif(pg_catalog.btrim(coalesce(p_reason, '')), ''),
     coalesce(v_acct_name, v_kind.name),
     coalesce(v_acct_name, v_kind.name),
     v_old.threshold, p_threshold);

  return v_rev;
end;
$$;

comment on function public.set_low_balance_threshold(text, uuid, bigint, text, text) is
  'Sets, revises or clears a low-balance floor — for a cash kind, or for one account of that kind, which wins over the kind''s. Refuses a kind-level floor for the five kinds the Phase 8 settings screen carries, and says where to set it. A null threshold clears. Requires finance:settings. Phase 7, F17.';

revoke all on function public.set_low_balance_threshold(text, uuid, bigint, text, text)
  from public, anon;
grant execute on function public.set_low_balance_threshold(text, uuid, bigint, text, text)
  to authenticated;


-- ---------------------------------------------------------------------------
-- 16. What this migration asserts before it commits
-- ---------------------------------------------------------------------------
--
-- Every assertion is about a thing this migration claims. They run inside the
-- migration's own transaction, so a claim that is false takes the whole
-- migration with it rather than leaving a half-converted schema behind.

do $$
declare
  v_count   bigint;
  v_name    text;
  v_before  text;
  v_def     text;
begin
  -- (a) The registers hold exactly what the constraints they replace allowed.
  if (select pg_catalog.count(*) from public.cash_account_kinds) <> 6 then
    raise exception
      'Expected the six cash kinds ledger_accounts_cash_kind_valid allowed; found %.',
      (select pg_catalog.count(*) from public.cash_account_kinds);
  end if;

  if (select pg_catalog.count(*) from public.payment_channels) <> 4 then
    raise exception
      'Expected the four payment channels the method CHECKs allowed; found %.',
      (select pg_catalog.count(*) from public.payment_channels);
  end if;

  -- (b) No historical row was orphaned. Every cash kind and every payment
  --     method already recorded is in the register, which is what makes the
  --     foreign keys below addable without rewriting a single row.
  select pg_catalog.count(*) into v_count
    from public.ledger_accounts a
   where a.cash_kind is not null
     and not exists (select 1 from public.cash_account_kinds k
                      where k.code = a.cash_kind);
  if v_count > 0 then
    raise exception
      '% ledger accounts carry a cash kind that is not in the register.', v_count;
  end if;

  for v_name in
    select pg_catalog.unnest(array['loan_payments', 'membership_fee_receipts',
                                   'savings_transactions', 'benefit_payments',
                                   'meeting_fine_payments'])
  loop
    execute pg_catalog.format(
      'select pg_catalog.count(*) from public.%I t
         where not exists (select 1 from public.payment_channels c
                            where c.code = t.payment_method)', v_name)
      into v_count;

    if v_count > 0 then
      raise exception
        '% rows in %.payment_method name a channel that is not in the register.',
        v_count, v_name;
    end if;
  end loop;

  -- (c) The CHECK constraints are gone and the foreign keys are in their
  --     place. Both halves matter: a dropped CHECK with no foreign key would
  --     admit any string at all.
  for v_name in
    select pg_catalog.unnest(array['ledger_accounts_cash_kind_valid',
                                   'loan_payments_method_valid',
                                   'membership_fee_method_valid',
                                   'savings_transaction_method_valid',
                                   'benefit_payment_method_valid',
                                   'meeting_fine_payment_method_valid'])
  loop
    if exists (select 1 from pg_catalog.pg_constraint where conname = v_name) then
      raise exception '% is still in place; F17 replaces it with a foreign key.',
        v_name;
    end if;
  end loop;

  for v_name in
    select pg_catalog.unnest(array['ledger_accounts_cash_kind_registered',
                                   'loan_payments_method_registered',
                                   'membership_fee_method_registered',
                                   'savings_transaction_method_registered',
                                   'benefit_payment_method_registered',
                                   'meeting_fine_payment_method_registered'])
  loop
    if not exists (select 1 from pg_catalog.pg_constraint
                    where conname = v_name and contype = 'f') then
      raise exception '% is missing; the CHECK it replaces has been dropped.',
        v_name;
    end if;
  end loop;

  -- (d) The mapping is unchanged for the four channels that existed. This is
  --     the assertion that says the CASE and the table agree: if
  --     `payment_method_cash_kind` had been rewritten to read the wrong
  --     column, every posting would land in the wrong account and nothing
  --     else here would notice.
  for v_name, v_before in
    select * from (values
      ('cash', 'cash_at_hand'),
      ('mtn_mobile_money', 'mtn_mobile_money'),
      ('airtel_money', 'airtel_money'),
      ('bank', 'bank')
    ) as t(method, kind)
  loop
    if public.payment_method_cash_kind(v_name) is distinct from v_before then
      raise exception
        'payment_method_cash_kind(%) now answers % and answered % before F17.',
        v_name, public.payment_method_cash_kind(v_name), v_before;
    end if;
  end loop;

  -- (e) Every floor the settings screen holds is mirrored, and no floor was
  --     invented. `in_transit` has none, as it had none before.
  select pg_catalog.count(*) into v_count
    from public.cash_account_kinds k
   cross join public.finance_settings s
   where k.settings_column is not null
     and (pg_catalog.to_jsonb(s) ->> k.settings_column) is not null
     and not exists (select 1 from public.finance_low_balance_thresholds t
                      where t.cash_kind = k.code and t.account_id is null
                        and t.threshold = (pg_catalog.to_jsonb(s) ->> k.settings_column)::bigint);
  if v_count > 0 then
    raise exception '% settings floors were not mirrored into the register.', v_count;
  end if;

  if exists (select 1 from public.finance_low_balance_thresholds
              where cash_kind = 'in_transit') then
    raise exception
      'A floor was invented for cash in transit. It has had none since 20261120000200, and setting one is a policy decision for the Owner.';
  end if;

  -- (f) No function that records a customer payment still names a channel.
  --     This is the static audit §14 asks for, run inside the migration
  --     against the definitions the database actually holds rather than
  --     against the files.
  for v_def in
    select p.proname
      from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('post_payment', 'post_savings_deposit',
                         'post_savings_withdrawal', 'post_benefit_payment',
                         'post_meeting_fine_payment', 'record_membership_fee',
                         'payment_method_cash_kind',
                         'register_receipt_restrictions', 'notify_low_float')
  loop
    if exists (
      select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname = v_def
         and (p.prosrc like '%mtn_mobile_money%'
              or p.prosrc like '%airtel_money%'
              or p.prosrc like '%''cash''%')
    ) then
      raise exception
        'public.% still names a payment channel or a wallet in its body; F17 removes every one of them from the posting path.',
        v_def;
    end if;
  end loop;

  -- (g) Row level security is on, and on the two gated tables it is a
  --     capability test rather than `true`.
  for v_name in
    select pg_catalog.unnest(array['cash_account_kinds', 'payment_channels',
                                   'finance_low_balance_thresholds',
                                   'payment_registry_revisions'])
  loop
    if not exists (select 1 from pg_catalog.pg_class c
                     join pg_catalog.pg_namespace n on n.oid = c.relnamespace
                    where n.nspname = 'public' and c.relname = v_name
                      and c.relrowsecurity) then
      raise exception 'Row level security is not enabled on public.%.', v_name;
    end if;

    if exists (select 1 from pg_catalog.pg_policies
                where schemaname = 'public' and tablename = v_name
                  and cmd <> 'SELECT') then
      raise exception
        'public.% has a write policy; every write goes through the functions in section 15.',
        v_name;
    end if;
  end loop;

  for v_name in
    select pg_catalog.unnest(array['finance_low_balance_thresholds',
                                   'payment_registry_revisions'])
  loop
    if not exists (select 1 from pg_catalog.pg_policies
                    where schemaname = 'public' and tablename = v_name
                      and qual like '%user_has_permission%') then
      raise exception
        'public.%''s select policy does not test a capability.', v_name;
    end if;
  end loop;

  -- (h) The three registry views are security_invoker, so a reader sees them
  --     under the policies above rather than the owner's rights.
  for v_name in
    select pg_catalog.unnest(array['cash_account_kind_register',
                                   'payment_channel_register',
                                   'payment_registry_history'])
  loop
    if not exists (select 1 from pg_catalog.pg_class c
                     join pg_catalog.pg_namespace n on n.oid = c.relnamespace
                    where n.nspname = 'public' and c.relname = v_name
                      and c.relkind = 'v'
                      and c.reloptions @> array['security_invoker=true']) then
      raise exception 'public.% is not a security_invoker view.', v_name;
    end if;
  end loop;

  -- (i) No trigger function is callable by an exposed role. The same defect
  --     F16's own assertion caught: PostgreSQL grants EXECUTE to PUBLIC by
  --     default, so a SECURITY DEFINER trigger function is callable by `anon`
  --     unless the grant is explicitly removed.
  for v_def in
    select p.proname
      from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('payment_registry_revisions_append_only',
                         'payment_registry_code_is_stable',
                         'payment_registry_is_never_deleted',
                         'payment_channel_cash_kind_guard',
                         'low_balance_threshold_guard',
                         'payment_reference_matches_channel',
                         'mirror_low_balance_settings',
                         'ledger_account_one_per_kind',
                         'notify_low_float')
  loop
    if pg_catalog.has_function_privilege('anon', 'public.' || v_def || '()', 'EXECUTE')
       or pg_catalog.has_function_privilege(
            'authenticated', 'public.' || v_def || '()', 'EXECUTE') then
      raise exception
        '% is executable by an exposed role; a trigger function must not be.',
        v_def;
    end if;
  end loop;

  raise notice
    'Phase 7 F17 installed. % cash kinds and % payment channels are rows; the six CHECK constraints that named them are foreign keys, the seven that said "only cash carries no reference" are a column on the channel, and the nine functions that listed the four codes read the register. A channel registered on the settings screen is usable without a migration, and no historical payment, balance or journal entry was touched.',
    (select pg_catalog.count(*) from public.cash_account_kinds),
    (select pg_catalog.count(*) from public.payment_channels);
end $$;

-- ===========================================================================
-- Legacy cutover, part 2 of 3 — an existing active loan, carried over.
--
-- ## What this migration is for
--
-- The business has loans running that were agreed before this system existed.
-- They are not applications, they are not disbursements, and they are not
-- new lending. Each one is a position: a principal advanced on a date, a flat
-- interest charge agreed with the borrower, a daily collection figure, an
-- amount already collected, and a balance still owed.
--
-- Nothing in the system could record one. Every route to an active loan runs
-- through `approve_loan`, which computes the interest from a rate and a term,
-- and `disburse_loan`, which pays the money out of a till. Both are right for
-- new lending and both are wrong here: the first would restate what the
-- borrower agreed, and the second would take money out of a drawer that was
-- emptied weeks ago.
--
-- So this migration adds the one path that does not exist —
-- `import_legacy_loan` — and nothing else changes about how a new loan is
-- made. `approve_loan`, `disburse_loan` and `post_payment` are untouched.
--
-- ## The three financial rules this exists to honour
--
-- The Owner's instruction of 2026-12-09:
--
--   1. **A historical disbursement does not touch current capital.** The cash
--      left the business before the books opened. There is no cash leg on the
--      entry this writes, so no till, wallet or bank balance moves and
--      `assert_cash_funds_available` has nothing to refuse.
--
--   2. **A historical repayment is not cash received now and not income
--      now.** The interest on these loans was earned in October and November
--      2026, before this ledger existed. Crediting `4100 Interest Income`
--      would put prior-period earnings in the current income statement. So
--      the opening entry credits equity, which is where prior results belong,
--      and `4100` is left alone.
--
--   3. **The opening position reconciles.** The one identity in this schema
--      that spans the loan book and the general ledger is
--      `GL 1200 Loans Receivable = dashboard_portfolio_summary.
--      principal_outstanding` (asserted by
--      scripts/certify-financial-reconciliation.mjs). So the entry debits
--      `1200` by the principal still owed on this loan *after* the opening
--      repayments are allocated — computed from the rows actually written,
--      not predicted — and credits `3000 Owner Capital` by the same figure.
--
--      Unearned interest is deliberately NOT on the balance sheet. This
--      system recognises interest when it is received, not when it is
--      contracted; putting the remaining interest into an asset account would
--      be a different accounting policy, applied to 27 loans and nothing
--      else.
--
-- ## Why the interest is written, not calculated
--
-- `loans.interest_method` already admits `'flat'`, which member loans use,
-- and `interest_basis` already admits `'per_loan'`. That is exactly what
-- these agreements are: a fixed charge over the loan, not a rate on a
-- reducing balance. The agreed figure goes into `total_interest` as recorded,
-- and `interest_rate_bps` carries the same charge expressed as a rate so that
-- every screen reading that column shows something true rather than a
-- placeholder. `calculate_loan_breakdown` is never called: it would answer a
-- question nobody asked these borrowers.
--
-- ## Why the collection schedule honours the daily figure
--
-- `generate_loan_schedule` derives the daily amount by dividing a
-- contractual month across the collection dates that fall inside it. For a
-- native loan that is the correct rule. For these, the daily amount IS the
-- agreement — "6,000 a day until it is cleared" — and dividing a month would
-- produce 5,750 and contradict the borrower's own book. So the schedule here
-- is built from the agreed daily figure: as many collections of it as the
-- total needs, with the remainder on the last one.
--
-- Within each collection, principal and interest are split pro rata on the
-- cumulative amount, which makes the column totals come to the agreed
-- principal and the agreed interest exactly. Nothing is guessed: the split is
-- arithmetic on figures the business supplied.
--
-- ## Why the repayments already made become one record
--
-- Balances in this schema are derived, never stored — `loan_balances` reads
-- posted payments and their allocations, and there is no `amount_paid`
-- column anywhere. So "323,500 already paid" can only be expressed as a
-- payment. The source register does not say when the instalments were handed
-- over or how each was split, and inventing 54 dated receipts would be
-- fabricating a history the business cannot vouch for.
--
-- So each loan gets ONE record, flagged `is_legacy_opening`, carrying the
-- amount the business says was collected, allocated across the earliest
-- collections by the system's own rule — interest first within a collection,
-- in due-date order, exactly as `post_payment` allocates. It is not a
-- receipt: no journal entry is posted for it, it never reaches a cash
-- account, and every cash and income figure is therefore untouched. It is the
-- opening paid-to-date, and it is labelled as one so no report can mistake it
-- for money taken over the counter today.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. The import register — provenance, and the idempotency guarantee
--
-- One row per source row. `source_reference` is the primary key, so a second
-- run of the same import cannot produce a second client, a second loan or a
-- second journal entry: the structure refuses it rather than a check
-- somebody could forget.
--
-- `figures_fingerprint` is the second half of that guarantee. A repeat whose
-- figures match is a no-op. A repeat whose figures have CHANGED is refused
-- outright, because silently keeping the first version would hide a
-- correction and silently applying the second would restate a loan a borrower
-- has been repaying against. Correcting an imported loan is a deliberate act,
-- not a side effect of re-running a script.
-- ---------------------------------------------------------------------------

create table public.legacy_loan_imports (
  source_reference text primary key,

  loan_id   uuid not null unique references public.loans (id) on delete restrict,
  client_id uuid not null references public.clients (id) on delete restrict,

  -- The figures exactly as the source register carried them, kept so the
  -- import can always be audited against the book it came from without
  -- reopening the spreadsheet.
  source_loan_date      date   not null,
  source_client_name    text   not null,
  source_principal      bigint not null,
  source_interest       bigint not null,
  source_total          bigint not null,
  source_daily          bigint not null,
  source_amount_paid    bigint not null,
  source_outstanding    bigint not null,

  figures_fingerprint text not null,

  -- What the import actually produced, so the opening position can be
  -- reconciled without recomputing it.
  installments_written     integer not null,
  opening_payment_id       uuid references public.loan_payments (id) on delete restrict,
  opening_principal_outstanding bigint not null,

  imported_at timestamptz not null default pg_catalog.now(),
  imported_by uuid references public.profiles (id) on delete set null,

  constraint legacy_loan_imports_reference_shape
    check (pg_catalog.btrim(source_reference) <> ''
           and pg_catalog.char_length(source_reference) <= 200),
  constraint legacy_loan_imports_name_not_blank
    check (pg_catalog.btrim(source_client_name) <> ''),
  constraint legacy_loan_imports_principal_positive
    check (source_principal > 0),
  constraint legacy_loan_imports_interest_non_negative
    check (source_interest >= 0),
  constraint legacy_loan_imports_total_follows
    check (source_total = source_principal + source_interest),
  constraint legacy_loan_imports_daily_positive
    check (source_daily > 0),
  constraint legacy_loan_imports_paid_non_negative
    check (source_amount_paid >= 0),
  constraint legacy_loan_imports_paid_within_contract
    check (source_amount_paid <= source_total),
  constraint legacy_loan_imports_outstanding_follows
    check (source_outstanding = source_total - source_amount_paid),
  constraint legacy_loan_imports_installments_positive
    check (installments_written >= 1),
  constraint legacy_loan_imports_opening_principal_non_negative
    check (opening_principal_outstanding >= 0),
  -- A loan with nothing yet collected has no opening payment, and one with a
  -- collection must have it. Half of either state is a half-written import.
  constraint legacy_loan_imports_payment_matches_paid
    check ((source_amount_paid = 0) = (opening_payment_id is null))
);

comment on table public.legacy_loan_imports is
  'One row per loan carried over from the register the business kept before this system. The source figures as recorded, what the import produced, and the key that makes a repeated import a no-op.';
comment on column public.legacy_loan_imports.figures_fingerprint is
  'A digest of the source figures. A repeat import with the same figures changes nothing; one with different figures is refused rather than silently restating a loan.';

create index legacy_loan_imports_client_idx on public.legacy_loan_imports (client_id);

alter table public.legacy_loan_imports enable row level security;

-- The Data API is given nothing by default and reads through the policy below.
-- A revoked privilege and a policy are not the same control: the policy decides
-- which rows a grant can reach, the revoke decides that there is no grant.
revoke all on table public.legacy_loan_imports from anon, authenticated;
-- Then grant back exactly what is wanted, so the privilege is deliberate
-- rather than whatever the database's defaults happened to leave. SELECT only:
-- the rows are written by `import_legacy_loan`, which runs as the table owner,
-- and the policy above decides which of them a session may see.
grant select on table public.legacy_loan_imports to authenticated;

-- Readable by anyone who may read the loan register; written only by the
-- import function, which is SECURITY DEFINER and owns the insert.
-- The capability call is wrapped in a scalar subquery so PostgreSQL evaluates
-- it once per statement rather than once per candidate row — the Phase 18
-- hoisting rule, which tests/db/rls-hoisting.test.ts holds every policy to.
-- The predicate is unchanged; only when it is evaluated changes.
create policy legacy_loan_imports_select_with_permission
  on public.legacy_loan_imports for select
  to authenticated
  using ((select public.user_has_permission('loans:read')));

create trigger legacy_loan_imports_no_update
  before update on public.legacy_loan_imports
  for each row execute function public.reject_mutation();

create trigger legacy_loan_imports_no_delete
  before delete on public.legacy_loan_imports
  for each row execute function public.reject_mutation();

-- ---------------------------------------------------------------------------
-- 2. A journal source of its own
--
-- Not `loan_disbursement`: nothing was disbursed by this system and the
-- entry has no cash leg, so filing it under that name would make the ledger
-- read as though a payout had happened. Not `opening_balance` either, which
-- is how capital is introduced and carries no loan.
--
-- A source type of its own also carries the idempotency: the unique index on
-- `(source_type, source_id)` means a second entry for the same loan is
-- impossible regardless of what calls what.
-- ---------------------------------------------------------------------------

alter table public.journal_entries drop constraint journal_entries_source_valid;
alter table public.journal_entries add constraint journal_entries_source_valid
  check (source_type in (
    'opening_balance',
    'legacy_loan_opening',
    'loan_disbursement',
    'loan_repayment',
    'payment_reversal',
    'penalty_charge',
    'transfer',
    'transfer_reversal',
    'expense',
    'expense_reversal',
    'other_income',
    'other_income_reversal',
    'reconciliation_adjustment',
    'adjustment',
    'membership_fee',
    'membership_fee_reversal',
    'savings_deposit',
    'savings_deposit_reversal',
    'savings_withdrawal',
    'savings_withdrawal_reversal',
    'benefit_payment',
    'benefit_payment_reversal',
    'agency_transaction',
    'agency_transaction_reversal',
    'agency_commission_settlement',
    'agency_payable_settlement',
    'agency_payable_settlement_reversal',
    'agency_float_replenishment',
    'agency_commission_settlement_reversal',
    'agency_commission_payout',
    'agency_commission_payout_reversal',
    'agency_commission_recovery',
    'agency_float_purchase',
    'agency_float_purchase_reversal',
    'agency_float_sale',
    'agency_float_sale_reversal',
    'agency_float_transfer',
    'agency_float_transfer_reversal',
    'agency_cash_banking',
    'agency_cash_banking_reversal',
    'bank_deposit',
    'bank_deposit_clearance',
    'bank_deposit_return',
    'bank_deposit_clearance_reversal',
    'capital_funding',
    'capital_funding_reversal'
  ));

-- ---------------------------------------------------------------------------
-- 3. The opening paid-to-date is marked as what it is
--
-- Every report that counts money taken over the counter, or interest earned
-- in a period, must be able to leave this row out. A marker column is the
-- only way to do that which a view written next year cannot miss by
-- accident, because the column is on the row rather than inferred from a
-- date or a note.
-- ---------------------------------------------------------------------------

alter table public.loan_payments
  add column is_legacy_opening boolean not null default false;

comment on column public.loan_payments.is_legacy_opening is
  'True only for the single record carrying what a legacy loan had already been repaid before this system. Not a receipt: no cash was received and no journal entry is posted for it. Every cash, collection-by-day and income figure must exclude it.';

create index loan_payments_legacy_opening_idx on public.loan_payments (loan_id)
  where is_legacy_opening;

-- At most one per loan. A second would double-count what the borrower had
-- already paid.
create unique index loan_payments_one_legacy_opening_per_loan
  on public.loan_payments (loan_id)
  where is_legacy_opening;

create or replace function public.loan_payments_guard_legacy_opening()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_importing boolean := coalesce(
    pg_catalog.current_setting('app.legacy_loan_import', true), ''
  ) = 'on';
begin
  if tg_op = 'INSERT' then
    if new.is_legacy_opening and not v_importing then
      raise exception
        'An opening paid-to-date record can only be written by the legacy loan import. Record a repayment through the payment screen instead.'
        using errcode = 'P0001';
    end if;
    return new;
  end if;

  if new.is_legacy_opening is distinct from old.is_legacy_opening then
    raise exception 'Whether a payment record is a legacy opening balance cannot be changed.'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

comment on function public.loan_payments_guard_legacy_opening() is
  'BEFORE INSERT/UPDATE on loan_payments: only the legacy import may write an opening paid-to-date, and the marker is immutable. Binds service_role too.';

-- A trigger function is reached through the trigger, never called directly,
-- so EXECUTE for the Data API roles is privilege nobody needs.
revoke all on function public.loan_payments_guard_legacy_opening()
  from public, anon, authenticated;

create trigger loan_payments_guard_legacy_opening
  before insert or update on public.loan_payments
  for each row execute function public.loan_payments_guard_legacy_opening();

-- ---------------------------------------------------------------------------
-- 4. The origination snapshot of a legacy borrower
--
-- `loan_client_snapshots` records who the business lent to, as they were at
-- origination. For these loans the honest answer is "a name, and nothing
-- else the register kept" — so the same six columns become nullable here,
-- under a constraint that admits the absence only for a loan that is in the
-- import register.
--
-- The CHECK constraints on the shape of a phone number and the sex
-- vocabulary are left in place, and still reject a malformed present value.
-- ---------------------------------------------------------------------------

alter table public.loan_client_snapshots
  alter column phone         drop not null,
  alter column sex           drop not null,
  alter column date_of_birth drop not null,
  alter column occupation    drop not null,
  alter column village_area  drop not null,
  alter column district      drop not null;

alter table public.loan_client_snapshots
  add column from_legacy_import boolean not null default false;

comment on column public.loan_client_snapshots.from_legacy_import is
  'True when this snapshot was taken by the legacy import, which is the only case in which the borrower details may be absent.';

alter table public.loan_client_snapshots
  add constraint loan_client_snapshots_complete_unless_legacy
  check (
    from_legacy_import
    or (
          phone         is not null
      and sex           is not null
      and date_of_birth is not null
      and occupation    is not null
      and village_area  is not null
      and district      is not null
    )
  );

comment on constraint loan_client_snapshots_complete_unless_legacy on public.loan_client_snapshots is
  'A snapshot taken at approval still records every borrower detail. Only the legacy import, whose source register kept none of them, may leave them absent.';

do $$
begin
  raise notice 'Legacy loan import: structures in place.';
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. The import itself
--
-- One source row, one transaction, one loan. Per-row rather than per-batch so
-- that a row the arithmetic refuses stops only itself, and so the opening
-- journal entry is per loan — which is what makes the
-- `(source_type, source_id)` unique index the idempotency guarantee.
--
-- The function re-validates every figure it is given. The caller has already
-- checked them, and that is not a reason to trust them: a validation that
-- lives only in a script is one a later script does not have.
-- ---------------------------------------------------------------------------

create or replace function public.import_legacy_loan(
  p_source_reference    text,
  p_client_name         text,
  p_loan_date           date,
  p_principal           bigint,
  p_agreed_interest     bigint,
  p_total_repayment     bigint,
  p_daily_repayment     bigint,
  p_amount_paid         bigint,
  p_outstanding_balance bigint
)
-- Every output column is prefixed `out_`. Without it the names would collide
-- with the columns of the tables this function writes, and PL/pgSQL resolves
-- an ambiguous reference by refusing the statement — which it did, on
-- `on conflict (client_id)`.
returns table (
  out_source_reference      text,
  out_client_id             uuid,
  out_client_number         text,
  out_client_created        boolean,
  out_loan_id               uuid,
  out_loan_number           text,
  out_installments          integer,
  out_principal_outstanding bigint,
  out_journal_entry_id      uuid,
  out_already_imported      boolean
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_name        text := pg_catalog.btrim(coalesce(p_client_name, ''));
  v_reference   text := pg_catalog.btrim(coalesce(p_source_reference, ''));
  v_fingerprint text;
  v_existing    public.legacy_loan_imports;
  v_client      public.clients;
  v_client_new  boolean := false;
  v_product     public.loan_products;
  v_branch      uuid;
  v_actor       uuid;
  v_actor_name  text;
  v_tz          text;
  v_at          timestamptz;
  v_loan_id     uuid;
  v_loan_number text;
  v_period_id   uuid;
  v_count       integer;
  v_term        smallint;
  v_rate_bps    integer;
  v_payment_id  uuid := null;
  v_entry_id    uuid := null;
  v_principal_out bigint;
  v_principal_recovered bigint;
  v_sum_principal bigint;
  v_sum_interest  bigint;
  v_sum_expected  bigint;
  v_alloc_total   bigint;
  v_limit         integer;
  v_active        integer;
  v_bad_rows      integer;
begin
  -- --- The figures, re-checked here -------------------------------------
  if v_reference = '' then
    raise exception 'A legacy import needs a source reference saying which row it came from.'
      using errcode = 'P0001';
  end if;

  if v_name = '' then
    raise exception 'Source row % has no client name.', v_reference using errcode = 'P0001';
  end if;

  if p_loan_date is null then
    raise exception 'Source row % has no loan date.', v_reference using errcode = 'P0001';
  end if;

  if p_loan_date > public.business_date() then
    raise exception
      'Source row % is dated %, which is in the future. A loan that has not been made cannot be imported as running.',
      v_reference, p_loan_date
      using errcode = 'P0001';
  end if;

  if p_principal is null or p_principal <= 0 then
    raise exception 'Source row %: the original principal must be a positive number of shillings.', v_reference
      using errcode = 'P0001';
  end if;

  if p_agreed_interest is null or p_agreed_interest < 0 then
    raise exception 'Source row %: the agreed interest must be zero or more.', v_reference
      using errcode = 'P0001';
  end if;

  if p_total_repayment is null or p_total_repayment <> p_principal + p_agreed_interest then
    raise exception
      'Source row % does not add up: principal % plus interest % is %, but the total repayment given is %. Hold this record until the Secretary confirms the figures.',
      v_reference, p_principal, p_agreed_interest, p_principal + p_agreed_interest, p_total_repayment
      using errcode = 'P0001';
  end if;

  if p_daily_repayment is null or p_daily_repayment <= 0 then
    raise exception 'Source row %: the daily repayment must be a positive number of shillings.', v_reference
      using errcode = 'P0001';
  end if;

  if p_daily_repayment > p_total_repayment then
    raise exception
      'Source row %: a daily repayment of % is more than the whole loan of %.',
      v_reference, p_daily_repayment, p_total_repayment
      using errcode = 'P0001';
  end if;

  if p_amount_paid is null or p_amount_paid < 0 then
    raise exception 'Source row %: the amount already paid must be zero or more.', v_reference
      using errcode = 'P0001';
  end if;

  if p_amount_paid > p_total_repayment then
    raise exception
      'Source row %: % has already been paid against a loan of %, which is more than was ever owed. Hold this record until the Secretary confirms the figures.',
      v_reference, p_amount_paid, p_total_repayment
      using errcode = 'P0001';
  end if;

  if p_outstanding_balance is null
     or p_outstanding_balance <> p_total_repayment - p_amount_paid then
    raise exception
      'Source row % does not reconcile: total % less paid % is %, but the outstanding balance given is %. Hold this record until the Secretary confirms the figures.',
      v_reference, p_total_repayment, p_amount_paid,
      p_total_repayment - p_amount_paid, p_outstanding_balance
      using errcode = 'P0001';
  end if;

  -- --- Idempotency --------------------------------------------------------
  v_fingerprint := pg_catalog.md5(
    pg_catalog.concat_ws('|', v_name, p_loan_date::text, p_principal::text,
      p_agreed_interest::text, p_total_repayment::text, p_daily_repayment::text,
      p_amount_paid::text, p_outstanding_balance::text)
  );

  select * into v_existing
  from public.legacy_loan_imports i
  where i.source_reference = v_reference;

  if found then
    if v_existing.figures_fingerprint <> v_fingerprint then
      raise exception
        'Source row % was already imported as loan %, with different figures. Correct the imported loan deliberately rather than re-importing it; a re-import would restate a loan the borrower has been repaying against.',
        v_reference,
        (select l.loan_number from public.loans l where l.id = v_existing.loan_id)
        using errcode = 'P0001';
    end if;

    -- Same row, same figures: nothing to do. This is what makes a repeated
    -- run of the whole import safe.
    return query
      select v_existing.source_reference,
             v_existing.client_id,
             (select c.client_number from public.clients c where c.id = v_existing.client_id),
             false,
             v_existing.loan_id,
             (select l.loan_number from public.loans l where l.id = v_existing.loan_id),
             v_existing.installments_written,
             v_existing.opening_principal_outstanding,
             (select e.id from public.journal_entries e
               where e.source_type = 'legacy_loan_opening' and e.source_id = v_existing.loan_id),
             true;
    return;
  end if;

  -- --- Who is doing this --------------------------------------------------
  -- A cutover is the Owner's act. Resolved rather than passed in, so the
  -- attribution on 27 loans cannot be set to somebody who never saw them.
  select p.id, p.full_name into v_actor, v_actor_name
  from public.profiles p
  join public.user_roles ur on ur.profile_id = p.id
  where ur.role_key = 'owner_admin' and p.status = 'active'
  order by p.created_at
  limit 1;

  if v_actor is null then
    raise exception 'No active Owner profile exists to attribute the legacy import to.'
      using errcode = 'P0001';
  end if;

  select cs.timezone into v_tz from public.company_settings cs where cs.id = 1;
  if v_tz is null or pg_catalog.btrim(v_tz) = '' then
    raise exception 'The business timezone is not configured, so collection dates cannot be determined.'
      using errcode = 'P0001';
  end if;

  -- Midday in Kampala on the day the loan was made. Midday rather than
  -- midnight so that the date is the same calendar day in the business zone
  -- however the server is set, which is the property every schedule anchor in
  -- this schema depends on.
  -- `date + time` rather than a cast through a bare `timestamp`, which the
  -- schema's column-type discipline forbids anywhere in a migration. The
  -- value is identical: a naive local instant, then read in the business zone.
  v_at := (p_loan_date + pg_catalog.time '12:00:00') at time zone v_tz;

  select * into v_product from public.loan_products where product_code = 'IL-LEGACY';
  if v_product.id is null then
    raise exception 'The IL-LEGACY loan product does not exist, so an imported loan cannot name what it was.'
      using errcode = 'P0001';
  end if;

  select b.id into v_branch from public.branches b order by b.branch_code limit 1;
  if v_branch is null then
    raise exception 'No branch exists to attribute the imported loan to.' using errcode = 'P0001';
  end if;

  -- Announce the import for the two guards that permit what nothing else may:
  -- a client with absent personal details, and an opening paid-to-date.
  -- Transaction-local, so it is gone the moment this commits or rolls back.
  perform pg_catalog.set_config('app.legacy_client_import', 'on', true);
  perform pg_catalog.set_config('app.legacy_loan_import', 'on', true);

  -- --- The client ---------------------------------------------------------
  -- Matched among legacy imports only, on the recorded name, so a second
  -- source row for the same borrower reuses the record rather than creating a
  -- twin — and so a re-run that somehow reached this point still cannot.
  -- Deliberately NOT matched against clients registered at the counter: those
  -- have full details, and tying a legacy loan to one of them on a name alone
  -- would be a guess about identity.
  select * into v_client
  from public.clients c
  where c.imported_from_legacy
    and pg_catalog.lower(pg_catalog.btrim(c.full_name)) = pg_catalog.lower(v_name)
  order by c.created_at
  limit 1;

  if v_client.id is null then
    insert into public.clients (
      full_name, status, registered_at,
      imported_from_legacy, legacy_source_reference, notes
    )
    values (
      v_name, 'active', v_at,
      true, v_reference,
      'Carried over from the register kept before this system. Telephone number, National Identification Number and the remaining personal details were not recorded there and must be collected before this client is issued a new loan.'
    )
    returning * into v_client;

    v_client_new := true;

    -- The identity row exists with a NULL NIN rather than not existing, so
    -- the Secretary has somewhere to put the number without a path having to
    -- create the row first.
    insert into public.client_identities (client_id, nin, id_document_path)
    values (v_client.id, null, null)
    on conflict (client_id) do nothing;
  end if;

  -- The active-loan ceiling, asked here because the trigger that enforces it
  -- fires on UPDATE and this path inserts a loan already active.
  select bs.max_active_loans_per_client into v_limit
  from public.business_settings bs where bs.id = 1;

  if v_limit is null then
    raise exception 'Business settings are unavailable; a loan cannot be activated.'
      using errcode = 'P0001';
  end if;

  select pg_catalog.count(*) into v_active
  from public.loans l
  where l.client_id = v_client.id and l.status = 'active';

  if v_active >= v_limit then
    raise exception
      'Source row %: % already has % active loan(s) and the limit is %. Import the remaining loan only once the Owner has decided which agreement stands.',
      v_reference, v_name, v_active, v_limit
      using errcode = 'P0001';
  end if;

  -- --- The collection plan, sized from the agreed daily figure -----------
  v_count := ((p_total_repayment + p_daily_repayment - 1) / p_daily_repayment)::integer;

  -- The term, derived from how long those collections actually run rather
  -- than chosen. The source register records no term; this is the smallest
  -- whole number of months that contains the schedule.
  v_term := greatest(1, pg_catalog.ceil(v_count / 30.0)::integer)::smallint;

  -- The flat charge, expressed as a rate, so every screen reading
  -- `interest_rate_bps` shows the true charge rather than a placeholder.
  v_rate_bps := pg_catalog.round(
    (p_agreed_interest::numeric / p_principal::numeric) * 10000
  )::integer;

  -- --- The loan -----------------------------------------------------------
  -- Written active, with its lifecycle timestamps on the day the agreement
  -- was made. There is no draft, no submission and no approval queue, because
  -- none of those things happened in this system — and inventing them would
  -- put a reviewer's name against a decision nobody here made. `created_at`
  -- is set to the same moment so the chronology constraints hold and so the
  -- loan register orders these where they belong.
  insert into public.loans (
    client_id, branch_id, loan_product_id,
    principal_amount, interest_rate_bps, interest_method, interest_basis,
    loan_term_months, repayment_frequency,
    total_interest, total_expected_repayment,
    currency_code,
    min_loan_amount_applied, max_loan_amount_applied,
    grace_period_days_applied, penalty_rate_bps_applied,
    proposed_disbursement_date, status,
    approved_at, approved_by, disbursed_at, disbursed_by,
    created_at, updated_at,
    notes
  )
  values (
    v_client.id, v_branch, v_product.id,
    p_principal, v_rate_bps, 'flat', 'per_loan',
    v_term, 'daily',
    p_agreed_interest, p_total_repayment,
    'UGX',
    v_product.min_amount, v_product.max_amount,
    -- The penalty the business can evidence for these agreements is none.
    --
    -- This is the one place the import would otherwise apply a current system
    -- setting to a historical contract, which is exactly what the Owner's
    -- instruction forbids. `IL-LEGACY` carries a 50% expiry penalty, and the
    -- source register records no penalty terms at all. Left at the product
    -- figure, the first repayment on an expired imported loan would have
    -- charged 50% of its outstanding balance — on a 172,500 loan, 86,250 that
    -- the borrower was never told about and that the business never agreed.
    -- Observed happening, on the first test repayment, before this line
    -- existed.
    --
    -- Zero is not a workaround: `ensure_penalty_applied` already treats a
    -- zero rate as "the business has configured no charge" and records
    -- nothing, so this reaches the right outcome through the system's own
    -- path. The grace period is kept at the product's, because it affects
    -- only when a loan is *described* as expired, which is a true observation
    -- and not a charge.
    --
    -- Arrears still show. A borrower behind on the agreed daily collection is
    -- behind, and the business needs to see it; what does not happen is a
    -- penalty being invented for the period before these books opened.
    v_product.grace_period_days, 0,
    p_loan_date, 'active',
    v_at, v_actor, v_at, v_actor,
    v_at, pg_catalog.now(),
    'Existing loan carried over from the register kept before this system (source ' || v_reference ||
    '). The principal, the agreed interest, the total repayable and the daily collection are exactly as the business recorded them; nothing was recalculated. No money was disbursed by this system and no cash account was touched.'
  )
  returning id, loan_number into v_loan_id, v_loan_number;

  -- --- The contract -------------------------------------------------------
  -- One period, because the agreement is one flat charge over the loan. A
  -- month-by-month breakdown would be an invention: the business and the
  -- borrower agreed a single figure, not a schedule of monthly interest.
  insert into public.loan_periods (
    loan_id, period_number, opening_principal, principal_portion,
    interest, total_obligation, closing_principal
  )
  values (
    v_loan_id, 1, p_principal, p_principal,
    p_agreed_interest, p_total_repayment, 0
  )
  returning id into v_period_id;

  -- --- The schedule header ------------------------------------------------
  insert into public.loan_schedules (
    loan_id, repayment_frequency, frequency_label, interval_days,
    disbursement_date, business_timezone, generator_version, generated_by
  )
  select v_loan_id, f.key, f.label, f.interval_days,
         p_loan_date, v_tz, 1, v_actor
  from public.repayment_frequencies f
  where f.key = 'daily';

  -- --- The collections ----------------------------------------------------
  --
  -- `v_count - 1` collections of the agreed daily amount and a final one
  -- carrying what is left, dated one day apart from the day after the loan
  -- was made.
  --
  -- The principal/interest split is pro rata on the cumulative amount
  -- collected, taken as a difference of running totals. That construction is
  -- what makes the columns sum to the agreed principal and the agreed
  -- interest to the shilling, rather than approximately — and the assertions
  -- below check it rather than trusting it.
  insert into public.loan_installments (
    loan_id, loan_period_id, loan_period_number,
    installment_number, period_installment_number,
    due_date, scheduled_principal, scheduled_interest, expected_amount
  )
  with steps as (
    select
      i,
      case when i < v_count
           then p_daily_repayment
           else p_total_repayment - ((v_count - 1)::bigint * p_daily_repayment)
      end as amount,
      case when i < v_count
           then i::bigint * p_daily_repayment
           else p_total_repayment
      end as cumulative
    from pg_catalog.generate_series(1, v_count) as i
  ),
  running as (
    select
      i, amount,
      -- Half-up, in integers, on the cumulative figure.
      (p_agreed_interest * cumulative + p_total_repayment / 2) / p_total_repayment
        as cumulative_interest
    from steps
  ),
  split as (
    select
      i, amount,
      cumulative_interest
        - coalesce(pg_catalog.lag(cumulative_interest) over (order by i), 0)
        as scheduled_interest
    from running
  )
  select
    v_loan_id, v_period_id, 1,
    s.i, s.i,
    (p_loan_date + s.i)::date,
    s.amount - s.scheduled_interest,
    s.scheduled_interest,
    s.amount
  from split s;

  -- Asserted rather than assumed, inside the transaction, so a schedule that
  -- does not reconcile takes the whole import down with it.
  select pg_catalog.count(*) into v_bad_rows
  from public.loan_installments li
  where li.loan_id = v_loan_id
    and (li.scheduled_principal < 0 or li.scheduled_interest < 0);

  if v_bad_rows > 0 then
    raise exception
      'Source row %: % collection(s) came out with a negative principal or interest component. The import is refused rather than written.',
      v_reference, v_bad_rows
      using errcode = 'P0001';
  end if;

  select pg_catalog.sum(li.scheduled_principal),
         pg_catalog.sum(li.scheduled_interest),
         pg_catalog.sum(li.expected_amount)
    into v_sum_principal, v_sum_interest, v_sum_expected
  from public.loan_installments li
  where li.loan_id = v_loan_id;

  if v_sum_principal <> p_principal
     or v_sum_interest <> p_agreed_interest
     or v_sum_expected <> p_total_repayment then
    raise exception
      'Source row %: the collection schedule does not reconcile with the agreement. Scheduled principal %, interest %, total % against an agreed %, % and %.',
      v_reference, v_sum_principal, v_sum_interest, v_sum_expected,
      p_principal, p_agreed_interest, p_total_repayment
      using errcode = 'P0001';
  end if;

  -- --- What has already been repaid --------------------------------------
  if p_amount_paid > 0 then
    insert into public.loan_payments (
      loan_id, client_id, amount, payment_method, external_reference,
      idempotency_key, received_at, recorded_by,
      outstanding_before, outstanding_after,
      client_name_at_payment, recorded_by_label, notes,
      is_legacy_opening
    )
    values (
      v_loan_id, v_client.id, p_amount_paid, 'cash', null,
      -- Derived from the source reference, so even a caller that bypassed the
      -- import register could not write this twice.
      pg_catalog.md5('legacy-opening:' || v_reference)::uuid,
      pg_catalog.now(), v_actor,
      p_total_repayment, p_total_repayment - p_amount_paid,
      v_client.full_name,
      'Legacy import (' || v_actor_name || ')',
      'Opening paid-to-date carried over from the register kept before this system (source ' || v_reference ||
      '). This is the total the business recorded as already collected, not a receipt: no cash was received and no journal entry is posted for it. The individual historical collection dates were not recorded and have not been invented.',
      true
    )
    returning id into v_payment_id;

    -- Allocated by the system's own rule — earliest collection first,
    -- interest before principal within a collection — which is exactly what
    -- `post_payment` does. So an imported loan's coverage, arrears and
    -- payoff figures are computed from the same arithmetic as a native one.
    with ordered as (
      select
        li.id,
        li.expected_amount,
        li.scheduled_interest,
        pg_catalog.sum(li.expected_amount) over (
          order by li.due_date, li.installment_number
          rows between unbounded preceding and 1 preceding
        ) as owed_before
      from public.loan_installments li
      where li.loan_id = v_loan_id
    ),
    taken as (
      select
        o.id,
        o.scheduled_interest,
        least(o.expected_amount,
              greatest(p_amount_paid - coalesce(o.owed_before, 0), 0)) as take
      from ordered o
    )
    insert into public.payment_allocations (
      payment_id, installment_id, penalty_id, loan_id,
      allocated_amount, allocated_principal, allocated_interest, allocated_penalty
    )
    select
      v_payment_id, t.id, null, v_loan_id,
      t.take,
      t.take - least(t.scheduled_interest, t.take),
      least(t.scheduled_interest, t.take),
      0
    from taken t
    where t.take > 0;

    select coalesce(pg_catalog.sum(a.allocated_amount), 0) into v_alloc_total
    from public.payment_allocations a
    where a.payment_id = v_payment_id;

    if v_alloc_total <> p_amount_paid then
      raise exception
        'Source row %: the opening repayments allocated to % against an amount paid of %. The import is refused.',
        v_reference, v_alloc_total, p_amount_paid
        using errcode = 'P0001';
    end if;
  end if;

  -- --- The opening accounting entry --------------------------------------
  --
  -- Read back from the loan book rather than predicted, so the ledger cannot
  -- disagree with the balance every screen shows.
  select b.principal_remaining into v_principal_out
  from public.loan_balances b
  where b.loan_id = v_loan_id;

  v_principal_recovered := p_principal - v_principal_out;

  if v_principal_out < 0 or v_principal_recovered < 0 then
    raise exception
      'Source row %: the opening principal position came out at % with % recovered, which cannot be right. The import is refused.',
      v_reference, v_principal_out, v_principal_recovered
      using errcode = 'P0001';
  end if;

  -- The outstanding balance the business recorded, checked against what the
  -- system now derives. This is the whole point of the import: if these
  -- disagree, the loan on screen would not be the loan in the book.
  if (select b.total_outstanding from public.loan_balances b where b.loan_id = v_loan_id)
     <> p_outstanding_balance then
    raise exception
      'Source row %: the imported loan reports an outstanding balance of % but the register says %. The import is refused.',
      v_reference,
      (select b.total_outstanding from public.loan_balances b where b.loan_id = v_loan_id),
      p_outstanding_balance
      using errcode = 'P0001';
  end if;

  -- Four legs, stating the whole position: the principal that was advanced,
  -- and the part of it that has already come back. `post_journal` drops a leg
  -- that is zero, so a loan with nothing yet repaid posts two.
  --
  -- There is NO cash leg and NO income leg. That is the entry's reason for
  -- existing: the money moved before these books opened, so current capital
  -- is untouched, and the interest already collected was earned in a prior
  -- period, so it sits in equity rather than in this period's income.
  v_entry_id := public.post_journal(
    v_branch,
    p_loan_date,
    'Opening position, loan ' || v_loan_number || ' — carried over from the previous register',
    'legacy_loan_opening', v_loan_id, v_loan_id, v_client.id,
    pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'account_id', public.ledger_account_by_code('1200'),
        'debit', p_principal, 'credit', 0,
        'memo', 'Principal advanced before this system; no cash left a company account today'),
      pg_catalog.jsonb_build_object(
        'account_id', public.ledger_account_by_code('3000'),
        'debit', 0, 'credit', p_principal,
        'memo', 'Funded by owner capital introduced before these books opened'),
      pg_catalog.jsonb_build_object(
        'account_id', public.ledger_account_by_code('3000'),
        'debit', v_principal_recovered, 'credit', 0,
        'memo', 'Principal already recovered before this system'),
      pg_catalog.jsonb_build_object(
        'account_id', public.ledger_account_by_code('1200'),
        'debit', 0, 'credit', v_principal_recovered,
        'memo', 'Principal already recovered before this system')
    ),
    v_at, v_actor, 'Legacy import (' || v_actor_name || ')'
  );

  -- --- The origination snapshot ------------------------------------------
  insert into public.loan_client_snapshots (
    loan_id, client_id, client_number, full_name,
    phone, alternative_phone, sex, date_of_birth,
    occupation, business_type, village_area, district,
    client_status_at_origination, captured_at, from_legacy_import
  )
  values (
    v_loan_id, v_client.id, v_client.client_number, v_client.full_name,
    v_client.phone, v_client.alternative_phone, v_client.sex, v_client.date_of_birth,
    v_client.occupation, v_client.business_type, v_client.village_area, v_client.district,
    v_client.status, v_at, true
  );

  insert into public.loan_product_snapshots (
    loan_id, product_id, product_code, product_name,
    min_amount, max_amount, interest_rate_bps, interest_method,
    min_term_months, max_term_months, repayment_frequency,
    grace_period_days, penalty_rate_bps, penalty_method,
    guarantor_required, min_guarantors, collateral_required,
    early_repayment, extra_payment, application_profile,
    interest_rate_overridden, captured_at, requires_membership, interest_source
  )
  values (
    v_loan_id, v_product.id, v_product.product_code, v_product.name,
    v_product.min_amount, v_product.max_amount, v_rate_bps, 'flat',
    v_product.min_term_months, v_product.max_term_months, 'daily',
    -- The snapshot records what was applied, which is a zero penalty: see the
    -- loan insert above. A snapshot that said 5000 would describe terms this
    -- loan does not carry.
    v_product.grace_period_days, 0, v_product.penalty_method,
    false, 0, false,
    v_product.early_repayment, v_product.extra_payment, v_product.application_profile,
    false, v_at, false, 'product'
  );

  -- No penalty may arise from the act of importing. Asserted rather than
  -- assumed, because this is the failure that would have been discovered by a
  -- borrower being asked for money they do not owe.
  if exists (select 1 from public.loan_penalties lp where lp.loan_id = v_loan_id) then
    raise exception
      'Source row %: importing this loan produced a penalty charge, which it must never do. The import is refused.',
      v_reference
      using errcode = 'P0001';
  end if;

  -- --- The import register ------------------------------------------------
  insert into public.legacy_loan_imports (
    source_reference, loan_id, client_id,
    source_loan_date, source_client_name, source_principal, source_interest,
    source_total, source_daily, source_amount_paid, source_outstanding,
    figures_fingerprint, installments_written, opening_payment_id,
    opening_principal_outstanding, imported_by
  )
  values (
    v_reference, v_loan_id, v_client.id,
    p_loan_date, v_name, p_principal, p_agreed_interest,
    p_total_repayment, p_daily_repayment, p_amount_paid, p_outstanding_balance,
    v_fingerprint, v_count, v_payment_id,
    v_principal_out, v_actor
  );

  return query
    select v_reference, v_client.id, v_client.client_number, v_client_new,
           v_loan_id, v_loan_number, v_count, v_principal_out, v_entry_id, false;
end;
$$;

comment on function public.import_legacy_loan(text, text, date, bigint, bigint, bigint, bigint, bigint, bigint) is
  'Carries one loan over from the register the business kept before this system: the client (with the personal details absent and marked incomplete), the loan active on its original terms, the collection schedule at the agreed daily figure, the opening paid-to-date, and an opening journal entry with no cash and no income leg. Re-validates every figure and refuses a row that does not reconcile. Idempotent per source reference.';

revoke all on function public.import_legacy_loan(text, text, date, bigint, bigint, bigint, bigint, bigint, bigint)
  from public, anon, authenticated;

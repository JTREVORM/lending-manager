-- ===========================================================================
-- An existing running loan can be taken on, with the date it was actually
-- agreed, the repayments that were actually collected, and an explicit answer
-- about whose cash paid it out.
--
-- ## The defect this closes
--
-- `import_legacy_loan` (20261209000400) carried 27 loans over from the paper
-- register, and it was built for exactly that: one pass, one source row per
-- loan, figures taken as recorded. It has three limits that the four
-- misstated loans have now run into.
--
--   1. **The repayments are one number.** The register recorded only a total
--      paid to date, so the import writes a single opening paid-to-date and
--      says in its own note that "the individual historical collection dates
--      were not recorded and have not been invented". The borrowers have now
--      confirmed their collection history, and there is nowhere to put it.
--
--   2. **The funding treatment is assumed.** Every import credits Owner
--      Capital, because every loan in that pass was advanced before these
--      books opened. A loan the business paid out last week in cash and never
--      recorded is a different fact, and posting it as capital introduced
--      would hide a real cash movement out of a real till.
--
--   3. **The borrower is matched by name.** The import creates or finds a
--      client by name among legacy records, which is right for a bulk cutover
--      and wrong for a single correction: it is how one borrower becomes two
--      records. A take-on names the client.
--
-- And one that matters more than any of them: nothing checked the price. The
-- import writes `interest_rate_bps` derived from the agreement and inserts the
-- loan directly, so a historical agreement charging more than the product
-- permits was recorded without anybody being told. This function refuses that
-- unless the Owner authorises it in writing, and records the authorisation in
-- the same register F3 uses.
--
-- ## What this migration does
--
--   1. Adds `public.loan_take_ons`, an append-only register, with the source
--      reference unique so a paper agreement cannot be taken on twice.
--   2. Adds the `loans:take_on` capability, the Owner's alone.
--   3. Adds `public.take_on_existing_agreement`.
--   4. Widens what `loan_payments.is_legacy_opening` covers, from one
--      aggregate paid-to-date per loan to any collection carried over as part
--      of an opening position, and replaces the one-per-loan unique index
--      with the invariant it was protecting.
--   5. Corrects `legacy_loan_imports_select_with_permission`, which asks for
--      `loans:read` — a capability that does not exist in
--      `public.permissions`. It fails closed, so no authenticated session can
--      read the cutover register at all. The capability it meant is
--      `loans:view`.
--
-- ## The three funding treatments, which are the point of the function
--
--   - `opening_position` — the principal left the business before these books
--     opened. No cash account is touched: Dr `1200`, Cr `3000`, exactly as the
--     cutover import posts, with the part already recovered posted back the
--     other way so the opening receivable is the balance actually outstanding.
--
--   - `cash_already_paid_out` — the cash left a company account that *is* on
--     these books, and the loan was never recorded. Dr `1200`, Cr the named
--     cash account, dated the day the money was handed over. The account must
--     be spendable, must belong to the loan's branch and must have held the
--     money: `assert_spendable_account` and `assert_cash_funds_available` are
--     applied exactly as `post_disbursement_journal` applies them, so this
--     cannot be used to pay out of a till that was never funded.
--
--   - `superseded_record` — the position is being taken over from a record
--     this take-on replaces. Dr `1200`, Cr `1900`, against which the
--     restatement of the misstated record debits `1900` (F1). Permitted only
--     with `p_supersedes_loan_id`, and only where that record came onto the
--     books as a cash disbursement — which is the case where the cash leg
--     already exists and must not be posted a second time.
--
-- ## Superseding a record, and the one rule that governs it
--
-- Where a take-on replaces an existing record, the funding treatment is
-- checked against how that record came onto the books. The rule is not that
-- the two must match; it is that **the same payout is never posted as cash
-- twice**:
--
--   - the predecessor posted a disbursement — the cash leg exists, so
--     `superseded_record` is the only treatment permitted;
--
--   - the predecessor posted an opening position — no cash leg exists, so
--     either `opening_position` (the cash really did leave before these books
--     opened) or `cash_already_paid_out` (it came out of a company account on
--     these books and the cutover import recorded the funding wrongly, so
--     this is the first and only cash leg for it) is honest, and
--     `superseded_record` is refused because nothing was ever put in `1900`
--     for that record to take out.
--
-- Which of the two applies is a question about where the money came from, not
-- about what the records say, so it is the caller's to answer and the
-- register records the answer.
--
-- ## How the collections are treated follows from that, and not separately
--
-- A collection is a real receipt exactly when the principal itself was a real
-- cash movement on these books. That one rule decides everything about it:
--
--   - with `cash_already_paid_out`, the money was lent out of a till on these
--     books, so what came back came back into one. Each collection is posted
--     as the receipt it was — Dr the till it arrived in, Cr `1200` for the
--     principal it recovered, Cr `4100` for the interest it earned — through
--     `post_repayment_journal`, the same function every other repayment in
--     this system goes through. The opening entry then carries the whole
--     principal, because the collections credit their own share back.
--
--   - with `opening_position` or `superseded_record`, the cash was taken
--     before this loan was on these books, or is already accounted for on the
--     record being replaced. Posting it now would put money in today's till
--     that is not there and recognise in this period interest earned in
--     another, so no journal entry is posted for it. Its effect is inside the
--     opening position: the principal it recovered is posted back to the
--     funding account, which is why the receivable put on the books is what is
--     left outstanding rather than the original principal.
--
-- A collection that posts no entry is written with `is_legacy_opening`, so
-- 20261213000100 refuses to reverse it: you cannot refund cash the business
-- took before these books opened. A collection posted as a receipt is an
-- ordinary payment and is reversible like any other, because the money really
-- is in the till.
--
-- ## The price, compared in shillings rather than in basis points
--
-- A flat charge agreed as one figure over a loan is not a monthly rate, and
-- turning it into one to compare it with the product's band introduces
-- rounding that the comparison must not then be defeated by. Borrower
-- CL26041's agreement is the case in point: 41,100 of interest on 273,900 is
-- 15.0055% — fifteen per cent, and fifteen shillings of rounding — which
-- expressed as basis points comes out at 1,501 against a ceiling of 1,500 and
-- would be refused for a rounding artefact.
--
-- So the ceiling is applied to the money. The interest the product's maximum
-- rate permits over the months the collections run is computed in shillings,
-- and the agreed interest may exceed it by at most
-- `business_settings.agreed_total_tolerance_ugx` — the same Owner-approved
-- tolerance F3 added, capped by a CHECK at 10,000 so widening it needs a
-- migration. Beyond that the Owner must authorise the price in writing, and
-- the authorisation is recorded in the register F3 keeps.
--
-- The implied monthly rate is still recorded, because it is what a reader
-- wants to see. It is not what the control is applied to.
--
-- ## Over how many months
--
-- The months the ceiling is applied over are the collection span, not the
-- integer term the loan record stores. The term is `ceil(collections / 30)`,
-- which is a step: an agreement collected over thirty days is one month and
-- one collected over thirty-one is two, so a single shilling off the daily
-- figure would double the interest the product appeared to permit. On
-- borrower B's confirmed agreement that is the difference between a ceiling of
-- 67,379 and one of 130,410, and the second number is not a control.
--
-- So the span is `collections / 30`, carried as a fraction — but never below
-- one month, because `IL-LEGACY`'s minimum term is one month and a loan
-- collected inside a month is still a one-month loan. Pro rata above, floored
-- at the minimum below: strictly tighter than the term in every case where
-- the two differ.
--
-- Only the ceiling is applied. A historical agreement that charged *less*
-- than the product's minimum is still what the borrower agreed, and refusing
-- to record it would refuse the truth; a minimum protects the business's own
-- margin on a loan it is about to write, which this is not.
--
-- ## What it does not change
--
--   - `import_legacy_loan` is untouched. The 27 loans it carried over stay
--     exactly as they are, and a re-run of it is still a no-op.
--   - No contract is edited. Everything this function writes, it writes once,
--     inside one transaction, against the same append-only tables every other
--     path writes.
--   - The interest-rate ceiling is not relaxed. It is applied where it was
--     not applied before.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. The register
-- ---------------------------------------------------------------------------

create table public.loan_take_ons (
  id uuid primary key default pg_catalog.gen_random_uuid(),

  -- Unique, so the same paper agreement cannot be taken on twice under two
  -- loan numbers. This is the idempotency key of the whole operation.
  source_reference text not null unique,

  loan_id   uuid not null references public.loans (id) on delete restrict,
  client_id uuid not null references public.clients (id) on delete restrict,

  agreement_date    date   not null,
  source_principal  bigint not null,
  source_interest   bigint not null,
  source_total      bigint not null,
  source_daily      bigint not null,
  source_collected  bigint not null,

  funding_treatment  text not null,
  funding_account_id uuid references public.ledger_accounts (id) on delete restrict,

  implied_monthly_rate_bps integer not null,
  product_max_rate_bps     integer not null,
  -- The interest the product's ceiling permits over this term, in shillings,
  -- and the rounding tolerance applied to the comparison. Both recorded, so
  -- the decision can be re-checked years later without re-deriving what the
  -- settings were on the day.
  ceiling_interest         bigint  not null,
  tolerance_applied        bigint  not null,
  rate_authorised_by       uuid references public.profiles (id) on delete set null,
  rate_authorisation       text,

  installments_written integer not null,
  repayments_written   integer not null,
  opening_receivable   bigint  not null,
  journal_entry_id     uuid references public.journal_entries (id) on delete restrict,

  supersedes_loan_id uuid references public.loans (id) on delete restrict,
  restatement_id     uuid references public.loan_restatements (id) on delete restrict,

  -- Of the figures, so a second call with the same reference and the same
  -- agreement is a no-op and one with different figures is refused rather
  -- than silently writing a second loan.
  figures_fingerprint text not null,

  taken_on_at       timestamptz not null default pg_catalog.now(),
  taken_on_by       uuid references public.profiles (id) on delete set null,
  taken_on_by_label text not null,

  constraint loan_take_ons_reference_said
    check (pg_catalog.btrim(source_reference) <> ''),
  constraint loan_take_ons_adds_up
    check (source_total = source_principal + source_interest),
  constraint loan_take_ons_amounts_sane
    check (
      source_principal > 0
      and source_interest >= 0
      and source_daily > 0
      and source_collected >= 0
      and source_collected <= source_total
      and opening_receivable >= 0
    ),
  constraint loan_take_ons_treatment_valid
    check (funding_treatment in
      ('opening_position', 'cash_already_paid_out', 'superseded_record')),
  -- A cash payout names the account it came out of; the other two never do.
  constraint loan_take_ons_account_follows_treatment
    check ((funding_treatment = 'cash_already_paid_out') = (funding_account_id is not null)),
  -- Taking a position over from another record requires that record.
  constraint loan_take_ons_supersession_whole
    check (
      (funding_treatment <> 'superseded_record' or supersedes_loan_id is not null)
      and (restatement_id is null or supersedes_loan_id is not null)
    ),
  constraint loan_take_ons_supersedes_not_itself
    check (supersedes_loan_id is distinct from loan_id),
  -- A rate above the product's ceiling was authorised in writing, or it did
  -- not happen.
  constraint loan_take_ons_ceiling_sane
    check (ceiling_interest >= 0 and tolerance_applied >= 0),
  -- A price above the ceiling, by more than the rounding tolerance, was
  -- authorised in writing — or it did not happen.
  constraint loan_take_ons_rate_authorised
    check (
      source_interest <= ceiling_interest + tolerance_applied
      or (rate_authorised_by is not null
          and pg_catalog.btrim(coalesce(rate_authorisation, '')) <> '')
    )
);

comment on table public.loan_take_ons is
  'One row per existing agreement taken on: the paper figures, the date it was agreed, how many historical collections were recorded against it, how its principal was funded, the rate it implies against the product ceiling, and the record it replaces where there is one. Append-only.';

create index loan_take_ons_loan_idx on public.loan_take_ons (loan_id);
create index loan_take_ons_client_idx on public.loan_take_ons (client_id, agreement_date desc);

alter table public.loan_take_ons enable row level security;

revoke all on table public.loan_take_ons from anon, authenticated;
grant select on table public.loan_take_ons to authenticated;

create policy loan_take_ons_select_with_permission
  on public.loan_take_ons for select
  to authenticated
  using ((select public.user_has_permission('loans:view')));

create trigger loan_take_ons_no_update
  before update on public.loan_take_ons
  for each row execute function public.reject_mutation();

create trigger loan_take_ons_no_delete
  before delete on public.loan_take_ons
  for each row execute function public.reject_mutation();

-- ---------------------------------------------------------------------------
-- 2. What a carried-over payment record is
--
-- `is_legacy_opening` was created for the 2026 cutover, where the register
-- held one paid-to-date per loan and no dates at all, and it carried a unique
-- index enforcing one such row per loan: "a second would double-count what
-- the borrower had already paid."
--
-- The flag's meaning is wider than that index. What it says about a row is
-- that the row is **not a receipt**: no cash arrived in a company account, no
-- repayment journal stands behind it, and 20261213000100 refuses to reverse
-- it. Every figure in the schema that consults it — the cash reconstruction
-- in 20261209000500, the repayment backfill beside it — asks exactly that
-- question, and asks it correctly of a dated collection carried over as part
-- of an opening position.
--
-- So the flag stays as it is and the index goes, replaced by the invariant it
-- was actually protecting: the carried-over records of a loan cannot total
-- more than the loan. That is the statement that stops double-counting, it
-- holds for one aggregate row and for thirty dated ones alike, and it binds
-- every writer including `service_role` and the table owner.
-- ---------------------------------------------------------------------------

drop index public.loan_payments_one_legacy_opening_per_loan;

comment on column public.loan_payments.is_legacy_opening is
  'True for a record of money collected before this loan was recorded in this system: the single paid-to-date carried over at the 2026 cutover, or a dated collection carried over with an agreement taken on afterwards. Not a receipt: no cash was received into a company account, no journal entry is posted for it, and it cannot be reversed. Every cash, collection-by-day and income figure must exclude it.';

create or replace function public.loan_payments_assert_carried_over_total()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_carried bigint;
  v_total   bigint;
  v_number  text;
begin
  select coalesce(pg_catalog.sum(p.amount), 0) into v_carried
  from public.loan_payments p
  where p.loan_id = new.loan_id
    and p.is_legacy_opening
    and p.status = 'posted';

  select l.total_expected_repayment, l.loan_number into v_total, v_number
  from public.loans l
  where l.id = new.loan_id;

  if v_total is not null and v_carried > v_total then
    raise exception
      'The records carried over for loan % total %, which is more than the % the borrower ever owed. A carried-over record states money already collected; two of them for the same collection would say the borrower paid twice.',
      v_number, v_carried, v_total
      using errcode = 'P0001';
  end if;

  return null;
end;
$$;

revoke all on function public.loan_payments_assert_carried_over_total()
  from public, anon, authenticated;

comment on function public.loan_payments_assert_carried_over_total() is
  'Holds the invariant the one-opening-per-loan index used to approximate: the carried-over records of a loan cannot total more than the loan. Stated for every writer, with no trusted-path exemption.';

-- AFTER, and per statement over the inserted rows' loans: a take-on writes a
-- loan's collections one at a time inside one transaction, and the question is
-- about the total rather than about any single row.
create trigger loan_payments_carried_over_total
  after insert on public.loan_payments
  for each row
  when (new.is_legacy_opening)
  execute function public.loan_payments_assert_carried_over_total();

-- ---------------------------------------------------------------------------
-- 3. The cutover register's policy, corrected
--
-- `legacy_loan_imports_select_with_permission` asks for `loans:read`. There
-- is no such key in `public.permissions`, so `user_has_permission` returns
-- false for every caller and the register is unreadable to every authenticated
-- session — including the Owner. It fails closed, which is the right way for
-- a mistake like this to fail, and it has been hiding the provenance of 27
-- loans since the cutover. The capability it meant is `loans:view`, which is
-- what every other loan-adjacent register uses.
-- ---------------------------------------------------------------------------

drop policy legacy_loan_imports_select_with_permission on public.legacy_loan_imports;

create policy legacy_loan_imports_select_with_permission
  on public.legacy_loan_imports for select
  to authenticated
  using ((select public.user_has_permission('loans:view')));

-- ---------------------------------------------------------------------------
-- 4. The capability
-- ---------------------------------------------------------------------------

insert into public.permissions (key, description)
values
  ('loans:take_on',
   'Register an existing running loan that was agreed outside this system, with its actual agreement date, its historical collections and an explicit statement of whose cash paid out the principal. Confers no power to set a rate above what the product permits: that needs loans:approve_total_variance and a recorded authorisation, and it is recorded in the agreed-total register.')
on conflict (key) do update set description = excluded.description;

insert into public.role_permissions (role_key, permission_key)
values ('owner_admin', 'loans:take_on')
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 5. The take-on
-- ---------------------------------------------------------------------------

create or replace function public.take_on_existing_agreement(
  p_source_reference text,
  p_client_id uuid,
  p_agreement_date date,
  p_principal bigint,
  p_agreed_interest bigint,
  p_total_repayment bigint,
  p_daily_repayment bigint,
  p_funding_treatment text,
  p_funding_account_id uuid default null,
  p_repayments jsonb default '[]'::jsonb,
  p_supersedes_loan_id uuid default null,
  p_restatement_reason text default null,
  p_rate_authorisation text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor       uuid;
  v_label       text;
  v_reference   text := pg_catalog.btrim(coalesce(p_source_reference, ''));
  v_fingerprint text;
  v_existing    public.loan_take_ons;
  v_client      public.clients;
  v_product     public.loan_products;
  v_branch      uuid;
  v_tz          text;
  v_at          timestamptz;
  v_loan_id     uuid;
  v_loan_number text;
  v_period_id   uuid;
  v_count       integer;
  v_term        smallint;
  v_rate_bps    integer;
  v_monthly_bps integer;
  v_tolerance   bigint;
  v_ceiling_days integer;
  v_authorised  text := nullif(pg_catalog.btrim(coalesce(p_rate_authorisation, '')), '');
  v_ceiling_interest bigint;
  v_collected   bigint := 0;
  v_running     bigint;
  v_repayment   jsonb;
  v_ordered     record;
  v_acc_branch  uuid;
  v_index       integer := 0;
  v_payment_id  uuid;
  v_pay_amount  bigint;
  v_pay_date    date;
  v_pay_method  text;
  v_before      bigint;
  v_cum_before  bigint;
  v_alloc       bigint;
  v_entry       uuid := null;
  v_restatement uuid := null;
  -- See the header: a collection is a real receipt exactly when the principal
  -- was a real cash movement on these books.
  v_receipts    boolean := p_funding_treatment = 'cash_already_paid_out';
  v_superseded  record;
  v_source_type text;
  v_funding_acc uuid;
  v_receivable  bigint;
  v_recovered   bigint;
  v_limit       integer;
  v_active      integer;
  v_sum_principal bigint;
  v_sum_interest  bigint;
  v_sum_expected  bigint;
  v_bad_rows      integer;
  v_id          uuid;
begin
  -- --- Who is asking, before anything is read ------------------------------
  if not public.user_has_permission('loans:take_on') then
    raise exception
      'Registering an existing loan requires the loans:take_on capability, which belongs to the Owner.'
      using errcode = '42501';
  end if;

  v_actor := public.current_profile_id();

  if v_actor is null then
    raise exception
      'Taking on an existing agreement must be attributable to a named person, and this session resolves to none.'
      using errcode = '42501';
  end if;

  v_label := public.audit_actor_label();

  -- --- The figures ---------------------------------------------------------
  if v_reference = '' then
    raise exception
      'A take-on needs a source reference saying which agreement it is, so the same paper loan cannot be registered twice.'
      using errcode = 'P0001';
  end if;

  -- Serialised on the reference for the whole transaction, so two concurrent
  -- take-ons of the same agreement cannot both get past the register check
  -- below. The unique constraint is the backstop; this is what turns a
  -- constraint violation into one caller waiting and then finding the work
  -- already done.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('loan_take_on:' || v_reference, 0));

  if p_agreement_date is null then
    raise exception 'Source % has no agreement date.', v_reference using errcode = 'P0001';
  end if;

  if p_agreement_date > public.business_date() then
    raise exception
      'Source % is dated %, which is in the future. A loan that has not been made cannot be registered as running.',
      v_reference, p_agreement_date
      using errcode = 'P0001';
  end if;

  if p_principal is null or p_principal <= 0 then
    raise exception 'Source %: the principal must be a positive number of shillings.', v_reference
      using errcode = 'P0001';
  end if;

  if p_agreed_interest is null or p_agreed_interest < 0 then
    raise exception 'Source %: the agreed interest must be zero or more.', v_reference
      using errcode = 'P0001';
  end if;

  if p_total_repayment is null or p_total_repayment <> p_principal + p_agreed_interest then
    raise exception
      'Source % does not add up: principal % plus interest % is %, but the total repayable given is %.',
      v_reference, p_principal, p_agreed_interest,
      p_principal + p_agreed_interest, p_total_repayment
      using errcode = 'P0001';
  end if;

  if p_daily_repayment is null or p_daily_repayment <= 0
     or p_daily_repayment > p_total_repayment then
    raise exception
      'Source %: the daily collection must be a positive amount no larger than the whole loan of %.',
      v_reference, p_total_repayment
      using errcode = 'P0001';
  end if;

  if p_funding_treatment not in
     ('opening_position', 'cash_already_paid_out', 'superseded_record') then
    raise exception
      'Source %: "%" is not a funding treatment. Say whether the principal left before these books opened (opening_position), came out of a company account on these books (cash_already_paid_out), or is being taken over from the record this loan replaces (superseded_record).',
      v_reference, p_funding_treatment
      using errcode = 'P0001';
  end if;

  -- --- The historical collections, read and totalled ----------------------
  if p_repayments is null or pg_catalog.jsonb_typeof(p_repayments) <> 'array' then
    raise exception
      'Source %: the historical collections must be given as a list, even an empty one.',
      v_reference
      using errcode = 'P0001';
  end if;

  for v_repayment in
    select * from pg_catalog.jsonb_array_elements(p_repayments)
  loop
    v_index := v_index + 1;

    if (v_repayment ->> 'amount') is null or (v_repayment ->> 'date') is null then
      raise exception
        'Source %: collection % needs both a date and an amount.', v_reference, v_index
        using errcode = 'P0001';
    end if;

    v_pay_amount := (v_repayment ->> 'amount')::bigint;
    v_pay_date := (v_repayment ->> 'date')::date;

    if v_pay_amount <= 0 then
      raise exception
        'Source %: collection % is for %, and a collection is for a positive amount.',
        v_reference, v_index, v_pay_amount
        using errcode = 'P0001';
    end if;

    if v_pay_date < p_agreement_date then
      raise exception
        'Source %: collection % is dated %, before the agreement itself on %. A repayment cannot precede the loan.',
        v_reference, v_index, v_pay_date, p_agreement_date
        using errcode = 'P0001';
    end if;

    if v_pay_date > public.business_date() then
      raise exception
        'Source %: collection % is dated %, which is in the future.',
        v_reference, v_index, v_pay_date
        using errcode = 'P0001';
    end if;

    v_collected := v_collected + v_pay_amount;
  end loop;

  if v_collected > p_total_repayment then
    raise exception
      'Source %: the collections total % against a loan of %, which is more than was ever owed.',
      v_reference, v_collected, p_total_repayment
      using errcode = 'P0001';
  end if;

  -- --- Idempotency ---------------------------------------------------------
  v_fingerprint := pg_catalog.md5(
    pg_catalog.concat_ws('|', p_client_id::text, p_agreement_date::text,
      p_principal::text, p_agreed_interest::text, p_total_repayment::text,
      p_daily_repayment::text, p_funding_treatment,
      coalesce(p_funding_account_id::text, ''), v_collected::text,
      v_index::text, coalesce(p_supersedes_loan_id::text, ''))
  );

  select * into v_existing
  from public.loan_take_ons t
  where t.source_reference = v_reference;

  if found then
    if v_existing.figures_fingerprint <> v_fingerprint then
      raise exception
        'Source % was already registered as loan %, with different figures. Restate that loan deliberately rather than registering the agreement again; a second registration would put the same debt on the books twice.',
        v_reference,
        (select l.loan_number from public.loans l where l.id = v_existing.loan_id)
        using errcode = 'P0001';
    end if;

    -- Same agreement, same figures: the work is already done. This is what
    -- makes a retried request after a dropped connection safe.
    return v_existing.loan_id;
  end if;

  -- --- The borrower --------------------------------------------------------
  -- Named, never matched on a name: that is how one borrower becomes two
  -- records, and F6 is about undoing the ones that already happened.
  select * into v_client from public.clients c where c.id = p_client_id;

  if v_client.id is null then
    raise exception 'Source %: no such client.', v_reference using errcode = 'P0001';
  end if;

  if v_client.status not in ('active', 'inactive') then
    raise exception
      'Source %: % is %, so an agreement cannot be registered against them. Resolve the client''s standing first.',
      v_reference, v_client.full_name, v_client.status
      using errcode = 'P0001';
  end if;

  -- --- The record this one replaces ---------------------------------------
  if p_supersedes_loan_id is not null then
    select l.* into v_superseded
    from public.loans l
    where l.id = p_supersedes_loan_id
    for update;

    if v_superseded.id is null then
      raise exception 'Source %: the record this agreement replaces does not exist.', v_reference
        using errcode = 'P0001';
    end if;

    if v_superseded.client_id <> p_client_id then
      raise exception
        'Source %: loan % belongs to a different borrower, so this agreement cannot replace it.',
        v_reference, v_superseded.loan_number
        using errcode = 'P0001';
    end if;

    if pg_catalog.btrim(coalesce(p_restatement_reason, '')) = '' then
      raise exception
        'Source %: say why loan % is being replaced. The reason is recorded against both loans and is the whole value of the correction.',
        v_reference, v_superseded.loan_number
        using errcode = 'P0001';
    end if;

    -- How the record being replaced came onto the books decides what this
    -- take-on may do about funding. The rule is one thing only, and it is the
    -- thing that matters: **the same payout is never posted as cash twice.**
    --
    -- It is read from the predecessor's own journal entry rather than taken
    -- from the caller, because the caller's belief about how a loan was funded
    -- is exactly what may be wrong.
    select e.source_type into v_source_type
    from public.journal_entries e
    where e.loan_id = p_supersedes_loan_id
      and e.source_type in ('legacy_loan_opening', 'loan_disbursement')
    order by e.posted_at
    limit 1;

    if v_source_type = 'loan_disbursement' then
      -- The cash leg is already on these books. Paying it out again would
      -- take the money out of a till twice for one payout, so the position
      -- comes over through the clearing account instead.
      if p_funding_treatment <> 'superseded_record' then
        raise exception
          'Source %: loan % was paid out in cash by this system, and that cash cannot be paid out again. Use superseded_record, which takes the position over through the restatement clearing account.',
          v_reference, v_superseded.loan_number
          using errcode = 'P0001';
      end if;

    elsif v_source_type = 'legacy_loan_opening' then
      -- No cash leg exists for this payout. Two treatments are therefore both
      -- honest, and which one is right is a question about the money, not
      -- about the records:
      --
      --   `opening_position` — the cash really did leave before these books
      --   opened, so the corrected agreement is taken on the same way and
      --   owner capital nets to zero across the pair.
      --
      --   `cash_already_paid_out` — the cash came out of a company account
      --   that *is* on these books and the cutover import recorded the
      --   funding wrongly. Then this entry is the first and only cash leg for
      --   the payout, so it is not a duplicate; the till's book balance has
      --   been overstated by the unrecorded payout ever since, and posting it
      --   is what brings the books back to the money. The restatement
      --   withdraws the old position from owner capital, which is where the
      --   import put it.
      --
      -- `superseded_record` is refused: nothing was ever posted to `1900` for
      -- this record, so taking a position out of it would leave the clearing
      -- account holding a credit that no restatement will ever clear.
      if p_funding_treatment = 'superseded_record' then
        raise exception
          'Source %: loan % came onto the books as an opening position, so nothing is held in the restatement clearing account for it. Use opening_position if the cash left before these books opened, or cash_already_paid_out if it came out of a company account and was never recorded.',
          v_reference, v_superseded.loan_number
          using errcode = 'P0001';
      end if;

    elsif p_funding_treatment = 'superseded_record' then
      raise exception
        'Source %: loan % carries neither an opening entry nor a disbursement, so there is no position to take over from it.',
        v_reference, v_superseded.loan_number
        using errcode = 'P0001';
    end if;
  elsif p_funding_treatment = 'superseded_record' then
    raise exception
      'Source %: superseded_record takes a position over from another record, and no record was named.',
      v_reference
      using errcode = 'P0001';
  end if;

  -- --- The product, the branch and the clock ------------------------------
  select * into v_product from public.loan_products where product_code = 'IL-LEGACY';
  if v_product.id is null then
    raise exception
      'The IL-LEGACY loan product does not exist, so a loan agreed outside this system cannot name what it was.'
      using errcode = 'P0001';
  end if;

  select b.id into v_branch from public.branches b order by b.branch_code limit 1;
  if v_branch is null then
    raise exception 'No branch exists to attribute the agreement to.' using errcode = 'P0001';
  end if;

  select cs.timezone into v_tz from public.company_settings cs where cs.id = 1;
  if v_tz is null or pg_catalog.btrim(v_tz) = '' then
    raise exception
      'The business timezone is not configured, so collection dates cannot be determined.'
      using errcode = 'P0001';
  end if;

  -- Midday in the business zone on the day the agreement was made, for the
  -- reason every schedule anchor in this schema uses midday: the calendar day
  -- is then the same however the server is set.
  v_at := (p_agreement_date + pg_catalog.time '12:00:00') at time zone v_tz;

  -- --- The collection plan, sized from the agreed daily figure ------------
  v_count := ((p_total_repayment + p_daily_repayment - 1) / p_daily_repayment)::integer;
  v_term := greatest(1, pg_catalog.ceil(v_count / 30.0)::integer)::smallint;

  -- The flat charge over the whole loan, expressed as a rate, as the cutover
  -- import expresses it.
  v_rate_bps := pg_catalog.round(
    (p_agreed_interest::numeric / p_principal::numeric) * 10000
  )::integer;

  -- --- The price, against what the product permits -------------------------
  --
  -- The product's band is a monthly rate; a charge agreed as one flat figure
  -- over the loan is not, so the two are compared on the only footing that
  -- makes them comparable: the flat charge spread over the months the
  -- collections run. 180,000 on 600,000 over three months is 1,000 bp a
  -- month, not 3,000.
  --
  -- Only the ceiling is applied. A historical agreement that charged *less*
  -- than the product's minimum is still what the borrower agreed, and
  -- refusing to record it would refuse the truth; the minimum protects the
  -- business's own margin on a new loan, which this is not.
  v_monthly_bps := pg_catalog.round(v_rate_bps::numeric / v_term::numeric)::integer;

  -- The comparison is on the money, not on the monthly rate: a flat charge
  -- turned into a rate carries rounding, and the control must not be defeated
  -- by it in either direction.
  --
  -- The span is in collection days, floored at the thirty that make the
  -- product's minimum term of one month. Months would be a step, and a step is
  -- not a control: at thirty-one collections an integer month count doubles the
  -- interest the ceiling permits.
  --
  -- `greatest` is a syntactic construct rather than a schema-qualified
  -- function, so it takes no `pg_catalog.` prefix and is safe under
  -- `search_path = ''` for the same reason.
  v_ceiling_days := greatest(30, v_count);

  -- One division, at the end. Taking the month count as a fraction first
  -- loses the exact half: 434,700 at 1,500 bp over 31/30 of a month is
  -- 67,378.5, which rounds up to 67,379, but 31/30 carried as a decimal makes
  -- it 67,378.4999… and rounds down. A borrower is not owed a shilling less
  -- because of how the arithmetic was ordered.
  v_ceiling_interest := pg_catalog.round(
    p_principal::numeric * v_product.max_interest_rate_bps::numeric
      * v_ceiling_days::numeric / 300000::numeric
  )::bigint;

  select coalesce(bs.agreed_total_tolerance_ugx, 0) into v_tolerance
  from public.business_settings bs where bs.id = 1;

  v_tolerance := coalesce(v_tolerance, 0);

  if p_agreed_interest > v_ceiling_interest + v_tolerance then
    if v_authorised is null then
      raise exception
        'Source %: % of interest on % over % month(s) is % bp a month, and % permits at most % bp — which on this agreement is % of interest, or % with the rounding the business accepts. Either the figures are wrong, or the Owner must authorise the price in writing: this is the ceiling that stops a historical agreement being used to record a price the business does not offer.',
        v_reference, p_agreed_interest, p_principal, v_term, v_monthly_bps,
        v_product.name, v_product.max_interest_rate_bps,
        v_ceiling_interest, v_ceiling_interest + v_tolerance
        using errcode = 'P0001';
    end if;

    if not public.user_has_permission('loans:approve_total_variance') then
      raise exception
        'Source %: authorising a price above what % permits requires the loans:approve_total_variance capability, which belongs to the Owner.',
        v_reference, v_product.name
        using errcode = '42501';
    end if;
  end if;

  -- --- The active-loan ceiling --------------------------------------------
  -- Asked here because the trigger that enforces it fires on UPDATE, and this
  -- path inserts a loan already active. The record being replaced does not
  -- count against it: it is withdrawn in this same transaction.
  select bs.max_active_loans_per_client into v_limit
  from public.business_settings bs where bs.id = 1;

  if v_limit is null then
    raise exception 'Business settings are unavailable; a loan cannot be registered as active.'
      using errcode = 'P0001';
  end if;

  select pg_catalog.count(*) into v_active
  from public.loans l
  where l.client_id = p_client_id
    and l.status = 'active'
    and l.id is distinct from p_supersedes_loan_id;

  if v_active >= v_limit then
    raise exception
      'Source %: % already has % active loan(s) and the limit is %. Register this agreement once the Owner has decided which loans stand.',
      v_reference, v_client.full_name, v_active, v_limit
      using errcode = 'P0001';
  end if;

  -- Announce the take-on to the two guards that permit what nothing else may:
  -- a client whose personal details are incomplete, and a payment recorded as
  -- an opening position rather than a receipt. Transaction-local, so it is
  -- gone the moment this commits or rolls back.
  perform pg_catalog.set_config('app.legacy_loan_import', 'on', true);

  -- --- The loan ------------------------------------------------------------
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
    p_client_id, v_branch, v_product.id,
    p_principal, v_rate_bps, 'flat', 'per_loan',
    v_term, 'daily',
    p_agreed_interest, p_total_repayment,
    'UGX',
    v_product.min_amount, v_product.max_amount,
    -- No penalty, for the reason the cutover import records none: the
    -- business can evidence no penalty terms on an agreement made outside
    -- this system, and applying the product's would charge a borrower for a
    -- term nobody agreed. `ensure_penalty_applied` reads a zero rate as "the
    -- business has configured no charge" and records nothing. Arrears still
    -- show, because a borrower behind the agreed collection is behind.
    v_product.grace_period_days, 0,
    p_agreement_date, 'active',
    v_at, v_actor, v_at, v_actor,
    v_at, pg_catalog.now(),
    'Existing agreement registered from source ' || v_reference ||
    ', dated ' || p_agreement_date ||
    '. The principal, the interest, the total repayable and the daily collection are exactly as agreed; nothing was recalculated. Funding treatment: ' ||
    p_funding_treatment || '.'
  )
  returning id, loan_number into v_loan_id, v_loan_number;

  -- --- The contract --------------------------------------------------------
  -- One period, because the agreement is one flat charge over the loan. A
  -- month-by-month breakdown would be an invention.
  insert into public.loan_periods (
    loan_id, period_number, opening_principal, principal_portion,
    interest, total_obligation, closing_principal
  )
  values (
    v_loan_id, 1, p_principal, p_principal,
    p_agreed_interest, p_total_repayment, 0
  )
  returning id into v_period_id;

  insert into public.loan_schedules (
    loan_id, repayment_frequency, frequency_label, interval_days,
    disbursement_date, business_timezone, generator_version, generated_by
  )
  select v_loan_id, f.key, f.label, f.interval_days,
         p_agreement_date, v_tz, 1, v_actor
  from public.repayment_frequencies f
  where f.key = 'daily';

  -- --- The collections ----------------------------------------------------
  -- `v_count - 1` collections of the agreed daily amount and a final one
  -- carrying what is left, dated one day apart from the day after the
  -- agreement. The principal/interest split is pro rata on the cumulative
  -- amount collected, taken as a difference of running totals, which is what
  -- makes the columns sum to the agreed figures to the shilling.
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
    (p_agreement_date + s.i)::date,
    s.amount - s.scheduled_interest,
    s.scheduled_interest,
    s.amount
  from split s;

  -- Asserted rather than assumed, inside the transaction.
  select pg_catalog.count(*) into v_bad_rows
  from public.loan_installments li
  where li.loan_id = v_loan_id
    and (li.scheduled_principal < 0 or li.scheduled_interest < 0);

  if v_bad_rows > 0 then
    raise exception
      'Source %: % collection(s) came out with a negative component. The take-on is refused rather than written.',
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
      'Source %: the collection schedule does not reconcile with the agreement. Scheduled principal %, interest %, total % against an agreed %, % and %.',
      v_reference, v_sum_principal, v_sum_interest, v_sum_expected,
      p_principal, p_agreed_interest, p_total_repayment
      using errcode = 'P0001';
  end if;

  -- --- What has already been collected, collection by collection ----------
  --
  -- Each one is a payment of its own, on the date it was taken, allocated to
  -- the installments it covered by the system's own rule: earliest collection
  -- first, interest before principal within a collection. The slice each
  -- payment takes out of an installment is the difference of two clamped
  -- cumulative figures, which is what keeps the allocations summing to the
  -- payment exactly rather than approximately.
  --
  -- `is_legacy_opening` on every one: this cash was taken before the loan was
  -- recorded here, so no journal entry is posted for it and 20261213000100
  -- refuses to reverse it. You cannot refund money the business took before
  -- these books opened.
  v_running := p_total_repayment;
  v_index := 0;

  for v_ordered in
    select t.e, t.n
    from pg_catalog.jsonb_array_elements(p_repayments) with ordinality as t(e, n)
    order by (t.e ->> 'date')::date, t.n
  loop
    v_index := v_index + 1;
    v_repayment := v_ordered.e;
    v_pay_amount := (v_repayment ->> 'amount')::bigint;
    v_pay_date := (v_repayment ->> 'date')::date;
    v_pay_method := coalesce(nullif(pg_catalog.btrim(coalesce(v_repayment ->> 'method', '')), ''), 'cash');

    v_before := v_running;
    v_cum_before := p_total_repayment - v_running;
    v_running := v_running - v_pay_amount;

    insert into public.loan_payments (
      loan_id, client_id, amount, payment_method, external_reference,
      idempotency_key, received_at, recorded_by,
      outstanding_before, outstanding_after,
      client_name_at_payment, recorded_by_label, notes,
      is_legacy_opening
    )
    values (
      v_loan_id, p_client_id, v_pay_amount, v_pay_method,
      nullif(pg_catalog.upper(pg_catalog.btrim(coalesce(v_repayment ->> 'reference', ''))), ''),
      -- Derived from the source reference and the position in the list, so
      -- even a caller that bypassed the register could not write these twice.
      pg_catalog.md5('take-on:' || v_reference || ':' || v_index::text)::uuid,
      (v_pay_date + pg_catalog.time '12:00:00') at time zone v_tz,
      v_actor,
      v_before, v_before - v_pay_amount,
      v_client.full_name,
      'Agreement taken on (' || v_label || ')',
      case when v_receipts then
        'Collection of ' || v_pay_amount || ' taken on ' || v_pay_date ||
        ', recorded late with the agreement from source ' || v_reference ||
        '. The money did arrive in a company account on that day, so it is posted as the receipt it was.'
      else
        'Collection of ' || v_pay_amount || ' taken on ' || v_pay_date ||
        ', before this agreement was recorded in this system. Carried over from source ' ||
        v_reference || ' as part of the opening position: no cash was received today and no journal entry is posted for it.'
      end,
      not v_receipts
    )
    returning id into v_payment_id;

    with ordered as (
      select
        li.id,
        li.expected_amount,
        li.scheduled_interest,
        coalesce(pg_catalog.sum(li.expected_amount) over (
          order by li.due_date, li.installment_number
          rows between unbounded preceding and 1 preceding
        ), 0) as owed_before
      from public.loan_installments li
      where li.loan_id = v_loan_id
    ),
    slices as (
      select
        o.id,
        -- What this payment covers of this installment: how much of it was
        -- covered after this payment, less how much before.
        least(o.expected_amount, greatest(v_cum_before + v_pay_amount - o.owed_before, 0))
          - least(o.expected_amount, greatest(v_cum_before - o.owed_before, 0))
          as take,
        least(o.scheduled_interest, greatest(v_cum_before + v_pay_amount - o.owed_before, 0))
          - least(o.scheduled_interest, greatest(v_cum_before - o.owed_before, 0))
          as take_interest
      from ordered o
    )
    insert into public.payment_allocations (
      payment_id, installment_id, penalty_id, loan_id,
      allocated_amount, allocated_principal, allocated_interest, allocated_penalty
    )
    select
      v_payment_id, s.id, null, v_loan_id,
      s.take, s.take - s.take_interest, s.take_interest, 0
    from slices s
    where s.take > 0;

    select coalesce(pg_catalog.sum(a.allocated_amount), 0) into v_alloc
    from public.payment_allocations a
    where a.payment_id = v_payment_id;

    if v_alloc <> v_pay_amount then
      raise exception
        'Source %: collection % of % allocated to %. The take-on is refused.',
        v_reference, v_index, v_pay_amount, v_alloc
        using errcode = 'P0001';
    end if;

    -- A real receipt is posted through the same function every other
    -- repayment in this system goes through, dated the day it arrived. It
    -- asserts the allocations against the payment itself, so a split that did
    -- not add up would take the whole take-on down here.
    if v_receipts then
      perform public.post_repayment_journal(v_payment_id);
    end if;
  end loop;

  -- --- The opening position on the ledger ---------------------------------
  --
  -- Read back from the loan book rather than predicted, so the ledger cannot
  -- disagree with the balance every screen shows.
  select b.principal_remaining into v_receivable
  from public.loan_balances b
  where b.loan_id = v_loan_id;

  v_recovered := p_principal - v_receivable;

  if v_receivable < 0 or v_recovered < 0 then
    raise exception
      'Source %: the opening principal position came out at % with % recovered, which cannot be right. The take-on is refused.',
      v_reference, v_receivable, v_recovered
      using errcode = 'P0001';
  end if;

  if (select b.total_collected from public.loan_balances b where b.loan_id = v_loan_id)
     <> v_collected then
    raise exception
      'Source %: the registered loan reports % collected but the collections given total %. The take-on is refused.',
      v_reference,
      (select b.total_collected from public.loan_balances b where b.loan_id = v_loan_id),
      v_collected
      using errcode = 'P0001';
  end if;

  if p_funding_treatment = 'opening_position' then
    -- No cash leg and no income leg: the money moved before these books
    -- opened, so current capital is untouched, and interest already collected
    -- was earned in a prior period and sits in equity rather than in this
    -- period's income.
    v_entry := public.post_journal(
      v_branch, p_agreement_date,
      'Opening position, loan ' || v_loan_number || ' — agreement registered from ' || v_reference,
      'legacy_loan_opening', v_loan_id, v_loan_id, p_client_id,
      pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object(
          'account_id', public.ledger_account_by_code('1200'),
          'debit', p_principal, 'credit', 0,
          'memo', 'Principal advanced before this agreement was recorded here'),
        pg_catalog.jsonb_build_object(
          'account_id', public.ledger_account_by_code('3000'),
          'debit', 0, 'credit', p_principal,
          'memo', 'Funded by owner capital introduced before these books opened'),
        pg_catalog.jsonb_build_object(
          'account_id', public.ledger_account_by_code('3000'),
          'debit', v_recovered, 'credit', 0,
          'memo', 'Principal already recovered before this agreement was recorded here'),
        pg_catalog.jsonb_build_object(
          'account_id', public.ledger_account_by_code('1200'),
          'debit', 0, 'credit', v_recovered,
          'memo', 'Principal already recovered before this agreement was recorded here')
      ),
      v_at, v_actor, v_label
    );

  elsif p_funding_treatment = 'cash_already_paid_out' then
    -- A real cash movement out of a real account, on the day it happened.
    -- Held to the same two rules `post_disbursement_journal` applies, so this
    -- cannot pay out of a till that was never funded or out of another
    -- branch's money.
    select a.branch_id into v_acc_branch
    from public.ledger_accounts a where a.id = p_funding_account_id;

    if v_acc_branch is null then
      raise exception 'Source %: the funding account does not exist.', v_reference
        using errcode = 'P0001';
    end if;

    if v_acc_branch <> v_branch then
      raise exception
        'Source %: that funding account belongs to another branch. A loan is paid out of its own branch''s money.',
        v_reference
        using errcode = 'P0001';
    end if;

    v_funding_acc := p_funding_account_id;

    perform public.assert_spendable_account(v_funding_acc, 'funding');
    perform public.assert_cash_funds_available(v_funding_acc, p_principal);

    v_entry := public.post_journal(
      v_branch, p_agreement_date,
      'Loan ' || v_loan_number || ' — principal paid out before the agreement was recorded, from ' || v_reference,
      'loan_disbursement', v_loan_id, v_loan_id, p_client_id,
      pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object(
          'account_id', public.ledger_account_by_code('1200'),
          'debit', p_principal, 'credit', 0,
          'memo', 'Principal advanced'),
        pg_catalog.jsonb_build_object(
          'account_id', v_funding_acc,
          'debit', 0, 'credit', p_principal,
          'memo', 'Paid out to the borrower before this agreement was recorded')
        -- The whole principal, and no "already recovered" legs: each
        -- collection above posted its own receipt, crediting the principal it
        -- recovered back to 1200 and the interest it earned to 4100. Netting
        -- it here as well would take the receivable off the books twice.
      ),
      v_at, v_actor, v_label
    );

  else
    -- The position comes over from the record this agreement replaces,
    -- through the clearing account the restatement debits.
    v_entry := public.post_journal(
      v_branch, public.business_date(),
      'Loan ' || v_loan_number || ' — position taken over from ' || v_superseded.loan_number,
      'loan_restatement', v_loan_id, v_loan_id, p_client_id,
      pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object(
          'account_id', public.ledger_account_by_code('1200'),
          'debit', v_receivable, 'credit', 0,
          'memo', 'Receivable taken on with the corrected agreement'),
        pg_catalog.jsonb_build_object(
          'account_id', public.ledger_account_by_code('1900'),
          'debit', 0, 'credit', v_receivable,
          'memo', 'Position taken over from ' || v_superseded.loan_number)
      ),
      pg_catalog.now(), v_actor, v_label
    );
  end if;

  -- --- The origination snapshots ------------------------------------------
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
    interest_rate_overridden, overridden_by, overridden_by_label,
    captured_at, requires_membership, interest_source
  )
  values (
    v_loan_id, v_product.id, v_product.product_code, v_product.name,
    v_product.min_amount, v_product.max_amount, v_rate_bps, 'flat',
    v_product.min_term_months, v_product.max_term_months, 'daily',
    v_product.grace_period_days, 0, v_product.penalty_method,
    false, 0, false,
    v_product.early_repayment, v_product.extra_payment, v_product.application_profile,
    p_agreed_interest > v_ceiling_interest + v_tolerance,
    -- `loan_product_snapshots_override_named` asks who permitted a price above
    -- the product's ceiling, and will not take the snapshot without a name.
    -- The Owner who authorised it is the only honest answer, and they are the
    -- caller, because the capability check above required it of them.
    case when p_agreed_interest > v_ceiling_interest + v_tolerance then v_actor end,
    case when p_agreed_interest > v_ceiling_interest + v_tolerance then v_label end,
    v_at, false, 'product'
  );

  if exists (select 1 from public.loan_penalties lp where lp.loan_id = v_loan_id) then
    raise exception
      'Source %: registering this agreement produced a penalty charge, which it must never do. The take-on is refused.',
      v_reference
      using errcode = 'P0001';
  end if;

  -- --- The authorised rate, in the register F3 keeps ----------------------
  -- Recorded where every other price the business accepted outside its own
  -- arithmetic is recorded, rather than in a second place that could disagree
  -- with it. The calculated total is what the product's ceiling would have
  -- produced over this term; the difference is what the Owner authorised.
  if p_agreed_interest > v_ceiling_interest + v_tolerance then
    insert into public.loan_agreed_total_variances (
      loan_id, loan_number,
      principal_amount, loan_term_months, interest_rate_bps,
      interest_method, interest_basis,
      calculated_total, agreed_total, difference,
      tolerance_applied, within_tolerance,
      approved_by, approved_at, justification,
      recorded_by, recorded_by_label
    )
    values (
      v_loan_id, v_loan_number,
      p_principal, v_term, v_rate_bps, 'flat', 'per_loan',
      p_principal + v_ceiling_interest, p_total_repayment,
      p_total_repayment - (p_principal + v_ceiling_interest),
      v_tolerance, false,
      v_actor, pg_catalog.now(), v_authorised,
      v_actor, v_label
    );
  end if;

  -- --- The record this one replaces, withdrawn ----------------------------
  -- Before the register row below, so that row can name the restatement, and
  -- in this same transaction, so the whole correction is one atomic act:
  -- either both loans are right or neither changed. `restate_loan_agreement`
  -- re-checks everything itself, including that this loan carries every
  -- shilling the withdrawn record had collected.
  if p_supersedes_loan_id is not null then
    v_restatement := public.restate_loan_agreement(
      p_supersedes_loan_id, p_restatement_reason, v_loan_id);
  end if;

  -- --- The register -------------------------------------------------------
  insert into public.loan_take_ons (
    source_reference, loan_id, client_id,
    agreement_date, source_principal, source_interest, source_total,
    source_daily, source_collected,
    funding_treatment, funding_account_id,
    implied_monthly_rate_bps, product_max_rate_bps,
    ceiling_interest, tolerance_applied,
    rate_authorised_by, rate_authorisation,
    installments_written, repayments_written, opening_receivable, journal_entry_id,
    supersedes_loan_id, restatement_id,
    figures_fingerprint, taken_on_by, taken_on_by_label
  )
  values (
    v_reference, v_loan_id, p_client_id,
    p_agreement_date, p_principal, p_agreed_interest, p_total_repayment,
    p_daily_repayment, v_collected,
    p_funding_treatment, v_funding_acc,
    v_monthly_bps, v_product.max_interest_rate_bps,
    v_ceiling_interest, v_tolerance,
    case when p_agreed_interest > v_ceiling_interest + v_tolerance then v_actor end,
    case when p_agreed_interest > v_ceiling_interest + v_tolerance then v_authorised end,
    v_count, v_index, v_receivable, v_entry,
    p_supersedes_loan_id, v_restatement,
    v_fingerprint, v_actor, v_label
  )
  returning id into v_id;

  insert into public.audit_log (
    actor_profile_id, actor_auth_user_id, actor_label,
    action, entity_type, entity_id, old_values, new_values, metadata
  )
  values (
    v_actor, auth.uid(), v_label,
    'loan.taken_on', 'loan', v_loan_id,
    null,
    pg_catalog.jsonb_build_object(
      'loan_number', v_loan_number,
      'source_reference', v_reference,
      'agreement_date', p_agreement_date,
      'principal_amount', p_principal,
      'total_interest', p_agreed_interest,
      'total_expected_repayment', p_total_repayment,
      'daily_collection', p_daily_repayment,
      'interest_rate_bps', v_rate_bps,
      'implied_monthly_rate_bps', v_monthly_bps,
      'product_max_rate_bps', v_product.max_interest_rate_bps,
      'ceiling_interest', v_ceiling_interest,
      'rounding_tolerance', v_tolerance
    ),
    pg_catalog.jsonb_build_object(
      'take_on_id', v_id,
      'funding_treatment', p_funding_treatment,
      'funding_account_id', v_funding_acc,
      'collections_recorded', v_index,
      'collections_total', v_collected,
      'opening_receivable', v_receivable,
      'journal_entry_id', v_entry,
      'supersedes_loan_id', p_supersedes_loan_id,
      'rate_authorisation', v_authorised
    )
  );

  return v_loan_id;
end;
$$;

comment on function public.take_on_existing_agreement(
  text, uuid, date, bigint, bigint, bigint, bigint, text, uuid, jsonb, uuid, text, text) is
  'Register an existing running loan agreed outside this system: its actual agreement date, its daily collection, its historical repayments collection by collection, and an explicit funding treatment saying whose cash paid out the principal. Requires loans:take_on. Idempotent on the source reference. Applies the product''s rate ceiling, which the 2026 cutover import did not.';

revoke all on function public.take_on_existing_agreement(
  text, uuid, date, bigint, bigint, bigint, bigint, text, uuid, jsonb, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.take_on_existing_agreement(
  text, uuid, date, bigint, bigint, bigint, bigint, text, uuid, jsonb, uuid, text, text)
  to authenticated;

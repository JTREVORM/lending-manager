-- ===========================================================================
-- Legacy cutover, part 3 of 3 — a carried-over loan is never disbursed.
--
-- ## The trap this closes
--
-- A loan imported by `import_legacy_loan` has `disbursed_at` set, because it
-- IS disbursed — it was disbursed weeks ago, in cash, by a business that did
-- not yet own this system. What it does not have, and must never have, is a
-- `loan_disbursement` journal entry: that entry debits Loans Receivable and
-- **credits a branch cash account**, which would take money out of a till
-- today for a payout that happened in October.
--
-- Three things in this schema would have done exactly that, and each is
-- addressed here rather than left to a convention:
--
--   1. **`backfill_ledger_history()`** walks every loan with a
--      `disbursed_at` and posts a disbursement journal for any that lacks
--      one, and every `loan_payments` row and posts a repayment journal for
--      any that lacks one. Run after the import — by anyone, at any time, for
--      any reason — it would deduct the 7,100,000 historical principal from
--      current capital and credit the 522,260 of historical interest to this
--      period's income. Both are precisely what the Owner's instruction
--      forbids.
--
--      Today it would fail loudly rather than corrupt quietly, because the
--      deferred funding trigger would refuse a till driven negative. A
--      function that is one seeding decision away from restating the whole
--      opening position is not something to leave armed in production.
--
--   2. **`post_disbursement_journal(loan, account)`** called directly on an
--      imported loan would post that entry with nothing to stop it.
--
--   3. **`disburse_loan(loan, account)`** cannot reach an imported loan
--      through the state machine — the loan is already `active`, and
--      `active → active` is not a transition — but it is reached by name, and
--      the refusal it gives should say why rather than talk about statuses.
--
-- ## What is NOT changed
--
-- Nothing about an ordinary loan. The backfill still derives every journal it
-- derived before for every loan and payment this system itself created; the
-- only rows it now steps over are the ones that carry their own opening entry
-- and say so. For a database with no imported loans the three functions
-- behave identically, line for line.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. A predicate, named once
--
-- Stated as a function so the three call sites below, the reconciliation
-- certificate and anything written later all ask the same question. A
-- repeated `exists (...)` in five places is five chances to write the fourth
-- one slightly differently.
-- ---------------------------------------------------------------------------

create or replace function public.loan_is_legacy_import(p_loan_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.legacy_loan_imports i where i.loan_id = p_loan_id
  );
$$;

comment on function public.loan_is_legacy_import(uuid) is
  'True when this loan was carried over from the register kept before this system. Such a loan carries a legacy_loan_opening journal entry and must never be given a loan_disbursement one: the cash left the business before these books opened.';

revoke all on function public.loan_is_legacy_import(uuid) from public, anon;
grant execute on function public.loan_is_legacy_import(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. The disbursement journal refuses a carried-over loan
--
-- Refused rather than silently skipped. A caller asking to post a
-- disbursement for a loan that was never disbursed by this system has a wrong
-- belief about what it is doing, and a quiet `return null` would leave that
-- belief intact.
-- ---------------------------------------------------------------------------

create or replace function public.post_disbursement_journal(
  p_loan_id uuid,
  p_funding_account_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r        record;
  v_tz     text := public.business_timezone();
  v_cash   uuid;
  v_branch uuid;
begin
  -- Stated before anything else is read, so no amount of argument juggling
  -- reaches the posting below.
  if public.loan_is_legacy_import(p_loan_id) then
    raise exception
      'Loan % was carried over from the register kept before this system. Its principal left the business before these books opened, so there is no disbursement to post and no cash account to take it from. Its opening position is already on the ledger as a legacy_loan_opening entry.',
      (select l.loan_number from public.loans l where l.id = p_loan_id)
      using errcode = 'P0001';
  end if;

  select l.id, l.loan_number, l.client_id, l.principal_amount, l.disbursed_at,
         l.disbursed_by, l.branch_id, coalesce(pr.full_name, 'system') as actor
    into r
  from public.loans l
  left join public.profiles pr on pr.id = l.disbursed_by
  where l.id = p_loan_id;

  if r.id is null then
    raise exception 'No such loan.' using errcode = 'P0001';
  end if;

  if r.disbursed_at is null then
    raise exception 'Loan % has not been disbursed; there is nothing to post.', r.loan_number
      using errcode = 'P0001';
  end if;

  if exists (select 1 from public.journal_entries e
              where e.source_type = 'loan_disbursement' and e.source_id = r.id) then
    return null;
  end if;

  if p_funding_account_id is null then
    v_cash := public.branch_cash_account(r.branch_id, 'cash_at_hand');
  else
    select a.branch_id into v_branch
      from public.ledger_accounts a where a.id = p_funding_account_id;

    if v_branch is null then
      raise exception 'The funding account does not exist.' using errcode = 'P0001';
    end if;

    if v_branch <> r.branch_id then
      raise exception
        'That funding account belongs to another branch. A loan is paid out of its own branch''s money.'
        using errcode = 'P0001';
    end if;

    v_cash := p_funding_account_id;
  end if;

  -- Both checks apply to whichever account the money is actually coming out
  -- of, so they sit after the branch above has chosen it rather than inside
  -- one arm of it. An earlier draft of this migration put the spendability
  -- check inside the `else`, which left the default-account path unchecked,
  -- and dropped the funds check altogether — which would have undone Decision
  -- A (20261120000400_no_unfunded_payouts) for every ordinary loan, letting a
  -- branch that had never been funded pay out and go straight into deficit.
  perform public.assert_spendable_account(v_cash, 'funding');

  -- Decision A, rule 1. The money has to be there, in this account, now.
  perform public.assert_cash_funds_available(v_cash, r.principal_amount);

  return public.post_journal(
    r.branch_id,
    (r.disbursed_at at time zone v_tz)::date,
    'Disbursement of loan ' || r.loan_number,
    'loan_disbursement', r.id, r.id, r.client_id,
    pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'account_id', public.ledger_account_by_code('1200'),
        'debit', r.principal_amount, 'credit', 0, 'memo', 'Principal advanced'),
      pg_catalog.jsonb_build_object(
        'account_id', v_cash,
        'debit', 0, 'credit', r.principal_amount, 'memo', 'Paid out to the borrower')
    ),
    r.disbursed_at, r.disbursed_by, r.actor
  );
end;
$$;

comment on function public.post_disbursement_journal(uuid, uuid) is
  'Dr 1200 Loans Receivable, Cr the funding cash account, for a loan this system disbursed. Refuses a loan carried over from the previous register, whose principal never left a company account here. Idempotent per loan.';

revoke all on function public.post_disbursement_journal(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Disbursement itself says why
-- ---------------------------------------------------------------------------

create or replace function public.disburse_loan_legacy_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- A carried-over loan is already active and the state machine has no
  -- `active → active` edge, so this is belt to that brace: it makes the
  -- refusal explicit and it binds a path written later that might try to
  -- reopen such a loan for disbursement.
  if (new.disbursed_at is distinct from old.disbursed_at
      or new.disbursed_by is distinct from old.disbursed_by)
     and public.loan_is_legacy_import(new.id) then
    raise exception
      'Loan % was carried over from the previous register. Its disbursement is history and cannot be restated here.',
      old.loan_number
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

comment on function public.disburse_loan_legacy_guard() is
  'BEFORE UPDATE on loans: the disbursement stamps of a carried-over loan are history. Binds service_role too.';

-- A trigger function is reached through the trigger, never called directly,
-- so EXECUTE for the Data API roles is privilege nobody needs.
revoke all on function public.disburse_loan_legacy_guard()
  from public, anon, authenticated;

create trigger loans_guard_legacy_disbursement
  before update on public.loans
  for each row execute function public.disburse_loan_legacy_guard();

-- ---------------------------------------------------------------------------
-- 4. The ledger backfill steps over what already carries its opening entry
--
-- Re-stated in full rather than patched, because this is the function that
-- would do the damage and a reader checking it should see the whole thing.
-- Three changes from the version in migration 20261010000200, each marked:
-- the deficit replay, the disbursement loop and the repayment loop.
-- ---------------------------------------------------------------------------

create or replace function public.backfill_ledger_history()
returns table (opening bigint, disbursements integer, repayments integer, reversals integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tz      text := public.business_timezone();
  v_branch  uuid;
  v_cash    uuid;
  v_owner   uuid;
  v_deficit bigint;
  v_opening bigint := 0;
  v_first_at timestamptz;
  r         record;
  v_disb    integer := 0;
  v_pay     integer := 0;
  v_rev     integer := 0;
begin
  select b.id into v_branch from public.branches b order by b.branch_code limit 1;
  if v_branch is null then
    raise exception 'No branch exists; the chart of accounts has not been seeded.'
      using errcode = 'P0001';
  end if;

  v_cash := public.branch_cash_account(v_branch, 'cash_at_hand');

  select p.id into v_owner
  from public.profiles p
  join public.user_roles ur on ur.profile_id = p.id
  where ur.role_key = 'owner_admin'
  order by p.created_at
  limit 1;

  if not exists (select 1 from public.journal_entries where source_type = 'opening_balance') then
    with events as (
      -- CHANGE 1 of 3. A carried-over loan's principal never left a till
      -- here, and its opening paid-to-date never arrived in one, so neither
      -- belongs in the replay that decides how much capital the till needed.
      -- Including them would compute an opening capital figure for money
      -- that was raised and spent before these books existed.
      select l.disbursed_at as at, -l.principal_amount::bigint as delta
        from public.loans l
       where l.disbursed_at is not null
         and not public.loan_is_legacy_import(l.id)
      union all
      select p.received_at, p.amount::bigint
        from public.loan_payments p
       where p.payment_method = 'cash'
         and not p.is_legacy_opening
      union all
      select p.reversed_at, -p.amount::bigint
        from public.loan_payments p
       where p.payment_method = 'cash'
         and not p.is_legacy_opening
         and p.status <> 'posted' and p.reversed_at is not null
    ),
    running as (
      select pg_catalog.sum(delta) over (order by at, delta
                              rows between unbounded preceding and current row) as balance
        from events
    )
    select least(pg_catalog.min(balance), 0) into v_deficit from running;

    v_opening := -coalesce(v_deficit, 0);

    if v_opening > 0 then
      select pg_catalog.min(l.disbursed_at) - interval '1 day'
        into v_first_at
      from public.loans l
      where l.disbursed_at is not null
        and not public.loan_is_legacy_import(l.id);

      perform public.post_journal(
        v_branch,
        (coalesce(v_first_at, pg_catalog.now()) at time zone v_tz)::date,
        'Capital introduced',
        'opening_balance', null, null, null,
        pg_catalog.jsonb_build_array(
          pg_catalog.jsonb_build_object('account_id', v_cash, 'debit', v_opening, 'credit', 0,
            'memo', 'Derived: the deepest the cash position reaches over its whole history, so it never goes negative.'),
          pg_catalog.jsonb_build_object('account_id', public.ledger_account_by_code('3000'),
            'debit', 0, 'credit', v_opening)
        ),
        coalesce(v_first_at, pg_catalog.now()),
        v_owner,
        'system'
      );
    end if;
  else
    select pg_catalog.sum(l.debit) into v_opening
    from public.journal_lines l
    join public.journal_entries e on e.id = l.entry_id
    where e.source_type = 'opening_balance' and l.account_id = v_cash;
  end if;

  -- CHANGE 2 of 3. A carried-over loan already carries its own opening entry
  -- and must never be given a disbursement one.
  for r in
    select l.id from public.loans l
     where l.disbursed_at is not null
       and not public.loan_is_legacy_import(l.id)
     order by l.disbursed_at, l.loan_number
  loop
    if public.post_disbursement_journal(r.id) is not null then
      v_disb := v_disb + 1;
    end if;
  end loop;

  -- CHANGE 3 of 3. An opening paid-to-date is not a receipt. Posting a
  -- repayment journal for one would credit prior-period interest to this
  -- period's income and put cash in a till that never received it.
  for r in
    select p.id from public.loan_payments p
     where not p.is_legacy_opening
     order by p.received_at, p.payment_number
  loop
    if public.post_repayment_journal(r.id) is not null then
      v_pay := v_pay + 1;
    end if;
  end loop;

  for r in
    select p.id from public.loan_payments p
     where p.status <> 'posted' and p.reversed_at is not null
       and not p.is_legacy_opening
     order by p.reversed_at, p.payment_number
  loop
    if public.post_reversal_journal(r.id) is not null then
      v_rev := v_rev + 1;
    end if;
  end loop;

  return query select v_opening, v_disb, v_pay, v_rev;
end;
$$;

comment on function public.backfill_ledger_history() is
  'Derives journals for the disbursements, payments and reversals this system recorded, through the same three functions the live money functions use. Steps over loans carried in from the previous register and their opening paid-to-date records, which carry their own legacy_loan_opening entry and must never be given a cash-moving one. Idempotent.';

revoke all on function public.backfill_ledger_history() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. A loan has exactly one opening story
--
-- A deferred constraint trigger, so it is checked at commit however the rows
-- arrived: a loan may carry a `loan_disbursement` entry or a
-- `legacy_loan_opening` entry, and never both. Two would state the principal
-- twice in Loans Receivable, and the cross-ledger identity in
-- scripts/certify-financial-reconciliation.mjs would be the thing that found
-- out.
-- ---------------------------------------------------------------------------

create or replace function public.journal_entries_assert_one_opening()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_loan text;
begin
  select l.loan_number into v_loan
  from public.loans l
  where l.id = new.loan_id
    and exists (select 1 from public.journal_entries e
                 where e.loan_id = l.id and e.source_type = 'loan_disbursement')
    and exists (select 1 from public.journal_entries e
                 where e.loan_id = l.id and e.source_type = 'legacy_loan_opening');

  if v_loan is not null then
    raise exception
      'Loan % carries both a disbursement entry and a carried-over opening entry. One of them states its principal twice.',
      v_loan
      using errcode = 'P0001';
  end if;

  return null;
end;
$$;

comment on function public.journal_entries_assert_one_opening() is
  'DEFERRED on journal_entries: a loan is opened on the ledger either by a disbursement this system made or by a carry-over from the previous register, never both.';

-- A trigger function is reached through the trigger, never called directly,
-- so EXECUTE for the Data API roles is privilege nobody needs.
revoke all on function public.journal_entries_assert_one_opening()
  from public, anon, authenticated;

create constraint trigger journal_entries_assert_one_opening
  after insert on public.journal_entries
  deferrable initially deferred
  for each row
  when (new.loan_id is not null
        and new.source_type in ('loan_disbursement', 'legacy_loan_opening'))
  execute function public.journal_entries_assert_one_opening();

do $$
begin
  raise notice
    'Legacy loans can never be disbursed. backfill_ledger_history steps over carried-over loans and their opening paid-to-date records; post_disbursement_journal refuses one by name; the disbursement stamps are frozen; and a deferred constraint refuses a loan that carries both opening stories. Nothing about an ordinary loan changed.';
end;
$$;

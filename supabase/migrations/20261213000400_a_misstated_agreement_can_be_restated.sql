-- ===========================================================================
-- A misstated agreement can be restated, and the record it replaces can be
-- taken out of the books without being rubbed out.
--
-- ## The defect this closes
--
-- Four loans in production state agreements the business never made. The
-- figures were entered against the wrong dates, with daily collections and
-- totals that do not match the paper agreements the borrowers signed, and one
-- of them carries an opening paid-to-date that cannot be reversed — correctly,
-- because reversing it would record a refund of cash the business never took
-- (migration 20261213000100).
--
-- Nothing in the system could correct them. A loan's terms freeze when it
-- leaves draft, and the contract it generates — `loan_periods`,
-- `loan_installments`, `loan_schedules` — is append-only, enforced by
-- `reject_mutation()` with no exemption for anybody, `service_role` and the
-- table owner included. That immutability is right: a schedule a borrower has
-- been repaying against is evidence, and a system that could silently rewrite
-- it could silently rewrite what somebody owes.
--
-- So the only honest correction is the one a paper book makes. You do not rub
-- out the agreement. You write the corrected one, you take the misstated
-- record out of use with a reason against it, and you post the entry that
-- moves the position from one to the other. That is what this migration adds.
--
-- ## What this migration does
--
--   1. Adds `1900 — Loan Restatement Clearing`, the account a superseded
--      record's receivable is moved through.
--   2. Adds `loan_restatement` to the journal's list of source types.
--   3. Adds the `restated` status to `loans`, with `restated_at`,
--      `restated_by`, `restatement_reason` and `superseded_by_loan_id`.
--   4. Adds `public.loan_restatements`, an append-only register holding the
--      whole before-and-after of every restatement.
--   5. Adds the `loans:restate` capability, the Owner's alone.
--   6. Adds `public.restate_loan_agreement`, the one route to any of it.
--   7. Restates `loans_guard_transition()` so that the new status and the four
--      new columns are reachable only through that function — including by
--      `service_role` and by a direct UPDATE.
--
-- ## Where the money goes, and why it is two entries rather than one
--
-- A loan's only standing effect on the ledger is its principal receivable in
-- `1200`. Interest is recognised when it is collected, in
-- `post_repayment_journal`, not accrued at approval — so restating what a
-- borrower was *charged* has no ledger effect at all, and this migration posts
-- nothing for it. What does have an effect is the receivable: a misstated
-- record and the corrected one would otherwise both carry one, and the book
-- would claim the business is owed the money twice.
--
-- A journal entry in this schema names one loan (`journal_entries.loan_id`),
-- so moving a position between two loans cannot be one entry. It is two, in
-- one transaction, through `1900`:
--
--   - the restatement withdraws the superseded record's remaining principal:
--     credit `1200`, debit the account that funded it;
--   - the corrected loan puts its own on, debiting `1200` and crediting the
--     same account, which is what F2's take-on does when it is told it
--     supersedes a record.
--
-- The funding account is not chosen; it is read from how the superseded record
-- came onto the books:
--
--   - a `legacy_loan_opening` entry means the principal was funded by owner
--     capital introduced before these books opened, so the withdrawal debits
--     `3000` and equity nets to exactly zero across the withdrawn record —
--     asserted in tests/db/loan-restatement.test.ts;
--   - a `loan_disbursement` entry means cash genuinely left a company
--     account. Cash cannot be un-paid, so the withdrawal debits `1900` and the
--     corrected loan's take-on clears it.
--
-- Any residue left in `1900` is the net effect of the misstatement, and it
-- stays visible there. It is deliberately **not** absorbed into equity, income
-- or expense: deciding whether a difference is capital introduced, interest
-- forgone or cash short is the Owner's judgement and an entry they must make
-- deliberately, not a default this function picks for them.
--
-- ## What it does not change
--
--   - No contract is edited. `loan_periods`, `loan_installments` and
--     `loan_schedules` stay append-only and untouched, and so does every
--     payment and every allocation: a restatement reads them and preserves
--     them, and refuses rather than lose one.
--   - No rate rule is relaxed and no ceiling is bypassed. The corrected loan
--     is written by the ordinary paths — `approve_loan`, or F2's take-on —
--     and is held to every rule they hold a new loan to.
--   - A loan that has not been disbursed is not restated. It is cancelled and
--     written again, which is what `cancel_loan` is for; there is no contract
--     and no position to move.
--   - The misstated record keeps everything it had: its number, its figures,
--     its schedule, its payments, its journal entries and its audit history.
--     `restated` says the business no longer stands behind it, not that it
--     never happened.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. The clearing account
--
-- Unbranched, like `1200` and `3000`: a position being moved between two
-- records of the same loan is not one branch's cash. Postable, because these
-- two entries post to it; `cash_kind` null, so it is not spendable and
-- `assert_spendable_account` refuses it as a funding account.
-- ---------------------------------------------------------------------------

insert into public.ledger_accounts (code, name, account_type, normal_side, is_postable, description)
values (
  '1900',
  'Loan Restatement Clearing',
  'asset',
  'debit',
  true,
  'Holds a loan position while it moves from a misstated record to the corrected one. Both halves are posted in one transaction by restate_loan_agreement and the take-on that supersedes the record, so a balance here is either a restatement in progress or the net effect of a misstatement nobody has decided how to clear. It is never a cash account and cannot fund a disbursement.'
)
on conflict (code) do nothing;

-- ---------------------------------------------------------------------------
-- 2. The journal source type
-- ---------------------------------------------------------------------------

alter table public.journal_entries
  drop constraint journal_entries_source_valid;

alter table public.journal_entries
  add constraint journal_entries_source_valid
  check (source_type in (
    'opening_balance',
    'legacy_loan_opening',
    -- F1. The withdrawal of a superseded record's position, and the corrected
    -- loan taking it on.
    'loan_restatement',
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
-- 3. The status, and what a restated loan carries
-- ---------------------------------------------------------------------------

alter table public.loans
  add column restated_at           timestamptz,
  add column restated_by           uuid references public.profiles (id) on delete set null,
  add column restatement_reason    text,
  add column superseded_by_loan_id uuid references public.loans (id) on delete restrict;

comment on column public.loans.restated_at is
  'When the business withdrew this record in favour of a corrected one. Written only by restate_loan_agreement.';
comment on column public.loans.superseded_by_loan_id is
  'The corrected loan this record was replaced by, where there is one. Null where the record was withdrawn without a replacement — a loan entered twice, for instance, whose second record states nothing the first does not.';

alter table public.loans
  drop constraint loans_status_valid;

alter table public.loans
  add constraint loans_status_valid
  check (status in (
    'draft',
    'pending_approval',
    'approved',
    'active',
    'cleared',
    'cancelled',
    -- F1. Disbursed, and withdrawn in favour of a corrected agreement. A
    -- terminal state: `loans_guard_transition` allows nothing out of it.
    'restated'
  ));

-- The three constraints that say what a disbursed loan must carry read
-- `status not in ('approved','active','cleared')`, so a restated loan would
-- have fallen outside all three and could then have had its totals or its
-- attribution emptied. A restated loan was approved and was disbursed, and it
-- must go on saying so.
alter table public.loans
  drop constraint loans_approved_requires_totals,
  drop constraint loans_approved_requires_attribution,
  drop constraint loans_active_requires_disbursement,
  drop constraint loans_disbursement_implies_active;

alter table public.loans
  add constraint loans_approved_requires_totals
    check (
      status not in ('approved', 'active', 'cleared', 'restated')
      or (
        total_expected_repayment = principal_amount + total_interest
        and total_expected_repayment >= principal_amount
      )
    ),
  add constraint loans_approved_requires_attribution
    check (
      status not in ('approved', 'active', 'cleared', 'restated')
      or (approved_at is not null and approved_by is not null)
    ),
  add constraint loans_active_requires_disbursement
    check (
      status not in ('active', 'cleared', 'restated')
      or (disbursed_at is not null and disbursed_by is not null)
    ),
  -- The other half of the same rule, from the other direction: a loan that
  -- was paid out is active, cleared, or — now — withdrawn in favour of a
  -- corrected agreement. It is never anything else, because money left the
  -- business and the record has to go on saying so.
  add constraint loans_disbursement_implies_active
    check (disbursed_at is null or status in ('active', 'cleared', 'restated'));

alter table public.loans
  -- All four together, or none of them: a withdrawal nobody is named against
  -- and nobody gave a reason for is not a record of anything. The replacement
  -- is the one part that may be absent, because a record withdrawn as a
  -- duplicate has no corrected loan to point at.
  add constraint loans_restatement_whole
    check (
      (status = 'restated') = (restated_at is not null)
      and (restated_at is not null) = (restated_by is not null)
      and (restated_at is not null)
          = (pg_catalog.btrim(coalesce(restatement_reason, '')) <> '')
      and (restated_at is not null or superseded_by_loan_id is null)
    ),
  add constraint loans_restatement_not_itself
    check (superseded_by_loan_id is distinct from id);

-- ---------------------------------------------------------------------------
-- 4. The register
--
-- Append-only. The whole before-and-after of the agreement, so the record can
-- be read years later without reconstructing it from two loans and a journal
-- entry — and so it still reads correctly if the corrected loan is itself
-- restated later.
-- ---------------------------------------------------------------------------

create table public.loan_restatements (
  id uuid primary key default pg_catalog.gen_random_uuid(),

  loan_id     uuid not null references public.loans (id) on delete restrict,
  loan_number text not null,
  client_id   uuid not null references public.clients (id) on delete restrict,

  reason text not null,

  -- The agreement as it stood, in full.
  before_status            text    not null,
  before_principal         bigint  not null,
  before_interest          bigint  not null,
  before_total             bigint  not null,
  before_interest_rate_bps integer not null,
  before_interest_method   text    not null,
  before_term_months       integer not null,
  before_repayment_frequency text  not null,
  before_agreement_date    date    not null,
  before_agreed_total      bigint,

  -- What the books and the loan register said about it at that moment. These
  -- are the figures a reconciliation is checked against, and the reason the
  -- register can be read on its own.
  before_scheduled_total   bigint not null,
  before_total_collected   bigint not null,
  before_principal_remaining bigint not null,
  before_total_outstanding bigint not null,
  before_installments      integer not null,
  before_payments          integer not null,

  -- The corrected loan, where there is one.
  replacement_loan_id     uuid references public.loans (id) on delete restrict,
  replacement_loan_number text,
  after_principal         bigint,
  after_interest          bigint,
  after_total             bigint,
  after_interest_rate_bps integer,
  after_term_months       integer,
  after_agreement_date    date,
  after_total_collected   bigint,

  -- The entry that withdrew the position, and the account it was withdrawn
  -- against. Null `adjustment_entry_id` only where there was nothing left to
  -- withdraw — a record fully repaid before it was found to be wrong.
  adjustment_entry_id   uuid references public.journal_entries (id) on delete restrict,
  adjustment_amount     bigint not null,
  adjustment_account_code text not null,

  restated_at       timestamptz not null default pg_catalog.now(),
  restated_by       uuid references public.profiles (id) on delete set null,
  restated_by_label text not null,

  constraint loan_restatements_reason_said
    check (pg_catalog.btrim(reason) <> ''),
  constraint loan_restatements_before_adds_up
    check (before_total = before_principal + before_interest),
  constraint loan_restatements_amounts_non_negative
    check (
      before_principal > 0
      and before_interest >= 0
      and before_total_collected >= 0
      and before_principal_remaining >= 0
      and adjustment_amount >= 0
    ),
  -- The replacement's figures are present exactly when the replacement is.
  constraint loan_restatements_replacement_whole
    check (
      (replacement_loan_id is null)
      = (replacement_loan_number is null
         and after_principal is null
         and after_interest is null
         and after_total is null
         and after_interest_rate_bps is null
         and after_term_months is null
         and after_agreement_date is null
         and after_total_collected is null)
    ),
  constraint loan_restatements_after_adds_up
    check (after_total is null or after_total = after_principal + after_interest),
  constraint loan_restatements_replacement_not_itself
    check (replacement_loan_id is distinct from loan_id),
  -- An entry exists exactly when there was a position to withdraw.
  constraint loan_restatements_entry_follows_amount
    check ((adjustment_amount > 0) = (adjustment_entry_id is not null)),
  constraint loan_restatements_account_known
    check (adjustment_account_code in ('3000', '1900', 'none'))
);

comment on table public.loan_restatements is
  'One row per restatement: the misstated agreement in full, what the books said about it at that moment, the corrected loan that replaced it, and the entry that moved the position between them. Append-only.';

create index loan_restatements_loan_idx
  on public.loan_restatements (loan_id, restated_at desc);

create index loan_restatements_replacement_idx
  on public.loan_restatements (replacement_loan_id)
  where replacement_loan_id is not null;

alter table public.loan_restatements enable row level security;

revoke all on table public.loan_restatements from anon, authenticated;
grant select on table public.loan_restatements to authenticated;

-- Readable by anyone who may read a loan; written only by
-- `restate_loan_agreement`, which is SECURITY DEFINER and owns the insert.
-- The capability call sits in a scalar subquery so it is evaluated once per
-- statement rather than once per row — the Phase 18 hoisting rule that
-- tests/db/rls-hoisting.test.ts holds every policy to.
create policy loan_restatements_select_with_permission
  on public.loan_restatements for select
  to authenticated
  using ((select public.user_has_permission('loans:view')));

create trigger loan_restatements_no_update
  before update on public.loan_restatements
  for each row execute function public.reject_mutation();

create trigger loan_restatements_no_delete
  before delete on public.loan_restatements
  for each row execute function public.reject_mutation();

-- ---------------------------------------------------------------------------
-- 5. The capability
--
-- The Owner's alone, like `loans:cancel` and `loans:approve_total_variance`.
-- A Manager approves loans; withdrawing an agreement the business has been
-- collecting against is a different act, and it is the owner of the business
-- who answers for it.
-- ---------------------------------------------------------------------------

insert into public.permissions (key, description)
values
  ('loans:restate',
   'Withdraw a disbursed loan record whose agreement is misstated, in favour of a corrected one, with a recorded reason. Confers no power to edit a contract, a schedule, a payment or a journal entry: all of those stay append-only, and the corrected loan is written by the ordinary paths and held to every rule they hold a new loan to.')
on conflict (key) do update set description = excluded.description;

insert into public.role_permissions (role_key, permission_key)
values ('owner_admin', 'loans:restate')
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 6. The restatement
-- ---------------------------------------------------------------------------

create or replace function public.restate_loan_agreement(
  p_loan_id uuid,
  p_reason text,
  p_replacement_loan_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor        uuid;
  v_label        text;
  v_reason       text;
  v_loan         record;
  v_replacement  record;
  v_balance      record;
  v_repl_balance record;
  -- Read out of the record into a scalar as soon as it is loaded. PL/pgSQL
  -- hands every variable in an expression to the planner as a parameter, so a
  -- reference to an unassigned record's field fails even on a branch that
  -- would never be taken — and with no replacement named, there is nothing to
  -- load. Nothing collected is nothing to preserve, so zero is the honest
  -- starting value.
  v_repl_collected bigint := 0;
  v_existing     public.loan_restatements;
  v_installments integer;
  v_payments     integer;
  v_source_type  text;
  v_account_code text;
  v_account      uuid;
  v_entry        uuid := null;
  v_amount       bigint;
  v_tz           text := public.business_timezone();
  v_self         boolean;
  v_id           uuid;
begin
  -- --- Who is asking, before anything is read ------------------------------
  if not public.user_has_permission('loans:restate') then
    raise exception
      'Withdrawing a misstated loan record requires the loans:restate capability, which belongs to the Owner.'
      using errcode = '42501';
  end if;

  v_actor := public.current_profile_id();

  if v_actor is null then
    raise exception
      'A restatement must be attributable to a named person, and this session resolves to none.'
      using errcode = '42501';
  end if;

  v_label := public.audit_actor_label();
  v_reason := pg_catalog.btrim(coalesce(p_reason, ''));

  if v_reason = '' then
    raise exception
      'Say why this agreement is being restated. The reason is the whole value of the record: a withdrawn loan nobody explained cannot be reconciled later.'
      using errcode = 'P0001';
  end if;

  -- --- The record, locked --------------------------------------------------
  -- Both rows are locked in a fixed order — the superseded record first —
  -- so two restatements naming the same pair cannot deadlock, and neither can
  -- proceed on a loan the other is moving.
  select l.* into v_loan
  from public.loans l
  where l.id = p_loan_id
  for update;

  if v_loan.id is null then
    raise exception 'No such loan.' using errcode = 'P0001';
  end if;

  -- --- Idempotency ---------------------------------------------------------
  -- A second call with the same intent returns the first restatement rather
  -- than refusing or repeating it, so a retried request after a dropped
  -- connection cannot post the withdrawal twice.
  if v_loan.status = 'restated' then
    select * into v_existing
    from public.loan_restatements r
    where r.loan_id = p_loan_id
    order by r.restated_at desc
    limit 1;

    if v_existing.id is not null
       and v_existing.replacement_loan_id is not distinct from p_replacement_loan_id then
      return v_existing.id;
    end if;

    raise exception
      'Loan % was already restated%. A record is withdrawn once; correct the loan that replaced it instead.',
      v_loan.loan_number,
      case when v_loan.superseded_by_loan_id is null then ''
           else ' in favour of ' ||
                coalesce((select l2.loan_number from public.loans l2
                           where l2.id = v_loan.superseded_by_loan_id), 'another loan')
      end
      using errcode = 'P0001';
  end if;

  -- --- Not by the person who wrote it, while anybody else could -----------
  --
  -- The separation of duties this schema applies to every other act of
  -- correction (20261121000100, and `verify_capital_funding` for the pattern):
  -- the officer who entered the misstated record does not get to be the one
  -- who withdraws it, *while somebody else holds the capability*. Where the
  -- actor is the only active holder — a business with one Owner — refusing
  -- would mean the record can never be corrected at all, so it proceeds and
  -- the register says who took it.
  v_self := v_loan.created_by is not null and v_actor = v_loan.created_by;

  if v_self and not public.sole_authorized_officer(v_actor, 'loans:restate') then
    raise exception
      'You entered loan %, so you cannot withdraw it. A different Owner or Administrator must check the corrected agreement against the paper record first.',
      v_loan.loan_number
      using errcode = 'SD001';
  end if;

  if v_loan.status not in ('active', 'cleared') then
    raise exception
      'Loan % is %, and a restatement is for a record the business has already paid out and been collecting against. An application that has not been disbursed is cancelled and written again, which leaves no contract and no position behind.',
      v_loan.loan_number, v_loan.status
      using errcode = 'P0001';
  end if;

  -- --- The corrected loan --------------------------------------------------
  --
  -- Read unconditionally, even when no replacement was named. PL/pgSQL hands
  -- every variable in an expression to the planner as a parameter and
  -- evaluates it before the expression runs, so a reference to an unassigned
  -- record fails on a branch that would never have been taken; a `select into`
  -- that finds no row assigns nulls, which is what the register and the audit
  -- row want to write for a record withdrawn on its own.
  select l.* into v_replacement
  from public.loans l
  where l.id = p_replacement_loan_id
  for update;

  if p_replacement_loan_id is not null then
    if p_replacement_loan_id = p_loan_id then
      raise exception 'A loan cannot supersede itself.' using errcode = 'P0001';
    end if;

    if v_replacement.id is null then
      raise exception 'The corrected loan does not exist.' using errcode = 'P0001';
    end if;

    if v_replacement.client_id <> v_loan.client_id then
      raise exception
        'Loan % belongs to a different borrower. A restatement corrects what one borrower agreed; moving a loan to another person is not a restatement of it.',
        v_replacement.loan_number
        using errcode = 'P0001';
    end if;

    if v_replacement.status not in ('active', 'cleared') then
      raise exception
        'Loan % is %, so it cannot carry the position. Write the corrected loan in full — disbursed, or taken on as an existing agreement — before withdrawing the record it replaces.',
        v_replacement.loan_number, v_replacement.status
        using errcode = 'P0001';
    end if;

    if exists (select 1 from public.loans l
                where l.superseded_by_loan_id = p_replacement_loan_id) then
      raise exception
        'Loan % already stands in place of another record. One corrected loan cannot be the correction of two.',
        v_replacement.loan_number
        using errcode = 'P0001';
    end if;

    select b.* into v_repl_balance
    from public.loan_balances b
    where b.loan_id = p_replacement_loan_id;

    v_repl_collected := coalesce(v_repl_balance.total_collected, 0);
  end if;

  -- --- What the books say now ----------------------------------------------
  select b.* into v_balance
  from public.loan_balances b
  where b.loan_id = p_loan_id;

  if v_balance.loan_id is null then
    raise exception
      'The balance of loan % cannot be read, so its position cannot be withdrawn.',
      v_loan.loan_number
      using errcode = 'P0001';
  end if;

  select pg_catalog.count(*) into v_installments
  from public.loan_installments li where li.loan_id = p_loan_id;

  select pg_catalog.count(*) into v_payments
  from public.loan_payments lp
  where lp.loan_id = p_loan_id and lp.status = 'posted';

  -- Nothing collected on the misstated record may be lost. Where there is a
  -- corrected loan, every shilling the business has taken has to be on it
  -- already — carried over as its opening position, or recorded against it
  -- collection by collection. Asserted here, inside the transaction, because
  -- a restatement that quietly dropped a borrower's repayments would be the
  -- worst failure this function could have.
  if p_replacement_loan_id is not null
     and v_repl_collected < v_balance.total_collected then
    raise exception
      'Loan % records % collected and loan % records %. The corrected loan must carry everything the borrower has already paid before the misstated record is withdrawn, or the repayments would be lost.',
      v_loan.loan_number, v_balance.total_collected,
      v_replacement.loan_number, v_repl_collected
      using errcode = 'P0001';
  end if;

  -- --- Which account the position is withdrawn against ---------------------
  -- Read from how the record came onto the books, never chosen: see the header.
  select e.source_type into v_source_type
  from public.journal_entries e
  where e.loan_id = p_loan_id
    and e.source_type in ('legacy_loan_opening', 'loan_disbursement')
  order by e.posted_at
  limit 1;

  v_amount := greatest(coalesce(v_balance.principal_remaining, 0), 0);

  if v_amount = 0 then
    -- Nothing is owed on the misstated record, so there is no position to
    -- move and no entry to post. The restatement is still recorded: the
    -- business withdrew an agreement, and that is a fact about the loan
    -- whether or not it moved money.
    v_account_code := 'none';
  elsif v_source_type = 'legacy_loan_opening' then
    v_account_code := '3000';
  elsif v_source_type = 'loan_disbursement' then
    v_account_code := '1900';
  else
    raise exception
      'Loan % still carries % of principal but has no opening or disbursement entry on the ledger, so there is no account to withdraw it against. The books and the loan register disagree; that has to be resolved before the record is withdrawn.',
      v_loan.loan_number, v_amount
      using errcode = 'P0001';
  end if;

  if v_amount > 0 then
    v_account := public.ledger_account_by_code(v_account_code);

    v_entry := public.post_journal(
      v_loan.branch_id,
      (pg_catalog.now() at time zone v_tz)::date,
      'Restatement of loan ' || v_loan.loan_number
        || case when p_replacement_loan_id is null then ' — record withdrawn'
                else ' — position moved to ' || v_replacement.loan_number end,
      'loan_restatement', p_loan_id, p_loan_id, v_loan.client_id,
      pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object(
          'account_id', public.ledger_account_by_code('1200'),
          'debit', 0, 'credit', v_amount,
          'memo', 'Receivable withdrawn with the misstated record'),
        pg_catalog.jsonb_build_object(
          'account_id', v_account,
          'debit', v_amount, 'credit', 0,
          'memo', case when v_account_code = '3000'
                       then 'Opening position funded before these books opened, withdrawn'
                       else 'Position held for the corrected loan' end)
      ),
      pg_catalog.now(), v_actor, v_label
    );
  end if;

  -- --- The record itself ---------------------------------------------------
  -- Announced to `loans_guard_transition`, which refuses the status and these
  -- four columns to every other writer.
  perform pg_catalog.set_config('app.loan_restatement', 'on', true);

  update public.loans
     set status                = 'restated',
         restated_at           = pg_catalog.now(),
         restated_by           = v_actor,
         restatement_reason    = v_reason,
         superseded_by_loan_id = p_replacement_loan_id
   where id = p_loan_id;

  perform pg_catalog.set_config('app.loan_restatement', 'off', true);

  insert into public.loan_restatements (
    loan_id, loan_number, client_id, reason,
    before_status, before_principal, before_interest, before_total,
    before_interest_rate_bps, before_interest_method,
    before_term_months, before_repayment_frequency,
    before_agreement_date, before_agreed_total,
    before_scheduled_total, before_total_collected,
    before_principal_remaining, before_total_outstanding,
    before_installments, before_payments,
    replacement_loan_id, replacement_loan_number,
    after_principal, after_interest, after_total,
    after_interest_rate_bps, after_term_months, after_agreement_date,
    after_total_collected,
    adjustment_entry_id, adjustment_amount, adjustment_account_code,
    restated_by, restated_by_label
  )
  values (
    p_loan_id, v_loan.loan_number, v_loan.client_id, v_reason,
    v_loan.status, v_loan.principal_amount, v_loan.total_interest,
    v_loan.total_expected_repayment,
    v_loan.interest_rate_bps, v_loan.interest_method,
    v_loan.loan_term_months, v_loan.repayment_frequency,
    v_loan.proposed_disbursement_date, v_loan.agreed_total_repayment,
    v_balance.scheduled_total, v_balance.total_collected,
    v_balance.principal_remaining, v_balance.total_outstanding,
    v_installments, v_payments,
    p_replacement_loan_id,
    case when p_replacement_loan_id is null then null else v_replacement.loan_number end,
    case when p_replacement_loan_id is null then null else v_replacement.principal_amount end,
    case when p_replacement_loan_id is null then null else v_replacement.total_interest end,
    case when p_replacement_loan_id is null then null else v_replacement.total_expected_repayment end,
    case when p_replacement_loan_id is null then null else v_replacement.interest_rate_bps end,
    case when p_replacement_loan_id is null then null else v_replacement.loan_term_months end,
    case when p_replacement_loan_id is null then null else v_replacement.proposed_disbursement_date end,
    case when p_replacement_loan_id is null then null else v_repl_collected end,
    v_entry, v_amount, v_account_code,
    v_actor, v_label
  )
  returning id into v_id;

  -- The before-and-after, in the audit trail as well as in the register, so a
  -- reader following one loan's history sees it without knowing this register
  -- exists.
  insert into public.audit_log (
    actor_profile_id, actor_auth_user_id, actor_label,
    action, entity_type, entity_id, old_values, new_values, metadata
  )
  values (
    v_actor, auth.uid(), v_label,
    'loan.restated', 'loan', p_loan_id,
    pg_catalog.jsonb_build_object(
      'status', v_loan.status,
      'principal_amount', v_loan.principal_amount,
      'total_interest', v_loan.total_interest,
      'total_expected_repayment', v_loan.total_expected_repayment,
      'interest_rate_bps', v_loan.interest_rate_bps,
      'loan_term_months', v_loan.loan_term_months,
      'repayment_frequency', v_loan.repayment_frequency,
      'agreement_date', v_loan.proposed_disbursement_date,
      'agreed_total_repayment', v_loan.agreed_total_repayment,
      'total_collected', v_balance.total_collected,
      'principal_remaining', v_balance.principal_remaining,
      'total_outstanding', v_balance.total_outstanding
    ),
    case when p_replacement_loan_id is null then
      pg_catalog.jsonb_build_object('status', 'restated', 'superseded_by', null)
    else
      pg_catalog.jsonb_build_object(
        'status', 'restated',
        'superseded_by', v_replacement.loan_number,
        'principal_amount', v_replacement.principal_amount,
        'total_interest', v_replacement.total_interest,
        'total_expected_repayment', v_replacement.total_expected_repayment,
        'interest_rate_bps', v_replacement.interest_rate_bps,
        'loan_term_months', v_replacement.loan_term_months,
        'agreement_date', v_replacement.proposed_disbursement_date,
        'total_collected', v_repl_collected
      )
    end,
    pg_catalog.jsonb_build_object(
      'restatement_id', v_id,
      'reason', v_reason,
      'adjustment_entry_id', v_entry,
      'adjustment_amount', v_amount,
      'adjustment_account_code', v_account_code,
      'installments_preserved', v_installments,
      'payments_preserved', v_payments
    )
  );

  return v_id;
end;
$$;

comment on function public.restate_loan_agreement(uuid, text, uuid) is
  'Withdraw a disbursed loan record whose agreement is misstated, in favour of a corrected loan, with a reason, a full before-and-after record and a balanced adjustment journal. Requires loans:restate. Edits no contract, no schedule, no payment and no journal entry: all stay append-only.';

revoke all on function public.restate_loan_agreement(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.restate_loan_agreement(uuid, text, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. The state machine
--
-- Restated in full, because PostgreSQL replaces a function body wholesale.
-- Four changes against the definition this migration found live: the
-- restatement marker, the rule refusing the four new columns to every other
-- writer, the two new transitions into `restated` and nothing out of it, and
-- the capability check on the session.
-- ---------------------------------------------------------------------------

create or replace function public.loans_guard_transition()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_allowed     boolean;
  v_approving   boolean;
  v_outstanding bigint;
  v_required    integer;
  v_guarantors  integer;
  v_variance_approval boolean := coalesce(
    pg_catalog.current_setting('app.loan_variance_approval', true), ''
  ) = 'on';
  -- F1. Set for the statement by `restate_loan_agreement`, which is the only
  -- route to the `restated` status and to the four columns below it.
  v_restatement boolean := coalesce(
    pg_catalog.current_setting('app.loan_restatement', true), ''
  ) = 'on';
begin
  -- --- Rules binding every caller, including service_role ------------------
  -- Stated before the trusted-path exemption, following the Phase 2 lesson: a
  -- rule after the exemption is one the privileged client can skip, and a
  -- leaked secret key becomes the privileged client.

  if new.loan_number is distinct from old.loan_number then
    raise exception 'A loan number cannot be changed once issued.'
      using errcode = 'P0001';
  end if;

  if new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'Loan provenance cannot be rewritten.'
      using errcode = 'P0001';
  end if;

  -- --- An agreed-total approval is the database's to write ---------------
  --
  -- The Owner's approval of a difference between the agreed and the calculated
  -- total is recorded by `approve_loan_total_variance`, which sets a marker
  -- for the statement it runs. Any other writer is refused, including
  -- `service_role` and a direct UPDATE: an approval that could be written by
  -- whoever is editing the loan is not an approval of anything.
  if not v_variance_approval
     and (new.agreed_total_variance_approved_by
            is distinct from old.agreed_total_variance_approved_by
          or new.agreed_total_variance_approved_at
            is distinct from old.agreed_total_variance_approved_at
          or new.agreed_total_variance_justification
            is distinct from old.agreed_total_variance_justification
          or new.agreed_total_variance_agreed
            is distinct from old.agreed_total_variance_agreed
          or new.agreed_total_variance_calculated
            is distinct from old.agreed_total_variance_calculated)
     -- Except when the application goes back to draft, below, which discards
     -- the approval along with the submission.
     and not (new.status = 'draft' and old.status = 'pending_approval') then
    raise exception
      'An approval of an agreed-total difference is recorded by approve_loan_total_variance, not by writing to the loan.'
      using errcode = 'P0001';
  end if;

  -- --- A restatement is the database's to write ---------------------------
  --
  -- Withdrawing a record is `restate_loan_agreement`'s act: it posts the
  -- adjustment journal, writes the before-and-after register and the audit
  -- row, and sets a marker for the statement it runs. Any other writer is
  -- refused — `service_role` and a direct UPDATE included — because a
  -- withdrawal that could be written by whoever is editing the loan would
  -- take a position off the books with no entry behind it.
  if not v_restatement
     and (new.restated_at is distinct from old.restated_at
          or new.restated_by is distinct from old.restated_by
          or new.restatement_reason is distinct from old.restatement_reason
          or new.superseded_by_loan_id is distinct from old.superseded_by_loan_id) then
    raise exception
      'A loan record is withdrawn by restate_loan_agreement, not by writing to the loan.'
      using errcode = 'P0001';
  end if;

  if new.status = 'restated' and old.status <> 'restated' and not v_restatement then
    raise exception
      'A loan is restated by restate_loan_agreement, which posts the adjustment journal and records the before-and-after, not by writing the status.'
      using errcode = 'P0001';
  end if;

  -- The transition itself.
  if new.status is distinct from old.status then
    v_allowed := (old.status, new.status) in (
      ('draft', 'pending_approval'),
      ('draft', 'cancelled'),
      ('pending_approval', 'draft'),
      ('pending_approval', 'approved'),
      ('pending_approval', 'cancelled'),
      ('approved', 'active'),
      ('approved', 'cancelled'),
      ('active', 'cleared'),
      -- Phase 6: a reversal that leaves money outstanding reopens the loan.
      ('cleared', 'active'),
      -- F1. A disbursed record, withdrawn in favour of a corrected agreement.
      -- Terminal: there is no pair leaving `restated`, so a withdrawn record
      -- cannot be brought back into use. Correct the loan that replaced it.
      ('active', 'restated'),
      ('cleared', 'restated')
    );

    if not v_allowed then
      raise exception
        'A loan cannot move from % to %.', old.status, new.status
        using errcode = 'P0001';
    end if;
  end if;

  -- --- An application may not become un-completable ------------------------
  --
  -- Guarantors are part of an application: `loan_guarantors_check_eligibility`
  -- refuses to attach one to a loan past `draft`, and
  -- `loan_guarantors_guard_removal` refuses to take one away. So an
  -- application that leaves draft short of its guarantors is an application
  -- that can never be approved — `validate_loan_for_approval` refuses it for
  -- `insufficient_guarantors` — and can never be corrected either. LN260001 is
  -- that loan, and the only way out was an Owner returning it to draft, which
  -- the person who submitted it could not ask the system to do.
  --
  -- The floor is `greatest(the business's minimum, the product's)`, exactly
  -- the figure `validate_loan_for_approval` computes. The screens read the
  -- product alone, which is how an officer came to be told "None required by
  -- this product" on an application the business required one for; that is
  -- fixed in the forms, and this is the rule those forms now describe.
  --
  -- Stated here, before the trusted-path exemption, rather than only in
  -- `submitLoanApplicationAction` — which checks the same thing on the
  -- one-screen path — because the staged path writes the status directly and
  -- `service_role` would skip an action-level check entirely.
  --
  -- Only this transition. Every other guarantor rule is re-checked at
  -- approval and is fixable in the meantime: a consent can still be signed, a
  -- guarantor's own profile can still be completed, a suspended client can
  -- still be reactivated. The count cannot, which is why the count is what
  -- this refuses.
  if new.status = 'pending_approval' and old.status = 'draft' then
    select greatest(
             coalesce(bs.min_guarantors_required, 0),
             coalesce(lp.min_guarantors, 0)
           )
      into v_required
    from public.business_settings bs
    left join public.loan_products lp on lp.id = new.loan_product_id
    where bs.id = 1;

    v_required := coalesce(v_required, 0);

    if v_required > 0 then
      select pg_catalog.count(*) into v_guarantors
      from public.loan_guarantors lg
      where lg.loan_id = new.id;

      if v_guarantors < v_required then
        raise exception
          'This application needs % guarantor(s) and has %. Guarantors are part of an application and cannot be added once it has been submitted, so submitting it now would produce a loan that can never be approved and can never be corrected. Add them to the application first.',
          v_required, v_guarantors
          using errcode = 'P0001';
      end if;
    end if;
  end if;

  -- --- Phase 6: the status may never contradict the ledger -----------------
  --
  -- Checked from the data rather than trusted to a caller or a session
  -- marker, so these two transitions are correct whatever path reached them —
  -- the posting function, a direct UPDATE, or `service_role`.
  -- Phase 7 changes one thing here, and it is the thing that matters: the
  -- figure is now `loan_total_outstanding`, which includes an unpaid penalty.
  -- With the Phase 6 function a borrower could settle their contractual
  -- obligations, leave a 50,000 penalty standing, and the loan would clear.
  if new.status = 'cleared' and old.status = 'active' then
    v_outstanding := public.loan_total_outstanding(new.id);

    if v_outstanding <> 0 then
      raise exception
        'This loan cannot be cleared: % shillings are still outstanding, penalty included.',
        v_outstanding
        using errcode = 'P0001';
    end if;
  end if;

  if new.status = 'active' and old.status = 'cleared' then
    v_outstanding := public.loan_total_outstanding(new.id);

    if v_outstanding <= 0 then
      raise exception
        'This loan cannot be reopened: it owes nothing.'
        using errcode = 'P0001';
    end if;
  end if;

  -- --- Attribution is the database''s to write ----------------------------
  -- Derived from the session at the moment of the transition, and a supplied
  -- value is refused. Without this, an approval could name somebody who never
  -- saw the loan — precisely the record a dispute turns on.

  if new.status = 'pending_approval' and old.status = 'draft' then
    if new.submitted_at is distinct from old.submitted_at
       or new.submitted_by is distinct from old.submitted_by then
      raise exception 'Submission attribution is maintained by the database.'
        using errcode = 'P0001';
    end if;

    new.submitted_at := pg_catalog.now();
    new.submitted_by := public.current_profile_id();
  elsif new.status = 'draft' and old.status = 'pending_approval' then
    new.submitted_at := null;
    new.submitted_by := null;

    -- An approval of an agreed-total difference belongs to the application
    -- that was submitted. Returned to draft, the figures can be edited, so
    -- the approval is discarded rather than left to authorise whatever the
    -- loan says next.
    new.agreed_total_variance_approved_by := null;
    new.agreed_total_variance_approved_at := null;
    new.agreed_total_variance_justification := null;
    new.agreed_total_variance_agreed := null;
    new.agreed_total_variance_calculated := null;
  elsif new.submitted_at is distinct from old.submitted_at
     or new.submitted_by is distinct from old.submitted_by then
    raise exception 'Submission attribution is maintained by the database.'
      using errcode = 'P0001';
  end if;

  if new.status = 'approved' and old.status = 'pending_approval' then
    if new.approved_at is distinct from old.approved_at
       or new.approved_by is distinct from old.approved_by then
      raise exception 'Approval attribution is maintained by the database.'
        using errcode = 'P0001';
    end if;

    new.approved_at := pg_catalog.now();
    new.approved_by := public.current_profile_id();
  elsif new.approved_at is distinct from old.approved_at
     or new.approved_by is distinct from old.approved_by then
    raise exception 'Approval attribution is maintained by the database.'
      using errcode = 'P0001';
  end if;

  if new.status = 'active' and old.status = 'approved' then
    if new.disbursed_at is distinct from old.disbursed_at
       or new.disbursed_by is distinct from old.disbursed_by then
      raise exception 'Disbursement attribution is maintained by the database.'
        using errcode = 'P0001';
    end if;

    new.disbursed_at := pg_catalog.now();
    new.disbursed_by := public.current_profile_id();
  elsif new.disbursed_at is distinct from old.disbursed_at
     or new.disbursed_by is distinct from old.disbursed_by then
    raise exception 'Disbursement attribution is maintained by the database.'
      using errcode = 'P0001';
  end if;

  if new.status = 'cancelled' and old.status <> 'cancelled' then
    if new.cancelled_at is distinct from old.cancelled_at
       or new.cancelled_by is distinct from old.cancelled_by then
      raise exception 'Cancellation attribution is maintained by the database.'
        using errcode = 'P0001';
    end if;

    new.cancelled_at := pg_catalog.now();
    new.cancelled_by := public.current_profile_id();
  elsif new.cancelled_at is distinct from old.cancelled_at
     or new.cancelled_by is distinct from old.cancelled_by then
    raise exception 'Cancellation attribution is maintained by the database.'
      using errcode = 'P0001';
  end if;

  -- --- Phase 6: clearance attribution, on the same terms ------------------
  if new.status = 'cleared' and old.status = 'active' then
    if new.cleared_at is distinct from old.cleared_at
       or new.cleared_by is distinct from old.cleared_by then
      raise exception 'Clearance attribution is maintained by the database.'
        using errcode = 'P0001';
    end if;

    new.cleared_at := pg_catalog.now();
    new.cleared_by := public.current_profile_id();
  elsif new.status = 'active' and old.status = 'cleared' then
    -- Reopened. The stamp is cleared, so the column keeps meaning "currently
    -- cleared, at this time" rather than "was cleared once". Both events are
    -- in the audit trail, which is where history belongs.
    new.cleared_at := null;
    new.cleared_by := null;
  elsif new.cleared_at is distinct from old.cleared_at
     or new.cleared_by is distinct from old.cleared_by then
    raise exception 'Clearance attribution is maintained by the database.'
      using errcode = 'P0001';
  end if;

  -- --- What freezes, and when ---------------------------------------------
  v_approving := old.status = 'pending_approval' and new.status = 'approved';

  if old.status <> 'draft' then
    -- Rule one: the shape of the agreement.
    if new.principal_amount is distinct from old.principal_amount
       or new.loan_term_months is distinct from old.loan_term_months
       or new.repayment_frequency is distinct from old.repayment_frequency
       or new.client_id is distinct from old.client_id
       or new.currency_code is distinct from old.currency_code
       or new.proposed_disbursement_date is distinct from old.proposed_disbursement_date
       -- Phase 13. The product is the agreement's price list and the proposed
       -- rate is the price asked under it. Both were frozen in practice --
       -- `capture_loan_product_snapshot` records them at approval -- and
       -- neither was frozen in the schema, so an approved loan could be moved
       -- to a different product and disagree with its own snapshot.
       or new.loan_product_id is distinct from old.loan_product_id
       or new.proposed_interest_rate_bps is distinct from old.proposed_interest_rate_bps
       -- The total the business agreed with the borrower is part of the
       -- agreement, and it is one of the figures the approver decided on, so
       -- it freezes with the rest of them.
       or new.agreed_total_repayment is distinct from old.agreed_total_repayment then
      raise exception
        'The agreed terms of a loan cannot be changed after it leaves draft. Cancel it and issue a new loan.'
        using errcode = 'P0001';
    end if;

    -- Rule two: the price, and the policy it was priced under.
    if not v_approving then
      if new.interest_rate_bps is distinct from old.interest_rate_bps
         or new.interest_method is distinct from old.interest_method then
        raise exception
          'A loan''s interest rate is set at approval and cannot be changed afterwards.'
          using errcode = 'P0001';
      end if;

      if new.total_interest is distinct from old.total_interest
         or new.total_expected_repayment is distinct from old.total_expected_repayment then
        raise exception
          'Loan totals are computed at approval and cannot be changed afterwards.'
          using errcode = 'P0001';
      end if;

      if new.min_loan_amount_applied is distinct from old.min_loan_amount_applied
         or new.max_loan_amount_applied is distinct from old.max_loan_amount_applied
         or new.grace_period_days_applied is distinct from old.grace_period_days_applied
         or new.penalty_rate_bps_applied is distinct from old.penalty_rate_bps_applied then
        raise exception
          'The policy snapshot on a loan cannot be changed after approval.'
          using errcode = 'P0001';
      end if;
    end if;
  end if;

  -- --- The trusted server path -------------------------------------------
  -- NULL for service_role, the table owner, and migrations. The checks below
  -- are about a session's capabilities, and there is no session to check.
  if auth.uid() is null then
    return new;
  end if;

  -- --- Capability per transition ------------------------------------------
  if new.status is distinct from old.status then
    if new.status = 'pending_approval' and not public.user_has_permission('loans:submit') then
      raise exception 'Submitting a loan for approval requires the loans:submit capability.'
        using errcode = 'P0001';
    end if;

    if new.status = 'restated' and not public.user_has_permission('loans:restate') then
      raise exception
        'Withdrawing a misstated loan record requires the loans:restate capability, which belongs to the Owner.'
        using errcode = 'P0001';
    end if;

    if new.status = 'approved' and not public.user_has_permission('loans:approve') then
      raise exception 'Approving a loan requires the loans:approve capability.'
        using errcode = 'P0001';
    end if;

    -- Returning a submitted application to draft, by either of the two people
    -- who have a reason to.
    --
    -- An approver returns it **for correction**: that is a review decision and
    -- stays `loans:approve`, unchanged.
    --
    -- The person who submitted it may also take it back, which they could not
    -- before. The same reasoning as abandoning a draft (Polytos Phase 2,
    -- decision D1): somebody undoing their own act should be able to, and a
    -- Secretary/Treasurer who submitted an application a minute ago with the
    -- wrong borrower on it had to find an Owner. On LN260001 nobody found one,
    -- and a second client record was registered instead.
    --
    -- Narrow on purpose. It is the submitter, not anybody holding
    -- `loans:submit`; `old.submitted_by` is stamped by this trigger from the
    -- session and cannot be supplied, so it names the person who really did
    -- it. And it applies only while the application is still `pending_approval`
    -- — the moment an approver decides, the loan is `approved` or `cancelled`
    -- and neither returns here.
    if new.status = 'draft' and old.status = 'pending_approval' then
      if not (
        public.user_has_permission('loans:approve')
        or (old.submitted_by is not null
            and old.submitted_by = public.current_profile_id()
            and public.user_has_permission('loans:submit'))
      ) then
        raise exception
          'Returning a loan to draft requires the loans:approve capability, or that you are the person who submitted it.'
          using errcode = 'P0001';
      end if;
    end if;

    if new.status = 'active' and old.status = 'approved'
       and not public.user_has_permission('loans:disburse') then
      raise exception 'Disbursing a loan requires the loans:disburse capability.'
        using errcode = 'P0001';
    end if;

    -- Phase 13. A refusal and a withdrawal end in the same state and are not
    -- the same decision, so they are not the same capability. Whoever may
    -- approve an application may refuse it -- a business that could grant the
    -- power to say yes without the power to say no is not a business anybody
    -- wants -- while taking back a loan the business already approved stays
    -- `loans:cancel`. `reject_loan` sets the kind, so the kind is what this
    -- reads.
    if new.status = 'cancelled' then
      if new.closure_kind = 'rejected' then
        if not public.user_has_permission('loans:approve') then
          raise exception
            'Refusing an application requires the loans:approve capability.'
            using errcode = 'P0001';
        end if;
      elsif old.status = 'draft' then
        -- Polytos Phase 2, decision D1. Abandoning a draft is the third ending
        -- an application can have, and it is not the same act as the other two.
        --
        -- A refusal is a credit decision and takes `loans:approve`. Withdrawing
        -- a loan the business already approved takes `loans:cancel` and stays
        -- the Owner's. Abandoning a draft nobody has looked at is somebody
        -- undoing their own typing, and the person who typed it should be able
        -- to do it -- which, before this, they could not: a Secretary/Treasurer
        -- who mistyped an application had to ask an Owner to remove it.
        --
        -- `old.status` is what makes the distinction safe. The moment an
        -- application is submitted, somebody else is waiting on it, and the
        -- branch below is the one that applies.
        if not (public.user_has_permission('loans:cancel')
                or public.user_has_permission('loans:cancel_draft')) then
          raise exception
            'Abandoning a draft application requires the loans:cancel_draft capability.'
            using errcode = 'P0001';
        end if;
      elsif not public.user_has_permission('loans:cancel') then
        raise exception 'Cancelling a loan requires the loans:cancel capability.'
          using errcode = 'P0001';
      end if;
    end if;

    -- --- Phase 6 ----------------------------------------------------------
    -- The capability is the one that *causes* the transition. Clearing a loan
    -- is a consequence of taking its final payment, so whoever may record a
    -- payment may clear it; reopening is a consequence of reversing, which
    -- only the Owner may do.
    if new.status = 'cleared' and old.status = 'active'
       and not public.user_has_permission('payments:create') then
      raise exception 'Clearing a loan requires the payments:create capability.'
        using errcode = 'P0001';
    end if;

    if new.status = 'active' and old.status = 'cleared'
       and not public.user_has_permission('payments:reverse') then
      raise exception 'Reopening a cleared loan requires the payments:reverse capability.'
        using errcode = 'P0001';
    end if;
  end if;

  -- Editing a draft.
  if old.status = 'draft' and new.status = 'draft'
     and not public.user_has_permission('loans:update_draft') then
    raise exception 'Changing a loan draft requires the loans:update_draft capability.'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. The registers that present a loan's standing
--
-- ## The defect this closes
--
-- `loan_workflow_register` and `guarantor_exposure` each decide what a loan is
-- by asking its status, and each ends in an `else` that means "live". A status
-- they have never heard of therefore reads as a live loan: the withdrawn
-- record would appear in the register's active tab and its guarantee would
-- still be reported as binding, so the borrower's debt and the guarantor's
-- exposure would each be counted twice — once on the record that was withdrawn
-- and once on the corrected loan standing in its place.
--
-- Nothing else needed changing. Every other view that totals a position
-- already names the statuses it includes — `loan_aging`,
-- `loan_recovery_status`, `member_loan_eligibility` and the dashboard's
-- summaries all ask for `active` explicitly — so a withdrawn record drops out
-- of them by the rule they were already written to.
--
-- ## What this migration does
--
-- Restates both views in full, with one `when` added to each. In full because
-- `create or replace view` replaces a definition wholesale, and a view quoted
-- in part is a view somebody will later read as the whole thing.
--
-- ## What it does not change
--
-- Neither view's columns, so nothing downstream of them moves. The guarantee
-- on a withdrawn record reads `void`, the same as on a cancelled one: in both
-- cases the record the guarantor signed against is no longer a debt. What the
-- corrected loan is guaranteed by is a question about that loan, answered on
-- that loan's own row.
-- ---------------------------------------------------------------------------

create or replace view public.loan_workflow_register with (security_invoker = true) as
select
  l.id as loan_id,
  l.loan_number,
  l.client_id,
  c.full_name as client_name,
  c.client_number,
  c.phone as client_phone,
  l.branch_id,
  br.name as branch_name,
  l.loan_product_id,
  p.product_code,
  p.name as product_name,
  p.application_profile,
  l.principal_amount,
  l.interest_rate_bps,
  l.interest_method,
  l.loan_term_months,
  l.repayment_frequency,
  l.total_interest,
  l.total_expected_repayment,
  l.status,
  l.closure_kind,
  l.cancellation_reason,
  l.cancelled_at,
  l.review_note,
  l.proposed_disbursement_date,
  l.submitted_at,
  l.approved_at,
  l.disbursed_at,
  l.cleared_at,
  l.created_at,
  l.updated_at,
  d.delinquency_state,
  d.arrears_amount,
  d.days_past_due,
  d.missed_installment_count,
  d.oldest_unpaid_due_date,
  d.contractual_outstanding,
  d.penalty_remaining,
  d.total_outstanding,
  d.installment_count,
  d.scheduled_completion_date,
  (select pg_catalog.count(*) from public.loan_guarantors lg
    where lg.loan_id = l.id) as guarantor_count,
  (select pg_catalog.count(*) from public.loan_guarantors lg
    where lg.loan_id = l.id and lg.consented_at is not null) as guarantor_consent_count,
  (select pg_catalog.count(*) from public.loan_documents doc
    where doc.loan_id = l.id) as document_count,
  case
    when l.status = 'draft' then 'draft'
    when l.status = 'pending_approval' then 'pending_approval'
    when l.status = 'approved'
         and l.proposed_disbursement_date <= public.business_date()
      then 'awaiting_disbursement'
    when l.status = 'approved' then 'approved'
    when l.status = 'cleared' then 'cleared'
    when l.status = 'cancelled' and l.closure_kind = 'rejected' then 'rejected'
    when l.status = 'cancelled' then 'withdrawn'
    -- F1. A record withdrawn in favour of a corrected agreement. Stated here
    -- rather than left to the `else`, which would have shown it as active: the
    -- borrower's position is on the corrected loan, and a register that listed
    -- both would say this borrower owes twice.
    when l.status = 'restated' then 'restated'
    when d.delinquency_state in ('penalty_due', 'expired_unpaid', 'in_arrears')
      then 'arrears'
    when d.delinquency_state = 'grace_period' then 'grace_period'
    else 'active'
  end as workflow_stage
from public.loans l
join public.clients c on c.id = l.client_id
join public.loan_products p on p.id = l.loan_product_id
left join public.branches br on br.id = l.branch_id
left join public.loan_delinquency d on d.loan_id = l.id;

create or replace view public.guarantor_exposure with (security_invoker = true) as
select
  g.id as loan_guarantor_id,
  g.loan_id,
  l.loan_number,
  l.status as loan_status,
  l.branch_id,
  p.id as loan_product_id,
  p.product_code,
  p.name as product_name,

  -- The guarantor, preferring what was frozen at approval over what the
  -- underlying record says today: the register should name the person the
  -- business relied on.
  case when g.guarantor_client_id is not null then 'client' else 'external' end
    as subject_kind,
  g.guarantor_id,
  g.guarantor_client_id,
  coalesce(
    g.snapshot_full_name,
    gc.full_name,
    ex.full_name
  ) as guarantor_name,
  coalesce(g.snapshot_phone, gc.phone, ex.phone) as guarantor_phone,
  gc.client_number as guarantor_client_number,
  g.relationship_to_client,

  -- The borrower.
  l.client_id,
  b.client_number,
  b.full_name as client_name,
  b.phone as client_phone,

  -- What was guaranteed, and what is still exposed.
  --
  -- A guarantee in this business is joint over the whole loan: nobody signs
  -- for a slice of it, so these are the loan's figures and are deliberately
  -- not divided by the number of guarantors. Two guarantors on one loan both
  -- show the full exposure, which is the truth of what each of them signed.
  l.principal_amount as guaranteed_amount,
  l.total_expected_repayment as guaranteed_total,
  d.total_outstanding as outstanding_balance,
  d.arrears_amount,
  d.days_past_due,
  d.delinquency_state,

  g.consented_at as guarantee_date,
  g.consent_version,
  (g.consented_at is not null) as consent_signed,
  g.snapshot_at as evidence_frozen_at,

  g.released_at,
  g.release_reason,
  (g.released_at is not null) as is_released,

  case
    when g.released_at is not null then 'released'
    when l.status = 'cleared' then 'discharged'
    when l.status = 'cancelled' then 'void'
    -- F1. The record this guarantee was signed against has been withdrawn in
    -- favour of a corrected agreement, so nothing is exposed on it any more.
    -- Stated here rather than left to the `else`, which would have reported
    -- the guarantee as binding and counted the exposure twice — once on the
    -- withdrawn record and once on the corrected loan standing in its place.
    when l.status = 'restated' then 'void'
    when l.status in ('draft', 'pending_approval', 'approved') then 'proposed'
    when g.consented_at is null then 'unsigned'
    else 'binding'
  end as guarantee_status,

  g.created_at
from public.loan_guarantors g
join public.loans l on l.id = g.loan_id
join public.loan_products p on p.id = l.loan_product_id
join public.clients b on b.id = l.client_id
left join public.clients gc on gc.id = g.guarantor_client_id
left join public.guarantors ex on ex.id = g.guarantor_id
left join public.loan_delinquency d on d.loan_id = l.id;

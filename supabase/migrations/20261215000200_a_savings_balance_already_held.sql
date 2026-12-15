-- ===========================================================================
-- A savings balance already held
--
-- ## What has to be carried over, and what must not be invented
--
-- A member brought in from the previous register does not arrive with an
-- empty savings account. They arrive with the UGX 480,000 they have been
-- putting in month after month, which Polytos holds and owes back to them.
-- That liability is real today, it will still be real next year, and until it
-- is on the books the business's own statement of what it owes is short by
-- the whole carried-over savings book.
--
-- So unlike the registration fee — which was income in a closed period and is
-- carried over with no journal at all (20261215000100) — a savings balance
-- **must** reach the ledger. The question is only what the other leg is.
--
-- It is not cash. The money arrived at meetings over the last two years. The
-- cash it produced is already inside whatever the business opened these books
-- with: it is in the till, it is in the bank, or it has been lent out and
-- stands as a receivable. Debiting a cash account today would say that
-- UGX 480,000 walked through the door this morning. The cash position would
-- be overstated by the whole carried-over book, every till would fail its
-- next count by its members' savings, and `assert_cash_available` would
-- happily fund a disbursement out of money that is not there.
--
-- The other leg is equity, and the entry is:
--
--     Dr 3100 Opening Balance Equity     480,000
--         Cr 2100 Member Savings             480,000
--
-- read as: of what these books opened with as the business's own, 480,000 is
-- not the business's own — it is owed to a member. Assets do not move. The
-- balance sheet's two sides both stay true. Nothing reaches an income
-- account, so no surplus and no profit share is touched.
--
-- ## Why 3100 and not 3000
--
-- `3000 Owner Capital` means the owner's own contributions, and the capital
-- register (operational task 3) exists so that a lender and an owner are
-- distinguishable. Debiting it here would say the owner took 480,000 out,
-- which is a different and false statement. `3100 Opening Balance Equity` is
-- its own line for the same reason `4340` is not `4320`: a figure that means
-- something else belongs on a line of its own, or the question "what has the
-- owner put in" stops having an answer.
--
-- The legacy loan import (20261209000400) posts its carried-over positions
-- against `3000`. That is settled, released work and this migration does not
-- touch it. The inconsistency is real, it is recorded in
-- POLYTOS-DIRECT-REGISTRATION.md, and reconciling the two is a decision for
-- the Owner, not something to do quietly inside a migration about savings.
--
-- ## Why it is a savings transaction and not a column
--
-- Every balance in this subledger is `sum(signed_amount)`, and there is no
-- balance column anywhere to disagree with it. An opening balance held as a
-- column on `savings_accounts` would be the first exception, and every one of
-- the eleven places that read the balance would have to learn about it. A
-- transaction of its own kind is read correctly by all of them on the day it
-- is written.
--
-- ## What the new kind is deliberately not
--
-- **It is not a contribution.** `savings_contributions` and the qualification
-- engine count `kind = 'deposit'` by name, so an opening balance is excluded
-- from both by construction rather than by a filter somebody has to remember.
-- That is the conservative answer to a question nobody has decided: whether
-- the months a member saved in the previous register count towards the six
-- that qualify them to borrow here. Until the Owner decides, they do not, and
-- a member who is told they must save six more months has been treated
-- correctly under a rule that exists rather than generously under one that
-- does not.
--
-- **It is not reversible.** This is the lesson 20261213000100 learned on the
-- borrower side the hard way: `reverse_payment` was willing to refund a
-- carried-over paid-to-date as though cash had been taken for it, and it
-- would have succeeded wherever the till could absorb the payout. A reversal
-- of an opening balance would contra `Dr 2100 / Cr <cash>` — paying a member
-- out of a till for money that never entered it. Refused at three points.
--
-- **It is not a second one.** One opening balance per savings account, by
-- unique index. A member's history before this system is one fact, not a
-- running total somebody can add to.
-- ===========================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. The account
-- ---------------------------------------------------------------------------

insert into public.ledger_accounts
  (code, name, account_type, normal_side, is_postable, description)
values
  ('3100', 'Opening Balance Equity', 'equity', 'credit', true,
   'Positions carried into these books from before they opened. Debited when a liability that already existed is recognised — a member''s savings balance from the previous register — and credited when an asset is. It is not owner capital: nobody contributed it and nobody may draw it. A balance here is the net of what the business took on at cutover.')
on conflict (code) do nothing;

-- ---------------------------------------------------------------------------
-- 2. The journal source type
--
-- Its own type, carrying every existing value across, for the two reasons
-- this chart always gives: `journal_entries_one_per_source` is unique on
-- (source_type, source_id), and every report that enumerates cash-affecting
-- events does so by naming the types it counts. A new type is therefore
-- absent from all of them, which is correct — this entry moves no cash — and
-- absent by construction rather than by eleven separate omissions.
-- ---------------------------------------------------------------------------

alter table public.journal_entries drop constraint journal_entries_source_valid;
alter table public.journal_entries add constraint journal_entries_source_valid
  check (
    source_type = any (array[
      'opening_balance', 'legacy_loan_opening', 'loan_restatement',
      'loan_disbursement', 'loan_repayment', 'payment_reversal',
      'penalty_charge', 'transfer', 'transfer_reversal', 'expense',
      'expense_reversal', 'other_income', 'other_income_reversal',
      'reconciliation_adjustment', 'adjustment',
      'membership_fee', 'membership_fee_reversal', 'savings_deposit',
      'savings_deposit_reversal', 'savings_withdrawal',
      'savings_withdrawal_reversal', 'benefit_payment',
      'benefit_payment_reversal', 'agency_transaction',
      'agency_transaction_reversal', 'agency_commission_settlement',
      'agency_payable_settlement', 'agency_payable_settlement_reversal',
      'agency_float_replenishment', 'agency_commission_settlement_reversal',
      'agency_commission_payout', 'agency_commission_payout_reversal',
      'agency_commission_recovery', 'agency_float_purchase',
      'agency_float_purchase_reversal', 'agency_float_sale',
      'agency_float_sale_reversal', 'agency_float_transfer',
      'agency_float_transfer_reversal', 'agency_cash_banking',
      'agency_cash_banking_reversal', 'bank_deposit',
      'bank_deposit_clearance', 'bank_deposit_return',
      'bank_deposit_clearance_reversal', 'capital_funding',
      'capital_funding_reversal',
      -- This migration.
      'membership_savings_opening'
    ])
  );

comment on constraint journal_entries_source_valid on public.journal_entries is
  'Every kind of business event that may write a journal. Each reversal is its own type, because journal_entries_one_per_source is unique on (source_type, source_id) and a contra entry reusing the original type would collide with it. membership_savings_opening has no reversal type because an opening balance cannot be reversed.';

-- ---------------------------------------------------------------------------
-- 3. The transaction kind
--
-- `signed_amount` is a stored generated column and PostgreSQL 16 cannot
-- alter the expression in place, so it is dropped and rebuilt. The column
-- moves to the end of the row; nothing reads this table positionally, and
-- `sum(signed_amount)` — which is every balance in the system — is unchanged
-- in meaning for every kind that already existed.
-- ---------------------------------------------------------------------------

alter table public.savings_transactions
  drop constraint savings_transaction_kind_valid;
alter table public.savings_transactions
  add constraint savings_transaction_kind_valid
    check (kind in ('deposit', 'withdrawal', 'deposit_reversal',
                    'withdrawal_reversal', 'opening_balance'));

-- ---------------------------------------------------------------------------
-- 3a. The three views that read `signed_amount`
--
-- A stored generated column cannot be redefined in place on PostgreSQL 16,
-- and three views depend on this one. They are dropped here and recreated
-- below, **verbatim from the live catalogue** rather than retyped from the
-- migrations that built them: each has been replaced more than once since,
-- and the catalogue is the only copy that is certainly what is running. Each
-- comes back with the same `security_invoker`, the same comment and the same
-- grant — including the revoke that takes back the default privileges the
-- Supabase shim hands every new object in `public`, without which a recreated
-- view would silently become readable, and writable, by `anon`. The only
-- thing that changes about any of them is that the column underneath now
-- knows one more kind.
-- ---------------------------------------------------------------------------

drop view public.savings_account_register;
drop view public.member_loan_eligibility;
drop view public.member_savings_balances;

alter table public.savings_transactions drop column signed_amount;
alter table public.savings_transactions
  add column signed_amount bigint generated always as (
    case kind
      when 'deposit' then amount
      when 'withdrawal_reversal' then amount
      when 'opening_balance' then amount
      else -amount
    end
  ) stored;

comment on column public.savings_transactions.signed_amount is
  'Generated from the kind. Deposits, withdrawal reversals and the carried-over opening balance add; withdrawals and deposit reversals subtract. Cannot be written, so the direction cannot be forged.';


-- ---------------------------------------------------------------------------
-- 3b. The views, back exactly as they were
-- ---------------------------------------------------------------------------
create view public.member_savings_balances with (security_invoker = true) as
SELECT a.id AS savings_account_id,
    a.account_number,
    a.membership_id,
    a.client_id,
    a.branch_id,
    a.status,
    a.opened_on,
    a.policy_version_id,
    COALESCE(sum(t.signed_amount), 0)::bigint AS balance,
    COALESCE(sum(t.amount) FILTER (WHERE t.kind = 'deposit'::text), 0)::bigint AS total_deposited,
    COALESCE(sum(t.amount) FILTER (WHERE t.kind = 'withdrawal'::text), 0)::bigint AS total_withdrawn,
    COALESCE(sum(t.amount) FILTER (WHERE t.kind = 'deposit_reversal'::text), 0)::bigint AS total_deposits_reversed,
    COALESCE(sum(t.amount) FILTER (WHERE t.kind = 'withdrawal_reversal'::text), 0)::bigint AS total_withdrawals_reversed,
    count(t.id) AS transaction_count,
    max(t.value_date) AS last_transaction_on
   FROM savings_accounts a
     LEFT JOIN savings_transactions t ON t.savings_account_id = a.id
  GROUP BY a.id, a.account_number, a.membership_id, a.client_id, a.branch_id, a.status, a.opened_on, a.policy_version_id;
comment on view public.member_savings_balances is
  'Polytos Phase 2. A savings account''s authoritative balance, computed from its transactions. There is no stored balance for this to disagree with.';
revoke all on public.member_savings_balances from anon, authenticated;
grant select on public.member_savings_balances to authenticated;
create view public.savings_account_register with (security_invoker = true) as
SELECT b.savings_account_id,
    b.account_number,
    b.membership_id,
    m.membership_number,
    m.status AS membership_status,
    b.client_id,
    c.client_number,
    c.full_name,
    c.phone,
    b.branch_id,
    br.name AS branch_name,
    b.status AS account_status,
    b.opened_on,
    b.balance,
    b.total_deposited,
    b.total_withdrawn,
    b.transaction_count,
    b.last_transaction_on,
    v.monthly_savings_minimum,
    v.savings_qualifying_months
   FROM member_savings_balances b
     JOIN savings_accounts a ON a.id = b.savings_account_id
     JOIN memberships m ON m.id = b.membership_id
     JOIN clients c ON c.id = b.client_id
     JOIN membership_policy_versions v ON v.id = b.policy_version_id
     LEFT JOIN branches br ON br.id = b.branch_id;
comment on view public.savings_account_register is
  'Polytos Phase 2. The savings register: an account, its member, its branch and its balance, as one read.';
revoke all on public.savings_account_register from anon, authenticated;
grant select on public.savings_account_register to authenticated;
create view public.member_loan_eligibility with (security_invoker = true) as
WITH savings AS (
         SELECT sa.id AS savings_account_id,
            sa.membership_id,
            sa.account_number,
            sa.status AS savings_account_status,
            COALESCE(sum(t.signed_amount), 0)::bigint AS balance
           FROM savings_accounts sa
             LEFT JOIN savings_transactions t ON t.savings_account_id = sa.id AND t.value_date <= business_date()
          GROUP BY sa.id, sa.membership_id, sa.account_number, sa.status
        ), qualifying AS (
         SELECT c.savings_account_id,
            count(*) FILTER (WHERE c.meets_minimum)::integer AS qualifying_months
           FROM member_savings_contributions c
          WHERE c.contribution_month <= date_trunc('month'::text, business_date()::timestamp with time zone)::date
          GROUP BY c.savings_account_id
        ), pending_out AS (
         SELECT r.savings_account_id,
            sum(r.amount)::bigint AS pending
           FROM savings_withdrawal_requests r
          WHERE r.status = ANY (ARRAY['pending'::text, 'approved'::text])
          GROUP BY r.savings_account_id
        ), obligations AS (
         SELECT l.client_id,
            count(*) FILTER (WHERE l.status = 'active'::text)::integer AS active_loan_count,
            count(*) FILTER (WHERE (l.status = ANY (ARRAY['approved'::text, 'active'::text])) AND l.membership_id IS NOT NULL)::integer AS member_loan_count,
            COALESCE(sum(b.principal_remaining) FILTER (WHERE l.status = 'active'::text), 0)::bigint AS outstanding_principal
           FROM loans l
             LEFT JOIN loan_balances b ON b.loan_id = l.id
          GROUP BY l.client_id
        )
 SELECT m.id AS membership_id,
    m.membership_number,
    m.client_id,
    m.branch_id,
    m.status AS membership_status,
    cl.full_name,
    cl.client_number,
    v.id AS policy_version_id,
    v.version AS policy_version,
    v.savings_qualifying_months AS months_required,
    v.qualifying_months_consecutive AS must_be_consecutive,
    v.savings_to_loan_multiplier_bps AS multiplier_bps,
    v.member_loan_interest_rate_bps AS interest_rate_bps,
    v.interest_basis,
    v.interest_method,
    v.member_loan_max_term_months AS max_term_months,
    v.member_loan_weekly_cadence_max_months AS weekly_cadence_max_months,
    policy_terms_permit(v.id, 'lending'::text) AS policy_lending_ready,
    membership_policy_allows(v.id, 'lending'::text) AS policy_lending_open,
    s.savings_account_id,
    s.account_number AS savings_account_number,
    s.savings_account_status,
    COALESCE(s.balance, 0::bigint) AS eligible_savings,
    COALESCE(q.qualifying_months, 0) AS qualifying_months,
        CASE
            WHEN v.savings_to_loan_multiplier_bps IS NULL THEN NULL::bigint
            WHEN s.savings_account_id IS NULL THEN NULL::bigint
            ELSE LEAST(GREATEST(COALESCE(s.balance, 0::bigint) - COALESCE(savings_pledged_amount(s.savings_account_id, business_date()), 0::bigint) - COALESCE(w.pending, 0::bigint), 0::bigint) * v.savings_to_loan_multiplier_bps / 10000, bs.max_loan_amount)
        END AS max_eligible_loan,
    COALESCE(savings_pledged_amount(s.savings_account_id, business_date()), 0::bigint) AS pledged_savings,
    COALESCE(w.pending, 0::bigint) AS pending_withdrawals,
    GREATEST(COALESCE(s.balance, 0::bigint) - COALESCE(savings_pledged_amount(s.savings_account_id, business_date()), 0::bigint) - COALESCE(w.pending, 0::bigint), 0::bigint) AS available_savings,
    COALESCE(o.active_loan_count, 0) AS active_loan_count,
    COALESCE(o.member_loan_count, 0) AS member_loan_count,
    COALESCE(o.outstanding_principal, 0::bigint) AS outstanding_principal,
    bs.max_active_loans_per_client AS active_loan_limit,
        CASE
            WHEN v.qualifying_months_consecutive IS NULL THEN false
            WHEN s.savings_account_id IS NULL THEN false
            WHEN v.qualifying_months_consecutive THEN COALESCE(q.qualifying_months, 0) >= v.savings_qualifying_months
            ELSE COALESCE(q.qualifying_months, 0) >= v.savings_qualifying_months
        END AS savings_months_met
   FROM memberships m
     JOIN clients cl ON cl.id = m.client_id
     JOIN membership_policy_versions v ON v.id = membership_governing_policy(m.id)
     CROSS JOIN business_settings bs
     LEFT JOIN savings s ON s.membership_id = m.id
     LEFT JOIN pending_out w ON w.savings_account_id = s.savings_account_id
     LEFT JOIN qualifying q ON q.savings_account_id = s.savings_account_id
     LEFT JOIN obligations o ON o.client_id = m.client_id
  WHERE (m.status = ANY (ARRAY['pending'::text, 'active'::text, 'suspended'::text])) AND bs.id = 1;
comment on view public.member_loan_eligibility is
  'Polytos Phase 3. One row per live membership: the savings evidence, the policy terms, and the ceiling their savings support — NULL while the savings-to-loan multiplier is undecided. The register the Member Loans dashboard and the eligibility panel read. security_invoker, so the policies beneath it filter the rows.';
revoke all on public.member_loan_eligibility from anon, authenticated;
grant select on public.member_loan_eligibility to authenticated;

-- An opening balance carries no payment method and no cash account, because
-- no money moved. Stated as a constraint so the rule survives any route to
-- the table, not only the function below.
alter table public.savings_transactions
  add constraint savings_transaction_opening_moves_no_cash
    check (
      kind <> 'opening_balance'
      or (payment_method is null and cash_account_id is null
          and external_reference is null and withdrawal_request_id is null)
    );

-- One per account. A member's position before this system is one fact.
create unique index savings_transactions_one_opening_per_account
  on public.savings_transactions (savings_account_id)
  where kind = 'opening_balance';

-- ---------------------------------------------------------------------------
-- 4. Only `open_member_savings_balance()` may write one
--
-- The same idiom `memberships_guard_transition` uses for a policy
-- re-acceptance: the function announces itself in a transaction-local
-- setting, and the trigger — which has no trusted-path exemption — refuses
-- the row to anybody who did not. A direct INSERT by the table owner, by
-- `service_role` or by a future migration lands here.
-- ---------------------------------------------------------------------------

create or replace function public.savings_transactions_guard_opening()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind <> 'opening_balance' then
    return new;
  end if;

  if coalesce(
       pg_catalog.current_setting('app.savings_opening_balance', true), ''
     ) <> new.savings_account_id::text then
    raise exception
      'A carried-over savings balance is written by open_member_savings_balance(), which is the only route that gets the accounting right. Record a deposit if the member is handing money over now.'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

comment on function public.savings_transactions_guard_opening() is
  'BEFORE INSERT on savings_transactions: an opening_balance row may only be written by open_member_savings_balance(), which announces the account it is opening in a transaction-local setting. Binds service_role and the table owner too.';

create trigger savings_transactions_guard_opening
  before insert on public.savings_transactions
  for each row execute function public.savings_transactions_guard_opening();

revoke all on function public.savings_transactions_guard_opening()
  from public, anon, authenticated;


-- ---------------------------------------------------------------------------
-- 5. The evidence travels with the row
--
-- Two columns rather than a table of its own, because unlike the carried-over
-- fee — which has no ledger entry and therefore needs somewhere of its own to
-- live — this *is* a subledger line, and the subledger is already append-only
-- and already audited. Required exactly when the kind requires them, so no
-- opening balance exists without the date it was held from and the place in
-- the previous register it came from.
-- ---------------------------------------------------------------------------

alter table public.savings_transactions
  add column opening_held_since date,
  add column opening_evidence_reference text;

alter table public.savings_transactions
  add constraint savings_transaction_opening_carries_evidence
    check (
      (kind = 'opening_balance')
      = (opening_held_since is not null and opening_evidence_reference is not null)
    );

alter table public.savings_transactions
  add constraint savings_transaction_opening_held_since_plausible
    check (
      opening_held_since is null
      or (opening_held_since >= '1990-01-01'::date
          and opening_held_since <= value_date)
    );

alter table public.savings_transactions
  add constraint savings_transaction_opening_evidence_length
    check (
      opening_evidence_reference is null
      or char_length(btrim(opening_evidence_reference)) between 2 and 200
    );

comment on column public.savings_transactions.opening_held_since is
  'On an opening_balance row: the date the previous register says the member had been saving since. Evidence about the past. It is NOT the value date — the business took the balance onto its own books on the value date, and the journal is dated then — and it does not start a qualification clock.';
comment on column public.savings_transactions.opening_evidence_reference is
  'On an opening_balance row: where the figure came from in the previous register — a page, a passbook number, a meeting minute. Required.';

-- ---------------------------------------------------------------------------
-- 6. `open_member_savings_balance()`
--
-- Owner-only, idempotent on its key, one per account, and the only writer of
-- an opening_balance row.
--
-- The journal is dated **today**, not `p_held_since`. The capital register
-- draws the same line and for the same reason: what the evidence says and
-- when the books recognised it are two different facts, and backdating a
-- journal would move a figure into a period that has already been reported.
-- ---------------------------------------------------------------------------

create or replace function public.open_member_savings_balance(
  p_membership_id uuid,
  p_amount bigint,
  p_held_since date,
  p_evidence_reference text,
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
  v_membership public.memberships;
  v_account    public.savings_accounts;
  v_existing   public.savings_transactions;
  v_actor      uuid;
  v_label      text;
  v_role       text := coalesce(nullif(pg_catalog.current_setting('role', true), 'none'), session_user::text);
  v_trusted    boolean;
  v_reference  text;
  v_txn_id     uuid;
  v_entry_id   uuid;
  v_date       date;
begin
  v_actor := public.current_profile_id();
  v_label := public.audit_actor_label();
  v_trusted := auth.uid() is null and (
    v_role = 'service_role' or (v_role = session_user and session_user = current_user)
  );

  if not v_trusted and
     (v_actor is null or not public.user_has_permission('membership:carry_over')) then
    raise exception
      'Carrying over a savings balance requires the membership:carry_over capability.'
      using errcode = '42501';
  end if;

  if p_idempotency_key is null then
    raise exception 'A carried-over savings balance requires a submission key.'
      using errcode = 'P0001';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('savings_txn_key:' || p_idempotency_key::text)
  );

  v_reference := nullif(pg_catalog.btrim(coalesce(p_evidence_reference, '')), '');

  select * into v_existing from public.savings_transactions
  where idempotency_key = p_idempotency_key;

  if found then
    if v_existing.kind <> 'opening_balance'
       or v_existing.membership_id is distinct from p_membership_id
       or v_existing.recorded_by is distinct from v_actor then
      raise exception 'This carried-over balance submission cannot be replayed.'
        using errcode = '42501';
    end if;

    if v_existing.amount is distinct from p_amount
       or v_existing.opening_held_since is distinct from p_held_since
       or v_existing.opening_evidence_reference is distinct from v_reference then
      raise exception
        'This savings balance was already carried over with different details. Check the member''s statement.'
        using errcode = 'P0001';
    end if;

    return v_existing.id;
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'A carried-over savings balance must be a positive amount.'
      using errcode = 'P0001';
  end if;

  if v_reference is null then
    raise exception
      'A carried-over savings balance needs the reference it came from in the previous register — a page, a passbook number or a meeting minute.'
      using errcode = 'P0001';
  end if;

  select * into v_membership from public.memberships
  where id = p_membership_id for no key update;

  if not found or not public.user_can_see_branch(v_membership.branch_id) then
    raise exception 'Choose a membership within your branch scope.' using errcode = '42501';
  end if;

  if v_membership.status not in ('active', 'suspended') then
    raise exception
      'Membership % is not live, so there is no savings account to carry a balance into.',
      v_membership.membership_number using errcode = 'P0001';
  end if;

  -- The savings gate. An opening balance is savings activity, and the gate is
  -- the business's answer to whether savings are open at all; a carried-over
  -- balance is not an exception to it, because the account it lands in does
  -- not exist while the gate is shut.
  if not public.membership_policy_allows(v_membership.policy_version_id, 'savings') then
    raise exception
      'Savings are not open under the membership policy in force, so a balance cannot be carried over.'
      using errcode = 'P0001';
  end if;

  select * into v_account from public.savings_accounts
  where membership_id = p_membership_id for update;

  if not found then
    raise exception
      'Membership % has no savings account. Open one before carrying a balance into it.',
      v_membership.membership_number using errcode = 'P0001';
  end if;

  if v_account.status <> 'active' then
    raise exception
      'Savings account % is not active, so a balance cannot be carried into it.',
      v_account.account_number using errcode = 'P0001';
  end if;

  -- Stated here so the refusal explains itself; the unique index refuses it
  -- again whatever route is taken.
  if exists (
    select 1 from public.savings_transactions
    where savings_account_id = v_account.id and kind = 'opening_balance'
  ) then
    raise exception
      'Savings account % already carries an opening balance. A member''s position before this system is one figure, not a running total.',
      v_account.account_number
      using errcode = '23505',
            constraint = 'savings_transactions_one_opening_per_account';
  end if;

  v_date := public.business_date();

  if p_held_since is null or p_held_since > v_date then
    raise exception
      'The date a carried-over balance was held from must be on or before today.'
      using errcode = 'P0001';
  end if;

  v_txn_id := pg_catalog.gen_random_uuid();

  -- --- The entry ---------------------------------------------------------
  --
  -- Dr 3100 Opening Balance Equity / Cr 2100 Member Savings. No cash leg and
  -- no income leg, which is the entry's whole reason for existing: the money
  -- arrived before these books opened, so the cash position is untouched, and
  -- a deposit was never income in the first place.
  v_entry_id := public.post_journal(
    v_account.branch_id,
    v_date,
    'Opening savings balance — ' || v_account.account_number
      || ', carried over from the previous register',
    'membership_savings_opening',
    v_txn_id,
    null,
    v_account.client_id,
    pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'account_id', public.ledger_account_by_code('3100'),
        'debit', p_amount, 'credit', 0,
        'memo', 'Savings held for this member before these books opened; no cash was received today'),
      pg_catalog.jsonb_build_object(
        'account_id', public.ledger_account_by_code('2100'),
        'debit', 0, 'credit', p_amount,
        'memo', 'Member savings carried over — ' || v_account.account_number)
    ),
    null, v_actor, v_label
  );

  -- The guard on the table admits the row only while this is set, and only
  -- for this account. `set_config(..., true)` is transaction-local, so it
  -- cannot leak into a later statement on the same connection.
  perform pg_catalog.set_config(
    'app.savings_opening_balance', v_account.id::text, true);

  insert into public.savings_transactions (
    id, savings_account_id, membership_id, client_id, branch_id,
    kind, amount, value_date, journal_entry_id,
    opening_held_since, opening_evidence_reference,
    idempotency_key, recorded_by, recorded_by_label, notes
  )
  values (
    v_txn_id, v_account.id, p_membership_id, v_account.client_id,
    v_account.branch_id,
    'opening_balance', p_amount, v_date, v_entry_id,
    p_held_since, v_reference,
    p_idempotency_key, v_actor, v_label,
    nullif(pg_catalog.btrim(coalesce(p_notes, '')), '')
  );

  perform pg_catalog.set_config('app.savings_opening_balance', '', true);

  return v_txn_id;
end;
$$;

comment on function public.open_member_savings_balance(uuid, bigint, date, text, uuid, text) is
  'Carries a member''s savings balance from the previous register onto these books: Dr 3100 Opening Balance Equity, Cr 2100 Member Savings. No cash leg, no income leg, no contribution and no qualifying month. Owner-only, one per account, never reversible. Idempotent on its key.';

revoke all on function public.open_member_savings_balance(uuid, bigint, date, text, uuid, text)
  from public, anon;
grant execute on function public.open_member_savings_balance(uuid, bigint, date, text, uuid, text)
  to authenticated;


-- ---------------------------------------------------------------------------
-- 7. A carried-over balance cannot be reversed
--
-- Every other line of this function is unchanged from the version this
-- migration found. The addition is one refusal, placed before the general
-- "that is itself a reversal" case so that the message is the true one.
-- ---------------------------------------------------------------------------

create or replace function public.reverse_savings_transaction(
  p_transaction_id uuid,
  p_reason text
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_original  public.savings_transactions;
  v_account   public.savings_accounts;
  v_actor     uuid;
  v_label     text;
  v_reason    text;
  v_kind      text;
  v_source    text;
  v_txn_id    uuid;
  v_entry_id  uuid;
  v_liability uuid;
  v_balance   bigint;
  v_date      date;
begin
  v_actor := public.current_profile_id();
  v_label := public.audit_actor_label();

  if v_actor is null and auth.uid() is not null then
    raise exception
      'A reversal must be made by a signed-in member of staff.'
      using errcode = 'P0001';
  end if;

  if auth.uid() is not null and not public.user_has_permission('savings:reverse') then
    raise exception 'Reversing a savings transaction requires the savings:reverse capability.'
      using errcode = 'P0001';
  end if;

  v_reason := nullif(pg_catalog.btrim(coalesce(p_reason, '')), '');

  if v_reason is null or char_length(v_reason) < 4 then
    raise exception 'A reversal must say why, in at least four characters.'
      using errcode = 'P0001';
  end if;

  select * into v_original
  from public.savings_transactions where id = p_transaction_id;

  if not found then
    raise exception 'No such savings transaction.' using errcode = 'P0001';
  end if;

  -- A carried-over opening balance is refused by name, before the general
  -- case, because the general case would call it a reversal and it is not
  -- one. The lesson is 20261213000100's, learned on the borrower side: the
  -- contra of an opening balance is Dr 2100 / Cr <branch cash>, which pays a
  -- member out of a till for money that never entered it, and it would
  -- succeed wherever the till could absorb it. There is no remedy being taken
  -- away here, because reversal was never a remedy for this row — it produced
  -- a wrong answer rather than a refused one.
  if v_original.kind = 'opening_balance' then
    raise exception
      'Transaction % is a savings balance carried over from the previous register. No cash was ever received for it, so reversing it would pay the member out of the till. Withdraw the membership if the figure was wrong; both records stay in the trail.',
      v_original.transaction_number using errcode = 'P0001';
  end if;

  if v_original.kind not in ('deposit', 'withdrawal') then
    raise exception
      'Transaction % is itself a reversal. Reversing a reversal would be a third entry saying nothing new.',
      v_original.transaction_number using errcode = 'P0001';
  end if;

  -- The lock, before the balance is read. A reversal of a deposit reduces the
  -- balance, so it races a concurrent withdrawal exactly as a withdrawal
  -- would.
  select * into v_account
  from public.savings_accounts
  where id = v_original.savings_account_id for update;

  -- Refused structurally by `savings_transactions_one_reversal_per_original`
  -- as well; stated here so the message explains itself rather than arriving
  -- as a constraint name.
  if exists (
    select 1 from public.savings_transactions
    where reverses_transaction_id = p_transaction_id
  ) then
    raise exception
      'Transaction % has already been reversed.', v_original.transaction_number
      using errcode = 'P0001';
  end if;

  v_kind := case v_original.kind
              when 'deposit' then 'deposit_reversal'
              else 'withdrawal_reversal'
            end;
  v_source := case v_original.kind
                when 'deposit' then 'savings_deposit_reversal'
                else 'savings_withdrawal_reversal'
              end;

  -- Reversing a deposit takes money back out of the member's savings. If it
  -- has already been withdrawn, there is nothing to take back, and the
  -- liability would go negative — the business would be recorded as owing a
  -- member less than nothing.
  if v_kind = 'deposit_reversal' then
    select coalesce(sum(signed_amount), 0)::bigint into v_balance
    from public.savings_transactions
    where savings_account_id = v_original.savings_account_id;

    if v_original.amount > v_balance then
      raise exception
        'Savings account % holds only % shillings, so a deposit of % cannot be reversed. Reverse the withdrawals that spent it first.',
        v_account.account_number, v_balance, v_original.amount
        using errcode = 'P0001';
    end if;
  end if;

  v_liability := public.ledger_account_by_code('2100');
  v_date := public.business_date();
  v_txn_id := pg_catalog.gen_random_uuid();

  -- Decision A. Reversing a deposit takes cash back out of the business.
  if v_kind = 'deposit_reversal' then
    perform public.release_or_assert_receipt_reversal(
      v_original.journal_entry_id, v_original.cash_account_id, v_original.amount);
  end if;

  -- The contra entry: every leg of the original, the other way round.
  v_entry_id := public.post_journal(
    v_original.branch_id,
    v_date,
    'Reversal of ' || v_original.transaction_number || ' — ' || v_reason,
    v_source,
    v_txn_id,
    null,
    v_original.client_id,
    case v_original.kind
      when 'deposit' then
        pg_catalog.jsonb_build_array(
          pg_catalog.jsonb_build_object(
            'account_id', v_liability, 'debit', v_original.amount, 'credit', 0,
            'memo', 'Deposit reversed — ' || v_original.transaction_number),
          pg_catalog.jsonb_build_object(
            'account_id', v_original.cash_account_id,
            'debit', 0, 'credit', v_original.amount,
            'memo', 'Deposit reversed'))
      else
        pg_catalog.jsonb_build_array(
          pg_catalog.jsonb_build_object(
            'account_id', v_original.cash_account_id,
            'debit', v_original.amount, 'credit', 0,
            'memo', 'Withdrawal reversed'),
          pg_catalog.jsonb_build_object(
            'account_id', v_liability, 'debit', 0, 'credit', v_original.amount,
            'memo', 'Withdrawal reversed — ' || v_original.transaction_number))
    end,
    null, v_actor, v_label
  );

  insert into public.savings_transactions (
    id, savings_account_id, membership_id, client_id, branch_id,
    kind, amount, payment_method, cash_account_id,
    idempotency_key, value_date, journal_entry_id,
    reverses_transaction_id, reversal_reason,
    recorded_by, recorded_by_label
  )
  values (
    v_txn_id, v_original.savings_account_id, v_original.membership_id,
    v_original.client_id, v_original.branch_id,
    v_kind, v_original.amount, v_original.payment_method,
    v_original.cash_account_id,
    -- The reversal's own key, derived from the original so a retried reversal
    -- of the same transaction replays rather than posting twice. Deriving it
    -- rather than taking it as a parameter means a caller cannot make two.
    public.savings_reversal_key(p_transaction_id),
    v_date, v_entry_id, p_transaction_id, v_reason, v_actor, v_label
  );

  return v_txn_id;
end;
$$;

comment on function public.reverse_savings_transaction(uuid, text) is
  'Reverses a posted savings deposit or withdrawal with a contra entry, leaving both in the trail. Refuses a reversal, and refuses a carried-over opening balance outright: no cash was received for one, so its contra would pay a member out of a till.';

revoke all on function public.reverse_savings_transaction(uuid, text) from public, anon;
grant execute on function public.reverse_savings_transaction(uuid, text) to authenticated;

commit;

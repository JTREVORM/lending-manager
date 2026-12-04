-- ===========================================================================
-- Phase 5, Decision A — a cash capital contribution is evidenced by an
-- internal voucher, not by a bank reference that does not exist
--
-- ## The defect this closes
--
-- `capital_fundings.evidence_reference` is `not null`, and
-- `capital_fundings_evidence_not_blank` requires it non-blank for every
-- evidence kind. `record_capital_funding()` refuses a blank one with a
-- message naming "the bank slip, the transfer, the cheque", and the form's
-- hint asks for "the number on the slip, transfer or cheque".
--
-- An owner who walks in and puts 20,000,000 in notes on the table has no
-- bank slip, no transfer and no cheque. The system asked for a number that
-- does not exist, so the only way to open the books was to invent one — and
-- an invented bank reference in a financial record is worse than no record
-- at all, because the next person to read it believes there is a bank
-- document to check it against.
--
-- ## What this migration does *not* do
--
-- It does not weaken `capital_fundings_evidence_not_blank`. That constraint
-- survives this migration untouched, and every capital funding still carries
-- a non-blank reference. The client's limit on Decision A is explicit — *"do
-- not weaken evidence requirements for transactions that genuinely require
-- external references"* — and the way to honour it is not to make the
-- reference optional for cash. It is to give cash a reference of its own:
-- an internal capital voucher, issued by this system, numbered from the same
-- counter every other document in POLYTOS is numbered from, and plainly not
-- a bank reference.
--
-- So a bank transfer, a cheque, a mobile money transfer and anything
-- recorded as "other" are all exactly as strict after this migration as
-- before it. Nothing about them changes.
--
-- ## What an internal voucher is, and why it is not a second table
--
-- Everything the client requires a voucher to carry — a unique reference,
-- the amount, the contributor, the date, the recording officer, the
-- destination cash account, a supporting description, independent
-- verification and a permanent audit history — is already a column on
-- `capital_fundings`, or already a property of it. The voucher is therefore
-- *the capital funding record itself*, identified by a voucher reference,
-- rather than a second document in a second table.
--
-- A separate voucher table would be a second source of truth for the same
-- money: two rows that can disagree about the amount, the contributor or the
-- date, with nothing in the schema to say which one the ledger believes. The
-- audit trail is stronger for the voucher being the record.
--
-- ## The four things this migration adds
--
--   1. A new evidence kind, `internal_voucher`.
--   2. A `capital_voucher` reference scope, so a voucher number comes from
--      `next_reference()` like every other document number: `CV2600001`.
--   3. Three constraints that make a voucher *harder* to abuse than a bank
--      reference, not easier:
--        - a voucher number is unique, so the same voucher cannot be
--          recorded twice under two fundings;
--        - a voucher must carry a description, because that description is
--          the only narrative evidence there is;
--        - a voucher's money must land in cash at hand, never in a bank
--          account — if it reached the bank there is a bank record, and the
--          voucher route is not a way round producing it.
--   4. `record_capital_funding()`, replaced so that a voucher reference may
--      be left blank and is then generated. Its signature is unchanged, so
--      no caller and no security baseline entry moves.
--
-- ## Idempotency
--
-- A voucher number is drawn *after* the idempotent replay return, inside the
-- advisory lock the function already takes on the receipt key. A retry of the
-- same submission therefore returns the funding already recorded and draws
-- no second number: one submission, one funding, one voucher, however many
-- times the operator presses the button.
--
-- Forward-only. No historical migration is edited. No production database is
-- contacted.
-- ===========================================================================


-- ---------------------------------------------------------------------------
-- 1. The evidence vocabulary learns the internal voucher
--
-- Dropped and re-added rather than altered, because PostgreSQL has no
-- "widen this CHECK" and the alternative — a second constraint of the same
-- intent — leaves two places to read when somebody asks what evidence this
-- system accepts.
-- ---------------------------------------------------------------------------

alter table public.capital_fundings
  drop constraint capital_fundings_evidence_kind_valid;

alter table public.capital_fundings
  add constraint capital_fundings_evidence_kind_valid
  check (evidence_kind in ('bank_transfer', 'cash_deposit', 'cheque',
                           'mobile_money', 'internal_voucher', 'other'));

comment on column public.capital_fundings.evidence_kind is
  'Phase 5, Decision A. What the evidence is. bank_transfer, cash_deposit (cash paid in over a bank counter, which produces a deposit slip), cheque, mobile_money and other are external documents and must carry the reference printed on them. internal_voucher is the one internal document: cash handed to the business in person, for which POLYTOS issues the voucher number itself. The reference column is never blank for any of them.';

comment on column public.capital_fundings.evidence_reference is
  'Phase 5, Decision A. The reference on the evidence. For an external kind that is the number printed on the bank slip, transfer, cheque or mobile money receipt, and it is the operator''s to supply. For internal_voucher it is the voucher number — CV2600001 — which record_capital_funding() generates when the operator leaves it blank, and which is unique across every voucher ever issued. Never blank, never a fabricated bank reference.';


-- ---------------------------------------------------------------------------
-- 2. Voucher numbers come from the house counter
--
-- `next_reference('capital_voucher')` yields `CV` + the two-digit business
-- year + a zero-padded sequence, serialised by the row lock inside that
-- function, exactly as `CF`, `JV`, `BD` and the other twenty-four are.
-- ---------------------------------------------------------------------------

insert into public.reference_formats (scope, prefix, padding, description)
values
  ('capital_voucher', 'CV', 5,
   'Internal capital vouchers for cash contributed in person, e.g. CV2600001')
on conflict (scope) do nothing;


-- ---------------------------------------------------------------------------
-- 3. The three constraints that keep a voucher auditable
-- ---------------------------------------------------------------------------

-- 3a. A voucher number identifies one contribution and one only. Partial,
-- because external references are not unique and were never meant to be: two
-- genuine bank transfers can legitimately quote the same statement line.
create unique index capital_fundings_voucher_reference_unique
  on public.capital_fundings (evidence_reference)
  where evidence_kind = 'internal_voucher';

comment on index public.capital_fundings_voucher_reference_unique is
  'Phase 5, Decision A. A capital voucher number is unique across the business. Covers rejected and reversed vouchers too: a voucher number is never reused, so the register always answers "which contribution was CV2600001" with exactly one row.';

-- 3b. A voucher must say what happened. An external kind points at a document
-- somebody else produced; a voucher points at nothing but itself, so the
-- description is the evidence and cannot be optional.
alter table public.capital_fundings
  add constraint capital_fundings_voucher_has_description
  check (evidence_kind <> 'internal_voucher'
         or (description is not null and btrim(description) <> ''));

-- 3c. A voucher evidences cash received in person, so the money is in the
-- till. If it reached a bank account there is a bank record of it, and the
-- voucher route is not a way of avoiding having to produce one.
--
-- This one cannot be a CHECK: it depends on the destination account's
-- `cash_kind`, which lives in another table, and a CHECK may not read one. It
-- is enforced in `capital_funding_accounts_guard()` in §4 below — a trigger,
-- which is where the rest of the destination rules already are, and which
-- holds however the row arrives.


-- ---------------------------------------------------------------------------
-- 4. The accounts guard learns where voucher money is allowed to land
--
-- `create or replace` of the existing trigger function. Everything it already
-- refused it still refuses, in the same words; one rule is added at the end
-- of the destination checks.
-- ---------------------------------------------------------------------------

create or replace function public.capital_funding_accounts_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  d record;
  c record;
begin
  select la.account_type, la.cash_kind, la.branch_id, la.is_postable, la.status, la.name, la.code
    into d
  from public.ledger_accounts la where la.id = new.destination_account_id;

  if d is null then
    raise exception 'That destination account does not exist.' using errcode = 'P0001';
  end if;

  -- Capital arrives as money, into somewhere money is held. Not into a
  -- receivable, not into float: `cash_at_hand` or `bank`.
  if d.account_type <> 'asset'
     or d.cash_kind is null
     or d.cash_kind not in ('cash_at_hand', 'bank') then
    raise exception
      'Capital arrives as money, so it must land in a cash or bank account. % is not one.',
      d.name
      using errcode = 'P0001';
  end if;

  if not d.is_postable or d.status <> 'active' then
    raise exception '% is not active and postable.', d.name using errcode = 'P0001';
  end if;

  if d.branch_id is distinct from new.branch_id then
    raise exception
      '% belongs to a different branch than the funding claiming it.', d.name
      using errcode = 'P0001';
  end if;

  -- Phase 5, Decision A. An internal voucher is evidence that cash was handed
  -- over in person, and the place that cash then is, is the till. Money that
  -- reached a bank account has a bank record, and the voucher route exists to
  -- stop a fabricated bank reference, not to replace a real one.
  if new.evidence_kind = 'internal_voucher' and d.cash_kind <> 'cash_at_hand' then
    raise exception
      'An internal capital voucher records cash handed over in person, so it must land in a cash account. % is a bank account — record the bank''s own transfer or deposit reference instead.',
      d.name
      using errcode = 'P0001';
  end if;

  select la.account_type, la.is_postable, la.status, la.name, la.code into c
  from public.ledger_accounts la where la.id = new.capital_account_id;

  if c is null then
    raise exception 'That capital account does not exist.' using errcode = 'P0001';
  end if;

  if not c.is_postable or c.status <> 'active' then
    raise exception '% is not active and postable.', c.name using errcode = 'P0001';
  end if;

  if new.funding_kind = 'equity' then
    if c.account_type <> 'equity' or c.code not like '3%' then
      raise exception
        'A contribution of the owner''s own money is equity, so it credits the 3000 series. % is not an equity account.',
        c.name
        using errcode = 'P0001';
    end if;
  else
    if c.account_type <> 'liability' or c.code not like '23%' then
      raise exception
        'Borrowed money is repayable, so it credits a 2300-series borrowing. % is not one — 2100 is money members own and 2200 is the customer''s money in transit, and neither is a loan to the business.',
        c.name
        using errcode = 'P0001';
    end if;
  end if;

  return new;
end;
$$;

comment on function public.capital_funding_accounts_guard() is
  'Operational task 3, extended by Phase 5 Decision A. Holds a capital funding to its own kind: equity credits a postable 3000-series equity account, a borrowing credits a postable 2300-series liability, and the money lands in a branch-matched, postable cash or bank account. A funding evidenced by an internal voucher must land in cash at hand specifically, because a voucher evidences cash received in person and money that reached a bank has a bank record of its own. A trigger, so no route can post capital into the wrong half of the balance sheet or bank money on an internal document.';

revoke all on function public.capital_funding_accounts_guard()
  from public, anon, authenticated;


-- ---------------------------------------------------------------------------
-- 5. `record_capital_funding()` issues the voucher
--
-- Signature unchanged — twelve parameters, same names, same types, same
-- order — so every caller, every grant and the security baseline entry stay
-- as they are. What changes is what a blank `p_evidence_reference` means:
--
--   external kind         still refused, in the same words as before
--   internal_voucher      a voucher number is generated
--
-- An operator who keeps a paper voucher book may type their own number
-- instead, and it is honoured; the uniqueness index and the explicit check
-- below refuse a number already issued, with a message that says which
-- contribution holds it.
-- ---------------------------------------------------------------------------

create or replace function public.record_capital_funding(
  p_funding_kind           text,
  p_amount                 bigint,
  p_destination_account_id uuid,
  p_capital_account_id     uuid,
  p_funder_name            text,
  p_funded_on              date,
  p_evidence_kind          text,
  p_evidence_reference     text,
  p_idempotency_key        uuid,
  p_interest_rate_bps      integer default null,
  p_repayment_due_on       date default null,
  p_description            text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor     uuid;
  v_label     text;
  v_id        uuid;
  v_branch    uuid;
  v_kind      text;
  v_reference text;
  v_note      text;
  v_clash     text;
begin
  v_actor := public.capital_funding_actor('capital:record');
  v_label := public.audit_actor_label();

  if p_idempotency_key is null then
    raise exception 'A capital funding needs a receipt key.' using errcode = 'P0001';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('capital_funding_key:' || p_idempotency_key::text));

  -- Authorisation above the replay return (ADR-056): the branch is checked
  -- before an existing row is handed back.
  select a.branch_id into v_branch
  from public.ledger_accounts a where a.id = p_destination_account_id;

  if v_branch is null then
    raise exception
      'Capital must land in a branch-held cash or bank account, and that account does not exist.'
      using errcode = 'P0001';
  end if;

  if not public.user_can_see_branch(v_branch) then
    raise exception 'That branch is not available to you.' using errcode = '42501';
  end if;

  -- The replay return, before any number is drawn. A second press of the
  -- button hands back the funding already recorded and issues no second
  -- voucher.
  select f.id into v_id
  from public.capital_fundings f where f.idempotency_key = p_idempotency_key;
  if v_id is not null then
    return v_id;
  end if;

  if p_funding_kind is null or p_funding_kind not in ('equity', 'borrowing') then
    raise exception
      'Capital is either the owner''s own money (equity) or money the business borrowed (borrowing). % is neither.',
      coalesce(p_funding_kind, 'nothing')
      using errcode = 'P0001';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'Capital must be a positive number of shillings.' using errcode = 'P0001';
  end if;

  if nullif(pg_catalog.btrim(coalesce(p_funder_name, '')), '') is null then
    raise exception
      'Record who provided this money. Capital from nobody is evidence of nothing, and a borrowing with no lender cannot be repaid.'
      using errcode = 'P0001';
  end if;

  v_kind := coalesce(nullif(pg_catalog.btrim(coalesce(p_evidence_kind, '')), ''), 'other');
  v_reference := nullif(pg_catalog.btrim(coalesce(p_evidence_reference, '')), '');
  v_note := nullif(pg_catalog.btrim(coalesce(p_description, '')), '');

  if v_kind = 'internal_voucher' then
    -- Phase 5, Decision A. The one kind with no external document. The
    -- description is the evidence here, so it is required rather than
    -- optional — this is a stricter demand than any external kind faces, not
    -- a looser one.
    if v_note is null then
      raise exception
        'An internal capital voucher is the only evidence this contribution will ever have, so describe it: who handed the cash over, where, and who witnessed it.'
        using errcode = 'P0001';
    end if;

    if v_reference is null then
      -- Generated, and plainly internal: CV2600001 is not a bank reference
      -- and cannot be mistaken for one.
      v_reference := public.next_reference('capital_voucher');
    else
      select f.funding_number into v_clash
      from public.capital_fundings f
      where f.evidence_kind = 'internal_voucher'
        and f.evidence_reference = v_reference;

      if v_clash is not null then
        raise exception
          'Voucher % has already been used, by capital funding %. Each voucher number records one contribution. Leave the voucher number blank and POLYTOS will issue the next one.',
          v_reference, v_clash
          using errcode = 'P0001';
      end if;
    end if;
  elsif v_reference is null then
    raise exception
      'Record the reference of the evidence — the bank slip, the transfer, the cheque. It is what the second officer checks against. If this was cash handed over in person, record it as an internal capital voucher instead.'
      using errcode = 'P0001';
  end if;

  if p_funded_on is null then
    raise exception 'Record the date the evidence bears.' using errcode = 'P0001';
  end if;

  if p_funded_on > public.business_date() then
    raise exception
      'That evidence is dated % , which is in the future. Capital cannot be recorded before it arrives.',
      p_funded_on
      using errcode = 'P0001';
  end if;

  if p_funding_kind = 'equity'
     and (p_interest_rate_bps is not null or p_repayment_due_on is not null) then
    raise exception
      'A contribution of the owner''s own money is not repayable and carries no interest. Record it as a borrowing if it is a loan to the business.'
      using errcode = 'P0001';
  end if;

  insert into public.capital_fundings (
    branch_id, funding_kind, amount,
    destination_account_id, capital_account_id,
    funder_name, interest_rate_bps, repayment_due_on,
    funded_on, evidence_kind, evidence_reference, description,
    status, recorded_by, recorded_by_label, idempotency_key
  )
  values (
    v_branch, p_funding_kind, p_amount,
    p_destination_account_id, p_capital_account_id,
    pg_catalog.btrim(p_funder_name), p_interest_rate_bps, p_repayment_due_on,
    p_funded_on, v_kind, v_reference, v_note,
    'submitted', v_actor, coalesce(v_label, 'system'), p_idempotency_key
  )
  returning id into v_id;

  perform public.record_audit_event(
    'capital_funding.recorded', 'capital_funding', v_id::text, null,
    pg_catalog.jsonb_build_object(
      'status', 'submitted', 'funding_kind', p_funding_kind, 'amount', p_amount),
    pg_catalog.jsonb_build_object(
      'destination_account_id', p_destination_account_id,
      'capital_account_id', p_capital_account_id,
      'funder_name', pg_catalog.btrim(p_funder_name),
      'evidence_kind', v_kind,
      'evidence_reference', v_reference,
      -- Phase 5, Decision A. Whether POLYTOS issued this voucher number or
      -- the operator supplied one from a paper book is itself an audit fact.
      'voucher_issued_by_system',
        v_kind = 'internal_voucher'
          and nullif(pg_catalog.btrim(coalesce(p_evidence_reference, '')), '') is null,
      'funded_on', p_funded_on),
    null);

  return v_id;
end;
$$;

comment on function public.record_capital_funding(
  text, bigint, uuid, uuid, text, date, text, text, uuid, integer, date, text) is
  'Operational task 3, extended by Phase 5 Decision A. Records that capital has been introduced, with its evidence. Posts nothing: the journal is written by verify_capital_funding(), run by somebody else. Requires capital:record. Idempotent on the receipt key, and the replay return comes before any voucher number is drawn, so a retried submission records one funding and issues one voucher. An external evidence kind must carry its own reference, exactly as before. evidence_kind internal_voucher may leave the reference blank and is then issued a unique CV number, must carry a description, and must land in a cash account — the voucher route removes the need to fabricate a bank reference and does not remove the need to produce a real one.';

revoke all on function public.record_capital_funding(
  text, bigint, uuid, uuid, text, date, text, text, uuid, integer, date, text)
  from public, anon;
grant execute on function public.record_capital_funding(
  text, bigint, uuid, uuid, text, date, text, text, uuid, integer, date, text)
  to authenticated;


-- ---------------------------------------------------------------------------
-- 6. What the register shows
--
-- `capital_funding_register` already selects `evidence_kind` and
-- `evidence_reference`, so a voucher appears in it with no change. The view
-- is left exactly as it is.
-- ---------------------------------------------------------------------------

do $$
declare
  v_kinds  int;
  v_scope  int;
begin
  select count(*) into v_scope
  from public.reference_formats where scope = 'capital_voucher';

  select count(*) into v_kinds
  from pg_catalog.pg_constraint
  where conname = 'capital_fundings_voucher_has_description';

  raise notice
    'Phase 5 Decision A installed. capital_voucher reference scope: %. Voucher description constraint: %. Evidence requirements for bank transfers, cheques, mobile money and cash deposits are unchanged.',
    v_scope, v_kinds;
end;
$$;

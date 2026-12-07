-- ===========================================================================
-- Phase 7, §11.21 — a retired payment method takes no new money
--
-- ## The defect this closes
--
-- `20261204170000` made the payment method a row in `payment_channels` and
-- gave the Owner `set_payment_channel_active` to retire one. The five payment
-- tables carry a foreign key to that register, so a method must *exist*. But
-- existing is not the same as being offered, and nothing anywhere checked the
-- difference: a retired method stayed selectable on every payment form, and a
-- payment recorded through it was accepted by the database without complaint.
--
-- Found by browser acceptance, not by a test of this schema — which is the
-- case for §11 of the authorization requiring browsers. The database had
-- every constraint the phase specified and the registry behaved exactly as
-- its own tests said. What no SQL test asked was whether a cashier could
-- still choose a method the Owner had withdrawn, and the answer was yes.
--
-- §11.21 is explicit: "deactivation prevents new transactions". §8 is equally
-- explicit that it must not do so by touching history: "inactive providers
-- remain in historical reports", and a receipt already written must keep
-- naming the method that took the money.
--
-- ## Why this is an INSERT trigger and not a CHECK
--
-- A CHECK cannot read another table, and the rule is about another table's
-- current state. It also must not re-run on rows that already exist: a
-- `CHECK` is revalidated on every UPDATE, so retiring a method would make
-- every past payment through it unupdatable — and `status = 'reversed'` is an
-- UPDATE. That is the opposite of §8.
--
-- So: AFTER INSERT, per row, on the five tables. Four of them reverse a
-- payment by updating it, which this never sees. The fifth,
-- `savings_transactions`, reverses by *inserting* a contra row that cites the
-- original's method — and that insert is allowed through, because refusing it
-- would mean a deposit taken through a since-retired method could never be
-- corrected. Retiring a method stops new business; it does not trap a
-- mistake.
--
-- AFTER rather than BEFORE so that every other constraint on the row — the
-- reference-shape rules, the amount rules, the foreign keys — reports in its
-- own words first. A BEFORE trigger would pre-empt them and answer "that
-- method is retired" to a row that was also missing its reference.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. The guard
-- ---------------------------------------------------------------------------

create or replace function public.assert_payment_channel_offered()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_active boolean;
  v_name   text;
begin
  -- A reversal cites the method the original payment used, whatever has
  -- happened to that method since. `savings_transactions` is the only one of
  -- the five that reverses by inserting; the column does not exist on the
  -- others, so this is read from the row dynamically rather than named.
  if to_jsonb(new) ? 'reverses_transaction_id'
     and (to_jsonb(new) ->> 'reverses_transaction_id') is not null then
    return null;
  end if;

  select c.is_active, c.name
    into v_active, v_name
    from public.payment_channels c
   where c.code = new.payment_method;

  -- Absent is the foreign key's business, not this function's. Returning
  -- quietly leaves the FK to say "that method is not registered", which is a
  -- different sentence and a more useful one.
  if v_active is null then
    return null;
  end if;

  if not v_active then
    raise exception
      '% is retired and takes no new payments. An authorized user can bring it back on the finance settings screen, or choose a method that is still offered. Every payment already recorded through it is unaffected.',
      coalesce(v_name, new.payment_method)
      using errcode = 'P0001';
  end if;

  return null;
end;
$$;

comment on function public.assert_payment_channel_offered() is
  'Phase 7 §11.21: refuses a new payment through a retired channel, and lets a reversal of an old one through. Historical rows are never revalidated.';

revoke all on function public.assert_payment_channel_offered()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. The five tables
-- ---------------------------------------------------------------------------
-- Written out rather than looped, so the triggers are greppable and a sixth
-- payment table added later does not silently inherit or silently miss the
-- rule: whoever adds it has to decide, which is the point.

drop trigger if exists loan_payments_channel_offered on public.loan_payments;
create trigger loan_payments_channel_offered
  after insert on public.loan_payments
  for each row execute function public.assert_payment_channel_offered();

drop trigger if exists savings_transactions_channel_offered
  on public.savings_transactions;
create trigger savings_transactions_channel_offered
  after insert on public.savings_transactions
  for each row execute function public.assert_payment_channel_offered();

drop trigger if exists membership_fee_receipts_channel_offered
  on public.membership_fee_receipts;
create trigger membership_fee_receipts_channel_offered
  after insert on public.membership_fee_receipts
  for each row execute function public.assert_payment_channel_offered();

drop trigger if exists benefit_payments_channel_offered on public.benefit_payments;
create trigger benefit_payments_channel_offered
  after insert on public.benefit_payments
  for each row execute function public.assert_payment_channel_offered();

drop trigger if exists meeting_fine_payments_channel_offered
  on public.meeting_fine_payments;
create trigger meeting_fine_payments_channel_offered
  after insert on public.meeting_fine_payments
  for each row execute function public.assert_payment_channel_offered();

-- ---------------------------------------------------------------------------
-- 3. What this migration claims
-- ---------------------------------------------------------------------------

do $$
declare
  v_tables text[] := array['loan_payments', 'savings_transactions',
                           'membership_fee_receipts', 'benefit_payments',
                           'meeting_fine_payments'];
  v_count  integer;
begin
  -- (a) Every table with a foreign key to the register carries the trigger.
  select count(*) into v_count
    from pg_catalog.pg_trigger t
    join pg_catalog.pg_class c on c.oid = t.tgrelid
    join pg_catalog.pg_proc p on p.oid = t.tgfoid
   where not t.tgisinternal
     and p.proname = 'assert_payment_channel_offered'
     and c.relname = any (v_tables);

  if v_count <> array_length(v_tables, 1) then
    raise exception
      'Expected % channel-offered triggers, found %.',
      array_length(v_tables, 1), v_count;
  end if;

  -- (b) And no table has one the register does not reference, which would
  --     mean the list above and the foreign keys had drifted apart.
  select count(*) into v_count
    from pg_catalog.pg_constraint k
    join pg_catalog.pg_class r on r.oid = k.confrelid
   where k.contype = 'f'
     and r.relname = 'payment_channels'
     and k.conrelid::regclass::text <> 'public.finance_low_balance_thresholds';

  if v_count <> array_length(v_tables, 1) then
    raise exception
      'There are % foreign keys to payment_channels but % triggers.',
      v_count, array_length(v_tables, 1);
  end if;

  -- (c) Every one fires AFTER INSERT, per row, and on nothing else. An
  --     UPDATE in the list would mean retiring a method had frozen its own
  --     history, which §8 forbids; a BEFORE would pre-empt the row's other
  --     constraints and answer the wrong complaint.
  --
  --     `tgtype` is a bitmask: 1 ROW, 2 BEFORE, 4 INSERT, 8 DELETE,
  --     16 UPDATE, 32 TRUNCATE, 64 INSTEAD OF. So an AFTER INSERT row trigger
  --     is exactly 5 — row and insert, with BEFORE clear.
  select count(*) into v_count
    from pg_catalog.pg_trigger t
    join pg_catalog.pg_proc p on p.oid = t.tgfoid
   where not t.tgisinternal
     and p.proname = 'assert_payment_channel_offered'
     and t.tgtype = 5;

  if v_count <> array_length(v_tables, 1) then
    raise exception
      'Only % of the % triggers are AFTER INSERT per row.',
      v_count, array_length(v_tables, 1);
  end if;

  -- (d) No channel is retired in a database that has payments through it and
  --     no way to read them. A sanity read rather than a rule: it must not
  --     raise, and it proves the register and the payments still join.
  perform 1
    from public.loan_payments p
    join public.payment_channels c on c.code = p.payment_method
   limit 1;

  raise notice 'Phase 7 §11.21: a retired payment method takes no new money.';
end;
$$;

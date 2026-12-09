-- ===========================================================================
-- The sole authorized officer may complete a capital entry
--
-- ## The blocker this closes
--
-- POLYTOS is run by one Owner. `capital:verify` and `capital:reverse` are the
-- Owner's alone, and `verify_capital_funding()`, `reject_capital_funding()`
-- and `reverse_capital_funding()` each refused the officer who made the entry
-- with SQLSTATE `SD001`. In a business with one Owner that is not a
-- maker-checker control, it is a closed door:
--
--   * The Owner records capital and nobody can verify or reject it, so the
--     opening capital of the business can never reach the ledger.
--   * A posted entry is always verified by the only holder of
--     `capital:reverse`, so no capital entry can ever be corrected.
--
-- ## The rule now
--
-- Self-approval is refused **while somebody else could do it**, and allowed
-- when nobody else could:
--
--   * Another active profile holds the capability → `SD001`, exactly as
--     before. Maker-checker is untouched for every business that can staff
--     it.
--   * The actor is the only active holder of the capability → the action
--     proceeds, and the row and the audit event record that it was taken by
--     the sole authorized officer.
--
-- So capital recorded by a Manager still needs the Owner (the Manager holds
-- `capital:record` and not `capital:verify`, so nothing here lets them post
-- their own entry), and capital recorded by the Owner of a one-Owner business
-- can be checked and posted by that Owner.
--
-- ## Why two columns and not a relaxed CHECK
--
-- `capital_fundings_verifier_not_recorder`,
-- `capital_fundings_rejecter_not_recorder` and
-- `capital_fundings_reverser_not_verifier` stay, under the same names, and
-- still refuse a self-action by default. What permits one is a column the
-- function sets, after it has established in the same transaction that there
-- is no other officer. A CHECK cannot ask "is there anybody else" — that is a
-- question about other tables — so the column is how the function's finding
-- is carried into the constraint. Direct writes remain impossible either way:
-- `authenticated` holds `select` on the table and nothing more.
--
-- Nothing is widened: no role gains a permission, no RLS policy changes, the
-- posting is the same two lines, the idempotency key still makes a replay
-- return the first entry, and every audit event still names its actor.
--
-- Forward-only. No historical migration is edited. No production data is
-- read or written.
-- ===========================================================================


-- ---------------------------------------------------------------------------
-- 1. "Is there anybody else?"
--
-- The same question `countOtherCapitalVerifiers()` asks in `lib/data/finance.ts`
-- so the screen and the database agree: distinct *active* profiles holding a
-- role that carries the capability, excluding the actor. Permissions reach a
-- profile only through roles — `user_has_permission()` joins exactly these two
-- tables — so this is the whole population.
-- ---------------------------------------------------------------------------

create or replace function public.capital_sole_authorized_officer(
  p_profile    uuid,
  p_capability text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_profile is not null
     and not exists (
       select 1
         from public.user_roles ur
         join public.profiles pr on pr.id = ur.profile_id
         join public.role_permissions rp on rp.role_key = ur.role_key
        where rp.permission_key = p_capability
          and pr.status = 'active'
          and pr.id <> p_profile
     );
$$;

comment on function public.capital_sole_authorized_officer(uuid, text) is
  'True when p_profile is the only active member of staff holding p_capability, so no second officer exists to check their work. The capital functions use it to decide whether a self-action is a breach of the separation of duties (somebody else could have done it) or the only way the business can act at all.';

-- No grant to `authenticated`. The three capital functions are SECURITY
-- DEFINER and call it from inside themselves, which needs no privilege of the
-- caller's, and the screen asks the same question through `role_permissions`
-- and `user_roles` under its own RLS. Granting it would put a function that
-- reads every member of staff's roles on the client's surface for nothing;
-- `tests/db/security.test.ts` holds the list of what `authenticated` may
-- execute and is the reason this is said out loud.
revoke all on function public.capital_sole_authorized_officer(uuid, text)
  from public, anon, authenticated;


-- ---------------------------------------------------------------------------
-- 2. The two markers, and the three constraints restated around them
-- ---------------------------------------------------------------------------

alter table public.capital_fundings
  add column if not exists sole_officer_checked  boolean not null default false,
  add column if not exists sole_officer_reversed boolean not null default false;

comment on column public.capital_fundings.sole_officer_checked is
  'True when the officer who recorded this funding also verified or rejected it, because they were the only active holder of capital:verify. False on every entry checked by a second officer. Set by verify_capital_funding() / reject_capital_funding() only, after each has established that no other officer exists.';

comment on column public.capital_fundings.sole_officer_reversed is
  'True when the officer who verified this funding also reversed it, because they were the only active holder of capital:reverse. Set by reverse_capital_funding() only, on the same finding.';

alter table public.capital_fundings
  drop constraint capital_fundings_verifier_not_recorder,
  drop constraint capital_fundings_rejecter_not_recorder,
  drop constraint capital_fundings_reverser_not_verifier;

alter table public.capital_fundings
  add constraint capital_fundings_verifier_not_recorder
    check (verified_by is null
           or recorded_by is null
           or verified_by <> recorded_by
           or sole_officer_checked),
  add constraint capital_fundings_rejecter_not_recorder
    check (rejected_by is null
           or recorded_by is null
           or rejected_by <> recorded_by
           or sole_officer_checked),
  add constraint capital_fundings_reverser_not_verifier
    check (reversed_by is null
           or verified_by is null
           or reversed_by <> verified_by
           or sole_officer_reversed);


-- ---------------------------------------------------------------------------
-- 3. The write-once guard learns about the two markers
--
-- They describe how an approval was reached, so once an approval has been
-- recorded they are as fixed as the approval itself. Added to the existing
-- "a verification, once recorded, cannot be edited" rule rather than to the
-- "what this funding is" rule, because they are not part of the claim.
-- ---------------------------------------------------------------------------

create or replace function public.capital_fundings_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.funding_number <> old.funding_number
     or new.branch_id <> old.branch_id
     or new.funding_kind <> old.funding_kind
     or new.amount <> old.amount
     or new.destination_account_id <> old.destination_account_id
     or new.capital_account_id <> old.capital_account_id
     or new.funded_on <> old.funded_on
     or new.idempotency_key <> old.idempotency_key
     or new.recorded_by is distinct from old.recorded_by
     or new.recorded_by_label <> old.recorded_by_label then
    raise exception
      'What a capital funding is — its kind, its amount, where the money went and who recorded it — is the thing being verified, so it cannot be edited. Reject it and record it again.'
      using errcode = 'P0001';
  end if;

  if old.journal_entry_id is not null
     and (new.journal_entry_id is distinct from old.journal_entry_id
          or new.verified_by is distinct from old.verified_by
          or new.verified_at is distinct from old.verified_at
          or new.sole_officer_checked is distinct from old.sole_officer_checked) then
    raise exception 'A verification, once recorded, cannot be edited.'
      using errcode = 'P0001';
  end if;

  if old.reversal_entry_id is not null
     and new.sole_officer_reversed is distinct from old.sole_officer_reversed then
    raise exception 'A reversal, once recorded, cannot be edited.'
      using errcode = 'P0001';
  end if;

  if old.status in ('rejected', 'reversed') and new.status <> old.status then
    raise exception 'A capital funding that is % is finished.', old.status
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

revoke all on function public.capital_fundings_guard() from public, anon, authenticated;


-- ---------------------------------------------------------------------------
-- 4. `verify_capital_funding()` — unchanged except in who may run it
--
-- Same two journal lines, same business date, same idempotent return of an
-- existing entry, same audit event. The only difference is that the
-- separation-of-duties raise now asks whether a second officer exists before
-- it refuses.
-- ---------------------------------------------------------------------------

create or replace function public.verify_capital_funding(
  p_funding_id uuid,
  p_note       text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  f        public.capital_fundings;
  v_actor  uuid;
  v_label  text;
  v_entry  uuid;
  v_today  date;
  v_dest   text;
  v_cap    text;
  v_self   boolean;
begin
  v_actor := public.capital_funding_actor('capital:verify');
  v_label := public.audit_actor_label();

  select * into f from public.capital_fundings where id = p_funding_id for update;
  if not found then
    raise exception 'No such capital funding.' using errcode = 'P0001';
  end if;

  if not public.user_can_see_branch(f.branch_id) then
    raise exception 'That branch is not available to you.' using errcode = '42501';
  end if;

  -- Idempotent: a verified funding stays verified and hands back its journal
  -- rather than posting a second one.
  if f.status = 'verified' then
    return f.journal_entry_id;
  end if;

  if f.status <> 'submitted' then
    raise exception 'Capital funding % is %, and cannot be verified.',
      f.funding_number, f.status
      using errcode = 'P0001';
  end if;

  v_self := v_actor is not null
            and f.recorded_by is not null
            and v_actor = f.recorded_by;

  -- Refused while somebody else could do it. Where the actor is the only
  -- active holder of `capital:verify`, refusing would mean the business can
  -- never post the capital it was started with, so the action proceeds and
  -- the row says that it was taken by the sole authorized officer.
  if v_self
     and not public.capital_sole_authorized_officer(v_actor, 'capital:verify') then
    raise exception
      'You recorded capital funding %, so you cannot verify it. A different Owner or Administrator must check it against the evidence.',
      f.funding_number
      using errcode = 'SD001';
  end if;

  select a.name into v_dest from public.ledger_accounts a where a.id = f.destination_account_id;
  select a.name into v_cap  from public.ledger_accounts a where a.id = f.capital_account_id;

  v_today := public.business_date();

  v_entry := public.post_journal(
    f.branch_id, v_today,
    case f.funding_kind
      when 'equity' then 'Capital contributed by ' || f.funder_name
      else 'Borrowing from ' || f.funder_name
    end
      || ' — ' || f.evidence_reference
      || coalesce(' — ' || f.description, ''),
    'capital_funding', f.id, null, null,
    pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'account_id', f.destination_account_id, 'debit', f.amount, 'credit', 0,
        'memo', 'Capital received into ' || v_dest),
      pg_catalog.jsonb_build_object(
        'account_id', f.capital_account_id, 'debit', 0, 'credit', f.amount,
        'memo', case f.funding_kind
                  when 'equity' then 'Owner''s capital — not repayable'
                  else 'Borrowed from ' || f.funder_name || ' — repayable'
                end)
    ),
    null, v_actor, v_label);

  update public.capital_fundings
     set status               = 'verified',
         verified_by          = v_actor,
         verified_by_label    = coalesce(v_label, 'system'),
         verified_at          = pg_catalog.now(),
         verification_note    = nullif(pg_catalog.btrim(coalesce(p_note, '')), ''),
         journal_entry_id     = v_entry,
         sole_officer_checked = coalesce(v_self, false),
         updated_at           = pg_catalog.now()
   where id = p_funding_id;

  perform public.record_audit_event(
    'capital_funding.verified', 'capital_funding', p_funding_id::text,
    pg_catalog.jsonb_build_object('status', 'submitted'),
    pg_catalog.jsonb_build_object('status', 'verified', 'journal_entry_id', v_entry),
    pg_catalog.jsonb_build_object(
      'funding_kind', f.funding_kind, 'amount', f.amount,
      'entry_date', v_today, 'funded_on', f.funded_on,
      -- Written into the trail so a later reader can tell a two-officer
      -- verification from one the sole Owner completed alone.
      'sole_officer_checked', coalesce(v_self, false)),
    null);

  return v_entry;
end;
$$;

comment on function public.verify_capital_funding(uuid, text) is
  'Operational task 3. Checks a recorded capital funding against its evidence, which posts it: debit where the money landed, credit equity or the borrowing it created. Requires capital:verify. Refuses the officer who recorded it with SQLSTATE SD001 while another active holder of capital:verify exists; where the actor is the only one, the entry is checked by them and sole_officer_checked records it. Idempotent — a verified funding returns its existing journal rather than posting twice. The entry is dated today, never the evidence date.';

revoke all on function public.verify_capital_funding(uuid, text) from public, anon;
grant execute on function public.verify_capital_funding(uuid, text) to authenticated;


-- ---------------------------------------------------------------------------
-- 5. `reject_capital_funding()` — the same rule at the other end
--
-- Rejection has to move with verification. An entry the sole Owner could post
-- but not reject would be a one-way door: the only way to clear a mistaken
-- entry would be to post it and then reverse it, which puts a wrong figure
-- through the ledger on purpose.
-- ---------------------------------------------------------------------------

create or replace function public.reject_capital_funding(
  p_funding_id uuid,
  p_reason     text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  f        public.capital_fundings;
  v_actor  uuid;
  v_label  text;
  v_reason text;
  v_self   boolean;
begin
  v_actor := public.capital_funding_actor('capital:verify');
  v_label := public.audit_actor_label();

  v_reason := nullif(pg_catalog.btrim(coalesce(p_reason, '')), '');
  if v_reason is null then
    raise exception 'Say why this capital funding is being rejected.'
      using errcode = 'P0001';
  end if;

  select * into f from public.capital_fundings where id = p_funding_id for update;
  if not found then
    raise exception 'No such capital funding.' using errcode = 'P0001';
  end if;

  if not public.user_can_see_branch(f.branch_id) then
    raise exception 'That branch is not available to you.' using errcode = '42501';
  end if;

  if f.status <> 'submitted' then
    raise exception 'Capital funding % is %, and cannot be rejected.',
      f.funding_number, f.status
      using errcode = 'P0001';
  end if;

  v_self := v_actor is not null
            and f.recorded_by is not null
            and v_actor = f.recorded_by;

  if v_self
     and not public.capital_sole_authorized_officer(v_actor, 'capital:verify') then
    raise exception
      'You recorded capital funding %, so you cannot reject it either. A different Owner or Administrator must.',
      f.funding_number
      using errcode = 'SD001';
  end if;

  update public.capital_fundings
     set status               = 'rejected',
         rejected_by          = v_actor,
         rejected_by_label    = coalesce(v_label, 'system'),
         rejected_at          = pg_catalog.now(),
         rejection_reason     = v_reason,
         sole_officer_checked = coalesce(v_self, false),
         updated_at           = pg_catalog.now()
   where id = p_funding_id;

  perform public.record_audit_event(
    'capital_funding.rejected', 'capital_funding', p_funding_id::text,
    pg_catalog.jsonb_build_object('status', 'submitted'),
    pg_catalog.jsonb_build_object('status', 'rejected'),
    pg_catalog.jsonb_build_object(
      'reason', v_reason,
      'sole_officer_checked', coalesce(v_self, false)),
    null);
end;
$$;

comment on function public.reject_capital_funding(uuid, text) is
  'Operational task 3. Rejects a recorded capital funding whose evidence does not hold up. Posts nothing and is terminal: the funding is re-recorded rather than edited, because what it claims is the thing being checked. Requires capital:verify and refuses the officer who recorded it with SQLSTATE SD001 while another active holder of capital:verify exists.';

revoke all on function public.reject_capital_funding(uuid, text) from public, anon;
grant execute on function public.reject_capital_funding(uuid, text) to authenticated;


-- ---------------------------------------------------------------------------
-- 6. `reverse_capital_funding()` — the only unconditional dead end, closed
--
-- `capital:reverse` is the Owner's alone and a posted entry is always
-- verified by a holder of `capital:verify`, which is also the Owner's alone.
-- In a one-Owner business every posted capital entry was therefore
-- irreversible, whatever the staffing elsewhere. Everything else about the
-- function is unchanged, the funds check included: reversing capital that has
-- already been lent out is still refused rather than driving the account
-- negative.
-- ---------------------------------------------------------------------------

create or replace function public.reverse_capital_funding(
  p_funding_id uuid,
  p_reason     text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  f        public.capital_fundings;
  v_actor  uuid;
  v_label  text;
  v_entry  uuid;
  v_reason text;
  v_dest   text;
  v_self   boolean;
begin
  v_actor := public.capital_funding_actor('capital:reverse');
  v_label := public.audit_actor_label();

  v_reason := nullif(pg_catalog.btrim(coalesce(p_reason, '')), '');
  if v_reason is null then
    raise exception 'Say why this capital funding is being reversed.'
      using errcode = 'P0001';
  end if;

  select * into f from public.capital_fundings where id = p_funding_id for update;
  if not found then
    raise exception 'No such capital funding.' using errcode = 'P0001';
  end if;

  if not public.user_can_see_branch(f.branch_id) then
    raise exception 'That branch is not available to you.' using errcode = '42501';
  end if;

  if f.status = 'reversed' then
    return f.reversal_entry_id;
  end if;

  if f.status <> 'verified' then
    raise exception
      'Only a posted capital funding can be reversed; % is %.', f.funding_number, f.status
      using errcode = 'P0001';
  end if;

  v_self := v_actor is not null
            and f.verified_by is not null
            and v_actor = f.verified_by;

  if v_self
     and not public.capital_sole_authorized_officer(v_actor, 'capital:reverse') then
    raise exception
      'You verified capital funding %, so you cannot reverse it. A different Owner must.',
      f.funding_number
      using errcode = 'SD001';
  end if;

  select a.name into v_dest from public.ledger_accounts a where a.id = f.destination_account_id;

  -- The money has to still be there. `assert_cash_funds_available` is the
  -- same check every outgoing path in this schema makes, and it is made after
  -- the balance lock so a concurrent spend cannot slip between them.
  perform public.lock_ledger_balances(array[f.destination_account_id]);
  perform public.assert_cash_funds_available(f.destination_account_id, f.amount);

  v_entry := public.post_journal(
    f.branch_id, public.business_date(),
    'Reversal of capital funding ' || f.funding_number || ' — ' || v_reason,
    'capital_funding_reversal', f.id, null, null,
    pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'account_id', f.capital_account_id, 'debit', f.amount, 'credit', 0,
        'memo', 'Reversal of ' || f.funding_number),
      pg_catalog.jsonb_build_object(
        'account_id', f.destination_account_id, 'debit', 0, 'credit', f.amount,
        'memo', 'Capital taken back out of ' || v_dest)
    ),
    null, v_actor, v_label);

  update public.capital_fundings
     set status                = 'reversed',
         reversed_by           = v_actor,
         reversed_by_label     = coalesce(v_label, 'system'),
         reversed_at           = pg_catalog.now(),
         reversal_reason       = v_reason,
         reversal_entry_id     = v_entry,
         sole_officer_reversed = coalesce(v_self, false),
         updated_at            = pg_catalog.now()
   where id = p_funding_id;

  perform public.record_audit_event(
    'capital_funding.reversed', 'capital_funding', p_funding_id::text,
    pg_catalog.jsonb_build_object('status', 'verified'),
    pg_catalog.jsonb_build_object('status', 'reversed', 'reversal_entry_id', v_entry),
    pg_catalog.jsonb_build_object(
      'reason', v_reason, 'amount', f.amount,
      'sole_officer_reversed', coalesce(v_self, false)),
    null);

  return v_entry;
end;
$$;

comment on function public.reverse_capital_funding(uuid, text) is
  'Operational task 3. Posts the contra of a verified capital funding. Owner only, and only while the money is still available in the account it landed in. Refuses the officer who verified it with SQLSTATE SD001 while another active holder of capital:reverse exists; where the actor is the only one, the reversal proceeds and sole_officer_reversed records it.';

revoke all on function public.reverse_capital_funding(uuid, text) from public, anon;
grant execute on function public.reverse_capital_funding(uuid, text) to authenticated;


-- ---------------------------------------------------------------------------
-- 7. The register says how the entry was approved
--
-- Restated in full after `create or replace`, every existing column in place
-- and in order, with the two markers appended — so the screen can say "you
-- checked this yourself, as the only Owner" rather than leaving the trail to
-- look like a two-officer approval.
-- ---------------------------------------------------------------------------

create or replace view public.capital_funding_register
with (security_invoker = true) as
select
  f.id                      as funding_id,
  f.funding_number,
  f.branch_id,
  b.branch_code,
  b.name                    as branch_name,
  f.funding_kind,
  f.amount,
  f.funder_name,
  f.interest_rate_bps,
  f.repayment_due_on,
  f.funded_on,
  f.evidence_kind,
  f.evidence_reference,
  f.description,
  f.status,
  da.code                   as destination_account_code,
  da.name                   as destination_account_name,
  ca.code                   as capital_account_code,
  ca.name                   as capital_account_name,
  f.recorded_by_label,
  f.created_at              as recorded_at,
  f.verified_by_label,
  f.verified_at,
  f.verification_note,
  f.rejected_by_label,
  f.rejected_at,
  f.rejection_reason,
  f.reversed_by_label,
  f.reversed_at,
  f.reversal_reason,
  f.journal_entry_id,
  je.entry_number           as journal_entry_number,
  je.entry_date             as journal_entry_date,
  f.reversal_entry_id,
  f.recorded_by,
  f.verified_by,
  f.rejected_by,
  f.reversed_by,
  f.sole_officer_checked,
  f.sole_officer_reversed
from public.capital_fundings f
join public.branches b on b.id = f.branch_id
join public.ledger_accounts da on da.id = f.destination_account_id
join public.ledger_accounts ca on ca.id = f.capital_account_id
left join public.journal_entries je on je.id = f.journal_entry_id;

comment on view public.capital_funding_register is
  'Operational task 3, extended by Phase 5. Every capital funding with its kind, its evidence, both ledger accounts, the whole maker-checker trail and the journal entry it posted. Carries each officer''s profile id as well as their label, and whether the check or the reversal was completed by the sole authorized officer, so the interface can withhold an action the separation of duties would refuse rather than offer a button that always fails. security_invoker, so the reader''s own RLS on capital_fundings decides what they see.';

revoke all on public.capital_funding_register from public, anon, authenticated;
grant select on public.capital_funding_register to authenticated;


-- ---------------------------------------------------------------------------
-- 8. Installed, and said out loud
-- ---------------------------------------------------------------------------

do $$
declare
  v_missing text := '';
begin
  if (select pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), 'SD001') = 0
        from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname = 'verify_capital_funding') then
    v_missing := v_missing || ' verify_capital_funding';
  end if;

  if (select pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), 'SD001') = 0
        from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname = 'reject_capital_funding') then
    v_missing := v_missing || ' reject_capital_funding';
  end if;

  if (select pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), 'SD001') = 0
        from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname = 'reverse_capital_funding') then
    v_missing := v_missing || ' reverse_capital_funding';
  end if;

  if v_missing <> '' then
    raise exception
      'These capital functions no longer refuse self-approval where a second officer exists:%',
      v_missing;
  end if;

  if (select count(*) from pg_catalog.pg_constraint
       where conrelid = 'public.capital_fundings'::regclass
         and conname in ('capital_fundings_verifier_not_recorder',
                         'capital_fundings_rejecter_not_recorder',
                         'capital_fundings_reverser_not_verifier')) <> 3 then
    raise exception 'The three capital separation-of-duties constraints are not all present.';
  end if;

  raise notice
    'Sole-officer capital approval installed. Self-approval still raises SD001 wherever a second active holder of the capability exists; where the actor is the only one, the action proceeds and sole_officer_checked / sole_officer_reversed record it. No role, policy or grant changed.';
end;
$$;

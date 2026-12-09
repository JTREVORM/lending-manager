-- ===========================================================================
-- The sole authorized officer may bring an agency partner live, and no flag
-- can be forged to pretend they were one
--
-- ## The blockers this closes
--
-- `agency:provider_approval` is the Owner's alone. Three functions and two
-- data-layer guards refuse the officer who registered the partner with
-- SQLSTATE `SD001`:
--
--   approve_agency_provider_terms   agency_provider_terms_approval_guard
--   set_agency_float_facility
--   activate_agency_provider        agency_provider_activation_guard
--
-- Migration `20261204140000` granted `agency:provider_registration` to the
-- Manager so a partner could be *prepared* without the Owner approving their
-- own registration. That makes the chain workable where a Manager exists and
-- does the registering. It does not make it workable for an Owner working
-- alone, and it does not help at all once the Owner has registered a partner
-- themselves: every remaining step is then refused, and a mobile money line
-- can never be brought live.
--
-- ## The rule, as `20261209000100` set it for capital
--
-- Self-approval is refused while somebody else could do it, and allowed when
-- nobody could. `capital_sole_authorized_officer()` is renamed
-- `sole_authorized_officer()` here, because the question is not about capital:
-- it is "is this profile the only active holder of this capability". The three
-- capital functions are re-emitted against the new name and are otherwise
-- unchanged, line for line.
--
-- ## Why two more columns
--
-- The two agency guards are triggers, not functions, and they refuse the
-- registrant whatever route wrote the row. A trigger can ask
-- `sole_authorized_officer()` directly — and does — but the *approval
-- functions* are where the finding belongs in the record, so
-- `sole_officer_terms_approval` and `sole_officer_activation` say on the row
-- that the step was completed alone. The float facility needs no column: its
-- CHECK constraint (`agency_providers_facility_states_authority`) asks only
-- that an approved facility names an approver and an instrument, and never
-- compares that approver with the registrant.
--
-- ## And the flags cannot be forged
--
-- A flag that permits a CHECK constraint is a new thing to attack, so
-- `sole_officer_flags_guard()` and `agency_sole_officer_flags_guard()` refuse
-- to let one go from false to true unless `sole_authorized_officer()` agrees,
-- at that moment, for the officer the row names. The flag re-proves itself at
-- the data layer, independently of the function that set it, and only on the
-- transition — a flag already set is a historical fact and the write-once
-- guards freeze it. `authenticated` holds `select` and nothing else on both
-- tables, so no signed-in caller can reach these columns at all; the triggers
-- are what stops a future code path, or a direct write through the secret key,
-- from writing a flag the staffing does not support.
--
-- No role gains a permission. No RLS policy changes. No grant widens. Every
-- SD001 refusal still exists and still fires wherever a second officer does.
--
-- Forward-only. No historical migration is edited. No production data is read
-- or written.
-- ===========================================================================


-- ---------------------------------------------------------------------------
-- 1. The question, under the name it deserves
-- ---------------------------------------------------------------------------

create or replace function public.sole_authorized_officer(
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

comment on function public.sole_authorized_officer(uuid, text) is
  'True when p_profile is the only active member of staff holding p_capability, so no second officer exists to check their work. The capital and agency approval functions use it to decide whether a self-approval is a breach of the separation of duties (somebody else could have done it) or the only way the business can act at all. Mirrors countOtherCapitalVerifiers() in lib/data/finance.ts, which is how a screen asks the same question.';

-- No grant to `authenticated`. Every caller is a SECURITY DEFINER function or
-- a trigger running as the table owner, and the screens ask the same question
-- through `role_permissions` and `user_roles` under their own RLS. Granting it
-- would put a function that reads every member of staff's roles on the
-- client's surface for nothing.
revoke all on function public.sole_authorized_officer(uuid, text)
  from public, anon, authenticated;


-- ---------------------------------------------------------------------------
-- 2. The three capital functions, re-emitted against the new name
--
-- Mechanically identical to `20261209000100` apart from the one call each
-- makes. The old name is dropped below, once nothing refers to it.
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
     and not public.sole_authorized_officer(v_actor, 'capital:verify') then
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
     and not public.sole_authorized_officer(v_actor, 'capital:verify') then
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
     and not public.sole_authorized_officer(v_actor, 'capital:reverse') then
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


drop function if exists public.capital_sole_authorized_officer(uuid, text);


-- ---------------------------------------------------------------------------
-- 3. The two markers on a provider
-- ---------------------------------------------------------------------------

alter table public.agency_service_providers
  add column if not exists sole_officer_terms_approval boolean not null default false,
  add column if not exists sole_officer_activation     boolean not null default false;

comment on column public.agency_service_providers.sole_officer_terms_approval is
  'True when the officer who registered this provider also approved its commercial terms, because they were the only active holder of agency:provider_approval. False on every approval a second officer gave. Written by approve_agency_provider_terms() only, and sole_officer_flags_guard() refuses a value the staffing does not support.';

comment on column public.agency_service_providers.sole_officer_activation is
  'True when the officer who registered this provider also authorized it to go live, on the same finding. Written by activate_agency_provider() only.';


-- ---------------------------------------------------------------------------
-- 4. The two data-layer guards, asking whether anybody else could have
--
-- Unchanged in every other respect: both still demand that an approval names
-- who gave it and the document it was checked against, both still refuse an
-- authorization that predates a deactivation, and the readiness checks behind
-- going live are untouched.
-- ---------------------------------------------------------------------------

create or replace function public.agency_provider_terms_approval_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (old.is_provisional and not new.is_provisional) then
    return new;
  end if;

  if new.terms_approved_by is null
     or new.terms_approved_at is null
     or pg_catalog.btrim(coalesce(new.terms_reference, '')) = '' then
    raise exception
      'Confirming %''s commercial terms is an approval, so it must name who approved them and the signed agreement they were checked against. Use approve_agency_provider_terms().',
      new.name
      using errcode = 'P0001';
  end if;

  if new.terms_approved_by is not null and new.registered_by is not null
     and new.terms_approved_by = new.registered_by
     and not public.sole_authorized_officer(
           new.terms_approved_by, 'agency:provider_approval') then
    raise exception
      'The person who registered % cannot also approve its commercial terms. A different Owner or Administrator must.',
      new.name
      using errcode = 'SD001';
  end if;

  return new;
end;
$$;

revoke all on function public.agency_provider_terms_approval_guard()
  from public, anon, authenticated;

create or replace function public.agency_provider_activation_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_types bigint;
  v_lines bigint;
begin
  if not (old.is_active = false and new.is_active = true) then
    return new;
  end if;

  if new.is_provisional then
    raise exception
      '%''s commercial terms are not approved, so it cannot go live. They have to be approved against the signed agreement first.',
      new.name
      using errcode = 'P0001';
  end if;

  if pg_catalog.btrim(coalesce(new.activation_reference, '')) = ''
     or new.activated_by is null
     or new.activated_at is null then
    raise exception
      'Making % live is an authorization, so it must name who gave it and under what instrument. Use activate_agency_provider().',
      new.name
      using errcode = 'P0001';
  end if;

  if new.activated_by is not null and new.registered_by is not null
     and new.activated_by = new.registered_by
     and not public.sole_authorized_officer(
           new.activated_by, 'agency:provider_approval') then
    raise exception
      'The person who registered % cannot also authorize it to go live. A different Owner or Administrator must.',
      new.name
      using errcode = 'SD001';
  end if;

  -- Defence in depth behind `deactivate_agency_provider()`, which clears the
  -- trail: an authorization that predates the provider being taken out of
  -- service is last month's decision, not this one's.
  if new.deactivated_at is not null and new.activated_at <= new.deactivated_at then
    raise exception
      '% was taken out of service after that authorization was given, so it is not an authorization to put it back. Authorize it again.',
      new.name
      using errcode = 'P0001';
  end if;

  if new.float_model = 'provider_float' and new.float_facility_limit is null then
    raise exception
      '% advances electronic float and no facility has been approved for it, so there is no agreed limit on how much of its money the business may hold.',
      new.name
      using errcode = 'P0001';
  end if;

  select pg_catalog.count(*) into v_types
  from public.agency_transaction_types t
  where t.provider_id = new.id and t.is_active
    and t.max_single_transaction is not null;

  if v_types = 0 then
    raise exception
      '% has no active service with an approved ceiling, so there is nothing it could be asked to do. Set a limit on at least one service first.',
      new.name
      using errcode = 'P0001';
  end if;

  select pg_catalog.count(*) into v_lines
  from public.agency_provider_float_accounts f
  where f.provider_id = new.id and f.status = 'active';

  if v_lines = 0 then
    raise exception
      '% has no open agent account, so there is nothing to transact through. Register one first.',
      new.name
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

revoke all on function public.agency_provider_activation_guard()
  from public, anon, authenticated;


-- ---------------------------------------------------------------------------
-- 5. `approve_agency_provider_terms()`
--
-- Every other check is unchanged: the capability, the provisional state, the
-- agreement reference the record must carry, and the refusal of a provider
-- with no commission basis to approve.
-- ---------------------------------------------------------------------------

create or replace function public.approve_agency_provider_terms(
  p_provider_id     uuid,
  p_terms_reference text default null,
  p_note            text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  pr      public.agency_service_providers;
  v_ref   text;
  v_note  text;
  v_self  boolean;
begin
  if auth.uid() is not null
     and not (select public.user_has_permission('agency:provider_approval')) then
    raise exception 'Not authorized to approve an agency provider''s commercial terms.'
      using errcode = '42501';
  end if;

  v_actor := public.current_profile_id();

  select * into pr from public.agency_service_providers
  where id = p_provider_id for update;

  if pr.id is null then
    raise exception 'No such agency provider.' using errcode = 'P0001';
  end if;

  if not pr.is_provisional then
    raise exception
      '%''s terms were already approved. There is nothing further to confirm.', pr.name
      using errcode = 'P0001';
  end if;

  v_self := v_actor is not null
            and pr.registered_by is not null
            and v_actor = pr.registered_by;

  -- Maker-checker. SD001 so the application can tell this apart from an RLS
  -- denial and say "ask a colleague" rather than "privilege denied" —
  -- migration 20261121000100 records why the code exists. Refused while
  -- somebody else holds the capability; where the actor is the only holder,
  -- refusing would mean a partner they registered could never be brought
  -- live by anybody.
  if v_self
     and not public.sole_authorized_officer(v_actor, 'agency:provider_approval') then
    raise exception
      'You registered %, so you cannot approve its commercial terms. A different Owner or Administrator must.',
      pr.name
      using errcode = 'SD001';
  end if;

  v_ref  := coalesce(nullif(pg_catalog.btrim(coalesce(p_terms_reference, '')), ''),
                     pr.terms_reference);
  v_note := nullif(pg_catalog.btrim(coalesce(p_note, '')), '');

  if v_ref is null then
    raise exception
      'Approving %''s terms needs the reference of the signed agreement they were checked against. POLYTOS does not hold the document, so the record has to say where it is.',
      pr.name
      using errcode = 'P0001';
  end if;

  -- What the readiness guard will demand later, refused here instead, where
  -- the person can still do something about it. A confirmed provider with no
  -- commission basis would be one Phase 4B recognises income from nothing on.
  if pr.commission_source = 'configured'
     and pr.commission_rate_bps is null
     and pr.commission_fixed is null then
    raise exception
      '% records no commission rate and no fixed commission, so there is nothing to approve. Record its terms first, or register that it reports its own commission.',
      pr.name
      using errcode = 'P0001';
  end if;

  update public.agency_service_providers
     set is_provisional             = false,
         terms_reference            = v_ref,
         terms_approved_by          = v_actor,
         terms_approved_at          = pg_catalog.now(),
         terms_approval_note        = v_note,
         sole_officer_terms_approval = coalesce(v_self, false),
         updated_at                 = pg_catalog.now()
   where id = p_provider_id;
end;
$$;

comment on function public.approve_agency_provider_terms(uuid, text, text) is
  'Operational task 1. A second person confirms a registered provider''s commission terms against the signed agreement, which clears is_provisional. Requires agency:provider_approval and requires the agreement''s reference. Refuses the profile that registered the provider with SQLSTATE SD001 while another active holder of agency:provider_approval exists; where the actor is the only holder, the approval proceeds and sole_officer_terms_approval records it. Does not activate the provider: is_active is untouched.';

revoke all on function public.approve_agency_provider_terms(uuid, text, text)
  from public, anon;
grant execute on function public.approve_agency_provider_terms(uuid, text, text)
  to authenticated;


-- ---------------------------------------------------------------------------
-- 6. `set_agency_float_facility()`
--
-- No column: the facility's own CHECK constraint asks only that an approved
-- facility names an approver and an instrument. The finding goes into the
-- audit event, which is where a later reader looks for it.
-- ---------------------------------------------------------------------------

create or replace function public.set_agency_float_facility(
  p_provider_id uuid,
  p_limit       bigint,
  p_reference   text,
  p_note        text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  pr      public.agency_service_providers;
  v_ref   text;
  v_held  bigint;
  v_old   bigint;
  v_self  boolean;
begin
  if auth.uid() is not null
     and not (select public.user_has_permission('agency:provider_approval')) then
    raise exception 'Not authorized to approve an agency float facility.'
      using errcode = '42501';
  end if;

  v_actor := public.current_profile_id();
  v_ref := nullif(pg_catalog.btrim(coalesce(p_reference, '')), '');

  select * into pr from public.agency_service_providers
  where id = p_provider_id for update;

  if pr.id is null then
    raise exception 'No such agency provider.' using errcode = 'P0001';
  end if;

  v_self := v_actor is not null
            and pr.registered_by is not null
            and v_actor = pr.registered_by;

  if v_self
     and not public.sole_authorized_officer(v_actor, 'agency:provider_approval') then
    raise exception
      'You registered %, so you cannot also approve its float facility. A different Owner or Administrator must.',
      pr.name
      using errcode = 'SD001';
  end if;

  if pr.float_model <> 'provider_float' then
    raise exception
      '% holds the customer''s cash and advances no float, so it has no facility to approve.',
      pr.name
      using errcode = 'P0001';
  end if;

  if p_limit is null or p_limit <= 0 then
    raise exception
      'A float facility must be a positive number of shillings. NULL means no facility is approved, which is what %''s facility already says.',
      pr.name
      using errcode = 'P0001';
  end if;

  if v_ref is null then
    raise exception
      'Record the instrument this facility is granted under. POLYTOS does not hold the agreement, so the record has to say where it is.'
      using errcode = 'P0001';
  end if;

  -- Lowering a facility below the float already held would make the next
  -- reconciliation read as a breach of a limit that was never breached.
  select coalesce(pg_catalog.sum(coalesce(b.balance, 0)), 0) into v_held
    from public.agency_provider_float_accounts f
    left join public.ledger_account_balances b on b.account_id = f.ledger_account_id
   where f.provider_id = p_provider_id;

  if p_limit < v_held then
    raise exception
      '% already holds % shillings of float, which is more than the % facility being approved. Sell or transfer the excess off first.',
      pr.name, v_held, p_limit
      using errcode = 'P0001';
  end if;

  v_old := pr.float_facility_limit;

  update public.agency_service_providers
     set float_facility_limit = p_limit,
         facility_reference   = v_ref,
         facility_approved_by = v_actor,
         facility_approved_at = pg_catalog.now(),
         facility_note        = nullif(pg_catalog.btrim(coalesce(p_note, '')), ''),
         updated_at           = pg_catalog.now()
   where id = p_provider_id;

  perform public.record_audit_event(
    'agency_provider.float_facility_set', 'agency_provider', p_provider_id::text,
    pg_catalog.jsonb_build_object('float_facility_limit', v_old),
    pg_catalog.jsonb_build_object('float_facility_limit', p_limit),
    pg_catalog.jsonb_build_object(
      'provider_code', pr.code, 'facility_reference', v_ref,
      'float_held', v_held,
      'sole_officer_approval', coalesce(v_self, false),
      'note', nullif(pg_catalog.btrim(coalesce(p_note, '')), '')),
    null);
end;
$$;

comment on function public.set_agency_float_facility(uuid, bigint, text, text) is
  'Operational task 5. Approves the most electronic float a partner has agreed to advance, against a named instrument. Requires agency:provider_approval, refuses a cash_payable partner, and refuses a facility smaller than the float already held. Refuses the profile that registered the provider with SQLSTATE SD001 while another active holder of agency:provider_approval exists; where the actor is the only holder, the approval proceeds and the audit event records that it was given alone.';

revoke all on function public.set_agency_float_facility(uuid, bigint, text, text)
  from public, anon;
grant execute on function public.set_agency_float_facility(uuid, bigint, text, text)
  to authenticated;


-- ---------------------------------------------------------------------------
-- 7. `activate_agency_provider()`
--
-- Every readiness check is unchanged: approved terms, a commission basis, a
-- facility where the partner advances float, at least one active service with
-- an approved ceiling, and at least one open agent account. Going live still
-- demands the instrument it was authorized under.
-- ---------------------------------------------------------------------------

create or replace function public.activate_agency_provider(
  p_provider_id             uuid,
  p_authorization_reference text,
  p_note                    text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  pr      public.agency_service_providers;
  v_ref   text;
  v_self  boolean;
begin
  if auth.uid() is not null
     and not (select public.user_has_permission('agency:provider_approval')) then
    raise exception 'Not authorized to make an agency provider live.'
      using errcode = '42501';
  end if;

  v_actor := public.current_profile_id();
  v_ref := nullif(pg_catalog.btrim(coalesce(p_authorization_reference, '')), '');

  select * into pr from public.agency_service_providers
  where id = p_provider_id for update;

  if pr.id is null then
    raise exception 'No such agency provider.' using errcode = 'P0001';
  end if;

  if pr.is_active then
    raise exception '% is already live.', pr.name using errcode = 'P0001';
  end if;

  if v_ref is null then
    raise exception
      'Record the instrument this authorization was given under — a board minute, a signed authority, a dated instruction. "Somebody switched it on" is not an authorization.'
      using errcode = 'P0001';
  end if;

  if pr.is_provisional then
    raise exception
      '%''s commercial terms are not approved, so it cannot go live. They have to be approved against the signed agreement first.',
      pr.name
      using errcode = 'P0001';
  end if;

  v_self := v_actor is not null
            and pr.registered_by is not null
            and v_actor = pr.registered_by;

  if v_self
     and not public.sole_authorized_officer(v_actor, 'agency:provider_approval') then
    raise exception
      'You registered %, so you cannot also authorize it to go live. A different Owner or Administrator must.',
      pr.name
      using errcode = 'SD001';
  end if;

  if pr.commission_source = 'configured'
     and pr.commission_rate_bps is null
     and pr.commission_fixed is null then
    raise exception
      '% records no commission rate and no fixed commission, so what it earns is undecided.',
      pr.name
      using errcode = 'P0001';
  end if;

  if pr.float_model = 'provider_float' and pr.float_facility_limit is null then
    raise exception
      '% advances electronic float and no facility has been approved for it. Approve the facility it has agreed, with the instrument it was granted under, before it goes live.',
      pr.name
      using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.agency_transaction_types t
     where t.provider_id = p_provider_id and t.is_active
       and t.max_single_transaction is not null
  ) then
    raise exception
      '% has no active service with an approved ceiling. Set the limit on at least one service before it goes live.',
      pr.name
      using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.agency_provider_float_accounts f
     where f.provider_id = p_provider_id and f.status = 'active'
  ) then
    raise exception
      '% has no open agent account, so there is nothing to transact through. Register one before it goes live.',
      pr.name
      using errcode = 'P0001';
  end if;

  update public.agency_service_providers
     set is_active               = true,
         activated_by            = v_actor,
         activated_at            = pg_catalog.now(),
         activation_reference    = v_ref,
         activation_note         = nullif(pg_catalog.btrim(coalesce(p_note, '')), ''),
         sole_officer_activation = coalesce(v_self, false),
         deactivated_by          = null,
         deactivated_at          = null,
         deactivation_reason     = null,
         updated_at              = pg_catalog.now()
   where id = p_provider_id;

  perform public.record_audit_event(
    'agency_provider.activated', 'agency_provider', p_provider_id::text,
    pg_catalog.jsonb_build_object('is_active', false),
    pg_catalog.jsonb_build_object('is_active', true),
    pg_catalog.jsonb_build_object(
      'provider_code', pr.code,
      'authorization_reference', v_ref,
      'float_facility_limit', pr.float_facility_limit,
      'sole_officer_activation', coalesce(v_self, false),
      'note', nullif(pg_catalog.btrim(coalesce(p_note, '')), '')),
    null);
end;
$$;

comment on function public.activate_agency_provider(uuid, text, text) is
  'Operational task 5. Makes an agency provider live, once its terms are approved, it earns something, a service has a ceiling, an agent account is open and — where it advances float — a facility is approved. Requires agency:provider_approval and records the instrument the authorization was given under. Refuses the profile that registered it with SQLSTATE SD001 while another active holder of agency:provider_approval exists; where the actor is the only holder, the authorization proceeds and sole_officer_activation records it.';

revoke all on function public.activate_agency_provider(uuid, text, text)
  from public, anon;
grant execute on function public.activate_agency_provider(uuid, text, text)
  to authenticated;


-- ---------------------------------------------------------------------------
-- 8. A flag has to re-prove itself
--
-- These four columns are the only thing that lets a separation-of-duties
-- CHECK constraint or trigger permit a self-approval, which makes them worth
-- attacking. `authenticated` holds `select` and nothing else on both tables,
-- so no signed-in caller can write them at all — these triggers are what
-- stops a future code path, or a direct write through the secret key, from
-- setting a flag the staffing does not support.
--
-- Only the transition from false to true is checked. A flag already set is a
-- historical fact about the staffing at the time, and the existing write-once
-- guards freeze it; re-validating it on every later update would start
-- failing the moment a second officer was hired.
-- ---------------------------------------------------------------------------

create or replace function public.sole_officer_flags_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_officer uuid;
begin
  if new.sole_officer_checked
     and (tg_op = 'INSERT' or not old.sole_officer_checked) then
    -- Whichever of the two checks was taken; both need `capital:verify`.
    v_officer := coalesce(new.verified_by, new.rejected_by);
    if not public.sole_authorized_officer(v_officer, 'capital:verify') then
      raise exception
        'A capital funding cannot be marked as checked by its sole authorized officer: % is not the only active holder of capital:verify.',
        coalesce(v_officer::text, 'nobody')
        using errcode = 'SD001';
    end if;
  end if;

  if new.sole_officer_reversed
     and (tg_op = 'INSERT' or not old.sole_officer_reversed) then
    if not public.sole_authorized_officer(new.reversed_by, 'capital:reverse') then
      raise exception
        'A capital funding cannot be marked as reversed by its sole authorized officer: % is not the only active holder of capital:reverse.',
        coalesce(new.reversed_by::text, 'nobody')
        using errcode = 'SD001';
    end if;
  end if;

  return new;
end;
$$;

comment on function public.sole_officer_flags_guard() is
  'Refuses a capital funding''s sole-officer flag that the staffing does not support. The flag is what permits capital_fundings_verifier_not_recorder and its two siblings, so it re-proves itself here, at the data layer, independently of the function that set it — and only on the transition to true, because a flag already set describes the staffing at the time.';

revoke all on function public.sole_officer_flags_guard()
  from public, anon, authenticated;

drop trigger if exists capital_fundings_sole_officer_flags
  on public.capital_fundings;
create trigger capital_fundings_sole_officer_flags
  before insert or update on public.capital_fundings
  for each row execute function public.sole_officer_flags_guard();

create or replace function public.agency_sole_officer_flags_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.sole_officer_terms_approval
     and (tg_op = 'INSERT' or not old.sole_officer_terms_approval) then
    if not public.sole_authorized_officer(
         new.terms_approved_by, 'agency:provider_approval') then
      raise exception
        'An agency provider cannot be marked as approved by its sole authorized officer: % is not the only active holder of agency:provider_approval.',
        coalesce(new.terms_approved_by::text, 'nobody')
        using errcode = 'SD001';
    end if;
  end if;

  if new.sole_officer_activation
     and (tg_op = 'INSERT' or not old.sole_officer_activation) then
    if not public.sole_authorized_officer(
         new.activated_by, 'agency:provider_approval') then
      raise exception
        'An agency provider cannot be marked as authorized by its sole authorized officer: % is not the only active holder of agency:provider_approval.',
        coalesce(new.activated_by::text, 'nobody')
        using errcode = 'SD001';
    end if;
  end if;

  return new;
end;
$$;

comment on function public.agency_sole_officer_flags_guard() is
  'The same rule as sole_officer_flags_guard(), for an agency provider''s two markers. Separate functions because the columns and the capabilities differ and a trigger function is bound to one table''s row type.';

revoke all on function public.agency_sole_officer_flags_guard()
  from public, anon, authenticated;

drop trigger if exists agency_service_providers_sole_officer_flags
  on public.agency_service_providers;
create trigger agency_service_providers_sole_officer_flags
  before insert or update on public.agency_service_providers
  for each row execute function public.agency_sole_officer_flags_guard();


-- ---------------------------------------------------------------------------
-- 9. Installed, and said out loud
-- ---------------------------------------------------------------------------

do $$
declare
  v_missing text := '';
  v_name    text;
begin
  -- Every guard this round touches still refuses self-approval where a
  -- second officer exists, and still says so with SD001.
  foreach v_name in array array[
    'verify_capital_funding', 'reject_capital_funding', 'reverse_capital_funding',
    'approve_agency_provider_terms', 'set_agency_float_facility',
    'activate_agency_provider',
    'agency_provider_terms_approval_guard', 'agency_provider_activation_guard'
  ] loop
    if not exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = v_name
        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), 'SD001') > 0
        and pg_catalog.strpos(
              pg_catalog.pg_get_functiondef(p.oid), 'sole_authorized_officer') > 0
    ) then
      v_missing := v_missing || ' ' || v_name;
    end if;
  end loop;

  if v_missing <> '' then
    raise exception
      'These guards do not carry both the SD001 refusal and the sole-officer condition:%',
      v_missing;
  end if;

  if exists (
    select 1 from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'capital_sole_authorized_officer'
  ) then
    raise exception 'capital_sole_authorized_officer() should have been dropped.';
  end if;

  raise notice
    'Sole-officer approval extended to the agency provider chain. Terms, float facility and go-live each still raise SD001 wherever a second active holder of agency:provider_approval exists; where the actor is the only one, the step proceeds and the row or the audit event records it. Four sole-officer flags now re-prove themselves at the data layer. No role, policy or grant changed.';
end;
$$;

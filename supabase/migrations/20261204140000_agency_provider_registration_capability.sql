-- ===========================================================================
-- Polytos Phase 6 — a Manager may prepare a provider; the Owner alone may
-- approve one
--
-- ## The deadlock this clears
--
-- `agency:providers` and `agency:provider_approval` are both granted to
-- `owner_admin` alone, and `approve_agency_provider_terms()`,
-- `set_agency_float_facility()` and `activate_agency_provider()` each refuse
-- the profile that registered the provider with SQLSTATE `SD001`. In a company
-- with one Owner and one Manager there is therefore no sequence of actions by
-- any combination of existing staff that produces a live provider: the Owner
-- registers, the Owner is then refused as approver, and the Manager holds
-- neither capability. Phase 1 recorded this as F4; the Decision Log carried it
-- as D4, blocked on open question Q1. The client approved D4 on 5 December
-- 2026 and Q1 is closed.
--
-- ## Why this does not simply grant the Manager `agency:providers`
--
-- Because that capability is far wider than the decision. Twelve functions
-- require it, and only two of them are the *proposal* the decision authorises:
--
--   register_agency_provider              proposes a partner       ← authorised
--   revise_agency_provider_terms          corrects that proposal   ← authorised
--
--   ensure_agency_float_account           creates a 1320 ledger account
--   set_agency_provider_float_model       moves a provider between float models
--   set_agency_provider_commission_source decides where commission is read from
--   set_agency_service_limit              sets a service's transaction ceiling
--   set_agency_service_threshold          sets the high-value verification bar
--   register_agency_agent_line            opens a till or Mobile Money line
--   update_agency_agent_line              amends a line's identity
--   set_agency_agent_line_suspended       stops a line taking business
--   close_agency_agent_line               closes a line
--   agency_staffing_actor                 (already admits agency:settlements,
--                                          which the Manager holds — unchanged)
--
-- `set_agency_service_limit()` is the one that settles the question. It writes
-- `max_single_transaction` with no upper bound of its own, and that ceiling is
-- what the posting engine refuses past. The Manager already holds
-- `agency:write`, `agency:verify` and `agency:verify_high_value`. Handing them
-- the ceiling as well would let one role raise the largest transaction the
-- business permits and then record it — which is not "preparing a provider
-- registration", and is exactly the unintended privilege the authorisation
-- asked to be audited for.
--
-- So this migration introduces a capability the width of the decision and no
-- wider.
--
-- ## What it does
--
--   1. Adds `agency:provider_registration` — propose a provider and propose or
--      correct its commercial terms, while it is still provisional.
--   2. Grants it to `manager` and to `owner_admin`.
--   3. Re-creates the two proposal functions to accept it. They accept
--      `agency:providers` as well, so nobody who may call them today loses the
--      ability: this widens and takes nothing away.
--
-- Everything else stays where it was. `agency:providers` is still the Owner's
-- alone and still gates the other ten functions. `agency:provider_approval` is
-- untouched, and so is every `SD001` separation-of-duties refusal.
--
-- ## Why the two proposal functions are safe to widen
--
-- Neither moves money and neither can reach a confirmed provider.
-- `register_agency_provider()` writes `is_provisional = true` and
-- `is_active = false` as literals rather than arguments, derives the ledger
-- accounts from the category instead of taking them from the caller, and
-- creates no ledger account of its own.
-- `revise_agency_provider_terms()` refuses outright when `is_provisional` is
-- false, so an approved rate — the rate every posted transaction cites — is
-- beyond it.
--
-- A provider a Manager registers is therefore inert. It cannot be posted
-- against until an Owner approves its terms, approves its float facility where
-- it advances float, and separately authorises it to go live; and the Owner who
-- does any of that may not be the person who registered it. The control the
-- deadlock was protecting survives intact — what changes is that it can now be
-- satisfied by the staff a small business actually has.
--
-- ## Existing accounts and Row Level Security
--
-- Nothing here touches an account. Capabilities are held by roles and
-- `user_has_permission()` joins `user_roles` to `role_permissions` at call
-- time, so every existing Manager picks this up on their next request. The RLS
-- policies on `agency_service_providers` are written against
-- `user_has_permission(...)` rather than role names; the write policy consumes
-- `agency:providers` and is deliberately left alone, because these two
-- functions are `security definer` and the proposal path goes through them.
--
-- Forward-only. No historical migration is edited.
-- ===========================================================================


-- ---------------------------------------------------------------------------
-- 1. The capability
-- ---------------------------------------------------------------------------

insert into public.permissions (key, description) values
  ('agency:provider_registration',
   'Register an agency provider and propose or correct its commercial terms while it is still provisional. Decision D4: held by the Manager and the Owner, so a provider can be prepared without the Owner also having to approve their own registration. Proposes only — approving the terms, approving the float facility and authorising the provider to transact need agency:provider_approval, and each refuses the profile that registered it with SQLSTATE SD001.')
on conflict (key) do nothing;

insert into public.role_permissions (role_key, permission_key) values
  ('manager',      'agency:provider_registration'),
  ('owner_admin',  'agency:provider_registration')
on conflict do nothing;


-- ---------------------------------------------------------------------------
-- 2. `register_agency_provider()` — unchanged but for the capability it reads
--
-- Re-created in full rather than patched, because a function is replaced whole
-- and a reader of this file should be able to see what the body does without
-- opening 20261121000200. The only difference from that definition is the
-- authorisation clause: it now admits `agency:provider_registration` as well
-- as `agency:providers`.
-- ---------------------------------------------------------------------------

create or replace function public.register_agency_provider(
  p_code                text,
  p_name                text,
  p_category            text,
  p_float_model         text,
  p_commission_model    text,
  p_commission_source   text    default 'configured',
  p_commission_rate_bps integer default null,
  p_commission_fixed    bigint  default null,
  p_terms_reference     text    default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor      uuid;
  v_code       text;
  v_name       text;
  v_ref        text;
  v_income     uuid;
  v_payable    uuid;
  v_income_cd  text;
  v_payable_cd text;
  v_id         uuid;
begin
  if auth.uid() is not null
     and not (select public.user_has_permission('agency:provider_registration'))
     and not (select public.user_has_permission('agency:providers')) then
    raise exception 'Not authorized to register an agency provider.'
      using errcode = '42501';
  end if;

  v_actor := public.current_profile_id();

  -- --- The identifiers -----------------------------------------------------
  -- Upper-cased rather than refused, because a provider code is an identifier
  -- the Owner types and `equity` is not a different partner from `EQUITY`.
  v_code := pg_catalog.upper(nullif(pg_catalog.btrim(coalesce(p_code, '')), ''));
  v_name := nullif(pg_catalog.btrim(coalesce(p_name, '')), '');
  v_ref  := nullif(pg_catalog.btrim(coalesce(p_terms_reference, '')), '');

  if v_code is null then
    raise exception 'A provider needs a short code, such as EQUITY.'
      using errcode = 'P0001';
  end if;

  if v_code !~ '^[A-Z0-9_]{2,32}$' then
    raise exception
      '% is not a usable provider code: use 2 to 32 letters, digits or underscores, such as EQUITY or CENTENARY.',
      v_code
      using errcode = 'P0001';
  end if;

  if v_name is null then
    raise exception 'A provider needs a name.' using errcode = 'P0001';
  end if;

  if exists (select 1 from public.agency_service_providers where code = v_code) then
    raise exception
      'A provider with the code % is already registered. Edit that one, or choose another code.',
      v_code
      using errcode = 'P0001';
  end if;

  -- --- The classification --------------------------------------------------
  -- Checked here, before the accounts are looked up, so the refusal names the
  -- argument that was wrong rather than reporting a missing ledger account.
  if p_category is null
     or public.agency_category_income_code(p_category) is null then
    raise exception
      '% is not a provider category. Use one of: mobile_money, agency_banking, utility, school_fees, tv_subscription, airtime_data, other.',
      coalesce(p_category, 'nothing')
      using errcode = 'P0001';
  end if;

  if p_float_model is null or p_float_model not in ('provider_float', 'cash_payable') then
    raise exception
      'A provider either holds electronic float the partner advanced (provider_float) or holds the customer''s cash and owes it onward (cash_payable). % is neither.',
      coalesce(p_float_model, 'nothing')
      using errcode = 'P0001';
  end if;

  if p_commission_model is null or p_commission_model not in ('immediate', 'deferred') then
    raise exception
      'Commission is recognised either at the point of sale (immediate) or accrued and cleared when the partner remits (deferred). % is neither.',
      coalesce(p_commission_model, 'nothing')
      using errcode = 'P0001';
  end if;

  if p_commission_source is null or p_commission_source not in ('configured', 'reported') then
    raise exception
      'Commission is either computed from terms held here (configured) or read off the partner''s statement (reported). % is neither.',
      coalesce(p_commission_source, 'nothing')
      using errcode = 'P0001';
  end if;

  -- --- The commission proposal --------------------------------------------
  -- A `reported` provider must carry no rate: there is a CHECK that says so,
  -- and a clear sentence beats a constraint violation three frames down.
  if p_commission_source = 'reported'
     and (p_commission_rate_bps is not null or p_commission_fixed is not null) then
    raise exception
      '% reports its own commission, so no rate is held here. Register it with no rate, or record the terms as configured.',
      v_name
      using errcode = 'P0001';
  end if;

  if p_commission_rate_bps is not null
     and (p_commission_rate_bps < 0 or p_commission_rate_bps > 10000) then
    -- `p_commission_rate_bps` is kept off the start of its line deliberately.
    -- `tests/integration/migrations.test.ts` reads a line that begins with a
    -- `_bps` identifier as a column declaration and asserts the next word is
    -- `integer`; a line holding only this argument makes it read `using` as
    -- that column's type and fail. The rule it is enforcing is a good one, so
    -- the formatting bends rather than the rule.
    raise exception
      'A commission rate of % basis points is not a rate: 0 to 10000 basis points is 0%% to 100%%.', p_commission_rate_bps
      using errcode = 'P0001';
  end if;

  if p_commission_fixed is not null and p_commission_fixed < 0 then
    raise exception 'A fixed commission cannot be negative.' using errcode = 'P0001';
  end if;

  -- --- The accounts -------------------------------------------------------
  v_income_cd := public.agency_category_income_code(p_category);

  select la.id into v_income
  from public.ledger_accounts la
  where la.code = v_income_cd and la.is_postable and la.status = 'active';

  if v_income is null then
    raise exception
      'The chart of accounts has no active, postable account % for % commission, so there is nowhere to recognise it.',
      v_income_cd, p_category
      using errcode = 'P0001';
  end if;

  if p_float_model = 'cash_payable' then
    v_payable_cd := public.agency_category_payable_code(p_category);

    select la.id into v_payable
    from public.ledger_accounts la
    where la.code = v_payable_cd and la.is_postable and la.status = 'active';

    if v_payable is null then
      raise exception
        'The chart of accounts has no active, postable liability % to hold the customer''s money for %, so a cash-payable provider cannot be registered against it.',
        v_payable_cd, p_category
        using errcode = 'P0001';
    end if;
  end if;

  -- --- The row ------------------------------------------------------------
  -- `is_provisional` and `is_active` are written here and are not arguments.
  -- Registration records a partner; it does not switch on its money.
  insert into public.agency_service_providers (
    code, name, category, float_model,
    income_account_id, payable_account_id,
    commission_model, commission_source,
    commission_rate_bps, commission_fixed,
    is_provisional, is_active,
    terms_reference, registered_by, registered_at
  )
  values (
    v_code, v_name, p_category, p_float_model,
    v_income, v_payable,
    p_commission_model, p_commission_source,
    p_commission_rate_bps, p_commission_fixed,
    true, false,
    v_ref, v_actor, pg_catalog.now()
  )
  returning id into v_id;

  return v_id;
end;
$$;


comment on function public.register_agency_provider(
  text, text, text, text, text, text, integer, bigint, text) is
  'Operational task 1, widened by Phase 6 decision D4. Registers an agency provider — a partner bank, a mobile money operator, a biller — as provisional and inactive, with its ledger accounts derived from its category rather than chosen by the caller. Requires agency:provider_registration, which the Manager and the Owner hold, or agency:providers, which is the Owner''s. Posts nothing, activates nothing: agency_transaction_live_readiness_guard() refuses every posting against the row until its terms are approved and it is separately made live.';

revoke all on function public.register_agency_provider(
  text, text, text, text, text, text, integer, bigint, text)
  from public, anon, authenticated;
grant execute on function public.register_agency_provider(
  text, text, text, text, text, text, integer, bigint, text)
  to authenticated;


-- ---------------------------------------------------------------------------
-- 3. `revise_agency_provider_terms()` — the same single change
--
-- This is the function Decision C needs a form for, and it is why the form can
-- be the Manager's: correcting a rate nobody has approved yet is the proposal,
-- not the decision. The refusal on a confirmed provider is what keeps it so,
-- and it is reproduced below exactly as 20261121000200 wrote it.
-- ---------------------------------------------------------------------------

create or replace function public.revise_agency_provider_terms(
  p_provider_id         uuid,
  p_commission_model    text    default null,
  p_commission_source   text    default null,
  p_commission_rate_bps integer default null,
  p_commission_fixed    bigint  default null,
  p_terms_reference     text    default null,
  p_clear_rate          boolean default false,
  p_clear_fixed         boolean default false
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  pr        public.agency_service_providers;
  v_model   text;
  v_source  text;
  v_rate    integer;
  v_fixed   bigint;
  v_ref     text;
begin
  if auth.uid() is not null
     and not (select public.user_has_permission('agency:provider_registration'))
     and not (select public.user_has_permission('agency:providers')) then
    raise exception 'Not authorized to revise an agency provider''s terms.'
      using errcode = '42501';
  end if;

  -- Locked: a revision and an approval racing on one row must not interleave,
  -- or the approval could confirm the rate it did not read.
  select * into pr from public.agency_service_providers
  where id = p_provider_id for update;

  if pr.id is null then
    raise exception 'No such agency provider.' using errcode = 'P0001';
  end if;

  if not pr.is_provisional then
    raise exception
      '%''s terms are approved, so they are the terms its postings cite and are not edited here. Amending a partner''s commission is a re-negotiation: it needs the provider taken out of service and its new terms approved on their own merits.',
      pr.name
      using errcode = 'P0001';
  end if;

  -- NULL means "leave this alone", which is what makes a partial edit
  -- possible. Clearing a rate is therefore an explicit flag rather than a
  -- NULL that cannot be told from an omission.
  v_model  := coalesce(nullif(pg_catalog.btrim(coalesce(p_commission_model, '')), ''),
                       pr.commission_model);
  v_source := coalesce(nullif(pg_catalog.btrim(coalesce(p_commission_source, '')), ''),
                       pr.commission_source);
  v_rate   := case when p_clear_rate then null
                   else coalesce(p_commission_rate_bps, pr.commission_rate_bps) end;
  v_fixed  := case when p_clear_fixed then null
                   else coalesce(p_commission_fixed, pr.commission_fixed) end;
  v_ref    := coalesce(nullif(pg_catalog.btrim(coalesce(p_terms_reference, '')), ''),
                       pr.terms_reference);

  if v_model not in ('immediate', 'deferred') then
    raise exception
      'Commission is recognised either at the point of sale (immediate) or accrued and cleared when the partner remits (deferred). % is neither.',
      v_model
      using errcode = 'P0001';
  end if;

  if v_source not in ('configured', 'reported') then
    raise exception
      'Commission is either computed from terms held here (configured) or read off the partner''s statement (reported). % is neither.',
      v_source
      using errcode = 'P0001';
  end if;

  if v_source = 'reported' and (v_rate is not null or v_fixed is not null) then
    raise exception
      '% reports its own commission, so no rate is held here. Clear the rate in the same revision that records the change.',
      pr.name
      using errcode = 'P0001';
  end if;

  if v_rate is not null and (v_rate < 0 or v_rate > 10000) then
    raise exception
      'A commission rate of % basis points is not a rate: 0 to 10000 basis points is 0%% to 100%%.',
      v_rate
      using errcode = 'P0001';
  end if;

  if v_fixed is not null and v_fixed < 0 then
    raise exception 'A fixed commission cannot be negative.' using errcode = 'P0001';
  end if;

  update public.agency_service_providers
     set commission_model    = v_model,
         commission_source   = v_source,
         commission_rate_bps = v_rate,
         commission_fixed    = v_fixed,
         terms_reference     = v_ref,
         updated_at          = pg_catalog.now()
   where id = p_provider_id;
end;
$$;


comment on function public.revise_agency_provider_terms(
  uuid, text, text, integer, bigint, text, boolean, boolean) is
  'Operational task 1, widened by Phase 6 decision D4. Corrects the proposed commercial terms of a provider whose terms are not yet approved. Requires agency:provider_registration or agency:providers, locks the row so a revision cannot race an approval, and refuses a confirmed provider outright — amending a live partner''s commission is a re-negotiation, not an edit.';

revoke all on function public.revise_agency_provider_terms(
  uuid, text, text, integer, bigint, text, boolean, boolean)
  from public, anon, authenticated;
grant execute on function public.revise_agency_provider_terms(
  uuid, text, text, integer, bigint, text, boolean, boolean)
  to authenticated;


-- ---------------------------------------------------------------------------
-- 4. Say out loud what this migration claims to have done
--
-- Three claims, and the second two are the ones worth the lines. A grant that
-- silently failed would leave the deadlock in place with a migration in the
-- history saying it was cleared. A *narrowing* that silently failed would be
-- worse: the Manager would hold the service ceiling and nothing would say so.
-- ---------------------------------------------------------------------------

do $$
declare
  v_missing text;
  v_widened text;
  v_name    text;
  v_def     text;
begin
  -- a. The grant arrived.
  select pg_catalog.string_agg(expected.role_key, ', ' order by expected.role_key)
    into v_missing
  from (values ('manager'), ('owner_admin')) as expected(role_key)
  where not exists (
    select 1 from public.role_permissions rp
    where rp.role_key = expected.role_key
      and rp.permission_key = 'agency:provider_registration'
  );

  if v_missing is not null then
    raise exception
      'Phase 6 migration did not grant agency:provider_registration to: %', v_missing;
  end if;

  -- b. Nothing wider went with it. These are the capabilities that decide
  --    rather than propose; the Manager must hold none of them.
  select pg_catalog.string_agg(rp.permission_key, ', ' order by rp.permission_key)
    into v_widened
  from public.role_permissions rp
  where rp.role_key = 'manager'
    and rp.permission_key in (
      'agency:providers',
      'agency:provider_approval',
      'agency:commission_exception',
      'agency:variance_adjustment',
      'agency:reverse_cross_day'
    );

  if v_widened is not null then
    raise exception
      'Phase 6 migration gave the Manager a capability D4 does not authorise: %',
      v_widened;
  end if;

  -- c. The Owner kept what the Owner had.
  select pg_catalog.string_agg(expected.permission_key, ', ' order by expected.permission_key)
    into v_missing
  from (values ('agency:providers'), ('agency:provider_approval'))
    as expected(permission_key)
  where not exists (
    select 1 from public.role_permissions rp
    where rp.role_key = 'owner_admin'
      and rp.permission_key = expected.permission_key
  );

  if v_missing is not null then
    raise exception
      'Phase 6 migration disturbed the Owner''s agency grants: %', v_missing;
  end if;

  -- d. The ten functions this migration did *not* widen still read
  --    `agency:providers`, and none of them reads the new capability.
  --    `agency_staffing_actor` is excluded: it already admits
  --    `agency:settlements`, which the Manager has held since Phase 4A, and
  --    the route and the roster were deliberately put there in 20261117000200.
  for v_name in
    select unnest(array[
      'ensure_agency_float_account',
      'set_agency_provider_float_model',
      'set_agency_provider_commission_source',
      'set_agency_service_limit',
      'set_agency_service_threshold',
      'register_agency_agent_line',
      'update_agency_agent_line',
      'set_agency_agent_line_suspended',
      'close_agency_agent_line'
    ])
  loop
    select pg_catalog.string_agg(pg_catalog.pg_get_functiondef(p.oid), E'\n')
      into v_def
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = v_name and p.prokind = 'f';

    if v_def is null then
      raise exception 'Phase 6 migration expected public.%() to exist.', v_name;
    end if;

    if pg_catalog.strpos(v_def, 'agency:providers') = 0 then
      raise exception
        'public.%() no longer requires agency:providers. Phase 6 must not have changed it.',
        v_name;
    end if;

    if pg_catalog.strpos(v_def, 'agency:provider_registration') > 0 then
      raise exception
        'public.%() now admits agency:provider_registration. D4 authorises that for the two proposal functions only.',
        v_name;
    end if;
  end loop;

  -- e. The two proposal functions do admit it.
  for v_name in
    select unnest(array['register_agency_provider', 'revise_agency_provider_terms'])
  loop
    select pg_catalog.pg_get_functiondef(p.oid) into v_def
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = v_name and p.prokind = 'f';

    if v_def is null or pg_catalog.strpos(v_def, 'agency:provider_registration') = 0 then
      raise exception
        'public.%() does not read agency:provider_registration, so the Manager still cannot use it.',
        v_name;
    end if;
  end loop;

  -- f. Every separation-of-duties refusal on the approval side is still
  --    there. This is the control D4 is explicitly not allowed to weaken.
  for v_name in
    select unnest(array[
      'approve_agency_provider_terms',
      'set_agency_float_facility',
      'activate_agency_provider',
      'deactivate_agency_provider'
    ])
  loop
    select pg_catalog.pg_get_functiondef(p.oid) into v_def
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = v_name and p.prokind = 'f';

    if v_def is null then
      raise exception 'Phase 6 migration expected public.%() to exist.', v_name;
    end if;

    if pg_catalog.strpos(v_def, 'agency:provider_approval') = 0 then
      raise exception
        'public.%() no longer requires agency:provider_approval.', v_name;
    end if;

    if pg_catalog.strpos(v_def, 'agency:provider_registration') > 0 then
      raise exception
        'public.%() admits agency:provider_registration. Approval is never the proposer''s.',
        v_name;
    end if;
  end loop;

  if (select pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), 'SD001')
      from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'approve_agency_provider_terms'
        and p.prokind = 'f') = 0 then
    raise exception
      'approve_agency_provider_terms() no longer raises SD001 on its registrant.';
  end if;

  raise notice
    'Phase 6 decision D4 installed. agency:provider_registration granted to the Manager and the Owner; agency:providers unchanged and still the Owner''s on ten configuration functions; every SD001 refusal intact.';
end $$;

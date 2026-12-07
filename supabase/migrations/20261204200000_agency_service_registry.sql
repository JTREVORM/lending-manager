-- ===========================================================================
-- Phase 7, §5 and §11.8 — the Owner configures a provider's services
--
-- ## The gap this closes
--
-- §1 of the authorization: the Owner configures "providers, categories,
-- services, payment methods, banking accounts and Mobile Money lines without
-- developer intervention or per-provider migrations". §5 lists "transaction
-- types" among what provider and service management must cover, and §11.8
-- asks for it as an acceptance scenario: "transaction types configurable".
--
-- Everything else on that list was reachable. A service was not. Before this
-- migration `agency_transaction_types` had exactly one write path in the whole
-- system — the `insert` in `20261107000800`, which seeded the demonstration
-- types — and three functions that adjusted a *ceiling* or a *threshold* on a
-- row that already existed. There was no function, no server action and no
-- screen that could create one, and none that could retire one.
--
-- The consequence was not cosmetic. An Owner could register a new provider
-- through the Phase 6 form, have its terms approved, open its accounts, and
-- then find the provider could not transact at all, because a transaction
-- needs a `transaction_type_id` and there was no way to make one. F16 made the
-- *category* a row; the service stayed a migration. So "register an unknown
-- provider" — §11.2, §11.4 and §11.6 — produced a provider that could take no
-- money, and the only remedy was a developer and a deployment, which is the
-- one outcome §1 rules out.
--
-- Found by browser acceptance. Every SQL test of the agency schema passed,
-- because each one used a service the seed had already created.
--
-- ## What a service may say, and what it may not
--
-- §5: "Do not allow arbitrary journal formulas or unrestricted account
-- mappings that could corrupt the ledger." A service carries no accounts and
-- no formula — it never did. What it carries is a direction, and the direction
-- decides which journal the posting engine writes. So the one substantive
-- rule here is that a service's direction must be one its provider's
-- *category* permits: `agency_provider_categories.allowed_directions`, the
-- column F16 added for exactly this. A category that does not allow
-- withdrawals cannot acquire a withdrawal service by the back door.
--
-- Everything else a service holds is operational: what the cashier must be
-- asked for (§11.9's dynamic required fields), a ceiling, a second-approval
-- threshold. Those are set here or by the two functions that already existed.
--
-- ## Retiring one
--
-- §8: deactivating must not rewrite history. So retiring a service leaves
-- every transaction recorded through it exactly as it stands, and
-- `agency_transactions.transaction_type_id` keeps its `ON DELETE RESTRICT`
-- foreign key. What retiring must do is stop *new* business, and
-- `agency_transaction_guard` did not check it — it checked the till's
-- `is_active` and never the service's. A separate AFTER INSERT trigger adds
-- that, rather than restating a four-hundred-line guard to insert one
-- condition into it.
--
-- A reversal is let through: `original_id is not null` marks the contra row,
-- and a transaction taken through a since-retired service must remain
-- correctable. Retiring stops new business; it does not trap a mistake.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Registering a service
-- ---------------------------------------------------------------------------

create or replace function public.register_agency_transaction_type(
  p_provider_id uuid,
  p_code text,
  p_name text,
  p_direction text,
  p_requires_meter_number boolean default false,
  p_requires_account_number boolean default false,
  p_requires_customer_name boolean default false,
  p_max_single_transaction bigint default null,
  p_reason text default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_provider   record;
  v_category   record;
  v_code       text;
  v_direction  text;
  v_id         uuid;
begin
  -- The same capability the two service-limit functions require, and
  -- deliberately not a new one: deciding what a provider offers and deciding
  -- how much of it may pass in one transaction are the same class of
  -- decision, and §9 asks that the Phase 6 authorization architecture be
  -- preserved rather than extended. `auth.uid() is null` is the seed and the
  -- service role, as everywhere else in this schema.
  if auth.uid() is not null
     and not (select public.user_has_permission('agency:providers')) then
    raise exception
      'Not authorized to configure agency services.'
      using errcode = '42501';
  end if;

  v_code      := pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, '')));
  v_direction := pg_catalog.lower(pg_catalog.btrim(coalesce(p_direction, '')));

  select pr.id, pr.code, pr.name, pr.category, pr.is_active
    into v_provider
    from public.agency_service_providers pr
   where pr.id = p_provider_id;

  if v_provider.id is null then
    raise exception 'No such agency provider.' using errcode = 'P0001';
  end if;

  select c.code, c.name, c.allowed_directions, c.is_active
    into v_category
    from public.agency_provider_categories c
   where c.code = v_provider.category;

  if v_category.code is null then
    -- Only reachable if the category register and the provider row have
    -- drifted apart, which the foreign key forbids. Named rather than left to
    -- a null comparison, so the message says what went wrong.
    raise exception
      '% is registered under category %, which is not in the register.',
      v_provider.name, v_provider.category
      using errcode = 'P0001';
  end if;

  if not v_category.is_active then
    raise exception
      'Category % is retired, so no new service may be added to % under it. An authorized user can bring the category back on the provider categories screen.',
      v_category.name, v_provider.name
      using errcode = 'P0001';
  end if;

  -- §5: the direction must be one the category permits. This is the whole of
  -- the accounting safety here, because the direction is what selects the
  -- journal the posting engine writes.
  if not (v_direction = any (v_category.allowed_directions)) then
    raise exception
      'A % service cannot be a %. Category % allows: %.',
      v_category.name, v_direction, v_category.name,
      pg_catalog.array_to_string(v_category.allowed_directions, ', ')
      using errcode = 'P0001';
  end if;

  if v_code !~ '^[A-Z0-9_]{2,32}$' then
    raise exception
      'A service code is 2 to 32 characters, upper case, letters digits and underscores. % is not.',
      coalesce(nullif(v_code, ''), '(blank)')
      using errcode = 'P0001';
  end if;

  if pg_catalog.btrim(coalesce(p_name, '')) = '' then
    raise exception 'A service needs a name.' using errcode = 'P0001';
  end if;

  if p_max_single_transaction is not null and p_max_single_transaction <= 0 then
    raise exception
      'A service ceiling must be a positive amount, or left unset to mean nobody has decided.'
      using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.agency_transaction_types t
     where t.provider_id = p_provider_id and t.code = v_code
  ) then
    raise exception
      '% already offers a service coded %. Revise that one rather than adding a second.',
      v_provider.name, v_code
      using errcode = 'P0001';
  end if;

  insert into public.agency_transaction_types
    (provider_id, code, name, direction,
     requires_meter_number, requires_account_number, requires_customer_name,
     max_single_transaction, is_active)
  values
    (p_provider_id, v_code, pg_catalog.btrim(coalesce(p_name, '')), v_direction,
     coalesce(p_requires_meter_number, false),
     coalesce(p_requires_account_number, false),
     coalesce(p_requires_customer_name, false),
     p_max_single_transaction, true)
  returning id into v_id;

  -- The configuration audit trigger on the table records the row. This adds
  -- the reason, which the row cannot carry — the same division of labour
  -- `set_agency_service_limit` uses.
  perform public.record_audit_event(
    'agency_service_type.registered',
    'agency_service_type',
    v_id::text,
    null,
    pg_catalog.jsonb_build_object(
      'code', v_code, 'name', pg_catalog.btrim(coalesce(p_name, '')),
      'direction', v_direction),
    pg_catalog.jsonb_build_object(
      'provider_code', v_provider.code,
      'category_code', v_category.code,
      'reason', nullif(pg_catalog.btrim(coalesce(p_reason, '')), '')),
    null);

  return v_id;
end;
$$;

comment on function public.register_agency_transaction_type(
  uuid, text, text, text, boolean, boolean, boolean, bigint, text) is
  'Phase 7 §11.8: registers a service for a provider, with a direction its category permits. No accounts, no formula.';

-- PostgreSQL grants EXECUTE to PUBLIC on a new function, so a definer
-- function is callable by `anon` until that is taken away. Revoked, then
-- granted to `authenticated` alone — the capability check inside decides the
-- rest.
revoke all on function public.register_agency_transaction_type(uuid, text, text, text, boolean, boolean, boolean, bigint, text)
  from public, anon;
grant execute on function public.register_agency_transaction_type(uuid, text, text, text, boolean, boolean, boolean, bigint, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Revising one
-- ---------------------------------------------------------------------------
-- The name and what the cashier is asked for. Not the code, which
-- transactions cite, and not the direction, which decides the journal every
-- transaction already recorded through it was posted by: changing that would
-- make the history say a payment was a withdrawal. A different direction is a
-- different service.

create or replace function public.revise_agency_transaction_type(
  p_transaction_type_id uuid,
  p_name text default null,
  p_requires_meter_number boolean default null,
  p_requires_account_number boolean default null,
  p_requires_customer_name boolean default null,
  p_reason text default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_type     record;
  v_provider record;
begin
  if auth.uid() is not null
     and not (select public.user_has_permission('agency:providers')) then
    raise exception
      'Not authorized to configure agency services.'
      using errcode = '42501';
  end if;

  select t.id, t.code, t.name, t.provider_id, t.direction,
         t.requires_meter_number, t.requires_account_number,
         t.requires_customer_name
    into v_type
    from public.agency_transaction_types t
   where t.id = p_transaction_type_id;

  if v_type.id is null then
    raise exception 'No such agency service type.' using errcode = 'P0001';
  end if;

  select pr.code, pr.name into v_provider
    from public.agency_service_providers pr
   where pr.id = v_type.provider_id;

  if p_name is not null and pg_catalog.btrim(p_name) = '' then
    raise exception
      'A service needs a name. Leave the field empty to keep the one it has.'
      using errcode = 'P0001';
  end if;

  update public.agency_transaction_types
     set name                    = coalesce(nullif(pg_catalog.btrim(coalesce(p_name, '')), ''),
                                            v_type.name),
         requires_meter_number   = coalesce(p_requires_meter_number,
                                            v_type.requires_meter_number),
         requires_account_number = coalesce(p_requires_account_number,
                                            v_type.requires_account_number),
         requires_customer_name  = coalesce(p_requires_customer_name,
                                            v_type.requires_customer_name),
         updated_at              = now()
   where id = p_transaction_type_id;

  perform public.record_audit_event(
    'agency_service_type.revised',
    'agency_service_type',
    p_transaction_type_id::text,
    pg_catalog.jsonb_build_object(
      'name', v_type.name,
      'requires_meter_number', v_type.requires_meter_number,
      'requires_account_number', v_type.requires_account_number,
      'requires_customer_name', v_type.requires_customer_name),
    pg_catalog.jsonb_build_object(
      'name', coalesce(nullif(pg_catalog.btrim(coalesce(p_name, '')), ''), v_type.name),
      'requires_meter_number',
        coalesce(p_requires_meter_number, v_type.requires_meter_number),
      'requires_account_number',
        coalesce(p_requires_account_number, v_type.requires_account_number),
      'requires_customer_name',
        coalesce(p_requires_customer_name, v_type.requires_customer_name)),
    pg_catalog.jsonb_build_object(
      'provider_code', v_provider.code,
      'service_code', v_type.code,
      'reason', nullif(pg_catalog.btrim(coalesce(p_reason, '')), '')),
    null);

  return p_transaction_type_id;
end;
$$;

comment on function public.revise_agency_transaction_type(
  uuid, text, boolean, boolean, boolean, text) is
  'Phase 7 §5: the name and the required fields. Not the code and not the direction, which the history cites.';

-- PostgreSQL grants EXECUTE to PUBLIC on a new function, so a definer
-- function is callable by `anon` until that is taken away. Revoked, then
-- granted to `authenticated` alone — the capability check inside decides the
-- rest.
revoke all on function public.revise_agency_transaction_type(uuid, text, boolean, boolean, boolean, text)
  from public, anon;
grant execute on function public.revise_agency_transaction_type(uuid, text, boolean, boolean, boolean, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Retiring and reinstating
-- ---------------------------------------------------------------------------

create or replace function public.set_agency_transaction_type_active(
  p_transaction_type_id uuid,
  p_is_active boolean,
  p_reason text default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_type     record;
  v_provider record;
begin
  if auth.uid() is not null
     and not (select public.user_has_permission('agency:providers')) then
    raise exception
      'Not authorized to configure agency services.'
      using errcode = '42501';
  end if;

  if p_is_active is null then
    raise exception
      'Say whether the service is to be retired or brought back.'
      using errcode = 'P0001';
  end if;

  select t.id, t.code, t.name, t.provider_id, t.is_active
    into v_type
    from public.agency_transaction_types t
   where t.id = p_transaction_type_id;

  if v_type.id is null then
    raise exception 'No such agency service type.' using errcode = 'P0001';
  end if;

  select pr.code, pr.name into v_provider
    from public.agency_service_providers pr
   where pr.id = v_type.provider_id;

  if v_type.is_active = p_is_active then
    raise exception
      '% %  is already %.',
      v_provider.name, v_type.name,
      case when p_is_active then 'in service' else 'retired' end
      using errcode = 'P0001';
  end if;

  if pg_catalog.btrim(coalesce(p_reason, '')) = '' then
    raise exception
      'Say why. Taking a service out of use is a decision the audit trail records.'
      using errcode = 'P0001';
  end if;

  update public.agency_transaction_types
     set is_active = p_is_active, updated_at = now()
   where id = p_transaction_type_id;

  perform public.record_audit_event(
    case when p_is_active
         then 'agency_service_type.reinstated'
         else 'agency_service_type.retired' end,
    'agency_service_type',
    p_transaction_type_id::text,
    pg_catalog.jsonb_build_object('is_active', v_type.is_active),
    pg_catalog.jsonb_build_object('is_active', p_is_active),
    pg_catalog.jsonb_build_object(
      'provider_code', v_provider.code,
      'service_code', v_type.code,
      'reason', pg_catalog.btrim(p_reason)),
    null);

  return p_transaction_type_id;
end;
$$;

comment on function public.set_agency_transaction_type_active(uuid, boolean, text) is
  'Phase 7 §11.21 and §8: stops new transactions through a service and leaves every one already recorded alone.';

-- PostgreSQL grants EXECUTE to PUBLIC on a new function, so a definer
-- function is callable by `anon` until that is taken away. Revoked, then
-- granted to `authenticated` alone — the capability check inside decides the
-- rest.
revoke all on function public.set_agency_transaction_type_active(uuid, boolean, text)
  from public, anon;
grant execute on function public.set_agency_transaction_type_active(uuid, boolean, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 4. A retired service takes no new transactions
-- ---------------------------------------------------------------------------

create or replace function public.assert_agency_service_offered()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_active   boolean;
  v_name     text;
  v_provider text;
begin
  -- A reversal cites what it reverses, whatever has happened to the service
  -- since. `original_id` is set on the reversing row.
  if new.original_id is not null then
    return null;
  end if;

  select t.is_active, t.name, pr.name
    into v_active, v_name, v_provider
    from public.agency_transaction_types t
    join public.agency_service_providers pr on pr.id = t.provider_id
   where t.id = new.transaction_type_id;

  -- Absent is `agency_transaction_guard`'s business, and it says so better.
  if v_active is null then
    return null;
  end if;

  if not v_active then
    raise exception
      '% — % is retired and takes no new transactions. An authorized user can bring it back on the providers screen, or choose a service that is still offered. Every transaction already recorded through it is unaffected.',
      v_provider, v_name
      using errcode = 'P0001';
  end if;

  return null;
end;
$$;

comment on function public.assert_agency_service_offered() is
  'Phase 7 §11.21: refuses a new agency transaction through a retired service, and lets a reversal of an old one through.';

revoke all on function public.assert_agency_service_offered()
  from public, anon, authenticated;

drop trigger if exists agency_transactions_service_offered on public.agency_transactions;
create trigger agency_transactions_service_offered
  after insert on public.agency_transactions
  for each row execute function public.assert_agency_service_offered();

-- ---------------------------------------------------------------------------
-- 5. What the screen reads
-- ---------------------------------------------------------------------------
-- `security_invoker`, so the reader's own RLS on the two tables decides —
-- which for `agency_transaction_types` is `agency:reports`.

drop view if exists public.agency_service_register;

create view public.agency_service_register with (security_invoker = true) as
select
  t.id,
  t.provider_id,
  pr.code                       as provider_code,
  pr.name                       as provider_name,
  pr.category                   as category_code,
  c.name                        as category_name,
  c.agency_module,
  c.allowed_directions,
  t.code,
  t.name,
  t.direction,
  t.requires_meter_number,
  t.requires_account_number,
  t.requires_customer_name,
  t.max_single_transaction,
  t.requires_approval_above,
  t.is_active,
  pr.is_active                  as provider_is_active,
  -- What retiring it would leave behind, so the screen can say so before the
  -- Owner decides rather than after.
  (select pg_catalog.count(*)
     from public.agency_transactions x
    where x.transaction_type_id = t.id
      and x.status = 'posted')::bigint as posted_transactions,
  t.created_at,
  t.updated_at
from public.agency_transaction_types t
join public.agency_service_providers pr on pr.id = t.provider_id
left join public.agency_provider_categories c on c.code = pr.category;

comment on view public.agency_service_register is
  'Phase 7 §5: every provider service with its category, its directions and how much history it carries.';

-- Supabase grants ALL on a new public object to `anon` by default, and a
-- dropped-and-recreated view re-acquires it. Revoke before granting, every
-- time — see the note in 20261204180000.
revoke all on public.agency_service_register from anon, authenticated;
grant select on public.agency_service_register to authenticated;

-- ---------------------------------------------------------------------------
-- 6. What this migration claims
-- ---------------------------------------------------------------------------

do $$
declare
  v_count integer;
  v_types text[] := array['register_agency_transaction_type',
                          'revise_agency_transaction_type',
                          'set_agency_transaction_type_active'];
begin
  -- (a) The three write functions exist, are SECURITY DEFINER, and pin their
  --     search_path. A definer function that did not would resolve `public`
  --     against the caller's path.
  select count(*) into v_count
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname = any (v_types)
     and p.prosecdef
     -- `set search_path = ''` is stored as the string `search_path=""`, quotes
     -- and all. Matched on the prefix rather than the exact value so that a
     -- function pinned to a named schema would also count — what matters is
     -- that the path is pinned at all.
     and exists (select 1 from unnest(p.proconfig) as setting
                  where setting like 'search_path=%');

  if v_count <> array_length(v_types, 1) then
    raise exception
      'Expected % definer service functions with a pinned search_path, found %.',
      array_length(v_types, 1), v_count;
  end if;

  -- (b) Each requires `agency:providers`, so none of them is a way around the
  --     capability the rest of the agency configuration is behind.
  select count(*) into v_count
    from pg_catalog.pg_proc p
   where p.proname = any (v_types)
     and p.prosrc like '%agency:providers%';

  if v_count <> array_length(v_types, 1) then
    raise exception
      'Only % of the % service functions check agency:providers.', v_count,
      array_length(v_types, 1);
  end if;

  -- (c) None of them writes an account, a ledger code or a journal. §5: a
  --     service carries no mapping, and this is the assertion that keeps it
  --     true as the functions are edited.
  select count(*) into v_count
    from pg_catalog.pg_proc p
   where p.proname = any (v_types)
     and (p.prosrc like '%ledger_account%'
          or p.prosrc like '%post_journal%'
          or p.prosrc like '%journal_lines%');

  if v_count <> 0 then
    raise exception
      '% service function(s) touch the ledger. A service carries no account mapping.',
      v_count;
  end if;

  -- (d) The retired-service guard is on `agency_transactions`, AFTER INSERT,
  --     per row — 5 in `tgtype`'s bitmask. An UPDATE would freeze the
  --     history of a retired service, which §8 forbids.
  select count(*) into v_count
    from pg_catalog.pg_trigger t
    join pg_catalog.pg_class c on c.oid = t.tgrelid
    join pg_catalog.pg_proc p on p.oid = t.tgfoid
   where not t.tgisinternal
     and c.relname = 'agency_transactions'
     and p.proname = 'assert_agency_service_offered'
     and t.tgtype = 5;

  if v_count <> 1 then
    raise exception 'The retired-service guard is not an AFTER INSERT row trigger.';
  end if;

  -- (e) The register view reads as its invoker and leaks nothing to `anon`.
  if not exists (
    select 1 from pg_catalog.pg_class c
     join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'agency_service_register'
      and c.reloptions @> array['security_invoker=true']
  ) then
    raise exception 'agency_service_register is not security_invoker.';
  end if;

  if exists (
    select 1
      from information_schema.role_table_grants
     where table_schema = 'public'
       and table_name = 'agency_service_register'
       and grantee = 'anon'
  ) then
    raise exception 'agency_service_register grants something to anon.';
  end if;

  -- (f) Every seeded service names a direction its category allows. If this
  --     fails the registry and the catalogue disagreed before this migration,
  --     and the new function's rule would be stricter than the data.
  select count(*) into v_count
    from public.agency_transaction_types t
    join public.agency_service_providers pr on pr.id = t.provider_id
    join public.agency_provider_categories c on c.code = pr.category
   where not (t.direction = any (c.allowed_directions));

  if v_count <> 0 then
    raise exception
      '% existing service(s) name a direction their category does not allow.',
      v_count;
  end if;

  raise notice 'Phase 7 §11.8: a provider''s services are configurable, and a retired one takes no new money.';
end;
$$;

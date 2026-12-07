-- ===========================================================================
-- Phase 7 — a provider can be renamed, and renaming it rewrites no history
-- ===========================================================================
--
-- §8 requires that "renaming, revising or deactivating a provider must not
-- rewrite history", and §11.20 asks for the scenario: rename a partner, and
-- every historical reference still resolves. Phase 7 browser acceptance of
-- that scenario found that a provider's name could not be changed at all.
-- There was no screen, no action and no function: `register_agency_provider`
-- wrote the name once, `revise_agency_provider_terms` revises the commercial
-- terms and takes no name, and nothing else touched the column. A partner
-- that rebranded — or was registered with a typo in its name — was stuck with
-- what it was first called, on every screen and in every report, forever.
--
-- ## Why this is safe, and why it needs a function at all
--
-- Because `code` is what history cites. `agency_transactions` references the
-- provider by `provider_id`; the register, the reports and the exports read
-- the name through a join; `agency_service_providers.code` is unique and
-- immutable by CHECK. So the name is a label, and changing a label changes
-- no posted figure, no journal and no reference. That is exactly why it can
-- be allowed where renaming a *category code* cannot: F16 pinned category
-- codes with ON UPDATE RESTRICT for the same reason in reverse.
--
-- It is a function rather than an UPDATE because of what has to go with it:
-- the capability check, the reason, and the audit entry naming both the old
-- and the new name. A rename nobody can account for later is how a partner's
-- identity quietly becomes another partner's.
--
-- §8 also says a provider with financial history must never be destructively
-- deleted. Nothing here deletes. There is deliberately no second function to
-- un-name a provider, and no path to a blank name.
-- ===========================================================================

create or replace function public.rename_agency_provider(
  p_provider_id uuid,
  p_name        text,
  p_reason      text default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_provider public.agency_service_providers;
  v_name     text;
begin
  -- Configuring a provider is `agency:providers`, which the narrower
  -- `agency:provider_registration` does not include: a Manager may put a
  -- partner forward and may not re-label one the business is already
  -- transacting on.
  if auth.uid() is not null
     and not (select public.user_has_permission('agency:providers'))
  then
    raise exception
      'Renaming an agency provider needs the provider configuration permission.'
      using errcode = '42501';
  end if;

  select * into v_provider
    from public.agency_service_providers
   where id = p_provider_id;

  if not found then
    raise exception 'That provider does not exist.' using errcode = 'P0001';
  end if;

  v_name := nullif(pg_catalog.btrim(coalesce(p_name, '')), '');

  if v_name is null then
    raise exception
      'A provider needs a name. It is what every screen, report and export calls this partner.'
      using errcode = 'P0001';
  end if;

  if pg_catalog.length(v_name) > 120 then
    raise exception
      'A provider name is at most 120 characters. % is longer.', pg_catalog.length(v_name)
      using errcode = 'P0001';
  end if;

  if v_name = v_provider.name then
    raise exception
      '% is already called that, so there is nothing to change.', v_provider.code
      using errcode = 'P0001';
  end if;

  update public.agency_service_providers
     set name = v_name,
         updated_at = pg_catalog.now()
   where id = p_provider_id;

  -- Both names, because the point of the entry is that somebody reading a
  -- report from last quarter can find out what this partner used to be
  -- called. The code is on the entry too, and the code never changed.
  perform public.record_audit_event(
    'agency_provider.renamed',
    'agency_provider',
    p_provider_id::text,
    pg_catalog.jsonb_build_object('name', v_provider.name),
    pg_catalog.jsonb_build_object('name', v_name),
    pg_catalog.jsonb_build_object(
      'code', v_provider.code,
      'reason', nullif(pg_catalog.btrim(coalesce(p_reason, '')), '')),
    null);
end;
$$;

comment on function public.rename_agency_provider(uuid, text, text) is
  'Phase 7 (§8, §11.20). Changes an agency provider''s display name. The code transactions and reports resolve it by is unique, immutable by CHECK, and untouched here, so no posted figure or historical reference moves. Needs agency:providers. Records both names and the reason in the audit log.';

revoke all on function public.rename_agency_provider(uuid, text, text)
  from public, anon;
grant execute on function public.rename_agency_provider(uuid, text, text)
  to authenticated;

-- ===========================================================================
-- Assertions
-- ===========================================================================
do $$
declare
  v_count integer;
begin
  -- (a) It exists, is definer, and pins its search_path.
  select count(*) into v_count
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname = 'rename_agency_provider'
     and p.prosecdef
     and exists (select 1 from unnest(p.proconfig) as setting
                  where setting like 'search_path=%');
  if v_count <> 1 then
    raise exception
      'rename_agency_provider must be one security definer function with a pinned search_path, found %',
      v_count;
  end if;

  -- (b) It never touches the code, the category, the float model or the
  -- commercial terms. Those have their own functions, their own approvals and
  -- their own separation of duties; a rename that could reach them would be a
  -- way around all three.
  select count(*) into v_count
    from pg_catalog.pg_proc p
   where p.proname = 'rename_agency_provider'
     and (p.prosrc like '%set code%'
       or p.prosrc like '%category =%'
       or p.prosrc like '%float_model =%'
       or p.prosrc like '%commission_rate_bps =%'
       or p.prosrc like '%is_active =%');
  if v_count <> 0 then
    raise exception 'rename_agency_provider must change the name and nothing else';
  end if;

  -- (c) PUBLIC holds no execute on it. PostgreSQL grants that by default to
  -- every new function, so every definer function in this schema has to take
  -- it away explicitly.
  if exists (
    select 1 from pg_catalog.pg_proc p
     where p.proname = 'rename_agency_provider'
       and has_function_privilege('public', p.oid, 'execute')
  ) then
    raise exception 'PUBLIC must hold no execute on rename_agency_provider';
  end if;

  -- (d) The code is still immutable and unique, which is the whole reason a
  -- rename is safe. If either of these ever went, this function would have to
  -- go with it.
  if not exists (
    select 1 from pg_catalog.pg_constraint
     where conrelid = 'public.agency_service_providers'::regclass
       and conname = 'agency_providers_code_shape'
  ) then
    raise exception 'the provider code shape CHECK must still exist';
  end if;

  if not exists (
    select 1 from pg_catalog.pg_constraint
     where conrelid = 'public.agency_service_providers'::regclass
       and contype = 'u'
       and pg_get_constraintdef(oid) like '%(code)%'
  ) then
    raise exception 'the provider code must still be unique';
  end if;
end $$;

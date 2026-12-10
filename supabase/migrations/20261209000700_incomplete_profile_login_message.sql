-- ===========================================================================
-- An incomplete profile is refused an online account in words, not in a code.
--
-- ## What was wrong
--
-- `20261209000300_legacy_client_import.sql` added the constraint
-- `clients_incomplete_profile_has_no_login`: no client carries a portal login
-- while any of the six personal details is absent. That is the Owner's rule
-- — credentials are not created until the required information is there — and
-- it is enforced where no path can miss it.
--
-- But only a carried-over client can be incomplete, and a carried-over client
-- is exactly who the Secretary is asked to give an account to once they have
-- collected the details. Press the button a moment too early and the
-- constraint fires as a 23514, which `provisionPortalAccount` reports as
--
--     "The online account could not be created. The customer record is
--      unchanged."
--
-- Accurate, and no use: it does not say that the profile is the problem, nor
-- which details are missing, so the officer's next move is to guess.
--
-- The same migration already solved this for the other half of the rule. When
-- an incomplete profile is refused a *new loan*, §6 names the client and lists
-- the missing details. This gives the login path the same sentence.
--
-- ## What changes
--
-- One check added to `provision_client_portal_account`, raising P0001 — which
-- the application passes through verbatim — after the duplicate-account
-- refusal and before the phone-number checks. Nothing else in the function is
-- touched: the rest is reproduced verbatim from
-- `20261203001000_customer_online_accounts.sql`, because `create or replace`
-- takes the whole body.
--
-- The constraint stays exactly as it is. This does not relax it; it explains
-- it earlier, in the one place a person can act on.
-- ===========================================================================

create or replace function public.provision_client_portal_account(
  p_client_id uuid,
  p_phone     text,
  p_full_name text default null,
  p_email     text default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_client     public.clients;
  v_profile_id uuid;
  v_phone      text;
  v_name       text;
begin
  if not public.user_has_permission('clients:create_login') then
    raise exception
      'Creating an online account for a customer requires the clients:create_login capability.'
      using errcode = 'P0001';
  end if;

  if p_client_id is null then
    raise exception 'A customer is required.' using errcode = 'P0001';
  end if;

  v_phone := pg_catalog.btrim(coalesce(p_phone, ''));

  -- The same shape `profiles_phone_e164` enforces, checked here so the refusal
  -- is a sentence rather than a constraint violation. The application
  -- normalises first; this refuses rather than guessing, because a number that
  -- is not canonical derives a different authentication address and would
  -- silently fail to match at sign-in.
  if v_phone !~ '^\+256[0-9]{9}$' then
    raise exception
      'An online account needs a Ugandan phone number in the form +256700000000.'
      using errcode = 'P0001';
  end if;

  -- Serialises against a concurrent provisioning of the same customer. Taken
  -- before any read, so the checks below see a settled world.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('provision_client_portal_account'),
    pg_catalog.hashtext(p_client_id::text)
  );

  select * into v_client
  from public.clients c
  where c.id = p_client_id
  for update;

  if not found then
    raise exception 'No such customer.' using errcode = 'P0001';
  end if;

  -- The duplicate-account refusal, and the reason the retry path in the
  -- application is safe: a second attempt on a customer who already has one
  -- stops here rather than creating a second identity.
  if v_client.profile_id is not null then
    raise exception 'That customer already has an online account.'
      using errcode = 'P0001';
  end if;

  -- The incomplete-profile refusal, in the officer's words.
  --
  -- `clients_incomplete_profile_has_no_login` already forbids this, and that
  -- constraint is the rule. But a check-constraint violation is a 23514, and
  -- the application turns anything that is not a P0001 into "The online
  -- account could not be created" — true, and no help at a counter with the
  -- customer standing there. Named here instead, the way the same cutover
  -- names it when an incomplete profile is refused a new loan.
  --
  -- Reached by a carried-over client whose details the Secretary has not
  -- supplied yet, which is the only way a client record can be incomplete.
  if coalesce(v_client.profile_incomplete, false) then
    raise exception
      '% has an incomplete profile, so an online account cannot be created yet. Missing: %. Complete the client profile first.',
      v_client.full_name,
      pg_catalog.array_to_string(public.client_missing_details(p_client_id), ', ')
      using errcode = 'P0001';
  end if;

  -- `profiles_phone_key` would refuse this anyway. Checking it here turns a
  -- 23505 into an explanation, and distinguishes the two cases that matter to
  -- the officer: the number belongs to another customer's account, or it
  -- belongs to a member of staff.
  if exists (select 1 from public.profiles p where p.phone = v_phone) then
    raise exception
      'That phone number already belongs to an account on this system. Use the customer''s own number, or ask the Owner to check the existing account.'
      using errcode = 'P0001';
  end if;

  -- `nullif` and `coalesce` are SQL constructs rather than catalog functions,
  -- so they are not schema-qualified. `pg_catalog.nullif` does not exist, and
  -- under `search_path = ''` writing it is a runtime error rather than a
  -- compile-time one — a function body is not parsed until it runs.
  v_name := pg_catalog.btrim(
    coalesce(nullif(pg_catalog.btrim(coalesce(p_full_name, '')), ''), v_client.full_name)
  );

  -- `must_change_password` is true from birth and is not a parameter. The
  -- officer knows the temporary password, so the account holder must replace
  -- it before the account resolves to an identity at all — see
  -- `current_profile_id()`, which excludes a profile still carrying the flag.
  insert into public.profiles (full_name, phone, email, status, must_change_password)
  values (
    v_name,
    v_phone,
    nullif(pg_catalog.btrim(pg_catalog.lower(coalesce(p_email, ''))), ''),
    'active',
    true
  )
  returning id into v_profile_id;

  -- The literal. There is no path through this function that writes any other
  -- role, and no argument that could ask for one.
  perform pg_catalog.set_config('app.provisioning_customer_login', 'on', true);

  insert into public.user_roles (profile_id, role_key, granted_by)
  values (v_profile_id, 'client', public.current_profile_id());

  perform pg_catalog.set_config('app.provisioning_customer_login', 'off', true);

  -- Reuses the existing linkage function rather than writing `profile_id`
  -- directly, so all of its invariants and its own advisory lock apply. It
  -- announces `app.linking_client_auth` for the column guard on `clients`.
  perform public.link_client_profile(p_client_id, v_profile_id);

  return v_profile_id;
end;
$$;

comment on function public.provision_client_portal_account(uuid, text, text, text) is
  'Polytos Phase 3. Creates a customer portal profile, pins it to the client role, and links it to the client record, under one advisory lock. Requires clients:create_login. The role is a literal, so this cannot create a staff account or assign any other role. Leaves auth_user_id null for the application to link. A client whose required personal details are still missing - which only a legacy import can produce - is refused by name, with the missing details listed.';

revoke all on function public.provision_client_portal_account(uuid, text, text, text)
  from public, anon;
grant execute on function public.provision_client_portal_account(uuid, text, text, text)
  to authenticated;

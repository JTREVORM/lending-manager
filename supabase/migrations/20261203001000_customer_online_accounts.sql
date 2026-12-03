-- ===========================================================================
-- Polytos Phase 3 — a customer may be given an online account
--
-- ## What was wrong
--
-- Finding F5: no interface exists to create or link a customer login. The
-- client demonstrated the system and there was no way to give a customer
-- access to their own loans, repayments and savings.
--
-- F5 reads as though the missing screen is the whole problem — that
-- `linkClientProfileAction` exists, is sound, and merely needs a button.
-- Linking presupposes an account to link, and minting one is refused four
-- separate times:
--
--   1. RLS `profiles_insert_with_permission`      demands users:create
--   2. RLS `user_roles_insert_with_permission`    demands users:assign_role
--   3. Trigger `user_roles_guard_assignment`      demands users:assign_role again
--   4. Server action `linkClientProfileAction`    demands clients:link_auth
--
-- All four capabilities are the Owner's alone. The Secretary/Treasurer who
-- meets the customer, and the Manager who supervises the counter, hold none
-- of them.
--
-- ## Why the obvious fix is the wrong one
--
-- Granting `users:create` and `users:assign_role` to the Secretary/Treasurer
-- satisfies layers 1, 2 and 3 in three lines. It also hands the counter the
-- ability to manufacture staff accounts and to grant roles up to its own
-- rank, which the client's Phase 3 authorization forbids in terms:
--
--   > They must not gain permission to create privileged staff accounts or
--   > assign administrative roles through this functionality.
--
-- So the grant route is closed, and the capability has to be narrowed by
-- something stronger than a grant list. That is what this migration is: two
-- capabilities that confer power over **customer** logins only, and functions
-- whose role insert is pinned literally to `'client'`, so the escalation is
-- impossible rather than merely unoffered.
--
-- ## The shape of the narrowing
--
-- One predicate carries the whole invariant — `is_customer_login_profile()` —
-- and three separate places consult it. A profile qualifies only if it is
-- linked to a client record **and** holds no staff role. The Owner's profile
-- fails both halves; so does every Manager's and every Secretary's. A holder
-- of these capabilities therefore cannot reach a staff account through them
-- however the call is crafted, and cannot reach a profile that is not a
-- customer's at all.
--
-- The two existing guard triggers learn an announced path, in the idiom this
-- schema already uses three times — `app.linking_client_auth`,
-- `app.completing_password_change` and `app.recording_sign_in`. Each announced
-- path re-checks the capability and the predicate for itself, so the
-- announcement alone authorises nothing: it only says which rule to apply.
--
-- ## Why these run as the caller, not as service_role
--
-- `link_client_profile()` is service_role-only, and this could have been too.
-- It is deliberately not, for one reason: attribution. Every identity change
-- in this schema is audited by a trigger that reads `current_profile_id()`,
-- and a write arriving with no session is recorded as `'system'`. An audit
-- trail that cannot say which officer created a customer's account is not an
-- audit trail, and §6 of the authorization requires one. Running as the caller
-- means `audit_profile_change()` names the real person, for free, on every
-- path below.
--
-- The authority is not taken on trust for that reason either. Each function
-- establishes the capability itself, through `user_has_permission()`, before
-- it writes anything.
--
-- ## What this migration does NOT do
--
-- It creates no Supabase Auth user: there is no SQL path to one, and
-- provisioning an `auth.users` row for somebody else needs the Admin API. The
-- application does that step and then links it, which is the one place a
-- privileged credential is genuinely unavoidable — the same division
-- `createStaffUserAction` already makes.
--
-- It weakens no policy, removes no check, and changes no existing capability
-- grant. Every rule in 20261002000400 still holds: nobody administers their
-- own roles, nobody grants above their own rank, the last Owner cannot be
-- removed.
--
-- Forward-only. No historical migration is edited.
-- ===========================================================================


-- ---------------------------------------------------------------------------
-- 1. Two capabilities, and what each deliberately does not confer
-- ---------------------------------------------------------------------------

insert into public.permissions (key, description)
values
  ('clients:create_login',
   'Give a customer an online account for the client portal. Confers no power over staff accounts and cannot assign a role: provision_client_portal_account() pins the role to client, and every other role insert still requires users:assign_role.'),
  ('clients:manage_login',
   'Reset a customer''s online account password, and activate or deactivate their portal access. Refused against any profile that is not a customer login — one linked to a client record and holding no staff role — so it cannot reach a staff account.')
on conflict (key) do update set description = excluded.description;

-- The client's authorization names all three roles for account creation:
--
--   > The Secretary/Treasurer, Manager and Owner must be able to create
--   > customer logins within their authorized customer-registration workflows.
--
-- `clients:manage_login` goes to the same three, and that is a decision rather
-- than symmetry. A counter that can create an account but cannot help the
-- customer who returns having forgotten the password is the F6 failure exactly:
-- the work gets done on a borrowed Manager login, and the attribution the
-- restriction existed to protect is destroyed. Recovery of a *customer's*
-- read-only account is counter work. Resetting a *staff* password remains
-- `users:reset_password`, and remains the Owner's.
insert into public.role_permissions (role_key, permission_key)
values
  ('secretary_treasurer', 'clients:create_login'),
  ('manager',             'clients:create_login'),
  ('owner_admin',         'clients:create_login'),
  ('secretary_treasurer', 'clients:manage_login'),
  ('manager',             'clients:manage_login'),
  ('owner_admin',         'clients:manage_login')
on conflict (role_key, permission_key) do nothing;


-- ---------------------------------------------------------------------------
-- 2. The invariant, written once
--
-- A customer login is a profile that is linked to a client record and holds no
-- staff role. Both halves are required, and each would be sufficient on its
-- own for the attack that matters:
--
--   - the link clause means a profile belonging to nobody in the client
--     register is out of reach;
--   - the staff clause means that even a staff profile somehow linked to a
--     client record is still out of reach.
--
-- A profile holding no role at all does **not** qualify. An unassigned account
-- is an incomplete one, and `effectiveRole()` in the application treats it the
-- same way; admitting it here would make a half-created staff account
-- reachable in the window before its role is granted.
-- ---------------------------------------------------------------------------

create or replace function public.is_customer_login_profile(p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_profile_id is not null
     and exists (
           select 1 from public.clients c
           where c.profile_id = p_profile_id
         )
     and exists (
           select 1 from public.user_roles ur
           where ur.profile_id = p_profile_id
             and ur.role_key = 'client'
         )
     and not exists (
           select 1
           from public.user_roles ur
           join public.roles r on r.key = ur.role_key
           where ur.profile_id = p_profile_id
             and r.is_staff
         )
$$;

comment on function public.is_customer_login_profile(uuid) is
  'Whether a profile is a customer portal login: linked to a client record, holding the client role, and holding no staff role. The narrowing predicate for clients:create_login and clients:manage_login — a staff profile can never satisfy it.';

-- Internal. Every caller is a SECURITY DEFINER function or trigger that runs as
-- the owner, so none of them needs a session grant — and a session grant would
-- be a small disclosure oracle for nothing: a caller could ask whether an
-- arbitrary profile id is a customer login. The behavioural probe
-- (scripts/probe-definer-authorization.mjs) classified this as NO_REFUSAL,
-- correctly: it is a predicate and has no capability check of its own. The
-- answer to that is to withhold the grant, not to add a check it does not need.
revoke all on function public.is_customer_login_profile(uuid)
  from public, anon, authenticated;


-- ---------------------------------------------------------------------------
-- 3. The role guard learns one announced path
--
-- The body is the text established by 20261002000400 with a single branch
-- inserted. Every existing rule is unchanged and still stated: the trusted
-- server path, the missing-profile refusal, `users:assign_role`,
-- no self-administration, and no grant above the actor's own rank.
--
-- The new branch is as narrow as it can be made:
--
--   - INSERT only. A revocation is never exempted, so this cannot be used to
--     strip a role from anybody.
--   - `role_key = 'client'` only. Rank 10, the lowest in the system, and
--     `is_staff = false`. There is no role it could escalate to.
--   - the provisioning function must have announced itself.
--   - the actor must actually hold `clients:create_login`. The announcement
--     authorises nothing by itself.
--   - never the actor's own profile, so rule 1 survives intact.
--
-- The announcement is checked **after** the capability, so a caller who
-- somehow set the GUC without the capability still falls through to the
-- original rules and is refused by them.
-- ---------------------------------------------------------------------------

create or replace function public.user_roles_guard_assignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor       uuid;
  v_actor_rank  integer;
  v_target_rank integer;
  v_target_role text;
  v_target_prof uuid;
begin
  v_target_role := coalesce(new.role_key, old.role_key);
  v_target_prof := coalesce(new.profile_id, old.profile_id);

  -- Trusted server-side path: service_role, a migration, or the Owner
  -- bootstrap script. The first Owner has to be created by something that is
  -- not yet an Owner, so this path must exist; it is reachable only with the
  -- secret key, which never leaves the server.
  if auth.uid() is null then
    return coalesce(new, old);
  end if;

  v_actor := public.current_profile_id();

  if v_actor is null then
    raise exception 'No active profile for the current session.'
      using errcode = 'P0001';
  end if;

  -- Polytos Phase 3. Giving a customer an online account is the one grant the
  -- counter may make, and it may make exactly one: the `client` role, to
  -- somebody else, through the provisioning function, holding
  -- `clients:create_login`. Everything else falls through to the rules below.
  if tg_op = 'INSERT'
     and v_target_role = 'client'
     and v_target_prof is distinct from v_actor
     and public.user_has_permission('clients:create_login')
     and coalesce(
           pg_catalog.current_setting('app.provisioning_customer_login', true),
           ''
         ) = 'on'
  then
    return new;
  end if;

  -- Belt and braces with the RLS policy: a policy can be dropped, a trigger
  -- is harder to lose by accident.
  if not public.user_has_permission('users:assign_role') then
    raise exception 'Changing role assignments requires the users:assign_role capability.'
      using errcode = 'P0001';
  end if;

  -- Rule 1 — no self-administration of authority.
  if v_target_prof = v_actor then
    raise exception
      'You cannot change your own role assignments. Ask another administrator.'
      using errcode = 'P0001';
  end if;

  -- Rule 2 — never grant or revoke authority above your own.
  select r.rank into v_target_rank
  from public.roles r
  where r.key = v_target_role;

  if v_target_rank is null then
    raise exception 'Unknown role: %', v_target_role using errcode = 'P0001';
  end if;

  v_actor_rank := public.current_user_max_rank();

  if v_actor_rank is null or v_target_rank > v_actor_rank then
    raise exception
      'You cannot grant or revoke a role that outranks your own.'
      using errcode = 'P0001';
  end if;

  return coalesce(new, old);
end;
$$;

comment on function public.user_roles_guard_assignment() is
  'BEFORE INSERT/DELETE on user_roles: blocks self-administration of authority and grants above the actor''s own rank. Polytos Phase 3 adds one announced path — the client role, to another profile, from provision_client_portal_account(), holding clients:create_login.';


-- ---------------------------------------------------------------------------
-- 4. The profile column guard learns two announced paths
--
-- The body is the text established by 20261002000800 with two branches
-- inserted. The rules that bind every caller including service_role are
-- unchanged and still stated **before** the trusted-path exemption: clearing
-- the forced-change flag still goes only through
-- `confirm_password_change()`, and `password_set_at` is still the database's.
--
-- The two new paths each permit exactly one column to move, and only on a
-- profile that `is_customer_login_profile()` admits:
--
--   - raising `must_change_password`, which is a password reset, instead of
--     `users:reset_password`;
--   - moving `status` between 'active' and 'inactive', which is portal access,
--     instead of `users:disable`.
--
-- `status` is confined to those two values on purpose. 'suspended' and
-- 'archived' carry meanings for staff administration that a customer-facing
-- capability has no business writing, and archiving sets `archived_at` under a
-- check constraint. Deactivating a customer is reversible by construction.
-- ---------------------------------------------------------------------------

create or replace function public.profiles_guard_privileged_columns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_confirming     boolean;
  v_customer_login boolean;
begin
  v_confirming := coalesce(
    pg_catalog.current_setting('app.completing_password_change', true),
    ''
  ) = 'on';

  -- ---- Rules that bind EVERY caller, including service_role ---------------
  --
  -- Deliberately before the trusted-path exemption below. The forced password
  -- change exists because somebody other than the account holder knows the
  -- password; a path that could clear it without a password actually changing
  -- would defeat the mechanism, and "it was the privileged client" is not a
  -- reason to trust that it did.

  if old.must_change_password and not new.must_change_password
     and not v_confirming then
    raise exception
      'The password-change requirement is cleared by confirming a completed password change, not by editing the profile.'
      using errcode = 'P0001';
  end if;

  -- `password_set_at` is stamped by the database, never supplied. Both
  -- branches use the database clock, so the stamp cannot be backdated and
  -- cannot drift from the application server's clock.
  if v_confirming then
    new.password_set_at := pg_catalog.now();
  elsif new.must_change_password and not old.must_change_password then
    new.password_set_at := pg_catalog.now();
  elsif new.password_set_at is distinct from old.password_set_at then
    raise exception
      'password_set_at is maintained by the database, not by the caller.'
      using errcode = 'P0001';
  end if;

  -- ---- Trusted server-side path -------------------------------------------
  -- service_role, a migration, or the bootstrap script. These already bypass
  -- Row Level Security; what follows constrains authenticated sessions.
  if auth.uid() is null then
    return new;
  end if;

  -- The link to a login identity is never editable through the data API.
  -- Re-pointing it would let one person's profile adopt another's session.
  if new.auth_user_id is distinct from old.auth_user_id then
    raise exception
      'The authentication link on a profile cannot be changed through this path.'
      using errcode = 'P0001';
  end if;

  -- Polytos Phase 3. Established once, consulted by both branches below. The
  -- capability is checked alongside the announcement in each, so neither the
  -- announcement nor the capability is sufficient alone.
  v_customer_login :=
    public.user_has_permission('clients:manage_login')
    and public.is_customer_login_profile(old.id)
    and coalesce(
          pg_catalog.current_setting('app.managing_customer_login', true),
          ''
        ) = 'on';

  -- Suspending or reactivating an account is an administrative act. Without
  -- this, a suspended user with a still-valid JWT could restore themselves.
  --
  -- Polytos Phase 3 adds the customer case: turning a customer's portal
  -- access on and off is not staff administration, and it must never become a
  -- route to one. Only 'active' and 'inactive' are reachable, and only on a
  -- profile the predicate admits.
  if new.status is distinct from old.status
     and not public.user_has_permission('users:disable') then
    if not (v_customer_login
            and new.status in ('active', 'inactive')
            and old.status in ('active', 'inactive')) then
      raise exception
        'Changing an account status requires the users:disable capability.'
        using errcode = 'P0001';
    end if;
  end if;

  -- Raising the flag is a password reset, and needs the capability for one.
  --
  -- Polytos Phase 3 adds the customer case, for the same reason: the officer
  -- the customer speaks to is the one who has to be able to help them back in.
  if new.must_change_password and not old.must_change_password
     and not public.user_has_permission('users:reset_password') then
    if not v_customer_login then
      raise exception
        'Requiring a password change needs the users:reset_password capability.'
        using errcode = 'P0001';
    end if;
  end if;

  -- Stamped only by public.record_sign_in(), which announces itself the same
  -- way. A user must not be able to backdate or forge their own sign-in
  -- history, which an administrator reads to spot dormant accounts.
  if new.last_sign_in_at is distinct from old.last_sign_in_at
     and coalesce(
           pg_catalog.current_setting('app.recording_sign_in', true),
           ''
         ) <> 'on' then
    raise exception 'last_sign_in_at is maintained by the sign-in path.'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

comment on function public.profiles_guard_privileged_columns() is
  'BEFORE UPDATE on profiles: column-level authorization. Polytos Phase 3 adds two announced paths for clients:manage_login, each confined to a profile is_customer_login_profile() admits — raising must_change_password, and moving status between active and inactive.';


-- ---------------------------------------------------------------------------
-- 5. Provisioning a customer's online account
--
-- Everything the database can decide is decided here, under one advisory lock
-- keyed on the client, so two officers registering the same customer's account
-- at once cannot both pass their checks and both commit.
--
-- The role is a literal. That is the whole security argument of this function:
-- there is no parameter a caller could point at a privileged role, and no
-- parameter that names a role at all.
--
-- It returns the new profile id and leaves `auth_user_id` null. The
-- application creates the Supabase Auth user and links it, because no SQL path
-- to an `auth.users` row exists. A profile in that state cannot sign in and
-- cannot be signed in to; `current_profile_id()` resolves nothing for it,
-- because `must_change_password` is true from birth.
-- ---------------------------------------------------------------------------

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
  'Polytos Phase 3. Creates a customer portal profile, pins it to the client role, and links it to the client record, under one advisory lock. Requires clients:create_login. The role is a literal, so this cannot create a staff account or assign any other role. Leaves auth_user_id null for the application to link.';

revoke all on function public.provision_client_portal_account(uuid, text, text, text)
  from public, anon;
grant execute on function public.provision_client_portal_account(uuid, text, text, text)
  to authenticated;


-- ---------------------------------------------------------------------------
-- 6. Turning a customer's portal access on and off
--
-- A deactivation writes one column on one profile. It touches no client
-- record, no loan, no savings account, no membership and no repayment — which
-- is the client's requirement in §5, and it holds by construction rather than
-- by care: nothing in the financial schema has a foreign key to a profile's
-- status, and this function's only statement is an UPDATE on `profiles`.
-- ---------------------------------------------------------------------------

create or replace function public.set_client_portal_access(
  p_client_id uuid,
  p_active    boolean
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_profile_id uuid;
  v_moved      integer;
begin
  if not public.user_has_permission('clients:manage_login') then
    raise exception
      'Changing a customer''s portal access requires the clients:manage_login capability.'
      using errcode = 'P0001';
  end if;

  if p_client_id is null or p_active is null then
    raise exception 'A customer and a state are both required.'
      using errcode = 'P0001';
  end if;

  select c.profile_id into v_profile_id
  from public.clients c
  where c.id = p_client_id;

  if not found then
    raise exception 'No such customer.' using errcode = 'P0001';
  end if;

  if v_profile_id is null then
    raise exception 'That customer has no online account.' using errcode = 'P0001';
  end if;

  -- The predicate again, at the point of use. A holder of this capability
  -- cannot reach a staff profile here even if one were somehow linked to a
  -- client record.
  if not public.is_customer_login_profile(v_profile_id) then
    raise exception 'That account is not a customer portal login.'
      using errcode = 'P0001';
  end if;

  perform pg_catalog.set_config('app.managing_customer_login', 'on', true);

  update public.profiles
     set status = case when p_active then 'active' else 'inactive' end
   where id = v_profile_id
     and status in ('active', 'inactive');

  -- Captured here, not tested after the `set_config` below. `PERFORM` sets
  -- `FOUND` itself — `select set_config(...)` returns a row, so `FOUND` is true
  -- however many rows the UPDATE touched — which made an `if not found` check
  -- placed after it dead code that silently accepted a suspended account. Found
  -- by the test that tried to restore one.
  get diagnostics v_moved = row_count;

  perform pg_catalog.set_config('app.managing_customer_login', 'off', true);

  -- A customer whose profile was suspended or archived by staff
  -- administration is not reactivated from here: that is a staff decision and
  -- stays with `users:disable`.
  if v_moved = 0 then
    raise exception
      'That account is suspended or archived. Only the Owner can restore it.'
      using errcode = 'P0001';
  end if;
end;
$$;

comment on function public.set_client_portal_access(uuid, boolean) is
  'Polytos Phase 3. Activates or deactivates a customer''s portal access by moving their profile between active and inactive. Requires clients:manage_login and a profile is_customer_login_profile() admits. Writes one column on profiles and touches no financial record.';

revoke all on function public.set_client_portal_access(uuid, boolean) from public, anon;
grant execute on function public.set_client_portal_access(uuid, boolean) to authenticated;


-- ---------------------------------------------------------------------------
-- 7. Requiring a fresh password on a customer's account
--
-- The database half of an assisted recovery. The application sets the new
-- temporary password in Supabase Auth; this raises the flag, so the account
-- resolves to no identity until the holder replaces it. Order matters and is
-- the application's to get right — the flag is raised **first**, so a failure
-- in Supabase Auth leaves an account that cannot be used rather than one whose
-- password an officer knows and whose data is reachable.
-- ---------------------------------------------------------------------------

create or replace function public.require_client_portal_password_change(
  p_client_id uuid
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_profile_id uuid;
begin
  if not public.user_has_permission('clients:manage_login') then
    raise exception
      'Resetting a customer''s portal password requires the clients:manage_login capability.'
      using errcode = 'P0001';
  end if;

  if p_client_id is null then
    raise exception 'A customer is required.' using errcode = 'P0001';
  end if;

  select c.profile_id into v_profile_id
  from public.clients c
  where c.id = p_client_id;

  if not found then
    raise exception 'No such customer.' using errcode = 'P0001';
  end if;

  if v_profile_id is null then
    raise exception 'That customer has no online account.' using errcode = 'P0001';
  end if;

  if not public.is_customer_login_profile(v_profile_id) then
    raise exception 'That account is not a customer portal login.'
      using errcode = 'P0001';
  end if;

  perform pg_catalog.set_config('app.managing_customer_login', 'on', true);

  -- `password_set_at` is deliberately not supplied: the guard stamps it from
  -- the database clock when the flag rises.
  update public.profiles
     set must_change_password = true
   where id = v_profile_id;

  perform pg_catalog.set_config('app.managing_customer_login', 'off', true);

  return v_profile_id;
end;
$$;

comment on function public.require_client_portal_password_change(uuid) is
  'Polytos Phase 3. Raises must_change_password on a customer''s portal profile, so the account resolves to no identity until its holder sets a new password. Requires clients:manage_login. Returns the profile id so the application can set the temporary password in Supabase Auth.';

revoke all on function public.require_client_portal_password_change(uuid) from public, anon;
grant execute on function public.require_client_portal_password_change(uuid) to authenticated;


-- ---------------------------------------------------------------------------
-- 8. What staff may read about a customer's account
--
-- The client detail page has to say whether an account exists, whether it is
-- active, and whether the customer has yet set their own password. None of
-- that is readable through `profiles`: the SELECT policy there admits a
-- profile's own holder and holders of `users:view`, and the Secretary/Treasurer
-- holds neither for a customer.
--
-- So this is a definer read, and its column list is the disclosure decision.
-- It returns the state of the account and the number it was created against.
-- It returns no password, no hash, no token, and no `auth_user_id` — the
-- application has no use for that value on a screen, and a page that never
-- renders it cannot leak it.
-- ---------------------------------------------------------------------------

create or replace function public.client_portal_account_state(p_client_id uuid)
returns table (
  has_account          boolean,
  profile_id           uuid,
  phone                text,
  full_name            text,
  status               text,
  must_change_password boolean,
  password_set_at      timestamptz,
  last_sign_in_at      timestamptz,
  created_at           timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- Whoever may open the customer's record may read whether that customer can
  -- sign in. It is a fact about the customer, not about the staff directory.
  if not public.user_has_permission('clients:view') then
    raise exception 'Reading a customer''s record requires the clients:view capability.'
      using errcode = 'P0001';
  end if;

  -- Deliberately a plain read of `clients` through the definer, not a check
  -- against the caller's visible rows: the policy on `clients` already decides
  -- which customers a caller may name, and the application has resolved the
  -- customer through it before calling this. Returning the unlinked shape for
  -- an id the caller cannot see discloses nothing, because it is the same
  -- answer an unprovisioned customer gives.
  return query
  select
    p.id is not null,
    p.id,
    p.phone,
    p.full_name,
    p.status,
    p.must_change_password,
    p.password_set_at,
    p.last_sign_in_at,
    p.created_at
  from public.clients c
  left join public.profiles p on p.id = c.profile_id
  where c.id = p_client_id;
end;
$$;

comment on function public.client_portal_account_state(uuid) is
  'Polytos Phase 3. Whether a customer has a portal account and what state it is in, for staff holding clients:view. Returns no credential, no hash and no auth_user_id.';

revoke all on function public.client_portal_account_state(uuid) from public, anon;
grant execute on function public.client_portal_account_state(uuid) to authenticated;


-- ---------------------------------------------------------------------------
-- 9. Say what changed
-- ---------------------------------------------------------------------------

do $$
declare
  v_roles integer;
begin
  select pg_catalog.count(*) into v_roles
  from public.role_permissions
  where permission_key in ('clients:create_login', 'clients:manage_login');

  raise notice
    'Customer online accounts installed. clients:create_login and clients:manage_login held by % role grants; users:create, users:assign_role, users:reset_password and users:disable unchanged.',
    v_roles;
end;
$$;

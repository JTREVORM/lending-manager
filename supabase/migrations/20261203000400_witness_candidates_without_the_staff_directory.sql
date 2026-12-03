-- =============================================================================
-- Polytos Phase 2 — naming a witness without reading the staff directory
-- =============================================================================
--
-- ## What was wrong
--
-- Migration 20261203000100 granted `membership:create` to the
-- Secretary/Treasurer, and enrolment still could not be completed by one. The
-- screen said:
--
--     There is nobody to witness this
--     An acceptance has to be witnessed by another active member of staff,
--     and you are the only one.
--
-- which was false. There were two others signed up and active.
--
-- The cause is the §2.3 failure in its purest form. `listWitnessCandidates()`
-- in `lib/data/savings.ts` reads `public.profiles`, whose select policy is
--
--     id = current_profile_id() or user_has_permission('users:view')
--
-- and its own comment stated the invariant it relied on: *"it reads profiles,
-- where the select policy already requires users:view — which is held by
-- exactly the roles that hold membership:create"*. That was true when it was
-- written. Granting `membership:create` to a role without `users:view` made it
-- false, so RLS filtered every row but the caller's own, the caller is excluded
-- from their own witness list by design, and the list came back empty.
--
-- Nothing raised. The policy filtered, and a filtered read is a successful read
-- that returns nothing — the finding recorded in
-- `docs/polytos-restructuring/PHASE-2-AUTHORIZATION-LAYER-AUDIT.md` §4. So the
-- interface told the operator a plain untruth about the business, which is the
-- same confusion between *not permitted* and *not possible* that §2.2 warns
-- about, arriving from the opposite direction.
--
-- ## Why the obvious fix is the wrong one
--
-- Granting `users:view` to the Secretary/Treasurer would have worked, and would
-- have been a serious mistake. `users:view` is the floor of `/users`, the staff
-- administration screen, and it is what the select policy on `profiles` admits
-- in full: every member of staff's phone number, e-mail address, status and
-- password state. The client's §2.8 asks for proof that a Secretary cannot
-- reach administration screens, and `tests/e2e/specs/phase2-authorization.spec.ts`
-- asserts it. Widening a table read to fill in a dropdown would have traded
-- that away for a convenience.
--
-- ## What this does instead
--
-- A function that returns the two columns the dropdown needs — a colleague's id
-- and their name, which the person at the counter already knows, because they
-- work with them — and nothing else. Gated on `membership:create`, the
-- capability that actually needs a witness.
--
-- The guard remains the control. `membership_terms_acceptances_guard` still
-- refuses an acceptance whose witness is its recorder, so a caller who posts
-- their own id is refused there, as before. This list is a convenience, and it
-- is deliberately a *shorter* list than the truth: it excludes the caller, so
-- the interface never offers a name the database would reject.
--
-- Forward-only. No historical migration is edited, no policy is changed, and
-- `users:view` is granted to nobody.
-- =============================================================================

create or replace function public.witness_candidates()
returns table (profile_id uuid, full_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- The trusted server path does not get a free pass here, because there is no
  -- server-side caller: this exists to fill in a form for a signed-in person.
  if auth.uid() is null then
    raise exception 'Listing witnesses needs a signed-in session.'
      using errcode = 'P0001';
  end if;

  if not public.user_has_permission('membership:create') then
    raise exception
      'Naming a witness for an acceptance requires the membership:create capability.'
      using errcode = 'P0001';
  end if;

  return query
    select p.id, p.full_name
    from public.profiles p
    where p.status = 'active'
      -- Never the caller. `membership_terms_acceptances_guard` refuses a
      -- witness who is also the recorder, and offering a name the database
      -- will reject is worse than offering a shorter list.
      and p.id is distinct from public.current_profile_id()
      -- Staff only. A borrower with a portal account is an active profile and
      -- is not a witness to anything.
      and exists (
        select 1
        from public.user_roles ur
        join public.roles r on r.key = ur.role_key
        where ur.profile_id = p.id
          and r.is_staff
      )
    order by p.full_name
    limit 200;
end;
$$;

comment on function public.witness_candidates() is
  'Active staff other than the caller, as id and name only, for naming the witness to a membership acceptance. Requires membership:create. Deliberately narrower than a read of public.profiles, which would need users:view and would disclose the whole staff directory.';

revoke all on function public.witness_candidates() from public;
revoke all on function public.witness_candidates() from anon;
grant execute on function public.witness_candidates() to authenticated;

-- --- Proof, at migration time ------------------------------------------------
do $$
declare
  v_secretary uuid;
  v_count integer;
begin
  -- The function exists, is a definer, and has an empty search_path.
  if not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'witness_candidates'
      and p.prosecdef
      -- Stored as `search_path=""`, with the empty string quoted, so this is
      -- matched rather than compared: a literal array containment test looks
      -- correct and fails.
      and pg_catalog.array_to_string(p.proconfig, ',') like 'search\_path=%'
  ) then
    raise exception
      'witness_candidates() must be SECURITY DEFINER with an empty search_path.';
  end if;

  -- `anon` cannot call it. A witness list is not public.
  if pg_catalog.has_function_privilege('anon', 'public.witness_candidates()', 'execute')
  then
    raise exception 'anon must not be able to list witnesses.';
  end if;

  -- And the capability it asks for is one the Secretary/Treasurer now holds,
  -- while `users:view` is still one they do not. Both halves matter: the first
  -- is what makes enrolment possible, the second is what keeps the staff
  -- directory shut.
  select pg_catalog.count(*) into v_count
  from public.role_permissions
  where role_key = 'secretary_treasurer'
    and permission_key = 'membership:create';

  if v_count <> 1 then
    raise exception
      'The Secretary/Treasurer must hold membership:create for this function to be reachable.';
  end if;

  select pg_catalog.count(*) into v_count
  from public.role_permissions
  where role_key = 'secretary_treasurer'
    and permission_key = 'users:view';

  if v_count <> 0 then
    raise exception
      'users:view must not have been granted to the Secretary/Treasurer; this function exists so that it need not be.';
  end if;

  raise notice 'witness_candidates() installed; users:view remains withheld.';
end;
$$;

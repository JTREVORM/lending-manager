-- ===========================================================================
-- Polytos Phase 2 — completing an enrolment is not managing a status
--
-- ## What this fixes
--
-- Granting the Secretary/Treasurer `membership:create` was not enough to let
-- them enrol a member, and the reason was three layers down.
--
-- `enrol_member()` is a single transaction doing six things: check the policy
-- is in force, open the membership as `pending`, post the registration fee,
-- record the verified consent, **activate the membership**, and open the
-- savings account. Step five is an ordinary
-- `update public.memberships set status = 'active'`, so it fires
-- `memberships_guard_transition()`, which required `membership:manage_status`
-- for any status change at all.
--
-- The result was a Secretary who passed the `membership:create` check at the
-- top of `enrol_member()` and was then refused by a trigger, with the message
-- "Changing a membership status requires the membership:manage_status
-- capability." — about a status they never asked to change, on a screen about
-- signing somebody up. That is the shape of defect Phase 1 was commissioned to
-- find: four layers agreeing and a fifth refusing.
--
-- ## Why not simply grant `membership:manage_status`
--
-- Because it also suspends, withdraws and marks a member deceased. Handing the
-- counter the power to put a member out, in order to let it sign one up, is
-- the kind of widening the client explicitly forbade.
--
-- ## Why this relaxation is safe
--
-- `pending -> active` is the one transition that is not a judgement. The guard
-- already refuses it, independently and a few lines earlier, unless:
--
--   * `membership_fee_is_posted()` — the registration fee has reached the
--     ledger and the posting has not been reversed; and
--   * `membership_terms_are_accepted()` — there is a *verified* acceptance of
--     the policy version the membership is held to.
--
-- Those checks are untouched and run whatever this one decides. A Secretary
-- can therefore complete an enrolment whose money and consent are both on
-- record, and nothing else.
--
-- Unchanged, and still `membership:manage_status`: active -> suspended,
-- suspended -> active, and any transition to withdrawn or deceased.
--
-- ## Shape of this migration
--
-- The body below is the live definition of `memberships_guard_transition()` as
-- 20261020000900 left it, with one authorization block replaced. Everything
-- else — the transition whitelist, the ADR-050 preconditions, the date
-- stamping, the provenance and attribution refusals, the `membership:update`
-- checks and the `auth.uid() is null` server path — is byte-for-byte as it was.
--
-- Forward-only. 20261020000900 is not edited.
-- ===========================================================================


CREATE OR REPLACE FUNCTION public.memberships_guard_transition()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_allowed text[];
begin
  -- --- Binding on everyone -----------------------------------------------

  if new.membership_number is distinct from old.membership_number then
    raise exception 'A membership number cannot be changed once issued.'
      using errcode = 'P0001';
  end if;

  if new.client_id is distinct from old.client_id then
    raise exception
      'A membership belongs to the client it was opened for. Withdraw it and enrol the other client.'
      using errcode = 'P0001';
  end if;

  -- The branch follows the client, on an update as on an insert. A
  -- membership moved to a branch the client has no relationship with would
  -- put the row outside the branch rule that decides who may read it.
  if new.branch_id is distinct from old.branch_id
     and new.branch_id is distinct from (
       select c.branch_id from public.clients c where c.id = old.client_id
     ) then
    raise exception
      'A membership is held at the client''s own branch. Move the client, and the membership follows.'
      using errcode = 'P0001';
  end if;

  -- A member's terms move only through a recorded re-acceptance.
  if new.policy_version_id is distinct from old.policy_version_id then
    if coalesce(
         pg_catalog.current_setting('app.membership_policy_reacceptance', true), ''
       ) <> old.id::text then
      raise exception
        'A member is held to the policy version they were enrolled under. Record a re-acceptance with accept_membership_policy_version() to move them onto new terms.'
        using errcode = 'P0001';
    end if;

    if not exists (
      select 1
      from public.membership_terms_acceptances a
      where a.membership_id = old.id
        and a.policy_version_id = new.policy_version_id
        and a.verification_status = 'verified'
    ) then
      raise exception
        'Moving a member onto a new policy version needs their verified acceptance of it.'
        using errcode = 'P0001';
    end if;

    if not public.membership_policy_allows(new.policy_version_id, 'enrolment') then
      raise exception
        'A member can only be moved onto a membership policy version that is approved and in force.'
        using errcode = 'P0001';
    end if;
  end if;

  if new.status is distinct from old.status then
    v_allowed := case old.status
      when 'pending'   then array['active', 'withdrawn', 'deceased']
      when 'active'    then array['suspended', 'withdrawn', 'deceased']
      when 'suspended' then array['active', 'withdrawn', 'deceased']
      else array[]::text[]
    end;

    if not (new.status = any (v_allowed)) then
      raise exception
        'A membership cannot move from % to %.', old.status, new.status
        using errcode = 'P0001';
    end if;

    -- --- ADR-050: the two preconditions of becoming a member --------------
    --
    -- Only on the first activation. `suspended -> active` is a restoration of
    -- somebody who was already a member and already met these; re-checking
    -- would mean a member whose fee was later corrected could never be
    -- un-suspended, which is a different policy than the one intended.
    if new.status = 'active' and old.status = 'pending' then
      if not public.membership_fee_is_posted(old.id) then
        raise exception
          'Membership % cannot be activated: its registration fee has not been posted to the ledger, or the posting was reversed.',
          old.membership_number using errcode = 'P0001';
      end if;

      if not public.membership_terms_are_accepted(old.id) then
        raise exception
          'Membership % cannot be activated: there is no verified acceptance of the policy version it is held to.',
          old.membership_number using errcode = 'P0001';
      end if;
    end if;

    -- The date each transition needs, stamped rather than trusted. A caller
    -- that could set `activated_on` freely could backdate a savings
    -- qualification by six months.
    if new.status = 'active' and old.status = 'pending' then
      new.activated_on := coalesce(new.activated_on, public.business_date());
    end if;

    if new.status in ('withdrawn', 'deceased') then
      new.ended_on := coalesce(new.ended_on, public.business_date());
    end if;

    new.status_changed_at := pg_catalog.now();
    new.status_changed_by := public.current_profile_id();
  end if;

  -- The lifecycle dates are set by the transitions above and nowhere else.
  if new.status is not distinct from old.status
     and (new.activated_on is distinct from old.activated_on
          or new.ended_on is distinct from old.ended_on) then
    raise exception
      'Membership dates are stamped by the transition that sets them.'
      using errcode = 'P0001';
  end if;

  -- --- The trusted server path -------------------------------------------
  if auth.uid() is null then
    return new;
  end if;

  -- --- Binding on sessions -----------------------------------------------

  if new.applied_on is distinct from old.applied_on
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'Membership provenance cannot be rewritten.'
      using errcode = 'P0001';
  end if;

  if new.status is not distinct from old.status
     and (new.status_changed_at is distinct from old.status_changed_at
          or new.status_changed_by is distinct from old.status_changed_by) then
    raise exception
      'Status attribution is maintained by the database, not by the caller.'
      using errcode = 'P0001';
  end if;

  if new.status is distinct from old.status then
    -- Polytos Phase 2. Completing an enrolment is not managing a status.
    --
    -- `enrol_member()` is one act from the counter's point of view: take the
    -- fee, capture consent, open the membership, activate it. Step four is an
    -- `update ... set status = 'active'`, so it lands here, and before this it
    -- demanded `membership:manage_status` — a capability that also suspends and
    -- terminates memberships. Granting that to the counter to let it enrol
    -- would have been handing over the power to put a member out in order to
    -- let somebody sign one up.
    --
    -- So `pending -> active` admits `membership:create` as well. It is the
    -- narrowest possible relaxation and it is not a discretionary act: the
    -- block above has already refused this exact transition unless the
    -- registration fee is posted to the ledger and there is a *verified*
    -- acceptance of the policy version in force. Both are re-checked there on
    -- their own account, whatever this check decides.
    --
    -- Every other transition is unchanged and still requires
    -- `membership:manage_status`: active -> suspended, suspended -> active,
    -- and anything -> withdrawn or deceased. Putting a member out, bringing
    -- one back, and recording a death all remain a Manager's or Owner's act.
    if old.status = 'pending' and new.status = 'active' then
      if not (public.user_has_permission('membership:manage_status')
              or public.user_has_permission('membership:create')) then
        raise exception
          'Completing an enrolment requires the membership:create capability.'
          using errcode = 'P0001';
      end if;
    elsif not public.user_has_permission('membership:manage_status') then
      raise exception
        'Changing a membership status requires the membership:manage_status capability.'
        using errcode = 'P0001';
    end if;
  end if;

  if (
       new.notes is distinct from old.notes
    or new.branch_id is distinct from old.branch_id
  ) and not public.user_has_permission('membership:update') then
    raise exception
      'Changing membership details requires the membership:update capability.'
      using errcode = 'P0001';
  end if;

  if new.status is not distinct from old.status
     and new.status_reason is distinct from old.status_reason
     and not public.user_has_permission('membership:update') then
    raise exception
      'Changing membership details requires the membership:update capability.'
      using errcode = 'P0001';
  end if;

  return new;
end;
$function$;

comment on function public.memberships_guard_transition() is
  'Phase 21, extended by Polytos Phase 2. Guards every membership mutation: legal transitions, ADR-050 activation preconditions, date stamping, provenance. pending -> active admits membership:create, because completing an enrolment is not a discretionary status change; every other transition requires membership:manage_status.';


-- ---------------------------------------------------------------------------
-- Prove the relaxation is exactly as narrow as it claims to be
-- ---------------------------------------------------------------------------

do $$
begin
  if pg_catalog.strpos(
       pg_catalog.pg_get_functiondef('public.memberships_guard_transition'::regproc),
       'membership:create') = 0 then
    raise exception
      'The membership transition guard was not replaced: it does not mention membership:create.';
  end if;

  if pg_catalog.strpos(
       pg_catalog.pg_get_functiondef('public.memberships_guard_transition'::regproc),
       'membership:manage_status') = 0 then
    raise exception
      'The membership transition guard lost its membership:manage_status check.';
  end if;

  -- The counter must still not hold the wider capability.
  if exists (
    select 1 from public.role_permissions
    where role_key = 'secretary_treasurer'
      and permission_key in ('membership:manage_status', 'membership:manage_policies')
  ) then
    raise exception
      'The Secretary/Treasurer must not hold membership:manage_status or membership:manage_policies.';
  end if;
end $$;

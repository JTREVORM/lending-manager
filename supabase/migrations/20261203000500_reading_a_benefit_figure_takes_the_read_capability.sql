-- =============================================================================
-- Reading a member's medical benefit position takes the read capability
-- =============================================================================
--
-- ## What was wrong
--
-- Opening any membership record as a Secretary/Treasurer produced the error
-- boundary: *"The page could not be loaded. Nothing has been saved."* The whole
-- screen, not a panel.
--
-- `/membership/[membershipId]` renders `MemberPolicyPosition`, which is
-- correctly gated — `canBenefits={contextCan(context, 'benefits:view')}` — and
-- the Secretary/Treasurer holds `benefits:view`. So the page called
-- `member_benefit_position()`, which checks `benefits:view` and admits them,
-- and which then calls `medical_benefit_consumed()`, which demanded
-- `benefits:assess` or `benefits:approve` and raised `42501`.
-- `getMemberPolicyPosition` throws on error rather than degrading, and the
-- boundary caught it.
--
-- The same two-layer shape as the other Phase 2 findings: a capability checked
-- in the function the caller reaches and checked *differently* in the function
-- it reaches in turn. The outer gate said yes, the inner gate said no, and the
-- disagreement surfaced as a crash rather than as a refusal.
--
-- ## This is not a Phase 2 regression
--
-- `benefits:view` has been held by the Secretary/Treasurer since
-- `20261022000100_benefit_permissions.sql`, and `membership:view` since the
-- membership register was built. A Secretary could already open a membership
-- record before Phase 2 and it already crashed. Phase 2's grants touched
-- nothing in the benefits module — `20261203000100` does not contain the word.
--
-- What Phase 2 did was put a browser in front of the screen as that role for
-- the first time. The defect is corrected here rather than deferred to the
-- benefits phase because it sits directly across a Phase 2 acceptance
-- scenario: enrolling a member ends on the member's record, so P2-04 cannot
-- pass while the record does not render.
--
-- ## Why admitting `benefits:view` is the right fix
--
-- `medical_benefit_consumed()` is `STABLE` and returns two numbers: how much
-- medical benefit this member has consumed in a period, and over how many
-- claims. It is a *read*, and `benefits:view` is the capability for reading
-- benefits — it already opens the member's claims, which is the detail these
-- two numbers summarise. Admitting it discloses nothing that the holder could
-- not already read, one claim at a time.
--
-- It is also the figure a front-office question needs. *"How much of my medical
-- cover is left this year?"* is asked at the counter, and answering it is not
-- assessing a claim.
--
-- `benefits:assess` and `benefits:approve` remain required for everything that
-- *decides*: assessing a claim against the cap, approving it, and paying it.
-- Those checks are in their own functions and are untouched. Widening a read
-- does not widen a decision.
--
-- ## Why not fix it in the page instead
--
-- The page could have been taught to skip the consumption figure for a caller
-- holding only `benefits:view`. That would have silently shown a member's
-- benefit position with the consumed total missing, which reads as "nothing
-- consumed" — a wrong number is worse than a crash. And it would have left the
-- mismatch in place for the next caller.
--
-- Forward-only. The signature is identical, so this replaces the function
-- rather than creating an overload.
-- =============================================================================

create or replace function public.medical_benefit_consumed(
  p_membership_id uuid,
  p_period_from date,
  p_period_to date,
  p_exclude_claim_id uuid default null::uuid
)
returns table (consumed_amount bigint, consumed_claims integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- A check about a *session*, so it is skipped where there is none:
  -- `auth.uid()` is NULL for migrations, for `service_role` and for the test
  -- harness, and refusing those would make the figure unreadable by the
  -- trusted path that has no capabilities to hold. Every other rule in this
  -- file is stated above its trusted-path exemption; this one *is* the
  -- session rule, which is why it sits inside it.
  --
  -- `benefits:view` was added to this list in 20261203000500. It is the
  -- capability for reading benefits, and this function reads. The two that
  -- follow it are the capabilities for deciding, and they are still what the
  -- assessment and approval functions require.
  if auth.uid() is not null
     and not public.user_has_permission('benefits:view')
     and not public.user_has_permission('benefits:assess')
     and not public.user_has_permission('benefits:approve') then
    raise exception 'permission denied for benefit consumption'
      using errcode = '42501';
  end if;

  return query
    select
      coalesce(pg_catalog.sum(
        coalesce(c.approved_amount, c.assessed_amount)), 0)::bigint,
      pg_catalog.count(*)::integer
    from public.benefit_claims c
    where c.membership_id = p_membership_id
      and c.claim_type = 'medical'
      and c.status in ('assessed', 'approved', 'paid')
      and c.event_date between p_period_from and p_period_to
      and (p_exclude_claim_id is null or c.id <> p_exclude_claim_id);
end;
$$;

-- --- Proof, at migration time ------------------------------------------------
do $$
declare
  v_body text;
begin
  select p.prosrc into v_body
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'medical_benefit_consumed';

  if pg_catalog.strpos(v_body, 'benefits:view') = 0 then
    raise exception 'medical_benefit_consumed() must admit benefits:view.';
  end if;

  -- And the two decision capabilities are still named, so this widened the
  -- read without removing anything.
  if pg_catalog.strpos(v_body, 'benefits:assess') = 0
     or pg_catalog.strpos(v_body, 'benefits:approve') = 0 then
    raise exception
      'medical_benefit_consumed() must still name benefits:assess and benefits:approve.';
  end if;

  -- The Secretary/Treasurer reads benefits and decides nothing. Both halves
  -- are the point of this migration.
  if not exists (
    select 1 from public.role_permissions
    where role_key = 'secretary_treasurer' and permission_key = 'benefits:view'
  ) then
    raise exception
      'The Secretary/Treasurer is expected to hold benefits:view; this fix assumes it.';
  end if;

  if exists (
    select 1 from public.role_permissions
    where role_key = 'secretary_treasurer'
      and permission_key in ('benefits:assess', 'benefits:approve', 'benefits:pay')
  ) then
    raise exception
      'The Secretary/Treasurer must not hold a benefit decision capability.';
  end if;

  raise notice
    'medical_benefit_consumed() now admits benefits:view; decisions unchanged.';
end;
$$;

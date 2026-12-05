-- ===========================================================================
-- Polytos Phase 8, Track A. The terms reach the members already enrolled.
--
-- ## The defect this repairs
--
-- Phase 8 replaced the policy workflow with Membership Settings: an Owner
-- saves a section and the save mints a new policy version, puts it in force
-- and supersedes the one before it. That is the internal versioning §2 keeps
-- for historical integrity, and it works.
--
-- What did not work is everybody who was already enrolled. Three things were
-- true at once before this migration:
--
--   1. The eight `is_*_enabled` columns on `membership_policy_versions` are
--      generated, and each begins `status = 'active'`. They were built to
--      answer "is this the version the business is running on, and is it
--      complete enough to permit X" — one question in one column.
--   2. A membership, a savings account and a benefit claim each freeze the
--      version they were created under.
--   3. `membership_policy_allows()` — the gate every posting function
--      consults — read those generated columns.
--
-- So the moment an Owner changed the registration fee, the version nine
-- members were frozen to turned `superseded`, every gate on it read false,
-- and `membership_policy_allows()` refused: no savings deposit, no member
-- loan application or approval, no assessment of a claim already recorded,
-- and a portal with its Benefits section gone. A fee change closed the
-- programme to its own members, silently, until somebody ran the manual
-- transition batch over the whole book — which is the workflow Phase 8 was
-- authorized to remove.
--
-- The full browser regression found it at `phase3-portal.spec.ts` P3-N,
-- which runs after the settings suite and is the first scenario in the run
-- to read a member's own screen after an Owner has saved something.
--
-- ## What this migration separates
--
-- Two questions were conflated, and they are pulled apart here:
--
--   - **Are these terms complete?** A property of the terms. A version whose
--     nine decisions are answered and which was approved permits savings
--     whether or not it is the version in force today. That is
--     `policy_terms_permit()`, and `membership_policy_allows()` is rebuilt on
--     it, so a member on frozen terms keeps operating under them and a claim
--     recorded in November is still assessable in December.
--   - **Which terms govern this member now?** A present-tense question, and
--     from Phase 8 the answer is the terms in force — not the terms they
--     enrolled under. §8 asks that a change affecting future applications be
--     distinguished from one reaching existing members: a new application by
--     an existing member is a future application, and the rate the Owner just
--     set is the rate it is quoted at. `membership_governing_policy()` now
--     answers the present tense with the version in force, so the figures
--     move forward on their own and nobody is asked to manage a transition.
--     A past date still answers with the terms the member was enrolled
--     under, because what a month of savings was judged against does not
--     change retrospectively.
--
-- A draft is still refused, because `approved_at` is still required. Nothing
-- recorded is recomputed: the loan carries its own rate and schedule, a claim
-- carries the version it was made under, a savings month is still judged
-- against the minimum in force in that month, and the generated columns keep
-- their original meaning for the one screen that asks it — the configuration
-- history, which is about which version is current.
--
-- An explicit assignment from the retired transition workflow is still
-- honoured, and still answered first: a business that recorded signed
-- acceptances keeps that record and it still means what it said.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- Are these terms complete enough to permit an activity?
-- ---------------------------------------------------------------------------
--
-- The same conjunctions the generated columns carry, minus `status`. Kept as
-- one function rather than eight more generated columns, because a generated
-- column cannot be redefined without dropping it, and dropping a column that
-- two views select and the whole book depends on is a worse trade than one
-- `stable` function the planner can inline.
create or replace function public.policy_terms_permit(
  p_version_id uuid,
  p_activity text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_activity
    when 'enrolment' then true
    when 'savings' then
      v.qualifying_months_consecutive is not null
      and v.savings_withdrawal_with_active_loan is not null
    when 'lending' then
      v.qualifying_months_consecutive is not null
      and v.savings_withdrawal_with_active_loan is not null
      and v.interest_basis is not null
      and v.interest_method is not null
      and v.savings_to_loan_multiplier_bps is not null
    when 'benefits' then
      v.medical_benefit_cap_mode is not null
      and v.medical_benefit_claims_per_year is not null
      and v.benefit_qualification_basis is not null
      and v.medical_benefit_year_basis is not null
      and v.death_confirmations_required is not null
    when 'medical_benefit' then
      v.medical_benefit_cap_mode is not null
      and v.medical_benefit_claims_per_year is not null
      and v.benefit_qualification_basis is not null
      and v.medical_benefit_year_basis is not null
    when 'condolence_benefit' then
      v.benefit_qualification_basis is not null
      and v.death_confirmations_required is not null
    when 'bereavement_benefit' then
      v.benefit_qualification_basis is not null
      and v.death_confirmations_required is not null
    when 'profit_sharing' then
      v.profit_distribution_basis is not null
    else null
  end
  and v.approved_at is not null
  from public.membership_policy_versions v
  where v.id = p_version_id;
$$;

comment on function public.policy_terms_permit(uuid, text) is
  'Polytos Phase 8. Whether one policy version''s terms are complete enough to permit an activity: the conjunctions the generated is_*_enabled columns carry, without their status = ''active'' term. A property of the terms, so a member frozen to superseded terms keeps operating under them and a claim already recorded stays assessable. A draft is still refused, because approval is still required. NULL for an activity name that does not exist, and NULL for a version that does not exist — membership_policy_allows() turns both into a refusal.';

revoke all on function public.policy_terms_permit(uuid, text) from public, anon;
grant execute on function public.policy_terms_permit(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- The gate every posting function consults, rebuilt on the terms
-- ---------------------------------------------------------------------------
--
-- Same signature, same error for an activity that does not exist, same date
-- rule. The only change is what it reads: the terms, rather than the terms
-- and the row's currency together.
create or replace function public.membership_policy_allows(
  p_version_id uuid,
  p_activity text
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.membership_policy_versions%rowtype;
begin
  if p_activity is null or p_activity not in (
       'enrolment', 'savings', 'lending', 'benefits', 'profit_sharing',
       'medical_benefit', 'condolence_benefit', 'bereavement_benefit'
     ) then
    raise exception
      'There is no membership activity called %. The gates are enrolment, savings, lending, benefits, medical_benefit, condolence_benefit, bereavement_benefit and profit_sharing.',
      coalesce(p_activity, '(null)') using errcode = 'P0001';
  end if;

  if p_version_id is null then
    return false;
  end if;

  select * into v
  from public.membership_policy_versions
  where id = p_version_id;

  if not found then
    return false;
  end if;

  -- Terms that have not started yet govern nothing, whatever they say.
  if v.effective_from is null or v.effective_from > public.business_date() then
    return false;
  end if;

  return coalesce(public.policy_terms_permit(p_version_id, p_activity), false);
end;
$$;

comment on function public.membership_policy_allows(uuid, text) is
  'Polytos Phase 4, rebuilt by Phase 8. Whether a policy version permits an activity: its terms are complete (policy_terms_permit), it was approved, and its effective date has arrived. Deliberately no longer "and it is the current version": a member, a savings account and a claim each freeze the version they were created under, and a settings save supersedes it — so reading currency here closed the programme to its own members every time an Owner changed a figure.';

grant execute on function public.membership_policy_allows(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Which terms govern a membership on a date
-- ---------------------------------------------------------------------------
create or replace function public.membership_governing_policy(
  p_membership_id uuid,
  p_as_of date default null
)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_membership public.memberships%rowtype;
  v_on_date date;
  v_assigned uuid;
  v_in_force uuid;
begin
  select * into v_membership from public.memberships where id = p_membership_id;

  if not found then
    return null;
  end if;

  v_on_date := coalesce(p_as_of, public.business_date());

  -- An assignment the retired transition workflow recorded, if there is one.
  -- Still honoured, and still first: a business that moved its book onto
  -- particular terms, with signed acceptances, has that record and it means
  -- what it said.
  select a.policy_version_id into v_assigned
  from public.membership_policy_assignments a
  where a.membership_id = p_membership_id
    and a.effective_from <= v_on_date
  order by a.effective_from desc, a.created_at desc
  limit 1;

  if v_assigned is not null then
    return v_assigned;
  end if;

  -- A date in the past is a historical question, and the answer to a
  -- historical question does not move: the version the member was enrolled
  -- under is what governed them then, which is what every qualifying month
  -- already saved is judged against. An ended membership is historical too,
  -- however the date is phrased — it keeps the terms it ended under.
  if v_on_date < public.business_date()
     or (v_membership.ended_on is not null
         and v_membership.ended_on < public.business_date()) then
    return v_membership.policy_version_id;
  end if;

  -- And the present tense, which is the one Phase 8 changes: the terms the
  -- business is running on now. `membership_policy_versions_one_active`
  -- allows exactly one, so there is nothing to choose between.
  select pv.id into v_in_force
  from public.membership_policy_versions pv
  where pv.status = 'active'
  limit 1;

  return coalesce(v_in_force, v_membership.policy_version_id);
end;
$$;

comment on function public.membership_governing_policy(uuid, date) is
  'Polytos policy update, redefined by Phase 8. Which policy version governs a membership: an assignment the transition workflow recorded, else — for a past date, or a membership that has ended — the version the member was enrolled under, else the version in force now. Answering "as of" is still the whole point, and a month saved under the old minimum is still judged against the old minimum. What changed is the present tense: a saved setting reaches the members already enrolled, instead of leaving them frozen to terms the save superseded, which was closing the programme to its own members every time an Owner changed a figure.';

grant execute on function public.membership_governing_policy(uuid, date) to authenticated;

-- ---------------------------------------------------------------------------
-- Which terms govern a savings account on a date
-- ---------------------------------------------------------------------------
create or replace function public.savings_account_governing_policy(
  p_savings_account_id uuid,
  p_as_of date default null
)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_account public.savings_accounts%rowtype;
  v_assigned uuid;
  v_in_force uuid;
  v_as_of date;
begin
  select * into v_account
  from public.savings_accounts where id = p_savings_account_id;

  if not found then
    return null;
  end if;

  v_as_of := coalesce(p_as_of, public.business_date());

  -- Before the account existed, and on the day it opened, the account's own
  -- frozen version is the answer whatever the membership has done since. An
  -- account opened in October is on October's terms in October.
  if v_as_of < v_account.opened_on then
    return v_account.policy_version_id;
  end if;

  select a.policy_version_id into v_assigned
  from public.membership_policy_assignments a
  where a.membership_id = v_account.membership_id
    and a.effective_from <= v_as_of
    -- An assignment that predates the account does not reach back into it:
    -- the account was opened under its own version and that is the earliest
    -- thing governing it.
    and a.effective_from >= v_account.opened_on
  order by a.effective_from desc, a.created_at desc
  limit 1;

  if v_assigned is not null then
    return v_assigned;
  end if;

  -- Polytos Phase 8, and the same division the membership makes. A month
  -- already saved is judged against the minimum that was in force when it was
  -- saved, so a date in the past resolves to the account's own frozen
  -- version and no settings change reaches back over it. Today's question —
  -- may this member deposit, what is the minimum now — resolves to the terms
  -- the business is running on.
  if v_as_of < public.business_date() then
    return v_account.policy_version_id;
  end if;

  select pv.id into v_in_force
  from public.membership_policy_versions pv
  where pv.status = 'active'
  limit 1;

  return coalesce(v_in_force, v_account.policy_version_id);
end;
$$;

comment on function public.savings_account_governing_policy(uuid, date) is
  'Polytos policy update, redefined by Phase 8. Which policy version governs a savings account on a date. Resolved through the membership — an account belongs to one, and two accounts of one member on different policies would be a state nobody could explain — but never earlier than the account''s own frozen version, so neither a transition nor a settings change reaches back over months already saved. Today resolves to the terms in force now; any earlier date resolves to the terms the account was opened under.';

grant execute on function public.savings_account_governing_policy(uuid, date) to authenticated;

-- ---------------------------------------------------------------------------
-- The retired transition workflow, still working where a business used it
-- ---------------------------------------------------------------------------
--
-- Neither of these is reachable from the interface any more: §2 removed the
-- screens, and §7's workflow is one Save. They are kept because §12 asks that
-- the historical configuration records be preserved and their audit access
-- kept, and a business that moved its book onto particular terms with signed
-- acceptances must be able to read that back and finish an interrupted batch.
--
-- Both of them ask "which terms is this member on", and both had to be told
-- the difference Phase 8 draws, or each would have answered with the very
-- terms it was about to move the member onto.

create or replace function public.transition_membership_to_policy(
  p_transition_id uuid,
  p_membership_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_transition public.membership_policy_transitions;
  v_membership public.memberships;
  v_current    uuid;
  v_acceptance public.membership_terms_acceptances;
  v_actor      uuid;
  v_label      text;
  v_existing   uuid;
  v_id         uuid;
begin
  v_actor := public.current_profile_id();
  v_label := public.audit_actor_label();

  if v_actor is null and auth.uid() is not null then
    raise exception
      'A policy transition must be carried out by a signed-in member of staff.'
      using errcode = 'P0001';
  end if;

  if auth.uid() is not null
     and not public.user_has_permission('membership_policy:manage') then
    raise exception
      'Moving a membership onto a new policy version requires the membership_policy:manage capability.'
      using errcode = '42501';
  end if;

  select * into v_transition
  from public.membership_policy_transitions where id = p_transition_id for update;

  if not found then
    raise exception 'No such policy transition.' using errcode = 'P0001';
  end if;

  if v_transition.status not in ('previewed', 'in_progress') then
    raise exception
      'Transition % is %. A closed batch moves nobody.',
      v_transition.transition_number, v_transition.status using errcode = 'P0001';
  end if;

  -- Serialise this membership against a concurrent move of the same one. The
  -- unique index would catch it anyway; the lock turns a constraint violation
  -- into an orderly no-op, which is what a resumable batch needs.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('policy_transition:' || p_membership_id::text)
  );

  select * into v_membership
  from public.memberships where id = p_membership_id;

  if not found then
    raise exception 'No such membership.' using errcode = 'P0001';
  end if;

  if not public.user_can_see_branch(v_membership.branch_id) then
    raise exception
      'You cannot move that branch''s members onto a new policy version.'
      using errcode = '42501';
  end if;

  if v_membership.status not in ('active', 'suspended') then
    raise exception
      'Membership % is %. A policy transition moves the live book; an ended membership keeps the terms it ended under.',
      v_membership.membership_number, v_membership.status using errcode = 'P0001';
  end if;

  -- Requirement 13. Already moved by this batch, or already governed by the
  -- target: return the existing assignment and write nothing.
  select id into v_existing
  from public.membership_policy_assignments
  where membership_id = p_membership_id
    and policy_version_id = v_transition.to_version_id
    and effective_from = v_transition.effective_on;

  if v_existing is not null then
    return v_existing;
  end if;

  -- Polytos Phase 8. What this member was last *moved onto*, which is not
  -- the same question as what governs them. From Phase 8 the terms in force
  -- govern every live member the moment they come into force, so resolving
  -- the governing policy here would answer "the target" every time and this
  -- guard would refuse every batch — including the first one, before any
  -- assignment existed. What it is actually guarding against is a second row
  -- saying what an earlier row already said, so it reads the assignments:
  -- the last one recorded, or the terms the member was enrolled under if the
  -- business has never run a transition.
  select a.policy_version_id into v_current
  from public.membership_policy_assignments a
  where a.membership_id = p_membership_id
    and a.effective_from <= v_transition.effective_on
  order by a.effective_from desc, a.created_at desc
  limit 1;

  v_current := coalesce(v_current, v_membership.policy_version_id);

  if v_current = v_transition.to_version_id then
    raise exception
      'Membership % was already moved onto version % on %.',
      v_membership.membership_number, v_transition.to_version,
      v_transition.effective_on using errcode = 'P0001';
  end if;

  -- Requirement 7 and 8. The member has to have been shown these terms and
  -- agreed to them. `membership_terms_acceptances` is the existing record of
  -- exactly that, with its signature, witness and verification status.
  select * into v_acceptance
  from public.membership_terms_acceptances
  where membership_id = p_membership_id
    and policy_version_id = v_transition.to_version_id;

  if not found or v_acceptance.verification_status <> 'verified' then
    raise exception
      'Membership % has not accepted the terms of policy version %. A member is not moved onto terms they have not agreed to.',
      v_membership.membership_number, v_transition.to_version
      using errcode = 'P0001';
  end if;

  if v_transition.effective_on < (v_acceptance.accepted_at at time zone 'Africa/Kampala')::date then
    raise exception 'Governing terms cannot predate the member''s verified acceptance.'
      using errcode = 'P0001';
  end if;

  insert into public.membership_policy_assignments (
    membership_id, policy_version_id, policy_version, effective_from,
    previous_version_id, transition_id, acceptance_id,
    reason, assigned_by, assigned_by_label
  )
  values (
    p_membership_id, v_transition.to_version_id, v_transition.to_version,
    v_transition.effective_on,
    v_current, p_transition_id, v_acceptance.id,
    'Transition ' || v_transition.transition_number || ' onto policy version '
      || v_transition.to_version,
    v_actor, v_label
  )
  returning id into v_id;

  update public.membership_policy_transitions
     set status = 'in_progress',
         transitioned_count = transitioned_count + 1
   where id = p_transition_id;

  return v_id;
end;
$$;

comment on function public.transition_membership_to_policy(uuid, uuid) is
  'Polytos policy update, amended by Phase 8. Moves one membership onto the batch''s target version by appending a dated assignment, after checking that the member has accepted those terms. The "already moved" guard reads the assignments rather than the resolved governing policy, because since Phase 8 the terms in force govern every live member on their own. Writes nothing to memberships, savings_accounts or savings_transactions: the original policy, the account identities, the history and the balances are all untouched. Idempotent per membership, so an interrupted batch is finished by running it again.';

revoke all on function public.transition_membership_to_policy(uuid, uuid) from public, anon;
grant execute on function public.transition_membership_to_policy(uuid, uuid)
  to authenticated;

create or replace function public.accept_membership_policy_version(
  p_membership_id uuid,
  p_policy_version_id uuid,
  p_consent_method text,
  p_signature_name text,
  p_signature_path text default null,
  p_witness_profile_id uuid default null,
  p_challenge_id uuid default null,
  p_accepted_place text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_membership public.memberships%rowtype;
  v_target     public.membership_policy_versions%rowtype;
  v_current    public.membership_policy_versions%rowtype;
  v_client     public.clients%rowtype;
  v_acceptance uuid;
begin
  if auth.uid() is not null
     and not public.user_has_permission('membership:manage_policies') then
    raise exception
      'Moving a member onto new terms requires the membership:manage_policies capability.'
      using errcode = 'P0001';
  end if;

  select * into v_membership
  from public.memberships
  where id = p_membership_id
  for update;

  if not found then
    raise exception 'No such membership.' using errcode = 'P0001';
  end if;

  if not public.user_can_see_branch(v_membership.branch_id) then
    raise exception 'You cannot record that branch''s policy acceptances.'
      using errcode = '42501';
  end if;

  if v_membership.status not in ('pending', 'active', 'suspended') then
    raise exception
      'Membership % has ended. Its terms are history and are not re-accepted.',
      v_membership.membership_number using errcode = 'P0001';
  end if;

  select * into v_target
  from public.membership_policy_versions
  where id = p_policy_version_id;

  if not found then
    raise exception 'No such membership policy version.' using errcode = 'P0001';
  end if;

  if p_policy_version_id = v_membership.policy_version_id then
    raise exception
      'Membership % is already held to version %.',
      v_membership.membership_number, v_target.version using errcode = 'P0001';
  end if;

  if not public.membership_policy_allows(p_policy_version_id, 'enrolment') then
    raise exception
      'Policy version % is not approved and in force, so nobody can be moved onto it.',
      v_target.version using errcode = 'P0001';
  end if;

  -- Polytos Phase 8. The terms this membership is *held to* — the row two
  -- checks above calls by that name — rather than the terms resolved as
  -- governing it. Since Phase 8 the version in force governs every live
  -- member as soon as it is in force, so resolving here would compare the
  -- target against itself and let a backdated version through. What the rule
  -- is for is the member's own contract: nobody is moved onto terms that took
  -- effect before the ones they signed.
  select * into v_current
  from public.membership_policy_versions
  where id = v_membership.policy_version_id;

  if v_target.effective_from < v_current.effective_from then
    raise exception
      'Policy version % took effect before version %, which membership % is already held to.',
      v_target.version, v_current.version, v_membership.membership_number
      using errcode = 'P0001';
  end if;

  select * into v_client from public.clients where id = v_membership.client_id;

  -- The evidence. Handed to the same guard the enrolment acceptance goes
  -- through, which verifies it and sets `verification_status` itself — so a
  -- caller cannot assert consent here any more than they can there. If it
  -- cannot be verified the guard raises, and the member stays on the terms
  -- they already hold.
  insert into public.membership_terms_acceptances
    (membership_id, policy_version_id, accepted_at, signature_name,
     consent_method, signature_path, witness_profile_id, challenge_id,
     member_profile_id, accepted_place)
  values
    (p_membership_id, p_policy_version_id, pg_catalog.now(), p_signature_name,
     p_consent_method, p_signature_path, p_witness_profile_id, p_challenge_id,
     case when p_consent_method = 'member_portal' then v_client.profile_id end,
     nullif(pg_catalog.btrim(coalesce(p_accepted_place, '')), ''))
  returning id into v_acceptance;

  -- Consent and changing governing terms are distinct operations. The dated
  -- assignment is written only by transition_membership_to_policy.
  return v_acceptance;
end;
$$;

comment on function public.accept_membership_policy_version(
  uuid, uuid, text, text, text, uuid, uuid, text
) is
  'Polytos Phase 1, amended by Phase 8. Records a member''s verified acceptance of a policy version and nothing else: consent and changing governing terms are distinct operations, and the dated assignment is written only by transition_membership_to_policy. Backdating is measured against the version the membership is held to — its own contract — rather than against the version resolved as governing it, which since Phase 8 is the one in force.';

revoke all on function public.accept_membership_policy_version(
  uuid, uuid, text, text, text, uuid, uuid, text
) from public, anon;
grant execute on function public.accept_membership_policy_version(
  uuid, uuid, text, text, text, uuid, uuid, text
) to authenticated;

-- ---------------------------------------------------------------------------
-- A member may read the terms that govern them now
-- ---------------------------------------------------------------------------
--
-- `membership_policy_versions_select` let a member read exactly one row: the
-- version named by their membership's `policy_version_id`. That was the whole
-- of "the terms I am bound by" until this migration, and it is not any more.
--
-- The consequence, found in a browser: `membership_register` joins the version
-- governing the membership and runs `security_invoker`, so for a signed-in
-- customer the join is subject to this policy. Resolving forward meant the
-- row it joined was one the customer could not read, the join produced
-- nothing, their register row vanished — and with it the Membership, Savings
-- and Benefits sections of their own portal, because `getPortalFeatures`
-- reads them off that row.
--
-- So the self-clause now covers both: the terms they were enrolled under, and
-- the terms governing them today. Still scoped to versions they are actually
-- bound by, and still no wider — a draft the business is preparing is nobody's
-- terms yet, and `membership_governing_policy` never returns one.
drop policy if exists membership_policy_versions_select
  on public.membership_policy_versions;

create policy membership_policy_versions_select
  on public.membership_policy_versions
  for select
  to authenticated
  using (
    (select public.user_has_permission('membership:view'))
    or exists (
      select 1
      from public.memberships m
      join public.clients c on c.id = m.client_id
      where c.profile_id is not null
        and c.profile_id = (select public.current_profile_id())
        and (
          m.policy_version_id = membership_policy_versions.id
          or public.membership_governing_policy(m.id) = membership_policy_versions.id
        )
    )
  );

comment on policy membership_policy_versions_select on public.membership_policy_versions is
  'Staff holding membership:view read the published policy. A member reads the version they were enrolled under and the version governing them now — since Phase 8 those are two different rows, and the second one is what their own portal is built from. No other row: a draft the business is preparing is nobody''s terms yet.';

-- ---------------------------------------------------------------------------
-- The two views that read a member's own terms
-- ---------------------------------------------------------------------------
create or replace view public.membership_register
with (security_invoker = true) as
select
  m.id,
  m.membership_number,
  m.client_id,
  c.client_number,
  c.full_name,
  c.phone,
  c.village_area,
  c.district,
  c.status                as client_status,
  m.branch_id,
  b.name                  as branch_name,
  m.status,
  m.status_reason,
  m.status_changed_at,
  m.applied_on,
  m.activated_on,
  m.ended_on,
  public.membership_governing_policy(m.id) as policy_version_id,
  v.version               as policy_version,
  -- The gates, one per activity, as the version governing this member
  -- computes them. Not `is_financially_enabled`: that is one boolean about
  -- five different activities, and a member screen that showed it would say
  -- "no" about a version under which enrolment and savings are both open.
  -- "Has it started" is deliberately absent here too — the register is a
  -- list of members, not the gate a posting consults, and that gate is
  -- `membership_policy_allows()`.
  public.policy_terms_permit(v.id, 'enrolment')   as policy_enrolment_enabled,
  public.policy_terms_permit(v.id, 'savings')     as policy_savings_enabled,
  public.policy_terms_permit(v.id, 'lending')     as policy_member_lending_enabled,
  public.policy_terms_permit(v.id, 'benefits')    as policy_benefits_enabled,
  -- One per benefit, because the policy update split the gate. A member
  -- screen that said "benefits: no" while a condolence claim was payable
  -- would be the single-switch mistake showing through to the counter.
  public.policy_terms_permit(v.id, 'medical_benefit')     as policy_medical_benefit_enabled,
  public.policy_terms_permit(v.id, 'condolence_benefit')  as policy_condolence_benefit_enabled,
  public.policy_terms_permit(v.id, 'bereavement_benefit') as policy_bereavement_benefit_enabled,
  public.policy_terms_permit(v.id, 'profit_sharing') as policy_profit_sharing_enabled,
  m.notes,
  m.created_at,
  m.updated_at
from public.memberships m
join public.clients c on c.id = m.client_id
join public.membership_policy_versions v on v.id = public.membership_governing_policy(m.id)
left join public.branches b on b.id = m.branch_id;

create or replace view public.member_loan_eligibility
with (security_invoker = true) as
with savings as (
  select
    sa.id                                                as savings_account_id,
    sa.membership_id,
    sa.account_number,
    sa.status                                            as savings_account_status,
    coalesce(pg_catalog.sum(t.signed_amount), 0)::bigint  as balance
  from public.savings_accounts sa
  left join public.savings_transactions t
    on t.savings_account_id = sa.id
   and t.value_date <= public.business_date()
  group by sa.id, sa.membership_id, sa.account_number, sa.status
),
qualifying as (
  select
    c.savings_account_id,
    pg_catalog.count(*) filter (where c.meets_minimum)::integer as qualifying_months
  from public.member_savings_contributions c
  where c.contribution_month <= pg_catalog.date_trunc('month', public.business_date())::date
  group by c.savings_account_id
),
pending_out as (
  -- What the member has asked for and a supervisor has approved but nobody
  -- has paid yet. Still in the balance, and not available to secure a loan,
  -- because it is on its way out.
  select
    r.savings_account_id,
    pg_catalog.sum(r.amount)::bigint as pending
  from public.savings_withdrawal_requests r
  where r.status in ('pending', 'approved')
  group by r.savings_account_id
),
obligations as (
  select
    l.client_id,
    pg_catalog.count(*) filter (where l.status = 'active')::integer as active_loan_count,
    pg_catalog.count(*) filter (
      where l.status in ('approved', 'active') and l.membership_id is not null
    )::integer                                                      as member_loan_count,
    coalesce(pg_catalog.sum(b.principal_remaining) filter (
      where l.status = 'active'), 0)::bigint                        as outstanding_principal
  from public.loans l
  left join public.loan_balances b on b.loan_id = l.id
  group by l.client_id
)
select
  m.id                                        as membership_id,
  m.membership_number,
  m.client_id,
  m.branch_id,
  m.status                                    as membership_status,
  cl.full_name,
  cl.client_number,
  v.id                                        as policy_version_id,
  v.version                                   as policy_version,
  v.savings_qualifying_months                 as months_required,
  v.qualifying_months_consecutive             as must_be_consecutive,
  v.savings_to_loan_multiplier_bps            as multiplier_bps,
  v.member_loan_interest_rate_bps             as interest_rate_bps,
  v.interest_basis,
  v.interest_method,
  v.member_loan_max_term_months               as max_term_months,
  v.member_loan_weekly_cadence_max_months     as weekly_cadence_max_months,
  -- Polytos Phase 8. Whether the terms are complete, which is a question
  -- about the terms. `is_member_lending_enabled` additionally asks whether
  -- this row is the current one, and a member reading their own screen is
  -- not asking that.
  public.policy_terms_permit(v.id, 'lending')  as policy_lending_ready,
  public.membership_policy_allows(v.id, 'lending') as policy_lending_open,
  s.savings_account_id,
  s.account_number                            as savings_account_number,
  s.savings_account_status,
  coalesce(s.balance, 0)::bigint              as eligible_savings,
  coalesce(q.qualifying_months, 0)            as qualifying_months,
  -- The ceiling, and NULL where the multiplier is undecided. Never a default:
  -- a figure here would be an invented credit limit, and a register showing
  -- one would have staff quoting it.
  case
    when v.savings_to_loan_multiplier_bps is null then null
    -- Polytos Phase 8. No savings record, no ceiling — the same answer
    -- `member_loan_eligibility_of` gives, which states it as "the ceiling
    -- needs `eligible_savings`". The view used to say nought here, and a
    -- nought is a figure: it reads as "this member may borrow UGX 0" where
    -- the truth is that there is nothing yet to work it out from. The two
    -- answers have to agree, because `tests/db/member-loan-eligibility.test.ts`
    -- holds the dashboard and the assessment to one arithmetic, and a member
    -- with no account was outside what either had been asked before.
    when s.savings_account_id is null then null
    else least(
      (greatest(
         coalesce(s.balance, 0)
           - coalesce(public.savings_pledged_amount(
               s.savings_account_id, public.business_date()), 0)
           - coalesce(w.pending, 0),
         0
       ) * v.savings_to_loan_multiplier_bps) / 10000,
      bs.max_loan_amount
    )
  end::bigint                                 as max_eligible_loan,
  coalesce(
    public.savings_pledged_amount(s.savings_account_id, public.business_date()), 0
  )::bigint                                   as pledged_savings,
  coalesce(w.pending, 0)::bigint              as pending_withdrawals,
  greatest(
    coalesce(s.balance, 0)
      - coalesce(public.savings_pledged_amount(
          s.savings_account_id, public.business_date()), 0)
      - coalesce(w.pending, 0),
    0
  )::bigint                                   as available_savings,
  coalesce(o.active_loan_count, 0)            as active_loan_count,
  coalesce(o.member_loan_count, 0)            as member_loan_count,
  coalesce(o.outstanding_principal, 0)::bigint as outstanding_principal,
  bs.max_active_loans_per_client              as active_loan_limit,
  -- Qualified on the savings record alone, under this member's own rule. The
  -- register's "qualified" count, which is a different question from "may
  -- borrow today" — that additionally needs the policy open and the loan
  -- limit free, and the dashboard shows both.
  case
    when v.qualifying_months_consecutive is null then false
    when s.savings_account_id is null then false
    when v.qualifying_months_consecutive
      then coalesce(q.qualifying_months, 0) >= v.savings_qualifying_months
    else coalesce(q.qualifying_months, 0) >= v.savings_qualifying_months
  end                                         as savings_months_met
from public.memberships m
join public.clients cl on cl.id = m.client_id
-- Polytos Phase 8. The terms governing this member *now*, not the terms
-- they enrolled under. `memberships.policy_version_id` stays what it has
-- always been — the provenance of the enrolment — and the question this
-- view answers is a present-tense one: may this member borrow today, and
-- on what figures. Before this, every row in this view went dark the
-- moment an Owner saved a setting, because the version each member was
-- frozen to became `superseded` and every gate on it read false.
join public.membership_policy_versions v
  on v.id = public.membership_governing_policy(m.id)
cross join public.business_settings bs
left join savings s on s.membership_id = m.id
left join pending_out w on w.savings_account_id = s.savings_account_id
left join qualifying q on q.savings_account_id = s.savings_account_id
left join obligations o on o.client_id = m.client_id
where m.status in ('pending', 'active', 'suspended')
  and bs.id = 1;

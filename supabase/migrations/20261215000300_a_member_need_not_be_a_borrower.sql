-- ===========================================================================
-- A member need not be a borrower
--
-- ## What enrolment assumes, and why that is now wrong
--
-- `enrol_member()` takes a `p_client_id`. The screen in front of it is a list
-- of people who are already in the register, and the register is the borrower
-- register: a client row is created when somebody comes in to borrow, and the
-- enrolment page's own filters — eligible, pending application, enrolled —
-- are about which of the business's borrowers have joined the programme.
--
-- Polytos is not a lending product. A member is somebody who pays UGX 5,000,
-- saves UGX 50,000 a month, is entitled to medical and bereavement support
-- and *may* one day borrow against what they have saved. Most of the people
-- the programme is for have never taken a loan and have no intention of
-- taking one, and until this migration there was no way to admit one of them:
-- an officer had to register them as a borrower first, in a register that
-- says what it is, and then enrol the borrower they had just invented.
--
-- ## One register, not two
--
-- The fix is deliberately *not* a members table beside the clients table.
-- `clients` is this system's register of people, and three things depend on
-- there being exactly one of it:
--
--   * **Identity integrity.** `find_possible_duplicate_clients` and the NIN
--     unique index are what stop one person holding two records. A second
--     register would be invisible to both, and the first thing it would
--     produce is the defect `one_borrower_one_record` was written to close —
--     the same person, twice, each half-known.
--   * **Branch isolation.** `clients_stamp_branch` puts a person at the
--     officer's branch and every visibility rule in the system reads it,
--     `memberships.branch_id` included, which is stamped from the client.
--   * **The portal.** A customer signs in against `clients.profile_id`. A
--     member in another table would need a second identity, and a member who
--     later borrows would then have two.
--
-- So a directly registered member gets a client row like everybody else. What
-- is new is the route: one transaction that registers the person *and* enrols
-- them, rather than two acts with a half-made borrower in between.
-- `memberships.registration_route` records which route a membership came in
-- by, so "how many members were never borrowers" is a question with an answer.
--
-- ## Authority is the two capabilities it is made of
--
-- No new capability for this. Registering a person needs `clients:create`;
-- enrolling one needs `membership:create`. Direct registration does both, so
-- it requires both, and an officer who may do only one of them is refused —
-- rather than a third capability that quietly grants the pair to somebody the
-- business decided should hold only one of them. A carried-over fee or a
-- carried-over savings balance additionally needs `membership:carry_over`,
-- which is the Owner's.
--
-- ## The two fee routes, and why one of them delegates
--
-- When the member pays now, this function creates the client and hands the
-- whole enrolment to `enrol_member()` unchanged: the fee lock, the replay
-- rules, the policy re-read under lock, the MP001 review check, the deposit
-- key rules, the activation and the savings account. Reimplementing any of
-- that would be inviting the two to disagree.
--
-- When the member paid before this system existed, `enrol_member()` cannot be
-- used, because taking the fee is the step that does not happen. That path is
-- written out here — the only place in the system where it is — and it
-- settles the fee through `record_carried_over_membership_fee()`, which posts
-- no journal and recognises no income. Activation is still the guard's
-- decision, asked on its own account, and the guard asks
-- `membership_fee_is_settled`.
--
-- ## What this does not do
--
-- It does not backdate anything. `applied_on` and `activated_on` are today,
-- for a member carried over as for a member who walks in: this system took
-- them on today, and the previous register's dates are held as evidence on
-- the carryover record and the opening balance rather than as this system's
-- own lifecycle dates. What follows from that — that a carried-over member's
-- six qualifying months start now — is a consequence of a decision nobody has
-- made, recorded as such, and not quietly decided here.
-- ===========================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. Which route a membership came in by
-- ---------------------------------------------------------------------------

alter table public.memberships
  add column registration_route text not null default 'enrolment';

alter table public.memberships
  add constraint memberships_registration_route_valid
    check (registration_route in ('enrolment', 'direct'));

comment on column public.memberships.registration_route is
  'How this membership was opened. enrolment: an existing client in the register was enrolled. direct: the person was registered and enrolled in one act, which is the route for somebody who was never a borrower. Derived by the provenance trigger from the setting register_member_directly() announces itself with, never supplied, and immutable afterwards.';

create index memberships_registration_route_idx
  on public.memberships (registration_route)
  where registration_route = 'direct';

-- ---------------------------------------------------------------------------
-- 2. The provenance trigger derives it
--
-- Derived rather than accepted, the same discipline this trigger already
-- applies to the branch, the policy version and `created_by`: a supplied
-- value that disagrees is refused rather than defaulted around, because a
-- caller that could choose the route could misreport how a member was
-- admitted. Every line below but the new block is 20261019000300's.
-- ---------------------------------------------------------------------------

create or replace function public.memberships_stamp_provenance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client_branch uuid;
  v_active_policy uuid;
  v_route         text;
begin
  new.created_by := public.current_profile_id();

  -- --- The route ---------------------------------------------------------
  v_route := case
    when coalesce(
           pg_catalog.current_setting('app.membership_registration_route', true), ''
         ) = 'direct' then 'direct'
    else 'enrolment'
  end;

  if new.registration_route is distinct from 'enrolment'
     and new.registration_route is distinct from v_route then
    raise exception
      'How a membership was opened is recorded by the database, not supplied by the caller.'
      using errcode = 'P0001';
  end if;

  new.registration_route := v_route;

  -- --- The branch is the client's ----------------------------------------

  select c.branch_id into v_client_branch
  from public.clients c where c.id = new.client_id;

  if v_client_branch is null then
    select b.id into v_client_branch
    from public.branches b
    where b.status = 'active'
    order by b.branch_code
    limit 1;
  end if;

  if v_client_branch is null then
    raise exception
      'A membership is held at a branch, and the business has no active branch to hold this one at.'
      using errcode = 'P0001';
  end if;

  if new.branch_id is not null and new.branch_id <> v_client_branch then
    raise exception
      'A membership is held at the client''s own branch. Move the client to the other branch first if that is what was meant.'
      using errcode = 'P0001';
  end if;

  new.branch_id := v_client_branch;

  -- --- The terms are the ones in force -----------------------------------

  v_active_policy := public.active_membership_policy_id();

  if v_active_policy is null then
    raise exception
      'No membership policy version is in force. Approve and activate one, on or before today, before enrolling a member.'
      using errcode = 'P0001';
  end if;

  if new.policy_version_id is not null
     and new.policy_version_id <> v_active_policy then
    raise exception
      'A member is enrolled under the membership policy version in force, not under a draft, a superseded version, or one that has not started.'
      using errcode = 'P0001';
  end if;

  if not public.membership_policy_allows(v_active_policy, 'enrolment') then
    raise exception
      'The membership policy version in force does not open enrolment.'
      using errcode = 'P0001';
  end if;

  new.policy_version_id := v_active_policy;

  -- A membership arrives pending. Enrolling somebody straight into `active`
  -- would skip the registration fee and the terms acceptance that Polytos
  -- Phase 2 makes the preconditions of activation, and would leave no
  -- `pending -> active` row in the history for anybody to audit.
  if new.status <> 'pending' then
    raise exception
      'A membership is created pending and activated afterwards, so the activation is recorded.'
      using errcode = 'P0001';
  end if;

  -- Status attribution on the opening row is the creation itself.
  new.status_changed_at := pg_catalog.now();
  new.status_changed_by := new.created_by;

  return new;
end;
$$;

comment on function public.memberships_stamp_provenance() is
  'BEFORE INSERT on memberships: derives created_by from the session, the branch from the client, the policy version from the one in force on the business date and the registration route from the setting register_member_directly() sets — always, refusing a supplied value that disagrees rather than defaulting around it. Refuses a membership created in any status but pending, and one opened when no version is in force. Binds every caller, service_role included.';


-- ---------------------------------------------------------------------------
-- 3. The route is immutable
--
-- Every other line is 20261215000100's. The addition sits in the section that
-- binds every caller, above the trusted-path exemption, beside the two other
-- facts about a membership that cannot be rewritten.
-- ---------------------------------------------------------------------------

create or replace function public.memberships_guard_transition()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_allowed text[];
begin
  -- --- Binding on everyone -----------------------------------------------

  if new.membership_number is distinct from old.membership_number then
    raise exception 'A membership number cannot be changed once issued.'
      using errcode = 'P0001';
  end if;

  -- How a member was admitted is a fact about the past. Rewriting it would
  -- turn a directly registered member into one who came off the borrower
  -- register, or the reverse, and the only thing either rewrite could be for
  -- is making a count come out differently.
  if new.registration_route is distinct from old.registration_route then
    raise exception 'How a membership was opened cannot be changed afterwards.'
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
      -- The two routes a registration fee may have taken, and no third.
      -- `membership_fee_is_posted` is unchanged and still means the ledger
      -- moved; `membership_fee_is_carried_over` means the member paid before
      -- this system existed and an Owner put the evidence on the record.
      if not public.membership_fee_is_settled(old.id) then
        raise exception
          'Membership % cannot be activated: its registration fee has not been posted to the ledger, the posting was reversed, and nothing was carried over from the previous register.',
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
$$;

comment on function public.memberships_guard_transition() is
  'BEFORE UPDATE on memberships: enforces the lifecycle, keeps the branch following the client, holds the membership number and the registration route immutable, permits a change of policy version only through a verified re-acceptance, and refuses pending -> active unless the registration fee is settled — posted to the ledger unreversed, or carried over from the previous register — and a verified acceptance of the member''s own policy version exists. Binds every caller, service_role included.';


-- ---------------------------------------------------------------------------
-- 4. `register_member_directly()`
--
-- One transaction: the person, their identity number, the membership, the
-- fee by whichever of its two routes applies, the consent, the activation,
-- the savings account, an opening balance and a first deposit. All of it or
-- none of it, for the reason `enrol_member()` gives for being one call — the
-- half-successes are a person who paid and is not a member, and a member who
-- did not pay.
--
-- Idempotent on `p_idempotency_key` **before the client is created**, which
-- matters more here than anywhere else in the system: a replayed enrolment
-- returns the membership it already made, but a replayed *registration* that
-- got as far as the client row would leave a second person in the register
-- with the same name, the same phone and the same face. The key is looked up
-- against both settlement tables under a lock before anything is written.
-- ---------------------------------------------------------------------------

create or replace function public.register_member_directly(
  -- The person.
  p_full_name text,
  p_sex text,
  p_date_of_birth date,
  p_phone text,
  p_occupation text,
  p_village_area text,
  p_district text,
  -- The enrolment.
  p_consent_method text,
  p_signature_name text,
  p_idempotency_key uuid,
  p_reviewed_policy_id uuid default null,
  p_reviewed_registration_fee bigint default null,
  -- How the registration fee is settled.
  p_fee_mode text default 'collect',
  p_payment_method text default null,
  p_fee_reference text default null,
  p_carried_fee_amount bigint default null,
  p_carried_fee_paid_on date default null,
  p_carried_fee_evidence text default null,
  -- The rest of the person.
  p_alternative_phone text default null,
  p_business_type text default null,
  p_nin text default null,
  p_client_notes text default null,
  -- The consent evidence.
  p_signature_path text default null,
  p_witness_profile_id uuid default null,
  p_challenge_id uuid default null,
  -- Savings.
  p_initial_deposit bigint default null,
  p_deposit_reference text default null,
  p_deposit_idempotency_key uuid default null,
  p_opening_balance bigint default null,
  p_opening_held_since date default null,
  p_opening_evidence text default null,
  p_opening_idempotency_key uuid default null,
  -- The rest.
  p_notes text default null,
  p_existing_client_id uuid default null,
  p_confirm_not_duplicate boolean default false
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor         uuid;
  v_role          text := coalesce(nullif(pg_catalog.current_setting('role', true), 'none'), session_user::text);
  v_trusted       boolean;
  v_carried       boolean := p_fee_mode = 'carried_over';
  v_client        public.clients;
  v_client_id     uuid;
  v_membership_id uuid;
  v_policy        public.membership_policy_versions;
  v_account_id    uuid;
  v_duplicates    text;
  v_deposit_amount bigint := nullif(p_initial_deposit, 0);
begin
  v_actor := public.current_profile_id();
  v_trusted := auth.uid() is null and (
    v_role = 'service_role' or (v_role = session_user and session_user = current_user)
  );

  -- --- Authority: the two acts this is made of, and no shortcut ----------
  if not v_trusted then
    if v_actor is null then
      raise exception 'Registering a member must be done by a signed-in member of staff.'
        using errcode = '42501';
    end if;

    if not public.user_has_permission('clients:create') then
      raise exception
        'Registering a member directly also registers the person, which requires the clients:create capability.'
        using errcode = '42501';
    end if;

    if not public.user_has_permission('membership:create') then
      raise exception 'Enrolling a member requires the membership:create capability.'
        using errcode = '42501';
    end if;

    if (v_carried or p_opening_balance is not null)
       and not public.user_has_permission('membership:carry_over') then
      raise exception
        'Carrying over what a member brought from the previous register requires the membership:carry_over capability.'
        using errcode = '42501';
    end if;
  end if;

  -- The arguments are examined only after the authority is settled, so that a
  -- caller with no business here is refused for that reason rather than told
  -- which of their arguments was malformed. `scripts/probe-definer-
  -- authorization.mjs` measures exactly this, by calling every function with
  -- null arguments as a borrower.
  if p_fee_mode is null or p_fee_mode not in ('collect', 'carried_over') then
    raise exception
      'A registration fee is either collected now or carried over from the previous register.'
      using errcode = 'P0001';
  end if;

  if p_idempotency_key is null then
    raise exception 'Registering a member requires a submission key.' using errcode = 'P0001';
  end if;

  -- --- The replay check, before anything is written ----------------------
  --
  -- Both settlement tables, because the key is the fee key on one route and
  -- the carryover key on the other, and a submission that is retried after
  -- the officer switched routes is a different submission.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('membership_fee_key:' || p_idempotency_key::text)
  );
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('membership_carryover_key:' || p_idempotency_key::text)
  );

  select r.membership_id into v_membership_id
  from public.membership_fee_receipts r
  where r.idempotency_key = p_idempotency_key;

  if v_membership_id is null then
    select c.membership_id into v_membership_id
    from public.membership_fee_carryovers c
    where c.idempotency_key = p_idempotency_key;
  end if;

  if v_membership_id is not null then
    -- A real retry. The settlement functions below police whether the
    -- figures match; what is returned here is the membership that exists.
    if not exists (
      select 1 from public.memberships m
      where m.id = v_membership_id
        and m.registration_route = 'direct'
        and (v_trusted or (m.created_by is not distinct from v_actor))
    ) then
      raise exception 'This submission cannot be replayed. Start a new registration.'
        using errcode = '42501';
    end if;

    return v_membership_id;
  end if;

  -- --- The person --------------------------------------------------------
  if p_existing_client_id is not null then
    -- Somebody already in the register — a guarantor, a next of kin, a
    -- borrower's spouse — joining as a member. Their record is reused rather
    -- than duplicated, which is the whole reason this takes one register.
    select * into v_client from public.clients
    where id = p_existing_client_id for no key update;

    if not found or not public.user_can_see_branch(v_client.branch_id) then
      raise exception 'Choose a person from your own branch register.' using errcode = '42501';
    end if;

    if v_client.status <> 'active' then
      raise exception 'Only an active person in the register can be enrolled as a member.'
        using errcode = 'P0001';
    end if;

    v_client_id := v_client.id;
  else
    -- F6, as `createClientAction` states it: asked before a client number is
    -- spent, and the answer is a question rather than a wall. An officer who
    -- knows the register holds twins confirms and submits again.
    if not p_confirm_not_duplicate then
      select pg_catalog.string_agg(d.client_number || ' (' || d.full_name || ')', ', '
                                   order by d.client_number)
        into v_duplicates
      from public.find_possible_duplicate_clients(
             p_full_name, p_phone, p_nin) d;

      if v_duplicates is not null then
        raise exception
          'The register may already hold this person: %. Check before registering another, or confirm these are different people.',
          v_duplicates using errcode = 'MD001';
      end if;
    end if;

    insert into public.clients (
      full_name, sex, date_of_birth, phone, alternative_phone,
      occupation, business_type, village_area, district, notes
    )
    values (
      p_full_name, p_sex, p_date_of_birth, p_phone,
      nullif(pg_catalog.btrim(coalesce(p_alternative_phone, '')), ''),
      p_occupation,
      nullif(pg_catalog.btrim(coalesce(p_business_type, '')), ''),
      p_village_area, p_district,
      nullif(pg_catalog.btrim(coalesce(p_client_notes, '')), '')
    )
    returning * into v_client;

    v_client_id := v_client.id;

    -- The identity number, if one was given. A clash is refused rather than
    -- warned about: in an ordinary registration the client already exists by
    -- the time the NIN is tried and keeping them is the lesser harm, but here
    -- there is nothing to keep — the whole act rolls back, and a NIN that
    -- belongs to somebody else means this is probably that somebody.
    if nullif(pg_catalog.btrim(coalesce(p_nin, '')), '') is not null then
      insert into public.client_identities (client_id, nin)
      values (v_client_id, pg_catalog.upper(pg_catalog.btrim(p_nin)));
    end if;
  end if;

  if exists (
    select 1 from public.memberships
    where client_id = v_client_id
      and status in ('pending', 'active', 'suspended')
  ) then
    raise exception 'Client % already holds a live membership.', v_client.client_number
      using errcode = 'P0001';
  end if;

  -- The route, announced for the provenance trigger. Transaction-local.
  perform pg_catalog.set_config('app.membership_registration_route', 'direct', true);

  if not v_carried then
    -- --- The fee is being handed over now --------------------------------
    --
    -- Delegated whole. Everything `enrol_member` does about locks, replays,
    -- the policy re-read, the MP001 review, the deposit keys, the activation
    -- and the savings account applies unchanged, which is the point: there is
    -- one enrolment in this system and this is a different way of reaching it.
    v_membership_id := public.enrol_member(
      v_client_id,
      p_payment_method,
      p_fee_reference,
      p_consent_method,
      p_signature_name,
      p_idempotency_key,
      p_signature_path,
      p_witness_profile_id,
      p_challenge_id,
      p_initial_deposit,
      p_deposit_reference,
      p_deposit_idempotency_key,
      p_notes,
      p_reviewed_policy_id,
      p_reviewed_registration_fee
    );
  else
    -- --- The fee was paid before this system existed ---------------------
    if p_carried_fee_amount is null or p_carried_fee_paid_on is null then
      raise exception
        'A carried-over fee needs the amount the previous register records and the date it was paid.'
        using errcode = 'P0001';
    end if;

    if v_deposit_amount is not null
       and (p_deposit_idempotency_key is null
            or p_deposit_idempotency_key = p_idempotency_key) then
      raise exception 'An initial deposit requires its own submission key.'
        using errcode = 'P0001';
    end if;

    if v_deposit_amount is not null and p_payment_method is null then
      raise exception 'A first savings deposit needs the method the money arrived by.'
        using errcode = 'P0001';
    end if;

    -- The policy in force, held still through the rest of the transaction,
    -- exactly as `enrol_member` holds it.
    select * into v_policy from public.membership_policy_versions
    where id = public.active_membership_policy_id() for share;

    if v_policy.id is null then
      raise exception
        'No membership policy version is in force. Approve and activate one before enrolling a member.'
        using errcode = 'P0001';
    end if;

    -- The review check. The fee is not being charged, so the amount quoted
    -- on the form is not what is checked — the terms the member is being held
    -- to are. An officer whose form was rendered under a superseded version
    -- is sent back to read the current one.
    if not v_trusted
       and (p_reviewed_policy_id is null
            or p_reviewed_policy_id is distinct from v_policy.id) then
      raise exception
        'Reload the registration form and review the membership policy in force before confirming.'
        using errcode = 'MP001';
    end if;

    insert into public.memberships
      (client_id, branch_id, policy_version_id, applied_on, notes)
    values
      (v_client_id, v_client.branch_id, v_policy.id, public.business_date(),
       nullif(pg_catalog.btrim(coalesce(p_notes, '')), ''))
    returning id into v_membership_id;

    -- The fee, settled by evidence rather than by cash. Posts no journal.
    perform public.record_carried_over_membership_fee(
      v_membership_id,
      p_carried_fee_amount,
      p_carried_fee_paid_on,
      p_carried_fee_evidence,
      p_idempotency_key,
      null);

    -- The consent. Verified by the acceptance guard from evidence it can
    -- check itself; agreeing to the previous register's terms years ago is
    -- not agreeing to these, so this is captured here and now like anybody
    -- else's.
    insert into public.membership_terms_acceptances (
      membership_id, policy_version_id, accepted_at, signature_name,
      consent_method, signature_path, witness_profile_id, challenge_id,
      member_profile_id
    )
    values (
      v_membership_id, v_policy.id, pg_catalog.now(), p_signature_name,
      p_consent_method, p_signature_path, p_witness_profile_id, p_challenge_id,
      case when p_consent_method = 'member_portal' then v_client.profile_id end
    );

    -- Activation, which the guard re-checks on its own account and which now
    -- asks `membership_fee_is_settled`.
    update public.memberships set status = 'active' where id = v_membership_id;

    if public.membership_policy_allows(v_policy.id, 'savings') then
      v_account_id := public.open_savings_account(v_membership_id);

      if v_deposit_amount is not null then
        perform public.post_savings_deposit(
          v_account_id, v_deposit_amount, p_payment_method,
          p_deposit_reference, p_deposit_idempotency_key, null);
      end if;
    elsif v_deposit_amount is not null then
      raise exception
        'Savings are not open under the membership policy in force, so an initial deposit cannot be taken.'
        using errcode = 'P0001';
    end if;
  end if;

  -- --- What they already had --------------------------------------------
  if p_opening_balance is not null then
    if p_opening_idempotency_key is null
       or p_opening_idempotency_key = p_idempotency_key
       or p_opening_idempotency_key is not distinct from p_deposit_idempotency_key then
      raise exception
        'A carried-over savings balance requires a submission key of its own.'
        using errcode = 'P0001';
    end if;

    perform public.open_member_savings_balance(
      v_membership_id,
      p_opening_balance,
      p_opening_held_since,
      p_opening_evidence,
      p_opening_idempotency_key,
      null);
  end if;

  perform pg_catalog.set_config('app.membership_registration_route', '', true);

  return v_membership_id;
end;
$$;

comment on function public.register_member_directly is
  'Registers a person who was never a borrower and enrols them as a member in one transaction: the client record, the identity number, the membership, the registration fee — collected now or carried over from the previous register with no journal — the verified consent, the activation, the savings account, an optional carried-over balance and an optional first deposit. Requires clients:create and membership:create, and membership:carry_over for either carry-over. Idempotent on its key before the client row is written.';

-- The argument list on one line and without spaces, deliberately: thirty-five
-- parameters wrap to four lines otherwise, and `migrations.test.ts` reads the
-- revoke out of the migration text to prove that every SECURITY DEFINER
-- function takes EXECUTE back from PUBLIC. A rule that can be satisfied
-- invisibly is worth less than a line that is hard to read.
revoke all on function public.register_member_directly(text,text,date,text,text,text,text,text,text,uuid,uuid,bigint,text,text,text,bigint,date,text,text,text,text,text,text,uuid,uuid,bigint,text,uuid,bigint,date,text,uuid,text,uuid,boolean) from public, anon;
grant execute on function public.register_member_directly(text,text,date,text,text,text,text,text,text,uuid,uuid,bigint,text,text,text,bigint,date,text,text,text,text,text,text,uuid,uuid,bigint,text,uuid,bigint,date,text,uuid,text,uuid,boolean) to authenticated;

commit;

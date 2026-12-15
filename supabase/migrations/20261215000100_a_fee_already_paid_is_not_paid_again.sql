-- ===========================================================================
-- A membership fee already paid is not paid again
--
-- ## The gap this closes
--
-- Polytos has members. It has had members since before this system existed:
-- people who handed over the UGX 5,000 registration fee to a Secretary at a
-- meeting, whose names are in the previous register, and who are members
-- today by every measure except the one that matters here — there is no row
-- for them.
--
-- Bringing one of them in needs the thing `enrol_member()` cannot do. ADR-050
-- makes a posted, unreversed registration fee a precondition of activation,
-- and `enrol_member()` meets it by *taking the fee*: cash crosses the counter,
-- `1010` is debited and `4340 Membership Registration Fees` is credited. Run
-- that for somebody who paid in March and two things are false at once. The
-- cash position claims money arrived today that did not. The year's income
-- claims a registration fee that was earned, recognised and spent in a period
-- these books do not cover.
--
-- The second is the worse of the two, because it is invisible. A till that is
-- UGX 5,000 heavy is found at the next count. Revenue counted twice is found
-- by nobody, and in Phase 5 it is distributed: the profit share is computed
-- from a surplus that includes every fee the business ever collected, and
-- paid out of deposits it owes back.
--
-- ## What a carried-over fee is, and what it is not
--
-- It is **evidence**, and it is only evidence. A `membership_fee_carryovers`
-- row says: this person paid this much on this date, according to the
-- previous register, and this officer put that on the record. It is not a
-- receipt. No cash arrived. **No journal entry is posted for it, and that is
-- the whole point** — the fee was income in a period that closed before these
-- books opened, and the money it produced is already inside whatever cash and
-- capital the business opened with.
--
-- This is the same reasoning the legacy loan import applies to a borrower's
-- paid-to-date (`loan_payments.is_legacy_opening`), and the opposite
-- conclusion to the one it reaches about an outstanding principal. A
-- receivable survives the cutover, so it is carried over with a journal. A
-- fee collected and spent does not survive it, so it is carried over without
-- one. Posting an entry for it would be inventing a transaction in order to
-- satisfy a precondition, which is the failure this migration exists to make
-- unavailable.
--
-- ## How activation stays honest
--
-- `membership_fee_is_posted()` is not relaxed. It still means exactly what it
-- meant: a posted receipt whose journal entry exists and has not been
-- reversed. Nothing that depends on it changes.
--
-- A second predicate is added beside it:
--
--   membership_fee_is_settled(id) = fee_is_posted(id) or fee_is_carried_over(id)
--
-- and `memberships_guard_transition()` asks *that* on `pending -> active`.
-- The relaxation is therefore visible in one line, in one function, and the
-- refusal names which of the two routes is missing. A reader asking "what can
-- activate a membership" gets two answers, both of them stated.
--
-- ## Why this is Owner-only, and why it is append-only
--
-- A carried-over fee activates a membership without any money moving. That is
-- precisely the shape of the thing a fraud would want: a member on the books,
-- entitled to savings, benefits and eventually a loan, who never paid to be
-- one. Four controls, none of which is the application:
--
--   1. `membership:carry_over` is held by the Owner alone. Not the counter,
--      which takes fees, and not a Manager, who supervises people who do.
--   2. One carryover per membership, and never alongside a posted receipt —
--      a trigger on `membership_fee_receipts` refuses the second half of
--      that pair from whichever side arrives last.
--   3. Append-only in the strict sense: no UPDATE, no DELETE, by anybody.
--      A carryover entered wrongly is withdrawn with the membership, which
--      leaves both rows in the trail.
--   4. Every insert is audited, with the amount, the date claimed and the
--      evidence reference.
--
-- ## What this migration deliberately does not do
--
-- It does not backdate `activated_on`. A member carried over from the
-- previous register was a member there; in this system their membership
-- begins when it is recorded, and `joined_register_on` holds what the old
-- register said. Backdating activation would hand the member a savings
-- qualification clock that started six months ago and a benefit waiting
-- period already served — neither of which anybody has decided they should
-- have. See POLYTOS-DIRECT-REGISTRATION.md, "the decisions this raises".
-- ===========================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. The capability
--
-- Owner alone. `membership:create` is not enough and is not meant to be: the
-- counter may take a fee, and a carryover is the act of not taking one.
-- ---------------------------------------------------------------------------

insert into public.permissions (key, description)
values
  ('membership:carry_over',
   'Record what a member brought with them from the previous register — a registration fee already paid, and a savings balance already held. Moves no cash and recognises no income.')
on conflict (key) do update set description = excluded.description;

insert into public.role_permissions (role_key, permission_key)
values ('owner_admin', 'membership:carry_over')
on conflict (role_key, permission_key) do nothing;

insert into public.reference_formats (scope, prefix, padding, description)
values
  ('membership_carryover', 'MO', 4,
   'Carried-over membership records — a fee paid before this system, e.g. MO260001. Not a receipt: no cash was received and no journal was posted.')
on conflict (scope) do nothing;

-- ---------------------------------------------------------------------------
-- 2. The table
-- ---------------------------------------------------------------------------

create table public.membership_fee_carryovers (
  id uuid primary key default gen_random_uuid(),

  -- Minted by the trigger below, never supplied. It is quoted in the audit
  -- trail and on the member's record, so it carries the same discipline a
  -- receipt number does.
  carryover_number text not null unique,

  membership_id uuid not null references public.memberships(id) on delete restrict,
  -- Denormalised from the membership for the same reason the receipt
  -- denormalises them: this row has to stay readable and attributable on its
  -- own, long after anybody remembers which membership it belonged to.
  client_id uuid not null references public.clients(id) on delete restrict,
  branch_id uuid not null references public.branches(id) on delete restrict,
  policy_version_id uuid not null
    references public.membership_policy_versions(id) on delete restrict,

  -- What the previous register says was paid. Deliberately NOT forced to
  -- equal the current policy's registration fee: the fee was whatever it was
  -- when they paid it, and a figure that disagrees with today's is evidence
  -- about the past rather than an error about the present.
  amount bigint not null,

  -- The date the previous register gives. May be years ago; may not be in the
  -- future, because a fee paid tomorrow is a fee that has not been paid.
  paid_on date not null,

  -- Where this came from: a page number, a receipt book reference, a meeting
  -- minute. Required, because a carryover with no evidence behind it is a
  -- member activated on somebody's say-so.
  evidence_reference text not null,

  -- The retry key, the same discipline every posting function carries.
  idempotency_key uuid not null unique,

  recorded_by uuid references public.profiles(id) on delete restrict,
  recorded_by_label text not null default 'system',
  -- The member's name as it was when this was recorded, for the printed
  -- record, exactly as the fee receipt holds it.
  client_name_at_record text not null,

  notes text,

  created_at timestamptz not null default pg_catalog.now(),

  constraint membership_fee_carryover_number_shape
    check (carryover_number ~ '^MO[0-9]{6,}$'),
  constraint membership_fee_carryover_amount_positive
    check (amount > 0 and amount <= 1000000000),
  constraint membership_fee_carryover_paid_on_plausible
    check (
      paid_on >= '1990-01-01'::date
      and paid_on <= ((pg_catalog.now() at time zone 'Africa/Kampala')::date + 1)
    ),
  constraint membership_fee_carryover_evidence_length
    check (char_length(btrim(evidence_reference)) between 2 and 200),
  constraint membership_fee_carryover_notes_length
    check (notes is null or char_length(notes) <= 1000),
  constraint membership_fee_carryover_client_name_not_blank
    check (btrim(client_name_at_record) <> '')
);

comment on table public.membership_fee_carryovers is
  'A registration fee a member paid before this system existed, carried over as evidence. Not a receipt: no cash was received, no journal entry is posted, and no income is recognised — the fee was earned in a period these books do not cover. One per membership, never alongside a posted receipt, append-only, and writable only by the holder of membership:carry_over.';
comment on column public.membership_fee_carryovers.amount is
  'What the previous register records as paid. Not held to today''s registration fee: the figure is evidence about the past.';
comment on column public.membership_fee_carryovers.paid_on is
  'The date the previous register gives for the payment. Historical by nature. It does NOT become the membership''s activated_on — see the migration header.';
comment on column public.membership_fee_carryovers.evidence_reference is
  'Where this came from in the previous register: a page, a receipt book number, a meeting minute. Required.';

-- One carryover per membership.
create unique index membership_fee_carryovers_one_per_membership
  on public.membership_fee_carryovers (membership_id);

create index membership_fee_carryovers_client_idx
  on public.membership_fee_carryovers (client_id);
create index membership_fee_carryovers_branch_idx
  on public.membership_fee_carryovers (branch_id, paid_on desc);

-- ---------------------------------------------------------------------------
-- 3. The number, the provenance, and append-only enforcement
-- ---------------------------------------------------------------------------

create or replace function public.membership_fee_carryovers_stamp()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_membership public.memberships;
  v_client     public.clients;
begin
  if new.carryover_number is not null then
    raise exception
      'A carried-over membership record number is assigned by the database, not by the caller.'
      using errcode = 'P0001';
  end if;

  select * into v_membership from public.memberships where id = new.membership_id;

  if not found then
    raise exception 'No such membership.' using errcode = 'P0001';
  end if;

  select * into v_client from public.clients where id = v_membership.client_id;

  if not found then
    raise exception 'The client on this membership no longer exists.'
      using errcode = 'P0001';
  end if;

  -- Derived, never trusted. A caller that could choose the branch could put
  -- a carryover outside the branch rule that decides who may read it.
  new.client_id         := v_membership.client_id;
  new.branch_id         := v_membership.branch_id;
  new.policy_version_id := v_membership.policy_version_id;
  new.carryover_number  := public.next_reference('membership_carryover');
  new.recorded_by       := public.current_profile_id();
  new.recorded_by_label := public.audit_actor_label();
  new.client_name_at_record := v_client.full_name;

  -- --- Binding on everyone, service_role and the table owner included ----
  --
  -- The capability, stated on the table rather than only in the function, so
  -- that no route to this row is cheaper than the one the Owner takes.
  if auth.uid() is not null
     and not public.user_has_permission('membership:carry_over') then
    raise exception
      'Carrying over a membership fee requires the membership:carry_over capability.'
      using errcode = '42501';
  end if;

  if not public.user_can_see_branch(v_membership.branch_id) then
    raise exception 'Choose a membership within your branch scope.'
      using errcode = '42501';
  end if;

  -- A fee is settled once. A membership that already has a posted receipt
  -- has had its money; a carryover on top would be a second settlement of
  -- the same obligation and a second route to activation.
  if exists (
    select 1 from public.membership_fee_receipts
    where membership_id = new.membership_id and status = 'posted'
  ) then
    raise exception
      'Membership % has a posted registration fee receipt. A fee that was taken at the counter is not also carried over.',
      v_membership.membership_number using errcode = 'P0001';
  end if;

  if v_membership.status not in ('pending', 'active', 'suspended') then
    raise exception
      'Membership % has ended. A carried-over fee cannot be recorded against it.',
      v_membership.membership_number using errcode = 'P0001';
  end if;

  return new;
end;
$$;

comment on function public.membership_fee_carryovers_stamp() is
  'BEFORE INSERT on membership_fee_carryovers: derives the number, the membership''s branch, client and policy version and the recording officer, and refuses a carryover without membership:carry_over, outside branch scope, on an ended membership, or on a membership whose fee was already taken at the counter. Binds every caller.';

create trigger membership_fee_carryovers_stamp
  before insert on public.membership_fee_carryovers
  for each row execute function public.membership_fee_carryovers_stamp();

revoke all on function public.membership_fee_carryovers_stamp()
  from public, anon, authenticated;

-- Append-only in the strict sense, the discipline `savings_transactions`
-- carries: no UPDATE at all, no DELETE at all, stated statement-level so one
-- refusal covers a thousand rows, and binding on the table owner.
create or replace function public.membership_fee_carryovers_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception
    'A carried-over membership record is evidence and cannot be % . Withdraw the membership if it was recorded in error; both rows stay in the trail.',
    case tg_op when 'UPDATE' then 'changed' else 'deleted' end
    using errcode = 'P0001';
end;
$$;

create trigger membership_fee_carryovers_no_update
  before update on public.membership_fee_carryovers
  execute function public.membership_fee_carryovers_append_only();

create trigger membership_fee_carryovers_no_delete
  before delete on public.membership_fee_carryovers
  execute function public.membership_fee_carryovers_append_only();

revoke all on function public.membership_fee_carryovers_append_only()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. The other half of "a fee is settled once"
--
-- A trigger on the receipts table, so the pair is refused from whichever side
-- arrives second. Without this, the order of operations would decide whether
-- the rule held.
-- ---------------------------------------------------------------------------

create or replace function public.membership_fee_receipts_refuse_after_carryover()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.membership_fee_carryovers
    where membership_id = new.membership_id
  ) then
    raise exception
      'This membership''s registration fee was carried over from the previous register. Taking it again at the counter would charge the member twice.'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

comment on function public.membership_fee_receipts_refuse_after_carryover() is
  'BEFORE INSERT on membership_fee_receipts: refuses a counter receipt for a membership whose fee was carried over from the previous register. The mirror of the check in membership_fee_carryovers_stamp, so the pair is refused whichever arrives second.';

create trigger membership_fee_receipts_refuse_after_carryover
  before insert on public.membership_fee_receipts
  for each row execute function public.membership_fee_receipts_refuse_after_carryover();

revoke all on function public.membership_fee_receipts_refuse_after_carryover()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. The audit trail
-- ---------------------------------------------------------------------------

create or replace function public.audit_membership_fee_carryover()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.record_audit_event(
    'membership_fee.carried_over',
    'membership_fee_carryover',
    new.id::text,
    null,
    pg_catalog.jsonb_build_object(
      'carryover_number', new.carryover_number,
      'membership_id', new.membership_id,
      'client_id', new.client_id,
      'branch_id', new.branch_id,
      'policy_version_id', new.policy_version_id,
      'amount', new.amount,
      'paid_on', new.paid_on,
      'evidence_reference', new.evidence_reference
    ),
    pg_catalog.jsonb_build_object(
      'carryover_number', new.carryover_number,
      'posts_no_journal', true)
  );

  return new;
end;
$$;

create trigger audit_membership_fee_carryover
  after insert on public.membership_fee_carryovers
  for each row execute function public.audit_membership_fee_carryover();

revoke all on function public.audit_membership_fee_carryover()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. Row Level Security
--
-- Reading follows the membership: staff who may see memberships in a branch
-- may see what was carried over into them, and a member sees their own.
-- Writing is through the function alone — no INSERT policy is granted, so an
-- authenticated session cannot reach the table directly even holding the
-- capability.
-- ---------------------------------------------------------------------------

-- Enabled, not forced. `record_carried_over_membership_fee()` is SECURITY
-- DEFINER and runs as the table owner; forcing RLS would put the owner under
-- policies written `to authenticated` and leave the only sanctioned writer
-- unable to write. Every other Polytos table is enabled and not forced for
-- the same reason, and the protection is unchanged: there is no INSERT policy
-- at all, so an authenticated session reaching the table through the Data API
-- is refused whatever capability it holds.
alter table public.membership_fee_carryovers enable row level security;

-- Shaped exactly like `membership_fee_receipts_select`, down to the
-- restatement of the branch rule. `user_can_see_branch(branch_id)` is
-- correlated *and* SECURITY DEFINER, so PostgreSQL neither hoists nor inlines
-- it and it becomes two queries against `profiles` per row — which is why
-- every branch-scoped policy in this schema states the rule rather than
-- calling the helper, and why `rls-hoisting.test.ts` fails any policy that
-- forgets.
create policy membership_fee_carryovers_select
  on public.membership_fee_carryovers
  for select to authenticated
  using (
    (
      (select public.user_has_permission('membership:view'))
      or exists (
        select 1 from public.clients c
        where c.id = membership_fee_carryovers.client_id
          and c.profile_id is not null
          and c.profile_id = (select public.current_profile_id())
      )
    )
    and (
      branch_id is null
      or (select public.current_user_branch_id()) is null
      or branch_id = (select public.current_user_branch_id())
    )
  );

-- The Supabase shim grants default privileges on every new table in `public`
-- to anon, authenticated and service_role. Every Polytos table revokes them
-- and grants back only what it means, because RLS decides which rows a role
-- may reach and the grant decides whether it may reach the table at all. An
-- INSERT privilege here with no INSERT policy would still be a privilege, and
-- the next migration that added a policy would hand it out by accident.
revoke all on table public.membership_fee_carryovers from anon, authenticated;
grant select on public.membership_fee_carryovers to authenticated;

-- ---------------------------------------------------------------------------
-- 7. The predicates
--
-- `membership_fee_is_posted` is untouched, and still means what it meant.
-- ---------------------------------------------------------------------------

create or replace function public.membership_fee_is_carried_over(p_membership_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.membership_fee_carryovers
    where membership_id = p_membership_id
  );
$$;

comment on function public.membership_fee_is_carried_over(uuid) is
  'Whether this membership''s registration fee was carried over from the previous register rather than taken at the counter. No journal entry is involved, because none was posted.';

-- Not granted to any exposed role, exactly as `membership_fee_is_posted`
-- is not: the guard calls it as the table owner, and a screen that wants
-- to know whether a fee was carried over reads
-- `membership_fee_carryovers` through its own policy. A grant here would
-- widen the Data API surface for a predicate nothing outside the
-- database asks.
revoke all on function public.membership_fee_is_carried_over(uuid) from public, anon, authenticated;

create or replace function public.membership_fee_is_settled(p_membership_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.membership_fee_is_posted(p_membership_id)
      or public.membership_fee_is_carried_over(p_membership_id);
$$;

comment on function public.membership_fee_is_settled(uuid) is
  'Whether this membership''s registration fee has been dealt with by either of the two routes there are: taken at the counter and posted to the ledger unreversed, or carried over from the previous register with evidence. The precondition memberships_guard_transition asks on pending -> active.';

-- Not granted to any exposed role, exactly as `membership_fee_is_posted`
-- is not: the guard calls it as the table owner, and a screen that wants
-- to know whether a fee was carried over reads
-- `membership_fee_carryovers` through its own policy. A grant here would
-- widen the Data API surface for a predicate nothing outside the
-- database asks.
revoke all on function public.membership_fee_is_settled(uuid) from public, anon, authenticated;


-- ---------------------------------------------------------------------------
-- 8. The guard asks the settled question
--
-- Every other line of this function is unchanged from 20261213051528. The
-- only edit is the ADR-050 fee precondition, which now admits the second of
-- the two routes a fee can have taken. The consent precondition is untouched:
-- a member carried over from the previous register still has to accept the
-- policy version they are being held to, here, now, verifiably. Agreeing to
-- something in 2024 is not agreeing to this.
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
  'BEFORE UPDATE on memberships: enforces the lifecycle, keeps the branch following the client, permits a change of policy version only through a verified re-acceptance, and refuses pending -> active unless the registration fee is settled — posted to the ledger unreversed, or carried over from the previous register — and a verified acceptance of the member''s own policy version exists. Binds every caller, service_role included.';


-- ---------------------------------------------------------------------------
-- 9. Recording a carried-over fee against a membership
--
-- Idempotent on its key, exactly as every posting function here is, so a
-- double tap or a lost response returns the record that already exists
-- rather than writing a second one. A replay by a different officer, for a
-- different membership or with different figures is refused rather than
-- answered: those are not retries.
-- ---------------------------------------------------------------------------

create or replace function public.record_carried_over_membership_fee(
  p_membership_id uuid,
  p_amount bigint,
  p_paid_on date,
  p_evidence_reference text,
  p_idempotency_key uuid,
  p_notes text default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_membership public.memberships;
  v_existing   public.membership_fee_carryovers;
  v_actor      uuid;
  v_role       text := coalesce(nullif(pg_catalog.current_setting('role', true), 'none'), session_user::text);
  v_trusted    boolean;
  v_reference  text;
  v_id         uuid;
begin
  v_actor := public.current_profile_id();
  v_trusted := auth.uid() is null and (
    v_role = 'service_role' or (v_role = session_user and session_user = current_user)
  );

  if not v_trusted and
     (v_actor is null or not public.user_has_permission('membership:carry_over')) then
    raise exception
      'Carrying over a membership fee requires the membership:carry_over capability.'
      using errcode = '42501';
  end if;

  if p_idempotency_key is null then
    raise exception 'A carried-over membership fee requires a submission key.'
      using errcode = 'P0001';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('membership_carryover_key:' || p_idempotency_key::text)
  );

  v_reference := nullif(pg_catalog.btrim(coalesce(p_evidence_reference, '')), '');

  select * into v_existing from public.membership_fee_carryovers
  where idempotency_key = p_idempotency_key;

  if found then
    if v_existing.membership_id is distinct from p_membership_id
       or v_existing.recorded_by is distinct from v_actor then
      raise exception 'This carried-over fee submission cannot be replayed.'
        using errcode = '42501';
    end if;

    if v_existing.amount is distinct from p_amount
       or v_existing.paid_on is distinct from p_paid_on
       or v_existing.evidence_reference is distinct from v_reference then
      raise exception
        'This membership fee was already carried over with different details. Check the member record.'
        using errcode = 'P0001';
    end if;

    return v_existing.id;
  end if;

  select * into v_membership from public.memberships
  where id = p_membership_id for no key update;

  if not found or not public.user_can_see_branch(v_membership.branch_id) then
    raise exception 'Choose a membership within your branch scope.' using errcode = '42501';
  end if;

  if v_reference is null then
    raise exception
      'A carried-over fee needs the reference it came from in the previous register — a page, a receipt book number or a meeting minute.'
      using errcode = 'P0001';
  end if;

  -- The remaining rules — one per membership, never beside a posted receipt,
  -- not on an ended membership, the capability, the branch — are stated on
  -- the table by `membership_fee_carryovers_stamp`, which binds every route
  -- to the row rather than only this one.
  insert into public.membership_fee_carryovers
    (membership_id, amount, paid_on, evidence_reference, idempotency_key, notes,
     client_id, branch_id, policy_version_id, client_name_at_record)
  values
    (p_membership_id, p_amount, p_paid_on, v_reference, p_idempotency_key,
     nullif(pg_catalog.btrim(coalesce(p_notes, '')), ''),
     -- Placeholders. The stamp trigger overwrites all four from the
     -- membership and the client; they are here only because the columns are
     -- NOT NULL and a BEFORE trigger cannot fill a column the INSERT omits
     -- without the row first existing in NEW.
     v_membership.client_id, v_membership.branch_id,
     v_membership.policy_version_id, 'pending')
  returning id into v_id;

  return v_id;
end;
$$;

comment on function public.record_carried_over_membership_fee(uuid, bigint, date, text, uuid, text) is
  'Records a registration fee a member paid before this system existed. Posts no journal, moves no cash and recognises no income: the fee was earned in a period these books do not cover. Owner-only, one per membership, never beside a posted receipt. Idempotent on its key.';

revoke all on function public.record_carried_over_membership_fee(uuid, bigint, date, text, uuid, text)
  from public, anon;
grant execute on function public.record_carried_over_membership_fee(uuid, bigint, date, text, uuid, text)
  to authenticated;

commit;

-- ===========================================================================
-- Polytos Phase 8 — Membership Settings
--
-- The client's instruction is one sentence: *"The client does not want
-- complicated membership policy workflows."* Seven things an ordinary
-- business user is made to understand today — Version 1.0, Version 2.0,
-- drafting, approving, publishing, putting in force, and transition
-- management — are internal implementation concepts, and none of them is a
-- daily business workflow.
--
-- What they are **not** is decoration. Effective-dated versions are why an
-- approved loan cannot be repriced and why a member who joined in March is
-- still held to March's terms in June. §3 of the brief is explicit that the
-- financial integrity mechanisms stay. So this migration does not remove the
-- versioning; it removes the **manual labour** of operating it.
--
-- ## The shape of the answer
--
-- One act — "save these settings" — does, in one transaction, what the Owner
-- previously did in four or five deliberate steps:
--
--     draft the next version  ->  record its effective date  ->  approve it
--       ->  put it in force   ->  supersede the one it replaces
--
-- `publish_membership_terms()` below is that act. Every rule that made those
-- steps safe is still enforced, by the same triggers and constraints as
-- before: the status sequence, the freeze on a version anybody is enrolled
-- under, approval attribution stamped from the session, the capability check,
-- and Row Level Security. Nothing is restated and nothing is bypassed — the
-- function simply performs the steps in the right order so that a person does
-- not have to know they exist.
--
-- ## Two kinds of setting, and why they live in different places
--
-- **Terms** are contractual: the registration fee, the savings minimum, the
-- interest basis, the benefit amounts. They are versioned, because a member
-- is held to the ones that applied when they joined. They go on
-- `membership_policy_versions`, as they already do.
--
-- **Availability** is operational: whether the business is offering savings
-- *at all*, today. It is current-state, and it must be, because a versioned
-- availability flag would not work: existing members are governed by the
-- version they joined under, so turning savings off in version 2.3 would
-- leave every existing member still saving under 2.2. An availability switch
-- that does not actually close the counter is not a switch.
--
-- So availability is a singleton — `membership_settings` — in the same shape
-- and for the same reason as `business_settings` and `finance_settings`.
--
-- ## Why availability is NOT folded into `membership_policy_allows()`
--
-- It was, in the first cut of this migration, on the principle that a second
-- gate is a second place to forget. That principle is right in general and
-- wrong here, and the reason is worth recording, because it is the kind of
-- mistake that looks like good hygiene.
--
-- `membership_policy_allows()` is asked by far more than intake. It is asked
-- by `request_savings_withdrawal()`, by `post_benefit_payment()`, and by
-- `savings_qualification_under_policy()`. Folding availability into it meant
-- that an Owner switching savings off would:
--
--   * stop a member withdrawing a balance the business already owes them,
--   * stop an already-approved benefit claim from being paid, and
--   * report every member as unqualified, which in turn made every member
--     loan eligibility read fail.
--
-- All three are exactly what §8 of the brief forbids: *"preserve historical
-- savings transactions, accrued entitlements, prior benefit decisions"*. An
-- availability switch is a decision about what the business will **take on**,
-- not a cancellation of what it already owes.
--
-- So the gate keeps the meaning it has had since Phase 1 — *do these terms
-- open this activity* — and availability is enforced where a new commitment
-- is created, by `membership_intake_open()` and five guard triggers on the
-- tables where intake actually happens. Five named acts are refused; nothing
-- else changes. That is a second gate, and it is deliberately narrow enough
-- that its whole extent can be read in one place, which is section 3.
--
-- ## The effective-date index, and what replaces it
--
-- `membership_policy_versions_effective_from_unique` asserted that no two
-- non-draft versions share a calendar day. That was a reasonable modelling
-- rule when publishing a version was a half-hour of deliberate work. It is
-- wrong now: an Owner who configures general settings, then savings, then
-- lending has saved three times in one afternoon, and each save is a version.
--
-- It is replaced by something stricter rather than looser. Each non-draft
-- version now records **the version it replaced** and **the exact interval it
-- was in force for**:
--
--     supersedes_id    the version this one replaced, unique — a version is
--                      replaced at most once, so the chain cannot fork
--     in_force_from    the moment it took effect
--     in_force_until   the moment it stopped, NULL while it is in force
--
-- "Which version governed an enrolment at 14:32 on 5 December" was previously
-- answered by assuming no two versions shared the day. It is now answered
-- exactly, to the microsecond, by a gapless non-overlapping chain. That is a
-- strictly stronger guarantee, and `tests/db/membership-settings.test.ts`
-- asserts the chain rather than trusting this comment.
--
-- The date column keeps its job — `effective_from` is still what
-- `active_membership_policy_id()` compares against the business date, so a
-- version dated tomorrow still does not govern today.
--
-- ## What this migration deliberately does not do
--
--   * It does not move existing members onto new terms. That is
--     `transition_membership_to_policy()`, it requires each member's recorded
--     acceptance, and it stays exactly as it is. Saving settings changes what
--     **future** applications are offered; §8 of the brief asks for that
--     distinction and this is where it is drawn.
--   * It does not reprice anything. No `loans` row, no `loan_schedules` row,
--     no ledger posting and no savings transaction is written anywhere below.
--   * It does not invent a financial term. Every value published is one a
--     person typed, every undecided rule stays NULL, and the two decisions
--     the client has never answered — the medical annual ceiling and the
--     profit distribution basis — are still NULL until somebody records them.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. The in-force chain
-- ---------------------------------------------------------------------------

-- `if not exists` on every piece of this migration's DDL, and a guard around
-- the three constraints, which have no `if not exists` form. The work order
-- asks for migration repeatability and idempotence (§14), and a settings
-- backend is exactly the sort of migration somebody re-runs while recovering a
-- half-applied upgrade.
alter table public.membership_policy_versions
  add column if not exists supersedes_id uuid
    references public.membership_policy_versions(id) on delete restrict,
  add column if not exists in_force_from timestamptz,
  add column if not exists in_force_until timestamptz;

comment on column public.membership_policy_versions.supersedes_id is
  'The version this one replaced. Unique, so the chain of terms cannot fork. NULL for the first version a business ever put in force.';
comment on column public.membership_policy_versions.in_force_from is
  'The moment this version took effect. NULL while it is a draft.';
comment on column public.membership_policy_versions.in_force_until is
  'The moment this version stopped being in force. NULL while it is in force. With in_force_from it gives the exact interval a version governed, which is what answers "which terms applied when this happened".';

-- The backfill comes BEFORE the constraints, and that order is the whole
-- point of this block rather than a matter of taste. A database that already
-- has a version in force has it with no recorded start, because until this
-- migration there was no column to record one in — so a constraint added
-- first is validated against exactly the rows the backfill exists to repair,
-- and the upgrade fails on a database that is in no way wrong. Phase 8's own
-- fresh install did not catch this (both shipped versions are drafts, so
-- there was nothing to backfill); `scripts/verify-policy-upgrade.mjs`, which
-- seeds a book at an older migration state and upgrades it, did.
--
-- `coalesce(approved_at, created_at)`: the moment of approval where the row
-- records one, and otherwise the moment the row was created. A version marked
-- active took effect at some point, and `created_at` is the best recorded
-- evidence of when; the alternative is refusing the upgrade outright, which
-- would leave a business unable to move at all. Nothing is invented — both
-- are facts already on the row — and the guard below still stops the
-- migration if anything is left in force with no start it could derive.
do $$
declare
  v_unchained bigint;
begin
  update public.membership_policy_versions
     set in_force_from = coalesce(approved_at, created_at)
   where status <> 'draft'
     and in_force_from is null;

  update public.membership_policy_versions
     set in_force_until = pg_catalog.now()
   where status = 'superseded'
     and in_force_until is null;

  select pg_catalog.count(*) into v_unchained
  from public.membership_policy_versions
  where status <> 'draft' and in_force_from is null;

  if v_unchained > 0 then
    raise exception
      '% policy version(s) are in force or superseded with no recorded start. Record their in_force_from before upgrading.',
      v_unchained using errcode = 'P0001';
  end if;
end;
$$;

-- A version is replaced at most once. Two versions claiming to replace the
-- same predecessor would be two different histories of the same business.
create unique index if not exists membership_policy_versions_supersedes_unique
  on public.membership_policy_versions (supersedes_id)
  where supersedes_id is not null;

-- Nothing supersedes itself; the interval matches the status, in both
-- directions; and the interval is ordered. `add constraint` has no
-- `if not exists` form, so each is added only when it is not already there.
do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid = 'public.membership_policy_versions'::regclass
      and conname = 'membership_policy_supersedes_not_self'
  ) then
    alter table public.membership_policy_versions
      add constraint membership_policy_supersedes_not_self
        check (supersedes_id is null or supersedes_id <> id);
  end if;

  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid = 'public.membership_policy_versions'::regclass
      and conname = 'membership_policy_in_force_matches_status'
  ) then
    alter table public.membership_policy_versions
      add constraint membership_policy_in_force_matches_status
        check (
          (status = 'draft'
             and in_force_from is null and in_force_until is null)
          or (status = 'active'
                and in_force_from is not null and in_force_until is null)
          or (status = 'superseded'
                and in_force_from is not null)
        );
  end if;

  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid = 'public.membership_policy_versions'::regclass
      and conname = 'membership_policy_in_force_interval_ordered'
  ) then
    alter table public.membership_policy_versions
      add constraint membership_policy_in_force_interval_ordered
        check (in_force_until is null or in_force_until > in_force_from);
  end if;
end
$$;

-- The rule this replaces. Dropped only now that the chain above says the
-- same thing more precisely; see the header.
drop index if exists public.membership_policy_versions_effective_from_unique;

comment on index public.membership_policy_versions_supersedes_unique is
  'Polytos Phase 8. A version is superseded at most once, so the chain of terms is linear. Replaces membership_policy_versions_effective_from_unique, which assumed no two versions could share a calendar day — an assumption that stopped being true when saving settings became one act instead of five.';

-- The guard freezes contractual columns. The chain columns are provenance,
-- not terms, and they are written by the publishing function as part of the
-- very update that activates a version — so they must not be frozen, and
-- they must not be forgeable either. `membership_policy_versions_guard`
-- already rejects a rewrite of `id` and `created_at`; the chain gets the same
-- treatment, in its own trigger so that the existing guard is not edited.
create or replace function public.membership_policy_chain_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Append-only. A recorded interval is evidence of what governed somebody,
  -- so it may be completed once and never rewritten.
  if old.in_force_from is not null
     and new.in_force_from is distinct from old.in_force_from then
    raise exception
      'Policy version % took effect at %, and that cannot be rewritten.',
      old.version, old.in_force_from using errcode = 'P0001';
  end if;

  if old.in_force_until is not null
     and new.in_force_until is distinct from old.in_force_until then
    raise exception
      'Policy version % stopped being in force at %, and that cannot be rewritten.',
      old.version, old.in_force_until using errcode = 'P0001';
  end if;

  if old.supersedes_id is not null
     and new.supersedes_id is distinct from old.supersedes_id then
    raise exception
      'Policy version % already records the version it replaced.',
      old.version using errcode = 'P0001';
  end if;

  return new;
end;
$$;

comment on function public.membership_policy_chain_guard() is
  'Polytos Phase 8. BEFORE UPDATE on membership_policy_versions: in_force_from, in_force_until and supersedes_id are write-once. They are the record of which terms governed which period, which is evidence rather than configuration.';

drop trigger if exists membership_policy_versions_chain_guard
  on public.membership_policy_versions;
create trigger membership_policy_versions_chain_guard
  before update on public.membership_policy_versions
  for each row execute function public.membership_policy_chain_guard();

revoke all on function public.membership_policy_chain_guard()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Availability — the operational half
--
-- Five switches, one per membership activity, in the order they can first
-- happen to a member. A business that is not running its savings scheme yet
-- turns savings off; the counter then says so, in a sentence, rather than
-- failing in a way that looks broken.
--
-- ## Why a singleton and not a column on the version
--
-- In the header, and it is the whole reason this table exists: a member is
-- governed by the version they joined under, so a versioned switch would
-- leave existing members transacting under the version that still had the
-- activity on. Availability has to be a fact about today.
--
-- ## Why profit sharing starts off
--
-- §4 of the brief: *"Do not silently enable profit sharing without defined
-- business rules."* The distribution basis has never been decided, so an
-- `is_profit_sharing_enabled` that ever went true would be this system
-- inventing the company's dividend formula. It starts off, and turning it on
-- is refused until the basis is recorded — which the save function below
-- enforces, not a comment.
--
-- ## Why the other four start on
--
-- Because the policy gate is already closed on a fresh installation, so
-- "offered" defaults being true changes nothing about what a fresh install
-- permits. They mean *the business has not said it is withholding this*,
-- which is the truthful default for a product whose whole purpose is a
-- membership programme. Nothing opens until the Owner saves the terms.
-- ---------------------------------------------------------------------------

create table if not exists public.membership_settings (
  id smallint primary key default 1,

  enrolment_offered       boolean not null default true,
  savings_offered         boolean not null default true,
  member_lending_offered  boolean not null default true,
  benefits_offered        boolean not null default true,
  -- Off. See above.
  profit_sharing_offered  boolean not null default false,

  -- Why an activity is withheld, in the business's own words, shown to the
  -- member and to the counter instead of a dead control. NULL where the
  -- activity is offered.
  enrolment_withheld_reason      text,
  savings_withheld_reason        text,
  member_lending_withheld_reason text,
  benefits_withheld_reason       text,
  profit_sharing_withheld_reason text,

  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  updated_by uuid references public.profiles(id) on delete set null,

  constraint membership_settings_singleton check (id = 1),

  -- A reason belongs to a withheld activity. A reason on an activity that is
  -- offered would be shown to nobody and would rot.
  constraint membership_settings_enrolment_reason
    check (enrolment_offered or enrolment_withheld_reason is not null),
  constraint membership_settings_savings_reason
    check (savings_offered or savings_withheld_reason is not null),
  constraint membership_settings_lending_reason
    check (member_lending_offered or member_lending_withheld_reason is not null),
  constraint membership_settings_benefits_reason
    check (benefits_offered or benefits_withheld_reason is not null),
  constraint membership_settings_profit_reason
    check (profit_sharing_offered or profit_sharing_withheld_reason is not null),

  constraint membership_settings_enrolment_reason_absent
    check (not enrolment_offered or enrolment_withheld_reason is null),
  constraint membership_settings_savings_reason_absent
    check (not savings_offered or savings_withheld_reason is null),
  constraint membership_settings_lending_reason_absent
    check (not member_lending_offered or member_lending_withheld_reason is null),
  constraint membership_settings_benefits_reason_absent
    check (not benefits_offered or benefits_withheld_reason is null),
  constraint membership_settings_profit_reason_absent
    check (not profit_sharing_offered or profit_sharing_withheld_reason is null),

  constraint membership_settings_reasons_sane check (
    (enrolment_withheld_reason is null
       or char_length(pg_catalog.btrim(enrolment_withheld_reason)) between 3 and 500)
    and (savings_withheld_reason is null
       or char_length(pg_catalog.btrim(savings_withheld_reason)) between 3 and 500)
    and (member_lending_withheld_reason is null
       or char_length(pg_catalog.btrim(member_lending_withheld_reason)) between 3 and 500)
    and (benefits_withheld_reason is null
       or char_length(pg_catalog.btrim(benefits_withheld_reason)) between 3 and 500)
    and (profit_sharing_withheld_reason is null
       or char_length(pg_catalog.btrim(profit_sharing_withheld_reason)) between 3 and 500)
  )
);

comment on table public.membership_settings is
  'Polytos Phase 8. Whether the business is currently offering each membership activity, and why not where it is withheld. Current-state and deliberately not versioned: a member is governed by the policy version they joined under, so a versioned switch would not close the counter for existing members. The contractual terms are on membership_policy_versions.';

-- The one row, seeded only when there is none. `on conflict do nothing` is not
-- enough on a re-run: membership_settings_no_insert_or_delete below is a
-- statement-level trigger, so it fires on an INSERT that would insert nothing.
-- Inside the `if`, the statement is never reached on a database that already
-- has the row.
do $$
begin
  if not exists (select 1 from public.membership_settings) then
    insert into public.membership_settings (id, profit_sharing_withheld_reason)
    values (1, 'The year-end profit distribution basis has not been decided.');
  end if;
end
$$;

drop trigger if exists membership_settings_set_updated_at on public.membership_settings;
create trigger membership_settings_set_updated_at
  before update on public.membership_settings
  for each row execute function public.set_updated_at();

drop trigger if exists audit_membership_settings_change on public.membership_settings;
create trigger audit_membership_settings_change
  after update on public.membership_settings
  for each row execute function public.audit_settings_change();

-- One row, for ever. Deleting it would make every gate unanswerable.
drop trigger if exists membership_settings_no_insert_or_delete on public.membership_settings;
create trigger membership_settings_no_insert_or_delete
  before insert or delete on public.membership_settings
  for each statement execute function public.reject_mutation();

alter table public.membership_settings enable row level security;
revoke all on table public.membership_settings from anon, authenticated;
grant select on table public.membership_settings to authenticated;

-- Read by everyone who can see the membership programme, because the counter
-- has to be able to say "savings are not being taken at the moment". Written
-- only through `save_membership_availability()`, which is why there is no
-- update policy at all: the function is SECURITY DEFINER and checks the
-- capability itself.
drop policy if exists membership_settings_select on public.membership_settings;
create policy membership_settings_select
  on public.membership_settings
  for select
  to authenticated
  -- Hoisted. `(select ...)` makes the capability check an InitPlan evaluated
  -- once for the statement rather than a function call per candidate row —
  -- the rule `tests/db/rls-hoisting.test.ts` holds every policy in this
  -- schema to. One row today, and the rule is uniform so that it does not
  -- have to be remembered on the table where it starts to matter.
  using ((select public.user_has_permission('membership:view')));

comment on policy membership_settings_select on public.membership_settings is
  'Anybody who can see the membership programme can read which activities are being offered. There is no update policy: availability is written only through save_membership_availability(), which requires membership_policy:manage.';

-- ---------------------------------------------------------------------------
-- 3. Availability, and the five acts it refuses
--
-- `membership_policy_allows()` is left exactly as Phase 4 left it: it answers
-- whether a set of terms opens an activity. Availability is the operational
-- half, and it is applied only where the business takes on something new.
--
-- The five acts, and why each is intake rather than history:
--
--   enrolment  a new membership row                  — a new member
--   savings    a new savings account                 — a new account
--   savings    a deposit                             — new money in
--   lending    a member loan put up for approval     — a new advance
--   benefits   a new benefit claim                   — a new liability
--
-- What is deliberately NOT refused, and must not be: withdrawing a balance
-- the business holds, paying a claim that has already been decided, recording
-- a repayment on an existing loan, reversing a transaction, closing an
-- account, and every read. Those concern money already owed. §8: *"Do not
-- recalculate previously recorded transactions using new settings."*
-- ---------------------------------------------------------------------------

create or replace function public.membership_activity_offered(p_activity text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_settings public.membership_settings%rowtype;
begin
  if p_activity is null or p_activity not in (
       'enrolment', 'savings', 'lending', 'benefits', 'profit_sharing'
     ) then
    raise exception
      'There is no membership activity called %. The activities the business can offer are enrolment, savings, lending, benefits and profit_sharing.',
      coalesce(p_activity, '(null)') using errcode = 'P0001';
  end if;

  select * into v_settings from public.membership_settings where id = 1;

  -- No availability row is a broken installation, not an open one.
  if not found then
    return false;
  end if;

  return coalesce(
    case p_activity
      when 'enrolment'      then v_settings.enrolment_offered
      when 'savings'        then v_settings.savings_offered
      when 'lending'        then v_settings.member_lending_offered
      when 'benefits'       then v_settings.benefits_offered
      when 'profit_sharing' then v_settings.profit_sharing_offered
    end,
    false
  );
end;
$$;

comment on function public.membership_activity_offered(text) is
  'Polytos Phase 8. Whether the business is currently offering an activity at all, from the membership_settings singleton. The operational half of the gate. It says nothing about whether the terms are complete — that is membership_policy_allows() — and nothing about money already owed, which an availability switch never withdraws.';

-- Not reachable over the API. A screen asks `membership_activity_readiness()`,
-- which returns `offered` and the withheld reason for every activity in one
-- call; this is the half the triggers below run, and granting it would
-- advertise a second way to ask a question that is already answered.
revoke all on function public.membership_activity_offered(text)
  from public, anon, authenticated;

-- The two halves together: may the business take on something new of this
-- kind, under these terms, today? This is the question every screen asks and
-- the one the five triggers below enforce.
create or replace function public.membership_intake_open(
  p_version_id uuid,
  p_activity text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.membership_policy_allows(p_version_id, p_activity)
     and public.membership_activity_offered(p_activity);
$$;

comment on function public.membership_intake_open(uuid, text) is
  'Polytos Phase 8. Whether the business may take on a new membership, savings account, deposit, member loan or benefit claim: the terms open the activity AND the business is currently offering it. The question the Membership Settings readiness panel asks and the five intake guards enforce. Not the question asked of a withdrawal, a benefit payment or a repayment, which concern money already owed.';

revoke all on function public.membership_intake_open(uuid, text) from public, anon;
grant execute on function public.membership_intake_open(uuid, text) to authenticated;

-- Why the refusal names the business's own sentence
--
-- An officer refused at the counter needs to know whether somebody is still
-- deciding something or whether the business has closed the activity on
-- purpose. §9: *"A feature intentionally disabled by the Owner must not
-- appear broken."* The withheld reason is the Owner's own words, typed in
-- Membership Settings, so it is the sentence to show.
create or replace function public.membership_withheld_reason(p_activity text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_settings public.membership_settings%rowtype;
  v_reason text;
begin
  select * into v_settings from public.membership_settings where id = 1;

  if not found then
    return 'Membership settings have not been installed.';
  end if;

  v_reason := case p_activity
    when 'enrolment'      then v_settings.enrolment_withheld_reason
    when 'savings'        then v_settings.savings_withheld_reason
    when 'lending'        then v_settings.member_lending_withheld_reason
    when 'benefits'       then v_settings.benefits_withheld_reason
    when 'profit_sharing' then v_settings.profit_sharing_withheld_reason
  end;

  return coalesce(
    v_reason,
    'The business is not offering this at the moment.'
  );
end;
$$;

revoke all on function public.membership_withheld_reason(text)
  from public, anon, authenticated;

-- 3.1 Enrolment: a new membership
create or replace function public.memberships_guard_availability()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.membership_activity_offered('enrolment') then
    raise exception
      'The business is not enrolling members at the moment. %',
      public.membership_withheld_reason('enrolment')
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

revoke all on function public.memberships_guard_availability()
  from public, anon, authenticated;

drop trigger if exists memberships_guard_availability on public.memberships;
create trigger memberships_guard_availability
  before insert on public.memberships
  for each row execute function public.memberships_guard_availability();

-- 3.2 Savings: a new account
create or replace function public.savings_accounts_guard_availability()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.membership_activity_offered('savings') then
    raise exception
      'The business is not operating savings at the moment, so no account can be opened. %',
      public.membership_withheld_reason('savings')
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

revoke all on function public.savings_accounts_guard_availability()
  from public, anon, authenticated;

drop trigger if exists savings_accounts_guard_availability on public.savings_accounts;
create trigger savings_accounts_guard_availability
  before insert on public.savings_accounts
  for each row execute function public.savings_accounts_guard_availability();

-- 3.3 Savings: money in
--
-- Deposits only. A withdrawal is the member's own balance leaving, and a
-- reversal corrects a record that already exists; neither is intake, and
-- refusing either would be the switch confiscating money rather than closing
-- a counter.
create or replace function public.savings_transactions_guard_availability()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind = 'deposit' and not public.membership_activity_offered('savings') then
    raise exception
      'The business is not taking savings deposits at the moment. %',
      public.membership_withheld_reason('savings')
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

revoke all on function public.savings_transactions_guard_availability()
  from public, anon, authenticated;

drop trigger if exists savings_transactions_guard_availability on public.savings_transactions;
create trigger savings_transactions_guard_availability
  before insert on public.savings_transactions
  for each row execute function public.savings_transactions_guard_availability();

-- 3.4 Member lending: a new advance put up for approval
--
-- The gate is on the move *into* the approval queue, and on approval itself,
-- not on the draft. A Secretary who has spent twenty minutes preparing a file
-- keeps it; what is refused is committing the business's money to it. And
-- every later status — active, cleared, cancelled — is untouched, because an
-- approved loan runs to its contractual end whatever the business later
-- decides to offer. §8: *"Do not retrospectively reprice approved loans."*
create or replace function public.loans_guard_member_lending_availability()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.membership_id is null then
    return new;
  end if;

  if new.status not in ('pending_approval', 'approved') then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.status = new.status then
    return new;
  end if;

  if not public.membership_activity_offered('lending') then
    raise exception
      'The business is not lending to members at the moment, so loan % cannot be put up for approval. %',
      new.loan_number, public.membership_withheld_reason('lending')
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

revoke all on function public.loans_guard_member_lending_availability()
  from public, anon, authenticated;

drop trigger if exists loans_guard_member_lending_availability on public.loans;
create trigger loans_guard_member_lending_availability
  before insert or update of status on public.loans
  for each row execute function public.loans_guard_member_lending_availability();

-- 3.5 Benefits: a new claim
--
-- Submission only. Assessment, approval and payment of a claim that already
-- exists are decisions about a liability the business has already taken on,
-- and §8 preserves prior benefit decisions explicitly.
create or replace function public.benefit_claims_guard_availability()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.membership_activity_offered('benefits') then
    raise exception
      'The business is not accepting benefit claims at the moment. %',
      public.membership_withheld_reason('benefits')
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

revoke all on function public.benefit_claims_guard_availability()
  from public, anon, authenticated;

drop trigger if exists benefit_claims_guard_availability on public.benefit_claims;
create trigger benefit_claims_guard_availability
  before insert on public.benefit_claims
  for each row execute function public.benefit_claims_guard_availability();

-- ---------------------------------------------------------------------------
-- 4. The version in force, and the one the settings screen is editing
--
-- On a fresh installation nothing is in force and two drafts ship: 1.0, the
-- client's founding document, and 2.0, their October 2026 decisions. The
-- settings screen reads whichever is the more complete starting point and
-- publishes *that* rather than minting a third, so a business that accepts
-- the shipped figures ends up in force on the version its own management
-- signed off, with 1.0 left as the superseded proposal it always was.
-- ---------------------------------------------------------------------------

create or replace function public.membership_terms_in_force()
returns public.membership_policy_versions
language sql
stable
security definer
set search_path = ''
as $$
  select v.*
  from public.membership_policy_versions v
  where v.status = 'active'
  limit 1;
$$;

comment on function public.membership_terms_in_force() is
  'Polytos Phase 8. The membership policy version currently in force, whatever its effective date, or no row when none is. Distinct from active_membership_policy_id(), which also asks whether the version has started and is what a posting consults.';

revoke all on function public.membership_terms_in_force() from public, anon;
grant execute on function public.membership_terms_in_force() to authenticated;

/**
 * The row the settings screen is editing.
 *
 * The version in force, or — on a fresh installation — the shipped draft with
 * the most decisions already recorded. Ties break on the higher version
 * number, which is the later statement of the business's intent.
 */
create or replace function public.membership_terms_baseline()
returns public.membership_policy_versions
language sql
stable
security definer
set search_path = ''
as $$
  select v.*
  from public.membership_policy_versions v
  where v.status = 'active'
     or (v.status = 'draft' and v.approved_at is null)
  order by
    (v.status = 'active') desc,
    (
      (v.interest_basis is not null)::int
      + (v.interest_method is not null)::int
      + (v.savings_to_loan_multiplier_bps is not null)::int
      + (v.qualifying_months_consecutive is not null)::int
      + (v.savings_withdrawal_with_active_loan is not null)::int
      + (v.medical_benefit_cap_mode is not null)::int
      + (v.medical_benefit_claims_per_year is not null)::int
      + (v.benefit_qualification_basis is not null)::int
      + (v.medical_benefit_year_basis is not null)::int
      + (v.death_confirmations_required is not null)::int
      + (v.profit_distribution_basis is not null)::int
    ) desc,
    (pg_catalog.split_part(v.version, '.', 1))::int desc,
    (pg_catalog.split_part(v.version, '.', 2))::int desc
  limit 1;
$$;

comment on function public.membership_terms_baseline() is
  'Polytos Phase 8. The policy version the Membership Settings screen reads and writes: the one in force, or on a fresh installation the shipped draft carrying the most recorded decisions. Never invents figures — it only chooses which existing row is the starting point.';

revoke all on function public.membership_terms_baseline() from public, anon;
grant execute on function public.membership_terms_baseline() to authenticated;

-- ---------------------------------------------------------------------------
-- 5. The next version number
--
-- Minor increments within the major the business is already on, because a
-- settings change is a revision of the same programme and not a new one.
-- `version` is unique and shaped `major.minor`, so the next free minor is
-- found rather than assumed.
-- ---------------------------------------------------------------------------

create or replace function public.next_membership_policy_version(p_from text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_major int;
  v_minor int;
  v_candidate text;
begin
  if p_from is null or p_from !~ '^[0-9]+\.[0-9]+$' then
    raise exception 'A policy version number is shaped major.minor; received %.',
      coalesce(p_from, '(null)') using errcode = 'P0001';
  end if;

  v_major := (pg_catalog.split_part(p_from, '.', 1))::int;
  v_minor := (pg_catalog.split_part(p_from, '.', 2))::int;

  loop
    v_minor := v_minor + 1;

    if v_minor > 9999 then
      raise exception
        'Version %.% is as far as this major version goes. Record the next programme as %.0.',
        v_major, v_minor, v_major + 1 using errcode = 'P0001';
    end if;

    v_candidate := v_major || '.' || v_minor;

    exit when not exists (
      select 1 from public.membership_policy_versions where version = v_candidate
    );
  end loop;

  return v_candidate;
end;
$$;

comment on function public.next_membership_policy_version(text) is
  'Polytos Phase 8. The next free minor version number after a given one. A settings change is a revision of the same programme, so the major stays.';

revoke all on function public.next_membership_policy_version(text)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. Publishing — the one act that replaces five
--
-- Takes the changed columns, carries everything else forward from the version
-- in force, and in one transaction drafts, dates, approves, puts in force and
-- supersedes. Every rule that made those five steps safe still runs: this
-- function does not restate one of them.
--
-- ## It refuses a change that would silently reprice anybody
--
-- It cannot, in fact — nothing here writes to a loan, a schedule, a savings
-- transaction or the ledger, and existing members stay on the version they
-- joined under until somebody transitions them with their recorded
-- acceptance. That is stated in a test rather than trusted to this comment:
-- `tests/db/membership-settings.test.ts` approves a loan, saves new settings,
-- and asserts the loan's rate, term, schedule and every due date are
-- byte-identical afterwards.
--
-- ## Idempotence
--
-- A save that changes nothing publishes nothing and returns the version
-- already in force. An Owner who opens the screen and presses Save does not
-- accumulate versions, and a retried request does not either.
-- ---------------------------------------------------------------------------

create or replace function public.publish_membership_terms(
  p_changes jsonb,
  p_section text,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_base      public.membership_policy_versions;
  v_in_force  public.membership_policy_versions;
  v_merged    public.membership_policy_versions;
  v_base_json jsonb;
  v_next      text;
  v_new_id    uuid;
  -- The moment this save takes effect.
  --
  -- `now()` is the transaction's start, which is the right stamp for an
  -- atomic publish — except when two sections are saved in one transaction,
  -- where it would make the second one's interval start at the same
  -- microsecond the first one's ended. That is a zero-length interval, which
  -- `membership_policy_in_force_interval_ordered` refuses, and rightly: an
  -- interval of no duration cannot have governed anything. So the stamp is
  -- advanced past the outgoing version's start where it has to be, below,
  -- and the chain stays strictly ordered and gapless either way.
  v_now       timestamptz := pg_catalog.now();
  v_changed   jsonb := '{}'::jsonb;
  v_key       text;
begin
  if auth.uid() is not null
     and not public.user_has_permission('membership_policy:manage') then
    raise exception
      'Changing membership settings requires the membership_policy:manage capability.'
      using errcode = '42501';
  end if;

  if p_changes is null or pg_catalog.jsonb_typeof(p_changes) <> 'object' then
    raise exception 'No membership settings were supplied.' using errcode = 'P0001';
  end if;

  if p_section is null or pg_catalog.btrim(p_section) = '' then
    raise exception 'A settings save records which section it came from.'
      using errcode = 'P0001';
  end if;

  -- Serialize concurrent saves. Two Owners pressing Save at the same moment
  -- must not both mint a version from the same baseline; the second waits and
  -- then reads the first one's result as its own baseline.
  perform 1 from public.membership_settings where id = 1 for update;

  v_in_force := public.membership_terms_in_force();
  v_base := public.membership_terms_baseline();

  if v_base.id is null then
    raise exception
      'There is no membership policy version to configure. This installation is incomplete.'
      using errcode = 'P0001';
  end if;

  v_base_json := pg_catalog.to_jsonb(v_base);

  -- Only columns the baseline actually has, so a typo in a caller cannot
  -- quietly invent a setting that no gate reads.
  for v_key in select pg_catalog.jsonb_object_keys(p_changes) loop
    if not v_base_json ? v_key then
      raise exception 'There is no membership setting called "%".', v_key
        using errcode = 'P0001';
    end if;

    if v_base_json -> v_key is distinct from p_changes -> v_key then
      v_changed := v_changed || pg_catalog.jsonb_build_object(
        v_key,
        pg_catalog.jsonb_build_object(
          'from', v_base_json -> v_key,
          'to', p_changes -> v_key
        )
      );
    end if;
  end loop;

  -- Typed, so a value outside a column's vocabulary fails here with that
  -- column named rather than deep inside an INSERT.
  v_merged := pg_catalog.jsonb_populate_record(
    null::public.membership_policy_versions,
    v_base_json || p_changes
  );

  perform public.assert_membership_terms_coherent(v_merged);

  -- --- Nothing changed ----------------------------------------------------
  if v_changed = '{}'::jsonb and v_in_force.id is not null then
    return v_in_force.id;
  end if;

  -- --- The fresh-installation path: adopt the shipped draft ---------------
  if v_in_force.id is null then
    update public.membership_policy_versions set
      title                                 = v_merged.title,
      effective_from                        = public.business_date(),
      registration_fee                      = v_merged.registration_fee,
      monthly_savings_minimum               = v_merged.monthly_savings_minimum,
      savings_qualifying_months             = v_merged.savings_qualifying_months,
      member_loan_interest_rate_bps         = v_merged.member_loan_interest_rate_bps,
      member_loan_max_term_months           = v_merged.member_loan_max_term_months,
      member_loan_weekly_cadence_max_months =
        v_merged.member_loan_weekly_cadence_max_months,
      non_member_loan_max_term_months       = v_merged.non_member_loan_max_term_months,
      medical_benefit_rate_bps              = v_merged.medical_benefit_rate_bps,
      medical_benefit_min_admission_days    = v_merged.medical_benefit_min_admission_days,
      family_condolence_benefit             = v_merged.family_condolence_benefit,
      member_bereavement_benefit            = v_merged.member_bereavement_benefit,
      interest_basis                        = v_merged.interest_basis,
      interest_method                       = v_merged.interest_method,
      savings_to_loan_multiplier_bps        = v_merged.savings_to_loan_multiplier_bps,
      qualifying_months_consecutive         = v_merged.qualifying_months_consecutive,
      savings_withdrawal_with_active_loan   =
        v_merged.savings_withdrawal_with_active_loan,
      profit_distribution_basis             = v_merged.profit_distribution_basis,
      medical_benefit_annual_cap            = v_merged.medical_benefit_annual_cap,
      medical_benefit_claims_per_year       = v_merged.medical_benefit_claims_per_year,
      medical_benefit_cap_mode              = v_merged.medical_benefit_cap_mode,
      medical_benefit_year_basis            = v_merged.medical_benefit_year_basis,
      benefit_qualification_basis           = v_merged.benefit_qualification_basis,
      benefit_waiting_period_days           = v_merged.benefit_waiting_period_days,
      death_confirmations_required          = v_merged.death_confirmations_required,
      meeting_absence_fine                  = v_merged.meeting_absence_fine,
      notes                                 = v_merged.notes
    where id = v_base.id;

    v_new_id := v_base.id;
  else
    -- --- The ordinary path: a new version, carrying everything forward -----
    v_next := public.next_membership_policy_version(v_in_force.version);

    insert into public.membership_policy_versions (
      version, title, effective_from, status,
      registration_fee, monthly_savings_minimum, savings_qualifying_months,
      member_loan_interest_rate_bps, member_loan_max_term_months,
      member_loan_weekly_cadence_max_months, non_member_loan_max_term_months,
      medical_benefit_rate_bps, medical_benefit_min_admission_days,
      family_condolence_benefit, member_bereavement_benefit,
      interest_basis, interest_method, savings_to_loan_multiplier_bps,
      qualifying_months_consecutive, savings_withdrawal_with_active_loan,
      profit_distribution_basis,
      medical_benefit_annual_cap, medical_benefit_claims_per_year,
      medical_benefit_cap_mode, medical_benefit_year_basis,
      benefit_qualification_basis, benefit_waiting_period_days,
      death_confirmations_required, meeting_absence_fine,
      notes, created_by
    )
    values (
      v_next, v_merged.title, public.business_date(), 'draft',
      v_merged.registration_fee, v_merged.monthly_savings_minimum,
      v_merged.savings_qualifying_months,
      v_merged.member_loan_interest_rate_bps, v_merged.member_loan_max_term_months,
      v_merged.member_loan_weekly_cadence_max_months,
      v_merged.non_member_loan_max_term_months,
      v_merged.medical_benefit_rate_bps, v_merged.medical_benefit_min_admission_days,
      v_merged.family_condolence_benefit, v_merged.member_bereavement_benefit,
      v_merged.interest_basis, v_merged.interest_method,
      v_merged.savings_to_loan_multiplier_bps,
      v_merged.qualifying_months_consecutive,
      v_merged.savings_withdrawal_with_active_loan,
      v_merged.profit_distribution_basis,
      v_merged.medical_benefit_annual_cap, v_merged.medical_benefit_claims_per_year,
      v_merged.medical_benefit_cap_mode, v_merged.medical_benefit_year_basis,
      v_merged.benefit_qualification_basis, v_merged.benefit_waiting_period_days,
      v_merged.death_confirmations_required, v_merged.meeting_absence_fine,
      v_merged.notes, public.current_profile_id()
    )
    returning id into v_new_id;
  end if;

  -- Approval, as its own update, because `membership_policy_versions_guard`
  -- stamps the approver from the session only when `approved_at` changes and
  -- freezes every figure from that moment. The figures go in first; the
  -- approval goes on top of them.
  update public.membership_policy_versions set
    approved_at        = v_now,
    approval_reference = pg_catalog.left(
      pg_catalog.btrim(
        coalesce(
          nullif(pg_catalog.btrim(p_note), ''),
          'Membership Settings — ' || p_section
        )
      ),
      200
    )
  where id = v_new_id;

  -- Two sections saved in one transaction share `now()`, so the handover
  -- instant is pushed one microsecond past the outgoing version's start. The
  -- two writes below then use the same value, which is what makes the chain
  -- gapless: the old version's `in_force_until` *is* the new one's
  -- `in_force_from`, exactly, and a test asserts that equality.
  if v_in_force.in_force_from is not null
     and v_now <= v_in_force.in_force_from then
    v_now := v_in_force.in_force_from + interval '1 microsecond';
  end if;

  -- The one in force steps down before the new one steps up:
  -- `membership_policy_versions_one_active` permits exactly one.
  if v_in_force.id is not null then
    update public.membership_policy_versions
       set status = 'superseded', in_force_until = v_now
     where id = v_in_force.id;
  end if;

  update public.membership_policy_versions
     set status        = 'active',
         in_force_from = v_now,
         supersedes_id = v_in_force.id
   where id = v_new_id;

  insert into public.audit_log (
    actor_profile_id, actor_auth_user_id, actor_label,
    action, entity_type, entity_id, old_values, new_values, metadata
  ) values (
    public.current_profile_id(), auth.uid(), public.audit_actor_label(),
    'membership_settings.saved', 'membership_policy_version', v_new_id::text,
    pg_catalog.jsonb_build_object(
      'version', v_in_force.version,
      'policy_version_id', v_in_force.id
    ),
    pg_catalog.jsonb_build_object(
      'version', (select version from public.membership_policy_versions
                  where id = v_new_id),
      'effective_from', public.business_date(),
      'in_force_from', v_now
    ),
    pg_catalog.jsonb_build_object(
      'section', p_section,
      'changed', v_changed,
      'supersedes', v_in_force.id,
      -- Stated in the audit record, not only on a screen: a settings save
      -- governs applications taken from now on. Members already enrolled
      -- keep the terms they accepted until they are transitioned.
      'applies_to', 'future applications; existing members keep their accepted terms'
    )
  );

  return v_new_id;
end;
$$;

comment on function public.publish_membership_terms(jsonb, text, text) is
  'Polytos Phase 8. Saves membership terms as one act: carries the version in force forward with the supplied changes, drafts, dates, approves, puts in force and supersedes, in one transaction and behind every rule that already governed those steps. Writes no loan, schedule, savings or ledger row, so no existing obligation is repriced. A save that changes nothing publishes nothing.';

revoke all on function public.publish_membership_terms(jsonb, text, text)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 7. Coherence, in the words the settings screen uses
--
-- The table's CHECK constraints are the authority and they are not restated
-- here. What this adds is the sentence: a constraint violation names a
-- constraint, and an Owner who typed a six-month weekly boundary onto a
-- five-month maximum term needs to be told *which field to fix*, in the
-- language of the form they are looking at.
--
-- Each refusal carries the form field's own name in `DETAIL`, so the
-- interface can put the message beside the control rather than at the top of
-- the page. Nothing here invents or defaults a value: every rule is either a
-- range the table already enforces or a relationship between two fields the
-- business filled in.
-- ---------------------------------------------------------------------------

create or replace function public.assert_membership_terms_coherent(
  p_terms public.membership_policy_versions
)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if pg_catalog.btrim(coalesce(p_terms.title, '')) = '' then
    raise exception 'Give the membership programme a name.'
      using errcode = 'P0001', detail = 'programmeName';
  end if;

  if p_terms.registration_fee is null
     or p_terms.registration_fee < 0
     or p_terms.registration_fee > 100000000 then
    raise exception
      'The registration fee must be between UGX 0 and UGX 100,000,000.'
      using errcode = 'P0001', detail = 'registrationFee';
  end if;

  if p_terms.monthly_savings_minimum is null
     or p_terms.monthly_savings_minimum <= 0
     or p_terms.monthly_savings_minimum > 1000000000 then
    raise exception
      'The minimum monthly savings contribution must be more than UGX 0 and at most UGX 1,000,000,000.'
      using errcode = 'P0001', detail = 'monthlySavingsMinimum';
  end if;

  if p_terms.savings_qualifying_months is null
     or p_terms.savings_qualifying_months < 1
     or p_terms.savings_qualifying_months > 60 then
    raise exception
      'The number of qualifying savings months must be between 1 and 60.'
      using errcode = 'P0001', detail = 'savingsQualifyingMonths';
  end if;

  -- The two interest choices, checked here as well as by the CHECK
  -- constraints on the table.
  --
  -- The form offers each as a picker, so a value outside these sets cannot
  -- come off the screen, and the constraint would catch it anyway. The reason
  -- to say it here is the sentence: a constraint violation reaches the Owner
  -- as "That action is not permitted on this record", because
  -- `mapDatabaseError` genericises what it cannot vouch for — and a refusal
  -- that does not name the control is a refusal somebody has to guess at.
  -- §5 asks the system to explain exactly which setting is wrong.
  if p_terms.interest_basis is not null
     and p_terms.interest_basis not in ('per_month', 'per_loan') then
    raise exception
      'Interest is charged either for each month of the loan or once for the whole loan. Choose one of those two.'
      using errcode = 'P0001', detail = 'interestBasis';
  end if;

  if p_terms.interest_method is not null
     and p_terms.interest_method not in ('flat', 'reducing_balance_monthly') then
    raise exception
      'Interest is worked out either on the original amount for the whole term, or on the balance still owed each month. Choose one of those two.'
      using errcode = 'P0001', detail = 'interestMethod';
  end if;

  if p_terms.member_loan_interest_rate_bps is null
     or p_terms.member_loan_interest_rate_bps < 0
     or p_terms.member_loan_interest_rate_bps > 100000 then
    raise exception 'The member loan interest rate must be between 0%% and 1000%%.'
      using errcode = 'P0001', detail = 'memberLoanInterestRate';
  end if;

  if p_terms.member_loan_max_term_months is null
     or p_terms.member_loan_max_term_months < 1
     or p_terms.member_loan_max_term_months > 120 then
    raise exception
      'The longest member loan must be between 1 and 120 months.'
      using errcode = 'P0001', detail = 'memberLoanMaxTermMonths';
  end if;

  if p_terms.non_member_loan_max_term_months is null
     or p_terms.non_member_loan_max_term_months < 1
     or p_terms.non_member_loan_max_term_months > 120 then
    raise exception
      'The longest loan for someone who is not a member must be between 1 and 120 months.'
      using errcode = 'P0001', detail = 'nonMemberLoanMaxTermMonths';
  end if;

  -- The cross-field rule the table states as `weekly_cadence_within_term`.
  if p_terms.member_loan_weekly_cadence_max_months is null
     or p_terms.member_loan_weekly_cadence_max_months < 0
     or p_terms.member_loan_weekly_cadence_max_months
        > p_terms.member_loan_max_term_months then
    raise exception
      'Member loans collect weekly up to a length that cannot exceed the longest member loan, which is % months.',
      p_terms.member_loan_max_term_months
      using errcode = 'P0001', detail = 'memberLoanWeeklyCadenceMaxMonths';
  end if;

  if p_terms.savings_to_loan_multiplier_bps is not null
     and (p_terms.savings_to_loan_multiplier_bps < 0
          or p_terms.savings_to_loan_multiplier_bps > 1000000) then
    raise exception
      'A member may borrow at most 100 times their savings.'
      using errcode = 'P0001', detail = 'savingsToLoanMultiplier';
  end if;

  if p_terms.medical_benefit_rate_bps is null
     or p_terms.medical_benefit_rate_bps < 0
     or p_terms.medical_benefit_rate_bps > 10000 then
    raise exception
      'The medical benefit must be between 0%% and 100%% of the eligible bill.'
      using errcode = 'P0001', detail = 'medicalBenefitRate';
  end if;

  if p_terms.medical_benefit_min_admission_days is null
     or p_terms.medical_benefit_min_admission_days < 0
     or p_terms.medical_benefit_min_admission_days > 365 then
    raise exception
      'The qualifying admission length must be between 0 and 365 days.'
      using errcode = 'P0001', detail = 'medicalBenefitMinAdmissionDays';
  end if;

  if p_terms.family_condolence_benefit is null
     or p_terms.family_condolence_benefit < 0
     or p_terms.family_condolence_benefit > 1000000000 then
    raise exception
      'The family condolence payment must be between UGX 0 and UGX 1,000,000,000.'
      using errcode = 'P0001', detail = 'familyCondolenceBenefit';
  end if;

  if p_terms.member_bereavement_benefit is null
     or p_terms.member_bereavement_benefit < 0
     or p_terms.member_bereavement_benefit > 1000000000 then
    raise exception
      'The member bereavement payment must be between UGX 0 and UGX 1,000,000,000.'
      using errcode = 'P0001', detail = 'memberBereavementBenefit';
  end if;

  -- `medical_cap_mode_coherent`, said as a sentence about the form.
  if p_terms.medical_benefit_cap_mode = 'amount'
     and p_terms.medical_benefit_annual_cap is null then
    raise exception
      'You chose a yearly ceiling for the medical benefit, so enter the amount of that ceiling.'
      using errcode = 'P0001', detail = 'medicalBenefitAnnualCap';
  end if;

  if p_terms.medical_benefit_cap_mode = 'no_separate_cap'
     and p_terms.medical_benefit_annual_cap is not null then
    raise exception
      'You chose to have no yearly ceiling on the medical benefit, so leave the ceiling amount empty.'
      using errcode = 'P0001', detail = 'medicalBenefitAnnualCap';
  end if;

  if p_terms.medical_benefit_annual_cap is not null
     and (p_terms.medical_benefit_annual_cap < 0
          or p_terms.medical_benefit_annual_cap > 1000000000) then
    raise exception
      'The medical benefit yearly ceiling must be between UGX 0 and UGX 1,000,000,000.'
      using errcode = 'P0001', detail = 'medicalBenefitAnnualCap';
  end if;

  if p_terms.medical_benefit_claims_per_year is not null
     and (p_terms.medical_benefit_claims_per_year < 0
          or p_terms.medical_benefit_claims_per_year > 52) then
    raise exception
      'The number of medical claims a member may make in a year must be between 0 and 52.'
      using errcode = 'P0001', detail = 'medicalBenefitClaimsPerYear';
  end if;

  -- `benefit_qualification_coherent`, said as a sentence about the form.
  if p_terms.benefit_qualification_basis = 'waiting_period_days'
     and p_terms.benefit_waiting_period_days is null then
    raise exception
      'You chose to qualify members for benefits by a waiting period, so enter how many days that period is.'
      using errcode = 'P0001', detail = 'benefitWaitingPeriodDays';
  end if;

  if p_terms.benefit_waiting_period_days is not null
     and (p_terms.benefit_waiting_period_days < 0
          or p_terms.benefit_waiting_period_days > 3650) then
    raise exception
      'The benefit waiting period must be between 0 and 3,650 days.'
      using errcode = 'P0001', detail = 'benefitWaitingPeriodDays';
  end if;

  if p_terms.death_confirmations_required is not null
     and (p_terms.death_confirmations_required < 1
          or p_terms.death_confirmations_required > 10) then
    raise exception
      'A death must be confirmed by between 1 and 10 people.'
      using errcode = 'P0001', detail = 'deathConfirmationsRequired';
  end if;

  if p_terms.meeting_absence_fine is not null
     and (p_terms.meeting_absence_fine < 0
          or p_terms.meeting_absence_fine > 100000000) then
    raise exception
      'The meeting absence charge must be between UGX 0 and UGX 100,000,000.'
      using errcode = 'P0001', detail = 'meetingAbsenceFine';
  end if;
end;
$$;

comment on function public.assert_membership_terms_coherent(public.membership_policy_versions) is
  'Polytos Phase 8. Raises with a sentence naming the settings field to fix, where the table''s own CHECK constraints would name a constraint. DETAIL carries the field name so the interface can put the message beside the control. Restates no rule the table does not already enforce and defaults nothing.';

revoke all on function
  public.assert_membership_terms_coherent(public.membership_policy_versions)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 8. The five section saves
--
-- One function per section of the Membership Settings screen, because that is
-- how a person works: they come to change the registration fee, not to
-- restate the whole programme. Each carries every other section forward
-- untouched, which `publish_membership_terms` does by construction.
--
-- Every parameter is a value a person typed. A NULL is "not configured", and
-- it stays NULL — the gate then holds that activity closed and the interface
-- names the setting that is missing. No function below chooses a figure.
-- ---------------------------------------------------------------------------

create or replace function public.save_membership_general_settings(
  p_programme_name text,
  p_registration_fee bigint,
  p_savings_qualifying_months smallint,
  p_meeting_absence_fine bigint default null,
  p_note text default null
)
returns uuid
language sql
security definer
set search_path = ''
as $$
  select public.publish_membership_terms(
    pg_catalog.jsonb_build_object(
      'title', pg_catalog.btrim(p_programme_name),
      'registration_fee', p_registration_fee,
      'savings_qualifying_months', p_savings_qualifying_months,
      'meeting_absence_fine', p_meeting_absence_fine
    ),
    'general',
    p_note
  );
$$;

comment on function public.save_membership_general_settings(text, bigint, smallint, bigint, text) is
  'Polytos Phase 8. Saves the general membership settings — the programme name, the registration fee, the number of qualifying savings months and the meeting absence charge — and puts them in force for applications taken from now on.';

create or replace function public.save_membership_savings_settings(
  p_monthly_savings_minimum bigint,
  p_qualifying_months_consecutive boolean,
  p_savings_withdrawal_with_active_loan text,
  p_note text default null
)
returns uuid
language sql
security definer
set search_path = ''
as $$
  select public.publish_membership_terms(
    pg_catalog.jsonb_build_object(
      'monthly_savings_minimum', p_monthly_savings_minimum,
      'qualifying_months_consecutive', p_qualifying_months_consecutive,
      'savings_withdrawal_with_active_loan', p_savings_withdrawal_with_active_loan
    ),
    'savings',
    p_note
  );
$$;

comment on function public.save_membership_savings_settings(bigint, boolean, text, text) is
  'Polytos Phase 8. Saves the member savings settings: the minimum monthly contribution, whether qualifying months must run consecutively, and whether savings may be withdrawn while a member loan is outstanding. Two of the five decisions isActivityReady() waits on.';

create or replace function public.save_member_lending_settings(
  p_member_loan_interest_rate_bps integer,
  p_interest_basis text,
  p_interest_method text,
  p_savings_to_loan_multiplier_bps integer,
  p_member_loan_max_term_months smallint,
  p_member_loan_weekly_cadence_max_months smallint,
  p_non_member_loan_max_term_months smallint,
  p_note text default null
)
returns uuid
language sql
security definer
set search_path = ''
as $$
  select public.publish_membership_terms(
    pg_catalog.jsonb_build_object(
      'member_loan_interest_rate_bps', p_member_loan_interest_rate_bps,
      'interest_basis', p_interest_basis,
      'interest_method', p_interest_method,
      'savings_to_loan_multiplier_bps', p_savings_to_loan_multiplier_bps,
      'member_loan_max_term_months', p_member_loan_max_term_months,
      'member_loan_weekly_cadence_max_months', p_member_loan_weekly_cadence_max_months,
      'non_member_loan_max_term_months', p_non_member_loan_max_term_months
    ),
    'member lending',
    p_note
  );
$$;

comment on function public.save_member_lending_settings(integer, text, text, integer, smallint, smallint, smallint, text) is
  'Polytos Phase 8. Saves the member lending settings: the rate, whether it is charged monthly or once per loan, whether it is flat or on a reducing balance, how much a member may borrow against their savings, and the loan lengths. Three of the five decisions isActivityReady() waits on. Changes nothing about a loan already approved.';

create or replace function public.save_membership_benefit_settings(
  p_medical_benefit_rate_bps integer,
  p_medical_benefit_min_admission_days smallint,
  p_medical_benefit_cap_mode text,
  p_medical_benefit_annual_cap bigint,
  p_medical_benefit_claims_per_year smallint,
  p_medical_benefit_year_basis text,
  p_benefit_qualification_basis text,
  p_benefit_waiting_period_days smallint,
  p_family_condolence_benefit bigint,
  p_member_bereavement_benefit bigint,
  p_death_confirmations_required smallint,
  p_note text default null
)
returns uuid
language sql
security definer
set search_path = ''
as $$
  select public.publish_membership_terms(
    pg_catalog.jsonb_build_object(
      'medical_benefit_rate_bps', p_medical_benefit_rate_bps,
      'medical_benefit_min_admission_days', p_medical_benefit_min_admission_days,
      'medical_benefit_cap_mode', p_medical_benefit_cap_mode,
      'medical_benefit_annual_cap', p_medical_benefit_annual_cap,
      'medical_benefit_claims_per_year', p_medical_benefit_claims_per_year,
      'medical_benefit_year_basis', p_medical_benefit_year_basis,
      'benefit_qualification_basis', p_benefit_qualification_basis,
      'benefit_waiting_period_days', p_benefit_waiting_period_days,
      'family_condolence_benefit', p_family_condolence_benefit,
      'member_bereavement_benefit', p_member_bereavement_benefit,
      'death_confirmations_required', p_death_confirmations_required
    ),
    'benefits',
    p_note
  );
$$;

comment on function public.save_membership_benefit_settings(integer, smallint, text, bigint, smallint, text, text, smallint, bigint, bigint, smallint, text) is
  'Polytos Phase 8. Saves the membership benefit settings: the medical share of a bill and its qualifying admission, whether there is a yearly ceiling and what it is, how many claims a year, which year that is measured over, how a member qualifies, the condolence and bereavement payments, and how many people must confirm a death. Prior benefit decisions are untouched.';

/**
 * Profit sharing.
 *
 * The only section that refuses to be switched on without its rule, because
 * §4 of the brief forbids silently enabling it: *"Do not silently enable
 * profit sharing without defined business rules."* A distribution basis is
 * the rule, and there is no default for it anywhere in this system.
 */
create or replace function public.save_profit_sharing_settings(
  p_offered boolean,
  p_profit_distribution_basis text,
  p_withheld_reason text default null,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if auth.uid() is not null
     and not public.user_has_permission('membership_policy:manage') then
    raise exception
      'Changing membership settings requires the membership_policy:manage capability.'
      using errcode = '42501';
  end if;

  if p_offered and p_profit_distribution_basis is null then
    raise exception
      'Choose how the year''s profit is shared between members before offering profit sharing. There is no default, because a dividend formula is the company''s to decide.'
      using errcode = 'P0001', detail = 'profitDistributionBasis';
  end if;

  v_id := public.publish_membership_terms(
    pg_catalog.jsonb_build_object(
      'profit_distribution_basis', p_profit_distribution_basis
    ),
    'profit sharing',
    p_note
  );

  perform public.save_membership_availability(
    p_profit_sharing_offered := p_offered,
    p_profit_sharing_withheld_reason := case
      when p_offered then null
      else coalesce(
        nullif(pg_catalog.btrim(p_withheld_reason), ''),
        'The business is not currently sharing profit with members.'
      )
    end
  );

  return v_id;
end;
$$;

comment on function public.save_profit_sharing_settings(boolean, text, text, text) is
  'Polytos Phase 8. Saves the year-end profit sharing settings. Refuses to offer profit sharing until the distribution basis is recorded: the brief forbids enabling it without defined business rules, and this system has no default dividend formula.';

revoke all on function public.save_membership_general_settings(text, bigint, smallint, bigint, text)
  from public, anon, authenticated;
grant execute on function public.save_membership_general_settings(text, bigint, smallint, bigint, text)
  to authenticated;

revoke all on function public.save_membership_savings_settings(bigint, boolean, text, text)
  from public, anon, authenticated;
grant execute on function public.save_membership_savings_settings(bigint, boolean, text, text)
  to authenticated;

revoke all on function public.save_member_lending_settings(integer, text, text, integer, smallint, smallint, smallint, text)
  from public, anon, authenticated;
grant execute on function public.save_member_lending_settings(integer, text, text, integer, smallint, smallint, smallint, text)
  to authenticated;

revoke all on function public.save_membership_benefit_settings(integer, smallint, text, bigint, smallint, text, text, smallint, bigint, bigint, smallint, text)
  from public, anon, authenticated;
grant execute on function public.save_membership_benefit_settings(integer, smallint, text, bigint, smallint, text, text, smallint, bigint, bigint, smallint, text)
  to authenticated;

revoke all on function public.save_profit_sharing_settings(boolean, text, text, text)
  from public, anon, authenticated;
grant execute on function public.save_profit_sharing_settings(boolean, text, text, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Availability — saving it, and the one case that needs confirming
--
-- Turning an activity **on** is harmless: the policy gate still decides
-- whether it opens. Turning one **off** while members are using it is the
-- one settings change in this phase with a material effect on existing
-- members — a Secretary's till closes, and a member who came to deposit is
-- turned away. §8 of the brief asks for a clear explanation and explicit
-- authorized confirmation in exactly that case, so withdrawing an activity
-- that is in use requires `p_confirm_affects_existing_members`.
--
-- It is not a capability and it bypasses nothing: the capability check above
-- and every database rule still run. It is a refusal to act on an unconfirmed
-- intention.
-- ---------------------------------------------------------------------------

create or replace function public.save_membership_availability(
  p_enrolment_offered boolean default null,
  p_savings_offered boolean default null,
  p_member_lending_offered boolean default null,
  p_benefits_offered boolean default null,
  p_profit_sharing_offered boolean default null,
  p_enrolment_withheld_reason text default null,
  p_savings_withheld_reason text default null,
  p_member_lending_withheld_reason text default null,
  p_benefits_withheld_reason text default null,
  p_profit_sharing_withheld_reason text default null,
  p_confirm_affects_existing_members boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.membership_settings;
  v_members bigint;
  v_savers  bigint;
  v_loans   bigint;
begin
  if auth.uid() is not null
     and not public.user_has_permission('membership_policy:manage') then
    raise exception
      'Changing membership settings requires the membership_policy:manage capability.'
      using errcode = '42501';
  end if;

  select * into v_old from public.membership_settings where id = 1 for update;

  if not found then
    raise exception 'The membership settings record is missing from this installation.'
      using errcode = 'P0001';
  end if;

  -- --- Withdrawing something that is in use -------------------------------
  if coalesce(p_savings_offered, v_old.savings_offered) = false
     and v_old.savings_offered then
    select pg_catalog.count(*) into v_savers
    from public.savings_accounts where status in ('active', 'dormant');

    if v_savers > 0 and not p_confirm_affects_existing_members then
      raise exception
        -- Says what it actually does, which is narrower than it sounds and
        -- had to be corrected: closing savings stops money coming IN. A
        -- member can still ask for the balance the business holds, because
        -- that is a debt the business owes and not an opening hour. An
        -- explanation that overstated the effect would have an Owner refuse a
        -- change they were entitled to make, which §8's "clear explanation"
        -- rules out as much as understating it would.
        '% member savings % open. Closing savings stops further deposits; the balances stay owed to the members and a member can still ask for theirs. Confirm that you intend this.',
        v_savers,
        case when v_savers = 1 then 'account is' else 'accounts are' end
        using errcode = 'P0001', detail = 'savingsOffered';
    end if;
  end if;

  if coalesce(p_member_lending_offered, v_old.member_lending_offered) = false
     and v_old.member_lending_offered then
    select pg_catalog.count(*) into v_loans
    from public.loans l
    where l.membership_id is not null
      and l.status in ('approved', 'active');

    if v_loans > 0 and not p_confirm_affects_existing_members then
      raise exception
        '% member % outstanding. Closing member lending stops new member loans being approved; the outstanding ones keep their agreed terms, their schedules and their repayments. Confirm that you intend this.',
        v_loans,
        case when v_loans = 1 then 'loan is' else 'loans are' end
        using errcode = 'P0001', detail = 'memberLendingOffered';
    end if;
  end if;

  if coalesce(p_enrolment_offered, v_old.enrolment_offered) = false
     and v_old.enrolment_offered then
    select pg_catalog.count(*) into v_members
    from public.memberships where status = 'pending';

    if v_members > 0 and not p_confirm_affects_existing_members then
      raise exception
        -- Corrected for the same reason the savings sentence above was: the
        -- guard is on INSERT into `memberships`, so it stops an application
        -- being *taken*. One already waiting is a person who has applied and
        -- may have paid, and `record_membership_fee` asks the terms gate
        -- rather than this switch — so they can still be completed, and §8
        -- would not have it otherwise. An explanation that said their
        -- application was stuck would be describing a system this is not.
        '% membership % waiting. Closing enrolment stops a new application being taken; the ones already waiting can still be completed, and nobody already enrolled is affected. Confirm that you intend this.',
        v_members,
        case when v_members = 1 then 'application is' else 'applications are' end
        using errcode = 'P0001', detail = 'enrolmentOffered';
    end if;
  end if;

  update public.membership_settings set
    enrolment_offered      = coalesce(p_enrolment_offered, v_old.enrolment_offered),
    savings_offered        = coalesce(p_savings_offered, v_old.savings_offered),
    member_lending_offered =
      coalesce(p_member_lending_offered, v_old.member_lending_offered),
    benefits_offered       = coalesce(p_benefits_offered, v_old.benefits_offered),
    profit_sharing_offered =
      coalesce(p_profit_sharing_offered, v_old.profit_sharing_offered),

    -- A reason is kept only while the activity it explains is withheld, which
    -- is what the table's paired constraints require.
    enrolment_withheld_reason = case
      when coalesce(p_enrolment_offered, v_old.enrolment_offered) then null
      else coalesce(
        nullif(pg_catalog.btrim(p_enrolment_withheld_reason), ''),
        v_old.enrolment_withheld_reason,
        'Membership enrolment is not being offered at the moment.')
    end,
    savings_withheld_reason = case
      when coalesce(p_savings_offered, v_old.savings_offered) then null
      else coalesce(
        nullif(pg_catalog.btrim(p_savings_withheld_reason), ''),
        v_old.savings_withheld_reason,
        'Member savings are not being taken at the moment.')
    end,
    member_lending_withheld_reason = case
      when coalesce(p_member_lending_offered, v_old.member_lending_offered) then null
      else coalesce(
        nullif(pg_catalog.btrim(p_member_lending_withheld_reason), ''),
        v_old.member_lending_withheld_reason,
        'Member loans are not being offered at the moment.')
    end,
    benefits_withheld_reason = case
      when coalesce(p_benefits_offered, v_old.benefits_offered) then null
      else coalesce(
        nullif(pg_catalog.btrim(p_benefits_withheld_reason), ''),
        v_old.benefits_withheld_reason,
        'Membership benefits are not being offered at the moment.')
    end,
    profit_sharing_withheld_reason = case
      when coalesce(p_profit_sharing_offered, v_old.profit_sharing_offered) then null
      else coalesce(
        nullif(pg_catalog.btrim(p_profit_sharing_withheld_reason), ''),
        v_old.profit_sharing_withheld_reason,
        'The business is not currently sharing profit with members.')
    end,
    updated_by = public.current_profile_id()
  where id = 1;
end;
$$;

comment on function public.save_membership_availability(boolean, boolean, boolean, boolean, boolean, text, text, text, text, text, boolean) is
  'Polytos Phase 8. Records which membership activities the business is currently offering, and why not where one is withheld. A NULL parameter leaves that activity as it is. Withdrawing an activity that members are already using requires explicit confirmation, because that is the one settings change in this phase that affects existing members directly.';

revoke all on function public.save_membership_availability(
  boolean, boolean, boolean, boolean, boolean, text, text, text, text, text, boolean
) from public, anon, authenticated;

grant execute on function public.save_membership_availability(
  boolean, boolean, boolean, boolean, boolean, text, text, text, text, text, boolean
) to authenticated;

-- ---------------------------------------------------------------------------
-- 10. The monthly repayment convention
--
-- `repayment_frequencies.month_anchor` is the question Phase 4 left open and
-- §6 of this brief asks to close: when a loan collects on the 31st, what
-- happens in a month that has no 31st? Both answers are already implemented
-- in `monthly_collection_date()`; neither is a default; and the database
-- refuses to schedule a monthly loan until one is chosen, which is why the
-- member-loan screen says so today instead of guessing a due date.
--
--   `clamp_to_month_end`         the collection moves to the last day of that
--                                month. 31 January + 1 month = 28 February
--                                (29 February in a leap year), and because
--                                every step is measured from the original
--                                day rather than from the previous
--                                collection, + 2 months is 31 March again.
--
--   `roll_forward_to_next_month` the collection moves to the first day of the
--                                following month. 31 January + 1 month =
--                                1 March, + 2 months = 31 March,
--                                + 3 months = 1 May.
--
-- The consequence in one sentence, which the settings screen states: clamping
-- never moves a collection into a later month, and rolling forward never
-- collects earlier than the agreed day of the month.
--
-- ## Write-once, and why this function exists rather than an UPDATE
--
-- `repayment_frequencies_guard_identity` makes the anchor write-once: loans
-- are scheduled against it, so changing it would move collection dates on
-- agreements already struck. Answering the question is therefore two
-- statements — set the anchor, then activate the cadence — and getting them
-- in the wrong order leaves a cadence a borrower can choose and approval will
-- refuse. This function does both, in one transaction, in the right order,
-- and says plainly what is already decided if it has been.
-- ---------------------------------------------------------------------------

create or replace function public.set_monthly_repayment_convention(
  p_month_anchor text,
  p_frequency_key text default 'monthly'
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_frequency public.repayment_frequencies;
begin
  if auth.uid() is not null
     and not public.user_has_permission('membership_policy:manage') then
    raise exception
      'Choosing the monthly repayment convention requires the membership_policy:manage capability.'
      using errcode = '42501';
  end if;

  if p_month_anchor is null
     or p_month_anchor not in ('clamp_to_month_end', 'roll_forward_to_next_month') then
    raise exception
      'Choose what a monthly collection does in a month that has no such day: move it to the last day of that month, or to the first day of the next.'
      using errcode = 'P0001', detail = 'monthAnchor';
  end if;

  select * into v_frequency
  from public.repayment_frequencies
  where key = p_frequency_key
  for update;

  if not found then
    raise exception 'There is no repayment cadence called "%".', p_frequency_key
      using errcode = 'P0001', detail = 'monthAnchor';
  end if;

  if v_frequency.cadence_kind <> 'calendar_month' then
    raise exception
      'The cadence "%" does not collect by calendar month, so it has no monthly convention.',
      p_frequency_key using errcode = 'P0001', detail = 'monthAnchor';
  end if;

  -- Already answered. Said plainly rather than refused as a guard violation:
  -- an Owner re-saving the same answer has done nothing wrong, and an Owner
  -- trying to change it is owed the reason.
  if v_frequency.month_anchor is not null then
    if v_frequency.month_anchor = p_month_anchor then
      if not v_frequency.is_active then
        update public.repayment_frequencies set is_active = true
        where key = p_frequency_key;
      end if;
      return;
    end if;

    raise exception
      'The monthly repayment convention is already set, and loans have been scheduled against it. Changing it would move collection dates on agreements already made.'
      using errcode = 'P0001', detail = 'monthAnchor';
  end if;

  update public.repayment_frequencies
     set month_anchor = p_month_anchor,
         is_active = true
   where key = p_frequency_key;

  insert into public.audit_log (
    actor_profile_id, actor_auth_user_id, actor_label,
    action, entity_type, entity_id, old_values, new_values, metadata
  ) values (
    public.current_profile_id(), auth.uid(), public.audit_actor_label(),
    'membership_settings.monthly_convention_set', 'repayment_frequency',
    p_frequency_key,
    pg_catalog.jsonb_build_object('month_anchor', null, 'is_active', v_frequency.is_active),
    pg_catalog.jsonb_build_object('month_anchor', p_month_anchor, 'is_active', true),
    pg_catalog.jsonb_build_object(
      'write_once', true,
      'effect', 'applies to monthly schedules generated from now on; existing schedules are unchanged'
    )
  );
end;
$$;

comment on function public.set_monthly_repayment_convention(text, text) is
  'Polytos Phase 8. Records what a monthly collection does in a month that has no such day, and activates the monthly cadence, in one transaction and in the order that leaves no cadence a borrower can choose and approval would refuse. Write-once, because loans are scheduled against it; re-saving the same answer succeeds, changing it is refused with the reason.';

revoke all on function public.set_monthly_repayment_convention(text, text)
  from public, anon, authenticated;
grant execute on function public.set_monthly_repayment_convention(text, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 11. The snapshot the settings screen reads
--
-- One call rather than six, so a screen cannot show five activities and
-- quietly omit the one it forgot to ask about — the same reasoning
-- `membershipActivityReadiness()` is written with in TypeScript.
--
-- `open` here is the **intake** question — may the business take on a new
-- member, account, deposit, loan or claim — which is the same question
-- `membership_intake_open()` answers and the five guards in section 3
-- enforce. It is not a statement that nothing can happen on what already
-- exists: withdrawals, repayments and the payment of a decided claim run
-- whatever this column says.
--
-- `missing_setting` is the point of it. §5 of the brief asks that where a
-- required decision has not been configured, the system says **exactly which
-- setting is missing** — and §5 also forbids showing a raw database field
-- name to an ordinary user. So this returns a stable key per decision and the
-- interface holds the sentence; the keys are the settings-screen field names,
-- not the column names, and `lib/domain/membership-settings.ts` maps each one
-- to the words on the form. A test holds the two lists to the same set.
-- ---------------------------------------------------------------------------

create or replace function public.membership_activity_readiness()
returns table (
  activity        text,
  offered         boolean,
  withheld_reason text,
  terms_ready     boolean,
  started         boolean,
  open            boolean,
  missing_settings text[],
  limited_by_settings text[]
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v   public.membership_policy_versions;
  s   public.membership_settings;
  v_started boolean;
begin
  if auth.uid() is not null
     and not public.user_has_permission('membership:view') then
    raise exception 'Reading the membership programme requires membership:view.'
      using errcode = '42501';
  end if;

  v := public.membership_terms_in_force();
  select * into s from public.membership_settings where id = 1;

  v_started := v.id is not null
    and v.effective_from is not null
    and v.effective_from <= public.business_date();

  return query
  select
    a.activity,
    a.offered,
    a.withheld_reason,
    a.terms_ready,
    v_started,
    coalesce(a.offered and a.terms_ready and v_started, false),
    a.missing,
    a.limited
  from (
    values
      ('enrolment',
       coalesce(s.enrolment_offered, false),
       s.enrolment_withheld_reason,
       coalesce(v.is_enrolment_enabled, false),
       -- Enrolment waits on no undecided rule. It waits on there being terms
       -- in force at all, which `started` carries.
       array[]::text[],
       array[]::text[]),

      ('savings',
       coalesce(s.savings_offered, false),
       s.savings_withheld_reason,
       coalesce(v.is_savings_enabled, false),
       array_remove(array[
         case when v.qualifying_months_consecutive is null
              then 'qualifyingMonthsConsecutive' end,
         case when v.savings_withdrawal_with_active_loan is null
              then 'savingsWithdrawalWithActiveLoan' end
       ], null),
       array[]::text[]),

      ('lending',
       coalesce(s.member_lending_offered, false),
       s.member_lending_withheld_reason,
       coalesce(v.is_member_lending_enabled, false),
       array_remove(array[
         case when v.qualifying_months_consecutive is null
              then 'qualifyingMonthsConsecutive' end,
         case when v.savings_withdrawal_with_active_loan is null
              then 'savingsWithdrawalWithActiveLoan' end,
         case when v.interest_basis is null then 'interestBasis' end,
         case when v.interest_method is null then 'interestMethod' end,
         case when v.savings_to_loan_multiplier_bps is null
              then 'savingsToLoanMultiplier' end
       ], null),
       -- Not blocking, and not nothing. Member lending is open on the weekly
       -- cadence the moment its five decisions are made — Phase 4 proved that
       -- end to end. What an undecided monthly convention closes is monthly
       -- member loans alone, and the database refuses one rather than guessing
       -- a due date. Reported separately so a screen can say "open, and
       -- monthly collection is not available yet" instead of choosing between
       -- two sentences that are each half true.
       array_remove(array[
         case when exists (
                select 1 from public.repayment_frequencies rf
                where rf.cadence_kind = 'calendar_month'
                  and rf.month_anchor is null
              ) then 'monthAnchor' end
       ], null)),

      ('benefits',
       coalesce(s.benefits_offered, false),
       s.benefits_withheld_reason,
       coalesce(v.is_benefits_enabled, false),
       array_remove(array[
         case when v.medical_benefit_cap_mode is null
              then 'medicalBenefitCapMode' end,
         case when v.medical_benefit_claims_per_year is null
              then 'medicalBenefitClaimsPerYear' end,
         case when v.medical_benefit_year_basis is null
              then 'medicalBenefitYearBasis' end,
         case when v.benefit_qualification_basis is null
              then 'benefitQualificationBasis' end,
         case when v.death_confirmations_required is null
              then 'deathConfirmationsRequired' end
       ], null),
       array[]::text[]),

      ('profit_sharing',
       coalesce(s.profit_sharing_offered, false),
       s.profit_sharing_withheld_reason,
       coalesce(v.is_profit_sharing_enabled, false),
       array_remove(array[
         case when v.profit_distribution_basis is null
              then 'profitDistributionBasis' end
       ], null),
       array[]::text[])
  ) as a(activity, offered, withheld_reason, terms_ready, missing, limited);
end;
$$;

comment on function public.membership_activity_readiness() is
  'Polytos Phase 8. Every membership activity with whether the business is offering it, whether the terms it needs have been decided, whether the version in force has started, whether it is therefore open, the settings-screen field names of whatever is missing, and the field names of settings that limit the activity without closing it. One call, so a screen cannot omit an activity it forgot to ask about.';

revoke all on function public.membership_activity_readiness() from public, anon;
grant execute on function public.membership_activity_readiness() to authenticated;

-- ---------------------------------------------------------------------------
-- 12. What is still waiting, and what a save would mean
--
-- `membership_settings_effects()` answers the "Review effects" step of the
-- ordinary workflow the brief describes. It is read-only, and it answers two
-- questions the Owner should not have to guess at:
--
--   * how many members, savings accounts and approved loans exist today, so
--     that the sentence "this does not change any of them" is a statement
--     about a number rather than a reassurance; and
--   * which activities a save would open, because "relevant functionality
--     becomes available" is the thing the Owner is actually trying to achieve.
-- ---------------------------------------------------------------------------

create or replace function public.membership_settings_effects()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if auth.uid() is not null
     and not public.user_has_permission('membership:view') then
    raise exception 'Reading the membership programme requires membership:view.'
      using errcode = '42501';
  end if;

  select pg_catalog.jsonb_build_object(
    'version_in_force', (select version from public.membership_terms_in_force()),
    'members_enrolled', (
      select pg_catalog.count(*) from public.memberships
      where status in ('pending', 'active', 'suspended')
    ),
    -- Counted separately from the enrolled total, because it is the number
    -- that changes what closing enrolment does: a waiting application cannot
    -- be completed while enrolment is withheld, and an active membership is
    -- unaffected.
    'membership_applications_pending', (
      select pg_catalog.count(*) from public.memberships where status = 'pending'
    ),
    'savings_accounts_open', (
      select pg_catalog.count(*) from public.savings_accounts
      where status in ('active', 'dormant')
    ),
    'member_loans_outstanding', (
      select pg_catalog.count(*) from public.loans
      where membership_id is not null and status in ('approved', 'active')
    ),
    'member_loans_closed', (
      select pg_catalog.count(*) from public.loans
      where membership_id is not null and status = 'cleared'
    ),
    'benefit_claims_decided', (
      select pg_catalog.count(*) from public.benefit_claims
      where status <> 'draft'
    ),
    -- The guarantee, as a fact rather than a promise: these are the rows a
    -- settings save does not touch, and a database test asserts it by
    -- comparing them before and after.
    'preserved_by_a_settings_save', pg_catalog.jsonb_build_array(
      'the agreed terms of every approved member loan',
      'every repayment schedule already generated',
      'every savings transaction already recorded',
      'every qualifying month already accrued',
      'every benefit decision already taken',
      'the terms every existing member accepted'
    )
  ) into v_result;

  return v_result;
end;
$$;

comment on function public.membership_settings_effects() is
  'Polytos Phase 8. Read-only. What exists today that a membership settings save does not change — members, savings accounts, outstanding and closed member loans, decided benefit claims — so the Review-effects step states numbers rather than reassurances.';

revoke all on function public.membership_settings_effects() from public, anon;
grant execute on function public.membership_settings_effects() to authenticated;

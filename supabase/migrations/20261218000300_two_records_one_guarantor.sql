-- ===========================================================================
-- 20261218000300 — two records, one guarantor
--
-- ## Why this exists
--
-- `guarantor_duplicate_candidates()` (20261218000100) names the pairs the
-- register holds twice, and its own header says the pair already in the
-- register "stays exactly as it is … so somebody with the authority to decide
-- can decide". There was nothing for them to decide *with*. The register could
-- report a duplicate and offer no way to put one back together, which is the
-- state `clients` was in before 20261213000600 and for the same reason.
--
-- Production holds one such pair now, and it is load-bearing. "Mugabi Topher"
-- is in the register twice:
--
--   * the first record carries LN260050 and the undertaking signed for it, and
--     has no National Identification Number — which is what
--     `validate_loan_for_approval` has been refusing the loan for since 18
--     December, as `guarantor_incomplete`;
--   * the second carries the number, the photograph and the borrower's own
--     active association, and is on no loan at all.
--
-- A Manager read the two, concluded they were one person and detached the
-- first from the borrower with the reason "Repeated" — the only act the system
-- offered them. The loan still names the record with no number, so the
-- application is still refused, and no screen in the system could have fixed
-- it. (Why the number was missing in the first place is 20261218000200.)
--
-- ## What a guarantor merge moves, and what it must not
--
-- A guarantor is a person who vouches. Merging two records of one person does
-- not change who vouched for what — so:
--
--   * `loan_guarantors` moves. The row records that *this person* stands
--     behind that loan, in a stated relationship, under a signed undertaking;
--     all three remain true of the person after the merge, including on a loan
--     already approved or disbursed. What the business relied on at approval is
--     in the `snapshot_*` columns of the same row and in
--     `loan_guarantor_snapshots`, and neither is touched here.
--   * `client_guarantors` moves, where it would not collide with an
--     association the survivor already holds.
--   * `guarantor_identities` moves, but only onto a survivor holding none, and
--     never where the two records carry *different* numbers — two numbers are
--     two people, or one transcription error to be corrected on its own record
--     first, by somebody who has looked at the card. The same refusal
--     `merge_client_records` makes.
--   * the photograph moves onto a survivor having none, because it is evidence
--     of a registration that happened.
--   * `loan_guarantor_snapshots` does **not** move. It is the frozen record of
--     what the business saw at an approval, it names the record it was frozen
--     against, and it is read through the pointer this migration adds.
--
-- Nothing financial moves, because nothing financial names a guarantor. No
-- payment, journal entry, schedule or balance references `guarantors` — the
-- four foreign keys into it are the four tables named above. A guarantor merge
-- therefore cannot change a single figure in the books, which is why it is not
-- the Owner's alone the way a client merge is.
--
-- ## The capability
--
-- `guarantors:merge`, granted to the Owner/Administrator and the Manager. A
-- client merge moves live loans between borrowers and changes who the
-- one-active-loan ceiling is counted against, so it stayed with the Owner.
-- This moves neither money nor exposure: the exposure was always one person's,
-- and the merge is the register agreeing with that. The Manager is the officer
-- who reads two files against each other and who, in December, did so and had
-- no control to act on it. The counter — which is where duplicates are made —
-- does not hold it.
--
-- Refused, as a client merge is, to the officer who registered the duplicate,
-- while anybody else holds the capability. The clerk who made the second
-- record does not also get to decide it was a duplicate.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. The pointer
--
-- The surviving record, on the one merged away. Everything append-only that
-- still names the merged record — the approval snapshots — is read through
-- this, because none of it can be moved.
-- ---------------------------------------------------------------------------

alter table public.guarantors
  add column if not exists merged_into_guarantor_id uuid
    references public.guarantors (id) on delete restrict,
  add column if not exists merged_at timestamptz,
  add column if not exists merged_by uuid
    references public.profiles (id) on delete set null,
  add column if not exists merge_reason text;

comment on column public.guarantors.merged_into_guarantor_id is
  'The surviving record this one was found to duplicate. Set only by merge_guarantor_records. The approval snapshots that still name this record are read through this pointer, because frozen evidence cannot be moved.';

alter table public.guarantors
  drop constraint if exists guarantors_merge_is_complete;

alter table public.guarantors
  add constraint guarantors_merge_is_complete
    check (
      (merged_into_guarantor_id is null
       and merged_at is null and merged_by is null and merge_reason is null)
      or
      (merged_into_guarantor_id is not null
       and merged_at is not null and merge_reason is not null
       and archived_at is not null
       and merged_into_guarantor_id <> id)
    );

comment on constraint guarantors_merge_is_complete on public.guarantors is
  'A merge is all of its parts or none of them, and a merged record is always archived: a pointer with no reason, or a record pointing elsewhere while still offered in the pickers, is worse than no pointer at all.';

create index if not exists guarantors_merged_into_idx
  on public.guarantors (merged_into_guarantor_id)
  where merged_into_guarantor_id is not null;

-- ---------------------------------------------------------------------------
-- 2. The register
-- ---------------------------------------------------------------------------

create table if not exists public.guarantor_merges (
  id uuid primary key default gen_random_uuid(),
  kept_guarantor_id   uuid not null
    references public.guarantors (id) on delete restrict,
  kept_full_name      text not null,
  merged_guarantor_id uuid not null
    references public.guarantors (id) on delete restrict,
  merged_full_name    text not null,
  reason              text not null,
  kept_loans_before     integer not null,
  merged_loans_before   integer not null,
  kept_loans_after      integer not null,
  loan_links_moved      integer not null,
  client_links_moved    integer not null,
  identity_moved        boolean not null,
  photograph_moved      boolean not null,
  merged_at   timestamptz not null default now(),
  merged_by   uuid references public.profiles (id) on delete set null,
  merged_by_label text not null,
  constraint guarantor_merges_reason_present check (btrim(reason) <> ''),
  constraint guarantor_merges_two_records check (kept_guarantor_id <> merged_guarantor_id),
  constraint guarantor_merges_counts_sane
    check (
      kept_loans_before >= 0 and merged_loans_before >= 0
      and kept_loans_after >= 0
      and loan_links_moved >= 0 and client_links_moved >= 0
    ),
  -- The reconciliation, restated as a constraint so a row that disagrees with
  -- itself cannot be written even by a later path that skips the function.
  constraint guarantor_merges_loans_reconcile
    check (kept_loans_after = kept_loans_before + loan_links_moved)
);

comment on table public.guarantor_merges is
  'One row per guarantor merge: the two records, how many loans each stood behind before, what the survivor stands behind after, and exactly what moved. Append-only.';

create index if not exists guarantor_merges_kept_idx
  on public.guarantor_merges (kept_guarantor_id, merged_at desc);

create unique index if not exists guarantor_merges_merged_once
  on public.guarantor_merges (merged_guarantor_id);

comment on index public.guarantor_merges_merged_once is
  'A record is merged away once. The second attempt is answered by the first row, not by a second one.';

alter table public.guarantor_merges enable row level security;

revoke all on table public.guarantor_merges from anon, authenticated;
grant select on table public.guarantor_merges to authenticated;

drop policy if exists guarantor_merges_select_with_permission on public.guarantor_merges;

create policy guarantor_merges_select_with_permission
  on public.guarantor_merges for select
  to authenticated
  using ((select public.user_has_permission('guarantors:view')));

drop trigger if exists guarantor_merges_no_update on public.guarantor_merges;
drop trigger if exists guarantor_merges_no_delete on public.guarantor_merges;

create trigger guarantor_merges_no_update
  before update on public.guarantor_merges
  for each row execute function public.reject_mutation();

create trigger guarantor_merges_no_delete
  before delete on public.guarantor_merges
  for each row execute function public.reject_mutation();

-- ---------------------------------------------------------------------------
-- 3. The capability
-- ---------------------------------------------------------------------------

insert into public.permissions (key, description)
values
  ('guarantors:merge',
   'Declare two guarantor records to be the same person, with a recorded reason: moves the loans the duplicate stands behind, the borrower associations it holds, its identification and its photograph onto the survivor, and retains the duplicate archived and pointing at it. Confers no power over any figure in the books -- nothing financial names a guarantor -- and does not touch the guarantor details frozen at an approval.')
on conflict (key) do update set description = excluded.description;

insert into public.role_permissions (role_key, permission_key)
values ('owner_admin', 'guarantors:merge'), ('manager', 'guarantors:merge')
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 4. The guards that have to admit the marker
--
-- Restated in full, because PostgreSQL replaces a function body wholesale and
-- a partial restatement is a deletion of everything not restated. Each body
-- below is the live one with the merge marker spliced in, and nothing else
-- changed.
--
-- A marker rather than a capability check inside the guard, for the reason F6
-- gave: a guard cannot tell a merge from a hand-written UPDATE by looking at
-- the row, and `merge_guarantor_records` is the only thing that sets it — for
-- the statement, so it cannot leak past the transaction.
-- ---------------------------------------------------------------------------

create or replace function public.client_guarantors_guard_detach()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- F6. Set for the statement by `merge_client_records`. A guarantor
  -- association is about the person, so it follows the person onto the
  -- surviving file.
  v_client_merge boolean := coalesce(
    pg_catalog.current_setting('app.client_merge', true), ''
  ) = 'on';
  -- And the same from the other side: set by `merge_guarantor_records` when
  -- two records of one guarantor are joined. The borrower is unchanged; which
  -- record of the person vouches for them is what moves.
  v_guarantor_merge boolean := coalesce(
    pg_catalog.current_setting('app.guarantor_merge', true), ''
  ) = 'on';
begin
  -- Binding on every caller.
  if (new.client_id is distinct from old.client_id and not v_client_merge)
     or (new.guarantor_id is distinct from old.guarantor_id
         and not v_guarantor_merge) then
    raise exception
      'An association cannot be repointed at a different client or guarantor. Detach it and make a new one.'
      using errcode = 'P0001';
  end if;

  if old.active and not new.active then
    new.detached_at := pg_catalog.now();
    new.detached_by := public.current_profile_id();
  elsif not old.active and new.active then
    raise exception
      'A detached association is history. Create a new association instead of reviving it.'
      using errcode = 'P0001';
  elsif new.detached_at is distinct from old.detached_at
     or new.detached_by is distinct from old.detached_by then
    raise exception
      'Detachment attribution is maintained by the database, not by the caller.'
      using errcode = 'P0001';
  end if;

  if auth.uid() is null then
    return new;
  end if;

  if not public.user_has_permission('guarantors:link') then
    raise exception
      'Changing a guarantor association requires the guarantors:link capability.'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

create or replace function public.loan_guarantors_check_eligibility()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_loan      public.loans;
  v_settings  public.business_settings;
  v_dob       date;
  v_name      text;
  v_backing   integer;
  -- Set for the statement by `merge_guarantor_records`, the only route by
  -- which an existing guarantee changes which record it names. The person
  -- behind it does not change, which is the whole claim a merge makes; so the
  -- draft rule below, which exists to stop the *people* on an application
  -- being changed after it is submitted, does not apply to it. Every other
  -- rule in this function still does, and is evaluated on the surviving
  -- record below.
  v_guarantor_merge boolean := coalesce(
    pg_catalog.current_setting('app.guarantor_merge', true), ''
  ) = 'on';
begin
  select * into v_loan from public.loans where id = new.loan_id;

  if v_loan.id is null then
    raise exception 'No such loan.' using errcode = 'P0001';
  end if;

  -- Guarantors are part of the application, so they are added to one.
  if v_loan.status <> 'draft' and not v_guarantor_merge then
    raise exception
      'Guarantors cannot be changed on a % loan. They are part of the application.',
      v_loan.status using errcode = 'P0001';
  end if;

  select * into v_settings from public.business_settings where id = 1;

  -- --- Option A: an existing client -------------------------------------
  if new.guarantor_client_id is not null then
    if not v_settings.allow_client_as_guarantor then
      raise exception
        'The business does not permit a borrower to guarantee another borrower''s loan.'
        using errcode = 'P0001';
    end if;

    if new.guarantor_client_id = v_loan.client_id then
      raise exception 'A borrower cannot guarantee their own loan.'
        using errcode = 'P0001';
    end if;

    select c.date_of_birth, c.full_name into v_dob, v_name
    from public.clients c where c.id = new.guarantor_client_id;

    if v_name is null then
      raise exception 'No such client.' using errcode = 'P0001';
    end if;

    -- The guarantor's own standing matters: somebody the business has
    -- blacklisted is not somebody it will rely on.
    if not exists (
      select 1 from public.clients c
      where c.id = new.guarantor_client_id and c.status = 'active'
    ) then
      raise exception '% is not an active client and cannot guarantee a loan.', v_name
        using errcode = 'P0001';
    end if;
  else
    select g.date_of_birth, g.full_name into v_dob, v_name
    from public.guarantors g where g.id = new.guarantor_id;

    if v_name is null then
      raise exception 'No such guarantor.' using errcode = 'P0001';
    end if;

    -- A merge is the one case where the archived record is the one being
    -- moved *away* from, so the survivor is what is checked — which is what
    -- `new.guarantor_id` already names.
    if exists (
      select 1 from public.guarantors g
      where g.id = new.guarantor_id and g.archived_at is not null
    ) then
      raise exception '% has been archived and cannot guarantee a loan.', v_name
        using errcode = 'P0001';
    end if;
  end if;

  -- --- Age ---------------------------------------------------------------
  if v_dob is not null
     and v_dob > (public.business_date()
                 - (v_settings.guarantor_min_age_years || ' years')::interval)
  then
    raise exception
      '% is under %, the age the business requires of a guarantor.',
      v_name, v_settings.guarantor_min_age_years using errcode = 'P0001';
  end if;

  -- --- Concentration -----------------------------------------------------
  -- How many *active* loans this person already stands behind. Applications
  -- and cleared loans do not count: the first is not yet an exposure and the
  -- second no longer is.
  --
  -- Not counted on a merge. The two records are one person, so every loan the
  -- survivor is about to be given was already this person's exposure; running
  -- the ceiling over the sum would refuse the register's agreeing with a fact
  -- that has been true all along, and would leave the duplicate in place as
  -- the only way to stay under it.
  if not v_guarantor_merge then
    select pg_catalog.count(*) into v_backing
    from public.loan_guarantors lg
    join public.loans l on l.id = lg.loan_id
    where l.status = 'active'
      and lg.id is distinct from new.id
      and (
        (new.guarantor_id is not null and lg.guarantor_id = new.guarantor_id)
        or (new.guarantor_client_id is not null
            and lg.guarantor_client_id = new.guarantor_client_id)
      );

    if v_backing >= v_settings.guarantor_max_active_loans then
      raise exception
        '% already guarantees % active loans, which is the limit the business permits.',
        v_name, v_backing using errcode = 'P0001';
    end if;
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. The merge
-- ---------------------------------------------------------------------------

create or replace function public.merge_guarantor_records(
  p_keep_guarantor_id  uuid,
  p_merge_guarantor_id uuid,
  p_reason             text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor    uuid;
  v_label    text;
  v_reason   text;
  v_keep     public.guarantors;
  v_merge    public.guarantors;
  v_existing public.guarantor_merges;
  v_keep_nin   text;
  v_merge_nin  text;
  v_keep_loans_before   integer;
  v_merge_loans_before  integer;
  v_keep_loans_after    integer;
  v_loan_links_moved    integer := 0;
  v_client_links_moved  integer := 0;
  v_identity_moved      boolean := false;
  v_photograph_moved    boolean := false;
  v_clash    text;
  v_self     boolean;
  v_id       uuid;
begin
  -- --- Who is asking, before anything is read ------------------------------
  if not public.user_has_permission('guarantors:merge') then
    raise exception
      'Declaring two guarantor records to be the same person requires the guarantors:merge capability, which belongs to the Owner and the Manager.'
      using errcode = '42501';
  end if;

  v_actor := public.current_profile_id();

  if v_actor is null then
    raise exception
      'A merge must be attributable to a named person, and this session resolves to none.'
      using errcode = '42501';
  end if;

  v_label  := public.audit_actor_label();
  v_reason := pg_catalog.btrim(coalesce(p_reason, ''));

  if v_reason = '' then
    raise exception
      'Say why these two records are one person. A guarantor whose file points at another, with nothing said about why, cannot be checked against the paper record later.'
      using errcode = 'P0001';
  end if;

  if p_keep_guarantor_id is null or p_merge_guarantor_id is null then
    raise exception 'A merge names two records.' using errcode = 'P0001';
  end if;

  if p_keep_guarantor_id = p_merge_guarantor_id then
    raise exception 'A record cannot be merged into itself.' using errcode = 'P0001';
  end if;

  -- --- Both records, locked ------------------------------------------------
  -- Locked in id order, so two merges naming the same pair in opposite
  -- directions cannot deadlock.
  perform 1 from public.guarantors g
   where g.id in (p_keep_guarantor_id, p_merge_guarantor_id)
   order by g.id
     for update;

  select g.* into v_keep  from public.guarantors g where g.id = p_keep_guarantor_id;
  select g.* into v_merge from public.guarantors g where g.id = p_merge_guarantor_id;

  if v_keep.id is null or v_merge.id is null then
    raise exception 'No such guarantor.' using errcode = 'P0001';
  end if;

  -- --- Idempotency ---------------------------------------------------------
  -- A second call with the same intent returns the first merge rather than
  -- refusing or repeating it, so a retried request after a dropped connection
  -- cannot be reported as a failure of work that in fact completed.
  if v_merge.merged_into_guarantor_id is not null then
    select * into v_existing
    from public.guarantor_merges m
    where m.merged_guarantor_id = p_merge_guarantor_id;

    if v_merge.merged_into_guarantor_id = p_keep_guarantor_id then
      return v_existing.id;
    end if;

    raise exception
      'Guarantor % was already merged into another record. A record is merged away once; merge the survivor instead.',
      v_merge.full_name
      using errcode = 'P0001';
  end if;

  if v_keep.merged_into_guarantor_id is not null then
    raise exception
      'Guarantor % has itself been merged away. Merge into the surviving record.',
      v_keep.full_name
      using errcode = 'P0001';
  end if;

  if v_keep.archived_at is not null then
    raise exception
      'Guarantor % is archived, so it is not the record to keep. Name the live record as the survivor.',
      v_keep.full_name
      using errcode = 'P0001';
  end if;

  -- --- Not by the officer who registered the duplicate ---------------------
  --
  -- The separation of duties every other act of correction in this schema
  -- applies. Where the actor is the only active holder, refusing would mean
  -- the register can never be cleaned, so it proceeds and the register says
  -- who took it.
  v_self := v_merge.created_by is not null and v_actor = v_merge.created_by;

  if v_self and not public.sole_authorized_officer(v_actor, 'guarantors:merge') then
    raise exception
      'You registered %, so you cannot be the one to declare it a duplicate. A different Manager or Owner must check the two files against the paper record first.',
      v_merge.full_name
      using errcode = 'SD001';
  end if;

  -- --- Two different numbers are two people --------------------------------
  select i.nin into v_keep_nin
  from public.guarantor_identities i where i.guarantor_id = p_keep_guarantor_id;
  select i.nin into v_merge_nin
  from public.guarantor_identities i where i.guarantor_id = p_merge_guarantor_id;

  if v_keep_nin is not null and v_merge_nin is not null
     and v_keep_nin <> v_merge_nin then
    raise exception
      'These two records carry different National Identification Numbers, so they are not one person -- or one of the two numbers is wrong. Correct the number on its own record before merging.'
      using errcode = 'P0001';
  end if;

  -- --- Both on one application ---------------------------------------------
  --
  -- Refused rather than resolved. `loan_guarantors_unique_external` would be
  -- violated by the move, and the two rows are not interchangeable: each
  -- carries its own relationship and its own undertaking. Which of them the
  -- loan should keep is a decision about that application, taken on that
  -- application, where removing one is what the screen already offers.
  select pg_catalog.string_agg(l.loan_number, ', ' order by l.loan_number)
    into v_clash
  from public.loan_guarantors a
  join public.loan_guarantors b on b.loan_id = a.loan_id
  join public.loans l on l.id = a.loan_id
  where a.guarantor_id = p_merge_guarantor_id
    and b.guarantor_id = p_keep_guarantor_id;

  if v_clash is not null then
    raise exception
      'Both records stand behind % already, so merging them would put the same person on it twice. Remove one of the two from that application first, then merge.',
      v_clash
      using errcode = 'P0001';
  end if;

  -- --- What each stood behind, before anything moves -----------------------
  select pg_catalog.count(*)::integer into v_keep_loans_before
  from public.loan_guarantors lg where lg.guarantor_id = p_keep_guarantor_id;

  select pg_catalog.count(*)::integer into v_merge_loans_before
  from public.loan_guarantors lg where lg.guarantor_id = p_merge_guarantor_id;

  -- --- What moves ----------------------------------------------------------
  perform pg_catalog.set_config('app.guarantor_merge', 'on', true);

  update public.loan_guarantors lg
     set guarantor_id = p_keep_guarantor_id
   where lg.guarantor_id = p_merge_guarantor_id;

  get diagnostics v_loan_links_moved = row_count;

  -- The borrowers this person vouches for, where the survivor does not
  -- already hold the same association active.
  update public.client_guarantors cg
     set guarantor_id = p_keep_guarantor_id
   where cg.guarantor_id = p_merge_guarantor_id
     and not (
       cg.active
       and exists (
         select 1 from public.client_guarantors k
          where k.client_id = cg.client_id
            and k.guarantor_id = p_keep_guarantor_id
            and k.active
       )
     );

  get diagnostics v_client_links_moved = row_count;

  -- The number, where the survivor holds none. Cleared off the duplicate
  -- first: `guarantor_identities_nin_unique` would otherwise see one number on
  -- two rows for the length of a statement.
  if v_merge_nin is not null and v_keep_nin is null then
    delete from public.guarantor_identities i
     where i.guarantor_id = p_merge_guarantor_id;

    insert into public.guarantor_identities (guarantor_id, nin)
    values (p_keep_guarantor_id, v_merge_nin)
    on conflict (guarantor_id) do update set nin = excluded.nin;

    v_identity_moved := true;
  end if;

  -- The photograph, where the survivor has none. Evidence of a registration
  -- that happened; the object itself stays where it is in storage and the path
  -- is what moves.
  if v_merge.photo_path is not null and v_keep.photo_path is null then
    update public.guarantors g
       set photo_path = v_merge.photo_path
     where g.id = p_keep_guarantor_id;

    update public.guarantors g
       set photo_path = null
     where g.id = p_merge_guarantor_id;

    v_photograph_moved := true;
  end if;

  -- --- The duplicate, marked -----------------------------------------------
  update public.guarantors g
     set archived_at = coalesce(g.archived_at, pg_catalog.now()),
         merged_into_guarantor_id = p_keep_guarantor_id,
         merged_at = pg_catalog.now(),
         merged_by = v_actor,
         merge_reason = v_reason
   where g.id = p_merge_guarantor_id;

  perform pg_catalog.set_config('app.guarantor_merge', 'off', true);

  -- --- The reconciliation, inside the transaction that could break it ------
  select pg_catalog.count(*)::integer into v_keep_loans_after
  from public.loan_guarantors lg where lg.guarantor_id = p_keep_guarantor_id;

  if v_keep_loans_after <> v_keep_loans_before + v_loan_links_moved then
    raise exception
      'Merge reconciliation failed: the surviving record stands behind % loans, and % plus % moved is %.',
      v_keep_loans_after, v_keep_loans_before, v_loan_links_moved,
      v_keep_loans_before + v_loan_links_moved
      using errcode = 'P0001';
  end if;

  if exists (select 1 from public.loan_guarantors lg
              where lg.guarantor_id = p_merge_guarantor_id) then
    raise exception
      'Merge reconciliation failed: loans still name the record being merged away.'
      using errcode = 'P0001';
  end if;

  -- --- The register ---------------------------------------------------------
  insert into public.guarantor_merges (
    kept_guarantor_id, kept_full_name,
    merged_guarantor_id, merged_full_name,
    reason,
    kept_loans_before, merged_loans_before, kept_loans_after,
    loan_links_moved, client_links_moved, identity_moved, photograph_moved,
    merged_by, merged_by_label
  ) values (
    p_keep_guarantor_id, v_keep.full_name,
    p_merge_guarantor_id, v_merge.full_name,
    v_reason,
    v_keep_loans_before, v_merge_loans_before, v_keep_loans_after,
    v_loan_links_moved, v_client_links_moved, v_identity_moved, v_photograph_moved,
    v_actor, v_label
  )
  returning id into v_id;

  insert into public.audit_log (
    actor_profile_id, actor_auth_user_id, actor_label,
    action, entity_type, entity_id, metadata
  )
  values (
    v_actor, auth.uid(), v_label,
    'guarantor.merged', 'guarantor', p_merge_guarantor_id::text,
    pg_catalog.jsonb_build_object(
      'kept_guarantor_id', p_keep_guarantor_id,
      'reason', v_reason,
      'loan_links_moved', v_loan_links_moved,
      'client_links_moved', v_client_links_moved,
      'identity_moved', v_identity_moved,
      'photograph_moved', v_photograph_moved
    )
  );

  return v_id;
end;
$$;

comment on function public.merge_guarantor_records(uuid, uuid, text) is
  'Declares two guarantor records to be the same person: moves the loans the duplicate stands behind, the borrower associations it holds, its identification number and its photograph onto the survivor, and retains the duplicate archived and pointing at it. Refused to the officer who registered the duplicate while another holder exists, refused where the two carry different National Identification Numbers or both stand behind one application, idempotent on a repeated call, and reconciled inside the transaction. The guarantor details frozen at an approval are not touched and keep naming the record they were frozen against.';

revoke all on function public.merge_guarantor_records(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.merge_guarantor_records(uuid, uuid, text) to authenticated;

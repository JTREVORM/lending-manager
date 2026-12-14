-- ---------------------------------------------------------------------------
-- One borrower, one record
--
-- F6 of the loan correction work: detecting a duplicate client before a second
-- record is created, and joining two records that already exist.
--
-- ## The defect this closes
--
-- Two borrowers are in the register twice. Both duplicates were created as
-- workarounds — a counter registration that could not be completed on the
-- existing record, so a second one was made — and each now splits one person's
-- history across two files. The one-active-loan ceiling, arrears and credit
-- history are all counted per client, so either half of a pair can take a
-- second loan the business believes is their first.
--
-- Nothing in the system detects this. There is no duplicate check at
-- registration, and no way to put two records back together afterwards.
--
-- ## What the rehearsal found, before anything was changed
--
-- The investigation proposed preventing duplicates with a unique index on
-- `client_identities.nin`. That index has existed since cutover
-- (`20261003000200`), and a rehearsal against the live register shows what it
-- is worth:
--
--   * 48 borrowers, of whom **7 have a National Identification Number** and 41
--     have none. The same 41 have no telephone number either: they are the
--     carried-over borrowers, registered from a paper register that held
--     neither.
--   * **zero NIN conflicts.** Nothing is blocked, and nothing would be blocked
--     by tightening it.
--   * **both known duplicate pairs walked straight past it**, because neither
--     pair has a NIN on either side.
--
-- So the index is not the control that matters here, and `nin_conflicts()`
-- below is the rehearsal kept as a function, so the same question can be asked
-- again before anybody tightens the rule further. What would have caught these
-- two pairs is the telephone number — one pair shares one — and the name.
--
-- ## What this migration does
--
--   1. `nin_conflicts()`, the rehearsal: which National Identification Numbers
--      are held by more than one borrower. Empty today, and that is the point:
--      a report that can be run before a constraint, rather than a constraint
--      that fails on application.
--
--   2. Detection. `find_possible_duplicate_clients()`, which answers three
--      questions about the person being registered: does anybody already hold
--      that NIN, that telephone number, or a name close to that one. The
--      trigram index it reads has existed since cutover; nothing until now
--      asked it this.
--
--   3. `client_duplicate_candidates()`, the same comparison across the whole
--      register, so the existing duplicates can be worked through as a list
--      rather than found by accident.
--
--   4. `merge_client_records()`, Owner-only: joins two records that are one
--      person, moving what can be moved and retaining the record that is
--      superseded.
--
-- ## Why the threshold is 0.45, and how it was chosen
--
-- Measured against the live register, not guessed. Of the 1,128 pairs 48
-- borrowers make:
--
--   | similarity | pairs |
--   |---|---|
--   | ≥ 0.30 | 15 |
--   | ≥ 0.40 | 10 |
--   | **≥ 0.45** | **5** |
--   | ≥ 0.50 | 4 |
--   | ≥ 0.60 | 1 |
--
-- The two real duplicate pairs score 0.842 and 0.480. So 0.45 is the loosest
-- threshold that catches both, and at that setting the whole register produces
-- five pairs: the two that are real and three names that merely resemble each
-- other, which a person dismisses in a second. 0.50 would miss one of the two
-- actual duplicates — the pair the system most needs to find, because they
-- also share a telephone number.
--
-- The number is a function rather than a settings column. A trigram threshold
-- is not a business decision anybody can reason about from the Settings
-- screen; it is a calibration against this register, and the table above is
-- the argument for it. Changing it is a migration, with a new measurement.
--
-- ## Why a merged record is retained rather than deleted, and why so little
-- ## moves
--
-- The same reason F1's restatement withdraws a loan rather than editing it.
-- Thirty-one tables name a client. Ten of them refuse UPDATE outright through
-- `reject_mutation()`, with no trusted-path exemption and no capability that
-- lifts it: `savings_transactions`, `client_remarks`, `loan_penalties`,
-- `legacy_loan_imports`, `loan_restatements`, `loan_take_ons` and the four
-- snapshot tables. Of the twenty-one that do allow an UPDATE, each carries a
-- guard that freezes its own key columns, and all but three of those guards
-- refuse to let the client be changed -- `loan_guarantors` because guarantors
-- are part of an application and cannot be touched once it leaves draft,
-- `loan_payments` because a receipt names the file it was received against,
-- and so on down the list.
--
-- So the investigation's F6 -- "re-points loans, payments, savings, guarantor
-- links, identities and remarks" -- is not possible as written, and would not
-- be right if it were. What a merge may move, and does:
--
--   * **the loans**, which is the whole point. Every forward-looking control
--     the business has -- the one-active-loan ceiling, arrears, credit
--     history, member loan eligibility -- is counted against
--     `loans.client_id`, and a live loan left on the duplicate is exactly what
--     let one borrower hold two at once;
--   * **the identity**, where the survivor has none, so the National
--     Identification Number and the document sit on the file the business
--     actually reads;
--   * **the guarantor associations**, which are about the person rather than
--     about any one loan.
--
-- Everything else stays where it is. A payment keeps naming the file it was
-- received against; a savings transaction, a membership, a fine and a journal
-- entry do the same; a snapshot records who the business relied on at the
-- time, and re-pointing one would make it a snapshot of something nobody
-- looked at. None of it is lost: it is read through
-- `clients.merged_into_client_id`, which is what that column is for.
--
-- That is why the merged record is retained and marked rather than deleted.
-- The two records are declared one person, what can move moves, and the file
-- that is not a person any more still answers for the history written against
-- it.
--
-- ## What it does not change
--
-- No client record is merged by this migration. Nothing merges automatically,
-- ever: `merge_client_records` names both records explicitly, takes a reason,
-- and is refused to everyone but the Owner. The duplicate detection reports;
-- it never acts.
--
-- The NIN index is left exactly as cutover wrote it. Nothing here makes a
-- National Identification Number mandatory: 41 borrowers do not have one on
-- file and refusing their next loan over it is F5's subject, not this one's.
--
-- No guarantor is moved off a loan. `loan_guarantors` freezes the people who
-- stood for an application from the moment it leaves draft, and that rule is
-- right: the guarantor of a disbursed loan is part of the agreement. Where a
-- merged record stood as guarantor for somebody else's live loan, the
-- exposure stays counted against the file that stood for it -- which is the
-- file the business relied on -- and `client_merges` is where a reader finds
-- out that it is the same person as the survivor.
--
-- Nothing here deduplicates a membership, a savings account or a benefit
-- claim. Where the duplicate held any of those, they stay on it; a second
-- membership for one person is a membership question and belongs with that
-- work, not with this.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 1. The rehearsal
-- ---------------------------------------------------------------------------

create or replace function public.nin_conflicts()
returns table (
  nin             text,
  client_count    integer,
  client_numbers  text[]
)
language sql
stable
security definer
set search_path = ''
as $$
  select i.nin,
         pg_catalog.count(*)::integer,
         pg_catalog.array_agg(c.client_number order by c.client_number)
  from public.client_identities i
  join public.clients c on c.id = i.client_id
  where i.nin is not null
    and public.user_has_permission('clients:view')
  group by i.nin
  having pg_catalog.count(*) > 1
  order by i.nin
$$;

comment on function public.nin_conflicts() is
  'F6. Which National Identification Numbers are held by more than one borrower. The rehearsal for any tightening of the NIN rule: run it first, resolve what it names, then change the constraint. Empty against the live register today. Returns nothing to a caller without clients:view.';

revoke all on function public.nin_conflicts() from public, anon, authenticated;
grant execute on function public.nin_conflicts() to authenticated;

-- ---------------------------------------------------------------------------
-- 2. A record that is the same person as another
-- ---------------------------------------------------------------------------

alter table public.clients
  add column merged_into_client_id uuid references public.clients (id) on delete restrict,
  add column merged_at   timestamptz,
  add column merged_by   uuid references public.profiles (id) on delete set null,
  add column merge_reason text;

comment on column public.clients.merged_into_client_id is
  'F6. The surviving record this one was found to duplicate. Set only by merge_client_records. Everything append-only that still names this record -- payments, savings, membership, fines, journal entries, every snapshot -- is read through this pointer, because none of it can be moved.';
comment on column public.clients.merged_at is 'F6. When the duplicate was joined to its survivor.';
comment on column public.clients.merged_by is 'F6. Who joined it. Stamped by the database.';
comment on column public.clients.merge_reason is 'F6. Why the two records were found to be one person.';

-- `merged` is a status of its own rather than a flavour of `archived`,
-- because the two mean different things to every screen that reads them: an
-- archived client is a person the business has stopped dealing with, and a
-- merged record is not a person at all.
alter table public.clients drop constraint clients_status_valid;
alter table public.clients add constraint clients_status_valid
  check (status = any (array[
    'active', 'inactive', 'suspended', 'blacklisted', 'archived', 'merged'
  ]));

-- The four columns move together, and the status moves with them. A record
-- carrying a survivor is `merged`; a record that is `merged` carries one.
alter table public.clients add constraint clients_merge_whole
  check (
    (merged_into_client_id is null and merged_at is null and merge_reason is null)
    or (merged_into_client_id is not null
        and merged_at is not null
        and merge_reason is not null
        and pg_catalog.btrim(merge_reason) <> '')
  );

alter table public.clients add constraint clients_merge_status_agrees
  check ((status = 'merged') = (merged_into_client_id is not null));

alter table public.clients add constraint clients_merge_not_itself
  check (merged_into_client_id is distinct from id);

create index clients_merged_into_idx
  on public.clients (merged_into_client_id)
  where merged_into_client_id is not null;

-- ---------------------------------------------------------------------------
-- 3. Detection
--
-- `pg_trgm` and the trigram index on the lowercased name have both existed
-- since `20261003000200`, where they were installed to serve substring search
-- on the client list. Nothing new is needed to compare two names; what was
-- missing is anything that asks the question.
-- ---------------------------------------------------------------------------

create or replace function public.client_name_similarity_threshold()
returns real
language sql
immutable
set search_path = ''
as $$ select 0.45::real $$;

comment on function public.client_name_similarity_threshold() is
  'F6. How close two names must be before the system calls them a possible duplicate. 0.45, calibrated against the live register: the loosest value that catches both known duplicate pairs (which score 0.842 and 0.480), and at which the whole register of 48 borrowers yields five candidate pairs out of 1,128. A function rather than a business setting, because it is a calibration against this register and not a decision anybody can reason about from a Settings screen; changing it is a migration, with a new measurement.';

revoke all on function public.client_name_similarity_threshold()
  from public, anon, authenticated;
grant execute on function public.client_name_similarity_threshold() to authenticated;

create or replace function public.find_possible_duplicate_clients(
  p_full_name          text,
  p_phone              text default null,
  p_nin                text default null,
  p_exclude_client_id  uuid default null
)
returns table (
  client_id       uuid,
  client_number   text,
  full_name       text,
  status          text,
  match_reason    text,
  name_similarity real,
  score           real
)
language sql
stable
security definer
set search_path = ''
as $$
  with asked as (
    select pg_catalog.lower(pg_catalog.btrim(coalesce(p_full_name, ''))) as name,
           nullif(pg_catalog.btrim(coalesce(p_phone, '')), '')  as phone,
           nullif(pg_catalog.btrim(coalesce(p_nin, '')), '')    as nin
  ),
  candidate as (
    select c.id,
           c.client_number,
           c.full_name,
           c.status,
           -- `exists`, like `coalesce`, `nullif` and `greatest`, is a
           -- syntactic construct rather than a schema-qualified function, so
           -- it takes no `pg_catalog.` prefix and is safe under
           -- `search_path = ''` for that reason rather than in spite of it.
           a.nin is not null
             and exists (
               select 1 from public.client_identities i
               where i.client_id = c.id and i.nin = a.nin
             ) as nin_match,
           a.phone is not null
             and coalesce(
                   c.phone = a.phone or c.alternative_phone = a.phone, false
                 ) as phone_match,
           case when a.name = '' then 0::real
                else extensions.similarity(pg_catalog.lower(c.full_name), a.name)
           end as name_similarity
    from public.clients c
    cross join asked a
    -- A record already merged away is not a candidate: it is already known to
    -- be the same person as its survivor, and offering it again would invite
    -- a second merge of a record that has none of the history left to move.
    where c.merged_into_client_id is null
      and c.id is distinct from p_exclude_client_id
  )
  select id,
         client_number,
         full_name,
         status,
         case when nin_match then 'nin'
              when phone_match then 'phone'
              else 'name'
         end,
         name_similarity,
         -- A shared NIN is identity; a shared telephone number is strong but
         -- not conclusive, because a household shares a handset; a name is
         -- whatever the trigram comparison says it is. Ranked in that order so
         -- the counter sees the certain match first.
         case when nin_match then 1.0::real
              when phone_match then 0.9::real
              else name_similarity
         end
  from candidate
  where (
          nin_match
          or phone_match
          or name_similarity >= public.client_name_similarity_threshold()
        )
    and (select public.user_has_permission('clients:view'))
  order by 7 desc, 2
$$;

comment on function public.find_possible_duplicate_clients(text, text, text, uuid) is
  'F6. Whether the register already holds the person about to be registered: by National Identification Number, by telephone number, or by a name close enough to theirs. Reports; never acts, and never refuses a registration. Returns nothing to a caller without clients:view. p_exclude_client_id leaves a record out, so the same question can be asked while editing an existing client.';

revoke all on function public.find_possible_duplicate_clients(text, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.find_possible_duplicate_clients(text, text, text, uuid)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 4. The same comparison across the whole register
--
-- The duplicates already in the register were not found by a registration
-- check, because there was none when they were made. This is the worklist for
-- clearing them: every pair the comparison above would have flagged, once,
-- with the stronger reason named.
-- ---------------------------------------------------------------------------

create or replace function public.client_duplicate_candidates()
returns table (
  left_client_id      uuid,
  left_client_number  text,
  left_full_name      text,
  right_client_id     uuid,
  right_client_number text,
  right_full_name     text,
  shares_nin          boolean,
  shares_phone        boolean,
  name_similarity     real,
  score               real
)
language sql
stable
security definer
set search_path = ''
as $$
  with live as (
    select c.id, c.client_number, c.full_name, c.phone, c.alternative_phone
    from public.clients c
    where c.merged_into_client_id is null
  ),
  pair as (
    -- `<` on the client number rather than on the id, so the pair is listed
    -- once and in the order a person reads a register in.
    select a.id as left_id, a.client_number as left_number, a.full_name as left_name,
           b.id as right_id, b.client_number as right_number, b.full_name as right_name,
           exists (
             select 1
             from public.client_identities ia
             join public.client_identities ib on ib.nin = ia.nin
             where ia.client_id = a.id and ib.client_id = b.id and ia.nin is not null
           ) as shares_nin,
           -- Either number against either number. Coalesced, because a
           -- comparison against an absent second number is unknown rather
           -- than false, and the caller is owed a plain yes or no.
           coalesce(
             a.phone = b.phone
             or a.phone = b.alternative_phone
             or a.alternative_phone = b.phone
             or a.alternative_phone = b.alternative_phone,
             false
           ) as shares_phone,
           extensions.similarity(
             pg_catalog.lower(a.full_name), pg_catalog.lower(b.full_name)
           ) as name_similarity
    from live a
    join live b on b.client_number > a.client_number
  )
  select left_id, left_number, left_name,
         right_id, right_number, right_name,
         shares_nin, shares_phone, name_similarity,
         case when shares_nin then 1.0::real
              when shares_phone then 0.9::real
              else name_similarity
         end
  from pair
  where (
          shares_nin
          or shares_phone
          or name_similarity >= public.client_name_similarity_threshold()
        )
    and (select public.user_has_permission('clients:view'))
  order by 10 desc, 2, 5
$$;

comment on function public.client_duplicate_candidates() is
  'F6. Every pair of live client records the duplicate comparison would flag, listed once. The worklist for clearing the duplicates already in the register. Against the live register of 48 borrowers it returns five pairs, of which two are the known duplicates. Reports; never acts. Returns nothing to a caller without clients:view.';

revoke all on function public.client_duplicate_candidates()
  from public, anon, authenticated;
grant execute on function public.client_duplicate_candidates() to authenticated;

-- ---------------------------------------------------------------------------
-- 5. The register
-- ---------------------------------------------------------------------------

create table public.client_merges (
  id uuid primary key default pg_catalog.gen_random_uuid(),

  kept_client_id       uuid not null references public.clients (id) on delete restrict,
  kept_client_number   text not null,
  merged_client_id     uuid not null references public.clients (id) on delete restrict,
  merged_client_number text not null,

  reason text not null,

  -- What each record held before the merge, so the register can be read on
  -- its own and reconciled against without reconstructing two histories.
  kept_loans_before        integer not null,
  merged_loans_before      integer not null,
  kept_collected_before    bigint  not null,
  merged_collected_before  bigint  not null,

  -- And what the survivor holds after it. The reconciliation these prove is
  -- asserted inside the merging transaction; they are recorded so it can be
  -- proved again later by anybody reading the register.
  kept_loans_after      integer not null,
  kept_collected_after  bigint  not null,

  -- What actually moved. Everything else that named the merged record stayed
  -- where it was, because its table refuses UPDATE.
  loans_moved            integer not null,
  -- 0 or 1: whether the duplicate's National Identification Number and
  -- document moved onto the survivor's file. They move only where the
  -- survivor held neither.
  identities_moved       integer not null,
  guarantor_links_moved  integer not null,

  -- A portal login released from the merged record, where it had one.
  -- `clients_profile_id_key` is unique, so where both records had a login one
  -- of them had to let go of it.
  released_profile_id uuid references public.profiles (id) on delete set null,

  merged_at       timestamptz not null default pg_catalog.now(),
  merged_by       uuid references public.profiles (id) on delete set null,
  merged_by_label text not null,

  constraint client_merges_reason_said
    check (pg_catalog.btrim(reason) <> ''),
  constraint client_merges_not_itself
    check (merged_client_id <> kept_client_id),
  constraint client_merges_counts_non_negative
    check (
      kept_loans_before >= 0 and merged_loans_before >= 0
      and kept_collected_before >= 0 and merged_collected_before >= 0
      and kept_loans_after >= 0 and kept_collected_after >= 0
      and loans_moved >= 0 and identities_moved >= 0
      and guarantor_links_moved >= 0
    ),
  -- The reconciliation, restated as a constraint so a row that disagrees with
  -- itself cannot be written even by a later path that skips the function.
  constraint client_merges_loans_reconcile
    check (kept_loans_after = kept_loans_before + loans_moved),
  constraint client_merges_collection_preserved
    check (kept_collected_after = kept_collected_before + merged_collected_before)
);

comment on table public.client_merges is
  'One row per client merge: the two records, what each held before, what the survivor holds after, and exactly what moved. Append-only. The collection total is preserved rather than moved -- payments cannot be re-pointed, so the row records that the survivor now answers for both figures.';

create index client_merges_kept_idx
  on public.client_merges (kept_client_id, merged_at desc);

create unique index client_merges_merged_once
  on public.client_merges (merged_client_id);

comment on index public.client_merges_merged_once is
  'A record is merged away once. The second attempt is answered by the first row, not by a second one.';

alter table public.client_merges enable row level security;

revoke all on table public.client_merges from anon, authenticated;
grant select on table public.client_merges to authenticated;

create policy client_merges_select_with_permission
  on public.client_merges for select
  to authenticated
  using ((select public.user_has_permission('clients:view')));

create trigger client_merges_no_update
  before update on public.client_merges
  for each row execute function public.reject_mutation();

create trigger client_merges_no_delete
  before delete on public.client_merges
  for each row execute function public.reject_mutation();

-- ---------------------------------------------------------------------------
-- 6. The capability
--
-- The Owner's alone, for the same reason `loans:restate` is. Declaring two
-- records one person moves live loans between files and changes who the
-- one-active-loan ceiling is counted against; it is not a counter correction.
-- ---------------------------------------------------------------------------

insert into public.permissions (key, description)
values
  ('clients:merge',
   'Declare two client records to be the same person, with a recorded reason: moves the loans, identities and guarantor links of the duplicate onto the survivor and retains the duplicate pointing at it. Confers no power to edit or delete a payment, a savings transaction, a membership, a fine or a journal entry -- all of those stay append-only and keep naming the record they were written against.')
on conflict (key) do update set description = excluded.description;

insert into public.role_permissions (role_key, permission_key)
values ('owner_admin', 'clients:merge')
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 7. The merge
-- ---------------------------------------------------------------------------

create or replace function public.merge_client_records(
  p_keep_client_id  uuid,
  p_merge_client_id uuid,
  p_reason          text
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
  v_keep     record;
  v_merge    record;
  v_existing public.client_merges;
  v_keep_nin   text;
  v_merge_nin  text;
  v_keep_doc   text;
  v_merge_doc  text;
  v_keep_loans_before   integer;
  v_merge_loans_before  integer;
  v_keep_collected_before   bigint;
  v_merge_collected_before  bigint;
  v_keep_loans_after      integer;
  v_keep_collected_after  bigint;
  v_loans_moved       integer := 0;
  v_identities_moved  integer := 0;
  v_links_moved       integer := 0;
  v_released_profile  uuid := null;
  v_self boolean;
  v_id   uuid;
begin
  -- --- Who is asking, before anything is read ------------------------------
  if not public.user_has_permission('clients:merge') then
    raise exception
      'Declaring two client records to be the same person requires the clients:merge capability, which belongs to the Owner.'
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
      'Say why these two records are one person. The reason is the whole value of the register: a borrower whose file points at another, with nothing said about why, cannot be checked against the paper record later.'
      using errcode = 'P0001';
  end if;

  if p_keep_client_id is null or p_merge_client_id is null then
    raise exception 'A merge names two records.' using errcode = 'P0001';
  end if;

  if p_keep_client_id = p_merge_client_id then
    raise exception 'A record cannot be merged into itself.' using errcode = 'P0001';
  end if;

  -- --- Both records, locked ------------------------------------------------
  -- Locked in id order, so two merges naming the same pair in opposite
  -- directions cannot deadlock. Neither can proceed on a record the other is
  -- moving.
  perform 1 from public.clients c
   where c.id in (p_keep_client_id, p_merge_client_id)
   order by c.id
     for update;

  select c.* into v_keep  from public.clients c where c.id = p_keep_client_id;
  select c.* into v_merge from public.clients c where c.id = p_merge_client_id;

  if v_keep.id is null or v_merge.id is null then
    raise exception 'No such client.' using errcode = 'P0001';
  end if;

  -- --- Idempotency ---------------------------------------------------------
  -- A second call with the same intent returns the first merge rather than
  -- refusing or repeating it, so a retried request after a dropped connection
  -- cannot be reported as a failure of work that in fact completed.
  if v_merge.merged_into_client_id is not null then
    select * into v_existing
    from public.client_merges m
    where m.merged_client_id = p_merge_client_id;

    if v_merge.merged_into_client_id = p_keep_client_id then
      return v_existing.id;
    end if;

    raise exception
      'Client % was already merged into %. A record is merged away once; merge the survivor instead.',
      v_merge.client_number,
      coalesce(
        (select c.client_number from public.clients c
          where c.id = v_merge.merged_into_client_id),
        'another record'
      )
      using errcode = 'P0001';
  end if;

  -- The survivor must be a record that is still a person. Merging into a
  -- record that has itself been merged away would build a chain, and every
  -- screen reading `merged_into_client_id` would have to walk it.
  if v_keep.merged_into_client_id is not null then
    raise exception
      'Client % has itself been merged into %. Merge into the surviving record.',
      v_keep.client_number,
      coalesce(
        (select c.client_number from public.clients c
          where c.id = v_keep.merged_into_client_id),
        'another record'
      )
      using errcode = 'P0001';
  end if;

  -- --- Not by the person who created the duplicate, while anybody else could
  --
  -- The separation of duties the schema applies to every other act of
  -- correction. The clerk who made the second record does not also get to
  -- decide that it was a duplicate -- while somebody else holds the
  -- capability. Where the actor is the only active holder, refusing would mean
  -- the register can never be cleaned, so it proceeds and the register says
  -- who took it.
  v_self := v_merge.created_by is not null and v_actor = v_merge.created_by;

  if v_self and not public.sole_authorized_officer(v_actor, 'clients:merge') then
    raise exception
      'You registered client %, so you cannot be the one to declare it a duplicate. A different Owner or Administrator must check the two files against the paper record first.',
      v_merge.client_number
      using errcode = 'SD001';
  end if;

  -- --- Two different National Identification Numbers are two people --------
  --
  -- Refused rather than resolved. A NIN identifies exactly one person, so if
  -- the two files carry different ones then either they are not the same
  -- person -- in which case this merge would destroy a real borrower's file --
  -- or one of them is a transcription error, which is corrected on its own
  -- record first, by somebody who has looked at the card.
  select i.nin, i.id_document_path into v_keep_nin, v_keep_doc
  from public.client_identities i where i.client_id = p_keep_client_id;
  select i.nin, i.id_document_path into v_merge_nin, v_merge_doc
  from public.client_identities i where i.client_id = p_merge_client_id;

  if v_keep_nin is not null and v_merge_nin is not null
     and v_keep_nin <> v_merge_nin then
    raise exception
      'Clients % and % carry different National Identification Numbers, so they are not one person -- or one of the two numbers is wrong. Correct the number on its own record before merging.',
      v_keep.client_number, v_merge.client_number
      using errcode = 'P0001';
  end if;

  -- --- What each file held, before anything moves --------------------------
  --
  -- "Collected" is measured over the loans attached to the record, not over
  -- the payments naming it. The loans move; the payments cannot, and still
  -- name the file they were received against. Measured this way the figure
  -- moves with the loans it describes, which is what makes the reconciliation
  -- below an equality rather than an approximation.
  select pg_catalog.count(*)::integer into v_keep_loans_before
  from public.loans l where l.client_id = p_keep_client_id;

  select pg_catalog.count(*)::integer into v_merge_loans_before
  from public.loans l where l.client_id = p_merge_client_id;

  select coalesce(pg_catalog.sum(p.amount), 0)::bigint into v_keep_collected_before
  from public.loan_payments p
  join public.loans l on l.id = p.loan_id
  where l.client_id = p_keep_client_id and p.status = 'posted';

  select coalesce(pg_catalog.sum(p.amount), 0)::bigint into v_merge_collected_before
  from public.loan_payments p
  join public.loans l on l.id = p.loan_id
  where l.client_id = p_merge_client_id and p.status = 'posted';

  -- --- What moves ----------------------------------------------------------
  --
  -- The loans above all. Every forward-looking control the business has --
  -- the one-active-loan ceiling, arrears, credit history, member loan
  -- eligibility -- is counted against `loans.client_id`, and leaving a live
  -- loan on the duplicate is what let one borrower hold two at once.
  perform pg_catalog.set_config('app.client_merge', 'on', true);

  update public.loans l
     set client_id = p_keep_client_id
   where l.client_id = p_merge_client_id;

  get diagnostics v_loans_moved = row_count;

  -- The identity, where the survivor holds none of its own.
  --
  -- The number and the document move rather than the row. `client_identities`
  -- is keyed on the client, and the 2026 cutover import gave every carried-over
  -- borrower a row holding nothing at all -- so re-pointing the duplicate's row
  -- would collide with an empty one on nearly every merge this register needs.
  -- Where the survivor already holds a number or a document, nothing moves:
  -- the two numbers were checked against each other above, and a document on
  -- the duplicate is evidence of a registration that happened.
  if (v_merge_nin is not null or v_merge_doc is not null)
     and v_keep_nin is null and v_keep_doc is null then
    -- Cleared off the duplicate first. `client_identities_nin_unique` would
    -- otherwise see one number on two rows for the length of a statement.
    update public.client_identities i
       set nin = null, id_document_path = null
     where i.client_id = p_merge_client_id;

    insert into public.client_identities (client_id, nin, id_document_path)
    values (p_keep_client_id, v_merge_nin, v_merge_doc)
    on conflict (client_id) do update
      set nin = excluded.nin,
          id_document_path = excluded.id_document_path;

    v_identities_moved := 1;
  end if;

  -- The people who stood for them. A guarantor association is about the
  -- person, not about any one loan, so it belongs on the surviving file --
  -- unless the survivor already has the same association active, which would
  -- collide with `client_guarantors_active_pair_unique`.
  update public.client_guarantors g
     set client_id = p_keep_client_id
   where g.client_id = p_merge_client_id
     and not (
       g.active
       and exists (
         select 1 from public.client_guarantors k
          where k.client_id = p_keep_client_id
            and k.guarantor_id = g.guarantor_id
            and k.active
       )
     );

  get diagnostics v_links_moved = row_count;

  -- --- The portal login ----------------------------------------------------
  --
  -- `clients_profile_id_key` is unique, so where both files have a login one
  -- of them must let go of it. The duplicate releases; the survivor keeps
  -- whatever it had. Where only the duplicate had one, it is released too
  -- rather than moved: a login is issued to a person against a file, and
  -- re-issuing it against the survivor is `link_client_profile`'s decision to
  -- take, with its own capability and its own audit entry.
  if v_merge.profile_id is not null then
    v_released_profile := v_merge.profile_id;

    perform pg_catalog.set_config('app.linking_client_auth', 'on', true);
    update public.clients c set profile_id = null where c.id = p_merge_client_id;
    perform pg_catalog.set_config('app.linking_client_auth', 'off', true);
  end if;

  -- --- The duplicate, marked -----------------------------------------------
  update public.clients c
     set status = 'merged',
         merged_into_client_id = p_keep_client_id,
         merged_at = pg_catalog.now(),
         merged_by = v_actor,
         merge_reason = v_reason,
         status_reason = null
   where c.id = p_merge_client_id;

  perform pg_catalog.set_config('app.client_merge', 'off', true);

  -- --- The reconciliation, inside the transaction that could break it ------
  select pg_catalog.count(*)::integer into v_keep_loans_after
  from public.loans l where l.client_id = p_keep_client_id;

  select coalesce(pg_catalog.sum(p.amount), 0)::bigint into v_keep_collected_after
  from public.loan_payments p
  join public.loans l on l.id = p.loan_id
  where l.client_id = p_keep_client_id and p.status = 'posted';

  if v_keep_loans_after <> v_keep_loans_before + v_loans_moved then
    raise exception
      'Merge reconciliation failed: the surviving record holds % loans, and % plus % moved is %.',
      v_keep_loans_after, v_keep_loans_before, v_loans_moved,
      v_keep_loans_before + v_loans_moved
      using errcode = 'P0001';
  end if;

  if v_keep_collected_after
       <> v_keep_collected_before + v_merge_collected_before then
    raise exception
      'Merge reconciliation failed: the surviving record answers for % collected, and % plus % is %. Not a shilling of either history may be lost in joining them.',
      v_keep_collected_after, v_keep_collected_before, v_merge_collected_before,
      v_keep_collected_before + v_merge_collected_before
      using errcode = 'P0001';
  end if;

  if exists (select 1 from public.loans l
              where l.client_id = p_merge_client_id) then
    raise exception
      'Merge reconciliation failed: loans are still attached to the record being merged away.'
      using errcode = 'P0001';
  end if;

  -- --- The register ---------------------------------------------------------
  insert into public.client_merges (
    kept_client_id, kept_client_number,
    merged_client_id, merged_client_number,
    reason,
    kept_loans_before, merged_loans_before,
    kept_collected_before, merged_collected_before,
    kept_loans_after, kept_collected_after,
    loans_moved, identities_moved, guarantor_links_moved,
    released_profile_id,
    merged_by, merged_by_label
  ) values (
    p_keep_client_id, v_keep.client_number,
    p_merge_client_id, v_merge.client_number,
    v_reason,
    v_keep_loans_before, v_merge_loans_before,
    v_keep_collected_before, v_merge_collected_before,
    v_keep_loans_after, v_keep_collected_after,
    v_loans_moved, v_identities_moved, v_links_moved,
    v_released_profile,
    v_actor, v_label
  )
  returning id into v_id;

  return v_id;
end;
$$;

comment on function public.merge_client_records(uuid, uuid, text) is
  'F6. Declares two client records to be the same person: moves the duplicate''s loans, identity and guarantor associations onto the survivor, releases any portal login it held, and retains the duplicate as status merged pointing at the survivor. Owner-only, refused to the officer who registered the duplicate while another holder exists, idempotent on a repeated call, and reconciled inside the transaction -- the loan count and the whole collection history must come out equal on the other side. Everything append-only that named the duplicate keeps naming it and is read through the pointer.';

revoke all on function public.merge_client_records(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.merge_client_records(uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. The guards that have to admit the marker
--
-- Restated in full, because PostgreSQL replaces a function body wholesale and
-- a partial restatement is a deletion of everything not restated. Each body
-- below is the live one with the merge marker spliced in, and nothing else
-- changed.
--
-- A marker rather than a capability check inside the guard, for the same
-- reason F1 used one: a guard cannot tell a merge from a hand-written UPDATE
-- by looking at the row, and `merge_client_records` is the only thing that
-- sets it -- for the statement, so it cannot leak past the transaction.
-- ---------------------------------------------------------------------------

create or replace function public.clients_guard_privileged_columns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_linking boolean;
  -- F6. Set for the statement by `merge_client_records`, which is the only
  -- route to the `merged` status and to the four columns that go with it.
  v_merging boolean;
begin
  v_linking := coalesce(
    pg_catalog.current_setting('app.linking_client_auth', true), ''
  ) = 'on';

  v_merging := coalesce(
    pg_catalog.current_setting('app.client_merge', true), ''
  ) = 'on';

  -- --- Binding on everyone -------------------------------------------------

  -- The client number is on paper the business has already issued. Changing
  -- it would invalidate every receipt and ledger entry referring to it.
  if new.client_number is distinct from old.client_number then
    raise exception 'A client number cannot be changed once issued.'
      using errcode = 'P0001';
  end if;

  -- Linkage is routed through link_client_profile(), which announces itself.
  -- Without this, a direct UPDATE could point a client record at any login.
  if new.profile_id is distinct from old.profile_id and not v_linking then
    raise exception
      'A portal login is linked through the linking function, not by editing the client.'
      using errcode = 'P0001';
  end if;

  -- Stamped by the database so the record of who changed a status, and when,
  -- cannot be forged or omitted by the caller that made the change.
  if new.status is distinct from old.status then
    new.status_changed_at := pg_catalog.now();
    new.status_changed_by := public.current_profile_id();
  elsif new.status_changed_at is distinct from old.status_changed_at
     or new.status_changed_by is distinct from old.status_changed_by then
    raise exception
      'Status attribution is maintained by the database, not by the caller.'
      using errcode = 'P0001';
  end if;

  -- Archiving is a soft delete. Keeping the timestamp honest keeps it
  -- auditable.
  if new.status = 'archived' and old.status <> 'archived' then
    new.archived_at := pg_catalog.now();
  elsif new.status <> 'archived' then
    new.archived_at := null;
  end if;

  -- F6. A file declared a duplicate of another, and the three columns that
  -- say so, are written by `merge_client_records` and by nothing else. Stated
  -- here, above the trusted-path exemption, so that `service_role`, the table
  -- owner and a migration are bound by it too: a merge moves live loans
  -- between borrowers' files, and a path that could set the pointer without
  -- moving them would leave the register saying one thing and the loan book
  -- another.
  if (new.merged_into_client_id is distinct from old.merged_into_client_id
      or new.merged_at is distinct from old.merged_at
      or new.merged_by is distinct from old.merged_by
      or new.merge_reason is distinct from old.merge_reason
      or (new.status = 'merged') is distinct from (old.status = 'merged'))
     and not v_merging then
    raise exception
      'A client record is declared a duplicate through merge_client_records, not by editing the client.'
      using errcode = 'P0001';
  end if;

  -- And once it is declared one, it is history. The surviving file is where
  -- the person is dealt with from now on; editing the duplicate would put
  -- details on a record no screen reads and no officer looks at.
  if old.merged_into_client_id is not null and not v_merging then
    raise exception
      'Client % has been merged into another record. Make the change on the surviving file.',
      old.client_number
      using errcode = 'P0001';
  end if;

  -- --- The trusted server path ---------------------------------------------
  -- `auth.uid()` is NULL for `service_role` and for the table owner, i.e. for
  -- migrations, the privileged client and the test harness. Capability checks
  -- below this line are about a *session*, and there is no session to check.
  if auth.uid() is null then
    return new;
  end if;

  -- --- Binding on sessions -------------------------------------------------

  if new.status is distinct from old.status then
    -- Blacklisting, and lifting a blacklisting, are the Owner's to make.
    if new.status = 'blacklisted' or old.status = 'blacklisted' then
      if not public.user_has_permission('clients:blacklist') then
        raise exception
          'Blacklisting a client, or lifting one, requires the clients:blacklist capability.'
          using errcode = 'P0001';
      end if;
    elsif new.status = 'merged' or old.status = 'merged' then
      -- F6. Reached only on the merge path, which has already satisfied the
      -- marker rule above. Named explicitly all the same, so that `merged` is
      -- never quietly covered by `clients:status`: the Owner's capability is
      -- what admits it, and a Manager who may change a status may not declare
      -- a borrower's file a duplicate.
      if not public.user_has_permission('clients:merge') then
        raise exception
          'Declaring a client record a duplicate requires the clients:merge capability.'
          using errcode = 'P0001';
      end if;
    elsif new.status = 'archived' or old.status = 'archived' then
      if not public.user_has_permission('clients:archive') then
        raise exception
          'Archiving a client requires the clients:archive capability.'
          using errcode = 'P0001';
      end if;
    elsif not public.user_has_permission('clients:status') then
      raise exception
        'Changing a client status requires the clients:status capability.'
        using errcode = 'P0001';
    end if;
  end if;

  -- A photograph is a document, not an ordinary detail.
  if new.photo_path is distinct from old.photo_path
     and not public.user_has_permission('clients:documents') then
    raise exception
      'Changing a client photograph requires the clients:documents capability.'
      using errcode = 'P0001';
  end if;

  -- Everything else on the table is an ordinary detail, and `clients:update`
  -- covers it. Stated explicitly so that a column added later is refused
  -- until somebody decides which rule it falls under.
  if (
       new.full_name is distinct from old.full_name
    or new.sex is distinct from old.sex
    or new.date_of_birth is distinct from old.date_of_birth
    or new.phone is distinct from old.phone
    or new.alternative_phone is distinct from old.alternative_phone
    or new.occupation is distinct from old.occupation
    or new.business_type is distinct from old.business_type
    or new.village_area is distinct from old.village_area
    or new.district is distinct from old.district
    or new.notes is distinct from old.notes
    or new.registered_at is distinct from old.registered_at
  ) and not public.user_has_permission('clients:update') then
    raise exception 'Changing client details requires the clients:update capability.'
      using errcode = 'P0001';
  end if;

  -- Provenance is history. It is written once, by the insert.
  if new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'Client provenance cannot be rewritten.'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

create or replace function public.loans_guard_transition()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_allowed     boolean;
  v_approving   boolean;
  v_outstanding bigint;
  v_required    integer;
  v_guarantors  integer;
  v_variance_approval boolean := coalesce(
    pg_catalog.current_setting('app.loan_variance_approval', true), ''
  ) = 'on';
  -- F1. Set for the statement by `restate_loan_agreement`, which is the only
  -- route to the `restated` status and to the four columns below it.
  v_restatement boolean := coalesce(
    pg_catalog.current_setting('app.loan_restatement', true), ''
  ) = 'on';
  -- F6. Set for the statement by `merge_client_records`, which is the only
  -- route by which a loan changes hands. It moves the loan between two files
  -- found to be one person; it does not move it between two people.
  v_client_merge boolean := coalesce(
    pg_catalog.current_setting('app.client_merge', true), ''
  ) = 'on';
begin
  -- --- Rules binding every caller, including service_role ------------------
  -- Stated before the trusted-path exemption, following the Phase 2 lesson: a
  -- rule after the exemption is one the privileged client can skip, and a
  -- leaked secret key becomes the privileged client.

  if new.loan_number is distinct from old.loan_number then
    raise exception 'A loan number cannot be changed once issued.'
      using errcode = 'P0001';
  end if;

  if new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'Loan provenance cannot be rewritten.'
      using errcode = 'P0001';
  end if;

  -- --- An agreed-total approval is the database's to write ---------------
  --
  -- The Owner's approval of a difference between the agreed and the calculated
  -- total is recorded by `approve_loan_total_variance`, which sets a marker
  -- for the statement it runs. Any other writer is refused, including
  -- `service_role` and a direct UPDATE: an approval that could be written by
  -- whoever is editing the loan is not an approval of anything.
  if not v_variance_approval
     and (new.agreed_total_variance_approved_by
            is distinct from old.agreed_total_variance_approved_by
          or new.agreed_total_variance_approved_at
            is distinct from old.agreed_total_variance_approved_at
          or new.agreed_total_variance_justification
            is distinct from old.agreed_total_variance_justification
          or new.agreed_total_variance_agreed
            is distinct from old.agreed_total_variance_agreed
          or new.agreed_total_variance_calculated
            is distinct from old.agreed_total_variance_calculated)
     -- Except when the application goes back to draft, below, which discards
     -- the approval along with the submission.
     and not (new.status = 'draft' and old.status = 'pending_approval') then
    raise exception
      'An approval of an agreed-total difference is recorded by approve_loan_total_variance, not by writing to the loan.'
      using errcode = 'P0001';
  end if;

  -- --- A restatement is the database's to write ---------------------------
  --
  -- Withdrawing a record is `restate_loan_agreement`'s act: it posts the
  -- adjustment journal, writes the before-and-after register and the audit
  -- row, and sets a marker for the statement it runs. Any other writer is
  -- refused — `service_role` and a direct UPDATE included — because a
  -- withdrawal that could be written by whoever is editing the loan would
  -- take a position off the books with no entry behind it.
  if not v_restatement
     and (new.restated_at is distinct from old.restated_at
          or new.restated_by is distinct from old.restated_by
          or new.restatement_reason is distinct from old.restatement_reason
          or new.superseded_by_loan_id is distinct from old.superseded_by_loan_id) then
    raise exception
      'A loan record is withdrawn by restate_loan_agreement, not by writing to the loan.'
      using errcode = 'P0001';
  end if;

  if new.status = 'restated' and old.status <> 'restated' and not v_restatement then
    raise exception
      'A loan is restated by restate_loan_agreement, which posts the adjustment journal and records the before-and-after, not by writing the status.'
      using errcode = 'P0001';
  end if;

  -- The transition itself.
  if new.status is distinct from old.status then
    v_allowed := (old.status, new.status) in (
      ('draft', 'pending_approval'),
      ('draft', 'cancelled'),
      ('pending_approval', 'draft'),
      ('pending_approval', 'approved'),
      ('pending_approval', 'cancelled'),
      ('approved', 'active'),
      ('approved', 'cancelled'),
      ('active', 'cleared'),
      -- Phase 6: a reversal that leaves money outstanding reopens the loan.
      ('cleared', 'active'),
      -- F1. A disbursed record, withdrawn in favour of a corrected agreement.
      -- Terminal: there is no pair leaving `restated`, so a withdrawn record
      -- cannot be brought back into use. Correct the loan that replaced it.
      ('active', 'restated'),
      ('cleared', 'restated')
    );

    if not v_allowed then
      raise exception
        'A loan cannot move from % to %.', old.status, new.status
        using errcode = 'P0001';
    end if;
  end if;

  -- --- An application may not become un-completable ------------------------
  --
  -- Guarantors are part of an application: `loan_guarantors_check_eligibility`
  -- refuses to attach one to a loan past `draft`, and
  -- `loan_guarantors_guard_removal` refuses to take one away. So an
  -- application that leaves draft short of its guarantors is an application
  -- that can never be approved — `validate_loan_for_approval` refuses it for
  -- `insufficient_guarantors` — and can never be corrected either. LN260001 is
  -- that loan, and the only way out was an Owner returning it to draft, which
  -- the person who submitted it could not ask the system to do.
  --
  -- The floor is `greatest(the business's minimum, the product's)`, exactly
  -- the figure `validate_loan_for_approval` computes. The screens read the
  -- product alone, which is how an officer came to be told "None required by
  -- this product" on an application the business required one for; that is
  -- fixed in the forms, and this is the rule those forms now describe.
  --
  -- Stated here, before the trusted-path exemption, rather than only in
  -- `submitLoanApplicationAction` — which checks the same thing on the
  -- one-screen path — because the staged path writes the status directly and
  -- `service_role` would skip an action-level check entirely.
  --
  -- Only this transition. Every other guarantor rule is re-checked at
  -- approval and is fixable in the meantime: a consent can still be signed, a
  -- guarantor's own profile can still be completed, a suspended client can
  -- still be reactivated. The count cannot, which is why the count is what
  -- this refuses.
  if new.status = 'pending_approval' and old.status = 'draft' then
    select greatest(
             coalesce(bs.min_guarantors_required, 0),
             coalesce(lp.min_guarantors, 0)
           )
      into v_required
    from public.business_settings bs
    left join public.loan_products lp on lp.id = new.loan_product_id
    where bs.id = 1;

    v_required := coalesce(v_required, 0);

    if v_required > 0 then
      select pg_catalog.count(*) into v_guarantors
      from public.loan_guarantors lg
      where lg.loan_id = new.id;

      if v_guarantors < v_required then
        raise exception
          'This application needs % guarantor(s) and has %. Guarantors are part of an application and cannot be added once it has been submitted, so submitting it now would produce a loan that can never be approved and can never be corrected. Add them to the application first.',
          v_required, v_guarantors
          using errcode = 'P0001';
      end if;
    end if;
  end if;

  -- --- Phase 6: the status may never contradict the ledger -----------------
  --
  -- Checked from the data rather than trusted to a caller or a session
  -- marker, so these two transitions are correct whatever path reached them —
  -- the posting function, a direct UPDATE, or `service_role`.
  -- Phase 7 changes one thing here, and it is the thing that matters: the
  -- figure is now `loan_total_outstanding`, which includes an unpaid penalty.
  -- With the Phase 6 function a borrower could settle their contractual
  -- obligations, leave a 50,000 penalty standing, and the loan would clear.
  if new.status = 'cleared' and old.status = 'active' then
    v_outstanding := public.loan_total_outstanding(new.id);

    if v_outstanding <> 0 then
      raise exception
        'This loan cannot be cleared: % shillings are still outstanding, penalty included.',
        v_outstanding
        using errcode = 'P0001';
    end if;
  end if;

  if new.status = 'active' and old.status = 'cleared' then
    v_outstanding := public.loan_total_outstanding(new.id);

    if v_outstanding <= 0 then
      raise exception
        'This loan cannot be reopened: it owes nothing.'
        using errcode = 'P0001';
    end if;
  end if;

  -- --- Attribution is the database''s to write ----------------------------
  -- Derived from the session at the moment of the transition, and a supplied
  -- value is refused. Without this, an approval could name somebody who never
  -- saw the loan — precisely the record a dispute turns on.

  if new.status = 'pending_approval' and old.status = 'draft' then
    if new.submitted_at is distinct from old.submitted_at
       or new.submitted_by is distinct from old.submitted_by then
      raise exception 'Submission attribution is maintained by the database.'
        using errcode = 'P0001';
    end if;

    new.submitted_at := pg_catalog.now();
    new.submitted_by := public.current_profile_id();
  elsif new.status = 'draft' and old.status = 'pending_approval' then
    new.submitted_at := null;
    new.submitted_by := null;

    -- An approval of an agreed-total difference belongs to the application
    -- that was submitted. Returned to draft, the figures can be edited, so
    -- the approval is discarded rather than left to authorise whatever the
    -- loan says next.
    new.agreed_total_variance_approved_by := null;
    new.agreed_total_variance_approved_at := null;
    new.agreed_total_variance_justification := null;
    new.agreed_total_variance_agreed := null;
    new.agreed_total_variance_calculated := null;
  elsif new.submitted_at is distinct from old.submitted_at
     or new.submitted_by is distinct from old.submitted_by then
    raise exception 'Submission attribution is maintained by the database.'
      using errcode = 'P0001';
  end if;

  if new.status = 'approved' and old.status = 'pending_approval' then
    if new.approved_at is distinct from old.approved_at
       or new.approved_by is distinct from old.approved_by then
      raise exception 'Approval attribution is maintained by the database.'
        using errcode = 'P0001';
    end if;

    new.approved_at := pg_catalog.now();
    new.approved_by := public.current_profile_id();
  elsif new.approved_at is distinct from old.approved_at
     or new.approved_by is distinct from old.approved_by then
    raise exception 'Approval attribution is maintained by the database.'
      using errcode = 'P0001';
  end if;

  if new.status = 'active' and old.status = 'approved' then
    if new.disbursed_at is distinct from old.disbursed_at
       or new.disbursed_by is distinct from old.disbursed_by then
      raise exception 'Disbursement attribution is maintained by the database.'
        using errcode = 'P0001';
    end if;

    new.disbursed_at := pg_catalog.now();
    new.disbursed_by := public.current_profile_id();
  elsif new.disbursed_at is distinct from old.disbursed_at
     or new.disbursed_by is distinct from old.disbursed_by then
    raise exception 'Disbursement attribution is maintained by the database.'
      using errcode = 'P0001';
  end if;

  if new.status = 'cancelled' and old.status <> 'cancelled' then
    if new.cancelled_at is distinct from old.cancelled_at
       or new.cancelled_by is distinct from old.cancelled_by then
      raise exception 'Cancellation attribution is maintained by the database.'
        using errcode = 'P0001';
    end if;

    new.cancelled_at := pg_catalog.now();
    new.cancelled_by := public.current_profile_id();
  elsif new.cancelled_at is distinct from old.cancelled_at
     or new.cancelled_by is distinct from old.cancelled_by then
    raise exception 'Cancellation attribution is maintained by the database.'
      using errcode = 'P0001';
  end if;

  -- --- Phase 6: clearance attribution, on the same terms ------------------
  if new.status = 'cleared' and old.status = 'active' then
    if new.cleared_at is distinct from old.cleared_at
       or new.cleared_by is distinct from old.cleared_by then
      raise exception 'Clearance attribution is maintained by the database.'
        using errcode = 'P0001';
    end if;

    new.cleared_at := pg_catalog.now();
    new.cleared_by := public.current_profile_id();
  elsif new.status = 'active' and old.status = 'cleared' then
    -- Reopened. The stamp is cleared, so the column keeps meaning "currently
    -- cleared, at this time" rather than "was cleared once". Both events are
    -- in the audit trail, which is where history belongs.
    new.cleared_at := null;
    new.cleared_by := null;
  elsif new.cleared_at is distinct from old.cleared_at
     or new.cleared_by is distinct from old.cleared_by then
    raise exception 'Clearance attribution is maintained by the database.'
      using errcode = 'P0001';
  end if;

  -- --- What freezes, and when ---------------------------------------------
  v_approving := old.status = 'pending_approval' and new.status = 'approved';

  if old.status <> 'draft' then
    -- Rule one: the shape of the agreement.
    if new.principal_amount is distinct from old.principal_amount
       or new.loan_term_months is distinct from old.loan_term_months
       or new.repayment_frequency is distinct from old.repayment_frequency
       -- F6. The borrower is frozen with the rest of the terms, with one
       -- exception: `merge_client_records` re-points the loan when the two
       -- files are found to be the same person. That is not a change of
       -- borrower -- the person the business lent to is who they always were
       -- -- and the register names both client numbers, so the move is
       -- readable from either side.
       or (new.client_id is distinct from old.client_id and not v_client_merge)
       or new.currency_code is distinct from old.currency_code
       or new.proposed_disbursement_date is distinct from old.proposed_disbursement_date
       -- Phase 13. The product is the agreement's price list and the proposed
       -- rate is the price asked under it. Both were frozen in practice --
       -- `capture_loan_product_snapshot` records them at approval -- and
       -- neither was frozen in the schema, so an approved loan could be moved
       -- to a different product and disagree with its own snapshot.
       or new.loan_product_id is distinct from old.loan_product_id
       or new.proposed_interest_rate_bps is distinct from old.proposed_interest_rate_bps
       -- The total the business agreed with the borrower is part of the
       -- agreement, and it is one of the figures the approver decided on, so
       -- it freezes with the rest of them.
       or new.agreed_total_repayment is distinct from old.agreed_total_repayment then
      raise exception
        'The agreed terms of a loan cannot be changed after it leaves draft. Cancel it and issue a new loan.'
        using errcode = 'P0001';
    end if;

    -- Rule two: the price, and the policy it was priced under.
    if not v_approving then
      if new.interest_rate_bps is distinct from old.interest_rate_bps
         or new.interest_method is distinct from old.interest_method then
        raise exception
          'A loan''s interest rate is set at approval and cannot be changed afterwards.'
          using errcode = 'P0001';
      end if;

      if new.total_interest is distinct from old.total_interest
         or new.total_expected_repayment is distinct from old.total_expected_repayment then
        raise exception
          'Loan totals are computed at approval and cannot be changed afterwards.'
          using errcode = 'P0001';
      end if;

      if new.min_loan_amount_applied is distinct from old.min_loan_amount_applied
         or new.max_loan_amount_applied is distinct from old.max_loan_amount_applied
         or new.grace_period_days_applied is distinct from old.grace_period_days_applied
         or new.penalty_rate_bps_applied is distinct from old.penalty_rate_bps_applied then
        raise exception
          'The policy snapshot on a loan cannot be changed after approval.'
          using errcode = 'P0001';
      end if;
    end if;
  end if;

  -- --- The trusted server path -------------------------------------------
  -- NULL for service_role, the table owner, and migrations. The checks below
  -- are about a session's capabilities, and there is no session to check.
  if auth.uid() is null then
    return new;
  end if;

  -- --- Capability per transition ------------------------------------------
  if new.status is distinct from old.status then
    if new.status = 'pending_approval' and not public.user_has_permission('loans:submit') then
      raise exception 'Submitting a loan for approval requires the loans:submit capability.'
        using errcode = 'P0001';
    end if;

    if new.status = 'restated' and not public.user_has_permission('loans:restate') then
      raise exception
        'Withdrawing a misstated loan record requires the loans:restate capability, which belongs to the Owner.'
        using errcode = 'P0001';
    end if;

    if new.status = 'approved' and not public.user_has_permission('loans:approve') then
      raise exception 'Approving a loan requires the loans:approve capability.'
        using errcode = 'P0001';
    end if;

    -- Returning a submitted application to draft, by either of the two people
    -- who have a reason to.
    --
    -- An approver returns it **for correction**: that is a review decision and
    -- stays `loans:approve`, unchanged.
    --
    -- The person who submitted it may also take it back, which they could not
    -- before. The same reasoning as abandoning a draft (Polytos Phase 2,
    -- decision D1): somebody undoing their own act should be able to, and a
    -- Secretary/Treasurer who submitted an application a minute ago with the
    -- wrong borrower on it had to find an Owner. On LN260001 nobody found one,
    -- and a second client record was registered instead.
    --
    -- Narrow on purpose. It is the submitter, not anybody holding
    -- `loans:submit`; `old.submitted_by` is stamped by this trigger from the
    -- session and cannot be supplied, so it names the person who really did
    -- it. And it applies only while the application is still `pending_approval`
    -- — the moment an approver decides, the loan is `approved` or `cancelled`
    -- and neither returns here.
    if new.status = 'draft' and old.status = 'pending_approval' then
      if not (
        public.user_has_permission('loans:approve')
        or (old.submitted_by is not null
            and old.submitted_by = public.current_profile_id()
            and public.user_has_permission('loans:submit'))
      ) then
        raise exception
          'Returning a loan to draft requires the loans:approve capability, or that you are the person who submitted it.'
          using errcode = 'P0001';
      end if;
    end if;

    if new.status = 'active' and old.status = 'approved'
       and not public.user_has_permission('loans:disburse') then
      raise exception 'Disbursing a loan requires the loans:disburse capability.'
        using errcode = 'P0001';
    end if;

    -- Phase 13. A refusal and a withdrawal end in the same state and are not
    -- the same decision, so they are not the same capability. Whoever may
    -- approve an application may refuse it -- a business that could grant the
    -- power to say yes without the power to say no is not a business anybody
    -- wants -- while taking back a loan the business already approved stays
    -- `loans:cancel`. `reject_loan` sets the kind, so the kind is what this
    -- reads.
    if new.status = 'cancelled' then
      if new.closure_kind = 'rejected' then
        if not public.user_has_permission('loans:approve') then
          raise exception
            'Refusing an application requires the loans:approve capability.'
            using errcode = 'P0001';
        end if;
      elsif old.status = 'draft' then
        -- Polytos Phase 2, decision D1. Abandoning a draft is the third ending
        -- an application can have, and it is not the same act as the other two.
        --
        -- A refusal is a credit decision and takes `loans:approve`. Withdrawing
        -- a loan the business already approved takes `loans:cancel` and stays
        -- the Owner's. Abandoning a draft nobody has looked at is somebody
        -- undoing their own typing, and the person who typed it should be able
        -- to do it -- which, before this, they could not: a Secretary/Treasurer
        -- who mistyped an application had to ask an Owner to remove it.
        --
        -- `old.status` is what makes the distinction safe. The moment an
        -- application is submitted, somebody else is waiting on it, and the
        -- branch below is the one that applies.
        if not (public.user_has_permission('loans:cancel')
                or public.user_has_permission('loans:cancel_draft')) then
          raise exception
            'Abandoning a draft application requires the loans:cancel_draft capability.'
            using errcode = 'P0001';
        end if;
      elsif not public.user_has_permission('loans:cancel') then
        raise exception 'Cancelling a loan requires the loans:cancel capability.'
          using errcode = 'P0001';
      end if;
    end if;

    -- --- Phase 6 ----------------------------------------------------------
    -- The capability is the one that *causes* the transition. Clearing a loan
    -- is a consequence of taking its final payment, so whoever may record a
    -- payment may clear it; reopening is a consequence of reversing, which
    -- only the Owner may do.
    if new.status = 'cleared' and old.status = 'active'
       and not public.user_has_permission('payments:create') then
      raise exception 'Clearing a loan requires the payments:create capability.'
        using errcode = 'P0001';
    end if;

    if new.status = 'active' and old.status = 'cleared'
       and not public.user_has_permission('payments:reverse') then
      raise exception 'Reopening a cleared loan requires the payments:reverse capability.'
        using errcode = 'P0001';
    end if;
  end if;

  -- Editing a draft.
  if old.status = 'draft' and new.status = 'draft'
     and not public.user_has_permission('loans:update_draft') then
    raise exception 'Changing a loan draft requires the loans:update_draft capability.'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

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
begin
  -- Binding on every caller.
  if (new.client_id is distinct from old.client_id and not v_client_merge)
     or new.guarantor_id is distinct from old.guarantor_id then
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

-- ===========================================================================
-- Legacy cutover, part 1 of 3 — a client registered from the paper book.
--
-- ## Why this migration exists
--
-- The business is moving onto this system carrying clients it has already
-- lent to. The register it is moving from records a name and a set of loan
-- figures, and nothing else: no telephone number, no National Identification
-- Number, no sex, no date of birth, no occupation, no village and no
-- district.
--
-- `clients` requires six of those, NOT NULL. That requirement is correct and
-- this migration does not weaken it for anybody registering a client today.
-- What it does is admit one narrower fact: a client who *predates the system*
-- may be on the register with their name alone, marked as such, until the
-- Secretary fills the rest in.
--
-- The Owner's instruction of 2026-12-09 is the authority for it, and states
-- the shape precisely:
--
--   * missing personal information allowed only for legacy-imported clients
--   * every existing registration requirement kept for new clients
--   * the Secretary completes the details through the client profile
--   * an "Incomplete profile" indicator until they are provided
--   * such a client may keep repaying, but may not be issued a NEW loan
--     until the profile is complete
--
-- ## Why NOT NULL is the only thing dropped
--
-- The six CHECK constraints on those columns — the `+256` phone shape, the
-- sex vocabulary, the adult date of birth, the three not-blank tests — are
-- left exactly as they are. A CHECK evaluates to NULL for a NULL input and a
-- NULL CHECK passes, so they already tolerate absence while still rejecting
-- every malformed *present* value. Rewriting them to say `is null or ...`
-- would change nothing and would invite the reader to think the rule had been
-- loosened. It has not: a phone number on an imported client still has to be
-- a Ugandan one.
--
-- What replaces NOT NULL is `clients_registration_complete_unless_legacy`,
-- which says the same thing the six NOT NULLs said, for every row that is not
-- a legacy import. So an ordinary registration with a missing district is
-- refused by the database exactly as it was before, and the refusal names the
-- rule rather than the column.
--
-- ## Why a flag on the row and not a separate table
--
-- "This client came off the paper book" is a property of the client, read on
-- every screen that shows one, and it never changes after the insert. A join
-- would put the one fact the completeness rule depends on in another table,
-- where a CHECK constraint cannot reach it — and the rule above has to be a
-- CHECK, because it must bind `service_role` and any path written later.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. The provenance columns
-- ---------------------------------------------------------------------------

alter table public.clients
  add column imported_from_legacy boolean not null default false,
  add column legacy_source_reference text;

comment on column public.clients.imported_from_legacy is
  'True only for a client carried over from the register the business kept before this system. Set by import_legacy_client_loan() and immutable thereafter; it is what permits the personal details to be absent.';
comment on column public.clients.legacy_source_reference is
  'Where this client came from in the source register, e.g. "xlsx:Sheet1:row5". Provenance for the cutover; immutable.';

alter table public.clients add constraint clients_legacy_reference_present
  check (
    (imported_from_legacy and legacy_source_reference is not null
       and pg_catalog.btrim(legacy_source_reference) <> '')
    or (not imported_from_legacy and legacy_source_reference is null)
  );

alter table public.clients add constraint clients_legacy_reference_length
  check (legacy_source_reference is null
         or pg_catalog.char_length(legacy_source_reference) <= 200);

-- ---------------------------------------------------------------------------
-- 2. The six columns become nullable, and the rule moves to a CHECK
--
-- `full_name` is NOT shortened: a client without a name is not a record of
-- anybody, and the source register always has one.
-- ---------------------------------------------------------------------------

alter table public.clients
  alter column phone         drop not null,
  alter column sex           drop not null,
  alter column date_of_birth drop not null,
  alter column occupation    drop not null,
  alter column village_area  drop not null,
  alter column district      drop not null;

alter table public.clients add constraint clients_registration_complete_unless_legacy
  check (
    imported_from_legacy
    or (
          phone         is not null
      and sex           is not null
      and date_of_birth is not null
      and occupation    is not null
      and village_area  is not null
      and district      is not null
    )
  );

comment on constraint clients_registration_complete_unless_legacy on public.clients is
  'Registration at the counter still requires every personal detail. Only a legacy import — a client who predates this system — may stand on the register with them absent.';

-- No portal login while a required detail is missing. The Owner's instruction
-- is that credentials are not created until the required information is
-- provided, and this is that rule where every caller passes through it —
-- including `link_client_profile`, which cannot grant a login to a record
-- that is not yet a complete registration. It stops applying by itself the
-- moment the Secretary finishes the profile.
alter table public.clients add constraint clients_incomplete_profile_has_no_login
  check (
    profile_id is null
    or (
          phone         is not null
      and sex           is not null
      and date_of_birth is not null
      and occupation    is not null
      and village_area  is not null
      and district      is not null
    )
  );

comment on constraint clients_incomplete_profile_has_no_login on public.clients is
  'An incomplete client record carries no portal login. Enforced here rather than in the linking function so no later path can miss it.';

-- ---------------------------------------------------------------------------
-- 3. The "Incomplete profile" indicator
--
-- A stored generated column rather than a view, so every screen, report,
-- export and policy that already selects from `clients` can read it without
-- a join, and so it can never disagree with the columns it describes.
-- ---------------------------------------------------------------------------

alter table public.clients
  add column profile_incomplete boolean
    generated always as (
          phone         is null
       or sex           is null
       or date_of_birth is null
       or occupation    is null
       or village_area  is null
       or district      is null
    ) stored;

comment on column public.clients.profile_incomplete is
  'True while any required personal detail is still missing. Derived, so it clears itself the moment the Secretary completes the record. Drives the "Incomplete profile" indicator and blocks a new loan.';

create index clients_profile_incomplete_idx on public.clients (profile_incomplete)
  where profile_incomplete;

-- ---------------------------------------------------------------------------
-- 4. What is missing, named
--
-- So the Secretary is told which fields to collect rather than being left to
-- compare the form against the record.
-- ---------------------------------------------------------------------------

create or replace function public.client_missing_details(p_client_id uuid)
returns text[]
language sql
stable
security invoker
set search_path = ''
as $$
  select pg_catalog.array_remove(array[
    case when c.phone         is null then 'phone'         end,
    case when c.sex           is null then 'sex'           end,
    case when c.date_of_birth is null then 'dateOfBirth'   end,
    case when c.occupation    is null then 'occupation'    end,
    case when c.village_area  is null then 'villageArea'   end,
    case when c.district      is null then 'district'      end
  ], null)
  from public.clients c
  where c.id = p_client_id;
$$;

comment on function public.client_missing_details(uuid) is
  'The required personal details this client is still missing, as camelCase field names the client form uses. Empty array when the profile is complete.';

revoke all on function public.client_missing_details(uuid) from public, anon, authenticated;
grant execute on function public.client_missing_details(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. The flag cannot be set by an ordinary caller, or changed once set
--
-- Follows the `app.linking_client_auth` precedent already on this table: the
-- one function permitted to create a legacy client announces itself through a
-- transaction-local setting, and nothing else can.
--
-- Without this, `imported_from_legacy = true` on a new INSERT would be a way
-- to register a client today with no phone number and no district — which is
-- precisely the requirement the Owner asked to keep.
-- ---------------------------------------------------------------------------

create or replace function public.clients_guard_legacy_provenance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_importing boolean := coalesce(
    pg_catalog.current_setting('app.legacy_client_import', true), ''
  ) = 'on';
begin
  if tg_op = 'INSERT' then
    if new.imported_from_legacy and not v_importing then
      raise exception
        'A client can only be marked as a legacy import by the legacy import function. Register this client with the full details instead.'
        using errcode = 'P0001';
    end if;
    return new;
  end if;

  -- UPDATE. Provenance is history: completing the profile is expected and
  -- welcome, but the record of where the client came from does not move.
  if new.imported_from_legacy is distinct from old.imported_from_legacy then
    raise exception 'Whether a client came from the legacy register is history and cannot be changed.'
      using errcode = 'P0001';
  end if;

  if new.legacy_source_reference is distinct from old.legacy_source_reference then
    raise exception 'A legacy source reference is written once, by the import.'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

comment on function public.clients_guard_legacy_provenance() is
  'BEFORE INSERT/UPDATE on clients: imported_from_legacy may only be set by the legacy import, and never changed afterwards. Binds service_role too.';

-- A trigger function is reached through the trigger, never called directly,
-- so EXECUTE for the Data API roles is privilege nobody needs.
revoke all on function public.clients_guard_legacy_provenance()
  from public, anon, authenticated;

create trigger clients_guard_legacy_provenance
  before insert or update on public.clients
  for each row execute function public.clients_guard_legacy_provenance();

-- ---------------------------------------------------------------------------
-- 6. An incomplete profile takes no NEW loan
--
-- The Owner's instruction: such a client keeps repaying, but is not issued a
-- new loan until the details are there.
--
-- So this guards the *start* of a lending decision — creating an application,
-- submitting it, approving it — and deliberately not `active → cleared`,
-- which is what happens when the borrower finishes paying. Blocking that
-- would stop an imported loan ever closing, which is the opposite of the
-- intent.
--
-- Payments are untouched: nothing in the payment path inserts or advances a
-- loan, so a repayment on an imported loan needs no exemption here.
-- ---------------------------------------------------------------------------

create or replace function public.loans_require_complete_client_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_incomplete boolean;
  v_missing    text[];
  v_name       text;
  v_importing  boolean := coalesce(
    pg_catalog.current_setting('app.legacy_loan_import', true), ''
  ) = 'on';
begin
  -- The import writes the loans that predate the system; those borrowers are
  -- exactly the ones whose profiles are incomplete, and refusing them here
  -- would refuse the cutover itself.
  if v_importing then
    return new;
  end if;

  if tg_op = 'UPDATE'
     and not (
          (old.status = 'draft'            and new.status = 'pending_approval')
       or (old.status = 'pending_approval' and new.status = 'approved')
       or (old.status = 'approved'         and new.status = 'active')
     ) then
    return new;
  end if;

  select c.profile_incomplete, c.full_name, public.client_missing_details(c.id)
    into v_incomplete, v_name, v_missing
  from public.clients c
  where c.id = new.client_id;

  if coalesce(v_incomplete, false) then
    raise exception
      '% has an incomplete profile, so a new loan cannot be issued. Missing: %. Complete the client profile first; repayments on existing loans are unaffected.',
      v_name, pg_catalog.array_to_string(v_missing, ', ')
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

comment on function public.loans_require_complete_client_profile() is
  'BEFORE INSERT/UPDATE on loans: a client whose required personal details are still missing takes no new loan. Repayment and closure of an existing loan are unaffected; the legacy import announces itself and is exempt.';

-- A trigger function is reached through the trigger, never called directly,
-- so EXECUTE for the Data API roles is privilege nobody needs.
revoke all on function public.loans_require_complete_client_profile()
  from public, anon, authenticated;

create trigger loans_require_complete_client_profile
  before insert or update on public.loans
  for each row execute function public.loans_require_complete_client_profile();

-- ---------------------------------------------------------------------------
-- 7. The register of incomplete profiles
--
-- `security_invoker`, like every view in this schema, so it discloses exactly
-- what the caller could already read from `clients`.
-- ---------------------------------------------------------------------------

create view public.client_incomplete_profiles
with (security_invoker = true)
as
select
  c.id                              as client_id,
  c.client_number,
  c.full_name,
  c.imported_from_legacy,
  c.legacy_source_reference,
  c.registered_at,
  public.client_missing_details(c.id) as missing_details,
  exists (
    select 1 from public.loans l
    where l.client_id = c.id and l.status = 'active'
  )                                 as has_active_loan
from public.clients c
where c.profile_incomplete
  and c.status <> 'archived';

comment on view public.client_incomplete_profiles is
  'Clients still missing a required personal detail, with which details are missing and whether they are currently repaying. The Secretary works from this list.';

-- Revoke first, then grant exactly what is wanted. A `create view` leaves the
-- database's default privileges in place, so granting select without revoking
-- first leaves whatever PUBLIC already held — which on this database included
-- DELETE for anon. The convention every other view here follows.
revoke all on public.client_incomplete_profiles from public, anon, authenticated;
grant select on public.client_incomplete_profiles to authenticated;

do $$
begin
  raise notice
    'Legacy client allowance installed. Six personal details may be absent ONLY on a client marked imported_from_legacy, which only the import function can set; every counter registration still requires all six. profile_incomplete drives the indicator and refuses a new loan while it is true, and repayments are unaffected.';
end;
$$;

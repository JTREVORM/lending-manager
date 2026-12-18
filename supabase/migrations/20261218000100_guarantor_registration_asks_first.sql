-- ===========================================================================
-- 20261218000100 — the guarantor counter asks before it registers twice
--
-- ## What went wrong in production
--
-- On 17 December a Secretary/Treasurer registered a guarantor, attached a
-- photograph to the form, and was told:
--
--     "… is registered, but: That file could not be saved. Please try again."
--
-- They tried again fifty-one minutes later, and the register now holds that
-- person twice.
--
-- Both halves of that are application defects and both are fixed in the
-- application, not here:
--
--   * `guarantors:documents` is a Manager capability, deliberately and on
--     record (20261003000100, reaffirmed by 20261203000100 when this role
--     gained `guarantors:create`). The registration form offered the file
--     input to every holder of `guarantors:create` regardless, so the counter
--     chose a photograph the storage policy was always going to refuse. The
--     field is now gated on the capability.
--
--   * There was no way to attach a guarantor photograph to a record that
--     already existed — the form rendered the input only while creating, and
--     the guarantor's own page offered nothing. So "try again" could only mean
--     "submit the form again", which is a second registration.
--     `replaceGuarantorPhotoAction` is the retry that was missing.
--
-- This migration is the third part: the question that would have stopped the
-- second registration from being made at all.
--
-- ## Why this is the clients' mechanism again, not a new one
--
-- `find_possible_duplicate_clients()` and `client_duplicate_candidates()`
-- (20261213000600, F6) already answer exactly this question for borrowers, and
-- they were written because the client register had collected the same kind of
-- pair for the same kind of reason. Guarantor registration was simply the one
-- counter flow that never asked. So the two functions below are the clients'
-- functions with `clients` replaced by `guarantors`: the same similarity
-- threshold, the same ranking, the same refusal to act.
--
--   NIN match      1.0   identity
--   phone match    0.9   strong, not conclusive — a household shares a handset
--   name           the trigram similarity, flagged at 0.45
--
-- The two score columns are `numeric` where the clients' are `real`. Not a
-- disagreement about precision: `tests/integration/migrations.test.ts` refuses
-- a floating-point type anywhere in a migration, on the grounds that money must
-- never be stored in one, and these columns are not money but the check cannot
-- tell. `numeric` costs nothing here — the values are compared, not summed —
-- and is honest about what the rule asks for. Do not "restore" `real` to match
-- 20261213000600; that is the older file passing the check by accident.
--
-- `extensions.pg_trgm` and the trigram index on `lower(full_name)` have existed
-- on `guarantors` since 20261003000300 (`guarantors_full_name_trgm_idx`), where
-- they were installed to serve the directory search. Nothing new is needed to
-- compare two names; what was missing is anything that asks.
--
-- ## A question, not a wall
--
-- Deliberately no unique constraint. Two brothers of the same name sharing one
-- handset is ordinary here, and `clients` records the same decision by not
-- making a telephone number unique either. The counter is shown what matched,
-- ticks to say these are different people, and submits again — and the tick is
-- recorded in the audit trail by the row it produces, not by this layer.
--
-- ## Existing records
--
-- Nothing here reads, writes, moves or removes a guarantor. The pair already in
-- the register stays exactly as it is; `guarantor_duplicate_candidates()` is
-- what names it, so somebody with the authority to decide can decide. Forward
-- only: no historical migration is edited.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Whether this person is already on record
-- ---------------------------------------------------------------------------

create or replace function public.find_possible_duplicate_guarantors(
  p_full_name             text,
  p_phone                 text default null,
  p_nin                   text default null,
  p_exclude_guarantor_id  uuid default null
)
returns table (
  guarantor_id    uuid,
  full_name       text,
  phone           text,
  match_reason    text,
  name_similarity numeric,
  score           numeric
)
language sql
stable
security definer
set search_path = ''
as $$
  with asked as (
    select pg_catalog.lower(pg_catalog.btrim(coalesce(p_full_name, ''))) as name,
           nullif(pg_catalog.btrim(coalesce(p_phone, '')), '') as phone,
           nullif(pg_catalog.btrim(coalesce(p_nin, '')), '')   as nin
  ),
  candidate as (
    select g.id,
           g.full_name,
           g.phone,
           -- A NIN match is read through `guarantor_identities`, which the
           -- caller may not be able to read for themselves. That is the point
           -- of `security definer` here: the function answers "yes, somebody
           -- holds this number" without ever returning the number, so a
           -- Secretary/Treasurer who cannot see a NIN is still warned off
           -- registering its owner a second time.
           a.nin is not null
             and exists (
               select 1 from public.guarantor_identities i
               where i.guarantor_id = g.id and i.nin = a.nin
             ) as nin_match,
           a.phone is not null
             and coalesce(
                   g.phone = a.phone or g.alternative_phone = a.phone, false
                 ) as phone_match,
           case when a.name = '' then 0::numeric
                else extensions.similarity(pg_catalog.lower(g.full_name), a.name)::numeric
           end as name_similarity
    from public.guarantors g
    cross join asked a
    where g.archived_at is null
      and g.id is distinct from p_exclude_guarantor_id
  )
  select id,
         full_name,
         phone,
         case when nin_match then 'nin'
              when phone_match then 'phone'
              else 'name'
         end,
         name_similarity,
         case when nin_match then 1.0::numeric
              when phone_match then 0.9::numeric
              else name_similarity
         end
  from candidate
  where (
          nin_match
          or phone_match
          or name_similarity >= public.client_name_similarity_threshold()
        )
    and (select public.user_has_permission('guarantors:view'))
  order by 6 desc, 2
$$;

comment on function public.find_possible_duplicate_guarantors(text, text, text, uuid) is
  'Whether the register already holds the guarantor about to be registered: by National Identification Number, by telephone number, or by a name close enough to theirs. The guarantor counterpart of find_possible_duplicate_clients (F6, 20261213000600), on the same threshold and the same ranking. Reports; never acts, and never refuses a registration. Returns nothing to a caller without guarantors:view. The NIN comparison is made under security definer so that a caller who may not read a NIN is still warned off duplicating its owner; no number is returned. p_exclude_guarantor_id leaves a record out, so the same question can be asked while editing.';

revoke all on function public.find_possible_duplicate_guarantors(text, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.find_possible_duplicate_guarantors(text, text, text, uuid)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 2. The same comparison across the whole register
--
-- The pair already in the register was not caught by a registration check,
-- because there was none when it was made. This is the worklist for clearing
-- it.
-- ---------------------------------------------------------------------------

create or replace function public.guarantor_duplicate_candidates()
returns table (
  left_guarantor_id  uuid,
  left_full_name     text,
  left_phone         text,
  left_registered_at timestamptz,
  right_guarantor_id uuid,
  right_full_name    text,
  right_phone        text,
  right_registered_at timestamptz,
  shares_nin         boolean,
  shares_phone       boolean,
  name_similarity    numeric,
  score              numeric
)
language sql
stable
security definer
set search_path = ''
as $$
  with live as (
    select g.id, g.full_name, g.phone, g.alternative_phone, g.created_at
    from public.guarantors g
    where g.archived_at is null
  ),
  pair as (
    -- `<` on `created_at, id` rather than on the id alone: a guarantor has no
    -- reference number to order by, and registration order is what makes "the
    -- first one, and the one made after it" readable.
    select a.id as left_id, a.full_name as left_name, a.phone as left_phone,
           a.created_at as left_at,
           b.id as right_id, b.full_name as right_name, b.phone as right_phone,
           b.created_at as right_at,
           exists (
             select 1
             from public.guarantor_identities ia
             join public.guarantor_identities ib on ib.nin = ia.nin
             where ia.guarantor_id = a.id
               and ib.guarantor_id = b.id
               and ia.nin is not null
           ) as shares_nin,
           coalesce(
             a.phone = b.phone
             or a.phone = b.alternative_phone
             or a.alternative_phone = b.phone
             or a.alternative_phone = b.alternative_phone,
             false
           ) as shares_phone,
           extensions.similarity(
             pg_catalog.lower(a.full_name), pg_catalog.lower(b.full_name)
           )::numeric as name_similarity
    from live a
    join live b on (b.created_at, b.id) > (a.created_at, a.id)
  )
  select left_id, left_name, left_phone, left_at,
         right_id, right_name, right_phone, right_at,
         shares_nin, shares_phone, name_similarity,
         case when shares_nin then 1.0::numeric
              when shares_phone then 0.9::numeric
              else name_similarity
         end
  from pair
  where (
          shares_nin
          or shares_phone
          or name_similarity >= public.client_name_similarity_threshold()
        )
    and (select public.user_has_permission('guarantors:view'))
  order by 12 desc, 4, 8
$$;

comment on function public.guarantor_duplicate_candidates() is
  'Every pair of live guarantor records the duplicate comparison would flag, listed once, oldest first. The worklist for the duplicates already in the register, including the pair registered on 17 December when a photograph failure was read as a registration failure. Reports; never acts. Returns nothing to a caller without guarantors:view.';

revoke all on function public.guarantor_duplicate_candidates()
  from public, anon, authenticated;
grant execute on function public.guarantor_duplicate_candidates() to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Say out loud what this migration claims to have done
--
-- A registration check that silently failed to install would leave the counter
-- registering duplicates with a migration in the history saying otherwise.
-- ---------------------------------------------------------------------------

do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'find_possible_duplicate_guarantors'
  ) then
    raise exception 'find_possible_duplicate_guarantors() was not created.';
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'guarantor_duplicate_candidates'
  ) then
    raise exception 'guarantor_duplicate_candidates() was not created.';
  end if;

  -- The guarantor capabilities this release relies on, exactly as they stood
  -- before it. Nothing here widens one, and a release that had quietly handed
  -- the counter `guarantors:documents` would be papering over the defect
  -- rather than fixing it.
  if exists (
    select 1 from public.role_permissions
    where role_key = 'secretary_treasurer'
      and permission_key in ('guarantors:documents', 'guarantors:view_nin')
  ) then
    raise exception
      'The Secretary/Treasurer must not hold guarantors:documents or guarantors:view_nin.';
  end if;

  if not exists (
    select 1 from public.role_permissions
    where role_key = 'manager' and permission_key = 'guarantors:documents'
  ) then
    raise exception 'The Manager must still hold guarantors:documents.';
  end if;
end $$;

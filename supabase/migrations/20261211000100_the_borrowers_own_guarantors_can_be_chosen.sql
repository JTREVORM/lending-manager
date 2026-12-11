-- ===========================================================================
-- The borrower's own registered guarantors can be chosen on their loan
--
-- ## The defect this closes
--
-- A guarantor in this business is a person in `public.guarantors`, associated
-- with a borrower through `public.client_guarantors`. That is what the client
-- profile shows under "Guarantors", and it is what staff register when a
-- borrower brings somebody who vouches for them.
--
-- The loan application offered two ways to name a guarantor and neither of
-- them was that one:
--
--   * `public.guarantor_candidates` searches `public.clients` — another
--     *borrower* standing for this one, and
--   * the external-guarantor form, which registers a brand new person.
--
-- So the one person a staff member was actually looking for — the guarantor
-- already on the borrower's profile — could not be selected anywhere on the
-- application. On LN260001 that is exactly what happened: the officer could
-- not find Tendo Sofia in the picker, registered her on the client's profile
-- instead, and the loan reached `pending_approval` with no guarantor at all,
-- where `validate_loan_for_approval` now refuses it for
-- `insufficient_guarantors`.
--
-- This is the missing half of the picker: the borrower's registered
-- guarantors, each with the reasons they may not stand, in the same shape and
-- on the same terms as `guarantor_candidates`.
--
-- ## Why this is advice and not enforcement
--
-- For the same reason `guarantor_candidates` is. The rules below are copied
-- from `loan_guarantors_check_eligibility`, which refuses the write, and
-- `validate_loan_for_approval`, which refuses the approval; both are
-- re-evaluated at the moment that matters. A screen that hid an ineligible
-- person would send a staff member looking for somebody whose record is right
-- in front of them, so the ineligible are listed with the reason instead.
--
-- `security_invoker` by omission: `language sql stable` with no
-- `security definer`, so a caller sees exactly the guarantors their own
-- policies let them read and nothing is widened by this function existing.
-- ===========================================================================

create or replace function public.registered_guarantor_candidates(
  p_client_id uuid,
  p_loan_id   uuid default null
)
returns table (
  guarantor_id uuid,
  link_id uuid,
  full_name text,
  phone text,
  occupation text,
  location text,
  district text,
  relationship_to_client text,
  has_identification boolean,
  guaranteeing_count integer,
  already_attached boolean,
  eligible boolean,
  reasons text[]
)
language sql
stable
set search_path = ''
as $$
  with settings as (
    select * from public.business_settings where id = 1
  ),
  candidate as (
    select
      g.id,
      cg.id as link_id,
      g.full_name,
      g.phone,
      g.occupation,
      g.location,
      g.district,
      cg.relationship_to_client,
      g.date_of_birth,
      g.archived_at,
      exists (
        select 1 from public.guarantor_identities gi where gi.guarantor_id = g.id
      ) as has_identification,
      (select pg_catalog.count(*)::integer
        from public.loan_guarantors lg
        join public.loans l on l.id = lg.loan_id
        where lg.guarantor_id = g.id and l.status = 'active') as guaranteeing_count,
      (p_loan_id is not null and exists (
        select 1 from public.loan_guarantors lg
        where lg.loan_id = p_loan_id and lg.guarantor_id = g.id
      )) as already_attached
    from public.client_guarantors cg
    join public.guarantors g on g.id = cg.guarantor_id
    where cg.client_id = p_client_id
      and cg.active
  ),
  judged as (
    select
      cand.*,
      (
        -- The order a person would say them in: whether they are already on
        -- this application, then what the business has decided about them,
        -- then what they are already carrying.
        case when cand.already_attached
          then array['already_attached'] else array[]::text[] end
        || case when cand.archived_at is not null
          then array['guarantor_archived'] else array[]::text[] end
        || case when cand.date_of_birth >
                     (public.business_date()
                      - ((select s.guarantor_min_age_years from settings s) || ' years')::interval)
          then array['underage'] else array[]::text[] end
        || case when not cand.has_identification
          then array['no_identification'] else array[]::text[] end
        || case when cand.guaranteeing_count
                     >= (select s.guarantor_max_active_loans from settings s)
          then array['guarantee_limit'] else array[]::text[] end
      ) as reasons
    from candidate cand
  )
  select
    j.id, j.link_id, j.full_name, j.phone, j.occupation, j.location, j.district,
    j.relationship_to_client, j.has_identification, j.guaranteeing_count,
    j.already_attached,
    pg_catalog.cardinality(j.reasons) = 0 as eligible,
    j.reasons
  from judged j
  order by (pg_catalog.cardinality(j.reasons) = 0) desc, j.full_name;
$$;

comment on function public.registered_guarantor_candidates(uuid, uuid) is
  'The guarantors already registered against a borrower in client_guarantors, each with the reasons they may not stand for this loan. Advice for the application screen; loan_guarantors_check_eligibility and validate_loan_for_approval remain the enforcement.';

revoke all on function public.registered_guarantor_candidates(uuid, uuid) from public, anon;
grant execute on function public.registered_guarantor_candidates(uuid, uuid) to authenticated;

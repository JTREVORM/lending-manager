-- ===========================================================================
-- 20261218000200 — a guarantor's identification can be recorded by whoever
--                  may register the guarantor
--
-- ## The defect, as production records it
--
-- LN260050 has sat at `pending_approval` since 18 December refused for
-- `guarantor_incomplete`. The guarantor on it is complete in every respect but
-- one: no row in `guarantor_identities`. The audit trail says why.
--
--   17 Dec 19:14  Secretary/Treasurer  guarantor.created    Mugabi Topher
--   17 Dec 19:29  Secretary/Treasurer  loan.created / loan.submitted  LN260050
--   17 Dec 19:32  Secretary/Treasurer  guarantor.updated    Mugabi Topher
--   17 Dec 20:05  Secretary/Treasurer  guarantor.created    Mugabi Topher  (again)
--   18 Dec 12:18  Manager              guarantor.identity_recorded  (on the second)
--   18 Dec 12:20  Manager              guarantor.unlinked  reason "Repeated"
--
-- Between 19:32 and 20:05 an officer tried to add a National Identification
-- Number to a guarantor who had none, was told the record had been saved, and
-- then registered the person a second time. Both halves of that are this
-- schema's doing:
--
--   * `guarantors:view_nin` is a Manager capability. The registration screen
--     renders the identification field only to a holder of it, so a
--     Secretary/Treasurer — who holds `guarantors:create` and
--     `guarantors:update`, and who takes applications at the counter — has
--     never been offered the field at all, on registration or on edit.
--
--   * The `update` policy below required `guarantors:view_nin` as well as
--     `guarantors:update`, so even a hand-made request from that officer could
--     not have recorded one.
--
-- An approval is then refused for the number nobody at the counter could ever
-- record, and the only control on screen that mentions identification is the
-- registration form — so "try again" means registering the person twice. That
-- is the same shape as the photograph defect 20261218000100 was written for,
-- one field along.
--
-- ## What changes, and what deliberately does not
--
-- Recording a number is separated from reading one.
--
--   * `insert` already asks for `guarantors:create` alone. Unchanged — and it
--     is the precedent this migration follows rather than invents.
--   * `update` now asks for `guarantors:update` alone, so a number already on
--     file can be corrected or supplied by the same officer who may correct the
--     rest of the record. On its own that is not enough -- PostgreSQL reads the
--     SELECT policy too on any update that names a row -- so the write itself
--     goes through `record_guarantor_identification`, below.
--   * `select` still asks for `guarantors:view_nin`, unchanged. A
--     Secretary/Treasurer may write a number down and may not read one back.
--
-- That is deliberate and it is the whole of the design: a National
-- Identification Number is copied off a card in front of the officer, and
-- disclosure is the thing this schema restricts. Nothing here widens who may
-- see one. `guarantors_full_nin_view`, `guarantor_identities_select_...` and
-- every read path are untouched.
--
-- The application does the other half: the field is offered to whoever may
-- register or update a guarantor, blank means "leave what is there alone"
-- rather than "erase it", and the value is never read back to somebody who may
-- not see it.
--
-- ## Existing records
--
-- Nothing is read, written, moved or removed here. The two guarantor records
-- for one person stay exactly as they are; they are collapsed by
-- `merge_guarantor_records` in 20261218000300, which is a decision for
-- somebody holding the capability to take.
-- ===========================================================================

alter policy guarantor_identities_update_with_permission
  on public.guarantor_identities
  using ((select public.user_has_permission('guarantors:update')))
  with check ((select public.user_has_permission('guarantors:update')));

-- ---------------------------------------------------------------------------
-- Recording a number without being able to read one
--
-- The policy above is necessary and is not sufficient, which is worth stating
-- plainly because it was the first attempt at this fix and it does not work on
-- its own.
--
-- PostgreSQL applies the SELECT policy to an UPDATE whose statement reads a
-- column -- a `where guarantor_id = ...`, or an `on conflict do update`. The
-- SELECT policy here asks for `guarantors:view_nin` and deliberately still
-- does. So an officer holding `guarantors:update` and not `guarantors:view_nin`
-- finds the row invisible: a plain update reports zero rows and an upsert is
-- refused outright with 42501. Exactly the silence that produced the second
-- record in the first place.
--
-- Relaxing the SELECT policy would fix the write by widening the read, which
-- is the one thing this schema holds back. So the write is done by a function
-- instead. It requires `guarantors:update`, writes the number, and returns
-- nothing: a caller who could not read a number before cannot read one after,
-- and the audit trigger on the table records `guarantor.identity_recorded`
-- against the officer either way.
-- ---------------------------------------------------------------------------

create or replace function public.record_guarantor_identification(
  p_guarantor_id uuid,
  p_nin          text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nin text := pg_catalog.upper(pg_catalog.btrim(coalesce(p_nin, '')));
begin
  perform public.require_business_identity();

  if not (select public.user_has_permission('guarantors:update')) then
    raise exception
      'Recording a guarantor''s National Identification Number requires the guarantors:update capability.'
      using errcode = '42501';
  end if;

  if p_guarantor_id is null then
    raise exception 'Name the guarantor whose number this is.' using errcode = 'P0001';
  end if;

  -- Blank means "leave what is on file alone". An officer who cannot read the
  -- number must not erase it by saving a form with an empty field, and this is
  -- the layer that guarantees it rather than the form.
  if v_nin = '' then
    return;
  end if;

  if not exists (select 1 from public.guarantors g where g.id = p_guarantor_id) then
    raise exception 'No such guarantor.' using errcode = 'P0001';
  end if;

  insert into public.guarantor_identities (guarantor_id, nin)
  values (p_guarantor_id, v_nin)
  on conflict (guarantor_id) do update set nin = excluded.nin;
end;
$$;

comment on function public.record_guarantor_identification(uuid, text) is
  'Records or corrects a guarantor''s National Identification Number for a holder of guarantors:update, without disclosing what was there before. A blank number leaves the record alone rather than erasing it. Reading a number back is still guarantors:view_nin.';

revoke all on function public.record_guarantor_identification(uuid, text)
  from public, anon, authenticated;
grant execute on function public.record_guarantor_identification(uuid, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Whether a number is on file, for somebody who may not read it
--
-- `registered_guarantor_candidates` already answers this for a loan's picker,
-- by the same means and for the same reason. This is the one-record form of
-- the same question, because the edit form has to be able to say "there is a
-- number and you cannot see it" rather than showing a blank field that reads
-- as "there is none" — which is the sentence that gets a person registered
-- twice.
--
-- It answers yes or no and never the number. `security definer` is what makes
-- that possible: the caller cannot select from `guarantor_identities` at all,
-- and after this function still cannot.
-- ---------------------------------------------------------------------------

create or replace function public.guarantor_has_identification(p_guarantor_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_business_identity();

  if (select auth.uid()) is not null
     and not (select public.user_has_permission('guarantors:view')) then
    raise exception 'Not authorized to read the guarantor register.'
      using errcode = '42501';
  end if;

  return exists (
    select 1 from public.guarantor_identities i
     where i.guarantor_id = p_guarantor_id
  );
end;
$$;

comment on function public.guarantor_has_identification(uuid) is
  'Whether a guarantor has a National Identification Number on file, without disclosing it. For the screens that must tell an officer who may record a number but not read one that there is already one there. Needs guarantors:view.';

revoke all on function public.guarantor_has_identification(uuid)
  from public, anon, authenticated;
grant execute on function public.guarantor_has_identification(uuid) to authenticated;

comment on table public.guarantor_identities is
  'A guarantor''s National Identification Number, held apart from the rest of the record so that reading one is a separate capability from holding one. Written by whoever may register (insert) or update (update) a guarantor, so the counter can copy a number off the card in front of it; read only with guarantors:view_nin. An approval is refused where a guarantor has no row here -- see validate_loan_for_approval_internal, guarantor_incomplete.';

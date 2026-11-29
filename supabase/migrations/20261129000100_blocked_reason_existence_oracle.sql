-- ===========================================================================
-- benefit_payment_blocked_reason stops confirming which claim ids exist
--
-- The function answered an unauthorized caller two different ways:
--
--   'No such benefit claim.'      -- the id matches no row
--   'That claim cannot be read.'  -- the id matches a row you may not read
--
-- Which is an existence oracle. Anyone who can call the RPC could sort claim
-- ids into real and not-real without being allowed to read any of them. The
-- practical exposure is small — a benefit claim id is a version-4 UUID, so
-- there is nothing to enumerate and an attacker has to be holding the id
-- already — but "small" is a judgement about how hard it is to reach the
-- defect, not a reason for the defect to exist, and the fix costs one branch.
--
-- Now the two answers are the same sentence unless the caller is trusted
-- enough to be told the difference:
--
--   * a caller holding `benefits:view`, and the internal no-JWT path, still
--     get 'No such benefit claim.', because for them it is a useful
--     diagnostic and they are allowed to know;
--   * everyone else gets 'That claim cannot be read.' either way, which is
--     true in both cases: an id that names nothing cannot be read either.
--
-- A member reading their own claim is unaffected — ownership is established
-- from the row, so a claim that exists and belongs to them still returns its
-- real blocking reason.
--
-- Nothing else in the function changes. The authorization test, the policy
-- gate and the bereavement loan check are reproduced here unaltered because
-- `create or replace function` replaces the whole body; the only edit is the
-- `not found` branch.
--
-- Forward-only. No historical migration is touched: 20261028000750 created
-- this function and keeps its original text.
-- ===========================================================================

create or replace function public.benefit_payment_blocked_reason(p_claim_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_claim public.benefit_claims;
  v_activity text;
  v_outstanding bigint;
  v_loan_count integer;
  v_loans text;
begin
  select * into v_claim from public.benefit_claims where id = p_claim_id;

  if not found then
    -- The existence oracle, closed. Same sentence as the refusal below for
    -- any caller who is not already allowed to read claims.
    if (select auth.uid()) is null
       or (select public.user_has_permission('benefits:view')) then
      return 'No such benefit claim.';
    end if;
    return 'That claim cannot be read.';
  end if;

  if auth.uid() is not null and not (
    (public.user_has_permission('benefits:view') and public.user_can_see_branch(v_claim.branch_id))
    or exists (select 1 from public.clients c where c.id = v_claim.client_id
      and c.profile_id = public.current_profile_id())
  ) then
    return 'That claim cannot be read.';
  end if;

  v_activity := case v_claim.claim_type
                  when 'medical'            then 'medical_benefit'
                  when 'family_condolence'  then 'condolence_benefit'
                  when 'member_bereavement' then 'bereavement_benefit'
                end;

  if not public.membership_policy_allows(v_claim.policy_version_id, v_activity) then
    return coalesce(
      public.benefit_blocked_reason(v_claim.policy_version_id, v_claim.claim_type),
      pg_catalog.format(
        'This benefit is not open under policy version %s.', v_claim.policy_version));
  end if;

  if v_claim.claim_type = 'member_bereavement' then
    select
      coalesce(pg_catalog.sum(
        o.contractual_outstanding + o.penalty_outstanding), 0)::bigint,
      pg_catalog.count(*)::integer,
      pg_catalog.string_agg(
        o.loan_number || ' (' || o.status || ')', ', ' order by o.loan_number)
      into v_outstanding, v_loan_count, v_loans
    from public.client_outstanding_loans(v_claim.client_id) o;

    if v_loan_count > 0 then
      return pg_catalog.format(
        'This member has %s outstanding loan(s) — %s — with %s shillings owed. The bereavement benefit is not released until the loan is fully cleared, and a repayment reversed since the approval reopens that debt.',
        v_loan_count, v_loans, v_outstanding);
    end if;
  end if;

  return null;
end;
$$;

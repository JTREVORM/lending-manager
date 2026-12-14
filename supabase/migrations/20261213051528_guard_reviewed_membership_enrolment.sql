-- Protect the enrolment transaction and bind a browser confirmation to the
-- policy and fee the officer reviewed. Existing financial rows stay in place.
begin;

drop function public.enrol_member(uuid, text, text, text, text, uuid, text, uuid, uuid, bigint, text, uuid, text);

create or replace function public.enrol_member(
  p_client_id uuid,
  p_payment_method text,
  p_fee_reference text,
  p_consent_method text,
  p_signature_name text,
  p_fee_idempotency_key uuid,
  p_signature_path text default null,
  p_witness_profile_id uuid default null,
  p_challenge_id uuid default null,
  p_initial_deposit bigint default null,
  p_deposit_reference text default null,
  p_deposit_idempotency_key uuid default null,
  p_notes text default null,
  p_reviewed_policy_id uuid default null,
  p_reviewed_registration_fee bigint default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_membership_id uuid;
  v_policy        public.membership_policy_versions;
  v_policy_id     uuid;
  v_fee           public.membership_fee_receipts;
  v_deposit       public.savings_transactions;
  v_deposit_amount bigint := nullif(p_initial_deposit, 0);
  v_role          text := coalesce(nullif(pg_catalog.current_setting('role', true), 'none'), session_user::text);
  v_trusted       boolean;
  v_has_review    boolean := p_reviewed_policy_id is not null and p_reviewed_registration_fee is not null;
  v_client        public.clients;
  v_actor         uuid;
  v_account_id    uuid;
begin
  v_actor := public.current_profile_id();
  -- Owner-run SQL maintenance and service-role jobs have no officer session.
  -- An authenticated Data API request still needs an active officer and a quote.
  v_trusted := auth.uid() is null and (
    v_role = 'service_role' or (v_role = session_user and session_user = current_user)
  );

  if not v_trusted and
     (v_actor is null or not public.user_has_permission('membership:create')) then
    raise exception 'Enrolling a member requires the membership:create capability.'
      using errcode = '42501';
  end if;

  -- Serialize enrolments for this client, and hold eligibility and branch
  -- stable until posting commits. Missing and out-of-scope clients share a refusal.
  -- Other workflows can still take the key-share lock required by foreign
  -- keys when writing a journal or receipt for this client.
  select * into v_client from public.clients where id = p_client_id for no key update;

  if not found or not public.user_can_see_branch(v_client.branch_id) then
    raise exception 'Choose a client from your enrolment register.' using errcode = '42501';
  end if;

  if v_client.status <> 'active' then
    raise exception 'Only active clients can be enrolled as members.' using errcode = 'P0001';
  end if;

  if not v_has_review and
     (not v_trusted or p_reviewed_policy_id is not null or p_reviewed_registration_fee is not null) then
    raise exception 'Reload the enrolment form and review the current membership policy and amounts before confirming.'
      using errcode = 'MP001';
  end if;

  if p_fee_idempotency_key is null then
    raise exception 'Enrolment requires a submission key.' using errcode = 'P0001';
  end if;

  if v_deposit_amount < 0 then
    raise exception 'A first savings deposit must be positive.' using errcode = 'P0001';
  end if;

  if v_deposit_amount is not null and
     (p_deposit_idempotency_key is null or p_deposit_idempotency_key = p_fee_idempotency_key) then
    raise exception 'An initial deposit requires its own submission key.' using errcode = 'P0001';
  end if;

  -- Use the same fee lock as record_membership_fee. Replays return only to the
  -- original officer, for the same client and branch and the same collection.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('membership_fee_key:' || p_fee_idempotency_key::text)
  );

  select * into v_fee from public.membership_fee_receipts
  where idempotency_key = p_fee_idempotency_key;

  if found then
    if v_fee.client_id is distinct from p_client_id
       or v_fee.branch_id is distinct from v_client.branch_id
       or v_fee.recorded_by is distinct from v_actor then
      raise exception 'This submission cannot be replayed. Start a new enrolment.'
        using errcode = '42501';
    end if;

    -- The fee key is shared with standalone collection. Only the combined
    -- transaction creates the membership, receipt and verified acceptance
    -- together, with the same database transaction timestamp.
    if not exists (
      select 1
      from public.memberships m
      join public.membership_terms_acceptances a on a.membership_id = m.id
       and a.policy_version_id = v_fee.policy_version_id
       and a.created_at = v_fee.created_at
       and a.verification_status = 'verified'
      where m.id = v_fee.membership_id and m.created_at = v_fee.created_at
    ) then
      raise exception 'This submission key belongs to a separate registration fee. Check the member register.'
        using errcode = 'P0001';
    end if;

    if v_has_review and (v_fee.policy_version_id is distinct from p_reviewed_policy_id
                         or v_fee.amount is distinct from p_reviewed_registration_fee) then
      raise exception 'This enrolment was already recorded with different amounts or terms. Check the member register.'
        using errcode = 'P0001';
    end if;

    select * into v_deposit from public.savings_transactions
    where membership_id = v_fee.membership_id and kind = 'deposit'
      and created_at = v_fee.created_at
    order by (idempotency_key = p_deposit_idempotency_key) desc, id
    limit 1;

    if v_fee.payment_method is distinct from p_payment_method
       or v_fee.external_reference is distinct from nullif(pg_catalog.upper(pg_catalog.btrim(p_fee_reference)), '')
       or v_deposit.amount is distinct from v_deposit_amount
       or (v_deposit_amount is not null and (
         v_deposit.idempotency_key is distinct from p_deposit_idempotency_key
         or v_deposit.payment_method is distinct from p_payment_method
         or v_deposit.external_reference is distinct from nullif(pg_catalog.upper(pg_catalog.btrim(p_deposit_reference)), '')
       )) then
      raise exception 'This enrolment was already recorded with different payment details. Check the member register.'
        using errcode = 'P0001';
    end if;

    return v_fee.membership_id;
  end if;

  if exists (
    select 1 from public.memberships
    where client_id = p_client_id
      and status in ('pending', 'active', 'suspended')
  ) then
    raise exception
      'Client % already holds a live membership.', v_client.client_number
      using errcode = 'P0001';
  end if;

  if v_deposit_amount is not null then
    if nullif(pg_catalog.upper(pg_catalog.btrim(p_fee_reference)), '') =
       nullif(pg_catalog.upper(pg_catalog.btrim(p_deposit_reference)), '') then
      raise exception 'Use a different transaction reference for the savings deposit.'
        using errcode = 'P0001';
    end if;

    -- The savings posting function replays by its key. Reserve that key using
    -- its lock and reject a prior posting, which belongs to a different operation.
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtext('savings_txn_key:' || p_deposit_idempotency_key::text)
    );
    if exists (select 1 from public.savings_transactions where idempotency_key = p_deposit_idempotency_key) then
      raise exception 'The savings deposit submission key has already been used.'
        using errcode = 'P0001';
    end if;
  end if;

  -- A publisher must update the outgoing active policy row before replacing
  -- it. Hold a shared lock through posting, then re-read the in-force id in
  -- case publication finished while this enrolment was waiting for the lock.
  select * into v_policy from public.membership_policy_versions
  where id = public.active_membership_policy_id() for share;

  if v_has_review and
     (v_policy.id is distinct from p_reviewed_policy_id
      or v_policy.id is distinct from public.active_membership_policy_id()
      or v_policy.registration_fee is distinct from p_reviewed_registration_fee) then
    raise exception 'The membership policy in force or its registration fee changed. Reload the enrolment form and review the updated amounts before confirming.'
      using errcode = 'MP001';
  end if;

  -- The provenance trigger verifies the branch and policy again. Use the
  -- fee read under lock, which record_membership_fee checks independently.
  insert into public.memberships (client_id, branch_id, policy_version_id, applied_on, notes)
  values (p_client_id, v_client.branch_id, v_policy.id, public.business_date(),
          nullif(pg_catalog.btrim(coalesce(p_notes, '')), ''))
  returning id, policy_version_id into v_membership_id, v_policy_id;

  perform public.record_membership_fee(
    v_membership_id, v_policy.registration_fee, p_payment_method,
    p_fee_reference, p_fee_idempotency_key, null);

  -- 3. The consent. The acceptance guard verifies the evidence and sets
  --    `verification_status` itself; if it cannot verify, it raises and the
  --    whole enrolment rolls back.
  insert into public.membership_terms_acceptances (
    membership_id, policy_version_id, accepted_at, signature_name,
    consent_method, signature_path, witness_profile_id, challenge_id,
    member_profile_id
  )
  values (
    v_membership_id, v_policy_id, pg_catalog.now(), p_signature_name,
    p_consent_method, p_signature_path, p_witness_profile_id, p_challenge_id,
    case when p_consent_method = 'member_portal' then v_client.profile_id end
  );

  -- 4. Activation, re-checked by the guard on its own account.
  update public.memberships
     set status = 'active'
   where id = v_membership_id;

  -- 5. The savings account, when the savings rules are open. A member
  --    enrolled while they are not is a member with no account yet, which is
  --    the honest state rather than an account nothing may post to.
  if public.membership_policy_allows(v_policy_id, 'savings') then
    v_account_id := public.open_savings_account(v_membership_id);

    -- 6. The first deposit, if the member handed one over with the fee.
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

  return v_membership_id;
end;
$$;

comment on function public.enrol_member(uuid, text, text, text, text, uuid, text, uuid, uuid, bigint, text, uuid, text, uuid, bigint) is
  'Enrols an eligible client within the officer’s branch, under the reviewed policy and fee, in one posting transaction. A retry is scoped to the original officer, client and branch.';

revoke all on function public.enrol_member(uuid, text, text, text, text, uuid, text, uuid, uuid, bigint, text, uuid, text, uuid, bigint)
  from public, anon, authenticated, service_role;
grant execute on function public.enrol_member(uuid, text, text, text, text, uuid, text, uuid, uuid, bigint, text, uuid, text, uuid, bigint)
  to authenticated, service_role;

commit;

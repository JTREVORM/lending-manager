-- Keep the existing RPC signature and grants. Scope the separate fee workflow
-- and its idempotent receipt lookup to the authorized officer and membership.
begin;

create or replace function public.record_membership_fee(
  p_membership_id uuid,
  p_amount bigint,
  p_payment_method text,
  p_external_reference text,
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
  v_channel    public.payment_channels;
  v_membership public.memberships;
  v_client     public.clients;
  v_policy     public.membership_policy_versions;
  v_actor      uuid;
  v_label      text;
  v_reference  text;
  v_receipt_id uuid;
  v_receipt    public.membership_fee_receipts;
  v_role       text := coalesce(nullif(pg_catalog.current_setting('role', true), 'none'), session_user::text);
  v_trusted    boolean;
  v_account    uuid;
  v_income     uuid;
  v_entry_id   uuid;
  v_date       date;
begin
  v_actor := public.current_profile_id();
  v_trusted := auth.uid() is null and (
    v_role = 'service_role' or (v_role = session_user and session_user = current_user)
  );

  if not v_trusted and
     (v_actor is null or not public.user_has_permission('membership:create')) then
    raise exception 'Collecting a registration fee requires the membership:create capability.'
      using errcode = '42501';
  end if;

  if p_idempotency_key is null then
    raise exception 'A registration fee requires a submission key.' using errcode = 'P0001';
  end if;

  -- Take the shared fee-key lock before the membership row, in the same
  -- order as enrol_member. The row also serializes different keys for one fee.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('membership_fee_key:' || p_idempotency_key::text)
  );

  select * into v_membership from public.memberships
   where id = p_membership_id and public.user_can_see_branch(branch_id)
     for update;

  if not found then
    raise exception 'Choose a membership within your branch scope.' using errcode = '42501';
  end if;

  v_reference := nullif(pg_catalog.upper(pg_catalog.btrim(p_external_reference)), '');

  select * into v_receipt from public.membership_fee_receipts
   where idempotency_key = p_idempotency_key;

  if found then
    if v_receipt.membership_id is distinct from v_membership.id
       or v_receipt.branch_id is distinct from v_membership.branch_id
       or v_receipt.recorded_by is distinct from v_actor then
      raise exception 'This registration fee submission cannot be replayed.'
        using errcode = '42501';
    end if;

    if v_receipt.amount is distinct from p_amount
       or v_receipt.payment_method is distinct from p_payment_method
       or v_receipt.external_reference is distinct from v_reference then
      raise exception 'This registration fee was already recorded with different payment details. Check the receipt.'
        using errcode = 'P0001';
    end if;

    return v_receipt.id;
  end if;

  v_label := public.audit_actor_label();

  if v_membership.status not in ('pending', 'active', 'suspended') then
    raise exception
      'Membership % has ended. A registration fee cannot be taken against it.',
      v_membership.membership_number using errcode = 'P0001';
  end if;

  select * into v_client from public.clients where id = v_membership.client_id;

  if not found then
    raise exception 'The client on this membership no longer exists.'
      using errcode = 'P0001';
  end if;

  -- --- The terms ----------------------------------------------------------
  select * into v_policy
  from public.membership_policy_versions
  where id = v_membership.policy_version_id;

  if not public.membership_policy_allows(v_membership.policy_version_id, 'enrolment') then
    raise exception
      'Policy version % does not open enrolment, so no registration fee can be taken under it.',
      v_policy.version using errcode = 'P0001';
  end if;

  -- The published figure, not the caller's. The whole point of versioning the
  -- policy is that this number is not a parameter.
  if p_amount is distinct from v_policy.registration_fee then
    raise exception
      'The registration fee under policy version % is % shillings, not %.',
      v_policy.version, v_policy.registration_fee, coalesce(p_amount, 0)
      using errcode = 'P0001';
  end if;

  -- --- The method and its reference ---------------------------------------
  -- Phase 7, F17. The channel is looked up in the register rather than
  -- compared against four literals, and the refusal names the channels that
  -- are actually configured and active, so an Owner who has just registered
  -- one is not told their own channel is unknown.
  select c.* into v_channel
  from public.payment_channels c
  where c.code = p_payment_method and c.is_active;

  if v_channel.code is null then
    raise exception
      'Payment channel "%" is not configured, or is retired. The channels in use are: %.',
      p_payment_method,
      coalesce((select pg_catalog.string_agg(c.code, ', ' order by c.sort_order, c.code)
                  from public.payment_channels c where c.is_active),
               'none configured')
      using errcode = 'P0001';
  end if;

  -- Phase 7, F17. Whether a channel carries somebody else's reference is a
  -- column on its register row, not a comparison against a literal code, so
  -- a channel registered later states its own answer and neither this
  -- function nor its callers need changing. The refusals name the channel the
  -- operator chose rather than a code.
  if not v_channel.requires_external_reference then
    if v_reference is not null then
      raise exception
        '% payments carry no external reference. The receipt number is the reference.',
        v_channel.name using errcode = 'P0001';
    end if;
  elsif v_reference is null then
    raise exception
      '% payments need the external reference from the network or the bank. It is what makes the line findable when the account is reconciled.',
      v_channel.name using errcode = 'P0001';
  elsif char_length(v_reference) < 4 then
    raise exception
      'That transaction reference is too short to identify a payment.'
      using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.membership_fee_receipts
    where membership_id = v_membership.id and status = 'posted'
  ) then
    raise exception 'A registration fee has already been posted for this membership.'
      using errcode = '23505', constraint = 'membership_fee_receipts_one_posted_per_membership';
  end if;

  -- --- Where the money landed ---------------------------------------------
  v_account := public.branch_cash_account(
    v_membership.branch_id,
    public.payment_method_cash_kind(p_payment_method));

  v_income := public.ledger_account_by_code('4340');
  v_date := public.business_date();

  -- --- The journal, then the receipt --------------------------------------
  --
  -- The id is minted here rather than by the column default, so the journal
  -- can name its source before the source row exists and the receipt can
  -- carry its entry id from the moment it is written. Writing the row first
  -- and updating the entry id back would mean a receipt that is, for an
  -- instant, a document with no accounting behind it — and the guard above
  -- refuses that update anyway, because a receipt is evidence rather than a
  -- working record. `journal_entries.source_id` carries no foreign key
  -- precisely so this ordering is available.
  v_receipt_id := pg_catalog.gen_random_uuid();

  v_entry_id := public.post_journal(
    v_membership.branch_id,
    v_date,
    'Membership registration fee — ' || v_membership.membership_number,
    'membership_fee',
    v_receipt_id,
    null,
    v_membership.client_id,
    pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'account_id', v_account, 'debit', p_amount, 'credit', 0,
        'memo', 'Registration fee received'),
      pg_catalog.jsonb_build_object(
        'account_id', v_income, 'debit', 0, 'credit', p_amount,
        'memo', 'Membership registration fee income')
    ),
    null, v_actor, v_label
  );

  insert into public.membership_fee_receipts (
    id, membership_id, client_id, branch_id, policy_version_id,
    amount, payment_method, receiving_account_id, external_reference,
    idempotency_key, business_date, journal_entry_id,
    recorded_by, recorded_by_label, client_name_at_payment, notes
  )
  values (
    v_receipt_id, p_membership_id, v_membership.client_id, v_membership.branch_id,
    v_membership.policy_version_id,
    p_amount, p_payment_method, v_account, v_reference,
    p_idempotency_key, v_date, v_entry_id,
    v_actor, v_label, v_client.full_name,
    nullif(pg_catalog.btrim(coalesce(p_notes, '')), '')
  );

  return v_receipt_id;
end;
$$;

comment on function public.record_membership_fee(uuid, bigint, text, text, uuid, text) is
  'Posts the governing registration fee within the officer’s branch scope. An identical delivery by the original officer returns the original receipt.';

commit;

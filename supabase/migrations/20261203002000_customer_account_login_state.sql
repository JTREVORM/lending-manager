-- ---------------------------------------------------------------------------
-- Polytos Phase 3 — tell staff whether a provisioned account can actually
-- sign in.
--
-- `client_portal_account_state()`, installed in 20261203001000, answers
-- "does this customer have an account, and what state is it in". It reports
-- everything about the *profile* and nothing about the authentication
-- identity behind it — which is almost always the same thing, because
-- provisioning creates both in one request.
--
-- Almost. Provisioning spans two systems that cannot share a transaction:
-- `public.profiles` in the database, and the account in Supabase Auth. The
-- profile is written first, as the officer, so Row Level Security authorises
-- it and the audit trigger names them; the Auth identity is created second,
-- with the privileged client, because provisioning somebody else's login has
-- no unprivileged equivalent. If the second step fails — Auth unreachable,
-- the request interrupted, the password refused — the officer is left with a
-- customer record that is intact and correct, a profile that is linked to it,
-- and no way to sign in.
--
-- That half-provisioned account is inert rather than dangerous:
-- `current_profile_id()` matches `auth_user_id` against `auth.uid()`, and a
-- NULL `auth_user_id` matches nothing, so the profile resolves to no identity
-- on every path in the system. But it has to be *visible*, because Phase 3 §6
-- requires that a failed provisioning be retryable without registering the
-- customer again. The retry has to know which half is missing, and it may not
-- read `profiles` directly: a Secretary cannot see a customer's profile row,
-- which is correct and stays that way.
--
-- So one boolean is added: `has_login`. True when an Auth identity is linked.
-- The `auth_user_id` itself is still never returned — knowing *that* an
-- account can sign in is a fact about the customer in front of you; the
-- identifier is a credential-adjacent handle with no use at the counter.
--
-- Forward-only, as every migration in this project is: 20261203001000 is
-- already in the development history, so this replaces the function rather
-- than editing the file that created it. A returns-table signature cannot be
-- widened by CREATE OR REPLACE, hence the DROP; nothing depends on the
-- function yet, so there is no dependent object to re-create after it.
-- ---------------------------------------------------------------------------

drop function if exists public.client_portal_account_state(uuid);

create function public.client_portal_account_state(p_client_id uuid)
returns table (
  has_account          boolean,
  has_login            boolean,
  profile_id           uuid,
  phone                text,
  full_name            text,
  status               text,
  must_change_password boolean,
  password_set_at      timestamptz,
  last_sign_in_at      timestamptz,
  created_at           timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- Whoever may open the customer's record may read whether that customer can
  -- sign in. It is a fact about the customer, not about the staff directory.
  if not public.user_has_permission('clients:view') then
    raise exception 'Reading a customer''s record requires the clients:view capability.'
      using errcode = 'P0001';
  end if;

  -- Deliberately a plain read of `clients` through the definer, not a check
  -- against the caller's visible rows: the policy on `clients` already decides
  -- which customers a caller may name, and the application has resolved the
  -- customer through it before calling this. Returning the unlinked shape for
  -- an id the caller cannot see discloses nothing, because it is the same
  -- answer an unprovisioned customer gives.
  return query
  select
    p.id is not null,
    -- Not `p.auth_user_id`: the fact, not the handle.
    p.auth_user_id is not null,
    p.id,
    p.phone,
    p.full_name,
    p.status,
    p.must_change_password,
    p.password_set_at,
    p.last_sign_in_at,
    p.created_at
  from public.clients c
  left join public.profiles p on p.id = c.profile_id
  where c.id = p_client_id;
end;
$$;

comment on function public.client_portal_account_state(uuid) is
  'Polytos Phase 3. Whether a customer has a portal account, whether that account can sign in, and what state it is in, for staff holding clients:view. Returns no credential, no hash and no auth_user_id.';

revoke all on function public.client_portal_account_state(uuid) from public, anon;
grant execute on function public.client_portal_account_state(uuid) to authenticated;

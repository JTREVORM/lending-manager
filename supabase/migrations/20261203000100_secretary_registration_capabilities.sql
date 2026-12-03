-- ===========================================================================
-- Polytos Phase 2 — the counter may take a customer on
--
-- ## What was wrong
--
-- The Secretary/Treasurer could not register a client, register a guarantor,
-- attach a guarantor to a borrower, or enrol a member. Each of those pages
-- guards a capability the role did not hold, so the person who meets customers
-- all day clicked a menu entry and landed back on the dashboard with no
-- message. The client saw it happen in a demonstration.
--
-- It was not a bug. It was a deliberate design decision — recorded in
-- `lib/permissions/permissions.ts` as "registration mints a client number and
-- is a Manager act" — and it was the wrong decision about this business.
--
-- ## Why widening these five is safe
--
-- Registration records who somebody is. It decides nothing about them. Every
-- act that *decides* something stays exactly where it was:
--
--   clients:status, clients:blacklist, clients:archive   unchanged (Owner)
--   clients:link_auth, clients:view_nin                  unchanged
--   clients:remarks_create, clients:documents            unchanged (Manager+)
--   guarantors:release                                   unchanged (Manager+)
--   guarantors:view_nin, guarantors:documents            unchanged (Manager+)
--   membership:manage_status                             unchanged (Manager+)
--   membership:manage_policies                           unchanged (Owner)
--   loans:approve, :disburse, :cancel                    unchanged
--   payments:reverse, savings:reverse                    unchanged
--   capital:*, users:*, audit:view, settings:update      unchanged
--
-- The separation of duties is therefore untouched: this role still prepares and
-- records, and decides nothing.
--
-- ## Why withholding it was not the safe option
--
-- A counter that cannot register a customer is staffed by a Manager's login
-- instead. That is what happens in practice, and a shared Manager login
-- destroys the attribution the restriction existed to protect. The control was
-- costing the thing it was meant to buy.
--
-- ## Existing staff accounts
--
-- Nothing here touches an account. Permissions are held by *roles*;
-- `user_has_permission()` joins `user_roles` to `role_permissions` at call
-- time, so every existing Secretary/Treasurer picks these up on their next
-- request, with no account deleted, recreated or re-invited.
--
-- ## Row Level Security needs no change
--
-- The policies on `clients`, `guarantors`, `client_guarantors` and
-- `memberships` are written against `public.user_has_permission(...)` rather
-- than against role names, so granting the capability moves the data layer
-- with it. That is the system's best design decision and it is what makes this
-- migration small.
--
-- Forward-only. No historical migration is edited.
-- ===========================================================================


-- ---------------------------------------------------------------------------
-- 1. The five existing capabilities the counter was missing
-- ---------------------------------------------------------------------------

insert into public.role_permissions (role_key, permission_key)
values
  -- Take a new customer on. The registration form already renders without the
  -- National Identification Number and document sections for a holder who
  -- lacks those capabilities, so this widens the form by nothing.
  ('secretary_treasurer', 'clients:create'),

  -- Capture the person standing surety, correct their details, and attach them
  -- to the borrower they walked in with. Registering a guarantor and attaching
  -- them is one conversation at the counter; a guarantor attached to nobody is
  -- security on nothing.
  ('secretary_treasurer', 'guarantors:create'),
  ('secretary_treasurer', 'guarantors:update'),
  ('secretary_treasurer', 'guarantors:link'),

  -- Enrol a member, take the registration fee, capture consent.
  -- `record_membership_fee()`, `issue_consent_code()` and
  -- `redeem_consent_code()` all read this one capability, so the whole counter
  -- conversation moves together. It opens no member lending: the membership
  -- policy still gates every member activity and is still the Owner's to
  -- approve.
  ('secretary_treasurer', 'membership:create')
on conflict (role_key, permission_key) do nothing;


-- ---------------------------------------------------------------------------
-- 2. `loans:cancel_draft` — abandoning a draft is not cancelling a loan
--
-- Decision D1. `loans:cancel` carries two different acts under one name:
-- taking back a loan somebody approved, and abandoning a draft nobody has
-- acted on. The first is a commercial reversal and stays the Owner's. The
-- second is how a person undoes their own typing.
--
-- Extending `loans:cancel` to the Secretary/Treasurer would have given them
-- power over approved lending. So the capability splits instead, and the
-- function below is what enforces the split — not this grant list.
-- ---------------------------------------------------------------------------

insert into public.permissions (key, description)
values
  ('loans:cancel_draft',
   'Abandon a loan that is still a draft. Confers no power over a loan that has been submitted, approved or disbursed: cancel_loan() accepts this capability only while the loan is a draft and requires loans:cancel beyond that (decision D1).')
on conflict (key) do update set description = excluded.description;

insert into public.role_permissions (role_key, permission_key)
values
  ('secretary_treasurer', 'loans:cancel_draft'),
  ('manager',             'loans:cancel_draft'),
  ('owner_admin',         'loans:cancel_draft')
on conflict (role_key, permission_key) do nothing;


-- ---------------------------------------------------------------------------
-- 3. `cancel_loan()` learns the difference
--
-- The body is the text established by 20261013000100 with the authorization
-- check replaced. Everything else — the reason requirement, the row lock, the
-- already-cancelled refusal, the status whitelist, `closure_kind = 'withdrawn'`
-- and the transition trigger that stamps `cancelled_at` and `cancelled_by` —
-- is unchanged.
--
-- The signature is deliberately identical. `create or replace function` with a
-- changed parameter list creates an *overload* rather than replacing anything,
-- and every existing two-argument call would keep resolving to the old body.
-- That trap is recorded in 20261013000100 and is not re-entered here.
--
-- Note the order of the two checks: status is established first, because the
-- authorization question depends on it. A draft admits either capability;
-- anything further on admits only `loans:cancel`.
-- ---------------------------------------------------------------------------

create or replace function public.cancel_loan(p_loan_id uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_loan public.loans;
begin
  if p_reason is null or pg_catalog.btrim(p_reason) = '' then
    raise exception 'Cancelling a loan requires a reason.' using errcode = 'P0001';
  end if;

  select * into v_loan from public.loans where id = p_loan_id for update;

  if not found then
    raise exception 'No such loan.' using errcode = 'P0001';
  end if;

  if v_loan.status = 'cancelled' then
    raise exception 'This loan is already cancelled.' using errcode = 'P0001';
  end if;

  if v_loan.status not in ('draft', 'pending_approval', 'approved') then
    raise exception
      'A % loan cannot be cancelled. Money has already been released.', v_loan.status
      using errcode = 'P0001';
  end if;

  -- A draft is the only stage `loans:cancel_draft` reaches. The moment an
  -- application has been submitted, somebody else is waiting on it and
  -- withdrawing it is `loans:cancel`.
  if auth.uid() is not null then
    if v_loan.status = 'draft' then
      if not (public.user_has_permission('loans:cancel')
              or public.user_has_permission('loans:cancel_draft')) then
        raise exception
          'Abandoning a draft application requires the loans:cancel_draft capability.'
          using errcode = 'P0001';
      end if;
    elsif not public.user_has_permission('loans:cancel') then
      raise exception
        'Cancelling an application that has already been submitted requires the loans:cancel capability.'
        using errcode = 'P0001';
    end if;
  end if;

  update public.loans
     set status = 'cancelled',
         closure_kind = 'withdrawn',
         cancellation_reason = pg_catalog.btrim(p_reason)
   where id = p_loan_id;

  return p_loan_id;
end;
$$;

comment on function public.cancel_loan(uuid, text) is
  'Phase 13, extended by Polytos Phase 2 decision D1. Withdraws a loan before disbursement. A draft accepts loans:cancel_draft or loans:cancel; a submitted or approved loan accepts only loans:cancel. Terminal, reasoned, and distinguishable from a refusal by closure_kind.';

revoke all on function public.cancel_loan(uuid, text) from public, anon;
grant execute on function public.cancel_loan(uuid, text) to authenticated;


-- ---------------------------------------------------------------------------
-- 4. Say out loud what this migration claims to have done
--
-- A grant that silently failed to apply would leave the Secretary bounced from
-- the same three screens, with a migration in the history saying otherwise.
-- ---------------------------------------------------------------------------

do $$
declare
  v_missing text;
begin
  select pg_catalog.string_agg(expected.permission_key, ', ' order by expected.permission_key)
    into v_missing
  from (
    values
      ('clients:create'), ('guarantors:create'), ('guarantors:update'),
      ('guarantors:link'), ('membership:create'), ('loans:cancel_draft')
  ) as expected(permission_key)
  where not exists (
    select 1 from public.role_permissions rp
    where rp.role_key = 'secretary_treasurer'
      and rp.permission_key = expected.permission_key
  );

  if v_missing is not null then
    raise exception
      'Phase 2 migration did not grant the Secretary/Treasurer: %', v_missing;
  end if;

  if not exists (
    select 1 from public.role_permissions
    where role_key = 'owner_admin' and permission_key = 'loans:cancel'
  ) then
    raise exception
      'Phase 2 migration appears to have disturbed the Owner''s loans:cancel grant.';
  end if;

  if exists (
    select 1 from public.role_permissions
    where role_key = 'secretary_treasurer'
      and permission_key in (
        'loans:cancel', 'loans:approve', 'loans:disburse',
        'capital:record', 'capital:verify',
        'users:create', 'users:update', 'users:assign_roles',
        'clients:link_auth', 'clients:blacklist',
        'membership:manage_policies', 'settings:update'
      )
  ) then
    raise exception
      'Phase 2 migration granted the Secretary/Treasurer a privileged capability it must not hold.';
  end if;
end $$;

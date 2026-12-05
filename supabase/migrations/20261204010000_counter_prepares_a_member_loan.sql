-- ===========================================================================
-- Polytos Phase 4 — the counter may prepare a member loan application
--
-- Decision D10, on the client's work order §6: *"Ensure the Secretary can ...
-- prepare an eligible member loan application."*
--
-- ## Why this was withheld in Phase 2, and why that reason has now gone
--
-- Phase 2 listed `member_loans:create` among the capabilities the
-- specification requires and deliberately did not grant it. Its reason is
-- recorded in `PROGRESS-TRACKER.md` §3 and is worth quoting, because it is
-- the thing this migration answers rather than overrules:
--
--   "Member lending is Phase 4's module and is closed on any database until
--    Phase 8 activates a membership policy, so granting it now would hand the
--    counter a capability with nothing behind it and no way to test that it is
--    correctly bounded."
--
-- Both halves of that have changed. Phase 4 is the phase that owns the module,
-- and the browser harness now publishes a membership policy version with
-- member lending open — so the bound can be exercised rather than asserted:
-- an ineligible member is refused *in a browser*, with the reason on the
-- screen, which is scenario 22 of the client's §11.
--
-- ## What this grant does not do
--
-- It does not open member lending on a database where the business has not
-- configured it. `assess_member_loan_eligibility()` and
-- `create_member_loan_application()` are not touched by this migration, so
-- every rule they apply still applies: an active membership, the qualifying
-- savings period, the savings-to-loan multiple, the active-loan limit, the
-- permitted cadence and term, and — before any of those — a membership policy
-- version that is active, approved and has answered the five decisions member
-- lending waits on. On a fresh production installation that version is a
-- draft, so this capability resolves to "prepare nothing", which is correct
-- and is Phase 8's to change. Decision D9 records that boundary.
--
-- It does not confer a decision. `member_loans:approve` does not exist as a
-- capability at all — approval of a member loan runs through `loans:approve`,
-- which this role does not hold and which §4 below asserts it still does not.
--
-- ## Row Level Security needs no change
--
-- The policies on `loans` and on the member-loan tables are written against
-- `public.user_has_permission(...)` rather than against role names, so the
-- data layer follows the grant. That is the system's best design decision and
-- it is what makes this migration small.
--
-- ## Existing staff accounts
--
-- Nothing here touches an account. Permissions are held by *roles*;
-- `user_has_permission()` joins `user_roles` to `role_permissions` at call
-- time, so every existing Secretary/Treasurer picks this up on their next
-- request, with no account deleted, recreated or re-invited.
--
-- Forward-only. No historical migration is edited. Version
-- `20261204010000` is the first of Track A's reserved range
-- `20261204010000`–`20261204095959`.
-- ===========================================================================


-- ---------------------------------------------------------------------------
-- 1. The grant
--
-- `on conflict do nothing` rather than an existence test: the capability may
-- already be present on a database somebody granted it to by hand, and this
-- migration's job is to make the state true, not to object to it.
-- ---------------------------------------------------------------------------

insert into public.role_permissions (role_key, permission_key)
values ('secretary_treasurer', 'member_loans:create')
on conflict (role_key, permission_key) do nothing;


-- ---------------------------------------------------------------------------
-- 2. Say what the capability means, now that a second role holds it
--
-- The description is read by the permissions screen and by anybody auditing
-- the matrix. It said what the capability does; it now also says what it
-- stops short of, because that is the question a reader asks the moment the
-- counter holds it.
-- ---------------------------------------------------------------------------

update public.permissions
   set description =
         'Open a member loan application against a member''s savings. Confers no '
      || 'decision: approval runs through loans:approve, and every eligibility rule — '
      || 'active membership, the qualifying savings period, the savings-to-loan '
      || 'multiple, the active-loan limit, the permitted cadence and term, and an '
      || 'active approved membership policy version — is enforced by '
      || 'assess_member_loan_eligibility() and create_member_loan_application() '
      || 'regardless of who holds this (Polytos Phase 4, decision D10).'
 where key = 'member_loans:create';


-- ---------------------------------------------------------------------------
-- 3. Nothing else moves
--
-- Stated as an executable claim rather than left to a reviewer's memory. The
-- Phase 2 migration established this pattern and it caught nothing, which is
-- the point: a grant list is exactly the kind of thing that is wrong once and
-- then trusted for a year.
--
-- ## Why the withheld list is checked for *existence* first
--
-- Because `permission_key in (...)` against `role_permissions` cannot fail on
-- a key that does not exist — it simply never matches, and the assertion
-- passes while checking nothing. The first draft of this migration named
-- `recovery:write_off`, `recovery:approve` and `users:assign_roles`, none of
-- which is a capability in this system: two describe an operation the loan
-- lifecycle does not yet have, and the third is `users:assign_role`
-- singular. All three would have been silently vacuous.
--
-- So the names are validated against `public.permissions` before they are
-- used. A renamed capability now breaks this migration loudly instead of
-- quietly retiring a control.
--
-- **On writing off balances.** The client's §6 withholds it. There is no
-- write-off capability to withhold: no function, capability or screen in this
-- system writes a loan balance off, and `loan_recovery_actions` is append-only
-- by design — the comment in `20261119000100`'s neighbourhood records that an
-- item no longer wanted is *released*, with a date and an actor, rather than
-- erased. Nothing is granted here that could become one, and when a later
-- phase introduces the operation its capability must be added to the list
-- below. Recorded rather than silently satisfied.
-- ---------------------------------------------------------------------------

do $$
declare
  v_withheld text[] := array[
    -- The lending decisions, which the client's §6 names first.
    'loans:approve', 'loans:disburse', 'loans:cancel',
    -- Reversing a financial transaction.
    'payments:reverse', 'savings:reverse',
    -- Deciding and paying a savings withdrawal, which is money leaving.
    'savings:approve_withdrawal', 'savings:post_withdrawal',
    -- The membership policy itself. Phase 8's subject, and the Owner's.
    'membership:manage_policies', 'membership_policy:manage',
    -- Opening the books, and administering people.
    'capital:record', 'capital:verify',
    'users:create', 'users:update', 'users:assign_role',
    'settings:update', 'audit:view'
  ];
  v_unknown text;
  v_held text;
begin
  if not exists (
    select 1 from public.role_permissions
    where role_key = 'secretary_treasurer' and permission_key = 'member_loans:create'
  ) then
    raise exception
      'Phase 4 migration did not grant the Secretary/Treasurer member_loans:create.';
  end if;

  -- Every name below has to be a real capability, or the check that follows
  -- would be checking nothing.
  select pg_catalog.string_agg(candidate, ', ' order by candidate)
    into v_unknown
  from pg_catalog.unnest(v_withheld) as candidate
  where not exists (
    select 1 from public.permissions p where p.key = candidate
  );

  if v_unknown is not null then
    raise exception
      'Phase 4 migration names capabilities that do not exist, so its separation-of-duties check would be vacuous: %',
      v_unknown;
  end if;

  select pg_catalog.string_agg(rp.permission_key, ', ' order by rp.permission_key)
    into v_held
  from public.role_permissions rp
  where rp.role_key = 'secretary_treasurer'
    and rp.permission_key = any (v_withheld);

  if v_held is not null then
    raise exception
      'Phase 4 migration leaves the Secretary/Treasurer holding a capability the client''s work order withholds: %',
      v_held;
  end if;

  -- And the decision capabilities are still where they were. A migration that
  -- widened the counter by narrowing the Owner would satisfy the check above
  -- and be entirely wrong.
  if not exists (
    select 1 from public.role_permissions
    where role_key = 'owner_admin' and permission_key = 'loans:approve'
  ) or not exists (
    select 1 from public.role_permissions
    where role_key = 'owner_admin' and permission_key = 'loans:disburse'
  ) then
    raise exception
      'Phase 4 migration appears to have disturbed the Owner''s lending decision grants.';
  end if;
end $$;

-- ===========================================================================
-- Phase 7 — §10. The reporting views stop naming providers.
--
-- ## The limitation this removes
--
-- F17 made the vocabulary dynamic: a cash kind and a payment channel are rows
-- in `cash_account_kinds` and `payment_channels`, and a channel registered on
-- the settings screen is usable without a migration. Two reporting views had
-- not caught up, and they are the two that the authorization names:
--
--   * `branch_cash_position` carried a fixed column per kind —
--     `cash_at_hand`, `mtn_mobile_money`, `airtel_money`, `cash_at_bank`,
--     `agency_float`, `in_transit` — each a `filter (where cash_kind = '...')`
--     over a string literal. A seventh kind registered today would hold a
--     balance that this view did not show, and `total_liquidity` would then
--     exceed the sum of its own visible parts.
--
--   * `dashboard_collection_summary` carried `cash_received`, `mtn_received`,
--     `airtel_received` and `bank_received` the same way. A fifth channel's
--     receipts would land in `collected_today` and in none of the four, so the
--     four would silently stop summing to the whole.
--
-- §10 of the authorization: "Eliminate fixed MTN and Airtel columns wherever
-- these represent provider-specific balances or collections."
--
-- ## What replaces them
--
-- The wide shape becomes a long one. Instead of a column per kind, a row per
-- kind; instead of a column per channel, a row per channel. A screen renders
-- whatever rows it is given, so registering a kind or a channel adds a column
-- to the cash position table and a tile to the dashboard with no migration,
-- no view change and no deployment.
--
--   * `branch_cash_position` — one row per (branch, cash kind), carrying the
--     kind's registered name and sort order, whether it is spendable at the
--     counter, and the balance.
--
--   * `branch_liquidity` — one row per branch, carrying `total_liquidity`.
--     The total leaves the per-kind view deliberately: on the long shape it
--     would have to be repeated on every row, and a sum over a repeated total
--     is the classic way to double-count. §10: shared cash "clearly identified
--     and not double-counted". With the total on its own view, the identity
--     that `scripts/certify-financial-reconciliation.mjs` walks becomes
--     stronger rather than weaker — the sum of *every* row of
--     `branch_cash_position` for a branch equals that branch's
--     `total_liquidity`, with no component left out by omission.
--
--   * `dashboard_collection_by_method` — one row per payment channel that
--     took money today, carrying the channel's registered name, its sort
--     order, the amount and the number of payments.
--
-- ## Why a kind with no balance still appears, and an inactive one sometimes does
--
-- The per-kind view crosses branches with kinds rather than reading only the
-- accounts that exist, so a branch that has never held mobile money still
-- shows a zero line for it. A table whose columns appear and disappear per
-- branch is unreadable, and a zero is a fact: the branch holds none.
--
-- The `where` clause then admits an *inactive* kind at a branch that still
-- holds a balance under it. §8: "Inactive providers must remain visible in
-- historical reports." Deactivating a kind is a statement about what may be
-- opened next, not about what the company owns; money already booked under it
-- is still the company's money, and must still appear or the parts would stop
-- summing to the total. An inactive kind at a branch with no balance is
-- dropped, because there the zero line says nothing.
--
-- `dashboard_collection_by_method` takes the other rule: a channel appears
-- only if it took money today. A tile reading zero for a channel nobody used
-- is noise on a daily dashboard, and today's receipts are a closed set — the
-- rows always sum to `collected_today` whatever is registered.
--
-- ## What is not changed
--
-- No historical payment, balance or journal entry is touched. These are views:
-- every figure is still derived from `ledger_account_balances` and
-- `payment_register` by the same arithmetic, in the same integer minor units.
-- `collected_today`, `principal_collected`, `interest_collected`,
-- `penalty_collected` and the reversal columns stay exactly where they were on
-- `dashboard_collection_summary`; only the four per-channel columns move.
--
-- Phase 7 §13: this is Track B's fifth migration, inside its reserved range.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. The cash position, by kind.
--
-- Dropped rather than replaced: `create or replace view` cannot remove a
-- column, and every column of the old shape goes.
-- ---------------------------------------------------------------------------

drop view if exists public.branch_cash_position;

create view public.branch_cash_position with (security_invoker = true) as
with holdings as (
  select
    bal.branch_id,
    bal.cash_kind,
    pg_catalog.sum(bal.balance)::bigint as balance
  from public.ledger_account_balances bal
  where bal.cash_kind is not null
  group by bal.branch_id, bal.cash_kind
)
select
  b.id                      as branch_id,
  b.branch_code,
  b.name                    as branch_name,
  b.status                  as branch_status,
  k.code                    as cash_kind,
  k.name                    as cash_kind_name,
  k.sort_order,
  k.spendable_at_counter,
  k.is_active               as kind_is_active,
  coalesce(h.balance, 0)::bigint as balance
from public.branches b
cross join public.cash_account_kinds k
left join holdings h
  on h.branch_id = b.id and h.cash_kind = k.code
-- An active kind always, an inactive one only where money is still booked
-- under it. See the header.
where k.is_active or h.branch_id is not null;

comment on view public.branch_cash_position is
  'Phase 10, long-formed in Phase 7 §10. Where the company''s money is: one row per branch and registered cash kind, carrying the kind''s own name and sort order so no screen names a provider. The rows for a branch sum to that branch''s branch_liquidity.total_liquidity, and the whole view sums to the general ledger — both identities are walked by scripts/certify-financial-reconciliation.mjs. Nothing here is spendable by virtue of being here: available funds are cash_account_availability, and spendable_at_counter says only what the kind admits in principle.';

-- A dropped and recreated view picks up the schema's default privileges
-- again, which on a Supabase database grant everything to `anon`. Every
-- `grant select` below is therefore preceded by a `revoke all`, exactly as
-- Phase 2 does for a new view: the Data API gets SELECT to `authenticated`
-- and nothing to `anon`, and `tests/db/security.test.ts` asserts it.

revoke all on public.branch_cash_position from anon, authenticated;
grant select on public.branch_cash_position to authenticated;

-- ---------------------------------------------------------------------------
-- 2. The per-branch total, on its own.
-- ---------------------------------------------------------------------------

create view public.branch_liquidity with (security_invoker = true) as
select
  b.id     as branch_id,
  b.branch_code,
  b.name   as branch_name,
  b.status as branch_status,
  -- Every account with a cash_kind, exactly as the old
  -- branch_cash_position.total_liquidity was computed. Not a sum over the
  -- per-kind view, so the two are independent arithmetic over the same
  -- ledger and the reconciliation script's comparison of them is a real test.
  coalesce(pg_catalog.sum(bal.balance), 0)::bigint as total_liquidity
from public.branches b
left join public.ledger_account_balances bal
  on bal.branch_id = b.id and bal.cash_kind is not null
group by b.id;

comment on view public.branch_liquidity is
  'Phase 7 §10. One row per branch: the total of every account carrying a cash kind. Split out of branch_cash_position when that view went long, so that a total is stored once per branch and cannot be double-counted by summing a repeated column. Equals the sum of that branch''s branch_cash_position rows, and the whole view equals the general ledger.';

revoke all on public.branch_liquidity from anon, authenticated;
grant select on public.branch_liquidity to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Today's collections, by channel.
-- ---------------------------------------------------------------------------

create view public.dashboard_collection_by_method with (security_invoker = true) as
select
  public.business_date() as business_date,
  pr.payment_method,
  coalesce(c.name, pr.payment_method) as method_name,
  coalesce(c.sort_order, 1000)        as sort_order,
  pg_catalog.sum(pr.effective_amount)::bigint as amount,
  pg_catalog.count(*) filter (where pr.is_effective)::integer as payments
from public.payment_register pr
-- A left join, and `coalesce` on the name: a payment taken under a channel
-- that was later renamed still reports, and one taken under a code that is no
-- longer registered at all reports under its own code rather than vanishing.
-- §8: renaming or deactivating must not rewrite history.
left join public.payment_channels c on c.code = pr.payment_method
where pr.business_date = public.business_date()
group by pr.payment_method, c.name, c.sort_order
having pg_catalog.sum(pr.effective_amount) <> 0;

comment on view public.dashboard_collection_by_method is
  'Phase 7 §10. Today''s receipts split by payment channel: one row per channel that took money, carrying the channel''s registered name and sort order. Replaces the fixed cash_received / mtn_received / airtel_received / bank_received columns of dashboard_collection_summary, so a channel registered on the settings screen appears on the dashboard without a migration. The amounts sum to dashboard_collection_summary.collected_today. These are receipts by channel, never a wallet or till balance — balances are branch_cash_position.';

revoke all on public.dashboard_collection_by_method from anon, authenticated;
grant select on public.dashboard_collection_by_method to authenticated;

-- ---------------------------------------------------------------------------
-- 4. The dashboard summary loses its four per-channel columns.
--
-- Restated from the live definition, with only the four `*_received` columns
-- and their four `filter (where payment_method = '...')` aggregates removed.
-- Everything else — the collections sheet, the totals, the component
-- breakdown, the reversal columns — is the Phase 10 definition unchanged.
--
-- Dropped and recreated rather than replaced, for the same reason as above.
-- ---------------------------------------------------------------------------

drop view if exists public.dashboard_collection_summary;

create view public.dashboard_collection_summary
with (security_invoker = true)
as
select
  public.business_date() as business_date,

  coalesce(sheet.expected_today, 0)::bigint       as expected_today,
  coalesce(sheet.remaining_today, 0)::bigint      as remaining_today,
  coalesce(sheet.loans_due_today, 0)::integer     as loans_due_today,
  coalesce(sheet.clients_due_today, 0)::integer   as clients_due_today,
  coalesce(sheet.loans_settled_today, 0)::integer as loans_settled_today,

  coalesce(reg.collected_today, 0)::bigint        as collected_today,
  coalesce(reg.payments_today, 0)::integer        as payments_today,
  coalesce(reg.clients_paying_today, 0)::integer  as clients_paying_today,
  coalesce(reg.principal_collected, 0)::bigint    as principal_collected,
  coalesce(reg.interest_collected, 0)::bigint     as interest_collected,
  coalesce(reg.penalty_collected, 0)::bigint      as penalty_collected,
  coalesce(reg.reversed_today_amount, 0)::bigint  as reversed_today_amount,
  coalesce(reg.reversed_today_count, 0)::integer  as reversed_today_count
from (
  select
    sum(ct.expected_today)::bigint                                  as expected_today,
    sum(ct.remaining_today)::bigint                                 as remaining_today,
    count(*)::integer                                               as loans_due_today,
    count(distinct ct.client_id)::integer                           as clients_due_today,
    count(*) filter (where ct.collection_status = 'paid')::integer   as loans_settled_today
  from public.collections_today ct
) sheet
cross join (
  select
    sum(pr.effective_amount)::bigint                                as collected_today,
    count(*) filter (where pr.is_effective)::integer                as payments_today,
    count(distinct pr.client_id) filter (where pr.is_effective)::integer
                                                                    as clients_paying_today,
    sum(pr.principal_collected)::bigint                             as principal_collected,
    sum(pr.interest_collected)::bigint                              as interest_collected,
    sum(pr.penalty_collected)::bigint                               as penalty_collected,
    -- Reversed *today*, by the day the reversal happened, not the day the
    -- payment was taken. A payment from last week withdrawn this morning is
    -- this morning's correction.
    coalesce(sum(pr.amount) filter (
      where pr.status = 'reversed'
        and public.payment_business_date(pr.reversed_at) = public.business_date()
    ), 0)::bigint                                                   as reversed_today_amount,
    count(*) filter (
      where pr.status = 'reversed'
        and public.payment_business_date(pr.reversed_at) = public.business_date()
    )::integer                                                      as reversed_today_count
  from public.payment_register pr
  where pr.business_date = public.business_date()
     or (pr.status = 'reversed'
         and public.payment_business_date(pr.reversed_at) = public.business_date())
) reg;

comment on view public.dashboard_collection_summary is
  'Phase 10, narrowed in Phase 7 §10. Today at a glance: what was expected, what came in, what it paid off, and what was withdrawn. The split by payment channel left this view when the channels became rows — it is dashboard_collection_by_method, one row per channel, whose amounts sum to collected_today. Nothing here is a balance: collected_today is money that came in today, not what the branch now holds.';

revoke all on public.dashboard_collection_summary from anon, authenticated;
grant select on public.dashboard_collection_summary to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Assertions.
--
-- Each identity the new shape has to keep, checked here rather than only in
-- the test suite, so a database that applied this migration cannot be in a
-- state where they do not hold.
-- ---------------------------------------------------------------------------

do $$
declare
  n integer;
  wide integer;
begin
  -- (a) No view column names a provider or a kind any more.
  select count(*) into wide
  from pg_catalog.pg_attribute a
  join pg_catalog.pg_class c on c.oid = a.attrelid
  join pg_catalog.pg_namespace nsp on nsp.oid = c.relnamespace
  where nsp.nspname = 'public'
    and c.relkind = 'v'
    and a.attnum > 0
    and not a.attisdropped
    and (a.attname ~ '^(mtn|airtel)' or a.attname in (
      'cash_at_hand', 'cash_at_bank', 'agency_float', 'in_transit',
      'cash_received', 'bank_received'
    ));
  if wide <> 0 then
    raise exception
      'Phase 7 §10: % view column(s) still name a cash kind or a channel.', wide;
  end if;

  -- (b) Every branch's per-kind rows sum to its total liquidity.
  select count(*) into n
  from public.branch_liquidity l
  where l.total_liquidity <> (
    select coalesce(pg_catalog.sum(p.balance), 0)
    from public.branch_cash_position p
    where p.branch_id = l.branch_id
  );
  if n <> 0 then
    raise exception
      'Phase 7 §10: % branch(es) whose cash kinds do not sum to total liquidity.', n;
  end if;

  -- (c) The whole position equals the general ledger's cash.
  if (select coalesce(pg_catalog.sum(balance), 0) from public.branch_cash_position)
     <> (select coalesce(pg_catalog.sum(balance), 0)
         from public.ledger_account_balances where cash_kind is not null)
  then
    raise exception
      'Phase 7 §10: the cash position no longer equals the general ledger.';
  end if;

  -- (d) Today's channel split sums to today's collection.
  if (select coalesce(pg_catalog.sum(amount), 0)
      from public.dashboard_collection_by_method)
     <> (select collected_today from public.dashboard_collection_summary)
  then
    raise exception
      'Phase 7 §10: the channel split does not sum to collected_today.';
  end if;

  -- (e) No kind is lost: a branch holding a balance under a kind has a row
  --     for it, active or not.
  select count(*) into n
  from (
    select distinct bal.branch_id, bal.cash_kind
    from public.ledger_account_balances bal
    where bal.cash_kind is not null and bal.branch_id is not null
  ) held
  where not exists (
    select 1 from public.branch_cash_position p
    where p.branch_id = held.branch_id and p.cash_kind = held.cash_kind
  );
  if n <> 0 then
    raise exception
      'Phase 7 §10: % held (branch, cash kind) pair(s) missing from the position.', n;
  end if;

  -- (f) All three views are security_invoker, so RLS is the caller's.
  select count(*) into n
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace nsp on nsp.oid = c.relnamespace
  where nsp.nspname = 'public'
    and c.relname in (
      'branch_cash_position', 'branch_liquidity', 'dashboard_collection_by_method'
    )
    and coalesce(c.reloptions::text, '') not like '%security_invoker=true%';
  if n <> 0 then
    raise exception
      'Phase 7 §10: % of the three views is not security_invoker.', n;
  end if;

  -- (g) None of the four views grants anything to `anon`, and none grants
  --     `authenticated` anything but SELECT.
  select count(*) into n
  from information_schema.role_table_grants
  where table_schema = 'public'
    and table_name in (
      'branch_cash_position', 'branch_liquidity',
      'dashboard_collection_by_method', 'dashboard_collection_summary'
    )
    and (grantee = 'anon'
         or (grantee = 'authenticated' and privilege_type <> 'SELECT'));
  if n <> 0 then
    raise exception
      'Phase 7 §10: % privilege(s) on the reporting views were not revoked.', n;
  end if;

  raise notice
    'Phase 7 §10 installed. branch_cash_position is a row per cash kind and dashboard_collection_by_method a row per channel, so no reporting view names MTN, Airtel or any other provider. The per-branch total moved to branch_liquidity, where it cannot be double-counted, and both reconciliation identities were checked before this migration committed.';
end
$$;

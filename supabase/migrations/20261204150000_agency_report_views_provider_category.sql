-- ===========================================================================
-- Phase 6 §6 / §9 — provider_category on the six provider-scoped report views
--
-- Track B, version 20261204150000. The previous Track B version is
-- 20261204140000 (decision D4). No historical migration is modified.
--
-- ## What this is for
--
-- §6.1 gives Agent Banking and Mobile Money a Reports entry each, and §6 and
-- §9 make the separation a hard rule in both directions: an Agent Banking
-- report must exclude Mobile Money transactions, and a Mobile Money report
-- must exclude Agent Banking transactions.
--
-- `20261116000100` already put `provider_category` on the views the
-- transaction and float screens read — `agency_commission_by_line`,
-- `agency_mobile_money_dashboard`, `agency_mobile_money_consolidated` — and
-- `agency_transaction_register` and `agency_agent_account_register` carry it
-- too. Six views behind the reporting hub do not:
--
--   * agency_commission_summary              (commission earned and outstanding)
--   * agency_payable_summary                 (collected on behalf, remitted)
--   * agency_commission_settlement_register  (settlements received)
--   * agency_payable_settlement_register     (remittances paid)
--   * agency_float_reconciliation_register   (provider statements)
--   * agency_variance_report                 (cash counts and float statements)
--
-- Each already joins `agency_service_providers`, so the category is one more
-- column from a join that is already there — a predicate, not a new join, and
-- nothing is recomputed. Without it the hub could scope its transaction
-- section and not its commission or settlement sections, which is the worst
-- available outcome: a report headed "Agent Banking" whose transaction figures
-- exclude Mobile Money and whose commission figures include it, with nothing
-- on the screen saying which is which.
--
-- ## What this deliberately does not do
--
-- Three registers the hub reads have no provider at all and are not given one:
--
--   * agency_cash_reconciliation_register — a till's physical cash count
--   * agency_cash_banking_register        — a branch's deposit of its cash
--   * agency_daily_cash_movement          — a branch's cash in and out
--
-- A drawer of notes is not any provider's. Attributing a till count to Agent
-- Banking because the till also serves a bank would invent a fact the count
-- does not contain, and splitting one count between two modules would double
-- it. Those three stay cross-module, and the reporting screen says so rather
-- than implying a scope it has not applied.
--
-- ## Why `create or replace view`
--
-- The column is appended last on every one of them, which is the only shape
-- `create or replace view` permits: no existing column is renamed, reordered,
-- retyped or removed, so every existing reader keeps working unchanged. The
-- definitions below are the current ones from `20261110000600` and
-- `20261113000300` with that one addition; `security_invoker` is restated on
-- each, because a replace that omitted it would silently turn the view into a
-- definer-rights view and hand every reader the owner's access.
--
-- No grant changes. No policy changes. No function changes. No data changes.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. agency_commission_summary
-- ---------------------------------------------------------------------------
create or replace view public.agency_commission_summary
with (security_invoker = true) as
with lines as (
  select
    e.branch_id,
    e.source_type,
    coalesce(t.provider_id, s.provider_id) as provider_id,
    l.debit,
    l.credit
  from public.journal_lines l
  join public.journal_entries e on e.id = l.entry_id
  join public.ledger_accounts a on a.id = l.account_id
  left join public.agency_transactions t
    on e.source_type in ('agency_transaction', 'agency_transaction_reversal')
   and t.id = e.source_id
  left join public.agency_commission_settlements s
    on e.source_type in ('agency_commission_settlement',
                         'agency_commission_settlement_reversal')
   and s.id = e.source_id
  where a.code = '1310'
)
select
  lines.provider_id,
  p.code  as provider_code,
  p.name  as provider_name,
  lines.branch_id,
  b.branch_code,
  -- accrued less what transaction reversals removed
  sum(case when lines.source_type in ('agency_transaction',
                                      'agency_transaction_reversal')
           then lines.debit - lines.credit else 0 end)::bigint as commission_earned,
  -- settlements credit 1310; corrections debit it back
  sum(case when lines.source_type = 'agency_commission_settlement'
           then lines.credit - lines.debit else 0 end)::bigint as commission_received,
  sum(case when lines.source_type = 'agency_commission_settlement_reversal'
           then lines.debit - lines.credit else 0 end)::bigint as commission_returned,
  sum(lines.debit - lines.credit)::bigint as commission_outstanding,
  p.category as provider_category
from lines
join public.agency_service_providers p on p.id = lines.provider_id
join public.branches b on b.id = lines.branch_id
where lines.provider_id is not null
group by lines.provider_id, p.code, p.name, lines.branch_id, b.branch_code,
         p.category;

comment on view public.agency_commission_summary is
  'Phase 4C, extended by Phase 6. Commission earned, received, returned by correction, and still outstanding, per provider and branch. Attributed by source entity because 1310 is shared across providers, and computed inline rather than from agency_commission_outstanding(), which is revoked from authenticated on purpose. provider_category is what lets a module''s reports exclude the other module''s commission.';

-- ---------------------------------------------------------------------------
-- 2. agency_payable_summary
-- ---------------------------------------------------------------------------
create or replace view public.agency_payable_summary
with (security_invoker = true) as
with lines as (
  select
    e.branch_id,
    e.source_type,
    coalesce(t.provider_id, s.provider_id) as provider_id,
    l.debit,
    l.credit
  from public.journal_lines l
  join public.journal_entries e on e.id = l.entry_id
  join public.ledger_accounts a on a.id = l.account_id
  left join public.agency_transactions t
    on e.source_type in ('agency_transaction', 'agency_transaction_reversal')
   and t.id = e.source_id
  left join public.agency_payable_settlements s
    on e.source_type in ('agency_payable_settlement',
                         'agency_payable_settlement_reversal')
   and s.id = e.source_id
  where a.code like '22%' and a.cash_kind is null
)
select
  lines.provider_id,
  p.code  as provider_code,
  p.name  as provider_name,
  lines.branch_id,
  b.branch_code,
  sum(case when lines.source_type in ('agency_transaction',
                                      'agency_transaction_reversal')
           then lines.credit - lines.debit else 0 end)::bigint as collected_on_behalf,
  sum(case when lines.source_type = 'agency_payable_settlement'
           then lines.debit - lines.credit else 0 end)::bigint as remitted,
  sum(case when lines.source_type = 'agency_payable_settlement_reversal'
           then lines.credit - lines.debit else 0 end)::bigint as remittance_reversed,
  sum(lines.credit - lines.debit)::bigint as payable_outstanding,
  p.category as provider_category
from lines
join public.agency_service_providers p on p.id = lines.provider_id
join public.branches b on b.id = lines.branch_id
where lines.provider_id is not null
group by lines.provider_id, p.code, p.name, lines.branch_id, b.branch_code,
         p.category;

comment on view public.agency_payable_summary is
  'Phase 4C, extended by Phase 6. What was collected on each provider''s behalf, what has been remitted, what a reversal put back, and what is still held — per provider and branch, never per shared 2200-series account. provider_category scopes it to one module.';

-- ---------------------------------------------------------------------------
-- 3. agency_commission_settlement_register
-- ---------------------------------------------------------------------------
create or replace view public.agency_commission_settlement_register
with (security_invoker = true) as
select
  s.id,
  s.provider_id,
  p.code              as provider_code,
  p.name              as provider_name,
  s.branch_id,
  b.branch_code,
  s.settlement_date,
  s.settlement_amount,
  s.settlement_account_id,
  a.code              as settlement_account_code,
  a.name              as settlement_account_name,
  s.provider_statement_ref,
  s.status,
  s.journal_entry_id,
  s.reversal_entry_id,
  s.reversal_reason,
  s.reversed_at,
  s.reversed_by,
  s.created_by,
  s.created_at,
  p.category          as provider_category
from public.agency_commission_settlements s
join public.agency_service_providers p on p.id = s.provider_id
join public.branches b on b.id = s.branch_id
join public.ledger_accounts a on a.id = s.settlement_account_id;

comment on view public.agency_commission_settlement_register is
  'Phase 4D, extended by Phase 6. One row per recorded commission settlement, with the account it was received into and its reversal, if any. provider_category scopes it to one module. security_invoker.';

-- ---------------------------------------------------------------------------
-- 4. agency_payable_settlement_register
-- ---------------------------------------------------------------------------
create or replace view public.agency_payable_settlement_register
with (security_invoker = true) as
select
  s.id,
  s.provider_id,
  p.code              as provider_code,
  p.name              as provider_name,
  s.branch_id,
  b.branch_code,
  s.settlement_date,
  s.settlement_amount,
  s.cash_account_id,
  c.code              as cash_account_code,
  c.name              as cash_account_name,
  s.payable_account_id,
  s.provider_receipt_ref,
  s.status,
  s.journal_entry_id,
  s.reversal_entry_id,
  s.reversal_reason,
  s.reversed_at,
  s.reversed_by,
  s.created_by,
  s.created_at,
  p.category          as provider_category
from public.agency_payable_settlements s
join public.agency_service_providers p on p.id = s.provider_id
join public.branches b on b.id = s.branch_id
join public.ledger_accounts c on c.id = s.cash_account_id;

comment on view public.agency_payable_settlement_register is
  'Phase 4D, extended by Phase 6. One row per remittance paid to a provider, with the account it was paid from and its reversal, if any. provider_category scopes it to one module. security_invoker.';

-- ---------------------------------------------------------------------------
-- 5. agency_float_reconciliation_register
-- ---------------------------------------------------------------------------
create or replace view public.agency_float_reconciliation_register
with (security_invoker = true) as
select
  r.id,
  r.float_account_id,
  f.till_name,
  f.ledger_account_id,
  a.code                      as account_code,
  a.name                      as account_name,
  r.provider_id,
  p.code                      as provider_code,
  p.name                      as provider_name,
  r.branch_id,
  b.branch_code,
  r.reconciliation_date,
  r.status,
  r.system_closing_balance,
  r.provider_statement_balance,
  r.provider_statement_ref,
  r.variance,
  -- The opposite sign to the cash register: positive here means our books
  -- hold more than the provider's statement does.
  'the books less the provider statement'::text as variance_means,
  r.variance_written_off,
  r.variance_journal_entry_id,
  r.notes,
  r.created_by,
  r.created_at,
  r.reconciled_by,
  r.reconciled_at,
  coalesce(bal.balance, 0) as current_system_balance,
  (coalesce(bal.balance, 0) <> r.system_closing_balance) as balance_moved,
  p.category                  as provider_category
from public.agency_float_reconciliations r
join public.agency_provider_float_accounts f on f.id = r.float_account_id
join public.ledger_accounts a on a.id = f.ledger_account_id
left join public.agency_service_providers p on p.id = r.provider_id
left join public.branches b on b.id = r.branch_id
left join public.ledger_account_balances bal on bal.account_id = f.ledger_account_id;

comment on view public.agency_float_reconciliation_register is
  'Phase 4D, extended by Phase 6. One row per provider float statement, with its till, provider and branch, its variance against the provider''s own figure, and whether the till has moved since - which is what approval refuses. provider_category scopes it to one module. security_invoker.';

-- ---------------------------------------------------------------------------
-- 6. agency_variance_report
--
-- A union of the two reconciliation kinds, so the column is appended on both
-- halves. The cash half is `null`: a physical count of a drawer belongs to no
-- provider, and a reader filtering by category must not be shown one as
-- though it did. `lib/data/agency.ts` therefore keeps null-category variances
-- visible in both modules rather than dropping them from both — which is what
-- a plain `in (...)` would have done, quietly.
-- ---------------------------------------------------------------------------
create or replace view public.agency_variance_report
with (security_invoker = true) as
select
  'cash'::text          as reconciliation_kind,
  r.id,
  r.branch_id,
  b.branch_code,
  null::uuid            as provider_id,
  null::text            as provider_name,
  null::uuid            as float_account_id,
  r.cash_account_id     as account_id,
  r.reconciliation_date,
  r.system_closing_balance,
  r.physical_count      as counted_or_statement_balance,
  r.variance,
  'physical count less the books'::text as variance_means,
  r.variance_written_off,
  r.variance_journal_entry_id,
  r.status,
  r.created_by,
  r.reconciled_by,
  null::text            as provider_statement_ref,
  r.notes,
  null::text            as provider_category
from public.agency_cash_reconciliations r
join public.branches b on b.id = r.branch_id
union all
select
  'float'::text         as reconciliation_kind,
  r.id,
  r.branch_id,
  b.branch_code,
  r.provider_id,
  p.name                as provider_name,
  r.float_account_id,
  f.ledger_account_id   as account_id,
  r.reconciliation_date,
  r.system_closing_balance,
  r.provider_statement_balance as counted_or_statement_balance,
  r.variance,
  'the books less the provider statement'::text as variance_means,
  r.variance_written_off,
  r.variance_journal_entry_id,
  r.status,
  r.created_by,
  r.reconciled_by,
  r.provider_statement_ref,
  r.notes,
  p.category::text      as provider_category
from public.agency_float_reconciliations r
join public.agency_provider_float_accounts f on f.id = r.float_account_id
left join public.agency_service_providers p on p.id = r.provider_id
join public.branches b on b.id = r.branch_id;

comment on view public.agency_variance_report is
  'Phase 4C, extended by Phase 6. Cash counts and float statements in one list. The two tables use opposite variance conventions, so every row states what its own sign means rather than leaving a reader to infer it. provider_category is null on a cash count, which belongs to no provider.';

-- ---------------------------------------------------------------------------
-- 7. Prove it, in the migration
-- ---------------------------------------------------------------------------
do $$
declare
  v text;
  missing text := '';
  definer text := '';
begin
  -- (a) Every one of the six carries the column.
  foreach v in array array[
    'agency_commission_summary',
    'agency_payable_summary',
    'agency_commission_settlement_register',
    'agency_payable_settlement_register',
    'agency_float_reconciliation_register',
    'agency_variance_report'
  ] loop
    if not exists (
      select 1 from information_schema.columns
       where table_schema = 'public'
         and table_name = v
         and column_name = 'provider_category'
    ) then
      missing := missing || v || ' ';
    end if;

    -- (b) And is still a security_invoker view. A replace that dropped the
    -- option would give every reader the view owner's access to the base
    -- tables, which is the one way this migration could weaken a control.
    if not exists (
      select 1 from pg_catalog.pg_class c
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public'
         and c.relname = v
         and c.reloptions @> array['security_invoker=true']
    ) then
      definer := definer || v || ' ';
    end if;
  end loop;

  if missing <> '' then
    raise exception 'Phase 6: provider_category missing from: %', missing;
  end if;
  if definer <> '' then
    raise exception 'Phase 6: security_invoker lost on: %', definer;
  end if;

  -- (c) The three that have no provider were not given a fake one.
  foreach v in array array[
    'agency_cash_reconciliation_register',
    'agency_cash_banking_register',
    'agency_daily_cash_movement'
  ] loop
    if exists (
      select 1 from information_schema.columns
       where table_schema = 'public'
         and table_name = v
         and column_name = 'provider_category'
    ) then
      raise exception
        'Phase 6: % is a till or branch record and must not claim a provider category', v;
    end if;
  end loop;

  -- (d) Nothing replaced here may be read by an unauthenticated caller.
  if exists (
    select 1
      from information_schema.role_table_grants
     where table_schema = 'public'
       and table_name in ('agency_commission_summary',
                          'agency_payable_summary',
                          'agency_commission_settlement_register',
                          'agency_payable_settlement_register',
                          'agency_float_reconciliation_register',
                          'agency_variance_report')
       and grantee = 'anon'
  ) then
    raise exception 'Phase 6: a replaced report view is readable by anon';
  end if;

  raise notice 'Phase 6: provider_category added to six report views; three till-level registers left unscoped.';
end
$$;

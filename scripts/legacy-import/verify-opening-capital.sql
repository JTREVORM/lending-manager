-- ===========================================================================
-- The opening entry must not double-count capital registered separately.
--
-- The carried-over loans are opened with `Dr 1200 Loans Receivable /
-- Cr 3000 Owner Capital` and no cash leg. A capital funding, the other way
-- owner money enters the books, posts `Dr cash or bank / Cr 3000` — a
-- constraint in 20261121000400_capital_funding.sql holds it to that shape.
--
-- Both credit 3000, and that is correct: both are the owner's money in the
-- business. They cannot credit it for the same thing, because they recognise
-- different assets — one a receivable, one cash. What this proves is that
-- registering capital after the cutover leaves the loan book untouched and
-- the balance sheet still equal, so the opening entry is not counted twice.
--
-- What it CANNOT prove, because it is a bookkeeping judgement and not a
-- constraint: the cash a capital funding registers must be cash actually on
-- hand at the cutover. The money historically lent out is already recognised
-- by the opening entry as a receivable. Registering that same money again as
-- an opening cash contribution would assert cash the business does not hold.
-- See §3 of docs/LEGACY-IMPORT-HANDOVER.md.
--
--   psql -v ON_ERROR_STOP=1 -f scripts/legacy-import/verify-opening-capital.sql
-- ===========================================================================
\set ON_ERROR_STOP on
\pset pager off

\echo ''
\echo '=== A. The opening entries touch only 1200 and 3000 ==='
select la.code, la.name, a.account_type,
       sum(jl.debit) as debits, sum(jl.credit) as credits,
       sum(jl.debit) - sum(jl.credit) as net_debit
from journal_entries je
join journal_lines jl on jl.entry_id = je.id
join ledger_accounts la on la.id = jl.account_id
join ledger_accounts a on a.id = jl.account_id
where je.source_type = 'legacy_loan_opening'
group by 1, 2, 3 order by 1;

\echo ''
\echo '=== B. No cash, bank, income or liability account is touched by them ==='
do $$
declare
  v_bad bigint;
begin
  select count(*) into v_bad
  from journal_entries je
  join journal_lines jl on jl.entry_id = je.id
  join ledger_accounts a on a.id = jl.account_id
  where je.source_type = 'legacy_loan_opening'
    and a.code not in ('1200', '3000');

  if v_bad > 0 then
    raise exception
      'FAIL: % opening journal line(s) touch an account other than 1200 and 3000.', v_bad;
  end if;
  raise notice 'PASS: every opening journal line is 1200 or 3000 only.';
end $$;

\echo ''
\echo '=== C. Capital registered separately: none exists, so nothing is doubled ==='
select count(*) as capital_funding_rows,
       coalesce(sum(amount), 0) as capital_total
from capital_fundings;

\echo ''
\echo '=== D. The balance sheet, before any capital is registered ==='
select a.account_type, sum(lab.balance) as balance
from ledger_account_balances lab
join ledger_accounts a on a.code = lab.code
group by 1 order by 1;

do $$
declare
  v_assets bigint; v_equity bigint; v_liab bigint;
  v_income bigint; v_expense bigint; v_loan_principal bigint;
begin
  select coalesce(sum(lab.balance), 0) into v_assets
  from ledger_account_balances lab join ledger_accounts a on a.code = lab.code
  where a.account_type = 'asset';
  select coalesce(sum(lab.balance), 0) into v_equity
  from ledger_account_balances lab join ledger_accounts a on a.code = lab.code
  where a.account_type = 'equity';
  select coalesce(sum(lab.balance), 0) into v_liab
  from ledger_account_balances lab join ledger_accounts a on a.code = lab.code
  where a.account_type = 'liability';
  select coalesce(sum(lab.balance), 0) into v_income
  from ledger_account_balances lab join ledger_accounts a on a.code = lab.code
  where a.account_type = 'income';
  select coalesce(sum(lab.balance), 0) into v_expense
  from ledger_account_balances lab join ledger_accounts a on a.code = lab.code
  where a.account_type = 'expense';

  select coalesce(sum(b.principal_remaining), 0) into v_loan_principal
  from loan_balances b
  where b.loan_id in (select loan_id from legacy_loan_imports);

  if v_assets <> v_equity + v_liab then
    raise exception 'FAIL: assets % <> equity % + liabilities %.',
      v_assets, v_equity, v_liab;
  end if;
  if v_income <> 0 or v_expense <> 0 then
    raise exception 'FAIL: the cutover recognised income % and expense %. '
      'Prior-period results must not land in this period.', v_income, v_expense;
  end if;
  if v_assets <> v_loan_principal then
    raise exception
      'FAIL: total assets % are not the carried-over principal outstanding %. '
      'Something other than the loan book was recognised at the cutover.',
      v_assets, v_loan_principal;
  end if;

  raise notice 'PASS: assets % = equity % and nothing else. Income 0, expense 0, '
    'liabilities 0. The only asset recognised is the % of principal still owed.',
    v_assets, v_equity, v_loan_principal;
end $$;

\echo ''
\echo '=== E. Register 500,000 of opening cash capital and re-check ==='
-- Cash the business genuinely holds at the cutover. This is the legitimate
-- use of a capital funding alongside the import, and it must not disturb the
-- loan book or the opening entries.
do $$
declare
  v_assets_before bigint; v_assets_after bigint;
  v_1200_before bigint;   v_1200_after bigint;
  v_entries_before bigint; v_entries_after bigint;
  v_cash_account uuid; v_equity_account uuid; v_entry_id uuid;
begin
  select coalesce(sum(lab.balance), 0) into v_assets_before
  from ledger_account_balances lab join ledger_accounts a on a.code = lab.code
  where a.account_type = 'asset';
  select balance into v_1200_before from ledger_account_balances where code = '1200';
  select count(*) into v_entries_before from journal_entries
  where source_type = 'legacy_loan_opening';

  select id into v_cash_account from ledger_accounts
  where code like '1010-%' and is_postable order by code limit 1;
  select id into v_equity_account from ledger_accounts where code = '3000';

  -- Posted through `post_journal`, the same function every other entry goes
  -- through, so this is the ledger shape a real capital funding produces:
  -- Dr cash / Cr 3000. Routing it through the maker-checker chain is a
  -- different test; what matters here is the effect on the balance sheet.
  v_entry_id := post_journal(
    (select branch_id from ledger_accounts where id = v_cash_account),
    business_date(),
    'Opening cash capital at the cutover (verification only)',
    'opening_balance', null, null, null,
    jsonb_build_array(
      jsonb_build_object('account_id', v_cash_account,
                         'debit', 500000, 'credit', 0,
                         'memo', 'Cash on hand at cutover'),
      jsonb_build_object('account_id', v_equity_account,
                         'debit', 0, 'credit', 500000,
                         'memo', 'Owner capital')
    ),
    null, '96e5812f-df40-4fd3-a403-3b7f25349fa9', 'Verification'
  );

  select coalesce(sum(lab.balance), 0) into v_assets_after
  from ledger_account_balances lab join ledger_accounts a on a.code = lab.code
  where a.account_type = 'asset';
  select balance into v_1200_after from ledger_account_balances where code = '1200';
  select count(*) into v_entries_after from journal_entries
  where source_type = 'legacy_loan_opening';

  if v_1200_after <> v_1200_before then
    raise exception 'FAIL: registering capital moved Loans Receivable from % to %.',
      v_1200_before, v_1200_after;
  end if;
  if v_entries_after <> v_entries_before then
    raise exception 'FAIL: registering capital changed the opening entry count.';
  end if;
  if v_assets_after <> v_assets_before + 500000 then
    raise exception 'FAIL: assets moved from % to %, not by the 500,000 registered.',
      v_assets_before, v_assets_after;
  end if;

  raise notice 'PASS: 500,000 of capital added 500,000 of cash and nothing else. '
    'Loans Receivable unchanged at %, opening entries unchanged at %.',
    v_1200_after, v_entries_after;
end $$;

\echo ''
\echo '=== F. The balance sheet after capital: assets = equity, no double count ==='
select a.account_type, sum(lab.balance) as balance
from ledger_account_balances lab
join ledger_accounts a on a.code = lab.code
group by 1 order by 1;

select code, name, balance from ledger_account_balances
where balance <> 0 order by code;

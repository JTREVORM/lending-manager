-- ===========================================================================
-- Phase 7 — F16. A provider category becomes a row.
--
-- ## The limitation this removes
--
-- `agency_service_providers.category` is a CHECK over seven string literals,
-- and the category is load-bearing in three further places:
--
--   * `agency_category_income_code(text)`   — the 4500-series commission account
--   * `agency_category_payable_code(text)`  — the 2200-series payable account
--   * `lib/agency/modules.ts`               — which of the two modules it is in
--
-- So a new *provider* needs no migration and a new *category* needs changes in
-- four places, two of them `CASE` expressions over literals. That is F16, and
-- Phase 6 §9 recorded it as Phase 7's.
--
-- ## What replaces it
--
-- `agency_provider_categories`: one row per category, carrying the name, a
-- stable immutable code, a description, its agency module, the two accounting
-- accounts, which float models and transaction directions it admits, an active
-- flag, and a revision history.
--
-- The CHECK becomes a foreign key. The two `CASE` functions become reads of
-- this table, keeping their signatures so every caller is unchanged.
--
-- ## What a category still cannot do
--
-- §5 of the authorization: "Do not allow arbitrary journal formulas or
-- unrestricted account mappings that could corrupt the ledger."
--
-- There is no formula column and no expression column. `income_account_code`
-- and `payable_account_code` name accounts that must ALREADY EXIST in the
-- chart, and a trigger refuses the row unless the income account is an active,
-- postable 4500-series income account and the payable is an active, postable
-- 2200-series liability — the same guard `agency_provider_accounts_guard()`
-- applies to a provider, raised to the category that chooses it. A category
-- selects from the accounting behaviours the ledger already implements; it
-- cannot describe a new one.
--
-- ## Exactly two modules
--
-- §3: "Maintain exactly two primary Agency modules" and "Every provider
-- category must have an unambiguous module assignment. Do not determine module
-- membership through provider names."
--
-- `agency_module` is NOT NULL and constrained to `banking` and `mobile_money`.
-- Phase 6's rule — Mobile Money is one category, Agent Banking is the other
-- six — was a rule over a closed set; with the set open it would have to answer
-- for a category nobody has seen, and "everything else is Agent Banking" is a
-- default rather than an assignment. The seven seeded rows carry exactly the
-- module Phase 6 gave them, so the partition is unchanged and is now disjoint
-- and total by construction.
--
-- ## Historical validity
--
-- §3: "Existing categories and historical provider records must remain valid."
-- The seven are seeded with `is_system = true` before the foreign key is added,
-- so every existing provider row validates unchanged and no provider row is
-- rewritten. The foreign key is `on delete restrict` and `on update restrict`:
-- a category any provider references can be deactivated but never deleted, and
-- its code can never change under a posted transaction.
-- ===========================================================================


-- ---------------------------------------------------------------------------
-- 1. The registry
-- ---------------------------------------------------------------------------

create table public.agency_provider_categories (
  id                    uuid primary key default gen_random_uuid(),
  code                  text not null unique,
  name                  text not null,
  description           text,
  agency_module         text not null,
  income_account_code   text not null,
  payable_account_code  text not null,
  allows_provider_float boolean not null default true,
  allows_cash_payable   boolean not null default true,
  allowed_directions    text[] not null default array['deposit', 'withdrawal', 'payment', 'transfer'],
  is_active             boolean not null default true,
  is_system             boolean not null default false,
  sort_order            integer not null default 100,
  created_at            timestamptz not null default now(),
  created_by            uuid references public.profiles(id) on delete restrict,
  updated_at            timestamptz not null default now(),
  updated_by            uuid references public.profiles(id) on delete restrict,

  -- The same shape every other code in this schema uses, so a category code
  -- and a provider code cannot be told apart by their punctuation.
  constraint agency_provider_categories_code_shape
    check (code = lower(code) and code ~ '^[a-z][a-z0-9_]{1,31}$'),

  constraint agency_provider_categories_name_shape
    check (pg_catalog.btrim(name) = name
           and pg_catalog.length(name) between 2 and 80),

  constraint agency_provider_categories_description_shape
    check (description is null
           or (pg_catalog.btrim(description) = description
               and pg_catalog.length(description) between 2 and 500)),

  -- §3. Exactly two modules, and every category assigned to one of them.
  constraint agency_provider_categories_module_valid
    check (agency_module = any (array['banking', 'mobile_money'])),

  -- The account codes are checked for series here and for existence,
  -- postability and type by the trigger below. Both are stated, because a
  -- constraint cannot read another table and a trigger cannot be relied on by
  -- a reader of the schema.
  constraint agency_provider_categories_income_series
    check (income_account_code ~ '^45[0-9]{2}$'),
  constraint agency_provider_categories_payable_series
    check (payable_account_code ~ '^22[0-9]{2}$'),

  -- A category that admits no float model admits no provider at all, which is
  -- a category that cannot be used and should not exist.
  constraint agency_provider_categories_admits_a_float_model
    check (allows_provider_float or allows_cash_payable),

  -- The directions are the four `agency_transaction_types.direction` admits.
  -- A category cannot invent a fifth, and cannot admit none.
  constraint agency_provider_categories_directions_valid
    check (pg_catalog.cardinality(allowed_directions) between 1 and 4
           and allowed_directions <@ array['deposit', 'withdrawal', 'payment', 'transfer']),

  constraint agency_provider_categories_sort_sane
    check (sort_order between 0 and 10000)
);

comment on table public.agency_provider_categories is
  'Phase 7, F16. The registry of agency provider categories. One row per category: its stable code, its name, the Agency module it belongs to (banking or mobile_money, exactly two per §3), the 4500-series commission account and 2200-series payable account a provider of this category posts to, which float models and transaction directions it admits, and whether it is offered for new providers. Replaces the seven-value CHECK on agency_service_providers.category, which made a new category a migration. Revisions are recorded in agency_provider_category_revisions.';

comment on column public.agency_provider_categories.code is
  'Phase 7. The stable unique identifier. Immutable once written: agency_service_providers.category references it ON UPDATE RESTRICT, so a posted transaction''s category can never be renamed out from under it. Renaming a category changes `name`, never this.';

comment on column public.agency_provider_categories.agency_module is
  'Phase 7, §3. Which of the two Agency modules a provider of this category appears in. NOT NULL and constrained to two values, so module membership is an assignment made once when the category is created rather than a rule derived from a provider''s name or a default for whatever the rule did not cover.';

comment on column public.agency_provider_categories.income_account_code is
  'Phase 7, §5. The 4500-series commission account. A code of an account that must already exist, be active, be postable and be of type income — checked by agency_provider_category_accounts_guard(). There is no formula and no account id a caller supplies: a category selects an accounting behaviour the ledger already supports, it does not describe one.';

comment on column public.agency_provider_categories.is_system is
  'Phase 7. TRUE for the seven categories that predate this migration and are referenced by seeded providers and by historical transactions. Carries one behaviour: a system category cannot be deleted and cannot have its code changed. Its name, description, module and accounts remain revisable, with the change recorded in the revision history.';

comment on column public.agency_provider_categories.allowed_directions is
  'Phase 7, §5. The agency_transaction_types.direction values a service of this category may be configured with. A subset of the four the posting engine implements, never a fifth: "New services must use supported, validated accounting behaviors."';


-- ---------------------------------------------------------------------------
-- 2. The revision history (§3, "Audit history")
--
-- One row per change, holding the before and after of every revisable field.
-- Append-only: a history that can be edited is not a history. INSERT is through
-- the SECURITY DEFINER functions below; nothing is granted UPDATE or DELETE,
-- and the two guards refuse them outright so a future grant cannot open them.
-- ---------------------------------------------------------------------------

create table public.agency_provider_category_revisions (
  id                   uuid primary key default gen_random_uuid(),
  category_id          uuid not null references public.agency_provider_categories(id) on delete restrict,
  category_code        text not null,
  revision             integer not null,
  action               text not null,
  changed_at           timestamptz not null default now(),
  changed_by           uuid references public.profiles(id) on delete restrict,
  reason               text,
  previous_name                  text,
  new_name                       text,
  previous_description           text,
  new_description                text,
  previous_agency_module         text,
  new_agency_module              text,
  previous_income_account_code   text,
  new_income_account_code        text,
  previous_payable_account_code  text,
  new_payable_account_code       text,
  previous_allows_provider_float boolean,
  new_allows_provider_float      boolean,
  previous_allows_cash_payable   boolean,
  new_allows_cash_payable        boolean,
  previous_allowed_directions    text[],
  new_allowed_directions         text[],
  previous_is_active             boolean,
  new_is_active                  boolean,

  constraint agency_provider_category_revisions_action_valid
    check (action = any (array['registered', 'revised', 'activated', 'deactivated'])),
  constraint agency_provider_category_revisions_revision_sane
    check (revision >= 1),
  constraint agency_provider_category_revisions_reason_shape
    check (reason is null
           or (pg_catalog.btrim(reason) = reason
               and pg_catalog.length(reason) between 2 and 500)),
  unique (category_id, revision)
);

comment on table public.agency_provider_category_revisions is
  'Phase 7, F16. The audit history §3 requires: one append-only row per change to a provider category, with the before and after of every revisable field, who made it and why. Written only by register_agency_provider_category(), revise_agency_provider_category() and set_agency_provider_category_active(). UPDATE and DELETE are refused by trigger, not merely ungranted.';

create index agency_provider_category_revisions_category_idx
  on public.agency_provider_category_revisions (category_id, revision desc);


create or replace function public.agency_provider_category_revisions_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception
    'A provider category''s revision history cannot be changed. Record a new revision instead.'
    using errcode = 'P0001';
end;
$$;

comment on function public.agency_provider_category_revisions_append_only() is
  'Phase 7. Refuses UPDATE and DELETE on agency_provider_category_revisions. The history is the evidence of what the accounting configuration was when a transaction posted against it; an editable history is no evidence at all.';

drop trigger if exists agency_provider_category_revisions_no_update
  on public.agency_provider_category_revisions;
create trigger agency_provider_category_revisions_no_update
  before update or delete on public.agency_provider_category_revisions
  for each row execute function public.agency_provider_category_revisions_append_only();


-- ---------------------------------------------------------------------------
-- 3. The accounting guard (§5)
--
-- A category names two accounts by code. This is what makes those names safe:
-- the accounts must exist, be active, be postable, be of the right type and be
-- in the right series, and neither may be a branch cash account.
--
-- The last clause is the one that matters most. A cash account carries a
-- `cash_kind`, and the posting engine moves money between cash accounts by
-- kind. A category whose "commission account" was a till would make every
-- commission posting a cash movement nobody counted.
-- ---------------------------------------------------------------------------

create or replace function public.agency_provider_category_accounts_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  inc record;
  pay record;
begin
  select la.account_type, la.is_postable, la.status, la.name, la.code, la.cash_kind
    into inc
    from public.ledger_accounts la
   where la.code = new.income_account_code;

  if inc is null then
    raise exception
      'There is no account % in the chart. A category must post its commission to an account that already exists.',
      new.income_account_code
      using errcode = 'P0001';
  end if;

  if inc.account_type <> 'income' or not inc.is_postable or inc.status <> 'active' then
    raise exception '% is not an active, postable income account.', inc.name
      using errcode = 'P0001';
  end if;

  if inc.cash_kind is not null then
    raise exception
      '% is a cash account. Commission is income, not a movement of cash.', inc.name
      using errcode = 'P0001';
  end if;

  select la.account_type, la.is_postable, la.status, la.name, la.cash_kind
    into pay
    from public.ledger_accounts la
   where la.code = new.payable_account_code;

  if pay is null then
    raise exception
      'There is no account % in the chart. A category must owe the customer''s money onward through an account that already exists.',
      new.payable_account_code
      using errcode = 'P0001';
  end if;

  if pay.account_type <> 'liability' or not pay.is_postable or pay.status <> 'active' then
    raise exception '% is not an active, postable liability account.', pay.name
      using errcode = 'P0001';
  end if;

  if pay.cash_kind is not null then
    raise exception
      '% is a cash account. What is owed onward is a liability, not cash in hand.', pay.name
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

comment on function public.agency_provider_category_accounts_guard() is
  'Phase 7, §5. Refuses a provider category whose income or payable account does not exist, is not active and postable, is of the wrong type, or is a branch cash account. This is what makes a data-driven category safe: it chooses among the accounting behaviours the chart already supports and cannot describe a new one.';

drop trigger if exists agency_provider_categories_accounts_guard
  on public.agency_provider_categories;
create trigger agency_provider_categories_accounts_guard
  before insert or update of income_account_code, payable_account_code
  on public.agency_provider_categories
  for each row execute function public.agency_provider_category_accounts_guard();


-- A system category's code is immutable, and no category may be renamed in
-- `code`: `agency_service_providers.category` references it, and a posted
-- transaction's category must mean the same thing for ever.
create or replace function public.agency_provider_category_code_is_stable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.code is distinct from old.code then
    raise exception
      'A category''s code is its identity and cannot change. Change its name instead, or register a new category and deactivate this one.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

comment on function public.agency_provider_category_code_is_stable() is
  'Phase 7. Refuses a change to agency_provider_categories.code. §8: "Provider renaming does not break historical references" — the same holds one level up, and the ON UPDATE RESTRICT foreign key would refuse it anyway for a referenced category. This states it for every category, referenced or not, so the refusal is the same sentence in both cases.';

drop trigger if exists agency_provider_categories_code_stable
  on public.agency_provider_categories;
create trigger agency_provider_categories_code_stable
  before update on public.agency_provider_categories
  for each row execute function public.agency_provider_category_code_is_stable();


-- A category is never deleted. Both foreign keys — from the providers and from
-- the revision history — already refuse it, but they refuse it with a
-- constraint name, and the one the reader hits first is the history's. §8:
-- "A provider with financial history must not be destructively deleted." The
-- same holds of the category that decides where that history posted, so the
-- refusal says so in a sentence rather than naming a table.
create or replace function public.agency_provider_category_is_never_deleted()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception
    'A provider category is never deleted: posted transactions and the revision history refer to it. Deactivate it instead, which stops new providers and leaves every report intact.'
    using errcode = 'P0001';
end;
$$;

comment on function public.agency_provider_category_is_never_deleted() is
  'Phase 7, §8. Refuses DELETE on agency_provider_categories. The two RESTRICT foreign keys would refuse it anyway; this makes the refusal a sentence the Owner can act on rather than a constraint name, and makes it the same sentence whether or not any provider has been registered yet.';

drop trigger if exists agency_provider_categories_no_delete
  on public.agency_provider_categories;
create trigger agency_provider_categories_no_delete
  before delete on public.agency_provider_categories
  for each row execute function public.agency_provider_category_is_never_deleted();


drop trigger if exists agency_provider_categories_set_updated_at
  on public.agency_provider_categories;
create trigger agency_provider_categories_set_updated_at
  before update on public.agency_provider_categories
  for each row execute function public.set_updated_at();


-- A trigger function is reached by the trigger, never by a caller. PostgreSQL
-- grants EXECUTE on a new function to PUBLIC by default, which would put all
-- four of these on the Data API's surface for `anon` as well as
-- `authenticated` — and `tests/db/security.test.ts` asserts that exactly two
-- functions are anonymously executable. Revoking changes nothing about how
-- the triggers fire: a trigger runs with the privileges of the table's owner,
-- not of whoever issued the statement.
revoke all on function public.agency_provider_category_revisions_append_only()
  from public, anon, authenticated;
revoke all on function public.agency_provider_category_accounts_guard()
  from public, anon, authenticated;
revoke all on function public.agency_provider_category_code_is_stable()
  from public, anon, authenticated;
revoke all on function public.agency_provider_category_is_never_deleted()
  from public, anon, authenticated;


-- ---------------------------------------------------------------------------
-- 4. Seed the seven, with exactly the behaviour they have today
--
-- Modules: Phase 6's D2 partition, stated per row.
-- Accounts: the two `CASE` expressions of `20261121000200`, read off per row.
-- Float models: what the seeded providers of that category actually use —
-- `agency_banking` and `school_fees` are cash_payable, the rest float — but
-- both are admitted everywhere, because the baseline admitted both everywhere
-- and narrowing it here would refuse a provider that can be registered today.
-- Directions: all four, for the same reason.
-- ---------------------------------------------------------------------------

insert into public.agency_provider_categories
  (code, name, description, agency_module,
   income_account_code, payable_account_code, is_system, sort_order)
values
  ('mobile_money', 'Mobile Money',
   'Wallet deposits and withdrawals served on a mobile network operator''s behalf, against electronic float the operator advances.',
   'mobile_money', '4510', '2290', true, 10),

  ('agency_banking', 'Agent Banking',
   'Deposits and withdrawals served on a bank''s behalf at the counter. The business holds the customer''s cash and owes it to the bank.',
   'banking', '4520', '2220', true, 20),

  ('utility', 'Utilities',
   'Electricity, water and similar bills collected on a utility''s behalf.',
   'banking', '4530', '2290', true, 30),

  ('school_fees', 'School fees',
   'Fees collected on an institution''s behalf and owed onward to it.',
   'banking', '4540', '2210', true, 40),

  ('tv_subscription', 'TV subscriptions',
   'Pay-television subscriptions collected on a broadcaster''s behalf.',
   'banking', '4550', '2290', true, 50),

  ('airtime_data', 'Airtime & data',
   'Airtime and data bundles sold on an operator''s behalf. Commission is recognised at the point of sale.',
   'banking', '4560', '2290', true, 60),

  ('other', 'Other services',
   'An agency service that fits none of the other categories. Its commission and payable go to the general agency accounts.',
   'banking', '4590', '2290', true, 90)
on conflict (code) do nothing;


-- One `registered` revision per seeded category, so the history is complete
-- from the first row rather than starting at the first change somebody made.
insert into public.agency_provider_category_revisions
  (category_id, category_code, revision, action, reason,
   new_name, new_description, new_agency_module,
   new_income_account_code, new_payable_account_code,
   new_allows_provider_float, new_allows_cash_payable,
   new_allowed_directions, new_is_active)
select c.id, c.code, 1, 'registered',
       'Seeded by migration 20261204160000 with the behaviour the seven-value CHECK and the two CASE helpers gave this category before Phase 7.',
       c.name, c.description, c.agency_module,
       c.income_account_code, c.payable_account_code,
       c.allows_provider_float, c.allows_cash_payable,
       c.allowed_directions, c.is_active
  from public.agency_provider_categories c
 where c.is_system
   and not exists (select 1 from public.agency_provider_category_revisions r
                    where r.category_id = c.id);


-- ---------------------------------------------------------------------------
-- 5. The CHECK becomes a foreign key
--
-- Seeded first, so every existing provider row validates unchanged. ON UPDATE
-- RESTRICT as well as ON DELETE RESTRICT: a referenced category can be
-- deactivated, never deleted, and never renamed in `code`.
-- ---------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_catalog.pg_constraint
              where conname = 'agency_providers_category_valid'
                and conrelid = 'public.agency_service_providers'::regclass) then
    alter table public.agency_service_providers
      drop constraint agency_providers_category_valid;
  end if;

  if not exists (select 1 from pg_catalog.pg_constraint
                  where conname = 'agency_providers_category_registered'
                    and conrelid = 'public.agency_service_providers'::regclass) then
    alter table public.agency_service_providers
      add constraint agency_providers_category_registered
      foreign key (category)
      references public.agency_provider_categories(code)
      on update restrict on delete restrict;
  end if;
end $$;

comment on column public.agency_service_providers.category is
  'Phase 4A, made data-driven in Phase 7 (F16). References agency_provider_categories(code) ON UPDATE RESTRICT ON DELETE RESTRICT. Was a CHECK over seven literals, which made a new category a migration. The seven are seeded as is_system rows, so every historical provider row and every posted transaction''s category still means what it meant.';


-- ---------------------------------------------------------------------------
-- 6. The two CASE helpers become reads of the table
--
-- Same signature, same return, same grants, so every caller is unchanged.
-- `stable` rather than `immutable` now that they read a table — which is the
-- honest volatility, and neither is used in an index or a CHECK (asserted in
-- §10 below, so a later one cannot be added without this migration's test
-- failing).
--
-- An INACTIVE category still resolves. These two answer "where does a provider
-- of this category post", and a provider registered under a category that was
-- later retired must keep posting to the same accounts — §8: "Renaming,
-- revising or deactivating a provider must not rewrite historical
-- transactions." Whether a category may be used for a NEW provider is a
-- separate question, asked by register_agency_provider() in §8 below.
-- ---------------------------------------------------------------------------

create or replace function public.agency_category_income_code(p_category text)
returns text
language sql
stable
set search_path = ''
as $$
  select c.income_account_code
    from public.agency_provider_categories c
   where c.code = p_category;
$$;

comment on function public.agency_category_income_code(text) is
  'Operational task 1, made data-driven in Phase 7 (F16). The 4500-series commission account a provider of this category credits, read from agency_provider_categories. The category decides the account so that a bank''s commission cannot be filed under mobile money, which agency_provider_accounts_guard() cannot detect because both are postable 45-series income accounts. Resolves for an inactive category too: a provider registered under a retired category keeps posting where it always posted.';

create or replace function public.agency_category_payable_code(p_category text)
returns text
language sql
stable
set search_path = ''
as $$
  select c.payable_account_code
    from public.agency_provider_categories c
   where c.code = p_category;
$$;

comment on function public.agency_category_payable_code(text) is
  'Operational task 1, made data-driven in Phase 7 (F16). The 2200-series liability a cash_payable provider of this category owes the customer''s money onward through, read from agency_provider_categories. Read only for cash_payable providers; a provider_float provider must carry no payable account at all.';

revoke all on function public.agency_category_income_code(text) from public, anon;
revoke all on function public.agency_category_payable_code(text) from public, anon;
grant execute on function public.agency_category_income_code(text) to authenticated;
grant execute on function public.agency_category_payable_code(text) to authenticated;


-- The module a category belongs to, for the one place SQL needs it: the report
-- views' scope predicate. The application reads the table directly.
create or replace function public.agency_category_module(p_category text)
returns text
language sql
stable
set search_path = ''
as $$
  select c.agency_module
    from public.agency_provider_categories c
   where c.code = p_category;
$$;

comment on function public.agency_category_module(text) is
  'Phase 7, §3. Which Agency module a provider category belongs to: banking or mobile_money. Read from agency_provider_categories, which constrains it to those two. Module membership is never derived from a provider''s name or code.';

revoke all on function public.agency_category_module(text) from public, anon;
grant execute on function public.agency_category_module(text) to authenticated;


-- ---------------------------------------------------------------------------
-- 7. Row level security
--
-- Select with `agency:reports`, the same capability
-- `agency_service_providers` takes — a reader who may not see the providers has
-- no use for the categories, and the category list says what lines of business
-- the company is in.
--
-- No INSERT, UPDATE or DELETE policy at all. Every write goes through the
-- SECURITY DEFINER functions in §8, which is how every other agency
-- configuration table is written.
-- ---------------------------------------------------------------------------

alter table public.agency_provider_categories enable row level security;
alter table public.agency_provider_category_revisions enable row level security;

drop policy if exists agency_provider_categories_select_with_permission
  on public.agency_provider_categories;
create policy agency_provider_categories_select_with_permission
  on public.agency_provider_categories
  for select to authenticated
  using ((select public.user_has_permission('agency:reports')));

drop policy if exists agency_provider_category_revisions_select_with_permission
  on public.agency_provider_category_revisions;
create policy agency_provider_category_revisions_select_with_permission
  on public.agency_provider_category_revisions
  for select to authenticated
  using ((select public.user_has_permission('agency:reports')));

revoke all on table public.agency_provider_categories from anon, authenticated;
revoke all on table public.agency_provider_category_revisions from anon, authenticated;
grant select on table public.agency_provider_categories to authenticated;
grant select on table public.agency_provider_category_revisions to authenticated;


-- ---------------------------------------------------------------------------
-- 7A. The two reading views
--
-- `security_invoker`, so the policies above decide what comes back. Both exist
-- so a screen does not have to count or join: the Owner's register needs the
-- provider count beside each category it offers to retire, and the history
-- needs the actor's name rather than a UUID.
-- ---------------------------------------------------------------------------

create or replace view public.agency_provider_category_register
  with (security_invoker = true) as
select
  c.id,
  c.code,
  c.name,
  c.description,
  c.agency_module,
  c.income_account_code,
  inc.name as income_account_name,
  c.payable_account_code,
  pay.name as payable_account_name,
  c.allows_provider_float,
  c.allows_cash_payable,
  c.allowed_directions,
  c.is_active,
  c.is_system,
  c.sort_order,
  coalesce(p.provider_count, 0)::integer   as provider_count,
  coalesce(p.active_provider_count, 0)::integer as active_provider_count,
  c.created_at,
  c.updated_at
from public.agency_provider_categories c
left join public.ledger_accounts inc on inc.code = c.income_account_code
left join public.ledger_accounts pay on pay.code = c.payable_account_code
left join (
  select sp.category,
         pg_catalog.count(*)                                    as provider_count,
         pg_catalog.count(*) filter (where sp.is_active)         as active_provider_count
    from public.agency_service_providers sp
   group by sp.category
) p on p.category = c.code;

comment on view public.agency_provider_category_register is
  'Phase 7, F16. The provider categories as the Owner''s configuration screen reads them: each category with the names of the two accounts it posts through and how many providers are registered under it. security_invoker, so agency_provider_categories'' own select policy decides what comes back.';

revoke all on table public.agency_provider_category_register from anon, authenticated;
grant select on table public.agency_provider_category_register to authenticated;


create or replace view public.agency_provider_category_history
  with (security_invoker = true) as
select
  r.id,
  r.category_id,
  r.category_code,
  r.revision,
  r.action,
  r.changed_at,
  r.changed_by,
  pr.full_name as changed_by_name,
  r.reason,
  r.previous_name, r.new_name,
  r.previous_description, r.new_description,
  r.previous_agency_module, r.new_agency_module,
  r.previous_income_account_code, r.new_income_account_code,
  r.previous_payable_account_code, r.new_payable_account_code,
  r.previous_allows_provider_float, r.new_allows_provider_float,
  r.previous_allows_cash_payable, r.new_allows_cash_payable,
  r.previous_allowed_directions, r.new_allowed_directions,
  r.previous_is_active, r.new_is_active
from public.agency_provider_category_revisions r
left join public.profiles pr on pr.id = r.changed_by;

comment on view public.agency_provider_category_history is
  'Phase 7, F16. A provider category''s audit history with the actor named, for the screen. security_invoker; the underlying table''s select policy applies.';

revoke all on table public.agency_provider_category_history from anon, authenticated;
grant select on table public.agency_provider_category_history to authenticated;


-- ---------------------------------------------------------------------------
-- 8. The three write functions
--
-- `agency:providers`, which is the Owner's. §9: "The Owner retains sensitive
-- approval and activation capabilities" and "The Secretary records legitimate
-- transactions but cannot independently configure privileged financial rules."
--
-- A category decides which income account a commission credits and which
-- module a provider appears in. That is accounting configuration, so it sits
-- where the float facility and the service limits sit, and deliberately NOT
-- under Phase 6's `agency:provider_registration` — which §4 of the Phase 6
-- handover narrowed to exactly two functions so that holding it could not
-- become holding the configuration.
-- ---------------------------------------------------------------------------

create or replace function public.register_agency_provider_category(
  p_code                  text,
  p_name                  text,
  p_agency_module         text,
  p_income_account_code   text,
  p_payable_account_code  text,
  p_description           text    default null,
  p_allows_provider_float boolean default true,
  p_allows_cash_payable   boolean default true,
  p_allowed_directions    text[]  default null,
  p_reason                text    default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_code  text;
  v_name  text;
  v_dirs  text[];
  v_id    uuid;
begin
  if auth.uid() is not null
     and not (select public.user_has_permission('agency:providers')) then
    raise exception 'Not authorized to configure agency provider categories.'
      using errcode = '42501';
  end if;

  select p.id into v_actor from public.profiles p where p.auth_user_id = auth.uid();

  v_code := pg_catalog.lower(nullif(pg_catalog.btrim(coalesce(p_code, '')), ''));
  v_name := nullif(pg_catalog.btrim(coalesce(p_name, '')), '');

  if v_code is null then
    raise exception
      'A category needs a short code, such as insurance or pension.'
      using errcode = 'P0001';
  end if;

  if v_code !~ '^[a-z][a-z0-9_]{1,31}$' then
    raise exception
      '% is not a usable category code: use 2 to 32 lower-case letters, digits or underscores, starting with a letter, such as insurance or bus_ticketing.',
      v_code
      using errcode = 'P0001';
  end if;

  if v_name is null then
    raise exception 'A category needs a name.' using errcode = 'P0001';
  end if;

  if exists (select 1 from public.agency_provider_categories where code = v_code) then
    raise exception
      'A category with the code % already exists. Revise that one, or choose another code.',
      v_code
      using errcode = 'P0001';
  end if;

  if p_agency_module is null or p_agency_module not in ('banking', 'mobile_money') then
    raise exception
      'A category belongs to Agent Banking (banking) or to Mobile Money (mobile_money). % is neither, and a category with no module would appear in no module''s screens or reports.',
      coalesce(p_agency_module, 'nothing')
      using errcode = 'P0001';
  end if;

  if coalesce(p_allows_provider_float, false) = false
     and coalesce(p_allows_cash_payable, false) = false then
    raise exception
      'A category must admit at least one float model, or no provider could be registered under it.'
      using errcode = 'P0001';
  end if;

  v_dirs := coalesce(p_allowed_directions,
                     array['deposit', 'withdrawal', 'payment', 'transfer']);

  if not (v_dirs <@ array['deposit', 'withdrawal', 'payment', 'transfer'])
     or pg_catalog.cardinality(v_dirs) = 0 then
    raise exception
      'A service is a deposit, a withdrawal, a payment or a transfer. A category may admit any of those four and nothing else.'
      using errcode = 'P0001';
  end if;

  -- The accounts are checked by the trigger, whose refusals name the account.
  insert into public.agency_provider_categories
    (code, name, description, agency_module,
     income_account_code, payable_account_code,
     allows_provider_float, allows_cash_payable, allowed_directions,
     is_active, is_system, created_by, updated_by)
  values
    (v_code, v_name, nullif(pg_catalog.btrim(coalesce(p_description, '')), ''),
     p_agency_module,
     pg_catalog.btrim(coalesce(p_income_account_code, '')),
     pg_catalog.btrim(coalesce(p_payable_account_code, '')),
     coalesce(p_allows_provider_float, true),
     coalesce(p_allows_cash_payable, true),
     v_dirs,
     true, false, v_actor, v_actor)
  returning id into v_id;

  insert into public.agency_provider_category_revisions
    (category_id, category_code, revision, action, changed_by, reason,
     new_name, new_description, new_agency_module,
     new_income_account_code, new_payable_account_code,
     new_allows_provider_float, new_allows_cash_payable,
     new_allowed_directions, new_is_active)
  select v_id, c.code, 1, 'registered', v_actor,
         nullif(pg_catalog.btrim(coalesce(p_reason, '')), ''),
         c.name, c.description, c.agency_module,
         c.income_account_code, c.payable_account_code,
         c.allows_provider_float, c.allows_cash_payable,
         c.allowed_directions, c.is_active
    from public.agency_provider_categories c
   where c.id = v_id;

  return v_id;
end;
$$;

comment on function public.register_agency_provider_category(text, text, text, text, text, text, boolean, boolean, text[], text) is
  'Phase 7, F16. Registers a new agency provider category: its code, name, Agency module, the two accounting accounts it posts through, which float models and directions it admits. Takes agency:providers — the Owner''s — because a category decides which income account a commission credits. The accounts are validated against the chart by agency_provider_category_accounts_guard(), so no mapping can be invented. Records revision 1 in the audit history.';

revoke all on function public.register_agency_provider_category(text, text, text, text, text, text, boolean, boolean, text[], text) from public, anon;
grant execute on function public.register_agency_provider_category(text, text, text, text, text, text, boolean, boolean, text[], text) to authenticated;


create or replace function public.revise_agency_provider_category(
  p_code                  text,
  p_name                  text    default null,
  p_description           text    default null,
  p_agency_module         text    default null,
  p_income_account_code   text    default null,
  p_payable_account_code  text    default null,
  p_allows_provider_float boolean default null,
  p_allows_cash_payable   boolean default null,
  p_allowed_directions    text[]  default null,
  p_reason                text    default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_old   public.agency_provider_categories;
  v_new   public.agency_provider_categories;
  v_rev   integer;
begin
  if auth.uid() is not null
     and not (select public.user_has_permission('agency:providers')) then
    raise exception 'Not authorized to configure agency provider categories.'
      using errcode = '42501';
  end if;

  select p.id into v_actor from public.profiles p where p.auth_user_id = auth.uid();

  select * into v_old
    from public.agency_provider_categories
   where code = pg_catalog.lower(pg_catalog.btrim(coalesce(p_code, '')))
     for update;

  if v_old.id is null then
    raise exception 'There is no category with the code %.',
      coalesce(p_code, 'nothing') using errcode = 'P0001';
  end if;

  if p_agency_module is not null
     and p_agency_module not in ('banking', 'mobile_money') then
    raise exception
      'A category belongs to Agent Banking (banking) or to Mobile Money (mobile_money). % is neither.',
      p_agency_module
      using errcode = 'P0001';
  end if;

  if p_allowed_directions is not null
     and (not (p_allowed_directions <@ array['deposit', 'withdrawal', 'payment', 'transfer'])
          or pg_catalog.cardinality(p_allowed_directions) = 0) then
    raise exception
      'A service is a deposit, a withdrawal, a payment or a transfer. A category may admit any of those four and nothing else.'
      using errcode = 'P0001';
  end if;

  -- A float model cannot be withdrawn from under a provider already using it.
  -- Nothing here rewrites a provider; the refusal is what keeps that true.
  if coalesce(p_allows_provider_float, v_old.allows_provider_float) = false
     and exists (select 1 from public.agency_service_providers sp
                  where sp.category = v_old.code
                    and sp.float_model = 'provider_float') then
    raise exception
      'A provider of this category already holds electronic float, so the category must keep admitting it. Deactivate the category instead to stop new registrations.'
      using errcode = 'P0001';
  end if;

  if coalesce(p_allows_cash_payable, v_old.allows_cash_payable) = false
     and exists (select 1 from public.agency_service_providers sp
                  where sp.category = v_old.code
                    and sp.float_model = 'cash_payable') then
    raise exception
      'A provider of this category already owes the customer''s cash onward, so the category must keep admitting it. Deactivate the category instead to stop new registrations.'
      using errcode = 'P0001';
  end if;

  update public.agency_provider_categories
     set name = coalesce(nullif(pg_catalog.btrim(coalesce(p_name, '')), ''), name),
         description = case
           when p_description is null then description
           else nullif(pg_catalog.btrim(p_description), '')
         end,
         agency_module = coalesce(p_agency_module, agency_module),
         income_account_code = coalesce(
           nullif(pg_catalog.btrim(coalesce(p_income_account_code, '')), ''),
           income_account_code),
         payable_account_code = coalesce(
           nullif(pg_catalog.btrim(coalesce(p_payable_account_code, '')), ''),
           payable_account_code),
         allows_provider_float = coalesce(p_allows_provider_float, allows_provider_float),
         allows_cash_payable = coalesce(p_allows_cash_payable, allows_cash_payable),
         allowed_directions = coalesce(p_allowed_directions, allowed_directions),
         updated_by = v_actor
   where id = v_old.id
  returning * into v_new;

  -- Nothing changed: no revision, and no claim that one was recorded.
  if v_new.name = v_old.name
     and v_new.description is not distinct from v_old.description
     and v_new.agency_module = v_old.agency_module
     and v_new.income_account_code = v_old.income_account_code
     and v_new.payable_account_code = v_old.payable_account_code
     and v_new.allows_provider_float = v_old.allows_provider_float
     and v_new.allows_cash_payable = v_old.allows_cash_payable
     and v_new.allowed_directions = v_old.allowed_directions then
    raise exception
      'Nothing was changed. Enter at least one new value, or leave the category as it is.'
      using errcode = 'P0001';
  end if;

  select coalesce(pg_catalog.max(revision), 0) + 1 into v_rev
    from public.agency_provider_category_revisions
   where category_id = v_old.id;

  insert into public.agency_provider_category_revisions
    (category_id, category_code, revision, action, changed_by, reason,
     previous_name, new_name,
     previous_description, new_description,
     previous_agency_module, new_agency_module,
     previous_income_account_code, new_income_account_code,
     previous_payable_account_code, new_payable_account_code,
     previous_allows_provider_float, new_allows_provider_float,
     previous_allows_cash_payable, new_allows_cash_payable,
     previous_allowed_directions, new_allowed_directions,
     previous_is_active, new_is_active)
  values
    (v_old.id, v_old.code, v_rev, 'revised', v_actor,
     nullif(pg_catalog.btrim(coalesce(p_reason, '')), ''),
     v_old.name, v_new.name,
     v_old.description, v_new.description,
     v_old.agency_module, v_new.agency_module,
     v_old.income_account_code, v_new.income_account_code,
     v_old.payable_account_code, v_new.payable_account_code,
     v_old.allows_provider_float, v_new.allows_provider_float,
     v_old.allows_cash_payable, v_new.allows_cash_payable,
     v_old.allowed_directions, v_new.allowed_directions,
     v_old.is_active, v_new.is_active);

  return v_old.id;
end;
$$;

comment on function public.revise_agency_provider_category(text, text, text, text, text, text, boolean, boolean, text[], text) is
  'Phase 7, F16. Revises a provider category. A NULL argument leaves that field alone, so a correction to one field cannot silently rewrite the rest. The code is never revisable. Withdrawing a float model a registered provider already uses is refused — deactivate the category instead. Every change is recorded in agency_provider_category_revisions with its before and after. Takes agency:providers.';

revoke all on function public.revise_agency_provider_category(text, text, text, text, text, text, boolean, boolean, text[], text) from public, anon;
grant execute on function public.revise_agency_provider_category(text, text, text, text, text, text, boolean, boolean, text[], text) to authenticated;


create or replace function public.set_agency_provider_category_active(
  p_code   text,
  p_active boolean,
  p_reason text default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_old   public.agency_provider_categories;
  v_rev   integer;
begin
  if auth.uid() is not null
     and not (select public.user_has_permission('agency:providers')) then
    raise exception 'Not authorized to configure agency provider categories.'
      using errcode = '42501';
  end if;

  select p.id into v_actor from public.profiles p where p.auth_user_id = auth.uid();

  select * into v_old
    from public.agency_provider_categories
   where code = pg_catalog.lower(pg_catalog.btrim(coalesce(p_code, '')))
     for update;

  if v_old.id is null then
    raise exception 'There is no category with the code %.',
      coalesce(p_code, 'nothing') using errcode = 'P0001';
  end if;

  if p_active is null then
    raise exception 'Say whether the category is to be active or inactive.'
      using errcode = 'P0001';
  end if;

  if v_old.is_active = p_active then
    raise exception 'That category is already %.',
      case when p_active then 'active' else 'inactive' end
      using errcode = 'P0001';
  end if;

  -- Deactivating is allowed with providers registered: §8 requires inactive
  -- configuration to stay reportable, and the providers themselves are
  -- governed by their own is_active. What deactivation stops is NEW providers
  -- under this category, which register_agency_provider() enforces below.
  update public.agency_provider_categories
     set is_active = p_active, updated_by = v_actor
   where id = v_old.id;

  select coalesce(pg_catalog.max(revision), 0) + 1 into v_rev
    from public.agency_provider_category_revisions
   where category_id = v_old.id;

  insert into public.agency_provider_category_revisions
    (category_id, category_code, revision, action, changed_by, reason,
     previous_is_active, new_is_active)
  values
    (v_old.id, v_old.code, v_rev,
     case when p_active then 'activated' else 'deactivated' end,
     v_actor, nullif(pg_catalog.btrim(coalesce(p_reason, '')), ''),
     v_old.is_active, p_active);

  return v_old.id;
end;
$$;

comment on function public.set_agency_provider_category_active(text, boolean, text) is
  'Phase 7, F16. Activates or deactivates a provider category. An inactive category admits no new provider and is not offered on the registration screen; every provider already registered under it keeps working, and its history stays reportable — §8. A category is never deleted: the foreign key from agency_service_providers refuses it, and this is the control that replaces deletion. Takes agency:providers.';

revoke all on function public.set_agency_provider_category_active(text, boolean, text) from public, anon;
grant execute on function public.set_agency_provider_category_active(text, boolean, text) to authenticated;


-- ---------------------------------------------------------------------------
-- 9. `register_agency_provider()` reads the registry
--
-- Two changes, and nothing else about the function moves:
--
--   a. the classification check becomes a lookup, and its refusal names the
--      categories that are actually configured rather than the seven that were
--      compiled in;
--   b. the float model is checked against what the category admits.
--
-- (b) is the substance of §5's "New services must use supported, validated
-- accounting behaviors": a category that owes money onward through 2210 should
-- not be registering a provider that holds electronic float, and before Phase 7
-- nothing said so.
-- ---------------------------------------------------------------------------

create or replace function public.register_agency_provider(
  p_code                text,
  p_name                text,
  p_category            text,
  p_float_model         text,
  p_commission_model    text,
  p_commission_source   text    default 'configured',
  p_commission_rate_bps integer default null,
  p_commission_fixed    bigint  default null,
  p_terms_reference     text    default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor      uuid;
  v_code       text;
  v_name       text;
  v_ref        text;
  v_income     uuid;
  v_payable    uuid;
  v_income_cd  text;
  v_payable_cd text;
  v_id         uuid;
  -- Phase 7, F16. The category is a row now, so it is read once and then
  -- asked about, rather than matched against seven literals.
  v_cat        public.agency_provider_categories;
  v_offered    text;
begin
  if auth.uid() is not null
     and not (select public.user_has_permission('agency:provider_registration'))
     and not (select public.user_has_permission('agency:providers')) then
    raise exception 'Not authorized to register an agency provider.'
      using errcode = '42501';
  end if;

  v_actor := public.current_profile_id();

  -- --- The identifiers -----------------------------------------------------
  -- Upper-cased rather than refused, because a provider code is an identifier
  -- the Owner types and `equity` is not a different partner from `EQUITY`.
  v_code := pg_catalog.upper(nullif(pg_catalog.btrim(coalesce(p_code, '')), ''));
  v_name := nullif(pg_catalog.btrim(coalesce(p_name, '')), '');
  v_ref  := nullif(pg_catalog.btrim(coalesce(p_terms_reference, '')), '');

  if v_code is null then
    raise exception 'A provider needs a short code, such as EQUITY.'
      using errcode = 'P0001';
  end if;

  if v_code !~ '^[A-Z0-9_]{2,32}$' then
    raise exception
      '% is not a usable provider code: use 2 to 32 letters, digits or underscores, such as EQUITY or CENTENARY.',
      v_code
      using errcode = 'P0001';
  end if;

  if v_name is null then
    raise exception 'A provider needs a name.' using errcode = 'P0001';
  end if;

  if exists (select 1 from public.agency_service_providers where code = v_code) then
    raise exception
      'A provider with the code % is already registered. Edit that one, or choose another code.',
      v_code
      using errcode = 'P0001';
  end if;

  -- --- The classification, a lookup since Phase 7 (F16) --------------------
  -- Checked here, before the accounts are looked up, so the refusal names the
  -- argument that was wrong rather than reporting a missing ledger account.
  --
  -- The refusal names the categories that are actually configured, which is
  -- the point of F16: the seven it used to list were compiled in, so a
  -- category the Owner registered last week could not appear in the sentence
  -- telling them what they may use.
  select * into v_cat
    from public.agency_provider_categories
   where code = p_category;

  if v_cat.id is null then
    select pg_catalog.string_agg(c.code, ', ' order by c.sort_order, c.code)
      into v_offered
      from public.agency_provider_categories c
     where c.is_active;

    raise exception
      '% is not a provider category. Use one of: %.',
      coalesce(p_category, 'nothing'), coalesce(v_offered, 'none configured')
      using errcode = 'P0001';
  end if;

  -- A retired category admits no new provider. Its existing providers keep
  -- working and its history stays reportable — §8 — so this is the only thing
  -- deactivation does.
  if not v_cat.is_active then
    raise exception
      'The category % is no longer offered, so no new provider can be registered under it. Its existing providers and their history are unaffected.',
      v_cat.name
      using errcode = 'P0001';
  end if;

  if p_float_model is null or p_float_model not in ('provider_float', 'cash_payable') then
    raise exception
      'A provider either holds electronic float the partner advanced (provider_float) or holds the customer''s cash and owes it onward (cash_payable). % is neither.',
      coalesce(p_float_model, 'nothing')
      using errcode = 'P0001';
  end if;

  -- Phase 7, §5: "New services must use supported, validated accounting
  -- behaviors." A category that owes the customer's money onward through 2210
  -- has no business registering a provider that holds electronic float, and
  -- before Phase 7 nothing said so, because a category could not say anything.
  if p_float_model = 'provider_float' and not v_cat.allows_provider_float then
    raise exception
      'Providers in % hold the customer''s cash and owe it onward; they do not hold electronic float.',
      v_cat.name
      using errcode = 'P0001';
  end if;

  if p_float_model = 'cash_payable' and not v_cat.allows_cash_payable then
    raise exception
      'Providers in % hold electronic float the partner advanced; they do not hold the customer''s cash.',
      v_cat.name
      using errcode = 'P0001';
  end if;

  if p_commission_model is null or p_commission_model not in ('immediate', 'deferred') then
    raise exception
      'Commission is recognised either at the point of sale (immediate) or accrued and cleared when the partner remits (deferred). % is neither.',
      coalesce(p_commission_model, 'nothing')
      using errcode = 'P0001';
  end if;

  if p_commission_source is null or p_commission_source not in ('configured', 'reported') then
    raise exception
      'Commission is either computed from terms held here (configured) or read off the partner''s statement (reported). % is neither.',
      coalesce(p_commission_source, 'nothing')
      using errcode = 'P0001';
  end if;

  -- --- The commission proposal --------------------------------------------
  -- A `reported` provider must carry no rate: there is a CHECK that says so,
  -- and a clear sentence beats a constraint violation three frames down.
  if p_commission_source = 'reported'
     and (p_commission_rate_bps is not null or p_commission_fixed is not null) then
    raise exception
      '% reports its own commission, so no rate is held here. Register it with no rate, or record the terms as configured.',
      v_name
      using errcode = 'P0001';
  end if;

  if p_commission_rate_bps is not null
     and (p_commission_rate_bps < 0 or p_commission_rate_bps > 10000) then
    -- `p_commission_rate_bps` is kept off the start of its line deliberately.
    -- `tests/integration/migrations.test.ts` reads a line that begins with a
    -- `_bps` identifier as a column declaration and asserts the next word is
    -- `integer`; a line holding only this argument makes it read `using` as
    -- that column's type and fail. The rule it is enforcing is a good one, so
    -- the formatting bends rather than the rule.
    raise exception
      'A commission rate of % basis points is not a rate: 0 to 10000 basis points is 0%% to 100%%.', p_commission_rate_bps
      using errcode = 'P0001';
  end if;

  if p_commission_fixed is not null and p_commission_fixed < 0 then
    raise exception 'A fixed commission cannot be negative.' using errcode = 'P0001';
  end if;

  -- --- The accounts -------------------------------------------------------
  v_income_cd := public.agency_category_income_code(p_category);

  select la.id into v_income
  from public.ledger_accounts la
  where la.code = v_income_cd and la.is_postable and la.status = 'active';

  if v_income is null then
    raise exception
      'The chart of accounts has no active, postable account % for % commission, so there is nowhere to recognise it.',
      v_income_cd, p_category
      using errcode = 'P0001';
  end if;

  if p_float_model = 'cash_payable' then
    v_payable_cd := public.agency_category_payable_code(p_category);

    select la.id into v_payable
    from public.ledger_accounts la
    where la.code = v_payable_cd and la.is_postable and la.status = 'active';

    if v_payable is null then
      raise exception
        'The chart of accounts has no active, postable liability % to hold the customer''s money for %, so a cash-payable provider cannot be registered against it.',
        v_payable_cd, p_category
        using errcode = 'P0001';
    end if;
  end if;

  -- --- The row ------------------------------------------------------------
  -- `is_provisional` and `is_active` are written here and are not arguments.
  -- Registration records a partner; it does not switch on its money.
  insert into public.agency_service_providers (
    code, name, category, float_model,
    income_account_id, payable_account_id,
    commission_model, commission_source,
    commission_rate_bps, commission_fixed,
    is_provisional, is_active,
    terms_reference, registered_by, registered_at
  )
  values (
    v_code, v_name, p_category, p_float_model,
    v_income, v_payable,
    p_commission_model, p_commission_source,
    p_commission_rate_bps, p_commission_fixed,
    true, false,
    v_ref, v_actor, pg_catalog.now()
  )
  returning id into v_id;

  return v_id;
end;
$$;

comment on function public.register_agency_provider(text, text, text, text, text, text, integer, bigint, text) is
  'Operational task 1, decision C; widened in Phase 6 (D4) to admit agency:provider_registration, and made data-driven in Phase 7 (F16). Registers one provisional, inactive provider whose commission terms are a proposal nothing may be posted against until approve_agency_provider_terms() accepts them. The category is looked up in agency_provider_categories rather than matched against seven literals: an unconfigured or inactive category is refused, and the float model must be one the category admits.';

revoke all on function public.register_agency_provider(text, text, text, text, text, text, integer, bigint, text) from public, anon;
grant execute on function public.register_agency_provider(text, text, text, text, text, text, integer, bigint, text) to authenticated;


-- ---------------------------------------------------------------------------
-- 10. What this migration asserts about itself
-- ---------------------------------------------------------------------------

do $$
declare
  v_count   integer;
  v_def     text;
  v_missing text;
begin
  -- a. The seven are seeded, all is_system, all active, and the partition is
  --    exactly Phase 6's.
  select count(*) into v_count from public.agency_provider_categories;
  if v_count < 7 then
    raise exception 'Expected the seven baseline categories; found %.', v_count;
  end if;

  -- Seeded active. Asked of the registration revision rather than of the row,
  -- because by the time this migration is re-run against a database somebody
  -- has been using, the Owner may legitimately have retired a category — and
  -- an assertion that forbade that would be asserting a policy nobody set.
  if exists (select 1 from public.agency_provider_category_revisions r
              join public.agency_provider_categories c on c.id = r.category_id
             where c.is_system and r.revision = 1 and r.new_is_active is not true) then
    raise exception 'A baseline category was seeded inactive.';
  end if;

  if (select count(*) from public.agency_provider_categories
       where agency_module = 'mobile_money' and is_system) <> 1 then
    raise exception
      'Phase 6 D2 puts exactly one baseline category in Mobile Money; the seed does not.';
  end if;

  if (select agency_module from public.agency_provider_categories
       where code = 'mobile_money') <> 'mobile_money' then
    raise exception 'The mobile_money category is not in the Mobile Money module.';
  end if;

  -- b. Every category's accounts resolve to an active, postable account of the
  --    right type. The guard enforces this on write; this proves the seed.
  select pg_catalog.string_agg(c.code, ', ') into v_missing
    from public.agency_provider_categories c
   where not exists (select 1 from public.ledger_accounts la
                      where la.code = c.income_account_code
                        and la.account_type = 'income'
                        and la.is_postable and la.status = 'active')
      or not exists (select 1 from public.ledger_accounts la
                      where la.code = c.payable_account_code
                        and la.account_type = 'liability'
                        and la.is_postable and la.status = 'active');
  if v_missing is not null then
    raise exception 'These categories name an unusable account: %.', v_missing;
  end if;

  -- c. Every existing provider's category is now a registered row. This is the
  --    historical-validity requirement of §3, proved rather than assumed.
  select pg_catalog.string_agg(distinct sp.category, ', ') into v_missing
    from public.agency_service_providers sp
   where not exists (select 1 from public.agency_provider_categories c
                      where c.code = sp.category);
  if v_missing is not null then
    raise exception
      'These provider categories are not in the registry, so historical rows would be invalid: %.',
      v_missing;
  end if;

  -- d. The CHECK is gone and the foreign key is there.
  if exists (select 1 from pg_catalog.pg_constraint
              where conname = 'agency_providers_category_valid'
                and conrelid = 'public.agency_service_providers'::regclass) then
    raise exception 'The seven-value category CHECK is still in place.';
  end if;

  if not exists (select 1 from pg_catalog.pg_constraint
                  where conname = 'agency_providers_category_registered'
                    and conrelid = 'public.agency_service_providers'::regclass
                    and contype = 'f'
                    and confupdtype = 'r' and confdeltype = 'r') then
    raise exception
      'agency_service_providers.category is not a RESTRICT foreign key to the registry.';
  end if;

  -- e. The two helpers read the table rather than a CASE over literals.
  for v_def in
    select pg_catalog.pg_get_functiondef(p.oid)
      from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('agency_category_income_code', 'agency_category_payable_code')
  loop
    if pg_catalog.strpos(v_def, 'agency_provider_categories') = 0 then
      raise exception
        'A category account helper still answers from compiled-in literals.';
    end if;
    if pg_catalog.strpos(v_def, '''mobile_money''') > 0 then
      raise exception
        'A category account helper still names a category in its body.';
    end if;
  end loop;

  -- f. No index or CHECK depends on the two helpers, whose volatility this
  --    migration lowered from immutable to stable.
  if exists (select 1 from pg_catalog.pg_constraint
              where pg_catalog.pg_get_constraintdef(oid) like '%agency_category_income_code%'
                 or pg_catalog.pg_get_constraintdef(oid) like '%agency_category_payable_code%') then
    raise exception
      'A constraint depends on a category account helper, which is no longer immutable.';
  end if;

  if exists (select 1 from pg_catalog.pg_index i
              join pg_catalog.pg_class c on c.oid = i.indexrelid
             where pg_catalog.pg_get_indexdef(i.indexrelid) like '%agency_category_%_code%') then
    raise exception
      'An index depends on a category account helper, which is no longer immutable.';
  end if;

  -- g. The write functions take agency:providers and NOT the Manager's
  --    narrower registration capability. Phase 6 §4's narrowing must not be
  --    undone by a new function that admits it.
  for v_def in
    select pg_catalog.pg_get_functiondef(p.oid)
      from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('register_agency_provider_category',
                         'revise_agency_provider_category',
                         'set_agency_provider_category_active')
  loop
    if pg_catalog.strpos(v_def, 'agency:providers') = 0 then
      raise exception 'A category write function does not require agency:providers.';
    end if;
    if pg_catalog.strpos(v_def, 'agency:provider_registration') > 0 then
      raise exception
        'A category write function admits agency:provider_registration. Configuring the accounting is the Owner''s.';
    end if;
  end loop;

  -- h. The Manager still does not hold agency:providers.
  if exists (select 1 from public.role_permissions
              where role_key = 'manager' and permission_key = 'agency:providers') then
    raise exception 'The Manager now holds agency:providers. Phase 6 D4 forbids that.';
  end if;

  -- i. SD001 still fires on the registrant.
  if (select pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), 'SD001')
        from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname = 'approve_agency_provider_terms'
         and p.prokind = 'f') = 0 then
    raise exception
      'approve_agency_provider_terms() no longer raises SD001 on its registrant.';
  end if;

  -- j. A category cannot be deleted, whether or not it is referenced.
  if not exists (select 1 from pg_catalog.pg_trigger
                  where tgrelid = 'public.agency_provider_categories'::regclass
                    and tgname = 'agency_provider_categories_no_delete') then
    raise exception 'A provider category can still be deleted.';
  end if;

  -- k. Both reading views exist and are security_invoker.
  for v_def in
    select c.relname
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relname in ('agency_provider_category_register',
                         'agency_provider_category_history')
  loop
    if (select pg_catalog.array_to_string(c.reloptions, ',')
          from pg_catalog.pg_class c
          join pg_catalog.pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relname = v_def)
       not like '%security_invoker=true%' then
      raise exception '% is not security_invoker.', v_def;
    end if;
  end loop;

  if (select count(*) from pg_catalog.pg_class c
       join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname in ('agency_provider_category_register',
                          'agency_provider_category_history')) <> 2 then
    raise exception 'A provider-category reading view is missing.';
  end if;

  -- l. The revision history is append-only.
  if not exists (select 1 from pg_catalog.pg_trigger
                  where tgrelid = 'public.agency_provider_category_revisions'::regclass
                    and tgname = 'agency_provider_category_revisions_no_update') then
    raise exception 'The category revision history is not append-only.';
  end if;

  if (select count(*) from public.agency_provider_category_revisions) < 7 then
    raise exception 'The seeded categories have no registration revision.';
  end if;

  -- m. No trigger function of this migration is on the Data API's surface.
  --
  -- PostgreSQL grants EXECUTE to PUBLIC on a new function, so a guard written
  -- without a revoke becomes anonymously callable: `anon` could invoke the
  -- accounts guard with a forged NEW record and read the refusal, and the
  -- security inventory would gain four entries nobody reviewed. The triggers
  -- themselves are unaffected, which is what makes the revoke free.
  for v_def in
    select p.proname
      from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('agency_provider_category_revisions_append_only',
                         'agency_provider_category_accounts_guard',
                         'agency_provider_category_code_is_stable',
                         'agency_provider_category_is_never_deleted')
  loop
    if pg_catalog.has_function_privilege('anon', 'public.' || v_def || '()', 'EXECUTE')
       or pg_catalog.has_function_privilege(
            'authenticated', 'public.' || v_def || '()', 'EXECUTE') then
      raise exception
        '% is executable by an exposed role; a trigger function must not be.',
        v_def;
    end if;
  end loop;

  raise notice
    'Phase 7 F16 installed. % provider categories are rows, each with an unambiguous module, chart-validated accounts and an append-only revision history. A new category needs no migration; agency_service_providers.category is a RESTRICT foreign key, so no historical row changed and none can be deleted.',
    (select count(*) from public.agency_provider_categories);
end $$;

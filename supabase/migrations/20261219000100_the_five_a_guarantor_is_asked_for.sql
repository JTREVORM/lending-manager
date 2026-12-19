-- ===========================================================================
-- 20261219000100 — the five a guarantor is asked for, and what security says
--
-- ## Why this exists
--
-- Registering a guarantor asked eleven questions. The business asked for
-- five: who they are, how to reach them, where they are, how the business
-- knows they are that person, and what they are to the borrower.
--
-- The six that went — sex, date of birth, a second telephone number,
-- district, occupation and employer — were collected on every registration
-- and read by nothing. No approval rule, no schedule, no recovery step and no
-- report consults them. One of them, `occupation`, was worse than unread: it
-- was a *condition of approval*, so a loan could be refused because nobody
-- had written down what a guarantor does for a living, which is not a credit
-- judgement anybody in the business would defend.
--
-- ## What this migration does, and does not
--
--   * The columns stay. Every answer already recorded stays exactly where it
--     is and stays readable. This relaxes three NOT NULLs so that a record
--     written from the five-question form is a legal record; it deletes
--     nothing and rewrites nothing.
--   * `validate_loan_for_approval_internal` stops reading `occupation`. Its
--     other four tests are unchanged: a telephone number, a location, a
--     stated relationship, and an identification on file. The identification
--     clause in particular is untouched — a loan guaranteed by somebody the
--     business cannot identify is still refused, which is what LN260050 has
--     been refused for and why the number must be *recorded*, never invented.
--   * Security gains the three columns the business named and did not have:
--     the item's own name, the date it was received, and who witnessed it.
--     `item_type`, the twelve-way classification, becomes optional: it is
--     kept for the records that carry it and for the recovery worklist, and
--     the counter is no longer asked to choose a category before they can
--     write down a sewing machine.
--
-- Nothing here touches a figure, an account, a journal line, or the
-- `max_active_loans_per_client` rule that stops a borrower holding two active
-- loans at once. No money moves and no financial record changes.
-- ===========================================================================

-- --- The guarantor register ------------------------------------------------
--
-- Relaxed, not dropped. `select sex from guarantors` answers for every record
-- that has one, and a record written tomorrow simply has none.

alter table public.guarantors alter column sex drop not null;
alter table public.guarantors alter column date_of_birth drop not null;
alter table public.guarantors alter column occupation drop not null;

comment on column public.guarantors.sex is
  'Historical. Collected by the eleven-question registration; no rule reads it.';
comment on column public.guarantors.date_of_birth is
  'Historical. Collected by the eleven-question registration; no rule reads it.';
comment on column public.guarantors.occupation is
  'Historical. Was a condition of approval until 20261219000100; no rule reads it now.';

-- --- Security --------------------------------------------------------------
--
-- Five fields, as asked: item name, description, value, date received,
-- witness. `description` and `estimated_value` already exist and are
-- unchanged. The other three are added here.

alter table public.loan_collateral add column if not exists item_name text;
alter table public.loan_collateral add column if not exists received_on date;
alter table public.loan_collateral add column if not exists witness_name text;

-- Every row that exists keeps a readable name and a date, taken from what it
-- already holds rather than invented: the category it was filed under, and
-- the date it was valued, which for every row in the register is the date it
-- was taken in.
update public.loan_collateral
   set item_name = coalesce(
         item_name,
         pg_catalog.initcap(pg_catalog.replace(item_type, '_', ' '))
       ),
       received_on = coalesce(received_on, valued_on)
 where item_name is null or received_on is null;

alter table public.loan_collateral alter column item_type drop not null;
alter table public.loan_collateral alter column valued_on drop not null;

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid = 'public.loan_collateral'::regclass
      and conname = 'loan_collateral_item_name_length'
  ) then
    alter table public.loan_collateral
      add constraint loan_collateral_item_name_length
      check (
        item_name is null
        or (char_length(btrim(item_name)) between 2 and 120)
      );
  end if;

  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid = 'public.loan_collateral'::regclass
      and conname = 'loan_collateral_witness_name_length'
  ) then
    alter table public.loan_collateral
      add constraint loan_collateral_witness_name_length
      check (
        witness_name is null
        or (char_length(btrim(witness_name)) between 2 and 120)
      );
  end if;

  -- The same rule `valued_on` carries: a security item cannot have been
  -- received on a day that has not happened.
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid = 'public.loan_collateral'::regclass
      and conname = 'loan_collateral_received_not_future'
  ) then
    alter table public.loan_collateral
      add constraint loan_collateral_received_not_future
      check (received_on is null or received_on <= public.business_date());
  end if;
end;
$$;

comment on column public.loan_collateral.item_name is
  'What the item is, in the words of whoever took it in.';
comment on column public.loan_collateral.received_on is
  'The business date the item was received. Supersedes valued_on for new records.';
comment on column public.loan_collateral.witness_name is
  'Who witnessed the handover.';
comment on column public.loan_collateral.item_type is
  'Optional classification, for the recovery worklist. Not asked for at the counter.';

-- --- The approval rule -----------------------------------------------------
--
-- Replaced in full because `create or replace function` takes no less. The
-- only change is in the `v_incomplete` query: the `occupation` clause is
-- gone. Every other test, in order and in wording, is the body this replaces.

create or replace function public.validate_loan_for_approval_internal(p_loan_id uuid)
returns table(failure_code text, detail text)
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_loan      public.loans;
  v_client    public.clients;
  v_settings  public.business_settings;
  v_product   public.loan_products;
  v_required  integer;
  v_guarantors integer;
  v_incomplete integer;
  v_unsigned  integer;
  v_ineligible integer;
  v_overcommitted integer;
  v_active    integer;
  v_frequency public.repayment_frequencies;
  v_member    record;
begin
  select * into v_loan from public.loans where id = p_loan_id;

  if not found then
    return query select 'loan_not_found'::text, null::text;
    return;
  end if;

  select * into v_settings from public.business_settings where id = 1;

  if not found then
    return query select 'settings_unavailable'::text, null::text;
    return;
  end if;

  select * into v_client from public.clients where id = v_loan.client_id;

  if not found then
    return query select 'client_not_found'::text, null::text;
    return;
  end if;

  select * into v_product from public.loan_products where id = v_loan.loan_product_id;

  -- --- The client ---------------------------------------------------------
  if v_client.status <> 'active' then
    return query select 'client_not_active'::text, v_client.status::text;
  end if;

  select pg_catalog.count(*) into v_active
  from public.loans l
  where l.client_id = v_loan.client_id
    and l.status = 'active'
    and l.id <> v_loan.id;

  if v_active >= v_settings.max_active_loans_per_client then
    return query select 'active_loan_exists'::text, v_active::text;
  end if;

  -- --- The amount ---------------------------------------------------------
  if v_loan.principal_amount < v_settings.min_loan_amount then
    return query select 'below_minimum'::text, v_settings.min_loan_amount::text;
  end if;

  if v_settings.max_loan_amount is not null
     and v_loan.principal_amount > v_settings.max_loan_amount then
    return query select 'above_maximum'::text, v_settings.max_loan_amount::text;
  end if;

  -- --- The term -----------------------------------------------------------
  -- Polytos Phase 3. The business term ceiling is the non-member rule, and a
  -- member product's ceiling is the member rule on the borrower's own policy
  -- version — checked by `member_term_above_maximum` below. So a member loan
  -- is exempted from this clause and not from a ceiling: it is held to a
  -- different, stricter-in-its-own-right number that the client's documents
  -- state. Every other product is unchanged.
  if not coalesce(v_product.requires_membership, false) then
    if v_loan.loan_term_months < v_settings.min_loan_term_months
       or v_loan.loan_term_months > v_settings.max_loan_term_months then
      return query select 'term_not_permitted'::text, v_loan.loan_term_months::text;
    end if;
  elsif v_loan.loan_term_months < v_settings.min_loan_term_months then
    return query select 'term_not_permitted'::text, v_loan.loan_term_months::text;
  end if;

  if v_loan.loan_term_months > 1
     and v_loan.principal_amount < v_settings.multi_month_min_amount then
    return query select 'term_requires_higher_amount'::text,
                        v_settings.multi_month_min_amount::text;
  end if;

  -- --- The repayment rhythm ----------------------------------------------
  select * into v_frequency
  from public.repayment_frequencies rf
  where rf.key = v_loan.repayment_frequency and rf.is_active;

  if not found then
    return query select 'frequency_not_permitted'::text, v_loan.repayment_frequency;
  elsif v_frequency.cadence_kind = 'calendar_month'
        and v_frequency.month_anchor is null then
    -- Polytos Phase 3, and deliberately not member-specific. A loan approved
    -- on a cadence whose monthly convention nobody has decided is a loan
    -- `generate_loan_schedule` will refuse at the disbursement counter, with
    -- the borrower standing there. Refusing it at approval is the same answer
    -- a day earlier.
    return query select 'cadence_anchor_undecided'::text, v_frequency.key;
  end if;

  -- --- The product's own questions ---------------------------------------
  if v_product.id is not null then
    if v_product.application_profile = 'salary'
       and not exists (
         select 1 from public.loan_salary_details d where d.loan_id = p_loan_id
       ) then
      return query select 'salary_details_missing'::text, v_product.name;
    end if;

    if v_product.application_profile = 'business'
       and not exists (
         select 1 from public.loan_business_details d where d.loan_id = p_loan_id
       ) then
      return query select 'business_details_missing'::text, v_product.name;
    end if;
  end if;

  -- --- Polytos Phase 3: membership eligibility ---------------------------
  --
  -- Reached only for a product that requires membership, so every ordinary
  -- loan takes exactly the path it took before this migration.
  --
  -- The assessment is `member_loan_eligibility_of`, the same function the
  -- screens read through, with the loan's **own** figures as the request —
  -- never figures from a caller. An approver who could supply the amount, the
  -- term or the membership could approve an unqualified member by typing a
  -- different number into a request; what the loan says it is for is what it
  -- is assessed against.
  --
  -- The assessment date is the business date rather than the application
  -- date. A savings balance that has fallen since the application must refuse
  -- the approval: the business decides on what is true when it decides.
  if coalesce(v_product.requires_membership, false) then
    select * into v_member
    from public.member_loan_eligibility_of(
      v_loan.client_id,
      v_loan.principal_amount,
      v_loan.loan_term_months,
      v_loan.repayment_frequency,
      public.business_date()
    );

    if v_member.membership_id is null then
      return query select 'member_product_not_member'::text, v_product.name;
    else
      if v_member.membership_status <> 'active' then
        return query select 'member_not_active'::text, v_member.membership_status;
      end if;

      if not public.membership_policy_allows(v_member.policy_version_id, 'lending') then
        return query select 'member_policy_not_open'::text,
          public.member_lending_blocked_reason(v_member.policy_version_id);
      end if;

      if v_member.savings_account_id is null then
        return query select 'member_savings_missing'::text, v_member.membership_number;
      else
        if v_member.savings_account_status <> 'active' then
          return query select 'member_savings_suspended'::text,
                              v_member.savings_account_status;
        end if;

        if not coalesce(v_member.savings_qualifies, false) then
          return query select 'member_not_qualified'::text,
            coalesce(v_member.qualifying_months, 0)::text || ' of '
              || coalesce(v_member.months_required, 0)::text;
        end if;
      end if;

      if v_member.max_eligible_loan is null then
        -- No ceiling because the multiplier is undecided. `member_policy_not_open`
        -- has already fired, so this is the belt to that brace: a ceiling that
        -- cannot be computed can never be satisfied, and an approval must not
        -- pass merely because the comparison had nothing to compare.
        return query select 'member_amount_above_ceiling'::text,
          'the savings-to-loan multiplier has not been decided';
      elsif v_loan.principal_amount > v_member.max_eligible_loan then
        return query select 'member_amount_above_ceiling'::text,
                            v_member.max_eligible_loan::text;
      end if;

      if v_member.max_term_months is not null
         and v_loan.loan_term_months > v_member.max_term_months then
        return query select 'member_term_above_maximum'::text,
                            v_member.max_term_months::text;
      end if;

      if v_member.required_cadence is not null
         and v_loan.repayment_frequency <> v_member.required_cadence then
        return query select 'member_cadence_not_permitted'::text,
                            v_member.required_cadence;
      end if;
    end if;
  end if;

  -- --- The guarantors -----------------------------------------------------
  v_required := greatest(
    coalesce(v_settings.min_guarantors_required, 0),
    coalesce(v_product.min_guarantors, 0)
  );

  select pg_catalog.count(*) into v_guarantors
  from public.loan_guarantors lg
  where lg.loan_id = p_loan_id;

  if v_guarantors < v_required then
    return query select 'insufficient_guarantors'::text, v_required::text;
  end if;

  -- Four tests, matching the five the registration asks for: the name is a
  -- NOT NULL column, and these are the rest. `occupation` was the fifth test
  -- and is gone — see this migration's header.
  select pg_catalog.count(*) into v_incomplete
  from public.loan_guarantors lg
  left join public.clients c on c.id = lg.guarantor_client_id
  left join public.guarantors g on g.id = lg.guarantor_id
  where lg.loan_id = p_loan_id
    and (
         pg_catalog.btrim(coalesce(coalesce(c.phone, g.phone), '')) = ''
      or pg_catalog.btrim(coalesce(coalesce(c.village_area, g.location), '')) = ''
      or pg_catalog.btrim(coalesce(lg.relationship_to_client, '')) = ''
      or not (
        case
          when lg.guarantor_client_id is not null
            then exists (select 1 from public.client_identities ci
                          where ci.client_id = lg.guarantor_client_id)
          else exists (select 1 from public.guarantor_identities gi
                        where gi.guarantor_id = lg.guarantor_id)
        end
      )
    );

  if v_incomplete > 0 then
    return query select 'guarantor_incomplete'::text, v_incomplete::text;
  end if;

  select pg_catalog.count(*) into v_unsigned
  from public.loan_guarantors lg
  where lg.loan_id = p_loan_id and lg.consented_at is null;

  if v_unsigned > 0 then
    return query select 'guarantor_consent_missing'::text, v_unsigned::text;
  end if;

  select pg_catalog.count(*) into v_ineligible
  from public.loan_guarantors lg
  left join public.clients c on c.id = lg.guarantor_client_id
  left join public.guarantors g on g.id = lg.guarantor_id
  where lg.loan_id = p_loan_id
    and (
         (lg.guarantor_client_id is not null and c.status <> 'active')
      or (lg.guarantor_id is not null and g.archived_at is not null)
    );

  if v_ineligible > 0 then
    return query select 'guarantor_ineligible'::text, v_ineligible::text;
  end if;

  -- --- Guarantor concentration -------------------------------------------
  --
  -- `business_settings.guarantor_max_active_loans` says, in its own comment,
  -- "how many active loans one person may guarantee at once". This is the
  -- approval-time half of that rule, and it is deliberately the same shape as
  -- `active_loan_exists` above: it counts loans that are already **active**,
  -- so the approver is told which rule will refuse before they decide, and
  -- `loans_enforce_guarantor_concentration` is what actually guarantees the
  -- ceiling when the loan is disbursed.
  --
  -- It deliberately does NOT count `approved` loans. The business approves
  -- more loans for one borrower than that borrower can hold -- the
  -- one-active-loan rule means only one of them is ever disbursed -- and
  -- counting approvals would refuse the second of four applications that were
  -- always going to resolve to one active loan.
  select pg_catalog.count(*) into v_overcommitted
  from public.loan_guarantors lg
  where lg.loan_id = p_loan_id
    and (
      select pg_catalog.count(*)
      from public.loan_guarantors other
      join public.loans ol on ol.id = other.loan_id
      where other.loan_id <> p_loan_id
        and ol.status = 'active'
        and (
             (lg.guarantor_id is not null
              and other.guarantor_id = lg.guarantor_id)
          or (lg.guarantor_client_id is not null
              and other.guarantor_client_id = lg.guarantor_client_id)
        )
    ) >= coalesce(v_settings.guarantor_max_active_loans, 2147483647);

  if v_overcommitted > 0 then
    return query select 'guarantor_concentration'::text, v_overcommitted::text;
  end if;

  return;
end;
$function$;

-- --- The security register -------------------------------------------------
--
-- Replaced so the three new columns are readable through it. Nothing else
-- changes: the same joins, the same rows, the same `security_invoker = true`
-- so a reader still sees only what `collateral:view` lets them see.
--
-- Dropped and recreated rather than replaced, because the new columns sit
-- beside the ones they belong with and `create or replace view` can only
-- append. Nothing depends on this view: it is read by the application
-- through PostgREST and by no other database object.

drop view if exists public.loan_collateral_register;

create view public.loan_collateral_register
with (security_invoker = true) as
  select col.id,
         col.loan_id,
         l.loan_number,
         l.status as loan_status,
         l.branch_id,
         l.client_id,
         c.client_number,
         c.full_name as client_name,
         c.phone as client_phone,
         p.product_code,
         p.name as product_name,
         col.item_type,
         col.item_name,
         col.description,
         col.estimated_value,
         col.received_on,
         col.valued_on,
         col.witness_name,
         col.serial_number,
         col.ownership_document,
         col.location,
         col.status,
         col.released_at,
         col.release_reason,
         col.realised_amount,
         col.realised_at,
         col.created_at,
         d.total_outstanding
    from public.loan_collateral col
    join public.loans l on l.id = col.loan_id
    join public.clients c on c.id = l.client_id
    join public.loan_products p on p.id = l.loan_product_id
    left join public.loan_delinquency d on d.loan_id = l.id;

comment on view public.loan_collateral_register is
  'Phase 14. Every pledged item with its loan, its borrower, its status and what that loan still owes.';

-- The same two lines the view was created with. A recreated view starts from
-- the cluster's default privileges, so without the revoke it would hand anon
-- everything.
revoke all on public.loan_collateral_register from anon, authenticated;
grant select on public.loan_collateral_register to authenticated;

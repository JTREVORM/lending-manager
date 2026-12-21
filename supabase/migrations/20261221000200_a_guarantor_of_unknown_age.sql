-- ===========================================================================
-- 20261221000200 — a guarantor whose age the business does not know
--
-- ## Why this exists
--
-- `business_settings.guarantor_min_age_years` stopped being enforced on
-- 19 December, and nothing reported it.
--
-- Three functions compared a date of birth against that setting, and all three
-- were written so that an absent date passes:
--
--   `loan_guarantors_check_eligibility`   `if v_dob is not null and v_dob > …`
--   `guarantor_candidates`                `case when date_of_birth > … then`
--   `registered_guarantor_candidates`     the same shape
--
-- The first is explicit. The other two are three-valued logic: `null > date`
-- evaluates to `null`, so the CASE branch never fires and no `underage` reason
-- is produced. A fourth place, `validate_loan_for_approval_internal`, did not
-- read a date of birth at all.
--
-- None of that mattered while `guarantors.date_of_birth` was NOT NULL, because
-- the column's own CHECK constraint refused anybody under eighteen at the
-- moment of writing. `20261219000100` relaxed that NOT NULL so the
-- five-question registration could write a legal record, and from that moment
-- the only enforcement of the minimum age was a constraint a NULL satisfies
-- vacuously. Every guarantor registered since has had no age rule applied to
-- them at all.
--
-- ## What this migration does
--
--   * `validate_loan_for_approval_internal` reads the date of birth, and
--     refuses an approval whose guarantors include somebody whose age is
--     unknown (`guarantor_age_unknown`) or below the minimum
--     (`guarantor_underage`). Two codes, because they are two different
--     sentences and two different remedies.
--
--   * `business_settings_guarantor_age_sane` narrows from 16–80 to 18–80.
--     The setting could not deliver 16 or 17 and never could: both
--     `clients_date_of_birth_adult` and `guarantors_date_of_birth_adult`
--     compare against a literal `interval '18 years'`, and a CHECK constraint
--     cannot read a setting. Rather than leave a number in the settings table
--     that the schema overrules, the range is narrowed to what the schema can
--     actually honour. 18 is the borrowing age and the guaranteeing age; a
--     business that wants a higher bar can still set one.
--
-- ## What it deliberately does not do
--
--   * **It does not refuse an absent date at attachment.** The inline capture
--     on a loan application registers a guarantor and attaches them in one
--     action, and the five questions do not include a date of birth. Refusing
--     at attachment would make everybody that form produces unattachable, with
--     no control on the screen to answer it — which is precisely the dead end
--     `occupation` was, answered by registering the person a second time. The
--     date is a completion fact, asked for by the form the workbench already
--     carries for exactly this purpose, and enforced at the decision.
--
--   * **It does not touch the two candidate pickers.** `eligible` is computed
--     as `cardinality(reasons) = 0` and the screens disable an ineligible
--     candidate, so adding a reason there would make the one registered
--     guarantor with no date of birth, and every client with none,
--     un-pickable — again with the remedy on a screen they can no longer
--     reach. They are attachable, and the approval states the condition.
--
--   * **It does not add a registration question.** Five is still five.
--
--   * **It invents no data.** Not one date of birth is written, guessed, or
--     derived. In particular it does not read a year out of a National
--     Identification Number: no official source documents that the Ugandan
--     NIN encodes a date of birth, and this codebase has already declined to
--     guess at that format once, in `lib/domain/client.ts`.
--
-- No figure, account, journal line or schedule is touched. No money moves.
-- ===========================================================================

-- --- The setting that could not be honoured --------------------------------

alter table public.business_settings
  drop constraint if exists business_settings_guarantor_age_sane;

alter table public.business_settings
  add constraint business_settings_guarantor_age_sane
  check (guarantor_min_age_years between 18 and 80);

comment on column public.business_settings.guarantor_min_age_years is
  'The age a guarantor must have reached. Checked against the date of birth on whichever record names them, at approval. 18 is the floor the date-of-birth CHECK constraints impose and a CHECK cannot read this setting, so the range starts there.';

-- A rule reads it again, so the comment that said nothing does is now wrong.
comment on column public.guarantors.date_of_birth is
  'Not asked for at registration. Required before a loan this person guarantees can be approved: see guarantor_age_unknown in validate_loan_for_approval_internal.';

-- --- The approval rule -----------------------------------------------------
--
-- Replaced in full because `create or replace function` takes no less. The
-- changes this migration makes are two declarations and the two clauses under
-- "The guarantors' ages". Every other test, in order and in wording, is the
-- body this replaces — which is the body `20261221000100` left behind, so the
-- `supporting_documents_missing` clause it added under "The product's own
-- questions" is carried here verbatim. A restatement that dropped it would
-- revert that migration silently: `create or replace` is total, and the two
-- rules are independent, so neither may be written without the other.
--
-- `loan_guarantors_check_eligibility` is NOT replaced. Its age section would
-- gain a comment and nothing executable, and a hundred and fifty lines of
-- re-emitted function that changes no behaviour is a thing a reviewer has to
-- read before discovering it says nothing. Why it keeps letting an absent date
-- through is recorded above instead.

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
  v_age_unknown integer;
  v_underage  integer;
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

    -- The evidence the product asks for, from `20261221000100`. See that
    -- migration's header for why a guarantor's own paperwork does not answer
    -- this, and why "at least one" is the whole of what a boolean column can
    -- ask for.
    --
    -- The detail is the product's name, matching the two clauses above, so
    -- the sentence on the screen can say which product asks for it.
    if not public.loan_supporting_documents_satisfied(p_loan_id) then
      return query select 'supporting_documents_missing'::text, v_product.name;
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
  -- and is gone — see migration 20261219000100.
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

  -- --- The guarantors' ages -----------------------------------------------
  --
  -- F08. This function did not read a date of birth at all until now, and the
  -- three functions that did were each written so that an absent one passed:
  -- two by three-valued logic -- `null > date` is `null`, so the CASE branch
  -- never fires -- and the attachment trigger by an explicit `is not null`.
  -- That was harmless only for as long as the column was NOT NULL. Since
  -- 20261219000100 it is nullable, so `guarantor_min_age_years` had stopped
  -- being enforced for every guarantor the five-question form produced.
  --
  -- Two separate codes, because they are two different sentences to say to
  -- the person at the screen and two different things to do about them. "We
  -- do not know how old this person is" is answered by recording the date on
  -- the guarantor's card, which the workbench offers. "This person is too
  -- young" is answered by attaching somebody else, and never by editing the
  -- date.
  --
  -- Checked here rather than left to the attachment trigger because the
  -- trigger fires once, when the row is written. A date recorded *after* the
  -- attachment -- which is now the ordinary way one arrives -- is never seen
  -- by it. Approval is the moment the business decides, so approval is where
  -- the facts are re-read.
  select pg_catalog.count(*) into v_age_unknown
  from public.loan_guarantors lg
  left join public.clients c on c.id = lg.guarantor_client_id
  left join public.guarantors g on g.id = lg.guarantor_id
  where lg.loan_id = p_loan_id
    and coalesce(c.date_of_birth, g.date_of_birth) is null;

  if v_age_unknown > 0 then
    return query select 'guarantor_age_unknown'::text, v_age_unknown::text;
  end if;

  select pg_catalog.count(*) into v_underage
  from public.loan_guarantors lg
  left join public.clients c on c.id = lg.guarantor_client_id
  left join public.guarantors g on g.id = lg.guarantor_id
  where lg.loan_id = p_loan_id
    and coalesce(c.date_of_birth, g.date_of_birth)
          > (public.business_date()
             - (v_settings.guarantor_min_age_years || ' years')::interval);

  if v_underage > 0 then
    return query select 'guarantor_underage'::text,
                        v_settings.guarantor_min_age_years::text;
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

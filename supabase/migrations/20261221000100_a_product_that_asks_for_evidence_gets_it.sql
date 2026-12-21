-- ===========================================================================
-- A product that asks for evidence gets it
--
-- ## The defect this closes
--
-- `loan_products.requires_supporting_documents` has been a product promise
-- that nothing kept. It was enforced in exactly one place —
-- `submitLoanApplication`, the one-screen application's submit path — and
-- that check exempts a draft deliberately, because filing the document later
-- is one of the reasons a draft exists. Nothing re-checked it afterwards:
--
--   * `submitLoanAction`, the staged path, writes the status and never looks;
--   * `loans_guard_transition` refuses a submission short of its guarantors
--     and says nothing about documents;
--   * `validate_loan_for_approval` does not test it;
--   * `approve_loan` does not test it;
--   * and `LOAN_READINESS_ITEMS` has no documents entry, so the approver was
--     not even told.
--
-- So a Business Loan — `requires_supporting_documents = true` — could be
-- saved as a draft with nothing attached, submitted through the staged path,
-- and approved with zero documents. Verified on a clean database: the
-- validator returned no failures and `approve_loan` wrote the contract.
--
-- For a lender that must identify its borrowers this is a KYC failure and a
-- recovery-evidence failure. A loan file with no National ID in it is weak
-- evidence in any action to recover.
--
-- ## Why this one is refused at submission, exactly as the guarantor count is
--
-- `20261213000200` refused a submission short of its guarantors for a
-- specific reason: a guarantor cannot be *added* after draft, so such an
-- application can never be approved and can never be corrected. LN260001 is
-- that loan.
--
-- A document is the same shape of thing, and this is the part worth being
-- precise about, because getting it wrong once in the drafting of this
-- migration nearly produced LN260001 a second time:
--
--   * `loan_documents_guard` refuses an INSERT, an UPDATE and a DELETE on any
--     application whose status is not `draft` — *"The documents on a %
--     application cannot be changed. They are what the decision was made on."*
--     The row-level policy tests `loans:documents` and says nothing about
--     status, so reading the policy alone suggests a document can be filed at
--     any time. The trigger is the rule.
--
-- So the documents on an application are frozen at submission, the same
-- discipline that freezes its guarantors and its terms, and for the same
-- reason: they are what the approver is being asked to decide on.
--
-- Which means an approval blocker on its own would have been the trap again —
-- an application awaiting a decision, refused for want of a document, with no
-- way to attach one short of an approver returning it to draft. Refusing the
-- *submission* is what keeps that state out of existence. The loan stays in
-- `draft`, where it was, with its documents still unfrozen and the remedy one
-- tab away.
--
-- Both gates are still stated, and they are not redundant. The submission
-- gate is the one that matters: it stops the unfixable application from being
-- created, and it tells the officer at the counter while the borrower is
-- still in front of them. The approval gate is the rule said a second time,
-- for a row that reached `pending_approval` by some route a BEFORE UPDATE
-- trigger does not see — and it is what the readiness panel reads on a draft,
-- so the screen and the decision cannot disagree.
--
-- `tests/db/supporting-documents.test.ts` asserts the pairing rather than
-- assuming it. If a later change moves the rule to approval alone, the test
-- named `'cannot reach a decision needing a document it can no longer take'`
-- is the one that fails.
--
-- ## What counts as satisfying it
--
-- At least one document that belongs to the **application** rather than to a
-- guarantor. `loan_documents_guarantor_kinds` makes
-- `loan_guarantor_id is not null` exactly equivalent to the kind being one of
-- the three guarantor kinds, so the two readings can never disagree; this
-- uses the column, because `loan_documents_guarantor_idx` is on the column.
--
-- A guarantor's own identification is evidence about the guarantor. It is
-- asked for separately, it is tested separately by `guarantor_incomplete`,
-- and counting it here would let a product that asks for the borrower's ID be
-- satisfied by somebody else's.
--
-- `requires_supporting_documents` is a boolean, so the rule it can express is
-- "at least one". Which *kind* is required is a product question nobody has
-- answered, and inventing an answer here would be inventing a business rule.
-- `loan_documents.kind` already distinguishes them, so the question stays
-- open and is recorded in the handover rather than guessed at.
--
-- ## What this migration does NOT touch
--
-- Nothing already decided. `loans_guard_transition` is a BEFORE UPDATE
-- trigger, so the two paths that write a carried-over agreement straight to
-- `active` — `import_legacy_loan` and `take_on_existing_agreement` — never
-- reach it, and neither calls `approve_loan`. No existing loan changes, no
-- financial record is rewritten, no permission is added, removed or
-- re-scoped, and no other business rule moves.
--
-- Both functions are restated in full because `create or replace function`
-- takes no less. Every other rule in each, in order and in wording, is the
-- body it replaces. `create or replace` preserves grants, so
-- `validate_loan_for_approval_internal` stays un-executable by
-- `authenticated` and the public wrapper stays executable by it.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- The rule, in one place
-- ---------------------------------------------------------------------------
--
-- Both gates below call this, so the submission rule and the approval rule
-- cannot drift apart — which is the failure mode the whole defect is made of:
-- one layer testing something a different layer does not.
--
-- `security definer` because it reads `loan_documents`, which is under row
-- level security, and the answer must not depend on what the caller can see:
-- an approver who cannot read a document still has to be refused by it.
-- Revoked from `anon` and `authenticated` immediately below, so this adds no
-- privileged surface that a session can reach — the two callers are both
-- definer functions of this schema. It is therefore not a
-- `database-security-baseline.json` entry, and `npm run check:security`
-- continues to pass unchanged.

create or replace function public.loan_supporting_documents_satisfied(p_loan_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select
    -- A product that does not ask for evidence is satisfied by definition,
    -- and so is a loan whose product cannot be read: `coalesce` keeps a
    -- missing product from inventing a requirement, exactly as the guarantor
    -- floor does.
    not coalesce(
      (select lp.requires_supporting_documents
         from public.loans l
         join public.loan_products lp on lp.id = l.loan_product_id
        where l.id = p_loan_id),
      false
    )
    or exists (
      select 1
        from public.loan_documents d
       where d.loan_id = p_loan_id
         and d.loan_guarantor_id is null
    );
$function$;

comment on function public.loan_supporting_documents_satisfied(uuid) is
  'Whether a loan meets its product''s supporting-document requirement: true when the product does not ask for one, or when at least one document belonging to the application (not to a guarantor) is filed. The single rule behind both the submission gate in loans_guard_transition and the supporting_documents_missing failure code.';

revoke all on function public.loan_supporting_documents_satisfied(uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The approval rule
-- ---------------------------------------------------------------------------
--
-- Replaced in full because `create or replace function` takes no less. The
-- only change is the `supporting_documents_missing` clause, placed with the
-- other two tests of the product's own questions — `salary_details_missing`
-- and `business_details_missing` — because that is what it is: a question the
-- product asks of the application. Every other test, in order and in wording,
-- is the body this replaces.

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

    -- The evidence the product asks for. See this migration's header for why
    -- a guarantor's own paperwork does not answer this, and why "at least
    -- one" is the whole of what a boolean column can ask for.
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

comment on function public.validate_loan_for_approval_internal(uuid) is
  'Every rule an approval must satisfy, as failure codes. Reads the application''s own guarantors, the product''s own questions and the evidence filed with it, and the borrower''s membership where the product requires one. Not executable by authenticated: the public wrapper validate_loan_for_approval is.';

-- ---------------------------------------------------------------------------
-- The submission rule
-- ---------------------------------------------------------------------------
--
-- Restated in full, for the same reason. The only change is the supporting
-- document clause inside the `draft → pending_approval` block that already
-- holds the guarantor-count rule — stated, as that one is, **before** the
-- trusted-path exemption, so `service_role` and a direct UPDATE are bound by
-- it and not only the Server Action is.
--
-- Every other rule in this function, in order and in wording, is the body
-- this replaces.

create or replace function public.loans_guard_transition()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_allowed     boolean;
  v_approving   boolean;
  v_outstanding bigint;
  v_required    integer;
  v_guarantors  integer;
  v_product_name text;
  v_variance_approval boolean := coalesce(
    pg_catalog.current_setting('app.loan_variance_approval', true), ''
  ) = 'on';
  -- F1. Set for the statement by `restate_loan_agreement`, which is the only
  -- route to the `restated` status and to the four columns below it.
  v_restatement boolean := coalesce(
    pg_catalog.current_setting('app.loan_restatement', true), ''
  ) = 'on';
  -- F6. Set for the statement by `merge_client_records`, which is the only
  -- route by which a loan changes hands. It moves the loan between two files
  -- found to be one person; it does not move it between two people.
  v_client_merge boolean := coalesce(
    pg_catalog.current_setting('app.client_merge', true), ''
  ) = 'on';
begin
  -- --- Rules binding every caller, including service_role ------------------
  -- Stated before the trusted-path exemption, following the Phase 2 lesson: a
  -- rule after the exemption is one the privileged client can skip, and a
  -- leaked secret key becomes the privileged client.

  if new.loan_number is distinct from old.loan_number then
    raise exception 'A loan number cannot be changed once issued.'
      using errcode = 'P0001';
  end if;

  if new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'Loan provenance cannot be rewritten.'
      using errcode = 'P0001';
  end if;

  -- --- An agreed-total approval is the database's to write ---------------
  --
  -- The Owner's approval of a difference between the agreed and the calculated
  -- total is recorded by `approve_loan_total_variance`, which sets a marker
  -- for the statement it runs. Any other writer is refused, including
  -- `service_role` and a direct UPDATE: an approval that could be written by
  -- whoever is editing the loan is not an approval of anything.
  if not v_variance_approval
     and (new.agreed_total_variance_approved_by
            is distinct from old.agreed_total_variance_approved_by
          or new.agreed_total_variance_approved_at
            is distinct from old.agreed_total_variance_approved_at
          or new.agreed_total_variance_justification
            is distinct from old.agreed_total_variance_justification
          or new.agreed_total_variance_agreed
            is distinct from old.agreed_total_variance_agreed
          or new.agreed_total_variance_calculated
            is distinct from old.agreed_total_variance_calculated)
     -- Except when the application goes back to draft, below, which discards
     -- the approval along with the submission.
     and not (new.status = 'draft' and old.status = 'pending_approval') then
    raise exception
      'An approval of an agreed-total difference is recorded by approve_loan_total_variance, not by writing to the loan.'
      using errcode = 'P0001';
  end if;

  -- --- A restatement is the database's to write ---------------------------
  --
  -- Withdrawing a record is `restate_loan_agreement`'s act: it posts the
  -- adjustment journal, writes the before-and-after register and the audit
  -- row, and sets a marker for the statement it runs. Any other writer is
  -- refused — `service_role` and a direct UPDATE included — because a
  -- withdrawal that could be written by whoever is editing the loan would
  -- take a position off the books with no entry behind it.
  if not v_restatement
     and (new.restated_at is distinct from old.restated_at
          or new.restated_by is distinct from old.restated_by
          or new.restatement_reason is distinct from old.restatement_reason
          or new.superseded_by_loan_id is distinct from old.superseded_by_loan_id) then
    raise exception
      'A loan record is withdrawn by restate_loan_agreement, not by writing to the loan.'
      using errcode = 'P0001';
  end if;

  if new.status = 'restated' and old.status <> 'restated' and not v_restatement then
    raise exception
      'A loan is restated by restate_loan_agreement, which posts the adjustment journal and records the before-and-after, not by writing the status.'
      using errcode = 'P0001';
  end if;

  -- The transition itself.
  if new.status is distinct from old.status then
    v_allowed := (old.status, new.status) in (
      ('draft', 'pending_approval'),
      ('draft', 'cancelled'),
      ('pending_approval', 'draft'),
      ('pending_approval', 'approved'),
      ('pending_approval', 'cancelled'),
      ('approved', 'active'),
      ('approved', 'cancelled'),
      ('active', 'cleared'),
      -- Phase 6: a reversal that leaves money outstanding reopens the loan.
      ('cleared', 'active'),
      -- F1. A disbursed record, withdrawn in favour of a corrected agreement.
      -- Terminal: there is no pair leaving `restated`, so a withdrawn record
      -- cannot be brought back into use. Correct the loan that replaced it.
      ('active', 'restated'),
      ('cleared', 'restated')
    );

    if not v_allowed then
      raise exception
        'A loan cannot move from % to %.', old.status, new.status
        using errcode = 'P0001';
    end if;
  end if;

  -- --- An application may not become un-completable ------------------------
  --
  -- Guarantors are part of an application: `loan_guarantors_check_eligibility`
  -- refuses to attach one to a loan past `draft`, and
  -- `loan_guarantors_guard_removal` refuses to take one away. So an
  -- application that leaves draft short of its guarantors is an application
  -- that can never be approved — `validate_loan_for_approval` refuses it for
  -- `insufficient_guarantors` — and can never be corrected either. LN260001 is
  -- that loan, and the only way out was an Owner returning it to draft, which
  -- the person who submitted it could not ask the system to do.
  --
  -- The floor is `greatest(the business's minimum, the product's)`, exactly
  -- the figure `validate_loan_for_approval` computes. The screens read the
  -- product alone, which is how an officer came to be told "None required by
  -- this product" on an application the business required one for; that is
  -- fixed in the forms, and this is the rule those forms now describe.
  --
  -- Stated here, before the trusted-path exemption, rather than only in
  -- `submitLoanApplicationAction` — which checks the same thing on the
  -- one-screen path — because the staged path writes the status directly and
  -- `service_role` would skip an action-level check entirely.
  --
  -- Only this transition. Every other guarantor rule is re-checked at
  -- approval and is fixable in the meantime: a consent can still be signed, a
  -- guarantor's own profile can still be completed, a suspended client can
  -- still be reactivated. The count cannot, which is why the count is what
  -- this refuses.
  if new.status = 'pending_approval' and old.status = 'draft' then
    select greatest(
             coalesce(bs.min_guarantors_required, 0),
             coalesce(lp.min_guarantors, 0)
           )
      into v_required
    from public.business_settings bs
    left join public.loan_products lp on lp.id = new.loan_product_id
    where bs.id = 1;

    v_required := coalesce(v_required, 0);

    if v_required > 0 then
      select pg_catalog.count(*) into v_guarantors
      from public.loan_guarantors lg
      where lg.loan_id = new.id;

      if v_guarantors < v_required then
        raise exception
          'This application needs % guarantor(s) and has %. Guarantors are part of an application and cannot be added once it has been submitted, so submitting it now would produce a loan that can never be approved and can never be corrected. Add them to the application first.',
          v_required, v_guarantors
          using errcode = 'P0001';
      end if;
    end if;

    -- --- The evidence the product asks for --------------------------------
    --
    -- Not the same reasoning as the count above it, and the message says so.
    -- The same reasoning as the count above it, and for the same reason:
    -- `loan_documents_guard` freezes an application's documents the moment it
    -- leaves draft, so an application submitted without the document its
    -- product asks for could not then be given one. Refusing here is what
    -- keeps that application from existing.
    --
    -- The loan stays in `draft`, where it already was, with its documents
    -- still unfrozen, so nothing is lost and the remedy is one tab away.
    -- `validate_loan_for_approval` states the same rule through the same
    -- function, so the readiness panel on a draft names what this refuses.
    if not public.loan_supporting_documents_satisfied(new.id) then
      select lp.name into v_product_name
      from public.loan_products lp where lp.id = new.loan_product_id;

      raise exception
        '% requires a supporting document and this application has none. Attach one on the Documents tab — the borrower''s National ID is the usual one — and submit again. The application stays as a draft in the meantime, and nothing entered on it is lost.',
        coalesce(v_product_name, 'This product')
        using errcode = 'P0001';
    end if;
  end if;

  -- --- Phase 6: the status may never contradict the ledger -----------------
  --
  -- Checked from the data rather than trusted to a caller or a session
  -- marker, so these two transitions are correct whatever path reached them —
  -- the posting function, a direct UPDATE, or `service_role`.
  -- Phase 7 changes one thing here, and it is the thing that matters: the
  -- figure is now `loan_total_outstanding`, which includes an unpaid penalty.
  -- With the Phase 6 function a borrower could settle their contractual
  -- obligations, leave a 50,000 penalty standing, and the loan would clear.
  if new.status = 'cleared' and old.status = 'active' then
    v_outstanding := public.loan_total_outstanding(new.id);

    if v_outstanding <> 0 then
      raise exception
        'This loan cannot be cleared: % shillings are still outstanding, penalty included.',
        v_outstanding
        using errcode = 'P0001';
    end if;
  end if;

  if new.status = 'active' and old.status = 'cleared' then
    v_outstanding := public.loan_total_outstanding(new.id);

    if v_outstanding <= 0 then
      raise exception
        'This loan cannot be reopened: it owes nothing.'
        using errcode = 'P0001';
    end if;
  end if;

  -- --- Attribution is the database''s to write ----------------------------
  -- Derived from the session at the moment of the transition, and a supplied
  -- value is refused. Without this, an approval could name somebody who never
  -- saw the loan — precisely the record a dispute turns on.

  if new.status = 'pending_approval' and old.status = 'draft' then
    if new.submitted_at is distinct from old.submitted_at
       or new.submitted_by is distinct from old.submitted_by then
      raise exception 'Submission attribution is maintained by the database.'
        using errcode = 'P0001';
    end if;

    new.submitted_at := pg_catalog.now();
    new.submitted_by := public.current_profile_id();
  elsif new.status = 'draft' and old.status = 'pending_approval' then
    new.submitted_at := null;
    new.submitted_by := null;

    -- An approval of an agreed-total difference belongs to the application
    -- that was submitted. Returned to draft, the figures can be edited, so
    -- the approval is discarded rather than left to authorise whatever the
    -- loan says next.
    new.agreed_total_variance_approved_by := null;
    new.agreed_total_variance_approved_at := null;
    new.agreed_total_variance_justification := null;
    new.agreed_total_variance_agreed := null;
    new.agreed_total_variance_calculated := null;
  elsif new.submitted_at is distinct from old.submitted_at
     or new.submitted_by is distinct from old.submitted_by then
    raise exception 'Submission attribution is maintained by the database.'
      using errcode = 'P0001';
  end if;

  if new.status = 'approved' and old.status = 'pending_approval' then
    if new.approved_at is distinct from old.approved_at
       or new.approved_by is distinct from old.approved_by then
      raise exception 'Approval attribution is maintained by the database.'
        using errcode = 'P0001';
    end if;

    new.approved_at := pg_catalog.now();
    new.approved_by := public.current_profile_id();
  elsif new.approved_at is distinct from old.approved_at
     or new.approved_by is distinct from old.approved_by then
    raise exception 'Approval attribution is maintained by the database.'
      using errcode = 'P0001';
  end if;

  if new.status = 'active' and old.status = 'approved' then
    if new.disbursed_at is distinct from old.disbursed_at
       or new.disbursed_by is distinct from old.disbursed_by then
      raise exception 'Disbursement attribution is maintained by the database.'
        using errcode = 'P0001';
    end if;

    new.disbursed_at := pg_catalog.now();
    new.disbursed_by := public.current_profile_id();
  elsif new.disbursed_at is distinct from old.disbursed_at
     or new.disbursed_by is distinct from old.disbursed_by then
    raise exception 'Disbursement attribution is maintained by the database.'
      using errcode = 'P0001';
  end if;

  if new.status = 'cancelled' and old.status <> 'cancelled' then
    if new.cancelled_at is distinct from old.cancelled_at
       or new.cancelled_by is distinct from old.cancelled_by then
      raise exception 'Cancellation attribution is maintained by the database.'
        using errcode = 'P0001';
    end if;

    new.cancelled_at := pg_catalog.now();
    new.cancelled_by := public.current_profile_id();
  elsif new.cancelled_at is distinct from old.cancelled_at
     or new.cancelled_by is distinct from old.cancelled_by then
    raise exception 'Cancellation attribution is maintained by the database.'
      using errcode = 'P0001';
  end if;

  -- --- Phase 6: clearance attribution, on the same terms ------------------
  if new.status = 'cleared' and old.status = 'active' then
    if new.cleared_at is distinct from old.cleared_at
       or new.cleared_by is distinct from old.cleared_by then
      raise exception 'Clearance attribution is maintained by the database.'
        using errcode = 'P0001';
    end if;

    new.cleared_at := pg_catalog.now();
    new.cleared_by := public.current_profile_id();
  elsif new.status = 'active' and old.status = 'cleared' then
    -- Reopened. The stamp is cleared, so the column keeps meaning "currently
    -- cleared, at this time" rather than "was cleared once". Both events are
    -- in the audit trail, which is where history belongs.
    new.cleared_at := null;
    new.cleared_by := null;
  elsif new.cleared_at is distinct from old.cleared_at
     or new.cleared_by is distinct from old.cleared_by then
    raise exception 'Clearance attribution is maintained by the database.'
      using errcode = 'P0001';
  end if;

  -- --- What freezes, and when ---------------------------------------------
  v_approving := old.status = 'pending_approval' and new.status = 'approved';

  if old.status <> 'draft' then
    -- Rule one: the shape of the agreement.
    if new.principal_amount is distinct from old.principal_amount
       or new.loan_term_months is distinct from old.loan_term_months
       or new.repayment_frequency is distinct from old.repayment_frequency
       -- F6. The borrower is frozen with the rest of the terms, with one
       -- exception: `merge_client_records` re-points the loan when the two
       -- files are found to be the same person. That is not a change of
       -- borrower -- the person the business lent to is who they always were
       -- -- and the register names both client numbers, so the move is
       -- readable from either side.
       or (new.client_id is distinct from old.client_id and not v_client_merge)
       or new.currency_code is distinct from old.currency_code
       or new.proposed_disbursement_date is distinct from old.proposed_disbursement_date
       -- Phase 13. The product is the agreement's price list and the proposed
       -- rate is the price asked under it. Both were frozen in practice --
       -- `capture_loan_product_snapshot` records them at approval -- and
       -- neither was frozen in the schema, so an approved loan could be moved
       -- to a different product and disagree with its own snapshot.
       or new.loan_product_id is distinct from old.loan_product_id
       or new.proposed_interest_rate_bps is distinct from old.proposed_interest_rate_bps
       -- The total the business agreed with the borrower is part of the
       -- agreement, and it is one of the figures the approver decided on, so
       -- it freezes with the rest of them.
       or new.agreed_total_repayment is distinct from old.agreed_total_repayment then
      raise exception
        'The agreed terms of a loan cannot be changed after it leaves draft. Cancel it and issue a new loan.'
        using errcode = 'P0001';
    end if;

    -- Rule two: the price, and the policy it was priced under.
    if not v_approving then
      if new.interest_rate_bps is distinct from old.interest_rate_bps
         or new.interest_method is distinct from old.interest_method then
        raise exception
          'A loan''s interest rate is set at approval and cannot be changed afterwards.'
          using errcode = 'P0001';
      end if;

      if new.total_interest is distinct from old.total_interest
         or new.total_expected_repayment is distinct from old.total_expected_repayment then
        raise exception
          'Loan totals are computed at approval and cannot be changed afterwards.'
          using errcode = 'P0001';
      end if;

      if new.min_loan_amount_applied is distinct from old.min_loan_amount_applied
         or new.max_loan_amount_applied is distinct from old.max_loan_amount_applied
         or new.grace_period_days_applied is distinct from old.grace_period_days_applied
         or new.penalty_rate_bps_applied is distinct from old.penalty_rate_bps_applied then
        raise exception
          'The policy snapshot on a loan cannot be changed after approval.'
          using errcode = 'P0001';
      end if;
    end if;
  end if;

  -- --- The trusted server path -------------------------------------------
  -- NULL for service_role, the table owner, and migrations. The checks below
  -- are about a session's capabilities, and there is no session to check.
  if auth.uid() is null then
    return new;
  end if;

  -- --- Capability per transition ------------------------------------------
  if new.status is distinct from old.status then
    if new.status = 'pending_approval' and not public.user_has_permission('loans:submit') then
      raise exception 'Submitting a loan for approval requires the loans:submit capability.'
        using errcode = 'P0001';
    end if;

    if new.status = 'restated' and not public.user_has_permission('loans:restate') then
      raise exception
        'Withdrawing a misstated loan record requires the loans:restate capability, which belongs to the Owner.'
        using errcode = 'P0001';
    end if;

    if new.status = 'approved' and not public.user_has_permission('loans:approve') then
      raise exception 'Approving a loan requires the loans:approve capability.'
        using errcode = 'P0001';
    end if;

    -- Returning a submitted application to draft, by either of the two people
    -- who have a reason to.
    --
    -- An approver returns it **for correction**: that is a review decision and
    -- stays `loans:approve`, unchanged.
    --
    -- The person who submitted it may also take it back, which they could not
    -- before. The same reasoning as abandoning a draft (Polytos Phase 2,
    -- decision D1): somebody undoing their own act should be able to, and a
    -- Secretary/Treasurer who submitted an application a minute ago with the
    -- wrong borrower on it had to find an Owner. On LN260001 nobody found one,
    -- and a second client record was registered instead.
    --
    -- Narrow on purpose. It is the submitter, not anybody holding
    -- `loans:submit`; `old.submitted_by` is stamped by this trigger from the
    -- session and cannot be supplied, so it names the person who really did
    -- it. And it applies only while the application is still `pending_approval`
    -- — the moment an approver decides, the loan is `approved` or `cancelled`
    -- and neither returns here.
    if new.status = 'draft' and old.status = 'pending_approval' then
      if not (
        public.user_has_permission('loans:approve')
        or (old.submitted_by is not null
            and old.submitted_by = public.current_profile_id()
            and public.user_has_permission('loans:submit'))
      ) then
        raise exception
          'Returning a loan to draft requires the loans:approve capability, or that you are the person who submitted it.'
          using errcode = 'P0001';
      end if;
    end if;

    if new.status = 'active' and old.status = 'approved'
       and not public.user_has_permission('loans:disburse') then
      raise exception 'Disbursing a loan requires the loans:disburse capability.'
        using errcode = 'P0001';
    end if;

    -- Phase 13. A refusal and a withdrawal end in the same state and are not
    -- the same decision, so they are not the same capability. Whoever may
    -- approve an application may refuse it -- a business that could grant the
    -- power to say yes without the power to say no is not a business anybody
    -- wants -- while taking back a loan the business already approved stays
    -- `loans:cancel`. `reject_loan` sets the kind, so the kind is what this
    -- reads.
    if new.status = 'cancelled' then
      if new.closure_kind = 'rejected' then
        if not public.user_has_permission('loans:approve') then
          raise exception
            'Refusing an application requires the loans:approve capability.'
            using errcode = 'P0001';
        end if;
      elsif old.status = 'draft' then
        -- Polytos Phase 2, decision D1. Abandoning a draft is the third ending
        -- an application can have, and it is not the same act as the other two.
        --
        -- A refusal is a credit decision and takes `loans:approve`. Withdrawing
        -- a loan the business already approved takes `loans:cancel` and stays
        -- the Owner's. Abandoning a draft nobody has looked at is somebody
        -- undoing their own typing, and the person who typed it should be able
        -- to do it -- which, before this, they could not: a Secretary/Treasurer
        -- who mistyped an application had to ask an Owner to remove it.
        --
        -- `old.status` is what makes the distinction safe. The moment an
        -- application is submitted, somebody else is waiting on it, and the
        -- branch below is the one that applies.
        if not (public.user_has_permission('loans:cancel')
                or public.user_has_permission('loans:cancel_draft')) then
          raise exception
            'Abandoning a draft application requires the loans:cancel_draft capability.'
            using errcode = 'P0001';
        end if;
      elsif not public.user_has_permission('loans:cancel') then
        raise exception 'Cancelling a loan requires the loans:cancel capability.'
          using errcode = 'P0001';
      end if;
    end if;

    -- --- Phase 6 ----------------------------------------------------------
    -- The capability is the one that *causes* the transition. Clearing a loan
    -- is a consequence of taking its final payment, so whoever may record a
    -- payment may clear it; reopening is a consequence of reversing, which
    -- only the Owner may do.
    if new.status = 'cleared' and old.status = 'active'
       and not public.user_has_permission('payments:create') then
      raise exception 'Clearing a loan requires the payments:create capability.'
        using errcode = 'P0001';
    end if;

    if new.status = 'active' and old.status = 'cleared'
       and not public.user_has_permission('payments:reverse') then
      raise exception 'Reopening a cleared loan requires the payments:reverse capability.'
        using errcode = 'P0001';
    end if;
  end if;

  -- Editing a draft.
  if old.status = 'draft' and new.status = 'draft'
     and not public.user_has_permission('loans:update_draft') then
    raise exception 'Changing a loan draft requires the loans:update_draft capability.'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

comment on function public.loans_guard_transition() is
  'Every rule a loan status change must satisfy: the permitted transitions, the rules that bind service_role as well as a session, the attribution the database stamps itself, what freezes after draft, and the capability each transition requires. Submission additionally requires the guarantors approval will ask for and the supporting document the product asks for.';

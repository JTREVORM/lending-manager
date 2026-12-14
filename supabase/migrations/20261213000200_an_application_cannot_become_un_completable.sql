-- ===========================================================================
-- An application cannot become un-completable
--
-- ## The defect this closes
--
-- Guarantors are part of an application. `loan_guarantors_check_eligibility`
-- refuses to attach one to a loan past `draft`, and
-- `loan_guarantors_guard_removal` refuses to take one away. Both are correct:
-- a loan is agreed on the strength of the people who stood for it, and that
-- is evidence rather than a working note.
--
-- Nothing, however, refused a *submission* that was short of them. So an
-- application could leave draft with fewer guarantors than approval requires,
-- and then:
--
--   * `validate_loan_for_approval` refuses it for `insufficient_guarantors`;
--   * `loan_guarantors_check_eligibility` refuses to add the missing one;
--   * and the only way out — an Owner returning it to draft — needed
--     `loans:approve`, which the person who submitted it does not hold.
--
-- LN260001 is that loan. On 9 December 2026 a Secretary/Treasurer could not
-- find the borrower's registered guarantor in the picker, so the application
-- reached `pending_approval` with none. It is still there. What happened next
-- is the part worth preventing: rather than wait, staff registered a second
-- client record for the same borrower and started again. The duplicate is
-- still in the register too.
--
-- The screens made it likelier. Approval requires
-- `greatest(business_settings.min_guarantors_required, product.min_guarantors)`
-- and both forms displayed the product's figure alone — so on a product asking
-- for none, under a business asking for one, the application form said "This
-- product requires none" and the loan form said "None required by this
-- product". Showing one number while enforcing another is how an officer comes
-- to submit an application they were told was complete.
--
-- ## What this migration does
--
--   1. **Refuses the submission** that would be un-completable. On
--      `draft → pending_approval`, the loan must already carry the number of
--      guarantors approval will ask for. Stated before the trusted-path
--      exemption, so `service_role` and a direct UPDATE are bound: the
--      one-screen application path has checked this since 11 December, and
--      the staged path writes the status directly.
--   2. **Lets the author take their own submission back.** An approver
--      returning an application for correction is a review decision and stays
--      `loans:approve`. The person who submitted it may now return it too,
--      while it is still awaiting a decision — the same reasoning as
--      abandoning a draft, which Polytos Phase 2 decided for the same reason.
--      `old.submitted_by` is stamped by this trigger from the session and
--      cannot be supplied, so it names whoever really did it.
--
-- The forms are corrected in the same change to show the effective minimum,
-- which is the number this rule asks for.
--
-- ## What it does not do
--
-- It does not touch the other guarantor rules, which are re-checked at
-- approval and are all fixable while an application waits: a consent can
-- still be signed, a guarantor's own profile can still be completed, a
-- suspended guarantor can still be reactivated. Only the count is unfixable
-- after submission, so only the count is refused before it.
--
-- It does not weaken who may decide. Nobody gains `loans:approve`, nobody may
-- approve their own application, and an application an approver has already
-- decided is `approved` or `cancelled` and does not come back here.
--
-- `loans_guard_transition` is restated in full because PostgreSQL replaces a
-- function body wholesale; every other rule in it is unchanged.
-- ===========================================================================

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
      ('cleared', 'active')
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
       or new.client_id is distinct from old.client_id
       or new.currency_code is distinct from old.currency_code
       or new.proposed_disbursement_date is distinct from old.proposed_disbursement_date
       -- Phase 13. The product is the agreement's price list and the proposed
       -- rate is the price asked under it. Both were frozen in practice --
       -- `capture_loan_product_snapshot` records them at approval -- and
       -- neither was frozen in the schema, so an approved loan could be moved
       -- to a different product and disagree with its own snapshot.
       or new.loan_product_id is distinct from old.loan_product_id
       or new.proposed_interest_rate_bps is distinct from old.proposed_interest_rate_bps then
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
  'BEFORE UPDATE on loans: the permitted transitions, the attribution the database stamps rather than accepts, what freezes when an application leaves draft, the capability each transition needs, and the guarantor count an application must already carry before it may be submitted. Binds service_role too.';

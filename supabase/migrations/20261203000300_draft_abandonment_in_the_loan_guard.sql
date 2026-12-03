-- ===========================================================================
-- Polytos Phase 2 — the loan transition guard learns about abandoning a draft
--
-- ## Why a second migration for one decision
--
-- 20261203000100 split `loans:cancel` into cancelling and abandoning, and
-- taught `cancel_loan()` the difference. It was not enough, and the reason is
-- worth recording because it is the same shape as the membership defect in
-- 20261203000200 and the same shape as everything Phase 1 found.
--
-- `cancel_loan()` does its work with an ordinary
-- `update public.loans set status = 'cancelled'`. That fires
-- `loans_guard_transition()`, which checks the capability for the transition
-- *again*, on its own account — correctly, because the trigger is what binds a
-- caller who skips the function and writes to the table directly.
--
-- So two layers had to agree and only one had been changed. The function
-- admitted the counter and the trigger refused it, with "Cancelling a loan
-- requires the loans:cancel capability." — naming a capability the caller was
-- not using, for an act it was not performing.
--
-- The duplication is deliberate and it is right. What was missing was the
-- second half of the change.
--
-- ## The rule, in full
--
-- A loan reaching `cancelled` has had one of three things happen to it, and
-- they are three different acts:
--
--   closure_kind = 'rejected'      a credit decision      loans:approve
--   from 'draft'                   abandoning your typing loans:cancel_draft
--   from anything else             withdrawing a loan     loans:cancel
--
-- `old.status` is what separates the second from the third, and it is the right
-- discriminator: the moment an application is submitted, somebody else is
-- waiting on it, and taking it back is a decision rather than a correction.
--
-- Holding `loans:cancel_draft` therefore confers nothing over a submitted or
-- approved loan, which is what makes it safe to give the counter.
--
-- ## Shape of this migration
--
-- The body is the live definition of `loans_guard_transition()` with one branch
-- added to the `cancelled` check. Every other rule — the loan number, the
-- transition whitelist, the disbursement and approval capabilities, the
-- immutable terms, the outstanding-balance checks and the service_role
-- exemption boundary — is byte-for-byte as it was.
--
-- Forward-only. No historical migration is edited.
-- ===========================================================================


CREATE OR REPLACE FUNCTION public.loans_guard_transition()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_allowed     boolean;
  v_approving   boolean;
  v_outstanding bigint;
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

    if new.status = 'draft' and old.status = 'pending_approval'
       and not public.user_has_permission('loans:approve') then
      raise exception 'Returning a loan to draft requires the loans:approve capability.'
        using errcode = 'P0001';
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
$function$;

comment on function public.loans_guard_transition() is
  'Guards every loan transition. Extended by Polytos Phase 2 decision D1: a draft reaching cancelled admits loans:cancel_draft as well as loans:cancel, a rejection still takes loans:approve, and withdrawing a submitted or approved loan still takes loans:cancel.';


-- ---------------------------------------------------------------------------
-- Prove both layers now say the same thing
--
-- The defect this migration fixes was two layers disagreeing, so the check is
-- that both mention the new capability. A migration that silently replaced
-- only one of them would leave the counter refused by a trigger, which is
-- exactly where this started.
-- ---------------------------------------------------------------------------

do $$
begin
  if pg_catalog.strpos(
       pg_catalog.pg_get_functiondef('public.loans_guard_transition'::regproc),
       'loans:cancel_draft') = 0 then
    raise exception
      'The loan transition guard does not mention loans:cancel_draft.';
  end if;

  if pg_catalog.strpos(
       pg_catalog.pg_get_functiondef('public.cancel_loan'::regproc),
       'loans:cancel_draft') = 0 then
    raise exception
      'cancel_loan() does not mention loans:cancel_draft: migration 20261203000100 is missing.';
  end if;

  -- Withdrawing an approved loan must still be the Owner's alone.
  if exists (
    select 1 from public.role_permissions
    where role_key = 'secretary_treasurer' and permission_key = 'loans:cancel'
  ) then
    raise exception
      'The Secretary/Treasurer must not hold loans:cancel.';
  end if;
end $$;

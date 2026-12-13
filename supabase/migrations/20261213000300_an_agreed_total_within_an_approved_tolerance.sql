-- ===========================================================================
-- A loan may carry the total the business agreed, within an approved tolerance
--
-- ## The defect this closes
--
-- This system computes a loan's total repayment from the principal, the rate
-- and the term. The business agrees a round figure with the borrower at the
-- counter and writes that on the agreement. The two differ by small amounts:
-- on the four loans carried in from the paper register, by tens of shillings
-- against totals in the hundreds of thousands.
--
-- There was nowhere to record the agreed figure, so the computed one won.
-- The schedule then collected a total the borrower had never agreed to, and
-- the difference showed up for the rest of the loan's life as a few shillings
-- of permanent arrears — or, the other way, as a borrower who had paid in full
-- according to their own agreement and whose loan would not clear.
--
-- ## What this migration does
--
--   1. `loans.agreed_total_repayment` records what was agreed. Null means
--      nothing was agreed separately and the computed total stands, which is
--      every loan in the system today.
--   2. `business_settings.agreed_total_tolerance_ugx` is the flat shilling
--      difference the business accepts without further authorisation. It
--      defaults to **zero**, which is exactly the behaviour before this
--      migration: nothing changes until the Owner sets it. The intended
--      initial production setting is 100.
--   3. A difference beyond the tolerance requires the Owner's explicit
--      approval and a recorded justification, through
--      `approve_loan_total_variance`. The approval names the two figures it
--      was shown, and `approve_loan` refuses it if either has moved since.
--   4. The calculated total, the agreed total, the difference and the
--      applicable rate are written to `loan_agreed_total_variances` and to
--      `audit_log`, beside the authorisation and the justification.
--
-- ## What stops this becoming a way to charge what the product forbids
--
-- The agreed total becomes the loan's interest, because the schema requires
-- `total_expected_repayment = principal_amount + total_interest`. A higher
-- agreed total is therefore more interest, and more interest is a higher
-- effective rate. Four things bound it, and they are the point of this
-- migration rather than a precaution around it:
--
--   * **The rate rules are untouched.** `approve_loan` still resolves the
--     rate exactly as before, still refuses an override on a product that
--     permits none, and still refuses a rate outside the product's band. The
--     rate it stores is the validated rate. The agreed total cannot change
--     it.
--   * **A ceiling on the interest, whichever route.** The interest implied by
--     the agreed total may never exceed what the product's own ceiling rate
--     would produce — its maximum where an override is permitted, its
--     standard rate where none is. A loan priced from a membership policy is
--     capped at the policy's own price. So a product that allows no override,
--     and every member loan, admit rounding and nothing more.
--   * **No bypass on the justified route.** Where the Owner approves a
--     difference beyond the tolerance, the ceiling is hard: not a shilling
--     over. The tolerance alone may exceed the ceiling, and then by no more
--     than itself.
--   * **A cap on the tolerance.** The setting's own CHECK limits it to 10,000
--     shillings, so the control cannot be widened into a loophole by editing
--     a setting. Raising that cap takes a migration, which is a reviewed code
--     change.
--
-- ## What it does not change
--
-- No existing loan. Every loan in the system has `agreed_total_repayment`
-- null, the tolerance is zero, and the agreed-total block in `approve_loan`
-- does nothing at all for a loan that carries no agreed figure. It does not
-- touch disbursement, the schedule generator, the ledger or the payment
-- engine: by the time any of them runs, `total_expected_repayment` is a single
-- agreed number as it always was, and the contractual breakdown sums to it.
--
-- `approve_loan` and `loans_guard_transition` are restated in full because
-- PostgreSQL replaces a function body wholesale; every other rule in both is
-- unchanged.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. The tolerance, and its own ceiling
-- ---------------------------------------------------------------------------

alter table public.business_settings
  add column agreed_total_tolerance_ugx bigint not null default 0;

alter table public.business_settings
  add constraint business_settings_agreed_total_tolerance_bounded
  check (agreed_total_tolerance_ugx between 0 and 10000);

comment on column public.business_settings.agreed_total_tolerance_ugx is
  'The flat shilling difference between a loan''s agreed total and its calculated total that the business accepts without further authorisation. Zero means none, which is the behaviour before this setting existed. Capped at 10,000 by its own CHECK so the tolerance cannot be widened into a way around the products'' rate ceilings; raising the cap takes a migration.';

-- ---------------------------------------------------------------------------
-- 2. The agreed total, and the authorisation for a difference beyond rounding
-- ---------------------------------------------------------------------------

alter table public.loans
  add column agreed_total_repayment bigint,
  add column agreed_total_variance_approved_by uuid references public.profiles (id) on delete set null,
  add column agreed_total_variance_approved_at timestamptz,
  add column agreed_total_variance_justification text,
  add column agreed_total_variance_agreed bigint,
  add column agreed_total_variance_calculated bigint;

comment on column public.loans.agreed_total_repayment is
  'The total repayment the business agreed with the borrower, as written on the agreement. Null means none was agreed separately and the calculated total stands. Frozen with the rest of the terms once the application leaves draft.';
comment on column public.loans.agreed_total_variance_justification is
  'Why the Owner accepted a difference between the agreed and the calculated total that is larger than the business''s tolerance. Recorded by approve_loan_total_variance; refused to every other writer.';
comment on column public.loans.agreed_total_variance_agreed is
  'The agreed total the Owner was shown when they approved the difference. approve_loan refuses an approval whose figures no longer match the loan.';
comment on column public.loans.agreed_total_variance_calculated is
  'The calculated total the Owner was shown when they approved the difference.';

-- An agreed total that is less than the principal would be negative interest,
-- which is not a rounding difference but a gift, and nothing in the schema or
-- the ledger is prepared for one.
alter table public.loans
  add constraint loans_agreed_total_not_below_principal
  check (agreed_total_repayment is null
         or agreed_total_repayment >= principal_amount);

-- An approval is one act: who, when, why, and the two figures it was given.
-- Half of it is not an approval.
alter table public.loans
  add constraint loans_agreed_total_variance_approval_whole
  check (
    (agreed_total_variance_approved_by is null
     and agreed_total_variance_approved_at is null
     and agreed_total_variance_justification is null
     and agreed_total_variance_agreed is null
     and agreed_total_variance_calculated is null)
    or
    (agreed_total_variance_approved_by is not null
     and agreed_total_variance_approved_at is not null
     and agreed_total_variance_justification is not null
     and agreed_total_variance_agreed is not null
     and agreed_total_variance_calculated is not null)
  );

alter table public.loans
  add constraint loans_agreed_total_variance_justification_said
  check (agreed_total_variance_justification is null
         or (pg_catalog.btrim(agreed_total_variance_justification) <> ''
             and pg_catalog.char_length(agreed_total_variance_justification) <= 2000));

-- An approval of a difference on a loan that carries no agreed total is an
-- approval of nothing.
alter table public.loans
  add constraint loans_agreed_total_variance_needs_agreed_total
  check (agreed_total_variance_approved_by is null
         or agreed_total_repayment is not null);

-- ---------------------------------------------------------------------------
-- 3. The register
--
-- Append-only, like every other register in this schema: the figures a loan
-- was approved against are evidence. One row per approval of a loan, so a
-- restatement that changes the agreed total adds a row rather than editing
-- the one that recorded what was agreed the first time.
-- ---------------------------------------------------------------------------

create table public.loan_agreed_total_variances (
  id uuid primary key default pg_catalog.gen_random_uuid(),

  loan_id     uuid not null references public.loans (id) on delete restrict,
  loan_number text not null,

  -- The agreement the figures belong to, so the register can be read without
  -- joining a loan whose terms a later restatement may have moved on.
  principal_amount  bigint  not null,
  loan_term_months  integer not null,
  interest_rate_bps integer not null,
  interest_method   text    not null,
  interest_basis    text,

  -- The four figures.
  calculated_total bigint not null,
  agreed_total     bigint not null,
  difference       bigint not null,

  tolerance_applied bigint  not null,
  within_tolerance  boolean not null,

  -- Null on the tolerance route: nothing was authorised because nothing
  -- needed authorising.
  approved_by    uuid references public.profiles (id) on delete set null,
  approved_at    timestamptz,
  justification  text,

  recorded_at       timestamptz not null default pg_catalog.now(),
  recorded_by       uuid references public.profiles (id) on delete set null,
  recorded_by_label text not null,

  constraint loan_agreed_total_variances_difference_follows
    check (difference = agreed_total - calculated_total),
  constraint loan_agreed_total_variances_totals_positive
    check (calculated_total > 0 and agreed_total > 0),
  constraint loan_agreed_total_variances_tolerance_non_negative
    check (tolerance_applied >= 0),
  constraint loan_agreed_total_variances_within_follows
    check (within_tolerance = (pg_catalog.abs(difference) <= tolerance_applied)),
  -- A difference beyond the tolerance was authorised, or it did not happen.
  constraint loan_agreed_total_variances_beyond_tolerance_authorised
    check (within_tolerance
           or (approved_by is not null
               and approved_at is not null
               and pg_catalog.btrim(coalesce(justification, '')) <> ''))
);

comment on table public.loan_agreed_total_variances is
  'One row per approved loan that carried an agreed total: what the engine calculated, what the business agreed, the difference, the rate it was priced at, and — where the difference exceeded the tolerance — who approved it and why.';

create index loan_agreed_total_variances_loan_idx
  on public.loan_agreed_total_variances (loan_id, recorded_at desc);

alter table public.loan_agreed_total_variances enable row level security;

-- The Data API is given nothing by default and reads through the policy below.
revoke all on table public.loan_agreed_total_variances from anon, authenticated;
grant select on table public.loan_agreed_total_variances to authenticated;

-- Readable by anyone who may read a loan; written only by `approve_loan`,
-- which is SECURITY DEFINER and owns the insert. The capability call is in a
-- scalar subquery so it is evaluated once per statement rather than once per
-- row — the Phase 18 hoisting rule that tests/db/rls-hoisting.test.ts holds
-- every policy to.
create policy loan_agreed_total_variances_select_with_permission
  on public.loan_agreed_total_variances for select
  to authenticated
  using ((select public.user_has_permission('loans:view')));

create trigger loan_agreed_total_variances_no_update
  before update on public.loan_agreed_total_variances
  for each row execute function public.reject_mutation();

create trigger loan_agreed_total_variances_no_delete
  before delete on public.loan_agreed_total_variances
  for each row execute function public.reject_mutation();

-- ---------------------------------------------------------------------------
-- 4. The capability
--
-- The Owner's alone, like `loans:cancel`. A Manager may approve a loan; only
-- the Owner may accept a total that differs from the one the business's own
-- engine computed, because that is a decision about the price rather than
-- about the borrower.
-- ---------------------------------------------------------------------------

insert into public.permissions (key, description)
values
  ('loans:approve_total_variance',
   'Accept a difference between a loan''s agreed total repayment and the total this system calculates, where the difference is larger than the business''s tolerance. Requires a recorded justification. Confers no power to change a rate, to approve a loan, or to exceed a product''s rate ceiling: approve_loan refuses an agreed total whose implied interest is above what the product permits, however the difference was authorised.')
on conflict (key) do update set description = excluded.description;

insert into public.role_permissions (role_key, permission_key)
values ('owner_admin', 'loans:approve_total_variance')
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 5. What the engine makes of a loan, read-only
--
-- The same arithmetic `approve_loan` performs, without any of its decisions:
-- no capability check, no validation, no writes. It exists so the Owner can be
-- shown the two figures before approving the difference between them, and so
-- the approval can record the calculated figure it was given.
--
-- Advisory by construction. `approve_loan` computes its own total and refuses
-- an approval whose recorded figure does not match it, so a disagreement
-- between this function and that one fails closed — the Owner is asked to
-- approve again — rather than letting an approval stand against a figure
-- nobody saw.
-- ---------------------------------------------------------------------------

create or replace function public.loan_calculated_total_repayment(p_loan_id uuid)
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_loan     public.loans;
  v_product  public.loan_products;
  v_member   record;
  v_policy   public.membership_policy_versions;
  v_rate_bps integer;
  v_method   text;
  v_basis    text;
  v_interest bigint;
begin
  select * into v_loan from public.loans where id = p_loan_id;
  if not found then return null; end if;

  select * into v_product from public.loan_products where id = v_loan.loan_product_id;
  if v_product.id is null then return null; end if;

  if v_product.interest_source = 'membership_policy' then
    select * into v_member
    from public.member_loan_eligibility_of(
      v_loan.client_id, v_loan.principal_amount, v_loan.loan_term_months,
      v_loan.repayment_frequency, public.business_date()
    );

    if v_member.policy_version_id is null then return null; end if;

    select * into v_policy
    from public.membership_policy_versions where id = v_member.policy_version_id;

    v_rate_bps := v_policy.member_loan_interest_rate_bps;
    v_basis    := v_policy.interest_basis;
    v_method   := v_policy.interest_method;
  else
    v_rate_bps := coalesce(v_loan.proposed_interest_rate_bps,
                           v_product.default_interest_rate_bps);
    v_method   := v_product.interest_method;
    v_basis    := null;
  end if;

  if v_basis is null then
    select pg_catalog.sum(b.interest) into v_interest
    from public.calculate_loan_breakdown(
      v_loan.principal_amount, v_rate_bps, v_loan.loan_term_months
    ) b;
  else
    select pg_catalog.sum(b.interest) into v_interest
    from public.member_loan_interest(
      v_loan.principal_amount, v_rate_bps, v_loan.loan_term_months,
      v_basis, v_method
    ) b;
  end if;

  if v_interest is null then return null; end if;

  return v_loan.principal_amount + v_interest;
end;
$$;

comment on function public.loan_calculated_total_repayment(uuid) is
  'The total repayment this system computes for a loan from its principal, its resolved rate and its term. Read-only and advisory: approve_loan computes its own and refuses an approval recorded against a different figure. Null where the price cannot yet be determined.';

revoke all on function public.loan_calculated_total_repayment(uuid) from public, anon, authenticated;
grant execute on function public.loan_calculated_total_repayment(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. The Owner's approval of a difference beyond rounding
-- ---------------------------------------------------------------------------

create or replace function public.approve_loan_total_variance(
  p_loan_id uuid,
  p_justification text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_loan       public.loans;
  v_actor      uuid;
  v_calculated bigint;
  v_tolerance  bigint;
  v_difference bigint;
begin
  select * into v_loan from public.loans where id = p_loan_id for update;

  if not found then
    raise exception 'No such loan.' using errcode = 'P0001';
  end if;

  if auth.uid() is not null
     and not public.user_has_permission('loans:approve_total_variance') then
    raise exception
      'Accepting a difference between the agreed and the calculated total requires the loans:approve_total_variance capability.'
      using errcode = 'P0001';
  end if;

  -- An approval has to name a person. On a trusted path there is no session to
  -- name one from, and an unattributed approval of a figure is worth nothing to
  -- the auditor who comes asking who accepted it.
  v_actor := public.current_profile_id();

  if v_actor is null then
    raise exception
      'An approval of an agreed-total difference has to name the person who gave it, and this session names nobody.'
      using errcode = 'P0001';
  end if;

  if v_loan.status not in ('draft', 'pending_approval') then
    raise exception
      'A difference is approved while the application is being decided; this loan is %.',
      v_loan.status
      using errcode = 'P0001';
  end if;

  if v_loan.agreed_total_repayment is null then
    raise exception
      'Loan % carries no agreed total, so there is no difference to approve. Record what was agreed with the borrower first.',
      v_loan.loan_number
      using errcode = 'P0001';
  end if;

  if pg_catalog.btrim(coalesce(p_justification, '')) = '' then
    raise exception
      'Say why the business is accepting a total other than the one it calculated. The reason is kept with the loan.'
      using errcode = 'P0001';
  end if;

  v_calculated := public.loan_calculated_total_repayment(p_loan_id);

  if v_calculated is null then
    raise exception
      'The calculated total for loan % cannot be determined yet, so there is no difference to approve.',
      v_loan.loan_number
      using errcode = 'P0001';
  end if;

  select coalesce(bs.agreed_total_tolerance_ugx, 0) into v_tolerance
  from public.business_settings bs where bs.id = 1;

  v_tolerance  := coalesce(v_tolerance, 0);
  v_difference := v_loan.agreed_total_repayment - v_calculated;

  -- Nothing to approve is not an approval. Recording one would put a
  -- justification on the loan for a decision nobody had to make, and the
  -- register would then read as though every rounding difference had been
  -- escalated.
  if pg_catalog.abs(v_difference) <= v_tolerance then
    raise exception
      'The agreed total of % differs from the calculated total of % by %, which is within the % the business accepts. There is nothing to approve.',
      v_loan.agreed_total_repayment, v_calculated,
      pg_catalog.abs(v_difference), v_tolerance
      using errcode = 'P0001';
  end if;

  -- The marker `loans_guard_transition` looks for. Set for this statement
  -- only: the guard refuses these columns to every other writer, including
  -- `service_role` and a direct UPDATE, so an approval cannot be written by
  -- whoever happens to be editing the loan.
  perform pg_catalog.set_config('app.loan_variance_approval', 'on', true);

  update public.loans
     set agreed_total_variance_approved_by      = v_actor,
         agreed_total_variance_approved_at      = pg_catalog.now(),
         agreed_total_variance_justification    = pg_catalog.btrim(p_justification),
         agreed_total_variance_agreed           = v_loan.agreed_total_repayment,
         agreed_total_variance_calculated       = v_calculated
   where id = p_loan_id;

  perform pg_catalog.set_config('app.loan_variance_approval', 'off', true);

  insert into public.audit_log (
    actor_profile_id, actor_auth_user_id, actor_label,
    action, entity_type, entity_id, new_values
  )
  values (
    v_actor, auth.uid(), public.audit_actor_label(),
    'loan.agreed_total_variance_approved', 'loan', p_loan_id::text,
    pg_catalog.jsonb_build_object(
      'loan_number', v_loan.loan_number,
      'calculated_total', v_calculated,
      'agreed_total', v_loan.agreed_total_repayment,
      'difference', v_difference,
      'interest_rate_bps', coalesce(v_loan.proposed_interest_rate_bps,
                                    v_loan.interest_rate_bps),
      'tolerance_applied', v_tolerance,
      'justification', pg_catalog.btrim(p_justification)
    )
  );

  return p_loan_id;
end;
$$;

comment on function public.approve_loan_total_variance(uuid, text) is
  'The Owner accepts a difference between a loan''s agreed total repayment and the total this system calculates, where the difference is larger than business_settings.agreed_total_tolerance_ugx. Records who, when, why and both figures. Confers nothing: approve_loan still refuses an agreed total whose implied interest exceeds the product''s rate ceiling.';

revoke all on function public.approve_loan_total_variance(uuid, text) from public, anon, authenticated;
grant execute on function public.approve_loan_total_variance(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. The transition guard, restated
--
-- Two additions: the agreed total freezes with the rest of the terms when the
-- application leaves draft, and the approval columns may be written only by
-- `approve_loan_total_variance`. Both are stated before the trusted-path
-- exemption, so `service_role` and a direct UPDATE are bound by them.
-- ---------------------------------------------------------------------------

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
  v_variance_approval boolean := coalesce(
    pg_catalog.current_setting('app.loan_variance_approval', true), ''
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
       or new.client_id is distinct from old.client_id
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
  'Enforces the loan state machine, the attribution of every transition, the terms freeze past draft, the guarantor count an application needs before it is submitted, and that an agreed-total difference is approved only through approve_loan_total_variance.';

-- ---------------------------------------------------------------------------
-- 8. Approval, restated
--
-- One addition, between computing the breakdown and writing it: a loan that
-- carries an agreed total is approved against that total, within the rules
-- set out at the head of this migration. Everything else — the capability,
-- the validation, the rate resolution, the product bands, the snapshots, the
-- membership pledge and the invariant asserted over it — is unchanged.
-- ---------------------------------------------------------------------------

create or replace function public.approve_loan(p_loan_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_capacity_account_id uuid;
  v_loan      public.loans;
  v_client    public.clients;
  v_product   public.loan_products;
  v_rate_bps  integer;
  v_method    text;
  v_basis     text;
  v_failures  text;
  v_total_interest bigint;
  v_total_expected bigint;
  v_actor     uuid;
  v_member    record;
  v_policy    public.membership_policy_versions;
  v_pledged   bigint;
  -- Held separately from `v_member` because the UPDATE below runs for every
  -- product, and PL/pgSQL substitutes a record's fields into a statement
  -- eagerly: referencing `v_member.membership_id` inside a CASE would raise
  -- "record is not assigned yet" on every ordinary loan, whichever arm of the
  -- CASE would have been taken.
  v_membership_id uuid;
  -- --- The agreed total, and the tolerance it is allowed ------------------
  v_agreed          bigint;
  v_calculated      bigint;
  v_difference      bigint := 0;
  v_tolerance       bigint;
  v_ceiling_rate    integer;
  v_ceiling_interest bigint;
  v_last_period     integer;
  v_final_interest  bigint;
begin
  v_actor := public.current_profile_id();

  select * into v_loan from public.loans where id = p_loan_id for update;

  if not found then
    raise exception 'No such loan.' using errcode = 'P0001';
  end if;

  if v_loan.status <> 'pending_approval' then
    raise exception
      'Only a loan awaiting approval can be approved; this one is %.', v_loan.status
      using errcode = 'P0001';
  end if;

  if auth.uid() is not null and not public.user_has_permission('loans:approve') then
    raise exception 'Approving a loan requires the loans:approve capability.'
      using errcode = 'P0001';
  end if;

  select * into v_client from public.clients where id = v_loan.client_id;
  select * into v_product from public.loan_products where id = v_loan.loan_product_id;

  if v_product.id is null then
    raise exception 'Loan % names no product, so it has no terms to approve.',
      v_loan.loan_number using errcode = 'P0001';
  end if;

  -- Serialize decisions that can reopen debt against withdrawal or bereavement payment.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('policy_client_financial:' || v_loan.client_id::text)
  );

  -- --- Polytos Phase 3: the capacity lock, before validation -------------
  --
  -- Taken here rather than after validation, which is the whole point. Two
  -- approvals that each validated against the same untouched savings balance
  -- and then each pledged it would both succeed, and the member's savings
  -- would secure twice what they can. The lock makes the second approval
  -- validate against a balance the first has already pledged against, so it
  -- is refused by `member_amount_above_ceiling` rather than by a constraint
  -- nobody can explain.
  for v_capacity_account_id in
    select sa.id from public.savings_accounts sa
    where sa.client_id = v_loan.client_id order by sa.id
  loop
    perform public.lock_savings_capacity(v_capacity_account_id);
  end loop;

  if coalesce(v_product.requires_membership, false) then
    perform public.lock_savings_capacity((
      select sa.id
      from public.savings_accounts sa
      join public.memberships m on m.id = sa.membership_id
      where m.client_id = v_loan.client_id
        and m.status in ('pending', 'active', 'suspended')
    ));
  end if;

  select pg_catalog.string_agg(failure_code, ', ' order by failure_code)
    into v_failures
  from public.validate_loan_for_approval(p_loan_id);

  if v_failures is not null then
    raise exception 'This loan cannot be approved: %', v_failures
      using errcode = 'P0001';
  end if;

  -- --- The price ----------------------------------------------------------
  if v_product.interest_source = 'membership_policy' then
    -- Polytos Phase 3. From the borrower's own frozen version. Validation has
    -- already established that the member exists, that lending is open under
    -- that version — which requires all three pricing decisions to have been
    -- made — and that the amount, term and cadence are permitted.
    select * into v_member
    from public.member_loan_eligibility_of(
      v_loan.client_id,
      v_loan.principal_amount,
      v_loan.loan_term_months,
      v_loan.repayment_frequency,
      public.business_date()
    );

    if v_member.membership_id is null or not v_member.may_proceed then
      -- Unreachable while validation runs immediately above, and asserted
      -- anyway: this is the statement that stops a future edit reordering the
      -- two and pricing a loan nobody was eligible for.
      raise exception
        'Loan % is priced from a membership policy but the borrower is not eligible. This is a defect: validation should have refused it.',
        v_loan.loan_number using errcode = 'P0001';
    end if;

    select * into v_policy
    from public.membership_policy_versions where id = v_member.policy_version_id;

    v_rate_bps      := v_policy.member_loan_interest_rate_bps;
    v_basis         := v_policy.interest_basis;
    v_method        := v_policy.interest_method;
    v_membership_id := v_member.membership_id;

    -- An override is impossible for a policy-priced product — a CHECK
    -- constraint refuses `interest_override_allowed` on one — but a proposed
    -- rate on the application would otherwise be silently ignored, and a
    -- silently ignored rate is a quote the business did not honour.
    if v_loan.proposed_interest_rate_bps is not null
       and v_loan.proposed_interest_rate_bps <> v_rate_bps then
      raise exception
        'A member loan is priced at the % bp its membership policy version sets; this application proposes % bp.',
        v_rate_bps, v_loan.proposed_interest_rate_bps
        using errcode = 'P0001';
    end if;
  else
    v_rate_bps := coalesce(v_loan.proposed_interest_rate_bps, v_product.default_interest_rate_bps);
    v_method   := v_product.interest_method;
    v_basis    := null;

    if v_rate_bps <> v_product.default_interest_rate_bps then
      if not v_product.interest_override_allowed then
        raise exception
          '% does not permit a rate other than its standard %.',
          v_product.name, v_product.default_interest_rate_bps
          using errcode = 'P0001';
      end if;

      if v_rate_bps < v_product.min_interest_rate_bps
         or v_rate_bps > v_product.max_interest_rate_bps then
        raise exception
          'A rate of % bp is outside what % permits (% to % bp).',
          v_rate_bps, v_product.name,
          v_product.min_interest_rate_bps, v_product.max_interest_rate_bps
          using errcode = 'P0001';
      end if;
    end if;
  end if;

  if v_loan.principal_amount < v_product.min_amount
     or v_loan.principal_amount > v_product.max_amount then
    raise exception
      '% lends between % and %; this application is for %.',
      v_product.name, v_product.min_amount, v_product.max_amount,
      v_loan.principal_amount
      using errcode = 'P0001';
  end if;

  if v_loan.loan_term_months < v_product.min_term_months
     or v_loan.loan_term_months > v_product.max_term_months then
    raise exception
      '% runs for % to % months; this application is for %.',
      v_product.name, v_product.min_term_months, v_product.max_term_months,
      v_loan.loan_term_months
      using errcode = 'P0001';
  end if;

  if v_product.allowed_term_months is not null
     and not (v_loan.loan_term_months = any (v_product.allowed_term_months)) then
    raise exception
      '% is not a duration % offers.', v_loan.loan_term_months, v_product.name
      using errcode = 'P0001';
  end if;

  if not (v_loan.repayment_frequency = any (v_product.allowed_repayment_frequencies)) then
    raise exception
      '% does not offer the % repayment cadence.',
      v_product.name, v_loan.repayment_frequency
      using errcode = 'P0001';
  end if;

  -- --- The breakdown ------------------------------------------------------
  -- One engine call either way. For an ordinary loan the arguments make
  -- `member_loan_interest` delegate straight to `calculate_loan_breakdown`,
  -- which is the function that produced every existing agreement — so this is
  -- the same arithmetic reached by one more frame, not a second engine.
  if v_basis is null then
    select pg_catalog.sum(b.interest) into v_total_interest
    from public.calculate_loan_breakdown(
      v_loan.principal_amount, v_rate_bps, v_loan.loan_term_months
    ) b;
  else
    select pg_catalog.sum(b.interest) into v_total_interest
    from public.member_loan_interest(
      v_loan.principal_amount, v_rate_bps, v_loan.loan_term_months,
      v_basis, v_method
    ) b;
  end if;

  v_calculated     := v_loan.principal_amount + v_total_interest;
  v_total_expected := v_calculated;

  -- --- The agreed total ---------------------------------------------------
  --
  -- The business agrees a round total with the borrower at the counter and
  -- writes it on the agreement. This engine computes one from the principal,
  -- the rate and the term, and the two differ by small amounts: on the four
  -- loans carried in from the register, by tens of shillings. Until now the
  -- computed figure simply won, so the schedule collected a total the borrower
  -- had never agreed to and the difference surfaced as a permanent few
  -- shillings of arrears or of overpayment.
  --
  -- `agreed_total_repayment` records what was agreed. Null means nothing was
  -- agreed separately and the computed total stands, which is every loan
  -- written before this migration and every loan where the two agree.
  --
  -- ## What stops this becoming a way to charge what the product forbids
  --
  -- The agreed total becomes the loan's interest: the schema requires
  -- `total_expected_repayment = principal + total_interest`, so a higher
  -- agreed total *is* more interest. Three rules bound it:
  --
  --   1. A difference within the Owner-approved tolerance is accepted. The
  --      tolerance lives in `business_settings`, defaults to zero — which is
  --      the behaviour before this migration — and its own CHECK caps it, so
  --      the setting cannot be raised into a loophole without a migration.
  --   2. A difference beyond the tolerance requires the Owner's explicit
  --      approval and a recorded justification, through
  --      `approve_loan_total_variance`. The approval names the figures it was
  --      given and is refused here if either has moved since.
  --   3. Whichever route, the interest implied by the agreed total may never
  --      exceed what the product's own rate ceiling would produce — plus, on
  --      the tolerance route only, the tolerance itself. A justified variance
  --      cannot exceed the ceiling by a shilling. So the rate restrictions
  --      cannot be reached around: a product that permits no override, and
  --      every membership-policy price, admit no variance beyond rounding.
  v_agreed := v_loan.agreed_total_repayment;

  if v_agreed is not null then
    select coalesce(bs.agreed_total_tolerance_ugx, 0) into v_tolerance
    from public.business_settings bs where bs.id = 1;

    v_tolerance  := coalesce(v_tolerance, 0);
    v_difference := v_agreed - v_calculated;

    -- The ceiling. For a product priced from a membership policy, or one that
    -- permits no override, the ceiling is the price itself — so those loans
    -- admit rounding and nothing else, which is what a policy rate means.
    if v_basis is not null then
      v_ceiling_interest := v_total_interest;
    else
      v_ceiling_rate := case
        when v_product.interest_override_allowed then v_product.max_interest_rate_bps
        else v_product.default_interest_rate_bps
      end;

      select pg_catalog.sum(b.interest) into v_ceiling_interest
      from public.calculate_loan_breakdown(
        v_loan.principal_amount, v_ceiling_rate, v_loan.loan_term_months
      ) b;
    end if;

    if v_difference <> 0 and pg_catalog.abs(v_difference) > v_tolerance then
      if v_loan.agreed_total_variance_approved_by is null then
        raise exception
          'The agreed total of % differs from the calculated total of % by %, which is more than the % the business accepts without approval. An Owner must approve the difference and record why.',
          v_agreed, v_calculated, pg_catalog.abs(v_difference), v_tolerance
          using errcode = 'P0001';
      end if;

      -- The approval names the two figures it was shown. If either has moved
      -- since — the officer edited the agreed total, or the terms changed and
      -- the engine now computes something else — it is an approval of a
      -- different difference, and this is not it.
      if v_loan.agreed_total_variance_agreed is distinct from v_agreed
         or v_loan.agreed_total_variance_calculated is distinct from v_calculated then
        raise exception
          'The approved difference was % against %, and this loan now stands at % against %. The figures changed after the approval, so it must be approved again.',
          v_loan.agreed_total_variance_agreed,
          v_loan.agreed_total_variance_calculated,
          v_agreed, v_calculated
          using errcode = 'P0001';
      end if;

      if v_agreed - v_loan.principal_amount > v_ceiling_interest then
        raise exception
          'An agreed total of % would charge % in interest on a principal of %, and % permits at most %. An approved difference cannot exceed the product''s rate ceiling.',
          v_agreed, v_agreed - v_loan.principal_amount, v_loan.principal_amount,
          v_product.name, v_ceiling_interest
          using errcode = 'P0001';
      end if;
    elsif v_agreed - v_loan.principal_amount > v_ceiling_interest + v_tolerance then
      -- Within the tolerance by difference, but still above the ceiling: only
      -- possible on a loan already priced at the ceiling, and permitted by no
      -- more than the tolerance the Owner set.
      raise exception
        'An agreed total of % would charge % in interest on a principal of %, and % permits at most % even allowing for rounding.',
        v_agreed, v_agreed - v_loan.principal_amount, v_loan.principal_amount,
        v_product.name, v_ceiling_interest + v_tolerance
        using errcode = 'P0001';
    end if;

    v_total_interest := v_agreed - v_loan.principal_amount;
    v_total_expected := v_agreed;
  end if;

  -- --- The breakdown's final month carries the difference -----------------
  --
  -- `loan_periods` is append-only, so the rounding is written into the rows
  -- rather than applied to them afterwards, and it goes on the last
  -- contractual month because that is where the business puts it: the final
  -- collection is the one that finishes the loan. Principal portions are
  -- untouched, so the schema's `total_obligation = principal + interest`
  -- holds and the principal still amortises to zero.
  if v_basis is null then
    select b.period_number, b.interest into v_last_period, v_final_interest
    from public.calculate_loan_breakdown(
      v_loan.principal_amount, v_rate_bps, v_loan.loan_term_months
    ) b
    order by b.period_number desc
    limit 1;
  else
    select b.period_number, b.interest into v_last_period, v_final_interest
    from public.member_loan_interest(
      v_loan.principal_amount, v_rate_bps, v_loan.loan_term_months,
      v_basis, v_method
    ) b
    order by b.period_number desc
    limit 1;
  end if;

  if v_final_interest + v_difference < 0 then
    raise exception
      'An agreed total of % is % below the calculated total, which is more interest than the final month of this loan carries (%). Correct the agreed total or the terms.',
      v_agreed, - v_difference, v_final_interest
      using errcode = 'P0001';
  end if;

  if v_basis is null then
    insert into public.loan_periods (
      loan_id, period_number, opening_principal,
      principal_portion, interest, total_obligation, closing_principal
    )
    select
      p_loan_id, b.period_number, b.opening_principal,
      b.principal_portion,
      b.interest + case when b.period_number = v_last_period then v_difference else 0 end,
      b.total_obligation + case when b.period_number = v_last_period then v_difference else 0 end,
      b.closing_principal
    from public.calculate_loan_breakdown(
      v_loan.principal_amount, v_rate_bps, v_loan.loan_term_months
    ) b;
  else
    insert into public.loan_periods (
      loan_id, period_number, opening_principal,
      principal_portion, interest, total_obligation, closing_principal
    )
    select
      p_loan_id, b.period_number, b.opening_principal,
      b.principal_portion,
      b.interest + case when b.period_number = v_last_period then v_difference else 0 end,
      b.total_obligation + case when b.period_number = v_last_period then v_difference else 0 end,
      b.closing_principal
    from public.member_loan_interest(
      v_loan.principal_amount, v_rate_bps, v_loan.loan_term_months,
      v_basis, v_method
    ) b;
  end if;

  insert into public.loan_client_snapshots (
    loan_id, client_id, client_number, full_name, phone, alternative_phone,
    sex, date_of_birth, occupation, business_type, village_area, district,
    client_status_at_origination
  )
  values (
    p_loan_id, v_client.id, v_client.client_number, v_client.full_name,
    v_client.phone, v_client.alternative_phone, v_client.sex,
    v_client.date_of_birth, v_client.occupation, v_client.business_type,
    v_client.village_area, v_client.district, v_client.status
  );

  -- --- The guarantors, frozen onto the application's own rows -------------
  update public.loan_guarantors lg
     set snapshot_full_name = src.full_name,
         snapshot_phone = src.phone,
         snapshot_alternative_phone = src.alternative_phone,
         snapshot_sex = src.sex,
         snapshot_date_of_birth = src.date_of_birth,
         snapshot_occupation = src.occupation,
         snapshot_location = src.location,
         snapshot_district = src.district,
         snapshot_had_photograph = src.had_photograph,
         snapshot_had_identification = src.had_identification,
         snapshot_at = pg_catalog.now()
    from (
      select
        lg2.id,
        coalesce(c.full_name, g.full_name) as full_name,
        coalesce(c.phone, g.phone) as phone,
        coalesce(c.alternative_phone, g.alternative_phone) as alternative_phone,
        coalesce(c.sex, g.sex) as sex,
        coalesce(c.date_of_birth, g.date_of_birth) as date_of_birth,
        coalesce(c.occupation, g.occupation) as occupation,
        coalesce(c.village_area, g.location) as location,
        coalesce(c.district, g.district) as district,
        coalesce(g.photo_path is not null, false) as had_photograph,
        case
          when lg2.guarantor_client_id is not null
            then exists (select 1 from public.client_identities ci
                          where ci.client_id = lg2.guarantor_client_id)
          else exists (select 1 from public.guarantor_identities gi
                        where gi.guarantor_id = lg2.guarantor_id)
        end as had_identification
      from public.loan_guarantors lg2
      left join public.clients c on c.id = lg2.guarantor_client_id
      left join public.guarantors g on g.id = lg2.guarantor_id
      where lg2.loan_id = p_loan_id and lg2.snapshot_at is null
    ) src
   where src.id = lg.id;

  -- --- The identity snapshots, into the protected table ------------------
  insert into public.loan_identity_snapshots (loan_id, subject_type, subject_id, nin)
  select p_loan_id, 'client', ci.client_id, ci.nin
  from public.client_identities ci
  where ci.client_id = v_client.id
  union all
  select p_loan_id, 'guarantor', g.id, gi.nin
  from public.loan_guarantors lg
  join public.guarantors g on g.id = lg.guarantor_id
  join public.guarantor_identities gi on gi.guarantor_id = g.id
  where lg.loan_id = p_loan_id
  union all
  select p_loan_id, 'client', ci.client_id, ci.nin
  from public.loan_guarantors lg
  join public.client_identities ci on ci.client_id = lg.guarantor_client_id
  where lg.loan_id = p_loan_id
  on conflict (loan_id, subject_type, subject_id) do nothing;

  update public.loans
     set status = 'approved',
         interest_rate_bps = v_rate_bps,
         interest_method = v_method,
         interest_basis = v_basis,
         membership_id = v_membership_id,
         total_interest = v_total_interest,
         total_expected_repayment = v_total_expected,
         min_loan_amount_applied = v_product.min_amount,
         max_loan_amount_applied = v_product.max_amount,
         grace_period_days_applied = v_product.grace_period_days,
         penalty_rate_bps_applied = v_product.penalty_rate_bps
   where id = p_loan_id;

  perform public.capture_loan_product_snapshot(p_loan_id);

  -- --- What was agreed, what was calculated, and under which rate ---------
  --
  -- Written whenever an agreed total was carried, including when it matched
  -- to the shilling: "the two agreed" is a finding an auditor wants recorded,
  -- not an absence. The register holds the four figures the Owner asked for —
  -- calculated, agreed, difference and the applicable rate — beside the
  -- authorisation and the justification, and the same four go into the audit
  -- log, which is where the history is searched.
  if v_agreed is not null then
    insert into public.loan_agreed_total_variances (
      loan_id, loan_number, principal_amount, loan_term_months,
      interest_rate_bps, interest_method, interest_basis,
      calculated_total, agreed_total, difference,
      tolerance_applied, within_tolerance,
      approved_by, approved_at, justification,
      recorded_by, recorded_by_label
    )
    values (
      p_loan_id, v_loan.loan_number, v_loan.principal_amount, v_loan.loan_term_months,
      v_rate_bps, v_method, v_basis,
      v_calculated, v_agreed, v_difference,
      coalesce(v_tolerance, 0),
      pg_catalog.abs(v_difference) <= coalesce(v_tolerance, 0),
      v_loan.agreed_total_variance_approved_by,
      v_loan.agreed_total_variance_approved_at,
      v_loan.agreed_total_variance_justification,
      v_actor, public.audit_actor_label()
    );

    insert into public.audit_log (
      actor_profile_id, actor_auth_user_id, actor_label,
      action, entity_type, entity_id, new_values
    )
    values (
      v_actor, auth.uid(), public.audit_actor_label(),
      'loan.agreed_total_applied', 'loan', p_loan_id::text,
      pg_catalog.jsonb_build_object(
        'loan_number', v_loan.loan_number,
        'calculated_total', v_calculated,
        'agreed_total', v_agreed,
        'difference', v_difference,
        'interest_rate_bps', v_rate_bps,
        'interest_method', v_method,
        'interest_basis', v_basis,
        'tolerance_applied', coalesce(v_tolerance, 0),
        'within_tolerance', pg_catalog.abs(v_difference) <= coalesce(v_tolerance, 0),
        'approved_by', v_loan.agreed_total_variance_approved_by,
        'justification', v_loan.agreed_total_variance_justification
      )
    );
  end if;

  -- --- Polytos Phase 3: the evidence and the pledge ----------------------
  -- After the loan is `approved`, because the pledge's own guard reads the
  -- loan's status to decide whether the capacity is live.
  if coalesce(v_product.requires_membership, false) then
    v_pledged := coalesce(v_member.pledged_savings, 0);

    insert into public.member_loan_eligibility_snapshots (
      loan_id, membership_id, membership_number, client_id,
      policy_version_id, policy_version,
      savings_account_id, savings_account_number,
      assessed_on,
      months_required, must_be_consecutive,
      qualifying_months, consecutive_qualifying_months,
      eligible_savings, multiplier_bps, max_eligible_loan,
      interest_rate_bps, interest_basis, interest_method,
      max_term_months, required_cadence,
      amount_requested, term_requested, repayment_frequency,
      active_loan_count, outstanding_principal, pledged_savings_before,
      pending_withdrawals_before, available_savings,
      captured_by, captured_by_label
    )
    values (
      p_loan_id, v_member.membership_id, v_member.membership_number, v_loan.client_id,
      v_member.policy_version_id, v_member.policy_version,
      v_member.savings_account_id, v_member.savings_account_number,
      v_member.as_of,
      v_member.months_required, v_member.must_be_consecutive,
      v_member.qualifying_months, v_member.consecutive_qualifying_months,
      v_member.eligible_savings, v_member.multiplier_bps, v_member.max_eligible_loan,
      v_rate_bps, v_basis, v_method,
      v_member.max_term_months, v_member.required_cadence,
      v_loan.principal_amount, v_loan.loan_term_months, v_loan.repayment_frequency,
      v_member.active_loan_count, v_member.outstanding_principal, v_pledged,
      coalesce(v_member.pending_withdrawals, 0), v_member.available_savings,
      v_actor, public.audit_actor_label()
    );

    insert into public.member_loan_savings_pledges (
      loan_id, savings_account_id, membership_id, client_id, policy_version_id,
      pledged_amount, loan_principal, multiplier_bps, eligible_savings_at_pledge,
      pledged_by, pledged_by_label
    )
    values (
      p_loan_id, v_member.savings_account_id, v_member.membership_id,
      v_loan.client_id, v_member.policy_version_id,
      (v_loan.principal_amount * 10000 + v_member.multiplier_bps - 1)
        / v_member.multiplier_bps,
      v_loan.principal_amount, v_member.multiplier_bps, v_member.eligible_savings,
      v_actor, public.audit_actor_label()
    );

    -- The invariant the whole pledge mechanism exists for, asserted inside the
    -- transaction that could break it: a member's live pledges may never
    -- exceed the savings they hold. A failure rolls the approval back.
    if public.savings_pledged_amount(v_member.savings_account_id)
         > v_member.eligible_savings then
      raise exception
        'Approving this loan would pledge % of savings against a balance of %. The member''s savings cannot secure more than they hold.',
        public.savings_pledged_amount(v_member.savings_account_id),
        v_member.eligible_savings
        using errcode = 'P0001';
    end if;
  end if;

  return p_loan_id;
end;
$$;

comment on function public.approve_loan(uuid) is
  'Approves a loan awaiting approval: validates it, resolves and bounds its rate, writes the contractual breakdown, the client, guarantor and identity snapshots, and — where the loan carries an agreed total within the business tolerance or an Owner-approved difference — approves it against the agreed total rather than the calculated one.';

revoke all on function public.approve_loan(uuid) from public, anon, authenticated;
grant execute on function public.approve_loan(uuid) to authenticated;

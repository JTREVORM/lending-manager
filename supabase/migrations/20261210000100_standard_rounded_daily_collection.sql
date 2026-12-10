-- ===========================================================================
-- The daily collection becomes one standard figure, rounded up to UGX 500
--
-- ## What the business asked for, and why the old answer was not it
--
-- The collectors work in UGX 500 notes. A schedule that asks for 6,017 on a
-- Tuesday is a figure nobody can hand over, so the staff rounded it in their
-- heads and the books disagreed with the system by a few hundred shillings a
-- day. The system's answer until now was to print both: the contractual
-- instalment, and a "collection guidance" figure beside it, rounded up to the
-- next 500 and explicitly *not* what the borrower owed.
--
-- That was the right caution and the wrong resolution. Two figures under two
-- names on a collection sheet is a figure nobody can collect and a figure
-- nobody will, and the one that gets collected is not the one the schedule
-- reconciles against.
--
-- So the rounded figure becomes the instalment: one standard collection for
-- the whole loan, `ceil(total / collections / 500) * 500`.
--
--     6,017 -> 6,500      6,500 -> 6,500      6,517 -> 7,000
--
-- ## Why that cannot overcharge a borrower
--
-- Rounding every collection up and then collecting all of them would take up
-- to 499 shillings a day more than was agreed. What makes the rounded figure
-- safe as the instalment is the other half of the rule: **the schedule stops
-- when the agreed total is gathered.**
--
--   - the standard figure is collected `ceil(total / standard)` times at most,
--   - the last of those carries exactly what is left of the agreed total,
--   - and the collections the rounding made unnecessary are not written.
--
-- A 200,000 loan at 15% over one month is 230,000 across 30 daily
-- collections: 7,666.67 each, so a standard collection of 8,000, collected 28
-- times, and a final collection of 6,000 on the 29th day. The borrower pays
-- 230,000 — the agreed total, to the shilling, and not one shilling more —
-- over 29 days instead of 30. `v_scheduled_total` below asserts exactly that
-- before the transaction commits.
--
-- ## What a contractual month still is
--
-- `loan_period_number` still says which contractual month a collection's
-- *date* falls in. That is what the period windows, the grouped displays and
-- the date invariants are stated against, and none of it moves.
--
-- What a month no longer has is its own reconciliation. A standard collection
-- does not divide a month evenly — that is the whole point of there being one
-- figure rather than one per month — so the identity that holds is the loan's,
-- and the per-month assertion is replaced by the loan-level one plus a check
-- on the standard figure itself. `lib/domain/repayment-schedule.ts` makes the
-- same distinction, keyed on the same generator version.
--
-- Principal and interest are split pro rata on the cumulative amount
-- collected, as a difference of running totals: `div(cum × interest, total)`.
-- That is the construction `import_legacy_loan` already uses for exactly this
-- shape of schedule — a flat daily figure with the remainder on the last
-- collection — and it is what makes the columns come to the agreed principal
-- and the agreed interest to the shilling rather than approximately, with no
-- remainder to place anywhere. It also keeps interest spread over the
-- collections rather than gathered first: a collection of 11,500 on a 115,000
-- loan carrying 15,000 of interest is 1,500 of interest and 10,000 of
-- principal, every time. `numeric` because the product of two shilling
-- figures overflows a `bigint`, and `div` because it is exact where a
-- division and a floor would not be.
--
-- ## Only new loans
--
-- Generation is idempotent and runs once, inside the disbursement
-- transaction, so no stored schedule is touched by this migration: every
-- active loan and every imported one keeps the collection plan its borrower
-- agreed to. The new rules are version **3**, and `lib/data/schedules.ts`
-- re-checks a stored schedule against the rules its own version names — so a
-- loan disbursed yesterday is still checked month by month, and a loan
-- disbursed tomorrow at the loan level.
--
-- The calendar-monthly arm is the 20261021000300 body unchanged, still
-- version 2: one collection per contractual month carries that month's whole
-- obligation, so there is nothing to divide and nothing to round.
--
-- Forward-only. No historical migration is edited.
-- ===========================================================================

create or replace function public.generate_loan_schedule(p_loan_id uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_loan            public.loans;
  v_frequency       public.repayment_frequencies;
  v_timezone        text;
  v_start_date      date;
  v_final_boundary  date;
  v_total_days      integer;
  v_max_steps       integer;
  v_inserted        integer;
  v_orphan_period   smallint;
  v_scheduled_total bigint;
  v_mismatch        record;
  v_out_of_order    integer;
  v_contract_total  bigint;
  v_collections     integer;
  v_standard        bigint;
  v_used            integer;
  v_interest_total  bigint;
  v_offenders       integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('loan_schedule:' || p_loan_id::text)
  );

  select * into v_loan from public.loans where id = p_loan_id for update;

  if not found then
    raise exception 'No such loan.' using errcode = 'P0001';
  end if;

  -- --- Idempotency --------------------------------------------------------
  if exists (select 1 from public.loan_schedules where loan_id = p_loan_id) then
    return p_loan_id;
  end if;

  if auth.uid() is not null and not public.user_has_permission('loans:disburse') then
    raise exception 'Generating a repayment schedule requires the loans:disburse capability.'
      using errcode = 'P0001';
  end if;

  if v_loan.status <> 'active' then
    raise exception
      'A repayment schedule is generated when a loan is disbursed; this one is %.',
      v_loan.status
      using errcode = 'P0001';
  end if;

  if v_loan.disbursed_at is null then
    raise exception 'This loan has no disbursement timestamp to schedule from.'
      using errcode = 'P0001';
  end if;

  if not exists (select 1 from public.loan_periods where loan_id = p_loan_id) then
    raise exception
      'This loan has no contractual breakdown, so there is nothing to schedule.'
      using errcode = 'P0001';
  end if;

  -- --- The cadence --------------------------------------------------------
  select * into v_frequency
  from public.repayment_frequencies
  where key = v_loan.repayment_frequency;

  if not found then
    raise exception
      'The repayment frequency "%" on this loan no longer exists.',
      v_loan.repayment_frequency
      using errcode = 'P0001';
  end if;

  if v_frequency.cadence_kind = 'calendar_month' and v_frequency.month_anchor is null then
    raise exception
      'The cadence "%" collects monthly, but the convention for a month that has no such day has not been decided. Set repayment_frequencies.month_anchor before disbursing a monthly loan.',
      v_frequency.key
      using errcode = 'P0001';
  end if;

  -- --- The anchor ---------------------------------------------------------
  select cs.timezone into v_timezone from public.company_settings cs where cs.id = 1;

  if v_timezone is null or pg_catalog.btrim(v_timezone) = '' then
    raise exception
      'The business timezone is not configured, so collection dates cannot be determined.'
      using errcode = 'P0001';
  end if;

  v_start_date := (v_loan.disbursed_at at time zone v_timezone)::date;

  -- --- The header ---------------------------------------------------------
  insert into public.loan_schedules (
    loan_id, repayment_frequency, frequency_label, interval_days,
    cadence_kind, month_anchor,
    disbursement_date, business_timezone, generator_version, generated_by
  )
  values (
    p_loan_id, v_frequency.key, v_frequency.label, v_frequency.interval_days,
    v_frequency.cadence_kind, v_frequency.month_anchor,
    v_start_date, v_timezone,
    -- Version 1 divided each contractual month evenly; version 3 collects one
    -- standard rounded figure and stops at the agreed total. Both are
    -- `fixed_days`, which is why the *kind* cannot say which rules ran and the
    -- version has to. The calendar arm is unchanged, so it is still 2.
    case v_frequency.cadence_kind when 'calendar_month' then 2 else 3 end,
    public.current_profile_id()
  );

  if v_frequency.cadence_kind = 'fixed_days' then
    -- =====================================================================
    -- The fixed-day arm, collecting one standard rounded figure.
    --
    -- Period windows `[D + (n-1) months, D + n months)`, both boundaries
    -- anchored on D, and one global cadence `D + k × interval_days`: both
    -- unchanged, because the dates a borrower was quoted do not move. What
    -- changes is the money on them.
    -- =====================================================================
    v_final_boundary :=
      (v_start_date + (v_loan.loan_term_months || ' months')::interval)::date;

    v_total_days := v_final_boundary - v_start_date;

    v_max_steps := v_total_days / v_frequency.interval_days;

    -- --- The cadence must reach every contractual month ------------------
    --
    -- Checked on the cadence rather than on the rows written, which is the
    -- one place this had to move. Under the old rules a period with no
    -- collection could only mean a cadence too infrequent for it, and the
    -- guard could read the result. Under these rules the final periods
    -- legitimately receive nothing — that is the rounding finishing the loan
    -- early — so the guard asks the question it always meant: is there a
    -- collection date inside every contractual month?
    select lp.period_number into v_orphan_period
    from public.loan_periods lp
    where lp.loan_id = p_loan_id
      and not exists (
        select 1
        from pg_catalog.generate_series(1, v_max_steps) as step
        where (v_start_date + (step * v_frequency.interval_days))::date
                >= (v_start_date + ((lp.period_number - 1) || ' months')::interval)::date
          and (v_start_date + (step * v_frequency.interval_days))::date
                <  (v_start_date + (lp.period_number || ' months')::interval)::date
      )
    order by lp.period_number
    limit 1;

    if v_orphan_period is not null then
      raise exception
        'Contractual month % of this loan would receive no collection at the "%" cadence. The repayment frequency is too infrequent for this loan''s contractual months.',
        v_orphan_period, v_frequency.key
        using errcode = 'P0001';
    end if;

    -- --- The standard collection -----------------------------------------
    select pg_catalog.sum(lp.total_obligation)::bigint,
           pg_catalog.sum(lp.interest)::bigint
      into v_contract_total, v_interest_total
    from public.loan_periods lp
    where lp.loan_id = p_loan_id;

    select pg_catalog.count(*)::integer into v_collections
    from pg_catalog.generate_series(1, v_max_steps) as step
    where (v_start_date + (step * v_frequency.interval_days))::date < v_final_boundary;

    if v_collections = 0 then
      raise exception 'The repayment schedule generated no collections.'
        using errcode = 'P0001';
    end if;

    -- Integer ceilings throughout, in the same two steps as
    -- `roundUpToCollectionStep`: the collection first, then the note.
    if v_contract_total = 0 then
      v_standard := 0;
      v_used     := v_collections;
    else
      v_standard :=
        ((((v_contract_total + v_collections - 1) / v_collections) + 499) / 500) * 500;
      v_used := ((v_contract_total + v_standard - 1) / v_standard)::integer;
    end if;

    insert into public.loan_installments (
      loan_id, loan_period_id, loan_period_number,
      installment_number, period_installment_number,
      due_date, scheduled_principal, scheduled_interest, expected_amount
    )
    with cadence as (
      select (v_start_date + (step * v_frequency.interval_days))::date as due_date
      from pg_catalog.generate_series(1, v_max_steps) as step
    ),
    windows as (
      select
        lp.id                                                   as loan_period_id,
        lp.period_number,
        (v_start_date + ((lp.period_number - 1) || ' months')::interval)::date as win_start,
        (v_start_date + (lp.period_number || ' months')::interval)::date       as win_end
      from public.loan_periods lp
      where lp.loan_id = p_loan_id
    ),
    -- Each cadence date in the one window that contains it, numbered across
    -- the loan and within its own month.
    assigned as (
      select
        w.loan_period_id,
        w.period_number,
        c.due_date,
        pg_catalog.row_number() over (order by c.due_date)       as loan_position,
        pg_catalog.row_number() over (
          partition by w.period_number order by c.due_date
        )                                                        as period_position
      from windows w
      join cadence c
        on c.due_date >= w.win_start
       and c.due_date <  w.win_end
    ),
    -- The collections the rounding leaves, each with the stretch of the
    -- contract it gathers: `[(k-1) × standard, min(k × standard, total))`.
    kept as (
      select
        a.*,
        ((a.loan_position - 1) * v_standard)                          as span_from,
        least(a.loan_position * v_standard, v_contract_total)         as span_to
      from assigned a
      where a.loan_position <= v_used
    ),
    -- The interest in everything collected up to and including a point, so a
    -- collection's own interest is the difference between its two ends.
    split as (
      select
        k.loan_period_id,
        k.period_number,
        k.due_date,
        k.loan_position,
        k.period_position,
        (k.span_to - k.span_from)                                     as amount,
        case
          when v_contract_total = 0 then 0::bigint
          else pg_catalog.div(k.span_to::numeric * v_interest_total,
                              v_contract_total::numeric)::bigint
             - pg_catalog.div(k.span_from::numeric * v_interest_total,
                              v_contract_total::numeric)::bigint
        end                                                           as interest
      from kept k
    )
    select
      p_loan_id,
      s.loan_period_id,
      s.period_number,
      s.loan_position::integer,
      s.period_position::integer,
      s.due_date,
      s.amount - s.interest,
      s.interest,
      s.amount
    from split s;

    get diagnostics v_inserted = row_count;

    -- --- The standard figure, asserted ------------------------------------
    -- Every collection but the last is exactly the standard one, the last is
    -- no larger, and the standard one is a whole number of notes. Checked on
    -- the rows written rather than argued from the construction above.
    if v_standard % 500 <> 0 then
      raise exception
        'The standard collection of % is not a multiple of 500.', v_standard
        using errcode = 'P0001';
    end if;

    select pg_catalog.count(*)::integer into v_offenders
    from public.loan_installments li
    where li.loan_id = p_loan_id
      and (
        (li.installment_number < v_used  and li.expected_amount <> v_standard)
        or (li.installment_number = v_used and li.expected_amount > v_standard)
        or li.expected_amount <= 0
      );

    if v_offenders > 0 then
      raise exception
        'Schedule reconciliation failed: % collection(s) are not the standard collection of % with a final collection no larger.',
        v_offenders, v_standard
        using errcode = 'P0001';
    end if;
  else
    -- =====================================================================
    -- The calendar-month arm. The 20261021000300 body, unchanged.
    -- =====================================================================
    insert into public.loan_installments (
      loan_id, loan_period_id, loan_period_number,
      installment_number, period_installment_number,
      due_date, scheduled_principal, scheduled_interest, expected_amount
    )
    select
      p_loan_id,
      lp.id,
      lp.period_number,
      lp.period_number::integer,
      1,
      public.monthly_collection_date(
        v_start_date, lp.period_number::integer, v_frequency.month_anchor
      ),
      lp.principal_portion,
      lp.interest,
      lp.total_obligation
    from public.loan_periods lp
    where lp.loan_id = p_loan_id;

    get diagnostics v_inserted = row_count;

    select pg_catalog.count(*)::integer into v_out_of_order
    from (
      select li.due_date,
             pg_catalog.lag(li.due_date) over (order by li.installment_number) as previous
      from public.loan_installments li
      where li.loan_id = p_loan_id
    ) ordered
    where ordered.previous is not null and ordered.due_date <= ordered.previous;

    if v_out_of_order > 0 then
      raise exception
        'The monthly collection dates for this loan are not strictly increasing under the "%" anchor; % collection(s) fall on or before the one before them.',
        v_frequency.month_anchor, v_out_of_order
        using errcode = 'P0001';
    end if;

    -- The zero-installment guard, for the arm that still predicts nothing: it
    -- builds one collection per period by construction, so this can only fire
    -- if a period row vanished mid-transaction.
    select lp.period_number into v_orphan_period
    from public.loan_periods lp
    where lp.loan_id = p_loan_id
      and not exists (
        select 1 from public.loan_installments li
        where li.loan_period_id = lp.id
      )
    order by lp.period_number
    limit 1;

    if v_orphan_period is not null then
      raise exception
        'Contractual month % of this loan would receive no collection at the "%" cadence. The repayment frequency is too infrequent for this loan''s contractual months.',
        v_orphan_period, v_frequency.key
        using errcode = 'P0001';
    end if;

    -- --- Per-month reconciliation, for the arm that has one ---------------
    select lp.period_number,
           lp.principal_portion, pg_catalog.sum(li.scheduled_principal) as got_principal,
           lp.interest,          pg_catalog.sum(li.scheduled_interest)  as got_interest,
           lp.total_obligation,  pg_catalog.sum(li.expected_amount)     as got_total
      into v_mismatch
    from public.loan_periods lp
    join public.loan_installments li on li.loan_period_id = lp.id
    where lp.loan_id = p_loan_id
    group by lp.period_number, lp.principal_portion, lp.interest, lp.total_obligation
    having pg_catalog.sum(li.scheduled_principal) <> lp.principal_portion
        or pg_catalog.sum(li.scheduled_interest)  <> lp.interest
        or pg_catalog.sum(li.expected_amount)     <> lp.total_obligation
    limit 1;

    if v_mismatch is not null then
      raise exception
        'Schedule reconciliation failed for contractual month %: allocated principal % against %, interest % against %, total % against %.',
        v_mismatch.period_number,
        v_mismatch.got_principal, v_mismatch.principal_portion,
        v_mismatch.got_interest,  v_mismatch.interest,
        v_mismatch.got_total,     v_mismatch.total_obligation
        using errcode = 'P0001';
    end if;
  end if;

  if v_inserted = 0 then
    raise exception 'The repayment schedule generated no collections.'
      using errcode = 'P0001';
  end if;

  -- --- Reconciliation, asserted rather than assumed -----------------------
  --
  -- The identity that holds under both arms, and the one the borrower's
  -- agreement is: the plan collects the agreed total, to the shilling.
  select pg_catalog.sum(expected_amount) into v_scheduled_total
  from public.loan_installments
  where loan_id = p_loan_id;

  if v_scheduled_total is distinct from v_loan.total_expected_repayment then
    raise exception
      'Schedule reconciliation failed: the schedule collects % against a contractual total of %.',
      v_scheduled_total, v_loan.total_expected_repayment
      using errcode = 'P0001';
  end if;

  -- And the same for each component, which is what the per-month check used
  -- to imply: the columns come to the agreed principal and the agreed
  -- interest, so nothing was moved between them by the allocation.
  select lp.principal_portion, lp.interest into v_mismatch
  from (
    select pg_catalog.sum(principal_portion)::bigint as principal_portion,
           pg_catalog.sum(interest)::bigint          as interest
    from public.loan_periods where loan_id = p_loan_id
  ) lp
  where lp.principal_portion <> (
          select pg_catalog.sum(scheduled_principal)::bigint
          from public.loan_installments where loan_id = p_loan_id
        )
     or lp.interest <> (
          select pg_catalog.sum(scheduled_interest)::bigint
          from public.loan_installments where loan_id = p_loan_id
        );

  if v_mismatch is not null then
    raise exception
      'Schedule reconciliation failed: the schedule allocates principal and interest that do not come to the contractual % and %.',
      v_mismatch.principal_portion, v_mismatch.interest
      using errcode = 'P0001';
  end if;

  return p_loan_id;
end;
$$;

comment on function public.generate_loan_schedule(uuid) is
  'Generates the collection schedule for a disbursed loan from loans.disbursed_at, the contractual breakdown and the agreed cadence. Two arms: fixed_days collects one standard figure, the loan''s total divided by its collections and rounded up to the next UGX 500, repeated until the agreed total is gathered — the final collection carrying exactly what is left and the collections the rounding makes unnecessary not written; calendar_month collects each contractual month''s whole obligation at that month''s end, resolved by the agreed anchor. Idempotent, reconciled against total_expected_repayment before it returns, and accepts no figures from its caller.';

revoke all on function public.generate_loan_schedule(uuid) from public, anon, authenticated;

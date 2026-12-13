-- ===========================================================================
-- A carried-over opening record cannot be reversed
--
-- ## The defect this closes
--
-- At cutover, each loan carried in from the paper register was given one
-- `loan_payments` row flagged `is_legacy_opening`, holding what the borrower
-- had already repaid before this system existed. It is not a receipt. No cash
-- arrived at a counter, no `loan_repayment` journal was posted for it, and
-- what settles it in the books is the loan's own `legacy_loan_opening` entry,
-- in which the paid-to-date was discharged against Owner Capital.
--
-- `reverse_payment` did not know that. Forty-five of the forty-eight loans in
-- the book carry such a record, the Correction panel was offered on every one
-- of them to any holder of `payments:reverse`, and nothing anywhere refused
-- the attempt:
--
--   * `post_reversal_journal` looks for the original `loan_repayment` entry to
--     contra. For an opening record there is none, so `original_entry` is
--     NULL.
--   * With no entry to release, `release_or_assert_receipt_reversal` falls
--     through to `assert_cash_funds_available` — the ordinary payout path.
--   * The contra then posts `Dr 1200 principal`, `Dr 4100 interest`,
--     `Cr <branch cash> amount`: a refund of cash the business never took and
--     a withdrawal of income it never earned.
--
-- Worse than refusing loudly, it would **succeed** wherever the branch
-- happened to hold enough cash to absorb the payout. On LN260044 that is a
-- credit of UGX 30,000 to Cash at Hand and a debit of UGX 4,329 to Interest
-- Income, against a till holding UGX 521,000. The books would still balance.
-- They would simply be wrong, and the trial balance would not say so.
--
-- ## What this migration does
--
-- Three layers, each sufficient on its own, stated at the three points a
-- reversal passes through:
--
--   1. `loan_payments_guard_legacy_opening` — BEFORE UPDATE on the table, no
--      trusted-path exemption, so `service_role`, the table owner and any
--      future migration are bound as well. This is the layer that catches a
--      direct `update loan_payments set status = 'reversed'`.
--   2. `reverse_payment` — refused before anything is written, after the
--      capability check, so the Owner reads the sentence that explains it.
--   3. `post_reversal_journal` — refused outright, so no caller present or
--      future can post the invented payout, including one that reaches the
--      function with the row already marked reversed.
--
-- ## What staff should do instead
--
-- Nothing here takes away a remedy, because reversal was never a remedy for
-- this record: it produced a wrong answer rather than a refused one. A
-- carried-over paid-to-date that was mis-entered is corrected by restating
-- the loan's opening figure, which is a different operation with a different
-- journal — Loans Receivable against Owner Capital, no cash leg — and which
-- the refusal points at by name.
--
-- ## What this migration does not change
--
-- Reversing an ordinary receipt, by any route, in any respect. Every rule,
-- message, reconciliation assertion and journal line for a payment that was
-- actually received is exactly as it was; the three functions are restated in
-- full only because PostgreSQL replaces a function body wholesale.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- Layer 1 — the table guard
-- ---------------------------------------------------------------------------

create or replace function public.loan_payments_guard_legacy_opening()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_importing boolean := coalesce(
    pg_catalog.current_setting('app.legacy_loan_import', true), ''
  ) = 'on';
begin
  if tg_op = 'INSERT' then
    if new.is_legacy_opening and not v_importing then
      raise exception
        'An opening paid-to-date record can only be written by the legacy loan import. Record a repayment through the payment screen instead.'
        using errcode = 'P0001';
    end if;
    return new;
  end if;

  if new.is_legacy_opening is distinct from old.is_legacy_opening then
    raise exception 'Whether a payment record is a legacy opening balance cannot be changed.'
      using errcode = 'P0001';
  end if;

  -- --- A carried-over opening record cannot be reversed -------------------
  --
  -- The deepest of the three layers, and the only one that binds a direct
  -- UPDATE. `authenticated` holds SELECT on this table and nothing else, so
  -- the statement this refuses comes from `service_role`, the table owner or
  -- a migration — which is exactly why it is stated here rather than only in
  -- `reverse_payment`, and why this function has no trusted-path exemption.
  --
  -- Reversing an ordinary receipt gives the money back: Dr the obligations,
  -- Cr the till. An opening paid-to-date is not a receipt. No cash arrived,
  -- no repayment journal was posted, and the only ledger entry behind it is
  -- the loan's `legacy_loan_opening`, in which the paid-to-date was settled
  -- against Owner Capital. Running the contra over it would credit a till
  -- that never received the money and debit income that was never earned,
  -- and it would do so silently wherever the branch happens to hold enough
  -- cash to absorb the payout.
  if old.is_legacy_opening
     and new.status = 'reversed' and old.status <> 'reversed' then
    raise exception
      'Payment % is the opening paid-to-date carried over for this loan at cutover, not money received at the counter. It cannot be reversed, because that would record a refund of cash the business never took. Correct the carried-over figure on the loan instead.',
      old.payment_number
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

comment on function public.loan_payments_guard_legacy_opening() is
  'BEFORE INSERT/UPDATE on loan_payments: only the legacy import may write an opening paid-to-date, the marker is immutable, and an opening paid-to-date can never be reversed. Binds service_role too.';

revoke all on function public.loan_payments_guard_legacy_opening()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Layer 2 — the reversal function
-- ---------------------------------------------------------------------------

create or replace function public.reverse_payment(p_payment_id uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.loan_payments;
  v_loan    public.loans;
  v_before  bigint;
  v_after   bigint;
begin
  if p_reason is null or pg_catalog.btrim(p_reason) = '' then
    raise exception 'Reversing a payment requires a reason.' using errcode = 'P0001';
  end if;

  -- Serialises two reversal attempts on one payment. The row lock below would
  -- do it too; the advisory lock makes the ordering explicit and keeps the
  -- "already reversed" message the one the loser sees.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('payment_reverse:' || p_payment_id::text)
  );

  select * into v_payment from public.loan_payments where id = p_payment_id for update;

  if not found then
    raise exception 'No such payment.' using errcode = 'P0001';
  end if;

  if v_payment.status = 'reversed' then
    raise exception
      'Payment % was already reversed on %.',
      v_payment.payment_number, v_payment.reversed_at
      using errcode = 'P0001';
  end if;

  if auth.uid() is not null and not public.user_has_permission('payments:reverse') then
    raise exception 'Reversing a payment requires the payments:reverse capability.'
      using errcode = 'P0001';
  end if;

  -- --- A carried-over opening record cannot be reversed -------------------
  --
  -- Refused here as well as in the guard trigger, and before anything is
  -- written, so the Owner gets the sentence that explains it rather than a
  -- refusal from two layers down with a transaction already half done. The
  -- reasoning is in `loan_payments_guard_legacy_opening`.
  --
  -- After the capability check deliberately: a caller without
  -- `payments:reverse` learns nothing about this payment they could not
  -- already see.
  if v_payment.is_legacy_opening then
    raise exception
      'Payment % is the opening paid-to-date carried over for this loan at cutover, not money received at the counter. It cannot be reversed, because that would record a refund of cash the business never took. Correct the carried-over figure on the loan instead.',
      v_payment.payment_number
      using errcode = 'P0001';
  end if;

  -- The loan is locked before the payment's status changes, so a concurrent
  -- payment posting cannot interleave with the reopening below.
  select * into v_loan from public.loans where id = v_payment.loan_id for update;

  -- Coordinate reopening debt with withdrawal and bereavement payment checks.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('policy_client_financial:' || v_loan.client_id::text)
  );

  -- The live balance, taken now. Deliberately **not**
  -- `v_payment.outstanding_after`: that is what the receipt said at the
  -- counter, frozen, and it is only the current balance if nothing has
  -- happened since. Reversing the first of two payments would compare against
  -- a figure two payments out of date — which is exactly the confusion
  -- ADR-029 exists to prevent, and the first draft of this function walked
  -- into it.
  -- Phase 7: the **total** obligation, penalty included. A payment may have
  -- been allocated partly to a penalty, in which case the contractual figure
  -- alone would not rise by the payment's amount and the reconciliation below
  -- would refuse a correct reversal.
  v_before := public.loan_total_outstanding(v_payment.loan_id);

  -- The reversal itself. `reversed_at` and `reversed_by` are stamped by the
  -- guard trigger from the session, not by this function and not by its
  -- caller.
  update public.loan_payments
     set status = 'reversed',
         reversed_at = public.business_now(),
         reversed_by = public.current_profile_id(),
         reversal_reason = pg_catalog.btrim(p_reason)
   where id = p_payment_id;

  -- --- Reopen, if the money is owed again ---------------------------------
  v_after := public.loan_total_outstanding(v_payment.loan_id);

  if v_after < 0 then
    raise exception
      'Reversal reconciliation failed: the loan would owe % shillings.', v_after
      using errcode = 'P0001';
  end if;

  -- A cleared loan that owes money again must say so. The transition guard
  -- re-derives the balance before permitting it, so this cannot reopen a loan
  -- that is still settled.
  if v_loan.status = 'cleared' and v_after > 0 then
    update public.loans set status = 'active' where id = v_payment.loan_id;
  end if;

  -- The balance must have risen by exactly the reversed amount, from whatever
  -- it was immediately before. Nothing else about the loan may have moved, and
  -- payments recorded after this one are unaffected.
  if v_after <> v_before + v_payment.amount then
    raise exception
      'Reversal reconciliation failed: the balance moved from % to %, not to %.',
      v_before, v_after, v_before + v_payment.amount
      using errcode = 'P0001';
  end if;

  -- The allocations are still there, untouched, and still attached to the
  -- payment. Asserted because their survival is the whole audit value of
  -- reversing rather than deleting.
  if not exists (
    select 1 from public.payment_allocations where payment_id = p_payment_id
  ) then
    raise exception
      'Reversal reconciliation failed: the payment''s allocations are missing.'
      using errcode = 'P0001';
  end if;

  -- --- Phase 7: a reversal can make a penalty due -------------------------
  --
  -- A loan that was settled during its grace period, and so never incurred a
  -- penalty, is a loan whose exemption rested on money that has now been
  -- withdrawn. The basis is recomputed from the effective ledger — in which
  -- the reversed payment no longer counts — so if the loan did owe money at
  -- the grace deadline after all, and that deadline has passed, the charge
  -- applies now.
  --
  -- The alternative would be to exempt a loan because it *temporarily looked*
  -- cleared, which is an exemption anybody could manufacture. Note the
  -- ordering: this runs after the reconciliation above, because materialising
  -- a penalty legitimately moves the total outstanding and the assertion is
  -- about the reversal alone.
  perform public.ensure_penalty_applied(v_payment.loan_id);


  -- --- Phase 10: the ledger ----------------------------------------------
  --
  -- The contra entry. Posted after `ensure_penalty_applied` above, so that a
  -- penalty the reversal re-exposes is already materialised and this
  -- transaction either records both or neither.
  perform public.post_reversal_journal(p_payment_id);
  return p_payment_id;
end;
$$;

comment on function public.reverse_payment(uuid, text) is
  'Reverses a posted payment with a required reason, reopening the loan if it owes money again and materialising an expiry penalty if the withdrawal of this money means one is now due. The payment and every allocation remain on record; they stop counting. Refuses an opening paid-to-date carried over at cutover, which is not a receipt and has no cash to give back. Double reversal is refused by the guard trigger.';

revoke all on function public.reverse_payment(uuid, text) from public, anon, authenticated;
grant execute on function public.reverse_payment(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Layer 3 — the contra journal
-- ---------------------------------------------------------------------------

create or replace function public.post_reversal_journal(p_payment_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r        record;
  v_tz     text := public.business_timezone();
  v_contra uuid;
begin
  select p.id, p.payment_number, p.loan_id, p.client_id, p.amount, p.payment_method,
         p.reversed_at, p.reversed_by, p.reversal_reason, p.is_legacy_opening,
         l.branch_id,
         e.id as original_entry,
         coalesce(pg_catalog.sum(a.allocated_principal), 0)::bigint as principal,
         coalesce(pg_catalog.sum(a.allocated_interest), 0)::bigint as interest,
         coalesce(pg_catalog.sum(a.allocated_penalty), 0)::bigint as penalty,
         coalesce(pr.full_name, 'system') as actor
    into r
  from public.loan_payments p
  join public.loans l on l.id = p.loan_id
  left join public.journal_entries e
    on e.source_type = 'loan_repayment' and e.source_id = p.id
  left join public.payment_allocations a on a.payment_id = p.id
  left join public.profiles pr on pr.id = p.reversed_by
  where p.id = p_payment_id
  group by p.id, l.branch_id, e.id, pr.full_name;

  if r.id is null then
    raise exception 'No such payment.' using errcode = 'P0001';
  end if;

  -- --- A carried-over opening record has no contra -----------------------
  --
  -- The third layer, and the one that protects the books rather than the
  -- record. `r.original_entry` is NULL for an opening paid-to-date, because
  -- no `loan_repayment` journal was ever posted for it; with nothing to
  -- cancel, `release_or_assert_receipt_reversal` falls through to the
  -- cash-sufficiency path and the contra below invents a payout. Refused
  -- outright, so no present or future caller can post it — and refused even
  -- for a record that is somehow already marked reversed, because the
  -- journal is wrong whatever the row says.
  --
  -- Stated before the "has not been reversed" check, and not after it, so
  -- that this is the answer to "post a contra for this record" in every
  -- state the record can be in. Reached second, the refusal would depend on
  -- whatever the row says rather than on the record being an opening
  -- balance at all.
  if r.is_legacy_opening then
    raise exception
      'Payment % is the opening paid-to-date carried over for this loan at cutover, not money received at the counter. It cannot be reversed, because that would record a refund of cash the business never took. Correct the carried-over figure on the loan instead.',
      r.payment_number
      using errcode = 'P0001';
  end if;

  if r.reversed_at is null then
    raise exception 'Payment % has not been reversed.', r.payment_number
      using errcode = 'P0001';
  end if;

  if exists (select 1 from public.journal_entries e2
              where e2.source_type = 'payment_reversal' and e2.source_id = r.id) then
    return null;
  end if;

  -- The original posting stands and a contra entry cancels it. A reversal is
  -- an event in the books, not an erasure from them.
  -- Decision A. Money leaves the till again. If the receipt was never
  -- confirmed its restriction is released instead, so booked and pending fall
  -- together and availability is unchanged; if it was confirmed, the cash is
  -- in the spendable pool and this is a payout like any other.
  perform public.release_or_assert_receipt_reversal(
    r.original_entry,
    public.branch_cash_account(r.branch_id,
      public.payment_method_cash_kind(r.payment_method)),
    r.amount);

  v_contra := public.post_journal(
    r.branch_id,
    (r.reversed_at at time zone v_tz)::date,
    'Reversal of payment ' || r.payment_number,
    'payment_reversal', r.id, r.loan_id, r.client_id,
    pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'account_id', public.ledger_account_by_code('1200'),
        'debit', r.principal, 'credit', 0, 'memo', 'Principal put back'),
      pg_catalog.jsonb_build_object(
        'account_id', public.ledger_account_by_code('4100'),
        'debit', r.interest, 'credit', 0, 'memo', 'Interest withdrawn'),
      pg_catalog.jsonb_build_object(
        'account_id', public.ledger_account_by_code('4200'),
        'debit', r.penalty, 'credit', 0, 'memo', 'Late charge withdrawn'),
      pg_catalog.jsonb_build_object(
        'account_id', public.branch_cash_account(r.branch_id,
          public.payment_method_cash_kind(r.payment_method)),
        'debit', 0, 'credit', r.amount,
        'memo', coalesce(r.reversal_reason, 'Reversed'))
    ),
    r.reversed_at, r.reversed_by, r.actor
  );

  if r.original_entry is not null then
    update public.journal_entries
       set reversed_by_entry_id = v_contra
     where id = r.original_entry and reversed_by_entry_id is null;
  end if;

  return v_contra;
end;
$$;

comment on function public.post_reversal_journal(uuid) is
  'Phase 10. The exact contra of the repayment journal, dated the day of the reversal, with the original stamped as reversed by it. Refuses an opening paid-to-date carried over at cutover: there is no repayment journal to contra, and posting one would invent a cash payout.';

revoke all on function public.post_reversal_journal(uuid) from public, anon, authenticated;

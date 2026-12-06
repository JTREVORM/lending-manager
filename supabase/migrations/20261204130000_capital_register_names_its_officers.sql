-- ===========================================================================
-- Phase 5 — the capital register says which officer did what, by id
--
-- ## The dead end this closes
--
-- The client's §8 requires POLYTOS to work with one Owner, one Manager and
-- one Secretary, and to **prevent dead-end transactions**.
--
-- `reverse_capital_funding()` refuses the officer who verified the entry:
--
--     You verified capital funding CF2600001, so you cannot reverse it.
--     A different Owner must.
--
-- That rule is correct and is not touched here. But `capital:reverse` is held
-- by the Owner alone, so in a business with one Owner **every** posted capital
-- entry was verified by the only person who could reverse it. The register
-- rendered a "Reverse" button on every one of them, and every press of it
-- failed, with a message telling the business to find a second Owner it does
-- not have.
--
-- The screen could not do better, and said so in a comment of its own:
--
--     The register view carries the recorder's name but not their id, so the
--     screen cannot tell whether this is the viewer's own entry.
--
-- A name is not an identity. Two members of staff may share one, a label is
-- free text written at the time of the act, and comparing the signed-in
-- person to a string is how a screen comes to believe the wrong thing about
-- who did what.
--
-- ## What this migration does
--
-- Adds `recorded_by`, `verified_by`, `rejected_by` and `reversed_by` — the
-- profile ids already on `capital_fundings` — to the register view, so the
-- screen can compare the viewer against the officer rather than against a
-- label. Nothing else about the view changes: same name, same
-- `security_invoker`, same grants, every existing column in place and in
-- order.
--
-- ## Why this is not a disclosure
--
-- The view is `security_invoker = true`, so a reader sees exactly the rows
-- their own RLS on `capital_fundings` allows — `capital:view`, branch
-- isolated — and that is unchanged. A profile id is already visible to any
-- such reader through `capital_fundings` itself, which they hold `select` on.
-- This adds no row and no column that was not already readable; it saves the
-- screen from guessing.
--
-- Forward-only. No historical migration is edited. No production database is
-- contacted.
-- ===========================================================================

create or replace view public.capital_funding_register
with (security_invoker = true) as
select
  f.id                      as funding_id,
  f.funding_number,
  f.branch_id,
  b.branch_code,
  b.name                    as branch_name,
  f.funding_kind,
  f.amount,
  f.funder_name,
  f.interest_rate_bps,
  f.repayment_due_on,
  f.funded_on,
  f.evidence_kind,
  f.evidence_reference,
  f.description,
  f.status,
  da.code                   as destination_account_code,
  da.name                   as destination_account_name,
  ca.code                   as capital_account_code,
  ca.name                   as capital_account_name,
  f.recorded_by_label,
  f.created_at              as recorded_at,
  f.verified_by_label,
  f.verified_at,
  f.verification_note,
  f.rejected_by_label,
  f.rejected_at,
  f.rejection_reason,
  f.reversed_by_label,
  f.reversed_at,
  f.reversal_reason,
  f.journal_entry_id,
  je.entry_number           as journal_entry_number,
  je.entry_date             as journal_entry_date,
  f.reversal_entry_id,

  -- Phase 5. The officers, by identity rather than by label, so a screen can
  -- tell whether the signed-in person is the one who did it and withhold an
  -- action that would be refused instead of offering it.
  f.recorded_by,
  f.verified_by,
  f.rejected_by,
  f.reversed_by
from public.capital_fundings f
join public.branches b on b.id = f.branch_id
join public.ledger_accounts da on da.id = f.destination_account_id
join public.ledger_accounts ca on ca.id = f.capital_account_id
left join public.journal_entries je on je.id = f.journal_entry_id;

comment on view public.capital_funding_register is
  'Operational task 3, extended by Phase 5. Every capital funding with its kind, its evidence, both ledger accounts, the whole maker-checker trail and the journal entry it posted. Carries each officer''s profile id as well as their label, so the interface can withhold an action the separation of duties would refuse rather than offer a button that always fails. security_invoker, so the reader''s own RLS on capital_fundings decides what they see.';

-- Restated after `create or replace`, which is where a grant gets quietly
-- widened. Exactly as before: nothing to public or anon, select to
-- authenticated, and the row-level rule on the underlying table decides.
revoke all on public.capital_funding_register from public, anon, authenticated;
grant select on public.capital_funding_register to authenticated;

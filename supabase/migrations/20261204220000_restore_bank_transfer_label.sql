-- ===========================================================================
-- Phase 7 — the accepted label for the bank payment method, restored.
--
-- ## What went wrong
--
-- F17 (`20261204170000`) turned the four payment methods into rows of
-- `payment_channels`. Three of them were seeded with the label the
-- application had always shown. The fourth was not: `PAYMENT_METHOD_LABELS`
-- read `bank: 'Bank Transfer'` and the seed wrote `'Bank transfer'`.
--
-- Nothing in the schema noticed, because a label is not a constraint. What
-- noticed was the browser: `payment.write.spec.ts` clicks the option by the
-- words a cashier reads, `getByText('Bank Transfer', { exact: true })`, and
-- waited out its timeout on a form offering "Bank transfer". That is CI run
-- 47758533223's first browser failure, and it is a regression in accepted
-- Phase 4 behaviour rather than a stale test: the words on the counter screen
-- changed, and no requirement asked for it.
--
-- ## Why a migration rather than an edit to `20261204170000`
--
-- Because `20261204170000` has been applied — on CI, and on the preliminary
-- integration branch's certified database. §13 is forward-only, and a seed
-- edited after the fact would leave two databases disagreeing about what the
-- business calls its bank transfers with nothing to show why. So the
-- correction is a revision of the row, which is exactly what the register is
-- for, and it lands in the register's own history beside every other change.
--
-- ## Why not through `revise_payment_channel()`
--
-- That function requires `finance:settings`, which is a capability of a
-- signed-in Owner. A migration has no session. So the row is corrected
-- directly and its revision written the way the seed wrote revision 1 —
-- `is_system` rows, installed with the schema, corrected with the schema.
--
-- Idempotent: it matches on the exact wrong value, so a database that already
-- reads "Bank Transfer" is left alone and no revision is written for it.
-- ===========================================================================

-- The correction, and its place in the register's history. One statement each,
-- in this order, so the revision records the value it actually replaced.
with corrected as (
  update public.payment_channels
     set name = 'Bank Transfer'
   where code = 'bank'
     and name = 'Bank transfer'
  returning code, 'Bank transfer'::text as previous_name, name as new_name,
            description, cash_kind, requires_external_reference
)
insert into public.payment_registry_revisions
  (registry, code, revision, action, reason,
   previous_name, new_name,
   previous_description, new_description,
   previous_cash_kind, new_cash_kind,
   previous_requires_reference, new_requires_reference,
   previous_is_active, new_is_active)
select 'payment_channel', c.code,
       (select coalesce(pg_catalog.max(r.revision), 0) + 1
          from public.payment_registry_revisions r
         where r.registry = 'payment_channel' and r.code = c.code),
       'revised',
       'Restores the label the counter screen has always shown. F17 seeded '
         || '"Bank transfer" where the application read "Bank Transfer"; the '
         || 'code, the cash kind and the reference rule are untouched.',
       c.previous_name, c.new_name,
       c.description, c.description,
       c.cash_kind, c.cash_kind,
       c.requires_external_reference, c.requires_external_reference,
       true, true
  from corrected c;

-- ---------------------------------------------------------------------------
-- What this migration must be true of
-- ---------------------------------------------------------------------------
do $$
declare
  v_name      text;
  v_kind      text;
  v_reference boolean;
  v_payments  bigint;
begin
  select name, cash_kind, requires_external_reference
    into v_name, v_kind, v_reference
    from public.payment_channels where code = 'bank';

  if v_name is null then
    raise exception 'The bank payment channel is gone.';
  end if;

  if v_name <> 'Bank Transfer' then
    raise exception
      'The bank channel still reads "%", not the accepted label.', v_name;
  end if;

  -- Nothing but the label moved. The code is what every payment already taken
  -- cites, and the cash kind and the reference rule are what the posting layer
  -- reads, so a label correction that touched either would be a behaviour
  -- change wearing a rename's clothes.
  if v_kind <> 'bank' or v_reference is not true then
    raise exception
      'The bank channel settles into % and requires_external_reference is %; '
      'this migration must change only the label.', v_kind, v_reference;
  end if;

  -- And no payment moved. §8: a rename does not rewrite history.
  select pg_catalog.count(*) into v_payments
    from public.loan_payments where payment_method = 'bank';

  raise notice
    'Phase 7: the bank payment method reads "Bank Transfer" again. % loan payment(s) still cite the code, unchanged.',
    v_payments;
end;
$$;

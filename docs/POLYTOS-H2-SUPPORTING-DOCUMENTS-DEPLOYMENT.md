# Deploying the supporting-document rule

**Migration `20261221000100_a_product_that_asks_for_evidence_gets_it`, and the
application that goes with it.**

Written 2026-12-21, against the hosted project `lbmgfummtfqivjrjdcbx`
(PostgreSQL 17.12, `eu-central-1`) as it stands today. Nothing here has been
applied. Applying it is the Owner's decision.

> **Superseded for deployment.** This migration no longer ships on its own:
> `20261221000200_a_guarantor_of_unknown_age` was integrated alongside it, and
> it restates the same validator. Deploy from
> `POLYTOS-INT-COMBINED-RELEASE-DEPLOYMENT.md`, which carries the sequence for
> both. Everything below about what *this* migration does, and about the
> checksums of the bodies it replaces, is unchanged and still correct — only
> §0's "and nothing else" and §4's sequence are out of date.

---

## 0. The state this was written against

| | |
|---|---|
| Migrations applied in production | **283** |
| Latest applied version | `20261219000100` |
| Migrations in the repository | **285** (284 at the time of writing, before the integration) |
| Unapplied | `20261221000100` and `20261221000200` — see the combined runbook |

Confirm all four before starting. If the applied count is anything but 283, or
the latest version anything but `20261219000100`, stop: this document was
written against that state.

## 1. What the migration does

Three functions, no tables, no columns, no data.

| | |
|---|---|
| `public.loan_supporting_documents_satisfied(uuid)` | **New.** Answers whether a loan satisfies its product's requirement. `security definer`, `search_path = ''`, and immediately revoked from `public`, `anon` and `authenticated` — nothing outside the two functions below may call it. |
| `public.validate_loan_for_approval_internal(uuid)` | **Restated**, with one new rule: `supporting_documents_missing`, raised after `business_details_missing`. |
| `public.loans_guard_transition()` | **Restated**, with one new rule on the `draft → pending_approval` transition only: the submission is refused where the product's document is missing. |

It is additive and forward-only. It modifies no already-applied migration, and
it posts nothing to the ledger.

### The restatements are of the body production actually has

`create or replace function` silently replaces whatever is there, so a
restatement written against a stale copy would revert anything applied since.
It has been checked rather than assumed. The `prosrc` of both functions in
production is byte-identical to the same two functions on a database built from
the repository's first 283 migrations:

| function | md5 of `prosrc` | bytes |
|---|---|---|
| `loans_guard_transition` | `1f9cadda384151a0febb7b753515490f` | 23,325 |
| `validate_loan_for_approval_internal` | `0c513de782405fc08064a80f8e176219` | 12,221 |

Both match. Production carries no hand-edit, and the migration's starting point
is the real one. `loan_supporting_documents_satisfied` does not exist in
production, so there is no name to collide with.

## 2. What it does to the loans that exist

Read from production, read-only, on 2026-12-21:

| status | product | asks for a document | loans | of those, with no application document |
|---|---|---|---|---|
| active | IL | yes | 5 | **0** |
| active | IL-LEGACY | no | 40 | 40 |
| cleared | IL-LEGACY | no | 6 | 6 |
| cancelled | IL | yes | 3 | 2 |
| draft | IL | yes | **1** | **0** |

**No live loan is blocked.** The reasoning, status by status:

- the only application still in flight is the one draft, and it already has a
  document, so it can be submitted and approved exactly as it could yesterday;
- there are no loans awaiting approval at all, so no approval can be refused by
  the new rule;
- the 46 IL-LEGACY loans have no document and never needed one —
  `requires_supporting_documents` is false on that product — and nothing in the
  migration reads anything else;
- an active or cleared loan is past both gates. The validator is consulted at
  approval and the guard at submission; neither runs again for a loan that has
  been disbursed;
- `cancelled` is terminal: no transition leaves it.

## 3. The order, and why it is this way round

> **Deploy the application first. Apply the migration second.**

Both orders are safe for the data. Only one is safe for what a member of staff
is told, and that is the whole subject of H2.1.

**Application first, then the migration.** In the window between the two, the
new build is running against the old database:

- a submission missing the document is refused by the application, on both the
  one-screen and the staged path, in the same words the database will use. The
  rule is in force from the moment the application is live;
- the approval screen names eleven refusals the old database cannot return. A
  code that is never emitted is simply never displayed;
- `refuseMissingSupportingDocument` reads `loan_product_catalogue`, and that
  view already carries `requires_supporting_documents` in production, so the
  pre-check works on the old schema as it does on the new.

**Migration first, then the application** — the order to avoid. In that window
the old build runs against the new database, and the old
`loanApprovalFailures` discards any code it does not name. It does not name
`supporting_documents_missing`. So an application the database would refuse
comes back with an empty list, the checklist says *"Every lending rule is
satisfied"*, the Approve control comes up enabled, and `approve_loan` refuses
at the decision. That is the LN260001 shape, and reintroducing it for the
length of a deployment window is not worth the convenience of either order.

The window should be short either way: deploy, confirm, apply, confirm, in one
sitting.

## 4. The sequence

- [ ] **4.1** CI green on the commit being deployed: `checks`, `database`, the
      `security release rehearsal` and all eight browser jobs.
- [ ] **4.2** A verified, restorable backup taken immediately before. The
      hosted project is on the free plan, which has **no managed backups and no
      point-in-time recovery** — H1-D. Until that is resolved the backup is
      whatever the operator takes by hand, and §3 of `BACKUP-RESTORE.md` is how
      it is proven. **[manual]**
- [ ] **4.3** Confirm the state in §0: 283 applied, latest `20261219000100`.
- [ ] **4.4** **Deploy the application.** Confirm `/api/health` returns ok and
      an Owner can sign in. **[manual]**
- [ ] **4.5** Open the one draft (§2) and confirm the Documents tab lists its
      document and the readiness checklist does not ask for one.
- [ ] **4.6** **Apply `20261221000100`**, and nothing else.
- [ ] **4.7** Confirm 284 applied and the latest version is `20261221000100`.
- [ ] **4.8** Confirm the three functions are in place and the new one is
      callable by nobody:

      select p.proname,
             has_function_privilege('authenticated', p.oid, 'execute') as authenticated,
             has_function_privilege('anon', p.oid, 'execute') as anon
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public'
         and p.proname = 'loan_supporting_documents_satisfied';

      Expect one row, both columns false.

- [ ] **4.9** Confirm the rule reads correctly on the loans that exist: the
      query in §2, re-run, with the same answer. No loan that was approvable
      before is refused now.
- [ ] **4.10** Confirm the trial balance still nets to zero and the journal
      line count is unchanged. The migration posts nothing; this is the check
      that it posted nothing.

## 5. If it has to be undone

The schema does not roll back, and this one does not need to: the rule is
three function bodies. Restoring the previous behaviour means applying a new
forward-only migration that restates
`validate_loan_for_approval_internal` and `loans_guard_transition` without the
two new clauses — their exact previous bodies are the ones whose checksums are
in §1, reproducible from the repository at `20261219000100`. The application
would be rolled back to the previous build in the same step, and in that order:
the application first, for the reason in §3.

Nothing is dropped, so no data is lost either way.

## 6. What this does not cover

- **The eleven refusals** (H2.1) are application-side only. They need no
  migration, and they are already live wherever the application is.
- **Backups** (H1-D) are a precondition of any production migration and are not
  addressed here. The project is on the free plan.
- **F01, F02, F03, F06** and the absence of maker–checker on origination
  (H1-A) are untouched by this release.
- **The dormant savings account rule** is preserved exactly as it was, pending
  the Owner's decision. Nothing in this release changes what it refuses.

# Deploying the combined release

**Migrations `20261221000100_a_product_that_asks_for_evidence_gets_it` and
`20261221000200_a_guarantor_of_unknown_age`, and the application that goes with
them.**

Written 2026-12-21, against the hosted project `lbmgfummtfqivjrjdcbx`
(PostgreSQL 17.12, `eu-central-1`) as it stands today. Nothing here has been
applied. Applying it is the Owner's decision.

This supersedes `POLYTOS-H2-SUPPORTING-DOCUMENTS-DEPLOYMENT.md` for the purpose
of deploying. That document remains the detailed account of what the first
migration does and why; everything in it about the first migration is still
true. What changed is that it is no longer the only unapplied migration.

---

## 0. The state this was written against

| | |
|---|---|
| Migrations applied in production | **283** |
| Latest applied version | `20261219000100` |
| Migrations in the repository | **285** |
| Unapplied | `20261221000100` and `20261221000200`, in that order, and nothing else |

Confirm all four before starting. Nothing at or after `20261220000000` has ever
been applied to this project, which is what makes both version numbers free.

## 1. What the two migrations do

Neither adds a table, a column or a row. Between them they create one function,
restate two, and narrow one CHECK constraint.

### `20261221000100` — the evidence a product asks for

| | |
|---|---|
| `public.loan_supporting_documents_satisfied(uuid)` | **New.** `security definer`, `search_path = ''`, revoked from `public`, `anon` and `authenticated`. |
| `public.validate_loan_for_approval_internal(uuid)` | **Restated**, adding `supporting_documents_missing` after `business_details_missing`. |
| `public.loans_guard_transition()` | **Restated**, adding one refusal on the `draft → pending_approval` transition. |

### `20261221000200` — a guarantor whose age the business does not know

| | |
|---|---|
| `business_settings_guarantor_age_sane` | **Narrowed** from `between 16 and 80` to `between 18 and 80`. Production holds **18**, so the re-add succeeds. |
| Two column comments | `business_settings.guarantor_min_age_years`, `guarantors.date_of_birth`. |
| `public.validate_loan_for_approval_internal(uuid)` | **Restated again**, adding `guarantor_age_unknown` and `guarantor_underage` before `guarantor_consent_missing` — **and carrying forward the `supporting_documents_missing` clause added by `20261221000100`.** |

### Why the second migration contains the first one's rule

`create or replace function` is total: it replaces the whole body. The second
migration restates `validate_loan_for_approval_internal`, so if it did not
carry the document clause it would silently revert the first migration — in the
same deployment, with no error, and nothing on the screen to say so.

It does carry it, verbatim. Three things hold that true rather than hoping it:

1. the clause is in the migration file, in the same place, with the same
   detail (`v_product.name`);
2. `tests/db/supporting-documents.test.ts` reads the live function body and
   asserts that the codes it emits and `LOAN_APPROVAL_FAILURES` are the same
   set, in both directions — 30 and 30;
3. the application's `resolveLoanApprovalFailure` and
   `describeLoanApprovalFailure` are total switches over the 30, so a code that
   exists in one place and not the other does not compile.

Together those mean the one integration error that would otherwise be invisible
is a red CI job, not a quiet loss of a rule.

## 2. The live data this lands on

Read-only, taken 2026-12-21.

| | |
|---|---|
| Loans awaiting approval | **0** |
| Active loans on a product that requires a document | 5, every one of them with a document |
| Draft applications | 1, with its document already filed |
| Guarantors | 6, of which 1 has no date of birth — on no client register and no application |
| `loan_guarantors` links whose person has no date of birth | **0** |
| Clients with no date of birth | 36, none attached as a guarantor to any loan |
| `business_settings.guarantor_min_age_years` | 18 |

**No loan that exists today is refused by either new rule.** The combined blast
radius on live data is zero.

One operational consequence worth saying out loud before the release rather
than discovering it at a counter: those 36 clients have no date of birth, and
the moment one of them is attached to an application as a guarantor, the
approval is refused with `guarantor_age_unknown` until the date is recorded on
their record. That is the new rule working as designed, and the screen names
both the reason and the remedy.

## 3. Order of operations

**The application is deployed first, then the migrations, in version order.**

Deploying the migrations first would put the new database under the old build.
The old `loanApprovalFailures` discards any code it does not name, and it names
neither `supporting_documents_missing` nor the guarantor-age codes. An
application the database refuses would come back with an empty list, the
checklist would say *"Every lending rule is satisfied"*, the Approve control
would come up enabled, and `approve_loan` would refuse at the decision. That is
the LN260001 shape, and reintroducing it for the length of a deployment window
is not worth the convenience of either order.

The window between the two migrations is harmless: both rules are additive and
nothing live is caught by either. It should still be one sitting.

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
- [ ] **4.6** **Apply `20261221000100`.**
- [ ] **4.7** Confirm 284 applied, latest `20261221000100`, and that
      `loan_supporting_documents_satisfied` exists and is callable by nobody:

      select p.proname,
             has_function_privilege('authenticated', p.oid, 'execute') as authenticated,
             has_function_privilege('anon', p.oid, 'execute') as anon
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public'
         and p.proname = 'loan_supporting_documents_satisfied';

      Expect one row, both columns false.

- [ ] **4.8** **Apply `20261221000200`.**
- [ ] **4.9** Confirm 285 applied and the latest version is `20261221000200`.
- [ ] **4.10** Confirm the function emits all thirty codes, the document rule
      among them — this is the check that the second migration did not revert
      the first:

      select pg_catalog.count(distinct m[1]) as codes
        from pg_proc p,
             regexp_matches(
               p.prosrc,
               'return query[[:space:]]+select[[:space:]]+''([a-z_]+)''::text',
               'g'
             ) m
       where p.proname = 'validate_loan_for_approval_internal';

      Expect **30**. Then confirm `supporting_documents_missing`,
      `guarantor_age_unknown` and `guarantor_underage` are each among them.

- [ ] **4.11** Confirm the constraint now reads `between 18 and 80` and
      `guarantor_min_age_years` is still 18.
- [ ] **4.12** Confirm no loan that was approvable before is refused now: run
      `validate_loan_for_approval` over the one draft and over any application
      awaiting approval, and compare with the answer recorded in §2.
- [ ] **4.13** Confirm the trial balance still nets to zero and the journal
      line count is unchanged. Neither migration posts anything; this is the
      check that neither did.

## 5. If it has to be undone

The schema does not roll back, and this release does not need it to: what
changed is three function bodies and one CHECK constraint.

Restoring the previous behaviour means a new forward-only migration that
restates `validate_loan_for_approval_internal` and `loans_guard_transition`
without the new clauses — their exact previous bodies are reproducible from the
repository at `20261219000100`, and their checksums are recorded in
`POLYTOS-H2-SUPPORTING-DOCUMENTS-DEPLOYMENT.md` §1 — and re-widens the
constraint to `between 16 and 80`. The application is rolled back in the same
step, and first, for the reason in §3.

Either rule can be undone without the other. Nothing is dropped, so no data is
lost either way.

## 6. What this does not cover

- **The eleven refusals** (H2.1) and the guarantor-record completion form are
  application-side. They need no migration and are live wherever the
  application is.
- **Backups** (H1-D) are a precondition of any production migration and are not
  addressed here. The project is on the free plan.
- **F01, F02, F03, F06** and the absence of maker–checker on origination
  (H1-A) are untouched by this release.
- **The dormant savings account rule** is preserved exactly as it was, pending
  the Owner's decision.
- **The two candidate pickers** still let a guarantor with no date of birth be
  attached, deliberately: the remedy is on the card the refusal points at, and
  making them unpickable would put it out of reach. `20261221000200`'s header
  records the reasoning.

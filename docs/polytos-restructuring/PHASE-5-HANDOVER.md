# POLYTOS Phase 5 — Capital and Opening Financial Setup

**Track** B (Claude 2)
**Branch** `polytos-finance-agency`
**Starting commit** `3751574f9206748198d7225118a867573fcf787d` (the green-gate commit on
`ccr-128be40c-1h8ogb`; **not** `main`)
**Reserved migration range** `20261204120000` – `20261204235959`
**Report date** 4 December 2026

> This is the Phase 5 phase report. The continuously maintained Track B record is
> `FINANCE-AGENCY-HANDOVER.md` beside it. The consolidated programme documents
> (`MASTER-ROADMAP.md`, `PROGRESS-TRACKER.md`, `SESSION-HANDOVER.md`,
> `DECISION-LOG.md`, `ACCEPTANCE-TEST-MATRIX.md`) are Track A's to combine and are
> not rewritten from here.

---

## 1. Verdict

**PARTIAL / PASS — see §11.** Filled in from the final run; do not read a verdict out
of any other section.

---

## 2. The outstanding defects Phase 5 inherited

Audited against the branch at its starting commit, on an isolated Track B PostgreSQL
cluster built from zero. The capital/form-validation hotfix was verified present first
and has **not** been rebuilt: `useFormValues`, `isBlank()`, `basisPointsFromText()`,
`describeFieldErrors()`, the corrected `capital-forms.tsx` and its seven browser
regressions are all in this branch.

| # | Defect | Severity | Source |
| --- | --- | --- | --- |
| **D1** | A legitimate cash contribution could not be recorded without inventing an external reference. `evidence_reference` is `not null`, `capital_fundings_evidence_not_blank` requires it non-blank for every evidence kind, `record_capital_funding()` refused a blank one with a message naming "the bank slip, the transfer, the cheque", and the schema demanded ≥2 characters. There was no voucher concept anywhere in the system. | **Critical** | Decision A / F13 |
| **D2** | `bank-deposit-register.tsx` — five actions received `fieldErrors` and discarded them; the form kept nothing after a refusal; one shared result banner reported a refusal against every row in the list. | High | Decision B §5 items 1–5 |
| **D3** | `receipt-confirmation.tsx` — the selection error was discarded, so a batch refused for its size said "check the highlighted fields" over a list that highlighted nothing. | High | Decision B §5 item 6 |
| **D4** | `income-form.tsx`, `expense-form.tsx`, `transfer-form.tsx`, `reconciliation-form.tsx` held their controls with `defaultValue`, so React 19 emptied them when the Server Action settled. A refused submission discarded every answer. | High | Decision B §5b items 6–9 |
| **D5** | The capital form asked for an interest rate "in basis points: 1200 is 12%" — trade jargon, which requirement 10 forbids showing ordinary staff. | Medium | Requirement 10 |
| **D6** | The evidence vocabulary named no internal document, so even after D1 there would have been nothing for an operator to choose. | Medium | Decision A |
| **D7** | **Found during Phase 5, by the browser suite.** The register offered every officer every control because `capital_funding_register` carried officers' *names* and not their ids. With one Owner, the "Reverse" button on a posted entry was certain to fail — a dead-end action, which requirement 8 forbids. | High | Requirement 8 |
| **D8** | **Found during Phase 5, by the browser suite.** `countOtherCapitalVerifiers()` embedded `profiles!inner(...)` on `user_roles`, which has two foreign keys to `profiles` (`profile_id` and `granted_by`). PostgREST refused the whole request with **PGRST201** on every render of the capital screen. The function returns `null` on error, `null` means "could not tell", and "could not tell" withholds the warning — so the dead-end warning requirement 8 asks for **never once appeared**, silently. | High | Requirement 8 |

**Not a defect, recorded so it is not "fixed" twice.** Requirement 6 names *initial owner
capital* and *additional owner contributions* separately. Both are equity contributions
crediting the 3000 series; they differ in narrative only and there is no accounting
consequence to distinguish. No column was added. The form's language covers both: the
equity option reads "The owner's own money — opening or additional, not repayable, no
interest."

### What was already correct, and was preserved

- Equity credits a postable 3000-series account; a borrowing credits a postable
  2300-series liability. Enforced by `capital_funding_accounts_guard()`, a trigger, so
  **borrowed capital cannot be posted as owner's equity** by any route.
- **Recording posts nothing.** `record_capital_funding()` writes a document with status
  `submitted`; `verify_capital_funding()` writes the journal. So **unverified capital
  cannot increase available operating funds**, and **capital is never recognised as
  income** — the credit leg is equity or a liability, never a 4000-series revenue
  account.
- Maker-checker as CHECK constraints as well as function raises:
  `capital_fundings_verifier_not_recorder`, `capital_fundings_rejecter_not_recorder`,
  `capital_fundings_reverser_not_verifier`.
- Permissions: Manager holds `capital:view` + `capital:record`; Owner/Administrator holds
  those plus `capital:verify` + `capital:reverse`; **Secretary/Treasurer holds none.**
- RLS: `select` only, gated on `capital:view` and branch isolation. All writes through
  SECURITY DEFINER RPCs.
- Idempotency: `idempotency_key uuid not null unique`, `pg_advisory_xact_lock`, and an
  early replay return before any counter is drawn.

**No posting semantics were changed by this phase.**

---

## 3. Decision A — the internal capital voucher

### The design, and why it is this one

The client approved "auditable internal capital vouchers" and in the same breath said
**do not fabricate bank transaction references** and **preserve external evidence
requirements for genuine bank transfers, cheques and other external financial
transactions**.

The obvious implementation — relax `capital_fundings_evidence_not_blank` so a cash entry
may carry no reference — satisfies the first half and quietly damages the second: once
the column is nullable, every external kind may also arrive blank, and the constraint
that made a bank entry checkable is gone.

So the voucher is given a **real internal reference, issued by the house counter**, and
the evidence constraint is left exactly as it was. `reference_formats` gains the
`capital_voucher` scope (prefix `CV`, padding 5), and `next_reference('capital_voucher')`
issues `CV2600001`, `CV2600002`, … the same way journal vouchers and funding numbers are
issued. A voucher is not an absence of evidence; it is a different document, numbered,
and the number is the business's own rather than a bank's invented one.

**The voucher is the `capital_fundings` row, not a second table.** Every attribute the
client lists — unique voucher reference, actual amount, contributor identity,
contribution date, recording officer, destination cash account, supporting description,
independent verification, permanent audit history — is already a column on that table
under the maker-checker trail. A second table would be a second source of truth for the
same money, and reconciling two records of one contribution is the problem, not the
solution.

### The voucher is held to a *stricter* standard than any external kind

| Rule | External kinds | Internal voucher |
| --- | --- | --- |
| Evidence reference required | Yes, ≥2 characters | Yes — issued by POLYTOS if left blank |
| Reference unique | Not enforced | **Enforced** (`capital_fundings_voucher_reference_unique`, a partial unique index) |
| Description of how the money arrived | Optional | **Required** (`capital_fundings_voucher_has_description`) |
| Destination account | Cash or bank | **Cash only** — a voucher records cash handed over in person, so `capital_funding_accounts_guard()` refuses a bank destination and names the account in the refusal |

A manually typed voucher number that is already in use is refused by funding number:
*"Voucher CV2600003 has already been used, by capital funding CF2600007. Each voucher
number records one contribution. Leave the voucher number blank and POLYTOS will issue
the next one."*

### Retrying cannot create a duplicate

The idempotency key is drawn before the counter is. A replayed submission returns the
original funding and **no second voucher number is issued** — asserted both in the
database suite (measured off `reference_sequences`, not off the row count) and through
the browser.

### The audit record is permanent

`record_capital_funding()` writes an audit event carrying `evidence_kind`,
`evidence_reference` and `voucher_issued_by_system`, so a later reader can tell a
POLYTOS-issued number from one an officer typed in. `public.audit_log` has no delete
path.

---

## 4. Accounting treatment

| Event | Journal | Effect |
| --- | --- | --- |
| Record (any kind) | **None** | Status `submitted`. No balance moves. Available operating funds unchanged. |
| Verify, equity | Debit the destination cash/bank account, credit the 3000-series equity account | Cash up, net worth up by the whole amount |
| Verify, borrowing | Debit the destination account, credit the 2300-series liability | Cash up, liability up, **net worth unchanged** |
| Reject | **None** | Status `rejected`, terminal. No balance moves, trial balance untouched. |
| Reverse | A contra entry: the same accounts, the other way round | Both sides of the trial balance grow by the amount; cash and equity net back to where they were. A reversal **adds** an entry; it never removes one. |
| Duplicate submission | **None beyond the first** | The original funding is returned |

Capital never touches a 4000-series revenue account on any path. Interest rates are
stored as integer basis points (`interest_rate_bps`) and capped by
`capital_fundings_rate_sane`; the *form* asks for a percentage and converts, which is D5.

---

## 5. Permissions and the verification workflow

Nothing was granted and nothing was relaxed. The arrangement the client requires already
held, and this phase made the screen tell the truth about it:

- The **Manager** records capital. They are offered no verification control, and the
  screen says why.
- The **Owner/Administrator** verifies and posts. They cannot verify or reject an entry
  they recorded themselves — and now the register says so on the row and renders neither
  control, instead of offering both and letting the database refuse them.
- The **Secretary/Treasurer** holds no capital capability and cannot reach the screen.
  **No capital approval permission was granted to the Secretary.**
- No second Owner is required for ordinary operation: a Manager records, the Owner
  verifies, and the opening capital workflow completes end to end with one of each.

### The one dead end that remains, and the decision it needs

`reverse_capital_funding()` refuses the officer who verified the entry
(`capital_fundings_reverser_not_verifier`), and `capital:reverse` belongs to the Owner
alone. In a business with exactly one Owner, every posted capital entry was verified by
the only person who could reverse it — so **no posted capital entry can be reversed
through the interface**.

This phase did not weaken that rule. It made the screen stop pretending otherwise: the
row now says *"You verified this entry, so you cannot reverse it. A reversal changes the
balance sheet, so it is checked by somebody other than whoever posted it"*, and, to a
Manager, adds that a correcting entry can be recorded for another officer to verify.

**Decision required from the client:** whether a second Owner/Administrator account
should exist so that posted capital can be reversed at all. The alternatives are
(a) create one, (b) accept that a wrong posted entry is corrected by a further recorded
and verified entry rather than by reversal, or (c) relax the rule — which Track B does
**not** recommend and has not implemented, because reversing one's own posting is the
single control that keeps an Owner from moving the balance sheet unobserved.

---

## 6. New migrations

Both inside the reserved Track B range. **No historical migration was renamed, edited or
deleted**, and nothing was written into Track A's range `20261204010000`–`20261204095959`.

| Version | File | What it changes |
| --- | --- | --- |
| `20261204120000` | `capital_cash_vouchers.sql` | Widens `capital_fundings_evidence_kind_valid` to admit `internal_voucher` (drop + add, forward-only); adds the `capital_voucher` reference scope; adds `capital_fundings_voucher_reference_unique` (partial unique index) and `capital_fundings_voucher_has_description`; `create or replace` of `capital_funding_accounts_guard()` to refuse a bank destination for a voucher; `create or replace` of `record_capital_funding()` — **signature unchanged, all 12 parameters** — to issue a voucher number, refuse a reused one, require the description, and record both in the audit event. |
| `20261204130000` | `capital_register_names_its_officers.sql` | `create or replace` of the `capital_funding_register` view, adding `recorded_by`, `verified_by`, `rejected_by`, `reversed_by` — the profile ids already on the table. Same view name, same `security_invoker = true`, same grants, every existing column in place and in order. |

### Objects modified

`public.capital_fundings` (two CHECK constraints replaced, one added, one partial unique
index added), `public.reference_formats` (one row), `public.capital_funding_accounts_guard()`,
`public.record_capital_funding(...)`, `public.capital_funding_register`.

### Dependencies

`20261204120000` depends on `20261121000400_capital_funding.sql` (the table, the guard,
the RPC) and on `20261010000100_branches_and_ledger.sql` (`reference_formats`,
`next_reference`). `20261204130000` depends on `20261121000400` for the view it replaces.
Neither depends on the other, but they must be applied in version order because both
touch `capital_fundings`.

### Both paths verified

- **Fresh install**, `lending_trackb_test`: every migration from zero, clean.
- **Upgrade from the development baseline**, `lending_trackb`: baseline applied first,
  then both new migrations, clean.
- `config/database-security-baseline.json` is **unchanged**, because
  `record_capital_funding`'s signature did not move. `scripts/check-database-security.mjs`
  reports "No unreviewed privileged exposure."

---

## 7. Files changed

### Track B's own area

| File | Change |
| --- | --- |
| `supabase/migrations/20261204120000_capital_cash_vouchers.sql` | New (Decision A) |
| `supabase/migrations/20261204130000_capital_register_names_its_officers.sql` | New (D7) |
| `lib/domain/finance.ts` | `internal_voucher` in `CapitalEvidenceKind`; plain-language evidence labels; `CAPITAL_EXTERNAL_EVIDENCE_KINDS` + `isExternalCapitalEvidence()`; `cashKind` on `LedgerAccountOption`; `recordedBy` / `verifiedBy` on `CapitalFundingRow` |
| `lib/validation/finance.ts` | Voucher accepted without an external reference; external kinds still require one; a voucher requires a description; the interest rate reads a percentage |
| `lib/finance/actions.ts` | Reports the issued voucher number back to the operator |
| `lib/data/finance.ts` | Maps the new officer ids; **D8**: the `profiles` embed now names `user_roles_profile_id_fkey` |
| `components/finance/capital-forms.tsx` | The evidence question branches; the destination picker narrows to cash for a voucher; the rate asks for a percentage; a missing-cash-account explanation |
| `components/finance/capital-register.tsx` | **D7**: compares the viewer against the officer and withholds an action that would be refused, with the reason written out |
| `components/finance/bank-deposit-register.tsx` | **D2**: per-row clearance result, field errors and retention throughout; the three reason forms collapsed into one |
| `components/finance/receipt-confirmation.tsx` | **D3**: the selection error is announced |
| `components/finance/income-form.tsx`, `expense-form.tsx`, `transfer-form.tsx`, `reconciliation-form.tsx` | **D4**: `useFormValues` throughout, every control carries its value and its error |
| `app/(app)/finance/capital/page.tsx` | Carries `cashKind` and the viewer's profile id |
| `tests/unit/form-serialisation.test.ts` | 25 → 39 tests |
| `tests/db/capital-funding.test.ts` | 28 → 47 tests |
| `tests/e2e/specs/phase5-capital.write.spec.ts` | New — the 20 numbered acceptance scenarios |
| `tests/e2e/specs/phase5-capital.spec.ts` | New — the same screen at tablet and mobile widths, read-only |
| `tests/e2e/specs/evidence.ts` | A `phase` parameter, defaulting to the existing value |

### Shared files changed, per the client's §13

Four, each the smallest change that would do. **No unrelated refactoring was performed
and no other developer's implementation was rewritten.**

| File | Reason | Functions / definitions | Overlap with Track A | Integration note |
| --- | --- | --- | --- | --- |
| `lib/validation/common.ts` | D5 needs a percentage reader. `basisPointsFromText` deliberately refuses `12.5` — its own comment explains that such input is "somebody thinking in percent" — so the right fix was to change the question, not that function. | **Added** `percentageRateFromText`. Nothing existing was touched, including `optionalField`. | Low — additive only | None. Track A may use it or ignore it. |
| `types/database.types.ts` | Generated types must match the view `20261204130000` replaces. | Four nullable `string` fields added to `capital_funding_register.Row`. | Low — one view's Row block, additive | If Track A regenerates from a database holding both tracks' migrations, the regenerated file already contains these. |
| `playwright.config.ts` | Phase 5 §6 requires the capital workflow at three widths; the `tablet` project runs a named list. | One alternative added to the `tablet` project's `testMatch`. | Low — one regex | Both tracks adding a spec to this list will conflict textually; the resolution is to keep both alternatives. |
| `tests/e2e/harness/fixtures.json` | **Not committed.** It is regenerated by `tests/e2e/harness/seed.mjs` on every seed, so committing a local run's copy would be a gratuitous conflict with Track A. | — | None | Left as the generator writes it. |

---

## 8. Browser acceptance results

See §11. Results are written there from the actual run, not summarised here.

---

## 9. Regression and gates

See §11.

---

## 10. Outstanding risks and defects

1. **`optionalField` discards the inner message.** `optionalField(schema)` is
   `z.union([schema, z.literal('')])`, so when a non-empty value fails the inner schema
   both branches fail and Zod reports the union's own "Invalid input" — the field's real
   explanation is lost. This affects **every optional validated field in the
   application**, not only capital. It is **pre-existing**, was diagnosed with a
   throwaway probe test during this phase, and was **not** fixed here: `optionalField` is
   shared with Track A and changing it would alter messages on screens Track B does not
   own. Phase 5's own rate field avoids it by handling blank inside
   `percentageRateFromText`. **Recommended as a coordinated fix after the tracks merge.**
2. **One Owner cannot reverse posted capital.** §5 above. Prevented and explained rather
   than silently failing; the business decision is the client's.
3. **D8 was invisible to every non-browser test.** A PostgREST embedding ambiguity
   produces no type error, no lint error and no unit-test failure — the data function
   returns `null` and the screen degrades. Any future warning that depends on a count
   read this way should be exercised in the browser suite, not only in unit tests.
4. **The `tablet` and `mobile` projects do not run write specs.** By design — running
   every write twice would double the money in the seeded database and make balance
   assertions ambiguous — so the ledger assertions are desktop-only and the other two
   widths assert layout, reachability, language and tap targets. This is recorded so the
   coverage is not mistaken for something it is not.

---

## 11. Final results

*Filled in from the final verification run.*

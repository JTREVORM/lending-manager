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

**PASS.**

All four GitHub Actions gates are green on commit `571d87e`, the last commit touching
code, tests or migrations: checks /
unit / integration / build (2,929 passed), database on real PostgreSQL (2,744 passed, 41
financial identities 39 pass / 2 explained / 0 fail), browser E2E (1,211 passed, the 29
Phase 5 acceptance tests among them), and the security release rehearsal on PostgreSQL 17
with a real Auth server (14 passed). Every mandatory acceptance scenario is verified
(§11.4), the posting and reversal arithmetic is verified against the books rather than the
screen (§11.5), and the database gate that failed on `ece550f` is fixed at its cause, not
suppressed (§9).

The verdict is PASS **with four things named rather than hidden**: the one dead end that
remains is a decision the client owes, not a defect (§5); `optionalField`'s lost
validation message is pre-existing, shared with Track A and deliberately not fixed here
(§10.1); scenario 15's dead-end *wording* is proved by a local run and by the database
suite, not by a gate (§10.6); and a dozen specs still open their own browser contexts
without the hydration gate §9B added (§10.7). The figures are in §11; do not read a
verdict out of any other section.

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

Nine rows below: **seven shared files changed**, one new file added beside them, and one
deliberately left uncommitted. Each change is the smallest that would do. **No unrelated
refactoring was performed and no other developer's implementation was rewritten.**

| File | Reason | Functions / definitions | Overlap with Track A | Integration note |
| --- | --- | --- | --- | --- |
| `lib/validation/common.ts` | D5 needs a percentage reader. `basisPointsFromText` deliberately refuses `12.5` — its own comment explains that such input is "somebody thinking in percent" — so the right fix was to change the question, not that function. | **Added** `percentageRateFromText`. Nothing existing was touched, including `optionalField`. | Low — additive only | None. Track A may use it or ignore it. |
| `types/database.types.ts` | Generated types must match the view `20261204130000` replaces. | Four nullable `string` fields added to `capital_funding_register.Row`. | Low — one view's Row block, additive | If Track A regenerates from a database holding both tracks' migrations, the regenerated file already contains these. |
| `playwright.config.ts` | Phase 5 §6 requires the capital workflow at three widths; the `tablet` project runs a named list. | One alternative added to the `tablet` project's `testMatch`. | Low — one regex | Both tracks adding a spec to this list will conflict textually; the resolution is to keep both alternatives. |
| `tests/e2e/harness/fixtures.json` | **Not committed.** It is regenerated by `tests/e2e/harness/seed.mjs` on every seed, so committing a local run's copy would be a gratuitous conflict with Track A. | — | None | Left as the generator writes it. |
| `scripts/lib/clean-slate.mjs` | Decision A adds a reference scope, and this file refuses to empty a database holding a counter neither of its lists names. See §9. | **Added** one entry to `RESET_SEQUENCES`. `PRESERVE_SEQUENCES`, the four table lists and `classifySequences()` untouched. | Low — one array entry | **Any migration adding a reference scope must classify it here.** `tests/unit/clean-slate-coverage.test.ts` now fails in the fast gate if one is not. |
| `tests/e2e/specs/forced-password-api.spec.ts` | The PostgREST port was hardcoded, so the spec could only run against the default stack. See §9A.1. | **Changed** one expression: the port is read from `E2E_POSTGREST_PORT`, default `3001`. No assertion or boundary changed. | Low — one line | Default unchanged, so CI is unaffected. Keep the environment-aware form on conflict. |
| `tests/e2e/specs/fixtures.ts` | The whole browser suite interacts with controlled React forms the instant a navigation returns, and an interaction dispatched before hydration is silently discarded. Three tests failed on it across two local full regressions. See §9B. | **Added** `awaitHydration` and `visit`, and **extended** the exported `test` so the `page` fixture's `goto` waits for hydration. Nothing else was touched: `stateFile`, `signIn`, `signOut`, `queryHarness`, `expectNoErrorBoundary` and `watchForBrowserErrors` are unchanged. | Low — additive, plus one wrapper around `page.goto` | **Track A's specs gain the fix without changing**: any spec taking `test` from this file is gated. A page a spec opens itself with `browser.newContext()` is not (§10 item 7); `visit` covers those, one line per call site, and needs no coordination. |
| `tests/e2e/specs/cash-sufficiency.write.spec.ts` | One of the two failures was here: `recordDeposit()` lost `fromAccountId` to the same race and then waited thirty seconds for a deposit the server had rightly refused to write. | **Changed** 11 navigations from `page.goto(path)` to `visit(page, path)`, and the import. No assertion, timeout, selector or boundary changed. | Low — mechanical, 11 lines | Keep the `visit` form on conflict. A `goto` that comes back from a merge is not broken, only racy again. |
| `tests/e2e/specs/hydration-gate.spec.ts` | **New file.** The regression guard for the above: it throttles the renderer 8× so the race happens on demand, and asserts the first interaction survives — once after `visit`, once after a plain `page.goto`, so each half of the fix has a proof. §9B.5. | Two tests, desktop only, writing nothing. | None — new file | None. It depends only on `fixtures.ts` and the capital screen. |

---

## 8. Browser acceptance results

The twenty numbered Phase 5 acceptance scenarios are carried by two specs:

| Spec | What it covers | Projects it runs in |
| --- | --- | --- |
| `tests/e2e/specs/phase5-capital.write.spec.ts` | The 20 numbered scenarios, as the three officers, against the real stack. Writes money. | `desktop` only — 17 tests |
| `tests/e2e/specs/phase5-capital.spec.ts` | The same screen read-only: layout, reachability, language, tap targets. | `desktop`, `tablet`, `mobile` — 4 tests each, 12 in all |

**Both figures this round are correct, and they count different things.**

| Run | Command | Result |
| --- | --- | --- |
| Phase 5 alone, locally, 5 December 2026 | `npx playwright test tests/e2e/specs/phase5-capital` | **35 passed (35)** — 6 `auth.setup.ts` sign-in tests + 29 Phase 5 tests |
| Inside the full regression, CI run 47298059753 on `ece550f` | `npx playwright test` | **29 Phase 5 tests passed**, within 1,209 passed / 53 skipped |

Thirty-five is 6 + 29: running the Phase 5 specs on their own pulls in the `setup`
project, which signs in once per role. Twenty-nine is 17 + 12. No Phase 5 browser test
has failed on any run of this round.

Scenario coverage, by the client's numbering:

| Scenario | Test |
| --- | --- |
| 1, 11 | An opening cash contribution recorded on an internal voucher, with no external reference |
| 2, 3, 4, 5, 19 | Verification posts the journal; cash, equity and the trial balance all move correctly |
| 6 | A bank contribution recorded with the bank's own evidence |
| 7 | Borrowed money on which no interest was agreed |
| 8 | Borrowed money carrying interest, entered as a percentage |
| 9, 12 | An invalid amount refused by the field, every other answer surviving |
| 10 | A bank contribution with no reference refused, and told what to do instead |
| 10b | A voucher with no description of how the cash arrived, refused |
| 11b | Voucher money cannot be banked, and the picker does not offer it |
| 13 | Pressing the button twice records one contribution |
| 13b | A retried cash voucher issues one voucher number, not two |
| 14 | Capital awaiting verification does not increase available operating funds |
| 15a | The Manager is offered no way to verify, and the screen says why |
| 15 | An officer cannot verify their own entry |
| 16 | The capital screen refused to the Secretary, and no capital recordable |
| 17 | Rejected capital changes no balance |
| 18 | An authorised reversal posts the contra and nets the books back |

### What scenario 15 proved, and what it did not

Scenario 15 branches on how many *other* active holders of `capital:verify` exist: it
asserts the dead-end warning when there are none and asserts its absence when there are.
Both branches are correct — warning of a dead end that does not exist would be a lie —
but only one of them runs, and which one depends on the environment.

In CI run 47298059753 it was the second. `forced-password-api.spec.ts` creates an active
`owner_admin` of its own at tests #328–333; scenario 15 runs at #557. So a second
verifier existed, the warning correctly did not appear, and **the dead-end warning
branch was not exercised by the browser gate at all.**

It *is* exercised by a run of the Phase 5 specs on their own, because
`forced-password-api.spec.ts` does not run and the seeded business has one Owner. The
local run of 5 December 2026 took that branch:
`docs/polytos-restructuring/evidence/phase-5/15-owner-dead-end-explained--desktop.png`
is the screen with the warning, and the companion
`15-second-verifier-exists-no-warning--desktop.png` is absent from that run by
construction. So between the two runs both branches of the *screen* are evidenced, and
the evidence folder now says which is which.

The *rule* no longer depends on either. §9A.2 adds deterministic database coverage of
both staffing situations in one run, on any database. The browser branch is kept as a
test of the explanation — that the screen says so before a keystroke is spent, which no
database test can show.

---

## 9. Regression, gates, and the GitHub database failure

### 9.1 The failure

`ece550f` was reported locally as fully verified. On GitHub three of the four gates were
green and the fourth was not:

| Gate | CI run 47298059753 on `ece550f` |
| --- | --- |
| checks, unit/integration, build | **PASS** — 2,925 passed, 6 skipped (2,931) |
| browser E2E (production build, fresh seed) | **PASS** — 1,209 passed, 53 skipped (1,262) |
| security release rehearsal (PostgreSQL 17, real Auth) | **PASS** — 14 passed |
| database (real PostgreSQL) | **FAIL** |

The failing step was *"Database tests, the agency suites, the seeders, borrower reuse,
member loans, clean slate"*. It failed in the eighteenth and last of the eighteen
`&&`-chained vitest projects `npm run test:db` runs:

```
❯ clean-slate tests/db/clean-slate.test.ts (37 tests | 13 failed)
AssertionError: counters in the database that no list names:
  expected [ 'capital_voucher' ] to deeply equal []
```

Everything after it was skipped, so the upgrade/existing-borrower integration and the
financial reconciliation certification **did not run on GitHub for this commit**. Both
are run locally in §11.1 and both pass.

It was not the first commit to fail this way. Run 47293072820 on `470a60e` — the commit
that added `capital_voucher` to `REFERENCE_SCOPES` — failed the same gate for the same
reason thirty-five minutes earlier, with the same downstream assertions. (Its browser
gate failed too, for unrelated reasons that `ece550f` then fixed.) So the defect was
introduced by `470a60e`, reported by CI immediately, and carried forward into
`ece550f` — which fixed the browser failures and left this one.

### 9.2 Root cause

One defect, thirteen symptoms.

`scripts/lib/clean-slate.mjs` classifies every reference counter into
`RESET_SEQUENCES` (its table is emptied, so the client's first real document of that kind
is number 1) or `PRESERVE_SEQUENCES` (its table survives, so resetting would reissue a
code somebody holds). A scope in neither list is **refused**, deliberately: it means
nobody has decided, and the procedure stops with a name to look at rather than silently
leaving a counter at a demonstration value.

Migration `20261204120000_capital_cash_vouchers.sql` adds the `capital_voucher` scope to
`reference_formats`, and commit `470a60e` added it to `REFERENCE_SCOPES` in
`lib/domain/reference.ts`. **Neither list in `clean-slate.mjs` was updated.** So:

1. `classifies every reference counter the database actually has` failed, naming
   `capital_voucher` — the guard doing exactly its job.
2. `runCleanSlate()` then refused to run at all: *"The clean slate refuses to run: its
   counter lists are out of date."* Every one of the twelve remaining tests that needs a
   cleaned database — the dry run, the lock re-check, the emptying, the counter reset,
   and the four "the Owner starts the business on the cleaned database" cases — failed
   downstream of that single refusal.

The product was never wrong. The clean-slate procedure refused to run on an
unclassified counter, which is the behaviour it was built to have, and the test suite
reported it.

This is the second occurrence of the same drift. Commit `2684a7f`,
*"fix(clean-slate): classify capital_fundings and its counter"*, was the first.

### 9.3 Why local passed and GitHub did not

**Not** PostgreSQL version, migration order, seed data, permissions or test isolation.
Each was checked and each is ruled out:

| Candidate | Verdict |
| --- | --- |
| PostgreSQL version | Ruled out. The assertion is list membership against `reference_formats`; no version behaves differently. Reproduced on PostgreSQL 16 in this container, identically: 13 failed, 24 passed. |
| Migration order | Ruled out. `tests/helpers/db-global-setup.ts` runs `pg-local.sh migrate` before the project, which drops the database and re-applies every migration in filename order. CI and local use the same script. |
| Seed data | Ruled out. `reference_formats` is populated by the migration, not the seed, and `POLYTOS_SEED_DEMO` is deliberately unset for this job. |
| Permissions | Ruled out. The failing read is `select scope from public.reference_formats`, run as the owner. |
| Test isolation | Ruled out. `clean-slate` is a vitest project of its own with `fileParallelism: false` and its own rebuilt database. |

The actual cause is arithmetic, and the numbers are conclusive.

`npm run test:db` runs eighteen projects. The CI log reports each one's total:

| # | Project | Tests |
| --- | --- | --- |
| 1 | `db` | **2,084** |
| 2–17 | `agency`, `agency-engine`, `agency-security`, `agency-settlement`, `agency-money`, `agency-cash-banking`, `agency-staff`, `agency-provisioning`, `capital-funding`, `agency-banking-float`, `agency-commission-daily`, `shared-till`, `seed`, `seed-reuse`, `seed-member-loans`, `seed-benefits` | 66, 78, 21, 78, 123, 29, 27, 41, 47, 12, 10, 6, 18, 15, 24, 25 |
| 18 | `clean-slate` | 37 — **13 failed** |
| | **Whole chain** | **2,741** |

The round's local report was **"2,084 database tests passed locally"**. 2,084 is exactly
and only the **first** project's total, and `test:db` is an `&&` chain that cannot stop
at 2,084 while reporting success. So the figure can only have come from a run of the `db`
project on its own — whose summary was then quoted as the database result. Whatever the
command was, the arithmetic settles what it did *not* include: the other seventeen
projects, `clean-slate` eighteenth among them.

There was therefore no divergence between the two machines. The two runs asked different
questions, and the local one did not reach the question that failed. The same container
that was said to pass reproduces the CI failure exactly — 13 failed, 24 passed — once the
`clean-slate` project is actually run.

Two things made that easy to do and hard to notice:

- **The guard was eighteenth.** `test:db` is an `&&` chain, so the only check on the
  counter lists sat behind seventeen other projects and a full database rebuild. It is
  reachable only on a machine with a migrated cluster.
- **Nothing reported the shortfall.** A run of one project prints a clean summary and
  exits 0. Nothing compares it against the eighteen the gate runs.

### 9.4 The correction

| Change | File |
| --- | --- |
| `capital_voucher` added to `RESET_SEQUENCES`, with the reason written out | `scripts/lib/clean-slate.mjs` |
| `capital_voucher → capital_fundings` added to the scope-to-table map, so the "resets a counter for every table it empties, and no others" assertion still holds | `tests/db/clean-slate.test.ts` |

**Reset rather than preserve, and why.** Decision A's voucher is not a second document in
a second table: it *is* the `capital_fundings` row, identified by a voucher reference
instead of a bank reference. `capital_fundings` is in `TRUNCATE_TABLES`, so the counter
numbers a table the procedure empties and must reset with it — the client's first voucher
for cash handed over in person is `CV2600001`. Preserving it would hand that first real
voucher a demonstration number, which is the defect the lists exist to prevent.
Resetting cannot collide with a voucher anybody holds:
`capital_fundings_voucher_reference_unique` is a partial unique index on
`capital_fundings`, and `TRUNCATE` leaves no row for a reissued number to conflict with.

No test was disabled, skipped, weakened or re-scoped. The 13 failures were one missing
list entry.

### 9.5 The regression coverage added

`tests/unit/clean-slate-coverage.test.ts` — 4 tests, **no database**, in the `unit`
project, so it runs inside the *first* gate to finish rather than the eighteenth project
of the slowest one. It asserts `classifySequences(REFERENCE_SCOPES)` leaves nothing
unclassified and nothing stale, that the two lists are disjoint, and that both capital
counters are reset; and it proves the mechanism still objects by feeding it a scope that
will never exist.

It closes the loop with a test that already existed:

- `tests/db/schema.test.ts` asserts `reference_formats` holds **exactly**
  `REFERENCE_SCOPES`. A scope added to a migration and not to the code is caught there,
  in project 1.
- The new unit test asserts every scope in `REFERENCE_SCOPES` is classified. A scope
  added to the code and classified nowhere is caught there, in milliseconds.

Together they mean the third occurrence of this drift fails in the fast gate, by name,
with the remedy in the failure message — instead of after a full database rebuild and
seventeen other projects. `tests/db/clean-slate.test.ts`'s live-database check is
**kept**: it is the stronger of the two, because it reads what the migrations actually
installed.

Verified to bite: removing `'capital_voucher'` from `RESET_SEQUENCES` fails the new test
in 417 ms with *"reference scopes that neither RESET_SEQUENCES nor PRESERVE_SEQUENCES
names … expected [ 'capital_voucher' ] to deeply equal []"*.

---

## 9A. Phase 5 test corrections

Two tests were corrected this round. Neither changes what the product does.

### 9A.1 `forced-password-api.spec.ts` — the PostgREST port

**A shared-file integration consideration, recorded as one.**

```diff
-const api = 'http://127.0.0.1:3001';
+const api = `http://127.0.0.1:${process.env.E2E_POSTGREST_PORT ?? '3001'}`;
```

| | |
| --- | --- |
| **File** | `tests/e2e/specs/forced-password-api.spec.ts` — shared with Track A |
| **Why** | The port was hardcoded. The Polytos parallel tracks each require an isolated stack so two developers' databases cannot touch; on one, all six of these tests failed with `ECONNREFUSED` and reported a security boundary as broken when it was simply listening somewhere else. |
| **What changed** | One expression. The spec now reads `E2E_POSTGREST_PORT`, which `tests/e2e/harness/stack.sh` already exports (line 197) and `tests/e2e/harness/shim.mjs` already reads (line 50). The spec was the only consumer of that value that did not. |
| **Default** | `3001`, unchanged. An environment that does not set the variable behaves exactly as before, which is why CI's result is unaffected. |
| **Overlap with Track A** | Low. One line, additive in effect, in a file Track A may also touch. A textual conflict is possible; the resolution is to keep the environment-aware form. |
| **Integration note** | Any further spec that talks to PostgREST directly should read the same variable rather than a literal. This is the harness's one convention for the port and the spec now follows it. |

### 9A.2 The one-Owner capital test — determinism

**The criticism was right.** Scenario 15 established the number of active capital
verifiers by *measuring* it and then branching, so the situation actually exercised was
whichever one the environment produced: the more-than-one case in the full regression
that CI runs, the exactly-one case in a run of the Phase 5 specs alone (§8). Each run
proved one situation, and until this round nothing in the report said which.

The browser suite cannot prove both. It runs against one seeded business, and giving it
two different staff lists in one run would mean disabling somebody's login mid-suite,
which would make every other spec's premise depend on the order this one ran in.

So the deterministic coverage was added where the population can be controlled:
`tests/db/capital-funding.test.ts`, under *"self-verification, whatever the number of
verifiers"* — 3 new tests, taking that file from 47 to 50.

| Test | Premise, built from isolated fixtures and then **asserted** | What it proves |
| --- | --- | --- |
| `refuses the recorder when they are the only active capital verifier` | Every other active holder of `capital:verify` is made inactive inside the transaction; the count of other verifiers is asserted to be exactly `0` and the set of active verifiers asserted to be exactly `[fixture]`. | The fixture records a funding and cannot verify it: **SD001**, *"you cannot verify it … A different Owner or Administrator must check it against the evidence"*. Status stays `submitted`, `journal_entry_id` stays null. Rejecting is refused with SD001 too, so the dead end is closed at both ends and not only at the one the screen warns about. |
| `refuses the recorder when other active capital verifiers exist` | Two isolated active `owner_admin` fixtures. The count is asserted `> 0`, both fixtures asserted to be among the people the screen would count, and the active-verifier set asserted to hold more than one. | The recorder's own verification is still refused with **SD001** — a second verifier existing does not make self-verification allowed. Then the *other* fixture's identical request **succeeds** and posts the journal, with `verified_by ≠ recorded_by`. Without that last step both cases would be consistent with a function that simply refuses everybody. |
| `leaves every verifier the database started with active` | — | The rollback did its job: more than one active verifier, and no Owner left disabled. |

**Isolated fixtures, and nothing altered.** Both cases run inside
`inRollbackTransaction`, so the premise exists for the length of one transaction and is
rolled back — no profile's status, no funding and no journal entry survives. The
sole-verifier case has to make the other verifiers inactive to *be* the sole-verifier
case; there is no other way to have exactly one. Doing it inside a transaction that is
always rolled back is what keeps that from being a change to anybody's identity, and the
third test is the assertion that it was. No production or seeded identity is modified,
and no test deletes a profile.

Savepoints are used around each attempted verification, because a raise aborts the
surrounding transaction and both cases go on reading the database after the refusal they
are about.

The JWT subject is set without `set role authenticated`, for the reason `asUserCommitted`
documents: the session resolves to a named profile, so every capability check and every
separation-of-duties raise inside the functions applies, while RLS does not turn a
fixture into a policy test. The policies have their own tests.

---

## 9B. The two local-only browser failures, and their root cause

The clean full browser regression on this container, run on `356d56c` with the working
tree untouched for its whole duration, finished **1,207 passed · 53 skipped · 2 failed**
in 25.4 minutes. Both failures passed on GitHub Actions in the same run order, and both
passed when their spec was run on its own. They had one cause between them, and it was
in the test harness rather than in the product.

### 9B.1 The failures

| # | Test | Symptom locally |
| --- | --- | --- |
| 547 | `phase5-capital.write.spec.ts:336` — "8 — borrowed money carrying interest, entered as a percentage" | `getByText(/For example 12, or 12\.5/i)` never visible; 10.6 s |
| 302 | `cash-sufficiency.write.spec.ts:622` — "an investigation is opened, and it posts nothing at all" | the poll for the deposit row returned `0` for 30 s |

A third instance appeared in the *verification* run of the fix, on 5 December 2026, in a
spec that had not been touched: `capital.write.spec.ts:188` — "borrowed money carrying
interest is accepted, and keeps its rate" — timed out after the full sixty seconds
waiting for `input[name="interestRateBps"]`, with the kind still reading "The owner's own
money" in its snapshot. It is the same fault in the hotfix suite, and it is why the fix
below is not a list of call sites (§9B.4).

The failure snapshot of 547 is what gave it away. Every field the test had typed was
present — amount `8000000`, funder `Centenary Bank`, the two accounts, the date, the
reference `CBA/LOAN/MXA6PEB9` — and the *first* field it had set, "What kind of money is
this", still read **"The owner's own money"**. The page was not broken, not erroring, not
missing accounts: it had simply never been told that this was a borrowing, so it rendered
no interest rate and no hint.

### 9B.2 Root cause — an interaction dispatched before React hydrated

Every form in this product is a controlled React form. `components/finance/capital-forms.tsx`
holds `values` in `useState` and renders `value={values.fundingKind}` with an `onChange`
that is the only thing able to move it. Until React has hydrated that tree, no handler is
attached: the markup on screen is the server's HTML, and an event dispatched into it
reaches nothing. So `page.selectOption('select[name="fundingKind"]', 'borrowing')` issued
in that window changes the DOM node, moves no state, and is then overwritten the moment
React renders — which the test's *next* keystroke causes.

`cash-sufficiency.write.spec.ts:622` is the same fault one screen over.
`bank-deposit-register.tsx` holds `fromAccountId` as controlled state defaulting to `''`,
and `recordDeposit()` selected the source account as its first act after navigating. The
selection was lost, the form was submitted with no source account, the server correctly
refused to write a deposit, and the test then waited thirty seconds for a row that was
never going to exist. The "Expected 1, Received 0" in its error context is the server
being right.

This also explains, exactly, why the two of them behaved as they did:

- **They passed on CI and alone, and failed in the full local suite.** It is a race. On
  an unloaded machine hydration finishes before Playwright's first interaction; after
  twenty-five minutes of a browser suite in this container, it does not. Nothing about
  the ordering mattered beyond the load the earlier tests had put on the box.
- **They failed in places unrelated to the lost field.** The lost selection is silent.
  The assertion that fails is whatever first depends on it, ten lines or one HTTP request
  later.

### 9B.3 Reproduced deliberately

Guessing was not acceptable for a certification, so the race was made to happen on
demand. A throwaway Playwright script navigated to `/finance/capital` with the
renderer's CPU throttled through the DevTools protocol
(`Emulation.setCPUThrottlingRate`), then did precisely what the Phase 5 test does:

| Throttling | Hydrated when the test first touched the page | Kind after the selection | Interest hint |
| --- | --- | --- | --- |
| 8× , no gate, run 1 | **no** | `equity` | **absent** |
| 8× , no gate, run 2 | **no** | `equity` | **absent** |
| 8× , no gate, run 3 | **no** | `equity` | **absent** |
| 8× , gated | no | `borrowing` | **present** |

Three runs out of three, byte for byte the observed failure — the default kind kept, the
hint missing — and the gate fixes it under the same throttling. That is the diagnosis
demonstrated rather than argued.

### 9B.4 The correction

Two halves, both in `tests/e2e/specs/fixtures.ts`.

**`awaitHydration(page)`** waits until React has hydrated the document. It asks React
rather than waiting a fixed time: React attaches a `__reactFiber$…` property to each host
node it owns as it hydrates, so that key on `<body>` **is** hydration rather than a proxy
for it. Measured cost on an unthrottled page: **46–114 ms**; under throttling, 290 ms at
4×, 802 ms at 8×, 1,432 ms at 12×. On a page React has already hydrated it answers on its
first evaluation, so what it costs is the hydration it waits for and nothing else — time
the test was previously spending on losing a race.

**The `page` fixture now gates every navigation.** `test` is `base.extend` with one
addition: `page.goto` is wrapped so that it waits for hydration before returning. Every
spec in the suite that takes the standard `page` fixture is covered without a line of
change — 514 navigations across the suite, and `real-auth.release.spec.ts` is the only
spec that takes `test` from Playwright directly rather than from `fixtures.ts`.

That shape was chosen because of the third failure. The race was diagnosed from two
tests, fixed at those two call sites, and the very next full run produced a third in a
third spec. Fixing reported call sites one at a time is not a fix; it is a queue. The
wrapper also leaves every other fixture option a spec sets — `storageState`, the
viewport, the device — untouched, which replacing the `page` fixture wholesale would not.

**What the fixture cannot reach** is a page a spec builds itself with
`browser.newContext()`, because such a page never passes through the fixture. For those
there is **`visit(page, path)`**, which navigates and then waits. The two specs that
failed use it at every navigation — 24 call sites in `phase5-capital.write.spec.ts`, 11
in `cash-sufficiency.write.spec.ts` — which covers both their fixture pages and the
Secretary, Manager and Owner pages they open for themselves. Where both apply, the second
wait is one evaluation against an already-hydrated page.

It is an implementation detail of React, so a failure to find the key is deliberately
**not** a test failure. The gate gives up quietly after fifteen seconds and the test
proceeds exactly as it did before the helper existed. A React upgrade that renames the key
therefore leaves these tests as racy as they were before this round — a regression of the
fix, caught by §9B.5 — rather than turning twelve hundred tests red for a reason no
assertion names.

**No assertion was weakened, relaxed, skipped or retried.** `retries` stays `0`, which
`playwright.config.ts` justifies with "a flake here is a defect": the defect was found and
removed rather than retried away. Every test asserts exactly what it asserted before; it
is now allowed to begin.

### 9B.5 The regression coverage added

`tests/e2e/specs/hydration-gate.spec.ts` — two tests, desktop only, writing nothing.

Both throttle the renderer 8× through the DevTools protocol, which loses the race on
purpose, then assert that the first interaction after a navigation survives: the
interest-rate hint, the rate input and the select's own value, with a second edit in
between to force the React render that would otherwise hide the loss. One navigates with
`visit`, the other with a plain `page.goto` — so the suite holds a proof of each half of
§9B.4. Verified both ways:

| State of the gate | Result |
| --- | --- |
| present | **2 passed (10.9 s, including the setup project)** |
| disabled, by making `awaitHydration` return immediately | **2 failed** — the exact failures of tests 547 and 292 |

`capital.write.spec.ts` was then re-run in full against the fixture gate: **13 passed**,
including `:188`, which had just failed on the sixty-second timeout.

They assert the fix and not the defect, on purpose: a test that navigated without the gate
and asserted the selection was lost would go red the day the race stops existing. The
control is instead recorded as a test annotation, `hydratedOnArrival`, so a reader of any
future run can see whether the race was still live when it ran.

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
5. **A local run of one vitest project is not a local run of the database gate.**
   `npm run test:db` is eighteen `&&`-chained projects; `vitest run --project db` is one
   of them, and it is the one that holds 2,084 of the 2,741 tests. Reporting its total as
   "the database tests passed" is how `capital_voucher` reached CI unclassified (§9.3).
   Nothing in the tooling reports the shortfall: a single project prints a clean summary
   and exits 0. **Any claim that the database tests pass locally must come from
   `npm run test:db`, and the figure quoted must be the sum of all eighteen summaries.**
   The new unit guard (§9.5) removes this particular drift from the consequences, but not
   the general hazard.
6. **Scenario 15's dead-end branch is not exercised by the browser gate**, because the
   full regression always creates a second `owner_admin` before it. Its *wording* is
   therefore proved only by a run of the Phase 5 specs alone (§8), which is a local run
   and not a gate. The rule itself is proved in both staffing situations by the database
   suite (§9A.2) and by CHECK constraint. Recorded rather than papered over: a future
   change to that warning's text could pass all four gates. The remedy, if the client
   wants the wording gated, is a seeded business with exactly one verifier in a project of
   its own — **not** attempted here, because it means a second seed and a second stack.
7. **A page a spec builds itself is not gated unless the spec says so.** The `page`
   fixture gates every navigation it owns (§9B.4), which is most of the suite. A page made
   with `browser.newContext()` never passes through that fixture, so it is gated only
   where the spec calls `visit`. `cash-sufficiency.write.spec.ts` and
   `phase5-capital.write.spec.ts` do; roughly a dozen other specs open their own contexts
   and still navigate with `page.goto` on them. They were left alone deliberately — most
   are Track A's, and the change could not have been validated here except by taking a
   twenty-five-minute suite on trust — but the exposure is real and the remedy is one
   line per call site. The symptom to recognise is in §9B.2: a field that was set and
   then wasn't, failing somewhere downstream.
8. **The hydration gate depends on a React implementation detail.** `__reactFiber$…` is
   not public API. The gate is written to fail open — if the key ever disappears it waits
   fifteen seconds, gives up silently and the tests run as they did before — so a React
   upgrade cannot redden the suite through this helper. What it *can* do is quietly
   restore the raciness. `hydration-gate.spec.ts` is the alarm: it is the one test that
   goes red if the gate stops working, and its `hydratedOnArrival` annotation reports
   whether the race was still live on each run.

---

## 11. Final results

**Branch** `polytos-finance-agency`
**Final code commit** `571d87e` — the last commit touching code, tests or migrations
**Final commit** the documentation commit that follows it, on which the four gates are run
again
**Verdict** **PASS** — §11.3

### 11.1 Local results, on this container

PostgreSQL 16 (`/usr/lib/postgresql/16/bin`), throwaway cluster on port 5433 built from
zero by `npm run db:local:setup` — every migration applied in filename order, including
both Track B migrations.

| Suite | Command | Result |
| --- | --- | --- |
| Unit and integration | `npm run test:run` | **2,929 passed, 6 skipped (2,935)** — 99 files passed, 1 skipped |
| Database gate, all eighteen projects | `npm run test:db` | **2,744 passed, 0 failed** |
| └ `clean-slate`, the project that failed CI | `vitest run --project clean-slate` | **37 passed (37)** — was 13 failed, 24 passed |
| └ `capital-funding`, with the new determinism tests | `vitest run --project capital-funding` | **50 passed (50)** — was 47 |
| Database security gate | `npm run check:security` | **PASS** — "No unreviewed privileged exposure" |
| Type check | `npm run typecheck` | **PASS** — clean |
| Lint | `npm run lint` | **PASS** — clean |
| Format | `npm run format:check` | **PASS** — all matched files use Prettier style |
| Financial arithmetic audit | `npm run audit:money` | **PASS** — 293 financial files scanned, no hazard; all five engines reach only integer/BigInt money helpers; 6 acknowledged non-money exemptions each verified present; scanner verified against a positive control |
| Secret scan, source and full history | the gate's own `git log -p --all` grep | **PASS** — no committed secrets found |
| Dependency audit, production | `npm audit --omit=dev --audit-level=high` | **PASS** — 0 vulnerabilities |
| Dependency audit, full tree | `npx tsx scripts/audit-gate.ts` | **PASS** — threshold high, **no exceptions in use** |
| Upgrade and existing-borrower demo integration | `node scripts/verify-membership-upgrade.mjs` | **PASS** — 99 existing migrations, a seeded book, then 146 new migrations; all 28 financial figures identical; 22 membership/savings/member-loan/benefit/meeting tables present and empty; 2100 Member Savings zero. Six existing borrowers enrolled, non-members retained, loan book untouched, full financial fixed point on runs 2 and 3, liability reconciled. 26 existing financial/identity tables verified. |
| Financial reconciliation certification | `bash scripts/certify-financial-book.sh` | **PASS** — 41 identities: **39 pass, 2 explained, 0 vacuous, 0 fail.** `certified: true`. Detail in §11.5. |

The 2,929 figure is 4 higher than the 2,925 CI measured on `ece550f`: the four tests in
`tests/unit/clean-slate-coverage.test.ts`. The database figure is 3 higher than the
chain's 2,741 on `ece550f` — the three determinism tests in §9A.2 — plus the 13 that now
pass instead of failing.

**A correction to the round's earlier figures.** The report for `ece550f` said "2,931
unit and integration tests passed" and "2,084 database tests passed locally". Neither is
what was measured. 2,931 is the *total* of the unit/integration run, of which 2,925
passed and 6 were skipped; and 2,084 is the first of eighteen database projects, not the
database gate (§9.3). The figures in this table are the ones the commands print.

### 11.2 Tests skipped or unavailable locally, and where they were verified

| Suite | Why not here | Where it is verified |
| --- | --- | --- |
| **Security release rehearsal** — PostgreSQL 17 and a pinned real GoTrue Auth server | This container has PostgreSQL **16** only. The job installs 17 from `apt.postgresql.org` and downloads a pinned Auth binary. | **GitHub CI gate 4.** Passed on `ece550f` (14 tests) and on the final commit — see §11.3. Per the client's instruction the local harness was **not** refactored to accommodate this container. |
| **6 skipped unit/integration tests** | Skipped by their own guards, unchanged by this round and identical to CI's 6. | Same 6 skipped on CI. |
| `tests/db/*` when `DATABASE_URL` is unset | Every database file guards with `describeDb = hasDatabase ? describe : describe.skip`. `DATABASE_URL` was set for every run above, so **none were skipped**. | — |

**The full browser regression, locally.** Run twice on 5 December 2026, each time on a
freshly built and freshly seeded `stack.sh up`, with the working tree untouched for the
whole of each run.

| Run | Commit | Result |
| --- | --- | --- |
| 1 | `356d56c` | 1,207 passed · 53 skipped · **2 failed** — `phase5-capital.write.spec.ts:336` and `cash-sufficiency.write.spec.ts:622`, both diagnosed in §9B |
| 2 | the §9B fix, before the fixture gate | 1,209 passed · 54 skipped · **1 failed** — both of run 1's failures fixed; `capital.write.spec.ts:188` surfaced the same fault in a third spec |
| 3 | targeted, after the fixture gate | `capital.write.spec.ts` **13 passed** including `:188`; `hydration-gate.spec.ts` **2 passed**; both red with the gate disabled |

A third full local run was not taken: the fixture gate's effect is proved by
`hydration-gate.spec.ts`, which reproduces the race on demand and is in the browser gate
itself, and the full suite on the final commit is run by **GitHub CI gate 3** (§11.3).
A local full run cannot prove the fix in any case — the race only loses on a loaded
machine, which is why CI never saw it.

The Phase 5 specs on their own are recorded in §8: **35 passed (35)**, taking the dead-end
branch of scenario 15.

### 11.3 GitHub Actions — the four gates

**All four gates are green. CI run 47508392922, commit `571d87e`** — the last commit
touching code, tests or migrations:

| Gate | Result |
| --- | --- |
| checks, unit/integration, build | **PASS** — 2,929 passed, 6 skipped (2,935), 99 files passed / 1 skipped; typecheck, lint, format, money arithmetic audit, secret scan, dependency audits, production build and bundle assertions all green |
| database (real PostgreSQL) | **PASS** — all eighteen projects, **2,744 passed**; security gate "No unreviewed privileged exposure"; "Upgrade verified: 99 existing migrations, a seeded book, then 146 new migrations. Every one of 28 financial figures is identical"; "41 identities checked: **39 pass, 2 explained, 0 vacuous, 0 fail**" |
| browser E2E (production build, fresh seed) | **PASS** — **1,211 passed, 55 skipped (1,266)** in 27.2 m. Includes the 29 Phase 5 tests, both new hydration-gate tests, and `phase5-capital.write.spec.ts:337` — the test that failed locally — in 2.4 s |
| security release rehearsal (PostgreSQL 17, real Auth) | **PASS** — 14 passed (1.4 m) |

The database and unit/integration figures are **identical to the local run** in §11.1,
project for project.

**The three runs of this round, and what each settles.**

| Run | Commit | Outcome |
| --- | --- | --- |
| 47298059753 | `ece550f` | the failure this round was called to fix: database gate **FAIL**, 13 tests, one unclassified counter (§9) |
| 47501623635 | `356d56c` | all four gates **PASS** — the clean-slate fix and the determinism tests |
| **47508392922** | **`571d87e`** | all four gates **PASS** — the hydration gate of §9B |

Run 47500858243 on `c92e7d6` is **not** evidence of anything: its browser job was
`cancelled`, superseded by the push of `356d56c` a few minutes later. An earlier draft of
this section cited it, which was wrong, and it is corrected here.

Two runs are involved by necessity: a commit's gates cannot report their own result into
that same commit. Run 47508392922 covers every change to code, tests and migrations. The
branch's last commit changes **documentation only** — no code, test, migration or
configuration — and the four gates are run on it as well. Its run id and conclusion are
reported to the client with this document rather than written into the file it would have
to describe, which cannot be done without a further commit that then has the same
problem.

### 11.4 Acceptance outcomes against the client's requirements

| Requirement | Outcome | Evidence |
| --- | --- | --- |
| 6 — initial and additional owner capital | **PASS** | Both are equity contributions crediting the 3000 series; no accounting distinction exists, so no column was added and the form's language covers both (§2). |
| 7 — borrowed capital distinguished from equity | **PASS** | `capital_funding_accounts_guard()`, a trigger. Scenarios 7 and 8. Borrowing credits a 2300-series liability and net worth does not change (§4). |
| 8 — no dead-end actions | **PASS** | D7 and D8 both fixed. The register withholds a control the separation of duties would refuse and says why; the form warns before a keystroke is spent. The one remaining dead end — reversal with a single Owner — is **explained rather than offered**, and the client's decision is recorded in §5. |
| 10 — no trade jargon | **PASS** | D5. The rate is asked for as a percentage and converted; basis points remain the storage unit only. |
| 13 — shared files | **PASS** | Seven shared files changed and one new file added, each the smallest change that would do, each recorded with its overlap risk and integration note (§7, §9A.1 and §9B.4). No unrelated refactoring; no other developer's implementation rewritten. |
| Decision A — cash evidenced without inventing a bank reference | **PASS** | §3. `internal_voucher`, `CV2600001` from the house counter, unique per voucher, description required, cash destination only. `capital_fundings_evidence_not_blank` **not weakened**; bank transfers, cheques, mobile money and cash deposits are exactly as strict as before. |
| Separation of duties on capital | **PASS** | Three CHECK constraints plus SD001 raises, now proved deterministically with one active verifier and with more than one (§9A.2). |
| Posting and reversal integrity | **PASS** | §11.5. |
| Unverified capital does not increase operating funds | **PASS** | Scenario 14, and `record_capital_funding()` writes no journal. |
| Capital never recognised as income | **PASS** | Every credit leg is equity (3000 series) or a liability (2300 series), by `capital_funding_accounts_guard()`. Asserted per posting in `tests/db/capital-funding.test.ts` (the debit matches `^1010`, the credit `^3`) and per line in browser scenario 2–5 (`expect(line.account_type).not.toBe('revenue')` on every leg). |

### 11.5 Financial posting and reversal verification

`bash scripts/certify-financial-book.sh`, run 5 December 2026 against a book this script
builds for itself (`lending_cert`) from zero — every migration, both Track B migrations
included, then the demonstration seed. It does not reuse `lending_test`, because the
verdict depends entirely on what is in the database: the membership-only book has no
loans, eleven loan identities would have no subject rows, and `--require-complete`
refuses to exit 0 while any identity is VACUOUS. There were **0 vacuous**.

**41 identities: 39 pass, 2 explained, 0 vacuous, 0 fail.** Matrix at
`work/financial-reconciliation.json` (committed).

The posting and reversal identities specifically:

| Identity | Result |
| --- | --- |
| every journal line, debits vs credits | **PASS** — equal |
| no single journal entry whose own legs disagree | **PASS** — every entry balances individually |
| no journal line without an entry / no entry without lines | **PASS** — 0 orphaned, 0 empty |
| the trial balance foots, and is the journal | **PASS** |
| every account total in `ledger_account_balances` is the journal sum | **PASS** — all accounts agree |
| every balance follows its account normal side | **PASS** — debit accounts net debit, credit accounts net credit |
| assets = liabilities + equity + income − expense | **PASS** |
| **every posted financial document carries a journal entry** | **PASS** — no posted document missing its journal |
| **every reversal stamp points at an entry that exists** | **PASS** — no dangling reversal stamp |
| **every reversal mirrors its original leg for leg** | **PASS** — 2 reversal pairs checked, 0 not mirrored |
| **no idempotency key was used twice** | **PASS** — unique within every table |
| every audit row names an actor | **PASS** — 709 rows, 0 with neither a profile nor a label |
| cash at hand / at bank / total liquidity agree with the GL (BR2601) | **PASS** — four identities |
| no cash account holds a negative available balance | **PASS** |
| the savings sub-ledger is the 2100 Member Savings liability | **PASS** |
| business time zone | **PASS** — `business_timezone()` = Africa/Kampala |

**The two EXPLAINED identities, and why they are not discrepancies.** Both are
composition differences between a *document* table and an *account type*, and both
predate Phase 5:

1. *posted expenses are the expense accounts* — `sum(expenses.amount) where status =
   'posted'` is 0; `sum(GL expense balances)` is 20,000. The expense GL accounts also
   carry benefit payouts and meeting-fine write-offs, which are not rows in `expenses`.
   The difference is exactly those non-expense-document postings. Verified by account
   type rather than by document, which passes.
2. *other income is within the income accounts* — `sum(other_income.amount) where status
   = 'posted'` is 0; `sum(GL income balances)` is 666,238. The income GL accounts also
   carry loan interest and penalties, which are not rows in `other_income`. The
   difference is exactly interest and penalty income.

Neither involves capital. That **no capital journal touches a 4000-series revenue
account** is guaranteed structurally by the credit leg — `capital_funding_accounts_guard()`
admits only a postable 3000-series equity account for an equity contribution and only a
postable 2300-series liability for a borrowing — and is asserted directly by
`tests/db/capital-funding.test.ts` and by browser scenario 2–5, which checks
`account_type` on every leg of the posted entry. It is **not** one of the 41
reconciliation identities; those check the book as a whole rather than one document
type.

**Reversal, end to end, in the browser.** Scenario 18 drives a real reversal through the
screen: the officer who verified an entry is refused
(`capital_fundings_reverser_not_verifier`, and the control is withheld with the reason
written out — `18a-reversal-withheld-from-verifier`), a different authorised officer
posts the contra (`18b-authorised-reversal-posted`), and both sides of the trial balance
grow by the amount while cash and equity net back to where they were
(`18c-register-after-reversal`). A reversal **adds** an entry; it never removes one.


### 11.6 What is not done, and what Phase 6 inherits

- §10 items 1–4, carried forward unchanged: `optionalField`'s lost message (shared,
  pre-existing, needs a coordinated fix after the tracks merge); reversal of posted
  capital unreachable with one Owner, which is a **decision the client owes** and not a
  defect (§5); D8's class of PostgREST embedding fault being invisible to every
  non-browser test; and the write specs being desktop-only by design.
- §10 items 5–8, added this round: a local run of one vitest project is not a local run
  of the database gate; scenario 15's dead-end wording is not covered by any gate; the
  rest of the browser suite still navigates with bare `page.goto` and carries the
  hydration race §9B removed from two specs; and the gate that removed it reads a React
  implementation detail, which `hydration-gate.spec.ts` exists to police.
- **Phases 6 and 7 are read and not started.** `FINANCE-AGENCY-HANDOVER.md` §5 records
  what they require and the one architectural constraint that fixes their order.
- Nothing is merged to `polytos-integration` or `main`. Production Supabase project
  `lbmgfummtfqivjrjdcbx` has not been contacted. Nothing is deployed.
- Track B's reserved migration range `20261204120000`–`20261204235959` holds two
  migrations, `20261204120000` and `20261204130000`. Track A's range
  `20261204010000`–`20261204095959` is untouched.

# POLYTOS — Track B Handover: Capital, Financial Setup, Agency, Mobile Money, Providers

**Repository** JTREVORM/lending-manager
**Track** B (Claude 2). Track A (Claude 1) owns `polytos-customer-lending` and
`polytos-integration`; neither is touched from here.
**Branch** `polytos-finance-agency`
**Starting commit** `3751574f9206748198d7225118a867573fcf787d` — the commit on
`ccr-128be40c-1h8ogb` whose four GitHub Actions gates were green. Not `main`.
**Assigned phases** 5 (capital and opening financial setup), 6 (agency restructuring),
7 (dynamic providers and service configuration).
**Reserved migration range** `20261204120000` – `20261204235959`. Track A holds
`20261204010000` – `20261204095959`; nothing is written into it from here.
**Last updated** 7 December 2026

---

## 0. What this document is

The continuously maintained Track B record. It carries the branch, the commits, the
migrations, the shared-file changes and the open questions for Phases 5–7, so another
Claude account can resume this track from the repository alone.

Per-phase acceptance detail lives in the phase reports beside it
(`PHASE-5-HANDOVER.md` first). The consolidated programme documents —
`MASTER-ROADMAP.md`, `PROGRESS-TRACKER.md`, `SESSION-HANDOVER.md`, `DECISION-LOG.md`,
`ACCEPTANCE-TEST-MATRIX.md` — are **Track A's to combine**. Nothing here rewrites them.

---

## 1. Authorized scope right now

**Phase 7, and nothing beyond it.** Phase 5 is complete, verified and approved. Phase 6
is delivered and accepted — the phase report is `PHASE-6-HANDOVER.md`, the architecture
inspection that preceded it is `PHASE-6-ARCHITECTURE.md`, and its forty-four browser
scenarios are in `ACCEPTANCE-TEST-MATRIX.md` §1B.

**Phase 7 — dynamic providers and services — is authorized and is built.** The
authorization is "Track B Phase 6 Acceptance and Phase 7 Authorization", sixteen sections;
the phase report, including all thirty-two §11 acceptance scenarios and the complete §4
hardcoding audit, is `PHASE-7-HANDOVER.md`. Its §16 ends "Complete Phase 7 only. Report
PASS, PARTIAL or FAIL and stop for my approval before integration", so nothing is merged
into `polytos-integration` or `main` and nothing is deployed. Phase 8 settings work is
Track A's and approved; §12 makes it read-only from here.

---

## 2. Phase 5 audit — 4 December 2026

The audit was run against the branch at its starting commit, on an isolated Track B
PostgreSQL cluster built from zero (243 migrations, clean).

### 2.1 The hotfix is present and intact

`CAPITAL-AND-FORM-VALIDATION-HOTFIX.md` describes eight defects (F1–F8). All of its
artefacts are in this branch and none of them is rebuilt here:

| Artefact | State |
| --- | --- |
| `components/ui/form-values.ts` (`useFormValues`) | Present |
| `isBlank()`, `basisPointsFromText()` in `lib/validation/common.ts` | Present |
| `describeFieldErrors()` in `lib/validation/validate.ts` | Present |
| `components/finance/capital-forms.tsx` — field errors, value retention, controlled selects | Present |
| `tests/e2e/specs/capital.write.spec.ts` — 7 browser regressions | Present |
| `tests/unit/form-serialisation.test.ts`, `tests/integration/form-blank-handling.test.ts` | Present |

F1, F2, F7 and F18 of specification §5.2 are therefore delivered. **The critical capital
registration defect is fixed and is not re-opened by this phase.**

### 2.2 What the capital workflow already does correctly

Recorded here so that nothing below is mistaken for a rebuild of working code.

- `public.capital_fundings` — one row per contribution, `funding_number` from
  `next_reference('capital_funding')`, `idempotency_key` unique, no-delete trigger.
- Equity credits a postable 3000-series equity account; a borrowing credits a postable
  2300-series liability. Enforced by `capital_funding_accounts_guard()`, a trigger, so
  no route can post capital into the wrong half of the balance sheet. **Borrowed capital
  cannot be posted as owner's equity.**
- The money must land in a branch-matched, postable `cash_at_hand` or `bank` account.
- Equity carries no interest and no repayment date — a CHECK, not just a function.
- **Recording posts nothing.** `record_capital_funding()` writes a document with status
  `submitted`. `verify_capital_funding()` writes the journal: debit the destination,
  credit equity or the borrowing. Two lines, through `post_journal()`. So unverified
  capital cannot increase available operating funds, and capital is never recognised as
  income — the credit leg is equity or liability, never a 4000-series revenue account.
- Maker-checker as CHECK constraints, not only as function logic:
  `verified_by <> recorded_by`, `rejected_by <> recorded_by`,
  `reversed_by <> verified_by`. `verify_capital_funding()` refuses the recorder with
  SQLSTATE `SD001` and a message naming the funding.
- Verification is idempotent: a verified funding returns its existing journal rather
  than posting a second one.
- Permissions: Manager holds `capital:view` + `capital:record`. Owner/Administrator
  holds those plus `capital:verify` + `capital:reverse`. Secretary/Treasurer holds
  **none**. This is already the practical one-Owner/one-Manager arrangement the client
  requires, and the Secretary already has no capital approval capability.
- RLS: `select` only, gated on `capital:view` and branch isolation. All writes go
  through SECURITY DEFINER RPCs.
- The dead-end warning asked for in requirement 8 is **written**:
  `countOtherCapitalVerifiers()` counts active staff other than the viewer who hold
  `capital:verify`, and the record form shows a warning plus a required acknowledgement
  when that count is zero. A Manager recording with one Owner present sees no warning,
  which is correct.

  **Correction, 4 December 2026.** The static audit read this as working. It was not: the
  count failed with PGRST201 on every render and the warning never appeared. See **D8**
  below. This is recorded as a correction rather than edited away, because the lesson is
  the method — a data function that degrades to "could not tell" cannot be audited by
  reading it, only by running it in a browser.

### 2.3 The exact remaining Phase 5 deficiencies

| # | Deficiency | Severity | Source |
| --- | --- | --- | --- |
| **D1** | A legitimate cash contribution cannot be recorded without inventing an external reference. `evidence_reference` is `not null` and `capital_fundings_evidence_not_blank` requires it non-blank for every evidence kind; `record_capital_funding()` refuses a blank one with a message naming "the bank slip, the transfer, the cheque"; the schema requires ≥2 characters; the form's hint asks for "the number on the slip, transfer or cheque". There is no voucher concept anywhere. | **Critical** | Decision A / F13 |
| **D2** | `components/finance/bank-deposit-register.tsx` — five actions receive `fieldErrors` and discard them, and the form keeps nothing after a refusal. | High | Decision B §5 items 1–5 |
| **D3** | `components/finance/receipt-confirmation.tsx` — the same, one action. | High | Decision B §5 item 6 |
| **D4** | `expense-form.tsx`, `income-form.tsx`, `reconciliation-form.tsx`, `transfer-form.tsx` hold their controls with `defaultValue`, so React 19 empties them when the Server Action settles. | High | Decision B §5b items 6–9 |
| **D5** | The capital form asks for an interest rate "in basis points: 1200 is 12%". Basis points is trade jargon, not language for the staff of a one-Owner lending business, and requirement 10 forbids exposing it. | Medium | Requirement 10 |
| **D6** | The evidence vocabulary (`bank_transfer`, `cash_deposit`, `cheque`, `mobile_money`, `other`) names no internal document, so even after D1 there would be nothing for an operator to choose. | Medium | Decision A |
| **D7** | *Found during Phase 5.* The capital register offered every officer every control, because `capital_funding_register` carried the officers' names and not their ids — the component said so in a comment of its own. With one Owner holding `capital:reverse`, every posted entry had been verified by the only person who could reverse it, so the "Reverse" button on a posted entry was certain to fail. A dead-end action, which requirement 8 forbids. | High | Requirement 8 |
| **D8** | *Found during Phase 5, by the browser suite, and by nothing else.* `countOtherCapitalVerifiers()` embedded `profiles!inner(...)` on `user_roles`, which holds two foreign keys to `profiles` (`profile_id` and `granted_by`). PostgREST refused the whole request with **PGRST201** on every render of the capital screen. The function returns `null` on error, `null` means "could not tell", and "could not tell" withholds the warning — so the dead-end warning recorded as working in §2.2 **never once appeared**. | High | Requirement 8 |

**Not a deficiency, recorded so it is not "fixed" twice:** requirement 6 names *initial
owner capital* and *additional owner contributions* separately. Both are equity
contributions crediting the 3000 series, and they differ in narrative only — there is no
accounting consequence to distinguish. No column is added for it; the form's language is
made to cover both. See `PHASE-5-HANDOVER.md`.

---

## 3. Migrations written by Track B

| Version | File | Purpose | Phase | Status |
| --- | --- | --- | --- | --- |
| `20261204120000` | `capital_cash_vouchers.sql` | Decision A. Admits `internal_voucher` to the evidence vocabulary (forward-only `drop constraint` + `add constraint`); adds the `capital_voucher` reference scope so `next_reference()` issues `CV2600001`; adds a partial unique index on a voucher's reference and a CHECK requiring its description; `create or replace` of `capital_funding_accounts_guard()` to refuse a bank destination for a voucher; `create or replace` of `record_capital_funding()` with its **12-parameter signature unchanged**. Does **not** weaken `capital_fundings_evidence_not_blank`. | 5 | Applied, fresh + upgrade verified |
| `20261204130000` | `capital_register_names_its_officers.sql` | D7. `create or replace` of the `capital_funding_register` view, adding `recorded_by`, `verified_by`, `rejected_by`, `reversed_by` — profile ids already on the table — so the screen can withhold an action the separation of duties would refuse instead of offering a button that always fails. Same name, same `security_invoker`, same grants, every existing column in place. | 5 | Applied, fresh + upgrade verified |

| `20261204140000` | `agency_provider_registration_capability.sql` | Decision D4. Adds the capability `agency:provider_registration` and grants it to `manager` and `owner_admin`; `create or replace` of `register_agency_provider()` and `revise_agency_provider_terms()` so their authorisation clause admits it **as well as** `agency:providers`, so nobody who may call them today loses the right. Grants nothing else: the float facility, provider activation, deactivation and `set_agency_service_limit` still require `agency:providers`, which stays the Owner's. Closing assertions check the grant arrived, that the Manager did **not** gain `agency:providers`, that the four approval and activation functions still require it, and that `approve_agency_provider_terms()` still raises SD001 on its own registrant. | 6 | Applied, fresh + upgrade verified |
| `20261204150000` | `agency_report_views_provider_category.sql` | §6/§9. `create or replace` of six provider-scoped report views — `agency_commission_report`, `agency_payables_report`, `agency_float_statement_register`, `agency_commission_settlement_register`, `agency_payable_settlement_register`, `agency_variance_report` — adding `provider_category` as a trailing column so a module's reports can exclude the other module in the database rather than on the screen. `security_invoker` restated on all six; the two aggregates' `GROUP BY` extended; the variance report's cash half carries `null::text`. Closing assertions require the column on all six, `security_invoker` on all six, no `anon` grant, and **no** category column on the three cross-module cash registers. | 6 | Applied, fresh + upgrade verified |

| `20261204160000` | `agency_provider_category_registry.sql` | Phase 7, F16. `agency_provider_categories` and `agency_provider_category_revisions`, the accounting guard, the RESTRICT foreign key from `agency_service_providers`, and the two category functions rewritten as table reads. `agency_module` is `not null` over exactly the two modules §3 names, so a category's module is an assignment rather than a rule. | 7 | Applies clean from empty; §14's fresh-install and forward-only upgrade runs are in `PHASE-7-HANDOVER.md` §10 |
| `20261204170000` | `payment_channel_registry.sql` | Phase 7, F17. `cash_account_kinds`, `payment_channels`, `finance_low_balance_thresholds`, `payment_registry_revisions`; six foreign keys replacing five payment-method CHECKs and the cash-kind CHECK; five reference-shape triggers replacing seven CHECKs; nine functions rewritten as table reads; seven `finance:settings` write functions; three `security_invoker` register views. Ends in a `prosrc` audit that fails the migration if any live function still names one of the four codes. | 7 | Applies clean from empty; §14's fresh-install and forward-only upgrade runs are in `PHASE-7-HANDOVER.md` §10 |
| `20261204180000` | `dynamic_cash_and_collection_views.sql` | Phase 7, §10. `branch_cash_position` as a row per cash kind, the per-branch total moved to `branch_liquidity`, `dashboard_collection_by_method`, and `dashboard_collection_summary` without its four per-channel columns. Decision D9. | 7 | Applies clean from empty; §14's fresh-install and forward-only upgrade runs are in `PHASE-7-HANDOVER.md` §10 |
| `20261204190000` | `retired_channel_refuses_new_payments.sql` | Phase 7, §11.21 for a channel. A retired payment channel refuses a new payment at the five tables that cite it, while every historical row keeps its code and stays reportable. Found in a browser, not by a test. | 7 | Applies clean from empty; §14's fresh-install and forward-only upgrade runs are in `PHASE-7-HANDOVER.md` §10 |
| `20261204200000` | `agency_service_registry.sql` | Phase 7, §5 and §8. `agency_provider_services` and its revision history, with `register` / `revise` / `retire` as `agency:providers` functions: a provider's transaction types become rows the Owner writes, carrying required fields, ceilings and charges, and a retired service refuses a new transaction while its posted ones stand. Closes the finding that `agency_transaction_types` had no write path anywhere in the application. | 7 | Applies clean from empty; §14's fresh-install and forward-only upgrade runs are in `PHASE-7-HANDOVER.md` §10 |
| `20261204210000` | `agency_provider_rename.sql` | Phase 7, §8 and §11.20. `rename_agency_provider` — the name, and nothing else. Decision D10. Ends in an assertion block that fails the migration if the function is ever edited to assign `code`, `category`, `float_model`, `commission_rate_bps` or `is_active`. | 7 | Applies clean from empty; §14's fresh-install and forward-only upgrade runs are in `PHASE-7-HANDOVER.md` §10 |
| `20261204220000` | `restore_bank_transfer_label.sql` | Phase 7, §11.15. One `update`: the bank payment channel's display name back to `Bank Transfer`, the spelling every screen had carried since Phase 4. F17 reseeded it as `Bank transfer`, and once the register is the single source of the label the register is what was wrong. Found by `payment.write`, in a browser. | 7 | Applies clean from empty; §14's fresh-install and forward-only upgrade runs are in `PHASE-7-HANDOVER.md` §10 |

**Objects modified:** `public.capital_fundings` (two CHECK constraints replaced, one
added, one partial unique index added), `public.reference_formats` (one row),
`public.capital_funding_accounts_guard()`, `public.record_capital_funding(...)`,
`public.capital_funding_register`; and for Phase 6: `public.permissions` and
`public.role_permissions` (one capability, two grants),
`public.register_agency_provider(...)`, `public.revise_agency_provider_terms(...)`, and
the six report views named above. No historical migration was modified.

**Dependencies:** both depend on `20261121000400_capital_funding.sql`;
`20261204120000` also on `20261010000100_branches_and_ledger.sql` for
`reference_formats` and `next_reference`. Apply in version order — both touch
`capital_fundings`.

**Phase 6 dependencies:** `20261204140000` depends on
`20261121000200_agency_provider_registration.sql` (the functions it replaces and the
SD001 rule it asserts) and on the permissions tables; `20261204150000` depends on the
Phase 4C/4E view definitions it replaces. Apply in version order.

**Paths verified:** fresh install from zero on `lending_trackb_test`, clean; upgrade from
the development baseline on `lending_trackb`, clean. Both Phase 6 migrations were applied
the same two ways, and the whole database suite — 18 projects — passes against the
result.
`config/database-security-baseline.json` is unchanged, because
`record_capital_funding`'s signature did not move;
`scripts/check-database-security.mjs` reports "No unreviewed privileged exposure".


---

## 4. Shared files changed by Track B

Shared with Track A per the client's §13. Each entry records the path, the reason, the
functions touched, the overlap risk and what integration needs.

| File | Reason | Functions / definitions | Overlap with Track A | Integration note |
| --- | --- | --- | --- | --- |
| `lib/validation/common.ts` | D5 needs a reader for a rate typed as a percentage. `basisPointsFromText` deliberately refuses `12.5` — its own comment explains that such input is "somebody thinking in percent" — so the fix was to change the question the form asks, not that function. | **Added** `percentageRateFromText`. Nothing existing was touched, `optionalField` included. | Low — additive only | None. Track A may use it or ignore it. |
| `types/database.types.ts` | The generated types must match the view `20261204130000` replaces. | Four nullable `string` fields added to `capital_funding_register.Row`. Nothing else in the file moved. | Low — one view's `Row` block, additive | If Track A regenerates from a database carrying both tracks' migrations, the regenerated file already holds these. |
| `playwright.config.ts` | Phase 5 §6 requires the capital workflow at three widths, and the `tablet` project runs a named list rather than the whole suite. | One alternative, `phase5-capital`, added to the `tablet` project's `testMatch` regex. | Low — one regex, one token | Both tracks adding a spec to this list conflicts textually. The resolution is to keep both alternatives. |
| `tests/e2e/harness/fixtures.json` | **Deliberately not committed.** `tests/e2e/harness/seed.mjs` regenerates it on every seed, so committing a local run's copy would be a gratuitous conflict with Track A over a generated file. | — | None | Left as the generator writes it. |
| `scripts/lib/clean-slate.mjs` | Decision A adds the `capital_voucher` reference scope, and this file refuses to empty a database holding a counter neither of its two lists names. Leaving it unclassified failed the GitHub database gate (§4a). | **Added** `'capital_voucher'` to `RESET_SEQUENCES`, with the reason. `PRESERVE_SEQUENCES`, `TRUNCATE_TABLES`, `PRESERVE_WHOLE`, `PRESERVE_PARTIAL` and `classifySequences()` are untouched. | Low — one array entry | **Any migration either track writes that adds a reference scope must classify it here.** The scope is reset if the table it numbers is emptied by the clean slate, preserved if that table survives. `tests/unit/clean-slate-coverage.test.ts` now fails in the fast gate, by name, if a scope in `REFERENCE_SCOPES` is classified nowhere. |
| `tests/e2e/specs/forced-password-api.spec.ts` | The PostgREST port was hardcoded to `3001`, so the spec could only run against the default stack. Each Polytos track requires an isolated stack; on one, all six tests failed with `ECONNREFUSED` and reported a security boundary as broken when it was simply listening on another port. | **Changed** one expression: `const api` now reads `process.env.E2E_POSTGREST_PORT ?? '3001'`. Nothing else in the file moved; no assertion, account or boundary changed. | Low — one line | The variable is the harness's existing convention: `tests/e2e/harness/stack.sh` exports it (line 197) and `tests/e2e/harness/shim.mjs` reads it (line 50). This spec was the only direct PostgREST consumer that did not. **Default unchanged at `3001`, so CI behaves exactly as before** — the CI browser gate passed with and without this change. Any further spec that talks to PostgREST directly should read the same variable rather than a literal. A textual conflict with Track A is possible; keep the environment-aware form. |
| `tests/e2e/specs/fixtures.ts` | Every form in this product is a controlled React form, and the browser suite interacts the instant a navigation returns. An interaction dispatched before React hydrates reaches no handler and is then undone by React's first render — silently. Two tests lost that race in the local full regression of 5 December 2026. | **Added** `awaitHydration(page)` and `visit(page, path)`, and **extended** the exported `test` so the `page` fixture's `goto` waits for hydration. Nothing else touched. | Low — additive, plus one wrapper around `page.goto` | **Track A's specs gain the fix without changing.** Only a page a spec opens itself with `browser.newContext()` is left out; `visit` covers those, one line per call site, no coordination needed. |
| `tests/e2e/specs/cash-sufficiency.write.spec.ts` | One of those two failures was here: `recordDeposit()` lost `fromAccountId` to the race, submitted a deposit with no source account, and waited thirty seconds for a row the server had rightly refused to write. | **Changed** 11 navigations to `visit(page, path)`, plus the import. No assertion, timeout, selector or boundary changed. | Low — mechanical, 11 lines | Keep the `visit` form on conflict. A `goto` returning from a merge is not broken, only racy again. |
| `tests/e2e/specs/hydration-gate.spec.ts` | **New file.** The regression guard: it throttles the renderer 8× through the DevTools protocol so the race happens on demand, then asserts the first interaction survives — once after `visit`, once after a plain `page.goto`. Verified red with the gate disabled. | Two tests, desktop only, writing nothing — one per half of the fix. | None — new file | None. |

### Phase 6's shared files

| File | Reason | Functions / definitions | Overlap with Track A | Integration note |
| --- | --- | --- | --- | --- |
| `components/layout/nav-items.ts` | §6.1 **is** a change to the rail: two groups of three in place of three groups, twelve loose Agent Banking entries and nine forbidden "Consolidated Agency Reports" entries. | The agency branch is replaced by the two modules declared in `lib/agency/modules.ts`. The per-provider and per-line sub-branches, and the two database reads they ran on every authenticated page, are gone. Every other module's entries are untouched. | **Medium — this is the file both tracks' navigation lives in.** Only the agency branch moved. | On conflict, keep both sides: Track A's module entries and the agency branch from here. The agency entries are generated from `lib/agency/modules.ts`, so the merge resolution is one import plus one spread. |
| `components/layout/primary-nav.tsx`, `components/layout/app-shell.tsx` | They threaded the per-provider agency branches through the shell; there is nothing to thread now. | The agency-specific props and the `lib/data/agency-nav.ts` read are removed. `lib/data/agency-nav.ts` is **deleted**. | Low — the removed props were agency-only | None. |
| `lib/permissions/permissions.ts` | Decision D4 needs a capability. | **Added** `agency:provider_registration` and its two grants. Nothing existing moved; `agency:providers` keeps every grant it had. | Low — additive | `tests/db/permissions.test.ts` holds this file identical to `public.role_permissions`, so the migration and this file must land together. |
| `lib/auth/routing.ts`, `lib/auth/guard.ts` | The provider screens must admit the new capability, or D4 grants a right to a screen that still refuses. | The provider route accepts `agency:provider_registration` or `agency:providers`. No guard's refusal destination changed. | Low | None. |
| `lib/supabase/proxy.ts` | The module's section list must mark the screen being read without shipping JavaScript — the browser bundle budget refused the Client Component at 737 KB against a 736 KB cap. | **Added** `SEARCH_HEADER` (`x-lending-search`) and one `requestHeaders.set` beside the pathname header that was already set. Display only: `tests/integration/agency-navigation.test.tsx` asserts `lib/auth/guard.ts` and `lib/auth/context.ts` never read it. | Low — additive, one header | Keep both headers on conflict. A guard that started reading this header would be an authorization input taken from a display convenience. |
| `playwright.config.ts` | §6 asks for the Phase 6 scenarios at three widths, and the `tablet` project runs a named list. | One more alternative, `phase6-agency`, in the `tablet` project's `testMatch`. The regex still ends `\.spec\.ts$`, so the write half stays desktop-only. | Low — one token | Same as Phase 5's entry: keep every alternative. |
| `components/agency/filter-chips.tsx` | Track B's own file, recorded here because the change is visible on screens outside the agency module that use the same chips. §6.1 folds twenty-one destinations into a section list, and that list *is* these chips, so on a phone they stopped being a filter row and became the module's navigation — at 30px, below the 44px the reference sets for a tap target. | Two changes. (1) The chip now carries the two densities every other control in this product uses: `min-h-touch` on a phone, the compact chip from `md` up. (2) The chip is a `RowLink` — `<Link prefetch={false}>` — because a chip row is a choice and prefetching every option downloaded around twenty report payloads on arrival, each running a dozen view reads: 56 requests against `/agency/reports`' 55-request budget, growing by one per registered provider. No label, href, `aria-current` or colour changed. | Low — one component, agency-only | None. Note the contrast with `components/ui/button.tsx` below: there the **test** was wrong, because the application's own standard relaxes to 36px for a mouse. Here the application was below its own standard at the width that matters. |
| Programme documents | The client's Phase 6 §7 requires the progress, migrations, shared-file changes, test results and continuation instructions to be recorded, and §6 requires the scenario outcomes. | `PHASE-6-HANDOVER.md` (new) and `PHASE-6-ARCHITECTURE.md` carry the detail. Additions were also made to `ACCEPTANCE-TEST-MATRIX.md` (a new §1B, and a regenerated §4 capability table), `MASTER-ROADMAP.md` (the Phase 6 status block), `ROLE-PERMISSION-MATRIX.md` (the new capability and the corrected D4 note) and `DECISION-LOG.md` (D4 and Decision C marked implemented). | **Medium — §0 of this document says these four are Track A's to combine.** | Every addition is additive and confined to a Phase 6 section or to a table that `scripts/print-role-matrix.mts` regenerates. On conflict, prefer Track A's structure and re-apply the Phase 6 sections into it. |

**Not changed, and the reason recorded:** `optionalField` in `lib/validation/common.ts`
discards the inner schema's message (see `PHASE-5-HANDOVER.md` §10.1). It is a real,
pre-existing defect affecting every optional field in the application. Track B did not
fix it, because it is shared and the fix would alter validation messages on screens Track
B does not own. It needs a coordinated fix after the tracks merge.

**`components/ui/button.tsx` was not changed either.** A Phase 5 responsive test
initially asserted a 44px tap target at every width and failed on desktop at 36px. The
application is right: `min-h-touch md:min-h-9` gives a 44px thumb target below the `md`
breakpoint and relaxes to 36px for a mouse. The test was corrected to the standard the
application actually sets. Restyling every button in the product is not Phase 5's to
do.

---

## 4a. The GitHub database gate failure, and its resolution

Recorded here because it is a Track B fact another account resuming this track needs,
and because its cause is a standing hazard rather than a one-off. The full analysis,
with the per-project arithmetic, is `PHASE-5-HANDOVER.md` §9.

**What happened.** On commit `ece550f` three of the four gates were green and the
`database (real PostgreSQL)` gate failed, in the last of the eighteen `&&`-chained
vitest projects `npm run test:db` runs:

```
❯ clean-slate tests/db/clean-slate.test.ts (37 tests | 13 failed)
AssertionError: counters in the database that no list names:
  expected [ 'capital_voucher' ] to deeply equal []
```

**Cause.** One missing list entry. Migration `20261204120000` adds the
`capital_voucher` reference scope and commit `470a60e` added it to `REFERENCE_SCOPES`,
but neither list in `scripts/lib/clean-slate.mjs` was updated. The clean-slate procedure
then refused to run at all — which is the behaviour it was built to have for an
unclassified counter — and the twelve remaining tests that need a cleaned database failed
downstream of that one refusal. The product was never wrong. This was the **second**
occurrence of the same drift; commit `2684a7f` was the first, for `capital_funding`.

**Why the local run passed.** Not PostgreSQL version, migration order, seed data,
permissions or isolation — each checked and each ruled out, and the failure reproduces
identically on PostgreSQL 16 in a container. The round's local report, *"2,084 database
tests passed locally"*, is **exactly and only the first of the eighteen projects**: the
whole chain is 2,741 tests, and the guard that failed is in the eighteenth. The local
verification ran `vitest run --project db` and quoted its summary as the database result.

**Resolution.** `capital_voucher` classified as a reset counter — the voucher *is* the
`capital_fundings` row, which the clean slate empties, so the client's first voucher is
`CV2600001` — plus the scope-to-table mapping in `tests/db/clean-slate.test.ts`. No test
was disabled, skipped, weakened or re-scoped.

**Standing rule for both tracks.** A claim that the database tests pass locally must come
from `npm run test:db`, and the figure quoted must be the sum of all eighteen project
summaries. A single project prints a clean summary and exits 0, and nothing in the tooling
reports the shortfall. `tests/unit/clean-slate-coverage.test.ts` now catches this
particular drift in the fast gate instead, in milliseconds and by name.

---

## 4b. The browser suite's hydration race

Recorded here for the same reason as §4a: it is a standing hazard in shared test
infrastructure, not a one-off. `PHASE-5-HANDOVER.md` §9B has the full analysis,
the reproduction and the measurements.

**The fault.** Every form here is a controlled React form — the value on screen is
component state and an `onChange` is the only thing that moves it. Before React hydrates,
no handler is attached. A `selectOption` or `fill` dispatched in that window changes the
DOM node, moves no state, and is overwritten by React's first render. The test does not
fail there; it fails at whatever first depends on the field, which can be ten lines or one
request later, and looks like an unrelated defect in the product.

**How it showed.** The clean local full regression on `356d56c` finished 1,207 passed,
53 skipped, **2 failed** — `phase5-capital.write.spec.ts:336` and
`cash-sufficiency.write.spec.ts:622`. Both passed on GitHub Actions in the same order and
both passed run alone, because on an unloaded machine hydration wins the race. It was
reproduced on demand with `Emulation.setCPUThrottlingRate` at 8×: three runs out of three
kept the default value and never rendered the dependent field. The run that verified the
fix then produced a **third** instance in an untouched spec — `capital.write.spec.ts:188`,
sixty seconds waiting for a field React had never been told to render — which is why the
fix is not a list of call sites.

**The fix.** Both halves live in `tests/e2e/specs/fixtures.ts`. The exported `test` is
`base.extend` with `page.goto` wrapped, so **every spec taking `test` from that file is
gated with no change of its own** — 514 navigations across the suite. A page a spec builds
itself with `browser.newContext()` does not pass through that fixture, so for those there
is `visit(page, path)`; the two specs that failed use it at all 35 of their navigations.
The gate reads React's own `__reactFiber$…` marker, costs 46–114 ms unthrottled, and fails
open — if the marker ever vanishes it gives up quietly and the tests behave exactly as
they did before. `tests/e2e/specs/hydration-gate.spec.ts` is the alarm for that: two
tests, one per half, both verified red with the gate disabled.

**What a resuming account should do with it.** When a browser test fails on something
that depends on a field set earlier — a conditional section missing, a submitted form the
server refuses, a poll that returns zero — suspect this before suspecting the product.
The symptom is that the *first* field set after a navigation still holds its default. The
remedy is one line: `visit(page, path)` in place of `page.goto(path)`. No assertion needs
relaxing, and none was relaxed.

---

## 5. Phase 6 as built, and the Phase 7 design it was built to

Recorded first because the client required Phase 7's architecture to be designed before
Phase 6 was built, so the agency interfaces would not be built twice. Phase 6 is now
built to this shape; `PHASE-6-HANDOVER.md` is the implementation record.

### The approved final navigation — delivered

```
Agency
  Agent Banking
    Record Transaction
    Register Bank
    Reports
  Mobile Money
    Record Transaction
    Register Line
    Reports
```

Exactly two groups, no third category. Float, commission, settlement and reconciliation
stay reachable inside the appropriate section rather than becoming navigation of their
own.

**As built, and a defect found on the way.** D2 folds utilities and bill payments (Yaka,
NWSC, GOtv, DStv, school fees) into Agent Banking, and that is what ships. But
`categoriesForScope('banking')` returned `['agency_banking']` alone, so five of the seven
`provider_category` values — utility, school fees, TV subscription, airtime and other —
belonged to **neither** module. That was survivable while a third group existed to show
everything; folding that group in, as §6.1 requires, would have left a Yaka payment and a
school-fees collection in no module's reports at all.

The two modules therefore partition all seven, exactly as D2 says: **Mobile Money is
`mobile_money`, Agent Banking is every other category.** A unit test asserts the
partition is disjoint and total; scenario P6-19 asserts it against the live registry. It
is one function, `categoriesForModule` in `lib/agency/modules.ts`, if the split ever
needs to move.

### Phase 7 constraints that bound Phase 6's design — and how each was met

- Every provider and service is configurable through the interface. Nothing hardcoded:
  not MTN, Airtel, Stanbic, any other bank, Yaka, NWSC, GOtv, DStv or school fees.
- Multiple Mobile Money lines per provider; multiple agency accounts per bank.
- Transactions are entered manually.
- `reviseAgencyProviderTermsAction` exists, is correct, and no screen calls it
  (Decision C). It must gain one during Phases 6–7, and a revision must not retroactively
  alter commission already earned on a posted transaction.

All four are met. Phase 7 replaced the seven-value `provider_category` CHECK with
`agency_provider_categories` (F16) and the four payment-method codes and six cash kinds
with `payment_channels` and `cash_account_kinds` (F17); `agency_transaction_types` gained
the write path it never had; the provider's name became renamable without touching its
code; and the revision form reached the screen with `[P7-C19]` asserting that nothing
posted moves when the terms change. `PHASE-7-HANDOVER.md` §4 is the location-by-location
record, and its §8 is the thirty-two-scenario acceptance.

**Decision D4, resolved.** It is in `20261204140000`: `agency:provider_registration` is a
capability of its own, granted to `manager` and `owner_admin`, and the four approval and
activation functions still require `agency:providers`, which stays the Owner's. Nobody who
could call those functions before lost the right, and SD001 still refuses a registrant
approving their own provider.

**The nine seeded providers**, which the Phase 1 audit found provisional and inactive, are
still provisional and inactive. §6 of the Phase 7 authorization requires exactly that:
editable, never auto-activated, never destructively deleted. The Owner brings one live
through the same two-account path a new provider takes, which `[P7-C1]` and `[P7-C14]`
exercise.

---

## 6. Production restrictions observed

Production Supabase project `lbmgfummtfqivjrjdcbx` has **not** been contacted. No
migration applied to it, no reset, no staff account touched, no demonstration data. The
old testing database has not been opened. Track B uses its own isolated cluster. Nothing
is merged to `main` or to `polytos-integration`, and nothing is deployed to Vercel.

---

## 7. Status

**Phase 7 — built and verified. Verdict PASS, with three things recorded rather than
claimed. Stopped for the client's integration approval**, as its §16 requires. All four
GitHub Actions gates are green on `f50ee21` (CI run 47867829610). The phase report is `PHASE-7-HANDOVER.md`: §4 is the complete hardcoding
audit, §8 is the thirty-two §11 browser acceptance scenarios with the widths each was
observed at, §9 is what is left open and why, §10 is the gate results and §11 answers the independent
QA review. Seven migrations, `20261204160000` to `20261204220000`. Eight product defects
were found. Six were found by a browser scenario of ours and none of those was reachable
by a SQL or RPC test: a retired payment
channel still accepted payments, `agency_transaction_types` had no write path at all, the
Agent Banking registration form could not supply the bank account number its own RPC
requires, `getAgencyAccountRosters()` filtered on two literal category codes so a line
under an Owner-made category could never be staffed, a provider's name could not be
changed anywhere, and the counter ignored the three required-field asks the database
enforces. Each is fixed with a regression that fails against the defect.

The other two came from Track C's independent QA (`PHASE-7-HANDOVER.md` §11): the four
Mobile Money routes decided module membership by comparing a category **code** against the
literal `mobile_money`, so a provider under a wallet category the Owner registered was
missing from the consolidated dashboard and its own dashboard answered 404 (QA-D1, with
the lines screen's wording as QA-D5); and the per-account low-balance floor the RPC has
accepted since F17 reached no interface at all, so an agent line could not carry a floor
of its own (QA-D2). Both are fixed and accepted in a browser, as `[P7-P10]`–`[P7-P13]` and
`[P7-W11]`. QA-D3 is assessed in §11 and is matrix drift rather than a missing feature;
two small corrections are reported there for the Owner's approval and neither is taken.

The one that matters for the next phase is the fourth — and QA-D1 is the same mistake
again, which is the useful part of it. A two-element list of category
codes reads as a module filter and is one — until the set of categories opens. That is the
shape §4 forbids, and it had survived every earlier gate, which is why the static audit
was widened from provider names to the six seeded category codes and found four more of
it.

**Phase 6 — delivered and verified.** The phase report is
`PHASE-6-HANDOVER.md`; the forty-four browser scenarios and their outcomes are in
`ACCEPTANCE-TEST-MATRIX.md` §1B. Two migrations, `20261204140000` and `20261204150000`.
Three defects were found during the phase, all in work it touched, each fixed with a
regression that fails against the defect: six unscoped report views, five
`provider_category` values in neither module, and the provider terms revision form
submitting nothing at all because an uncontrolled picker fought the hook that restores a
form's answers. The last of those is the one to remember — it is invisible to every test
that is not a browser, which is why the client's §6 forbids claiming a pass from SQL.

**Phase 5 — complete and verified. Verdict PASS**, recorded with its figures in
`PHASE-5-HANDOVER.md` §1 and §11.3. All four GitHub Actions gates are green on
`571d87e`, the last commit touching code, tests or migrations (CI run 47508392922), and
the gates are run again on the documentation commit that follows it, which changes no
code, test, migration or configuration. The GitHub database gate that failed on `ece550f`
is fixed at its cause and green (§4a), and the browser race that failed two local tests
is fixed in the fixture and guarded by a test of its own (§4b). Nothing is in flight in
the working tree.

See `PHASE-5-HANDOVER.md` for the phase report, the acceptance results, the per-gate
figures and the full analysis of the database-gate failure.

### Where to resume

**Phase 7 is built and stopped for integration approval.** F16 and F17 are both closed;
`PHASE-7-HANDOVER.md` §3 explains why they became three registries rather than one, and
§9 lists what is left open: one column, `settles_agency_transactions` on
`cash_account_kinds`, which would widen what an agency settlement may draw on and is
therefore the Owner's call, and the two corrections reported in §11 for approval — the
withdrawal fee mode, which is interface-only, and a per-service commission basis, which
is not. Nothing else is outstanding and nothing is in flight in the working tree.

The settlement-account item was re-examined at the end of the phase and §4 now says where
the list actually lives: `assert_agency_settlement_account()` carries it, and the five
agency pickers mirror the function faithfully. Removing a screen's filter alone would
offer an operation the database refuses.

Phase 7's own §9 also carries the four things to read *before* investigating a failing
browser scenario. The first of them is the one that will otherwise cost a day: a
configuration scenario that times out with no assertion error is the `agency.configure`
rate limiter, twenty writes per three hundred seconds, failing closed. It is correct. The
fix is `resetRateLimits()` in a `beforeEach`, never a change to the limiter.

For another account picking this track up:

- Branch `polytos-finance-agency`. Do not merge into `polytos-integration` or `main`,
  and do not deploy. Track A owns `polytos-customer-lending`; Phase 3 there is approved
  and Phase 4 is authorized for Track A's replacement account. **Do not modify Track A's
  branch.**
- Reserved migration range `20261204120000`–`20261204235959`, of which
  `20261204120000`, `20261204130000`, `20261204140000`, `20261204150000`,
  `20261204160000`, `20261204170000`, `20261204180000`, `20261204190000`,
  `20261204200000`, `20261204210000` and `20261204220000` are used. The next Track B
  migration takes `20261204230000` or later.
- **The agency module boundary lives in `lib/agency/modules.ts`** — the rail, the
  sections, the labels and the `provider_category` sets, all in one declaration, read by
  the screens and by the parity tests. Phase 7 changes the category split there, once.
- **A form that keeps its answers must not hold an uncontrolled picker.**
  `tests/integration/form-select-restore.test.ts` is the static sweep over every
  component that uses `useFormValues`; `PHASE-6-HANDOVER.md` §5 explains the failure mode,
  which produces a button that does nothing and says nothing.
- **Before writing any migration that adds a reference scope, read §4a.** A new scope
  must be classified in `scripts/lib/clean-slate.mjs`. The fast guard
  `tests/unit/clean-slate-coverage.test.ts` now catches it, but the decision — reset or
  preserve — is still a judgement about whether the table it numbers is emptied.
- **Verify with `npm run test:db`, never with a single project.** §4a explains why. The
  full chain is twenty-one projects at this commit, and Phase 7 added three of them.
- **A db suite that commits a registry row needs a vitest project of its own.** The
  registers refuse every DELETE — that is §8 behaving correctly — and
  `agency_provider_categories.created_by`, `cash_account_kinds.created_by` and their
  siblings are `on delete restrict`, so a committed row pins the test profile that wrote
  it and the next file in the same project to call `deleteTestUsers()` is refused the
  profile delete. That is what made thirty-seven `db` suites fail in CI on a run that
  passed locally: `agency-service-registry.test.ts` registers categories to hang its
  services off, and it is now the `agency-services` project. `agency-provider-categories`
  and `payment-channels` already were, for the same reason.
- **`tests/db/security.test.ts` holds four exhaustive lists and one count**, and a new
  view, privilege or `SECURITY DEFINER` function has to be added to each with a stated
  reason. That is the database gate's most common failure and it is not a defect: the
  lists are the control. Extend them; never loosen the assertion.
- **A new definer function needs `revoke all … from public, anon` and then
  `grant execute … to authenticated`**, and a trigger function is revoked from
  `authenticated` too. `scripts/check-database-security.mjs` is what refuses the omission.
- **`scripts/verify-membership-upgrade.mjs` seeds on the released migrations before
  applying this phase's**, so the seeder must not assume any object this phase adds.
  `tests/e2e/harness/seed.mjs` asks `pg_catalog.to_regclass` before reading
  `dashboard_collection_by_method` for exactly that reason.
- **A browser test that fails on a field set earlier in the test is probably the
  hydration race, not a defect.** Read §4b. If the page is one the spec opened for itself
  with `browser.newContext()`, replace that navigation with `visit` from
  `tests/e2e/specs/fixtures.ts`; the `page` fixture is already gated.
- The local harness can run everything in this repository except the security release
  rehearsal, which needs PostgreSQL 17 and a pinned real Auth binary. That one is
  verified on CI and was deliberately **not** refactored for a container with
  PostgreSQL 16.

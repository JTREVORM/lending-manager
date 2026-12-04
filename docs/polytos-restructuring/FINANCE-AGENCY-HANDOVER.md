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
**Last updated** 4 December 2026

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

**Phase 5 only.** Phases 6 and 7 are read and understood (§5 below records what they
require and the one architectural constraint that affects their order), and
**not started**. The client stops Track B for approval at the end of Phase 5.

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

**Objects modified:** `public.capital_fundings` (two CHECK constraints replaced, one
added, one partial unique index added), `public.reference_formats` (one row),
`public.capital_funding_accounts_guard()`, `public.record_capital_funding(...)`,
`public.capital_funding_register`.

**Dependencies:** both depend on `20261121000400_capital_funding.sql`;
`20261204120000` also on `20261010000100_branches_and_ledger.sql` for
`reference_formats` and `next_reference`. Apply in version order — both touch
`capital_fundings`.

**Paths verified:** fresh install from zero on `lending_trackb_test`, clean; upgrade from
the development baseline on `lending_trackb`, clean.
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

## 5. Phases 6 and 7 — read, understood, not started

Recorded now because the client requires Phase 7's architecture to be designed before
Phase 6 is built, so the agency interfaces are not built twice.

### The approved final navigation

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

Exactly two groups, no third category. Utilities and bill payments (Yaka, NWSC, GOtv,
DStv, school fees) fold into **Agent Banking** — Decision D2. Float, commission,
settlement and reconciliation stay reachable inside the appropriate section rather than
becoming navigation of their own.

### Phase 7 constraints that bind Phase 6's design

- Every provider and service is configurable through the interface. Nothing hardcoded:
  not MTN, Airtel, Stanbic, any other bank, Yaka, NWSC, GOtv, DStv or school fees.
- Multiple Mobile Money lines per provider; multiple agency accounts per bank.
- Transactions are entered manually.
- `reviseAgencyProviderTermsAction` exists, is correct, and no screen calls it
  (Decision C). It must gain one during Phases 6–7, and a revision must not retroactively
  alter commission already earned on a posted transaction.

**Known blocker carried forward:** Decision D4 (the Manager may register agency
providers; the Owner alone may approve them) is recorded as approved in
`DECISION-LOG.md`, but `PROGRESS-TRACKER.md` §7 lists its confirmation as open question
**Q1**, and the Manager `agency:providers` grant is blocked on it. Phase 6 cannot produce
a live provider until the client confirms.

**Already known of the agency module, from the Phase 1 audit:** the nine seeded providers
are all provisional and inactive, so the module is unusable out of the box. That is Phase
7's to close, not a defect of its own.

---

## 6. Production restrictions observed

Production Supabase project `lbmgfummtfqivjrjdcbx` has **not** been contacted. No
migration applied to it, no reset, no staff account touched, no demonstration data. The
old testing database has not been opened. Track B uses its own isolated cluster. Nothing
is merged to `main` or to `polytos-integration`, and nothing is deployed to Vercel.

---

## 7. Status

**Phase 5 — in progress.** See `PHASE-5-HANDOVER.md` for the phase report, the
acceptance results and the PASS / PARTIAL / FAIL verdict.

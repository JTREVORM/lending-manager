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
- The dead-end warning asked for in requirement 8 already exists:
  `countOtherCapitalVerifiers()` counts active staff other than the viewer who hold
  `capital:verify`, and the record form shows a warning plus a required acknowledgement
  when that count is zero. A Manager recording with one Owner present sees no warning,
  which is correct.

### 2.3 The exact remaining Phase 5 deficiencies

| # | Deficiency | Severity | Source |
| --- | --- | --- | --- |
| **D1** | A legitimate cash contribution cannot be recorded without inventing an external reference. `evidence_reference` is `not null` and `capital_fundings_evidence_not_blank` requires it non-blank for every evidence kind; `record_capital_funding()` refuses a blank one with a message naming "the bank slip, the transfer, the cheque"; the schema requires ≥2 characters; the form's hint asks for "the number on the slip, transfer or cheque". There is no voucher concept anywhere. | **Critical** | Decision A / F13 |
| **D2** | `components/finance/bank-deposit-register.tsx` — five actions receive `fieldErrors` and discard them, and the form keeps nothing after a refusal. | High | Decision B §5 items 1–5 |
| **D3** | `components/finance/receipt-confirmation.tsx` — the same, one action. | High | Decision B §5 item 6 |
| **D4** | `expense-form.tsx`, `income-form.tsx`, `reconciliation-form.tsx`, `transfer-form.tsx` hold their controls with `defaultValue`, so React 19 empties them when the Server Action settles. | High | Decision B §5b items 6–9 |
| **D5** | The capital form asks for an interest rate "in basis points: 1200 is 12%". Basis points is trade jargon, not language for the staff of a one-Owner lending business, and requirement 10 forbids exposing it. | Medium | Requirement 10 |
| **D6** | The evidence vocabulary (`bank_transfer`, `cash_deposit`, `cheque`, `mobile_money`, `other`) names no internal document, so even after D1 there would be nothing for an operator to choose. | Medium | Decision A |

**Not a deficiency, recorded so it is not "fixed" twice:** requirement 6 names *initial
owner capital* and *additional owner contributions* separately. Both are equity
contributions crediting the 3000 series, and they differ in narrative only — there is no
accounting consequence to distinguish. No column is added for it; the form's language is
made to cover both. See `PHASE-5-HANDOVER.md`.

---

## 3. Migrations written by Track B

| Version | Purpose | Phase | Status |
| --- | --- | --- | --- |
| *(none yet)* | | | |

---

## 4. Shared files changed by Track B

Shared with Track A per the client's §13. Each entry records the path, the reason, the
functions touched, the overlap risk and what integration needs.

| File | Reason | Functions / definitions | Overlap with Track A | Integration note |
| --- | --- | --- | --- | --- |
| *(none yet)* | | | | |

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

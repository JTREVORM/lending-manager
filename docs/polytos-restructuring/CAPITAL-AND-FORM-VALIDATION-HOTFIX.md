# POLYTOS — Capital registration and form validation hotfix

**Branch** `ccr-ee7bf0a8-jume7z` · **Scope** approved Decision 3, taken before Phase 2
**Nothing in this work touched production.** No migration was written, the production
database `lbmgfummtfqivjrjdcbx` was never contacted, and `https://www.polytos-system.app`
was never opened. Every change is application code and tests; the schema is untouched.

---

## 1. What was actually wrong

The client's demonstration failed on a screen whose database function was correct and
whose database tests passed. `record_capital_funding()` had never had a defect. Neither
had `verify_capital_funding()`, the maker-checker refusals, or any journal line it
writes. `tests/db/capital-funding.test.ts` was green throughout.

The defect lived in the two centimetres between an HTML form and the schema that reads
it. A browser can send only strings, and it sends nothing at all for a control that is
not on the screen. The validation layer was written against TypeScript objects, where
an unanswered field is `undefined` and a number is a number. Those two facts never meet
in a unit test, and they meet on every submission a person makes.

Five distinct mistakes follow from that single mismatch. All five are fixed here.

### F1 — `null` is not `undefined`, and the equity form renders neither control

`recordCapitalFundingSchema` refused borrowing terms on an owner's contribution by
asking whether the interest rate was `undefined`. The equity form does not render an
interest rate or a repayment date, so `formData.get('interestRateBps')` returned `null`,
the action kept it with `?? null`, and `null === undefined` is false.

**Every owner's capital contribution ever submitted was refused** — by any role, in any
build — and the refusal was attached to `interestRateBps`, a field that form never
displays.

*Fixed:* `isBlank()` in `lib/validation/common.ts` answers the only question a
cross-field rule actually means: was this left unanswered, in any of the three ways a
blank reaches a schema (`undefined` from a caller, `null` from an unrendered control,
`''` from an empty one). Both refinements in `recordCapitalFundingSchema` and the one in
`agencyProviderRegistrationSchema` now use it.

### F2 — a rate typed into a form was read through `z.number()`

`basisPointsSchema` is `z.number()`. Three schema fields read a basis-points rate
straight off a form through it, so every value a browser is capable of sending was
refused, with Zod's default `Invalid input` attached:

| Schema field | Consequence |
| --- | --- |
| `recordCapitalFundingSchema.interestRateBps` | no borrowed capital carrying interest could be recorded |
| `agencyProviderRegistrationSchema.commissionRateBps` | no commission-earning provider could be registered |
| `agencyProviderTermsRevisionSchema.commissionRateBps` | no provider's commission terms could be revised |

*Fixed:* `basisPointsFromText()` in `lib/validation/common.ts`, the counterpart
`ugxAmountFromText` has always been for money. It accepts a string or a number, strips
spaces, and **refuses** `12.5` rather than rounding it — somebody who types that is
thinking in percent, and guessing which they meant is how a rate ends up off by two
orders of magnitude. `basisPointsSchema` now carries a comment saying it must not be
used for a field read off a form.

### F3 — the same, for the agency commission's flat amount

`agencyProviderRegistrationSchema.commissionFixed` and
`agencyProviderTermsRevisionSchema.commissionFixed` read money through `ugxAmountSchema`,
also `z.number()`. *Fixed* with the existing `ugxAmountFromText` parser.

One deliberate tightening comes with it, stated here rather than left to be discovered: a
flat commission of **zero** is now refused with *"Enter a fee greater than zero, or leave
it blank"*. The old numeric schema accepted it, and a zero satisfied the rule that a
provider computing its own commission must state either a rate or a flat amount — so a
provider could be registered as earning a commission of nothing. Blank is how you say
there is no flat fee.

### F4 — twenty optional fields disagreed about what "blank" means

A sweep of every field any server action reads off a form — 589 of them — found twenty
that accepted one spelling of blank and refused another. Each is a submission refused
for a field the operator deliberately left empty, or never saw:

| Module | Field | Was |
| --- | --- | --- |
| agency | `agencyAgentAccountSchema.lineMsisdn` | refused `''` |
| agency | `agentLineRegistrationSchema.lineMsisdn` | refused `''` |
| agency | `agentLineUpdateSchema.lineMsisdn` | refused `''` |
| agency | `cashBankingSchema.charge` | refused `''` **and `null`** |
| agency | `cashCountSchema.reconciliationDate` | refused `''` |
| agency | `floatStatementSchema.reconciliationDate` | refused `''` |
| agency | `commissionSettlementSchema.settlementDate` | refused `''` |
| agency | `payableSettlementSchema.settlementDate` | refused `''` |
| agency | `floatReplenishmentSchema.replenishmentDate` | refused `''` |
| agency | `floatTradeSchema.cashAmount` | refused `''` |
| agency | `floatTradeSchema.feeAmount` | refused `''` |
| agency | `floatTradeSchema.counterFloatAccountId` | refused `''` |
| agency | `floatTradeSchema.settlementAccountId` | refused `''` |
| agency | `floatTradeSchema.sourceKind` | refused `''` |
| agency | `floatTradeSchema.tradeDate` | refused `''` |
| agency | `floatTradeVerificationSchema.expectedRevision` | refused `''` |
| agency | `recordAgencyTransactionSchema.floatAccountId` | refused `''` |
| finance | `recordIncomeSchema.clientId` | refused `''` |
| finance | `recordIncomeSchema.loanId` | refused `''` |
| member lending | `memberLoanApplicationSchema.purpose` | refused `null` |

*Fixed:* every one now goes through `optionalField()`, the helper that already existed
and already did the right thing. No behaviour was loosened: a field that was required
is still required, and every value that was accepted is still accepted.

### F5 — "Please check the highlighted fields", on screens that highlight nothing

Ninety action failure branches answered a refusal with that one sentence. It is fine
when the form marks the field. It is actively misleading when the offending field is one
the form does not render for the choice the operator made — which is precisely the
capital case the client hit, and why the screen gave them nothing to act on.

*Fixed:* `describeFieldErrors()` in `lib/validation/validate.ts`. One problem is now
stated outright, two or three are listed, and only a form with more wrong than is worth
reading falls back to the generic sentence. Applied at all ninety sites, across every
module, so a form that cannot highlight at least says what is wrong.

### F6 — the capital form rendered no field errors and emptied itself on failure

`components/finance/capital-forms.tsx` discarded `fieldErrors` entirely and used
uncontrolled inputs with no defaults, so a refusal cost a complete re-entry: twenty
million shillings, a funder, a date and a bank slip reference retyped on every attempt,
without ever learning what was wrong.

*Fixed:* every control is now controlled, marked with `aria-invalid` and given the
server's message beside it; the answers survive a refusal and are cleared only on
success. The form also now refuses to pretend it can be completed when no cash account
or no capital account is configured, and says which is missing.

### F7 — a controlled `<select>` silently loses its value after any action

**Found during this hotfix, not in the Phase 1 audit.** React empties a form's DOM
controls once its action settles. For an `<input>` that is invisible, because the value
is re-applied from state on the next render. For a `<select>` it is not: the reset moves
the element to its first option, the `value` prop React holds has not changed, so there
is nothing for the reconciler to write back — and `formData` on the next submission
carries the empty one.

So after a rejected submission every typed answer survived and **both account pickers
silently fell back to "Choose an account"**. An operator correcting the one field the
screen complained about would submit again with no accounts chosen and be refused a
second time, for something else. Remounting the pickers on the result does not fix it:
the reset happens in the same commit, after the new element is in place.

*Fixed:* `components/ui/form-values.ts` — a `useFormValues` hook that owns the answers,
clears them on success only, and writes them back into the form's selects after that
commit. It is shared, and documented at length, so the next form does not rediscover it.

### F8 — the agency provider registration form

Its schema is corrected by F2 and F3, so its screen was finished too: field errors are
rendered, the answers survive a refusal, and its four hand-rolled `<select>` elements are
now `SelectField`s like everything else. A provider's signed-agreement reference is no
longer lost to a typo in the short code.

---

## 2. The eight outcomes you asked to see verified in a browser

All seven tests in `tests/e2e/specs/capital.write.spec.ts` drive the real application —
the production Next.js build, real PostgreSQL with all 236 migrations, the real PostgREST
binary — through actual HTML form submissions. None of them calls an RPC or writes SQL to
make something happen; SQL is used only to read the books back afterwards.

| # | You asked | Proven by | How |
| --- | --- | --- | --- |
| 1 | A Manager can record an owner's capital contribution | `an owner's own contribution is accepted and posts nothing yet` | fills and submits the form as the Manager; asserts the row, and that the trial balance did **not** move |
| 2 | A Manager can record borrowed capital with and without interest | `borrowed money carrying interest is accepted, and keeps its rate` / `…on which no interest was agreed is accepted` | asserts `interest_rate_bps = 1200` from `"1200"` typed into the form, and `null` when left blank |
| 3 | An Owner can independently verify and post capital | `verification posts the journal and moves cash and equity` | a different signed-in Owner presses Verify and post; asserts no maker-checker refusal appeared |
| 4 | Cash and bank balances update correctly | same test | reads `ledger_account_balances` before and after; cash 1010 rose by exactly the amount typed |
| 5 | General Ledger and Trial Balance update correctly | same test | `trial_balance` debit and credit each rose by the amount and remained equal |
| 6 | Invalid submissions display specific errors beside the affected fields | `a rejected submission marks the field, says why, and keeps every answer` | asserts `aria-invalid="true"` on the control itself and the words of the reason on screen |
| 7 | Valid information remains in the form after a rejected submission | same test | asserts every answer, the wrong one included, and that the account picker is not back on its placeholder |
| 8 | Duplicate submissions cannot result in duplicate postings | `the same entry cannot be recorded twice by submitting twice` and `a verified entry offers no second posting` | one row from two presses; exactly one journal entry, and no posting control once verified |

Screenshots of each, taken in the browser against that stack, are in
`docs/polytos-restructuring/evidence/hotfix/`.

---

## 3. The regression proof

> *"A test must fail against the defective implementation and pass against the corrected
> implementation."*

Each suite was run twice: once with the hotfix stashed and the application rebuilt from
the defective source, once with it restored.

| Suite | Against the defect | After the fix |
| --- | --- | --- |
| `tests/e2e/specs/capital.write.spec.ts` (browser) | **5 of 7 failed** | 7 of 7 pass |
| `tests/unit/form-serialisation.test.ts` | **7 of 25 failed** | 25 of 25 pass |
| `tests/integration/form-blank-handling.test.ts` | **21 fields reported** | 0 fields, 3 of 3 pass |

The five browser failures, verbatim:

```
an owner's own contribution is accepted and posts nothing yet
    getByText(/Capital recorded/i) — element(s) not found
borrowed money carrying interest is accepted, and keeps its rate
    getByText(/Capital recorded/i) — element(s) not found
a rejected submission marks the field, says why, and keeps every answer
    input[name="amount"] aria-invalid — expected "true", received ""
the same entry cannot be recorded twice by submitting twice
    getByText(/Capital recorded/i) — element(s) not found
verification posts the journal and moves cash and equity
    no entry awaiting verification existed to verify
```

The two that passed against the defect did so honestly: recording a borrowing with no
interest rate was the one path that was never broken, and the "no second posting" test
found an entry an earlier run had already verified, because `capital_fundings` is
append-only and the harness is not reset between runs.

### The sweep is permanent

`tests/integration/form-blank-handling.test.ts` does not test a list of schemas. It reads
every `parseSafely(schema, { field: formData.get(...) })` out of the action source — 589
fields across seventeen modules — resolves each schema, and asserts that every optional
field treats `undefined`, `null` and `''` alike, and that every field an action sends
`null` for accepts `null`. It runs in the `test:run` gate.

It was verified to fail on reintroduction: reverting a single field to
`uuidSchema.optional().nullable()` produced

```
recordIncomeSchema.clientId (lib/finance/actions.ts): '' → Must be a valid identifier.
  — wrap it in optionalField() so a blank is a blank however it arrives
```

This is the answer to *"so that the same defect does not continue appearing in other
modules."* It cannot, silently, in any module, including ones written later.

---

## 4. Gates

| Gate | Result |
| --- | --- |
| `npm run typecheck` | pass |
| `npm run lint` | pass |
| `npm run format:check` | pass |
| `npm run test:run` (unit + integration) | pass — 97 files, 2,874 tests |
| `npm run build` | pass |
| Browser suite, desktop project, whole repository | **539 passed, 24 skipped, 0 failed** (48.6 min) |

The last row is the one that matters most here, and it is the whole suite rather than
the capital file: this hotfix changed ninety refusal messages across eleven action
modules and twenty optional fields across three validation modules, so the question
was never "does capital work" but "did correcting it break anything else". Nothing
regressed. The 24 skips are the suite's own pre-existing conditional specs, unchanged
by this work.

---

## 5. What I did **not** do, and why

These need your decision. None of them is a side effect of this hotfix; each is work
this hotfix deliberately stopped short of.

### 5.1 The cash-evidence relaxation from Phase 5.2 — needs a migration

`evidenceReference` is still mandatory for every evidence kind, cash included. The Phase 1
audit proposed relaxing it for a cash voucher, but the database has a `CHECK` requiring it
non-empty, so the change is a forward-only migration, not a form change. It belongs in
Phase 5 with your approval, not in a hotfix that writes no SQL.

### 5.2 Fifteen actions across eight components still cannot mark a field

They receive `fieldErrors` and discard it. Their banners now state the reason (F5), so
none of them can repeat the capital screen's "check the highlighted fields, nothing
highlighted". What they still lack is the marker beside the control and value retention
after a refusal:

| Component | Actions |
| --- | --- |
| `components/finance/bank-deposit-register.tsx` | 5 |
| `components/agency/staffing-forms.tsx` | 2 |
| `components/notifications/notification-list.tsx` | 2 |
| `components/settings/product-controls.tsx` | 2 |
| `components/agency/float-model-form.tsx` | 1 |
| `components/clients/document-panel.tsx` | 1 |
| `components/finance/receipt-confirmation.tsx` | 1 |
| `components/membership/membership-card-panel.tsx` | 1 |

Each is a mechanical application of `useFormValues` and `error={…}`, and each needs its
own browser regression test to meet your standard. Four of the eight are agency and
finance screens that Phases 5–7 will restructure anyway, so correcting them now would be
correcting a screen twice. **Recommendation:** fix each in the phase that owns it, with
its browser test, rather than in this hotfix.

### 5.3 `reviseAgencyProviderTermsAction` has no screen

The action and its schema exist, and both are corrected here. No form anywhere in the
application calls it, so a provider's commission terms cannot be revised through the
interface at all. That is a Phase 6/7 gap, recorded here because this hotfix is what
surfaced it.

### 5.4 Nothing was done about Decisions 1 and 2

`loans:cancel_draft` and the two-section Agency restructure are Phase 2 and Phase 6/7
work. They are approved and they are not started.

---

## 6. Files

**New**

- `components/ui/form-values.ts` — the shared hook, and the long explanation of F7
- `tests/e2e/specs/capital.write.spec.ts` — 7 browser regression tests
- `tests/unit/form-serialisation.test.ts` — 25 tests written in what `formData.get()`
  actually returns
- `tests/integration/form-blank-handling.test.ts` — the permanent sweep

**Changed**

- `lib/validation/common.ts` — `isBlank()`, `basisPointsFromText()`, a warning on
  `basisPointsSchema`
- `lib/validation/validate.ts` — `describeFieldErrors()`
- `lib/validation/finance.ts`, `lib/validation/agency.ts`, `lib/validation/member-loan.ts`
  — F1–F4
- `lib/*/actions.ts` (11 modules) — F5
- `components/finance/capital-forms.tsx` — F6, F7
- `components/agency/provisioning-forms.tsx` — F8
- `components/finance/capital-register.tsx`, `app/(app)/finance/capital/page.tsx` — wording:
  "a second Owner" became "an Owner or Administrator other than you", which is what the
  database rule actually says

---

## 7. Stopping here

Per your working sequence, this is step 7. Nothing is merged and nothing is deployed:
the work is on `ccr-ee7bf0a8-jume7z`, `main` is untouched, and Vercel has not built
anything. Phase 2 has not been started and will not be until you approve.

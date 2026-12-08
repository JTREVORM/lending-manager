# Independent verification of §12b, for the integration coordinator

Read-only review of `FINAL-INTEGRATION-HANDOVER.md` §12b on the integration head `411abd1`,
plus an independent inspection of the date-sensitive financial fixtures. Nothing on
`polytos-integration` was modified.

**§12b is right about the defect.** Every structural claim in it checks out against the schema,
and two of its figures are conservative rather than wrong. The one thing it gets wrong is which
failures belong to it — and that matters, because it leads to the conclusion that waiting for
midnight UTC turns both reds green. One of them will stay red at any hour.

---

## 1. The headline: the second red is not the clock, and it is already fixed

§12b records two reds on the candidate and concludes *"both reds are the clock rather than the
integration."* For `[mobile] agency.spec.ts:484` that is not so. It is marked there as *"new, and
not explained… plausibly the same family, because a reconciliation difference is date-scoped"*.
It is not the same family, and it is not date-scoped.

**What it actually is.** The seed leaves one open float reconciliation on
`1320.DEMO_MTN.BR2601` — a provider statement 4,000 below the books, recorded by the Owner so a
Manager is the second officer who may certify it. A reading may not be certified once its
account has moved: `balance_moved` in `agency_float_reconciliation_register` is
`coalesce(bal.balance, 0) <> r.system_closing_balance`, and where it is true the screen states
that instead of offering the write-off. `withdrawal-fee-mode.write.spec.ts` posts four
transactions on that account and reverses one, leaving it **59,700** from its reading —
47,300 deducted, plus 31,100 free, less 18,700 deposited.

Only the mobile project sees it. With `workers: 1` the projects run in order; desktop runs
`agency.spec` *before* that file (`agency` precedes `withdrawal`), mobile runs it *after* and
ignores every `*.write.spec.ts`. Hence `[desktop]` never fails and `[mobile]` does, which is
what makes it look intermittent.

**Proof that the clock is not involved.** On run `47943657562` attempt 2, re-run at
00:06–00:36 UTC — outside the window, same commit, same tree, nothing re-pushed — the `database`
gate went **green** and the browser gate still failed on **exactly this one test**. The timezone
failures left; this one stayed.

**It is fixed in `913000c`,** by `[FM-7]` in that spec: it reverses the three postings left
standing, then asserts the float account is back where `[FM-1]` found it and the reading is
still open with `balance_moved` false. Run `47958709654` on `913000c` is **four green gates on
the first attempt, no job re-run**, browser 1,439 passed — and it ran 01:00–01:45 UTC, outside
the window, so it is not evidence about the timezone defect either way.

---

## 2. §12b's structural claims, checked

Built the candidate schema into a throwaway cluster and queried the catalogue, rather than
counting occurrences in migrations.

| §12b claim | Verdict |
| --- | --- |
| Business zone `Africa/Kampala`, session zone `Etc/UTC` | **Confirmed** |
| 4 CHECK constraints on `CURRENT_DATE`, on those 4 tables | **Confirmed exactly**, and 0 use `business_date` |
| 2 functions: `guarantor_candidates`, `loan_guarantors_check_eligibility` | **Confirmed exactly** |
| 2 views: `loan_recovery_register`, `loan_recovery_status` | **Confirmed exactly** |
| "94 functions / 14 views use `business_date()`" | I count **85 and 12**. A methodology difference, not a correction — the ratio and the conclusion stand |
| The 3 migrations only integration carries | Add **no** new `CURRENT_DATE`. The footprint of eight holds for the candidate |

`business_timezone()` falls back to `'Africa/Kampala'` when the settings row is missing, so the
CHECK-constraint remedy is safe across a dump and restore. That was worth checking before
putting a table-reading function in a constraint; it passes.

---

## 3. A way to reproduce the window at any hour

§12b says verification must wait for 21:00–24:00 UTC. It need not, and waiting is the weaker
test because it cannot be repeated on demand.

```sql
alter role lending set timezone to 'Etc/GMT+12';   -- current_date one day behind business_date
alter role lending reset timezone;                 -- back
```

Role-scoped, so it survives the suite's database rebuild. At 04:52 UTC this gave
`current_date 2026-12-07 | business_date 2026-12-08` — the window's condition, same sign and
magnitude.

**The controlled experiment.** Same schema, same code, only the date source skewed:

| | `cash-sufficiency` | `security-and-recovery` | `money-movement` | `separation-of-duties` | `reconciliation-as-of` | Total |
| --- | --- | --- | --- | --- | --- | --- |
| Dates agree | pass | pass | pass | pass | pass | **119 pass, 0 fail** |
| Dates skewed | 7 fail | 4 fail | 1 fail | 1 fail | 1 fail | **105 pass, 14 fail** |

**One limitation, stated plainly.** The lever moves the *database* date while Node stays on UTC.
For tests that take "today" from SQL `current_date` that is faithful. For the three
`security-and-recovery` recovery-action tests, which take it from `new Date().toISOString()`,
the relationship is *inverted* relative to the real window — in the window Node and
`current_date` agree, so those three **pass** there. That is why I see 14 and CI saw 11, and it
resolves the arithmetic: **all 11 CI failures are the SQL-`current_date` ones.** My three extras
are not real-window failures; they are a cleaner demonstration of the product defect, because
they show the constraint refusing an action dated on the business day.

---

## 4. Which failures are the product's and which are the tests'

### The tests' — all 11 of the CI `database` failures

Every one traces to SQL `current_date` used as "today" where the product's own API asks for the
business date. §12b reaches this for `cash-sufficiency`; it holds for all five files.

| Failure | Mechanism |
| --- | --- |
| `cash-sufficiency` ×7 | Rows posted with `current_date`. `register_receipt_restrictions` returns 0 for `p_entry_date < business_date()` — commented *"History, not a receipt"*. So no confirmation row is written and `pending` reads 0 instead of 300,000. The product is behaving as designed and documented |
| `money-movement` ×1, `reconciliation-as-of` ×1 | Assert a refusal for `current_date + 1`, which under skew *is* the business date. `submit_reconciliation` guards on `v_date > business_date()` — and its parameter is named **`p_business_date`**, so the test passes a UTC date into a parameter named for the business date |
| `separation-of-duties` ×1 | `record_bank_deposit` stamps `business_date()`; the test clears it with a value date of `current_date`, one day earlier, and gets *"The bank's value date cannot precede the deposit."* |
| `security-and-recovery` ×1 (promise) | Promise stamped `current_date`; the payment lands on the business date, so it falls outside `payment_business_date(...) between action_date and promised_on` and the promise reads `pending` |

**None of these is an arithmetic defect.** In each case the product asks the business-date
question and the test supplies a UTC date.

### The product's — the eight objects, with one consequence §12b does not name

The four constraints and the two guarantor functions are as §12b describes. Two additions:

**`loan_recovery_register` mixes both date sources in one expression.** It computes the payment
window with `payment_business_date(...)` and then asks `promised_on >= CURRENT_DATE`. Inside the
window a promise that fell due *yesterday* in business terms still reads `pending` instead of
`broken`:

```
promise_due 2026-12-07 | utc_today 2026-12-07 | business_today 2026-12-08
  view says: pending        correct: broken
```

A collections officer sees an overdue promise as still open for three hours after midnight.
Lower severity than the recovery-action refusal, but it is the same eight objects and should go
in the same migration.

**The guarantor functions are an age boundary**, `date_of_birth > current_date - N years`. The
error is one day on a minimum-age test, so it bites only an applicant whose birthday is exactly
today, during those three hours. Lowest priority of the eight. §12b wonders why its guarantor
test passed in CI and failed locally: **the age boundary does not explain it.** I looked for a
fixture that builds a date of birth on the boundary and found none, so that lead is closed
rather than answered — it needs a different explanation, and nobody should start there.

---

## 5. Do the proposed corrections change any financial expectation?

§12b is right to put this question first. Three findings.

**The test correction changes no figure.** Replacing the date stamps in `cash-sufficiency`
takes the file from 7 failures to **32 of 32 passing under skew**, and the whole diff is six
lines, each one `current_date` → `public.business_date()`. The only number anywhere in the diff
is `400000`, unchanged on both sides. It also *restores* coverage: under skew the current test
never reaches the pending-restriction path at all, so correcting the stamp exercises more of the
arithmetic, not less.

**One caveat on the mechanical replace.** Line 446 of that file carries a comment that exists
precisely to distinguish the two dates. A blind substitution rewrites the comment into
nonsense. Leave it alone.

**The two pieces of work are not independent, and the order matters.** §12b presents them as
*"two separate, narrow pieces of work."* For `loan_recovery_actions` they are coupled. Applying
the test correction to the promise test does **not** make it pass — it fails on
`loan_recovery_actions_action_date_not_future`, because an action dated on the business date is
exactly what that constraint refuses. So **the schema migration has to land first**, or that
test fails for a new reason. Verified by making the change and running it.

That also answers the concealment worry for this test, in the strongest way available: the
correction *cannot* hide the product defect, because the constraint stops it.

**The constraint swap does not relax the control.** On a scratch table under skew:

| Row | `<= CURRENT_DATE` | `<= business_date()` |
| --- | --- | --- |
| dated business **today** | **refused** — the defect | accepted |
| dated business **tomorrow** | refused | **refused** — rule intact |

So the remedy fixes the false refusal without admitting genuinely future-dated work.

**Where concealment is a real risk.** Fixing the promise test's stamp leaves
`loan_recovery_register`'s `CURRENT_DATE` unexercised — the test would be green while the
misclassification above stands. That is the one place where a green test would buy silence, and
§6 covers it.

---

## 6. Deterministic date-boundary tests, recommended

The weakness in both the current tests and in "re-run inside the window" is that each depends on
the ambient clock. These do not.

1. **Pin the boundary explicitly instead of asking what day it is.** Assert
   `register_receipt_restrictions(..., business_date() - 1) = 0` and
   `register_receipt_restrictions(..., business_date()) > 0`. That is the actual rule, it needs
   no particular hour, and it would have caught this class on any run.
2. **Assert the promise classification at three explicit points** — `promised_on` at
   `business_date() - 1`, `business_date()` and `business_date() + 1` — and require `broken`,
   `pending`, `pending`. The first fails today. This is the test that stops §5's concealment
   risk.
3. **Add one skew test that is the whole class in a single assertion**, run under the role
   setting above: that no CHECK constraint, view or function compares a business date against
   `CURRENT_DATE`. It is a catalogue query, it is three lines, and it fails the moment a ninth
   straggler is added.
4. **Keep the suite honest about its own clock.** A test that needs "today" should take it from
   `public.business_date()`, not from `current_date` and not from `new Date()`. The three
   recovery-action tests take it from Node, which is why they agree with the database only by
   coincidence.

Do the gate run inside 21:00–24:00 UTC as §12b asks as well — it is the real condition, and
it costs one scheduling decision. But (1) to (3) are what make it repeatable.

---

## 7. What to carry into the integration, and what is missing now

The integration head carries `d05539f` and **none** of the six commits after it.

| Needed | State at `411abd1` |
| --- | --- |
| The correction, 4 application files | **Present** |
| `[FM-2]` till fix | **Present**, implemented independently — `chooseMainTill`, which fails loudly instead of falling back. Better than mine; keep theirs |
| `agency-money` branch/till probe | **Present** |
| **`[FM-7]`, the float-reading restoration** | **Absent** — this is why `:484` is red, and it will stay red at any hour until it lands |
| The D10 manual chapter and 31 captures | **Absent** |

Taking `913000c`'s `[FM-7]` is a test-only change: no application file, no migration, no
privilege. It can be taken on its own.

---

## 8. The manual material, and a numbering collision that is now resolved

Both withdrawal fee modes are documented in §9 of the chapter, and every figure in it was
checked against the shipped product rather than from memory:

| Documented | Source |
| --- | --- |
| `No fee on this transaction` | `record-form.tsx:547` |
| `Deducted from the payout — the customer receives the amount less the fee` | `lib/domain/agency.ts:83` |
| `Collected separately — the customer receives the whole amount and pays the fee` | `lib/domain/agency.ts:85` |
| `Enter the fee being deducted or collected, or say that there is no fee on this transaction.` | `lib/validation/agency.ts:171` |
| `What crosses the counter` | `record-form.tsx:600` |

The arithmetic in both worked examples matches the independent reconciliation in
`PHASE-7-HANDOVER.md` §12.4 leg for leg — 45,400 out on one cash movement against 52,700 out
and 2,300 back on two, with the float and 4570 identical in both.

**The collision.** The chapter was written taking K-85 onward as free. Integration extended the
plan on 7 December with **K-85 Payment method register** and **K-86 Float reconciliation**, so
the reserved range is K-70 to K-86 — and this chapter captures both of those screens itself.
K-85 named a different screen in each document, which is how a manual ends up with the wrong
picture under the right caption.

Resolved on this branch by honouring the plan: the payment-method register takes the plan's
**K-85**, the float reconciliation its **K-86**, no second number is issued for either, and
*Register a service* moves to the vacated **K-89**. **K-87 and K-88 do not move** — they are the
correction's own evidence and §9 cites them. 31 register rows, no duplicates, 32 figure
references, all resolving, no orphan files.

So the plan needs **fourteen** rows added, K-87 to K-100, not sixteen. They are listed ready to
apply in `PHASE-7-ACCEPTANCE-DECISIONS.md` §5.2. That edit is not made here:
`CLIENT-DOCUMENTATION-PLAN.md` lives on the integration branch.

---

## 9. What I did not do

No timezone migration, no change to any shared application file, no change to the integration
branch, no production access. The schema remedy is specified above and verified in a rolled-back
transaction and on a scratch table; writing it is the coordinator's, on a branch that can carry
a migration.

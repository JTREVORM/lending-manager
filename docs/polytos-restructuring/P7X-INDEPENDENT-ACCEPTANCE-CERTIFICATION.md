# POLYTOS — Independent Acceptance Certification (Track C / Claude 3)

**Certified commit** `7db8b2db9c8a4f971f927f4673cedb963302c0d0`
**Branch it was taken from** `origin/claude/pensive-heisenberg-rqm0mc`
**Documentation checkpoint reassessed** `db35a70b614108ec6a82eac6d73511887fb53fb0`
**Executed** 8 December 2026, 07:05–07:31 UTC · **Verdict below in §1**

Everything in this document was run by this session against the exact candidate, in a
container that performed no part of the integration. Where a result is weaker than it
looks, or where a figure in an existing document does not match what was measured, it
says so. Nothing in the application, the schema, the tests or any shared branch was
modified.

---

## 1. Verdict

> # SOFTWARE: GO · DEPLOYMENT: NO-GO
>
> **The software is independently certified on `7db8b2d`.** The P7X acceptance suite was
> executed independently for the first time and passes outright. The QA-D7, QA-D8 and
> QA-D9 corrections are all genuinely corrected, not merely green. Both withdrawal fee
> modes behave as the decision requires. The timezone correction accepts a business-today
> date and refuses a business-tomorrow one, on both sides of the boundary. The corrected
> database tests kept every financial assertion they had. The book reconciles, and it
> reconciles against arithmetic computed here rather than against the project's own
> script alone.
>
> **The deployment is not certified, and nothing in this session changes that.** There is
> still no recovery point (condition 12), production has still never been read
> (condition 9), and condition 11 is measured during the release. Those three are the
> client's, exactly as the existing checklist says.
>
> **One new defect was found, and it is in the release procedure rather than the
> software:** `PRODUCTION-PREFLIGHT.md` numbers two different checks **P6** and two
> different checks **P7**. The checklist's condition 9 points an operator at "P6" for the
> constraint-validation count, and an operator reading the sheet in order reaches a
> different P6 first. Root cause and reproduction in §8. It is cheap to fix and it sits on
> the critical path, so it is reported immediately rather than filed.
>
> **One release-safety fact is recorded that no existing document states:** `vercel.json`
> carries `git.deploymentEnabled.main = true` on `main` *and* on the candidate, so landing
> the candidate on `main` **is** a production deployment of the application, performed by
> the push itself and not gated by CI — while the 22 pending migrations are applied by a
> separate step. §9.

---

## 2. The candidate is the candidate

| Check | Result |
| --- | --- |
| `7db8b2d` exists and is reachable | only from `origin/claude/pensive-heisenberg-rqm0mc` |
| Checked out | `git worktree add --detach`, `git rev-parse HEAD` = `7db8b2db9c8a4f971f927f4673cedb963302c0d0` |
| Working tree at checkout | clean, `git status --porcelain` empty |
| Only tracked file modified by this session's runs | `tests/e2e/harness/fixtures.json`, which the harness's own seed rewrites on every `stack.sh up`. No file under `app/`, `lib/`, `components/`, `supabase/`, `tests/**/*.spec.ts`, `tests/db/`, `scripts/`, `config/` or `types/` was touched |
| The 7 commits between `7db8b2d` and `db35a70b` | `git diff --name-only 7db8b2d db35a70b` filtered for anything outside `docs/` and `work/` returns **nothing**. Every later commit is documentation, evidence PNGs and three `work/*.json` reports. **The certified commit is the last commit carrying application, schema or test code**, so the documentation checkpoint describes the same software |

### The CI run, verified against the SHA rather than quoted

`gh api .../actions/runs/47996216171` — `head_sha` is `7db8b2db9c8a4f971f927f4673cedb963302c0d0`,
`conclusion` `success`, `run_attempt` 1, `created_at` 05:41:22Z, `updated_at` 06:32:12Z.
All four jobs, each carrying the same `head_sha`:

| Job | Conclusion | Wall time |
| --- | --- | --- |
| checks, unit/integration, build | success | 4.5m |
| security release rehearsal (PostgreSQL 17, real Auth) | success | 3.3m |
| database (real PostgreSQL) | success | 8.4m |
| browser E2E (production build, fresh seed) | success | 50.5m |

The browser job's own log, read rather than summarised: `Running 1756 tests using 1 worker`
… `1562 passed (45.8m)` … `194 skipped`, and no failure line. **Condition 5 is confirmed
on the certified SHA.**

**The limit the checklist states is real and is confirmed here.** The run spanned
05:41–06:32 UTC, entirely outside the 21:00–24:00 UTC window, so by itself it is not
evidence that the window is fixed. That evidence is in §6, and it is deliberately not a
CI result.

### What the 194 skips are, counted from the log rather than described

| Spec | Skipped | Where it was actually run |
| --- | --- | --- |
| `phase7-acceptance.write.spec.ts` | 36 | **here, §4** — needs `E2E_P7X=1` |
| `navigation.spec.ts` (mobile) | 30 | structural, desktop covers the same routes |
| `opening-business.write.spec.ts` | 19 | its own stack; coordinator's run |
| `real-auth.release.spec.ts` | 16 | the security release rehearsal gate |
| `document-storage.write.spec.ts` | 16 | **here, §10** — needs Docker |
| `member-loans.spec.ts` | 5 | open-decision guard |
| `hydration-gate.spec.ts` | 2 | structural |
| `portal.spec.ts` | 1 | structural |
| **Total** | **194** | none counted anywhere as a pass |

**A counting convention worth stating, because it makes two figures look wrong when they
are not.** The project's documents quote "P7X 43 of 43" and "document-storage 23 passed".
A Playwright invocation of either project also runs the shared `setup` project's **7**
sign-in steps. So 43 = 7 setup + **36** P7X scenarios, and 23 = 7 setup + **16**
document-storage tests — which is exactly why CI's skip list shows 36 and 16. Both
documented figures are correct; they are invocation totals, not scenario counts.

---

## 3. Environment, and what it could and could not reproduce

| | |
| --- | --- |
| Node | v22.23.5 |
| PostgreSQL | 16.15 — **CI's security rehearsal uses 17**; see §11 |
| PostgREST | 12.2.3, the real binary, same version CI downloads |
| Docker | 29.9.3, daemon started in this container |
| Object store | `supabase/storage-api:v1.28.3`, real service, `STORAGE_BACKEND=file` |
| Browser | Chromium via the pre-installed Playwright |
| Production | **not contacted, at any point** |

---

## 4. P7X — the independent acceptance execution (assignment 2)

The existing checklist's §4 says plainly: *"Not that the P7X result is independent… The 43
of 43 was run by the author of the integration, which is weaker evidence."* This closes
that gap.

**Before believing any result, the trap the checklist names was cleared.**
`tests/e2e/harness/fixtures.json` was written by *this* stack's own seed at 07:10:23, and
two ids taken from it were read back out of the live database: loan
`18d24dd9-…21336` present, client `cafa7633-…66ac1` present. The manifest and the
database agree, so neither a pass nor a failure would have been a fixture artefact.

```
E2E_P7X=1 npx playwright test --project=desktop \
  tests/e2e/specs/phase7-acceptance.write.spec.ts
```

> ### 43 passed (2.5m) — 0 failed, 0 skipped, 0 flaky
> **36 acceptance scenarios** (P7X-01 … P7X-25, including the lettered sub-scenarios
> 01b, 04a–04c, 05a–05c, 06a, plus the three §6 follow-up inspections QA-S1, QA-S2,
> QA-S3) **and the 7 shared sign-in setup steps.**

Every scenario is driven through the real screens as the real roles against the
production build, on an isolated database. Scenarios of particular note that passed:

- **P7X-25 / QA-D1** — the money page opens for a provider in an Owner-made Mobile Money
  category. This is the defect the *previous* assessment had open; it is closed, and
  closed by behaviour rather than by reading the diff.
- **P7X-02, P7X-20, P7X-21, P7X-22** — the authorization refusals: a lending account as a
  commission account refused, a seeded system category's revision refused or audited, and
  the Manager refused both category and payment-channel creation.
- **P7X-04b** — SD001, the Manager cannot approve terms they registered themselves.
- **P7X-11, P7X-14** — a transaction outside a service limit refused *naming the limit*,
  and a withdrawal larger than the float refused.
- **P7X-06, P7X-12, P7X-13** — per-line float segregation: two lines carrying their own
  low-balance floors, a top-up raising one line and recognising no income, and trading
  drawing the float down line by line.
- **P7X-15, P7X-16, P7X-17** — the commission the terms state, a settlement that
  discharges the receivable without recognising income twice, and the agency position
  reconciling to a zero variance with the trial balance still tying.
- **P7X-18, P7X-19** — retirement keeping history and taking no new work, and stating the
  payable when the provider is still owed money.

**Condition 1's and condition 4's remaining weakness is now closed: the P7X result is
independent.**

---

## 5. QA-D7 — independently verified, and *closed* (assignment 3)

QA-D7 recorded two red browser tests on the earlier candidate `9f3e9f2`, both of them test
defects rather than product faults, and it refused to call the control proven.

### Item 1 — `[FM-2] a fee deducted from the payout posts one cash movement`

Run on a **freshly recycled stack** (the stack was taken down and brought back up, so P7X's
global writes could not colour the result):

```
npx playwright test --project=desktop tests/e2e/specs/withdrawal-fee-mode.write.spec.ts
→ 14 passed (17.9s)   [7 setup + FM-1 … FM-7]
```

**Root cause of the original red confirmed as a test defect, and confirmed fixed at the
cause.** QA-D7 found the spec asserting against `1320.DEMO_MTN.BR2601` while the posting
correctly landed on `…BR2601.T7`, because a scenario running earlier had opened a second
DEMO_MTN till and the spec took `option:first-child`. On the candidate the spec names the
till — `const TILL = /^main —/` — so the account the figures belong to is asserted rather
than whichever till sorts first. The expectation no longer depends on run order.

### Item 2 — the branch-mismatch scenario, and the vacuity QA-D7 warned about

This is the one that needed care, because QA-D7's finding was not *"the test fails"* but
*"the test cannot fail for the reason it was written"* — it set an unnamed `<select>`'s DOM
value, which React never submits, so the mismatch was never transmitted and the refusal was
never exercised.

**The markup QA-D7 identified is still exactly as it described it.** On the candidate,
`components/agency/record-form.tsx:421` is `<input type="hidden" name="branchId" …>` and the
`<select>` at 422–427 carries `ref`, `id`, `required`, `value` and `onChange` and **no
`name`**. So a DOM write to the select still reaches nothing that is submitted.

**But the spec was corrected at the cause, and is no longer vacuous.** On the candidate
`tests/e2e/specs/agency-money.write.spec.ts:1445` writes to
`input[name="branchId"]` — *the hidden input that actually carries the value* — and the
scenario then asserts both the visible refusal (`/different branch|no active till/i`) and
that `transactionBranch(refMix)` is `null`, i.e. that no row survived. The mismatch is
genuinely transmitted and the database trigger genuinely refuses it.

```
npx playwright test --project=desktop tests/e2e/specs/agency-money.write.spec.ts \
  -g "the operating branch"
→ 9 passed (13.6s)
```

**The same control is independently proven at the database layer**, so the browser evidence
is corroborated rather than relied upon alone: `tests/db/agency-transaction-engine.test.ts:2241`
— *"refuses a till that belongs to a different branch than the one named"* — asserts the
refusal, the message and that **no row survives**; the `agency-engine` project ran **78 of
78** here (§6), inside the reproduced window.

> **QA-D7 is closed on `7db8b2d`.** Both tests pass, both passes are non-vacuous, and the
> cross-branch control is proven twice over. QA-D7's own note that *"the browser evidence
> for it has lapsed"* no longer applies.

---

## 6. QA-D8 and QA-D9 — independently verified (assignments 3, 5, 6)

### QA-D8: the schema now asks the business, read out of a live database

`supabase/migrations/20261208060000_the_calendar_date_is_the_business_date.sql` corrects
eleven expressions in ten objects. Verified by querying the **catalogue of a database
rebuilt from all 258 migrations**, not by reading the migration:

```
loan_business_trading_since_past              CHECK ((trading_since IS NULL OR trading_since <= business_date()))
loan_collateral_valued_not_future             CHECK ((valued_on <= business_date()))
loan_recovery_actions_action_date_not_future   CHECK ((action_date <= business_date()))
loan_salary_employment_started_past            CHECK ((employment_started_on IS NULL OR employment_started_on <= business_date()))

agency_transactions.transaction_date   default business_date()
loan_recovery_actions.action_date      default business_date()
```

and a sweep of `pg_constraint` for CHECK definitions still matching `\mCURRENT_DATE\M` in
schema `public` returns **0**. The migration carries its own sweep over functions, views,
CHECK constraints and column defaults and raises if a twelfth is ever added, and it asserts
that `guarantor_candidates` stayed STABLE/INVOKER, `loan_guarantors_check_eligibility`
stayed DEFINER, and both recovery views stayed `security_invoker=true`. That block executed
on every rebuild performed in this session:

> `NOTICE: Phase 10: the calendar date is public.business_date() in all eleven places that
> asked the host. Two age tests, two recovery views, four not-future CHECK constraints and
> two column defaults.`

**The one departure from QA-D8's recommendation is an improvement, and it is measured.**
QA-D8 proposed restating the zone inline and concluded the pinned clock *"cannot prove the
constraint half"*. The implementation calls `public.business_date()` from the CHECK instead.
PostgreSQL does not enforce volatility on a CHECK expression, so this works — and because
`business_now()` honours `app.business_now` on a table-owner session, **the constraints are
now reachable by the pin too**:

```
PGOPTIONS="-c app.business_now=2026-12-08T22:30:00Z"
  current_date = 2026-12-08 | business_date() = 2026-12-09 | is_table_owner_session() = true
```

The window is therefore reproducible at any hour for the constraints as well as the views,
which is the property QA-D8 said the better fix should have.

**QA-D8's third finding is confirmed still open, and is correctly recorded rather than
closed.** SQLSTATE `23514` still maps through `lib/db-errors.ts` to a sentence that names a
loan when the officer was recording a telephone call. The cause is gone so the sentence no
longer appears *for this reason*; the mapping is unchanged, and the documents say so.

### Assignment 5 — the correction refuses the genuinely future and accepts the valid

`tests/db/business-date-boundary.test.ts` asserts every claim **twice**: once where the
session date and the business date agree, and once where the business date is a day ahead —
so a correction that merely inverted the defect would fail the first half. It moves no
clock: it drives the condition with a fixed-offset session zone, or failing that with the
configured business zone, and **fails loudly naming both dates if neither lever worked**, so
nothing is silently skipped. Every statement runs in a rolled-back transaction.

The four accept/refuse pairs, each run on both sides:

| Claim | Both sides |
| --- | --- |
| accepts a recovery action dated the business today | pass |
| **refuses** a recovery action dated the business tomorrow (`…_action_date_not_future`) | pass |
| accepts a collateral valuation dated the business today | pass |
| **refuses** a collateral valuation dated the business tomorrow (`…_valued_not_future`) | pass |
| accepts a trading-since date of the business today | pass |
| **refuses** a trading-since date of the business tomorrow (`…_trading_since_past`) | pass |
| accepts an employment start of the business today | pass |
| **refuses** an employment start of the business tomorrow (`…_employment_started_past`) | pass |

plus: a row written with no date belongs to the business day; an age is counted in the
business's calendar; a promise is judged by the day the business is having; the levers
themselves work and leave neither timezone changed behind them; and the catalogue sweep.

> **35 of 35 passed.** A business-today date is accepted and a business-tomorrow date is
> refused by name, inside the window and out of it.

### The window, reproduced across every database project

The session's own timezone was set a day behind the business date — `PGTZ=Etc/GMT+12`,
giving `current_date = 2026-12-07` while `business_date() = 2026-12-08` — which *is* a UTC
session during the window, and which does not disturb the seed the way pinning the business
clock forward would.

```
PGTZ=Etc/GMT+12 npx vitest run --project db
  → 92 files, 2121 passed, 0 failed (116.66s)

PGTZ=Etc/GMT+12 npm run test:db
  → 23 projects, 116 files, 2920 passed, 0 failed   (exit 0)
```

| Project | In-window | | Project | In-window |
| --- | --- | --- | --- | --- |
| db | 2121 | | agency-services | 14 |
| agency | 66 | | capital-funding | 50 |
| agency-engine | 78 | | agency-banking-float | 12 |
| agency-security | 21 | | agency-commission-daily | 10 |
| agency-settlement | 81 | | shared-till | 6 |
| agency-money | 123 | | seed | 18 |
| agency-cash-banking | 29 | | seed-reuse | 15 |
| agency-staff | 27 | | seed-member-loans | 24 |
| agency-provisioning | 48 | | seed-benefits | 25 |
| agency-provider-categories | 37 | | membership-settings | 38 |
| payment-channels | 28 | | **withdrawal-fee-modes** | **12** |
| | | | clean-slate | 37 |
| | | | **Total** | **2,920** |

> **This independently reproduces the coordinator's "2,920 of 2,920 in the reproduced
> window" claim, to the test.** The plain-UTC half of that claim is independently
> corroborated by CI's own `database` gate on this SHA, which was green at 05:50 UTC.
> **Condition 10's window evidence holds.**

### QA-D9: the corrected tests kept every financial assertion (assignment 6)

First, an attribution correction worth recording: the commit that carries these fixes on
the candidate's lineage is **`f2280f9`**, not `f6f281f`. `f6f281f` ("Take a business date,
not the server's date, in four fixtures") is **not an ancestor of `7db8b2d`** — it lives on
another branch. Anyone verifying this by looking for `f6f281f` would conclude the fixes are
missing. They are present, by way of `f2280f9`.

`f2280f9` touched **seven** test files, not QA-D9's four. Each was checked by normalising
`public.business_date()` back to `current_date` on both sides and diffing, so that only
changes which are *not* date expressions survive:

| File | Non-date changes | What they are |
| --- | --- | --- |
| `agency-settlement.test.ts` | **0** | — |
| `separation-of-duties.test.ts` | **0** | — |
| `reconciliation-as-of.test.ts` | 5 lines | Prettier re-wrap only |
| `money-movement.test.ts` | 71 lines | Prettier re-wrap only — `public.business_date()` is longer than `current_date`, so call arguments re-flowed. Every amount identical: 100, 1 000, 1 000 000, 100 000, 0, 500 000, 250 000, 30 000, 600 000 |
| `dashboard-attention.test.ts` | 24 lines | Prettier re-wrap only |
| `cash-sufficiency.test.ts` | 10 lines | **one comment** rewritten, explaining why the deposit's own date is read back instead of recomputed |
| `security-and-recovery.test.ts` | 17 lines | one import, and four places where `new Date().toISOString().slice(0, 10)` — a **UTC** date computed in JavaScript — became `await businessToday()`, read from the database. This is a correction in the right direction, not a weakening |

And the counts, before and after, for all seven:

| File | `it()` before → after | skip markers before → after |
| --- | --- | --- |
| agency-settlement | 81 → 81 | 2 → 2 |
| cash-sufficiency | 32 → 32 | 2 → 2 |
| dashboard-attention | 9 → 9 | 2 → 2 |
| money-movement | 32 → 32 | 2 → 2 |
| reconciliation-as-of | 9 → 9 | 2 → 2 |
| security-and-recovery | 37 → 37 | 2 → 2 |
| separation-of-duties | 9 → 9 | 2 → 2 |

(The 2 markers per file are the constant `hasDatabase ? describe : describe.skip` guard, in
both versions.)

> **No test was deleted, skipped, loosened or re-pointed, and not one monetary figure,
> expected balance or refusal message changed.** The corrections are date expressions,
> formatting that followed from them, one comment, and one move of a date computation from
> a UTC JavaScript slice to the database's own business date. QA-D9's warning that *"the
> converse trap is the same size"* does not apply here.

**QA-D9's latent finding stands and is not closed.** `current_date` still appears in many
database test files; only the assertions that straddle the boundary fail, and the rest are
one edit away. The convention QA-D9 asked for — *a fixture dates its writes with
`public.business_date()`* — is now enforced for the schema by the migration's sweep but is
**not** enforced for test fixtures. That is a durable maintenance risk, not a release
blocker, and the in-window run above is the thing that would catch the next one.

---

## 7. Both withdrawal fee modes (assignment 4)

Verified twice, through two independent layers.

**Through the browser, on a freshly recycled stack** — `withdrawal-fee-mode.write.spec.ts`,
**14 passed**:

| | |
| --- | --- |
| **FM-1** | the counter offers **no** fee mode where the database refuses one — the screen asks the question the way `create_agency_transaction` asks it |
| **FM-2** | **deducted** — a fee taken off the payout posts **one** cash movement for the net |
| **FM-3** | **collected separately** — posts **two**, in opposite directions |
| **FM-4** | the general ledger and the trial balance **tie after both** |
| **FM-5** | a reversal mirrors **both** cash movements, not the net |
| **FM-6** | a zero-fee withdrawal keeps its single cash line, and a deposit is untouched (a deposit takes the fee on top and carries no mode) |
| **FM-7** | the seeded float reading is handed back the account it describes |

**Through the database, inside the reproduced window** — the `withdrawal-fee-modes`
project's independent acceptance suite, **12 of 12 passed** (§6). This is Track C's own
acceptance of decision OD-5, written against the correction rather than by its author, and
it includes `[FM-UI]`, the assertion that was *correctly red* on the QA branch before the
screen existed and is green here.

The integration resolution the fee-mode work needed is also confirmed in place on the
candidate: `withdrawal-fee-modes.acceptance.test.ts` is **both** excluded from the shared
`db` project **and** given a project of its own — the two-sided fix without which the suite
poisons every sibling that counts providers or reads `branch_cash_position`.

> **Both modes behave as OD-5 requires, at both layers, and NULL is not a third mode.**

---

## 8. Reconciliation of financial balances, computed here (assignment 7)

The project's own harness was run first, on a coherent end-to-end book in a database of its
own (`lending_cert`, rebuilt from all 258 migrations):

```
npm run certify:financial
→ 46 identities checked: 44 pass, 2 explained, 0 vacuous, 0 fail
```

The two "explained" were read rather than accepted: both are composition differences, each
named and each cross-checked by account type instead of by document — expense GL accounts
also carry benefit payouts and meeting-fine write-offs, and income GL accounts also carry
loan interest and penalties. Neither is a discrepancy. **`0 vacuous` matters as much as
`0 fail`:** it is the gate that stops a book with no loans in it from "certifying" eleven
loan identities by having no subject rows.

**Then the same book was reconciled independently, with arithmetic written here.**

| Check | Result |
| --- | --- |
| Trial balance | debits **22,847,456** = credits **22,847,456**, difference **0** |
| Journal entries whose lines do not balance | **0** |
| Journal lines with no entry | **0** |
| Lines carrying both a debit and a credit | **0** |
| Negative debit or credit amounts | **0** |
| `trial_balance` view | debits 22,847,456 = credits 22,847,456 |

**The accounting equation, closed exactly:**

```
assets 7,215,695  =  liabilities 2,166,900 + equity 4,303,057 + income 765,738 − expenses 20,000
residual = 0
```

**Control accounts tied to their subsidiary ledgers:**

| Control | GL | Subsidiary | Tie |
| --- | --- | --- | --- |
| Loans Receivable `1200` | 4,096,571 | `loan_balances.principal_remaining` 4,096,571 | **exact** |
| Member Savings `2100` | 2,090,000 | `member_savings_balances.balance` 2,090,000 | **exact** |
| Agency float `1320.*` | 1,480,000 | `agency_float_balances.balance` 1,480,000 | **exact** |
| Agency Commission Receivable `1310` | 20,250 | `agency_commission_summary` 20,250 | **exact** |
| Branch cash `1010-*`,`1020-*`,`1030-*` + `1320.*` | 3,098,874 | `branch_cash_position` 3,098,874 | **exact** |

The last row needed decomposing before it tied, and is recorded so the next reader does not
mistake it for a break: `branch_cash_position` treats `agency_float` as one of its cash
kinds, so it carries the 1,480,000 of electronic float alongside the 1,618,874 of branch
cash. Matched by composition, it is exact.

### One observation from this reconciliation — not a defect, recorded so it cannot become one

`agency_commission_line_balances.commission_outstanding`, summed across lines, is **26,250**
against GL `1310`'s **20,250** — a 6,000 difference. Root cause, traced: GL 1310 carries
`agency_transaction` +27,675, `agency_transaction_reversal` −1,425 and
`agency_commission_settlement` −6,000. The view resolves a settlement to a line through
`agency_commission_settlements.float_account_id`, and that column is **NULL by design** for
a Phase 4C settlement paid into the branch's cash or bank — documented in
`20261115000700_agency_commission_payout.sql:70` in exactly those words. Such a settlement
belongs to a provider and branch, not to one agent line, so a per-line view has nothing to
attribute it to and the credit is dropped.

**There is no product impact, and that was checked rather than assumed:** the view is
referenced by no file under `app/`, `lib/` or `components/`, and the migration that creates
it ends `revoke all … from anon, authenticated`, so no application role can read it. The
screens use `agency_commission_summary`, which ties to GL 1310 **exactly** (table above).
It is a diagnostic view used only by tests. It is recorded here so that if a future report
is ever built on it, the gap is already known.

---

## 9. The new defect — in the release procedure (reported immediately)

**`PRODUCTION-PREFLIGHT.md` numbers two different checks `P6`, and two different checks
`P7`.**

Reproduction, at the documentation checkpoint `db35a70b`:

```
$ git show db35a70b:docs/polytos-restructuring/PRODUCTION-PREFLIGHT.md \
    | grep -nE '^#{2,3} P[0-9]+'
 66:### P1 — the migration ledger, which settles the 236 question
105:### P2 — how much of the schema the migrations will overwrite
133:### P3 — is anything in flight right now
152:### P4 — the operational records the release must preserve
180:### P5 — the identities that must survive
193:### P6 — the settings the business has chosen
204:### P7 — the running build, from outside
215:### P6 — whether the four re-added CHECK constraints will validate on production's rows
279:### P7 — whether the production clock is inside the vulnerable window right now
```

**Root cause.** Commit `b9b3f10` ("The same defect found twice, and the preflight check that
could stop the release") appended two new checks to the end of the sheet, continuing from
P5 instead of from the P7 already present. The file's own preamble has drifted with it:
line 40 says *"P6 reads the trading state"*, which describes neither P6 — the trading state
is P3's question.

**Why it matters rather than being a typo.** `RELEASE-READINESS-CHECKLIST.md` condition 9
sends the operator to *"`PRODUCTION-PREFLIGHT.md` **P6**"* for the row count that decides
whether the four re-added CHECK constraints will validate, and the second P6 describes
itself as *"the one most likely to stop the release"*. An operator reading the sheet in
order reaches "P6 — the settings the business has chosen", runs it, and can reasonably
record P6 as done. The check that protects the migration from aborting mid-transaction is
then skipped — and it is skipped silently, which is the property that makes it worth
reporting now rather than filing.

**Severity: medium. Not a software defect — the application, the schema and the migration
are unaffected — and not release-blocking in itself, because condition 12 blocks the
release anyway.** The remedy is a renumber (the new checks become P8 and P9, or the sheet is
renumbered end to end), plus the one stale cross-reference at line 40. It is **not corrected
here**: the sheet lives on the shared branch, and this session was instructed not to modify
it.

---

## 10. Document-storage acceptance, re-run on the exact candidate (assignment 8)

Docker was not running in this container, but it could be started, so this was executed
rather than reported as unavailable.

```
E2E_STORAGE=1 bash tests/e2e/harness/stack.sh up
npx playwright test --project=document-storage
→ 23 passed (18.5s)   [7 setup + 16 document-storage]
```

Against `supabase/storage-api:v1.28.3` — the real service, `/version` answering `1.28.3`,
`/status` 200 — brought up *before* the project's migrations so the real storage schema is
installed by the service itself and the migrations go on top, which is the order a hosted
project is already in.

**The bytes were verified to exist, not inferred from a green test:** 14 rows in
`storage.objects` across three buckets (`client-documents`, `loan-documents`,
`benefit-documents`), and **5 object files, 108 KB**, on the volume mounted into the
container, at real paths such as
`client-documents/clients/127c39ad-…/id/c9028b89….pdf/18685dce-…`.

What the 16 tests cover: an authorized upload and its retrieval through a signed URL; a
one-minute signed URL for an identity document; an executable disguised as a photograph
refused; a refusal that says what to do again; a replacement that does not destroy what it
replaced; the Secretary/Treasurer not offered the controls; a customer unable to reach a
staff-held object **even at its exact path**; an unauthenticated request reaching no object;
and immutability — the Owner cannot delete a stored client document, an existing object
cannot be replaced in place, and a path outside a known client folder is refused.

**One precision about the phrase "real object storage", so condition 6 is not read as more
than it is.** The backend is `STORAGE_BACKEND=file`: the real Supabase Storage API, its real
schema, its real RLS policies and its real signed-URL path, with the bytes on a local
volume. It is **not** an S3-compatible object store. Every authorization and lifecycle
behaviour the tests assert is exercised against the real service; what is not exercised is
an S3 driver. A hosted apply additionally involves real S3, real `auth` and real roles.

> **Condition 6 is independently confirmed on `7db8b2d`.**

---

## 11. What this certification does NOT claim

- **Not** that production is at migration 236. Never read. What *was* read is the
  repository: `origin/main` carries **236** migrations and the candidate **258**, so the
  pending set is **22**, which matches condition 9's figure. That raises confidence in the
  assumption; it does not turn it into a fact. `PRODUCTION-PREFLIGHT.md` P1 is still what
  settles it, and nothing in it has been executed.
- **Not** that a production apply will succeed. Rehearsed only on local PostgreSQL 16 with
  the harness's Supabase shim.
- **Not** a re-run of the `security release rehearsal` gate. It needs **PostgreSQL 17** and
  a pinned real Auth binary; this container has PostgreSQL **16.15** only. That gate's green
  on this SHA is verified through CI (§2) and was not reproduced here.
- **Not** a re-run of the full browser gate's 1,756 tests. Duplicating the coordinator's
  regression suite was explicitly out of scope; its conclusion is verified against the SHA
  and read out of its own log instead.
- **Not** a plain-UTC re-run of the whole database suite. CI's `database` gate on this SHA
  is that run, independently verified. What CI cannot give — the in-window run — is what was
  done here.
- **Not** that branch protection on `main` requires the four gates. `gh api
  .../branches/main/protection` returns **403 Resource not accessible by integration** from
  this container, so the one stated safeguard on an automatic production deployment could
  **not** be verified. See §12.
- **Not** that a recovery point exists. It does not.
- **Not** production readiness, which §11 of the order forbids declaring.

---

## 12. A release-safety fact no existing document states

`vercel.json` on the candidate is **byte-identical** to `vercel.json` on `origin/main`, and
both carry:

```json
"git": { "deploymentEnabled": { "main": true } }
```

Commit `237c6cb` on `main` ("Let a push to main deploy to production") set it, and says in
its own message: *"Vercel reads this file from the commit it is deploying, so this push is
itself the first automatic production deployment… CI runs on this commit in parallel with
that deployment rather than gating it."*

Three consequences the release documents do not draw:

1. **Landing the candidate on `main` is the production deployment.** The checklist treats
   deployment as step 8, under a separate authorization. The repository is configured so
   that the merge performs it. Fast-forwarding `polytos-integration` is safe; a subsequent
   merge of that branch into `main` is not a staging step.
2. **It would deploy the application ahead of its schema.** Vercel deploys code; the 22
   pending migrations are applied by a separate, manually authorized step. A merge to
   `main` would therefore put the 258-migration application in front of a 236-migration
   database — including every F16/F17 register, the agency provider-category and
   payment-channel registries and the business-date correction. That is a version skew, and
   it would happen with **no recovery point** and with production never having been read.
3. **The one stated safeguard could not be verified from here.** `237c6cb` says *"the gate
   is the branch protection on main"*, and this container is refused read access to that
   setting (403). So whether the four gates in fact block a merge to `main` is **unverified**.

**Recommendation, and it is cheap:** before the candidate goes anywhere near `main`, either
confirm that branch protection on `main` requires all four gate conclusions, or set
`deploymentEnabled.main` to `false` until the recovery point of condition 12 exists and the
migrations have been applied. This is a configuration decision for the client and the
release operator, not a code change, and **nothing was changed here.**

---

## 13. Release-readiness checklist, reassessed independently (assignment 9)

Assessed against the certified commit `7db8b2d`. Changes from the checklist at `db35a70b`
are marked.

| # | Condition | Independent assessment | Basis |
| --- | --- | --- | --- |
| 1 | Phase 7 certified | ⚠️ **SATISFIED IN SUBSTANCE — and its stated weakness is now removed** | The integrated result is evidenced, and the one piece the checklist called *"not independent"* — P7X — **is now independent: 36 of 36 scenarios, run here (§4)**. What remains is a declaration Claude 2 never made about its own branch. No track can issue that on another's behalf; it is the client's to waive |
| 2 | Final integration complete | ✅ **SATISFIED** | Not re-derived — outside an acceptance remit. Spot-confirmed: 258 migrations in the tree, and the withdrawal-fee integration resolution present on both sides (§7) |
| 3 | Phase 9 complete | ✅ **SATISFIED** | Accepted on the coordinator's record; not independently re-run |
| 4 | Phase 10 complete | ✅ **SATISFIED** | 69 of 69 accepted on the coordinator's record. The **P7X half is now independently executed** (§4) |
| 5 | Four CI gates green on the final release | ✅ **SATISFIED — confirmed against the SHA** | Run 47996216171, `head_sha` = `7db8b2d`, four jobs all `success`; browser log read: 1,756 / 1,562 passed / 194 skipped / 0 failed (§2). The stated window caveat is real and confirmed — and §6 supplies the window evidence CI cannot |
| 6 | Real document upload verified | ✅ **SATISFIED — independently re-run on this candidate** | 16 tests + 7 setup = 23 passed against real `storage-api` v1.28.3, bytes verified on disk (§10). Precision added: file backend, not S3 |
| 7 | Fresh business setup verified | ✅ **SATISFIED** | Accepted on the coordinator's record (`opening-business` 19, `fresh-install` 12, Phase 10 Scenario A); not re-run here |
| 8 | Financial reconciliation passed | ✅ **SATISFIED — independently reproduced and independently recomputed** | 46 identities, 44 pass / 2 explained / 0 vacuous / 0 fail; plus a trial balance, an accounting equation and five control-account ties computed here, all exact (§8) |
| 9 | Combined migration upgrade verified | ⚠️ **SATISFIED IN REHEARSAL ONLY — unchanged, and one procedural defect found** | 258 in the tree, 22 pending, verified from the repository. Production never read. **The sheet condition 9 points at has two checks numbered P6 (§9)**, so the check most likely to stop the release can be skipped silently |
| 10 | No unresolved critical or high-severity defects | ✅ **SATISFIED — independently verified, by behaviour** | The timezone defect is corrected in the live catalogue, and **2,920 of 2,920 database tests pass inside the reproduced window** (§6). QA-D7 is **closed**, and closed non-vacuously (§5). QA-D8 is bounded to the schema and corrected. QA-D9's corrections changed **no financial assertion** (§6). Two recorded-not-corrected items confirmed still open and correctly recorded: the `23514` message, and the hardcoded MTN/Airtel low-balance field labels. QA-D3 is deferred by the client |
| 11 | Production identities preserved | ❌ **CANNOT BE SATISFIED BEFORE THE RELEASE** | Measured at the release by its nature. Unchanged |
| 12 | Release and recovery procedures approved | ❌ **NOT SATISFIED — and §12 makes it more urgent, not less** | No recovery point exists, against function bodies a redeploy cannot restore. **And a merge to `main` auto-deploys (§12)**, so the gap between "certified" and "deployed" is one merge wide |

### Count

| | |
| --- | --- |
| ✅ Satisfied | **8** — conditions 2, 3, 4, 5, 6, 7, 8, 10 |
| ⚠️ Satisfied with a stated qualification | **2** — conditions 1, 9 |
| ❌ Not satisfied | **2** — conditions 11, 12 |

**8 / 2 / 2 — the same arithmetic the coordinator reached, now with the independent
execution its own §4 and §5 said was missing.** Conditions 1 and 4 are qualitatively
stronger than they were: their one acknowledged weakness was that P7X had been run by the
author of the integration, and it has now been run by someone who did not perform the
merge.

### Two corrections to the checklist's own text

Both are stale prose rather than wrong measurements, and a client reading the document
cold would be misled by them:

1. **The verdict block still reads "NO-GO — and one blocking defect has been found", and
   gives as its first reason that *"Condition 10 is a real, pre-existing, release-blocking
   defect … It is the one item of development work left"*.** Condition 10 is now satisfied,
   by the checklist's own table three paragraphs later, and the same table says *"Nothing
   on this list is development work any more."* The headline verdict and its reasons were
   written before the correction landed and were not revised with the table.
2. **§4 "What is explicitly NOT claimed" still says *"Not that the four gates are green on
   the release commit. Three are green on `9f3e9f2`; the fourth is running, and the release
   commit is not yet pushed."*** All four are green on `7db8b2d`, which is pushed, and
   condition 5 says so. §4 also still says the P7X result is not independent, which this
   document supersedes.

The overall **NO-GO for deployment remains correct** — condition 12 alone is sufficient for
it. But it is correct for a different reason than the document gives, and the distinction
matters: there is no longer any development work on the critical path.

### The critical path, as it now stands

```
  software, independently certified on 7db8b2d        DONE  <- this document
        |
        v
  (12) procedures approved + a recovery point         THE CLIENT, overdue
        |
        v
  (9)  production read, read-only (P1 … and the
       mis-numbered constraint check of §9)           needs authorization
        |
        v
  §12  confirm branch protection on main, or turn
       deploymentEnabled.main off until release       release operator, cheap
        |
        v
   RELEASE  ->  (11) identities preserved, during it
```

### What can honestly be offered tomorrow morning

- **Demonstrate the full integrated system — recommended, and now on independent
  evidence.** P7X 36 of 36, both fee modes at two layers, 2,920 database tests inside the
  window, document storage against the real service, and a book that reconciles to a zero
  residual — none of it measured by whoever built it.
- **Release to production tomorrow — not available**, and this document refuses it for the
  same reason the coordinator's does: no recovery point, and production unread. §12 adds
  that the refusal has to be *operational* as well as documentary, because the deployment
  is one merge away rather than a deliberate separate step.

---

## 14. Defects and limitations, in one place

| | Finding | Severity | State |
| --- | --- | --- | --- |
| **1** | `PRODUCTION-PREFLIGHT.md` has two checks numbered **P6** and two numbered **P7**; condition 9 cites "P6" for the one that can stop the release. Root cause `b9b3f10`; stale cross-reference at line 40 | **medium** — release procedure, not software | **new, reported in §9, not corrected** (shared branch) |
| **2** | A merge to `main` auto-deploys the application; the 22 migrations apply separately; branch protection unverifiable from here (403) | **medium** — release safety | **recorded in §12**, configuration decision, nothing changed |
| **3** | `agency_commission_line_balances` does not tie to GL 1310 when a Phase 4C settlement exists | **informational** — diagnostic view, unused by the application, revoked from `authenticated` | **recorded in §8**, no product impact |
| **4** | `f6f281f` is not on the candidate's lineage; the QA-D9 fixes arrive via `f2280f9` | **informational** — would mislead a verifier | **recorded in §6** |
| **5** | SQLSTATE `23514` still reaches the user as "does not satisfy the rules configured for it" | **low** — QA-D8's third finding | **confirmed open and correctly recorded**, redesign excluded by scope |
| **6** | `current_date` remains in many database test fixtures; only straddling assertions fail | **low** — maintenance | **open**; the in-window run is the thing that catches the next one |
| **7** | Low-balance settings form labels two fields "MTN Mobile Money below" / "Airtel Money below" (`components/settings/rules-forms.tsx:274,282`) | **low** | **confirmed recorded, not changed** — write-once settings redesign, out of scope |
| **L1** | Security release rehearsal not reproduced — needs PostgreSQL 17, this container has 16.15 | limitation | CI-verified only |
| **L2** | Full browser gate not re-run — out of scope by instruction | limitation | CI-verified against the SHA, log read |
| **L3** | Production never contacted; the 236 baseline is corroborated from `origin/main` but not read | limitation | P1 still outstanding |
| **L4** | Document storage exercised on the real service with a **file** backend, not S3 | limitation | stated in §10 |

**No defect was found in the application, the schema or the financial arithmetic of
`7db8b2d`.**

---

## 15. Commands, so every figure above can be re-run

```bash
git worktree add --detach <dir> 7db8b2db9c8a4f971f927f4673cedb963302c0d0
export PATH="/usr/lib/postgresql/16/bin:$PATH"
npm ci
curl -fsSL https://github.com/PostgREST/postgrest/releases/download/v12.2.3/\
postgrest-v12.2.3-linux-static-x64.tar.xz | tar -xJ -C .e2e && chmod +x .e2e/postgrest
export E2E_POSTGREST="$PWD/.e2e/postgrest"

# P7X — independent acceptance                                   43 passed
bash tests/e2e/harness/stack.sh up
source <(bash tests/e2e/harness/stack.sh env)
E2E_P7X=1 npx playwright test --project=desktop \
  tests/e2e/specs/phase7-acceptance.write.spec.ts

# QA-D7 and both fee modes, on a recycled stack                  14 and 9 passed
bash tests/e2e/harness/stack.sh down && bash tests/e2e/harness/stack.sh up
npx playwright test --project=desktop tests/e2e/specs/withdrawal-fee-mode.write.spec.ts
npx playwright test --project=desktop tests/e2e/specs/agency-money.write.spec.ts \
  -g "the operating branch"

# the boundary, and every database project inside the window      2920 passed
export DATABASE_URL="postgresql://lending@127.0.0.1:5433/lending_test"
PGTZ=Etc/GMT+12 npx vitest run --project db          # 92 files, 2121
PGTZ=Etc/GMT+12 npm run test:db                      # 23 projects, 116 files, 2920

# financial reconciliation                                       44 pass, 2 explained
npm run certify:financial

# document storage, real service                                 23 passed
dockerd &
docker pull supabase/storage-api:v1.28.3
E2E_STORAGE=1 bash tests/e2e/harness/stack.sh up
E2E_STORAGE=1 npx playwright test --project=document-storage
```

---

## 16. Sign-off

| What | Signed |
| --- | --- |
| P7X acceptance, independently executed | **yes** — 36 of 36 scenarios on `7db8b2d`, by a session that performed no part of the integration |
| QA-D7, QA-D8, QA-D9 corrections independently verified | **yes** — and QA-D7 verified *non-vacuous*, which was its own open question |
| Both withdrawal fee modes | **yes** — browser and database, 14 and 12 |
| Timezone correction accepts the business today, refuses the business tomorrow | **yes** — 35 of 35, both sides of the boundary |
| Corrected database tests retain their original financial assertions | **yes** — no assertion, amount or count changed |
| Financial balances reconciled independently | **yes** — 46 identities, plus a trial balance, an accounting equation and five control ties computed here |
| Document-storage acceptance re-run on the exact candidate | **yes** — real `storage-api` v1.28.3, bytes verified |
| **Software verdict on `7db8b2db9c8a4f971f927f4673cedb963302c0d0`** | **GO** |
| **Deployment verdict** | **NO-GO** — conditions 9, 11 and 12 are the client's and the release operator's, and §12 must be settled first |
| Production readiness | **not declared.** The order forbids it, and this document does not |

Production was not contacted. Nothing was deployed. No application file, schema file, test
file or shared branch was modified.

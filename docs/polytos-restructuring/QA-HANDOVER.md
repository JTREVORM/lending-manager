# POLYTOS — Track C Independent QA Handover

**Written** 7 December 2026 · **Branch** `polytos-release-qa` · **Role** independent quality
assurance and operational acceptance, not application development.

This document is written so that a session with **no conversation history** can resume.
Everything needed to re-run the work is in §9 and §10. Read §1 and §4 first.

---

## 1. The one-paragraph state

The 25 Phase 7-dependent acceptance scenarios of `ACCEPTANCE-TEST-MATRIX.md` §7 — prepared but
never executed by any track — are now **implemented as executable browser tests and executed
end to end**: `tests/e2e/specs/phase7-acceptance.write.spec.ts`, **43 tests** — 40 covering all
25 scenarios, plus 3 for the §6 inspections §7 does not reach — run in one invocation against a
disposable local trial merge of integration `ed8b21d` + Phase 7 `3907cd1`. **38 passed, 5
failed in 5.3 minutes.** All five failures reproduce defects, not test faults: two are the same
confirmed application defect (QA-D1), one is a confirmed missing screen (QA-D2), one is a
specification gap (QA-D3), and one is a second instance of QA-D1's root cause found by the §6
sweep (QA-D5). A further defect, QA-D4, is a merge hazard found while building the trial merge.
**The independent release recommendation is NO-GO** (§8), on different and partly narrower
grounds than `RELEASE-READINESS-CHECKLIST.md` records — see `QA-RELEASE-REVIEW.md`.

---

## 2. Exact commits tested

| | Commit | Note |
| --- | --- | --- |
| **Integration checkpoint** | `ed8b21d7a4823424538cb20b29eb84906c930c40` | The base of this QA branch. `origin/polytos-integration` has since moved to `9c9bd36`; that range touches **only `docs/`**, so the application under test is the current integration head's application, byte for byte |
| **Phase 7 checkpoint** | `3907cd1951eea1c942aa1d5f25d00064404de0ab` | `origin/polytos-finance-agency` head, unchanged since |
| **Build under test** | `6490772` — *"TRIAL MERGE — DO NOT PUSH"* | A disposable local merge in `/home/user/polytos-trial`, **never pushed**, per §5 of the order. Ten conflicts resolved by `INTEGRATION-HANDOVER.md` §2's rule; no functionality dropped |
| **QA branch head** | see `git log -1 polytos-release-qa` | Contains **only** test code, fixtures, evidence and this documentation. No application file is modified on it |

### Final release-candidate run, 7 December 2026 — against the **integrated** release

**This is the run that certifies. The trial-merge figures below it are superseded and
should not be quoted as certification.**

| | Commit | Note |
| --- | --- | --- |
| **Release candidate** | `2d951dc88edfd64a76d7c54d2483fe64c3469d26` | `origin/polytos-integration`. Contains Phase 7 `3d0e2c8`, Track B's withdrawal fee correction `d05539f` and this QA branch at `e124719`. CI run **47904736694**: checks, database and security release rehearsal **success**; browser E2E cancelled when the branch moved on |
| **Re-run at** | `9f3e9f2` | the newest integration head. **Changes no application code** — every file in `2d951dc..9f3e9f2` is under `docs/`. CI run **47910749842**: checks, database, security release rehearsal **success**; browser E2E was still running |
| **Test code** | `polytos-release-qa` at `a1bad41` | the §7 suite, the three §6 inspections and the five OD-5 counter scenarios |
| **Harness** | Docker-free stack, fresh seed | PostgreSQL 16 on 5433, real PostgREST 12.2.3, production Next build |

**Result at `9f3e9f2`: 48 passed, 0 failed, 2.7 minutes.** All 25 §7 scenarios, the
three §6 inspections, the five OD-5 counter scenarios and the role setup. The same
suite passed **43 of 43** at `2d951dc` before the five were written.

**Reconciled independently of the suite, with my own SQL against the database:**

| Read | At `9f3e9f2` | At `2d951dc` |
| --- | --- | --- |
| Trial balance | **34,129,943 = 34,129,943**, difference **0**, 764 lines | **33,724,343 = 33,724,343**, difference **0**, 743 lines |
| Entries that do not balance on their own | **0** | **0** |
| Accounts where the stored balance disagrees with the journal | **0** | **0** |
| Float lines sharing a ledger account | **0** of 6 | **0** of 6 |
| Per-line low-balance floors | one provider's two lines at **500,000** and **1,000,000**, beside the kind-wide 200,000 defaults | the same |
| Fee modes recorded at the counter | `deduct_from_payout` 1, `collect_separately` 1, NULL 15 | — |

**The database-level OD-5 acceptance** (`tests/db/withdrawal-fee-modes.acceptance.test.ts`,
run as the `withdrawal-fee-modes` project): **12 of 12 on the release candidate**,
FM-UI included. It was 11 of 12 before Track B's screen existed.

**The `db` project** on this branch: **91 files, 2,086 tests, all passed** — the
database gate this branch broke on run 47898363182 and repaired in `93574c6`.

---

### Reassessment run, 7 December 2026 — against **certified** Phase 7

| | Commit | Note |
| --- | --- | --- |
| **Integration head** | `b6cd2ec34a6612f565a676838c1372676d77c8f4` | `origin/polytos-integration`. **Does not contain Phase 7** |
| **Phase 7, certified** | `3d0e2c8d47cc28783d95416af5d1913040f46c61` | `origin/polytos-finance-agency`. Four green CI gates, run **47876804356** — checks, database, browser, security release rehearsal, all success. Read directly, not accepted on report |
| **Build under test** | `ef85a4911f66beaac18e78c733f2d3f2d73cd438` — *"DISPOSABLE trial merge"* | Local worktree `/home/user/polytos-trial`, branch `qa-trial-local`, **never pushed**. Ten conflicts resolved by `FINAL-INTEGRATION-RUNBOOK.md` §2; QA-D4 fixed with `channelLabel(channels, code)` so the build typechecks. `npm run typecheck` clean |
| **Test code** | `polytos-release-qa` at `6b29fe5` and later | The suite's own defects (QA-D6) corrected first — see §5 |

**Result: 43 passed, 0 failed, 2.4 minutes**, on a freshly seeded installation.
All 25 §7 scenarios, the three §6 inspections and the role setup.

**Independent financial reconciliation of that run:** **33,724,343 debits =
33,724,343 credits, difference 0**, over 743 journal lines. Float segregated line by
line, with one provider's two lines independently at 1,250,000 and 0.

**Withdrawal fee modes:** 11 of 12 independent acceptance tests pass; **FM-UI** fails
because no screen reaches the fee mode. Ten real postings and one reversal.

**This is still not a certification.** It is a trial merge. The final integrated
release does not exist, and §2 of the order requires the run to be against it.

**The suite has not been run against a final integrated release, because there is not one.**
Every result below is against the trial merge and must be re-run after Claude 1 integrates
certified Phase 7 (§10).

---

## 3. What was built

`tests/e2e/specs/phase7-acceptance.write.spec.ts` (~2,650 lines). Properties that matter to
whoever maintains it:

- **Self-contained.** It imports only `./fixtures` and `./phase7-acceptance-fixtures`. Nothing
  from Track B's `phase7-agency.ts`. So it compiles on `polytos-integration` both before and
  after the Phase 7 merge, and a failure in it cannot be a failure in another track's helper.
- **Adds no Playwright project and changes no configuration.** It is gated:
  `test.skip(!P7X)` unless `E2E_P7X=1`. CI is unaffected until someone sets that variable.
- **Browser-only for operations.** Every registration, approval, activation, counter
  transaction, settlement and retirement goes through a real form as a real signed-in Owner,
  second Owner, Manager or Secretary. SQL is used for two things only, both sanctioned by §4 of
  the order: **independent verification** of the resulting financial records, and one piece of
  **controlled fixture preparation** (`fundBranchTill`, a `post_journal` of Owner capital into
  the branch till, mirroring `fixtures.ts`'s own `fundTillForLoan`, because a float purchase
  correctly refuses to overdraw the till).
- **Chain state on disk** at `.e2e/p7x-state.json`, not in module scope, because Playwright
  restarts the worker process after a failure and a module-level identifier would be lost —
  which is what made three scenarios report "P7X-05 did not register a provider" when it had.
- **Every scenario reports its own outcome.** Plain `test.describe`, not `.serial`, so one
  failure does not hide the nine scenarios after it.
- **Designed to be run whole.** Each chain's opening scenario calls `forget()` and registers
  fresh fixtures. A `--grep` of a middle scenario will recall the previous run's identifiers.

---

## 4. The 25 scenarios, and what each one did

Legend: **PASS** · **FAIL (defect)** — the test is correct and the application is not ·
Evidence file names are under `docs/polytos-restructuring/evidence/p7x/`.

| § | Scenario | Outcome | What was actually proved, or what broke |
| --- | --- | --- | --- |
| 01 | Dynamic provider categories | **PASS** | An Owner registered `insurance_premium_*` through `/settings/agency/categories`: payment direction only, 4570/2290, cash-payable money model. The row, its `agency_module` and its revision were read back independently. `p7x-01-category-registered.png` |
| 02 | A category cannot point commission at a lending account | **PASS** | `4100 Interest Income` is **never offered** in the income-account chooser — the refusal is at the form, ahead of `agency_provider_category_accounts_guard()`. Verified by enumerating the chooser's options. `p7x-02-lending-account-never-offered.png` |
| 03 | A registered category is usable, not merely storable | **PASS** | `Nile Assurance Company Limited` registered against the new category, terms approved by a second Owner, a service registered under it. `p7x-03-provider-on-new-category.png` |
| 04 | A previously unknown **banking** provider | **PASS** | `Victoria Trust Bank (U) Limited`, 75 bps, registered by the Manager; lands **provisional and inactive**; SD001 refuses the registrant's own approval ("You cannot approve or verify your own work"); an Owner approves and it becomes usable. `p7x-04*.png` |
| 05 | A previously unknown **Mobile Money** provider | **PASS** | `Kira Mobile Wallet Uganda Limited` registered, terms approved, facility approved, service registered, line opened, **activated by an Owner who is not the registrant**. `p7x-05*.png` |
| 06 | Multiple bank agency accounts | **PASS** (as 06a) | Two lines on one provider, each with its own float ledger account `1320.<CODE>.BR2601.T1` / `.T2`. `p7x-06a-two-lines-open.png` |
| 06 | …each line with **its own low-balance floor** | **FAIL (QA-D2)** | No screen sets a floor for an individual float line. `/settings/payments` offers a floor per cash account **kind**, and every float line in the business shares the kind `agency_float`. `p7x-06-low-balance-register.png` |
| 07 | Dynamic cash account kinds | **PASS** | An Owner registered a kind through `/settings/payments`; the application created exactly one branch cash account, asset, code on the registered prefix, named after the kind. `p7x-07-cash-kind-registered.png` |
| 08 | Dynamic payment channels | **PASS** | A channel registered onto the kind from 07, settling into it; then shown **offered on both the repayment form and the savings deposit form** — a channel offered on one and not the other is half a registration. `p7x-08-*.png` |
| 09 | The channel's money reaches that account and no other | **PASS** | A real repayment through the new channel. The new 1060-series account rose by the payment; **no other cash account moved**. `p7x-09-repayment-receipt.png` |
| 10 | Configurable transaction services | **FAIL (QA-D3)** | Three services registered on one provider, each with **its own ceiling** — that part passes. But `agency_transaction_types` carries **no per-service fee and no per-service commission column**, so §7's "each service carries its own fee, commission and limits" is met for limits alone. The fee is entered per transaction at the counter and the commission rate belongs to the provider. `p7x-10-three-services.png` |
| 11 | A transaction outside a service limit is refused, naming the limit | **PASS** | A withdrawal above the service's own ceiling is refused at the counter with the ceiling in the message. `p7x-11-over-limit-refused.png` |
| 12 | Electronic float purchase | **PASS** | A 2,000,000 top-up raised **that line only** and recognised **no income** — a float purchase is an asset swap, not revenue. Verified in the journal. `p7x-12-float-topped-up.png` |
| 13 | Float falls transaction by transaction | **PASS** | A customer deposit at the counter **spends electronic float and raises the till** — float `before − 750,000`. (My first version of this test asserted the opposite; the application was right and the test was wrong.) |
| 14 | A withdrawal larger than the float holds is refused | **PASS** | 9,999,999 against a 1,250,000 line: refused, and nothing posted. `p7x-14-overdrawn-withdrawal-refused.png` |
| 15 | Charges and commissions | **PASS** | 750,000 of trading at 90 bps earned **6,750** exactly, to `4510` with the matching `1310` receivable. `p7x-15-commission-earned.png` |
| 16 | Commission settlements | **PASS** | A 743,250 settlement discharged the receivable and **recognised no income a second time**. `p7x-16-commission-settled.png` |
| 17 | Reconciliation | **PASS** | `agency_float_reconciliations`: the provider statement balance against the book, `variance` nil. `p7x-17-float-reconciled.png` |
| 18 | Provider and service retirement + historical preservation | **PASS** | A retired provider is **not offered at the counter** and **still appears in the reports covering the period it traded in**, with its transactions intact. `p7x-18-*.png` |
| 19 | Retiring a provider that is still owed money | **PASS** | The retirement panel states the outstanding payable rather than silently discarding it. `p7x-19-retirement-panel.png` |
| 20 | A seeded **system** category cannot be quietly rewritten | **PASS** | The attempt is refused, or recorded in `agency_provider_category_revisions` with `previous_`/`new_` module. `p7x-20-*.png` |
| 21 | Authorization boundary — categories | **PASS** | A Manager has **no category form at all**, and the count is unchanged. `p7x-21-manager-has-no-form.png` |
| 22 | Authorization boundary — payment channels | **PASS** | A Manager has no register, and `payment_channels` is unchanged. `p7x-22-manager-has-no-register.png` |
| 23 | The seeded provisional providers are untouched | **PASS** | Registering new providers and categories left the seeded provisional set exactly as the migrations made it |
| 24 | Deactivating a category keeps its providers working | **PASS** | A category retired after its provider is live: the provider keeps trading and keeps its history. The registry is not a kill switch on the past. `p7x-24-*.png` |
| 25 | Dynamic Mobile Money category dashboard access | **FAIL (QA-D1)** | `GET /agency/money/XENO9U3` → **404** for an active, fully provisioned Mobile Money provider. `p7x-25-money-page-for-new-category.png` |
| 25 | …and the consolidated dashboard | **FAIL (QA-D1)** (as 05c) | `/agency/money` **omits** the same provider, while `/agency/lines?module=mobile_money` lists it. `p7x-05c-money-dashboard.png` |

**Totals across the whole suite: 38 tests passed, 5 failed.**
`evidence/p7x/RUN-LOG.txt` is the run's own record.

### 4.1 The §6 inspections, which are not acceptance scenarios

§6 of the QA order names inspections §7's twenty-five scenarios do not reach. Three of them are
now asked of a real browser rather than left as hypotheses, and they run last in the same suite.

| | Inspection | Outcome | What it found |
| --- | --- | --- | --- |
| QA-S1 | A Mobile Money line in an Owner-made category is worded as a line | **FAIL (QA-D5)** | The card on `/agency/lines?module=mobile_money` is named **"Agent account Kira head office line"**. A second instance of QA-D1's root cause. `qa-s1-line-card-wording.png` |
| QA-S2 | A **retired payment channel** is offered on no form and keeps its history | **PASS** | Registered, shown offered, retired through the browser, then **gone from both the repayment form and the savings form** while `payment_channels.is_active = false` — retired, not deleted. `qa-s2-*.png` |
| QA-S3 | The agency **reports** reach a provider in an Owner-made category | **PASS** | They do. The report scopes resolve through the register (`lib/agency/reporting.ts:194` calls `categoriesForModule()`), which is exactly what the money routes fail to do. `qa-s3-reports-mobile-money.png` |

### Legitimate refusals exercised, not just successes

Per §7 of the order, both halves were tested: SD001 self-approval (04), a lending commission
account (02), a Manager at a registry (21, 22), a transaction over a service ceiling (11), a
withdrawal over the float (14), a float purchase over the till (found while building 12), a
system category revision (20), and a retired provider at the counter (18).

---

## 5. Confirmed defects

Severity is operational, not security. None weakens RLS or a financial control — though
**QA-D8** denies one its use for three hours of every Kampala morning, which is a
different thing from weakening it and no less worth fixing.

### QA-D1 — the Mobile Money module is decided by a category **code literal**, not by `agency_module` · **CONFIRMED, reproduced in a browser** · release-critical once Phase 7 lands

**Root cause.** F16 made the module a column (`agency_provider_categories.agency_module`)
precisely so the module would stop being a hard-coded list. The money routes still compare the
category **code** against the literal `'mobile_money'`. A category an Owner registers has a
code of its own — `wallet_agent_x2vmy7` — and so is invisible to those routes however correctly
its `agency_module` is set.

**Affected files and functions** — **four routes, one of which is not recorded anywhere else:**

| File | Line | What it does |
| --- | --- | --- |
| `app/(app)/agency/money/page.tsx` | 44, 45 | `getAgencyMoneyConsolidated({ categories: ['mobile_money'] })` and `getAgencyMoneyDashboard({ categories: ['mobile_money'] })` — **the consolidated dashboard. Wider than `PHASE-7-INDEPENDENT-REVIEW.md` §6 records, which names only the provider page** |
| `app/(app)/agency/money/[providerCode]/page.tsx` | 56, 73, 79 | The per-provider money page; the 404 |
| `app/(app)/agency/money/[providerCode]/commission/page.tsx` | 52 | Same literal |
| `app/(app)/agency/money/[providerCode]/statements/page.tsx` | 57 | Same literal |

The predicate lands in `lib/data/agency.ts:1213-1232`, where `getAgencyMoneyDashboard` applies
`query.in('provider_category', [...options.categories])` — the category **code**.

**Evidence.** `GET /agency/money/XENO9U3` → 404 and `/agency/money` omits the provider, while
`/agency/lines?module=mobile_money` lists it — that screen resolves membership through
`getCategoriesForModule()`. The two screens disagree about the same provider, which isolates
the defect to the money routes and rules out provisioning as the cause.
`p7x-25-money-page-for-new-category.png`, `p7x-05c-money-dashboard.png`.

**State at `3907cd1`.** **Not corrected.** `app/(app)/agency/money/[providerCode]/page.tsx` is
**byte-identical** on `polytos-integration` and `polytos-finance-agency`. Claude 2's latest
implementation does not address it.

**Recommended correction.** Resolve the module through the register, not a literal: pass the
codes from `getCategoriesForModule('mobile_money')` into the four call sites, or move the
predicate onto `agency_module` in `getAgencyMoneyDashboard` / `getAgencyMoneyConsolidated`.
`lib/domain/agency.ts:748` is already `export type AgencyProviderCategory = string;`, so no
type change is needed. **Do not** add the new code to a literal list; that reproduces the
defect one registration later.

**Owner.** **Track B (Claude 2)** for the module predicate — it is Phase 7's own surface and
§11 forbids pre-empting it — then **Claude 1** verifies it at integration. P7X-25 and P7X-05c
are the acceptance tests for the fix and are already written.

### QA-D2 — no screen sets a low-balance floor for an individual agency float line · **CONFIRMED** · acceptance gap, not a financial defect

**Root cause.** `/settings/payments` builds its floor chooser from cash account **kinds**:
`app/(app)/settings/payments/page.tsx:230` (`floorChoices` from
`liveKinds.filter((kind) => kind.settingsColumn === null)`) and `:792-800` (the "Set the floor"
form, which offers `cashKind` alone). Every provider float line carries the kind
`agency_float`, so two lines of one provider cannot be given different floors — which is
exactly what §7's P7X-06 asks for, with fixtures of 500,000 and 1,000,000.

**The capability exists and is unreached.** `finance_low_balance_thresholds.account_id` is a
column, and `set_low_balance_threshold(p_cash_kind, p_account_id, …)` takes an account. **No
screen passes one.** This is a missing form field, not a missing mechanism.

**Recommended correction.** Add an optional account chooser to the floor form, scoped to the
accounts of the chosen kind, and pass it to the existing RPC. **Owner: Track B.**

### QA-D3 — a transaction service carries no fee and no commission of its own · **CONFIRMED by execution** · specification gap

`agency_transaction_types` holds the **limits** per service and nothing else. The customer fee
is entered per transaction at the counter; the commission rate belongs to the provider. §7's
P7X-10 wording — "each service carries its own fee, commission and limits" — is therefore met
for limits only. **This may be a matrix drift rather than a missing feature**, and the client
should decide which: a per-service tariff is a schema change plus a counter change, not a
screen tweak, and two days before delivery is not when to make it. **Recorded, not recommended
for correction before release. Owner: the client, then Track B.**

**Scope clarified by the client, 7 December 2026. The finding above is not
withdrawn.** The per-service tariff is **deferred**: it is a schema change plus a
counter change, and the client has decided it is not work for this release. In its
place five requirements were approved as the acceptance scope for a transaction
service, and all five are met by mechanisms Phase 4E and Phase 7 already shipped —
**no competing commission implementation was introduced to satisfy them:**

| | Approved requirement | Where it is met | Verified by |
| --- | --- | --- | --- |
| 1 | Manually entered transaction fees | `agency_transactions.customer_fee`, entered per transaction at the counter | **FM-1, FM-1b, FM-2, FM-3, FM-6** — real postings at 500, 600, 400 and 0 UGX |
| 2 | Correct configured provider commission terms | The provider's approved `commission_rate_bps`, in force once the terms are approved and the provider is no longer provisional | **P7X-15** — a real day's trading, 750,000 × 90 bps = **6,750**, credited to the category's own 4500-series account and to no other |
| 3 | Authorized commission exceptions | `authorise_agency_commission_exception(…)`, SECURITY DEFINER, recording `commission_exception_amount`, `_by`, `_reason` and `_evidence` | **P7X-10** — the authorized route exists and every column an audit needs is on the transaction |
| 4 | Configurable service-specific limits | `agency_transaction_types.max_single_transaction`, per service | **P7X-10** (three services, three directions, three different ceilings) and **P7X-11** (a transaction outside one is refused, naming the limit) |
| 5 | Accurate historical accounting | `commission_rate_bps_applied`, `commission_model_applied` and `commission_basis_applied` are snapshotted onto each transaction as it posts | **P7X-10** (the snapshot columns exist) and **P7X-17** (the agency position reconciles against the authoritative records) |

**Independent financial reconciliation of the revised scope.** The book these
transactions were written into balances to the shilling — see §7 — and **FM-7b**
re-asserts it after the fee-mode scenarios, which post and then reverse real money.
**FM-7** proves a reversal returns the drawer, the fee income and the float to
exactly where they were.

**P7X-10 now asserts the five approved requirements** rather than the per-service
tariff, and its body records the original wording, this deferral and the reason, so
the history is in the test as well as in this report.

### QA-D7 — the release candidate's browser gate is red on two **test** defects · **CONFIRMED and reproduced, 7 December 2026** · blocks condition 5, not the application

CI run **47910749842** on `polytos-integration` `9f3e9f2`, job *browser E2E (production
build, fresh seed)*: **1,555 passed, 2 failed, 41.3 minutes**. Checks, database and the
security release rehearsal are green on the same commit. I read the job log and
reproduced both failures on that commit rather than reporting the summary.

**1. `[FM-2] a fee deducted from the payout posts one cash movement`** —
`tests/e2e/specs/withdrawal-fee-mode.write.spec.ts:391`, Track B's own spec. The entire
failure is one field of one leg: the float went to `1320.DEMO_MTN.BR2601.T7` where the
test names `1320.DEMO_MTN.BR2601`. Same debit, same memo, every other leg identical,
and **one cash movement for the net is what posted**. In a full run the demonstration
provider has tills by then, and a till's float is its own ledger account — the per-line
segregation §7 requires and **P7X-06**, **P7X-12** and **P7X-13** assert. The
expectation holds only while the provider has no till. **The requirement is met; the
test names an account that per-line segregation has superseded.** Track B's own CI run
for `d05539f` (**47899674416**) has been queued since 19:13 and **never executed**, so
this was the spec's first run in a full suite.

**2. `the operating branch … never guessed`** — `tests/e2e/specs/agency-money.write.spec.ts:1328`.
The file is **byte-identical** between `3d0e2c8` and `9f3e9f2` and carries a known flake
history (`1fcf069`). The scenario sets the Branch `<select>`'s value through `evaluate`,
past the screen, so branch and till disagree, then expects a refusal naming a *different
branch*. **Reproduced locally on a fresh stack at `9f3e9f2`.** What the database holds
afterwards settles it: `BRMHN49B06`, **draft**, branch **ZHN49B1**, 10,000, **no journal
entry** — a coherent record at branch B with branch B's own till. The reason is in the
markup: `components/agency/record-form.tsx:421` submits the branch through a **hidden
input** named `branchId`, and the visible `<select>` beside it **has no `name`** — it
sets React state and nothing else. Setting that select's DOM value changes nothing that
is submitted, so the mismatch is never transmitted and the assertion **cannot fail for
the reason it was written** — the QA-D6 class, in another track's spec. **No money moved
and no cross-branch record exists.**

**The control is still proven on this commit, elsewhere.**
`tests/db/agency-transaction-engine.test.ts:2241` — *"refuses a till that belongs to a
different branch than the one named"* — asserts both the refusal and that no row
survives; `agency-foundation.test.ts` asserts the same message at :512 and :609. They
run in the `agency-engine` and `agency` projects inside `npm run test:db`, and the
**database gate was green at `9f3e9f2`** when that run was made, at 14:51 UTC. It has
since gone red twice on later commits, for a reason that has nothing to do with any
commit — see **QA-D8** and **QA-D9** below. The branch control holds; the browser
evidence for it has lapsed.

**A negative control, 8 December.** The browser gate on this QA branch at `9ac2db2` is
green — **1,449 passed, 0 failed, 199 skipped, 29.8 minutes**, run **47990526247** — and
`agency-money.write.spec.ts:1328` is test 211 in it and passes. I expected it to fail
here as well; it does not, and the reason is the comparison itself. On this branch
`components/agency/record-form.tsx:246` puts `name="branchId"` on the `<select>`, so the
scenario's DOM write reaches a real named control. On `origin/polytos-integration`, line
421 adds `<input type="hidden" name="branchId" value={branchId} />` and the `<select>` at
426 carries no `name` at all, so the same write reaches nothing. Same test, same
technique, two trees, opposite results — the mechanism is now measured rather than
inferred, and the regression is pinned to that one markup change.

It does not close QA-D7. `withdrawal-fee-mode.write.spec.ts` is not on this branch, and
neither is the markup that defeats the branch scenario; condition 5 is about the gate on
the commit that gets signed.

**Owner: Track B for FM-2, the integration coordinator for the branch scenario.
Neither was changed by me** — §6 of the QA order forbids modifying another track's
branch. **Condition 5 of the release checklist is not met until this gate is green.**

### QA-D8 — four constraints and two views judge a business date by the **UTC** clock · **CONFIRMED, reproduced and attributed, 7–8 December 2026** · release-critical, and the only open defect in the application

**Found by accident, which is worth stating.** The `database (real PostgreSQL)` gate went
red on **`dbee677`**, a commit of mine that changed two documentation files and nothing
else, and again on **`7bd8a45`**, the same. Both runs started after 21:00 UTC. Eleven
tests failed in five files, identically in both runs.

**Root cause.** The business day is `Africa/Kampala`. `public.business_date()` returns
`(timezone(business_timezone(), business_now()))::date`
(`20261007000200_business_date.sql:214`), every write path stamps rows with it, and every
form pre-fills it. Four table constraints instead bound the same user-supplied dates
against **`CURRENT_DATE`**, the UTC day:

| Table | Constraint | Definition |
| --- | --- | --- |
| `loan_recovery_actions` | `..._action_date_not_future` | `CHECK (action_date <= CURRENT_DATE)` |
| `loan_collateral` | `..._valued_not_future` | `CHECK (valued_on <= CURRENT_DATE)` |
| `loan_salary_details` | `..._employment_started_past` | `CHECK (employment_started_on <= CURRENT_DATE)` |
| `loan_business_details` | `..._trading_since_past` | `CHECK (trading_since <= CURRENT_DATE)` |

Between **21:00 and 24:00 UTC** — **00:00 to 03:00 in Kampala** — `business_date()` is a
day ahead of `CURRENT_DATE`, read live at 21:46 UTC on 7 December:

```
 utc_now                       | utc_date   | tz             | business_date
 2026-12-07 21:46:04.267641+00 | 2026-12-07 | Africa/Kampala | 2026-12-08
```

Four other constraints in the same schema already do it the right way, comparing against
`now() AT TIME ZONE 'Africa/Kampala'`: `clients_date_of_birth_adult`,
`guarantors_date_of_birth_adult`, `memberships_applied_on_plausible`,
`benefit_claim_event_date_plausible`. The pattern exists; these four missed it.

**What it costs.** `loan_recovery_actions` is the severe one because the officer is given
no choice. `components/loans/loan-recovery-panel.tsx:314` submits
`<input type="hidden" name="actionDate" value={today} />`; `today` is `businessToday()`
from `app/(app)/loans/[loanId]/page.tsx:586`; `businessDateSchema`
(`lib/validation/common.ts:470`) checks the **format only**. So for those three hours the
form submits the business date, the database refuses it, and no recovery action can be
recorded at all — no call, no visit, no promise to pay, no correction. PostgreSQL says

```
error: new row for relation "loan_recovery_actions"
       violates check constraint "loan_recovery_actions_action_date_not_future"
```

and the officer is shown none of that: `23514` maps through `mapDatabaseError`
(`lib/db-errors.ts:123`) to a `BusinessRuleError` reading **"The loan does not satisfy
the rules configured for it."** That is the right instinct about leaking row values and
the wrong sentence for this case — it names a loan when the officer was recording a
telephone call, and it offers nothing to change, because there is nothing they *can*
change. The message is not the defect, but it is why nobody has reported the defect.

`loan_collateral.valued_on` is typed rather than pre-filled, so it needs the officer to
enter their own calendar date, which is the natural thing to enter. The two loan
application dates are narrower: they bite only somebody entering *today* as the day
employment or trading began.

**Reproduce it in one command, at any hour.** `public.business_now()` honours
`app.business_now` for a table-owner session, so:

```bash
# inside the window, whatever the wall clock says
PGOPTIONS="-c app.business_now=2026-12-08T22:30:00Z" \
  PGLOCAL_PORT=5434 DATABASE_URL="postgresql://lending@127.0.0.1:5434/lending_test" \
  npx vitest run --project db tests/db/security-and-recovery.test.ts
```

With `tests/db/security-and-recovery.test.ts:625` dated `public.business_date()` — the date
the application sends — the insert is refused. Pinned to midday, the identical insert is
accepted.

**It is not only the constraints: two views read the same wrong clock, and these ones
misreport rather than refuse.** I swept every constraint, default, view, policy and
function in the schema for `CURRENT_DATE`. Besides the four constraints above:

| Object | Expression | What it does for three hours a day |
| --- | --- | --- |
| `loan_recovery_register.promise_status` | `when ra.promised_on >= CURRENT_DATE then 'pending' else 'broken'` | A promise that fell due **yesterday** in Kampala still reads `pending` instead of `broken` |
| `loan_recovery_status` | `min(follow_up_on) filter (where follow_up_on >= CURRENT_DATE)` as `next_follow_up_on`, and the complement as `overdue_follow_up_on` | A follow-up that is **overdue** counts as the *next* one instead |

The register's own `kept` arm gets it right — it compares payments with
`payment_business_date(lp.received_at)` — so the two clocks are mixed **inside one
`CASE` expression**. The effect is understated recovery work in the first three hours
of the Kampala working day, which is precisely the hours an officer would work the
overdue list. No ledger impact: no money moves on either reading. Unlike the
constraints, these are views, so they can call `public.business_date()` directly.

**The application layer is clean, and that bounds the defect.** I swept the TypeScript
for the same mistake and did not find it. Thirty call sites take `businessToday()`;
`lib/domain/datetime.ts:20` carries a comment warning in so many words that
`new Date().toISOString().slice(0, 10)` is the *previous* day under a positive offset;
and the four places that do slice a UTC string — `shiftDays` in
`app/(app)/payments/summary/page.tsx`, `back` in
`components/payments/collection-period-form.tsx`, `lib/domain/datetime.ts:171` and
`lib/domain/delinquency.ts:641` — all build the `Date` from date parts at **noon** UTC
first, so they cannot drift across a boundary. The team knew about this hazard and
handled it everywhere in the application code. **QA-D8 is four constraints and two
views, and nothing else.** Whoever fixes it does not need to audit the TypeScript.

`guarantor_candidates` and `loan_guarantors_check_eligibility` also use `current_date`,
for a minimum-age test. A one-day skew on an age threshold is immaterial — it would
admit or refuse somebody on their exact birthday a day early — and I am recording it
only so the sweep reads as complete rather than selective.

**The fix, which is one migration and is not mine to apply.** `public.business_date()`
cannot be called from a `CHECK` (it is not `IMMUTABLE`), so copy the inline form the other
four constraints already use:

```sql
-- The four constraints, each restated against the business day. The timezone
-- literal is the one the other four constraints in this schema already use;
-- read it from company_settings.timezone if that is ever meant to vary.
alter table public.loan_recovery_actions
  drop constraint loan_recovery_actions_action_date_not_future,
  add  constraint loan_recovery_actions_action_date_not_future
       check (action_date <= (now() at time zone 'Africa/Kampala')::date);

alter table public.loan_collateral
  drop constraint loan_collateral_valued_not_future,
  add  constraint loan_collateral_valued_not_future
       check (valued_on <= (now() at time zone 'Africa/Kampala')::date);

alter table public.loan_salary_details
  drop constraint loan_salary_employment_started_past,
  add  constraint loan_salary_employment_started_past
       check (employment_started_on is null
              or employment_started_on <= (now() at time zone 'Africa/Kampala')::date);

alter table public.loan_business_details
  drop constraint loan_business_trading_since_past,
  add  constraint loan_business_trading_since_past
       check (trading_since is null
              or trading_since <= (now() at time zone 'Africa/Kampala')::date);
```

The two views are easier, because a view *can* call the function: in
`loan_recovery_register` replace `ra.promised_on >= CURRENT_DATE` with
`ra.promised_on >= public.business_date()`, and in `loan_recovery_status` replace both
`follow_up_on` filters the same way. Re-emit them with `create or replace view` and
their existing grants and `security_invoker` settings unchanged.

**Two things about verifying this, both found the hard way, and both worth knowing
before you start.**

*First, the pinned clock will not exercise a `CHECK`.* The `app.business_now` override
lives inside `public.business_now()`, and a constraint cannot call it, so under the pin
the two disagree by construction:

```
business_date | utc_date   | what an inline AT TIME ZONE constraint sees
2026-12-09    | 2026-12-08 | 2026-12-08
```

So the pinned-clock trick that proves QA-D9 **cannot** prove the constraint half of
QA-D8. That half has to be verified inside the real 21:00–24:00 UTC window — or by
pinning the container's own clock, which the gate does not do. The views are different:
they can call `public.business_date()`, so the pin does exercise them.

*Second, the `db` gate rebuilds the database from the migrations before every run*
(`tests/helpers/db-global-setup.ts`, wired into every database project in
`vitest.config.mts`). Hand-applied DDL is therefore wiped before the first test, which
is how I established that **I could not verify either variant above** — I tried, on a
throwaway copy, and the rebuild silently restored `CHECK (action_date <= CURRENT_DATE)`
underneath me. Both variants are therefore **recommendations I have read but not run**.
Say so if you quote them. The fix has to land as a migration to be testable at all,
which is the one thing §6 of my order forbids me to do.

*That second point bears on which variant to choose.* If the constraint is restated
inline, it will still disagree with `public.business_date()` in any test that pins the
clock — the defect's shape survives in miniature. A `before insert or update` trigger
calling `public.business_date()` has no such limitation, can carry a sentence an officer
can act on rather than `23514`, and keeps one definition of "today" in the schema. It is
the larger change and the better one; the inline restatement is the smaller change and
fixes what the officer actually hits. That choice is the schema owner's, not mine.

Whichever is chosen, `tests/db/security-and-recovery.test.ts:625` should move from
`current_date` to `public.business_date()` in the same change, because that is the date
the application sends and the test should assert against it. I have left it alone so the
suite's one remaining failure keeps pointing at this defect.

Two columns also default to `CURRENT_DATE`:
`loan_recovery_actions.action_date` and `agency_transactions.transaction_date`. The agency
counter always passes `public.business_date()` explicitly
(`20261115000500_agency_customer_fee_mode.sql:601`), so that default is dead weight rather
than a defect — but it should go the same way, before some later path relies on it and
stamps a counter transaction into the wrong business day.

**Owner: whoever owns the schema. §6 of the QA order forbids me to apply a migration, and
I have not.** Condition 10 of the release checklist is not met while this is open.

### QA-D9 — the `database` gate's fixtures date their writes with `current_date` · **CONFIRMED, attributed and corrected here** · was hiding QA-D8

The test-side half of the same boundary, and the reason the gate was red rather than
amber. Ten of the eleven failures were the tests' own fault; the eleventh is QA-D8.

**Attribution, measured rather than argued.** Same tree, same database, same commit, only
the business clock changed:

| Files | Business clock | Result |
| --- | --- | --- |
| the five failing files, **before** the corrections | pinned `2026-12-08T22:30:00Z` | **11 failed**, 108 passed |
| the five failing files, **after** them | the same pin | **1 failed**, 118 passed — the one is QA-D8 |
| the whole `db` project, after them | real, 21:54 UTC, **inside** the window | **1 failed**, 2,085 passed of 2,086 across 91 files |
| the whole `db` project, after them | real, 04:42 UTC, **outside** the window | **2,086 passed, 0 failed** across 91 files |

**Why ten of them failed.**

1. `public.register_receipt_restrictions` (`20261120000100_cash_availability.sql:248`)
   returns 0 when `p_entry_date < public.business_date()` — deliberately, so a backfill of
   historical receipts is not frozen behind a confirmation queue nobody alive can clear.
   After 21:00 UTC a receipt a fixture posts on `current_date` *is* dated before the
   business day, so no `cash_receipt_confirmations` row is written, `pending` reads 0, and
   every assertion that turns on the confirmation queue fails. The function is right.
2. `public.submit_reconciliation` refuses `v_date > public.business_date()`. Two tests pass
   `current_date + 1` and expect a refusal; after 21:00 UTC that *is* the business date,
   which is not in the future, so the call properly succeeds. The guard is right.
3. `public.verify_bank_deposit` refuses a value date that precedes the deposit
   (`20261120000300_bank_deposits.sql`). The deposit is stamped `business_date()`; the test
   cleared it with `current_date`, a day earlier. The guard is right.

**Corrected on this branch, one date expression per file:**

| File | Line | Was | Now |
| --- | --- | --- | --- |
| `tests/db/cash-sufficiency.test.ts` | 134 | `current_date` | `public.business_date()` |
| `tests/db/money-movement.test.ts` | 662 | `current_date + 1` | `public.business_date() + 1` |
| `tests/db/reconciliation-as-of.test.ts` | 261 | `current_date + 1` | `public.business_date() + 1` |
| `tests/db/separation-of-duties.test.ts` | 308 | `current_date` | `public.business_date()` |

I did not touch `tests/db/security-and-recovery.test.ts`: its failure is QA-D8 and cannot be
fixed from the test side, because the date the application would send is the date the
constraint refuses. Four lines, four files, nothing else — decline them without unpicking
anything.

**The skew cuts both ways.** A control run pinned to midday on 7 December crossed real
midnight UTC while still going, leaving the business clock a day *behind* `current_date`. A
**different** 8 tests failed, in `ledger-posting`, `member-loan-approval`,
`member-loan-concurrency` and `membership-hardening` — none of which fail inside the
window. Same defect in the fixtures, opposite direction.

**The latent part, which is the finding worth keeping.** `current_date` appears in **42 of
the 91** database test files. Only five fail today, because only eleven assertions happen to
straddle the boundary; the rest are one edit away. The convention this suite needs is
*a fixture dates its writes with `public.business_date()`, never `current_date`* — and a
nightly or pinned-clock run inside the window would have caught all of this months ago.

### QA-D4 — a **silent** merge conflict that only `typecheck` catches · **CORRECTED in `2d951dc`, verified 7 December 2026** · blocked the final integration, not the application

> **Correction verified on the release candidate.** `app/(portal)/portal/membership/page.tsx` now reads `getPaymentChannels()` and passes `paymentMethodLabels(channels)` into `PortalMembershipPanel`, which renders the fee receipt's method with `paymentMethodLabel(feeReceipt.paymentMethod, methodLabels)`. The label map is built from the register itself, retired channels included, and the historical names remain only as the fallback for a code recorded before the register existed — which is §8's requirement that an old receipt keeps reading correctly. This is the fix recommended below, not the lossy `paymentMethodLabel(code)` one. **The finding is kept, with its original wording, because the class of defect it describes — a merge that compiles on both parents and not on the merge — is the one a future integration is most likely to repeat.**

Track B replaced `PAYMENT_METHOD_LABELS` in `lib/domain/payment.ts` with
`HISTORICAL_PAYMENT_METHOD_LABELS` + `paymentMethodLabel()` / `paymentMethodLabels()`, and
updated all 21 call sites **that existed on its branch**. `components/portal/portal-membership-panel.tsx`
is Track A's, added after the fork, so Track B never saw it. It **auto-merges clean** and then:

```
components/portal/portal-membership-panel.tsx(6,10): error TS2724:
'"@/lib/domain/payment"' has no exported member named 'PAYMENT_METHOD_LABELS'.
```

I verified by enumeration that this is the **only** such file: of the 22 integration files
importing the symbol, 21 are files Track B rewrote, and exactly one is Track A-only.

**Recommended correction at integration.** Not the quick fix I used in the trial merge
(`paymentMethodLabel(code)`), which falls back to the historical labels and would therefore show
a readable **code** instead of a name for a newly registered channel — the very thing F17
exists to prevent. Pass the channel register down to the panel and use
`paymentMethodLabels(channels)`. **Owner: Claude 1, at integration.** `FINAL-INTEGRATION-RUNBOOK.md`
§2 lists ten conflicts; this is an eleventh that git does not report.

### QA-D5 — the lines screen words a Mobile Money line by the same category literal · **CONFIRMED, reproduced in a browser** · low: wording and accessibility

Found by the §6 literal sweep, confirmed by QA-S1. `app/(app)/agency/lines/page.tsx:208` builds
the card's accessible name as
`` `Agent ${l.providerCategory === 'mobile_money' ? 'line' : 'account'} …` ``, and `:268` words
the suspend button the same way — both comparing the provider's **category code** against the
literal, exactly as QA-D1 does. So on the Mobile Money lines screen itself, a line in an
Owner-registered category is addressed as **"Agent account Kira head office line"**, and its
button offers to suspend an "agent account".

This is not financial and it is not a 404. It is the same mistake in a second place, which is
the useful part: **QA-D1 is a pattern, not a single call site.** The correction is the same —
read `agency_module`, or resolve through `getCategoriesForModule()`. Both lines already have
the module available on the page (`agencyModule` at `:40` and `:145`). **Owner: Track B.**

**What the sweep cleared.** Of the 41 remaining `'mobile_money'` literals in `app/` and `lib/`,
all but these compare an **`agencyModule`** — a two-value enum — which is correct and is not a
category code. `lib/data/agency.ts:1294` and `:2153` fall back to `'mobile_money'` only when
`isAgencyProviderCategoryCode()` rejects the value, and that guard accepts any registry-shaped
code (`lib/domain/agency.ts:848-852`), so the fallback fires on malformed data alone. **No
other category-code literal was found in the agency or settlement paths.**

---

## 6. The §6 inspections — what is closed, and what is still a hypothesis

Nothing in this section is a confirmed defect unless it says so. The distinction is the point:
§6 of the order asks for it.

| | Status |
| --- | --- |
| **Retired payment channels** | **CLOSED — no defect.** Exercised in a browser by QA-S2: retired, offered on no form, history kept, `is_active = false` |
| **Remaining hardcoded settlement-account filters** | **CLOSED — swept, and it found QA-D5.** Every `'mobile_money'` literal in `app/` and `lib/` was read. Two more call sites compare a category code (`agency/lines/page.tsx:208`, `:268`); the rest compare an `agencyModule`, which is correct. See QA-D5 |
| **Report and export completeness** for a registered category | **Largely closed.** QA-S3: the Mobile Money agency reports do reach a provider in an Owner-made category, because the report scopes resolve through the register. **Not** closed: a file-by-file check of every CSV/PDF export was not done |
| **Historical commission preservation** across a retirement | P7X-18 and P7X-19 show transactions and the payable survive; a long-horizon check across a period close was not run |
| **Per-line electronic float balances** | **Verified**, and they are correct: each line has its own `1320.<CODE>.<BRANCH>.T<n>` account, and P7X-12/13 show one line moving while the other does not |
| **Dynamic low-balance configurations** | Resolved into QA-D2 |

---

## 7. Independent financial verification

Read back from the trial database with SQL, independently of what any screen displayed.

| Check | Result |
| --- | --- |
| **Trial balance** | **53,805,679 debits = 53,805,679 credits, difference 0** |
| **Commission income** `4510` | 76,525 credited, 1,425 debited (reversals) |
| **Commission receivable** `1310` | 74,925 raised, 27,675 settled, 47,250 outstanding — consistent with 4 settlements |
| **Agency payables** `2290` | 226,900 credited, 150,000 settled |
| **Float positions** | One account per line — `1320.XLEKW60.BR2601.T1` at 2,000,000 untouched beside `1320.XEFY1N7.BR2601.T1` at 500,000 after two 750,000 trades. **No cross-line contamination** |
| **Provider segregation** | 35 P7X providers; each one's float, commission and payable postings confined to its own accounts |
| **Reversals** | `4100` and `4510` both show debit entries against credits — reversals post as entries, not as deletions |
| **Float purchase recognises no income** | P7X-12, verified in the journal |
| **A settlement does not recognise income twice** | P7X-16, verified in the journal |

Commission arithmetic is checkable by hand, which is what makes it evidence: **750,000 × 90 bps
= 6,750**, settled at **743,250**.

---

## 8. Independent release recommendation

> ## NO-GO for production.

In full, with the independent re-assessment of the twelve conditions and the four places where
I disagree with `RELEASE-READINESS-CHECKLIST.md`, in **`QA-RELEASE-REVIEW.md`**. In summary:

1. **Phase 7 is not certified.** Its browser gate is red at `3907cd1`. I agree with Claude 1's
   §13 addendum that all three remaining failures are one harness screenshot defect and not an
   application defect — I reached the same conclusion from the same CI log independently — but
   a red gate is a red gate and certification is Track B's to declare.
2. **There is no final release commit**, so nothing can be certified against one.
3. **QA-D1 is an operational defect on the certified integration head**, and it becomes
   client-visible the moment Phase 7 lands: the Mobile Money module cannot see a provider in a
   category an Owner registered, which is the headline capability Phase 7 was commissioned for.
4. **Production has never been read.** "Production is at migration 236" remains an assumption,
   and there is **no approved recovery point**. That alone forbids a Wednesday deployment
   whatever the test results say.
5. **This suite has never run against a final integrated release.** It ran against a disposable
   trial merge. Nothing here certifies a release.

**No production readiness is declared on this build, and production was never contacted.**

---

## 9. Exact continuation instructions

A session with no history can reproduce everything below in about 25 minutes.

### 9.1 Environment, once

```bash
# 1. The QA branch (test code only).
git fetch origin && git checkout polytos-release-qa

# 2. PostgREST is not in the image. Pinned v12.2.3:
#    download to .e2e/postgrest and chmod +x. stack.sh finds it there.

# 3. The worktree MUST live where the `postgres` OS user can traverse to it.
#    /tmp/claude-0/... is drwx------ and pg_ctl fails with "Permission denied".
#    Use a path under /home/user.

# 4. node_modules must be REAL files, not a symlink: Turbopack will not resolve
#    a symlinked node_modules ("Could not find the Next.js package").
cp -al /home/user/lending-manager/node_modules /home/user/polytos-trial/node_modules
```

### 9.2 The trial merge, if Phase 7 is still unmerged

```bash
git worktree add /home/user/polytos-trial -b qa-trial-local ed8b21d
cd /home/user/polytos-trial
git merge --no-commit origin/polytos-finance-agency   # 10 conflicts
# Resolve by INTEGRATION-HANDOVER.md §2 and FINAL-INTEGRATION-RUNBOOK.md §2.
# Then fix QA-D4 (§5) or typecheck fails.
# NEVER push this branch. It is a disposable build, not an integration.
```

### 9.3 Running the suite

```bash
cd /home/user/polytos-trial
cp /home/user/lending-manager/tests/e2e/specs/phase7-acceptance*.ts tests/e2e/specs/
bash tests/e2e/harness/stack.sh up            # ~4 min: pg, PostgREST, auth shim, prod build
source <(bash tests/e2e/harness/stack.sh env)
E2E_P7X=1 npx playwright test --project=desktop \
  tests/e2e/specs/phase7-acceptance.write.spec.ts --reporter=list
```

**Run it whole.** `--grep` on a middle scenario recalls the previous run's identifiers from
`.e2e/p7x-state.json`; only a chain's opening scenario calls `forget()`.

**If `stack.sh up` reports "the seeded owner could not sign in" or `EADDRINUSE 127.0.0.1:8443`:**
a shim from a previous attempt is still listening. `bash tests/e2e/harness/stack.sh down`, then
`pkill -f shim.mjs`, then `up` again.

**Expected on an unfixed build:** **38 passed, 5 failed** — P7X-05c and P7X-25 (QA-D1), P7X-06
(QA-D2), P7X-10 (QA-D3), QA-S1 (QA-D5). **Any other failure is new and must be triaged before
it is reported.**

### 9.4 What to do next, in order

1. **Wait for Track B** to correct QA-D1 and QA-D5 (and ideally QA-D2), then re-run — P7X-25,
   P7X-05c and QA-S1 are the acceptance tests for the fix.
2. **Hand these commits to Claude 1** for controlled integration (§10). Do **not** merge into
   `polytos-integration`.
3. **After Claude 1 authorizes it,** re-run the whole suite against the final integrated
   release and replace §4's table with that run's outcomes. Until then §4 describes a trial
   merge.
4. **Sweep the items left open in §6** — retired payment channels, the settlement-account
   literal sweep, report and export completeness — if time allows before delivery.

---

## 10. For Claude 1 — the integration-time dependencies

| | What |
| --- | --- |
| **The test commits** | `polytos-release-qa`. Only `tests/e2e/specs/phase7-acceptance.write.spec.ts` is new application-adjacent code; the rest is `docs/`. It adds **no Playwright project** and **no configuration change**, and is inert unless `E2E_P7X=1` |
| **How to wire it into CI** | It registers providers and posts money, so it belongs with the other `*.write.spec.ts` suites, not in the default browser gate. If it is to gate, give it its own job with `E2E_P7X=1`; expect ~5 minutes on one worker |
| **QA-D4, the eleventh conflict** | `components/portal/portal-membership-panel.tsx` imports a symbol Track B removed. Merges clean, fails `npm run typecheck`. Fix with `paymentMethodLabels(channels)`, not `paymentMethodLabel(code)` — §5 |
| **The portal page** | I agree with the runbook's resolution (Track A's structure is the frame). Note the consequence for F17: Track B's channel labelling has to be **grafted into Track A's `/portal/statements`**, because Track A's restructure supersedes Track B's monolithic page. The channel register must reach the components, which is the same requirement as QA-D4's fix |
| **What I did not do** | I did not merge into `polytos-integration`, did not modify any other branch, did not touch `main`, did not contact production, did not apply a production migration, and did not modify any application file on this branch |

---

## 11. Drifts found in the matrix and fixtures

Recorded rather than papered over; none is a defect.

| | |
| --- | --- |
| `PROVIDER_SERVICES` codes `CASH-IN` / `CASH-OUT` / `BILL-PAY` | `registryCodeSchema` refuses hyphens. The test substitutes underscores; the fixture keeps the client's wording |
| §7's "nine seeded provisional providers, all inactive" | Right about the migrations. The harness holds **ten**, one of them **active** (`DEMO_BANK`), because the seed activates it |
| `agency_provider_category_revisions` | Uses `previous_agency_module` / `new_agency_module`, not `before_state` |
| `agency_service_providers` | The registrant column is `registered_by`, not `created_by` |
| "five seeded cash kinds" | Six, counting `agency_float` |
| Float movements | The table is `agency_float_replenishments`; there is no `agency_float_movements` |
| `agency_float_reconciliations` | Columns are `variance` and `provider_statement_balance`, not `difference` |
| `cash_account_kinds` | Carries `unique (account_code_prefix)` — correctly. A fixture cannot hard-code `1060`; P7X-07 now takes the next free prefix in the current-asset band so the suite is re-runnable on one database |

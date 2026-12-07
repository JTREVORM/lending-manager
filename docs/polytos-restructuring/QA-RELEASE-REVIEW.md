# POLYTOS — Track C Independent Release-Readiness Review

**Written** 7 December 2026 · **Reassessed** 7 December 2026, against certified Phase 7
`3d0e2c8` · **Reviewer** Track C, independent QA · **Branch** `polytos-release-qa` ·
**Client delivery promised** Wednesday morning, 9 December 2026

This is an **independent** review of `RELEASE-READINESS-CHECKLIST.md`, not a
countersignature of it.

**What this reassessment is measured against.** Phase 7 is now certified at `3d0e2c8`
with four green CI gates (run **47876804356**: checks, database, browser, security
release rehearsal — all success), verified by reading the run, not by accepting the
claim. There is still **no final integrated release**: `polytos-integration` is at
`b6cd2ec` and does **not** contain `3d0e2c8`. Everything executed below therefore ran
against a **disposable trial merge** of those two commits, built per
`FINAL-INTEGRATION-RUNBOOK.md` §2 and **never pushed**.

The first version of this review is superseded by what follows. Nothing it found has
been withdrawn: QA-D1 to QA-D5 are all still recorded, with their original wording, in
`QA-HANDOVER.md` §5, and the defects that were corrected are marked corrected rather
than deleted.

---

## The verdict

> # NO-GO for production on Wednesday morning.
>
> **The software has improved materially since the first review. The two conditions
> that forbid Wednesday have not moved, and only one of them is a software problem.**
>
> 1. **There is still no final release commit.** Phase 7 is certified but **not
>    merged**. Nothing a gate, a suite or this review can certify exists yet.
> 2. **Production has never been read, and there is no approved recovery point.**
>    This forbids a Wednesday deployment *independently of every test result in this
>    repository*. If all eleven software conditions were green tomorrow morning, this
>    one would still be red. **It is not waived here and cannot be waived by testing.**
>
> **What did change, and it is not small.** Phase 7 is certified with four green
> gates. Three of the five recorded defects — **QA-D1, QA-D2 and QA-D5** — are
> corrected, and I verified each by execution rather than by reading the diff. The
> full §7 acceptance suite now runs **43 passed, 0 failed** on the trial merge, and
> the book it writes reconciles to the shilling. **One software defect still blocks
> the integration step: QA-D4.**

---

## 1. The corrected defects, reverified

Executed against the trial merge (integration `b6cd2ec` + Phase 7 `3d0e2c8`), on a
freshly seeded installation, through the real screens as the real roles.

| | Defect | Reverified by | Outcome |
| --- | --- | --- | --- |
| **QA-D1** | Mobile Money module decided by a category **code literal**, 4 routes | **P7X-05c**, **P7X-25**, and a fresh sweep of every `'mobile_money'` literal in `app/` and `lib/` | **CORRECTED.** All four routes resolve the module through the register — `getModuleCategoryCodes()` on the three provider routes, `categoriesForModule()` on the consolidated dashboard. `GET /agency/money/<code>` opens for a provider in an Owner-registered category, and the dashboard lists it |
| **QA-D2** | No screen sets a low-balance floor for an **individual** float line | **P7X-06**, rewritten to set both floors through the screen | **CORRECTED.** `/settings/payments` now carries an optional account chooser that passes `p_account_id`. Two lines of one provider were given **500,000** and **1,000,000** and both landed in `finance_low_balance_thresholds` against their own `account_id` |
| **QA-D5** | The lines screen words a Mobile Money line by the same category literal | **QA-S1** | **CORRECTED.** Each row's word is resolved from the provider's `agency_module`, so a line in an Owner-made category is addressed as a *line* |

**The rule, not the list.** The sign-off I asked for in the first review was that *no
screen decides a provider's module from its category code*. I re-swept all 44
remaining `'mobile_money'` literals in `app/` and `lib/`. **Not one is a category
comparison.** They are module identifiers passed *into* the register lookup — which is
correct — or comments recording the old mistake. The consolidated dashboard also now
handles a register that cannot be read by **saying so**, rather than falling back to
"no narrowing", which would have put the banks on a Mobile Money screen.

---

## 2. QA-D3 — the approved scope clarification

The per-service tariff is **deferred** by the client. Five requirements were approved
in its place, and **all five are met by mechanisms Phase 4E and Phase 7 already
shipped — no competing commission implementation was introduced.**

| | Approved requirement | Verified by |
| --- | --- | --- |
| 1 | Manually entered transaction fees | **FM-1, FM-1b, FM-2, FM-3, FM-6** — ten real postings at 500, 600, 400 and 0 UGX |
| 2 | Correct configured provider commission terms | **P7X-15** — a real day's trading, 750,000 × 90 bps = **6,750**, to the category's own account and no other |
| 3 | Authorized commission exceptions | **P7X-10** — `authorise_agency_commission_exception` exists, is SECURITY DEFINER, and records amount, who, reason and evidence |
| 4 | Configurable service-specific limits | **P7X-10** (three services, three different ceilings) and **P7X-11** (one above its ceiling refused, naming the limit) |
| 5 | Accurate historical accounting | **P7X-10** (`commission_rate_bps_applied` and the model and basis are snapshotted onto each transaction) and **P7X-17** |

**The original finding stands.** `agency_transaction_types` still holds the limits
alone and has no price column. That is recorded, unchanged, in `QA-HANDOVER.md` §5 and
in the P7X-10 row of the matrix, with the deferral recorded beside it.

---

## 3. The withdrawal fee modes — the engine is there, the interface is not

Eleven of twelve independent acceptance tests pass
(`tests/db/withdrawal-fee-modes.acceptance.test.ts`). The twelfth, **FM-UI**, fails,
and it is the finding:

- **The arithmetic is correct and already certified.** `customer_fee_mode` has existed
  since Phase 4E (migration `20261115000500`). A deducted fee moves the net across the
  counter in one line; a separately collected fee moves the gross out and the fee back
  in as **two lines on the same cash account in opposite directions**, so a day of
  separately collected fees is not booked as deductions. A reversal returns the
  drawer, the fee income and the float exactly. An unknown mode, a mode with no fee,
  and a mode on a deposit are each refused.
- **No screen can reach it.** There is no mention of the fee mode anywhere in `app/`,
  `components/`, `lib/data` or `lib/agency`. **Every withdrawal the counter posts
  takes the NULL default.** A cashier cannot choose, so the business can record a
  separately collected fee in the database and cannot record one at the till.

**Whether that blocks the release is the client's call, not QA's.** It is not a
financial-control weakness and it misstates nothing that is posted. It is a
commissioned capability that is unreachable. FM-UI passes the moment Track B lands the
form, with no change to the suite.

---

## 4. A defect in the measuring instrument — QA-D6

**This is the finding I would most want the coordinator to read.**

The P7X suite itself was unreliable. Three helpers returned before the server action
they had just submitted had committed, and one of them waited on a success sentence
that **also matches static page copy** on `/agency/providers`
(`/Provider registered/i` matches *"...so a provider registered on this screen had
nothing it could actually do"*), so it never waited at all.

The visible effect was five scenarios failing against a build in which nothing was
broken — P7X-03, P7X-24, P7X-15, P7X-16, P7X-18. **The invisible effect is the
serious one:** a suite that can report a working screen as broken can also report a
broken one as working. Every row the suite reported missing was present in the
database moments later, which is how it was diagnosed.

**Corrected on `polytos-release-qa`.** Completion is now read from the register, never
from the page. The suite went from **38 passed / 5 failed** to **43 passed / 0 failed**
against the same application commit — the application did not change between those two
runs.

**Consequence for earlier results.** Any §7 figure produced before commit `6b29fe5`
— including this review's own earlier "21 of 25 pass" — was measured with the faulty
instrument and should not be quoted. **Residual risk, recorded and not fixed:**
`sendForVerification` and `verifyAndPost` still wait on `/verification|sent/i` and
`/posted/i`, which are loose enough to match incidental page text. They were left
alone two days before delivery because the scenarios that use them assert the ledger
independently, and changing them now would risk a new flake for no measured gain.

---

## 5. The twelve conditions, independently reassessed

| # | Condition | First review | **Now** | Note |
| --- | --- | --- | --- | --- |
| 1 | Phase 7 certified | ❌ close | ✅ **satisfied** | **Changed.** Four green gates at `3d0e2c8`, CI run **47876804356**, read directly |
| 2 | Final integration complete | ❌ | ❌ **not satisfied** | Phase 7 is not merged. **QA-D4 confirmed still live:** the trial merge auto-merges clean and then fails `npm run typecheck` with **exactly one** error, in `components/portal/portal-membership-panel.tsx`. The enumeration in the first review is independently confirmed — it is the only such file |
| 3 | Phase 9 complete | ⚠️ | ⚠️ **unchanged, not re-verified** | Outside my assignment |
| 4 | Phase 10 complete | ❌ preliminary | ❌ **not satisfied, materially advanced** | **43 passed, 0 failed** on the trial merge. Still not against a final release, which is what this row requires |
| 5 | Four gates green on the final release | ❌ | ❌ **not satisfied** | There is no such commit. CI on `polytos-release-qa` at `6de2d05` covers the test code only |
| 6 | Real document upload verified | ✅ | ✅ **accepted, not re-run** | Outside my assignment |
| 7 | Fresh business setup verified | ✅ | ✅ **corroborated** | The suite provisions categories, providers, kinds, channels, services and lines from a seeded installation, and they work |
| 8 | Financial reconciliation passed | ✅ | ✅ **independently corroborated** | My own read-back of the book the suite authored: **33,724,343 debits = 33,724,343 credits, difference 0**, over 743 lines. Per-line float segregation confirmed (one provider's two lines at 1,250,000 and 0, independent). **FM-7b** re-reconciles after ten postings and a reversal |
| 9 | Combined migration upgrade verified | ⚠️ | ⚠️ **unchanged — a blocker in substance** | "Production is at 236" is still an assumption. **Not waived** |
| 10 | No unresolved critical/high defects | ⚠️ one open | ⚠️ **one open, and it is QA-D4** | QA-D1, QA-D2, QA-D5 corrected and reverified. QA-D3 deferred with an approved scope, verified. **QA-D4 open.** QA-D6 corrected in the suite |
| 11 | Production identities preserved | ❌ | ❌ **not satisfied** | Nothing about production was read by me. **Not waived** |
| 12 | Release and recovery procedures approved | ❌ | ❌ **not satisfied, and decisive** | No recovery point exists. **Not waived** |

**Count: 4 satisfied · 3 satisfied with a qualification · 5 not satisfied.** Condition
1 moved. Nothing else did.

---

## 6. Release-critical defects, in order

| | Defect | Severity | Release-critical? |
| --- | --- | --- | --- |
| 1 | **QA-D4** — the merge conflict git does not report | **Blocking for the integration step** | **Yes for condition 2.** Confirmed today by reproduction. Costs minutes once known. Fix with `paymentMethodLabels(channels)` / `channelLabel(channels, code)`, **not** `paymentMethodLabel(code)`, which falls back to the historical labels and would show a readable *code* for a newly registered channel — the thing F17 exists to prevent |
| 2 | **QA-D6** — the acceptance suite read registers before its own writes landed | **High, for certification** | **Corrected.** It never affected the application. It did affect what was believed about the application, which is why earlier §7 figures should not be quoted |
| 3 | **The withdrawal fee mode interface is absent** | Medium, commissioned capability | **Client's call.** The engine is certified; no screen reaches it |
| 4 | **QA-D3** — no per-service tariff | Low, specification | **No.** Deferred by the client, with five requirements approved and verified in its place |

**No security defect, no RLS weakening and no financial-control weakening was found.**
Every control I tried to get past refused me: self-approval (SD001), a Manager at a
registry, a lending account as a commission account, a transaction over a service
ceiling, a withdrawal over the float, a revision of a system category, a retired
provider at the counter, a retired payment channel on a form, an unknown fee mode, a
fee mode with no fee, and a fee mode on a deposit.

---

## 7. Software readiness is not deployment readiness

These are two different questions and the second is not a harder version of the first.

**Software readiness — close, and improving.** One software defect (QA-D4) stands
between here and an integration that builds. The commissioned Agency and Mobile Money
functionality works: 43 acceptance scenarios, a trial balance that reconciles to the
shilling, float segregated line by line, and every control refusing what it should.

**Deployment readiness — not established, and not a testing problem.** Three
conditions (9, 11, 12) are about a production system **nobody in this repository has
read**, and a recovery point **nobody has approved**. No amount of green testing
converts into either. They are closed by a read and a decision, not by work.

**Neither is waived here.** Production was not contacted at any point in this work, no
migration was applied, nothing was merged into `polytos-integration` or `main`, and no
other track's branch was modified.

---

## 8. What I recommend be offered on Wednesday

1. **A demonstration of the integrated system on the test harness**, driven by the
   acceptance suites — 43 §7 scenarios in under three minutes, which is the Agency
   half of the client's original Scenario E, working.
2. **The two decisions only the client can make**, in writing this week:
   `PRODUCTION-RELEASE-PLAN.md` approval, and **a recovery point**. Condition 12 is the
   cheapest open condition on the list and it is still open.
3. **A read of production**, so condition 9's assumption becomes a fact. It is
   read-only and it gates everything else.
4. **A decision on the withdrawal fee mode interface** — needed at go-live, or after.
5. **A dated release once QA-D4 is fixed and the integration is built**, with the full
   suite re-run against that exact commit. **That run is the only one that can certify
   anything, and it has not happened.**

**No production readiness is declared on a preliminary or unfinished build.**

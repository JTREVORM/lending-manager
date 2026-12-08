# POLYTOS — Track C Independent Release-Readiness Review

**Written** 7 December 2026 · **Reassessed** 7–8 December 2026, against the **final
integrated release candidate** `2d951dc`, re-run at `9f3e9f2` ·
**Reviewer** Track C, independent QA · **Branch** `polytos-release-qa` ·
**Client delivery promised** Wednesday morning, 9 December 2026

This is an **independent** review of `RELEASE-READINESS-CHECKLIST.md`, not a
countersignature of it.

**What this reassessment is measured against — and it has changed.** There is now a
final integrated release candidate. `polytos-integration` is at **`9f3e9f2`**, which
contains:

| | Commit | What it is |
| --- | --- | --- |
| Phase 7, certified | `3d0e2c8` | `polytos-finance-agency`, four green gates, CI run **47876804356** |
| The withdrawal fee correction | `d05539f` | Track B's OD-5 counter control |
| This QA branch | `e124719` | the §7 acceptance suite and the OD-5 database acceptance |
| The integration commit | **`2d951dc`** | *"Integrate the withdrawal fee correction, and wire its acceptance in so it runs"* |
| The newest head | **`9f3e9f2`** | Phase 9's viewport run. **Changes no application code** — every file in `2d951dc..9f3e9f2` is under `docs/` |

Everything below was executed against those exact commits, on a freshly seeded
installation, through the real screens as the real roles. The **disposable trial
merge** the earlier version of this review used is superseded and nothing is quoted
from it.

The first version of this review is superseded by what follows. Nothing it found has
been withdrawn: QA-D1 to QA-D6 are all still recorded, with their original wording, in
`QA-HANDOVER.md` §5, and the defects that have since been corrected are marked
corrected rather than deleted.

---

## The verdict

> # NO-GO for production on Wednesday morning — and the reason is no longer the software.
>
> **The application meets every §7 requirement I was asked to test, on a real
> integrated commit. What forbids Wednesday is production, which nobody has touched —
> and one gate that is red on two tests rather than on the software.**
>
> 1. **Production has never been read**, and **there is no approved recovery point.**
>    This forbids a Wednesday deployment *independently of every test result in this
>    repository*. If every software condition is green — and they now substantially
>    are — this one is still red. **It is not waived here and cannot be waived by
>    testing.**
> 2. **"Production is at migration 236" is still an assumption**, not a fact anyone
>    has established. The combined upgrade is verified against a clean cluster, which
>    is not the same claim.
>
> **What changed, and it is the whole picture.** The final integration exists and
> builds. **QA-D4 is corrected** — the silent merge conflict that blocked the
> integration step is fixed in the integrated tree, and fixed the right way, through
> the channel register. **The withdrawal fee mode interface has landed** and passes
> independent acceptance at both levels: the database suite 12 of 12, and five new
> browser scenarios that drive the two modes through the counter form itself. The
> full acceptance suite passes on the release candidate and the book it writes
> reconciles to the shilling.
>
> **The browser gate is red on two *test* defects**, both of which I reproduced and
> diagnosed: one expects a float account code that per-line segregation has
> superseded, and one is an assertion that can no longer fail for the reason it was
> written. **QA-D7.** Neither is a defect in the application, and **the gate is still
> red**, so condition 5 is not met.
>
> 3. **One release-critical application defect is now open: QA-D8.** Four table
>    constraints and two views judge a date by `CURRENT_DATE` — the UTC day — while
>    every form and every write path in the application uses the *business* day,
>    `Africa/Kampala`. Between **21:00 and 24:00 UTC**, which is **midnight to 3 a.m.
>    in Kampala**, the two clocks disagree by a day and the database refuses dates the
>    application itself produced. For those three hours an officer cannot record a
>    recovery action at all — no call, no visit, no promise to pay, no correction —
>    and what they are told is *"The loan does not satisfy the rules configured for
>    it."* — which names the wrong thing and offers no way out. I found it because the
>    `database` gate went red on a commit of mine that changed two documentation
>    files; **QA-D9** is the test-side half of the same boundary, and I have corrected
>    that half here, in four lines. The fix for QA-D8 is a one-line migration, which
>    §6 of my order forbids me to apply. See **§8** and **§9**.

---

## 1. The corrected defects, reverified

Executed against the release candidate, not against a trial merge.

| | Defect | Reverified by | Outcome |
| --- | --- | --- | --- |
| **QA-D1** | Mobile Money module decided by a category **code literal**, 4 routes | **P7X-05c**, **P7X-25**, and a fresh sweep of every `'mobile_money'` literal in `app/` and `lib/` | **CORRECTED.** All four routes resolve the module through the register. `GET /agency/money/<code>` opens for a provider in an Owner-registered category, and the dashboard lists it |
| **QA-D2** | No screen sets a low-balance floor for an **individual** float line | **P7X-06**, which sets both floors through the screen | **CORRECTED.** Two lines of one provider were given **500,000** and **1,000,000**, and I read both back from `finance_low_balance_thresholds` against their own `account_id`, beside the kind-wide defaults of 200,000 |
| **QA-D5** | The lines screen words a Mobile Money line by the same category literal | **QA-S1** | **CORRECTED.** Each row's word is resolved from the provider's `agency_module` |
| **QA-D4** | A **silent** merge conflict that only `typecheck` catches | Read on the release candidate | **CORRECTED, and correctly.** `app/(portal)/portal/membership/page.tsx` reads `getPaymentChannels()` and passes `paymentMethodLabels(channels)` into the panel; `paymentMethodLabel(code, labels)` falls back to the historical names only for a code recorded before the register existed. Retired channels are included, which §8 requires. This is the fix I recommended, not the lossy one |
| **QA-D6** | The acceptance suite read registers before its own writes landed | The suite's own re-runs | **CORRECTED** on this branch, and carried into the integrated tree |

**The rule, not the list.** The sign-off I asked for in the first review was that *no
screen decides a provider's module from its category code*. Not one of the remaining
`'mobile_money'` literals is a category comparison.

---

## 2. QA-D3 — the approved scope clarification

The per-service tariff is **deferred** by the client. Five requirements were approved
in its place, and **all five are met by mechanisms Phase 4E and Phase 7 already
shipped — no competing commission implementation was introduced.**

| | Approved requirement | Verified by |
| --- | --- | --- |
| 1 | Manually entered transaction fees | **FM-1, FM-1b, FM-2, FM-3, FM-6** and now **QA-F1, QA-F2, QA-F3** — fees entered at the counter and posted |
| 2 | Correct configured provider commission terms | **P7X-15** — a real day's trading, 750,000 × 90 bps = **6,750**, to the category's own account and no other |
| 3 | Authorized commission exceptions | **P7X-10** — `authorise_agency_commission_exception` exists, is SECURITY DEFINER, and records amount, who, reason and evidence |
| 4 | Configurable service-specific limits | **P7X-10** (three services, three different ceilings) and **P7X-11** (one above its ceiling refused, naming the limit) |
| 5 | Accurate historical accounting | **P7X-10** (`commission_rate_bps_applied`, the model and the basis snapshotted onto each transaction) and **P7X-17** |

**The original finding stands.** `agency_transaction_types` still holds the limits
alone and has no price column. That is recorded, unchanged, in `QA-HANDOVER.md` §5 and
in the P7X-10 row of the matrix, with the deferral recorded beside it.

---

## 3. The withdrawal fee modes — delivered, and independently accepted

The interface the first review recorded as missing has landed in `d05539f` and is in
the release candidate. It is accepted here at two levels, by tests that share no
fixture with Track B's own.

**The database suite — `tests/db/withdrawal-fee-modes.acceptance.test.ts`, 12 of 12.**
FM-UI, the one that failed before because no screen mentioned the fee mode, now
passes. Eleven of the twelve passed before the interface existed: the engine was never
the finding.

**The counter — five new browser scenarios, QA-F1 … QA-F5**, in
`tests/e2e/specs/phase7-acceptance.write.spec.ts`. They record real withdrawals
through `/agency/record` as the Secretary, post them as the Owner, and read the
journal back:

| | What it asserts | What the ledger says |
| --- | --- | --- |
| **QA-F1** | the fee deducted from the payout | **one** cash line, credit **99,000** — the net. Fee income `4570` credit **1,000** |
| **QA-F2** | the fee collected separately | **two** cash lines on the same account in opposite directions — credit **100,000** and debit **1,000**, the gross. Same fee income, **1,000**, and the same net drawer |
| **QA-F3** | a withdrawal with no fee | one cash line of **100,000** and **no** `4570` line at all |
| **QA-F4** | an invalid mode is unreachable | the control offers exactly three options — no fee, and the two approved modes — and a **deposit** offers no mode at all |
| **QA-F5** | the reversal | the contra entry mirrors the original line for line: the payout returns to the drawer (**debit 100,000**), the fee leaves it again (**credit 1,000**), the float is given back and the fee income is **debited 1,000** |

**Why QA-F4 is the answer to "invalid fee-mode refusal".** The database refuses an
unknown mode (FM-4a), a mode with no fee (FM-4b) and a mode on a deposit (FM-4c). At
the counter the stronger statement holds: the screen will not transmit a third value,
because it does not offer one. FM-4b was also demonstrated by accident — an early
version of QA-F1 left the fee at zero and the form refused the transaction, saying
*"Enter the fee being deducted or collected, or say that there is no fee on this
transaction."*

**One observation, not a defect.** `lib/domain/agency.ts` now declares the OD-5
vocabulary twice: `AGENCY_CUSTOMER_FEE_MODES` (used by the control and by the zod
schema) and `AGENCY_FEE_MODES` with `isAgencyFeeMode` (used by nothing). The second
predates the correction — it arrived in `861b39b` and has never had a caller on any
branch. No behaviour depends on it. It is worth deleting so that a future third mode
cannot be added to one list and not the other, but it is not release-critical and I
have changed no application code to say so.

---

## 4. A defect in the measuring instrument — QA-D6

**This is the finding I would most want the coordinator to read, and it is not about
the application.**

The P7X suite itself was unreliable. Three helpers returned before the server action
they had just submitted had committed, and one waited on a success sentence that
**also matches static page copy** on `/agency/providers`, so it never waited at all.

The visible effect was five scenarios failing against a build in which nothing was
broken. **The invisible effect is the serious one:** a suite that can report a working
screen as broken can also report a broken one as working.

**Corrected.** Completion is read from the register, never from the page. The suite
went from **38 passed / 5 failed** to **43 passed / 0 failed** against the same
application commit.

**Consequence for earlier results.** Any §7 figure produced before commit `6b29fe5`
— including this review's own earlier *"21 of 25 pass"* — was measured with the faulty
instrument and should not be quoted. **Residual risk, recorded and not fixed:**
`sendForVerification` and `verifyAndPost` still wait on `/verification|sent/i` and
`/posted/i`, which are loose enough to match incidental page text. The scenarios that
use them assert the ledger independently.

**A second instance of the same class, found today and fixed today.** Three of my own
new scenarios failed on first run for reasons that were entirely in the tests: a fee
field whose label changes with the direction of the service, a column that does not
exist, and a required label whose accessible name carries `* (required)`. Each was
found by running the test, not by reading it. **An acceptance suite is only evidence
once it has been run against the thing it describes.**

---

## 5. The twelve conditions, independently reassessed

| # | Condition | First review | **Now** | Note |
| --- | --- | --- | --- | --- |
| 1 | Phase 7 certified | ❌ close | ✅ **satisfied** | Four green gates at `3d0e2c8`, CI run **47876804356**, read directly |
| 2 | Final integration complete | ❌ | ✅ **satisfied** | **Changed.** `polytos-integration` `2d951dc` contains Phase 7, the fee correction and this branch. It typechecks, lints and builds; **QA-D4 is corrected in it** |
| 3 | Phase 9 complete | ⚠️ | ⚠️ **reported complete, not verified by me** | `9f3e9f2` records the three-viewport run, 61 of 64, with the three failures attributed to an ordering dependency in a test. Outside my assignment; **I did not re-run it** |
| 4 | Phase 10 complete | ❌ preliminary | ✅ **satisfied for the §7 scope** | **48 passed, 0 failed, 2.7 minutes** on a freshly seeded installation at `9f3e9f2` — all 25 §7 scenarios, the three §6 inspections and the five OD-5 counter scenarios. The same suite passed **43 of 43** at `2d951dc` before the five were added |
| 5 | Four gates green on the final release | ❌ | ❌ **not satisfied — three of four, and the fourth is now hour-dependent** | At `9f3e9f2`, CI run **47910749842**: checks, database and security release rehearsal **success**; **browser E2E failed**, 2 of 1,557, both test defects — see **§7**. Since then the **`database`** gate has also failed twice (**47920649409**, **47925735247**), on commits that changed documentation only, because both ran after 21:00 UTC — see **§9**. A release cut in that window cannot get four green gates at all |
| 6 | Real document upload verified | ✅ | ✅ **accepted, not re-run** | Outside my assignment |
| 7 | Fresh business setup verified | ✅ | ✅ **corroborated** | The suite provisions categories, providers, kinds, channels, services and lines from a seeded installation, and they work |
| 8 | Financial reconciliation passed | ✅ | ✅ **independently corroborated** | My own read-back of the book the suite authored at `9f3e9f2`: **34,129,943 debits = 34,129,943 credits, difference 0** over 764 lines, **0** unbalanced entries, **0** accounts where the stored balance disagrees with the journal, **6** float lines each on its own ledger account and **0** shared. (At `2d951dc`, the same reads gave **33,724,343 = 33,724,343** over 743 lines.) Read with my own SQL against the database, not through the application |
| 9 | Combined migration upgrade verified | ⚠️ | ⚠️ **unchanged — a blocker in substance** | "Production is at 236" is still an assumption. **Not waived** |
| 10 | No unresolved critical/high defects | ⚠️ one open | ❌ **not satisfied — QA-D8 is open** | QA-D1, QA-D2, QA-D4, QA-D5 corrected and reverified; QA-D6 corrected in the suite; QA-D3 deferred with an approved scope, verified; the fee mode interface delivered and accepted. **But QA-D8 is a release-critical application defect, found 7 December: four constraints judge a business date by the UTC clock, and for three hours of every Kampala morning the recovery file cannot be written to at all (§8).** Its fix is one migration |
| 11 | Production identities preserved | ❌ | ❌ **not satisfied** | Nothing about production was read by me. **Not waived** |
| 12 | Release and recovery procedures approved | ❌ | ❌ **not satisfied, and decisive** | No recovery point exists. **Not waived** |

**Count: 5 satisfied · 3 satisfied with a qualification · 4 not satisfied.**
**This is worse than my last reading, and the change is condition 10.** Two of the
four are about production and not about software. Condition 5 is open on red tests
rather than on a red application — a distinction for the coordinator to act on, not
one that makes a gate green — and it is now also hour-dependent. Condition 10 has
turned from green to red because **QA-D8** is a defect in the application, not in a
test, and it was found after the release candidate was certified.

---

## 6. Release-critical defects, in order

| | Defect | Severity | Release-critical? |
| --- | --- | --- | --- |
| 1 | **QA-D4** — the merge conflict git does not report | was blocking for the integration step | **CLOSED.** Corrected in `2d951dc`, through the channel register, retired channels included |
| 2 | **The withdrawal fee mode interface** | was a commissioned capability with no screen | **CLOSED.** Delivered in `d05539f`; 12 of 12 database acceptance and 5 of 5 counter acceptance |
| 3 | **QA-D6** — the acceptance suite read registers before its own writes landed | High, for certification | **Corrected.** It never affected the application. It did affect what was believed about it |
| 4 | **QA-D3** — no per-service tariff | Low, specification | **No.** Deferred by the client, with five requirements approved and verified in its place |
| 5 | **QA-D7** — the browser gate is red on two **test** defects | **Blocking for condition 5** | **Yes, until the gate is green.** Neither is an application defect. Both are Track B's or the integration's to fix; see §7 |
| 6 | **QA-D8** — four constraints and two views judge a business date by the UTC clock | **High. An application defect** | **Yes.** For three hours of every Kampala morning the recovery file refuses every write, and tells the officer only that *"the loan does not satisfy the rules configured for it"*. One migration fixes it; §6 of my order forbids me to apply it. See §8 |
| 7 | **QA-D9** — the database gate's fixtures date their writes with `current_date` | High, for certification | **Corrected here, in four lines.** Took the gate from 11 failures to 1 inside the window; the last one is QA-D8. 42 of 91 test files carry the same latent mix. See §9 |
| 8 | A duplicate, unused OD-5 vocabulary in `lib/domain/agency.ts` | Cosmetic | **No.** Pre-existing dead code; delete it when convenient (§3) |

**No security defect, no RLS weakening and no financial-control weakening was found.**
QA-D8 denies a control its use for three hours a day; it does not weaken one.
Every control I tried to get past refused me: self-approval (SD001), a Manager at a
registry, a lending account as a commission account, a transaction over a service
ceiling, a withdrawal over the float, a revision of a system category, a retired
provider at the counter, a retired payment channel on a form, an unknown fee mode, a
fee mode with no fee, a fee mode on a deposit, and a fee mode with the fee left at
zero.

---

## 7. QA-D7 — the browser gate at `9f3e9f2`, read and reproduced

CI run **47910749842**, job *browser E2E (production build, fresh seed)*: **1,555
passed, 2 failed, 194 skipped, 41.3 minutes**. I read the job log and reproduced both
on the same commit rather than reporting the summary.

**1. `[FM-2] a fee deducted from the payout posts one cash movement`** —
`tests/e2e/specs/withdrawal-fee-mode.write.spec.ts:391`, Track B's own spec.

The whole of the failure is one field of one leg:

```
- Expected  "code": "1320.DEMO_MTN.BR2601"
+ Received  "code": "1320.DEMO_MTN.BR2601.T7"
            "credit": 0, "debit": 47300, "memo": "Received into float"
```

Every other leg matched, the debit matched, and **one cash movement for the net is
exactly what posted**. The float leg went to the **till's own** ledger account because
by that point in a full run the demonstration provider has tills, and a till's float is
its own account — which is the per-line segregation §7 requires and that **P7X-06**,
**P7X-12** and **P7X-13** assert in the other direction. The expectation is stale: it
hardcodes the provider-level account and so can only hold while the provider has no
till. **The requirement FM-2 states is met.**

It is worth saying where this should have been caught: Track B's own CI run for
`d05539f` (**47899674416**) has been **queued since 19:13 and has never executed**, so
the integration run was the first time this spec ran in a full suite at all.

**2. `the operating branch … is named by a Head Office officer, fixed for a branch
one, and never guessed`** — `tests/e2e/specs/agency-money.write.spec.ts:1328`. The
file is **byte-identical** between the certified Phase 7 head and the integration head,
and it carries a known flake history (`1fcf069`, *"the second-branch fixture collided
with itself about 3% of runs"*).

The scenario sets the Branch `<select>`'s `value` directly through `evaluate`, past the
screen, so that the branch and the till disagree, and then expects a refusal naming a
*different branch*. **Reproduced locally on `9f3e9f2`, on a fresh stack.** What the
database holds afterwards is the answer:

```
provider_reference  status  branch   amount  journal entry
BRMHN49B06          draft   ZHN49B1  10,000  none
```

The row is a **draft at branch B with branch B's own till** — coherent, not
cross-branch — and **no journal was written**.

The reason is in the form's own markup, and it is simpler than a race.
`components/agency/record-form.tsx:421` submits the branch through a **hidden input**,
`<input type="hidden" name="branchId" value={branchId} />`, and the visible `<select>`
beside it **carries no `name` at all** — it is a display control whose `onChange` sets
React state. Setting that `<select>`'s DOM value therefore changes nothing that is
submitted: the hidden input still carries branch B from state, whatever the select
shows. The mismatch is never transmitted, so the assertion **cannot fail for the reason
it was written** — the QA-D6 class of defect, in another track's spec. **No money moved
and no cross-branch record exists.**

**The control it was written to prove is still proven, elsewhere and on this commit.**
`tests/db/agency-transaction-engine.test.ts:2241` — *"refuses a till that belongs to a
different branch than the one named"* — asserts the refusal and that no row survives,
and `agency-foundation.test.ts` asserts the same message twice more. Those run in the
`agency-engine` and `agency` projects inside `npm run test:db`, and the **database gate
is green at `9f3e9f2`**. So the branch control holds; what has lapsed is the browser
evidence for it.

**What I recommend.** Both fixes belong to Track B and the coordinator, not to QA, and
neither touches the application:

1. FM-2 should read the float account from the till it actually chose, as the P7X
   scenarios do, rather than naming `1320.DEMO_MTN.BR2601`.
2. The branch-mismatch scenario should drive the mismatch where it can still happen —
   the server action or the function — or set the branch through a real change event,
   so that React state and the hidden input follow. Note that the same technique would
   be inert against **any** field of this form: every one of them is submitted from
   state through a hidden input.
   Until then it should not be read as evidence that the control works.

### A negative control for the branch scenario, arrived at by accident

The browser gate on **this** branch, at `9ac2db2`, is **green: 1,449 passed, 0 failed,
199 skipped, 29.8 minutes** (run **47990526247**) — and
`agency-money.write.spec.ts:1328`, the branch-mismatch scenario, is test 211 in it and
**passes**. I had expected it to fail here too, and being wrong about that is the most
useful thing to come out of the run, because it is a controlled comparison:

| Tree | The branch control's markup | `agency-money.write.spec.ts:1328` |
| --- | --- | --- |
| this QA branch | `record-form.tsx:246` — `name="branchId"` is on the `<select>` itself | **passes** |
| `polytos-integration` | `record-form.tsx:421` adds `<input type="hidden" name="branchId">` and the `<select>` at 426 carries **no `name`** | **fails** |

Same test, same technique, two trees. The scenario's DOM write reaches a real named
control on this branch and reaches nothing on the integration branch, which is what the
mechanism I described predicts and is now measured rather than reasoned. It also pins
the regression to that one markup change rather than to anything else in the
integration.

**This does not close QA-D7, and nobody should read it that way.** Condition 5 is about
the gate on the commit that is signed, and both of QA-D7's failures live on the
integration branch: `withdrawal-fee-mode.write.spec.ts` is not on this branch at all,
and the markup that defeats the branch scenario is not here either. A green browser gate
on my branch is evidence about my branch.

**I have changed neither.** §6 of my order forbids modifying another track's branch,
and a QA finding is not worth less for being reported instead of patched.

---

## 8. QA-D8 — the day boundary: three hours a day in which the books refuse work

**Found while explaining a red `database` gate on a commit of mine that changed two
documentation files and nothing else.** It is not a regression of anyone's change. It
is a standing defect that only shows between **21:00 and 24:00 UTC**, which is
**00:00–03:00 in Kampala** — the first three hours of the Ugandan business day.

### What is wrong

The business day is `Africa/Kampala` (`company_settings.timezone`, with that default
baked into `public.business_timezone()`). Every write path in the application stamps
its rows with `public.business_date()`, and every form pre-fills the business date.
But four table constraints bound those same user-supplied dates against
**`CURRENT_DATE`**, which is the *UTC* day:

| Table | Constraint | Definition |
| --- | --- | --- |
| `loan_recovery_actions` | `..._action_date_not_future` | `CHECK (action_date <= CURRENT_DATE)` |
| `loan_collateral` | `..._valued_not_future` | `CHECK (valued_on <= CURRENT_DATE)` |
| `loan_salary_details` | `..._employment_started_past` | `CHECK (employment_started_on <= CURRENT_DATE)` |
| `loan_business_details` | `..._trading_since_past` | `CHECK (trading_since <= CURRENT_DATE)` |

Between 21:00 and 24:00 UTC, `business_date()` is **one day ahead of**
`CURRENT_DATE`. Read live in the test database at 21:46 UTC on 7 December:

```
 utc_now                       | utc_date   | tz             | business_date
 2026-12-07 21:46:04.267641+00 | 2026-12-07 | Africa/Kampala | 2026-12-08
```

So a date the application itself produced is rejected by the database as being *in
the future*.

The same codebase already knows the right pattern and uses it in four other
constraints — `clients_date_of_birth_adult`, `guarantors_date_of_birth_adult`,
`memberships_applied_on_plausible`, `benefit_claim_event_date_plausible` all compare
against `now() AT TIME ZONE 'Africa/Kampala'`. The four above were written against
`CURRENT_DATE` instead. That is the whole defect.

### What it costs, at the counter

`loan_recovery_actions` is the severe one, because the user is given no choice:
`components/loans/loan-recovery-panel.tsx:314` submits
`<input type="hidden" name="actionDate" value={today} />`, and `today` is
`businessToday()` from `app/(app)/loans/[loanId]/page.tsx:586`. `businessDateSchema`
validates the **format only** (`lib/validation/common.ts:470`). So between midnight
and 3 a.m. Kampala time the form submits the business date, the database refuses it,
and the officer cannot record a telephone call, a field visit, a promise to pay or a
correction **at all**. The failure they see is a constraint violation, not a business
message.

`loan_collateral.valued_on` is typed by the user rather than pre-filled, so the same
refusal needs the officer to enter their own calendar date — which is the natural
thing to enter. The two loan-application dates are narrower again: they only bite
somebody entering *today* as the day employment or trading began.

Reproduced, not reasoned: with the promise in
`tests/db/security-and-recovery.test.ts:625` dated `public.business_date()` — which is
what the application would send — PostgreSQL answers

```
error: new row for relation "loan_recovery_actions"
       violates check constraint "loan_recovery_actions_action_date_not_future"
```

and with the business clock pinned to midday
(`PGOPTIONS="-c app.business_now=2026-12-07T12:00:00Z"`, the override
`public.business_now()` already honours for a table-owner session) the identical
insert is accepted.

### The same mix-up in two views, which misreport instead of refusing

I swept every constraint, default, view, policy and function in the schema. Two views
read `CURRENT_DATE` as well:

- `loan_recovery_register.promise_status` decides `pending` against `broken` with
  `ra.promised_on >= CURRENT_DATE`, while its own `kept` arm correctly compares
  payments by `payment_business_date(...)`. Two clocks inside one `CASE`. For three
  hours a day a promise that **fell due yesterday** in Kampala still reads `pending`.
- `loan_recovery_status` derives `next_follow_up_on` and `overdue_follow_up_on` by
  `follow_up_on >= CURRENT_DATE`, so an **overdue** follow-up counts as the next one.

Both understate recovery work in the first three hours of the Kampala working day —
the hours an officer would be working the overdue list. **No money moves on either
reading**, so this is an operational misstatement and not a financial one. Being
views, they can call `public.business_date()` directly; only the constraints need the
inline form.

### The correction, which is one line and is not mine to apply

A migration that re-states the four constraints against the business day, e.g.

```sql
alter table public.loan_recovery_actions
  drop constraint loan_recovery_actions_action_date_not_future,
  add  constraint loan_recovery_actions_action_date_not_future
       check (action_date <= (now() at time zone 'Africa/Kampala')::date);
```

`public.business_date()` cannot be called from a `CHECK` (it is not `IMMUTABLE`), so
either copy the inline `AT TIME ZONE` form the other four constraints already use, or
move the guard into a `before insert or update` trigger that can call the function
properly. The trigger is the larger change and the better one — one definition of
"today" in the schema, and a sentence the officer can act on instead of `23514`.

**I could not verify either, and I am not going to pretend otherwise.** The `db` gate
rebuilds the database from the migrations before every run
(`tests/helpers/db-global-setup.ts`), so DDL applied by hand to a throwaway copy — which
is what I tried — is wiped before the first test runs, silently restoring
`CHECK (action_date <= CURRENT_DATE)` underneath the suite. The fix has to land as a
migration to be testable at all, and §6 of my order forbids me to write one. A further
wrinkle for whoever does: the `app.business_now` override that makes QA-D9 reproducible
at any hour **cannot** reach a `CHECK` constraint, so the constraint half has to be
verified inside the real 21:00–24:00 UTC window. The two views can be verified under the
pin, because a view may call `public.business_date()`. **§6 of my order forbids me to apply a migration, and I have not.** Two
columns also default to `CURRENT_DATE` — `loan_recovery_actions.action_date` and
`agency_transactions.transaction_date`; the agency counter always passes
`public.business_date()` explicitly (`20261115000500_agency_customer_fee_mode.sql:601`)
so that default is dead weight rather than a defect, but it should go the same way.

**Severity: release-critical.** It is a defect in the application, found in the
application, that denies staff a whole function for three hours of every day — and it
is three hours that Kyanja's own staff will be awake for before the others, because
those three hours are its morning. It is also the cheapest fix in this document.

---

## 9. QA-D9 — the `database` gate cannot go green when the release is cut after 21:00 UTC

The same day boundary, on the test side. This is what made the gate red, and it is
separate from QA-D8 because ten of the eleven failures were the tests' own fault.

**Evidence that it is the clock and nothing else.** CI run **47920649409**
(`dbee677`, two documentation files, started 21:16 UTC) and run **47925735247**
(`7bd8a45`, started 21:41 UTC) both failed the gate with the *same* **11 failed,
2,075 passed** over the same five files and the same eleven test names. I reproduced
all eleven locally on the same tree at 21:42 UTC, then re-ran the identical files,
database and commit with only the business clock changed:

| Run | Business clock | Result |
| --- | --- | --- |
| `tests/db/{cash-sufficiency,money-movement,reconciliation-as-of}` | real, 21:42 UTC | **9 failed**, 64 passed |
| the same three files | pinned to midday | **73 passed, 0 failed** |
| `tests/db/{security-and-recovery,separation-of-duties}` | real, 21:48 UTC | **2 failed**, 44 passed |
| the same two files | pinned to midday | **46 passed, 0 failed** |
| all five files, **before** the four corrections below | pinned to `2026-12-08T22:30:00Z` | **11 failed**, 108 passed |
| all five files, **after** them | the same pin | **1 failed**, 118 passed — and the one is QA-D8 |
| the whole `db` project, after them | real, 04:42 UTC, **outside** the window | **2,086 passed, 0 failed** across 91 files |

Nothing else differed in any pair. The gate is a function of the hour it runs in.

**It reproduces on demand, without waiting for the clock.** `public.business_now()`
already honours a session override for a table-owner session
(`20261007000200_business_date.sql`), so

```bash
PGOPTIONS="-c app.business_now=2026-12-08T22:30:00Z" npm run test:db
```

puts the suite inside the window at any hour. That is how the last two rows above
were measured, and it is the cheapest way for the coordinator to check the fix
without scheduling a build for midnight.

**The skew cuts both ways.** A run I pinned to midday on 7 December crossed real
midnight UTC while it was still going, which left the business clock a day *behind*
`current_date` — the mirror image. A **different** set of 8 tests failed in 4 other
files (`ledger-posting`, `member-loan-approval`, `member-loan-concurrency`,
`membership-hardening`), none of which fail in the window. Both skews are the same
defect in the fixtures, and the suite has no guard against either.

**Why.** The fixtures post with `current_date` — the UTC day — while the functions
under test use `business_date()`. Two guards then disagree with the tests:

1. `public.register_receipt_restrictions`
   (`20261120000100_cash_availability.sql:248`) returns 0 when
   `p_entry_date < public.business_date()`, deliberately, so that a backfill of
   historical receipts is not frozen behind a confirmation queue. After 21:00 UTC a
   receipt the fixture posts on `current_date` *is* dated before the business day, so
   no `cash_receipt_confirmations` row is written, `pending` is 0, and the nine
   assertions that turn on the confirmation queue fail. **The function is right. The
   fixture is wrong.**
2. `public.submit_reconciliation` refuses `v_date > public.business_date()`. Two
   tests pass `current_date + 1` and expect a refusal; after 21:00 UTC
   `current_date + 1` *is* the business date, which is not in the future, and the call
   properly succeeds. **The guard is right. The assertion is wrong.**

**Corrected here, in four lines.** One date expression per file, on this branch:

| File | Line | Was | Now |
| --- | --- | --- | --- |
| `tests/db/cash-sufficiency.test.ts` | 134 | `current_date` | `public.business_date()` |
| `tests/db/money-movement.test.ts` | 662 | `current_date + 1` | `public.business_date() + 1` |
| `tests/db/reconciliation-as-of.test.ts` | 261 | `current_date + 1` | `public.business_date() + 1` |
| `tests/db/separation-of-duties.test.ts` | 308 | `current_date` | `public.business_date()` |

With those four, the whole `db` project run at 21:54 UTC — inside the window that was
failing — is **2,085 passed, 1 failed of 2,086 across 91 files**. The one that
remains is `security-and-recovery.test.ts:617`, and it is **QA-D8**: it cannot be
fixed from the test side, because the date the application would send is the date the
constraint refuses. Fix the constraint and the gate is green at every hour.

I changed only the four date expressions. I did not rewrite the suites, and I did not
touch `tests/db/security-and-recovery.test.ts` at all, so the coordinator can decline
the four lines without unpicking anything else.

**The latent part, which is the finding worth keeping.** `current_date` appears in
**42** of the 91 database test files. Only five fail today because only eleven
assertions happen to straddle the boundary; the rest are one edit away from doing the
same. A convention — *test fixtures date their writes with `public.business_date()`,
never `current_date`* — is worth more to this suite than these four lines.

---

## 10. Software readiness is not deployment readiness

These are two different questions and the second is not a harder version of the first.

**Software readiness — established, for the scope I was given.** The integrated
release candidate builds, passes its gates, and meets the §7 acceptance requirements
on a real commit rather than on a trial merge. The commissioned Agency and Mobile
Money functionality works: the acceptance scenarios pass, the trial balance reconciles
to the shilling, float is segregated line by line, each line carries its own floor, and
every control refuses what it should.

**Deployment readiness — not established, and not a testing problem.** Three
conditions (9, 11, 12) are about a production system **nobody in this repository has
read**, and a recovery point **nobody has approved**. No amount of green testing
converts into either. They are closed by a read and a decision, not by work. Condition
12 is the cheapest open item on the whole list and it is still open.

**Neither is waived here.** Production was not contacted at any point in this work, no
migration was applied, nothing was merged into `polytos-integration` or `main`, and no
other track's branch was modified.

---

## 11. What I recommend be offered on Wednesday

1. **A demonstration of the integrated system on the test harness**, driven by the
   acceptance suites — the §7 scenarios and the five OD-5 counter scenarios in under
   four minutes, which is the Agency half of the client's original Scenario E,
   working.
2. **The two decisions only the client can make**, in writing this week:
   `PRODUCTION-RELEASE-PLAN.md` approval, and **a recovery point**.
3. **A read of production**, so condition 9's assumption becomes a fact. It is
   read-only and it gates everything else.
4. **The one-line migration for QA-D8**, which I rank first among the software items
   because it is the only open defect in the application and the cheapest to correct.
   Four constraints have to judge a business date by the business clock. Until they
   do, the system refuses a whole function for the first three hours of every Kampala
   working day — and a Wednesday-morning handover in Kampala is close enough to that
   window to be worth saying out loud.
5. **The fourth gate made green** on whatever commit is signed. The browser gate is
   red on two test defects, diagnosed in §7, both an hour's work for the track that
   owns them. The database gate is red **whenever the release is cut after 21:00
   UTC**; four lines on this branch take it from eleven failures to one, and the one
   is QA-D8 (§9). Nobody should sign condition 5 on three gates and an explanation —
   least of all on mine. **Do not cut the release between 21:00 and 24:00 UTC** until
   QA-D8 is fixed; before that, a red database gate there means nothing about the
   commit.
6. **A dated release once conditions 5, 9, 10, 11 and 12 are closed.** The application
   side is ready to be released on a date the client's own procedures permit, with
   QA-D8 corrected.

**No production readiness is declared on an uninspected production system.**

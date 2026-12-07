# POLYTOS — Track C Independent Release-Readiness Review

**Written** 7 December 2026 · **Reviewer** Track C, independent QA · **Branch**
`polytos-release-qa` · **Client delivery promised** Wednesday morning, 9 December 2026

This is an **independent** review of `RELEASE-READINESS-CHECKLIST.md`, not a countersignature
of it. It was written after executing all 25 of `ACCEPTANCE-TEST-MATRIX.md` §7's scenarios
against a trial merge of integration `ed8b21d` + Phase 7 `3907cd1` — see `QA-HANDOVER.md`.
Where I agree with the checklist I say so briefly; the value is in the four places where my
evidence changes a row.

---

## The verdict

> # NO-GO for production on Wednesday morning.
>
> I reach the same verdict as `RELEASE-READINESS-CHECKLIST.md`, by partly different reasoning.
> **Two conditions are the blockers, and only one of them is a software problem:**
>
> 1. **There is no final release commit.** Phase 7 is not certified and not merged, so there is
>    nothing a gate, a suite or this review can certify. Everything I ran, I ran against a
>    **disposable trial merge that must never be pushed**.
> 2. **Production has never been read, and there is no approved recovery point.** This forbids
>    a Wednesday deployment *independently of every test result in this repository*. If all
>    twelve software conditions were green tomorrow morning, this one would still be red, and
>    it is the one that cannot be fixed by working harder on the code.
>
> **The system itself is in better shape than the checklist's count of 3 / 3 / 6 suggests.** On
> the strength of 38 passing acceptance tests over the registries, the provisioning chain, the
> two-officer controls, the counter, the float, the commission and the retirement path, plus a
> trial balance that reconciles to the shilling, **the functionality the client commissioned
> largely works.** What is missing is a certification, an integration, and a decision about
> what happens if the release goes wrong.

---

## Where I differ from the checklist

### 1. Condition 10 understates QA-D1, in width and in confirmation

The checklist records the money-page defect as *"three places — `app/(app)/agency/money/[providerCode]/page.tsx`
lines 56, 73, 79"*, confirmed by reading.

**It is four routes plus two more call sites, and I confirmed all of it by executing it in a
browser.** The one the checklist
does not name is the widest: `app/(app)/agency/money/page.tsx:44-45`, the **consolidated Mobile
Money dashboard**, which omits an Owner-registered provider entirely. Also
`[providerCode]/commission/page.tsx:52` and `[providerCode]/statements/page.tsx:57`.

`GET /agency/money/XENO9U3` returned **404** for an active, fully provisioned Mobile Money
provider, while `/agency/lines?module=mobile_money` listed the same provider correctly. Full
root cause, file-and-line table and recommended correction: `QA-HANDOVER.md` §5, QA-D1.

**And it is a pattern, not a call site.** I swept every `'mobile_money'` literal in `app/` and
`lib/`. Two further sites compare a **category code** rather than a module:
`app/(app)/agency/lines/page.tsx:208` and `:268`, which name the line's card and its suspend
button. On the Mobile Money lines screen itself, a line in an Owner-registered category is
addressed as **"Agent account Kira head office line"** — recorded as **QA-D5**, confirmed by
QA-S1, low severity, same one-line fix. Everything else the sweep found compares an
`agencyModule`, which is correct. **The sign-off for condition 10 should therefore be a rule,
not a list of lines: no screen decides a provider's module from its category code.**

**Consequence for the row.** I agree it is not release-affecting *today*, for the checklist's
own reason: with Phase 7 absent no category can be registered. I disagree that it should be
carried as a single-file defect. **The sign-off line for condition 10 should read: the four
money routes resolve the module through the register, re-verified by P7X-25 and P7X-05c.**

### 2. Condition 4's "prepared and not executed" is no longer true

The checklist records the 25 §7 scenarios as *"prepared and not executed"*. **They are now
implemented as executable browser tests and executed end to end** — 43 tests, 5.3 minutes,
`tests/e2e/specs/phase7-acceptance.write.spec.ts` on `polytos-release-qa`, three of them the
§6 inspections §7 does not reach.

This does **not** satisfy condition 4, and I am not claiming it does: §2 of the order requires
the run to be against the **final integrated release**, and there is not one. But the row's
*risk* has changed character. It was "nobody knows whether the §7 scenarios will pass." It is
now "**21 of 25 pass on a trial merge, and the 4 that do not are understood, root-caused and
assigned**" — with two §6 inspections closed as no-defect alongside them. That is a materially
different thing to carry into a client conversation, and it
removes the possibility of a late surprise in the Agency half.

### 3. Two findings that no condition currently carries

| | |
| --- | --- |
| **QA-D2** — no screen sets a low-balance floor for an **individual** agency float line | A §7 acceptance requirement (P7X-06) with no implementation. The mechanism exists — `finance_low_balance_thresholds.account_id`, `set_low_balance_threshold(p_cash_kind, p_account_id, …)` — and no screen passes an account. **Missing acceptance coverage against condition 4, not a financial defect.** Owner: Track B |
| **QA-D4** — a merge conflict git does not report | `components/portal/portal-membership-panel.tsx` imports `PAYMENT_METHOD_LABELS`, which Track B removed. It **auto-merges clean and then fails `npm run typecheck`**. I verified by enumeration that it is the only such file of the 22 that import the symbol. **Condition 2 cannot be satisfied by the merge as `FINAL-INTEGRATION-RUNBOOK.md` §2 describes it** — the runbook lists ten conflicts; this is an eleventh. Owner: Claude 1 |

### 4. Condition 1 — I corroborate the addendum, independently

I read CI run **47817023239** at `3907cd1` before seeing `PHASE-7-INDEPENDENT-REVIEW.md` §13,
and reached the same conclusion: 3 of 4 gates green, the database gate now passing, and all
three remaining browser failures are **one harness defect** —
`page.screenshot: Protocol error (Page.captureScreenshot)` at `tests/e2e/specs/evidence.ts:49`
with `fullPage: true`, after every assertion in each test had already passed. **Phase 7 at
`3907cd1` shows zero confirmed application defects in CI.**

Two notes an independent reviewer should add.

- **I hit the same harness defect**, which is why this suite uses its own screenshot helper
  that falls back to a viewport capture when `fullPage` throws. That is corroboration from a
  second, unrelated suite: the defect is in the harness, not in Phase 7's pages.
- **Certification is still Track B's to declare, and a red gate is still red.** Condition 1
  stays ❌. "Close" is not "certified", and the client's order conditions the merge on their
  confirmation.

---

## The twelve conditions, independently assessed

Where my assessment matches the checklist I do not repeat its evidence.

| # | Condition | Checklist | Track C | Note |
| --- | --- | --- | --- | --- |
| 1 | Phase 7 certified | ❌ close | ❌ **agree** | Corroborated independently from CI run 47817023239. Zero confirmed application defects; one red gate; Track B's call |
| 2 | Final integration complete | ❌ not started | ❌ **agree, with an addition** | **QA-D4**: the merge as described will fail typecheck on one file git does not flag |
| 3 | Phase 9 complete | ⚠️ two deferred | ⚠️ **agree, not independently re-verified** | Outside my assignment; I did not re-audit it |
| 4 | Phase 10 complete | ❌ preliminary | ❌ **agree, materially advanced** | The 25 §7 scenarios are now executed: 21 pass, 4 fail with root causes. Still not against a final release. **QA-D2 is a coverage gap this row should carry** |
| 5 | Four gates green on the final release | ❌ no such commit | ❌ **agree** | Nothing to assess. My own suite has never run on a final release either |
| 6 | Real document upload verified | ✅ | ✅ **accepted, not re-run** | Outside my assignment |
| 7 | Fresh business setup verified | ✅ | ✅ **accepted, and partly corroborated** | My suite provisions providers, categories, kinds and channels from a seeded installation and they work |
| 8 | Financial reconciliation passed | ✅ | ✅ **independently corroborated** | My own read-back: **53,805,679 debits = 53,805,679 credits, difference 0**, across a book my suite authored. Per-line float segregation verified; no cross-provider contamination |
| 9 | Combined migration upgrade verified | ⚠️ rehearsal only | ⚠️ **agree, and this is a blocker in substance** | "Production is at 236" is an assumption. See the verdict |
| 10 | No unresolved critical/high defects | ⚠️ one open | ⚠️ **one open, wider than recorded** | QA-D1 is four routes, confirmed by execution. QA-D2 and QA-D3 are recorded but are not release-safety defects |
| 11 | Production identities preserved | ❌ measured at release | ❌ **agree** | Nothing about production was read by me either, by instruction |
| 12 | Release and recovery procedures approved | ❌ awaiting client | ❌ **agree, and it is the decisive one** | No recovery point exists. This is the condition that forbids Wednesday regardless of software state |

**Count, independently: 3 satisfied · 3 satisfied with a qualification · 6 not satisfied.** The
same arithmetic as the checklist, on partly different evidence.

---

## Release-critical defects, in order

| | Defect | Severity | Release-critical? |
| --- | --- | --- | --- |
| 1 | **QA-D1** — the Mobile Money module decided by a category code literal, 4 routes | **High, operational** | **Yes, the moment Phase 7 lands.** Not today, because no category can be registered without Phase 7. It defeats the headline capability Phase 7 was commissioned for: a provider in a category the Owner registered is invisible to the module it belongs to |
| 2 | **QA-D4** — the silent merge conflict | **Blocking for the integration step** | **Yes for condition 2**, and it costs minutes once known |
| 3 | **QA-D5** — the lines screen words a Mobile Money line by the same category literal | Low | **No**, but it should be fixed in the same change as QA-D1: it is the same mistake, and leaving it proves the fix was applied to a list of lines rather than to the rule |
| 4 | **QA-D2** — no per-line low-balance floor | Medium | **No.** An acceptance gap against §7, not a financial control |
| 5 | **QA-D3** — no per-service fee or commission | Low, specification | **No.** Probably matrix drift. A schema change two days before delivery would be the larger risk |

**No security defect, no RLS weakening and no financial-control weakening was found.** Every
control I tried to get past refused me: self-approval (SD001), a Manager at a registry, a
lending account as a commission account, a transaction over a service ceiling, a withdrawal
over the float, a float purchase over the till, a revision of a system category, and a retired
provider at the counter.

---

## What I recommend be offered on Wednesday

Not a production release. In the order I would put them to the client:

1. **A demonstration of the integrated system on the test harness**, driven by the acceptance
   suites — including the §7 Agency scenarios, which are the ones the client's original
   Scenario E asked for. 38 passing scenarios in five minutes is a credible demonstration of
   the commissioned functionality.
2. **The two decisions only the client can make**, put to them in writing this week:
   `PRODUCTION-RELEASE-PLAN.md` approval, and **a recovery point**. Condition 12 can be closed
   by a decision, not by work; it is the cheapest condition on the list and it is still open.
3. **A read of production**, so that condition 9's assumption becomes a fact. It is a
   read-only operation and it is the gate to everything else.
4. **A dated release once Phase 7 is certified and QA-D1 is corrected** — with the acceptance
   suite re-run against the final integrated release, which is the only run that can certify
   anything.

**No production readiness is declared on a preliminary or unfinished build, and production was
not contacted at any point in this work.**

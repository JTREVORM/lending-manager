# POLYTOS — Release Readiness Checklist

The go/no-go. **One page, twelve conditions, and a verdict.**

**Assessed** 7 December 2026 · **Branch** `polytos-integration` · **Head assessed** `1a3ba05`, reviewed again at `5646086`
· **Client delivery promised** Wednesday morning, 9 December 2026

---

## The verdict

> # NO-GO
>
> **Of the twelve mandatory conditions: three are satisfied outright, three are satisfied
> with a stated qualification, and six are not satisfied.**
>
> The blocking condition is the first one: **Phase 7 is not certified.** Two of its four CI
> gates are red on `polytos-finance-agency` at `f0aa6f7`, and until it is certified there is
> nothing to integrate, so conditions 2, 4 and 5 cannot be satisfied either.
>
> **This is not a judgement about quality.** The work that exists is in good order: 2,831
> database tests, 2,993 unit and integration tests, four green gates on the integration head,
> 68 of 69 lifecycle scenarios passing on an empty installation, and a financial book that
> reconciles across 41 identities. The missing items are a phase that has not finished and
> two decisions the client has not made.

### What a release on Wednesday morning would actually mean

| | |
| --- | --- |
| Deploying the **integration head as it stands** | Possible, and it would probably work — but it is the **preliminary** integration, so the Agency half is Phase 6's, not Phase 7's. The client would be receiving a system without the provider and payment-method registration work |
| Deploying with **Phase 7 merged unfinished** | **Forbidden** by §11, and rightly: two gates are red |
| Deploying with **no approved recovery point** | Possible, and it is the decision most likely to be regretted. §0 of `PRODUCTION-RELEASE-PLAN.md` shows the fifteen migrations cannot be reversed by redeploying |

**§8 below sets out what the client can be offered instead**, because "not ready" is not a
useful answer on its own two days before a delivery.

---

## 1. The twelve conditions

| # | Condition | State | Evidence, or what is missing |
| --- | --- | --- | --- |
| 1 | **Phase 7 certified** | ❌ **NOT SATISFIED — but close** | Reassessed 7 Dec, late: `polytos-finance-agency` has moved to **`3907cd1`**, CI run **47817023239**. The **database gate is now green** — the eleven unreviewed baseline entries are resolved — and the browser gate is down to **3 failures of 1,427** from 14. All three are transient screenshot captures in `evidence.ts`, after the assertions they follow had passed, and `PHASE-7-INDEPENDENT-REVIEW.md` §13 disproves five explanations and names the harness-only remedy. **No Phase 7 behaviour is in question. But one gate is red, and certification is Claude 2's to declare.** |
| 2 | **Final integration complete** | ❌ **NOT SATISFIED — not started, and it must not be** | The client's Final Integration and Release Certification order conditions the merge on their confirmation that Phase 7 is certified; that confirmation has not been given. The procedure is prepared in `FINAL-INTEGRATION-RUNBOOK.md`, and a disposable trial merge has measured what it faces: **10 conflicts, 257 migrations, no duplicate timestamps**. Only F16 (`20261204160000_agency_provider_category_registry.sql`) is on the integration branch. F17 (`cash_account_kinds`, `payment_channels`) and the §5 registration screens are not. Blocked by 1 |
| 3 | **Phase 9 complete** | ⚠️ **SATISFIED, with two findings deferred by the client's own instruction** | F9-01, F9-04, F9-05, F9-06 corrected and re-verified on this head (`PHASE-9-AUDIT.md` §7.6). F9-02 and F9-03 are held because §4 of the acceptance order says to hold them: *"F9-02 and F9-03 remain deferred until the final Phase 7 integration."* The 404 tab title is measured and immovable without a 31-file change (§7.5) |
| 4 | **Phase 10 complete** | ❌ **NOT SATISFIED — preliminary only** | 69 scenarios implemented, **68 passed, 1 skipped, 0 failed** on an empty installation (`ACCEPTANCE-TEST-MATRIX.md` §5). But §2 of the order requires every one to be **rerun against the final integrated release**, and the 25 Phase 7-dependent scenarios (§7) are **prepared and not executed**. Blocked by 1 and 2 |
| 5 | **All four CI gates green on the final release** | ❌ **CANNOT BE SATISFIED YET** | There is no final release commit. On the head assessed, `1a3ba05`, **all four reported green** — CI run **47812616081**: checks/unit/integration/build 4m53s ✅, security release rehearsal 4m34s ✅, database 5m06s ✅, browser E2E 48m42s ✅. The four documentation commits since it touch no application code. **But a gate green on a different SHA says nothing about the final release commit, and there is no final release commit** — Phase 7 is not merged |
| 6 | **Real document upload verified** | ✅ **SATISFIED** | `--project=document-storage`, **22 passed**, re-run on this head against the real `supabase/storage-api:v1.28.3` with a live object store. Not a mock: an authorized upload, a retrieval, a refused file type and a refused cross-customer read |
| 7 | **Fresh business setup verified** | ✅ **SATISFIED** | Three independent runs on this head: `opening-business` **19 passed**; `fresh-install` **11 passed**; and Phase 10 Scenario A, **16 tests**, which takes a bootstrap-only installation all the way to a business that can lend |
| 8 | **Financial reconciliation passed** | ✅ **SATISFIED** | `npm run certify:financial` on this head: **41 identities, 39 pass, 2 explained, 0 vacuous, 0 fail**. Plus Phase 10 Scenario G, **11 tests**, reconciling a book the suite itself authored from nothing |
| 9 | **Combined migration upgrade verified** | ⚠️ **SATISFIED IN REHEARSAL ONLY** | `COMBINED-MIGRATION-PLAN.md` §4: 236 → 250 on a local cluster, every staff row's `md5` identical, capabilities added only, `role_permissions` identical to a fresh install. **But the production ledger has never been read**, so "production is at 236" is an assumption. §2 of `PRODUCTION-RELEASE-PLAN.md` is the read that must happen first |
| 10 | **No unresolved critical or high-severity defects affecting release safety** | ⚠️ **ONE OPEN, NOT RELEASE-AFFECTING TODAY** | **P7X-25**: the agency money page decides a provider's module by comparing its category **code** against literals, in three places — `app/(app)/agency/money/[providerCode]/page.tsx` lines 56, 73, 79. F16 made the module a column precisely to avoid this. Confirmed on this head. It is **not** release-affecting while Phase 7 is absent, because no category can be registered; it **becomes** release-affecting the moment Phase 7 lands. Deliberately not corrected: §11 forbids pre-empting Phase 7 on its own surface |
| 11 | **Production identities preserved** | ❌ **CANNOT BE SATISFIED BEFORE THE RELEASE** | By its nature this is measured **at** the release, not before it. The procedure is `PRODUCTION-RELEASE-PLAN.md` §4, and its queries have been tested verbatim against a local 251-migration database. The rehearsal result is condition 9's. **Nothing about production has been read** |
| 12 | **Release and recovery procedures approved** | ❌ **NOT SATISFIED — awaiting the client** | `PRODUCTION-RELEASE-PLAN.md` is written, and its commands tested where they can be. **It is not approved**, and §7 of it — the recovery point — is a decision only the client can make. **There is currently no recovery point at all** |

### Count

| | |
| --- | --- |
| ✅ Satisfied | **3** — conditions 6, 7, 8 |
| ⚠️ Satisfied with a stated qualification | **3** — conditions 3, 9, 10 |
| ❌ Not satisfied | **6** — conditions 1, 2, 4, 5, 11, 12 |

**Conditions 11 and 12 are the two that do not depend on Phase 7.** Condition 12 can be
satisfied this week by the client reading and approving the release plan and choosing a
recovery mechanism. Condition 11 can only be satisfied during the release itself.

---

## 2. The dependency chain, so the order of work is not guessed at

```
  (1) Phase 7 certified          <- Claude 2, on polytos-finance-agency
        |
        v
  (2) Final integration          <- merge, resolve, regenerate, re-run everything
        |
        +-------------------------------+
        v                               v
  (4) Phase 10 rerun            (5) Four gates on the release commit
      + the 25 P7X scenarios
        |                               |
        +---------------+---------------+
                        v
              (12) Procedures approved   <- the client, and it can start NOW
                        |
                        v
                   RELEASE  ->  (11) Identities preserved, measured during it
```

**Nothing downstream of (1) can be hurried by working harder on it.** The two items on the
critical path that are not Claude 2's are condition 12 and the recovery-point decision, and
both are the client's.

---

## 3. What was verified in this session, on this head

Re-measured rather than read from the record, because a result on an earlier commit is not a
result on this one:

| What | Command | Result |
| --- | --- | --- |
| Phase 10 lifecycle, empty installation | `E2E_PHASE_10=1 npx playwright test --project=phase-10` | **68 passed, 1 skipped, 0 failed** |
| Real document upload, real object store | `E2E_STORAGE=1 … --project=document-storage` | **22 passed** |
| Opening a business from nothing | `E2E_OPENING_BUSINESS=1 … --project=opening-business` | **19 passed** |
| Fresh installation, membership | `--project=fresh-install` | **11 passed** |
| Financial book | `npm run certify:financial` | **41 identities: 39 pass, 2 explained, 0 fail** |
| Audit trail wording (F9-05) | `npx vitest run tests/unit/audit-action-labels.test.ts` | **7 passed** |
| One `<main>` landmark (F9-01) | browser, three routes, as the Owner | `mains: 1`, `h1s: 1`, skip link resolves |
| Typecheck, lint, format | `tsc --noEmit`, `eslint`, `prettier --check` | clean |

**Total browser scenarios run in this session: 120.** None of them is a mock, a stub or a
service-role shortcut; every one signs in through the real login form.

---

## 4. What is explicitly NOT claimed

Listed so that no reader can take this checklist for more than it is:

- **Not** that Phase 7 works. It is not certified and this session did not touch it.
- **Not** that the integrated application works. The integration is preliminary.
- **Not** that Phase 10 is certified. §2 of the order forbids that reading, and condition 4
  records it as preliminary.
- **Not** that production is at migration 236. Never read.
- **Not** that a production apply will succeed. Rehearsed on local PostgreSQL 16 with the
  harness's Supabase shim; a hosted apply additionally involves real `auth`, real `storage`,
  real roles and the real ledger.
- **Not** that a recovery point exists. It does not.
- **Not** production readiness. §11 of the order forbids declaring it, and this document does
  not.

---

## 5. The three refusals this checklist is built to prevent

| Temptation | Why it must be refused |
| --- | --- |
| Marking condition 4 "complete" because 68 of 69 passed | The 69 are the **preliminary** scenarios. The 25 Phase 7-dependent ones have not been run, and §2 requires the whole set to be rerun after integration. A green preliminary run recorded as certification is how a system ships untested |
| Merging Phase 7 unfinished to satisfy conditions 1 and 2 | Two gates are red. §11 forbids it. A red Database security gate that turns out to be bookkeeping is still a red gate until it is green |
| Releasing without condition 12 | There is no down migration. `PRODUCTION-RELEASE-PLAN.md` §0 counts it: 55 functions and 11 views replaced, 14 triggers and 4 RLS policies dropped and re-created. Redeploying the old application does not put any of that back |

---

## 6. Sign-off, when the time comes

No condition is marked satisfied by whoever did the work on it alone.

| Condition | Who signs | What they are signing |
| --- | --- | --- |
| 1 | Claude 2, then independent check | Four gates green on the Phase 7 head, with run ids |
| 2 | Whoever performs the integration | Conflicts resolved, artefacts regenerated not merged, full suite re-run |
| 3 | Done — this session | With F9-02 and F9-03 recorded as client-deferred |
| 4 | Whoever reruns Phase 10 | All 69 **plus** the 25 P7X scenarios, on the final release |
| 5 | Release operator | Four conclusions, on the release SHA, quoted |
| 6, 7, 8 | Done — this session, on `1a3ba05`, four green gates (run 47812616081) | To be re-confirmed on the final release commit |
| 9 | Release operator | **After** reading the production ledger (§2 of the release plan) |
| 10 | Independent reviewer | P7X-25 corrected, or explicitly accepted by the client in writing |
| 11 | Release operator | The two `diff`s from §4 of the release plan, both empty |
| 12 | **The client** | The release plan read, and the recovery mechanism chosen, located and tested |

---

## 7. What has to happen, in order

1. **Claude 2 finishes Phase 7** and gets four green gates. `PHASE-7-INDEPENDENT-REVIEW.md`
   §11 gives a recommended order of work and says which failures are bookkeeping and which
   are real.
2. **The client decides the recovery point** — `PRODUCTION-RELEASE-PLAN.md` §7. This does not
   wait for anything and is the one thing that can start immediately.
3. **The client reads and approves the release plan** — condition 12.
4. **Phase 7 is integrated** onto `polytos-integration`, properly: conflicts resolved,
   certification artefacts regenerated rather than merged, the whole suite re-run.
5. **P7X-25 is corrected** — the money page's module literals — because it stops being
   harmless the moment step 4 lands.
6. **Phase 10 is rerun in full on the integrated release**, all 69, plus the 25 P7X scenarios
   implemented against the now-present interfaces.
7. **A release commit is named**, its four gates confirmed green on that SHA, and this
   checklist re-assessed against it.
8. **Then** the release, by `PRODUCTION-RELEASE-PLAN.md`, start to finish, with its record.

---

## 8. What can honestly be offered on Wednesday

The client was promised a delivery. Three options, with what each actually is:

| Option | What it is | Honest assessment |
| --- | --- | --- |
| **A. Demonstrate the preliminary integration** | The integration head, on a demonstration installation, walked through Scenarios A–G as a live demonstration — business setup, capital, a customer, a loan from draft to closed, a member, the controls refusing, the books reconciling | **Recommended.** It is real, it is verified, and the client sees their business working. The 55 Phase 10 screenshots are the same journey, already captured. What is missing is the Agency provider-registration work, and that can be said plainly |
| **B. Release the preliminary integration to production** | A real deployment, without Phase 7 | **Possible but not advised**, and not until condition 12 is satisfied. It commits the business to a migration set that cannot be reversed, to deliver a system the client will want changed again within the week |
| **C. Release everything** | Phase 7 included | **Not available.** Phase 7 is not certified. Nothing can make it available by Wednesday that would also be safe |

**The recommendation is A**, with a dated plan for the rest. The client's own order is the
reason: §9 says *"Do not sacrifice financial verification, authorization or regression
coverage to meet the deadline."* A demonstration meets the deadline honestly. A release
without a recovery point does not.

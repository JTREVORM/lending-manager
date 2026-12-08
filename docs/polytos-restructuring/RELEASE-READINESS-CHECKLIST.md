# POLYTOS — Release Readiness Checklist

The go/no-go. **One page, twelve conditions, and a verdict.**

**Assessed** 8 December 2026, superseding the assessments of 7 December · **Branch**
`claude/pensive-heisenberg-rqm0mc` · **Release candidate** `7db8b2d`, pushed · **Client
delivery promised** Wednesday morning, 9 December 2026

The evidence below was measured on `7db8b2d` and on the documentation commits after it, whose
`src`, `supabase`, `tests`, `scripts`, configs and workflows are byte-identical to it.
**All four CI gates have reported green on the candidate — twice, once at 05:41 UTC and once
wholly inside the 21:00–24:00 UTC window.**

**Reassessed twice**, as §8 of the authorization requires. The first reassessment followed the
Phase 7 merge, which moved the condition *"Phase 7 is not certified"*. This one follows the
timezone correction authorized in §1 of the closure order, which closed the one open defect and
with it the last gate. **Both earlier verdicts are kept below rather than overwritten**, in §9,
because the order requires the history of both tracks to be preserved and because how a NO-GO
became a GO is part of what the client is being asked to accept.

---

## The verdict

> # SOFTWARE: GO. DEPLOYMENT: NO-GO — and the remaining blockers are the client's, not the code's
>
> **Of the twelve mandatory conditions: eight are satisfied outright, two are satisfied with a
> stated qualification, and two are not satisfied.**
>
> **Neither of the two is development work.** Condition 11 can only be measured *at* the
> release; condition 12 is the client's approval of the release and recovery procedures, and it
> is the one to press, because there is still no recovery point of any kind.
>
> The blocking defect the 7 December assessment found — the database's session date disagreeing
> with the business date for three hours a day — **is corrected, under a forward-only migration,
> verified on both sides of the boundary, and confirmed to exist in the *released* baseline
> rather than to have come from this integration.** Conditions 5 and 10 turned on it and both
> are now green.
>
> - **Condition 10 — closed.** Migration `20261208060000` replaces the session date with
>   `public.business_date()` in **eleven expressions across ten schema objects**: two eligibility
>   functions, two recovery views, four not-future `CHECK` constraints and two column defaults.
>   Each was purpose-checked individually first, as §1 requires, and no grant, policy, posted
>   figure or historical migration was touched. The whole database suite is **2,920 of 2,920** at
>   plain UTC, with the boundary reproduced by a session-timezone lever, and at the real
>   boundary — the same number three times. A 35-test boundary suite covers both sides and fails
>   **15 of 35** with the migration held out, which is what makes it a regression test rather
>   than a passing one.
> - **Condition 5 — closed, and the "convenient hour" objection closed with it.** The previous
>   assessment warned that a green gate could be obtained by running outside the window, so a
>   05:41 UTC pass would not prove anything. Run **48163749524** was therefore made inside it:
>   all four gates started at 21:18:5x UTC and the last finished at **21:58:23 UTC**, every one
>   green, on a tree whose shipping files are byte-identical to the candidate's. The `database`
>   gate's own log records what clock it was reading — `session TimeZone = Etc/UTC`,
>   `business_date() = 2026-12-09` — so it passed *while* a day ahead of its host, which is the
>   condition that used to redden it.
> - **Conditions 1 and 9 remain qualified, and both qualifications are honest rather than
>   procedural.** Condition 1: Phase 7 is merged and verified here, but the formal certification
>   was Claude 2's declaration to make and was never made. Condition 9: the upgrade is verified
>   in rehearsal on isolated databases only, because **production has never been read** and the
>   order forbids assuming its state.
> - **Conditions 11 and 12 are the client's**, and neither can be closed from here. Condition 12
>   is approval of the release and recovery procedures. Condition 11 is measured *at* the
>   release, not before it.
>
> **The one finding that changes how a release should be sequenced.** A recovery restores the
> *old* schema — and the old schema is the one with the defect, confirmed by reading the four
> `CHECK` constraints out of a 236-migration baseline. For three hours a day a recovered
> database refuses every loan recovery action outright. `PRODUCTION-RELEASE-PLAN.md` §14.2a
> states this and gives the tested remedy: re-apply that one migration, proven to work on a
> 236-only database and proven safe to apply twice.
>
> Otherwise the integration is complete, both development histories are preserved, Phase 9 and
> Phase 10 are finished, and P7X passes 43 of 43 on this head.

### What a release on Wednesday morning would actually mean

| | |
| --- | --- |
| Deploying **this integration head** | The software is the right software: Phase 7 is in it, F16 and F17 both, and the Agency half is Phase 7's rather than Phase 6's. This is no longer the preliminary integration |
| Deploying **on the strength of the gates** | Now supportable: all four are green on the candidate, and green again inside the 21:00–24:00 UTC window, so there is no longer an hour of the day at which the release cannot be verified as it is cut |
| Deploying with **no approved recovery point** | **This is the one to refuse.** §0 of `PRODUCTION-RELEASE-PLAN.md` shows the migrations cannot be reversed by redeploying, and **28 live function bodies would be overwritten**. There is still no recovery point at all |
| Deploying **without reading production first** | Also to refuse. "Production is at 236 migrations with no operational records" is believed, not read, and the client's own order says not to assume it |

---

## 1. The twelve conditions

| # | Condition | State | Evidence, or what is missing |
| --- | --- | --- | --- |
| 1 | **Phase 7 certified** | ⚠️ **SATISFIED IN SUBSTANCE — one declaration was never made** | Phase 7 is merged into `polytos-integration`, F16 and F17 both. On this head: typecheck, lint and formatting clean; **3094** unit and integration tests pass; **23 database projects, 115 files, 2885 tests, 0 failures**; production build passes; and the **P7X acceptance suite passes 43 of 43**, against Track C's 38-of-43 on a trial merge. **All four gates are now green on the release candidate `7db8b2d`, run 47996216171** — checks 4.5m, security rehearsal 3.3m, database 8.5m, browser 1,756 tests / 1,562 passed / 194 skipped / 0 failed in 45.8m. The browser gate's earlier reds are accounted for one at a time: the two withdrawal-fee test defects (fixed in the tests, not the application), the three `security-recovery` failures (the timezone defect of condition 10, now corrected) and `[mobile] agency.spec.ts:484`, which `2717d51` resolved by taking Claude 2's certified version of that spec file. The remaining open item is a declaration, not a result: **formal certification of the Phase 7 branch was Claude 2's to declare and was never declared.** What is evidenced here is the integrated result, not that declaration |
| 2 | **Final integration complete** | ✅ **SATISFIED** | Both tracks merged per `FINAL-INTEGRATION-RUNBOOK.md`. The **ten conflicts** resolved and recorded one by one in `integration/STEP-1-2-MERGE-RESOLUTION.md`; **neither track's history was overwritten** — both are reachable; **258 migrations, no duplicate timestamps**; Track C's test commits and the QA-D4 portal graft incorporated; the withdrawal fee correction integrated with its own record in `integration/STEP-6-WITHDRAWAL-FEE.md`. One genuine merge-introduced defect was found and fixed: P4-25 read a `cash_at_hand` column that F17 had replaced with a row |
| 3 | **Phase 9 complete** | ✅ **SATISFIED** | F9-02 and F9-03 — the two the client's earlier order held until this integration — are done, and `PHASE-9-AUDIT.md` records the verdict as **PASS**. F9-01, F9-04, F9-05 and F9-06 were already corrected and are re-verified here. The 404 tab title remains measured and immovable without a 31-file change, and is recorded rather than hidden |
| 4 | **Phase 10 complete** | ✅ **SATISFIED** | **69 scenarios, 69 passed, 0 skipped, 0 failed** on the integrated head. C-04 was **executed rather than reported as covered by proxy** — the earlier 68-and-1-skipped run had it behind a guard. §5's exact coverage, and the one thing no single run reaches, are set out in `FINAL-INTEGRATION-HANDOVER.md` §5 |
| 5 | **All four CI gates green on the final release** | ✅ **SATISFIED — run 47996216171 on `7db8b2d`** | checks/unit/integration/build ✅ 4.5m, security release rehearsal ✅ 3.3m, database ✅ 8.5m, **browser E2E ✅ — 1,756 tests, 1,562 passed, 194 skipped, 0 failed, 45.8m.** The first complete gate run on any candidate, and the first run of the corrected end-to-end specs. The history is kept rather than tidied: `9f3e9f2` was 3 green / browser red on 2 withdrawal-fee test defects; `b461b66` was 2 green / database red on 11 and browser red on 4. All of those are accounted for individually in `FINAL-INTEGRATION-HANDOVER.md` §12b. That run spanned 05:41–06:32 UTC, outside the window, and was reported here as **not by itself evidence that the window is fixed** — §12b having warned in advance that a late-enough run goes green without anything being fixed. **That limit is now discharged by measurement rather than argument.** Run **48163749524** put all four gates inside the window: started 21:18:5x UTC, last finished **21:58:23 UTC**, all four green, on `dcaf7a9`, whose shipping files are byte-identical to the candidate's (§5 shows the check). The `database` gate's own log names the clock it passed under — `session TimeZone = Etc/UTC`, `business_date() = 2026-12-09`. Alongside it, and not as a substitute for it: the whole database suite is **2,920 of 2,920** at plain UTC, in the reproduced window and at the real boundary, and a 35-test boundary suite fails 15 of 35 with the migration held out. The 194 skipped are structural, were 194 in the red runs too, and **none of them is counted as a pass anywhere**: `opening-business` 19 and `fresh-install` 12 were run on installations of their own instead, and `document-storage` 23 cannot run in this container |
| 6 | **Real document upload verified** | ✅ **SATISFIED** | `--project=document-storage`, **23 passed, 0 failed**, on this head against the real `supabase/storage-api:v1.28.3` with a live object store. An authorized upload, a retrieval, a refused file type and a refused cross-customer read — not a mock |
| 7 | **Fresh business setup verified** | ✅ **SATISFIED** | Three independent runs on this head, each on its own isolated database: `opening-business` **19 passed**; `fresh-install` **12 passed**; and Phase 10 Scenario A, which takes a bootstrap-only installation to a business that can lend |
| 8 | **Financial reconciliation passed** | ✅ **SATISFIED** | **46 identities: 44 pass, 2 explained, 0 vacuous, 0 failures**, on a coherent end-to-end book in its own database. The two explained are composition differences, not discrepancies, and are named |
| 9 | **Combined migration upgrade verified** | ⚠️ **SATISFIED IN REHEARSAL ONLY** | 258 migrations in the tree, **22 pending** against a database at the believed production point, **28 function bodies that the migrations would overwrite**, and — new with `20261208060000` — **four `CHECK` constraints dropped and re-added, which PostgreSQL validates against every existing row**. `PRODUCTION-PREFLIGHT.md` **P6** counts the rows that would fail, read-only, before anything is authorized. Rehearsed on isolated local clusters across three upgrade paths, with staff-row hashes identical and capabilities added only. **The production ledger has still never been read**, so the starting point is an assumption — which the client's own order says not to make. `PRODUCTION-PREFLIGHT.md` is the read-only sheet that must run first; **nothing in it has been executed** |
| 10 | **No unresolved critical or high-severity defects affecting release safety** | ✅ **SATISFIED — the one open defect is corrected and verified** | **The timezone defect is closed.** It was release-blocking: the database's `CURRENT_DATE` is UTC while the business date is `Africa/Kampala`, so between 21:00 and 24:00 UTC — midnight to 03:00 in Kampala — every recovery action was refused outright and 11 database tests disagreed with themselves. `20261208060000_the_calendar_date_is_the_business_date.sql` corrects **ten objects and eleven expressions**, purpose-checked one at a time rather than replaced in bulk; `tests/db/business-date-boundary.test.ts` asserts every claim on **both** sides of the boundary in 35 tests, and was shown to catch the defect by being run with the migration held out of the tree. The whole database suite is **2,920 of 2,920 at UTC and 2,920 of 2,920 with the business date a day ahead** — the same number, which is the property the defect took away. Claude 3's independent sweep (QA-D8) found the same objects from the opposite direction and found the application layer clean, which bounds it to the schema. See `FINAL-INTEGRATION-HANDOVER.md` §12b, §12c and §12d. **Recorded and not corrected:** when the constraint did fire, SQLSTATE `23514` reached the officer as *"The loan does not satisfy the rules configured for it."* The cause is gone so the sentence no longer appears for this reason, but rewriting that mapping would change what every check constraint in the schema says to every user — a redesign §1 excludes. Separately, **P7X-25 / QA-D1 is closed**, verified by reading the merged tree: `app/(app)/agency/money/[providerCode]/page.tsx` now reads the module from the provider row and from `getModuleCategoryCodes`, not from category codes compared against literals. The previous assessment's one open defect is gone. Recorded and **not** changed, because §1 excludes broad redesign: the low-balance settings form still labels two fields *"MTN Mobile Money below"* and *"Airtel Money below"*, which a business using neither network still sees — those four fields map to four `finance_settings` columns, so making the section register-driven is a redesign of a write-once settings area. QA-D3, the per-service tariff, is **deferred by the client's own decision**, not open |
| 11 | **Production identities preserved** | ❌ **CANNOT BE SATISFIED BEFORE THE RELEASE** | Measured **at** the release by its nature. The procedure is `PRODUCTION-RELEASE-PLAN.md` §4 and its queries have been tested verbatim against a local database at the full migration count. **Nothing about production has been read**, and the order forbids contacting it |
| 12 | **Release and recovery procedures approved** | ❌ **NOT SATISFIED — the client's decision, and the one that matters most** | `PRODUCTION-RELEASE-PLAN.md` is written and its commands tested where they can be. **It is not approved**, and the recovery point in §7 is a decision only the client can make. **There is still no recovery point at all**, against 28 function bodies that redeploying cannot restore |

### Count

| | |
| --- | --- |
| ✅ Satisfied | **8** — conditions 2, 3, 4, 5, 6, 7, 8, 10 |
| ⚠️ Satisfied with a stated qualification | **2** — conditions 1, 9 |
| ❌ Not satisfied | **2** — conditions 11, 12 |

The sequence, kept rather than tidied: 3 satisfied / 3 qualified / 6 not satisfied, then
6 / 3 / 3, then 6 / 2 / 4, now **8 / 2 / 2**. The six originally unsatisfied were blocked,
directly or transitively, on Phase 7 not being certified.

**Nothing on this list is development work any more.** Conditions 5 and 10 moved together, as
they always would: the timezone defect is corrected by one forward-only migration and the four
gates are green on the candidate. What remains:

| | What it needs | Whose decision |
| --- | --- | --- |
| **1** | a declaration Claude 2 never made about its own branch. The integrated result is evidenced; the declaration is not a thing this track can issue on another's behalf | Claude 2's, or the client's, to waive |
| **9** | **reading production**. The 236 baseline is believed, not read, and the order says not to assume it. `PRODUCTION-PREFLIGHT.md` is written, tested where it can be, and **not executed** | the client authorizes read-only contact |
| **11** | measured **at** the release by its nature. The queries are tested verbatim against a local database at the full migration count | happens during the release |
| **12** | **a recovery point.** There is still none at all, against 30 live function bodies and 13 views that redeploying cannot restore | the client's, and the one that matters most |

Condition 12 is the one to press. It can be satisfied this week — the client reads the release
plan, chooses a mechanism from §7's table, and the point is taken and tested — and until it is,
a release has no remedy. Conditions 9 and 11 both become answerable the moment condition 12's
sibling authorization, read-only contact, is given.

---

## 2. The dependency chain, so the order of work is not guessed at

The chain as it now stands. Everything above the line is done.

```
  (1) Phase 7 merged and evidenced        DONE
  (2) Final integration                   DONE  - both histories preserved
  (3) Phase 9                             DONE  - F9-02, F9-03 closed
  (4) Phase 10, 69 of 69                  DONE  - C-04 executed, not proxied
      P7X, 43 of 43                       DONE  - but not independently run
  ----------------------------------------------------------------------
        |
        v
  (5) Four gates on the pushed release commit   <- one run, mechanical
        |
        v
  (12) Procedures approved + a recovery point   <- THE CLIENT, and overdue
        |
        v
  (9) Production read, read-only                <- needs authorization
        |
        v
   RELEASE  ->  (11) Identities preserved, measured during it
```

**The critical path no longer runs through any development work.** It runs through one gate
run, then two client decisions. Condition 12 and the recovery-point choice could have started
days ago and still can start now; they are the only things standing between a certified build
and a release that is safe to attempt.

---

## 3. What was verified in this session, on this head

Re-measured rather than read from the record, because a result on an earlier commit is not a
result on this one:

| What | Command | Result |
| --- | --- | --- |
| Phase 10 lifecycle, 69 scenarios | `E2E_PHASE_10=1 npx playwright test --project=phase-10` | **69 passed, 0 skipped, 0 failed** |
| P7X acceptance, on the integration head | `E2E_P7X=1 … tests/e2e/specs/phase7-acceptance.write.spec.ts` | **43 passed, 0 failed** |
| Real document upload, real object store | `E2E_STORAGE=1 … --project=document-storage` | **23 passed** |
| Opening a business from nothing | `E2E_OPENING_BUSINESS=1 … --project=opening-business` | **19 passed** |
| Fresh installation, membership | `--project=fresh-install` | **12 passed** |
| Financial book | `npm run certify:financial` | **46 identities: 44 pass, 2 explained, 0 fail** |
| Every database project | `npm run test:db` | **23 projects, 2,920 of 2,920, 0 failures** — and the identical 2,920 twice more: with the boundary reproduced by a session-timezone lever, and at the real boundary inside 21:00–24:00 UTC |
| Date boundary, both sides | `npx vitest run --project=business-date-boundary` | **35 passed** — and **15 of 35 fail** with migration `20261208060000` held out, which is what makes it a regression test |
| Unit and integration | `npx vitest run` | **3094 passed** |
| Typecheck, lint, format | `tsc --noEmit`, `eslint`, `prettier --check` | clean |
| Production build | `npm run build` | passes |

| Business-date migration on a 236-only baseline | `scripts/pg-local.sh` to 236, then the one migration | **applies standalone, exit 0**, and **applies twice, exit 0** — the recovery case §14.2a depends on |
| Manual PDFs | `node scripts/build-manual-pdfs.mjs --out …` | **10 PDFs, 160 pages, 107 images**, each verified with `pdfjs` |

**Total browser scenarios run on this head: 166**, each on an isolated database of its own.
None is a mock, a stub or a service-role shortcut; every one signs in through the real login
form.

One measurement is recorded here because it was wrong before it was right. A first P7X run
reported 3 failures; all three were a stale `tests/e2e/harness/fixtures.json`, overwritten by a
later stack's seed, and none was a defect. `FINAL-INTEGRATION-HANDOVER.md` §6 sets out the
diagnosis. The 43-of-43 above is from a run whose manifest and database agree.

---

## 4. What is explicitly NOT claimed

Listed so that no reader can take this checklist for more than it is:

- **Not** that Phase 7 was formally certified on its own branch. It was merged on the client's
  authorization and is evidenced here by the integrated result; Claude 2 never declared the
  certification, and this document does not declare it on Claude 2's behalf.
- **Not** that the P7X result is independent. §5 assigns that execution to Claude 3. The 43 of
  43 was run by the author of the integration, which is weaker evidence.
- **Not** that a gate ran on the candidate SHA in the window. All four gates are green on the
  candidate `7db8b2d` (run 47996216171), and all four are green inside the 21:00–24:00 UTC
  window on `dcaf7a9` (run 48163749524) — a **different SHA**, three documentation commits
  later. The in-window claim rests on the two trees' shipping files being byte-identical, which
  is checked and shown in §5, not on the two SHAs being the same. They are not.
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
| Reading "43 of 43" as independent acceptance | It is not. §5 assigns independent execution of P7X to Claude 3, and no contact has been made. A suite run by whoever performed the integration can only show that nothing it checks is broken; it cannot be the independent check the order asks for |
| Calling a failing test a defect, or a passing stack a verified one | A first P7X run reported three failures that were a stale fixtures manifest, not the application — and they read exactly like an F17 defect. The converse trap is the same size: a suite that "passes" against fixtures from another database has verified nothing. Check that the manifest and the database agree before believing either answer |
| Marking condition 5 green from a gate on a different SHA | **A gate conclusion belongs to a SHA**, and quoting one for a commit it never ran on is how an unverified release gets called verified. This checklist does quote a gate across SHAs, once, and the justification is written out rather than assumed: the candidate is `7db8b2d`, the in-window run 48163749524 was on `dcaf7a9`, and the commits between them touch documentation and three `work/` JSON result files only. The check that licenses it, which any reader can repeat: <br><br>`git diff --stat 7db8b2d..dcaf7a9 -- src supabase tests scripts package.json package-lock.json next.config.ts playwright.config.ts vitest.config.ts .github` <br><br>returns **no output** — so `src`, `supabase`, `tests`, `scripts`, every config and the workflow definitions themselves are byte-identical, and the gates compiled and ran the candidate's code. Note the limit: this licenses quoting the gate *for the same code*, not calling the two commits the same release. The candidate remains `7db8b2d`. If a future reader finds that command returns anything at all, this row's permission is void |
| Releasing without condition 12 | There is no down migration. `PRODUCTION-RELEASE-PLAN.md` §0 counts it: 55 functions and 11 views replaced, 14 triggers and 4 RLS policies dropped and re-created. Redeploying the old application does not put any of that back |

---

## 6. Sign-off, when the time comes

No condition is marked satisfied by whoever did the work on it alone.

| Condition | Who signs | What they are signing |
| --- | --- | --- |
| 1 | Independent check, **not** the integrator | The evidence in §3 re-measured by someone who did not perform the merge |
| 2 | **Done** — this session | Ten conflicts resolved and recorded; both histories preserved; **258** migrations (257 at integration, plus the business-date correction), no duplicate timestamps |
| 3 | **Done** — this session | F9-02 and F9-03 closed; `PHASE-9-AUDIT.md` verdict PASS |
| 4 | **Done** — this session, 69 of 69 with C-04 executed | Plus P7X 43 of 43, which still needs Claude 3's independent run |
| 5 | Release operator | Four conclusions, on the pushed release SHA, quoted — and the SHA each one ran on named, per §5's row on quoting a gate across SHAs |
| 6, 7, 8 | **Done** — this session, on this head | To be re-confirmed on the final release commit |
| 9 | Release operator | **After** reading the production ledger (`PRODUCTION-PREFLIGHT.md`) |
| 10 | Independent reviewer | P7X-25 is corrected and verified in the merged tree; what remains is the client accepting the two recorded findings in writing |
| 11 | Release operator | The two `diff`s from §4 of the release plan, both empty |
| 12 | **The client** | The release plan read, and the recovery mechanism chosen, located and tested |

---

## 7. What has to happen, in order

**Everything that was anyone's but the client's is done.** The three mechanical items this
section used to lead with — verifying the two withdrawal-fee test fixes, pushing the held
commits to name a candidate, and getting four green gates on it — are all closed, and so is the
item that was discovered after them, the timezone defect. What is left is four client decisions
and one read, in this order:

1. **The client decides the recovery point** — `PRODUCTION-RELEASE-PLAN.md` §7. This has been
   available to start since before the integration began and is still not done. It is the item
   protecting the **28 live function bodies** that redeploying cannot restore.
2. **The client reads and approves the release plan** — condition 12.
3. **The client authorizes read-only contact with production**, and `PRODUCTION-PREFLIGHT.md`
   is run — the read that turns "production is at 236 migrations" from an assumption into a
   fact. Nothing in it has been executed. It now carries two checks it did not have: **P6**,
   which counts the rows that would fail the four re-added `CHECK` constraints, and **P7**,
   which records whether production's clock is inside the window at the moment of the apply.
   P6 is the likeliest reason this release would stop, because PostgreSQL validates a re-added
   constraint against every existing row.
4. **The client approves the manual wording**, if the printed manuals are part of the delivery.
   Under §6 of the closure order the wording review and PDF generation were authorized and are
   done: **ten PDFs, 160 pages, 107 images**, verified page-by-page, with two obsolete
   statements corrected. What remains is the client's acceptance of the wording, not work.
5. **Then** the release, by `PRODUCTION-RELEASE-PLAN.md`, start to finish, with its record —
   under the separate authorization the client's §1 reserves for it.

**All five remaining items are the client's**, and the first three have been available to start
since before the integration began.

---

## 8. What can honestly be offered on Wednesday

The client was promised a delivery. The options have changed, because the thing that was
missing is no longer missing:

| Option | What it is | Honest assessment |
| --- | --- | --- |
| **A. Demonstrate the full integrated system** | The integration head on a demonstration installation, walked through Phase 10's Scenarios A–G and the Phase 7 Agency journey — business setup, capital, a customer, a loan from draft to closed, a member, registering a provider category and a payment method, the controls refusing, the books reconciling | **Recommended.** Everything is now in it, Agency registration included, and it is evidenced: 166 browser scenarios on this head, 69 of 69 lifecycle, 43 of 43 P7X, 46 financial identities |
| **B. Release to production on Wednesday** | A real deployment of the integrated system | **Available on two conditions, and not otherwise.** The CI condition is met — four green gates on the candidate, and four green again inside the vulnerable window, so there is no hour at which the release cannot be verified as it is cut. What is **not** met is an approved recovery point and the read-only preflight, both the client's, neither started. Without a recovery point this should be refused, and this document is built to refuse it |
| **C. Release without reading production first** | Applying 22 pending migrations to a database nobody has inspected | **Not available**, and the client's own order says so: *"Do not assume the database still contains exactly 236 migrations or no operational records."* 28 function bodies would be overwritten by migrations an application rollback does not reverse |

**The recommendation is A on Wednesday, with B as soon as the recovery point and the preflight
are done** — which could be the same week, since neither is development work. This is a materially better position than the
previous assessment, where C was the only way to deliver Phase 7 at all and A meant showing the
client a system without the Agency work they had asked for.

The client's §9 remains the reason for the shape of this answer: *"Do not sacrifice financial
verification, authorization or regression coverage to meet the deadline."* Nothing here has
been sacrificed. What is outstanding is two decisions and a read, and none of the three is
something that can be done on the client's behalf.

---

## 9. The two superseded verdicts, kept verbatim

This checklist has carried three verdicts in two days. The order requires the history of both
development tracks to be preserved, and a go/no-go that quietly replaces its own earlier
conclusions is worse evidence than one that shows them. Both earlier verdicts are reproduced
here exactly as they were written, from `043cdb3` and `d343334`.

Reading them in order is the honest account of this release: a NO-GO that was *"one gate away"*,
then a NO-GO that had found a real defect the first one had missed entirely, then the present
verdict in which that defect is corrected and what remains belongs to the client.

### 9.1 First assessment — 7 December, commit `043cdb3`

> # NO-GO for deployment — and software certification is one gate away
>
> **Of the twelve mandatory conditions: six are satisfied outright, three are satisfied with a
> stated qualification, and three are not satisfied.**
>
> The three that are not satisfied are of two different kinds, and the distinction matters:
>
> - **Condition 5** is mechanical. Three of the four gates are green on `9f3e9f2`; the `browser`
>   gate is still running, and three documentation commits are not yet pushed, so **the final
>   release commit does not exist yet**. This closes by itself, with a gate run and no further
>   work.
> - **Conditions 11 and 12 are the client's**, and neither can be closed from here. Condition 12
>   is approval of the release and recovery procedures. Condition 11 is measured *at* the
>   release, not before it.
>
> **Nothing on this list is now waiting on development work.** The integration is complete, both
> development histories are preserved, Phase 9 and Phase 10 are finished, and the P7X acceptance
> suite passes 43 of 43 on this head. What remains is one gate run, two client decisions, and a
> production database that has still never been read.

**What was wrong with it.** It said *"Nothing on this list is now waiting on development work"*
and called condition 5 *"mechanical"*, closing *"by itself, with a gate run and no further
work."* That was false, and not by a small margin: a release-blocking defect in the released
software was sitting behind that gate. It was missed because every run until then had happened
outside 21:00–24:00 UTC. **No diff would have shown it; only the clock did.**

### 9.2 Second assessment — 7 December, commit `d343334`

> # NO-GO — and one blocking defect has been found that no diff would have shown
>
> **Of the twelve mandatory conditions: six are satisfied outright, two are satisfied with a
> stated qualification, and four are not satisfied.**
>
> The four that are not satisfied are of three different kinds, and the distinction matters:
>
> - **Condition 10** is a real, pre-existing, release-blocking defect, described below and in
>   §12b of the handover. It is the one item of development work left, and it holds condition 5
>   shut behind it.
> - **Condition 5** is otherwise close. Three of the four gates are
>   green on `9f3e9f2`; the `browser` gate came back **red on two tests**, both of them test
>   defects caused by the withdrawal fee correction rather than faults in the application. Both
>   are reproduced, fixed and under verification. **It is not closed until a gate run on the
>   pushed release commit is green.**
> - **Conditions 11 and 12 are the client's**, and neither can be closed from here. Condition 12
>   is approval of the release and recovery procedures. Condition 11 is measured *at* the
>   release, not before it.
>
> **One defect is open, and it is not in the integration.** Between 21:00 and 24:00 UTC the
> database's `CURRENT_DATE` disagrees with the business date, which refuses every recovery
> action and makes 11 database tests fail. It is pre-existing, it is release-blocking, and it
> means **a green gate can be obtained by running at a convenient hour** — so condition 5 must
> not be read as satisfied without knowing when the run happened. §12b of the handover has the
> evidence and the two candidate remedies; neither is a change to make overnight in money
> arithmetic.
>
> Otherwise the integration is complete, both development histories are preserved, Phase 9 and
> Phase 10 are finished, and P7X passes 43 of 43 on this head. The browser gate's two failures
> were in tests and their fixes are in tests.

**What it got right, and what it still could not claim.** It found the defect, refused to call
condition 5 satisfied on a convenient-hour green, and warned in advance that a late-enough run
would go green without anything being fixed. That warning is the reason the present assessment
runs the gates *inside* the window rather than arguing about them: the objection was recorded
before the evidence existed, so the evidence had to meet it.

### 9.3 What changed between the second and the present verdict

| | |
| --- | --- |
| The defect | corrected by one forward-only migration, `20261208060000`, eleven expressions in ten schema objects, each purpose-checked individually |
| Where the defect lives | **confirmed present in the released baseline** by reading the four `CHECK` constraints out of a 236-migration database — not inferred from the merged head |
| The database suite | **2,920 of 2,920** at UTC, in the reproduced window, and at the real boundary |
| The boundary regression | 35 tests, both sides, **15 of 35 fail with the migration held out** |
| The gates | four green at 05:41 UTC, and **four green wholly inside 21:00–24:00 UTC** (run 48163749524) |
| Conditions moved | 5 and 10 to satisfied; 1 and 9 restated as qualified rather than unsatisfied |
| Conditions that did **not** move | 11 and 12 — both the client's, neither closable from here |

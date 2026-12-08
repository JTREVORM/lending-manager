# POLYTOS — Release Readiness Checklist

The go/no-go. **One page, twelve conditions, and a verdict.**

**Assessed** 7 December 2026 · **Revised** 8 December 2026 by the release coordinator ·
**Branch** `claude/pensive-heisenberg-rqm0mc` · **Certified application commit** `7db8b2d` ·
**Documentation checkpoint** `db35a70` · **Client delivery promised** Wednesday morning,
9 December 2026

**Both CI runs are green.** Run `47996216171` on `7db8b2d` and run `48003368219` on `db35a70`,
all four gates each. `git diff --name-only 7db8b2d db35a70` touches 82 files, every one of them
under `docs/` or `work/` and none under `app/`, `lib/`, `components/`, `supabase/`, `tests/`,
`scripts/`, `config/` or `types/` — verified independently by this session — so the certified
commit is the last one carrying application, schema or test code and the checkpoint describes
the same software.

**Reassessed after the final integration**, as §8 of the authorization requires. The previous
assessment was made before Phase 7 was merged and its blocking condition was *"Phase 7 is not
certified"*. Phase 7 is now merged, **and as of 8 December it is formally certified** —
`PHASE-7-CERTIFICATION.md`.

> **What the 8 December revision changed, and why.** This document had been overtaken by its own
> evidence: its verdict block still said NO-GO on a count of six/two/four while its own count
> table two screens later said eight/two/two; it still described the browser gate as red and the
> timezone defect as open, both of which its condition rows already recorded as closed; it named
> `b461b66` as the candidate and said no gate had reported green. The overwrite exposure was
> quoted as 28 function bodies in five places and 30 in one. The figures are now **90 functions
> written, 30 of them overwriting a body that is live in production, 13 views replaced**,
> re-measured from the release tree by this session at signature level and agreeing with
> `PRODUCTION-RELEASE-PLAN.md` §0. Condition 1 is closed by a declaration that did not exist
> when this was written. No condition was moved on anything but evidence, and **no skipped test
> is counted as a pass anywhere in this document**.

---

## The verdict

> # SOFTWARE: GO · DEPLOYMENT: NO-GO
>
> **Of the twelve mandatory conditions: nine are satisfied outright, one is satisfied with a
> stated qualification, and two are not satisfied.**
>
> **The software is certified, twice and independently.** All four gates are green on the
> certified commit `7db8b2d` (run `47996216171`) and again on the checkpoint `db35a70`
> (run `48003368219`). Claude 3, in a container that performed no part of the integration,
> executed the P7X acceptance suite independently and returned **GO** on `7db8b2d`. Phase 7 is
> formally certified as of 8 December. Nothing on this list is development work, and nothing on
> it is waiting on a test.
>
> **The deployment is not certified, and no work inside this repository can certify it.** Three
> things stand between a certified build and a safe release, and all three are the client's:
>
> - **Condition 12 — there is no recovery point, and there never has been.** This is the one to
>   press. Applying the release overwrites **30 live function bodies and replaces 13 views**,
>   and `create or replace function` discards the old body: redeploying the old application puts
>   none of it back. The mechanism is built and costs nothing —
>   `.github/workflows/polytos-production-backup.yml` — but its daily schedule was switched off
>   on 30 November, three storage secrets are unset, and **its restore test has never passed**.
>   What it needs is an approved destination, not development.
> - **Condition 9 — production has never been read.** "Production is at 236 migrations with no
>   operational records" is believed, not measured. `PRODUCTION-PREFLIGHT.md` is the read-only
>   sheet, it was corrected on 8 December, and **nothing in it has been executed**.
> - **Condition 11** is measured *at* the release by its nature.
>
> **One release-safety fact belongs in the verdict rather than a footnote.** `vercel.json`
> carries `git.deploymentEnabled.main = true` on `main` *and* on the candidate, so landing the
> candidate on `main` **is** a production deployment, performed by the push itself and gated by
> nothing — while the 22 pending migrations are applied by a separate manual workflow. Merging
> before the migrations are applied runs the new application against the old schema. The hold
> and the ordering are in `PRODUCTION-RELEASE-PLAN.md` §9.

### What a release on Wednesday morning would actually mean

| | |
| --- | --- |
| Deploying **this integration head** | The software is the right software: Phase 7 is in it, F16 and F17 both, and the Agency half is Phase 7's rather than Phase 6's. This is no longer the preliminary integration |
| Deploying **the certified software** | All four gates are green on `7db8b2d` and again on `db35a70`, and P7X was executed independently by Claude 3 with a GO. This is no longer the open question |
| Deploying with **no approved recovery point** | **This is the one to refuse.** §0 of `PRODUCTION-RELEASE-PLAN.md` shows the migrations cannot be reversed by redeploying, and **30 live function bodies would be overwritten and 13 views replaced**. There is still no recovery point at all |
| Deploying **without reading production first** | Also to refuse. "Production is at 236 migrations with no operational records" is believed, not read, and the client's own order says not to assume it |

---

## 1. The twelve conditions

| # | Condition | State | Evidence, or what is missing |
| --- | --- | --- | --- |
| 1 | **Phase 7 certified** | ✅ **SATISFIED — declared 8 December 2026** | Phase 7 is merged into `polytos-integration`, F16 and F17 both. On this head: typecheck, lint and formatting clean; **3094** unit and integration tests pass; **23 database projects, 115 files, 2885 tests, 0 failures**; production build passes; and the **P7X acceptance suite passes 43 of 43**, against Track C's 38-of-43 on a trial merge. **All four gates are now green on the release candidate `7db8b2d`, run 47996216171** — checks 4.5m, security rehearsal 3.3m, database 8.5m, browser 1,756 tests / 1,562 passed / 194 skipped / 0 failed in 45.8m. The browser gate's earlier reds are accounted for one at a time: the two withdrawal-fee test defects (fixed in the tests, not the application), the three `security-recovery` failures (the timezone defect of condition 10, now corrected) and `[mobile] agency.spec.ts:484`, which `2717d51` resolved by taking Claude 2's certified version of that spec file. **The declaration that was missing has been made.** `PHASE-7-CERTIFICATION.md`, 8 December 2026, declares Phase 7 certified subject to the agreed scope exclusions, and records Claude 3's independent acceptance results: P7X **43 of 43** (7 shared sign-in steps + **36** scenarios), QA-D7/QA-D8/QA-D9 closed, timezone boundary **35 of 35**, the database suite **2,920 of 2,920** under the reproduced discrepancy, both withdrawal fee modes verified, financial reconciliation **46 identities with zero failures**, and real document storage **23 of 23** (7 setup + **16** tests). The declaration states plainly that this session did not write Phase 7's code and rests the certification on the recorded evidence rather than on authorship |
| 2 | **Final integration complete** | ✅ **SATISFIED** | Both tracks merged per `FINAL-INTEGRATION-RUNBOOK.md`. The **ten conflicts** resolved and recorded one by one in `integration/STEP-1-2-MERGE-RESOLUTION.md`; **neither track's history was overwritten** — both are reachable; **258 migrations, no duplicate timestamps**; Track C's test commits and the QA-D4 portal graft incorporated; the withdrawal fee correction integrated with its own record in `integration/STEP-6-WITHDRAWAL-FEE.md`. One genuine merge-introduced defect was found and fixed: P4-25 read a `cash_at_hand` column that F17 had replaced with a row |
| 3 | **Phase 9 complete** | ✅ **SATISFIED** | F9-02 and F9-03 — the two the client's earlier order held until this integration — are done, and `PHASE-9-AUDIT.md` records the verdict as **PASS**. F9-01, F9-04, F9-05 and F9-06 were already corrected and are re-verified here. The 404 tab title remains measured and immovable without a 31-file change, and is recorded rather than hidden |
| 4 | **Phase 10 complete** | ✅ **SATISFIED** | **69 scenarios, 69 passed, 0 skipped, 0 failed** on the integrated head. C-04 was **executed rather than reported as covered by proxy** — the earlier 68-and-1-skipped run had it behind a guard. §5's exact coverage, and the one thing no single run reaches, are set out in `FINAL-INTEGRATION-HANDOVER.md` §5 |
| 5 | **All four CI gates green on the final release** | ✅ **SATISFIED — twice: run 47996216171 on `7db8b2d` and run 48003368219 on `db35a70`, all four gates each** | checks/unit/integration/build ✅ 4.5m, security release rehearsal ✅ 3.3m, database ✅ 8.5m, **browser E2E ✅ — 1,756 tests, 1,562 passed, 194 skipped, 0 failed, 45.8m.** The first complete gate run on any candidate, and the first run of the corrected end-to-end specs. The history is kept rather than tidied: `9f3e9f2` was 3 green / browser red on 2 withdrawal-fee test defects; `b461b66` was 2 green / database red on 11 and browser red on 4. All of those are accounted for individually in `FINAL-INTEGRATION-HANDOVER.md` §12b. **One limit of this green is stated rather than left to be noticed: the run spanned 05:41–06:32 UTC, outside the 21:00–24:00 window, so it is not by itself evidence that the window is fixed** — §12b warned in advance that a late-enough run would go green without anything being fixed. The window evidence is separate and deliberately not a CI result: the whole database suite is **2,920 of 2,920 both inside the reproduced window and at plain UTC**, the same number, and a 35-test boundary suite fails 15 of 35 with the migration held out. The 194 skipped are structural, were 194 in the red runs too, and **none of them is counted as a pass anywhere**: `opening-business` 19 and `fresh-install` 12 were run on installations of their own instead, and `document-storage` 23 cannot run in this container. **The second run, `48003368219` on the checkpoint `db35a70`, is also four-for-four**, which matters only because it is the commit the documentation describes; the application code is identical to `7db8b2d` |
| 6 | **Real document upload verified** | ✅ **SATISFIED** | `--project=document-storage`, **23 passed, 0 failed**, on this head against the real `supabase/storage-api:v1.28.3` with a live object store. An authorized upload, a retrieval, a refused file type and a refused cross-customer read — not a mock |
| 7 | **Fresh business setup verified** | ✅ **SATISFIED** | Three independent runs on this head, each on its own isolated database: `opening-business` **19 passed**; `fresh-install` **12 passed**; and Phase 10 Scenario A, which takes a bootstrap-only installation to a business that can lend |
| 8 | **Financial reconciliation passed** | ✅ **SATISFIED** | **46 identities: 44 pass, 2 explained, 0 vacuous, 0 failures**, on a coherent end-to-end book in its own database. The two explained are composition differences, not discrepancies, and are named |
| 9 | **Combined migration upgrade verified** | ⚠️ **SATISFIED IN REHEARSAL ONLY** | 258 migrations in the tree, **22 pending** against a database at the believed production point, **30 function bodies that the migrations would overwrite and 13 views they replace**, and — new with `20261208060000` — **four `CHECK` constraints dropped and re-added, which PostgreSQL validates against every existing row**. `PRODUCTION-PREFLIGHT.md` **P8** counts the rows that would fail, read-only, before anything is authorized. Rehearsed on isolated local clusters across three upgrade paths, with staff-row hashes identical and capabilities added only. **The production ledger has still never been read**, so the starting point is an assumption — which the client's own order says not to make. `PRODUCTION-PREFLIGHT.md` is the read-only sheet that must run first; **nothing in it has been executed** |
| 10 | **No unresolved critical or high-severity defects affecting release safety** | ✅ **SATISFIED — the one open defect is corrected and verified** | **The timezone defect is closed.** It was release-blocking: the database's `CURRENT_DATE` is UTC while the business date is `Africa/Kampala`, so between 21:00 and 24:00 UTC — midnight to 03:00 in Kampala — every recovery action was refused outright and 11 database tests disagreed with themselves. `20261208060000_the_calendar_date_is_the_business_date.sql` corrects **ten objects and eleven expressions**, purpose-checked one at a time rather than replaced in bulk; `tests/db/business-date-boundary.test.ts` asserts every claim on **both** sides of the boundary in 35 tests, and was shown to catch the defect by being run with the migration held out of the tree. The whole database suite is **2,920 of 2,920 at UTC and 2,920 of 2,920 with the business date a day ahead** — the same number, which is the property the defect took away. Claude 3's independent sweep (QA-D8) found the same objects from the opposite direction and found the application layer clean, which bounds it to the schema. See `FINAL-INTEGRATION-HANDOVER.md` §12b, §12c and §12d. **Recorded and not corrected:** when the constraint did fire, SQLSTATE `23514` reached the officer as *"The loan does not satisfy the rules configured for it."* The cause is gone so the sentence no longer appears for this reason, but rewriting that mapping would change what every check constraint in the schema says to every user — a redesign §1 excludes. Separately, **P7X-25 / QA-D1 is closed**, verified by reading the merged tree: `app/(app)/agency/money/[providerCode]/page.tsx` now reads the module from the provider row and from `getModuleCategoryCodes`, not from category codes compared against literals. The previous assessment's one open defect is gone. Recorded and **not** changed, because §1 excludes broad redesign: the low-balance settings form still labels two fields *"MTN Mobile Money below"* and *"Airtel Money below"*, which a business using neither network still sees — those four fields map to four `finance_settings` columns, so making the section register-driven is a redesign of a write-once settings area. QA-D3, the per-service tariff, is **deferred by the client's own decision**, not open |
| 11 | **Production identities preserved** | ❌ **CANNOT BE SATISFIED BEFORE THE RELEASE** | Measured **at** the release by its nature. The procedure is `PRODUCTION-RELEASE-PLAN.md` §4 and its queries have been tested verbatim against a local database at the full migration count. **Nothing about production has been read**, and the order forbids contacting it |
| 12 | **Release and recovery procedures approved** | ❌ **NOT SATISFIED — the client's decision, and the one that matters most** | `PRODUCTION-RELEASE-PLAN.md` is written and its commands tested where they can be. **It is not approved**, and the recovery point in §7 is a decision only the client can make. **There is still no recovery point at all**, against 30 live function bodies and 13 views that redeploying cannot restore. The mechanism exists and is free — `.github/workflows/polytos-production-backup.yml`, which encrypts on the runner and restore-tests into an isolated PostgreSQL 17 container in the same run — but its schedule is off, three storage secrets are unset and its restore test has never passed. It needs an approved destination |

### Count

| | |
| --- | --- |
| ✅ Satisfied | **9** — conditions 1, 2, 3, 4, 5, 6, 7, 8, 10 |
| ⚠️ Satisfied with a stated qualification | **1** — condition 9 |
| ❌ Not satisfied | **2** — conditions 11, 12 |

The sequence, kept rather than tidied: 3 satisfied / 3 qualified / 6 not satisfied, then
6 / 3 / 3, then 6 / 2 / 4, then 8 / 2 / 2, now **9 / 1 / 2**. The six originally unsatisfied
were blocked, directly or transitively, on Phase 7 not being certified. Condition 1 moved on
8 December when that certification was finally declared; nothing about the software changed
with it, which is why no other condition moved at the same time.

**Nothing on this list is development work any more.** Conditions 5 and 10 moved together, as
they always would: the timezone defect is corrected by one forward-only migration and the four
gates are green on the candidate. What remains:

| | What it needs | Whose decision |
| --- | --- | --- |
| **9** | **reading production**. The 236 baseline is believed, not read, and the order says not to assume it. `PRODUCTION-PREFLIGHT.md` is written, tested where it can be, and **not executed** | the client authorizes read-only contact |
| **11** | measured **at** the release by its nature. The queries are tested verbatim against a local database at the full migration count | happens during the release |
| **12** | **a recovery point.** There is still none at all, against 30 live function bodies and 13 views that redeploying cannot restore. The mechanism is built and free; it needs an approved destination and three secrets set | the client's, and the one that matters most |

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
      P7X, 43 of 43                       DONE  - independently re-run by
                                                   Claude 3 on 7db8b2d: GO
  (5) Four gates on the release commit    DONE  - 47996216171 on 7db8b2d
                                                  48003368219 on db35a70
  (1) Phase 7 formally certified          DONE  - 8 December 2026
  ----------------------------------------------------------------------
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

**The critical path no longer runs through any development work, any test, or anything inside
this repository.** It runs through two client decisions and one read. Condition 12 and the
recovery-point choice could have started days ago and still can start now; they are the only
things standing between a certified build and a release that is safe to attempt.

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
| Every database project | `npm run test:db` | **23 projects, 115 files, 2885 tests, 0 failures** |
| Unit and integration | `npx vitest run` | **3094 passed** |
| Typecheck, lint, format | `tsc --noEmit`, `eslint`, `prettier --check` | clean |
| Production build | `npm run build` | passes |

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

- **Not** that the certification in `PHASE-7-CERTIFICATION.md` was issued by the session that
  wrote Phase 7's code. It was not. That session is gone, and this one cannot speak for it. The
  declaration rests on the recorded evidence and on Claude 3's independent execution, and it says
  so in its own terms.
- **Not** that the independent P7X run and the integration were performed by the same party —
  they were not, which is the point — **nor** that Claude 3's run covers what the gates exclude.
  Its own §3 records PostgreSQL 16.15 where CI's security rehearsal uses 17.
- **Not** that a green gate proves the timezone window is fixed. Both runs fell outside
  21:00–24:00 UTC. The window evidence is separate and deliberately not a CI result: 2,920 of
  2,920 in the reproduced window and the identical 2,920 at UTC, plus a 35-test boundary suite
  that fails 15 of 35 with the migration held out.
- **Not** that production is at migration 236. Never read. The 236 is a count of the migration
  files on `main`, which is a statement about this repository and not about the client's
  database.
- **Not** that a production apply will succeed. Rehearsed on local PostgreSQL 16 with the
  harness's Supabase shim; a hosted apply additionally involves real `auth`, real `storage`,
  real roles and the real ledger.
- **Not** that a recovery point exists. It does not.
- **Not** production readiness. §11 of the order forbids declaring it, and this document does
  not.

---

## 5. The refusals this checklist is built to prevent

| Temptation | Why it must be refused |
| --- | --- |
| Reading "43 of 43" as independent acceptance | It is now, and it was not before — which is why the distinction stays on this list. The integrator's own 43 of 43 could only show that nothing it checked was broken. Claude 3 re-executed the suite on `7db8b2d` in a container that performed no part of the integration, and **that** is the independent result. Quote the independent one, and quote the scenario count honestly: 43 is 7 shared sign-in steps plus 36 scenarios |
| Calling a failing test a defect, or a passing stack a verified one | A first P7X run reported three failures that were a stale fixtures manifest, not the application — and they read exactly like an F17 defect. The converse trap is the same size: a suite that "passes" against fixtures from another database has verified nothing. Check that the manifest and the database agree before believing either answer |
| Marking condition 5 green from a gate on an earlier SHA | A gate conclusion belongs to a SHA. Both runs here are quoted with the SHA they carry and were re-read from the API by this session rather than copied forward: `47996216171` carries `head_sha` `7db8b2d`, `48003368219` carries `db35a70`. Quoting a conclusion for a commit it never ran on is how an unverified release gets called verified |
| Reading a merge to `main` as a staging step | It is not. `deploymentEnabled.main = true` makes the push itself the deployment, while migrations are a separate manual workflow. Merging first runs the new application against the old schema |
| Releasing without condition 12 | There is no down migration. The pending set writes 90 function bodies, 30 of them over bodies that are live in production, and replaces 13 views; it also issues 37 `drop trigger` / 37 `create trigger`, 8 `drop policy` / 8 `create policy` and 18 `drop constraint` against 20 `add constraint` — statement counts measured from the 22 pending files. `PRODUCTION-RELEASE-PLAN.md` §0 has the breakdown. Redeploying the old application does not put any of it back |

---

## 6. Sign-off, when the time comes

No condition is marked satisfied by whoever did the work on it alone.

| Condition | Who signs | What they are signing |
| --- | --- | --- |
| 1 | **Done** — declared 8 December, `PHASE-7-CERTIFICATION.md` | The evidence in §3, plus Claude 3's independent execution in a container that performed no part of the integration |
| 2 | **Done** — this session | Ten conflicts resolved and recorded; both histories preserved; **258** migrations, no duplicate timestamps |
| 3 | **Done** — this session | F9-02 and F9-03 closed; `PHASE-9-AUDIT.md` verdict PASS |
| 4 | **Done** — this session, 69 of 69 with C-04 executed | Plus P7X 43 of 43, **independently re-run by Claude 3 on `7db8b2d` with a GO verdict** |
| 5 | **Done** — runs `47996216171` and `48003368219` | Four conclusions, on the pushed release SHA, quoted with the `head_sha` each carries |
| 6, 7, 8 | **Done** — this session, on this head | To be re-confirmed on the final release commit |
| 9 | Release operator | **After** reading the production ledger (`PRODUCTION-PREFLIGHT.md`) |
| 10 | Independent reviewer | P7X-25 is corrected and verified in the merged tree; what remains is the client accepting the two recorded findings in writing |
| 11 | Release operator | The two `diff`s from §4 of the release plan, both empty |
| 12 | **The client** | The release plan read, and the recovery mechanism chosen, located and tested |

---

## 7. What has to happen, in order

Items 1 to 3 of the previous version — the two browser test defects, the held commits, and the
four gates on the release SHA — are **done**, and so is the Phase 7 declaration that was item 0
in everything but name. Nothing that is left is development work, and nothing that is left can be
done inside this repository. In order:

1. **The client approves a recovery-point destination.** The mechanism is built, free and
   already restore-tests itself: `.github/workflows/polytos-production-backup.yml` dumps
   `public`, `auth`, `storage` and `supabase_migrations` plus cluster roles and the Storage files
   themselves, encrypts with gpg AES-256 **on the runner before anything leaves it**, and
   restores the result into an isolated PostgreSQL 17 service container in the same run. What it
   does not have is somewhere to put the archive. It needs a **separate private repository** —
   never this one, which is public — and three secrets: `POLYTOS_BACKUP_REPO`,
   `POLYTOS_BACKUP_REPO_TOKEN`, `POLYTOS_BACKUP_PASSPHRASE`. Until they are set the workflow
   refuses to store, by design.
2. **The pipeline is proved without storing anything.** Dispatch it with `allow_unstored_test`,
   which generates a throwaway passphrase, runs the dump and the restore test, and keeps
   nothing. This is the step that turns *"the restore test has never passed"* into a fact either
   way, and it needs no storage secrets. It reads production and writes nothing to it.
3. **The recovery point is taken and kept** — `retention_class`, stored as a release in the
   client's private repository. This is condition 12 closing. It is the item protecting the
   **30 live function bodies and 13 views** that redeploying cannot restore.
4. **The client authorizes read-only contact with production**, and `PRODUCTION-PREFLIGHT.md`
   P1–P9 is run — the read that turns "production is at 236 migrations" from an assumption into
   a fact. Nothing in it has been executed. **P8 is the one that can stop the release**: it
   counts the rows that would fail the four re-added `CHECK` constraints, and a single row with a
   date in the business future aborts the migration. Note the split recorded in
   `RELEASE-COORDINATOR-HANDOVER.md` §5: the migration ledger and the object counts can be read
   today by the already-dispatchable backup workflow, but **P3, P5, P6, P8 and P9 cannot** — they
   need either the drafted preflight workflow placed on `main` or an operator at a `psql` prompt.
5. **The client reads and approves the release plan** — the rest of condition 12.
6. **The client approves the manual wording**, if the printed manuals are part of the delivery.
   All **ten** are generated and committed under `docs/polytos-restructuring/manuals/pdf/`.
7. **Then** the release, by `PRODUCTION-RELEASE-PLAN.md` §9, start to finish, with its record —
   under the separate authorization the client's §1 reserves for it, and in the order that
   section sets out: hold deployment, migrate, verify, then deploy.

**Every item on this list is the client's.** Items 1 and 2 can be done today and are the
critical path; item 2 costs nothing and commits to nothing.

---

## 8. What can honestly be offered on Wednesday

The client was promised a delivery. The options have changed, because the thing that was
missing is no longer missing:

| Option | What it is | Honest assessment |
| --- | --- | --- |
| **A. Demonstrate the full integrated system** | The integration head on a demonstration installation, walked through Phase 10's Scenarios A–G and the Phase 7 Agency journey — business setup, capital, a customer, a loan from draft to closed, a member, registering a provider category and a payment method, the controls refusing, the books reconciling | **Recommended.** Everything is now in it, Agency registration included, and it is evidenced: 166 browser scenarios on this head, 69 of 69 lifecycle, 43 of 43 P7X, 46 financial identities |
| **B. Release to production on Wednesday** | A real deployment of the integrated system | **Available on conditions, and not otherwise.** The software condition is now met — both gate runs green, P7X independently certified. What it still needs is an approved recovery point and the read-only preflight, both the client's, neither started. Without a recovery point this should be refused, and this document is built to refuse it |
| **C. Release without reading production first** | Applying 22 pending migrations to a database nobody has inspected | **Not available**, and the client's own order says so: *"Do not assume the database still contains exactly 236 migrations or no operational records."* 30 function bodies would be overwritten and 13 views replaced by migrations an application rollback does not reverse |

**The recommendation is A on Wednesday, with B as soon as the recovery point and the preflight
are done** — which could be Wednesday itself if the recovery destination is approved today,
since the unstored proof run and the preflight are both a matter of minutes once authorized. This is a materially better position than the
previous assessment, where C was the only way to deliver Phase 7 at all and A meant showing the
client a system without the Agency work they had asked for.

The client's §9 remains the reason for the shape of this answer: *"Do not sacrifice financial
verification, authorization or regression coverage to meet the deadline."* Nothing here has
been sacrificed. What is outstanding is two decisions and a read, and none of the three is
something that can be done on the client's behalf.

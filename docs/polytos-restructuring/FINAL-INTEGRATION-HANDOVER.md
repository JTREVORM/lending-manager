# POLYTOS — final integration handover

**Branch** `polytos-integration` · **Written** 7 December 2026 · **Deadline** Wednesday morning,
9 December 2026

This answers the fourteen questions the client's Final Integration Authorization §10 asks, in
its order. Where something is not done, it says so rather than describing the plan for it.

---

## 1. Exact release candidate commit

**The release candidate is `b461b66`**, on `polytos-integration`, pushed. It carries the whole
integration, both tracks' history, Phase 9, Phase 10, the withdrawal fee correction and the two
test fixes the browser gate's failures called for.

**It is a candidate, not a certified release.** §8 requires four green gates on it and
**no gate run has yet reported green on any commit carrying the fixes.** Run 47928179646 is in
progress on this SHA; until it is green, condition 5 is open and nothing here should be read as
certification.

| | Commit | What it is |
| --- | --- | --- |
| `8f58905` | Both tracks merged | Track B and Track C integrated, graft applied. **Pushed.** CI run 47896317104 |
| `4ad28d8` | Phase 9's held findings | F9-02, F9-03, F9-02b; release-plan figures re-measured |
| `d64a929` | Agency chapters and preflight | D1 §10, D2 §7, D3 §10, D7 Sheet 6; `PRODUCTION-PREFLIGHT.md` |
| `8e8d15f` | the browser gate's one defect | the stale `cash_at_hand` read — see §9 |
| `524bb8c` | Phase 10 at 69 of 69 | C-04 executed rather than skipped |
| `18169f1` · `daedf98` | the last two isolated projects | `opening-business` 19/19, `fresh-install` 12/12 |
| `2d951dc` | **the withdrawal fee correction integrated** | §6 — two merges, and the wiring they needed |
| `2ed7cfd` · `2177862` | the manuals' held captures | K-70–K-86 and §9.3's five, 38 files |
| `14ebd4b` | the PDF renderer | nine manuals, proven; refuses to write into the repository unverified |
| `043cdb3` | P7X 43/43, two suites, twelve conditions | and the stale-manifest diagnosis |
| `49ff5c3` | the gate's two failures diagnosed and fixed | superseded as a candidate |
| **`b461b66`** | **one helper for the main float till** | **the release candidate** — the deposit's own copy of the same defect |

All are pushed. `b461b66` is the current head and the candidate for §8, subject to its gates.

### The §6 integration

| Branch | Head | Conflicts |
| --- | --- | --- |
| `claude/polytos-phase-7-withdrawal-fee-ukho72` | `d05539f` | **none** |
| `polytos-release-qa` | `e124719` | **none** |

Both are true merge commits and both heads are ancestors of `2d951dc`, so both tracks' history
is preserved. The full record is in `integration/STEP-6-WITHDRAWAL-FEE.md`.

### What was integrated, and from where

| Track | Branch | Commit | CI run | Verified before merging |
| --- | --- | --- | --- | --- |
| B | `polytos-finance-agency` | `3d0e2c8` | 47876804356 | head_sha matched, `success` |
| Integration | `polytos-integration` | `b6cd2ec` | 47862695449 | head_sha matched, `success` |
| C | `polytos-release-qa` | `21cea1d` | 47856146307 | head_sha matched, `success` |

Each was checked against GitHub rather than taken from the order. Both tracks' history is
preserved: `8f58905` and its parent are true merge commits, and `3d0e2c8` and `21cea1d` are
both ancestors of the head.

---

## 2. Final migration inventory

**258 migrations. No duplicate versions.** It was 257 until the business-date correction
(`20261208060000`) was added; where an older sheet says 257, this is the newer number.

| Check | Result |
| --- | --- |
| Total | **258** |
| Duplicate version prefixes | **none** |
| Track B's six present | all six, `20261204170000`–`20261204220000` |
| Empty → head | all 258 applied to a clean database |
| Released 236 baseline → head | **22 pending**, every one applied in order |
| Older baseline → head, with a seeded book | 99 existing + 159 new; **28 of 28 financial figures identical**, re-run on the candidate |

One probe correction, so the raw log is not misread: my inventory probe looked for a
`capital_cash_vouchers` **table** and reported it missing. There is no such table and none was
intended — migration `20261204120000_capital_cash_vouchers.sql` widens the
`capital_fundings_evidence_kind_valid` CHECK constraint to admit `internal_voucher` and rewrites
two functions. The probe was wrong, not the schema.

The pending count is **22**, not 15 and no longer 21. `PRODUCTION-RELEASE-PLAN.md` quoted
fifteen and has been corrected, because the runbook warned that a stale figure there understates
the recovery exposure; the same reasoning applies to 21 now.

### Measured on a 236-baseline database upgraded to the head

The right-hand column was measured at 257 and **re-measured at 258**: every figure is the same,
because `20261208060000` replaces function bodies, view bodies and constraint definitions and
creates no new object. That is a useful property for the release — it means the new migration
changes nothing P2 counts — and it is read, not assumed.

| | At 236 | At 257, and again at 258 |
| --- | --- | --- |
| Base tables | 98 | 105 |
| Views | 73 | 81 |
| Functions | 442 | 502 |
| Triggers | 336 | 373 |
| Policies | 144 | 151 |

The 21 write **88 distinct functions** while the catalogue grows by 60 — so **28 overwrite a
body that is currently live in production.** That is the number that matters for rollback, and
it is why redeploying the old application does not undo them.

### The specific database questions §3 asked

| | Result |
| --- | --- |
| Historical financial record preservation | 28 of 28 figures identical; ledger debits = credits (17,867,171 each side) |
| Existing staff identity preservation | 26 financial/identity tables preserved, all approvals intact |
| Correct permissions | RLS enabled on **all 105** base tables; `anon` holds **no** grant |
| Dynamic payment channel references | five payment tables cite `payment_channels.code` under RESTRICT |
| Membership terms history | `membership_policy_versions`, `membership_terms_acceptances`, `membership_settings` |
| Capital vouchers | `capital_fundings.evidence_kind` admits `internal_voucher`, with `evidence_reference` |
| Provider and service registries | category register, revisions, history, float accounts, readiness; `agency_transaction_types` |
| Isolated databases only | six separate databases used; none shared between checks |

One view runs without `security_invoker`: **`company_identity`**, the reviewed
classification-D exemption the baseline documents, and the reason a borrower can read the
business's name at all. Not a finding.

---

## 3. Integration conflicts resolved

**111 conflicts: the ten the runbook named, plus 101 evidence captures.** The merge itself was
larger than the runbook measured, because Track B had moved: **121 files added, 235 modified**
against its 74 and 127.

Full record: `integration/STEP-1-2-MERGE-RESOLUTION.md`. In summary:

| File | How |
| --- | --- |
| `package.json` | Union of all three `test:db` project lists — 22 projects, `clean-slate` still last |
| `playwright.config.ts` | Union of the responsive `testMatch` — 8 specs; `fresh-install` confirmed still last, which the config requires at load |
| `scripts/lib/clean-slate.mjs` | Track B's four preserved tables **and** Track A's singleton count, which is the count the merged file has |
| `config/database-security-baseline.json` | **Sorted union, asserted equal to A ∪ B.** Track A 13 + Track B 12 = **25**; nothing lost, nothing invented; 179 + 25 = 204 |
| `tests/db/security.test.ts` | Union of each of the four lists; all 11 contributed names present |
| `savings/.../deposit/page.tsx` | Six-element `Promise.all`; both values used downstream |
| `app/(portal)/portal/page.tsx` | Track A's certified Phase 3 dashboard as the frame — see below |
| three `work/*.json` | **Regenerated**, not hand-merged |
| 101 evidence captures | Track B's newest run taken, **provisional** pending recapture |

**The portal page** was the one needing judgement, and Track A's file was taken only after
locating every element of Track B's older landing page in the merged tree: its payment history,
claims panel, savings panel, profile card and loan card all live on Track A's ten portal
routes, where Track B's branch had three. Both things the runbook required survive —
`getPortalBranding` is what every portal path calls, and **no portal path calls
`getCompanyBranding`** — and the loan position appears on the dashboard and, with the
agreement, on `portal/loans`.

**The 101 evidence captures are provisional.** Neither track's captures depict the merged
application. They are replaced only by a full browser regression on the final commit, and until
then no claim is made that they show the integrated build.

### An eleventh conflict git did not report

QA-D4: `components/portal/portal-membership-panel.tsx` was Track A's, added after the fork, so
Track B never updated it when it replaced `PAYMENT_METHOD_LABELS`. It auto-merges clean and
then fails `typecheck`. Fixed with the correction Track C recommended — the channel register
passed down and `paymentMethodLabel(code, methodLabels)` — not the fallback shortcut, which
would have shown a readable code instead of a name for a newly registered channel.

---

## 4. Phase 9 verdict

**PASS.** All three findings applied, the defects verified closed, and the three-viewport check run.

| | State |
| --- | --- |
| F9-02 — developer vocabulary on the category card | **Applied**, with the audit's own replacement wording |
| F9-03 — "Installed with the schema" | **Applied** |
| **F9-02b — a third instance on the same screen** | **Applied, and newly identified.** The information banner said registering a category "needs no migration" and that anything else is "refused by the database rather than by this screen". Not in the audit. Fixing the card above it and leaving this would read as incoherent to the one person who sees both |
| F9-01, F9-04 | Already corrected before this session |
| QA-D1 — Mobile Money module by category code | **Closed at all four routes**, resolved through the register; the provider test compares `agencyModule` |
| QA-D2 — no per-account low-balance floor | **Closed**; the form carries an account field and passes it to the RPC |
| QA-D5 — the lines screen's wording | **Closed**; the card's name comes from `agencyModule` |
| QA-D3 — per-service fee and commission | **Open, and deferred by the client.** Confirmed independently: `agency_transaction_types` carries limits only |

No user-facing developer vocabulary remains on the provider-category screen. No test asserted
any of the three strings changed.

### The provider names in the low-balance settings, which §4 asked about specifically

**They neither prevent dynamic configuration nor allow inconsistent thresholds**, because there
is exactly one write path per kind:

- `mirror_low_balance_settings` names **no cash kind and no settings column** — it is driven by
  `cash_account_kinds.settings_column` — and an `AFTER INSERT OR UPDATE` trigger on
  `finance_settings` keeps the register in step.
- `set_low_balance_threshold` **refuses** a kind-wide floor for a kind the settings screen owns,
  and the refusal says where to set it instead.
- A kind registered later has no settings column, so the register is its write path.
- A floor for one named account is accepted for any kind — which is QA-D2's fix.

The `payment-channels` database suite asserts all of it: **28 tests pass.**

### The three-viewport check, which §4 asks for

**Run, and it passes on the affected screen.** `phase7-registries.spec.ts` is the read-only
responsive suite that covers `/agency/categories`, and it was run at all three widths against
the merged application on its own database (`lending_p9_e2e`): **61 of 64 passed.**

The one that matters is `[P7-R7] the provider categories register is usable at this width`,
which **passed at desktop, tablet and mobile** — that is the screen F9-02, F9-03 and F9-02b
edited.

### The three failures, which are not a defect

All three are the **same test at the three widths**: `[P7-R1] shows a card for every cash kind
the business holds`, which asserts that every registered kind appears on the cash position
screen. "Cash in transit" did not appear.

It is not a defect, and the screen is right:

- The kind is registered and the view returns its row — `in_transit`, balance **0**,
  `spendable_at_counter` **false**.
- `components/finance/cash-position.tsx` states the rule in its own header — kinds like transit
  "are shown only once there is a balance to show" — and enforces it twice, at
  `!k.spendableAtCounter && k.amount > 0` and at `h.spendableAtCounter || h.balance > 0`.
- So a non-counter kind holding nothing is deliberately not given a card.
- **The same test passes in CI at all three widths** (run 47896317104, on `8f58905`), because by
  the time it runs there an earlier spec has put money in transit.

**The cause was how I invoked it**: running that one spec file in isolation skips the spec that
creates an in-transit balance. Recorded as a **nit against the test, not a defect against the
application**: `[P7-R1]` has an undeclared ordering dependency on a spec that moves cash into
transit, so it passes in a full run and fails alone. Nothing is changed for it — the authoritative
evidence is the full CI run, where it is green.

### What no test covers

None of the three wording changes is asserted by any test. I checked each string: all three are
present in `app/(app)/agency/categories/page.tsx` and none appears anywhere under `tests/`. The
viewport check proves the screen remains usable at three widths; it does not prove the words.
That is the same position the audit's own findings were in, and it is why the wording still needs
a human read rather than a green suite.

---

## 5. Phase 10 verdict

**69 passed, 0 skipped, 0 failed**, in 2.1 minutes — and **68 passed, 1 skipped, 0 failed** when
re-run on the release candidate, for a container reason set out at the end of this section — against the integrated application on a
**genuinely empty installation** bootstrapped from the Owner account, on its own database, with
the real Supabase Storage API attached. **Every one of the 69 scenarios executed. Nothing is
reported here that did not run.**

An earlier run of the same suite reported 68 passed and 1 skipped; the skip was C-04, guarded on
`E2E_STORAGE_URL`. Rather than leave it covered by proxy, the suite was re-run with
`E2E_STORAGE=1` and `E2E_OPENING_BUSINESS=1` together on `lending_c04_e2e`, which satisfies the
guard, and C-04 then ran and passed.

### C-04 coverage, exactly

The scenario is *"the client record offers a place to file supporting documents"*, and that is
what it proves: on a client registered minutes earlier on a freshly opened business, the record
offers the place. It writes no object — `storage.objects` is empty after the run — so it is a
test of the **offer**, not of the bytes.

The bytes are the **`document-storage` project: 23 of 23 passed** against the real Supabase
Storage API (`supabase/storage-api:v1.28.3`), on its own database, in 19.7 seconds:

| Test | What it proves |
| --- | --- |
| files a supporting document and records its metadata | the bytes reach the object store and the row is written |
| refuses a disguised executable, and keeps what was typed | the type check is real, and the form does not lose the entry |
| a stored object is not readable by a customer, even at its exact path | storage RLS, not just route guarding |
| an unauthenticated request reaches no object | no public bucket |

It also proves what C-04 does not reach: a replaced photograph does not destroy its
predecessor, an identity document opens only through a one-minute signed URL, the
Secretary/Treasurer is not offered the controls, the Owner cannot delete a filed document, an
object cannot be replaced in place, and a path outside a known client folder is refused.

**The remaining gap, as it stood then: none.** The offer is proven on an empty installation and
the bytes are proven against the real storage stack. The one thing no single run does is both at
once — C-04 on an empty installation does not upload, and the 23 storage tests run on a seeded
book — but no scenario was unexecuted and none was reported as a pass that was skipped.

### Re-run on the release candidate, and the one thing that could not be repeated

Phase 10 was re-run on the candidate's tree, because this release changes schema objects that
the recovery, guarantor and agency scenarios touch. **68 passed, 1 skipped, 0 failed, 2.1
minutes.** Every scenario that ran, passed.

The one skip is C-04's upload half, and the reason is the container rather than the code: **this
container has no Docker daemon**, so `supabase/storage-api` cannot be started in it. The attempt
is on the record — `Cannot connect to the Docker daemon at unix:///var/run/docker.sock` — and the
guard on `E2E_STORAGE_URL` then did exactly what it is for. For the same reason the
`document-storage` project cannot be run here either: its own `test.skip` is on the same variable,
and **the `browser` CI gate does not set it**, so that gate reports those 23 as skipped rather
than passed. The 69-of-69 and 23-of-23 above were earned in an environment that had a container
runtime, and they stand for the commit they were taken at.

**So, stated as the order requires rather than rounded up:** on this release candidate the real
upload path is **not re-certified**. What bounds the risk is checkable and narrow —
`20261208060000` contains no reference to `storage`, to a bucket or to an object, so nothing in
this release touches the upload path, the storage RLS or the signed-URL route that the 23 tests
cover. That is a reason the earlier certification is not invalidated. It is **not** a re-run, and
it is not offered as one.

| Phase 10 run | Where | Result |
| --- | --- | --- |
| with a real object store | an environment with a container runtime | **69 of 69**, nothing skipped |
| on the release candidate | this container, no Docker daemon | **68 passed, 1 skipped, 0 failed** — the skip is C-04's upload |

### The two projects that step aside on the shared stack, re-run on the candidate

`fresh-install` and `opening-business` both answer the write-once monthly collection
convention, so each skips itself on a database where that question is already answered. The
`browser` CI gate runs on the ordinary seeded stack, so **it reports both as skipped, not
passed.** Neither is covered by that gate, and neither may be counted from it.

| Project | Installation | Result |
| --- | --- | --- |
| `fresh-install` | `lending_fresh_e2e`, ordinary seed | **12 of 12 passed**, 14.1s |
| `opening-business` | `lending_opening_e2e`, bootstrap-only | **19 of 19 passed**, 46.8s |

**The first attempt at `opening-business` reported 19 skipped, and that is worth recording
rather than quietly re-running.** The stack was brought up with `E2E_PG_DB` but without
`E2E_OPENING_BUSINESS=1`, so it seeded a full book and the suite correctly stepped aside. A
skipped suite prints a reassuring green `19` and asserts nothing. The 19 above are from the
second attempt, on a genuinely bootstrap-only installation, and the sixteen
`evidence/opening-business/` captures in this commit were written by that run.

| Suite | State |
| --- | --- |
| `phase-10`, 69 scenarios | **69 passed, 0 skipped, 0 failed** |
| `document-storage`, real storage | **23 passed, 0 failed** (19.7s) |
| `opening-business`, 19 tests | **19 passed, 0 failed** (46.4s) |
| `fresh-install` | **12 passed, 0 failed** (14.9s) — twelve, not the eleven the checklist records, because `[FM-UI]` added one |
| Full browser regression | runs as the CI `browser` gate; see §9 |

---

## 6. Independent QA results

Track C executed the **25 P7X acceptance scenarios** — the item the runbook called the largest
in the order — as **43 browser tests**, and reported **38 passed, 5 failed** against a
disposable trial merge. All five failures were defects rather than test faults.

**Four of its five defects are now closed** (QA-D1, D2, D4, D5), verified by reading the merged
tree rather than by trusting a commit subject. QA-D3 is the deferred per-service tariff.

Track C's independent recommendation on its own branch was **NO-GO**, on narrower grounds than
the readiness checklist. That recommendation predates the closure of the four defects.

### P7X re-run on the integrated head: 43 of 43

Track C's result was measured on a trial merge that no longer exists, so the suite was run again
against the real integration head, on an isolated stack of its own (`lending_p7x_e2e`):

| Run | Result |
| --- | --- |
| Track C, disposable trial merge | 38 passed, 5 failed |
| **This head, `lending_p7x_e2e`** | **43 passed, 0 failed** (2.5m) |

Every scenario passes, QA-D3's included — P7X-10 carries its revised scope, which is what the
deferral of per-service tariffs left testable. Four of Track C's five defects are closed in
code; the fifth is the deferred architecture, not an open defect.

**This is my own run, not the independent execution §5 asks for.** §5 assigns that to Claude 3,
and **no coordination has happened: there is no channel to it, no contact has been made, and the
integrated commit has not been handed over.** A suite run by the author of the integration is
weaker evidence than one run by someone who did not write it, and the distinction is the client's
to close, not mine.

### A first run reported three failures that were not defects — worth recording

An earlier run of the same suite on the same head reported **40 passed, 3 failed**: P7X-08,
P7X-09 and QA-S2. All three asserted that a newly registered payment channel is offered on the
repayment form, and all three were an artefact of the harness, not the application.

`tests/e2e/harness/fixtures.json` is a **tracked file that every seed rewrites** with that run's
uuids. The P7X stack had been seeded earlier; the isolated real-storage stack seeded afterwards
and replaced the manifest. So the suite asked for a loan belonging to a different database,
`/payments/new?loanId=…` answered *"That loan cannot be found"*, the repayment form never
rendered — and the missing channel tile looked exactly like an F17 defect. Diagnosed by reading
the page as the Owner and finding the manifest's loan in `lending_storage_e2e` and in no other
database.

Three consequences worth stating plainly:

1. **It is not an application defect.** On a stack whose manifest matches it, every one of the
   three passes. The register, the view and the form are correct.
2. **It does not affect the CI `browser` gate**, which seeds its own database inside the run, so
   the manifest can never be another stack's.
3. **It was my own operational error** — reusing a long-lived stack after another had re-seeded
   — and the committed manifest in `d64a929` carries the real-storage stack's uuids for the same
   reason. Harmless, because the next seed overwrites it, but a trap: a suite run against a
   stack that did not seed last measures against invalid fixtures and the failure reads as a
   defect in the screen. This is the same hazard already recorded for capture K-76.

Nothing was changed in the application or the tests on account of it.

---

## 7. Financial reconciliation results

**46 identities checked: 44 pass, 2 explained, 0 vacuous, 0 failures**, on a coherent
end-to-end book in its own database.

The two explained are composition differences, not discrepancies: expense GL accounts also
carry benefit payouts and meeting-fine write-offs, and income accounts also carry loan interest
and penalties — neither of which are rows in the `expenses` or `other_income` documents.

| | Result |
| --- | --- |
| Every journal entry balances | pass |
| Reversals mirror their originals leg for leg | 2 pairs, 0 not mirrored |
| No idempotency key used twice | pass |
| Every posted document carries a journal entry | pass |
| Audit rows all name an actor | 789 rows, 0 anonymous |
| Business time zone | `Africa/Kampala` |
| Money arithmetic audit | 305 financial files, **no hazard**; all five engines reach integer helpers only |

Scenario G, the browser half of the same question, passed within Phase 10 (G-01 to G-11).

---

## 8. Security results

| | Result |
| --- | --- |
| `check:security` on the merged schema | **pass** — "No unreviewed privileged exposure" |
| Reviewed baseline entries | 204 functions, 1 view; the **25-entry union** verified exactly |
| RLS | enabled on **all 105** base tables |
| `anon` grants | **none** |
| Views without `security_invoker` | **1** — `company_identity`, the reviewed exemption |
| CI security release rehearsal (PostgreSQL 17, real Auth) | **green** on `8f58905` |

---

## 9. CI run and the four gate results

**Run 47896317104**, on `8f58905`:

| Gate | Result |
| --- | --- |
| checks, unit/integration, build | **success** |
| database (real PostgreSQL) | **success** |
| security release rehearsal (PostgreSQL 17, real Auth) | **success** |
| browser E2E (production build, fresh seed) | **failure** — 2 failed, 1553 passed, 194 skipped, 34.3m |

### The browser gate's two failures, and what they were

Both were in `phase4-lending.write.spec.ts`, both passed on `b6cd2ec` before the merge, and
**both came from one root cause** — a genuine merge-introduced defect of exactly the kind that
only appears once the tracks are combined:

| | |
| --- | --- |
| P4-25 — the general ledger, trial balance and cash balances reconcile | `column "cash_at_hand" does not exist` |
| P4-F — the loan reconciles, and nothing is recognised twice | `invalid input syntax for type uuid: ""` |

**P4-25** read `sum(cash_at_hand)` as a *column* of `branch_cash_position`. Track B's Phase 7
§10 migration made that view **one row per cash kind** and moved the per-branch total to
`branch_liquidity`. Track A's test still read the old wide shape. Neither branch could have seen
it: Track A had the test and not the new view, Track B had the new view and not the test.

**P4-F** was a cascade, not a second defect. Playwright tears down the worker process after a
failing test and starts a fresh one, which re-imports the spec file — so the module-level
`loanId` that `P4-01` had set went back to `''`. P4-01 itself passed. Fixing P4-25 fixes both.

Resolved by correcting the test to the view's real shape — `sum(p.balance)` over
`p.cash_kind = 'cash_at_hand'` — not by changing the view, which is certified Phase 7
behaviour. Both halves of the query were then run against the merged schema to prove they
execute.

**The application was never affected.** `getCashPositions` in `lib/data/finance.ts` already
reads the new shape and takes the total from `branch_liquidity`, and a sweep of every other
reader of that view — five database suites, one responsive spec, the app itself — found this
test to be the only stale one.

Locally on the same tree: typecheck, lint, format, **3059 unit and integration tests** (6
skipped, 0 failed), **all 22 database projects**, the production build, `audit:money`,
`check:security` and `certify:financial` all pass.

### Run 47910749842, on `9f3e9f2` — the browser gate red again, on two different tests

| Gate | Result |
| --- | --- |
| checks, unit/integration, build | **success** |
| database (real PostgreSQL) | **success** |
| security release rehearsal (PostgreSQL 17, real Auth) | **success** |
| browser E2E (production build, fresh seed) | **failure** — 2 failed, 1555 passed, 194 skipped, 41.3m |

The two were `agency-money.write.spec.ts:1328` and `[FM-2]`, and **both trace to the withdrawal
fee correction**, which is why neither appeared on either track alone. Full diagnosis in
`integration/STEP-6-WITHDRAWAL-FEE.md`; in short:

- **`[FM-2]`** chose whichever float till came first in the picker and then asserted the *main*
  till's account code. The same answer only while DEMO_MTN had one till at BR2601 — and the
  Agency specs open six more before that file is reached. The posting was correct; the
  expectation read a different till's account. **Reproduced locally**, including the seven-till
  state the gate saw.
- **`agency-money:1328`** drives a branch-and-till mismatch past the screen to prove the
  database refuses it. The correction added `<input type="hidden" name="branchId">`, which is
  what the action now reads, so moving the `<select>` submitted a consistent pair and there was
  nothing to refuse. The guard is intact; the test's route to it was gone. **Reproduced
  locally.**

Both fixed in the tests, neither in the application. **One finding for the client beyond the
fix:** a correction scoped to one screen moved a submitted value into a hidden field, and the
only thing that noticed was a 41-minute browser gate — the isolated project built to verify that
correction could not catch it, because the test it broke belongs to another suite.

**No gate has yet run on a commit carrying these fixes.** The release candidate still needs its
own four-gate run; that is condition 5, and it is the last item on the list that is not the
client's.

---

## 10. User manual locations

All under `docs/polytos-restructuring/manuals/`.

| | Document | State |
| --- | --- | --- |
| D1 | Owner and Administrator | **§10 Agency written**; "what only you can do" updated |
| D2 | Manager | **§7 Agency written**; exclusions updated |
| D3 | At the counter | **§10 Agency written** |
| D4 | Customer guide | unchanged |
| D5 | Member guide | unchanged |
| D6 | Opening a business | unchanged |
| D7 | Staff training checklist | **Sheet 6 written**, 30 rows |
| D8 | Troubleshooting | unchanged |
| D9 | Demonstration checklist | unchanged |

**No PDF has been generated, and none can be yet.** Three things are outstanding:

1. **The fifteen captures the new chapters reference do not exist.** K-70 to K-86.
2. **The payment-method recaptures have not been taken.**
3. **The client has not approved the wording.** `manuals/README.md` lists this as a
   precondition, and these chapters are drafts.

### Two numbering findings

- The held range **K-70 to K-84 was correct**: K-47 to K-53 are delivered captures, counted, so
  the earlier range would have overwritten seven client images.
- The plan's fifteen predate F17 giving the payment methods a screen of their own and the float
  reconciliation needing its own picture. The range is extended to **K-70 to K-86**, recorded in
  §9.2 with the reason, rather than reusing two numbers for subjects they were not assigned.
- **K-22, named among the five payment-method recaptures, does not exist** anywhere in the
  repository and no manual references it. The other four do.

---

## 11. Outstanding client decisions

| | Decision | State |
| --- | --- | --- |
| 1 | Per-service tariff architecture (QA-D3) | **Deferred**, subject to provider contractual requirements. Confirmed independently: limits only |
| 2 | Expanded settlement-account eligibility | Deferred |
| 3 | Stray branch deletion | Deferred |
| 4 | Historical portfolio import | Not authorized |
| 5 | Membership terms acceptance enhancements | Not authorized |
| 6 | Customer photograph access | Not authorized |
| 7 | **Approval of the manual wording** | **Outstanding**, and blocks the PDFs |
| 8 | **The recovery-point method** | **Outstanding**, and blocks the release |
| 9 | **Whether F9-02b should stand** | New. A third wording fix beyond the two named |
| 10 | **Acceptance in writing of the two recorded findings** | **Outstanding.** Condition 10's sign-off asks for it. The substantive one is the low-balance settings form, which still labels two fields *"MTN Mobile Money below"* and *"Airtel Money below"*; making that section register-driven is a redesign §1 excludes, so it is the client's to accept or to commission |
| 11 | **Authorization for read-only contact with production** | **Outstanding**, and blocks §12 and condition 9. Nothing in `PRODUCTION-PREFLIGHT.md` has been executed |
| 12 | **Independent execution of P7X by Claude 3** | **Outstanding.** §5 assigns it; there is no channel to Claude 3 from here and the integrated commit has not been handed over. The suite passes 43 of 43 on my own run, which is not the same thing |

---

## 12. Production preflight requirements

`PRODUCTION-PREFLIGHT.md`. **Nothing in it has been run. Production has not been contacted.**

It refuses the three assumptions the order named, and says which check settles each: the 236
figure (P1, and P2 independently), whether there are operational records (P4, P5), and whether
an application rollback reverses the migrations — **it does not**, and the exposure is 28
overwritten function bodies and 11 replaced views.

**Two checks were added for the business-date migration, and one of them is the likeliest reason
this release would stop.** P1's pending count moves from 21 to 22. More importantly, the new
migration **drops and re-adds four `CHECK` constraints**, and PostgreSQL validates a re-added
constraint against every existing row: one row with a date in the business future aborts the
migration. **P6** counts those rows read-only, per table, before anything is authorized, and says
in terms that the remedy is a client decision and not the operator's. **P7** reports whether
production's own clock is inside the 21:00–24:00 UTC window at the moment of the release. Both
were executed against a database built from these migrations — P6 returns four zeros there — so
the SQL is known to be valid; neither has touched production.

Needed before the first command: authorization for read-only contact; the chosen recovery-point
method; where a dump may be stored and who may restore it; a maintenance window; separate
authorization to apply migrations and to deploy; a production connection string, preferably
read-only; and Supabase and Vercel access to check variable **names and presence, never
values**.

---

## 12b. A release-critical defect found by the clock, not by the diff

### Run 47928179646, on the candidate `b461b66` — and the two test fixes confirmed

| Gate | Result |
| --- | --- |
| checks, unit/integration, build | **success** |
| security release rehearsal | **success** |
| database (real PostgreSQL) | **failure** — 11 tests across 5 files |
| browser E2E | **failure** — 4 failed, **1557 passed**, 48.6m |

**The two fixes worked.** `agency-money:1328` and `[FM-2]` are both gone from the failure list,
and the passing count rose from 1555 to 1557. Neither recurred.

The four that remain:

| | |
| --- | --- |
| `security-recovery` ×3 — a call, a promise, a correction | **the timezone defect, confirmed on CI.** The run spanned 22:00–22:45 UTC, inside the window |
| `[mobile] agency.spec.ts:484` — *"Writing a difference off is the Owner's"* | **new, and not explained.** Plausibly the same family, because a reconciliation difference is date-scoped and would not exist if the as-of date is wrong — but that is an inference, not a measurement |

So the candidate's gates stand at **two green, two red**, and both reds are the clock rather than
the integration.

**This is the most important finding in this document, and it was not caused by the
integration.** It is pre-existing, it affects production behaviour, and it means the four gates
can be made to look green by running them at a convenient hour.

### What it is

The business timezone is **`Africa/Kampala`** — in `config/app.ts` and in
`company_settings.timezone`. The database session timezone is **`Etc/UTC`**. So for the three
hours between **21:00 and 24:00 UTC**, which is **midnight to 03:00 in Kampala**, the database's
`CURRENT_DATE` is still yesterday while the business's own date is today:

```
                  current_date | business_date() | agree
  session TZ UTC    2026-12-07 |      2026-12-08 | false
  session TZ Kampala 2026-12-08 |      2026-12-08 | true
```

The schema mixes the two. `public.business_date()` exists, is `STABLE`, reads
`company_settings.timezone` and is treated elsewhere as the authority — and four CHECK
constraints compare a user-entered business date against `CURRENT_DATE` instead:

| Table | Constraint |
| --- | --- |
| `loan_recovery_actions` | `action_date_not_future` |
| `loan_collateral` | `valued_not_future` |
| `loan_business_details` | `trading_since_past` |
| `loan_salary_details` | `employment_started_past` |

### What it does to the product

`loan_recovery_actions` is the severe one, because its form **defaults** the date to the
business day. Between midnight and 03:00 Kampala, **every recovery action is refused** — a call,
a field visit, a promise to pay — and the message the officer sees is

> *The loan does not satisfy the rules configured for it.*

which names nothing and suggests a policy problem that does not exist. Verified by driving the
form as the Owner and reading the refusal, then matching it to SQLSTATE 23514 in `.e2e/next.log`
and to the constraint above. A collections officer working late in Kampala cannot record what
they did.

### What it does to the gates — and why this matters most

**It makes the CI gates a function of the time of day.** On run 47928179646 the `database` gate
failed with **11 tests across 5 files**: `cash-sufficiency` (7), `security-and-recovery`,
`money-movement`, `separation-of-duties`, `reconciliation-as-of`. On the previous run it was
green.

The two commits differ by **zero files** under `supabase/`, `lib/`, `app/` and `components/` —
the diff is documentation, evidence PNGs, two delivery scripts and two e2e specs. Same schema,
same database tests. Green at about 20:30 UTC, red at 21:56 UTC.

So:

- Every green `database` and `browser` gate recorded in this document was obtained **before
  21:00 UTC**.
- Re-running the gates after **00:00 UTC** will make them green again, because the UTC date
  catches up.
- **A green gate obtained that way is not evidence.** Condition 5 can be satisfied by waiting
  for a convenient hour, and that would be a false certification of a real defect.

### What I have deliberately not done

**I have not fixed it.** Two candidate remedies exist and both need more than a deadline night:

1. **Align the database session timezone with the business timezone.** Proven above to make the
   two agree, and it is one setting — but it changes the meaning of every `CURRENT_DATE` and
   `now()::date` across 258 migrations, including cash sufficiency and reversal arithmetic.
2. **Replace `CURRENT_DATE` with `public.business_date()` in the four constraints.** Postgres
   accepts it (tested in a rolled-back transaction). This fixes the recovery-action refusal but
   **not** the 11 database failures, which are in functions rather than constraints.

Neither is a change to make at 23:00 against a Wednesday deadline, in money arithmetic, without
its own verification pass — and §9 of the order says not to sacrifice financial verification to
the deadline. What the 11 failures each compute, and which expression in each is wrong, is not
yet established; I know only that they are time-dependent, which is not enough to change a
balance calculation on.

### The footprint, measured — and it is small

I counted it rather than guessing, and the result changes how big this is. The schema
overwhelmingly already does the right thing:

| | Uses `business_date()` | Uses UTC `CURRENT_DATE` |
| --- | --- | --- |
| Functions | **94** | **2** — `guarantor_candidates`, `loan_guarantors_check_eligibility` |
| Views | **14** | **2** — `loan_recovery_register`, `loan_recovery_status` |
| CHECK constraints | 0 | **4** — the table above |

**Eight objects out of more than a hundred.** This is not a design that got the timezone wrong;
it is a design that got it right and left eight stragglers behind. Three of the browser failures
are accounted for exactly — the recovery actions, through the constraint and the two views.

**A correction to an earlier claim in this section.** I first wrote that the fourth local
failure, *"a Manager is offered the control"* for releasing a guarantor, was
`loan_guarantors_check_eligibility`. The gate on the candidate says otherwise: that test
**passed** on CI while the three recovery tests failed. So the guarantor function is a plausible
suspect and not an established cause, and anyone fixing this should not start there on my word.
It failed in my container and passed in CI's, which is a difference I have not explained.

### There is a second mechanism, and it is in the tests

The eight objects do **not** explain the 11 database failures, because `cash-sufficiency` is not
among them. That suite does something different:

| Line | What it does |
| --- | --- |
| 115, 134, 281, 298, 676 | **writes** journal entries and transfers stamped `current_date` |
| 487, 532 | **asserts** against `public.business_date()` |

So the test stamps a row 7 December and then asks the question as of 8 December. Inside the
window the two disagree and the arithmetic appears wrong when it is not. Line 446 even carries a
comment distinguishing the two dates, so the distinction was understood in one place and not
carried through the rest of the file.

**This half is a test defect, not a product defect.** The schema's own as-of queries run on the
business date — 94 functions of them — so a test that writes with `current_date` is the thing
out of step.

### What this means, and what I want before changing it

Two separate, narrow pieces of work:

1. **Eight schema objects** moved from `CURRENT_DATE` to `public.business_date()`. One
   migration. Postgres accepts the function in a CHECK constraint (tested in a rolled-back
   transaction). This is the real product defect and it is release-critical.
2. **The database tests that stamp rows with `current_date`** changed to the business date. This
   is what turns the `database` gate green honestly rather than by waiting for midnight UTC.

**I have not done either, and the second is why.** Changing tests so that a red money gate goes
green is exactly the move that deserves scrutiny: if the direction is backwards, it masks a real
arithmetic bug instead of fixing a clock bug. The evidence says the business date is
authoritative, but "the evidence says" is not the same as having proved it for each of the 11,
and I will not adjust cash-sufficiency assertions on an inference at 23:00.

**Recommended, and the timing is unusually favourable:** fix both, then verify with a full
four-gate run plus `certify:financial` **inside 21:00–24:00 UTC**, which is the window where the
defect lives. Most verification has to wait for a defect to recur; this one recurs nightly and
on a known schedule.

---

### Run 47996216171, on the release candidate `7db8b2d` — four green

| Gate | Result | Duration |
| --- | --- | --- |
| checks, unit/integration, build | **success** | 4.5m |
| security release rehearsal (PostgreSQL 17, real Auth) | **success** | 3.3m |
| database (real PostgreSQL) | **success** | 8.5m |
| browser E2E (production build, fresh seed) | **success** — 1,756 tests, **1,562 passed, 194 skipped, 0 failed** | 45.8m |

**This is the first complete gate run on any candidate, and the first run of the corrected
end-to-end specs.** The three `security-recovery` failures are gone, and so is
`[mobile] agency.spec.ts:484` — the one §12b recorded as *"new, and not explained"*. It did not
need explaining in the end: Claude 2's certified branch replaced that spec file wholesale, and
`2717d51` took its version over mine.

The 194 skipped are structural and were 194 in the red runs too: the write specs that tablet and
mobile exclude by configuration, plus the three projects that step aside on a shared seeded stack
— `opening-business` 19, `fresh-install` 12 and `document-storage` 23. **None of those 194 is
counted as a pass anywhere in this document.** The first two were run on installations of their
own and are recorded above; the third cannot run in this container at all.

#### The honest limit of this green, which §12b named in advance

§12b wrote: *"Running the gates after 00:00 UTC would turn them green without fixing anything,
and that must not be mistaken for certification."* That warning applies to this run and has to be
answered, not quietly enjoyed. **This run spanned 05:41 to 06:32 UTC — outside the 21:00–24:00
window.** A green run at 05:41 is exactly what the red runs would also have produced at 05:41.

So this run is **not** the evidence that the window is fixed. It is the evidence that the
corrected specs and the migration broke nothing in the 1,562 tests that do run. The evidence
about the window is separate, and it is deliberately not a CI result:

| Claim | Evidence | Clock |
| --- | --- | --- |
| the database suite no longer depends on the hour | **2,920 of 2,920** run project by project with the business date a day ahead of the session's | the window, reproduced |
| the same suite is unchanged out of the window | **2,920 of 2,920** — the identical number | plain UTC |
| each corrected object behaves on both sides | **35** boundary tests, every claim asserted twice | both, by lever |
| the suite would have caught this | **15 of 35 fail** with the migration held out of the tree | the window, reproduced |
| the four constraints at the released baseline are the defective ones | read out of a 236-only database | any |

The live wall-clock run has since been done, inside the real window: **2,920 of 2,920 at the
genuine boundary with the session timezone left at `Etc/UTC`**, the same number as both the
deterministic runs. §12c sets it out. So the window evidence no longer rests on a lever at all,
and the one question a CI result could still answer — whether the gates themselves go green
*inside* the window — is answered by the run this very commit triggers.

---

## 12c. The clock defect, corrected — and the evidence for each piece

§12b is left as it was written, at 04:00, because it is the record of what was known then and
what was deliberately not touched. This section is what happened next. Every claim below was
produced by a command in this session, and where a claim is weaker than it looks, it says so.

### The window, reproduced at 05:00 instead of waited for

The whole difficulty of this defect is that it is invisible for twenty-one hours a day. It was
not waited for. A UTC session during the window is nothing more than *a session whose own date
is one day behind the business date*, and that is one statement away at any hour:

```
set time zone 'Etc/GMT+12';
select current_date, public.business_date(), public.business_date() - current_date as apart;
 2026-12-07 | 2026-12-08 | 1
```

Applied to the throwaway cluster's role, every connection in every suite then runs in the
window. That is how the numbers below were obtained at 05:00–05:30 UTC, and the same lever is
what the new regression suite uses so that CI can catch this at any hour rather than only
between 21:00 and 24:00.

### Ten objects, not eight — and the two extra are the ones that date money

§12b counted eight. A sweep of the catalogue for *every* spelling of a session date — functions,
views, materialised views, CHECK constraints, column defaults and index expressions — found
**eleven expressions in ten objects**. The two §12b missed are column defaults, and they are
the two that decide which business day a transaction belongs to:

| # | Object | Kind | What it decided | Verdict |
| --- | --- | --- | --- | --- |
| 1 | `guarantor_candidates(uuid, text)` | function | whether a candidate is old enough | **defect** |
| 2 | `loan_guarantors_check_eligibility()` | trigger function | whether a guarantor may be attached | **defect** |
| 3 | `loan_recovery_register.promise_status` | view | `pending` or `broken` | **defect** |
| 4 | `loan_recovery_status.next_follow_up_on` | view | a follow-up still to come | **defect** |
| 5 | `loan_recovery_status.overdue_follow_up_on` | view | a follow-up missed | **defect** |
| 6 | `loan_recovery_actions_action_date_not_future` | CHECK | an action date in the future | **defect** |
| 7 | `loan_collateral_valued_not_future` | CHECK | a valuation date in the future | **defect** |
| 8 | `loan_business_trading_since_past` | CHECK | a trading-since date in the future | **defect** |
| 9 | `loan_salary_employment_started_past` | CHECK | an employment start in the future | **defect** |
| 10 | `loan_recovery_actions.action_date` | default | the day an action belongs to | **defect, latent** |
| 11 | `agency_transactions.transaction_date` | default | the day a transaction belongs to | **defect, latent** |

Every one of the eleven was evaluated both ways inside the reproduced window before anything was
changed, and each gave a different answer. The four CHECK constraints refused a row dated the
business today. The two age tests called somebody whose eighteenth birthday was today underage.
`promise_status` read a promise whose day had passed as `pending`. The follow-up split counted a
missed follow-up among those still to come. The two defaults dated a row to 2026-12-07 when the
business was having 2026-12-08.

**"Latent" is not "harmless", and it is not "fixed by accident" either.** The two defaults are
reached only by a direct insert that omits the column: `create_agency_transaction` already
writes `coalesce(p_transaction_date, public.business_date())` and is the only function that
inserts into `agency_transactions`, and `lib/recovery/actions.ts` always sends `action_date`.
So no screen could reach them today. They are still the wrong statement about what the column
means, and the database suites do reach them.

### Two more that were read and left alone, with reasons

`20261010000200_ledger_backfill.sql:303` and `20261013000300_loan_guarantors.sql:530` use
`current_date` in one-time DML that has already run — the ledger backfill's opening-balance date
(where it is only the fallback for a database with no disbursement at all, and is then reduced
by a day) and the first guarantor undertaking's `effective_from`. Rewriting a historical
migration is not on the table, and neither is a defect.

Four CHECK constraints — `clients_date_of_birth_adult`, `guarantors_date_of_birth_adult`,
`benefit_claim_event_date_plausible` and `memberships_applied_on_plausible` — spell the business
date as `(now() at time zone 'Africa/Kampala')::date`. They are **correct today**, which is why
they are not in the migration. They also hardcode what `company_settings.timezone` configures,
and would not follow a business that moved. That is recorded here rather than folded into a
release correction.

Worth noting for what it says about intent: those four were already counting an age in Kampala's
calendar while objects 1 and 2 counted it in UTC, and `promise_status`'s `kept` branch already
compares `public.payment_business_date(lp.received_at)` while the branch immediately below it
asked the host. The schema had decided; eleven expressions had not been told.

### The migration, and the four things it was checked not to break

`supabase/migrations/20261208060000_the_calendar_date_is_the_business_date.sql`, forward-only,
258th in the tree. Both functions and both views are the committed definitions with one
expression changed and nothing else; the constraints are dropped and re-added, which validates
every existing row.

1. **Existing data cannot fail the new constraints.** Africa/Kampala is UTC+3 with no daylight
   saving, so `business_date()` is `current_date` or `current_date + 1` and never less. Each of
   the four constraints is therefore *weakened* by at most one day, so any row that satisfied
   the old one satisfies the new one — and the `add constraint` validates them all rather than
   installing anything `not valid`.
2. **No new privilege.** A CHECK expression is evaluated as the inserting role, and EXECUTE on a
   function it calls is checked at insert time rather than at definition time. That was not
   assumed: a role without the grant was created and its insert refused with *"permission denied
   for function business_date"*. `business_date()`, `business_timezone()` and `business_now()`
   are already granted to `authenticated` and `service_role`; `anon` holds none of the three, and
   also holds no INSERT or UPDATE on any of the four tables, every INSERT and UPDATE policy on
   them naming `authenticated` alone. So the migration grants nothing.
3. **A dump still restores.** A CHECK that calls a function is a new kind of dependency for this
   schema. `pg_dump --schema-only` puts `CREATE FUNCTION public.business_date()` at line 10,073
   and the table carrying the constraint at line 44,909, so the dependency sort handles it.
4. **Volatility, security standing, grants, RLS and the trigger binding are unchanged.**
   `guarantor_candidates` is still STABLE and SECURITY INVOKER with `search_path=''`;
   `loan_guarantors_check_eligibility` is still SECURITY DEFINER with `search_path=''` and still
   bound to `loan_guarantors`; both views are still `security_invoker=true` with SELECT to
   `authenticated` and nothing to `anon`. The migration asserts all of this itself, and
   `scripts/check-database-security.mjs` reports *"No unreviewed privileged exposure."*

The migration ends with a sweep that raises if any function, view, CHECK constraint or column
default in `public` still carries a session date, so a twelfth cannot be added quietly.

### The failing database assertions, traced one at a time

Inside the reproduced window, on the tree as it stood, the five named files failed **14** tests,
identically across two consecutive runs. §12b and Claude 2's §12.6 both counted 11; the three
they did not have are the `loan_recovery_actions` CHECK refusing the suite's own inserts.

The migration alone took 14 to 11. Those three were the constraint, and they needed no test
change. The remaining 11 were traced individually:

| Failure | Cause | What was done |
| --- | --- | --- |
| `cash-sufficiency` ×7 | `receiveCash` posts dated `current_date`, and `register_receipt_restrictions` creates no confirmation for a receipt dated before the business today — *"History, not a receipt"*, in the function's own words. So the suite's receipts arrived pre-settled, and the confirmation rule it exists to test never engaged | fixture dated `public.business_date()` |
| `money-movement` ×1 | offers `current_date + 1` as "a date in the future"; in the window that is the business today, and the guard correctly declines to refuse it | fixture dated `public.business_date() + 1` |
| `reconciliation-as-of` ×1 | the same expression, the same guard | same |
| `security-and-recovery` ×1 | a promise dated `current_date` read `broken` rather than `pending`, because the view now judges by the business date and the fixture still wrote the host's | fixture dated `public.business_date()` |
| `separation-of-duties` ×1 | a bank clearance with `current_date` as the value date, refused as preceding a deposit stamped with the business date | fixture dated `public.business_date()` |

Not one of them was an arithmetic error and not one was a product defect: in every case the rule
under test was working and the fixture was describing the wrong day. **No expected financial
value was lowered, no assertion removed, no tolerance introduced and nothing skipped.** The
assertions are the ones that were there; the dates the fixtures write are now the dates the
product writes.

Three more failures outside those five files were found by running the whole suite rather than the
named part of it, which is why the real count was never 11:

* `dashboard-attention` — *"counts a promise for today and not one for later"*. Its own helper
  counted `open_promise_on = current_date`, so before the migration the fixture and the helper
  were wrong together and the test passed. The real dashboard uses
  `businessToday(new Date(), branding.timezone)`, so during the window it would have counted
  **nothing** as due today. The product defect was real and the test was blind to it precisely
  because it shared the fault.
* `agency-settlement` — *"refuses a duplicate date, a future date and a second approval"*. The
  earlier count defaults to `business_date()`; the "future date" the test then offers is
  `current_date + 1`, which in the window is that same day, so the duplicate refusal fired
  instead of the future one. This one would have failed in the window with or without the
  migration.
* `capital-funding` — *"refuses evidence dated in the future"*. Found only by the full
  23-project chain inside the window, after the other eleven were closed. The guard in
  `record_capital_funding` was **already** correct — it has compared against
  `public.business_date()` since it was written, and was never one of the ten objects this
  migration touches. The fixture offered `current_date + 1` as its future date, which in the
  window is the business today, and the function rightly accepted it. All eleven evidence dates
  in that file are the `p_funded_on` argument of a business transaction or a `post_journal`
  entry date, so all eleven now read `public.business_date()`. Reproduced at 05:27 UTC as
  1 failed / 49 passed, then **50 of 50** in the same window, and **50 of 50** again at UTC.

### Where the suites stand

| Run | Clock | Result |
| --- | --- | --- |
| the five named files | window reproduced | **119 of 119**, from 14 failing |
| the five named files | plain UTC session | **119 of 119** |
| `npm run test:db`, all 23 projects | plain UTC session | **2,920 of 2,920, 0 failures** |
| `npm run test:db`, all 23 projects | window reproduced | **2,920 of 2,920, 0 failures — all 23 projects** |

The UTC total is 2,920 against the 2,885 recorded in §9 before this work: the 35 added are the
new boundary suite, and no existing test was removed to make room for them.

**How the in-window total was earned, since it is the claim that matters.** `npm run test:db`
joins its 23 projects with `&&`, so the first in-window run stopped dead at project 13 on the
`capital-funding` failure: it proved 2,722 of 2,723 across thirteen projects and said *nothing
whatever* about the other ten. A chain that reports one failure and hides nine results is not
evidence, so the window run was redone project by project, each one executed whether or not an
earlier one failed. All 23 then ran, and all 23 passed.

**The two totals are the same number.** 2,920 of 2,920 at UTC, where the session date and the
business date agree, and 2,920 of 2,920 with the business date a day ahead of the session's.
That equality is the whole point: it says the suite's result no longer depends on what hour it
is run at, which is the property the defect took away and this work gives back.

### The regression coverage, and proof that it would have caught this

`tests/db/business-date-boundary.test.ts`, 35 tests. It does not wait for an hour, move a clock,
or change the product's semantics. It asserts every behavioural claim **twice** — once where the
session date and the business date agree, once where the business date is a day ahead — so a
correction that merely inverted the defect would fail the first half.

Putting the business date ahead of the session date needs a different lever at different hours,
and the suite picks whichever works, asserts that the condition it wanted actually holds before
testing anything on it, and fails loudly naming both dates if neither did. Nothing is skipped:

* **the session's own timezone**, which works from 21:00 to 12:00 UTC, and is the production
  condition exactly;
* **the configured business timezone**, which works from 10:00 to 24:00, and proves the stronger
  statement that these objects read `company_settings.timezone` rather than a hardcoded Kampala.

Every statement runs in a transaction that is rolled back, and one test exists only to check
that neither timezone is left changed behind it.

**The proof it is worth anything:** with the migration held out of the tree and the suite run at
05:17 UTC — hours outside the window — **15 of its 35 tests fail**, including every
"business a day ahead" claim and both static sweeps. With the migration in place it is 35 of 35,
at UTC and in the reproduced window alike. That is the property that was missing: the defect is
now detectable at any hour, by CI, without anybody being awake at midnight in Kampala.

### The live confirmation, inside the real window

The deterministic coverage above is what §3 asks for, and §3 also says to run a live wall-clock
verification where deterministic reproduction cannot adequately cover a particular defect. One
part of this defect sits in that position, and Claude 3 is the reason it is worth being careful
about. Its note says the pinned-clock trick *"cannot prove the constraint half of QA-D8"* —
correct, for the reason it gives: `app.business_now` is read inside `public.business_now()`, and a
constraint restating the timezone inline cannot see it. The lever used here is a different one,
the **session's** timezone set behind the business timezone, and it does exercise the
constraints. But a lever that moves the session's timezone is not the configuration production
runs in, and a reader is entitled to say so.

So everything was run again at the real boundary, with nothing set:

```
live:  utc 2026-12-08 21:12:49+00   session 2026-12-08   business 2026-12-09
       session TimeZone = Etc/UTC   business_timezone() = Africa/Kampala
ended: utc 2026-12-08 21:18:02+00   session 2026-12-08   business 2026-12-09
```

`TimeZone` is plain `Etc/UTC`, which is what production has. The two dates are a day apart
because the wall clock is inside 21:00–24:00 UTC — 00:12 on 9 December in Kampala — and for no
other reason. No role setting, no `app.business_now`, no `set time zone`. The second line is
there because a boundary run is worthless if the boundary moved underneath it: it did not.

| Suite, at the real boundary | Live | The same suite, by lever |
| --- | --- | --- |
| `business-date-boundary` | **35 of 35** | 35 of 35 |
| the five files §2 named | **119 of 119** | 119 of 119 |
| `dashboard-attention` | **9 of 9** | 9 of 9 |
| `capital-funding` | **50 of 50** | 50 of 50 |
| `agency-settlement` | **81 of 81** | 81 of 81 |
| **all 23 projects, every one run whether or not an earlier one failed** | **2,920 of 2,920, 0 failures** | 2,920 of 2,920 |

**The same number three times.** 2,920 where the session date and the business date agree, 2,920
with the business date put a day ahead by a lever, and 2,920 with the business date a day ahead
because it genuinely is. The first two were already the claim; the third is the one that cannot
be argued with, and it is the one that exercises the four `CHECK` constraints in the
configuration production actually runs.

What the live run adds, precisely: it says the lever was telling the truth. What it does not add
is any new coverage — it is the same 2,920 assertions. That is the point of reporting both.

### And the gates themselves, green inside the window — on CI, not locally

This is the claim §12b said could not be made and Claude 3 said was impossible. Its words:
*"A release cut in that window cannot get four green gates at all."* That was true when it was
written. The push recording the live run above happened at **21:18 UTC**, inside the window, so
run **48163749524** executed there rather than at a comfortable hour.

| Gate | Conclusion | Completed |
| --- | --- | --- |
| security release rehearsal (PostgreSQL 17, real Auth) | **success** | 21:23:27 UTC |
| checks, unit/integration, build | **success** | 21:24:04 UTC |
| **database (real PostgreSQL)** | **success** | **21:26:41 UTC** |
| **browser E2E (production build, fresh seed)** | **success** | **21:58:23 UTC** |

All four started at 21:18:5x and the last finished at 21:58:23. **Every gate began and ended
inside the window** — there was no part of this run that happened at a comfortable hour. The
browser gate is the long pole at 39 minutes and it is the one that could have crossed midnight
UTC; it did not come close, finishing just under two hours before it.

The `database` gate is the one that matters: it went red in this window **twice**, on two of
Claude 3's commits that changed documentation and nothing else. It is now green in the same
hours, and its own log says what clock it was reading when it passed:

```
ok    the business time zone is Africa/Kampala
      business_timezone() = Africa/Kampala, session TimeZone = Etc/UTC, business_date() = 2026-12-09
```

`session TimeZone = Etc/UTC`, `business_date() = 2026-12-09`, and the runner's own date
2026-12-08. The gate was inside the boundary, in production's configuration, reading the
business date a day ahead of its host — and it passed with no failures. That line is from the
gate's log, not from a local run, which is the whole point of quoting it.

**So the trap §12b warned about is closed, not sidestepped.** It warned that a late-enough run
would go green without anything being fixed. The answer is not an argument: the run was early
enough to be red under the old schema, and it was green.

### What the browser tests were doing with dates, and what is still outstanding

`security-recovery.write.spec.ts` computed its own `businessYesterday()` and
`businessTomorrow()` from `new Date().getUTCDate()`. Those are the three browser failures §12.6
attributed to the window. They, and three more UTC date fixtures found by sweeping the specs
(`loan-lifecycle.write`'s intended disbursement date, `agency-money.write`'s statement period,
and `agency.write`'s two free-date walks), now go through one helper, `businessDay(offset)` in
`tests/e2e/specs/fixtures.ts`, which asks the database. `reports.spec.ts` was already correct —
it computes the day in `Africa/Kampala` with `Intl` — and is untouched.

**Now demonstrated closed.** That paragraph previously said the browser gate had not yet been
run with the corrected specs and that the three `security-recovery` failures were therefore
explained but not demonstrated closed. Run **48163749524** was that run, and it was inside the
window: `dcaf7a9` carries `businessDay(offset)` in `tests/e2e/specs/fixtures.ts:476` and
`security-recovery.write.spec.ts` importing it on line 2, so the gate exercised the corrected
specs and not the old ones.

| | |
| --- | --- |
| Result | **1,562 passed, 194 skipped, 0 failed** |
| Started / finished | 21:18:56 → 21:58:23 UTC — wholly inside the window |
| `security-recovery.write.spec.ts` | **ran, every test passed**, 21:42:12–21:42:3x UTC — not among the 194 skipped |

The 194 skipped are the projects the production-build gate does not configure, chiefly
`document-storage`'s 23 tests with no `E2E_STORAGE_URL`; that gap is stated in §5 and is
unchanged by this run. The three failures §12.6 attributed to the window are gone, in the
window, with the clock that produced them.

---

## 12d. The same defect, found twice independently — and where the two findings differ

§5 asks for the candidate commit to be coordinated with Claude 3 for independent verification.
There is no session channel to Claude 3 open from here, so the coordination is through the
repository, which is the channel both tracks actually use. `origin/polytos-release-qa` carries
Claude 3's QA handover, and it contains the same defect, found a different way.

**It was found twice, from opposite directions, and the two sweeps agree.** Claude 3 found it by
accident: the `database` gate went red on `dbee677` and again on `7bd8a45`, two of its own
commits that changed documentation and nothing else, both started after 21:00 UTC. It then swept
every constraint, default, view, policy and function in the schema for `CURRENT_DATE`. This track
found it from the failing assertions and swept the same ground. The two object lists are the
same ground covered twice:

| Object | Claude 3 (QA-D8) | This track (§12c) |
| --- | --- | --- |
| the four `CHECK` constraints | found, named | found, corrected |
| `loan_recovery_register.promise_status` | found, named | found, corrected |
| `loan_recovery_status`, both follow-up filters | found, named | found, corrected |
| `guarantor_candidates`, `loan_guarantors_check_eligibility` | found, recorded as immaterial "so the sweep reads as complete rather than selective" | found, corrected anyway |
| `loan_recovery_actions.action_date` default | found, "dead weight rather than a defect" | found, corrected |
| `agency_transactions.transaction_date` default | found, same | found, corrected |

Ten objects, eleven expressions, from both directions. Neither sweep found an eleventh object,
and Claude 3 separately swept the TypeScript and found it clean — thirty call sites take
`businessToday()`, and the four that slice a UTC string build the date at noon UTC first, so they
cannot drift. **That bounds the defect to the schema**, which is a conclusion this track did not
have to reach a second time.

### Two places where the implementation departs from Claude 3's recommendation

Claude 3 wrote its recommendation with the care to label it *"recommendations I have read but not
run"*, because §6 of its order forbids it to apply a migration and an unmigrated `ALTER TABLE` is
wiped by the suite's own rebuild before the first test. Both departures are consequences of
actually running it.

**1. The constraints call `public.business_date()` rather than restating the timezone inline.**
Claude 3's note says the function *"cannot be called from a `CHECK` (it is not `IMMUTABLE`)"* and
proposes `check (action_date <= (now() at time zone 'Africa/Kampala')::date)`. PostgreSQL does
not in fact enforce volatility on a `CHECK` expression, and the migration applies and the
constraints behave; that is now demonstrated rather than argued, by four tests in
`tests/db/business-date-boundary.test.ts` that offer each constraint the business today and the
business tomorrow on both sides of the boundary.

Claude 3 also saw the cost of the inline form and said so plainly: *"the defect's shape survives
in miniature"* — an inline constraint still disagrees with `public.business_date()` under a
pinned clock, and a hardcoded `'Africa/Kampala'` makes `company_settings.timezone` a lie for the
four constraints that ignore it. Calling the function avoids both, and keeps one definition of
today in the schema, which is the property Claude 3 said the better fix should have.

**2. The constraint half is verified deterministically, which Claude 3 concluded it could not be.**
Its note says the pinned-clock trick *"cannot prove the constraint half of QA-D8"* — correct, for
the reason it gives: `app.business_now` is read inside `public.business_now()`, so a constraint
restating the timezone inline cannot see it. That conclusion is sound for the inline form and
does not hold for this one. And the lever this track uses is different anyway: setting the
**session's** timezone behind the business timezone moves `current_date` without touching
`business_date()`, needs no override, and works at any hour. So the three-hour window does not
have to be waited for. It is still being waited for, separately, because a deterministic
reproduction and a live one answer different questions.

**Claude 3's third finding stands and is not corrected here.** When the constraint did fire, the
officer was shown *"The loan does not satisfy the rules configured for it."* — SQLSTATE `23514`
mapped through `lib/db-errors.ts`. Claude 3 is right that this is *"the right instinct about
leaking row values and the wrong sentence for this case"*, and right that it is why nobody
reported the defect. It is not corrected in this change: the cause is gone, so the sentence no
longer appears for this reason, and rewriting the `23514` mapping would change what every other
check constraint in the schema says to every other user. That is a redesign, and the order
restricts this work to genuine integration and release-critical usability defects. It is recorded
here as a real finding with a known cause, not as a closed one.

### The defect, confirmed at the released baseline rather than only at the merged head

Every statement about this defect so far came from the merged tree. One run closes that gap, and
it was done to test a claim in the recovery procedure rather than to make a point: a database
built by applying migrations **1 to 236 in order** — the released baseline, nothing after it —
then `20261208060000` **and nothing else**.

| | |
| --- | --- |
| The 236 baseline applied | no error |
| The four constraints **as the released baseline defines them** | `action_date <= CURRENT_DATE`, `valued_on <= CURRENT_DATE`, `trading_since IS NULL OR trading_since <= CURRENT_DATE`, `employment_started_on IS NULL OR employment_started_on <= CURRENT_DATE` |
| Applying only `20261208060000` on top | exit 0, its verification block passed |
| The four afterwards | all four `<= business_date()` |
| Session-date expressions left in `public` | **none** |

Two things follow. The defect is in the **released** software, not something the integration
introduced — read out of a database built from the released migrations alone, which is as close
to production as anything here gets without contacting it. And the correction is **self-sufficient**:
it needs nothing else from the pending set, which is why `PRODUCTION-RELEASE-PLAN.md` §14.2a can
offer re-applying that one migration as the remedy after a recovery, instead of re-applying the
release.

It is still a statement about the baseline and not about production. The baseline is believed,
not read, and P1 is what settles that.

### What §5's other named verifications report on the candidate

Run on the candidate's tree, after a full rebuild from the 258 migrations:

| §5 asks for | Result |
| --- | --- |
| Financial reconciliation | **46 identities: 44 pass, 2 explained, 0 vacuous, 0 fail.** The two explained are composition differences named as such — expense GL accounts also carry benefit payouts and fine write-offs; income GL accounts also carry loan interest and penalties |
| Money arithmetic | **306 financial files scanned, no hazard.** All five engines reach only integer/BigInt money helpers; six exemptions each verified present; the scanner checked against a positive control |
| Security and recovery operations | **no unreviewed privileged exposure** |
| All database projects | **2,920 of 2,920 at UTC and 2,920 of 2,920 in the reproduced window** — see §12c |
| Both withdrawal fee modes | **12 of 12**, at UTC and in the window |
| Existing staff and financial record preservation | **28 of 28 financial figures identical** across the upgrade from 99 migrations to 258, with 33 new accounts all at zero and 3 new audit rows all configuration |
| Fresh installation and upgrade paths | **26 existing financial and identity tables verified**; debits and credits both 17,784,325; all balances and historical approvals preserved |
| Core Phase 10 acceptance | run on its own isolated stack — recorded in §9 |
| P7X acceptance | Claude 3's, by its order; this track does not duplicate it |

---

## 13. Final software readiness verdict

**THE SOFTWARE IS CERTIFIED.** All four gates are green on the release candidate `7db8b2d`,
run **47996216171**, and every verification the order names has been run on that tree and
reported with its exact coverage. Two items are carried forward as stated limits rather than
hidden, and neither is integration or verification work.

| | Required by §5 and §8 | State |
| --- | --- | --- |
| Typecheck, lint, formatting | **pass** | |
| Unit and integration tests | **pass** | |
| All database projects | **pass** — 23 projects, **2,920 of 2,920**, and the identical 2,920 inside the reproduced window | |
| Money arithmetic audit | **pass** — 306 financial files, no hazard | |
| Financial reconciliation | **pass** — 46 identities, 44 pass, 2 explained, 0 vacuous, 0 fail | |
| Security verification | **pass** — no unreviewed privileged exposure | |
| Production build | **pass** | |
| **Four GitHub Actions gates** | **all four green on `7db8b2d`** (run 47996216171, 05:41 UTC) **and all four green inside the 21:00–24:00 window** on `dcaf7a9` (run 48163749524, 21:18:55 → 21:58:23 UTC), whose shipping tree is byte-identical — browser 1,756 tests, 1,562 passed, 194 skipped, 0 failed in both | |
| Full browser regression | **pass**, and the first run of the corrected specs | |
| Core Phase 10 acceptance | **68 passed, 1 skipped, 0 failed** on the candidate; **69 of 69** where a container runtime existed | |
| `fresh-install` | **12 of 12**, on an installation of its own | |
| `opening-business` | **19 of 19**, on a bootstrap-only installation | |
| Both withdrawal fee modes | **12 of 12**, at UTC and in the window | |
| Guarantor eligibility and release | **pass**, inside the `db` project at both clocks | |
| Fresh installation and upgrade paths | **pass** — 26 financial and identity tables preserved, debits and credits both 17,784,325 | |
| Existing staff and financial record preservation | **pass** — 28 of 28 financial figures identical across 99 → 258 | |
| Twelve release-readiness conditions | **8 satisfied, 2 qualified, 2 not satisfied** — and none of the four open items is development work |
| **P7X acceptance** | **Claude 3's by §4 of the order.** Not duplicated here | |
| **Real document upload** | **not re-certified on this candidate** — no Docker daemon in this container, and the browser gate does not set `E2E_STORAGE_URL`, so its 23 tests are skipped there. Certified at an earlier commit where a container runtime existed. `20261208060000` contains no reference to storage, a bucket or an object | |

**What "certified" does and does not mean here.** It means every suite the order names has been
run on this tree and its result reported with the skips named.

It now also means the gates proved the 21:00–24:00 window, which §13 previously stated it did
**not** mean. §12b had warned in advance that a late-enough run goes green without anything
being fixed, so a 05:41 UTC pass was the weaker claim and was reported as such. That caveat is
discharged: run **48163749524** ran all four gates wholly inside the window and all four were
green, and the only differences between its tree `dcaf7a9` and the candidate `7db8b2d` are
documentation and three `work/` result files —

```
git diff --stat 7db8b2d..dcaf7a9 -- src supabase tests scripts package.json \
    package-lock.json next.config.ts playwright.config.ts vitest.config.ts .github
(no output)
```

— so `src`, `supabase`, `tests`, `scripts`, every config and the workflows themselves are
**byte-identical**. The in-window gates are therefore gates on the candidate's own code, not on
a near neighbour of it. §12b's record of the exposure stands as the history of how the claim was
earned; it is no longer the limit of it.

What certification still does **not** mean: that real document upload was re-certified on this
candidate (no container runtime here — §5 and the table above), that P7X was run here (it is
Claude 3's by §4), or that the Phase 7 branch was formally certified by Claude 2, which was
Claude 2's declaration to make and was never made.

---

## 14. Final deployment GO or NO-GO

**Software: GO. Deployment: NO-GO.** The order asks for these as separate questions, and this is
the first point at which they have different answers.

Deployment cannot be recommended, and the reasons are no longer about the software:

1. **There is no recovery point, and there never has been.** 30 live function bodies and 13
   views would be overwritten by migrations that redeploying does not reverse. This is condition
   12, it is the client's decision, and it is the one to press — it can be settled this week by
   reading §7 of the release plan and choosing a mechanism.
2. **The production database has never been read.** The 236 baseline is believed. The order
   itself says not to assume it. `PRODUCTION-PREFLIGHT.md` is written and tested where it can
   be, and **nothing in it has been executed**.
3. **One step of this release can fail on the client's data rather than on the schema.** The
   business-date migration drops and re-adds four `CHECK` constraints, and PostgreSQL validates
   a re-added constraint against every existing row. **P6** is the read-only count that settles
   it in advance; it has never been run against production because nothing has.

**What changed since this verdict was first written.** It said *"NOT YET CERTIFIED — and one
gate away"*, and the gate was the honest blocker. The gate is green; the clock defect that kept
reddening it is corrected, verified on both sides of the boundary, and confirmed to exist in the
*released* baseline rather than to have come from the integration; the manuals are reviewed and
issued; and the preflight now carries two checks it did not have, one of which is the likeliest
reason this release would stop. The gate is now green **inside the vulnerable window as well**,
on a tree whose shipping files are byte-identical to the candidate's — §13.

**One operational consequence, for whoever schedules the deployment.** Until today the release
had to avoid 21:00–24:00 UTC, because in those hours CI could not go green and therefore the
release could not be verified at the moment it was cut. That constraint is lifted: the window is
no longer a reason to delay or to pick an hour. The three NO-GO items below are about the
database and the client's decisions, and none of them is time-of-day sensitive.

So the NO-GO rests on three items, **two of which are decisions only the client can make**, and
the third is a command that cannot be run until the first of those decisions is given. None is a
defect in the integrated software.

**One thing is worth saying plainly to the client, because it is the only finding here that
changes how a release should be sequenced.** A recovery, if one is ever needed, restores the old
schema — and the old schema is the one with the defect. For three hours a day a recovered
database refuses every loan recovery action outright. `PRODUCTION-RELEASE-PLAN.md` §14.2a says
so, and gives the tested remedy: re-apply that one migration, which has been shown to work on a
236-only database and to be safe to apply twice.

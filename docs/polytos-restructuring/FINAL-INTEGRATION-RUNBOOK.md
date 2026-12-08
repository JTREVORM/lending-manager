# POLYTOS — Final Integration and Release Certification runbook

**Branch** `polytos-integration` · **Written** 7 December 2026 at `5646086` · **Status: not
started, and it must not be**

This is the prepared procedure for the fifteen steps of the client's *Final Integration and
Release Certification* order. It exists so that execution begins on the client's word rather
than after a day of planning.

---

## 0. The trigger, and why nothing has begun

The order conditions all fifteen steps on one sentence:

> *"Once I confirm that Phase 7 is fully certified and authorize its integration…"*

**That confirmation has not been given, and Phase 7 is not certified.** As of 7 December 2026,
`polytos-finance-agency` stands at **`3907cd1`** with CI run **47817023239**: three gates green,
the browser gate red with 3 failures of 1,427. `PHASE-7-INDEPENDENT-REVIEW.md` §13 shows all
three are transient screenshot captures in the test harness, after the assertions they follow
had passed — so no Phase 7 behaviour is in question — but **a red gate is a red gate, and
certification is Claude 2's to declare, not mine.**

So: **step 1 has not been started. Neither branch has been merged, and nothing below has been
executed.**

### What has to be true before step 1

| | Condition | How it is checked |
| --- | --- | --- |
| 1 | Claude 2 declares Phase 7 complete | Their handover on `polytos-finance-agency` |
| 2 | Four green gates on Track B's head | `gh api repos/jtrevorm/lending-manager/actions/runs?branch=polytos-finance-agency` |
| 3 | **The client confirms certification and authorizes integration** | The client's own words. Nothing substitutes for this |
| 4 | The integration head is green | `ed8b21d`, run 47821038349 — satisfied today |

---

## 1. Step 1 — the merge

Measured on 7 December against `3907cd1` by a disposable worktree that was created, measured
and removed, pushing nothing and modifying neither branch. **The numbers below are facts about
that measurement, not predictions**; re-measure if Track B has moved.

```bash
git -C /home/user/lending-manager fetch origin polytos-finance-agency
git checkout polytos-integration && git pull --ff-only
git merge --no-commit --no-ff origin/polytos-finance-agency
```

What that produced: **74 files added, 127 changed, and 10 of those left conflicted.**

**Do not commit the merge until §2 is finished and `npm run verify` passes.** A merge commit
that does not build is harder to reason about than an unfinished merge.

---

## 2. Step 2 — the ten conflicts, and the rule for each

The order says *"resolve conflicts while preserving both tracks"*. Six of the ten are union
conflicts where both tracks added to the same list; four are generated files that are not
merged at all but regenerated in §3.

| File | Hunks | What collided | Resolution |
| --- | --- | --- | --- |
| `package.json` | 1 | `test:db` project list. Track A added `membership-settings`; Track B added `payment-channels` and `agency-services` | **Union all three.** Dropping `membership-settings` would silently stop running Phase 8's database suite |
| `playwright.config.ts` | 1 | The responsive `testMatch`. Track A has `phase3-portal` and `phase4-lending`; Track B has `phase7-registries` | **Union.** `policy-update\|certification-responsive\|phase2-authorization\|phase3-portal\|phase4-lending\|phase5-capital\|phase6-agency\|phase7-registries`. Then check `fresh-install` is still the last project — the config throws at load if it is not |
| `scripts/lib/clean-slate.mjs` | 1 | Track B preserves four more tables (`cash_account_kinds`, `payment_channels`, `finance_low_balance_thresholds`, `payment_registry_revisions`); the comment beneath says "three settings singletons" where Track A's says "four" | **Keep Track B's four tables and Track A's fourth singleton.** The singleton count differs because Track A added the membership one. Resolving by taking a side drops a table from the clean slate, and the `clean-slate` database project is what catches it |
| `config/database-security-baseline.json` | 1 | Both tracks inserted entries at the same alphabetical position | **Union, in sorted order.** Track A: `set_monthly_repayment_convention`. Track B: `set_low_balance_threshold`, `set_payment_channel_active` |
| `tests/db/security.test.ts` | 4 | The same, in four separate lists | **Union each list.** Track A: `next_membership_policy_version`, `policy_terms_permit`, `set_monthly_repayment_convention`. Track B: `mirror_low_balance_settings`, five `payment_*` guards, `set_low_balance_threshold`, `set_payment_channel_active` |
| `app/(app)/savings/[savingsAccountId]/deposit/page.tsx` | 2 | Both tracks added a fifth element to the same `Promise.all` — Track A `getMembershipAvailability()`, Track B `getPaymentChannels()` | **Six elements, both kept.** Both are used further down each track's version of the page |
| **`app/(portal)/portal/page.tsx`** | 3 | **The only conflict needing judgement.** Track A restructured the portal in Phase 3 around `getPortalFeatures()`; Track B extended the Phase 6 shape with payment channels, a borrower's own payments and a loan position | **Track A's structure is the frame** — it is accepted, certified client-facing work — and Track B's additions are carried into it. **Two things must survive:** `getPortalBranding()` rather than `getCompanyBranding()` (Track B's fix for a query that was filtered to nothing on every portal load, because `company_settings` sits behind `settings:view`, which a borrower does not hold), and the loan *position* rather than a single balance figure. Verify afterwards with the `phase3-portal` and `phase4-lending` suites, which are the tests that know what the portal owes a borrower |
| `work/financial-reconciliation.json` | 5 | Generated | **Do not hand-merge. Regenerate** — §3 |
| `work/fixtures.json` | 5 | Generated per seed run | **Regenerate** |
| `work/policy-upgrade-financial-report.json` | 27 | Generated | **Regenerate** |

`tests/e2e/specs/evidence.ts` **auto-merged correctly** — Track B's `'phase-7'` phase and Track
A's `evidencePhase10()` both survive. Check it anyway, and add the hardening of
`PHASE-7-INDEPENDENT-REVIEW.md` §13.5 while you are in the file: it is the helper the three
remaining Track B failures die in, and it takes Phase 10's 55 captures too.

---

## 3. Step 3 — types and verification artefacts

```bash
npm run db:types            # types/database.types.ts, from the merged schema
npm run typecheck           # the first thing that will catch a half-merged type
npm run verify              # typecheck, lint, format, unit+integration, build
npm run certify:financial   # rewrites work/financial-reconciliation.json
npm run check:security      # the database security baseline, against the merged schema
```

**`check:security` is the one to watch.** It is what failed on Track B at `f0aa6f7` — eleven
entries present in the schema and absent from the reviewed baseline. After a merge that adds
Track B's functions to Track A's baseline, any entry lost in §2 shows up here. `--update` writes
the baseline; **do not run it to make the gate quiet.** Every entry it adds is a claim that a
human reviewed that function's security, and the classification and reason must be written.

---

## 4. Step 4 — the migration inventory and the upgrade paths

Measured on the trial merge: **257 migrations, no duplicate timestamps** (251 on the integration
branch plus six of Track B's: `20261204170000_payment_channel_registry`,
`…180000_dynamic_cash_and_collection_views`, `…190000_retired_channel_refuses_new_payments`,
`…200000_agency_service_registry`, `…210000_agency_provider_rename`,
`…220000_restore_bank_transfer_label`).

```bash
ls supabase/migrations | wc -l                       # expect 258 (257 before 20261208060000)
ls supabase/migrations | sed 's/_.*//' | sort | uniq -d   # expect no output
```

Three upgrade paths, each proven separately, because they are different questions:

| Path | What it proves | How |
| --- | --- | --- |
| **Empty → head** | A new installation migrates cleanly | `bash tests/e2e/harness/stack.sh up` on a fresh database, then the `fresh-install` project |
| **Production baseline → head** | The 22 pending migrations apply in order to a database that already holds data | `scripts/pg-local.sh` against a database migrated to the believed baseline, then forward. `PRODUCTION-RELEASE-PLAN.md` §0 counts them; the baseline is **believed, not read** — production has never been contacted |
| **Accepted checkpoint → head** | Nothing merged breaks a database already running the accepted build | Migrate to `4bc1570`'s inventory, then forward |

With Track B's six, the production-pending count becomes **21**, not 15. Update
`PRODUCTION-RELEASE-PLAN.md` §0 when the merge lands: that number is quoted in the release
procedure and a stale one would understate the recovery exposure.

---

## 5. Step 5 — F9-02 and F9-03

Both were deferred by the client's own instruction because they sit on the provider-category
interface. The replacement wording is already written, in `PHASE-9-AUDIT.md` §4; it needs
applying to the merged screens and re-verifying in a browser at the three viewports. Nothing
needs re-deciding.

---

## 6. Step 6 — the dynamic Mobile Money category dashboard

The defect is `PHASE-7-INDEPENDENT-REVIEW.md` §6, confirmed by reading on both branches and
**already on the integration branch today**: an Owner may register a category in the Mobile
Money module; the provider is then listed correctly everywhere that reads `agency_module`, but
its own page at `/agency/money/<code>` returns 404 because `getAgencyMoneyDashboard` is filtered
to `categories: ['mobile_money']`. **An operator can configure something the application then
refuses to show them.**

It was deliberately not corrected before now: §3 of the earlier order authorized investigation
only, and the fix sits in exactly the code Phase 7 rewrites. After the merge it is in scope.

**Verify, do not assume.** The acceptance scenario is written: **P7X-25** in
`ACCEPTANCE-TEST-MATRIX.md` §7. It registers a category in the Mobile Money module, registers a
provider under it, and opens that provider's own page — which must render its float and lines,
not a 404.

---

## 7. Step 7 — the 69 Phase 10 scenarios, against the final build

Not run by CI: the suite is guarded, deliberately, so that a run against a seeded database
cannot pretend to be a run against an empty one.

```bash
bash tests/e2e/harness/stack.sh down
rm -f .e2e/state/phase10-*.json
E2E_OPENING_BUSINESS=1 E2E_PG_DB=lending_phase10_e2e bash tests/e2e/harness/stack.sh up
source <(E2E_OPENING_BUSINESS=1 E2E_PG_DB=lending_phase10_e2e bash tests/e2e/harness/stack.sh env)
E2E_PHASE_10=1 npx playwright test --project=phase-10 --reporter=line
```

Preliminary result to beat: **68 passed, 1 skipped, 0 failed.** The skip is C-04, which needs
the object-storage stack; with `E2E_STORAGE=1` it can be made to run, and on the final build it
should be.

**Expect A-16 and the member-loan product step to matter.** `ML` ships inactive; if Phase 7
changes product configuration, A-16 is the test that will say so first.

---

## 8. Step 8 — the 25 P7X scenarios

`ACCEPTANCE-TEST-MATRIX.md` §7 specifies all 25; `tests/e2e/specs/phase7-acceptance-fixtures.ts`
holds their data, importing nothing from the application so that it could not drift into being
an implementation. They now need writing against the real interfaces.

**This is the largest single piece of work in the order** — 25 browser scenarios against
interfaces nobody has driven from a test before. The 69 Phase 10 scenarios took thirteen full
runs to settle, and seven of their ten corrections were corrections to the tests rather than
the application. Budget accordingly, and expect the same ratio: most of what fails will be the
test misunderstanding a refusal.

Two of the 25 are worth doing first, because they are the ones that would change the release
decision: **P7X-25** (§6 above) and **P7X-17**, which reconciles the agency position — float,
payable, commission income and the till — the way Scenario G reconciles lending.

---

## 9. Step 9 — the three isolated projects

Each needs its own stack and its own database, and each must be run in a shell with the harness
variables unset:

```bash
E2E_STORAGE=1 …          # document-storage — 22 tests. Needs dockerd running
E2E_OPENING_BUSINESS=1 … # opening-business — 19 tests
…                        # fresh-install — 11 tests, and it must stay the last project
```

**`dockerd` is not running when a container starts.** Start it before the storage project, or
the suite reports `docker unavailable` and skips, which is not a pass.

---

## 10. Step 10 — financial reconciliation and security verification

```bash
npm run certify:financial   # 41 identities; every difference must be nought
npm run check:security      # the reviewed baseline, against the merged schema
npm run audit:money         # the arithmetic audit the first CI gate runs
```

Scenario G is the browser half of the same question and runs in §7. **Both halves are required**:
G proves the figures a person can see agree with the records; `certify:financial` proves the
records agree with themselves.

---

## 11. Steps 11 and 12 — the manuals and the PDFs

| | Work | Depends on |
| --- | --- | --- |
| 11 | The Agency and Mobile Money chapters of D1, D2, D3, and Sheet 6 of D7 | The merged screens existing |
| 11 | **K-70 to K-84** — fifteen held captures | The same |
| 11 | **K-28, K-30, K-31, K-22, K-33** — five recaptures, each showing a payment-method list F17 makes configurable | The same |
| 12 | Nine PDFs, generated in the order `manuals/README.md` sets out, each stamped with its date and commit | 11, and the client's approval of the wording |

The numbering hazard is recorded in `CLIENT-DOCUMENTATION-PLAN.md` §9.2 and is worth repeating
here: **the held range is K-70 to K-84, not K-47 to K-61.** The earlier range collided with
seven delivered captures, and capturing against it would overwrite approved client images.

---

## 12. Step 13 — the four CI gates

One push, then wait. On the measurements of the last week: checks ≈ 5 min, security rehearsal
≈ 4 min, database ≈ 7 min, browser E2E **≈ 33–49 min**. The browser gate is the long pole and
it is cancelled by any later push to the same branch.

**Hold documentation commits locally until the gate in flight reports.** This was got wrong once
in this project — a documentation push cancelled a browser gate at about forty minutes — and the
client's order names it twice.

---

## 13. Steps 14 and 15 — the checklist and the recommendation

Every one of the twelve conditions in `RELEASE-READINESS-CHECKLIST.md` is reassessed **against
the final release commit**, not against this branch's history. A gate green on a different SHA
says nothing about the release, and condition 5 is written to refuse exactly that argument.

The recommendation is then whatever the evidence supports. It is not a formality, and a GO is
not the default: six of the twelve conditions are unsatisfiable until the work above is done,
and three more are qualified.

---

## 14. What this will take, honestly

| Step | Work | Rough cost |
| --- | --- | --- |
| 1–2 | Merge and ten conflicts | 1–2 h, most of it the portal page |
| 3–4 | Types, artefacts, migration paths | 1–2 h |
| 5–6 | F9-02, F9-03, the Mobile Money dashboard | 1–2 h |
| 7 | 69 Phase 10 scenarios against the merged build | 1 h per clean run; **several hours** if the merge moves interfaces they touch |
| 8 | **25 P7X scenarios** | **The large one.** Most of a working session, and more if the interfaces surprise us |
| 9–10 | Isolated projects and reconciliation | 1–2 h |
| 11–12 | Agency chapters, 20 screenshots, nine PDFs | 3–5 h |
| 13 | CI, at ~50 min a run, two or three runs | 2–3 h elapsed |
| 14–15 | Reassessment and recommendation | 1 h |

**The honest total is on the order of twenty hours of work, and the deadline is Wednesday
morning.** Phase 7 is not certified yet, so none of it has started. If certification comes
today, Wednesday morning is reachable but tight, and the risk is concentrated in step 8. If it
comes on Tuesday, the choice is between a partial certification honestly labelled and a
demonstration of the verified core system — which is what `RELEASE-READINESS-CHECKLIST.md` §8
already recommends.

**Nothing in this runbook changes that recommendation. It is the plan for the work, not a claim
that the work will fit.**

---

## 15. What this runbook does not authorize

Unchanged by the new order, and stated so that no step above is read as covering them:

- No merge into `main`, no deployment, no contact with production, no production migration.
- Historical portfolio import, membership terms acceptance enhancements and customer photograph
  access changes remain **outside** this authorization.
- No new feature beyond what the fifteen steps name.
- Phase 7's integration itself waits on the client's confirmation, which is §0.

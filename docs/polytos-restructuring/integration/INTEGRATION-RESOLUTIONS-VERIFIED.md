# POLYTOS — Final integration: the resolutions, verified against a real build

**Branch** `polytos-integration` · **Written** 7 December 2026 · **Author** Claude 1 (final
application integration)

**Phase 7 is still not certified, and nothing has been merged into this branch.** This document
records conflict resolutions that were *prepared and executed on a disposable local trial
merge*, so that when the client authorizes the merge, step 1 and step 2 of
`FINAL-INTEGRATION-RUNBOOK.md` are a replay rather than a derivation.

Everything below was measured, not predicted.

---

## 1. What was built, and what it proves

| | |
| --- | --- |
| **Integration base** | `9c9bd366ef67f6116bf6d85ab76837c7007fce6b` — CI run **47832358241**, all four gates green (verified) |
| **Track B snapshot** | `3907cd1951eea1c942aa1d5f25d00064404de0ab` — unchanged since Track C tested it; its own CI run **47817023239** is **red** (browser gate) |
| **Trial merge** | local worktree `/home/user/polytos-trial`, branch `trial/p7-local-DO-NOT-PUSH`. **Never pushed.** Disposable |
| **Shape of the merge** | 192 files changed, 18,500 insertions, 1,513 deletions; **exactly 10 conflicts**, the same ten `FINAL-INTEGRATION-RUNBOOK.md` §2 names |

### 1.1 The trial merge passes the whole of `npm run verify`

| Gate | Result |
| --- | --- |
| `typecheck` | **pass** (after §3's fix; see §3 for the failure it starts with) |
| `lint` | **pass** |
| `format:check` | **pass** |
| `test:run` | **pass** — 107 files, **3,059 tests passed**, 6 skipped, 0 failed |
| `build` (production) | **pass** |
| `check:security` | **pass**, exit 0 — *"No unreviewed privileged exposure"*, against the **merged schema on a real migrated database** |
| `audit:money` | **pass** — 305 financial files, no hazard, scanner verified against its positive control |
| Migration inventory | **257 migrations, no duplicate timestamps**; all six of Track B's present — exactly the runbook §4 measurement |
| Empty → head | **pass** — fresh database migrated and seeded clean: 4 `payment_channels`, 6 `cash_account_kinds`, 7 `agency_provider_categories` |
| Playwright `setup` | **7/7** — every role signs in, borrower included |
| `phase3-portal` + `phase4-lending` | **22/22 passed** |

`phase3-portal` is the suite the runbook §2 names as the one that "knows what the portal owes a
borrower". **P3-14, P3-15 and P3-16 pass**, which is the evidence that the portal
authorization boundaries survived the portal-page resolution: membership-only data is not
reachable by a non-member, one customer cannot reach another's records, and a customer cannot
reach administrative routes.

**This is not a release certification.** It is a measurement of a disposable build, taken so
that the real merge is predictable. No production readiness is claimed and production was not
contacted.

---

## 2. The ten conflicts, as resolved

Resolved by `FINAL-INTEGRATION-RUNBOOK.md` §2's rule in every case. Two of the runbook's
*descriptions* needed correcting; none of its *rules* did.

| File | Resolution as executed |
| --- | --- |
| `package.json` | Union of all three `test:db` projects. Final list keeps Track A's `membership-settings` and adds Track B's `payment-channels` and `agency-services` — **22 projects**. Verified: the file parses |
| `playwright.config.ts` | Union of the responsive `testMatch`: `policy-update\|certification-responsive\|phase2-authorization\|phase3-portal\|phase4-lending\|phase5-capital\|phase6-agency\|phase7-registries`. **Verified `fresh-install` is still the last project** (the config throws at load otherwise) |
| `scripts/lib/clean-slate.mjs` | Track B's four preserved tables (`cash_account_kinds`, `payment_channels`, `finance_low_balance_thresholds`, `payment_registry_revisions`) **and** Track A's singleton count — the comment reads *"The four settings singletons"*, because Track A added `membership_settings` below it. Verified: the module parses and all four singletons are present |
| `config/database-security-baseline.json` | Union, sorted. **See §2.1 — the runbook undercounts this one.** Result: **204 function entries**, keys sorted, every shared entry byte-unchanged. Validated by `check:security` against the merged schema |
| `tests/db/security.test.ts` | Union of each of the four lists, each inserted in sorted position. All 13 identifiers present. The one list that is not sorted (`loan_schedules`/`loan_payments`) **was already unsorted on both parents** — not introduced here |
| `app/(app)/savings/[savingsAccountId]/deposit/page.tsx` | Six elements in the `Promise.all`, both tracks' kept. Verified both imports survive and **both values are consumed downstream** (`availability` at the membership gate, `channels` by the deposit form). Prettier re-wrapped the destructure; the change is cosmetic |
| `app/(portal)/portal/page.tsx` | **See §2.2.** Track A's version, verbatim |
| `work/financial-reconciliation.json` | Not hand-merged. Took Track B's side so the tree is valid JSON. **MUST BE REGENERATED** — `npm run certify:financial` |
| `work/fixtures.json` | The same. **MUST BE REGENERATED** by a seed run |
| `work/policy-upgrade-financial-report.json` | The same. **MUST BE REGENERATED** |

### 2.1 The security baseline is wider than the runbook records

`FINAL-INTEGRATION-RUNBOOK.md` §2 describes this conflict as three entries — Track A's
`set_monthly_repayment_convention` against Track B's `set_low_balance_threshold` and
`set_payment_channel_active`. That is an accurate description of **the conflicted hunk**, and
it is not the size of the merge.

Measured by parsing both staged sides: **13 entries are Track A's alone and 12 are Track B's
alone.** Git conflicted only where both tracks happened to insert at the same alphabetical
position; the other 22 entries landed at non-overlapping positions and auto-merged. So "union
the hunk" is the right rule and resolving it still leaves 22 entries whose survival nobody
checked.

They were checked here, by set comparison: the merged file's key set is exactly
`ours ∪ theirs`, nothing missing, nothing extra, and no shared entry's value altered.

**A note for whoever edits this file next.** The two tracks disagree on a formatting
convention: Track A's side escapes non-ASCII (`—`), Track B's writes the literal em dash.
Both round-trip at `indent=2` with sorted keys. The resolution therefore **splices each
entry's own bytes** rather than regenerating the file, so neither side's convention is
rewritten and `format:check` stays green. Regenerating the whole file would produce a large
spurious diff.

### 2.2 The portal page: Track A's structure really is the whole frame

The runbook calls this "the only conflict needing judgement", and the judgement turned out to
be cleaner than expected: **git had already taken Track A's body.** Of the three conflicted
hunks — the imports, the data-loading block and the trailing section — the 215 lines between
them auto-merged to Track A's dashboard verbatim.

Track A's `/portal` is a **dashboard that summarises and links out**. Track B's is the older
monolithic Phase 6 page that renders everything inline. Pasting Track B's sections back onto
the dashboard would undo an accepted, certified client-facing restructure.

Nothing of Track B's is lost, because **Track A's restructure relocated every one of Track B's
panels to its own route**, which was verified by enumeration:

| Track B rendered on `/portal` | Now rendered by |
| --- | --- |
| `PortalSavingsPanel` | `app/(portal)/portal/savings/page.tsx` |
| `PortalClaimsPanel` | `app/(portal)/portal/benefits/page.tsx` |
| `PortalPaymentHistory` | `app/(portal)/portal/repayments/page.tsx` **and** `app/(portal)/portal/statements/page.tsx` |

The runbook's two "must survive" items both survive, and neither needed an edit here:

- **`getPortalBranding()` rather than `getCompanyBranding()`** — already correct in the
  auto-merged result at `components/layout/portal-shell.tsx`, `/portal/statements` and
  `/portal/repayments`. Track A's dashboard reads no branding at all, so taking its side drops
  nothing. Track B's fix for the query that was filtered to nothing on every portal load is
  intact.
- **The loan *position* rather than a single balance** — Track A's dashboard already shows the
  position: `totalOutstanding`, `currentDue`, `oldestUnpaidDueDate`, the missed-installment
  count and a `DelinquencyBadge`, all from `listClientDelinquency`.

Resolution: `git checkout --ours`. The result is byte-identical to Track A's version.

---

## 3. QA-D4 is four sites, not one

`QA-HANDOVER.md` §5 found `components/portal/portal-membership-panel.tsx` importing
`PAYMENT_METHOD_LABELS`, which Track B removes. **Confirmed exactly**, on the first typecheck of
the trial merge, with one error and no others:

```
components/portal/portal-membership-panel.tsx(6,10): error TS2724:
'"@/lib/domain/payment"' has no exported member named 'PAYMENT_METHOD_LABELS'.
```

Track C's enumeration — that this is the only file git does not report and the compiler does —
is correct.

**But the compiler is not the whole hazard.** `methodLabels` is an **optional** prop on both
`PortalPaymentHistory` and `PortalClaimsPanel`, documented as optional *because*
`paymentMethodLabel` falls back to the historical names. Track B passed it on its monolithic
page. Track A's restructure moved those renders to new pages, and the prop did not come with
them. So three further call sites **compile clean, pass typecheck, and silently regress F17** —
exactly the failure QA-D4's §5 warns against, where a newly registered channel shows a readable
*code* instead of the name the business gave it:

| Site | Before | Nature |
| --- | --- | --- |
| `components/portal/portal-membership-panel.tsx` | imports a removed symbol | **hard typecheck error** |
| `app/(portal)/portal/statements/page.tsx:144` | `<PortalPaymentHistory>` with no `methodLabels` | **silent** |
| `app/(portal)/portal/repayments/page.tsx:177` | `<PortalPaymentHistory>` with no `methodLabels` | **silent** |
| `app/(portal)/portal/benefits/page.tsx:142` | `<PortalClaimsPanel>` with no `methodLabels` | **silent** |

`QA-HANDOVER.md` §10 anticipated the shape of this ("Track B's channel labelling has to be
grafted into Track A's `/portal/statements`"). It is wider than the one page it names.

### 3.1 The resolution

Applied as `integration/qa-d4-f17-portal-graft.patch` in this directory — **5 files, 59
insertions**, a clean patch that applies to the post-merge tree.

- The panel takes `methodLabels?: PaymentMethodLabels` and renders
  `paymentMethodLabel(feeReceipt.paymentMethod, methodLabels)`. **Register first, historical
  names second, readable code last** — so a channel registered tomorrow reads as its own name
  and a receipt taken before the register existed still reads correctly. §8's requirement is
  preserved, and this is strictly better than the `PAYMENT_METHOD_LABELS[code]` it replaces,
  which rendered `undefined` for an unknown code.
- All four pages read the register and pass it down. **Not** `paymentMethodLabel(code)` with no
  labels, which is the quick fix Track C used in its trial merge and explicitly recommended
  against.

**The authorization boundary was checked before wiring a staff-side register into a borrower's
pages**, not assumed:

- `getPaymentChannels()` carries no capability guard and returns `[]` on error, so it cannot
  break a borrower's page.
- `payment_channel_register` is `security_invoker = true`, so it runs as the caller;
  `grant select … to authenticated` plus policy
  `payment_channels_select_signed_in … using (true)` means a borrower genuinely reads rows —
  the graft is not a silent no-op returning `[]`.
- The sensitive neighbours stay gated: `finance_low_balance_thresholds` behind `settings:view`,
  `payment_registry_revisions` behind `finance:settings`. Only the channel names, which appear
  on the face of the borrower's own receipt, are readable.

Verified by `phase3-portal` 22/22, P3-10 (statements and receipts) and P3-N (all nine portal
destinations open) included.

**Still owned by Track B, not corrected here:** QA-D1 (the Mobile Money module decided by a
code literal) and QA-D2 (no floor per float line). `app/(app)/agency/money/[providerCode]/page.tsx`
is still byte-identical on both branches. P7X-25 and P7X-05c are the acceptance tests for the
fix and already exist.

---

## 4. Track C's suite is ready to incorporate

Reviewed, not rewritten. Track C owns it.

| Claim | Verified |
| --- | --- |
| Touches no application file | **Yes** — `git diff ed8b21d..polytos-release-qa` is 42 files, `docs/` and `tests/` only |
| Exactly one new test file | **Yes** — `tests/e2e/specs/phase7-acceptance.write.spec.ts`, 2,674 lines |
| No Playwright project, no config change | **Yes** — `playwright.config.ts`, `package.json`, `vitest.config.mts` untouched |
| Imports nothing from Track B's helpers | **Yes** — only `./fixtures` and `./phase7-acceptance-fixtures`, the latter already on this branch |
| Inert unless `E2E_P7X=1` | **Yes** — `const P7X = process.env.E2E_P7X === '1'` with `test.skip` |
| **Compiles against the merged tree** | **Yes** — copied into the trial merge, `typecheck` clean |

That last line is the one that mattered and was not knowable before: the suite Track C wrote
against a trial merge of its own **compiles against this one**.

**CI wiring, when authorized.** It posts money, so it belongs with the other `*.write.spec.ts`
suites and not in the default browser gate. Give it its own job with `E2E_P7X=1`, its own
database and `--project=desktop`; budget ~5 minutes on one worker.

---

## 5. The certification harness: what actually blocks it

Two blockers were found in this container and one is now cleared.

### 5.1 PostgREST was missing — cleared

Not in the image, and every browser suite needs it. **The filename in `QA-HANDOVER.md` §9.1 is
not the asset's real name**; `…-linux-static-x86-64.tar.xz` 404s. The correct asset, which
`.github/workflows/ci.yml` already pins, is:

```
https://github.com/PostgREST/postgrest/releases/download/v12.2.3/postgrest-v12.2.3-linux-static-x64.tar.xz
sha256 9f71269e61ac3a940281e93ff415760f5957e430e475ba4c3889f3ede7d5527c
```

Installed to `.e2e/postgrest` in both worktrees and **checked against that digest**, so the
binary is the one the project has been running, not merely a version 12.2.3.

### 5.2 `dockerd` is not running — still open

The document-storage project needs it. Start it before that project or the suite reports
`docker unavailable` and **skips, which is not a pass**.

### 5.3 Isolation: what the harness parameterises, and what it does not

`stack.sh` takes `E2E_PG_DB`, `E2E_PG_PORT`, `E2E_POSTGREST_PORT`, `E2E_SHIM_PORT`,
`E2E_APP_PORT`, `E2E_STORAGE_PORT` and `E2E_RUN_DIR`. So isolated databases and
non-conflicting ports are available — with three constraints that are **not** parameterised:

1. **One postgres cluster per worktree.** `scripts/pg-local.sh` fixes
   `CLUSTER_DIR="${PROJECT_ROOT}/.pglocal"`. Two stacks in one worktree share one cluster and
   would race in `pg_ctl`. Within a worktree, isolate by **database on one cluster**, brought up
   one at a time; for genuinely concurrent stacks use **separate worktrees**, which gives each
   its own cluster and port.
2. **`E2E_RUN_DIR` must differ per concurrent stack.** It holds `stack-state.env`, the
   PostgREST config, the TLS cert and every pid file. Two stacks sharing it clobber each
   other's state, and `stack.sh down` would stop the wrong one.
3. **Real Auth is pinned to port 9999, in four places** — `real-auth-config.mjs` (twice),
   `stack.sh`, `real-auth-provision.mjs`, and `shim.mjs`, which compares
   `E2E_REAL_AUTH_URL` against the literal by **strict equality**. So **at most one real-Auth
   stack may run at a time, machine-wide.** It is opt-in via `E2E_REAL_AUTH_BINARY`, so only
   the security release rehearsal is affected — but that rehearsal cannot be run beside
   anything else that wants real Auth. Parameterising it means touching four files and is not
   work for the two days before delivery; **schedule around it instead.**

### 5.4 The concurrency ceiling is 2, not "as many as there are suites"

This container has **4 vCPU and 15 GB RAM**. One stack is postgres + PostgREST + the auth shim
+ a production Next server + Playwright workers. Two concurrent stacks fit. Beyond that the
browser suites get *slower* and start failing on timeouts that are not defects — which costs
more time than the serialisation saved, and risks a red gate that has to be re-triaged.

So: **two lanes, each in its own worktree**, and the long browser gate never shares a lane with
another browser suite.

### 5.5 Suggested allocation

One lane per worktree; every value distinct; no mutable database shared.

| | Lane A (`/home/user/polytos-trial`) | Lane B (a second worktree) |
| --- | --- | --- |
| `E2E_PG_PORT` | 5433 | 5443 |
| `E2E_POSTGREST_PORT` | 3001 | 3011 |
| `E2E_SHIM_PORT` | 8443 | 8453 |
| `E2E_APP_PORT` | 3000 | 3010 |
| `E2E_STORAGE_PORT` | 5000 | 5010 |
| `E2E_RUN_DIR` | `<lane>/.e2e` | `<lane>/.e2e` (distinct by worktree) |

Databases, one per suite, never shared and never reused across suites that write:
`lending_regression_e2e`, `lending_phase10_e2e`, `lending_p7x_e2e`,
`lending_storage_e2e`, `lending_opening_e2e`, `lending_fresh_e2e`, `lending_db_e2e`.

`fresh-install` must stay the **last** Playwright project, and `phase-10` keeps its own
database because its guard exists so that a run against a seeded database cannot pretend to be
a run against an empty one. Clear `.e2e/state/phase10-*.json` before it, and `.e2e/p7x-state.json`
before a whole P7X run.

---

## 6. What this does not do

- **Nothing was merged into `polytos-integration`.** The trial merge lives only in a local
  worktree on `trial/p7-local-DO-NOT-PUSH` and was never pushed.
- **No branch of another track was modified.** Track B and `polytos-release-qa` are untouched;
  Track C's spec was *copied* into the trial worktree to typecheck it, and committed nowhere.
- **No contact with production**, no production migration, no merge to `main`, no deployment.
- **No new feature**, and no change to Phase 7's own surfaces: QA-D1 and QA-D2 remain Track B's.
- **The three generated artefacts in §2 are placeholders** and must be regenerated.
- **Phase 7 is not certified**, so `FINAL-INTEGRATION-RUNBOOK.md` §0 still holds and the
  release recommendation is unchanged.

---

## 7. Addendum, same day — both tracks moved, and the picture improved

Written after §1–§6. Both other tracks pushed while this was being measured, so everything
above was re-measured against their new heads rather than left describing a snapshot.

| | Was | Now |
| --- | --- | --- |
| Track B | `3907cd1` | **`5fbf740`** — eight new commits |
| Track C | `1db10e8` | **`21cea1d`** — two new commits |
| Integration | `9c9bd366` | `517064b` (this document) |

### 7.1 Track B has closed all three defects it owned

| | What Track B did | Verified in the merged tree |
| --- | --- | --- |
| **QA-D1** | `7cfbfe1` *"Decide Mobile Money membership by the module, not by a category's code"*, accepted in a browser by `d8524ac` | **Fixed at all four call sites.** `agency/money/page.tsx` resolves through `categoriesForModule(…, registry.rows)`; the provider page, its commission page and its statements page each take `getModuleCategoryCodes('mobile_money')`; the provider predicate is now `p.agencyModule === 'mobile_money'`. The surviving `'mobile_money'` literals are **module names**, not category codes — which is correct, and is exactly what `QA-HANDOVER.md` §5 recommended. Track B did **not** add the new code to a literal list, which is the trap that section warned about |
| **QA-D2** | `5fbf740` *"Let the Owner set a low-balance floor for one account"* | Present: `lib/data/finance.ts` +67, `lib/validation/payment-registry.ts` +16, and the `p7-w9-floor-set` evidence re-captured |
| **QA-D5** | the same change | **Fixed.** `agency/lines/page.tsx` now compares `agencyModule` at `:44` and `:184`, and carries a comment recording that `providerCategory === 'mobile_money'` *"was the same answer only while `mobile_money` was both a module and the single category in it"* |

`bf65c01` *"Fall back to a viewport screenshot when a full page will not render"* addresses the
harness defect that `PHASE-7-INDEPENDENT-REVIEW.md` §13 identified as the cause of the three
browser-gate failures at `3907cd1`. **Track B's CI on `5fbf740` was still in progress when this
was written**, so Phase 7's gate is not yet known to be green and **certification remains Track
B's to declare, and the client's to confirm.**

### 7.2 The ten resolutions are unchanged, and re-verified

Track B's eight commits touch **none** of the ten conflicted files, so §2's resolutions carry
over without a decision being re-made. Re-measured on `517064b` + `5fbf740`:

- **111 conflicts, not 10** — the ten code files from §2, plus **101 binary evidence PNGs**
  (48 phase-2, 18 phase-5, 35 phase-6) that both tracks re-captured. These are new, and they
  come from `bf65c01` changing the capture helper and Track B re-running its suites.
- **Resolved to Track B's re-captures**, because they were taken with the corrected helper and
  because the acceptance evidence is regenerated during final certification in any case.
- **No delivered client capture is in conflict.** Checked explicitly: nothing under `manuals/`
  and no `K-`numbered file appears in the conflict set. The 101 are all `evidence/phase-N/`.

**`npm run verify` passes on the re-measured merge, exit 0** — and the unit and integration
suites are now **108 files and 3,065 tests, all passing with nothing skipped**, where the same
suites on `3907cd1` were 3,059 passing with 6 skipped. Track B's new work enabled the skips.

The QA-D4 and F17 patch in this directory **applies cleanly to the new merge** and typecheck is
clean after it, so §3's correction is unaffected by Track B's movement.

### 7.3 Track C's suite still compiles, at its new head

`21cea1d` adds 153 lines to the suite and a second instance of the module defect (**QA-D5**,
above). The branch is **still `docs/` and `tests/` only** — no application file touched.

The spec at its new head is **2,827 lines and typechecks clean against the re-measured merge**.
That is the fact worth having: Track C's suite, written against a trial merge of its own, and
Track B's newest application code both compile together.

### 7.4 What this changes about the release decision, and what it does not

**Changed.** Of the five defects Track C recorded, **three are now fixed by their owner and one
by this branch**:

| | Owner | State |
| --- | --- | --- |
| QA-D1 | Track B | **fixed**, four call sites, verified by reading the merged tree |
| QA-D2 | Track B | **fixed** |
| QA-D5 | Track B | **fixed** |
| QA-D4 | Claude 1 | **fixed**, four sites, verified by typecheck and `phase3-portal` 22/22 |
| QA-D3 | the client, then Track B | **open, and correctly so** — a per-service tariff is a schema plus counter change, recorded and not recommended before release |

**Not changed.** The release recommendation. `QA-RELEASE-REVIEW.md` §8's grounds 2, 4 and 5 are
untouched by any of this:

- **There is still no final release commit**, so nothing can be certified against one.
- **Production has still never been read.** "Production is at migration 236" remains an
  assumption and there is **no approved recovery point**. That alone forbids a Wednesday
  deployment whatever the test results say, and nothing in this document touches it.
- **No suite has yet run against a final integrated release.** Everything above is a disposable
  trial merge.
- **Phase 7 is not certified.** Its gate at `5fbf740` was in flight when this was written, and
  the declaration is Track B's and the client's, not this branch's.

So the honest statement is that the *integration* risk has fallen a long way — the merge is
measured, the conflicts are resolved and replayable, the defect that blocked it is fixed, the
acceptance suite compiles, and the harness blocker is cleared — while the *release* conditions
that were never about integration are exactly where `RELEASE-READINESS-CHECKLIST.md` left them.

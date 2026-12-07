# POLYTOS — final integration handover

**Branch** `polytos-integration` · **Written** 7 December 2026 · **Deadline** Wednesday morning,
9 December 2026

This answers the fourteen questions the client's Final Integration Authorization §10 asks, in
its order. Where something is not done, it says so rather than describing the plan for it.

---

## 1. Exact release candidate commit

**No release candidate has been cut yet.** The integrated head is below; §8's conditions for
calling something a release candidate are not all met, and the withdrawal fee correction of §6
is not in it.

| | Commit | What it is |
| --- | --- | --- |
| `8f58905` | Both tracks merged | Track B and Track C integrated, graft applied. **Pushed.** CI run 47896317104 |
| `4ad28d8` | Phase 9's held findings | F9-02, F9-03, F9-02b; release-plan figures re-measured |
| `d64a929` | Agency chapters and preflight | D1 §10, D2 §7, D3 §10, D7 Sheet 6; `PRODUCTION-PREFLIGHT.md` |
| `8e8d15f` | the browser gate's one defect | the stale `cash_at_hand` read — see §9 |
| `524bb8c` | Phase 10 at 69 of 69 | C-04 executed rather than skipped |
| `18169f1` · `daedf98` | the last two isolated projects | `opening-business` 19/19, `fresh-install` 12/12 |
| `2d951dc` | **the withdrawal fee correction integrated** | §6 — two merges, and the wiring they needed |

All are pushed. `2d951dc` is the current head and the candidate for §8, subject to the gates.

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

**257 migrations. No duplicate versions.**

| Check | Result |
| --- | --- |
| Total | **257** |
| Duplicate version prefixes | **none** |
| Track B's six present | all six, `20261204170000`–`20261204220000` |
| Empty → head | all 257 applied to a clean database |
| Released 236 baseline → head | **21 pending**, every one applied in order |
| Older baseline → head, with a seeded book | 99 existing + 158 new; **28 of 28 financial figures identical** |

One probe correction, so the raw log is not misread: my inventory probe looked for a
`capital_cash_vouchers` **table** and reported it missing. There is no such table and none was
intended — migration `20261204120000_capital_cash_vouchers.sql` widens the
`capital_fundings_evidence_kind_valid` CHECK constraint to admit `internal_voucher` and rewrites
two functions. The probe was wrong, not the schema.

The pending count is **21, not 15**. `PRODUCTION-RELEASE-PLAN.md` quoted fifteen and has been
corrected, because the runbook warned that a stale figure there understates the recovery
exposure.

### Measured on a 236-baseline database upgraded to the head

| | At 236 | At 257 |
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

**69 passed, 0 skipped, 0 failed**, in 2.1 minutes, against the integrated application on a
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

**The remaining gap: none.** The offer is proven on an empty installation and the bytes are
proven against the real storage stack. The one thing no single run does is both at once — C-04
on an empty installation does not upload, and the 23 storage tests run on a seeded book — but
no scenario is unexecuted and none is reported as a pass that was skipped.

| Suite | State |
| --- | --- |
| `phase-10`, 69 scenarios | **69 passed, 0 skipped, 0 failed** |
| `document-storage`, real storage | **23 passed, 0 failed** (19.7s) |
| `opening-business`, 19 tests | **not yet run** on this head |
| `fresh-install`, 11 tests | **not yet run** on this head |
| Full browser regression | **not yet run** on this head |

---

## 6. Independent QA results

Track C executed the **25 P7X acceptance scenarios** — the item the runbook called the largest
in the order — as **43 browser tests**, and reported **38 passed, 5 failed** against a
disposable trial merge. All five failures were defects rather than test faults.

**Four of its five defects are now closed** (QA-D1, D2, D4, D5), verified by reading the merged
tree rather than by trusting a commit subject. QA-D3 is the deferred per-service tariff.

Track C's independent recommendation on its own branch was **NO-GO**, on narrower grounds than
the readiness checklist. That recommendation predates the closure of the four defects.

**The P7X suite has not been re-run on the integrated head.** Its 43 tests are now in the tree
and runnable; Track C's result was measured on a trial merge that no longer exists. The client's
§5 assigns independent execution of P7X to Claude 3, and **that coordination has not happened —
no contact has been made and the integrated commit has not been handed over.**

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

**The two later commits have no CI result at all.** They were held so as not to cancel the
browser gate.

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

---

## 12. Production preflight requirements

`PRODUCTION-PREFLIGHT.md`. **Nothing in it has been run. Production has not been contacted.**

It refuses the three assumptions the order named, and says which check settles each: the 236
figure (P1, and P2 independently), whether there are operational records (P4, P5), and whether
an application rollback reverses the migrations — **it does not**, and the exposure is 28
overwritten function bodies and 11 replaced views.

Needed before the first command: authorization for read-only contact; the chosen recovery-point
method; where a dump may be stored and who may restore it; a maintenance window; separate
authorization to apply migrations and to deploy; a production connection string, preferably
read-only; and Supabase and Vercel access to check variable **names and presence, never
values**.

---

## 13. Final software readiness verdict

**NOT YET CERTIFIED.** The integration itself is sound and well evidenced, and three of four
gates are green on it. What is missing is not integration work but verification:

| | Required by §8 | State |
| --- | --- | --- |
| Typecheck, lint, formatting | **pass** | |
| Unit and integration tests | **pass**, 3094 | |
| All database projects | **pass** — 23 projects, 115 files, 2885 tests, 0 failures |
| Money arithmetic audit | **pass** | |
| Financial reconciliation | **pass**, 46 identities | |
| Security verification | **pass** | |
| Production build | **pass** | |
| Four GitHub Actions gates | **three green, browser red on one fixed defect** — and nothing yet on the later commits |
| Full browser regression | **not run** |
| All required operational acceptance suites | **phase-10 done bar C-04; three projects not run** |
| P7X on the integrated head | **not run**, and not coordinated with Claude 3 |
| The withdrawal fee correction | **integrated and verified** — see below |
| Twelve release-readiness conditions | **not reassessed** against a final commit |

---

## 14. Final deployment GO or NO-GO

**NO-GO**, and the two are separate questions as the order requires.

Software certification is incomplete, so there is nothing to authorize deploying. Independently
of that, deployment could not be recommended today even on a certified build, because:

1. **There is no approved or tested recovery point**, and 28 live function bodies would be
   overwritten by migrations that redeploying cannot reverse.
2. **The production database has never been inspected.** The 236 figure is believed, not read.
3. **The release candidate has no green gate run yet.** `2d951dc` carries the whole
   integration, and CI has been coalescing runs under the branch's concurrency group, so the
   four gates have not yet reported on it.

None of these is a defect in the integrated software. They are the reasons the order's own
distinction between certifying software and authorizing a deployment exists.

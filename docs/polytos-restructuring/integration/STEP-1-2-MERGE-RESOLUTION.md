# Step 1–2 — the Track B merge, as executed

**Branch** `polytos-integration` · **Executed** 7 December 2026 · **Authorized by** the client's
Final Integration Authorization

This records what was actually done, measured rather than predicted. The plan is
`FINAL-INTEGRATION-RUNBOOK.md`; this is the execution record for its §1 and §2.

---

## 0. The checkpoints, verified before anything was merged

Each was checked against GitHub rather than taken from the order.

| Track | Branch | Commit | CI run | Verified |
| --- | --- | --- | --- | --- |
| B | `polytos-finance-agency` | `3d0e2c8` | 47876804356 | head_sha matches, `conclusion: success` |
| Integration | `polytos-integration` | `b6cd2ec` | 47862695449 | head_sha matches, `conclusion: success` |
| C | `polytos-release-qa` | `21cea1d` | 47856146307 | head_sha matches, `conclusion: success` |

The runbook's §0 trigger — the client's confirmation and authorization — is satisfied by the
order. The condition it recorded as unmet (Track B's red browser gate at `3907cd1`) is no longer
the state of the branch: Track B moved to `3d0e2c8` and its four gates are green.

## 1. The merge, re-measured

The runbook measured `3907cd1`. Track B has moved, so the merge was re-measured:

```
git merge --no-commit --no-ff origin/polytos-finance-agency
```

| | Runbook, at `3907cd1` | Executed, at `3d0e2c8` |
| --- | --- | --- |
| Files added by Track B | 74 | **121** |
| Files modified | 127 | **235** |
| Conflicts | 10 | **111** — the same 10 code conflicts, plus 101 evidence captures |

The ten code conflicts are exactly the ten the runbook names. The 101 additional conflicts are
evidence screenshots, which the runbook did not measure because at `3907cd1` Track B had not yet
re-captured them; its `bdd818d` ("the evidence the full acceptance run re-captured") did.

## 2. The ten code conflicts

| File | Resolution | Verified by |
| --- | --- | --- |
| `package.json` | Union of all three `test:db` projects: Track A's `membership-settings`, Track B's `payment-channels` and `agency-services`. **22 projects**, `clean-slate` still last | Project list asserted to equal `A ∪ B`, no duplicates, JSON parses |
| `playwright.config.ts` | Union of the responsive `testMatch`: 8 specs, `phase3-portal` and `phase4-lending` from A, `phase7-registries` from B | Union asserted; `fresh-install` confirmed still the last project, which the config requires at load |
| `scripts/lib/clean-slate.mjs` | Track B's four preserved tables kept **and** Track A's singleton count | The four singletons were counted in the merged file (`company_settings`, `business_settings`, `finance_settings`, `membership_settings`) — Track A's "four" is correct post-merge, Track B's "three" was stale. `node --check` passes |
| `config/database-security-baseline.json` | Sorted union of all three entries | **Track A added 13, Track B added 12, union 25.** Merged section asserted equal to `A ∪ B`: nothing lost, nothing invented. 179 + 25 = 204 entries, still sorted |
| `tests/db/security.test.ts` | Union of each of the four lists, comments kept with their entries | All 11 contributed names present; each list asserted duplicate-free |
| `app/(app)/savings/.../deposit/page.tsx` | Six-element `Promise.all`, both kept | Both imports present, both values used downstream (`availability` at the activity gate, `channels` at the form) |
| `app/(portal)/portal/page.tsx` | **Track A's certified Phase 3 dashboard is the frame.** See §3 | Byte-identical to Track A's version, after the check in §3 |
| `work/financial-reconciliation.json` | Regenerated, not merged | `certify:financial` on the merged schema |
| `work/fixtures.json` | Regenerated | `verify-membership-upgrade.mjs` |
| `work/policy-upgrade-financial-report.json` | Regenerated | the same run |

## 3. The portal page, and why taking Track A's file loses nothing

This was the one conflict the runbook flagged as needing judgement, and the instruction was not
to overwrite either track. Track A's file was taken only after establishing where each of Track
B's additions lives in the merged tree:

Track A restructured the portal in Phase 3 into ten routes; Track B's branch has three. Track
B's `/portal` is the pre-Phase-3 "My account" long page. Every element of it has a home in Track
A's structure:

| Track B's landing page | Where it is in the merged tree |
| --- | --- |
| `PortalPaymentHistory` | `portal/repayments`, `portal/statements` |
| `PortalClaimsPanel` | `portal/benefits` |
| `PortalSavingsPanel` | `portal/savings` |
| Profile card, `PhoneValue`, `ClientStatusBadge` | `portal/profile` |
| `PortalLoanCard` (position + agreement) | `portal/loans`, as `PortalLoanPosition` + `PortalLoanFigures`, from the same two sources (`listClientDelinquency`, `listClientLoans`) and the same `contracts` map |
| `Construction` "what you will see here" notice | Superseded: the routes it promised exist |

The two things the runbook required to survive both do:

1. **`getPortalBranding()` rather than `getCompanyBranding()`.** Verified by search across the
   merged tree: `components/layout/portal-shell.tsx`, `portal/repayments` and `portal/statements`
   all call `getPortalBranding`. **No portal path calls `getCompanyBranding`** — every remaining
   caller is under `app/(app)` or `app/(auth)/login`, where the reader holds `settings:view`. The
   fix Track B made is present where a borrower actually loads it.
2. **The loan position rather than a single balance figure.** Track A's dashboard shows the
   position inline (outstanding, due now, missed count, oldest unpaid due date, delinquency
   state); `portal/loans` shows position *and* agreement.

`components/portal/portal-loan-card.tsx` becomes unreferenced — Track A's decomposition
supersedes it. It is left in place rather than deleted: deleting a component is not part of this
authorization, and lint does not object.

## 4. The 101 evidence captures

Derived artefacts, written by `tests/e2e/specs/evidence.ts` during the acceptance suites
(48 phase-2, 18 phase-5, 35 phase-6). Both tracks re-captured them in full runs, so the bytes
differ on every one.

Track B's were taken — the most recent full acceptance run, on the branch whose browser gate is
green. **They are provisional.** Neither track's captures depict the merged application, so all
101 are to be re-captured by the full browser regression, which the order requires anyway. Until
that run, no claim is made that they show the integrated build.

## 5. QA-D4 — the portal graft

`qa-d4-f17-portal-graft.patch` applied cleanly to the resolved tree. Before it, none of the four
portal render sites read the channel register; after it, all four do, and
`portal-membership-panel.tsx` takes the labels as a prop.

| Site | `getPaymentChannels` | dynamic labels |
| --- | --- | --- |
| `portal/benefits` | yes | yes |
| `portal/membership` | yes | yes |
| `portal/repayments` | yes | yes |
| `portal/statements` | yes | yes |
| `components/portal/portal-membership-panel.tsx` | via prop | yes |

## 6. What the merged tree measures

| Check | Result |
| --- | --- |
| Conflicts outstanding | 0 |
| `tsc --noEmit` | pass |
| `eslint .` | pass |
| `prettier --check .` | pass (the deposit page was re-wrapped after resolution) |
| `vitest --project unit --project integration` | **3059 passed, 6 skipped, 0 failed** (107 files) |
| Types vs merged schema (`tests/integration/migrations.test.ts`) | **28 passed** — every table, view and function created by the 257 migrations is declared |
| `check:security` | pass — "No unreviewed privileged exposure" |
| `audit:money` | pass — 305 financial files, no hazard |
| `certify:financial` | **46 identities: 44 pass, 2 explained, 0 vacuous, 0 fail** |
| Migration inventory | **257**, no duplicate versions, Track B's six present |
| Empty → head | all 257 applied to a clean database |
| Older baseline → head | **99 existing + 158 new**; 28 financial figures identical, 26 financial/identity tables preserved, debits = credits |

## 7. On `types/database.types.ts`

The order asks for regenerated types. The file is **hand-maintained**, by its own header: the
project is not linked to a Supabase project, and `tests/integration/migrations.test.ts` is the
drift check that holds it to the migrations. Raw generator output was produced against the merged
schema and then **discarded**, because committing it would have destroyed the documented file and
its commentary for no gain. The file auto-merged, and the drift test — which asserts every
created table, view and function appears in it — passes on the merged schema. That is the
verification the project defines.

# PRs #47 and #48: the version collision, and what each needs before it merges

Written while preparing the F1–F7 release, which adds migrations
`20261213000100`–`20261213000600`. Nothing in either pull request was merged,
changed or pushed to produce this; both were read at their current heads
(#47 at `9198ec6`, #48 at `0c53624`) and their migrations rehearsed locally.

---

## 1. The collision, proven

Both pull requests add a **different file at the same migration version**:

| PR | File it adds |
|---|---|
| #48 | `supabase/migrations/20261122000100_proposed_policy_decisions_draft.sql` |
| #47 | `supabase/migrations/20261122000100_stage_november_policy_decisions.sql` |

Version `20261122000100` is **already taken, and already applied in
production**:

* on `main`: `supabase/migrations/20261122000100_agency_threshold_manager_or_owner.sql`
* in production: `supabase_migrations.schema_migrations` holds
  `20261122000100` under the name `agency_threshold_manager_or_owner`.

`supabase db push` tracks a migration by its **version**, not its filename. A
version already in that table is considered done. So either file, merged as it
stands, would be recorded as applied the moment it reached production and
**silently skipped — permanently, with no error and nothing in any log**. The
policy decisions it carries would simply never be staged, and the only symptom
would be a database that does not hold what the repository says it holds.

The two pull requests also collide with **each other** on that same version, so
they cannot both merge as they stand regardless of production.

This is drift rather than anyone's mistake: both branches were last updated on
19 November 2026, and `20261122000100_agency_threshold_manager_or_owner.sql`
landed on `main` afterwards.

## 2. The correction

Renumber above everything the repository now holds. The highest version in the
repository is `20261213000600`, so the next free day is `20261214`:

| PR | From | To |
|---|---|---|
| #48 | `20261122000100_proposed_policy_decisions_draft.sql` | `20261214000100_proposed_policy_decisions_draft.sql` |
| #47 | `20261122000100_stage_november_policy_decisions.sql` | `20261214000200_stage_november_policy_decisions.sql` |
| #47 | `20261122000200_medical_partial_annual_cap.sql` | `20261214000300_medical_partial_annual_cap.sql` |
| #47 | `20261122000300_medical_partial_snapshot_math.sql` | `20261214000400_medical_partial_snapshot_math.sql` |

`20261122000200` and `20261122000300` are in fact still free, so #47's second
and third files would collide with nothing. They are moved anyway, to keep that
pull request's three migrations contiguous and in the order they must run.

**A rename is all that is needed.** Neither migration references its own version
string, writes to `schema_migrations`, or names the other's file; checked by
grep over both branches' migration bodies. Nothing inside the SQL has to change.

## 3. Whether they still apply after this release

Rehearsed, not assumed. The six release migrations were applied to a
reconstruction of the live schema (which matched production on all seven
fingerprints — see `POLYTOS-CONTROLLED-RELEASE-REPORT.md` §5), that database was
cloned, and each pull request's migrations were applied on top:

| Scenario | Result |
|---|---|
| A — #48's migration alone, after the six | applied |
| B — #47's three alone, after the six | all three applied |
| C — #48, then #47's three | all applied |
| D — #47's three, then #48 | all applied |

All four reached **identical** staged state:

```
membership_policy_versions 2.0 -> 500000 / amount / pro_rata_savings
repayment_frequencies monthly  -> clamp_to_month_end, is_active = false
```

So this release does not block either pull request, and neither ordering breaks
the other. The release migrations only ever *read* `membership_policy_versions`,
`repayment_frequencies` and `agency_service_providers` — a row-type declaration
and two lookups — and alter neither their schema nor their rows.

The data preconditions both rely on are satisfied on such a database: policy 2.0
exists as an undated, unapproved draft with the three fields still null, the
monthly cadence is `calendar_month` with a null anchor and inactive, and exactly
nine agency providers are registered.

## 4. The finding that matters more than the numbering

**#48's migration is functionally a subset of #47's first migration.** Both set
the same three fields on membership policy 2.0 and both set the monthly anchor
to `clamp_to_month_end` while leaving the cadence inactive. Scenario A and
scenario B above produce the same state by different routes; C and D prove that
whichever runs second finds the work already done and makes no further change.

#47 then goes further: a nine-provider readiness preflight that asserts each is
still on its provisional zero-rate baseline, a rollout manifest at
`config/policies/november-2026-agency-rollout.json`, and two further migrations
(970 lines) for the medical partial annual cap and its snapshot arithmetic, with
new tests.

Merging both would record the same governance decision twice. **This is a
decision for the business, not an engineering one**: the sensible reading is
that #47 supersedes #48 and #48 should be closed, but #47 is still marked DRAFT
in its own title, so it may not be ready. Either way, only one of the two
should carry the policy-2.0 staging.

They also conflict textually: both modify
`tests/db/policy-benefit-gates.test.ts`.

## 5. What #47 needs beyond the rename

* It modifies `scripts/verify-membership-upgrade.mjs`, which is a mandatory CI
  gate. That gate must be re-run after the rename, not merely after the merge.
* It modifies the exhaustive manifests `tests/db/schema.test.ts`,
  `tests/db/security.test.ts` and `types/database.types.ts`, which is correct for
  a migration adding objects — those three are the files this repository expects
  to move with any new database object.
* Its 11 added lines in `types/database.types.ts` are worth a second look
  against a known gap: three membership policy flags
  (`policy_medical_benefit_enabled`, `policy_condolence_benefit_enabled`,
  `policy_bereavement_benefit_enabled`) exist as view columns and are **missing**
  from the generated types on `main`. `tests/integration/data-select-columns.test.ts`,
  added in this release, has to read the migrations as well as the generated
  types because of it. If #47's additions close that gap, that test's fallback
  can be narrowed; if they do not, the gap is still open.

## 6. Recommended sequence

1. Land this release (F1–F7), whose six versions are clear of everything applied
   and of each other.
2. Decide between #47 and #48, and close the loser.
3. Rename the survivor's migrations as in §2, rebase it on the new `main`, and
   re-run the full mandatory CI suite including `verify-membership-upgrade.mjs`.
4. Re-run the production preflight before applying, so the pending count is
   read from the live ledger rather than from this document.

Nothing above requires a production change, and none of it is urgent for this
release. It is urgent before either pull request merges.

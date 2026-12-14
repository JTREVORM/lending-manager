# The controlled release of the loan-correction work: where it stands

**Branch** `claude/cool-newton-iehrad` · **Merge base** `origin/main` at `47e1122`
**Production project** `lbmgfummtfqivjrjdcbx` · **Dated** 13 December 2026,
**revised** 14 December 2026

This records the release preparation: the route-map defect, the sync with main,
the bundle budget, the mandatory checks, the money arithmetic findings, the
migration rehearsal against the live schema, the two pull requests' version
collision, and the recovery position.

**It stops short of applying the migrations and merging into main**, on one
requirement: no stored backup of the production database exists, because the
three backup secrets are not configured and cannot be set from here. The backup
pipeline itself is now verified end to end against live production data. Every
other requirement is met.

Nothing has been written to production. Nothing has been merged. No customer
record has been changed, no client identity merged, no historical transaction
posted, and the agreed-total tolerance is still zero.

---

## 1. The route-map generator (R1)

`scripts/generate-dedicated-pages.ts` deleted each generated page's *directory*
rather than the page. The dedicated routes nest — `agency/workspaces/banking`
holds `record` and `reports/transactions` — so it removed files it had already
listed and died part-way through, leaving 101 of 102 routes gone. Every loan
page then answered 500.

Fixed in `d4e7290`: the generator removes the files, then tries each directory
once, deepest first, and keeps any that still holds a route it did not write.

`scripts/build-submodule-map.ts` had a second defect behind it — it wrote a map
with 50 of 102 entries, because the nav items hand it hrefs that have already
been rewritten through the map, so it found no query strings to key on. A
`filterHref` that reverses the rewrite fixes it; the regenerated map matches the
committed one on all 102 paths, bases, flags, permissions and hrefs, and two
stale labels were corrected.

Three tests now stand behind both, in `tests/integration/submodule-map.test.ts`:
the generator is actually run into a temporary directory and its output compared
to the committed map; every href resolves back to its own path; and every entry
has a page on disk. The first was confirmed to fail when the defect is put back.

## 2. Main, and Codex's migration versions (R2)

`origin/main` has not moved: it is still `47e1122`, which is also the merge base.
This branch is 11 commits ahead and 0 behind, so there is nothing to synchronise.

**There is a version collision waiting in two open pull requests, and it is the
kind that fails silently.** PR 48 adds `20261122000100_proposed_policy_decisions_draft.sql`
and PR 47 adds `20261122000100_stage_november_policy_decisions.sql`. Version
`20261122000100` is **already applied in production**, under the name
`agency_threshold_manager_or_owner`. `supabase db push` tracks by version and not
by filename, so either file would be recorded as already applied and skipped —
in production, permanently, with no error. The two also collide with each other.

Both need renumbering above `20261213000600` before they are merged. This
release's six versions are clear of everything applied and of each other.

## 3. The bundle budget (R3)

Raised from 840 KB to 850 KB, and recorded as a raise rather than a fix, in the
appendix now in `docs/PERFORMANCE.md`. Measured on clean builds of each tree:
merge base 832 KB over 130 chunks, this branch 844 KB over 132. Twelve kilobytes
for seven fixes, no new dependency, and the largest single chunk unmoved at
71.4 KB against a 120 KB ceiling.

The gate had in fact been red for several commits and passing only against a
stale `.next`. That is why the per-page ceilings matter more than the total, and
those are unchanged: 220 KB of JavaScript, 24 KB of CSS, 336 KB over the wire
and 55 requests per page, all still green, with `/clients/new` added to the list
the ceilings are applied to. No significant performance regression.

## 4. The mandatory checks (R4)

| Gate | Result |
|---|---|
| `npm run typecheck` | pass |
| `npm run lint` | pass |
| `npm run format:check` | pass |
| `npm run test:run` | pass — 123 files, 3,338 tests |
| `npm run audit:money` | **FAIL — 10 findings** (§7) |
| Secret scan over full history | pass |
| `npm audit --omit=dev --audit-level=high` | pass — 0 vulnerabilities |
| `scripts/audit-gate.ts --scope full` | pass — no exceptions in use |
| `npm run build` | pass |
| No secret in the client bundle | pass |
| `tests/integration/bundle.test.ts` after the build | pass — 6 tests |
| `npm run db:local:setup` | pass |
| `npm run check:security` | pass — no unreviewed privileged exposure |
| `npm run test:db` | pass — all 24 projects, 101 files, 2,287 tests |
| `scripts/verify-membership-upgrade.mjs` | pass — 28 financial figures identical across the upgrade |
| `scripts/certify-financial-book.sh` | pass — 47 identities: 45 pass, 2 explained, 0 vacuous, 0 fail |
| Playwright, full suite | pass — 1,616 passed, 196 skipped, 0 failed, 47.7 min |

Fifteen of sixteen local gates pass. One fails, and it is a financial one, which
is why §7 is a question rather than a decision.

### The same gates on CI

Run `49183375326`, on `1d05d36`. **Conclusion: success. All four jobs green.**

| Job | Result |
|---|---|
| `checks, unit/integration, build` | **success** |
| `database (real PostgreSQL)` | **success** |
| `browser E2E (production build, fresh seed)` | **success** — 1,616 passed, 196 skipped |
| `security release rehearsal (PostgreSQL 17, real Auth)` | **success** |

Every step of the checks job ran, which had not happened before: while the money
audit failed, five steps behind it were skipped rather than run — the secret scan
over full history, the dependency audit, the production build, the
no-secret-in-client-bundle grep and the browser bundle assertions. All five now
have a CI result, and all five pass.

An earlier run, `49171397380` on `a2bf8f4`, is the record of the state before
that: three jobs green and the checks job failing on the money audit alone.

## 5. The migrations against the live schema (R5)

**Inventory.** Production holds 267 applied migrations, earliest `20261001000100`,
latest `20261211000100`. The repository holds 273 files. The difference is
exactly the six in this release. Nothing is applied in production that the
repository does not have — the divergence check printed nothing.

**The schema itself.** The repository's first 267 migrations were applied to an
empty PostgreSQL 17 database and the result fingerprinted against production,
as a count and an md5 of seven things:

| | Count | Digest |
|---|---|---|
| tables (with views) | 188 | `c039c14e5bcabb439da2a1d3be3dd137` |
| columns | 3,795 | `b763a5d283c2dd5d4a33989e5c9dcfd0` |
| functions | 514 | `d5e087e06e646246d0fb0892eca467e6` |
| policies | 152 | `a7c18c4c0469be60add38ae6d98285f3` |
| constraints | 1,557 | `c8f9b49355626b8e8a174d6339394b16` |
| indexes | 487 | `23fe473fd630308d2afdccb21d85a09b` |
| triggers | 382 | `b506ba77ad244f01bde243b2146cb565` |

**All seven matched production exactly.** So the rehearsal below ran against a
faithful copy of the live schema, not an approximation of it, and there is no
drift in either direction.

**The rehearsal.** The six were then applied to it, one at a time:

| Migration | Time |
|---|---|
| `20261213000100_a_carried_over_opening_record_cannot_be_reversed` | 24 ms |
| `20261213000200_an_application_cannot_become_un_completable` | 20 ms |
| `20261213000300_an_agreed_total_within_an_approved_tolerance` | 53 ms |
| `20261213000400_a_misstated_agreement_can_be_restated` | 65 ms |
| `20261213000500_an_existing_agreement_can_be_taken_on` | 40 ms |
| `20261213000600_one_borrower_one_record` | 43 ms |

245 ms in total. After them: 192 tables and views, 3,912 columns, 524 functions,
156 policies, 1,624 constraints, 499 indexes, 391 triggers.

A second run of the six refuses on four of them, each on an `add column` or a
`create table` that already exists. That is expected and harmless — `db push`
records a version and never offers it twice — but it means a partial apply must
not be retried by hand; each migration runs in its own transaction and rolls
back whole.

**The read-only production preflight** (run `49165998788`) passed all of P1-P9.
It had to be repaired first: P5's staff digest read `profiles.role`, a column
whose contents moved to `public.user_roles` several releases ago, so the whole
preflight died after P1-P4. Fixed, and every other query in P1-P9 was tried
against the live schema by hand before the run. What it reports:

* 267 applied, 6 pending, nothing in production missing from the repository.
* Nothing in flight: 0 active queries, 0 open transactions.
* 48 clients, 48 loans, 97 payments, 6 staff, 98 journal entries, 701 audit rows.
* `Africa/Kampala`, `UGX`, 1 branch, 6 loan products.
* **P8, the check most likely to stop a release: all four re-added date
  constraints read zero rows that would fail.** They will validate.
* P9: `utc_date` is 2026-12-13 and `business_date` is 2026-12-14, so this is
  inside the 21:00-24:00 UTC window. Not a reason to stop — the migration is
  what closes it — but a window where the two agree is preferable.
* Staff digest `888624f5db8fa87b52afdff7274045a1f8e34ff91e6952856e007a7d9ebd0437`,
  to be compared after any apply. No name and no id left the job.

## 6. Recovery readiness (R6) — still failing, but for one reason now

When this began there was no restorable backup of production and no
point-in-time recovery. The daily schedule was commented out on 2026-11-30 for
the duration of the manual deployment, with the workflow's own note that "the
recovery point is whatever was last taken by hand — and today that is nothing,
because the restore test has never passed." Its last three real runs, all
2026-11-29, were cancelled, failed and cancelled.

**The restore test has now passed, and finding out why it never had turned up
two defects in the backup itself.**

*The first.* A stored backup refused immediately:
`POLYTOS_BACKUP_PASSPHRASE`, `POLYTOS_BACKUP_REPO` and
`POLYTOS_BACKUP_REPO_TOKEN` are not configured, so a backup has nowhere durable
to go. A pipeline-only run — throwaway passphrase, nothing kept — got as far as
the restore and failed on one line:

```
sha256sum: payload/MANIFEST.json: No such file or directory
payload/MANIFEST.json: FAILED open or read
```

The member checksums are written from inside `backup/payload`, so each records
`./database.dump` and the like. The manifest's own checksum was appended
afterwards from one directory up, recording `payload/MANIFEST.json` — a path
that does not exist when the restore test verifies from inside the unpacked
payload. Five of six members verified clean; the dump was never the problem.
Fixed in `c931677`.

*The second, which the first was hiding.* With the path fixed the test passed
and reported `RESTORE VERIFIED` — above a line reading
`pg_restore: warning: errors ignored on restore: 246`. The 246 were
`role "authenticated" does not exist` and two like it, **171 of them RLS
policies**. `supabase db dump --role-only` emits `ALTER` and `GRANT` for the
platform's roles but never `CREATE`, because on Supabase they always exist; on
the bare PostgreSQL the test restores into they do not. So the restored database
held every figure and almost none of the rules about who may read them, and the
assertions could not tell, because they counted migrations, tables, auth tables
and functions and never counted policies — though the backup has been recording
`rls_policies=` in `row-counts.txt` all along.

Fixed in `a5a5d2c`: the restore target creates the four platform roles before
replaying `roles.sql`, and the gate now asserts the restored policy count
against the dumped one. Run `49167410345`:

```
migrations:    restored=267  dumped=267
public tables: restored=106  dumped=106
RLS policies:  restored=152  dumped=152
auth tables restored: 27
public functions restored: 514
RESTORE VERIFIED from the encrypted backup alone.
```

No errors ignored. The pipeline is proven end to end against live production
data: dump, Storage files, manifest, checksums, GPG on the runner, decrypt,
verify, restore.

**What is still failing.** Nothing is stored. Tried once more against the exact
release commit `1d05d36`, as run `49188879359`, so the refusal is on the record
for the state that would be deployed and not an earlier one. It failed in
seconds at the step that decides what the run is allowed to do:

```
Backup storage is not configured, so a backup would have nowhere durable to go.
Set POLYTOS_BACKUP_PASSPHRASE, POLYTOS_BACKUP_REPO and POLYTOS_BACKUP_REPO_TOKEN.
```

Until those three exist, 48 clients, 48 loans, 97 payments and 701 audit rows
have no copy anywhere. Setting them and dispatching once gives a real, verified
recovery point; the Supabase free plan provides neither automated backup nor
PITR, so this workflow is the whole of it. Repository secrets cannot be set from
this session.

## 7. The money audit (R4) — resolved

`npm run audit:money` reported ten findings, all in two of the six migrations,
and none of the ten computed an amount. They are now recorded as acknowledged
exceptions, one entry each with its reason, in the register in
`scripts/audit-financial-arithmetic.mjs`. That register is a reviewed-exception
list rather than a bypass: an entry clears a finding only while the offending
*line* still contains the recorded snippet, and a snippet that goes stale fails
the audit. Nothing was removed from it and no pattern was loosened.

Finding out whether the ten were safe turned up an eleventh the audit could
never have reported. The comment filter skipped any line beginning with `*`, on
the assumption that it was a JSDoc continuation; a multi-line SQL expression
continued onto its own multiplication operator looks exactly the same. So in

```sql
v_ceiling_interest := pg_catalog.round(
  p_principal::numeric * v_product.max_interest_rate_bps::numeric
    * v_ceiling_days::numeric / 300000::numeric
)::bigint;
```

the first line was read and the second skipped — a numeric cast and a
decimal-literal division, in the interest ceiling of all places. The filter now
tracks whether it is inside a `/* ... */` block. Measured across the whole
repository, four lines had been hidden by the old rule: three genuine prose
inside `/** ... */`, and that one. Confirmed by injecting
`1000::numeric * 0.15` as a star-continuation line and watching both halves get
reported, then removing it.

So the eleven entries are: in `20261213000500`, a count of months, the agreed
flat charge expressed as a rate, that rate per month, and the interest ceiling
on its two lines; in `20261213000600`, six pg_trgm similarity scores that only
order the duplicate candidates a counter is shown. The first two of the
`20261213000500` entries are word for word the ones the register already holds
against `20261209000400`, whose logic this migration restates — the register
keys on file path, so a restated file cannot inherit them.

The ceiling is the only amount among the eleven, and its casts are there
*because* it is one: a shilling principal times a basis-point rate times a day
count overflows a `bigint` well inside `MAX_UGX_AMOUNT`, and `numeric` is the
only exact type wide enough. There is one division, last, and the result is
rounded straight back to `bigint`. Integer arithmetic would be exact for
ordinary figures and would wrap at the top of the permitted range, and a ceiling
that wraps admits a price it should refuse.

Two things deliberately not done. `cast(0.45 as real)` would pass the gate's
regex unread; that is evading a control, not recording an exception. And the
interest ceiling was not rewritten in integer arithmetic, for the overflow
reason above.

The audit now reports: **321 financial files scanned, no hazard found; all five
engines reach only integer/BigInt money helpers; 23 acknowledged non-money
exemptions, each verified present; scanner verified against a positive
control.**

## 8. The pull-request collision (R2, revisited)

`origin/main` is still `47e1122` and still the merge base, so there remains
nothing to synchronise. The two open pull requests are a different matter, and
they are now investigated rather than merely flagged:
`POLYTOS-PR47-PR48-MIGRATION-COMPATIBILITY.md` holds the proof of the version
collision, the exact rename each file needs, a four-way rehearsal of both pull
requests' migrations on top of this release's six, and the finding that #48's
migration is functionally a subset of #47's first one. Neither was merged,
changed or pushed.

## 9. Where it stands

| Asked for | Status |
|---|---|
| Fix and test the route-map defect | done |
| Resolve the money arithmetic findings | done — §7 |
| Minor code, testing, security and performance defects | done — §7, §10 |
| Investigate the PR 47/48 collision, prepare corrections | done — §8 |
| Sync with main, verify against concurrent Codex work | done; main unmoved, both PRs rehearsed |
| Document the bundle raise, verify no regression | done |
| Backup and recovery preparation | pipeline verified; **nothing stored — needs three secrets** |
| Run all mandatory CI checks | **all pass** — CI run `49183375326`, all four jobs green |
| Final migration rehearsal | done — identical fingerprints, §5 |
| Apply the migrations, merge, deploy | **not done — no stored backup exists** |

The four live loans are uncorrected, the two duplicate client files unmerged, no
historical transaction posted, and the agreed-total tolerance still zero.

## 10. Three checks that had never actually run

Found while rehearsing the release machinery, and worth separating from the
release itself, because each was a check reporting success without performing
its work.

* **P4 counted `public.capital_contributions`**, which is not the name of
  anything — the capital register is `capital_fundings`. The loop printed
  "_no such relation_" and carried on, so the one table holding the owners'
  money was the one table the check never counted. P6 did the same with
  `agency_providers`, which is `agency_service_providers`.
* **P4's double-entry check was guarded by `to_regclass('public.unbalanced_entries')`.**
  No such view exists on production or in any migration, so the guard always
  failed and the section fell through to "does not exist" every time. The check
  that asks whether the book balances before anybody migrates it had never once
  been performed. `PRODUCTION-PREFLIGHT.md` noticed the same thing about its own
  copy on 8 December and corrected it; the workflow was left behind. It now runs
  that corrected query.
* **The stopping conditions only wrote `::error::`.** An annotation colours a
  line in the log; it does not fail a job, and that step runs without `-e`. A
  preflight that found the book out of balance, or a constraint that would
  abort, still reported success. There is now a verdict step that exits
  non-zero on either.

Read against the live catalogue before changing anything, and the answer the
dead check should have been giving all along: **98 journal entries, none
unbalanced, no entry without lines, debits and credits both 17,725,323.**
Production's book balances.

## 11. What is still required from the business

1. **The three backup secrets** — `POLYTOS_BACKUP_PASSPHRASE`,
   `POLYTOS_BACKUP_REPO`, `POLYTOS_BACKUP_REPO_TOKEN`. Setup instructions are in
   `POLYTOS-DISASTER-RECOVERY.md`; they were already correct and are unchanged.
   One dispatch after that produces a verified recovery point, and the release
   can proceed.
2. **Which of PR #47 and PR #48 to keep**, per §8. Not needed for this release.
3. **The funding question**, unchanged and still open: whether the four December
   payouts left a till this system tracks or came from pre-system float, worth
   roughly UGX 1.16m. Both paths are implemented and neither is applied.

**GO/NO-GO: NO-GO**, on the stored backup alone. Every other requirement is
met. The branch is otherwise ready to release.

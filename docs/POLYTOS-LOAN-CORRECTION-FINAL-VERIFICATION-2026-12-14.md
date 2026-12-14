# POLYTOS — loan correction release, final verification and GO/NO-GO, 2026-12-14

**Status: verified, awaiting your approval. Nothing has been merged, deployed
or applied to production, and no live customer record has been touched.** The
global agreed-total tolerance is **UGX 0** and was not changed.

No name, telephone number, date of birth, address or identification number
from any customer appears anywhere in this repository — not in the code, the
tests, the fixtures, the screenshots or this report. Every person and figure
in the evidence is invented.

| | |
|---|---|
| Branch | `claude/peaceful-ride-eue2ak` |
| Head | `e6b9602` |
| Baseline | `main` at `4ac7099` — already contained in this branch; nothing to merge |
| Production schema | `20261213000600`, identical to `main`; this release's migration is not applied |
| New migration | `20261214000100_a_withdrawn_record_is_not_the_live_one.sql` |

---

## 1. Verdict

**GO**, for the merge and for the deployment, on the four conditions in §8.

The release does two separable things, and both are now carried by evidence
rather than by argument:

1. **A withdrawn record is no longer counted as a live one.** The defect was
   measured before the fix (one borrower's outstanding read UGX 554,500
   against a real UGX 291,000; the collection sheet listed them twice; the
   carried-over UGX 30,000 was banked twice) and the nine reporting views,
   four application read paths and six screens that produced those figures
   are replaced and tested.
2. **The four corrections are the Owner's, through screens, with reasons.**
   Each goes through the existing authenticated RPC, keeps its idempotency
   and accounting controls, shows a before-and-after and a money preview,
   demands a reason, confirms, and writes an audit record — and is refused to
   a Manager and a Secretary at the database *and* at the door.

The one qualification worth stating plainly: **this release does not execute
the reconciliation.** It builds the instruments. The four customer records are
untouched, and §8 is what remains yours to decide.

---

## 2. What was asked for this round, and what came of it

| Asked | Outcome |
|---|---|
| Complete the full browser suite across desktop, tablet and mobile | Done. Desktop 925 passed / 60 skipped; tablet + mobile 706 passed / 30 skipped / 0 failed. One failure found and fixed (§4) |
| Investigate and fix the draft-loan editing error, in a separate commit with regression tests | Done, `fee17b5`. Root cause was not the schema the message pointed at (§3) |
| Synchronize with the latest main and coordinate migration compatibility with Codex's membership release | Done. `main` already contained; Codex's branch merges clean and both migration sets apply and pass together (§5) |
| Verify all four Owner-only workflows, reporting accuracy, financial integrity, RLS protection and authorization | Done (§6), with four new browser tests added where the UI half was missing |
| Run all mandatory GitHub CI checks | Done (§7) |
| Rehearse the new migration against the latest production schema | Done — the local substrate was proved byte-identical to production first (§5) |
| Automatically resolve minor defects and push verified changes | Three defects fixed and pushed: `8c81c83`, `94fb06e`, plus the draft fix in `fee17b5` |

---

## 3. The draft-loan editing refusal, and what it really was

The client named draft application recovery as one of their original
complaints, and the message — `Invalid input: expected string, received null`
— reads like a schema fault. It was not one.

A browser probe showed `new FormData(form)` submitting **no `clientId` entry
at all**. The seeded draft's borrower (`CL26012`) had since been
**blacklisted**; `loadLoanFormData` offered only clients with
`status = 'active'`; no option matched the field's `defaultValue`; the
`<select>` therefore sat at `selectedIndex === -1`, and a select with no
selected option submits nothing. Zod then received `null` for a required
string and said so, accurately, about the wrong thing.

Fixed in `fee17b5`:

- `loadLoanFormData({ includeClientId })` reads the draft's own borrower by id
  as well as the active list, and merges them in name order;
- the picker labels a borrower with their status first, so the reason they are
  flagged is visible rather than inferred;
- `createLoanSchema.clientId` and `.loanProductId` now say *"Choose the
  borrower."* and *"Choose the loan product."* instead of describing a type.

Three browser tests (`draft-recovery.write.spec.ts`) cover it: the draft opens
with its borrower chosen and labelled, it saves and the note persists, and the
borrower is unchanged by the save. **They fail against the pre-fix build and
pass against the post-fix one** — which is the only way to know a fix is the
fix. Two unit tests assert the named messages and that no issue matches
`/expected string, received/i`; one integration test covers the status label.

---

## 4. Defects found during this round, and fixed

**`[P7-R1]` asserted a rule the cash position does not follow** — `8c81c83`.
The test required a card for every **active** cash kind. The screen's rule,
documented at length in `components/finance/cash-position.tsx`, is: every kind
spendable at the counter keeps its card even at zero, plus any other kind that
is holding money — so a business running no agency services is not shown an
empty "Agency electronic float". For `in_transit` (active, not spendable,
zero) the two disagree. The test stayed green because most seeds leave that
kind holding something. **It fails on desktop too**, and on a branch that
touches no finance, cash, seed or harness file, so it is pre-existing and not
a viewport fault. The expectation now derives from the screen's own rule.

**Four workflows refused in the database were still reachable in the UI as far
as any test knew** — `94fb06e`. The database refuses a Manager each act. No
test asserted the other half. Three routes are now followed as a Manager and
as a Secretary/Treasurer and must land on `/no-access`, and the loan screen is
read for correction controls that should not be there.

**My own regression test corrupted the seed for every suite after it** —
`e6b9602`, found by GitHub CI and not by any local run. The new
`draft-recovery.write.spec.ts` set the seeded draft borrower's status itself
and put it back afterwards as `active` — but the seed makes that borrower
**blacklisted** on purpose, which is why the refusal was reachable at all. So
the file raced every spec that reads the same draft in a parallel worker, and
left the seed permanently wrong for each project that ran after it. CI showed
12 failures: the application workbench failed identically on desktop, tablet
and mobile because the borrower it needs to be flagged was no longer flagged,
and the desktop write chain failed behind a 60-second timeout of its own.

The condition is in the seed, so the file now reads it instead of creating it,
and states the precondition explicitly so it cannot go quietly vacuous if the
seed ever changes. Its only write is the draft's own notes, through the form
under test. Nothing in the product was wrong; the test was. This is also the
case for running the whole suite in one pass rather than a project at a time:
only the full run, in CI's order, exposed it.

**My own weak assertion, caught before it was trusted.** The "offered no way
in" test passed against a 404 — which offers nobody a correction link either.
It now asserts the loan screen returns 200 and is not "Page not found" before
asserting the absence. The 404 came from my restoring `fixtures.json` while
the stack still held the previous seed's ids: my own hygiene slip, not a
product defect, and the reason the stack was re-seeded before the spec was
trusted.

---

## 5. Migration compatibility and the production rehearsal

### Against `main`

`origin/main` is still `4ac7099` and is already an ancestor of this branch:
`git merge-base --is-ancestor origin/main HEAD` succeeds and `HEAD..origin/main`
is empty. There is nothing to merge.

### Against Codex's membership release

`origin/feature/membership-enrolment-redesign` (head `358d512`) merges into
this branch **clean, with no conflicts** — 41 files, including the only file
both branches touch, `types/database.types.ts`, which is additive on both
sides and merged on its own.

Its two migrations, `20261213051528_guard_reviewed_membership_enrolment` and
`20261213051529_guard_membership_fee_receipt_access`, both sort **before**
`20261214000100`, so the order is stable whichever merges first. They touch no
view, table or column this release touches.

On the merged tree, **276 migrations applied in order to an empty database**,
and then:

| On the combined schema | Result |
|---|---|
| Correction DB tests (3 files) | 63 passed |
| Membership DB tests (4 files) | 128 passed |
| `npm run check:security` | exit 0 — "No unreviewed privileged exposure" |

### Against the production schema

Production's head is `20261213000600`, identical to `main`. To make the
rehearsal mean something, the substrate was proved first: a local database
built from `main` alone was compared with live production on
`md5(pg_get_viewdef())` for all nine views this migration replaces —
**all nine identical**, `security_invoker=true` on both sides.

| Rehearsal, on that production-identical schema | Result |
|---|---|
| Apply `20261214000100` | **54 ms, one transaction** |
| Apply it a second time | Succeeds — `create or replace` throughout, idempotent |
| `security_invoker` after the replace | `true` on all nine views |
| `authenticated` / `service_role` SELECT grants | Survive the replace |

---

## 6. The four workflows, reporting, financial integrity, RLS and authorization

### The workflows, driven in a browser as the Owner

Twelve tests in `corrections.write.spec.ts`, all passing: the register screen
refuses figures that do not add up; a correction shows the record it replaces
beside the corrected figures; the withdrawal and the corrected agreement are
written **together**; the borrower then owes one debt and not two; the
portfolio report and the dashboard count it once; the merge worklist names
what two records share and asks which survives; a difference beyond the
tolerance stops the loan; the Owner approves it in two steps, with a reason,
and it is recorded.

### Reporting accuracy

`tests/db/a-withdrawn-record-is-not-the-live-one.test.ts` (11 tests) holds the
two rules apart deliberately: **a withdrawn record owes nothing** (excluded
from outstanding, arrears, the collection sheet and portfolio totals, whether
or not a successor exists) and **money is counted once** (a payment is
excluded from collection *totals* when its loan has been superseded).
`is_effective` on `payment_register` is deliberately unchanged: the receipt
happened.

### Financial integrity

`scripts/certify-financial-book.sh`: **47 identities, 45 pass, 2 explained,
0 vacuous, 0 fail.** Ledger debits equal credits (17,853,308 both sides);
savings sub-ledger equals GL 2100 (1,790,000); every reversal mirrors its
original leg for leg; no idempotency key used twice; every audit row names an
actor; business time zone `Africa/Kampala`.

`scripts/verify-membership-upgrade.mjs`: 99 existing migrations, a seeded
book, then 175 new ones — every one of 28 financial figures identical, and a
full financial fixed point on runs 2 and 3.

### RLS and authorization

| Claim | Where it is proved |
|---|---|
| A Manager may not withdraw a record, take one on, merge, or approve a difference | `loan-restatement-and-take-on.test.ts`, `client-merge.test.ts`, `agreed-total-tolerance.test.ts` — against the real RPCs |
| The approval columns refuse `service_role` **and the table owner** | `agreed-total-tolerance.test.ts` — "which is how a migration would do it" |
| The restatement and take-on registers are append-only to everyone | `loan-restatement-and-take-on.test.ts` |
| A hand-written borrower pointer is refused, to `service_role` and the table owner | `client-merge.test.ts` |
| Every new view reads as the caller, not the definer | `npm run check:security`, plus the migrations test that now requires `security_invoker` on any view a migration replaces |
| Each new page's own guard matches its route | `page-guards.test.ts` — `/loans/existing` → `loans:take_on`, `/clients/duplicates` → `clients:merge` |
| A Manager and a Secretary are refused all three screens at the door | `corrections.write.spec.ts`, added this round |

---

## 7. Checks

### Run here

| Check | Result |
|---|---|
| `npx tsc --noEmit` | clean |
| `npm run lint` | clean |
| `npm run format:check` | clean |
| `npm run test:run` | **125 files, 3,369 tests, all passed** |
| `npm run audit:money` | 322 files, no hazard; 23 acknowledged exemptions each verified |
| Secret scan over the full history | "No committed secrets found" |
| `npm audit --omit=dev --audit-level=high` | 0 vulnerabilities |
| `npx tsx scripts/audit-gate.ts --scope full` | PASS, no exceptions in use |
| `npm run build` | compiled, with the three new routes in the table |
| `npm run db:local:setup` | 274 migrations applied to an empty database |
| `npm run check:security` | "No unreviewed privileged exposure" |
| `npm run test:db` | see below |
| `node scripts/verify-membership-upgrade.mjs` | verified |
| `bash scripts/certify-financial-book.sh` | 47 identities, 0 fail |
| Browser — desktop, on the final tree | 933 passed, 60 skipped, 0 failed (25.8 min) |
| Browser — tablet + mobile | 706 passed, 30 skipped, 0 failed |

### GitHub CI

Run `49357643855`, on `e6b9602` — every mandatory job green:

| Job | Result |
|---|---|
| checks, unit/integration, build | success |
| database (real PostgreSQL) | success |
| browser E2E (production build, fresh seed) — desktop, tablet and mobile in one pass | success |
| security release rehearsal (PostgreSQL 17, real Auth) | success |

The run before it, on `8caeca7`, had the same three jobs green and the browser
job red on the seed corruption described in §4. That is the only browser
failure this release produced, and it is fixed.

The one gate that cannot run in this container is
`scripts/rehearse-security-release.mjs`, which asserts PostgreSQL 17; this
container has PostgreSQL 16 only and `apt.postgresql.org` is outside its
network allowlist. Rather than widen the network for it, GitHub's own run of
that job is the evidence — it is the same job the branch requires.

---

## 8. What is still yours to decide

1. **Approve the merge and the deployment.** The migration is not applied to
   production and the branch is not deployed.
2. **Confirm the funding treatment.** `opening_position` is proposed, and the
   form still asks. The answer depends on whether the historical payouts are
   already in the production cash balances — §6 of the reconciliation report.
   It was not assumed.
3. **Put the identification right before any merge.** `merge_client_records`
   refuses two files carrying different identification numbers, and a merged
   file cannot be edited afterwards.
4. **Record the UGX 15 rate authorisation at execution**, in the correction
   form's own field, with its justification. The global tolerance stays at
   **UGX 0**.

---

## 9. Commits in this round

| Commit | What |
|---|---|
| `fee17b5` | A draft can be recovered after its borrower stops being active |
| `8c81c83` | A till kind keeps its zero, an agency kind holding nothing does not |
| `94fb06e` | A Manager is not offered the four acts either |
| `7143bab` | The draft defect is fixed, and the book says so in 47 identities |
| `8caeca7` | The consolidated final verification, and a GO on four conditions |
| `e6b9602` | The draft-recovery test reads the seed instead of rewriting it |

Earlier in the release: `b6ede51` (the reconciliation report), `4c47ced` (the
migration, the four workflows and the screens that withdraw a record).

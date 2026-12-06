# POLYTOS — Final Operational Test Plan

For the **integrated** application: Track A `polytos-customer-lending` and Track B
`polytos-finance-agency` combined. Prepared 6 December 2026, from the requirements of every
completed phase.

---

## 1. How to read the status column

**Every integrated scenario below is marked `NOT VERIFIED`, and none may be marked otherwise
until the branches are actually combined and the scenario is actually run.** §6 of the work
order requires that, and it is the one rule in this document that matters more than its
contents.

| Mark | Means |
| --- | --- |
| `NOT VERIFIED` | Not run against an integrated build. The default, and the current value of every row. |
| `PER-TRACK` | Verified on one branch in isolation, with evidence on that branch. Useful, and **not** a substitute: it says nothing about the combined build. |
| `PASS` / `FAIL` | Only after a run against the integrated branch, with a log or screenshot named. |

Where a row says `PER-TRACK`, the evidence is named so a reader can see what *is* already
proven and stop re-proving it: per-track verification is the reason the integrated run should be
quick, not the reason to skip it.

---

## 2. Preconditions

1. Phase 7 complete on Track B, its gates green.
2. The merge performed per `INTEGRATION-CONFLICT-MATRIX.md` §3, on a branch off Track A.
3. `types/database.types.ts` regenerated and `tests/db/schema.test.ts` passing
   (`COMBINED-MIGRATION-PLAN.md` §8).
4. The two certification artefacts regenerated, not merged (C-9, C-10).
5. The combined 250 migrations applied from zero; `npm run test:db` green.
6. `tsc`, `eslint`, `prettier --check`, `npm run test:run`, `npm run audit:money`,
   `npm run check:security` green.
7. The upgrade-from-236 rehearsal re-run on the integrated branch
   (`COMBINED-MIGRATION-PLAN.md` §4).

A run that begins before precondition 5 is a debugging session, not an acceptance test.

---

## 3. The plan

### 3.1 Initial business setup

| # | Scenario | Status | Evidence if per-track |
| --- | --- | --- | --- |
| 1.1 | Empty installation: migrations applied, nothing seeded, only `bootstrap-owner.ts` run | `PER-TRACK` | `evidence/opening-business/opening-state.log` |
| 1.2 | Owner's first sign-in is forced to change the bootstrap password | `PER-TRACK` | `evidence/opening-business/01-…png` |
| 1.3 | Dashboard of a business with no book in it opens without error | `PER-TRACK` | `evidence/opening-business/02-…png` |
| 1.4 | Company settings saved; the trading name appears in the shell | `PER-TRACK` | `evidence/opening-business/03-…png` |
| 1.5 | Manager and Secretary/Treasurer created, each owing a password change | `PER-TRACK` | `evidence/opening-business/04-, 05-…png` |
| 1.6 | Membership Settings opens on the terms the business itself recorded, with every undecided decision offering "Not chosen yet" | `PER-TRACK` | `evidence/opening-business/06-…png` |
| 1.7 | Five sections saved; each writes a revision rather than editing terms in place | `PER-TRACK` | `evidence/opening-business/07-–10-…png` |
| 1.8 | The monthly repayment convention chosen once, and refused thereafter | `PER-TRACK` | `evidence/opening-business/09-…png`; `membership-fresh-install.write.spec.ts` |
| 1.9 | Membership becomes available; intake open per activity | `PER-TRACK` | `evidence/opening-business/11-, 12-…png` |
| 1.10 | **Agency and capital modules configured on the same fresh installation** | `NOT VERIFIED` | — Track B's; never exercised from an empty book |
| 1.11 | **The whole opening walked once, membership and agency together** | `NOT VERIFIED` | — the integrated version of 1.1–1.10 |

### 3.2 Staff permissions

| # | Scenario | Status |
| --- | --- | --- |
| 2.1 | The combined permission set resolves: 299 `role_permissions` rows, 4 roles | `NOT VERIFIED` |
| 2.2 | Secretary/Treasurer holds `member_loans:create` (D10) and not `loans:approve` | `PER-TRACK` |
| 2.3 | Manager holds `agency:provider_registration` and **not** `agency:providers` | `PER-TRACK` |
| 2.4 | Maker ≠ checker on every verification path, both tracks' included | `NOT VERIFIED` |
| 2.5 | Each role's navigation offers exactly what it may reach — membership *and* agency rails | `NOT VERIFIED` |
| 2.6 | A capability removed in the UI is still refused at the database | `PER-TRACK` |

### 3.3 Customer registration

| # | Scenario | Status |
| --- | --- | --- |
| 3.1 | Secretary registers a customer with a photo and an identity document | `PER-TRACK` |
| 3.2 | Online account created in the same act (`clients:manage_login`), and linked | `PER-TRACK` |
| 3.3 | Client number allocated in sequence | `PER-TRACK` |
| 3.4 | Duplicate phone refused with an explanation | `PER-TRACK` |
| 3.5 | Documents stored privately; retrievable only through a signed URL | `PER-TRACK` — `evidence/document-storage/` |
| 3.6 | A customer cannot read another customer's document, at any path | `PER-TRACK` — same |

### 3.4 Member registration

| # | Scenario | Status |
| --- | --- | --- |
| 4.1 | Enrolment takes the fee, witnesses the acceptance, opens the savings account | `PER-TRACK` |
| 4.2 | A witness who is also the recorder is refused | `PER-TRACK` |
| 4.3 | Activation refused without a posted fee | `PER-TRACK` |
| 4.4 | Activation refused without a verified acceptance of terms | `PER-TRACK` |
| 4.5 | Membership number allocated `MB…` | `PER-TRACK` |
| 4.6 | **An existing member after a terms change: still operating, governed by terms they have not accepted** | `NOT VERIFIED` — the client decision in `INTEGRATION-READINESS-REPORT.md` §5 |

### 3.5 Customer authentication

| # | Scenario | Status |
| --- | --- | --- |
| 5.1 | Customer signs in, is forced to change the temporary password | `PER-TRACK` |
| 5.2 | Customer reaches the portal and no staff route | `PER-TRACK` |
| 5.3 | Sign-in refused after 8 attempts in 5 minutes, per address **and** per identifier | `PER-TRACK` |
| 5.4 | A deactivated profile's live token lands on an explanation, not a redirect loop | `PER-TRACK` |
| 5.5 | **A customer's own photograph and identity document in the portal** | `NOT VERIFIED` — currently refused by design; see `INTEGRATION-READINESS-REPORT.md` §4.3 |

### 3.6 Ordinary lending

| # | Scenario | Status |
| --- | --- | --- |
| 6.1 | Counter prepares an application; typed values survive a refusal | `PER-TRACK` |
| 6.2 | Approval by a second officer; maker ≠ checker | `PER-TRACK` |
| 6.3 | Disbursement moves cash and posts `loan_disbursement` | `PER-TRACK` |
| 6.4 | Schedule generated; month-end, February and leap-year dates correct under the chosen convention | `PER-TRACK` |
| 6.5 | Repayment posts, allocates principal then interest, issues a receipt | `PER-TRACK` |
| 6.6 | Reversal reverses; nothing is deleted | `PER-TRACK` |
| 6.7 | Guarantor concentration ceiling enforced | `PER-TRACK` |
| 6.8 | **A loan disbursed from a cash account the agency module also draws on** | `NOT VERIFIED` — the first real cross-track money path |

### 3.7 Member lending

| # | Scenario | Status |
| --- | --- | --- |
| 7.1 | Eligibility assessed from qualifying months and the savings multiple | `PER-TRACK` |
| 7.2 | Counter prepares; approval needs `loans:approve` | `PER-TRACK` |
| 7.3 | Ineligibility explained in business terms, not as a refusal | `PER-TRACK` |
| 7.4 | An approved member loan keeps its rate and dates when settings change | `PER-TRACK` |
| 7.5 | Consecutive-months rule applied as the terms in force state it | `PER-TRACK` |
| 7.6 | **Member lending while the agency till is in use** | `NOT VERIFIED` |

### 3.8 Capital registration

| # | Scenario | Status |
| --- | --- | --- |
| 8.1 | Capital recorded, verified by a second officer | `PER-TRACK` (Track B) |
| 8.2 | Cash voucher classified and posted | `PER-TRACK` (Track B) |
| 8.3 | Register names its officers | `PER-TRACK` (Track B) |
| 8.4 | A borrowing's rate entered as a percentage, stored as basis points | `PER-TRACK` (Track B) |
| 8.5 | **Capital funding appears in the integrated trial balance** | `NOT VERIFIED` |

### 3.9 Agent Banking · 3.10 Mobile Money · 3.11 Dynamic providers

| # | Scenario | Status |
| --- | --- | --- |
| 9.1 | Agent-line transaction recorded, commission computed | `PER-TRACK` (Track B) |
| 9.2 | Float purchase, sale and transfer post correctly | `PER-TRACK` (Track B) |
| 9.3 | Cash banking and deposit clearance | `PER-TRACK` (Track B) |
| 9.4 | Shared-till concurrency holds | `PER-TRACK` (Track B) |
| 10.1 | Mobile Money transaction with a network reference | `PER-TRACK` |
| 10.2 | Low-balance thresholds per provider | `PER-TRACK` |
| 11.1 | A Manager registers a provider and no more (`agency:provider_registration`) | `PER-TRACK` (Track B) |
| 11.2 | A newly registered provider appears in the reports scoped to its category | `PER-TRACK` (Track B) |
| 11.3 | **F17: payment methods no longer hardcoded** | `NOT VERIFIED` — Phase 7, not started. 7 CHECK constraints and 23 modules; see `INTEGRATION-CONFLICT-MATRIX.md` §5 |
| 11.4 | **A dynamic provider usable for a membership fee and a savings deposit** | `NOT VERIFIED` — F17 reaches Track A's tables |

### 3.12 Savings · 3.13 Benefits

| # | Scenario | Status |
| --- | --- | --- |
| 12.1 | Deposit posts, qualifying months advance | `PER-TRACK` |
| 12.2 | Withdrawal while a member loan is outstanding follows the recorded rule | `PER-TRACK` |
| 12.3 | A month already saved is judged against the minimum in force that month | `PER-TRACK` |
| 13.1 | Medical claim opened, assessed under the terms it was made under | `PER-TRACK` |
| 13.2 | Death confirmations required as the terms state | `PER-TRACK` |
| 13.3 | Benefit payment posts and is reversible | `PER-TRACK` |
| 13.4 | A claim recorded in one month is still assessable in the next, after a settings change | `PER-TRACK` |

### 3.14 Statements and receipts

| # | Scenario | Status |
| --- | --- | --- |
| 14.1 | Customer statement in the portal; printable | `PER-TRACK` |
| 14.2 | Receipt issued for every money movement, numbered | `PER-TRACK` |
| 14.3 | **A statement spanning membership, savings, loan and agency activity** | `NOT VERIFIED` |

### 3.15 Financial reports · 3.16 Reconciliation

| # | Scenario | Status |
| --- | --- | --- |
| 15.1 | Trial balance balances | `PER-TRACK` |
| 15.2 | General ledger renders every `source_type` with a readable label | `PER-TRACK` |
| 15.3 | Collection report, overdue report, loan book | `PER-TRACK` |
| 15.4 | Agency reports scoped by provider category | `PER-TRACK` (Track B) |
| 15.5 | **Every report on the integrated book; membership and agency figures in one trial balance** | `NOT VERIFIED` |
| 16.1 | `npm run audit:money` clean | `NOT VERIFIED` on integrated |
| 16.2 | `scripts/certify-financial-reconciliation.mjs` clean — **regenerated, not merged** | `NOT VERIFIED` |
| 16.3 | `scripts/verify-policy-upgrade.mjs` clean — likewise | `NOT VERIFIED` |
| 16.4 | Cash at hand reconciles across both modules' movements | `NOT VERIFIED` |

### 3.17 Authorization boundaries

| # | Scenario | Status |
| --- | --- | --- |
| 17.1 | Each role refused each route it may not reach, with an explanation and not a 500 | `PER-TRACK` |
| 17.2 | RLS holds when the API is called directly, bypassing the UI | `PER-TRACK` |
| 17.3 | A customer cannot reach any staff route or any other customer's data | `PER-TRACK` |
| 17.4 | `npm run check:security` ledger clean | `NOT VERIFIED` on integrated |
| 17.5 | **The combined permission surface: no capability granted by the merge that neither track granted** | `NOT VERIFIED` — the merge's own risk |

### 3.18 Mobile usability

| # | Scenario | Status |
| --- | --- | --- |
| 18.1 | Every screen at 390×844 without horizontal scroll | `PER-TRACK` |
| 18.2 | Touch targets meet the minimum | `PER-TRACK` |
| 18.3 | The bottom bar reaches every destination, both rails' | `NOT VERIFIED` |
| 18.4 | Tablet at 768 and up: the table rendering, not the card rendering | `PER-TRACK` |
| 18.5 | **The integrated navigation on a phone: membership and the two agency modules** | `NOT VERIFIED` — C-1's resolution is exactly here |

---

## 4. The three isolated browser projects

These cannot run on the shared stack and must each be run on a stack of their own, on the
integrated branch:

```bash
bash tests/e2e/harness/stack.sh down
E2E_PG_DB=lending_fresh_e2e bash tests/e2e/harness/stack.sh up
npx playwright test --project=fresh-install
```

```bash
bash tests/e2e/harness/stack.sh down
E2E_STORAGE=1 E2E_PG_DB=lending_storage_e2e bash tests/e2e/harness/stack.sh up
source <(E2E_STORAGE=1 E2E_PG_DB=lending_storage_e2e bash tests/e2e/harness/stack.sh env)
npx playwright test --project=document-storage
```

```bash
bash tests/e2e/harness/stack.sh down
E2E_OPENING_BUSINESS=1 E2E_PG_DB=lending_opening_e2e bash tests/e2e/harness/stack.sh up
source <(E2E_OPENING_BUSINESS=1 E2E_PG_DB=lending_opening_e2e bash tests/e2e/harness/stack.sh env)
npx playwright test --project=opening-business
```

Each consumes its installation: `fresh-install` and `opening-business` answer the write-once
monthly convention, and `opening-business` additionally spends the bootstrapped Owner's
password change. **Every run needs a stack built from nothing.** On the ordinary stack all
three step aside, which is why a plain `npx playwright test` stays green.

---

## 5. Two hazards in how the suite is driven

Carried from `PHASE-8-HANDOVER.md` §15 because they cost real time and will cost it again:

1. **Do not run a seeding script beside a live regression.** `seed.mjs` writes
   `tests/e2e/harness/fixtures.json`, which every spec imports for its record IDs, and
   Playwright re-reads it per worker. `npm run certify:financial` reseeds. A seed landing
   mid-run changes the IDs under the suite and produces dozens of failures that are artefacts.
2. **Read `git status` after a diagnostic run.** Specs write screenshots whether or not a
   server is behind them, and the evidence directories are inside the repository. A diagnostic
   run can overwrite approved evidence; restore with `git checkout --`.

---

## 6. Sign-off

The plan is complete when every row reads `PASS` against a named log or screenshot on the
integrated branch. A row that still reads `PER-TRACK` has not been tested here; it has been
tested somewhere else, on something else.

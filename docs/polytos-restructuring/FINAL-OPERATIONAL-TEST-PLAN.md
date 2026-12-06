# POLYTOS — Final Operational Test Plan

For the **integrated** application: Track A `polytos-customer-lending` and Track B
`polytos-finance-agency` combined. Prepared 6 December 2026, from the requirements of every
completed phase, and updated the same day for the **preliminary** integration on
`polytos-integration` (Track A `23e084d` + Track B `e12e811`).

**§7 is the part to read if you are starting Phase 10.** It is the business lifecycle end to
end, in the order a real business lives it, so that Phase 10 can begin the moment final
integration and Phase 9 are done rather than spending its first day deciding what to test.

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

| | Precondition | State after preliminary integration |
| --- | --- | --- |
| 1 | **Phase 7 complete on Track B, its gates green** | **OUTSTANDING.** Phase 7 is in progress; `e12e811` delivers F16 and F17 is not started. This is the one precondition preliminary integration does not meet, and it is why every row below stays as it is |
| 2 | The merge performed per `INTEGRATION-CONFLICT-MATRIX.md` §4 | **done** — 13 conflicts, both implementations kept |
| 3 | Types verified against the combined schema; `tests/db/schema.test.ts` passing | **done** |
| 4 | The two certification artefacts regenerated, not merged | **done** |
| 5 | The combined **251** migrations applied from zero; `npm run test:db` green | **done** — 20 projects, 2,831 tests, 0 failures |
| 6 | `tsc`, `eslint`, `prettier --check`, `test:run`, `audit:money`, `check:security` green | **done** |
| 7 | The upgrade-from-236 rehearsal re-run on the integrated branch | **done** — `evidence/integration/combined-migrations.log` |
| 8 | The four GitHub Actions gates green on the integration branch | reported in `INTEGRATION-HANDOVER.md` |

A run that begins before precondition 5 is a debugging session, not an acceptance test. A run
that begins before precondition 1 is a **preliminary** verification and must be labelled as
one: it tests an application whose Phase 7 is half delivered.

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

---

## 7. The complete business lifecycle, for Phase 10

§3 is organised by subsystem, which is how a developer thinks. This section is organised the
way a business lives, which is how Phase 10's operational acceptance has to be run: one
continuous life of one installation, each stage leaving the state the next stage needs. **Run
it in order, on one database, as the five roles, without resetting between stages.** That is
the point — a plan that reseeds between stages tests the stages and not the business.

**Every row is `NOT VERIFIED` and must stay so until it is run on a finally integrated build.**
Nothing in §3's `PER-TRACK` evidence may be read across: a stage here is a *sequence*, and no
per-track suite has ever run the sequence.

**Who does what.** O = Owner/Administrator, M = Manager, S = Secretary/Treasurer,
C = ordinary client, R = registered member. Where two letters appear the stage needs two
different people, which is the control being tested, not a convenience.

### Stage 1 — The business opens (O)

| # | Step | Who | Status |
| --- | --- | --- | --- |
| L1.1 | Migrations applied to an empty database; `bootstrap-owner.ts` run once; it refuses a second time | O | `NOT VERIFIED` |
| L1.2 | Owner signs in, is forced to change the bootstrap password, and reaches a dashboard with no book in it | O | `NOT VERIFIED` |
| L1.3 | Company settings: trading name, address, contact; the name then appears in the shell | O | `NOT VERIFIED` |
| L1.4 | Finance settings: the business time zone reads Africa/Kampala and the trial balance opens at zero | O | `NOT VERIFIED` |
| L1.5 | Branch confirmed, and its cash and bank accounts named | O | `NOT VERIFIED` |

### Stage 2 — The staff exist (O)

| # | Step | Who | Status |
| --- | --- | --- | --- |
| L2.1 | Manager created, owing a password change; signs in and changes it | O → M | `NOT VERIFIED` |
| L2.2 | Secretary/Treasurer created the same way | O → S | `NOT VERIFIED` |
| L2.3 | Each of the three reaches exactly the rail their capabilities allow, and every entry on it opens | O, M, S | `NOT VERIFIED` |
| L2.4 | The Secretary is refused user administration, the audit trail and settings writes, each with an explanation naming who may | S | `NOT VERIFIED` |

### Stage 3 — The books open (O + M)

| # | Step | Who | Status |
| --- | --- | --- | --- |
| L3.1 | Owner's equity capital recorded with evidence | O | `NOT VERIFIED` |
| L3.2 | Borrowed capital with an interest rate recorded | M | `NOT VERIFIED` |
| L3.3 | A cash contribution recorded against an **internal voucher**, with the description the constraint requires (Decision A) | S | `NOT VERIFIED` |
| L3.4 | **Maker ≠ checker:** the officer who recorded a contribution is refused its verification | M | `NOT VERIFIED` |
| L3.5 | A second officer verifies it; the general ledger and the trial balance both move, and by the same amount | O | `NOT VERIFIED` |
| L3.6 | The capital register names its officers — who recorded, who verified (Track B `20261204130000`) | O | `NOT VERIFIED` |

### Stage 4 — Membership is configured (O)

| # | Step | Who | Status |
| --- | --- | --- | --- |
| L4.1 | Membership Settings opens; every undecided decision offers "Not chosen yet" and no answer is pre-selected | O | `NOT VERIFIED` |
| L4.2 | All five sections saved; each writes a new revision rather than editing terms in place | O | `NOT VERIFIED` |
| L4.3 | The monthly repayment convention chosen, with the worked examples on screen; a second attempt is refused | O | `NOT VERIFIED` |
| L4.4 | Membership becomes available; intake open for enrolment, savings, lending and benefits | O | `NOT VERIFIED` |
| L4.5 | The policy register reads as history: the superseded version is intact and not editable | O | `NOT VERIFIED` |

### Stage 5 — Agency is configured (O + M)

| # | Step | Who | Status |
| --- | --- | --- | --- |
| L5.1 | A provider **category** registered through the interface, not a migration (F16) | O | `NOT VERIFIED` |
| L5.2 | A Manager registers a provider in it, and is refused its approval (`agency:provider_registration`, D4) | M | `NOT VERIFIED` |
| L5.3 | The Owner approves and activates it; it becomes usable | O | `NOT VERIFIED` |
| L5.4 | An agent account opened against a bank, and a Mobile Money line registered | S | `NOT VERIFIED` |
| L5.5 | The provider's commission terms revised through the interface (Decision C) and the revision audited | O | `NOT VERIFIED` |
| L5.6 | Float placed on the account, and the low-balance threshold set per provider | O | `NOT VERIFIED` |
| L5.7 | The Agency rail is **exactly two modules**, each with its own Record Transaction, register and Reports (§6.1) | O | `NOT VERIFIED` |

### Stage 6 — The first customer (S + C)

| # | Step | Who | Status |
| --- | --- | --- | --- |
| L6.1 | A client registered at the counter, with a supporting document uploaded and retrieved | S | `NOT VERIFIED` |
| L6.2 | An online account created for them at registration | S | `NOT VERIFIED` |
| L6.3 | A second client registered **declining** an online account, and one created later | S | `NOT VERIFIED` |
| L6.4 | The customer signs in, is forced to change the temporary password, and reaches their own portal | C | `NOT VERIFIED` |
| L6.5 | The customer is refused every staff route, and returned to their own account rather than to an explanation page | C | `NOT VERIFIED` |
| L6.6 | The customer cannot read another customer's record, through the UI or the API | C | `NOT VERIFIED` |

### Stage 7 — The first member (S + R)

| # | Step | Who | Status |
| --- | --- | --- | --- |
| L7.1 | The client enrolled as a member: fee taken, receipt numbered, savings account opened | S | `NOT VERIFIED` |
| L7.2 | A witness offered without opening the staff directory (Phase 2) | S | `NOT VERIFIED` |
| L7.3 | The membership card issued and the membership number allocated | S | `NOT VERIFIED` |
| L7.4 | The member signs in and sees their membership, savings and obligations — and no staff route | R | `NOT VERIFIED` |

### Stage 8 — Ordinary lending, end to end (S + M + O + C)

| # | Step | Who | Status |
| --- | --- | --- | --- |
| L8.1 | A draft application prepared at the counter; all seven actions present on the screen | S | `NOT VERIFIED` |
| L8.2 | A guarantor registered and attached; the concentration ceiling enforced | S | `NOT VERIFIED` |
| L8.3 | Supporting documents attached and retrievable; an unauthorized file type refused | S | `NOT VERIFIED` |
| L8.4 | The application submitted; the fourteen required facts all on screen | S | `NOT VERIFIED` |
| L8.5 | **The counter is refused the decision**; the Manager approves | S → M | `NOT VERIFIED` |
| L8.6 | **The approver is refused the disbursement**; the Owner disburses | M → O | `NOT VERIFIED` |
| L8.7 | A repayment recorded and a receipt given; the schedule and the balance both move | S | `NOT VERIFIED` |
| L8.8 | A second repayment reversed; the reversal mirrors the original leg for leg | O | `NOT VERIFIED` |
| L8.9 | The customer sees the loan, the schedule, the history and the receipts in their portal | C | `NOT VERIFIED` |
| L8.10 | An overdue installment appears on the overdue report and in the customer's notifications | S, C | `NOT VERIFIED` |

### Stage 9 — Member lending and savings (S + M + R)

| # | Step | Who | Status |
| --- | --- | --- | --- |
| L9.1 | A savings deposit recorded; the qualifying months advance | S | `NOT VERIFIED` |
| L9.2 | A member loan prepared by the counter (D10), approved, disbursed | S → M → O | `NOT VERIFIED` |
| L9.3 | The borrowing ceiling computed from the member's own savings, and stated | S | `NOT VERIFIED` |
| L9.4 | A withdrawal requested while the member loan is outstanding, and handled as the recorded terms state | R → M | `NOT VERIFIED` |
| L9.5 | **A settings change is made, and the approved member loan keeps its own rate, term and every due date** | O | `NOT VERIFIED` |
| L9.6 | A month already saved is still judged against the minimum that was in force that month | O | `NOT VERIFIED` |

### Stage 10 — Benefits (S + M + O + R)

| # | Step | Who | Status |
| --- | --- | --- | --- |
| L10.1 | A medical claim opened with its documents | S | `NOT VERIFIED` |
| L10.2 | Assessed under the terms it was made under, not under today's | M | `NOT VERIFIED` |
| L10.3 | The yearly ceiling consumed, and the next claim measured against what is left | M | `NOT VERIFIED` |
| L10.4 | A bereavement claim requiring the death confirmations the terms name | S, M | `NOT VERIFIED` |
| L10.5 | The payment posted by a third person, and reversible | O | `NOT VERIFIED` |
| L10.6 | The member sees the claim and its outcome in their portal | R | `NOT VERIFIED` |

### Stage 11 — Agency operations, end to end (S + M + O)

| # | Step | Who | Status |
| --- | --- | --- | --- |
| L11.1 | An Agent Banking deposit recorded at the counter; the float moves and the commission is computed | S | `NOT VERIFIED` |
| L11.2 | A Mobile Money transaction recorded with its network reference; the line's full number is masked everywhere | S | `NOT VERIFIED` |
| L11.3 | A utility or bill payment taken as a `cash_payable` provider **inside Agent Banking**, not in a third module | S | `NOT VERIFIED` |
| L11.4 | A float purchase, a sale and a transfer, each posting correctly and each stating what it moved | S → M | `NOT VERIFIED` |
| L11.5 | **Maker ≠ checker on a float trade:** the officer who recorded it cannot post it | S → M | `NOT VERIFIED` |
| L11.6 | Commission accrued, then recognised on the daily run; the income account moves | O | `NOT VERIFIED` |
| L11.7 | A commission exception corrected, with the correction audited | O | `NOT VERIFIED` |
| L11.8 | A settlement run: the payable to the provider computed, paid and cleared | O | `NOT VERIFIED` |
| L11.9 | Cash banked from the till; the banking verified by a second officer and the deposit cleared | S → M | `NOT VERIFIED` |
| L11.10 | Shared-till concurrency: two counters recording at once cannot overdraw the till | S, S | `NOT VERIFIED` |
| L11.11 | An agency reconciliation requiring a second person (`20261112000200`) | M → O | `NOT VERIFIED` |
| L11.12 | Agency reports scoped by provider category, period and module, with the scope stated on the report | O | `NOT VERIFIED` |

### Stage 12 — The books close (O + M)

| # | Step | Who | Status |
| --- | --- | --- | --- |
| L12.1 | **The trial balance balances** with membership, lending, savings, benefits, capital and agency all on it | O | `NOT VERIFIED` |
| L12.2 | The general ledger renders **every** `source_type` present with a readable label and no raw enum | O | `NOT VERIFIED` |
| L12.3 | Cash at hand reconciles across both modules' movements | O | `NOT VERIFIED` |
| L12.4 | The collection report, the overdue report and the loan book agree with the ledger | M | `NOT VERIFIED` |
| L12.5 | `scripts/certify-financial-reconciliation.mjs` certifies on this book, with **no vacuous identity** | — | `NOT VERIFIED` |
| L12.6 | Every money movement in stages 3–11 has a journal entry, and every journal entry balances | — | `NOT VERIFIED` |
| L12.7 | Every receipt and statement issued is retrievable and numbered without a gap | S | `NOT VERIFIED` |

### Stage 13 — The boundaries hold (all five roles)

| # | Step | Who | Status |
| --- | --- | --- | --- |
| L13.1 | Each of the five roles refused each route it may not reach, with an explanation and never a 500 | all | `NOT VERIFIED` |
| L13.2 | RLS holds when PostgREST is called directly, bypassing the interface, as each role | all | `NOT VERIFIED` |
| L13.3 | **No capability exists on the integrated build that neither track granted** | — | `NOT VERIFIED` |
| L13.4 | `npm run check:security` clean, and every SECURITY DEFINER function reviewed in the baseline | — | `NOT VERIFIED` |
| L13.5 | A suspended customer login cannot sign in; a reset one must change its password | S, C | `NOT VERIFIED` |

### Stage 14 — On a phone and a tablet

| # | Step | Who | Status |
| --- | --- | --- | --- |
| L14.1 | Stages 6 to 11 walked again at 390×844, with no horizontal scroll on any screen | S | `NOT VERIFIED` |
| L14.2 | The bottom bar reaches every destination of **both** rails | O | `NOT VERIFIED` |
| L14.3 | At 768 and up: the table rendering, not the card rendering, and every figure readable | O | `NOT VERIFIED` |
| L14.4 | The portal on a phone: every one of the nine sections reachable and legible | C, R | `NOT VERIFIED` |

### What this lifecycle deliberately does not cover

- **An existing portfolio.** Stages 1–14 open a business that has no history. A business that
  already has clients, members, live loans and savings cannot be brought in at all today:
  `EXISTING-PORTFOLIO-IMPORT-ASSESSMENT.md`, open question **Q9**.
- **Members accepting changed terms.** L9.5 proves the historical terms are preserved, which is
  the control that exists. Whether a member must *record acceptance* of changed terms is open
  question **Q7** and no screen reaches it.
- **F17.** L11.3 takes a bill payment through an existing method. A **dynamic** payment method
  used for a membership fee or a savings deposit is 11.4 in §3 and is `NOT VERIFIED` because
  Phase 7 has not delivered it.

---

## 8. What Phase 10 will need that does not exist yet

Recorded here so Phase 10 does not discover it on its first day. None of this is authorized.

| Need | Why | Blocked on |
| --- | --- | --- |
| The definitions of **acceptance Scenarios A–G** | The audit references them; they are enumerated nowhere in the repository, so Phase 10 cannot be scoped against them | **Q4**, the client |
| The **original specification**, verbatim | Phases 3–10 are reconstructed from the audit's citations | **Q3**, the client |
| A decision on **members accepting changed terms** | It changes whether Stage 4 and Stage 9 need a sixteenth stage | **Q7**, the client |
| **Phase 7 complete** | Stages 5 and 11 test half a module until F17 lands | Track B |
| **Phase 9 done** | Stage 14 will find usability defects that Phase 9 owns; running it first wastes both | Phase 9 |

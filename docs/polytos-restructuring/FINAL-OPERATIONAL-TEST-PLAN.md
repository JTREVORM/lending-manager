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
| `PRELIM-PASS` | **Added 7 December 2026.** Run, and passed, against the **preliminary** integrated build, on an installation freshly migrated from zero. Stronger than `PER-TRACK`, because the combined build really was exercised. **Still not acceptance:** §2 of the accelerated order requires every scenario to be rerun against the **final** integrated release, and the Phase 7 half of the system is not in the build that passed. |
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

**§9 is this section made executable.** Each stage below says what it proves; §9 says what to
do, on which screen, with which words on which control, and what must be on the screen
afterwards. Twelve of the fourteen stages are written out there; Stages 5 and 11 are not,
because they depend on unfinished Phase 7 — §9.13 says exactly why.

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

---

## 9. Executable scenarios

§7 says what each stage proves. This section says **what to do**, in the order to do it, on
which screen, with which words on which control, and what must be on the screen afterwards.
It is written so that somebody who has not read the rest of this document can run it.

§8 of the acceptance order: *"expand FINAL-OPERATIONAL-TEST-PLAN.md into executable business
lifecycle scenarios; prepare all scenarios not dependent on unfinished Phase 7"*, and *"every
final acceptance scenario must be reverified against the final integrated release. Do not mark
Phase 10 as complete based on preliminary integration tests."* Both halves hold here. **Nothing
below has been run for acceptance.** Every step is `NOT VERIFIED` and stays so until it is run
on the final integrated release, by a person, in order, on one database.

### 9.0 How to run it

| | |
| --- | --- |
| **Where** | An isolated installation. Never production, never the old testing database |
| **Data** | Synthetic throughout. The names below are examples; use any, but use the *same* ones all the way through, because later stages depend on earlier state |
| **Reset** | **Do not reset between stages.** One database, one continuous life. A plan that reseeds between stages tests the stages and not the business |
| **Roles** | Five sign-ins, each a different person: **O** Owner/Administrator, **M** Manager, **S** Secretary/Treasurer, **C** an ordinary client, **R** a registered member |
| **Evidence** | A screenshot of the stated screen for each step, filed under `evidence/phase-10/<stage>/`, and the step's row marked PASS or FAIL with what was seen |
| **A failure** | Stop the stage, record exactly what the screen said, and carry on with the next stage if it does not depend on the failed step. Do not retry a financial action to make it pass |

**Two conventions that will otherwise waste an hour.** Sign-in is rate-limited to **8 attempts
per 300 seconds, per address and per phone number**, so a run that fumbles passwords will be
told to wait and that is the limiter working. And every register in this application renders
**twice** — cards below 768 px, a table above — so at a middle width you may see both; read the
one that is visible.

### 9.1 Stage 1 executable — the business opens (O)

| Step | Where | Do this | You should see | Capture |
| --- | --- | --- | --- | --- |
| L1.1 | a terminal | Apply the migrations to an empty database, then run the bootstrap once. Run it a **second** time | The second run refuses and says the business already has an Owner. **No second Owner is created** | the refusal |
| L1.2 | `/login` | Sign in as the bootstrap Owner | You are sent to the change-password screen, not to the dashboard. Fill **Current password**, **New password**, **Confirm new password**, press **Change password** | the forced change |
| L1.3 | `/` | Look at the dashboard of a business with no book in it | The heading **Business summary**. Figures at zero or empty states that say so in words — not "0 undefined", not a blank panel | the empty dashboard |
| L1.4 | `/settings` | In the company section fill **Trading name** (*Bugolobi Savings and Credit*), **Registered name**, **Phone**, and press **Save company details** | A confirmation, and the trading name then appears in the shell's header on the next page you open | the shell showing the name |
| L1.5 | `/finance/trial-balance` | Open the trial balance before any money has moved | It opens, it balances, and it says it is empty rather than showing a table of zeros with no explanation | the opening trial balance |
| L1.6 | `/settings` | Confirm the business time zone | It reads **Africa/Kampala**. Every date you see from here on is that day in Kampala, not UTC | — |

### 9.2 Stage 2 executable — the staff exist (O → M, S)

| Step | Where | Do this | You should see | Capture |
| --- | --- | --- | --- | --- |
| L2.1 | `/users/new` | **Full name**, **Phone number**, **Role** = Manager, **Temporary password**, then **Create staff account** | The Manager appears on `/users` as Active and **owing a password change** | the user register |
| L2.2 | `/users/new` | The same for **Role** = Secretary / Treasurer | Both appear | — |
| L2.3 | `/login` | Sign in as the Manager, change the password when told to | You reach the dashboard. The rail holds what a Manager may do and nothing else | the Manager's rail |
| L2.4 | `/login` | The same as the Secretary/Treasurer | The same | the Secretary's rail |
| L2.5 | each rail | As each of the three, open **every** entry on your own rail | Every one opens. None answers "You do not have access to that" — a rail that offers a refusal is the defect | — |
| L2.6 | `/users/new`, `/audit`, `/settings/products/new` | As the **Manager**, type each address | Each lands on **You do not have access to that**, which names who may. Not a 500, not a blank page | one refusal |
| L2.7 | `/users` | As the **Manager**, open the user register | It opens, lists the accounts, offers **no** control that would change one, and says so: *"You can see staff accounts but not change them."* | the read-only register |

### 9.3 Stage 3 executable — the books open (O + M + S)

Maker ≠ checker is the control under test in this stage. **It must not be worked around.**

| Step | Where | Do this | You should see | Capture |
| --- | --- | --- | --- | --- |
| L3.1 | `/finance/capital` | As **O**, record owner's equity: amount, source, the evidence the form asks for, then **Record capital** | It appears in the register as recorded and **awaiting verification** | the register |
| L3.2 | `/finance/capital` | As **M**, record borrowed capital with its interest rate | The same, and the rate is shown with it | — |
| L3.3 | `/finance/capital` | As **S**, record a cash contribution against an **internal voucher**, with the description the form insists on | Accepted. Try it without the description: refused, in words that say what is missing | the refusal |
| L3.4 | `/finance/capital` | As **O**, try to verify the contribution **O** recorded at L3.1 | **Refused.** The person who recorded it may not verify it | **the maker ≠ checker refusal** |
| L3.5 | `/finance/capital` | As **M**, press **Verify and post** on L3.1's entry | Posted. Note the amount | — |
| L3.6 | `/finance/ledger` and `/finance/trial-balance` | Open both | Both have moved, **by the same amount**, and the trial balance still balances | both screens |
| L3.7 | `/finance/capital` | Read the register | It names **who recorded** and **who verified** each entry — two different people on every posted row | the register |

### 9.4 Stage 4 executable — membership is configured (O)

| Step | Where | Do this | You should see | Capture |
| --- | --- | --- | --- | --- |
| L4.1 | `/membership/settings` | Open it on a business that has answered nothing | Every undecided question offers **"Not chosen yet"** and **nothing is pre-selected**. A default silently chosen for the business is the defect | the unanswered screen |
| L4.2 | `/membership/settings` | **Programme name**, **Registration fee (UGX)** = 30000, then **Save general membership settings** | Saved. This is what opens enrolment | — |
| L4.3 | `/membership/settings` | Savings: **Must qualifying months run consecutively?**, **Withdrawing savings while a member loan is outstanding**, then **Save savings settings** | Saved | — |
| L4.4 | `/membership/settings` | Lending: **How often the rate is charged**, **What the rate is charged on**, **How much a member may borrow against their savings (times)**, **Monthly repayment date convention**, then **Save member lending settings** | Saved, and **every worked example is on the screen before you answer the convention** | **the worked examples** |
| L4.5 | `/membership/settings` | Try to answer the monthly convention a **second** time | **Refused, and it says why.** The answer is written once, because every schedule already computed depends on it | **the second-answer refusal** |
| L4.6 | `/membership/settings` | Benefits: **Yearly ceiling on the medical benefit**, **Medical claims a year**, **Which year the ceiling is measured over**, **Confirmations of a death**, **How a member qualifies**, then **Save benefit settings** | Saved | — |
| L4.7 | `/membership` | Read the readiness panel | Membership is **available**, and intake is open for enrolment, savings, lending and benefits | the readiness panel |
| L4.8 | `/membership/enrol` | Open enrolment | The screen is **open for use**, not explaining a refusal | the open enrolment screen |
| L4.9 | `/membership/policies` | Open the configuration history | Every version is there with the interval it was in force for and who approved it. The superseded one is **intact and not editable** | the history |

### 9.5 Stage 6 executable — the first customer (S + C)

| Step | Where | Do this | You should see | Capture |
| --- | --- | --- | --- | --- |
| L6.1 | `/clients/new` | As **S**: **Full name**, **Sex**, **Date of birth**, **Phone number**, **Occupation**, **Village or area**, **District**; tick **Create online account for this customer**; **Phone number for signing in**, **Temporary password**; then **Register client** | The client record opens with a client number | the new record |
| L6.2 | the client record | Upload a supporting document, then retrieve it | It uploads, it is listed, and clicking it opens the file. Then try an unauthorized file type: **refused, in words** | the refusal |
| L6.3 | `/clients/new` | Register a **second** client **without** ticking the online account | Registered, with no login. Then create a login for them from their record afterwards | — |
| L6.4 | `/login` | As **C**, sign in with the temporary password | You are sent to change it, and only then to `/portal` | the forced change |
| L6.5 | `/clients`, `/users`, `/audit`, `/finance`, `/agency` | As **C**, type each | Each returns you **to your own account**, not to an explanation page. You are never shown a staff screen | — |
| L6.6 | the second client's URL | As **C**, open the other customer's record by its address, then call PostgREST directly with your own token | Refused both times. **The interface and the database both say no** | the API refusal |
| L6.7 | `/portal/membership`, `/portal/savings` | As **C**, who is not a member | A heading and a sentence: *"You are not a member"*, *"You do not have a savings account with us"* — and nobody else's figures | both empty states |

### 9.6 Stage 7 executable — the first member (S + R)

| Step | Where | Do this | You should see | Capture |
| --- | --- | --- | --- | --- |
| L7.1 | `/membership/enrol?clientId=…` | As **S**, fill the enrolment, including **the name the member signed as**, press **Continue**, read the confirmation, then **Enrol and collect** | The fee is taken, a **numbered receipt** is issued, and a savings account is opened | the confirmation and the receipt |
| L7.2 | the enrolment form | Offer a witness | You can name one **without opening the staff directory** | — |
| L7.3 | `/membership` | Find the new member | A membership number is allocated and the card is issuable | the membership record |
| L7.4 | `/login` → `/portal` | As **R**, sign in and change the temporary password | The rail now offers **My Savings**, **Membership** and **Benefits**, which a non-member is not offered | the member's portal rail |
| L7.5 | `/portal/membership`, `/portal/savings` | As **R**, open both | Your own membership and your own savings — the fee you paid, the account that was opened | both screens |
| L7.6 | any staff route | As **R**, try one | Returned to `/portal` | — |

### 9.7 Stage 8 executable — ordinary lending, end to end (S → M → O, then C)

This is the stage the business lives on, and the two separations of duty in it are the whole
point. **Neither may be worked around to finish the run.**

| Step | Where | Do this | You should see | Capture |
| --- | --- | --- | --- | --- |
| L8.1 | `/loans/new` | As **S**, **Start application** for the registered client | A draft, with **all seven** actions on the screen | the draft |
| L8.2 | the application | **Capture a new guarantor**, then **Add this guarantor**, then **Record the undertaking** | Attached. Then attach enough exposure to cross the concentration ceiling: **refused, with the ceiling stated** | **the ceiling refusal** |
| L8.3 | the application | Attach supporting documents; retrieve one; then try an unauthorized type | Retrievable; the wrong type refused in words | — |
| L8.4 | the application | **Submit for approval** | **All fourteen required facts are on the screen** before you submit | **the fourteen facts** |
| L8.5 | the application | As **S**, try to approve it | **Refused.** The counter does not decide | **the refusal** |
| L8.6 | the application | As **M**, **Approve**, then **Yes, approve this loan** | Approved. The rate, the term and every due date are now **fixed to this loan** | the approval |
| L8.7 | the application | As **M**, try to disburse | **Refused.** The approver does not hand over money | **the refusal** |
| L8.8 | the application | As **O**, **Disburse**, then **The money has been handed over** | Disbursed. Cash at hand falls by the amount | the disbursement, and `/finance/ledger` |
| L8.9 | `/payments` | As **S**, record a repayment: **Continue**, read what you are about to do, then **Record UGX …** | A numbered receipt. The schedule and the balance both move, and the amounts agree | the receipt and the schedule |
| L8.10 | `/payments` | As **O**, **Reverse…** the second repayment | The reversal **mirrors the original leg for leg** — same accounts, opposite signs, nothing netted away. The original stays visible | **both journal entries** |
| L8.11 | `/portal` | As **C** | Your loan, your schedule, your history and your receipts. The figures match what the staff screens showed | the customer's view |
| L8.12 | `/overdue`, `/portal/notifications` | Let an installment fall overdue, then look | It is on the overdue report for staff **and** in the customer's own notifications | both |

### 9.8 Stage 9 executable — member lending and savings (S → M → O, R)

| Step | Where | Do this | You should see | Capture |
| --- | --- | --- | --- | --- |
| L9.1 | `/savings` | As **S**, record a deposit: **Continue**, then **Record UGX …** | Recorded, receipted, and the member's **qualifying months advance by one** | the savings statement |
| L9.2 | `/member-loans` | As **S**, read the member's eligibility panel | The ceiling is **computed from their own savings** and the multiplier is stated, not implied | **the stated ceiling** |
| L9.3 | `/member-loans/new` | As **S**, **Open the application**, then **Submit for approval**; as **M**, **Approve** → **Yes, approve this loan**; as **O**, **Disburse** | Each step by a different person; each refusal in between as in Stage 8 | the three refusals |
| L9.4 | `/savings/withdrawals` | As **R**, request a withdrawal while the member loan is outstanding; as **M**, **Approve UGX …** or **Reject this withdrawal** | The outcome is **what the recorded terms say**, and the screen says which term it is applying | the decision screen |
| L9.5 | `/membership/settings` | As **O**, change the member lending settings **after** the loan was approved. Then reopen the loan | **The approved loan keeps its own rate, its own term and every one of its due dates.** Nothing it owns has moved | **the loan, before and after** |
| L9.6 | `/savings` | Change the savings minimum, then look at a month already saved | That month is still judged against the minimum **in force that month** | the statement |

### 9.9 Stage 10 executable — benefits (S → M → O, R)

| Step | Where | Do this | You should see | Capture |
| --- | --- | --- | --- | --- |
| L10.1 | `/benefits/claims/new` | As **S**, open a medical claim with its documents, **Record it** | The claim is open, with the documents attached | the claim |
| L10.2 | `/benefits/approvals` | As **M**, assess it, then **Approve the assessed amount** | It is assessed under **the terms it was made under**, and the screen names the version | **the version named** |
| L10.3 | `/benefits/claims/new` | Open a second medical claim that would exceed the yearly ceiling | Measured against **what is left**, and refused or reduced with the arithmetic shown | the ceiling |
| L10.4 | `/benefits/claims/new` | A bereavement claim | It asks for exactly the number of **Confirmations of a death** the terms name, and refuses with fewer | the refusal |
| L10.5 | `/benefits/payments` | As **O** — a **third** person — **Record the payment**; then reverse it | Paid by somebody who neither opened nor approved it, and reversible leg for leg | both entries |
| L10.6 | `/portal/benefits` | As **R** | The claim and its outcome, in words a member understands | the member's view |

### 9.10 Stage 12 executable — the books close (O + M)

| Step | Where | Do this | You should see | Capture |
| --- | --- | --- | --- | --- |
| L12.1 | `/finance/trial-balance` | Open it with everything on the book | **It balances**, with membership, lending, savings, benefits and capital all on it | **the trial balance** |
| L12.2 | `/finance/ledger` | Page through **every** entry | Every `source_type` has a readable label. **No raw enum, no snake_case, no UUID standing on its own** | the ledger |
| L12.3 | `/finance/reconciliation` | Reconcile cash at hand | It agrees with the movements of every stage above | the reconciliation |
| L12.4 | `/payments/summary`, `/overdue`, `/loans` | Compare the three with the ledger | They agree. A report that disagrees with the ledger is a CRITICAL finding | the three reports |
| L12.5 | a terminal | `scripts/certify-financial-reconciliation.mjs` | It certifies **on this book**, and reports no vacuous identity — a check that passes because it compared nothing has proved nothing | the output |
| L12.6 | `/finance/ledger` | For each money movement in stages 3–10, find its journal entry | Every movement has one, and every entry balances | — |
| L12.7 | `/finance/receipts` | List every receipt and statement issued | All retrievable, numbered **without a gap** | the register |

### 9.11 Stage 13 executable — the boundaries hold (all five roles)

| Step | Where | Do this | You should see | Capture |
| --- | --- | --- | --- | --- |
| L13.1 | every route | As each of the five, type every route the role may not reach | Every one refused, each with an explanation. **Never a 500, never a blank page, never somebody else's data** | one refusal per role |
| L13.2 | PostgREST | As each role, call the API directly, bypassing the interface | RLS refuses. The interface is not the only thing saying no | the API refusals |
| L13.3 | a terminal | Compare the capabilities on the integrated build against each track's | **No capability exists that neither track granted.** A capability that appeared at the merge is a CRITICAL finding | the comparison |
| L13.4 | a terminal | `npm run check:security` | Clean, and every SECURITY DEFINER function accounted for in the baseline | the output |
| L13.5 | `/login` | Suspend a customer login and try it; reset another and try it | The suspended one cannot sign in; the reset one must change its password first | both |

### 9.12 Stage 14 executable — on a phone and a tablet

| Step | Where | Do this | You should see | Capture |
| --- | --- | --- | --- | --- |
| L14.1 | 390×844 | Walk stages 6 to 10 again on a phone | Every step completable. **No sideways scroll on any screen.** No figure cut off with no way to reach it | each stage's key screen |
| L14.2 | 390×844 | Use the bottom bar | It reaches **every** destination of both rails | the bar, and the drawer |
| L14.3 | 768 and up | Open the registers | The **table** rendering, not the card rendering, and every figure readable | one register at each width |
| L14.4 | 390×844 | As **C** and as **R**, open every portal section | All of them reachable and legible. A member sees three sections a client does not | the portal on a phone |

### 9.13 The two stages that are **not** prepared, and why

| Stage | Why it is not written out here |
| --- | --- |
| **Stage 5 — Agency is configured** | L5.1 registers a provider **category** through the interface, which is F16, and L5.2–L5.7 depend on it. Provider category configuration is on §5's exclusion list, Claude 2 is restructuring it, and a scenario written against it today would be written against code that is being replaced |
| **Stage 11 — Agency operations** | Twelve steps, most of which go through payment channels, payment-method validation and cash account kinds — all on §5's exclusion list. L11.3 in particular takes a bill payment as a `cash_payable` provider, which is exactly what F17 changes |

Both stages stay in §7 in outline, with their steps and their controls named, so that nothing
is lost. **They are written out as executable scenarios once Phase 7 is integrated and
certified** — which is the right order anyway, because a scenario written against unfinished
code has to be rewritten.

### 9.14 What §9 does not claim

- **That any of it has been run.** *(Superseded — see §10. Most of it has now been run against
  the preliminary integrated build. The rest of this section's cautions stand unchanged.)*
- **That running it on the preliminary integration would count.** It would not. §8 of the
  acceptance order is explicit, and so is this section: acceptance is run on the final
  integrated release or it is not acceptance.
- **That the labels quoted are frozen.** They are the labels the application carries today,
  taken from the suites that assert them, so that a person running this can search for the
  words they will actually see. Phase 7 and Phase 9 may change some. A label that has moved is
  not a failure of the step; it is a line in this document to correct.


---

## 10. What has actually been run — the preliminary Phase 10 execution

**Added 7 December 2026.** §1 of the accelerated acceptance order authorized implementing and
executing the Phase 10 scenarios against the certified preliminary integrated application,
using this document as the source of requirements, and asked for *"executable, repeatable
browser scenarios rather than … manual checklists alone."*

### What was built

`tests/e2e/specs/phase10-lifecycle.write.spec.ts` — **69 tests**, in a Playwright project of
its own, `phase-10`.

| | |
| --- | --- |
| **Starting state** | An installation holding nothing but the bootstrapped Owner account. Not a seeded fixture |
| **The guard** | `beforeAll` refuses to run unless that is actually true: exactly one non-client `user_roles` row, and the Owner still owing a password change. **The suite cannot quietly certify a database somebody else wrote** |
| **Roles** | Owner, Manager, Secretary/Treasurer, a customer and a member — each signing in through the real login form, each with their own session |
| **Result** | **68 passed · 1 skipped · 0 failed**, in about three minutes |
| **Evidence** | 55 screenshots, `evidence/phase-10/scenario-a` … `scenario-g` |
| **Commit** | `55561a5` |

### How this document's stages map to the scenarios that were run

| §9 stage | Phase 10 scenario | Tests | Status |
| --- | --- | --- | --- |
| 9.1 Stage 1 — the business opens | **A-01 … A-04**, and **A-07** (the ordinary lending requirements) | 5 | `PRELIM-PASS` |
| 9.2 Stage 2 — the staff exist | **A-05, A-06**, and `B-01`, `C-01` for their first sign-ins | 4 | `PRELIM-PASS` |
| 9.3 Stage 3 — the books open | **A-08** (the applicable financial accounts), **A-09** (the chart of accounts, every cash account postable), **B-02 … B-06** | 7 | `PRELIM-PASS` |
| 9.4 Stage 4 — membership is configured | **A-10 … A-16** | 7 | `PRELIM-PASS` — and A-16 is a step this document did not have; see below |
| 9.5 Stage 6 — the first customer | **C-02 … C-06** | 5 | `PRELIM-PASS`, with C-04 skipped |
| 9.6 Stage 7 — the first member | **E-01, E-02** | 2 | `PRELIM-PASS` |
| 9.7 Stage 8 — ordinary lending, end to end | **D-01 … D-11** | 11 | `PRELIM-PASS` |
| 9.8 Stage 9 — member lending and savings | **E-03 … E-10** | 8 | `PRELIM-PASS` |
| 9.9 Stage 10 — benefits | — | 0 | **NOT RUN.** A-14 saves the benefit decisions; no claim is lifecycled. The benefit path is covered by `phase4-*` on the seeded stack |
| 9.10 Stage 12 — the books close | **G-01 … G-11** | 11 | `PRELIM-PASS` |
| 9.11 Stage 13 — the boundaries hold | **F-01 … F-09** | 9 | `PRELIM-PASS` |
| 9.12 Stage 14 — on a phone and a tablet | — | 0 | **NOT RUN in this suite.** The `phase-10` project is desktop only, deliberately: the lifecycle is serial and tripling it would triple a three-minute run to no new purpose. Viewport coverage is the `tablet` and `mobile` projects', which run in CI |
| 9.13 the two unprepared stages | — | — | Unchanged |

**The column adds to 69**: 5 + 4 + 7 + 7 + 5 + 2 + 11 + 8 + 11 + 9. Every test in the suite is
accounted for against a stage of this plan, and the two stages with none are named above with
the reason.

### The one step this document was missing

**Stage 4 needed one more step than it listed:** the Owner must put the member loan product on
offer. `ML` ships `inactive` because `interest_source = 'membership_policy'` — until the
membership decisions exist the product has no price, so a business that could offer it earlier
could write a member loan on terms nobody had chosen.

This was found by execution, not by review: E-05 failed on a correctly configured installation
with every policy decision made, and the screen said why — *"The member loan product is still
inactive, so it cannot be applied for — activating it on the Loan Products screen is the last
step."* It is now **A-16**, and it has been added to the client's setup manual as §6a of
[*Opening a business*](manuals/D6-opening-a-business.md).

### Seven refusals, and why each was the application being right

Getting to green took ten corrections. **Seven were corrections to the tests**, and in every
one of those cases the application refused something correctly. They are tabulated with their
reasons in `ACCEPTANCE-TEST-MATRIX.md` §5. The one worth repeating here, because it is a
financial-control finding rather than a test bug:

> **G-05 first ran 3,750 short, and the books were right.** `1200 Loans Receivable` holds
> principal only; interest reaches `4100 Interest Income` when it is received. Booking
> contractual interest as a receivable would record as an asset money the business has not
> earned and may never collect, and would report a profit on a loan the day it was written. The
> reconciliation now asserts both halves: the control account agrees with the principal, **and**
> uncollected interest is not on the balance sheet.

### What is still required before Phase 10 can be certified

1. **Rerun all 69 against the final integrated release.** Not this build — the one with Phase 7
   in it. This is §2 of the order and it is not negotiable.
2. **Implement and run the 25 Phase 7-dependent scenarios** — `ACCEPTANCE-TEST-MATRIX.md` §7.
   Fixtures are prepared and compile today; the specs cannot be written against interfaces that
   are not on the branch.
3. **Run C-04's upload** on a stack with an object store, or accept the separately certified
   `document-storage` project (22 passed, re-run 7 December) as its evidence.
4. **Correct P7X-25** before step 1 — the agency money page decides a provider's module by
   comparing its category code against literals, which F16 made a column to avoid.

**Phase 10 is NOT complete**, and `RELEASE-READINESS-CHECKLIST.md` records it as condition 4,
not satisfied.

# POLYTOS — the four corrections, ready to execute, 2026-12-16

**Status: proposal. Nothing has been executed.** Production was read only.
No record was created, altered or merged; no journal was posted; the rounding
tolerance was not changed. `loan_take_ons` and `loan_restatements` are both
empty, so none of the 14 December proposal was carried out.

This supersedes the *proposed order of work* in
`POLYTOS-LOAN-CORRECTION-RECONCILIATION-2026-12-14.md`. That report's findings
stand except where §2 below records a change. Read it first; this is the
execution plan, not a replacement for the analysis.

Borrowers are **A**, **B**, **C**, **D**, as in the two earlier reports. **No
name, identification number, telephone number, date of birth or address
appears in this repository.** They are in the working annex named in §9, which
`.gitignore` refuses.

Baseline: production `lbmgfummtfqivjrjdcbx`, read at **2026-12-16 13:56 UTC**.
Code baseline: `main` at `40be935`. Migration `20261214000100` is applied.

---

## 1. What changed since 14 December

Three things, and two of them remove the blockers the last report ended on.

1. **The execution path exists and is deployed.** `main` at `4c47ced` added
   four Owner-only screens over the three RPCs — register an existing running
   loan, correct a misstated agreement, withdraw a record, merge two records —
   with server actions in `lib/corrections/actions.ts`. §11 of the last report
   ("there is no screen for it") is answered.
2. **The `restated` read defect is fixed, in production.** Migration
   `20261214000100_a_withdrawn_record_is_not_the_live_one` is applied. Verified
   against the live catalogue: `loan_portfolio_report` and `collections_today`
   now exclude withdrawn records, and `payment_collection_totals` counts money
   once through `superseded_by_loan_id`. §8 of the last report is answered, and
   **D can be restated without being double-counted.**
3. **The baseline moved again.** Eleven more payments and the first payment
   reversal this book has seen.

### The reversal is worth one line

`PAY260101` (5,000, cash, `LN260005`) was posted and reversed the same day,
reason "wrong amount", and replaced by `PAY260102` for 15,000. It is the first
credit ever to appear in a cash account. The last report's statement that
"every cash credit column is zero" is no longer literally true; its conclusion
is untouched, because the credit is a reversed receipt, not a payout.

### Baseline, 2026-12-16 13:56 UTC

| Account | Debits | Credits | Balance |
|---|---:|---:|---:|
| 1010-BR2601 Cash at Hand | 654,500 | 5,000 | **649,500** Dr |
| 1020-BR2601 MTN Mobile Money | 112,500 | 0 | **112,500** Dr |
| 1030-BR2601 Airtel Money | 700,000 | 0 | **700,000** Dr |
| 1200 Loans Receivable | 12,522,218 | 5,103,283 | **7,418,935** Dr |
| 1900 Loan Restatement Clearing | 0 | 0 | **0** |
| 3000 Owner Capital | 3,927,823 | 12,518,000 | **8,590,177** Cr |
| 4100 Interest Income | 782 | 291,540 | **290,758** Cr |

Assets 8,880,935 = equity 8,590,177 + income 290,758. **In balance.**
Receivable identity also holds exactly: the sum of `principal_remaining`
across every loan is 7,418,935, which is account 1200 to the shilling.

---

## 2. The four customers, re-verified on today's baseline

Every one of the five records in scope is **unchanged** since 14 December. The
eleven new payments were all on other loans.

| | Record | Existing | Confirmed | Action |
|---|---|---|---|---|
| **A** | `CL26041` | *no loan* | 273,900 / 41,100 / 315,000, paid 31,500, **283,500** out | register the running agreement |
| **B** | — | *no client* | 434,700 / 65,300 / 500,000, paid 38,000, **462,000** out | register client, then agreement |
| **C** | `LN260045` | 150,000 / 22,500 / 172,500, paid 0, 172,500 out | identical | **no financial change** |
| **D** | `LN260044` | 255,000 / 38,500 / 293,500, paid 30,000, 263,500 out | 305,200 / 45,800 / 351,000, paid 60,000, **291,000** out | correct, superseding `LN260044` |

### Recomputed through the production engine's own arithmetic

Replayed as a `SELECT`: `ceil(total ÷ daily)` collections, the last carrying
the remainder, interest split by cumulative pro rata, allocation earliest-first
and interest before principal.

| | Collections | Daily | Final | First due | Last due | Scheduled P / I / total | Allocated I / P | Principal remaining |
|---|---:|---:|---:|---|---|---|---|---:|
| **A** | 30 | 10,500 | 10,500 | 10 Dec 2026 | 08 Jan 2027 | 273,900 / 41,100 / 315,000 ✅ | 4,110 / 27,390 | 246,510 |
| **B** | 31 | 16,500 | 5,000 | 09 Dec 2026 | 08 Jan 2027 | 434,700 / 65,300 / 500,000 ✅ | 6,465 / 31,535 | 403,165 |
| **C** | 29 | 6,000 | 4,500 | 02 Dec 2026 | 30 Dec 2026 | 150,000 / 22,500 / 172,500 ✅ | 0 / 0 | 150,000 |
| **D** | 36 | 10,000 | 1,000 | 02 Dec 2026 | 06 Jan 2027 | 305,200 / 45,800 / 351,000 ✅ | 7,829 / 52,171 | 253,029 |

Every scheduled total reconciles to the agreement to the shilling, and the four
outstanding figures are exactly the business's: **283,500 / 462,000 / 172,500 /
291,000**. Unchanged from 14 December.

---

## 3. Historical cash treatment — confirmed, and the control now says so twice

The business has confirmed that **all four loans were disbursed in cash**. That
is about the physical form of the payout. It does not say the money left a till
these books track, and the ledger says it did not:

* No `loan_disbursement` entry has ever been posted. All 46 openings are
  `legacy_loan_opening` — owner capital, no cash leg.
* `capital_fundings` is empty. **No opening till float was ever recorded.**
* All four payouts (1 Dec, 1 Dec, 8 Dec, 9 Dec) predate the first recorded
  receipt, 9 Dec. On the day of each payout the book balance of every till was
  zero.

**`cash_already_paid_out` would still be refused, and on stronger grounds than
in December.** The cash accounts have grown, so the booked balances would now
cover the payouts — but `assert_cash_funds_available` subtracts
`cash_account_pending_amount` before comparing, and every shilling collected
since 9 December is still sitting unconfirmed in `cash_receipt_confirmations`:

| Account | Booked | Pending | **Available** |
|---|---:|---:|---:|
| 1010 Cash at Hand | 649,500 | 649,500 | **0** |
| 1020 MTN Mobile Money | 112,500 | 112,500 | **0** |
| 1030 Airtel Money | 700,000 | 700,000 | **0** |

Available is zero on every account, so a cash-funded take-on would be refused
at the first of the three, not the second.

**For D specifically, `superseded_record` is refused by name.** `LN260044` came
on as an opening position, so nothing is held in `1900` for it; the function
says so and names the two treatments that remain.

**Confirmed treatment: `opening_position` for all three take-ons. Cash impact
nil, income impact nil.**

---

## 4. The price ceiling, and the fifteen shillings

Recomputed against the live `IL-LEGACY` product (1,500 bp a month) with
production's own formula — `round(principal × bps × greatest(30, collections) ÷
300000)`:

| | Agreed interest | Collections | Ceiling days | Ceiling | Over | Needs authorisation |
|---|---:|---:|---:|---:|---:|---|
| **A** | 41,100 | 30 | 30 | 41,085 | **+15** | **yes** |
| **B** | 65,300 | 31 | 31 | 67,379 | −2,079 | no |
| **C** | 22,500 | 29 | 30 | 22,500 | 0 — exactly on it | no |
| **D** | 45,800 | 36 | 36 | 54,936 | −9,136 | no |

**The tolerance stays at 0, as instructed.** With it at zero, A's take-on is
refused outright unless `p_rate_authorisation` carries the Owner's written
reason, and the Owner holds `loans:approve_total_variance` — one active holder.
The function then writes a `loan_agreed_total_variances` row naming the
authoriser, the calculated total, the agreed total and the difference. That
record is the point of leaving the tolerance at zero, and §8 is where the
Owner's words go.

---

## 5. Identity corrections — order matters, and so does one trap

Verified against the live catalogue: `merge_client_records` **refuses two
records carrying different identification numbers** rather than resolving them,
and a merged record can no longer be edited. So corrections come first.

| # | File | Change | Capability |
|---|---|---|---|
| 1 | `CL26048` (A dup) | correct name spelling, date of birth and number to the card | `clients:update` |
| 2 | `CL26045` (C, keep) | **clear** the number, correct name spelling, date of birth, village and district to the card | `clients:update` |
| 3 | `CL26044` (D) | **no change** — number unverified, no card supplied | — |

Then the merges, each keeping the file that holds the loan history:
**`CL26001` → `CL26045`** and **`CL26048` → `CL26041`**.

### The trap: do not attach the identity documents before the merges

The merge moves the number and the document onto the survivor **only where the
survivor holds neither**. Both cards carry an identification number this
register needs, and both sit on the file being archived. If either card is
uploaded to the surviving file first, the condition fails silently and the
card-verified number stays on the record being archived.

**Attach the cards after both merges, never before.**

Two consequences to accept, unchanged from the last report: both merges release
a portal login, because each duplicate holds one and neither survivor does; and
no `link_client_profile` function exists, so how a login is re-issued is
unsettled. Neither borrower will have portal access afterwards.

---

## 6. Journal entries, as the deployed functions will post them

Read from the live function bodies. Nothing here is hand-written.

**A — take-on, dated 09 Dec 2026** (`legacy_loan_opening`)
```
Dr 1200 Loans Receivable   273,900
Cr 3000 Owner Capital      273,900
Dr 3000 Owner Capital       27,390   Principal already recovered
Cr 1200 Loans Receivable    27,390
```

**B — take-on, dated 08 Dec 2026** (`legacy_loan_opening`)
```
Dr 1200 Loans Receivable   434,700
Cr 3000 Owner Capital      434,700
Dr 3000 Owner Capital       31,535
Cr 1200 Loans Receivable    31,535
```

**D — take-on, dated 01 Dec 2026** (`legacy_loan_opening`)
```
Dr 1200 Loans Receivable   305,200
Cr 3000 Owner Capital      305,200
Dr 3000 Owner Capital       52,171
Cr 1200 Loans Receivable    52,171
```

**D — withdrawal of `LN260044`, dated today** (`loan_restatement`), posted in
the same transaction as D's take-on. The account is chosen by the code from how
the old record came onto the books — an opening position, so **3000**, and 1900
is untouched. The amount is `LN260044`'s `principal_remaining`, which
production reports as 229,329:
```
Cr 1200 Loans Receivable   229,329
Dr 3000 Owner Capital      229,329
```

**C — nothing.** Refusing `LN260001` and merging `CL26001` post no entries.

### Trial balance after

| Account | Before | Movement | After |
|---|---:|---:|---:|
| 1010 Cash at Hand | 649,500 | — | **649,500** |
| 1020 MTN Mobile Money | 112,500 | — | **112,500** |
| 1030 Airtel Money | 700,000 | — | **700,000** |
| 1200 Loans Receivable | 7,418,935 | +673,375 | **8,092,310** |
| 1900 Restatement Clearing | 0 | — | **0** |
| 3000 Owner Capital (Cr) | 8,590,177 | +673,375 | **9,263,552** |
| 4100 Interest Income (Cr) | 290,758 | — | **290,758** |

Assets 9,554,310 = equity 9,263,552 + income 290,758. **In balance.**

Receivables move by A 246,510 + B 403,165 + D (253,029 − 229,329 = 23,700) =
**673,375**. **Cash impact nil. Income impact nil.**

---

## 7. Arrears on the day — expected, and not a defect

Every agreement predates today, so each is behind from the instant it is
written. The product's grace period is 3 days. At 16 December:

| | Scheduled to 16 Dec | Collected | Arrears |
|---|---:|---:|---:|
| **A** | 73,500 (7 collections) | 31,500 | **42,000** |
| **B** | 132,000 (8 collections) | 38,000 | **94,000** |
| **C** | 90,000 (15 collections) | 0 | **90,000** — already the case today |
| **D** | 150,000 (15 collections) | 60,000 | **90,000** |

These are a true statement of the agreements. They will appear in the arrears
reports on the day the corrections are made, and the officer making them should
expect that. The take-on records no penalty rate, so no penalty is charged.

---

## 8. What the Owner is being asked to authorise

| # | Act | Capability | Active holders |
|---|---|---|---:|
| 1 | Authorise A's **+15** in writing | `loans:approve_total_variance` | 1 |
| 2 | Identity corrections on `CL26048` and `CL26045` | `clients:update` | 3 |
| 3 | Refuse `LN260001` | `loans:approve` | 2 |
| 4 | The two merges | `clients:merge` | 1 |
| 5 | Register B as a client | `clients:create` | 3 |
| 6 | Register the three agreements | `loans:take_on` | 1 |
| 7 | Withdraw `LN260044` (inside D's take-on) | `loans:restate` | 1 |

The tolerance is **not** being changed, so `settings:update` is not needed.

Items 1, 4, 6 and 7 have exactly one active holder, so `sole_authorized_officer`
returns true and the functions proceed rather than refuse. Every register will
record that one person acted alone. That is the schema's deliberate choice for
a single-Owner business, not a gap.

---

## 9. Still unanswered — each blocks one named step

Resolved since the last report: **D's 60,000 includes the 30,000 already
recorded** (confirmed by the business), and the disbursements were in cash (§3).

Still open, and not invented here:

1. **B's register row — 17 or 26?** Rows 17, 26 and 48 of the 49 validated are
   the three never imported; 48 is the known duplicate of row 12, so B is 17 or
   26. Confirmed from production today. It becomes her `legacy_source_reference`
   and cannot be changed afterwards. From the paper register. *Blocks B.*
2. **B's personal details** — sex, date of birth, occupation, village, district,
   telephone. None supplied, no card. *Blocks B's registration.*
3. **The source reference for A's and D's agreements.** Neither is a register
   row: A's running loan was agreed on 9 December, after the cutover, and D's
   row 46 is already spent on the record being superseded. The take-on is
   idempotent on this string and it is permanent. *Blocks A and D.*
4. **The collection dates** behind A's 31,500, B's 38,000 and D's 60,000. The
   take-on records each collection on the day it happened. The totals and the
   allocations do not change either way; if the daily dates are genuinely
   unknown, each is recorded as a single carried-over position instead, which
   is the honest alternative to inventing dates. *Blocks A, B and D.*
5. **Whether D's second 30,000 was pre-cutover or counter cash** taken after
   9 December and never recorded. The loan is identical either way — 351,000
   against 60,000, 291,000 outstanding. Only the ledger differs: as counter cash
   it is a real receipt and adds 30,000 to a till and 3,914 to income. *Changes
   D's journal, not D's loan.*
6. **Is collection seven days a week?** The system has one calendar —
   consecutive days — with no holidays table and no weekend rule. Every schedule
   above runs through Sundays, Christmas Day and New Year's Day. If the business
   does not collect then, the totals stand but the final dates fall later and
   arrears read high on every rest day. That would be a change to the schedule
   generator, not to these figures.
7. **D's identity card**, so her number can be verified or corrected.
8. **The two released portal logins** — whether either borrower gets one back,
   and by what mechanism.
9. **A's guarantor.** The consent on the cancelled `LN260048` was signed on
   10 December. `take_on_existing_agreement` does not take a guarantor; whether
   one is recorded against the new loan is a decision.

The named annex is `work/polytos-reconciliation-named-annex-2026-12-16.md`.
`work/` is refused by `.gitignore` line 135; verified with `git check-ignore`
before anything was written to it.

---

## 10. Order of execution, once approved

Through the deployed screens, signed in as the Owner. Not through an
administrative SQL connection: `current_profile_id()` resolves to null there —
verified again today — and all three functions refuse a caller the database
cannot name. Every control discussed in these reports lives inside them.

1. Identity corrections on `CL26048` and `CL26045` (§5). **Do not attach the
   cards yet.**
2. Refuse `LN260001`.
3. Merge `CL26001` → `CL26045`; merge `CL26048` → `CL26041`.
4. Complete `CL26041`'s profile from the card; attach both cards now.
5. Register B as a client.
6. Take on A, with the Owner's written authorisation for the +15.
7. Take on B.
8. Take on D last, naming `LN260044` as the record it supersedes — that one
   call performs the restatement itself, in the same transaction.
9. Re-read the trial balance against §6, re-run `npm run audit:money` and
   `scripts/certify-financial-reconciliation.mjs`, and confirm `LN260044` has
   left the collection sheet and the client roll-up.

---

## 11. What this report did not do

* **No production record was created, modified or merged.** Read-only throughout.
* **No journal entry was posted.** The entries in §6 are proposals.
* **The rounding tolerance was not changed.** It is 0 in production.
* **No identity was merged and no identification number was altered.**
* **No name, identification number, telephone number, date of birth or address
  was written to this repository**, and no identity document was committed to it.

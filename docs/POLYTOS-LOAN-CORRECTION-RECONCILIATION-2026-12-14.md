# POLYTOS — customer reconciliation against production, 2026-12-14

**Status: proposal. Nothing has been executed.** No production record was
created, altered or merged; no journal was posted; the rounding tolerance was
not changed. Production was read only, through `SELECT` and `STABLE` function
calls. This report is the thing to approve; §10 lists what is still unanswered.

Borrowers are identified here by client number, loan number and the labels
**A**, **B**, **C**, **D** carried over from
`docs/POLYTOS-LOAN-CORRECTION-IMPLEMENTATION-REPORT.md`. **No name, telephone
number, date of birth, address or identification number appears in this
repository.** The identity documents supplied on 14 December, and the mapping
from label to person, are in the working annex named in §2, which `.gitignore`
refuses.

Baseline: production `lbmgfummtfqivjrjdcbx`, read at **2026-12-14 07:44 UTC**.
Code baseline: `main` at `4ac7099`; migrations `20261213000100`–`20261213000600`
(F1–F7) are **applied in production** and were read from `pg_proc` as they
actually stand, not from the migration files.

---

## 1. Executive summary

Eight things to know before approving anything.

1. **The baseline moved.** Since the investigation of 13 December the business
   has taken twelve more payments and cleared another loan. Cash at hand is
   546,000 (was 521,000), Airtel 651,000 (was 395,000), receivables 7,540,609
   (was 7,765,859), interest income 259,932 (was 204,182). Every figure in this
   report is recomputed on the 14 December baseline. The books balance:
   assets 8,850,109 = equity 8,590,177 + income 259,932.
2. **Both identity cards contradict the register, and they contradict it in
   opposite directions.** For **C** the file that holds the live loan holds the
   wrong identification number and the wrong date of birth, while the duplicate
   holds the right ones. For **A** the file with the correct name holds no
   details at all, while the duplicate holds details that disagree with the card.
   Corrections must be made **before** either merge, because `merge_client_records`
   refuses two files carrying different numbers and a merged file can no longer
   be edited.
3. **The confirmed figures reproduce exactly.** Recomputed through the production
   engine's own arithmetic, all four agreements reconcile to the shilling: A
   283,500 outstanding, B 462,000, C 172,500, D 291,000. **C needs no financial
   correction at all** — `LN260045` already matches the agreement exactly.
4. **No disbursement has ever been posted in this system.** All 46 ledger
   openings are `legacy_loan_opening` (owner capital, no cash leg), and the three
   cash accounts carry **credits of zero**: every shilling in them is a collection
   taken since 9 December. No opening till float was ever recorded. This answers
   the funding question that has been open since the implementation report: see §6.
5. **The recommended treatment is `opening_position` for all three take-ons, and
   the cash impact is nil.** The alternative, `cash_already_paid_out`, cannot be
   posted as it stands — the tills do not hold the money the control would
   require, and the payouts predate the first recorded receipt.
6. **The tolerance is not needed.** Exactly one agreement, **A**, exceeds its
   product ceiling, by **15 shillings**. §9 recommends leaving the tolerance at
   zero and having the Owner authorise that one agreement in writing, which
   produces a better record than a standing allowance would.
7. **One defect found in the F1 work, confirmed against production.** A loan
   withdrawn by a restatement keeps its schedule, its balance and its payments,
   and four read paths do not exclude the `restated` status — so **D** would be
   counted twice in the client report and would stay on the daily collection
   sheet. §8 names each path. This should be settled before the restatement runs.
8. **None of this can be executed from here, and there is no screen for it.**
   `restate_loan_agreement`, `take_on_existing_agreement` and
   `merge_client_records` all refuse a caller the database cannot name, and
   nothing in `app/`, `lib/` or `components/` calls any of the three. §11.

---

## 2. Method, and what was not done

* Read-only SQL against production through the Supabase MCP tool. No `INSERT`,
  `UPDATE`, `DELETE` or DDL was issued, and none is proposed to be issued
  directly — §11 says why that would not even work.
* Function bodies, triggers, constraints, policies and views read from the live
  catalogue, so the behaviour described is what production does today.
* Schedules and allocations were recomputed by **replaying the production
  functions' own arithmetic** as a `SELECT` — the same installment sizing,
  the same cumulative interest rounding, the same earliest-first,
  interest-before-principal allocation — so the figures in §5 are what the
  database would write, not an independent estimate.
* The named annex is `work/polytos-reconciliation-named-annex-2026-12-14.md`.
  `work/` is refused by `.gitignore` line 135; this was verified with
  `git check-ignore` before anything was written to it.

---

## 3. Identity findings

### 3.1 The two cards

Two identity cards were supplied, for **A** and **C**. **B** and **D** supplied
none. Both cards were checked face against machine-readable zone and both are
internally consistent.

| | **A** | **C** |
|---|---|---|
| Correct-name file | `CL26041` ✅ | neither file spells it as the card does |
| Card number matches | neither file | **`CL26001`** — exact |
| Card date of birth matches | neither file | **`CL26001`** |
| File holding the loan | `CL26041` (cleared `LN260041`) | **`CL26045`** (active `LN260045`) |
| File holding the portal login | `CL26048` | `CL26001` |
| Evidence the two files are one person | name similarity **0.842** | **identical telephone number**, similarity 0.480 |

So in both pairs the correct identification data and the correct loan history sit
on **different files**. That is the whole of the identity problem.

### 3.2 The identification numbers in the register cannot be trusted as a class

Seven of the 48 files hold an identification number. On both cards supplied,
characters 3–4 of the number are the last two digits of the holder's year of
birth. Measured against that pattern, **six of the seven numbers disagree with
the date of birth recorded on their own file**; the single exception is the one
that matches a physical card. Six of the seven came from the cutover import, and
two of those share an identical six-character run.

The consequence for this reconciliation: `client_identities_nin_unique` is
guarding values that are, with one verified exception, unevidenced. **No merge
decision in this report rests on an identification number that has not been seen
on a card.**

### 3.3 Duplicate detection works, and would have found both pairs

Re-running the detection predicate of `client_duplicate_candidates()` over the
live register at the calibrated threshold of **0.45** returns five pairs: the two
real duplicates (0.842, and 0.480 with a shared telephone) and three women whose
given names merely coincide. The functions themselves return nothing to this
session because both are gated on `clients:view`, which a session with no profile
does not hold — that is the gate working, not a defect.

### 3.4 Proposed identity corrections

In this order. Each is an ordinary capability-checked, audited update through the
client screens — not a bypass.

| # | File | Change | Capability | Why first |
|---|---|---|---|---|
| 1 | `CL26048` (**A** dup) | correct number, date of birth and name spelling to the card | `clients:update` | a merged file cannot be edited afterwards; correcting here lets the merge carry the right number onto `CL26041`, which holds none |
| 2 | `CL26045` (**C**, keep) | **clear** the number — it is not this person's — and correct date of birth, name spelling, village and district to the card | `clients:update` | the merge refuses two different numbers; clearing lets it carry the card-verified number across from `CL26001` |
| 3 | `CL26044` (**D**) | **no change** | — | its number is unverified and its year segment disagrees with its own date of birth, but no card was supplied. Ask for the card. |

Then the two merges, keeping in each case the file that holds the loan history:
**`CL26001` → `CL26045`** and **`CL26048` → `CL26041`**.

Two consequences to accept explicitly:

* **Both merges release a portal login**, because each duplicate holds one and
  neither survivor does. Neither borrower will have portal access afterwards.
  **No function named `link_client_profile` exists in production**, so how a login
  is re-issued must be settled before either borrower is promised one back.
* `CL26041`'s profile must then be completed from the card and from what
  `CL26048` held, which also clears her from `client_incomplete_profiles`
  (41 of 48 files are in that queue).

---

## 4. Customer-by-customer reconciliation

All amounts UGX. "Existing" is production at the 14 December baseline.

### A — `CL26041`: a running loan that is not on the books at all

| | Principal | Interest | Total | Collected | Outstanding |
|---|---:|---:|---:|---:|---:|
| Existing | *no loan record* | — | — | — | — |
| Confirmed | 273,900 | 41,100 | 315,000 | 31,500 | **283,500** |

Agreement 09 Dec 2026, 10,500 a day. The previous loan `LN260041`
(150,000 / 22,500 / 172,500) cleared in full on 9 December and is correct.
The abandoned attempt `LN260048` sits cancelled on the duplicate at a
reverse-engineered principal of 273,913, carrying one consented guarantor.
It stays cancelled and moves to `CL26041` with the merge.

**Action:** register the running agreement with `take_on_existing_agreement`.

### B — not registered: a borrower who is entirely off-book

| | Principal | Interest | Total | Collected | Outstanding |
|---|---:|---:|---:|---:|---:|
| Existing | *no client, no loan* | — | — | — | — |
| Confirmed | 434,700 | 65,300 | 500,000 | 38,000 | **462,000** |

Agreement 08 Dec 2026, 16,500 a day. Confirmed from the register: rows
**17, 26 and 48** were validated but never imported (46 of 49 rows were). Row 48
is the known duplicate of row 12, so B is row 17 or row 26 — **which one is still
unconfirmed** and must come from the paper register, because it becomes her
`legacy_source_reference`. Nothing in the live register resembles her name.

**Action:** register the client, then the agreement.

### C — `CL26045` / `LN260045`: already exactly right

| | Principal | Interest | Total | Collected | Outstanding |
|---|---:|---:|---:|---:|---:|
| Existing `LN260045` | 150,000 | 22,500 | 172,500 | 0 | 172,500 |
| Confirmed | 150,000 | 22,500 | 172,500 | 0 | **172,500** |

Verified further: the live schedule is 29 collections, 28 × 6,000 and a final
4,500, running 02 Dec to 30 Dec — which is exactly the confirmed 6,000 a day from
the confirmed agreement date of 01 Dec. **No restatement, no take-on, no journal
entry, no financial change of any kind.** The work here is housekeeping:

* **Refuse `LN260001`** — the pending application on the duplicate, for 100,000 at
  reducing balance. It is the hand-entered version of this same real-world loan,
  made 23 minutes before the cutover import brought it in properly. Completing it
  would put the same debt on the books twice. No ledger effect: never approved,
  so it holds no periods and no journal entry.
* **Merge** `CL26001` into `CL26045`. No ledger effect.

### D — `CL26044` / `LN260044`: restatement required

| | Principal | Interest | Total | Collected | Outstanding |
|---|---:|---:|---:|---:|---:|
| Existing `LN260044` | 255,000 | 38,500 | 293,500 | 30,000 | 263,500 |
| Confirmed | 305,200 | 45,800 | 351,000 | 60,000 | **291,000** |
| Difference | +50,200 | +7,300 | +57,500 | +30,000 | +27,500 |

Agreement 01 Dec 2026, 10,000 a day. The single posted payment is the carried-over
opening record of 30,000; the confirmed 60,000 includes it.

**This is the live risk.** The schedule production is collecting against runs
27 instalments of 11,000 ending **28 December** and totals 293,500. On that
schedule the loan will report itself fully repaid with **57,500 still owed**, and
nothing in the system will object, because the system's own figures will say
nothing is outstanding. The correction is time-critical in a way the others are not.

**Action:** write the corrected agreement with `take_on_existing_agreement`
naming `LN260044` as the record it supersedes; that call performs
`restate_loan_agreement` itself, in the same transaction, as its last act.

---

## 5. Repayment schedules, recomputed

Recomputed with the production engine's own arithmetic: `ceil(total ÷ daily)`
collections, the last one carrying the remainder; interest split by cumulative
pro rata so the columns sum to the agreed figures exactly; allocation
earliest-first and interest-before-principal.

| | Collections | Daily | Final | First due | Last due | Scheduled P / I / total | Allocated to date I / P | Principal remaining |
|---|---:|---:|---:|---|---|---|---|---:|
| **A** | 30 | 10,500 | 10,500 | 10 Dec 2026 | 08 Jan 2027 | 273,900 / 41,100 / 315,000 ✅ | 4,110 / 27,390 | 246,510 |
| **B** | 31 | 16,500 | 5,000 | 09 Dec 2026 | 08 Jan 2027 | 434,700 / 65,300 / 500,000 ✅ | 6,465 / 31,535 | 403,165 |
| **C** | 29 | 6,000 | 4,500 | 02 Dec 2026 | 30 Dec 2026 | 150,000 / 22,500 / 172,500 ✅ | 0 / 0 | 150,000 |
| **D** | 36 | 10,000 | 1,000 | 02 Dec 2026 | 06 Jan 2027 | 305,200 / 45,800 / 351,000 ✅ | 7,829 / 52,171 | 253,029 |

Every scheduled total reconciles to the confirmed agreement to the shilling, and
every outstanding figure matches the business's: 283,500 / 462,000 / 172,500 /
291,000.

### The business calendar, which needs a decision

**The system has one calendar: consecutive days.** There is no holidays table, no
working-day table and no weekend rule anywhere in the schema, and
`take_on_existing_agreement` writes `agreement_date + n` for every instalment.
The live schedule on `LN260045` confirms this — it runs unbroken through four
Sundays and Christmas Day.

So each schedule above includes Sundays, Christmas Day and New Year's Day as
collection days, and the final dates assume collection on every one of them:

| | Sundays in the schedule | 25 Dec | 1 Jan |
|---|---:|---|---|
| **A** | 4 | yes | yes |
| **B** | 5 | yes | yes |
| **C** | 4 | yes | — |
| **D** | 5 | yes | yes |

If the business does not collect on those days, the agreements still total what
they total — but the last collection falls later than the table says, and arrears
will read high on every rest day. **Confirm that collection is seven days a week.**
If it is not, that is a change to the schedule generator, not to these figures.

### Arrears the moment each is registered, at 14 December

Because all four agreements predate today, each loan is behind from the instant
it is written. The product's grace period is 3 days.

| | Scheduled to 14 Dec | Collected | Arrears | Days behind |
|---|---:|---:|---:|---:|
| **A** | 52,500 (5 collections) | 31,500 | **21,000** | 2 |
| **B** | 99,000 (6 collections) | 38,000 | **61,000** | 4 |
| **C** | 78,000 (13 collections) | 0 | **78,000** | 13 — *already the case today* |
| **D** | 130,000 (13 collections) | 60,000 | **70,000** | 7 |

These are a true statement of the agreements, not an artefact of the correction.
They will appear in the arrears reports on the day the corrections are made, and
the officer who makes them should expect that.

---

## 6. The funding question, answered from the ledger

The implementation report left one question open, and called it the one that
changes money: *did the December payouts leave a till this system tracks, or did
they come from float held before the system existed?* The ledger answers it.

**Read from production, every journal entry ever posted:**

| Source type | Entries | Dates | Total debits |
|---|---:|---|---:|
| `legacy_loan_opening` | 46 | 10 Oct – 03 Dec 2026 | 16,445,823 |
| `loan_repayment` | 53 | 09 Dec – 14 Dec 2026 | 1,309,500 |

There are no others. In particular there is **no `loan_disbursement` entry, and
no capital or float entry of any kind**. And the three cash accounts:

| Account | Debits | Credits | Balance |
|---|---:|---:|---:|
| 1010 Cash at Hand | 546,000 | **0** | 546,000 |
| 1020 MTN Mobile Money | 112,500 | **0** | 112,500 |
| 1030 Airtel Money | 651,000 | **0** | 651,000 |

Three facts follow, and together they settle it:

1. **No money has ever been recorded as leaving a till in this system.** Every
   cash credit column is zero.
2. **No opening till float was ever recorded.** The tills began at nil and hold
   only collections taken from 9 December onward.
3. **All four payouts predate the first recorded receipt** (1 Dec, 1 Dec, 8 Dec,
   9 Dec against a first receipt on 9 Dec). On the day each payout happened, the
   book balance of every till this system tracks was **zero**.

So the payouts cannot have come out of a till these books were tracking, for the
plain reason that these books were not yet tracking one. The money came from
float held outside the system, exactly as the other 46 carried-over loans did.

**Recommendation: `opening_position` for all three take-ons.** It is what the
evidence supports, it is consistent with every other loan in the book, and its
cash impact is nil.

**Why `cash_already_paid_out` should not be used here.** It is not merely a
different view; it would not post. `assert_cash_funds_available` reads the
account's *current booked balance*, so a 273,900 payout and a 305,200 payout both
drawn on 1010 (546,000) would be refused at the second. Spreading them across
accounts to get under the control is working around it, not satisfying it, and
would leave the three tills at 425,200 in total against a physical count nobody
has taken. If the Owner nevertheless believes the money left a tracked till, the
honest route is not this flag: it is to record the opening float first, as its own
capital entry, and only then the payouts. That is a separate decision and a
separate piece of work.

**One sub-question remains open, and it is small: D's extra 30,000.** The
confirmed 60,000 includes the 30,000 already carried as an opening record, which
settles the double-count. What it does not settle is what the other 30,000 was.

* *If it is a correction to the carried-over paid-to-date* — money collected
  before the cutover that the register understated — it belongs in the take-on's
  collection list, posts no cash, and the figures in §7 stand as written.
* *If it is counter cash collected after 9 December and never recorded* — it is a
  real receipt and should be posted as one, on the day it arrived and against the
  channel it arrived in. The take-on cannot do both in one call: every collection
  it is given is written as an opening position. The clean route is to take D on
  with only the carried-over 30,000 and then record the other 30,000 as an
  ordinary repayment on the corrected loan, through the ordinary payments screen.
  §7 prices this variant.

Either way the loan is identical — 351,000 against 60,000 collected, 291,000
outstanding, interest allocated 7,829. Only the ledger differs.

---

## 7. Journal adjustments and trial balance

### 7.1 Baseline, 2026-12-14 07:44 UTC

| Account | Debits | Credits | Balance |
|---|---:|---:|---:|
| 1010-BR2601 Cash at Hand | 546,000 | 0 | **546,000** Dr |
| 1020-BR2601 MTN Mobile Money | 112,500 | 0 | **112,500** Dr |
| 1030-BR2601 Airtel Money | 651,000 | 0 | **651,000** Dr |
| 1200 Loans Receivable | 12,518,000 | 4,977,391 | **7,540,609** Dr |
| 1900 Loan Restatement Clearing | 0 | 0 | **0** |
| 3000 Owner Capital | 3,927,823 | 12,518,000 | **8,590,177** Cr |
| 4100 Interest Income | 0 | 259,932 | **259,932** Cr |

Assets 8,850,109 = equity 8,590,177 + income 259,932. **In balance.**

### 7.2 The entries, as the functions will post them

Every line below is what the production code posts, read from the function
bodies, not a design. Nothing is hand-written.

**A — take-on, dated 09 Dec 2026** (`legacy_loan_opening`)

```
Dr 1200 Loans Receivable   273,900   Principal advanced before this agreement was recorded here
Cr 3000 Owner Capital      273,900   Funded by owner capital introduced before these books opened
Dr 3000 Owner Capital       27,390   Principal already recovered before this agreement was recorded here
Cr 1200 Loans Receivable    27,390
```
The 31,500 already collected is written as opening-position records: **no cash
leg, no income leg, and `reverse_payment` will refuse them** (F7).

**B — take-on, dated 08 Dec 2026** (`legacy_loan_opening`)

```
Dr 1200 Loans Receivable   434,700
Cr 3000 Owner Capital      434,700
Dr 3000 Owner Capital       31,535   Principal already recovered
Cr 1200 Loans Receivable    31,535
```

**D — take-on, dated 01 Dec 2026** (`legacy_loan_opening`)

```
Dr 1200 Loans Receivable   305,200
Cr 3000 Owner Capital      305,200
Dr 3000 Owner Capital       52,171   Principal already recovered
Cr 1200 Loans Receivable    52,171
```

**D — restatement of `LN260044`, dated today** (`loan_restatement`). The account
is chosen by the code from how the old record came onto the books — an opening
position, so 3000 and not the 1900 clearing account:

```
Cr 1200 Loans Receivable   229,329   Receivable withdrawn with the misstated record
Dr 3000 Owner Capital      229,329   Opening position funded before these books opened, withdrawn
```

**C — nothing.** Refusing `LN260001` and merging `CL26001` post no entries.

**1900 Loan Restatement Clearing is not used by any of this** and stays at zero,
because no record in scope was ever disbursed through the system. It would carry
the position only where the superseded loan had posted a real `loan_disbursement`.

### 7.3 Trial balance after — recommended treatment

| Account | Before | Movement | After |
|---|---:|---:|---:|
| 1010 Cash at Hand | 546,000 | — | **546,000** |
| 1020 MTN Mobile Money | 112,500 | — | **112,500** |
| 1030 Airtel Money | 651,000 | — | **651,000** |
| 1200 Loans Receivable | 7,540,609 | +673,375 | **8,213,984** |
| 1900 Restatement Clearing | 0 | — | **0** |
| 3000 Owner Capital (Cr) | 8,590,177 | +673,375 | **9,263,552** |
| 4100 Interest Income (Cr) | 259,932 | — | **259,932** |

Assets 9,523,484 = equity 9,263,552 + income 259,932. **In balance.**

Receivables move by A 246,510 + B 403,165 + D (253,029 − 229,329 = 23,700)
= **673,375**, which is exactly the three new net positions less the one
withdrawn. **Cash impact: nil. Income impact: nil.**

### 7.4 Trial balance after — the variant, if D's extra 30,000 was counter cash

Identical, except that one 30,000 arrives as a real receipt:

| Account | Before | Movement | After |
|---|---:|---:|---:|
| Cash (the channel it arrived in) | — | +30,000 | — |
| 1200 Loans Receivable | 7,540,609 | +673,375 | **8,213,984** |
| 3000 Owner Capital (Cr) | 8,590,177 | +699,461 | **9,289,638** |
| 4100 Interest Income (Cr) | 259,932 | +3,914 | **263,846** |

Assets 9,553,484 = equity 9,289,638 + income 263,846. **In balance.**
Receivables, the loan and the outstanding balance are unchanged; only where the
money sits differs.

### 7.5 For completeness — what `cash_already_paid_out` would do

Not recommended, and per §6 it would be refused by the cash control partway
through. Recorded so the choice is visible: cash −884,300 (three payouts of
273,900 / 434,700 / 305,200 against receipts of 31,500 / 38,000 / 60,000), income
+18,404, owner capital −229,329, receivables +673,375 as before. It balances
arithmetically at 8,639,184; it just is not what happened.

---

## 8. A defect in the restatement path, confirmed against production

Found while checking this reconciliation, and it bears on **D** specifically.

`restate_loan_agreement` sets the old loan's status to `restated` and posts the
withdrawal entry. It deliberately leaves everything else alone — the schedule,
the installments, the payments and therefore `loan_balances`, which continues to
report `LN260044` as owing **263,500** with 30,000 collected. That is the right
design: the withdrawn record has to keep answering for its own history.

The problem is on the reading side. Four paths do not exclude `restated`:

| Path | Behaviour after the restatement | Severity |
|---|---|---|
| `loan_portfolio_report` | unfiltered over `loans` — today it returns all 48 rows in all four statuses. The withdrawn record stays listed with its 263,500. | listing only |
| client report (`lib/data/reports.ts`, the per-client roll-up) | sums `total_outstanding` across a client's loans **with no status filter** — would show **D owing 554,500** instead of 291,000 | **material** |
| `collections_today` | joins `loan_installments` to `loans` and `loan_delinquency`, neither filtered by status — the withdrawn loan's remaining instalments stay on the daily sheet, so **D appears twice**, for 11,000 and for 10,000 | **material** |
| `payment_collection_totals`, "recent disbursements" on the dashboard | sum or list without regard to loan status — the carried 30,000 is counted on both records | cosmetic to moderate |

What is **not** affected, and was checked: `loan_aging` filters to
`active / grace_period / arrears`, so aging and `portfolio_at_risk` are clean;
the ledger and the trial balance are correct, because the withdrawal entry does
move the position; and `loan_balances` per loan is right on both records.

**Recommendation: settle this before the restatement runs.** Excluding
`restated` from those four paths is a small, additive change, and it is far
cheaper than explaining a doubled balance to a borrower. If the Owner prefers to
proceed first and fix after, that is a legitimate choice — but it should be a
choice, and the window should be short.

---

## 9. The UGX 100 rounding tolerance

`business_settings.agreed_total_tolerance_ugx` is **0** in production today.

### What actually needs it

Recomputed against each product ceiling, pro-rated on the collection span as the
production code now does:

| | Agreed interest | Ceiling at 1,500 bp | Over | Needs tolerance |
|---|---:|---:|---:|---|
| **A** | 41,100 | 41,085 (30 collections) | **+15** | yes |
| **B** | 65,300 | 67,379 (31 collections) | −2,079 | no |
| **C** | 22,500 | 22,500 (29 collections) | **0** — exactly on it | no |
| **D** | 45,800 | 54,936 (36 collections) | −9,136 | no |

**One agreement, fifteen shillings.** That is the entire case for the tolerance
in this reconciliation.

### What setting it to 100 would actually do

* It is a **flat shilling amount, not a percentage**, so it is far more permissive
  on a small loan than a large one: 100 against a 100,000 loan is 0.67% of the
  permitted interest; against a 20,000,000 loan it is 0.003%.
* It is **not confined to these corrections**. `approve_loan` consults the same
  setting, so raising it widens the price control on **all future lending**, not
  just on taking on historical agreements.
* Inside the tolerance, the difference is recorded on the take-on register but
  **no Owner authorisation and no written justification is captured** — the
  `loan_agreed_total_variances` row is written only when the figure exceeds
  ceiling *plus* tolerance.
* Absolute exposure is small: at most 100 per loan, so under 5,000 across a book
  this size.

### Recommendation

**Leave the tolerance at 0, and authorise A explicitly.** With the tolerance at
zero, registering A requires the Owner to supply a written reason and to hold
`loans:approve_total_variance`, and the function writes a
`loan_agreed_total_variances` row naming them, the calculated total, the agreed
total and the difference. For a fifteen-shilling rounding difference on one loan,
that record is worth more than the convenience of never being asked — and it
avoids widening a control over all future lending to solve a problem that has
arisen once.

If the Owner prefers 100 for operational ease, it is defensible and the exposure
is trivial; it should then be recorded as a deliberate decision with a review
date, and it is an Owner-only change (`settings:update`, held by one person).

### Owner approvals required, in full

| # | Act | Capability | Active holders |
|---|---|---|---:|
| 1 | The tolerance decision itself | `settings:update` | 1 |
| 2 | Authorise A's +15 in writing *(only while the tolerance is 0)* | `loans:approve_total_variance` | 1 |
| 3 | Register the three agreements | `loans:take_on` | 1 |
| 4 | Withdraw `LN260044` | `loans:restate` | 1 |
| 5 | The two merges | `clients:merge` | 1 |
| 6 | Refuse `LN260001` | `loans:approve` | 2 |
| 7 | The identity corrections | `clients:update` | 3 |
| 8 | Register B as a client | `clients:create` | 3 |

**Separation of duties will not block any of this, and that is worth stating
plainly.** Items 2–5 have exactly one active holder, so `sole_authorized_officer`
returns true and the functions proceed rather than refuse — including where the
same Owner created the record being corrected. Every register will record that
one person acted alone. That is the schema's deliberate choice for a single-Owner
business, not a gap, but the Owner should know that no second pair of eyes is
being applied by the system.

---

## 10. Still unanswered — these block specific steps, not the approval

1. **B's register row** — row 17 or row 26? It becomes her
   `legacy_source_reference` and cannot be changed afterwards. From the paper register.
2. **B's personal details** — sex, date of birth, occupation, village/area,
   district, telephone. None supplied, and no identity card was supplied for her.
3. **The actual collection dates** for the money already taken on A (31,500),
   B (38,000) and D (60,000). The take-on records each collection on the day it
   happened; the totals and the allocations do not change, but inventing dates
   would be inventing a record. If the daily dates are genuinely unknown, say so
   and they will be recorded as a single carried-over position instead.
4. **D's extra 30,000** — correction to the carried-over paid-to-date, or counter
   cash never recorded? §6. Changes the ledger, not the loan.
5. **Is collection seven days a week?** §5. Affects the final dates and how
   arrears read on Sundays and holidays.
6. **D's identity card**, so her identification number can be verified or corrected.
7. **The two released portal logins** — whether either borrower should get one
   back on the surviving file, and by what mechanism.
8. **A's guarantor** — the consent on the cancelled `LN260048` was signed on
   10 December. `take_on_existing_agreement` does not take a guarantor; whether
   one should be recorded against the new loan is a decision.

---

## 11. How this must be executed — there is no screen, and no shortcut

**None of the four workflows can be run from here, and none has a user interface.**

* `restate_loan_agreement`, `take_on_existing_agreement` and
  `merge_client_records` each refuse a caller the database cannot name:
  *"must be attributable to a named person, and this session resolves to none."*
  `current_profile_id()` resolves through `auth.uid()`, which is null for
  `service_role`, for the table owner and for this session. Verified against
  production: `current_profile_id()` returns null here. **An administrative SQL
  connection cannot perform these corrections — by design.**
* A search of `app/`, `lib/`, `components/` and `scripts/` finds **no caller** for
  any of the three. Only `find_possible_duplicate_clients` is wired up, in the
  registration duplicate warning. The implementation report records that there is
  no merge screen; the same is true of restatement and take-on.

So execution needs one of two things, and the choice is the Owner's:

1. **A thin authorised path** — a server action or an Owner-only console page that
   calls the three functions as the signed-in Owner, with the figures shown on
   screen before the call. Small, and it leaves the controls exactly where they
   are.
2. **An authenticated RPC** issued as the Owner's own session against PostgREST.
   No code to write, but no on-screen confirmation of the figures either.

What must **not** happen is the third option: writing the rows directly with an
administrative connection. Every protection discussed in this report — the
capability checks, the ceiling, the reconciliation assertions inside the
transaction, the append-only registers, the refusal to reverse an opening
position — lives in those functions. A direct write bypasses all of them and
leaves no register entry behind.

### Proposed order of work, once approved

1. Settle the tolerance (§9) and the four open questions that change money (§10 items 3, 4).
2. Decide on the `restated` read paths (§8).
3. Build or choose the execution path (§11).
4. Identity corrections on `CL26048` and `CL26045` (§3.4).
5. Refuse `LN260001`.
6. Merge `CL26001` → `CL26045`; merge `CL26048` → `CL26041`.
7. Complete `CL26041`'s profile.
8. Register B as a client.
9. Take on A, then B, then D — D last, because its call also performs the
   restatement of `LN260044` in the same transaction.
10. Re-read the trial balance and confirm it against §7.3, then re-run
    `npm run audit:money` and `scripts/certify-financial-reconciliation.mjs`.

Steps 4–9 touch production and happen only on explicit instruction, with the
figures restated on screen beforehand.

---

## 12. What this report did not do

* **No production record was created, modified or merged.** Read-only throughout.
* **No journal entry was posted.** The entries in §7 are proposals.
* **The rounding tolerance was not changed.** It is 0 in production.
* **No identity was merged and no identification number was altered.**
* **No name, identification number, telephone number, date of birth or address
  was written to this repository.** They are in the working annex, which
  `.gitignore` refuses.

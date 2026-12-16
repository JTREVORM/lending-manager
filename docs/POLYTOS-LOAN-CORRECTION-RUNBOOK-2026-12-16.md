# POLYTOS — authorised corrections, step by step, 2026-12-16

Companion to `POLYTOS-LOAN-CORRECTION-EXECUTION-PLAN-2026-12-16.md`, which
holds the analysis. This is the sequence to follow, signed in as the Owner.

**Authorised by the Owner on 16 December:** opening-position treatment for all
take-ons, global tolerance held at **0**, and specific authorisation for A's
UGX 15 rounding difference. Nothing else is authorised by this document.

Borrowers are **A**, **B**, **C**, **D**. **No name, identification number,
telephone number, date of birth or address appears in this repository**; the
values to type are in the working annex, `work/polytos-reconciliation-named-annex-2026-12-16.md`,
which `.gitignore` refuses.

**Execute in this order.** Steps 1–6 are ready. Step 7 is blocked, and §4 says
by what.

---

## 1. Correct C's surviving record — `/clients/{CL26045}/edit`

`cfb5540e-d3b8-483a-96b0-2303faf7c744`

| Field | Set to |
|---|---|
| Identification number | **clear it** — the number on this file is not this person's |
| Name | the card's spelling (annex, card 2) |
| Date of birth | from the card |
| Village / area | from the card |
| District | from the card |

Clearing the number is what lets the merge in step 3 carry the card-verified
number across. **Do not attach the identity document yet** — see step 5.

## 2. Refuse `LN260001` — `/loans/{a3ccb296-af00-48ff-8e28-34e8332c3406}`

Reject the pending application. It is the hand-entered version of the same
real loan that the cutover import brought in properly as `LN260045`;
completing it would put the debt on the books twice.

Reason to record: *the same agreement is already on the books as LN260045;
this duplicate application was entered 23 minutes before the cutover import.*

No ledger effect — it was never approved.

## 3. Merge C's records — `/clients/duplicates`

**Keep `CL26045`** (`cfb5540e-…`), **merge `CL26001`** (`1998b04a-39bb-4ef4-a85f-e29a3a36d521`).

Reason: *one borrower with two files; the card confirms CL26001's
identification number and date of birth, CL26045 holds the live agreement.*

The merge moves the card-verified number onto `CL26045`, moves `LN260001` and
`LN260045` onto it, and **releases the portal login** that `CL26001` held.

## 4. Correct A's duplicate, then merge — `/clients/{CL26048}/edit`, then `/clients/duplicates`

`CL26048` = `eca8124c-6d0a-4d69-a9d5-8adef99207c3`,
`CL26041` = `cfcfda36-6d0a-43bc-b161-6e4d8cd39c9b`

First set on **`CL26048`**, from the card (annex, card 1): name spelling, date
of birth, identification number. The merge refuses two records carrying
different numbers, and a merged record cannot be edited afterwards — so this
is the last chance.

Then merge: **keep `CL26041`**, **merge `CL26048`**.

Reason: *one borrower with two files; CL26041 carries the loan history,
CL26048 was opened in error on 10 December and carries the card details.*

This also releases a portal login.

## 5. Complete A's profile and attach both cards — `/clients/{CL26041}`

Sex, phone, occupation, village and district from the card and from what
`CL26048` held (annex). Date of birth and the number arrive with the merge.

**Only now attach the two identity documents**, to `CL26041` and `CL26045`.
Attaching either before its merge would have stranded the card-verified number
on the record being archived — the merge moves the number only where the
survivor holds neither a number nor a document.

## 6. Register A's running agreement — `/loans/existing`

| Field | Value |
|---|---|
| Source reference | *the Owner's label for the paper agreement* — see §3 below |
| Borrower | `CL26041` |
| Agreement date | **2026-12-09** |
| Principal | **273,900** |
| Agreed interest | **41,100** |
| Total repayable | **315,000** |
| Daily collection | **10,500** |
| Funding treatment | **Opening position** |
| Funding account | *(none — opening position takes no account)* |
| Collections already taken | one row: **2026-12-09**, **31,500** — see §2 |
| Rate authorisation | **required** — see below |

**The rate authorisation is the Owner's, and it is mandatory here.** The
`IL-LEGACY` ceiling on this agreement is 41,085 and the agreement charges
41,100. With the tolerance at 0 the take-on is refused outright unless this
field carries the Owner's written reason, and the Owner holds
`loans:approve_total_variance`. Suggested wording, to be put in the Owner's own
words:

> Interest of 41,100 exceeds the product ceiling of 41,085 by 15 shillings.
> The difference is rounding on a daily collection of 10,500 over 30 days and
> not a price the business set. The agreed figure is what the borrower signed
> on 9 December 2026 and what she is being collected on. Authorised as agreed.

The function writes a `loan_agreed_total_variances` row naming the authoriser,
the calculated total, the agreed total and the difference. **That record is the
point of holding the tolerance at zero**; it would not be written if the
tolerance were raised to absorb the 15.

Expected after: schedule of 30 collections, 10 Dec 2026 – 8 Jan 2027, 29 of
10,500 and a final 10,500; allocated 4,110 interest / 27,390 principal;
outstanding **283,500**.

## 7. Correct D's agreement — `/loans/{82d3b1ae-5884-4194-be2f-d27829ab16d6}/correct`

This is the correction screen, not the registration screen: it writes the
corrected loan and withdraws `LN260044` in the same transaction.

| Field | Value |
|---|---|
| Source reference | *the Owner's label* — see §3 |
| Agreement date | **2026-12-01** |
| Principal | **305,200** |
| Agreed interest | **45,800** |
| Total repayable | **351,000** |
| Daily collection | **10,000** |
| Funding treatment | **Opening position** |
| Collections already taken | one row: **2026-12-01**, **60,000** — see §2 |
| Rate authorisation | *(blank — ceiling 54,936, agreement 45,800)* |
| Reason | see below |

Reason to record, written onto both loans:

> LN260044 was imported from the paper register with the wrong figures:
> 255,000 principal, 38,500 interest, 293,500 total against an agreement of
> 305,200 / 45,800 / 351,000 dated 1 December 2026, and 30,000 collected
> against 60,000 actually taken. On the imported schedule the loan would have
> reported itself fully repaid with 57,500 still owed.

**The 60,000 must be on this form.** `restate_loan_agreement` refuses to
withdraw `LN260044` unless the corrected loan already carries everything the
old record collected — the 30,000 already posted is included in the 60,000, so
entering 60,000 carries it and does **not** duplicate it. Do not afterwards
re-record that 30,000 as a payment.

Expected after: schedule of 36 collections, 2 Dec 2026 – 6 Jan 2027, 35 of
10,000 and a final 1,000; allocated 7,829 interest / 52,171 principal;
outstanding **291,000**. `LN260044` becomes `restated`, keeps its own history,
and leaves the collection sheet and the client roll-up.

---

## §2. The collection dates, and why each is a single row

The daily dates behind A's 31,500 and D's 60,000 are not known, and they were
not invented. The reconciliation report's sanctioned alternative is used
instead: **each is recorded as one carried-over position** rather than as a
guessed series of daily receipts.

The date on that row is a record-keeping date, not a cash date. Under
opening-position treatment these rows post **no cash leg and no income leg** —
they are carried-forward positions, not receipts — so the date changes nothing
in the ledger, on any till, or on any day's collection figures. The agreement
date is used because it is the earliest the function accepts and it reads
correctly as *the position as at the agreement*.

The totals and the interest/principal allocation are **identical** whether the
money is entered as one row or as the real daily rows, because allocation runs
on the cumulative amount. So if the daily dates are later found in the paper
register, nothing financial needs redoing.

C's record carries no collections at all — 0 collected is correct and
confirmed.

## §3. The source reference, which the Owner chooses

`take_on_existing_agreement` is idempotent on this string and it cannot be
changed afterwards. Neither of these two agreements is a cutover register row:
A's was agreed on 9 December, after the cutover, and D's row 46 is already
spent on the record being superseded. So the reference is a **label the
business assigns to the paper agreement**, not a fact to be looked up, and it
should be whatever identifies that agreement in the agreement or receipt book.

If the book has no reference of its own, this convention is self-describing,
unique, and claims no register row it cannot evidence:

* A — `paper-agreement:2026-12-09:CL26041`
* D — `paper-agreement:2026-12-01:CL26044`

**Do not** use `xlsx:Sheet1:row17` or `row26` for anything. Those are B's
candidate rows and which one is hers is unknown; using one would assert
something nobody has checked.

## §4. B is blocked, and not by a judgement call

**B cannot be registered yet.** `createClientSchema` requires all six personal
fields — sex, date of birth, telephone, occupation, village or area, district —
and **none of them has been supplied**. The relaxed schema that permits blanks
applies only to *editing* a record that is already incomplete; there is no live
path that creates one, and the 41 incomplete records in the register came from
the one-off cutover import, not from a screen.

So B's registration waits on those six fields, and nothing about it can be
started in the meantime. Her agreement is unaffected and still reconciles:
434,700 / 65,300 / 500,000, 38,000 collected, **462,000 outstanding**, 31
collections of 16,500 with a final 5,000.

Her `legacy_source_reference` — row 17 or row 26 — is still unconfirmed and
must come off the paper register before she is created, because it cannot be
changed afterwards. If it cannot be established, leave it empty rather than
guess: she is being registered as a new client, not re-imported.

---

## After the last step

1. Re-read the trial balance and confirm it against §6 of the execution plan.
2. `npm run audit:money`.
3. `DATABASE_URL=... node scripts/certify-financial-reconciliation.mjs`.
4. Confirm `LN260044` is gone from the daily collection sheet and that D's
   client roll-up reads 291,000, not 554,500.

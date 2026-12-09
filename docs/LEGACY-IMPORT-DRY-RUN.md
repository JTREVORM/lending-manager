# Legacy client and loan import — dry run and exception report

Source: `New_Microsoft_Excel_Worksheet.xlsx`, sheet `Sheet1`, rows 2–50 (49 data rows).  
Target: Polytos production (`polytos-management-system`).  
Prepared: 2026-12-09. **Nothing has been written to production.**

---

## 1. Dry-run totals

| Figure | All 49 rows as recorded | Valid — ready to import | Held for correction |
|---|---:|---:|---:|
| Clients | 49 | 27 | 22 |
| Active loans | 49 | 27 | 22 |
| Total original principal | UGX 13,040,000 | UGX 7,100,000 | UGX 5,940,000 |
| Total agreed interest | UGX 2,976,500 | UGX 1,781,000 | UGX 1,195,500 |
| Total contractual repayment | UGX 19,771,500 | UGX 8,881,000 | UGX 10,890,500 |
| Total historical repayments | UGX 5,251,500 | UGX 2,716,000 | UGX 2,535,500 |
| Total outstanding balance | UGX 10,005,400 | UGX 6,165,000 | UGX 3,840,400 |

**Records ready for import:** 27 loans for 27 clients.  
**Records requiring correction:** 22.

Reconciliation of the valid set (every identity holds exactly):

- principal 7,100,000 + interest 1,781,000 = **8,881,000** = total contractual repayment recorded (8,881,000) ✔
- total 8,881,000 − repaid 2,716,000 = **6,165,000** = outstanding balance recorded (6,165,000) ✔

The *all 49 rows* column does **not** reconcile (13,040,000 + 2,976,500 = 16,016,500 against a
recorded total of 19,771,500). That gap is the corruption itemised in section 2, not a rounding issue.

---

## 2. Exception report — records held back

Severity: **HOLD** = will not be imported until the Secretary confirms the figure.
**REVIEW** = imports as recorded, but somebody should look.

### Row 2 — Nalemu Johaimu  (2026-10-10)

| principal | interest | total | daily | paid | balance |
|---|---|---|---|---|---|
| 300,000 | 67,500 | 367,500 | 6,000 | 323,500 | 56,000 |

- **HOLD — balance does not reconcile:** total 367,500 - paid 323,500 = 44,000, but balance recorded is 56,000 (out by +12,000)

### Row 4 — Tumusiime Godfrey  (2026-10-22)

| principal | interest | total | daily | paid | balance |
|---|---|---|---|---|---|
| 50,000 | 150,000 | 650,000 | 10,500 | 304,500 | 345,500 |

- **HOLD — totals do not add up:** principal 50,000 + interest 150,000 = 200,000, but total recorded is 650,000 (out by +450,000)
- *Arithmetic observation (not a correction): a principal of 500,000 would make the row add up.*

### Row 8 — Biira Racheal  (2026-10-28)

| principal | interest | total | daily | paid | balance |
|---|---|---|---|---|---|
| 300,000 | 90,000 | 390,000 | 6,500 | (blank) | 210,000 |

- **HOLD — missing/malformed:** Total already paid: blank

### Row 12 — Namutebi Hadijah  (2026-11-02)

| principal | interest | total | daily | paid | balance |
|---|---|---|---|---|---|
| 100,000 | 15,000 | 115,000 | 4,000 | ???? | ??? |

- **HOLD — missing/malformed:** Total already paid: placeholder "????"
- **HOLD — missing/malformed:** Outstanding balance: placeholder "???"
- **REVIEW — possible duplicate client:** name also appears on row 48

### Row 15 — Namayanja Lovisa  (2026-11-06)

| principal | interest | total | daily | paid | balance |
|---|---|---|---|---|---|
| 500,000 | 75,000 | 575,000 | 19,000 | 120,000 | 110,000 |

- **HOLD — balance does not reconcile:** total 575,000 - paid 120,000 = 455,000, but balance recorded is 110,000 (out by -345,000)

### Row 16 — Namgobi Hadijja  (2026-11-06)

| principal | interest | total | daily | paid | balance |
|---|---|---|---|---|---|
| 200,000 | 60,000 | 260,000 | 107,500 | 107,500 | 152,500 |

- **HOLD — unusual daily repayment:** daily 107,500 against a total of 260,000 implies the whole loan clears in 2.4 days
- **HOLD — unusual daily repayment:** daily repayment 107,500 is identical to the total already paid — the daily figure looks like a copy of the paid column

### Row 17 — Kibaya Zalimo  (2026-11-06)

| principal | interest | total | daily | paid | balance |
|---|---|---|---|---|---|
| 50,000 | 7,500 | 57,500 | 52,000 | 52,000 | 5,500 |

- **HOLD — unusual daily repayment:** daily 52,000 against a total of 57,500 implies the whole loan clears in 1.1 days
- **HOLD — unusual daily repayment:** daily repayment 52,000 is identical to the total already paid — the daily figure looks like a copy of the paid column

### Row 18 — Nimusima Evas  (2026-11-06)

| principal | interest | total | daily | paid | balance |
|---|---|---|---|---|---|
| 300,000 | 90,000 | 390,000 | 249,000 | 249,000 | 141,000 |

- **HOLD — unusual daily repayment:** daily 249,000 against a total of 390,000 implies the whole loan clears in 1.6 days
- **HOLD — unusual daily repayment:** daily repayment 249,000 is identical to the total already paid — the daily figure looks like a copy of the paid column

### Row 25 — Nanyonga Hadija  (2026-11-10)

| principal | interest | total | daily | paid | balance |
|---|---|---|---|---|---|
| 150,000 | 22,500 | 172,500 | 6,000 | ????? | ? |

- **HOLD — missing/malformed:** Total already paid: placeholder "?????"
- **HOLD — missing/malformed:** Outstanding balance: placeholder "?"

### Row 26 — NIYIBIZI George  (2026-11-11)

| principal | interest | total | daily | paid | balance |
|---|---|---|---|---|---|
| 100,000 | 15,000 | 115,000 | 4,000 | ????? | ? |

- **HOLD — missing/malformed:** Total already paid: placeholder "?????"
- **HOLD — missing/malformed:** Outstanding balance: placeholder "?"

### Row 28 — Mukyala Prossy  (2026-11-13)

| principal | interest | total | daily | paid | balance |
|---|---|---|---|---|---|
| 210,000 | 27,000 | 237,000 | 8,000 | 310,000 | 206,000 |

- **HOLD — balance does not reconcile:** total 237,000 - paid 310,000 = -73,000, but balance recorded is 206,000 (out by +279,000)
- **HOLD — paid exceeds the contract:** already paid 310,000 is more than the total repayable 237,000 (by 73,000)

### Row 31 — Nakabugo AMINAh  (2026-11-17)

| principal | interest | total | daily | paid | balance |
|---|---|---|---|---|---|
| 1,500,000 | 22,500 | 172,500 | 6,000 | 28,000 | 144,500 |

- **HOLD — totals do not add up:** principal 1,500,000 + interest 22,500 = 1,522,500, but total recorded is 172,500 (out by -1,350,000)
- *Arithmetic observation (not a correction): a principal of 150,000 would make the row add up.*

### Row 33 — Onyango Robert  (2026-11-18)

| principal | interest | total | daily | paid | balance |
|---|---|---|---|---|---|
| 1OO000 | 15,000 | 115,000 | 4,000 | 56,000 | 59,000 |

- **HOLD — missing/malformed:** Original principal: non-numeric characters (reads as "1OO000"; digits intended are probably 100000)

### Row 36 — Yesco Grace  (2026-11-21)

| principal | interest | total | daily | paid | balance |
|---|---|---|---|---|---|
| 300,000 | 90,000 | 3,900,000 | 6,000 | 158,500 | (blank) |

- **HOLD — missing/malformed:** Outstanding balance: blank
- **HOLD — totals do not add up:** principal 300,000 + interest 90,000 = 390,000, but total recorded is 3,900,000 (out by +3,510,000)
- **REVIEW — unusual daily repayment:** daily 6,000 against a total of 3,900,000 implies 650 days (over 6 months)
- *Arithmetic observation (not a correction): a principal of 3,810,000 would make the row add up.*

### Row 38 — Mpango Lillian  (2026-11-22)

| principal | interest | total | daily | paid | balance |
|---|---|---|---|---|---|
| 500,000 | 50,000 | 650,000 | 11,000 | 51,000 | 59,900 |

- **HOLD — totals do not add up:** principal 500,000 + interest 50,000 = 550,000, but total recorded is 650,000 (out by +100,000)
- **HOLD — balance does not reconcile:** total 650,000 - paid 51,000 = 599,000, but balance recorded is 59,900 (out by -539,100)
- *Arithmetic observation (not a correction): a principal of 600,000 would make the row add up.*

### Row 42 — Kakayi ANNET  (2026-11-24)

| principal | interest | total | daily | paid | balance |
|---|---|---|---|---|---|
| 80,000 | 32,500 | 112,500 | 12,500 | 48,000 | 1,012,500 |

- **HOLD — balance does not reconcile:** total 112,500 - paid 48,000 = 64,500, but balance recorded is 1,012,500 (out by +948,000)
- **HOLD — balance exceeds the contract:** balance 1,012,500 is more than the total repayable 112,500

### Row 43 — Nakazibwe Justine  (2026-11-28)

| principal | interest | total | daily | paid | balance |
|---|---|---|---|---|---|
| 150,000 | 22,500 | 172,500 | 6,000 | 18,000 | 124,500 |

- **HOLD — balance does not reconcile:** total 172,500 - paid 18,000 = 154,500, but balance recorded is 124,500 (out by -30,000)

### Row 44 — Nakayiza Cissy  (2026-11-30)

| principal | interest | total | daily | paid | balance |
|---|---|---|---|---|---|
| 150,000 | 22,500 | 172,500 | 6,000 | 180,000 | 154,500 |

- **HOLD — balance does not reconcile:** total 172,500 - paid 180,000 = -7,500, but balance recorded is 154,500 (out by +162,000)
- **HOLD — paid exceeds the contract:** already paid 180,000 is more than the total repayable 172,500 (by 7,500)

### Row 46 — Nakyanzi juliet  (2026-12-01)

| principal | interest | total | daily | paid | balance |
|---|---|---|---|---|---|
| 250,000 | 43,500 | 293,500 | 10,000 | 403,500 | 321,000 |

- **HOLD — balance does not reconcile:** total 293,500 - paid 403,500 = -110,000, but balance recorded is 321,000 (out by +431,000)
- **HOLD — paid exceeds the contract:** already paid 403,500 is more than the total repayable 293,500 (by 110,000)
- **HOLD — balance exceeds the contract:** balance 321,000 is more than the total repayable 293,500

### Row 47 — IAN CYRINUO  (2026-12-01)

| principal | interest | total | daily | paid | balance |
|---|---|---|---|---|---|
| 150,000 | 22,500 | 172,500 | 6,000 | (blank) | (blank) |

- **HOLD — missing/malformed:** Total already paid: blank
- **HOLD — missing/malformed:** Outstanding balance: blank

### Row 48 — NAMUTEBI Hadijah  (2026-12-02)

| principal | interest | total | daily | paid | balance |
|---|---|---|---|---|---|
| 100,000 | 105,000 | 1,150,000 | 4,000 | 16,000 | 99,000 |

- **HOLD — totals do not add up:** principal 100,000 + interest 105,000 = 205,000, but total recorded is 1,150,000 (out by +945,000)
- **HOLD — balance does not reconcile:** total 1,150,000 - paid 16,000 = 1,134,000, but balance recorded is 99,000 (out by -1,035,000)
- **REVIEW — unusual daily repayment:** daily 4,000 against a total of 1,150,000 implies 288 days (over 6 months)
- **REVIEW — possible duplicate client:** name also appears on row 12
- *Arithmetic observation (not a correction): a principal of 1,045,000 would make the row add up.*

### Row 50 — Tukahirwa Agnes  (2026-12-03)

| principal | interest | total | daily | paid | balance |
|---|---|---|---|---|---|
| 500,000 | 150,000 | 650,000 | 11,000 | 110,000 | 639,000 |

- **HOLD — balance does not reconcile:** total 650,000 - paid 110,000 = 540,000, but balance recorded is 639,000 (out by +99,000)

---

## 3. Records that pass every check

| Row | Client | Loan date | Principal | Interest | Total | Daily | Paid | Balance |
|---:|---|---|---:|---:|---:|---:|---:|---:|
| 3 | Muwanguzi Bejamin | 2026-10-20 | 250,000 | 75,000 | 325,000 | 5,500 | 103,500 | 221,500 |
| 5 | Nabatta Shamim | 2026-10-22 | 150,000 | 22,500 | 172,500 | 6,000 | 111,000 | 61,500 |
| 6 | Nakato Safia | 2026-10-23 | 150,000 | 22,500 | 172,500 | 6,000 | 56,000 | 116,500 |
| 7 | Nansubuga Justine | 2026-10-28 | 150,000 | 22,500 | 172,500 | 6,000 | 101,000 | 71,500 |
| 9 | Namakula Grace | 2026-10-29 | 150,000 | 22,500 | 172,500 | 6,000 | 54,000 | 118,500 |
| 10 | Nalweyiso Precious | 2026-10-29 | 300,000 | 90,000 | 390,000 | 6,500 | 93,000 | 297,000 |
| 11 | Kabalodi Annet | 2026-11-02 | 300,000 | 90,000 | 390,000 | 6,500 | 70,500 | 319,500 |
| 13 | Namukasa Jane | 2026-11-03 | 300,000 | 90,000 | 390,000 | 6,500 | 178,500 | 211,500 |
| 14 | Nasolo Sofia | 2026-11-06 | 200,000 | 60,000 | 260,000 | 4,500 | 76,500 | 183,500 |
| 19 | Galiwango STEVEN | 2026-11-08 | 160,000 | 35,000 | 195,000 | 3,500 | 68,000 | 127,000 |
| 20 | Waiswa Muwada | 2026-11-08 | 150,000 | 22,500 | 172,500 | 6,000 | 108,000 | 64,500 |
| 21 | Kyakuwaire Olivia | 2026-11-09 | 500,000 | 112,500 | 612,500 | 10,500 | 220,500 | 392,000 |
| 22 | Birungi Gorret | 2026-11-09 | 150,000 | 22,500 | 172,500 | 6,000 | 28,000 | 144,500 |
| 23 | Tebeweka Sharifah | 2026-11-09 | 400,000 | 180,000 | 580,000 | 6,500 | 132,000 | 448,000 |
| 24 | Nakayiza Justine | 2026-11-10 | 300,000 | 90,000 | 390,000 | 6,500 | 166,500 | 223,500 |
| 27 | Kanayaka Sharon | 2026-11-11 | 120,000 | 15,000 | 135,000 | 4,500 | 84,500 | 50,500 |
| 29 | Nabeeta Charles | 2026-11-13 | 600,000 | 150,000 | 750,000 | 12,500 | 275,000 | 475,000 |
| 30 | Kayooza jenifer | 2026-11-16 | 300,000 | 45,000 | 345,000 | 11,500 | 207,500 | 137,500 |
| 32 | KYEYUNE AIDAH | 2026-11-17 | 150,000 | 22,500 | 172,500 | 6,000 | 94,000 | 78,500 |
| 34 | MPOYA PAUL | 2026-11-18 | 150,000 | 22,500 | 172,500 | 6,000 | 42,000 | 130,500 |
| 35 | Nakyazi Justine | 2026-11-19 | 300,000 | 67,500 | 367,500 | 6,000 | 68,500 | 299,000 |
| 37 | Ainebyona mathew | 2026-11-21 | 200,000 | 60,000 | 260,000 | 4,500 | 64,500 | 195,500 |
| 39 | Mbabazi scovia | 2026-11-23 | 500,000 | 150,000 | 650,000 | 11,000 | 132,000 | 518,000 |
| 40 | Nakyeyune prossy | 2026-11-23 | 150,000 | 22,500 | 172,500 | 6,000 | 83,000 | 89,500 |
| 41 | Nakibule betty | 2026-11-24 | 300,000 | 90,000 | 390,000 | 6,500 | 67,000 | 323,000 |
| 45 | Mubiru Richard | 2026-12-01 | 220,000 | 66,000 | 286,000 | 5,000 | 15,000 | 271,000 |
| 49 | NANTONGO ALLEN | 2026-12-02 | 500,000 | 112,500 | 612,500 | 10,500 | 16,000 | 596,500 |
---

## 4. What the system can and cannot accept today

I inspected the live production database (`polytos-management-system`) and the
migration history. Production is **empty of business data**: 0 clients, 0 loans,
0 payments, 0 journal entries. One branch (Head Office), 3 profiles, 6 loan
products, the full chart of accounts. So this is a clean cutover, not a merge.

### 4.1 There is no legacy-loan or opening-balance loan workflow

The brief asked me to use one if it exists. It does not. What exists is:

- **`IL-LEGACY` — "Individual Loan (migrated)"**, an inactive loan product
  created by `20261012000200_loan_products.sql` precisely so that a loan agreed
  before the system existed can name what it actually was. This is the right
  label for these 49 loans and the import should use it.
- **`journal_entries.source_type = 'opening_balance'`**, a permitted journal
  source used today only for introducing capital.
- **`backfill_ledger_history()`**, which derives journals from loans and
  payments already recorded.

There is no function that creates an existing active loan, and no concept of a
loan whose repayment history predates the system. A search of production for
any routine named `%legacy%`, `%import%`, `%opening%` or `%migrat%` returns
`backfill_ledger_history` and nothing else.

### 4.2 Four hard blockers

**(a) A client record cannot be registered without personal data the file does
not contain.** `public.clients` requires, NOT NULL and format-checked:

| Column | Constraint | In the Excel? |
|---|---|---|
| `full_name` | 2–120 chars | yes |
| `phone` | `^\+256[0-9]{9}$` | **no** |
| `sex` | `female` or `male` | **no** |
| `date_of_birth` | NOT NULL, at least 18 years ago | **no** |
| `occupation` | not blank | **no** |
| `village_area` | not blank | **no** |
| `district` | not blank | **no** |

The NIN is already optional — it lives in `client_identities`, nullable, and
leaving it empty needs no change. The brief says to leave telephone empty and
invent nothing. Six NOT NULL columns stand in the way, not one. Registering
these 27 clients therefore requires **either** a schema change that admits an
incomplete legacy client, **or** the missing details before import.

`loan_client_snapshots` repeats the same six NOT NULL columns, and a loan
cannot carry its origination snapshot without them, so any relaxation has to
cover both tables.

Consequence to note either way: the Secretary's client edit form
(`lib/validation/client.ts`) validates the **whole** record, so to fill in one
phone number later they must supply all six fields in that one submission.
Partial completion is not currently possible through the interface.

**(b) The agreed interest cannot be expressed by the live calculator.** Every
loan in the system is `reducing_balance_monthly`, and `approve_loan` computes
`total_interest` from the rate and term through
`calculate_loan_breakdown`. The Excel figures are flat charges — 15%, 22.5%,
30%, 45% of principal across the file — that no reducing-balance computation
reproduces. Preserving the agreed terms, as the brief requires, means writing
the agreed `total_interest` and `total_expected_repayment` directly rather than
letting the engine derive them.

This is structurally possible without weakening anything: `loan_periods`
enforces only the two arithmetic identities (`closing = opening − portion`,
`obligation = portion + interest`), so one contractual period carrying
`opening_principal = principal`, `principal_portion = principal`,
`interest = the agreed interest`, `closing_principal = 0` is a valid and
truthful record of a flat agreement. But it needs a dedicated write path;
`approve_loan` will not do it.

**(c) Disbursement deducts cash, and production has none.**
`disburse_loan` → `post_disbursement_journal` debits the branch till by the
principal, and `20261120000400_no_unfunded_payouts.sql` adds both an explicit
`assert_cash_funds_available` check and a deferred constraint trigger
(`journal_lines_assert_funded`) that refuses at commit any line taking a cash
account below zero. Disbursing these 49 loans through the normal path would
attempt to remove UGX 13,040,000 from a till holding nothing, and would be
refused. It is also exactly what the brief forbids. The import must not call
it.

**(d) Posting the historical repayments as payments would create cash and
income that never happened.** Balances in this system are **derived**, not
stored: `loan_balances` and `loan_installment_coverage` compute everything from
posted `loan_payments` and their `payment_allocations`. There is no
`amount_paid` column anywhere. So "total already paid" can only be represented
by payment rows — but `post_payment` calls `post_repayment_journal`, which
debits a cash account and credits **4100 Interest Income**. Running the 27 valid
rows through it would add UGX 2,716,000 of cash that is not in the till and
recognise UGX ~540,000 of historical interest as current-period income.

### 4.3 The shape a correct import has to take

Stated so that approving it means something:

1. **Clients** — registered with their recorded name, `IL-LEGACY`-era
   provenance, `profile_id` NULL (no login created, per the brief), NIN left
   empty in `client_identities`, and the six fields above either supplied by the
   Secretary or admitted as empty by an explicit legacy allowance.
2. **Loans** — written at status `active` under product `IL-LEGACY`, carrying
   the recorded loan date, the agreed principal, the agreed interest and the
   agreed total, with one contractual period expressing the flat charge, and
   `repayment_frequency = 'daily'`.
3. **Collection schedule** — installments at the agreed daily amount until the
   agreed total is reached, the final one carrying the remainder, dated forward
   from the original loan date. This is derived from the agreed terms, not
   invented.
4. **Repayments already made** — one opening-position record per loan for the
   recorded paid-to-date, allocated across the earliest installments in order
   using each installment's own scheduled principal/interest split. No
   historical payment dates are invented and no allocation is guessed: the split
   is a mechanical consequence of the agreed schedule. This record must be
   **flagged** so that collections, cash and income reports exclude it — which
   means a new marker column on `loan_payments`.
5. **Accounting** — one `opening_balance` journal entry: **Dr 1200 Loans
   Receivable** by the total outstanding (UGX 6,165,000 for the valid set),
   **Cr 3000 Owner Capital**. No cash leg, no income leg. Historical
   disbursements never touch current capital and historical repayments are
   never current income, as required.
6. **Idempotency** — a stable natural key per imported loan (source row +
   recorded figures) with a unique index, so a repeated run inserts nothing
   rather than duplicating a client, a loan or a journal entry.
7. **`backfill_ledger_history()` must be taught to skip legacy loans.** As it
   stands, if anyone runs it after the import it will post a disbursement
   journal for every imported loan and a repayment journal for every imported
   payment — precisely the cash deduction and income recognition this design
   avoids. Today it would fail loudly (the funding trigger would refuse the
   negative till) rather than corrupt silently, but leaving that trap armed in
   production would be irresponsible.

Items 1, 4 and 7 are schema changes to a certified production system. They need
the Owner's authorisation, not mine.

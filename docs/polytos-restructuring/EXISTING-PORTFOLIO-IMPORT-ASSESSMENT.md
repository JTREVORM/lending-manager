# POLYTOS — Existing Customer Portfolio Import: Assessment and Proposal

Prepared 6 December 2026, against `polytos-customer-lending` at `fcb53d7` and the combined
Track A + Track B schema (250 migrations).

**This is an assessment. No import module was built, and §7 of the work order asks that none
be.** The proposal in Part B is for approval, not a record of work done.

---

# Part A — What exists today

## A.1 The finding, stated plainly

**There is no import capability of any kind.** Not partial, not internal, not a script.
Measured on the combined schema and both branches:

| Looked for | Found |
| --- | --- |
| A spreadsheet library (`xlsx`, `exceljs`, `csv-parse`, `papaparse`) in `package.json` | **none** |
| A route, page or screen under any path matching `*import*` | **none** |
| A script under `scripts/` matching import, data-migration or backfill | **none** |
| A database function matching `%import%`, `%opening%` or `%backfill%` | **none** |
| A capability in `lib/permissions/permissions.ts` governing import | **none** |

Export exists and is mature — `lib/reports/csv.ts`, `lib/reports/export.ts`, and CSV routes for
the trial balance and the agency reports. The data path is **one-way, outward**.

## A.2 What an import would have to go through, and why it cannot use the ordinary path

Every financial fact in this system is created by a posting function, and those functions are
built to record *what is happening now*:

- `disburse_loan(p_loan_id)` — **takes no date.** The entry date comes from
  `business_date()`. There is no parameter through which a historical disbursement date could
  be supplied.
- `approve_loan(p_loan_id)` — the same shape.
- The cash side is real: a disbursement moves money out of a cash account and a repayment moves
  money in. Importing three years of a client's repayments through the ordinary path would post
  three years of cash movements dated today.

This is exactly the outcome §7 forbids: *"Historical loan disbursements and repayments must
never be treated as newly occurring financial transactions."* **The ordinary posting path
cannot be used for an import, at all.** That is not a gap in the posting functions; it is what
makes them trustworthy.

## A.3 The one thing the ledger already has

`journal_entries.source_type` already admits **`opening_balance`**, and
`JOURNAL_SOURCE_LABELS` in `lib/domain/finance.ts` already renders it as "Opening balance" on
the general ledger. `journal_entries.entry_date` is a plain `date` with no not-in-the-past
constraint, so a dated opening entry is representable.

**But nothing creates one.** No function posts an `opening_balance` entry and no screen offers
it. The ledger has the vocabulary for an opening balance and no mechanism for one. That is the
foundation an import would be built on, and it is the right one: an opening balance is an
assertion about a position carried in, not a transaction that occurred.

## A.4 Per item the work order names

| What must be imported | Can it be today? | What it would need |
| --- | --- | --- |
| Existing clients | No | `clients` + optional `profiles`/`auth.users` for a portal login. The registration path exists (`/clients/new`) and is per-client, through a browser, with a photo and an ID. Viable for 20 clients; not for 2,000. |
| Existing members | No | A membership needs a **posted registration fee** and a **verified acceptance of terms** before `pending → active` (ADR-050). An import must create both as historical records, not as today's fee receipt. |
| Active loans | No | A loan carries product, principal, rate, term, cadence, approval and disbursement. The import must set them *and* a schedule consistent with repayments already made. |
| Historical repayments | No, and must never use `record_payment` | They are the reason this needs its own path (§A.2). |
| Outstanding principal and interest | No | Derivable from the schedule if the schedule is imported correctly; it must not be asserted independently, or the two will disagree. |
| Remaining repayment schedules | No | `loan_schedules` rows with the already-paid instalments marked paid. The generator produces schedules from the loan's terms and the monthly convention (D14) — so the convention must be answered *before* any import, or the generated dates will not match the agreements. |
| Savings balances | No | A balance is the sum of `savings_transactions`. Importing a balance without transactions leaves a savings account whose history is empty and whose qualifying months cannot be computed — and qualifying months decide member-loan eligibility. |
| Opening financial balances | No | The `opening_balance` source type (§A.3), with no mechanism. |

## A.5 Two constraints that will shape any import, found while assessing

**The monthly repayment convention is write-once (D14) and must be answered first.**
`repayment_frequencies.monthly.month_anchor` ships NULL and can be set once. Every monthly
schedule the system generates depends on it. An import of active monthly loans whose real
collection dates follow one convention, into an installation that answered the other, produces
schedules that disagree with the borrowers' agreements and cannot be corrected by changing the
setting afterwards. **Answering the convention is a precondition of the import, not a step in
it.**

**Membership terms must exist before members are imported.** A membership freezes the policy
version it was enrolled under, and `membership_terms_are_accepted()` compares an acceptance
against *that* version. Importing members before the business's terms are recorded would pin
the whole imported book to whichever draft happened to be the baseline.

---

# Part B — Proposal, for approval

Nothing here is built. Each item is a decision for the client.

## B.1 Shape

A **staged import**, not a direct write:

1. **Upload.** An Owner uploads a workbook. It is stored as a private object (the storage path
   that Track A verified against real object storage — see `evidence/document-storage/`).
2. **Parse into a staging table.** `portfolio_import_batches` and
   `portfolio_import_rows`: every row of the workbook, as text, with its sheet and row number,
   untouched. Nothing is interpreted yet.
3. **Validate and report.** Every rule is checked and the result is a report the Owner reads:
   row 412 has a phone that is already a client's, row 88's repayments exceed its principal,
   sheet "Loans" references a product that does not exist. **No partial import.** A batch is
   either accepted whole or rejected whole.
4. **Dry run.** The batch is posted into a transaction, the trial balance and each client's
   position are computed, the result is shown, and the transaction is **rolled back**. The
   Owner sees the exact accounting consequence before anything is kept.
5. **Commit.** One transaction, one `portfolio_import_batches` row, every created record
   carrying that batch's id.
6. **Reverse.** A batch can be reversed as a whole, by the reversal mechanism the ledger
   already uses — never by deletion.

## B.2 How history is recorded, so that it is not a new transaction

- Loans are created **directly**, not through `create_loan_application` → `approve_loan` →
  `disburse_loan`, with their real dates, and marked `source = 'import'`.
- The **only** ledger entries the import posts are `opening_balance` entries, dated at the
  import's opening date, asserting the position carried in: loans receivable, savings payable,
  cash. **No `loan_disbursement` and no `loan_repayment` entry is ever written by an import.**
- Historical repayments are recorded as **schedule state** — which instalments are settled and
  when — and as `loan_payments` rows marked imported and excluded from cash reconciliation,
  not as journal entries. A repayment that happened before the system existed moved cash the
  system never held.
- The arithmetic that must hold, and should be asserted in the dry run:
  `opening loans receivable = Σ (principal outstanding)`, `opening savings payable = Σ (savings
  balances)`, and the opening entry balances to zero against an equity/opening-position account.

## B.3 Accounting risks, ranked

1. **Double-counting cash.** The import's whole purpose is to record positions without moving
   money. If a single historical repayment reaches `record_payment`, the cash accounts gain
   money that never arrived. *Mitigation:* the import must not have `payments:create`; it needs
   its own capability, and the posting functions should stay out of its path entirely.
2. **An opening balance that does not balance.** *Mitigation:* the existing deferred
   `journal_entries_assert_balanced` trigger already refuses an unbalanced entry; the dry run
   surfaces it before the commit rather than at it.
3. **Schedules that disagree with the agreements.** §A.5. *Mitigation:* answer the convention
   first; have the dry run print, for a sample of imported loans, the next three collection
   dates beside the dates in the workbook.
4. **Interest recognised twice.** Interest already earned before the opening date belongs to
   the opening position, not to income after it. *Mitigation:* the opening entry must split
   principal from accrued interest, and the workbook must ask for them separately rather than
   as one "balance".
5. **Savings with a balance and no history.** §A.4. *Mitigation:* require per-month
   contribution history for any member who might borrow against savings, or import a balance
   with an explicit "qualifying months as at the opening date" figure and record that it was
   asserted rather than computed.
6. **Identity collisions.** A client in the workbook who is already registered. *Mitigation:*
   validation refuses the batch and names the rows; never merge silently.
7. **An import nobody can audit.** *Mitigation:* every record carries its batch id and its
   workbook row number, and the uploaded file is retained as the evidence of what was asserted.

## B.4 Security

- A new capability, `portfolio:import`, held by the **Owner only**. Not `settings:update` and
  not `payments:create`.
- The workbook contains every client's name, phone and financial position: it is the most
  sensitive file this system will ever hold. Private bucket, signed URLs only, and the same
  refusals Track A verified for client documents.
- Rate-limited like the other high-value actions in `lib/security/rate-limit.ts`.
- Maker/checker: the client should decide whether an import commit requires a second officer.
  Given it can create the entire book in one transaction, the recommendation is **yes**.

## B.5 Dependencies

| Depends on | Why |
| --- | --- |
| Integration of Track A and Track B | The import writes membership, savings, loans **and** agency/capital opening positions. Building it against one branch would mean building it twice. |
| The monthly convention answered | §A.5. Write-once. |
| Membership terms recorded | §A.5. |
| Real object storage | The workbook upload. Verified as available — `evidence/document-storage/`. |
| A decision on acceptance of terms for imported members | An imported member has not signed anything in this system. See the membership-acceptance review in `INTEGRATION-READINESS-REPORT.md` §5: the same question, arriving from a second direction. |

## B.6 What is needed from the client before this can be scoped

1. **The actual data.** One real workbook, with the client's own column names — anonymised, or
   with a handful of real rows reviewed in person. Every estimate below is guesswork until then.
2. **Scale.** How many clients, members, active loans, and roughly how many historical
   repayments each.
3. **The opening date.** The date the position is asserted as at. One date for the whole import.
4. **Whether historical repayment detail is needed at all**, or whether outstanding balances and
   remaining schedules are enough. This is the single largest scoping question: per-repayment
   history is most of the work.
5. **Interest treatment at the opening date** (§B.3 item 4).
6. **Whether an import commit needs a second officer** (§B.4).

## B.7 What this is not

- Not a migration from the old testing database. That is out of bounds by the authorization and
  is a different exercise.
- Not a backup restore. `docs/BACKUP-RESTORE.md` covers restoring this system's own data.
- Not a one-off script. A one-off script that creates a lending book leaves no audit trail, no
  dry run and no way back.

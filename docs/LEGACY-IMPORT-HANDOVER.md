# Legacy client and loan import — handover

**Date:** 2026-12-09 · **Branch:** `ccr-c7cc7753-r5s4lg`

> ## Status: NOTHING HAS BEEN WRITTEN TO PRODUCTION
>
> No migration has been applied to the Supabase project `polytos-management-system`
> (`lbmgfummtfqivjrjdcbx`), and no client, loan, payment or journal entry has
> been created there. Production is still empty of business data. Every figure
> in this document was produced against a **local throwaway PostgreSQL**
> cluster built by `./scripts/pg-local.sh`.
>
> The Owner asked for the reconciled totals **before** the production import.
> They are in §3. The import is waiting on that approval and on the one open
> decision in §6.

---

## 1. The task

Import existing clients and their active loans from
`scripts/legacy-import/source-register.xlsx` (sheet `Sheet1`, rows 2–50,
49 data rows) into Polytos production, as a controlled legacy migration:
clients registered under their recorded names with the missing personal
details left empty, loans carried over on their **original agreed terms**, and
no historical disbursement deducted from current capital, no historical
repayment counted as current cash or current income.

The Owner's two decisions already given, verbatim, in this session:

1. *"Proceed with Option 1 and prepare the import of the 27 financially valid
   records.* Allow missing personal information only for legacy-imported
   clients. Keep all existing registration requirements for new clients. Allow
   the Secretary to complete missing details through the client profile.
   Display an "Incomplete profile" indicator until the missing details are
   provided. Allow existing clients to continue making repayments, but require
   profile completion before issuing new loans. Hold financially inconsistent
   records for correction. Preserve existing loan terms, historical repayments
   and outstanding balances. Prevent duplicate imports and incorrect
   accounting entries. Complete the dry run and provide the financial totals
   for approval before importing into production."

2. *"Proceed with the 27 valid records, subject to final dry-run approval.*
   Prepare a separate Excel exception report for the remaining 22 records,
   clearly identifying what the Secretary needs to correct. Fix the historical
   disbursement journal issue before importing. Imported loans must never
   trigger new cash-deducting disbursements. Ensure subsequent imports cannot
   create duplicate clients, loans or accounting entries. Provide the
   reconciled financial totals for approval before writing to production."

---

## 2. What was found in the source file

49 data rows. **27 reconcile exactly; 22 do not** and are held.

Validation applied per row: `total = principal + interest`;
`balance = total − paid`; `paid ≤ total`; `balance ≤ total`; balance not
negative; the daily figure implies a sane number of collections; a daily
figure identical to the paid column; non-numeric characters; `????`
placeholders; blank cells; duplicate client names.

The worst of the 22: row 4 principal 50,000 against a 650,000 total; row 31
principal 1,500,000 against a 172,500 total; row 33 principal typed `1OO000`
with the letter O; rows 36 and 48 totals with an extra digit (3,900,000 and
1,150,000); row 42 balance 1,012,500 on a 112,500 loan; rows 28, 44 and 46
record more repaid than was ever owed; rows 16, 17 and 18 have the daily
repayment column holding a copy of the paid column; rows 8, 12, 25, 26 and 47
have `????` or blanks; "Namutebi Hadijah" appears on both row 12 and row 48.

Full itemisation, row by row with every recorded figure and every
discrepancy: **`docs/LEGACY-IMPORT-DRY-RUN.md`** §2.
Worksheet for the Secretary with blank `CONFIRMED_*` columns:
**`docs/legacy-import-exceptions.csv`**.

> **Still outstanding from the Owner's instruction 2:** they asked for the
> exception report **as Excel**. Only the CSV exists. Convert
> `docs/legacy-import-exceptions.csv` to `.xlsx` (the `xlsx` skill, or
> `openpyxl`, which is installed) before calling this done.

---

## 3. Dry-run totals — these are the figures awaiting approval

Verified by running the real import against the local cluster, not predicted.

| Figure | All 49 rows | **Valid (to import)** | Held |
|---|---:|---:|---:|
| Clients | 48 distinct names | **27** | 21 |
| Active loans | 49 | **27** | 22 |
| Total original principal | 13,040,000 | **7,100,000** | 5,940,000 |
| Total agreed interest | 2,976,500 | **1,781,000** | 1,195,500 |
| Total contractual repayment | 19,771,500 | **8,881,000** | 10,890,500 |
| Total historical repayments | 5,251,500 | **2,716,000** | 2,535,500 |
| Total outstanding balance | 10,005,400 | **6,165,000** | 3,840,400 |

Reconciliation of the valid set, exact to the shilling:

- 7,100,000 + 1,781,000 = **8,881,000** = recorded total repayment ✔
- 8,881,000 − 2,716,000 = **6,165,000** = recorded outstanding balance ✔

What the import produced on the local cluster, read back from the database:

| | |
|---|---:|
| Clients created (all flagged incomplete) | 27 |
| Active loans created | 27 |
| Collection installments written | 1,301 |
| Opening paid-to-date records | 27 |
| `legacy_loan_opening` journal entries | 27 |
| **GL 1200 Loans Receivable** | **4,906,260** |
| **GL 3000 Owner Capital** | **4,906,260** |
| **GL all cash accounts** | **0** |
| **GL all income accounts** | **0** |
| Journal debits = credits | 9,293,740 = 9,293,740 |
| Dashboard `principal_outstanding` | 4,906,260 |
| Dashboard `interest_outstanding` | 1,258,740 |
| Dashboard `principal_collected` | 2,193,740 |
| Dashboard `interest_collected` | 522,260 |

Cash **0** and income **0** are the two rules the Owner asked for, met.
4,906,260 + 1,258,740 = 6,165,000 outstanding ✔.
2,193,740 + 522,260 = 2,716,000 repaid ✔.

### The project's own certification passes

`DATABASE_URL=... node scripts/certify-financial-reconciliation.mjs`

**47 identities checked: 43 pass, 0 fail, 4 vacuous.** The 4 vacuous are
pre-existing and unrelated (member savings and expenses have no rows in any
database yet). Before the fix in §4.3 it was 46 checked, 1 fail.

---

## 4. What was built

Three new migrations and one script change. All four are committed on this
branch. **None applied to production.**

### 4.1 `supabase/migrations/20261209000300_legacy_client_import.sql`

Why: `clients` requires six personal details NOT NULL — `phone`
(`^\+256[0-9]{9}$`), `sex`, `date_of_birth`, `occupation`, `village_area`,
`district`. The file has only names. The NIN was already optional.

- `clients.imported_from_legacy` (bool) and `legacy_source_reference` (text).
- Drops NOT NULL on the six. The six **CHECK** constraints are deliberately
  left untouched: a CHECK is NULL for a NULL input and a NULL CHECK passes, so
  they still reject every malformed *present* value.
- `clients_registration_complete_unless_legacy` — a counter registration still
  requires all six. **Verified refused** (test T5).
- `clients_incomplete_profile_has_no_login` — no `profile_id` while a detail is
  missing. This is the Owner's "no credentials until the information is
  provided", enforced where `link_client_profile` cannot miss it.
- `clients.profile_incomplete` — stored generated column, drives the
  "Incomplete profile" indicator and clears itself when the record is finished.
- `client_missing_details(client_id)` → camelCase field names for the form.
- `client_incomplete_profiles` view — the Secretary's worklist.
- `clients_guard_legacy_provenance` — only the import may set the flag, and it
  is immutable after. **Verified refused** (T7).
- `loans_require_complete_client_profile` — an incomplete profile takes no new
  loan, and deliberately does **not** block `active → cleared` or any
  repayment. **Verified** (T10 refused, T12 accepted after completion).

### 4.2 `supabase/migrations/20261209000400_legacy_loan_import.sql`

- `legacy_loan_imports` table — provenance plus the idempotency guarantee.
  `source_reference` is the PK; `figures_fingerprint` makes a same-figures
  re-run a no-op and a **changed**-figures re-run a hard refusal.
  **Verified** (T1 and T2).
- New journal source type `legacy_loan_opening`.
- `loan_payments.is_legacy_opening` + unique index (one per loan) + guard;
  only the import may write one. **Verified refused** (T8).
- `loan_client_snapshots` — same six columns relaxed, under
  `from_legacy_import`.
- **`import_legacy_loan(...)`** — one source row, one transaction, one loan.
  Re-validates every figure itself and refuses anything that does not
  reconcile. **Verified refused** on rows 2 and 4 as recorded (T3, T4).

  What it writes per row: the client (reused if a legacy client of that name
  exists, so a second loan does not create a twin); the loan `active` under
  product **`IL-LEGACY`** with `interest_method='flat'`,
  `interest_basis='per_loan'`, the agreed `total_interest` and
  `total_expected_repayment` written as recorded and `interest_rate_bps`
  carrying the same charge as a rate; one `loan_periods` row (the agreement is
  one flat charge, so a monthly breakdown would be invented); a schedule at
  the **agreed daily figure** with the remainder on the last collection;
  the opening paid-to-date allocated by the system's own rule — earliest
  collection first, interest before principal, exactly as `post_payment`
  does; the two snapshots; and the opening journal entry.

  The journal entry: **Dr 1200** principal, **Cr 3000** principal,
  **Dr 3000 / Cr 1200** the principal already recovered — net
  `principal_remaining`. `post_journal` drops a zero leg. **No cash leg and no
  income leg.** Prior-period interest sits in equity, which is where prior
  results belong; unearned interest is deliberately not on the balance sheet,
  because this system recognises interest on receipt.

  Three in-transaction assertions: the schedule must sum to the agreed
  principal, interest and total; the allocation must equal the amount paid;
  the loan's derived `total_outstanding` must equal the recorded balance.
  Any failure rolls the whole row back.

### 4.3 `supabase/migrations/20261209000500_legacy_loans_never_disburse.sql`

This is the Owner's "fix the historical disbursement journal issue". The
failing certification identity was `every disbursed loan carries a
disbursement journal` — an imported loan has `disbursed_at` (it *was*
disbursed, in October) but must never get a `loan_disbursement` entry, because
that entry **credits a branch cash account**.

- `loan_is_legacy_import(loan_id)` — the predicate, named once.
- `post_disbursement_journal` refuses a carried-over loan by name.
  **Verified refused** (T14).
- `loans_guard_legacy_disbursement` — the disbursement stamps are frozen.
- **`backfill_ledger_history()` rewritten** to step over carried-over loans
  and opening paid-to-date records, in all three places (the capital-deficit
  replay, the disbursement loop, the repayment loop). This was the live
  foot-gun: run after the import it would have deducted 7,100,000 from
  current capital and credited 522,260 of historical interest to this
  period's income. **Verified**: it now returns `0 | 0 | 0 | 0` and leaves
  cash at 0 and income at 0 (T15).
- `journal_entries_assert_one_opening` — a deferred constraint trigger; a loan
  cannot carry both a disbursement entry and a carried-over opening entry.

### 4.4 `scripts/certify-financial-reconciliation.mjs` (modified)

The identity now asks *"is every disbursed loan **opened on the ledger**"* —
by a disbursement journal or by a `legacy_loan_opening` entry. The old
sentence was only ever a proxy for that, and stopped being a true one at the
cutover. A second assertion was added: *"no loan is opened on the ledger
twice."*

---

## 5. A real defect found and fixed during verification

**The first test repayment on an imported loan charged an 86,250 penalty** —
50% of a 172,500 loan — that no borrower was ever told about.

Cause: `IL-LEGACY` carries `penalty_rate_bps = 5000` and a 3-day grace. An
imported loan's final due date is `loan_date + n days`, so most of these
loans are already past grace on import — 3 are `expired_unpaid` and 1 is
`penalty_due`. `post_payment` calls `ensure_penalty_applied` before reading
any balance, so the charge landed the moment a collection was recorded.
Applying a current product setting to a historical contract is exactly what
the Owner's instruction forbids.

Fix: the import writes `penalty_rate_bps_applied = 0` on the loan and on its
product snapshot. This is not a workaround —
`ensure_penalty_applied` already treats a zero rate as *"the business has
configured no charge"* and records nothing, so the right outcome is reached
through the system's own path. The grace period is kept at the product's,
because it only affects when a loan is *described* as expired, which is a true
observation rather than a charge. An assertion in `import_legacy_loan` now
refuses any import that produces a penalty row.

**Arrears still show, and should.** At import the 27 loans carry
**1,801,500 of arrears** (21 `in_arrears`, 3 `expired_unpaid`, 2
`grace_period`, 1 `penalty_due`). Those borrowers genuinely are behind on the
agreed daily collection and the business needs to see it. What no longer
happens is a penalty being invented for the period before these books opened.

---

## 6. The one open decision — ask before importing

The penalty treatment in §5 is a money decision, not a technical one, and it
has not been put to the Owner. **Ask explicitly:**

> Imported loans will carry **no penalty terms** (`penalty_rate_bps_applied =
> 0`), because the source register records none and applying `IL-LEGACY`'s 50%
> expiry penalty would have charged borrowers 86,250 on a 172,500 loan for
> arrears that arose before the system existed. Arrears will still be
> reported — 1,801,500 across the 27 loans at import — but no penalty will be
> charged. **Confirm this, or state the penalty terms that were actually
> agreed.** Note that `loans.penalty_rate_bps_applied` is frozen once a loan
> leaves draft, so this cannot be changed on an imported loan afterwards
> without a deliberate correction.

Also worth stating when presenting the totals:

- `business_settings.max_active_loans_per_client = 1` in production. All 27
  valid rows are distinct clients, so nothing is blocked. The held rows 12 and
  48 are the same client; if both are later corrected, only one can be active
  and the Owner must decide which agreement stands. The import refuses the
  second with a message saying so.
- The Secretary's client edit form (`lib/validation/client.ts`) validates the
  **whole** record, so completing one imported profile means supplying all six
  fields in one submission. Partial completion is not possible through the UI.
  No UI work was done in this session — see §8.

---

## 7. Exactly where the work stopped

`./scripts/pg-local.sh migrate` was **interrupted mid-run** while rebuilding
the local cluster from scratch to re-verify after the §5 penalty fix. So:

- The three migrations and the script change are complete and committed.
- All totals in §3 and all tests T1–T15 were verified **before** the penalty
  fix was written. The fix changes two literals (`penalty_rate_bps` → `0`) and
  adds one assertion; it does not touch any figure in §3 — but **it has not
  itself been exercised yet.**
- The local cluster at `postgresql://lending@localhost:5433/lending_test` is
  in an unknown state and should be rebuilt, not trusted.

### Next steps, in order

1. `./scripts/pg-local.sh setup` (or `migrate`) — rebuild clean. Takes several
   minutes; do not interrupt it.
2. Create the owner fixture the import attributes to:
   ```sql
   insert into public.profiles (id, full_name, phone, status, branch_id)
   values ('96e5812f-df40-4fd3-a403-3b7f25349fa9','TIBANDEKE BAZIRIO',
           '+256700000001','active',(select id from branches order by branch_code limit 1));
   insert into public.user_roles (profile_id, role_key)
   values ('96e5812f-df40-4fd3-a403-3b7f25349fa9','owner_admin');
   ```
   (Run as two separate statements — one failing block aborts both.)
3. `psql $URL -f scripts/legacy-import/import-27-valid-rows.sql`
4. Re-confirm §3 and then **`node scripts/certify-financial-reconciliation.mjs`**
   — expect 43 pass, 0 fail.
5. **New, not yet done:** assert zero penalties after import —
   `select count(*) from loan_penalties;` must be 0, and a test repayment on
   an `expired_unpaid` imported loan must not create one. Use
   `scripts/legacy-import/verify-operations.sql` (it needs the signed-in
   session fixture shown in that file's T9; `auth.users` needs a row and
   `profiles.auth_user_id` must point at it).
6. Run `scripts/legacy-import/verify-guards.sql` — T1–T8 must all refuse as
   documented.
7. Convert the exception CSV to Excel (§2).
8. Present §3 plus the §6 question and **wait for approval.**
9. Only then, production: apply the three migrations with
   `mcp__Supabase__apply_migration` against `lbmgfummtfqivjrjdcbx`, in
   filename order, then run the 27 `import_legacy_loan` calls, then re-run the
   certification against production, then verify the Owner's acceptance list —
   clients appear in the register, loans in the loan register, balances
   accurate, the Secretary can update details and record a repayment.

---

## 8. Not done, and not in scope of what was asked so far

- **No UI work.** `profile_incomplete`, `client_missing_details()` and
  `client_incomplete_profiles` exist in the database, but nothing in
  `app/` or `components/` renders the "Incomplete profile" indicator yet, and
  `lib/validation/client.ts` still requires all six fields in one submission.
  The Owner asked for the indicator; the database half is built, the screen
  half is not.
- **No TypeScript types regenerated** (`scripts/gen-db-types.mjs`).
- **No vitest/Playwright suites run.** The new migrations add columns and
  constraints that schema-shape tests (`tests/db/schema.test.ts`,
  `security.test.ts`) may assert over — run them before production.
- **RLS on `legacy_loan_imports`** has a select policy only; writes go through
  the SECURITY DEFINER function. Worth a second pair of eyes.

---

## 9. Files

| Path | What |
|---|---|
| `docs/LEGACY-IMPORT-DRY-RUN.md` | Dry-run totals, the 22-row exception report, the architecture findings |
| `docs/legacy-import-exceptions.csv` | Secretary worksheet (needs converting to Excel) |
| `supabase/migrations/20261209000300_legacy_client_import.sql` | Legacy client allowance |
| `supabase/migrations/20261209000400_legacy_loan_import.sql` | `import_legacy_loan` and its structures |
| `supabase/migrations/20261209000500_legacy_loans_never_disburse.sql` | Disbursement/backfill fix |
| `scripts/certify-financial-reconciliation.mjs` | Modified — two identities |
| `scripts/legacy-import/source-register.xlsx` | The source file as supplied |
| `scripts/legacy-import/validate-source.py` | Row-by-row validation → `source-analysis.json` |
| `scripts/legacy-import/dry-run-totals.py` | The §3 totals |
| `scripts/legacy-import/generate-import-sql.py` | Regenerates the import SQL |
| `scripts/legacy-import/import-27-valid-rows.sql` | The 27 `import_legacy_loan` calls |
| `scripts/legacy-import/verify-guards.sql` | Tests T1–T8 |
| `scripts/legacy-import/verify-operations.sql` | Tests T9–T15 |

Run the Python from the repo root: `python3 -I scripts/legacy-import/validate-source.py`.

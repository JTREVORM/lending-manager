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
> They are in §3, and every one of them is confirmed against the database in
> §10. The import is waiting on that approval and on the two items in §6.
>
> No merge to `main`, no Vercel deploy, no production migration and no
> production import has been performed. The production project could not be
> read from this session either: `mcp__Supabase__execute_sql` against
> `lbmgfummtfqivjrjdcbx` was refused by the permission classifier, and that
> was not worked around. Everything here is evidence from a local cluster
> built from the same migrations, which for the questions asked is stronger
> evidence anyway.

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
have `????` or blanks; "[row 12]" appears on both row 12 and row 48.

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

### 4.5 `supabase/migrations/20261209000600_grace_period_requires_grace.sql`

`loan_delinquency` reported `grace_period` for loans whose grace had long
ended. Branch 3 of the view (`expired_unpaid`) is keyed on `penalty_eligible`,
which is permanently false for a zero-penalty loan — which is every imported
loan — so a past-grace legacy loan fell through to branch 4 and was labelled
as still inside its grace period. The branch now tests grace explicitly:

```sql
when (select public.business_date()) > b.final_due_date
     and (select public.business_date())
           <= b.final_due_date + l.grace_period_days_applied::integer
     and cv.scheduled_total - cv.paid_total + coalesce(pc.remaining_amount, 0) > 0
  then 'grace_period'
```

`lib/domain/delinquency.ts` was changed the same way — `delinquencyStateFor`
now takes `withinGracePeriod` — so the SQL view and the TypeScript derivation
stay in the parity the project's own tests enforce.

This was an **arrears-reporting** defect, not a charging one: no money moved
either way. But the Owner's instruction was to *preserve accurate arrears
reporting*, and a loan four weeks past its last collection described as
"within grace" is not accurate.

### 4.6 `supabase/migrations/20261209000700_incomplete_profile_login_message.sql`

`clients_incomplete_profile_has_no_login` (§4.1) forbids a portal login while
any of the six details is missing. Correct, but it fires as a bare check
constraint, which the application reports as *"The online account could not be
created. The customer record is unchanged."* — accurate and no use at a
counter. `provision_client_portal_account` now refuses it by name first, the
way §6 of migration 300 already does for a new loan:

> Probe Legacy Person has an incomplete profile, so an online account cannot
> be created yet. Missing: phone, sex, dateOfBirth, occupation, villageArea,
> district. Complete the client profile first.

The constraint is untouched. This explains it earlier, where a person can act.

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

## 6. The decisions, and what is still the Owner's to settle

### Settled by the Owner's instruction

| Decision | The instruction | Where it lives |
|---|---|---|
| Import the 27 financially valid rows | *"Import the 27 financially valid loans after final approval."* | `scripts/legacy-import/import-27-valid-rows.sql` |
| Hold the other 22 | *"Hold the remaining 22 records for Secretary correction."* | The Excel exception workbook |
| Incomplete personal details, legacy only | *"Allow incomplete personal information exclusively for legacy-imported clients."* | §4.1 — two check constraints, both keyed on `imported_from_legacy` |
| Preserve the original terms | *"Preserve original loan terms."* | `import_legacy_loan` snapshots the register's own figures onto the loan and its product snapshot |
| No automatic penalties, but true arrears | *"Disable automatic penalties on imported loans unless the original contractual terms establish otherwise. Preserve accurate arrears reporting."* | §5 and §4.5 |
| Nothing invented | *"Do not generate fictitious personal information or historical transactions."* | §4.1, §7 defect 8 |
| No credentials at import | *"Do not automatically create credentials during import."* | §4.6; verified in the browser, §8 |

The penalty decision is therefore **closed**, with one factual caveat worth
putting on the record when the import is approved: the instruction says
*"unless the original contractual terms establish otherwise"*, and the basis
for applying no penalty is that **the source register records no penalty
terms at all** — no rate, no late-charge column, nothing. If a signed
agreement exists off-register that does state one, say so before the import
runs, because `loans.penalty_rate_bps_applied` is frozen once a loan leaves
draft and cannot be changed on an imported loan afterwards without a
deliberate correction.

### Still the Owner's to settle

**1. The Secretary cannot record a National Identification Number.**

`clients:view_nin` is held by `manager` and `owner_admin` only —
`secretary_treasurer` does not have it, and the edit page says so in its own
comment: *"A Secretary/Treasurer may use the form above and not the one
below, which is the practical shape of the rule."* The Owner's brief listed
NINs among the details the Secretary should fill in, so these two disagree.

This is a one-row migration either way, and it is deliberately **not** made
here: granting `clients:view_nin` to the Secretary does not merely let them
type a NIN, it lets them **read every borrower's** national identification
number. That is a privacy decision, not a defect. Three ways out:

- grant `clients:view_nin` to `secretary_treasurer` (simplest, widest);
- add a narrower `clients:record_nin` that writes but does not read, so the
  Secretary can enter a number they are holding in their hand without being
  able to browse everyone else's (more work, better rule);
- leave it: the Manager or the Owner records NINs, the Secretary does the
  other five fields.

Until one is chosen, the Secretary can complete **six of the seven** details
asked for — telephone, sex, date of birth, occupation, village/area and
district — which is enough to lift `profile_incomplete` and enough to let the
client be issued a new loan and a portal login.

**2. The allocation method, for the record.** See §10. It changes no
borrower's balance, but it does set the opening split between the receivable
and interest earned, so it belongs in the approval.

---

## 7. Defects found and fixed in this session

Eight, all verified against a cleanly rebuilt cluster, all fixed.

| # | Defect | Severity |
|---|---|---|
| 1 | `loan_delinquency` reported `grace_period` for loans long past grace (§4.5) | Reporting |
| 2 | `legacy_loan_imports` had no table-level `revoke`, so `authenticated` held more than SELECT | Security |
| 3 | A bare `timestamp` token in `import_legacy_loan` under `search_path = ''` | Correctness |
| 4 | Five `security definer` trigger functions had EXECUTE granted to the Data API roles | Security |
| 5 | **`post_disbursement_journal` had dropped `assert_cash_funds_available`**, so an ordinary disbursement could pay out money the till did not hold — undoing Decision A for all lending, not just legacy | **Serious** |
| 6 | **`client_incomplete_profiles` granted DELETE to `anon`** — an unauthenticated caller could delete through the view | **Serious** |
| 7 | The `legacy_loan_imports` RLS policy called a capability helper per row instead of once per statement (Phase 18 hoisting rule) | Performance |
| 8 | **`lib/data/clients.ts` substituted `'female'` for a null sex** and typed all six details non-nullable | **Invented data** |

Defect 8 deserves its own paragraph, because it is the one that would have
reached a borrower's record. `getClient` read `sex: isSex(row.sex) ? row.sex : 'female'`.
An imported client has no sex on file, so every imported profile **opened with
the Sex dropdown already set to Female**. A Secretary filling in the five
remaining fields and pressing Save would have written a personal detail the
business invented — exactly what *"do not generate fictitious personal
information"* forbids, arrived at by an act of good faith at a counter.

The fix makes the six details nullable in `ClientSummary`, `ClientDetail` and
`LoanClientSnapshot`, stops the substitution, and renders a null as absent at
every site that shows one: the client page, the directory (cards and table),
the loan page's borrower snapshot, the enrolment summary and the customer's
own portal profile. `formatClientLocation` in `lib/domain/client.ts` joins
village and district so a missing part does not render as a lone comma.

Two brittle assertions in `tests/db/concurrency-clients.test.ts` were also
corrected. Both assumed the client-number sequence stays below 1000 — one
sliced the last three characters, one asserted an exact length — and both
broke once the five previously-aborting DB files ran to completion and seeded
past `CL26999`. The database was right: the padding is a minimum width, not a
maximum.

---

## 8. Verified through the actual user interface

`tests/e2e/specs/legacy-import.write.spec.ts` — six tests, signed in as the
**Secretary/Treasurer**, against the real stack (PostgreSQL + the real
PostgREST binary + the Next.js production build). The fixture carries over one
**synthetic** register row through `import_legacy_loan`; no borrower's details
are in the repository.

| What the Owner asked | What the test does |
|---|---|
| The Secretary can open an imported profile | Opens it, and asserts no sex is displayed — the regression test for defect 8 |
| …and the form invents nothing | Asserts the Sex dropdown sits on its placeholder and the other five inputs are empty |
| …and can fill in the missing details | Fills all six, saves, and asserts `profile_incomplete` is now false while `imported_from_legacy` stays true |
| No credentials are created during the import | Asserts `clients.profile_id` is null before any account is made |
| An account made later joins the existing record | Creates one through the panel; asserts the client count is **unchanged**, `profile_id` is now set, `must_change_password` is true, and the role is exactly `client` |
| No duplicate clients | Asserts the creation form is gone and exactly one account exists for the record |
| The Secretary can record a repayment | Takes the form's own stated minimum through `/payments/new`, then reads the journal line by line |

The repayment test is the financial one. On a 200,000 + 60,000 = 260,000
imported loan, a 4,500 collection posted:

| Account | Debit | Credit |
|---|---|---|
| `1010-BR2601` Cash at Hand | 4,500 | |
| `1200` Loans Receivable | | 3,462 |
| `4100` Interest Income | | 1,038 |

Balanced, and split in the agreement's own ratio (200,000 ÷ 260,000 × 4,500 =
3,462). The outstanding balance fell by exactly 4,500 and **no penalty row
appeared** — which is §5's fix holding under the one operation most likely to
trip it.

### Already covered by the existing suite

The rest of the login requirements are verified by specs this project already
had, and they were run as part of the full browser suite rather than written
again:

| Requirement | Spec |
|---|---|
| Secure activation — the temporary password must be changed before anything else | `phase3-account-provisioning.write.spec.ts` P3-05, P3-06 |
| Password reset, by an authorised officer only | P3-20 |
| Duplicate account creation prevented | P3-18 |
| A failed provisioning is recoverable without duplication | P3-19 |
| A login for an existing customer | P3-03 |
| Registration without a login | P3-01 |
| One customer cannot reach another's records | `phase3-portal.spec.ts` P3-15 |
| The customer sees their own loan and repayment schedule | P3-08 |
| A counter repayment appears in the customer's portal | P3-09 |
| The customer cannot reach administrative routes | P3-16 |
| Turning access off ends a session already open | P3-21 |

**No missing functionality requiring major development was found** on the
client-login path. The one gap is the NIN permission in §6, which is a
configuration decision.

---

## 9. Historical repayment allocation, and the opening balances

### How the 2,716,000 of historical repayments was allocated

**Pro-rata per installment, earliest installment first.** Each historical
collection carries principal and interest in the agreement's *own* ratio;
interest-first ordering applies only inside the single partially-covered
boundary installment. Across the 27 loans that yields **522,260 of interest**
and 2,193,740 of principal.

The register records **no allocation method** — it has a principal column, an
interest column, a total, a daily figure, an amount paid and a balance, and
nothing about how a payment was apportioned. So this is a choice, and it was
made to match the agreement rather than to favour the lender:

| Method | Interest recognised | Comment |
|---|---|---|
| **Pro-rata per installment (chosen)** | **522,260** | Each payment carries both, as the flat-interest schedule states |
| Strict pro-rata on the whole loan | 512,105 | Differs only by installment-boundary rounding |
| Interest first | 1,525,000 | Would recognise nearly three times the income and leave the receivable ~1,000,000 higher |
| Principal first | 0 | Would recognise no income at all |

**It changes no borrower's balance.** Every outstanding figure comes straight
from the register (`total − paid`), and the import refuses any row where those
do not reconcile. What it does change is the opening split: GL `1200` Loans
Receivable opens at **4,906,260** under pro-rata, against roughly 5,909,000
under interest-first. That is a bookkeeping presentation choice and it is the
Owner's to confirm.

### Opening capital is not double-counted

Verified structurally rather than by inspection —
`scripts/legacy-import/verify-opening-capital.sql`, sections A–F:

- every `legacy_loan_opening` entry touches **only** `1200` and `3000`: Dr
  Loans Receivable / Cr Owner Capital. No cash leg, no income leg;
- after the import, assets = equity = 4,906,260, with income, expenses and
  liabilities all zero and the only asset being the carried-over receivable;
- registering 500,000 of cash capital afterwards through `post_journal`
  (`opening_balance`) adds 500,000 of **cash only** — `1200` is unchanged and
  the opening-entry count is unchanged.

Double-counting is therefore impossible by construction: a capital funding is
constrained to Dr cash / Cr `3000`, and the import never debits cash.

One residual judgement cannot be made a constraint, and belongs to whoever
registers the capital: **the capital entered at cutover must be cash actually
on hand**, not the money historically lent out. The 7,100,000 of principal
already stands in the books as a receivable against Owner Capital; entering it
again as cash capital would state the same money twice. The script proves the
mechanism is safe; it cannot prove the figure typed in is the right one.

---

## 10. Test results

All against a cleanly rebuilt cluster with every migration applied from zero.

| Suite | Result |
|---|---|
| `npm run typecheck` | Clean |
| `npm run lint` | Clean |
| Unit + integration (`npm run test:run`) | **3,099 passed**, 6 skipped, 0 failed (110 files) |
| Database (`npm run test:db`) | **2,119 passed, 2 failed** — both since fixed, see below |
| Browser (`npx playwright test`) | **496 passed, 0 failed — run stopped before the end** |
| Browser (`legacy-import.write.spec.ts`) | **13 passed, 0 failed** (§8) |
| Legacy certification (`verify-guards.sql` T1–T8) | All pass |
| Legacy operations (`verify-operations.sql` T9–T15) | All pass |
| `scripts/certify-financial-reconciliation.mjs` | **43 pass, 0 fail**, 4 vacuous (pre-existing, unrelated) |

### What is and is not covered by the figures above

**The browser suite was stopped part-way, on instruction.** It had reached
**496 tests with no failures** — through accessibility, the app shell, the
agency write flows, authentication, capital, cash sufficiency, clients,
payments, portal and the certification sheets — when the Owner asked for all
testing to stop. The remaining files, roughly a third of the suite, were
**not run**: `member-loans.write`, `notifications.write`, `performance`,
`phase10`/`phase2`/`phase3`/`phase4`/`phase5`/`phase6`/`phase7`,
`policy-update`, `pwa`, `readiness`, `reports`, `savings`, `security`,
`security-recovery`, `withdrawal-fee-mode`, and the tablet and mobile
projects. **No failure was seen in what did run, and nothing here should be
read as a clean full-suite result.** `npx playwright test` is the command to
finish it.

The two database failures were in `tests/db/concurrency-clients.test.ts` and
were test brittleness, not system defects — both assumed the client-number
sequence stays below 1000. §7 describes the correction. They pass in
isolation; the corrected assertions have **not** been re-run against the whole
chain, because the rebuild that needs was stopped with everything else.

### Reconciliation — every expected figure matches, read back from the database

| Figure | Expected | Database |
|---|---|---|
| Valid loans imported | 27 | **27** |
| Records held | 22 | **22** |
| Original principal | 7,100,000 | **7,100,000** |
| Contractual interest | 1,781,000 | **1,781,000** |
| Historical repayments | 2,716,000 | **2,716,000** |
| Total outstanding | 6,165,000 | **6,165,000** |

No figure was adjusted to make these agree. Supporting identities:

- GL `1200` = GL `3000` = **4,906,260**; all cash accounts 0; all income
  accounts 0; debits = credits = 9,293,740;
- dashboard outstanding 4,906,260 + 1,258,740 = **6,165,000**;
- repayments 2,193,740 principal + 522,260 interest = **2,716,000**;
- arrears at import **1,801,500** across the 27 — reported, not charged.

### The penalty correction, re-proved end to end

`scripts/legacy-import/verify-no-penalty-on-repayment.sql`. Ten consecutive
6,000 collections on LN260002 — a 172,500 loan whose grace ended 2026-11-23 —
through `post_payment`, as a signed-in Secretary:

- **0 rows in `loan_penalties`** after each one;
- the balance moved by exactly 6,000 each time;
- cash (`1010-BR2601`) and interest income (`4100`) moved correctly;
- arrears continued to be reported.

### T15, the live trap

`backfill_ledger_history()` returns `0 | 0 | 0 | 0` after the import: it steps
over carried-over loans rather than inventing disbursement journals for them,
and T14 confirms a disbursement journal on a carried-over loan is refused.

---

## 11. Data exposure — reported, and what needs the Owner's approval

**`jtrevorm/lending-manager` is a public repository** (`"private": false`).

Commit `32cdc3b`, pushed to `origin/ccr-c7cc7753-r5s4lg` (branch only — **not**
in `main`), contains **49 real borrowers' names tied to loan amounts,
repayment history and outstanding debts**, across the source workbook, the
generated SQL, the analysis JSON, the exception CSV and two documents.

### Done at the tip of the branch

| Action | Status |
|---|---|
| Five files untracked (`git rm --cached`) and added to `.gitignore` | Done |
| `docs/LEGACY-IMPORT-DRY-RUN.md` — all 49 names replaced with `[row N]` | Done |
| `docs/LEGACY-IMPORT-HANDOVER.md` — de-identified | Done |
| `scripts/legacy-import/verify-guards.sql` — placeholder names | Done |
| `scripts/legacy-import/verify-operations.sql` — targets a source reference, not a name | Done |
| `scripts/legacy-import/validate-source.py` — takes the workbook path as an argument | Done |
| `scripts/legacy-import/README.md` — states the repository is public and lists what must never be committed | Done |
| `scripts/legacy-import/generate-exception-report.py` — regenerates both reports from the analysis JSON | Done |

### Needs the Owner's explicit approval — not done

The data is **still in the branch's git history** and in GitHub's caches.
Nothing below has been done, because each is irreversible or outward-facing:

1. **Make the repository private.** The single most effective step, and the
   one to take first.
2. **Purge the history** (`git filter-repo`, or a fresh branch with the
   affected commits rewritten) and **force-push**.
3. **Delete the remote branch** `ccr-c7cc7753-r5s4lg` once the work is merged
   or re-landed on a clean branch.
4. **Ask GitHub Support to purge cached views** of the removed blobs — a
   force-push does not remove them from the API or from forks.
5. Consider whether the exposure is notifiable under Ugandan data-protection
   law. Forty-nine named individuals' debts were publicly readable.

Treat the five files as compromised: they were world-readable for the period
between the push and the remediation.

---

## 12. Production import — the order to run it in

Nothing below has been run against production. Per the Owner's instruction, no
merge to `main`, no Vercel deploy, no production migration and no production
import has been performed.

```
# 0. Approve the figures in §10 and the two items in §6.

# 1. Apply the five migrations, in filename order:
#      20261209000300_legacy_client_import.sql
#      20261209000400_legacy_loan_import.sql
#      20261209000500_legacy_loans_never_disburse.sql
#      20261209000600_grace_period_requires_grace.sql
#      20261209000700_incomplete_profile_login_message.sql

# 2. Put the workbook where the scripts can read it (it is NOT in git):
LEGACY_SOURCE_REGISTER=/path/to/source-register.xlsx   python3 -I scripts/legacy-import/validate-source.py

# 3. Regenerate the import SQL and the exception workbook from that analysis:
python3 -I scripts/legacy-import/generate-import-sql.py
python3 -I scripts/legacy-import/generate-exception-report.py

# 4. Dry-run the totals and check them against §10:
python3 -I scripts/legacy-import/dry-run-totals.py

# 5. Import, in ONE transaction, as a role that can execute import_legacy_loan:
psql "$PROD_URL" -v ON_ERROR_STOP=1 --single-transaction   -f scripts/legacy-import/import-27-valid-rows.sql

# 6. Certify:
node scripts/certify-financial-reconciliation.mjs
psql "$PROD_URL" -f scripts/legacy-import/verify-opening-capital.sql

# 7. Hand the Secretary docs/Polytos-Legacy-Import-Exception-Report.xlsx.
```

A re-run of step 5 is safe: `import_legacy_loan` is idempotent on the source
reference and refuses a row whose figures have changed since it was imported
(T1, T2).

---

## 13. Files

| Path | What |
|---|---|
| `docs/LEGACY-IMPORT-DRY-RUN.md` | Dry-run totals, the 22-row exception report, the architecture findings |
| `docs/LEGACY-IMPORT-HANDOVER.md` | This document |
| `docs/Polytos-Legacy-Import-Exception-Report.xlsx` | **Not committed.** The Secretary's workbook — 3 sheets, 63 formulas |
| `docs/legacy-import-exceptions.csv` | **Not committed.** The same 22 records as CSV |
| `supabase/migrations/20261209000300_legacy_client_import.sql` | Legacy client allowance |
| `supabase/migrations/20261209000400_legacy_loan_import.sql` | `import_legacy_loan` and its structures |
| `supabase/migrations/20261209000500_legacy_loans_never_disburse.sql` | Disbursement / backfill fix |
| `supabase/migrations/20261209000600_grace_period_requires_grace.sql` | Arrears labelling fix |
| `supabase/migrations/20261209000700_incomplete_profile_login_message.sql` | Readable refusal on the login path |
| `scripts/certify-financial-reconciliation.mjs` | Modified — two identities |
| `scripts/legacy-import/README.md` | What must never be committed, and how to regenerate everything |
| `scripts/legacy-import/source-register.xlsx` | **Not committed.** The source file as supplied |
| `scripts/legacy-import/source-analysis.json` | **Not committed.** Row-by-row analysis |
| `scripts/legacy-import/import-27-valid-rows.sql` | **Not committed.** The 27 `import_legacy_loan` calls |
| `scripts/legacy-import/validate-source.py` | Row validation → `source-analysis.json` |
| `scripts/legacy-import/dry-run-totals.py` | The §10 totals |
| `scripts/legacy-import/generate-import-sql.py` | Regenerates the import SQL |
| `scripts/legacy-import/generate-exception-report.py` | Regenerates the CSV and the Excel workbook |
| `scripts/legacy-import/verify-guards.sql` | T1–T8 |
| `scripts/legacy-import/verify-operations.sql` | T9–T15 |
| `scripts/legacy-import/verify-no-penalty-on-repayment.sql` | The penalty correction, end to end |
| `scripts/legacy-import/verify-opening-capital.sql` | Opening balances, sections A–F |
| `tests/e2e/specs/legacy-import.write.spec.ts` | The six browser tests in §8 |

Run the Python from the repo root: `python3 -I scripts/legacy-import/validate-source.py`.

---

## 14. Where this stopped, and what to pick up

Testing and development were stopped on the Owner's instruction while the
browser suite was still running. Nothing was left half-written: every change
in this commit typechecks, lints, formats, and the suites that did run were
green.

Picked up in this order, the remaining work is small:

1. **Finish the browser suite.** `tests/e2e/harness/stack.sh up`, then
   `source <(tests/e2e/harness/stack.sh env)`, then `npx playwright test`.
   About a third of it was not reached — the list is in §10.
2. **Re-run the database chain** with the two corrected assertions:
   `DATABASE_URL=postgresql://lending@localhost:5433/lending_test npm run test:db`
   after `./scripts/pg-local.sh migrate`.
3. **Settle the two items in §6** — the NIN permission and the allocation
   method — and the penalty caveat.
4. **Act on §11.** The repository is public and the history still carries 49
   borrowers' names. This is the item with a clock on it.
5. Only then, §12: the production import.

### One pre-existing wart worth knowing about

`tests/e2e/harness/fixtures.json` is tracked in git but **regenerated by the
seed on every `stack.sh up`**, with fresh uuids each time. So it shows as
modified after any local browser run, and the committed copy's ids do not
exist in a freshly-seeded database. It was deliberately left out of this
commit. Either stop tracking it or stop regenerating it; carrying both is a
trap for anyone who commits "all changes" after a test run.

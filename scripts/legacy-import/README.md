# Legacy cutover — carrying the paper register onto the system

The business is moving onto Polytos carrying loans it has already written. This
directory holds the code that reads the register it kept before, validates it,
and writes the loans that reconcile onto the system on their original terms.

## The data is not in this repository, and must not be

This repository is **public**. The register holds 49 borrowers' names against
their loan amounts, repayment history and outstanding debts, and so does every
file generated from it. None of that is committed, and `.gitignore` refuses the
five filenames involved:

| Not committed | What it is |
|---|---|
| `source-register.xlsx` | The register as supplied, sheet `Sheet1`, rows 2–50 |
| `source-analysis.json` | Per-row validation output |
| `import-27-valid-rows.sql` | The `import_legacy_loan` calls for the rows that reconcile |
| `../../docs/legacy-import-exceptions.csv` | The held rows, as CSV |
| `../../docs/Polytos-Legacy-Import-Exception-Report.xlsx` | The held rows, as the Secretary's workbook |

Everything in that table is regenerated from the register in three commands.
Nothing is lost by not committing it.

The documents that *are* committed — `docs/LEGACY-IMPORT-DRY-RUN.md` and
`docs/LEGACY-IMPORT-HANDOVER.md` — identify borrowers by their row in the
register, never by name. The verification scripts do the same, by
`legacy_source_reference` or `loan_number`.

## Regenerating everything

Put the register at `scripts/legacy-import/source-register.xlsx`, or pass its
path, or set `LEGACY_SOURCE_REGISTER`. Run from the repository root.

```bash
python3 -I scripts/legacy-import/validate-source.py [path/to/register.xlsx]
python3 -I scripts/legacy-import/generate-import-sql.py
python3 -I scripts/legacy-import/generate-exception-report.py
python3 -I scripts/legacy-import/dry-run-totals.py
```

In order: validate every row into `source-analysis.json`; emit the import SQL
for the rows that reconcile; build the Secretary's exception report, CSV and
Excel, for the rows that do not; and print the totals.

## Verifying against a local cluster

```bash
./scripts/pg-local.sh migrate            # all migrations, clean database
export PATH=/usr/lib/postgresql/16/bin:$PATH
export PGHOST=127.0.0.1 PGPORT=5433 PGUSER=lending PGDATABASE=lending_test

# The Owner the import attributes to. Two statements: one failing block would
# abort both.
# The name is a placeholder: this profile only exists to satisfy
# `import_legacy_loan`'s requirement that an active Owner be on file to
# attribute the import to, and the repository is public.
psql -c "insert into public.profiles (id, full_name, phone, status, branch_id)
         values ('96e5812f-df40-4fd3-a403-3b7f25349fa9','LOCAL TEST OWNER',
                 '+256700000001','active',
                 (select id from branches order by branch_code limit 1));"
psql -c "insert into public.user_roles (profile_id, role_key)
         values ('96e5812f-df40-4fd3-a403-3b7f25349fa9','owner_admin');"

psql -v ON_ERROR_STOP=1 -f scripts/legacy-import/import-27-valid-rows.sql

# Then, in this order — each later script expects what the earlier ones leave.
psql -v ON_ERROR_STOP=1 -f scripts/legacy-import/verify-opening-capital.sql
psql -v ON_ERROR_STOP=1 -f scripts/legacy-import/verify-no-penalty-on-repayment.sql
psql -f scripts/legacy-import/verify-guards.sql        # T1–T8, all must refuse
psql -f scripts/legacy-import/verify-operations.sql    # T9–T15

DATABASE_URL=postgresql://lending@localhost:5433/lending_test \
  node scripts/certify-financial-reconciliation.mjs    # expect 43 pass, 0 fail
```

`verify-opening-capital.sql` and `verify-no-penalty-on-repayment.sql` run
against a clean import. The two `verify-guards`/`verify-operations` scripts add
test clients and payments, so run them last, or rebuild in between.

## What each file is

| File | What it does |
|---|---|
| `validate-source.py` | Reads the register, validates every row, writes `source-analysis.json` |
| `generate-import-sql.py` | The `import_legacy_loan` calls for the rows that reconcile |
| `generate-exception-report.py` | The Secretary's exception report, CSV and Excel |
| `dry-run-totals.py` | The totals put to the Owner for approval |
| `verify-guards.sql` | T1–T8: idempotency, changed figures, non-reconciling rows, registration rules, forged provenance |
| `verify-operations.sql` | T9–T15: repayment, new-loan refusal, profile completion, the worklist, disbursement refusal, backfill safety |
| `verify-no-penalty-on-repayment.sql` | That a repayment on a past-grace carried-over loan charges nothing |
| `verify-opening-capital.sql` | That the opening entry touches only 1200 and 3000, and does not double-count registered capital |

The browser side lives with the other browser tests, in
`tests/e2e/specs/legacy-import.write.spec.ts`: a carried-over customer driven
through the Secretary's own screens — profile completion, an online account
created afterwards, and a repayment. Its fixture imports a **synthetic**
register row of its own, so it needs none of the files above:

```bash
tests/e2e/harness/stack.sh up
source <(tests/e2e/harness/stack.sh env)
npx playwright test --project=desktop legacy-import.write.spec.ts
```

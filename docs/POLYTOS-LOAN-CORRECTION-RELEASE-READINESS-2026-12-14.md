# POLYTOS — loan correction release, readiness report, 2026-12-14

**Status: built and verified, not deployed.** No production record was created,
altered or merged; no identity was merged; no journal was posted; no migration
was applied to production; nothing was deployed. Everything below was built on
`claude/peaceful-ride-eue2ak` and verified against a throwaway PostgreSQL and a
browser stack assembled from real parts.

No name, telephone number, date of birth, address or identification number
appears in this repository, in the code, in the tests or in the screenshots.
Every figure and every person in the test fixtures and the evidence is invented.

Code baseline: `main` at `4ac7099`, plus `b6ede51` (the reconciliation report).

---

## 1. What was asked, and what was done

| Asked | Done |
|---|---|
| Fix the four read paths that count restated loans | One migration, `20261214000100`, and twelve application read paths |
| Keep withdrawn loans readable but out of live figures | Two separate rules; per-loan views keep every row and gain flag columns, aggregates filter themselves |
| Verify dashboards, client reports, loan reports, borrower portals | Verified in the database, in integration tests and in a browser |
| Loan Agreement Correction | `/loans/[loanId]/correct` |
| Register Existing Running Loan | `/loans/existing` |
| Client Record Merging | `/clients/duplicates` |
| Agreed Total Variance Approval | Rebuilt as a two-step confirmation on the loan page |
| Keep the global tolerance at UGX 0 | Unchanged. No migration touches it |
| Approve the specific UGX 15 difference for customer A | Carried as an Owner rate authorisation in the correction flow, recorded at execution. Not pre-applied to any record |
| Prepare `opening_position` as the proposed funding treatment | It is the default the form offers, and it is still a question the Owner answers per loan |
| Invent no collection dates, personal details or register references | Nothing invented. Every fixture is marked as the harness's own |

---

## 2. The reporting defect, measured

Before the migration, against a real restatement (a carried-over agreement of
293,500 with 30,000 repaid, superseded by one of 351,000 with 60,000 repaid):

| Read path | Before | After |
|---|---|---|
| `loan_portfolio_report` | both rows returned; the client's outstanding summed to **554,500** | one row; **291,000** |
| `dashboard_portfolio_summary` | `contractual_outstanding` 554,500; `total_collected` 90,000; two loans | matches the sum over non-restated `loan_balances`; `total_collected` 60,000; `loans_restated` reports the withdrawal |
| `collections_today` | the borrower listed twice, 11,000 and 10,000 on the same day | once |
| `payment_register` / `payment_collection_totals` | the carried-over 30,000 banked twice | banked once |

`loan_aging`, `portfolio_at_risk`, `loan_recovery_status`, `guarantor_exposure`,
`loan_penalty_coverage`, `loan_recovery_register` and `member_loan_register`
were already correct and are untouched. `post_payment` already refuses any loan
whose status is not `active`, so a withdrawn record cannot take new money.

### The two rules, kept separate on purpose

1. **A withdrawn record owes nothing.** `status = 'restated'` is out of
   outstanding, arrears, the collection sheet and the portfolio totals, whether
   or not a successor exists.
2. **Money is counted once.** A payment is out of collection *totals* when its
   loan has a successor. A record withdrawn with nothing replacing it keeps
   counting what it collected, because that money was collected.

`is_effective` was deliberately **not** changed. Four surfaces render it as
"Reversed" with a strike-through, and a carried-over receipt was posted and was
not reversed. The withdrawn-but-posted receipt is labelled **Carried forward**
instead.

---

## 3. What a reader still sees

| Surface | A withdrawn record |
|---|---|
| Loan page | Opens, with a banner saying it is withdrawn, who withdrew it, when, why, and a link to the agreement that replaced it |
| Loan statement | Opens, with the same banner; the corrected agreement carries the mirror banner |
| Client file (staff) | Listed in the history, labelled "Withdrawn and corrected", out of every total and off the Active list |
| Borrower portal | Not shown |
| Loan register | Its own workflow stage, "Withdrawn and corrected" |
| Dashboards, reports, collection sheet, portfolio totals | Absent |

---

## 4. Verification

All of the following were run on this branch, in this order, on 14 December 2026.

### Static and dependency gates

| Gate | Result |
|---|---|
| `npx tsc --noEmit` | clean |
| `npm run lint` | clean |
| `npm run format:check` | clean |
| `npm run build` | compiled; the three new routes are in the route table |
| `npm run audit:gate` | PASS, no exceptions in use |

### Financial

| Gate | Result |
|---|---|
| `npm run audit:money` | 322 files scanned, no hazard; 23 acknowledged exemptions, each verified present |
| `tests/unit/take-on-plan.test.ts` | 10 passed |
| `tests/db/loan-correction-plan-parity.test.ts` | 4 passed — real take-ons compared row-for-row against the TypeScript plan |
| `tests/db/a-withdrawn-record-is-not-the-live-one.test.ts` | 11 passed |

`audit:money` first failed, on about thirty `::numeric` casts in the new
migration. Every one was a rendering artifact of `pg_get_viewdef`, which prints
`coalesce(sum(x), 0)` as `coalesce(sum(x), 0::numeric)`. They were removed
rather than exempted, and the nine view definitions were then proved
byte-identical to what they had been by comparing `pg_get_viewdef` before and
after re-applying the migration. No exemption was added to the audit.

### Security

| Gate | Result |
|---|---|
| `npm run check:security` | **No unreviewed privileged exposure** |

This gate found a real defect that nothing else did. `create or replace view`
does **not** carry the old view's reloptions forward, so the first draft of the
migration silently turned all nine reporting views into SECURITY DEFINER views,
readable past the reader's own row-level policies. Every view now restates
`with (security_invoker = true)`, and
`tests/integration/migrations.test.ts` gained a test that every
`create or replace view` must state `security_invoker` explicitly — the existing
test read only `create view`, which is why the defect got as far as it did.

### Migration

| Gate | Result |
|---|---|
| Clean rebuild from zero (`npm run db:local:setup`) | all 274 migrations applied, the new one last |
| `npm run test:db` (24 projects) | **all passed** — 2,302 in the main project, 3,000+ in total |
| `tests/db/loan-restatement-and-take-on.test.ts` (the F1–F7 suite) | 48 passed, so the migration broke nothing it was built on |

### Application

| Gate | Result |
|---|---|
| `npm run test:run` | **124 files passed, 1 skipped; 3,359 tests passed, 6 skipped** |
| `tests/integration/corrections-ui.test.tsx` | 15 passed |
| `tests/integration/agreed-total-ui.test.tsx` | 27 passed |

### Browser

Driven against the production build, a real PostgreSQL with every migration
applied from zero, and the real PostgREST binary
(`tests/e2e/harness/stack.sh`).

| Suite | Result |
|---|---|
| `corrections.write.spec.ts` (new, 8 tests) | passed |
| `dashboard`, `reports`, `client-details`, `portal` | 94 passed |
| The full desktop project | see §7 |

`/loans/existing` and `/clients/duplicates` were added to the WCAG AA sweep in
`accessibility.spec.ts`.

---

## 5. Defects found and fixed during verification

Each was found by a gate, not by reading, and each is fixed on this branch.

1. **Nine reporting views became SECURITY DEFINER.** See §4. Fixed, and a
   migration test now refuses a replacement that does not say what it is.
2. **The correction's reason field had no accessible name** — a bare
   `<textarea>` under a heading. It now carries a `<Label>`, like every other
   reason field in the application.
3. **Two correction screens wrote their own `<table>`**, bypassing the shared
   table shell's column floors, focusable scroller and caption. Both now use
   `DataTable`.
4. **A withdrawn loan's own page did not say it was withdrawn**, only the
   statement did; the status badge alone read as a state the loan was passing
   through. The loan page now carries the banner, the reason, and a link to the
   agreement that replaced it. Found in the browser.
5. **`dashboard_collection_summary` and `dashboard_collection_by_method`
   counted superseded receipts** in `payments_today`, `clients_paying_today` and
   `payments`. The amounts were already right; the counts were not. Fixed in the
   same migration.
6. **Thirty `::numeric` casts** carried in from `pg_get_viewdef`. Removed.

---

## 6. Known, not fixed

**Nothing from this release's verification remains unfixed.**

The one item that stood here — *editing a seeded draft loan refuses with
"Invalid input: expected string, received null"* — was fixed in `fee17b5`,
in its own commit with its own regression tests, after the client named draft
application recovery as one of their original complaints. The cause was not
the schema it appeared to be: `loadLoanFormData` offered only clients with
`status = 'active'`, so a draft whose borrower had since been blacklisted had
no matching option, the `<select>` sat at `selectedIndex === -1`, and the
browser submitted no `clientId` entry at all. The form now reads the draft's
own borrower by id as well as the active list, labels them with their status,
and the two validation messages name the field instead of the type. Three
browser tests cover it; they fail against the pre-fix build.

---

## 7. Evidence

Screenshots: `docs/polytos-restructuring/evidence/corrections/`.

| File | What it shows |
|---|---|
| `register-existing-loan-refuses-bad-figures` | The register screen with figures that do not add up, and a confirm button that cannot be pressed |
| `loan-agreement-correction-before-and-after` | The recorded agreement beside the corrected one, with the plan the database will write |
| `loan-agreement-correction-confirmation` | The consequence, in money, before anything is written |
| `client-file-after-a-correction` | One live debt, the withdrawn record listed and labelled |
| `withdrawn-record-stays-readable` | The withdrawn loan, open, with its banner |
| `portfolio-report-excludes-withdrawn` | The live portfolio, without it |
| `dashboard-after-a-correction` | The dashboard, counting it once |
| `client-duplicate-worklist` | The merge worklist, with the identification rule stated first |
| `agreed-total-variance-outstanding` | A difference beyond the tolerance, stopping the loan |
| `agreed-total-variance-confirmation` | Both figures, what becomes of the difference, and that it is permanent |
| `agreed-total-variance-approved` | The approval, recorded with its reason |

---

## 8. What is still the Owner's to decide

Nothing in this release executes the reconciliation. Before any of it touches
production:

1. **Approve the deployment.** The migration is not applied to production and
   the branch is not deployed.
2. **Confirm the funding treatment.** `opening_position` is proposed, and the
   form still asks. The answer depends on whether the historical payouts are
   already in the production cash balances — §6 of the reconciliation report.
3. **Put the identification right before any merge.** `merge_client_records`
   refuses two files carrying different identification numbers, and a merged
   file cannot be edited afterwards.
4. **Record the UGX 15 rate authorisation at execution**, in the correction
   form's own field, with the justification. The global tolerance stays at
   UGX 0.

---

## 9. Changed surface

```
supabase/migrations/20261214000100_a_withdrawn_record_is_not_the_live_one.sql   new

lib/domain/take-on.ts                 new   the collection plan, mirrored from the database
lib/validation/correction.ts          new   four schemas, one shared arithmetic refusal
lib/data/corrections.ts               new   the reads the four screens need
lib/corrections/actions.ts            new   four server actions over the existing RPCs

components/corrections/*              new   five components
app/(app)/loans/existing              new
app/(app)/loans/[loanId]/correct      new
app/(app)/clients/duplicates          new

lib/data/reports.ts                   withdrawn loans out of the live portfolio
lib/data/dashboard.ts                 out of the dashboard and upcoming collections
lib/data/delinquency.ts               out of arrears, staff and portal
lib/data/collections.ts               superseded receipts out of the collection summary
components/clients/client-loan-summary.tsx    live totals, withdrawn listed separately
components/reports/loan-statement.tsx         both banners
components/dashboard/recent-payments.tsx      "Carried forward", not struck through
components/loans/agreed-total-panel.tsx       two-step approval
app/(app)/loans/[loanId]/page.tsx             the withdrawal banner and the corrections section

tests/db/a-withdrawn-record-is-not-the-live-one.test.ts   new   11
tests/db/loan-correction-plan-parity.test.ts              new    4
tests/unit/take-on-plan.test.ts                           new   10
tests/integration/corrections-ui.test.tsx                 new   15
tests/e2e/specs/corrections.write.spec.ts                 new    8
```

# POLYTOS — Phase 7 release handover: the business-date correction, and what it certifies

**Branch** `claude/polytos-phase-7-withdrawal-fee-ukho72`
**Date** 8 December 2026
**For** the integration coordinator

This is the concise handover for the work carried out under the withdrawal fee
acceptance. It covers the business-date migration, the deterministic boundary
suite, the fixture corrections incorporated from the release QA review and the
two further ones found while running the gate, one pre-existing defect in the
`database` gate that is unrelated to any of it, and what is certified.

Everything below is on this branch. `polytos-integration`, `polytos-release-qa`
and `main` were not modified.

---

## 1. What to take, in one table

| Commit | What it is | Must land with |
| --- | --- | --- |
| `f6f281f` | Four fixtures take `business_date()` — the release review's QA-D9 | — |
| `a2f8e73` | The migration: four constraints and two views; the boundary suite; two coupled fixture corrections | the two corrections are **in** this commit, deliberately |
| `a509106` | Four client-number assertions widened — a **pre-existing** gate defect, see §5 | — |
| `ca1f56f` | Two further future-date fixtures; the boundary suite's own guard loosened | `a2f8e73` |
| `cfb4fa2` | Prettier formatting of the new suite | — |
| `c7b78a1` | This handover, and a stale figure citation in the acceptance decisions | — |
| `ec597ec` | A fifth client-number assertion, the one CI found — see §5 | `a509106` |
| `a5daaf8` | The handover's evidence: the schema diff, the revalidation proof, the reconciliation | — |
| `bd51580` | Formatting of one line in `concurrency-clients` — **the certified commit** | — |

`a2f8e73` is the only commit that changes the schema. It adds one migration,
`supabase/migrations/20261208000000_business_date_boundaries.sql`, and touches no
application file.

---

## 2. The defect, and the six objects corrected

The database session runs on UTC. The business day is `Africa/Kampala`. From
21:00 UTC until midnight the business day has already turned over and
`current_date` has not, so for those three hours each night the database refused
dates the application itself had just produced, and two views read a promise due
today as though it were due tomorrow.

Eight objects asked PostgreSQL for `current_date` in a position where the
business day was meant: four CHECK constraints, two views, and the two guarantor
functions. **Six are corrected here.** The two guarantor functions are left
alone deliberately — see the end of this section. The six:

| Object | Kind | What it did wrong inside the window |
| --- | --- | --- |
| `loan_recovery_actions_action_date_not_future` | CHECK on `loan_recovery_actions` | refused a recovery action recorded today |
| `loan_collateral_valued_not_future` | CHECK on `loan_collateral` | refused today's valuation |
| `loan_salary_employment_started_past` | CHECK on `loan_salary_details` | refused employment starting today |
| `loan_business_trading_since_past` | CHECK on `loan_business_details` | refused trading starting today |
| `loan_recovery_register` | view | read a promise due today as pending |
| `loan_recovery_status` | view | counted a follow-up due today on the wrong side of the overdue split |

Three points worth your attention:

**`business_date()` is STABLE, and that is sufficient for a CHECK constraint.**
The release review states that it cannot be used in one because it is not
IMMUTABLE. PostgreSQL accepts a STABLE function in a CHECK, and it accepted
these; verified twice against this schema. More to the point, the alternative
form the review proposes, `(now() at time zone 'Africa/Kampala')::date`, reads
the *real* clock, so under the `app.business_now` pin that makes the defect
reproducible it still refuses the date the application sends. `business_date()`
is the only form that both fixes the defect and can be demonstrated to.

**The revalidation cannot fail.** The four constraints are dropped and re-added
rather than altered in place, which revalidates every existing row. Kampala is
ahead of UTC, so each new bound is weaker than or equal to the old one and every
row that satisfied `<= current_date` satisfies `<= business_date()`. Demonstrated
inside the window rather than argued from the dates alone:

```
 session_date | business_date        rows satisfying the old bound: 4
 2026-12-08   | 2026-12-09           revalidation passed on every row
                                     business_date() itself now accepted,
                                     which the old bound refused
```

A table carrying every date the old bound allowed, including its own boundary,
had the constraint dropped and re-added in the migration's form with the window
open. Revalidation passed, and the business day's today — the date the
application sends and the old bound refused — is now accepted.

**The views keep their column lists**, so their grants and the views that depend
on them survive the replacement.

**The migration changes nothing else, and this is checked rather than asserted.**
Two schemas were built from the same tree, one with the migration and one
without, and `pg_dump --schema-only` compared. Both dumps are **57,085 lines**,
and the whole difference is the seven date expressions across those six objects:

```
-    CONSTRAINT loan_recovery_actions_action_date_not_future CHECK ((action_date <= CURRENT_DATE)),
+    CONSTRAINT loan_recovery_actions_action_date_not_future CHECK ((action_date <= public.business_date())),
-    CONSTRAINT loan_collateral_valued_not_future CHECK ((valued_on <= CURRENT_DATE))
+    CONSTRAINT loan_collateral_valued_not_future CHECK ((valued_on <= public.business_date()))
-    CONSTRAINT loan_salary_employment_started_past CHECK (((employment_started_on IS NULL) OR (employment_started_on <= CURRENT_DATE))),
+    CONSTRAINT loan_salary_employment_started_past CHECK (((employment_started_on IS NULL) OR (employment_started_on <= public.business_date()))),
-    CONSTRAINT loan_business_trading_since_past CHECK (((trading_since IS NULL) OR (trading_since <= CURRENT_DATE))),
+    CONSTRAINT loan_business_trading_since_past CHECK (((trading_since IS NULL) OR (trading_since <= public.business_date()))),
-            WHEN (ra.promised_on >= CURRENT_DATE) THEN 'pending'::text
+            WHEN (ra.promised_on >= public.business_date()) THEN 'pending'::text
-            min(ra.follow_up_on) FILTER (WHERE (ra.follow_up_on >= CURRENT_DATE)) AS next_follow_up_on,
+            min(ra.follow_up_on) FILTER (WHERE (ra.follow_up_on >= public.business_date())) AS next_follow_up_on,
-            min(ra.follow_up_on) FILTER (WHERE (ra.follow_up_on < CURRENT_DATE)) AS overdue_follow_up_on
+            min(ra.follow_up_on) FILTER (WHERE (ra.follow_up_on < public.business_date())) AS overdue_follow_up_on
```

No other constraint, no trigger, no grant, no function and no view differs. No
account, posting rule or amount is touched anywhere in the migration, so it
cannot change a financial expectation or mask an arithmetic defect — the only
thing that moves is which day the database calls today.

**The guarantor functions are deliberately untouched.** They also read
`current_date`, but the inconsistent guarantor result reported earlier is not
explained by an age boundary — the boundary is not where the inconsistency sits —
and nothing in this work should change who may guarantee a loan before the actual
defect is established. The boundary suite's catalogue sweep excludes exactly these
two objects, `guarantor_candidates` and `loan_guarantors_check_eligibility`, and
says why.

---

## 3. Two ways to reproduce it at any hour — and they are not equivalent

| Lever | What it moves | Use it for |
| --- | --- | --- |
| `PGOPTIONS="-c app.business_now=…"`, or the built-in `setTestBusinessClock` | the business clock only | **faithful.** Session time zone and Node are untouched, so only the business day moves — which is the real defect |
| `alter role lending set timezone to 'Etc/GMT+12'` | the session's own date, backwards | **survives a database rebuild**, applies to every connection whatever the client library |

Both open the window. They are not interchangeable:

- The role-timezone lever leaves **Node** on UTC. Three tests in
  `security-and-recovery` take "today" from `new Date().toISOString()`, so under
  that lever the relationship is inverted for them and they fail for a reason the
  window would not produce. That is why a local run under it showed 14 failures
  where CI showed 11.
- `app.business_now` is honoured **only** for a table-owner session
  (`is_table_owner_session()` compares `session_user` against the owner of
  `public.loans`). `SECURITY DEFINER` does not widen it, and no application path
  — PostgREST authenticator, `service_role` — qualifies. It is a test lever and
  cannot be reached in production.

Used together they open the window by **two** days rather than one, which is what
`ca1f56f` loosens the boundary suite's precondition to allow.

### The "mirror image" skew is a measurement artifact, not a release risk

The release review reports a mirror case — the business clock a day *behind*
`current_date` — with a different set of 8 failures in `ledger-posting`,
`member-loan-approval`, `member-loan-concurrency` and `membership-hardening`, and
treats both skews as the same defect. They are not the same.

`Africa/Kampala` is UTC+3 all year and has no daylight saving. Across all 8,760
hours of a year, `business_date() - current_date` takes only the values **0 and
+1**, measured on this schema:

```
distinct offsets across every hour of 2027: 0, 1
```

The business date can never be behind the UTC date in production. The mirror
skew arises only when `app.business_now` is held at a fixed instant while real
UTC advances past midnight mid-run — an artifact of the pin, which no deployment
does. Those 8 tests are worth tidying for clock hygiene, but they are not a
release risk and should not hold the release.

---

## 4. The deterministic boundary suite

`tests/db/business-date-boundaries.test.ts` — 19 tests, no particular hour
required.

It pins the business clock to 22:30 UTC on the current date, asserts the window
is genuinely open before anything else runs, then for each of the four
user-supplied dates walks **yesterday, today and tomorrow**, asserting the
**constraint name** rather than only the SQLSTATE — which is what caught a wrong
enum value in my own first draft. It then checks promise status at −1 / 0 / +1
days (broken / pending / pending) and the `kept` arm, the follow-up next-versus-
overdue split at the same three days, and finally sweeps the catalogue for any
remaining `current_date` in a business-date position.

It keeps a disbursed loan for the recovery rows and a **draft** loan for
collateral, salary and business details, because a trigger refuses those past
draft with P0001 before any CHECK is reached.

**Negative control:** without the migration, **8 of the 19 fail**; with it, all
19 pass. The 11 that pass either way are the cases the defect never touched.

---

## 5. One pre-existing defect in the `database` gate, unrelated to any of this

Four assertions required a client number to be exactly `CL` plus five digits.
Three other places in the same repository say the opposite, and they are right:

| Where | What it says |
| --- | --- |
| `clients_client_number_shape` | `check (client_number ~ '^CL[0-9]{5,}$')` |
| `policy-reference.test.ts:18-19` | expects `CL<yy>1000`, then `CL<yy>1001` |
| `behaviour.test.ts:678` | `/^CL\d{2}\d{3,}$/` |

`reference_formats` gives the client scope a sequence width of 3, so the year's
first client is `CL26001` and its thousandth is `CL261000` — `lpad` does not
truncate, the number simply grows a digit. The schema allows it and one test
documents it deliberately.

A full database run consumes **1,094** client references. Every run therefore
crosses that boundary, and whether the gate went green depended only on whether
those four assertions happened to execute before the crossing — which depends on
file order, and vitest orders files by how long they took last time. That is how
it presented: three failures whose identity changed from run to run.

**Verified pre-existing.** The database suite at `3aa2ae4`, with none of this
branch's later work present and no clock pinned, fails `rls-clients.test.ts:253`
with `'CL261015'` against `/^CL\d{5}$/`. It predates the business-date work and
is independent of it.

**A fifth assertion of the same family was found by CI, not by grep.**
`concurrency-clients.test.ts` also asserted the *length*,
`toHaveLength(2 + 2 + format.padding)` — exactly 7 — which no search for a
pattern would turn up. CI run **48005008053** failed on it with `'CL261000'`
having length 8, after the same run's local equivalent had gone green: the
assertions that notice the crossing differ from run to run, which is the whole
character of this defect. It is now `toBeGreaterThanOrEqual`, since the sequence
is padded to *at least* `padding` digits.

All five now read the widening correctly, and the two assertions that are
deliberately narrow still are, because each constructs the state it asserts:

| Assertion | `CL26001` | `CL26999` | `CL261000` | `CL261015` |
| --- | --- | --- | --- | --- |
| `client-audit`, `rls-clients` ×2, `behaviour` — `/^CL\d{2}\d{3,}$/` | yes | yes | yes | yes |
| `concurrency-clients` — length `>= 7` | yes | yes | yes | yes |
| `policy-reference:18` — `/^CL[0-9]{2}1000$/`, deliberate | no | no | **yes** | no |
| `clean-slate:655` — `/^CL\d+1$/`, deliberate | yes | no | no | no |
| schema `clients_client_number_shape` | yes | yes | yes | yes |

Forcing the crossing by hand is awkward and worth knowing about: each of the four
suites resets `reference_sequences` for the client scope during its own setup, so
setting the counter to 1,200 and running one file does not reproduce it. That
self-cleaning is precisely why the failure only ever appeared in a full run and
why it moved between files.

### The product observation, which is a decision for the client and not a fix

`client` is the **only** scope with a padding below 4:

| Padding | Scopes |
| --- | --- |
| 2 | `branch` |
| **3** | **`client`** |
| 4 | `loan`, `payment`, `membership`, `membership_card`, `membership_fee`, `membership_meeting`, `membership_policy_transition`, `savings_account` |
| 5 | the remaining fifteen |

Clients are the most numerous entity in the system and the narrowest-numbered.
One full database run consumes **1,094** client references against **2,761**
loan, **2,123** journal and **409** payment — and `client` is the only one of
the four that crosses its own width. A lender registering a thousand clients in a
year is a lender doing well, and `CL261000` is then eight characters where
`CL26999` was seven.

Nothing breaks: `lpad` does not truncate, the schema's `{5,}` allows it, and no
column is fixed-width. But client numbers become variable-width where loan
numbers do not until the ten-thousandth loan, and anything downstream that aligns
them in a column, exports them to a fixed-width file or prints them on a card
should be looked at before a business passes its thousandth client.

**No product change is proposed here.** Changing the client padding to 4 or 5
would be a one-line seed-data change, but it alters the shape of every client
number minted afterwards while leaving the existing ones as they are, which is a
decision about the client's records and not a test correction. It is raised for
the decision, not taken.

---

## 6. The fixture corrections, and two the review missed

The release review's four QA-D9 corrections are incorporated by content in
`f6f281f` rather than rediscovered:

| File | Was | Now |
| --- | --- | --- |
| `cash-sufficiency.test.ts` | `current_date` | `public.business_date()` |
| `money-movement.test.ts` | `current_date + 1` | `public.business_date() + 1` |
| `reconciliation-as-of.test.ts` | `current_date + 1` | `public.business_date() + 1` |
| `separation-of-duties.test.ts` | `current_date` | `public.business_date()` |

Two further fixtures of the same family were found by running the **whole** gate
inside the window rather than the five files the review ran, and are in
`ca1f56f`:

| File | Call | What happened inside the window |
| --- | --- | --- |
| `agency-settlement.test.ts` | `submit_agency_cash_reconciliation(…, current_date + 1)` | refused as a **duplicate**, not as the future — so the assertion passed for the wrong reason and then failed on the message |
| `capital-funding.test.ts` | `record_capital_funding(…, current_date + 1, …)` | **accepted**, where the test expects a refusal |

Two more were required by the migration itself, and are inside `a2f8e73` for that
reason. This is the coupling the acceptance brief asked to be respected, and it
runs both ways: *before* the migration, correcting these fixtures' dates hits the
old constraint; *after* it, leaving them uncorrected reads a promise as broken
instead of pending.

| File | Why it had to move with the schema |
| --- | --- |
| `security-and-recovery.test.ts` | the promise insert, both `action_date` and `promised_on` |
| `dashboard-attention.test.ts` | all **ten** occurrences |

**The schema correction must be applied before, or with, these two. Not after.**

`current_date` still appears in **40** other database test files. They were left
alone deliberately: a blanket replacement across 40 files risks changing
financial expectations, which the acceptance order forbids, and the gate is the
instrument that identifies which ones actually matter. Each correction above was
made because a run proved it wrong, not because a grep found it.

---

## 7. What is certified

**The `database` gate is green in both directions**, locally, on `cfb4fa2`:

| Condition | Result |
| --- | --- |
| Inside the window (business date one day ahead, verified before the run) | **21 projects, 2,852 tests, 0 failures** |
| Outside it (offset 0) | **21 projects, 2,852 tests, 0 failures** |

The window was opened at midday, not waited for:

```
 session_date | business_date | ahead
 2026-12-07   | 2026-12-08    |     1
```

Also green locally on `cfb4fa2`: `eslint`, `prettier --check`, the unit and
integration projects (**104 files, 3,030 tests**), and `next build`.

**All four GitHub Actions gates are green on `bd51580`** — run
**48007457038**, started 2026-12-08T07:04:17Z, conclusion `success`:

| Gate | |
| --- | --- |
| `checks, unit/integration, build` | success |
| `database (real PostgreSQL)` | success |
| `browser E2E (production build, fresh seed)` | success |
| `security release rehearsal (PostgreSQL 17, real Auth)` | success |

`bd51580` is the certified commit.

Two earlier runs on the way there, recorded because each found something:

- **48005008053** (`cfb4fa2`) failed `database` on the fifth client-number
  assertion of §5 — the pre-existing defect, found by CI and not by grep, after
  the same project had gone green locally.
- **48006523252** (`a5daaf8`) failed `checks` on the formatting of one line in
  the test file corrected for that assertion. `prettier --check` is part of that
  gate; it was run on this handover and not on the file edited in the same
  commit. Corrected in `bd51580`.

`3aa2ae4`, the commit carrying FM-7, was also green on all four
(run **47991117921**).

### What the gates do not certify

Run 48007457038 started at **07:04 UTC**, and every run on this branch has
started outside 21:00–24:00 UTC. The gates therefore exercise the business-date
correction only in the hours where `current_date` and `business_date()` agree —
they cannot, on their own, show that the defect is fixed.

That is what `tests/db/business-date-boundaries.test.ts` is for: it pins its own
clock, so it tests the window whatever hour CI runs in, and it is inside the
`db` project that this run's `database` gate just passed. The full in-window
evidence is the local run above — 21 projects, 2,852 tests, both directions.

### The financial reconciliation

Double entry here is enforced by the schema, not by the tests. On
`journal_entries`: `journal_entries_assert_balanced`,
`journal_entries_guard_update`, `journal_entries_no_delete`. On `journal_lines`:
`journal_lines_assert_balanced`, `journal_lines_assert_funded`,
`journal_lines_no_update`, `journal_lines_no_delete`. An unbalanced entry cannot
be written and a posted line cannot be edited or deleted — corrections go
through a contra entry, which `withdrawal-fee-mode.write.spec.ts` exercises.

All seven triggers are present and unchanged after the migration; the schema
diff above is the evidence. The migration adds no posting rule and touches no
account.

The two fee modes reconcile, and the figures in the manual are the figures the
test posts:

| | Deducted from the payout | Collected separately |
| --- | --- | --- |
| Customer asks for | 47,300 | 52,700 |
| Fee | 1,900 | 2,300 |
| Customer receives | **45,400** | **52,700** |
| Cash at hand | one movement, −45,400 | two, −52,700 and +2,300 |
| Electronic float | +47,300 | +52,700 |
| Fee income (4570) | +1,900 | +2,300 |

In each mode the float equals the net cash plus the fee — 45,400 + 1,900 =
47,300, and 50,400 + 2,300 = 52,700 — so the entry balances either way, which
is what the spec asserts leg by leg before asserting `debits === credits`. What
differs between the modes is only the **gross** cash across the counter, and
that is the figure a cash count or a drawer dispute works from, which is why the
counter form makes the business state which one happened.

### FM-7 and the reconciliation fixture are preserved

Both are intact on this branch and in every commit above.

`[FM-7]` is the last test in the `.serial` describe of
`withdrawal-fee-mode.write.spec.ts`. It reverses the three postings FM-5 leaves
standing — deposit first, after refunding the drawer — and then asserts the
invariant that matters:

```ts
expect(restored['1320.DEMO_MTN.BR2601']).toBe(before['1320.DEMO_MTN.BR2601']);
expect(reading.status).toBe('open');
expect(reading.moved).toBe('false');
```

It exists because `agency.spec.ts:484` was failing and I wrongly called it a
flake. It is not one: run **47943657562** attempt 2 re-ran the same commit
between 00:06 and 00:36 UTC — outside the window, nothing re-pushed — and the
`database` job went green while the browser job failed on exactly that one test.
The cause was my own new spec moving the seeded float account, and `agency.spec.ts`
runs before it alphabetically. `playwright.config.ts` sets `retries: 0` with the
comment that a flake here is a defect, and it was right.

---

## 8. One thing to correct in the record before counting confirmations

The latest acceptance brief lists eight findings as independent verification from
two other reviewers. Five of them — the eight timezone-sensitive schema objects,
the role-scoped timezone lever, the schema-before-test ordering requirement, the
closing-off of the guarantor age boundary as an explanation, and the §5.2
screenshot-numbering corrections — are the specific contents of
`PHASE-7-TIMEZONE-VERIFICATION.md`, which I wrote and pushed as `3aa2ae4` on
this branch.

They are my own findings returning, not additional corroboration of them. A
reviewer counting independent confirmations before certifying would be
double-counting. The findings themselves stand; what does not stand is the count.

Genuinely independent, and incorporated here: the four QA-D9 fixture corrections,
and the `app.business_now` lever, which is the better of the two and is the one
the boundary suite uses.

---

## 9. Screenshot numbering, and the manual

The K-85 collision is resolved by honouring the plan rather than the chapter: the
payment-method register keeps the plan's **K-85**, the float reconciliation its
**K-86**, *Register a service* moves to the vacated **K-89**, and K-87 and K-88,
the two fee modes, do not move — they are the correction's own evidence.

Verified on disk: the chapter's register has **31 rows**, there are **31**
evidence files, every row has a file, every file has a row, and no number is
issued twice. One stale citation was found and corrected while checking this:
§5.3 of `PHASE-7-ACCEPTANCE-DECISIONS.md` cited `/settings/payments` as figure
K-86; it is K-85.

Both withdrawal fee modes are documented in §9 of the chapter, and the figures in
the prose are the figures the test posts — 47,300 with a 1,900 fee deducted, and
52,700 with a 2,300 fee collected separately. The two posting tables are
arithmetically consistent with the spec's asserted legs: in each mode the
electronic float equals the net cash plus the fee.

**`CLIENT-DOCUMENTATION-PLAN.md` still needs the fourteen rows K-87 to K-100
added.** That file is on `polytos-integration` and this branch does not edit it.
The rows are written out ready to apply in `PHASE-7-ACCEPTANCE-DECISIONS.md` §5.2.

---

## 10. What was not done, and why

- **No application file was modified**, and no functionality was added.
- **No competing timezone migration.** The one migration here is the one the
  diagnosis calls for.
- **`polytos-integration`, `polytos-release-qa` and `main` are untouched**; the
  integration branch was read only.
- **Production was not accessed and nothing was deployed.**
- **Guarantor eligibility is unchanged**, pending a real diagnosis.
- **The 40 remaining fixture files** carrying `current_date` are listed as a
  known latent surface, not corrected speculatively.

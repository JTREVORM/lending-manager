# POLYTOS — loan correction, draft completion and repeat-borrower investigation

Borrowers are identified by client number, loan number and source register row, never by name:
this repository is public. The names, telephone numbers and identification numbers behind these
identifiers are in `work/polytos-loan-correction-named-annex.md`, which `.gitignore` refuses.

**Prepared:** 2026-12-13 · **Branch:** `claude/cool-newton-iehrad` · **Status:** investigation only.
**Production was read, never written.** No migration applied, nothing merged, nothing deployed.

Production project: `polytos-management-system` (`lbmgfummtfqivjrjdcbx`).
Branch (business): Head Office `BR2601` — `1655ce5f-2ccd-404c-8bc4-35a06364c4af`.

---

## 1. Executive summary

Three problems were reported. All three are the same underlying omission wearing three faces:

> **The system can write a loan agreement, but it cannot restate one.**
> Everything about a loan freezes the instant it leaves `draft`, and the only
> escape the code offers is *"Cancel it and issue a new loan."* Where the loan
> is already `active`, not even that exists — `active` has exactly one exit,
> `cleared`.

On top of that sit four narrower defects that turned an awkward situation into a dead end:

| # | Root cause | Reported symptom |
|---|---|---|
| RC1 | No principal/terms correction path after `draft`; no `active → anything` correction edge | "Staff cannot correct a customer's principal" |
| RC2 | The product form says Individual Loans needs **no** guarantor; approval requires **one** (business setting). A draft can be submitted short of guarantors, and guarantors then become un-editable | "borrower `CL26045` has a draft application staff cannot complete" |
| RC3 | A carried-over client keeps `profile_incomplete = true` and is refused a new loan. 41 of 48 clients are in that state, and **no screen in the application shows the worklist** | "borrower `CL26041` completed a loan and took another; staff cannot register the new one" |
| RC4 | The interest engine computes interest from principal × rate. **No whole basis-point rate reproduces the client's agreed interest** for 3 of the 4 loans | Why a "correction" could not simply be re-typed |
| RC5 | Nothing prevents a duplicate client record. Two were created as workarounds, splitting two borrowers' histories in two | borrower `CL26045` and borrower `CL26041` each exist twice |
| RC6 | *(latent, not yet triggered)* Reversing a carried-over opening paid-to-date record posts a **cash credit and an income debit that never happened** | The button staff would have reached for next |
| RC7 | A loan handed out before it was entered cannot be registered with its real date — `generate_loan_schedule` anchors on `disbursed_at`, which the trigger stamps `now()` | borrower `CL26041`'s new loan, the unregistered borrower's loan |

Direct evidence that RC1 is what staff actually met, from `audit_log`:

```
2026-12-10 18:56:02+00  the Owner/Administrator  loan.cancelled  LN260048
   cancellation_reason: "Need to correct principal"
```

An Owner/Administrator — holding every loan capability there is — cancelled a loan
rather than correct it, and wrote the reason in the cancellation.

---

## 2. Method

* Read-only SQL against production via the Supabase MCP tool (`SELECT` and
  `STABLE` function calls only). No `INSERT`/`UPDATE`/`DELETE`/DDL was issued.
* Function bodies, triggers, RLS policies and constraints read from
  `pg_proc` / `pg_trigger` / `pg_policy` / `pg_constraint` — the live
  definitions, not the migration files.
* Application behaviour read from this repository at `claude/cool-newton-iehrad`
  (`lib/loans/*`, `components/loans/*`, `app/(app)/loans/**`).
* Cutover context from `docs/LEGACY-IMPORT-DRY-RUN.md` and
  `docs/LEGACY-IMPORT-HANDOVER.md`.

---

## 3. Identity resolution — the exact records

Similar names are the main hazard here. Four women in the register share one
given name, two of them with surnames that differ by a single letter, and two
of the four borrowers in scope were imported under a misspelling of their own
name. Resolving the four supplied rows by name alone is therefore unsafe. The
records below were established by client number, telephone number, NIN, loan
figures and the audit trail. The names behind the client numbers are in the
annex named in the header.

### 3.1 Clients

| Client | `client_number` | `clients.id` | Origin | Profile |
|---|---|---|---|---|
| **Borrower `CL26044`** | `CL26044` | `b1ea676f-3678-4bc3-8fd3-874c6b1dbeac` | Legacy import, `xlsx:Sheet1:row46` | complete |
| **Borrower `CL26041`** *(the real, historical record)* | `CL26041` | `cfcfda36-6d0a-43bc-b161-6e4d8cd39c9b` | Legacy import, `xlsx:Sheet1:row43` | **incomplete** — missing phone, sex, date of birth, occupation, village/area, district |
| `CL26048` *(duplicate, created as a workaround)* | `CL26048` | `eca8124c-6d0a-4d69-a9d5-8adef99207c3` | Counter registration, 2026-12-10 07:13 | complete, has portal login |
| **Borrower `CL26045`** *(the record carrying the loan)* | `CL26045` | `cfb5540e-d3b8-483a-96b0-2303faf7c744` | Legacy import, `xlsx:Sheet1:row47` (imported under a misspelt name, corrected 2026-12-10 19:15) | complete |
| `CL26001` *(duplicate)* | `CL26001` | `1998b04a-39bb-4ef4-a85f-e29a3a36d521` | Counter registration, 2026-12-09 **13:43** | complete, has portal login |
| **Borrower with no record** *(annex row 3)* | — | — | **No record exists** | — |

**The borrower `CL26045` duplicate is a cutover-ordering artefact, not staff error.**
`CL26001` was registered at 13:43:05 on 9 December and its loan drafted at
13:58:21. The legacy import ran at **14:06:45** — 23 minutes later — and created
`CL26045` from row 47 of the register. Staff entered the loan by hand, then the
import brought the same loan in again. Both records carry the same telephone
number. Their NINs differ, however, so **one of the two is mistyped and staff
must say which** before any merge. Both numbers are in the annex.

**The unregistered borrower is absent because her register row was held at cutover.** 49 data
rows were validated; 46 were imported. Three were never imported: `row17`,
`row26`, `row48`. `row48` is the known duplicate of `row12`'s name, so the
unregistered borrower is `row17` or `row26` — both held for unreadable figures. Her supplied
figures match neither held row as recorded, which is consistent with the figures
now being the Secretary's corrected version. **Which source row she is must be
confirmed from the original register**, which is deliberately not in this
repository.

### 3.2 Loans

| Loan | `loans.id` | Client | Status | Product |
|---|---|---|---|---|
| `LN260044` | `82d3b1ae-5884-4194-be2f-d27829ab16d6` | `CL26044` borrower `CL26044` | **active** | `IL-LEGACY` |
| `LN260041` | `3a336199-284b-4e52-a7cd-87bcc3202d76` | `CL26041` borrower `CL26041` | **cleared** 2026-12-09 16:45 | `IL-LEGACY` |
| `LN260048` | `b19f21ef-8726-4e59-986e-9d24ce01477e` | `CL26048` (duplicate) | **cancelled / rejected** 2026-12-10 18:56 | `IL` |
| `LN260045` | `cda9835b-9d8b-46ba-b437-b77693d51eb1` | `CL26045` borrower `CL26045` | **active** | `IL-LEGACY` |
| `LN260001` | `a3ccb296-af00-48ff-8e28-34e8332c3406` | `CL26001` (duplicate) | **pending_approval**, stuck | `IL` |

---

## 4. Root causes, with evidence

### RC1 — There is no loan-correction workflow, before or after disbursement

**Evidence — database.** `public.loans_guard_transition()` (BEFORE UPDATE on
`loans`), verbatim:

```sql
if old.status <> 'draft' then
  if new.principal_amount is distinct from old.principal_amount
     or new.loan_term_months    is distinct from old.loan_term_months
     or new.repayment_frequency is distinct from old.repayment_frequency
     or new.client_id           is distinct from old.client_id
     ...
    raise exception
      'The agreed terms of a loan cannot be changed after it leaves draft. Cancel it and issue a new loan.';
```

and the permitted transitions:

```
draft → pending_approval | cancelled
pending_approval → draft | approved | cancelled
approved → active | cancelled
active → cleared
cleared → active        (reversal reopening only)
```

`active` has **one** exit. A disbursed loan whose principal is wrong — exactly
borrower `CL26044`'s `LN260044` — cannot be corrected, cancelled, or re-issued.
There is nothing staff could have clicked.

**Evidence — no such routine exists.** A search of production for any function
matching `%correct%`, `%amend%`, `%restate%`, `%revise%`, `%adjust%` returns
reversal and registry-revision functions for cash, agency, expenses, savings and
payment channels — and **nothing for a loan**. `import_legacy_loan` itself names
the missing capability in its own refusal message:

```
'Source row % was already imported as loan %, with different figures.
 Correct the imported loan deliberately rather than re-importing it;'
```

…referring to a correction path that was never built.

**Evidence — audit trail.** `loan.updated` appears **once** in the entire audit
log (2026-12-02, a draft). `loan.cancelled` appears once, with the reason
`"Need to correct principal"`. The actor holds `owner_admin`, i.e.
`loans:approve`, `loans:cancel`, `loans:disburse`, `loans:update_draft`. This
was never a permissions problem.

**Evidence — the UI agrees.** `app/(app)/loans/[loanId]/edit/page.tsx` redirects
away unless `termsAreEditable(loan.status)`; `components/loans/loan-lifecycle-panel.tsx`
offers *"Return for correction instead"* only for `pending_approval`, and only to
a holder of `loans:approve`, as a small text link below the approve button.

### RC2 — Borrower `CL26045`'s application is stuck on a guarantor the form said was not needed

**Evidence.** Running the live validator read-only:

```sql
select * from public.validate_loan_for_approval_internal('a3ccb296-…');
-- failure_code: insufficient_guarantors   detail: 1
```

`LN260001` has zero guarantors (`loan_guarantors` holds exactly one row in the
whole database, and it belongs to `LN260048`).

The requirement is `greatest(business_settings.min_guarantors_required,
loan_products.min_guarantors)`:

* `business_settings.min_guarantors_required = **1**`
* product `IL` "Individual Loans" → `min_guarantors = **0**`, `guarantor_required = **false**`

So approval demands one. But the forms read only the product:

* `components/loans/loan-form.tsx:368` → *"None required by this product"*
* `components/loans/loan-application-form.tsx:569` → *"This product requires none."*

Staff were told no guarantor was needed, submitted, and only then met
*"This client needs at least 1 active guarantor before a loan can be approved."*

**And by then it was too late.** `public.loan_guarantors_check_eligibility()`:

```sql
if v_loan.status <> 'draft' then
  raise exception
    'Guarantors cannot be changed on a % loan. They are part of the application.';
```

`submitLoanAction` (`lib/loans/actions.ts:429`) performs **no** pre-flight check
— it simply writes `status = 'pending_approval'`. The only way back is
`returnLoanToDraftAction`, which requires `loans:approve` — so a
Secretary/Treasurer who submits a guarantor-less draft cannot undo it.

A warning for this exact trap was added to the application screen in commit
`e2dde84` on **2026-12-11 11:11 UTC** — about 16 hours *after* staff hit it at
2026-12-10 18:57. The guidance now exists; the defect it describes does not.

### RC3 — A carried-over borrower who repays in full still cannot borrow again

**Evidence.** `public.loans_require_complete_client_profile()` fires `BEFORE
INSERT OR UPDATE` on `loans` and raises:

```
'% has an incomplete profile, so a new loan cannot be issued. Missing: %.
 Complete the client profile first; repayments on existing loans are unaffected.'
```

For `CL26041` borrower `CL26041`, read live:

```
profile_incomplete = true
client_missing_details() = {phone, sex, dateOfBirth, occupation, villageArea, district}
```

She cleared `LN260041` in full (172,500 of 172,500) on 2026-12-09 and is still
refused a new loan. Staff's workaround — a fresh client record `CL26048` the next
morning — is precisely what the refusal pushes a person towards.

**The worklist exists but is invisible.** The view
`public.client_incomplete_profiles` holds all **41** affected clients.
`grep -r client_incomplete_profiles lib app components` returns **nothing** —
no screen in the application reads it. There is no "complete these profiles"
queue, and the refusal message does not link to the completion form. Separately,
`lib/validation/client.ts`'s update schema requires all six fields in one
submission, so partial completion is impossible.

### RC4 — The interest engine cannot express the agreed interest

The business prices from the **total repayable**: principal is the total divided
by 1.15, rounded down to the nearest 100, and interest is the remainder. The
system prices the other way: `approve_loan` computes
`total_interest = sum(calculate_loan_breakdown(principal, rate_bps, term))`.

Computed live against the production engine:

| Borrower | Principal | **Agreed interest** | @1499 bp | @1500 bp | @1501 bp | @1502 bp | @1503 bp |
|---|---:|---:|---:|---:|---:|---:|---:|
| borrower `CL26041` | 273,900 | **41,100** | 41,058 | 41,085 | 41,112 | 41,140 | 41,167 |
| borrower `CL26044` | 305,200 | **45,800** | 45,749 | 45,780 | 45,811 | 45,841 | 45,872 |
| the unregistered borrower | 434,700 | **65,300** | 65,162 | 65,205 | 65,248 | 65,292 | 65,335 |
| borrower `CL26045` | 150,000 | **22,500** | — | **22,500** ✔ | — | — | — |

**No whole basis-point rate reproduces three of the four agreed figures.** The
nearest misses are +12, +11 and −8 shillings. The brief's requirement to
*"preserve the exact contractual interest amounts"* is therefore unsatisfiable
through `approve_loan` as it stands. Only a path that writes the agreed interest
directly — which is what `import_legacy_loan` does, and only `import_legacy_loan`
does — can honour the contract.

This is also why `LN260048` carried principal `273,913`: that is
`315,000 ÷ 1.15` to the shilling. Staff were reverse-engineering the principal to
make the engine land on the agreed total, discovered it could not, and cancelled.

### RC5 — Nothing prevents, detects or repairs a duplicate client

`pg_constraint` on `public.clients` carries uniqueness on `client_number` and
`profile_id` only. There is **no** unique or near-match constraint on name,
telephone or NIN, and `client_identities.nin` is not unique either. No
duplicate-detection code exists in `lib/clients/`.

Result: `CL26001`/`CL26045` share a telephone number, and `CL26041`/`CL26048`
are the same borrower under two spellings. Each pair splits one person's credit
history across two files — the repayment record, the arrears history and the
one-active-loan ceiling all stop working for them. There is no merge function.

### RC6 — Latent: reversing an opening paid-to-date invents a cash movement

Not yet triggered, and the next thing staff would try on borrower `CL26044`.

A carried-over paid-to-date is a `loan_payments` row with
`is_legacy_opening = true`. `import_legacy_loan` deliberately posts **no**
journal entry for it: *"no cash was received and no journal entry is posted for
it."*

`public.reverse_payment()` has **no** `is_legacy_opening` guard. It calls
`post_reversal_journal`, which looks up the original entry by
`source_type = 'loan_repayment'` (there is none, so `NULL`), calls
`release_or_assert_receipt_reversal(NULL, <branch cash account>, amount)` — which
falls through to `assert_cash_funds_available` — and then posts:

```
Dr 1200 Loans Receivable   <allocated principal>
Dr 4100 Interest Income    <allocated interest>
Cr 1010 Cash at Hand       <full amount>
```

For `LN260044`'s opening record that is **Cr cash 30,000** for money that never
arrived and **Dr Interest Income 4,329** against income never recognised. Cash
at hand (521,000) is sufficient, so **the write would succeed**, silently.

The application has no idea this distinction exists: `grep -r is_legacy_opening
lib app components` returns nothing, and
`app/(app)/payments/[paymentId]/page.tsx:286` offers the reversal panel to any
holder of `payments:reverse` for any payment.

### RC7 — A loan given out before it was entered cannot carry its real date

`generate_loan_schedule` anchors every due date on
`(loans.disbursed_at at time zone <tz>)::date`, and `loans_guard_transition`
stamps `disbursed_at := now()` on `approved → active`, refusing any supplied
value. `post_disbursement_journal` likewise posts today. So a loan handed over on
10 December and entered on 13 December gets a 13 December schedule and a
13 December cash movement.

`generate_loan_schedule` v3 also derives the daily collection itself —
`ceil(total / collections)` rounded **up** to the next UGX 500 — so an agreed
daily figure of 11,000 cannot be honoured either. `import_legacy_loan` accepts
the agreed daily; the native path does not.

---

## 5. Existing versus correct figures

All amounts UGX. "Existing" is what production holds today, read from `loans`
and the derived `loan_balances` view.

### 5.1 Borrower `CL26044` / `LN260044` (active) — **restatement required**

| | Principal | Interest | Total | Paid | Balance |
|---|---:|---:|---:|---:|---:|
| **Existing** | 255,000 | 38,500 | 293,500 | 30,000 | 263,500 |
| **Correct** | **305,200** | **45,800** | **351,000** | **60,000** | **291,000** |
| Difference | +50,200 | +7,300 | +57,500 | +30,000 | +27,500 |

Imported from `xlsx:Sheet1:row46` under a misspelling of her surname, with a
daily collection of 11,000 and 27 instalments; the spelling was corrected on
2026-12-12 13:50.
The single posted payment is the opening record `PAY260043` (30,000,
`is_legacy_opening = true`). Derived split today: principal paid 25,671, interest
paid 4,329, principal remaining 229,329.

### 5.2 Borrower `CL26041` — **new loan to register**

| | Principal | Interest | Total | Paid | Balance |
|---|---:|---:|---:|---:|---:|
| Previous loan `LN260041` (cleared, correct) | 150,000 | 22,500 | 172,500 | 172,500 | 0 |
| **New loan — existing record** | *none* | — | — | — | — |
| **New loan — correct** | **273,900** | **41,100** | **315,000** | **31,500** | **283,500** |

The abandoned attempt `LN260048` sits on the duplicate `CL26048` at principal
273,913, `total_interest = 0`, `total_expected_repayment = 0`, status
`cancelled`/`rejected`, with one consented guarantor (a sister, named in the annex; consent
signed 2026-12-10 09:43). Its proposed disbursement date is **2027-01-10**, which
is a year out and would have been refused as a future-dated agreement.

### 5.3 The unregistered borrower (annex row 3) — **no record at all**

| | Principal | Interest | Total | Paid | Balance |
|---|---:|---:|---:|---:|---:|
| **Existing** | *no client, no loan* | — | — | — | — |
| **Correct** | **434,700** | **65,300** | **500,000** | **38,000** | **462,000** |

### 5.4 Borrower `CL26045` / `LN260045` — **already correct**

| | Principal | Interest | Total | Paid | Balance |
|---|---:|---:|---:|---:|---:|
| **Existing `LN260045`** | 150,000 | 22,500 | 172,500 | 0 | 172,500 |
| **Correct** | 150,000 | 22,500 | 172,500 | 0 | 172,500 |

**Exact match. No financial correction is required for this borrower.** The
"draft that cannot be completed" is `LN260001` on the duplicate `CL26001`, for
100,000 at reducing balance — the hand-entered version of the same real-world
loan, made 23 minutes before the import brought it in properly. **Completing it
would double-count the loan.** It should be refused and the duplicate client
merged, not finished.

---

## 6. Who else is affected

| Condition | Count | Consequence |
|---|---:|---|
| Clients with `profile_incomplete = true` | **41** of 48 | Each is refused a new loan on repayment, with no worklist to pre-empt it (RC3) |
| Active loans held by a client with an incomplete profile | **38** of 48 loans | Every one of these borrowers hits RC3 the day they clear |
| Loans whose `total_interest` the engine cannot reproduce from `(principal, rate_bps, term)` | **28** of 48 | Any restatement of these must write the agreed interest directly (RC4) |
| Loans with a legacy opening paid-to-date record | 45 (all imported loans with `paid > 0`) | Each is one reversal away from an invented cash credit (RC6) |
| Loans in a non-`draft` state | 47 of 48 | None can have its principal corrected (RC1) |
| Register rows never imported | `row17`, `row26`, `row48` | At least one is a real borrower with a live loan off-system (the unregistered borrower) |
| Duplicate client pairs | 2 | `CL26001`/`CL26045`, `CL26041`/`CL26048` |

This is not four bad records. **Every carried-over borrower in the book will meet
RC3 as they finish repaying**, and more than half of the book cannot be corrected
at all if a figure turns out to be wrong.

---

## 7. Proposed permanent fixes

Designed to match the conventions already in this schema: database-enforced,
`SECURITY DEFINER` with `search_path = ''`, capability-checked, attribution
stamped by the database, reconciliation asserted inside the transaction, and
every rule stated **before** the `auth.uid() is null` trusted-path exemption so
`service_role` is bound by it too.

### F1 — `restate_loan_agreement()` — the missing correction workflow *(migration)*

A single Owner-only function that restates an existing agreement's figures,
rebuilds everything derived from them, and makes the ledger follow.

```
restate_loan_agreement(
  p_loan_id uuid, p_principal bigint, p_agreed_interest bigint,
  p_total_repayment bigint, p_daily_repayment bigint, p_reason text
) returns uuid
```

Rules, in this order:

1. **Arithmetic, re-checked here** — `total = principal + interest`;
   `paid ≤ total`; all positive. Same refusals, same wording style, as
   `import_legacy_loan`.
2. **Reason mandatory**, at least ~20 characters. A restatement without a stated
   reason is not a record anybody can be held to (ADR-025's reasoning).
3. **Capability** — a new `loans:restate`, granted to `owner_admin` only. Not
   folded into `loans:approve`: approving a loan the business is about to write
   and restating one it already wrote are different acts with different risk.
4. **Second-officer confirmation for a disbursed loan.** `approved` and `active`
   loans require a second active officer to confirm, using the existing
   separation-of-duties machinery (`20261121000100_separation_of_duties_sqlstate.sql`).
   A `draft`/`pending_approval` restatement needs one officer.
5. **Refused outright** where it cannot be made true: a `cleared` loan (reverse
   the final payment first, which already reopens it), a `cancelled` loan
   (nothing to restate), and any loan where `total_paid > p_total_repayment`.
6. **Rebuild**, in one transaction: delete and re-insert `loan_periods` (one
   flat period carrying the agreed interest), `loan_schedules` and
   `loan_installments` at the agreed daily figure, then re-derive
   `payment_allocations` for every posted payment using the system's own rule
   (earliest collection first, interest before principal) — the same CTE
   `import_legacy_loan` uses, so a restated loan's coverage, arrears and payoff
   figures come from identical arithmetic to a native one.
7. **Assert, do not assume** — scheduled principal, interest and total must equal
   the agreed figures to the shilling; no negative component; allocations must
   sum to amounts actually paid; `loan_balances.total_outstanding` must equal
   `total − paid`. Any failure raises and takes the whole restatement with it.
8. **Post the ledger correction** as a new `journal_entries.source_type =
   'loan_restatement'`, referencing the loan — derived by reading the loan book
   back, never predicted (§8).
9. **Write `loan_restatements`** — a new append-only register: loan id, every
   before and after figure, the reason, both officers, timestamps. Guarded
   against UPDATE/DELETE exactly as `legacy_loan_imports` is.
10. **Relax `loans_guard_transition` by exactly one notch.** The terms freeze
    stays, with one exception: a transaction that has set the function-scoped
    marker `app.loan_restatement = 'on'` may change
    `principal_amount`, `total_interest`, `total_expected_repayment` and
    `interest_rate_bps`. The marker is set only inside this function, mirroring
    `app.legacy_loan_import`. Status, `client_id`, `loan_number`, provenance and
    attribution stay frozen for every caller.

This is the fix that makes staff self-sufficient: borrower `CL26044`'s loan becomes
correctable from the loan screen, and so does every one of the other 47.

### F2 — `take_on_existing_agreement()` — register a loan already running *(migration)*

`import_legacy_loan` already does nine-tenths of this, and does it well. Generalise
it so it is a standing capability rather than a one-off cutover script:

* Takes an explicit **agreement date** (refused if in the future, as today) and
  anchors the schedule on it instead of `now()` — fixing RC7.
* Takes the **agreed principal, interest, total and daily figure** directly —
  fixing RC4.
* Takes a **funding treatment**, which is the decision that matters:
  * `opening_position` — money left before these books opened. Dr 1200 / Cr 3000,
    **no cash leg, no income leg**. Exactly today's behaviour. For the unregistered borrower.
  * `cash_already_paid_out` — money left the till after cutover but was never
    recorded. **Cr the named cash account, Dr 1200**, dated the agreement date,
    through `assert_cash_funds_available` so it cannot take the till negative.
    For borrower `CL26041`'s new loan.
* Records already-collected repayments the same way: as an opening record when
  pre-cutover, or as real receipts with cash legs when post-cutover.
* Registers each take-on in `legacy_loan_imports` (renamed in spirit, or a
  sibling `loan_takeovers`) with the same fingerprint idempotency, so a repeated
  run writes nothing.
* Capability: a new `loans:take_on`, `owner_admin` only, with the same
  second-officer confirmation as F1.

### F3 — Agreed total on a new application *(migration + UI)*

So the business never has to reverse-engineer a principal again:

* Add nullable `loans.agreed_total_repayment`.
* The application screen gains one optional field: *"Agreed total repayable"*.
* `approve_loan`, when it is set, takes
  `total_interest = agreed_total − principal` instead of calling the engine, and
  then **asserts the engine as a control**: the implied monthly rate must fall
  inside the product's band, and the difference from the engine figure must be
  within a tolerance (proposed: the greater of 0.5% of interest or UGX 1,000,
  stored on `business_settings` so the Owner sets it, not the code).
  Outside that, it refuses and names both figures.
* `loans_guard_transition` freezes the new column on leaving draft, like every
  other agreed term.

This keeps the engine as the guard against a mistyped total while letting the
contract be the contract. borrower `CL26045`'s 150,000/22,500 passes untouched; borrower `CL26041`'s
273,900/41,100 passes at +15 against the engine; a typo of 315,000 as 3,150,000
is refused.

### F4 — An application cannot become un-completable *(migration + UI)*

1. **Pre-flight on submission.** `loans_guard_transition` refuses
   `draft → pending_approval` when the effective guarantor minimum is unmet,
   naming it. `submitLoanAction` checks first and reports it in words, so the
   refusal arrives on the screen that can still fix it.
2. **The author may pull back their own submission.** `pending_approval → draft`
   currently needs `loans:approve`. Add: the holder of `loans:submit` who is
   `submitted_by` may return their own application to draft while it is still
   unapproved. Nobody else's — the moment a reviewer has acted, it is theirs.
3. **The forms must state the effective requirement.**
   `components/loans/loan-form.tsx:368` and
   `components/loans/loan-application-form.tsx:569` must read
   `greatest(settings.minGuarantorsRequired, product.minGuarantors)`, not the
   product alone. Today they tell staff "None required by this product" for a
   product approval will refuse without one. `lib/data/loan-form.ts` and
   `lib/data/loan-application.ts` must carry the settings figure to do it.
4. **Settings validation.** Refuse saving a product whose `min_guarantors` is
   below `business_settings.min_guarantors_required` without saying so, or show
   the effective figure on the product screen.

### F5 — Carried-over borrowers reach the counter *(UI, no migration)*

1. **Surface `client_incomplete_profiles`.** It exists and nothing reads it. A
   worklist page under Clients — 41 names, what each is missing — plus a count
   badge, so completion happens before a borrower is at the counter.
2. **Make the refusal actionable.** The `loans_require_complete_client_profile`
   message is good prose; the screen should turn it into a link to that client's
   completion form with the missing fields highlighted.
3. **Allow partial completion.** Split `lib/validation/client.ts`'s update schema
   so a legacy client can be completed field by field, with
   `profile_incomplete` clearing only when all six are present. Today one
   submission must carry all six.
4. **Prompt at clearance.** When a loan clears for a client with
   `profile_incomplete`, say so on the clearance confirmation: *"Before this
   client can take another loan, their profile needs …"*.

### F6 — Duplicate clients: prevent, detect, merge *(migration + UI)*

* **Prevent** — unique index on `client_identities.nin` where not null. Two
  people cannot share a National Identification Number, and today nothing says so.
* **Detect** — `pg_trgm` on `clients.full_name` plus a
  `find_possible_duplicate_clients(name, phone, nin)` function; the registration
  form shows near matches and asks for an explicit confirmation before creating
  a second record. Exact phone match in particular should be hard to walk past.
* **Repair** — `merge_client_records(p_keep uuid, p_merge uuid, p_reason text)`,
  Owner-only with second-officer confirmation: re-points loans, payments,
  savings, guarantor links, identities and remarks; keeps whichever portal login
  the Owner names (`clients_profile_id_key` is unique, so one must be released);
  archives the merged record with a pointer to the survivor; writes an audit
  entry carrying both client numbers. Asserts that the survivor's derived
  balances equal the sum of both before and after.

#### What implementation found, and what changed

Two parts of the proposal above did not survive contact with the schema. Both
are recorded here because the reasoning matters more than the plan did.

**"Prevent" was already done, and it protects almost nothing.**
`client_identities_nin_unique` has existed since cutover
(`20261003000200_clients.sql`). A read-only rehearsal against the live register
measured what it is worth:

| | |
|---|---|
| borrowers in the register | 48 |
| holding a National Identification Number | **7** |
| holding none | 41 |
| of those 41, also holding no telephone number | 41 |
| NIN conflicts | **0** |
| known duplicate pairs the index caught | **0 of 2** |

Neither known duplicate pair carries a NIN on either side, so neither was ever
in reach of the index. What would have caught them is the telephone number —
one pair shares one — and the name. So detection, not the constraint, is the
control that matters, and nothing here makes a NIN mandatory: refusing a loan
over a missing one is F5's subject.

`nin_conflicts()` keeps the rehearsal as a function, so the question can be
asked again before anybody tightens the rule further.

**The name threshold is 0.45, measured rather than chosen.** Across the 1,128
pairs 48 borrowers make: 15 score ≥ 0.30, 10 ≥ 0.40, **5 ≥ 0.45**, 4 ≥ 0.50,
1 ≥ 0.60. The two real pairs score 0.842 and 0.480, so 0.45 is the loosest
threshold that catches both, and at that setting the whole register yields five
candidates — two real and three names that merely resemble one another. 0.50
would miss the pair the system most needs to find.

**"Re-points loans, payments, savings, guarantor links, identities and remarks"
is not possible, and would not be right.** Thirty-one tables name a client. Ten
refuse UPDATE outright through `reject_mutation()`, with no trusted-path
exemption and no capability that lifts it — `savings_transactions`,
`client_remarks`, `loan_penalties`, `legacy_loan_imports`, `loan_restatements`,
`loan_take_ons` and the four snapshot tables. Of the twenty-one that allow an
UPDATE, each carries a guard freezing its own key columns, and all but three of
those guards refuse to let the client be changed: `loan_payments` because a
receipt names the file it was received against, `loan_guarantors` because
guarantors are part of an application and are frozen once it leaves draft, and
so on.

So a merge moves three things, and they are the three that change a
forward-looking control:

1. **the loans** — the one-active-loan ceiling, arrears, credit history and
   member loan eligibility are all counted against `loans.client_id`, and a
   live loan left on the duplicate is exactly what let one borrower hold two
   at once;
2. **the National Identification Number and document**, where the survivor
   holds neither — the number moves rather than the row, because the cutover
   import gave every carried-over borrower an identity row holding nothing;
3. **the guarantor associations**, which are about the person rather than any
   one loan.

Everything else stays where it is and is read through
`clients.merged_into_client_id`. That is also why the duplicate is **retained
and marked `merged`** rather than archived or deleted: the file that is no
longer a person still answers for the history written against it. Nothing is
lost and nothing is rewritten.

The merge refuses two records carrying different NINs, refuses a survivor that
has itself been merged away, refuses the officer who registered the duplicate
while another holder of `clients:merge` exists, is idempotent on a repeated
call, and asserts the loan count and the whole collection total equal on the
other side inside the same transaction. `client_merges` records both client
numbers, what each file held before, what the survivor holds after, exactly
what moved, and any portal login released.

One consequence is worth stating plainly rather than hiding: where both files
hold an active loan, the merge leaves the survivor holding two, above the
`max_active_loans_per_client` ceiling of one. That state is what the duplicate
created; the merge reveals it. Refusing the merge would leave the two files
apart, which is worse, and a *further* loan is then refused by the ordinary
rule.

### F7 — A carried-over opening record cannot be reversed into cash *(migration + UI)*

* `reverse_payment` refuses when `is_legacy_opening = true`:
  *"This is the opening paid-to-date carried over from the previous register,
  not a receipt. Correct the loan's figures with a restatement instead."*
  Stated **before** the trusted-path exemption, so `service_role` is bound too.
* `post_reversal_journal` asserts the same, as belt to that brace.
* The payment detail screen reads `is_legacy_opening`, labels the record as an
  opening position rather than a receipt, and does not offer the reversal panel.
* F1's restatement becomes the supported way to correct a paid-to-date.

### Migration list

| File (proposed) | Contents | Risk |
|---|---|---|
| `…_loan_restatement_register.sql` | `loan_restatements` table, RLS, append-only guards, `loans:restate` capability + grant | Low — additive |
| `…_restate_a_loan_agreement.sql` | `restate_loan_agreement()`; one-notch relaxation of `loans_guard_transition` behind `app.loan_restatement`; `journal_entries.source_type` gains `loan_restatement` | **Highest — touches the terms freeze.** Needs the full `verify-guards`-style refusal suite before it goes anywhere near production |
| `…_take_on_an_existing_agreement.sql` | `take_on_existing_agreement()` generalising `import_legacy_loan`; `loans:take_on` | Medium |
| `…_the_agreed_total_is_the_contract.sql` | `loans.agreed_total_repayment`; `approve_loan` honours it within a tolerance; `business_settings.interest_rounding_tolerance_*`; freeze in the guard | Medium — changes `approve_loan` |
| `…_an_application_cannot_be_stranded.sql` | Guarantor pre-flight in `loans_guard_transition`; author may return own submission | Low |
| `…_an_opening_position_is_not_a_receipt.sql` | `reverse_payment` / `post_reversal_journal` refuse `is_legacy_opening` | Low — only narrows |
| `…_one_person_one_record.sql` | Unique NIN index, `pg_trgm`, `find_possible_duplicate_clients()`, `merge_client_records()` | Medium |

Application-side changes (F4.3–4, F5, and the screens in F6/F7) need no migration.

**None of these is written yet.** They are specified here for approval first, as
instructed.

---

## 8. Proposed financial corrections and ledger impact

The ledger is sound today. Read live:

| Account | Debits | Credits | Balance |
|---|---:|---:|---:|
| 1010-BR2601 Cash at Hand | 521,000 | 0 | **521,000** |
| 1020-BR2601 MTN Mobile Money | 112,500 | 0 | **112,500** |
| 1030-BR2601 Airtel Money | 395,000 | 0 | **395,000** |
| 1200 Loans Receivable | 12,518,000 | 4,752,141 | **7,765,859** |
| 3000 Owner Capital | 3,927,823 | 12,518,000 | **8,590,177** |
| 4100 Interest Income | 0 | 204,182 | **204,182** |

Assets 8,794,359 = Equity 8,590,177 + Income 204,182. **In balance.**

### 8.1 Borrower `CL26044`, `LN260044` — restate (F1)

Recomputed with the system's own arithmetic at the agreed daily of 11,000:
32 instalments (31 × 11,000 + 10,000); scheduled interest sums to exactly
**45,800**; the 60,000 paid allocates to interest 8,612 / principal 51,388;
principal remaining **253,812**.

| | Now | After | Δ |
|---|---:|---:|---:|
| Principal remaining (net on 1200) | 229,329 | 253,812 | **+24,483** |
| Total outstanding | 263,500 | 291,000 | +27,500 |

Correction entry, dated the restatement, `source_type = 'loan_restatement'`:

```
Dr 1200 Loans Receivable   24,483   Restatement of LN260044 to the agreed figures
Cr 3000 Owner Capital      24,483   Opening position corrected; no cash moved
```

Posted against 3000 and not 4100 for the same reason the original opening entry
was: this is a pre-cutover position being corrected, not income earned now.

> **Decision needed.** This assumes the extra 30,000 of repayments is a
> *correction to the carried-over paid-to-date*. If instead it is cash collected
> at the counter **after** 9 December that was never recorded, it must be posted
> as a real receipt (Dr cash 30,000 / Cr 1200 + Cr 4100) rather than folded into
> the opening position. The split changes which accounts move, not the loan.

### 8.2 Borrower `CL26041` — register the new loan (F2 + F3)

Treated as a real post-cutover loan: the money did leave the till, on the day the
agreement was made. At a daily collection of 10,500 (30 instalments) the
31,500 collected splits interest 4,110 / principal 27,390.

```
On the agreement date
  Dr 1200 Loans Receivable   273,900   Loan LN2600xx advanced to borrower `CL26041`
  Cr 1010 Cash at Hand       273,900   Cash handed over, recorded late

For the 31,500 already collected
  Dr 1010 Cash at Hand        31,500
  Cr 1200 Loans Receivable    27,390
  Cr 4100 Interest Income      4,110
```

> **Decisions needed.** (a) the agreement date; (b) the agreed daily collection —
> at 11,000 the split is interest 4,306 / principal 27,194 instead; (c) whether
> the 31,500 arrived in cash, MTN or Airtel; (d) whether the guarantor already
> consented on `LN260048` (a sister, named in the annex) carries over — a fresh consent
> is the safer answer and F2 should take one.

### 8.3 The unregistered borrower — register client and loan (F2)

Treated as a pre-cutover opening position, consistent with the other 46 carried-
over loans. At a daily collection of 17,000 (30 instalments) the 38,000 collected
splits interest 6,661 / principal 31,339; principal remaining **403,361**.

```
Dr 1200 Loans Receivable   434,700   Opening position, loan to the unregistered borrower
Cr 3000 Owner Capital      434,700   Funded by capital introduced before these books opened
Dr 3000 Owner Capital       31,339   Principal already recovered before this system
Cr 1200 Loans Receivable    31,339
```

No cash leg, no income leg — the money moved before these books opened.

> **Decisions needed.** (a) which source row she is (`row17` or `row26`), for
> `legacy_source_reference`; (b) the agreement date; (c) the agreed daily
> collection — at 16,500 the split is interest 6,465 / principal 31,535;
> (d) her personal details, since a counter registration needs all six fields
> and the take-on path would otherwise create her as another incomplete profile.

### 8.4 Borrower `CL26045` — no financial correction

`LN260045` is already exactly right. The actions are housekeeping:

* **Refuse `LN260001`** with a reason naming the duplication (`reject_loan`, or
  `cancel_loan` — both end at `cancelled`; `reject_loan` sets
  `closure_kind = 'rejected'`, which reads correctly here). No ledger effect: it
  was never approved, so it holds no `loan_periods` and no journal entry.
* **Merge `CL26001` into `CL26045`** under F6, keeping the portal login from
  `CL26001` and whichever NIN staff confirm is correct. No ledger effect.

### 8.5 Position after all four corrections

| Account | Now | After | Δ |
|---|---:|---:|---:|
| 1010 Cash at Hand | 521,000 | 278,600 | −242,400 |
| 1020 MTN Mobile Money | 112,500 | 112,500 | — |
| 1030 Airtel Money | 395,000 | 395,000 | — |
| 1200 Loans Receivable | 7,765,859 | 8,440,213 | +674,354 |
| 3000 Owner Capital | 8,590,177 | 9,018,021 | +427,844 |
| 4100 Interest Income | 204,182 | 208,292 | +4,110 |

Assets 9,226,313 = Equity 9,018,021 + Income 208,292. **Still in balance.**
(Figures shift slightly with the daily-collection and funding decisions above;
the identity holds under every variant.)

### 8.6 Order of work, once approved

1. Apply F1, F2, F3, F4, F7 to a Supabase **branch** database, not production.
2. Run `npm run test:db`, `npm run audit:money`, `scripts/legacy-import/verify-guards.sql`
   and `scripts/certify-financial-reconciliation.mjs` against it, plus new
   refusal tests for every rule F1 adds.
3. Complete `CL26041`'s profile (F5 makes this visible; the data comes from staff).
4. Register the unregistered borrower as a client, then take on her loan (F2).
5. Take on borrower `CL26041`'s new loan on `CL26041` (F2), after the merge in 7.
6. Restate `LN260044` (F1).
7. Refuse `LN260001`; merge `CL26001` → `CL26045` and `CL26048` → `CL26041` (F6).
8. Re-run the reconciliation certification and confirm the trial balance.

Steps 3–8 touch production and happen only on explicit instruction, each with the
figures restated on screen beforehand.

---

## 9. Security and financial integrity assessment

### 9.1 What the investigation did not find

No evidence of tampering, data loss or unauthorised access. The audit trail is
complete and coherent: every loan transition, payment, allocation and client
change carries an actor, a timestamp and before/after values. The trial balance
balances. Every imported loan reconciles to its source row's fingerprint. No
payment has been altered. No penalty was wrongly charged on a carried-over loan —
the import's deliberate zero penalty rate held.

The controls that caused this are, individually, good controls. A frozen
agreement, a database-stamped attribution, a derived balance with no stored
`amount_paid`, an interest figure the approver cannot supply — these are the
right defaults for a lender. **The defect is the absence of a controlled
exception, not the presence of the rule.**

### 9.2 Risks the current state carries

| Risk | Severity | Note |
|---|---|---|
| **borrower `CL26044` is being collected against the wrong contract** | **High** | Her schedule collects 293,500; the agreement is 351,000. Daily instalments of 11,000 on a 27-day schedule ending 2026-12-28 will "clear" a loan with 57,500 still owed, and `loans_guard_transition` will let it clear because the system's own figures say nothing is outstanding. **This is live now.** |
| **Two borrowers' histories are split across two client files** | High | The one-active-loan ceiling, arrears and credit history are all per-client. Either duplicate could take a second loan the business believes is their first. |
| **the unregistered borrower's 462,000 is entirely off-book** | High | Not in receivables, not in arrears reports, not in the portfolio. |
| **Reversing a carried-over opening record invents a cash credit** | **High, latent** | Cash at hand is sufficient for every such reversal, so it would succeed silently and understate cash. 45 loans are exposed. |
| **41 borrowers will each be refused a new loan on repayment** | Medium | With no worklist, every one becomes a counter-side crisis, and the demonstrated workaround is a duplicate record. |
| **Correction by cancellation destroys the record of what was agreed** | Medium | `LN260048` is the proof: the agreement, its guarantor and its consent now sit on a cancelled loan on a duplicate client. Each such cycle burns a loan number and leaves an orphan. |
| **The terms-freeze relaxation in F1 is the sharpest change proposed** | Medium | Mitigated by: Owner-only capability, second-officer confirmation for disbursed loans, a mandatory reason, an append-only register, in-transaction assertions, a function-scoped marker set nowhere else, and the rule stated ahead of the `service_role` exemption. |

### 9.3 Integrity properties the fixes must not weaken

Carried forward from the existing design and asserted in every proposal above:

* Balances stay **derived**. No `amount_paid` column. A restatement rebuilds the
  schedule and re-derives allocations; it never writes a balance.
* Attribution stays the **database's** to stamp. A restatement names the officer
  who did it and the officer who confirmed it, from the session, never from a
  caller.
* Money figures stay **out of the caller's hands** where they are computed.
  `approve_loan` keeps computing interest; F3 adds an agreed total that the
  engine then **checks** rather than one that bypasses it.
* Historical money stays **historical**. An opening position touches 1200 and
  3000 only — never cash, never current-period income. F2 keeps that, and makes
  the cash-bearing alternative an explicit, named choice.
* Rules bind **every** caller. Each new guard is stated before the
  `auth.uid() is null` exemption, following the Phase 2 lesson already recorded
  in `loans_guard_transition`.
* Reconciliation is **asserted, not assumed**, inside the transaction that could
  break it, so a restatement that does not add up takes itself down.

### 9.4 One observation on the repository

`docs/LEGACY-IMPORT-HANDOVER.md` §14 item 4 records that this public repository's
git history still carries 49 borrowers' names, and flags it as the item with a
clock on it. It is still outstanding. That is outside the scope of this
investigation but belongs in the same conversation.

---

## 10. Questions only the business can answer

These block specific steps, not the fixes. Everything in §7 can be built without
them.

1. **The `CL26045` / `CL26001` pair** — confirm the two records are one person
   (same telephone number, near-identical name, matching loan figures), and
   **which NIN is correct**: the one on `CL26045` or the one on `CL26001`.
   Both are in the annex.
2. **The `CL26041` / `CL26048` pair** — confirm the two records are one person
   (the names differ by one letter), and supply `CL26041`'s six missing
   profile fields: phone, sex, date of birth, occupation, village/area,
   district.
3. **The unregistered borrower** *(annex row 3)* — which register row is hers
   (`row17` or `row26`), her agreement date, her personal details, and her
   agreed daily collection.
4. **Daily collection figures** for `CL26041`'s new loan and the unregistered
   borrower's loan. The loan totals do not change; the principal/interest
   split of what is already paid does.
5. **`CL26044`'s extra 30,000** — a correction to the carried-over
   paid-to-date, or cash collected after 9 December that was never recorded?
   (§8.1)
6. **`CL26041`'s new loan** — agreement date, and whether the 31,500 came in as
   cash, MTN or Airtel.
7. **Interest rounding tolerance** (F3) — the proposed default is the greater of
   0.5% of interest or UGX 1,000. The three loans here need +15, +20 and +8.

---

## 11. What has not been done

* **No production record was modified.** Read-only SQL throughout.
* **No migration was written or applied.** §7 specifies them; none exists as a file.
* **Nothing was merged or deployed.** All work is on `claude/cool-newton-iehrad`,
  away from the concurrent redesign.
* **The four records were not corrected.** Awaiting approval of this report and
  answers to §10.

# POLYTOS — LN260050, guarantor validation, persistence and the duplicate record

Borrowers and guarantors are identified by client number, loan number and record identifier,
never by name: this repository is public. The names, telephone numbers and identification
numbers behind these identifiers are in `work/polytos-loan-correction-named-annex.md`, which
`.gitignore` refuses.

**Prepared:** 2026-12-18 · **Branch:** `claude/admiring-archimedes-egcqfn`
**Production was read, never written, during the investigation.** The migrations this release
carries were applied afterwards, as a release step, and are recorded in §8.

Production project: `polytos-management-system` (`lbmgfummtfqivjrjdcbx`).

---

## 1. Executive summary

One application, `LN260050`, had sat at `pending_approval` since 17 December, refused for a
single reason, and the fact it was refused for was in the business's own records the whole time
— on a second record of the same guarantor.

> **The counter could never record a guarantor's National Identification Number.**
> Approval refuses a guarantor who has none. So an officer who could not record one had
> exactly one visible lever: register the person again.

That is the whole of it, and everything else in this report follows from it:

| # | Root cause | Symptom as staff met it |
|---|---|---|
| RC1 | `guarantors:view_nin` is a Manager capability, and both guarantor screens rendered the identification field only to a holder of it. The counter role takes the applications. | "I saved the guarantor and the loan is still refused" |
| RC2 | `updateGuarantorAction` caught the refusal on the identity row and returned **success** — "The details were saved. You do not have permission to change the identity number." | The officer was told the record had been saved. It had, minus the one field that mattered. |
| RC3 | Nothing named *which* guarantor was incomplete, or *what* was missing. The blocker read `guarantor_incomplete`, once, for the whole application. | "Which of them? Missing what?" |
| RC4 | Once an application left `draft` the screen offered no guarantor control at all — although the database permits a guarantor's own record to be completed and a first undertaking to be taken while `pending_approval`. | A submitted application could not be completed; it had to be returned to draft, or abandoned. |
| RC5 | Nothing could put two records of one guarantor back together. The duplicate-detection added on 17 December names the pair and stops there. | Two records of one person; the loan naming the one with no number. |
| RC6 | `approve_loan` is what computes `total_interest` and `total_expected_repayment`, so a `pending_approval` loan carries `0`. The approver's own screen printed **"Total interest UGX 0 · Total repayable UGX 0"**, hard-coded the interest method, and said "No breakdown has been calculated". | The approver had no figures to approve against. |

---

## 2. Method

* Read-only SQL against production through the Supabase MCP tool: `SELECT` and `STABLE`
  function calls only. No `INSERT`, `UPDATE`, `DELETE` or DDL was issued while investigating.
* Function bodies, triggers, policies and constraints read from `pg_proc`, `pg_trigger`,
  `pg_policy` and `pg_constraint` — the live definitions, not the migration files.
* Application behaviour read from this repository, and every claim about a refusal re-proved
  against a local database built from all 283 migrations (`scripts/pg-local.sh`).

---

## 3. LN260050, as production holds it

| | |
|---|---|
| Loan | `LN260050`, borrower `CL26049` |
| Product | Individual Loans · principal 434,790 · 1500 bps · reducing balance, monthly · 1 month · daily |
| Agreed total repayment | 500,009 |
| `total_interest`, `total_expected_repayment` | **0, 0** — written by `approve_loan`, which has not run |
| Status | `pending_approval` since 2026-12-18 14:04 |
| `validate_loan_for_approval` | exactly one row: **`guarantor_incomplete: 1`** |

Its single guarantor link names record **A**: telephone, occupation, location and relationship
all present, undertaking signed 17 December 19:29 — and `has_identity = false`.

A second record **B** of the same person, same occupation, same location, same district, holds
the identification number, a photograph, and the borrower's active `client_guarantors`
association. It stands behind no loan.

### The audit trail, which says exactly what happened

```
17 Dec 19:14  Secretary/Treasurer  guarantor.created              record A   (no identity_recorded)
17 Dec 19:29  Secretary/Treasurer  loan.created / loan.submitted  LN260050
17 Dec 19:32  Secretary/Treasurer  guarantor.updated              record A   (no identity_recorded)
17 Dec 20:05  Secretary/Treasurer  guarantor.created              record B   (the same person, again)
18 Dec 12:18  Manager              guarantor.identity_recorded    record B
18 Dec 12:20  Manager              guarantor.unlinked             record A   reason "Repeated"
18 Dec 13:32  Manager              guarantor.photo_replaced       record B
18 Dec 14:04  Owner/Administrator  loan.submitted                 LN260050   (still naming record A)
```

19:32 is RC1 and RC2 together: an officer opened the record, tried to add the number, and was
told it had been saved. Thirty-three minutes later the same officer registered the person a
second time. Nothing in the system suggested any other move.

A second application is in the same family: `LN260001`, borrower `CL26001`, `pending_approval`
with `insufficient_guarantors: 1`, while that borrower has a complete registered guarantor on
their own register who was never attached to the application. These two were the only draft or
pending applications in production carrying any blocker.

---

## 4. Why the counter could not record a number

`guarantor_identities` holds the number apart from the rest of the record, so that *reading*
one is a separate capability from *holding* one. That part is right and is unchanged.

What was wrong is that *writing* one had been tied to reading it:

* `app/(app)/guarantors/new/page.tsx` and `.../[guarantorId]/edit/page.tsx` rendered the field
  only to a holder of `guarantors:view_nin`.
* The table's `UPDATE` policy required `guarantors:view_nin` as well.
* `updateGuarantorAction` caught the refusal and returned `ok: true`.

The insert path never required it — `guarantor_identities_insert_with_permission` asks for
`guarantors:create` alone — which is why registering the person *again* appeared to work when
correcting the first record did not. The schema was, in effect, teaching the counter to make
duplicates.

### The fix, and the thing that nearly broke it

Migration `20261218000200` narrows the `UPDATE` policy to `guarantors:update`, and that alone
**does not work**. PostgreSQL applies the `SELECT` policy to any update that names a row — a
`where guarantor_id = …`, or an `on conflict do update`. Reading a number is still
`guarantors:view_nin`, so the row stays invisible: a plain update reports zero rows and an
upsert is refused outright with 42501. Exactly the silence that produced the second record.

Relaxing the `SELECT` policy would have fixed the write by widening the read, which is the one
thing this schema holds back. So the write goes through a function instead:
`record_guarantor_identification(uuid, text)` requires `guarantors:update`, writes the number,
returns nothing, and treats a blank field as "leave what is on file alone" rather than as an
erasure. A caller who could not read a number before cannot read one after. The audit trigger
on the table records `guarantor.identity_recorded` against the officer either way.

`guarantor_has_identification(uuid)` answers the other half: the edit form can now say "a number
is already on file and you cannot see it" instead of showing a blank field that reads as "there
is none" — which is the sentence that got somebody registered twice.

Both refusals are driven as real database roles in `tests/db/guarantor-merge.test.ts`,
including an assertion that the direct table write is *still* refused to the counter, so that a
later relaxation of the `SELECT` policy cannot pass unnoticed as a fix.

---

## 5. Naming what is missing, and letting it be fixed

`missingGuarantorRequirements` in `lib/domain/guarantor.ts` restates the approval rule
clause by clause — telephone, occupation, location, relationship, identification, undertaking —
against the same reading of "absent" the SQL uses, whitespace included. Each guarantor's card
on the application now names what that guarantor is missing, says whether it belongs to their
own record or to this application, and carries the form that fixes it.

The database already allowed this while an application is `pending_approval`:
`loan_guarantors_check_eligibility` fires only on the columns that choose a guarantor, and
`loan_guarantors_guard_snapshot` protects an undertaking only once it is signed. **Only the
screen refused.** So no new refusal was added; the application page now distinguishes
`editable` (draft, may add and remove) from `awaitingDecision` (draft or pending, may complete a
record and take a first undertaking), and offers the second while a decision is awaited.

---

## 6. Two records, one guarantor

Migration `20261218000300` adds `merge_guarantor_records(keep, merge, reason)`, on the pattern
`merge_client_records` set in `20261213000600`:

* moves the duplicate's loan undertakings, borrower associations, identification number and
  photograph onto the survivor, and retains the duplicate archived and pointing at it;
* refuses two records carrying **different** identification numbers — two numbers are evidence
  of two people;
* refuses two records that both stand behind **one** application, naming the loan: merging them
  would quietly halve that application's guarantor count, and which of the two the loan keeps is
  a decision about that application;
* refuses the officer who registered the duplicate while another holder of `guarantors:merge`
  exists (`SD001`), and proceeds with the register naming them where they are the only holder;
* is idempotent on a repeated call, and reconciles the survivor's loan count inside the
  transaction that could break it;
* writes an append-only `guarantor_merges` row — what each record stood behind before, what the
  survivor stands behind after, and exactly what moved — and a `guarantor.merged` audit event;
* **does not** touch `loan_guarantor_snapshots`: the guarantor details frozen at an approval are
  evidence of what was approved, and they keep naming the record they were frozen against.

`guarantors:merge` is a new capability, held by `owner_admin` and `manager`. The worklist is at
`/guarantors/duplicates`, behind that capability, fed by the `guarantor_duplicate_candidates()`
matching added on 17 December — so the pair that migration deliberately left for "somebody with
the authority to decide" now has something to decide *with*.

---

## 7. The repayment preview before approval

`approve_loan` computes `total_interest` and `total_expected_repayment`. Before it runs they are
`0`, and the loan page printed them to the approver as figures.

The page now computes the breakdown with `previewLoanBreakdown` while a decision is awaited, and
shows "Total interest (calculated)" and "Total repayable (calculated)" with a sentence saying
these are computed from the agreed terms and will be written to the record on approval. The
stored columns are shown once they mean something. The monthly breakdown table is fed the
calculated periods, marked provisional. "Interest method" now reads the loan's own stored method
and basis through `describeLoanInterestMethod` rather than a hard-coded sentence.

Nothing here computes money that the approval then recomputes differently: `previewLoanBreakdown`
is the same engine `approve_loan` uses, and the register's existing "Not yet calculated" wording
was already honest and is unchanged.

---

## 8. What this release carries

| Migration | What it does |
|---|---|
| `20261218000200_a_guarantors_identification_can_be_recorded.sql` | The `UPDATE` policy, `record_guarantor_identification`, `guarantor_has_identification` |
| `20261218000300_two_records_one_guarantor.sql` | The merge columns, the `guarantor_merges` register, `guarantors:merge`, the two restated guards, `merge_guarantor_records` |

Neither migration reads, writes, moves or removes a financial record. No payment, schedule,
journal entry, snapshot or loan figure is touched by either one.

---

## 9. What was deliberately not done

* **No figure was invented.** `LN260050` keeps the terms it was submitted with; the repair moves
  a number the business already held onto the record the loan already names.
* **No undertaking was re-taken.** The merge carries the signed undertaking with the guarantor.
* **No staff re-registration.** Every repair in §10 uses records that already exist.
* **The `SELECT` policy on `guarantor_identities` was not relaxed.** Recording a number is now
  possible for the counter; reading one is still a Manager capability.
* **Engine selection was not restructured.** Every active product is `reducing_balance_monthly`;
  only the inactive migrated products record `flat`/`per_loan`, so the preview uses the engine
  the approval uses and displays the loan's own stored method rather than guessing.

---

## 10. The two applications, and who finishes them

The step-by-step note for the officer who does this is
`POLYTOS-TWO-APPLICATIONS-TO-FINISH.md`, beside this file.

Both are still `pending_approval` after the release, and that is correct: the
release gave the business the lever, and pulling it is a decision with a named
officer behind it.

### `LN260050` — one merge, two clicks

The pair is on `/guarantors/duplicates` now. Asked directly after the migrations
landed, the matcher ranks it at **1.00 name similarity**, and every refusal the
merge could raise has been checked against the live rows:

| Check | Live answer |
|---|---|
| Different identification numbers | No — one record holds a number, the other holds none |
| Both behind the same application | No — one stands behind `LN260050`, the other behind nothing |
| Survivor archived or already merged | No — both live |
| Registered by the officer who would merge | The duplicate was registered at the counter, so a Manager or the Owner may |

So: open `/guarantors/duplicates`, keep the record that carries the
identification, the photograph and the borrower's association, merge the other
into it, and say what establishes they are one person. The loan's signed
undertaking moves with the guarantor, the identification arrives with the
survivor, and `guarantor_incomplete` clears without the loan being touched at
all.

**Why this session did not do it.** `merge_guarantor_records` requires
`public.current_profile_id()`, and refuses a session that resolves to no named
person — asked on production after the release, this one answers
`current_profile_id() is null` and `user_has_permission('guarantors:merge')` is
false. The only way around that would be to set a real officer's session
subject and merge as them, which would put that officer's name on a decision
they did not take, in the merge register and in the audit trail. The refusal is
the control working. It is not a defect to route around.

### `LN260001` — a guarantor who is already on the register

The borrower has a complete registered guarantor on their own register who was
never attached to the application. Attaching a guarantor is a draft-only act
(`loan_guarantors_check_eligibility`), so a Manager returns the application to
draft, chooses her from the borrower's register on the application screen, and
takes her undertaking with her present. Nothing is invented and nobody is
re-registered: the person, her identification and her association are all
already on record.

The undertaking is a signature. It is taken from the guarantor, in front of
staff — not by this session, and not by anybody on her behalf.

---

## 11. The release, as it was carried out

| Step | Outcome |
|---|---|
| `typecheck`, `lint`, `format:check`, unit and integration (3,485), build | pass |
| Database suites, 24 projects, real PostgreSQL 17 | pass (`guarantor-merge.test.ts`: 20) |
| Browser end-to-end, every project, real roles and real Auth | pass (`guarantor-identification.write.spec.ts`: 6) |
| `audit:money`, `audit:gate`, `check:security`, `certify:financial` | pass (47 identities: 45 pass, 2 explained, 0 fail) |
| Production preflight P1–P9, read-only | pass: 280 applied, 2 pending, 0 unbalanced entries, debits = credits = 20,156,874 |
| Merge to `main` | `935f5f7`, fast-forward |
| Migrations applied | 282 applied, none pending |
| Production after the release | 49 clients, 50 loans, 130 payments, debits = credits = 20,156,874 — every figure as the preflight found it |

---

## 12. The hosted deployment: the release is deployed, the old alias is not

The release was merged to `main`, the migrations applied, and **the application
was deployed**. Two Vercel projects build this repository, and both reported
the release commit `935f5f7` deployed on 18 December at 17:14 UTC, as commit
statuses on the commit itself:

| Project | Status on `935f5f7` |
|---|---|
| `polytos / lending-manager` (`prj_wSqbiBlLbuZQNq8wGtKI7ubAkki2`) | Deployment has completed |
| `mwesigwatrevorjoseph-9675s-projects / polytos` | Deployment has completed |

The two doc commits after it deployed the same way, at 17:22 and 17:27.

### What is actually broken: the address this repository checks

```
GET https://lending-manager-ten.vercel.app/login
HTTP/2 404 · server: Vercel · x-vercel-error: DEPLOYMENT_NOT_FOUND
```

That alias belonged to a **different project**. The configuration recorded in
`POLYTOS-CONNECTIVITY-REMEDIATION.md` names `prj_1qpwIN5eEEDrsmcJzWJ9Cq5owwal`
under team `team_eFoHugEYsyJpUwYM5SwAmrHp`; the project deploying this
repository now is `prj_wSqbiBlLbuZQNq8wGtKI7ubAkki2` under the `polytos` team,
and its preview deployments are served at
`lending-manager-git-<branch>-polytos.vercel.app`. The old alias points at
nothing, which is exactly what Vercel is saying.

So `scripts/certify-production-readonly.mjs` has been probing a dead address,
and every "Public GET probe failed" it reports is that, not an outage. **The
origin in that script has to be replaced with the project's current production
domain**, which has to come from the Vercel dashboard — a cloud session holds
no Vercel credential and must not go guessing at hostnames.

### A correction, recorded rather than quietly fixed

An earlier revision of this section concluded that the repository had not
deployed since November. That was read off GitHub's Deployments API, whose last
entry for this repository is 13 November — and the reason there are no newer
entries is that this Vercel integration reports through **commit statuses**
instead, which is where the evidence above comes from. The deployments were
there the whole time; the place being looked at was wrong, the same way the
address being probed was wrong.

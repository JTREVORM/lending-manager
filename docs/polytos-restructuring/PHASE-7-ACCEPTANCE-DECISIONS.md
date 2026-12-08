# POLYTOS — Phase 7 acceptance: the client's decisions, and what they change

**Recorded 7 December 2026 on `polytos-finance-agency`.** Phase 7 was accepted on commit
`3d0e2c8d47cc28783d95416af5d1913040f46c61`, with all four CI gates green on run
`47876804356`, independently verified by the client.

This document records four decisions the client took at acceptance, and does one piece of
work they asked for: it states the distinction between **what was approved** and **what the
acceptance matrix says**, and gives the revised acceptance criteria that replace the drifted
line. Final integration is the integration coordinator's.

`PHASE-7-HANDOVER.md` §11 is the analysis this rests on and is unchanged. What is new here
is the client's ruling on it, which §11 could only ask for.

---

## 1. The four decisions

| # | Decision | Effect on the codebase |
| --- | --- | --- |
| 1 | **Per-service tariff architecture is deferred.** Manually entered customer fees, configurable provider commission terms, service-specific limits and properly authorized commission exceptions are preserved | None. Nothing is built; §2 below restates the acceptance criteria so the matrix stops asking for a thing nobody approved |
| 2 | **The withdrawal fee mode correction is approved** | Done. §3 |
| 3 | **The `settles_agency_transactions` configuration change is deferred.** Existing settlement-account restrictions are preserved; eligible funding accounts are not widened | None. `assert_agency_settlement_account()` and its five pickers are untouched |
| 4 | **The stray remote branch is not deleted before final delivery** | None |

Decisions 1, 3 and 4 are instructions to **not** build. They are recorded because a later
reader finding no per-service tariff, no widened settlement accounts and an unexplained
remote branch should find the reason here rather than infer an oversight.

---

## 2. Decision 1 — the approved requirements, and the matrix wording

### 2.1 The two statements, side by side

The acceptance matrix's scenario 10 (`P7X-10` in `PHASE-7-HANDOVER.md` §7) reads:

> *"Each service carries its own fee, commission and limits."*

The approved requirements say something different in two of those three places:

| Thing | What the approved decisions say | Where it is decided |
| --- | --- | --- |
| **The charge** | *"Deposits collect optional manually entered fees on top. Withdrawals support either deduction from the payout or separate fee collection."* The operator enters the figure, per transaction | Decision **OD-5** |
| **The commission** | A contractual term of the **partner**, not of the service: a model, a basis, a source, a reference, and a second Owner's approval. A figure typed at the counter is what the phase deliberately removed, because an operator-typed commission is how recognised income becomes whatever somebody entered. A difference from the terms needs an Owner's authorisation with a reason and external evidence | **Phase 4B-S**, and the terms-approval workflow |
| **The limits** | Per service: the single-transaction ceiling, the figure above which approval is required, the direction, which identifiers it asks for, active or retired | Phase 7 §5 |

So the matrix's sentence is right about **limits** and describes, for the other two, a
per-service tariff table that no approved decision asks for. `agency_transaction_types`
carries no fee column and no commission column, deliberately and not by omission.

### 2.2 Why this is drift and not a missing feature

A per-service fee column would contradict OD-5 directly. OD-5 does not say the fee is
configured; it says it is *entered*, and the whole of the withdrawal fee mode work in §3
below exists because OD-5 cares about **how the entered figure crosses the counter**. A
service that carried its own fee would make the entered figure either a default to be
overridden — which is a tariff nobody approved — or dead.

A per-service commission rate would contradict Phase 4B-S and the terms-approval workflow
at once. Commission is what a partner has agreed to pay. Moving the rate to the service
would put a contractual figure where no approval trail reaches it, and the one place a
different figure is legitimate — a genuinely exceptional transaction — already has a
controlled route through `authorise_agency_commission_exception()`.

**Neither is a cost-of-implementation argument.** Both are statements that the thing the
matrix asks for would weaken a control the client already approved.

### 2.3 The revised acceptance criteria

`P7X-10` is replaced by the four criteria below. They verify **correct charges, commissions
and service limits**, which is what the original line was for; they do not verify a tariff
table. Each names the scenario that exercises it, so none of this is a claim without a test.

| # | Criterion | Verified by |
| --- | --- | --- |
| **P7X-10a** | **Service limits are per service.** One provider carries several services; each has its own single-transaction ceiling and its own approval threshold; a transaction over a service's ceiling is refused **by that service's name**, and the other services on the same provider are unaffected | `[P7-C4]`, `[P7-C11]`; `tests/db/agency-transaction-engine` |
| **P7X-10b** | **The charge is entered, per transaction, and recorded as entered.** The counter enters the customer fee by hand; the posted transaction carries exactly that figure; it is recognised to fee income and to nothing else | `[P7-C4]`, `[FM-2]`, `[FM-3]`, `[FM-6]`; `tests/unit/agency-fee-mode` |
| **P7X-10c** | **How a withdrawal fee crossed the counter is recorded, and the journal says which.** Deducted from the payout, or collected as its own movement of cash; the gross cash movements differ between the two and the net does not; a deposit's fee is always on top and carries no mode | `[FM-1]` to `[FM-6]`; `tests/db/agency-money-foundation` |
| **P7X-10d** | **The commission is the provider's contractual term, computed by the engine, and a difference needs authorisation.** The counter has no commission field; the engine computes the figure from the approved terms under lock at posting; a difference is refused unless an Owner has authorised it with a reason and external evidence, pinned against what the terms produced | `[P7-C16]`, `[P7-C17]`, `P7X-15` (750,000 at 90 bps → 6,750); `tests/db/agency-money-commission` |

**What a reader should take from this.** Scenario 10 was marked FAIL against the matrix by
Track C, correctly, and the client has now ruled that the matrix was wrong rather than the
build. P7X-10a to P7X-10d are the same scenario asked properly, and they pass. Nothing is
being dropped: every behaviour the original sentence cared about is still verified, and
P7X-10c verifies more than it did, because the withdrawal fee mode is now reachable.

### 2.4 What is deferred, precisely

Deferred means **not before delivery**, not rejected. If the business later wants a tariff —
a fee that a service proposes and the counter may override, or a commission rate that
differs by service under one agreement — it is a schema change, a configuration screen, an
approval trail for the figures, and a decision about what happens to transactions already
posted at the old tariff. None of that is started, and none of it should be started by
inference from this document.

---

## 3. Decision 2 — the withdrawal fee mode, as corrected

### 3.1 What was wrong

Decision OD-5 has two halves. The database has carried both since Phase 4E:
`agency_transactions.customer_fee_mode`, the two check constraints, the second cash line in
`post_agency_transaction()`, and a `p_customer_fee_mode` argument on
`create_agency_transaction()`. `tests/db/agency-money-foundation.test.ts` asserts every one
of them.

The counter form was the single caller that never passed the argument. So every fee a
cashier recorded arrived as `NULL`, and `NULL` means `deduct_from_payout`.

**A fee physically collected was therefore booked as deducted.** Nothing complained, and
that is the part worth understanding: the net effect on the drawer is identical in both
modes, so the till reconciled, the entry balanced and the trial balance tied. What was wrong
was the **gross**. A day of separately collected fees understates both the cash paid out and
the cash received by the same amount, and a physical count reconciles against movements, not
against the net.

The database tests could not have caught it and did not. They call the function directly,
with the argument the form was failing to send.

### 3.2 What was changed

Interface only, as §11 of the handover proposed:

- `lib/domain/agency.ts` — the two mode values, their counter wording, and
  `agencyDirectionPaysOut()`, phrased as the posting engine phrases it;
- `lib/validation/agency.ts` — an optional `customerFeeMode`, and a refusal of a mode with
  no fee that lands on the field the officer can act on;
- `lib/agency/actions.ts` — the existing RPC argument, passed;
- `components/agency/record-form.tsx` — the control.

**No migration, no new privilege, no change to the accounting engine.** Which directions may
carry a mode stays the database's rule: it refuses one on a deposit or a payment in the
direction's own words, and the action passes that refusal through verbatim.

The control is the fee's **first** question rather than a modifier on the amount, with the
three answers a counter has: no fee, deducted from the payout, collected separately. The
amount box appears only once one of the charging answers is given, so "a mode with no fee" —
which the database refuses twice — is not a state the form can be left in, and choosing "no
fee" returns the figure to zero rather than hiding one. A read-only line says what will cross
the counter, because the two modes are the same net figure and a different pair of movements,
and the moment to notice the wrong one is selected is while the customer is still there.

### 3.3 A second defect, found while verifying the first

React restores a controlled **input**'s value after a form action completes and does not
restore a controlled **select**'s: it finds the `value` prop unchanged from the render before
the reset and skips the DOM update. Because `formData.get()` reads the DOM, every select on
the counter form submitted its **first option** on a retry after a refusal.

An officer who chose the third service, was refused for an unrelated reason — a duplicate
reference, a till at another branch, a connection that never answered — and pressed Record
again recorded the transaction **against another provider**, possibly in another direction.
The same applied to the branch and the till, and would have applied to the fee mode, where
the reverted option reads "No fee on this transaction".

Each select now submits through a controlled hidden input, which React does restore, and has
its displayed value re-applied after the reset. The float till is controlled for the same
reason and still defaults to the first available one. Three regression scenarios assert the
retry, and each fails without the fix.

This was not in scope and is reported rather than assumed: it is a defect in the form the
correction touches, with the same root cause, and leaving it would have meant shipping a
known way to post money to the wrong partner.

### 3.4 How it was verified

Both modes through **actual browser transactions** on an isolated stack — real PostgreSQL,
the real PostgREST binary, the production Next build, database `lending_e2e`, every figure
and telephone number invented — recorded by the Secretary and posted by the Manager, then
reconciled independently against the database rather than against the test's own
expectations.

| Reconciled | Deducted (47,300 / fee 1,900) | Collected (52,700 / fee 2,300) |
| --- | --- | --- |
| Customer payout | 45,400 | 52,700 |
| Cash movements | **one**: 45,400 out | **two**: 52,700 out, 2,300 in |
| Net cash | −45,400 | −50,400 |
| Electronic float | +47,300 | +52,700 |
| Fee income (4570) | +1,900 | +2,300 |
| Commission (1310 / 4510) | 710 | 791 |
| Entry balances | 48,010 = 48,010 | 55,791 = 55,791 |

The two modes differ **only** in the cash movements and the journal lines. Every other figure
reads identically, which is exactly why the defect was invisible for a phase.

Also reconciled: the general ledger against the journal for the cash account the collected
fee touched twice; the trial balance across the whole book (21,784,750 both sides, difference
zero); and a **reversal**, which mirrors the original leg for leg and therefore gives the fee
back as its own movement rather than netting it — 52,700 debit and 2,300 credit, not one line
of 50,400.

Unaffected, and asserted: a zero-fee withdrawal keeps its single cash line and carries no
mode; a deposit's fee is still collected on top of the amount deposited
(cash debit 20,000 = 18,700 + 1,300) and carries no mode.

### 3.5 Evidence

Browser captures in [`evidence/phase-7/`](evidence/phase-7/): `od5-counter-fee-deducted`,
`od5-counter-fee-collected-separately`, `od5-recorded-deducted`, `od5-recorded-collected`,
`od5-reversed-collected`.

Scenarios: `tests/e2e/specs/withdrawal-fee-mode.write.spec.ts` (`[FM-1]` to `[FM-6]`),
`tests/unit/agency-fee-mode.test.ts`, and the counter-form scenarios in
`tests/integration/agency-ui.test.tsx`.

---

## 4. Decisions 3 and 4 — what was deliberately not touched

**Decision 3 — settlement accounts.** `assert_agency_settlement_account()` restricts which
cash kinds an agency settlement may draw on, and five pickers mirror it. The handover reports
this as the one hardcoded list left in place by decision. It is unchanged: no eligible
funding account is widened, and no `settles_agency_transactions` configuration is introduced.
Widening it is a control change, and the client has deferred it.

**Decision 4 — the stray remote branch.** Not deleted. Nothing in this work depends on it.

---

## 5. The Agency and Mobile Money manual chapters

Written as [`manuals/D10-agency-and-mobile-money.md`](manuals/D10-agency-and-mobile-money.md),
covering the fourteen subjects the acceptance order names: provider category registration, bank
registration, Mobile Money provider registration, multiple accounts and lines, provider
services, payment channels, recording transactions, both withdrawal fee modes, float purchases,
sales and transfers, commission, settlement, reconciliation, reports, and provider retirement.

### 5.1 The captures

**Thirty-one screenshots**, in [`evidence/manuals/`](evidence/manuals/), taken on an isolated
demonstration installation at a 1440-pixel viewport at twice the pixel density. No real
customer's name, telephone number or figure appears in any of them, and no credential appears in
any of them — §9.4 rules 1 and 2 of the documentation plan.

They are re-capturable with `node scripts/manuals/capture-agency-manuals.mjs` against the
end-to-end stack. The script is read-only: it fills forms to photograph them and submits nothing.

### 5.2 The documentation plan needs fourteen rows added

§9.2 of `CLIENT-DOCUMENTATION-PLAN.md` reserved **K-70 to K-84** for the held agency screens, and
all fifteen are captured under exactly those numbers and captions. Writing the chapters showed
that fifteen screens do not cover the module: the services form, the payment-channel register,
the two fee modes, both reconciliations, the three retirements, the two approval screens and the
verification queue are each the subject of a section.

**Renumbered 8 December 2026, after re-reading the plan on the integration branch.** The
chapter first took K-85 onward as free. It is not: integration extended the plan on 7 December
with **K-85 Payment method register** and **K-86 Float reconciliation**, so the reserved range is
**K-70 to K-86**, and this chapter captures both of those screens itself. Two of the numbers
below therefore collided, and one of them — K-85 — named a different screen in each document,
which is the kind of collision that puts the wrong picture in a manual.

Resolved by honouring the plan: the payment-method register takes the plan's **K-85** and the
float reconciliation its **K-86**, this chapter issues no second number for either, and
*Register a service* moves to the vacated **K-89**. **K-87 and K-88, the two withdrawal fee
modes, do not move** — they are the correction's own evidence and are cited by §9 of the chapter.

So the new numbers are **K-87 to K-100**, and the plan's register needs these fourteen rows:

| # | Screen | As |
| --- | --- | --- |
| K-87 | Withdrawal fee deducted from the payout | Secretary |
| K-88 | Withdrawal fee collected separately | Secretary |
| K-89 | Register a service | Owner |
| K-90 | Cash reconciliation | Manager |
| K-91 | Agent lines registered | Owner |
| K-92 | Provider payables / money overview | Owner |
| K-93 | Retire a service | Owner |
| K-94 | Take a provider out of service | Owner |
| K-95 | Retire a category | Owner |
| K-96 | Register an agent account | Owner |
| K-97 | Approve a float facility | Owner |
| K-98 | Set an approval threshold | Owner |
| K-99 | Pending verification | Secretary |
| K-100 | Register a cash account | Owner |

**This branch does not make that edit.** `CLIENT-DOCUMENTATION-PLAN.md` lives on
`polytos-integration`, which the acceptance order puts out of bounds here. The rows above are the
edit, ready to apply.

### 5.3 Two holds in the plan are now released

- **§9.2 — Agency, until Phase 6 is approved.** Phase 6 is accepted and Phase 7's final
  interfaces have landed, which was the remaining condition. Released.
- **§9.3 — anything showing a payment method, until F17.** The plan called this *"the largest
  single reason the manuals cannot be finished today"*, because the method list was hardcoded to
  MTN and Airtel. It is now a register — `/settings/payments`, figure K-85 — so a business that
  uses neither network is no longer shown them. Released for K-77 and K-78, the two agency rows
  of §9.3; the other six rows are outside this chapter.

### 5.4 What the chapter declines to document

Appendix B records the three deferred decisions as deferred decisions rather than as gaps: the
per-service tariff table (§2 above), the settlement-account restrictions (§4), and
operator-entered commission (Phase 4B-S). A manual that describes a control as a limitation
teaches staff to work around it.

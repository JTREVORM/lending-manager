# POLYTOS — Production readiness verification, 1 December 2026

Verified against an isolated throwaway PostgreSQL database with all 236 migrations
applied. No demonstration data was written anywhere but that database, no migration was
modified, and nothing was deployed.

---

## 1. What was fixed

Customer-facing wording only. Six files, 21 insertions, 13 deletions. No behaviour,
accounting or control was changed.

| Where | Was | Now |
|---|---|---|
| Loan application, collateral notice | "Recording and valuing security is **Phase 5**; until then, …" | "Note the item and its value in the loan's notes, and file any paperwork as a supporting document below." |
| Agency reports, daily cash movement | "…by branch and day, **from the Phase 4C view**." | "…by branch and day." |
| Arrears report, "Loans behind" | "…or already charged. **Phase 7's statuses, unchanged**." | "…or already charged." |
| Capital register, empty state | "…the opening balance the **Phase 10 migration** derived from the cash position." | "Record the owner's contributions and any money the business has borrowed, and they will be listed here." |
| Company details unreadable | "Read access is defined in **Phase 2**." | "Your company details could not be read. An Owner or Administrator can set them up under Settings." |
| Company details missing | "No company settings row was found. **Run the database migrations**." | "Your company details have not been set up yet. An Owner or Administrator can add them under Settings." |
| Dashboard configuration warning | Titled "**Supabase** is not configured", shown to every role with the raw variable list | Titled "System setup is incomplete", with a plain explanation, and shown only to those holding `settings:view` |

The dashboard change follows the precedent already set in this repository when the
"development" badge was removed: a technical diagnostic belongs with whoever can act on
it, not on the first screen a counter clerk opens.

### Checked and found clean

- **The dashboard development badge is absent from the release code.** `getAppEnvironment()`
  is now referenced in exactly two places: the Settings page, behind `settings:view`, and
  `/api/health`. Confirmed by search, not by assumption.
- No remaining customer-facing reference to phases, migrations, seed or demonstration
  data, testing, or Supabase. A scan of 5,218 extracted user-facing strings returns
  nothing.
- Remaining mentions of "Supabase" are **server log lines** (`logger.warn`) and startup
  configuration errors for operators. The messages the user sees in those same paths were
  already clean — "The login for this staff member could not be created. No account was
  saved."
- Empty states, validation messages, buttons and notification copy read professionally
  across all modules. The only engineering-sounding strings left are an internal log line
  and a build-time guard, neither of which reaches a screen.

---

## 2. Major issues — for your decision

I have not changed any of these. They involve approval requirements, permissions or a
missing screen.

### 2.1 — A single Owner cannot register the business's capital, and a wrong move is unrecoverable

`capital_fundings` enforces maker ≠ checker as a **table constraint**, and `capital:verify`
is Owner-only. Proven on an empty database:

- Owner records `CF2600001` → verification refused (`SD001`).
- The same Owner cannot **reject** it either — the same rule covers rejection.
- A Manager holds `capital:record` but neither `capital:verify` nor the ability to reject.

**The entry is therefore stuck at *Awaiting verification* permanently.** Nothing in a
one-Owner or Owner-plus-Manager business can clear it.

The working path, verified: **Manager records, Owner verifies** → posts Dr Cash 50,000,000
/ Cr Owner Capital 50,000,000.

**Options:**
1. **Operational (recommended, no code change).** Create a Manager account. Capital is
   recorded by the Manager and verified by the Owner. The guide tells them this and warns
   them not to record it as the Owner.
2. Allow an Owner to **reject** an entry they recorded, so a mistake is recoverable while
   verification still needs a second person. This is a small, well-targeted change and
   does not weaken the control that matters — nothing posts without a second person.
3. Relax verification for a sole Owner. **I do not recommend this.** Capital is the
   largest and least self-correcting entry the business will make.

I suggest 1 for tomorrow, and 2 as a follow-up if you want the trap removed.

### 2.2 — A newly registered Mobile Money or agency partner can never go live with one Owner

`agency:providers` and `agency:provider_approval` are both Owner-only, and the registrar
may not approve the terms, the float facility, or the activation. A Manager cannot help.
Proven: an Owner registered a partner and was refused at all three steps.

**This turns out not to block tomorrow.** The database ships nine partners already
registered with no recorded registrar, so the maker-checker guard does not fire on them. A
single Owner took **MTN Mobile Money** and **Airtel Money** all the way from terms to live,
and **Stanbic Bank Agency** as well. Verified end to end.

**Options:**
1. **Operational (recommended).** Use the shipped partners. The guide says so explicitly
   and warns against creating a new one. Nothing to change.
2. If they will ever add a partner of their own, they need a second
   Owner/Administrator account.

### 2.3 — Membership cannot be activated from the user interface

No member can be enrolled until a membership policy version is approved and active:
*"No membership policy version is in force. Approve and activate one, on or before today,
before enrolling a member."*

Two draft versions ship. Neither is active. Activation needs three things:

1. the effective date and authorising reference — **there is a screen action for this**;
2. the version **approved** — **no screen action exists**;
3. the version set **active** — **no screen action exists**.

The policies screen displays approval status and even explains that "until a version
exists and is approved, no member can be enrolled", but offers no way to do it.
`lib/policy-update/actions.ts` exposes `record_timing`, `begin_transition`,
`transition_member`, `complete_transition` and `record_consent` — and nothing that
approves or activates a version. `begin_membership_policy_transition` is for moving
between policies already in force and refuses a draft outright: *"Policy version 2.0 is
draft. Only the version in force governs anybody."*

Row-level security does permit an Owner to make both writes directly, and I confirmed the
whole chain works that way — approve, activate, then enrol member **MB260001** with its
savings account and 5,000 registration fee posted.

**Options:**
1. **Add the two missing actions** to the policies screen, behind
   `membership:manage_policies`. This is the real fix and is not large.
2. Demonstrate membership from a database already activated, and add the screen
   afterwards.
3. Leave membership out of tomorrow's demonstration.

**This needs your decision.** If membership is part of tomorrow, say so and I will build
option 1.

### 2.4 — Approving a policy freezes figures that ship blank

Version 2.0 ships with the benefit and member-lending figures empty, and approval freezes
them: *"Policy version 2.0 has been approved. Publish a new version to change how the
medical ceiling, the benefit qualifying period, the death-confirmation requirement or the
meeting absence fine is set."*

Approve it as it stands — the obvious thing to do — and enrolment and savings work, but
**medical benefits, condolence benefits and member lending are permanently off for that
version.** The only remedy is to publish a new one.

The flags are generated columns, so this is correct and deliberate behaviour, not a bug.
But it is a trap, and whoever activates the policy has to know.

**Options:**
1. **Guide only (done).** The guide warns in bold and lists every figure to set first.
2. Also refuse approval while the figures are blank, so the trap cannot be fallen into.
3. Ship version 2.0 with the figures filled in. This changes shipped policy data and is a
   business decision, not mine.

---

## 3. Things that look like faults but are correct

So nobody "fixes" them tomorrow.

| Observation | Why it is right |
|---|---|
| A Secretary/Treasurer cannot register a client | `clients:create` is Manager/Owner. They can view and update. |
| A Secretary/Treasurer cannot attach a guarantor | `guarantors:link` is Manager/Owner. |
| Only the Owner can disburse | `loans:disburse` is Owner-only. |
| Monthly repayment is refused | `monthly` is inactive. Active cadences: daily, every 2 days, every 3 days, weekly. |
| A Quick Loan is refused for no guarantor | Business Settings carries a business-wide minimum of 1 and the stricter of product and business setting applies. |
| A cash payment refuses a reference | *"A cash payment has no network reference. Its payment number is its reference."* |
| Interest Income refuses a hand-posted entry | It is posted only from payment allocations, which keeps the interest figure true. |
| A balanced cash count needs no approval | Only a difference needs a second person. |
| An agency transaction is invisible until submitted | Draft → awaiting verification → posted. The teller submits. |
| `MTN Till 1` is refused as a till name | Must match `^[a-z0-9][a-z0-9_-]{0,30}$`. The form says so clearly. |
| Staff must be assigned to a till | Separate from their role, by design. |

---

## 4. Business cycle verified end to end

Empty database, four staff accounts, ledger checked after every step.

| Step | Result |
|---|---|
| Capital 50,000,000 (Manager records, Owner verifies) | `CF2600001` verified |
| MTN and Airtel: terms → approve → facility → ceilings → till → live | both live, by the sole Owner |
| Stanbic Bank Agency through the same chain | live |
| Counter staff assigned to tills | 2 assignments |
| Float purchase 10,000,000 (teller records, Owner verifies) | posted; Cash −10,000,000, Float +10,000,000 |
| Client registration | `CL26001` |
| Guarantor with signed consent and witness | attached |
| Quick Loan 1,000,000, 1 month, daily | `LN260001`, schedule 1,150,000 |
| Approval | approved; schedule and snapshots written |
| Disbursement (Owner) | active; Dr Receivable 1,000,000 / Cr Cash 1,000,000 |
| Repayment 400,000 cash | `PAY260001`; 345,000 principal + 55,000 interest; outstanding 750,000 |
| MTN deposit 500,000, fee 2,000 | posted; Cash +502,000, Float −492,500, commission 7,500, fee 2,000 |
| MTN withdrawal 300,000, fee 1,500 | posted; Cash −298,500, Float +304,500 |
| Stanbic agency deposit 800,000, fee 3,000 | posted to Bank Agency Payable |
| Payable settlement | posted |
| Commission settlement (deferred) | posted |
| Rent expense 200,000 | posted |
| Other income 50,000 | posted |
| Bank deposit 5,000,000 recorded and verified | cleared, through Cash in Transit |
| Membership policy approved and activated | version 2.0 in force |
| Member enrolled | `MB260001`, savings account opened, 5,000 fee to 4340 |
| Cash count 34,458,500 | balanced |
| Float count 9,812,000 against statement | reconciled |

**Every figure above was checked by hand against the ledger and every one was right.**
Twelve kinds of journal entry were exercised. The trial balance balanced after every
single step, finishing at **74,080,500 on each side**, and:

```
Assets 49,936,500 = Equity 50,000,000 + Income 136,500 − Expenses 200,000
```

Reports, General Ledger and Trial Balance were read from the live views, not assumed. The
`trial_balance` view agrees with the journal to the shilling.

---

## 5. Not verified

Stated plainly rather than implied.

- **Membership benefit claims end to end.** Blocked by §2.4: benefits cannot be switched
  on for the shipped version 2.0 once approved. The claim → assess → approve → pay
  lifecycle and its separation of duties were read in the schema and are covered by the
  passing `benefit-*` suites, but I did not drive one through on a live policy.
- **Savings deposits and withdrawals** beyond the account opened at enrolment.
- **Meetings, fines, member loans, recovery and the borrower portal** — outside the list
  you gave me.
- **Reversals.** Present and Owner-only for every money movement; covered by the test
  suites; not driven by hand here.
- **No browser testing.** Everything was verified at the database and permission layer,
  which is where the rules live. Screens were read for their wording and their actions,
  not clicked through.

---

## 6. Gates run

| Gate | Result |
|---|---|
| `npm run typecheck` | pass |
| `npm run lint` | pass |
| `npm run format:check` | pass |
| `npm run test:run` — unit + integration | **2,821 passed, 6 skipped, 0 failed** |
| `npm run test:db` — 18 database projects | **pass, 0 failures** |
| `npm run audit:money` | pass — 284 financial files, no hazard |
| `npm run check:security` | pass — no unreviewed privileged exposure |
| `npm run audit:gate` | pass — no exceptions in use |
| `npm run build` | pass |
| Full business cycle on an empty database | pass, books balanced throughout |

---

## 7. Recommendation for tomorrow

The lending, Mobile Money, agency banking, cash, expense, income, banking, reconciliation
and reporting modules are **demonstrable as they stand**, provided two things are done
first:

1. **Create a Manager account** and register capital as Manager → Owner. Do not record
   capital as the Owner (§2.1).
2. **Use the shipped Mobile Money and agency partners.** Do not create a new one (§2.2).

**Membership needs your decision** (§2.3). If it is part of tomorrow, the two missing
screen actions have to be added; say the word and I will build them.

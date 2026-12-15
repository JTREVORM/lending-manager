# Direct membership registration

Registering somebody who was never a borrower, and recording what a member
brought with them from the register that came before this system.

Three migrations' worth of rules in one sentence: **a member need not be a
borrower, a fee already paid is not paid again, a savings balance already held
is still owed, and nothing carried over invents cash.**

---

## 1. What this adds

| Capability | Who | What it does |
| --- | --- | --- |
| `clients:create` **and** `membership:create` | Owner, Manager, Secretary/Treasurer — whoever already holds both | Register a person and enrol them as a member, in one transaction |
| `membership:carry_over` | **Owner only** | Record a registration fee paid in the previous register, or carry a savings balance already held |

Three database functions, all `SECURITY DEFINER`, all running their own
capability checks before they examine an argument:

- `register_member_directly(...)` — the person, the membership, the fee, the
  acceptance, the savings account, an optional deposit and an optional
  carried-over balance, in one transaction.
- `record_carried_over_membership_fee(...)` — a fee paid before, against a
  membership that already exists.
- `open_member_savings_balance(...)` — a balance already held, onto a savings
  account that already exists.

One new table, `membership_fee_carryovers`, append-only. One new ledger
account, `3100 Opening Balance Equity`. One new journal source type,
`membership_savings_opening`. One new savings transaction kind,
`opening_balance`. One new reference scope, `membership_carryover` (`MO0001`).

Screens: `/membership/register` for the registration, and a panel on each
membership record for carrying something over afterwards.

---

## 2. The problem this solves

Phase 2 required a client record before anybody could be enrolled. In practice
that meant a saver who had never taken a loan was registered as a borrower who
never borrowed, so the loan book carried people who were not in it. Worse, a
member who joined before this system existed could not be activated at all:
ADR-050 refuses `pending -> active` unless a registration fee has reached the
ledger unreversed, and theirs reached a receipt book in 2024.

The obvious fix — post the old fee now — is the one thing that must not
happen. It would recognise the same revenue twice and write a receipt for a
till that never saw the money.

---

## 3. The two carry-overs are not the same thing

They look alike: both are figures from a previous register, both are evidence
of something that happened before. They reach the ledger in opposite ways,
because their economic substance is opposite.

### A registration fee paid before posts **no journal at all**

The money was income in a period that is closed, and the cash it produced is
already inside the opening position the business started this system with.
Posting it today would:

- credit `4340` a second time for revenue already recognised, and
- debit a cash or bank account for a shilling that is already counted.

So `membership_fee_carryovers` writes no journal entry and holds no
`journal_entry_id` column to put one in. It is evidence: amount, date paid,
where in the old register it came from, who recorded it, and when.

Activation then accepts that evidence. `memberships_guard_transition()` used
to ask `membership_fee_is_posted(id)`; it now asks
`membership_fee_is_settled(id)`, which is `is_posted OR is_carried_over`.
`membership_fee_is_posted` is **untouched** and still means exactly what it
meant — the widening is a new, named predicate a reader can see, not a quiet
change to the meaning of "posted".

The two settlements are mutually exclusive, enforced from both sides: the
carry-over trigger refuses a membership with a posted receipt, and the receipt
trigger refuses a membership with a carry-over.

### A savings balance already held **must** post

The money is still owed to the member. A balance that existed only in the old
savings book would be a liability the accounts do not show — ADR-051 in
reverse. So it posts, dated today, with no cash leg and no income leg:

```
Dr 3100  Opening Balance Equity      600,000
    Cr 2100  Member Savings                  600,000
```

This is the same shape the legacy loan import uses
(`20261209000400_legacy_loan_import.sql`), reached by the same reasoning: a
position that predates the books enters against equity, never against cash.

The guard that makes this safe is narrow. `savings_transactions_guard_opening()`
admits a row of kind `opening_balance` only while a transaction-local GUC names
the account, which only `open_member_savings_balance()` sets — so the kind
cannot be written by hand, by `service_role`, or by the table owner.
`savings_transaction_opening_moves_no_cash` then refuses a payment method, a
cash account, an external reference or a withdrawal request on such a row, and
a unique index allows one per account.

### Neither can be reversed

`reverse_savings_transaction()` refuses an `opening_balance` outright, and
`membership_fee_carryovers` has statement-level triggers refusing UPDATE and
DELETE. The reason is the one
`20261213000100_a_carried_over_opening_record_cannot_be_reversed.sql` proves
for the loan import: a contra entry would pay somebody out of a till that never
received the money. A figure typed wrongly is corrected by withdrawing the
membership. Both records stay in the trail.

---

## 4. What is preserved

- **The existing enrolment workflow is untouched.** `/membership/enrol` and
  `enrol_member()` behave exactly as before. When the fee is being paid now,
  `register_member_directly` **delegates the whole enrolment to
  `enrol_member`** rather than reimplementing it, so every lock, replay check,
  policy re-read, MP001 review and activation rule is reused rather than
  copied.
- **Identity integrity.** The duplicate question (F6) is asked before a client
  number is spent, once, with what matched listed, and answered by a tick. A
  National Identification Number that belongs to somebody else refuses the
  whole registration rather than warning — there is nothing to keep, and a
  clashing NIN usually means this *is* that somebody.
- **RBAC.** No capability was widened. Registering needs the two that already
  existed; carrying over needs a new one the Owner alone holds. All three are
  checked in the database before any argument is read.
- **Branch isolation.** An existing person must be inside the caller's branch
  scope; the carry-over trigger refuses a membership outside it; the new
  table's SELECT policy restates the branch rule inline, which is why
  `tests/db/rls-hoisting.test.ts` still passes.
- **Auditability.** `membership_fee.carried_over` and
  `savings.opening_balance` both reach `audit_log` through triggers, not
  through a call somebody remembered to write, so they cover every route to the
  tables.
- **Double-entry.** Every journal the feature writes balances, and
  `tests/db/direct-membership-registration.test.ts` asserts the trial balance,
  the `2100` position against the savings subledger, and that no
  `membership_savings_opening` line ever touches a cash or income account.

---

## 5. Decisions taken, and the questions they leave open

These are genuine blockers for the Owner, not defects. In each case the
conservative arm is what shipped.

### 5.1 A carried-over member's qualifying months start today

`applied_on` and `activated_on` are the business date of the registration,
never backdated. A member who has been saving since 2024 therefore begins their
six qualifying months now.

Backdating would make the dates say the system recorded something it did not,
and would let a loan be approved on a savings history the books have never
seen. Whether prior months should count toward eligibility is **undecided**.
It is a policy question, and answering it in a migration would be answering it
for the Owner.

### 5.2 A carried-over balance is not a contribution, but it is eligible savings

`member_savings_contributions` filters `kind = 'deposit'` by name, so an
`opening_balance` buys no qualifying month. But `member_loan_eligibility`
computes `eligible_savings` from the account balance, which includes it — so
once the months are earned, the carried-over money does secure a loan.

Whether that pairing is right is **undecided**. It is the arm that neither
invents savings history nor confiscates money the member genuinely holds.

### 5.3 `3100 Opening Balance Equity` versus `3000 Owner Capital`

The legacy loan import posts its opening position against `3000 Owner
Capital`. This feature posts against a new `3100 Opening Balance Equity`,
because `3000` is the capital register — the account that keeps a lender and
an owner distinguishable — and a carried-over member balance is neither.

That is an **acknowledged inconsistency** between two features. Reconciling it
is the Owner's call with their accountant, not a quiet migration change to
settled, released work.

### 5.4 A carried-over savings balance needs the savings gate open

`open_member_savings_balance` requires `is_savings_enabled`, because the
account the balance lands in does not exist while the gate is shut. That gate
is held by undecided policy questions 4 and 5. A registration itself does not
need it: a member can be registered now and their balance carried over once
savings open.

---

## 6. Verification

| Gate | Result |
| --- | --- |
| `bash scripts/pg-local.sh migrate` from zero | pass |
| `vitest run --project db` | 2,354 passed |
| `npm run test:db` (every seeder project) | all projects pass |
| `tests/db/direct-membership-registration.test.ts` | 42 passed |
| `vitest run --project unit --project integration` | 3,396 passed, 6 skipped |
| `npm run typecheck`, `lint`, `format:check` | pass |
| `npm run audit:money` | 327 files, no hazard |
| `node scripts/verify-membership-upgrade.mjs` | all 28 financial figures identical; 35 new accounts, all at zero |
| `node scripts/probe-definer-authorization.mjs` | all three new RPCs refuse a borrower with 42501 before reading an argument |
| `npm run check:security` | no unreviewed privileged exposure; three entries classified A in the baseline |
| `npm run build` | pass, `/membership/register` present |

The financial assertions worth naming, all in the db suite:

- `4340 Membership Fees` is **unchanged** by a carried-over fee.
- Net cash movement is **unchanged** by a carried-over fee and by a
  carried-over balance.
- A carried-over balance posts exactly two legs, on `3100` and `2100`.
- `2100`'s net credit equals `sum(signed_amount)` across the savings subledger.
- Debits equal credits on the trial balance afterwards.
- Zero `member_savings_contributions` rows and `qualifying_months = 0` for a
  member whose only savings were carried over, while `eligible_savings` shows
  the full figure — section 5.2, asserted rather than assumed.

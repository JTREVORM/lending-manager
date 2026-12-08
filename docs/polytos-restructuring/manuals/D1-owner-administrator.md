# Owner and Administrator

**You can do everything in this system, which is why most of what follows is about restraint.**
The controls that stop one person doing a whole transaction alone apply to you as well, and
they are not obstacles — they are the reason the books can be trusted.

Setting the business up for the first time is a separate document:
[**Opening a business**](D6-opening-a-business.md).

---

## What only you can do

| | Where |
| --- | --- |
| Create, change and suspend staff accounts | **Users** |
| Change the business's settings, including the membership programme | **Settings**, **Membership → Settings** |
| Verify capital somebody else recorded | **Finance → Capital** |
| Hand over a loan disbursement | the loan |
| Approve and pay a benefit claim | **Member Benefits → Approvals**, **Payments** |
| Reverse a payment | **Collections → Payments** |
| Read the audit trail | **Audit** |
| Register the provider categories the agency business uses | **Agency → Categories** |
| Register the payment methods and cash account kinds the business accepts | **Settings → Payment methods** |
| Approve a provider somebody else registered | **Agency → Providers** |
| Adjust a reconciliation variance, or allow a commission exception | the reconciliation screens |

---

## 1. Staff and what they may do

![The staff directory](../evidence/manuals/K-06-staff-directory.png)

**Users** lists every account — staff and customers — with its role and whether it is active.

To add somebody: **Add staff member**, then name, phone number, role, and a temporary password
you tell them in person. They are made to change it the first time they sign in.

![Adding a member of staff](../evidence/manuals/K-07-new-staff-form.png)

### Choosing a role

| Role | Give it to | They can | They cannot |
| --- | --- | --- | --- |
| **Owner / Administrator** | yourself, and a partner you would trust with the bank account | everything | — |
| **Manager** | whoever runs the branch day to day | approve loans and withdrawals, verify capital, read every report | touch staff accounts, settings or the audit trail |
| **Secretary / Treasurer** | the counter | register, enrol, prepare, collect | approve or disburse anything |

> **Create a second Owner/Administrator.** Not for convenience — the system will not let one
> person both record and verify capital, and with a single Owner some entries can never be
> verified at all. The screen says so in those words when it happens.

**To stop somebody working**, suspend their account. Do not delete it: everything they did
stays attributed to them, which is the point of an audit trail.

---

## 2. Capital

![Capital](../evidence/manuals/K-08-capital-registration.png)

Money the business is funded with. Two kinds, and they are not the same thing:

- **The owner's own money** — not repayable, and it raises the business's net worth.
- **Borrowed money** — repayable, with interest. Net worth is unchanged: an asset and a
  liability arrive together.

### How it works

One person records it. **Nothing moves.** A second person verifies it, and the verification is
what writes the entry into the books.

![Capital awaiting a verifier](../evidence/manuals/K-09-capital-awaiting-a-verifier.png)

So the usual way round is: a **Manager records**, and **you verify**. Press **Verify and post**
and the general ledger and the trial balance both move, by the same amount.

**You cannot verify your own entry, and you cannot reject it either.** If you try, the system
refuses. Ask the other Owner, or have a Manager record it in the first place.

The register names both people on every posted entry: who recorded it, and who verified it.

---

## 3. Disbursing a loan

A loan reaches you already approved. **The person who approved it cannot hand the money over,
and neither can the person who prepared it.** That is three people across one loan, and it is
the single most valuable control in the system.

Open the loan, press **Disburse**, read what it says, and confirm with **The money has been
handed over**. Cash at hand falls by the amount at that moment, not before.

> Press this **when the money is actually handed over**, not when you decide to hand it over.
> The books and the till should agree at the end of the day.

---

## 4. Reversing a payment

A payment recorded wrongly is **reversed, never deleted**. Open **Collections → Payments**,
find it, and press **Reverse…**.

The reversal is written as its own entry, mirroring the original exactly — the same accounts,
the opposite way round. Both stay visible for ever. Anybody reading the books later can see
what happened and what was done about it, which is not true of a deletion.

**Never record a second payment to cancel the first.** That leaves two wrong entries instead of
one honest pair.

---

## 5. The books

![Trial balance](../evidence/manuals/K-34-trial-balance.png)

**Finance → Trial balance** is the one-page answer to "do the books add up". It should balance.
If it does not, stop and find out why before anything else.

![The general ledger](../evidence/manuals/K-35-general-ledger.png)

**Finance → General ledger** is every entry the business has made, in order, each saying what
it was for. Nothing in it is a code you have to look up.

**Finance → Reconciliation** is where the cash the books say you have is checked against the
cash you actually have.

---

## 6. The audit trail

![The audit trail](../evidence/manuals/K-47-audit-trail.png)

**Audit** is yours alone. Every action anybody took: when, what, which record, who did it.

Where something was changed, the entry carries a **"What changed"** disclosure. Open it and you
get the change field by field — what each one was, and what it became, with the changed ones
first. It is written to be read, not decoded.

What to look at, and how often:

| Look for | How often |
| --- | --- |
| Reversals, and who made them | weekly |
| Settings changes | whenever one appears |
| Accounts created, suspended or reset | weekly |
| Capital verified, and by whom | after every verification |

---

## 7. Changing the membership rules

**Membership → Settings.** You may change these at any time, and you should understand exactly
what a change does and does not touch.

**A change applies from now on.** It does **not** reach back:

- a loan already approved keeps its own rate, its own term and every one of its due dates;
- a month already saved is still judged against the minimum that was in force that month;
- a claim is assessed under the terms it was made under, not under today's.

**Membership → Policies** is the history. Every version, the exact period it was in force, and
who approved it. None of it is editable, and that is what makes it evidence.

**The monthly repayment date convention is the exception: it is answered once and cannot be
changed.** Every schedule already worked out depends on it.

---

## 8. Benefits

**Member Benefits → Approvals** is yours. A claim is opened at the counter, assessed by a
Manager, and paid by you — three people, and you are the third.

![Benefit approvals](../evidence/manuals/K-33-benefit-claim-assessed.png)

A claim is always assessed against **the terms in force when it was made**, and the screen names
the version it used. The yearly ceiling is measured against what the member has already claimed,
and the arithmetic is shown rather than asserted.

A payment can be reversed, the same way a repayment can.

---

## 9. What good looks like at the end of a month

- [ ] The trial balance balances.
- [ ] Cash at hand reconciles.
- [ ] The collection report, the overdue report and the loan book agree with the ledger.
- [ ] Every reversal in the month has a reason you know.
- [ ] No capital entry is still waiting for a verifier.
- [ ] Every receipt number is accounted for, with no gaps.
- [ ] Every agency float line reconciles against its provider's statement.
- [ ] The agency payable — customers' money the business is holding — agrees with the ledger.
- [ ] Commission earned and commission settled agree, and no settlement earned income twice.

---

## 10. Agent Banking and Mobile Money

The agency business is the one part of the system where **most of the money is not yours.** A
customer's deposit is their money, in transit. The business's own income is the commission and
nothing else. Everything below exists to keep that distinction from blurring.

### What you set up, and nobody else can

![Provider category register](../evidence/manuals/K-71-provider-category-register.png)

**Agency → Categories** is the register of the *kinds* of agency business the business does.
This used to be a fixed list that only a developer could change; now you add to it yourself.

![Register a category](../evidence/manuals/K-72-register-a-category.png)

A category decides three things, and they are accounting decisions rather than labels:

1. **Which income account** commission earned on its providers is recognised in.
2. **Which liability account** the customers' money is owed on.
3. **Which of the two modules** it belongs to — Agent Banking or Mobile Money.

> **You can only point a category at accounts the business already has**, and a lending income
> account is **not offered at all** — not refused after you choose it, simply absent. Commission
> is not interest, and the books should never have to be untangled later to say so.

### Providers, and why two people are needed

![Provider approval](../evidence/manuals/K-75-provider-approval.png)

A Manager registers a provider; it lands **provisional and inactive**. You approve it, and
**you cannot approve one you registered yourself** — the system refuses with *you cannot
approve or verify your own work*.

A provider is **retired, not deleted**, when the business stops using it. It vanishes from the
counter and remains in every report covering the period it traded in. Retiring one that is
still owed money shows you the outstanding amount first; **read that figure before you
confirm.** Retiring a *category* does not stop its providers trading — the register is not a
switch that turns off the past.

### The payment methods the business accepts

![Payment method register](../evidence/manuals/K-86-payment-method-register.png)

**Settings → Payment methods** is the other register that is yours alone. Two things live here:

- **Cash account kinds** — the sorts of place money sits. Registering one creates the branch
  cash account to go with it.
- **Payment methods** — how the business takes money, and which kind each settles into.

A method you register appears **on every form that takes money** — a loan repayment and a
savings deposit both — because a method offered on one and not the other is half a
registration. Retire one and it is offered on neither, while every payment already taken
through it keeps its name and stays reportable.

> **This is the register that replaced two hard-coded network names.** If the business changes
> network, you change it here, the same morning, without anybody deploying anything.

### Low balance floors

The floor is the point at which a cash position is reported as low. Set it **per kind** on the
finance settings screen, which stays the one place a kind's floor is set, and **per named
account** on the payment register when one line needs a different figure from the rest of its
kind. The two cannot disagree: setting the kind's floor updates the register with it.

### Reading the agency position

![Agency reports](../evidence/manuals/K-84-agency-reports-scoped.png)

| Question | Where |
| --- | --- |
| What is on each line, and is any near its floor | **Agency → Float** |
| What has the business earned but not been paid | **Agency → Commission** |
| Whose money is the business holding | **Agency → Payables** |
| What needs somebody's decision | **Agency → Pending** |
| What went wrong today | **Agency → Exceptions** |
| Everything, by provider and period | **Agency → Reports** |

![Settlement](../evidence/manuals/K-83-settlement.png)

A commission settlement clears what the provider owed. **It must not increase income** — the
income was recognised when the commission was earned. If a settlement moves an income figure,
that is a finding, not a rounding difference.

### What should make you stop

- A float line that has been topped up more often than the trading explains.
- A reconciliation variance that somebody adjusted rather than explained.
- A provider trading in a category you do not remember registering.
- Commission income that moved on a day with no transactions.
- A payment method retired and still appearing on a form, or the reverse.

# Manager

**You decide.** The counter prepares the work and hands it to you; you say yes or no; an Owner
hands over the money. Your signature is the middle of three, and the whole arrangement only
means something if you actually look.

---

## What you decide

| | Where |
| --- | --- |
| Whether a loan is approved | the loan |
| Whether a savings withdrawal is allowed | **Member Savings → Withdrawal requests** |
| Whether capital somebody recorded is real | **Finance → Capital** |
| How a benefit claim is assessed | **Member Benefits** |

## What you may read but not change

Every report, the loan book, the collection and overdue reports, and the staff list — which
opens read-only and says so: *"You can see staff accounts but not change them."*

## What you cannot reach at all

Staff accounts, the business's settings, and the audit trail. Those are the Owner's. If you
need something from one of them, ask.

Since the Agency work landed, two more registers are the Owner's as well: the **provider
category register** and the **payment method register**. You will not find a form for either —
they are not hidden from you behind a refusal, the screens simply are not yours. You can
register a *provider*; you cannot invent the category it belongs to or the methods the business
accepts money through. §7 says where the line falls.

---

## 1. Approving a loan

![An application waiting for a decision](../evidence/manuals/K-25-approval-screen.png)

Open the application. Everything the decision rests on is on the one screen: the amount, the
term, the rate, the schedule it will produce, the security, the guarantors and their existing
exposure, and the customer's history with the business.

Before you press anything, check:

- [ ] **The schedule.** Not the total — the instalments. Can this person pay *that* on *those*
      dates?
- [ ] **The guarantors.** Are they real, are they reachable, and how much are they already
      standing behind? If somebody is over the ceiling the system has already refused to attach
      them; nobody should be at it either.
- [ ] **The documents.** Open them. An application with an unopened document is an application
      nobody has read.
- [ ] **The history.** If this customer has borrowed before, how did it go?

Then **Approve**, and confirm with **Yes, approve this loan**.

**At that moment the loan's terms are fixed to it for life.** If the business changes its rates
next month, this loan keeps the rate you approved, the term you approved, and every due date in
the schedule you saw. Approve the schedule you are looking at, because that is the one the
customer will owe.

> **You cannot then disburse it.** An Owner hands the money over. If the screen refuses you,
> that is the control working.

---

## 2. Savings withdrawals

![The withdrawal queue](../evidence/manuals/K-48-withdrawal-queue.png)

A member asks at the counter; the request arrives here.

![A withdrawal decision](../evidence/manuals/K-31-withdrawal-decision.png)

The screen tells you what the member has, what they are asking for, and — if they still owe on
a member loan — **which rule the business set for exactly this case**, and what it says to do.
You are applying the business's own rule, not inventing one.

Press **Approve UGX …** or **Reject this withdrawal**. A rejection asks for a reason, and the
member is told it.

---

## 3. Verifying capital

Money recorded by one person is verified by another, and you are often the other. Open
**Finance → Capital** and look at the entries awaiting verification.

Check the **reference on the document** against the actual slip, transfer or cheque. That is
what the field is for. Then **Verify and post**: the ledger and the trial balance move.

**You cannot verify an entry you recorded.** If you recorded it, somebody else verifies it.

---

## 4. Benefit claims

A claim is opened at the counter and arrives with you to be assessed.

Assess it against **the terms it was made under** — the screen names the version, and it is not
necessarily today's. Check what the member has already claimed this year against the ceiling;
the screen shows the arithmetic.

Then **Approve the assessed amount**. An **Owner** pays it. Again, three people.

---

## 5. The reports you should read, and when

| Report | Where | When |
| --- | --- | --- |
| **Overdue** | **Collections → Overdue** | every morning |
| **Collection summary** | **Collections → Summary** | every morning, against yesterday's till |
| **Loan book** | **Loan Management** | weekly |
| **Debt & Security** | **Debt & Security** | weekly |
| **Trial balance** | **Finance → Trial balance** | monthly, with the Owner |

![The overdue report](../evidence/manuals/K-37-overdue-report.png)

The overdue report is the morning list: who is behind, by how much, and for how long, worst
first. The customer has already been told — the same arrears appear in their own account.

![The collection summary](../evidence/manuals/K-36-collection-report.png)

The collection summary is what was taken in and by whom. Read it against the till.

---

## 6. Things that should make you stop

- A guarantor standing behind more than one loan you are approving this week.
- An application whose documents nobody has opened.
- A loan whose schedule you would not agree to yourself.
- A withdrawal request that would leave a member with less security than their outstanding
  member loan.
- A capital entry whose reference you cannot find on a real document.
- A report that does not agree with the ledger. That is not a reporting problem; tell the Owner
  the same day.

---

## 7. Agent Banking and Mobile Money

The agency business holds other people's money and earns a commission for moving it. Your part
is the middle: the float that makes it possible, the reconciliations that prove it, and the
providers themselves.

### What you decide here

![Provider register](../evidence/manuals/K-73-provider-register.png)

- **Registering a provider.** **Agency → Providers → Register.** A new bank or network is
  registered by you with its commission rate and its terms.
- **Topping up a line.** **Agency → Float → Replenish.** Cash becomes electronic value.
- **Recording a commission settlement** when the provider actually pays what it owes.
- **Reconciling** a float line against the provider's statement, and the agency cash against a
  physical count.

### What you register, somebody else approves

![Register a provider](../evidence/manuals/K-74-register-a-provider.png)

A provider you register lands **provisional and inactive**. It cannot take a customer's money
until an Owner approves it, and **you cannot be that Owner** — the refusal says *you cannot
approve or verify your own work*.

> This will feel like an obstruction the first time. It is the same control as capital: the
> person who introduces something into the business is not the person who confirms it. A
> provider nobody checked could point a whole day's commission at the wrong account.

### The float, and the one thing to be clear about

![Float replenishment](../evidence/manuals/K-76-agent-account-detail-with-float.png)

A top-up is **not income**. The business hands over cash and receives electronic value worth
the same. Nothing has been earned, and the reports will not show earnings. The only income in
the whole agency business is the **commission**.

| Figure | What it is | Where |
| --- | --- | --- |
| Float on a line | Electronic value available to send | **Agency → Float** |
| Commission earned | What the business has earned but not yet been paid | **Agency → Commission** |
| Payable | Customers' money the business is holding and owes | **Agency → Payables** |
| Variance | The gap between the book and a real count or statement | the reconciliation screens |

### Commission, and settling it

![Commission daily run](../evidence/manuals/K-82-commission-daily-run.png)

Commission is earned transaction by transaction and recorded as a receivable — the provider owes
it. When the provider pays, record a **settlement**: it clears the receivable and **does not**
earn the commission a second time. If a settlement looks as though it increased income, stop and
tell the Owner.

### Reconciliation

![Float reconciliation](../evidence/manuals/K-89-float-reconciliation.png)

Enter the provider's statement balance against the book. **A variance of nil is the answer you
want**, and anything else is a question to resolve the same day. You may submit a
reconciliation; adjusting a variance is the Owner's.

### Retiring a provider

A provider the business stops using is **retired, not deleted**. It disappears from the counter
and stays in every report covering the period it traded in. If it is still owed money, the
retirement screen states the outstanding amount before you confirm — **read that figure.**

### Things that should make you stop

- A float line falling towards its floor with no top-up arranged.
- A reconciliation you would have to explain away rather than explain.
- A provider trading that you do not remember being approved.
- Commission income that moved when no transactions were recorded.
- A counter clerk asking you to raise a service limit for one customer.

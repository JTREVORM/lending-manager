# Agency banking and Mobile Money

**For the Owner, the Manager and the Secretary/Treasurer.** This is the part of the business
where the money crossing the counter is not the business's own. A customer hands over cash for
somebody else's wallet, or asks for cash out of it; a bill is paid; school fees are collected.
The business is the agent, it earns commission for the service, and it owes the rest onward.

Two things explain almost everything in this chapter, and they are worth reading before the
first screen.

> **The money is not yours, and the system never forgets that.** Cash collected on a provider's
> behalf sits in the drawer but belongs to the provider. Electronic float sits with the provider
> but belongs to the business. Commission is the only part of an agency transaction that is
> income, and the system works it out — nobody types it.

> **Two people, always.** Whoever records a transaction cannot be the one who posts it. The
> database refuses it, "whoever you are", as the screen says. The same split runs through float
> trades, cash bankings, provider approvals and reconciliation certificates. When a screen
> refuses you, that is the control working, not a permission to be asked for.

![The Agency rail, with its two modules](../evidence/manuals/K-70-agency-rail-two-modules.png)

### The two modules

The rail carries **Agent Banking** and **Mobile Money**. They are the same machinery reported
under two headings, because a bank agency and a mobile network agency are different businesses
to the people running them and to the auditor reading the accounts.

| | Agent Banking | Mobile Money |
| --- | --- | --- |
| What the partner is | a bank, a utility, a school, a broadcaster | a mobile network operator |
| An account is called | an **agent account** | a **line** |
| Usually funded by | the customer's cash, payable to the provider | **electronic float** the operator advances |
| Commission is recognised in | 4520, 4530, 4540, 4550, 4590 | 4510 |

Which module a provider is reported under is not chosen on the provider. It comes from its
**category**, which is where this chapter starts.

---

# Part One — Setting the provider up

**For the Owner, with one step for the Manager.** Nothing in Part One is a daily job. It is done
once per partner, and then only when the agreement changes.

The order is fixed, because each step needs the one before it:

1. a **category**, which fixes the accounting classification and the module
2. a **provider** under that category
3. its **commission terms**, approved against the signed agreement
4. its **float facility**, approved
5. its **agent accounts** or **lines**, opened at a branch
6. its **services**, each with a transaction ceiling
7. the decision to bring it **live**, which takes a second Owner

A provider cannot be transacted on until all seven are done. That is deliberate: a partner that
is half-configured would post commission into an account nobody chose.

## 1. Registering a provider category

![The provider category register](../evidence/manuals/K-71-provider-category-register.png)

**Agency Services → Provider categories.**

A category is not a label. The screen says so plainly:

> A category is not a label. It names the income account every commission earned on its
> providers is recognised in, the liability their customers' money is owed on, and which of the
> two Agency modules their transactions belong to.

Seven categories come with the system — Mobile Money, Agent Banking, Utilities, School fees, TV
subscriptions, Airtime & data, and Other services. **Most businesses never need another one.**
Register a new category only when a partner's commission genuinely belongs in an income account
of its own, and the business has asked its accountant for that account.

![Registering a category](../evidence/manuals/K-72-register-a-category.png)

| Field | What to put |
| --- | --- |
| **Code** | Lower-case letters, digits and underscores. It can never be changed |
| **Name** | What appears in the provider form's category list |
| **Reported under** | Agent Banking or Mobile Money. This is where the module is decided |
| **Commission is recognised in** | The income account. Constrained to the chart of accounts |
| **Owed to the provider on** | The liability account the customers' money sits on |
| **Where the money sits** | Electronic float, or the customer's cash |
| **Directions** | Deposit, Withdrawal, Payment, Transfer — tick every one the category's providers may offer |
| **Because** | Why this category exists. It goes on the record |

Two warnings worth repeating to whoever does this:

- **The directions arrive with Payment already ticked.** That suits a bill-payment category and
  nothing else. Go through all four boxes and set each one, ticked or cleared, rather than only
  ticking the ones you want.
- **No migration and no developer is involved.** What the form will accept is limited by the
  chart of accounts the business already has. Anything outside it is refused by the database,
  not by the screen, so the refusal is final.

The register shows every category, live and retired, and how many of its providers are live —
`2 of 4 live`. A retired category takes no new provider and keeps every transaction it ever
carried.

## 2. Registering a bank

![The provider register](../evidence/manuals/K-73-provider-register.png)

**Agent Banking → Register Bank**, or **Agency Services → Providers and services**.

This is the screen for a partner whose customers' money the business holds and owes onward: a
bank, a utility, a school, a broadcaster. The register's panel says what the whole of Part One
is about:

> Registering a partner, approving its commission against the signed agreement, approving its
> float facility, opening its agent accounts and authorizing it to go live are the panels below.
> Each needs a capability, and three of them refuse the person who registered the provider:
> bringing a partner live takes two Owner/Administrator accounts, which is the control rather
> than an inconvenience.

![Registering a provider](../evidence/manuals/K-74-register-a-provider.png)

| Field | What to put |
| --- | --- |
| **Short code** | The business's own code for the partner. It can never be changed |
| **Name** | The partner's name as the agreement gives it |
| **Category** | Which fixes the module and the accounts — see §1 |
| **Where the money sits** | For a bank agency, usually **Cash, payable to the provider** |
| **Commission is recognised** | At once, or when the partner remits |
| **And it is computed** | From the terms recorded here |
| **Rate** | In basis points, or a flat amount per transaction |
| **Agreement reference** | The signed agreement. This is the point of the field: the rate on the screen must be traceable to a document |

A newly registered provider shows as **PROVISIONAL**, and the register says why: *"Provisional:
its commercial terms have not been approved yet."* Against a live one it says *"Can be posted
against."*

The commission column reads **No terms recorded** until the terms are approved, and then
`1.50% of the amount` or `UGX 800 a transaction`.

## 3. Registering a Mobile Money provider

The same form, with two differences.

- **Category** is a Mobile Money category, which puts the provider under the Mobile Money module
  and its commission into 4510.
- **Where the money sits** is **Electronic float**, because the operator advances float rather
  than taking the customer's cash.

Everything else — the code, the agreement reference, the rate, the provisional state — works as
§2 describes.

## 4. Approving the terms, the facility, and going live

![Provider approval](../evidence/manuals/K-75-provider-approval.png)

Three approvals, each its own panel, and **three of them refuse the person who registered the
provider.**

1. **The commission basis**, approved against the signed agreement. Until this is done the
   register says *"No terms recorded"* and the provider cannot be activated.
2. **The float facility** — how much electronic float the business may hold with this partner.

   ![Approving a float facility](../evidence/manuals/K-97-approve-a-float-facility.png)

3. **Authorisation to go live.** This takes **two Owner or Administrator accounts**. One Owner
   cannot register a partner and bring it live alone, and that is the whole point of the step.

There is a fourth control, on the same screen family:

![Setting an approval threshold](../evidence/manuals/K-98-set-an-approval-threshold.png)

An **approval threshold** is the figure above which a transaction needs a named officer's
authorisation rather than ordinary verification. Set it to what the business is actually willing
for one cashier to put through unaided.

## 5. Agent accounts and lines — and why there is usually more than one

![Agent lines registered](../evidence/manuals/K-91-agent-lines-registered.png)

**Agent Banking → Open an agent account**, or **Mobile Money → Register a line.**

An agent account (Agent Banking) and a line (Mobile Money) are the same record under two names:
one float account, at one branch, for one provider.

![Registering an agent account](../evidence/manuals/K-96-register-an-agent-account.png)
![Registering a Mobile Money line](../evidence/manuals/K-79-mobile-money-register-a-line.png)

| Field | What to put |
| --- | --- |
| **Provider** | The register marks any provider *"not yet activated"* |
| **Branch** | **Never changeable afterwards.** The float belongs to that branch |
| **Till name** | Lower-case, short, unique for the provider. **It names the ledger account** |
| **Label** | What the staff call it, if that differs |
| **Line number** | The SIM, as +256 and nine digits. Optional |
| **Agent code** | The provider's own code for this account, as it appears on the statement |
| **The partner's account number** | Where the partner advances float |

Read the screen's own warning twice:

> An agent account's branch and provider can never be changed afterwards. The float it holds
> belongs to that branch.

**A business normally has several.** One line per branch is the common case, because float is held
at a branch and a branch's cashier can only transact on a till at their own branch. A busy branch
may hold two lines on the same provider — a counter line and a back-office line — and the system
allows that: the till name is what has to be unique, not the provider.

The ledger account is built from the till name: `1320.DEMO_MTN.BR2601` is provider `DEMO_MTN`'s
float at branch `BR2601`. That is why the till name can never be casual.

Note also, from the same screen: *"Nothing on this screen activates a provider or agrees a rate."*
Opening the account is the plumbing. §4 is the decision.

![An agent account with float on it](../evidence/manuals/K-76-agent-account-detail-with-float.png)

## 6. Provider services

![Registering a service](../evidence/manuals/K-89-register-a-service.png)

A **service** is a thing a customer can actually ask for: *Cash in to a wallet*, *Cash out of a
wallet*, *Water bill*, *DStv Subscription*. The provider is the partner; the service is the
transaction.

| Field | What to put |
| --- | --- |
| **Provider** | |
| **Code**, **Name** | The name is what the cashier reads in the service list |
| **Which way the money goes** | Deposit, Withdrawal, Payment or Transfer — and it must be one the category allows |
| **What to ask the customer for** | Which identifiers the counter form will require |
| **Most in one transaction** | The transaction ceiling |
| **Because** | Why this service exists |

**The ceiling is not optional in practice.** The screen is explicit:

> The largest single transaction allowed on a service. There is no default: a service without a
> ceiling cannot be used, and a provider cannot be activated until each of its services has one.

The ceiling list shows which services are still unset — `Stanbic Bank Agency — Bank Agency
Deposit (no ceiling)` — and against such a service the screen says *"This service has no ceiling
and cannot be transacted on."* Work that list to empty before the partner opens.

**The direction decides what the counter asks.** A withdrawal and a payment pay money out; a
deposit and a payment-in take money in. That distinction is what §8 is about, and it is the one
place where getting the service's direction wrong changes the books rather than only the wording.

## 7. Payment channels

![Registering a payment method](../evidence/manuals/K-85-payment-method-register.png)

**Settings → Payment methods and cash accounts.**

This screen is often confused with provider registration, and the screen itself heads that off:

> A payment method is not a provider, and a cash account is not either. A method is what the
> cashier chooses when money arrives; a cash account is where it then sits. ... Agency providers
> and their float are configured separately, under Agency Services.

So: **MTN Mobile Money** appears twice in this system, meaning two different things.

- As a **payment method**, it is a customer paying the business into the business's own MTN line
  — a loan repayment, a fee. The screen's own description: *"Not an agency transaction: the
  customer is paying the business, not using the business as an agent."*
- As an **agency provider**, it is the business serving MTN's customers on MTN's float.

| Field | What to put |
| --- | --- |
| **Code** | Lower-case letters, digits and underscores. **It can never be changed**, and every payment taken through the method carries it |
| **Name** | What the cashier sees in the dropdown. This *can* be revised later |
| **Settles into** | The cash account the money lands in. **The one decision on the form with an accounting consequence** |
| **Description** | Optional |
| **Transaction reference** | Tick it for anything producing a reference the business could be asked to produce — a wallet transaction ID, a bank slip number |

Registering a method puts it on every payment form at once — no deployment and no migration. A
retired method is offered on no form and keeps every payment ever taken through it.

This matters for the manuals as much as for the business: until this screen existed the method
list was fixed, and a business that used neither MTN nor Airtel was offered them anyway.

---

# Part Two — At the counter

**For the Secretary/Treasurer.** This is the daily work.

## 8. Recording a transaction

![Agent Banking: record a transaction](../evidence/manuals/K-77-agent-banking-record-a-transaction.png)
![Mobile Money: record a transaction](../evidence/manuals/K-78-mobile-money-record-a-transaction.png)

**Counter → Record transaction.**

| Field | What to put |
| --- | --- |
| **Branch** | Only if your account carries no branch. It decides which drawer the cash moves through and which tills are offered |
| **Service** | Provider and service together: *MTN Mobile Money (demonstration) — Cash out of a wallet (withdrawal)* |
| **Amount (UGX)** | A whole number of shillings — **what the customer asked for** |
| **Customer fee** | See §9. On a deposit it is simply what the customer paid on top |
| **Customer identifier** | The phone number, meter number or account the customer gave |
| **Customer name** | Optional |
| **Provider reference** | What the provider's own system called it. **Checked for duplicates** |
| **Note** | Optional |

Two panels on this form are worth pointing out to a new cashier.

**Commission is never typed.** The panel reads *"Commission these terms produce — Enter an amount
to see it"*, and underneath: *"Calculated by the posting engine, not entered here. A difference
from the provider's terms needs the Owner's authorisation."* If the provider's statement shows a
different figure, that is a conversation with the Owner and a documented authorisation, not a
number to overtype.

**Recording is not posting.** The foot of the form says so: *"Recording does not post anything. A
second officer verifies it, and verification is what writes the journal."* Nothing has moved when
you press **Record transaction**. The float is unchanged, the drawer is unchanged, and no
commission has been earned.

![Pending verification](../evidence/manuals/K-99-pending-verification.png)

**Counter → Pending verification** is where it waits. The screen's warning is the control:

> You cannot verify one you recorded yourself — the database refuses it, whoever you are.

The verifier opens the transaction, checks it against the provider's own message or slip, and
posts or returns it. A returned one keeps its reason and can be corrected.

## 9. The two withdrawal fee modes

This is the one place in the agency counter where the same figures, entered two ways, move
different amounts of cash — so it has its own section.

**On a deposit or a payment** — money coming in — the fee is always **on top**. The customer
hands over the amount plus the fee. There is nothing to decide, and the form asks nothing extra.

**On a withdrawal** — money going out — there are two honest ways to take the fee, and the
business must say which one happened. The form asks:

**Customer fee**

- **No fee on this transaction**
- **Deducted from the payout — the customer receives the amount less the fee**
- **Collected separately — the customer receives the whole amount and pays the fee**

### Deducted from the payout

![A withdrawal with the fee deducted from the payout](../evidence/manuals/K-87-withdrawal-fee-deducted.png)

The customer asked for 47,300 and the fee is 1,900. **They walk away with 45,400.** One amount
leaves the drawer.

| | |
| --- | --- |
| Customer receives | **45,400** |
| Cash at hand | one movement, −45,400 |
| Electronic float | +47,300 |
| Fee income (4570) | +1,900 |

### Collected separately

![A withdrawal with the fee collected separately](../evidence/manuals/K-88-withdrawal-fee-collected.png)

The customer asked for 52,700 and the fee is 2,300. **They walk away with the whole 52,700**, and
they hand 2,300 back across the counter. Two amounts cross it.

| | |
| --- | --- |
| Customer receives | **52,700** |
| Cash at hand | two movements, −52,700 and +2,300 |
| Electronic float | +52,700 |
| Fee income (4570) | +2,300 |

### Why this has to be said and not assumed

**The drawer reconciles either way.** 52,700 out and 2,300 back leaves the same net 50,400 as a
single 50,400 payment would. The till ties, the journal balances, the trial balance ties. What
differs is the **gross** cash that crossed the counter — and that is the figure a cash count, a
drawer dispute or an audit of the day's takings works from.

So the counter form states it, and the counter form shows you what it will do before you commit:

> **What crosses the counter** — the customer receives *x*, and pays *y* in fees.

Read that panel back to the customer. It is the whole purpose of the control.

### What the form refuses, and why

- **A fee mode on a deposit or a payment.** Those directions take the fee on top by definition,
  so the question is not asked and an answer to it is refused.
- **A mode chosen with no fee entered.** *"Enter the fee being deducted or collected, or say that
  there is no fee on this transaction."*
- **A fee as large as the payout, in deduct mode.** There would be nothing to hand over.

**A refusal loses nothing.** Every choice stays where you left it — the branch, the service, the
till, the fee mode and the figures. Correct the one field at fault and record again.

---

# Part Three — Float and cash

## 10. Buying float, selling float, moving it between lines

![Float and till balances](../evidence/manuals/K-86-float-reconciliation.png)

**Float & cash → Float top-ups**, and **Account transfers.**

Electronic float is value the business has already paid for and holds with the provider. Every
withdrawal a customer takes **adds** to it (the customer's cash comes in, the float goes out of
their wallet into the business's account); every deposit **spends** it.

**Float & cash → Float top-ups** shows float held by provider and till, with a *"Tills that have
run dry"* figure beside it, and a **Top up a till** action. A till at zero serves no customer, so
that figure is the one to watch over the day.

![A float trade](../evidence/manuals/K-80-float-trade.png)

**Account transfers** is where float is bought, sold and moved. The rule is on the screen, and it
is an accounting rule rather than a restriction:

> Float moves between two accounts of the same provider. Value crosses between providers by
> selling float into a cash account and buying it back on the other side, because one provider
> cannot settle another's float.

| Movement | What it is |
| --- | --- |
| **Float bought** | The business pays the provider and receives float. Cash falls, float rises |
| **Float sold** | Float is surrendered back for cash. Float falls, cash rises |
| **Float moved** | Between two accounts **of the same provider** — branch to branch, or line to line |

To get value from MTN to Airtel you sell MTN float into a cash account and buy Airtel float out
of it. There is no transfer between them, and there should not be: MTN cannot settle Airtel's
balance.

Every movement here is checked by a second officer: *"A pending movement has changed no balance; a
posted one shows in the ledger."* The panel shows what is waiting — *"Awaiting a second officer —
0 movements recorded and not yet posted."*

A line with nowhere to trade says so: *"Airtel Money has no open agent line at a branch you can
see, so there is nothing to trade float against."*

## 11. Banking the cash the agency collected

![Cash banking](../evidence/manuals/K-81-cash-banking.png)

**Counter → Cash banking.**

An agent carries collected physical cash to the bank. Cash at Hand falls; the company's bank
account rises. The screen draws the line three times over, because this is the most-misread
screen in the module:

> This records the company banking its own collected cash. It is **not** a customer's banking
> transaction — those are recorded at the counter — it is **not** income, and it does **not** add
> electronic float to an agent account. Topping up float is a separate operation, because the
> money comes from somewhere else and goes somewhere else.

| Field | What to put |
| --- | --- |
| **Banked from branch** | Where the cash came from. It cannot be guessed |
| **Banked into** | The company's own account. *"A customer's bank balance is never recorded or shown here"* |
| **Amount taken to the bank** | Whole shillings |
| **Bank charge, if any** | What the bank kept out of the deposit. **Posted as a bank charge, never as a commission** |
| **Bank deposit reference** | From the slip. **Required** — *"a banking with nothing to match against a statement cannot be reconciled"*. The same reference cannot be banked into the same account twice |
| **Banked by** | **Who physically carried the cash**, which is not always who is typing |
| **Date banked** | Cannot be in the future |
| **Supporting evidence** | Where the slip is — the teller stamp, the file, the photograph |

The **Banked by** field deserves a line in training. Naming somebody else is what makes a
supervisor-recorded banking accountable to the cashier who actually did it.

Press **Record this banking — nothing moves yet**. The button says what happens: nothing, until
a different officer checks the deposit slip and posts it.

---

# Part Four — What the business earns, and what it owes

## 12. Commission

![The commission run](../evidence/manuals/K-82-commission-daily-run.png)

**Commission & settlement → Commissions.**

Three figures across the top, and they are the whole subject:

| | |
| --- | --- |
| **Earned** | Recognised at posting |
| **Received** | Remitted to us |
| **Outstanding** | Still owed |

Underneath, the same three broken down by provider and branch, with a **Returned** column for
commission recovered after a reversal.

Commission is **earned at posting**, by the posting engine, from the provider's approved terms —
1.50% of the amount, or UGX 800 a transaction. Nobody types it, at the counter or here.

### Recording a remittance

When a provider pays its commission over, record it here.

| Field | What to put |
| --- | --- |
| **Provider and branch** | The list carries the outstanding figure: *"MTN Mobile Money (demonstration) — BR2601 (outstanding 18,218)"* |
| **Amount received** | *"A partial remittance is allowed; more than the balance is refused"* |
| **Received into** | The branch's own cash at hand or bank account |
| **Provider statement reference** | Optional, and checked for duplicates when given |

**A mobile money wallet is refused as the destination**, and the screen gives the reason:
*"loan repayments arrive there."* Commission paid into the same wallet customers repay loans into
cannot afterwards be told apart from a repayment. Take it into cash at hand or the bank.

A posted remittance can be reversed, with a reason — *"Why this remittance was not received as
recorded. The receivable returns."*

## 13. Settlement: what is owed out

![Settlement](../evidence/manuals/K-83-settlement.png)

**Commission & settlement → Settlements**, shown as **Provider remittances**.

This is the mirror of §12, and the heading says it: *"Collected at the counter on somebody else's
behalf, and owed out."*

| | |
| --- | --- |
| **Collected** | On providers' behalf |
| **Remitted** | Handed over |
| **Still held** | **Owed out, not ours** |

| Field | What to put |
| --- | --- |
| **Provider and branch** | Carries the held figure: *"National Water bills (demonstration) — BR2601 (held 76,900)"* |
| **Amount handed over** | *"More than this is refused: the liability may not go into net debit, and there is no approved advance arrangement"* |
| **Paid out of** | The branch's cash at hand or bank account |
| **Receipt reference** | What the institution gave you. Checked for duplicates |

The refusal above the amount is worth understanding rather than working around. Handing over more
than was collected would mean the business had advanced the provider its own money, and no such
arrangement has been approved. If the provider genuinely needs an advance, that is an Owner's
decision taken somewhere else, not a figure typed here.

A remittance can be reversed with a reason: *"Why this payment did not happen as recorded. The
cash and the payable both return."*

### The money overview

![Float held and commission owed](../evidence/manuals/K-92-provider-payables.png)

**Mobile Money → overview** reads the position without changing anything: float held on the
agent lines, commission earned and not yet paid in, commission owed *back* to providers after
reversals, and then a per-line table of the day — deposits, withdrawals, commission today, and
how many transactions are still waiting for a second officer.

Its last line is the useful one: *"A customer deposit or withdrawal is recorded on the record a
transaction screen. This page reads what has already been posted."*

---

# Part Five — Checking the figures

Two reconciliations, and they work the same way: **a reading is a reading, not a correction.**

## 14. Electronic float reconciliation

![Float reconciliation](../evidence/manuals/K-86-float-reconciliation.png)

**Float & cash → Float reconciliation.** For the Manager.

> Enter the provider's figure as it stands, even where it looks wrong. The difference is what the
> reconciliation exists to record; it is not a reason to adjust the reading.

| Field | What to put |
| --- | --- |
| **Float till** | The list shows what the books say: *"MTN Mobile Money (demonstration) — main (BR2601), our books say 837,000"* |
| **Provider statement balance** | *"Exactly what the provider's statement says, even if it looks wrong. Zero is a reading"* |
| **Statement reference** | Optional. The statement number or download the figure came from |
| **Statement date** | **The date the statement closes**, not the day you read it |

The table then shows **Books said**, **Provider said**, **Difference**, **Books say now**, and
the certification state. A second officer certifies the reading.

One message on this screen confuses people, and it should not: *"The account has moved since this
reading was taken, so its difference no longer describes anything. Take the reading again against
the current balance."* That is not an error. Transactions posted after the statement was read, so
the old difference is stale. Read it again.

## 15. Physical cash reconciliation

![Cash reconciliation](../evidence/manuals/K-90-cash-reconciliation.png)

**Float & cash → Cash reconciliation.** For the Manager.

> A count is a reading, not a correction. Certifying one leaves the difference outstanding unless
> an Owner writes it off, which posts it to the shortages and overages account.

| Field | What to put |
| --- | --- |
| **Account counted** | *Cash at Hand — Head Office (1010-BR2601)* |
| **Counted (UGX)** | *"What is physically there. An empty drawer is a real reading: enter zero"* |
| **Date counted** | Today, unless the count was taken on an earlier day |
| **Notes** | Anything the next officer should know about the count |

Then: a second officer certifies, and the difference **stays outstanding**. Certifying a −2,000
difference records that the drawer was 2,000 short; it does not make the 2,000 go away. Only an
Owner can write it off, and that posts to shortages and overages where it can be seen.

This is why §9 matters. A cash count is checked against the gross cash the day's transactions say
crossed the counter. If a withdrawal fee was collected separately but recorded as deducted, the
day's gross is wrong by the fee even though every net figure ties.

## 16. Reports

![Agency reports, scoped to a module](../evidence/manuals/K-84-agency-reports-scoped.png)

**Reports**, under either module. The heading describes the set: *"The position across every
configured bank and Mobile Money network: float held, cash banked, commission earned against
commission received, and the work still outstanding."*

| Report | What it answers |
| --- | --- |
| **Agent Banking / Mobile Money overview** | Where the module stands today |
| **Transaction reports** | What was put through, by provider, service and branch |
| **Cash & float reports** | Cash banked, float bought, sold and moved |
| **Commission reports** | Earned against received, by provider and branch |
| **Settlement reports** | Collected against remitted |
| **Reconciliation reports** | The readings and their certifications |
| **Agent performance** | By branch and by line |
| **Audit & exception reports** | Reversals, returns, authorised differences |
| **Export centre** | The same figures out of the system |

**The reports are scoped to the module you entered from.** The same report under Agent Banking and
under Mobile Money answers about different partners. Check the heading before reading the figures
into a board paper.

---

# Part Six — Taking things out of service

Nothing in the agency module is ever deleted. Each level is **retired**, which means: offered on
no form from now on, and keeping every transaction it ever carried.

Work from the inside out — a service, then the provider, then the category — because a provider
with a live service cannot be retired, and a category with a live provider cannot be either.

## 17. Retiring a service

![Retiring a service](../evidence/manuals/K-93-retire-a-service.png)

The service disappears from the counter's service list. Transactions already recorded against it
keep their service, their commission and their journal. Use this when a tariff is replaced: the
register shows exactly that — *"Water bill (old tariff)"* beside *"Water bill"*.

## 18. Taking a provider out of service

![Taking a provider out of service](../evidence/manuals/K-94-take-a-provider-out-of-service.png)

Before this will go through:

- every one of its services is retired, and
- what it owes and is owed is settled — the **Still held** figure on settlement at zero, and the
  **Outstanding** commission dealt with

A retired provider takes no new transaction. Its float account, its agent accounts, its history
and its commission record all remain, which is what the auditor will ask for.

## 19. Retiring a category

![Retiring a category](../evidence/manuals/K-95-retire-a-category.png)

Last, and rarely. The register's own words: *"A retired one takes no new provider and keeps every
transaction it ever carried."* The income and liability accounts it named stay in the chart of
accounts, with their history on them.

![Registering a cash account](../evidence/manuals/K-100-register-a-cash-account.png)

---

## Appendix A — The screens in this chapter

Every figure was captured on an isolated demonstration installation, at a **1440-pixel viewport**,
at twice the pixel density. No real customer's name, telephone number or figure appears in any of
them, and no credential appears in any of them.

| Figure | Screen | As |
| --- | --- | --- |
| K-70 | Agency rail, two modules | Owner |
| K-71 | Provider category register | Owner |
| K-72 | Register a category | Owner |
| K-73 | Provider register | Owner |
| K-74 | Register a provider | Manager |
| K-75 | Provider approval | Owner |
| K-76 | Agent account detail with float | Owner |
| K-77 | Agent Banking: record a transaction | Secretary |
| K-78 | Mobile Money: record a transaction | Secretary |
| K-79 | Mobile Money: register a line | Owner |
| K-80 | Float trade | Secretary |
| K-81 | Cash banking | Secretary |
| K-82 | Commission run | Owner |
| K-83 | Settlement | Owner |
| K-84 | Agency reports, scoped | Owner |
| K-85 | Payment method register | Owner |
| K-86 | Float reconciliation | Manager |
| K-87 | **Withdrawal fee deducted from the payout** | Secretary |
| K-88 | **Withdrawal fee collected separately** | Secretary |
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

**K-70 to K-86** are the numbers the documentation plan reserves. The plan was extended at
integration on 7 December 2026: it added **K-85 Payment method register** and **K-86 Float
reconciliation**, both of which this chapter also captures, so this register uses the plan's
numbers for them rather than issuing second ones. *Register a service*, which held K-85 in the
first draft of this chapter, has moved to **K-89** to make room.

**K-87 to K-100** are new. The plan's register needs **fourteen** rows added for them — see the
note in `PHASE-7-ACCEPTANCE-DECISIONS.md` §5. K-87 and K-88, the two withdrawal fee modes, are
the correction's own evidence and keep the numbers they were captured under.

The screens are re-capturable at any time with `node scripts/manuals/capture-agency-manuals.mjs`
against the end-to-end stack. Nothing in that script writes to the database.

## Appendix B — What this chapter does not cover

- **Per-service commission tariffs.** The business sets commission as the provider's contractual
  term, with service-specific transaction ceilings on top. A per-service tariff table is a
  deferred decision, not a missing feature — see `PHASE-7-ACCEPTANCE-DECISIONS.md` §2.
- **Funding a settlement from an arbitrary account.** The settlement account restrictions in §13
  are intentional and unchanged.
- **Operator-entered commission.** It is not asked for anywhere, by design. A difference from the
  provider's terms needs the Owner's authorisation, with a reason and external evidence.

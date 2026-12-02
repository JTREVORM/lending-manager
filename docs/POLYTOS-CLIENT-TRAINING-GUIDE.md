# POLYTOS — Client Training Guide

Every step below was run against an empty database with all migrations applied, and
checked against the ledger. Where a step is refused, the refusal quoted is the one the
system actually produces. Nothing here is assumed.

Figures in the worked example are the ones the verification run produced, so you can
reproduce them exactly.

---

## 1. Before you start: who does what

POLYTOS has four roles. The capability behind each action decides who can do it.

| Role | What it is for |
|---|---|
| **Owner / Administrator** (`owner_admin`) | Owns the business. Approves, disburses, verifies, reverses, configures. |
| **Manager** (`manager`) | Runs the branch. Registers clients and guarantors, records capital, approves loans and expenses. |
| **Secretary / Treasurer** (`secretary_treasurer`) | The counter. Takes money in, records loan applications, serves Mobile Money customers. |
| **Field Officer** | Collections work. |

### The one rule that shapes everything

**Money is recorded by one person and confirmed by a different person.** This is enforced
in the database as a constraint, not as a convention, so no screen and no shortcut can
bypass it.

The practical consequence: **you need at least two staff accounts.** With a single Owner
account, several setup steps cannot be completed at all. See §2.

---

## 2. First: create a second staff account

Go to **Users** (`/users`) and create a second account before anything else.

You need, at minimum, the Owner plus **one Manager**. Create a Secretary/Treasurer too if
anyone will work the counter.

### Why this is not optional

These were tested on a single-Owner database and refused:

| Action | What happens with only one Owner |
|---|---|
| Register initial capital | Owner records it, then cannot verify it: *"You recorded capital funding CF2600001, so you cannot verify it. A different Owner or Administrator must check it against the evidence."* The Owner cannot reject it either. **The entry is then stuck permanently** — see the warning below. |
| Register a **new** Mobile Money or agency partner | Owner registers it, then cannot approve its terms, its float facility, or make it live. A Manager cannot help: these need Owner/Administrator. |

> **Warning — do not record capital as the Owner.**
> A capital entry recorded by the Owner can be neither verified nor rejected by that same
> Owner, and a Manager holds neither capability. The entry sits at *Awaiting verification*
> for ever and nothing clears it. **Have the Manager record capital and the Owner verify
> it.** If an Owner has already recorded one, you need a second Owner/Administrator
> account to clear it.

---

## 3. Setting up the business, in order

The order matters. Each step depends on the one before it.

### Step 1 — Company settings
**Settings** (`/settings`). Company name, currency, timezone.

If this has not been done you will see *"Your company details have not been set up yet"*
on the dashboard.

### Step 2 — Staff accounts
**Users** (`/users`). Create the Manager and any counter staff. See §2.

Give each person a branch. A staff member with no branch is asked to choose one every
time they record an agency transaction: *"Choose the branch this transaction is being
recorded at. Your account is not assigned to one, so the branch cannot be assumed."*

### Step 3 — Register the opening capital
**Finance → Capital** (`/finance/capital`), then **Record capital**
(`/finance/capital/new`).

- **The Manager records it.** Not the Owner. (§2) The screen now says this at the top,
  and if you are the only person who could verify capital it warns you before you fill the
  form in and makes you tick a box to go ahead — because an entry recorded with nobody to
  check it waits, unable to be verified or rejected, until a second Owner or Administrator
  exists.
- Choose **Owner's contribution** for the owner's own money — it credits
  `3000 Owner Capital` and is not repayable.
- Choose **Borrowing** for money the business borrowed — it credits a `2300`-series
  liability, and may carry a rate and a due date.
- Enter where the money landed (Cash at Hand or Cash at Bank), who provided it, the date
  on the slip, and the slip reference.
- **Recording posts nothing.** The Owner then opens the entry and verifies it, and *that*
  is what writes the journal.

**Worked example** — 50,000,000 as the owner's contribution into Cash at Hand:

| Account | Debit | Credit |
|---|---:|---:|
| 1010 Cash at Hand | 50,000,000 | |
| 3000 Owner Capital | | 50,000,000 |

The journal is dated the day it is **verified**, not the date on the slip. The slip date
is kept beside it as evidence. POLYTOS does not backdate postings.

### Step 4 — Cash and bank accounts
These already exist for your branch: **Cash at Hand**, **Cash at Bank**, **Cash in
Transit**. You do not create them. See them under **Finance → Ledger**
(`/finance/ledger`).

### Step 5 — Mobile Money and agency banking lines

**Agency → Partners** (`/agency/providers`).

POLYTOS already ships the partners you need, each waiting to be configured:
MTN Mobile Money, Airtel Money, Stanbic Bank Agency, UEDCL Yaka, NWSC Water, DStv, GOtv,
Lycamobile, School Fees.

> **Use these. Do not create a new partner of your own.** A partner you register yourself
> cannot be approved by the person who registered it, so with one Owner it can never go
> live. The shipped partners have no recorded registrar, so a single Owner can take them
> all the way through. This was verified end to end.

For each line, in this order — all of it is Owner/Administrator work:

1. **Record the commission terms.** The rate (e.g. 1.5% = 150 basis points) and whether
   commission is **immediate** (earned at the counter, as MTN and Airtel pay it) or
   **deferred** (accrued, then remitted later, as Stanbic pays it).
2. **Approve the terms.** You must give the reference of the signed dealer or agency
   agreement. POLYTOS does not hold the document, so the record has to say where it is.
3. **Approve the float facility** — the ceiling the partner allows you, and the facility
   letter reference. (Mobile Money lines only; a bank agency line settles in cash.)
4. **Set a ceiling on each service** — the largest single Deposit or Withdrawal the
   counter may put through. At least one service needs one, or the line will not go live.
5. **Register the agent line (the till).** The till name must be lower-case letters,
   digits, hyphens and underscores — `mtn-till-1`, not `MTN Till 1`. Add the line's phone
   number, or the bank account number for a bank agency line.
6. **Make it live.**

If you try to go live too early the system tells you exactly what is missing — *"has no
active service with an approved ceiling"*, *"has no open agent account, so there is
nothing to transact through"*.

### Step 6 — Put your counter staff on the lines
**Agency → Staffing** (`/agency/staffing`). Assign each person to each till they will
work.

Without this, a teller is refused: *"You are not assigned to MTN Main Line, so you may not
record a float movement against it. An Owner or a Manager assigns staff to an agent
account."*

### Step 7 — Buy the opening electronic float
**Agency → Float** (`/agency/float`).

- The **teller records** the purchase: the till, the amount of e-float, the cash account
  it was paid from, where it came from (provider service centre, another agent, bank or
  cash), and a reference.
- A **Manager or Owner verifies** it. That is what posts it.

**Worked example** — buying 10,000,000 of MTN float with cash:

| Account | Debit | Credit |
|---|---:|---:|
| 1320 MTN Float (mtn-till-1) | 10,000,000 | |
| 1010 Cash at Hand | | 10,000,000 |

Cash goes down, float goes up. Total assets do not change — you swapped one asset for
another.

### Step 8 — Commission accounts
Nothing to configure. The income accounts already exist and the system picks the right one
from the partner's category: `4510` Mobile Money Commission, `4520` Agency Banking
Commission, `4530` Utility, `4540` School Fees, `4550` TV, `4560` Airtime & Data,
`4570` Agency Service Fees (the customer's fee), `4590` Other.

### Step 9 — Loan products
**Settings → Loan products** (`/settings/products`). Six already exist:

| Code | Product | Amount | Term | Cadence | Guarantors | Collateral |
|---|---|---|---|---|---|---|
| QL | Quick Loans | 100,000–2,000,000 | 1 month | daily, every 2 days | 0 | no |
| SL | Salary Loans | 200,000–20,000,000 | 1–3 months | daily, every 2 or 3 days | 1 | no |
| BL | Business Loans | 300,000–20,000,000 | 1–3 months | daily, every 2 or 3 days | 2 | yes |
| IL | Individual Loans | 100,000–20,000,000 | 1–3 months | daily, every 2 or 3 days | 0 | no |
| ML | Member Loans | 100,000–20,000,000 | 1–5 months | weekly | 1 | no (members only, inactive) |

> **Monthly repayment is switched off.** The active cadences are daily, every 2 days,
> every 3 days and weekly. A loan recorded as monthly is refused at approval with
> `frequency_not_permitted`.

> **Every loan needs at least one guarantor**, whatever the product says. Business
> Settings carries a business-wide minimum of 1, and the stricter of the two applies — so
> even a Quick Loan, whose product asks for none, is refused with
> `insufficient_guarantors` until a guarantor is attached. Change this under Settings if
> you do not want it.

### Step 10 — Membership policy

**Membership → Policy** (`/membership/policies`). Owner/Administrator work throughout.

Two draft versions ship with the system, and **neither is in force**, so until you put one
in force nobody can be enrolled. The screen says so at the top: *"No membership policy is
in force."*

You can complete one of the shipped drafts, or press **New version** and write your own.
Either way the work is four steps, in this order, and the screen only offers each one when
the step before it is done.

#### 1. Configure the terms

Open the version and fill in the five sections:

| Section | What it holds |
|---|---|
| **The version** | A version number (two numbers and a dot, e.g. `3.0`) and a title. |
| **Joining and savings** | Registration fee, monthly savings minimum, qualifying months, whether those months must be consecutive, and whether savings may be withdrawn while a member loan is running. |
| **Member lending** | The member rate, whether it is charged per month or once per loan, flat or reducing balance, the borrowing limit against savings, and the three term limits. |
| **Benefits** | Medical rate and minimum admission, the condolence and bereavement amounts, whether there is a yearly medical ceiling, claims a year, how the benefit year is measured, when a member may first claim, and how many death confirmations are needed. |
| **Profit sharing and meetings** | How the year-end share is calculated, and the meeting absence fine. |

**Every question offers "Not decided yet", and that is a real answer with real
consequences.** Leaving one blank is recorded as undecided, and the parts of the programme
that depend on it stay closed.

> **"No" and "0" are decisions. Blank is not.**
> Choosing *No separate yearly ceiling* decides the question and opens benefits. Entering
> `0` for the condolence benefit decides that the business pays none, and opens benefits
> just the same. Leaving either **empty** leaves the question open and keeps benefits
> closed. The system keeps those apart deliberately — it will not guess a figure on your
> behalf.

Press **Save the draft** as often as you like. A draft binds nobody and posts nothing.

#### 2. Record when it takes effect

Under **When it takes effect**, enter the date (today or later) and the minute or
resolution that authorised it. This has to be done **before** approval, because approval
freezes the date along with everything else. If you try to approve first the screen tells
you so.

> **No two versions may share an effective date** once they have left draft. If you pick a
> date that a version already in force or already replaced is using, the screen refuses the
> approval and says which version holds it — so change the date and try again. It refuses
> at that point on purpose: after approval the date cannot be changed, and a version
> approved onto a taken date could never be put in force at all.

#### 3. Review, then approve

Under **Review and approval** the screen lists all five parts of the programme and, for
each one, whether it **will be open** or **will be closed** once this version is in force —
and for anything closed, exactly which unanswered question is closing it.

> **Approval cannot be undone.** Once approved, no figure on the version can be changed.
> Changing the terms later means publishing a new version and moving every member across.

If anything is still undecided, the **Approve** button stays disabled until you tick a box
confirming you have read what you are closing. That is the only thing standing between you
and a version with benefits switched off for good, so read the list rather than the box.

If everything is decided, no box appears and you can approve straight away.

Enter the authorising minute, then press **Approve version N**.

#### 4. Put it in force

Press **Put version N in force**. The card changes to **In force** and names the date
members can be enrolled from. Enrolment opens, along with whichever other parts the review
showed as open.

The same happens when you approve: the approval card is replaced by the next step rather
than showing a message you have to dismiss. If the card has changed, the act succeeded.

Only one version is in force at a time. If one already is, this button is replaced by a
note sending you to **policy transition management**, because replacing the version in
force carries every existing member across to the new terms and is a different operation.

#### If you only want enrolment and savings for now

That is a legitimate choice, and the system supports it: answer the joining and savings
questions, leave the benefit and lending questions blank, approve with the acknowledgement
and put it in force. Enrolment and savings will work. When the business has decided the
rest, publish a **new version** with the full answers and transition members to it —
you cannot switch them on in the version you already approved.

---

## 4. Running the business

### Register a client
**Clients** (`/clients`) → **Add client**.

**A Manager or Owner does this** — a Secretary/Treasurer can view and update clients but
not create them, and will be refused.

Name, sex, date of birth, phone, occupation, village/area, district. Add the national ID
(NIN) as well — a loan will not be approved without one for the client and each guarantor.

The client gets a number automatically: **CL26001**.

### Register a guarantor
**Guarantors** (`/guarantors/register`). Manager or Owner.

Name, sex, date of birth, phone, occupation, location, district — **and the NIN**. A
guarantor missing a phone, occupation, location or ID is refused at approval with
`guarantor_incomplete`.

### Apply for a loan
**Loans** (`/loans`) → **New loan**. Counter staff may do this.

Pick the client and the product, the amount, the term, and a cadence the product allows.

Then open the application and **attach the guarantor** — Manager or Owner, and **while the
loan is still a draft**. Once submitted it is refused: *"Guarantors cannot be changed on a
pending_approval loan. They are part of the application."*

Taking the guarantor's consent needs all of: the signed undertaking, the guarantor's
signature name, **and a witness name**. A partial consent is refused by the database.

Before submitting, the screen lists anything outstanding. The codes you will meet:

| Code | What to do |
|---|---|
| `insufficient_guarantors` | Attach a guarantor (at least one, always). |
| `guarantor_consent_missing` | Take the consent — signature **and** witness. |
| `guarantor_incomplete` | Fill in the guarantor's phone, occupation, location, ID. |
| `frequency_not_permitted` | Use daily, every 2 days, every 3 days or weekly. Not monthly. |
| `term_requires_higher_amount` | A loan over one month needs at least 200,000. |
| `guarantor_ineligible` | The guarantor is suspended, blacklisted or archived. |

### Approve a loan
**Manager or Owner.** The person who recorded the application **may** approve it — loans
are not maker-checker.

Approval is what builds the repayment schedule and freezes the terms.

**Worked example** — Quick Loan of 1,000,000 for 1 month at 15% a month:
schedule of 1 instalment, **1,150,000** due (1,000,000 principal + 150,000 interest).

### Disburse a loan
**Owner only.** Nobody else holds `loans:disburse`.

Choose the account the money leaves. **The account must actually hold the money** — a
payout from an account without the funds available is refused. That is why capital comes
first.

| Account | Debit | Credit |
|---|---:|---:|
| 1200 Loans Receivable | 1,000,000 | |
| 1010 Cash at Hand | | 1,000,000 |

### Collect a repayment
**Payments** (`/payments`) → **Record payment**. Counter staff.

Find the loan, enter the amount, choose the method.

> For a **cash** payment leave the reference empty: *"A cash payment has no network
> reference. Its payment number is its reference."* A reference is for Mobile Money or
> bank transfers.

**Worked example** — 400,000 cash against the loan above:

| Account | Debit | Credit |
|---|---:|---:|
| 1010 Cash at Hand | 400,000 | |
| 1200 Loans Receivable | | 345,000 |
| 4100 Interest Income | | 55,000 |

The system splits the payment itself — interest first, then principal. Outstanding falls
from 1,150,000 to **750,000**.

### Mobile Money deposits and withdrawals
**Agency → Record** (`/agency/record`). Counter staff, on a till they are assigned to.

Three steps: the teller **records** it, the teller **submits** it for verification, and a
**Manager or Owner verifies** it. Only the verification posts to the ledger. A transaction
sits as a draft until submitted — it will not appear for verification before then.

Enter the service, the amount, the customer's phone number and name, the partner's
reference, and the customer's fee.

**Worked example** — MTN deposit of 500,000 with a 2,000 customer fee, commission 1.5%:

| Account | Debit | Credit |
|---|---:|---:|
| 1010 Cash at Hand | 502,000 | |
| 1320 MTN Float | 7,500 | |
| 1320 MTN Float | | 500,000 |
| 4510 Mobile Money Commission | | 7,500 |
| 4570 Agency Service Fees | | 2,000 |

The customer hands over cash, so **cash goes up and float goes down**. The commission is
earned into the float — which is where MTN actually pays it.

A **withdrawal** is the mirror image: the customer takes cash, so **cash goes down and
float goes up**, and commission is again earned into the float.

### Agency banking
Same three steps as Mobile Money, on the Stanbic line.

A bank agency line uses **cash payable**, not float: the customer's money becomes a
liability you owe the bank (`2220 Bank Agency Payable`) until you hand it over.

Settle it under **Agency → Payables** (`/agency/payables`) when you take the cash to the
bank. Because Stanbic's commission is **deferred**, it accrues and is cleared when the
bank remits — record that under **Agency → Commission** (`/agency/commission`).

### Float transfers and top-ups
**Agency → Float** (`/agency/float`) to buy more. **Agency → Transfers**
(`/agency/transfers`) to move float between tills. Both are recorded by one person and
verified by another.

### Expenses
**Finance → Expenses** (`/finance/expenses`) → **New expense**.

Expense account, the account it is paid from, amount, date, description, payee.

Small expenses post immediately. Larger ones wait for approval — and **cannot be approved
by whoever recorded them**: *"An expense cannot be approved by the person who recorded
it."*

| Account | Debit | Credit |
|---|---:|---:|
| 5010 Rent | 200,000 | |
| 1010 Cash at Hand | | 200,000 |

### Other income
**Finance → Income** (`/finance/income`) → **New income**.

Use `4900 Other Income` or a fee account. You cannot post by hand into
`4100 Interest Income`: *"Interest Income is posted by the lending functions from payment
allocations. Record a fee against a fee account instead."* That guard is what keeps your
interest figure true.

### Banking the day's cash
**Finance → Deposits** (`/finance/deposits`).

Counter staff **record** the deposit — from which cash account, to which bank account, how
much. A **Manager or Owner verifies** it against the bank statement, entering the bank's
reference and value date.

It posts in two stages, which is why **Cash in Transit** exists: the money leaves the till
when recorded, and lands in the bank when the statement confirms it. Cash that is on its
way is neither in the till nor in the bank, and the books say so.

### Reconciliation
- **Cash count** — **Finance → Reconciliation** (`/finance/reconciliation`). Enter what
  you physically counted. If it matches the book the reconciliation is simply *balanced*
  and needs no approval: *"Reconciliation RC2600001 is balanced, so there is nothing to
  approve."* Only a **difference** needs a second person, and *"the person who recorded
  this count cannot approve it."*
- **Float count** — **Agency → Float count** (`/agency/reconciliation/float`). Enter the
  balance from the partner's portal or statement. Manager or Owner submits; the Owner
  approves.
- **Agency cash count** — **Agency → Cash count** (`/agency/reconciliation/cash`).

### Membership
**Membership** (`/membership`) → **Enrol member** (`/membership/enrol`). Manager or Owner.

Requires an active policy (§3 Step 10). Choose the client, the fee payment method, the
consent method and the signature name. For consent **witnessed in branch** you must name
a witness who is a member of staff.

Enrolment takes the registration fee, opens a savings account and issues a membership
number — **MB260001** — in one step.

| Account | Debit | Credit |
|---|---:|---:|
| 1010 Cash at Hand | 5,000 | |
| 4340 Membership Registration Fees | | 5,000 |

### Membership benefits
**Benefits** (`/benefits`). A claim is opened, then assessed, then approved, then paid —
four separate acts.

- A claim **cannot be approved by whoever assessed it**.
- Approval agrees the assessed figure exactly; there is nothing to adjust at approval.
- Approval is **Owner-only**.

Benefits need the benefit figures set on the active policy. If they were left blank at
approval they cannot be switched on for that version (§3 Step 10).

### General Ledger, Trial Balance and reports
- **Finance → Ledger** (`/finance/ledger`) — every account and its movements.
- **Finance → Trial Balance** (`/finance/trial-balance`) — debits and credits per account.
  They must be equal. In the verification run: **74,080,500 on each side.**
- **Reports** (`/reports`) — arrears, aging, grace, penalties, recovery, clients, loans,
  guarantors, collections.
- **Audit** (`/audit`) — who did what, and when.

---

## 5. Who must approve what

| Action | Recorded by | Confirmed by | Different person? |
|---|---|---|---|
| Capital | Manager / Owner | **Owner** | **Yes — required** |
| Partner terms, float facility, go-live | Owner | Owner | Yes, for a partner you registered |
| Float purchase / sale / transfer | Counter, Manager, Owner | Manager / Owner | **Yes — required** |
| Mobile Money / agency transaction | Counter staff | Manager / Owner | **Yes — required** |
| Bank deposit | Counter staff | Manager / Owner | **Yes — required** |
| Expense (above the threshold) | Any | Manager / Owner | **Yes — required** |
| Cash count with a difference | Counter staff | Manager / Owner | **Yes — required** |
| Loan approval | Counter, Manager, Owner | Manager / Owner | No |
| Loan disbursement | — | **Owner only** | — |
| Benefit claim | Counter staff | assess → **Owner** approves | **Yes — required** |
| Reversals | — | **Owner only** | Yes |
| Membership policy: configure, approve, put in force | — | **Owner only** | No |

---

## 6. Errors you are most likely to meet

| Message | Why | What to do |
|---|---|---|
| *"You recorded … so you cannot verify it"* | Same person on both sides. | Have the other person confirm it. |
| *"This requires the capital:verify capability"* | Managers cannot verify capital. | The Owner verifies. |
| *"You are not assigned to … so you may not record a float movement"* | Staff not on that till. | Assign them under Agency → Staffing. |
| *"Choose the branch this transaction is being recorded at"* | Staff member has no branch. | Set their branch under Users. |
| *"Only a transaction awaiting verification can be verified; this one is draft"* | Not submitted yet. | The teller submits it first. |
| *"A cash payment has no network reference"* | Reference filled in for cash. | Leave it empty. |
| *"This loan cannot be approved: insufficient_guarantors"* | No guarantor attached. | Attach one while the loan is a draft. |
| *"Guarantors cannot be changed on a pending_approval loan"* | Loan already submitted. | Reject it back to draft, or record a fresh application. |
| *"No membership policy version is in force"* | No policy put in force. | Complete, approve and put one in force (§3 Step 10). |
| The **Approve** button will not press | Decisions are still undecided. | Either complete them, or tick the box confirming what you are closing. |
| *"Record the effective date first"* | Approving before dating. | Record the effective date, then approve. |
| *"Another version is already in force"* | One version is in force already. | Use policy transition management to replace it. |
| *"Version 3.0 already exists"* | Version numbers are unique. | Choose a number not in use. |
| *"Version X already takes effect on …"* | Two versions cannot share an effective date. | Change this version's date, then approve. |
| *"Policy version N has been approved. Publish a new version…"* | Editing after approval. | Approval is final. Publish a new version. |
| *"Interest Income is posted by the lending functions"* | Hand-posting into 4100. | Use a fee account or 4900. |
| *"A till name is lower-case letters, digits, hyphens and underscores"* | `MTN Till 1`. | Use `mtn-till-1`. |
| *"… has no active service with an approved ceiling"* | No service ceiling set. | Set a ceiling, then go live. |
| *"… has no open agent account"* | No till registered. | Register the agent line, then go live. |

---

## 7. The short version, in order

1. Company settings.
2. **Second staff account** — a Manager at minimum.
3. Capital: **Manager records, Owner verifies.**
4. Mobile Money and agency lines: use the **shipped** partners. Terms → approve → float
   facility → service ceilings → till → go live.
5. Assign counter staff to the tills.
6. Buy opening float: teller records, Owner verifies.
7. Check the loan products, and decide on the guarantor minimum and the cadences.
8. Membership policy: configure the terms, record the effective date, review what will
   be open and what closed, approve, then put it in force.
9. Register clients and guarantors — with national IDs.
10. Trade: loans, repayments, Mobile Money, agency banking, expenses, income.
11. End of day: count cash, count float, bank the takings, reconcile.
12. Check the Trial Balance balances.

---

## 8. What was verified for this guide

A full business cycle on an empty database, with the ledger checked after every step:

capital 50,000,000 · MTN and Airtel live · float purchase 10,000,000 · client CL26001 ·
guarantor with consent · Quick Loan LN260001 approved, disbursed and part-repaid ·
MTN deposit and withdrawal · Stanbic agency banking deposit, payable settlement and
commission settlement · rent expense · other income · bank deposit 5,000,000 recorded and
cleared · membership MB260001 enrolled with savings account · cash and float
reconciliations.

**Twelve kinds of journal entry were exercised. The trial balance balanced at every
step**, finishing at 74,080,500 on each side, and the books satisfied
Assets = Equity + Income − Expenses exactly (49,936,500 = 50,000,000 + 136,500 − 200,000).

The full database suite — 18 projects — passed with no failures.

The membership policy screens were then added and verified in a real browser, on desktop
and on a phone: drafting a version, configuring it, recording its timing, being refused
approval while decisions were open, acknowledging and approving, the figures freezing
afterwards, and the guard that sends you to transition management when a version is
already in force. A Secretary/Treasurer was confirmed able to read the terms and unable to
reach the screens that change them.

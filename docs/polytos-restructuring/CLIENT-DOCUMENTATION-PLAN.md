# POLYTOS — Client Documentation and Staff Training Plan

**Structure only.** Prepared 6 December 2026 on `polytos-integration` (Track A `23e084d` +
Track B `e12e811`), under §10 of the preliminary integration authorization.

**Nothing here is written yet, and nothing here is a screenshot.** §10's instruction is
explicit: *"Do not finalize screenshots or describe unfinished Phase 7 interfaces as
complete."* This document is the outline, the role-by-role workflow list, and the
screenshot register — what has to be captured, from which screen, as which role, and which
captures must wait.

---

## 1. Why the structure comes before the writing

A manual written against a screen that is about to change is a manual that has to be written
twice. Three things on the integrated build are still moving:

| Still moving | What it affects |
| --- | --- |
| **Phase 7 (F17)** — payment methods are still hardcoded to MTN and Airtel | Every screen that takes money: repayments, membership fees, savings deposits, benefit payments, agency transactions. A manual that lists two mobile networks will be wrong the week F17 lands |
| **Phase 9** — the usability audit is running now | Labels, empty states, table layouts and the wording of refusals. `PHASE-9-AUDIT.md` |
| ~~**Phase 6's approval**~~ | **Settled. Phase 6 is accepted** (client order, 7 December 2026). The Agency rail's shape will not change for approval reasons; only Phase 7's own interfaces still move |

So the sequence is: structure now (this document), prose once Phase 9's corrections are in,
screenshots last, and the agency and payment chapters last of all.

---

## 2. What is produced

| Deliverable | Audience | Form |
| --- | --- | --- |
| **D1. Owner/Administrator manual** | the business owner | Document, printable |
| **D2. Manager manual** | branch and operations managers | Document, printable |
| **D3. Secretary/Treasurer manual** | the counter | Document, printable, and a one-page quick card |
| **D4. Customer guide** | ordinary clients | One double-sided page, plain language, no system vocabulary |
| **D5. Member guide** | registered members | The customer guide plus the membership sections |
| **D6. Opening-a-business runbook** | whoever installs it | Ordered checklist, for one use per installation |
| **D7. Training pack** | the trainer | Slides, exercises against a demonstration database, and an assessment |

D1–D3 are reference manuals: a person looks something up in them. D4 and D5 are read once.
D6 is used once and then never again, which is exactly why it must be right. D7 is delivered
with a demonstration database, never against the live one.

---

## 3. D6 — Opening a business

Ordered, because the order is forced by the product and getting it wrong wastes a day. This
mirrors Stage 1 to Stage 5 of `FINAL-OPERATIONAL-TEST-PLAN.md` §7, which is deliberate: the
runbook and the acceptance test should describe the same sequence.

| § | Step | Role | Note for the writer |
| --- | --- | --- | --- |
| 6.1 | Apply the migrations to an empty database | installer | 251 migrations. Not a business step; keep it in an appendix |
| 6.2 | Run the Owner bootstrap, once | installer | It refuses a second run, by design. Say so |
| 6.3 | First sign-in and the forced password change | Owner | The temporary password is never to be written down in the manual |
| 6.4 | Company settings: trading name, address, contact | Owner | The trading name then appears in the shell |
| 6.5 | Finance settings and the branch's cash and bank accounts | Owner | — |
| 6.6 | Create the Manager and the Secretary/Treasurer | Owner | Each owes a password change on first sign-in |
| 6.7 | Open the books: capital, evidence, and a second person to verify | Owner + one other | **Two different people are required.** This is not a setting that can be turned off |
| 6.8 | Membership Settings, all five sections | Owner | Five decisions ship undecided and have no default. The manual must not supply one |
| 6.9 | **The monthly repayment convention** | Owner | **Write-once.** The manual must say so in bold, with both worked examples, before the reader clicks |
| 6.10 | Agency: a category, a provider, approval, an agent account, a line, float | Owner + Manager | Registration and approval are deliberately different people |
| 6.11 | What to check before taking a real customer | Owner | A short list: trial balance at zero, membership available, one test client registered and then removed |

**6.9 is the one irreversible step in the whole runbook.** It gets its own page.

---

## 4. D1 — Owner/Administrator workflows

| # | Workflow | Chapter |
| --- | --- | --- |
| O-01 | Sign in, change a password, recover from a lockout | Getting started |
| O-02 | Configure the company, finance settings and the branch | Setting up |
| O-03 | Create, suspend and restore a member of staff | Your people |
| O-04 | Read the audit trail, and what it does and does not record | Your people |
| O-05 | Record owner's equity and borrowed capital | The books |
| O-06 | Verify what somebody else recorded — and why you cannot verify your own | The books |
| O-07 | Read the capital register, and who recorded and verified each entry | The books |
| O-08 | Configure the membership programme, section by section | Membership |
| O-09 | Change a membership rule, and read what it means for existing members **before** saving | Membership |
| O-10 | Read the policy register as history | Membership |
| O-11 | Disburse an approved loan, and why you cannot approve and disburse the same one | Lending |
| O-12 | Reverse a posted transaction | Lending |
| O-13 | Register a provider category, a provider, and approve it | Agency |
| O-14 | Revise a provider's commission terms, and read the revision history | Agency |
| O-15 | Place float and set a low-balance threshold | Agency |
| O-16 | Recognise commission, correct an exception, run a settlement | Agency |
| O-17 | Trial balance, general ledger, and what to do when they disagree | Reports |
| O-18 | The collection report, the overdue report and the loan book | Reports |
| O-19 | Reconciliation, and the second person it needs | Reports |
| O-20 | What the Owner alone can do, as one page | Reference |

## 5. D2 — Manager workflows

| # | Workflow | Chapter |
| --- | --- | --- |
| M-01 | Sign in and the password rules | Getting started |
| M-02 | Approve or reject a submitted loan, and the reason the rejection must carry | Lending |
| M-03 | The sixteen reasons an approval is refused, and what to do about each | Lending |
| M-04 | Approve a savings withdrawal | Savings |
| M-05 | Assess a benefit claim under the terms it was made under | Benefits |
| M-06 | Verify a capital contribution somebody else recorded | The books |
| M-07 | Register an agency provider — and why approval is not yours | Agency |
| M-08 | Verify a float trade or a cash banking | Agency |
| M-09 | Second-person reconciliation | Reports |
| M-10 | What a Manager cannot do, and who to ask | Reference |

## 6. D3 — Secretary/Treasurer workflows

The counter's manual. The largest of the three, because the counter does the most.

| # | Workflow | Chapter |
| --- | --- | --- |
| S-01 | Sign in, change a password | Getting started |
| S-02 | Register a client, with and without an online account | Customers |
| S-03 | Find and correct a client's record | Customers |
| S-04 | Create, finish, reset or suspend a customer's online account | Customers |
| S-05 | Upload a supporting document, and which file types are refused | Customers |
| S-06 | Register a guarantor and attach them | Lending |
| S-07 | Prepare, resume, submit and abandon a loan application | Lending |
| S-08 | The seven things you can do on an application, and when each is available | Lending |
| S-09 | Record a repayment and give a receipt | Lending |
| S-10 | Enrol a member: the fee, the receipt, the witness, the savings account | Membership |
| S-11 | Issue a membership card and read a membership number | Membership |
| S-12 | Prepare a member loan application | Membership |
| S-13 | Record a savings deposit; take a withdrawal request | Savings |
| S-14 | Open a benefit claim and attach its documents | Benefits |
| S-15 | Record an Agent Banking transaction | Agency |
| S-16 | Record a Mobile Money transaction and read a masked line number | Agency |
| S-17 | Take a utility or bill payment | Agency |
| S-18 | Bank the till's cash | Agency |
| S-19 | Issue a statement | Reports |
| S-20 | What the counter cannot do, and who to ask | Reference |
| S-21 | **Quick card:** the eight things done most often, one line each | Card |

## 7. D4 and D5 — Customer and member guides

Plain language, no system vocabulary, one page each side. The test of these two documents is
that nobody needs to be trained to read them.

| # | Topic | Guide |
| --- | --- | --- |
| C-01 | Signing in the first time, and changing the temporary password | both |
| C-02 | What your account shows you | both |
| C-03 | Your loans, your schedule and what you owe | both |
| C-04 | Your payment history and your receipts | both |
| C-05 | Getting a statement | both |
| C-06 | Your notifications, and what they mean | both |
| C-07 | Forgetting your password — and why you come to the counter for it | both |
| R-01 | Your membership, and what it entitles you to | member only |
| R-02 | Your savings and your transaction history | member only |
| R-03 | Borrowing against your savings | member only |
| R-04 | Claiming a benefit, and what the business needs from you | member only |
| R-05 | Your obligations, stated plainly | member only |

## 8. D7 — Training pack

| Session | For | Covers | Length |
| --- | --- | --- | --- |
| T1 | all staff | What the system is for; the five roles; why two people are needed for money | 45 min |
| T2 | the counter | S-02 to S-13, hands-on, on a demonstration database | 3 h |
| T3 | the counter | S-14 to S-19, hands-on | 2 h |
| T4 | Managers | M-02 to M-09, including the sixteen refusal reasons | 2 h |
| T5 | the Owner | O-02 to O-10 and O-17 to O-19 | 3 h |
| T6 | the Owner | Agency: O-13 to O-16 | 2 h |
| T7 | all staff | Mistakes: what can be reversed, what cannot, and who to call | 1 h |
| T8 | all staff | Assessment against T1–T7 | 1 h |

**Rule for the trainer, to be printed on the pack's cover:** training is run on a
demonstration database. Never on the live one, and never with a real customer's details.

---

## 9. The screenshot register

Every capture needed, with the role it must be taken as and the state the screen must be in.
Captures marked **HOLD** must not be taken until the phase named has landed, because the screen
will change.

**39 are taken.** They are in [`../evidence/manuals/`](evidence/manuals/), named `K-xx`, taken
on 7 December 2026 from the running integrated application on an isolated installation
(database `lending_int_e2e`) with synthetic data, at 1440×900 and — for the two phone
captures — 390×844, all at a device scale of 2. Every one returned HTTP 200 and was taken after
Phase 9's corrections were in, so none of them photographs a defect.

The capture is read-only: it signs in, opens screens and photographs them. **It records no
payment, posts no journal entry and changes no setting.** The two refusal screens it captures
are refusals, which by definition write nothing.

Seven of the register's entries were **not** captured this way, and three could not be:

| # | Why not |
| --- | --- |
| K-02, K-05, K-11, K-12, K-14, K-15, K-17, K-21, K-22 | Already captured, on this same integrated application, by the `opening-business` project. They are in `../evidence/opening-business/` and need no second photograph |
| K-13 | The monthly convention with both worked examples: `../evidence/phase-8/p8-16-monthly-conventions-side-by-side--fresh-install.png`. It can only be photographed on an installation that has not answered the question |
| K-10 | The refusal when you try to verify your own capital entry. The seeded installation has **one** Owner, so the screen shows the earlier warning — *"Nobody could verify this entry yet"* — rather than the refusal itself. Needs a second Owner, which the Phase 10 run creates at Stage 2 |
| K-19, K-20 | Document upload, accepted and refused: `../evidence/document-storage/`, taken against **real object storage**, which the ordinary stack does not have |
| K-26 | An approval refused with its reason: needs an application in a state the seeded book does not hold. Phase 10 Stage 8 creates it |

### 9.1 The register

| # | Screen | As | State required | For |
| --- | --- | --- | --- | --- |
| K-01 | Sign-in | — | empty | all |
| K-02 | Forced password change | Owner | first sign-in | D6, D1 |
| K-03 | Dashboard | Owner | a working book | D1 |
| K-04 | Dashboard | Secretary | a working book | D3 |
| K-05 | Company settings | Owner | saved | D6 |
| K-06 | Staff directory | Owner | three staff | D1 |
| K-07 | New staff form | Owner | empty | D1 |
| K-08 | Capital registration | Owner | empty | D6, D1 |
| K-09 | Capital register awaiting a verifier | Manager | one unverified entry | D1, D2 |
| K-10 | The refusal when you try to verify your own entry | Owner | — | D1 |
| K-11 | Membership Settings, general section | Owner | fresh install, nothing decided | D6, D1 |
| K-12 | Membership Settings, the five required decisions | Owner | "Not chosen yet" visible | D6, D1 |
| K-13 | **The monthly convention, both worked examples** | Owner | unanswered | **D6 §6.9** |
| K-14 | The refusal when the convention is answered twice | Owner | already answered | D6 |
| K-15 | Readiness panel: membership available | Owner | all decided | D6 |
| K-16 | Client registration | Secretary | empty | D3 |
| K-17 | Client registration with the online-account block | Secretary | filled | D3 |
| K-18 | Client record, online account panel | Secretary | login exists | D3 |
| K-19 | Document upload, success | Secretary | one document filed | D3 |
| K-20 | Document upload, refused file type | Secretary | refusal shown | D3 |
| K-21 | Membership enrolment | Secretary | empty | D3 |
| K-22 | Fee receipt | Secretary | issued | D3 |
| K-23 | Loan application, draft, all seven actions | Secretary | draft | D3 |
| K-24 | Loan application, submitted, the fourteen facts | Secretary | submitted | D3 |
| K-25 | Approval screen | Manager | one pending | D2 |
| K-26 | Approval refused, with the reason | Manager | a blocked application | D2 |
| K-27 | Disbursement | Owner | one approved | D1 |
| K-28 | Repayment and its receipt | Secretary | a live loan | D3 |
| K-29 | Member loan, the ceiling from savings | Secretary | a member with savings | D3 |
| K-30 | Savings deposit | Secretary | — | D3 |
| K-31 | Withdrawal request | Secretary | — | D3 |
| K-32 | Benefit claim, opened | Secretary | — | D3 |
| K-33 | Benefit claim, assessed | Manager | one open | D2 |
| K-34 | Trial balance | Owner | a book with activity | D1 |
| K-35 | General ledger | Owner | several source types | D1 |
| K-36 | Collection report | Manager | — | D2 |
| K-37 | Overdue report | Manager | one overdue | D2 |
| K-38 | Statement | Secretary | — | D3 |
| K-39 | Portal: my account | customer | a live loan | D4 |
| K-40 | Portal: my loans and schedule | customer | — | D4 |
| K-41 | Portal: my payments and receipts | customer | — | D4 |
| K-42 | Portal: my notifications | customer | one overdue | D4 |
| K-43 | Portal: my membership | member | enrolled | D5 |
| K-44 | Portal: my savings | member | deposits recorded | D5 |
| K-45 | Portal on a phone, navigation open | customer | — | D4, D5 |
| K-46 | Counter rail on a phone | Secretary | — | D3 |

### 9.2 TAKEN — Agency

**All seventeen are captured**, 7 December 2026, by `scripts/capture-manual-screens.mjs`
against the integrated application on an isolated seeded installation (`lending_p9_e2e`), at
1440×900 and a device scale of 2, after Phase 9's corrections. They are in
[`../evidence/manuals/`](evidence/manuals/). The four counter screens are also at 820×1180 and
390×844 per §9.4's rule 4, so seventeen numbers are twenty-five files.

Two of the numbers describe screens that no longer exist separately. K-71/K-72 and K-73/K-74
were written when registering a category and registering a provider were screens of their own;
F16 and §6.1 made each the register screen's own section. K-74 keeps its own figure because it
is taken as a **Manager**, who is offered different controls, which is the difference D2
documents. K-72 would otherwise have been K-71 again under another name, so it photographs the
*"Register a category"* card alone — a departure from rule 3 taken for the reason rule 3 exists.
**The client may prefer to collapse K-71 and K-72 into one number**; that is a decision about
the manual, not about the software.

> **Renumbered 7 December 2026, because these numbers had been taken.** This list was written
> as K-47 to K-61 while K-47 to K-53 were *already delivered* and committed —
> `K-47-audit-trail.png`, `K-48-withdrawal-queue.png`, `K-49-membership-register.png`,
> `K-50-no-access-refusal.png`, `K-51-portal-statements.png`, `K-52-portal-my-profile.png`,
> `K-53-portal-my-benefits.png`. Whoever captured the held screens next would have overwritten
> seven approved screenshots, and the manuals referencing them would have silently started
> showing the wrong picture. The held captures are therefore **K-70 to K-84**, which is clear
> of everything delivered.

| # | Screen | As | Held because |
| --- | --- | --- | --- |
| K-70 | Agency rail, two modules | Owner | **Phase 6 is accepted**; held now only until Phase 7's final interfaces land |
| K-71 | Provider category register | Owner | the same |
| K-72 | Register a category | Owner | the same |
| K-73 | Provider register | Owner | the same |
| K-74 | Register a provider | Manager | the same |
| K-75 | Provider approval | Owner | the same |
| K-76 | Agent account detail with float | Owner | the same |
| K-77 | Agent Banking: record a transaction | Secretary | the same |
| K-78 | Mobile Money: record a transaction | Secretary | the same |
| K-79 | Mobile Money: register a line | Owner | the same |
| K-80 | Float trade | Secretary | the same |
| K-81 | Cash banking | Secretary | the same |
| K-82 | Commission daily run | Owner | the same |
| K-83 | Settlement | Owner | the same |
| K-84 | Agency reports, scoped | Owner | the same |
| **K-85** | **Payment method register** (`Settings → Payment methods`) | Owner | **Added 7 December 2026 at integration.** F17 made the payment methods and cash account kinds a register with a screen of its own. This list was written before that screen existed, so the held range is **K-70 to K-86**, not K-70 to K-84. Referenced by D1 §10 |
| **K-86** | **Float reconciliation** | Manager | **Added at integration**, for the same reason. Referenced by D2 §7 |

### 9.3 TAKEN — the payment-method screens, released by F17

**F17 has landed, so the hold is lifted, and all five are captured.** This was recorded below as
*"the largest single reason the manuals cannot be finished today"*. It is no longer a reason.

Three corrections the capture produced, each worth keeping:

1. **K-28 was pointed at the wrong screen.** "Repayment and its receipt" is not `/loans/<id>` —
   that page carries no payment method and no repayment form. A repayment is recorded at
   `/payments/new`, which is the screen that reads the channel register, and `?loanId=` prefills
   it against a live loan. Capturing the loan page would have put a screen with no method list
   into the manual as the figure for a repayment.
2. **K-31's hold was over-broad.** A withdrawal *request* names no payment method at all — the
   form has no such field, and the method is chosen later, when the request is paid. It was
   never affected by the hardcoded list.
3. **K-22 was listed twice, inconsistently.** §9's exceptions table says K-21 and K-22 were
   already captured by the `opening-business` project; this section says K-22 is held until F17.
   Both cannot be true, and no `K-22` file existed. It is now captured here, as the membership
   fee receipt, which is where F17's register names the method.

| # | Screen | Held because |
| --- | --- | --- |
| K-28, K-30, K-31 | Repayment, deposit, withdrawal | the method list is hardcoded to MTN and Airtel today; F17 replaces it. A manual printed now would name two networks the business may not use |
| K-22 | Fee receipt | the same |
| K-33 | Benefit payment | the same |
| K-77, K-78 | Agency transactions | the same |

**This is the largest single reason the manuals cannot be finished today**, and it is worth
saying plainly to the client: eight of the most-used screens in the counter's manual show a
payment-method list that Phase 7 is about to change.

### 9.4 Rules for every capture

1. **A demonstration database only.** No real customer's name, telephone number, photograph or
   figure appears in any screenshot. The harness's `+25677210xxxx` range exists for this.
2. **No credential, ever** — not a temporary password, not a token, not a session cookie in a
   visible devtools panel.
3. **Full page**, at a stated viewport, and the viewport named in the caption.
4. **Three viewports** for anything in D3 and D4: desktop, tablet, phone. The counter works on
   all three.
5. **Re-capture after Phase 9**, not before. A screenshot of a defect is a defect in the manual.

---

## 10. What this plan does not claim

- That the manuals are finished. **Six first drafts exist** — [`manuals/`](manuals/) — covering
  the twelve subjects §9 of the acceptance order names. They are drafts, not approved, and the
  Agency chapters are missing for the reason §9.2 gives.
- That every screenshot has been taken. **39 are**, and §9 says which of the rest are not and
  why.
- That the Agency chapters can be written. **Phase 6 is accepted** — that half of the reason is
  gone — but Phase 7 is still in progress, and §9.2 and §9.3 hold for that reason alone, not
  for lack of effort.
- That the five pending business decisions are settled. Q7 (members accepting changed terms),
  Q8 (a customer's photograph) and Q9 (portfolio import) each change a chapter. The portfolio
  import in particular has no chapter at all, because the capability does not exist.

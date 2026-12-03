# POLYTOS — Acceptance Test Matrix

Every business workflow that must pass before the system is accepted.

**Last updated** 3 December 2026 · **Branch** `ccr-0c30cbdc-1gvsu9`

## Columns

| Column | Meaning |
| --- | --- |
| **Role** | The account the workflow is performed as. |
| **Workflow** | The business operation, as a person would describe it. |
| **Expected outcome** | What must happen. |
| **Actual outcome** | What did happen, on the last run. `—` means not yet exercised. |
| **Test reference** | The spec file and test name, or the evidence file. |
| **Status** | Not started · In progress · Blocked · Implemented, not verified · Verified · Approved |

## Rules this matrix enforces

1. **A workflow is only Verified by a real browser submission** against the production
   Next.js build, real authentication and the real database authorization layer. A passing
   unit or database test is never sufficient — that is the lesson of Phase 1.
2. **Negative workflows count.** A control that cannot be proven to refuse is not a control.
3. **No fixture shortcuts.** The database is seeded from migrations, not from a fixture that
   pre-approves the policy or pre-activates a provider.
4. **No service-role credentials.** Staff authorization is exercised as staff.

---

## The test environment

| Component | What is used |
| --- | --- |
| Database | PostgreSQL 16, created empty, all migrations applied from zero |
| API | PostgREST 12.2.3 — the same server Supabase runs |
| Auth | The repository's own GoTrue-compatible shim (the only substitution) |
| Application | The production Next.js build, **not** the dev server |
| Browser | Chromium via Playwright, signed in as real Owner, Manager and Secretary accounts |
| Harness | `tests/e2e/harness/stack.sh up` |

Production (`lbmgfummtfqivjrjdcbx`) is never contacted. The old testing database is never
accessed.

---

## 1. Phase 2 — mandatory acceptance scenarios

The fifteen scenarios the client requires for Phase 2, verbatim from the authorization of
3 December 2026.

| # | Role | Workflow | Expected outcome | Actual outcome | Test reference | Status |
| --- | --- | --- | --- | --- | --- | --- |
| P2-01 | Secretary | Registers a client | Client created, client number minted, visible in the register | — | — | **Not started** |
| P2-02 | Secretary | Edits permitted customer information | Change persists; forbidden fields unavailable | — | — | **Not started** |
| P2-03 | Secretary | Registers a guarantor | Guarantor created with consent and identity verification intact | — | — | **Not started** |
| P2-04 | Secretary | Enrols an eligible member | Membership number and savings account created correctly | — | — | **Not started** |
| P2-05 | Secretary | Records applicable membership fees | Fee recorded and posted correctly | — | — | **Not started** |
| P2-06 | Secretary | Records an authorized savings deposit | Deposit recorded; balance moves | — | — | **Not started** |
| P2-07 | Secretary | Accesses permitted loan preparation workflows | Draft created, edited, resumed, submitted | — | — | **Not started** |
| P2-08 | Secretary | **Cannot** approve restricted financial transactions | Refused at the data layer, with an explanation | — | — | **Not started** |
| P2-09 | Secretary | **Cannot** grant themselves additional permissions | Refused; no privilege escalation path | — | — | **Not started** |
| P2-10 | Secretary | **Cannot** access restricted administration screens | Refused with an explanation, not a silent redirect | — | — | **Not started** |
| P2-11 | Ordinary client | **Cannot** access staff registration screens | Refused | — | — | **Not started** |
| P2-12 | Customer | **Cannot** access another customer's information | RLS identity clause returns exactly one row | — | — | **Not started** |
| P2-13 | Manager, Owner | Existing functionality remains intact | No regression in staff management, capital, loans, customers, oversight, maker-checker | — | — | **Not started** |
| P2-14 | Manager, Owner | Capital registration hotfix remains functional | Equity and borrowed capital still record and verify | — | `tests/e2e/specs/capital.write.spec.ts` | **Verified** (hotfix run) |
| P2-15 | All staff roles | Navigation accurately reflects actual capabilities | No link leads to a refusal; no capability is unreachable | — | — | **Not started** |

### Viewport coverage

Each scenario above must be exercised at desktop, tablet and mobile. Recorded here once the
runs exist.

| Viewport | Status |
| --- | --- |
| Desktop | **Not started** |
| Tablet | **Not started** |
| Mobile | **Not started** |

### Defect-reproduction requirement

Where possible, each new regression test must be proven to **fail against the original
defective implementation** and **pass against the corrected implementation**. Recorded per
test in the Phase 2 handover.

| Finding | Reproduction against the defect | Status |
| --- | --- | --- |
| F6 — Secretary bounced from `/clients/new`, `/guarantors/new`, `/membership/enrol` | Required | **Not started** |

---

## 2. Role-permission acceptance

Which roles may perform which class of act. Must be proven positively for the holder and
negatively for the non-holder.

| Act class | Owner/Admin | Manager | Secretary | Client | Member | Status |
| --- | :-: | :-: | :-: | :-: | :-: | --- |
| View operational records | ✔ | ✔ | ✔ | own only | own only | **Not started** |
| Create customer records | ✔ | ✔ | ✔ *(Phase 2)* | ✘ | ✘ | **Not started** |
| Edit permitted customer information | ✔ | ✔ | ✔ | own account | own account | **Not started** |
| Submit for approval | ✔ | ✔ | ✔ | ✘ | ✘ | **Not started** |
| Approve | ✔ | ✔ *(loans)* | ✘ | ✘ | ✘ | **Not started** |
| Reject | ✔ | ✔ | ✘ | ✘ | ✘ | **Not started** |
| Verify | ✔ | ✔ *(not capital)* | ✘ | ✘ | ✘ | **Not started** |
| Reverse | ✔ | ✔ *(agency only)* | ✘ | ✘ | ✘ | **Not started** |
| Deactivate / change status | ✔ | ✔ *(clients)* | ✘ | ✘ | ✘ | **Not started** |
| Configure the business | ✔ | ✘ | ✘ | ✘ | ✘ | **Not started** |
| Administer users and roles | ✔ | ✘ | ✘ | ✘ | ✘ | **Not started** |

The authoritative per-capability matrix is `ROLE-PERMISSION-MATRIX.md`.

---

## 3. Financial control acceptance

Controls that must hold in every phase. A regression here fails the programme regardless of
feature completeness.

| # | Control | Expected outcome | Status |
| --- | --- | --- | --- |
| FC-01 | Maker ≠ checker on capital | The recorder cannot verify their own contribution | **Verified** (hotfix run) |
| FC-02 | Maker ≠ checker on agency transactions | Enforced at the data layer, not by hiding a button | **Verified** (existing suite) |
| FC-03 | Maker ≠ checker on agency provider approval | The registrant cannot approve — SQLSTATE SD001 | **Verified** (existing suite) |
| FC-04 | Maker ≠ checker on float trades | Recording moves no money; posting needs a second holder | **Verified** (existing suite) |
| FC-05 | Double-entry integrity | The general ledger and trial balance move correctly on verification | **Verified** (hotfix evidence) |
| FC-06 | RLS is the real boundary | A direct API caller bypassing the application is still refused | **Verified** (existing suite) |
| FC-07 | No privilege escalation | No role can widen its own grants | **Not started** for Phase 2 |
| FC-08 | Forced password change gate | Blocks every route including the portal | **Verified** (existing suite) |
| FC-09 | Customer data isolation | Identity clause returns exactly one row | **Not started** for Phase 2 |
| FC-10 | Pending transactions do not affect balances | Unverified records move nothing | **Verified** (existing suite) |

---

## 4. Business workflows — full programme

The workflows the business must be able to complete end to end before the system is
accepted. Phase-scoped, and mostly not yet exercised.

| # | Role | Workflow | Phase | Status |
| --- | --- | --- | --- | --- |
| W-01 | Owner | Open the books: record owner's equity capital | 5 | **Verified** (hotfix) |
| W-02 | Manager → Owner | Record borrowed capital with interest, and verify it | 5 | **Verified** (hotfix) |
| W-03 | Secretary | Record a cash capital contribution with an internal voucher | 5 | **Not started** — Decision A |
| W-04 | Secretary | Register a client, then find and edit them | 2 | **Not started** |
| W-05 | Secretary | Register a guarantor and attach them to a borrower | 2 | **Not started** |
| W-06 | Secretary | Enrol a member, take the fee, open the savings account | 2 | **Not started** |
| W-07 | Secretary | Prepare, resume, submit and cancel a loan application | 2, 4 | **Not started** |
| W-08 | Manager | Approve a submitted loan | 4 | **Not started** |
| W-09 | Owner | Disburse an approved loan | 4 | **Not started** |
| W-10 | Secretary | Record a repayment and give the customer a receipt | 2 | **Not started** |
| W-11 | Staff | Create an online account for a customer at registration | 3 | **Blocked** — F5 |
| W-12 | Staff | Create an online account later for a customer who declined | 3 | **Blocked** — F5 |
| W-13 | Customer | Sign in and see loans, schedule, history, receipts, statements, notifications | 3 | **Not started** |
| W-14 | Member | Sign in and see savings transactions, membership status, benefits, obligations | 3 | **Not started** |
| W-15 | Owner | Register a new, previously unknown banking provider *(Scenario E step 1)* | 6, 7 | **Blocked** — F4 / Q1 |
| W-16 | Manager → Owner | Propose provider terms and have them approved | 6 | **Blocked** — Q1 |
| W-17 | Owner | Revise a live provider's commission terms through the interface | 6, 7 | **Not started** — Decision C |
| W-18 | Secretary | Record an agent banking transaction | 6 | **Not started** |
| W-19 | Secretary | Record a Mobile Money transaction from the Mobile Money module | 6 | **Not started** — F12 |
| W-20 | Secretary | Take a utility or bill payment (Yaka, water, GOtv, DStv, school fees) | 7 | **Not started** — Decision D2 |
| W-21 | Owner | Open the membership programme from a single settings form | 8 | **Not started** |
| W-22 | Owner | Change a membership rule and be told what it means for existing members | 8 | **Not started** — no implementation today |
| W-23 | Member | Take a member loan against savings | 4, 8 | **Blocked** — F9 |
| W-24 | Secretary | Record a member savings deposit and a withdrawal request | 2, 4 | **Not started** |
| W-25 | Manager | Approve and post a savings withdrawal | 4 | **Not started** |
| W-26 | Secretary → Manager → Owner | Open, assess and pay a benefit claim | 4 | **Not started** |

---

## 5. Scenarios A–G — MISSING

> **⚠️ The acceptance scenarios the client defined as A–G are not stored in this repository.**
>
> The Phase 1 audit refers to them as the measure of Phase 10 and records only two fragments:
>
> - **Scenario A** stops at step 6 until capital can be recorded. *(Step 6 is therefore the
>   capital step; steps 1–5 and 7+ are unknown.)*
> - **Scenario E step 1** is *"Register a new, previously unknown banking provider"*.
>
> Phase 10 cannot be scoped, and the system cannot be declared accepted, until the client
> re-supplies these definitions. This is tracked as open question **Q4** in
> `DECISION-LOG.md`.

| Scenario | Definition | Status |
| --- | --- | --- |
| A | Unknown beyond "step 6 records capital" | **Blocked — definition missing** |
| B | Unknown | **Blocked — definition missing** |
| C | Unknown | **Blocked — definition missing** |
| D | Unknown | **Blocked — definition missing** |
| E | Step 1: register a new, previously unknown banking provider. Remainder unknown | **Blocked — definition missing** |
| F | Unknown | **Blocked — definition missing** |
| G | Unknown | **Blocked — definition missing** |

---

## 6. Evidence

Screenshots and run artefacts are committed under
`docs/polytos-restructuring/evidence/`.

| Set | Contents |
| --- | --- |
| Phase 1 audit | Capital rejection, blank-form failure, provider rejection, Owner self-approval refusal, draft application dead end |
| Hotfix | Owner's contribution recorded by a Manager, borrowed capital with and without interest, register awaiting an independent verifier, general ledger and trial balance before and after verification, field-level refusal keeping every answer, verified entry offering no second posting |
| Phase 2 | *to be captured* |

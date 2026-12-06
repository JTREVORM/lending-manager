# POLYTOS — Role-Permission Matrix

**Phase 2 deliverable (§2.1).** Supersedes the Phase 1 snapshot in this file.

**Branch** `polytos-finance-agency` · **Last regenerated** 6 December 2026, from
`scripts/print-role-matrix.mts`. That run also picked up `clients:create_login` and
`clients:manage_login`, which Phase 3 added and which this document had been missing.

The capability table in §4 is **generated from source**, not written by hand:

```
npx tsx scripts/print-role-matrix.mts
```

It reads `lib/permissions/permissions.ts`, which `tests/db/permissions.test.ts`
holds identical, row for row, to `public.role_permissions` in the database. So the
table below cannot drift from what the system actually enforces.

That mattered here. The Secretary/Treasurer's own role description in
`lib/permissions/roles.ts` said the role *"registers clients and guarantors and records
payments"* — and for the whole of Phase 1 it could do the third and neither of the first
two. A hand-maintained document had been telling the truth about the intention and
nothing about the system.

**Totals:** client 3 · Secretary/Treasurer 62 · Manager 100 · Owner/Administrator 133 ·
of **134** capabilities.

*Phase 1 totals, for comparison: client 3 · Secretary/Treasurer 54 · Manager 96 ·
Owner/Administrator 129 · of 130.*

---

## 1. The five roles, and what each is for

Five roles. **No new role was invented in Phase 2**, as the client required.

### Owner / Administrator — `owner_admin`

Business configuration, privileged approvals and financial oversight.

Holds 130 of 131 capabilities. The one it does not hold is `portal:view`, which belongs
to borrowers: an Owner has no customer portal because an Owner is not a customer.

Exclusively the Owner's, and deliberately: user administration and role assignment, the
audit trail, business settings, finance thresholds and account configuration, capital
verification and reversal, loan disbursement, withdrawal of an approved loan, payment and
savings reversal, client blacklisting and archiving, linking a customer login, membership
policy management, benefit approval, agency provider approval, and cross-day agency
reversal.

The pattern: the Owner decides what the business *is*, and is the second pair of eyes on
anything irreversible.

### Manager — `manager`

Supervises operations and performs authorized management duties.

Holds 97 of 131. Everything operational, plus the approvals that belong to supervision:
loan approval and refusal, savings withdrawal approval and posting, transfer and expense
approval, reconciliation approval, cash receipt confirmation, bank deposit verification,
agency transaction verification, settlement and reconciliation, beneficiary verification,
benefit assessment and payment, client status changes, guarantee release, and capital
*recording* — but never capital verification, which is the Owner's.

The pattern: a Manager may approve the day's work and may not change the rules, widen
their own authority, or verify their own entry. Where a Manager both records and approves
a class of transaction, the posting function refuses the same person doing both, so
holding the pair does not collapse the control.

### Secretary / Treasurer — `secretary_treasurer`

**Normal customer registration and daily operational data entry.** This is the counter.

Holds 60 of 131, up from 54. Phase 2 added `clients:create`, `guarantors:create`,
`guarantors:update`, `guarantors:link`, `membership:create` and the new
`loans:cancel_draft`.

The role takes customers on, records what comes over the counter, prepares what needs a
decision, and decides nothing. It holds no approval, no verification, no reversal, no
disbursement, no status change, no configuration and no administration.

### Ordinary client — `client`

A borrower with a portal login. Holds exactly three capabilities: `portal:view`,
`account:view`, `account:update`.

It holds **no** `clients:view`. A borrower reads their own client record through the
identity clause on the Row Level Security policy — `profile_id = current_profile_id()`,
which returns exactly one row — and not through a capability. Granting `clients:view`
would hand them the whole directory, because that is what the capability means everywhere
else in the system.

### Registered member — *not a role*

**Worth stating plainly, because it is the question the matrix does not answer the way
one might expect.** Membership is not a role. It is a fact about a client, recorded in
`public.memberships`, and a member signs in with the same `client` role and the same
three capabilities as any other borrower.

What a member can additionally *see and do* follows from their membership record and the
membership policy in force — savings, member loans, benefits, the profit share — and is
enforced by the policy gates and the identity clause, not by a fourth set of grants. A
member who withdraws stops being a member without anybody editing a role assignment.

This is the right design and it is why Phase 8's work is about settings rather than
permissions. It is recorded here because a later session reading "five roles" in the
specification and finding four role keys in the database should not conclude something is
missing.

---

## 2. What each role may do, by act

The client's §2.1 asks which roles can **view, create, edit, submit, approve, reject,
verify, reverse and deactivate** relevant records. This is that table.

`✔` held · `✘` not held · `own` limited to the signed-in person's own records.

### Customers and guarantors

| Act | Secretary | Manager | Owner | Client / Member |
| --- | :-: | :-: | :-: | :-: |
| View the client directory | ✔ | ✔ | ✔ | ✘ |
| View own record | — | — | — | own |
| Register a client | **✔** | ✔ | ✔ | ✘ |
| Edit ordinary client details | ✔ | ✔ | ✔ | own account only |
| Read a National Identification Number | ✘ | ✔ | ✔ | ✘ |
| Upload a photograph or identity document | ✘ | ✔ | ✔ | ✘ |
| Write an internal remark | ✘ | ✔ | ✔ | ✘ |
| Change client status | ✘ | ✔ | ✔ | ✘ |
| Blacklist, or lift a blacklisting | ✘ | ✘ | ✔ | ✘ |
| Archive a client | ✘ | ✘ | ✔ | ✘ |
| Link a client to a portal login | ✘ | ✘ | ✔ | ✘ |
| Register a guarantor | **✔** | ✔ | ✔ | ✘ |
| Edit a guarantor | **✔** | ✔ | ✔ | ✘ |
| Attach or detach a guarantor | **✔** | ✔ | ✔ | ✘ |
| Release a guarantee on a live loan | ✘ | ✔ | ✔ | ✘ |

### Membership and savings

| Act | Secretary | Manager | Owner | Client / Member |
| --- | :-: | :-: | :-: | :-: |
| View the membership register | ✔ | ✔ | ✔ | ✘ |
| Enrol a member | **✔** | ✔ | ✔ | ✘ |
| Record a registration fee | **✔** | ✔ | ✔ | ✘ |
| Capture consent at enrolment | **✔** | ✔ | ✔ | ✘ |
| Complete the enrolment (pending → active) | **✔** | ✔ | ✔ | ✘ |
| Correct membership details | ✘ | ✔ | ✔ | ✘ |
| Suspend, withdraw or record a death | ✘ | ✔ | ✔ | ✘ |
| Manage the membership policy | ✘ | ✘ | ✔ | ✘ |
| Record a savings deposit | ✔ | ✔ | ✔ | ✘ |
| Request a withdrawal | ✔ | ✔ | ✔ | ✘ |
| Approve and post a withdrawal | ✘ | ✔ | ✔ | ✘ |
| Reverse a savings transaction | ✘ | ✘ | ✔ | ✘ |

### Lending

| Act | Secretary | Manager | Owner | Client |
| --- | :-: | :-: | :-: | :-: |
| View the loan register | ✔ | ✔ | ✔ | own |
| Prepare a draft application | ✔ | ✔ | ✔ | ✘ |
| Resume and edit a draft | ✔ | ✔ | ✔ | ✘ |
| Attach supporting documents | ✔ | ✔ | ✔ | ✘ |
| Submit for approval | ✔ | ✔ | ✔ | ✘ |
| Abandon a draft | **✔** | ✔ | ✔ | ✘ |
| Approve | ✘ | ✔ | ✔ | ✘ |
| Reject | ✘ | ✔ | ✔ | ✘ |
| Withdraw a submitted or approved loan | ✘ | ✘ | ✔ | ✘ |
| Disburse | ✘ | ✘ | ✔ | ✘ |
| Record a repayment | ✔ | ✔ | ✔ | ✘ |
| Reverse a payment | ✘ | ✘ | ✔ | ✘ |
| Prepare a member loan | ✘ | ✔ | ✔ | ✘ |

### Money, capital and agency

| Act | Secretary | Manager | Owner |
| --- | :-: | :-: | :-: |
| Read the ledger and trial balance | ✔ | ✔ | ✔ |
| Record a capital contribution | ✘ | ✔ | ✔ |
| Verify a capital contribution | ✘ | ✘ | ✔ |
| Reverse a capital contribution | ✘ | ✘ | ✔ |
| Record a transfer, expense or other income | ✔ | ✔ | ✔ |
| Approve a transfer or expense | ✘ | ✔ | ✔ |
| Perform a reconciliation | ✔ | ✔ | ✔ |
| Approve a reconciliation | ✘ | ✔ | ✔ |
| Record a bank deposit | ✔ | ✔ | ✔ |
| Verify a bank deposit, confirm cash receipts | ✘ | ✔ | ✔ |
| Record an agency or Mobile Money transaction | ✔ | ✔ | ✔ |
| Record a float trade | ✔ | ✔ | ✔ |
| Verify an agency transaction | ✘ | ✔ | ✔ |
| Reverse an agency transaction | ✘ | ✔ | ✔ |
| Settle, reconcile | ✘ | ✔ | ✔ |
| Register an agency provider | ✘ | ✔ | ✔ |
| Revise the terms of a provider nobody has approved | ✘ | ✔ | ✔ |
| Approve provider terms, activate a provider | ✘ | ✘ | ✔ |
| Approve a float facility, set a service limit | ✘ | ✘ | ✔ |
| Change finance thresholds or accounts | ✘ | ✘ | ✔ |

> **The agency row was the F4 deadlock, and Phase 6 broke it.** `agency:providers` and
> `agency:provider_approval` were both the Owner's, and the approval functions refuse the
> registrant (SQLSTATE SD001), so with one Owner no sequence of actions by any combination
> of existing staff produced a live provider. Decision **D4** is approved and implemented
> by `20261204140000`.
>
> It is implemented **narrower than the decision's wording**, as §4 of the Phase 6
> authorization required: the Manager holds the new `agency:provider_registration`, not
> `agency:providers`. The audit of the latter found twelve functions behind it, three of
> which are not registration — the float facility, provider activation, and
> `set_agency_service_limit`, which sets an unbounded `max_single_transaction`. A Manager
> already holds `agency:verify_high_value`, so granting them the ceiling as well would
> let one person raise their own limit and then verify the transaction they posted under
> it. SD001 would not catch that, because nothing about it is an approval.
>
> SD001 itself is unchanged: the registrant may not approve, whoever they are. Proved on
> screen by scenario P6-W5.

### Administration

| Act | Secretary | Manager | Owner |
| --- | :-: | :-: | :-: |
| View the staff directory | ✘ | ✔ | ✔ |
| Create a staff account | ✘ | ✘ | ✔ |
| Assign a role | ✘ | ✘ | ✔ |
| Disable an account | ✘ | ✘ | ✔ |
| Read the audit trail | ✘ | ✘ | ✔ |
| Change business settings | ✘ | ✘ | ✔ |
| Manage loan products | ✘ | ✘ | ✔ |

Even an Owner cannot change their *own* role assignments, and cannot revoke their own
Owner role. `tests/db/privilege-escalation.test.ts` asserts both.

---

## 3. Capabilities deliberately withheld from the counter

Asserted, not asserted-to. `tests/db/phase2-registration-authorization.test.ts` resolves
each of these through `public.user_has_permission()` as a real Secretary/Treasurer session
and fails if any comes back true.

```
loans:approve            loans:disburse            loans:cancel
payments:reverse         savings:reverse           savings:approve_withdrawal
savings:post_withdrawal  capital:view              capital:record
capital:verify           capital:reverse           clients:status
clients:blacklist        clients:archive           clients:documents
clients:view_nin         clients:link_auth         clients:remarks_create
guarantors:release       guarantors:view_nin       guarantors:documents
membership:update        membership:manage_status  membership:manage_policies
membership_policy:manage users:view                users:create
users:update             users:disable             audit:view
settings:update          agency:verify             agency:reverse
agency:settlements       agency:reconcile          agency:providers
agency:provider_approval transfers:approve         expenses:approve
reconciliation:approve   receipts:confirm          beneficiaries:verify
benefits:assess          benefits:approve          benefits:pay
products:manage
```

---

## 4. The full matrix

Generated from `lib/permissions/permissions.ts`. `Y` = held, `·` = not held. The `client`
role holds only `portal:view`, `account:view` and `account:update` and is omitted from the
columns.

Rows added or moved by Phase 2: `clients:create`, `guarantors:create`,
`guarantors:update`, `guarantors:link`, `membership:create` (all gained by the
Secretary/Treasurer) and `loans:cancel_draft` (new, held by all three staff roles).

| Capability | Secretary/Treasurer | Manager | Owner/Admin |
| --- | :-: | :-: | :-: |
| **account** | | | |
| account:update | Y | Y | Y |
| account:view | Y | Y | Y |
| **agency** | | | |
| agency:commission_exception | · | · | Y |
| agency:correct | · | Y | Y |
| agency:float_trade | Y | Y | Y |
| agency:provider_approval | · | · | Y |
| agency:provider_registration | · | Y | Y |
| agency:providers | · | · | Y |
| agency:reconcile | · | Y | Y |
| agency:reports | Y | Y | Y |
| agency:reverse | · | Y | Y |
| agency:reverse_cross_day | · | · | Y |
| agency:settlements | · | Y | Y |
| agency:variance_adjustment | · | · | Y |
| agency:verify | · | Y | Y |
| agency:verify_high_value | · | Y | Y |
| agency:write | Y | Y | Y |
| **audit** | | | |
| audit:view | · | · | Y |
| **beneficiaries** | | | |
| beneficiaries:manage | Y | Y | Y |
| beneficiaries:verify | · | Y | Y |
| beneficiaries:view | Y | Y | Y |
| **benefits** | | | |
| benefits:approve | · | · | Y |
| benefits:assess | · | Y | Y |
| benefits:claim | Y | Y | Y |
| benefits:pay | · | Y | Y |
| benefits:view | Y | Y | Y |
| **branches** | | | |
| branches:create | · | · | Y |
| branches:update | · | Y | Y |
| branches:view | Y | Y | Y |
| **capital** | | | |
| capital:record | · | Y | Y |
| capital:reverse | · | · | Y |
| capital:verify | · | · | Y |
| capital:view | · | Y | Y |
| **clients** | | | |
| clients:archive | · | · | Y |
| clients:blacklist | · | · | Y |
| clients:create | Y | Y | Y |
| clients:create_login | Y | Y | Y |
| clients:documents | · | Y | Y |
| clients:link_auth | · | · | Y |
| clients:manage_login | Y | Y | Y |
| clients:remarks_create | · | Y | Y |
| clients:remarks_view | Y | Y | Y |
| clients:status | · | Y | Y |
| clients:update | Y | Y | Y |
| clients:view | Y | Y | Y |
| clients:view_nin | · | Y | Y |
| **collateral** | | | |
| collateral:manage | Y | Y | Y |
| collateral:view | Y | Y | Y |
| **dashboard** | | | |
| dashboard:view | Y | Y | Y |
| **delinquency** | | | |
| delinquency:view | Y | Y | Y |
| **deposits** | | | |
| deposits:create | Y | Y | Y |
| deposits:reverse | · | · | Y |
| deposits:verify | · | Y | Y |
| deposits:view | Y | Y | Y |
| **expenses** | | | |
| expenses:approve | · | Y | Y |
| expenses:create | Y | Y | Y |
| expenses:view | Y | Y | Y |
| **finance** | | | |
| finance:accounts | · | · | Y |
| finance:settings | · | · | Y |
| **fines** | | | |
| fines:assess | · | Y | Y |
| fines:collect | Y | Y | Y |
| fines:reverse | · | · | Y |
| fines:view | Y | Y | Y |
| **guarantor_terms** | | | |
| guarantor_terms:manage | · | · | Y |
| **guarantors** | | | |
| guarantors:create | Y | Y | Y |
| guarantors:documents | · | Y | Y |
| guarantors:link | Y | Y | Y |
| guarantors:release | · | Y | Y |
| guarantors:update | Y | Y | Y |
| guarantors:view | Y | Y | Y |
| guarantors:view_nin | · | Y | Y |
| **income** | | | |
| income:create | Y | Y | Y |
| income:view | Y | Y | Y |
| **ledger** | | | |
| ledger:post | · | · | Y |
| ledger:view | Y | Y | Y |
| **loans** | | | |
| loans:approve | · | Y | Y |
| loans:cancel | · | · | Y |
| loans:cancel_draft | Y | Y | Y |
| loans:create | Y | Y | Y |
| loans:disburse | · | · | Y |
| loans:documents | Y | Y | Y |
| loans:submit | Y | Y | Y |
| loans:update_draft | Y | Y | Y |
| loans:view | Y | Y | Y |
| loans:view_sensitive | · | Y | Y |
| **meetings** | | | |
| meetings:excuse_review | · | Y | Y |
| meetings:manage | Y | Y | Y |
| meetings:view | Y | Y | Y |
| **member_loans** | | | |
| member_loans:create | · | Y | Y |
| member_loans:view_eligibility | Y | Y | Y |
| **membership** | | | |
| membership:create | Y | Y | Y |
| membership:manage_policies | · | · | Y |
| membership:manage_status | · | Y | Y |
| membership:update | · | Y | Y |
| membership:view | Y | Y | Y |
| membership:view_sensitive | · | Y | Y |
| **membership_policy** | | | |
| membership_policy:manage | · | · | Y |
| **notifications** | | | |
| notifications:view | Y | Y | Y |
| **payments** | | | |
| payments:create | Y | Y | Y |
| payments:reverse | · | · | Y |
| payments:view | Y | Y | Y |
| **penalties** | | | |
| penalties:view | Y | Y | Y |
| **portal** | | | |
| portal:view | · | · | · |
| **products** | | | |
| products:manage | · | · | Y |
| products:view | Y | Y | Y |
| **receipts** | | | |
| receipts:confirm | · | Y | Y |
| receipts:view | Y | Y | Y |
| **reconciliation** | | | |
| reconciliation:approve | · | Y | Y |
| reconciliation:perform | Y | Y | Y |
| reconciliation:view | Y | Y | Y |
| **recovery** | | | |
| recovery:record | Y | Y | Y |
| recovery:view | Y | Y | Y |
| **reports** | | | |
| reports:view_financial | · | Y | Y |
| reports:view_operational | Y | Y | Y |
| reports:view_sensitive | · | · | Y |
| **savings** | | | |
| savings:approve_withdrawal | · | Y | Y |
| savings:deposit | Y | Y | Y |
| savings:post_withdrawal | · | Y | Y |
| savings:request_withdrawal | Y | Y | Y |
| savings:reverse | · | · | Y |
| savings:view | Y | Y | Y |
| savings:view_reports | · | Y | Y |
| **schedules** | | | |
| schedules:view | Y | Y | Y |
| **settings** | | | |
| settings:update | · | · | Y |
| settings:view | Y | Y | Y |
| **transfers** | | | |
| transfers:approve | · | Y | Y |
| transfers:create | Y | Y | Y |
| transfers:view | Y | Y | Y |
| **users** | | | |
| users:assign_role | · | · | Y |
| users:create | · | · | Y |
| users:disable | · | · | Y |
| users:reset_password | · | · | Y |
| users:update | · | · | Y |
| users:view | · | Y | Y |

---

## 5. Capabilities a later phase needs, and why they were not granted now

The client's §2.2 says: *"Where a capability belongs to a later implementation phase,
document its required permissions and dependencies rather than prematurely implementing
the entire module."* These are those.

| Capability | Who would need it | Phase | Why not now |
| --- | --- | --- | --- |
| `member_loans:create` | Secretary/Treasurer, to prepare a member loan | 4 | **See the note below — this one needs the client's word.** |
| `clients:link_auth` | Whoever creates a customer login at registration | 3 | F5: no interface exists to create or link a customer login at all. The capability is Owner-only and the action `linkClientProfileAction` is referenced by no component. Granting it now would grant access to a screen that does not exist. |
| ~~`agency:providers`~~ | Manager, to break the F4 deadlock | 6 | **Settled in Phase 6, and not this way.** Decision D4 is approved and implemented as the narrower `agency:provider_registration`; `agency:providers` stays the Owner's. See the agency note in §2 and `PHASE-6-HANDOVER.md` §4. |
| `membership:update` | Secretary, to correct a membership detail | 8 | Not in the client's §2.2 list. Membership settings are being redesigned; the correction path should be designed with the new screens rather than against the old ones. |

### The `member_loans:create` question — for the client

The Phase 1 audit listed `member_loans:create` among the capabilities the original
specification requires of the Secretary/Treasurer. The client's Phase 2 authorization
lists nineteen operations for the role and **preparing a member loan is not one of them**.

Phase 2 therefore **did not grant it**, on three grounds:

1. The nineteen-item list is the client's own, written for this phase.
2. §2.2 instructs that a capability belonging to a later phase be documented rather than
   implemented, and member lending is Phase 4.
3. Member lending is closed anyway on a fresh database until Phase 8 activates the
   membership policy (finding F9), so granting it now would grant access to a workflow
   that cannot complete.

**What changed for the better regardless:** `/member-loans/new` used to redirect the
Secretary to the dashboard in silence. It now shows an explanation naming who can prepare
a member loan. The role still cannot do it, but it is no longer told nothing.

**If the client wants the Secretary to prepare member loans,** it is one line in
`lib/permissions/permissions.ts` and one forward-only grant migration, and it should be
done in Phase 4 with the browser tests that prove the workflow completes.

---

## 6. How to verify this document against the system

```bash
# Regenerate §4 from source
npx tsx scripts/print-role-matrix.mts

# The TypeScript matrix and the database must be identical, row for row
DATABASE_URL=... npx vitest run --project db tests/db/permissions.test.ts

# The counter holds what §3 says it does not
DATABASE_URL=... npx vitest run --project db tests/db/phase2-registration-authorization.test.ts

# No navigation entry offers what its destination refuses
npx vitest run --project integration tests/integration/nav-guard-agreement.test.ts
```

# POLYTOS Phase 3 — Audit of the existing implementation

**Date** 3 December 2026
**Branch** `ccr-128be40c-1h8ogb`
**Audited at commit** `e8b8f0a` (Phase 2 PASS, all four CI gates green)
**Required by** the client's Phase 3 authorization, §2 — *"Document what already works,
what is incomplete and what needs implementation."*

This document is written **before any Phase 3 code is changed**, so that the implementation
report can be read against a record of the starting state rather than against memory.

Everything below was read in the repository at `e8b8f0a` or queried against a local
PostgreSQL cluster carrying all 241 migrations. Nothing here is inferred from
documentation; where this audit disagrees with an earlier document, this one was checked
against the code and the database.

---

## 0. Phase 2 gate confirmation, as instructed

The client's instruction was to confirm all four GitHub Actions CI gates on `e8b8f0a`
before starting. They are green:

| Gate | Conclusion | Steps | Skipped steps |
| --- | --- | --- | --- |
| `checks, unit/integration, build` | **success** | 17 | 0 |
| `database (real PostgreSQL)` | **success** | 15 | 0 |
| `security release rehearsal (PostgreSQL 17, real Auth)` | **success** | 15 | 0 |
| `browser E2E (production build, fresh seed)` | **success** | 19 | 1 |

One workflow run (`CI`, run id `47153333864`, `event=push`, created 2026-12-03T16:40:15Z),
four jobs, all `success`. The single skipped step is
`Upload Playwright artifacts on failure` in the browser job — an `if: failure()` step, which
is correct to skip on a passing run and is not a test.

A fifth check, `Vercel Preview Comments`, also reports success. It is the Vercel app, not
one of the four GitHub Actions gates, and nothing was deployed.

**No failures to resolve. Phase 3 is unblocked.**

### Branch transition

The client's authorization names `ccr-0c30cbdc-1gvsu9` @ `e8b8f0a`. This session's harness
permits pushes only to `ccr-128be40c-1h8ogb`, which stood at `237c6cb`.

`237c6cb` is a **strict ancestor** of `e8b8f0a`, so the transition was a clean
fast-forward with nothing rewritten and nothing lost:

```
$ git log --oneline e8b8f0a..HEAD          # before: empty — HEAD is behind
$ git log --oneline HEAD..e8b8f0a | wc -l  # before: 14 commits ahead
$ git merge --ff-only e8b8f0a              # clean fast-forward
```

Every approved commit was then confirmed present by ancestry, individually:
`238cb59` (Phase 1 audit), `3501f0c` (capital and form-validation hotfix), `efb9a8c`
(hotfix browser evidence), `579d5b2` (continuity docs), `d9d6f5f` … `cc6bdaf` (Phase 2),
and `e8b8f0a` (the Phase 2 PASS declaration). Both branches share one history.

---

## 1. Summary — the one real gap, and the one real shortfall

Phase 1 recorded F5 as *"no interface exists to create or link a customer login"*. That is
accurate, and the audit below confirms it is the **only** structural gap in account
provisioning. But the finding understates the problem in one way and overstates it in
another, and both corrections matter to how Phase 3 should be built.

**It understates it.** F5 says `linkClientProfileAction` "is sound and is simply
unreachable", implying that wiring a button to it would close the gap. It would not. Linking
presupposes an account to link, and minting one is where the real obstruction is: **four
separate authorization layers each refuse a Secretary/Treasurer or a Manager**, and three of
them are layers Phase 1 never reached because it stopped at the missing screen. §3 sets them
out. This is precisely the defect shape `PHASE-2-AUTHORIZATION-LAYER-AUDIT.md` §3 warned
would recur: a capability checked in a function and checked again, differently, in a trigger
and in a policy.

**It overstates it.** The customer *data isolation* model that the portal stands on is not
partial, not approximate, and not in need of extension. It is complete across twenty
migrations and every table a borrower reads. §5 sets out what was verified. Phase 3 needs to
**build screens on top of it**, not to touch it.

So the shape of Phase 3 is:

| | |
| --- | --- |
| **Genuinely absent — must be built** | customer account provisioning (capability, database function, server actions, three screens) |
| **Genuinely absent — must be built** | portal navigation and the pages behind it; today the portal is one scrolling page with two menu entries |
| **Exists and must be reused unchanged** | the whole RLS isolation model; the forced-password-change gate; phone-derived auth identity; `link_client_profile()`; `LoanStatementView`; the data-reader layer |
| **Exists and needs a thin portal surface only** | savings statements, membership records, benefit claims, loan statements, repayment schedules |

---

## 2. Supabase Authentication — what is there

### The identity model

Authentication is **phone-number based**, and the bridge to Supabase Auth is deterministic
rather than looked up (`lib/auth/identity.ts`). `+256772123456` becomes
`256772123456@phone.lending.invalid`. `.invalid` is reserved by RFC 2606 and can never be
routed, which is the point: these are identifiers, not mailboxes.

Three consequences bear directly on Phase 3:

1. **Sign-in needs no privileged read and no lookup**, so there is no account-enumeration
   oracle on the login path. A customer login created by Phase 3 inherits this for free.
2. **Supabase cannot email a password reset**, because the address cannot receive mail. So
   password recovery is necessarily **staff-assisted**: an authorized officer issues a
   temporary password and the account is forced to change it. Phase 3 §10's "secure password
   recovery" therefore means *this*, and not a self-service email link. Recorded as
   decision **D5** below.
3. **Phone uniqueness is the duplicate-identity guard.** `profiles.phone` carries a UNIQUE
   constraint, and the derived address is a pure function of the phone. So two profiles
   cannot share a number and two accounts cannot derive the same address. Phase 3 §6's
   "prevent duplicate authentication identities" is already structurally true at the
   database; what Phase 3 must add is a *civil error message* instead of a constraint
   violation.

**Status: works. Reuse unchanged.**

### The forced-password-change gate — stronger than it looks

`profiles.must_change_password` is enforced in **two** places, and the second is the one
that matters:

```sql
-- public.current_profile_id()
select p.id from public.profiles p
where p.auth_user_id = (select auth.uid())
  and p.status = 'active' and not p.must_change_password
```

Every RLS policy in the system resolves identity through `current_profile_id()`. So an
account still holding an administrator-issued temporary password resolves to **no identity
at all** — it can read nothing, through the application or through PostgREST directly. The
application-layer redirect in `guardPage` is a courtesy on top of a hard database boundary.

The flag can only be cleared through `public.confirm_password_change()`, which is
`service_role`-only, and `profiles_guard_privileged_columns()` refuses to clear it on any
other path *including* the privileged client — the rule is stated **before** the
trusted-path exemption, deliberately.

`performPasswordChange` (`lib/auth/password-change.ts`) enforces the ordering: prove the
current password by re-authenticating, then set the new one, then clear the flag. It returns
at the first failure, so the flag cannot be cleared on the strength of a step that failed.

**Status: works, and is exactly what Phase 3 §3 and §10 require for temporary passwords.
Reuse unchanged. No migration needed for first-login state** — contrary to F5's guess that
one probably would be.

### Rate limiting and session management

`lib/security/rate-limit.ts` carries a central `LIMITS` table; `auth.sign-in` is 8 per 300s
and `auth.password-change` is 5 per 900s, both failing **closed** when the counter is
unreachable. `users.create` and `users.reset-password` are 10/hour each.

**Status: works. Phase 3 adds two buckets for customer provisioning rather than reusing the
staff ones, so a busy counter cannot spend the Owner's staff-creation budget.**

---

## 3. Profile-linking and user provisioning — the real gap

### `linkClientProfileAction` — sound, and referenced by nothing

Confirmed at `lib/clients/actions.ts:500`. Still true at `e8b8f0a`:

```
$ grep -rn "linkClientProfileAction" components/ app/
(no matches)
```

It requires `clients:link_auth`, then calls `public.link_client_profile(uuid, uuid)` through
the privileged client.

### `link_client_profile()` — sound, and genuinely complete

Read in full at `supabase/migrations/20261003000200_clients.sql:475`. It is better than F5
credits it:

- `service_role` only; `revoke all … from public, anon, authenticated` names each role
  explicitly, because Supabase's `ALTER DEFAULT PRIVILEGES` grants survive a bare
  `REVOKE FROM PUBLIC`.
- Every invariant is checked **inside**, under `pg_advisory_xact_lock`, so two concurrent
  links cannot both pass their checks and both commit: no such client, client already
  linked, no such profile, profile not active, profile already linked elsewhere.
- The write announces itself through `app.linking_client_auth`, and
  `clients_guard_privileged_columns()` refuses any `profile_id` change that does not.

**Status: works. Reuse unchanged — Phase 3 calls it rather than re-implementing linkage.**

### The four layers that refuse a Secretary/Treasurer or a Manager

Minting a customer account means three writes — a `profiles` row, a `user_roles` row, and
the link. Queried against the local cluster at all 241 migrations:

```
$ select role_key, permission_key from role_permissions
    where permission_key in ('clients:link_auth','users:create','users:assign_role');
 owner_admin | clients:link_auth
 owner_admin | users:assign_role
 owner_admin | users:create
```

All three are **Owner-only**. Each write is refused independently:

| # | Layer | Where | Demands | Secretary | Manager |
| --- | --- | --- | --- | --- | --- |
| 1 | RLS policy `profiles_insert_with_permission` | `20261002000300` | `users:create` | ✗ | ✗ |
| 2 | RLS policy `user_roles_insert_with_permission` | `20261002000300` | `users:assign_role` | ✗ | ✗ |
| 3 | Trigger `user_roles_guard_assignment` | `20261002000400` | `users:assign_role` **again**, plus rank and self-administration rules | ✗ | ✗ |
| 4 | Server action `linkClientProfileAction` | `lib/clients/actions.ts:505` | `clients:link_auth` | ✗ | ✗ |

Layer 3 is the one that makes the naive fix wrong. Granting `users:create` and
`users:assign_role` to the Secretary/Treasurer would satisfy layers 1, 2 and 3 — **and would
hand the counter the ability to manufacture staff accounts and grant roles up to its own
rank**, which Phase 3 §3 explicitly forbids:

> They must not gain permission to create privileged staff accounts or assign administrative
> roles through this functionality.

So the grant route is closed. Phase 3 must instead add a **narrowly authorized, audited
database function** whose role insert is pinned literally to `'client'`, so the capability it
confers cannot be pointed at a staff account however it is called. That is the same shape as
`link_client_profile()` and `cancel_loan()`, and it is recorded as decision **D6** below.

### `createStaffUserAction` — the template, and what it gets right

`lib/auth/admin-actions.ts:63`. Four ordered steps — profile as the actor, role as the
actor, auth identity privileged, link privileged — with compensation on each failure. Its
doc comment states the principle Phase 3 should follow: *"Granting a role, revoking one and
changing a status all run as the acting administrator … Using the privileged client for
those would bypass precisely the protections that make them safe."*

It is **not** reusable as-is for customers: it takes a `roleKey` from the form, requires
`users:create`, and on any failure **deletes the profile**. For a customer the client record
must survive a failed auth step (§6), and the role must not be caller-supplied (§3).

**Status: the pattern is reused; the action is not. A separate action is correct here, not
duplication.**

### `/users/new` — exists, and is the wrong screen for this

An Owner can mint a `client`-role login there, but nothing can then attach it to a client
record, and the screen is behind `users:view`/`users:create` in the staff shell. It stays
exactly as it is.

### Deactivation — the mechanism already exists

`profiles.status` is `active | inactive | suspended | archived`, and
`current_profile_id()` resolves only `active`. So setting a customer's profile to
`inactive` revokes portal access at the database, system-wide, without touching one
financial record — which is precisely Phase 3 §5's requirement that disabling access must
not delete loans, savings, membership or repayment history. Those live on `clients`,
`loans`, `savings_accounts` and `memberships`; none has a foreign key to profile status.

`profiles_guard_privileged_columns()` demands `users:disable` for a status change, which is
Owner-only — so this too needs a narrowly authorized path for the counter, scoped to
customer profiles only.

**Status: mechanism works; the authorized path for non-Owners must be built.**

---

## 4. Client portal routes — what is there

```
app/(portal)/layout.tsx                        guardPage + PortalShell
app/(portal)/portal/page.tsx                   311 lines, one scrolling page
app/(portal)/portal/loans/[loanId]/page.tsx     79 lines, a real loan statement
app/(app)/account/password/                     the forced-change screen, shared with staff
```

`PORTAL_NAV_ITEMS` (`components/layout/nav-items.ts:1453`) holds **two** entries: *My loans*
→ `/portal`, and *My account* → `/account`. The roadmap's §3.2 note is accurate.

What the single page already renders, each through a real authorized read:

| Section | Reader | Verdict |
| --- | --- | --- |
| Client identity card | `getOwnClientRecord` | works |
| Savings panel (members) | `getSavingsAccountForClient`, `getSavingsQualification`, `listContributionMonths`, `getSavingsStatement` | works, summary only |
| Benefit claims | `listPortalClaims` | works |
| Current and finished loans | `listClientDelinquency` + `listClientLoans` | works |
| Payments made | `listClientPayments` | works |
| Per-loan statement | `getLoanStatement` → `LoanStatementView audience="client"` | works, and is a genuine printable statement |

The portal shell is already responsive in two layouts (`< 768px` bottom bar, `≥ 768px` top
nav) and is structurally separate from the staff shell — a separate route group, a separate
shell component, a separate nav array. **Phase 3 §9's "keep the customer portal clearly
separate from the staff management interface" is already satisfied architecturally**, and
§9's "reuse the existing portal architecture and routes where possible" is the right
instruction: the architecture is good, the navigation is thin.

What is absent against §7, §8 and §9:

| Required | Present today |
| --- | --- |
| Dashboard distinct from My Loans | no — one page is both |
| Next repayment amount and date as first-class figures | partly — inside the loan cards |
| Repayment schedule as its own view | no — only inside the statement |
| Repayment history with principal/interest/penalty allocation | partly — `PortalPaymentHistory` exists |
| Statements and receipts section | no — loan statement reachable only by deep link |
| Savings transaction list and statement | no — summary panel only |
| Membership information | no |
| Member loans as their own view | no — only if they surface as ordinary loans |
| Membership benefits and eligibility | no — claims only |
| Notifications | no |
| My Profile with password management | partly — `/account` is the shared staff screen |

### Notifications — the one place where "reuse" does not reach

`notifications_select_for_audience` (`20261015000100:359`) demands **`notifications:view`
AND the row's own `audience_permission`**. The `client` role holds neither. Every producer
in the repository addresses staff audiences; a survey of the migrations found
`audience_permission` set to `'loans:view'` nine times and to no borrower capability
anywhere. There is **no borrower-addressed notification in the system to show.**

So a Notifications page built on that table would be an empty screen, and granting
`notifications:view` to the `client` role would be worse than empty: `permissionForPath`
maps `/notifications` to `notifications:view`, so the grant would open a **staff route** to
every customer. That is a disclosure, not a feature.

Phase 3 §8 is explicit — *"Do not display fabricated statistics or unavailable
functionality"* — and §9 lists Notifications in the suggested navigation. The two are
reconciled by deriving the customer's notices from **their own real records** they are
already authorized to read (an instalment overdue, a repayment received, a loan cleared, a
membership activated, a benefit claim decided), rather than by inventing a producer or
widening a staff policy. Recorded as decision **D7** below for the client's approval.

---

## 5. Customer data isolation and RLS — verified, and not to be touched

Phase 3 §3.3 of the roadmap says the isolation model "is sound and must be preserved
unchanged". Verified, and it is broader than that note suggests. A borrower self-clause of
the form

```sql
exists (select 1 from public.clients c
        where c.id = <table>.client_id
          and c.profile_id is not null
          and c.profile_id = (select public.current_profile_id()))
```

appears in **twenty** migrations, covering loans, repayment schedules, payments,
delinquency, loan products, memberships, membership terms acceptances, savings, membership
cards, member loans, benefits, benefit claim documents, death confirmations, benefit
eligibility rules, assessment snapshots, policy transitions and assignments.

Three properties were confirmed by reading the policies rather than assumed:

- **The clause requires `profile_id is not null`.** So an unlinked customer matches nothing,
  and a `NULL = NULL` accident cannot hand one customer another's rows.
- **Deliberate omissions are enforced by policy, not by markup.** `client_identities` has no
  self-clause at all, so a borrower cannot read their own National Identification Number —
  a page that never renders one cannot leak one. `membership_status_history` likewise has no
  self-clause: a suspension reason is an internal decision written *about* the member.
  `client_remarks` is out of reach of the portal.
- **Every reporting view is `security_invoker = true`.** A view running as its owner would
  be the single most valuable object in the schema; running as the invoker means the
  policies still apply underneath it.

**Status: complete. Phase 3 adds no policy that widens customer read access, and the
independent review in §15 re-audits this rather than taking it on trust.**

---

## 6. Permissions and role assignment — what exists

Four roles, ranked: `client` 10, `secretary_treasurer` 30, `manager` 50, `owner_admin` 70
(`lib/permissions/roles.ts`). `client.isStaff` is `false`, and `isStaff()` is what
`refusalPathFor` reads to send a customer to their portal rather than to the staff refusal
page — Phase 2's §2.4 correction.

`ROLE_PERMISSIONS.client` is `['portal:view', 'account:view', 'account:update']`. Nothing
else. Notably **not** `clients:view`, and the comment explains why: that capability means
"read the directory" everywhere else in the system.

The escalation rules in `20261002000400` are three, and all three must survive Phase 3:
nobody administers their own roles; nobody grants above their own rank; the last active
Owner cannot be removed. The last is serialised by an advisory lock against concurrent
removals.

**Status: works. Phase 3 adds capabilities; it changes no rule above.**

---

## 7. Customer identity relationships

```
auth.users  ←1:1─  profiles.auth_user_id   (UNIQUE, ON DELETE RESTRICT)
profiles    ←1:1─  clients.profile_id      (nullable; linked only through link_client_profile)
clients     ←1:n─  memberships.client_id
clients     ←1:n─  loans, savings_accounts, member_loans, benefit_claims …
```

`clients` is deliberately **not** `profiles`:
*"`profiles` answers who may sign in, and what may they do. `clients` answers who are we
lending to."* Most customers will never sign in; a staff member is not a customer.

This is what makes Phase 3 §4's one-person-one-account requirement **already structurally
true**. A membership hangs off `clients`, not off `profiles`. So a customer who is already
linked and later becomes a member reaches their membership through the *same* `profile_id`
they already had, and the member portal capabilities follow from the membership row rather
than from a second account. `link_client_profile()` refuses a second link in both
directions. What Phase 3 must add is the **detection and the explanation** at enrolment —
"this customer already has an online account, their existing login covers it" — not a
merge mechanism, because there is nothing to merge.

**Status: the data model already guarantees it. Phase 3 surfaces it.**

---

## 8. Test harness — what Phase 3 can build on

| Gate | Auth | Covers |
| --- | --- | --- |
| `checks, unit/integration, build` | none | 2,890 tests |
| `database (real PostgreSQL)` | none | 2,675 tests, 18 projects — RLS and functions |
| `security release rehearsal` | **real GoTrue, PostgreSQL 17** | `real-auth.release.spec.ts` |
| `browser E2E` | `shim.mjs` | 1,180 browser tests |

`shim.mjs` implements `POST /admin/users`, `PUT /admin/users/:id` (password) and
`DELETE /admin/users/:id`, so customer provisioning is exercisable in the browser gate, and
the real-Auth rehearsal covers the same path against the genuine server.

`tests/e2e/specs/fixtures.ts` names seeded records by what they *are*, not by UUID.
`auth.setup.ts` signs in four roles once — `owner`, `manager`, `secretary`, `borrower` — and
saves four storage states, because the sign-in limiter is real and correct.

Phase 3 needs three additions to the seed, and they are genuine gaps:

1. a client with **no** portal login, so provisioning can be tested in a browser;
2. a **second** linked borrower, so "Customer A cannot reach Customer B" is a real
   assertion between two real sessions rather than a URL-tampering check from one;
3. a deactivated customer, for §13 scenario 21.

---

## 9. Outstanding Phase 2 defects this phase owns

From `PROGRESS-TRACKER.md` §5 and §5b. Phase 3 owns three:

| List | # | Component | Defect |
| --- | --- | --- | --- |
| §5 | 14 | `components/clients/document-panel.tsx` | `replaceClientDocumentAction` marks no field |
| §5b | 4 | `components/clients/client-remarks.tsx` | discards what was typed on a refusal |
| §5b | 5 | `components/clients/client-status-panel.tsx` | discards what was typed on a refusal |

Each is corrected in this phase with a browser regression test, per Decision B. The other
twelve and twenty-one belong to later phases and are carried forward untouched.

---

## 10. Decisions this phase takes, for the client's record

| # | Decision | Rationale | Status |
| --- | --- | --- | --- |
| **D5** | Customer password recovery is **staff-assisted**, not self-service email | A derived `.invalid` address cannot receive mail. This is a consequence of the identity design the business needs, not a shortfall | Implemented; no approval sought — it is the only option the architecture permits |
| **D6** | Customer provisioning goes through a **new narrowly authorized database function** with the role pinned to `'client'`, gated on new capabilities — **not** by granting `users:create`/`users:assign_role` to the counter | Granting those would let a Secretary manufacture staff accounts and assign roles, which §3 forbids. Pinning the role in SQL makes the escalation impossible rather than merely unoffered | Implemented in this phase |
| **D7** | Portal notifications are derived from the customer's **own authorized records**, not from the staff `notifications` table | No borrower-addressed notification exists; granting `notifications:view` to the `client` role would open the staff `/notifications` route to every customer | **Submitted for approval** in the handover |
| **D8** | `clients:create_login` and `clients:manage_login` are granted to Secretary/Treasurer, Manager and Owner alike | §3 names all three for creation. Withholding recovery from the counter would reproduce F6 exactly: the person the customer speaks to could create the account but not help with it, so a Manager login gets shared, destroying the attribution the restriction was for. Both capabilities are refused against any profile that is not a client-role profile linked to a client record | Implemented; flagged in the handover |

---

## 11. What Phase 3 must implement, in dependency order

1. **Migration** — `clients:create_login`, `clients:manage_login`;
   `provision_client_portal_account()`, `set_client_portal_access()`,
   `client_portal_account_state()`. Role pinned to `'client'`; every function refuses a
   target that is not a client-role profile linked to a client record.
2. **Server actions** — provision, retry, reset password, activate, deactivate. Partial
   failures preserve the client record and are retryable (§6).
3. **Optional login at client registration** (§3) and **at membership enrolment** with
   existing-account detection (§4).
4. **Online Account panel** on the client profile (§5), plus the three §9 defects.
5. **Portal navigation and the ordinary customer pages** (§7, §9).
6. **Member portal sections** (§8).
7. **Seed additions**, then the **24 browser acceptance scenarios** (§13).
8. **Independent review, full verification, four CI gates, handover** (§14, §15).

---

## 12. Phase 8 integration requirements, as §12 requires

Phase 3 reads the membership policy; it does not design it. What the portal depends on, and
what Phase 8 must preserve or replace deliberately:

- `getActiveMembershipPolicy()` returning the version in force, and the portal rendering
  **only** the activities that version has opened. A member whose policy opens nothing sees
  membership information and savings, and no member lending — which is the correct and
  honest rendering of F9, not a defect.
- `getSavingsQualification()` for eligibility, which reads qualifying months from the policy
  in force.
- `memberships.status` and `membership_fee_receipts` for registration-fee state.
- The policy's generated counts (undecided rules, activities open/closed) are **not**
  rendered to customers: they are an internal governance figure.

Phase 3 introduces **no new policy approval workflow** and makes no change to the policy
architecture, per §12.

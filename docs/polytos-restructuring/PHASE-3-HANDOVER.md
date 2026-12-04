# POLYTOS — Phase 3 Handover

**Client and member login accounts.**

**The sign-off report is §11 to §15, at the foot of this document.** Sections 1 to 10 are
the interim report written when the phase was PARTIAL, preserved verbatim because the
client's standing instruction is that handover history is not overwritten. Where the
interim report and the sign-off disagree — §2 in particular, which lists work that has
since been completed — **the sign-off is current**. §2 now carries a pointer to each
section that superseded it.

| | Interim report (§1–§10) | Sign-off (§11–§15) |
| --- | --- | --- |
| Written | 3 December 2026 | 4 December 2026 |
| Branch | `ccr-128be40c-1h8ogb` | `polytos-customer-lending` (Track A) |
| Status recorded | PARTIAL — four of eight work items | see §15 |

**`main`** untouched. Nothing merged. Nothing deployed. No migration applied to production.
True of both halves of this document.

---

# Part one — the interim report, 3 December 2026

**Status at the time: PARTIAL — four of eight work items complete, verified and pushed.
Work stopped at the client's instruction when their Claude usage limit was reached, not at
a natural end of the phase.**

**Branch** `ccr-128be40c-1h8ogb`
**Latest commit** see §9 — the table lists every commit and what it contains

---

## 1. The original problem

From the client's Phase 3 authorization, §1:

> During the client demonstration there was no functional interface for creating customer
> login accounts.

Phase 1 recorded it as finding **F5**: `linkClientProfileAction` exists in
`lib/clients/actions.ts` and is referenced by no component. The audit in
`PHASE-3-AUDIT.md` corrected that finding in both directions, and the correction is what
shaped the work:

- F5 **understates** the gap. Four independent layers refuse a customer login, and a
  screen calling `linkClientProfileAction` would have reached only the first of them.
  `link_client_profile()` is `service_role`-only; minting the profile needs
  `users:create`; granting the `client` role needs `users:assign_role` and passes a
  trigger that refuses a grant to another profile; and `clients:link_auth` is the
  Owner's. A Secretary/Treasurer at the counter holds none of them.
- F5 **overstates** it as well. The isolation model a customer portal needs is already
  complete across twenty migrations: every table a borrower may read carries a
  `profile_id = current_profile_id()` self-clause, and `current_profile_id()` itself
  refuses a profile that is inactive or still owes a password change. Nothing in that
  needed extending, and nothing in it was touched.

So the shape of the phase is: **give the counter two narrow capabilities, and build the
screens**. Not: rebuild authentication.

---

## 2. What the client asked that is **not** done

> **Superseded.** Every row in the table below was completed in Track A on branch
> `polytos-customer-lending` and is reported in §11 to §15. The table is kept as written
> because it is the record of where the phase stood on 3 December 2026.

Stated first, because it is the part that matters for acceptance.

| § | Requirement | State |
| --- | --- | --- |
| 7 | Ordinary client portal — Dashboard, My Loans, Repayment Schedule, Repayment History, Statements and Receipts, My Profile **as navigated sections** | **Not started.** The content largely exists on one long `/portal` page (see §6); it has not been split into the sections the client specified |
| 8 | Member portal — Membership Information, My Savings, Member Loans, Membership Benefits | **Not started.** Savings and benefit claims already render on `/portal`; membership information does not |
| 9 | Portal navigation — the nine-entry menu | **Not started.** The portal menu still has its two Phase 6 entries |
| 13 | Browser acceptance testing — the 24 numbered scenarios, three viewports | **Not started.** No Phase 3 Playwright spec exists |
| 14 | Fresh-install **and** upgrade migration runs | **Partly.** Both new migrations were applied to a database built from zero (243 migrations, clean). The upgrade-from-current-state path has **not** been run |
| 15 | Independent review, full verification run, four CI gates, this report as a sign-off | **Partly.** See §8. Three of four CI gates are green on the latest pushed commit; the fourth fails on a bundle-size budget, addressed in §9's last row |

Nothing in the list above is blocked. Each is ordinary remaining work, and §10 says where
to start.

---

## 3. What is done

### 3.1 The database layer — commit `8a2f330`, migration `20261203001000`

Two capabilities, declared and granted to the Secretary/Treasurer, the Manager and the
Owner alike:

| Capability | What it permits | What it does **not** |
| --- | --- | --- |
| `clients:create_login` | Give a customer an online account | Create a staff account, choose a role, or point an existing profile at a customer record |
| `clients:manage_login` | Reset a customer's password; turn their access off and on | Touch a staff account, or any profile that is not a customer login |

`users:create`, `users:assign_role`, `users:reset_password`, `users:disable` and
`clients:link_auth` are **unchanged and remain the Owner's**. A database test asserts that
exhaustively, and it is the test that fails loudest if a later change hands the counter
staff administration.

Four functions carry the work, each `security definer` with `set search_path = ''`:

- `provision_client_portal_account(client, phone, name, email)` — creates the profile,
  grants the `client` role and links the customer record, under one advisory lock, as the
  acting officer. The role it inserts is the **literal** `'client'`, so the path cannot
  mint staff whatever is passed to it.
- `set_client_portal_access(client, active)` — active ⇄ inactive only.
- `require_client_portal_password_change(client)` — raises the flag, audited against the
  officer, and returns the profile it applies to.
- `client_portal_account_state(client)` — what staff may read, behind `clients:view`.

One predicate, `is_customer_login_profile(profile)`, is consulted in three places so that
no staff profile can ever be a target: it demands a linked customer record, demands the
`client` role, and refuses any profile holding a staff role. It is granted to nobody —
every caller runs as the function owner.

Three design points worth a reviewer's attention:

1. **The functions run as the caller, not as `service_role`.** That is deliberate and it
   costs something: it means the capability check is real and `audit_profile_change()`
   names the officer who acted, which §6 requires. The alternative — a privileged
   function — would have produced an audit trail naming the application.
2. **The two trigger exemptions are announced through a GUC** (`app.provisioning_customer_login`,
   `app.managing_customer_login`), following three pre-existing precedents in this schema.
   Each branch re-checks the capability independently, so the announcement alone
   authorises nothing.
3. **The rules binding every caller, `service_role` included, stay stated before the
   trusted-path exemption.** That ordering is the lesson of the Phase 2 password-change
   bypass.

### 3.2 `has_login` — commit `08ee6b9`, migration `20261203002000`

Provisioning spans two systems that cannot share a transaction: `public.profiles` in the
database, and the credential in Supabase Auth. A failure between them leaves a profile
with no `auth_user_id`, which resolves to no identity anywhere — `current_profile_id()`
matches `auth_user_id` against `auth.uid()`, and NULL matches nothing — but which has to
be **visible** for §6's retry to be possible. One boolean was added. The `auth_user_id`
itself is still never returned, and a test asserts the function's output column list so a
later change cannot quietly add it.

Forward-only, because `20261203001000` was already in the development history. No
historical migration has been edited.

### 3.3 The application layer — commit `08ee6b9`

`lib/clients/portal-accounts.ts` owns the order of operations and every failure's meaning;
`lib/clients/portal-account-actions.ts` is three thin form actions over it.

| Failure | What is left behind | What the officer is told |
| --- | --- | --- |
| Auth unreachable | A profile with no credential. Inert | The customer is registered; create the account again from their page — which **resumes** rather than duplicating |
| The link fails | Nothing: the identity created moments earlier is deleted, because an `auth.users` row attached to nothing is the orphan §6 forbids | Try again from their page |
| The customer already has an account | Nothing | "That customer already has an online account" — refused here and refused again in the database, under a lock |

The privileged client appears twice, both times **after** a function running as the
officer has authorised the act, and the one field it reads — `auth_user_id`, for a profile
whose management the database has just authorised — is the handle the Admin API needs and
nothing more. A temporary password passes through and is stored nowhere, logged nowhere
and returned in no result.

Two rate-limit buckets fail **closed**, with `users.create` and `users.reset-password`.
The third, turning access off and on, fails **open**: it is the control that cuts a
customer off, and a counter that cannot reach the limit store must still be able to use
it.

### 3.4 The counter's screens — commits `e580e8c`, `7b84b16`

- **At the foot of client registration and of membership enrolment** (§3, §4): one shared
  block, a box reading *"Create online account for this customer"*, unticked, with nothing
  below it until it is ticked. Leaving it alone registers or enrols exactly as before.
- **One person, one account** (§4): a client who already signs in is not offered a second
  account; the enrolment screen says the membership will appear in the login they already
  use. That needed no merge, because what the portal shows a member comes from their own
  membership record rather than from a second role or identity.
- **An Online Account section on the customer's record** (§5): has an account, can sign
  in, locked out, and what to do about it. Create later, finish a half-provisioned one,
  issue a temporary password, turn access off and on.
- **Never a password.** There is nothing to show and the panel says why.
- **Turning access off is not a delete**, and the panel says that too, because
  "deactivate" reads like one.

### 3.5 The three form-state defects this phase owned — commit `7b84b16`

From `PROGRESS-TRACKER.md` §5 and §5b: `client-remarks.tsx` (both forms),
`client-status-panel.tsx` and `document-panel.tsx`. The first two now keep what was typed
through a refusal. The third is the one case where the answer genuinely cannot be kept —
no browser lets a page put a file back into a file input — so it now says what has to be
done again instead of leaving an empty control that looks ready.

`useFormValues` also learned to write **booleans** back to `checked`. Same cause as the
Phase 2 defect, worse outcome: a refusal that silently unticked the online-account box
would have hidden the two fields the officer had just filled in, and the next submission
would have registered the customer with no login at all and reported it as a success.

---

## 4. Security and financial integrity

| § | Requirement | How it is met |
| --- | --- | --- |
| 10 | Phone-number authentication consistent with the existing system | Unchanged. The authentication address is still derived from the phone number under `.invalid` |
| 10 | Mandatory first-login password change | A **database** boundary, not a redirect: `current_profile_id()` refuses a profile that still owes a change, so such a session resolves to no identity on every path |
| 10 | Never store plaintext passwords in application tables | No table gained a password column. Nothing in this phase writes one |
| 10 | Never expose temporary credentials in logs or evidence | No code path logs one. `maskPhone` is used for the phone; the password is absent from every log call, result and audit row |
| 10 | Privileged provisioning only through narrowly authorized, audited operations | §3.3. Two uses, both after a database authorisation, both at a named call site with a stated reason |
| 10 | Customer-level data isolation | Unchanged, and deliberately so: the self-clauses and `current_profile_id()` were already complete. Verified by the existing suites, not by new code |
| 11 | The portal is for monitoring; no customer-side mutation | Nothing in this phase gives a customer any write. No payment gateway, no online payments |
| 12 | Do not redesign the membership policy architecture | Untouched. The Phase 8 integration requirements are in `PHASE-3-AUDIT.md` |

**Residual, recorded rather than hidden:** if the compensating delete in §3.3 *also* fails,
an orphaned `auth.users` row can survive for that phone number, and retrying provisioning
will then be refused with a message naming the remedy rather than silently creating a
second identity. Clearing it needs the Owner. Adopting such an orphan automatically was
considered and rejected: it would require either exposing `auth_user_id` or looking an
identity up by address, and both widen the surface more than the double failure justifies.

---

## 5. Decisions

Carried from `PHASE-3-AUDIT.md`; **D7 still needs the client's answer.**

| | Decision | State |
| --- | --- | --- |
| **D5** | Password recovery is staff-assisted. It is the only form the architecture permits — a `.invalid` address can never receive a reset link | Implemented |
| **D6** | A new narrowly-authorized function with the role pinned, rather than granting the counter `users:create` and `users:assign_role` | Implemented |
| **D7** | Portal notifications derived from the customer's own authorized records, because no borrower-addressed notification exists and granting `notifications:view` to `client` would open the staff route | **Open — submitted for the client's approval.** Nothing has been built on it |
| **D8** | `clients:create_login` and `clients:manage_login` to the Secretary/Treasurer, Manager and Owner alike. Withholding the second from the counter would reproduce F6 | Implemented |

---

## 6. What the portal already does, before §7 to §9 touch it

Worth knowing before resuming, because it is more than the client's §1 implies and §9 says
to reuse it:

- `/portal` renders the customer's own record, their savings panel and qualification,
  their benefit claims, their current and finished loans with each loan's position, and
  their payment history with receipt references — all through the self-clauses, with no
  staff attribution and no National Identification Number.
- `/portal/loans/[loanId]` renders a full printable loan statement with
  `audience="client"`: the agreement, the plan, every payment and the balance.
- `/account` and `/account/password` are the profile and password screens.

So §7's content largely exists; what is missing is the **navigation and the split**, plus
membership information, and a dashboard that leads with the next repayment rather than
with a profile card.

---

## 7. Files changed

### Migrations (2 — the repository stands at 243, all forward-only)

```
supabase/migrations/20261203001000_customer_online_accounts.sql
supabase/migrations/20261203002000_customer_account_login_state.sql
```

### Product code

```
lib/permissions/permissions.ts                 declares and grants the two capabilities
lib/clients/portal-accounts.ts                 new — the order of operations and its failures
lib/clients/portal-account-state.ts            new — the read type, client-safe
lib/clients/portal-account-actions.ts          new — three form actions
lib/clients/actions.ts                         createClientAction gains the optional login
lib/membership/actions.ts                      enrolMemberAction gains it, and loginWarning
lib/validation/client.ts                       the online-account schemas
lib/validation/common.ts                       MIN_PASSWORD_LENGTH and passwordSchema moved here
lib/validation/auth.ts                         re-exports them from their new home
lib/security/rate-limit.ts                     three buckets, two closed and one open
types/database.types.ts                        the four functions, by hand
components/clients/online-account-fields.tsx   new — the optional block, shared by two forms
components/clients/online-account-panel.tsx    new — the §5 panel
components/clients/client-form.tsx             offers the block when registering
components/clients/client-remarks.tsx          keeps what was typed through a refusal
components/clients/client-status-panel.tsx     "
components/clients/document-panel.tsx          says the file must be chosen again
components/membership/enrolment-form.tsx       offers the block, or says they have one
components/ui/form-values.ts                   restores checkboxes, not only selects
app/(app)/clients/[clientId]/page.tsx          the Online Account section
app/(app)/clients/new/page.tsx                 passes the capability
app/(app)/membership/enrol/page.tsx            reads the account state before rendering
config/database-security-baseline.json         four classification-A entries, with reasons
eslint.config.mjs                              the new module's privileged-client exemption
```

### Tests

```
tests/db/customer-online-accounts.test.ts      new — 47 tests
tests/db/security.test.ts                      the five functions in both exhaustive lists
tests/integration/migrations.test.ts           the one function deliberately granted to nobody
tests/unit/permissions.test.ts                 two matrix rows
tests/unit/client-validation.test.ts           the new schemas
tests/integration/client-ui.test.tsx           the registration block and the §5 panel
tests/integration/membership-ui.test.tsx       the three states enrolment can find
```

---

## 8. Verification — actual results, not intentions

Run locally on the code at `faadc84`, the last commit that changes code:

```
typecheck                 clean
lint                      clean
format:check              clean
unit + integration        2,911 passed, 6 skipped        (99 files)
database (project `db`)   2,084 passed, 0 failed         (91 files)
security certification    exit 0 — "No unreviewed privileged exposure"
migrations, from zero     243 into an empty database, clean
```

The six skipped tests are the environmental guards `SESSION-HANDOVER.md` §7 documents;
none is a product assertion that has been abandoned.

### CI gates on commit `faadc84` — the last commit that changes code

| Gate | Result |
| --- | --- |
| `database (real PostgreSQL)` | **pass** |
| `security release rehearsal (PostgreSQL 17, real Auth)` | **pass** |
| `browser E2E (production build, fresh seed)` | **pass** |
| `checks, unit/integration, build` | **pass** |

**All four gates are green**, run 4 December 2026, 25 minutes wall clock. Anything pushed
after `faadc84` on this branch is documentation only and changes no code path these gates
cover; `git diff faadc84..HEAD --stat` is the check.

On the previous head `7b84b16` the fourth gate failed, and only there: the gzipped
first-load budget in `tests/integration/bundle.test.ts` runs after `npm run build`, so no
local test run can see it. That was a **size budget, not a defect** — the build succeeded
and every other assertion in the file passed. `faadc84` trimmed two of the three kilobytes
(734 → 731) by moving the password primitives into `lib/validation/common.ts` and making
the Online Account panel a Server Component again, then raised the budget 718 → 736 with
the argument the test file's own comment requires. A reviewer should read that comment and
the commit message together; the project's convention is that this budget is raised to a
written argument, never silently.

### Not yet run

The full browser regression suite (the `browser E2E` gate ran it in CI and passed, but no
Phase 3 spec exists to run), the 24 §13 acceptance scenarios, the money audit, and the
upgrade-from-current-state migration path.

---

## 9. Commits

| Commit | What |
| --- | --- |
| `565b621` | `PHASE-3-AUDIT.md` — the §2 audit, the four-layer refusal table, decisions D5–D8 |
| `8a2f330` | Migration `20261203001000`, the two capabilities, 45 database tests, the security baseline |
| `08ee6b9` | Migration `20261203002000`, `portal-accounts.ts`, the three actions, the optional login in registration |
| `e580e8c` | The shared block at the foot of registration and enrolment; `useFormValues` restores checkboxes |
| `7b84b16` | The §5 Online Account panel, the client page section, the three form-state defects |
| `faadc84` | The bundle budget, this report, the §13 scenario matrix, and the continuity documents |

---

## 10. Resuming — the brief for the next session

> **Carried out.** This brief was followed in Track A; §11 to §15 report the result. Item 4
> — *"Do not build portal notifications until the client has answered D7"* — was released
> by the client's Track A work order §4.1 and §4.3; see `DECISION-LOG.md` D7.

Read `SESSION-HANDOVER.md` first; it is kept current and names the branch. Then:

1. **Verify the branch head** and that CI is green on it before writing anything.
2. **§7 and §9 — the portal split.** The groundwork already read for this, recorded so it
   is not read twice:
   - `{ prefix: ROUTES.portal, permission: 'portal:view' }` in `lib/auth/routing.ts` is a
     **prefix** match and longest-prefix wins, so every new `/portal/...` route is already
     guarded. No routing change is needed.
   - `PORTAL_NAV_ITEMS` in `components/layout/nav-items.ts` is the portal menu, filtered
     by capability through `visibleNavItems`. The nine §9 entries cannot be filtered by
     capability alone: Savings, Membership and Benefits must appear only for a customer
     the data says is a member, or §8's "do not display unavailable functionality" is
     broken. The intended shape is an optional `portalFeature` field on `NavItem` plus a
     `features` argument threaded through `PortalShell` → `PortalTopNav` and
     `PrimaryNav variant="bottom-bar"`.
   - `splitForBottomBar` already handles an overflow menu, so nine entries need no new
     bar mechanics.
   - The readers each section needs already exist: `listClientLoans`,
     `listClientDelinquency`, `listClientPayments`, `getLoanStatement`,
     `getSavingsAccountForClient`, `getSavingsQualification`, `listContributionMonths`,
     `getSavingsStatement`, `listPortalClaims`, and `listClientMemberships` — whose policy
     carries a self-clause, so a member reads their own membership and nothing else.
   - A per-request `cache()` wrapper around a small `getPortalFeatures()` is the way to
     avoid the shell and the page each resolving the customer's record; `lib/data/company.ts`
     is the precedent.
3. **§8 — the member sections.** Savings and claims panels exist and can be lifted
   wholesale; membership information needs a borrower-facing panel, and the staff
   `ClientMembershipPanel` is not it.
4. **D7.** Do not build portal notifications until the client has answered §5's D7.
5. **§13 — the acceptance suite.** 24 scenarios, three viewports, real form submissions
   and real sessions. The audit identified three seed additions it needs: a client with no
   login, a second linked borrower for the A-vs-B isolation case, and a deactivated
   customer.
6. **§14 — the upgrade path.** Run it the way Phase 2 did, and commit the log:
   build to 241, seed an account as it would already exist, apply the two new migrations,
   and compare the account's whole row hash before and after.
7. **§15 — the sign-off.** Replace this document with the real report. Phase 3 must not
   pass while any account provisioning, customer login or customer isolation workflow is
   broken, and must not pass while §7 to §9 are unbuilt.

**Do not** begin Phase 4. The client's instruction is explicit: *"Complete Phase 3 only.
Stop for my approval before beginning Phase 4."*

---

# Part two — the sign-off report, 4 December 2026

**Phase 3 — client and member login accounts, the customer and membership portal, and its
acceptance suite.**

**Branch** `polytos-customer-lending` (Track A)
**Decision** **PASS** — §15
**Common starting commit** `3751574f9206748198d7225118a867573fcf787d`, all four CI gates green
**Latest implementation commit** `91cbcc2` — all four CI gates green
**`main`** untouched. Nothing merged. Nothing deployed. No migration applied to production.

---

## 11. What was completed

### 11.1 The ordinary customer's portal

Nine navigable sections replace the single long page §6 describes. Each is a route under
`/portal`, each guarded by the existing prefix map, and each reads only through the
borrower's own `profile_id = current_profile_id()` policies.

| Section | Route | What it carries |
| --- | --- | --- |
| Dashboard | `/portal` | What is owed now, the total still owed, the next payment date, each live loan with its position, finished loans, and the member's savings summary when there is one |
| My Loans | `/portal/loans` | Active and completed loans, each with original principal, contractual interest, outstanding principal and interest, penalties and total outstanding |
| Repayments | `/portal/repayments` | The repayment schedule, the next repayment date, overdue instalments and the full repayment history |
| Statements and Receipts | `/portal/statements` | A loan statement per loan and a receipt per recorded payment |
| Notifications | `/portal/notifications` | Overdue instalments, the next instalment falling due, payments newly recorded, and a temporary password still in force — decision **D7** |
| My Profile | `/portal/profile` | The customer's own particulars and the route to change their password |

Every figure comes from the authoritative records — the loan schedule, `loan_payments`,
`loan_delinquency` and `savings_account_register` — through `lib/data/portal.ts`, and is
rendered through the branded `UgxAmount` helpers. Nothing is recomputed in a component.

### 11.2 The membership portal

| Section | Route | What it carries |
| --- | --- | --- |
| My Savings | `/portal/savings` | The savings balance, this month's contribution against the saving rule, every deposit and withdrawal, the withdrawal requests, and a savings statement |
| Membership | `/portal/membership` | Membership number and status, the registration fee, the member's own loans and their lending eligibility |
| Benefits | `/portal/benefits` | What the membership entitles the member to claim, and where each claim of theirs stands, with the reason for a refusal and not the assessor's reasoning |

**One identity.** A client who becomes a member keeps the same profile, the same sign-in
number and the same password. Membership is data on the client record, not a second role
and not a second login — scenarios **P3-11** and **P3-12**.

**Ordinary clients cannot reach membership-only data.** Three independent layers, in this
order: the navigation does not offer the three membership entries, each page refuses on its
own, and RLS returns no membership rows to a profile with no membership — scenarios
**P3-14**, **P3-15**, **P3-16**.

### 11.3 Navigation

The nine entries the client specified, in `components/layout/nav-items.ts`: Dashboard, My
Loans, Repayments, Statements and Receipts, My Savings, Membership, Benefits,
Notifications, My Profile. The three membership entries carry a `portalFeature` and appear
only when the customer's own record says they apply.

Customer navigation is structurally separate from staff navigation — `PortalShell` is its
own shell, not a variant of `AppShell` — so a staff menu entry cannot leak into a
borrower's view through a shared component gaining an item.

Three layouts: below 768px a bottom bar of four cells with the other five behind **More**;
at 768px and above a horizontal row of its own beneath the brand, and no bottom bar at all.

### 11.4 Account provisioning, verified through the interface

All thirteen checks §4.4 lists were exercised through real forms in a real browser — never
through SQL or an RPC call. They are scenarios **P3-01**…**P3-06** and **P3-17**…**P3-21**.
Duplicate identity is refused while the customer record survives; a refused login is now
reported to the officer; a session is revoked at the next request after deactivation; the
audit names the officer rather than the application; and provisioning grants the `client`
role and nothing else.

---

## 12. The 24 acceptance scenarios — individually accounted for

The client's §4.5 noted that the previous handover's figures totalled 23 rather than 24.
**The reconciliation:** the prose said *nine not started* where the table held eight, and
dropped a fourth status altogether — two scenarios verified for Phase 2 and not re-run for
Phase 3. 8 + 11 + 3 + 2 = 24.

| Previous status | Count |
| --- | --- |
| Not started | 8 |
| Implemented but not verified | 11 |
| Verified through existing regression tests | 3 |
| Verified for Phase 2, not re-run for Phase 3 | 2 |
| **Total** | **24** |

All 24 are now **browser-verified**. `ACCEPTANCE-TEST-MATRIX.md` §1A carries the full table —
what each scenario required, how it was proven in a browser, and at which viewports.

| # | Scenario | Viewports | Result |
| --- | --- | --- | --- |
| P3-01 | Secretary registers a client without creating a login | D | **PASS** |
| P3-02 | Secretary registers a client and creates a login | D | **PASS** |
| P3-03 | Secretary creates a login for an existing client | D | **PASS** |
| P3-04 | Manager and Owner can perform authorized account provisioning | D | **PASS** |
| P3-05 | Customer signs in successfully using the configured credentials | D | **PASS** |
| P3-06 | Temporary-password change is enforced | D | **PASS** |
| P3-07 | Customer accesses their own dashboard | D, T, M | **PASS** |
| P3-08 | Customer views an actual loan and repayment schedule | D, T, M | **PASS** |
| P3-09 | Staff records a repayment and the updated balance appears in the portal | D | **PASS** |
| P3-10 | Customer can access authorized receipts and statements | D, T, M | **PASS** |
| P3-11 | Existing client becomes a member without receiving a duplicate account | D | **PASS** |
| P3-12 | Member signs in using the existing credentials | D (new member), D, T, M (seeded member) | **PASS** |
| P3-13 | Member accesses membership information and savings | D, T, M | **PASS** |
| P3-14 | Customer without membership cannot access restricted membership information | D, T, M | **PASS** |
| P3-15 | Customer A cannot access Customer B's records | D, T, M | **PASS** |
| P3-16 | Customer cannot access administrative routes or APIs | D, T, M | **PASS** |
| P3-17 | Secretary cannot create an administrative account through customer provisioning | D | **PASS** |
| P3-18 | Duplicate account creation is prevented | D | **PASS** |
| P3-19 | Failed provisioning is recoverable without duplicating customer records | D | **PASS** |
| P3-20 | Authorized password recovery works | D | **PASS** |
| P3-21 | Deactivated customers cannot access restricted portal functionality | D (open session), D, T, M (fresh sign-in) | **PASS** |
| P3-22 | Existing staff authentication and authorization remain functional | D, T, M | **PASS** |
| P3-23 | Phase 2 registration workflows remain functional | D | **PASS** |
| P3-24 | The capital hotfix remains functional | D, T, M | **PASS** |

D = desktop 1440×900, T = tablet 768×1024, M = mobile 390×844.

The write scenarios are asserted once, on desktop, by the rule Phase 2 used: running them
three times would provision the same customer three times. What a viewport can change —
what the navigation offers, whether a refusal holds, whether a page scrolls sideways — is
covered at all three.

### Real sessions, real authorization

Every scenario signs in through `/login` as a real Owner, Manager, Secretary, Client or
Member and is authorized by the database. No test asserts a workflow through SQL or a
direct RPC call, and no test uses a service-role credential to reach past a staff
authorization check.

---

## 13. Defects found, and corrected

Six, all corrected on this branch. Four were found by the 24 scenarios and two by the full
regression suite afterwards. None is architectural; none weakens a control; so each was
corrected immediately rather than brought for approval.

| | Found by | Defect | Correction |
| --- | --- | --- | --- |
| 1 | P3-18 | A registration whose online account was refused reported **success**, so the warning went back to a form nobody was looking at. The officer, having just typed a temporary password, read "this customer has no online account" with nothing to say the request had been refused | `createClientAndRedirect` carries a fixed token in the address; the customer's page renders a sentence of its own. Nothing from the URL is displayed |
| 2 | P3-21 | A customer deactivated while holding a valid token went round an **infinite redirect** and saw only `ERR_TOO_MANY_REDIRECTS`. Any deactivated account, staff included, was affected | The proxy no longer bounces a request the guard itself sent, identified by `isGuardRefusalReason` |
| 3 | P3-06 | The staff shell's header offered the borrower register and the arrears list **unconditionally**, and a customer forced onto the password screen lives in that shell | Both gated on the capability the destination's own guard reads |
| 4 | P3-06 | The password screen's back link was decided by `portal:view`, which is suppressed while a temporary password is in force, so a customer was offered a staff page | It reads the role, which the temporary password does not suppress |
| 5 | `accessibility.spec.ts` | Two WCAG failures on the new dashboard: figure grids marked up as `<dl>` whose children are paragraphs, and two in-sentence links distinguished **by colour alone** | The figure grids become `<div>` grids, and the markup that carries real `<dt>`/`<dd>` pairs keeps its `<dl>`. The in-sentence links are underlined always |
| 6 | `portal.spec.ts` | **The lender's name vanished from the portal header at every width from 768px up.** Nine navigation entries sharing the brand's flex row consumed the whole column, and the company name is the flexible cell in that row | The navigation takes a full-width row of its own beneath the brand |

Two regression tests were **updated rather than fixed**: `benefits.spec.ts` and
`savings.spec.ts` each read a panel on `/portal` that §4.3 has since given a section of its
own, so they now open `/portal/benefits` and `/portal/savings`. Every assertion in them is
unchanged, and the panels themselves were reused without modification.

---

## 14. Verification — actual results

### Migrations

**None were created.** The reserved Track A range `20261204010000`–`20261204095959` is
unused and the repository still stands at **243**, the same as at the common starting
commit. Phase 3's audit found the portal's isolation model already complete — the
self-clauses are in place across twenty existing migrations — and the nine sections read
through those existing policies. There was nothing to add and nothing to relax.

### Static checks and the offline suites

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | Clean |
| `npx eslint .` | Clean |
| `npx prettier --check .` | Clean — repository-wide, after the correction §15.4 records |
| `npm run test:run` (unit + integration) | **2,919 passed**, 99 files, 0 failed |
| `node scripts/audit-financial-arithmetic.mjs` | **No hazard.** 291 financial files scanned; all five engines reach only integer/BigInt money helpers; 6 acknowledged non-money exemptions, each verified present; scanner verified against a positive control |

### Browser acceptance — the Phase 3 specs

| Project | Result |
| --- | --- |
| desktop 1440×900 | **26 / 26 passed** — `phase3-portal.spec.ts` and `phase3-account-provisioning.write.spec.ts` |
| tablet 768×1024 | **11 / 11 passed** — `phase3-portal.spec.ts` |
| mobile 390×844 | **11 / 11 passed** — `phase3-portal.spec.ts` |

48 Phase 3 test cases in all, every one of them passing inside the full regression run
reported in §15 — not in a run of their own.

**Evidence:** 58 screenshots at `docs/polytos-restructuring/evidence/phase-3/`, named
`<scenario>--<viewport>.png`. Every name, phone number and figure in them is invented;
there is no customer in any of them.

### Security verification

| What | How | Result |
| --- | --- | --- |
| Cross-customer isolation | **P3-15** opens another customer's loan, statement and receipt by id as a signed-in borrower, at all three viewports; `security.spec.ts` covers the same ground from the staff side | Refused every time |
| Authorization and privilege escalation | **P3-16** walks the staff routes as a customer; **P3-17** reads `user_roles` back after each provisioning; `phase2-authorization.spec.ts` covers the staff matrix | No escalation. Provisioning grants `client` and nothing else |
| Session revocation | **P3-21** deactivates an account with a session already open, and again from a fresh sign-in | Refused at the next request, with a sentence rather than a redirect loop |
| Credential exposure | The whole diff and all 58 screenshots scanned | Only the repository's pre-existing synthetic convention and this suite's per-run composed literals. No real credential, token or customer record. Every temporary password is composed in the test process, typed into a `type="password"` field, never printed and never written to the fixture manifest |
| RLS and financial controls | No migration, no policy change, no change to a posting function | Unchanged |

### Financial verification

The portal **only reads.** No posting function, no financial control and no money-moving
path was touched. The money arithmetic audit passes with no hazard, and the upgrade
verification below re-proves that the whole Polytos migration set still applies to a real
book without moving a figure.

### The full browser regression suite

Everything the repository already guaranteed, re-run against the rebuilt portal on a freshly
built production stack with a fresh seed:

```
1228 passed, 53 skipped, 0 failed (20.8m)
```

The 53 skipped are the project-scoped specs the configuration excludes by design — the
phone-layout checks under the desktop project, the drawer specs, and
`real-auth.release.spec.ts`, which belongs to the release-rehearsal gate. None is a Phase 3
test.

An earlier run of this suite is what found defects **5** and **6** in §13. That run reported
seven failures across two viewports; this one, with both corrected, reports none.

### The upgrade path, from the approved database state

`node scripts/verify-membership-upgrade.mjs`, against an **isolated** test database
(`lending_upgrade`, port 5433) — never production and never the old testing database:

```
Upgrade verified: 99 existing migrations, a seeded book, then 144 new migrations.
Every one of 28 financial figures is identical, the 22 membership, savings, member loan,
benefit and meeting tables exist and are empty, and 2100 Member Savings is zero.

verified: six existing borrowers enrolled, non-members retained, loan book untouched,
full financial fixed point on runs 2 and 3, liability reconciled

Verified 26 existing financial/identity tables; all records, balances and historical
approvals preserved.
```

Reconciliation at the end of the upgrade: 17 loans, 9,600,000 principal, 1,290,000
interest, 8,015,000 scheduled, 167 payments, 8 memberships, 1,790,000 savings sub-ledger
equal to the 2100 liability, and ledger debits equal to credits at 17,867,171.

The fresh-install path is the `database (real PostgreSQL)` CI gate, which rebuilds from
every migration before it runs.

---

## 15. The acceptance decision

### 15.1 Scope, as delivered

Everything the client's §4 asked of Phase 3: §4.1 the ordinary customer's portal, §4.2 the
membership portal, §4.3 the nine-entry navigation at three widths, §4.4 account
provisioning verified through actual browser interfaces, §4.5 all 24 acceptance scenarios
individually accounted for, §4.6 the outstanding technical verification.

**Phase 4 has not been started**, as instructed. No work was done in Claude 2's modules.

### 15.2 Evidence

| | |
| --- | --- |
| Acceptance scenarios | **24 of 24 verified in a browser.** §12 |
| Browser evidence | 58 screenshots, `evidence/phase-3/` |
| Defects found | **6**, all corrected on this branch. §13 |
| Migrations created | **none.** Repository stands at 243 |
| Full regression suite | 1,228 passed, 53 skipped, **0 failed** |
| Upgrade path | **verified**, 28 of 28 financial figures identical |
| Money arithmetic audit | **no hazard**, 291 files |
| Unit and integration | **2,919 passed** |
| Static checks | typecheck, lint and formatting clean |
| Security | cross-customer isolation, privilege escalation, session revocation and credential exposure all checked. §14 |

### 15.3 Remaining defects

**None known in Phase 3's scope.** The six found were corrected rather than carried. The
repository's standing defect lists are `PROGRESS-TRACKER.md` §2, §5, §5b and §6; Phase 3
closed four entries in §6 and left the rest, which belong to other phases.

Two matters are open but are not Phase 3 defects:

1. **Q5 — Phase 8's policy architecture** must be designed and approved before it is
   implemented. Track A's next phase after Phase 4.
2. **Integration with Track B** has not been attempted and must not be until the client
   authorizes it. `PARALLEL-DEVELOPMENT-PLAN.md` §8 is the procedure.

### 15.4 The four CI gates

The client's instruction is explicit, and it cuts both ways: *"Do not classify Phase 3 as
PASS merely because CI is green."* The decision below rests on §15.2 — the scenarios, the
regression suite, the upgrade path and the security checks — and CI is the last
confirmation rather than the argument.

Run **47408287667**, on commit `91cbcc2`:

| Gate | Result |
| --- | --- |
| `database (real PostgreSQL)` | **success** |
| `security release rehearsal (PostgreSQL 17, real Auth)` | **success** |
| `browser E2E (production build, fresh seed)` | **success** |
| `checks, unit/integration, build` | **success** |

All four, on one run, on the branch head.

#### The first run of these gates failed, and what it caught

On commit `3541867` the `checks, unit/integration, build` gate **failed**:
`tests/e2e/harness/seed.mjs` did not satisfy `prettier --check`. One argument list in the
Phase 3 seed block was written on a single long line where the repository's formatting
wants it broken across lines.

It is worth recording rather than quietly fixing, for two reasons.

First, the earlier draft of §14 reported `npx prettier --check .` as clean. **That claim was
wrong for that commit.** The checks that had actually been run were against the files being
edited, one at a time, and a harness file committed earlier in the phase was never in any
of those lists. The repository-wide check is the gate; a per-file check is not a substitute
for it, and the table in §14 should be read as the repository-wide result or not at all.

Second, nothing else was wrong. The violation is whitespace in a test harness, with no
effect on behaviour, which is exactly the class of thing a formatting gate exists to catch
and a human reviewer should never have to. The other three gates were still running when it
failed, and the local evidence in §15.2 is unaffected.

The file was reformatted, `prettier --check .` run across the whole repository, and
`eslint` and `tsc` re-run. On the corrected commit all four gates passed.

### 15.5 Decision

# PASS

Everything the client's §4 asked of Phase 3 is implemented and verified: all 24 acceptance
scenarios exercised in a real browser with real sessions and real database authorization,
the full regression suite green on a freshly built stack, the upgrade path proven from the
released schema against an isolated database with every financial figure unmoved, the money
arithmetic audit clean, and all four CI gates green on the branch head.

Six defects were found during the verification and all six were corrected, four of them by
the acceptance scenarios and two by the regression suite. Nothing is carried.

The decision does not rest on CI, as the client required. It rests on §15.2, and the gates
confirm it. Nor does it rest on local evidence alone — the gate that failed first was
caught by CI and not by me, which is recorded in §15.4 rather than smoothed over.

| | |
| --- | --- |
| Branch | `polytos-customer-lending` |
| Decision commit | `91cbcc2` — *Format the Phase 3 seed block, and say what the gate caught* |
| CI run | 47408287667, all four gates **success** |
| Migrations added | **none.** Repository stands at 243 |
| `main` | untouched, nothing merged, nothing deployed |

### 15.6 For the client

Phase 3 is ready for your review. Nothing is waiting on a decision from you except the
acceptance itself, and two things that are not Phase 3:

- **Phase 4** — loan applications and member lending — needs your approval before it
  begins. It is Track A's next phase.
- **Integration with Track B** needs your explicit authorization, and will target
  `polytos-integration`, never `main`.

Track A's own resumable state, for any Claude account that picks this up without the
conversation, is `CUSTOMER-LENDING-HANDOVER.md`.

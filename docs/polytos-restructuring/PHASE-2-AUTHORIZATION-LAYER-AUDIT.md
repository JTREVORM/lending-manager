# Phase 2 §2.3 — the eight authorization layers, audited

**Branch** `ccr-0c30cbdc-1gvsu9` · **Programme** POLYTOS restructuring, Phase 2
· **Status** Implemented; browser layer verification in progress

---

## 0. What this document is for

The client's §2.3 asks for an audit of eight places where this system decides
whether somebody may do something, and states the rule that makes the audit
necessary rather than merely thorough:

> Adding navigation links without correcting backend authorization is
> unacceptable. Similarly, granting backend permissions without exposing the
> required interface is incomplete. Do not use elevated service-role
> credentials to bypass legitimate staff authorization.

That rule is a description of how this programme's defects actually behave. A
capability in this codebase is checked in up to eight independent places, and
**a correction applied to fewer than all of them produces a system that is
either insecure or unusable, and in both cases passes its tests.** Phase 2 hit
this twice in one afternoon, documented in §3 below.

So the audit is organised by capability rather than by layer: for each of the
six capabilities Phase 2 moved, every one of the eight layers is named, located
in the source, and shown to agree. A layer that needed no change is recorded as
*unchanged, and why* — an unexamined layer and a layer that is correctly
untouched look identical in a diff, and only one of them is safe.

---

## 1. The eight layers, and what each one actually is

| # | Layer | Where it lives | What it decides | What it cannot do |
|---|-------|----------------|-----------------|-------------------|
| 1 | Role → permission grant | `lib/permissions/permissions.ts`, mirrored into `public.role_permissions` | Whether the capability is held at all | Nothing by itself; it is only data the other layers read |
| 2 | Navigation visibility | `components/layout/nav-items.ts`, filtered by `canReachNavItem` | Whether the person is *offered* the action | Protect anything — hiding a link does not close a URL |
| 3 | Route guard | `lib/auth/routing.ts` (`ROUTE_PERMISSIONS`, the prefix floor) and `guardPage` / `guardPermission` / `guardReportPage` in each `page.tsx` | Whether the URL opens | Stop a server action, which is a separate HTTP request |
| 4 | Server action | `requirePermission` / `requireAnyPermission` in `lib/*/actions.ts` | Whether the submission is accepted by the application | Stop anything that reaches PostgREST directly |
| 5 | Database function | `SECURITY DEFINER` functions, `set search_path = ''` | Whether the operation is performed | Stop a direct table write that bypasses the function |
| 6 | RLS policy | `pg_policies` on each table | Whether the row may be written or read at all | Distinguish *refused* from *no such row* — see §4 |
| 7 | Form availability | the `page.tsx` / component that renders (or declines to render) the form | Whether there is anything to submit | Protect anything; same as layer 2 |
| 8 | Successful browser submission | only observable in a browser | Whether a real person pressing a real button achieves the business outcome | — |

Two observations worth keeping, because they explain the shape of every defect
in this programme:

- **Layers 2 and 7 protect nothing.** They are usability, not security. A
  change that touches only these produces a link that leads to a refusal.
- **Layers 1, 3, 4, 5 and 6 are each sufficient to refuse and none is
  sufficient to permit.** A change that touches only these produces a
  capability nobody can reach. The client's §2.3 names both failures because
  this codebase has produced both.

---

## 2. The audit, capability by capability

Layer 1 is verified live rather than from source. Against the browser harness
database (`lending_e2e`, every migration applied):

```
select permission_key from public.role_permissions
 where role_key = 'secretary_treasurer' and permission_key in (...);

 clients:create
 guarantors:create
 guarantors:link
 guarantors:update
 loans:cancel_draft
 membership:create          -- all six present

select role_key, count(*) from public.role_permissions group by role_key;

 client               =   3
 secretary_treasurer  =  60
 manager              =  97
 owner_admin          = 130
```

And the withheld list, run as the same query, returns **no rows** for
`loans:approve`, `loans:cancel`, `users:manage`, `roles:assign`,
`membership:manage_status`, `membership:manage_policies`, `capital:register`
and `settings:manage`. Six capabilities moved; nothing else did.

### 2.1 `clients:create` — register a customer

| # | Layer | Location | State |
|---|-------|----------|-------|
| 1 | Grant | `permissions.ts`; migration `20261203000100` | **Changed** — granted to `secretary_treasurer` |
| 2 | Navigation | `nav-items.ts:282` `requires: ['clients:create']` | Unchanged — the entry was always there, which is why the defect was visible |
| 3 | Route guard | `app/(app)/clients/new/page.tsx` → `guardPermission` | Unchanged — reads layer 1, so the grant is what opened it |
| 4 | Server action | `lib/clients/actions.ts:84` `requirePermission('clients:create')` | Unchanged — same reason |
| 5 | DB function | none; the insert is a direct table write | n/a |
| 6 | RLS | `clients_insert_with_permission` (INSERT), `client_identities_insert_with_permission` (INSERT) | Unchanged — the policy reads `user_has_permission('clients:create')`, resolved per call |
| 7 | Form | `clients/new/page.tsx` renders unconditionally once layer 3 admits | Unchanged |
| 8 | Browser | `phase2-secretary-registration.write.spec.ts` P2-01 | **New** |

The client number is still minted by a database trigger, not chosen by the
caller — asserted at layer 8 and in `tests/db/phase2-registration-authorization.test.ts`.
That was the control the old restriction was really protecting, and it is
untouched.

### 2.2 `guarantors:create`, `guarantors:update`, `guarantors:link`

| # | Layer | Location | State |
|---|-------|----------|-------|
| 1 | Grant | migration `20261203000100` | **Changed** — all three granted |
| 2 | Navigation | `nav-items.ts:878` `requires: ['guarantors:create']` | **Changed** — a "Register a Guarantor" entry added; there was none |
| 3 | Route guard | `app/(app)/guarantors/new/page.tsx`, `guarantors/[guarantorId]/edit/page.tsx`, `loans/[loanId]/application/page.tsx`, `clients/[clientId]/page.tsx` | Unchanged |
| 4 | Server action | `lib/guarantors/actions.ts:57`, `:189`, `:280`, `:341` | Unchanged |
| 5 | DB function | `guarantors_guard_privileged_columns`, `client_guarantors_guard_detach` | Unchanged |
| 6 | RLS | `guarantors_insert/update_with_permission`, `guarantor_identities_insert/update_with_permission`, `client_guarantors_insert/update_with_permission` | Unchanged |
| 7 | Form | **Changed** — `app/(app)/guarantors/page.tsx` now renders a `Register guarantor` action when the reader holds `guarantors:create` |
| 8 | Browser | `phase2-secretary-registration.write.spec.ts` P2-03 | **New** |

Layer 7 is the whole of why this capability needed more than a grant. The
guarantor directory told the reader to *"search before registering someone
new"* and offered no way to register one: `/guarantors/new` was reachable only
from a client's own page, with a `clientId` in the query string. Granting the
capability without that change would have been §2.3's second failure exactly —
*"granting backend permissions without exposing the required interface is
incomplete"*.

**`guarantors:link` is not `guarantors:release`.** `link` is a directory
association between a person and a borrower. `release` discharges a guarantee
on a live loan — money already out of the door — and remains withheld, asserted
in `tests/db/rls-clients.test.ts`. The two are separate capabilities on
separate tables (`client_guarantors` vs `loan_guarantors`) and the grant does
not reduce security behind disbursed money.

### 2.3 `membership:create` — enrol a member

| # | Layer | Location | State |
|---|-------|----------|-------|
| 1 | Grant | migration `20261203000100` | **Changed** |
| 2 | Navigation | `nav-items.ts:356` `requires: ['membership:create']` | Unchanged |
| 3 | Route guard | `app/(app)/membership/enrol/page.tsx` | Unchanged |
| 4 | Server action | `lib/membership/actions.ts:111`, `:220`, `:460`, `:529` | Unchanged |
| 5 | DB function | `enrol_member`, `record_membership_fee`, `open_savings_account`, `issue_membership_consent_code`, `redeem_membership_consent_code`, **`memberships_guard_transition`** | **Changed** — migration `20261203000200`; see §3.1 |
| 6 | RLS | `memberships_insert_with_permission`, `membership_terms_acceptances_insert` | Unchanged |
| 7 | Form | `membership/enrol/page.tsx` | Unchanged — and already correct for §2.7; see §4 |
| 8 | Browser | `phase2-secretary-registration.write.spec.ts` P2-04/05/06 | **New** |

### 2.4 `loans:cancel_draft` — abandon a draft application

A capability that did not previously exist (decision D1), so every layer is new
or changed.

| # | Layer | Location | State |
|---|-------|----------|-------|
| 1 | Grant | `permissions.ts`; migration `20261203000100` | **New** — declared, and granted to Secretary, Manager and Owner |
| 2 | Navigation | none — this is a control on a loan, not a destination | n/a |
| 3 | Route guard | `app/(app)/loans/[loanId]/page.tsx` passes `canCancelDraft` | **Changed** |
| 4 | Server action | `lib/loans/actions.ts:540` `requireAnyPermission(['loans:cancel','loans:cancel_draft'])` | **Changed** |
| 5 | DB function | `cancel_loan` (migration `20261203000100`) **and** `loans_guard_transition` (migration `20261203000300`) | **Changed** — see §3.2 |
| 6 | RLS | `loans_update_with_permission` | Unchanged — the policy admits the update; the guard decides the transition |
| 7 | Form | `components/loans/loan-lifecycle-panel.tsx` — the cancel form now renders for a draft on either capability, and for a submitted application on `loans:cancel` alone | **Changed** |
| 8 | Browser | `phase2-secretary-registration.write.spec.ts` P2-07; `phase2-authorization.spec.ts` P2-13c | **New** |

Layer 4 is deliberately the *looser* of the two checks. This layer holds a form
submission, not a row: it does not know the loan's status without a second
read, and that read would race the one `cancel_loan()` performs under a row
lock. The split is enforced where the status is known, which is layer 5.

---

## 3. The two defects this audit found, both of the same shape

Both were found by running the browser and the database tests, not by reading
the code, and both are worth recording because the shape will recur in every
remaining phase.

### 3.1 `enrol_member()` passed, then the trigger refused

Granting `membership:create` was not enough to enrol anybody.
`enrol_member()` step 4 performs `update public.memberships set status =
'active'`, which fires `memberships_guard_transition()`, which demanded
`membership:manage_status` — **a capability that also suspends and terminates
memberships**. So the counter could create a membership and not finish one, and
the error message named a capability nobody intended them to have.

Fixed in `20261203000200` by admitting `membership:create` for the
`pending → active` transition alone, and only there. Safe because the guard a
few lines above already refuses that transition unless
`membership_fee_is_posted()` and `membership_terms_are_accepted()` — so a
Secretary who activates a membership has demonstrably taken the fee and
witnessed the acceptance, both recorded. That is a stronger control than the
role check it replaces, because it binds the Manager and the Owner too.

Every other transition — `active → suspended`, `→ withdrawn`, `→ deceased` —
still takes `membership:manage_status`, which the Secretary does not hold.
Asserted in `tests/db/memberships.test.ts` and `membership-enrolment.test.ts`.

### 3.2 `cancel_loan()` passed, then the trigger refused

The identical shape, found an hour later. `cancel_loan()` was corrected in
`20261203000100` to accept `loans:cancel_draft` for a draft, and the Secretary
was still refused — because `loans_guard_transition()` re-checks the transition
independently and knew only `loans:cancel`.

Fixed in `20261203000300`. **The duplication between function and trigger is
deliberate and correct**: the trigger is what makes the function's check
unbypassable by a direct table write, which is layer 5 doing its job. What was
missing was not the removal of the duplication but the second half of the
change.

### 3.3 What to do about it in later phases

A capability that governs a *state transition* is checked twice in this system
— in the function that performs it and in the trigger that guards the table.
**Search both before declaring a capability change complete:**

```
grep -rln '<capability>' supabase/migrations/   # every historical definition
psql -c "select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and p.prosecdef and p.prosrc ~ '<capability>'"
```

The second query is the reliable one, because it reads what is actually
installed rather than what the migrations say. It is how §3.2 was found.

---

## 4. Layer 6 does not raise — it filters

A finding that cost three test rewrites and belongs in every later phase's
notes.

**An UPDATE refused by RLS does not raise an error. It updates zero rows and
reports success.** So a test shaped like this passes for the wrong reason:

```ts
const result = await asUser(secretary, `update public.memberships set status = 'suspended' ...`);
expect(result.ok).toBe(false);   // never true: ok is true, rowCount is 0
```

Three Phase 2 tests were written this way, and one of them had been "passing"
since Phase 1 while asserting nothing. The correct shape reads the row back
**inside the same transaction**, which on this harness means `asUserScript`
rather than `asUser` — `asUser` rolls back after each call, so a separate
`queryOne` sees nothing:

```ts
const after = await asUserScript(secretary, [
  `update public.memberships set status = 'suspended' where id = '...'`,
  `select status from public.memberships where id = '...'`,
]);
expect(after.rows.at(-1)?.status).toBe('active');   // unchanged
```

A refusal that must be *explained* to a person has to come from layer 4 or 5,
which raise. Layer 6 is the floor that makes the other layers unbypassable, and
it is silent by design.

---

## 5. §2.4 — the silent redirects, and what replaced them

The defect: `guardPage` and `guardPermission` both ended a refusal with
`redirect(landingPathFor(context))`. A member of staff who followed a visible
link to an operation they could not perform arrived back on the dashboard with
no message, no indication that anything had been refused, and no way to tell
*"you may not do this"* from *"this did not work"*. The client's §2.4:

> Users should not be shown navigation links to operations they cannot access.
> Where access is legitimately restricted, provide an appropriate explanation
> rather than silently redirecting the user to the dashboard.

Both halves were implemented, and they are different work:

**The first half — do not offer what cannot be reached.** Enforced by a test
rather than by inspection. `tests/integration/nav-guard-agreement.test.ts`
walks all four levels of the navigation rail, reads each destination's
`page.tsx` for the capabilities its guards actually require, and asserts that
`{item.permission} ∪ item.requires` covers `{route floor} ∪ {page guards}`. It
is proven non-vacuous: removing `requires: ['clients:create']` from the New
Client entry makes it fail with

```
New Client -> /clients/new needs 'clients:create', but the entry declares only [clients:view]
```

This is the layer-2/layer-3 disagreement of §2.3, caught in CI, for every entry
in the rail and every entry added in the eight phases still to come.

**The second half — explain the refusal.** `app/(app)/no-access/page.tsx`. It
names what was refused, names which roles hold the capability (via
`rolesHolding()`, filtered to staff roles, so the reader is told who to ask),
and carries the capability key in monospace for support. It is reached through
`noAccessPath(pathname, permission)`.

Three details that matter:

- `/no-access` is guarded by `account:view`, the loosest capability in the
  table, and is first in `ROUTE_PERMISSIONS`. A refusal page that could itself
  be refused would loop. Asserted in `nav-guard-agreement.test.ts`.
- `guardPage` keeps `signInRedirectPath(pathname, 'no_roles')` as a fallback
  when the refused path *is* `/no-access` — the loop-proof base case.
- The `from` parameter is sanitised through `safeNextPath` because it is
  rendered, and `need` is validated through `isPermission`.

---

## 6. §2.3's last sentence — service-role credentials

> Do not use elevated service-role credentials to bypass legitimate staff
> authorization.

Nothing in Phase 2 uses `SUPABASE_SECRET_KEY` to perform an operation on a
member of staff's behalf. The six capabilities resolve through
`public.user_has_permission()` against the signed-in session at every layer
that checks, and the browser acceptance tests sign in as real accounts over the
real auth path.

SQL appears in the Phase 2 browser specs for exactly two purposes, both of them
declared in the file's own header: reading back what a form claimed to have
written, and putting the membership policy into a state the interface has no
screen for (§2.7's inactive configuration). Neither is the act under test. The
client's §2.5 — *"Do not bypass the browser form using direct SQL or RPC
calls"* — is the right instruction, and it is worth saying why: bypassing the
form is exactly how the original defect survived 2,584 passing tests.

---

## 7. Why existing staff accounts need nothing done to them

§2.9 requires that *"existing staff accounts automatically receive the intended
corrected role permissions without being deleted or recreated"*.

They do, and not by a data migration. `public.user_has_permission(key)` resolves
`user_roles ⋈ role_permissions` **at call time**. A grant added to a role is
therefore held by every account carrying that role from the moment the
migration commits — no row in `user_roles` is read, written or touched.

This is asserted rather than argued:
`tests/db/phase2-registration-authorization.test.ts` resolves all six
capabilities through `user_has_permission()` as a real pre-existing Secretary
session, and checks that the account's `id`, `created_at` and role count are
unchanged afterwards.

Both migration paths required by §2.9 were run, and their logs are committed.

| Path | Database | What was applied | Result | Log |
|------|----------|------------------|--------|-----|
| Built from zero | `lending_fresh` | all 241 migrations into an empty database | Clean. All six grants present; **zero** privileged capabilities on the role; `witness_candidates`, `medical_benefit_consumed`, `cancel_loan` and `memberships_guard_transition` all `SECURITY DEFINER` with `search_path=""` | `evidence/phase-2/migration-fresh-database.log` |
| Upgrade from the pre-Phase-2 state | `lending_upgrade236` | the 236 migrations that existed before Phase 2, then a Secretary/Treasurer account seeded as it would already exist, then the five Phase 2 migrations on top | Clean. The account’s **whole row hash is identical** before and after; its role assignments are unchanged (1 → 1); capabilities on the role went 54 → 60; impersonating that pre-existing `auth.uid()`, `user_has_permission()` returns true for all six new capabilities and false for `loans:approve`, `users:assign_role`, `capital:verify`, `settings:update` and `payments:reverse` | `evidence/phase-2/migration-upgrade-path.log` |
| Browser harness | `lending_e2e` | all 241, then the synthetic seed | Clean; both guard functions carry the new capabilities | the Phase 2 browser run |

The second row is the one §2.9 actually asks for, and it is worth being precise
about why the row hash matters. It is `md5(profiles.*::text)` — every column of
the account, not a count. An identical hash across the upgrade means the
account was not deleted, not recreated, not re-timestamped and not rewritten in
any column, and nonetheless resolves the corrected capabilities afterwards.
That is the whole claim, proved by construction rather than argued.

No migration was applied to production. No historical migration was edited.

---

## 8. Layer-by-layer verification status

| # | Layer | Verified by | Status |
|---|-------|-------------|--------|
| 1 | Role grants | `tests/unit/permissions.test.ts`, `tests/db/permissions.test.ts`, live query above | **Verified** |
| 2 | Navigation | `tests/integration/nav-guard-agreement.test.ts`, `tests/integration/navigation.test.tsx` | **Verified** |
| 3 | Route guards | `nav-guard-agreement.test.ts`, `tests/unit/auth-redirects.test.ts` | **Verified** |
| 4 | Server actions | `tests/integration/*`, typecheck | **Verified** |
| 5 | DB functions | `tests/db/phase2-registration-authorization.test.ts`, `memberships.test.ts`, `membership-enrolment.test.ts`, `rls-loans.test.ts`, `security-definer-surface.test.ts` | **Verified** |
| 6 | RLS | `tests/db/rls-clients.test.ts`, `rls-loans.test.ts`, `membership-hardening.test.ts` | **Verified** |
| 7 | Form availability | `phase2-authorization.spec.ts` P2-F6 (asserts the form, not merely a 200), and P2-15 over all 120 destinations the rail offers | **Verified** |
| 8 | Browser submission | `phase2-secretary-registration.write.spec.ts` — registration, guarantor, enrolment, fee, savings and draft, all through the form | **Verified** |

All eight are verified. The browser run of 3 December 2026 — **1,180 passed,
53 skipped, 0 failed**, of which 55 are this phase's own across three viewports
— is what moved layers 7 and 8, and the client's exit bar is met: no critical
Secretary registration workflow remains broken.

### What layers 7 and 8 found that the other six could not

This is the part worth carrying into later phases. Layers 1 to 6 were green
while all three of the following were true, and each was found by a browser:

1. **The client and guarantor forms discarded every answer on a refusal.** No
   layer decides this. It is not an authorization question at all — the
   submission was correctly refused — and layers 1 to 6 were right about it.
2. **The enrolment screen said there was nobody to witness, which was untrue.**
   Layer 6 did this: the RLS policy on `profiles` filtered every row for the
   newly granted role, and a filtered read is a *successful* read that returns
   nothing. Layer 5 was never reached, and nothing erred.
3. **The membership record rendered the error boundary.** Layer 5 disagreed
   with itself: the function the page called admitted `benefits:view`, and the
   function *it* called demanded a decision capability. Only something that
   opened the page could see the two answers conflict.

The first is invisible to every layer. The second is a layer behaving exactly
as designed, producing a falsehood on the screen. The third is one layer
contradicting itself one call deeper. None of the three is reachable by
auditing a layer in isolation, which is the case for the client's §3.3 in one
paragraph.

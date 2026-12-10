# Polytos — roles and permissions

Taken from the source: `src/lib/permissions/roles.ts`, `src/lib/permissions/permissions.ts`, `src/lib/auth/routing.ts` and the database's `public.role_permissions`. The preview enforces the same TypeScript matrix for page access and navigation; database RLS is not emulated by the demo (see the compatibility register).

## Roles (src/lib/permissions/roles.ts)

| Key | Label | Rank | Staff |
| --- | --- | --- | --- |
| client | Client | 10 | no |
| secretary_treasurer | Secretary / Treasurer | 30 | yes |
| manager | Manager | 50 | yes |
| owner_admin | Owner / Administrator | 70 | yes |

A person with no role has no access (never defaulted to client). Effective role = highest rank held.


Four roles, 134 named capabilities, three enforcement layers, one source of
truth mirrored in two places that a test holds together.

The full grid is in [`generated/04-permission-matrix.md`](generated/04-permission-matrix.md).
A second, human-written account with the business reasoning per capability is in
`docs/polytos-restructuring/ROLE-PERMISSION-MATRIX.md`.

## The four roles

| Key | Label | Rank | Staff? | Capabilities | What they are for |
| --- | --- | --- | --- | --- | --- |
| `client` | Client | 10 | no | 3 | A borrower or member. Reaches the portal and their own account. Nothing else |
| `secretary_treasurer` | Secretary / Treasurer | 30 | yes | 63 | The counter. Registers customers and guarantors, records payments, moves the money, counts the till. Approves nothing |
| `manager` | Manager | 50 | yes | 100 | Supervises lending: approves loans, verifies, applies penalties, reads reports |
| `owner_admin` | Owner / Administrator | 70 | yes | 133 | Full control: business settings, user management, the audit trail, hand-posted corrections |

The Owner/Administrator holds 133 of 134. The one they do not hold is
`portal:view`: the borrower portal is for borrowers, and a staff account must
not be able to open it.

## How roles are stored, and why

A **lookup table** (`public.roles`) plus an **assignment table**
(`public.user_roles`) — not a PostgreSQL `enum`, and not a `role` column on
`profiles`. The reasoning, from `lib/permissions/roles.ts`:

- A column on `profiles` permits one role per person and records nothing about
  who granted it or when. For a financial system, *"who gave this person the
  ability to approve loans, and when"* is an audit question that must be
  answerable.
- An `enum` needs `ALTER TYPE` to add a role, can never drop a value, and
  carries no metadata — no label, no rank, no "is this a staff role".
- The lookup-plus-assignment pair makes a new role an `INSERT`, gives each role
  its own label, rank and flags, records `granted_by` and `granted_at` on every
  assignment, and enforces referential integrity with a foreign key. Several
  roles per person are representable, which the business does not need today
  but which costs nothing to allow.

`rank` is deliberately **not** used to decide permissions. It is used for
exactly two narrow things: ordering roles in the interface, and the rule that
an administrator may not assign a role outranking their own
(`current_user_max_rank()`).

## Capabilities, not role comparisons

Authorisation is expressed as named capabilities — `users:create`,
`loans:approve`, `agency:verify_high_value` — never as `role === 'owner_admin'`
scattered through components. When the business decides a Manager may reset
passwords, that is one line in the matrix rather than a hunt through every
screen for role checks that happened to encode the old rule.

Two properties worth keeping:

- **Grants are explicit, never derived from rank.** A Manager outranks a
  Secretary/Treasurer but does not automatically receive every capability a
  future Owner-only feature adds. Each role's grants are listed by hand, so a
  new permission is held by *nobody* until somebody decides who should have it.
- **Multiple roles are additive.** The effective set is the union of every held
  role's grants. There are no deny rules, so adding a role can only widen
  access.

A person with **no** role has no access at all — never a default `client`. An
unassigned account is an incomplete one.

## The three enforcement layers

```
1. proxy.ts            cheap token check; refreshes the session, redirects anonymous visitors
2. Server Components   guardPage / guardPermission, from a per-request database read
   Server Actions      requirePermission, re-checked on every action
3. Row Level Security  the boundary — every policy written against user_has_permission(...)
```

Each is useful alone and **none is sufficient**. A caller holding a valid token
can skip layers 1 and 2 entirely by calling the Supabase REST API directly, so
layer 3 is the real boundary. Layers 1 and 2 make the application *behave*
correctly; the database makes it *safe*.

Why layer 2 reads the database every request rather than trusting the JWT: the
token says who signed in. It does not say whether that account is still active,
what roles it holds now, or whether an administrator revoked something a minute
ago. A token issued an hour ago asserts an hour-old truth. Since Phase 18 this
is one round trip — `public.current_session_context()` — rather than three
serial queries, which mattered because the database is in `eu-west-1` and the
application in `iad1`.

## The database side

```sql
public.user_has_permission(p_permission_key text) returns boolean
  -- security definer, stable, set search_path = ''
  -- true when the authenticated, ACTIVE user holds a role granting this capability
  -- false for an unknown key, an inactive account, or no session

public.current_user_permissions() returns text[]
  -- every capability the current user holds, for the one-round-trip session read

public.current_profile_id()        -- the acting profile, or null
public.current_user_max_rank()     -- the ceiling on what this user may grant
public.user_has_role(...)          -- role-level check, where a policy needs one
```

Both permission functions are `revoke all ... from public, anon, authenticated`
— they are called *inside* policies and definer functions, not by clients.

Migration `20261002000100_permission_matrix.sql` mirrors
`lib/permissions/permissions.ts` into `public.role_permissions`, and a database
test asserts the two representations are identical. **A permission added in
TypeScript without the migration, or vice versa, fails the build.** That test
is in the excluded test tree — see `00-PACKAGE-MANIFEST.md`.

## Refusals are explained, except to customers

`lib/auth/guard.ts` sends a refused member of staff to `/no-access`, which
names the capability they lack and which roles hold it. That exists because of
a real demonstration failure: a Secretary/Treasurer clicked a visible menu
entry, was redirected to the dashboard with nothing on screen having changed,
and reasonably concluded the account was broken.

A borrower who types `/clients` is sent to the portal instead, not to
`/no-access`. Sending them there would be an information disclosure — the
refusal page names the internal authorization model — and it would be wrong
twice over, because a customer is not a member of staff who has hit the edge of
their remit.

`/no-access` itself is guarded by `account:view`, which every role including
`client` holds. It must stay the loosest capability in the route table: if the
refusal page could itself be refused, the guard would redirect to it, be
refused, and redirect again.

## Forced password change

An account in forced-password-change state keeps a **minimal recovery
identity** and no business permissions. `requireAuth` and `requirePermission`
reject it; `current_profile_id()` and the Data API request gate independently
withhold business access on the next request, without waiting for the JWT to
expire. See `docs/POLYTOS-FORCED-PASSWORD-SECURITY.md`.

## Adding a capability

1. Add the key to `PERMISSIONS` in `lib/permissions/permissions.ts`.
2. Add it to each role that should hold it in `ROLE_PERMISSIONS` — by hand.
3. Write a migration inserting the same `(role_key, permission_key)` rows into
   `public.role_permissions`.
4. Write the RLS policy or the `SECURITY DEFINER` check that consumes it.
5. Add the route to `ROUTE_PERMISSIONS` in `lib/auth/routing.ts` if it guards a
   page. Longest prefix wins, so a narrower child route must be listed *above*
   its parent.
6. Re-check the capability inside the Server Action. The page guard is not
   enough.

---


# Role and permission matrix

`134` named capabilities, `4` roles. Generated from `lib/permissions/permissions.ts`, which migration `20261002000100` mirrors into `public.role_permissions`; a database test asserts the two representations are identical.

Grants are **explicit, never derived from rank** — a new capability is held by nobody until somebody lists it. Multiple roles are additive (union of grants, no deny rules).

| Capability | Client | Secretary / Treasurer | Manager | Owner / Admin |
| --- | --- | --- | --- | --- |
| `account:update` | ✅ | ✅ | ✅ | ✅ |
| `account:view` | ✅ | ✅ | ✅ | ✅ |
| `agency:commission_exception` | · | · | · | ✅ |
| `agency:correct` | · | · | ✅ | ✅ |
| `agency:float_trade` | · | ✅ | ✅ | ✅ |
| `agency:provider_approval` | · | · | · | ✅ |
| `agency:provider_registration` | · | · | ✅ | ✅ |
| `agency:providers` | · | · | · | ✅ |
| `agency:reconcile` | · | · | ✅ | ✅ |
| `agency:reports` | · | ✅ | ✅ | ✅ |
| `agency:reverse` | · | · | ✅ | ✅ |
| `agency:reverse_cross_day` | · | · | · | ✅ |
| `agency:settlements` | · | · | ✅ | ✅ |
| `agency:variance_adjustment` | · | · | · | ✅ |
| `agency:verify` | · | · | ✅ | ✅ |
| `agency:verify_high_value` | · | · | ✅ | ✅ |
| `agency:write` | · | ✅ | ✅ | ✅ |
| `audit:view` | · | · | · | ✅ |
| `beneficiaries:manage` | · | ✅ | ✅ | ✅ |
| `beneficiaries:verify` | · | · | ✅ | ✅ |
| `beneficiaries:view` | · | ✅ | ✅ | ✅ |
| `benefits:approve` | · | · | · | ✅ |
| `benefits:assess` | · | · | ✅ | ✅ |
| `benefits:claim` | · | ✅ | ✅ | ✅ |
| `benefits:pay` | · | · | ✅ | ✅ |
| `benefits:view` | · | ✅ | ✅ | ✅ |
| `branches:create` | · | · | · | ✅ |
| `branches:update` | · | · | ✅ | ✅ |
| `branches:view` | · | ✅ | ✅ | ✅ |
| `capital:record` | · | · | ✅ | ✅ |
| `capital:reverse` | · | · | · | ✅ |
| `capital:verify` | · | · | · | ✅ |
| `capital:view` | · | · | ✅ | ✅ |
| `clients:archive` | · | · | · | ✅ |
| `clients:blacklist` | · | · | · | ✅ |
| `clients:create` | · | ✅ | ✅ | ✅ |
| `clients:create_login` | · | ✅ | ✅ | ✅ |
| `clients:documents` | · | · | ✅ | ✅ |
| `clients:link_auth` | · | · | · | ✅ |
| `clients:manage_login` | · | ✅ | ✅ | ✅ |
| `clients:remarks_create` | · | · | ✅ | ✅ |
| `clients:remarks_view` | · | ✅ | ✅ | ✅ |
| `clients:status` | · | · | ✅ | ✅ |
| `clients:update` | · | ✅ | ✅ | ✅ |
| `clients:view` | · | ✅ | ✅ | ✅ |
| `clients:view_nin` | · | · | ✅ | ✅ |
| `collateral:manage` | · | ✅ | ✅ | ✅ |
| `collateral:view` | · | ✅ | ✅ | ✅ |
| `dashboard:view` | · | ✅ | ✅ | ✅ |
| `delinquency:view` | · | ✅ | ✅ | ✅ |
| `deposits:create` | · | ✅ | ✅ | ✅ |
| `deposits:reverse` | · | · | · | ✅ |
| `deposits:verify` | · | · | ✅ | ✅ |
| `deposits:view` | · | ✅ | ✅ | ✅ |
| `expenses:approve` | · | · | ✅ | ✅ |
| `expenses:create` | · | ✅ | ✅ | ✅ |
| `expenses:view` | · | ✅ | ✅ | ✅ |
| `finance:accounts` | · | · | · | ✅ |
| `finance:settings` | · | · | · | ✅ |
| `fines:assess` | · | · | ✅ | ✅ |
| `fines:collect` | · | ✅ | ✅ | ✅ |
| `fines:reverse` | · | · | · | ✅ |
| `fines:view` | · | ✅ | ✅ | ✅ |
| `guarantor_terms:manage` | · | · | · | ✅ |
| `guarantors:create` | · | ✅ | ✅ | ✅ |
| `guarantors:documents` | · | · | ✅ | ✅ |
| `guarantors:link` | · | ✅ | ✅ | ✅ |
| `guarantors:release` | · | · | ✅ | ✅ |
| `guarantors:update` | · | ✅ | ✅ | ✅ |
| `guarantors:view` | · | ✅ | ✅ | ✅ |
| `guarantors:view_nin` | · | · | ✅ | ✅ |
| `income:create` | · | ✅ | ✅ | ✅ |
| `income:view` | · | ✅ | ✅ | ✅ |
| `ledger:post` | · | · | · | ✅ |
| `ledger:view` | · | ✅ | ✅ | ✅ |
| `loans:approve` | · | · | ✅ | ✅ |
| `loans:cancel` | · | · | · | ✅ |
| `loans:cancel_draft` | · | ✅ | ✅ | ✅ |
| `loans:create` | · | ✅ | ✅ | ✅ |
| `loans:disburse` | · | · | · | ✅ |
| `loans:documents` | · | ✅ | ✅ | ✅ |
| `loans:submit` | · | ✅ | ✅ | ✅ |
| `loans:update_draft` | · | ✅ | ✅ | ✅ |
| `loans:view` | · | ✅ | ✅ | ✅ |
| `loans:view_sensitive` | · | · | ✅ | ✅ |
| `meetings:excuse_review` | · | · | ✅ | ✅ |
| `meetings:manage` | · | ✅ | ✅ | ✅ |
| `meetings:view` | · | ✅ | ✅ | ✅ |
| `member_loans:create` | · | ✅ | ✅ | ✅ |
| `member_loans:view_eligibility` | · | ✅ | ✅ | ✅ |
| `membership:create` | · | ✅ | ✅ | ✅ |
| `membership:manage_policies` | · | · | · | ✅ |
| `membership:manage_status` | · | · | ✅ | ✅ |
| `membership:update` | · | · | ✅ | ✅ |
| `membership:view` | · | ✅ | ✅ | ✅ |
| `membership:view_sensitive` | · | · | ✅ | ✅ |
| `membership_policy:manage` | · | · | · | ✅ |
| `notifications:view` | · | ✅ | ✅ | ✅ |
| `payments:create` | · | ✅ | ✅ | ✅ |
| `payments:reverse` | · | · | · | ✅ |
| `payments:view` | · | ✅ | ✅ | ✅ |
| `penalties:view` | · | ✅ | ✅ | ✅ |
| `portal:view` | ✅ | · | · | · |
| `products:manage` | · | · | · | ✅ |
| `products:view` | · | ✅ | ✅ | ✅ |
| `receipts:confirm` | · | · | ✅ | ✅ |
| `receipts:view` | · | ✅ | ✅ | ✅ |
| `reconciliation:approve` | · | · | ✅ | ✅ |
| `reconciliation:perform` | · | ✅ | ✅ | ✅ |
| `reconciliation:view` | · | ✅ | ✅ | ✅ |
| `recovery:record` | · | ✅ | ✅ | ✅ |
| `recovery:view` | · | ✅ | ✅ | ✅ |
| `reports:view_financial` | · | · | ✅ | ✅ |
| `reports:view_operational` | · | ✅ | ✅ | ✅ |
| `reports:view_sensitive` | · | · | · | ✅ |
| `savings:approve_withdrawal` | · | · | ✅ | ✅ |
| `savings:deposit` | · | ✅ | ✅ | ✅ |
| `savings:post_withdrawal` | · | · | ✅ | ✅ |
| `savings:request_withdrawal` | · | ✅ | ✅ | ✅ |
| `savings:reverse` | · | · | · | ✅ |
| `savings:view` | · | ✅ | ✅ | ✅ |
| `savings:view_reports` | · | · | ✅ | ✅ |
| `schedules:view` | · | ✅ | ✅ | ✅ |
| `settings:update` | · | · | · | ✅ |
| `settings:view` | · | ✅ | ✅ | ✅ |
| `transfers:approve` | · | · | ✅ | ✅ |
| `transfers:create` | · | ✅ | ✅ | ✅ |
| `transfers:view` | · | ✅ | ✅ | ✅ |
| `users:assign_role` | · | · | · | ✅ |
| `users:create` | · | · | · | ✅ |
| `users:disable` | · | · | · | ✅ |
| `users:reset_password` | · | · | · | ✅ |
| `users:update` | · | · | · | ✅ |
| `users:view` | · | · | ✅ | ✅ |

## Totals

| Role | Capabilities held |
| --- | --- |
| Client | 3 of 134 |
| Secretary / Treasurer | 63 of 134 |
| Manager | 100 of 134 |
| Owner / Admin | 133 of 134 |

The one capability the Owner/Administrator does not hold is `portal:view`: the borrower portal is reached by borrowers, and a staff account must not be able to open it.


# POLYTOS — Phase 1 Operational Audit

**Repository** JTREVORM/lending-manager · **Branch** `ccr-ee7bf0a8-jume7z`
**Date** 3 December 2026
**Status** Phase 1 complete — **no system changes have been made.** Awaiting approval before Phase 2.

---

## 1. How this audit was conducted

Previous certification reports were read but **not relied on**. Every finding below was
established from the current source, the migration history, or by driving the real
application in a real browser.

An **isolated production-equivalent environment** was built for this audit. It is not
production and it is not the old testing database:

| Component | What was used |
| --- | --- |
| Database | PostgreSQL 16, created empty, all 236 migrations applied from zero |
| API | PostgREST 12.2.3 — the same server Supabase runs |
| Auth | The repository's own GoTrue-compatible shim |
| Application | The production Next.js build, not the dev server |
| Browser | Chromium via Playwright, signed in as real Owner, Manager and Secretary accounts |

Production (`lbmgfummtfqivjrjdcbx`) was **never contacted**. No production record was read,
written or deleted. No test data was inserted anywhere but the disposable local database.

Screenshots referenced below were captured from that environment and are listed in §9.

---

## 2. Executive summary

The system's *technical* layer is in better condition than the demonstration suggested.
The database constraints, Row Level Security policies, double-entry posting functions and
separation-of-duties rules are genuinely well built.

The failures you saw are concentrated in three thin layers sitting **on top** of that work:

1. **Form-to-schema translation.** Three validation defects make core business operations
   impossible to complete through the browser, while passing every unit and database test
   — because the tests call the functions directly and never cross the HTML form boundary.
2. **Error presentation.** The screen that failed does not render field-level errors at
   all, and clears the form on failure.
3. **Authority structure.** Several approval chains were designed for a larger business
   than the client actually is, and deadlock in a company with one Owner.

**The headline finding:** owner's capital **cannot be recorded at all**, by anybody, in any
version of the system as it stands. This is not a configuration problem or a permissions
problem. It is a one-line defect, and it blocks the business from opening its books.

### Severity summary

| # | Finding | Severity | Phase |
| --- | --- | --- | --- |
| F1 | Owner's equity capital can never be recorded — schema rejects every submission | **Blocker** | 5 |
| F2 | Borrowed capital with an interest rate can never be recorded | **Blocker** | 5 |
| F3 | A provider/bank with a commission rate can never be registered | **Blocker** | 6, 7 |
| F4 | One Owner cannot activate any provider — approval deadlock | **Blocker** | 6 |
| F5 | No interface exists to create or link a customer login | **Blocker** | 3 |
| F6 | Secretary/Treasurer cannot register clients, guarantors or members | **Critical** | 2 |
| F7 | Capital form never shows field errors and wipes valid input | **Critical** | 5 |
| F8 | Draft application screen has no way to submit, continue or cancel | **Critical** | 4 |
| F9 | Membership ships as an unapproved draft — lending/savings/benefits closed | **Critical** | 4, 8 |
| F10 | Customer portal covers a fraction of the required information | High | 3 |
| F11 | Agency navigation: 3 top-level groups, 12 items where 3 are wanted | High | 6 |
| F12 | Mobile Money has no "Record Transaction" or "Register Line" entry | High | 6 |
| F13 | Cash contributions require a bank reference that does not exist | Medium | 5 |
| F14 | "Register an agent account" navigates to a screen with no form | Medium | 6 |
| F15 | Generic "check the highlighted fields" message used in 43 places | Medium | 9 |
| F16 | Provider category is a fixed CHECK constraint | Medium | 7 |
| F17 | Payment methods hardcode MTN and Airtel | Medium | 7 |
| F18 | Capital screen contradicts itself about who verifies | Low | 5, 9 |

---

## 3. The blocking defects, in detail

### F1 — Owner's capital can never be recorded  ·  **Blocker**

**Reproduced.** Signed in as Manager, opened *Finance → Capital*, and submitted a complete,
entirely valid owner's contribution of UGX 20,000,000 — amount, contributor, destination
account, equity account, evidence date, evidence kind and evidence reference all filled
correctly.

```
RESULT:              ["Please check the highlighted fields."]
fields highlighted:  0
capital_fundings:    0 rows
```

Screenshot: `capital-valid-equity-REJECTED.png`

**Root cause.** Two files disagree about how an absent optional field is represented.

`lib/finance/actions.ts:900` builds the payload from the form:

```ts
interestRateBps: formData.get('interestRateBps') ?? null,
```

When the funding kind is *equity*, the form does not render an interest-rate input at all,
so `formData.get()` returns `null` and the `?? null` leaves it `null`.

`lib/validation/finance.ts:265-273` then asserts:

```ts
.refine(
  (value) =>
    value.fundingKind !== 'equity' ||
    (value.interestRateBps === undefined && value.repaymentDueOn === undefined),
  { path: ['interestRateBps'], error: 'A contribution of the owner's own money is not repayable…' },
)
```

`null === undefined` is `false`. **The refinement fires on every equity contribution ever
submitted.** Confirmed in isolation:

```
interestRateBps: null       -> REJECTED  {"interestRateBps":["A contribution of the owner's own money is not repayable…"]}
interestRateBps: undefined  -> ACCEPTED
```

**Why nobody caught it.** The database tests call `record_capital_funding()` directly and
never traverse the Zod schema. The schema's own unit tests construct objects in TypeScript,
where an omitted optional property is `undefined`, not `null`. Only an HTML form produces
`null`, and no test drove the form.

**Why the message was useless.** The error is attached to `interestRateBps` — a field the
equity form **does not render**. Even if the screen did highlight invalid fields, this error
would have nothing to highlight.

- **Affected roles** Manager, Owner/Administrator (everyone holding `capital:record`)
- **Frontend** `components/finance/capital-forms.tsx`
- **Backend** `lib/finance/actions.ts` · `lib/validation/finance.ts`
- **Database** None — the RPC and its guards are correct and were never reached
- **Migration required** No
- **Correction** Normalise absent optional form fields to `undefined`, and make the
  refinement treat `null` and `undefined` alike. One-line fix in each of two places.
- **Risk to existing functionality** None. Nothing can currently succeed on this path.

---

### F2 — Borrowed capital with an interest rate can never be recorded  ·  **Blocker**

**Root cause.** `basisPointsSchema` (`lib/validation/common.ts:224`) is a bare
`z.number()`. HTML forms submit **strings**. There is no coercion anywhere on the path.

```
interestRateBps: "1200"  -> REJECTED  {"interestRateBps":["Invalid input"]}
interestRateBps: 1200    -> ACCEPTED
```

The project already has a correct helper for this — `ugxAmountFromText`, which is why the
*Amount* field works. `basisPointsSchema` has no text-parsing counterpart and is used raw
against form input.

- **Correction** Add a `basisPointsFromText` parser mirroring `ugxAmountFromText`, and use
  it wherever a rate is read from a form.
- **Migration required** No

---

### F3 — A provider with a commission rate can never be registered  ·  **Blocker**

The same defect as F2, on the Agency side. **Reproduced in the browser:** as Owner, filled
the *Register a bank or other provider* form completely and correctly for a new bank
("CENTENARY — Centenary Bank Agency", agent banking, provider float, deferred commission,
1.5% = 150 bps, agreement reference) and submitted.

```
AFTER REGISTER:  "Please check the highlighted fields."
DB:              0 rows — nothing was created
```

Screenshot: `provider-registered.png`

**Root cause.** `lib/validation/agency.ts:573-574` and `:596-597`:

```ts
commissionRateBps: optionalField(basisPointsSchema),   // z.number() vs a form string
commissionFixed:   optionalField(ugxAmountSchema),     // z.number() vs a form string
```

**Consequence.** Scenario E step 1 — *"Register a new, previously unknown banking
provider"* — is impossible today. The only providers that exist are the nine seeded by
migration, and all nine are provisional and inactive.

- **Affected roles** Owner/Administrator
- **Frontend** `components/agency/*` provider forms
- **Backend** `lib/agency/actions.ts:1553` · `lib/validation/agency.ts`
- **Database** None — `register_agency_provider()` is correct and was never reached
- **Migration required** No

---

### F4 — One Owner cannot activate any provider  ·  **Blocker**

Three functions gate a provider's path to live:

| Step | Function | Capability | Extra rule |
| --- | --- | --- | --- |
| Register | `register_agency_provider()` | `agency:providers` | — |
| Approve terms | `approve_agency_provider_terms()` | `agency:provider_approval` | **Refuses the registrant** (SQLSTATE SD001) |
| Go live | `activate_agency_provider()` | `agency:provider_approval` | **Refuses the registrant** |

Both capabilities are granted to **`owner_admin` alone**. The Manager holds neither.

In a company with one Owner and one Manager — the structure you asked the system to
support — the only person who may register a provider is also the only person who may
approve it, and is forbidden from approving their own registration. **There is no sequence
of actions by any combination of existing staff that results in a live provider.**

The application already knows this. The Owner's provider screen displays, before any action
is taken:

> You cannot approve a provider you registered. …
> You cannot authorize a provider you registered. …

Screenshot: `agency-providers-owner.png`

Note the contrast with capital, where the same maker-checker rule *is* satisfiable because
the **Manager** holds `capital:record` while the **Owner** holds `capital:verify`. The
agency module simply never granted the Manager the recording half.

- **Correction (recommended)** Grant the Manager `agency:providers` (registration and
  commercial-terms proposal), leaving `agency:provider_approval` with the Owner. This
  mirrors the capital control exactly, preserves genuine independent verification, and
  needs no second Owner. A migration is required to grant the capability.
- **Migration required** Yes — one forward-only grant.
- **Risk** Low. It widens who may *propose*, never who may *approve*.

---

### F5 — No interface exists to create or link a customer login  ·  **Blocker**

The client detail page shows **"Portal login: Linked / Not linked"** as read-only text.
There is no button, form or link beside it.

`linkClientProfileAction` exists at `lib/clients/actions.ts:500` and is **referenced by no
component anywhere in the codebase**:

```
$ grep -rn "linkClientProfileAction" components/ app/
(no matches)
```

An Owner *can* mint a `client`-role login at `/users/new`, but nothing can then attach it
to a client record. A customer signing in with such an account reaches the portal and is
told:

> Your client record is not linked to this login yet — please speak to our staff.

**Consequence.** Phase 3.1 in full — the optional *"Create online account for this
customer"* step, temporary passwords, activation status, identity reuse when a client later
becomes a member, and creating a login later for a customer who first declined — is
**entirely absent**, not merely misconfigured.

- **Affected roles** Owner/Administrator (sole holder of `clients:link_auth`)
- **Backend** Server action exists and is sound; it is simply unreachable
- **Database** `link_client_profile()` exists, is `service_role`-only, and is correct
- **Migration required** Probably not for linking. Likely yes for first-login password
  change state and activation status, pending design.

---

## 4. Critical findings

### F6 — Secretary/Treasurer cannot register clients, guarantors or members  ·  **Critical**

**Reproduced.** Signed in as the Secretary/Treasurer and requested each route directly:

```
/clients/new        -> /   BOUNCED to dashboard
/guarantors/new     -> /   BOUNCED to dashboard
/membership/enrol   -> /   BOUNCED to dashboard
/member-loans/new   -> /   BOUNCED to dashboard
/loans/new          -> OK
/payments/new       -> OK
/agency/record      -> OK
```

**Root cause.** This is a deliberate design decision in `lib/permissions/permissions.ts`,
not a bug. The source says so explicitly at lines 789-795:

> Deliberately absent: `clients:create` (registration mints a client number and is a
> Manager act) … A Secretary records payments; a remark that will later weigh on a lending
> decision should carry a Manager's name.

The Secretary holds 54 of 130 capabilities. The ones your specification requires and the
role does not have:

| Required by spec | Held? | Currently granted to |
| --- | :-: | --- |
| Register ordinary clients (`clients:create`) | **No** | Manager, Owner |
| Register guarantors (`guarantors:create`) | **No** | Manager, Owner |
| Link guarantors to loans (`guarantors:link`) | **No** | Manager, Owner |
| Register members (`membership:create`) | **No** | Manager, Owner |
| Prepare member loans (`member_loans:create`) | **No** | Manager, Owner |
| Edit permitted client information (`clients:update`) | Yes | — |
| Prepare and submit loan applications | Yes | — |
| Record repayments, savings, fees | Yes | — |
| Record agency and mobile money transactions | Yes | — |

**The worst part is the failure mode.** The navigation link *is* shown to the Secretary —
the nav item for "New Client" is declared with `permission: 'clients:view'`, which the
Secretary holds — but the page guards on `clients:create` and silently redirects to the
dashboard. The staff member clicks a visible menu item and lands back where they started,
with no message. That is precisely the "options are missing from the account" experience.

- **Four layers, all of which must change**
  1. **Navigation** `components/layout/nav-items.ts` — declared permissions must match the
     route's real requirement, so a link is either usable or absent.
  2. **Frontend guards** the `guardPermission` calls in each `page.tsx`.
  3. **Server actions** `requirePermission` in `lib/clients/actions.ts`,
     `lib/guarantors/actions.ts`, `lib/membership/actions.ts`.
  4. **Database** RLS policies on `clients`, `guarantors`, `memberships` consume
     `user_has_permission()`, so a migration granting the capabilities covers the data layer
     automatically — **no policy rewrite is needed.** This is the system's best design
     decision and it is what makes the correction safe.
- **Migration required** Yes — forward-only `INSERT`s into `role_permissions`.
- **Separation of duties preserved** The Secretary would still hold **none** of:
  `loans:approve`, `loans:disburse`, `loans:cancel`, `payments:reverse`, `savings:reverse`,
  `clients:blacklist`, `clients:link_auth`, `agency:verify`, `capital:*`, `users:*`.
  They prepare and record; they decide nothing.

---

### F7 — The capital form never shows field errors, and wipes valid input  ·  **Critical**

**Reproduced.** Screenshot `capital-highlighted-fields-FAIL.png` shows the exact screen from
your demonstration: the red banner *"Please check the highlighted fields."*, **every input
blank**, and **no field highlighted**.

```
ALERTS:                       ["Please check the highlighted fields."]
aria-invalid fields in form:  []
inline field errors in form:  []
amount retained:              ""        <- the form was cleared
```

**Root cause — two separate omissions.**

1. **Errors are discarded.** The server action returns `fieldErrors`, but
   `components/finance/capital-forms.tsx` **never reads them**. The string `fieldErrors`
   does not appear in the file. Only `result.message` is rendered, in a banner.

   This is the exception, not the rule: **55 of the 60 forms in the codebase do render
   field errors correctly**, using the `Field`/`SelectField` components which already
   support an `error` prop with `aria-invalid`, `role="alert"` and `aria-describedby`
   wired up. The capital screen and `loan-lifecycle-panel.tsx` are the only two that do not.
   The infrastructure exists; this screen simply does not use it.

2. **Inputs are not preserved.** The inputs are uncontrolled with no `defaultValue`, so the
   `useActionState` re-render resets them. The operator retypes everything after each
   failure.

- **Correction** Thread `result.fieldErrors` into the `Field`/`SelectField` `error` props,
  replace the raw `<select>` elements with `SelectField`, and echo submitted values back as
  defaults. Replace the generic banner with a specific sentence.
- **Migration required** No

---

### F8 — The draft application screen has no way forward  ·  **Critical**

**Reproduced.** Signed in as Secretary and opened a draft loan's application screen.

```
APPLICATION SCREEN  /loans/{id}/application
  buttons in main:  ["File this document"]
  sections:         ["Guarantors and security", "Supporting documents"]

LOAN PAGE           /loans/{id}
  buttons in main:  ["Record the item", "Submit for approval"]
  sections:         [... 5 others ..., "Next step"]
```

Screenshot: `draft-application.png`

**Root cause.** `LoanLifecyclePanel` — which carries *Submit for approval* — is rendered
**only** at `app/(app)/loans/[loanId]/page.tsx:883`, at the bottom of a 922-line page, under
a heading reading "Next step". The application screen at `/loans/{id}/application` does not
import it.

So the officer completing an application works through the application screen's tabs,
reaches the end, and finds nothing. The action they need is on a different route, below five
other sections.

**It is a genuine dead end, not just an inconvenient one.** The screenshot shows the screen
correctly diagnosing what is missing —

> This application is not ready for a decision:
> · This client is blacklisted and cannot receive a loan.
> · This client needs at least 1 active guarantor before a loan can be approved.

— and then offering the Secretary **no way to add a guarantor**, because `guarantors:link`
is withheld from the role (F6). The screen says what is wrong and makes it unfixable.

The missing actions against your Phase 4.1 list:

| Required action | Present on application screen? |
| --- | --- |
| Continue application | No |
| Edit application | No — only inline forms, no entry point from the loan page |
| Add guarantor | No — and refused to the Secretary by permission |
| Attach supporting documents | **Yes** |
| Review application | No |
| Submit for approval | No — lives on the loan page |
| Cancel draft | No — `loans:cancel` is Owner-only, so the Secretary cannot cancel a draft they created |

The diagnostic machinery is good: 15 distinct approval-failure codes with readable
explanations already exist in `lib/domain/loan.ts`. The problem is placement and
permissions, not analysis.

- **Migration required** Yes, if `loans:cancel` is to be extended for draft-stage
  cancellation. The recommended split is a new `loans:cancel_draft` capability so that
  cancelling an *approved* loan remains an Owner's act.

---

### F9 — Membership ships as an unapproved draft  ·  **Critical**

Migration `20261028001300_official_policy_version.sql` inserts the official policy with
`status = 'draft'` and `approved_at is null`.

`isActivityReady()` in `lib/domain/membership.ts:478` requires `status === 'active'` **and**
`approvedAt !== null` **and** every rule the activity depends on to be decided. Member
lending additionally requires five specific decisions:

```
qualifyingMonthsConsecutive, savingsWithdrawalWithActiveLoan,
interestBasis, interestMethod, savingsToLoanMultiplierBps
```

**On a fresh production database, member lending, member savings, benefits and profit
sharing are therefore all closed.** This is the answer to *"Member lending currently appears
unavailable or unapproved."* It is not a permission failure and not a defect — it is the
documented design.

To open it, the Owner must today understand and perform: create a policy *version* → fill
nine rule decisions → approve the version → set an effective date → activate it → manage
transitions from the previous version. These are the concepts Phase 8 asks to be removed
from the client's view.

**Importantly, there is no approval deadlock here.** All four policy actions
(`createPolicyDraftAction`, `updatePolicyDraftAction`, `approvePolicyAction`,
`activatePolicyAction`) require only `membership_policy:manage`, held by the Owner. A single
Owner *can* complete the sequence — it is simply far too technical to expect them to.

- **Correction** Replace the version-oriented screens with a single **Membership Settings**
  form. Keep versioning in the backend, created and transitioned automatically on save.
  Historical terms, effective dates and audit attribution are preserved exactly as now.
- **Migration required** Likely yes, for a settings-shaped read path over the versioned
  tables. The underlying tables should **not** be restructured — the versioning is what
  protects existing members' contractual terms.
- **Phase 8.2 note** The requirement to "explain the consequences of changes affecting
  existing members" has no implementation today and will need to be built.

---

## 5. Agency module (Phases 6 and 7)

### F11 — The navigation does not match the requested structure

**Current, as declared in `components/layout/nav-items.ts`:**

```
Agency
├── Agent Banking                         12 direct items
│   ├── Overview, Record transaction, Pending verification,
│   │   Transaction history, Float top-ups, Account transfers,
│   │   Cash banking, Commissions, Settlements,
│   │   Cash reconciliation, Float reconciliation, Banking reports
│   └── Banks & Agent Accounts            (sub-group, 4 items)
├── Mobile Money                          2 items + dynamic per-provider groups
│   └── Overview, Line authorisations
└── Consolidated Agency Reports           9 items   <-- third top-level group
```

**Requested:**

```
Agency
├── Agent Banking
│   ├── Record Transaction
│   ├── Register Bank
│   └── Reports
└── Mobile Money
    ├── Record Transaction
    ├── Register Line
    └── Reports
```

Gaps:

- **"Consolidated Agency Reports" is the unapproved third top-level group** Phase 6 forbids.
  Its nine entries are all query-string variants of one screen (`/agency/reports?section=…`)
  and fold naturally into each module's own *Reports* entry.
- **Agent Banking carries 12 items where 3 are wanted.** The other nine are float,
  commission, settlement and reconciliation screens — which Phase 6 says must be
  *preserved* as tabs or sections, not deleted.
- **F12: Mobile Money has no "Record Transaction" and no "Register Line" entry at all.** Its
  only two items are *Overview* and *Line authorisations*. The screens exist
  (`/agency/record`, `/agency/lines`) but are not reachable from the Mobile Money group.
- **F14: "Register an agent account" points at `/agency/banking/accounts`, which has no
  form.** Verified in the browser: that page renders zero buttons. The actual registration
  form lives on `/agency/providers`.

### Dynamic providers — better than reported, with real gaps

The schema is genuinely data-driven and this is **not** a rewrite:

- Providers, their services, transaction types, commission terms, limits and accounting
  mappings are all **database rows**, not code.
- Multiple agent accounts and multiple lines per provider are supported, each with its own
  float position, transaction history and commission tracking.
- Views already split Agent Banking from Mobile Money by `provider_category`, so neither
  module hardcodes a provider code.

The real Phase 7 gaps:

| Gap | Detail |
| --- | --- |
| F3 | Registering a provider with a rate is impossible (see above) — the blocker |
| F4 | Activating one is impossible with a single Owner — the blocker |
| F16 | `category` is a CHECK constraint with 7 fixed values. A **new provider** needs no migration; a **new category** does. An `other` escape hatch exists. |
| F17 | Payment methods hardcode `mtn_mobile_money` and `airtel_money` in `lib/domain/payment.ts`, in the low-balance settings, and as fixed columns in the collection report. |
| — | MTN, Airtel, Stanbic, DStv, GOtv, NWSC, UEDCL (Yaka), School Fees and Lycamobile are seeded by migration `20261107000800`. All nine are currently `is_provisional = true` and `is_active = false`, so none is usable out of the box. They are ordinary rows and can be deactivated, but they cannot be deleted while referenced. |

**On utilities and bill payments (Phase 7, final paragraph).** I recommend **no third
navigation group**. Yaka, water, GOtv, DStv and school fees are all `cash_payable`
providers: the business takes the customer's cash and owes it onward. That is structurally
identical to an Agent Banking deposit and already uses the same tables, posting engine and
reports. They belong **inside Agent Banking** as additional registered providers, with the
module's *Record Transaction* screen offering them in the provider list. No accounting
accuracy is lost — the settlement and payable machinery is the same code path. The only
visible change is that "Agent Banking" is a slightly broader name than "banks".

---

## 6. Customer portal (Phase 3.2)

The portal's navigation is **two items**: *My loans* and *My account*
(`components/layout/nav-items.ts:1438`).

The landing page is richer than that suggests — it renders loan cards, a payment history, a
savings panel and a benefit-claims panel on one page. But measured against your Phase 3.2
list:

| Required — all clients | Status |
| --- | --- |
| Personal information, active loans, original amounts, interest and charges, amounts repaid, outstanding balances | Present |
| Repayment schedules, upcoming dates, overdue installments, repayment history | Present |
| Receipts | Partial — receipt numbers shown in history; no retrievable receipt document |
| Loan statements | Present — `/portal/loans/{id}` |
| Notifications | **Absent from the portal** |
| Required — members additionally | Status |
| Savings balances and transactions | Partial — a summary panel, no transaction list or statement |
| Membership information and registration status | **Absent** |
| Member loans | Shown only if they appear as ordinary loans |
| Membership benefits, benefit claims | Partial — claims panel present; benefits and eligibility absent |
| Other membership obligations | **Absent** |

**Security — this part is sound and should be preserved.** Isolation is enforced at the
database by an identity clause on the RLS policy (`profile_id = current_profile_id()`),
which returns exactly one row. The portal deliberately omits the National ID, staff remarks,
guarantor details and staff attribution, and regression tests assert the omissions. A
forced-password-change gate blocks every route including the portal until an
administrator-issued temporary password is changed. No plaintext password was found in any
table, log or workflow. **Nothing in Phase 3.3 needs weakening; it needs extending to cover
the accounts that F5 makes it impossible to create.**

---

## 7. Role-permission matrix

130 capabilities. Current totals: **client 3 · Secretary/Treasurer 54 · Manager 96 ·
Owner/Administrator 129**.

Condensed view of the areas this restructuring touches (`Y` = held, `·` = not held):

| Capability | Sec/Treas | Manager | Owner |
| --- | :-: | :-: | :-: |
| `clients:view` / `clients:update` | Y | Y | Y |
| `clients:create` | **·** | Y | Y |
| `clients:link_auth` | · | · | Y |
| `clients:blacklist` / `clients:archive` | · | · | Y |
| `guarantors:view` | Y | Y | Y |
| `guarantors:create` / `:update` / `:link` | **·** | Y | Y |
| `membership:view` | Y | Y | Y |
| `membership:create` / `:update` / `:manage_status` | **·** | Y | Y |
| `membership:manage_policies` | · | · | Y |
| `savings:view` / `:deposit` / `:request_withdrawal` | Y | Y | Y |
| `savings:approve_withdrawal` / `:post_withdrawal` | · | Y | Y |
| `savings:reverse` | · | · | Y |
| `member_loans:view_eligibility` | Y | Y | Y |
| `member_loans:create` | **·** | Y | Y |
| `loans:create` / `:update_draft` / `:submit` / `:documents` | Y | Y | Y |
| `loans:approve` | · | Y | Y |
| `loans:disburse` / `loans:cancel` | · | · | Y |
| `payments:view` / `payments:create` | Y | Y | Y |
| `payments:reverse` | · | · | Y |
| `capital:view` / `capital:record` | · | Y | Y |
| `capital:verify` / `capital:reverse` | · | · | Y |
| `agency:write` / `:float_trade` / `:reports` | Y | Y | Y |
| `agency:verify` / `:reverse` / `:settlements` / `:reconcile` | · | Y | Y |
| `agency:providers` / `agency:provider_approval` | **·** | **·** | Y |
| `users:*` / `audit:view` / `settings:update` | · | · | Y |

Rows in **bold** are where the current matrix and your specification disagree. The full
130-row matrix is at `docs/polytos-restructuring/ROLE-PERMISSION-MATRIX.md`.

**Assessment.** The Manager and Owner levels are well judged and I recommend leaving them
almost untouched. Two changes are needed: the Secretary needs the five registration
capabilities (F6), and the Manager needs `agency:providers` to break the provider deadlock
(F4). Everything else — particularly approval, disbursement, reversal and verification —
should stay exactly where it is.

---

## 8. Why the test suite passed

This matters for Phase 10, so it is worth stating plainly.

- **Database tests call RPCs directly.** `record_capital_funding()` and
  `register_agency_provider()` are both correct and both pass. Neither F1 nor F3 is
  reachable from a direct call, because neither crosses the form boundary.
- **Schema unit tests construct TypeScript objects**, where an omitted optional property is
  `undefined`. Only an HTML form produces `null`, which is what F1 turns on.
- **Numbers are numbers in tests and strings in forms.** F2 and F3 live exactly in that gap.
- **Route tests assert HTTP 200.** All of the failing screens render perfectly. They fail on
  *submission*.
- **The existing Playwright suite is real and well built** — the harness used for this audit
  is the project's own. But its specs largely exercise the seeded happy path, where the
  policy is already approved, providers are already non-provisional, and capital is never
  recorded through the form.

The correction for Phase 10 is not more tests. It is **browser-driven tests that submit real
forms against a database seeded from migrations only**, with no fixture shortcuts.

---

## 9. Evidence

Captured from the isolated environment:

| File | Shows |
| --- | --- |
| `capital-valid-equity-REJECTED.png` | A valid UGX 20m owner contribution rejected; 0 rows written |
| `capital-highlighted-fields-FAIL.png` | The exact demonstration failure: banner, blank form, nothing highlighted |
| `capital-borrowing-select.png` | Borrowing accounts populate correctly — not the cause |
| `provider-registered.png` | A correctly filled new-bank registration rejected; 0 rows written |
| `agency-providers-owner.png` | The Owner's screen stating it cannot approve its own registration |
| `draft-application.png` | Draft application screen: blockers listed, no action available |
| `capital-manager.png` / `capital-owner.png` | Both roles reach the screen; selects are populated |

---

## 10. Proposed implementation plan

Ordered so that each phase leaves the system more usable than it found it, and so that the
blockers are cleared first.

### Phase 2 — Roles, permissions and registration
Grant the Secretary/Treasurer `clients:create`, `guarantors:create`, `guarantors:update`,
`guarantors:link`, `membership:create` and `member_loans:create` by forward-only migration.
Correct the navigation declarations so the permission on a link matches the route's real
requirement. Replace silent redirects with an explanatory refusal. Publish the full matrix.
*Withheld deliberately: every approval, disbursement, reversal, verification and
administration capability.*

### Phase 3 — Customer accounts and portal
Build the "Create online account for this customer" step at the end of client and membership
registration, wiring up the orphaned `linkClientProfileAction`. Add identity reuse when a
client becomes a member, and a later-creation path. Extend the portal to cover membership,
savings transactions, receipts, benefits and notifications, with its own navigation.
*Preserve the existing isolation model unchanged.*

### Phase 4 — Loan applications and member lending
Put the lifecycle actions on the application screen where the work happens. Add Continue,
Review and Cancel-draft. Make every blocker actionable by whoever is looking at it. Member
lending follows from Phase 8's settings work rather than new approval steps.

### Phase 5 — Capital  ·  *recommended first, as a standalone hotfix*
Fix F1 and F2. Render field errors and preserve input on the capital form. Make evidence
requirements fit the funding method, with a documented internal capital voucher where no
external reference exists. Correct the contradictory "second Owner" wording. **This is a
small, self-contained change that unblocks opening the books, and I suggest doing it before
anything else.**

### Phase 6 and 7 — Agency
Fix F3. Grant the Manager `agency:providers` to break the F4 deadlock. Restructure
navigation to the two groups you specified, folding float, commission, settlement and
reconciliation into tabs and the consolidated reports into each module's Reports entry.
Surface Mobile Money's Record Transaction and Register Line. Point "Register a bank" at a
screen that has the form. Fold utilities and bill payments into Agent Banking as described
in §5 — **subject to your approval.**

### Phase 8 — Membership settings
Replace the policy-version screens with a single settings form. Keep versioning, effective
dates and attribution in the backend. Add the "what this means for existing members"
explanation, which does not exist today. **The policy architecture change is material; I
will bring you the proposed design before implementing it, as your specification requires.**

### Phase 9 and 10 — Usability and acceptance
Systematic simplification, then browser-driven acceptance testing of Scenarios A–G against a
database built from migrations only.

---

## 11. Risks and open questions

1. **F1 and F3 mean two of your seven acceptance scenarios cannot currently start.** Until
   capital can be recorded, Scenario A stops at step 6; until a provider can be registered
   and activated, Scenario E stops at step 1.
2. **Production state is unknown to me.** I have not touched the production database, so I
   cannot say whether capital, providers or a membership policy were ever successfully
   created there by another route. **Please confirm whether any capital or agency
   transactions exist in production** — it changes the migration and back-fill plan.
3. **Phase 8 is the only genuinely architectural change.** The rest is corrective.
4. **Decision needed from you: utilities and bill payments.** My recommendation is §5 — fold
   them into Agent Banking rather than create a third group. I will not proceed on this
   without your word.
5. **Decision needed from you: draft cancellation.** I propose a new `loans:cancel_draft`
   capability for the Secretary, keeping `loans:cancel` (cancelling an *approved* loan) with
   the Owner.

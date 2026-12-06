# POLYTOS Phase 6 — Agency restructuring

**Branch** `polytos-finance-agency` (Track B)
**Baseline** `6039b97d7b9c38976de025c8af43909647430cf3` — the approved, certified Phase 5 commit.
**Architecture record** [`PHASE-6-ARCHITECTURE.md`](./PHASE-6-ARCHITECTURE.md), committed before
implementation began, as Phase 6 authorization §3 requires.
**Date** 6 December 2026.

This is the implementation record. It assumes the architecture record has been read: that
document says what the baseline contained and what shape the interfaces therefore had to
take, and it is not repeated here.

---

## 0. The environment, verified before anything was built

§1 of the authorization asks for this first, and the session that wrote the architecture
record could do none of it — `node_modules` was absent, the npm registry was unreachable,
there was no Postgres and no push access. All seven are available in this container and
were each exercised before implementation began:

| §1 asked whether this environment can | Answer |
| --- | --- |
| Read and push to `JTREVORM/lending-manager` | Yes. `polytos-finance-agency`, with push. |
| Install dependencies | Yes. `npm ci` from the lockfile. |
| Run an isolated PostgreSQL test environment | Yes. `scripts/pg-local.sh` (a throwaway cluster on port 5433) for the database suite, and `tests/e2e/harness/stack.sh` for the browser suite — its own cluster, its own PostgREST, its own auth shim. |
| Build the application | Yes. The browser suite runs against the production build, not the dev server. |
| Execute Playwright browser tests | Yes, at all three widths, with Chromium pre-installed. |
| Trigger and inspect GitHub Actions | Yes, through `gh api`. |
| **Never use the client's production database** | **Observed.** Production (`lbmgfummtfqivjrjdcbx`) was not contacted once. The old testing database was not opened. Every database in this phase was created empty from the migrations and thrown away. |

---

## 1. Verdict

Phase 6 is implemented and verified in a browser at three widths.

| §  | Requirement | Outcome |
| --- | --- | --- |
| §6.1 | `Agency → Agent Banking / Mobile Money`, three entries each | Done. Two groups, three entries each, no third group. |
| §6.1 | Float, commission, settlement, reconciliation **preserved as sections, not deleted** | Done. Twenty-one destinations are offered as sections inside each module, on every screen in it. |
| §6.1 | F12 — Mobile Money must reach *Record Transaction* and *Register Line* | Done, and proved from the rail in a browser. |
| §6.1 | F14 — "Register an agent account" must point at a screen with a form | Done. Each module's *Register* entry opens the registration forms. |
| §6.2 | F4 — break the provider activation deadlock, preserving SD001 | Done, by decision **D4**, with a capability narrower than the decision's wording. See §4. |
| §6.2 | Decision C — revise provider terms without developer intervention | Done. `reviseAgencyProviderTermsAction` now has an interface, and the historical terms on posted transactions are untouched by a revision. |
| §3 | No hardcoded provider names, no temporary screens for Phase 7 to replace | Done, and asserted by a static test over the module sources. |
| §8 | Track A preserved, Track B's migration range only, nothing merged or deployed | Kept. Two migrations, `20261204140000` and `20261204150000`. |

Three defects were found **during** Phase 6 that the architecture inspection had not
predicted, all of them in work this phase touched. Each is recorded in §3, §5 and §6 below
with the regression that now covers it. One of them — the terms revision form submitting
nothing at all — would have shipped a dead button, and was found only because §6 of the
authorization forbids claiming a pass from SQL.

---

## 2. §6.1 — the navigation, and where the old entries went

### What the rail offers now

```
Agency
├── Agent Banking
│   ├── Record Transaction      /agency/record?module=banking
│   ├── Register Bank           /agency/providers?module=banking
│   └── Reports                 /agency/reports?module=banking&scope=banking
└── Mobile Money
    ├── Record Transaction      /agency/record?module=mobile_money
    ├── Register Line           /agency/providers?module=mobile_money
    └── Reports                 /agency/reports?module=mobile_money&scope=mobile_money
```

Six links, two groups. The forbidden "Consolidated Agency Reports" group is gone, and so
are the twelve direct Agent Banking entries.

### Where the other twenty-one destinations live

`lib/agency/modules.ts` is the single declaration of both modules: their labels, their
`provider_category` sets, their three rail entries and their sections. The sections are
rendered by `components/agency/module-nav.tsx` on every screen inside a module, grouped
as *Counter*, *Float & cash*, *Commission & settlement*, *Configuration* and *Reports* —
the four groups §6.1 explicitly protects, plus the counter and the reports.

Nothing was deleted to reach six rail entries. That is asserted two ways: an integration
test holds the pre-Phase-6 destination list and requires every one of them to be offered
as a section (`tests/integration/agency-navigation.test.tsx`), and browser scenario
**P6-07** walks the rail and the sections of both modules and checks the same list on a
live page.

### What this removed

`lib/data/agency-nav.ts` is deleted. The old rail queried the database on every
authenticated request to graft one branch per bank and one per Mobile Money line into the
sidebar. Two consequences, both of which §6.1 settles rather than accommodates: the rail
named providers, which §3 forbids; and every page in the application paid for two agency
queries whether or not it was an agency page. The per-provider destinations are reached
from the account register inside each module, which is where a list of a company's banks
belongs.

### Why the section list is a Server Component

The module nav reads the current path and query so it can mark the screen being read.
Doing that with `usePathname`/`useSearchParams` makes it a Client Component, and the
browser bundle budget (`tests/integration/bundle.test.ts`, 736 KB gzipped) refused it at
737 KB. Raising the cap needs written justification, and "a filter chip list" is not one:
these screens are read at a counter on a phone. The proxy therefore forwards the request's
query string in `x-lending-search` beside the path header it already set, the agency layout
reads both, and the nav renders no JavaScript at all. `lib/supabase/proxy.ts` carries the
reasoning; `lib/auth/guard.ts` and `lib/auth/context.ts` are asserted not to read the new
header, because a display convenience must not become an authorization input.

---

## 3. §6 / §9 — the module boundary in the reports, and a real reporting defect

Each module's *Reports* entry opens the existing reporting hub with its own scope. The
scope is not a heading: it is the `provider_category` predicate every read on the page
applies.

**The defect.** At the baseline, six of the provider-scoped report views carried no
category at all — `agency_commission_report`, `agency_payables_report`,
`agency_float_statement_register`, `agency_commission_settlement_register`,
`agency_payable_settlement_register` and the provider half of
`agency_variance_report`. An Agent Banking report therefore excluded Mobile Money
transactions while including Mobile Money commission, settlements and float statements,
with nothing on the screen to say which figures were which.

Migration `20261204150000` adds `provider_category` to all six as a trailing column,
restating `security_invoker` and extending the two aggregates' `GROUP BY`. The predicate
is applied in the database, before `limit`, which is the point: filtering in TypeScript
after a limited read shows fewer rows than exist and says nothing about it.

Three registers stay deliberately cross-module —
`agency_cash_reconciliation_register`, `agency_cash_banking_register` and
`agency_daily_cash_movement`. A till's cash count, a branch's banking slip and a branch's
daily cash movement belong to no provider; attributing a drawer of notes to whichever
module asked would be inventing an attribution. The report sections say so on the screen
(`components/agency/report-sections.tsx`), and the migration's closing assertions require
those three to carry no category column, so a later "consistency" change cannot quietly
add one.

**A second defect found here.** `categoriesForScope('banking')` returned
`['agency_banking']` alone, which left five of the seven categories — utilities, school
fees, TV subscriptions, airtime, other — in neither module and therefore in no report.
The two modules now partition all seven the way D2 says — Mobile Money is
`mobile_money`, Agent Banking is everything else — and `tests/unit` asserts the partition
is both disjoint and total. Browser scenario **P6-19** checks the same thing against the live
registry: every provider the database holds is accounted for by one module or the other.

---

## 4. §6.2 — the deadlock, and why the Manager did not get `agency:providers`

Decision **D4** is approved: "The Manager must be able to prepare provider registration
and propose provider terms. The Owner retains independent approval." The authorization
also required, in the same paragraph, that the capability behind it be audited and
narrowed if necessary:

> Audit all operations covered by `agency:providers` before granting it to the Manager.
> Use a narrower capability if necessary to prevent unintended privileges.

The audit found **twelve** functions behind `agency:providers`. Two of them are the
decision — `register_agency_provider` and `revise_agency_provider_terms`. Granting the
capability wholesale would have handed over the other ten as well, among them:

- `approve_agency_float_facility` — the ceiling on the float a partner may advance;
- `authorize_agency_provider` / `deactivate_agency_provider` — making a partner live;
- `set_agency_service_limit` — **the deciding case.** It sets
  `max_single_transaction` and `requires_approval_above` per service, with no upper
  bound. A Manager already holds `agency:write`, `agency:verify` and
  `agency:verify_high_value`. Granting them the ceiling as well would mean one person
  could raise their own single-transaction limit and then verify the transaction they
  posted under it. That is an escalation, not a convenience, and SD001 would not have
  caught it, because nothing about it is an approval.

So Phase 6 adds `agency:provider_registration`, granted to `manager` and `owner_admin`,
covering exactly two operations: register a provisional provider, and revise the proposed
terms of a provider nobody has approved. `agency:providers` keeps every other function
and stays the Owner's. `agency:provider_approval` is untouched.

Migration `20261204140000` asserts its own narrowness: it checks the grant reached the
Manager, that the Manager did **not** gain `agency:providers`, that the four approval and
activation functions still require the Owner's capability, and that
`approve_agency_provider_terms` still raises SD001 on its own registrant. SD001 is
preserved exactly: the registrant may not approve, whoever they are, and browser scenario
**P6-W5** drives an Owner through registering and then trying to approve their own
provider, on screen.

The screens follow the capability rather than the role. A Manager is offered the
registration and revision cards and no configuration or activation card — not because a
refusal would be unsafe, but because offering a control the database will refuse is F12
and F15 in one.

---

## 5. Decision C — revising proposed terms, and the defect that nearly shipped

`reviseAgencyProviderTermsAction` existed with no interface. It now has one:
`ReviseTermsForm` in `components/agency/provisioning-forms.tsx`, on each module's
*Register* screen, offered to anyone holding `agency:provider_registration`.

What it allows, and what it refuses:

- Only a provider whose terms are **not** approved. A confirmed provider is not offered
  (**P6-W6**): once the Owner has approved a rate, the rate is the agreement, and changing
  it is a re-negotiation that needs the provider taken out of service and new terms
  approved on their own merits.
- "Leave as it is" is the first option on both commission selects (**P6-W7**). A form
  whose pickers defaulted to their first option would silently rewrite the commission
  model every time somebody corrected a rate.
- A refused revision keeps what was typed and changes nothing (**P6-W8**).
- A revision never touches commission already earned (**P6-W9**).
  `agency_transactions` snapshots `commission_rate_bps_applied` and
  `commission_fixed_applied` at posting, so what a transaction earned is a fact about that
  transaction. This is the property that makes revising terms safe at all, and it is
  asserted over every posted transaction before and after a revision.

### The defect

The first browser run of **P6-W2** reported that the form registered a provider, said
nothing when the revision was submitted, and left the rate at its original value. The
form submitted *nothing at all*, and there was no message of any kind.

The cause is worth recording, because it is invisible to every other kind of test.
`useFormValues` keeps a form's answers in React state so a refused submission does not
empty the screen, and — because React resets a `<select>` when a Server Action settles,
without changing any prop the reconciler can see — it writes those answers back into the
form's selects after every render. That write-back is keyed by control name. The provider
picker was the module's uncontrolled `Chooser`, whose name is a key of the state and which
records nothing when it is used, so the state's value for it stayed empty and the first
keystroke in the rate field put the picker back on "Choose a provider". The form then
failed its own `required` check on a control the operator had answered, which a browser
reports as a tooltip on an element that may be scrolled out of view.

The symptom for an operator is the worst available: choose a provider, type a rate, press
the button, nothing happens, no refusal, nothing recorded.

**The correction.** The provider picker is a controlled `SelectField` bound to the form's
own state. **The regression.** `tests/integration/form-select-restore.test.ts` is a static
sweep over every component in `app/` and `components/` that uses `useFormValues` —
sixteen files — and requires every `<select>` in them to be either controlled or to record
its changes, and forbids any of them to render a local picker that cannot record at all.
The sweep was checked both ways: it fails on the commit before the fix, naming
`ReviseTermsForm`, and passes after.

The browser test was corrected too. Its original success assertion matched a `role="status"`
element inside the card, which turned out to be the panel's **standing explanation** rather
than the action's answer — a test that would have passed whether or not anything was ever
submitted. Success is now read from the register below the form, which shows the revised
rate the action wrote, and refusals are read from the alert that carries the sentence only
the database could have caused.

---

## 5A. Three further defects, each found by a gate rather than by reading

All three were corrected in this phase, under §6's "correct minor defects immediately".
None of them required a decision, and none of them was reached by relaxing a check.

**1. A 30px filter chip on a phone.** §6.1 folds each module's twenty-one float,
commission, settlement and reconciliation screens into the section list that
`AgencyModuleNav` renders, and that list *is* `FilterChips`. So on a phone the chip row
stopped being a filter and became the module's navigation — while still being styled
`text-xs` with `py-1.5`, which renders 30px tall, below the 44px floor the reference sets
for a thing somebody taps at a counter. Scenario **P6-29** measures every chip at all
three widths and failed at 390×844 only, which is the defect exactly. The chip now carries
the same two densities every other control in this application does: `min-h-touch` on a
phone, the compact chip from `md` up.

**2. The section list prefetching every section.** The same change had a cost nobody had
measured: `<Link>` prefetches by default, so a chip row of nine sections, three scopes,
four periods and one chip per registered provider had the browser fetch around twenty
report payloads on arrival — each of which runs a dozen view reads on the server, for a
report the reader had not asked for. `performance.spec.ts › /agency/reports` measured **56
requests against its 55 budget**, and the figure grew by one with every provider somebody
registered: a budget a row of data can push over is not a budget. The chips are now
`RowLink`, which is `<Link prefetch={false}>` — the same trade `app/(app)/reports/page.tsx`
made in Phase 9, for the same reason and in almost the same words. **The budget was not
raised.** All sixty per-page measurements pass at both widths.

**3. An agent line card naming its own kind from the screen instead of the row.**
`/agency/lines` lists both kinds of agent position and had been labelling every card
"Agent line …", because the screen — not the row — decided the noun. A bank account is not
a line. `AgencyLineCommissionRow` now carries `providerCategory`, which both views already
returned and nothing had been reading, and the card names itself from it. Found by
`agency-money.write.spec.ts`, which addresses a card by its accessible name.

---

## 6. Migrations

Track B's reserved range is `20261204120000`–`20261204235959`. Phase 5 used
`…120000` and `…130000`. Phase 6 uses the next two.

| Migration | What it does |
| --- | --- |
| `20261204140000_agency_provider_registration_capability.sql` | Decision D4. Adds `agency:provider_registration`, grants it to `manager` and `owner_admin`, widens the authorisation clause of `register_agency_provider` and `revise_agency_provider_terms` to admit it, and asserts that nothing else moved — including that SD001 still fires on the registrant and that the Manager did not gain `agency:providers`. |
| `20261204150000_agency_report_views_provider_category.sql` | Puts `provider_category` on the six provider-scoped report views, restating `security_invoker`, and asserts that the three cross-module cash registers carry no category. |

No historical migration was modified. Both were applied to a throwaway database from
`setup` (full chain) and from `migrate` (incremental), and the whole database suite —
18 projects, 2,754 cases — passes against the result.

---

## 7. Files changed

### Track B's own area

`lib/agency/modules.ts` (new, the single declaration of both modules),
`components/agency/module-nav.tsx` (new), `app/(app)/agency/layout.tsx` (new),
`lib/data/agency-nav.ts` (deleted), and the agency screens:
`record`, `providers`, `reports`, `pending`, `history`, `lines`,
`banking/accounts`. `components/agency/provisioning-forms.tsx`,
`provider-provisioning.tsx`, `agent-line-forms.tsx`, `report-sections.tsx`.
`lib/agency/actions.ts`, `lib/agency/reporting.ts`, `lib/data/agency.ts`.

### Shared files changed, per §13 of the programme rules

| File | Change | Why it could not be avoided |
| --- | --- | --- |
| `components/layout/nav-items.ts` | The agency branch of the rail is replaced by the two modules; the per-provider graft is gone. | §6.1 is a change to the rail. |
| `components/layout/primary-nav.tsx`, `app-shell.tsx` | No longer thread the per-provider agency branches through. | Follows the deletion above. |
| `lib/permissions/permissions.ts` | Adds `agency:provider_registration` and its grants. | Decision D4. |
| `lib/auth/routing.ts`, `lib/auth/guard.ts` | The provider screens accept the new capability. | Decision D4. |
| `lib/supabase/proxy.ts` | Forwards the request's query string as `x-lending-search`. | The section list must mark the current screen without shipping JavaScript. Display only; asserted not to be read by the guards. |
| `playwright.config.ts` | Adds `phase6-agency` to the tablet project. | §6 asks for the scenarios at three widths. |

Track A's work is untouched.

---

## 8. Browser acceptance results

The authorization asks for "all 35 Phase 6 browser acceptance scenarios specified in the
project roadmap and original authorization". The roadmap specifies Phase 6 as
requirements (§6.1 and §6.2, F4, F11, F12, F14 and Decision C) rather than as a numbered
list, so the thirty-five are derived from those requirements, one scenario per obligation,
and recorded in [`ACCEPTANCE-TEST-MATRIX.md`](./ACCEPTANCE-TEST-MATRIX.md) with the
requirement each one answers.

They are real browser workflows against the production build, the real PostgREST and the
real database authorization layer, signed in as the seeded Owner, Manager and
Secretary/Treasurer accounts. SQL appears only to read back what a form did, which is
what §6 requires: no scenario claims a pass from SQL or an RPC.

- `tests/e2e/specs/phase6-agency.spec.ts` — **P6-01 … P6-35**, read-only, run at
  **1440×900**, **768×1024** and **390×844**.
- `tests/e2e/specs/phase6-agency.write.spec.ts` — **P6-W1 … P6-W9**, the registration,
  revision and approval workflows. Desktop only, deliberately: they register providers
  and approve terms, which is global state the readiness gate and the posting engine read.
  Running them at three widths would register each provider three times.

Evidence: `docs/polytos-restructuring/evidence/phase-6/`, named by scenario and width.

---

## 8A. The verification gates

Run on this container against the two Phase 6 migrations, at the commit this handover
accompanies.

| Gate | Result |
| --- | --- |
| `npm run typecheck` | **PASS** |
| `npm run lint` | **PASS** |
| `npm run format:check` | **PASS** |
| `npm run test:run` — unit and integration | **PASS** · 101 files, 2,961 cases |
| `npm run build` — the production build | **PASS** · compiled, and inside the 736 KB browser-bundle budget |
| `npm run audit:money` | **PASS** · 295 financial files scanned, no hazard; all five engines reach only integer money helpers; scanner verified against a positive control |
| `npm run test:db` — all 18 database projects | **PASS** · 2,754 cases, including the Phase 6 provisioning and report-scoping tests |
| `npm run check:security` | **PASS** · no unreviewed privileged exposure. `config/database-security-baseline.json` is unchanged: `20261204140000` replaced two existing functions without moving a signature, and `20261204150000` touches views only |
| `npm run certify:financial` | **PASS** · 41 identities checked — 39 pass, 2 explained, 0 vacuous, 0 fail |
| Full Playwright regression | **PASS** · see §10 |
| The four GitHub Actions gates | **PASS** · all four, see §10 |

No test was skipped, relaxed or disabled to reach any of these. Two tests were
**corrected**, and both corrections made them stricter: the Phase 6 success assertion that
had been matching a panel's standing explanation now reads the register the action wrote,
and the registration selectors now match the labels the application actually renders
(`Name* (required)`, not `Name`).

---

## 9. Outstanding issues

None blocking. Recorded for the Owner's attention:

1. **The seven categories are a `CHECK`, not a table.** Mobile Money is `mobile_money`
   and Agent Banking is every other category — Decision D2, which registers the utilities
   and bill payments inside Agent Banking because each is a `cash_payable` partner on the
   same tables. So every provider is in exactly one module today. A *new category* still needs a migration. That is F16 and belongs to
   Phase 7; the modules read the category list from one place so that Phase 7 changes it
   once.
2. **The float facility, activation and service-limit controls remain the Owner's.** This
   is deliberate — §4 above — but it means a Manager can carry a provider as far as
   proposed terms and no further. A company with one Owner still needs that Owner for the
   approval, the facility and the go-live, which is what D4 asked for and what SD001
   requires.
3. **`tests/e2e/harness/fixtures.json` churns and is deliberately left uncommitted.**
   `tests/e2e/harness/seed.mjs` rewrites its row ids on every stack start, so a local
   run's copy is noise — and a gratuitous conflict with Track A over a generated file.
   Phase 5 and `FINANCE-AGENCY-HANDOVER.md` §4 take the same line; Phase 6 keeps it, and
   `git restore tests/e2e/harness/fixtures.json` is part of preparing each commit.

---

## 10. Final results

| Suite | Figure |
| --- | --- |
| Phase 6's own browser scenarios | **120 passed, 0 failed** — P6-01…P6-35 at 1440×900, 768×1024 and 390×844, plus P6-W1…P6-W9 on desktop, plus the sign-in setup |
| Full Playwright regression | **1,324 passed, 0 failed, 54 skipped** of 1,378 — the whole suite, every project, against the production build on a fresh seed. Run twice independently and identically: 34.3 minutes in GitHub Actions, 29.7 minutes on this container. The 54 skipped are the `*.write.spec.ts` files the `mobile` project excludes by configuration, as in every earlier phase |
| Unit and integration | 2,961 passed |
| Database, all 18 projects | 2,754 passed |
| Financial certification | 41 identities: 39 pass, 2 explained, 0 fail |
| The four GitHub Actions gates | **All four green**: `database (real PostgreSQL)` · `checks, unit/integration, build` · `browser E2E (production build, fresh seed)` · `security release rehearsal (PostgreSQL 17, real Auth)`. Green on `a3c4260`, the last commit that changed code (run 47612047537), and green again on `8b6323b`, which carries this report and the re-captured evidence (run 47620544340). A commit after that one changes this row and nothing else |

---

## 11. If this session ends — exactly where to continue

Phase 6 is complete and pushed. **Do not begin Phase 7 without the Owner's approval**, as
the authorization's final instruction requires.

If Phase 7 is approved, the ground it starts from:

- `lib/agency/modules.ts` is where both modules are declared. Adding a category to a
  module is one line there plus the partition assertion in `tests/unit`.
- F16 (categories as data) and F17 (`mtn_mobile_money` / `airtel_money` hardcoded in
  `lib/domain/payment.ts`, the low-balance settings and the payment columns) are the real
  Phase 7 gaps, both named in the architecture record §7.
- Track B's next free migration version is **`20261204160000`**; the range ends at
  `20261204235959`.
- The branch is `polytos-finance-agency`. Nothing has been merged into
  `polytos-integration` or `main`, and nothing has been deployed.

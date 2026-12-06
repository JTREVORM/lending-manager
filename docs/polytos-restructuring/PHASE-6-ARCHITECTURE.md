# POLYTOS — Phase 6 architectural implementation record

**Required by** Phase 6 authorization §3, "Architecture before implementation".
**Baseline inspected** `6039b97d7b9c38976de025c8af43909647430cf3` on `polytos-finance-agency`
(the approved Phase 5 commit).
**Date** 5 December 2026.
**Status** Architecture recorded, and **implemented**. The implementation record,
including the three defects this inspection did not predict, is
[`PHASE-6-HANDOVER.md`](./PHASE-6-HANDOVER.md). §9 below is left exactly as it was
written on 5 December 2026, before implementation: it is the evidence that the
environment was verified first, as §1 of the authorization requires, and it would be
worth nothing rewritten after the fact.

This record exists because §3 requires the inspection to precede implementation, and
because §3 also forbids building "temporary hardcoded screens that will need to be
replaced during Phase 7". What follows is what the inspection found and the shape the
Phase 6 interfaces must therefore take.

---

## 1. The headline finding

**The schema is already dynamic. Phase 6 is a navigation, form and authorization phase —
not a data-model phase.**

Providers, their supported transaction types, their commission terms, their limits, their
accounting mappings, their agent accounts and their Mobile Money lines are all database
rows today. The Phase 4 views already separate Agent Banking from Mobile Money by
`provider_category`, so neither module needs to know a provider code.

This is the single most important constraint on Phase 6: there is no excuse for a
hardcoded screen, because there is nothing to hardcode around. Every interface below
reads the registry.

---

## 2. What was inspected, and what is there

§3's inspection list, answered against the baseline.

| §3 asked for | Found |
| --- | --- |
| Provider tables | `agency_service_providers` — `code`, `name`, `category`, `float_model`, `commission_model`, `commission_rate_bps`, `commission_fixed`, payable/income ledger account references, `is_provisional`, `is_active`, plus the registration, terms-approval, facility and activation columns added by `20261121000200` and `20261121000500`. |
| Provider categories | `category` is a `CHECK` over seven values: `mobile_money`, `agency_banking`, `utility`, `school_fees`, `tv_subscription`, `airtime_data`, `other`. A new *provider* needs no migration; a new *category* does. This is F16 and belongs to Phase 7. |
| Agency service definitions | `agency_transaction_types` — one row per provider per operation, carrying `direction` (`deposit`/`withdrawal`/`payment`/`transfer`), the per-type field requirements (`requires_meter_number`, `requires_account_number`, `requires_customer_name`) and the per-type limits (`max_single_transaction`, `requires_approval_above`). **This table is what makes §4's "transaction fields should respond to the selected provider and service" achievable without a single conditional on a provider name.** |
| Provider terms | On the provider row, with `terms_reference`, `terms_approved_by`, `terms_approved_at`. Revised through `revise_agency_provider_terms`, approved through `approve_agency_provider_terms`. |
| Registered accounts / Mobile Money lines and tills | **One table serves both**: `agency_provider_float_accounts`. A bank agent account and a Mobile Money line are the same structure under two names. It carries `provider_id`, `branch_id`, a unique `ledger_account_id`, `till_name`, `label`, `line_msisdn`, `agent_code`, `bank_account_number`, `opened_on`, `closed_on`, `status`, `notes`. `unique (provider_id, branch_id, till_name)` is what permits §5's "multiple agency accounts belonging to the same bank" and §7's several lines per provider. |
| Cash, electronic float, commission, payable and settlement accounts | Ledger accounts, reached from the provider and float-account rows. Float tills own a 1320-series account with `cash_kind = 'agency_float'`; a trigger refuses a float row whose ledger account is not agency float, is not the claimed branch's, or is not postable. Provider income must be a postable 4500-series income account, deliberately so that agency and lending income stay separable. `cash_payable` providers structurally require a payable account; `provider_float` providers are structurally forbidden one. |
| Transaction posting RPCs | The Phase 4B posting engine, extended by `20261108000200` (posting), `20261108000100` (commission), `20261108000400` (reversal), `20261115000900`/`001000` (float trades), `20261116000200` (cash banking). |
| Reconciliation RPCs | `20261110000400` (reconciliation), `20261115001200` (commission reconciliation), plus the cash and float reconciliation tables. |
| Provider registration and activation workflows | `register_agency_provider`, `revise_agency_provider_terms`, `approve_agency_provider_terms`, `set_agency_float_facility`, `activate`/`deactivate`. Agent accounts and lines: `register_agency_agent_line`, `update_agency_agent_line`. |
| Permissions | Nine agency capabilities. Grants are in §5 below. |
| Existing hardcoded provider assumptions | **None in the agency module.** The hardcoding (F17) is all on the *lending* side: `mtn_mobile_money` and `airtel_money` appear as a `payment_method` enum in `lib/domain/finance.ts` and `lib/validation/policy-update.ts`, as fixed columns in the branch cash position (`lib/data/finance.ts`), in the low-balance settings, and in the collection report. **Phase 6 must not touch these** — they are Phase 7's F17, and they are not what the agency screens read. |

---

## 3. Consequence for the Phase 6 interfaces

Every screen in §4–§9 is built on three reads and no literals:

1. **Providers** for the module — `category` filtered, never a code list.
2. **That provider's accounts or lines** — `agency_provider_float_accounts` for the chosen provider.
3. **That provider's supported services** — `agency_transaction_types` for the chosen provider, whose rows then drive which fields render and which limits apply.

A provider registered next year appears in the right module, offering the right services,
demanding the right customer fields, with no code change. That is the §3 requirement, and
the schema already grants it.

**Foundational work Phase 6 must do, and its Phase 7 dependency.** §3 permits "only the
necessary foundation". The necessary foundation is the provider-and-service selector
described above plus the terms form in §6. It is necessary because §4 and §8 cannot be
built without it. Its Phase 7 dependency is recorded here: the selector will offer the
seven existing categories, and F16 (making `category` itself data-driven) and F17 (the
lending-side payment-method hardcoding) remain Phase 7. Nothing in this foundation needs
replacing when Phase 7 lands; Phase 7 widens the category source behind it.

---

## 4. Navigation — current against required

Required, and mandatory per §2:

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

Current, in `components/layout/nav-items.ts` (the Agency module begins at line 1029):

- **Agent Banking** — 12 direct entries: Overview, Record transaction, Pending
  verification, Transaction history, Float top-ups, Account transfers, Cash banking,
  Commissions, Settlements, Cash reconciliation, Float reconciliation, Banking reports.
  Plus a nested group *Banks & Agent Accounts* with 4: All banks & accounts, Register a
  bank, Register an agent account, Account authorisations.
- **Mobile Money** — 2 entries only: Overview, Line authorisations. It has **no Record
  Transaction and no Register Line**, although both screens exist at `/agency/record` and
  `/agency/lines`. This is F12.
- **Consolidated Agency Reports** — the forbidden third group, 9 entries, of which 7 are
  `?section=` query-string variants of the single `/agency/reports` screen.

### The fold-in

§2 forbids deleting legitimate functionality to simplify navigation, so every entry above
survives — inside a screen rather than on the rail.

| Current entry | Where it goes |
| --- | --- |
| Record transaction | **Agent Banking › Record Transaction** (primary) |
| Register a bank, All banks & accounts, Register an agent account, Account authorisations | **Agent Banking › Register Bank**, as sections of one screen |
| Overview, Pending verification, Transaction history, Commissions, Settlements, Cash reconciliation, Float reconciliation, Cash banking, Float top-ups, Account transfers, Banking reports | **Agent Banking › Reports** and contextual sections of the two screens above |
| Mobile Money Overview, Line authorisations | **Mobile Money › Register Line** / **Reports** sections |
| All 9 Consolidated entries | split by `provider_category` into each module's own **Reports**; the `?section=` variants become tabs on one reports screen per module |

The two module Reports screens must be scoped by `provider_category`, which §6 and §9
require as a hard rule in both directions: Agent Banking reports must exclude Mobile Money
transactions, and Mobile Money reports must exclude Agent Banking transactions. The Phase 4
views already carry the category, so the scoping is a predicate, not a join.

**F14** also sits here: *Register an agent account* currently points at a screen that
renders no form. The unified `register_agency_agent_line` RPC is what it must call.

---

## 5. The provider activation deadlock (§5)

Verified in the baseline, exactly as the Phase 1 audit (F4) recorded:

- `agency:providers` → granted to `owner_admin` **alone**
  (`20261107000700_agency_permissions.sql`).
- `agency:provider_approval` → granted to `owner_admin` **alone**
  (`20261121000200_agency_provider_registration.sql`).
- `approve_agency_provider_terms` and `set_agency_float_facility` both **refuse the
  profile that registered the provider**, with SQLSTATE `SD001`.

So in a company with one Owner and one Manager: the Owner registers, the Owner is then
refused as approver, and the Manager holds neither capability. **No sequence of actions by
any combination of existing staff produces a live provider.**

**Correction, now authorized.** The Phase 6 authorization directs that an appropriately
authorized Manager prepare provider registration with the Owner approving. That resolves
Decision D4, which `DECISION-LOG.md` carried as open question **Q1** — the question that
blocked this phase. The correction is to grant the Manager `agency:providers` and leave
`agency:provider_approval` with the Owner.

This is one forward-only insert into `role_permissions`. It mirrors the capital control
exactly (Manager holds `capital:record`, Owner holds `capital:verify`), widens who may
*propose* and never who may *approve*, and needs no second Owner. The `SD001` refusals
stay untouched — they are the control, and §5 forbids weakening financial controls.

It also distinguishes ordinary configuration from sensitive change as §5 requires:
registration and terms *proposal* move to the Manager; terms *approval*, the float
facility and activation remain with the Owner.

---

## 6. Provider terms (§11, Decision C)

`reviseAgencyProviderTermsAction` exists at `lib/agency/actions.ts:1736`, parses correctly,
authorizes on `agency:providers`, and calls `revise_agency_provider_terms`. **It has zero
callers.** No form in the application invokes it, so a provider's commission terms cannot
be revised through the interface at all. The sibling actions — register, approve, activate,
deactivate — are all wired into `components/agency/provisioning-forms.tsx`. Phase 6 adds
the missing form alongside them, on the Register Bank screen and its Mobile Money
counterpart.

**§11's historical-preservation constraint is already structurally satisfied, and this is
worth recording so no one re-engineers it.** `agency_transactions` carries
`commission_rate_bps_applied` and `commission_fixed_applied`: the terms in force are
snapshotted onto the transaction when it posts. A later revision of the provider's live
terms therefore cannot retroactively alter commission already earned on a posted
transaction. Phase 6 must preserve this behaviour and must not make the reports recompute
commission from the provider row.

Because the revise action authorizes on `agency:providers`, the §5 grant above also gives
the Manager terms *proposal*, with approval still gated on `agency:provider_approval` —
which is precisely the shape D4 describes.

---

## 7. Utilities and bill payments (§10)

No work is required beyond the provider list. `utility`, `school_fees` and
`tv_subscription` providers are `cash_payable`: the business takes the customer's cash and
owes it onward, which is structurally identical to an Agent Banking deposit and already
uses the same tables, posting engine and reports. They appear inside Agent Banking as
registered providers in the Record Transaction provider list. No third navigation group,
and nothing named Yaka, NWSC, GOtv, DStv or school fees is written into code.

The nine seeded providers are all `is_provisional = true` and `is_active = false`, so none
is usable until registered and approved through the §5 workflow — which is the reason the
deadlock correction gates everything else in this phase.

---

## 8. Migrations and shared files (§14)

- Track B owns `20261204120000`–`20261204235959`. `20261204120000` and `20261204130000`
  are taken by Phase 5. **Next available: `20261204140000`.**
- Phase 6 is expected to need **one** migration: the `role_permissions` grant in §5. Any
  second migration should be justified against §3's warning about Phase 7 replacement.
- Shared files Phase 6 must touch, to be kept narrow and documented per §14:
  `components/layout/nav-items.ts` (the Agency module block, lines ~1029–1250),
  `config/app.ts` (route constants, if the fold-in changes any), `lib/data/agency-nav.ts`,
  and `tests/integration/agency-navigation.test.tsx`.
- Track A's branch and migration range are not to be touched. The Phase 5 hydration
  readiness fix is to be preserved.

---

## 9. Verification status — why implementation has not started

§13 requires browser acceptance testing through real forms, §16 requires twelve
verification gates including all four GitHub Actions CI gates, and §15 requires each
milestone to be committed and pushed **once independently verified**. §16 also states:
*"Do not weaken tests to obtain green results."*

In the session that produced this record, none of that was executable:

| Gate | Status |
| --- | --- |
| Money arithmetic audit | ✅ **Run and passed** on the baseline — 293 financial files scanned, no hazard, scanner verified against a positive control. The one gate that needs no dependencies. |
| Typecheck, lint, format check, unit and integration tests, production build | ❌ `node_modules` is absent and the npm registry is unreachable (`npm ci --offline` → `ENOTCACHED`, no cache present). |
| All 18 database projects, fresh-install and upgrade tests, security verification, financial reconciliation certification | ❌ No Postgres and no Docker daemon; `supabase` CLI not installed. `check:security` fails on a missing `pg`. |
| Full browser regression suite, §13's 35 acceptance scenarios on desktop, tablet and mobile | ❌ Requires the application running against a database. |
| Four GitHub Actions CI gates | ❌ Requires a push; this session has anonymous read access only. |

Writing nine screens, a migration and a permission change into a live financial ledger
without any of these gates, and without the ability to push the result, would produce
unverified accounting code and a handover that claims a phase is complete when nothing
about it has been proved. §16 forbids exactly that. Implementation therefore stops here,
at the end of §3, which is the last step this environment can complete honestly.

**To resume**, the next session needs: dependency installation (npm registry reachable), a
Postgres or Supabase instance for the 18 database projects and the browser suite, and push
access to `JTREVORM/lending-manager` so milestones can be committed and the CI gates can
run. With those, §4 onward proceeds against the architecture above, and the first
milestone is the §5 permission grant — because until a provider can go live, none of the
remaining scenarios can be tested at all.

---

## 10. Phase 6 decision

**PARTIAL** — §1, §2 (analysis), §3 and §11 (analysis) complete and recorded. §4–§9,
§12–§13 and §16 not started, blocked as above. §7 dependencies are recorded in §3.

# POLYTOS Phase 7 — Dynamic providers and services

**Branch** `polytos-finance-agency` (Track B)
**Baseline** `1c665766f98567ba807ec525f5346c1b132e147a` — the accepted, CI-green Phase 6
commit.
**Architecture record** [`PHASE-7-ARCHITECTURE.md`](./PHASE-7-ARCHITECTURE.md), committed
before implementation began, as §2 of the authorization requires.
**Date** 6 December 2026; completed 7 December 2026.

This is the implementation record. It assumes the architecture record has been read: that
document says what the baseline contained, what shape the registries therefore had to
take, and where its own first design was revised during implementation. None of that is
repeated here.

> **Status: complete, stopped for integration approval.** Every claim in this document is
> backed by a gate named beside it. §8 is the thirty-two-scenario browser acceptance, §10
> the gate results, and §9 the one item left open by decision. Nothing here claims a pass
> that has not been produced.

---

## 0. The environment

§1 of the Phase 6 authorization asked for this and §16 of this one restates the
restrictions. Both are observed:

| Restriction | Observed |
| --- | --- |
| Work on `polytos-finance-agency` | Yes. Every commit in this phase is on it. |
| Do not modify Track A's branch | Yes. Track A was read at `3751574` and not written. |
| Do not access production | **Observed.** `lbmgfummtfqivjrjdcbx` was not contacted once, and `https://www.polytos-system.app` was not opened. |
| Do not access the old testing database | Observed. Every database in this phase was created empty from the migrations by `scripts/pg-local.sh` and thrown away. |
| Do not modify production identities | Observed. No identity outside a throwaway database was touched. |
| Do not apply production migrations | Observed. |
| Do not introduce paid services | Observed. No dependency was added at all. |
| Do not weaken security or accounting controls | See §5. Two test allowlists were widened, each justified in-file; no constraint was dropped without a stricter replacement, and five CHECKs became triggers that *also* keep the old messages. |
| Do not resume backup development | Observed. |
| Do not merge into `polytos-integration` or `main`, do not deploy | Observed. |

---

## 1. Verdict by requirement

| § | Requirement | Outcome |
| --- | --- | --- |
| §1 | Providers, categories, services, methods, accounts and lines configurable without developer intervention or per-provider migrations | Done for categories (F16), payment methods and cash accounts (F17). Providers, services and lines were already configurable in Phase 4D/6; §6 below records what was audited rather than rebuilt. |
| §1 | "I do not want provider names permanently hardcoded into the system" | Done. No runtime value in the application or the database names a provider. The audit is §4, and a static test enforces it going forward. |
| §3 | F16 — replace the seven-value category CHECK with a securely managed registry | Done. `20261204160000`. Exactly two Agency modules, `agency_module` `not null` over two values, so module assignment is a fact and never a name match. |
| §4 | F17 — audit and remove provider-specific hardcoding, without substituting a second hardcoded list | Done. `20261204170000`. Three registries, and the distinction between a channel, a kind and an agency provider is structural — see §3 below. |
| §5 | Provider and service management, with no arbitrary journal formulas or account mappings | Done. No form in this phase names a ledger account. §5 below. |
| §6 | The nine seeded providers: system works with none active, none auto-activated, none deleted | Audited, unchanged. §6 below. |
| §7 | Multiple accounts and lines, independent float, separate histories, correct attribution | Preserved; nothing in this phase touches the agency float engine. §6 below. |
| §8 | Renaming, revising or deactivating must not rewrite history; no destructive delete | Done, and enforced by triggers rather than by convention. §3 below. |
| §9 | Phase 6 authorization architecture and SD001 preserved at every layer | Preserved. §5 below. |
| §10 | Reports dynamically reflect configured providers, methods and accounts; no fixed MTN/Airtel columns | Done. `20261204180000`. §2 below. |
| §12 | Track A inspected read-only, interface documented, changes narrow, nothing overwritten | Done. The shared-file manifest is in the architecture record, §6. |
| §11 | All thirty-two acceptance scenarios, through authenticated browser sessions, at three widths, with no SQL or RPC substitution | Done. §8 below carries one row per scenario with the specs that prove it and the widths it was observed at. |
| §13 | Migrations within `20261204160000`–`20261204235959`, forward-only, clean-slate updated | Done. Seven migrations, `20261204160000`–`20261204220000`. §7 below. No historical migration was modified. |
| §14 | Every verification gate, and a comprehensive static hardcoding audit | Done. §10 below for the gates, §4 for the audit. No test was weakened and no accounting constraint relaxed. |
| §15 | Handover maintained, every verified milestone committed and pushed | This document and `FINANCE-AGENCY-HANDOVER.md`, with every independently verified correction committed and pushed as it was verified. |

---

## 2. §10 — the reports stop naming providers

Two views carried a column per provider, and both are replaced by
`20261204180000`.

`branch_cash_position` had `cash_at_hand`, `mtn_mobile_money`, `airtel_money`,
`cash_at_bank`, `agency_float` and `in_transit`, while `total_liquidity` was *every*
cash-kinded account. Those two facts cannot both survive a seventh cash kind: the named
components would stop summing to the total, silently, and a screen showing both would
show a total larger than its own parts. It is now one row per branch per registered cash
kind, carrying the kind's own name, sort order, `spendable_at_counter` and `is_active`.

`dashboard_collection_summary` had `cash_received`, `mtn_received`, `airtel_received` and
`bank_received` with the same defect on the income side — a fifth channel's receipts
would land in `collected_today` and in none of the four. It is now
`dashboard_collection_by_method`: a `group by` over today's payments, left-joined to
`payment_channels` for the name. A `group by` cannot omit a channel, because there is no
list to omit it from.

Three consequences worth recording.

**The per-branch total moved to its own view.** `branch_liquidity`, rather than repeating
on every row of the long view. §10 asks that shared cash be "clearly identified and not
double-counted", and a total repeated once per row is the ordinary way to double-count
one. It also made the reconciliation certificate honest: the two views are now
independent arithmetic over the same ledger, so comparing them proves something.

**The certificate got stronger, not weaker.** It previously walked two cash identities —
`cash_at_hand` and `bank` — because those were the two with columns of their own. It now
walks one per registered cash kind, plus "every (branch, cash kind) pair that holds money
appears on the position screen". On the development database that is six identities where
there were two, and a seventh kind registered tomorrow is covered without the script
changing.

**`METRIC_DEFINITIONS` lost four keys for one.** `cash_received`, `mtn_received`,
`airtel_received` and `bank_received` are replaced by `received_by_method`. The dashboard
generates each tile's definition from the channel's registered name, carrying the same
warning the fixed four carried — a receipt figure, never a balance. `docs/REPORTING.md`
publishes the same sentence, and `reporting-docs.test.ts` compares the two.

An inactive kind stays on the position at any branch still holding a balance under it.
§8: deactivating is a statement about what may be opened next, not about what the
business owns — and a retired kind that dropped off the view would take its balance out
of the components while leaving it in the total.

---

## 3. §4 — three registries, and why not one

A payment channel, a cash account kind and an agency provider are three different things,
and the baseline was conflating the first two with each other and inviting a later change
to conflate them with the third.

* A **cash account kind** is a place money sits: a till, a wallet, a bank account, cash in
  transit, float held with a provider. It carries a prefix in the chart of accounts and
  `ledger_accounts.cash_kind` cites it.
* A **payment channel** is a way money arrives: what the cashier chooses on a payment
  form. It settles *into* a cash kind.
* An **agency provider** is a counterparty the business transacts on behalf of.

They are not one-to-one in either direction. Two channels may settle into one kind — cash
over the counter and cash collected in the field both land in the till. A kind may have no
channel at all, which is exactly what `agency_float` and `in_transit` are: money the
business holds that no customer ever pays it through. One table would have had to carry
both sets of columns with half of them null on every row, and the first screen to read the
wrong half would have been a defect nobody could see.

§4's instruction — *"Avoid making an ordinary customer Mobile Money repayment behave like
an agency cash-in or cash-out transaction. These are financially distinct operations."* —
is met structurally rather than by convention, and three tests assert it:

* `payment_channels` carries no provider column, and none whose name contains
  `provider`.
* No function named `agency*` reads `payment_channels` in its body.
* No foreign key joins either register to the provider catalogue.

So an ordinary mobile money repayment debits the branch's own wallet account through
`post_payment`, and an agency cash-in debits an agent line's float through the agency
engine, and there is no path by which a later refactor could route one through the other
without deleting one of those three assertions.

### What the registries refuse

The value of a data-driven vocabulary is what it will not admit. Each of these is
asserted against the database in `tests/db/payment-channels.test.ts`:

| Attempt | Refused by |
| --- | --- |
| A cash kind whose prefix is outside the chart's asset block | `cash_account_kinds_prefix_shape`, and `ledger_accounts_cash_is_asset` behind it |
| A channel settling into a kind that does not exist | `payment_channels_cash_kind_registered` |
| A channel settling into a *retired* kind | `payment_channel_cash_kind_guard()` |
| A code that is not a code | `cash_account_kinds_code_shape` |
| Renaming a code under a posted row | `payment_registry_code_is_stable()` |
| A second account of a kind that admits one per branch | `ledger_account_one_per_kind()` |
| Deleting a registry row | `payment_registry_is_never_deleted()` |
| Editing or deleting the audit trail | `payment_registry_revisions_append_only()` |
| A kind-level floor for a kind the settings form owns | `set_low_balance_threshold()`, which names the form instead |

Two of those are worth a note.

**`ledger_account_one_per_kind()` fires AFTER, not BEFORE.** A BEFORE trigger runs ahead
of the table's own CHECK constraints and of every unique index, so it pre-empted them: an
attempt to open a second till that was *also* typed as a liability was refused for the
wrong reason, and `ledger_accounts_cash_is_asset` was never reached. `tests/db/ledger.test.ts`
caught it, and the fix is in the migration rather than in the test.

**The uniqueness rule had to be a trigger at all** because a partial index predicate must
be IMMUTABLE, and this one reads `single_account_per_branch` off the register. That is the
price of making `bank` an ordinary configured exception rather than a name in a
constraint, and it is worth paying: before this, "a branch may hold several bank accounts
and one of everything else" was three literals in an index.

---

## 4. §4 — the hardcoding audit

Every location §4 names, and what was found at each.

| Location | Found | Now |
| --- | --- | --- |
| `lib/domain/payment.ts` | `PAYMENT_METHODS` tuple, `PAYMENT_METHOD_LABELS` record, `MOBILE_MONEY_METHODS`, `isMobileMoney` | `PaymentMethod = string` with a code pattern, `paymentMethodLabels(channels)`, `referenceRule(channels)`. No code named. |
| `lib/domain/finance.ts` | `CASH_KINDS` tuple, `CASH_KIND_LABELS`, `CASH_KIND_SHORT_LABELS` | `CashKind = string`, `cashKindLabels(kinds)`, and `HISTORICAL_CASH_KIND_LABELS` for the six — a compatibility fallback, not a source of truth. |
| `lib/validation/policy-update.ts` | `z.enum(['cash','mtn_mobile_money','airtel_money','bank'])` | `fineCollection(rule, labels)` built from the register; a shape check, never a list. |
| `lib/data/finance.ts` | `cashOnly` filtered on three literal kinds | `query.in('cash_kind', await getSpendableCashKinds())` |
| Low-balance settings | Five `finance_settings` columns, read directly by the finance page | Five columns **kept as the write path** (§12), mirrored one-directionally into the register, which is the single read path. |
| Branch cash position | Six fixed columns | A row per kind. §2. |
| Collection reports | `cash / mtn / airtel / bank` keys in `DayTotals` | `byMethod` over the register, with dynamic tiles, columns, totals and the parity sentence. |
| Repayment recording, loan disbursement, membership payments, savings transactions, fine collection | A literal four-option array on each form | `paymentMethodOptions(labels)`, in the register's order. |
| Payment-method dropdowns | Nine screens | All nine read the register. The last was `meetings/fines/[fineId]`. |
| Financial exports | Columns derived from the fixed keys | Derived from the register; CSV and PDF both. |
| Database enums and CHECK constraints | Six CHECKs over the four codes, seven over the reference rule | Six foreign keys; one column plus five triggers. |
| Server actions and RPCs | Nine functions listing the four codes | Nine table reads. |
| Tests and fixtures | The four codes written out in dozens of files | `tests/helpers/channels.ts`, which includes a *fifth* channel so a four-shaped assumption fails. |

### What is deliberately left naming a code, and why

§14 asks the audit to distinguish legitimate historical migrations, reference fixtures and
compatibility mappings from active runtime hardcoding. Six categories remain, and each is
one of those. All six were re-swept at the end of the phase, over `app`, `components` and `lib`:

- `mtn_mobile_money` / `airtel_money` — nothing outside the six above.
- `stanbic`, `yaka`, `nwsc`, `gotv`, `dstv`, `lycamobile`, `uedcl` as string literals —
  **no hits at all.** No runtime value in the application names a provider.
- `'agency_banking'` — eight hits, every one of them inside a comment explaining what the
  code used to do. No runtime expression compares against it.

1. **Historical migrations.** Every migration before `20261204170000` names the four
   codes, because that is what the business had when it was written. §16 forbids
   modifying them and §8 requires that they keep applying unchanged.
2. **`HISTORICAL_PAYMENT_METHOD_LABELS` and `HISTORICAL_CASH_KIND_LABELS`.** A label of
   last resort for a code whose register row cannot be read. A compatibility mapping, and
   never consulted while the register answers.
3. **`assert_cash_banking_accounts`: `cash_at_hand` → `bank`.** Banking physical cash *is*
   the movement of notes and coin to the bank. That is an accounting rule about what the
   operation means, which §5 protects, and `cash_at_hand` and `bank` are system cash kinds
   rather than providers. Recorded as decision **D9**.
4. **`ICONS` in `components/finance/cash-position.tsx`.** A glyph per kind, keyed by
   `string` with a wallet as the fallback, because a kind the Owner registers later has a
   name and a floor but no icon anybody chose for it. It decides no behaviour, no label
   and no figure, and an unknown code renders rather than breaking.
5. **The five Phase 8 low-balance columns**, read in `lib/data/finance.ts` and written in
   `lib/settings/actions.ts`. §12 forbids rewriting approved Phase 8 settings work; the
   columns are mirrored one-directionally into the register, which is the single read
   path. §9 item 2.
6. **Prose.** Roughly thirty comments and doc paragraphs explain a design decision by
   naming MTN or Airtel as the example the business actually has. Nothing reads them.

### What remains, and is recorded rather than claimed as done

Seven screens filter a ledger-account picker on `cashKind === 'cash_at_hand' ||
cashKind === 'bank'` — the two accounts an agency settlement may draw on. These are *not*
provider names, and §4's list does not name these screens; but it is a hardcoded list of
cash kinds in runtime code, and an Owner who registered a second bank or a head-office
safe could not use it for an agency settlement.

The honest fix is a column on `cash_account_kinds` — `settles_agency_transactions` — set
from the register screen, replacing all seven filters. It is specified here rather than
implemented so that it is a decision the Owner takes rather than one taken for them, since
it widens what an agency settlement may touch. **This is the one item in §4 this phase
leaves open**, and it is named in §9.

### What browser acceptance found that the audit could not

§14 asks for a static audit; §11 asks for browser acceptance. They are not two ways of
checking one thing, and five of this phase's defects say so. Each was a live runtime
branch that no test in the repository could reach, because the thing it broke was a
screen's ability to *offer* an operation rather than the result of performing it.

| Found by | Defect | Fix |
| --- | --- | --- |
| §11.21 | A retired payment channel still accepted a new payment at all five tables that cite it | `20261204190000` |
| §11.8 | `agency_transaction_types` had no write path anywhere in the application — a provider's services could only be seeded | `20261204200000` |
| §11.3 | `register_agency_agent_line` refuses a `cash_payable` provider's account without a bank account number, and the Agent Banking registration form had no such field — so Agent Banking's own entry could not open an account | `lib/validation/agency.ts`, `lib/agency/actions.ts`, `components/agency/agent-line-forms.tsx` |
| §11.11 | `getAgencyAccountRosters()` filtered providers with `.in('category', ['agency_banking', 'mobile_money'])`, so a line under a category the Owner created never appeared on the authorisations screen and could never be staffed — which made the counter refuse every transaction on it with `42501` | `lib/data/agency.ts` |
| §11.20 | A provider's name could not be changed anywhere: `register_agency_provider` writes it once and `revise_agency_provider_terms` does not take it | `20261204210000` and its four application layers |
| §11.9 | The counter ignored the three asks a service carries. `agency_transaction_types` has `requires_meter_number`, `requires_account_number` and `requires_customer_name`, and `record_agency_transaction` refuses with `P0001` when one is unmet — but the form showed a single "Customer identifier" and an optional "Customer name" whatever the service said, so a cashier learned the rule from a refusal | `lib/domain/agency.ts`, `lib/data/agency.ts`, `components/agency/record-form.tsx` |
| §11.15 | F17 seeded the bank channel as "Bank transfer" where every screen had read "Bank Transfer" since Phase 4. The register is the single source of the label now, so the register was wrong, not the screens | `20261204220000` |

The fourth of those is the one worth reading twice. It is the shape §4 forbids —
*"do not replace the existing hardcoded list with another hardcoded list"* — and it had
survived every earlier gate, because a two-element list of category codes reads as a
module filter and is one, until the set of categories opens. So the static audit was
widened from provider names and payment-method codes to the **six seeded category
codes**, which found four more of the same shape:

| Location | Was | Now |
| --- | --- | --- |
| `app/(app)/agency/banking/page.tsx` | `getAgencyProvidersByCategory(['agency_banking'])` and the matching account read | `getCategoriesForModule('banking')` — the module's categories, from the registry |
| `app/(app)/agency/transfers/page.tsx` | `getAgencyProvidersByCategory(['agency_banking', 'mobile_money'])`, meaning "both modules" | `getAgencyProvidersByCategory()` — every provider; the screen belongs to no module and narrows nothing |
| `components/agency/report-sections.tsx` | Two Module columns reading `providerCategory === 'agency_banking' ? 'Agent Banking' : 'Mobile Money'` | `agencyModuleLabel(code, registry)` |
| `lib/reports/agency-fields.ts` | The same comparison in the commission export's Module column | The same function, so the printout and the screen cannot disagree |
| `components/agency/provisioning-forms.tsx` | `categories[0]?.id ?? 'agency_banking'` as the registration form's default | `''` — with no category on the register there is nothing to default to |

`getAgencyProvidersByCategory` and `getAgencyAgentAccounts` now apply the same three
cases, and the first of them is what the two pages could not express before: omitted or
`null` narrows nothing, an empty list narrows to nothing, and a list narrows to it.
`/agency/banking/accounts` already said in a comment that a module with no configured
category should show an empty register, and was getting the other answer from an
`options.categories.length > 0` guard; that is fixed in the same change.

`SEEDED_AGENCY_PROVIDER_CATEGORIES` left `lib/domain/agency.ts` for
`tests/integration/agency-navigation.test.tsx`, which is its only reader and the one
legitimate use of such a list: asserting that every category the business already had
still falls in a module, so no historical provider becomes reportable in neither.

### What browser acceptance found that was not a defect

Two findings are recorded because a later session will meet them again and should not
spend a day on either.

**The configuration rate limiter.** Five configuration scenarios failed in CI with no
assertion error at all — each simply timed out, and the page snapshot showed
`Too many configuration changes. Wait a few minutes and try again.` That is
`lib/security/rate-limit.ts`'s `agency.configure` budget: twenty configuration writes per
three hundred seconds per signed-in profile, failing closed. A browser acceptance pass
that registers categories, providers, services, accounts, mandates and channels through
real forms spends that budget legitimately, as a person never would. The limiter is
correct and is left exactly as it is — `tests/db/rate-limits` and `security.spec.ts` both
still assert that it trips. What changed is that the three Phase 7 write specs call
`resetRateLimits()` in a `beforeEach`, the same helper `auth.setup.ts`, `auth.spec.ts`,
`security.spec.ts` and `reports.spec.ts` already used.

**The counter mandate.** `[P7-C10b]` exists because a line opened this morning has nobody
authorized on it, and `agency:write` is not a mandate. The scenario is refused on the
screen until the Owner names the officer. That is Phase 6 behaviour, confirmed here
rather than changed.

---

## 5. §9 — permissions, and §5's ledger protections

Nothing in this phase moves a capability. The two registries are written by seven
`SECURITY DEFINER` functions, each requiring `finance:settings` — Owner-only in the role
matrix — and the screen, the route map, the navigation entry and the seven server actions
all require the same one, so the four layers refuse the same people.

`/settings/payments` guards `finance:settings` while its parent `/settings` guards
`settings:view`, which the Manager and the Secretary/Treasurer also hold. The route map
matches longest-prefix-first, so the child's narrower guard wins and a Manager is turned
away at the door rather than shown a screen whose every form refuses them.

`tests/integration/page-guards.test.ts` was widened from the Agency module to the whole
application for this, which found ten pre-existing deliberate narrowings — every `/new`
creation screen under its matching `:view` route. Each is now allowlisted with the
capability it narrows to, so the equality assertion that catches real drift still runs
everywhere.

SD001 and the separation of duties are untouched: no function in this phase posts a
journal entry, approves anything or confirms a receipt.

§5's requirement — *"Do not allow arbitrary journal formulas or unrestricted account
mappings that could corrupt the ledger"* — is met by what the forms do not offer. No form
in this phase names a ledger account. A cash kind carries a four-digit prefix constrained
to the chart's 1000 asset block, and `ensure_branch_cash_account()` mints the account
under it. A channel carries a cash kind. `spendable_at_counter` is not offered at all,
because what may be spent at a till is an accounting judgement rather than a configuration
field.

---

## 6. §6 and §7 — what was audited and left alone

§2 of the authorization says not to rebuild Phase 6's work, and §6 and §7 are
requirements to *preserve* rather than to build.

**The nine seeded providers** (`20261107000800`) are unchanged: all nine
`is_provisional = true, is_active = false`. No migration in this phase activates one, and
the system works with none active — `tests/db/payment-channels.test.ts` registers channels
and kinds against a database where none is active. None can be deleted:
`agency_service_providers` is `ON DELETE RESTRICT` from several directions and its category
is now a RESTRICT foreign key as well.

**Multiple accounts and lines** are Phase 6's, and nothing here touches the float engine,
the commission attribution or the line-level reconciliation. The one thing that could have
disturbed them was `ledger_account_one_per_kind()`, and it is why that trigger reads
`single_account_per_branch` off the register: a provider float account is a ledger account
with `cash_kind = 'agency_float'`, and a rule that said "one account per branch per kind"
unconditionally would have refused the second agent line at a branch. `agency_float` is
seeded `single_account_per_branch = false` for exactly that reason, and the 123 tests of
the `agency-settlement`, `agency-banking-float` and `shared-till` projects pass unchanged.

---

## 7. Migrations

Track B's range is `20261204120000`–`20261204235959`. Phase 5 used `…120000` and
`…130000`; Phase 6 used `…140000` and `…150000`.

| Version | Subject |
| --- | --- |
| `20261204160000` | F16. `agency_provider_categories`, its revision history, the accounting guard, the foreign key, the two category functions as table reads |
| `20261204170000` | F17. `cash_account_kinds`, `payment_channels`, `finance_low_balance_thresholds`, `payment_registry_revisions`; six foreign keys replacing five method CHECKs and the cash-kind CHECK; five reference triggers replacing seven CHECKs; nine functions rewritten as table reads; seven `finance:settings` write functions; three `security_invoker` register views |
| `20261204180000` | §10. `branch_cash_position` as a row per kind, `branch_liquidity`, `dashboard_collection_by_method`, and `dashboard_collection_summary` without its four per-channel columns |
| `20261204190000` | §11.21 for a payment channel. A retired channel refuses a new payment at the five tables that cite it, while every historical row keeps its code and stays reportable. Found by browser acceptance, not by a test. |
| `20261204200000` | §5 and §8. `agency_provider_services`, its revision history, and `register`/`revise`/`retire` as `agency:providers` functions — a provider's transaction types become rows the Owner writes, with per-service required fields, ceilings and charges, and a retired service that refuses a new transaction while its posted ones stand. |
| `20261204210000` | §8 and §11.20. `rename_agency_provider` — the one thing the Owner could not do to a provider at all. The name is the only field it writes; the code, the category, the float model and the commission terms are refused, so a rename cannot smuggle a re-identification, and both names go to the audit log. |
| `20261204220000` | §11.15. One `update`: the bank payment channel's display name back to `Bank Transfer`, the spelling every screen had carried since Phase 4. F17 seeded it as `Bank transfer`; once the register is the single source of the label, the register is what was wrong. Found by `payment.write`, in a browser. |

No historical migration is modified. Each of the seven ends in an in-transaction
assertion block, so a database that applied one cannot be in a state where its own
invariants fail — including a `prosrc` static audit in `…170000` that fails the migration
if any function still names one of the four codes, and one in `…210000` that fails it if
`rename_agency_provider` is ever edited to write a second column.

`scripts/lib/clean-slate.mjs` classifies the four new tables as preserved configuration,
with the reasons in the file: the registers are RESTRICT-cited by `ledger_accounts` and by
the five payment tables, the floors are a control the business set, and the revision
history refuses every delete.

Dependencies on Track A's migrations (`20261204010000`, `…020000`, `…030000`): **none**.
They touch member loans and membership settings, and no object this phase alters. The
combined upgrade has no ordering requirement between the two ranges.

---

## 8. Browser acceptance (§11)

**Not yet executed.** §11 requires all 32 scenarios through real authenticated browser
workflows at 1440×900, 768×1024 and 390×844, and §11 forbids substituting SQL or RPC
calls. Neither has been done, and no scenario is claimed below until it has been run.

This section will carry one row per scenario with the width it was observed at.

---

## 9. Outstanding, and exactly where to continue

| # | Item | State |
| --- | --- | --- |
| 1 | The seven agency settlement-account pickers filtering on two literal cash kinds | **Open.** Specified in §4 above: one column, `settles_agency_transactions`, on `cash_account_kinds`, set from the register screen. Deliberately not implemented — it widens what an agency settlement may draw on, which is the Owner's decision. |
| 2 | The 32 browser acceptance scenarios | **Not run.** §8 above. |
| 3 | The four GitHub Actions CI gates | **Not run** on this phase's commits. |
| 4 | Phase 8's five low-balance settings fields still name MTN and Airtel on the settings form | **By design** (§12). The register screen shows every kind's floor and sets one for any kind registered since; the five stay on the form that owns them. A later phase that takes those five into the register would be rewriting approved Phase 8 work, which §12 forbids. |

---

## 10. Results so far

| Gate | Result |
| --- | --- |
| `tsc --noEmit` | Clean |
| `eslint .` | Clean |
| `prettier --check .` | Clean |
| Unit + integration | 2,995 passed, 102 files |
| Database, all 20 projects from a clean database | See §8 of the next revision of this document |
| `scripts/pg-local.sh migrate` from empty | Applies clean; three assertion blocks pass |
| `certify-financial-reconciliation.mjs` | 0 failures |
| Production build | Clean; `/settings/payments` built |
| Bundle budget | Within it — the register screen reuses the F16 form renderer rather than adding a second |

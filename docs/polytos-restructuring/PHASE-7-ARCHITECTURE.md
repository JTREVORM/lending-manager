# POLYTOS Phase 7 — dynamic providers and services: the architecture

**Branch** `polytos-finance-agency` (Track B)
**Baseline** `1c665766f98567ba807ec525f5346c1b132e147a` — the accepted Phase 6 commit, four CI gates green.
**Date** 6 December 2026.
**Implementation record** [`PHASE-7-HANDOVER.md`](./PHASE-7-HANDOVER.md).

Phase 6 found that the agency schema was already dynamic: providers, their services,
their terms, their limits, their accounts and their lines are all rows. What it left
behind, and named in its §9, were the two places where the system still depends on
**names** rather than on rows:

* **F16** — a provider *category* is a `CHECK` over seven string literals, and the
  category decides the income account, the payable account and the agency module. A new
  provider needs no migration; a new category needs three.
* **F17** — a *payment method* is a `CHECK` over four string literals on five tables,
  two of which are the words `mtn_mobile_money` and `airtel_money`. Those same two words
  are a `cash_kind` on `ledger_accounts`, two columns of `branch_cash_position`, two
  columns of `finance_settings`, two columns of the collection report and two entries of
  every payment dropdown in the lending, membership, savings, benefit and fine workflows.

This record says what is replacing them, and why the replacement cannot corrupt the
ledger.

---

## 1. Three registries, and what each one is *not*

§4 of the authorization asks for one distinction to be made structurally:

> Distinguish a general payment channel from an agency provider and a specific registered
> account or line.

Those are three different things, and Phase 7 gives each its own table. Nothing joins
them, and that is the design:

| Registry | What one row is | What it is not |
| --- | --- | --- |
| `payment_channels` | **A general payment channel.** How a customer handed money to the business: cash over the counter, a wallet transfer, a bank transfer. Read by lending repayments, membership fees, savings, benefits and fines. | Not a partner. The business earns no commission on it, advances no float for it and owes nobody anything because of it. |
| `agency_service_providers` | **An agency provider.** A partner on whose behalf the business serves the public, for a commission, against a float or a payable. | Not a way of paying the business. |
| `agency_provider_float_accounts` | **A specific registered account or line.** One till's MTN line, or one agent account at one bank, with its own ledger account and its own balance. | Not a provider, and not a channel. |

This answers §4's warning directly:

> Avoid making an ordinary customer Mobile Money repayment behave like an agency cash-in
> or cash-out transaction. These are financially distinct operations.

A customer repaying a loan from their own wallet debits a branch wallet account and
credits Loans Receivable. An agency cash-out debits the provider float and credits the
till, earns commission and moves a payable. They share a word, not a posting. Because
`payment_channels` carries no `provider_id` and the agency posting engine never reads
`payment_channels`, there is no configuration that can make one behave like the other —
and `tests/db` asserts the two tables have no reference between them in either
direction.

---

## 2. F16 — `agency_provider_categories`

### What a category has to decide

Reading the baseline, a category is already load-bearing in four places:

1. the `agency_providers_category_valid` `CHECK` — which categories exist at all;
2. `agency_category_income_code(text)` — the 4500-series account a provider of this
   category credits its commission to;
3. `agency_category_payable_code(text)` — the 2200-series liability a `cash_payable`
   provider of this category owes the customer's money onward through;
4. `lib/agency/modules.ts` — which of the two modules the category belongs to, today by
   the rule "Mobile Money is `mobile_money`, Agent Banking is everything else".

So the registry has to carry all four, and §3 of the authorization asks for exactly that
plus a description, an active flag and audit history.

### The table

```
agency_provider_categories
  code                   text unique     -- stable unique identifier, immutable once used
  name                   text            -- category name, revisable
  description            text
  agency_module          text            -- 'banking' | 'mobile_money'. CHECK over exactly two.
  income_account_code    text            -- supported accounting behaviour
  payable_account_code   text            -- supported accounting behaviour
  allows_provider_float  boolean         -- applicable service configuration
  allows_cash_payable    boolean         -- applicable service configuration
  allowed_directions     text[]          -- applicable service configuration
  is_active              boolean
  is_system              boolean         -- the seven that predate Phase 7
  created_at / created_by / updated_at / updated_by
```

`agency_provider_category_revisions` holds one row per change, with the before and after
of every revisable field, the actor and the reason — the audit history §3 asks for.

### Why the module is a column and not a rule

§3 is explicit:

> Every provider category must have an unambiguous module assignment.
> Do not determine module membership through provider names.

Phase 6's partition — Mobile Money is one category, Agent Banking is the other six — is a
*rule over a closed set*. The moment the set is open, the rule has to answer for a
category nobody has seen, and "everything else is Agent Banking" is a default, not an
assignment. So the module becomes a `not null` column constrained to the two modules
§3 names, the seven existing categories are seeded with exactly the module Phase 6 gave
them, and a new category cannot be created without choosing one. The partition stays
disjoint and total by construction rather than by a filter.

### Why a category cannot invent an accounting behaviour

§5 is explicit:

> Do not allow arbitrary journal formulas or unrestricted account mappings that could
> corrupt the ledger.

`income_account_code` and `payable_account_code` are **codes of accounts that must already
exist in the chart**, and a trigger refuses the row unless:

* the income account is `postable`, of type `income`, and in the 4500 series;
* the payable account is `postable`, of type `liability`, and in the 2200 series;
* neither is a branch cash account, and neither carries a `cash_kind`.

That is the same guard `agency_provider_accounts_guard()` already applies to a provider,
raised to the category that chooses it. A category therefore selects from the accounting
behaviours the ledger already supports; it cannot describe a new one. There is no formula
column, no expression column and no account id a caller supplies directly.

### What happens to the `CHECK`

Dropped, and replaced by a foreign key `agency_service_providers.category →
agency_provider_categories(code)`, `on delete restrict`. Every historical provider row
keeps its category string unchanged, and the seven seeded categories make every one of
them valid. A category that any provider references cannot be deleted — which is §8's
"a provider with financial history must not be destructively deleted" applied one level
up.

---

## 3. F17 — `cash_account_kinds` and `payment_channels`

### Why two tables and not one

`payment_method` and `cash_kind` look like the same list and are not. A payment method is
a question about an **event** — how did this money arrive. A cash kind is a question about
an **account** — what sort of money does this account hold. The baseline has four methods
and six kinds, and the two that differ are the point: `agency_float` and `in_transit` are
places money sits that no customer can pay by.

They are joined by one mapping, which already exists as a function:
`payment_method_cash_kind(text)`. Phase 7 turns that function into a read of
`payment_channels.cash_kind`, which is the whole of the configuration F17 asks for: a new
channel is a row naming the kind of account its money lands in.

### `cash_account_kinds`

```
cash_account_kinds
  code              text primary key   -- 'cash_at_hand', 'mtn_mobile_money', …
  name              text
  short_name        text               -- for a column header
  settlement_class  text               -- 'till_cash' | 'wallet' | 'bank' | 'agency_float' | 'in_transit'
  is_active         boolean
  is_system         boolean
  sort_order        integer
```

`ledger_accounts_cash_kind_valid` becomes a foreign key to it. The six existing kinds are
seeded with the names and order the application already shows, so no ledger account
changes and no view changes meaning.

`settlement_class` exists because eleven places in the migrations test
`cash_kind = 'agency_float'` and nine test `cash_kind = 'cash_at_hand'`, and those tests
are **structural** — a float account is topped up differently from a till, and a till can
be counted. A seventh kind has to say which of those structures it behaves like, or the
engine would have to guess. The five classes are the structures the posting engine already
implements; a new kind picks one, and cannot describe a sixth.

### `payment_channels`

```
payment_channels
  code                        text unique  -- 'cash', 'mtn_mobile_money', 'airtel_money', 'bank', …
  name                        text
  short_name                  text
  cash_kind                   text → cash_account_kinds(code)
  requires_external_reference  boolean
  is_active                   boolean
  is_system                   boolean
  sort_order                  integer
```

The five `payment_method in (…)` `CHECK` constraints — on `loan_payments`,
`membership_fee_receipts`, `savings_transactions`, `benefit_payments` and
`meeting_fine_payments` — become foreign keys to `payment_channels(code)`. Four channels
are seeded with the four codes already in the data, so every historical payment stays
valid and every historical code stays readable. `on delete restrict` means a channel any
payment references cannot be deleted; `is_active = false` is how a channel stops being
offered while its history stays reportable.

`requires_external_reference` replaces `requiresExternalReference(method)`, which was
`method !== 'cash'`. The database already states the rule the same way
(`payment_method <> 'cash' or external_reference is null`), and that constraint is
rewritten to read the channel's flag — so a new cash-like channel does not inherit a
reference requirement it has no reference for.

### Low-balance thresholds

`finance_settings` carries five `low_balance_*` columns and `notify_low_float()` picks
one with a `CASE` over five literals. `in_transit` was added in Phase 20 and is not in
that `CASE`, so since then **every cash-in-transit account has been silently skipped by
the low-balance warning** — the identical fall-through the Phase 4A migration's own header
warns about, repeated by the next kind that was added. A `CASE` over a list is a defect
generator.

Phase 7 replaces it with `finance_low_balance_thresholds (cash_kind, threshold)`, one row
per kind, seeded from the five existing columns and from the Phase 4A default for
`in_transit`, with `notify_low_float()` joining the table. The five `finance_settings`
columns stay, generated-column-style, as the compatibility surface the settings screen and
`lib/data/finance.ts` already read — §8 requires historical references to survive — and
the table is what the trigger reads. Adding a kind now adds a threshold row, and the
warning covers it.

§11.17 also asks that low-balance monitoring support newly configured **accounts**. It
already does: the trigger iterates `ledger_accounts` by `cash_kind`, so a new account of a
configured kind is covered the moment it exists.

### The fixed columns in the reports

`branch_cash_position` reported `cash_at_hand`, `mtn_mobile_money`, `airtel_money`,
`cash_at_bank`, `total_liquidity`, `agency_float`, `in_transit` — and `total_liquidity` is
every cash-kinded account, so the parts stop summing to the total the moment a seventh
kind exists. That is the same defect `20261107000900` repaired for `agency_float`, and it
would recur per kind. `dashboard_collection_summary` had the same shape on the other side
of the ledger: `cash_received`, `mtn_received`, `airtel_received`, `bank_received`, with a
fifth channel's receipts landing in `collected_today` and in none of the four.

**Decision, revised during implementation.** This section first planned a *second* view,
`branch_cash_position_by_kind`, with the legacy view keeping every column it had "for the
historical compatibility §8 requires". That was wrong on two counts, and
`20261204180000` does not do it.

The first is that §8's requirement is about *data*: renaming, revising or deactivating a
kind must not rewrite history, and a kind with financial history must keep reporting. The
long view satisfies that directly — its `where` clause admits an inactive kind at any
branch that still holds a balance under it, so money booked under a retired kind still
appears and the parts still sum to the total. Nothing in §8 asks that a *view's column
list* be frozen; no historical row is touched either way.

The second is that keeping the wide view would have left the defect in the database and
merely stopped reading it. §10 says "eliminate", and a view whose six named components
stop summing to its own total is not something to leave lying beside the correct one for
the next reader to pick up.

So `branch_cash_position` **is** the long view: one row per branch per registered cash
kind, carrying the kind's name, sort order, `spendable_at_counter` and `is_active`. The
per-branch total moves to its own view, `branch_liquidity`, rather than repeating on every
row — a total repeated per row is the ordinary way to double-count, which §10 names. The
two are independent arithmetic over the same ledger, so
`scripts/certify-financial-reconciliation.mjs` comparing them is a real test rather than a
tautology, and the certificate now walks an identity **per cash kind** instead of the two
(`cash_at_hand`, `bank`) that happened to have columns.

`dashboard_collection_summary` loses its four `*_received` columns to
`dashboard_collection_by_method`: a `group by` over today's payments, one row per channel
that took money, left-joined to `payment_channels` for the name so a payment taken under a
deregistered code reports under the code rather than vanishing. A `group by` cannot leave a
channel out, because there is no list to leave it off — which is why the "the split sums
to the whole" assertion can no longer fail the way Phase 10's three-column version did.

`METRIC_DEFINITIONS` loses `cash_received`, `mtn_received`, `airtel_received` and
`bank_received` for one entry, `received_by_method`, covering the whole split; the
dashboard generates each tile's definition from the channel's registered name, carrying the
same "a receipt, not a balance" warning the four fixed definitions carried.

The collection report's `cash / mtn / airtel / bank` keys become
`byChannel: Record<string, UgxAmount>` over the active channels, which is what the
aggregation already computes internally — `summarise()` iterates the register and builds a
map, and only the `DayTotals` shape flattened it into four named fields.

---

## 4. The seeded providers (§6)

Nine provisional providers are seeded by `20261107000800`, all
`is_provisional = true, is_active = false`. §6 requires that the system work with none of
them active, that none be activated automatically, and that none be deleted.

Audited: nothing in the application reads a provider **code**. The agency screens read
`provider_category`, the posting engine reads the provider row, and the reports read the
category. The nine are reference records already, and Phase 7 leaves them inactive and
editable, adds no activation, and deletes nothing. What Phase 7 adds is the screen that
lets the business register its own — which is §5.

The one change: their *categories* become rows of `agency_provider_categories` rather than
literals of a `CHECK`, so the categories they use are editable too. `is_system = true`
marks the seven so a revision cannot change the module or the accounts out from under a
posted transaction without the audit trail recording it.

---

## 5. Permissions (§9)

No new role gains anything. Phase 6's architecture is preserved exactly:

| Operation | Capability | Who holds it |
| --- | --- | --- |
| Register a provisional provider | `agency:provider_registration` | Manager, Owner |
| Revise unapproved provider terms | `agency:provider_registration` | Manager, Owner |
| Approve provider terms | `agency:provider_approval` | Owner |
| **Create or revise a provider category** | `agency:providers` | **Owner** |
| **Create or revise a payment channel** | `finance:settings` | **Owner** |
| Activate / deactivate a provider | `agency:providers` | Owner |
| Float facility, service limits | `agency:providers` | Owner |
| Record a transaction | `agency:write` | Secretary, Manager, Owner |

A category decides which income account a commission credits and which module a provider
appears in. A payment channel decides which cash account a repayment lands in. Both are
accounting configuration, so both sit with the Owner — and neither is reachable by the
Manager's `agency:provider_registration`, which Phase 6 deliberately narrowed to two
functions. SD001 is untouched: nothing in Phase 7 adds an approval path, so there is no
new place for a registrant to approve their own work.

---

## 6. Track A coordination (§12), read-only

Track A's `polytos-customer-lending` was inspected at
`origin/polytos-customer-lending`, against the common ancestor
`3751574f9206748198d7225118a867573fcf787d`. Nothing was merged, checked out over this
branch, or modified.

### What Track A changed in the areas F17 crosses

| Area F17 crosses | Track A's state | Overlap |
| --- | --- | --- |
| `lib/domain/payment.ts` | **Untouched** | None |
| `lib/domain/finance.ts` | **Untouched** | None |
| `lib/validation/payment.ts`, `savings.ts`, `benefits.ts` | **Untouched** | None |
| `lib/data/finance.ts` | **Untouched** | None |
| `components/payments/**`, `components/savings/**`, `components/benefits/**` | **Untouched** | None |
| `components/reports/collection-report-view.tsx` | **Untouched** | None |
| `components/membership/membership-money-panel.tsx`, `enrolment-form.tsx` | **Untouched** | None |
| `lib/validation/policy-update.ts` | **Untouched** | None |
| `lib/data/reports.ts` | **Changed** — `PortfolioRow` gains `principalRemaining` and `interestRemaining`, and `PORTFOLIO_ROW_COLUMNS` gains two columns | **Disjoint within the file.** Track A's change is in the portfolio row; F17's is in the collection summary's `byMethod` keys. Different interfaces, different functions, ~200 lines apart |
| `lib/reports/fields.ts`, `lib/domain/reporting.ts` | **Untouched** | None |
| `tests/unit/report-fields.test.ts` | **Changed** — two fixture fields added | Same file, different fixture block |
| `tests/integration/reports-ui.test.tsx` | **Changed** | Same file. F17 changes the collection-report assertions; Track A's changes are elsewhere in it |

So F17's four named source files — `lib/domain/payment.ts`, `lib/domain/finance.ts`,
`lib/validation/policy-update.ts`, `lib/data/finance.ts` — are all **untouched by Track
A**, and `lib/data/reports.ts` overlaps only as a file, not as a change. **No major
conflict to report.** There is nothing here that requires the client's intervention, and
nothing of Track A's is being overwritten or rewritten.

### Shared-file manifest for integration

Phase 7's intended change to each shared area, so the coordinator can three-way merge it
rather than reconstruct it. `A` = Track A also changed it; `B6` = Track B already changed
it in Phase 5 or 6.

| Shared file | Also changed by | Phase 7's change | Contract |
| --- | --- | --- | --- |
| `lib/domain/payment.ts` | — | `PAYMENT_METHODS` stops being the source of truth; `PaymentMethod` becomes `string`; the four constants stay as the seeded defaults and the offline fallback. `requiresExternalReference` takes a channel, not a literal | The exported names all survive. A caller that imported `PAYMENT_METHODS` for a dropdown now imports `PaymentChannel[]` from the data layer; a caller that imported it to validate still gets the same four codes accepted |
| `lib/domain/finance.ts` | — | `CASH_KINDS` and the two label maps become the seeded defaults; `CashKind` becomes `string` | Same: names survive, the four values survive |
| `lib/validation/policy-update.ts` | — | `z.enum([…four…])` becomes a refinement against the configured channel codes | The four codes still validate |
| `lib/validation/payment.ts`, `savings.ts`, `benefits.ts` | — | Same change, same shape | — |
| `lib/data/finance.ts` | — | `branchCashPosition()` additionally returns `byKind`; `financeSettings()` additionally returns `lowBalanceByKind`. The four named fields stay | Additive. No existing field is removed or renamed |
| `lib/data/reports.ts` | **A** | `DayTotals.cash/mtn/airtel/bank` → `byChannel: Record<string, UgxAmount>` | Confined to the collection summary. Track A's `PortfolioRow` change is untouched and must be kept |
| `lib/domain/reporting.ts` | — | the four `*_received` field definitions become one per configured channel | — |
| `lib/permissions/permissions.ts` | **A**, **B6** | **No change.** Phase 7 adds no capability | Nothing to merge |
| `types/database.types.ts` | **A**, **B6** | Appends the three new tables and the new view | Append-only, as §4 of the plan requires |
| `config/database-security-baseline.json` | **A** | Appends one entry per new privileged function, each with its reason | Append-only |
| `scripts/certify-financial-reconciliation.mjs` | — | "total liquidity is the sum of its parts" walks `branch_cash_position_by_kind`, so the identity holds for any number of kinds | **Strengthens** the identity. It would otherwise fail on a seventh kind |
| `scripts/lib/clean-slate.mjs` | **A** | Classifies the new reference sequences, per §13 | Append-only |
| `tests/e2e/harness/seed.mjs` | **A**, **B6** | Appends Phase 7 fixtures under new keys | Append-only. No existing fixture is repurposed |
| `tests/e2e/specs/fixtures.ts` | **A**, **B6** | Appends the new fixture keys | Append-only |
| `playwright.config.ts` | **A**, **B6** | Adds `phase7-providers` to the three width projects | Append-only |
| `components/layout/nav-items.ts` | **A**, **B6** | Adds the Owner's category and channel configuration entries under the existing Agency and Finance groups | Additive. Track A's `PORTAL_NAV_ITEMS` untouched; no group re-ordered |
| `lib/supabase/proxy.ts` | **A**, **B6** | **No change** | — |
| `components/ui/**`, `components/ui/form-values.ts` | **A** | **No change.** Track A's checkbox fix is not reverted | — |
| `.github/workflows/**` | — | **No change** | — |
| `tests/integration/bundle.test.ts` | **A** | **No change.** The 736 KB budget is not raised | — |

Track A's Phase 8 settings functionality is not rewritten. `lib/validation/membership-settings.ts`,
`lib/membership/settings-actions.ts`, `lib/data/membership-settings.ts` and
`components/membership/settings/**` are Track A's and are not touched by Phase 7. Where
membership payments need a channel list, they read it from the payment-channel data layer
by the same call every other form uses — which is a read of Track B's registry, not a
change to Track A's screens.

---

## 7. Migrations (§13)

Track B's range is `20261204120000`–`20261204235959`. Phase 5 used `…120000` and
`…130000`; Phase 6 used `…140000` and `…150000`.

| Version | Subject |
| --- | --- |
| `20261204160000` | F16. `agency_provider_categories`, its revision history, the accounting guard, the foreign key, the category functions |
| `20261204170000` | F17. `cash_account_kinds`, `payment_channels`, `finance_low_balance_thresholds`, `payment_registry_revisions`, the six foreign keys replacing five method CHECKs and the cash-kind CHECK, the five reference-shape triggers replacing seven CHECKs, nine functions rewritten as table reads, and the seven `finance:settings` write functions |
| `20261204180000` | §10. `branch_cash_position` as a row per cash kind, `branch_liquidity`, `dashboard_collection_by_method`, and `dashboard_collection_summary` without its four per-channel columns |
| `20261204190000` | §11.21 for a channel. A retired payment channel refuses a new payment at the five tables that cite it; every historical row keeps its code |
| `20261204200000` | §5 and §8. `agency_provider_services` and its revision history — a provider's transaction types as rows the Owner registers, revises and retires, with required fields, ceilings and charges |
| `20261204210000` | §8 and §11.20. `rename_agency_provider` — the name, and nothing else; see decision D10 |

The last three were not in this record's first plan. Each answers a defect that only a
real browser session could reach, and the handover's §4 says what each was. That is worth
recording as a fact about the *method* rather than as three table rows: three of the six
migrations in this phase exist because §11 was taken literally, and a static audit over
the same code found none of them.

No historical migration is modified. Dependencies on Track A's three migrations
(`20261204010000`, `…020000`, `…030000`): **none** — they touch member loans and
membership settings, and no object Phase 7 alters. The combined upgrade therefore has no
ordering requirement between the two ranges, which is recorded here so the coordinator
does not have to derive it.

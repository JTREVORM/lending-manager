# POLYTOS — Independent Review of Track B's Phase 7 CI Failures

**Written by** Track A / integration, under §3 of the acceptance order of 7 December 2026.
**Mandate** Read-only investigation. *"Do not modify Track B or implement competing
corrections."* Nothing on `polytos-finance-agency` was touched, and nothing in this document
has been applied anywhere.

**Subject** `polytos-finance-agency` at **`f0aa6f7`** — *"Phase 7: a provider's services are
rows, and two retirement gaps closed"* — and CI run
[**47758533223**](https://github.com/JTREVORM/lending-manager/actions/runs/47758533223),
started 07 Dec 2026 05:44:32Z.

**Purpose** To hand Claude 2 the root causes it would otherwise spend a session re-deriving.
Every claim below is labelled **CONFIRMED** or **HYPOTHESIS**, and for the confirmed ones the
evidence is the file and line that proves it.

---

## 0. The verdict in one page

| Gate | Job | Result | Verdict |
| --- | --- | --- | --- |
| checks, unit/integration, build | 146427349611 | **PASS** 4m34s | — |
| security release rehearsal (PG17, real Auth) | 146427349942 | **PASS** 3m16s | — |
| database (real PostgreSQL) | 146427349895 | **FAIL** 52s | **Not a defect.** 11 unreviewed baseline entries |
| browser E2E (production build, fresh seed) | 146427349839 | **FAIL** 31m26s | 14 of 1,427. **12 are stale tests, 2 are Phase 7's own unfinished work** |

**No confirmed financial, authorization or RLS defect was found in either failing gate.**

The headline, and the part worth reading twice: **10 of the 14 browser failures are a test
asserting the behaviour Phase 7 was commissioned to delete.** They are evidence that F16
works. One more is a single mis-cased letter. One more is a deliberate copy change nobody
updated the test for. Only two are genuinely unfinished Phase 7.

**Separately, this review found one real latent defect — on `polytos-integration`, not on
Track B** — described in §6. It is not what failed CI; it is what CI does not yet look at.

---

## 1. The database gate — CONFIRMED, and it is a bookkeeping failure, not a security one

### 1.1 What failed

`npm run check:security` → `scripts/check-database-security.mjs` exited 1 with
**11 findings**, every one of the same kind:

> `[definer-function-unreviewed]` NEW SECURITY DEFINER function reachable by an exposed role:
> … Nothing has reviewed this exposure.

The eleven:

| Function | Capability it requires | Defined in |
| --- | --- | --- |
| `ensure_branch_cash_account(uuid, text)` | `finance:settings` | `20261204170000_payment_channel_registry.sql` |
| `register_payment_channel(text, text, text, text, boolean, text)` | `finance:settings` | " |
| `register_cash_account_kind(text, text, text, text, boolean, boolean, boolean, text)` | `finance:settings` | " |
| `revise_payment_channel(text, text, text, text, boolean, text)` | `finance:settings` | " |
| `revise_cash_account_kind(text, text, text, boolean, text)` | `finance:settings` | " |
| `set_payment_channel_active(text, boolean, text)` | `finance:settings` | " |
| `set_cash_account_kind_active(text, boolean, text)` | `finance:settings` | " |
| `set_low_balance_threshold(text, uuid, bigint, text, text)` | `finance:settings` | " |
| `register_agency_transaction_type(uuid, text, text, text, boolean, boolean, boolean, bigint, text)` | `agency:providers` | `20261204200000_agency_service_registry.sql` |
| `revise_agency_transaction_type(uuid, text, boolean, boolean, boolean, text)` | `agency:providers` | " |
| `set_agency_transaction_type_active(uuid, boolean, text)` | `agency:providers` | " |

### 1.2 The arithmetic closes exactly — CONFIRMED

```
live SECURITY DEFINER functions reachable by anon/authenticated   190   (the gate's own count)
entries in config/database-security-baseline.json on f0aa6f7      179
                                                                  ---
unreviewed                                                         11
```

179 + 11 = 190. **There is no twelfth thing wrong and no entry that drifted.** Measured by
reading `config/database-security-baseline.json` at `f0aa6f7`: all eleven are absent, and
every one of the other 179 is present and byte-identical to the integration branch's copy.

### 1.3 All eleven are correctly guarded — CONFIRMED

This is the part that makes the gate's failure a bookkeeping matter rather than a security
one. Every one of the eleven:

- is `security definer` with `set search_path = ''`;
- **checks a capability as its first statement, before it reads or writes anything** — the
  eight registry functions require `finance:settings`, the three service functions require
  `agency:providers`;
- has `revoke all … from public, anon` followed by a grant to `authenticated` alone.

`register_payment_channel` is representative, and the shape is the house pattern:

```sql
  if not public.user_has_permission('finance:settings') then
    raise exception
      'Registering a payment channel requires the finance:settings capability.'
      using errcode = 'P0001';
  end if;
```

Corroborating evidence from the gate's own output: **none of the eleven appears in the
checker's advisory list** of functions that "reference no authorization helper". The checker
looked for a guard in each of them and found one.

So the grant to `authenticated` is correct by design — exposure to the role, authorization in
the body — and the right classification for all eleven is **A (guarded)**, the same
classification the other 179 carry.

### 1.4 The remedy — and the one thing not to do

The gate prints it:

```bash
node scripts/check-database-security.mjs --update
```

then commit `config/database-security-baseline.json` **with a classification and a reason for
every new entry**. The baseline's own `$comment` is explicit that `--update` is run *after*
review, "never to make a failure go away" — so the eleven reasons should say which capability
each one takes and that the check precedes every state change. §1.3 above is that review; the
table in §1.1 is the capability for each.

**Do not add the hosts to `invoker_chain_exemptions`, and do not withhold the grants.**
Withholding the grant from `authenticated` would make the payment and service registers
unreachable from the application, which is the feature.

### 1.5 Why the security release rehearsal passed while this failed — CONFIRMED

They ask different questions. The rehearsal exercises real Auth against PostgreSQL 17 and
asks whether a caller *without* the capability is refused; it was, so it passed. The database
gate asks whether a human has *recorded a judgement* about every privileged object the Data
API can reach; no human had, so it failed. Both answers are correct. **A green rehearsal is
not evidence that the baseline is current, and never was.**

---

## 2. Browser E2E — CONFIRMED breakdown of all 14

1,427 tests, **1 worker** (strictly sequential, one shared database), 1,359 passed,
54 skipped, 14 failed, 29.7m.

| # | Test | Viewports | Class | §|
| --- | --- | --- | --- | --- |
| 1 | `payment.write.spec.ts:223` a bank transfer demands the reference | desktop | **Stale test + label regression** | §3 |
| 2 | `savings.write.spec.ts:63` takes a deposit through both steps | desktop | **Stale test, copy changed on purpose** | §4 |
| 3–12 | `phase6-agency.spec.ts` P6-14, P6-15, P6-16, P6-17, P6-20 | tablet **and** mobile | **Stale test — asserts what F16 deleted** | §5 |
| 13 | `phase7-providers.write.spec.ts:651` [P7-P9] retired on the screen | desktop | **Phase 7, unfinished** | §7 |
| 14 | `phase7-registries.write.spec.ts:212` [P7-W1] registers a category | desktop | **Phase 7, not root-caused** | §8 |

**Nothing in the ordinary lending, membership, portal, authorization or security suites
failed.** The 1,359 passes include every `security.spec.ts` case, both RLS probes, and the
whole Phase 2 authorization spec.

---

## 3. Failure 1 — `payment.write.spec.ts:223`: one mis-cased letter — CONFIRMED

### What the log says

```
Error: locator.click: Test timeout of 60000ms exceeded.
  - waiting for getByText('Bank Transfer', { exact: true })
> 226 | await page.getByText('Bank Transfer', { exact: true }).click();
```

### Root cause

Phase 7 replaced the hardcoded label map with the channel register, and **the `bank` label was
transcribed into the new code in sentence case**. Two places, both on `f0aa6f7`:

| Where | Value on `f0aa6f7` | Value approved in Phases 1–8 |
| --- | --- | --- |
| `lib/domain/payment.ts:140` (`HISTORICAL_PAYMENT_METHOD_LABELS`) | `bank: 'Bank transfer'` | `bank: 'Bank Transfer'` |
| `supabase/migrations/20261204170000_payment_channel_registry.sql:717` (the seeded row) | `('bank', 'Bank transfer', …)` | — |

The approved map is on `polytos-integration` at `lib/domain/payment.ts:77`:
`bank: 'Bank Transfer'`. The other three entries were transcribed exactly — `'Cash'`,
`'MTN Mobile Money'`, `'Airtel Money'` — **only `bank` drifted, and only in the second
letter of the second word.**

With `{ exact: true }` the locator never matches, so the test spends its full 60 seconds
waiting for a string the page no longer contains.

### Why no other gate caught it — CONFIRMED

`tests/unit/report-filters.test.ts:112` is the only other place that still mentions
`'Bank Transfer'`, and it asserts
`expect(parsePaymentMethod({ method: 'Bank Transfer' })).toBeUndefined()` — a *negative*
assertion that passes whichever case the label carries. **The unit gate could not have found
this.** Only a browser could.

### Recommended correction — narrowest that is also right

**Correct the label, not the test.** `'Bank Transfer'` is the wording the client approved and
has been looking at since Phase 1, and `'Bank transfer'` is also the only sentence-cased name
among four title-cased ones:

1. `lib/domain/payment.ts:140` → `bank: 'Bank Transfer'`
2. `supabase/migrations/20261204170000…sql:717` → `('bank', 'Bank Transfer', …)`

The E2E test then passes with no test edit, which is the right signal: the test was correct
and the code regressed.

**On editing the migration.** The project is forward-only and no historical migration has been
edited. `20261204170000` is Track B's own, unmerged and uncertified, and has never been
applied to production — so correcting the seed in place is defensible *while it is still on
Track B*, and is the simplest thing that is true. If Claude 2 would rather not touch an
applied file, the forward-only alternative is a follow-up migration calling
`revise_payment_channel('bank', 'Bank Transfer', …)`. Either is correct; **the choice is
Claude 2's, because it is Claude 2's branch.** What should not happen is editing the test to
accept the drift.

---

## 4. Failure 2 — `savings.write.spec.ts:63`: a deliberate copy change — CONFIRMED

### What the log says

```
Locator: getByText(/A cash deposit has no network reference/)
Error: element(s) not found
> 82 | await expect(page.getByText(/A cash deposit has no network reference/)).toBeVisible();
```

### Root cause

The sentence was hardcoded per payment method before Phase 7. On `polytos-integration`,
`components/savings/deposit-form.tsx:275` reads:

> A cash deposit has no network reference. Its transaction number is its reference.

F17 made it generated from the channel's own row, because the sentence has to work for a
channel registered tomorrow. On `f0aa6f7`,
`components/savings/deposit-form.tsx:283-284` reads:

> `{channelLabel(channels, method)}` deposits carry no external reference. The transaction
> number is the reference.

— which renders as **"Cash deposits carry no external reference. The transaction number is
the reference."** The old sentence exists nowhere on Track B; `git grep` finds it only on the
integration branch.

**This is Phase 7 working as specified.** The test simply was not updated with it.

### Recommended correction

Update the assertion to match the generated sentence, and make it channel-agnostic so the next
registered channel does not break it again:

```ts
await expect(page.getByText(/carr(?:y|ies) no external reference/i)).toBeVisible();
```

### One copy question for Claude 2, not a defect

The user-facing noun changed from **"network reference"** to **"external reference"**.
"Network reference" named the thing a cashier actually holds — an MTN or Airtel transaction
ID. "External reference" is the database's word for it. Phase 9 would normally raise that as a
plain-language finding, but **this screen is Phase 7's and §5 of the acceptance order excludes
it, so no change has been made or proposed here.** Recorded so the decision is Claude 2's and
is made on purpose.

---

## 5. Failures 3–12 — the Phase 6 module boundary: the test asserts what F16 deleted — CONFIRMED

This is ten of the fourteen, and it is the finding most worth Claude 2's attention, because
**the application is right and the test is wrong.**

### 5.1 What the log says

```
Error: Smile Money qy0213 is Agent Banking's and appeared
> 455 | expect(body.includes(name), `${name} is Agent Banking's and appeared`).toBe(false);
```

Five tests, each failing on tablet and mobile, **each passing on desktop**.

### 5.2 The test's own query is the bug

`tests/e2e/specs/phase6-agency.spec.ts:425-432`:

```ts
async function foreignNames(module: 'banking' | 'mobile_money'): Promise<string[]> {
  const rows = await queryHarness<{ name: string }>(
    module === 'banking'
      ? `select name from public.agency_service_providers where category = 'mobile_money'`
      : `select name from public.agency_service_providers where category <> 'mobile_money'`,
  );
  return rows.map((row) => row.name);
}
```

It decides which **module** a provider belongs to by comparing its **category code** to the
literal `'mobile_money'`. That was sound while `mobile_money` was the only category in the
Mobile Money module. **F16 ended that**, and the schema now says so in two columns:

`supabase/migrations/20261204160000_agency_provider_category_registry.sql:70-105`

```sql
create table public.agency_provider_categories (
  code                  text not null unique,
  …
  agency_module         text not null,
  …
  constraint agency_provider_categories_module_valid
    check (agency_module = any (array['banking', 'mobile_money'])),
```

and `agency_service_providers.category` is a `RESTRICT` foreign key to
`agency_provider_categories(code)`. **Code and module are now different things.** The
migration's own comment on `code` says a category's module assignment must never be decided by
a name, and §3 of the Phase 7 brief forbids it in terms.

### 5.3 What creates the provider that breaks it — CONFIRMED

`tests/e2e/specs/phase7-providers.write.spec.ts:488-502`:

```ts
test.describe.serial('§11.4 — an unknown Mobile Money provider', () => {
  const providerName = `Smile Money ${suffix()}`;
  test('[P7-P6] registered under a Mobile Money category the Owner made', …
      const category = await registerCategory(page, {
        name: 'Wallet services',
        module: /mobile money/i,
```

`registerCategory` mints a code of the shape `c7_<suffix>` — **not** `mobile_money` — and
registers it with `agency_module = 'mobile_money'`. So "Smile Money qy0213":

- **is** in the Mobile Money module, and the reports correctly show it there;
- **is not** in category `mobile_money`, so `foreignNames('mobile_money')` calls it Agent
  Banking's and demands its absence.

The assertion then fails on a page that is behaving exactly as specified.

### 5.4 Why desktop passed and tablet and mobile failed — CONFIRMED

The run used **one worker** and one database, so test indices are execution order:

| Index | Test | Outcome |
| --- | --- | --- |
| 575 | `[desktop]` P6-14 | **PASS** — ran *before* the category existed |
| 611 | `[desktop]` **[P7-P6] registers the Owner-made Mobile Money category** | PASS — creates it |
| 835 | `[tablet]` P6-14 | **FAIL** |
| 1270 | `[mobile]` P6-14 | **FAIL** |

The failures are not viewport-dependent at all. They are **order-dependent**: desktop's copy
of the Phase 6 suite ran before the polluting row was written, the other two after. Any
reordering, sharding or retry would move which viewports fail, which is worth knowing before
somebody chases a responsive-layout theory.

### 5.5 Why this was passing before — CONFIRMED, and it is luck

Of the seven system categories the registry seeds
(`20261204160000…sql:404-432`), **exactly one is in the `mobile_money` module**:

| code | `agency_module` |
| --- | --- |
| `mobile_money` | `mobile_money` |
| `agency_banking`, `utility`, `school_fees`, `tv_subscription`, `airtime_data`, `other` | `banking` |

So for the seeded rows alone, `category <> 'mobile_money'` and
`agency_module <> 'mobile_money'` return the same set. The test was right by coincidence and
**became wrong the moment Phase 7 delivered the thing it exists to deliver.**

### 5.6 Recommended correction

Resolve the module through the register, in both arms:

```ts
async function foreignNames(module: 'banking' | 'mobile_money'): Promise<string[]> {
  const other = module === 'banking' ? 'mobile_money' : 'banking';
  const rows = await queryHarness<{ name: string }>(
    `select p.name
       from public.agency_service_providers p
       join public.agency_provider_categories c on c.code = p.category
      where c.agency_module = '${other}'`,
  );
  return rows.map((row) => row.name);
}
```

Note this also *fixes a second latent bug in the same helper*: the old `banking` arm used
`category = 'mobile_money'`, so a provider in an Owner-made Mobile Money category was invisible
to **P6-13** as well — P6-13 passed on all three viewports only because it was asking too
little. The join form makes both arms exact.

### 5.7 A second, smaller harness weakness in the same place — HYPOTHESIS

Both assertions scan `main`'s whole `textContent` for a provider *name*. Provider names are not
unique across categories, and nothing in the schema makes them so. Two providers with the same
name in different modules would make this assertion fail with no defect present. The join above
removes today's failure; making the assertion scan for provider **codes** rather than names
would remove the class. Offered as an improvement, not a cause — no name collision is visible
in this run.

---

## 6. A real latent defect — on `polytos-integration`, not on Track B — CONFIRMED by reading

This is not one of the 14 failures. It is the same root cause as §5, in **application** code
rather than test code, and it is already merged into the branch the client has certified.

### 6.1 The code

`app/(app)/agency/money/[providerCode]/page.tsx`, identical on `polytos-integration` and on
`polytos-finance-agency`:

```ts
 56:  getAgencyMoneyDashboard({ providerCode, categories: ['mobile_money'] }),
 …
 73:  !providers.rows.some((p) => p.code === providerCode && p.category === 'mobile_money')
 74:  ) { notFound(); }
 79:  ? providers.rows.find((p) => p.code === providerCode && p.category === 'mobile_money')
```

All three decide module membership by the **category code literal**. The surrounding comment
explains, correctly, *why* a category test is there — without it, `/agency/money/<a bank's
code>` would render a bank's agent accounts under a "Mobile Money" heading. The goal is right;
the test is the pre-F16 one.

### 6.2 What it means operationally

Migration `20261204160000` — the category registry — **is already on `polytos-integration`**
(it arrived with the certified Track B checkpoint `e12e811`), and so is the
`/agency/categories` screen that registers a category. So on the certified head, today:

- an Owner can register a new category in the **Mobile Money** module;
- a provider registered under it is correctly listed in the Mobile Money register and in every
  module report, because those read `agency_module`;
- but its own page at `/agency/money/<code>` **returns 404**, and
  `getAgencyMoneyDashboard` is filtered to `categories: ['mobile_money']`, so the provider's
  float and lines are not read at all.

**An operator can configure something the application then refuses to show them.** That is an
operational defect, not a cosmetic one.

### 6.3 Status, and why nothing has been changed

- **CONFIRMED by reading**, on both branches. Not executed: §3 of the acceptance order is a
  read-only mandate for Track B, and this file is on Phase 7's F16 surface, which §5 of the
  Phase 9 order excludes from correction *"until final Phase 7 integration."*
- The project has already fixed this exact bug once, elsewhere, and left the reasoning:
  `lib/domain/agency.ts:894` — *"This tested `category === 'mobile_money'`, which was the same
  answer while that was the only category in the Mobile Money module … §3 forbids deciding
  module membership by a name."* `agentAccountNoun()` takes `agencyModule`. **The money page
  was not given the same treatment.**
- Recommended correction, for Phase 7 and not for this branch: have `getAgencyProviders()`
  carry each provider's `agencyModule`, then test that in all three places, and give
  `getAgencyMoneyDashboard` a module argument rather than a category list.
- It is carried as a prepared Phase 7-dependent acceptance scenario (**P7X-02** in
  `ACCEPTANCE-TEST-MATRIX.md` §4), so the final integrated release is required to prove it
  before Phase 10 can be certified.

### 6.4 Why CI is green on it

No test on either branch opens `/agency/money/<code>` for a provider in an Owner-made
category. `[P7-P6]` registers one and `[P7-P7]` exercises its lines, and both pass — neither
visits the provider's own page. **The gates are green because nothing asks the question.**

---

## 7. Failure 13 — `[P7-P9]` the retired service: unfinished, and the test hides why — CONFIRMED mechanism, HYPOTHESIS cause

### What the log says

```
Locator: getByText(/Service retired/i)
Error: element(s) not found     (20s)
> 683 | await expect(page.getByText(/Service retired/i)).toBeVisible({ timeout: 20_000 });
```

### What is CONFIRMED

- **The backend is built and works.** `20261204200000_agency_service_registry.sql` applied
  cleanly, and **`[P7-W11]` — "a retired method is refused by the posting layer, not just
  hidden" — PASSED.** The database refuses transactions through a retired service.
- **The success message exists**, at `lib/agency/actions.ts:1452`:
  `'Service retired. It takes no new transactions, and every one already recorded through it
  keeps its place in the reports.'`
- **The form exists**, at `app/(app)/agency/providers/page.tsx:628-672` — "Retire a service, or
  bring one back", `action={setServiceActiveAction}`, with the three fields the test drives.
- **The form renders its action's message.** `components/agency/category-forms.tsx:185-188`:

```tsx
{result?.message === undefined ? null : (
  <Alert tone={result.ok ? 'success' : 'danger'} className="mb-3">
    {result.message}
  </Alert>
)}
```

So the plumbing is complete end to end. **Had the action succeeded, the string would have been
on the screen.** The action therefore returned a *failure*, which the same `<Alert>` rendered
in `danger` tone — and the test, which waits only for the success string, never looked at it.

### What is HYPOTHESIS

Which precondition refused. `set_agency_transaction_type_active`
(`20261204200000…sql:332`) has four, each raising its own message: not authorized
(`42501`), `p_is_active is null`, no such service type, and
`'% % is already %.'` when the state is unchanged. The Owner holds `agency:providers` —
`[P7-P6]` and `[P7-P8]` both registered categories and providers through it — so
authorization is not the candidate. The likelier ones are that the `Service` select offered no
option matching the freshly registered service (its provider is registered but not yet
*activated*, and activation has five preconditions of its own), or that the service was
created inactive. **Not determined, and not determinable without running it.**

### Recommended correction — one line, and it answers §7 and §8 together

Assert the alert, not the sentence. Immediately after the click:

```ts
const alert = page.getByRole('alert').first();
await expect(alert).toBeVisible({ timeout: 20_000 });
await expect(alert).toHaveText(/Service retired/i);   // fails *with the refusal quoted*
```

Both remaining Phase 7 failures (§7 and §8) currently present a server refusal as a silent
20-second timeout. With the assertion above, **one run prints both root causes.** That is the
single highest-value change Claude 2 can make before investigating either further.

---

## 8. Failure 14 — `[P7-W1]` registering a category: NOT root-caused

Recorded honestly as unresolved, with the search narrowed so Claude 2 does not repeat it.

### What the log says

```
Locator: getByText('cat_4urefr').first()
Error: element(s) not found     (20s)
> 238 | await expect(page.getByText(code, { exact: false }).first()).toBeVisible({ timeout: 20_000 });
```

### What is CONFIRMED — and it rules out the obvious theories

- **Registering a category through this form works.** `registerCategory()`
  (`phase7-providers.write.spec.ts:122-170`) drives the same form and makes the **same
  assertion** — `getByText(code).first()` visible, 20s — and it succeeded three times in this
  run, at indices 611, 613 and inside 614.
- **The register renders the code unconditionally**, for every row, with no cap:
  `app/(app)/agency/categories/page.tsx:265` —
  `<TableCell header><span className="font-mono text-xs">{category.code}</span></TableCell>`.
  Had the row been written and read back, the assertion would have passed.
- **Every schema constraint accepts P7-W1's inputs.** Checked individually against
  `20261204160000…sql:91-128`: `cat_4urefr` satisfies `code_shape`; `4570` satisfies
  `income_series` (`^45[0-9]{2}$`); `2290` satisfies `payable_series` (`^22[0-9]{2}$`);
  "Cash, payable" satisfies `admits_a_float_model`; a lone `payment` satisfies
  `directions_valid`. Only `code` is unique — no other uniqueness can collide.
- **Account 4570 exists and is usable.** `20261107000200_agency_chart_of_accounts.sql:114` —
  `('4570', 'Agency Service Fees', 'income', 'credit', true, 'active', …)` — so the
  account-validating trigger's income/postable/active test passes. **And `[P7-P9]` registered a
  category with `income: /4570/` successfully**, which settles it: 4570 is not the cause.

### What remains — HYPOTHESIS

After the above, the only material difference between P7-W1 and the helper that succeeds is:

| | helper (`registerCategory`) | `[P7-W1]` |
| --- | --- | --- |
| Name filled | `` `${options.name} ${code}` `` — **the name contains the code** | `'Insurance premiums'` — it does not |
| Directions | `setChecked(wanted)` on **every** direction, clearing the rest | `.check()` on "Payment" only |

The helper's own comment records that the form **arrives with "Payment" already ticked**, so
P7-W1's single `.check()` is a no-op and the submitted direction set should be identical. That
leaves the name. Because the helper embeds the code in the name, the code appears **twice** on
the page after a successful save — in the Code column *and* inside the Category column — while
P7-W1's appears once. Why that would change a `toBeVisible()` outcome is not explained by
anything read here, so **it is a lead, not a cause.**

### Recommended next step

Apply §7's alert assertion to this test too, and run it alone. Either the alert carries the
server's refusal — in which case the cause is named in one run — or it reports success, in
which case the row was written and the question becomes why the register did not show it, and
a screenshot of the register answers that. **Do not start by changing the form.**

---

## 9. The non-findings — checked, and deliberately not raised

Written down so Claude 2 does not spend time on them.

| Looked at | Why it is not a finding |
| --- | --- |
| **The conditional authorization guard.** `set_agency_transaction_type_active` and `revise_agency_transaction_type` wrap their capability check in `if auth.uid() is not null and not (…)`, so a caller with no JWT skips it — unlike `register_payment_channel`, which checks unconditionally. | **The house pattern, and it predates Phase 7 by two months.** `git grep` finds the same conditional guard **228 times across 79 migration files on `polytos-integration`**. Via PostgREST `auth.uid()` is never null for an `authenticated` request, so the Data API surface is unaffected. Not a Phase 7 regression and not raised. The *inconsistency within* `20261204170000` (8 unconditional, 11 conditional) is cosmetic. |
| **Migration ordering and duplicate versions.** | All of Track B's Phase 7 migrations sit in `20261204150000`–`20261204200000`, outside Track A's reserved `20261204010000`–`20261204095959`. No collision, and either ordering yields the same schema. Unchanged from `COMBINED-MIGRATION-PLAN.md`. |
| **Migrations applying cleanly.** | The database job's log shows every migration applying to a clean database, 0 errors, ending `migrations applied to a clean database.` The gate failed *after* that, in `check:security`. **The schema is fine.** |
| **The `NOTICE: trigger … does not exist, skipping` lines.** | Expected. Every `drop trigger if exists` in an idempotent migration prints one on a first run. Not errors. |
| **Financial, authorization and RLS coverage.** | Every test in `security.spec.ts`, both anonymous Data API probes, and the whole Phase 2 authorization spec passed on all three viewports. No financial posting, approval, disbursement, reversal or reconciliation test failed. |

---

## 10. Integration implications

Ordered by when they bite.

1. **The security baseline is a merge trap, and it must be a union.** Measured, not assumed:
   Track B's 179 entries are a **strict subset** of the integration branch's 192 — 0 entries
   exist only on Track B, and 0 of the 179 shared entries differ by even a character. The
   integration branch's 13 extra are all Track A's Phase 8 membership-settings functions
   (`save_membership_*`, `membership_terms_*`, `set_monthly_repayment_convention`, …).
   **The merged baseline is 192 + Phase 7's 11 = 203.** Resolving this file by taking either
   side wholesale is wrong in both directions: Track B's side silently drops 13 reviewed Phase
   8 exposures; the integration side leaves Phase 7's 11 unreviewed and the gate red. Take the
   union, then run `--update` on the merged head and confirm it changes nothing.

2. **The §5 Phase 6 failures will reproduce on `polytos-integration` the moment Phase 7's
   remaining commits land.** Confirmed: the integration branch already carries the category
   registry migration *and* the unfixed `foreignNames()` at
   `tests/e2e/specs/phase6-agency.spec.ts:425`, but **not** `phase7-providers.write.spec.ts`.
   Nothing on it yet creates a Mobile Money category whose code is not the literal, so the
   suite is green. Merging the spec without the helper fix turns the integration branch's
   browser gate red by exactly these 10. **Fix `foreignNames()` in the same merge.**

3. **§6's money-page defect is already on the certified head** and is not covered by any
   test on either branch. It needs a Phase 7-scoped correction and a scenario. Both are
   prepared: the correction is described in §6.3 and the scenario is **P7X-02**.

4. **The `'Bank Transfer'` label decision is Track A's too.** If Claude 2 corrects the label
   (§3's recommendation), the merge is clean. If Claude 2 instead edits the test, the merged
   head carries a user-visible wording change to a screen approved in Phase 1, and
   `tests/integration/payment-ui.test.tsx:235` and `tests/unit/payment-allocation.test.ts:171`
   — both Track A's, both asserting `'Bank Transfer'` — **will fail on the merged head.**
   Those two files are not on Track B, so Track B's CI cannot see them. Worth saying out loud:
   **editing the E2E test to accept `'Bank transfer'` turns two green Track A tests red after
   the merge.** Correcting the label keeps all three green.

5. **Nothing here blocks the merge on financial or security grounds.** Four of the five causes
   are stale tests or a label; the fifth is two unfinished Phase 7 screens. No correction
   recommended in this document touches a posting function, a capability, an RLS policy or a
   financial rule.

---

## 11. Recommended order of work, for Claude 2

Smallest first, so the next CI run is informative rather than merely different.

| # | Do | Cost | Gate it clears |
| --- | --- | --- | --- |
| 1 | Review the 11 exposures (§1.3 is the review), run `check-database-security.mjs --update`, write a classification and reason for each | ~20 min | **database → green** |
| 2 | Correct the `bank` label in two places (§3) | 2 lines | 1 E2E failure |
| 3 | Update the savings assertion (§4) | 1 line | 1 E2E failure |
| 4 | Fix `foreignNames()` to join the category register (§5.6) | ~8 lines | **10 E2E failures** |
| 5 | Add the alert assertion to `[P7-P9]` and `[P7-W1]` (§7) | 2 × 3 lines | 0 — but **names both root causes in one run** |
| 6 | Then investigate `[P7-P9]` and `[P7-W1]` with the refusals in hand | unknown | the last 2 |

Steps 1–4 are mechanical and clear **11 of the 14 browser failures and the whole database
gate**. Step 5 costs six lines and converts the remaining two from a silent timeout into a
quoted error message. **None of steps 1–5 requires a decision about Phase 7's design.**

§6 is separate: it is a real defect, it is on the integration branch, and it should be
corrected as part of final Phase 7 integration rather than before it.

---

## 12. What this review does not claim

- **That anything was executed.** Nothing was. Every finding comes from the two CI job logs
  and from reading source at `f0aa6f7` and `3aba281`. §3, §4 and §5's causes are confirmed
  because the log quotes the locator and the source quotes the string it was looking for; §7's
  cause is not confirmed and §8's is not found.
- **That Track B was modified.** It was not. `polytos-finance-agency` stands at `f0aa6f7`,
  unmoved, and no correction in this document has been applied to any branch.
- **That the 1,359 passes certify Phase 7.** They do not. Phase 7 is incomplete by Claude 2's
  own account, two of its own scenarios fail, and §6 names a defect no test asks about.
- **That clearing these 14 makes Phase 7 ready to merge.** It makes the gates green. Phase 7's
  own completion, its certification, and the final integration are separate acts, and §14 of
  the acceptance order requires approval before the last of them.
- **That §8 is solved.** It is not. It is narrowed, and the narrowing is recorded so the next
  attempt starts where this one stopped.

---

## 13. Addendum, 7 December 2026 — Track B at `3907cd1`: three failures left, and none of them is Phase 7

This review was written against `f0aa6f7`. Claude 2 has since pushed five commits to
`polytos-finance-agency`, ending at **`3907cd1`**, and the picture has changed enough that
acting on §11's order of work without reading this first would waste a day.

**Track B was not modified to produce any of what follows.** Everything here comes from the CI
log, from reading source with `git show`, and from experiments run on `polytos-integration`.

### 13.1 Where the gates now stand — CI run 47817023239

| Gate | Then (`f0aa6f7`) | Now (`3907cd1`) |
| --- | --- | --- |
| checks, unit/integration, build | PASS | **PASS** 4m54s |
| security release rehearsal | PASS | **PASS** 3m54s |
| database (real PostgreSQL) | **FAIL** — 11 unreviewed baseline entries | **PASS** 6m55s |
| browser E2E | **FAIL** — 14 of 1,427 | **FAIL** — **3 of 1,427**: 1,424 passed, 3 failed, 54 skipped, 33.0m |

**All fourteen are fixed, and the three that remain are new ones.** §1 is closed — the database
gate was a bookkeeping failure and it has been put right. §§3, 4 and 5 are closed: the
mis-cased letter, the copy change and the ten module-boundary failures are gone. So are the two
that were genuinely unfinished Phase 7 work, which this review could only narrow: **`[P7-P9]`
the retired service and `[P7-W1]` registering a new provider category both pass on `3907cd1`**,
the second of which §8 left explicitly un-root-caused. Claude 2 found it.

### 13.2 The three failures, and what they are not

| | Spec | Width | Screen |
| --- | --- | --- | --- |
| 1 | `phase7-counter.write.spec.ts:1463` `[P7-C21]` | desktop | `/agency/record`, after the provider is taken out of service |
| 2 | `phase7-registries.spec.ts:319` `[P7-R9]` | mobile | `/agency/record` |
| 3 | `phase7-registries.spec.ts:319` `[P7-R9]` | mobile | `/agency/float/replenish` |

**All three fail on the same line of the same helper** — `evidence.ts:49`,
`page.screenshot({ fullPage: true })` — with:

```
Error: page.screenshot: Protocol error (Page.captureScreenshot): Unable to capture screenshot
Call log:
  - taking page screenshot
  - waiting for fonts to load...
  - fonts loaded
```

**Not one assertion failed in any of them.** In all three the test had already asserted what it
exists to assert — no error boundary, the heading visible, a control visible, no sideways
overflow, and in `[P7-C21]` that the two withdrawn services are no longer offered at the
counter — and then failed while *saving a picture of the result*. The behaviour Phase 7 was
commissioned to deliver was verified in every one of the three.

### 13.3 Five explanations tested, and five disproved

The obvious theory is that these pages are too tall to capture. **It is wrong**, and it is worth
saying how wrong, because it is where the next day would otherwise go. Each of these was run on
`polytos-integration`, on Playwright 1.63.0 and the Chromium it pins — the same versions CI
uses:

| Theory | Experiment | Result |
| --- | --- | --- |
| The page exceeds Chromium's 16,384px limit | Synthetic pages at 390px wide, 8,000 → 65,000px tall | **Captured, all of them.** No limit at 16,384 |
| Height × device pixel ratio exceeds it | Pixel 7 emulation, dpr 2.625, up to 10,000 CSS px — 26,250 physical | **Captured** |
| It is the real pages that are too big | The live `/agency/providers` at mobile: **13,423 CSS px, 35,235 physical px** | **Captured** |
| A fixed or sticky element with `backdrop-filter` defeats `captureBeyondViewport` | Fixed bar, sticky header, and a full-screen overlay, each with `backdrop-filter`, at both widths | **Captured, all six** |
| An infinite CSS animation stops the frame settling | A `position: fixed` element animating forever, both widths | **Captured** |

### 13.4 What the run's own evidence settles

**The same page, at the same width, in the same run, captured once and failed once.**
`/agency/record` at desktop was captured successfully by `[P7-R9] the counter is usable at this
width`, and failed in `[P7-C21]` — and the `[P7-C21]` state is the *smaller* of the two, because
the provider's two services have just been withdrawn from the Service list. A page cannot be
deterministically too large to capture when a larger version of itself captured minutes earlier.

The same holds at mobile, where `/agency/providers` — by far the tallest screen in the suite —
captured without complaint, while two much shorter forms did not. Both failing screens captured
successfully at desktop and at tablet in that same run.

**Conclusion, and it is the useful one: this is a transient capture failure in the harness, not
a property of any page and not a defect in Phase 7.** Three captures of well over a hundred, in
a 33-minute single-worker run on a shared runner. The mechanism inside Chromium is not
established from outside — the artefacts that would settle it (`trace.zip`, `error-context.md`)
are served from an Azure host this environment's egress proxy refuses, so they could not be
read, and that is a limit of this review, not a finding.

### 13.5 The correction — harness-only, and it weakens nothing

`retries: 0` and `workers: 1` are deliberate and should stay: the suite shares seeded money, and
retrying a write test would judge a book its first attempt wrote. So the fix belongs in
`evidence()`, which takes pictures and asserts nothing:

```ts
// evidence.ts — a failed capture must be recorded, never silently swallowed,
// and must not fail a test whose assertions have already passed.
try {
  await page.screenshot({ path: file, fullPage: true });
} catch {
  try {
    // Second attempt, viewport only: the capture that fails is the
    // beyond-viewport one, and a smaller picture is better than none.
    await page.screenshot({ path: file });
    test.info().annotations.push({
      type: 'evidence-degraded',
      description: `${name}: full-page capture failed; viewport captured instead`,
    });
  } catch (error) {
    test.info().annotations.push({
      type: 'evidence-missing',
      description: `${name}: ${String(error)}`,
    });
  }
}
```

Three properties make this honest rather than convenient:

1. **No assertion is touched.** Every `expect` in all three tests stays exactly as it is, and
   each of them already passed.
2. **Nothing is hidden.** A degraded or missing capture is written into the test's annotations
   and appears in the report, so a screenshot that stops being taken is visible rather than
   quietly absent — which is what a bare `catch {}` would buy.
3. **It is Claude 2's file to change**, on Track B. Nothing here has been applied to it.

**What not to do:** do not make the pages shorter to suit the screenshotter, do not drop the
`[P7-R9]` captures, and do not set `retries: 1` to paper over it — that last would let a failed
write test re-run against the money its first attempt moved.

### 13.6 What this means for certification, and for the merge

With the three screenshots dealt with, Phase 7's browser gate has **no known failing
assertion**, and the other three gates are green on `3907cd1` today. That is the state in which
Claude 2's certification becomes a question of Phase 7's own completeness rather than of CI.

**For the final integration, two things follow:**

- `tests/e2e/specs/evidence.ts` **is a merge conflict waiting to happen** — Track A added
  `evidencePhase10()` and the `phase-10` folder to it, Track B added the `'phase-7'` phase.
  Both halves are wanted, and the hardening above belongs in the merged file. It is listed in
  the integration runbook for that reason.
- The failure mode is not Track B's alone. The same helper takes Phase 10's 55 captures, and the
  same transience can hit them on a loaded runner. The merged suite should carry the
  hardening whatever Track B does with it.

**§6 of this review still stands and is still unfixed**: the dynamic Mobile Money category
dashboard returns 404 for a category an Owner is allowed to create. It is on
`polytos-integration` today, no test asks about it, and it is step 6 of the final integration
order.

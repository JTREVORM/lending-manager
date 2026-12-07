# Step 6 — integrating the withdrawal fee correction

**Written** 7 December 2026 · Runbook §6 · Authorization §6

The correction the authorization anticipated now exists, and so does an independent
acceptance suite for it on a third branch. Both arrived after the Track B and Track C merges
that produced `8f58905`, so neither is in it.

## What arrived

| Branch | Head | Based on | Scope |
| --- | --- | --- | --- |
| `claude/polytos-phase-7-withdrawal-fee-ukho72` | `d05539f` | `3d0e2c8` (Track B's merged head) | the correction |
| `polytos-release-qa` | `e124719` | `21cea1d` (Track C's merged head) | its independent acceptance |

### The correction, `d05539f` — "Let the counter say how a withdrawal fee crossed it"

1,792 insertions across twelve files, and **narrowly scoped**, as §6 requires: four source
files, three test files and five desktop captures. No migration, no schema change, no
reporting change.

| File | |
| --- | --- |
| `lib/domain/agency.ts` | +50 — the two fee modes, their labels, and `agencyDirectionPaysOut` |
| `lib/validation/agency.ts` | +110 |
| `lib/agency/actions.ts` | +13 |
| `components/agency/record-form.tsx` | +284 — the control itself |
| `tests/unit/agency-fee-mode.test.ts` | +254 |
| `tests/integration/agency-ui.test.tsx` | +392 |
| `tests/e2e/specs/withdrawal-fee-mode.write.spec.ts` | +730 |

Two things in it are worth recording, because they are the kind of judgement that does not
survive a summary:

- **It asks the question the way the database asks it.** `agencyDirectionPaysOut` is
  `direction !== 'deposit' && direction !== 'payment'`, not `=== 'withdrawal'`, because
  `post_agency_transaction()` derives `v_money_in` from exactly that list and
  `create_agency_transaction()` refuses a fee mode on exactly its members. The two agree on
  every direction a counter can record today and stop agreeing the moment a fourth paying-out
  direction is registered — at which point the screen would offer a control the database
  refuses, or withhold one it requires. This is the same discipline F17 applied to the channel
  register, and it is right.
- **NULL is not a third mode.** It means `deduct_from_payout`, which is what every transaction
  recorded before Phase 4E did, and it is the only value a deposit may carry.

The compiled-in strings it does add are the *labels for two domain enum values*, not a register
of providers or channels, so they do not reintroduce what F16 and F17 removed.

### The acceptance, `e124719`

Four commits: the independent acceptance of the seven requirements
(`tests/db/withdrawal-fee-modes.acceptance.test.ts`, 560 lines, with a config of its own), a
P7X correction — *"stop the suite reading a register before its own write lands"* — the
approved QA-D3 scope clarification recorded beside the finding, and a reassessed release review.

## Two defects this integration has to resolve

Both are integration defects in the strict sense: each exists **only** because the branches are
separate, and neither track could have fixed it alone.

### 1. The shared `db` project swallows a suite built to own its own database

`e124719` fails two of its four gates. The database gate reports **37 failed suites**, and the
cause is not in any of them.

`vitest.config.mts`'s `db` project includes `tests/db/**/*.test.ts` and names its exceptions in
an explicit `exclude` list — nineteen entries, each a suite that commits global state. The new
acceptance suite is in `tests/db/`, is not in that list, and **commits providers, agent lines
and posted transactions and then reverses one**. So the shared project ran it against the shared
database and poisoned every suite that reads `branch_cash_position` or counts providers.

Track C saw the hazard and wrote a standalone config to avoid it, recording in its header that
*"Claude 1 can wire this in at integration by adding one project to the shared config."* What
the header does not say — and what their branch could not show them, because the failure looks
like 37 unrelated suites breaking — is that **adding the project is not sufficient**. The file
has to be excluded from the shared project as well, or both run it.

Resolution: add the exclusion **and** the project, and append it to `test:db`, taking it from 22
projects to 23.

### 2. Track C's `[FM-UI]` test is red on Track C's branch by design

`withdrawal-fee-modes.acceptance.test.ts` reports **1 failed of 12**, and it is `[FM-UI]`, which
walks `app`, `components`, `lib/data` and `lib/agency` and asserts that something mentions the
fee mode:

> *no screen, action or data function mentions the fee mode: the withdrawal fee mode interface
> is not implemented, so a cashier cannot choose between deducting the fee and collecting it,
> and every withdrawal the counter posts takes the NULL default*

That is the finding written as an assertion. The screen it looks for is on `d05539f`, a branch
Track C does not have. **The test is correct and the branch is correctly red**; merging both
turns it green. It is recorded here so that Track C's red CI is not mistaken for a defect in
their work, and so that nobody "fixes" the test.

### 3. One ordinary lint failure

`tests/db/withdrawal-fee-modes.acceptance.test.ts:527:13` — `const { join } = await
import('node:path')` trips `@typescript-eslint/unbound-method`. This one is not an integration
defect, just a failure their own gate caught; it is fixed in place.

## Status

Neither branch is merged yet. `d05539f`'s own CI run (47899674416) had not reported when this
was written, and the integrated head's browser gate was still running, so nothing was pushed on
top of it.

## Review of the correction itself

Read before merging, for genuine defects rather than taste.

**The control.** A labelled select, a hidden `customerFeeMode` field for the server action,
field errors surfaced under the box, and an `aria-live="polite"` summary that says what the
customer receives and what they hand over. The amount field's own label changes with the mode —
*"Fee amount (UGX)"* when it is deducted, *"Customer fee (UGX)"* when it is not — and so does
its helper text. Choosing a direction that pays out and leaving the mode blank prompts for it.
No defect.

**One case checked properly.** The live preview goes blank when a deducted fee meets or exceeds
the payout, which looked at first like a case being hidden. It is not: `post_agency_transaction`
computes the cash leg as `principal_amount - customer_fee` and then refuses it —

> *A customer fee of % leaves nothing to pay out against a principal of %.*

— with the sibling guard on the commission beside it. There is no CHECK constraint comparing the
two columns and there does not need to be; the posting function is the only way the figure is
written. The screen declining to preview an impossible figure and the engine refusing to post it
are consistent.

The one thing I would note without fixing, because it is not release-critical and the order
limits this to genuine defects: the screen could say *why* the preview is blank rather than
simply blanking it. The counter still gets a clear message, just at post time rather than while
typing. **Recorded as a nit, not a defect, and not changed.**

---

## Two defects the full browser gate found, and the correction caused both

The `browser` gate on `9f3e9f2` reported **2 failed, 1555 passed**. Both failures trace to this
correction, and **neither is a fault in the application**. The isolated `withdrawal-fee-modes`
project and the `[FM-UI]` checks were green throughout, which is exactly why these two survived
to the gate: each only appears when the correction's code and the Agency suite run together.

### 1. `[FM-2]` asserted one till's account code and posted into another

The failure read:

```
- "code": "1320.DEMO_MTN.BR2601"
+ "code": "1320.DEMO_MTN.BR2601.T7"
```

`recordWithdrawal` chose the till like this:

```ts
const first = await till.locator('option').first().getAttribute('value');
await till.selectOption(first ?? '');
```

— **whichever option came first** — while all nine assertions in the suite name
`1320.DEMO_MTN.BR2601`, which is the *main* till's float account.
`open_agency_provider_float_account` leaves the first till of a provider-and-branch pair
unsuffixed and gives every later one a `.T<n>`, so those two agree only while DEMO_MTN has a
single till at BR2601. That was true when this suite ran on its own and false in the full run.
Measured on a local reproduction at test 122 of 946:

| Code | Till |
| --- | --- |
| `1320.DEMO_MTN.BR2601` | `main` |
| `1320.DEMO_MTN.BR2601.T2` … `.T7` | six opened by the Agency specs |

All seven active, `main` included, so the main till is still offered. **The posting was correct
every time** — the money went to the float account of the till the officer selected. The
expectation was reading a different till's account.

Fixed in the test, by selecting the main till by name and failing loudly if it is not offered.
Deriving the expected code from the selection instead would have meant threading it through the
`WATCHED` constant and eight balance-delta assertions — a redesign of the suite, which §1
excludes, for no gain in what is actually being tested: fee modes at the ordinary counter till.

### 2. The correction silently disabled `agency-money`'s only route to a database guard

`agency-money.write.spec.ts:1328` drives a deliberate branch-and-till mismatch past the screen —
*"which is what a stale page or a hand-made request would do"* — and expects the database to
refuse it. It did so by setting the Branch `<select>`'s DOM value directly.

`d05539f`, this correction, added a line beside that select:

```tsx
<input type="hidden" name="branchId" value={branchId} />
```

That hidden input carries React state and **it is what the action reads**. Moving the select no
longer changes what is submitted, so the form sent a *consistent* branch and till, the database
had nothing to refuse, and the test failed waiting for a refusal that should not have come.

**This is worth separating into two findings.**

The change itself is an improvement: the browser can no longer send a mismatched branch at all,
which is defence in depth, and the database guard behind it —

> *Float account % belongs to a different branch than the till claiming it.*

— is present and unchanged. Nothing regressed.

But **it removed the browser suite's only exercise of that guard, and nothing failed to say so**
until the full gate ran. Fixed by poking the hidden input as well as the select, which is what a
stale page or hand-made request would now carry, restoring the test's intent against the new
form. The guard is exercised again.

The second finding is the general one, and it is for the client rather than for me to act on: a
correction scoped to one screen moved a value from a `<select>` into a hidden field, and the only
thing that noticed was a 41-minute browser gate. The isolated project that was built to verify
this correction could not have caught it, because the test it broke belongs to another suite.

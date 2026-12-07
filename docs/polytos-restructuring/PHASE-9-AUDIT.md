# POLYTOS — Phase 9 Usability Audit

Prepared on `polytos-integration` (Track A `23e084d` + Track B `e12e811`, now at `4bc1570`)
while Claude 2 completes Phase 7.

**Two authorizations, in order.** The audit was begun under §7 of the preliminary integration
authorization, which was explicit on both halves — *"Correct integration-related defects
immediately. Do not begin broad Phase 9 redesign or modify payment-method components that
Claude 2 is currently restructuring"* — so every finding below was either corrected because the
merge caused it, or logged because it did not.

The **Preliminary Integration Acceptance and Accelerated Phase 9 Preparation** order of
7 December 2026 then changed what may be done about them. Its §4 authorizes the complete
usability audit at the three viewports across every relevant route and role, **and narrowly
scoped corrections** in areas that do not overlap Claude 2's work, naming the nested `<main>`
landmark in `not-found.tsx` and the unused route constants specifically. Its §5 keeps the
exclusion list; its §7 asks that independently verified minor defects be corrected immediately
and major architectural changes reported before implementation.

So from §7 of this document onwards, a finding has a **correction** record as well: what was
changed, the evidence before and after, how it was verified, and what it still depends on.
Nothing outside §3's exclusion list has been redesigned, and no financial rule, capability or
migration has been touched by any of it.

---

## 1. Classification, and what each class means

| Class | Meaning | What happens to it |
| --- | --- | --- |
| **CRITICAL** | A person cannot complete the task, or the screen misleads them about money | Corrected at once. None was found |
| **HIGH** | The task can be completed, but wrongly or only by someone who already knows the system | Corrected, unless §3 or §5 excludes the file it lives in |
| **MEDIUM** | Noticeably awkward, inconsistent, or speaks to the reader as a developer | The same |
| **LOW** | Cosmetic, or dead weight nobody sees | The same, when the correction is small and independently reviewable |

Under the earlier authorization only integration-related defects could be corrected, so the
column above read "raised for Phase 9" for everything else. §4 of the acceptance order changed
that, and the column now says what actually governs: **the exclusion list, not the class.** A
LOW finding outside Claude 2's work is corrected; a MEDIUM finding inside it is held, and
F9-02 is exactly that case.

Each finding states **how it was found**, because a finding from reading the source and a
finding from a browser at 390 px are not the same kind of evidence, and only the second can
show overflow.

---

## 2. State of this audit

| Pass | Covers | State |
| --- | --- | --- |
| **P-A. Static** | Navigation links against the route tree; landmark structure; image alternatives; technical vocabulary in user-facing copy | **done** — §4 |
| **P-B. Desktop, 1440×900** | 62 Owner screens, 7 Secretary screens, 9 portal screens | **done** — §5 |
| **P-C. Tablet, 834×1112** | The same 78 screens | **done** — §5 |
| **P-D. Phone, 390×844** | The same 78 screens | **done** — §5 |
| **P-E. Landmarks, labels, console** | One `<main>`, one `<h1>`, every control named, no console error, no error boundary, nothing empty | **done** — §5 |
| **P-F. Clipped content** | Whether anything is cut off with no way to reach it | **done** — §5.2 |
| **P-G. Corrections** | The three findings §4 authorizes correcting, each verified before and after | **done** — §7 |
| **P-H. Manager, Member and Client roles** | The three the first sweep did not sign in as, walked through the navigation each shell actually renders | **done** — §9 |

**438 page loads in total.** 234 in §5 — 78 screens at three viewports, signed in as the
Owner, the Secretary/Treasurer and a borrower — and 204 in §9, walking the navigation the shell
renders for the Manager, a Member and a non-member Client, again at three viewports.
Screenshots of actual defects are in `evidence/phase-9/` and named in the findings they belong
to; the role pass has its own log, `evidence/phase-9/role-sweep.log`.

---

## 3. Deliberately out of scope

| Out of scope | Why |
| --- | --- |
| Payment-method components | §7. Claude 2 is restructuring them under F17; a finding there would be against code that is being replaced |
| The Agency rail's shape | Was out of scope because Phase 6 was unapproved. **Phase 6 is now accepted** (7 December 2026), so the shape is settled; it is audited with the Phase 7 screens at the final integration, not before, because Phase 7 is still changing what sits on the rail |
| Anything requiring a redesign rather than a repair | §7 forbids beginning broad Phase 9 work |

---

## 4. Findings from the static pass (P-A)

### 4.1 Navigation and links — clean

Every value in `config/app.ts`'s `ROUTES` was resolved against the real route tree (132
`page.tsx` files, route groups stripped, dynamic segments matched by shape). **No navigation
entry points at a route that does not exist**, in either track's half of the merged rail.

Two apparent misses were checked and are not defects: `/api/health` is a route handler rather
than a page, and `/agency/accounts` has no index page but is only ever linked with an account
id appended, which resolves to `app/(app)/agency/accounts/[accountId]/page.tsx`.

### 4.2 Images — clean

Every `<img>` in the application carries a meaningful `alt`: the client, guarantor and portal
photographs all do. No finding.

---

### F9-01 — two `<main>` landmarks on any not-found page inside the application

| | |
| --- | --- |
| **Class** | **HIGH** |
| **Where** | `app/not-found.tsx:9` |
| **Found by** | reading the source, then confirmed in a browser while diagnosing an unrelated harness defect: `locator('main')` resolved to **2** elements |
| **Integration-related?** | **No.** `app/not-found.tsx` is byte-identical on both tracks and was not touched by the merge. It predates both |

`app/not-found.tsx` renders its own `<main>`. It is the only `not-found.tsx` in the
application, so Next.js renders it inside whichever layout is active — and both shells already
provide one: `components/layout/sidebar-toggle.tsx:222` renders `<main id="main-content">` for
the `(app)` group, and `components/layout/portal-shell.tsx:123` renders one for `(portal)`. Any
route inside either group that calls `notFound()` therefore produces a `<main>` inside a
`<main>`.

**Why it matters to a person.** Two main landmarks on one page is an accessibility defect, not
a cosmetic one: a screen reader's "skip to main content" becomes ambiguous, and the second
landmark is the one with the real message in it. The reader most likely to meet a not-found
page is a member of staff who has followed a stale link — exactly the person who needs the
message found quickly.

**The repair** is to have the copy inside each shell render a `<div>` and let the shell own
the landmark. **Corrected** under §4 of the acceptance order, which names this defect: see
§7.1.

---

### F9-02 — "No migration, and no developer" is addressed to a developer

| | |
| --- | --- |
| **Class** | **MEDIUM** |
| **Where** | `app/(app)/agency/categories/page.tsx:344`, the description under "Register a category" |
| **Found by** | scanning user-facing string literals for implementation vocabulary |
| **Integration-related?** | **No.** Track B's Phase 7 work (F16), unchanged by the merge |

The card an Owner uses to register a provider category is described to them as:

> "No migration, and no developer. What the Owner chooses here is constrained to the chart of
> accounts the business already has."

The sentence is true, and it is the point of F16 — the whole purpose of making the category a
row rather than a constraint is that nobody has to deploy anything. But it is written for
someone reading the change, not for the Owner reading the screen. "Migration" and "developer"
are words the Owner has no reason to know, and the second sentence then refers to them in the
third person ("What the Owner chooses here") while they are the one reading it.

§7 names "unnecessary technical terminology" as one of the things to review, and this is the
clearest instance of it in the merged application.

**Held, not corrected.** §4 of the acceptance order puts confusing developer terminology in
scope; §5 excludes provider category configuration by name, and this is that page. §5 wins, and
says what to do instead: document it here for correction after final Phase 7 integration.

So that the correction is a one-line edit when the time comes, here is the replacement wording.
It keeps the promise the sentence is making — that nobody has to deploy anything — and makes it
to the person reading the screen:

```diff
-          description="No migration, and no developer. What the Owner chooses here is constrained to the chart of accounts the business already has."
+          description="Add a category yourself, at any time. You can only point it at accounts that are already in the business's chart of accounts."
```

The second finding on this page, F9-03, is the same one-line shape, and the two are best taken
together — or taken by Claude 2 with F16, where the sentence was written.

---

### F9-03 — "Installed with the schema" in the category revision history

| | |
| --- | --- |
| **Class** | **MEDIUM** |
| **Where** | `app/(app)/agency/categories/page.tsx:644` |
| **Found by** | the same scan |
| **Integration-related?** | **No.** Track B's, unchanged by the merge |

The revision history's "changed by" column falls back to `'Installed with the schema'` for the
seven system categories, which have no author because they were seeded. The fallback is the
right idea — the column must say *something*, and leaving it blank would read as missing data —
but "schema" tells the Owner nothing. "Supplied with the system" says the same thing in words
they have.

**Held**, for the same reason as F9-02: the same excluded page. Suggested replacement, for
after Phase 7 lands:

```diff
-                        {revision.changedByName ?? 'Installed with the schema'}
+                        {revision.changedByName ?? 'Set up when the system was installed'}
```

---

### F9-04 — a route constant pointing at a page that does not exist

| | |
| --- | --- |
| **Class** | **LOW** |
| **Where** | `config/app.ts:262`, `newCapitalFunding: '/finance/capital/new'` |
| **Found by** | resolving every `ROUTES` value against the route tree |
| **Integration-related?** | **No.** Track A's, predating the merge |

There is no `app/(app)/finance/capital/new/page.tsx`; capital is registered on
`/finance/capital` itself. The constant is referenced nowhere in the application — only in a
comment in `tests/e2e/specs/phase2-authorization.spec.ts:541`, which says so explicitly.

Nothing is broken, because nothing links to it. It is dead weight that will mislead the next
person who reaches for a "register capital" route and finds two. **Corrected** under §4, which
asks that verified unused route constants be removed where safe: see §7.2.

---

## 5. Findings from the browser passes

78 screens, three viewports, three roles. What the sweep asserted on every page: HTTP status,
no error boundary, exactly one `<main>`, exactly one `<h1>`, no control without an accessible
name, no console error, main not empty, nothing clipped beyond reach, and no sideways scroll
of the document.

### 5.1 What came back clean, and is worth saying plainly

| Checked on every page | Result |
| --- | --- |
| Document scrolls sideways | **0 pages**, at any of the three viewports |
| Controls with no accessible name | **0**, across all 234 page loads |
| Console errors | **0**, except the correct 404 on the not-found probe |
| Error boundaries | **0** |
| `<h1>` count | exactly one, everywhere |
| Pages with a nearly empty `<main>` | **0** |
| Sign-in, Owner / Secretary / borrower, at three viewports | all succeeded |

That the merged rail renders Track A's and Track B's screens side by side at 390 px without a
single sideways scroll is the result item 20 of §5's checklist was looking for, and it is the
one no browser could have produced before today.

### 5.2 Clipped content — looked for carefully, and not found

92 screen-and-viewport combinations hold an element wider than the viewport, which sounds
alarming and is not. Every one was resolved to a scroll route:

| What | Count | Verdict |
| --- | --- | --- |
| Wide table inside a container with `overflow-x: auto` that really does scroll | 80 | correct responsive design, the column is reachable |
| The audit trail's JSON blocks, each with its own `overflow-x: auto` | 8 | reachable |
| A print-only table inside `sr-only print:not-sr-only` | 2 | not visible on screen at all |
| The off-canvas rail's brand block, translated out of view | 2 | not visible |

**Nothing is cut off with no way to reach it, at any viewport.** Monetary values were read in
passing while checking this and are correctly formed — `UGX 1,901,680`, thousands separated,
currency named, tabular figures, right-aligned in their columns.

---

### F9-05 — the audit trail showed the Owner raw machine identifiers — **CORRECTED**

| | |
| --- | --- |
| **Class** | **HIGH** |
| **Where** | `lib/domain/audit.ts`, consumed by `components/audit/audit-log.tsx` and `app/(app)/audit/page.tsx` |
| **Found by** | the desktop pass, on `/audit` |
| **Integration-related?** | **Yes, for the Agency half** — and that is why it was corrected now |
| **Evidence** | `evidence/phase-9/audit-raw-json-desktop.png` (before), `evidence/phase-9/audit-action-labels-after.png` (after) |

The audit trail renders each entry's action through `AUDIT_ACTION_LABELS`, falling back to the
raw key. On the integrated build the Owner saw rows reading **`agency.cash_count_approved`**
in a column whose neighbours said "Signed in".

**It was not one missing label. Thirty-eight of the sixty-four actions the seeded book holds
had no wording at all** — every Agency action, and all of membership, savings, member lending,
benefits, meetings and loan products besides. The file's own comment admits the shape of it:
*"The trail grew with every phase; the labels did not."*

**Why this is an integration defect and not simply an old one.** Track A owns the label map.
Track B's Agency rail emits nine actions that Track A had never seen. On `polytos-customer-lending`
those actions do not exist; on `polytos-finance-agency` nobody opens Track A's audit viewer.
Only the merged application can show the gap — which is exactly the class of defect §7 says to
correct immediately.

It was also **functional, not only cosmetic**: `app/(app)/audit/page.tsx` builds the Action
filter from the map's keys and discards any filter value not in it, so an Owner could not
filter the trail to an agency action at all.

**What was done.** Three things, in one module and its three call sites:

1. Wording added for all 38, plus four sibling actions found in the triggers that the seeded
   book happens not to contain (`membership_policy.approved`,
   `membership_policy.status_changed`, `agency_service_type.limit_set`,
   `agency_service_type.threshold_set`). Each was read from the migration that emits it rather
   than guessed from its name — `member_loan.pledged`, for instance, is "Committed savings to a
   member loan", which `20261021001000_member_loan_audit.sql` states in its header comment.
2. **A readable fallback**, `auditActionLabel()`, because a map here can never be complete:
   `20261020001200_savings_audit_triggers.sql` builds its action as `'savings.' || new.kind`,
   so a new transaction kind invents a new action with no code change at all. An unlabelled
   action now reads "Savings — interest posted" rather than `savings.interest_posted`.
3. `tests/unit/audit-action-labels.test.ts`, 7 tests, which fail if any of the 38 loses its
   wording or if the fallback stops producing words.

**Verified** on the rebuilt application: the first 25 rows of the trail now read "Approved a
till cash count", "Reconciled float against the provider's statement", "Settled an amount owed
to a provider", "Registered an agent line", and so on. No action in the book renders raw.

---

### F9-06 — "What changed" shows the Owner a raw JSON document

| | |
| --- | --- |
| **Class** | **MEDIUM** |
| **Where** | `components/audit/audit-log.tsx:145` |
| **Found by** | the desktop pass, on `/audit` |
| **Integration-related?** | **No.** Track A's, and the same on both branches |
| **Evidence** | `evidence/phase-9/audit-raw-json-desktop.png` |

Behind the "What changed" disclosure, the before-and-after is rendered as
`JSON.stringify({ before, after }, null, 2)`:

```json
{
  "before": { "status": "open" },
  "after": {
    "reason": null,
    "status": "reconciled",
    "variance": -2000,
    "variance_written_off": 0,
    "variance_journal_entry_id": null
  }
}
```

Braces, `null`, snake_case column names, raw UUIDs and unformatted money. The Owner's
workflow O-04 — read the audit trail — ends here, and this is where it stops being readable.

Two things keep it at MEDIUM rather than HIGH: it is collapsed by default, and the row's own
columns (when, what, which record, who) already answer the question most of the time.

**Corrected** under §4, which puts "confusing developer terminology" on the list to review
and correct: see §7.3.

---

### F9-01, confirmed in a browser

The static pass predicted two `<main>` elements on a not-found page inside the application
shell. The sweep confirms it at **all three viewports**: `/clients/<a client that does not
exist>` returns 404 correctly and renders `main` twice. Evidence:
`evidence/phase-9/not-found-two-mains-desktop.png`. **Corrected**, and re-measured at all
three viewports and in both shells afterwards: §7.1.

---

### What the browser passes did *not* find

No finding at all on: the dashboards, the merged sidebar at any width, customer registration,
membership registration and enrolment, the loan application workflows, capital registration,
Agent Banking, Mobile Money, Membership Settings, the customer and member portals, the
financial reports, form validation screens, or the agency reports. 78 screens, three
viewports, and the four findings above are the whole list.

## 6. What this audit does not claim

- That the six findings above are all there are. 234 page loads at three viewports found them;
  a seventh may be sitting on a screen the sweep reached but a person would read differently.
- That Phase 9 is complete. It is not, and §14 of the acceptance order is explicit that this
  must not be declared without approval. §8 lists what is still outstanding.
- That any correction in §7 has been through CI. Each was verified locally as recorded there;
  the four gates run on the consolidated checkpoint.
- That a sweep is the same thing as a person using the system. It is not: it can prove that
  nothing is broken, clipped, unnamed or mis-permissioned, and it cannot tell you that a screen
  is confusing to someone who has never seen it before.

---

## 7. Corrections made under the acceptance order

Three findings, each one authorized by name or by category in §4, each one small enough to
review on its own. None of them touches a database function, a capability, a financial rule or
anything on §3's exclusion list.

### 7.1 F9-01 — one `<main>` landmark, wherever the page is reached from

| Field | Value |
| --- | --- |
| **Route** | any route that calls `notFound()`; measured on `/clients/00000000-0000-0000-0000-000000000000`, `/portal/loans/00000000-…`, and `/no-such-page-at-all` |
| **Role** | Owner/Administrator (staff shell), Client/borrower (portal shell) |
| **Viewport** | desktop 1440×900, tablet 834×1112, phone 390×844 |
| **Severity** | **HIGH** |
| **Root cause** | One `app/not-found.tsx` served all three cases and carried its own `<main>`. Next renders `not-found.tsx` inside whichever layout is active, and both shells already render `<main id="main-content">` — `components/layout/sidebar-toggle.tsx:222` and `components/layout/portal-shell.tsx:123` — so every in-application 404 nested one landmark inside the other |
| **Before** | `evidence/phase-9/not-found-two-mains-desktop.png`; `document.querySelectorAll('main').length === 2` at all three viewports |
| **Correction** | The card moved to `components/layout/not-found-card.tsx`, which carries **no** landmark. `app/not-found.tsx` keeps its `<main>`, because an unmatched URL renders outside both shells and there is no landmark there at all. New `app/(app)/not-found.tsx` and `app/(portal)/not-found.tsx` render a `<div>` and let their shell own it. The reason is written into the card's own doc comment, so the next person to add a shell reads it before repeating the defect |
| **After** | `evidence/phase-9/not-found-one-main-app-desktop.png`, `…-portal-desktop.png`, `…-unrouted-desktop.png` |
| **Verification** | Measured in a browser against the built application on `lending_int_e2e`: `mains: 1, h1s: 1` on all **seven** combinations (staff 404 and unmatched URL × three viewports, plus the portal 404). The skip link now resolves to the shell's own landmark. Regression test added: `tests/integration/phase9-screens.test.tsx` → *"owns the main landmark only where there is no shell to provide one"*, which asserts the split at the source level, plus three behavioural tests on the card itself |
| **Outstanding** | One cosmetic residue, deliberately left: the browser tab of an in-application 404 still reads *"Client · Lending Manager"*, because the route segment that called `notFound()` has already produced its metadata and Next keeps it. A `metadata` export in the group copies would look as if it set the title and would never do it, so there is none, and the reason is a comment in both files. Correcting the tab title properly needs each segment to handle its own absent record, which is a larger change than §4 contemplates. **Measured, 7 December 2026 — see §7.5.** The reasoning above was an assessment; it is now a measurement, and it holds |

### 7.2 F9-04 — the dead route constant

| Field | Value |
| --- | --- |
| **Route** | n/a — `config/app.ts` |
| **Role** | n/a |
| **Viewport** | n/a |
| **Severity** | **LOW** |
| **Root cause** | `newCapitalFunding: '/finance/capital/new'` was declared beside eighty-three constants that are real. There is no such page; capital is registered on `/finance/capital` itself |
| **Before** | the constant, and a comment in `tests/e2e/specs/phase2-authorization.spec.ts:541` saying it leads nowhere |
| **Correction** | Removed, and replaced in place by a comment saying what used to be there and why it went, so the removal cannot read as an oversight. The spec comment was updated to match |
| **After** | `npx tsc --noEmit` clean; `grep` finds the name only in those two comments |
| **Verification** | New guard test `tests/integration/route-constants.test.ts` resolves **all 84** static constants against the route tree, allowing the one legitimate prefix-only shape (`agencyAccounts`, which has no index page because a float account is always opened by id, and whose `[accountId]` child vouches for it). Proven to fail: re-introducing `'/finance/capital/new'` temporarily made it report `deadProbe → /finance/capital/new`, and it passed again when the constant was removed |
| **Outstanding** | None. §4 asked for *verified* unused constants only, and the sweep found exactly one — `agencyAccounts` looked dead to a naive check and is not |

### 7.3 F9-06 — the audit trail's before-and-after, in words

| Field | Value |
| --- | --- |
| **Route** | `/audit` |
| **Role** | Owner/Administrator (the only role with `audit:view`) |
| **Viewport** | desktop 1440×900 (the disclosure is the same markup at every width) |
| **Severity** | **MEDIUM** |
| **Root cause** | `components/audit/audit-log.tsx` rendered the pair as `JSON.stringify({ before, after }, null, 2)` inside a `<pre>` |
| **Before** | `evidence/phase-9/audit-raw-json-desktop.png` |
| **Correction** | New `lib/domain/audit-changes.ts` turns the pair into rows — field in words, what it was, what it became — and the component renders a `<dl>`, changed fields first, with the old value struck through and an `sr-only` *"became"* so a screen reader hears a sentence rather than an arrow. The disclosure's own label now says how much is behind it and which way the entry runs: *"What changed (3)"*, *"What was recorded (6)"*, *"What was removed (1)"* |
| **After** | `evidence/phase-9/audit-change-rows-after-desktop.png` |
| **Verification** | 22 new unit tests in `tests/unit/audit-changes.test.ts`, all passing. Measured on the built application: 48 disclosures on the Owner's `/audit`, and the page's `<main>` now contains **0** braces, **0** bare `null`s and **0** quoted JSON keys. The first entry reads *"Status: open → became reconciled; Variance: Not set → became -2,000; Variance written off: Not set → became 0"*, with the two unchanged fields below it |
| **Outstanding** | None for this finding. See the two notes below, which are design decisions rather than debts |

**Two things this correction deliberately does not do.**

**It does not make any value money.** `variance: -2000` is a figure in a column whose units
this layer cannot know — minor units in one table, whole shillings in another — and a wrong
currency on an audit record is worse than a bare number. Numbers get thousands separators,
which changes how a quantity is read and never what it is. Nothing else.

**It hides nothing.** An identifier is still shown in full, because an audit trail that drops a
reference has stopped being a complete record of the change. What changed is that it is
labelled in words and marked as a reference, instead of sitting unexplained among the facts.
There is also no per-column dictionary: a lookup table would drift the moment a migration adds
a column, and Phase 7 is adding columns now, so the name is turned into words mechanically —
right often enough to be worth it, and never silently wrong about which column it is.

### 7.4 What else the same sweep corrected, before this order

F9-05 — raw machine identifiers in the audit trail's **Action** column and filter — was
corrected under §7 of the preliminary authorization, because it is a genuine integration
defect: Track A owns the label map and Track B emits the actions, so neither branch alone can
show the gap. It is recorded in §5 with its evidence, and `auditActionLabel` now derives a
label for an action no map could list, because two migrations build action names at runtime.

### 7.5 The in-application 404 tab title — measured, not assumed

§4 of the accelerated acceptance order asks that the outstanding Phase 9 findings be
reviewed. Two of the three are deferred by that same order. The third — the tab title of an
in-application 404 — was reviewed by **experiment**, because §7.1 had recorded a reasoned
assessment and a reasoned assessment is the kind of thing that turns out to be wrong.

**The experiment.** `export const metadata = { title: 'PROBE-404-TITLE' }` was added to
`app/(app)/not-found.tsx`, the application was rebuilt (`npm run build`, clean), the built
application was served, and three routes were read in a real browser signed in as the Owner.

**The result, on Next 16.4.6:**

| Route | Tab title | `<main>` count |
| --- | --- | --- |
| `/clients/<nonexistent>` | `Client · Lending Manager` | 1 |
| `/loans/<nonexistent>` | `Loan · Lending Manager` | 1 |
| `/no-such-page-at-all` | `Page not found · Lending Manager` | 1 |

The probe title appears nowhere. A `metadata` export in a route group's `not-found.tsx` has
**no effect** — the segment that called `notFound()` has already produced its metadata and
Next keeps it. **The probe was reverted**; `git diff` is empty, and the comment already in
that file was correct before this measurement and is correct after it.

This is worth a section rather than a line because the fix looks obvious and takes a full
rebuild to disprove. The next person to reach for it now has the answer without spending the
build. The proper correction is unchanged: each segment handling its own absent record, which
is 31 route files currently exporting a static `metadata` — a larger change than §4
contemplates and not one to make in the week of a delivery.

### 7.6 F9-01 and F9-05, re-verified on the integration head

Both corrections were re-measured on `56a8926` rather than taken from the record:

| Finding | How it was re-verified | Result |
| --- | --- | --- |
| **F9-01** — one `<main>` landmark | Three routes read in a browser as the Owner, counting landmarks in the DOM after full load | `mains: 1`, `h1s: 1`, and the skip link resolves to a `MAIN` on both in-application routes. Correction holds |
| **F9-05** — raw machine identifiers in the audit trail | `npx vitest run tests/unit/audit-action-labels.test.ts`, and `auditActionLabel()` confirmed present at `lib/domain/audit.ts:197` | **7 passed.** Correction holds |

One methodological note, because it nearly became a false finding. Measuring the landmark
count at `domcontentloaded` reported `mains: 0` on the in-application 404 — which would have
been an accessibility regression, and a serious one, since the skip link would have had
nothing to resolve to. It is an artefact of reading the DOM before hydration. Re-measured at
`load` the count is 1, which is correct. A measurement taken at the wrong moment is not a
finding, and it is recorded here so that nobody re-reports it.

### 7.7 What the Phase 10 lifecycle run did not find

The 69-test lifecycle suite (`ACCEPTANCE-TEST-MATRIX.md` §5) exercised every staff and
customer screen in the business's own order, on an empty installation, as four real
authenticated roles. **It produced no new Phase 9 finding.** That is a result worth stating
rather than an absence worth passing over, because it is the first time the usability and
accessibility surface has been walked as a sequence rather than screen by screen.

One candidate was investigated and dismissed. The guarantor section on a loan application is
a mode switch: pressing *"Search existing clients"* replaces both entry buttons, which looked
like a dead end — a person who chose the wrong one with no way back. It is not.
`components/loans/loan-guarantor-section.tsx:531` renders a **Close** control that returns to
the neutral state, with a 44-pixel minimum target and a visible focus outline. The suite's
first attempt at that step failed because the *test* did not know about Close, not because a
person would be stranded. No finding.

---

## 8. What is still outstanding in Phase 9

| # | Outstanding | Why it is not done |
| --- | --- | --- |
| 1 | **F9-02** — *"No migration, and no developer"* addressed to a developer | `app/(app)/agency/categories/page.tsx:344`. **Held, and now held by instruction.** §4 puts confusing developer terminology in scope, but §5 excludes **provider category configuration** by name, and this is that page. The accelerated acceptance order of 7 December 2026, §4, is explicit: *"F9-02 and F9-03 remain deferred until the final Phase 7 integration because they affect the provider-category interface."* |
| 2 | **F9-03** — *"Installed with the schema"* in the category revision history | `app/(app)/agency/categories/page.tsx:644`. **Held**, for the same reason and under the same instruction: the same excluded page |
| 3 | **The tab title of an in-application 404** | §7.1, Outstanding — and now **§7.5**, which measures why the obvious two-line fix does not work |

**Both copy findings are on one page, and that page is excluded.** This is worth being explicit
about, because §4 and §5 of the acceptance order pull in opposite directions here and §5 wins:
*"If an issue falls within these areas, document it in PHASE-9-AUDIT.md for correction after
final Phase 7 integration. Do not build competing implementations."* The two sentences are
recorded above with their exact locations and suggested wording, so that the correction is a
five-minute edit once Phase 7 lands — or Claude 2's to take with F16, which is where it most
naturally belongs.

Nothing in this list is a blocker for the isolated verification or for Phase 10 preparation.

---

## 9. Pass P-H — every user role, and what each one is offered

§6 of the acceptance order asks that every role be verified: *"Ensure navigation
and visible actions match legitimate permissions. Do not grant new financial privileges merely
to make a button available. Do not change financial business rules during usability work."*
Nothing in this pass changed a capability, a role, a permission or a business rule. It is a
measurement.

### 9.1 What the five roles are, in this application

| Role in the order | How the system holds it | Identity used (synthetic) |
| --- | --- | --- |
| Owner/Administrator | `owner_admin` | `+256772100101` Nalubega Sarah Kiwanuka — swept in §5 |
| Manager | `manager` | `+256772100102` Okello Daniel Omara — **this pass** |
| Secretary/Treasurer | `secretary_treasurer` | `+256772100103` Namirembe Grace Atim — swept in §5 |
| Client | `client`, with no membership | `+256772110043` Namusoke Grace Nalwoga — **this pass** |
| Member | `client`, with a membership | `+256772110008` Mugisha Robert Tumwine — **this pass** |

The last two are worth stating plainly, because the order names them as two roles and the
system holds them as one with a fact attached: **a Member is a Client who has been enrolled.**
There is no `member` role key, and there should not be — membership is a record in
`memberships`, and enrolment is the act that creates it. What the person sees follows from that
record, not from a second login.

### 9.2 How the pass was run

The sweep walks the navigation **the shell itself renders** for the signed-in role, rather than
a hand-written list of paths. That is deliberate: the question §6 asks is whether what a person
is *offered* matches what they may do, and a hand-written list cannot answer it — it would
measure what the auditor expected the rail to contain.

| | |
| --- | --- |
| **Against** | the built application on the isolated integrated stack (database `lending_int_e2e`), signed in through the real login form |
| **Viewports** | desktop 1440×900, tablet 834×1112, phone 390×844 |
| **Destinations** | Manager **51**, Member **10**, Client **7** — identical at all three viewports |
| **Page loads** | **204** (68 destinations × 3 viewports) |
| **Asserted on each** | HTTP 200, no error boundary, exactly one `<main>`, exactly one `<h1>`, no control without an accessible name, no console error, no sideways scroll, nothing clipped out of reach, no technical token (`undefined`, `NaN`, `null`, `[object Object]`) in the copy, `<main>` not nearly empty |
| **Also** | 13 routes each role may not reach, and 2 pages a non-member reaches and has nothing on |
| **Evidence** | `evidence/phase-9/role-sweep.log` |

### 9.3 Result — no defect

**204 page loads, 0 defects.** Every link the shell offered answered 200 and rendered cleanly
at every width.

**The thirteen refusals are all clean and all correct.** A Manager reaching `/users/new`,
`/audit` or `/settings/products/new` lands on `/no-access` under the heading *"You do not have
access to that"*. A Client or a Member reaching any staff route is returned to `/portal`. None
of them is an error page, a blank page or a stack trace.

**`/users` is readable by a Manager, and that is right.** The first draft of this pass listed
it as forbidden and reported a defect. It was wrong: the page opens, lists the accounts, offers
**no** button that would change one, no "New user" action, and says so in a sentence — *"You
can see staff accounts but not change them. Account administration is carried out by the
Owner/Administrator."* That is precisely what §6 asks for, and it is recorded here because the
finding was raised and then withdrawn on the evidence.

**A non-member is not offered membership, and is told why if they ask.** The portal rail gives
a Member three destinations a Client does not have — `/portal/savings`, `/portal/membership`,
`/portal/benefits` — and nothing else differs. A Client who types one of those URLs is not
refused and is not shown somebody else's data: they get a heading and a sentence.

> **You are not a member.** Membership is separate from borrowing. If you would like to join,
> open a savings account and take up the member benefits, please speak to our staff.

> **You do not have a savings account with us.** A savings account is opened when you become a
> member. If you would like to join, please speak to our staff.

That is the right answer to the question, in the right words, for the person asking it.

### 9.4 Two false positives, written down on purpose

The sweep's first run reported 36 pages with "elements past the viewport" and three sign-in
failures. None was a defect, and all three causes are worth recording, because the next person
to point a detector at this application will meet them.

1. **The closed mobile drawer.** It sits off-canvas to the left with `visibility: hidden` on
   its contents, inside a `position: fixed` `<nav>`. The children are `static`, so neither the
   element's own position nor a scrolling ancestor rules them out — but nobody can see them,
   and when the drawer opens it is on-screen.
2. **An `sr-only` table on `/overdue`.** `print:not-sr-only`: a 547 px table inside a 1 px box
   with `overflow: hidden`. It is announced to a screen reader, printed in full, and never seen
   by a sighted reader at any width.
3. **The sign-in rate limiter.** Nine sign-ins from one address in one run spends the per-IP
   budget of 8 per 300 s. The limiter was working. The sweep now clears the counters between
   roles, for the same reason `auth.spec.ts` and `security.spec.ts` do — so one file's spending
   does not throttle the next — and the limiter's own spec still proves that it trips.

A detector that needs three footnotes is not finished, so the detector was corrected rather
than the count explained away. The 0 above comes from the corrected one.

### 9.5 No privilege was created, and the arithmetic says so

§6 of the acceptance order: *"Do not grant new financial privileges merely to make a button
available. Do not change financial business rules during usability work."* That is easy to
assert and worth measuring, so it was measured — on the merged build against each track's own
branch, from `lib/permissions/permissions.ts`, which `tests/db/permissions.test.ts` holds
identical row for row to `public.role_permissions`:

| Role | Track A `23e084d` | Track B `e12e811` | Integrated `HEAD` |
| --- | --: | --: | --: |
| Client | 3 | 3 | **3** |
| Secretary/Treasurer | 63 | 62 | **63** |
| Manager | 99 | 100 | **100** |
| Owner/Administrator | 132 | 133 | **133** |
| **Total grants** | **297** | **298** | **299** |

**299 is exactly the union of 297 and 298.** Nothing on the integrated build is granted that
neither track granted, and nothing either track granted is missing. The whole difference is
three grants, and each belongs to the track that wrote it:

- **Track A's:** `secretary_treasurer → member_loans:create` — the counter may prepare a member
  loan, which is Phase 4 Decision D10.
- **Track B's:** `manager → agency:provider_registration` and
  `owner_admin → agency:provider_registration` — Phase 6 Decision D4, a Manager may propose a
  provider and what it pays, and an Owner approves it.

There are 134 capabilities on the integrated build: Track A's 133 plus Track B's
`agency:provider_registration`.

This also answers Phase 10's **L13.3** — *"no capability exists on the integrated build that
neither track granted"* — at the source level, ahead of the acceptance run. L13.3 stays
`NOT VERIFIED` until it is checked against the database on the final integrated release,
because this is the file and that is the enforcement.

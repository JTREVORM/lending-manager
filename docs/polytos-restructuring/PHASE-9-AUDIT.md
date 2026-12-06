# POLYTOS — Phase 9 Usability Audit

**Audit only.** Prepared on `polytos-integration` (Track A `23e084d` + Track B `e12e811`)
under §7 of the preliminary integration authorization, while Claude 2 completes Phase 7.

**Phase 9 implementation has not begun, and nothing in this document authorizes it.** §7 is
explicit on both halves: *"Correct integration-related defects immediately. Do not begin broad
Phase 9 redesign or modify payment-method components that Claude 2 is currently
restructuring."* So a finding here is either corrected, because the merge caused it, or logged,
because it did not.

---

## 1. Classification, and what each class means

| Class | Meaning | What happens to it |
| --- | --- | --- |
| **CRITICAL** | A person cannot complete the task, or the screen misleads them about money | Corrected now if integration-related; otherwise raised for Phase 9 as the first item |
| **HIGH** | The task can be completed, but wrongly or only by someone who already knows the system | Phase 9, early |
| **MEDIUM** | Noticeably awkward, inconsistent, or speaks to the reader as a developer | Phase 9 |
| **LOW** | Cosmetic, or dead weight nobody sees | Phase 9, if there is time |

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

**234 page loads** — 78 screens at three viewports, signed in as the Owner, the
Secretary/Treasurer and a borrower. Screenshots of actual defects are in
`evidence/phase-9/` and named in the findings they belong to.

---

## 3. Deliberately out of scope

| Out of scope | Why |
| --- | --- |
| Payment-method components | §7. Claude 2 is restructuring them under F17; a finding there would be against code that is being replaced |
| The Agency rail's shape | Phase 6 is delivered and not yet approved. Auditing a shape the client may change is wasted work |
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

**The repair** is to have `app/not-found.tsx` render a `<div>` and let the shell own the
landmark. It is a two-line change. **It is not made here**, because it is not
integration-related and §7 confines immediate correction to defects the merge caused. Raised for
Phase 9.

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

**Not corrected here**, because the page is Track B's Phase 7 work and is still being
certified. Raised for Phase 9, or for Claude 2 to take with F16.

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

**Not corrected here**, for the same reason as F9-02.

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
person who reaches for a "register capital" route and finds two. **Not corrected here**;
deleting an exported constant is a change with no usability benefit until someone is working in
that file anyway.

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

**Not corrected.** Rendering a change set as "Variance: −2,000 → written off: nil" is a
component with field-name and value formatting behind it, which is Phase 9 work rather than an
integration repair. Raised, with the evidence, as the first item of the Phase 9 queue after
F9-01.

---

### F9-01, confirmed in a browser

The static pass predicted two `<main>` elements on a not-found page inside the application
shell. The sweep confirms it at **all three viewports**: `/clients/<a client that does not
exist>` returns 404 correctly and renders `main` twice. Evidence:
`evidence/phase-9/not-found-two-mains-desktop.png`. Still **not corrected**, for the reason
given in §4: it is not integration-related.

---

### What the browser passes did *not* find

No finding at all on: the dashboards, the merged sidebar at any width, customer registration,
membership registration and enrolment, the loan application workflows, capital registration,
Agent Banking, Mobile Money, Membership Settings, the customer and member portals, the
financial reports, form validation screens, or the agency reports. 78 screens, three
viewports, and the four findings above are the whole list.

## 6. What this audit does not claim

- That the application has been inspected in a browser. It has not, yet.
- That the four findings above are all there are. They are what a static pass can see, and a
  static pass cannot see overflow, contrast, focus order or a crushed table.
- That any of them has been corrected. **None has**, because none is integration-related, and
  §7 confines immediate correction to defects the merge caused.
- That Phase 9 has begun. It has not.

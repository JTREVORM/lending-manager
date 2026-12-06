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
| **P-B. Desktop, 1280×800** | Dashboards, rails, registers, forms, reports | **not started** — waiting on the browser regression, which holds the stack |
| **P-C. Tablet, 834×1112** | The same, at the width a counter often works at | **not started** |
| **P-D. Phone, 390×844** | The same, plus the customer and member portals | **not started** |
| **P-E. States** | Loading, empty, error and refusal states | **not started** |
| **P-F. Monetary presentation** | Alignment, thousands separators, currency, negative amounts | **not started** |

**No finding below rests on a screenshot yet, because none has been taken.** The three browser
passes need the stack to themselves, and the combined regression has it. Screenshots will be
written to `evidence/phase-9/` and named in the findings they belong to.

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

**None yet.** P-B, P-C, P-D, P-E and P-F have not been run — see §2. The sections below are the
checklist each pass works through, taken from §7 of the authorization, so that nothing in it is
quietly dropped:

| # | To inspect | Pass |
| --- | --- | --- |
| 1 | Dashboards: the staff dashboard and the benefits, agency and membership positions | B, C, D |
| 2 | Sidebar navigation: the merged rail, both tracks' branches, at every width | B, C, D |
| 3 | Customer registration, with and without an online account | B, C, D |
| 4 | Membership registration and enrolment | B, C, D |
| 5 | Loan application workflows: draft, submitted, approved, refused | B, C, D |
| 6 | Capital registration and verification, including the maker ≠ checker refusal | B |
| 7 | Agent Banking screens | B, C, D |
| 8 | Mobile Money screens | B, C, D |
| 9 | Membership Settings, all five sections and the undecided answers | B, C |
| 10 | Customer and member portals | D first, then B, C |
| 11 | Financial reports: trial balance, general ledger, collections, overdue | B, C |
| 12 | Tables and monetary values: alignment, separators, negatives | F |
| 13 | Form validation: what a refusal says, and where it says it | B, D |
| 14 | Responsive layouts and the breakpoints between them | B, C, D |
| 15 | Overflow and text wrapping, especially long Ugandan names in eight-column tables | D |
| 16 | Unnecessary technical terminology, on screen rather than in source | B, C, D |
| 17 | Broken links and buttons, exercised rather than resolved statically | B |
| 18 | Loading and empty states | E |
| 19 | Accessibility: landmarks, labels, focus order, contrast | B, D |
| 20 | Visual consistency across the two tracks' screens | B, C, D |

Item 20 is the one the merge makes newly meaningful: until today no browser had ever rendered
Track A's and Track B's screens in the same shell, so an inconsistency between them could not
be seen.

---

## 6. What this audit does not claim

- That the application has been inspected in a browser. It has not, yet.
- That the four findings above are all there are. They are what a static pass can see, and a
  static pass cannot see overflow, contrast, focus order or a crushed table.
- That any of them has been corrected. **None has**, because none is integration-related, and
  §7 confines immediate correction to defects the merge caused.
- That Phase 9 has begun. It has not.

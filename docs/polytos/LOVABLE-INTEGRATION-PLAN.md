# Lovable redesign — integration plan (Phase 1 output)

Branch: `lovable-redesign-integration`, cut from `ccr-e40ebcd9-81ycpv` (= `main`
4e63f40 plus the 10 December production corrections). See "Blocker B0".

## 1. What the Lovable package actually is

The ZIP is **not** a redesigned application. It is the authoritative Next.js
source, imported **unchanged**, hosted inside a TanStack Start / Vite shell so
that Lovable could run it, plus a thin, additive adapter layer.

| Area | Finding |
| --- | --- |
| `src/app`, `src/components`, `src/lib`, `src/config`, `src/types` | Byte-identical to `main` @ `4e63f40`, except 19 files where **our repo is newer** (the 10 Dec fixes). Nothing to port back. |
| `src/styles.css` | Identical to `app/globals.css` except a 4-line header and **62 appended lines** of `.register-*` rules. |
| Radix / shadcn / recharts / react-hook-form / sonner / vaul / cmdk deps | **Entirely unused.** Zero imports anywhere in `src/`. Lovable template boilerplate. |
| `src/rsc/`, `src/shims/`, `src/routes/*.tsx`, `routeTree.gen.ts`, `vite.config.ts` | Lovable-only compatibility layer (client-side RSC emulation, Next shims, 248 generated TanStack routes). **Not portable and not needed** — Next.js already is the runtime these emulate. |
| `supabase/` in ZIP | `config.toml` only. **No migrations.** Nothing to apply. |
| `.env` in ZIP | Points at a separate Lovable Cloud Supabase project. **Not used.** |

**Consequence:** there is no new colour palette, typography, component library or
"AI-generated appearance" to reproduce. The design system is already ours. The
redesign is: dedicated URLs + breadcrumbs, a register composition shell, an
expandable-sidebar fix, a one-page loan application, and a password form.

## 2. The real deliverable — 8 pieces, ~4,100 lines

1. **`tools/submodule-map.json` (101 entries)** — derived from existing nav hrefs
   with query strings (`/clients?status=active` → `/clients/active`). Each entry
   carries `path`, `base`, fixed params, label, module, permission, source page.
2. **`src/architecture/navigation.ts`** — `canonicalDestination()` (link rewriting),
   `pageSearch()` (re-injects fixed params so the original page is unchanged),
   `originalPath()` (used by `permissionForPath`, so permissions never move).
3. **`src/architecture/page-definition.ts` + `breadcrumb.tsx`** — page identity and
   a 3-level breadcrumb.
4. **`src/architecture/page-projection.ts`** — hides the tab strip / fixed filter
   selects / non-matching `<section>`s on a dedicated page.
5. **`src/architecture/register-layout.tsx` + 62 CSS lines** — page header, 1 or 4
   page-scoped summary cards, actions row, one bordered panel around filters,
   table, count and pagination.
6. **`src/architecture/source-transform.ts`** — a Vite transform that is in fact an
   **explicit, line-by-line specification of every edit to the original source**
   (14 rules: `nav-items.ts`, `primary-nav.tsx`, `register.tsx`, `page-header.tsx`,
   `report-filters.tsx` ×2, `auth/routing.ts`, `loans/new/page.tsx`, provider
   detail 404s, and the register-page wrapper). In Next these become real edits.
7. **`src/cloud/loan-application-form.tsx` + `loan-submission.ts` + `loan-submission-policy.ts`**
   — single-page application with inline guarantors/collateral and a live preview;
   submission composes the **existing** create → details → submit → approve actions.
8. **`src/cloud/change-password-form.tsx` + `password-policy.ts`** — live requirement
   feedback, update-before-unlock ordering.

### Written but never wired (dead code in the ZIP)

`src/cloud/register-toolkit.tsx`, `register-tools-bar.tsx`, `register-actions.ts`,
`client-directory.tsx` (987 lines) are **imported by nothing**. They supply sortable
column headers, rows-per-page, CSV import/export, dialogs, and per-row contextual
action menus — i.e. several items the brief lists as required. They are written
against `next/link` and `next/navigation` (not the shims), so they port cleanly,
but **they have never run**, and wiring them is new integration work, not a copy.

## 3. Count reconciliation (all brief figures verified)

- **16 main staff modules** = 14 nav modules + Dashboard + Notifications ✔
- **152 submodule navigation entries** = 108 module items − 6 agency placeholders
  + 50 agency workspace entries ✔
- **101 additional dedicated operational pages** = `submodule-map.json` ✔
- **133 original page destinations + 12 export routes** = our `app/` exactly ✔
- **9 client portal views** ✔

## 4. Blockers and conflicts needing your decision

**B0 — base branch.** `main` is `4e63f40`. The production fixes you require
preserved (expired-session guarantor undertaking, proxy redirect-on-POST,
`formatClientLocation`) are on `ccr-e40ebcd9-81ycpv`, **not yet merged to main**.
I branched from `ccr-e40ebcd9-81ycpv` so they survive. Confirm, or say to merge
that branch to main first.

**B1 — daily repayment rounding (financial).** `roundDailyPayment()` rounds the
previewed daily figure up to the next UGX 500 and is **display-only**: the stored
schedule, total repayable and contractual terms are untouched. A UGX 3,833/day
loan would be *shown* as 4,000/day and *collected* at 3,833/day. Your instruction
is that rounding must agree with the actual schedule. Options:
(a) drop the rounding, show the true figure; (b) label it explicitly as
"collect about UGX 4,000/day" guidance; (c) change `generateRepaymentSchedule`
so daily instalments really are 500-multiples with the remainder in the final
instalment — a genuine change to contractual terms and to every existing loan's
arithmetic. **I will not do (c) without your written approval.** Default if you
say nothing: (b).

**B2 — password minimum 12 → 6 (security). RESOLVED: implemented.** The
original answer here was "not implementing", on the grounds that 6 plus a
mandatory digit and special character is weaker than 12 with no composition
rules and contradicts the NIST rationale recorded in
`lib/validation/common.ts`. The system owner has since instructed that the
Lovable policy be restored and has explicitly approved the reduction from 12
to 6. It is implemented: see ADR-075 in `docs/DECISIONS.md`, which records the
instruction, the argument it overrides and what the shorter minimum costs.

The objection that the form's minimum cannot go below the Supabase project
minimum was correct and was the thing to get right. The production Auth policy
now holds the same 6, applied and read back by
`.github/workflows/polytos-auth-policy.yml`.

One part of B2 could not be done as stated. Auth's
`password_required_characters` is a closed enum, and every value in it that
requires a symbol also makes a lowercase **and** an uppercase letter
mandatory — which this policy rules out, and which would make Auth refuse
`abcd1!` after the form had ticked all three requirements. So the digit and
special-character rules are enforced by the application alone, on the one path
every password-setting surface goes through, and Auth holds the length floor.
`docs/POLYTOS-PRODUCTION-CONFIGURATION.md` §2 has the detail.

No existing account was affected: the policy applies when a password is set,
and the change is permissive in the only direction that touches stored
passwords.

**B3 — "disabled password leak blocking" (security).** This is a Supabase
dashboard setting on the production project, not code. **Not touching it.**

**B4 — auto-approval on submission.** `shouldApproveOnSubmission()` calls the
existing `approveLoanAction` for Owner/Manager who hold `loans:approve`; on
refusal the application stays `pending_approval`. No disbursement occurs, and
no permission is bypassed. **Safe as specified — will implement.** Note it
removes the second pair of eyes for Owner/Manager self-approval; flagging, not
blocking.

**B5 — optional supporting documents.** The transform strips
`encType="multipart/form-data"` from component forms. That is a Lovable upload
limitation, not a design decision. In Next I will keep the uploads working and
make the fields optional only where the existing validation allows it.

**B6 — element-tree surgery.** `pageProjection` / `registerLayoutProjection`
rewrite React elements at runtime, which the Lovable shell can do because it
resolves the whole tree in the browser. Next.js server components cannot be
walked that way safely. I will implement the same result natively with a
per-request `AsyncLocalStorage` page scope read by `PageHeader`, `SectionTabs`,
`RegisterFilters` and a `<RegisterPage>` wrapper — same output, no cloning.
This is the one architectural substitution; no behaviour changes.

## 5. Phase plan

- **Phase 2 — scope, routing, navigation.** `lib/architecture/` (submodule map,
  canonicalisation, page scope ALS, page definitions), 101 generated route
  folders under `app/(app)/`, breadcrumbs, `permissionForPath` canonicalisation,
  nav-items href rewriting, sidebar module memory. Transform rules 1–3, 7, 10, 14.
- **Phase 3 — registers.** `RegisterPage` shell + 62 CSS lines, summary cards,
  fixed-filter suppression, then **wire the unused toolkit**: sortable headers,
  rows-per-page, CSV export on every register, CSV client import, row action
  menus from `register-actions.ts`. Transform rules 4–6, 11–13.
- **Phase 4 — loan application.** One-page form, inline guarantors + collateral,
  live calculation, `submitCompleteLoan`, B1 resolution, B4 workflow.
- **Phase 5 — remaining modules, agency, portal, passwords.** Agency workspace
  sections, provider detail 404 rule, 9 portal views, change-password form.
- **Phase 6 — verification.** Role matrix, financial arithmetic gate, responsive
  passes, `npm run verify`, preview deployment.

## 6. Safeguards in force

No Lovable Cloud connection, no demo users, no env vars copied, no migrations,
no production data touched, no merge to `main`, no deploy. Testing uses the
existing local Supabase harness and seeded synthetic data only.

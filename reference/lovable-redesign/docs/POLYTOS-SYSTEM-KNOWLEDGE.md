# Polytos — system knowledge (permanent reference)

Source: `polytos-lovable-package-2.zip` (956 files), assembled from
`jtrevorm/lending-manager` commit `4e63f40`, 9 December 2026. The unchanged
package (minus the app code now in `src/`) is kept in `reference/`.

## What the system is
Polytos Financial Services Ltd's operational lending and member-services
system: clients, membership, member savings, member lending, member benefits,
meetings, loan management, collections, debt & security, finance (ledger),
agency (agent banking and mobile money), reports, branch network,
administration, notifications, plus a client self-service portal.

## Rules that must hold in every redesign phase
1. The original Next.js repository is the authoritative production
   architecture. This Lovable project is a staging environment with its own
   isolated Lovable Cloud backend; designs must stay portable back to Next.js.
2. Never connect this project to the separate production database or store its
   address, key or secret here.
3. Except for explicitly approved password rules below, do not change business logic, financial calculations, validation, field
   names, permissions, RLS or authentication. Money is whole UGX integers;
   rates are basis points; interest is reducing balance per period; allocation
   is oldest collection first, interest before principal; one 50% penalty at
   grace end; double-entry cash-basis ledger; separation of duties. Full
   detail: `POLYTOS-BUSINESS-WORKFLOWS.md`.
4. All 260 original migrations were applied to the isolated Cloud backend in
   filename order on 10 December 2026. Bucket rows alone were managed through
   Cloud's storage controls instead of SQL, with the original six private
   bucket configurations and all storage policies preserved.
5. Persistent demo mode remains removed. Architecture verification uses temporary synthetic auditor accounts and non-persistent browser fixtures; it never creates production transactions. Cloud actions outside those fixtures are real within this isolated staging backend.
6. No redesign without an approved phase. Phase order: Clients, then Loan
   Management, then other modules, each with its own approval.

## Where things are
| Topic | Document |
| --- | --- |
| Framework, layers, Cloud integration | `POLYTOS-ARCHITECTURE.md` |
| Every module, submodule and component folder | `POLYTOS-MODULE-INVENTORY.md` |
| Every route, source file, guard and import status | `POLYTOS-ROUTE-MATRIX.md` |
| Roles and the permission matrix | `POLYTOS-ROLE-PERMISSIONS.md` |
| Business workflows and money rules | `POLYTOS-BUSINESS-WORKFLOWS.md` |
| Visual baseline (tokens, layout, components) | `POLYTOS-FRONTEND-BASELINE.md` |
| Everything adapted for TanStack Start | `POLYTOS-COMPATIBILITY-REGISTER.md` |
| Verification results and remaining checks | `POLYTOS-IMPORT-VERIFICATION-REPORT.md` |
| Generated source inventories | `reference/lovable/generated/` |
| Original developer documentation | `reference/docs/` |

## Sign-in
Users sign in with their Ugandan phone number and password through the
original authentication flow. The first Owner is created with the original
one-time bootstrap procedure; other staff are created through the Users
screen. Every new account must change its temporary password at first sign-in.
On 10 December 2026 the requested single Owner/Administrator was created with
that bootstrap procedure. Initial sign-in, forced password protection and
sign-out were verified; no other users were created.

## Approved password update — 10 December 2026
Minimum six characters, at least one digit and one non-whitespace special character, maximum 72. Shared across new-password, staff creation/reset, and client portal creation/reset. Temporary-password changes do not ask for the current password; voluntary changes still do. A server-authenticated operation verifies the current account, updates the actual credential, clears the requirement only after successful Auth update, and returns `/` for staff or `/portal` for clients. The browser replaces the page to discard stale forced-change state. Original ZIP files remain unchanged through the policy transform and form alias.

The change-password form now shows three independent live green checks for six characters, one number, and one special character. Confirmation is silent while empty, shows “Passwords do not match” while unequal, and “Password matches” in green when equal. Both fields re-evaluate feedback as they change; deleting a requirement removes its green check. The shared policy supplies the same character tests to validation and visual feedback, without changing credential-update behavior.

## Phase 0 independent operational pages (10 December 2026)

The module inventory is now generated from the original sidebar and Agency fold-in registry rather than a regex that paired labels with the next destination. It contains the complete final hierarchy. The route matrix lists all 234 page URL identities and 12 exports.

Every formerly query-only sidebar operation now has a dedicated URL and generated page component. Fixed status/stage/entity/view/group/section/module parameters are supplied internally before the original page reads its filters; visitors cannot override a page's identity with a conflicting query. Search, dates and pagination remain shareable. Original permissions, financial queries, calculations, mutation actions and RLS are unchanged.

Module headings expand/collapse; active child pages retain their parent. Agency's 25 operations in each original branch are discoverable in the sidebar rather than a second in-page section strip. Original overview/detail routes remain, including legitimate detail tabs. Legacy links canonicalise without dropping ordinary filters. Shared original tables, cards, forms, indicators and states are reused.

The owner subsequently approved the new-loan form and shared register layout documented below. Other visual redesign remains outside scope. See the architecture and verification report for portability details and outstanding evidence limitations.

Final static-page sweep: 193 staff/system paths on each of desktop and mobile passed, with no runtime/console errors or horizontal overflow. The client portal has nine static pages and one dynamic loan page. All 30 original dynamic route patterns were checked with nonexistent record identifiers; populated synthetic client/loan/provider details were checked separately. Related provider pages now follow the original overview's missing/wrong-module rule.

## Approved one-page new loan application — 10 December 2026
The new loan page shows live principal, total interest, calendar-based daily payment range and total money due beside the principal field. It captures product-specific salary/business details, multiple guarantors with the published undertaking and witnessed consent, multiple collateral items, notes and an optional supporting document on one form. The upload is never required by this form and displays “National ID recommended”; existing file validation still applies when a file is supplied. The existing reducing-balance and repayment-schedule engines provide estimates; no calculated figure is submitted as authoritative money. Draft editing remains unchanged.

Submit application creates the original draft, saves details through original permission-checked actions, submits it, and invokes the original approve_loan operation for verified Owner/Administrator or Manager roles. A successful approval opens Awaiting Disbursement; Secretary/Treasurer opens Pending Approval without invoking approval. A failed approval remains pending and is explained; no automatic disbursement occurs. Partial saving preserves the created loan ID and offers Open saved application, disabling repeated creation from that form.

## Approved shared register layout — 10 December 2026
The owner approved register-only layout changes using the supplied Clients and Loan Register photos. The existing system palette, typography, navigation, functions and permissions are retained. Register pages now compose a compact title/icon banner, available summary cards, and one bordered records panel containing existing actions, search/filters, record lists/tables, result count and pagination. No import/export/selection/action is fabricated to imitate an unavailable control in the photos. New forms and record detail pages are not redesigned.

The compatibility source transform marks 44 original register hosts, covering 108 original and dedicated register destinations. Previously returned fragments and alternate success/error wrappers are included. Independent submodules retain their fixed selectors and permission checks. Existing summary sections are reused; extra cards describe already-authorised rows on the current page, labelled “On this page”, never invented portfolio totals. Mobile keeps the existing readable record cards and touch-sized controls.

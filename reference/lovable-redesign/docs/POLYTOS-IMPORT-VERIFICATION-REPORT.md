# Polytos — verification report

## Cloud activation update — 10 December 2026

### Completed and checked
- All 260 original migrations applied successfully in filename order to the
  isolated Lovable Cloud database. No statement failed or was skipped except
  five storage-bucket row statements; the six buckets were instead created
  with Cloud's storage controls using the original privacy, size and media
  limits. Their object policies were imported normally.
- Result: 105 public tables, 81 public views, 505 public functions, 151 public
  policies and 15 storage policies. The final migration series adds three
  tables and one view beyond the older static type inventory.
- Four tables intentionally have RLS enabled with no direct policies:
  `membership_consent_challenges`, `rate_limit_counters`,
  `reference_formats`, and `reference_sequences`. Their original function-led
  access design was not weakened.
- Required reference data exists: one branch and five repayment frequencies.
  The database held zero profiles, user roles, clients or loans before account
  creation. Only the single requested Owner/Administrator was then created;
  no other users, clients or loans were added.
- All six original document buckets are private. Temporary schema-transfer
  files, their private bucket and their temporary anonymous read policy were
  removed.
- Demo source, synthetic data, demo accounts and the demo notice were removed.
- Cloud's email/password provider was enabled because the original phone
  sign-in uses a derived internal email. Public sign-up and anonymous users
  are disabled; account creation remains administrator-led.
- The original one-time Owner bootstrap created the requested active,
  login-linked Owner/Administrator with `must_change_password = true`. A
  second bootstrap run refused to create another Owner and changed nothing.
- Browser verification with the generated temporary credential: valid sign-in
  reaches `/account/password`; the original mandatory-change warning renders;
  visiting `/users` returns to the password screen; the original sign-out
  control returns to `/login`. The compatibility redirect no longer logs a
  false action error. Two expected 401 resource messages came from the
  original anonymous company-settings fallback on the login page; no
  application exception or error screen occurred.
- Invalid credentials still receive the original generic refusal. Network
  capture reached only this project's Cloud host, never the separate
  production host.
- Available tests: 249/249 pass (241 original-repository tests copied earlier,
  plus 8 new Cloud isolation/permission tests). The original test suites were
  excluded from the ZIP and are not claimed as run.
- Latest preview build check: passes.

### Waiting for the Owner or further verification
- The Owner must choose a private password at first sign-in. That step was
  deliberately not completed on their behalf, so the temporary credential
  remains subject to the original forced-change guard.
- Post-password-change live reads/writes, role-specific pages, document
  upload/download, and the 12 CSV downloads have not yet been exercised. No
  claim is made that these work until tested.
- A fresh 133-page Cloud sweep remains pending the Owner's private password
  change. The route matrix retains the Phase 0 visual snapshot while recording
  Cloud connection status.
- Performance notices reported during import concern unindexed foreign keys in
  the original schema. They were not silently “fixed” because this task
  preserves the original migrations and financial behaviour.

## Phase 0 historical verification — 9 December 2026

These results describe the former synthetic-data preview. They are retained
as the visual baseline, not as evidence of live Cloud behaviour.

### Source fidelity
- ZIP vs project: `app/`, `components/`, `lib/`, `config/`, and `types/` were
  byte-identical. No original file was edited.
- Counts: 133 pages, 14 route handlers, 5 layouts, 233 component files, 196
  Server Actions in 21 modules, and 262 SQL files.

### Route coverage on the former demo data
| Check | Result |
| --- | --- |
| Staff pages, Owner/Admin, desktop 1280×1800 | 123/123 rendered |
| Portal pages, Client, desktop | 10/10 rendered |
| All 133 pages, mobile 390×844 | 133/133 rendered; no horizontal overflow |
| CSV exports | 12 handlers wired; not individually downloaded |
| Build / typecheck | Passed |

### Role-based access on the former demo accounts
- Owner/Admin: staff pages open; portal routes refused.
- Manager: user creation and audit refused.
- Secretary/Treasurer: Users and audit refused.
- Client: landed on `/portal`; staff paths redirected there.

### Former limitations now superseded
Synthetic reads, refused writes, demo sign-in, unavailable storage, and absent
RLS were Phase 0 limitations. They are not the current Cloud configuration.
The screenshots in `polytos-phase0-screenshots.zip` remain visual references
only and contain no production data.

## Password update verification — 10 December 2026
- New regression suite: 14 cases covering exact six-character acceptance, minimum length, digit/symbol requirements, matching confirmation, staff/client account schemas, all staff-role destinations, client destination, omission of temporary current password, ordinary current-password requirement, Auth refusal, and unlock failure. Total 263 tests across six files passed.
- Real browser checks against isolated Lovable Cloud used a temporary test identity, not the owner. On a 411×734 viewport, manager and client each changed a real six-character password without a current-password field, immediately loaded `/` and `/portal` respectively, and then saw the current-password field on a voluntary change. Both runs had zero page errors.
- Database read confirmed `must_change_password=false` and a populated password timestamp. No Cloud minimum-length setting change was needed: both six-character updates were accepted.
- Screenshots and browser outputs are under `/tmp/browser/password-update/` (ephemeral evidence). Only the temporary profile and roles were created. Its three password-change audit entries prevent profile deletion under the original immutable-audit rules, so its roles were removed and the profile was archived and unlinked from Auth; the test auth identity is cleaned up by the sign-in tool. Owner credentials were not changed.
- Compilation passed after the final code changes. Owner-specific update and ordinary wrong-current-password behavior were not exercised in the browser; the ordinary current-password requirement is covered by unit tests and rendered field checks.

## Live password feedback verification — 10 December 2026
- Six additional rule tests cover independent length/digit/symbol feedback, empty confirmation, mismatch-to-match transitions, and rechecking after the new password changes. All 269 tests across six files passed; compilation reported build OK.
- Browser checks on the actual `/account/password` page at 411×734 and 1280×1800 verified each green check, red mismatch feedback, green “Password matches”, reversing checks on deletion, rechecking confirmation when the new password changes, and clearing feedback for empty confirmation. No page errors occurred.
- These presentation checks used an intercepted session-context response with a client fixture, not an actual account sign-in. No account, credential, or database record was changed, and no password update was submitted. The original unauthenticated branding reads returned their expected 401 responses. Existing update/redirect behavior was left unchanged.
- Screenshots and browser script/output are under `/tmp/browser/password-feedback/` as ephemeral evidence.

## New loan application verification — 10 December 2026
- 421 tests across nine files pass. New tests cover original reducing-balance figures, actual calendar daily collections, invalid principals, verified Owner/Manager sequencing, Secretary pending status, submitted-role spoofing, validation before creation, detail-save ordering, partial-save recovery and original approval refusal.
- The actual new-loan page was exercised on desktop 1280×1800 and mobile 411×734 for Owner/Admin, Manager and Secretary/Treasurer: live figures and changes in term, guarantor add/remove, collateral fields, amount bounds, role guidance and no horizontal overflow. All six checks had no page errors or console errors.
- A separate mobile Secretary test clicked Submit application and verified one simulated draft insert, one pending-approval update, no approval request and navigation to Pending Approval.
- These checks used a temporary authenticated test account with intercepted synthetic session/data responses. No profiles, roles, clients, guarantors, collateral or loans were written to Cloud. Owner credentials were untouched. Actual financial transactions and real loan approval/disbursement were not performed. The live approve_loan definition was read to confirm permission and validation enforcement.
- Browser screenshots/results remain ephemeral under /tmp/browser/polytos-loan-application. Final compilation check is recorded before saving.
- Supporting-document follow-up: the actual mobile new-loan page showed “Supporting document (optional)” and “National ID recommended”, the file input had no `required` attribute, and no page errors occurred. A focused submission test confirmed success without a file and no document-upload call. The temporary test profile and role were removed; no loan or document was created.

## Approved register layout verification — 10 December 2026
- All 108 detected register destinations (44 original hosts plus 64 dedicated scoped destinations) passed at 1280×1800 and 411×734: 216 direct-navigation checks. Each rendered its named records panel with no page errors or horizontal page overflow, using intercepted synthetic Cloud responses; no production or live records were changed.
- Five populated/empty representative registers (clients, loans, guarantors, membership, payments) were additionally checked at both sizes with no page/console errors. Client search committed with Enter and persisted through refresh. Screenshots confirmed the compact title/icon banner, summary row, actions above filters, unified table panel and bottom result count; mobile retains existing readable record cards.
- Existing regression suite: 424 tests passed. Original source directories remained unchanged. Build log is checked after final edits.
- Limitations: this turn did not retest real signed-in role access, financial mutations or exports because layout handlers and permissions were unchanged. Data was intercepted in browser checks, including the synthetic reviewer identity; no actual test accounts were created. Existing portfolio totals are reused only when available; otherwise new summary counts explicitly cover the current page. Photo-only controls are not invented.
- Browser evidence: `/tmp/browser/register-layout/` (ephemeral); durable coverage is recorded in `POLYTOS-REGISTER-LAYOUT-COVERAGE.json`.

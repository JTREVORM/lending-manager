# POLYTOS — Track A handover: Customer, Lending and Membership

**Track A — Claude 1.** Customer management, authentication, lending and membership, plus
integration coordination.

This document is the resumable state of Track A. It is written so that a different Claude
account, with no access to the conversation that produced the work, can pick the track up
from the repository alone. The contract between the two tracks is in
`PARALLEL-DEVELOPMENT-PLAN.md`; Phase 3's acceptance decision and its evidence are in
`PHASE-3-HANDOVER.md`; the consolidated programme state is in `PROGRESS-TRACKER.md`,
`ACCEPTANCE-TEST-MATRIX.md` and `DECISION-LOG.md`.

> **If you are resuming Track A, read §10 first.** It is the only section that tells you
> what to do next, and it is kept short deliberately.

---

## 1. Identity of this track

| | |
| --- | --- |
| Track | **A** |
| Developer | Claude 1 |
| Assigned phases | **3** (client/member login accounts), **4** (loan applications and member lending), **8** (simplified membership settings) |
| Authorized right now | **Nothing.** Phase 3 is **approved** (client, 5 Dec 2026). Phase 4 is **accepted** (client, 5 Dec 2026, conditional on the CI certification, which passed) — `PHASE-4-HANDOVER.md` §13. Phase 8 is **complete, PASS, and awaiting the client's acceptance** — `PHASE-8-HANDOVER.md` §18. Nothing further is authorized: §19 of the Phase 8 order is *"Complete Phase 8 only, then stop for my approval."* |
| Development branch | `polytos-customer-lending` |
| Integration branch | `polytos-integration` — created, reserved, **not yet used** |
| Common starting commit | `3751574f9206748198d7225118a867573fcf787d` |
| Migration range reserved | `20261204010000`–`20261204095959` |
| Migrations created so far | **three** — `20261204010000` (Phase 4), `20261204020000` and `20261204030000` (Phase 8). See §6 |
| Other track | Track B — Claude 2, branch `polytos-finance-agency`, phases 5, 6, 7 |

### Not this track's work

Phases 5, 6 and 7 — finance, agency and reporting — belong to Claude 2. Nothing in them has
been implemented here, and nothing in them should be. Phases 9 and 10 come after
integration and belong to neither track alone.

---

## 2. Branch ancestry, as verified

Both Track A branches were created from the verified starting commit and neither existed
before:

```
3751574  Say which commit the green gates belong to      <- common starting point
├── polytos-integration            (at 3751574, untouched)
└── polytos-customer-lending
    ├── 74df1d3  Record the contract between the two parallel tracks
    ├── fc82f65  Split the portal into the sections a customer can navigate to
    ├── 1381639  Give the member their own sections, and the customer their own profile
    ├── f6695fe  Polytos Phase 3: the twenty-four acceptance scenarios, in a browser
    ├── d2d5bff  Account for all twenty-four scenarios, and hand Track A over
    ├── 75008ea  Give the portal navigation its own row, and the dashboard clean markup
    ├── dc56c1f  Say where Track A stands in the parallel-development plan
    ├── 4262c75  Refresh the browser evidence and the seed manifest
    ├── 3541867  Sign Phase 3 off, with the figures the runs actually produced
    └── 91cbcc2  Format the Phase 3 seed block, and say what the gate caught
```

All four CI gates were green on `3751574` before any of this work began. No existing branch
was overwritten and nothing has been force-pushed. `main` has not been touched, and no
deployment has been made.

**Latest implementation commit:** `91cbcc2`, pushed to `origin/polytos-customer-lending`,
with all four CI gates green (run 47408287667). `f6695fe` carried the acceptance suite;
`75008ea` the two defects the regression suite then found; `91cbcc2` the formatting
correction the CI gate caught.

---

## 3. What Phase 3 required, and what was built

The client's §4 asked for three things on top of the partial Phase 3 inherited from
`PHASE-3-HANDOVER.md`: an ordinary customer portal, a membership portal, and nine
navigation entries — then verification of account provisioning and of all twenty-four
acceptance scenarios in a real browser.

### 3.1 The ordinary customer's portal (§4.1)

| Required | Where it lives |
| --- | --- |
| Dashboard | `app/(portal)/portal/page.tsx` |
| Active and completed loans | `app/(portal)/portal/loans/page.tsx` |
| Original principal, contractual interest, outstanding principal and interest, penalties, total outstanding | `components/portal/portal-loan-figures.tsx` |
| Repayment schedules, next repayment date, overdue instalments | `components/portal/portal-repayment-schedule.tsx`, `app/(portal)/portal/repayments/page.tsx` |
| Repayment history | `app/(portal)/portal/repayments/page.tsx` |
| Statements and receipts | `app/(portal)/portal/statements/page.tsx` |
| Notifications | `app/(portal)/portal/notifications/page.tsx`, `lib/domain/portal-notices.ts` |
| Personal profile and password management | `app/(portal)/portal/profile/page.tsx`, existing `/account/password` |

Every figure on these pages is read from the authoritative records — the loan schedule,
`loan_payments`, `loan_delinquency`, `savings_account_register` — through
`lib/data/portal.ts`, and rendered through the branded `UgxAmount` money helpers. Nothing is
recomputed in a component and nothing is derived from a display string. The money arithmetic
audit (§7) covers this.

### 3.2 The membership portal (§4.2)

`app/(portal)/portal/membership/page.tsx`, `.../savings/page.tsx`, `.../benefits/page.tsx`,
with `components/portal/portal-membership-panel.tsx` and `lib/data/member-loans.ts`:
membership information and number, membership status, registration fee, savings balance,
deposits and withdrawals, savings transaction history, savings statements, member loans,
member lending eligibility, benefits and benefit claims with their status.

**One identity, before and after membership.** A client who becomes a member keeps the same
profile, the same sign-in number and the same password; membership is data on the client
record, not a second role and not a second login. This is **D7's companion decision**,
already recorded in `DECISION-LOG.md` as *"No second identity for a member"*, and it is what
scenario **P3-11** and **P3-12** prove in a browser.

**Ordinary clients cannot reach membership-only data.** Two independent filters, deliberately
not one: the navigation hides the three membership entries unless the customer is a member
(`portalFeature` on `NavItem`), and each membership page refuses on its own when the
underlying membership record is absent. Underneath both, RLS returns no membership rows to a
profile with no membership. Scenarios **P3-14**, **P3-15** and **P3-16** test this from the
customer's side.

### 3.3 Navigation (§4.3)

Nine entries, in `components/layout/nav-items.ts` under `menu: 'portal'`: Dashboard, My
Loans, Repayments, Statements and Receipts, My Savings, Membership, Benefits, Notifications,
My Profile. My Savings, Membership and Benefits carry a `portalFeature` and appear only when
applicable.

Customer navigation is structurally separate from staff navigation: `components/layout/portal-shell.tsx`
is its own shell, not a variant of `app-shell.tsx`, so a new staff menu entry cannot leak
into a borrower's view.

Three layouts, all verified: desktop (1440×900) and tablet (768×1024) use the header's
`PortalTopNav`; below 768px the bottom tab bar holds four entries and the remaining five sit
behind **More**. **That More sheet is the finding worth remembering**: a test that counts
visible links in the mobile nav sees four, not nine, until the sheet is opened. The helper
`portalDestinations()` in `tests/e2e/specs/phase3-portal.spec.ts` opens it.

---

## 4. Account provisioning, verified through the interface (§4.4)

All thirteen checks were exercised through real forms in a real browser, not through SQL or
RPC. They are scenarios **P3-01**…**P3-06** and **P3-17**…**P3-21** in
`tests/e2e/specs/phase3-account-provisioning.write.spec.ts`, and each is accounted for
individually in `ACCEPTANCE-TEST-MATRIX.md` §1A.

The five that matter most, and what was found:

- **Duplicate identity prevention** — a second login on a sign-in number already in use is
  refused, and the customer record is still created. That is by design (§6 of the Phase 3
  specification): registration must not be lost because provisioning failed.
- **Partial provisioning failure recovery** — the staff member is now *told*. See defect
  **F-P3-1** in §8: a refused login used to be silent.
- **Session revocation after deactivation** — an open session stops working at the next
  request, not at the next sign-in. Defect **F-P3-2** was found here.
- **Correct audit attribution** — the provisioning functions run as the officer, not as
  `service_role`, so `audit_profile_change()` names the person. Unchanged from Phase 3's
  earlier work, re-verified.
- **No escalation into staff permissions** — provisioning grants the `client` role and
  nothing else; `user_roles` was read back after each provisioning to confirm it.

---

## 5. Shared areas touched, and how narrowly (§5)

This is the section Claude 2 needs. Everything here is a shared area under the client's §5
list; everything else Track A changed is its own.

| Shared area | Changed? | What exactly |
| --- | --- | --- |
| Global staff navigation | **Yes** | `components/layout/app-shell.tsx`: the desktop header's `/clients` and `/overdue` links, and the phone header's `/overdue` link, are now gated on `clients:view` and `delinquency:view`. Defect **F-P3-3**. `components/layout/nav-items.ts`: added the nine `menu: 'portal'` entries and the `portalFeature` field; **no staff entry was altered**. `components/layout/primary-nav.tsx`: passes `portalFeatures` through. |
| Shared permissions definitions | **No** | `lib/permissions/permissions.ts` is untouched. No new capability was created and no role's capability set changed. |
| Generated database types | **No** | No schema change, so no regeneration. |
| Shared validation utilities | **No** | — |
| Shared financial posting functions | **No** | The portal only reads. |
| Global UI components | **No** | `components/portal/*` are new and portal-only. `components/ui/*` untouched — including `MoneyStat`, which F-P3-5 was tempting to change and which the dashboard now simply stops wrapping in a `<dl>`. |
| Database migration tooling | **No** | — |
| CI workflows | **No** | `.github/workflows/*` untouched. |
| Shared test fixtures | **Yes** | `tests/e2e/harness/seed.mjs`: a new `portalPhase3` block, additive — no existing fixture was changed. `tests/e2e/specs/fixtures.ts`: added `portalCustomers` and a `signInAs()` helper. `tests/e2e/specs/evidence.ts`: added a Phase 3 evidence directory. `playwright.config.ts`: added `phase3-portal.spec.ts` to the tablet project's `testMatch`. `tests/e2e/specs/benefits.spec.ts` and `tests/e2e/specs/savings.spec.ts`: one `page.goto` each, repointed at the section the panel they read now lives in. No assertion changed. |

### 5.0 What Phase 8 changed in a shared area

Phase 4 touched none of the §5 list. Phase 8 touched six entries on it, each narrowly, and
the client's §15 asks for exactly this record: *"Document shared-file modifications."*

| Shared area | Changed by Phase 8? | What exactly |
| --- | --- | --- |
| Global staff navigation | **Yes** | `components/layout/nav-items.ts`: `Membership Policy` becomes two entries in the same place in the same module — **Membership Settings** at `/membership/settings` on `membership:view`, and **Configuration History**, the old `/membership/policies` register, moved up to `membership_policy:manage` because it is now audit material rather than counter work. **Nothing re-ordered, nothing re-grouped**, and no Agency or Capital entry — Track B's groups — was read or touched. |
| Shared permissions definitions | **No** | `lib/permissions/permissions.ts` is untouched. Phase 8 **created no capability**: the whole settings surface runs on `membership_policy:manage` and `membership:view`, both of which already existed. |
| Generated database types | **Yes** | `types/database.types.ts`: the Phase 8 functions added, including `policy_terms_permit`. `tests/integration/migrations.test.ts` requires it, so this is not optional. Additive only. |
| Shared validation utilities | **No** | `lib/validation/membership-settings.ts` is new and settings-only. |
| Shared financial posting functions | **No** | No posting function was rewritten. `membership_policy_allows()` — which they call — now answers *are these terms complete* instead of *is this the current version*; that is migration `20261204030000`, and it widens what the posting functions will accept rather than narrowing it. |
| Global UI components | **Yes, one** | `components/ui/form-values.ts`: a `useSettingsFormValues` hook added beside the existing ones. Additive; no existing component's behaviour changed. |
| Database migration tooling | **No** | — |
| CI workflows | **No** | `.github/workflows/*` untouched. |
| Shared test fixtures | **Yes** | `tests/e2e/harness/seed.mjs` and three demo scripts: `in_force_from` set on the fixture they already wrote, which the new chain constraint requires. `tests/e2e/harness/stack.sh`: `print_env` now also exports the database identity, so a suite can tell which installation it is running against. `playwright.config.ts`: a new `fresh-install` project and `/membership/settings` added to the responsive sweep. `vitest.config.mts`: a new `membership-settings` project. `tests/e2e/specs/evidence.ts`: a Phase 8 evidence directory. `tests/integration/bundle.test.ts`: the budget raised 736 → 744 KB with its ledger entry. No existing assertion was weakened. |
| Reviewed security baseline | **Yes** | `config/database-security-baseline.json`: 13 entries added for the Phase 8 SECURITY DEFINER surface, each with a classification and a reason, as `scripts/check-database-security.mjs` requires. Additions only — no existing entry was edited. |

**Deleted** by Phase 8, and named here because a deletion is the one change a merge cannot
show as a conflict: `components/membership/policy-draft-form.tsx`,
`policy-decision-forms.tsx`, `policy-review.tsx`, `lib/membership/policy-actions.ts`,
`lib/membership/policy-vocabularies.ts` and
`tests/e2e/specs/membership-policy.write.spec.ts`. All six are Track A's own files, and all
six implement the workflow §2 of the Phase 8 order removes.

Two more files are worth naming even though they are not on the §5 list, because they are
shared surfaces rather than portal code:

- **`lib/supabase/proxy.ts`** — the signed-in→dashboard bounce now stands down when the
  sign-in page carries a guard-refusal reason, which is what fixed the redirect loop in
  defect **F-P3-2**. A three-line change, guarded by a new
  `isGuardRefusalReason()` in `lib/auth/routing.ts`.
- **`app/(app)/account/password/page.tsx`** — the forced-password-change screen now decides
  "is this a customer?" from `context.roles`, not from `context.permissions`. It had to:
  `resolveAuthContext` empties `permissions` while `must_change_password` is true, so the
  permission test was always false on exactly the screen that needed it. Defect **F-P3-4**.

**Nothing of Claude 2's was replaced, and nothing of Claude 2's was read into Track A.** If
any of the above collides at integration, the resolution rule is in
`PARALLEL-DEVELOPMENT-PLAN.md` §8: keep both implementations, never choose one by discarding
the other.

### 5.1 Integration considerations recorded, not acted on

The client's §13 is explicit that a change of Track B's in a shared file is to be
**recorded rather than independently overwritten**. These are the ones known to Track A.

| | Track B's change | Track A's position |
| --- | --- | --- |
| **I-1** | `tests/e2e/specs/forced-password-api.spec.ts` — the hardcoded PostgREST address `http://127.0.0.1:3001` becomes `http://127.0.0.1:${process.env.E2E_POSTGREST_PORT ?? '3001'}`, so the six forced-password boundary tests can run against an isolated stack instead of failing with `ECONNREFUSED` and reporting the boundary as broken. Commit range on `polytos-finance-agency`; the default is unchanged, so CI behaves as before. | **Left alone, and not reimplemented.** Track A has not touched this file at any commit — `git diff 3751574f..polytos-customer-lending -- tests/e2e/specs/forced-password-api.spec.ts` is empty — so at integration this merges as a clean one-sided change with no conflict. Track A agrees with the change on its merits and will adopt it as-is; it is named here so the coordinator does not mistake it for an unreviewed edit. |

Verified on 5 December 2026 by reading `origin/polytos-finance-agency` without merging it.
Nothing of Track B's was fetched into the working tree, and no Track B branch was modified.

**Track B's standing, as of 6 December 2026, recorded here and not acted on.** Track B
passed **Phase 5** — independently verified **PASS** on commit `6039b97`, CI run
47511207385 — and is authorized for **Phase 6** on `polytos-finance-agency`. Track A has
implemented no agency restructuring, has overwritten nothing of Track B's code or
test-harness improvements, and has not merged Track B into the integration branch, which
needs the client's explicit authorization (§15 and §19 of the Phase 8 order). I-1 above is
still the only shared-file consideration known to Track A.


---

## 6. Migrations

**Three** — one from Phase 4, two from Phase 8. The repository stands at **246**.

| Version | File | Phase | What it does |
| --- | --- | --- | --- |
| `20261204010000` | `counter_prepares_a_member_loan.sql` | 4 | Grants `member_loans:create` to `secretary_treasurer` (Decision D10, the client's §6), and re-asserts in the same transaction that the capabilities the client withholds from that role are still withheld, and that `owner_admin` still holds `loans:approve` and `loans:disburse` |
| `20261204020000` | `membership_settings.sql` | 8 | The Membership Settings backend: the settings singleton with availability and withholding reasons, the five save functions, `publish_membership_terms`, the gapless in-force chain and its write-once guard, the five availability guard triggers, `membership_intake_open`, the readiness and effects readers, and `set_monthly_repayment_convention` |
| `20261204030000` | `terms_reach_the_members_already_enrolled.sql` | 8 | Separates *are these terms complete* (`policy_terms_permit`) from *which terms govern this member now* (`membership_governing_policy`), so a settings save no longer closes the programme to existing members; also the member's own RLS read of the governing version, and the two views that read a member's terms |

They are the **first three** versions in the reserved Track A range
`20261204010000`–`20261204095959`, which leaves the rest of the range free. **Phase 3 added
none**, and that was not an oversight: its audit found the portal's isolation model already
complete — the `profile_id = current_profile_id()` self-clauses are in place across twenty
existing migrations — and the nine portal sections read through those existing policies.
There was nothing to add and nothing to relax.

Two consequences for integration:

1. Track A contributes three migration ordering constraints, all at the bottom of its own
   reserved range, which cannot collide with Track B's
   `20261204120000`–`20261204235959`. The combined sequence is otherwise whatever Track B's
   range produces.
2. Every path is verified. **246 migrations into an empty database**, 0 errors; the
   **244-migration Phase 4 baseline** followed by the two Phase 8 migrations alone; and both
   Phase 8 migrations applied a **second** time, which they survive without error or change
   of state — every piece of their DDL carries `if not exists`, each of the three new
   constraints is added only when absent, and the settings row is seeded only when there is
   none. The upgraded schema is then compared against the fresh install and is identical on
   functions (472), function grants (1,171), RLS policies (145), tables (99), views (73),
   triggers (345), the check constraints on `membership_policy_versions` (39) and the
   Secretary's capabilities (63).
   `evidence/phase-8/migration-{fresh-database,upgrade-path}.log`, and
   `PHASE-4-HANDOVER.md` §11 for Phase 4's own pair.

A further Track A migration takes the next free version **inside** the reserved range. A
version outside the range requires coordination with the client first.

---

## 7. Verification state

### Phase 8 — the current phase

Everything below was run on the working tree at commit `dc808df`, the head of
`polytos-customer-lending`. `PHASE-8-HANDOVER.md` §14 carries the same table, and §15 the
eleven defects the phase found.

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | Clean |
| `npx eslint .` | Clean |
| `npx prettier --check .` | Clean — repository-wide |
| `npm run test:run` (unit + integration) | **2,936 passed**, 101 files. In CI 6 skip — the bundle-budget tests, which run before the build exists |
| `npm run test:db` | **2,762 passed**, 111 files, 0 failed — now **19** projects, not 18: Phase 8 added `membership-settings` |
| `npm run audit:money` | **No hazard.** 294 financial files; scanner verified against a positive control |
| `npm run certify:financial` | **41 identities: 39 pass, 2 explained, 0 vacuous, 0 fail** |
| `npm run check:security` | **No unreviewed privileged exposure** — 13 new baseline entries, each with a classification and a reason |
| `npm run build` | **Succeeds.** 739 KB gzipped across 118 chunks, against a budget raised to 744 KB with its ledger entry |
| Fresh installation | **246 migrations, 0 errors**; `evidence/phase-8/migration-fresh-database.log` |
| Forward-only upgrade from the baseline | **Passed.** The 244-migration Phase 4 head, then the two Phase 8 migrations alone, then both again; the result identical to the fresh install on functions, grants, policies, tables, views, triggers, constraints and the Secretary's capabilities. `evidence/phase-8/migration-upgrade-path.log` |
| Phase 8 browser acceptance | **30 / 30 scenarios**, desktop; the settings screen also at tablet and mobile |
| Browser evidence captured | **16 screenshots** and 3 run logs, `docs/polytos-restructuring/evidence/phase-8/` |
| `--project=fresh-install`, on its own installation | **11 passed** |
| Full browser regression suite | **1,302 passed, 53 skipped, 1 failed** (22.5 min), against a freshly built stack and a fresh seed. The one failure was a hydration race in a Phase-14-era recovery spec, not a product defect; it is fixed and the spec re-run passes |
| Four GitHub Actions CI gates | **All four green** — run 47620220518 on `dc808df`: `checks, unit/integration, build`, `database (real PostgreSQL)`, `security release rehearsal (PostgreSQL 17, real Auth)` and `browser E2E (production build, fresh seed)` |

The 53 skips are accounted for exactly, measured per project rather than assumed: 16 are
the real-Auth release rehearsal, which runs in the security gate; 31 are viewport
conditionals in `navigation.spec.ts`, each width asserting the layout it owns; 5 are the
*on a phone* measurements in `member-loans.spec.ts`; 1 is the portal's laptop-width test.
No spec is disabled. `PHASE-8-HANDOVER.md` §14 carries the table and the arithmetic.

### Phase 4 — accepted, preserved

Everything below was run on the working tree at commit `2392200`, the then-head of
`polytos-customer-lending`. `PHASE-4-HANDOVER.md` §11 carries the detail, including the
migration paths and the explanation of every skipped test.

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | Clean |
| `npx eslint .` | Clean |
| `npx prettier --check .` | Clean — repository-wide |
| `npm run test:run` (unit + integration) | **2,927 passed**, 100 files. In CI 6 of them skip — the bundle-budget tests, which run before the build exists; `PHASE-4-HANDOVER.md` §11 explains it |
| `npm run test:db` | **2,722 passed**, 110 files, 18 projects |
| `npm run audit:money` | **No hazard.** 292 financial files; scanner verified against a positive control |
| `npm run certify:financial` | **41 identities: 39 pass, 2 explained, 0 vacuous, 0 fail** |
| `npm run check:security` | **No unreviewed privileged exposure** |
| `npm run build` | **Succeeds**, 145 routes |
| Fresh installation | **244 migrations, 0 errors** |
| Forward-only upgrade from the baseline | **Passed.** 243 migrations, then `20261204010000` alone, then re-applied; the resulting 297 grants identical to the fresh install's, row for row |
| Phase 4 browser acceptance | **28 / 28 scenarios**, desktop; the workbench also at tablet and mobile |
| Browser evidence captured | **50 screenshots** and 5 run logs, `docs/polytos-restructuring/evidence/phase-4/` |
| Full browser regression suite | **1,269 passed, 53 skipped, 0 failed** (26.8 min), against a freshly built stack and a fresh seed |
| Four GitHub Actions CI gates | **All four success** on the head `83a3b4f`, run 47531317545 (and on its parent `21439c2`, run 47528175781) |

### Phase 3 — approved, preserved

Everything below was run on commit `f6695fe` or on the working tree at that commit.

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | Clean |
| `npx eslint .` | Clean |
| `npx prettier --check .` | Clean — repository-wide. A single formatting violation in `tests/e2e/harness/seed.mjs` was caught by the CI gate, not locally, and corrected; `PHASE-3-HANDOVER.md` §15.4 records it |
| `npm run test:run` (unit + integration) | **2,919 passed**, 99 files |
| `node scripts/audit-financial-arithmetic.mjs` | **No hazard.** 291 financial files scanned; all five engines reach only integer/BigInt money helpers; 6 acknowledged non-money exemptions, each verified present; scanner verified against a positive control |
| Phase 3 browser acceptance — desktop 1440×900 | **26 / 26 passed** (both Phase 3 specs) |
| Phase 3 browser acceptance — tablet 768×1024 | **11 / 11 passed** (`phase3-portal.spec.ts`) |
| Phase 3 browser acceptance — mobile 390×844 | **11 / 11 passed** (`phase3-portal.spec.ts`) |
| Browser evidence captured | **58 screenshots**, `docs/polytos-restructuring/evidence/phase-3/` |
| Credential exposure scan of the diff and the evidence | Only the pre-existing synthetic convention (`Screenshot#Demo2026`) and this suite's per-run composed test literals. No real credential, token or customer record. |
| Cross-customer isolation | Covered by **P3-14**, **P3-15**, **P3-16** and the existing `security.spec.ts` |
| Authorization / privilege escalation | Covered by **P3-17** and the existing `phase2-authorization.spec.ts` |
| Full browser regression suite | **1,228 passed, 53 skipped, 0 failed** (20.8 min), against a freshly built stack and a fresh seed |
| Upgrade migration verification (`scripts/verify-membership-upgrade.mjs`) | **Passed.** 99 released migrations, a seeded book, then 144 Polytos migrations on top; all 28 financial figures identical |
| Four GitHub Actions CI gates | **All four success** on `91cbcc2`, run 47408287667 |

> `npx vitest run` with no project argument reports five failures. They are not real: the
> `db` project needs `DATABASE_URL` and a live PostgreSQL. The project's own gate is
> `npm run test:run`.

### How to reproduce the browser runs

```bash
bash tests/e2e/harness/stack.sh up                  # real PostgreSQL 16 + PostgREST + prod build
source <(bash tests/e2e/harness/stack.sh env)
npx playwright test phase3 --trace off --reporter=list
bash tests/e2e/harness/stack.sh down
```

`stack.sh up` always rebuilds, so it takes several minutes. Run `down` and `up` as **two
separate commands** — the `down` step kills the process group, and chaining them means `up`
never runs.

**Run nothing else that seeds while the browser suite is live.** `tests/e2e/harness/seed.mjs`
writes `tests/e2e/harness/fixtures.json`, the manifest every spec imports for its record
IDs, and several scripts call it — `npm run certify:financial` among them, into a database of
its own. Playwright re-imports that manifest in each worker process, so a seed that lands
mid-run changes the IDs under the suite: the dynamic-route tests fail with *"Test not found in
the worker process"* and the read-only specs look for records that are not in the database
they are pointed at. Phase 8 lost a 1,356-test regression that way at test 770, and the 66
failures it reported were an artefact of the concurrent seed, not of the product. The
manifest for a running stack cannot be recovered from git either — it belongs to that
stack's own seed — so the only fix is `down`, `up`, and run again.

---

## 8. Defects found and corrected

### Phase 8 — ten

Itemised in `PHASE-8-HANDOVER.md` §15. The one to read is the ninth, because it was not in
the brief and it would have shipped: **a settings save closed the whole programme to every
member already enrolled.** The gate every posting function consults conflated *are these
terms complete* with *is this the current version*, so the first time an Owner changed the
registration fee, savings, member lending, benefit assessment and three sections of the
customer's own portal shut — to the business's own members — and the only way back was the
manual transition batch Phase 8 exists to remove. Migration `20261204030000` pulls the two
questions apart; Decision **D11** records it.

It was found by `phase3-portal.spec.ts`, the first scenario in the regression that reads a
member's own screen after an Owner has saved something. 2,086 passing database tests did
not find it, which is the argument for the rule at the top of `ACCEPTANCE-TEST-MATRIX.md`.

The other ten divide three ways. **Three were about what the screen said**: a sentence
claiming a switch could stop a member withdrawing their own savings, a comparison table
printing raw ISO dates, and raw enum values on the read-only card a Secretary sees. **Four
were in the tests**: a controlled checkbox clickable before hydration, six fixture writers
leaving `in_force_from` unset, a `getByText(/saved/i)` that asserted nothing because the
savings prose already contains the word, and a registration fee drawn from a range that
contained the fee already in force — a one-in-nine-hundred collision CI drew, where the
product was right to publish nothing and the test wrong to expect a new version. **Three were product defects besides the ninth**: the
two retired policy routes guarded by the capability of the screen that was removed, so an old
bookmark gave a Secretary "no access" instead of the redirect; a member with no savings
account quoted a borrowing ceiling of nought, where the truth is that there is nothing to
work one out from; and the clean-slate reset, which sorts every table into a bucket and
refuses to run if one is in none — Phase 8's `membership_settings` was in none, so the launch
procedure that hands a client an empty book would have stopped. It is preserved whole, beside
the three other settings singletons.

### Phase 3 — six

All four of the first group were found by the browser scenarios, in the product rather than
in the tests, and all are fixed on `f6695fe`. They are tabulated in
`ACCEPTANCE-TEST-MATRIX.md` §1A.

| | Defect | Correction |
| --- | --- | --- |
| **F-P3-1** | A customer login that failed to provision was refused silently; the staff member saw the customer's page as though everything had worked. | `lib/clients/actions.ts` reports `loginRequestedButNotCreated`; the customer's page shows a warning naming the customer and saying what to do. |
| **F-P3-2** | A deactivated customer with an open session hit `ERR_TOO_MANY_REDIRECTS` instead of being told their account is not active. | `lib/supabase/proxy.ts` no longer bounces a signed-in caller away from the sign-in page when that page carries a guard-refusal reason. |
| **F-P3-3** | The staff header offered `/clients` and `/overdue` to staff who hold neither capability — the same class of finding as **F6** in Phase 2. | Both links, in both the desktop and the phone header, are now gated. |
| **F-P3-4** | The forced-password-change screen treated a customer as staff, because it tested a permission that is empty by design on that screen. | It tests `context.roles` instead. |
| **F-P3-5** | Two WCAG failures on the new dashboard: figure grids marked up as `<dl>` whose children are paragraphs, and two in-sentence links distinguished by colour alone. | The figure grids become `<div>` grids; the in-sentence links are underlined always rather than on hover. |
| **F-P3-6** | The lender's name vanished from the portal header at every width from 768px up: nine navigation entries sharing the brand's flex row left the company name, the flexible cell, laid out at zero width. | The navigation takes a full-width row of its own beneath the brand. |

F-P3-1 to F-P3-4 were found by the 24 scenarios. **F-P3-5 and F-P3-6 were found by the
full browser regression suite**, not by them — which is the argument for running it: the
scenarios ask whether the right information is on the page, and these two were about how it
was marked up and whether it was laid out at all.

Two regression tests were **updated rather than fixed**: `benefits.spec.ts` and
`savings.spec.ts` each read a panel on `/portal` that §4.3 has since given a section of its
own, so they now open `/portal/benefits` and `/portal/savings`. Every assertion in them is
unchanged, and the panels were reused without modification.

None of the six is architectural and none weakens a control, so all six were corrected
immediately rather than brought for approval.

---

## 9. Decisions

| | Decision | Status |
| --- | --- | --- |
| **D7** | Portal notifications are derived from the customer's own authorized records; no borrower-addressed notification table, no staff capability granted to borrowers. | **Answered by the client** in the Track A work order §4.1 and §4.3. Built and verified. Recorded in `DECISION-LOG.md`. |
| **D8** | `clients:manage_login` goes to the counter, not only to the Owner. | In force, from earlier Phase 3 work. Unchanged. |
| — | One identity for a member: the same profile and sign-in before and after enrolment. | In force. Verified by **P3-11**, **P3-12**. |
| **D11** | The terms in force govern the live book; what is recorded stays frozen. | In force, from Phase 8. Migration `20261204030000`. |
| **D12** | Whether an activity is open today is current state, not a policy version. | In force, from Phase 8. |
| **D13** | The five required decisions ship undecided, asked in the business's own words. | In force, from Phase 8. |
| **D14** | The monthly repayment date convention is a write-once business answer. | In force, from Phase 8. |
| **D15** | The policy register survives as read-only configuration history. | In force, from Phase 8. |

**Nothing is awaiting approval from Track A.** No architectural or security decision was
taken that the client has not already answered. The one judgement call the client should
simply be aware of is in §4: a login refused for duplicate identity still registers the
customer, which is the specification's own §6 behaviour and is now surfaced to the staff
member rather than hidden.

---

## 10. Exact next steps

**For whoever resumes Track A:**

1. **Phase 8 is complete, and nothing is authorized.** The client accepted Phase 4 and
   authorized Phase 8 on 5 December 2026 (Decision I); Phase 8 was completed on 6 December
   2026 and awaits their acceptance. The instruction is explicit: *"Complete Phase 8 only,
   then stop for my approval."* Do not start Phase 9, do not touch Phase 5–7 — those are
   Track B's — and do not pre-empt anything.
2. **Phase 8's report is `PHASE-8-HANDOVER.md`.** §13 is the 30 scenarios one by one, §14
   the verification numbers, §15 the eleven defects, §16 the seven limitations, §18 the verdict.
   Phase 4's is `PHASE-4-HANDOVER.md`, on the same plan. This section is not the place that
   tracks either.
3. **~~The one limitation that gates production acceptance~~ — closed on 6 December 2026.**
   Phase 4's L-1 and Phase 8's §16.1 both said supporting-document upload was not verified
   through a browser against real object storage, because the harness had no object store.
   It has one now: `tests/e2e/harness/storage.sh` runs the real `supabase/storage-api` with
   its file backend, so the gap was a property of the harness rather than of the feature.
   **22 passed** on a stack built from nothing, with files actually written to the backend.
   See `INTEGRATION-READINESS-REPORT.md` §3.1, `PHASE-8-HANDOVER.md` §16.8 and
   `evidence/document-storage/`. Phase 8's §16.2, §16.4 and §16.6 are closed in the same
   place; §16.5 is reviewed and put to the client as five options.
4. **Two things in Phase 8 are deliberately hard to undo, and a resumer should know why.**
   The monthly repayment convention is write-once, enforced in the function and in a table
   guard (D14), so a suite that answers it needs its own installation —
   `E2E_PG_DB=lending_fresh_e2e`, then `npx playwright test --project=fresh-install`. And
   the in-force chain refuses UPDATE and DELETE for every caller including the table owner,
   so a test that wants to restore state puts the business *content* back by saving it, not
   by deleting a row.
5. **Phase 3 is approved and must stay working.** The client's §10 requires the customer
   portal to be re-verified after loans and repayments are recorded through the staff
   interface. Do not rebuild any Phase 3 feature; §3 and §4 above record what exists.
6. **Do not merge Claude 2's branch.** Integration needs the client's explicit
   authorization, and when it comes it targets `polytos-integration`, never `main`. The
   procedure is `PARALLEL-DEVELOPMENT-PLAN.md` §8. Track B's change to the forced-password
   API test harness is recorded in §5 as an integration consideration and has **not** been
   overwritten.
7. Push every verified milestone as its own commit. Do not accumulate a phase.
8. **Integration is prepared but not authorized.** A disposable trial merge of `fcb53d7` and
   Track B's `1c66576` was performed locally, measured and destroyed: 10 conflicts with known
   resolutions, `tsc` clean, 2,981 unit and integration tests passing, 250 combined migrations
   applying from zero, all 19 database projects passing on the combined schema (2,794 tests),
   and a fresh install, two baseline upgrades and an upgrade from the released 236-migration
   production baseline all producing the identical schema. It was never pushed; neither branch
   was modified; `polytos-integration` was not touched. The five documents are
   `INTEGRATION-READINESS-REPORT.md`, `INTEGRATION-CONFLICT-MATRIX.md`,
   `COMBINED-MIGRATION-PLAN.md`, `FINAL-OPERATIONAL-TEST-PLAN.md` and
   `EXISTING-PORTFOLIO-IMPORT-ASSESSMENT.md`.
9. **Three browser projects each need a stack of their own**, and each consumes the
   installation it runs on: `fresh-install`, `document-storage` and `opening-business`. The
   commands are in `FINAL-OPERATIONAL-TEST-PLAN.md` §4. On the ordinary seeded stack all three
   step aside, so a plain `npx playwright test` stays green.

**Standing restrictions, in force for both tracks** (the client's §18, verbatim in
`PARALLEL-DEVELOPMENT-PLAN.md` §9): no production Supabase, no old testing database, no
change to production staff accounts, no demo data in production, no modification of
historical migrations, no weakening of financial controls or RLS, no paid services, no
backup development, no merge into `main`, no Vercel deployment. Automatic production
deployment remains enabled on `main`, which is why the last two matter most.

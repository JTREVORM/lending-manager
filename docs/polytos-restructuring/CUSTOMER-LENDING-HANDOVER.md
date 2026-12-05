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
| Authorized right now | **Nothing.** Phase 3 is **approved** (client, 5 Dec 2026); Phase 4 is **complete, PASS, and awaiting the client's acceptance** — `PHASE-4-HANDOVER.md` §13. Phase 8 waits for the client's approval and must not be started. |
| Development branch | `polytos-customer-lending` |
| Integration branch | `polytos-integration` — created, reserved, **not yet used** |
| Common starting commit | `3751574f9206748198d7225118a867573fcf787d` |
| Migration range reserved | `20261204010000`–`20261204095959` |
| Migrations created so far | **one** — `20261204010000`, Phase 4. See §6 |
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


---

## 6. Migrations

**One**, from Phase 4. The repository stands at **244**.

| Version | File | Phase | What it does |
| --- | --- | --- | --- |
| `20261204010000` | `counter_prepares_a_member_loan.sql` | 4 | Grants `member_loans:create` to `secretary_treasurer` (Decision D10, the client's §6), and re-asserts in the same transaction that the capabilities the client withholds from that role are still withheld, and that `owner_admin` still holds `loans:approve` and `loans:disburse` |

It is the **first** version in the reserved Track A range `20261204010000`–`20261204095959`,
which leaves the rest of the range free. **Phase 3 added none**, and that was not an
oversight: its audit found the portal's isolation model already complete — the
`profile_id = current_profile_id()` self-clauses are in place across twenty existing
migrations — and the nine portal sections read through those existing policies. There was
nothing to add and nothing to relax.

Two consequences for integration:

1. Track A contributes exactly one migration ordering constraint, at the bottom of its own
   reserved range, which cannot collide with Track B's
   `20261204120000`–`20261204235959`. The combined sequence is otherwise whatever Track B's
   range produces.
2. Both paths are verified: 244 migrations into an empty database, and the 243-migration
   baseline followed by `20261204010000` alone, with the grants read before and after and
   the result compared row for row against the fresh install.
   `PHASE-4-HANDOVER.md` §11 and `evidence/phase-4/migration-{fresh-database,upgrade-path}.log`.

A further Phase 4 or Phase 8 migration takes the next free version **inside** the reserved
range. A version outside the range requires coordination with the client first.

---

## 7. Verification state

### Phase 4 — the current phase

Everything below was run on the working tree at commit `2392200`, the head of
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

---

## 8. Defects found and corrected

All four were found by the browser scenarios, in the product rather than in the tests, and
all four are fixed on `f6695fe`. They are tabulated in `ACCEPTANCE-TEST-MATRIX.md` §1A.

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

**Nothing is awaiting approval from Track A.** No architectural or security decision was
taken that the client has not already answered. The one judgement call the client should
simply be aware of is in §4: a login refused for duplicate identity still registers the
customer, which is the specification's own §6 behaviour and is now surfaced to the staff
member rather than hidden.

---

## 10. Exact next steps

**For whoever resumes Track A:**

1. **Phase 4 is complete, and nothing is authorized.** The client approved Phase 3 and
   authorized Phase 4 on 5 December 2026 (Decision H); Phase 4 was completed the same day
   and awaits their acceptance. Phase 8 waits for a further approval — the client's
   instruction is explicit: *"Stop for my approval before beginning Phase 8."* Do not
   start it, and do not pre-empt it: Decision D9 records the boundary and
   `PHASE-4-HANDOVER.md` §6.2 records what Phase 8 must deliver.
2. **Phase 4's report is `PHASE-4-HANDOVER.md`.** §9 is the 28 scenarios one by one, §11
   the actual verification numbers, §12 the limitations and what was deliberately not done,
   §13 the verdict. This section is not the place that tracks it.
3. **Phase 3 is approved and must stay working.** The client's §10 requires the customer
   portal to be re-verified after loans and repayments are recorded through the staff
   interface. Do not rebuild any Phase 3 feature; §3 and §4 above record what exists.
4. **Do not merge Claude 2's branch.** Integration needs the client's explicit
   authorization, and when it comes it targets `polytos-integration`, never `main`. The
   procedure is `PARALLEL-DEVELOPMENT-PLAN.md` §8. Track B's change to the forced-password
   API test harness is recorded in §5 as an integration consideration and has **not** been
   overwritten.
5. Push every verified milestone as its own commit. Do not accumulate a phase.

**Standing restrictions, in force for both tracks** (the client's §18, verbatim in
`PARALLEL-DEVELOPMENT-PLAN.md` §9): no production Supabase, no old testing database, no
change to production staff accounts, no demo data in production, no modification of
historical migrations, no weakening of financial controls or RLS, no paid services, no
backup development, no merge into `main`, no Vercel deployment. Automatic production
deployment remains enabled on `main`, which is why the last two matter most.

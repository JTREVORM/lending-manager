# POLYTOS — Parallel Development Plan

**Authorized** 4 December 2026, by the client, to accelerate delivery.
**Author / integration coordinator** Claude 1 (Track A).

Two independent Claude accounts work simultaneously on one repository, on separate
development branches, from one common starting commit. This document is the contract
between them. It is written so that either developer — or a third account picking either
track up with no conversation history — can see what is owned by whom, what is shared,
and what has to be true before the two tracks are combined.

Neither track may merge into `main` or deploy to production.

---

## 1. The common starting point

| | |
| --- | --- |
| **Repository** | `JTREVORM/lending-manager` |
| **Verified parent branch** | `ccr-128be40c-1h8ogb` |
| **Common starting commit** | `3751574f9206748198d7225118a867573fcf787d` |
| **State of that commit** | All four CI gates green. Phase 2 approved; Phase 3 PARTIAL |

Both track branches were cut from that exact commit, so the two histories share one
ancestor and a later integration is a three-way merge with a real base rather than a
reconstruction.

```
git merge-base polytos-customer-lending polytos-finance-agency   # must be 3751574f
```

### Branches

| Branch | Owner | Purpose | Created |
| --- | --- | --- | --- |
| `polytos-customer-lending` | **Claude 1 (Track A)** | Implementation: Phases 3, 4, 8 | from `3751574f`, 4 Dec 2026 |
| `polytos-finance-agency` | **Claude 2 (Track B)** | Implementation: Phases 5, 6, 7 | Claude 2 creates it from `3751574f` |
| `polytos-integration` | **Claude 1**, as coordinator | Combining independently verified work, **after** the client authorizes a checkpoint | from `3751574f`, 4 Dec 2026 |
| `main` | nobody | Production deploys automatically from it. **Untouched.** | — |

`polytos-integration` was created at the same commit and deliberately left empty of new
work. It is not a staging branch for work in progress: nothing lands on it until the
client authorizes the checkpoint, and then Track A's and Track B's heads are merged into
it together.

Neither track may force-push, rebase or otherwise rewrite the other's branch, or its own
once pushed. If a push is rejected because the remote has commits the local branch lacks,
the remedy is `git fetch && git merge --no-edit FETCH_HEAD` and a note in the handover —
never a force-push.

---

## 2. Phase ownership

| Phase | Subject | Owner |
| --- | --- | --- |
| 3 | Client and member login accounts | **Track A** |
| 4 | Loan applications and member lending | **Track A** |
| 5 | Capital and opening financial setup | **Track B** |
| 6 | Agency restructuring | **Track B** |
| 7 | Dynamic providers and services | **Track B** |
| 8 | Simplified membership settings | **Track A** |
| 9, 10 | Programme-wide verification and acceptance | **After integration**, by the coordinator |

Neither developer implements the other's phases. A defect found in the other track's area
is **reported in the handover, not fixed** — a silent cross-track fix is the one thing most
likely to be lost or duplicated at the merge.

---

## 3. Module ownership

### Track A — Claude 1

- Customer registration.
- The customer portal, its navigation and its shell.
- Customer authentication, provisioning, password reset and deactivation.
- Lending applications and the loan lifecycle.
- Membership, and the savings and benefits attached to membership.
- Customer-facing reports and statements.

Principal paths: `app/(portal)/**`, `app/(app)/clients/**`, `app/(app)/membership/**`,
`app/(app)/loans/**`, `app/(app)/savings/**`, `app/(app)/benefits/**`,
`components/portal/**`, `components/clients/**`, `components/membership/**`,
`components/savings/**`, `components/benefits/**`, `lib/clients/**`, `lib/membership/**`,
`lib/data/{clients,loans,member-loans,membership,savings,benefits,payments,delinquency,schedules,reports}.ts`.

### Track B — Claude 2

- Capital and the opening financial setup.
- The agency modules: Agent Banking, Mobile Money, utilities and bill payments.
- Dynamic providers, services and their commercial terms.

Principal paths: `app/(app)/agency/**`, `app/(app)/capital/**`, `app/(app)/finance/**`,
`components/agency/**`, `components/capital/**`, `lib/agency/**`, `lib/capital/**`,
`lib/data/{agency,agency-nav,capital,finance}.ts`.

---

## 4. Shared areas requiring coordination

A change in any of these can break the other track silently, because it compiles on one
branch and conflicts or misbehaves only once combined.

| Shared area | Files | Rule |
| --- | --- | --- |
| Global staff navigation | `components/layout/nav-items.ts`, `components/layout/primary-nav.tsx`, `components/layout/app-shell.tsx` | Add entries; never re-order or re-group another track's. Track A owns `PORTAL_NAV_ITEMS`; Track B owns the Agency and Capital groups of `NAV_ITEMS` |
| Shared permissions definitions | `lib/permissions/permissions.ts` | Append capabilities and grants. Never remove or re-scope an existing one |
| Generated database types | `types/database.types.ts` | Hand-maintained in this repository — there is no Supabase CLI in the container. Both tracks append; the coordinator regenerates or reconciles at integration |
| Shared validation utilities | `lib/validation/common.ts`, `lib/validation/*.ts` | Add schemas; do not move or rename an existing export (Phase 3 already moved the password primitives here, and that move is now history) |
| Shared financial posting functions | the ledger and journal functions in `supabase/migrations/**` | Neither track alters an existing posting function's signature or semantics. A new posting path is a new function |
| Global UI components | `components/ui/**` | Additive only. `components/ui/form-values.ts` carries Track A's checkbox fix; do not revert it |
| Database migration tooling | `scripts/pg-local.sh`, `scripts/check-database-security.mjs`, `config/database-security-baseline.json` | Baseline entries are append-only, one per new privileged object, each with its reason |
| CI workflows | `.github/workflows/**` | Do not change without telling the client. A budget raised in `tests/integration/bundle.test.ts` needs a written argument in the test file, per the project's convention |
| Shared test fixtures | `tests/e2e/harness/seed.mjs`, `tests/e2e/specs/fixtures.ts`, `tests/e2e/harness/stack.sh` | Append fixtures under a new key. Never repurpose an existing fixture: another track's spec asserts against what it currently is. `tests/e2e/harness/fixtures.json` is **generated** — its diff is not a change anybody made |

**The rule for all of the above:** keep the change as narrow as it can be, document it
explicitly in your own handover's *Shared files modified* section, and never silently
replace the other developer's implementation. If a shared change cannot be made narrow,
stop and ask the client before making it.

---

## 5. Database migration coordination

Reserved version ranges, so two tracks cannot mint the same timestamp:

| Track | Range | Owner |
| --- | --- | --- |
| **A** | `20261204010000` … `20261204095959` | Claude 1 |
| **B** | `20261204120000` … `20261204235959` | Claude 2 |

Rules:

- Use valid, unique versions inside your own range.
- Do not modify or rename an existing historical migration. The repository is forward-only
  and stands at **243** migrations at the common starting commit.
- A version outside your range needs the client's coordination first.
- Apply migrations only to an **isolated local test database**. Never to production, and
  never to the old testing database.

**Timestamp separation is not compatibility.** Before integration the coordinator reviews,
for both tracks together:

1. objects both tracks touch — tables, views, functions, policies, triggers, enums;
2. capability and grant inserts, for a duplicate key or a contradictory grant;
3. `config/database-security-baseline.json`, for two entries describing one object;
4. generated types, regenerated or reconciled by hand;
5. the combined sequence applied **from the original production baseline** and **from the
   common development baseline** `3751574f`, both fresh-install and forward-only upgrade.

---

## 6. Documentation ownership

| Document | Owner |
| --- | --- |
| `MASTER-ROADMAP.md` | **Coordinator (Track A)** |
| `PROGRESS-TRACKER.md` | **Coordinator (Track A)** |
| `DECISION-LOG.md` | **Coordinator (Track A)** |
| `ACCEPTANCE-TEST-MATRIX.md` | **Coordinator (Track A)** |
| `SESSION-HANDOVER.md` | **Coordinator (Track A)** |
| `PARALLEL-DEVELOPMENT-PLAN.md` | **Coordinator (Track A)** — this file |
| `CUSTOMER-LENDING-HANDOVER.md` | **Track A** |
| `PHASE-3-HANDOVER.md`, `PHASE-4-*`, `PHASE-8-*` | **Track A** |
| the finance / agency handover | **Track B** — Claude 2 names and owns it |
| `PHASE-5-*`, `PHASE-6-*`, `PHASE-7-*` | **Track B** |
| Everything already in this folder | **History. Neither track overwrites it** |

Track B must not be overwritten by the coordinator, and Track B must not edit the four
consolidated programme documents: it records what belongs in them in its own handover, and
the coordinator folds it in at integration. All previous handover history is preserved.

---

## 7. Continuous persistence

The client may reach a usage limit and switch accounts at any time, so neither track may
hold a phase as uncommitted work.

- Commit and push every independently verified milestone immediately.
- Push safe intermediate checkpoints, clearly distinguishing **implemented** from
  **verified**. "Implemented, not verified" is a status this programme uses deliberately;
  under the acceptance matrix's Rule 1 it is not acceptance.
- Never commit credentials, access tokens, real customer information, or screenshots
  showing either.
- The repository documentation must always be enough for another account to resume with no
  conversation history.

---

## 8. Integration — what has to happen, and when

Integration happens **only** when the client explicitly authorizes the checkpoint, and
**only** on `polytos-integration`.

Then the coordinator:

1. inspects both branches and their full commit lists;
2. reviews every shared-file change on both sides, §4 by §4;
3. reviews migration dependencies and overlapping database objects, §5;
4. resolves conflicts **without losing either implementation** — a conflict resolved by
   taking one side wholesale is a lost implementation;
5. regenerates or reconciles `types/database.types.ts`;
6. tests a **fresh** database installation from zero;
7. tests the **forward-only upgrade** path from the approved prior state;
8. runs the combined authorization and financial integrity checks;
9. runs the full browser acceptance suite;
10. runs all four GitHub Actions CI gates.

**Two independently passing branches are not assumed to pass when combined.** Each track
tests only its own half of the schema, its own half of the navigation, and its own
capability set; the combination is a state neither track has ever built.

Phases 9 and 10 run after integration, not before.

---

## 9. Production restrictions, in force for both tracks

- Do not access production Supabase (`lbmgfummtfqivjrjdcbx`) or open
  `https://www.polytos-system.app`.
- Do not access the old testing database.
- Do not modify existing production staff accounts.
- Do not insert demo data into production.
- Do not modify historical migrations.
- Do not weaken financial controls or Row Level Security. Maker ≠ checker stays wherever it
  is today.
- Do not introduce paid services.
- Do not resume backup development.
- **Do not merge into `main`. Do not deploy to Vercel.** Automatic production deployment
  remains enabled on `main`.

---

## 10. Current state of each track

| | Track A | Track B |
| --- | --- | --- |
| Branch | `polytos-customer-lending` | `polytos-finance-agency` |
| Assigned phases | 3, 4, 8 | 5, 6, 7 |
| Authorized now | **Phase 4 only** — Phase 3 approved by the client 5 Dec 2026 (Decision H); Phase 8 waits for a further approval | per the client's instruction to Claude 2 |
| Migration range | `20261204010000`–`20261204095959` — Phase 3 needed no migration; Phase 4's are listed in `CUSTOMER-LENDING-HANDOVER.md` §6 | `20261204120000`–`20261204235959` |
| Handover | `CUSTOMER-LENDING-HANDOVER.md` | Claude 2's own |

Track A's live status, commit by commit, is in `CUSTOMER-LENDING-HANDOVER.md`. Phase 3's
acceptance decision is in `PHASE-3-HANDOVER.md`; Phase 4's is in `PHASE-4-HANDOVER.md`.

### Integration considerations already recorded

Per §4's rule and the client's instruction that a shared change of the other track's is to
be recorded rather than overwritten, the known ones are tabulated in
`CUSTOMER-LENDING-HANDOVER.md` §5.1. At 5 December 2026 there is one, **I-1**: Track B's
change to `tests/e2e/specs/forced-password-api.spec.ts`, which reads the PostgREST port
from the environment so the six forced-password boundary tests can run against an isolated
stack. Track A has never touched that file, so it merges one-sidedly.

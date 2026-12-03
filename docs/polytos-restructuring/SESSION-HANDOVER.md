# POLYTOS — Session Handover

**Read this first.** It is written so that a Claude account with no conversation history can
pick the project up from here.

**Last updated** 3 December 2026
**Updated at commit** `efb9a8c` (the hotfix) — this document is being written *before* Phase 2
implementation begins.

---

## 0. If you are a new session, do this in order

1. Read this file to the end.
2. Read `MASTER-ROADMAP.md` for what the programme is and what each phase requires.
3. Read `DECISION-LOG.md` for what has been approved — **and for the five open questions
   only the client can answer.**
4. Read `PROGRESS-TRACKER.md` for the live status of every task, defect and migration, and
   for the Decision B checklist of 15 outstanding actions.
5. Read `ACCEPTANCE-TEST-MATRIX.md` for what must pass before the system is accepted.
6. Read `PHASE-1-AUDIT.md` for the root causes. It is long and it is worth it — it explains
   why 2,584 passing tests coexisted with a system nobody could use.
7. Only then start work, and only on the phase the client has authorized.

**Do not start a new implementation from `main`. Do not discard previously completed work.**

---

## 1. Current branch

| | |
| --- | --- |
| **Working branch** | `ccr-0c30cbdc-1gvsu9` |
| **Continues** | `ccr-ee7bf0a8-jume7z` |
| **Latest implementation commit** | `efb9a8c` — *"Record what the whole browser suite said about the hotfix"* |
| **`main`** | Untouched. Nothing merged. Nothing deployed. |

### ⚠️ Note on the branch name, for continuity

The client's authorization names `ccr-ee7bf0a8-jume7z` as the development branch. That
branch is the prior session's and remains intact on the remote at `efb9a8c`.

The current session is constrained by its harness to push only to
`ccr-0c30cbdc-1gvsu9`. That branch was **fast-forwarded onto `efb9a8c`**, so it contains
every prior commit with nothing rewritten and nothing lost:

```
$ git merge-base --is-ancestor <old-head> <ccr-ee7bf0a8-jume7z head>  # true
$ git merge --ff-only FETCH_HEAD                                      # clean fast-forward
```

Both branches therefore share one history. A future session should continue from
**whichever branch its own harness permits**, taking the newer head, and should record the
name here. Confirm the head before starting:

```
git fetch origin ccr-0c30cbdc-1gvsu9 ccr-ee7bf0a8-jume7z
git log --oneline -5 origin/ccr-0c30cbdc-1gvsu9
```

---

## 2. Completed work

| What | Where | Status |
| --- | --- | --- |
| Phase 1 operational audit — 18 findings, reproduced in a real browser | `PHASE-1-AUDIT.md`, commit `238cb59` | **Approved** by the client |
| Capital and form-validation hotfix — F1, F2, F3, F7, F18 and the generic banner | `CAPITAL-AND-FORM-VALIDATION-HOTFIX.md`, commit `3501f0c` | **Approved** by the client |
| Browser regression evidence for the hotfix | commit `efb9a8c`, `evidence/hotfix/` | **Approved** |
| Full 130-capability role-permission matrix, pre-change | `ROLE-PERMISSION-MATRIX.md` | Reference |
| Continuity documentation (this set of five documents) | this folder | **In progress — this commit** |

---

## 3. Current task

**Phase 2 — User roles, permissions and registration.** Authorized by the client on
3 December 2026. Not started at the time of writing; the continuity documentation is being
committed first, as the client requires.

The immediate next action is §5 below.

---

## 4. Files changed since the hotfix

Only documentation, in this commit:

```
docs/polytos-restructuring/MASTER-ROADMAP.md          (new)
docs/polytos-restructuring/PROGRESS-TRACKER.md        (new)
docs/polytos-restructuring/SESSION-HANDOVER.md        (new)
docs/polytos-restructuring/DECISION-LOG.md            (new)
docs/polytos-restructuring/ACCEPTANCE-TEST-MATRIX.md  (new)
```

No application code, no schema, no test has been changed since `efb9a8c`.

---

## 5. Exact next steps

In this order. Each is a checkpoint worth a commit.

1. **Establish the role-permission matrix (§2.1).** Extend `ROLE-PERMISSION-MATRIX.md` with
   the responsibilities of all five roles and a view/create/edit/submit/approve/reject/
   verify/reverse/deactivate breakdown. Resolve the `member_loans:create` question recorded
   in `PROGRESS-TRACKER.md` §3.
2. **Write the forward-only migration (§2.9).** Grant the Secretary/Treasurer
   `clients:create`, `guarantors:create`, `guarantors:update`, `guarantors:link`,
   `membership:create`; introduce `loans:cancel_draft` and grant it to Secretary, Manager and
   Owner. Mirror every grant in `lib/permissions/permissions.ts` — a database test asserts
   the two representations are identical, so they cannot be allowed to drift.
3. **Audit the eight authorization layers (§2.3)** for each granted capability.
4. **Replace the silent redirects (§2.4)** with an explanatory refusal. The current behaviour
   is in `lib/auth/guard.ts`: `guardPage` and `guardPermission` both call
   `redirect(landingPathFor(context))`, which is what dumps the Secretary back on the
   dashboard with no message.
5. **Prove the workflows in a real browser (§2.5–2.7)**, including an inactive membership
   configuration producing a business explanation rather than an authorization failure.
6. **Regression-test Manager and Owner (§2.8)**, and prove the Secretary still cannot
   approve, escalate or administer.
7. **Migration testing on a fresh database and on an upgrade from 236 migrations**, proving
   existing staff accounts receive the corrected permissions without being recreated.
8. **Independent review, the four CI gates, skipped-test investigation.**
9. **Phase 2 handover report**, update all five continuity documents, push.
10. **Stop.** Do not begin Phase 3 without the client's approval.

---

## 6. New migrations

**None since the hotfix.** The repository stands at **236 migrations**, all forward-only.
The hotfix deliberately wrote no SQL.

The Phase 2 migration is step 2 of §5 above and does not exist yet.

---

## 7. Tests executed, and the actual results

### Hotfix verification run (commit `efb9a8c`) — the last full run

```
Browser regression suite:  539 passed, 24 skipped, 0 failed
```

Plus, from the hotfix:

- 7 new browser regression tests — `tests/e2e/specs/capital.write.spec.ts`
- 25 new unit tests — `tests/unit/form-serialisation.test.ts`
- a permanent integration sweep — `tests/integration/form-blank-handling.test.ts`

### Nothing has been run in the current session yet

The environment has been prepared (`npm ci` complete, PostgREST 12.2.3 downloaded to
`.e2e/postgrest`) but no suite has been executed since `efb9a8c`.

### How to run them

```bash
npm run typecheck
npm run lint
npm run format:check
npm run test:run          # unit + integration
npm run build

# database suites need a local cluster
bash scripts/pg-local.sh setup
npm run test:db

# browser suite needs the full stack
mkdir -p .e2e && curl -fsSL \
  https://github.com/PostgREST/postgrest/releases/download/v12.2.3/postgrest-v12.2.3-linux-static-x64.tar.xz \
  | tar -xJ -C .e2e && chmod +x .e2e/postgrest
export E2E_POSTGREST="$PWD/.e2e/postgrest"
bash tests/e2e/harness/stack.sh up
npm run test:e2e
bash tests/e2e/harness/stack.sh down
```

The 24 skipped tests have **not** been investigated. The client requires that they be
investigated and their impact explained as part of Phase 2's review.

---

## 8. Running or unfinished tests

None running. None left unfinished.

---

## 9. Known defects

The authoritative list is `PROGRESS-TRACKER.md` §2 (findings F1–F18) and §6 (unscheduled
defects). The ones that still block a business operation:

| Finding | Blocks | Phase |
| --- | --- | --- |
| **F6** | The Secretary cannot register clients, guarantors or members | **2 — in progress now** |
| **F4** | No provider can ever go live with a single Owner | 6 — blocked on Q1 |
| **F5** | No customer login can be created or linked | 3 |
| **F8** | A draft application has no way forward | 4 |
| **F9** | Member lending, savings, benefits and profit sharing are closed on a fresh database | 4, 8 |
| **F13** | A cash capital contribution is asked for a bank reference that does not exist | 5 — Decision A approved |

---

## 10. Outstanding blockers

| Blocker | Blocks | Who can clear it |
| --- | --- | --- |
| Open question **Q1** — confirm Decision D4 (Manager may register providers) | Phase 6 | The client |
| Open question **Q2** — do capital or agency transactions exist in production? | Phase 5 migration plan | The client |
| Open question **Q3** — the original specification is not in the repository | Fidelity of Phases 3–10 | The client |
| Open question **Q4** — Scenarios A–G are not defined anywhere | Phase 10 | The client |
| Open question **Q5** — Phase 8 policy architecture design approval | Phase 8 | The client |

Phase 2 itself is **not** blocked. All five questions can wait.

---

## 11. Approved decisions

Full text in `DECISION-LOG.md`. In brief:

| # | Decision | Status |
| --- | --- | --- |
| D1 | `loans:cancel_draft` becomes its own capability | Approved, not implemented |
| D2 | Agency becomes two sections; utilities fold into Agent Banking | Approved, not started |
| D3 | The capital hotfix is taken before Phase 2 | ✅ Done and approved |
| D4 | Manager may register providers; Owner alone approves | **Recommended, NOT yet approved** |
| A | Cash capital may be evidenced by an internal voucher | Approved, not started |
| B | The 15 field-marking actions are corrected phase by phase | Approved, 0 of 15 done |
| C | Provider terms must be configurable through the interface | Approved, not started |
| E | GitHub is the single source of truth | ✅ In force |
| F | Phase 2 authorized; stop before Phase 3 | In force |

---

## 12. Standing rules a new session must not break

- **Production:** do not reset, modify, seed or deploy. Do not contact
  `lbmgfummtfqivjrjdcbx`. Do not open `https://www.polytos-system.app`. Preserve all
  existing staff accounts. Production holds staff accounts and no operational financial
  records.
- **`main`:** do not merge, do not push. Automatic production deployment is enabled on it.
- **Migrations:** forward-only. Never edit a historical migration.
- **RLS:** never bypass. It is the real boundary; the application layer is not.
- **Financial controls:** never weaken. Maker ≠ checker everywhere it exists today.
- **Testing:** never use service-role credentials to bypass staff authorization, and never
  bypass a browser form with direct SQL or RPC calls when the workflow is what is under test.
- **Do not** access the old testing database, resume backup development, or introduce paid
  services.
- **Commit discipline:** push continuity docs before a phase; push each verified milestone
  immediately; never push unfinished work to `main`; document anything unverified as
  unverified; commit no secrets or customer information.

---

## 13. Instructions for another Claude account resuming this project

1. **Confirm the branch head.** `git fetch origin` then compare
   `origin/ccr-0c30cbdc-1gvsu9` and `origin/ccr-ee7bf0a8-jume7z`; take the newer. If your
   harness assigns you a different branch name, fast-forward it onto that head — do not
   start from `main`, and do not rewrite history.
2. **Read the six documents listed in §0.** They are the whole context. There is no hidden
   state in a conversation you cannot see.
3. **Check §3 for the current task and §5 for the exact next step.** Work from those, not
   from your own reading of what seems most urgent.
4. **Ask the client only the five open questions in §10**, and only if they block you.
5. **Keep this file current.** Update it before you end a task or a session — branch, commit,
   completed work, current task, files changed, migrations, tests and their *actual* results,
   defects, blockers, next steps. A handover that says "tests pass" without a count is not a
   handover.
6. **Do not classify a phase as PASS if a critical workflow it owns remains broken.**

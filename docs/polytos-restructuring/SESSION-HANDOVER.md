# POLYTOS — Session Handover

**Read this first.** It is written so that a Claude account with no conversation history can
pick the project up from here.

**Last updated** 3 December 2026
**Updated at commit** `cc6bdaf` — **Phase 2 is complete and verified, and is waiting
for the client’s approval.** Nothing is in progress.

---

## 0. If you are a new session, do this in order

1. Read this file to the end.
2. Read `MASTER-ROADMAP.md` for what the programme is and what each phase requires.
3. Read `DECISION-LOG.md` for what has been approved — **and for the five open questions
   only the client can answer.**
4. Read `PROGRESS-TRACKER.md` for the live status of every task, defect and migration, and
   for **both** Decision B checklists — §5, the 15 field-marking actions, and §5b, the 23
   components that still discard what was typed.
5. Read `ACCEPTANCE-TEST-MATRIX.md` for what must pass before the system is accepted.
6. Read `PHASE-1-AUDIT.md` for the root causes. It is long and it is worth it — it explains
   why 2,584 passing tests coexisted with a system nobody could use.
7. Read `PHASE-2-HANDOVER.md`. It is the report the client is currently reading, and §4 of
   it is the part worth reading twice: three defects a browser found that 2,890 other tests
   could not, one of which this phase’s own correct grant created.
8. Only then start work, and only on the phase the client has authorized. **Phase 3 is not
   authorized yet.**

**Do not start a new implementation from `main`. Do not discard previously completed work.**

---

## 1. Current branch

| | |
| --- | --- |
| **Working branch** | `ccr-0c30cbdc-1gvsu9` |
| **Continues** | `ccr-ee7bf0a8-jume7z` |
| **Latest implementation commit** | `cc6bdaf` |
| **Phase 2 commits** | `fb31a81`, `12fe7f9`, `f53b3af`, `2d26b9d`, `9df75ba`, `cd00e67`, `61a13e8`, `cc6bdaf` |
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
| Continuity documentation (five documents) | this folder, commit `579d5b2` | Done |
| Full role-permission matrix, all five roles, every verb | `ROLE-PERMISSION-MATRIX.md` | Done |
| **Phase 2 — user roles, permissions and registration** | `PHASE-2-HANDOVER.md`, commits `fb31a81` … `cc6bdaf` | **Verified. Awaiting the client’s approval.** |

---

## 3. Current task

**Nothing is in progress.** Phase 2 is complete and verified, and the client’s instruction
is explicit:

> Complete Phase 2 only, then stop for my approval before starting Phase 3.

So the next action is not an engineering action. It is to present `PHASE-2-HANDOVER.md` and
wait.

If you are a new session and the client has since approved Phase 2, go to §5.

---

## 4. Files changed in Phase 2

### Product code

```
lib/auth/guard.ts                            refusalPathFor(): staff get an
                                             explanation, a customer gets their portal
app/(app)/no-access/page.tsx                 says what was refused and who holds it;
                                             withholds the authorization model from a
                                             non-staff reader
lib/data/savings.ts                          listWitnessCandidates() now calls an RPC
                                             instead of reading the staff directory
types/database.types.ts                      witness_candidates() added by hand — there
                                             is no Supabase CLI in this container
components/clients/client-form.tsx           hold every answer through a refusal
components/clients/client-identity-form.tsx  "
components/guarantors/guarantor-form.tsx     "
components/users/create-staff-form.tsx       "
components/users/user-admin-panel.tsx        "
```

### Tests

```
tests/e2e/specs/phase2-secretary-registration.write.spec.ts   new — P2-01 to P2-07
tests/e2e/specs/phase2-authorization.spec.ts                  new — P2-08 to P2-15, P2-F6
tests/e2e/specs/evidence.ts                                   new — the screenshot helper
tests/integration/refusal-destination.test.ts                 new — 4 tests, the fast gate
tests/db/membership-enrolment.test.ts                         + the inactive-policy case
tests/e2e/specs/membership.spec.ts                            the enrolment premise inverted
playwright.config.ts                                          authorization spec at 768px too
```

### Documentation

```
docs/polytos-restructuring/PHASE-2-HANDOVER.md                 new — the §6 report
docs/polytos-restructuring/PHASE-2-AUTHORIZATION-LAYER-AUDIT.md  new — the §3.3 audit
docs/polytos-restructuring/ROLE-PERMISSION-MATRIX.md           the §3.1 matrix
docs/polytos-restructuring/PROGRESS-TRACKER.md                 §5b is a new checklist
docs/polytos-restructuring/ACCEPTANCE-TEST-MATRIX.md           §1 filled in
docs/polytos-restructuring/DECISION-LOG.md                     decision B’s second list
docs/polytos-restructuring/evidence/phase-2/                   48 screenshots + 4 logs
```

---

## 5. Exact next steps

**Before anything else: present the Phase 2 handover and stop.** What follows is for after
the client approves.

1. Read `MASTER-ROADMAP.md` § Phase 3 in full. It carries the client’s original
   requirements and acceptance criteria verbatim, not a summary.
2. Phase 3 is client and member login accounts — finding **F5**: no interface exists to
   create or link a customer login. `clients:link_auth` exists and is the Owner’s; the
   screen does not.
3. Phase 3 also owns two items this phase deliberately left: the client remarks panel and
   the client status panel, on the `PROGRESS-TRACKER.md` §5b checklist.
4. Expect the same defect shape this phase found three times: **a capability checked in a
   function and checked again, differently, in a transition trigger or in a second function
   it calls.** The recipe for finding it is in `PHASE-2-AUTHORIZATION-LAYER-AUDIT.md` §3.
5. Do not begin without the client’s approval of Phase 2.

---

## 6. New migrations

The repository stands at **241 migrations**, all forward-only. **No historical migration has
been edited.** Phase 2 added five:

| Migration | Purpose |
| --- | --- |
| `20261203000100_secretary_registration_capabilities.sql` | Six grants; declares `loans:cancel_draft`; teaches `cancel_loan()` the draft/decision distinction (decision D1) |
| `20261203000200_enrolment_completes_without_status_management.sql` | `complete_membership_enrolment()` stops demanding `membership:manage_status` |
| `20261203000300_draft_abandonment_in_the_loan_guard.sql` | The loan transition guard learns the same rule as `cancel_loan()` |
| `20261203000400_witness_candidates_without_the_staff_directory.sql` | `witness_candidates()`, so enrolment can offer a witness without opening the staff directory |
| `20261203000500_reading_a_benefit_figure_takes_the_read_capability.sql` | `medical_benefit_consumed()` admits `benefits:view`; the decision capabilities are untouched |

Both paths the client requires were run, and the logs are committed:

| Path | Database | Result | Log |
| --- | --- | --- | --- |
| Built from zero | `lending_fresh` | 241 migrations into an empty database, clean | `evidence/phase-2/migration-fresh-database.log` |
| Upgraded from the pre-Phase-2 state | `lending_upgrade236` | 236, then a Secretary account seeded as it would already exist, then the five on top. The account’s **whole row hash is identical** before and after; roles unchanged; capabilities on the role 54 → 60; that pre-existing `auth.uid()` resolves all six new capabilities and none of the five privileged ones | `evidence/phase-2/migration-upgrade-path.log` |

**No migration was applied to production.**

---

## 7. Tests executed, and the actual results

### Phase 2 verification run — 3 December 2026, commit `cc6bdaf`

```
typecheck                 clean
lint                      clean
format:check              clean
unit + integration        2,890 passed, 0 failed, 0 skipped   (99 files)
money arithmetic audit    289 files scanned, no hazard
database suites           2,675 passed, 0 failed, 0 errors (18 projects, exit 0)
browser suite             1,180 passed, 53 skipped, 0 failed (20.0m)
```

Full browser log: `evidence/phase-2/browser-suite.log`. Screenshots:
`evidence/phase-2/*.png`, 48 of them, across desktop, tablet and mobile.
Database log: `evidence/phase-2/database-suite.log`.

### The skipped tests, investigated

The client requires these be explained rather than counted. Every one is an environmental
guard, and none is a product assertion that has been abandoned:

| Source | Why it skips | Impact |
| --- | --- | --- |
| `tests/db/*` — `describe.skipIf(!hasDatabase)` | No `DATABASE_URL`. **Nothing skips when `npm run test:db` runs**, which is the `database` CI gate | None. These are the RLS and function tests and they all run in CI |
| `tests/integration/bundle.test.ts` | No `.next/static`. The suite runs before the build, so in CI the gate re-runs this file after building | None — the gate was already written to re-run it |
| `tests/e2e/specs/real-auth.release.spec.ts` | `E2E_REAL_AUTH_BINARY` unset. It runs in the `security-release-rehearsal` gate against the pinned real Auth server | None in that gate |
| Viewport-conditional tests in `navigation`, `portal`, `member-loans` | A test measured on one width is run on that width and skipped on the others | None. Skipping it elsewhere is the point |
| Two export assertions in `reports.spec.ts` | A report with no rows in the seed offers no download link | **Low.** The CSV and PDF paths are asserted on the reports that do have rows; for the empty ones the export is unasserted. Recorded as an item for Phase 10 |

### How to run them

```bash
npm run typecheck && npm run lint && npm run format:check
npm run test:run          # unit + integration
npm run audit:money
npm run build

# database suites need a local cluster
bash scripts/pg-local.sh setup
npm run test:db

# browser suite needs the full stack
export E2E_POSTGREST="$PWD/.e2e/postgrest"   # PostgREST 12.2.3, already downloaded
bash tests/e2e/harness/stack.sh up
source <(bash tests/e2e/harness/stack.sh env)
npx playwright test --trace off
bash tests/e2e/harness/stack.sh down
```

`source <(... env)` before Playwright is not optional. And after adding a database
function, `notify pgrst, 'reload schema'` — PostgREST caches the schema and will answer
`PGRST202` for a function that exists.

---

## 8. Running or unfinished tests

**None running. None left unfinished.** The suite above was run to completion on the code at
commit `cc6bdaf`.

Two things worth knowing before the next browser run:

- **A full-suite re-run needs a fresh seed.** The write specs spend seeded fixtures by
  design — `loan-lifecycle.write.spec.ts` withdraws the pending application, for instance.
  Run `stack.sh down && stack.sh up` between full runs.
- **`tests/e2e/harness/fixtures.json` is generated** by `stack.sh up` and its UUIDs change
  every time. A diff on that file is not a change anybody made.

---

## 9. Known defects

The authoritative lists are `PROGRESS-TRACKER.md` §2 (findings F1–F18), §5 and §5b (the two
decision B checklists) and §6 (unscheduled). The ones that still block a business
operation:

| Finding | Blocks | Phase |
| --- | --- | --- |
| ~~**F6**~~ | ~~The Secretary cannot register clients, guarantors or members~~ | **Corrected in Phase 2** |
| **F4** | No provider can ever go live with a single Owner | 6 — blocked on Q1 |
| **F5** | No customer login can be created or linked | 3 — next |
| **F8** | A draft application has no way forward | 4 — partly corrected: the counter can now abandon its own draft (decision D1) |
| **F9** | Member lending, savings, benefits and profit sharing are closed on a fresh database | 4, 8 |
| **F13** | A cash capital contribution is asked for a bank reference that does not exist | 5 — Decision A approved |

Phase 2 also recorded three smaller items in `PHASE-2-HANDOVER.md` §10: `ROUTES.newCapitalFunding`
points at a path with no page; a `PGRST201` relationship ambiguity leaves the capital
screen unable to count its verifiers; and 23 components still discard what was typed when a
submission is refused.

---

## 10. Outstanding blockers

| Blocker | Blocks | Who can clear it |
| --- | --- | --- |
| **The client’s approval of Phase 2** | Phase 3 | The client |
| Open question **Q1** — confirm Decision D4 (Manager may register providers) | Phase 6 | The client |
| Open question **Q2** — do capital or agency transactions exist in production? | Phase 5 migration plan | The client |
| Open question **Q3** — the original specification is not in the repository | Fidelity of Phases 3–10 | The client |
| Open question **Q4** — Scenarios A–G are not defined anywhere | Phase 10 | The client |
| Open question **Q5** — Phase 8 policy architecture design approval | Phase 8 | The client |

Phase 3 is blocked only by the approval. Q3 affects how faithfully it can be built, and is
worth raising again when the approval comes.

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

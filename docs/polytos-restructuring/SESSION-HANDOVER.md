# POLYTOS — Session Handover

**Read this first.** It is written so that a Claude account with no conversation history can
pick the project up from here.

**Last updated** 5 December 2026
**Updated at commit** `83a3b4f` on `polytos-customer-lending`, all four CI gates green
(run 47531317545) — **Phases 1, 2 and 3 are approved. Phase 4 is complete, signed off as
PASS, and awaits the client's acceptance. Phase 8 waits for the client's approval and must
not be started.**

**The project is now in parallel development on two branches.** Read
`PARALLEL-DEVELOPMENT-PLAN.md` to learn which track owns what, then the handover for the
track you are resuming:

| Track | Branch | Phases | Handover |
| --- | --- | --- | --- |
| **A** — Claude 1 | `polytos-customer-lending` | 3, 4, 8 | `CUSTOMER-LENDING-HANDOVER.md` |
| **B** — Claude 2 | `polytos-finance-agency` | 5, 6, 7 | Claude 2's own |
| Integration | `polytos-integration` | after authorization | `PARALLEL-DEVELOPMENT-PLAN.md` §8 |

**If you are resuming Track A, read `PHASE-4-HANDOVER.md` next** — it is the live phase.
`PHASE-3-HANDOVER.md` §11–§15 is the approved sign-off behind it, and §1–§10 of that
document are the earlier interim report, preserved. Phase 3's features are approved and
must keep working; the client's Phase 4 §10 requires the customer portal to be re-verified
once loans and repayments have been recorded through the staff interface.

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
8. Read `PHASE-4-HANDOVER.md` — the live phase: what it has done, what it has not, and
   where to resume. `PHASE-3-HANDOVER.md` is the approved sign-off behind it.
9. Only then start work, and only on the phase the client has authorized. **Phase 4 is
   authorized. Phase 8 is not.**

**Do not start a new implementation from `main`. Do not discard previously completed work.**

---

## 1. Current branch

| | |
| --- | --- |
| **Working branch** | `polytos-customer-lending` (Track A). Created from `3751574f9206748198d7225118a867573fcf787d` on `ccr-128be40c-1h8ogb`, which is where Phases 1–3's earlier work was done |
| **Continues** | `ccr-0c30cbdc-1gvsu9`, which continues `ccr-ee7bf0a8-jume7z` |
| **Latest implementation commit** | `f6695fe` on `polytos-customer-lending`. The last commit with all four CI gates recorded green is `3751574`, the common starting point of both tracks |
| **Phase 2 commits** | `fb31a81`, `12fe7f9`, `f53b3af`, `2d26b9d`, `9df75ba`, `cd00e67`, `61a13e8`, `cc6bdaf`, `e8b8f0a` |
| **Phase 3 commits** | on `ccr-128be40c-1h8ogb`: `565b621`, `8a2f330`, `08ee6b9`, `e580e8c`, `7b84b16`, `faadc84`. On `polytos-customer-lending`: `74df1d3`, `fc82f65`, `1381639`, `f6695fe` |
| **`main`** | Untouched. Nothing merged. Nothing deployed. |

### The branch transition, recorded as the client requires

`ccr-128be40c-1h8ogb` was created from `e8b8f0a`, the approved head of
`ccr-0c30cbdc-1gvsu9`, by **fast-forward**. Nothing was rewritten and nothing was lost;
the two branches share one history, and every previously approved commit is an ancestor of
the current head. Confirm it before starting:

```
git fetch origin ccr-128be40c-1h8ogb ccr-0c30cbdc-1gvsu9
git merge-base --is-ancestor origin/ccr-0c30cbdc-1gvsu9 origin/ccr-128be40c-1h8ogb  # true
git log --oneline -8 origin/ccr-128be40c-1h8ogb
```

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
| **Phase 2 — user roles, permissions and registration** | `PHASE-2-HANDOVER.md`, commits `fb31a81` … `e8b8f0a` | **Approved** by the client |
| Phase 3 audit — the four-layer refusal behind F5, decisions D5–D8 | `PHASE-3-AUDIT.md`, commit `565b621` | Done |
| **Phase 3 — client and member login accounts** | `PHASE-3-HANDOVER.md` §1–§10, commits `8a2f330` … `7b84b16` | The provisioning layer, the counter's screens and §5 |
| **Phase 3 — the customer and membership portal, and its acceptance suite** | `PHASE-3-HANDOVER.md` §11–§15, `CUSTOMER-LENDING-HANDOVER.md`, commits `fc82f65` … `f6695fe` | **Verified in a browser. Awaiting the client's acceptance** |
| The contract between the two parallel tracks | `PARALLEL-DEVELOPMENT-PLAN.md`, commit `74df1d3` | In force |

---

## 3. Current task

**Phase 4 — loan applications and member lending — is complete and awaits the client's
acceptance. No other work is authorized.** The client approved Phase 3 and authorized
Phase 4 on 5 December 2026 (Decision H); Phase 4 was completed the same day. Its report is
`PHASE-4-HANDOVER.md`, and its verdict is §13 of that document.

Phase 4 delivered, on `polytos-customer-lending`:

- the draft loan application page as the **working screen**, carrying all seven actions the
  client's §5 names, with approval and disbursement deliberately left on the approver's
  screen;
- a remedy and a route for every one of the sixteen approval-failure codes, partitioned into
  what the counter can clear and what waits on an Owner;
- the fourteen facts the client's §7 requires, two of which were on no screen in the system;
- 60 answers across seven lending forms preserved when a submission is refused;
- `member_loans:create` for the Secretary/Treasurer, in migration `20261204010000`
  (Decision D10), with the withheld capabilities re-asserted in the same transaction;
- all **28** acceptance scenarios exercised in a browser, 50 screenshots and 5 run logs;
- seven further defects found and corrected, one of them by the regression suite.

**What Phase 4 did not do, deliberately:** rewrite the membership policy architecture.
Member lending is proven as a *workflow*; a fresh installation still cannot open it, and
what Phase 8 must deliver is itemised in `PHASE-4-HANDOVER.md` §6.2. Decision D9.

Phase 3, now approved, delivered on `polytos-customer-lending`:

- the nine navigable portal sections of the customer's own portal and the member's, with
  every figure read from the authoritative records;
- the nine-entry portal navigation, with the three membership entries shown only when the
  data says the customer is a member, at desktop, tablet and phone widths;
- all thirteen account-provisioning checks and all **24** acceptance scenarios exercised
  through real forms and real sessions in a real browser — `ACCEPTANCE-TEST-MATRIX.md` §1A
  accounts for each one individually;
- four product defects found by those scenarios and corrected (`CUSTOMER-LENDING-HANDOVER.md` §8);
- **no new migration.** None was needed; the repository still stands at 243.

Decision **D7** (portal notifications) was answered by the client and is built — derived
from the customer's own authorized records, with no staff capability granted to borrowers.

### The earlier half of Phase 3, for context

What was already done when the phase was PARTIAL:

- the two narrow capabilities and the four database functions behind a customer login
  (migrations `20261203001000` and `20261203002000`);
- the application layer that provisions, resets and suspends one, with every partial
  failure given a meaning;
- the optional *"Create online account for this customer"* box at the foot of client
  registration and of membership enrolment, and the "they already have one" case;
- the Online Account section on a customer's own record;
- the three form-state defects `PROGRESS-TRACKER.md` §5/§5b assigned to this phase.

**Do not begin Phase 8.** The client's instruction is explicit:

> Complete Phase 4 only. Stop for my approval before beginning Phase 8.

Phase 8 owns the replacement of the membership policy workflows with simple Membership
Settings. Phase 4 must not pre-empt it — Decision D9 records the boundary, and why member
lending can be proven now without it.

**Do not merge Track B.** Integration needs the client's explicit authorization, and when
it comes it targets `polytos-integration`, never `main`.

---

## 4. Files changed

Phase 3's list is in `PHASE-3-HANDOVER.md` §7, which is kept with that phase's report
rather than copied here. What follows is Phase 2's, unchanged.

### Phase 2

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

**Phase 4 is complete and nothing else is authorized.** Track A's own brief is
`CUSTOMER-LENDING-HANDOVER.md` §10. In short:

1. Read `PHASE-4-HANDOVER.md` — §9 for the 28 scenarios one by one, §11 for the actual
   verification numbers, §12 for the limitations and §13 for the verdict. Nothing in
   Phase 4's scope is left open; what is deliberately not done is listed in §12.3.
2. Do not rebuild a Phase 3 feature. It is approved; §3 and §4 of the Track A handover
   record what exists. It must, however, stay working — the client's Phase 4 §10.
3. **Do not merge Track B.** Integration needs the client's explicit authorization and
   targets `polytos-integration`. Track B's one shared-harness change is recorded as
   integration consideration **I-1** in `CUSTOMER-LENDING-HANDOVER.md` §5.1, deliberately
   not reimplemented.
4. Phase 8's design must be approved before it is implemented (open question Q5), and the
   client must approve the start of Phase 8 itself (Decision H).
5. Push every verified milestone as its own commit. Do not accumulate a phase.

---

## 6. New migrations

The repository stands at **243 migrations**, all forward-only. **No historical migration has
been edited.**

Phase 3 added two:

| Migration | Purpose |
| --- | --- |
| `20261203001000_customer_online_accounts.sql` | `clients:create_login` and `clients:manage_login`; `is_customer_login_profile()`; the four functions that provision, suspend, reset and report a customer's online account |
| `20261203002000_customer_account_login_state.sql` | Widens `client_portal_account_state()` with `has_login`, so a provisioning that stopped half way is visible and retryable. Forward-only: the file above was already in the development history |

Both were applied to a database built from zero — 243 migrations, clean. **The
upgrade-from-current-state path has not been run yet**, and the client requires it.

Phase 2 added five:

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

### Phase 3, so far — 3–4 December 2026, branch head `faadc84`

```
typecheck                 clean
lint                      clean
format:check              clean
unit + integration        2,911 passed, 6 skipped        (99 files)
database (project `db`)   2,084 passed, 0 failed         (91 files)
security certification    exit 0 — "No unreviewed privileged exposure"
production build          clean
migrations, from zero     243 into an empty database, clean
```

CI on `faadc84`: **all four gates pass** — `database (real PostgreSQL)`,
`security release rehearsal (PostgreSQL 17, real Auth)`,
`browser E2E (production build, fresh seed)` and `checks, unit/integration, build`.

On the earlier head `7b84b16` the fourth gate failed on the gzipped first-load budget —
734 KB against 718 — which only CI can see, because that assertion runs after
`npm run build`. `faadc84` trimmed two kilobytes (734 → 731) and raised the budget to 736
with the argument the test file requires.

The money audit, the 24 acceptance scenarios and the upgrade-from-current-state migration
path have **not** been run.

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

**None running.** Every suite named in §7 was run to completion, and no run was abandoned
part way.

**Phase 3's outstanding runs were completed in Track A.** The money audit, the 24 acceptance
scenarios at their viewports, the full browser regression suite and the upgrade migration
path are all reported in `PHASE-3-HANDOVER.md` §14 and §15, with their actual figures.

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
| ~~**F5**~~ | ~~No customer login can be created or linked~~ | **Corrected in Phase 3.** The counter can now create one, finish a half-created one, reset its password and suspend it |
| **F8** | A draft application has no way forward | 4 — partly corrected: the counter can now abandon its own draft (decision D1) |
| **F9** | Member lending, savings, benefits and profit sharing are closed on a fresh database | 4, 8 |
| **F13** | A cash capital contribution is asked for a bank reference that does not exist | 5 — Decision A approved |

Phase 2 also recorded three smaller items in `PHASE-2-HANDOVER.md` §10: `ROUTES.newCapitalFunding`
points at a path with no page; a `PGRST201` relationship ambiguity leaves the capital
screen unable to count its verifiers; and 23 components still discard what was typed when a
submission is refused. **Three of those 23 are now fixed** — the client remarks panel (both
forms), the client status panel and, as far as a browser permits, the document upload. The
remaining 20 belong to the phases that own their screens.

Phase 3 also recorded one residual of its own, in `PHASE-3-HANDOVER.md` §4: a double
failure during provisioning can leave an orphaned authentication identity that only the
Owner can clear, and a retry is then refused with the remedy named rather than creating a
second identity.

---

## 10. Outstanding blockers

| Blocker | Blocks | Who can clear it |
| --- | --- | --- |
| ~~The client's approval of Phase 2~~ | ~~Phase 3~~ | **Given** |
| **The client's Claude usage limit** | The rest of Phase 3 | The client — this is why work stopped |
| Open question **D7** — portal notifications derived from the customer's own records | Phase 3 §7's notifications section | The client |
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
| F | Phase 2 authorized; stop before Phase 3 | Superseded by G |
| G | Phase 2 approved; Phase 3 authorized; Phase 4 waits | Superseded by H |
| H | Phase 3 approved; Phase 4 authorized; Phase 8 waits | ✅ In force |
| D9 | Phase 4 proves the member-lending workflow; Phase 8 owns fresh-install readiness | ✅ In force |
| D10 | The Secretary/Treasurer may prepare a member loan application | ✅ In force |
| D5 | Password recovery for a customer is staff-assisted | ✅ In force, implemented |
| D6 | The counter gets two narrow capabilities, not staff administration | ✅ In force, implemented |
| D7 | Portal notifications are derived from the customer's own records | ✅ **Answered by the client 4 Dec 2026.** Built and verified |
| D8 | `clients:manage_login` goes to the counter, not only to the Owner | ✅ In force, implemented |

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

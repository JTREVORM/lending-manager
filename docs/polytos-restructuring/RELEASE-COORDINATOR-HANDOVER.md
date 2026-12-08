# POLYTOS — release coordinator handover

**Opened** 8 December 2026 · **Coordinator** Claude 4, session
`session_017dYYuUgNihoXgS12i5tcFf` · **Predecessor** Claude 1, session
`session_01C5PVU4D3VJdT8L8YQHvWDx`, which reached its limit

**Client delivery promised** Wednesday morning, 9 December 2026 · **Verdict carried forward
unchanged: SOFTWARE GO · DEPLOYMENT NO-GO**

This is the document a further session reads first. It records what was verified rather than
accepted, what was corrected, and what is still blocked — and it is explicit about which of
those are decisions nobody in this repository can make.

---

## 1. Takeover, and what was checked before accepting the handover

Nothing in the brief was taken on trust. Every identifier was re-read from GitHub or from the
git object store before being used.

| Claim in the brief | How it was checked | Result |
| --- | --- | --- |
| Release branch `claude/pensive-heisenberg-rqm0mc` | GitHub branches API | **Exists.** Head is `db35a70b614108ec6a82eac6d73511887fb53fb0` |
| Release checkpoint `db35a70b6…` | `git cat-file`, branch head | **Confirmed.** It is the branch head, so **Claude 1 pushed nothing after it** |
| Certified application commit `7db8b2db9…` | `git cat-file`, `git merge-base --is-ancestor` | **Exists**, and is an **ancestor** of the checkpoint |
| The two are the same software | `git diff --name-only 7db8b2d db35a70` | **82 files, 79 under `docs/` and 3 under `work/`.** Nothing under `app/`, `lib/`, `components/`, `supabase/`, `tests/`, `scripts/`, `config/`, `types/`. Independently reproduced here |
| CI run `47996216171` | Actions API, by `head_sha` not by quotation | `head_sha` = `7db8b2d`, **success**, 4 of 4 gates |
| CI run `48003368219` | same | `head_sha` = `db35a70`, **success**, 4 of 4 gates |
| Claude 3 certified the software | Read `P7X-INDEPENDENT-ACCEPTANCE-CERTIFICATION.md` in full | **Confirmed**, and all nine of its headline results re-checked against its own body. Verdict **GO** on `7db8b2d` |
| `deploymentEnabled.main = true` | `git show db35a70:vercel.json`, `git show 237c6cb:vercel.json` | **True on both** the candidate and `main` |
| Migration inventory 258 / 236 / 22 / 30 / 13 | Re-measured from the release tree — §4 | **All five confirmed** |

### One thing the brief did not mention, and it matters

**Claude 3's certification was never on the release line.** It sits in commit `09c4cf8` on
`ccr-9263a341-da7fhj`, which is `main` plus that one documentation commit — a branch that
contains none of the release work. It would have been lost to anyone reading the release branch.
It is now copied onto the release line as
`docs/polytos-restructuring/P7X-INDEPENDENT-ACCEPTANCE-CERTIFICATION.md`, byte-identical to the
original.

### A divergence a further session must not merge by reflex

`claude/polytos-phase-7-withdrawal-fee-ukho72` (head `64c104e`, 8 December 07:39, the newest
commit in the repository) has **11 commits that are not in the release checkpoint**, and the
checkpoint has work that is not in it. Their merge base is `bdd34fa`. The two tracks **fixed the
same timezone defect twice, with different migrations**:

| Track | Migration | Size |
| --- | --- | --- |
| Release line (`db35a70`) | `20261208060000_the_calendar_date_is_the_business_date.sql` | 675 lines, ten schema objects |
| Withdrawal-fee branch (`64c104e`) | `20261208000000_business_date_boundaries.sql` | 244 lines, four dates and two views |

**Both must never be applied to the same database.** The release line's migration is the one
that is gate-verified, independently certified and counted in the 22. A merge of that branch
into the release line would also **revert** the membership-settings and portal work — a straight
`git diff` between the two heads over `app`, `lib`, `components` and `supabase` shows ~14,300
deletions against ~2,800 insertions in that direction. Whatever is wanted from that branch has to
be taken file by file, with a gate run, and it is **not needed for this release**.

---

## 2. Verified branch status

| Branch | Head | Relationship to the release checkpoint |
| --- | --- | --- |
| `claude/pensive-heisenberg-rqm0mc` | `db35a70` | **is** the checkpoint. Claude 1's release branch, nothing pushed after it |
| `polytos-integration` | was `2717d51` | `2717d51` is an **ancestor** of `db35a70`, so the fast-forward authorized in §3 of the order is a true fast-forward — **no history rewritten, no development track discarded**. See §3 below for what was done |
| `ccr-9a289abb-28y6r0` | the coordinator's branch | fast-forwarded from `main` to `db35a70`, then this session's commits on top. A descendant of the checkpoint, so it can itself be fast-forwarded anywhere |
| `main` | `237c6cb` | an **ancestor** of `db35a70`. **Not merged into, by order** |
| `claude/polytos-phase-7-withdrawal-fee-ukho72` | `64c104e` | **divergent** — see §1 |
| `ccr-9263a341-da7fhj` | `09c4cf8` | **divergent**: `main` + Claude 3's certification only |

**Branches: 70. None was deleted, rewritten or force-pushed by this session.**

---

## 3. The shared integration branch

Ancestry was confirmed before anything was pushed:

```
git merge-base --is-ancestor 2717d5123db73f1ae7c16595965e743869a04b5c \
                             db35a70b614108ec6a82eac6d73511887fb53fb0   -> true
```

So advancing `polytos-integration` from `2717d51` to `db35a70` adds 11 commits and removes
none. It was performed as a **fast-forward only** (`git push` with no `--force`, which the remote
would reject if it were not one). `main` was not merged into and no track was discarded.

---

## 4. Exact pending migration inventory, re-measured

Measured from the release tree at `db35a70`, not quoted. The function and view figures were
computed by parsing each migration with `$$`-quoted bodies stripped out, matching on
**name *and* argument signature** rather than on name alone — a name-only count undercounts by
one, and that one is the reason an earlier draft of this section said 29.

| Figure | Brief | Measured | |
| --- | --- | --- | --- |
| Total migrations in the release tree | 258 | **258** | ✅ |
| Believed production baseline (count on `main`) | 236 | **236** | ✅ |
| Pending (in the tree, not on `main`) | 22 | **22** | ✅ |
| Distinct functions written by the pending set | — | **90** | — |
| …of those, **overwriting a body that is live in the baseline** | 30 | **30** | ✅ |
| Distinct live views replaced | 13 | **13** | ✅ |

Corroboration from a third direction: the baseline tree yields **442** live functions and **73**
live views, which are exactly the figures `PRODUCTION-PREFLIGHT.md` P2 records for a
236-baseline database. `PRODUCTION-RELEASE-PLAN.md` §0 already carried 90 / 30 / 13; the stale
88 / 28 / 11 survived only in the preflight sheet and the readiness checklist, and both are now
corrected.

Also measured from the 22, as raw statement counts: **37** `drop trigger` and **37**
`create trigger`; **8** `drop policy` and **8** `create policy`; **18** `drop constraint`
against **20** `add constraint`. The four re-added `CHECK` constraints inside that last figure
are the release's one step that can fail on the client's **data** rather than on the schema —
hence P8.

### The 22, in the order `db push` will apply them

```
20261203000100  secretary_registration_capabilities
20261203000200  enrolment_completes_without_status_management
20261203000300  draft_abandonment_in_the_loan_guard
20261203000400  witness_candidates_without_the_staff_directory
20261203000500  reading_a_benefit_figure_takes_the_read_capability
20261203001000  customer_online_accounts
20261203002000  customer_account_login_state
20261204010000  counter_prepares_a_member_loan
20261204020000  membership_settings
20261204030000  terms_reach_the_members_already_enrolled
20261204120000  capital_cash_vouchers
20261204130000  capital_register_names_its_officers
20261204140000  agency_provider_registration_capability
20261204150000  agency_report_views_provider_category
20261204160000  agency_provider_category_registry
20261204170000  payment_channel_registry
20261204180000  dynamic_cash_and_collection_views
20261204190000  retired_channel_refuses_new_payments
20261204200000  agency_service_registry
20261204210000  agency_provider_rename
20261204220000  restore_bank_transfer_label
20261208060000  the_calendar_date_is_the_business_date
```

**The 236 is a count of migration files on `main`, which is a fact about this repository and not
about the client's database.** Only P1 turns it into a fact about production, and P1 has not run.

---

## 5. Production preflight — not executed, and exactly why

**Production was not contacted by this session, at any point.** Not as caution: it is
unreachable from here, and the evidence is recorded rather than asserted.

| Probe | Result |
| --- | --- |
| DNS `lbmgfummtfqivjrjdcbx.supabase.co` | **no result** |
| DNS `db.lbmgfummtfqivjrjdcbx.supabase.co` | **no result** |
| TCP 5432 to the direct host | **unreachable** (name does not resolve) |
| HTTPS to the project REST endpoint | **http=000**, no connection |
| Session environment network policy | `limited`, **allowed_hosts empty** |
| Stored network secrets on the environment | **none** |
| Environment variables holding a Supabase or database credential | **none** |
| `gh api …/actions/secrets` | **403 from the agent proxy** — the Actions secrets path is not permitted |

### What access is required, precisely

1. **The credentials cannot be read out of GitHub.** `POLYTOS_SUPABASE_DB_PASSWORD` and
   `POLYTOS_SUPABASE_ACCESS_TOKEN` are Actions secrets. GitHub never returns a secret value
   through its API — by design, for any caller — and this session's proxy blocks the path in any
   case. They can be **used inside a workflow** and never extracted from one.
2. **A direct PostgreSQL connection is not possible from a cloud session**, with or without
   credentials. Outbound traffic goes through an HTTPS proxy; PostgreSQL on 5432 is not HTTPS.
   Allowlisting the host would not change this.
3. Therefore P1–P9 can execute in exactly **two** places:
   - **A GitHub Actions job.** A read-only workflow is now drafted at
     `.github/workflows/polytos-production-preflight.yml`. It is `workflow_dispatch`-only, it
     requires the operator to type `READ-ONLY`, every statement runs with
     `default_transaction_read_only=on`, and **it has not been dispatched.** Dispatching it is
     the client's call, and it is the cheapest way to close condition 9.
   - **An operator's own machine**, with the database password from the client's secret store and
     `psql` 16 or later, following `PRODUCTION-PREFLIGHT.md` as written.

### Two safety properties built into the drafted workflow

- **No secret value is printed.** The connection string is masked at construction and never
  written to a file. A guard step refuses to upload the report if anything shaped like a
  connection string appears in it.
- **No personal data leaves the job. This repository is public**, and an Actions artifact is
  readable by anyone who can read the repository. P5 asks for the staff identities that must
  survive; the workflow reduces them to a **count and a SHA256 computed inside the job** and
  uploads neither names nor ids. A second guard refuses the upload if any UUID appears. The
  release operator takes the actual list by hand to wherever the recovery artefact is stored,
  which is what `PRODUCTION-PREFLIGHT.md` P5 already instructed.

### The dispatchability constraint, found after the workflow was written

`workflow_dispatch` only fires for a workflow that exists **on the default branch**. That has
three consequences, and they decide what is possible today.

| Workflow | On `main`? | Dispatchable now? |
| --- | --- | --- |
| `polytos-production-backup.yml` | **yes** | **yes** |
| `polytos-production-migrations.yml` | **yes** | **yes**, and with a `ref`, so it can act on the release branch |
| `polytos-production-preflight.yml` (new) | **no** — it is on the coordinator's branch | **no** |

The dispatch endpoint itself is reachable from this session: a probe against the unregistered
preflight workflow returned **404 from GitHub**, not 403 from the proxy, which distinguishes
*"not registered"* from *"not permitted"*.

**So the new preflight workflow cannot be run until it is on `main` — and putting it there is
not free.** `deploymentEnabled.main = true` means *any* push to `main` triggers a Vercel
production deployment. It would deploy `main`'s own application code, which is what is already
live, so the effect is a redeploy of unchanged code rather than a release of the new one — but it
is still a deployment event, and §10 of the order forbids deploying. **That is a decision for the
client, not an incidental step.**

### What can be read from production today, with nothing merged and no new code

Two workflows already on `main` answer a large part of condition 9 between them:

| Route | What it answers | Writes to production? |
| --- | --- | --- |
| `polytos-production-backup.yml`, `allow_unstored_test: true` | `pg_dump` and `psql` counts: **applied migration count**, `auth.users`, public table count, RLS policy count, **`storage.objects` count**, `audit_log` rows — and it proves the restore pipeline in the same run. Keeps nothing | **no.** `pg_dump` and `SELECT` only |
| `polytos-production-migrations.yml`, `mode: dry-run`, dispatched on the release branch | The **exact applied count** and the **exact pending list** — P1, definitively | **no**, by the flag |

**What neither answers, and what therefore still needs the preflight sheet:** P3 (anything in
flight), P5 (the identity digest), P6 (the timezone and the business's settings), **P8 (the four
re-added `CHECK` constraints)** and P9 (the clock).

> **P8 is the gap that matters.** It is the one check that can stop the release, because it is the
> one failure mode that depends on the client's **data** rather than on the schema: a single row
> with a date in the business future aborts `20261208060000` and rolls it back. It must be
> answered before the apply, and it cannot be answered by either route above. Either the preflight
> workflow goes to `main`, or an operator runs that one query by hand. It is four `SELECT count(*)`
> statements and `PRODUCTION-PREFLIGHT.md` P8 has them verbatim.

### A sequencing judgement this session made and did not act against

No recovery point exists. The preflight sheet's own authorization order puts read-only contact
*before* the recovery point, so a `psql` `SELECT` against production is sanctioned now. But
`supabase db push --dry-run` is a **migration tool** invoked against a live financial database,
not a `SELECT`, and the project's own design keeps the two apart: the sheet uses `psql` only, and
the migration tool does not appear until release plan §8, after the recovery point. **With no
recovery point in existence, this session did not invoke the migration tool against production,
in any mode.** The dry-run is almost certainly harmless; "almost certainly" is the wrong standard
when the remedy for being wrong does not exist yet. The recommendation is the backup workflow's
unstored test first — it is `pg_dump` and `SELECT`, it is read-only by nature rather than by
flag, and it creates the remedy as a side effect of proving it.

**Everything the order asked to be verified in production — the migration inventory, schema
divergence, staff and roles, company and branch configuration, clients and members, loans and
repayments, savings and capital, agency transactions, the ledger and trial balance, storage
metadata and objects, the rows affected by the four corrected date constraints, and any active
financial operation — is a query in that workflow or in the sheet. None of it has an answer
yet, and this document records none.**

---

## 6. Recovery point — the mechanism already exists

This was the headline finding of the takeover. **Nothing needed building.**

`.github/workflows/polytos-production-backup.yml` is a complete, implemented, zero-cost recovery
mechanism that already does everything the order asks for, and it has been read line by line:

| Requirement in the order | How the existing workflow meets it |
| --- | --- |
| Existing financial data | `pg_dump` of `public`, custom format, compressed |
| Staff identities | `public.profiles` within `public` |
| Authentication records | the **`auth`** schema, `auth.users` included |
| Business configuration | `public` |
| Storage objects | `storage` schema for the metadata **and the bucket files themselves**, downloaded via the Storage API — because a dump of `storage.objects` restores a catalogue of documents nobody has |
| Migration history | the **`supabase_migrations`** schema |
| Grants and roles | `schema-with-grants.sql` and `roles.sql`, captured separately because `--no-privileges` omits them and they are half the security model |
| Secure storage | gpg **symmetric AES-256**, `s2k-count 65011712`, encrypted **on the runner before anything leaves it**; the plaintext is deleted in the same step |
| Isolated restoration verification | a `postgres:17` **service container**, created fresh and destroyed with the job. The restore reads **only the encrypted archive**, verifies `SHA256SUMS` for every member file, then asserts restored migration count = dumped count, restored table count = dumped count, `auth` tables > 0 and public functions > 300. **Production is not touched again after the dump** |
| One-time, no additional cost | Release assets in a **separate private repository**: 2 GB per file, durable (unlike Actions artifacts, which expire), and free. Actions minutes are unlimited for public repositories. No Supabase usage beyond one read-only dump |
| No paid services, no automated infrastructure | None introduced. The **daily schedule is commented out** and stays that way unless the client asks |

### Why there is still no recovery point

Three facts, all of them in the workflow's own text:

1. **The daily schedule was switched off on 30 November** at the owner's request, for the manual
   deployment. The implementation is intact; `workflow_dispatch` still runs it.
2. **Three secrets are unset**, so the workflow *refuses to store* — by design, because a backup
   with nowhere durable to go is not a backup: `POLYTOS_BACKUP_REPO`,
   `POLYTOS_BACKUP_REPO_TOKEN`, `POLYTOS_BACKUP_PASSPHRASE`.
3. **The restore test has never passed**, because it has never run against production.

### The recommendation

> **Approve this mechanism. Do not build another.** What it needs is a **destination** and three
> secrets, not development.

| # | Step | Cost | Writes to production? |
| --- | --- | --- | --- |
| 1 | Client creates a **private** repository to hold the backups — **never this one, which is public** | free | no |
| 2 | Client sets `POLYTOS_BACKUP_REPO`, `POLYTOS_BACKUP_REPO_TOKEN` (contents: write, that repo only), `POLYTOS_BACKUP_PASSPHRASE` (stored where the client can reach it **offline** — a passphrase lost with the repository is a backup nobody can open) | free | no |
| 3 | **Dispatch with `allow_unstored_test: true` first.** Generates a throwaway passphrase, runs the dump and the full restore test, **keeps nothing**, and needs none of the secrets above. This is the run that turns *"the restore test has never passed"* into a fact either way | free | **no — it reads production and writes nothing to it** |
| 4 | Once step 3 is green, dispatch normally with `retention_class: monthly`. **This is the recovery point**, and condition 12 closes | free | no |

**Step 3 commits to nothing and can be done before any other decision.** It is the single
highest-value action available today.

**No production recovery point has been created.** Steps 1 and 2 are the client's, and §7 of the
order requires the method and destination to be approved before step 4.

---

## 7. Controlled deployment

Written up as `PRODUCTION-RELEASE-PLAN.md` **§9.0, §9.0a and §9.0b**. The finding that shapes it:

**`deploymentEnabled.main = true` means the merge to `main` *is* the deployment** — performed by
the push, gated by nothing, while the 22 migrations are applied by a separate manual workflow. A
merge performed first runs the new application against the old schema.

**It needs no hold, because `polytos-production-migrations.yml` has no branch guard.** It is
`workflow_dispatch`-only and `actions/checkout@v4` takes the ref it is dispatched on, so the 22
can be applied **from the release branch with nothing merged to `main` at all**. Verified by
reading the workflow. Order: recovery point → preflight → migration dry-run → migration apply
→ verify → **then** merge → smoke tests. The degraded window is between the apply and the merge,
and the merge should be ready to push before the apply starts.

Where a hold is wanted anyway as a guard against an out-of-order merge, §9.0b gives three
mechanisms and is explicit that the `vercel.json` one — carrying `deploymentEnabled.main = false`
on the merge commit — **depends on Vercel reading that flag from the incoming commit and has not
been tested on this project.** It is documented with that caveat rather than recommended.

**No live Vercel setting was changed, and `vercel.json` is unchanged on every branch.**

---

## 8. The ten manuals

All ten are generated, committed and **added by the certified commit `7db8b2d` itself**, so they
correspond to the certified application by construction.

| # | Repository path | Size | Pages |
| --- | --- | --- | --- |
| D1 | `docs/polytos-restructuring/manuals/pdf/D1-owner-administrator.pdf` | 9.3 MB | ~20 |
| D2 | `docs/polytos-restructuring/manuals/pdf/D2-manager.pdf` | 6.8 MB | ~15 |
| D3 | `docs/polytos-restructuring/manuals/pdf/D3-counter.pdf` | 13 MB | ~35 |
| D4 | `docs/polytos-restructuring/manuals/pdf/D4-customer-guide.pdf` | 5.3 MB | ~11 |
| D5 | `docs/polytos-restructuring/manuals/pdf/D5-member-guide.pdf` | 2.0 MB | ~5 |
| D6 | `docs/polytos-restructuring/manuals/pdf/D6-opening-a-business.pdf` | 5.7 MB | ~11 |
| D7 | `docs/polytos-restructuring/manuals/pdf/D7-staff-training-checklist.pdf` | 164 KB | ~9 |
| D8 | `docs/polytos-restructuring/manuals/pdf/D8-troubleshooting.pdf` | 144 KB | ~6 |
| D9 | `docs/polytos-restructuring/manuals/pdf/D9-demonstration-checklist.pdf` | 152 KB | ~7 |
| D10 | `docs/polytos-restructuring/manuals/pdf/D10-agency-and-mobile-money.pdf` | 14 MB | ~41 |

All ten are valid PDF 1.4; **58 MB** in total.

### Downloading them

Each is a file in the repository, so any of these works. Replace `<BRANCH>` with
`claude/pensive-heisenberg-rqm0mc` (the release branch) or `polytos-integration`.

**One manual, from the command line:**

```bash
gh api "repos/jtrevorm/lending-manager/contents/docs/polytos-restructuring/manuals/pdf/D1-owner-administrator.pdf?ref=<BRANCH>" \
  -H 'Accept: application/vnd.github.raw' > D1-owner-administrator.pdf
```

**All ten at once:**

```bash
for m in D1-owner-administrator D2-manager D3-counter D4-customer-guide D5-member-guide \
         D6-opening-a-business D7-staff-training-checklist D8-troubleshooting \
         D9-demonstration-checklist D10-agency-and-mobile-money; do
  gh api "repos/jtrevorm/lending-manager/contents/docs/polytos-restructuring/manuals/pdf/$m.pdf?ref=<BRANCH>" \
    -H 'Accept: application/vnd.github.raw' > "$m.pdf"
done
```

**In a browser**, for a client who is not using git — the repository is public, so no sign-in is
needed:

```
https://github.com/jtrevorm/lending-manager/raw/<BRANCH>/docs/polytos-restructuring/manuals/pdf/D1-owner-administrator.pdf
```

**As a local checkout**, which is the least fiddly way to hand over all ten:

```bash
git clone --depth 1 --branch claude/pensive-heisenberg-rqm0mc \
  https://github.com/jtrevorm/lending-manager.git polytos
open polytos/docs/polytos-restructuring/manuals/pdf/
```

### What was verified about their content, and what was not

**Verified:**

- **Every figure citation resolves.** All **86** image references across the ten markdown sources
  point at files that exist. Zero broken citations.
- **No screen is shown under two different figure numbers.** This was a real risk: the evidence
  directory holds **101** captures and **14 K-numbers have two files each** (K-22, K-28, K-30,
  K-31, K-70, K-76 to K-81, K-84, K-85, K-86), because the two development tracks captured the
  agency screens independently and numbered them differently past K-84. The integration recorded
  this as an open documentation defect. **In the delivered manuals it is not one:** of the 101
  captures, **67 are cited**, each duplicated K-number has **exactly one** variant cited, and no
  screen name appears under two numbers. The leftover 34 files are unused alternates, not
  mis-citations.
- **The financial examples in the one chapter whose arithmetic changed.** D10 §9 is the
  withdrawal fee, which is the behaviour Phase 7 corrected. Both worked examples balance:
  *deducted* — 47,300 in, fee 1,900, customer receives **45,400**, one cash movement, float
  +47,300, fee income +1,900 (47,300 = 45,400 + 1,900); *collected separately* — 52,700, fee
  2,300, customer receives **52,700**, two cash movements (−52,700, +2,300), float +52,700, fee
  income +2,300. The net-50,400 reconciliation note is correct. The three form options match the
  schema exactly: `customer_fee_mode` is constrained to `deduct_from_payout` or
  `collect_separately`, null meaning no fee.

**Not verified, and it needs an hour of someone's eyes rather than a tool:**

- **That each of the 67 screenshots depicts the certified build.** The captures were taken during
  Phase 7 and, where the two tracks collided, the integration kept the later set — the one taken
  against the correction-bearing application. That is a provenance argument, not an inspection. A
  reviewer paging through the ten PDFs is the check, and it is item 6 of the readiness checklist's
  §7. It has not been done.
- **The financial examples outside D10 §9.** The one chapter whose arithmetic the release changed
  was checked. The others were not re-derived.

---

## 9. Remaining blockers, and who owns each

| # | Blocker | Owner | Can it be done today? |
| --- | --- | --- | --- |
| 1 | **A recovery-point destination**: a private repository and three secrets — §6 steps 1–2 | **the client** | yes |
| 2 | **The unstored proof run** — §6 step 3. Costs nothing, stores nothing, needs no new secret, settles whether the restore test passes, **and answers a large part of condition 9 as a side effect** (§5). The workflow is on `main` and dispatchable now | **the client authorizes; then anyone dispatches** | **yes, and it should be first** |
| 3 | **The recovery point itself** — §6 step 4. Condition 12 | **the client** | yes, once 1 and 2 are done |
| 4 | **Condition 9, in two halves.** The half that can be read today needs only a dispatch of the backup workflow's unstored test — already on `main`, already dispatchable. The other half — **P8 above all**, plus P3, P5, P6, P9 — needs either the new preflight workflow put on `main` (which triggers a Vercel redeploy of `main`'s unchanged code, so it is the client's call) or an operator running four `SELECT count(*)` statements by hand | **the client** | yes, for the first half |
| 5 | **A reviewer paging through the ten PDFs** — §8 | the client, or any reviewer | yes |
| 6 | **Approval of the release plan** — the rest of condition 12 | **the client** | yes |
| 7 | **Separate authorization to apply migrations**, and a **separate** one to deploy | **the client** | not yet given |
| 8 | **Condition 11**, production identities preserved | measured **at** the release | no, by its nature |

**None of the eight is development work. None is a test. None can be done inside this
repository.** Blocker 2 is the one to start with: it is free, it commits to nothing, and it
answers the question the whole deployment verdict rests on.

---

## 10. What this session did not do, by order or by judgement

- **No merge into `main`.** `main` is untouched at `237c6cb`.
- **No deployment.** No Vercel setting changed; `vercel.json` unchanged on every branch.
- **No production contact.** Unreachable, and not attempted beyond the connectivity probes in §5,
  which carried no credential.
- **No migration applied**, no production reset, no reseeding, no demo data.
- **No force-push, no branch deleted, no history rewritten.** `polytos-integration` was advanced
  as a verified fast-forward and nothing else.
- **No new feature development**, and **no historical portfolio import** —
  `EXISTING-PORTFOLIO-IMPORT-ASSESSMENT.md` stands as the assessment it is.
- **No paid service.**
- **The old test project `fszgwemtgyrbhngajpzm` was not accessed.** It appears in this repository
  only as the string the workflows assert *against*.
- **No skipped test counted as a pass**, anywhere in anything written here.
- **The divergent withdrawal-fee branch was not merged** — §1 explains why that would have been
  destructive.

---

## 11. For the next session

1. Read this file, then `RELEASE-READINESS-CHECKLIST.md`, then `PHASE-7-CERTIFICATION.md`, then
   `PRODUCTION-RELEASE-PLAN.md` §9.0.
2. **The release line is `claude/pensive-heisenberg-rqm0mc` at `db35a70`**, and the coordinator's
   corrections are on `ccr-9a289abb-28y6r0`, a descendant of it. `polytos-integration` is at the
   checkpoint.
3. **Do not re-verify the software.** It is gate-green twice and independently certified. Time
   spent re-running suites is time not spent on the eight blockers in §9.
4. **Do not merge `claude/polytos-phase-7-withdrawal-fee-ukho72`** — §1.
5. If production has since been read, the figures in §4 become checkable against it; **until
   then 236 is a fact about this repository only.**
6. The deadline is **Wednesday morning, 9 December 2026**. The honest offer on that morning is
   the one the readiness checklist §8 already makes: **demonstrate the integrated system**, and
   release as soon as the recovery point and the preflight are done — which could be the same
   day, because both are minutes of machine time behind decisions that take minutes to make.

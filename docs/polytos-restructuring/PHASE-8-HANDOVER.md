# POLYTOS — Phase 8 Handover

**Membership Settings replaces the policy workflow.** Track A, Claude 1.

| | |
| --- | --- |
| Phase | **8** — remove policy versions, drafts, approvals, publication and transitions from what a business user does; replace them with one Membership Settings screen; resolve the five required decisions and the monthly scheduling convention; make a fresh installation configurable end to end |
| Authorized | 5 December 2026, by the client's work order accepting Phase 4 and authorizing Phase 8 — *"Once all four gates pass, proceed directly to Phase 8 without requesting another approval."* |
| Branch | `polytos-customer-lending` |
| Started from | `9f6bd92` — Phase 4, accepted, all four CI gates green |
| Migration range | `20261204010000`–`20261204095959`. Two used: `20261204020000`, `20261204030000` |
| Other track | Track B — Claude 2, branch `polytos-finance-agency`, Phase 6 authorized. **Not merged. Not modified.** |
| Next | **Stop for the client's approval.** §19: *"Complete Phase 8 only, then stop for my approval."* |

**What this document is.** §18 asks for one document carrying the simplified settings
architecture, the removed workflows, the internal versioning and historical preservation,
fresh-install readiness, the membership and member-lending verification, the monthly
scheduling configuration, the financial verification, the permissions, the migrations, the
shared files, the browser evidence, the test results, the outstanding limitations, the
latest commit and the verdict. It is all here, in that order.

---

## 1. Where Phase 8 stands

| | |
| --- | --- |
| Implementation | Complete |
| Acceptance scenarios | **30 of 30** accounted for — §13 of this document |
| Browser evidence | 16 screenshots, `evidence/phase-8/`, plus the suite logs in the same directory |
| Defects found and corrected during the phase | 11 — §15 |
| Verdict | **PASS**, with the seven limitations §16 states, of which the first three are Phase 4's, preserved as §1 of the order requires — §18 |

The ninth of the eleven is the one worth reading first, because it was not in the brief and it
would have shipped: **a settings save closed the programme to every member already enrolled**
(§6.2). It was found by the full browser regression, not by 2,086 database tests, and the
migration that repairs it is the second of the two this phase adds.

---

## 2. What the brief asked, and what is gone

§2 named seven things an ordinary business user must no longer have to interact with. Each
is gone from the interface, and the table says where the capability went instead.

| Removed from the interface | Where the business does it now | Where the mechanism went |
| --- | --- | --- |
| Membership Policy Version 1 / Version 2 | Nowhere. A business user never meets a version number | `membership_policy_versions`, still append-only |
| Draft a policy | Open Membership Settings and type the figures | The draft is minted and approved inside the Save |
| Approve a policy | Nothing to approve: the Save is the authorization, and it records the officer | `approved_at`, `approved_by_label`, set by `publish_membership_terms` |
| Publish a policy | — | same |
| Put a policy in force | — | `in_force_from`, `in_force_until`, the gapless chain |
| Policy transition management | Nothing to manage: the terms in force govern the live book | `membership_policy_assignments` and the four transition functions, kept and still audited |
| Deciding *when* a version takes effect | Immediately, on Save | `membership_terms_in_force()` |

Deleted outright: `components/membership/policy-draft-form.tsx` (a thirty-field client
component), `policy-decision-forms.tsx`, `policy-review.tsx`, `lib/membership/policy-actions.ts`,
`lib/membership/policy-vocabularies.ts`, and `tests/e2e/specs/membership-policy.write.spec.ts`
— the suite that proved the workflow this phase removes.

Kept, because §12 asks that historical configuration records and authorized audit access be
preserved: `/membership/policies` is now the read-only **configuration history**, every set
of terms the business has had with the interval each governed and the officer who approved
it. It takes `membership_policy:manage`, because that register is management and audit
material rather than counter work; the figures a clerk needs are on the settings screen,
which every holder of `membership:view` reads.

---

## 3. The simplified settings architecture

### 3.1 One screen, five sections, one Save each

`/membership/settings` — `app/(app)/membership/settings/page.tsx`, a Server Component that
reads the terms in force, the current availability, the readiness of each activity and the
effects of a change, and renders five forms:

| Section | Component | Function it calls |
| --- | --- | --- |
| General membership | `general-form.tsx` | `save_membership_general_settings` |
| Savings | `savings-form.tsx` | `save_membership_savings_settings` |
| Member lending | `lending-form.tsx` | `save_member_lending_settings`, `set_monthly_repayment_convention` |
| Membership benefits | `benefits-form.tsx` | `save_membership_benefit_settings` |
| Profit sharing | `profit-sharing-form.tsx` | `save_profit_sharing_settings` |
| Availability, on each section | `settings-shell.tsx` | `save_membership_availability` |
| What the business is running | `readiness-panel.tsx` | `membership_activity_readiness`, `membership_settings_effects` |

§7's workflow, exactly: **Open Membership Settings → configure rules → review effects →
save settings → the functionality becomes available.** The readiness panel is the "review
effects" step and it is on the same screen as the controls, above the Save.

### 3.2 What one Save does

`publish_membership_terms` does in one transaction what five acts did:

1. reads the terms in force, or the shipped baseline on a fresh installation;
2. applies the section's changes to a copy of them;
3. refuses the whole save if the result is incoherent, naming the setting in `DETAIL`;
4. mints the next version — `next_membership_policy_version` — already approved and
   attributed to the officer who pressed Save;
5. closes the previous version's interval at the exact moment the new one opens, so the
   in-force chain stays gapless and non-overlapping;
6. writes `membership_settings.saved` to the audit log with the section in its metadata.

If no figure changed, nothing is published: a Save that would mint an identical version is
a no-op, so an Owner reading their own settings and pressing Save does not grow the chain.

`membership_policy_chain_guard` refuses UPDATE and DELETE on the chain for every caller
including the table owner, which is why a test that wanted to restore state had to put the
business *content* back rather than delete a row.

### 3.3 Availability is current state, not a version

An Owner can withhold an activity — "we are not taking savings this month" — with a reason
in their own words. That is `membership_settings`, a singleton table, not a policy version,
and it is deliberate: a switch recorded on the newest version would never reach a member
governed by an older one, and it would make "are we open today" a question about history.

Two gates, kept distinct, which is the seam the first cut of this phase got wrong:

- `membership_policy_allows(version, activity)` — **the terms**. Asked by every posting
  function, including the ones that move money the business already owes: a withdrawal, a
  repayment, the payment of a decided claim.
- `membership_intake_open(version, activity)` — **the terms and the opening hours**. Asked
  when the business takes on something new: a member, an account, a deposit, an
  application, a claim. Five guard triggers enforce it at the table.

So withholding savings stops deposits and stops a new account being opened. It does not
stop a member asking for their own balance back, does not stop an approved claim being
paid, and does not make every member read as unqualified. §8 forbids all three.

### 3.4 Profit sharing, which ships off and says why

§4 of the order is explicit: *"Do not silently enable profit sharing without defined
business rules."* So profit sharing is the one section that ships **withheld**, with its
reason already written — *"The year-end profit distribution basis has not been decided."* —
and `save_profit_sharing_settings` refuses to switch it on at all until the business has
stated how the year's distributable profit is shared. Three bases are offered, in the
business's own words: in proportion to savings held, in proportion to savings weighted by
months held, or equal shares between members. None is pre-selected, and nothing in the
system distributes anything until one is chosen.

---

## 4. The five required decisions (§5)

Each is asked as a question in the business's own words, with its consequence under it, and
none has a pre-selected answer: a dropdown that opens on an answer is this system deciding
the client's policy. Where one is unanswered, the readiness panel names the setting.

| Decision | How the screen asks it | Answers offered |
| --- | --- | --- |
| `qualifyingMonthsConsecutive` | "Must qualifying months run consecutively?" | "Yes — they must run one after another" / "No — every qualifying month counts, whenever it was" |
| `savingsWithdrawalWithActiveLoan` | "Withdrawing savings while a member loan is outstanding" | "Allowed" / "Blocked while a member loan is active" / "Only the amount above what secures the loan" |
| `interestBasis` | "How often the rate is charged" | "Per month" / "Once per loan" |
| `interestMethod` | "What the rate is charged on" | "Flat on the original principal" / "Reducing balance, monthly" |
| `savingsToLoanMultiplierBps` | "How much a member may borrow against their savings (times)" | a multiple, to two decimal places |

No raw field name and no basis-point suffix appears anywhere on the screen, asserted as a
property of the whole page rather than control by control:
`tests/e2e/specs/membership-settings.write.spec.ts` scrapes `main` for `\b[a-z]+_[a-z_]+\b`
and `\w*_bps\b` and requires the result to be empty.

Nothing was invented on the company's behalf. The five ship **undecided**, the five
activities that wait on them say which setting they are waiting for, and the terms the
client did state — the registration fee, the savings minimum, the six qualifying months,
the medical rate, the condolence and bereavement figures, three death confirmations, the
UGX 5,000 meeting fine — are the shipped baseline the first Save adopts.

---

## 5. Monthly repayment scheduling (§6)

`repayment_frequencies.month_anchor` was NULL and the cadence inactive, because what a
monthly collection does in a month with no 31st is a business decision nobody had made.

It is now a question on the settings screen — "Monthly repayment date convention" — with
the two answers named in business language, a comparison table of worked examples for both,
and a sentence saying what each would do:

| A loan disbursed on | Last day of that month | First day of the next month |
| --- | --- | --- |
| 31 Jan 2027 | 28 Feb 2027, 31 Mar 2027, 30 Apr 2027 | 3 Mar 2027, 3 Apr 2027, 3 May 2027 |
| 29 Feb 2028 (leap) | 29 Mar 2028, 29 Apr 2028 | 29 Mar 2028, 29 Apr 2028 |
| 30 Jan 2027 | 28 Feb 2027, 30 Mar 2027 | 2 Mar 2027, 30 Mar 2027 |

Every figure in that table is recomputed against `monthly_collection_date()` by
`tests/db/membership-settings.test.ts`, so the examples a reader is shown are what the
database will actually do — February, leap years, month-end dates, first repayment dates
and multi-month terms included.

The decision is **write-once**, enforced twice: `set_monthly_repayment_convention` treats
the same answer as a no-op and a different one as a refusal, and
`repayment_frequencies_guard_identity` refuses the UPDATE underneath. Once loans can be
scheduled against it the control is *disabled* with the reason beside it, so an Owner is
never invited to make a change that would be rejected. Schedules already written do not
move: `tests/e2e/specs/membership-fresh-install.write.spec.ts` compares every instalment of
every loan in the book before and after the answer is recorded.

Because the answer cannot be unmade, that suite runs against an installation of its own:

```bash
bash tests/e2e/harness/stack.sh down
E2E_PG_DB=lending_fresh_e2e bash tests/e2e/harness/stack.sh up
npx playwright test --project=fresh-install
```

Result on 6 December 2026: **11 passed**. On the shared stack the project skips itself with
those three commands in the message, rather than failing on a database where the question
is already answered.

---

## 6. Historical financial integrity (§8)

### 6.1 What does not move when settings change

| Already recorded | What holds it |
| --- | --- |
| An approved loan's rate, method, basis, term and cadence | copied onto `loans` at approval; never re-read |
| Its repayment schedule | `loan_installments`, compared row by row before and after a rate change in both the database and the browser suites |
| A savings transaction | append-only; a reversal is a new row |
| A month already counted as qualifying | judged against the minimum in force **in that month** |
| A benefit claim's assessment | the claim freezes its own policy version |
| A membership's provenance | `memberships.policy_version_id`, the terms the member joined under |
| Every superseded set of terms | the chain, append-only, with the officer and the interval |

### 6.2 What does move, and the defect that taught us the difference

A **new** application, deposit or claim runs on the terms in force — by a member enrolled
last year as much as by one enrolled this morning. §8 asks that a change affecting future
applications be distinguished from one reaching existing members, and a new application by
an existing member is a future application.

That is not where this phase started. The first cut left every existing member frozen to
the version they enrolled under, and three facts made that a trap:

1. the eight `is_*_enabled` columns on `membership_policy_versions` are generated, and each
   began `status = 'active'`;
2. a membership, a savings account and a benefit claim each freeze the version they were
   created under;
3. `membership_policy_allows()` — the gate every posting function consults — read those
   columns.

So the first time an Owner changed the registration fee, the version nine seeded members
were frozen to turned `superseded`, every gate on it read false, and the programme shut to
its own members: no savings deposit, no member loan application, no approval, no assessment
of a claim already recorded, and a customer portal with its Benefits section gone. The only
way back was the manual transition batch over the whole book — the workflow this phase was
authorized to remove.

`phase3-portal.spec.ts` found it — *"P3-N — the navigation offers nine destinations and
each one opens"*, the first scenario in the regression that reads a member's own screen
after an Owner has saved something. The navigation offered eight: the member's Benefits
entry was gone.

`supabase/migrations/20261204030000_terms_reach_the_members_already_enrolled.sql` pulls the
two questions apart:

- **Are these terms complete?** `policy_terms_permit(version, activity)` — the same
  conjunctions the generated columns carry, without the status term.
  `membership_policy_allows()` is rebuilt on it, so a member on frozen terms keeps
  operating under them and a claim recorded in November is still assessable in December. A
  draft is still refused, because `approved_at` is still required, and terms whose
  effective date has not arrived are still refused.
- **Which terms govern this member now?** `membership_governing_policy()` answers the
  present tense with the version in force. A past date still answers with the terms the
  member was enrolled under, and an ended membership keeps the terms it ended under. An
  assignment the retired transition workflow recorded is still honoured, and still answered
  first — a business that pinned its book deliberately keeps what it pinned.

The generated columns keep their original meaning, and the one screen that asks it — the
configuration history — still reads them: *is this the version the business is running on.*

Six database tests hold the repair in place, in
`tests/db/membership-settings.test.ts` → *"a save reaches the members already enrolled"*.

### 6.3 Where a change reaches existing members, it says so and asks

`membership_settings_effects()` returns what is in use — open savings accounts, applications
waiting, loans running — and the forms show it before the Save. Withdrawing an activity
that is in use requires an explicit confirmation naming what it affects, and the function
refuses the save without it. §8's "explicit authorized confirmation", at the point of the
act.

---

## 7. Fresh-install readiness (§9)

| Step, from an empty installation | Verified by |
| --- | --- |
| Migrations apply to an empty database | `scripts/pg-local.sh migrate`, 246 migrations, forward-only |
| Two shipped drafts, nine decisions open, nothing in force | `tests/db/membership-settings.test.ts` |
| The Owner opens Membership Settings and sees what is waiting | `membership-fresh-install.write.spec.ts`, `evidence/phase-8/p8-01-…` |
| The first Save adopts the shipped terms rather than minting a third draft | `tests/db/membership-settings.test.ts` |
| Saving opens enrolment and savings in that one act | same, and `p8-09-…` in the browser |
| The monthly convention is answered, and member lending opens | `membership-fresh-install.write.spec.ts` |
| Enrolment, fees, savings, applications, approval, disbursement, repayments, benefits, the portal | `phase2-secretary-registration.write`, `savings.write`, `phase4-member-lending.write`, `payment.write`, `benefits.write`, `phase3-portal` |
| A feature the business has not enabled explains itself rather than looking broken | `membership-settings.write.spec.ts`, `p8-25-…` |

The empty-installation *path* is walked at the database layer rather than in a browser: the
harness seeds a working book before the application starts, so there is no browser session
against a database with no company in it. That is stated as a limitation in §16 rather than
counted as a browser scenario.

---

## 8. Membership and member lending (§10)

Unchanged from Phase 4, and re-verified on this head:

- the Secretary/Treasurer prepares and records — a draft application, a guarantor, a
  requirement, a fee, a deposit, a claim — and submits for a decision;
- the Secretary holds no `loans:approve`, no `savings:approve_withdrawal`, no
  `benefits:approve`, no `membership_policy:manage`;
- approval, disbursement and payment remain with the Manager and the Owner, each re-checked
  inside the function that writes;
- a member who does not qualify is refused with the figures that refuse them.

Phase 8 **creates no capability** and grants no existing capability to a new role. The whole
settings surface runs on two capabilities that already existed:

| Capability | What it opens | Who holds it |
| --- | --- | --- |
| `membership_policy:manage` | the five save functions, the availability switch, the monthly convention, and the configuration history | Owner/Administrator only |
| `membership:view` | reading the settings screen, the readiness panel and the effects panel | every staff role that can see the membership programme, the counter included |

`tests/db/membership-settings.test.ts` refuses a Secretary every section and the availability
switch, and refuses a Manager too. `policy-update.spec.ts` proves the same thing in a
browser: a Secretary is offered no control on the settings screen and is refused the
configuration history outright, with the capability named.

Every save is audited. `membership_settings.saved` carries the section it came from, and
`membership_settings.monthly_convention_set` records the one answer that cannot be unmade —
each with the officer and the moment, which is what §8 asks for.

---

## 9. The customer portal (§11)

Phase 3 intact, and one repair that belongs to this phase. The portal reads the Membership,
Savings and Benefits sections of a customer's own menu off `membership_register`, which
joins the terms governing the membership and runs `security_invoker` — so for a signed-in
customer that join is subject to `membership_policy_versions_select`, which had been scoped
to the single version the member enrolled under. Resolving forward meant the join found a
row the customer could not read, their register row vanished, and three sections of their
own portal went with it.

The self-clause now covers both the terms they enrolled under and the terms governing them
now, and no more: a draft the business is preparing is nobody's terms yet.
`phase3-portal.spec.ts` — 11 tests on desktop plus its tablet and mobile runs, including
the nine destinations and the two cannot-see-another-customer scenarios — passes on this
head.

---

## 10. Navigation and the old routes (§12)

- `Membership Policy` in the navigation rail has become two entries in the same place:
  **Membership Settings**, at `/membership/settings`, visible to every holder of
  `membership:view` and read-only without `membership_policy:manage`; and **Configuration
  History**, the old `/membership/policies` register, which moves up from `membership:view`
  to `membership_policy:manage` because without its workflow controls it is audit material
  rather than counter work.
- One entry for the settings, not five. The first cut gave each section its own rail entry —
  Savings Rules, Member Lending Rules, Benefit Rules — on the reasoning that it is how
  somebody looks for them. It is also three entries that open the same screen, in a rail
  already eleven deep; the screen's own section chips do that job beside the content they
  move to, where a reader can see all five at once.
- `/membership/policies/new` and `/membership/policies/transitions` are permanent redirects
  to the settings screen. Both are listed in `lib/auth/routing.ts` at `membership:view`
  rather than inheriting the register's capability: guarding a redirect with the capability
  of the screen that was removed turned "this moved, here it is" into "no access, you need
  `membership_policy:manage`" for a Secretary with an old bookmark.
- No operational screen carries a policy-workflow control. The register, the enrolment
  screen, the savings screens and the member-loan screens were each read through and the
  buttons that drafted, approved, activated or transitioned are gone.
- Nothing financial is deleted. Every version, every assignment, every acceptance and every
  audit row is still there and still readable by an authorized officer.

The settings screen is usable at 1440px, 768px and 390px — `certification-responsive.spec.ts`
opens it at all three widths, asserts no horizontal overflow and no console error, and
captures `evidence/phase-8/p8-s1-membership-settings--{desktop,tablet,mobile}.png`.

---

## 11. Migrations (§14)

| Version | What it does |
| --- | --- |
| `20261204020000_membership_settings.sql` | 2,127 lines. The settings singleton, availability with reasons, the five save functions, `publish_membership_terms`, the in-force chain and its guard, the five availability guard triggers, `membership_intake_open`, the readiness and effects readers, and `set_monthly_repayment_convention` |
| `20261204030000_terms_reach_the_members_already_enrolled.sql` | 870 lines. `policy_terms_permit`, `membership_policy_allows` rebuilt on it, `membership_governing_policy` and `savings_account_governing_policy` resolving the present tense forward, the two retired transition functions amended, the member's own RLS read, and the two views that read a member's terms |

Both are inside Track A's range `20261204010000`–`20261204095959`. Track B's range is
untouched. No historical migration is modified. The repository stands at **246**
migrations, all forward-only.

Tested, and the logs are committed at `evidence/phase-8/`:

| Path | Result |
| --- | --- |
| **Fresh installation** | **246 migrations into an empty database, 0 errors.** Nothing in force and the monthly convention unanswered, which is what a fresh installation is supposed to show |
| **Forward-only upgrade** | the **244-migration Phase 4 head**, then the two Phase 8 migrations alone. Existing members with historical configurations, existing approved loans and a settings change after a loan approval are all covered by the database and browser suites on that upgraded schema |
| **Repeatability and idempotence** | both Phase 8 migrations applied a **second** time, on the fresh database and on the upgraded one: 0 errors, no change of state |
| **The two compared** | the upgraded schema is identical to the fresh install on functions (472), function grants (1,171), RLS policies (145), tables (99), views (73), triggers (345), the check constraints on `membership_policy_versions` (39) and the Secretary's capabilities (63) |

Idempotence took work rather than coming free, and it is worth saying what it cost, because
the first run of the check found three ways the settings migration would refuse to be
re-applied: three `add column` without `if not exists`, three `add constraint` (which has no
`if not exists` form, so each is now added only when `pg_constraint` says it is absent), and
— the one that would have caught somebody out — the seed of the settings row. `on conflict
(id) do nothing` was not enough, because `membership_settings_no_insert_or_delete` is a
*statement-level* trigger: it fires on an INSERT that inserts nothing. The seed is now inside
an `if not exists` block, so on a database that already has the row the statement is never
reached. The repair migration needed no change; it was already written as
`create or replace` and `drop … if exists` throughout.

The historical sequence itself is forward-only, each file applied once, as it has always
been: re-running the whole 246 over an already-migrated database is not something this
repository supports, and several migrations from well before Phase 8 would refuse it. What
§14 asks for, and what is proven above, is that **Phase 8's own two migrations** are
repeatable.

---

## 12. Files changed, shared files and Track B (§15)

83 files: 18 added, 6 deleted, 59 modified, plus 16 screenshots.

- **Added**: the settings page, seven settings components, four library modules
  (`lib/domain/membership-settings.ts`, `lib/validation/membership-settings.ts`,
  `lib/data/membership-settings.ts`, `lib/membership/settings-actions.ts`), two migrations,
  three test suites and one unit suite.
- **Deleted**: the five policy-workflow modules and the suite that proved them.
- **Shared files modified**, each one Track A's own surface rather than Track B's:
  `components/layout/nav-items.ts` (one entry becomes two, in the same place in the same
  module),
  `lib/auth/routing.ts` (three entries), `config/app.ts` (one route added, two comments),
  `components/ui/form-values.ts` (the settings hook), `types/database.types.ts`,
  `playwright.config.ts` (the `fresh-install` project), `vitest.config.mts` (the
  `membership-settings` project), `tests/e2e/harness/stack.sh` (`print_env` now exports the
  database identity), `tests/e2e/harness/seed.mjs` and three demo scripts (`in_force_from`
  on the fixture they write), `tests/integration/bundle.test.ts` (the budget ledger), and
  `config/database-security-baseline.json` (13 entries added, additions only — no existing
  entry edited).
- **Track B**: nothing on `polytos-finance-agency` is touched, no agency restructuring is
  implemented, and no test-harness improvement of Track B's is overwritten. Track B passed
  Phase 5 independently — commit `6039b97`, run 47511207385 — and is authorized for Phase 6.
  **Not merged into the integration branch**, per §15 and §19.

---

## 13. The thirty acceptance scenarios (§13)

Each is listed with what exercises it in a browser. "Evidence" names a file in
`evidence/phase-8/`; where a scenario is covered by an earlier phase's suite the screenshots
remain in that phase's directory, unchanged.

| # | Scenario | Exercised by | Evidence |
| --- | --- | --- | --- |
| 1 | Owner opens Membership Settings on a fresh installation | `membership-fresh-install.write` | `p8-01` |
| 2 | Configures registration fees | `membership-settings.write` | `p8-02` |
| 3 | Configures savings requirements | `membership-settings.write` | `p8-06` |
| 4 | Configures member lending rules | `membership-settings.write` | `p8-06`, `p8-08` |
| 5 | Configures supported benefits | `membership-settings.write` | `p8-05` |
| 6 | All five required decisions configurable | `membership-settings.write` | `p8-06` |
| 7 | Invalid settings produce field-specific explanations | `membership-settings.write` | `p8-07`, `p8-08` |
| 8 | Valid information survives a failed submission | `membership-settings.write` | `p8-08` |
| 9 | Saving complete settings makes enrolment available | `membership-fresh-install.write`, `membership-settings.write` | `p8-09`, `p8-05` |
| 10 | No manual policy version approval anywhere | `membership-settings.write` | `p8-10` |
| 11 | Secretary registers an eligible member | `phase2-secretary-registration.write` | phase-2 |
| 12 | Membership fees recorded | `savings.write`, `phase2-secretary-registration.write` | phase-2 |
| 13 | Savings deposits recorded | `savings.write` | phase-2 |
| 14 | Eligible member applies for a loan | `phase4-member-lending.write` P4-21, `member-loans.write` | phase-4 |
| 15 | Ineligible member refused with a clear explanation | `phase4-member-lending.write` P4-22 | phase-4 |
| 16 | Monthly repayment schedules calculated correctly | `membership-fresh-install.write`, `phase4-member-lending.write` P4-M | `p8-16` ×2 |
| 17 | Authorized officers approve and disburse | `phase4-member-lending.write` P4-23b/c, `member-loans.write` | phase-4 |
| 18 | Repayment recording updates authoritative balances | `payment.write`, `phase4-member-lending.write` P4-23d | phase-4 |
| 19 | Member portal reflects correct balances | `phase3-portal` | phase-3 |
| 20 | Benefits accessible | `benefits.write`, `benefits.spec` | phase-4 |
| 21 | Changing settings does not reprice an approved loan | `membership-settings.write` | `p8-21` |
| 22 | Historical repayment schedules unchanged | `membership-settings.write`, `membership-fresh-install.write` | `p8-21` |
| 23 | Historical entitlements and transactions intact | `membership-settings.write`, `tests/db/membership-settings.test.ts` | `p8-21`, `p8-03` |
| 24 | Unauthorized users cannot modify membership settings | `policy-update.spec`, `membership.spec` | — |
| 25 | A disabled feature stays safely unavailable and explains itself | `membership-settings.write` | `p8-25` |
| 26 | Ordinary client registration and lending still work | `clients.write`, `loan-application.write`, `loan-lifecycle.write` | phase-2 |
| 27 | Phase 2 permissions intact | `phase2-authorization.spec` (3 viewports) | phase-2 |
| 28 | Phase 3 customer portals intact | `phase3-portal`, `phase3-account-provisioning.write` | phase-3 |
| 29 | Phase 4 lending workflows intact | `phase4-lending.spec` (2 viewports), `phase4-lending.write`, `phase4-member-lending.write` | phase-4 |
| 30 | Financial statements and Trial Balance reconcile | `reports.spec`, `savings.write` ("the trial balance balances after every movement in this file"), `scripts/certify-financial-book.sh` | `evidence/phase-8/financial-certification.log` |

Every one of these ran in a real browser, through the production build, behind the real
authorization layer. None is substituted by a SQL or RPC call: where a database test is
cited above it is *in addition* to the browser scenario, not instead of it.

---

## 14. Verification (§17)

Run on commit `dc808df`, 6 December 2026.

| Check | Result |
| --- | --- |
| `npm run typecheck` | clean |
| `npm run lint` | clean |
| `npm run format:check` | clean — all matched files |
| `npx vitest run --project unit --project integration` | **2,936 passed**, 101 files |
| `npm run test:db` — all **19** database projects | **2,762 passed**, 111 files, 0 failed. Nineteen, not eighteen: Phase 8 added `membership-settings` |
| Fresh installation — migrations from empty | **246 applied, 0 errors** |
| Upgrade from the Phase 4 baseline | **Passed**, and both Phase 8 migrations apply twice with the same result |
| `npm run audit:money` | **No hazard.** 294 financial files; all five engines reach only integer/BigInt money helpers; 6 acknowledged non-money exemptions; scanner verified against a positive control |
| `npm run certify:financial` | **41 identities: 39 pass, 2 explained, 0 vacuous, 0 fail** |
| `npm run check:security` | **No unreviewed privileged exposure** — after 13 new baseline entries, one per Phase 8 SECURITY DEFINER function, each with a classification and a reason |
| `npx next build` | clean, 118 chunks, 739 KB gzipped against the 744 KB budget |
| Full browser regression | **1,302 passed, 53 skipped, 1 failed** (22.5 min), on a freshly built stack and a fresh seed. The one failure was a hydration race in a Phase-14-era recovery spec rather than a product defect — §15; it is fixed and the spec re-run passes |
| Browser regression after the last two fixes | The `desktop` project in full, on a freshly built stack and a fresh seed: **745 passed, 24 skipped, 0 failed** (14.2 min). It is the run that matters for defect 11, because that defect only appears in position: the scenario passed at test 406, which is exactly where CI failed it. Its 24 skips are the desktop share of the 53 — 11 narrow-only navigation tests, the 8 real-Auth rehearsal tests and the 5 phone-only member-loan measurements — which is the accounting below arrived at independently |
| CI's own browser gate | **Green on `dc808df`**, a production build and a fresh seed on CI's own PostgreSQL. It is the full re-verification of all five projects, and it is what found defect 11 in the first place |
| `--project=fresh-install`, own installation | 11 passed |
| The four GitHub Actions gates | **All four green** — run 47620220518 on `dc808df`: `checks, unit/integration, build`, `database (real PostgreSQL)`, `security release rehearsal (PostgreSQL 17, real Auth)` and `browser E2E (production build, fresh seed)` |

Every one of the 53 skips in that regression is a declared conditional with a printed
reason, and they account for the figure exactly — there is no disabled spec and no test
quietly switched off:

| Skips | Where, and the condition |
| --- | --- |
| 16 | `real-auth.release.spec.ts`, its 8 tests on the desktop and mobile projects: the whole file stands down unless `E2E_REAL_AUTH_BINARY` names the pinned Auth build. That is the *security release rehearsal* gate's job, and it runs there |
| 31 | Viewport-conditional blocks in `navigation.spec.ts`: the 11 tests of the phone-and-tablet drawer are narrow-only, so they stand down at 1440px, and the 20 tests of the desktop rail, keyboard reach and the Agency branch are wide-only, so they stand down at 390px. Each width asserts the layout it is responsible for |
| 5 | `member-loans.spec.ts`, the *on a phone* block: five sideways-scroll and card-layout measurements that are meaningful only on the mobile project, so they stand down on desktop |
| 1 | `portal.spec.ts`, the laptop-width test that the portal is not one column stretched across 1440px — meaningless at 390px, so it stands down there |

Measured, not inferred: the suite was listed with `--reporter=json` (1,356 tests across
`setup`, `desktop`, `tablet`, `mobile` and `fresh-install`) and the conditional guards were
evaluated per project; 16 + 31 + 5 + 1 is 53, and the remaining 1,303 tests are the 1,302
that passed and the one that failed. In particular the two `reports.spec.ts` guards for a
report with no seeded rows did not fire — every report in the seeded book had rows — and
neither did the two `security.spec.ts` guards for a missing data-API URL.

---

## 15. Defects found and corrected during the phase

1. **Three user-facing sentences described the guards wrongly.** "Closing savings stops
   members withdrawing" was not what the guard does, and saying so would have had an Owner
   believe a switch could confiscate a balance. Corrected in the two forms and in the
   database's own refusal, with a database test holding the corrected claim.
2. **Five fixture writers left `in_force_from` unset**, so every seed violated
   `membership_policy_in_force_matches_status` once the chain existed. A sixth turned up
   later, in `tests/db/clean-slate.test.ts`, which activates a demonstration version by
   hand: a version in force now has to say since when, because the point of the chain is
   that *which terms governed this on that date* has an answer.
3. **A controlled checkbox could be clicked before hydration**, failing one run in two;
   `waitForHydration` in `tests/e2e/specs/fixtures.ts` waits for React to claim the element.
4. **`getByText(/saved/i)` asserted nothing** — the savings and lending prose already
   contains the word, so every database read that followed raced the server action.
5. **The comparison table rendered raw ISO dates** where the rest of the system shows
   "28 Feb 2027".
6. **The settings screen showed raw enum values** on the read-only card a Secretary sees.
7. **The two retired policy routes were guarded by the capability of the screen that was
   removed**, so an old bookmark gave a Secretary "no access" instead of the redirect.
8. **The register and the assessment disagreed** about a member with no savings account: the
   view stated a ceiling of nought where the truth is that there is nothing to work one out
   from. Pre-existing, and only reachable once a settings save made every live membership
   resolve to one version.
9. **A settings save closed the programme to every member already enrolled** — §6.2.
10. **The clean-slate reset refused to run.** `scripts/lib/clean-slate.mjs` sorts every
    table in the database into a bucket — preserved whole, preserved in part, emptied,
    emptied-append-only, neutralised — and refuses the whole procedure if one is in no
    bucket. Phase 8's `membership_settings` was in none, so on this head the launch
    procedure that hands a client an empty book would have stopped before touching
    anything. The guard did exactly its job; what it was asking for was the decision, and
    the decision is **preserved whole**, beside the three other settings singletons: it is
    configuration the business has chosen rather than a transaction it has recorded, and it
    could not be emptied in any case, because `20261204020000` refuses INSERT and DELETE at
    statement level so that one row exists for ever. Its `updated_by` is nulled with the
    other singletons' when it names a demonstration actor. Found by the `clean-slate`
    project, the last of the nineteen.
11. **A test typed a figure that was already in force, one run in nine hundred.** The
    scenario that asserts a save mints a version rather than editing one typed
    `5000 + (Date.now() % 900)` as the registration fee, and the harness seeds a
    registration fee of 5000. On a remainder of nought — one run in nine hundred — the Owner
    typed the fee that was already in force, the save correctly published nothing, and the
    test failed on the next line. The product was right: a save that changes nothing returns
    the version in force, which is why an Owner who opens the screen and presses Save does
    not accumulate versions, and §14's own idempotence claim rests on it. The test's figure
    was wrong, and it is now derived from the fee in force rather than drawn from a range
    that contains it, so it cannot coincide. Found by CI's browser gate on run
    47616350553 — the only one of the eleven that no local run had produced, because the
    odds are what they are.

**One hazard in the harness, found the hard way and written down rather than left to catch
the next person.** `tests/e2e/harness/seed.mjs` writes `tests/e2e/harness/fixtures.json`, the
manifest every spec imports for its record IDs, and several scripts call it —
`npm run certify:financial` among them, into a database of its own but over the same file.
Playwright re-imports that manifest in each worker, so a seed that lands mid-run changes the
IDs under the suite: the dynamic-route tests fail with *"Test not found in the worker
process"* and the read-only specs look for records that are not in the database they are
pointed at. Running the financial certification beside a live regression cost this phase a
1,356-test run at test 770, and the 66 failures it reported were the artefact, not the
product. The rule is now in `SESSION-HANDOVER.md` §12 and the detail in
`CUSTOMER-LENDING-HANDOVER.md` §7. It is a hazard in how the suite is *driven*, not a defect
in it, which is why it is not counted among the eleven.

**A second hazard in how it is driven, found the same way.** Playwright does not need the
harness to be running: with the stack down, every spec still loads and the conditional
guards still evaluate, which is how the skip accounting in §14 was measured. What also
happens is that any spec that writes a screenshot writes it, and the evidence directories
are inside the repository — a diagnostic run of `navigation.spec.ts` overwrote a committed
Phase 3 screenshot with a picture of a page that had no server behind it. The file was
restored from git before anything was committed, and the rule is: a run made to interrogate
the suite rather than to test the product is a run whose `git status` must be read
afterwards, and any evidence file it touched restored with `git checkout --`. Phase 3's and
Phase 8's screenshots are the approved evidence of accepted work, and §16 of the work order
requires them preserved.

Two further corrections are not defects in the product but in what the repository *said*:
four documentation comments that the ninth fix made untrue (the retired transitions page,
the `ROUTES` note on the configuration history, a database test's name and a test comment)
are corrected rather than left to mislead the next reader, and a client-number assertion in
four database tests (`^CL\d{5}$`) is widened to `^CL\d{5,}$` — the thousandth client of a
year is `CL261000`, and a business registering a thousand people in a year is a business
doing well rather than a malformed reference.

---

## 16. Outstanding limitations

Stated rather than smoothed over, and the first three are Phase 4's, preserved as §1 of the
work order requires.

> **Addendum, 6 December 2026 — four of these seven are now closed, and a fifth is reviewed.**
> The client's Track A Phase 8 acceptance order authorized closing the verification gaps. The
> list below is left exactly as Phase 8 wrote it, because a limitation that was real should not
> be edited out of the record; what changed is recorded in §16.8 beneath it, with the evidence.

1. **Supporting-document upload is not verified through a browser against real object
   storage.** The harness has no object store. The form, the requirement list and the
   metadata path are exercised; the upload itself is not. **This must be completed before
   final production acceptance.**
2. **The bare `npm test` database guard defect remains.** `npm test` with no project
   argument still attempts the database projects without `DATABASE_URL` and reports five
   failures that are configuration rather than code. Pre-existing, documented, not Phase 8's
   to fix.
3. **Member lending works under a valid membership configuration.** Phase 4 proved the
   workflow; Phase 8 is what makes a fresh installation able to reach that configuration
   without the policy workflow, and §7 of this document is that verification.
4. **The empty-installation path is verified at the database layer, not in a browser.** The
   harness seeds a working book before the application starts, so no browser session exists
   against a database with no company in it. The first Save adopting the shipped terms, the
   nine open decisions and the refusals before configuration are asserted in
   `tests/db/membership-settings.test.ts`; the Owner's first sight of the settings screen on
   an installation that has not answered the monthly question is asserted in a browser.
5. **There is no self-service screen for moving an existing book onto new terms with signed
   acceptances.** It is no longer needed for the terms to reach existing members — that is
   §6.2 — but a business that wants each member's recorded acceptance of a change still
   reaches the four transition functions through an authorized officer rather than a screen.
6. **The `fresh-install` Playwright project depends on running last.** The monthly
   repayment convention can be answered only once (D14), and the project answers it. On a
   shared stack brought up fresh it is able to: `seed.mjs` never writes `month_anchor`, and
   `stack.sh up` drops and recreates the database, so the question arrives open. The project
   is last in `playwright.config.ts` and the runner uses one worker, so in a plain
   `npx playwright test` it answers the question only after every suite that needs it open
   has finished — which is why the full regression is green, and it was measured that way,
   not assumed: in the certification regression those five tests ran and passed, and the
   53 skips are accounted for in §14 without them. It is an ordering dependency rather than
   a guarantee. A project reordered above it, or a second run against a database that was
   not recreated, would see the question already answered; the second case lands on the
   project's own guard, which skips with the three commands that run it properly, and the
   first would surface as eligibility scenarios in `member-loans.spec.ts` failing on terms
   they expect to be open. The phase's evidence does not rest on the ordering: the suite was
   also run on an installation of its own, `lending_fresh_e2e` — 11 passed, the project's
   five tests and the six sign-ins it depends on — by the commands in §5.
7. **`certification-responsive.spec.ts` writes this phase's three-viewport evidence.** If
   that sweep is ever narrowed, the evidence stops being captured; it is named here so the
   dependency is visible.

### 16.8 What has since been closed

Done under the client's Phase 8 acceptance and integration-preparation order of 6 December
2026. Each closure is a run that was executed, not a guard that was added;
`INTEGRATION-READINESS-REPORT.md` §3 is the full account and the evidence directories are
named there.

| | Limitation | Status |
| --- | --- | --- |
| §16.1 | Document upload unverified against real object storage | **CLOSED.** The real `supabase/storage-api:v1.28.3` now runs beside the harness with its file backend (no paid service, nothing leaves the machine); its own 44 migrations are installed before the project's, which is the hosted order. 6 buckets all private, 15 `storage.objects` policies with RLS on. **22 passed** on a stack built from nothing, 5 files actually written to the backend. `evidence/document-storage/`. |
| §16.2 | Bare `npm test` reports five database failures | **CLOSED.** 110 of 111 `tests/db/*.test.ts` carried the `hasDatabase` guard; `guarantor-concentration.test.ts` did not. Guard added. `vitest run --project db` with no `DATABASE_URL` now exits 0 with 91 skipped. |
| §16.3 | Member lending works under a valid membership configuration | Unchanged — it was a statement of scope, not a gap. |
| §16.4 | The empty-installation path verified at the database layer, not in a browser | **CLOSED.** `stack.sh` has a mode that applies every migration and then runs only `scripts/bootstrap-owner.ts`, with no seed. The installation is empty, asserted not assumed. **19 passed**: the Owner's forced password change through to the first member reading their own portal. `evidence/opening-business/`. |
| §16.5 | No self-service screen for recording acceptance of changed terms | **REVIEWED, not changed.** The behaviour is measured in `INTEGRATION-READINESS-REPORT.md` §4 and five options are put to the client in §4.4. The decisive measurement: after an ordinary save, all nine members are governed by terms they have not accepted and `membership_terms_are_accepted()` still returns true, because it compares against the version the membership is *held to* rather than the version governing it. No feature development was begun. |
| §16.6 | `fresh-install` depends on being declared last | **CLOSED.** `playwright.config.ts` now computes the project's position at load time and throws, naming it, if it is not last. Proven by reordering deliberately and reverting. |
| §16.7 | `certification-responsive.spec.ts` writes the three-viewport evidence | Unchanged — a dependency to keep visible, not a defect. |

Two notes that belong with these rather than in the integration documents.

**The two new browser projects step aside rather than fail.** They were first written to fail
when the stack they need is absent, on the reasoning that a skip is how §16.1 and §16.4
survived two phases. That was wrong about CI: the `browser` gate runs `npx playwright test`
with no project filter, so both would have turned a required gate red on every run. They now
step aside exactly as `fresh-install` does — measured on the ordinary seeded stack: 35 skipped,
6 passed, exit 0 — and what closes a limitation is the recorded run, not the guard.

**`tests/e2e/harness/fixtures.json` cannot be untracked**, which is why the churn is addressed
with `.gitattributes` instead. The `security-release-rehearsal` gate runs
`scripts/rehearse-security-release.mjs` before any seed and reads the committed file.

---

## 17. What Phase 8 deliberately does not do

- No agency restructuring, and no change to Track B's branch, code or harness.
- No merge into `main`, no merge of Track B into the integration branch, no deployment.
- No new paid service, no backup development, no change to production identities, and no
  migration applied to any database but the local test and harness ones.
- No weakening of RLS or of a financial control: the only RLS change widens a *member's*
  read of their own terms by exactly one row, and the only gate change separates two
  questions that were conflated. `npm run check:security` is the ledger that proves it.

---

## 18. The acceptance decision

**PASS**, with the seven limitations in §16, of which the first is the one that gates
production acceptance.

| | |
| --- | --- |
| Branch | `polytos-customer-lending` |
| Latest commit | `dc808df` |
| CI | **All four green** — run 47620220518 on `dc808df`: `checks, unit/integration, build`, `database (real PostgreSQL)`, `security release rehearsal (PostgreSQL 17, real Auth)` and `browser E2E (production build, fresh seed)` |

Phase 8 was authorized to make the membership programme configurable by a business user
without the policy workflow, and it is: one screen, five Saves, no version numbers, no
approvals, no transitions, and the financial-integrity mechanisms underneath untouched —
append-only versions, a gapless in-force chain, frozen loan terms, frozen claim
assessments, qualifying months judged against the minimum in force when they were saved,
and a complete audit trail naming the officer and the moment.

The phase also found and repaired the defect that would have made all of that worthless the
first time an Owner changed a figure.

Nothing further is started. §19: *"Complete Phase 8 only, then stop for my approval."*
